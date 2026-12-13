// Controller, keyboard, mouse and touch, all turned into the same few actions.
// Actions: up down left right a b lb rb menu view zoom del (Delete; acts as Back where nothing deletes)
//          adjust(amount)   from the triggers (or Z / C), per frame, pressure-sensitive
//          peek(true|false) hold X (or Space)
//          wheel(open|aim|release, angle)   hold Y (or Tab)
//          pan(dx, dy)      right stick

let handler = () => {};
let kindFn = () => {};
export let kind = 'kbd';
export function onAction(fn) { handler = fn; }
export function onKind(fn) { kindFn = fn; }
function setKind(k) { if (k !== kind) { kind = k; kindFn(k); } }
const fire = (a, v) => handler(a, v);

// ---- keyboard
const KEYS = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Enter: 'a', Escape: 'b', Backspace: 'del', Delete: 'del', q: 'lb', e: 'rb', m: 'menu', g: 'view', f: 'zoom',
};
const held = new Set();
addEventListener('keydown', (ev) => {
  if (ev.target && /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName)) return;
  const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  if ((ev.metaKey || ev.ctrlKey) && k !== 'Backspace') return;   // shortcuts belong to the menu bar
  setKind('kbd');
  if (k === 'Tab') { ev.preventDefault(); if (!held.has(k)) { held.add(k); fire('wheel', { phase: 'open' }); } return; }
  if (k === ' ') { ev.preventDefault(); if (!held.has(k)) { held.add(k); fire('peek', true); } return; }
  if (k === 'z' || k === 'c') { held.add(k); return; }
  const a = KEYS[k];
  if (a) { ev.preventDefault(); fire(a); }
});
addEventListener('keyup', (ev) => {
  const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  held.delete(k);
  if (k === 'Tab') fire('wheel', { phase: 'release', keyboard: true });
  if (k === ' ') fire('peek', false);
});
addEventListener('blur', () => { if (held.has(' ')) fire('peek', false); held.clear(); });
addEventListener('pointerdown', (ev) => setKind(ev.pointerType === 'touch' ? 'touch' : 'kbd'), true);

// ---- controller (standard mapping: Xbox layout, which is what the Steam Deck reports)
const B = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 };
const prev = {};
const rep = {};               // held direction: next repeat time
const DIRS = ['up', 'down', 'left', 'right'];
let yHeld = 0, wheelOpen = false;
let last = performance.now();

function pad() {
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
  return pads.find((p) => p.mapping === 'standard') || pads[0];
}
function down(p, i) { const b = p.buttons[i]; return !!b && (b.pressed || b.value > 0.5); }

function poll(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const p = pad();
  let kbAdj = (held.has('c') ? 1 : 0) - (held.has('z') ? 1 : 0);
  if (kbAdj) fire('adjust', kbAdj * 0.6 * dt);
  if (p) {
    const st = {};
    for (const [n, i] of Object.entries(B)) st[n] = down(p, i);
    const ax = p.axes || [];
    const lx = ax[0] || 0, ly = ax[1] || 0, rx = ax[2] || 0, ry = ax[3] || 0;
    const any = Object.values(st).some(Boolean) || Math.hypot(lx, ly) > 0.4 || Math.hypot(rx, ry) > 0.4;
    if (any) setKind('pad');
    const edge = (n) => st[n] && !prev[n];
    const rel = (n) => !st[n] && prev[n];

    for (const n of ['a', 'b', 'lb', 'rb', 'menu', 'view']) if (edge(n)) fire(n);
    if (edge('r3')) fire('zoom');
    if (edge('x')) fire('peek', true);
    if (rel('x')) fire('peek', false);

    // wheel: hold Y, aim with the stick, let go to choose
    if (edge('y')) { yHeld = now; wheelOpen = true; fire('wheel', { phase: 'open' }); }
    if (st.y && wheelOpen) {
      const m = Math.hypot(lx, ly);
      fire('wheel', { phase: 'aim', angle: m > 0.45 ? Math.atan2(ly, lx) : null });
    }
    if (rel('y') && wheelOpen) { wheelOpen = false; fire('wheel', { phase: 'release', quick: now - yHeld < 220 }); }

    // triggers: how hard you press is how fast it moves
    const lt = p.buttons[B.lt] ? p.buttons[B.lt].value : 0, rt = p.buttons[B.rt] ? p.buttons[B.rt].value : 0;
    const t = (v) => (v < 0.06 ? 0 : (v - 0.06) / 0.94);
    const adj = t(rt) ** 1.6 - t(lt) ** 1.6;
    if (adj) fire('adjust', adj * 1.2 * dt);

    // directions: D-pad, or the left stick when the wheel is shut, with key-style repeat
    const stick = !st.y ? { up: ly < -0.6, down: ly > 0.6, left: lx < -0.6, right: lx > 0.6 } : {};
    for (const d of DIRS) {
      const on = st[d] || stick[d];
      if (on && !rep[d]) { rep[d] = now + 380; fire(d); }
      else if (on && now >= rep[d]) { rep[d] = now + 85; fire(d); }
      else if (!on) rep[d] = 0;
    }
    if (Math.hypot(rx, ry) > 0.15) fire('pan', { dx: rx * dt, dy: ry * dt });
    Object.assign(prev, st);
  }
  requestAnimationFrame(poll);
}
requestAnimationFrame(poll);
addEventListener('gamepadconnected', () => setKind('pad'));

// ---- the glyphs hints show, by what was touched last; their size never changes
const PAD = { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', menu: '☰', view: '⧉', r3: 'R3', dpad: '✛', updown: '↕', leftright: '↔', trig: 'LT RT', bumpers: 'LB RB' };
const KBD = { a: 'Enter', b: 'Esc', x: 'Space', y: 'Tab', lb: 'Q', rb: 'E', lt: 'Z', rt: 'C', menu: 'M', view: 'G', r3: 'F', dpad: '←↑→↓', updown: '↑↓', leftright: '←→', trig: 'Z C', bumpers: 'Q E' };
export function glyph(b) { return (kind === 'pad' ? PAD : KBD)[b] || b; }
export const isFace = (b) => kind === 'pad' && ['a', 'b', 'x', 'y'].includes(b);

// ---- a little rumble, only when you're on a controller (and it can); never stacks into a buzz
let rumbleAt = 0;
export function rumble(weak, strong = 0, ms = 30) {
  if (kind !== 'pad') return;
  const now = performance.now();
  if (now - rumbleAt < 25) return;
  rumbleAt = now;
  const v = pad()?.vibrationActuator;
  if (v && v.playEffect) v.playEffect('dual-rumble', { duration: ms, weakMagnitude: weak, strongMagnitude: strong }).catch(() => {});
}
