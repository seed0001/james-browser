import { ipcMain, Menu, screen, WebContentsView } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A see-through layer over the whole window, above the web pages, where the browser draws its own menus, the site
// card and the toasts in the theme (ui/overlay.html), instead of Windows' plain menus. It's only as big as what it
// shows: the whole window while a menu or card is open (a click outside closes it), just the toasts' corner otherwise,
// and hidden when there's nothing. If it can't be shown, the menus fall back to Windows' own.
//   popup(template, { wc, callback, at })   same template as Menu.buildFromTemplate: label, click, enabled, type
//                                            ('separator' | 'checkbox'), checked, accelerator, role (undo … selectAll)
//   card(kind, data, onAnswer)  toast(text, kind)  looks(state)

const HERE = path.dirname(fileURLToPath(import.meta.url));
let view = null, win = null, ready = false, open = null, toasts = [], lastLooks = null, nextToast = 1;
const ROLES = { undo: ['Undo', 'Ctrl+Z'], redo: ['Redo', 'Ctrl+Y'], cut: ['Cut', 'Ctrl+X'], copy: ['Copy', 'Ctrl+C'], paste: ['Paste', 'Ctrl+V'], selectAll: ['Select all', 'Ctrl+A'], delete: ['Delete', ''] };
const send = (...a) => { if (view && !view.webContents.isDestroyed()) view.webContents.send('tell', ...a); };

