// Larproom's screens: Home, Import, the Edit and Darkroom sides, and the sheets that open over them.
import * as fx from './fx.js';
import * as input from './input.js';
import * as lab from './lab.js';
import * as render from './render.js';
import { canImg, lookOf, LOOKS } from './icons.js';
import * as canister3d from './canister3d.js';
import { cameraSVG, printSVG } from './scenes.js';
import { createStrip } from './strip.js';

// ---------- little helpers
function h(tag, attrs = {}, ...kids) {
  const [t, ...cls] = tag.split('.');
  const el = document.createElement(t || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) { if (p.startsWith('--')) el.style.setProperty(p, x); else el.style[p] = x; }
    else if (k === 'nav') el.dataset.nav = '';
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
const $ = (s, r = document) => r.querySelector(s);
const top = $('#top'), screenEl = $('#screen'), hintsEl = $('#hints'), overlaysEl = $('#overlays');
let toastT;
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmtEV = (v) => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(1);
const fmtPush = (p) => (p === 0 ? 'Box speed' : p > 0 ? `Push +${p}` : `Pull ${p}`);
const dayText = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

// ---------- app state
let INFO, SETTINGS, STOCKS, STATS = {}, BLURBS = {}, SEP = '/';
const byKey = (k) => STOCKS.find((s) => s.key === k) || STOCKS[0];
function saveSettings() { api.setSettings(SETTINGS); }
const isPinned = (k) => (SETTINGS.pinned || []).includes(k);
function togglePin(k) {
  const p = new Set(SETTINGS.pinned || []); p.has(k) ? p.delete(k) : p.add(k);
  SETTINGS.pinned = STOCKS.map((s) => s.key).filter((x) => p.has(x)); saveSettings();
  toast(p.has(k) ? `${byKey(k).name} is pinned.` : `${byKey(k).name} is unpinned.`, 1600);
}
function framePath(dir, f) { return /^([a-zA-Z]:[\\/]|\/)/.test(f.file) ? f.file : dir + SEP + f.file.split('/').join(SEP); }

// ---------- motion
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
function replay(el, cls) { if (!el || REDUCED) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
function pressFx(el) { if (!el) return; el.classList.add('pressed'); setTimeout(() => el.classList.remove('pressed'), 130); }
// light up the hint for whatever was just pressed
const HINT_FOR = { up: ['dpad', 'updown'], down: ['dpad', 'updown'], left: ['dpad', 'leftright'], right: ['dpad', 'leftright'], adjust: ['trig'], lb: ['bumpers'], rb: ['bumpers'], peek: ['x'], wheel: ['y'] };
function flashHint(a) {
  const want = HINT_FOR[a] || [a];
  hintsEl.querySelectorAll('.hint').forEach((b) => { if (want.includes(b.dataset.b) || b.dataset.act === a) replay(b, 'fire'); });
}

// ---------- screens and overlays
let current = null;          // { actions(a, v), hints(), leave() }
const stack = [];            // overlays, last on top
// each area of the app (Home, the darkroom side, the editor side) can be set to the clean Min look or the Max look
function go(scr) {
  document.querySelectorAll('.safelight').forEach((e) => e.remove());
  if (current && current.leave) current.leave();
  while (stack.length) closeOverlay();
  current = scr;
  screenEl.replaceChildren();
  document.body.classList.toggle('larp', !!scr.larp);
  scr.mount(screenEl);
  replay(screenEl, 'enter');
  setTop(scr.title || []);
  paintHints();
  focusFirst(screenEl);
}
function setTop(crumbs) {
  top.replaceChildren(h('span.brand', {}, 'Larproom'), ...crumbs.map((c) => h('span.crumb', {}, '/ ' + c)), h('span.sp'),
    hudEl, h('span.tag', {}, INFO.portable ? 'Portable' : 'Data in your user folder'));
  paintHud();
}
// ---------- the player card: XP, level and title
let hudEl = h('button.hud', { title: 'Your level. Everything you do earns XP.', onclick: () => openOverlay(PlayerSheet()) });
let XP, COMBO;
function paintHud(bump) {
  if (!XP) return;
  const { lv, into, of } = XP.state();
  hudEl.replaceChildren(h('b', {}, `LV ${lv}`), h('span.xbar', {}, h('i', { style: { width: `${Math.round(into / of * 100)}%` } })), h('em', {}, fx.titleFor(lv)));
  if (bump) fx.wiggle(hudEl, 'wiggle');
}
const ACH_ALL = { firstImport: 'First Roll!', firstDevelop: 'Lights Out!', firstPick: 'Star Picker', firstExport: 'Out in the World', combo10: 'Slider Storm', keeper10: 'Ruthless Editor', filmFlip: 'Film Flipper' };
function PlayerSheet() {
  return { mount(el) {
    const { lv, into, of } = XP.state(), have = (SETTINGS.xp && SETTINGS.xp.ach) || {};
    el.append(h('div.sheet', {}, h('h2', {}, `Level ${lv}: ${fx.titleFor(lv)}`),
      h('p.sub', {}, `${into} / ${of} XP to the next level. Importing, editing, picking, developing and exporting all earn XP.`),
      h('div.list', {}, ...Object.entries(ACH_ALL).map(([k, name]) => h('div.item.ach' + (have[k] ? '.got' : ''), {}, h('span', {}, (have[k] ? '\u2605 ' : '\u2606 ') + name))))));
  } };
}
const xpAt = (n, el, label) => { if (!XP) return; const r = el && el.getBoundingClientRect(); XP.award(n, label, r ? r.left + r.width / 2 : innerWidth / 2, r ? r.top : innerHeight / 2); };
function openOverlay(ov) {
  const el = h('div.ov');
  el.addEventListener('pointerdown', (e) => { if (e.target === el && !ov.modal) { closeOverlay(); } });
  ov.el = el;
  ov.mount(el);
  overlaysEl.append(el);
  stack.push(ov);
  paintHints();
  if (!ov.noFocus) focusFirst(el);
  return ov;
}
function closeOverlay() {
  const ov = stack.pop();
  if (!ov) return;
  if (REDUCED) ov.el.remove();
  else { ov.el.classList.add('out'); setTimeout(() => ov.el.remove(), 150); }
  if (ov.closed) ov.closed();
  paintHints();
}
const activeRoot = () => (stack.length ? stack[stack.length - 1].el : screenEl);

// spatial navigation over [data-nav] elements
function focusFirst(root) {
  const el = root.querySelector('[data-nav].want') || root.querySelector('[data-nav]');
  setFocus(el);
}
function setFocus(el, quiet) {
  const root = activeRoot();
  root.querySelectorAll('[data-nav].focus').forEach((e) => { if (e !== el) e.classList.remove('focus'); });
  if (el) { el.classList.add('focus'); if (!quiet) el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' }); }
}
addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  const el = e.target.closest && e.target.closest('[data-nav]');
  if (el && activeRoot().contains(el) && !el.classList.contains('focus')) setFocus(el, true);
});
function navMove(dir) {
  const root = activeRoot();
  const all = [...root.querySelectorAll('[data-nav]')].filter((e) => e.offsetParent !== null);
  const cur = root.querySelector('[data-nav].focus');
  if (!cur) { setFocus(all[0]); return; }
  const a = cur.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best = null, bd = Infinity;
  for (const e of all) {
    if (e === cur) continue;
    const b = e.getBoundingClientRect();
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    const dx = bx - ax, dy = by - ay;
    // how far apart side to side: nothing if they overlap, so a wide button right below is the one you get
    const gapX = Math.max(0, b.left - a.right, a.left - b.right), gapY = Math.max(0, b.top - a.bottom, a.top - b.bottom);
    let main, side;
    if (dir === 'left') { main = a.left - b.right; side = gapY * 3 + Math.abs(b.top - a.top) * 0.1; if (b.right > a.left + 2) continue; }
    else if (dir === 'right') { main = b.left - a.right; side = gapY * 3 + Math.abs(b.top - a.top) * 0.1; if (b.left < a.right - 2) continue; }
    else if (dir === 'up') { main = a.top - b.bottom; side = gapX * 3 + Math.abs(b.left - a.left) * 0.1; if (b.bottom > a.top + 2) continue; }
    else { main = b.top - a.bottom; side = gapX * 3 + Math.abs(b.left - a.left) * 0.1; if (b.top < a.bottom - 2) continue; }
    const d = Math.max(0, main) + side;
    if (d < bd) { bd = d; best = e; }
  }
  if (best) setFocus(best);
}
function navPress() { const f = activeRoot().querySelector('[data-nav].focus'); if (f) { pressFx(f); input.rumble(0.25, 0, 35); f.click(); } }

// one place every input arrives
input.onAction((a, v) => route(a, v));
function route(a, v) {
  if (a === 'del') {           // Delete deletes where something can be deleted, and is Back everywhere else
    const ov = stack[stack.length - 1];
    const took = ov ? ov.actions && ov.actions('del') !== false : current && current.actions && current.actions('del') !== false;
    if (took) return;
    a = 'b';
  }
  if (a !== 'adjust' && a !== 'pan' && !(a === 'wheel' && v && v.phase === 'aim')) flashHint(a);
  const ov = stack[stack.length - 1];
  if (ov) {
    if (ov.actions && ov.actions(a, v) !== false) return;
    if (['up', 'down', 'left', 'right'].includes(a)) return navMove(a);
    if (a === 'a') return navPress();
    if (a === 'b') return closeOverlay();
    return;
  }
  if (current && current.actions && current.actions(a, v) !== false) return;
  if (['up', 'down', 'left', 'right'].includes(a)) return navMove(a);
  if (a === 'a') return navPress();
  if (a === 'b' && current.back) return current.back();
}
input.onKind((k) => { document.body.classList.toggle('touch', k === 'touch'); paintHints(); });

// hints along the bottom; tap one to do it
function paintHints() {
  const ov = stack[stack.length - 1];
  const list = (ov && ov.hints ? ov.hints() : ov ? [['a', 'Choose'], ['b', 'Back']] : current && current.hints ? current.hints() : []);
  hintsEl.replaceChildren(...list.map((x) => {
    if (x === '|') return h('span.sp');
    const [b, label, act] = x;
    const face = input.isFace(b);
    const btn = h('button.hint', {}, h(`span.key${face ? '.face.f' + b : ''}`, {}, input.glyph(b)), label);
    btn.dataset.b = b; btn.dataset.act = act || b;
    if (b === 'x') {
      btn.addEventListener('pointerdown', () => input.onAction && fireAct('peek', true));
      btn.addEventListener('pointerup', () => fireAct('peek', false));
      btn.addEventListener('pointerleave', () => fireAct('peek', false));
    } else if (act !== null) {
      btn.addEventListener('click', () => fireAct(act || b, b === 'y' ? { phase: 'open', sticky: true } : undefined));
    }
    return btn;
  }));
}
let dispatch;
function fireAct(a, v) { dispatch(a, v); }

// ---------- HOME: start a roll, or open one you have
const coverCache = new Map();
async function cover(dir, roll) {
  const key = `${dir}|${roll.saved || roll.developedAt || ''}`;
  if (coverCache.has(key)) return coverCache.get(key);
  const tries = roll.mode === 'larp' ? (roll.developed ? [`${dir}${SEP}.scans${SEP}0001.jpg`] : []) : [`${dir}${SEP}.cover.jpg`];
  let url = null;
  for (const p of tries) { try { url = URL.createObjectURL(new Blob([await api.readFile(p)], { type: 'image/jpeg' })); break; } catch {} }
  coverCache.set(key, url);
  return url;
}
async function scanUrls(dir, n) {
  const out = [];
  for (let i = 1; i <= n; i++) { try { out.push(URL.createObjectURL(new Blob([await api.readFile(`${dir}${SEP}.scans${SEP}${String(i).padStart(4, '0')}.jpg`)], { type: 'image/jpeg' }))); } catch { break; } }
  return out;
}
// ---------- HOME: two doors
function Home() {
  return {
    title: [],
    mount(root) {
      const door = (cls, kick, title, blurb, fn) => h(`button.hdoor.${cls}`, { nav: true, onclick: fn }, h('div.kick', {}, kick), h('h2', {}, title), h('p', {}, blurb), h('div.dstat', {}, ' '));
      const dLib = door('edit', 'Edit', 'Library', 'Albums of your photos. Import into a new album or one you already have, then edit every photo in any film.', () => go(Library()));
      const dDark = door('dark', 'Develop blind', 'Darkroom', 'Load a roll, pick a film, develop it on one strip, then keep or cut and print a contact sheet.', () => go(DarkroomHome()));
      dLib.classList.add('want');
      root.append(h('div.home2.doors', {}, h('div.hdoors', {}, dLib, dDark),
        h('div.row3', {},
          h('button.btn.small', { nav: true, onclick: () => openOverlay(SettingsSheet()) }, 'Settings'),
          h('button.btn.small', { nav: true, onclick: () => openOverlay(UpdateSheet()) }, 'Updates'),
          h('button.btn.small', { nav: true, onclick: () => openOverlay(CreditsSheet()) }, 'Credits'))));
      if (SETTINGS.updateWaiting) setTimeout(() => markUpdate(SETTINGS.updateWaiting), 0);
      api.rolls().then((r) => {
        const al = r.filter((x) => x.roll.mode !== 'larp'), rl = r.filter((x) => x.roll.mode === 'larp');
        const photos = al.reduce((n, x) => n + (x.roll.frames || []).length, 0);
        dLib.querySelector('.dstat').textContent = al.length ? `${al.length} album${al.length === 1 ? '' : 's'} · ${photos} photo${photos === 1 ? '' : 's'}` : 'No albums yet';
        dDark.querySelector('.dstat').textContent = rl.length ? `${rl.length} roll${rl.length === 1 ? '' : 's'}` : 'No rolls yet';
      });
    },
    hints: () => [['dpad', 'Move', null], ['a', 'Open'], '|', ['menu', 'Menu', 'menu']],
    actions(a) {
      if (a === 'menu') { openOverlay(Menu('Larproom', [['Import photos into the Library', () => go(Importer({ side: 'album' }))], ['Start a darkroom roll', () => go(Importer({ side: 'larp' }))], ['Open the Rolls folder', () => api.open(INFO.rolls)], ['Quit', () => api.quit()]])); return; }
      return false;
    },
  };
}
function DarkroomHome() {
  let rolls = [];
  return {
    title: ['Darkroom'],
    mount(root) {
      const recent = h('div.recent', {}, h('div.empty', {}, 'Loading rolls…'));
      const start = h('button.newroll', { nav: true, class: 'newroll want', onclick: () => go(Importer({ side: 'larp' })) },
        h('span.plus', {}, '+'), h('span.tx', {}, h('b', {}, 'Start a new roll'), h('span', {}, 'Bring in photos from a card, a folder or a few files')));
      root.append(h('div.home2', {}, start, h('h3', {}, 'Your rolls'), recent));
      api.rolls().then((r0) => {
        const r = r0.filter((x) => x.roll.mode === 'larp');
        rolls = r;
        const items = (dir, roll) => [['Open', () => openRoll(dir, roll)], ['Show in folder', () => api.open(dir)], [`Delete ${roll.name}…`, () => deleteRoll(dir, roll, () => go(DarkroomHome())), true]];
        const thumbOf = (dir, roll) => {
          const t = h('span.rthumb');
          const st = byKey(roll.stock) || STOCKS[0];
          if (!roll.developed) t.append(canister3d.available() ? canister3d.spriteClone(st, -0.5) : canImg(st, 'can-img tiny'));
          else { t.classList.add('sthumb'); scanUrls(dir, 3).then((u) => t.append(...u.map((src) => h('img', { src, alt: '' })))); }
          return t;
        };
        recent.replaceChildren(...(r.length ? r.slice(0, 40).map(({ dir, roll }, n) => h('div.rollwrap', { style: { animationDelay: `${Math.min(n, 8) * 35}ms` } }, h('button.rollrow', { nav: true, 'data-dir': dir, onclick: () => openRoll(dir, roll), oncontextmenu: (e) => popAt(items(dir, roll), e) },
          thumbOf(dir, roll),
          h('span.n', {}, roll.name), h('span.t.larp', {}, roll.developed ? 'Developed' : 'Not developed'),
          h('span.m', {}, `${(roll.frames || []).length} exposure${(roll.frames || []).length === 1 ? '' : 's'}${roll.stock && byKey(roll.stock) ? ' · ' + byKey(roll.stock).name : ''}`)),
          h('button.more', { title: 'More', 'aria-label': `More for ${roll.name}`, onclick: (e) => popAt(items(dir, roll), e) }, '⋯'))) :
          [h('div.empty', {}, 'No rolls yet. Start one above.')]));
      });
    },
    hints: () => [['dpad', 'Move', null], ['a', 'Open'], ['b', 'Home'], '|', ['menu', 'Menu', 'menu']],
    back: () => go(Home()),
    cmd(id) {
      if (id !== 'delete') return false;
      const dir = screenEl.querySelector('.rollrow.focus')?.dataset.dir, hit = dir && rolls.find((x) => x.dir === dir);
      if (hit) deleteRoll(hit.dir, hit.roll, () => go(DarkroomHome())); else toast('Highlight a roll first.');
    },
    actions(a) {
      if (a === 'del') { const dir = screenEl.querySelector('.rollrow.focus')?.dataset.dir; if (!dir) return false; return this.cmd('delete'); }
      if (a === 'menu') {
        const dir = screenEl.querySelector('.rollrow.focus')?.dataset.dir;
        const hit = dir && rolls.find((x) => x.dir === dir);
        openOverlay(Menu('Darkroom', [
          ['Start a new roll', () => go(Importer({ side: 'larp' }))],
          ...(hit ? [[`Open ${hit.roll.name}`, () => openRoll(hit.dir, hit.roll)], [`Delete ${hit.roll.name}…`, () => deleteRoll(hit.dir, hit.roll, () => go(DarkroomHome()))]] : []),
          ['Open the Rolls folder', () => api.open(INFO.rolls)],
          ['Home', () => go(Home())],
        ]));
        return;
      }
      return false;
    },
  };
}
function openRoll(dir, roll) {
  if (roll.mode === 'larp') go(Darkroom(dir, roll));
  else go(Library(dir));
}

// ---------- LIBRARY: albums on the left, the photos in the one you're in, import into any of them
const thumbCache = new Map();
let thumbBusy = 0; const thumbWait = [];
const THUMB = 360;
const editKey = (dir, f, album) => `${dir}|${f.file}|${JSON.stringify([f.look, f.ev, f.adj, f.curve, f.hsl, f.rot, album && [album.stock, album.push, album.grain, album.halation, album.crop, album.border, album.date, album.wb, album.scan]])}`;
function fitCanvas(src, turn = 0) {
  const k = Math.min(1, THUMB / Math.max(src.width, src.height)), w = Math.round(src.width * k), hh = Math.round(src.height * k);
  const sw = turn % 180 ? hh : w, sh = turn % 180 ? w : hh;
  const c = document.createElement('canvas'); c.width = sw; c.height = sh;
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.translate(sw / 2, sh / 2); g.rotate(turn * Math.PI / 180); g.drawImage(src, -w / 2, -hh / 2, w, hh);
  return c;
}
function queued(job) {
  return new Promise((resolve) => {
    const run = async () => {
      thumbBusy++;
      try { resolve(await job()); } catch { resolve(null); }
      thumbBusy--; const next = thumbWait.shift(); if (next) next();
    };
    if (thumbBusy < 2) run(); else thumbWait.push(run);
  });
}
// the quick embedded-preview version, shown first
function thumbRaw(dir, f) {
  const key = `raw|${dir}|${f.file}|${f.rot || 0}`;
  if (!thumbCache.has(key)) thumbCache.set(key, queued(async () => {
    const { url, meta } = await lab.thumbnail(framePath(dir, f));
    if (!url) return null;
    const img = new Image(); img.src = url; await img.decode();
    return fitCanvas(img, (({ 3: 180, 5: -90, 6: 90 }[meta.flip] || 0) + (f.rot || 0) + 360) % 360);
  }));
  return thumbCache.get(key);
}
// the photo as the editor shows it: this film, these edits
function thumbFor(dir, f, album) {
  if (!album) return thumbRaw(dir, f);
  const key = editKey(dir, f, album);
  if (!thumbCache.has(key)) {
    if (thumbCache.size > 400) thumbCache.delete([...thumbCache.keys()].find((k) => !k.startsWith('raw|')));
    thumbCache.set(key, queued(async () => {
      const L = Object.assign({}, album, f.look || {}), st = byKey(L.stock) || byKey(SETTINGS.lastStock) || STOCKS[0];
      const r = await lab.developPreview(framePath(dir, f), L, f, st);
      const when = r.meta.timestamp && +r.meta.timestamp > 0 ? r.meta.timestamp : f.time;
      return fitCanvas(render.finish(lab.toCanvas(r), f, 0, L, st, when));
    }).then((c) => c || thumbRaw(dir, f)));
  }
  return thumbCache.get(key);
}
function Library(selDir) {
  let albums = [], cur = null, curDir = selDir, sideEl, mainEl, lastIdx = {};
  const isAlbum = (x) => x.roll.mode !== 'larp';
  async function load() {
    const all = (await api.rolls()).filter(isAlbum);
    albums = all.sort((a, b) => String(a.roll.name).localeCompare(String(b.roll.name), undefined, { numeric: true }));
    cur = albums.find((a) => a.dir === curDir) || albums[0] || null;
    curDir = cur ? cur.dir : null;
    paintSide(); paintMain();
  }
  const importHere = () => go(Importer({ side: 'album', into: cur }));
  function albumMenu(a, e) {
    popAt([
      ['Open', () => { curDir = a.dir; cur = a; paintSide(); paintMain(); }],
      ['Rename…', () => renameAlbum(a)],
      ['Import photos into it…', () => go(Importer({ side: 'album', into: a }))],
      ['Show in folder', () => api.open(a.dir)],
      [`Delete ${a.roll.name}…`, () => deleteRoll(a.dir, a.roll, () => { if (curDir === a.dir) curDir = null; load(); }), true],
    ], e);
  }
  function renameAlbum(a) {
    openOverlay(NameSheet('Rename album', 'The folder on disk keeps its name; this is what you see in Larproom.', a.roll.name, async (name) => { a.roll.name = name; await api.saveRoll(a.dir, a.roll); load(); }));
  }
  function newAlbum() {
    openOverlay(NameSheet('New album', 'An empty album. Import photos into it, or drop them in from a card.', 'Untitled album', async (name) => {
      const { dir } = await api.newRoll({ mode: 'album', name, stock: SETTINGS.lastStock || STOCKS[0].key, push: 0, date: false, wb: 'shot', border: 'none', crop: 'orig', halation: 1, scan: 'neutral', frames: [] }, [], true);
      curDir = dir; load();
    }));
  }
  function paintSide() {
    sideEl.replaceChildren(
      h('div.lhead', {}, h('h3', {}, 'Albums'), h('button.btn.small', { nav: true, onclick: newAlbum }, '+ New')),
      h('div.alist', {}, ...(albums.length ? albums.map((a) => h(`button.alb${a.dir === curDir ? '.on' : ''}`, { nav: true, 'data-dir': a.dir, onclick: () => { curDir = a.dir; cur = a; paintSide(); paintMain(); }, oncontextmenu: (e) => albumMenu(a, e) },
        h('span.an', {}, a.roll.name), h('span.ac', {}, String((a.roll.frames || []).length)))) : [h('div.empty', {}, 'No albums yet.')])),
      h('button.btn.go.import', { nav: true, onclick: importHere }, 'Import photos'));
  }
  function paintMain() {
    if (!cur) {
      mainEl.replaceChildren(h('div.lempty', {}, h('h2', {}, 'Your Library is empty'), h('p', {}, 'Bring in photos from a camera card or a folder. They get copied into an album here, and you can edit each one in any film.'),
        h('button.btn.go', { nav: true, class: 'btn go want', onclick: importHere }, 'Import photos')));
      return;
    }
    const frames = cur.roll.frames || [];
    const grid = h('div.pgrid');
    const open = (i) => { lastIdx[cur.dir] = i; go(GrainLab(cur.dir, cur.roll, i)); };
    frames.forEach((f, i) => {
      const img = h('span.pimg');
      thumbRaw(cur.dir, f).then((c) => { if (c && !img.firstChild) img.replaceChildren(c); });
      thumbFor(cur.dir, f, cur.roll).then((c) => { if (c) img.replaceChildren(c); });
      const edited = f.look || f.adj || f.curve || f.hsl || f.ev;
      const L = Object.assign({}, cur.roll, f.look || {}), s = byKey(L.stock);
      grid.append(h(`button.pcell${f.mark === 'fav' ? '.pick' : f.mark === 'skip' ? '.rej' : ''}`, { nav: true, 'data-i': i, style: { '--i': Math.min(i, 24) },
        onclick: () => open(i),
        oncontextmenu: (e) => popAt([['Open in the editor', () => open(i)], [f.mark === 'fav' ? 'Remove the pick' : 'Pick', () => { f.mark = f.mark === 'fav' ? null : 'fav'; api.saveRoll(cur.dir, cur.roll); paintMain(); }], [f.mark === 'skip' ? 'Remove the reject' : 'Reject', () => { f.mark = f.mark === 'skip' ? null : 'skip'; api.saveRoll(cur.dir, cur.roll); paintMain(); }], ['Remove from the album…', () => removePhoto(i), true]], e) },
        img, h('span.pn', {}, f.name.replace(/\.[^.]+$/, '')),
        h('span.pb', {}, f.mark === 'fav' ? '★' : f.mark === 'skip' ? '✕' : '', edited && s ? h('em', {}, s.short) : null)));
    });
    mainEl.replaceChildren(
      h('div.mhead', {}, h('div', {}, h('h2', {}, cur.roll.name), h('span.mc', {}, `${frames.length} photo${frames.length === 1 ? '' : 's'}`)),
        h('div.mbtns', {}, h('button.btn.small', { nav: true, onclick: importHere }, 'Import here'), ...(frames.length ? [h('button.btn.small.primary', { nav: true, onclick: () => open(Math.min(lastIdx[cur.dir] || 0, frames.length - 1)) }, 'Open editor')] : []))),
      frames.length ? grid : h('div.lempty', {}, h('h2', {}, 'This album is empty'), h('p', {}, 'Import photos into it.'), h('button.btn.go', { nav: true, onclick: importHere }, 'Import photos')));
  }
  function removePhoto(i) {
    const f = cur.roll.frames[i];
    openOverlay(Confirm(`Remove ${f.name}?`, 'It leaves the album. The file stays in the album’s folder on disk, so nothing is lost.', 'Remove', async () => { cur.roll.frames.splice(i, 1); await api.saveRoll(cur.dir, cur.roll); paintMain(); }));
  }
  return {
    title: ['Library'],
    mount(root) {
      sideEl = h('div.lside'); mainEl = h('div.lmain');
      root.append(h('div.library', {}, sideEl, mainEl));
      load().then(() => { const w = root.querySelector('.pcell, .btn.want'); if (w) setFocus(w); });
    },
    hints: () => [['dpad', 'Move', null], ['a', 'Open'], ['menu', 'Menu'], ['b', 'Home']],
    back: () => go(Home()),
    actions(a) {
      if (a === 'menu') {
        openOverlay(Menu(cur ? cur.roll.name : 'Library', [
          ['Import photos…', importHere], ['New album…', newAlbum],
          ...(cur ? [['Rename album…', () => renameAlbum(cur)], ['Show album in folder', () => api.open(cur.dir)], [`Delete ${cur.roll.name}…`, () => deleteRoll(cur.dir, cur.roll, () => { curDir = null; load(); })]] : []),
          ['Settings', () => openOverlay(SettingsSheet())], ['Home', () => go(Home())],
        ]));
        return;
      }
      return false;
    },
  };
}
// where do these photos go: an album already there, or a new one
function askAlbum(pre) {
  return new Promise(async (resolve) => {
    const all = (await api.rolls()).filter((x) => x.roll.mode !== 'larp').sort((a, b) => String(a.roll.name).localeCompare(String(b.roll.name), undefined, { numeric: true }));
    if (pre) { resolve({ dir: pre.dir, roll: pre.roll }); return; }
    const choose = (k) => {
      if (k === '__new') { setTimeout(() => openOverlay(NameSheet('New album', 'The photos will be copied into it.', `Album ${all.length + 1}`, (name) => resolve({ name }))), 30); return; }
      const a = all.find((x) => x.dir === k); resolve(a ? { dir: a.dir, roll: a.roll } : null);
    };
    openOverlay(Picker('Import into…', [['__new', 'A new album…', 'Name it and start fresh'], ...all.map((a) => [a.dir, a.roll.name, `${(a.roll.frames || []).length} photos`])], '__new', choose, null));
  });
}

// ---------- IMPORT: from a card by the day, or a folder or some photos; then pick a side
function Importer(opts = {}) {
  const side = opts.side === 'album' ? 'album' : 'larp', into = opts.into || null;
  let cards = null, picked = new Set();
  const days = [];      // { key, label, files, fresh }
  let body;
  function group() {
    days.length = 0;
    for (const c of cards) {
      const by = new Map();
      for (const f of c.files) {
        const d = new Date(f.mtime); const k = `${c.root}|${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
        if (!by.has(k)) by.set(k, { key: k, card: c.name, label: dayText(f.mtime), files: [], fresh: 0 });
        const g = by.get(k); g.files.push(f); if (!f.imported) g.fresh++;
      }
      days.push(...[...by.values()].reverse());
    }
    picked = new Set(days.filter((d) => d.fresh).map((d) => d.key));
  }
  function paint() {
    body.replaceChildren();
    if (!cards) { body.append(h('div.card', {}, 'Looking for a memory card…')); return; }
    if (!cards.length) body.append(h('div.card', {}, h('div.ttl', {}, 'No card found'), h('div', { style: { color: 'var(--dim)' } }, 'Put a card in (it needs a DCIM folder), then look again. Or bring in a folder from this computer.')));
    for (const c of cards) {
      const ds = days.filter((d) => d.key.startsWith(c.root + '|'));
      body.append(h('div.card', {}, h('div.ttl', {}, c.name, h('span', {}, `${c.files.length} RAW files`)),
        ...ds.map((d) => h(`button.day${picked.has(d.key) ? '.on' : ''}${d.fresh || picked.has(d.key) ? '' : '.none'}`, { nav: true, onclick: () => { picked.has(d.key) ? picked.delete(d.key) : picked.add(d.key); paintKeep(); } },
          h('span', {}, d.label), h('span.c', {}, dayNote(d)),
          h('span.box', {}, picked.has(d.key) ? '✓' : '')))));
    }
    const n = chosen().length;
    body.append(h('div.row3', { style: { gridTemplateColumns: '2fr 1fr 1fr', padding: 0 } },
      h('button.btn.primary', { nav: true, class: 'btn primary want', disabled: !n, onclick: () => n && importCard() }, n ? `Bring in ${n} photos` : 'Pick a day'),
      h('button.btn', { nav: true, onclick: importFolder }, 'Folder or photos'),
      h('button.btn', { nav: true, onclick: scan }, 'Look again')));
  }
  // a day with new photos brings in just the new ones; a day that's all in already brings them all in again
  const take = (d) => (d.fresh ? d.files.filter((f) => !f.imported) : d.files);
  const chosen = () => days.filter((d) => picked.has(d.key)).flatMap(take).sort((a, b) => a.mtime - b.mtime || a.name.localeCompare(b.name));
  function dayNote(d) {
    const rolls = [...new Set(d.files.filter((f) => f.importedIn).map((f) => f.importedIn))];
    const where = rolls.length ? ` in ${rolls.slice(0, 2).join(', ')}${rolls.length > 2 ? '\u2026' : ''}` : '';
    if (!d.fresh) return picked.has(d.key) ? `all ${d.files.length} again (already${where})` : `${d.files.length} already${where}`;
    return `${d.fresh} new${d.files.length > d.fresh ? ` \u00B7 ${d.files.length - d.fresh} already${where}` : ''}`;
  }
  function paintKeep() { const i = [...body.querySelectorAll('[data-nav]')].indexOf(body.querySelector('.focus')); paint(); const all = body.querySelectorAll('[data-nav]'); setFocus(all[Math.max(0, i)]); }
  async function scan() { cards = null; paint(); cards = await api.cards(); group(); paint(); focusFirst(body); }
  function meta() {
    return { mode: 'new', stock: SETTINGS.lastStock || STOCKS[0].key, push: 0, date: false, wb: 'shot', border: 'none', crop: 'orig', halation: 1, scan: 'neutral' };
  }
  async function make(files, copy) {
    if (side === 'album') {
      const target = await askAlbum(into);
      if (!target) return;
      const prog = openOverlay(Progress('Copying into the album', `${files.length} files`));
      const off = api.onProgress((p) => prog.set(p.done / p.of, `${p.done} of ${p.of}`));
      try {
        const res = target.dir ? await api.addPhotos(target.dir, files)
          : await api.newRoll({ mode: 'album', name: target.name, stock: SETTINGS.lastStock || STOCKS[0].key, push: 0, date: false, wb: 'shot', border: 'none', crop: 'orig', halation: 1, scan: 'neutral' }, files, true);
        off(); closeOverlay();
        const n = res.added ?? files.length;
        toast(`${n} photo${n === 1 ? '' : 's'} in ${res.roll.name}.`, 2600);
        fx.confetti(90); fx.banner(`+${n} PHOTO${n === 1 ? '' : 'S'}!`, `into ${res.roll.name}`, '#ffd166'); sfx('tada'); XP.award(5 + n * 2, 'IMPORT', innerWidth / 2, innerHeight * 0.6); XP.unlock('firstImport');
        go(Library(res.dir));
      } catch (e) { off(); closeOverlay(); toast('Import failed: ' + e.message, 5000); }
      return;
    }
    const prog = openOverlay(Progress(copy ? 'Copying from the card' : 'Making the roll', `${files.length} files`));
    const off = api.onProgress((p) => prog.set(p.done / p.of, `${p.done} of ${p.of}`));
    try {
      const { dir, roll } = await api.newRoll({ ...meta(), mode: 'larp', stock: SETTINGS.larpStock || SETTINGS.lastStock || STOCKS[0].key }, files, copy);
      off(); closeOverlay();
      go(Darkroom(dir, roll));
    } catch (e) { off(); closeOverlay(); toast('Import failed: ' + e.message, 5000); }
  }
  function importCard() {
    make(chosen(), true);
  }
  async function importFolder() {
    const r = await api.pickFolder();
    if (!r) return;
    if (!r.files.length) { toast('No RAW photos in that pick.'); return; }
    make(r.files, side === 'album');
  }
  return {
    title: side === 'album' ? ['Library', 'Import'] : ['Darkroom', 'New roll'],
    mount(root) {
      body = h('div');
      root.append(h('div.pageform', {}, h('h1', {}, 'Bring in photos'),
        h('p.sub', {}, 'Photos on your card, by the day they were taken. Days with new photos are picked for you. A day that\u2019s already in a roll can still be picked to bring it in again. Photos from a card are copied into the roll; photos from a folder stay where they are.'),
        body));
      scan();
    },
    hints: () => [['dpad', 'Move', null], ['a', 'Choose'], ['b', 'Back'], '|', ['view', 'Folder or photos', 'view']],
    actions(a) { if (a === 'view') { importFolder(); return; } return false; },
    back: () => (side === 'album' ? go(Library(into && into.dir)) : go(DarkroomHome())),
  };
}
function Progress(title, sub) {
  let bar, txt;
  return {
    modal: true,
    mount(el) { bar = h('i'); txt = h('p.sub', {}, sub || ''); el.append(h('div.sheet', {}, h('h2', {}, title), h('div.bar', {}, bar), txt)); },
    set(f, t) { bar.style.width = `${Math.round(f * 100)}%`; if (t) txt.textContent = t; },
    hints: () => [],
    actions: () => true,
  };
}

// ---------- darkroom rituals: small animated scenes with changing titles (the Shoot blind side only; the editor stays plain)
function cycle(el, lines, every = 1500) {
  let i = 0; el.textContent = lines[0];
  const t = setInterval(() => { i = (i + 1) % lines.length; el.textContent = lines[i]; replay(el, 'titleIn'); }, every);
  return () => clearInterval(t);
}
const RITUAL_LINES = {
  wind: ['Winding on…', 'Exposing frame by frame…', 'Checking the light meter…', 'Advancing the film…'],
  print: ['Warming up the enlarger…', 'Dodging and burning…', 'Into the stop bath…', 'Hanging prints to dry…'],
};
function RollProgress(kind, sub, stock) {
  const CELLS = 14;
  let txt, ttl, stop, cells, stage, lcd, phase = -1, lever, reveal, last = -1;
  // loading the roll in is shown as the film going into the camera, and it only moves as fast as the real import does
  const PHASES = [[0, 'Opening the back'], [0.04, 'Dropping in the canister'], [0.15, 'Threading the leader'], [0.35, 'Winding on'], [0.97, 'Closing the back']];
  return {
    modal: true,
    mount(el) {
      ttl = h('h2.rtitle'); txt = h('p.sub', {}, sub || '');
      if (kind === 'wind') {
        lcd = h('b', {}, '0');
        stage = h('div.ld.cam', {}, h('div.ld-svg'), h('div.ld-can', {}, canImg(stock, 'can-img')), h('div.ld-door', {}, h('span', {}, 'LARPROOM')), h('div.ld-lcd', {}, lcd));
        stage.firstChild.innerHTML = cameraSVG(); lever = stage.querySelector('.cm-lever'); reveal = stage.querySelector('.cm-reveal'); last = -1;
        ttl.textContent = PHASES[0][1];
        el.append(h('div.sheet.ritual', {}, ttl, stage, txt));
        return;
      }
      stage = h('div.ld.pr', {}); stage.innerHTML = printSVG(CELLS); cells = [...stage.querySelectorAll('.pc')];
      el.append(h('div.sheet.ritual', {}, ttl, stage, txt));
      stop = cycle(ttl, RITUAL_LINES[kind]);
    },
    set(f, t) {
      if (t) txt.textContent = t;
      if (kind === 'wind') {
        stage.style.setProperty('--p', f);
        reveal.setAttribute('width', String(Math.round(Math.min(1, f / 0.35) * 290)));
        stage.classList.toggle('shut', f >= 0.97);
        const n = parseInt(t, 10); if (n >= 0) { lcd.textContent = String(n); if (n !== last) { last = n; replay(lever, 'flick'); } }
        let at = 0; PHASES.forEach(([p], i) => { if (f >= p) at = i; });
        if (at !== phase) { phase = at; ttl.textContent = PHASES[at][1]; replay(ttl, 'titleIn'); sfx('click'); }
        return;
      }
      const n = Math.floor(f * CELLS);
      stage.style.setProperty('--q', f >= 1 ? 1 : (f * CELLS) % 1);
      cells.forEach((c, i) => c.classList.toggle('lit', i < n));
    },
    closed() { if (stop) stop(); },
    hints: () => [],
    actions: () => true,
  };
}

// ---------- GRAIN LAB
function GrainLab(dir, album, startAt = 0) {
  const frames = album.frames || (album.frames = []);
  // every photo carries its own film and look; the album's settings are only the starting point.
  // `roll` reads the current photo's look, falling back to the album, and writes to the photo.
  let idx = clamp(startAt, 0, Math.max(0, frames.length - 1));
  const lk = () => (frames[idx].look ||= {});
  const lf = (f) => Object.assign({}, album, f.look || {});
  const roll = new Proxy({}, {
    get: (_, k) => { const f = frames[idx]; return f && f.look && k in f.look ? f.look[k] : album[k]; },
    set: (_, k, v) => { if (frames[idx]) lk()[k] = v; return true; },
    has: (_, k) => k in album,
  });
  let zoom = 1, pan = { x: 0, y: 0 }, peek = false, compare = false, split = 0.5, setting = 0;
  let canvas, ghost, badge, busy, strip, panel, histEl, tbBtns = {};
  let shown = null, original = null, rendering = false, again = false, saveT, fade = false, onKey, clip = null;
  const thumbs = new Map();
  const stock = () => byKey(roll.stock) || byKey(SETTINGS.lastStock) || STOCKS[0];
  const stockIdx = () => Math.max(0, STOCKS.findIndex((s) => s.key === stock().key));
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => api.saveRoll(dir, album), 400); };
  const F = () => frames[idx];
  const sv = (tag, attrs = {}) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };

  // ---- the sliders. Each one reads and writes the photo (or the roll) it belongs to.
  const adjGet = (k) => F()?.adj?.[k] || 0;
  const adjSet = (k, v) => { const f = F(); v = Math.round(v); if (v) (f.adj ||= {})[k] = v; else if (f.adj) { delete f.adj[k]; if (!Object.keys(f.adj).length) delete f.adj; } };
  const sgn = (v) => (v > 0 ? `+${v}` : `${v}`);
  const SL = (name, o) => ({ name, min: -100, max: 100, def: 0, stp: 1, speed: 60, fmt: sgn, ...o });
  const A = (name, key, o) => SL(name, { get: () => adjGet(key), set: (v) => adjSet(key, v), ...o });
  const BANDS = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'];
  const BCOL = ['#e5483b', '#ee8a2b', '#e8cf2e', '#4fb552', '#35b9b4', '#3a78e0', '#8b5cd6', '#d84fa6'];
  let band = 0;
  const hslGet = (k) => F()?.hsl?.[band]?.[k] || 0;
  const hslSet = (k, v) => { const f = F(); v = Math.round(v); const h = (f.hsl ||= {}); const b = (h[band] ||= {}); if (v) b[k] = v; else delete b[k]; if (!Object.keys(b).length) delete h[band]; if (!Object.keys(h).length) delete f.hsl; };
  const SECTIONS = [
    { id: 'film', title: 'Film', sliders: [
      SL('Push / Pull', { film: true, get: () => roll.push || 0, set: (v) => { roll.push = clamp(Math.round(v), -2, 3); }, min: -2, max: 3, speed: 3, fmt: fmtPush }),
      SL('Grain', { min: 0, max: 2, def: 1, stp: 0.05, speed: 1.4, get: () => roll.grain ?? 1, set: (v) => { roll.grain = Math.round(clamp(v, 0, 2) * 100) / 100; }, fmt: (v) => (v === 1 ? 'As the stock' : `${Math.round(v * 100)}%`) }),
      SL('Halation', { min: 0, max: 2, def: 1, stp: 0.05, speed: 1.4, get: () => roll.halation ?? 1, set: (v) => { roll.halation = Math.round(clamp(v, 0, 2) * 100) / 100; }, fmt: (v) => (v === 1 ? 'As the stock' : `${Math.round(v * 100)}%`) })] },
    { id: 'light', title: 'Light', sliders: [
      SL('Exposure', { min: -3, max: 3, stp: 0.05, speed: 2.2, get: () => F()?.ev || 0, set: (v) => { F().ev = Math.round(clamp(v, -3, 3) * 100) / 100; }, fmt: fmtEV }),
      A('Contrast', 'contrast'), A('Highlights', 'highlights'), A('Shadows', 'shadows'), A('Whites', 'whites'), A('Blacks', 'blacks')] },
    { id: 'curve', title: 'Tone curve', custom: 'curve' },
    { id: 'colour', title: 'Colour', sliders: [A('Temperature', 'temp'), A('Tint', 'tint'), A('Vibrance', 'vib'), A('Saturation', 'sat')] },
    { id: 'mixer', title: 'Colour mixer', custom: 'mixer', sliders: [
      SL('Hue', { get: () => hslGet('h'), set: (v) => hslSet('h', v) }), SL('Saturation', { get: () => hslGet('s'), set: (v) => hslSet('s', v) }), SL('Brightness', { get: () => hslGet('l'), set: (v) => hslSet('l', v) })] },
    { id: 'effects', title: 'Effects', sliders: [A('Vignette', 'vig'), A('Fade', 'fade', { min: 0, max: 100, fmt: (v) => `${v}` })] },
    { id: 'detail', title: 'Detail', sliders: [A('Sharpening', 'sharp', { min: 0, max: 100, fmt: (v) => `${v}` })] },
    { id: 'geo', title: 'Geometry', custom: 'geo', sliders: [A('Straighten', 'angle', { min: -150, max: 150, speed: 90, fmt: (v) => `${(v / 10).toFixed(1)}°` })] },
    { id: 'presets', title: 'Presets', custom: 'presets' },
  ];
  const ALLS = SECTIONS.flatMap((s) => (s.sliders || []).map((d) => Object.assign(d, { sect: s.id })));
  const open = () => (SETTINGS.editOpen ||= { film: true, light: true, colour: true });
  const syncers = [];

  // ---- undo and redo: a snapshot of what can change, taken before each change
  const FKEYS = ['ev', 'adj', 'curve', 'hsl', 'rot', 'mark', 'look'], RKEYS = [];
  const snap = () => JSON.stringify({ i: idx, f: Object.fromEntries(FKEYS.map((k) => [k, F()?.[k]])), r: Object.fromEntries(RKEYS.map((k) => [k, roll[k]])) });
  const undo = [], redo = [];
  function gesture() { const s = snap(); if (undo[undo.length - 1] !== s) { undo.push(s); if (undo.length > 120) undo.shift(); } redo.length = 0; paintTb(); }
  function restore(s) {
    const o = JSON.parse(s), f = frames[o.i];
    FKEYS.forEach((k) => { if (o.f[k] === undefined) delete f[k]; else f[k] = o.f[k]; });
    RKEYS.forEach((k) => { if (o.r[k] === undefined) delete roll[k]; else roll[k] = o.r[k]; });
    idx = o.i; zoom = 1; pan = { x: 0, y: 0 }; original = null;
    markCur(); refreshThumb(); refreshAll(); save(); draw();
  }
  let lastU = 0;
  const once = () => { const t = performance.now(), ok = t - lastU > 120; lastU = t; return ok; };
  function doUndo() { if (!once() || !undo.length) return; redo.push(snap()); restore(undo.pop()); paintTb(); }
  function doRedo() { if (!once() || !redo.length) return; undo.push(snap()); restore(redo.pop()); paintTb(); }

  // ---- drawing the photo
  async function draw() {
    if (!frames.length) return;
    if (rendering) { again = true; return; }
    rendering = true; busy.classList.add('on');
    const i = idx, f = frames[i];
    try {
      const file = framePath(dir, f);
      if (peek || compare) {
        if (!original || original.i !== i || original.wb !== roll.wb) {
          const r = await lab.developPreview(file, roll, f, stock(), { original: true });
          original = { i, wb: roll.wb, canvas: lab.toCanvas(r), meta: r.meta };
        }
      }
      if (peek) paint(render.shape(original.canvas, f.rot || 0, 'orig'));
      else {
        const r = await lab.developPreview(file, roll, f, stock());
        const when = r.meta.timestamp && +r.meta.timestamp > 0 ? r.meta.timestamp : f.time;
        shown = render.finish(lab.toCanvas(r), f, i, roll, stock(), when);
        if (fade && !REDUCED && canvas.width) crossfade();
        fade = false;
        paint(shown); paintHist(shown);
      }
      badge.textContent = peek ? 'Original' : `${i + 1} / ${frames.length} · ${f.name}`;
      badge.classList.toggle('on', peek);
    } catch (e) {
      console.error(e);
      badge.textContent = e.message;
    }
    rendering = false; busy.classList.remove('on');
    if (again) { again = false; draw(); }
  }
  function crossfade() {
    ghost.width = canvas.width; ghost.height = canvas.height;
    ghost.getContext('2d').drawImage(canvas, 0, 0);
    ghost.classList.remove('go'); ghost.style.opacity = 1; void ghost.offsetWidth;
    ghost.classList.add('go'); ghost.style.opacity = 0;
  }
  function paint(src) {
    const dpr = devicePixelRatio || 1;
    const W = canvas.clientWidth * dpr, H = canvas.clientHeight * dpr;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const g = canvas.getContext('2d');
    g.fillStyle = '#0a0908'; g.fillRect(0, 0, W, H);
    const fit = Math.min((W - 40 * dpr) / src.width, (H - 40 * dpr) / src.height);
    const s = fit * zoom, w = src.width * s, hh = src.height * s;
    pan.x = clamp(pan.x, -Math.max(0, (w - W) / 2), Math.max(0, (w - W) / 2));
    pan.y = clamp(pan.y, -Math.max(0, (hh - H) / 2), Math.max(0, (hh - H) / 2));
    g.imageSmoothingQuality = 'high';
    const x0 = (W - w) / 2 + pan.x, y0 = (H - hh) / 2 + pan.y;
    g.drawImage(src, x0, y0, w, hh);
    clip = { x0, y0, w, hh };
    if (compare && original && !peek) {   // the original on the left of the line, your edit on the right
      const o = render.shape(original.canvas, F().rot || 0, roll.crop || 'orig'), cx = clamp(x0 + w * split, x0, x0 + w);
      g.save(); g.beginPath(); g.rect(x0, y0, cx - x0, hh); g.clip(); g.drawImage(o, x0, y0, w, hh); g.restore();
      g.fillStyle = '#fff'; g.fillRect(cx - 1, y0, 2, hh);
      g.beginPath(); g.arc(cx, y0 + hh / 2, 16 * dpr, 0, 7); g.fillStyle = '#fff'; g.fill();
      g.fillStyle = '#111'; g.font = `700 ${12 * dpr}px sans-serif`; g.textAlign = 'center'; g.fillText('◂▸', cx, y0 + hh / 2 + 4 * dpr);
      g.font = `600 ${12 * dpr}px sans-serif`; g.fillStyle = '#fffc'; g.textAlign = 'left'; g.fillText('BEFORE', x0 + 10 * dpr, y0 + 20 * dpr); g.textAlign = 'right'; g.fillText('AFTER', x0 + w - 10 * dpr, y0 + 20 * dpr);
    }
  }
  function paintHist(src) {
    if (!histEl) return;
    const k = 200 / Math.max(src.width, src.height), w = Math.max(1, Math.round(src.width * k)), h2 = Math.max(1, Math.round(src.height * k));
    const c = new OffscreenCanvas(w, h2), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, w, h2);
    const d = g.getImageData(0, 0, w, h2).data, R = new Uint32Array(64), G = new Uint32Array(64), B = new Uint32Array(64);
    for (let i = 0; i < d.length; i += 4) { R[d[i] >> 2]++; G[d[i + 1] >> 2]++; B[d[i + 2] >> 2]++; }
    const mx = Math.max(1, ...R.slice(1, 63), ...G.slice(1, 63), ...B.slice(1, 63)) * 1.05;
    const cv = histEl, cg = cv.getContext('2d'), W = cv.width, H = cv.height;
    cg.clearRect(0, 0, W, H); cg.globalCompositeOperation = 'lighter';
    [[R, '#d6352a'], [G, '#2fb04a'], [B, '#2c6be0']].forEach(([a, col]) => {
      cg.beginPath(); cg.moveTo(0, H);
      for (let i = 0; i < 64; i++) cg.lineTo((i / 63) * W, H - Math.min(1, a[i] / mx) * H);
      cg.lineTo(W, H); cg.closePath(); cg.fillStyle = col + 'bb'; cg.fill();
    });
    cg.globalCompositeOperation = 'source-over';
  }

  const bmps = new Map();
  async function getThumb(j) {
    if (bmps.has(j)) return bmps.get(j);
    const p = (async () => {
      const { url, meta } = await lab.thumbnail(framePath(dir, frames[j]));
      thumbs.set(j, { url, flip: meta.flip });
      if (!url) return null;
      const img = new Image(); img.src = url; await img.decode();
      return { img, flip: meta.flip };
    })().catch(() => { thumbs.set(j, { url: null }); return null; });
    bmps.set(j, p);
    return p;
  }
  async function cell(j) {
    const t = await getThumb(j), f = frames[j];
    let src = new OffscreenCanvas(520, 347);
    if (t) {
      const turn = (({ 3: 180, 5: -90, 6: 90 }[t.flip] || 0) + (f.rot || 0) + 360) % 360;
      const k = Math.min(1, 520 / Math.max(t.img.naturalWidth, t.img.naturalHeight));
      const w = Math.round(t.img.naturalWidth * k), hh = Math.round(t.img.naturalHeight * k), sw = turn % 180 ? hh : w, sh = turn % 180 ? w : hh;
      src = new OffscreenCanvas(sw, sh);
      const g = src.getContext('2d'); g.translate(sw / 2, sh / 2); g.rotate(turn * Math.PI / 180); g.drawImage(t.img, -w / 2, -hh / 2, w, hh);
    }
    const L = lf(f), c = render.stripFrame(src, j, byKey(L.stock) || stock(), { push: L.push, hole: true, marks: { [j]: { rating: 0, keep: f.mark === 'fav', cut: f.mark === 'skip' } } });
    const cv = h('canvas', { width: c.width, height: c.height }); cv.getContext('2d').drawImage(c, 0, 0); return cv;
  }
  const blankCell = (kind) => { const c = render.stripFrame(new OffscreenCanvas(520, 347), 0, stock(), { hole: true, blank: true, tail: kind === 'tail' }); const cv = h('canvas', { width: c.width, height: c.height }); cv.getContext('2d').drawImage(c, 0, 0); return cv; };
  let reT;
  const refreshThumb = () => { clearTimeout(reT); reT = setTimeout(() => { if (st) st.redraw(idx); }, 120); };
  let st = null;
  function markCur() { if (st && st.index !== idx) st.to(idx); }

  // ---- the panel: built once, then only updated, so a slider can be dragged
  const secOpen = (id) => !!open()[id];
  function curveBox() {
    const W = 232, pts = () => F()?.curve || [[0, 0], [1, 1]];
    const svg = sv('svg', { viewBox: `0 0 ${W} ${W}`, class: 'curve' });
    const path = sv('path', { class: 'cpath', fill: 'none' }), dots = sv('g');
    for (let i = 1; i < 4; i++) { svg.append(sv('line', { x1: i * W / 4, y1: 0, x2: i * W / 4, y2: W, class: 'cgrid' }), sv('line', { x1: 0, y1: i * W / 4, x2: W, y2: i * W / 4, class: 'cgrid' })); }
    svg.append(sv('line', { x1: 0, y1: W, x2: W, y2: 0, class: 'cgrid dia' }), path, dots);
    const P = (p) => [p[0] * W, (1 - p[1]) * W];
    function paintCurve() {
      const p = pts(), lut = lab.curveLut(p), d = [];
      for (let i = 0; i <= 64; i++) { const x = i / 64, y = lut ? lut[Math.min(255, Math.round(x * 255))] : x; d.push(`${i ? 'L' : 'M'}${x * W},${(1 - y) * W}`); }
      path.setAttribute('d', d.join(''));
      dots.replaceChildren(...(F()?.curve ? p : []).map((q, i) => { const [x, y] = P(q); return sv('circle', { cx: x, cy: y, r: 6, class: 'cdot', 'data-i': i }); }));
    }
    const local = (e) => { const r = svg.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp(1 - (e.clientY - r.top) / r.height, 0, 1)]; };
    let drag = -1;
    svg.addEventListener('pointerdown', (e) => {
      const p = pts().map((q) => [q[0], q[1]]), [x, y] = local(e);
      gesture();
      let hit = p.findIndex((q) => Math.hypot(q[0] - x, q[1] - y) < 0.06);
      if (hit < 0) { p.push([x, y]); p.sort((a, b) => a[0] - b[0]); hit = p.findIndex((q) => q[0] === x && q[1] === y); }
      F().curve = p; drag = hit; svg.setPointerCapture(e.pointerId); paintCurve();
    });
    svg.addEventListener('pointermove', (e) => {
      if (drag < 0) return;
      const p = F().curve, [x, y] = local(e), last = p.length - 1;
      const lo = drag === 0 ? 0 : p[drag - 1][0] + 0.01, hi = drag === last ? 1 : p[drag + 1][0] - 0.01;
      p[drag] = [drag === 0 ? 0 : drag === last ? 1 : clamp(x, lo, hi), y]; paintCurve(); changed();
    });
    const end = () => { if (drag >= 0) { drag = -1; const p = F().curve; if (p && p.length === 2 && p[0][1] === 0 && p[1][1] === 1) delete F().curve; paintCurve(); changed(); } };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    svg.addEventListener('dblclick', (e) => {
      const p = F().curve; if (!p) return; const [x, y] = local(e);
      const i = p.findIndex((q, k) => k > 0 && k < p.length - 1 && Math.hypot(q[0] - x, q[1] - y) < 0.06);
      if (i > 0) { gesture(); p.splice(i, 1); if (p.length === 2 && p[0][1] === 0 && p[1][1] === 1) delete F().curve; paintCurve(); changed(); }
    });
    syncers.push(paintCurve);
    return h('div.curvebox', {}, svg, h('div.chint', {}, 'Click to add a point, drag to bend, double-click a point to remove.',
      h('button.lnk', { onclick: () => { if (F().curve) { gesture(); delete F().curve; paintCurve(); changed(); } } }, 'Reset')));
  }
  function mixerBox() {
    const chips = BANDS.map((n, i) => h('button.bdot', { title: n, style: { '--c': BCOL[i] }, onclick: () => { band = i; refreshAll(); } }));
    syncers.push(() => chips.forEach((c, i) => { c.classList.toggle('on', i === band); c.classList.toggle('mod', !!F()?.hsl?.[i]); }));
    return h('div.bands', {}, ...chips);
  }
  function chips(list, get, set, cls = '') {
    const box = h('div.chips' + cls);
    const paintC = () => box.replaceChildren(...list.map(([v, t]) => h(`button.chip2${get() === v ? '.on' : ''}`, { onclick: () => { gesture(); set(v); paintC(); changed(); } }, t)));
    paintC(); syncers.push(paintC); return box;
  }
  function geoBox() {
    return h('div.geo', {},
      h('div.grow', {}, h('span', {}, 'Rotate'), h('span.btns', {}, h('button.chip2', { onclick: () => rotate(-90) }, '↺ 90°'), h('button.chip2', { onclick: () => rotate(90) }, '↻ 90°'))),
      h('div.grow.col', {}, h('span', {}, 'Crop'), chips([['orig', 'As shot'], ['3:2', '3:2'], ['4:5', '4:5'], ['1:1', '1:1'], ['9:16', '9:16']], () => roll.crop || 'orig', (v) => { roll.crop = v; })),
      h('div.grow.col', {}, h('span', {}, 'Border'), chips([['none', 'None'], ['white', 'White print'], ['strip', 'Film strip']], () => roll.border || 'none', (v) => { roll.border = v; })),
      h('div.grow.col', {}, h('span', {}, 'White balance'), chips([['shot', 'As shot'], ['film', 'Film'], ['tungsten', 'Tungsten']], () => roll.wb || 'shot', (v) => { roll.wb = v; original = null; })),
      h('div.grow.col', {}, h('span', {}, 'Scan style'), chips([['neutral', 'Neutral'], ['warm', 'Warm'], ['cool', 'Cool']], () => roll.scan || 'neutral', (v) => { roll.scan = v; })),
      h('div.grow.col', {}, h('span', {}, 'Date stamp'), chips([[false, 'Off'], [true, 'On']], () => !!roll.date, (v) => { roll.date = v; })));
  }
  function presetsBox() {
    const box = h('div.presets');
    const paintP = () => {
      const P = SETTINGS.presets || [];
      box.replaceChildren(...P.map((p, i) => h('button.chip2', { onclick: () => applyPreset(p), oncontextmenu: (e) => popAt([['Apply', () => applyPreset(p)], ['Delete preset', () => { SETTINGS.presets.splice(i, 1); saveSettings(); paintP(); }, true]], e) }, p.name)),
        h('button.chip2.add', { onclick: () => openOverlay(NameSheet('Save a preset', 'Saves this photo’s exposure, tone, colour and effects.', `Look ${P.length + 1}`, (name) => { (SETTINGS.presets ||= []).push({ name, ev: F().ev || 0, adj: F().adj ? { ...F().adj } : undefined, curve: F().curve, hsl: F().hsl }); saveSettings(); paintP(); toast(`Saved “${name}”.`); })) }, '+ Save current'));
      if (!P.length) box.append(h('div.chint', {}, 'Right-click a preset to delete it.'));
    };
    paintP(); return box;
  }
  function applyPreset(p) {
    gesture(); const f = F();
    f.ev = p.ev || 0; if (p.adj) f.adj = { ...p.adj }; else delete f.adj;
    if (p.curve) f.curve = p.curve.map((q) => q.slice()); else delete f.curve;
    if (p.hsl) f.hsl = JSON.parse(JSON.stringify(p.hsl)); else delete f.hsl;
    refreshAll(); changed(); toast(`Applied “${p.name}”.`, 1400);
  }
  function stockCard() {
    const box = h('div.stockrow');
    const paintS = () => { const s = stock(); box.replaceChildren(h('span.swatch', { style: { background: lookOf(s).colour } }), h('div.sinfo2', {}, h('div.b', {}, s.brand), h('div.n', {}, s.name), h('div.d', {}, `ISO ${s.iso} · ${s.process}`)), h('button.btn.small', { onclick: () => openFridge() }, 'Change')); };
    paintS(); syncers.push(paintS); return box;
  }
  function slider(d) {
    const val = h('b.val'), inp = h('input', { type: 'range', min: d.min, max: d.max, step: d.stp, value: d.def });
    const row = h('div.sl', {}, h('div.sh', {}, h('span.nm', {}, d.name), val), inp);
    d.row = row;
    d.sync = () => { const v = d.get(); inp.value = v; val.textContent = d.fmt(v); row.classList.toggle('mod', v !== d.def); };
    inp.addEventListener('pointerdown', () => { select(d); gesture(); });
    inp.addEventListener('input', () => {
      d.set(+inp.value); d.sync(); changed(d);
      const r = inp.getBoundingClientRect(), k = (+inp.value - d.min) / ((d.max - d.min) || 1), x = r.left + 8 + (r.width - 16) * k, y = r.top + r.height / 2;
      fx.burst(x, y, { n: 3, speed: 70, life: 0.45, grav: 90, colors: ['#ffd166', '#ff4fa3', '#5ad1ff', '#fff3c4'] });
      sfx('tick', k); COMBO.hit(x, y - 30);
    });
    inp.addEventListener('change', () => inp.blur());
    row.addEventListener('dblclick', () => { gesture(); d.set(d.def); d.sync(); changed(d); });
    return row;
  }
  function select(d) { setting = ALLS.indexOf(d); ALLS.forEach((x) => x.row && x.row.classList.toggle('cur', x === d)); }
  function buildPanel() {
    histEl = h('canvas.hist', { width: 300, height: 90 });
    const parts = [h('div.histbox', {}, histEl), h('div.tools2', {},
      h('button.btn.small', { onclick: () => autoTone() }, 'Auto'),
      h('button.btn.small', { onclick: () => resetPhoto() }, 'Reset'),
      h('button.btn.small', { onclick: () => copySettings() }, 'Copy'),
      h('button.btn.small', { onclick: () => pasteSettings() }, 'Paste'))];
    SECTIONS.forEach((s) => {
      const body = h('div.sbody', {}, s.id === 'film' ? stockCard() : null, s.custom === 'curve' ? curveBox() : null, s.custom === 'mixer' ? mixerBox() : null,
        ...(s.sliders || []).map(slider), s.custom === 'geo' ? geoBox() : null, s.custom === 'presets' ? presetsBox() : null);
      const head = h('button.shead', { onclick: () => { open()[s.id] = !open()[s.id]; saveSettings(); sec.classList.toggle('open', !!open()[s.id]); } }, h('span.chev', {}, '▸'), s.title);
      const sec = h(`div.sect${open()[s.id] ? '.open' : ''}`, { 'data-id': s.id }, head, body);
      parts.push(sec);
    });
    panel.replaceChildren(...parts);
    refreshAll();
  }
  function refreshAll() { ALLS.forEach((d) => d.sync && d.sync()); syncers.forEach((f) => f()); select(ALLS[setting] || ALLS[0]); paintTb(); }
  function changed(d) {
    save();
    if (d && d.film && d.name === 'Push / Pull') refreshThumb();
    draw();
  }
  // ---- the bar above the photo
  function paintTb() {
    if (!tbBtns.undo) return;
    tbBtns.undo.disabled = !undo.length; tbBtns.redo.disabled = !redo.length;
    tbBtns.compare.classList.toggle('on', compare);
    tbBtns.zoom.textContent = zoom > 1 ? '100%' : 'Fit';
    const m = F()?.mark; tbBtns.pick.classList.toggle('on', m === 'fav'); tbBtns.rej.classList.toggle('on', m === 'skip');
  }
  function mark(m) {
    gesture(); const f = F(); f.mark = f.mark === m ? null : m; refreshThumb(); save(); paintTb();
    const b = m === 'fav' ? tbBtns.pick : tbBtns.rej;
    if (f.mark === 'fav') { const r = b.getBoundingClientRect(); fx.stars(r.left + r.width / 2, r.top + r.height / 2, 30); fx.popAt(b, '\u2605 PICK!', '#ffd166', 22); fx.wiggle(canvas, 'popin'); sfx('pick'); xpAt(4, b); XP.count('picks'); XP.unlock('firstPick'); }
    else if (f.mark === 'skip') { const r = b.getBoundingClientRect(); fx.poof(r.left + r.width / 2, r.top + r.height / 2); fx.popAt(b, 'REJECT', '#ff6b6b', 18); fx.shake(3, 240); sfx('reject'); }
  }
  function rotate(d) { gesture(); const f = F(); f.rot = (((f.rot || 0) + d) % 360 + 360) % 360; refreshThumb(); changed(); }
  function resetPhoto() { gesture(); const f = F(); FKEYS.filter((k) => k !== 'rot' && k !== 'mark').forEach((k) => delete f[k]); refreshAll(); changed(); }
  let clipboard = null;
  function copySettings() { const f = F(); clipboard = JSON.parse(JSON.stringify({ ev: f.ev || 0, adj: f.adj, curve: f.curve, hsl: f.hsl })); toast('Copied this photo’s settings.', 1400); }
  function pasteSettings(all) {
    if (!clipboard) { toast('Copy a photo’s settings first.'); return; }
    gesture();
    (all ? frames : [F()]).forEach((f) => { f.ev = clipboard.ev; ['adj', 'curve', 'hsl'].forEach((k) => { if (clipboard[k]) f[k] = JSON.parse(JSON.stringify(clipboard[k])); else delete f[k]; }); });
    refreshAll(); changed(); toast(all ? 'Pasted onto every photo.' : 'Pasted.', 1400);
  }
  async function autoTone() {
    if (!frames.length) return;
    gesture(); busy.classList.add('on');
    try {
      const f = F(), r = await lab.developPreview(framePath(dir, f), roll, f, stock(), { auto: true, ev: 0 });
      f.ev = Math.round(clamp(r.ev, -3, 3) * 20) / 20; refreshAll(); changed();
      fx.sweep(canvas); fx.banner('AUTO!', 'perfect exposure, no effort', '#5ad1ff'); sfx('whoosh'); xpAt(3, canvas);
    } catch (e) { toast('Auto failed: ' + e.message, 4000); }
    busy.classList.remove('on');
  }
  function toggleCompare() { compare = !compare; if (compare) { original = null; } paintTb(); draw(); }
  function toggleZoom() { zoom = zoom > 1 ? 1 : 2.5; pan = { x: 0, y: 0 }; paintTb(); if (shown) paint(peek && original ? render.shape(original.canvas, F().rot || 0, 'orig') : shown); }
  function toFrame(i, fromStrip) {
    if (!frames.length) return;
    idx = clamp(i, 0, frames.length - 1); zoom = 1; pan = { x: 0, y: 0 }; original = null; fade = true;
    if (!fromStrip) markCur(); refreshAll(); draw();
    fx.wiggle(canvas, 'popin'); sfx('tick', 0.5);
  }
  // the film shelf shows the frame you're on, in whichever film you're looking at
  function openFridge() {
    openOverlay(StockBrowser(roll.stock, (k) => toStock(STOCKS.findIndex((s) => s.key === k)), frames.length ? async (k, cv) => {
      const f = frames[idx];
      const r = await lab.developPreview(framePath(dir, f), roll, f, byKey(k));
      const c = render.shape(lab.toCanvas(r), f.rot || 0, roll.crop || 'orig');
      const W = cv.clientWidth * (devicePixelRatio || 1), H = cv.clientHeight * (devicePixelRatio || 1);
      cv.width = W; cv.height = H;
      const g = cv.getContext('2d'), sc = Math.max(W / c.width, H / c.height);
      g.drawImage(c, (W - c.width * sc) / 2, (H - c.height * sc) / 2, c.width * sc, c.height * sc);
    } : null));
  }
  function toStock(i) {
    gesture();
    roll.stock = STOCKS[(i + STOCKS.length) % STOCKS.length].key; SETTINGS.lastStock = roll.stock; saveSettings();
    input.rumble(0.18, 0, 25);
    save(); refreshAll(); fade = true; draw(); refreshThumb();
    const s = stock(); fx.flash('#fff3c4', 200); sfx('whoosh'); fx.wiggle(canvas, 'popin');
    const r = canvas.getBoundingClientRect(); fx.pop(r.left + r.width / 2, r.top + r.height * 0.4, s.name.toUpperCase(), '#ffd166', 26); fx.stars(r.left + r.width / 2, r.top + r.height * 0.4, 16);
    const xs = (SETTINGS.xp ||= { xp: 0, ach: {}, n: {} }); xs.films = xs.films || []; if (!xs.films.includes(s.key)) { xs.films.push(s.key); saveSettings(); if (xs.films.length >= 10) XP.unlock('filmFlip'); }
  }
  const wheelSlots = () => [
    { ic: '▦', name: 'Shelf', v: stock().short, run: () => openFridge() },
    { ic: '★', name: 'Pinned', v: `${(SETTINGS.pinned || []).length} stocks`, run: () => {
      const p = SETTINGS.pinned || [];
      if (!p.length) { toast('No pinned stocks yet. Pin some from the shelf.'); return; }
      openOverlay(Picker('Pinned stocks', p.map((k) => [k, `${byKey(k).brand} ${byKey(k).name}`]), roll.stock, (k) => toStock(STOCKS.findIndex((s) => s.key === k))));
    } },
    { ic: '✂', name: 'Crop', v: roll.crop === 'orig' ? 'As shot' : roll.crop, run: () => openOverlay(Picker('Crop', [['orig', 'As shot'], ['3:2', '3:2'], ['4:5', '4:5'], ['1:1', '1:1 square'], ['9:16', '9:16']], roll.crop, (v) => { roll.crop = v; changed(); }, 'Follows the way the frame is turned.')) },
    { ic: '↻', name: 'Rotate', v: `${frames[idx]?.rot || 0}°`, run: () => openOverlay(Picker('Rotate this frame', [['90', 'Turn right'], ['-90', 'Turn left'], ['180', 'Turn over'], ['0', 'As the camera saved it']], null, (v) => {
      const f = frames[idx]; f.rot = v === '0' ? 0 : (((f.rot || 0) + +v) % 360 + 360) % 360; refreshThumb(idx); changed();
    })) },
    { ic: '▢', name: 'Borders', v: { none: 'None', white: 'White print', strip: 'Film strip' }[roll.border], run: () => openOverlay(Picker('Borders', [['none', 'None'], ['white', 'White print'], ['strip', 'Film strip']], roll.border, (v) => { roll.border = v; changed(); })) },
    { ic: '③', name: 'Date stamp', v: roll.date ? 'On' : 'Off', run: () => openOverlay(Picker('Date stamp', [['on', 'On, orange in the corner'], ['off', 'Off']], roll.date ? 'on' : 'off', (v) => { roll.date = v === 'on'; changed(); })) },
    { ic: '☀', name: 'White balance', v: { shot: 'As shot', film: 'Film', tungsten: 'Tungsten' }[roll.wb], run: () => openOverlay(Picker('White balance', [['shot', 'As shot', 'What the camera set'], ['film', 'Film stock', stock().balance === 3200 ? 'Tungsten film: daylight goes blue' : 'Daylight film: indoor light goes warm'], ['tungsten', 'Tungsten', 'Fixed at 3200K']], roll.wb, (v) => { roll.wb = v; original = null; changed(); })) },
    { ic: '⚑', name: 'Mark', v: { fav: 'Favorite', skip: 'Skip' }[frames[idx]?.mark] || 'None', run: () => openOverlay(Picker('Mark this frame', [['fav', '★ Favorite'], ['skip', '✕ Skip when developing'], ['none', 'No mark']], frames[idx]?.mark || 'none', (v) => { frames[idx].mark = v === 'none' ? null : v; refreshThumb(idx); save(); })) },
  ];

  // ---- exporting: one photo or the roll, at the size you choose
  function exportDialog() {
    const o = { scope: 'photo', size: SETTINGS.size === 'web' ? 'web' : SETTINGS.size === 'small' ? 'small' : 'full', q: SETTINGS.quality || 92 };
    let sum;
    const todoOf = () => (o.scope === 'photo' ? [[F(), idx]] : frames.map((f, i) => [f, i]).filter(([f]) => f.mark !== 'skip'));
    const seg = (list, cur, set) => h('div.segs', {}, ...list.map(([v, t]) => h(`button.seg${v === cur ? '.on' : ''}`, { nav: true, onclick: (e) => { set(v); e.currentTarget.parentNode.querySelectorAll('.seg').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); upd(); } }, t)));
    const upd = () => { const n = todoOf().length; sum.textContent = `${n} photo${n === 1 ? '' : 's'}, each in its own film, into ${album.name}/Developed.${o.scope === 'roll' ? ' Photos marked as rejects stay out.' : ''}`; };
    return openOverlay({
      mount(el) {
        sum = h('p.sub');
        el.append(h('div.sheet.printset', {}, h('h2', {}, 'Export'),
          h('div.plabel', {}, 'What'), seg([['photo', 'This photo'], ['roll', 'The whole album']], o.scope, (v) => { o.scope = v; }),
          h('div.plabel', {}, 'Size'), seg([['full', 'Full size'], ['web', 'Web, 2048 px'], ['small', 'Social, 1080 px']], o.size, (v) => { o.size = v; }),
          h('div.plabel', {}, 'JPEG quality'), seg([[80, '80'], [90, '90'], [92, '92'], [100, 'Max']], o.q, (v) => { o.q = v; }),
          sum, h('div.prow.btns', {}, h('button.btn.go', { nav: true, class: 'btn go want', onclick: () => { SETTINGS.size = o.size; SETTINGS.quality = o.q; saveSettings(); closeOverlay(); runExport(todoOf()); } }, 'Export'), h('button.btn.ghost', { nav: true, onclick: () => closeOverlay() }, 'Cancel'))));
        upd();
      },
      hints: () => [['dpad', 'Move', null], ['a', 'Choose'], ['b', 'Cancel']],
      actions(a) { if (a === 'b') { closeOverlay(); return true; } return false; },
    });
  }
  async function runExport(todo) {
    const prog = openOverlay(Progress('Exporting', `0 of ${todo.length}`));
    const out = `${dir}${SEP}Developed`;
    let n = 0;
    try {
      const t0 = performance.now();
      await lab.runLanes(todo, async ([f, i], lane) => {
        const L = lf(f), st = byKey(L.stock) || stock();
        const r = await lab.developFull(framePath(dir, f), L, f, st, {}, lane);
        const when = r.meta.timestamp && +r.meta.timestamp > 0 ? r.meta.timestamp : f.time;
        let c = render.finish(lab.toCanvas(r), f, i, L, st, when);
        c = sized(c);
        const base = f.name.replace(/\.[^.]+$/, '');
        await api.writeFile(`${out}${SEP}${base} ${st.short}.jpg`, await render.jpeg(c, (SETTINGS.quality || 92) / 100));
        n++;
        prog.set(n / todo.length, `${n} of ${todo.length}${eta(t0, n, todo.length)}`);
      });
      closeOverlay();
      fx.confetti(200); fx.banner('EXPORTED!', `${n} photo${n === 1 ? '' : 's'} out the door`, '#7bffb0'); sfx('tada'); XP.award(15 + n * 3, 'EXPORT', innerWidth / 2, innerHeight / 2); XP.unlock('firstExport');
      openOverlay(Confirm('Exported', `${n} photo${n === 1 ? '' : 's'} in ${album.name}/Developed.`, 'Show the folder', () => api.open(out), 'Done'));
    } catch (e) { closeOverlay(); toast('Export stopped: ' + e.message, 6000); }
  }

  return {
    title: ['Library', album.name],
    mount(root) {
      canvas = h('canvas'); ghost = h('canvas.ghost'); badge = h('div.badge'); busy = h('div.busy');
      const view = h('div.view', {}, canvas, ghost, badge, busy);
      view.addEventListener('dblclick', () => toggleZoom());
      let drag = null, dsplit = false;
      view.addEventListener('pointerdown', (e) => {
        if (compare && clip) { const r = canvas.getBoundingClientRect(), cx = (clip.x0 + clip.w * split) / (devicePixelRatio || 1) + r.left; if (Math.abs(e.clientX - cx) < 24) { dsplit = true; view.setPointerCapture(e.pointerId); return; } }
        if (zoom > 1) { drag = { x: e.clientX, y: e.clientY }; view.setPointerCapture(e.pointerId); }
      });
      view.addEventListener('pointermove', (e) => {
        if (dsplit && clip) { split = clamp((e.clientX - canvas.getBoundingClientRect().left) * (devicePixelRatio || 1) - clip.x0, 0, clip.w) / clip.w; if (shown) paint(shown); return; }
        if (drag) { pan.x += (e.clientX - drag.x) * devicePixelRatio; pan.y += (e.clientY - drag.y) * devicePixelRatio; drag = { x: e.clientX, y: e.clientY }; if (shown) paint(peek && original ? render.shape(original.canvas, F().rot || 0, 'orig') : shown); }
      });
      view.addEventListener('pointerup', () => { drag = null; dsplit = false; });
      view.addEventListener('wheel', (e) => { e.preventDefault(); const z = clamp(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 1, 8); if (z !== zoom) { zoom = z; paintTb(); if (shown) paint(shown); } }, { passive: false });
      const tb = (key, label, fn, title) => (tbBtns[key] = h('button.tbb', { title: title || label, onclick: fn }, label));
      const bar = h('div.tbar', {}, tb('undo', '↶', doUndo, 'Undo (Ctrl+Z)'), tb('redo', '↷', doRedo, 'Redo (Ctrl+Shift+Z)'), h('i.sep'),
        tb('compare', 'Before / After', toggleCompare, 'Drag the line to compare (\\)'), tb('zoom', 'Fit', toggleZoom, 'Zoom (F)'), h('i.sep'),
        tb('pick', '★ Pick', () => mark('fav'), 'Pick (P)'), tb('rej', '✕ Reject', () => mark('skip'), 'Reject: stays out of the roll export (X)'),
        h('span.sp'), h('button.btn.small.primary', { onclick: () => exportDialog() }, 'Export…'));
      const tiles = frames.map((f, i) => {
        const t = h('button.ft', { onclick: () => toFrame(i) }, h('span.fi'), h('i.fm'));
        thumbFor(dir, f, album).then((c) => { if (c) t.querySelector('.fi').replaceChildren(c); });
        return t;
      });
      const paintTile = (i) => { const f = frames[i], t = tiles[i]; if (!t) return; t.classList.toggle('pick', f.mark === 'fav'); t.classList.toggle('rej', f.mark === 'skip'); t.querySelector('.fm').textContent = f.mark === 'fav' ? '★' : f.mark === 'skip' ? '✕' : ''; };
      st = {
        el: h('div.fstrip', {}, ...tiles),
        get index() { return idx; },
        to(i) { tiles.forEach((t, k) => t.classList.toggle('on', k === i)); if (tiles[i]) tiles[i].scrollIntoView({ inline: 'center', block: 'nearest' }); },
        each(fn) { frames.forEach((_, i) => fn(i)); },
        redraw(i) { paintTile(i); const f = frames[i]; thumbFor(dir, f, album).then((c) => { if (c && tiles[i]) tiles[i].querySelector('.fi').replaceChildren(c); }); },
        destroy() {},
      };
      frames.forEach((_, i) => paintTile(i)); st.to(idx);
      strip = h('div.fstrip-wrap', {}, st.el); panel = h('div.panel');
      root.append(h('div.lab', {}, h('div.left', {}, bar, view, strip), panel));
      buildPanel();
      new ResizeObserver(() => { if (shown) paint(shown); }).observe(view);
      if (!frames.length) badge.textContent = 'This roll has no frames.';
      draw();
      onKey = (e) => {
        if (stack.length || (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== 'range')) return;
        const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
        if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
        else if (mod && k === 'y') { e.preventDefault(); doRedo(); }
        else if (mod && e.shiftKey && k === 'c') { e.preventDefault(); copySettings(); }
        else if (mod && e.shiftKey && k === 'v') { e.preventDefault(); pasteSettings(); }
        else if (mod) return;
        else if (k === 'p') mark('fav'); else if (k === 'x') mark('skip');
        else if (k === 'a') autoTone(); else if (k === '\\') toggleCompare();
        else if (k === 'r') { const d = ALLS[setting]; if (d) { gesture(); d.set(d.def); d.sync(); changed(d); } }
        else if (k === 'pageup' || k === '[') nudge(-1); else if (k === 'pagedown' || k === ']') nudge(1);
      };
      addEventListener('keydown', onKey);
    },
    leave() {
      removeEventListener('keydown', onKey);
      if (st) st.destroy();
      clearTimeout(saveT); api.saveRoll(dir, album);
      if (shown) {                                              // a small print of where you left off, for the home screen
        const k = Math.min(1, 640 / Math.max(shown.width, shown.height));
        const c = new OffscreenCanvas(Math.round(shown.width * k), Math.round(shown.height * k));
        c.getContext('2d').drawImage(shown, 0, 0, c.width, c.height);
        render.jpeg(c, 0.85).then((b) => api.writeFile(`${dir}${SEP}.cover.jpg`, b)).catch(() => {});
      }
    },
    cmd(id) {
      if (id === 'export') return exportDialog();
      if (id === 'undo') return doUndo();
      if (id === 'redo') return doRedo();
      if (id === 'copy-settings') return copySettings();
      if (id === 'paste-settings') return pasteSettings();
      if (id === 'delete') return deleteRoll(dir, album, () => { clearTimeout(saveT); current.leave = null; go(Library()); });
      if (id === 'fridge') return openFridge();
      return false;
    },
    hints: () => [['leftright', 'Photo', null], ['updown', 'Setting', null], ['trig', 'Adjust', null], ['bumpers', 'Film', null], ['y', 'Wheel'], ['x', 'Original'], '|', ['view', 'Grid'], ['menu', 'Menu']],
    actions(a, v) {
      if (a === 'left') return toFrame(idx - 1);
      if (a === 'right') return toFrame(idx + 1);
      if (a === 'up' || a === 'down') {
        const vis = ALLS.filter((d) => secOpen(d.sect)), at = Math.max(0, vis.indexOf(ALLS[setting])), nx = vis[(at + (a === 'down' ? 1 : vis.length - 1)) % vis.length];
        if (nx) { select(nx); nx.row.scrollIntoView({ block: 'nearest' }); }
        return;
      }
      if (a === 'lb') return toStock(stockIdx() - 1);
      if (a === 'rb') return toStock(stockIdx() + 1);
      if (a === 'adjust') {
        const d = ALLS[setting];
        if (!d || !frames.length) return;
        if (!d.__g) { gesture(); d.__g = true; clearTimeout(d.__t); }
        clearTimeout(d.__t); d.__t = setTimeout(() => { d.__g = false; }, 600);
        if (d.film) { d.__acc = (d.__acc || 0) + v * 2.2; if (Math.abs(d.__acc) >= 1) { d.set(d.get() + Math.sign(d.__acc)); d.__acc = 0; } }
        else d.set(d.get() + v * d.speed * (d.max - d.min) / 200);
        d.sync(); changed(d); return;
      }
      if (a === 'peek') { if (peek !== v) { peek = v; draw(); } return; }
      if (a === 'zoom') return toggleZoom();
      if (a === 'pan') { if (zoom > 1 && shown) { pan.x -= v.dx * 1400; pan.y -= v.dy * 1400; paint(shown); } return; }
      if (a === 'wheel') { if (v.phase === 'open') openOverlay(Wheel(wheelSlots(), v.sticky)); return; }
      if (a === 'view') { openOverlay(RollGrid(frames, thumbs, idx, (i) => toFrame(i))); return; }
      if (a === 'menu') {
        openOverlay(Menu('Edit', [
          ['Export…', exportDialog],
          ['Auto tone for this photo', autoTone],
          ['Undo', doUndo], ['Redo', doRedo],
          ['Copy this photo’s settings', copySettings], ['Paste settings', () => pasteSettings()], ['Paste settings onto every photo', () => pasteSettings(true)],
          ['Reset this photo', resetPhoto],
          ['Keyboard shortcuts', () => openOverlay(ShortcutsSheet())],
          ['Settings', () => openOverlay(SettingsSheet())],
          ['Back to the Library', () => go(Library(dir))],
          [`Delete ${album.name}…`, () => deleteRoll(dir, album, () => { clearTimeout(saveT); current.leave = null; go(Library()); })],
        ]));
        return;
      }
      if (a === 'b') return go(Library(dir));
      if (a === 'a') return;
      return false;
    },
  };
  function nudge(d) { const dd = ALLS[setting]; if (!dd) return; gesture(); dd.set(dd.get() + d * (dd.stp || 1) * (dd.max - dd.min > 50 ? 5 : 1)); dd.sync(); changed(dd); }
}
function NameSheet(title, sub, initial, done) {
  return {
    mount(el) {
      const inp = h('input', { type: 'text', value: initial, maxlength: 32, class: 'nameinp' });
      const ok = () => { const v = inp.value.trim(); if (v) { closeOverlay(); done(v); } };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') closeOverlay(); e.stopPropagation(); });
      el.append(h('div.sheet', {}, h('h2', {}, title), h('p.sub', {}, sub), inp, h('div.prow.btns', {}, h('button.btn.go', { nav: true, onclick: ok }, 'Save'), h('button.btn.ghost', { nav: true, onclick: () => closeOverlay() }, 'Cancel'))));
      setTimeout(() => { inp.focus(); inp.select(); }, 30);
    },
    hints: () => [['a', 'Save'], ['b', 'Cancel']],
    actions(a) { if (a === 'b') { closeOverlay(); return true; } return false; },
  };
}
function ShortcutsSheet() {
  const rows = [['← →', 'Previous / next photo'], ['↑ ↓', 'Pick a slider'], ['Z / C (hold)', 'Nudge the slider'], ['Q / E', 'Previous / next film'], ['Space (hold)', 'See the original'], ['\\', 'Before / after'], ['A', 'Auto tone'], ['P / X', 'Pick / reject'], ['R', 'Reset the slider'], ['[ / ]', 'Nudge the slider by a step'], ['F', 'Zoom in or out'], ['Double-click', 'Reset a slider, or zoom the photo'], ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'], ['Ctrl+Shift+C / V', 'Copy / paste settings'], ['G', 'The roll as a grid'], ['Tab (hold)', 'The wheel']];
  return { mount(el) { el.append(h('div.sheet.wide', {}, h('h2', {}, 'Keyboard shortcuts'), h('table.controls', {}, ...rows.map(([k, t]) => h('tr', {}, h('th', {}, k), h('td', {}, t)))))); } };
}
function eta(t0, n, total) {
  if (n < 2 || n >= total) return '';
  const left = ((performance.now() - t0) / n) * (total - n) / 1000;
  return left < 60 ? ` \u00B7 under a minute left` : ` \u00B7 about ${Math.round(left / 60)} min left`;
}
function sized(c) {
  const max = SETTINGS.size === 'web' ? 2048 : SETTINGS.size === 'small' ? 1080 : 0;
  if (!max || Math.max(c.width, c.height) <= max) return c;
  const s = max / Math.max(c.width, c.height);
  const o = new OffscreenCanvas(Math.round(c.width * s), Math.round(c.height * s));
  const g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, o.width, o.height);
  return o;
}

// ---------- deleting a roll
function deleteRoll(dir, roll, after) {
  const n = roll.frames ? roll.frames.length : 0;
  const copied = (roll.frames || []).some((f) => !/^([a-zA-Z]:[\\/]|\/)/.test(f.file));
  openOverlay(Confirm(`Delete ${roll.name}?`, copied
    ? `This moves the roll to the Trash: the ${n} RAW copies in it and anything developed from it. The photos on your card aren\u2019t touched, and they can be brought in again.`
    : `This moves the roll and anything developed from it to the Trash. The ${n} photos in the folder you brought them in from aren\u2019t touched.`,
  'Delete roll', async () => {
    try {
      const how = await api.deleteRoll(dir);
      toast(how === 'trash' ? `${roll.name} is in the Trash.` : `${roll.name} is deleted.`);
      after();
    } catch (e) { toast('Couldn\u2019t delete it: ' + e.message, 5000); }
  }));
}

// ---------- sheets that open over things
function Picker(title, items, cur, pick, sub) {
  return {
    mount(el) {
      el.append(h('div.sheet', {}, h('h2', {}, title), sub ? h('p.sub', {}, sub) : null,
        h('div.list', {}, ...items.map(([v, label, note]) => h('button.item', { nav: true, class: v === cur ? 'item want' : 'item', onclick: () => { closeOverlay(); pick(v); } },
          h('span', {}, label, note ? h('div', { style: { fontSize: '12px', color: 'var(--dim)', marginTop: '2px' } }, note) : null), v === cur ? h('span.ck', {}, '✓') : null)))));
    },
  };
}
// a small menu right where you clicked: right-click and the ⋯ buttons
function Popup(items, x, y) {
  return {
    mount(el) {
      el.classList.add('pop');
      const box = h('div.popmenu', {}, ...items.filter(Boolean).map(([label, run, danger]) =>
        h(`button.popitem${danger ? '.danger' : ''}`, { nav: true, onclick: () => { closeOverlay(); run(); } }, label)));
      el.append(box);
      requestAnimationFrame(() => {
        const r = box.getBoundingClientRect();
        box.style.left = `${clamp(x, 8, innerWidth - r.width - 8)}px`;
        box.style.top = `${clamp(y, 8, innerHeight - r.height - 8)}px`;
      });
    },
    hints: () => [['dpad', 'Move', null], ['a', 'Choose'], ['b', 'Close']],
  };
}
function popAt(items, e) {
  e.preventDefault(); e.stopPropagation();
  const t = e.currentTarget && e.currentTarget.getBoundingClientRect ? e.currentTarget.getBoundingClientRect() : null;
  const x = e.type === 'contextmenu' || !t ? e.clientX : t.right - 4, y = e.type === 'contextmenu' || !t ? e.clientY : t.bottom + 4;
  openOverlay(Popup(items, x, y));
}
function Menu(title, items) { return Picker(title, items.map(([l, f], i) => [i, l, null]), null, (i) => items[i][1]()); }
function Confirm(title, sub, yes, run, no = 'Cancel') {
  return {
    mount(el) {
      el.append(h('div.sheet', {}, h('h2', {}, title), h('p.sub', {}, sub),
        h('div.row3', { style: { gridTemplateColumns: '1fr 1fr', padding: 0 } },
          h('button.btn.primary', { nav: true, onclick: () => { closeOverlay(); run(); } }, yes),
          h('button.btn', { nav: true, onclick: () => closeOverlay() }, no))));
    },
  };
}
function Wheel(slots, sticky) {
  let sel = null, els = [], hold = !sticky;
  const N = slots.length;
  const choose = () => { if (sel == null) return; const s = slots[sel]; pressFx(els[sel]); input.rumble(0.35, 0.15, 50); closeOverlay(); s.run(); };
  let marked = null;
  const mark = () => { els.forEach((e, i) => e.classList.toggle('sel', i === sel)); if (sel !== marked && sel != null) input.rumble(0.12, 0, 18); marked = sel; };
  return {
    noFocus: true,
    mount(el) {
      const R = 175;
      els = slots.map((s, i) => {
        const ang = -Math.PI / 2 + (i * 2 * Math.PI) / N;
        return h('button.slot', { style: { left: `${230 + R * Math.cos(ang)}px`, top: `${230 + R * Math.sin(ang)}px`, '--dx': `${-R * Math.cos(ang)}px`, '--dy': `${-R * Math.sin(ang)}px`, animationDelay: `${i * 22}ms` }, onclick: () => { sel = i; choose(); }, onpointerenter: () => { sel = i; mark(); } },
          h('span.ic', {}, s.ic), s.name, h('span.v', {}, s.v));
      });
      el.append(h('div.wheel', {}, ...els, h('div.hub', {}, input.kind === 'pad' && hold ? 'Aim, then let go' : 'Pick one')));
    },
    hints: () => [['dpad', 'Aim', null], ['a', 'Choose'], ['b', 'Close']],
    actions(a, v) {
      if (a === 'wheel') {
        if (v.phase === 'aim') {
          if (v.angle == null) return;
          let t = v.angle + Math.PI / 2; t = ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
          sel = Math.round(t / (2 * Math.PI / N)) % N; mark();
        } else if (v.phase === 'release') {
          if (sel != null && hold) choose();
          else if (!v.quick && !v.keyboard && hold) closeOverlay();
          hold = false;
        }
        return;
      }
      const step = { right: 1, down: 1, left: -1, up: -1 }[a];
      if (step) { sel = sel == null ? 0 : (sel + step + N) % N; mark(); return; }
      if (a === 'a') return choose();
      if (a === 'b' || a === 'menu') return closeOverlay();
      return true;
    },
  };
}
// the film select screen: pick your film like a character. A roster of little sprites, a big live 3D canister, stats from the film tables.
const TABS = [['colour', 'Colour'], ['slide', 'Slide'], ['bw', 'Black & white'], ['strange', 'Cine & FX']];
const catOf = (s) => {
  const lk = Object.keys(LOOKS).find((k) => LOOKS[k] === lookOf(s));
  if (['tungsten', 'xpro', 'red', 'ir'].includes(lk)) return 'strange';
  if (s.process === 'E-6' || s.process === 'K-14') return 'slide';
  if (s.process === 'B&W') return 'bw';
  return 'colour';
};
const STAT_ROWS = [['Speed', 'speed'], ['Contrast', 'contrast'], ['Punch', 'punch'], ['Grain', 'grain'], ['Halo', 'halation'], ['Warmth', 'warmth']];
function StockBrowser(cur, pick, preview) {
  let root, focusKey = cur, tab = catOf(byKey(cur)), hero3, pvT, locked = false, grid, tabsEl, side, pinsEl, pv, kh;
  const use3d = canister3d.available();
  const cellFor = (s, small) => {
    const art = use3d ? canister3d.spriteClone(s, -0.5) : canImg(s, 'can-img');
    return h(`button.fcell${s.key === cur ? '.cur' : ''}${small ? '.small' : ''}`, { nav: true, 'data-key': s.key, title: `${s.brand} ${s.name}`,
      onclick: () => { if (focusKey === s.key || input.kind === 'touch') lockIn(s.key); else show(s.key); },
      ondblclick: () => lockIn(s.key),
      oncontextmenu: (e) => popAt([[`Lock in ${s.name}`, () => lockIn(s.key)], [isPinned(s.key) ? 'Unpin' : 'Pin it', () => { togglePin(s.key); paintPins(); }]], e) },
      art, small ? null : h('span.fn', {}, s.name.replace(/^(Kodak|Fujifilm|Fujichrome|Fujicolor|Ilford|Agfa|Rollei|Lomography)\s+/i, '')));
  }
  function paintTabs() { tabsEl.replaceChildren(...TABS.map(([k, t]) => h(`button.ftab${k === tab ? '.on' : ''}`, { nav: true, onclick: () => { tab = k; paintGrid(); paintTabs(); } }, t))); }
  function paintGrid(focus) {
    const list = STOCKS.filter((s) => catOf(s) === tab);
    grid.replaceChildren(...list.map((s) => cellFor(s)));
    const start = grid.querySelector(`[data-key="${focusKey}"]`) || grid.querySelector('.fcell');
    if (start) { if (!list.some((s) => s.key === focusKey)) show(start.dataset.key, true); mark(); if (focus) setFocus(start); }
  }
  function paintPins() {
    const P = (SETTINGS.pinned || []).map(byKey);
    pinsEl.replaceChildren(h('span.pl', {}, 'Pinned'), ...(P.length ? P.map((s) => cellFor(s, true)) : [h('span.pe', {}, 'Nothing pinned. Press Menu on a film to pin it.')]));
    mark();
  }
  const mark = () => root.querySelectorAll('.fcell').forEach((e) => { e.classList.toggle('lift', e.dataset.key === focusKey); e.classList.toggle('pinned', isPinned(e.dataset.key)); });
  function statBars(s) {
    const st = STATS[s.key] || {};
    return STAT_ROWS.filter(([, k]) => !(s.mono && (k === 'punch' || k === 'warmth'))).map(([label, k]) => {
      const v = st[k] || 0;
      return h('div.stat', {}, h('span.sn', {}, label), h('span.cells', {}, ...Array.from({ length: 10 }, (_, i) => h(`i${i < v ? '.f' + Math.min(4, Math.floor(i / 2.5)) : ''}`))), h('b.sv', {}, String(v)));
    });
  }
  function show(k, quiet) {
    const same = k === focusKey; focusKey = k;
    const s = byKey(k), look = lookOf(s), bl = BLURBS[k] || {};
    mark();
    if (hero3 && !same) hero3.swap(s);
    side.querySelector('.hbrand').textContent = s.brand;
    side.querySelector('.hname').textContent = s.name;
    side.querySelector('.hclass').textContent = bl.cls || look.word;
    side.querySelector('.hline').textContent = bl.line || s.note || '';
    side.querySelector('.hstats').replaceChildren(...statBars(s));
    side.querySelector('.htags').replaceChildren(h('span.tag', { style: { background: look.colour } }, look.word), h('span.tag', {}, `ISO ${s.iso}`), h('span.tag', {}, s.process), ...(isPinned(k) ? [h('span.tag.pin', {}, '★ Pinned')] : []));
    if (!quiet && !same) input.rumble(0.1, 0, 15);
    if (preview && pv) {
      clearTimeout(pvT); pv.classList.add('busy');
      pvT = setTimeout(async () => { try { await preview(k, pv.querySelector('canvas')); } catch {} if (focusKey === k) { pv.classList.remove('busy'); pv.querySelector('.lbl').textContent = `Your frame in ${s.name}`; } }, 180);
    }
  }
  function lockIn(k) {
    if (locked) return; locked = true; show(k, true);
    root.classList.add('locked'); sfx('click'); input.rumble(0.5, 0.2, 120);
    if (hero3) hero3.lock();
    setTimeout(() => { if (hero3) hero3.stop(); closeOverlay(); pick(k); }, REDUCED ? 60 : 640);
  }
  function randomPick() {
    const list = [...grid.querySelectorAll('.fcell')]; if (!list.length) return;
    let n = 0; const go = () => { const c = list[Math.floor(Math.random() * list.length)]; setFocus(c); show(c.dataset.key, true); if (++n < 7) setTimeout(go, 60 + n * 22); else input.rumble(0.2, 0.1, 40); }; go();
  }
  return {
    noFocus: true,
    mount(el) {
      el.classList.add('full');
      tabsEl = h('div.ftabs'); grid = h('div.fgrid'); pinsEl = h('div.fpins');
      pv = preview ? h('div.fpv.busy', {}, h('canvas'), h('div.lbl', {}, 'Developing a preview…')) : h('div.fpv.blind', {}, h('div.lbl', {}, 'Shooting blind: you’ll see it in the tank.'));
      hero3 = use3d ? canister3d.hero(byKey(cur), 120, 160) : null;
      const stage = h('div.hstage', {}, hero3 ? hero3.canvas : canImg(byKey(cur), 'can-img big'), h('i.spark.s1'), h('i.spark.s2'), h('i.spark.s3'), h('div.floor'));
      side = h('div.fhero', {}, h('div.hbrand'), h('h2.hname'), h('div.hclass'),
        h('div.hrow', {}, stage, h('div.hstats')), h('p.hline'), h('div.htags'),
        h('div.hbot', {}, pv, h('div.hbtns', {}, h('button.btn.go', { nav: true, onclick: () => lockIn(focusKey) }, 'Lock in'), h('button.btn', { nav: true, onclick: () => { togglePin(focusKey); paintPins(); show(focusKey, true); } }, 'Pin'), h('button.btn', { nav: true, onclick: randomPick }, 'Random'))));
      root = h('div.fsel', {}, h('div.fhead', {}, h('h2', {}, 'Choose your film'), tabsEl),
        h('div.fmain', {}, h('div.fleft', {}, grid, pinsEl), side));
      el.append(root);
      paintTabs(); paintGrid(true); paintPins(); show(focusKey, true);
      root.addEventListener('pointerover', (e) => { const c = e.target.closest && e.target.closest('.fcell'); if (c && e.pointerType === 'mouse' && c.dataset.key !== focusKey) show(c.dataset.key); });
      addEventListener('keydown', kh = (e) => { if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && !/INPUT|TEXTAREA/.test(e.target.tagName)) randomPick(); });
    },
    closed() { if (hero3) hero3.stop(); removeEventListener('keydown', kh); },
    hints: () => [['dpad', 'Move', null], ['lb', 'Film type', null], ['a', 'Lock in'], ['menu', 'Pin'], ['view', 'Random'], ['b', 'Back']],
    actions(a) {
      const f = root.querySelector('.fcell.focus');
      if (a === 'lb' || a === 'rb') { const i = TABS.findIndex(([k]) => k === tab); tab = TABS[(i + (a === 'rb' ? 1 : TABS.length - 1)) % TABS.length][0]; paintTabs(); paintGrid(true); input.rumble(0.1, 0, 15); return; }
      if (['up', 'down', 'left', 'right'].includes(a)) { navMove(a); const n = root.querySelector('.fcell.focus'); if (n && n.dataset.key !== focusKey) show(n.dataset.key); return; }
      if (a === 'a') { if (f) lockIn(f.dataset.key); else return false; return; }
      if (a === 'menu') { if (f) { togglePin(f.dataset.key); paintPins(); show(focusKey, true); } return; }
      if (a === 'view') { randomPick(); return; }
      return false;
    },
  };
}
function RollGrid(frames, thumbs, cur, pick) {
  return {
    mount(el) {
      el.append(h('div.sheet.wide', {}, h('h2', {}, 'The roll'), h('p.sub', {}, `${frames.length} frames`),
        h('div.grid', {}, ...frames.map((f, i) => {
          const t = thumbs.get(i);
          const turn = t ? ({ 3: 180, 5: -90, 6: 90 }[t.flip] || 0) + (f.rot || 0) : 0;
          return h(`button.thumb${f.mark === 'skip' ? '.skip' : ''}`, { nav: true, class: i === cur ? 'thumb want' : 'thumb', onclick: () => { closeOverlay(); pick(i); } },
            t && t.url ? h('img', { src: t.url, style: { transform: `translate(-50%,-50%) rotate(${turn}deg)` + (turn % 180 ? ' scale(0.66)' : '') } }) : null,
            h('span.no', {}, i + 1), f.mark ? h('span.mk', {}, f.mark === 'fav' ? '★' : '✕') : null);
        }))));
    },
    hints: () => [['dpad', 'Move', null], ['a', 'Go to frame'], ['b', 'Back']],
  };
}
function SettingsSheet() {
  let root;
  function paint() {
    const f = [...root.querySelectorAll('[data-nav]')].indexOf(root.querySelector('.focus'));
    root.replaceChildren(h('h2', {}, 'Settings'), h('p.sub', {}, INFO.portable ? `Everything lives next to the app, in ${INFO.home}` : `Your rolls are in ${INFO.rolls}. (The app couldn't write next to itself, so it uses your user folder.)`),
      h('div.list', {},
        h('button.item', { nav: true, onclick: () => { SETTINGS.size = SETTINGS.size === 'web' ? 'full' : 'web'; saveSettings(); paint(); } }, 'Developed size', h('span.r', {}, SETTINGS.size === 'web' ? '2048 px, for posting' : 'Full size')),
        h('button.item', { nav: true, onclick: () => { SETTINGS.quality = (SETTINGS.quality || 92) === 92 ? 97 : 92; saveSettings(); paint(); } }, 'JPEG quality', h('span.r', {}, `${SETTINGS.quality || 92}%`)),
        h('button.item', { nav: true, onclick: () => { SETTINGS.fx = SETTINGS.fx === false; fx.enabled(SETTINGS.fx !== false); saveSettings(); if (SETTINGS.fx !== false) { fx.confetti(60); sfx('tada'); } paint(); } }, 'Effects', h('span.r', {}, SETTINGS.fx === false ? 'Chill' : 'FLASHY')),
        h('button.item', { nav: true, onclick: () => { SETTINGS.sounds = !SETTINGS.sounds; saveSettings(); if (SETTINGS.sounds) sfx('click'); paint(); } }, 'Darkroom sounds', h('span.r', {}, SETTINGS.sounds ? 'On' : 'Off')),
        h('button.item', { nav: true, onclick: () => { SETTINGS.scan = { neutral: 'warm', warm: 'cool', cool: 'neutral' }[SETTINGS.scan || 'neutral']; saveSettings(); paint(); } }, 'Shoot blind scan style', h('span.r', {}, { neutral: 'Neutral', warm: 'Warm & soft', cool: 'Cool & crisp' }[SETTINGS.scan || 'neutral'])),
        h('button.item', { nav: true, onclick: () => { SETTINGS.channel = SETTINGS.channel === 'beta' ? 'stable' : 'beta'; SETTINGS.lastUpdateCheck = null; SETTINGS.updateWaiting = null; saveSettings(); paint(); } }, 'Update channel', h('span.r', {}, SETTINGS.channel === 'beta' ? 'Beta (early features)' : 'Stable')),
        h('button.item', { nav: true, onclick: () => api.open(INFO.rolls) }, 'Open the Rolls folder', h('span.r', {}, '↗')),
        h('button.item', { nav: true, onclick: () => api.open(INFO.data) }, 'Open the data folder', h('span.r', {}, '↗'))));
    setFocus(root.querySelectorAll('[data-nav]')[Math.max(0, f)]);
  }
  return { noFocus: true, mount(el) { root = h('div.sheet'); el.append(root); paint(); } };
}
function UpdateSheet() {
  let root;
  const say = (title, sub, ...btns) => { root.replaceChildren(h('h2', {}, title), h('p.sub', {}, sub), ...btns); focusFirst(root); };
  const okBtn = () => h('button.btn', { nav: true, onclick: () => closeOverlay() }, 'OK');
  async function install(u) {
    let off = api.onProgress((p) => { if (p.what === 'update') { bar.style.width = `${p.of ? Math.round(p.done / p.of * 100) : 50}%`; txt.textContent = `${p.name ? p.name + ': ' : ''}${(p.done / 1048576).toFixed(0)} of ${(p.of / 1048576).toFixed(0)} MB`; } });
    const bar = h('i'), txt = h('p.sub', {}, 'Starting\u2026');
    root.replaceChildren(h('h2', {}, `Downloading ${u.latest}`), h('div.bar', {}, bar), txt);
    try {
      await api.downloadUpdate(u.asset);
      off();
      say(`${u.latest} is ready`, 'Larproom will close, swap in the new version, and open again. Your rolls and settings stay as they are.',
        h('div.row3', { style: { gridTemplateColumns: '1fr 1fr', padding: 0 } },
          h('button.btn.primary', { nav: true, onclick: () => { say('Updating\u2026', 'See you in a second.'); api.installUpdate().catch((e) => say('Couldn\u2019t install', e.message, okBtn())); } }, 'Restart now'),
          h('button.btn', { nav: true, onclick: () => closeOverlay() }, 'Later')));
    } catch (e) { off(); say('Download stopped', e.message, okBtn()); }
  }
  return {
    mount(el) {
      root = h('div.sheet', {}, h('h2', {}, 'Updates'), h('p.sub', {}, `You have version ${INFO.version}. Looking for a newer one\u2026`));
      el.append(root);
      api.checkUpdate(SETTINGS.channel || 'stable').then((u) => {
        if (!u.latest || !u.newer) return say('You\u2019re up to date', `Version ${u.current} is the latest.`, okBtn());
        const notes = u.notes ? h('div', { style: { whiteSpace: 'pre-wrap', color: 'var(--dim)', fontSize: '14px', maxHeight: '30vh', overflow: 'auto', margin: '0 0 14px' } }, u.notes.slice(0, 1500)) : null;
        if (u.canInstall) {
          root.replaceChildren(h('h2', {}, `Version ${u.latest} is out`), h('p.sub', {}, `You have ${u.current}.`), notes,
            h('div.row3', { style: { gridTemplateColumns: '1fr 1fr', padding: 0 } },
              h('button.btn.primary', { nav: true, onclick: () => install(u) }, 'Download and install'),
              h('button.btn', { nav: true, onclick: () => closeOverlay() }, 'Not now')));
          focusFirst(root);
        } else {
          say(`Version ${u.latest} is out`, INFO.platform === 'darwin'
            ? 'This copy can\u2019t update itself: macOS is running it from a locked spot (that happens when it\u2019s opened straight from Downloads). Move Larproom into a folder of its own, open it from there, and updates will install themselves. Or get it from the release page.'
            : 'Get it from the release page and put it in place of this one. Your Rolls and data folders stay as they are.',
          h('button.btn.primary', { nav: true, onclick: () => api.openExternal(u.url) }, 'Open the release page'));
        }
      }).catch((e) => say('Couldn\u2019t check', `No answer from GitHub (${e.message}). Are you online?`, okBtn()));
    },
  };
}
// a quiet look for updates once a day, on launch
async function quietCheck() {
  const day = new Date().toDateString();
  if (SETTINGS.lastUpdateCheck === day) { if (SETTINGS.updateWaiting) markUpdate(SETTINGS.updateWaiting); return; }
  try {
    const u = await api.checkUpdate(SETTINGS.channel || 'stable');
    SETTINGS.lastUpdateCheck = day;
    SETTINGS.updateWaiting = u.newer ? u.latest : null;
    saveSettings();
    if (u.newer) { markUpdate(u.latest); toast(`Larproom ${u.latest} is out. Home \u2192 Updates to install it.`, 5000); }
  } catch {}
}
function markUpdate(v) {
  if (v && v.localeCompare(INFO.version, undefined, { numeric: true }) <= 0) { SETTINGS.updateWaiting = null; return; }
  const b = [...document.querySelectorAll('.home .btn')].find((x) => x.textContent.startsWith('Updates'));
  if (b) b.textContent = 'Update \u25CF';
}
function CreditsSheet() {
  const link = (t, u) => h('a', { href: '#', onclick: (e) => { e.preventDefault(); api.openExternal(u); } }, t);
  return {
    mount(el) {
      el.append(h('div.sheet.credits', {}, h('h2', {}, 'Credits'),
        h('p', {}, 'Larproom by Willy.G5. Version ', INFO.version, '. Free software under the GNU GPL v2: ', link('source on GitHub', 'https://github.com/utvugrusty/larproom'), '.'),
        h('p', {}, 'The film stocks, their colour tables and the darkroom’s maths (exposure, halation, grain) come from ', link('M-Film', 'https://github.com/HNGSeries/mfilm-canon-film-simulation'), ', film simulation for Canon cameras on Magic Lantern, GPL v2.'),
        h('p', {}, 'Colour for many stocks comes from ', link('spektrafilm', 'https://github.com/andreavolpato/spektrafilm'), ' by Andrea Volpato, and from Pat David’s ', link('film emulation LUTs', 'https://github.com/patdavid/Film-Luts'), ', both under CC BY-SA 4.0.'),
        h('p', {}, 'RAW files are read with ', link('LibRaw', 'https://www.libraw.org'), ' (LGPL 2.1 / CDDL), through ', link('libraw-wasm', 'https://github.com/ybouane/LibRaw-Wasm'), '.'),
        h('p', {}, 'The pixel look uses the fonts ', link('Press Start 2P', 'https://fonts.google.com/specimen/Press+Start+2P'), ' and ', link('Pixelify Sans', 'https://fonts.google.com/specimen/Pixelify+Sans'), ' (SIL Open Font License), and the 3D canisters are drawn with ', link('three.js', 'https://threejs.org'), ' (MIT).'),
        h('p', {}, 'Film names are the trademarks of their makers and are used only to say which film a look is modelled on. Larproom is not connected with Kodak, Fujifilm, Ilford, CineStill or any film maker.'),
        h('button.btn', { nav: true, onclick: () => closeOverlay() }, 'Close')));
    },
  };
}

// ---------- LARPLAB: load the film
// little chiptune sounds, made on the spot
let AC;
function tones(seq, type = 'square', vol = 0.06) {
  const t0 = AC.currentTime;
  for (const [f, at, dur, f2] of seq) {
    const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0 + at);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + at + dur);
    g.gain.setValueAtTime(vol, t0 + at); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
    o.connect(g); g.connect(AC.destination); o.start(t0 + at); o.stop(t0 + at + dur + 0.02);
  }
}
function noise(dur, from, to, vol = 0.1, type = 'lowpass') {
  const t = AC.currentTime, n = AC.createBuffer(1, Math.ceil(AC.sampleRate * dur), AC.sampleRate), d = n.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = AC.createBufferSource(); src.buffer = n; const f = AC.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = AC.createGain(); g.gain.value = vol; src.connect(f); f.connect(g); g.connect(AC.destination); src.start(t);
}
let lastTick = 0;
function sfx(kind, arg = 0) {
  if (!SETTINGS.sounds) return;
  try {
    AC = AC || new AudioContext();
    const t = AC.currentTime, g = AC.createGain(); g.connect(AC.destination);
    switch (kind) {
      case 'click': { const o = AC.createOscillator(); o.type = 'square'; o.frequency.value = 1800; o.connect(g);
        g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03); o.start(t); o.stop(t + 0.04); break; }
      case 'slosh': { noise(0.6, 500, 1400, 0.12); break; }
      case 'ding': { const o = AC.createOscillator(); o.type = 'sine'; o.frequency.value = 1320; o.connect(g);
        g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2); o.start(t); o.stop(t + 1.3); break; }
      case 'pick': tones([[660, 0, 0.09], [880, 0.07, 0.09], [1320, 0.14, 0.18]]); break;
      case 'reject': tones([[330, 0, 0.1, 200], [180, 0.09, 0.2, 90]], 'sawtooth', 0.05); break;
      case 'level': tones([[523, 0, 0.12], [659, 0.1, 0.12], [784, 0.2, 0.12], [1047, 0.3, 0.12], [784, 0.42, 0.1], [1047, 0.5, 0.35]], 'square', 0.07); break;
      case 'coin': tones([[988, 0, 0.06], [1319 * (1 + arg * 0.04), 0.06, 0.28]], 'square', 0.05); break;
      case 'whoosh': noise(0.28, 400, 4000, 0.09, 'bandpass'); break;
      case 'stamp': tones([[140, 0, 0.18, 45]], 'sine', 0.22); noise(0.12, 2000, 200, 0.12); break;
      case 'count': tones([[440, 0, 0.12]], 'square', 0.07); break;
      case 'go': tones([[880, 0, 0.35], [1320, 0.05, 0.3]], 'square', 0.07); break;
      case 'snip': noise(0.09, 6000, 1500, 0.14, 'highpass'); tones([[1500, 0, 0.05, 700]], 'square', 0.04); break;
      case 'tick': { const n = performance.now(); if (n - lastTick < 45) break; lastTick = n; tones([[500 + arg * 700, 0, 0.04]], 'triangle', 0.045); break; }
      case 'tada': tones([[523, 0, 0.1], [523, 0.12, 0.1], [523, 0.24, 0.1], [698, 0.36, 0.45]], 'square', 0.07); break;
    }
  } catch {}
}
window.__sfx = sfx;

