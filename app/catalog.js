// The library: albums (folders of RAW files with an album.json-like roll.json), the photos in them,
// their ratings, flags, labels and edits. Edits never touch the RAW files.
import { complete, fresh, clone, DEFAULT, IMAGE_BASE } from './model.js';
import { peek, isImage } from './raw.js';

export const C = { albums: [], photos: [], byKey: new Map(), info: null, settings: {}, stocks: [], sep: '/' };
const listeners = new Set();
export const onChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const changed = (what) => listeners.forEach((fn) => fn(what));

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const join = (...p) => p.join(C.sep);
export const stockOf = (k) => (k ? C.stocks.find((s) => s.key === k) || null : null);

// ---------- loading
export async function load() {
  C.info = await api.info(); C.settings = (await api.getSettings()) || {};
  C.sep = /\\/.test(C.info.rolls || '') ? '\\' : '/';
  C.stocks = await (await fetch('films/stocks.json')).json();
  await reload();
}
export async function reload() {
  const rolls = await api.rolls();
  C.albums = []; C.photos = []; C.byKey.clear();
  for (const { dir, roll } of rolls) {
    if (!roll || !Array.isArray(roll.frames)) continue;
    let dirty = false;
    if (roll.mode !== 'album' || roll.v3 !== true) { migrateRoll(roll); dirty = true; }
    for (const f of roll.frames) if (!f.id) { f.id = uid(); dirty = true; }
    const A = { dir, roll };
    C.albums.push(A);
    for (const f of roll.frames) addPhoto(A, f);
    if (dirty) api.saveRoll(dir, roll);
  }
  C.albums.sort((a, b) => (a.roll.name || '').localeCompare(b.roll.name || '', undefined, { numeric: true }));
  changed('library');
}
function addPhoto(A, f) { const p = { key: `${A.dir}|${f.id}`, A, f }; C.photos.push(p); C.byKey.set(p.key, p); return p; }

// an album or roll from Larproom 1.x: carry its film and sliders over into the new edit
function migrateRoll(roll) {
  const name = roll.name || 'Album';
  if (roll.mode && roll.mode !== 'album' && !/^Roll /.test(name)) roll.name = name;
  for (const f of roll.frames) {
    if (f.e) continue;
    const L = Object.assign({}, roll, f.look || {}), e = fresh(), a = f.adj || {};
    if (L.stock && C.stocks.some((s) => s.key === L.stock)) {
      e.film.stock = L.stock; e.film.push = L.push || (roll.process && roll.process.push) || 0; e.film.grain = Math.round((L.grain ?? 1) * 100); e.film.halation = Math.round((L.halation ?? 1) * 100);
    }
    e.exposure = Math.round(((f.ev || 0) + (roll.mode === 'larp' ? f.autoEV || 0 : 0)) * 100) / 100;
    if (f.keep) f.flag = 1;
    for (const k of ['contrast', 'highlights', 'shadows', 'whites', 'blacks']) if (a[k]) e[k] = a[k];
    if (a.sat) e.saturation = a.sat; if (a.vib) e.vibrance = a.vib;
    if (a.temp) e.temp = Math.round(a.temp * 0.4); if (a.tint) e.tint = Math.round(a.tint * 0.6);
    if (Array.isArray(f.curve) && f.curve.length >= 2) e.curve.m = f.curve.map((p) => [p[0], p[1]]);
    if (f.hsl) for (let i = 0; i < 8; i++) { const b = f.hsl[i]; if (b) { e.hsl.h[i] = b.h || 0; e.hsl.s[i] = b.s || 0; e.hsl.l[i] = b.l || 0; } }
    if (f.rot) e.orient.rot = ((f.rot / 90) | 0) & 3;
    if (f.mark === 'keep' || f.mark === 'pick') f.flag = 1; else if (f.mark === 'cut' || f.mark === 'reject') f.flag = -1;
    f.e = compact(e);
  }
  roll.mode = 'album'; roll.v3 = true;
}

