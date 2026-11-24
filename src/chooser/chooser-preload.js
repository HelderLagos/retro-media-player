const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('skins', {
  list: () => ipcRenderer.invoke('skins:list'),
  catalog: () => ipcRenderer.invoke('skins:catalog'),
  install: (url, fileName) => ipcRenderer.invoke('skins:install', url, fileName),
  apply: (id) => ipcRenderer.invoke('skins:apply', id),
  folder: () => ipcRenderer.invoke('skins:folder'),
  onChanged: (fn) => ipcRenderer.on('skins:changed', (_e, id) => fn(id)),
});
