// The Develop module's panels on the right: Basic, Film, Tone curve, Color mixer, Color grading, Detail, Lens, Transform, Effects.
import { h, icon, slider, panel, seg, select, check, clamp } from './ui.js';
import { BANDS, BAND_HUE, curve256, hueRGB, constrain } from './model.js';
import { C } from './catalog.js';

let BLURBS = {}, STATS = {};
fetch('films/blurbs.json').then((r) => r.json()).then((j) => { BLURBS = j; }).catch(() => {});
fetch('films/stats.json').then((r) => r.json()).then((j) => { STATS = j; }).catch(() => {});

const get = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const setp = (o, path, v) => { const ks = path.split('.'), last = ks.pop(); const t = ks.reduce((a, k) => a[k], o); t[last] = v; };
const KIND = [['neg', 'Colour negative'], ['slide', 'Slide'], ['bw', 'Black & white'], ['cine', 'Cinema'], ['xpro', 'Cross-processed']];
const kindOf = (s) => (s.mono ? 'bw' : s.kind === 'cine' ? 'cine' : s.kind === 'xpro' ? 'xpro' : s.slide ? 'slide' : 'neg');
const TEMP = 'linear-gradient(90deg, #3d7fd1, #d8d0c0, #e0a23a)', TINT = 'linear-gradient(90deg, #4cae4c, #d8d0c0, #c64fc6)';
const hueGrad = (i) => { const a = hueRGB(BAND_HUE[i] - 30), b = hueRGB(BAND_HUE[i] + 30), c = (v) => `rgb(${v.map((x) => Math.round(x * 220)).join(',')})`; return `linear-gradient(90deg, ${c(a)}, ${c(b)})`; };
const satGrad = (i) => { const c = hueRGB(BAND_HUE[i]).map((x) => Math.round(x * 220)); return `linear-gradient(90deg, #888, rgb(${c}))`; };
const lumGrad = (i) => { const c = hueRGB(BAND_HUE[i]).map((x) => Math.round(x * 220)); return `linear-gradient(90deg, #111, rgb(${c}), #fff)`; };
const bandDot = (i) => { const c = hueRGB(BAND_HUE[i]).map((x) => Math.round(x * 230)); return `rgb(${c})`; };

