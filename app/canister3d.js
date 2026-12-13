// Larproom's film canisters as real 3D objects, drawn tiny and scaled up with hard pixels so they look like game sprites.
// Everything here is Larproom's own design: a cylinder body in the film's colour, a cream label, metal caps, a spool and a leader tongue.
// One shared WebGL renderer draws all of them (a hero canister, live; the roster as small still sprites).
import * as THREE from './vendor/three.module.js';
import { LOOKS, lookOf } from './icons.js';

let R = null, failed = false;
const sprites = new Map();

function ramp(steps) {   // a hard-stepped light ramp is what makes toon shading look like pixel art
  const d = new Uint8Array(steps); for (let i = 0; i < steps; i++) d[i] = Math.round(70 + (185 * i) / (steps - 1));
  const t = new THREE.DataTexture(d, steps, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
}
function init() {
  if (R || failed) return R;
  try {
    const canvas = document.createElement('canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, preserveDrawingBuffer: true });
    renderer.setClearColor(0x000000, 0);
    const gradient = ramp(4);
    const scene = new THREE.Scene();
    const key = new THREE.DirectionalLight(0xffe4c4, 2.1); key.position.set(-3, 4, 5); scene.add(key);
    const fill = new THREE.DirectionalLight(0xc2509a, 0.55); fill.position.set(4, -1, 2); scene.add(fill);
    scene.add(new THREE.AmbientLight(0x9a88c0, 1.35));
    const cam = new THREE.PerspectiveCamera(28, 1, 0.1, 50); cam.position.set(0, 0.45, 10.6); cam.lookAt(0, 0.1, 0);
    R = { renderer, scene, cam, gradient, mats: {} };
  } catch (e) { failed = true; console.warn('3D canisters unavailable:', e.message); }
  return R;
}
export const available = () => !!init();

const toon = (color) => new THREE.MeshToonMaterial({ color, gradientMap: R.gradient });
const ink = new THREE.MeshBasicMaterial({ color: 0x0d0618, side: THREE.BackSide });

// the label: cream band, big speed number, name, process. Drawn small with the pixel font and kept un-smoothed.
function labelTexture(stock, look, detail = true) {
  const W = 236, H = 100, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  g.fillStyle = '#fff1d6'; g.fillRect(0, 0, W, H);
  g.fillStyle = look.colour; g.fillRect(0, 0, W, 12); g.fillRect(0, H - 12, W, 12);
  g.fillStyle = '#0d0618'; g.fillRect(0, 12, W, 3); g.fillRect(0, H - 15, W, 3);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#0d0618'; g.font = `${detail ? 28 : 40}px "Pixel Head"`; g.fillText(String(stock.iso), W / 2, detail ? 38 : 52);
  if (!detail) { const t0 = new THREE.CanvasTexture(c); t0.magFilter = t0.minFilter = THREE.NearestFilter; t0.generateMipmaps = false; t0.colorSpace = THREE.SRGBColorSpace; return t0; }
  const words = stock.name.replace(String(stock.iso), '').replace(/\s+/g, ' ').trim() || stock.brand;
  let size = 11; g.font = `${size}px "Pixel Head"`; while (g.measureText(words).width > W - 16 && size > 6) { size--; g.font = `${size}px "Pixel Head"`; }
  g.fillText(words.toUpperCase(), W / 2, 66);
  g.fillStyle = '#8a4a6a'; g.font = '8px "Pixel Head"'; g.fillText(stock.process, W / 2, 82);
  const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function buildCanister(stock, detail = true) {
  init(); if (!R) return null;
  const look = lookOf(stock), body = new THREE.Group();
  const metal = toon(0xb9aecb), dark = toon(0x2a1f3a);
  const add = (geo, mat, y = 0, outline = 1.045) => {
    const m = new THREE.Mesh(geo, mat); m.position.y = y; body.add(m);
    if (outline) { const o = new THREE.Mesh(geo, ink); o.position.y = y; o.scale.set(outline, 1 + (outline - 1) * 0.9, outline); body.add(o); }
    return m;
  };
  add(new THREE.CylinderGeometry(1, 1, 2.1, 24), toon(look.colour), 0, 1.05);
  // label wraps most of the way round the front
  const lab = new THREE.Mesh(new THREE.CylinderGeometry(1.012, 1.012, 1.2, 24, 1, true, -Math.PI * 0.45, Math.PI * 0.9), new THREE.MeshToonMaterial({ map: labelTexture(stock, look, detail), gradientMap: R.gradient, emissive: 0xfff1d6, emissiveMap: null, emissiveIntensity: 0.12 }));
  lab.position.y = -0.1; body.add(lab);
  add(new THREE.CylinderGeometry(1.08, 1.08, 0.2, 24), metal, 1.15, 1.05);
  add(new THREE.CylinderGeometry(1.08, 1.08, 0.2, 24), metal, -1.15, 1.05);
  add(new THREE.CylinderGeometry(0.72, 0.9, 0.12, 24), dark, 1.27, 0);
  add(new THREE.CylinderGeometry(0.3, 0.3, 0.55, 12), metal, 1.5, 1.08);
  add(new THREE.CylinderGeometry(0.12, 0.12, 0.2, 8), dark, 1.78, 0);
  // the leader tongue, poking out of the side
  const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.62, 0.05), toon(0x6a4636)); tongue.position.set(1.4, -0.1, 0.15); tongue.rotation.z = -0.06; body.add(tongue);
  for (let i = 0; i < 3; i++) { const hole = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.06), dark); hole.position.set(1.15 + i * 0.22, 0.14, 0.15); body.add(hole); const h2 = hole.clone(); h2.position.y = -0.34; body.add(h2); }
  return body;
}

