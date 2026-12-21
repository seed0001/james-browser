// The overlay page's only way out (overlay.js): it is told what to show and says what was picked.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('browser', {
  on: (fn) => ipcRenderer.on('tell', (_e, what, value) => fn(what, value)),
  pick: (id) => ipcRenderer.send('overlay-pick', id),
  answer: (value) => ipcRenderer.send('overlay-answer', value),
  close: () => ipcRenderer.send('overlay-close'),
  toast: (id) => ipcRenderer.send('overlay-toast', id),
  do: () => {},
});