// ---------- saving: a roll is written a moment after its last change
const pending = new Map();
export function save(A, now = false) {
  clearTimeout(pending.get(A.dir));
  const go = () => { pending.delete(A.dir); return api.saveRoll(A.dir, A.roll); };
  if (now) return go();
  pending.set(A.dir, setTimeout(go, 400));
}
export async function flush() { for (const [dir, t] of pending) { clearTimeout(t); const A = C.albums.find((a) => a.dir === dir); if (A) await api.saveRoll(A.dir, A.roll); } pending.clear(); }

// edits are stored as just what differs from the defaults
export const baseOf = (p) => (isImage(p.f.file) ? IMAGE_BASE : DEFAULT);
export const freshOf = (p) => fresh(baseOf(p));
export function compact(e, base = DEFAULT) {
  const o = {};
  for (const k of Object.keys(base)) if (JSON.stringify(e[k]) !== JSON.stringify(base[k])) o[k] = clone(e[k]);
  return o;
}
export const editOf = (p) => complete(p.f.e, baseOf(p));
export const completeFor = (p, e) => complete(e, baseOf(p));
export function setEdit(p, e, quiet = false) { p.f.e = compact(e, baseOf(p)); p.f.edited = Date.now(); if (!quiet) thumbStale(p); save(p.A); }
export const isEdited = (p) => p.f.e && Object.keys(p.f.e).length > 0;

// ---------- photo facts
export const pathOf = (p) => (p.f.file.startsWith('RAW/') ? join(p.A.dir, 'RAW', p.f.file.slice(4)) : p.f.file);
export const nameOf = (p) => p.f.name + (p.f.copyOf ? ` (${p.f.copyName || 'Copy'})` : '');
export const timeOf = (p) => (p.f.meta && p.f.meta.time ? Date.parse(p.f.meta.time) : p.f.time || 0);
export function setMeta(p, m0) { if (!m0) return; const { tone, gain, ...m } = m0; if (JSON.stringify(p.f.meta) !== JSON.stringify(m)) { p.f.meta = m; save(p.A); changed('meta'); } }
export function setRating(ps, r) { for (const p of ps) { p.f.rating = r; save(p.A); } changed('meta'); }
export function setFlag(ps, v) { for (const p of ps) { p.f.flag = v; save(p.A); } changed('meta'); }
export function setLabel(ps, v) { for (const p of ps) { p.f.label = p.f.label === v ? null : v; save(p.A); } changed('meta'); }
export function setKeywords(p, words) { p.f.keywords = words; save(p.A); changed('meta'); }
export const LABELS = [['red', '#d0453f'], ['yellow', '#d8b43a'], ['green', '#4caf63'], ['blue', '#3f7fd6'], ['purple', '#9a5fd0']];

export function virtualCopy(p) {
  const n = p.A.roll.frames.filter((f) => f.file === p.f.file && f.copyOf).length + 1;
  const f = { ...clone(p.f), id: uid(), copyOf: p.f.copyOf || p.f.id, copyName: `Copy ${n}`, thumb: null };
  const i = p.A.roll.frames.indexOf(p.f); p.A.roll.frames.splice(i + 1, 0, f);
  const q = addPhoto(p.A, f); save(p.A); changed('library'); return q;
}
// take photos out of the library; the RAW file goes to the bin once nothing else uses it
export async function remove(ps) {
  const byA = new Map();
  for (const p of ps) { if (!byA.has(p.A)) byA.set(p.A, []); byA.get(p.A).push(p); }
  for (const [A, list] of byA) {
    const ids = new Set(list.map((p) => p.f.id));
    const gone = list.map((p) => p.f);
    A.roll.frames = A.roll.frames.filter((f) => !ids.has(f.id));
    for (const f of gone) if (!A.roll.frames.some((g) => g.file === f.file) && f.file.startsWith('RAW/')) await api.trash(join(A.dir, 'RAW', f.file.slice(4))).catch(() => {});
    await save(A, true);
  }
  for (const p of ps) { C.byKey.delete(p.key); }
  C.photos = C.photos.filter((p) => C.byKey.has(p.key));
  changed('library');
}