// draw one pose into a canvas of w×h real pixels (the page scales it up, unsmoothed)
function shoot(body, w, h, rotY, tilt = 0.22, lift = 0, dist = 10.6) {
  const { renderer, scene, cam } = R;
  renderer.setPixelRatio(1); renderer.setSize(w, h, false);
  cam.position.z = dist; cam.aspect = w / h; cam.updateProjectionMatrix();
  body.rotation.set(tilt, rotY, 0.05); body.position.y = lift; scene.add(body);
  renderer.render(scene, cam); scene.remove(body);
}

// a small still sprite for the roster grid (cached)
export function sprite(stock, rotY = -0.5) {
  const k = stock.key + rotY;
  if (sprites.has(k)) return sprites.get(k);
  const body = buildCanister(stock, false);
  const c = document.createElement('canvas'); c.width = 64; c.height = 84; c.className = 'px';
  if (body) { shoot(body, 64, 84, rotY, 0.22, -0.05, 8.6); c.getContext('2d').drawImage(R.renderer.domElement, 0, 0); }
  sprites.set(k, c);
  return c;
}
export function spriteClone(stock, rotY) {
  const s = sprite(stock, rotY), c = document.createElement('canvas'); c.width = s.width; c.height = s.height; c.className = 'px'; c.getContext('2d').drawImage(s, 0, 0); return c;
}

// the big live one: turns slowly, bobs, and does a quick spin-and-hop when locked in
export function hero(stock, w = 120, h = 160) {
  const body = buildCanister(stock);
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.className = 'px hero3d';
  if (!body) return { canvas: c, stop() {}, lock() {}, swap() {} };
  let raf = 0, t0 = performance.now(), spin = 0, hop = 0, cur = body, dead = false, last = 0;
  const g = c.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function frame(now) {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    if (now - last < 1000 / 15) return;           // 15 frames a second: the chunky, hand-animated feel
    last = now;
    const t = (now - t0) / 1000;
    spin *= 0.9; hop = Math.max(0, hop - 0.12);
    const bob = reduce ? 0 : Math.sin(t * 2.6) * 0.07;
    const ry = (reduce ? -0.5 : -0.5 + Math.sin(t * 0.9) * 0.7 + t * 0.12) + spin;
    shoot(cur, w, h, ry, 0.2 + Math.sin(t * 1.3) * 0.04, bob + Math.sin(Math.min(1, hop) * Math.PI) * 0.5);
    g.clearRect(0, 0, w, h); g.drawImage(R.renderer.domElement, 0, 0);
  }
  raf = requestAnimationFrame(frame);
  return {
    canvas: c,
    stop() { dead = true; cancelAnimationFrame(raf); },
    lock() { spin = 9; hop = 1; },
    swap(stock2) { cur = buildCanister(stock2) || cur; spin = 3.5; },
  };
}
