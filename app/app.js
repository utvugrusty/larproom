// Larproom: the window. Top bar, the two modules (Library and Develop), the filmstrip, keys and menus.
import { h, $, icon, toast, dialog, mod, clamp, menu, KEY, task } from './ui.js';
import * as cat from './catalog.js';
import { C } from './catalog.js';
import { Library } from './library.js';
import { Develop } from './develop.js';
import { importPhotos } from './import.js';
import { exportDialog } from './export.js';
import { renderThumb } from './background.js';
import { settingsDialog, aboutDialog, checkUpdatesQuietly } from './settings.js';

// what's being looked at
export const V = {
  module: 'library', source: { type: 'all' }, filter: { text: '', flag: 'any', rating: 0, label: null, edited: 'any' }, sort: 'time',
  list: [], sel: new Set(), active: null, grid: 180,
};
export const activePhoto = () => (V.active && C.byKey.get(V.active)) || null;
export const selected = () => { const s = V.list.filter((p) => V.sel.has(p.key)); return s.length ? s : activePhoto() ? [activePhoto()] : []; };

export function computeList() {
  let ps = C.photos;
  const s = V.source;
  if (s.type === 'album') ps = ps.filter((p) => p.A.dir === s.dir);
  else if (s.type === 'picks') ps = ps.filter((p) => p.f.flag === 1);
  else if (s.type === 'rejects') ps = ps.filter((p) => p.f.flag === -1);
  else if (s.type === 'edited') ps = ps.filter((p) => cat.isEdited(p));
  const f = V.filter;
  if (f.text) { const t = f.text.toLowerCase(); ps = ps.filter((p) => `${p.f.name} ${(p.f.keywords || []).join(' ')} ${p.A.roll.name} ${(p.f.meta && p.f.meta.model) || ''}`.toLowerCase().includes(t)); }
  if (f.flag === 'picks') ps = ps.filter((p) => p.f.flag === 1); else if (f.flag === 'unflagged') ps = ps.filter((p) => !p.f.flag); else if (f.flag === 'rejects') ps = ps.filter((p) => p.f.flag === -1); else if (f.flag === 'norejects') ps = ps.filter((p) => p.f.flag !== -1);
  if (f.rating) ps = ps.filter((p) => (p.f.rating || 0) >= f.rating);
  if (f.label) ps = ps.filter((p) => p.f.label === f.label);
  if (f.edited === 'yes') ps = ps.filter((p) => cat.isEdited(p)); else if (f.edited === 'no') ps = ps.filter((p) => !cat.isEdited(p));
  const by = { time: (a, b) => cat.timeOf(a) - cat.timeOf(b) || a.f.name.localeCompare(b.f.name), name: (a, b) => a.f.name.localeCompare(b.f.name, undefined, { numeric: true }), rating: (a, b) => (b.f.rating || 0) - (a.f.rating || 0) || cat.timeOf(a) - cat.timeOf(b), edited: (a, b) => (b.f.edited || 0) - (a.f.edited || 0) }[V.sort] || (() => 0);
  V.list = ps.slice().sort(by);
  for (const k of [...V.sel]) if (!V.list.some((p) => p.key === k)) V.sel.delete(k);
  if (V.active && !V.list.some((p) => p.key === V.active)) V.active = V.list.length ? V.list[0].key : null;
  if (!V.active && V.list.length) V.active = V.list[0].key;
  return V.list;
}
const listeners = new Set();
export const onView = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export function refresh(what = 'list') { if (what === 'list') computeList(); listeners.forEach((fn) => fn(what)); paintStrip(); }

// ---------- choosing photos
export function choose(p, e = {}) {
  if (!p) return;
  if (e.shiftKey && V.active) {
    const a = V.list.findIndex((x) => x.key === V.active), b = V.list.findIndex((x) => x.key === p.key);
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) V.sel.add(V.list[i].key);
  } else if (mod(e)) { if (V.sel.has(p.key)) V.sel.delete(p.key); else V.sel.add(p.key); if (!V.sel.size) V.sel.add(p.key); }
  else { V.sel.clear(); V.sel.add(p.key); }
  V.active = p.key; refresh('active');
}
export function step(d) {
  const i = V.list.findIndex((p) => p.key === V.active), j = clamp(i + d, 0, V.list.length - 1);
  if (V.list[j] && j !== i) choose(V.list[j]);
}

