import * as lab from './lab.js';
import { S, $, go, toast } from './core.js';
import { Bench } from './bench.js';
(async () => {
  S.root = $('#root');
  S.info = await api.info(); S.settings = await api.getSettings(); S.sep = /\\/.test(S.info.rolls || '') ? '\\' : '/';
  S.stocks = await lab.loadStocks();
  try { S.blurbs = await (await fetch('films/blurbs.json')).json(); } catch {}
  go(Bench());
  // photos dropped on the window go to the loader if it is open
  addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
  addEventListener('drop', async (e) => {
    e.preventDefault(); document.body.classList.remove('dragging');
    const paths = [...e.dataTransfer.files].map((f) => api.pathFor(f)).filter(Boolean);
    const r = await api.resolve(paths); if (!r.files.length) return toast('No RAW photos in that.');
    if (S.screen && S.screen.drop) S.screen.drop(r.files); else toast('Open "Load a new roll" first, then drop them in.');
  });
  window.__S = S; window.__go = go;
})();
