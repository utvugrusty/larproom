// What a developed frame becomes on its way out: turned, cropped, dated, and put on
// paper or on our own film strip.

export const CROPS = { orig: null, '3:2': 3 / 2, '4:5': 5 / 4, '1:1': 1, '9:16': 16 / 9 };

// turn and crop; a ratio follows the frame's own way round (a tall frame cropped 4:5 is 4 wide, 5 tall)
export function shape(src, rot = 0, crop = 'orig') {
  const turn = ((rot % 360) + 360) % 360;
  const sw = src.width, sh = src.height;
  const w = turn % 180 ? sh : sw, h = turn % 180 ? sw : sh;
  let cw = w, ch = h;
  const r = CROPS[crop];
  if (r) {
    const want = w >= h ? r : 1 / r;
    if (w / h > want) cw = Math.round(h * want); else ch = Math.round(w / want);
  }
  const c = new OffscreenCanvas(cw, ch);
  const g = c.getContext('2d');
  g.translate(cw / 2, ch / 2);
  g.rotate((turn * Math.PI) / 180);
  g.drawImage(src, -sw / 2, -sh / 2);
  return c;
}

// ---- date stamp: orange seven-segment digits in the corner, like an old point-and-shoot back
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', "'": 'q' };
export function dateText(d) {
  const t = new Date(d);
  return `'${String(t.getFullYear()).slice(2)} ${t.getMonth() + 1} ${String(t.getDate()).padStart(2, ' ')}`;
}
export function stamp(canvas, when) {
  if (!when) return canvas;
  const g = canvas.getContext('2d');
  const H = Math.round(Math.min(canvas.width, canvas.height) * 0.034);   // digit height
  const W = H * 0.55, T = Math.max(1, H * 0.12), gap = H * 0.28;
  const text = dateText(when);
  let width = 0;
  for (const ch of text) width += ch === ' ' ? W * 0.6 : ch === "'" ? T * 2 : W + gap;
  let x = canvas.width - width - H * 1.6;
  const y = canvas.height - H * 2.2;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);   // shape() leaves the canvas turned and shifted; draw from the corner
  g.fillStyle = '#ff9a2e';
  g.shadowColor = 'rgba(255,110,20,0.85)';
  g.shadowBlur = H * 0.35;
  g.globalAlpha = 0.92;
  const bar = (x0, y0, w, h) => { g.beginPath(); g.roundRect(x0, y0, w, h, T / 2); g.fill(); };
  for (const ch of text) {
    if (ch === ' ') { x += W * 0.6; continue; }
    const s = SEG[ch] || '';
    const sl = H * 0.08;   // a little slant
    const at = (px, py) => [px + sl * (1 - py / H), y + py];
    const hz = (py) => { const [a, b] = at(x + T * 0.6, py); bar(a, b - T / 2, W - T * 1.2, T); };
    const vt = (px, py) => { const [a, b] = at(px, py); bar(a - T / 2, b + T * 0.4, T, H / 2 - T * 0.8); };
    if (s.includes('q')) { const [a, b] = at(x, 0); bar(a, b, T, H * 0.3); x += T * 2; continue; }
    if (s.includes('a')) hz(0);
    if (s.includes('g')) hz(H / 2);
    if (s.includes('d')) hz(H);
    if (s.includes('f')) vt(x, 0);
    if (s.includes('b')) vt(x + W, 0);
    if (s.includes('e')) vt(x, H / 2);
    if (s.includes('c')) vt(x + W, H / 2);
    x += W + gap;
  }
  g.restore();
  return canvas;
}

// ---- white print: a plain paper border, a touch deeper at the bottom
export function whitePrint(src) {
  const pad = Math.round(Math.max(src.width, src.height) * 0.045);
  const c = new OffscreenCanvas(src.width + pad * 2, src.height + pad * 3);
  const g = c.getContext('2d');
  g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(src, pad, pad);
  return c;
}