// ---------- modules
let modules = {}, current = null;
export function go(name) {
  if (name === 'develop' && !activePhoto()) { toast('Pick a photo first.'); return; }
  if (current === modules[name]) return;
  if (current) current.leave();
  V.module = name; current = modules[name];
  document.body.dataset.module = name;
  document.querySelectorAll('#modules button').forEach((b) => b.classList.toggle('on', b.dataset.m === name));
  for (const id of ['left', 'center', 'right']) $('#' + id).replaceChildren();
  current.enter({ left: $('#left'), center: $('#center'), right: $('#right') });
  paintStrip();
}

// ---------- the filmstrip, along the bottom of both modules
const seen = new Map();
let io = null;
function thumbEl(p) {
  const img = h('img', { draggable: false, alt: '' }), u = cat.thumbOf(p);
  if (u) img.src = u;
  return img;
}
export function cell(p, cls) {
  const el = h('div.' + cls, { 'data-key': p.key, onmousedown: (e) => { if (e.button === 0) choose(p, e); }, ondblclick: () => go('develop'), oncontextmenu: (e) => photoMenu(e, p) });
  el.append(h('div.ph', {}, thumbEl(p)));
  decorate(el, p);
  if (io) io.observe(el);
  return el;
}
export function decorate(el, p) {
  el.classList.toggle('sel', V.sel.has(p.key)); el.classList.toggle('act', V.active === p.key);
  el.classList.toggle('rej', p.f.flag === -1);
  const lab = cat.LABELS.find(([k]) => k === p.f.label);
  el.style.setProperty('--label', lab ? lab[1] : 'transparent');
  let b = el.querySelector('.badges'); if (!b) { b = h('div.badges'); el.append(b); }
  b.replaceChildren(
    p.f.flag === 1 ? h('span.flag.pick', { title: 'Pick' }, icon('flag', 11)) : p.f.flag === -1 ? h('span.flag.rej', { title: 'Rejected' }, icon('reject', 11)) : null,
    p.f.rating ? h('span.stars', {}, '\u2605'.repeat(p.f.rating)) : null,
    cat.isEdited(p) ? h('span.ed', { title: 'Edited' }, icon('reset', 10)) : null,
    p.f.copyOf ? h('span.vc', { title: 'Virtual copy' }, '\u29C9') : null);
}
let stripActive = null;
export function paintStrip() {
  const s = $('#strip'); if (!s) return;
  const keys = V.list.map((p) => p.key).join('|');
  if (s.dataset.keys !== keys) {
    s.dataset.keys = keys;
    s.replaceChildren(...V.list.map((p) => cell(p, 'fs')));
  } else for (const el of s.children) { const p = C.byKey.get(el.dataset.key); if (p) decorate(el, p); }
  if (stripActive !== V.active) { stripActive = V.active; const a = s.querySelector('.act'); if (a) { const r = a.getBoundingClientRect(), sr = s.getBoundingClientRect(); if (r.left < sr.left || r.right > sr.right) a.scrollIntoView({ inline: 'center', block: 'nearest' }); } }
  $('#stripinfo').textContent = `${V.list.length} photo${V.list.length === 1 ? '' : 's'}${V.sel.size > 1 ? ` \u00B7 ${V.sel.size} selected` : ''}${activePhoto() ? ` \u00B7 ${cat.nameOf(activePhoto())}` : ''}`;
}
cat.onThumb((p, url) => { document.querySelectorAll(`[data-key="${CSS.escape(p.key)}"] img`).forEach((i) => { i.src = url; }); });

