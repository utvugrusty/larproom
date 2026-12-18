// Import: from a memory card or a folder, into a new album or one that's there. Files are always copied.
import { h, icon, task, toast, select, check } from './ui.js';
import * as cat from './catalog.js';
import { C } from './catalog.js';
import { peek } from './raw.js';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function importPhotos(intoDir, dropped) {
  return new Promise(async (resolve) => {
    const veil = h('div.veil'), box = h('div.dialog.import');
    const hide = () => { veil.remove(); io.disconnect(); removeEventListener('keydown', esc, true); }, close = (v) => { hide(); resolve(v); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } };
    let files = [], sel = new Set(), source = null, skipDone = true;
    const io = new IntersectionObserver((ents) => { for (const en of ents) if (en.isIntersecting) { io.unobserve(en.target); loadThumb(en.target); } }, { rootMargin: '200px' });
    const thumbs = new Map();
    async function loadThumb(el) {
      const f = files[+el.dataset.i]; if (!f) return;
      try {
        if (!thumbs.has(f.path)) thumbs.set(f.path, peek(f.path).then(async (r) => { if (!r.jpeg) return null; const bm = await createImageBitmap(new Blob([r.jpeg], { type: 'image/jpeg' }), { resizeWidth: 240, resizeQuality: 'medium' }); const c = new OffscreenCanvas(bm.width, bm.height); c.getContext('2d').drawImage(bm, 0, 0); return URL.createObjectURL(await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 })); }));
        const u = await thumbs.get(f.path); if (u) el.querySelector('img').src = u;
      } catch {}
    }
    const sources = h('div.isrc'), grid = h('div.igrid'), count = h('span.hint'), go = h('button.btn.primary', { disabled: true }, 'Import');
    const name = h('input.text', { value: today(), placeholder: 'Album name' });
    const albums = C.albums.map((A) => [A.dir, A.roll.name]);
    let dest = intoDir && albums.some(([d]) => d === intoDir) ? 'existing' : 'new', destDir = intoDir || (albums[0] && albums[0][0]);
    const destBox = h('div.idest');
    const paintDest = () => destBox.replaceChildren(
      h('div.plabel', {}, 'Destination'),
      h('label.radio', {}, h('input', { type: 'radio', name: 'dest', checked: dest === 'new', onchange: () => { dest = 'new'; paintDest(); } }), 'New album'),
      dest === 'new' ? name : null,
      albums.length ? h('label.radio', {}, h('input', { type: 'radio', name: 'dest', checked: dest === 'existing', onchange: () => { dest = 'existing'; paintDest(); } }), 'Add to an album') : null,
      dest === 'existing' && albums.length ? select(albums, destDir, (v) => { destDir = v; }) : null,
      h('p.hint', {}, 'Photos are copied into the album\u2019s own folder. The originals stay where they are.'),
      check('Leave out photos already imported', skipDone, (v) => { skipDone = v; setFiles(files); }));
    function paintGrid() {
      grid.replaceChildren(...files.map((f, i) => {
        const el = h('label.icell' + (sel.has(i) ? '.on' : '') + (f.imported ? '.done' : ''), { 'data-i': i, title: f.importedIn ? `Already in ${f.importedIn}` : f.name },
          h('div.ph', {}, h('img', { alt: '' })), h('input', { type: 'checkbox', checked: sel.has(i), onchange: (e) => { e.target.checked ? sel.add(i) : sel.delete(i); el.classList.toggle('on', e.target.checked); paintCount(); } }), h('span', {}, f.name));
        io.observe(el); return el;
      }));
      if (!files.length) grid.append(h('div.empty', {}, source ? 'No photos here. Larproom takes RAW files, JPEG, PNG and WebP.' : 'Pick a card or a folder.'));
      paintCount();
    }
    const paintCount = () => { count.textContent = files.length ? `${sel.size} of ${files.length} checked` : ''; go.disabled = !sel.size; go.textContent = sel.size ? `Import ${sel.size}` : 'Import'; };
    function setFiles(list) { files = list; sel = new Set(files.map((f, i) => (!skipDone || !f.imported ? i : -1)).filter((i) => i >= 0)); paintGrid(); }
    async function paintSources() {
      sources.replaceChildren(h('div.plabel', {}, 'From'), h('p.hint', {}, 'Looking for cards\u2026'));
      const cards = await api.cards().catch(() => []);
      sources.replaceChildren(h('div.plabel', {}, 'From'),
        ...cards.map((c) => h('button.src' + (source === c.root ? '.on' : ''), { onclick: () => { source = c.root; setFiles(c.files); paintSources(); } }, h('span', {}, icon('import', 13), ' ', c.name), h('em', {}, `${c.files.filter((f) => !f.imported).length} new`))),
        cards.length ? null : h('p.hint', {}, 'No memory card found. A card needs a DCIM folder.'),
        h('button.btn.wide', { onclick: async () => { const r = await api.pickFolder(); if (r) { source = r.folder || 'picked'; setFiles(r.files); paintSources(); } } }, icon('folder'), 'Choose folder or photos\u2026'),
        h('button.link', { onclick: paintSources }, 'Look again'));
    }
    go.addEventListener('click', async () => {
      const chosen = files.filter((_, i) => sel.has(i));
      if (!chosen.length) return;
      const nm = name.value.trim() || today();
      hide();
      const off = api.onProgress((pr) => { if (pr.what === 'import') task(`Importing ${pr.done} of ${pr.of}`, pr.done / pr.of); });
      try {
        let A;
        if (dest === 'existing' && destDir) A = await cat.addTo(C.albums.find((a) => a.dir === destDir), chosen);
        else A = await cat.newAlbum(nm, chosen);
        task(null); toast(`Imported ${chosen.length} photo${chosen.length === 1 ? '' : 's'} into ${A.roll.name}.`);
        resolve(A);
      } catch (e) { task(null); toast('Import failed: ' + e.message, 7000); resolve(null); }
      finally { off(); }
    });
    box.append(h('h3', {}, 'Import photos'), h('div.ibody', {}, sources, h('div.imid', {}, h('div.ibar', {}, count, h('div.sp'), h('button.link', { onclick: () => { sel = new Set(files.map((_, i) => i)); paintGrid(); } }, 'Check all'), h('button.link', { onclick: () => { sel.clear(); paintGrid(); } }, 'Uncheck all')), grid), destBox),
      h('div.dfoot', {}, h('button.btn', { onclick: () => close(null) }, 'Cancel'), go));
    veil.append(box); document.body.append(veil); addEventListener('keydown', esc, true);
    paintDest(); paintSources();
    if (dropped && dropped.length) { source = 'dropped'; setFiles(dropped); } else paintGrid();
  });
}