// ---------- albums
export async function newAlbum(name, files = []) {
  const { dir } = await api.newRoll({ mode: 'album', v3: true, name, frames: [] }, files, true);
  await reload(); return C.albums.find((a) => a.dir === dir);
}
export async function addTo(A, files) { await api.addPhotos(A.dir, files); await reload(); return C.albums.find((a) => a.dir === A.dir); }
export function renameAlbum(A, name) { A.roll.name = name; save(A, true); C.albums.sort((a, b) => a.roll.name.localeCompare(b.roll.name, undefined, { numeric: true })); changed('library'); }
export async function deleteAlbum(A) { await api.deleteRoll(A.dir); await reload(); }

// ---------- settings
export function saveSettings() { return api.setSettings(C.settings); }

// ---------- thumbnails: the camera's JPEG for untouched photos, a rendering of the edit for edited ones; both kept on disk
const urls = new Map();            // key -> object URL
const thumbListeners = new Set();
export const onThumb = (fn) => (thumbListeners.add(fn), () => thumbListeners.delete(fn));
let renderer = null;
export const setThumbRenderer = (fn) => { renderer = fn; };
const thumbFile = (p) => join(p.A.dir, '.larproom', `${p.f.id}.jpg`);
export function thumbOf(p) { if (!urls.has(p.key)) queueThumb(p); return urls.get(p.key) || null; }
function setUrl(p, url) { const old = urls.get(p.key); if (old && old !== url) URL.revokeObjectURL(old); urls.set(p.key, url); thumbListeners.forEach((fn) => fn(p, url)); }
export function thumbStale(p) { p.f.thumb = null; staleQ.add(p); clearTimeout(staleT); staleT = setTimeout(runStale, 1500); }
let staleT; const staleQ = new Set();
async function runStale() { for (const p of [...staleQ]) { staleQ.delete(p); queueThumb(p, true); } }
const queue = []; let busy = false;
function queueThumb(p, front) { if (queue.includes(p)) return; front ? queue.unshift(p) : queue.push(p); urls.set(p.key, urls.get(p.key) || null); pump(); }
async function pump() {
  if (busy) return; busy = true;
  while (queue.length) {
    const p = queue.shift();
    try { await makeThumb(p); } catch (e) { console.warn('thumb', p.f.name, e.message); }
  }
  busy = false;
}
export const hashEdit = (p) => { const s = JSON.stringify(p.f.e || {}); let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
async function makeThumb(p) {
  const want = isEdited(p) ? hashEdit(p) : 'camera';
  if (p.f.thumb === want) {
    try { const b = await api.readFile(thumbFile(p)); setUrl(p, URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }))); return; } catch {}
  }
  let blob = null;
  if (want !== 'camera' && renderer) blob = await renderer(p);
  if (!blob) {
    const pk = await peek(pathOf(p));
    setMeta(p, pk.meta);
    if (pk.jpeg) {
      const bm = await createImageBitmap(new Blob([pk.jpeg], { type: 'image/jpeg' }));
      const k = Math.min(1, 640 / Math.max(bm.width, bm.height)), c = new OffscreenCanvas(Math.round(bm.width * k), Math.round(bm.height * k));
      c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); bm.close();
      blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
    }
    if (want !== 'camera' && renderer) { /* the renderer failed; the camera's picture will do */ }
  }
  if (!blob) return;
  await api.writeFile(thumbFile(p), new Uint8Array(await blob.arrayBuffer()));
  p.f.thumb = blob && want; save(p.A);
  setUrl(p, URL.createObjectURL(blob));
}
// a fresh thumbnail straight from the screen (the develop view already has the photo decoded)
export async function putThumb(p, blob) {
  await api.writeFile(thumbFile(p), new Uint8Array(await blob.arrayBuffer()));
  p.f.thumb = isEdited(p) ? hashEdit(p) : 'camera'; save(p.A); staleQ.delete(p);
  setUrl(p, URL.createObjectURL(blob));
}
