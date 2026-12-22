import { app, BrowserWindow, Tray, clipboard, desktopCapturer, dialog, ipcMain, Menu, nativeImage, nativeTheme, screen, session, shell, WebContentsView } from 'electron';
import os from 'node:os';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { config, INSTALLED } from '../src/config.js';
import * as data from './data.js';
import { isPrivateUrl, searchUrl, toUrl } from './address.js';
import * as james from './james.js';
import * as signins from './signins.js';
import * as updates from './updates.js';
import * as looks from './looks.js';
import * as overlay from './overlay.js';
import * as record from './record.js';
import * as extensions from './extensions.js';
import * as recorder from './recorder.js';

// The app: James, and the browser he and the owner share. It opens on his own pages (ui/james.js: live, memory, persona,
// model, Discord, voice); every other tab is a real Chromium page. Everything a person can do here
// is a function in `does`, and the buttons, the keys, the menus and James (hands.js) all call the same ones.
// Two separate sets of sign-ins: "main" is the owner's, used by the owner and by James on the owner's word; "guests" is an
// empty one James uses when somebody else in the call asks him for something.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ICON = path.join(HERE, 'ui', 'icon.png');
const quiet = process.argv.includes('--quiet'); // opened by James: it doesn't take the keyboard from whatever the owner is in
app.setName('Browser');
app.setPath('userData', path.join(data.DIR, 'profile'));
app.setPath('sessionData', path.join(data.DIR, 'profile'));
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); // pages keep working behind other windows
// Websites are told the truth, the way Edge and Opera do it: Chromium, and its own name at the end. Without the name it
// passes for Chrome, and Google refuses its sign-in ("This browser or app may not be secure").
app.userAgentFallback = `${app.userAgentFallback.replace(/\s(?:Electron|Browser|James|atlas)\/\S+/gi, '').replace(/Chrome\/(\d+)\S*/, 'Chrome/$1.0.0.0')} James/${JSON.parse(readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).version}`;
if (INSTALLED) app.setAppUserModelId('com.jamesbrowser.app'); // the same as its Start menu entry, so Windows shows them as one

if (!app.requestSingleInstanceLock()) app.exit(0);

export let win = null;
export const tabs = [];
let front = null, nextId = 1, closed = [], headerHeight = 84, sideWidth = 0, frameInset = 0, panel = 'james', tray = null, staying = false, finding = false, quitting = false, leaving = false;
const asks = []; // sites asking for the camera, microphone and so on: { id, host, what, answer }
export const downloads = []; // newest first
export const PARTITION = { main: 'persist:main', guests: 'persist:guests' };
export const tabOf = (id) => tabs.find((t) => t.id === Number(id));
export const frontTab = () => front;
export const ownerIsHere = () => Boolean(win?.isFocused());
export const inPages = () => Boolean(panel);

// ---- Tabs ----
const PREFS = (who) => ({ partition: PARTITION[who], sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true, backgroundThrottling: false, spellcheck: true, ...(who === 'main' && { preload: path.join(HERE, 'signin.cjs'), nodeIntegrationInSubFrames: true }) });

export function openTab(url = '', { who = 'main', by = config.ownerName, show = true, after = front, view = null, from = null, restored = false } = {}) {
  view ??= new WebContentsView({ webPreferences: PREFS(who) });
  const wc = view.webContents;
  const tab = { id: nextId++, view, wc, who, by, url: '', title: 'New tab', icon: '', error: null, loading: false, blank: !url };
  const at = after ? tabs.indexOf(after) + 1 : tabs.length;
  tabs.splice(at || tabs.length, 0, tab);
  view.setBackgroundColor('#ffffff');
  view.setVisible(false);
  win.contentView.addChildView(view);
  tab.openerUrl = from; // the page whose link opened it
  wire(tab); record.wire(tab); extensions.addTab(tab);
  if (who === 'main') record.note('tab');
  place();
  if (show || !front) bringFront(tab); else draw();
  if (url) go(tab, url);
  tab.how = restored ? 'restored' : from ? 'link' : url ? 'opened' : null;
  return tab;
}

function wire(tab) {
  const { wc } = tab;
  const here = () => { tab.blank = false; tab.error = null; tab.url = wc.getURL(); };
  const went = (url, title, whole) => { const by = tab.working ? config.name : config.ownerName, at = data.visited(url, title, by); record.visited(tab, url, title, by, at, whole); };
  wc.on('did-start-loading', () => { tab.loading = true; draw(); });
  wc.on('did-stop-loading', () => { tab.loading = false; draw(); if (tab === front) snap(tab); siteDark(tab); });
  wc.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) { tab.error = null; tab.going = e.url; draw(); } });
  wc.on('did-navigate', (_e, url, code) => { here(); signins.moved(tab); tab.going = ''; tab.status = code; tab.icon = ''; tab.title = wc.getTitle() || url; if (tab.who === 'main' && /^(https?|file):/.test(url)) went(url, tab.title, true); draw(); keepTabs(); });
  wc.on('did-navigate-in-page', (_e, url, main) => { if (!main) return; here(); if (tab.who === 'main') went(url, wc.getTitle(), false); draw(); keepTabs(); });
  wc.on('page-title-updated', (_e, title) => { tab.title = title; if (tab.who === 'main') { data.titled(tab.url, title); record.titled(tab, title); } draw(); });
  wc.on('page-favicon-updated', (_e, icons) => { tab.icon = icons.find((i) => /^(https?|data):/.test(i)) ?? ''; if (tab.icon && tab.who === 'main') { remember(tab.url, tab.icon); tintOf(tab); } draw(); });
  wc.on('did-fail-load', (_e, code, why, url, main) => { tab.going = ''; if (!main || code === -3) { draw(); return; } tab.blank = false; tab.url = url; tab.title = 'Not loaded'; tab.error = { code, why, url }; place(); draw(); });
  wc.on('render-process-gone', (_e, d) => { if (d.reason === 'clean-exit' || quitting) return; tab.error = { code: 0, why: `The page stopped working (${d.reason}).`, url: tab.url }; place(); draw(); });
  wc.on('audio-state-changed', () => draw());
  wc.on('found-in-page', (_e, r) => { tab.found = { at: r.activeMatchOrdinal, of: r.matches }; if (r.finalUpdate) draw(); });
  wc.on('enter-html-full-screen', () => { tab.full = true; place(); });
  wc.on('leave-html-full-screen', () => { tab.full = false; place(); });
  wc.on('will-prevent-unload', (e) => e.preventDefault()); // "are you sure you want to leave" never traps a tab
  wc.on('before-input-event', (e, input) => { if (shortcut(input)) e.preventDefault(); });
  wc.on('context-menu', (_e, p) => pageMenu(tab, p));
  wc.on('destroyed', () => drop(tab));
  // Anything a page opens becomes a tab beside it, still tied to the page that opened it (sign-in boxes need that).
  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (tab.who === 'guests' && url && url !== 'about:blank' && isPrivateUrl(url)) return { action: 'deny' };
    return {
      action: 'allow', outlivesOpener: true, overrideBrowserWindowOptions: { webPreferences: PREFS(tab.who) },
      createWindow: (options) => {
        const view = new WebContentsView(options);
        const t = openTab('', { who: tab.who, by: tab.by, after: tab, view, from: tab.url, show: disposition !== 'background-tab' && front === tab });
        t.blank = false; t.working = tab.working;
        tab.opened = t;
        return view.webContents;
      },
    };
  });
}

