// Brush masks: strokes kept as points on the source picture, painted into coverage images for the GPU.
const states = new Map();   // mask id -> { c, g, sig, n }
const LONG = 1024;

function dab(g, x, y, R, feather, flow, erase) {
  const inner = R * (1 - feather);
  const gr = g.createRadialGradient(x, y, inner, x, y, R);
  gr.addColorStop(0, `rgba(255,255,255,${flow})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.fill();
}
// every dab of a stroke, from point `from` on
function paint(g, w, hh, s, from) {
  const R = Math.max(1, s.r * hh), feather = (s.feather ?? 50) / 100, flow = (s.flow ?? 100) / 100, sp = Math.max(1, R * 0.2);
  const pts = s.pts;
  for (let i = Math.max(0, from); i < pts.length; i++) {
    const x = pts[i][0] * w, y = pts[i][1] * hh;
    if (i === 0) { dab(g, x, y, R, feather, flow, s.erase); continue; }
    const px = pts[i - 1][0] * w, py = pts[i - 1][1] * hh, d = Math.hypot(x - px, y - py), n = Math.max(1, Math.floor(d / sp));
    for (let k = 1; k <= n; k++) dab(g, px + ((x - px) * k) / n, py + ((y - py) * k) / n, R, feather, flow, s.erase);
  }
}
const sigOf = (m) => m.strokes.map((s) => `${s.pts.length}:${s.r}:${s.erase ? 1 : 0}:${s.pts[0] ? s.pts[0].join() : ''}`).join('|');
function layer(m, w, hh) {
  let S = states.get(m.id);
  const strokes = m.strokes || [], total = strokes.reduce((a, s) => a + s.pts.length, 0), sig = sigOf({ strokes });
  if (!S || S.w !== w || S.h !== hh) { const c = new OffscreenCanvas(w, hh); S = { c, g: c.getContext('2d', { willReadFrequently: true }), w, h: hh, sig: '', total: 0, n: 0 }; states.set(m.id, S); }
  if (S.sig === sig) return S.data;
  // the same strokes as last time with only the last one longer: just paint what's new
  const prev = S.sig.split('|'), now = sig.split('|');
  const grow = S.sig && now.length >= prev.length && prev.slice(0, -1).every((v, i) => v === now[i]) && (() => { const a = prev[prev.length - 1].split(':'), b = now[prev.length - 1].split(':'); return a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && +b[0] >= +a[0]; })();
  if (grow) {
    const li = prev.length - 1, had = +prev[li].split(':')[0];
    paint(S.g, w, hh, strokes[li], had);
    for (let i = li + 1; i < strokes.length; i++) paint(S.g, w, hh, strokes[i], 0);
  } else { S.g.clearRect(0, 0, w, hh); for (const s of strokes) paint(S.g, w, hh, s, 0); }
  S.sig = sig; S.total = total;
  const id = S.g.getImageData(0, 0, w, hh).data, out = new Uint8Array(w * hh);
  for (let i = 0; i < out.length; i++) out[i] = id[i * 4 + 3];
  S.data = out;
  return out;
}
// the layers for an edit's masks (layer i belongs to mask i)
export function brushFor(e, src) {
  const masks = (e.masks || []).filter((m) => m.on !== false).slice(0, 8);
  if (!masks.some((m) => m.type === 'brush')) return null;
  const a = src.w / src.h, w = a >= 1 ? LONG : Math.round(LONG * a), hh = a >= 1 ? Math.round(LONG / a) : LONG;
  const layers = masks.map((m) => (m.type === 'brush' ? layer(m, w, hh) : null));
  const key = masks.map((m) => (m.type === 'brush' ? `${m.id}:${states.get(m.id).sig}` : '-')).join(';') + `@${w}x${hh}`;
  return { key, w, h: hh, layers };
}
