// Electron's starting file for checks: the same browser (browser/main.js) with its window never put on screen.
import { app, BrowserWindow } from 'electron';
for (const name of ['show', 'showInactive', 'focus', 'moveTop', 'maximize', 'restore']) BrowserWindow.prototype[name] = () => {};
app.on('browser-window-created', (_e, w) => { w.setSkipTaskbar(true); w.hide(); });
await import('../browser/main.js');
