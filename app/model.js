// What an edit is, and the maths shared by the screen and the renderer: geometry, white balance, curves, grading.

export const BANDS = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'];
export const BAND_HUE = [0, 30, 60, 120, 180, 240, 280, 320];
const line = () => [[0, 0], [1, 1]];
const zone = () => ({ h: 0, s: 0, l: 0 });
export const DEFAULT = Object.freeze({
  v: 3,
  temp: 0, tint: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
  texture: 0, clarity: 0, dehaze: 0, vibrance: 0, saturation: 0,
  film: { stock: null, strength: 100, push: 0, grain: 100, size: 100, halation: 100, bloom: 0 },
  curve: { m: line(), r: line(), g: line(), b: line() },
  hsl: { h: Array(8).fill(0), s: Array(8).fill(0), l: Array(8).fill(0) },
  grade: { sh: zone(), mid: zone(), hi: zone(), all: zone(), blend: 50, balance: 0 },
  detail: { amount: 40, radius: 1, detail: 25, masking: 0, nr: 0, nrDetail: 50, color: 25 },
  lens: { distortion: 0, vignette: 0, midpoint: 50 },
  xform: { vertical: 0, horizontal: 0, rotate: 0, aspect: 0, scale: 100, x: 0, y: 0 },
  crop: { x0: 0, y0: 0, x1: 1, y1: 1, angle: 0, ratio: 'orig' },
  orient: { rot: 0, flip: false },
  vignette: { amount: 0, midpoint: 50, roundness: 0, feather: 50, highlights: 0 },
  masks: [], spots: [],
});
// a JPEG or PNG is already finished: it starts with no sharpening or noise reduction
export const IMAGE_BASE = Object.freeze({ ...JSON.parse(JSON.stringify(DEFAULT)), detail: { ...DEFAULT.detail, amount: 0, color: 0 } });
export const clone = (x) => JSON.parse(JSON.stringify(x));
export const fresh = (base = DEFAULT) => clone(base);
// fill in anything an older edit is missing
export function complete(e, base = DEFAULT) {
  const d = fresh(base);
  if (!e) return d;
  for (const k of Object.keys(d)) {
    if (e[k] === undefined) continue;
    if (d[k] && typeof d[k] === 'object' && !Array.isArray(d[k]) && k !== 'curve' && k !== 'hsl' && k !== 'grade') d[k] = { ...d[k], ...e[k] };
    else d[k] = clone(e[k]);
  }
  if (e.grade) for (const z of ['sh', 'mid', 'hi', 'all']) d.grade[z] = { ...zone(), ...(e.grade[z] || {}) };
  return d;
}
export const MASK_ADJ = ['exposure', 'temp', 'tint', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'saturation', 'clarity', 'dehaze'];
export const newMaskAdj = () => Object.fromEntries(MASK_ADJ.map((k) => [k, 0]));

// groups, for copy/paste, sync and presets
export const GROUPS = [
  ['wb', 'White balance', ['temp', 'tint']],
  ['tone', 'Tone', ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks']],
  ['presence', 'Presence', ['texture', 'clarity', 'dehaze', 'vibrance', 'saturation']],
  ['film', 'Film', ['film']], ['curve', 'Tone curve', ['curve']], ['hsl', 'Color mixer', ['hsl']], ['grade', 'Color grading', ['grade']],
  ['detail', 'Detail', ['detail']], ['lens', 'Lens corrections', ['lens']], ['xform', 'Transform', ['xform']],
  ['vignette', 'Vignette', ['vignette']], ['crop', 'Crop', ['crop', 'orient']], ['masks', 'Masks', ['masks']], ['spots', 'Spot removal', ['spots']],
];
export const DEFAULT_GROUPS = ['wb', 'tone', 'presence', 'film', 'curve', 'hsl', 'grade', 'detail', 'lens', 'xform', 'vignette'];
export function pick(e, groups) { const o = {}; for (const [id, , keys] of GROUPS) if (groups.includes(id)) for (const k of keys) o[k] = clone(e[k]); return o; }
export function apply(e, part) { const o = clone(e); for (const k of Object.keys(part)) o[k] = clone(part[k]); return complete(o); }
export const isDefault = (e) => JSON.stringify(complete(e)) === JSON.stringify(fresh());

// ---------- geometry
// source: the decoded picture. Oriented: after the 90° turns and flip. Canvas: oriented, corrected for the lens,
// put through the transform and straightened. The crop is a rectangle on the canvas, in 0..1 of its width and height.
export function oriented(src, e) { const odd = e.orient.rot % 2 === 1; return { w: odd ? src.h : src.w, h: odd ? src.w : src.h }; }
const mul3 = (a, b) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]; return o; };
function inv3(m) {
  const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}