// ---- Film strip. Sizes are in millimetres of 35mm film; the frame is 36 x 24.
const MM = { film: 35, frame: 24, gap: 2, holeAlong: 2.0, holeAcross: 2.8, pitch: 4.75, holeEdge: 1.1 };
export const frameNo = (i) => (i % 36) + 1;

// frames: [{ canvas, index }], drawn side by side on one strip; stock: { short, name, iso }
// cellH: the height (in px) of a frame's 24mm
export function strip(frames, stock, cellH, opts = {}) {
  const u = cellH / MM.frame;
  const cellW = Math.round(36 * u), gap = Math.round(MM.gap * u);
  const H = Math.round(MM.film * u);
  const W = frames.length * (cellW + gap) + gap;
  const c = new OffscreenCanvas(W, H);
  const g = c.getContext('2d');
  const top = Math.round((H - cellH) / 2);
  g.fillStyle = '#0e0c0b'; g.fillRect(0, 0, W, H);
  // sprocket holes, lit from behind: no two quite the same, edges a little rough and soft
  const ha = MM.holeAlong * u, hx = MM.holeAcross * u, pitch = MM.pitch * u, e = MM.holeEdge * u;
  const rnd = rng(frames.length ? frames[0].index * 7919 + 13 : 1);
  const soft = Math.max(0.4, u * 0.035);
  let drift = 0;
  // the holes go on their own layer, softened once together (a blur per hole is very slow on big strips)
  const hl = opts.hole ? null : new OffscreenCanvas(W, H), hg = hl && hl.getContext('2d');
  for (let x = pitch * 0.35; x < W - ha; x += pitch) {
    drift = drift * 0.7 + (rnd() - 0.5) * u * 0.06;            // the perforator wanders a hair
    for (const y0 of [e, H - e - hx]) {
      const w = ha * (1 + (rnd() - 0.5) * 0.05), h = hx * (1 + (rnd() - 0.5) * 0.04);
      const hxp = x + drift + (rnd() - 0.5) * u * 0.05, hy = y0 + (rnd() - 0.5) * u * 0.06;
      if (opts.hole) {                                          // on a sheet: the holes are holes, the paper shows through
        g.save(); g.globalCompositeOperation = 'destination-out';
        g.fill(roughRect(hxp, hy, w, h, u * (0.3 + rnd() * 0.15), u * 0.014, rnd)); g.restore();
        continue;
      }
      const l = 222 + rnd() * 14;
      const grad = hg.createLinearGradient(hxp, hy, hxp + w, hy + h);
      grad.addColorStop(0, `rgb(${l},${l - 6},${l - 18})`); grad.addColorStop(1, `rgb(${l - 10},${l - 15},${l - 26})`);
      hg.fillStyle = grad;
      hg.fill(roughRect(hxp, hy, w, h, u * (0.3 + rnd() * 0.15), u * 0.014, rnd));
      if (rnd() < 0.18) {                                       // a speck of dust in the hole
        hg.fillStyle = `rgba(30,26,22,${0.35 + rnd() * 0.4})`;
        hg.beginPath(); hg.ellipse(hxp + w * (0.2 + rnd() * 0.6), hy + h * (0.2 + rnd() * 0.6), u * (0.04 + rnd() * 0.08), u * (0.03 + rnd() * 0.05), rnd() * 3, 0, 7); hg.fill();
      }
    }
  }
  if (hl) { g.save(); g.filter = `blur(${soft.toFixed(2)}px)`; g.drawImage(hl, 0, 0); g.restore(); }
  // tall frames lie on their side, the way they sit on a real negative
  const pics = frames.map((f) => (f.canvas.height > f.canvas.width ? shape(f.canvas, -90) : f.canvas));
  const fit = (c) => { const s = Math.min(cellW / c.width, cellH / c.height); return [Math.round(c.width * s), Math.round(c.height * s)]; };
  // the frames, each in its 36 x 24 window; the window's edges aren't machine-straight, and soft
  pics.forEach((c, k) => {
    if (opts.blank) return;                                     // leader film: no picture
    const x0 = gap + k * (cellW + gap);
    const [w, h] = fit(c);
    const x = x0 + (cellW - w) / 2, y = top + (cellH - h) / 2;
    const r2 = rng((frames[k].index + 1) * 104729);
    const mk = opts.marks && opts.marks[frames[k].index];
    if (mk && mk.cut) {                                         // cut out of the strip: an empty window, with the cut lines still showing
      g.save();
      g.fillStyle = '#050403'; g.fillRect(x0 + u * 0.5, top, cellW - u, cellH);
      g.strokeStyle = 'rgba(240,226,196,0.55)'; g.lineWidth = Math.max(1, u * 0.12); g.setLineDash([u * 0.7, u * 0.5]);
      g.strokeRect(x0 + u * 0.5, top, cellW - u, cellH);
      g.setLineDash([]); g.fillStyle = 'rgba(240,226,196,0.6)'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `${(u * 2.2).toFixed(1)}px "Pixel Head", monospace`;
      g.fillText('CUT', x0 + cellW / 2, top + cellH / 2);
      g.restore();
      return;
    }
    const edge = roughRect(x, y, w, h, u * 0.35, u * 0.07, r2);
    g.save();
    g.clip(edge);
    g.drawImage(c, x, y, w, h);
    // the edge goes soft and a touch dark, the way the film gate shades it
    g.filter = `blur(${Math.max(0.5, u * 0.09).toFixed(2)}px)`;
    g.strokeStyle = 'rgba(10,8,7,0.85)';
    g.lineWidth = Math.max(1.2, u * 0.16);
    g.stroke(edge);
    g.restore();
    if (mk && mk.keep) {                                       // a keeper: a square pixel checkbox in the corner of the frame
      const c = Math.max(2, Math.round(u * 0.36)), s = c * 8, cx = Math.round(x + w - s - c * 2), cy = Math.round(y + h - s - c * 2);
      g.save();
      g.fillStyle = '#0d0618'; g.fillRect(cx - c, cy - c, s + c * 2, s + c * 2);
      g.fillStyle = '#ffd166'; g.fillRect(cx, cy, s, s);
      g.fillStyle = '#0d0618';
      for (const [px, py] of [[1, 4], [2, 5], [3, 6], [4, 5], [5, 4], [6, 3]]) g.fillRect(cx + px * c, cy + py * c, c, c);
      g.restore();
    }
  });
  // edge print: the stock along the top, frame numbers along the bottom
  const band = (top - e - hx);
  const ty = e + hx + band / 2, by = H - e - hx - band / 2;
  const fs = Math.max(6, band * 0.62);
  g.save();
  g.filter = 'none';
  g.fillStyle = 'rgba(232,218,188,0.8)';
  g.textBaseline = 'middle';
  g.font = `${(fs * 0.78).toFixed(1)}px "Pixel Head", monospace`;
  const label = String(stock.name || stock.short).toUpperCase();
  const step = Math.max(cellW * 0.9, g.measureText(label + '    ').width + cellW * 0.25);
  for (let x = gap + cellW * 0.08; x < W - g.measureText(label).width; x += step) g.fillText(label, x, ty);
  frames.forEach((f, k) => {
    if (opts.blank) return;
    const x0 = gap + k * (cellW + gap);
    const n = frameNo(f.index);
    g.fillText(String(n), x0 + cellW * 0.12, by);
    g.fillText(`▶ ${n}A`, x0 + cellW * 0.6, by);
    const mk = opts.marks && opts.marks[f.index];
    if (mk && mk.rating && !mk.cut) {                           // the rating, typed onto the strip's border
      g.save();
      g.filter = 'none';
      g.translate(x0 + cellW * 0.965, by); g.rotate(((f.index * 29) % 7 - 3) * 0.012);
      g.textAlign = 'right';
      g.font = `700 ${(u * 1.55).toFixed(1)}px "Courier New", Courier, monospace`;
      g.fillStyle = 'rgba(244,232,204,0.94)'; g.shadowColor = 'rgba(255,235,190,0.35)'; g.shadowBlur = u * 0.25;
      g.fillText(`${mk.rating}/5`, 0, 0);
      g.restore();
    }
  });
  if (opts.push && !opts.blank) { g.fillText(opts.push > 0 ? `+${opts.push}` : String(opts.push), W - cellW * 0.25, ty); }
  g.restore();
  if (opts.tail) {                                              // the cut end of the roll
    g.save(); g.globalCompositeOperation = 'destination-out'; g.beginPath();
    g.moveTo(W * 0.62, 0); g.lineTo(W, 0); g.lineTo(W, H); g.lineTo(W * 0.62, H); g.lineTo(W * 0.8, H * 0.78); g.lineTo(W * 0.8, H * 0.22); g.closePath(); g.fill(); g.restore();
  }
  return c;
}