export function photoMenu(e, p) {
  if (!V.sel.has(p.key)) choose(p);
  const ps = selected();
  menu(e, [
    { label: 'Open in Develop', fn: () => go('develop'), key: 'D' },
    '-',
    { label: 'Copy settings', fn: () => actions.copy(), key: KEY + '\u21E7C' },
    { label: 'Paste settings', fn: () => actions.paste(), key: KEY + '\u21E7V', disabled: !clip },
    { label: `Sync settings to ${ps.length} photo${ps.length === 1 ? '' : 's'}\u2026`, fn: () => actions.sync(), disabled: ps.length < 2 },
    { label: 'Reset edits', fn: () => actions.reset(ps) },
    '-',
    { label: 'Create virtual copy', fn: () => actions.virtualCopy(), key: KEY + "'" },
    { label: 'Export\u2026', fn: () => actions.export(), key: KEY + '\u21E7E' },
    { label: 'Show in folder', fn: () => api.open(p.A.dir) },
    '-',
    { label: ps.length > 1 ? `Remove ${ps.length} photos\u2026` : 'Remove photo\u2026', fn: () => actions.remove() },
  ]);
}

// ---------- copy, paste, sync, reset
import { GROUPS, DEFAULT_GROUPS, pick, apply, fresh } from './model.js';
let clip = null;
export function groupPicker(chosen) {
  const boxes = GROUPS.map(([id, label]) => h('label.chk', {}, h('input', { type: 'checkbox', checked: chosen.includes(id), 'data-g': id }), h('span', {}, label)));
  const el = h('div.groups', {}, h('div.gbtns', {}, h('button.link', { onclick: () => boxes.forEach((b) => (b.firstChild.checked = true)) }, 'Check all'), h('button.link', { onclick: () => boxes.forEach((b) => (b.firstChild.checked = false)) }, 'Check none')), h('div.glist', {}, boxes));
  el.value = () => boxes.filter((b) => b.firstChild.checked).map((b) => b.firstChild.dataset.g);
  return el;
}
export const actions = {
  copy: async (ask = false) => {
    const p = activePhoto(); if (!p) return;
    let groups = C.settings.copyGroups || DEFAULT_GROUPS;
    if (ask) { const g = groupPicker(groups); const r = await dialog('Copy settings', g, [{ label: 'Cancel', value: null }, { label: 'Copy', primary: true, value: () => g.value() }]); if (!r) return; groups = r; C.settings.copyGroups = r; cat.saveSettings(); }
    clip = pick(cat.editOf(p), groups); toast(`Copied ${groups.length} group${groups.length === 1 ? '' : 's'} of settings.`);
  },
  paste: () => {
    if (!clip) return toast('Copy settings from a photo first.');
    const ps = selected(); for (const p of ps) { const e = apply(cat.editOf(p), clip); pushHistory(p, 'Paste settings', e); cat.setEdit(p, e); }
    refresh('edit'); toast(`Pasted onto ${ps.length} photo${ps.length === 1 ? '' : 's'}.`);
  },
  sync: async () => {
    const p = activePhoto(), ps = selected().filter((q) => q !== p); if (!p || !ps.length) return toast('Select the photos to sync, with the one to copy from shown.');
    const g = groupPicker(C.settings.syncGroups || DEFAULT_GROUPS);
    const r = await dialog(`Sync settings to ${ps.length} photo${ps.length === 1 ? '' : 's'}`, g, [{ label: 'Cancel', value: null }, { label: 'Sync', primary: true, value: () => g.value() }]);
    if (!r) return; C.settings.syncGroups = r; cat.saveSettings();
    const part = pick(cat.editOf(p), r);
    for (const q of ps) { const e = apply(cat.editOf(q), part); pushHistory(q, 'Sync settings', e); cat.setEdit(q, e); }
    refresh('edit'); toast(`Synced ${ps.length} photo${ps.length === 1 ? '' : 's'}.`);
  },
  reset: (ps = selected()) => { for (const p of ps) { pushHistory(p, 'Reset', cat.freshOf(p)); cat.setEdit(p, cat.freshOf(p)); } refresh('edit'); },
  virtualCopy: () => { const p = activePhoto(); if (!p) return; const q = cat.virtualCopy(p); computeList(); choose(q); toast('Virtual copy made. It shares the RAW file and has its own edit.'); },
  remove: async () => {
    const ps = selected(); if (!ps.length) return;
    const ok = await dialog(ps.length > 1 ? `Remove ${ps.length} photos?` : `Remove ${cat.nameOf(ps[0])}?`, h('p', {}, 'They leave the library. RAW files that no other photo uses go to the bin.'), [{ label: 'Cancel', value: false }, { label: 'Remove', primary: true, danger: true, value: true }]);
    if (!ok) return; await cat.remove(ps); refresh();
  },
  export: () => { const ps = selected(); if (ps.length) exportDialog(ps); else toast('Pick photos to export.'); },
  import: (files) => importPhotos(V.source.type === 'album' ? V.source.dir : null, files).then((r) => { if (r) { V.source = { type: 'album', dir: r.dir }; refresh(); } }),
  rate: (n) => { cat.setRating(selected(), n); refresh('meta'); },
  flag: (n) => { cat.setFlag(selected(), n); refresh('meta'); },
  label: (l) => { cat.setLabel(selected(), l); refresh('meta'); },
};
// history lives with each photo while the app is open
export function pushHistory(p, label, e) {
  const H = p.hist || (p.hist = { steps: [{ label: 'Opened', e: cat.editOf(p) }], at: 0 });
  H.steps.length = H.at + 1; H.steps.push({ label, e: JSON.parse(JSON.stringify(e)), t: Date.now() }); H.at = H.steps.length - 1;
  if (H.steps.length > 200) { H.steps.splice(1, H.steps.length - 200); H.at = H.steps.length - 1; }
}

