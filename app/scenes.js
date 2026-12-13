// The two darkroom loading scenes, drawn as SVG so they look like the real thing.
// Both are driven by CSS variables the loader sets from real progress: --p (0 to 1) and, for printing, --q (progress through the current print).

const NS = 'http://www.w3.org/2000/svg';
const grad = (id, stops, dir = 'v') => `<linearGradient id="${id}" ${dir === 'v' ? 'x1="0" y1="0" x2="0" y2="1"' : 'x1="0" y1="0" x2="1" y2="0"'}>${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;

const CHROME = [[0, '#f4f6f8'], [0.22, '#9aa1aa'], [0.45, '#3f434a'], [0.55, '#d6dade'], [0.8, '#70757d'], [1, '#e9ecef']];

// the camera, back open, film going in
export function cameraSVG() {
  const lever = '<g class="cm-lever"><rect x="498" y="20" width="62" height="12" rx="6" fill="url(#cmChrome)"/><circle cx="505" cy="26" r="11" fill="url(#cmChrome)" stroke="#2a2d32"/><circle cx="505" cy="26" r="4" fill="#25282d"/></g>';
  const ridges = Array.from({ length: 24 }, (_, i) => { const a = i * 15 * Math.PI / 180; return `<line x1="${80 + Math.cos(a) * 12}" y1="${25 + Math.sin(a) * 12}" x2="${80 + Math.cos(a) * 16}" y2="${25 + Math.sin(a) * 16}" stroke="#2b2e34" stroke-width="1.6"/>`; }).join('');
  const rings = [0.55, 0.62, 0.7, 0.77, 0.84, 0.91, 0.97].map((o, i) => `<stop offset="${o}" stop-color="${i % 2 ? '#1b0d05' : '#4a2410'}"/>`).join('');
  return `<svg class="ld-art" viewBox="0 0 560 290" xmlns="${NS}" aria-hidden="true">
<defs>
${grad('cmChrome', CHROME)}
${grad('cmDark', [[0, '#2b2c31'], [1, '#101012']])}
${grad('cmRail', [[0, '#fafbfc'], [0.35, '#a5abb3'], [0.5, '#4b4f56'], [1, '#c9ced4']])}
<radialGradient id="cmFilm" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#150a04"/><stop offset="0.3" stop-color="#150a04"/>${rings}<stop offset="1" stop-color="#2a1409"/></radialGradient>
<radialGradient id="cmHub" cx="0.38" cy="0.32" r="0.8"><stop offset="0" stop-color="#fff"/><stop offset="0.4" stop-color="#a5abb3"/><stop offset="1" stop-color="#3a3d43"/></radialGradient>
<radialGradient id="cmGlow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffb070" stop-opacity=".5"/><stop offset="1" stop-color="#ffb070" stop-opacity="0"/></radialGradient>
<filter id="cmLeather" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.6 1.15"/><feComposite in2="SourceGraphic" operator="in"/></filter>
<filter id="cmInset"><feGaussianBlur stdDeviation="7"/></filter>
<pattern id="cmFilmPat" y="140" width="60" height="48" patternUnits="userSpaceOnUse">
  <rect width="60" height="48" fill="#6a3a14"/><rect width="60" height="48" fill="#8a5424" opacity=".35"/>
  <rect x="4" y="9" width="52" height="30" rx="1.5" fill="#43200b" opacity=".75"/><rect x="0" y="0" width="60" height="1.4" fill="#3a1c08"/><rect x="0" y="46.6" width="60" height="1.4" fill="#3a1c08"/>
  ${[3, 18, 33, 48].map((x) => `<rect x="${x}" y="2.4" width="8" height="5" rx="1.4" fill="#060304"/><rect x="${x}" y="40.6" width="8" height="5" rx="1.4" fill="#060304"/>`).join('')}
  <text x="7" y="45.8" font-family="monospace" font-size="4" fill="#ffb25a" opacity=".6">▸ 12</text>
</pattern>