// ---------- DARKROOM: one strip, from the canister to the prints
function Darkroom(dir, roll) {
  roll.mode = 'larp';
  roll.stock = roll.stock || SETTINGS.larpStock || 'portra400';
  if (roll.push == null) roll.push = 0;
  let s = byKey(roll.stock);
  const frames = roll.frames || [];
  const scans = new Map(), thumbs = [], devd = new Set();
  let saveT;
  const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(() => api.saveRoll(dir, roll), 400); };
  const marks = () => Object.fromEntries(frames.map((f, i) => [i, { rating: 0, keep: !!f.keep, cut: !!f.cut }]));
  const counts = () => ({ kept: frames.filter((f) => f.keep && !f.cut).length, cut: frames.filter((f) => f.cut).length });
  const isDev = (i) => !!roll.developed || devd.has(i);
  async function loadBitmap(i) {
    const bytes = await api.readFile(`${dir}${SEP}.scans${SEP}${String(i + 1).padStart(4, '0')}.jpg`);
    return createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  }
  async function loadScan(i) {
    if (scans.has(i)) { const c = scans.get(i); scans.delete(i); scans.set(i, c); return c; }
    const bm = await loadBitmap(i);
    const c = new OffscreenCanvas(bm.width, bm.height); c.getContext('2d').drawImage(bm, 0, 0); bm.close();
    scans.set(i, c);
    while (scans.size > 14) scans.delete(scans.keys().next().value);
    return c;
  }
  async function loadThumb(i) {
    if (thumbs[i]) return thumbs[i];
    const bm = await loadBitmap(i);
    const k = Math.min(1, 520 / Math.max(bm.width, bm.height));
    const c = new OffscreenCanvas(Math.max(1, Math.round(bm.width * k)), Math.max(1, Math.round(bm.height * k)));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bm, 0, 0, c.width, c.height); bm.close();
    return (thumbs[i] = c);
  }
  // the camera sits at a different place for each step; the strip never changes
  const STAGES = [['film', 'Film', 'develop'], ['develop', 'Develop', 'develop'], ['cull', 'Cull', 'cull'], ['export', 'Export', 'print']];
  const SHEETS = [['all', 'Every frame'], ['keep', 'Keepers only'], ['none', 'None']];
  const FRAMES = [['keep', 'Keepers'], ['cut', 'Cut frames'], ['all', 'Every frame'], ['none', 'None']];
  let st, stageI = roll.developed ? 2 : 0, running = false, busy = false, onKey;
  let sheetI = 0, framesI = frames.some((f) => f.keep && !f.cut) ? 0 : 2;
  let rail, infoEl, filmBox, cullBox, exportBox, devNote, keepBtn, cutBtn, note, scrub, thumbEl, fillEl, tickEl, tickDirty = true, canWrap;
  const stageName = () => STAGES[stageI][0];
  const dark = (() => { const c = new OffscreenCanvas(520, 347), g = c.getContext('2d'); g.fillStyle = '#15110d'; g.fillRect(0, 0, 520, 347); return c; })();
  const domCanvas = (c) => { const cv = h('canvas', { width: c.width, height: c.height }); cv.getContext('2d').drawImage(c, 0, 0); return cv; };
  async function cell(i, hi) {
    if (!isDev(i)) return domCanvas(render.stripFrame(dark, i, s, { push: roll.push, hole: true }));   // exposed, but nothing to see yet
    let src;
    if (hi) {
      const c = await loadScan(i), k = 840 / Math.max(c.width, c.height);
      src = c;
      if (k < 1) { src = new OffscreenCanvas(Math.round(c.width * k), Math.round(c.height * k)); src.getContext('2d').drawImage(c, 0, 0, src.width, src.height); }
    } else src = await loadThumb(i).catch(() => new OffscreenCanvas(520, 347));
    return domCanvas(render.stripFrame(src, i, s, { push: roll.push, hole: true, marks: { [i]: marks()[i] } }));
  }
  const blank = (kind) => domCanvas(render.stripFrame(new OffscreenCanvas(520, 347), 0, s, { hole: true, blank: true, tail: kind === 'tail' }));
  const idsOf = (kind) => frames.map((f, i) => i).filter((i) => (kind === 'keep' ? frames[i].keep && !frames[i].cut : kind === 'cut' ? frames[i].cut : kind === 'all'));
  const frameIds = () => idsOf(FRAMES[framesI][0]), sheetIds = () => idsOf(SHEETS[sheetI][0]);
  function decorate(i, el) {
    if (i < 0 || i >= frames.length) return;
    el.classList.toggle('isCut', !!frames[i].cut);
    const on = stageName() === 'export';
    const inn = on && frameIds().includes(i);
    el.classList.toggle('out', on && !inn); el.classList.toggle('pin', inn);
  }
  const decorateAll = () => st.each(decorate);
  const redrawAll = () => st.each((i) => st.redraw(i));
  let reT; const redrawSoon = () => { clearTimeout(reT); reT = setTimeout(redrawAll, 150); };
  let hero3 = null;
  function paintCan() {
    if (canister3d.available()) {
      if (!hero3) { hero3 = canister3d.hero(s, 96, 128); canWrap.replaceChildren(hero3.canvas); } else hero3.swap(s);
    } else canWrap.replaceChildren(canImg(s, 'can-img'));
  }
  const seg = (list, cur, set) => list.map(([, t], i) => h(`button.seg${i === cur ? '.on' : ''}`, { onclick: () => set(i) }, t));
  function paintFilm() {
    const n = frames.length;
    filmBox.querySelector('.fbrand').textContent = s.brand;
    filmBox.querySelector('.fname').textContent = s.name;
    filmBox.querySelector('.fnote').textContent = `${s.note} · ISO ${s.iso} · ${s.process}`;
    filmBox.querySelector('.pv').textContent = fmtPush(roll.push);
    filmBox.querySelector('.dv').textContent = roll.date ? 'On' : 'Off';
    filmBox.querySelector('.fcount').textContent = `${n} exposure${n === 1 ? '' : 's'} on the roll. You won’t see them until they’re developed.`;
    setTop(['Darkroom', roll.name, `${s.short}${roll.push ? ' ' + fmtPush(roll.push) : ''}`]);
  }
  function setStock(k) {
    if (running || roll.developed || k === roll.stock) return;
    roll.stock = k; s = byKey(k); SETTINGS.larpStock = k; saveSettings(); saveSoon();
    paintCan(); paintFilm(); redrawSoon(); input.rumble(0.18, 0, 25); sfx('click');
  }
  const stepStock = (d) => { const i = STOCKS.findIndex((x) => x.key === roll.stock); setStock(STOCKS[(i + d + STOCKS.length) % STOCKS.length].key); };
  function setPush(v) { v = clamp(v, -2, 3); if (running || roll.developed || v === roll.push) return; roll.push = v; saveSoon(); paintFilm(); redrawSoon(); sfx('click'); input.rumble(0.1, 0, 20); }
  function toggleDate() { if (running || roll.developed) return; roll.date = !roll.date; saveSoon(); paintFilm(); sfx('click'); }
  function sync() {
    const f = frames[st.index], c = counts();
    if (keepBtn) {
      keepBtn.classList.toggle('on', !!f.keep); keepBtn.disabled = !!f.cut;
      cutBtn.textContent = f.cut ? 'Tape it back' : 'Cut it'; cutBtn.classList.toggle('taped', !!f.cut);
      note.textContent = `${frames.length - c.cut} on the strip · ${c.kept} kept · ${c.cut} cut`;
    }
    infoEl.textContent = `Frame ${st.index + 1} of ${frames.length}`;
    if (exportBox) {
      exportBox.querySelector('.esheet').replaceChildren(...seg(SHEETS, sheetI, (i) => { sheetI = i; sync(); }));
      exportBox.querySelector('.eframes').replaceChildren(...seg(FRAMES, framesI, (i) => { framesI = i; decorateAll(); sync(); }));
      const nf = frameIds().length, ns = sheetIds().length;
      const bits = [nf ? `${nf} frame${nf === 1 ? '' : 's'}` : null, ns ? `a contact sheet of ${ns}` : null].filter(Boolean);
      exportBox.querySelector('.esum').textContent = bits.length ? `Exporting ${bits.join(' and ')}` : 'Nothing picked yet';
      exportBox.querySelector('.go').disabled = !bits.length;
    }
    if (scrub) {
      const at = frames.length > 1 ? st.pos / (frames.length - 1) : 0;
      thumbEl.style.left = fillEl.style.width = `${Math.max(0, Math.min(1, at)) * 100}%`;
      if (tickDirty) { tickDirty = false; tickEl.replaceChildren(...frames.map((fr, i) => (fr.cut || fr.keep ? h(`i.${fr.cut ? 'c' : 'k'}`, { style: { left: `${frames.length > 1 ? i / (frames.length - 1) * 100 : 0}%` } }) : null)).filter(Boolean)); }
    }
    const dev = !!roll.developed;
    rail.querySelectorAll('button').forEach((b, i) => { b.classList.toggle('on', i === stageI); b.classList.toggle('done', dev ? i < 2 : i < stageI); b.disabled = running || (dev ? i < 2 : i > 0); });
    rail.parentNode.dataset.stage = stageName();
    filmBox.classList.toggle('on', stageName() === 'film'); devNote.classList.toggle('on', stageName() === 'develop');
    cullBox.classList.toggle('on', stageName() === 'cull'); exportBox.classList.toggle('on', stageName() === 'export');
    scrub && scrub.classList.toggle('hide', !dev);
  }
  function setStage(i, force) {
    i = Math.max(0, Math.min(STAGES.length - 1, i)); if (i === stageI) return;
    if (!force && (running || (roll.developed ? i < 2 : i > 0))) return;
    stageI = i; st.setStage(STAGES[i][2]);
    decorateAll(); sync(); paintHints();
    sfx('click'); input.rumble(0.1, 0, 20);
  }
  function keeper() {
    const i = st.index, f = frames[i]; if (f.cut || busy || !roll.developed) return;
    tickDirty = true; f.keep = !f.keep; if (!f.keep) delete f.keep;
    saveSoon(); input.rumble(0.12, 0, 25); st.redraw(i); sync();
    const e = st.slot(i);
    if (f.keep) { sfx('stamp'); if (e) { const r = e.getBoundingClientRect(); fx.stars(r.left + r.width / 2, r.top + r.height / 2, 34); fx.pop(r.left + r.width / 2, r.top + r.height / 2, 'KEEP!', '#ffd166', 28); } fx.shake(4, 220); fx.flash('#ffd16655', 200); xpAt(3, e); if (XP.count('keeps') === 10) XP.unlock('keeper10'); }
    else { sfx('click'); fx.wiggle(e, 'wiggle'); }
  }
  function nextUncut(from) { for (let d = 1; d < frames.length; d++) { const j = from + d; if (j < frames.length && !frames[j].cut) return j; } return from; }
  function cutIt() {
    const i = st.index, f = frames[i]; if (busy || !roll.developed) return;
    if (f.cut) { tickDirty = true; delete f.cut; saveSoon(); st.redraw(i).then(() => decorate(i, st.slot(i))); sync(); sfx('click'); return; }
    busy = true;
    const e = st.slot(i);
    tickDirty = true; f.cut = true; delete f.keep; saveSoon();
    e.append(h('div.snip', {}, h('i.scis'), h('i.cutline.l'), h('i.cutline.r')));
    e.classList.add(REDUCED ? 'dropped' : 'cutting'); sfx('snip'); input.rumble(0.35, 0.1, 160);
    { const r = e.getBoundingClientRect(); fx.pop(r.left + r.width / 2, r.top + r.height / 2, 'SNIP!', '#ff6b6b', 26); setTimeout(() => { fx.poof(r.left + r.width / 2, r.top + r.height * 0.8); fx.shake(5, 260); sfx('reject'); }, 450); }
    setTimeout(() => {
      e.classList.remove('cutting', 'dropped'); e.querySelector('.snip')?.remove();
      st.redraw(i).then(() => { busy = false; decorate(i, e); const n = nextUncut(i); if (n !== i) st.to(n); sync(); });
    }, REDUCED ? 0 : 700);
  }
  // the ritual: the strip moves through the tank and each frame comes up as it is done. It only takes as long as the work does.
  async function develop() {
    if (running || roll.developed || !frames.length) return;
    running = true; setStage(1, true); st.to(0);
    const n = frames.length, pace = REDUCED ? 0 : Math.min(260, 2600 / n);
    if (!REDUCED && SETTINGS.fx !== false) {   // 3, 2, 1, lights out
      for (const c of ['3', '2', '1']) { fx.banner(c, 'lights out', '#ff6b6b'); sfx('count'); input.rumble(0.2, 0, 60); await new Promise((rs) => setTimeout(rs, 520)); }
      fx.banner('DEVELOP!', '', '#ffd166'); sfx('go'); fx.flash('#ff2a2a66', 500); fx.shake(6, 300);
    }
    const safe = h('div.safelight'); document.body.append(safe);
    sfx('slosh'); input.rumble(0.55, 0.35, 420);
    try {
      for (let i = 0; i < n; i++) {
        const f = frames[i], t0 = performance.now();
        devNote.textContent = `Developing ${i + 1} of ${n}`;
        const r = await lab.developPreview(framePath(dir, f), roll, f, s);
        f.autoEV = Math.round(r.ev * 100) / 100;
        f.taken = r.meta.timestamp && +r.meta.timestamp > 0 ? +r.meta.timestamp : f.time;
        const c = render.shape(lab.toCanvas(r), 0, 'orig');
        if (roll.date) render.stamp(c, f.taken);
        await api.writeFile(`${dir}${SEP}.scans${SEP}${String(i + 1).padStart(4, '0')}.jpg`, await render.jpeg(c, 0.9));
        devd.add(i); thumbs[i] = null; scans.delete(i);
        await st.redraw(i, true); st.to(i);
        const e = st.slot(i); if (e) { replay(e, 'frin'); const r = e.getBoundingClientRect(); fx.stars(r.left + r.width / 2, r.top + r.height / 2, 14); fx.pop(r.left + r.width / 2, r.top + 10, `#${i + 1}`, '#fff3c4', 16); }
        fx.flash('#ffffff33', 160); sfx('coin', i); input.rumble(0.12, 0, 30);
        const left = pace - (performance.now() - t0); if (left > 0) await new Promise((rs) => setTimeout(rs, left));
      }
      roll.developed = true; roll.developedAt = Date.now();
      await api.saveRoll(dir, roll);
      devNote.textContent = 'Developed.'; sfx('ding'); input.rumble(0.3, 0.6, 160); safe.remove();
      fx.confetti(200); fx.banner('DEVELOPED!', `${n} frame${n === 1 ? '' : 's'} in the can`, '#ffd166'); sfx('tada'); XP.award(20 + n * 2, 'DEVELOPED', innerWidth / 2, innerHeight * 0.6); XP.unlock('firstDevelop');
      await new Promise((rs) => setTimeout(rs, REDUCED ? 100 : 700));
      running = false; tickDirty = true; setStage(2, true); st.to(0);
    } catch (e) {
      safe.remove(); running = false; setStage(0, true); toast('The lab stopped: ' + e.message, 6000);
    }
  }
  async function exportRoll(fIds, sIds) {
    const out = `${dir}${SEP}Developed`;
    const prog = openOverlay(RollProgress('print', ''));
    try {
      let done = 0;
      const total = fIds.length + (sIds.length ? 1 : 0);
      if (fIds.length) {
        const t0 = performance.now();
        await lab.runLanes(fIds.map((i) => [frames[i], i]), async ([f, i], lane) => {
          const r = await lab.developFull(framePath(dir, f), roll, f, s, {}, lane);
          let c = render.finish(lab.toCanvas(r), f, i, { ...roll, border: 'strip' }, s, roll.date ? f.taken || f.time : null);
          c = sized(c);
          await api.writeFile(`${out}${SEP}${roll.name} - ${String(i + 1).padStart(2, '0')}.jpg`, await render.jpeg(c, (SETTINGS.quality || 92) / 100));
          done++;
          prog.set(done / total, `${done} of ${fIds.length} frames${eta(t0, done, fIds.length)}`);
        });
      }
      if (sIds.length) {
        prog.set(done / total, 'Contact sheet');
        const mk = Object.fromEntries(sIds.map((i) => [i, { rating: 0, keep: !!frames[i].keep && !frames[i].cut }]));
        const sheets = await render.contactSheets(frames.length, (i) => { prog.set((done + 0.3) / total, 'Contact sheet'); return loadScan(i); }, s, roll, frames, 4200, { only: sIds, marks: mk });
        for (let k = 0; k < sheets.length; k++) {
          const nm = `${roll.name} - Contact sheet${sheets.length > 1 ? ' ' + (k + 1) : ''}`;
          await api.writeFile(`${out}${SEP}${nm}.jpg`, await render.jpeg(sheets[k].small, 0.92));
          await api.writeFile(`${out}${SEP}${nm} (archive).jpg`, await render.jpeg(sheets[k].big, 0.9));
          sheets[k].big.width = sheets[k].big.height = 1;
        }
        prog.set(1);
      }
      closeOverlay();
      fx.confetti(220); fx.banner('PRINTED!', 'fresh off the enlarger', '#7bffb0'); sfx('tada'); XP.award(20, 'PRINT', innerWidth / 2, innerHeight / 2); XP.unlock('firstExport');
      openOverlay(Confirm('Exported', `Your prints are in ${roll.name}/Developed.`, 'Show the folder', () => api.open(out), 'Done'));
    } catch (e) { closeOverlay(); toast('Export stopped: ' + e.message, 6000); }
  }
  function doExport() {
    const f = frameIds(), c = sheetIds();
    if (!f.length && !c.length) { toast('Pick what to export first.'); return; }
    exportRoll(f, c);
  }
  const openShelf = () => { if (!running && !roll.developed) openOverlay(StockBrowser(roll.stock, setStock)); };
  const stepper = (d) => h('button.stp', { onclick: () => setPush(roll.push + d) }, d < 0 ? '−' : '+');
  return {
    larp: true, title: ['Darkroom', roll.name, `${s.short}${roll.push ? ' ' + fmtPush(roll.push) : ''}`],
    mount(root) {
      canWrap = h('div.canwrap');
      st = createStrip({
        n: frames.length, leader: 2, tail: true, start: 0, stage: STAGES[stageI][2], cell, blank,
        canister: () => { paintCan(); return canWrap; },
        onSlot: (i, el) => decorate(i, el),
        onIndex: () => sync(), onFrame: () => { if (scrub) sync(); },
        onTap: (i, centred) => { if (centred && stageName() === 'cull') keeper(); else st.to(i); },
      });
      rail = h('div.srail', {}, ...STAGES.map(([k, name], i) => h('button', { onclick: () => setStage(i) }, name, h('kbd', {}, i + 1))));
      infoEl = h('div.sinfo');
      filmBox = h('div.sfilm', {},
        h('div.fleft', {}, h('div.fhead', {}, h('div.fbrand'), h('div.fname'), h('div.fnote')), h('div.fcount')),
        h('div.frs', {},
          h('div.fprow', {}, h('span', {}, 'Film'), h('button.btn', { onclick: openShelf }, 'Change film…')),
          h('div.fprow', {}, h('span', {}, 'Develop at'), h('span.stepper', {}, stepper(-1), h('b.pv'), stepper(1))),
          h('div.fprow', {}, h('span', {}, 'Date stamp'), h('button.btn', { onclick: toggleDate }, h('b.dv'))),
          h('button.btn.primary.go', { onclick: develop }, 'Develop')));
      devNote = h('div.sdev', {}, 'Developing…');
      keepBtn = h('button.btn.keepbtn', { onclick: keeper }, h('span.tk', {}, '✓'), 'Keeper');
      cutBtn = h('button.btn.cutbtn', { onclick: cutIt }, 'Cut it');
      note = h('div.cullnote');
      cullBox = h('div.scull', {}, h('div.racts', {}, keepBtn, cutBtn), note);
      exportBox = h('div.sexport', {},
        h('div.ecols', {}, h('div', {}, h('div.elabel', {}, 'Contact sheet'), h('div.segs.esheet')), h('div', {}, h('div.elabel', {}, 'Single frames'), h('div.segs.eframes'))),
        h('div.esum'),
        h('button.btn.primary.go', { onclick: doExport }, 'Export'));
      if (frames.length > 1) {
        thumbEl = h('i.rthumb'); fillEl = h('i.rfill'); tickEl = h('div.rticks');
        const at = (e, bar) => { const r = bar.getBoundingClientRect(); return Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (frames.length - 1)); };
        const bar = h('div.rbar', {}, fillEl, tickEl, thumbEl);
        let down = false;
        bar.addEventListener('pointerdown', (e) => { down = true; bar.setPointerCapture(e.pointerId); st.to(at(e, bar)); });
        bar.addEventListener('pointermove', (e) => { if (down) st.to(at(e, bar)); });
        bar.addEventListener('pointerup', () => { down = false; });
        scrub = h('div.rscrub.sscrub', {}, bar);
      }
      root.append(h('div.sv', {}, st.el, rail, infoEl, filmBox, devNote, cullBox, exportBox, scrub));
      paintFilm(); sync(); paintHints();
      onKey = (e) => {
        if (stack.length || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.metaKey || e.ctrlKey) return;
        const k = e.key.toLowerCase();
        if (stageName() === 'cull') { if (k === 'k') keeper(); else if (k === 'x') cutIt(); }
        else if (stageName() === 'film') { if (k === 'd') toggleDate(); else if (k === '[') setPush(roll.push - 1); else if (k === ']') setPush(roll.push + 1); }
      };
      addEventListener('keydown', onKey);
    },
    closed() { removeEventListener('keydown', onKey); clearTimeout(reT); if (hero3) hero3.stop(); if (st) st.destroy(); clearTimeout(saveT); api.saveRoll(dir, roll); },
    hints: () => {
      const id = stageName();
      if (id === 'film') return [['leftright', 'Along the strip', null], ['updown', 'Push / pull', null], ['bumpers', 'Film', null], ['x', 'Date stamp'], ['a', 'Develop'], ['menu', 'Menu'], ['b', 'Home']];
      if (id === 'develop') return [['dpad', 'Developing…', null]];
      if (id === 'cull') return [['dpad', 'Along the strip', null], ['a', 'Keeper'], ['x', 'Cut'], ['rb', 'Export'], ['menu', 'Menu'], ['b', 'Home']];
      return [['leftright', 'Along the strip', null], ['updown', 'Single frames', null], ['x', 'Contact sheet'], ['a', 'Export'], ['lb', 'Back to cull'], ['menu', 'Menu'], ['b', 'Home']];
    },
    actions(a, v) {
      const id = stageName();
      if (a === 'left') { st.jog(-1); return true; }
      if (a === 'right') { st.jog(1); return true; }
      if (running) return a === 'menu' ? false : true;
      if (a === 'lb' || a === 'rb') {
        if (id === 'film') stepStock(a === 'rb' ? 1 : -1); else setStage(stageI + (a === 'rb' ? 1 : -1));
        return true;
      }
      if (a === 'up' || a === 'down') {
        const d = a === 'up' ? 1 : -1;
        if (id === 'film') setPush(roll.push + d);
        else if (id === 'export') { framesI = (framesI + (a === 'down' ? 1 : -1) + FRAMES.length) % FRAMES.length; decorateAll(); sync(); sfx('click'); }
        return true;
      }
      if (a === 'a') { if (id === 'film') develop(); else if (id === 'cull') keeper(); else if (id === 'export') doExport(); return true; }
      if (a === 'peek') {
        if (v === true) { if (id === 'film') toggleDate(); else if (id === 'cull') cutIt(); else if (id === 'export') { sheetI = (sheetI + 1) % SHEETS.length; sync(); sfx('click'); } }
        return true;
      }
      if (a === 'b') { go(DarkroomHome()); return true; }
      if (a === 'menu') {
        openOverlay(Menu(roll.name, [
          ...(!roll.developed ? [['Choose a film…', openShelf], ['Develop the roll', develop]] : [['Cull the roll', () => setStage(2)], ['Export…', () => setStage(3)]]),
          ['Home', () => go(DarkroomHome())],
          [`Delete ${roll.name}…`, () => deleteRoll(dir, roll, () => go(DarkroomHome()))],
        ]));
        return true;
      }
      return false;
    },
    cmd(id) {
      if (id === 'export') { if (roll.developed) setStage(3); else toast('Develop the roll first.'); return; }
      if (id === 'delete') return deleteRoll(dir, roll, () => go(DarkroomHome()));
      return false;
    },
    back: () => { if (!running) go(DarkroomHome()); },
  };
}