export function start(w) {
  win = w;
  view = new WebContentsView({ webPreferences: { preload: path.join(HERE, 'overlay.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, transparent: true } });
  view.setBackgroundColor('#00000000');
  view.setVisible(false);
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  view.webContents.on('will-navigate', (e) => e.preventDefault());
  view.webContents.loadFile(path.join(HERE, 'ui', 'overlay.html')).then(() => { ready = true; if (lastLooks) send('looks', lastLooks); }).catch((err) => console.error('overlay', err.message));
  win.contentView.addChildView(view);
  win.on('resize', place);
  // The picture of a tab shown while the pointer rests on it: a second small layer, exactly its size, that takes no clicks.
  peekView = new WebContentsView({ webPreferences: { preload: path.join(HERE, 'overlay.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, transparent: true, focusable: false } });
  peekView.setBackgroundColor('#00000000'); peekView.setVisible(false);
  peekView.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  peekView.webContents.on('will-navigate', (e) => e.preventDefault());
  peekView.webContents.loadFile(path.join(HERE, 'ui', 'overlay.html'), { query: { peek: '1' } }).then(() => { peekReady = true; if (lastLooks) peekView.webContents.send('tell', 'looks', lastLooks); }).catch(() => {});
  win.contentView.addChildView(peekView);
}
let peekView = null, peekReady = false;
export function peek(d) {
  if (!peekReady || !win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize(), pw = 300, ph = d.pic ? 236 : 64;
  const x = Math.max(4, Math.min(Math.round(d.x), w - pw - 4)), y = Math.max(4, Math.min(Math.round(d.y), h - ph - 4));
  peekView.webContents.send('tell', 'peek', d);
  peekView.setBounds({ x, y, width: pw, height: ph });
  win.contentView.removeChildView(peekView); win.contentView.addChildView(peekView);
  peekView.setVisible(true);
}
export function unpeek() { if (peekView && !peekView.webContents.isDestroyed()) { peekView.setVisible(false); peekView.webContents.send('tell', 'peek', null); } }
const mine = (e) => view && e.sender === view.webContents;
// On top of every tab (new tabs are added after it), and as big as what it shows.
function place() {
  if (!view || !win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  if (open) { view.setBounds({ x: 0, y: 0, width: w, height: h }); }
  else if (toasts.length) { const tw = 380, th = Math.min(h, 24 + toasts.length * 70); view.setBounds({ x: Math.max(0, w - tw), y: Math.max(0, h - th), width: tw, height: th }); }
  const show = Boolean(open || toasts.length);
  if (show) { win.contentView.removeChildView(view); win.contentView.addChildView(view); }
  view.setVisible(show);
  if (open) view.webContents.focus();
}
export function looks(state) { lastLooks = state; if (ready) send('looks', state); if (peekReady) peekView.webContents.send('tell', 'looks', state); }

// Where to put it: under the pointer, in the window's own coordinates.
function pointer() { const c = screen.getCursorScreenPoint(), b = win.getContentBounds(); return { x: c.x - b.x, y: c.y - b.y }; }

export function popup(template, { wc = null, callback, at } = {}) {
  if (!ready || !win || win.isDestroyed()) { Menu.buildFromTemplate(template).popup({ window: win, callback }); return; }
  const acts = new Map(); let n = 0;
  const items = template.map((t) => {
    if (t.type === 'separator') return { type: 'separator' };
    const id = ++n, role = t.role && ROLES[t.role];
    acts.set(id, t.role ? () => wc?.[t.role === 'selectAll' ? 'selectAll' : t.role]?.() : t.click);
    return { id, label: String(role ? role[0] : t.label ?? '').replace(/&&/g, '&'), accel: (t.accelerator ?? (role ? role[1] : '')).replace('CmdOrCtrl', 'Ctrl'), enabled: t.enabled !== false, checked: t.type === 'checkbox' ? Boolean(t.checked) : undefined, heading: t.enabled === false && !t.click && !t.role };
  }).filter((x, i, a) => !(x.type === 'separator' && (i === 0 || a[i - 1].type === 'separator' || i === a.length - 1)));
  close(false);
  open = { kind: 'menu', acts, callback, wc };
  send('show', { kind: 'menu', items, at: at ?? pointer() });
  place();
}
// onClose: told however the card goes away (Escape, a click outside, something else opening).
export function card(kind, data, onAnswer, onClose) {
  if (!ready) return false;
  close(false);
  open = { kind, onAnswer, onClose };
  send('show', { kind, ...data, at: data.at ?? pointer() });
  place();
  return true;
}
export function close(callback = true) {
  if (!open) return;
  const was = open; open = null;
  send('hide');
  place();
  if (callback) was.callback?.();
  was.onClose?.();
  (was.wc && !was.wc.isDestroyed() ? was.wc : win?.webContents)?.focus();
}
// act: { label, act } puts a button on it ("Show").
const toastActs = new Map();
export function toast(text, kind = 'info', ms = 4000, act = null) {
  const id = nextToast++;
  if (act?.act) { toastActs.set(id, act.act); setTimeout(() => toastActs.delete(id), ms + 500); }
  toasts.push({ id, text: String(text).slice(0, 200), kind, ...(act?.label && { label: String(act.label) }) });
  if (toasts.length > 3) toasts.shift();
  send('toasts', toasts); place();
  setTimeout(() => { toasts = toasts.filter((t) => t.id !== id); send('toasts', toasts); setTimeout(place, 220); }, ms);
}

ipcMain.on('overlay-pick', (e, id) => { if (!mine(e) || !open) return; const fn = open.kind === 'menu' ? open.acts.get(Number(id)) : null; const cb = open.callback, back = open.wc && !open.wc.isDestroyed() ? open.wc : win?.webContents; open = null; send('hide'); place(); back?.focus(); try { fn?.(); } catch (err) { console.error('menu', err.message); } cb?.(); });
ipcMain.on('overlay-close', (e) => { if (mine(e)) close(); });
ipcMain.on('overlay-toast', (e, id) => { if (!mine(e)) return; const fn = toastActs.get(Number(id)); toastActs.delete(Number(id)); toasts = toasts.filter((t) => t.id !== Number(id)); send('toasts', toasts); setTimeout(place, 220); try { fn?.(); } catch (err) { console.error('toast', err.message); } });
ipcMain.on('overlay-answer', (e, value) => { if (mine(e) && open?.onAnswer) { try { open.onAnswer(value); } catch (err) { console.error('card', err.message); } } });
