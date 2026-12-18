// Small pieces every screen uses: the DOM helper, toasts, dialogs, sliders, panels, menus.

// append() and friends turn null into the text "null"; here they skip it, so `cond ? el : null` works anywhere
for (const proto of [Element.prototype, DocumentFragment.prototype]) for (const m of ['append', 'replaceChildren', 'prepend']) {
  const f = proto[m]; proto[m] = function (...a) { return f.apply(this, a.flat(9).filter((x) => x != null && x !== false)); };
}
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export function h(tag, attrs, ...kids) {
  const m = /^([a-z0-9]*)((?:[.#][\w-]+)*)$/i.exec(tag) || [0, tag, ''];
  const el = document.createElement(m[1] || 'div');
  for (const part of (m[2] || '').match(/[.#][\w-]+/g) || []) part[0] === '.' ? el.classList.add(part.slice(1)) : (el.id = part.slice(1));
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) p.startsWith('--') ? el.style.setProperty(p, x) : (el.style[p] = x);
    else if (k === 'class') el.className += ' ' + v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(9)) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const isMac = /Mac/.test(navigator.platform);
export const mod = (e) => (isMac ? e.metaKey : e.ctrlKey);
export const KEY = isMac ? '\u2318' : 'Ctrl+';

// ---------- icons (simple line drawings)
const P = {
  crop: 'M6 2v16h16M2 6h16v16', heal: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 8v8M8 12h8', mask: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 3v18',
  drop: 'M12 3l5 8a6 6 0 1 1-10 0z', plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18', eye: 'M2 12s4-7 10-7s10 7 10 7s-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  eyeoff: 'M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3 3.6M6.6 6.6C3.8 8.3 2 12 2 12s4 7 10 7c1.7 0 3.2-.4 4.5-1',
  linear: 'M3 4h18M3 20h18M3 12h18', radial: 'M12 4a8 6 0 1 0 0.01 0M12 9v6M9 12h6', brush: 'M14 4l6 6l-9 9H5v-6zM4 20l3-3',
  rotl: 'M4 9a8 8 0 1 1 2 8M4 4v5h5', rotr: 'M20 9a8 8 0 1 0-2 8M20 4v5h-5', flip: 'M12 3v18M8 7l-5 5l5 5M16 7l5 5l-5 5',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z', star: 'M12 3l2.7 5.6l6.1.9l-4.4 4.3l1 6.1L12 17l-5.4 2.9l1-6.1L3.2 9.5l6.1-.9z',
  flag: 'M5 21V4h11l-2 4l2 4H5', reject: 'M5 21V4h11l-2 4l2 4H5M9 6l4 4M13 6l-4 4', import: 'M12 3v12M7 10l5 5l5-5M4 19h16', export: 'M12 15V3M7 8l5-5l5 5M4 19h16',
  gear: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1',
  folder: 'M3 6h6l2 2h10v11H3z', copy: 'M8 8h12v12H8zM4 16V4h12', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  compare: 'M12 3v18M3 5h18v14H3z', picker: 'M14 4l6 6M4 20l3-1l9-9l-2-2l-9 9z', check: 'M5 12l5 5l9-10', chevron: 'M9 6l6 6l-6 6', dots: 'M5 12h.01M12 12h.01M19 12h.01',
  search: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M20 20l-4-4', film: 'M4 4h16v16H4zM8 4v16M16 4v16M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4', reset: 'M4 12a8 8 0 1 0 3-6.2M4 4v5h5',
};
export function icon(name, size = 16) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('class', 'ic');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', P[name] || ''); s.append(p);
  return s;
}

// ---------- toasts and the task line in the top bar
let toastT;
export function toast(msg, ms = 2600, action) {
  const t = $('#toast'); t.replaceChildren(h('span', {}, msg), action ? h('button', { onclick: () => { action.fn(); t.classList.remove('on'); } }, action.label) : null);
  t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms);
}
export function task(text, k) {
  const el = $('#task'); if (!el) return;
  if (!text) { el.classList.remove('on'); return; }
  el.classList.add('on'); el.replaceChildren(h('span', {}, text), h('i', {}, h('b', { style: { width: `${Math.round((k || 0) * 100)}%` } })));
}

// ---------- dialogs
export function dialog(title, body, buttons = [], opts = {}) {
  return new Promise((resolve) => {
    const veil = h('div.veil'), box = h('div.dialog' + (opts.wide ? '.wide' : ''), { role: 'dialog' });
    const close = (v) => { veil.remove(); removeEventListener('keydown', key, true); resolve(v); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement) && buttons.length) { const d = buttons.find((b) => b.primary); if (d) { e.preventDefault(); e.stopPropagation(); close(typeof d.value === 'function' ? d.value() : d.value ?? true); } } };
    box.append(h('h3', {}, title), h('div.dbody', {}, body), h('div.dfoot', {}, ...buttons.map((b) => h('button.btn' + (b.primary ? '.primary' : '') + (b.danger ? '.danger' : ''), { onclick: () => close(typeof b.value === 'function' ? b.value() : b.value ?? true) }, b.label))));
    veil.append(box); document.body.append(veil); addEventListener('keydown', key, true);
    veil.addEventListener('mousedown', (e) => { if (e.target === veil) close(null); });
    setTimeout(() => { const f = box.querySelector('input, select, textarea'); if (f) f.focus(); }, 30);
  });
}
export const confirm2 = (title, text, ok = 'OK', danger = false) => dialog(title, h('p', {}, text), [{ label: 'Cancel', value: false }, { label: ok, value: true, primary: true, danger }]);
export async function prompt2(title, label, value = '') {
  const inp = h('input.text', { value, type: 'text' });
  const r = await dialog(title, h('label.field', {}, h('span', {}, label), inp), [{ label: 'Cancel', value: null }, { label: 'OK', primary: true, value: () => inp.value }]);
  return r == null ? null : String(r).trim();
}
// a little menu at the pointer
export function menu(e, items) {
  e.preventDefault(); e.stopPropagation();
  document.querySelectorAll('.ctx').forEach((m) => m.remove());
  const m = h('div.ctx', {}, ...items.filter(Boolean).map((it) => it === '-' ? h('hr') : h('button', { disabled: it.disabled, onclick: () => { m.remove(); it.fn(); } }, it.label, it.key ? h('kbd', {}, it.key) : null)));
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(e.clientX, innerWidth - r.width - 6) + 'px'; m.style.top = Math.min(e.clientY, innerHeight - r.height - 6) + 'px';
  setTimeout(() => addEventListener('mousedown', function off(ev) { if (!m.contains(ev.target)) { m.remove(); removeEventListener('mousedown', off); } }), 0);
}

// ---------- a slider in the Lightroom manner: label, value, track. Double-click resets; the value can be typed.
// opts: { label, min, max, step, value, def, fmt, onInput(v), onChange(v), grad (css background for the track) }
export function slider(o) {
  const step = o.step ?? 1, def = o.def ?? 0, fmt = o.fmt || ((v) => (step < 1 ? (v > 0 ? '+' : '') + v.toFixed(step < 0.1 ? 2 : 1) : (v > 0 && o.min < 0 ? '+' : '') + Math.round(v)));
  const inp = h('input', { type: 'range', min: o.min, max: o.max, step, value: o.value ?? def });
  const val = h('input.val', { type: 'text', value: fmt(o.value ?? def), spellcheck: false });
  const el = h('div.sl' + (o.disabled ? '.off' : ''), {}, h('div.slh', {}, h('label', { ondblclick: () => set(def, true) }, o.label), val), h('div.trk', { style: o.grad ? { '--grad': o.grad } : null }, inp));
  let start = null;
  const paint = () => { const k = (Number(inp.value) - o.min) / (o.max - o.min), z = (clamp(def, o.min, o.max) - o.min) / (o.max - o.min); inp.style.setProperty('--a', `${Math.min(k, z) * 100}%`); inp.style.setProperty('--b', `${Math.max(k, z) * 100}%`); };
  const set = (v, commit) => { v = clamp(Number(v), o.min, o.max); inp.value = v; val.value = fmt(Number(inp.value)); paint(); o.onInput && o.onInput(Number(inp.value)); if (commit) o.onChange && o.onChange(Number(inp.value), start); };
  inp.addEventListener('pointerdown', () => { start = Number(inp.value); });
  inp.addEventListener('input', () => { val.value = fmt(Number(inp.value)); paint(); o.onInput && o.onInput(Number(inp.value)); });
  inp.addEventListener('change', () => { o.onChange && o.onChange(Number(inp.value), start); start = null; });
  inp.addEventListener('dblclick', () => set(def, true));
  inp.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.stopPropagation(); });
  val.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { set(parseFloat(val.value) || 0, true); val.blur(); } if (e.key === 'Escape') { val.value = fmt(Number(inp.value)); val.blur(); } });
  val.addEventListener('blur', () => { const v = parseFloat(val.value); if (!isNaN(v) && v !== Number(inp.value)) set(v, true); else val.value = fmt(Number(inp.value)); });
  el.setValue = (v) => { inp.value = v; val.value = fmt(Number(inp.value)); paint(); };
  el.input = inp; paint();
  return el;
}
// a collapsible panel; remembers whether it was open
const OPEN = (() => { try { return JSON.parse(localStorage.getItem('panels') || '{}'); } catch { return {}; } })();
export function panel(id, title, body, opts = {}) {
  const open = OPEN[id] ?? opts.open ?? false;
  const el = h('section.panel' + (open ? '.open' : ''), { 'data-id': id });
  const head = h('header', { onclick: (e) => { if (e.target.closest('.pact')) return; el.classList.toggle('open'); OPEN[id] = el.classList.contains('open'); try { localStorage.setItem('panels', JSON.stringify(OPEN)); } catch {} } },
    icon('chevron', 12), h('span', {}, title), h('span.pact', {}, opts.actions || null));
  el.append(head, h('div.pbody', {}, body));
  return el;
}
export const seg = (opts, value, on) => {
  const el = h('div.seg');
  for (const [v, label] of opts) el.append(h('button' + (v === value ? '.on' : ''), { onclick: () => { el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(v))); on(v); }, 'data-v': String(v) }, label));
  return el;
};
export const select = (opts, value, on) => h('select', { onchange: (e) => on(e.target.value) }, ...opts.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
export const check = (label, value, on) => h('label.chk', {}, h('input', { type: 'checkbox', checked: !!value, onchange: (e) => on(e.target.checked) }), h('span', {}, label));