// ctx: { E(), input(path, v), commit(label), preview(stockKey|null), autoTone(), pickWB(), src(), hist(), redraw(), onCrop() }
export function panels(ctx) {
  const E = ctx.E;
  const S = (label, path, min, max, o = {}) => slider({
    label, min, max, step: o.step ?? 1, def: o.def ?? 0, value: get(E(), path), fmt: o.fmt, grad: o.grad, disabled: o.disabled,
    onInput: (v) => ctx.input(path, v), onChange: (v, from) => { if (from !== v) ctx.commit(`${label} ${o.fmt ? o.fmt(v) : (v > 0 ? '+' : '') + (o.step < 1 ? v.toFixed(2) : v)}`); },
  });
  const ev = (v) => (v > 0 ? '+' : '') + v.toFixed(2);
  const e = E();
  const out = [];

  // ---------- Basic
  out.push(panel('basic', 'Basic', [
    h('div.prow', {}, h('span.plabel', {}, 'White balance'), h('button.mini', { title: 'Pick a neutral point (W)', onclick: () => ctx.pickWB() }, icon('picker', 14)),
      h('div.sp'), h('button.link', { onclick: () => { ctx.input('temp', 0); ctx.input('tint', 0); ctx.commit('White balance: as shot'); ctx.rebuild(); } }, 'As shot')),
    S('Temp', 'temp', -100, 100, { grad: TEMP }), S('Tint', 'tint', -100, 100, { grad: TINT }),
    h('div.prow', {}, h('span.plabel', {}, 'Tone'), h('div.sp'), h('button.link', { onclick: () => ctx.autoTone() }, 'Auto')),
    S('Exposure', 'exposure', -5, 5, { step: 0.01, fmt: ev }), S('Contrast', 'contrast', -100, 100),
    S('Highlights', 'highlights', -100, 100), S('Shadows', 'shadows', -100, 100), S('Whites', 'whites', -100, 100), S('Blacks', 'blacks', -100, 100),
    h('div.prow', {}, h('span.plabel', {}, 'Presence')),
    S('Texture', 'texture', -100, 100), S('Clarity', 'clarity', -100, 100), S('Dehaze', 'dehaze', -100, 100), S('Vibrance', 'vibrance', -100, 100), S('Saturation', 'saturation', -100, 100),
  ], { open: true }));

  // ---------- Film
  const st = C.stocks.find((s) => s.key === e.film.stock);
  const on = !!st;
  let q = '';
  const list = h('div.films');
  // the stock list, in groups that fold away; the folds are remembered
  let shut; try { shut = new Set(JSON.parse(localStorage.getItem('filmGroups') || '[]')); } catch { shut = new Set(); }
  const paintList = () => {
    const ql = q.toLowerCase();
    list.replaceChildren(
      h('button.film' + (!st ? '.on' : ''), { onclick: () => setStock(null), onmouseenter: () => ctx.preview(''), onmouseleave: () => ctx.preview(null) }, h('i', { style: { background: '#777' } }), h('span', {}, 'None (neutral)')),
      ...KIND.flatMap(([k, label]) => {
        const ss = C.stocks.filter((s) => kindOf(s) === k && (!ql || `${s.brand} ${s.name} ${s.note}`.toLowerCase().includes(ql)));
        if (!ss.length) return [];
        const open = ql || !shut.has(k), has = st && kindOf(st) === k;
        const head = h('button.fgroup' + (open ? '.open' : ''), { onclick: () => { shut.has(k) ? shut.delete(k) : shut.add(k); try { localStorage.setItem('filmGroups', JSON.stringify([...shut])); } catch {} paintList(); } },
          icon('chevron', 10), h('span', {}, label), h('em', {}, has && !open ? `${st.name} \u00B7 ${ss.length}` : ss.length));
        return [head, ...(open ? ss.map((s) => h('button.film' + (st && st.key === s.key ? '.on' : ''), { title: s.note, onclick: () => setStock(s.key), onmouseenter: () => ctx.preview(s.key), onmouseleave: () => ctx.preview(null) },
          h('i', { class: 'k-' + k }), h('span', {}, h('b', {}, s.name), h('em', {}, s.brand)), h('small', {}, `ISO ${s.iso}`))) : [])];
      }));
    const a = list.querySelector('.film.on'); if (a) requestAnimationFrame(() => { if (a.offsetTop < list.scrollTop || a.offsetTop > list.scrollTop + list.clientHeight - 30) list.scrollTop = a.offsetTop - 60; });
  };
  const collapseAll = (v) => { shut = new Set(v ? KIND.map(([k]) => k) : []); try { localStorage.setItem('filmGroups', JSON.stringify([...shut])); } catch {} paintList(); };
  const setStock = (k) => { ctx.preview(null); ctx.input('film.stock', k); ctx.commit(k ? `Film: ${C.stocks.find((s) => s.key === k).name}` : 'Film: none'); ctx.rebuild(); };
  paintList();
  const stat = (name, v) => h('div.stat', {}, h('span', {}, name), h('i', {}, h('b', { style: { width: `${Math.round(clamp(v, 0, 1) * 100)}%` } })));
  const S2 = STATS[e.film.stock] ? Object.fromEntries(Object.entries(STATS[e.film.stock]).map(([k, v]) => [k, v / 10])) : null, B = BLURBS[e.film.stock] || {};
  out.push(panel('film', 'Film', [
    h('div.filmcard' + (on ? '' : '.none'), {},
      h('div.fc-head', {}, h('div', {}, h('small', {}, on ? `${st.brand} \u00B7 ISO ${st.iso} \u00B7 ${st.process}` : 'No film'), h('b', {}, on ? st.name : 'Neutral rendering')), on ? h('button.mini', { title: 'No film', onclick: () => setStock(null) }, icon('x', 13)) : null),
      h('p', {}, on ? (B.line || st.note) : 'A clean, even rendering of the photo. Pick a film below to develop the photo through it, with its colour, grain and glow.'),
      on && S2 ? h('div.stats', {}, stat('Contrast', S2.contrast), stat('Colour', S2.punch), stat('Warmth', S2.warmth), stat('Grain', S2.grain), stat('Halation', S2.halation)) : null),
    h('div.fsearch', {}, icon('search', 13), h('input', { type: 'search', placeholder: 'Find a film', oninput: (ev2) => { q = ev2.target.value; paintList(); } }),
      h('button.link', { title: 'Fold every group', onclick: () => collapseAll(true) }, 'Fold'), h('button.link', { title: 'Open every group', onclick: () => collapseAll(false) }, 'Open')),
    list,
    S('Strength', 'film.strength', 0, 100, { def: 100, disabled: !on }),
    S('Push / pull', 'film.push', -2, 3, { step: 0.1, fmt: (v) => (Math.abs(v) < 0.05 ? 'Box' : (v > 0 ? '+' : '') + v.toFixed(1)), disabled: !on }),
    h('div.prow', {}, h('span.plabel', {}, 'Grain')),
    S('Amount', 'film.grain', 0, 300, { def: 100, disabled: !on }), S('Size', 'film.size', 40, 250, { def: 100, disabled: !on }),
    h('div.prow', {}, h('span.plabel', {}, 'Glow')),
    S('Halation', 'film.halation', 0, 300, { def: 100, disabled: !on }), S('Bloom', 'film.bloom', 0, 100, { disabled: !on }),
  ], { open: true }));

  // ---------- Tone curve
  out.push(panel('curve', 'Tone curve', curveEditor(ctx), {}));

  // ---------- Color mixer
  let mix = 'h';
  const mixBody = h('div');
  const paintMix = () => mixBody.replaceChildren(...BANDS.map((b, i) => S(b, `hsl.${mix}.${i}`, -100, 100, { grad: mix === 'h' ? hueGrad(i) : mix === 's' ? satGrad(i) : lumGrad(i) })));
  paintMix();
  out.push(panel('mixer', 'Color mixer', [seg([['h', 'Hue'], ['s', 'Saturation'], ['l', 'Luminance']], mix, (v) => { mix = v; paintMix(); }), mixBody], {}));

  // ---------- Color grading
  let zone = 'mid';
  const gBody = h('div');
  const paintGrade = () => gBody.replaceChildren(wheel(ctx, zone), S('Luminance', `grade.${zone}.l`, -100, 100));
  paintGrade();
  out.push(panel('grade', 'Color grading', [
    seg([['sh', 'Shadows'], ['mid', 'Midtones'], ['hi', 'Highlights'], ['all', 'Global']], zone, (v) => { zone = v; paintGrade(); }), gBody,
    S('Blending', 'grade.blend', 0, 100, { def: 50 }), S('Balance', 'grade.balance', -100, 100),
  ], {}));

  // ---------- Detail
  out.push(panel('detail', 'Detail', [
    h('div.prow', {}, h('span.plabel', {}, 'Sharpening')),
    S('Amount', 'detail.amount', 0, 150, { def: 40 }), S('Radius', 'detail.radius', 0.5, 3, { step: 0.1, def: 1, fmt: (v) => v.toFixed(1) }), S('Detail', 'detail.detail', 0, 100, { def: 25 }), S('Masking', 'detail.masking', 0, 100),
    h('div.prow', {}, h('span.plabel', {}, 'Noise reduction')),
    S('Luminance', 'detail.nr', 0, 100), S('Detail', 'detail.nrDetail', 0, 100, { def: 50 }), S('Color', 'detail.color', 0, 100, { def: 25 }),
    h('p.hint', {}, 'Zoom to 100% to judge sharpening and noise.'),
  ], {}));

  // ---------- Lens corrections
  out.push(panel('lens', 'Lens corrections', [
    S('Distortion', 'lens.distortion', -100, 100), S('Vignetting', 'lens.vignette', -100, 100), S('Midpoint', 'lens.midpoint', 0, 100, { def: 50 }),
  ], {}));

  // ---------- Transform
  const T = (label, path, min, max, o = {}) => slider({ label, min, max, step: o.step ?? 1, def: o.def ?? 0, value: get(E(), path), fmt: o.fmt,
    onInput: (v) => { ctx.input(path, v); if (ctx.constrainOn()) { constrain(ctx.src(), E()); } }, onChange: (v, from) => { if (from !== v) ctx.commit(`${label} ${v}`); } });
  out.push(panel('xform', 'Transform', [
    T('Vertical', 'xform.vertical', -100, 100), T('Horizontal', 'xform.horizontal', -100, 100), T('Rotate', 'xform.rotate', -10, 10, { step: 0.1, fmt: (v) => v.toFixed(1) + '\u00B0' }),
    T('Aspect', 'xform.aspect', -100, 100), T('Scale', 'xform.scale', 50, 150, { def: 100 }), T('Offset X', 'xform.x', -100, 100), T('Offset Y', 'xform.y', -100, 100),
    check('Constrain crop', ctx.constrainOn(), (v) => { ctx.constrainOn(v); if (v && constrain(ctx.src(), E())) ctx.commit('Constrain crop'); }),
  ], {}));

  // ---------- Effects
  out.push(panel('effects', 'Effects', [
    h('div.prow', {}, h('span.plabel', {}, 'Post-crop vignetting')),
    S('Amount', 'vignette.amount', -100, 100), S('Midpoint', 'vignette.midpoint', 0, 100, { def: 50 }), S('Roundness', 'vignette.roundness', -100, 100), S('Feather', 'vignette.feather', 0, 100, { def: 50 }), S('Highlights', 'vignette.highlights', 0, 100),
    h('p.hint', {}, 'Grain lives in the Film panel: it comes from the film stock.'),
  ], {}));
  return out;
}

