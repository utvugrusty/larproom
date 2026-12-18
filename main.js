// Larproom: the app's window, its files, and the cards it reads from.
const { app, BrowserWindow, Menu, protocol, ipcMain, dialog, shell, net, screen } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');

const IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const RAW_EXT = new Set(['.nef', '.nrw', '.arw', '.srf', '.sr2', '.cr2', '.cr3', '.crw', '.raf', '.dng', '.orf', '.rw2', '.pef', '.srw', '.3fr', '.iiq', '.erf', '.kdc', '.mrw', '.x3f',
  '.rwl', '.raw', '.dcr', '.mef', '.mos', '.cap', '.fff', '.gpr', '.rwz', '.bay', '.ari', '.mdc', '.dc2', '.k25', '.kc2', '.dcs', '.cs1', '.ptx', '.pxn']);
// the repo is being renamed; ask the new name first, the old one after (GitHub forwards it)
const REPOS = ['utvugrusty/larproom', 'utvugrusty/g5-darkroom'];

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

// ---- where the app keeps its things: next to the app itself, so a flash drive carries everything
function portableBase() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) return process.env.PORTABLE_EXECUTABLE_DIR;   // Windows portable .exe
  if (process.env.APPIMAGE) return path.dirname(process.env.APPIMAGE);                     // Steam Deck / Linux AppImage
  if (!app.isPackaged) return path.join(__dirname, 'dev-home');
  const exe = app.getPath('exe');
  if (process.platform === 'darwin') {
    const i = exe.indexOf('.app/');
    const bundle = i > 0 ? exe.slice(0, i + 4) : exe;
    if (bundle.includes('/AppTranslocation/')) return null;  // macOS moved it somewhere read-only
    return path.dirname(bundle);
  }
  return path.dirname(exe);
}
function writable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const t = path.join(dir, '.write-test');
    fs.writeFileSync(t, '');
    fs.unlinkSync(t);
    return true;
  } catch { return false; }
}
let HOME, DATA, ROLLS, portable = true;
// the app used to be called G5 Darkroom: carry its things over once
function carryOver() {
  if (process.platform !== 'darwin' || !app.isPackaged) return;
  const exe = app.getPath('exe'), i = exe.indexOf('.app/');
  if (i < 0 || exe.includes('/AppTranslocation/')) return;
  const bundle = exe.slice(0, i + 4);
  if (path.basename(bundle) !== 'G5 Darkroom.app') return;
  const next = path.join(path.dirname(bundle), 'Larproom.app');
  try { if (!fs.existsSync(next)) fs.renameSync(bundle, next); } catch {}   // takes effect from the next launch
}
function setupDirs() {
  let base = portableBase();
  if (!base || !writable(path.join(base, 'data'))) {
    base = app.getPath('userData');
    const old = path.join(app.getPath('appData'), 'G5 Darkroom');
    try { if (!fs.existsSync(base) && fs.existsSync(old)) fs.renameSync(old, base); } catch {}
    portable = false;
  }
  HOME = base;
  DATA = path.join(base, 'data');
  ROLLS = path.join(base, 'Rolls');
  fs.mkdirSync(DATA, { recursive: true });
  fs.mkdirSync(ROLLS, { recursive: true });
  app.setPath('userData', path.join(DATA, 'electron'));  // keep even the browser's cache on the drive
}

function readJSON(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}
function writeJSON(p, v) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(v, null, 1));
  fs.renameSync(tmp, p);
}

