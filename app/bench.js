// The bench: your rolls and what each is waiting for. And the loading of a new cassette.
import { h, S, go, say, toast, byKey, back, rollsAll, STAGES, stageIdx, NEXT, filmKind, clamp } from './core.js';
import { snd } from './sound.js';
import { openStation } from './stations.js';

export function Bench() {
  return {
    mount(root) {
      say('');
      const list = h('div.rolls', {}, h('div.emptybench', {}, 'Looking at the shelf…'));
      root.append(h('div.bench', {},
        h('div.side', {},
          h('div.wordmark', {}, 'LARPROOM', h('small', {}, 'A darkroom for your RAW photos. Load a roll, develop it, handle the strip, scan it.')),
          h('button.newbox', { onclick: () => { snd.click(); go(Loader()); } }, h('b', {}, 'Load a new roll'), h('span', {}, 'Pick a film, put up to 36 photos in the cassette')),
          h('div.flow', {}, h('b', {}, 'The way a roll goes'), h('br'), '1 · Load the cassette', h('br'), '2 · Develop it in the dark', h('br'), '3 · Hang it to dry', h('br'), '4 · Cut and sleeve the strips', h('br'), '5 · Look at it on the light table', h('br'), '6 · Scan what you like'),
          h('div.sp', { style: { flex: 1 } }),
          h('button.btn.ghost', { onclick: () => { snd.mute(snd.isOn()); toast(snd.isOn() ? 'Sound on' : 'Sound off'); } }, 'Sound on / off'),
          h('button.btn.ghost', { onclick: () => api.open(S.info.rolls) }, 'Open the Rolls folder')),
        list));
      rollsAll().then((rolls) => {
        list.replaceChildren(...(rolls.length ? rolls.map(({ dir, roll }, i) => rollCard(dir, roll, i)) : [h('div.emptybench', {}, h('h3', {}, 'The bench is clear'), 'Load your first roll to get started.')]));
      });
    },
  };
}
function rollCard(dir, roll, i) {
  const st = byKey(roll.stock), si = stageIdx(roll), done = si >= STAGES.length - 1;
  const del = h('button.x', { title: 'Delete this roll', onclick: async (e) => { e.stopPropagation(); if (confirm(`Delete ${roll.name}? Its photos in the roll folder go too.`)) { await api.deleteRoll(dir); go(Bench()); } } }, '✕');
  return h('button.roll', { style: { '--r': `${((i * 37) % 7 - 3) * 0.35}deg` }, onclick: () => { snd.paper(); openStation(dir, roll); } }, del,
    h('div.t', {}, h('b', {}, roll.name), h('span', {}, `${roll.frames.length} EXPOSURES`)),
    h('div.f', {}, `${st.brand} ${st.name} · ISO ${st.iso}${roll.process ? ' · push ' + (roll.process.push >= 0 ? '+' : '') + roll.process.push.toFixed(1) : ''}`),
    h('div.track', {}, ...STAGES.map((s, k) => h('i' + (k <= si ? '.on' : '') + (k === si + 1 ? '.now' : '')))),
    h('div.go', {}, h('span', { class: 'mono', style: { color: '#6b5233' } }, STAGES[si][1]), h('em', {}, done ? 'Light table →' : NEXT[STAGES[si][0]] + ' →')));
}

