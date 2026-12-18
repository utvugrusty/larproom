// The Develop module: the photo, big, drawn by the GPU; tools on top of it; panels on either side.
import { h, $, icon, toast, slider, panel, seg, select, check, clamp, dialog, prompt2, menu, mod, KEY } from './ui.js';
import * as cat from './catalog.js';
import { C } from './catalog.js';
import { V, onView, activePhoto, pushHistory, refresh, actions, groupPicker, step } from './app.js';
import { Pipeline } from './gl/pipeline.js';
import { decodeHalf, decodeFull, shrink } from './raw.js';
import { clone, complete, fresh, geometry, toSrc, fromSrc, cropSize, oriented, constrain, ratioValue, RATIOS, wbFrom, newMaskAdj, MASK_ADJ, pick, apply, GROUPS, DEFAULT_GROUPS } from './model.js';
import { panels, getPath, setPath } from './dpanels.js';
import { brushFor } from './brush.js';
import { renderThumb, seedOf } from './background.js';

const BG = [0.09, 0.09, 0.1];
const BUILTIN = [
  { id: 'b-clean', name: 'Clean and bright', part: { film: { ...fresh().film }, contrast: 10, highlights: -30, shadows: 25, vibrance: 15, clarity: 8 } },
  { id: 'b-portra', name: 'Soft portrait film', part: { film: { ...fresh().film, stock: 'portra400' }, contrast: -8, highlights: -20, shadows: 10, texture: -10 } },
  { id: 'b-gold', name: 'Golden afternoon', part: { film: { ...fresh().film, stock: 'gold200', bloom: 25 }, temp: 12, vibrance: 10 } },
  { id: 'b-night', name: 'Night cine', part: { film: { ...fresh().film, stock: 'cinestill800t', halation: 160, bloom: 35, push: 1 }, temp: -10, shadows: 10 } },
  { id: 'b-bw', name: 'Punchy black & white', part: { film: { ...fresh().film, stock: 'hp5', push: 1, grain: 130 }, contrast: 25, clarity: 15 } },
  { id: 'b-faded', name: 'Faded matte', part: { curve: { m: [[0, 0.1], [0.3, 0.3], [0.75, 0.78], [1, 0.95]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0.04], [1, 0.97]] }, saturation: -12, film: { ...fresh().film, stock: 'portra160' } } },
];

