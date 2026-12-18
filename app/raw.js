// Reading RAW files with LibRaw. One file at a time, so memory stays sane.
import LibRaw from '../node_modules/libraw-wasm/dist/index.js';

let queue = Promise.resolve();
function serial(fn) { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; }

async function openRaw(file, settings) {
  const bytes = await api.readFile(file);
  const raw = new LibRaw();
  try { await raw.open(bytes, settings); return raw; }
  catch (e) { raw.dispose(); throw new Error(`Couldn't read ${file.split(/[\\/]/).pop()}: ${e.message || e}`); }
}
// linear, camera white balance, 16-bit, camera orientation applied
const settings = (half) => ({ outputBps: 16, gamm: [1, 1], noAutoBright: true, useCameraWb: true, outputColor: 1, highlight: 0, userQual: half ? 0 : 3, halfSize: half, userFlip: -1 });

// shrink by whole steps (box average) so the long side is at most `long`
export function shrink(img, long) {
  const sc = Math.max(1, Math.ceil(Math.max(img.width, img.height) / long));
  if (sc === 1) return img;
  const w = Math.floor(img.width / sc), h = Math.floor(img.height / sc), src = img.data, W = img.width, n = sc * sc;
  const d = new Uint16Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      for (let yy = 0; yy < sc; yy++) { let p = ((y * sc + yy) * W + x * sc) * 3; for (let xx = 0; xx < sc; xx++, p += 3) { r += src[p]; g += src[p + 1]; b += src[p + 2]; } }
      const q = (y * w + x) * 3; d[q] = r / n; d[q + 1] = g / n; d[q + 2] = b / n;
    }
  return { width: w, height: h, data: d };
}
export const metaOf = (m) => m && {
  make: m.camera_make || '', model: m.camera_model || '', iso: m.iso_speed || 0, shutter: m.shutter || 0, aperture: m.aperture || 0,
  focal: m.focal_len || 0, time: m.timestamp || null, width: m.width, height: m.height, flip: m.flip || 0, lens: m.lens || (m.lens_info && m.lens_info.lens) || '',
};
const exact = (img) => ({ width: img.width, height: img.height, data: img.data });
// the half-size decode: quick, and plenty for the screen
export function decodeHalf(file) {
  return serial(async () => {
    const raw = await openRaw(file, settings(true));
    try { const meta = await raw.metadata(); return { meta: metaOf(meta), img: exact(await raw.imageData()) }; }
    finally { raw.dispose(); }
  });
}
// every pixel: for 100% zoom and export
export function decodeFull(file) {
  return serial(async () => {
    const raw = await openRaw(file, settings(false));
    try { const meta = await raw.metadata(); return { meta: metaOf(meta), img: exact(await raw.imageData()) }; }
    finally { raw.dispose(); }
  });
}
// the camera's own JPEG and the shooting details, without decoding the picture
export function peek(file) {
  return serial(async () => {
    const raw = await openRaw(file, {});
    try {
      const meta = metaOf(await raw.metadata());
      const t = await raw.thumbnailData().catch(() => null);
      const jpeg = t && t.data && t.data[0] === 0xff && t.data[1] === 0xd8 ? t.data : null;
      return { meta, jpeg };
    } finally { raw.dispose(); }
  });
}