// ---------- keys
const KEYS = {
  g: () => go('library'), d: () => go('develop'), e: () => go('develop'),
  p: () => actions.flag(1), x: () => actions.flag(-1), u: () => actions.flag(0),
  ArrowLeft: () => step(-1), ArrowRight: () => step(1),
};
for (let i = 0; i <= 5; i++) KEYS[String(i)] = () => actions.rate(i);
['6', '7', '8', '9'].forEach((k, i) => { KEYS[k] = () => actions.label(cat.LABELS[i][0]); });
addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]') && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  if (document.querySelector('.veil')) return;
  if (current && current.key && current.key(e)) { e.preventDefault(); return; }
  if (mod(e)) {
    const k = e.key.toLowerCase();
    if (k === 'c' && e.shiftKey) { e.preventDefault(); actions.copy(e.altKey); return; }
    if (k === 'v' && e.shiftKey) { e.preventDefault(); actions.paste(); return; }
    if (k === "'") { e.preventDefault(); actions.virtualCopy(); return; }
    if (k === 'e' && e.shiftKey) { e.preventDefault(); actions.export(); return; }
    if (k === 'i' && e.shiftKey) { e.preventDefault(); actions.import(); return; }
    if (k === 'a') { e.preventDefault(); V.list.forEach((p) => V.sel.add(p.key)); refresh('active'); return; }
    if (k === 'd') { e.preventDefault(); V.sel.clear(); if (V.active) V.sel.add(V.active); refresh('active'); return; }
    return;
  }
  if (e.key === 'Tab') { e.preventDefault(); document.body.classList.toggle('nopanels'); dispatchEvent(new Event('resize')); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && V.module === 'library') { e.preventDefault(); actions.remove(); return; }
  const f = KEYS[e.key] || KEYS[e.key.toLowerCase()];
  if (f && !e.altKey) { e.preventDefault(); f(); }
});
api.onMenu((id) => {
  const map = {
    import: actions.import, export: actions.export, library: () => go('library'), develop: () => go('develop'),
    'copy-settings': () => actions.copy(true), 'paste-settings': actions.paste, sync: actions.sync, 'virtual-copy': actions.virtualCopy,
    undo: () => current && current.undo && current.undo(), redo: () => current && current.redo && current.redo(),
    settings: settingsDialog, updates: () => settingsDialog(true), credits: aboutDialog, 'rolls-folder': () => api.open(C.info.rolls),
    'new-album': () => modules.library.newAlbum(), remove: actions.remove, 'reset-edit': () => actions.reset(),
    panels: () => { document.body.classList.toggle('nopanels'); dispatchEvent(new Event('resize')); },
    shortcuts: shortcuts,
    'before-close': async () => { await cat.flush(); api.closeOk(); },
  };
  if (current && current.menu && current.menu(id)) return;
  if (map[id]) map[id]();
});
function shortcuts() {
  const rows = [['G', 'Library grid'], ['D or E', 'Develop'], ['\u2190 \u2192', 'Previous / next photo'], ['0 – 5', 'Star rating'], ['P / X / U', 'Pick / reject / unflag'], ['6 – 9', 'Red, yellow, green, blue label'],
    ['R', 'Crop'], ['Q', 'Spot removal'], ['M / \u21E7M / K', 'Linear, radial, brush mask'], ['W', 'White balance picker'], ['\\', 'Before / after'], ['Y', 'Side by side'], ['J', 'Clipping warnings'],
    ['Z or Space', 'Zoom to 100%'], ['O', 'Show the mask'], ['[ ]', 'Brush or spot size'], [KEY + 'Z', 'Undo'], [KEY + '\u21E7C / V', 'Copy / paste settings'], [KEY + "'", 'Virtual copy'], [KEY + '\u21E7E', 'Export'], [KEY + '\u21E7I', 'Import'], ['Tab', 'Hide the side panels']];
  dialog('Keyboard shortcuts', h('table.keys', {}, ...rows.map(([k, v]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, v)))), [{ label: 'Close', primary: true }]);
}

