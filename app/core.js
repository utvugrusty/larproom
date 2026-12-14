// Shared bits: the DOM helper, app state, screen switching, and the frames of a roll (decoded small, developed, turned into negatives).
import * as lab from './lab.js';
import { snd } from './sound.js';

export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, attrs, ...kids) {
  const [t, ...cls] = tag.split('.');
  const el = document.createElement(t || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') { for (const [p, x] of Object.entries(v)) p.startsWith('--') ? el.style.setProperty(p, x) : (el.style[p] = x); }
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const S = { info: null, settings: {}, stocks: [], stats: {}, blurbs: {}, sep: '/', screen: null, root: null };
export const byKey = (k) => S.stocks.find((s) => s.key === k) || S.stocks[0];
let toastT;
export function toast(msg, ms = 2400) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }

// one screen at a time; a screen is { mount(root), leave() }
export function go(screen) {
  if (S.screen && S.screen.leave) S.screen.leave();
  S.screen = screen;
  S.root.replaceChildren(); S.root.className = '';
  screen.mount(S.root);
  S.root.classList.add('enter');
}
// a caption along the bottom: what to do right now
export function say(text) { let c = $('#cap'); if (!c) { c = h('div', { id: 'cap' }); document.body.append(c); } c.textContent = text; c.classList.toggle('on', !!text); }
export const back = (to, label = 'The bench') => h('button.back', { onclick: () => { snd.click(); to(); } }, '← ' + label);

// ---------- rolls
export const rollsAll = async () => (await api.rolls()).filter((x) => x.roll.mode === 'lab');
export const save = (dir, roll) => api.saveRoll(dir, roll);
export const framePath = (dir, f) => (f.file.startsWith('RAW/') ? `${dir}${S.sep}RAW${S.sep}${f.file.slice(4)}` : f.file);
export const STAGES = [['loaded', 'Cassette'], ['wet', 'Developed'], ['dry', 'Dried'], ['cut', 'Cut'], ['sleeved', 'Sleeved'], ['scanned', 'Scanned']];
export const stageIdx = (r) => Math.max(0, STAGES.findIndex(([k]) => k === (r.stage || 'loaded')));
export const NEXT = { loaded: 'Develop it', wet: 'Hang it up', dry: 'Cut the strip', cut: 'Sleeve the strips', sleeved: 'To the light table', scanned: 'Light table' };

// ---------- frames: decoded once at small size, developed through the film with the roll's process, then made into negatives
const smalls = new Map(), rendered = new Map();
const kind = (st) => (st.slide ? 'slide' : st.mono ? 'bw' : 'colour');
export const filmKind = kind;
export async function smallOf(dir, f) {
  const key = framePath(dir, f);
  if (!smalls.has(key)) {
    smalls.set(key, (async () => {
      const pv = await lab.decodePreview(key, false);
      return { img: lab.shrink(pv.img, 520), meta: pv.meta };
    })());
  }
  return smalls.get(key);
}
let prefetching = null;
export function prefetch(dir, roll) {   // quietly decode the whole roll while you do other things
  if (prefetching) prefetching.stop = true;
  const job = { stop: false }; prefetching = job;
  (async () => { for (const f of roll.frames) { if (job.stop) return; try { await smallOf(dir, f); } catch (e) { console.error(e); } } })();
  return job;
}
const rollOpts = (roll) => ({ mode: 'lab', wb: 'shot', push: (roll.process && roll.process.push) || 0, grain: 1, halation: 1, scan: 'neutral' });
// the picture on the frame, upright, 3:2 and as a flat positive
export async function positive(dir, roll, i, lane = 1) {
  const f = roll.frames[i], st = byKey(roll.stock), sm = await smallOf(dir, f);
  const r = await lab.developSmall(sm.img, sm.meta, rollOpts(roll), { ev: 0, name: f.name }, st, { auto: true }, lane);
  return lab.toCanvas(r);
}
const CW = 360, CH = 240;
// film is 3:2 landscape: a portrait picture sits sideways on the strip
export function onFilm(pos) {
  const c = document.createElement('canvas'); c.width = CW; c.height = CH; const g = c.getContext('2d');
  const turn = pos.height > pos.width;
  const w = turn ? pos.height : pos.width, hh = turn ? pos.width : pos.height, k = Math.max(CW / w, CH / hh);
  g.save(); g.translate(CW / 2, CH / 2); if (turn) g.rotate(-Math.PI / 2); g.imageSmoothingQuality = 'high';
  g.drawImage(pos, -pos.width * k / 2, -pos.height * k / 2, pos.width * k, pos.height * k); g.restore();
  return { c, turned: turn };
}
export async function frameImages(dir, roll, i, lane = 1) {
  const key = `${dir}|${i}|${JSON.stringify(roll.process || {})}|${roll.stock}|${roll.sliced && roll.sliced.includes(i) ? 1 : 0}`;
  if (!rendered.has(key)) {
    rendered.set(key, (async () => {
      const pos = await positive(dir, roll, i, lane), { c, turned } = onFilm(pos);
      flaw(c, roll.flaws || {}, i * 7919 + 13, roll.sliced && roll.sliced.includes(i));
      const neg = negative(c, byKey(roll.stock));
      return { pos: c, neg, turned };
    })());
  }
  return rendered.get(key);
}
export const forgetFrames = () => rendered.clear();

// ---------- what the process did to the film: fog, streaks, spots, dust, scratches. Drawn onto the positive; the negative is made from it.
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function flaw(c, F, seed, sliced) {
  const g = c.getContext('2d'), W = c.width, H = c.height, R = rng(seed), K = W / 360;
  if (F.fog > 0.02) { g.save(); g.globalCompositeOperation = 'screen'; g.fillStyle = `rgba(190,200,170,${Math.min(0.4, F.fog * 0.4)})`; g.fillRect(0, 0, W, H); g.restore(); }
  if (F.streak > 0.03) {   // uneven agitation: bands of density running along the film
    g.save(); g.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 14; i++) { const y = R() * H, hh = (4 + R() * 26) * K, a = F.streak * (0.12 + R() * 0.2) * (R() < 0.5 ? 1 : 0.5); const gr = g.createLinearGradient(0, y, 0, y + hh); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, `rgba(${200 - 80 * a * 3 | 0},${210 - 80 * a * 3 | 0},${220 - 60 * a * 3 | 0},1)`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, y, W, hh); }
    g.restore();
  }
  if (F.spots > 0.03) { g.save(); const n = Math.round(F.spots * 26); for (let i = 0; i < n; i++) { const x = R() * W, y = R() * H, r = (2 + R() * 5) * K; g.strokeStyle = `rgba(255,255,255,${0.25 + R() * 0.3})`; g.lineWidth = K; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fill(); } g.restore(); }
  const dust = Math.round((F.dust ?? 0.3) * 14 * (0.5 + R()));
  g.save(); g.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < dust; i++) { const x = R() * W, y = R() * H, r = (0.8 + R() * 1.8) * K; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 0.8 * K;
  for (let i = 0, n = Math.round((F.scratch ?? 0) * 6 * R() * 2); i < n; i++) { const x = R() * W; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (R() - 0.5) * 18 * K, H); g.stroke(); }
  g.restore();
  if (sliced) { g.save(); g.fillStyle = '#000'; const left = R() < 0.5, w = (10 + R() * 14) * K; g.fillRect(left ? 0 : W - w, 0, w, H); g.restore(); }
}
// positive -> what the film actually looks like: colour negatives are orange with their light and dark flipped, B&W ones grey, slides are positives
export function negative(pos, stock) {
  const c = document.createElement('canvas'); c.width = pos.width; c.height = pos.height;
  const g = c.getContext('2d'), id = pos.getContext('2d').getImageData(0, 0, pos.width, pos.height), d = id.data, k = kind(stock);
  const base = k === 'colour' ? [236, 134, 62] : k === 'bw' ? [214, 218, 216] : [255, 255, 255];
  if (k === 'slide') { g.putImageData(id, 0, 0); return c; }
  for (let i = 0; i < d.length; i += 4) { for (let j = 0; j < 3; j++) d[i + j] = base[j] * (1 - 0.86 * Math.pow(d[i + j] / 255, 0.9)); }
  g.putImageData(id, 0, 0); return c;
}
export const baseColour = (stock) => { const k = kind(stock); return k === 'colour' ? '#e8863c' : k === 'bw' ? '#cfd3d1' : '#f4f1ea'; };