// ---- cards
const isPhoto = (n) => { const x = path.extname(n).toLowerCase(); return RAW_EXT.has(x) || IMG_EXT.has(x); };
// a camera shooting RAW + JPEG writes both: the RAW is the photo, the JPEG is left out
function rawTwins(names) { const s = new Set(); for (const n of names) if (RAW_EXT.has(path.extname(n).toLowerCase())) s.add(path.basename(n, path.extname(n)).toLowerCase()); return s; }
async function listRaw(dir, depth = 0, out = []) {
  let ents;
  try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return out; }
  const twins = rawTwins(ents.map((e) => e.name));
  for (const e of ents) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth < 4) await listRaw(p, depth + 1, out);
    else if (e.isFile() && isPhoto(e.name) && !(IMG_EXT.has(path.extname(e.name).toLowerCase()) && twins.has(path.basename(e.name, path.extname(e.name)).toLowerCase()))) {
      try { const st = await fsp.stat(p); out.push({ path: p, name: e.name, size: st.size, mtime: st.mtimeMs }); } catch {}
    }
  }
  return out;
}
async function volumes() {
  const roots = [];
  if (process.platform === 'darwin') {
    for (const v of await fsp.readdir('/Volumes').catch(() => [])) roots.push(path.join('/Volumes', v));
  } else if (process.platform === 'win32') {
    for (let c = 68; c <= 90; c++) { const d = String.fromCharCode(c) + ':\\'; if (fs.existsSync(d)) roots.push(d); }
  } else {
    const user = os.userInfo().username;
    for (const base of [`/run/media/${user}`, `/media/${user}`, '/media', '/mnt']) {
      for (const v of await fsp.readdir(base).catch(() => [])) roots.push(path.join(base, v));
    }
  }
  return roots;
}
function importKey(f) { return `${f.name}|${f.size}|${Math.round(f.mtime / 1000)}`; }
async function scanCards() {
  const done = readJSON(path.join(DATA, 'imported.json'), {});
  const cards = [];
  for (const root of await volumes()) {
    const dcim = path.join(root, 'DCIM');
    if (!fs.existsSync(dcim)) continue;
    const files = (await listRaw(dcim)).sort((a, b) => a.mtime - b.mtime || a.name.localeCompare(b.name));
    for (const f of files) { f.importedIn = done[importKey(f)] || null; f.imported = !!f.importedIn; }
    cards.push({ root, name: path.basename(root) || root, files });
  }
  return cards;
}

// ---- rolls
function rollPath(dir, f) { return path.isAbsolute(f) ? f : path.join(dir, f); }
function nextRoll() {
  let n = 0;
  for (const d of fs.readdirSync(ROLLS)) { const m = /^Roll (\d+)/.exec(d); if (m) n = Math.max(n, +m[1]); }
  return n + 1;
}
function albumDir(name) {          // an album is a folder named for it; a second one with the same name gets a number
  const base = String(name || 'Album').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Album';
  let d = path.join(ROLLS, base), k = 2;
  while (fs.existsSync(d)) d = path.join(ROLLS, `${base} ${k++}`);
  return d;
}
function newRoll(meta) {
  if (meta && meta.mode === 'album') {
    const dir = albumDir(meta.name);
    fs.mkdirSync(dir, { recursive: true });
    const roll = { version: 1, created: Date.now(), ...meta, name: String(meta.name || path.basename(dir)).trim() || path.basename(dir) };
    writeJSON(path.join(dir, 'roll.json'), roll);
    return { dir, roll };
  }
  const n = nextRoll();
  const t = new Date();
  const day = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  const name = `Roll ${String(n).padStart(3, '0')}`;
  const dir = path.join(ROLLS, `${name} - ${day}`);
  fs.mkdirSync(dir, { recursive: true });
  const roll = { version: 1, name, number: n, created: Date.now(), ...meta };
  writeJSON(path.join(dir, 'roll.json'), roll);
  return { dir, roll };
}

