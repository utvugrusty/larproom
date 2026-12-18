// A second renderer, off screen: thumbnails of edited photos, and exports.
import { Pipeline } from './gl/pipeline.js';
import { decodeHalf, decodeFull, shrink } from './raw.js';
import { cropSize } from './model.js';
import * as cat from './catalog.js';
import { brushFor } from './brush.js';

let P = null;
const pipe = () => (P = P || new Pipeline(document.createElement('canvas')));
const seedOf = (p) => { let h = 2166136261; const s = p.f.name || 'x'; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
export { seedOf };

function fit(img, max) { return Math.max(img.width, img.height) > max ? shrink(img, max) : img; }

// the edit drawn small, as a JPEG
export async function renderThumb(p, decoded) {
  const P = pipe();
  const d = decoded || (await decodeHalf(cat.pathOf(p)));
  cat.setMeta(p, d.meta);
  const src = P.setSource(fit(d.img, 1600), { w: d.meta.width, h: d.meta.height });
  try {
    const e = cat.editOf(p), cs = cropSize(src, e), k = Math.min(1, 640 / Math.max(cs.w, cs.h)), W = Math.max(8, Math.round(cs.w * k)), H = Math.max(8, Math.round(cs.h * k));
    const px = await P.renderFull({ src, edit: e, stock: cat.stockOf(e.film.stock), seed: seedOf(p), brush: brushFor(e, src) }, W, H);
    const c = new OffscreenCanvas(W, H); c.getContext('2d').putImageData(new ImageData(px, W, H), 0, 0);
    return await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  } finally { P.freeSource(src); }
}

// one photo at full quality: { data (RGBA, 8-bit or float), width, height }
export async function renderExport(p, size, deep, onTile) {
  const P = pipe();
  const d = await decodeFull(cat.pathOf(p));
  cat.setMeta(p, d.meta);
  const img = fit(d.img, P.max - 64);
  const src = P.setSource(img, { w: d.meta.width, h: d.meta.height });
  d.img = null;
  try {
    const e = cat.editOf(p), cs = cropSize(src, e);
    const k = size ? size(cs.w, cs.h) : 1, W = Math.max(1, Math.round(cs.w * k)), H = Math.max(1, Math.round(cs.h * k));
    const data = await P.renderFull({ src, edit: e, stock: cat.stockOf(e.film.stock), seed: seedOf(p), brush: brushFor(e, src) }, W, H, deep, onTile);
    return { data, width: W, height: H };
  } finally { P.freeSource(src); }
}
