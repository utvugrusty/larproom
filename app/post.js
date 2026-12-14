// After the tank: hang the film to dry, cut it, sleeve it, look at it on the light table, scan what you like.
import * as lab from './lab.js';
import { h, S, go, say, toast, byKey, back, save, clamp, frameImages, drawStrip, flaw, framePath, forgetFrames, baseColour, filmKind } from './core.js';
import { snd } from './sound.js';
import { Bench } from './bench.js';

// all the frames of a roll, rendered as negatives (kept in memory as they come in)
async function renderAll(dir, roll, label) {
  const n = roll.frames.length, out = new Array(n), bar = h('i'), box = h('div.working', {}, h('b', {}, label), h('div.prog', {}, bar), h('span.mono', {}, `0 of ${n}`));
  document.body.append(box); let done = 0;
  try {
    await lab.runLanes([...Array(n).keys()], async (i, lane) => { out[i] = await frameImages(dir, roll, i, lane); done++; bar.style.width = `${done / n * 100}%`; box.lastChild.textContent = `${done} of ${n}`; });
  } finally { box.remove(); }
  return out;
}
const framesFor = (roll, imgs, from = 0, to = roll.frames.length) => Array.from({ length: to - from }, (_, k) => ({ neg: imgs[from + k].neg, n: from + k + 1 }));
const ROW = 12;
// the roll split at the cuts: [[0..5],[6..11],...]
export function pieces(roll) {
  const cuts = new Set(roll.cuts || []), out = []; let cur = [];
  for (let i = 0; i < roll.frames.length; i++) { cur.push(i); if (cuts.has(i) || i === roll.frames.length - 1) { out.push(cur); cur = []; } }
  return out;
}

