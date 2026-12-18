// Reading RAW files with LibRaw. One file at a time, so memory stays sane.
import LibRaw from '../node_modules/libraw-wasm/dist/index.js';

let queue = Promise.resolve();
function serial(fn) { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; }

async function openRaw(file, settings, keep) {
  const bytes = await api.readFile(file);
  if (keep) keep.bytes = bytes;
  const raw = new LibRaw();
  try { await raw.open(keep ? bytes.slice() : bytes, settings); return raw; }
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
// ---------- what a DNG says about how it should look: an exposure to start from and a tone curve (iPhone ProRAW
// carries both, and Lightroom uses both)
function dngLook(b) {
  try {
    const u8 = b instanceof Uint8Array ? b : new Uint8Array(b), v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const le = v.getUint16(0) === 0x4949; if (!le && v.getUint16(0) !== 0x4d4d) return {};
    const U16 = (o) => v.getUint16(o, le), U32 = (o) => v.getUint32(o, le), I32 = (o) => v.getInt32(o, le);
    const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };
    const read = (ifd) => {
      const n = U16(ifd), t = {};
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12, tag = U16(e), type = U16(e + 2), count = U32(e + 4), size = (SIZE[type] || 1) * count;
        t[tag] = { type, count, at: size > 4 ? U32(e + 8) : e + 8 };
      }
      return t;
    };
    const srat = (t) => { if (!t) return 0; const d = I32(t.at + 4); return d ? I32(t.at) / d : 0; };
    const out = {};
    const ifd0 = read(U32(4));
    out.baseEV = srat(ifd0[50730]) + srat(ifd0[51109]);
    if (ifd0[50940] && ifd0[50940].type === 11) { const t = ifd0[50940]; out.tone = new Float32Array(t.count); for (let k = 0; k < t.count; k++) out.tone[k] = v.getFloat32(t.at + k * 4, le); }
    return out;
  } catch (e) { console.warn('dng', e); return {}; }
}
async function decodeRaw(file, half) {
  const keep = {};
  const raw = await openRaw(file, settings(half), keep);
  try {
    const meta = metaOf(await raw.metadata());
    const img = exact(await raw.imageData());
    if (/\.dng$/i.test(file)) {
      Object.assign(meta, dngLook(keep.bytes));
    }
    return { meta, img };
  } finally { raw.dispose(); }
}

// ---------- JPEG, PNG and WebP: already rendered pictures. They're turned back into light so the editor
// works on them the same way; with no edits, they come out looking exactly as they went in.
export const isImage = (p) => /\.(jpe?g|png|webp)$/i.test(p);
export const IMG_GAIN = 16;          // light above white has room: values are stored at 1/16
const UNRENDER = (() => {
  const t = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    const d = i / 255, y = d <= 0.04045 ? d / 12.92 : ((d + 0.055) / 1.055) ** 2.4;   // the display's light
    const a = 2.43 * y - 2.51, b = 0.59 * y - 0.03, c = 0.14 * y;                       // undo the neutral curve
    const x = Math.abs(a) < 1e-9 ? -c / b : (-b - Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a);
    t[i] = Math.round(Math.min(1, Math.max(0, x / 0.8 / IMG_GAIN)) * 65535);
  }
  return t;
})();
async function decodeImage(file, long) {
  const bytes = await api.readFile(file);
  const blob = new Blob([bytes]);
  const probe = await createImageBitmap(blob); const W = probe.width, H = probe.height; probe.close();
  const k = Math.min(1, long / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  const bm = await createImageBitmap(blob, k < 1 ? { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' } : {});
  const c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bm, 0, 0); bm.close();
  const px = g.getImageData(0, 0, c.width, c.height).data, data = new Uint16Array(c.width * c.height * 3);
  for (let i = 0, j = 0; i < px.length; i += 4, j += 3) { data[j] = UNRENDER[px[i]]; data[j + 1] = UNRENDER[px[i + 1]]; data[j + 2] = UNRENDER[px[i + 2]]; }
  const meta = { make: '', model: '', iso: 0, shutter: 0, aperture: 0, focal: 0, time: null, width: W, height: H, flip: 0, lens: '', gain: IMG_GAIN, rendered: true };
  return { meta, img: { width: c.width, height: c.height, data } };
}

// the half-size decode: quick, and plenty for the screen
export function decodeHalf(file) { return isImage(file) ? decodeImage(file, 3200) : serial(() => decodeRaw(file, true)); }
// every pixel: for 100% zoom and export
export function decodeFull(file) { return isImage(file) ? decodeImage(file, 1e9) : serial(() => decodeRaw(file, false)); }
// the camera's own JPEG and the shooting details, without decoding the picture
export function peek(file) {
  if (isImage(file)) return api.readFile(file).then(async (b) => { const bm = await createImageBitmap(new Blob([b])); const meta = { width: bm.width, height: bm.height, rendered: true }; bm.close(); return { meta, jpeg: b }; });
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
