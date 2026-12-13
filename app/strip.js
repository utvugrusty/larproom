// One long strip of film. The camera moves along it (left and right) and toward or away from it (the stages);
// the strip itself never changes. Only the frames near the camera exist, so a roll can be any length.
//
// A frame's step along the strip is 38 mm against the film's 35 mm height, and a frame cell is drawn so that 8 sprocket
// holes fit in one step: cells butt up against each other and the holes carry on without a seam.
export const STEP = 38 / 35;
const H0 = 300, SW0 = H0 * STEP;     // the strip's size on screen before the camera scales it

// stage -> where the camera sits: the width of one frame on screen, and how far the strip rides above the middle
const clampv = (v, a, b) => Math.max(a, Math.min(b, v));
function camFor(stage, vw, vh) {
  if (stage === 'band') return { w: vh * 0.84 * STEP, y: 0 };
  if (stage === 'cull') { const w = clampv(vw * 0.3, 240, 440); return { w, y: -(w / STEP) * 0.2 }; }
  if (stage === 'edit') return { w: Math.min(vw * 0.64, vh * 0.66 * STEP), y: 0 };
  if (stage === 'print') { const w = clampv(vw * 0.2, 170, 300); return { w, y: -(w / STEP) * 0.42 }; }
  const w = clampv(vw * 0.2, 160, 320); return { w, y: -(w / STEP) * 0.6 };      // develop: the strip rides high, the film controls sit below it
}