// ---------- the tone curve editor
const CURVES = [['Linear', [[0, 0], [1, 1]]], ['Medium contrast', [[0, 0], [0.25, 0.21], [0.75, 0.8], [1, 1]]], ['Strong contrast', [[0, 0], [0.25, 0.17], [0.75, 0.85], [1, 1]]], ['Faded film', [[0, 0.09], [0.3, 0.3], [0.75, 0.78], [1, 0.95]]], ['Matte blacks', [[0, 0.12], [0.2, 0.2], [1, 1]]]];
function curveEditor(ctx) {
  let ch = 'm';
  const cv = h('canvas.curve', { width: 512, height: 512 });
  const col = { m: '#ddd', r: '#e05050', g: '#50c060', b: '#5080f0' };
  const pts = () => ctx.E().curve[ch];
  const draw = () => {
    const g = cv.getContext('2d'), W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H); g.fillStyle = '#1b1b1d'; g.fillRect(0, 0, W, H);
    const hs = ctx.hist();
    if (hs) { const mx = Math.max(1, ...hs.l.slice(2, 254)); g.fillStyle = '#ffffff14'; g.beginPath(); g.moveTo(0, H); for (let i = 0; i < 256; i++) g.lineTo((i / 255) * W, H - Math.min(1, hs.l[i] / mx) * H * 0.9); g.lineTo(W, H); g.fill(); }
    g.strokeStyle = '#ffffff18'; g.lineWidth = 2; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo((i / 4) * W, 0); g.lineTo((i / 4) * W, H); g.moveTo(0, (i / 4) * H); g.lineTo(W, (i / 4) * H); g.stroke(); }
    g.strokeStyle = '#ffffff30'; g.beginPath(); g.moveTo(0, H); g.lineTo(W, 0); g.stroke();
    const c = curve256(pts()); g.strokeStyle = col[ch]; g.lineWidth = 3; g.beginPath();
    for (let i = 0; i < 256; i++) { const x = (i / 255) * W, y = H - c[i] * H; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
    for (const [x, y] of pts()) { g.fillStyle = '#fff'; g.beginPath(); g.arc(x * W, H - y * H, 9, 0, 7); g.fill(); g.strokeStyle = '#000'; g.lineWidth = 2; g.stroke(); }
  };
  let drag = -1;
  const at = (ev) => { const r = cv.getBoundingClientRect(); return [clamp((ev.clientX - r.left) / r.width, 0, 1), clamp(1 - (ev.clientY - r.top) / r.height, 0, 1)]; };
  cv.addEventListener('pointerdown', (ev) => {
    const [x, y] = at(ev), P = pts().map((p) => p.slice()), r = cv.getBoundingClientRect(), tol = 14 / r.width;
    let i = P.findIndex((p) => Math.hypot(p[0] - x, p[1] - y) < tol * 1.4);
    if (i < 0) { P.push([x, y]); P.sort((a, b) => a[0] - b[0]); i = P.findIndex((p) => p[0] === x && p[1] === y); }
    drag = i; cv.setPointerCapture(ev.pointerId); ctx.input(`curve.${ch}`, P); draw();
  });
  cv.addEventListener('pointermove', (ev) => {
    if (drag < 0) return;
    const [x, y] = at(ev), P = pts().map((p) => p.slice()), n = P.length;
    const lo = drag === 0 ? 0 : P[drag - 1][0] + 0.01, hi = drag === n - 1 ? 1 : P[drag + 1][0] - 0.01;
    P[drag] = [drag === 0 ? 0 : drag === n - 1 ? 1 : clamp(x, lo, hi), y];
    if (drag === 0 && P[0][0] !== 0) P[0][0] = Math.min(x, P[1][0] - 0.01);
    ctx.input(`curve.${ch}`, P); draw();
  });
  cv.addEventListener('pointerup', () => { if (drag >= 0) { drag = -1; ctx.commit('Tone curve'); } });
  cv.addEventListener('dblclick', (ev) => {
    const [x, y] = at(ev), P = pts().map((p) => p.slice()), r = cv.getBoundingClientRect(), tol = 14 / r.width;
    const i = P.findIndex((p) => Math.hypot(p[0] - x, p[1] - y) < tol * 1.4);
    if (i > 0 && i < P.length - 1) { P.splice(i, 1); ctx.input(`curve.${ch}`, P); ctx.commit('Remove curve point'); draw(); }
  });
  const chans = seg([['m', 'RGB'], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue']], ch, (v) => { ch = v; draw(); });
  const presets = select([['', 'Presets\u2026'], ...CURVES.map(([n], i) => [String(i), n])], '', (v) => { if (v === '') return; ctx.input(`curve.${ch}`, CURVES[+v][1].map((p) => p.slice())); ctx.commit(`Tone curve: ${CURVES[+v][0]}`); draw(); presets.value = ''; });
  draw();
  const el = h('div.curvebox', {}, h('div.prow', {}, chans), cv, h('div.prow', {}, presets, h('div.sp'), h('button.link', { onclick: () => { ctx.input(`curve.${ch}`, [[0, 0], [1, 1]]); ctx.commit('Reset curve'); draw(); } }, 'Reset')), h('p.hint', {}, 'Click to add a point, drag to move it, double-click to remove it.'));
  el.redraw = draw;
  ctx.onHist(draw);
  return el;
}

// ---------- a colour wheel for one grading zone
function wheel(ctx, zone) {
  const cv = h('canvas.wheel', { width: 360, height: 360 });
  const z = () => ctx.E().grade[zone];
  const info = h('div.winfo');
  const draw = () => {
    const g = cv.getContext('2d'), W = cv.width, R = W / 2 - 8;
    g.clearRect(0, 0, W, W);
    const cg = g.createConicGradient(-Math.PI / 2, W / 2, W / 2);
    for (let i = 0; i <= 12; i++) { const c = hueRGB(i * 30).map((x) => Math.round(x * 200 + 20)); cg.addColorStop(i / 12, `rgb(${c})`); }
    g.fillStyle = cg; g.beginPath(); g.arc(W / 2, W / 2, R, 0, 7); g.fill();
    const rg = g.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, R); rg.addColorStop(0, '#7a7a7a'); rg.addColorStop(1, '#7a7a7a00');
    g.fillStyle = rg; g.beginPath(); g.arc(W / 2, W / 2, R, 0, 7); g.fill();
    const v = z(), a = (v.h * Math.PI) / 180 - Math.PI / 2, r = (v.s / 100) * R;
    g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.arc(W / 2 + Math.cos(a) * r, W / 2 + Math.sin(a) * r, 12, 0, 7); g.stroke();
    g.strokeStyle = '#0006'; g.lineWidth = 2; g.beginPath(); g.arc(W / 2, W / 2, 3, 0, 7); g.stroke();
    info.textContent = `Hue ${Math.round(v.h)}\u00B0  \u00B7  Saturation ${Math.round(v.s)}`;
  };
  let down = false;
  const set = (ev) => {
    const r = cv.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width - 0.5, y = (ev.clientY - r.top) / r.height - 0.5;
    let hh = (Math.atan2(y, x) * 180) / Math.PI + 90; if (hh < 0) hh += 360;
    const s = clamp(Math.hypot(x, y) / (0.5 - 8 / 360), 0, 1) * 100;
    ctx.input(`grade.${zone}.h`, Math.round(hh)); ctx.input(`grade.${zone}.s`, Math.round(s)); draw();
  };
  cv.addEventListener('pointerdown', (ev) => { down = true; cv.setPointerCapture(ev.pointerId); set(ev); });
  cv.addEventListener('pointermove', (ev) => { if (down) set(ev); });
  cv.addEventListener('pointerup', () => { if (down) { down = false; ctx.commit(`Color grading: ${zone}`); } });
  cv.addEventListener('dblclick', () => { ctx.input(`grade.${zone}.h`, 0); ctx.input(`grade.${zone}.s`, 0); ctx.commit('Reset grading wheel'); draw(); });
  draw();
  return h('div.wheelbox', {}, cv, info);
}
export { get as getPath, setp as setPath };
