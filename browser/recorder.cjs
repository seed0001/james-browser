// The hidden recording page's only way out (recorder.js): the file in pieces, and when it has ended.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('recOut', {
  piece: (buf) => ipcRenderer.send('rec-piece', buf),
  ended: (why) => ipcRenderer.send('rec-ended', why ?? ''),
});