// ---------- drawing a strip of film: perforations, edge print, frame numbers, the negatives themselves
export function drawStrip(frames, o) {   // frames: [{neg, n, sliced}], o: {P (frame pitch px), stock, lit (0..1 backlight), label}
  const P = o.P, k = P / 38, H = Math.round(35 * k), W = Math.round(frames.length * P + 8 * k);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const base = baseColour(o.stock), lit = o.lit ?? 1;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  if (lit < 1) { g.fillStyle = `rgba(20,10,4,${(1 - lit) * 0.62})`; g.fillRect(0, 0, W, H); }
  // perforations
  const hole = lit > 0.8 ? '#1a1008' : '#0b0806';
  g.fillStyle = hole;
  for (let x = 2.2 * k; x < W - 2 * k; x += 4.75 * k) for (const y of [1.5 * k, 31.5 * k]) { g.beginPath(); g.roundRect(x, y, 2.8 * k, 2 * k, 0.5 * k); g.fill(); }
  // frames
  frames.forEach((fr, i) => {
    const x = 4 * k + i * P + 1 * k, y = 5.5 * k, w = 36 * k, hh = 24 * k;
    if (fr.neg) { g.drawImage(fr.neg, x, y, w, hh); } else { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, y, w, hh); }
    g.fillStyle = lit > 0.8 ? 'rgba(255,170,60,0.95)' : 'rgba(255,170,60,0.6)'; g.font = `${Math.max(7, 2.3 * k)}px ui-monospace, Menlo, monospace`; g.textBaseline = 'middle';
    g.fillText(`${fr.n}`, x + 1 * k, 4.6 * k); g.fillText(`${fr.n}A`, x + w - 6 * k, 30.4 * k);
    if (i % 2 === 0 && o.stock) g.fillText(`▸ ${o.stock.short.toUpperCase()}`, x + 8 * k, 30.4 * k);
  });
  // a little sheen along the edges
  const sg = g.createLinearGradient(0, 0, 0, H); sg.addColorStop(0, 'rgba(255,255,255,0.10)'); sg.addColorStop(0.15, 'rgba(255,255,255,0)'); sg.addColorStop(0.85, 'rgba(0,0,0,0)'); sg.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = sg; g.fillRect(0, 0, W, H);
  return c;
}