// ---------- the menu bar
function menuCmd(id) {
  if (current && current.cmd && current.cmd(id) !== false) return;
  const fresh = () => { while (stack.length) closeOverlay(); };
  ({
    credits: () => { fresh(); openOverlay(CreditsSheet()); },
    updates: () => { fresh(); openOverlay(UpdateSheet()); },
    settings: () => { fresh(); openOverlay(SettingsSheet()); },
    controls: () => { fresh(); openOverlay(ControlsSheet()); },
    undo: () => {}, redo: () => {}, 'copy-settings': () => {}, 'paste-settings': () => {},
    'new-edit': () => go(Importer({ side: 'album' })),
    'new-blind': () => go(Importer({ side: 'larp' })),
    home: () => go(Home()),
    'rolls-folder': () => api.open(INFO.rolls),
    delete: () => route('del'),
    roll: () => route('view'),
    export: () => toast('Open a roll first, then develop or print it.'),
    fridge: () => toast('The film shelf is on the Edit side.'),
  }[id] || (() => {}))();
}
function ControlsSheet() {
  const rows = [['Choose / back', 'A / B', 'Enter / Esc', 'Click'], ['Move', 'D-pad', 'Arrows', 'Hover'], ['Menu for a thing', '☰', 'M', 'Right-click or ⋯'],
    ['Delete roll', '☰ → Delete', 'Delete', 'Right-click → Delete'], ['Frame', 'D-pad ← →', '← →', 'Click a frame'], ['Film', 'LB / RB', 'Q / E', 'Click a film'],
    ['Adjust', 'LT / RT', 'Z / C', 'Drag a slider'], ['Context wheel', 'Hold Y', 'Tab', 'Tab'], ['See the original', 'Hold X', 'Hold Space', 'Hold Original'], ['Zoom', 'R3', 'F', 'Double-click']];
  return {
    mount(el) {
      el.append(h('div.sheet.wide', {}, h('h2', {}, 'Controls'), h('p.sub', {}, 'Everything works with a controller, a keyboard, a mouse or touch. Shortcuts are listed in the menu bar too.'),
        h('table.controls', {}, h('tr', {}, ...['', 'Controller', 'Keyboard', 'Mouse'].map((t) => h('th', {}, t))),
          ...rows.map((r) => h('tr', {}, ...r.map((t, i) => h(i ? 'td' : 'th', {}, t)))))));
    },
  };
}