function drop(tab) {
  const i = tabs.indexOf(tab);
  if (i < 0) return;
  tabs.splice(i, 1);
  record.leave(tab); if (tab.who === 'main') record.note('shut');
  recorder.tabGone(tab);
  for (const a of asks.filter((x) => x.tab === tab)) answerAsk(a.id, false, false);
  for (const o of signins.offers.filter((x) => x.tab === tab)) signins.does.offer(o.id, 'no');
  if (quitting || !win || win.isDestroyed()) return; // the window went first: nothing to put in front
  try { win.contentView.removeChildView(tab.view); } catch {}
  const was = panel;
  if (front === tab) { front = null; if (tabs.length) bringFront(tabs[Math.min(i, tabs.length - 1)]); }
  if (!tabs.length) openTab();
  if (was) { panel = was; place(); }
  draw(); keepTabs();
}

export function bringFront(tab) {
  if (front !== tab && finding) does.findEnd();
  if (front !== tab && tab.who === 'main' && win.isVisible()) record.note('switch');
  front = tab; panel = ''; extensions.selectTab(tab);
  place(); draw(); keepTabs();
  if (win.isFocused()) (tab.blank ? win.webContents : tab.wc).focus();
  if (tab.blank) tell('type');
}

export function go(tab, url) {
  tab.blank = false; tab.error = null; tab.going = url; tab.url ||= url; tab.how = 'opened';
  if (tab === front && panel !== 'james') panel = ''; // working in a tab behind James's pages doesn't push them away
  place(); draw();
  return tab.wc.loadURL(url).catch((err) => err);
}

