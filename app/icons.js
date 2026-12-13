// Larproom's own film canister: flat and simple. A solid body in the stock's own colour (sampled from its
// look, so warm films come out warm and cool films cool), a label with the name and speed, plain caps.

const cache = new Map();

function rgb(s) { return s.match(/\d+/g).map(Number); }
function hsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// one solid colour per kind of look, so a glance tells you what the film does
export const LOOKS = {
  warm: { colour: '#d9822b', word: 'Warm' },
  soft: { colour: '#c9a08a', word: 'Soft' },
  pastel: { colour: '#7fb5a4', word: 'Pastel' },
  vivid: { colour: '#d23a4a', word: 'Vivid' },
  cool: { colour: '#3f8f5a', word: 'Cool & green' },
  neutral: { colour: '#5d7fa8', word: 'True colour' },
  tungsten: { colour: '#1f5f86', word: 'Tungsten' },
  xpro: { colour: '#9bc23a', word: 'Cross-processed' },
  red: { colour: '#b8321e', word: 'Redscale' },
  bw: { colour: '#2c2a28', word: 'Black & white' },
  bwsoft: { colour: '#6b6661', word: 'Soft B&W' },
  ir: { colour: '#4a2f4f', word: 'Infrared' },
};
const LOOK_OF = {
  warm: ['portra400', 'portra800', 'gold200', 'ultra100', 'kodachrome25', 'kodachrome64', 'kodachrome200', 'vista200', 'superia1600', 'elite200'],
  soft: ['portra160', 'portra160nc', 'portra400nc', 'astia100f', 'reala100'],
  pastel: ['pro400h', 'pro160c', 'pro800z'],
  vivid: ['ektar100', 'velvia50', 'velvia100', 'e100vs', 'portra160vc', 'portra400vc', 'portra400uc', 'extracolor100', 'elitechrome200', 'elitechrome400', 'precisa100', 'elite400'],
  cool: ['superia100', 'superia200', 'superia400', 'superia800', 'xtra800', 'sensia100', 'provia400x'],
  neutral: ['provia100f', 'provia400f', 'e100gx'],
  tungsten: ['cinestill800t', 'cinestill400t'],
  xpro: ['elite100xpro', 'superia200xpro', 'xproslide200'],
  red: ['redscale100'],
  bwsoft: ['xp2', 'bw400cn', 'retro100', 'panf50'],
  ir: ['hie', 'ir400'],
};
export function lookOf(stock) {
  for (const [k, list] of Object.entries(LOOK_OF)) if (list.includes(stock.key)) return LOOKS[k];
  if (stock.kind === 'bw' || stock.mono) return LOOKS.bw;
  if (stock.kind === 'xpro') return LOOKS.xpro;
  if (stock.balance === 3200) return LOOKS.tungsten;
  return LOOKS.neutral;
}

// A canister built the way a real one is: cylinder, rolled caps, a spool, the leader out of the side. Matte and softly shaded.
const curLook = () => 'min';
export function canister(stock, mode = curLook()) {
  const k = mode + ':' + stock.key;
  if (!cache.has(k)) cache.set(k, svg(stock, lookOf(stock), mode));
  return cache.get(k);
}
// the name without its speed, on one or two lines
function labelLines(stock) {
  const iso = String(stock.iso);
  let t = stock.name.split(' ').map((w) => (w.startsWith(iso) && w.length > iso.length && /^[A-Za-z]{2,}$/.test(w.slice(iso.length)) ? w.slice(iso.length) : w)).filter((w) => w !== iso).join(' ');
  if (t.replace(/[^A-Za-z]/g, '').length < 3) t = `${stock.brand} ${stock.name}`;
  if (t.length <= 9) return [t];
  const w = t.split(' ');
  let best = [t], bl = Infinity;
  for (let i = 1; i < w.length; i++) {
    const l = [w.slice(0, i).join(' '), w.slice(i).join(' ')], m = Math.max(l[0].length, l[1].length);
    if (m < bl) { bl = m; best = l; }
  }
  return best;
}

