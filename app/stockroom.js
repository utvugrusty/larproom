// Stockroom: one photo on every film at once. Pick the one that feels right, tune it, keep it as a recipe.
import * as lab from './lab.js';

const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs, ...kids) {
  const [t, ...cls] = tag.split('.');
  const el = document.createElement(t || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
let toastT;
function toast(msg, ms = 2200) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------- state
let INFO, SETTINGS = {}, STOCKS = [], STATS = {}, BLURBS = {}, SEP = '/';
const byKey = (k) => STOCKS.find((s) => s.key === k) || STOCKS[0];
const S = {
  photos: [], cur: -1, pv: null, small: null, token: 0,
  view: 'empty', filter: 'all', sort: 'film', q: '', size: 250,
  tiles: new Map(), sel: null,
  r: { mix: 1, push: 0, grain: 1, hal: 1, wb: 'shot', ev: 0 },
  ref: null, refSig: null, done: 0,
};
const CATS = [['all', 'All'], ['colour', 'Colour'], ['slide', 'Slide'], ['bw', 'Black & white'], ['fx', 'Cine & FX']];
const catOf = (s) => (s.kind === 'cine' || s.kind === 'xpro' ? 'fx' : s.slide ? 'slide' : s.mono ? 'bw' : 'colour');
const SORTS = [['film', 'Film order'], ['match', 'Closest to my reference'], ['warm', 'Warmest'], ['cool', 'Coolest'], ['punch', 'Punchiest'], ['soft', 'Softest'], ['grain', 'Grainiest'], ['fine', 'Finest grain'], ['fast', 'Fastest ISO']];
const STAT_ROWS = [['Speed', 'speed'], ['Contrast', 'contrast'], ['Punch', 'punch'], ['Grain', 'grain'], ['Halation', 'halation'], ['Warmth', 'warmth']];
const rollFor = () => ({ mode: 'stockroom', wb: S.r.wb, push: S.r.push, grain: S.r.grain, halation: S.r.hal, scan: 'neutral' });
const frameFor = () => ({ ev: S.r.ev, name: S.photos[S.cur] ? S.photos[S.cur].name : 'x' });

// ---------- the colour signature of a picture, used to match a reference look
function sigOf(data, step = 4) {
  let n = 0, sY = 0, sY2 = 0, sSat = 0, sWarm = 0, sTint = 0, nSh = 0, sSh = 0, nHi = 0, sHi = 0;
  const hist = new Uint32Array(64);
  for (let i = 0; i < data.length; i += 4 * step) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    n++; sY += Y; sY2 += Y * Y; sSat += mx > 0.02 ? (mx - mn) / mx : 0; sWarm += r - b; sTint += g - (r + b) / 2;
    hist[Math.min(63, (Y * 64) | 0)]++;
    if (Y < 0.25) { nSh++; sSh += r - b; } else if (Y > 0.7) { nHi++; sHi += r - b; }
  }
  const mY = sY / n, pct = (q) => { let a = 0; for (let i = 0; i < 64; i++) { a += hist[i]; if (a >= n * q) return i / 64; } return 1; };
  return [mY, Math.sqrt(Math.max(0, sY2 / n - mY * mY)), sSat / n, sWarm / n, sTint / n, nSh ? sSh / nSh : 0, nHi ? sHi / nHi : 0, pct(0.05), pct(0.95)];
}
const SIG_W = [1.0, 1.2, 1.4, 1.4, 0.8, 1.1, 1.1, 0.8, 0.8];

// ---------- loading photos
async function openPhotos(files) {
  if (!files || !files.length) { toast('No RAW photos in that.'); return; }
  S.photos = files; await loadPhoto(0);
}
async function pickPhotos() {
  const r = await api.pickFolder(); if (r && r.files.length) await openPhotos(r.files); else if (r) toast('No RAW photos in there.');
}
async function loadPhoto(i) {
  const tok = ++S.token; S.cur = i; S.view = 'wall'; S.tiles.clear(); S.done = 0; S.sel = null;
  render();
  const f = S.photos[i];
  try {
    S.pv = await lab.decodePreview(f.path, lab.wbDaylight(S.r.wb));
    if (tok !== S.token) return;
    S.small = lab.shrink(S.pv.img, 520);
    S.origCache = null;
    runWall(tok);
  } catch (e) { toast(e.message, 6000); }
}
async function runWall(tok) {
  const items = STOCKS.map((s) => { const t = { stock: s, canvas: null, sig: null, match: null, el: null }; S.tiles.set(s.key, t); return t; });
  paintGrid();
  await lab.runLanes(items, async (t, lane) => {
    if (tok !== S.token) return;
    try {
      const r = await lab.developSmall(S.small, S.pv.meta, rollFor(), frameFor(), t.stock, { auto: true }, lane);
      if (tok !== S.token) return;
      t.canvas = lab.toCanvas(r); t.sig = sigOf(r.data); S.done++;
      fillTile(t); progress();
    } catch (e) { console.error(e); S.done++; progress(); }
  });
  if (tok !== S.token) return;
  if (S.refSig) computeMatch();
  progress();
}

// ---------- match a reference look
async function pickRef(path) {
  const p = path || await api.pickImage(); if (!p) return;
  try {
    const bytes = await api.readFile(p);
    const bm = await createImageBitmap(new Blob([bytes]));
    const k = 160 / Math.max(bm.width, bm.height), c = new OffscreenCanvas(Math.max(8, Math.round(bm.width * k)), Math.max(8, Math.round(bm.height * k)));
    const g = c.getContext('2d'); g.drawImage(bm, 0, 0, c.width, c.height);
    S.refSig = sigOf(g.getImageData(0, 0, c.width, c.height).data, 1);
    const big = new OffscreenCanvas(c.width, c.height); big.getContext('2d').drawImage(c, 0, 0);
    S.ref = { name: p.split(/[\\/]/).pop(), url: await blobUrl(big) };
    S.sort = 'match'; computeMatch(); render();
    toast('Sorted by closeness to your reference.');
  } catch (e) { toast('Couldn’t read that picture: ' + e.message, 5000); }
}
const blobUrl = async (c) => URL.createObjectURL(await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 }));
function computeMatch() {
  const ts = [...S.tiles.values()].filter((t) => t.sig); if (ts.length < 3 || !S.refSig) return;
  const k = SIG_W.length, mean = Array(k).fill(0), sd = Array(k).fill(0);
  for (const t of ts) t.sig.forEach((v, i) => { mean[i] += v / ts.length; });
  for (const t of ts) t.sig.forEach((v, i) => { sd[i] += (v - mean[i]) ** 2 / ts.length; });
  sd.forEach((v, i) => { sd[i] = Math.sqrt(v) || 1e-3; });
  const dist = (sig) => Math.sqrt(sig.reduce((a, v, i) => a + SIG_W[i] * (((v - S.refSig[i]) / sd[i]) ** 2), 0));
  const ds = ts.map((t) => dist(t.sig)), med = [...ds].sort((a, b) => a - b)[ds.length >> 1] || 1;
  ts.forEach((t, i) => { t.match = Math.round(100 * Math.exp(-ds[i] / med)); });
  paintGrid();
}