export function Develop() {
  let root = null, canvas, over, P = null, wrap, toolbarEl, rightBody, leftEl, histCv, histInfo, zoomLbl, loadingEl;
  let p = null, E = null, src = null, full = null, dec = null, loadToken = 0, fullLoading = false;
  let zoom = 'fit', center = [0.5, 0.5], mode = 'after', clip = false, tool = null, maskSel = -1, showMask = false, hoverStock = null, constrainCrop = true;
  let layout = null, hist = null, histListeners = new Set(), offView = null, thumbT = null, dirtyThumb = false;
  let healOpts = { mode: 'heal', r: 0.03, feather: 50, opacity: 100 }, brushOpts = { r: 0.03, feather: 60, flow: 100, erase: false }, spotSel = -1, creating = null, ratioLock = true;
  const dpr = () => window.devicePixelRatio || 1;
  const stock = (k) => cat.stockOf(k);
  const ED = () => {                       // what's drawn: the edit, or the uncropped canvas while cropping, or a film being tried
    let e = E;
    if (hoverStock !== null) { e = clone(e); e.film.stock = hoverStock || null; }
    if (tool === 'crop') { e = e === E ? clone(e) : e; e.crop = { ...e.crop, x0: 0, y0: 0, x1: 1, y1: 1 }; }
    return e;
  };

  // ---------- drawing
  let dirty = false, busy = false;
  function draw() { dirty = true; if (!busy) loop(); }
  async function loop() {
    busy = true;
    try { while (dirty) { dirty = false; await renderNow(); await new Promise((r) => requestAnimationFrame(r)); } }
    catch (err) { console.error(err); toast('Drawing failed: ' + err.message, 6000); }
    busy = false;
  }
  function areaLayout(e, area, s) {
    const fullS = { w: s.full.w, h: s.full.h }, cs = cropSize(fullS, e), m = 18 * area[4];
    const fit = Math.min((area[2] - 2 * m) / cs.w, (area[3] - 2 * m) / cs.h);
    const z = zoom === 'fit' ? fit : zoom * area[4] / dpr();
    const outW = Math.max(8, Math.round(cs.w * z)), outH = Math.max(8, Math.round(cs.h * z));
    const ax = (n, a0, aw, c) => {
      if (n <= aw) return { r0: 0, rw: n, at: Math.round(a0 + (aw - n) / 2) };
      const r0 = Math.round(clamp(c * n - aw / 2, 0, n - aw)); return { r0, rw: Math.round(aw), at: Math.round(a0) };
    };
    const X = ax(outW, area[0], area[2], center[0]), Y = ax(outH, area[1], area[3], center[1]);
    return { outW, outH, region: [X.r0, Y.r0, X.rw, Y.rw], at: [X.at, Y.at], z, fit, cs };
  }
  async function renderNow() {
    if (!P || !src || !E) return;
    // while a slider moves on a high-density screen, draw at one pixel per point; sharpen up once it stops
    const live = performance.now() - lastInput < 180 && dpr() > 1.2, K = live ? 1 : dpr();
    if (live) { clearTimeout(sharpT); sharpT = setTimeout(draw, 220); }
    const W = Math.max(16, Math.round(wrap.clientWidth * K)), H = Math.max(16, Math.round(wrap.clientHeight * K));
    const T = P.screen(W, H); P.clear(T, BG);
    const e = ED();
    // pick the source: full size once we're past what the half-size decode can show
    let s = src;
    const L0 = areaLayout(e, [0, 0, W, H, K], src);
    if (L0.outW > src.w * (e.crop.x1 - e.crop.x0) * 1.15 && !(tool === 'crop')) { if (full) s = full; else loadFull(); }
    const one = async (area, before) => {
      const L = areaLayout(e, area, s);
      const shown = (e.masks || []).filter((m) => m.on !== false).slice(0, 8);
      const sm = showMask && maskSel >= 0 && E.masks[maskSel] ? shown.indexOf(E.masks[maskSel]) : -1;
      await P.render({ src: s, edit: e, stock: stock(e.film.stock), outW: L.outW, outH: L.outH, region: L.region, dest: T, at: L.at, clip, bg: BG, seed: seedOf(p), before, brush: brushFor(e, s), showMask: before ? -1 : sm });
      return L;
    };
    if (mode === 'split' && tool !== 'crop') {
      const half = Math.floor(W / 2);
      const Lb = await one([0, 0, half - 2, H, K], true); layout = await one([half + 2, 0, W - half - 2, H, K], false); layout.before = Lb;
    } else layout = await one([0, 0, W, H, K], mode === 'before');
    layout.W = W; layout.H = H; layout.k = K;
    P.present(T);
    canvas.style.width = W / K + 'px'; canvas.style.height = H / K + 'px';
    const pct = Math.round((layout.z * 100 * dpr()) / K);
    zoomLbl.textContent = zoom === 'fit' ? `Fit \u00B7 ${pct}%` : `${pct}%`;
    paintOverlay();
    clearTimeout(histT); histT = setTimeout(() => { try { histogram(T); } catch {} }, 120);
    if (loadingEl) loadingEl.classList.remove('on');
  }
  let histT;
  function histogram(T) {
    if (!layout) return;
    const L = layout, smp = P.sample(T, [L.at[0], L.at[1], L.region[2], L.region[3]], 256);
    const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256), l = new Uint32Array(256), d = smp.data;
    for (let i = 0; i < d.length; i += 4) { r[d[i]]++; g[d[i + 1]]++; b[d[i + 2]]++; l[Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])]++; }
    hist = { r, g, b, l, n: d.length / 4 };
    drawHist(); histListeners.forEach((fn) => fn());
  }
  function drawHist() {
    if (!histCv || !hist) return;
    const c = histCv, g = c.getContext('2d'), W = c.width, H = c.height;
    g.clearRect(0, 0, W, H); g.fillStyle = '#141416'; g.fillRect(0, 0, W, H);
    const mx = Math.max(1, ...[hist.r, hist.g, hist.b].flatMap((a) => [...a.slice(2, 254)]));
    g.globalCompositeOperation = 'screen';
    for (const [a, col] of [[hist.r, '#e0404099'], [hist.g, '#40c05099'], [hist.b, '#4070f099']]) {
      g.fillStyle = col; g.beginPath(); g.moveTo(0, H);
      for (let i = 0; i < 256; i++) g.lineTo((i / 255) * W, H - Math.min(1, Math.sqrt(a[i] / mx)) * (H - 6));
      g.lineTo(W, H); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    const lo = (hist.l[0] + hist.l[1]) / hist.n, hi = (hist.l[254] + hist.l[255]) / hist.n;
    g.fillStyle = lo > 0.002 ? '#7aa0ff' : '#555'; g.beginPath(); g.moveTo(4, 4); g.lineTo(18, 4); g.lineTo(4, 18); g.fill();
    g.fillStyle = hi > 0.002 ? '#ff6a6a' : '#555'; g.beginPath(); g.moveTo(W - 4, 4); g.lineTo(W - 18, 4); g.lineTo(W - 4, 18); g.fill();
  }

  // ---------- loading a photo
  async function open(q) {
    if (p && p !== q) await saveThumb();
    const token = ++loadToken;
    p = q; E = cat.editOf(p); full && P.freeSource(full); full = null; fullLoading = false; dec = null; zoom = 'fit'; center = [0.5, 0.5]; maskSel = -1; spotSel = -1; hoverStock = null;
    if (!p.hist) p.hist = { steps: [{ label: 'Opened', e: clone(E) }], at: 0 };
    rebuild(); paintLeft();
    if (loadingEl) { loadingEl.classList.add('on'); const u = cat.thumbOf(p); loadingEl.style.backgroundImage = u ? `url(${u})` : ''; }
    let d;
    try { d = await half(cat.pathOf(p)); } catch (err) { if (token === loadToken) toast(err.message, 6000); return; }
    if (token !== loadToken) return;
    dec = d; cat.setMeta(p, d.meta);
    const old = src; src = P.setSource(Math.max(d.img.width, d.img.height) > P.max ? shrink(d.img, P.max) : d.img, d.meta);
    if (old) P.freeSource(old);
    // like Lightroom's "auto tone" preference: a RAW opened for the first time gets a starting point
    // (not for a JPEG, and not for a DNG that brings its own look, like iPhone ProRAW: that already looks right)
    if (C.settings.autoTone !== false && !d.meta.rendered && !d.meta.tone && !cat.isEdited(p) && !p.f.autoDone) { p.f.autoDone = true; autoTone(true); rebuild(); }
    paintInfo(); draw();
    const i = V.list.indexOf(p), nx = V.list[i + 1]; if (nx) setTimeout(() => { if (token === loadToken) half(cat.pathOf(nx)).catch(() => {}); }, 600);
    if (!cat.isEdited(p) || p.f.thumb !== cat.hashEdit(p)) { dirtyThumb = true; clearTimeout(thumbT); thumbT = setTimeout(saveThumb, 1500); }
  }
  const cache = new Map();          // a few half-size decodes, the next photo fetched ahead
  function half(path) {
    if (!cache.has(path)) { cache.set(path, decodeHalf(path)); cache.get(path).catch(() => cache.delete(path)); }
    const d = cache.get(path); cache.delete(path); cache.set(path, d);
    while (cache.size > 3) cache.delete(cache.keys().next().value);
    return d;
  }
  async function loadFull() {
    if (fullLoading || full || !p) return;
    fullLoading = true; const token = loadToken;
    zoomLbl.textContent += ' \u00B7 loading full size\u2026';
    try {
      const d = await decodeFull(cat.pathOf(p));
      if (token !== loadToken) return;
      const img = Math.max(d.img.width, d.img.height) > P.max ? shrink(d.img, P.max) : d.img;
      full = P.setSource(img, d.meta);
      draw();
    } catch (err) { toast('Couldn\u2019t load the full-size picture: ' + err.message, 5000); }
  }
  async function saveThumb() {
    clearTimeout(thumbT);
    if (!p || !dec || !dirtyThumb) return;
    dirtyThumb = false;
    const q = p, d = dec;
    try { const b = await renderThumb(q, d); if (b) await cat.putThumb(q, b); } catch (err) { console.warn('thumb', err); }
  }

  // ---------- changing the edit
  const ctx = {
    E: () => E, src: () => src || { w: 3, h: 2, full: { w: 3, h: 2 } }, hist: () => hist, onHist: (fn) => histListeners.add(fn),
    input: (path, v) => { setPath(E, path, v); lastInput = performance.now(); draw(); },
    commit: (label) => commit(label),
    preview: (k) => { const was = hoverStock; hoverStock = k; if (was !== k) { clearTimeout(prevT); prevT = setTimeout(draw, k === null ? 0 : 90); } },
    rebuild: () => rebuild(), autoTone, pickWB: () => setTool(tool === 'wb' ? null : 'wb'),
    constrainOn: (v) => { if (v !== undefined) constrainCrop = v; return constrainCrop; },
  };
  let prevT, lastInput = 0, sharpT;
  function commit(label) {
    if (!p) return;
    pushHistory(p, label, E); cat.setEdit(p, E, true);
    dirtyThumb = true; clearTimeout(thumbT); thumbT = setTimeout(saveThumb, 2500);
    paintHistory(); refresh('edit');
  }
  function setEdit(e, label) { E = complete(clone(e)); if (label) commit(label); else { cat.setEdit(p, E, true); dirtyThumb = true; clearTimeout(thumbT); thumbT = setTimeout(saveThumb, 2500); refresh('edit'); } rebuild(); paintLeft(); draw(); }
  function undo() { const H = p && p.hist; if (!H || H.at <= 0) return; H.at--; jump(); }
  function redo() { const H = p && p.hist; if (!H || H.at >= H.steps.length - 1) return; H.at++; jump(); }
  function jump() { const H = p.hist; E = complete(clone(H.steps[H.at].e)); cat.setEdit(p, E, true); dirtyThumb = true; clearTimeout(thumbT); thumbT = setTimeout(saveThumb, 2500); rebuild(); paintHistory(); draw(); refresh('edit'); toast(`${H.at < H.steps.length - 1 ? 'Back to' : 'At'}: ${H.steps[H.at].label}`, 1200); }
  // Auto: brightness from a centre-weighted average (without burning the highlights), then contrast and the
  // end points from how spread out the light is. Like Lightroom's Auto, a starting point, not a finished edit.
  function autoTone(quiet) {
    if (!dec || !src) return;
    const img = shrink(dec.img, 700), d = img.data, w = img.width, hh = img.height, off = Math.log2(src.gain || 1) + (src.baseEV || 0);
    const L = []; let acc = 0, ws = 0;
    for (let y = 0; y < hh; y += 2) for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 3, l = Math.max(1e-5, (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 65535), cw = 1 + Math.max(0, 1 - Math.hypot(x / w - 0.5, y / hh - 0.5) * 2);
      acc += cw * Math.log2(l); ws += cw; L.push(l);
    }
    L.sort((a, b) => a - b);
    const pct = (q) => L[Math.min(L.length - 1, Math.floor(q * L.length))];
    const key = 2 ** (acc / ws), hi = pct(0.995);
    let ev = Math.min(Math.log2(0.15 / key), Math.log2(1.7 / hi));
    ev = clamp(Math.round(ev * 100) / 100, -5, 5);
    const g = 2 ** ev, spread = Math.log2(pct(0.95) * g + 1e-4) - Math.log2(pct(0.05) * g + 1e-4);
    const lo = pct(0.005) * g, top = hi * g;
    Object.assign(E, {
      exposure: clamp(Math.round((ev - off) * 100) / 100, -5, 5),
      contrast: Math.round(clamp((7.5 - spread) * 7, -10, 35)),
      highlights: -Math.round(clamp((top - 0.9) * 60, 0, 60)),
      shadows: Math.round(clamp((0.02 - pct(0.1) * g) * 1500, 0, 45)),
      whites: Math.round(clamp((0.9 - top) * 40, -20, 30)),
      blacks: Math.round(clamp(-(lo - 0.002) * 2500, -30, 10)),
      vibrance: E.vibrance || 12,
    });
    commit('Auto tone'); if (!quiet) { rebuild(); draw(); }
  }

  // ---------- panels
  function rebuild() {
    if (!rightBody) return;
    const sc = rightBody.scrollTop;
    histListeners = new Set();
    rightBody.replaceChildren(...(tool ? [toolDrawer()] : []), ...panels(ctx), h('div.rfoot', {},
      h('button.btn', { onclick: () => prevSettings(), title: 'Settings from the photo before this one' }, 'Previous'),
      h('button.btn', { onclick: () => { setEdit(cat.freshOf(p), 'Reset'); } }, 'Reset')));
    rightBody.scrollTop = sc;
    paintTools();
  }
  function prevSettings() {
    const i = V.list.findIndex((q) => q.key === p.key), q = V.list[i - 1];
    if (!q) return toast('No photo before this one.');
    setEdit(apply(E, pick(cat.editOf(q), DEFAULT_GROUPS)), 'Previous settings');
  }
  function paintInfo() {
    if (!histInfo || !p) return;
    const m = p.f.meta || {};
    const sh = m.shutter ? (m.shutter >= 1 ? `${m.shutter}s` : `1/${Math.round(1 / m.shutter)}s`) : '';
    histInfo.textContent = [m.iso ? `ISO ${m.iso}` : '', m.focal ? `${Math.round(m.focal)} mm` : '', m.aperture ? `f/${m.aperture}` : '', sh].filter(Boolean).join('    ');
  }

  // ---------- left: navigator, presets, snapshots, history
  let histList, snapList, presetList, navCv;
  function paintLeft() {
    if (!leftEl) return;
    navCv = h('canvas.nav', { width: 300, height: 200 });
    histList = h('div.hist'); snapList = h('div.snaps'); presetList = h('div.presets');
    leftEl.replaceChildren(
      panel('nav', 'Navigator', navCv, { open: true }),
      panel('presets', 'Presets', presetList, { open: true, actions: h('button.mini', { title: 'Make a preset from this photo', onclick: newPreset }, icon('plus', 13)) }),
      panel('snaps', 'Snapshots', snapList, { actions: h('button.mini', { title: 'Take a snapshot', onclick: newSnapshot }, icon('plus', 13)) }),
      panel('history', 'History', histList, { open: true, actions: h('button.mini', { title: 'Clear history', onclick: () => { if (p && p.hist) { p.hist.steps = [p.hist.steps[p.hist.at]]; p.hist.at = 0; paintHistory(); } } }, icon('trash', 13)) }),
      h('div.sp'),
      h('div.leftfoot.two', {}, h('button.btn', { onclick: () => actions.copy(true) }, 'Copy\u2026'), h('button.btn', { onclick: () => actions.paste() }, 'Paste')));
    paintPresets(); paintSnaps(); paintHistory(); paintNav();
    navCv.addEventListener('mousedown', (ev) => { const r = navCv.getBoundingClientRect(); const go = (e2) => { center = [clamp((e2.clientX - r.left) / r.width, 0, 1), clamp((e2.clientY - r.top) / r.height, 0, 1)]; if (zoom === 'fit') zoom = 1; draw(); paintNav(); }; go(ev); const mv = (e2) => go(e2), up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); }; addEventListener('mousemove', mv); addEventListener('mouseup', up); });
  }
  function paintNav() {
    if (!navCv || !p) return;
    const u = cat.thumbOf(p), g = navCv.getContext('2d');
    const img = new Image();
    img.onload = () => {
      const k = Math.min(navCv.width / img.width, navCv.height / img.height), w = img.width * k, hh = img.height * k, x = (navCv.width - w) / 2, y = (navCv.height - hh) / 2;
      g.clearRect(0, 0, navCv.width, navCv.height); g.drawImage(img, x, y, w, hh);
      if (layout && zoom !== 'fit') { const L = layout; g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(x + (L.region[0] / L.outW) * w, y + (L.region[1] / L.outH) * hh, (L.region[2] / L.outW) * w, (L.region[3] / L.outH) * hh); }
    };
    if (u) img.src = u;
  }
  function paintHistory() {
    if (!histList || !p || !p.hist) return;
    const H = p.hist;
    histList.replaceChildren(...H.steps.map((s, i) => h('button.hitem' + (i === H.at ? '.on' : '') + (i > H.at ? '.future' : ''), { onclick: () => { H.at = i; jump(); } }, s.label)).reverse());
  }
  function paintSnaps() {
    if (!snapList || !p) return;
    const list = p.f.snaps || [];
    snapList.replaceChildren(...(list.length ? list.map((s, i) => h('button.hitem', { onclick: () => setEdit(cat.completeFor(p, s.e), `Snapshot: ${s.name}`), oncontextmenu: (ev) => menu(ev, [
      { label: 'Update with current settings', fn: () => { s.e = cat.compact(E, cat.baseOf(p)); cat.save(p.A); toast('Snapshot updated.'); } },
      { label: 'Rename\u2026', fn: async () => { const n = await prompt2('Rename snapshot', 'Name', s.name); if (n) { s.name = n; cat.save(p.A); paintSnaps(); } } },
      { label: 'Delete', fn: () => { list.splice(i, 1); cat.save(p.A); paintSnaps(); } }]) }, s.name)) : [h('p.hint', {}, 'Snapshots keep a version of this photo\u2019s edit to come back to.')]));
  }
  async function newSnapshot() { const n = await prompt2('New snapshot', 'Name', new Date().toLocaleString()); if (!n) return; (p.f.snaps ||= []).push({ name: n, e: cat.compact(E, cat.baseOf(p)) }); cat.save(p.A); paintSnaps(); }
  function paintPresets() {
    if (!presetList) return;
    const user = C.settings.presets || [];
    const row = (pr, mine) => h('button.hitem', { onclick: () => { clearTimeout(prevT); prevPreset = null; const base = savedE || E; savedE = null; setEdit(apply(base, pr.part), `Preset: ${pr.name}`); }, title: mine ? 'Right-click to rename or delete' : '',
      oncontextmenu: mine ? (ev) => menu(ev, [{ label: 'Update with current settings', fn: () => { pr.part = pick(E, pr.groups || DEFAULT_GROUPS); cat.saveSettings(); toast('Preset updated.'); } }, { label: 'Rename\u2026', fn: async () => { const n = await prompt2('Rename preset', 'Name', pr.name); if (n) { pr.name = n; cat.saveSettings(); paintPresets(); } } }, { label: 'Delete', fn: () => { C.settings.presets = user.filter((x) => x !== pr); cat.saveSettings(); paintPresets(); } }]) : null,
      onmouseenter: () => { prevPreset = pr; clearTimeout(prevT); prevT = setTimeout(() => { if (prevPreset === pr) { savedE = savedE || E; E = apply(savedE, pr.part); draw(); } }, 200); },
      onmouseleave: () => { prevPreset = null; clearTimeout(prevT); if (savedE) { E = savedE; savedE = null; draw(); } } }, pr.name);
    presetList.replaceChildren(h('div.fgroup', {}, 'Your presets'), ...(user.length ? user.map((pr) => row(pr, true)) : [h('p.hint', {}, 'Use + to save this photo\u2019s look as a preset.')]), h('div.fgroup', {}, 'Built in'), ...BUILTIN.map((pr) => row(pr, false)));
  }
  let prevPreset = null, savedE = null;
  async function newPreset() {
    const name = h('input.text', { value: 'My preset' }), g = groupPicker(DEFAULT_GROUPS);
    const r = await dialog('New preset', h('div', {}, h('label.field', {}, h('span', {}, 'Name'), name), h('p.hint', {}, 'Include these settings:'), g), [{ label: 'Cancel', value: null }, { label: 'Create', primary: true, value: () => ({ name: name.value.trim() || 'Preset', groups: g.value() }) }]);
    if (!r) return;
    (C.settings.presets ||= []).push({ id: Math.random().toString(36).slice(2), name: r.name, groups: r.groups, part: pick(E, r.groups) });
    cat.saveSettings(); paintPresets(); toast(`Preset \u201C${r.name}\u201D saved.`);
  }

  // ---------- tools: crop, spot removal, masks, white balance picker
  let toolBtns = {};
  function setTool(t) {
    if (tool === 'crop' && t !== 'crop') { if (constrainCrop) constrain(src, E); const last = p.hist && p.hist.steps[p.hist.at]; if (!last || JSON.stringify(last.e.crop) !== JSON.stringify(E.crop) || JSON.stringify(last.e.orient) !== JSON.stringify(E.orient)) commit('Crop'); }
    tool = t; creating = null; spotSel = -1;
    if (t === 'mask' && maskSel < 0 && E.masks.length) maskSel = 0;
    if (t !== 'mask') showMask = false;
    wrap.dataset.tool = t || '';
    rebuild(); draw();
  }
  function paintTools() { for (const [k, b] of Object.entries(toolBtns)) b.classList.toggle('on', tool === k); }
  function toolDrawer() {
    if (tool === 'crop') {
      const sel = select(RATIOS, E.crop.ratio || 'orig', (v) => { E.crop.ratio = v; applyRatio(); commit('Aspect ' + v); draw(); });
      return h('section.drawer', {}, h('header', {}, 'Crop & straighten', h('div.sp'), h('button.link', { onclick: () => setTool(null) }, 'Done')),
        h('div.prow', {}, h('span.plabel', {}, 'Aspect'), sel, h('button.mini' + (ratioLock ? '.on' : ''), { title: 'Lock the aspect', onclick: (ev) => { ratioLock = !ratioLock; ev.currentTarget.classList.toggle('on', ratioLock); } }, '\u{1F512}')),
        slider({ label: 'Angle', min: -45, max: 45, step: 0.1, value: E.crop.angle, def: 0, fmt: (v) => v.toFixed(1) + '\u00B0', onInput: (v) => { E.crop.angle = v; if (constrainCrop) constrain(src, E); draw(); }, onChange: () => commit('Straighten') }),
        h('div.prow', {}, h('button.btn', { title: 'Rotate left', onclick: () => turn(-1) }, icon('rotl'), ''), h('button.btn', { title: 'Rotate right', onclick: () => turn(1) }, icon('rotr'), ''), h('button.btn', { title: 'Flip horizontally', onclick: () => { E.orient.flip = !E.orient.flip; commit('Flip'); draw(); } }, icon('flip'), ''), h('div.sp'),
          h('button.link', { onclick: () => { Object.assign(E.crop, { x0: 0, y0: 0, x1: 1, y1: 1, angle: 0 }); commit('Reset crop'); rebuild(); draw(); } }, 'Reset')),
        check('Constrain to image', constrainCrop, (v) => { constrainCrop = v; if (v && constrain(src, E)) { commit('Constrain crop'); draw(); } }),
        h('p.hint', {}, 'Drag the corners or edges. Drag outside the frame to rotate. Enter to finish.'));
    }
    if (tool === 'heal') {
      const s = spotSel >= 0 ? E.spots[spotSel] : null;
      const o = s || healOpts;
      const set = (k, v) => { if (s) { s[k] = v; draw(); } healOpts[k] = v; };
      return h('section.drawer', {}, h('header', {}, 'Spot removal', h('div.sp'), h('button.link', { onclick: () => setTool(null) }, 'Done')),
        seg([['heal', 'Heal'], ['clone', 'Clone']], o.mode, (v) => { set('mode', v); if (s) commit('Spot mode'); }),
        slider({ label: 'Size', min: 2, max: 150, value: Math.round(o.r * 1000), def: 30, onInput: (v) => set('r', v / 1000), onChange: () => s && commit('Spot size') }),
        slider({ label: 'Feather', min: 0, max: 100, value: o.feather, def: 50, onInput: (v) => set('feather', v), onChange: () => s && commit('Spot feather') }),
        slider({ label: 'Opacity', min: 0, max: 100, value: o.opacity, def: 100, onInput: (v) => set('opacity', v), onChange: () => s && commit('Spot opacity') }),
        h('div.prow', {}, h('span.hint', {}, `${E.spots.length} spot${E.spots.length === 1 ? '' : 's'}`), h('div.sp'), s ? h('button.link', { onclick: () => { E.spots.splice(spotSel, 1); spotSel = -1; commit('Delete spot'); rebuild(); draw(); } }, 'Delete spot') : null,
          E.spots.length ? h('button.link', { onclick: () => { E.spots = []; spotSel = -1; commit('Clear spots'); rebuild(); draw(); } }, 'Clear all') : null),
        h('p.hint', {}, 'Click a spot to fix it. Drag either circle to move it. [ and ] change the size.'));
    }
    if (tool === 'mask') return maskDrawer();
    if (tool === 'wb') return h('section.drawer', {}, h('header', {}, 'White balance', h('div.sp'), h('button.link', { onclick: () => setTool(null) }, 'Cancel')), h('p.hint', {}, 'Click something that should be neutral grey or white.'));
    return h('div');
  }
  function turn(d) {
    const c = E.crop, r = E.orient.rot, flip = E.orient.flip;
    E.orient.rot = (r + (d > 0 ? 1 : 3)) & 3;
    // the crop turns with the picture
    const q = d > 0 ? { x0: 1 - c.y1, y0: c.x0, x1: 1 - c.y0, y1: c.x1 } : { x0: c.y0, y0: 1 - c.x1, x1: c.y1, y1: 1 - c.x0 };
    Object.assign(E.crop, q); void flip;
    commit(d > 0 ? 'Rotate right' : 'Rotate left'); draw();
  }
  function applyRatio() {
    const r = ratioValue(E.crop.ratio, src, E); if (!r) return;
    const o = oriented(src, E), Ao = o.w / o.h, c = E.crop, cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
    let w = c.x1 - c.x0, hh = c.y1 - c.y0; const want = r / Ao;   // w / hh in canvas units
    if (w / hh > want) w = hh * want; else hh = w / want;
    Object.assign(c, { x0: cx - w / 2, x1: cx + w / 2, y0: cy - hh / 2, y1: cy + hh / 2 });
    const k = Math.max(1, (c.x1 - c.x0), (c.y1 - c.y0)); if (k > 1) { w /= k; hh /= k; Object.assign(c, { x0: cx - w / 2, x1: cx + w / 2, y0: cy - hh / 2, y1: cy + hh / 2 }); }
    shiftInside(c);
    if (constrainCrop) constrain(src, E);
  }
  const shiftInside = (c) => { for (const [a, b] of [['x0', 'x1'], ['y0', 'y1']]) { if (c[a] < 0) { c[b] -= c[a]; c[a] = 0; } if (c[b] > 1) { c[a] -= c[b] - 1; c[b] = 1; } c[a] = Math.max(0, c[a]); } };

  function maskDrawer() {
    const m = E.masks[maskSel];
    const add = (type) => { creating = type; toast(type === 'brush' ? 'Paint on the photo.' : type === 'linear' ? 'Drag across the photo to place the gradient.' : 'Drag out from the centre to place the ellipse.', 2200); if (type === 'brush') newMask('brush'); rebuild(); };
    const list = h('div.masks', {}, ...E.masks.map((mk, i) => h('div.mitem' + (i === maskSel ? '.on' : ''), { onclick: () => { maskSel = i; creating = null; rebuild(); draw(); } },
      icon(mk.type === 'linear' ? 'linear' : mk.type === 'radial' ? 'radial' : 'brush', 14), h('span', {}, mk.name),
      h('button.mini', { title: mk.on === false ? 'Show' : 'Hide', onclick: (ev) => { ev.stopPropagation(); mk.on = mk.on === false; commit('Toggle mask'); rebuild(); draw(); } }, icon(mk.on === false ? 'eyeoff' : 'eye', 13)),
      h('button.mini', { title: 'Delete', onclick: (ev) => { ev.stopPropagation(); E.masks.splice(i, 1); maskSel = Math.min(maskSel, E.masks.length - 1); commit('Delete mask'); rebuild(); draw(); } }, icon('trash', 13)))));
    const body = [h('header', {}, 'Masks', h('div.sp'), h('button.link', { onclick: () => setTool(null) }, 'Done')),
      h('div.prow.addm', {}, h('button.btn' + (creating === 'linear' ? '.on' : ''), { onclick: () => add('linear'), title: 'Linear gradient (M)' }, icon('linear'), 'Linear'), h('button.btn' + (creating === 'radial' ? '.on' : ''), { onclick: () => add('radial'), title: 'Radial gradient (Shift+M)' }, icon('radial'), 'Radial'), h('button.btn', { onclick: () => add('brush'), title: 'Brush (K)' }, icon('brush'), 'Brush')),
      E.masks.length ? list : h('p.hint', {}, 'Masks change one part of the photo: a gradient across the sky, an ellipse round a face, or what you paint.')];
    if (m) {
      const S = (label, k, min, max, o = {}) => slider({ label, min, max, step: o.step ?? 1, value: m.adj[k] || 0, def: 0, fmt: o.fmt, grad: o.grad, onInput: (v) => { m.adj[k] = v; draw(); }, onChange: (v, f) => f !== v && commit(`Mask ${label.toLowerCase()}`) });
      body.push(h('div.prow', {}, h('span.plabel', {}, m.name), h('div.sp'), check('Show overlay (O)', showMask, (v) => { showMask = v; draw(); }), check('Invert', m.invert, (v) => { m.invert = v; commit('Invert mask'); draw(); })),
        slider({ label: 'Amount', min: 0, max: 100, value: m.amount ?? 100, def: 100, onInput: (v) => { m.amount = v; draw(); }, onChange: () => commit('Mask amount') }));
      if (m.type === 'radial') body.push(slider({ label: 'Feather', min: 0, max: 100, value: m.feather ?? 50, def: 50, onInput: (v) => { m.feather = v; draw(); }, onChange: () => commit('Mask feather') }));
      if (m.type === 'brush') body.push(h('div.prow', {}, seg([[false, 'Add'], [true, 'Erase']], brushOpts.erase, (v) => { brushOpts.erase = v; }), h('div.sp'), h('button.link', { onclick: () => { m.strokes = []; commit('Clear brush'); draw(); } }, 'Clear')),
        slider({ label: 'Size', min: 2, max: 200, value: Math.round(brushOpts.r * 1000), def: 30, onInput: (v) => { brushOpts.r = v / 1000; paintOverlay(); } }),
        slider({ label: 'Feather', min: 0, max: 100, value: brushOpts.feather, def: 60, onInput: (v) => { brushOpts.feather = v; } }),
        slider({ label: 'Flow', min: 1, max: 100, value: brushOpts.flow, def: 100, onInput: (v) => { brushOpts.flow = v; } }));
      body.push(h('div.prow', {}, h('span.plabel', {}, 'Adjust')),
        S('Exposure', 'exposure', -4, 4, { step: 0.01, fmt: (v) => (v > 0 ? '+' : '') + v.toFixed(2) }), S('Temp', 'temp', -100, 100, { grad: 'linear-gradient(90deg, #3d7fd1, #d8d0c0, #e0a23a)' }), S('Tint', 'tint', -100, 100, { grad: 'linear-gradient(90deg, #4cae4c, #d8d0c0, #c64fc6)' }),
        S('Contrast', 'contrast', -100, 100), S('Highlights', 'highlights', -100, 100), S('Shadows', 'shadows', -100, 100), S('Whites', 'whites', -100, 100), S('Blacks', 'blacks', -100, 100),
        S('Saturation', 'saturation', -100, 100), S('Clarity', 'clarity', -100, 100), S('Dehaze', 'dehaze', -100, 100));
    }
    if (E.masks.length >= 8) body.push(h('p.hint', {}, 'Eight masks is the most a photo can have.'));
    return h('section.drawer', {}, ...body);
  }
  function newMask(type, geo = {}) {
    if (E.masks.length >= 8) { toast('A photo can have eight masks.'); return null; }
    const n = E.masks.filter((m) => m.type === type).length + 1;
    const m = { id: Math.random().toString(36).slice(2, 10), type, name: `${type === 'linear' ? 'Linear' : type === 'radial' ? 'Radial' : 'Brush'} ${n}`, on: true, invert: false, amount: 100, adj: newMaskAdj(), ...geo };
    if (type === 'brush') m.strokes = [];
    E.masks.push(m); maskSel = E.masks.length - 1;
    return m;
  }

  // ---------- the overlay: crop frame, spots, mask handles
  const G = () => geometry(src, ED());
  // view (css px) <-> crop uv of what's drawn
  const toQ = (x, y) => { const L = layout, d = L.k; return [(x * d - L.at[0] + L.region[0]) / L.outW, (y * d - L.at[1] + L.region[1]) / L.outH]; };
  const fromQ = (q) => { const L = layout, d = L.k; return [(q[0] * L.outW - L.region[0] + L.at[0]) / d, (q[1] * L.outH - L.region[1] + L.at[1]) / d]; };
  const toS = (x, y) => { const q = toQ(x, y), s = toSrc(G(), q[0], q[1]); return [s.x, s.y, s.inside]; };
  const fromS = (s) => { const q = fromSrc(G(), s[0], s[1]); return fromQ([q.x, q.y]); };
  const svg = (tag, a) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(a)) el.setAttribute(k, v); return el; };
  function paintOverlay() {
    if (!over || !layout || !src) return;
    over.replaceChildren();
    over.setAttribute('width', wrap.clientWidth); over.setAttribute('height', wrap.clientHeight);
    if (tool === 'crop') {
      const c = E.crop, a = fromQ([c.x0, c.y0]), b = fromQ([c.x1, c.y1]), W = wrap.clientWidth, H = wrap.clientHeight;
      over.append(svg('path', { d: `M0 0H${W}V${H}H0Z M${a[0]} ${a[1]}V${b[1]}H${b[0]}V${a[1]}Z`, fill: '#000a', 'fill-rule': 'evenodd' }));
      for (let i = 1; i < 3; i++) { const x = a[0] + ((b[0] - a[0]) * i) / 3, y = a[1] + ((b[1] - a[1]) * i) / 3; over.append(svg('line', { x1: x, y1: a[1], x2: x, y2: b[1], class: 'thin' }), svg('line', { x1: a[0], y1: y, x2: b[0], y2: y, class: 'thin' })); }
      over.append(svg('rect', { x: a[0], y: a[1], width: b[0] - a[0], height: b[1] - a[1], class: 'frame' }));
      for (const [hx, hy] of [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]]) over.append(svg('rect', { x: a[0] + (b[0] - a[0]) * hx - 5, y: a[1] + (b[1] - a[1]) * hy - 5, width: 10, height: 10, class: 'hnd' }));
      return;
    }
    if (tool === 'heal') {
      E.spots.forEach((s, i) => {
        const t = fromS([s.x, s.y]), so = fromS([s.sx, s.sy]), r = Math.abs(fromS([s.x, s.y + s.r])[1] - t[1]) || 10;
        over.append(svg('line', { x1: t[0], y1: t[1], x2: so[0], y2: so[1], class: 'thin' }), svg('circle', { cx: so[0], cy: so[1], r, class: 'spot src' + (i === spotSel ? ' on' : '') }), svg('circle', { cx: t[0], cy: t[1], r, class: 'spot' + (i === spotSel ? ' on' : '') }));
      });
      if (cursor) over.append(svg('circle', { cx: cursor[0], cy: cursor[1], r: Math.max(3, radiusPx(healOpts.r)), class: 'cursor' }));
      return;
    }
    if (tool === 'mask') {
      E.masks.forEach((m, i) => {
        const on = i === maskSel;
        if (m.type === 'linear') {
          const a = fromS(m.a), b = fromS(m.b), dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = (-dy / L) * 2000, ny = (dx / L) * 2000;
          if (on) for (const [p0, cls] of [[a, 'mline'], [[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], 'mline mid'], [b, 'mline']]) over.append(svg('line', { x1: p0[0] - nx, y1: p0[1] - ny, x2: p0[0] + nx, y2: p0[1] + ny, class: cls }));
          if (on) over.append(svg('circle', { cx: a[0], cy: a[1], r: 6, class: 'mh' }), svg('circle', { cx: b[0], cy: b[1], r: 6, class: 'mh' }));
          over.append(svg('circle', { cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, r: 7, class: 'pin' + (on ? ' on' : '') }));
        } else if (m.type === 'radial') {
          const sa = src.w / src.h, pts = [];
          for (let k = 0; k <= 48; k++) { const t = (k / 48) * Math.PI * 2, ca = Math.cos(m.angle || 0), sn = Math.sin(m.angle || 0), ex = Math.cos(t) * m.rx, ey = Math.sin(t) * m.ry; pts.push(fromS([m.c[0] + (ex * ca - ey * sn) / sa, m.c[1] + ex * sn + ey * ca])); }
          if (on) over.append(svg('path', { d: 'M' + pts.map((q) => q.join(' ')).join('L'), class: 'mline ell' }));
          const c = fromS(m.c);
          if (on) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = fromS([m.c[0] + (dx * m.rx) / sa, m.c[1] + dy * m.ry]); over.append(svg('circle', { cx: q[0], cy: q[1], r: 5, class: 'mh' })); }
          over.append(svg('circle', { cx: c[0], cy: c[1], r: 7, class: 'pin' + (on ? ' on' : '') }));
        } else if (m.type === 'brush' && m.strokes.length) {
          const s0 = m.strokes[0].pts[0]; if (s0) { const c = fromS(s0); over.append(svg('circle', { cx: c[0], cy: c[1], r: 7, class: 'pin' + (on ? ' on' : '') })); }
        }
      });
      const m = E.masks[maskSel];
      if (cursor && (creating === 'brush' || (m && m.type === 'brush' && !creating))) { const r = Math.max(3, radiusPx(brushOpts.r)); over.append(svg('circle', { cx: cursor[0], cy: cursor[1], r, class: 'cursor' }), svg('circle', { cx: cursor[0], cy: cursor[1], r: r * (1 - brushOpts.feather / 100), class: 'cursor in' })); }
    }
  }
  const radiusPx = (r) => { if (!cursor) return 10; const s = toS(cursor[0], cursor[1]); return Math.abs(fromS([s[0], s[1] + r])[1] - cursor[1]); };
  let cursor = null;

  // ---------- pointer on the photo
  function hitHandle(x, y) {
    if (tool === 'crop') {
      const c = E.crop, a = fromQ([c.x0, c.y0]), b = fromQ([c.x1, c.y1]);
      for (const [hx, hy] of [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]]) { const px = a[0] + (b[0] - a[0]) * hx, py = a[1] + (b[1] - a[1]) * hy; if (Math.abs(px - x) < 9 && Math.abs(py - y) < 9) return { kind: 'h', hx, hy }; }
      if (x > a[0] && x < b[0] && y > a[1] && y < b[1]) return { kind: 'move' };
      return { kind: 'rotate' };
    }
    return null;
  }
  function onDown(ev) {
    if (ev.button !== 0 || !layout || !src) return;
    const r = wrap.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
    const start = { x, y, E: clone(E), center: center.slice() };
    let move = null, up = null;
    if (tool === 'crop') {
      const hit = hitHandle(x, y), c0 = { ...E.crop }, o = oriented(src, E), Ao = o.w / o.h;
      const q0 = toQ(x, y), cxy = fromQ([(c0.x0 + c0.x1) / 2, (c0.y0 + c0.y1) / 2]), a0 = Math.atan2(y - cxy[1], x - cxy[0]);
      move = (mx, my) => {
        const q = toQ(mx, my), dx = q[0] - q0[0], dy = q[1] - q0[1], c = E.crop;
        if (hit.kind === 'move') { const w = c0.x1 - c0.x0, hh = c0.y1 - c0.y0, t = { x0: clamp(c0.x0 + dx, 0, 1 - w), y0: clamp(c0.y0 + dy, 0, 1 - hh) }; t.x1 = t.x0 + w; t.y1 = t.y0 + hh; if (constrainCrop) { const e2 = clone(E); Object.assign(e2.crop, t); if (constrain(src, e2)) return; } Object.assign(c, t); }
        else if (hit.kind === 'rotate') { const a = Math.atan2(my - cxy[1], mx - cxy[0]); c.angle = clamp(Math.round((start.E.crop.angle + ((a - a0) * 180) / Math.PI) * 10) / 10, -45, 45); if (constrainCrop) constrain(src, E); }
        else {
          let x0 = c0.x0, x1 = c0.x1, y0 = c0.y0, y1 = c0.y1;
          if (hit.hx === 0) x0 = clamp(c0.x0 + dx, 0, x1 - 0.02); if (hit.hx === 1) x1 = clamp(c0.x1 + dx, x0 + 0.02, 1);
          if (hit.hy === 0) y0 = clamp(c0.y0 + dy, 0, y1 - 0.02); if (hit.hy === 1) y1 = clamp(c0.y1 + dy, y0 + 0.02, 1);
          const rv = ratioLock ? ratioValue(E.crop.ratio, src, E) : null;
          if (rv) {
            const want = rv / Ao; let w = x1 - x0, hh = y1 - y0;
            if (hit.hx === 0.5) w = hh * want; else if (hit.hy === 0.5) hh = w / want; else if (w / hh > want) w = hh * want; else hh = w / want;
            if (hit.hx === 0) x0 = x1 - w; else if (hit.hx === 1) x1 = x0 + w; else { const cx = (x0 + x1) / 2; x0 = cx - w / 2; x1 = cx + w / 2; }
            if (hit.hy === 0) y0 = y1 - hh; else if (hit.hy === 1) y1 = y0 + hh; else { const cy = (y0 + y1) / 2; y0 = cy - hh / 2; y1 = cy + hh / 2; }
            if (x0 < 0 || y0 < 0 || x1 > 1 || y1 > 1) return;
          }
          if (constrainCrop) { const t = clone(E); Object.assign(t.crop, { x0, x1, y0, y1 }); if (constrain(src, t)) return; }
          Object.assign(c, { x0, x1, y0, y1 });
        }
        paintOverlay(); if (hit.kind === 'rotate') draw();
      };
      up = () => commit(hit.kind === 'rotate' ? 'Straighten' : 'Crop');
    } else if (tool === 'heal') {
      const s0 = toS(x, y);
      const hitSpot = E.spots.map((s, i) => { const t = fromS([s.x, s.y]), so = fromS([s.sx, s.sy]), rr = Math.max(8, Math.abs(fromS([s.x, s.y + s.r])[1] - t[1])); return Math.hypot(t[0] - x, t[1] - y) < rr ? { i, part: 't' } : Math.hypot(so[0] - x, so[1] - y) < rr ? { i, part: 's' } : null; }).filter(Boolean).pop();
      if (hitSpot) {
        spotSel = hitSpot.i; const sp = E.spots[spotSel], b0 = { ...sp };
        move = (mx, my) => { const s = toS(mx, my), dx = s[0] - s0[0], dy = s[1] - s0[1]; if (hitSpot.part === 't') { sp.x = b0.x + dx; sp.y = b0.y + dy; } else { sp.sx = b0.sx + dx; sp.sy = b0.sy + dy; } paintOverlay(); draw(); };
        up = () => commit('Move spot');
        rebuild();
      } else if (s0[2]) {
        const r0 = healOpts.r, sa = src.w / src.h;
        const fits = (sx, sy) => sx - r0 / sa > 0 && sx + r0 / sa < 1 && sy - r0 > 0 && sy + r0 < 1;
        let src2 = null;
        for (const [dx, dy] of [[2.4, 0], [-2.4, 0], [0, 2.4], [0, -2.4], [1.8, 1.8], [-1.8, -1.8]]) { const sx = s0[0] + (dx * r0) / sa, sy = s0[1] + dy * r0; if (fits(sx, sy)) { src2 = [sx, sy]; break; } }
        src2 = src2 || [s0[0] + (2.4 * r0) / sa, s0[1]];
        E.spots.push({ x: s0[0], y: s0[1], sx: src2[0], sy: src2[1], r: r0, feather: healOpts.feather, opacity: healOpts.opacity, mode: healOpts.mode });
        spotSel = E.spots.length - 1; commit('Add spot'); rebuild(); draw();
        if (E.spots.length >= 32) toast('Thirty-two spots is the most a photo can have.');
      }
    } else if (tool === 'mask') {
      const s0 = toS(x, y), m = E.masks[maskSel];
      if (creating === 'linear' || creating === 'radial') {
        const type = creating; creating = null;
        const mk = newMask(type, type === 'linear' ? { a: [s0[0], s0[1]], b: [s0[0], s0[1] + 0.001] } : { c: [s0[0], s0[1]], rx: 0.01, ry: 0.01, angle: 0, feather: 50 });
        if (!mk) return;
        const sa = src.w / src.h;
        move = (mx, my) => { const s = toS(mx, my); if (type === 'linear') mk.b = [s[0], s[1]]; else { mk.rx = Math.max(0.01, Math.abs(s[0] - s0[0]) * sa); mk.ry = Math.max(0.01, Math.abs(s[1] - s0[1])); if (ev.shiftKey) mk.ry = mk.rx; } paintOverlay(); draw(); };
        up = () => { commit(`Add ${type} mask`); rebuild(); };
        rebuild();
      } else if (m && m.type === 'brush' && !creating) {
        const stroke = { pts: [[s0[0], s0[1]]], r: brushOpts.r, feather: brushOpts.feather, flow: brushOpts.flow, erase: brushOpts.erase || ev.altKey };
        m.strokes.push(stroke); draw();
        move = (mx, my) => { const s = toS(mx, my); stroke.pts.push([s[0], s[1]]); cursor = [mx, my]; draw(); };
        up = () => commit(stroke.erase ? 'Erase brush' : 'Brush');
      } else {
        // grab a handle or a pin
        const sa = src.w / src.h;
        let hit = null;
        E.masks.forEach((mk, i) => {
          const near = (pt, rr = 10) => { const q = fromS(pt); return Math.hypot(q[0] - x, q[1] - y) < rr; };
          if (mk.type === 'linear') { if (i === maskSel && near(mk.a)) hit = { i, part: 'a' }; else if (i === maskSel && near(mk.b)) hit = { i, part: 'b' }; else if (near([(mk.a[0] + mk.b[0]) / 2, (mk.a[1] + mk.b[1]) / 2])) hit = { i, part: 'move' }; }
          else if (mk.type === 'radial') {
            if (i === maskSel) for (const [dx, dy, part] of [[1, 0, 'rx'], [-1, 0, 'rx'], [0, 1, 'ry'], [0, -1, 'ry']]) if (near([mk.c[0] + (dx * mk.rx) / sa, mk.c[1] + dy * mk.ry], 8)) hit = { i, part };
            if (!hit && near(mk.c)) hit = { i, part: 'move' };
          } else if (mk.type === 'brush' && mk.strokes.length && near(mk.strokes[0].pts[0])) hit = { i, part: 'select' };
        });
        if (hit) {
          if (maskSel !== hit.i) { maskSel = hit.i; rebuild(); }
          const mk = E.masks[hit.i], b0 = clone(mk);
          move = (mx, my) => {
            const s = toS(mx, my), dx = s[0] - s0[0], dy = s[1] - s0[1];
            if (hit.part === 'a') mk.a = [b0.a[0] + dx, b0.a[1] + dy]; else if (hit.part === 'b') mk.b = [b0.b[0] + dx, b0.b[1] + dy];
            else if (hit.part === 'move') { if (mk.type === 'linear') { mk.a = [b0.a[0] + dx, b0.a[1] + dy]; mk.b = [b0.b[0] + dx, b0.b[1] + dy]; } else mk.c = [b0.c[0] + dx, b0.c[1] + dy]; }
            else if (hit.part === 'rx') mk.rx = Math.max(0.005, Math.abs(s[0] - mk.c[0]) * sa); else if (hit.part === 'ry') mk.ry = Math.max(0.005, Math.abs(s[1] - mk.c[1]));
            paintOverlay(); draw();
          };
          up = () => { if (hit.part !== 'select') commit('Move mask'); };
        }
      }
    } else if (tool === 'wb') {
      const s = toS(x, y); if (!s[2] || !dec) return;
      const img = dec.img, cx = Math.round(s[0] * (img.width - 1)), cy = Math.round(s[1] * (img.height - 1)), acc = [0, 0, 0];
      for (let yy = -3; yy <= 3; yy++) for (let xx = -3; xx <= 3; xx++) { const px = clamp(cx + xx, 0, img.width - 1), py = clamp(cy + yy, 0, img.height - 1), i = (py * img.width + px) * 3; for (let k = 0; k < 3; k++) acc[k] += img.data[i + k]; }
      Object.assign(E, wbFrom(acc)); setTool(null); commit('White balance picker'); rebuild(); draw();
      return;
    } else {
      // no tool: click zooms in, drag pans when zoomed
      const z0 = layout.z;
      if (zoom === 'fit') { const q = toQ(x, y); let moved = false; move = () => { moved = true; }; up = () => { if (!moved) { zoom = 1; center = [clamp(q[0], 0, 1), clamp(q[1], 0, 1)]; draw(); paintNav(); } }; }
      else {
        let moved = false;
        move = (mx, my) => { moved = true; const d = layout.k; center = [clamp(start.center[0] - ((mx - x) * d) / layout.outW, 0, 1), clamp(start.center[1] - ((my - y) * d) / layout.outH, 0, 1)]; draw(); };
        up = () => { if (!moved) { zoom = 'fit'; draw(); } paintNav(); };
      }
      void z0;
    }
    if (!move && !up) return;
    const mv = (e2) => { const r2 = wrap.getBoundingClientRect(); move && move(e2.clientX - r2.left, e2.clientY - r2.top); };
    const u = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', u); up && up(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', u);
  }
  function onHover(ev) {
    const r = wrap.getBoundingClientRect(); cursor = [ev.clientX - r.left, ev.clientY - r.top];
    if (tool === 'heal' || tool === 'mask') paintOverlay();
    if (tool === 'crop' && layout) { const hit = hitHandle(cursor[0], cursor[1]); wrap.style.cursor = hit.kind === 'move' ? 'move' : hit.kind === 'rotate' ? 'alias' : (hit.hx === 0.5 ? 'ns-resize' : hit.hy === 0.5 ? 'ew-resize' : (hit.hx === hit.hy ? 'nwse-resize' : 'nesw-resize')); }
    else wrap.style.cursor = '';
  }
  function onWheel(ev) {
    if (!layout) return;
    ev.preventDefault();
    const r = wrap.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
    if (ev.ctrlKey || ev.metaKey) {
      const q = toQ(x, y), u = dpr() / layout.k, z = layout.z * u * Math.exp(-ev.deltaY * 0.01);
      zoom = clamp(z, layout.fit * u, 4); if (zoom <= layout.fit * u * 1.001) { zoom = 'fit'; center = [0.5, 0.5]; } else center = [clamp(q[0], 0, 1), clamp(q[1], 0, 1)];
    } else if (zoom !== 'fit') {
      const d = layout.k; center = [clamp(center[0] + (ev.deltaX * d) / layout.outW, 0, 1), clamp(center[1] + (ev.deltaY * d) / layout.outH, 0, 1)];
    }
    draw(); paintNav();
  }

  // ---------- keys
  function key(e) {
    const k = e.key;
    if (mod(e) && k.toLowerCase() === 'z') { e.shiftKey ? redo() : undo(); return true; }
    if (mod(e)) return false;
    if (k === 'Escape') { if (tool) { if (tool === 'crop') { E = complete(clone(p.hist.steps[p.hist.at].e)); } setTool(null); return true; } return false; }
    if (k === 'Enter' && tool) { setTool(null); return true; }
    if (k === 'r' || k === 'R') { setTool(tool === 'crop' ? null : 'crop'); return true; }
    if (k === 'q' || k === 'Q') { setTool(tool === 'heal' ? null : 'heal'); return true; }
    if (k === 'w' || k === 'W') { setTool(tool === 'wb' ? null : 'wb'); return true; }
    if (k === 'M') { setTool('mask'); creating = 'radial'; rebuild(); return true; }
    if (k === 'm') { setTool('mask'); creating = 'linear'; rebuild(); return true; }
    if (k === 'k' || k === 'K') { setTool('mask'); newMask('brush'); rebuild(); return true; }
    if (k === 'o' || k === 'O') { if (tool === 'mask') { showMask = !showMask; rebuild(); draw(); return true; } }
    if (k === '\\') { mode = mode === 'before' ? 'after' : 'before'; paintBar(); draw(); return true; }
    if (k === 'y' || k === 'Y') { mode = mode === 'split' ? 'after' : 'split'; paintBar(); draw(); return true; }
    if (k === 'j' || k === 'J') { clip = !clip; paintBar(); draw(); return true; }
    if (k === 'z' || k === 'Z' || k === ' ') { zoom = zoom === 'fit' ? 1 : 'fit'; if (zoom === 1 && cursor && layout) { const q = toQ(cursor[0], cursor[1]); center = [clamp(q[0], 0, 1), clamp(q[1], 0, 1)]; } draw(); paintNav(); return true; }
    if (k === '[' || k === ']') {
      const f = k === ']' ? 1.15 : 1 / 1.15;
      if (tool === 'heal') { if (spotSel >= 0) { E.spots[spotSel].r = clamp(E.spots[spotSel].r * f, 0.002, 0.15); commit('Spot size'); draw(); } healOpts.r = clamp(healOpts.r * f, 0.002, 0.15); paintOverlay(); return true; }
      if (tool === 'mask') { brushOpts.r = clamp(brushOpts.r * f, 0.002, 0.2); paintOverlay(); return true; }
    }
    if ((k === 'Delete' || k === 'Backspace')) {
      if (tool === 'heal' && spotSel >= 0) { E.spots.splice(spotSel, 1); spotSel = -1; commit('Delete spot'); rebuild(); draw(); return true; }
      if (tool === 'mask' && maskSel >= 0) { E.masks.splice(maskSel, 1); maskSel = E.masks.length - 1; commit('Delete mask'); rebuild(); draw(); return true; }
      return true;
    }
    if (k === 'x' && tool === 'crop') { const r = E.crop.ratio; if (r.includes(':')) { const [a, b] = r.split(':'); E.crop.ratio = `${b}:${a}`; applyRatio(); commit('Swap aspect'); rebuild(); draw(); } return true; }
    return false;
  }

  // ---------- toolbar under the photo
  let barEls = {};
  function paintBar() {
    if (!barEls.ba) return;
    barEls.ba.classList.toggle('on', mode === 'before'); barEls.split.classList.toggle('on', mode === 'split'); barEls.clip.classList.toggle('on', clip);
  }

  return {
    enter({ left, center: mid, right }) {
      leftEl = left;
      if (!canvas) {
        canvas = h('canvas.view'); over = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); over.setAttribute('class', 'over');
        loadingEl = h('div.loading.on');
        wrap = h('div.viewwrap', {}, loadingEl, canvas, over);
        wrap.addEventListener('pointerdown', onDown); wrap.addEventListener('pointermove', onHover); wrap.addEventListener('pointerleave', () => { cursor = null; paintOverlay(); }); wrap.addEventListener('wheel', onWheel, { passive: false });
        new ResizeObserver(() => draw()).observe(wrap);
        canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); src = full = null; toast('The graphics card reset. Picking up again\u2026', 4000); });
        canvas.addEventListener('webglcontextrestored', () => { P = new Pipeline(canvas); const q = p; p = null; if (q) open(q); });
      }
      zoomLbl = h('span.zoom');
      barEls = {
        ba: h('button.tb', { title: 'Before / after (\\)', onclick: () => { mode = mode === 'before' ? 'after' : 'before'; paintBar(); draw(); } }, icon('compare'), 'Before'),
        split: h('button.tb', { title: 'Side by side (Y)', onclick: () => { mode = mode === 'split' ? 'after' : 'split'; paintBar(); draw(); } }, 'Side by side'),
        clip: h('button.tb', { title: 'Clipping warnings (J)', onclick: () => { clip = !clip; paintBar(); draw(); } }, 'Clipping'),
      };
      toolbarEl = h('div.devbar', {}, barEls.ba, barEls.split, barEls.clip, h('div.sp'),
        h('button.tb', { onclick: () => { zoom = 'fit'; center = [0.5, 0.5]; draw(); paintNav(); } }, 'Fit'), h('button.tb', { onclick: () => { zoom = 1; draw(); paintNav(); } }, '100%'), h('button.tb', { onclick: () => { zoom = 2; draw(); paintNav(); } }, '200%'), zoomLbl);
      mid.append(wrap, toolbarEl);
      histCv = h('canvas.histo', { width: 560, height: 200, title: 'Click the corner triangles for clipping warnings', onclick: (ev) => { const r = histCv.getBoundingClientRect(); if (ev.clientY - r.top < 30 && (ev.clientX - r.left < 30 || r.right - ev.clientX < 30)) { clip = !clip; paintBar(); draw(); } } });
      histInfo = h('div.hinfo');
      toolBtns = {
        crop: h('button.tool', { title: 'Crop & straighten (R)', onclick: () => setTool(tool === 'crop' ? null : 'crop') }, icon('crop', 18)),
        heal: h('button.tool', { title: 'Spot removal (Q)', onclick: () => setTool(tool === 'heal' ? null : 'heal') }, icon('heal', 18)),
        mask: h('button.tool', { title: 'Masks', onclick: () => setTool(tool === 'mask' ? null : 'mask') }, icon('mask', 18)),
        wb: h('button.tool', { title: 'White balance picker (W)', onclick: () => setTool(tool === 'wb' ? null : 'wb') }, icon('picker', 18)),
      };
      rightBody = h('div.rbody');
      right.append(h('div.histbox', {}, histCv, histInfo), h('div.tools', {}, ...Object.values(toolBtns)), rightBody);
      try { P = P || new Pipeline(canvas); } catch (err) { wrap.append(h('div.empty', {}, h('h2', {}, 'Can\u2019t draw photos'), h('p', {}, err.message))); return; }
      offView = onView((w) => {
        const q = activePhoto();
        if (q && q !== p) open(q);
        else if (w === 'edit' && q === p && p) { const e2 = cat.editOf(p); if (JSON.stringify(e2) !== JSON.stringify(E)) { E = e2; rebuild(); draw(); } }
      });
      const q = activePhoto();
      if (q) { if (q === p && src) { E = cat.editOf(p); rebuild(); paintLeft(); paintInfo(); draw(); } else { p = null; open(q); } }
    },
    leave() { saveThumb(); if (tool === 'crop') setTool(null); tool = null; offView && offView(); offView = null; rightBody = leftEl = null; layout = null; },
    key, undo, redo,
    menu(id) { if (id === 'undo') { undo(); return true; } if (id === 'redo') { redo(); return true; } return false; },
  };
}
