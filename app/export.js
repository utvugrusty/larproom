// Export: the edited photos as JPEG, PNG or TIFF files, at full size or smaller, in the background.
import { h, icon, dialog, task, toast, select, check, slider, prompt2 } from './ui.js';
import * as cat from './catalog.js';
import { C } from './catalog.js';
import { renderExport } from './background.js';

const DEF = { where: 'album', dir: '', sub: 'Exports', naming: 'original', custom: 'Photo', start: 1, format: 'jpeg', quality: 90, depth: 8, size: 'full', long: 2048, short: 1080, noUp: true, open: true };
const opts = () => ({ ...DEF, ...(C.settings.export || {}) });

export async function exportDialog(ps) {
  const o = opts();
  const body = h('div.export');
  const paint = () => {
    body.replaceChildren(
      h('div.erow', {}, h('div.plabel', {}, 'Presets'), select([['', 'Choose a preset\u2026'], ...(C.settings.exportPresets || []).map((x, i) => [String(i), x.name])], '', (v) => { if (v === '') return; Object.assign(o, C.settings.exportPresets[+v].o); paint(); }),
        h('button.link', { onclick: async () => { const n = await prompt2('Save export preset', 'Name', 'My export'); if (!n) return; (C.settings.exportPresets ||= []).push({ name: n, o: { ...o } }); cat.saveSettings(); paint(); } }, 'Save as preset')),
      h('div.erow', {}, h('div.plabel', {}, 'Location'),
        select([['album', 'A folder inside each photo\u2019s album'], ['dir', 'A folder I choose']], o.where, (v) => { o.where = v; paint(); }),
        o.where === 'dir' ? h('div.prow', {}, h('span.path', {}, o.dir || 'No folder chosen'), h('button.btn', { onclick: async () => { const d = await api.pickDir(); if (d) { o.dir = d; paint(); } } }, icon('folder'), 'Choose\u2026')) : null,
        h('label.field', {}, h('span', {}, 'Subfolder'), h('input.text', { value: o.sub, placeholder: 'none', oninput: (e) => { o.sub = e.target.value; } }))),
      h('div.erow', {}, h('div.plabel', {}, 'File names'),
        select([['original', 'Original name'], ['film', 'Original name and film'], ['custom', 'Custom name and number'], ['date', 'Date and original name']], o.naming, (v) => { o.naming = v; paint(); }),
        o.naming === 'custom' ? h('div.prow', {}, h('input.text', { value: o.custom, oninput: (e) => { o.custom = e.target.value; } }), h('span.hint', {}, 'starting at'), h('input.text.num', { type: 'number', value: o.start, min: 0, oninput: (e) => { o.start = Number(e.target.value) || 1; } })) : null),
      h('div.erow', {}, h('div.plabel', {}, 'Format'),
        select([['jpeg', 'JPEG'], ['png', 'PNG'], ['tiff', 'TIFF']], o.format, (v) => { o.format = v; paint(); }),
        o.format === 'jpeg' ? slider({ label: 'Quality', min: 10, max: 100, value: o.quality, def: 90, onInput: (v) => { o.quality = v; } }) : null,
        o.format === 'tiff' ? select([['8', '8 bits per channel'], ['16', '16 bits per channel']], String(o.depth), (v) => { o.depth = Number(v); }) : null),
      h('div.erow', {}, h('div.plabel', {}, 'Size'),
        select([['full', 'Full size'], ['long', 'Long edge'], ['short', 'Short edge']], o.size, (v) => { o.size = v; paint(); }),
        o.size !== 'full' ? h('div.prow', {}, h('input.text.num', { type: 'number', value: o.size === 'long' ? o.long : o.short, min: 64, oninput: (e) => { o[o.size] = Number(e.target.value) || 2048; } }), h('span.hint', {}, 'pixels'), check('Don\u2019t enlarge', o.noUp, (v) => { o.noUp = v; })) : null),
      check('Show the folder when done', o.open, (v) => { o.open = v; }));
  };
  paint();
  const ok = await dialog(`Export ${ps.length} photo${ps.length === 1 ? '' : 's'}`, body, [{ label: 'Cancel', value: false }, { label: 'Export', primary: true, value: true }], { wide: true });
  if (!ok) return;
  if (o.where === 'dir' && !o.dir) { toast('Choose a folder to export to.'); return exportDialog(ps); }
  C.settings.export = o; cat.saveSettings();
  queue.push({ ps, o }); run();
}