// ---------- the wall
const stat = (s, k) => (STATS[s.key] || {})[k] ?? 5;
function ordered() {
  const q = S.q.trim().toLowerCase();
  let list = STOCKS.filter((s) => (S.filter === 'all' || catOf(s) === S.filter) && (!q || `${s.brand} ${s.name} ${s.process} ${(BLURBS[s.key] || {}).cls || ''}`.toLowerCase().includes(q)));
  const by = { warm: (s) => -stat(s, 'warmth'), cool: (s) => stat(s, 'warmth'), punch: (s) => -stat(s, 'punch'), soft: (s) => stat(s, 'contrast'), grain: (s) => -stat(s, 'grain'), fine: (s) => stat(s, 'grain'), fast: (s) => -s.iso }[S.sort];
  if (S.sort === 'match') { const m = (s) => (S.tiles.get(s.key) || {}).match ?? -1; list = [...list].sort((a, b) => m(b) - m(a)); }
  else if (by) list = [...list].sort((a, b) => by(a) - by(b));
  return list;
}
function fillTile(t) {
  if (!t.el) return;
  const sk = t.el.querySelector('.sk, canvas'), c = h('canvas', { width: t.canvas.width, height: t.canvas.height });
  c.getContext('2d').drawImage(t.canvas, 0, 0); sk.replaceWith(c);
}
function tileEl(t) {
  if (t.el) return t.el;
  const s = t.stock;
  t.el = h('button.tile', { onclick: () => openStudio(s.key), title: (BLURBS[s.key] || {}).line || s.note },
    h('div.sk'), h('span.iso', {}, `ISO ${s.iso} · ${s.process}`), h('div.cap', {}, h('small', {}, s.brand), h('b', {}, s.name)));
  if (t.canvas) fillTile(t);
  return t.el;
}
function paintGrid() {
  const grid = $('.grid'); if (!grid) return;
  const list = ordered();
  grid.replaceChildren(...list.map((s, i) => {
    const t = S.tiles.get(s.key); if (!t) return h('div');
    const el = tileEl(t); el.style.animationDelay = `${Math.min(i, 30) * 14}ms`;
    el.querySelector('.pct')?.remove();
    if (t.match != null && S.sort === 'match') el.append(h('span.pct', {}, `${t.match}%`));
    return el;
  }));
  const n = $('#count'); if (n) n.textContent = `${list.length} of ${STOCKS.length} films`;
}
function progress() {
  const p = $('.prog i'); if (p) p.style.width = `${Math.round(S.done / STOCKS.length * 100)}%`;
  const pr = $('.prog'); if (pr) pr.style.opacity = S.done >= STOCKS.length ? 0 : 1;
}