// ---- updating from GitHub Releases: download the new app next to the data, swap it in after quitting
const ASSET_END = { darwin: '-mac.zip', win32: '-windows-portable.exe', linux: '-linux.AppImage' };
// "1.2.0" beats "1.2.0-beta.3", which beats "1.2.0-beta.2" and anything older
function newer(a, b) {
  const split = (v) => { const [base, pre] = String(v || '').replace(/^v/, '').split('-'); return { n: base.split('.').map(Number), pre: pre ? pre.split('.').map((x) => (/^\d+$/.test(x) ? +x : x)) : null }; };
  const A = split(a), B = split(b);
  for (let i = 0; i < 3; i++) { if ((A.n[i] || 0) !== (B.n[i] || 0)) return (A.n[i] || 0) > (B.n[i] || 0); }
  if (!A.pre || !B.pre) return !A.pre && !!B.pre;   // the full release is newer than its own beta
  for (let i = 0; i < Math.max(A.pre.length, B.pre.length); i++) {
    const x = A.pre[i], y = B.pre[i];
    if (x === y) continue;
    if (x === undefined) return false; if (y === undefined) return true;
    if (typeof x === 'number' && typeof y === 'number') return x > y;
    return String(x) > String(y);
  }
  return false;
}
// what gets replaced: the .app, the portable .exe or the AppImage. null when it can't be (not packaged,
// or macOS is running it from a read-only copy)
function updateTarget() {
  if (!app.isPackaged) return null;
  if (process.platform === 'darwin') {
    const exe = app.getPath('exe'), i = exe.indexOf('.app/');
    if (i < 0 || exe.includes('/AppTranslocation/')) return null;
    const bundle = exe.slice(0, i + 4);
    return writable(path.dirname(bundle)) ? bundle : null;
  }
  if (process.platform === 'win32') return process.env.PORTABLE_EXECUTABLE_FILE || null;
  if (process.platform === 'linux') return process.env.APPIMAGE || null;
  return null;
}
const updDir = () => path.join(DATA, 'update');
// on a flash drive, one folder runs everywhere: each Update also refreshes the other computers' apps that sit next to this one
const COMPANIONS = [
  { end: '-windows-portable.exe', file: 'Larproom (Windows).exe', not: 'win32' },
  { end: '-linux.AppImage', file: 'Larproom (Linux).AppImage', not: 'linux' },
];
let lastRelease = null;
async function fetchTo(url, file, progress) {
  if (!/^https:\/\/github\.com\/utvugrusty\/(larproom|g5-darkroom)\/releases\/download\//.test(url)) throw new Error('That download isn\'t from Larproom\'s releases.');
  const r = await net.fetch(url, { headers: { 'User-Agent': 'Larproom' } });
  if (!r.ok) throw new Error(`Download failed (${r.status})`);
  const total = +r.headers.get('content-length') || 0;
  const out = fs.createWriteStream(file);
  let got = 0, last = 0;
  const reader = r.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    if (!out.write(value)) await new Promise((res) => out.once('drain', res));
    if (got - last > 1 << 20) { last = got; progress(got, total); }
  }
  await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
  if (total && got !== total) throw new Error('The download was cut short. Try again.');
  return got;
}
async function updateCompanions(progress) {
  if (!portable || !lastRelease) return [];
  const done = [];
  for (const c of COMPANIONS) {
    if (process.platform === c.not) continue;
    const a = (lastRelease.assets || []).find((x) => x.name.endsWith(c.end));
    if (!a) continue;
    const dest = path.join(HOME, c.file), tmp = dest + '.download';
    try {
      await fetchTo(a.browser_download_url, tmp, (g, t) => progress(g, t || a.size, c.file));
      await fsp.chmod(tmp, 0o755).catch(() => {});
      await fsp.rename(tmp, dest);
      done.push(c.file);
    } catch (e) { await fsp.rm(tmp, { force: true }).catch(() => {}); }
  }
  return done;
}
let staged = null;     // path of the new app, ready to swap in
async function downloadUpdate(asset, progress) {
  if (!/^https:\/\/github\.com\/utvugrusty\/(larproom|g5-darkroom)\/releases\/download\//.test(asset.url)) throw new Error('That download isn\'t from Larproom\'s releases.');
  await fsp.rm(updDir(), { recursive: true, force: true });
  await fsp.mkdir(updDir(), { recursive: true });
  const file = path.join(updDir(), path.basename(asset.name));
  const r = await net.fetch(asset.url, { headers: { 'User-Agent': 'Larproom' } });
  if (!r.ok) throw new Error(`Download failed (${r.status})`);
  const total = +r.headers.get('content-length') || asset.size || 0;
  const out = fs.createWriteStream(file);
  let got = 0, last = 0;
  const reader = r.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    if (!out.write(value)) await new Promise((res) => out.once('drain', res));
    if (got - last > 1 << 20) { last = got; progress(got, total); }
  }
  await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
  if (total && got !== total) throw new Error('The download was cut short. Try again.');
  progress(got, total);
  if (process.platform === 'darwin') {
    const into = path.join(updDir(), 'new');
    await new Promise((res, rej) => execFile('/usr/bin/ditto', ['-x', '-k', file, into], (e) => (e ? rej(e) : res())));
    const appName = (await fsp.readdir(into)).find((n) => n.endsWith('.app'));
    if (!appName) throw new Error('The download had no app in it.');
    staged = path.join(into, appName);
  } else {
    await fsp.chmod(file, 0o755).catch(() => {});
    staged = file;
  }
  return true;
}
function installUpdate() {
  const target = updateTarget();
  if (!staged || !target) throw new Error('Nothing is ready to install.');
  const pid = process.pid;
  const log = path.join(updDir(), 'install.log');
  let child;
  if (process.platform === 'win32') {
    const bat = path.join(updDir(), 'install.cmd');
    fs.writeFileSync(bat, [
      '@echo off',
      ':wait',
      `tasklist /FI "PID eq ${pid}" | find "${pid}" >nul && (timeout /t 1 /nobreak >nul & goto wait)`,
      'set n=0',
      ':copy',
      `copy /y "${staged}" "${target}" >nul && goto done`,
      'set /a n+=1',
      'if %n% lss 20 (timeout /t 1 /nobreak >nul & goto copy)',
      ':done',
      `start "" "${target}"`,
    ].join('\r\n'));
    child = spawn('cmd.exe', ['/c', bat], { detached: true, stdio: 'ignore', windowsHide: true });
  } else {
    const q = (x) => `'${String(x).replace(/'/g, `'\\''`)}'`;
    const sh = path.join(updDir(), 'install.sh');
    const swap = process.platform === 'darwin'
      ? (() => {
          const dest = path.join(path.dirname(target), path.basename(staged));   // the new app keeps its own name
          return [`rm -rf ${q(target + '.old')}`, `mv ${q(target)} ${q(target + '.old')} && mv ${q(staged)} ${q(dest)} || mv ${q(target + '.old')} ${q(target)}`,
            `rm -rf ${q(target + '.old')}`, `xattr -dr com.apple.quarantine ${q(dest)} 2>/dev/null`, `open ${q(dest)}`];
        })()
      : [`cp -f ${q(staged)} ${q(target + '.new')} && chmod +x ${q(target + '.new')} && mv -f ${q(target + '.new')} ${q(target)}`, `nohup ${q(target)} >/dev/null 2>&1 &`];
    fs.writeFileSync(sh, ['#!/bin/sh', `exec >${q(log)} 2>&1`, `while kill -0 ${pid} 2>/dev/null; do sleep 0.5; done`, ...swap, ''].join('\n'), { mode: 0o755 });
    child = spawn('/bin/sh', [sh], { detached: true, stdio: 'ignore' });
  }
  child.unref();
  setTimeout(() => app.quit(), 200);
  return true;
}

// every RAW photo in these files and folders, oldest first
async function gather(paths) {
  const seen = new Set(), files = [];
  for (const p of paths) {
    let st; try { st = await fsp.stat(p); } catch { continue; }
    const found = st.isDirectory() ? await listRaw(p)
      : isPhoto(p) ? [{ path: p, name: path.basename(p), size: st.size, mtime: st.mtimeMs }] : [];
    for (const f of found) if (!seen.has(f.path)) { seen.add(f.path); files.push(f); }
  }
  files.sort((x, y) => x.mtime - y.mtime || x.name.localeCompare(y.name));
  const done = readJSON(path.join(DATA, 'imported.json'), {});
  for (const f of files) { f.importedIn = done[importKey(f)] || null; f.imported = !!f.importedIn; }
  return files;
}
// the menu bar: every shortcut has a place you can find it
function menuBar(win) {
  const send = (id) => () => win.webContents.send('menu', id);
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ label: 'Larproom', submenu: [
      { label: 'About Larproom', click: send('credits') },
      { label: 'Check for Updates…', click: send('updates') },
      { type: 'separator' },
      { label: 'Settings…', accelerator: 'Cmd+,', click: send('settings') },
      { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' },
    ] }] : []),
    { label: 'File', submenu: [
      { label: 'Import Photos…', accelerator: 'CmdOrCtrl+Shift+I', click: send('import') },
      { label: 'Export…', accelerator: 'CmdOrCtrl+Shift+E', click: send('export') },
      { type: 'separator' },
      { label: 'New Album…', click: send('new-album') },
      { label: 'Show Library Folder', click: send('rolls-folder') },
      ...(mac ? [] : [{ type: 'separator' }, { label: 'Settings…', accelerator: 'Ctrl+,', click: send('settings') }, { role: 'quit' }]),
    ] },
    { label: 'Edit', submenu: [
      { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: send('undo') }, { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z', click: send('redo') },
      { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
    ] },
    { label: 'Photo', submenu: [
      { label: 'Copy Settings…', click: send('copy-settings') },
      { label: 'Paste Settings', click: send('paste-settings') },
      { label: 'Sync Settings…', click: send('sync') },
      { label: 'Reset Edits', click: send('reset-edit') },
      { type: 'separator' },
      { label: 'Create Virtual Copy', click: send('virtual-copy') },
      { label: 'Remove Photo…', click: send('remove') },
    ] },
    { label: 'View', submenu: [
      { label: 'Library', click: send('library') },
      { label: 'Develop', click: send('develop') },
      { type: 'separator' },
      { label: 'Hide Side Panels', click: send('panels') },
      { type: 'separator' }, { role: 'togglefullscreen' },
    ] },
    { role: 'windowMenu' },
    { role: 'help', submenu: [
      { label: 'Keyboard Shortcuts', click: send('shortcuts') },
      { label: 'Larproom on GitHub', click: () => shell.openExternal('https://github.com/utvugrusty/larproom') },
    ] },
  ]));
}
function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: Math.min(1600, width), height: Math.min(1000, height), minWidth: 1000, minHeight: 640,
    backgroundColor: '#1c1c1e', title: 'Larproom', autoHideMenuBar: true, icon: path.join(__dirname, 'app', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false },
  });
  menuBar(win);
  // let the page write its last changes before the window goes
  let allowClose = false;
  win.on('close', (e) => { if (allowClose) return; e.preventDefault(); win.webContents.send('menu', 'before-close'); setTimeout(() => { allowClose = true; win.close(); }, 2000); });
  ipcMain.removeHandler('close-ok');
  ipcMain.handle('close-ok', () => { allowClose = true; win.close(); });
  win.loadURL('app://larproom/app/index.html');
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
    if (input.type === 'keyDown' && input.key === 'F12' ) win.webContents.toggleDevTools();
  });
  return win;
}

const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.lut': 'application/octet-stream' };

app.whenReady().then(() => {
  setupDirs();
  carryOver();
  const root = app.getAppPath();
  protocol.handle('app', async (req) => {
    const u = new URL(req.url);
    let file;
    if (u.host === 'larproom') file = path.join(root, decodeURIComponent(u.pathname));
    else return new Response('', { status: 404 });
    if (!file.startsWith(root)) return new Response('', { status: 403 });
    try {
      const body = await fsp.readFile(file);
      return new Response(body, { headers: {
        'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
        'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp',
        'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'no-cache' } });
    } catch { return new Response('', { status: 404 }); }
  });

  ipcMain.handle('info', () => ({ version: app.getVersion(), platform: process.platform, home: HOME, data: DATA, rolls: ROLLS, portable }));
  ipcMain.handle('settings:get', () => readJSON(path.join(DATA, 'settings.json'), {}));
  ipcMain.handle('settings:set', (e, s) => writeJSON(path.join(DATA, 'settings.json'), s));
  ipcMain.handle('readFile', async (e, p) => { const b = await fsp.readFile(p); return new Uint8Array(b.buffer, b.byteOffset, b.byteLength); });
  ipcMain.handle('writeFile', async (e, p, data) => { await fsp.mkdir(path.dirname(p), { recursive: true }); await fsp.writeFile(p, Buffer.from(data)); });
  ipcMain.handle('cards', () => scanCards());
  // one picker for folders and single photos. Mac lets one dialog do both; Windows and Linux can't, so ask which first
  ipcMain.handle('pickFolder', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    let props = ['openFile', 'openDirectory', 'multiSelections'];
    if (process.platform !== 'darwin') {
      const c = await dialog.showMessageBox(win, { type: 'question', message: 'Bring in a whole folder, or pick photos one by one?', buttons: ['A folder', 'Pick photos', 'Cancel'], defaultId: 0, cancelId: 2 });
      if (c.response === 2) return null;
      props = c.response === 0 ? ['openDirectory'] : ['openFile', 'multiSelections'];
    }
    const r = await dialog.showOpenDialog(win, { properties: props, title: 'Pick a folder or photos',
      filters: props.includes('openDirectory') && props.length === 1 ? undefined : [{ name: 'Photos', extensions: [...RAW_EXT, ...IMG_EXT].map((x) => x.slice(1)) }, { name: 'All files', extensions: ['*'] }] });
    if (r.canceled || !r.filePaths.length) return null;
    return { folder: r.filePaths.length === 1 ? r.filePaths[0] : null, files: await gather(r.filePaths) };
  });
  ipcMain.handle('rolls', () => {
    const out = [];
    for (const d of fs.readdirSync(ROLLS)) {
      const dir = path.join(ROLLS, d);
      const roll = readJSON(path.join(dir, 'roll.json'), null);
      if (!roll) continue;
      let mtime = 0; try { mtime = fs.statSync(path.join(dir, 'roll.json')).mtimeMs; } catch {}
      out.push({ dir, roll, mtime });
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  });
  ipcMain.handle('roll:save', (e, dir, roll) => { if (fs.existsSync(dir)) writeJSON(path.join(dir, 'roll.json'), roll); });
  ipcMain.handle('roll:path', (e, dir, f) => rollPath(dir, f));
  // make a roll: files from a card are copied into it; files from a folder stay where they are
  ipcMain.handle('roll:new', async (e, meta, files, copy) => {
    const { dir, roll } = newRoll(meta);
    const frames = [];
    const done = readJSON(path.join(DATA, 'imported.json'), {});
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      let ref = f.path;
      if (copy) {
        let name = f.name;
        while (fs.existsSync(path.join(dir, 'RAW', name))) name = '_' + name;
        await fsp.mkdir(path.join(dir, 'RAW'), { recursive: true });
        await fsp.copyFile(f.path, path.join(dir, 'RAW', name));
        await fsp.utimes(path.join(dir, 'RAW', name), new Date(), new Date(f.mtime)).catch(() => {});
        ref = `RAW/${name}`;
        done[importKey(f)] = roll.name;
      }
      frames.push({ file: ref, name: f.name, time: f.mtime, ev: 0, rot: 0, mark: null });
      e.sender.send('progress', { what: 'import', done: i + 1, of: files.length });
    }
    if (copy) writeJSON(path.join(DATA, 'imported.json'), done);
    roll.frames = frames;
    writeJSON(path.join(dir, 'roll.json'), roll);
    return { dir, roll };
  });
  // add photos to an album that's already there: always copied into the album's own folder
  ipcMain.handle('roll:add', async (e, dir, files) => {
    const full = path.resolve(dir);
    if (path.dirname(full) !== path.resolve(ROLLS)) throw new Error('That isn\'t an album folder.');
    const roll = readJSON(path.join(full, 'roll.json'), null);
    if (!roll) throw new Error('That album has no roll.json.');
    const done = readJSON(path.join(DATA, 'imported.json'), {});
    const have = new Set((roll.frames || []).map((f) => `${f.name}|${f.time}`));
    const frames = roll.frames || (roll.frames = []);
    await fsp.mkdir(path.join(full, 'RAW'), { recursive: true });
    let added = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      e.sender.send('progress', { what: 'import', done: i + 1, of: files.length });
      if (have.has(`${f.name}|${f.mtime}`)) continue;            // already in this album
      let name = f.name;
      while (fs.existsSync(path.join(full, 'RAW', name))) name = '_' + name;
      await fsp.copyFile(f.path, path.join(full, 'RAW', name));
      await fsp.utimes(path.join(full, 'RAW', name), new Date(), new Date(f.mtime)).catch(() => {});
      done[importKey(f)] = roll.name;
      frames.push({ file: `RAW/${name}`, name: f.name, time: f.mtime, ev: 0, rot: 0, mark: null });
      added++;
    }
    writeJSON(path.join(DATA, 'imported.json'), done);
    writeJSON(path.join(full, 'roll.json'), roll);
    return { dir: full, roll, added };
  });
  // delete a roll: to the Trash if the drive has one, and its photos can come in from the card again
  ipcMain.handle('roll:delete', async (e, dir) => {
    const full = path.resolve(dir);
    if (path.dirname(full) !== path.resolve(ROLLS)) throw new Error('That isn\'t a roll folder.');
    const roll = readJSON(path.join(full, 'roll.json'), null);
    if (roll) {
      const done = readJSON(path.join(DATA, 'imported.json'), {});
      for (const k of Object.keys(done)) if (done[k] === roll.name) delete done[k];
      writeJSON(path.join(DATA, 'imported.json'), done);
    }
    try { await shell.trashItem(full); return 'trash'; }
    catch { await fsp.rm(full, { recursive: true, force: true }); return 'deleted'; }
  });
  ipcMain.handle('open', (e, p) => shell.openPath(p));
  ipcMain.handle('resolve', async (e, paths) => ({ files: await gather((paths || []).filter((p) => typeof p === 'string')) }));
  ipcMain.handle('pickDir', async (e) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { properties: ['openDirectory', 'createDirectory'], title: 'Export to' });
    return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
  });
  // a photo's RAW file to the bin: only files inside the library
  ipcMain.handle('trash', async (e, p) => {
    const full = path.resolve(p);
    if (!full.startsWith(path.resolve(ROLLS) + path.sep)) throw new Error('That file isn\'t in the library.');
    try { await shell.trashItem(full); } catch { await fsp.rm(full, { force: true }); }
  });
  ipcMain.handle('openExternal', (e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
  ipcMain.handle('update:check', async (e, channel) => {
    const beta = channel === 'beta';   // beta also sees pre-releases; stable only sees the latest full release
    let r;
    for (const repo of REPOS) {
      r = await net.fetch(`https://api.github.com/repos/${repo}/releases${beta ? '?per_page=20' : '/latest'}`, { headers: { 'User-Agent': 'Larproom', Accept: 'application/vnd.github+json' } });
      if (r.status !== 404) break;
    }
    if (r.status === 404) return { latest: null, current: app.getVersion() };   // nothing released yet
    if (!r.ok) throw new Error(`GitHub said ${r.status}`);
    let j = await r.json();
    if (beta) {
      const all = (Array.isArray(j) ? j : []).filter((x) => !x.draft);
      if (!all.length) return { latest: null, current: app.getVersion() };
      j = all.reduce((best, x) => (newer(String(x.tag_name).replace(/^v/, ''), String(best.tag_name).replace(/^v/, '')) ? x : best));
    }
    lastRelease = j;
    const latest = String(j.tag_name || '').replace(/^v/, '');
    const asset = (j.assets || []).find((a) => a.name.endsWith(ASSET_END[process.platform] || '\0'));
    return { latest, current: app.getVersion(), newer: newer(latest, app.getVersion()), url: j.html_url, notes: j.body || '',
      asset: asset ? { url: asset.browser_download_url, name: asset.name, size: asset.size } : null, canInstall: !!asset && !!updateTarget() };
  });
  ipcMain.handle('update:download', async (e, asset) => {
    await downloadUpdate(asset, (done, of) => e.sender.send('progress', { what: 'update', done, of }));
    await updateCompanions((done, of, name) => e.sender.send('progress', { what: 'update', done, of, name }));
    return true;
  });
  ipcMain.handle('update:install', () => installUpdate());
  ipcMain.handle('quit', () => app.quit());

  createWindow();
});
app.on('window-all-closed', () => app.quit());
