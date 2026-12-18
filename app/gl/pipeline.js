// Runs the shaders: one picture in, the edited picture out, on screen or read back for export.
import * as SH from './shaders.js';
import { geometry, wbMul, curve256, isLine, gradeTint, fresh } from '../model.js';
import { grainTile, parseLut, pushPull } from '../engine/film.js';

const PAD = 12;                   // pixels around a region, so blurs and sharpening see past its edge
const FEAT = 1024;                // long side of the small copy of the whole crop
const TILES = [1009, 1013, 1019, 1021];

export class Pipeline {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = (this.gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }));
    if (!gl) throw new Error('This computer has no WebGL 2, which Larproom needs to draw photos.');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('This graphics card can\u2019t render to floating-point images.');
    gl.getExtension('OES_texture_float_linear');
    this.max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.vao = gl.createVertexArray();
    this.P = {};
    for (const k of ['CONVERT', 'SCENE', 'FEAT', 'MAIN', 'POST', 'BLIT']) this.P[k] = this.program(SH[k]);
    this.targets = new Map(); this.luts = new Map(); this.grain = new Map();
    // stand-ins for samplers a pass doesn't need
    this.dummy3 = this.tex3(1, new Uint8Array([128, 128, 128]));
    this.brushTex = gl.createTexture(); this.brushKey = null; this.setBrush(null);
    this.curveTex = this.texture(256, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    this.curveKey = null;
    this.zero = this.texture(1, 1, gl.R32F, gl.RED, gl.FLOAT, gl.NEAREST, new Float32Array([0]));
  }
  program(fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, SH.VS], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Link: ' + gl.getProgramInfoLog(p));
    return { p, loc: new Map(), unit: 0 };
  }
  use(P) { this.gl.useProgram(P.p); P.unit = 0; this.cur = P; return this; }
  L(name) { const P = this.cur; if (!P.loc.has(name)) P.loc.set(name, this.gl.getUniformLocation(P.p, name)); return P.loc.get(name); }
  f(name, ...v) { const l = this.L(name); if (!l) return this; const gl = this.gl; [gl.uniform1f, gl.uniform1f, gl.uniform2f, gl.uniform3f, gl.uniform4f][v.length].call(gl, l, ...v); return this; }
  i(name, ...v) { const l = this.L(name); if (!l) return this; const gl = this.gl; [gl.uniform1i, gl.uniform1i, gl.uniform2i, gl.uniform3i, gl.uniform4i][v.length].call(gl, l, ...v); return this; }
  fv(name, n, arr) { const l = this.L(name); if (l) this.gl['uniform' + n + 'fv'](l, arr instanceof Float32Array ? arr : new Float32Array(arr)); return this; }
  iv(name, n, arr) { const l = this.L(name); if (l) this.gl['uniform' + n + 'iv'](l, arr instanceof Int32Array ? arr : new Int32Array(arr)); return this; }
  t(name, tex, target) { const gl = this.gl, u = this.cur.unit++; gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(target || gl.TEXTURE_2D, tex); const l = this.L(name); if (l) gl.uniform1i(l, u); return this; }
  texture(w, h, ifmt, fmt, type, filter, data = null, mips = false) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, t);
    if (mips) gl.texStorage2D(gl.TEXTURE_2D, 1 + Math.floor(Math.log2(Math.max(w, h))), ifmt, w, h);
    else gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  tex3(n, data) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_3D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, n, n, n, 0, gl.RGB, gl.UNSIGNED_BYTE, data);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
    return t;
  }
  // a picture to draw into, kept between frames while its size stays the same
  target(name, w, h, specs, mips = false) {
    const gl = this.gl, key = `${w}x${h}`;
    let T = this.targets.get(name);
    if (T && T.key === key) return T;
    if (T) { T.tex.forEach((t) => gl.deleteTexture(t)); gl.deleteFramebuffer(T.fbo); }
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    const tex = specs.map(([ifmt, fmt, type, filter], i) => { const t = this.texture(w, h, ifmt, fmt, type, filter, null, mips && i === 0); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); return t; });
    T = { fbo, tex, w, h, key, n: specs.length };
    this.targets.set(name, T); return T;
  }
  draw(T, vp, n = 1) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, T ? T.fbo : null);
    if (T) gl.drawBuffers(Array.from({ length: T.n }, (_, i) => (i < n ? gl.COLOR_ATTACHMENT0 + i : gl.NONE)));
    gl.viewport(...(vp || [0, 0, T.w, T.h]));
    gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ---------- the source picture: linear 16-bit RGB in, a float texture with mipmaps out
  setSource(img, meta = {}) {
    const gl = this.gl;
    const raw = gl.createTexture();
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, raw); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB16UI, img.width, img.height, 0, gl.RGB_INTEGER, gl.UNSIGNED_SHORT, img.data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const tex = this.texture(img.width, img.height, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR, null, true);
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    this.use(this.P.CONVERT).t('uRaw', raw);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]); gl.viewport(0, 0, img.width, img.height); gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, tex); gl.generateMipmap(gl.TEXTURE_2D);
    gl.deleteFramebuffer(fbo); gl.deleteTexture(raw);
    const src = { tex, w: img.width, h: img.height, full: { w: meta.width || img.width, h: meta.height || img.height }, gain: meta.gain || 1, baseEV: meta.baseEV || 0, tone: null };
    // a DNG's own tone curve, as 1024 steps over 0..1 of linear light
    if (meta.tone && meta.tone.length >= 4) {
      const T = meta.tone, n = T.length / 2, lut = new Float32Array(1024);
      for (let i = 0, k = 0; i < 1024; i++) { const x = i / 1023; while (k < n - 2 && T[(k + 1) * 2] < x) k++; const x0 = T[k * 2], y0 = T[k * 2 + 1], x1 = T[k * 2 + 2], y1 = T[k * 2 + 3]; lut[i] = x1 > x0 ? y0 + ((y1 - y0) * Math.min(1, Math.max(0, x - x0))) / (x1 - x0) : y1; }
      src.tone = this.texture(1024, 1, gl.R16F, gl.RED, gl.FLOAT, gl.LINEAR, lut);
    }
    return src;
  }
  freeSource(s) { if (s && s.tex) this.gl.deleteTexture(s.tex); if (s && s.tone) this.gl.deleteTexture(s.tone); }

  async lut(key) {
    if (!this.luts.has(key)) this.luts.set(key, (async () => this.tex3(33, parseLut(await (await fetch(`films/luts/${key}.lut`)).arrayBuffer())))());
    return this.luts.get(key);
  }
  grainTex(f, sigma) {
    const key = `${f}|${sigma}`;
    if (!this.grain.has(key)) {
      const gl = this.gl, T = TILES[f];
      this.grain.set(key, this.texture(T, T, gl.R32F, gl.RED, gl.FLOAT, gl.NEAREST, grainTile(f, sigma)));
      if (this.grain.size > 24) { const [k, t] = this.grain.entries().next().value; gl.deleteTexture(t); this.grain.delete(k); }
    }
    return this.grain.get(key);
  }
  // brush masks: up to 8 layers, each a coverage image laid over the source
  setBrush(b) {
    const gl = this.gl, key = b ? b.key : 'none';
    if (key === this.brushKey) return;
    this.brushKey = key;
    const w = b ? b.w : 1, h = b ? b.h : 1, data = new Uint8Array(w * h * 8);
    if (b) b.layers.forEach((L, i) => { if (L) data.set(L, i * w * h); });
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.brushTex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.R8, w, h, 8, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, gl.CLAMP_TO_EDGE);
  }
  setCurve(c) {
    const key = JSON.stringify(c);
    if (key === this.curveKey) return;
    this.curveKey = key;
    const M = curve256(c.m), ch = [curve256(c.r), curve256(c.g), curve256(c.b)], d = new Uint8Array(256 * 4);
    const at = (A, x) => { const p = x * 255, i = Math.min(254, Math.floor(p)), t = p - i; return A[i] * (1 - t) + A[i + 1] * t; };
    for (let i = 0; i < 256; i++) { for (let k = 0; k < 3; k++) d[i * 4 + k] = Math.round(at(ch[k], M[i]) * 255); d[i * 4 + 3] = 255; }
    const gl = this.gl; gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, this.curveTex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, d);
  }

  // ---------- one render
  // o: { src, edit, stock, outW, outH (the whole crop at this size), region [x, y, w, h] of it,
  //      dest (a target, or null for the screen buffer), at [x, y] in dest, clip, bg, seed, before }
  async render(o) {
    const gl = this.gl, src = o.src, e0 = o.edit;
    const e = o.before ? Object.assign(fresh(), { crop: e0.crop, orient: e0.orient, xform: e0.xform, lens: e0.lens }) : e0;
    const st = e.film.stock ? o.stock : null;
    const lut = st ? await this.lut(st.key) : this.dummy3;
    const G = geometry(src, e);
    const cropFW = e.crop.x1 - e.crop.x0, aspect = (cropFW * G.Ao) / (e.crop.y1 - e.crop.y0);
    // masks and spots, shared by the scene passes
    const masks = (e.masks || []).filter((m) => m.on !== false).slice(0, 8);
    const MT = new Int32Array(8), MA = new Float32Array(32), MB = new Float32Array(32), L1 = new Float32Array(32), L2 = new Float32Array(32), L3 = new Float32Array(32);
    masks.forEach((m, i) => {
      const a = m.adj || {};
      MT[i] = m.type === 'linear' ? 1 : m.type === 'radial' ? 2 : 3;
      if (m.type === 'linear') MA.set([m.a[0], m.a[1], m.b[0], m.b[1]], i * 4);
      else if (m.type === 'radial') { MA.set([m.c[0], m.c[1], m.rx, m.ry], i * 4); MB[i * 4] = m.angle || 0; MB[i * 4 + 1] = (m.feather ?? 50) / 100; }
      else MA[i * 4] = i;
      MB[i * 4 + 2] = m.invert ? 1 : 0; MB[i * 4 + 3] = (m.amount ?? 100) / 100;
      L1.set([a.exposure || 0, (a.temp || 0) / 100, (a.tint || 0) / 100, 0], i * 4);
      L2.set([(a.contrast || 0) / 100, (a.highlights || 0) / 100, (a.shadows || 0) / 100, (a.whites || 0) / 100], i * 4);
      L3.set([(a.blacks || 0) / 100, (a.saturation || 0) / 100, (a.clarity || 0) / 100, (a.dehaze || 0) / 100], i * 4);
    });
    this.setBrush(o.brush || null);
    const spots = (e.spots || []).slice(0, 32), SA = new Float32Array(128), SB = new Float32Array(128);
    spots.forEach((s, i) => { SA.set([s.x, s.y, s.sx, s.sy], i * 4); SB.set([s.r, (s.feather ?? 50) / 100, (s.opacity ?? 100) / 100, s.mode === 'clone' ? 0 : 1], i * 4); });
    const wb = wbMul(e.temp, e.tint), ex = 2 ** (e.exposure + (st ? st.ev : 0) + (src.baseEV || 0)) * (src.gain || 1);
    const scene = (T, q0, qd, n) => {
      this.use(this.P.SCENE).t('uSrc', src.tex).t('uBrush', this.brushTex, gl.TEXTURE_2D_ARRAY)
        .f('uQ0', ...q0).f('uQd', ...qd).f('uCrop', ...G.crop).f('uAo', G.Ao).f('uK', G.k).f('uDiag', G.diag).f('uSrcA', G.srcA)
        .i('uRot', G.rot).i('uFlip', G.flip ? 1 : 0)
        .f('uMul', wb[0] * ex, wb[1] * ex, wb[2] * ex).f('uLensVig', (e.lens.vignette / 100) * 1.3, 1.5 + 4 * (e.lens.midpoint / 100))
        .i('uMaskN', masks.length).iv('uMT', 1, MT).fv('uMA', 4, MA).fv('uMB', 4, MB).fv('uL1', 4, L1)
        .i('uSpotN', spots.length).fv('uSA', 4, SA).fv('uSB', 4, SB);
      const M = G.M; gl.uniformMatrix3fv(this.L('uM'), false, new Float32Array([M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]]));
      this.draw(T, null, n);
    };
    // 1. the whole crop, small
    const fw = aspect >= 1 ? FEAT : Math.max(16, Math.round(FEAT * aspect)), fh = aspect >= 1 ? Math.max(16, Math.round(FEAT / aspect)) : FEAT;
    const HF = [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR];
    const fs = this.target('featS', fw, fh, [HF], true);
    scene(fs, [0, 0], [1 / fw, 1 / fh], 1);
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, fs.tex[0]); gl.generateMipmap(gl.TEXTURE_2D);
    const ft = this.target('feat', fw, fh, [HF], true);
    this.use(this.P.FEAT).t('uScene', fs.tex[0]).f('uThr', st ? st.hal_thr : 0.97);
    this.draw(ft);
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, ft.tex[0]); gl.generateMipmap(gl.TEXTURE_2D);
    // 2. the region, at the size it's shown
    const [rx, ry, rw, rh] = o.region, W = rw + 2 * PAD, H = rh + 2 * PAD;
    const q0 = [(rx - PAD) / o.outW, (ry - PAD) / o.outH], qd = [1 / o.outW, 1 / o.outH];
    const rs = this.target('rScene', W, H, [HF, [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST], [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST]]);
    scene(rs, q0, qd, 3);
    const fl = Math.max(fw, fh), lg = (s) => Math.max(0, Math.log2(s / 0.8));
    const pp = st ? pushPull(e.film.push || 0) : { contrast: 1, sat: 1, shadow: 0, grain: 1 };
    const hsl = e.hsl, hslOn = [...hsl.h, ...hsl.s, ...hsl.l].some((v) => v);
    const rf = this.target('rFilm', W, H, [HF]);
    this.use(this.P.MAIN).t('uScene', rs.tex[0]).t('uMask1', rs.tex[1]).t('uMask2', rs.tex[2]).t('uFeatS', fs.tex[0]).t('uFeat', ft.tex[0]).t('uLut', lut, gl.TEXTURE_3D).t('uTC', src.tone || this.zero).i('uTCOn', src.tone ? 1 : 0)
      .f('uQ0', ...q0).f('uQd', ...qd)
      .f('uNR', e.detail.nr / 100, e.detail.nrDetail / 100, (e.detail.color / 100) * 0.6)
      .f('uDehaze', e.dehaze / 100).f('uClarity', e.clarity / 100).f('uTexture', e.texture / 100).f('uClarLod', lg(0.015 * fl)).f('uHazeLod', lg(0.04 * fl))
      .f('uHal', st ? st.halation * (e.film.halation / 100) : 0, st ? st.hal_thr : 1, lg(0.0056 * fw), 0).f('uHalTint', ...(st ? st.hal_tint : [1, 0.3, 0.1]))
      .f('uBloom', st ? (e.film.bloom / 100) * 0.9 : 0)
      .f('uTone', e.contrast / 100, e.highlights / 100, e.shadows / 100, 0).f('uWB', e.whites / 100, e.blacks / 100)
      .f('uSat', 1 + e.saturation / 100).f('uVib', e.vibrance / 100).f('uPush', pp.contrast, pp.sat, pp.shadow)
      .i('uHslOn', hslOn ? 1 : 0).fv('uHH', 1, hsl.h.map((v) => v / 100)).fv('uHS', 1, hsl.s.map((v) => v / 100)).fv('uHL', 1, hsl.l.map((v) => v / 100))
      .f('uFilm', st ? e.film.strength / 100 : 0)
      .i('uMaskN', masks.length).fv('uL2', 4, L2).fv('uL3', 4, L3).i('uShow', o.showMask ?? -1);
    this.draw(rf);
    // 3. the scan: sharpening, curve, grading, vignette, grain
    const scale = o.outW / Math.max(1, (G.rot % 2 ? src.full.h : src.full.w) * cropFW);
    this.setCurve(e.curve);
    const curveOn = !['m', 'r', 'g', 'b'].every((k) => isLine(e.curve[k]));
    const gr = e.grade, gradeOn = ['sh', 'mid', 'hi', 'all'].some((z) => gr[z].s || gr[z].l);
    let grain = 0, sig = 1, mono = false;
    if (st && st.grain > 0 && e.film.grain > 0) {
      grain = st.grain * pp.grain * (e.film.grain / 100);
      if (scale < 0.5) grain *= scale / 0.5;
      grain *= 1.7320508;
      const wholeW = o.outW / cropFW;
      sig = Math.max(0.2, Math.round(Math.min(4, (st.grain_size * (e.film.size / 100) * wholeW) / Math.min(src.full.w, src.full.h)) * 20) / 20);
      mono = !!st.mono;
    }
    const seed = (o.seed >>> 0) || 1, GO = new Int32Array(8);
    for (let f = 0; f < 4; f++) { GO[f * 2] = (Math.imul(seed, 2654435761 + f * 40503) >>> 7) % TILES[f]; GO[f * 2 + 1] = (Math.imul(seed ^ 0x5bd1e995, 2246822519 + f * 9973) >>> 9) % TILES[f]; }
    const gt = [0, 1, 2, 3].map((f) => (grain > 0 && (f === 0 || !mono) ? this.grainTex(f, sig) : this.zero));
    this.use(this.P.POST).t('uFilm', rf.tex[0]).t('uCurve', this.curveTex);
    for (let f = 0; f < 4; f++) this.t('uG' + f, gt[f]);
    const [ax, ay] = o.at || [0, 0], D = o.dest;
    const z = (k) => gradeTint(gr[k]);
    this.i('uPad', PAD, PAD).i('uVP', ax, ay).f('uQ0', ...q0).f('uQd', ...qd).f('uOut', o.outW, o.outH)
      .f('uSharp', (e.detail.amount / 100) * 1.1, Math.max(0.6, e.detail.radius * scale), 0.03 + 0.3 * (e.detail.detail / 100), e.detail.masking / 100)
      .i('uCurveOn', curveOn ? 1 : 0)
      .i('uGradeOn', gradeOn ? 1 : 0).f('uGSh', ...z('sh')).f('uGMid', ...z('mid')).f('uGHi', ...z('hi')).f('uGAll', ...z('all')).f('uGBal', 0.5 + (gr.balance / 100) * 0.25, 0.1 + 0.35 * (gr.blend / 100))
      .f('uVig', e.vignette.amount / 100, e.vignette.midpoint / 100, e.vignette.roundness / 100, e.vignette.feather / 100).f('uVigHL', e.vignette.highlights / 100).f('uAspect', aspect)
      .f('uGrain', grain).i('uMono', mono ? 1 : 0).iv('uGO', 2, GO).i('uGT', ...TILES)
      .i('uClip', o.clip ? 1 : 0).f('uBg', ...(o.bg || [0.11, 0.11, 0.12]));
    this.draw(D, [ax, ay, rw, rh]);
    return { aspect, scale };
  }

  // the screen: draw into a target the size of the canvas, then show it
  screen(w, h) { const gl = this.gl; return this.target('screen', w, h, [[gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST]]); }
  clear(T, rgb) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, T.fbo); gl.drawBuffers([gl.COLOR_ATTACHMENT0]); gl.viewport(0, 0, T.w, T.h); gl.clearColor(rgb[0], rgb[1], rgb[2], 1); gl.clear(gl.COLOR_BUFFER_BIT); }
  present(T) {
    const gl = this.gl;
    if (this.canvas.width !== T.w || this.canvas.height !== T.h) { this.canvas.width = T.w; this.canvas.height = T.h; }
    this.use(this.P.BLIT).t('uTex', T.tex[0]).i('uH', T.h);
    this.draw(null, [0, 0, T.w, T.h]);
  }
  // a small copy of part of a target, for the histogram
  sample(T, rect, max = 320) {
    const gl = this.gl, [x, y, w, h] = rect, k = Math.min(1, max / Math.max(w, h)), sw = Math.max(1, Math.round(w * k)), sh = Math.max(1, Math.round(h * k));
    const S = this.target('sample', sw, sh, [[gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR]]);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, S.fbo);
    gl.blitFramebuffer(x, y, x + w, y + h, 0, 0, sw, sh, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, S.fbo);
    const px = new Uint8Array(sw * sh * 4); gl.readPixels(0, 0, sw, sh, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return { w: sw, h: sh, data: px };
  }
  // the whole crop at a given size, read back in tiles: RGBA 8-bit, or 16-bit as floats
  async renderFull(o, W, H, deep = false, onTile) {
    const gl = this.gl, TS = Math.min(2048, this.max - 2 * PAD - 8);
    const out = deep ? new Float32Array(W * H * 4) : new Uint8ClampedArray(W * H * 4);
    const fmt = deep ? [gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST];
    const n = Math.ceil(W / TS) * Math.ceil(H / TS); let k = 0;
    for (let ty = 0; ty < H; ty += TS)
      for (let tx = 0; tx < W; tx += TS) {
        const tw = Math.min(TS, W - tx), th = Math.min(TS, H - ty);
        const T = this.target(deep ? 'tile16' : 'tile8', tw, th, [fmt]);
        await this.render({ ...o, outW: W, outH: H, region: [tx, ty, tw, th], dest: T, at: [0, 0], clip: false });
        gl.bindFramebuffer(gl.FRAMEBUFFER, T.fbo);
        const buf = deep ? new Float32Array(tw * th * 4) : new Uint8Array(tw * th * 4);
        gl.readPixels(0, 0, tw, th, gl.RGBA, deep ? gl.FLOAT : gl.UNSIGNED_BYTE, buf);
        for (let y = 0; y < th; y++) out.set(buf.subarray(y * tw * 4, (y + 1) * tw * 4), ((ty + y) * W + tx) * 4);
        k++; if (onTile) onTile(k / n);
        await new Promise((r) => setTimeout(r, 0));
      }
    this.drop(deep ? 'tile16' : 'tile8');
    return out;
  }
  drop(name) { const T = this.targets.get(name); if (!T) return; const gl = this.gl; T.tex.forEach((t) => gl.deleteTexture(t)); gl.deleteFramebuffer(T.fbo); this.targets.delete(name); }
}
