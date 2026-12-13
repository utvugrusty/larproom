// Larproom FX: pixel particles, confetti, screen shake, slam banners, floating text, XP.
// Everything draws on one see-through canvas laid over the app. The loop only runs while something is moving.
const COLORS = ['#ffd166', '#ff9f43', '#ff6b6b', '#ff4fa3', '#c04cff', '#5ad1ff', '#7bffb0', '#fff3c4'];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let cv, g, W = 0, H = 0, dpr = 1, parts = [], running = false, last = 0, on = true;
const PX = 4;   // every particle is a chunky square

export function enabled(v) { if (v !== undefined) on = !!v; return on; }

export function init() {
  cv = document.createElement('canvas'); cv.id = 'fx';
  Object.assign(cv.style, { position: 'fixed', inset: 0, width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: 9999, imageRendering: 'pixelated' });
  document.body.append(cv); g = cv.getContext('2d');
  const fit = () => { dpr = 1; W = cv.width = Math.ceil(innerWidth / PX); H = cv.height = Math.ceil(innerHeight / PX); };
  addEventListener('resize', fit); fit();
  // sparkles that follow the pointer
  let lt = 0;
  addEventListener('pointermove', (e) => {
    if (!on || reduced || e.pointerType === 'touch') return;
    const t = performance.now(); if (t - lt < 38) return; lt = t;
    spawn(e.clientX, e.clientY, { n: 1, spread: 0.6, speed: 18, life: 0.5, grav: 20, size: 1, colors: ['#ffd166', '#ff4fa3', '#fff3c4'] });
  }, { passive: true });
  // a spark pop wherever you press a button
  addEventListener('pointerdown', (e) => {
    if (!on) return;
    const b = e.target.closest && e.target.closest('button, .pcell, .fcell, .ft, .alb');
    if (b && !b.disabled) burst(e.clientX, e.clientY, { n: 9, speed: 90, life: 0.5 });
  }, true);
  shootingStars();
}

function spawn(x, y, o = {}) {
  if (!on) return;
  const n = o.n ?? 12;
  for (let i = 0; i < n; i++) {
    const a = o.dir != null ? o.dir + (Math.random() - 0.5) * (o.spread ?? 1.2) * Math.PI : Math.random() * Math.PI * 2;
    const sp = (o.speed ?? 120) * (0.35 + Math.random() * 0.75);
    const c = (o.colors || COLORS)[(Math.random() * (o.colors || COLORS).length) | 0];
    parts.push({ x: x / PX, y: y / PX, vx: Math.cos(a) * sp / PX, vy: Math.sin(a) * sp / PX - (o.lift ?? 0) / PX, g: (o.grav ?? 160) / PX, life: (o.life ?? 0.9) * (0.6 + Math.random() * 0.7), age: 0, s: o.size ?? (Math.random() < 0.25 ? 2 : 1), c, spin: o.spin });
  }
  kick();
}
export const burst = (x, y, o) => spawn(x, y, o);
export const burstAt = (el, o) => { if (!el) return; const r = el.getBoundingClientRect(); spawn(r.left + r.width / 2, r.top + r.height / 2, o); };
export function stars(x, y, n = 24) { spawn(x, y, { n, speed: 220, life: 1.1, colors: ['#ffd166', '#fff3c4', '#ffffff'], grav: 120, size: 2 }); }
export function poof(x, y) { spawn(x, y, { n: 20, speed: 110, life: 0.7, grav: -20, colors: ['#8b7aa8', '#5a4a78', '#c9b8e8'], size: 2 }); }
export function confetti(n = 140) {
  if (!on) return;
  for (const side of [0.12, 0.88]) {
    spawn(innerWidth * side, innerHeight * 0.95, { n: n / 2, dir: -Math.PI / 2 + (side < 0.5 ? 0.35 : -0.35), spread: 0.45, speed: 560, grav: 520, life: 2.4, size: 2 });
  }
  spawn(innerWidth / 2, -10, { n: n / 2, dir: Math.PI / 2, spread: 1.6, speed: 120, grav: 160, life: 3, size: 2 });
}
export function sweep(el, colors) {   // a rainbow of sparks across an element, left to right
  if (!el || !on) return; const r = el.getBoundingClientRect();
  for (let i = 0; i < 28; i++) setTimeout(() => spawn(r.left + (r.width * i) / 27, r.top + r.height * (0.3 + Math.random() * 0.4), { n: 4, speed: 60, life: 0.7, grav: 40, size: 2, colors: colors || COLORS }), i * 16);
}
function shootingStars() {
  const go = () => {
    if (on && !reduced && document.visibilityState === 'visible') {
      const x = Math.random() * innerWidth * 0.8, y = Math.random() * innerHeight * 0.25;
      for (let i = 0; i < 14; i++) setTimeout(() => spawn(x + i * 18, y + i * 7, { n: 1, speed: 4, life: 0.5, grav: 0, size: 1, colors: ['#fff3c4', '#ffd166'] }), i * 22);
    }
    setTimeout(go, 6000 + Math.random() * 9000);
  };
  setTimeout(go, 3000);
}

// text that pops up and floats away: "+10 XP", "KEEP!", "NICE!"
export function pop(x, y, text, color = '#ffd166', size = 20) {
  if (!on) return;
  const d = document.createElement('div'); d.className = 'fxpop'; d.textContent = text;
  Object.assign(d.style, { left: x + 'px', top: y + 'px', color, fontSize: size + 'px' });
  document.body.append(d); setTimeout(() => d.remove(), 1300);
}
export const popAt = (el, text, color, size) => { if (!el) return; const r = el.getBoundingClientRect(); pop(r.left + r.width / 2, r.top + r.height / 2, text, color, size); };