// a little seeded randomness, so a frame always comes out the same
function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// a rounded rectangle whose sides wander a little, smoothly, like a cut or filed edge
function roughRect(x, y, w, h, r, amp, rnd) {
  const p = new Path2D();
  const step = Math.max(2, amp * 6);
  const side = (len) => {            // smooth wobble along one side: a few soft bumps plus fine grit
    const n = Math.max(2, Math.ceil(len / step)), pts = [];
    const ph1 = rnd() * 6.28, ph2 = rnd() * 6.28, f1 = 1 + rnd() * 2, f2 = 4 + rnd() * 5;
    for (let i = 0; i <= n; i++) {
      const t = i / n, taper = Math.min(1, t * 6, (1 - t) * 6);
      pts.push(taper * amp * (0.6 * Math.sin(ph1 + t * f1 * 6.28) + 0.3 * Math.sin(ph2 + t * f2 * 6.28) + 0.35 * (rnd() - 0.5)));
    }
    return pts;
  };
  const T = side(w - 2 * r), R = side(h - 2 * r), B = side(w - 2 * r), L = side(h - 2 * r);
  p.moveTo(x + r, y + T[0]);
  T.forEach((d, i) => p.lineTo(x + r + (w - 2 * r) * i / (T.length - 1), y + d));
  p.quadraticCurveTo(x + w, y, x + w - R[0], y + r);
  R.forEach((d, i) => p.lineTo(x + w - d, y + r + (h - 2 * r) * i / (R.length - 1)));
  p.quadraticCurveTo(x + w, y + h, x + w - r, y + h - B[0]);
  B.forEach((d, i) => p.lineTo(x + w - r - (w - 2 * r) * i / (B.length - 1), y + h - d));
  p.quadraticCurveTo(x, y + h, x + L[0], y + h - r);
  L.forEach((d, i) => p.lineTo(x + d, y + h - r - (h - 2 * r) * i / (L.length - 1)));
  p.quadraticCurveTo(x, y, x + r, y + T[0]);
  p.closePath();
  return p;
}