// forward: lens-corrected point -> canvas point (row-major 3x3)
function forward(e, Ao) {
  const x = e.xform, a = (x.vertical / 100) * 0.55, b = (x.horizontal / 100) * 0.55 / Math.max(1, Ao);
  const P = [1, 0, 0, 0, 1, 0, b, a, 1];
  const s = x.scale / 100, sx = s * (1 + x.aspect / 250), sy = s * (1 - x.aspect / 250);
  const S = [sx, 0, (x.x / 100) * 0.5 * Ao, 0, sy, (x.y / 100) * 0.5, 0, 0, 1];
  const th = ((e.crop.angle + x.rotate) * Math.PI) / 180, co = Math.cos(th), si = Math.sin(th);
  const R = [co, -si, 0, si, co, 0, 0, 0, 1];
  return mul3(R, mul3(S, P));
}
export function geometry(src, e) {
  const o = oriented(src, e), Ao = o.w / o.h, F = forward(e, Ao), M = inv3(F);
  return { Ao, F, M, k: (e.lens.distortion / 100) * 0.22, diag: 0.5 * Math.hypot(Ao, 1), rot: e.orient.rot & 3, flip: !!e.orient.flip, crop: [e.crop.x0, e.crop.y0, e.crop.x1, e.crop.y1], srcA: src.w / src.h };
}
// size of the crop in source pixels (what full resolution means)
export function cropSize(src, e) { const o = oriented(src, e); return { w: Math.max(1, Math.round(o.w * (e.crop.x1 - e.crop.x0))), h: Math.max(1, Math.round(o.h * (e.crop.y1 - e.crop.y0))) }; }
export function cropAspect(src, e) { const s = cropSize(src, e); return s.w / s.h; }
// crop uv -> source uv (and whether it lands on the picture)
export function toSrc(G, qx, qy, crop = G.crop) {
  const gx = (crop[0] + qx * (crop[2] - crop[0]) - 0.5) * G.Ao, gy = crop[1] + qy * (crop[3] - crop[1]) - 0.5;
  const M = G.M, hz = M[6] * gx + M[7] * gy + M[8];
  let px = (M[0] * gx + M[1] * gy + M[2]) / hz, py = (M[3] * gx + M[4] * gy + M[5]) / hz;
  const r = Math.hypot(px, py) / G.diag, f = 1 - G.k * r * r; px *= f; py *= f;
  let ox = px / G.Ao + 0.5, oy = py + 0.5;
  const inside = ox >= 0 && ox <= 1 && oy >= 0 && oy <= 1;
  if (G.flip) ox = 1 - ox;
  const s = G.rot === 1 ? [oy, 1 - ox] : G.rot === 2 ? [1 - ox, 1 - oy] : G.rot === 3 ? [1 - oy, ox] : [ox, oy];
  return { x: s[0], y: s[1], inside };
}
// source uv -> crop uv
export function fromSrc(G, sx, sy, crop = G.crop) {
  let ox, oy;
  if (G.rot === 1) { ox = 1 - sy; oy = sx; } else if (G.rot === 2) { ox = 1 - sx; oy = 1 - sy; } else if (G.rot === 3) { ox = sy; oy = 1 - sx; } else { ox = sx; oy = sy; }
  if (G.flip) ox = 1 - ox;
  const dx = (ox - 0.5) * G.Ao, dy = oy - 0.5;
  let px = dx, py = dy;
  for (let i = 0; i < 8; i++) { const r = Math.hypot(px, py) / G.diag, f = 1 - G.k * r * r; px = dx / f; py = dy / f; }
  const F = G.F, hz = F[6] * px + F[7] * py + F[8], gx = (F[0] * px + F[1] * py + F[2]) / hz, gy = (F[3] * px + F[4] * py + F[5]) / hz;
  return { x: (gx / G.Ao + 0.5 - crop[0]) / (crop[2] - crop[0]), y: (gy + 0.5 - crop[1]) / (crop[3] - crop[1]) };
}
// shrink the crop about its centre until every edge lands on the picture
export function constrain(src, e) {
  const G = geometry(src, e), c = e.crop, cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2, hw = (c.x1 - c.x0) / 2, hh = (c.y1 - c.y0) / 2;
  const ok = (k) => { const cr = [cx - hw * k, cy - hh * k, cx + hw * k, cy + hh * k]; for (let i = 0; i <= 8; i++) { const t = i / 8; for (const [u, v] of [[t, 0], [t, 1], [0, t], [1, t]]) if (!toSrc(G, u, v, cr).inside) return false; } return true; };
  if (ok(1)) return false;
  let lo = 0.05, hi = 1; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
  Object.assign(e.crop, { x0: cx - hw * lo, y0: cy - hh * lo, x1: cx + hw * lo, y1: cy + hh * lo });
  return true;
}
export const RATIOS = [['orig', 'As shot'], ['free', 'Free'], ['1:1', '1 × 1'], ['4:5', '4 × 5'], ['5:7', '5 × 7'], ['2:3', '2 × 3'], ['3:4', '3 × 4'], ['9:16', '9 × 16'], ['16:9', '16 × 9'], ['65:24', 'XPan 65 × 24']];
export function ratioValue(r, src, e) {
  if (r === 'free') return null;
  const o = oriented(src, e);
  if (r === 'orig') return o.w / o.h;
  const [a, b] = r.split(':').map(Number);
  const v = a / b; return (o.w >= o.h) === (v >= 1) ? v : 1 / v;
}