// ---------- the studio
let drawing = false, again = false, peek = false, shown = null, origCanvas = null, devCanvas = null;
function openStudio(key) {
  S.sel = key; S.view = 'studio'; render(); studioDraw();
  S.r.ev = S.r.ev || 0;
}
async function studioDraw() {
  if (S.view !== 'studio' || !S.pv) return;
  if (drawing) { again = true; return; }
  drawing = true; $('.busy')?.classList.add('on');
  const tok = S.token, f = S.photos[S.cur], s = byKey(S.sel);
  try {
    const r = await lab.developPreview(f.path, rollFor(), frameFor(), s, { auto: true });
    if (tok !== S.token) return;
    devCanvas = lab.toCanvas(r);
    if (S.r.mix < 1 || peek) {
      if (!origCanvas || origCanvas.key !== `${S.r.wb}|${S.r.ev}|${f.path}`) {
        const o = await lab.developPreview(f.path, rollFor(), frameFor(), s, { auto: true, original: true });
        origCanvas = Object.assign(lab.toCanvas(o), { key: `${S.r.wb}|${S.r.ev}|${f.path}` });
      }
    }
    paintStage();
  } catch (e) { console.error(e); toast(e.message, 5000); }
  drawing = false; $('.busy')?.classList.remove('on');
  if (again) { again = false; studioDraw(); }
}
function blend(dev, orig, mix) {
  if (mix >= 1 || !orig) return dev;
  const c = new OffscreenCanvas(dev.width, dev.height), g = c.getContext('2d');
  g.drawImage(orig, 0, 0, dev.width, dev.height); g.globalAlpha = mix; g.drawImage(dev, 0, 0); return c;
}
function paintStage() {
  const cv = $('.stage canvas'); if (!cv || !devCanvas) return;
  const dpr = devicePixelRatio || 1, W = cv.clientWidth * dpr, H = cv.clientHeight * dpr;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d'); g.fillStyle = '#070605'; g.fillRect(0, 0, W, H);
  const src = peek && origCanvas ? origCanvas : blend(devCanvas, origCanvas, S.r.mix);
  const k = Math.min((W - 60 * dpr) / src.width, (H - 60 * dpr) / src.height), w = src.width * k, hh = src.height * k;
  g.imageSmoothingQuality = 'high'; g.drawImage(src, (W - w) / 2, (H - hh) / 2, w, hh);
  const b = $('.stage .badge'); if (b) b.textContent = peek ? 'Original' : `${byKey(S.sel).brand} ${byKey(S.sel).name}`;
}
function nav(d) {
  const list = ordered(); if (!list.length) return;
  const i = list.findIndex((s) => s.key === S.sel), n = list[(i + d + list.length) % list.length];
  S.sel = n.key; render(); studioDraw();
}
function dice() {
  const list = ordered(); if (!list.length) return;
  const pick = list[(Math.random() * list.length) | 0];
  if (S.view === 'studio') { S.sel = pick.key; render(); studioDraw(); toast(`${pick.brand} ${pick.name}`); return; }
  let i = 0, delay = 40; const total = 22 + ((Math.random() * 8) | 0);
  const tick = () => {
    document.querySelectorAll('.tile.hit').forEach((e) => e.classList.remove('hit'));
    const s = i >= total ? pick : list[(Math.random() * list.length) | 0], t = S.tiles.get(s.key);
    if (t && t.el) { t.el.classList.add('hit'); t.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    if (i++ >= total) { setTimeout(() => openStudio(pick.key), 650); return; }
    delay *= 1.1; setTimeout(tick, delay);
  };
  tick();
}

// ---------- recipes
const recipes = () => (SETTINGS.recipes ||= []);
const snapshot = (name) => ({ name, stock: S.sel, mix: S.r.mix, push: S.r.push, grain: S.r.grain, hal: S.r.hal, wb: S.r.wb, ev: S.r.ev });
const encode = (r) => 'SR1:' + btoa(unescape(encodeURIComponent(JSON.stringify([r.name, r.stock, r.mix, r.push, r.grain, r.hal, r.wb, r.ev]))));
function decode(code) {
  const m = /SR1:([A-Za-z0-9+/=]+)/.exec(code || ''); if (!m) return null;
  try {
    const [name, stock, mix, push, grain, hal, wb, ev] = JSON.parse(decodeURIComponent(escape(atob(m[1]))));
    if (!STOCKS.find((s) => s.key === stock)) return null;
    return { name: String(name).slice(0, 40), stock, mix: clamp(+mix, 0, 1), push: clamp(+push, -2, 2), grain: clamp(+grain, 0, 2), hal: clamp(+hal, 0, 2), wb: wb === 'film' ? 'film' : 'shot', ev: clamp(+ev || 0, -3, 3) };
  } catch { return null; }
}
const saveSettings = () => api.setSettings(SETTINGS);
function applyRecipe(r) {
  Object.assign(S.r, { mix: r.mix, push: r.push, grain: r.grain, hal: r.hal, wb: r.wb, ev: r.ev || 0 });
  closeDrawer();
  if (S.view === 'empty') { toast('Open a photo first, then apply it.'); return; }
  S.sel = r.stock; S.view = 'studio'; render(); studioDraw();
}
const recMeta = (r) => `${byKey(r.stock).brand} ${byKey(r.stock).name} · ${Math.round(r.mix * 100)}% · ${r.push ? (r.push > 0 ? '+' : '') + r.push + ' stop' : 'box speed'} · grain ${r.grain.toFixed(1)}`;
function openDrawer() {
  closeDrawer();
  const list = h('div'), paste = h('input', { type: 'text', placeholder: 'Paste a recipe code (SR1:…)' }), nameIn = h('input', { type: 'text', placeholder: 'Name this look', value: S.view === 'studio' ? byKey(S.sel).name : '' });
  const draw = () => list.replaceChildren(...(recipes().length ? recipes().map((r, i) => h('div.rec', {}, h('b', {}, r.name), h('div.meta', {}, recMeta(r)),
    h('div.r', {}, h('button.btn', { onclick: () => applyRecipe(r) }, 'Apply'),
      h('button.btn.hot', { onclick: () => batch(r), disabled: !S.photos.length }, S.photos.length > 1 ? `Run on ${S.photos.length} photos` : 'Export photo'),
      h('button.btn', { onclick: () => { navigator.clipboard.writeText(encode(r)); toast('Code copied. Send it to anyone.'); } }, 'Copy code'),
      h('button.btn', { onclick: () => { recipes().splice(i, 1); saveSettings(); draw(); } }, 'Delete')))) : [h('p', {}, 'No recipes yet. Open a film, set it up the way you like, then save it here.')]));
  draw();
  const veil = h('div.veil', { onclick: closeDrawer });
  const dr = h('div.drawer', {}, h('h3', {}, 'Recipes'), h('p', {}, 'A recipe is a film plus how you set it. Run one on a whole folder, or share it as a code.'),
    h('div.row', {}, nameIn, h('button.btn.hot', { disabled: S.view !== 'studio', onclick: () => { if (S.view !== 'studio') return; recipes().push(snapshot(nameIn.value.trim() || byKey(S.sel).name)); saveSettings(); draw(); toast('Saved.'); } }, 'Save current')),
    h('div.row', {}, paste, h('button.btn', { onclick: () => { const r = decode(paste.value); if (!r) { toast('That isn’t a recipe code.'); return; } recipes().push(r); saveSettings(); paste.value = ''; draw(); toast(`Added ${r.name}.`); } }, 'Add')),
    list);
  document.body.append(veil, dr);
}
function closeDrawer() { document.querySelectorAll('.veil, .drawer, .modal').forEach((e) => e.remove()); }

// ---------- developing at full size: one photo, or a recipe over every photo in the tray
const jpeg = async (c, q = 0.92) => new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: q })).arrayBuffer());
const dirOf = (p) => p.slice(0, Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')));
async function developOne(file, r, lane) {
  const roll = { mode: 'stockroom', wb: r.wb, push: r.push, grain: r.grain, halation: r.hal, scan: 'neutral' }, frame = { ev: r.ev || 0, name: file.name }, s = byKey(r.stock);
  const dev = await lab.developFull(file.path, roll, frame, s, { auto: true }, lane);
  let c = lab.toCanvas(dev);
  if (r.mix < 1) {
    const o = await lab.developFull(file.path, roll, frame, s, { auto: true, original: true }, lane);
    c = blend(c, lab.toCanvas(o), r.mix);
  }
  return c;
}
async function exportCurrent() {
  const f = S.photos[S.cur], r = { ...snapshot(''), stock: S.sel };
  const m = modal('Developing at full size', f.name);
  try {
    const c = await developOne(f, r, 0);
    const out = `${dirOf(f.path)}${SEP}Stockroom${SEP}${f.name.replace(/\.[^.]+$/, '')} ${byKey(r.stock).short}.jpg`;
    await api.writeFile(out, await jpeg(c)); m.remove();
    toast('Saved to the Stockroom folder next to the photo.', 3500); api.open(dirOf(out));
  } catch (e) { m.remove(); toast('Export failed: ' + e.message, 6000); }
}
async function batch(r) {
  closeDrawer();
  const files = S.photos; if (!files.length) return;
  const m = modal(`Running “${r.name}”`, `${files.length} photo${files.length === 1 ? '' : 's'}`);
  const out = `${dirOf(files[0].path)}${SEP}Stockroom${SEP}${r.name.replace(/[^\w .-]+/g, '')}`;
  let n = 0; const t0 = performance.now();
  try {
    await lab.runLanes(files.map((f, i) => [f, i]), async ([f], lane) => {
      const c = await developOne(f, r, lane);
      await api.writeFile(`${out}${SEP}${f.name.replace(/\.[^.]+$/, '')}.jpg`, await jpeg(c));
      n++; m.set(n / files.length, `${n} of ${files.length}`);
    });
    m.remove(); toast(`Done: ${n} photo${n === 1 ? '' : 's'} in ${((performance.now() - t0) / 1000) | 0}s.`, 3500); api.open(out);
  } catch (e) { m.remove(); toast('Stopped: ' + e.message, 6000); }
}
function modal(title, sub) {
  const bar = h('i'), txt = h('p', {}, sub), box = h('div.modal', {}, h('h3', {}, title), txt, h('div.prog', {}, bar));
  const veil = h('div.veil'); document.body.append(veil, box);
  return { set(k, t) { bar.style.width = `${Math.round(k * 100)}%`; txt.textContent = t; }, remove() { veil.remove(); box.remove(); } };
}

// ---------- screens
function render() {
  const app = $('#app');
  const f = S.photos[S.cur];
  const bar = h('header', { id: 'bar' },
    h('div.logo', { onclick: () => { S.view = S.photos.length ? 'wall' : 'empty'; render(); if (S.view === 'wall') paintGrid(); } }, h('i'), 'STOCKROOM'),
    f ? h('div.crumb', {}, h('b', {}, f.name), S.photos.length > 1 ? `  ·  ${S.cur + 1} of ${S.photos.length}` : '', S.view === 'studio' ? `  ·  ${byKey(S.sel).brand} ${byKey(S.sel).name}` : '') : null,
    h('div.sp'),
    h('button.btn', { onclick: pickPhotos }, 'Open photos'),
    h('button.btn' + (S.refSig ? '.on' : ''), { onclick: () => pickRef(), disabled: !S.photos.length }, S.refSig ? 'Change reference' : 'Match a look'),
    h('button.btn', { onclick: dice, disabled: !S.photos.length }, 'Surprise me'),
    h('button.btn.hot', { onclick: openDrawer }, `Recipes${recipes().length ? ' · ' + recipes().length : ''}`));
  const main = h('main', { id: 'main' }, S.view === 'empty' ? emptyView() : S.view === 'wall' ? wallView() : studioView());
  app.replaceChildren(bar, main);
  if (S.view === 'wall') { paintGrid(); progress(); }
  if (S.view === 'studio') requestAnimationFrame(paintStage);
}
function emptyView() {
  const names = STOCKS.map((s) => `${s.brand} ${s.name}`).join('   ·   ');
  return h('div.empty', {},
    ...['m1', 'm2', 'm3', 'm4'].map((c, i) => h('div.marq.' + c, {}, (names + '   ·   ').repeat(4))),
    h('h1', {}, 'One photo.', h('br'), h('em', {}, `${STOCKS.length} films.`)),
    h('p', {}, 'Drop a RAW and watch it develop on every stock at once. Pick the one that feels right, tune it, then save the look as a recipe and run it on a whole shoot.'),
    h('div.cta', {}, h('button.btn.hot', { onclick: pickPhotos }, 'Choose photos or a folder')));
}
function wallView() {
  const tray = S.photos.length > 1 ? h('div.tray', {}, ...S.photos.map((p, i) => {
    const b = h('button' + (i === S.cur ? '.on' : ''), { title: p.name, onclick: () => i !== S.cur && loadPhoto(i) }), im = h('img');
    b.append(im); lab.thumbnail(p.path).then((t) => { if (t.url) im.src = t.url; }).catch(() => {}); return b;
  })) : null;
  return h('div.wallwrap', {},
    h('div.tools', {},
      h('div.chips', {}, ...CATS.map(([k, n]) => h('button.chip' + (S.filter === k ? '.on' : ''), { onclick: () => { S.filter = k; render(); } }, n))),
      h('input', { type: 'search', placeholder: 'Search films', value: S.q, oninput: (e) => { S.q = e.target.value; paintGrid(); } }),
      h('select', { onchange: (e) => { S.sort = e.target.value; paintGrid(); } }, ...SORTS.filter(([k]) => k !== 'match' || S.refSig).map(([k, n]) => h('option', { value: k, selected: S.sort === k }, n))),
      h('div.sp'),
      h('span.mono', { id: 'count' }, ''),
      h('input', { type: 'range', min: 160, max: 420, value: S.size, style: { width: '110px' }, title: 'Tile size', oninput: (e) => { S.size = +e.target.value; $('.grid').style.setProperty('--ts', S.size + 'px'); } })),
    h('div', {}, S.ref ? h('div.banner', {}, h('img', { src: S.ref.url }), `Matching the look of ${S.ref.name}. The % is how close each film gets this photo to it.`, h('div.sp'), h('button.btn', { onclick: () => { S.ref = null; S.refSig = null; S.sort = 'film'; render(); } }, 'Clear')) : null, tray, h('div.prog', {}, h('i'))),
    h('div.grid', { style: { '--ts': S.size + 'px' } }));
}
function studioView() {
  const s = byKey(S.sel), bl = BLURBS[s.key] || {}, st = STATS[s.key] || {};
  const slider = (name, key, min, max, step, fmt) => {
    const val = h('b', {}, fmt(S.r[key])), inp = h('input', { type: 'range', min, max, step, value: S.r[key], oninput: (e) => { S.r[key] = +e.target.value; val.textContent = fmt(S.r[key]); studioDraw(); }, ondblclick: () => { S.r[key] = key === 'mix' ? 1 : key === 'push' || key === 'ev' ? 0 : 1; inp.value = S.r[key]; val.textContent = fmt(S.r[key]); studioDraw(); } });
    return h('div.sl', {}, h('div.h', {}, h('span.lab', {}, name), val), inp);
  };
  const list = ordered();
  const deck = h('div.deck', {}, ...list.map((x) => {
    const t = S.tiles.get(x.key), b = h('button' + (x.key === S.sel ? '.on' : ''), { title: `${x.brand} ${x.name}`, onclick: () => { S.sel = x.key; render(); studioDraw(); } });
    if (t && t.canvas) { const c = h('canvas', { width: t.canvas.width, height: t.canvas.height }); c.getContext('2d').drawImage(t.canvas, 0, 0); b.append(c); } else b.append(h('div', { style: { width: '120px', height: '100%' } }));
    b.append(h('span', {}, x.name)); return b;
  }));
  requestAnimationFrame(() => deck.querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' }));
  return h('div.studio', {},
    h('div.stage', {}, h('canvas'), h('div.badge', {}, ''), h('div.busy'), h('button.btn.back', { onclick: () => { S.view = 'wall'; render(); } }, '← The wall')),
    deck,
    h('aside.side', {},
      h('div.lab', {}, s.brand), h('h2', {}, s.name),
      bl.cls ? h('div.cls', {}, bl.cls) : null, h('div.line', {}, bl.line || s.note),
      h('div.tags', {}, h('span.tag', {}, `ISO ${s.iso}`), h('span.tag', {}, s.process), h('span.tag', {}, s.mono ? 'Black & white' : s.slide ? 'Slide' : 'Colour')),
      h('div.stats', {}, ...STAT_ROWS.filter(([, k]) => !(s.mono && k === 'warmth')).flatMap(([n, k]) => [h('span.lab', {}, n), h('div.bar', {}, h('i', { style: { width: `${(st[k] ?? 5) * 10}%` } }))])),
      slider('Strength', 'mix', 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`),
      slider('Exposure', 'ev', -2, 2, 0.1, (v) => (v > 0 ? '+' : '') + v.toFixed(1)),
      slider('Push / pull', 'push', -2, 2, 1, (v) => (v ? (v > 0 ? '+' : '') + v + ' stop' : 'box speed')),
      slider('Grain', 'grain', 0, 2, 0.05, (v) => v === 1 ? 'as the film' : v.toFixed(2) + '×'),
      slider('Halation', 'hal', 0, 2, 0.05, (v) => v === 1 ? 'as the film' : v.toFixed(2) + '×'),
      h('div.sl', {}, h('div.h', {}, h('span.lab', {}, 'White balance')), h('div.seg', {}, ...[['shot', 'As shot'], ['film', 'Film’s own']].map(([k, n]) => h('button' + (S.r.wb === k ? '.on' : ''), { onclick: () => { S.r.wb = k; render(); studioDraw(); } }, n)))),
      h('div.acts', {}, h('button.btn', { onclick: () => { recipes().push(snapshot(s.name)); saveSettings(); toast('Saved as a recipe.'); } }, 'Save recipe'), h('button.btn.hot', { onclick: exportCurrent }, 'Export JPEG')),
      h('div.hints', {}, h('div', {}, h('kbd', {}, '←'), ' ', h('kbd', {}, '→'), '  next film'), h('div', {}, h('kbd', {}, 'Space'), '  hold for the original'), h('div', {}, h('kbd', {}, 'D'), '  surprise me   ', h('kbd', {}, 'Esc'), '  back'))));
}

// ---------- keys and drops
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.querySelector('.drawer')) { closeDrawer(); return; }
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range') return;
  if (S.view === 'studio') {
    if (e.key === 'ArrowRight') { nav(1); e.preventDefault(); } else if (e.key === 'ArrowLeft') { nav(-1); e.preventDefault(); }
    else if (e.key === ' ' && !peek) { e.preventDefault(); peek = true; studioDraw().then(paintStage); paintStage(); }
    else if (e.key === 'Escape') { S.view = 'wall'; render(); }
    else if (e.key.toLowerCase() === 'd') dice();
  } else if (S.view === 'wall' && e.key.toLowerCase() === 'd') dice();
  if (e.key === 'Escape') closeDrawer();
});
addEventListener('keyup', (e) => { if (e.key === ' ' && peek) { peek = false; paintStage(); } });
addEventListener('resize', () => { if (S.view === 'studio') paintStage(); });
let dragN = 0;
addEventListener('dragenter', (e) => { e.preventDefault(); dragN++; document.body.classList.add('dragging'); });
addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; document.body.classList.remove('dragging'); } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', async (e) => {
  e.preventDefault(); dragN = 0; document.body.classList.remove('dragging');
  const paths = [...e.dataTransfer.files].map((f) => api.pathFor(f)).filter(Boolean);
  if (paths.length) openPhotos((await api.resolve(paths)).files);
});

// ---------- start
(async () => {
  INFO = await api.info(); SEP = INFO.platform === 'win32' ? '\\' : '/';
  SETTINGS = await api.getSettings();
  STOCKS = await lab.loadStocks();
  try { STATS = await (await fetch('films/stats.json')).json(); BLURBS = await (await fetch('films/blurbs.json')).json(); } catch {}
  render();
  window.__S = S; window.__sr = { openPhotos, openStudio, pickRef, dice };
})();