// Where everything sits: the tab in front fills the window under the header (all of it when a video is full screen).
function place() {
  if (!win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  for (const t of tabs) {
    if (t.full && t === front) t.view.setBounds({ x: 0, y: 0, width: w, height: h });
    else t.view.setBounds({ x: sideWidth + frameInset, y: headerHeight + frameInset, width: Math.max(50, w - sideWidth - frameInset * 2), height: Math.max(50, h - headerHeight - frameInset * 2) });
    t.view.setVisible(t === front && !t.blank && !t.error && !panel);
  }
}

let keeping = null;
function keepTabs() {
  clearTimeout(keeping);
  if (quitting) return;
  keeping = setTimeout(saveTabs, 500);
}
// (A tab showing one of James's pictures has an address that only lasts until the app closes: not kept.)
function saveTabs() { const mine = tabs.filter((t) => t.who === 'main' && /^(https?|file):/.test(t.url) && !/^http:\/\/127\.0\.0\.1:\d+\/picture\//.test(t.url)); data.saveTabs({ urls: mine.map((t) => t.url), front: Math.max(0, mine.indexOf(front)) }); }

// ---- The look (looks.js): site icons, each site's colour, tab pictures, dark pages ----
// Each site's icon, kept for the bookmarks bar and the new tab page's shortcuts.
const icons = { ...(data.settings.icons ?? {}) };
let iconsSaving = null;
function remember(url, icon) {
  const h = hostOf(url); if (!h || icons[h] === icon || !/^https:|^data:image\/(png|x-icon|vnd\.microsoft\.icon|svg\+xml|gif|webp);/.test(icon) || icon.length > 3000) return;
  icons[h] = icon; clearTimeout(iconsSaving); iconsSaving = setTimeout(() => data.set({ icons }), 2000);
}
// Fetching with a session's own sign-ins. Some extensions break the engine's way of doing it; then by hand, the same cookies.
export async function fetchAs(ses, url, ms = 30_000) {
  try { return await ses.fetch(url, { signal: AbortSignal.timeout(ms) }); } catch (err) {
    if (!/ERR_FAILED|ERR_BLOCKED_BY_CLIENT/.test(err.message) || !/^https?:/.test(url)) throw err;
    const cookies = (await ses.cookies.get({ url })).map((c) => `${c.name}=${c.value}`).join('; ');
    return fetch(url, { headers: { 'User-Agent': ses.getUserAgent(), ...(cookies && { Cookie: cookies }) }, redirect: cookies ? 'manual' : 'follow', signal: AbortSignal.timeout(ms) });
  }
}
// A site's colour from its icon: the average of its coloured pixels, kept to navy, blue, teal and green.
async function tintOf(tab) {
  try {
    const r = /^data:/.test(tab.icon) ? null : await fetchAs(tab.wc.session, tab.icon, 5000);
    const img = r ? nativeImage.createFromBuffer(Buffer.from(await r.arrayBuffer())) : nativeImage.createFromDataURL(tab.icon);
    if (img.isEmpty()) return;
    const px = img.resize({ width: 16, height: 16 }).toBitmap(); let n = 0; const sum = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) { const [b, g, rr, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]]; const mx = Math.max(rr, g, b), mn = Math.min(rr, g, b); if (a < 128 || mx - mn < 40 || mx < 50) continue; sum[0] += rr; sum[1] += g; sum[2] += b; n++; }
    if (n < 6) return;
    const hx = `#${sum.map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('')}`, t = looks.guard(hx);
    if (t && t !== tab.tint) { tab.tint = t; draw(); }
  } catch { /* no colour: the theme's */ }
}
// A small picture of the tab in front, for the picture shown when hovering a tab.
async function snap(tab) {
  if (!tab || tab.blank || tab.error || tab.full || !win?.isFocused() || tab.snapping) return;
  tab.snapping = true;
  try { const img = await tab.wc.capturePage(); if (!img.isEmpty()) { tab.thumb = img.resize({ width: 320, quality: 'good' }).toDataURL(); tab.thumbAt = Date.now(); } } catch {} finally { tab.snapping = false; }
}
setInterval(() => { if (front && Date.now() - (front.thumbAt ?? 0) > 5000) snap(front); }, 5000).unref?.();
// Dark or light pages asked for: by the theme ("Ask sites for dark pages") or for one site on the site card.
const dark = { on: false };
function siteDark(tab) {
  const L = looks.state(), want = L.sites[hostOf(tab.url)]?.dark;
  const scheme = want === undefined ? null : want ? 'dark' : 'light';
  if ((tab.scheme ?? null) === scheme) return;
  try {
    const d = tab.wc.debugger;
    if (!scheme) { if (d.isAttached()) d.sendCommand('Emulation.setEmulatedMedia', { features: [] }).catch(() => {}); tab.scheme = null; return; }
    if (!d.isAttached()) d.attach('1.3');
    d.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] }).catch(() => {});
    tab.scheme = scheme;
  } catch { /* developer tools hold it: the theme's */ }
}
function lookChanged(s) {
  if (!win || win.isDestroyed()) return;
  const strip = s.mode === 'dark' ? mixHex(s.bg, '#000000', 0.25) : mixHex(s.bg, '#0f1b33', 0.05);
  try { win.setTitleBarOverlay({ color: strip, symbolColor: s.text, height: Math.round((s.tabHeight ?? 33) + 6) }); } catch {}
  win.setBackgroundColor(s.bg);
  dark.on = s.mode === 'dark' && looks.state().darkPages;
  nativeTheme.themeSource = dark.on ? 'dark' : 'light';
  for (const t of tabs) siteDark(t);
}
const mixHex = (a, b, k) => { const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); const x = p(a), y = p(b); return `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')}`; };
// The PC readout on the new tab page: load, memory, and the weather for the place set on the Look page.
let cpuWas = os.cpus().map((c) => c.times), weather = { at: 0, v: null };
const WORDS = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy', 45: 'Fog', 48: 'Fog', 51: 'Drizzle', 53: 'Drizzle', 55: 'Drizzle', 61: 'Rain', 63: 'Rain', 65: 'Heavy rain', 71: 'Snow', 73: 'Snow', 75: 'Heavy snow', 80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 95: 'Thunderstorm' };
async function readout() {
  const now = os.cpus().map((c) => c.times); let busy = 0, all = 0;
  now.forEach((t, i) => { const w = cpuWas[i] ?? t, d = (k) => t[k] - w[k]; const tot = d('user') + d('nice') + d('sys') + d('idle') + d('irq'); busy += tot - d('idle'); all += tot; });
  cpuWas = now;
  const loc = looks.state().location;
  if (loc && Date.now() - weather.at > 15 * 60_000) {
    weather.at = Date.now();
    try { const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&current=temperature_2m,weather_code&temperature_unit=fahrenheit`, { signal: AbortSignal.timeout(6000) }).then((x) => x.json()); weather.v = { temp: r.current.temperature_2m, words: WORDS[r.current.weather_code] ?? '' }; } catch { weather.v = null; }
  }
  return { cpu: all ? Math.round((busy / all) * 100) : 0, mem: Math.round((1 - os.freemem() / os.totalmem()) * 100), weather: loc ? weather.v : null };
}
// Asks for a word (a new name), in the overlay; Windows' own box isn't there, so without the overlay nothing happens.
const askWord = (title, value, ok) => new Promise((resolve) => { if (!overlay.card('ask', { title, value, ok }, resolve)) resolve(null); });

// ---- Everything that can be done here ----
const cur = (id) => (id === undefined || id === null ? front : tabOf(id));
export const does = {
  newTab: (url) => { openTab(url ? toUrl(url) : data.settings.home && toUrl(data.settings.home), { after: null }); },
  closeTab: (id) => { const t = cur(id); if (!t) return; if (t.who === 'main' && t.url) closed.push(t.url); t.wc.close({ waitForBeforeUnload: false }); },
  reopen: () => { const u = closed.pop(); if (u) return openTab(u); },
  front: (id) => { const t = tabOf(id); if (t) bringFront(t); },
  next: (step = 1) => { const i = tabs.indexOf(front); bringFront(tabs[(i + step + tabs.length) % tabs.length]); },
  move: (id, to) => { const t = tabOf(id), i = tabs.indexOf(t); if (!t) return; tabs.splice(i, 1); tabs.splice(Math.max(0, Math.min(tabs.length, to)), 0, t); draw(); keepTabs(); },
  james: () => { panel = 'james'; if (finding) does.findEnd(); place(); draw(); win.webContents.focus(); },
  go: (text, id) => { if (panel === 'james' && text) { if (!front.blank) return void openTab(toUrl(text), { after: null }); panel = ''; } const u = toUrl(text), t = cur(id); if (u && t) go(t, u); if (t === front) t.wc.focus(); },
  back: (id) => { const t = cur(id); if (t.wc.navigationHistory.canGoBack()) { t.error = null; t.how = 'back'; t.wc.navigationHistory.goBack(); place(); return true; } return false; },
  forward: (id) => { const t = cur(id); if (t.wc.navigationHistory.canGoForward()) { t.error = null; t.how = 'back'; t.wc.navigationHistory.goForward(); place(); return true; } return false; },
  reload: (id, hard) => { const t = cur(id); if (t.blank) return; if (t.error) return go(t, t.error.url); hard ? t.wc.reloadIgnoringCache() : t.wc.reload(); },
  stop: (id) => cur(id).wc.stop(),
  home: (id) => { const t = cur(id); if (t === front) panel = ''; if (data.settings.home) return go(t, toUrl(data.settings.home)); t.blank = true; t.title = 'New tab'; t.wc.stop(); if (t === front) panel = ''; place(); draw(); tell('type'); },
  zoom: (how, id) => { const t = cur(id), steps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5], z = t.wc.getZoomFactor(); t.wc.setZoomFactor(how === 'in' ? steps.find((s) => s > z + 0.01) ?? 5 : how === 'out' ? steps.findLast((s) => s < z - 0.01) ?? 0.25 : Math.min(5, Math.max(0.25, Number(how) || 1))); draw(); return Math.round(t.wc.getZoomFactor() * 100); },
  findStart: () => { if (panel) return; finding = true; draw(); win.webContents.focus(); tell('find'); },
  find: (text, back, again) => { finding = true; if (!text) { front.wc.stopFindInPage('clearSelection'); front.found = null; return draw(); } front.wc.findInPage(text, { forward: !back, findNext: !again }); },
  findEnd: () => { finding = false; if (front) { front.found = null; front.wc.stopFindInPage('keepSelection'); front.wc.focus(); } draw(); },
  bookmark: (id) => { const t = cur(id); if (t.who !== 'main' || t.blank) return false; const on = data.isBookmarked(t.url) ? (data.removeBookmark(t.url), false) : data.addBookmark(t.url, t.title); if (on) record.note('mark', { url: t.url }); draw(); return on; },
  unbookmark: (url) => { const n = data.removeBookmark(url); draw(); return n; },
  openAt: (url) => { if (/^(https?|file):/.test(url ?? '')) return openTab(url, { after: null }); },
  openBeside: (url) => { openTab(url, { show: false }); },
  mute: (id, on) => { const t = cur(id); t.wc.setAudioMuted(on ?? !t.wc.isAudioMuted()); draw(); },
  print: (id) => cur(id).wc.print({}, () => {}),
  fullscreen: (on) => win.setFullScreen(on ?? !win.isFullScreen()),
  devtools: () => front.wc.toggleDevTools(),
  panel: (name) => { panel = panel === name ? '' : name; place(); draw(); },
  forget: (url, at) => { data.forget((v) => v.url === url && v.at === at); },
  set: (changes) => { const ok = ['home', 'search', 'restoreTabs', 'bookmarksBar']; data.set(Object.fromEntries(Object.entries(changes).filter(([k]) => ok.includes(k)))); draw(); },
  forgetPermission: (key) => { const p = { ...data.settings.permissions }; delete p[key]; data.set({ permissions: p }); },
  clear: async (what) => {
    if (what === 'history') data.forget(() => true);
    if (what === 'signins') for (const p of Object.values(PARTITION)) await session.fromPartition(p).clearStorageData();
    if (what === 'cache') for (const p of Object.values(PARTITION)) await session.fromPartition(p).clearCache();
    draw();
  },
  download: (id, how) => { const d = downloads.find((x) => x.id === id); if (!d) return; if (how === 'open') return shell.openPath(d.path); if (how === 'folder') return shell.showItemInFolder(d.path); if (how === 'cancel') d.item?.cancel(); if (how === 'pause') d.item?.isPaused() ? d.item.resume() : d.item?.pause(); if (how === 'clear') downloads.splice(downloads.indexOf(d), 1); draw(); },
  answer: (id, yes) => answerAsk(id, yes, true),
  savePdf: async (id) => { const t = cur(id); const buf = await t.wc.printToPDF({ printBackground: true }); const p = data.uniquePath(app.getPath('downloads'), `${(t.title || 'page').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100)}.pdf`); writeFileSync(p, buf); return p; },
  savePage: async (id) => {
    const t = cur(id); if (!t || t.blank) return;
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), `${(t.title || 'page').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100)}.html`), filters: [{ name: 'Web page, complete', extensions: ['html'] }, { name: 'Web page, one file', extensions: ['mhtml'] }] });
    if (!r.canceled) await t.wc.savePage(r.filePath, /\.mhtml$/i.test(r.filePath) ? 'MHTML' : 'HTMLComplete').catch((err) => dialog.showErrorBox('Not saved', err.message));
  },
  source: (id) => { const t = cur(id); if (t && /^https?:/.test(t.url)) openTab(`view-source:${t.url}`, { who: t.who, after: t }); },
  quit: () => { leaving = true; win.close(); },
  updateCheck: () => updates.check(),
  updateNow: () => { if (updates.openAgain()) does.quit(); },
  updateLater: () => updates.later(),
  // The look (looks.js): every change from the Look page comes through here.
  look: async (name, ...a) => {
    if (!Object.hasOwn(looks.does, name)) return;
    try {
      const r = await (name === 'export' || name === 'import' ? looks.does[name](win, ...a) : looks.does[name](...a));
      if (name === 'cycle' && r) overlay.toast(`Theme: ${r}`);
      if (name === 'randomise' && r) overlay.toast('Made one up. "Back to its own settings" on the Look page undoes it.');
      if ((name === 'export' || name === 'import') && r) overlay.toast(r, 'good');
      if (name === 'duplicate') overlay.toast('Copied. It\'s yours to change.', 'good');
    } catch (err) { overlay.toast(err.message, 'bad'); }
  },
  lookExport: (id) => does.look('export', id),
  lookImport: () => does.look('import'),
  lookRename: async (id) => { const s = looks.settings(id), name = await askWord('Name this theme', s.name, 'Rename'); if (name?.trim()) looks.does.rename(id, name); },
  lookMenu: (id) => {
    const L = looks.state(), t = L.themes.find((x) => x.id === id); if (!t) return;
    overlay.popup([
      { label: 'Use it', click: () => does.look('pick', id) },
      { label: L.favs.includes(id) ? 'Take out of favourites' : 'Favourite', click: () => does.look('fav', id) },
      { type: 'separator' },
      { label: 'Duplicate', click: () => does.look('duplicate', id) },
      { label: 'Rename', enabled: Boolean(t.mine), click: () => does.lookRename(id) },
      { label: 'Save to a file', click: () => does.look('export', id) },
      { type: 'separator' },
      { label: 'Back to its own settings', enabled: t.changed.length > 0, click: () => does.look('reset', id) },
      { label: 'Delete', enabled: Boolean(t.mine), click: () => does.look('remove', id) },
    ]);
  },
  toast: (text, kind) => overlay.toast(String(text ?? ''), ['good', 'bad', 'info', 'james'].includes(kind) ? kind : 'info'),
  peek: (id, x, y) => { const t = tabOf(id); if (!t || t.blank) return; overlay.peek({ pic: t === front && !panel ? '' : t.thumb ?? '', title: t.title, host: hostOf(t.url), x, y: y }); },
  unpeek: () => overlay.unpeek(),
  // The site card, from the padlock: who it is, its own colour, dark pages, zoom, what it may use, its data.
  siteCard: () => {
    const t = front; if (!t || t.blank || !/^https?:/.test(t.url)) return;
    const host = hostOf(t.url), L = looks.state(), mine = L.sites[host] ?? {};
    const perms = Object.entries(data.settings.permissions).filter(([k]) => k.startsWith(`${host}|`));
    const card = () => overlay.card('site', { host, secure: t.url.startsWith('https:'), accent: mine.accent ?? null, dark: mine.dark, zoom: Math.round(t.wc.getZoomFactor() * 100), perms }, answer);
    const answer = async (v) => {
      if ('accent' in v) looks.does.site(host, { accent: v.accent });
      if ('dark' in v) { looks.does.site(host, { dark: v.dark === '' ? null : v.dark === 'dark' }); siteDark(t); }
      if (v.zoom) does.zoom(v.zoom, t.id);
      if (v.forget) does.forgetPermission(v.forget);
      if (v.clear) { await t.wc.session.clearStorageData({ origin: new URL(t.url).origin }); t.wc.reload(); overlay.close(); overlay.toast(`Cleared ${host}`, 'good'); return; }
      card();
    };
    card();
  },
  tileMenu: (url) => overlay.popup([
    { label: 'Open in new tab', click: () => openTab(url, { show: false }) },
    { label: 'Copy address', click: () => clipboard.writeText(url) },
    { type: 'separator' },
    { label: 'Remove shortcut', click: () => does.unbookmark(url) },
  ]),
  addMark: (url, name) => { const u = toUrl(url); if (!u || !/^https?:/.test(u)) return; data.addBookmark(u, name || hostOf(u).replace(/^www\./, '')); draw(); },
  // What's written down (record.js), and the notepad on James's own page.
  recordOff: (off) => { for (const t of tabs) record.leave(t); data.set({ recordOff: Boolean(off) }); tell('recorded'); },
  noteAdd: (text) => { record.noteAdd(text, config.ownerName); tell('recorded'); },
  noteDone: (id, on) => { record.noteSet(id, { done: on }); tell('recorded'); },
  noteDrop: (id) => { record.noteDrop(id); tell('recorded'); },
  // Recording a tab (recorder.js): the card first (what goes in), then the bar in the header while it runs.
  recordCard: async (id) => {
    const t = cur(id); if (!t) return;
    if (recorder.state()) return void overlay.toast('Something is already being recorded. Stop it from the bar at the top.', 'info');
    if (t.blank || t.error) return void overlay.toast('Open a page in the tab first, then record it.', 'info');
    const { mics, cams } = await recorder.devices();
    const asked = overlay.card('record', { title: t.title || hostOf(t.url), site: hostOf(t.url), ...recorder.choices(), mics, cams }, (v) => {
      if (!v?.start) return;
      overlay.close();
      recorder.start(t, v.start).then((r) => { if (r?.error) overlay.toast(r.error, 'bad', 6000); });
    });
    if (!asked) recorder.start(t).then((r) => { if (r?.error) dialog.showErrorBox('Not recorded', r.error); });
  },
  recordToggle: (id) => (recorder.state() ? recorder.stop() : does.recordCard(id)),
  recordPause: () => recorder.pause(),
  recordStop: () => recorder.stop(),
  recordGoTo: () => { const s = recorder.state(), t = s && tabOf(s.tab); if (t) bringFront(t); },
  recShow: (id) => { panel = 'recordings'; place(); draw(); tell('recordings', { show: id }); },
  recOpen: (id) => recorder.openFile(Number(id)),
  recFile: (id) => recorder.showFile(Number(id)),
  recFolder: () => recorder.openFolder(),
  recDrag: (id) => recorder.drag(win.webContents, Number(id)),
  recRename: async (id, name) => { name ??= await askWord('Name this recording', recorder.all().find((r) => r.id === Number(id))?.name ?? '', 'Rename'); if (name?.trim() && recorder.rename(Number(id), name)) tell('recordings', {}); },
  recRemove: async (id) => { if (await recorder.remove(Number(id))) { tell('recordings', {}); overlay.toast('Moved to the Recycle Bin', 'good'); } },
  tabMenu: (id) => {
    const t = tabOf(id); if (!t) return; const s = recorder.state();
    overlay.popup([
      s?.tab === t.id ? { label: 'Stop recording', accelerator: 'Alt+Shift+R', click: () => recorder.stop() } : { label: 'Record this tab', accelerator: 'Alt+Shift+R', enabled: !s && !t.blank && !t.error, click: () => does.recordCard(t.id) },
      { type: 'separator' },
      { label: t.wc.isAudioMuted() ? 'Unmute' : 'Mute', click: () => does.mute(t.id) },
      { label: 'Reload', enabled: !t.blank, click: () => does.reload(t.id) },
      { label: 'Duplicate', enabled: /^(https?|file):/.test(t.url), click: () => openTab(t.url, { who: t.who, after: t, show: false }) },
      { type: 'separator' },
      { label: 'Close', accelerator: 'Ctrl+W', click: () => does.closeTab(t.id) },
    ]);
  },
  ...extensions.does,
  ...signins.does,
};
export const noted = () => tell('recorded');
let telling = null;
record.onAdd((e) => { if (e.t === 'visit' || e.t === 'stay') telling ??= setTimeout(() => { telling = null; tell('recorded'); }, 1500); });

// ---- Keys ----
function shortcut(i) {
  if (i.type !== 'keyDown') return false;
  const k = i.key.toLowerCase(), c = i.control && !i.alt, s = i.shift;
  const keys = {
    t: () => (s ? does.reopen() : does.newTab()), w: () => { if (!panel) does.closeTab(); }, l: () => { if (s) return void does.look('cycle'); win.webContents.focus(); tell('type'); }, r: () => does.reload(null, s), f: () => does.findStart(),
    d: () => does.bookmark(), h: () => does.panel('history'), j: () => does.panel('downloads'), p: () => does.print(), s: () => does.savePage(), u: () => does.source(), tab: () => does.next(s ? -1 : 1),
    '=': () => does.zoom('in'), '+': () => does.zoom('in'), '-': () => does.zoom('out'), 0: () => does.zoom(1), o: () => s && does.panel('bookmarks'), b: () => s && does.set({ bookmarksBar: !data.settings.bookmarksBar }), i: () => s && does.devtools(),
  };
  if (c && (k === 'o' || k === 'b' || k === 'i') && !s) return false;
  if (c && s && k === 'd') return false;
  if (c && keys[k]) { keys[k](); return true; }
  if (c && /^[1-8]$/.test(k)) { if (tabs[k - 1]) bringFront(tabs[k - 1]); return true; }
  if (c && k === '9') { bringFront(tabs.at(-1)); return true; }
  if (i.alt && k === 'arrowleft') { does.back(); return true; }
  if (i.alt && k === 'arrowright') { does.forward(); return true; }
  if (k === 'f5') { does.reload(null, i.control); return true; }
  if (k === 'f11') { does.fullscreen(); return true; }
  if (k === 'f12') { does.devtools(); return true; }
  if (k === 'escape' && finding) { does.findEnd(); return true; }
  if (i.alt && s && !i.control && k === 'r') { does.recordToggle(); return true; }
  return extensions.key(i);
}

// ---- Right-click, and the menu button ----
function pageMenu(tab, p) {
  const m = [], bar = () => m.length && m.at(-1).type !== 'separator' && m.push({ type: 'separator' }), wc = tab.wc;
  for (const w of p.dictionarySuggestions) m.push({ label: w, click: () => wc.replaceMisspelling(w) });
  if (p.misspelledWord) m.push({ label: `Add "${p.misspelledWord}" to the dictionary`, click: () => wc.session.addWordToSpellCheckerDictionary(p.misspelledWord) });
  bar();
  if (p.linkURL) m.push({ label: 'Open link in new tab', click: () => openTab(p.linkURL, { who: tab.who, after: tab, show: false, from: tab.url }) }, { label: 'Copy link', click: () => clipboard.writeText(p.linkURL) }, { label: 'Download link', click: () => wc.downloadURL(p.linkURL) });
  bar();
  if (p.mediaType === 'image') m.push({ label: 'Open picture in new tab', click: () => openTab(p.srcURL, { who: tab.who, after: tab, show: false }) }, { label: 'Save picture', click: () => wc.downloadURL(p.srcURL) }, { label: 'Copy picture', click: () => wc.copyImageAt(p.x, p.y) });
  bar();
  if (p.isEditable) m.push({ role: 'undo' }, { role: 'redo' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' });
  else if (p.selectionText.trim()) { const t = p.selectionText.trim(); m.push({ role: 'copy' }, { label: `Search for "${t.length > 30 ? `${t.slice(0, 30)}…` : t}"`.replace(/&/g, '&&'), click: () => openTab(searchUrl(t), { who: tab.who, after: tab }) }); }
  if (!m.length) m.push({ label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => does.back(tab.id) }, { label: 'Forward', enabled: wc.navigationHistory.canGoForward(), click: () => does.forward(tab.id) }, { label: 'Reload', click: () => does.reload(tab.id) }, { type: 'separator' }, { label: 'Save as PDF', click: () => does.savePdf(tab.id) }, { label: 'Print', click: () => does.print(tab.id) });
  bar();
  const theirs = extensions.pageItems(wc, p); if (theirs.length) { m.push(...theirs); bar(); }
  m.push({ label: 'Inspect', click: () => wc.inspectElement(p.x, p.y) });
  overlay.popup(m, { wc });
}
function mainMenu() {
  const z = Math.round((front?.wc.getZoomFactor() ?? 1) * 100);
  overlay.popup([
    { label: 'New tab', accelerator: 'Ctrl+T', registerAccelerator: false, click: () => does.newTab() },
    { label: 'Reopen closed tab', accelerator: 'Ctrl+Shift+T', registerAccelerator: false, enabled: closed.length > 0, click: () => does.reopen() },
    { type: 'separator' },
    { label: 'History', accelerator: 'Ctrl+H', registerAccelerator: false, click: () => does.panel('history') },
    { label: 'Bookmarks', accelerator: 'Ctrl+Shift+O', registerAccelerator: false, click: () => does.panel('bookmarks') },
    { label: 'Downloads', accelerator: 'Ctrl+J', registerAccelerator: false, click: () => does.panel('downloads') },
    { type: 'separator' },
    { label: 'Zoom in', accelerator: 'Ctrl+=', registerAccelerator: false, click: () => does.zoom('in') },
    { label: 'Zoom out', accelerator: 'Ctrl+-', registerAccelerator: false, click: () => does.zoom('out') },
    { label: `Back to 100% (now ${z}%)`, accelerator: 'Ctrl+0', registerAccelerator: false, click: () => does.zoom(1) },
    { label: 'Full screen', accelerator: 'F11', registerAccelerator: false, click: () => does.fullscreen() },
    { type: 'separator' },
    { label: 'Find on page', accelerator: 'Ctrl+F', registerAccelerator: false, click: () => does.findStart() },
    { label: 'Print', accelerator: 'Ctrl+P', registerAccelerator: false, click: () => does.print() },
    { label: 'Save as PDF', click: () => does.savePdf() },
    { label: 'Save page', accelerator: 'Ctrl+S', registerAccelerator: false, click: () => does.savePage() },
    { label: 'Page source', accelerator: 'Ctrl+U', registerAccelerator: false, click: () => does.source() },
    { type: 'separator' },
    recorder.state() ? { label: 'Stop recording', accelerator: 'Alt+Shift+R', registerAccelerator: false, click: () => recorder.stop() } : { label: 'Record this tab', accelerator: 'Alt+Shift+R', registerAccelerator: false, enabled: Boolean(front && !front.blank && !front.error && !panel), click: () => does.recordCard() },
    { label: 'Recordings', click: () => does.panel('recordings') },
    { type: 'separator' },
    { label: 'Web of sites', click: () => does.panel('web') },
    { label: 'Analytics', click: () => does.panel('analytics') },
    { label: 'Extensions', click: () => does.panel('extensions') },
    { label: 'Passwords', click: () => does.panel('passwords') },
    { label: 'Look', accelerator: 'Ctrl+Shift+L', click: () => does.panel('look') },
    { label: 'Settings', click: () => does.panel('settings') },
    { label: `Close ${config.name}`, click: () => does.quit() },
  ], { at: menuAt });
}
// The menu button's corner, from the header, so the menu opens under it.
let menuAt;

// ---- Sites asking for things, and files coming in ----
const FREE = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock']);
const hostOf = (u) => { try { return new URL(u).host; } catch { return ''; } };
function answerAsk(id, yes, remember) {
  const i = asks.findIndex((a) => a.id === id); if (i < 0) return;
  const [a] = asks.splice(i, 1);
  if (remember) data.set({ permissions: { ...data.settings.permissions, [a.key]: yes } });
  a.answer(yes); draw();
}
function setUp(who) {
  const ses = session.fromPartition(PARTITION[who]);
  ses.setPermissionRequestHandler((wc, what, answer, details) => {
    if (FREE.has(what)) return answer(true);
    if (who === 'guests') return answer(false);
    if (what === 'display-capture') return answer(true); // the list of what to share is the question
    const host = hostOf(details.requestingUrl ?? wc.getURL());
    const name = what === 'media' ? (details.mediaTypes ?? []).map((t) => (t === 'video' ? 'camera' : 'microphone')).join(' and ') || 'microphone' : what === 'openExternal' ? `open ${String(details.externalURL).split(':')[0]}` : what;
    const key = `${host}|${name}`, before = data.settings.permissions[key];
    if (before !== undefined) return answer(before);
    asks.push({ id: nextId++, key, host, what: name, answer, tab: tabs.find((t) => t.wc === wc) }); draw();
  });
  ses.setPermissionCheckHandler((_wc, what, origin) => FREE.has(what) || (who === 'main' && Object.entries(data.settings.permissions).some(([k, yes]) => yes && k.startsWith(`${hostOf(origin)}|`) && (what === 'media' ? /camera|microphone/.test(k) : k.endsWith(`|${what}`)))));
  if (who === 'guests') ses.webRequest.onBeforeRequest((d, next) => next({ cancel: /^(https?|wss?):/.test(d.url) ? isPrivateUrl(d.url.replace(/^ws/, 'http')) : /^file:/.test(d.url) }));
  // A call that shares the screen: the owner picks what from a list. (Nobody else can start one: guests have no list.)
  if (who === 'main') ses.setDisplayMediaRequestHandler(async (q, answer) => {
    const from = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } }).catch(() => []);
    let picked = null; const item = (s) => ({ label: (s.name || 'No name').slice(0, 70).replace(/&/g, '&&'), click: () => { picked = s; } });
    const kind = (k) => from.filter((s) => s.id.startsWith(k)).map(item);
    overlay.popup([{ label: `Share with ${hostOf(q.securityOrigin)}:`, enabled: false }, ...kind('screen'), { type: 'separator' }, ...kind('window'), { type: 'separator' }, { label: 'Don\'t share', click: () => {} }],
      { callback: () => setTimeout(() => { try { answer(picked ? { video: picked, ...(q.audioRequested && picked.id.startsWith('screen') && { audio: 'loopback' }) } : null); } catch {} }, 50) });
  });
  ses.on('will-download', (e, item) => {
    if (who === 'guests') { e.preventDefault(); return; } // somebody else's word doesn't put files on the owner's PC
    const dir = app.getPath('downloads'); mkdirSync(dir, { recursive: true });
    const d = { id: nextId++, name: item.getFilename(), url: item.getURL(), path: data.uniquePath(dir, item.getFilename() || 'download'), got: 0, size: item.getTotalBytes(), state: 'coming in', at: Date.now(), item };
    item.setSavePath(d.path); downloads.unshift(d);
    item.on('updated', (_ev, st) => { d.got = item.getReceivedBytes(); d.size = item.getTotalBytes(); d.state = st === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'coming in'; draw(); });
    item.once('done', (_ev, st) => { d.got = item.getReceivedBytes(); d.state = st === 'completed' ? 'done' : st; d.item = null; d.name = path.basename(d.path); if (st === 'completed') record.note('download', { url: d.url, name: d.name, kb: Math.round(d.got / 1024) }); draw(); });
    draw();
  });
}

// A site (or a proxy) that asks for a name and password in the browser's own box, not on its page. One box at a time.
let asking = Promise.resolve();
app.on('login', (e, wc, _d, info, answer) => {
  const tab = tabs.find((t) => t.wc === wc); if (tab?.who !== 'main') return; // refused, as it was
  e.preventDefault();
  asking = asking.then(() => askLogin(info)).then((r) => (r ? answer(r.user, r.password) : answer()), () => answer());
});
async function askLogin({ host, realm, isProxy }) {
  const w = new BrowserWindow({ parent: win, modal: true, width: 420, height: 270, useContentSize: true, resizable: false, minimizable: false, maximizable: false, title: 'Sign in', icon: ICON, show: false, backgroundColor: '#f5f7fb', webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'login-box' } });
  const gone = new Promise((ok) => w.once('closed', () => ok(null)));
  await w.loadFile(path.join(HERE, 'ui', 'login.html'));
  w.show();
  const typed = w.webContents.executeJavaScript(`ask(${JSON.stringify({ host, realm, isProxy })})`, true).catch(() => null);
  const r = await Promise.race([typed, gone]);
  if (!w.isDestroyed()) w.destroy();
  return r;
}

// ---- The header (ui/): told what there is, asks for things by name ----
const tell = (what, value) => { if (win && !win.isDestroyed()) win.webContents.send('tell', what, value); };
let drawing = false;
export function draw() {
  if (drawing || quitting) return;
  drawing = true;
  setImmediate(() => {
    drawing = false;
    if (!win || win.isDestroyed()) return;
    place();
    win.setTitle(!panel && front && !front.blank ? `${front.title} - ${config.name}` : config.name);
    tray?.setToolTip(config.name);
    tell('state', {
      james: config.name, owner: config.ownerName, run: james.run, update: INSTALLED ? updates.update : null, panel, finding, front: front?.id,
      tabs: tabs.map((t) => ({ id: t.id, title: t.title, url: t.url, icon: t.icon, loading: t.loading, blank: t.blank, error: t.error, guest: t.who === 'guests', working: Boolean(t.working), acting: Date.now() - (t.actedAt ?? 0) < 2000, tint: t.tint ?? '', sound: t.wc.isCurrentlyAudible(), muted: t.wc.isAudioMuted() })),
      icons,
      back: front?.wc.navigationHistory.canGoBack(), forward: front?.wc.navigationHistory.canGoForward(), found: front?.found ?? null, zoom: Math.round((front?.wc.getZoomFactor() ?? 1) * 100),
      marked: front ? data.isBookmarked(front.url) : false, bookmarks: data.bookmarks(),
      settings: { home: data.settings.home, search: data.settings.search, restoreTabs: data.settings.restoreTabs, bookmarksBar: data.settings.bookmarksBar, permissions: data.settings.permissions },
      key: signins.stateFor(front), offers: signins.offers.map(({ id, site, user, update }) => ({ id, site, user, update })),
      asks: asks.map(({ id, host, what }) => ({ id, host, what })),
      downloads: downloads.map(({ item, ...d }) => d),
      extensions: extensions.buttons(),
      recording: recorder.state(),
    });
    if (panel === 'extensions') tell('extensions', extensions.list());
  });
}
const fromHeader = (e) => e.sender === win?.webContents && e.senderFrame === win.webContents.mainFrame;
ipcMain.on('do', (e, name, ...args) => { if (fromHeader(e) && Object.hasOwn(does, name)) Promise.resolve(does[name](...args)).catch((err) => console.error(name, err.message)); });
ipcMain.on('menu', (e, x, y) => { if (fromHeader(e)) { menuAt = Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined; mainMenu(); } });
// The header's height, and the width of the tabs down the left when they're there.
ipcMain.on('header', (e, h, left = 0) => { if (fromHeader(e)) { headerHeight = Math.round(h); sideWidth = Math.max(0, Math.min(480, Math.round(Number(left) || 0))); place(); } });
// The frame of light round a tab James works in: the page sits a few pixels in so it shows.
ipcMain.on('frame', (e, n) => { if (fromHeader(e)) { frameInset = Math.max(0, Math.min(6, Math.round(Number(n) || 0))); place(); } });
ipcMain.handle('ask', (e, what, ...a) => {
  if (!fromHeader(e)) return null;
  if (what === 'readout') return readout();
  if (what === 'extensions') return extensions.list();
  if (what === 'stats') return record.stats(Number(a[0]) || 0);
  if (what === 'web') return record.web(Number(a[0]) || 0);
  if (what === 'home') return { ...record.home(), notes: record.notes() };
  if (what === 'recordings') return { list: recorder.all(), folder: recorder.folder() };
  return what === 'suggest' ? data.suggest(a[0]) : what === 'history' ? data.history(a[0]) : null;
});

// A link or a page file Windows handed over (a link clicked in another program, a page or PDF opened with this browser).
function handedIn(argv) {
  const a = argv.slice(1).find((x) => /^https?:/i.test(x) || /^[a-z]:[\\/].*\.(?:html?|xhtml|pdf|svg)$/i.test(x));
  return a && (/^https?:/i.test(a) ? a : pathToFileURL(a).href);
}

// ---- Start ----
app.on('second-instance', (_e, argv) => { if (!win) return; if (!argv.includes('--quiet')) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } const u = handedIn(argv); if (u) openTab(u, { after: null }); });
app.on('window-all-closed', () => app.quit());

// Not awaited up here: Electron is only ready once this whole file has run.
app.whenReady().then(start).catch((err) => { console.error(err); dialog.showErrorBox('Browser', err.message); app.exit(1); });
async function start() {
  Menu.setApplicationMenu(null);
  setUp('main'); setUp('guests');
  james.wire({ fromHeader, draw, win: () => win });
  signins.start({ tabs, draw, fromHeader, front: () => front, win: () => win, panel: (name) => { if (panel !== name) does.panel(name); } });
  const staySignedIn = await signins.keepSignedIn(session.fromPartition(PARTITION.main));
  const w = data.settings.window;
  const onScreen = w && screen.getAllDisplays().some(({ workArea: a }) => w.x < a.x + a.width - 80 && w.x + w.width > a.x + 80 && w.y >= a.y - 10 && w.y < a.y + a.height - 80);
  win = new BrowserWindow({
    width: w?.width ?? 1400, height: w?.height ?? 900, ...(onScreen && { x: w.x, y: w.y }), minWidth: 520, minHeight: 360, show: false, title: config.name, icon: ICON, backgroundColor: '#f5f7fb',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#e4eaf3', symbolColor: '#1c2433', height: 39 },
    webPreferences: { preload: path.join(HERE, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.on('before-input-event', (e, input) => { if (shortcut(input)) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('context-menu', (_e, p) => { if (p.isEditable) overlay.popup([{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { label: 'Paste and go', click: () => does.go(clipboard.readText()) }, { role: 'selectAll' }], { wc: win.webContents }); });
  for (const ev of ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(ev, place);
  tray = new Tray(ICON);
  const back = () => { win.show(); win.focus(); };
  tray.on('click', back);
  tray.on('right-click', () => tray.popUpContextMenu(Menu.buildFromTemplate([{ label: `Open ${config.name}`, click: back }, { label: `Close ${config.name}`, click: () => does.quit() }])));
  let stored = false;
  win.on('close', (e) => {
    // The window closed while he's in a call: he can stay in it, down by the clock.
    if (!stored && !leaving) {
      e.preventDefault(); if (staying) return; staying = true;
      james.inCall().then(async (call) => {
        if (!call) return does.quit();
        const { response } = await dialog.showMessageBox(win, { type: 'question', title: config.name, message: `${config.name} is in ${call}.`, detail: `He can stay in the call with this window closed. His icon by the clock opens it again.`, buttons: ['Keep him in the call', `Close ${config.name}`, 'Cancel'], defaultId: 0, cancelId: 2, noLink: true });
        if (response === 0) win.hide(); else if (response === 1) does.quit();
      }).finally(() => { staying = false; });
      return;
    }
    if (!stored) { e.preventDefault(); if (quitting) return; stored = true; win.hide(); Promise.all([james.stop(), recorder.stop(), Promise.race([staySignedIn?.(), new Promise((r) => setTimeout(r, 3000))])]).finally(() => win?.close()); return; }
    data.set({ window: { ...win.getNormalBounds(), max: win.isMaximized() } });
    clearTimeout(keeping); saveTabs(); data.flush(); record.stop(tabs); quitting = true;
    // Tab pages are separate views: closed with the window, or they would stay running.
    for (const t of [...tabs]) t.wc.close({ waitForBeforeUnload: false });
  });
  win.on('closed', () => { win = null; tray.destroy(); });
  await win.loadFile(path.join(HERE, 'ui', 'index.html'));
  // The look: the themes go to the header and the overlay, and the window's own colours follow (looks.js).
  overlay.start(win);
  looks.start({ tell: (what, v) => { tell(what, v); overlay.looks(v); }, changed: lookChanged });
  win.webContents.on('did-finish-load', () => { tell('looks', looks.state()); draw(); }); // the header loaded again (Ctrl+R in its developer tools)
  recorder.setUp({ draw, toast: (text, kind, act) => overlay.toast(text, kind, act ? 7000 : 4000, act), show: (id) => does.recShow(id), scale: () => screen.getDisplayMatching(win.getBounds()).scaleFactor });
  record.start({ front: () => (panel || !front || front.blank || front.error ? null : front), here: () => Boolean(win?.isFocused()) });
  await extensions.setUp(session.fromPartition(PARTITION.main), {
    win: () => win, draw, front: () => (front?.who === 'main' ? front : null), openTab: (url, o) => openTab(url, o), bring: (wc) => { const t = tabs.find((x) => x.wc === wc); if (t) bringFront(t); }, closeTab: (wc) => { const t = tabs.find((x) => x.wc === wc); if (t) does.closeTab(t.id); },
    panel: (name) => { if (panel !== name) does.panel(name); }, download: (url) => front?.wc.downloadURL(url),
  }).catch((err) => console.error('extensions', err));
  const last = data.settings.restoreTabs ? data.lastTabs() : { urls: [] };
  last.urls.forEach((u, i) => openTab(u, { after: null, show: i === last.front, restored: true }));
  if (!tabs.length) openTab();
  if (w?.max) win.maximize();
  quiet ? win.showInactive() : win.show();
  const asked = handedIn(process.argv);
  panel = 'james';
  if (asked) openTab(asked, { after: null });
  place(); draw();
  await import('./control.js').then((m) => m.start()).catch((err) => dialog.showErrorBox('Browser', `${config.name} can't reach the browser: ${err.message}`));
  updates.start(draw).catch((err) => console.error('updates', err.message));
  if (!process.env.JAMES_OFF) james.start(); // JAMES_OFF: the browser alone, for its own checks
}