const queue = []; let running = false;
async function run() {
  if (running) return; running = true;
  while (queue.length) {
    const { ps, o } = queue.shift();
    let n = 0, last = null; const t0 = performance.now();
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      task(`Exporting ${i + 1} of ${ps.length}: ${p.f.name}`, i / ps.length);
      try {
        const size = o.size === 'full' ? null : (w, hh) => { const edge = o.size === 'long' ? Math.max(w, hh) : Math.min(w, hh), k = o[o.size] / edge; return o.noUp ? Math.min(1, k) : k; };
        const deep = o.format === 'tiff' && o.depth === 16;
        const r = await renderExport(p, size, deep, (k) => task(`Exporting ${i + 1} of ${ps.length}: ${p.f.name}`, (i + k) / ps.length));
        const bytes = await encode(r, o);
        const dir = (o.where === 'dir' ? o.dir : p.A.dir) + (o.sub ? C.sep + o.sub.replace(/[\\/:*?"<>|]/g, '_') : '');
        const file = `${dir}${C.sep}${fileName(p, o, i)}.${o.format === 'jpeg' ? 'jpg' : o.format === 'png' ? 'png' : 'tif'}`;
        await api.writeFile(file, bytes); n++; last = dir;
      } catch (e) { console.error(e); toast(`Couldn\u2019t export ${p.f.name}: ${e.message}`, 7000); }
    }
    task(null);
    toast(`Exported ${n} photo${n === 1 ? '' : 's'} in ${Math.round((performance.now() - t0) / 1000)}s.`, 5000, last ? { label: 'Show', fn: () => api.open(last) } : null);
    if (o.open && last) api.open(last);
  }
  running = false;
}
function fileName(p, o, i) {
  const base = p.f.name.replace(/\.[^.]+$/, '') + (p.f.copyOf ? `-${(p.f.copyName || 'copy').replace(/\s+/g, '')}` : '');
  const st = cat.stockOf(cat.editOf(p).film.stock);
  const clean = (s) => s.replace(/[\\/:*?"<>|]/g, '_');
  if (o.naming === 'film') return clean(`${base} ${st ? st.short : 'neutral'}`);
  if (o.naming === 'custom') return clean(`${o.custom || 'Photo'}-${String(o.start + i).padStart(3, '0')}`);
  if (o.naming === 'date') { const t = p.f.meta && p.f.meta.time ? new Date(p.f.meta.time) : new Date(p.f.time || Date.now()); return clean(`${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')} ${base}`); }
  return clean(base);
}
async function encode(r, o) {
  if (o.format === 'tiff') return tiff(r, o.depth === 16);
  const c = new OffscreenCanvas(r.width, r.height);
  c.getContext('2d').putImageData(new ImageData(r.data, r.width, r.height), 0, 0);
  const b = await c.convertToBlob({ type: o.format === 'png' ? 'image/png' : 'image/jpeg', quality: o.quality / 100 });
  return new Uint8Array(await b.arrayBuffer());
}
// a plain, uncompressed RGB TIFF (8 or 16 bits)
export function tiff(r, deep) {
  const W = r.width, H = r.height, bps = deep ? 2 : 1, dataLen = W * H * 3 * bps, nTags = 11, ifd = 8, extra = ifd + 2 + nTags * 12 + 4;
  const buf = new ArrayBuffer(extra + 6 + 16 + dataLen), v = new DataView(buf), u8 = new Uint8Array(buf);
  v.setUint16(0, 0x4949); v.setUint16(2, 42, true); v.setUint32(4, ifd, true);
  const bpsAt = extra, resAt = extra + 6, dataAt = extra + 6 + 16;
  v.setUint16(bpsAt, bps * 8, true); v.setUint16(bpsAt + 2, bps * 8, true); v.setUint16(bpsAt + 4, bps * 8, true);
  v.setUint32(resAt, 300, true); v.setUint32(resAt + 4, 1, true); v.setUint32(resAt + 8, 300, true); v.setUint32(resAt + 12, 1, true);
  let p = ifd; v.setUint16(p, nTags, true); p += 2;
  const tag = (id, type, count, value) => { v.setUint16(p, id, true); v.setUint16(p + 2, type, true); v.setUint32(p + 4, count, true); if (type === 3 && count === 1) v.setUint16(p + 8, value, true); else v.setUint32(p + 8, value, true); p += 12; };
  tag(256, 4, 1, W); tag(257, 4, 1, H); tag(258, 3, 3, bpsAt); tag(259, 3, 1, 1); tag(262, 3, 1, 2); tag(273, 4, 1, dataAt); tag(277, 3, 1, 3); tag(278, 4, 1, H); tag(279, 4, 1, dataLen); tag(282, 5, 1, resAt); tag(283, 5, 1, resAt + 8);
  v.setUint32(p, 0, true);
  const d = r.data;
  if (deep) { for (let i = 0, j = dataAt; i < W * H; i++) for (let k = 0; k < 3; k++, j += 2) v.setUint16(j, Math.round(Math.min(1, Math.max(0, d[i * 4 + k])) * 65535), true); }
  else for (let i = 0, j = dataAt; i < W * H; i++, j += 3) { u8[j] = d[i * 4]; u8[j + 1] = d[i * 4 + 1]; u8[j + 2] = d[i * 4 + 2]; }
  return u8;
}