// ---------- start
dispatch = (a, v) => {
  // hints are buttons: send them through the same path as the controller
  const ov = stack[stack.length - 1];
  if (a === 'b' && !ov && current.back) return current.back();
  if (a === 'b' && ov) return closeOverlay();
  inputAction(a, v);
};
let inputAction;
(async () => {
  api.onMenu((id) => menuCmd(id));
  INFO = await api.info();
  SEP = INFO.platform === 'win32' ? '\\' : '/';
  SETTINGS = await api.getSettings();
  STOCKS = await lab.loadStocks();
  if (SETTINGS.sounds === undefined) { SETTINGS.sounds = true; saveSettings(); }
  fx.enabled(SETTINGS.fx !== false); fx.init();
  XP = fx.createXP(() => SETTINGS, saveSettings, paintHud);
  COMBO = fx.createCombo((n) => { xpAt(2 + n / 5, null, 'COMBO'); sfx('level'); if (n >= 10) XP.unlock('combo10'); });
  try { STATS = await (await fetch('films/stats.json')).json(); BLURBS = await (await fetch('films/blurbs.json')).json(); } catch {}
  try { await Promise.all(['28px "Pixel Head"', '12px "Pixel Body"'].map((f) => document.fonts.load(f))); } catch {}
  inputAction = (a, v) => {
    const ov = stack[stack.length - 1];
    if (ov) { if (ov.actions && ov.actions(a, v) !== false) return; if (a === 'a') navPress(); return; }
    if (current.actions && current.actions(a, v) !== false) return;
    if (a === 'a') navPress();
  };
  document.body.classList.toggle('compact', innerWidth <= 1280);
  go(Home());
  quietCheck();
})();
