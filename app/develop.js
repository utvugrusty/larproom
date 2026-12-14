// Developing: load the reel in the dark, then run the chemistry. Time, temperature and how you agitate change the film.
import { h, S, go, say, toast, byKey, back, save, clamp, $, prefetch } from './core.js';
import { snd } from './sound.js';
import { Bench } from './bench.js';
import { Hang } from './post.js';

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
export const boxSec = (st) => { const base = st.process === 'E-6' ? 480 : st.mono ? 420 + 30 * Math.max(0, Math.log2(st.iso / 100)) : 420; return Math.round(base / 15) * 15; };
export const effSec = (devSec, temp) => devSec * Math.pow(1.09, temp - 20);   // warmer works faster
const pushOf = (devSec, temp, box) => clamp(Math.log(effSec(devSec, temp) / box) / Math.log(1.4), -2.5, 3);

export function Develop(dir, roll) {
  const st = byKey(roll.stock), box = boxSec(st);
  let phase = 'bag', root, job;
  const P = { temp: 20, dev: box, fix: 300, wash: 120, speed: 20 };   // what you choose
  const R = { hit: 0, total: 0, over: 0 };                              // how the agitation went
  let step = 0, tankEl, liquid, ringEl, infoEl, ctrlEl, timerEl, benchEl, fillK = 0, running = false;

  // ---------- 1. the dark bag and the reel
  function bag() {
    phase = 'bag'; document.body.classList.add('dark');
    const cv = h('canvas', { width: 760, height: 560, class: 'reel' }), N = 28, T = 7;
    let prog = 0, spin = 0, dir0 = 0, run = 0, lastX = null, lastT = 0, jam = 0, speedAcc = 0, done = false;
    const g = cv.getContext('2d'), cx = 280, cy = 280, R0 = 250, R1 = 46;
    const spiral = (t) => { const th = t * T * Math.PI * 2, r = R0 - (R0 - R1) * t; return [cx + Math.cos(th) * r, cy + Math.sin(th) * r]; };
    function draw() {
      g.clearRect(0, 0, 760, 560);
      g.save(); g.translate(cx, cy); g.rotate(spin); g.translate(-cx, -cy);
      g.strokeStyle = '#8a8a86'; g.lineWidth = 6; g.beginPath(); g.arc(cx, cy, 262, 0, 7); g.stroke();
      g.lineWidth = 3; g.strokeStyle = '#6e6e6a'; for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g.beginPath(); g.moveTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30); g.lineTo(cx + Math.cos(a) * 258, cy + Math.sin(a) * 258); g.stroke(); }
      g.strokeStyle = '#555'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= 400; i++) { const [x, y] = spiral(i / 400); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
      g.restore();
      g.strokeStyle = '#c9722c'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); const [ox, oy] = [cx + 262, cy];
      g.save(); g.translate(cx, cy); g.rotate(spin); g.translate(-cx, -cy);
      const k = Math.floor(prog * 400); for (let i = 0; i <= k; i++) { const [x, y] = spiral(i / 400); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); g.restore();
      // the end of the film you're feeding in
      g.save(); g.translate(cx + 262, cy); g.strokeStyle = '#e08a3a'; g.lineWidth = 16; g.beginPath(); g.moveTo(0, 0); g.lineTo(150 + (1 - prog) * 40, -6); g.stroke(); g.strokeStyle = '#2a1608'; g.lineWidth = 3; g.setLineDash([5, 7]); g.beginPath(); g.moveTo(0, -4); g.lineTo(190, -10); g.stroke(); g.restore();
      if (jam > 0) { g.fillStyle = '#ff3b1f'; g.font = '600 20px system-ui'; g.textAlign = 'center'; g.fillText('Jammed. Slow down.', cx, cy + 5); }
    }
    const move = (e) => {
      if (done) return; const now = performance.now();
      if (jam > now) { lastX = e.clientX; return; }
      if (lastX == null) { lastX = e.clientX; lastT = now; return; }
      const dx = e.clientX - lastX, dt = Math.max(1, now - lastT); lastX = e.clientX; lastT = now;
      const sp = Math.abs(dx) / dt; speedAcc = speedAcc * 0.85 + sp * 0.15;
      if (speedAcc > 2.4) { jam = now + 1100; speedAcc = 0; run = 0; snd.jam(); draw(); setTimeout(draw, 1150); return; }
      const d = Math.sign(dx); if (!d) return;
      if (d === dir0) { run += Math.abs(dx); }
      else { if (run >= 38) { prog = Math.min(1, prog + 1 / N); spin += 0.5 * (dir0 || 1); snd.ratchet(); if (prog >= 1) finish(); } dir0 = d; run = Math.abs(dx); }
      draw();
    };
    function finish() {
      done = true; draw(); snd.ding();
      setTimeout(() => { document.body.classList.remove('dark'); say('The reel is loaded and the lights are on. Into the tank it goes.'); root.append(h('button.btn.amber.floaty', { onclick: () => { snd.thud(); cv.remove(); tank(); } }, 'Put it in the tank')); }, 700);
    }
    root.replaceChildren(back(() => { document.body.classList.remove('dark'); go(Bench()); }), h('div.title', {}, h('h2', {}, 'In the dark bag'), h('p', {}, 'You can barely see. Feel your way.')), h('div.reelwrap', {}, cv));
    cv.addEventListener('pointermove', move); cv.addEventListener('pointerleave', () => { lastX = null; });
    document.addEventListener('pointermove', (e) => { if (!cv.isConnected) return; if (!cv.matches(':hover')) lastX = null; }, { passive: true });
    say('Lights off. Wiggle the mouse left and right over the reel to twist the film on. Too fast and it jams.');
    draw();
    // the slightest light so you can see something
    setTimeout(() => { if (phase === 'bag') $('#safe').style.opacity = '.9'; }, 50);
  }

  // ---------- 2. the tank and the chemistry
  const STEPS = [
    { key: 'dev', name: 'Developer', col: '#c47a1f', note: 'Turns the exposed light into an image. Time and temperature change contrast and grain.' },
    { key: 'stop', name: 'Stop bath', col: '#e8d86a', note: 'Halts the developer. Thirty seconds.' },
    { key: 'fix', name: 'Fixer', col: '#7fb4d6', note: 'Makes the image permanent. Too short and the film stays milky.' },
    { key: 'wash', name: 'Wash', col: '#bfe3f2', note: 'Rinses it clean. Skimp and it spots as it dries.' },
  ];
  function tank() {
    phase = 'tank'; step = 0; document.body.classList.remove('dark'); $('#safe').style.opacity = '';
    root.replaceChildren(back(() => go(Bench())), h('div.title', {}, h('h2', {}, 'The tank'), h('p', {}, `${st.brand} ${st.name}  ·  box time ${mmss(box)} at 20°C`)));
    tankEl = h('div.tank', { onclick: () => agitate() }, h('div.lid'), liquid = h('div.liquid'), ringEl = h('div.ring'), h('div.tlabel', {}, h('b', {}, roll.name)));
    benchEl = h('div.tankbench', {}, tankEl, h('div.bottles', {}, ...STEPS.map((s, i) => bottle(s, i))));
    infoEl = h('div.chem'); ctrlEl = h('div.ctrl');
    root.append(h('div.tankscene', {}, h('div.chemcol', {}, infoEl, ctrlEl), benchEl, h('div.steps', {}, ...STEPS.map((s, i) => h('span.stp', { 'data-i': i }, s.name)))));
    paintStep();
  }
  function bottle(s, i) {
    const b = h('button.bottle', { 'data-i': i, style: { '--c': s.col } }, h('i.cap'), h('div.neck'), h('div.body', {}, h('span', {}, s.name)), h('div.pb', {}, h('i')));
    let timer = null, t0 = 0;
    const stop = () => { if (!timer) return; clearInterval(timer); timer = null; snd.pourStop(); b.classList.remove('pour'); tankEl.classList.remove('filling'); };
    b.addEventListener('pointerdown', (e) => {
      if (step !== i || running || fillK >= 1) return; e.preventDefault(); b.setPointerCapture(e.pointerId);
      snd.pourStart(); b.classList.add('pour'); tankEl.classList.add('filling'); liquid.style.background = s.col;
      timer = setInterval(() => { fillK = Math.min(1, fillK + 0.016 / 2.2 * 1.0); liquid.style.height = `${fillK * 78}%`; b.querySelector('.pb i').style.width = `${fillK * 100}%`; if (fillK >= 1) { stop(); startTimer(); } }, 16);
    });
    b.addEventListener('pointerup', stop); b.addEventListener('pointercancel', stop); b.addEventListener('pointerleave', stop);
    return b;
  }
  function paintStep() {
    const s = STEPS[step];
    benchEl.querySelectorAll('.bottle').forEach((b) => { b.classList.toggle('now', +b.dataset.i === step); b.classList.toggle('past', +b.dataset.i < step); const bar = b.querySelector('.pb i'); if (+b.dataset.i !== step) bar.style.width = +b.dataset.i < step ? '100%' : '0'; });
    root.querySelectorAll('.stp').forEach((e) => { e.classList.toggle('now', +e.dataset.i === step); e.classList.toggle('past', +e.dataset.i < step); });
    fillK = 0; liquid.style.height = '0'; ringEl.classList.remove('on');
    infoEl.replaceChildren(h('div.mono', {}, `Step ${step + 1} of 4`), h('h3', {}, s.name), h('p', {}, s.note));
    const sl = (label, key, min, max, stp, fmt, extra) => { const val = h('b', {}, fmt(P[key])); const inp = h('input', { type: 'range', min, max, step: stp, value: P[key], oninput: (e) => { P[key] = +e.target.value; val.textContent = fmt(P[key]); if (extra) extra(); } }); return h('label.sl', {}, h('span', {}, label, val), inp); };
    const hint = h('div.hint');
    const upd = () => { const eff = effSec(P.dev, P.temp), p = pushOf(P.dev, P.temp, box); hint.textContent = `Works out like ${mmss(eff)} at 20°C → ${Math.abs(p) < 0.15 ? 'box speed' : (p > 0 ? 'pushed +' : 'pulled ') + p.toFixed(1) + ' stops'}`; };
    const rows = [];
    if (step === 0) { rows.push(sl('Temperature', 'temp', 18, 26, 0.5, (v) => `${v.toFixed(1)}°C`, upd), sl('Developing time', 'dev', 180, 960, 15, mmss, upd), hint); upd(); }
    if (step === 2) rows.push(sl('Fixing time', 'fix', 90, 720, 15, mmss));
    if (step === 3) rows.push(sl('Wash time', 'wash', 30, 360, 15, mmss));
    rows.push(h('div.speed', {}, h('span.mono', {}, 'Clock'), ...[[12, 'Relaxed'], [20, 'Normal'], [60, 'Rush']].map(([v, n]) => h('button' + (P.speed === v ? '.on' : ''), { onclick: (e) => { P.speed = v; e.target.parentNode.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.target)); } }, n))));
    ctrlEl.replaceChildren(...rows);
    say(step === 0 ? 'Set the time and temperature, then hold the Developer bottle to pour it in.' : `Hold the ${s.name} bottle to pour.`);
  }
  // ---------- running a step
  let hold = null, simT = 0, simEnd = 0, prompts = [], lastTs = 0, raf = 0;
  function startTimer() {
    running = true; const s = STEPS[step];
    simEnd = s.key === 'dev' ? P.dev : s.key === 'stop' ? 30 : s.key === 'fix' ? P.fix : P.wash;
    simT = 0; lastTs = performance.now();
    prompts = s.key === 'dev' ? Array.from({ length: Math.floor(simEnd / 60) + 1 }, (_, i) => ({ t: i * 60, state: 'wait' })) : [];
    if (s.key === 'dev') { R.hit = 0; R.total = prompts.length; R.over = 0; }
    timerEl = h('div.clock', {}, h('b', {}, mmss(simEnd)), h('span.mono', {}, 'remaining'), h('div.cbar', {}, h('i')));
    ctrlEl.replaceChildren(timerEl);
    tankEl.classList.add('live');
    say(s.key === 'dev' ? 'When the ring lights up, click the tank to turn it over. Keep with the rhythm.' : s.key === 'stop' ? 'Stop bath. A few seconds.' : s.key === 'fix' ? 'Fixing. Let the fixer do its work.' : 'Washing.');
    raf = requestAnimationFrame(tick);
  }
  const WINDOW = 1.3;   // seconds of real time on either side of the mark
  function tick(ts) {
    const dt = Math.min(0.1, (ts - lastTs) / 1000); lastTs = ts; simT += dt * P.speed;
    const left = Math.max(0, simEnd - simT); timerEl.querySelector('b').textContent = mmss(left); timerEl.querySelector('.cbar i').style.width = `${Math.min(100, simT / simEnd * 100)}%`;
    const s = STEPS[step];
    if (s.key === 'dev') {
      const w = WINDOW * P.speed, due = prompts.find((p) => p.state === 'wait' && simT >= p.t - w * 0.6 && simT <= p.t + w), miss = prompts.find((p) => p.state === 'wait' && simT > p.t + w);
      if (miss) { miss.state = 'miss'; ringEl.classList.remove('on'); }
      ringEl.classList.toggle('on', !!due);
    }
    if (simT >= simEnd) { stepDone(); return; }
    raf = requestAnimationFrame(tick);
  }
  function agitate() {
    if (!running) return; snd.slosh(); tankEl.classList.remove('tilt'); void tankEl.offsetWidth; tankEl.classList.add('tilt');
    if (STEPS[step].key !== 'dev') return;
    const w = WINDOW * P.speed, due = prompts.find((p) => p.state === 'wait' && simT >= p.t - w * 0.6 && simT <= p.t + w);
    if (due) { due.state = 'hit'; R.hit++; ringEl.classList.remove('on'); tankEl.classList.add('good'); setTimeout(() => tankEl.classList.remove('good'), 250); } else R.over++;
  }
  function stepDone() {
    running = false; tankEl.classList.remove('live'); ringEl.classList.remove('on'); snd.ding();
    if (step < STEPS.length - 1) {
      timerEl.replaceChildren(h('div', { style: { fontWeight: 700, fontSize: '20px' } }, `${STEPS[step].name} is done.`), h('button.btn.amber', { style: { marginTop: '12px' }, onclick: () => { snd.pourStart(); liquid.style.height = '0'; setTimeout(() => { snd.pourStop(); step++; paintStep(); }, 900); } }, 'Pour it out'));
      say(`Pour the ${STEPS[step].name.toLowerCase()} out, then the next bottle.`);
    } else finish();
  }
  async function finish() {
    const push = pushOf(P.dev, P.temp, box), ag = R.total ? R.hit / R.total : 1;
    const over = R.total ? Math.max(0, (R.over - R.total) / R.total) : 0;
    roll.process = { temp: P.temp, devSec: P.dev, boxSec: box, push: clamp(push + over * 0.4, -2.5, 3), agit: ag, fixSec: P.fix, washSec: P.wash };
    roll.flaws = {
      fog: P.fix < 180 ? (180 - P.fix) / 180 : 0,
      streak: ag < 0.75 ? (0.75 - ag) / 0.75 : 0,
      spots: P.wash < 90 ? (90 - P.wash) / 90 : 0,
      dust: 0.3, scratch: 0,
    };
    roll.stage = 'wet'; await save(dir, roll);
    snd.thud();
    const notes = [];
    if (Math.abs(roll.process.push) > 0.3) notes.push(`${roll.process.push > 0 ? 'Pushed' : 'Pulled'} ${Math.abs(roll.process.push).toFixed(1)} stops`);
    if (roll.flaws.streak > 0.1) notes.push('uneven agitation');
    if (roll.flaws.fog > 0.1) notes.push('under-fixed');
    if (roll.flaws.spots > 0.1) notes.push('rushed wash');
    toast(notes.length ? `Done. ${notes.join(', ')}.` : 'Clean development.', 3800);
    go(Hang(dir, roll));
  }
  return {
    mount(r) {
      root = r; prefetch(dir, roll);
      if (roll.stage === 'loaded' || !roll.stage) bag(); else tank();
      // keys: space tips the tank
      this._k = (e) => { if (e.code === 'Space' && phase === 'tank') { e.preventDefault(); agitate(); } }; addEventListener('keydown', this._k);
    },
    leave() { cancelAnimationFrame(raf); document.body.classList.remove('dark'); const sf = $('#safe'); if (sf) sf.style.opacity = ''; snd.pourStop(); say(''); removeEventListener('keydown', this._k); },
  };
}
