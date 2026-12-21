const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('browser', {
  do: (name, ...args) => ipcRenderer.send('do', name, ...args),
  menu: (x, y) => ipcRenderer.send('menu', x, y),
  header: (h, left) => ipcRenderer.send('header', h, left),
  frame: (n) => ipcRenderer.send('frame', n),
  ask: (what, ...args) => ipcRenderer.invoke('ask', what, ...args),
  vault: (what, ...args) => ipcRenderer.invoke('vault', what, ...args),
  james: (what, ...args) => ipcRenderer.invoke('james', what, ...args),
  on: (fn) => ipcRenderer.on('tell', (_e, what, value) => fn(what, value)),
  desk: { hear: (buf) => ipcRenderer.send('desk-hear', buf), told: (id, what) => ipcRenderer.send('desk-told', id, what), on: (fn) => ipcRenderer.on('desk', (_e, m) => fn(m)) },
});
