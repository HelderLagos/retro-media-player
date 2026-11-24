const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('player', {
  cmd: (name, arg) => ipcRenderer.invoke('cmd', name, arg),
  win: (action, arg) => ipcRenderer.send('win', action, arg),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  onQueue: (fn) => ipcRenderer.on('queue', (_e, q) => fn(q)),
  onSources: (fn) => ipcRenderer.on('sources', (_e, s) => fn(s)),
  loadSkin: (id) => ipcRenderer.invoke('skin:load', id),
  resize: (w, h) => ipcRenderer.send('skin:resize', w, h),
  openURL: (u) => ipcRenderer.send('openURL', u),
});
