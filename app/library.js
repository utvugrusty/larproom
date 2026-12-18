// The Library: albums down the left, the grid in the middle, the photo's details on the right.
import { h, icon, toast, dialog, prompt2, menu, panel, select, seg } from './ui.js';
import * as cat from './catalog.js';
import { C } from './catalog.js';
import { V, refresh, onView, cell, decorate, choose, go, actions, activePhoto, selected, computeList } from './app.js';

export function Library() {
  let off = null, grid, left, right, lastActive = null;
  const src = () => V.source;
  function setSource(s) { V.source = s; C.settings.source = s; cat.saveSettings(); refresh(); paintLeft(); }
  async function newAlbum() { const n = await prompt2('New album', 'Name', 'New album'); if (!n) return; const A = await cat.newAlbum(n); setSource({ type: 'album', dir: A.dir }); }
  function albumMenu(e, A) {
    menu(e, [
      { label: 'Import into this album\u2026', fn: () => { setSource({ type: 'album', dir: A.dir }); actions.import(); } },
      { label: 'Rename\u2026', fn: async () => { const n = await prompt2('Rename album', 'Name', A.roll.name); if (n) { cat.renameAlbum(A, n); paintLeft(); } } },
      { label: 'Show in folder', fn: () => api.open(A.dir) },
      '-',
      { label: 'Delete album\u2026', fn: async () => { const ok = await dialog(`Delete \u201C${A.roll.name}\u201D?`, h('p', {}, `Its ${A.roll.frames.length} photos and their RAW files go to the bin with it.`), [{ label: 'Cancel', value: false }, { label: 'Delete', primary: true, danger: true, value: true }]); if (ok) { await cat.deleteAlbum(A); if (src().dir === A.dir) setSource({ type: 'all' }); else { refresh(); paintLeft(); } } } },
    ]);
  }
  function paintLeft() {
    if (!left) return;
    const n = (f) => C.photos.filter(f).length;
    const item = (label, s, count, extra = {}) => h('button.src' + (src().type === s.type && src().dir === s.dir ? '.on' : ''), { onclick: () => setSource(s), ...extra }, h('span', {}, label), h('em', {}, count));
    left.replaceChildren(
      panel('catalog', 'Catalog', h('div.srcs', {},
        item('All photographs', { type: 'all' }, C.photos.length),
        item('Picks', { type: 'picks' }, n((p) => p.f.flag === 1)),
        item('Edited', { type: 'edited' }, n(cat.isEdited)),
        item('Rejected', { type: 'rejects' }, n((p) => p.f.flag === -1))), { open: true }),
      panel('albums', 'Albums', h('div.srcs', {}, C.albums.length ? C.albums.map((A) => item(A.roll.name, { type: 'album', dir: A.dir }, A.roll.frames.length, { oncontextmenu: (e) => albumMenu(e, A), title: A.dir })) : h('p.hint', {}, 'No albums yet. Import some photos to make one.')),
        { open: true, actions: h('button.mini', { title: 'New album', onclick: newAlbum }, icon('plus', 13)) }),
      h('div.sp'),
      h('div.leftfoot', {}, h('button.btn.primary.wide', { onclick: () => actions.import() }, icon('import'), 'Import\u2026')));
  }
  function filterBar() {
    const f = V.filter, set = (k, v) => { f[k] = v; refresh(); };
    const lbl = h('div.labels', {}, ...cat.LABELS.map(([k, c]) => h('button.lb' + (f.label === k ? '.on' : ''), { title: k, style: { '--c': c }, onclick: (e) => { set('label', f.label === k ? null : k); e.currentTarget.parentNode.querySelectorAll('.lb').forEach((b) => b.classList.toggle('on', b.title === f.label)); } })));
    return h('div.filters', {},
      h('div.search', {}, icon('search', 13), h('input', { type: 'search', placeholder: 'Search names, keywords, cameras', value: f.text, oninput: (e) => set('text', e.target.value) })),
      h('label.fl', {}, 'Flag', select([['any', 'Any'], ['picks', 'Picks'], ['unflagged', 'Unflagged'], ['norejects', 'Not rejected'], ['rejects', 'Rejected']], f.flag, (v) => set('flag', v))),
      h('label.fl', {}, 'Rating', select([[0, 'Any'], [1, '\u2605 and up'], [2, '\u2605\u2605 and up'], [3, '\u2605\u2605\u2605 and up'], [4, '\u2605\u2605\u2605\u2605 and up'], [5, '\u2605\u2605\u2605\u2605\u2605']].map(([v, l]) => [String(v), l]), String(f.rating), (v) => set('rating', Number(v)))),
      h('label.fl', {}, 'Edits', select([['any', 'Any'], ['yes', 'Edited'], ['no', 'Not edited']], f.edited, (v) => set('edited', v))),
      h('label.fl', {}, 'Label', lbl),
      h('div.sp'),
      h('label.fl', {}, 'Sort', select([['time', 'Capture time'], ['name', 'File name'], ['rating', 'Rating'], ['edited', 'Last edited']], V.sort, (v) => { V.sort = v; C.settings.sort = v; cat.saveSettings(); refresh(); })));
  }
  function paintGrid() {
    if (!grid) return;
    grid.style.setProperty('--cell', V.grid + 'px');
    if (!V.list.length) { grid.replaceChildren(h('div.empty', {}, C.photos.length ? h('p', {}, 'No photos match.') : [h('h2', {}, 'Welcome to Larproom'), h('p', {}, 'Bring in photos (RAW, JPEG or PNG) from a memory card or a folder to get started.'), h('button.btn.primary', { onclick: () => actions.import() }, icon('import'), 'Import photos\u2026')])); return; }
    const keys = V.list.map((p) => p.key).join('|');
    if (grid.dataset.keys !== keys) { grid.dataset.keys = keys; grid.replaceChildren(...V.list.map((p) => { const c = cell(p, 'gc'); c.append(h('div.cap', {}, h('span', {}, cat.nameOf(p)))); return c; })); }
    else for (const el of grid.children) { const p = C.byKey.get(el.dataset.key); if (p) decorate(el, p); }
    if (lastActive !== V.active) { lastActive = V.active; const a = grid.querySelector('.act'); if (a) a.scrollIntoView({ block: 'nearest' }); }
  }
  function paintRight() {
    if (!right) return;
    const p = activePhoto(), ps = selected();
    if (!p) { right.replaceChildren(h('p.hint', { style: { padding: '16px' } }, 'No photo selected.')); return; }
    const m = p.f.meta || {}, row = (k, v) => (v ? h('tr', {}, h('th', {}, k), h('td', {}, v)) : null);
    const stars = h('div.stars.big', {}, ...[1, 2, 3, 4, 5].map((i) => h('button' + (i <= (p.f.rating || 0) ? '.on' : ''), { title: `${i} star${i > 1 ? 's' : ''}`, onclick: () => actions.rate(p.f.rating === i ? 0 : i) }, '\u2605')));
    const flags = seg([[1, 'Pick'], [0, 'None'], [-1, 'Reject']], p.f.flag || 0, (v) => actions.flag(v));
    const labels = h('div.labels', {}, ...cat.LABELS.map(([k, c]) => h('button.lb' + (p.f.label === k ? '.on' : ''), { title: k, style: { '--c': c }, onclick: () => actions.label(k) })));
    const kw = h('textarea.kw', { rows: 3, placeholder: 'Keywords, separated by commas', onchange: (e) => { for (const q of ps) cat.setKeywords(q, e.target.value.split(',').map((s) => s.trim()).filter(Boolean)); refresh('meta'); } }, (p.f.keywords || []).join(', '));
    const e = cat.editOf(p), st = cat.stockOf(e.film.stock);
    const sh = m.shutter ? (m.shutter >= 1 ? `${m.shutter}s` : `1/${Math.round(1 / m.shutter)}s`) : null;
    right.replaceChildren(
      panel('lib-info', ps.length > 1 ? `${ps.length} selected` : 'Photo', h('div.info', {}, h('div.fname', {}, cat.nameOf(p)), h('div.irow', {}, stars), h('div.irow', {}, flags), h('div.irow', {}, labels)), { open: true }),
      panel('lib-meta', 'Metadata', h('table.meta', {},
        row('Album', p.A.roll.name), row('Captured', m.time ? new Date(m.time).toLocaleString() : null), row('Camera', [m.make, m.model].filter(Boolean).join(' ')), row('Lens', m.lens),
        row('Exposure', [sh, m.aperture ? `f/${m.aperture}` : null, m.iso ? `ISO ${m.iso}` : null].filter(Boolean).join('  \u00B7  ')), row('Focal length', m.focal ? `${Math.round(m.focal)} mm` : null),
        row('Size', m.width ? `${m.width} \u00D7 ${m.height}` : null), row('Film', st ? `${st.brand} ${st.name}` : cat.isEdited(p) ? 'None' : null)), { open: true }),
      panel('lib-kw', 'Keywords', kw, { open: true }));
  }
  return {
    newAlbum,
    enter({ left: L, center, right: R }) {
      left = L; right = R;
      grid = h('div.grid', { onmousedown: (e) => { if (e.target === grid) { V.sel.clear(); if (V.active) V.sel.add(V.active); refresh('active'); } } });
      const size = h('input', { type: 'range', min: 100, max: 360, value: V.grid, oninput: (e) => { V.grid = Number(e.target.value); grid.style.setProperty('--cell', V.grid + 'px'); }, onchange: () => { C.settings.grid = V.grid; cat.saveSettings(); } });
      center.append(filterBar(), grid, h('div.gridbar', {}, h('button.tb', { onclick: () => actions.import() }, icon('import'), 'Import'), h('div.sp'), h('span.hint', {}, 'Thumbnails'), size));
      lastActive = null; paintLeft(); paintGrid(); paintRight();
      off = onView((w) => { paintGrid(); paintRight(); if (w === 'list' || w === 'meta' || w === 'edit') paintLeft(); });
    },
    leave() { off && off(); off = null; grid = left = right = null; },
    key(e) {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { const per = Math.max(1, Math.floor(grid.clientWidth / (V.grid + 8))); const i = V.list.findIndex((p) => p.key === V.active); const j = Math.max(0, Math.min(V.list.length - 1, i + (e.key === 'ArrowUp' ? -per : per))); if (V.list[j]) choose(V.list[j], e); return true; }
      if (e.key === 'Enter') { go('develop'); return true; }
      return false;
    },
  };
}
