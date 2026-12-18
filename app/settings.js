// Settings, updates and credits.
import { h, dialog, toast, task, seg, check } from './ui.js';
import * as cat from './catalog.js';
import { C } from './catalog.js';

async function updateFlow(box, quiet) {
  const say = (...kids) => box.replaceChildren(...kids);
  say(h('p.hint', {}, 'Checking GitHub\u2026'));
  let u;
  try { u = await api.checkUpdate(C.settings.channel || 'stable'); } catch (e) { say(h('p', {}, 'Couldn\u2019t check: ' + e.message)); return null; }
  if (!u.latest || !u.newer) { say(h('p', {}, `You have the newest ${C.settings.channel === 'beta' ? 'beta' : 'version'}: ${u.current}.`)); return u; }
  say(h('p', {}, `Larproom ${u.latest} is out. You have ${u.current}.`),
    u.canInstall ? h('button.btn.primary', { onclick: async () => {
      const off = api.onProgress((pr) => { if (pr.what === 'update') task(`Downloading Larproom ${u.latest}`, pr.done / (pr.of || 1)); });
      say(h('p.hint', {}, 'Downloading\u2026'));
      try { await api.downloadUpdate(u.asset); task(null); say(h('p', {}, 'Ready. Larproom restarts to finish.'), h('button.btn.primary', { onclick: () => api.installUpdate().catch((e) => toast('Couldn\u2019t install: ' + e.message, 6000)) }, 'Restart now')); }
      catch (e) { task(null); say(h('p', {}, 'Download failed: ' + e.message)); }
      finally { off(); }
    } }, `Download ${u.latest}`) : h('button.btn', { onclick: () => api.openExternal(u.url) }, 'Open the download page'));
  return u;
}
export async function settingsDialog(updatesFirst) {
  const upd = h('div.upd');
  const body = h('div.settings', {},
    h('div.erow', {}, h('div.plabel', {}, 'Updates'),
      seg([['stable', 'Stable'], ['beta', 'Beta']], C.settings.channel || 'stable', (v) => { C.settings.channel = v; cat.saveSettings(); updateFlow(upd); }),
      h('p.hint', {}, 'Beta gets new features first, and sometimes new bugs.'), upd,
      check('Check for updates when Larproom starts', C.settings.autoUpdate !== false, (v) => { C.settings.autoUpdate = v; cat.saveSettings(); })),
    h('div.erow', {}, h('div.plabel', {}, 'Editing'),
      check('Auto tone a RAW photo the first time it opens', C.settings.autoTone !== false, (v) => { C.settings.autoTone = v; cat.saveSettings(); }),
      h('p.hint', {}, 'Sets exposure, contrast and the tones to a natural starting point, as Lightroom\u2019s auto tone does. JPEG and PNG photos, and DNGs that carry their own look (iPhone ProRAW), are left as they are.')),
    h('div.erow', {}, h('div.plabel', {}, 'Library'), h('p.hint', {}, C.info.rolls), h('button.btn', { onclick: () => api.open(C.info.rolls) }, 'Show the library folder')),
    h('div.erow', {}, h('div.plabel', {}, 'About'), h('p', {}, `Larproom ${C.info.version}`), h('button.link', { onclick: aboutDialog }, 'Credits and licences')));
  if (updatesFirst) updateFlow(upd); else upd.append(h('button.btn', { onclick: () => updateFlow(upd) }, 'Check for updates'));
  await dialog('Settings', body, [{ label: 'Close', primary: true }]);
}
export function aboutDialog() {
  const link = (t, u) => h('a', { href: '#', onclick: (e) => { e.preventDefault(); api.openExternal(u); } }, t);
  dialog('Larproom', h('div.about', {},
    h('p', {}, `Version ${C.info.version}. A RAW photo editor with real film emulation. By Willy.G5, free software under the GNU GPL v2.`),
    h('p', {}, 'The 68 film stocks, their colour tables and the darkroom maths (log encoding, halation, grain) come from ', link('M-Film', 'https://github.com/HNGSeries/mfilm-canon-film-simulation'), ' (GPL-2.0). Some stocks\u2019 colour comes from ', link('spektrafilm', 'https://github.com/andreavolpato/spektrafilm'), ' by Andrea Volpato and ', link('Pat David\u2019s film LUTs', 'https://github.com/patdavid/Film-Luts'), ' (CC BY-SA 4.0).'),
    h('p', {}, 'RAW files are read with ', link('LibRaw', 'https://www.libraw.org'), ' through ', link('libraw-wasm', 'https://github.com/ybouane/LibRaw-Wasm'), '.'),
    h('p.hint', {}, 'Film names are the trademarks of their makers and are used only to say which film a look is modelled on. Larproom is not connected with Kodak, Fujifilm, Ilford, CineStill or any film maker.')), [{ label: 'Close', primary: true }]);
}
export async function checkUpdatesQuietly() {
  if (C.settings.autoUpdate === false) return;
  const day = new Date().toDateString();
  if (C.settings.lastUpdateCheck === day) return;
  C.settings.lastUpdateCheck = day; cat.saveSettings();
  try { const u = await api.checkUpdate(C.settings.channel || 'stable'); if (u && u.newer) toast(`Larproom ${u.latest} is out.`, 8000, { label: 'Update', fn: () => settingsDialog(true) }); } catch {}
}