// ---------- 1. hanging up to dry
export function Hang(dir, roll) {
  let raf = 0, t0 = 0;
  return {
    async mount(root) {
      const st = byKey(roll.stock), imgs = await renderAll(dir, roll, 'Printing the film…'); if (!root.isConnected) return;
      const rows = []; for (let i = 0; i < imgs.length; i += ROW) rows.push([i, Math.min(imgs.length, i + ROW)]);
      const P = clamp(Math.floor((innerWidth - 220) / ROW), 70, 120);
      const dry = roll.stage !== 'wet' && roll.stage;   // already dry: just look
      let k = dry ? 1 : 0;
      const lines = rows.map(([a, b], r) => {
        const c = drawStrip(framesFor(roll, imgs, a, b), { P, stock: st, lit: 0.55 });
        const wet = h('canvas', { width: c.width, height: c.height, class: 'wetstrip' }); const ctx = wet.getContext('2d');
        const drips = Array.from({ length: 5 }, () => ({ x: Math.random() * c.width, y: 0, v: 0.3 + Math.random() * 0.6, on: false, t: Math.random() * 6 }));
        return { c, wet, ctx, drips, row: h('div.hungrow', {}, h('div.peg'), h('div.peg.r'), wet) };
      });
      const dryBtn = h('button.btn.amber', { disabled: !dry, onclick: async () => { snd.paper(); roll.stage = roll.stage === 'wet' ? 'dry' : roll.stage; await save(dir, roll); go(Cut(dir, roll)); } }, dry ? 'Cut the strip' : 'Drying…');
      root.append(back(() => go(Bench())), h('div.title', {}, h('h2', {}, 'Hanging to dry'), h('p', {}, 'The film dries on the line. (A few hours in real life. Here it takes a moment.)')),
        h('div.drystage', {}, h('div.line'), ...lines.map((l) => l.row)), h('div.dryfoot', {}, dryBtn,
          h('button.btn.ghost', { onclick: () => { t0 = performance.now() - 99999; } }, 'Hurry up')));
      say(dry ? 'Dry and ready.' : 'Hanging the film up. Wet film shines, and picks up dust.');
      t0 = performance.now();
      const dur = dry ? 1 : 9000;
      const frame = (ts) => {
        const kk = clamp((ts - t0) / dur, 0, 1);
        for (const l of lines) {
          const { ctx, wet, c } = l; ctx.clearRect(0, 0, wet.width, wet.height); ctx.drawImage(c, 0, 0);
          if (kk < 1) {
            const sh = ctx.createLinearGradient(0, 0, wet.width, wet.height); sh.addColorStop(0, `rgba(255,255,255,${0.04 + 0.2 * (1 - kk)})`); sh.addColorStop(0.5, `rgba(255,255,255,${0.2 * (1 - kk)})`); sh.addColorStop(1, `rgba(255,255,255,${0.04 * (1 - kk)})`);
            ctx.fillStyle = sh; ctx.fillRect(0, 0, wet.width, wet.height);
            for (const d of l.drips) { d.t -= 1 / 60; if (d.t < 0 && !d.on) { d.on = true; d.y = wet.height - 4; } if (d.on) { d.y += d.v * 2; ctx.fillStyle = 'rgba(200,225,240,0.55)'; ctx.beginPath(); ctx.ellipse(d.x, d.y, 2, 4, 0, 0, 7); ctx.fill(); if (d.y > wet.height + 40) { d.on = false; d.t = 1 + Math.random() * 5; d.x = Math.random() * wet.width; } } }
          } else if (l.lit !== 1) { l.lit = 1; const f = drawStrip(framesFor(roll, imgs, ...rows[lines.indexOf(l)]), { P, stock: st, lit: 0.8 }); l.c = f; ctx.drawImage(f, 0, 0); }
        }
        if (kk >= 1 && !k) { k = 1; dryBtn.disabled = false; dryBtn.textContent = 'Cut the strip'; snd.ding(); say('Dry. Take it down and cut it.'); }
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    },
    leave() { cancelAnimationFrame(raf); say(''); },
  };
}

// ---------- 2. cutting
export function Cut(dir, roll) {
  const st = byKey(roll.stock);
  roll.cuts = roll.cuts || []; roll.sliced = roll.sliced || [];
  let imgs, mat, tip;
  const P = clamp(Math.floor((innerWidth - 200) / 7), 90, 150);
  function build() {
    mat.replaceChildren();
    for (const idx of pieces(roll)) {
      const c = drawStrip(framesFor(roll, imgs, idx[0], idx[idx.length - 1] + 1), { P, stock: st, lit: 0.8 });
      const g = c.getContext('2d');
      for (const i of idx) if (roll.sliced.includes(i)) { g.fillStyle = 'rgba(0,0,0,0.0)'; }
      const guide = h('i.guide'), wrap = h('div.piece', { style: { width: c.width + 'px' } }, c, guide);
      const k = P / 38;
      const at = (e) => { const r = c.getBoundingClientRect(), x = e.clientX - r.left, pos = (x - 4 * k) / P, gp = Math.round(pos); return { pos, gp, off: Math.abs(pos - gp) * 38, x }; };
      wrap.addEventListener('pointermove', (e) => { const a = at(e); const ok = a.gp >= 1 && a.gp <= idx.length - 1; guide.style.display = ok ? 'block' : 'none'; guide.style.left = (ok ? 4 * k + a.gp * P : 0) + 'px'; const clean = a.off < 3; guide.style.left = (clean ? 4 * k + a.gp * P : a.x) + 'px'; guide.classList.toggle('bad', !clean); });
      wrap.addEventListener('pointerleave', () => { guide.style.display = 'none'; });
      wrap.addEventListener('click', (e) => {
        const a = at(e); if (a.gp < 1 || a.gp > idx.length - 1) return;
        const clean = a.off < 3; const cutAfter = idx[a.gp - 1];
        roll.cuts = [...new Set([...roll.cuts, cutAfter])].sort((x, y) => x - y);
        snd.snip();
        if (!clean) { const hit = idx[clamp(Math.floor(a.pos), 0, idx.length - 1)]; roll.sliced = [...new Set([...roll.sliced, hit])]; toast(`Snip. That one went through frame ${hit + 1}.`, 2600); }
        build(); count();
      });
      mat.append(wrap);
    }
  }
  let doneBtn, info;
  const count = () => { const p = pieces(roll), bad = p.filter((x) => x.length > 6).length; info.textContent = `${p.length} piece${p.length === 1 ? '' : 's'}${bad ? `, ${bad} too long for the sleeve (sleeves hold six)` : ''}`; doneBtn.disabled = bad > 0; };
  return {
    async mount(root) {
      imgs = await renderAll(dir, roll, 'Laying out the strip…'); if (!root.isConnected) return;
      mat = h('div.mat'); info = h('span.mono'); doneBtn = h('button.btn.amber', { onclick: async () => { roll.stage = 'cut'; await save(dir, roll); snd.paper(); go(Sleeve(dir, roll)); } }, 'Into the sleeves');
      root.append(back(() => go(Bench())), h('div.title', {}, h('h2', {}, 'The cutting mat'), h('p', {}, 'Click between two frames to snip. Sleeves hold six, so cut your strip into pieces of six or fewer.')),
        h('div.matwrap', {}, mat), h('div.dryfoot', {}, info,
          h('button.btn.ghost', { onclick: () => { roll.cuts = []; roll.sliced = []; const n = roll.frames.length; for (let i = 5; i < n - 1; i += 6) roll.cuts.push(i); snd.snip(); build(); count(); } }, 'Cut it in sixes for me'),
          h('button.btn.ghost', { onclick: () => { roll.cuts = []; roll.sliced = []; build(); count(); } }, 'Tape it back'), doneBtn));
      say('Mind the gaps. Cut through a frame and you lose a bit of the picture.');
      build(); count();
    },
    leave() { say(''); },
  };
}

// ---------- 3. sleeving: put each piece in a row of the page
export function Sleeve(dir, roll) {
  const st = byKey(roll.stock);
  roll.page = roll.page || [];   // {first, row, slot}
  let imgs, tray, page, sel = null;
  const P = clamp(Math.floor((innerWidth - 480) / 6), 80, 130), k = P / 38;
  const ps = pieces(roll), canv = new Map();
  const placed = () => new Set(roll.page.map((p) => p.first));
  function free(row, slot, len) { return slot + len <= 6 && !roll.page.some((p) => p.row === row); }   // one strip to a row, like a real sleeve
  function paint() {
    tray.replaceChildren(h('div.mono', {}, 'Strips'), ...ps.filter((x) => !placed().has(x[0])).map((x) => h('button.pc' + (sel === x[0] ? '.sel' : ''), { onclick: () => { sel = sel === x[0] ? null : x[0]; snd.click(); paint(); } }, canv.get(x[0]))));
    page.replaceChildren(...Array.from({ length: 7 }, (_, r) => {
      const row = h('div.srow', { style: { width: 6 * P + 8 * k + 'px', height: 35 * k + 'px' } });
      for (let s = 0; s < 6; s++) row.append(h('i.slot', { style: { left: 4 * k + s * P + 'px', width: P + 'px' }, onclick: () => { if (sel == null) return; const len = ps.find((x) => x[0] === sel).length; if (!free(r, s, len)) { snd.jam(); return toast('Doesn’t fit there.'); } roll.page.push({ first: sel, row: r, slot: s }); sel = null; snd.paper(); paint(); } }));
      for (const p of roll.page.filter((q) => q.row === r)) row.append(h('button.inrow', { style: { left: p.slot * P + 'px' }, title: 'Take it back out', onclick: () => { roll.page = roll.page.filter((q) => q !== p); snd.paper(); paint(); } }, canv.get(p.first)));
      return row;
    }));
    done.disabled = placed().size < ps.length; if (ps.length > 7) { info.textContent = 'A page holds seven strips.'; }
  }
  let done, info = { textContent: '' };
  return {
    async mount(root) {
      imgs = await renderAll(dir, roll, 'Fetching the sleeves…'); if (!root.isConnected) return;
      for (const x of ps) canv.set(x[0], drawStrip(framesFor(roll, imgs, x[0], x[x.length - 1] + 1), { P, stock: st, lit: 0.9 }));
      tray = h('div.tray'); page = h('div.page'); done = h('button.btn.amber', { onclick: async () => { roll.stage = 'sleeved'; await save(dir, roll); snd.ding(); go(Table(dir, roll)); } }, 'To the light table');
      root.append(back(() => go(Bench())), h('div.title', {}, h('h2', {}, 'The negative sleeve'), h('p', {}, 'Pick a strip, then click a row on the page. One strip to a row. Click one in the page to take it back out.')),
        h('div.sleeve', {}, tray, h('div.pagewrap', {}, page)),
        h('div.dryfoot', {}, h('button.btn.ghost', { onclick: () => { roll.page = ps.slice(0, 7).map((x, r) => ({ first: x[0], row: r, slot: 0 })); snd.paper(); paint(); } }, 'Sleeve them for me'), done));
      say('Slot every strip into the page.'); paint();
    },
    leave() { say(''); },
  };
}

// ---------- 4. light table and loupe, grease pencil
export function Table(dir, roll) {
  const st = byKey(roll.stock);
  roll.marks = roll.marks || []; let imgs, flip = false;
  const P = clamp(Math.floor((innerWidth - 300) / 6), 80, 140), k = P / 38;
  return {
    async mount(root) {
      imgs = await renderAll(dir, roll, 'Switching on the light…'); if (!root.isConnected) return;
      const ps = pieces(roll), place = roll.page && roll.page.length ? roll.page : ps.map((x, i) => ({ first: x[0], row: i, slot: 0 }));
      const rows = Math.max(...place.map((p) => p.row)) + 1;
      const loupe = h('div.loupe'), table = h('div.lightbox'), sheet = h('div.sheet');
      const cnt = h('span.mono'), go1 = h('button.btn.amber', { onclick: () => { snd.click(); go(Scan(dir, roll)); } }, 'Scan');
      const upd = () => { cnt.textContent = `${roll.marks.length} circled`; go1.textContent = roll.marks.length ? `Scan the ${roll.marks.length} circled` : 'Scan everything'; };
      function paint() {
        sheet.replaceChildren(); sheet.classList.toggle('pos', flip);
        for (let r = 0; r < rows; r++) {
          const row = h('div.srow', { style: { width: 6 * P + 8 * k + 'px', height: 35 * k + 'px' } });
          for (const p of place.filter((q) => q.row === r)) {
            const x = ps.find((q) => q[0] === p.first), c = drawStrip(x.map((i) => ({ neg: flip ? imgs[i].pos : imgs[i].neg, n: i + 1 })), { P, stock: st, lit: 1 });
            const w = h('div.inrow.lit', { style: { left: p.slot * P + 'px' } }, c);
            for (let j = 0; j < x.length; j++) {
              const i = x[j], fr = h('i.cell' + (roll.marks.includes(i) ? '.circled' : ''), { style: { left: 4 * k + j * P + 'px', width: P + 'px', height: 35 * k + 'px' },
                onclick: () => { roll.marks = roll.marks.includes(i) ? roll.marks.filter((m) => m !== i) : [...roll.marks, i]; snd.pencil(); save(dir, roll); upd(); paint(); },
                onpointerenter: () => { const L = imgs[i].pos; loupe.replaceChildren(L.cloneNode ? (() => { const cc = document.createElement('canvas'); cc.width = L.width; cc.height = L.height; cc.getContext('2d').drawImage(L, 0, 0); return cc; })() : '', h('span.mono', {}, `Frame ${i + 1}`)); loupe.classList.add('on'); },
                onpointerleave: () => loupe.classList.remove('on') });
              w.append(fr);
            }
            row.append(w);
          }
          sheet.append(row);
        }
      }
      table.append(sheet);
      root.append(back(() => go(Bench())), h('div.title', {}, h('h2', {}, 'The light table'), h('p', {}, 'Hover a frame for the loupe. Click to circle the ones worth scanning.')), h('div.tablewrap', {}, table), loupe,
        h('div.dryfoot', {}, cnt, h('button.btn.ghost', { onclick: () => { flip = !flip; snd.click(); paint(); } }, 'Flip negative / positive'), h('button.btn.ghost', { onclick: () => { roll.marks = []; save(dir, roll); upd(); paint(); } }, 'Rub them out'), go1));
      say('Backlit. Circle the frames you want scanned.'); upd(); paint();
    },
    leave() { say(''); },
  };
}

// ---------- 5. the scanner
export function Scan(dir, roll) {
  const st = byKey(roll.stock); let style = 'neutral', stop = false;
  return {
    mount(root) {
      const list = roll.marks && roll.marks.length ? [...roll.marks].sort((a, b) => a - b) : roll.frames.map((_, i) => i);
      const bar = h('div.scanbar', {}, h('i')), log = h('div.scanlog'), view = h('canvas.scanview', { width: 600, height: 400 }), go1 = h('button.btn.amber', { onclick: run }, `Scan ${list.length} frame${list.length === 1 ? '' : 's'}`);
      const seg = h('div.seg', {}, ...[['neutral', 'Neutral'], ['warm', 'Warm lab'], ['cool', 'Cool lab']].map(([v, n]) => h('button' + (v === style ? '.on' : ''), { onclick: (e) => { style = v; seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.target)); } }, n)));
      root.append(back(() => go(Table(dir, roll)), 'Light table'), h('div.title', {}, h('h2', {}, 'The scanner'), h('p', {}, 'Each frame is scanned at full size. What went wrong in the darkroom shows up here.')),
        h('div.scanner', {}, h('div.sc', {}, view, bar), h('div.scside', {}, h('div.mono', {}, 'Scan style'), seg, h('p', { style: { color: 'var(--dim)', fontSize: '13px' } }, 'JPEGs go in the roll’s Scans folder.'), go1, log)));
      say('Pick a scan style, then start the scan.');
      async function run() {
        go1.disabled = true; snd.whir(true); say('Scanning…');
        const outDir = `${dir}${S.sep}Scans`; let n = 0; const g = view.getContext('2d');
        try {
          for (const i of list) {
            if (stop) break;
            const f = roll.frames[i], t0 = performance.now();
            const dev = lab.developFull(framePath(dir, f), { mode: 'lab', wb: 'shot', push: (roll.process && roll.process.push) || 0, grain: 1, halation: 1, scan: style }, { ev: 0, name: f.name }, st, { auto: true }, 1);
            // the bar sweeps while it works
            let sw = 0;
            const tick = setInterval(() => { sw = (sw + 0.04) % 1; bar.firstChild.style.width = `${sw * 100}%`; }, 40);
            const r = await dev; clearInterval(tick); bar.firstChild.style.width = '100%';
            const c = lab.toCanvas(r), fin = new OffscreenCanvas(c.width, c.height); fin.getContext('2d').drawImage(c, 0, 0);
            flaw(fin, roll.flaws || {}, i * 7919 + 13, roll.sliced && roll.sliced.includes(i));
            g.clearRect(0, 0, 600, 400); const kk = Math.min(600 / fin.width, 400 / fin.height); g.drawImage(fin, (600 - fin.width * kk) / 2, (400 - fin.height * kk) / 2, fin.width * kk, fin.height * kk);
            const blob = await fin.convertToBlob({ type: 'image/jpeg', quality: 0.93 });
            await api.writeFile(`${outDir}${S.sep}${String(i + 1).padStart(2, '0')} ${f.name.replace(/\.[^.]+$/, '')}.jpg`, new Uint8Array(await blob.arrayBuffer()));
            n++; log.prepend(h('div', {}, `Frame ${i + 1} · ${((performance.now() - t0) / 1000).toFixed(0)}s`)); snd.tick();
          }
          snd.whir(false); snd.ding(); roll.stage = 'scanned'; await save(dir, roll); say(''); toast(`Scanned ${n} frame${n === 1 ? '' : 's'}.`, 3500); api.open(outDir);
          go1.disabled = false; go1.textContent = 'Scan again';
        } catch (e) { snd.whir(false); say(''); toast('The scanner jammed: ' + e.message, 6000); go1.disabled = false; }
      }
    },
    leave() { stop = true; snd.whir(false); say(''); },
  };
}