// o: { n, leader, tail, start, stage, cell(i, hi) -> canvas, blank(kind) -> canvas, onTap(i), onIndex(i), onSlot(i, el), canister() -> element }
export function createStrip(o) {
  const n = o.n, LEAD = o.leader ?? 2, TAIL = o.tail ? 1 : 0, el = document.createElement('div');
  el.className = 'strip';
  const track = document.createElement('div'); track.className = 'st-track'; el.append(track);
  const slots = new Map(), want = new Map();
  let idx = Math.max(0, Math.min(n - 1, o.start || 0)), pos = idx, target = idx, drag = null, stage = o.stage || 'develop', raf = 0, last = 0, dead = false, wheelT;
  const cam = { s: 0, y: 0 };
  let vw = 800, vh = 600;
  const goal = () => { const c = camFor(stage, vw, vh); return { s: c.w / SW0, y: c.y }; };
  const lo = () => (stage === 'develop' || stage === 'print' || stage === 'band' ? -LEAD - 0.45 : 0), hi = () => (stage === 'develop' || stage === 'print' || stage === 'band' ? n - 1 + TAIL * 0.6 : n - 1);
  const clampT = (v) => clampv(v, lo(), hi());
  let can = null;

  function size() { vw = el.clientWidth || 800; vh = el.clientHeight || 600; }
  function slotFor(i) {
    let s = slots.get(i); if (s) return s;
    s = document.createElement('div'); s.className = 'sslot' + (i < 0 ? ' leader' : i >= n ? ' tail' : ''); s.style.left = `${i * SW0}px`; s.dataset.i = i;
    s.style.width = `${SW0}px`; s.style.height = `${H0}px`;
    track.append(s); slots.set(i, s);
    fill(i, s, false);
    if (o.onSlot) o.onSlot(i, s);
    return s;
  }
  function put(s, cv) {
    if (!cv) return;
    cv.className = 'sc'; cv.style.width = `${SW0 * 40 / 38}px`; cv.style.height = `${H0}px`;
    const old = s.querySelector('canvas.sc'); if (old) old.replaceWith(cv); else s.prepend(cv);
  }
  async function fill(i, s, hi) {
    const key = hi ? 2 : 1; if ((want.get(i) || 0) >= key) return; want.set(i, key);
    try {
      const cv = i < 0 ? o.blank('leader') : i >= n ? o.blank('tail') : await o.cell(i, hi);
      if (slots.get(i) === s) put(s, cv);
    } catch { want.delete(i); }
  }
  function redraw(i, hiToo) {
    const s = slots.get(i); if (!s) return Promise.resolve();
    const k = want.get(i) || 1; want.delete(i); return fill(i, s, hiToo || k === 2);
  }
  function wake() { if (!raf && !dead) { last = performance.now(); raf = requestAnimationFrame(tick); } }
  function range() { const sc = Math.max(0.3, cam.s); return Math.max(3, Math.min(14, Math.ceil((vw / 2) / (SW0 * sc)) + 2)); }

  function tick(now) {
    raf = 0; if (dead) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!el.isConnected) { wake(); return; }
    size();
    const g = goal();
    if (!cam.s) { cam.s = g.s; cam.y = g.y; }
    if (!drag) pos += (target - pos) * (1 - Math.exp(-dt * 13));
    const k = 1 - Math.exp(-dt * 6);
    cam.s += (g.s - cam.s) * k; cam.y += (g.y - cam.y) * k;
    track.style.transform = `translate(${vw / 2}px, ${vh / 2 + cam.y}px) scale(${cam.s.toFixed(4)}) translate(${(-(pos + 0.5) * SW0).toFixed(2)}px, ${-H0 / 2}px)`;
    const c = Math.round(pos), R = range(), a = Math.max(-LEAD, c - R), b = Math.min(n - 1 + TAIL, c + R);
    for (let i = a; i <= b; i++) slotFor(i);
    for (const [i, s] of slots) if (i < a - 2 || i > b + 2) { s.remove(); slots.delete(i); want.delete(i); }
    const cur = Math.max(0, Math.min(n - 1, c));
    if (cur !== idx) { idx = cur; if (o.onIndex) o.onIndex(idx); }
    if (stage === 'edit') for (let d = -1; d <= 1; d++) { const s = slots.get(idx + d); if (s && idx + d >= 0 && idx + d < n) fill(idx + d, s, true); }
    if (can) can.style.display = pos < LEAD + 3 ? '' : 'none';
    const rest = !drag && Math.abs(target - pos) < 0.0008 && Math.abs(g.s - cam.s) < 0.0004 && Math.abs(g.y - cam.y) < 0.2;
    if (o.onFrame) o.onFrame(pos);
    if (!rest) wake();
  }

  function jog(d) { target = clampT(Math.round(target) + d); wake(); }
  function to(i, snap) { target = clampT(i); if (snap) pos = target; wake(); }
  function setStage(s) { stage = s; target = clampT(Math.round(target)); wake(); }

  // a finger, a mouse or the wheel
  el.addEventListener('pointerdown', (e) => { if (e.target.closest('button, input')) return; drag = { x: e.clientX, p: pos, moved: false, v: 0, lx: e.clientX, lt: performance.now() }; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return; const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 6) { drag.moved = true; el.classList.add('dragging'); }
    if (!drag.moved) return;
    const now = performance.now(); drag.v = (e.clientX - drag.lx) / Math.max(1, now - drag.lt); drag.lx = e.clientX; drag.lt = now;
    pos = target = clampT(drag.p - dx / (SW0 * cam.s)); wake();
  });
  const up = (e) => {
    if (!drag) return; const d = drag; drag = null; el.classList.remove('dragging');
    if (d.moved) { target = clampT(Math.round(pos - d.v * 2.1 / (SW0 * cam.s) * 16)); wake(); return; }
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.sslot'); if (!hit) return;
    const i = +hit.dataset.i; if (i < 0 || i >= n) { to(i); return; }
    if (o.onTap) o.onTap(i, Math.abs(pos - i) < 0.3);
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', (e) => {
    e.preventDefault(); const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    target = clampT(target + d / (SW0 * cam.s) * 1.2); wake(); clearTimeout(wheelT); wheelT = setTimeout(() => { target = clampT(Math.round(target)); wake(); }, 140);
  }, { passive: false });
  const ro = new ResizeObserver(() => wake()); ro.observe(el);

  if (o.canister) {          // the canister is the end of the strip
    can = document.createElement('div'); can.className = 'st-can'; can.append(o.canister());
    can.style.left = `${-LEAD * SW0}px`; track.prepend(can);
  }
  wake();
  return {
    el, jog, to, setStage, redraw, wake,
    get index() { return idx; }, get pos() { return pos; }, get stage() { return stage; }, get scale() { return cam.s; },
    slot: (i) => slots.get(i), each: (fn) => slots.forEach((s, i) => { if (i >= 0 && i < n) fn(i, s); }),
    destroy() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); },
  };
}