// one frame on the strip; a tall photo lies on its side, so the strip always runs across
export function stripFrame(canvas, index, stock, opts) {
  const long = Math.max(canvas.width, canvas.height), short = Math.min(canvas.width, canvas.height);
  const cellH = Math.min(short, Math.round(long / 1.5));
  return strip([{ canvas, index }], stock, cellH, opts);
}

// ---- contact sheet: six strips of six on off-white paper, edge to edge, 36 frames a sheet.
// Made big enough to zoom into any frame (about 1,900 px on its long side), plus a small copy to share.
const PAPER = '#f6f4ef';
function when(t) { if (!t) return null; const n = +t; return new Date(n < 1e12 ? n * 1000 : n); }
function dateRange(frames) {
  const ds = frames.map((f) => when(f.taken || f.time)).filter((d) => d && !isNaN(d)).sort((a, b) => a - b);
  if (!ds.length) return '';
  const a = ds[0], b = ds[ds.length - 1];
  const md = (d) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (a.toDateString() === b.toDateString()) return a.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  if (a.getFullYear() !== b.getFullYear()) return `${a.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} – ${b.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  if (a.getMonth() === b.getMonth()) return `${md(a)} – ${b.getDate()}, ${b.getFullYear()}`;
  return `${md(a)} – ${md(b)}, ${b.getFullYear()}`;
}
const STOPS = ['', 'one stop', 'two stops', 'three stops'];
export function pushLine(p) {
  if (!p) return '';
  const n = Math.abs(p);
  return `${p > 0 ? 'Pushed' : 'Pulled'} ${STOPS[n] || n + ' stops'} (${p > 0 ? '+' : '−'}${n})`;
}
// count: frames on the roll; load(i) gives frame i's canvas; info: the roll's frames (for dates)
export async function contactSheets(count, load, stock, roll, info = [], small = 4200, extra = {}) {
  const ids = extra.only || Array.from({ length: count }, (_, i) => i);
  count = ids.length;
  const PAPER_W = 13000, margin = 640, cols = 6, rows = 6;
  const inner = PAPER_W - margin * 2;
  const cellH = Math.floor(inner / (cols * 1.5 + (cols + 1) * (MM.gap / MM.frame)) * 0.97);
  const stripH = Math.round(MM.film * cellH / MM.frame);
  const head = 560, space = Math.round(stripH * 0.13), foot = 460;
  const H = margin + head + rows * stripH + (rows - 1) * space + foot;
  const pages = Math.ceil(count / 36);
  const title = `${stock.brand} ${stock.name}`.trim();
  const out = [];
  for (let s = 0; s < pages; s++) {
    const c = new OffscreenCanvas(PAPER_W, H);
    const g = c.getContext('2d');
    g.fillStyle = PAPER; g.fillRect(0, 0, PAPER_W, H);
    // header: the film and when it was shot, then how it was pushed and which sheet
    const range = dateRange(ids.slice(s * 36, s * 36 + 36).map((j) => info[j]).filter(Boolean));
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#1a1816';
    g.font = '600 150px Inter, ui-sans-serif, system-ui, sans-serif';
    g.fillText(range ? `${title} · ${range}` : title, margin, margin + 120);
    g.fillStyle = '#5a554e';
    g.font = '400 104px Inter, ui-sans-serif, system-ui, sans-serif';
    g.fillText([pushLine(roll.push), `Sheet ${s + 1} of ${pages}`].filter(Boolean).join(' · '), margin, margin + 290);
    // the strips, each laid down by hand: a little off square, a little off line
    const rnd = rng(((roll.name || '').length + 1) * 7907 + s * 131);
    for (let r = 0; r < rows && s * 36 + r * cols < count; r++) {
      const row = [];
      for (let k = 0; k < cols; k++) {
        const i = s * 36 + r * cols + k;
        if (i >= count) break;
        const src = await load(ids[i]);
        const sc = Math.min(1, (cellH * 1.5) / Math.max(src.width, src.height));  // no bigger than the window needs
        let cv = src;
        if (sc < 1) { cv = new OffscreenCanvas(Math.round(src.width * sc), Math.round(src.height * sc)); const gg = cv.getContext('2d'); gg.imageSmoothingQuality = 'high'; gg.drawImage(src, 0, 0, cv.width, cv.height); }
        row.push({ canvas: cv, index: ids[i] });
      }
      const st = strip(row, stock, cellH, { push: roll.push, hole: true, marks: extra.marks });
      const y = margin + head + r * (stripH + space);
      const ang = (rnd() - 0.5) * 0.012, dx = (rnd() - 0.5) * cellH * 0.12, dy = (rnd() - 0.5) * space * 0.35;
      g.save();
      g.translate(margin + dx + st.width / 2, y + dy + st.height / 2); g.rotate(ang);
      g.shadowColor = 'rgba(40,30,20,0.16)'; g.shadowBlur = 22; g.shadowOffsetY = 8;
      g.drawImage(st, -st.width / 2, -st.height / 2);
      g.restore();
    }
    g.fillStyle = '#8f887d';
    g.font = '500 120px Inter, ui-sans-serif, system-ui, sans-serif';
    g.textAlign = 'right';
    g.fillText('Developed in Larproom', PAPER_W - margin, H - margin * 0.4);
    g.textAlign = 'left';
    // and the small copy for sharing
    const k = small / PAPER_W;
    const sm = new OffscreenCanvas(small, Math.round(H * k));
    const sg = sm.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(c, 0, 0, sm.width, sm.height);
    out.push({ big: c, small: sm });
  }
  return out;
}

// the whole finish for one frame: turn, crop, date, border
export function finish(canvas, frame, index, roll, stock, when) {
  if (roll.mode !== 'larp') canvas = post(canvas, frame);
  let c = shape(canvas, frame.rot || 0, roll.crop || 'orig');
  if (roll.date && when) stamp(c, when);
  if (roll.border === 'white') c = whitePrint(c);
  else if (roll.border === 'strip') c = stripFrame(c, index, stock, { push: roll.push, marks: { [index]: { rating: roll.stampRating === false ? 0 : frame.rating | 0, keep: roll.stampKeep === false ? false : !!frame.keep } } });
  return c;
}

export async function jpeg(canvas, quality = 0.92) {
  const b = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  return new Uint8Array(await b.arrayBuffer());
}


// ---- what the editor does after the film: straighten, fade, vignette and sharpen (Edit side only)
export function post(src, f) {
  const a = f.adj;
  if (!a || !(a.angle || a.fade || a.vig || a.sharp)) return src;
  let c = src;
  if (a.angle) {
    const w = c.width, h = c.height, t = Math.abs((a.angle / 10) * Math.PI / 180);
    const s = Math.cos(t) + Math.sin(t) * (Math.max(w, h) / Math.min(w, h));
    const o = new OffscreenCanvas(w, h), g = o.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.translate(w / 2, h / 2); g.rotate((a.angle / 10) * Math.PI / 180); g.scale(s, s); g.drawImage(c, -w / 2, -h / 2);
    c = o;
  }
  if (a.fade || a.vig) {
    const w = c.width, h = c.height, o = new OffscreenCanvas(w, h), g = o.getContext('2d', { willReadFrequently: true });
    g.drawImage(c, 0, 0);
    const im = g.getImageData(0, 0, w, h), d = im.data;
    const fade = (a.fade || 0) / 100, vig = (a.vig || 0) / 100, cx = w / 2, cy = h / 2, rmax = Math.hypot(cx, cy);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        let k = 1, add = 0;
        if (vig) { const r = Math.hypot(x - cx, y - cy) / rmax, t = r < 0.3 ? 0 : (r - 0.3) / 0.7; k = 1 + vig * 0.95 * t * t; }
        if (fade) add = fade * 26;
        for (let j = 0; j < 3; j++) {
          let v = d[i + j] * k;
          if (vig > 0) v += 255 * (k - 1) * 0.35;
          if (fade) v = v * (1 - fade * 0.1) + add;
          d[i + j] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
      }
    }
    g.putImageData(im, 0, 0); c = o;
  }
  if (a.sharp > 0) {
    const w = c.width, h = c.height, amt = (a.sharp / 100) * 1.4;
    const bl = new OffscreenCanvas(w, h), bg = bl.getContext('2d');
    bg.filter = `blur(${Math.max(0.7, Math.max(w, h) / 2200)}px)`; bg.drawImage(c, 0, 0);
    const o = new OffscreenCanvas(w, h), g = o.getContext('2d', { willReadFrequently: true });
    g.drawImage(c, 0, 0);
    const im = g.getImageData(0, 0, w, h), d = im.data, b = bg.getImageData(0, 0, w, h).data;
    for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) { const v = d[i + j] + amt * (d[i + j] - b[i + j]); d[i + j] = v < 0 ? 0 : v > 255 ? 255 : v; }
    g.putImageData(im, 0, 0); c = o;
  }
  return c;
}