// ---------- white balance as multipliers: temp warms (red up, blue down), tint goes magenta (green down)
export function wbMul(temp, tint) {
  const T = temp / 100, G = (tint / 100) * 0.5, m = [2 ** T, 2 ** -G, 2 ** -T];
  const l = 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2];
  return m.map((v) => v / l);
}
// temp and tint that make this linear colour grey
export function wbFrom(rgb) {
  const [r, g, b] = rgb.map((v) => Math.max(1e-6, v));
  const T = Math.log2(b / r) / 2, G = Math.log2(g / (r * 2 ** T));
  return { temp: Math.max(-100, Math.min(100, Math.round(T * 100))), tint: Math.max(-100, Math.min(100, Math.round(G * 200))) };
}

// ---------- tone curve: a smooth monotone curve through the points, as 256 steps
export function curve256(pts) {
  const p = (pts && pts.length >= 2 ? pts : [[0, 0], [1, 1]]).slice().sort((a, b) => a[0] - b[0]), n = p.length;
  const out = new Float32Array(256);
  const dx = [], m = [], d = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = Math.max(1e-6, p[i + 1][0] - p[i][0]); d[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) { if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; } const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b; if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; } }
  let seg = 0;
  for (let k = 0; k < 256; k++) {
    const x = k / 255;
    if (x <= p[0][0]) { out[k] = p[0][1]; continue; }
    if (x >= p[n - 1][0]) { out[k] = p[n - 1][1]; continue; }
    while (seg < n - 2 && x > p[seg + 1][0]) seg++;
    const h = dx[seg], t = (x - p[seg][0]) / h, t2 = t * t, t3 = t2 * t;
    out[k] = (2 * t3 - 3 * t2 + 1) * p[seg][1] + (t3 - 2 * t2 + t) * h * m[seg] + (-2 * t3 + 3 * t2) * p[seg + 1][1] + (t3 - t2) * h * m[seg + 1];
    out[k] = Math.min(1, Math.max(0, out[k]));
  }
  return out;
}
export const isLine = (pts) => !pts || (pts.length === 2 && pts[0][0] === 0 && pts[0][1] === 0 && pts[1][0] === 1 && pts[1][1] === 1);

// ---------- colour grading: a hue and strength as a colour to push towards (no change in brightness)
export function hueRGB(h) { const f = (n) => { const k = (n + h / 60) % 6; return 1 - Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; }
export function gradeTint(z) {
  const c = hueRGB(z.h), l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], k = (z.s / 100) * 0.3;
  return [(c[0] - l) * k, (c[1] - l) * k, (c[2] - l) * k, (z.l / 100) * 0.25];
}