</defs>
<!-- body -->
<rect x="1" y="34" width="558" height="255" rx="26" fill="#17171a" stroke="#383840" stroke-width="2"/>
<rect x="1" y="34" width="558" height="255" rx="26" fill="#000" filter="url(#cmLeather)" opacity=".75"/>
<!-- top plate -->
<rect x="28" y="4" width="504" height="46" rx="12" fill="url(#cmChrome)" stroke="#23252a" stroke-width="1.5"/>
<rect x="30" y="6" width="500" height="10" rx="5" fill="#fff" opacity=".35"/>
<circle cx="80" cy="25" r="19" fill="url(#cmChrome)" stroke="#23252a"/>${ridges}<circle cx="80" cy="25" r="8" fill="#2a2d33"/>
<circle cx="440" cy="26" r="13" fill="url(#cmChrome)" stroke="#23252a"/><circle cx="440" cy="26" r="7" fill="#c53a22" stroke="#6b1a0e"/>
<rect x="372" y="14" width="44" height="24" rx="4" fill="#15161a" stroke="#4a4d54"/>${[0, 1, 2, 3, 4, 5].map((i) => `<line x1="${380 + i * 7}" y1="18" x2="${380 + i * 7}" y2="${i % 2 ? 29 : 34}" stroke="#d6dade" stroke-width="1"/>`).join('')}
${lever}
<!-- opened back -->
<rect x="26" y="62" width="508" height="206" rx="16" fill="#040405"/>
<rect x="26" y="62" width="508" height="206" rx="16" fill="none" stroke="#000" stroke-width="14" filter="url(#cmInset)"/>
<rect x="26" y="62" width="508" height="206" rx="16" fill="none" stroke="#4a4d55" stroke-width="2"/>
<!-- light seals -->
<rect x="150" y="146" width="5" height="36" fill="#000"/><rect x="214" y="128" width="136" height="72" rx="3" fill="#0a0a0c" stroke="#2a2c31"/>
<!-- film -->
<svg class="cm-reveal" x="150" y="130" width="0" height="70" style="overflow:hidden"><g transform="translate(-150 -130)"><g class="cm-strip"><rect x="-1100" y="140" width="1900" height="48" fill="url(#cmFilmPat)"/></g></g></svg>
<rect x="150" y="140" width="0" height="48" fill="none"/>
<!-- gate rails and pressure plate shadow -->
<rect x="214" y="128" width="136" height="12" rx="3" fill="url(#cmRail)"/><rect x="214" y="188" width="136" height="12" rx="3" fill="url(#cmRail)"/>
<rect x="214" y="140" width="136" height="3" fill="#000" opacity=".5"/><rect x="214" y="185" width="136" height="3" fill="#000" opacity=".4"/>
<ellipse cx="282" cy="164" rx="70" ry="18" fill="url(#cmGlow)" class="cm-glow"/>
<!-- take-up spool -->
<circle cx="440" cy="164" r="66" fill="#08080a" stroke="#1d1e22" stroke-width="4"/>
<g class="cm-spin"><g class="cm-wound"><circle cx="440" cy="164" r="54" fill="url(#cmFilm)"/><rect x="438" y="106" width="4" height="9" fill="#ffb25a" opacity=".5"/></g>
<circle cx="440" cy="164" r="20" fill="url(#cmHub)" stroke="#23252a"/><rect x="424" y="162" width="32" height="4" rx="2" fill="#1b1d21"/><rect x="438" y="148" width="4" height="32" rx="2" fill="#1b1d21"/></g>
<circle cx="440" cy="164" r="4" fill="#d6dade"/>
</svg>`;
}

// printing: prints hang up on a line as they are done, one is always coming up in the tray
export function printSVG(n) {
  const sky = (id, a, b, c) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".56" stop-color="${b}"/><stop offset=".57" stop-color="${c}"/><stop offset="1" stop-color="#0d0705"/></linearGradient>`;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, x = 36 + 488 * t, y = (1 - t) ** 2 * 18 + 2 * (1 - t) * t * 64 + t * t * 18;
    pts.push({ x, y: y + 1, a: ((i * 37) % 7 - 3) * 0.9, v: i % 3, d: (i * 0.37) % 2.4 });
  }
  const cells = pts.map((p) => `<g class="pc" style="--a:${p.a}deg;--d:${p.d}s" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})"><g class="pc-in"><rect x="-1.6" y="-3" width="3.2" height="9" rx="1" fill="#8a6a3e"/><rect x="-15" y="3" width="30" height="40" fill="#f6f4ef" stroke="#0004" stroke-width=".6"/><rect x="-12" y="6" width="24" height="29" fill="url(#pv${p.v})"/></g></g>`).join('');
  return `<svg class="ld-art pr-art" viewBox="0 0 560 270" xmlns="${NS}" aria-hidden="true">
<defs>
${sky('pv0', '#1a2a55', '#d86a4a', '#2a1608')}${sky('pv1', '#3a4a8a', '#ffb070', '#1e1008')}${sky('pv2', '#1b3a52', '#7fd0c0', '#10241c')}
<radialGradient id="prSafe" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ff2a10" stop-opacity=".55"/><stop offset="1" stop-color="#ff2a10" stop-opacity="0"/></radialGradient>
<linearGradient id="prLiq" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b1a10"/><stop offset="1" stop-color="#1c0a06"/></linearGradient>
<linearGradient id="prTray" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4a52"/><stop offset=".5" stop-color="#1e1e22"/><stop offset="1" stop-color="#0d0d0f"/></linearGradient>
<linearGradient id="prPaper" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#cfc8bb"/></linearGradient>
<clipPath id="prInside"><path d="M110 168 H450 L474 226 H86 Z"/></clipPath>
</defs>
<ellipse cx="280" cy="120" rx="290" ry="150" fill="url(#prSafe)" opacity=".6"/>
<path d="M12 14 L36 18 Q280 64 524 18 L548 14" fill="none" stroke="#6a5a48" stroke-width="2"/>
${cells}
<!-- tray -->
<path d="M72 160 H488 L520 246 H40 Z" fill="url(#prTray)" stroke="#6a6a72" stroke-width="2"/>
<path d="M110 168 H450 L474 226 H86 Z" fill="url(#prLiq)"/>
<g clip-path="url(#prInside)">
  <g class="pr-paper"><path d="M196 178 H364 L382 218 H178 Z" fill="url(#prPaper)"/><path d="M204 182 H356 L370 212 H190 Z" fill="url(#pv1)" class="pr-image"/></g>
  <g class="pr-ripple"><ellipse cx="280" cy="198" rx="150" ry="14" fill="none" stroke="#ff8a66" stroke-width="1" opacity=".5"/><ellipse cx="280" cy="198" rx="100" ry="9" fill="none" stroke="#ff8a66" stroke-width="1" opacity=".4"/></g>
  <path d="M96 176 H470 L476 186 H92 Z" fill="#fff" opacity=".07"/>
</g>
<path d="M72 160 H488" stroke="#c9ced4" stroke-width="3"/>
</svg>`;
}