const charW = (c) => (/[A-Z0-9]/.test(c) ? 0.7 : c === ' ' ? 0.3 : 0.57);
function svg(stock, look, mode) {
  const max = mode === 'max';
  const lines = labelLines(stock);
  const widest = Math.max(...lines.map((l) => [...l].reduce((a, c) => a + charW(c), 0)));
  const size = Math.min(lines.length > 1 ? 15 : 18, Math.floor(70 / widest));
  const font = 'font-family="ui-sans-serif, system-ui, sans-serif" text-anchor="middle"';
  const y0 = lines.length === 1 ? 101 : 94;
  const name = lines.map((l, i) => `<text x="54" y="${y0 + i * (size + 1)}" ${font} font-weight="800" font-size="${size}" fill="#1b1714">${esc(l)}</text>`).join('');
  const word = esc(look.word.toUpperCase());
  const body = 'M12 46 V128 A42 11 0 0 0 96 128 V46 A42 11 0 0 1 12 46 Z';
  const topCap = 'M12 36 V46 A42 11 0 0 0 96 46 V36 Z';
  const botCap = 'M12 128 V138 A42 11 0 0 0 96 138 V128 A42 11 0 0 1 12 128 Z';
  const band = 'M12 70 V114 A42 11 0 0 0 96 114 V70 A42 11 0 0 1 12 70 Z';
  const metal = max
    ? '<stop offset="0" stop-color="#3c4350"/><stop offset=".06" stop-color="#f4f8ff"/><stop offset=".14" stop-color="#9aa6b8"/><stop offset=".25" stop-color="#262c37"/><stop offset=".38" stop-color="#dfe7f3"/><stop offset=".5" stop-color="#fff"/><stop offset=".6" stop-color="#a8b3c6"/><stop offset=".74" stop-color="#2a303b"/><stop offset=".87" stop-color="#cdd6e6"/><stop offset=".95" stop-color="#6b7586"/><stop offset="1" stop-color="#1d222b"/>'
    : '<stop offset="0" stop-color="#1c1b1a"/><stop offset=".28" stop-color="#4b4844"/><stop offset=".55" stop-color="#3c3a37"/><stop offset=".85" stop-color="#262523"/><stop offset="1" stop-color="#171615"/>';
  const shade = max ? [.6, .12, 0, 0, .3, .7] : [.4, .1, 0, 0, .2, .45];
  const shine = max ? `<g clip-path="url(#bd)">
    <rect x="15.5" y="40" width="4.5" height="104" fill="url(#st)" opacity=".85"/><rect x="21.5" y="40" width="1.4" height="104" fill="#fff" opacity=".4"/>
    <rect x="87.5" y="40" width="2.5" height="104" fill="url(#st)" opacity=".4"/>
    <path d="M12 46 A42 11 0 0 0 96 46" fill="none" stroke="#fff" stroke-width="1.2" opacity=".7"/>
    <path d="M12 128 A42 11 0 0 0 96 128" fill="none" stroke="#fff" stroke-width="1" opacity=".5"/></g>` : '';
  const s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160" width="120" height="160">
  <defs>
    <linearGradient id="mt" x1="0" x2="1" y1="0" y2="0">${metal}</linearGradient>
    <linearGradient id="sh" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#000" stop-opacity="${shade[0]}"/><stop offset=".14" stop-color="#000" stop-opacity="${shade[1]}"/><stop offset=".3" stop-color="#fff" stop-opacity="${max ? 0.16 : 0.08}"/><stop offset=".5" stop-color="#000" stop-opacity="${shade[3]}"/><stop offset=".82" stop-color="#000" stop-opacity="${shade[4]}"/><stop offset="1" stop-color="#000" stop-opacity="${shade[5]}"/></linearGradient>
    <linearGradient id="st" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".12" stop-color="#fff" stop-opacity="1"/><stop offset=".8" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="fl" x1="0" x2="1"><stop offset="0" stop-color="${max ? '#7a5238' : '#6a4a38'}"/><stop offset="1" stop-color="${max ? '#2c1a10' : '#4a3626'}"/></linearGradient>
    <clipPath id="bd"><path d="${topCap} ${body} ${botCap}"/><ellipse cx="54" cy="36" rx="42" ry="11"/></clipPath>
    <filter id="bl"><feGaussianBlur stdDeviation="2.4"/></filter>
  </defs>
  <ellipse cx="56" cy="148" rx="42" ry="6" fill="#000" opacity="${max ? 0.5 : 0.3}" filter="url(#bl)"/>
  <path d="M90 50 H106 L117 62 V120 H90 Z" fill="url(#fl)"/>
  ${[56, 64, 72, 80].map((y) => `<rect x="${y + 38}" y="53" width="4" height="3" rx=".6" fill="#0c0806" opacity=".85"/><rect x="${y + 38}" y="115" width="4" height="3" rx=".6" fill="#0c0806" opacity=".85"/>`).slice(0, 3).join('')}
  <path d="${body}" fill="${look.colour}"/>
  <path d="${band}" fill="#f4efe6"/>
  <text x="54" y="73" ${font} font-weight="800" font-size="20" fill="#fff"${max ? ' stroke="#00000040" stroke-width=".6"' : ''}>${stock.iso}</text>
  ${name}
  <text x="54" y="${y0 + (lines.length - 1) * (size + 1) + 12}" ${font} font-weight="600" font-size="7.5" fill="#7a7068" letter-spacing="1">${esc(stock.process)}</text>
  <text x="54" y="${word.length > 12 ? 131 : 132}" ${font} font-weight="700" font-size="${word.length > 12 ? 7 : 8.5}" fill="#ffffffd8" letter-spacing="1">${word}</text>
  <path d="${botCap}" fill="url(#mt)"/>
  <path d="${topCap}" fill="url(#mt)"/>
  <ellipse cx="54" cy="36" rx="42" ry="11" fill="url(#mt)"/>
  <ellipse cx="54" cy="36.6" rx="34.5" ry="8.4" fill="${max ? '#10131a' : '#1a1918'}"/>
  <ellipse cx="54" cy="37.6" rx="30" ry="6.6" fill="${max ? '#262c38' : '#2a2826'}"/>
  <rect x="44" y="17" width="20" height="19" fill="url(#mt)"/>
  <ellipse cx="54" cy="35.5" rx="10" ry="3.6" fill="${max ? '#0d1016' : '#1a1918'}"/>
  <rect x="44" y="17" width="20" height="18" fill="url(#mt)"/>
  <ellipse cx="54" cy="17" rx="10" ry="3.4" fill="url(#mt)"/>
  <ellipse cx="54" cy="17" rx="5.2" ry="1.7" fill="#0a0a0c"/>
  <ellipse cx="54" cy="29" rx="12.5" ry="4" fill="url(#mt)" opacity=".95"/>
  <rect x="42" y="29" width="24" height="3" fill="none"/>
  <g clip-path="url(#bd)"><rect x="12" y="25" width="84" height="130" fill="url(#sh)"/></g>
  <rect x="93" y="48" width="3.6" height="80" fill="#0a0706" opacity=".8"/>
  ${shine}
</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
}

// the canister as an <img>
const reg = new Map();
export function canImg(stock, cls = 'can-img') {
  const img = document.createElement('img');
  img.className = cls;
  img.alt = '';
  img.draggable = false;
  reg.set(stock.key, stock);
  img.dataset.sk = stock.key;
  img.src = canister(stock);
  return img;
}
// swap every canister on screen to the current look
export function refreshCans() {
  document.querySelectorAll('img.can-img[data-sk]').forEach((i) => { const st = reg.get(i.dataset.sk); if (!st) return; const u = canister(st); if (i.src !== u) i.src = u; });
}
