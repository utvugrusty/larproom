// The image pipeline, as GPU shaders. Everything runs on a full-screen triangle; each pass writes one picture.
//
//   scene   source → geometry (crop, straighten, transform, lens) → spot removal → white balance, exposure,
//           lens vignetting, the brightness and colour of the masks. Linear light. Also writes the masks' weights.
//   feat    the whole crop, small: log brightness, the highlights that halate and bloom, the haze veil.
//   main    noise reduction, dehaze, halation and bloom, then into the film's log: clarity, texture, contrast,
//           tone, colour mixer, and the film itself (or a neutral rendering when no film is chosen).
//   post    on the scan: sharpening, tone curve, colour grading, vignette, grain, clipping warnings.

export const VS = `#version 300 es
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); gl_Position = vec4(p, 0.0, 1.0); }`;

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D; precision highp sampler2DArray;
const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
const float CB = 0.0108;
float cin(float x) { return clamp((685.0 + 130.28834 * log(max(x, 0.0) * (1.0 - CB) + CB)) / 1023.0, 0.0, 1.0); }
vec3 cin3(vec3 v) { return vec3(cin(v.r), cin(v.g), cin(v.b)); }
const float MID = 0.4569794;
vec4 blur9(sampler2D t, vec2 q, float lod) {
  vec2 d = exp2(lod) / vec2(textureSize(t, 0));
  vec4 s = textureLod(t, q, lod) * 4.0;
  s += (textureLod(t, q + vec2(d.x, 0.0), lod) + textureLod(t, q - vec2(d.x, 0.0), lod) + textureLod(t, q + vec2(0.0, d.y), lod) + textureLod(t, q - vec2(0.0, d.y), lod)) * 2.0;
  s += textureLod(t, q + d, lod) + textureLod(t, q - d, lod) + textureLod(t, q + vec2(d.x, -d.y), lod) + textureLod(t, q + vec2(-d.x, d.y), lod);
  return s / 16.0;
}
`;

export const CONVERT = HEAD + `
uniform highp usampler2D uRaw;
out vec4 o;
void main() { uvec3 v = texelFetch(uRaw, ivec2(gl_FragCoord.xy), 0).rgb; o = vec4(vec3(v) / 65535.0, 1.0); }`;

export const SCENE = HEAD + `
uniform sampler2D uSrc; uniform sampler2DArray uBrush;
uniform vec2 uQ0, uQd;
uniform vec4 uCrop; uniform float uAo, uK, uDiag, uSrcA; uniform mat3 uM; uniform int uRot; uniform bool uFlip;
uniform vec3 uMul; uniform vec2 uLensVig;
uniform int uMaskN; uniform int uMT[8]; uniform vec4 uMA[8], uMB[8], uL1[8];
uniform int uSpotN; uniform vec4 uSA[32], uSB[32];
layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oM1; layout(location = 2) out vec4 oM2;
void main() {
  vec2 q = uQ0 + (gl_FragCoord.xy) * uQd;
  vec2 g = vec2((mix(uCrop.x, uCrop.z, q.x) - 0.5) * uAo, mix(uCrop.y, uCrop.w, q.y) - 0.5);
  vec3 h = uM * vec3(g, 1.0); vec2 p = h.xy / h.z;
  float r = length(p) / uDiag; p *= 1.0 - uK * r * r;
  vec2 o = vec2(p.x / uAo + 0.5, p.y + 0.5);
  bool inside = o.x >= 0.0 && o.x <= 1.0 && o.y >= 0.0 && o.y <= 1.0;
  if (uFlip) o.x = 1.0 - o.x;
  vec2 s = uRot == 1 ? vec2(o.y, 1.0 - o.x) : uRot == 2 ? vec2(1.0 - o.x, 1.0 - o.y) : uRot == 3 ? vec2(1.0 - o.y, o.x) : o;
  vec2 gx = dFdx(s), gy = dFdy(s);
  vec3 c = textureGrad(uSrc, s, gx, gy).rgb;
  vec2 m = vec2(uSrcA, 1.0);
  for (int i = 0; i < 32; i++) {
    if (i >= uSpotN) break;
    vec4 A = uSA[i], B = uSB[i];
    float d = length((s - A.xy) * m);
    if (d < B.x) {
      float w = (1.0 - smoothstep(B.x * (1.0 - B.y), B.x, d)) * B.z;
      vec2 su = s - A.xy + A.zw;
      vec3 c2 = textureGrad(uSrc, su, gx, gy).rgb;
      if (B.w > 0.5) { float lod = log2(max(1.0, B.x * float(textureSize(uSrc, 0).y) * 0.5)); c2 = max(c2 + textureLod(uSrc, s, lod).rgb - textureLod(uSrc, su, lod).rgb, 0.0); }
      c = mix(c, c2, w);
    }
  }
  float rr = clamp(r, 0.0, 1.0);
  c *= 1.0 + uLensVig.x * pow(rr, uLensVig.y);
  c *= uMul;
  float w[8];
  vec2 P = s * m;
  for (int i = 0; i < 8; i++) {
    w[i] = 0.0;
    if (i >= uMaskN) continue;
    vec4 A = uMA[i], B = uMB[i]; float v = 0.0;
    if (uMT[i] == 1) { vec2 a = A.xy * m, b = A.zw * m, ab = b - a; float t = dot(P - a, ab) / max(dot(ab, ab), 1e-8); v = 1.0 - smoothstep(0.0, 1.0, t); }
    else if (uMT[i] == 2) { vec2 d = P - A.xy * m; float cs = cos(-B.x), sn = sin(-B.x); d = vec2(cs * d.x - sn * d.y, sn * d.x + cs * d.y) / max(A.zw, vec2(1e-4)); v = 1.0 - smoothstep(1.0 - max(B.y, 0.001), 1.0, length(d)); }
    else if (uMT[i] == 3) { v = textureLod(uBrush, vec3(s, A.x), 0.0).r; }
    if (B.z > 0.5) v = 1.0 - v;
    w[i] = clamp(v * B.w, 0.0, 1.0);
    vec3 L = uL1[i].xyz * w[i];
    c *= exp2(L.x) * vec3(exp2(L.y), exp2(-L.z * 0.5), exp2(-L.y));
  }
  oC = inside ? vec4(max(c, 0.0), 1.0) : vec4(0.0);
  oM1 = vec4(w[0], w[1], w[2], w[3]); oM2 = vec4(w[4], w[5], w[6], w[7]);
}`;

export const FEAT = HEAD + `
uniform sampler2D uScene; uniform float uThr;
out vec4 o;
void main() {
  vec4 c = texelFetch(uScene, ivec2(gl_FragCoord.xy), 0);
  float l = dot(c.rgb, LW);
  o = c.a < 0.5 ? vec4(MID, 0.0, 0.0, 0.0) : vec4(cin(l), max(l - uThr, 0.0), max(l - 0.4, 0.0), min(c.r, min(c.g, c.b)));
}`;

export const MAIN = HEAD + `
uniform sampler2D uScene, uMask1, uMask2, uFeatS, uFeat, uTC; uniform sampler3D uLut; uniform bool uTCOn;
uniform vec2 uQ0, uQd;
uniform vec3 uNR;                       // luminance amount, luminance detail, colour amount
uniform float uDehaze, uClarity, uTexture, uClarLod, uHazeLod;
uniform vec4 uHal; uniform vec3 uHalTint; uniform float uBloom;   // amount, threshold, lod, - ; bloom amount
uniform vec4 uTone; uniform vec2 uWB;   // contrast, highlights, shadows, (none) ; whites, blacks
uniform float uSat, uVib; uniform vec3 uPush;
uniform bool uHslOn; uniform float uHH[8], uHS[8], uHL[8];
uniform float uFilm;                    // 0: neutral rendering; otherwise the film's strength
uniform int uMaskN; uniform vec4 uL2[8], uL3[8]; uniform int uShow;
out vec4 o;
const float BH[8] = float[8](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 280.0, 320.0);
float bump(float c, float mid, float wid) { float d = (c - mid) / wid; return exp(-d * d); }
float tone(float c, float hl, float sh, float wh, float bl) {
  c += sh * 0.16 * bump(c, 0.27, 0.2) + hl * 0.16 * bump(c, 0.74, 0.2);
  float t = max(0.0, 1.0 - c / 0.3); c += bl * 0.08 * t * t;
  t = max(0.0, (c - 0.7) / 0.3); c += wh * 0.08 * t * t;
  return clamp(c, 0.0, 1.0);
}
vec3 colour(vec3 c, float vib) {
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), d = mx - mn, l = (mx + mn) * 0.5;
  if (d < 1e-5) return c;
  float hh = mx == c.r ? mod((c.g - c.b) / d, 6.0) : mx == c.g ? (c.b - c.r) / d + 2.0 : (c.r - c.g) / d + 4.0;
  hh = mod(hh * 60.0 + 360.0, 360.0);
  float s = d / (1.0 - abs(2.0 * l - 1.0) + 1e-6), L = l;
  if (vib != 0.0) s *= vib > 0.0 ? 1.0 + vib * (1.0 - min(1.0, s)) * 0.9 : 1.0 + vib;
  if (uHslOn) {
    int lo = 7; for (int i = 0; i < 8; i++) if (BH[i] <= hh) lo = i;
    int hi = (lo + 1) % 8; float span = mod(BH[hi] - BH[lo] + 360.0, 360.0); if (span == 0.0) span = 360.0;
    float t = mod(hh - BH[lo] + 360.0, 360.0) / span;
    float H = mix(uHH[lo], uHH[hi], t), S = mix(uHS[lo], uHS[hi], t), V = mix(uHL[lo], uHL[hi], t);
    float sw = smoothstep(0.0, 0.12, s);           // greys don't get a hue
    hh = mod(hh + H * 30.0 * sw + 360.0, 360.0); s *= 1.0 + S; L += V * 0.25 * (1.0 - abs(2.0 * l - 1.0)) * sw;
  }
  s = clamp(s, 0.0, 1.0); L = clamp(L, 0.0, 1.0);
  float C = (1.0 - abs(2.0 * L - 1.0)) * s, X = C * (1.0 - abs(mod(hh / 60.0, 2.0) - 1.0)), mm = L - C * 0.5;
  int sec = int(hh / 60.0);
  vec3 r = sec == 0 ? vec3(C, X, 0) : sec == 1 ? vec3(X, C, 0) : sec == 2 ? vec3(0, C, X) : sec == 3 ? vec3(0, X, C) : sec == 4 ? vec3(X, 0, C) : vec3(C, 0, X);
  return r + mm;
}
vec3 srgb(vec3 v) { v = clamp(v, 0.0, 1.0); return mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, v)); }
float tc(float x) { return texture(uTC, vec2(clamp(x, 0.0, 1.0) * (1023.0 / 1024.0) + 0.5 / 1024.0, 0.5)).r; }
vec3 neutral(vec3 c) {                    // no film: a clean, even rendering from the same log
  vec3 lin = (pow(vec3(10.0), (c * 1023.0 - 685.0) / 300.0) - CB) / (1.0 - CB);
  if (uTCOn) {                            // the DNG's own curve, keeping each colour's hue (as Adobe's RGB tone does)
    vec3 v = clamp(lin, 0.0, 1.0); float mx = max(v.r, max(v.g, v.b)), mn = min(v.r, min(v.g, v.b)), Mx = tc(mx), Mn = tc(mn);
    vec3 o = mx > mn ? Mn + (Mx - Mn) * (v - mn) / (mx - mn) : vec3(Mx);
    return srgb(o);
  }
  vec3 x = max(lin, 0.0) * 0.8;
  return srgb((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14));
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 S = texelFetch(uScene, p, 0);
  if (S.a < 0.5) { o = vec4(0.0); return; }
  vec3 lin = S.rgb; vec2 q = uQ0 + (vec2(p) + 0.5) * uQd;
  vec4 m1 = texelFetch(uMask1, p, 0), m2 = texelFetch(uMask2, p, 0);
  float w[8] = float[8](m1.x, m1.y, m1.z, m1.w, m2.x, m2.y, m2.z, m2.w);
  vec4 L2 = vec4(0.0), L3 = vec4(0.0);
  for (int i = 0; i < 8; i++) { if (i >= uMaskN) break; L2 += uL2[i] * w[i]; L3 += uL3[i] * w[i]; }
  ivec2 sz = textureSize(uScene, 0) - 1;
  // noise: luminance (edge-preserving) and colour (borrowed from a softer copy)
  if (uNR.x > 0.0) {
    float l0 = log2(dot(lin, LW) + 1e-4), sr = mix(0.12, 0.9, uNR.x) * mix(1.3, 0.35, uNR.y), acc = 0.0, ws = 0.0;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      float l = log2(dot(texelFetch(uScene, clamp(p + ivec2(x, y), ivec2(0), sz), 0).rgb, LW) + 1e-4);
      float d = l - l0, wt = exp(-float(x * x + y * y) / 4.5 - d * d / (2.0 * sr * sr));
      acc += l * wt; ws += wt;
    }
    float ln = mix(l0, acc / ws, uNR.x);
    lin *= exp2(ln - l0);
  }
  if (uNR.z > 0.0) {
    vec3 cb = blur9(uFeatS, q, 1.0).rgb; float lb = dot(cb, LW), l = dot(lin, LW);
    if (lb > 1e-5) lin = mix(lin, cb * (l / lb), uNR.z);
  }
  // haze: lift off the veil (or lay one down)
  float dz = uDehaze + L3.w;
  if (dz != 0.0) {
    float veil = blur9(uFeat, q, uHazeLod).a;
    if (dz > 0.0) { float k = 0.85 * dz * clamp(veil * 1.4, 0.0, 0.9); lin = max(lin - k, 0.0) / (1.0 - k); float l = dot(lin, LW); lin = l + (lin - l) * (1.0 + 0.3 * dz); }
    else { float l = dot(lin, LW); lin = mix(lin, vec3(l) * 0.6 + 0.22, -dz * 0.45); }
  }
  // the film's glow: halation (red, round bright points) and bloom (soft, wide)
  float l = dot(lin, LW);
  if (uHal.x > 0.0) { float gv = blur9(uFeat, q, uHal.z).g; float own = l - uHal.y; if (own > 0.0) gv = max(gv - own, 0.0); lin += gv * uHal.x * uHalTint; }
  if (uBloom > 0.0) { float b = 0.55 * blur9(uFeat, q, uHal.z + 1.6).b + 0.45 * blur9(uFeat, q, uHal.z + 3.2).b; lin += b * uBloom * vec3(1.0, 0.95, 0.88); }
  l = dot(lin, LW);
  float sat = uSat * uPush.y * max(0.0, 1.0 + L3.y);
  if (sat != 1.0) lin = max(l + (lin - l) * sat, 0.0);
  // into the film's log
  vec3 c = cin3(lin); float Lc = cin(l);
  float cl = uClarity + L3.z;
  if (cl != 0.0) { float b = blur9(uFeat, q, uClarLod).r; float mid = 1.0 - pow(2.0 * Lc - 1.0, 2.0); c += cl * 0.9 * (Lc - b) * mid; }
  if (uTexture != 0.0) {
    float b = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) b += cin(dot(texelFetch(uScene, clamp(p + ivec2(x, y) * 2, ivec2(0), sz), 0).rgb, LW)) * ((x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0));
    b /= 16.0; c += uTexture * 1.4 * (Lc - b);
  }
  float csc = uPush.x * (1.0 + 0.6 * (uTone.x + L2.x));
  c = MID + (c - MID) * csc;
  if (uPush.z > 0.0) c -= uPush.z * max(vec3(MID) - c, 0.0);
  c = clamp(c, 0.0, 1.0);
  float hl = uTone.y + L2.y, sh = uTone.z + L2.z, wh = uWB.x + L2.w, bl = uWB.y + L3.x;
  if (hl != 0.0 || sh != 0.0 || wh != 0.0 || bl != 0.0) c = vec3(tone(c.r, hl, sh, wh, bl), tone(c.g, hl, sh, wh, bl), tone(c.b, hl, sh, wh, bl));
  if (uVib != 0.0 || uHslOn) c = colour(c, uVib);
  vec3 n = neutral(c);
  vec3 r = n;
  if (uFilm > 0.0) r = mix(n, texture(uLut, c * (32.0 / 33.0) + 0.5 / 33.0).rgb, uFilm);
  if (uShow >= 0) r = mix(r, vec3(1.0, 0.18, 0.12), w[uShow] * 0.55);
  o = vec4(r, 1.0);
}`;

export const POST = HEAD + `
uniform sampler2D uFilm, uCurve, uG0, uG1, uG2, uG3;
uniform ivec2 uPad, uVP; uniform vec2 uQ0, uQd, uOut;
uniform vec4 uSharp;                      // amount, radius (px), halo limit, masking threshold
uniform bool uCurveOn;
uniform vec4 uGSh, uGMid, uGHi, uGAll; uniform vec2 uGBal; uniform bool uGradeOn;
uniform vec4 uVig; uniform float uVigHL, uAspect;
uniform float uGrain; uniform bool uMono; uniform ivec2 uGO[4]; uniform ivec4 uGT;
uniform int uClip; uniform vec3 uBg;
out vec4 o;
const float GW[9] = float[9](0.0, 139.0, 223.0, 247.0, 253.0, 246.0, 203.0, 116.0, 0.0);
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) - uVP + uPad;
  vec4 F = texelFetch(uFilm, p, 0);
  if (F.a < 0.5) { o = vec4(uBg, 1.0); return; }
  vec3 c = F.rgb; vec2 q = uQ0 + (vec2(p) + 0.5) * uQd;
  if (uSharp.x > 0.0) {
    vec2 ts = 1.0 / vec2(textureSize(uFilm, 0)), at = (vec2(p) + 0.5) * ts, d = uSharp.y * ts;
    vec3 b = (texture(uFilm, at + vec2(d.x, 0.0)).rgb + texture(uFilm, at - vec2(d.x, 0.0)).rgb + texture(uFilm, at + vec2(0.0, d.y)).rgb + texture(uFilm, at - vec2(0.0, d.y)).rgb) * 0.15
           + (texture(uFilm, at + d * 0.7).rgb + texture(uFilm, at - d * 0.7).rgb + texture(uFilm, at + vec2(d.x, -d.y) * 0.7).rgb + texture(uFilm, at + vec2(-d.x, d.y) * 0.7).rgb) * 0.1;
    vec3 dt = c - b; float e = length(dt);
    float mask = uSharp.w > 0.0 ? smoothstep(uSharp.w * 0.04, uSharp.w * 0.1, e) : 1.0;
    dt = clamp(dt, -uSharp.z, uSharp.z);
    c += dt * uSharp.x * mask;
  }
  c = clamp(c, 0.0, 1.0);
  if (uCurveOn) { vec3 x = c * (255.0 / 256.0) + 0.5 / 256.0; c = vec3(texture(uCurve, vec2(x.r, 0.5)).r, texture(uCurve, vec2(x.g, 0.5)).g, texture(uCurve, vec2(x.b, 0.5)).b); }
  if (uGradeOn) {
    float l = dot(c, LW);
    float ws = 1.0 - smoothstep(uGBal.x - uGBal.y, uGBal.x, l), wh = smoothstep(uGBal.x, uGBal.x + uGBal.y, l), wm = clamp(1.0 - ws - wh, 0.0, 1.0);
    vec4 g = uGSh * ws + uGMid * wm + uGHi * wh + uGAll;
    c = clamp(c + g.rgb * (0.35 + 0.65 * sqrt(max(l, 0.0))) + g.w, 0.0, 1.0);
  }
  if (uVig.x != 0.0) {
    vec2 v = (q - 0.5) * 2.0; float ar = uAspect;
    float d = uVig.z >= 0.0 ? length(mix(v, v * vec2(ar, 1.0) / min(ar, 1.0), uVig.z)) : mix(length(v), max(abs(v.x), abs(v.y)), -uVig.z);
    float st = mix(0.3, 1.05, uVig.y), wd = mix(0.04, 0.8, uVig.w), f = smoothstep(st - wd * 0.5, st + wd * 0.5, d / 1.4142);
    if (uVig.x < 0.0) { float l = dot(c, LW); float keep = uVigHL * smoothstep(0.6, 1.0, l); c *= 1.0 + uVig.x * f * (1.0 - keep); }
    else c = mix(c, vec3(1.0), uVig.x * f);
  }
  if (uGrain > 0.0) {
    float l8 = clamp(dot(c, LW), 0.0, 1.0) * 255.0 / 32.0; int gi = min(int(l8), 7); float gf = l8 - float(gi);
    float s = uGrain * mix(GW[gi], GW[gi + 1], gf) / 256.0;
    ivec2 gp = ivec2(q * uOut);
    float k0 = texelFetch(uG0, (gp + uGO[0]) % uGT.x, 0).r;
    if (uMono) c += k0 * s;
    else {
      k0 *= 0.866;
      c += vec3(k0 + texelFetch(uG1, (gp + uGO[1]) % uGT.y, 0).r * 0.5, k0 + texelFetch(uG2, (gp + uGO[2]) % uGT.z, 0).r * 0.5, k0 + texelFetch(uG3, (gp + uGO[3]) % uGT.w, 0).r * 0.5) * s;
    }
  }
  c = clamp(c, 0.0, 1.0);
  if (uClip == 1) { if (max(c.r, max(c.g, c.b)) >= 0.996) c = vec3(1.0, 0.1, 0.1); else if (max(c.r, max(c.g, c.b)) <= 0.004) c = vec3(0.15, 0.35, 1.0); }
  o = vec4(c, 1.0);
}`;

export const BLIT = HEAD + `
uniform sampler2D uTex; uniform int uH;
out vec4 o;
void main() { ivec2 p = ivec2(gl_FragCoord.xy); p.y = uH - 1 - p.y; o = texelFetch(uTex, p, 0); }`;
