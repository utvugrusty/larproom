const { contextBridge, ipcRenderer, webUtils } = require('electron');

const call = (name) => (...a) => ipcRenderer.invoke(name, ...a);
contextBridge.exposeInMainWorld('api', {
  info: call('info'),
  getSettings: call('settings:get'),
  setSettings: call('settings:set'),
  readFile: call('readFile'),
  writeFile: call('writeFile'),
  cards: call('cards'),
  pickFolder: call('pickFolder'),
  resolve: call('resolve'),
  pickImage: call('pickImage'),
  pathFor: (f) => webUtils.getPathForFile(f),
  rolls: call('rolls'),
  saveRoll: call('roll:save'),
  rollPath: call('roll:path'),
  newRoll: call('roll:new'),
  addPhotos: call('roll:add'),
  deleteRoll: call('roll:delete'),
  open: call('open'),
  openExternal: call('openExternal'),
  checkUpdate: call('update:check'),
  downloadUpdate: call('update:download'),
  installUpdate: call('update:install'),
  quit: call('quit'),
  onMenu: (fn) => ipcRenderer.on('menu', (e, id) => fn(id)),
  onProgress: (fn) => { const h = (e, p) => fn(p); ipcRenderer.on('progress', h); return () => ipcRenderer.off('progress', h); },
});