// ---------- loading a cassette: pick the film, then the photos
const CATS = [['all', 'All'], ['colour', 'Colour'], ['slide', 'Slide'], ['bw', 'Black & white'], ['fx', 'Cine & FX']];
const catOf = (s) => (s.kind === 'cine' || s.kind === 'xpro' ? 'fx' : filmKind(s));
const BOXC = { colour: '#d98a2b', slide: '#3a9a8e', bw: '#8d8d8d', fx: '#b8467a' };
export function Loader() {
  let stock = null, files = [], cap = 36, cat = 'all', q = '', grid, cass;
  const list = () => S.stocks.filter((s) => (cat === 'all' || catOf(s) === cat) && (!q || `${s.brand} ${s.name}`.toLowerCase().includes(q)));
  function paintBoxes() {
    grid.replaceChildren(...list().map((s) => h('button.fbox' + (stock && stock.key === s.key ? '.on' : ''), { onclick: () => { stock = s; snd.click(); paintBoxes(); paintCass(); }, title: (S.blurbs[s.key] || {}).line || s.note },
      h('i', { style: { '--c': BOXC[catOf(s)] } }), h('div', {}, h('small', {}, s.brand), h('b', {}, s.name), h('span', {}, `ISO ${s.iso} · ${s.process}`)))));
  }
  async function pick() { const r = await api.pickFolder(); if (r && r.files.length) setFiles(r.files); else if (r) toast('No RAW photos in there.'); }
  function setFiles(f) { files = f; snd.paper(); paintCass(); }
  async function load() {
    const use = files.slice(0, cap);
    say('Winding the film into the cassette…');
    try {
      const { dir, roll } = await api.newRoll({ mode: 'lab', stock: stock.key, cap, stage: 'loaded', flaws: {} }, use, true);
      snd.thud(); say(''); toast(`${roll.name} is loaded: ${use.length} exposures of ${stock.brand} ${stock.name}.`, 3200); go(Bench());
    } catch (e) { say(''); toast('Couldn’t load it: ' + e.message, 6000); }
  }
  function paintCass() {
    const n = Math.min(files.length, cap), digits = String(n).padStart(2, '0').split('');
    cass.replaceChildren(
      h('div.mono', {}, 'The cassette'), h('div', { style: { fontSize: '22px', fontWeight: 700 } }, stock ? `${stock.brand} ${stock.name}` : 'Pick a film first'),
      h('div', { style: { color: 'var(--dim)', fontSize: '13px', minHeight: '38px' } }, stock ? ((S.blurbs[stock.key] || {}).line || stock.note) : 'Each film has its own look, and it develops the way it does in real life.'),
      h('div.mono', {}, 'Exposures'), h('div.counter', {}, ...digits.map((d) => h('b', {}, d)), h('b', { style: { color: '#6b5233' } }, '/'), ...String(cap).split('').map((d) => h('b', { style: { color: '#9d8760' } }, d))),
      h('div.seg', {}, ...[12, 24, 36].map((c) => h('button' + (cap === c ? '.on' : ''), { onclick: () => { cap = c; paintCass(); } }, `${c} exp`))),
      h('div.pick', {}, h('b', {}, files.length ? `${files.length} photo${files.length === 1 ? '' : 's'} ready` : 'Photos for the roll'), files.length > cap ? `Only the first ${cap} fit. The rest stay out.` : 'Drop RAW files here, or', h('br'), h('button.btn.ghost', { style: { marginTop: '10px' }, onclick: pick }, files.length ? 'Choose different ones' : 'Choose photos or a folder')),
      h('div', { style: { flex: 1 } }),
      h('button.btn.amber', { disabled: !stock || !files.length, onclick: load }, 'Close the cassette'));
  }
  return {
    drop: (f) => setFiles(f),
    mount(root) {
      grid = h('div.boxes'); cass = h('div.cass');
      root.append(back(() => go(Bench())), h('div.title', {}, h('h2', {}, 'Load a roll')),
        h('div.loader', {}, h('div.shelf', {}, h('div.tools', {}, ...CATS.map(([k, n]) => h('button.chip' + (cat === k ? '.on' : ''), { onclick: () => { cat = k; for (const b of root.querySelectorAll('.chip')) b.classList.toggle('on', b.textContent === n); paintBoxes(); } }, n)),
          h('input', { type: 'search', placeholder: 'Find a film', oninput: (e) => { q = e.target.value.toLowerCase(); paintBoxes(); } })), grid), cass));
      paintBoxes(); paintCass(); say('Pick a film from the shelf, then add the photos you want on the roll.');
    },
    leave() { say(''); },
  };
}