// ---------- start
(async () => {
  try { await cat.load(); } catch (e) { document.body.append(h('pre.fatal', {}, 'Larproom couldn\u2019t start: ' + (e.stack || e))); return; }
  cat.setThumbRenderer(renderThumb);
  V.grid = C.settings.grid || 180; V.sort = C.settings.sort || 'time';
  io = new IntersectionObserver((ents) => { for (const en of ents) if (en.isIntersecting) { const p = C.byKey.get(en.target.dataset.key); const img = en.target.querySelector('img'); if (p && img && !img.src) { const u = cat.thumbOf(p); if (u) img.src = u; } } }, { rootMargin: '400px' });
  document.body.append(
    h('header#top', {}, h('div.brand', {}, h('b', {}, 'Larproom'), h('span', {}, C.info.version)), h('div#task'),
      h('div.tbtns', {}, h('button.tb', { title: 'Import photos', onclick: () => actions.import() }, icon('import'), 'Import'), h('button.tb', { title: 'Export selected', onclick: () => actions.export() }, icon('export'), 'Export'), h('button.tb.icon', { title: 'Settings', onclick: () => settingsDialog() }, icon('gear'))),
      h('nav#modules', {}, h('button', { 'data-m': 'library', onclick: () => go('library') }, 'Library'), h('span', {}, '|'), h('button', { 'data-m': 'develop', onclick: () => go('develop') }, 'Develop'))),
    h('div#main', {}, h('aside#left'), h('section#center'), h('aside#right')),
    h('footer#foot', {}, h('div#stripbar', {}, h('span#stripinfo')), h('div#strip')),
    h('div#toast'));
  modules = { library: Library(), develop: Develop() };
  computeList();
  if (C.settings.source && (C.settings.source.type !== 'album' || C.albums.some((a) => a.dir === C.settings.source.dir))) { V.source = C.settings.source; computeList(); }
  go('library');
  let metaT; cat.onChange((w) => { if (w === 'library') refresh(); else { clearTimeout(metaT); metaT = setTimeout(() => refresh('meta'), 150); } });
  setTimeout(checkUpdatesQuietly, 4000);
  addEventListener('beforeunload', () => { cat.flush(); });
  // RAW files or folders dropped on the window open the import with them
  addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); document.body.classList.add('dropping'); } });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  addEventListener('drop', async (e) => {
    e.preventDefault(); document.body.classList.remove('dropping');
    const paths = [...(e.dataTransfer ? e.dataTransfer.files : [])].map((f) => api.pathFor(f)).filter(Boolean);
    if (!paths.length) return;
    const r = await api.resolve(paths);
    if (!r.files.length) return toast('No photos in that. Larproom takes RAW files, JPEG, PNG and WebP.');
    if (document.querySelector('.veil')) return;
    actions.import(r.files);
  });
  window.__L = { V, C, cat, go, choose, actions, refresh, modules };
})();