// a big word that slams onto the screen and drops away
export function banner(text, sub, color = '#ffd166') {
  if (!on) return;
  const d = document.createElement('div'); d.className = 'fxbanner';
  const t = document.createElement('b'); t.textContent = text; t.style.color = color; d.append(t);
  if (sub) { const s = document.createElement('i'); s.textContent = sub; d.append(s); }
  document.body.append(d); setTimeout(() => d.remove(), 1900);
}
export function shake(amount = 6, ms = 320) {
  if (!on || reduced) return;
  const el = document.getElementById('app'); if (!el) return;
  el.style.setProperty('--shake', amount + 'px'); el.classList.remove('shaking'); void el.offsetWidth; el.classList.add('shaking');
  setTimeout(() => el.classList.remove('shaking'), ms);
}
export function flash(color = '#fff', ms = 260) {
  if (!on || reduced) return;
  const d = document.createElement('div'); d.className = 'fxflash'; d.style.background = color; d.style.animationDuration = ms + 'ms';
  document.body.append(d); setTimeout(() => d.remove(), ms + 40);
}
export function wiggle(el, cls = 'wiggle') { if (!el || reduced) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

function kick() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(tick); } }
function tick(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  g.clearRect(0, 0, W, H);
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.age += dt;
    if (p.age >= p.life) { parts.splice(i, 1); continue; }
    p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - 0.6 * dt;
    const k = 1 - p.age / p.life;
    g.globalAlpha = k < 0.3 ? k / 0.3 : 1; g.fillStyle = p.c;
    const s = p.s * (k < 0.2 ? 1 : 1);
    g.fillRect(Math.round(p.x), Math.round(p.y), s, s);
  }
  g.globalAlpha = 1;
  if (parts.length) requestAnimationFrame(tick); else running = false;
}

// ---- XP and levels: everything you do in the app earns a little
const TITLES = ['Fresh Roll', 'Snapshotter', 'Roll Rookie', 'Grain Goblin', 'Halation Hero', 'Shutter Sprite', 'Darkroom Dweller', 'Emulsion Mage', 'Scan Wizard', 'Silver Samurai', 'Sunset Sage', 'Legendary Larper'];
export const titleFor = (lv) => TITLES[Math.min(TITLES.length - 1, lv - 1)];
export const need = (lv) => 60 + (lv - 1) * 45;   // xp from this level to the next
export function levelOf(xp) { let lv = 1, left = xp; while (left >= need(lv)) { left -= need(lv); lv++; } return { lv, into: left, of: need(lv) }; }

const ACH = {
  firstImport: ['First Roll!', 'You brought photos in.'],
  firstDevelop: ['Lights Out!', 'You developed a roll.'],
  firstPick: ['Star Picker', 'You picked a favorite.'],
  firstExport: ['Out in the World', 'You exported your first photos.'],
  combo10: ['Slider Storm', 'A 10x edit combo.'],
  keeper10: ['Ruthless Editor', 'Kept 10 frames.'],
  filmFlip: ['Film Flipper', 'Tried 10 different films.'],
};
export function createXP(get, put, onChange) {
  const s = () => (get().xp ||= { xp: 0, ach: {}, n: {} });
  return {
    state: () => levelOf(s().xp),
    total: () => s().xp,
    award(n, label, x, y) {
      const st = s(), before = levelOf(st.xp).lv; st.xp += n; const after = levelOf(st.xp).lv;
      if (label !== false && x != null) pop(x, y, `+${n} XP${label ? ' ' + label : ''}`, '#7bffb0', 14);
      if (after > before) levelUp(after);
      put(); onChange && onChange(true);
    },
    count(key, at, ach) { const st = s(); st.n[key] = (st.n[key] || 0) + 1; if (at && st.n[key] === at && ach) this.unlock(ach); put(); return st.n[key]; },
    unlock(id) {
      const st = s(); if (st.ach[id] || !ACH[id]) return;
      st.ach[id] = Date.now(); put();
      setTimeout(() => { banner('★ ' + ACH[id][0], ACH[id][1], '#ff9f43'); confetti(70); window.__sfx && window.__sfx('level'); }, 650);
      this.award(25, false);
    },
  };
}
function levelUp(lv) {
  setTimeout(() => { banner('LEVEL UP!', `LV ${lv} · ${titleFor(lv)}`, '#ff4fa3'); confetti(180); flash('#ffd166', 420); shake(7, 380); window.__sfx && window.__sfx('level'); }, 250);
}

// the combo counter: edits close together stack up
export function createCombo(onTier) {
  let n = 0, t = null, el = null;
  const ensure = () => { if (el) return el; el = document.createElement('div'); el.className = 'fxcombo'; document.body.append(el); return el; };
  return {
    hit(x, y) {
      n++; clearTimeout(t); t = setTimeout(() => { n = 0; if (el) el.classList.remove('on'); }, 1400);
      if (n >= 3 && on) {
        const e = ensure(); e.textContent = `${n}x COMBO`; e.classList.add('on'); e.classList.remove('bump'); void e.offsetWidth; e.classList.add('bump');
        e.style.color = n >= 20 ? '#ff4fa3' : n >= 10 ? '#ff9f43' : '#ffd166';
        if (n % 5 === 0) { stars(x ?? innerWidth * 0.8, y ?? innerHeight * 0.3, 14); onTier && onTier(n); }
      }
      return n;
    },
  };
}
