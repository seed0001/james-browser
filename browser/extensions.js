import { BrowserWindow } from 'electron';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ElectronChromeExtensions } from 'electron-chrome-extensions';
import { downloadExtension, installChromeWebStore, uninstallExtension, updateExtensions } from 'electron-chrome-web-store';
import * as data from './data.js';
import * as overlay from './overlay.js';

// Extensions from the Chrome Web Store, in the owner's own tabs only (never the guests'). Two MIT packages by Samuel
// Maddock do the store's button and most of what the engine lacks; extensions/api.cjs, adapted from one of them, is what
// each extension finds inside itself. Here: which are in and on, the question before one goes in, the toolbar buttons,
// their menus and keys, updates, and telling them they've just been installed (the engine never does).
// Nothing goes in without the owner's yes on the card: not from a page, not from James.
//   extensions.json: { id: { on, pinned, every, name, about, version, told } }; the extensions themselves in extensions/.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(data.DIR, 'extensions'), FILE = path.join(data.DIR, 'extensions.json');
const ID = /^[a-p]{32}$/, STORE = 'https://chromewebstore.google.com';
let meta = {}; try { meta = JSON.parse(readFileSync(FILE, 'utf8')); } catch {}
const save = () => { writeFileSync(`${FILE}.tmp`, JSON.stringify(meta, null, 1)); renameSync(`${FILE}.tmp`, FILE); };

let ses = null, kit = null, hooks = null, lastRects = {};
const problems = new Map(), icons = new Map(), coming = new Set();
const loaded = (id) => ses?.extensions.getExtension(id) ?? null;
const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };

// The newest version's folder of one extension, and its manifest.
function folderOf(id) {
  const base = path.join(DIR, id); let best = null;
  const parts = (v) => String(v).split('.').map(Number), newer = (a, b) => { const x = parts(a), y = parts(b); for (let i = 0; i < 4; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0); return false; };
  for (const f of existsSync(base) ? readdirSync(base) : []) {
    const dir = path.join(base, f), manifest = readJson(path.join(dir, 'manifest.json'));
    if (manifest?.version && (!best || newer(manifest.version, best.manifest.version))) best = { dir, manifest };
  }
  return best;
}
// A name or description that is kept in the extension's own language files.
function words(dir, manifest, text) {
  const key = /^__MSG_(.+)__$/.exec(text ?? '')?.[1]; if (!key) return text ?? '';
  for (const l of ['en_US', 'en', manifest.default_locale]) {
    const m = l && readJson(path.join(dir, '_locales', l, 'messages.json')), hit = m && Object.keys(m).find((k) => k.toLowerCase() === key.toLowerCase());
    if (hit) return m[hit].message;
  }
  return key;
}

// ---- What one may do, in plain words, for the card and the page ----
const EVERY = (h) => /^(<all_urls>|\*:\/\/\*\/\*|https?:\/\/\*\/\*)$/.test(h);
const CAN = {
  nativeMessaging: 'Talk to programs on this PC', downloads: 'Download files', clipboardRead: 'Read what you copy', tabs: 'See your open tabs and where you go', webNavigation: 'See your open tabs and where you go',
  history: 'See where you\'ve been', bookmarks: 'See and change bookmarks', cookies: 'Read the cookies that keep you signed in, on the sites it can use', geolocation: 'Know where you are', management: 'See and manage your other extensions', proxy: 'Change how you connect to the internet',
  privacy: 'Change privacy settings', debugger: 'Take full control of pages', declarativeNetRequest: 'Block things on pages', declarativeNetRequestWithHostAccess: 'Block things on pages', notifications: 'Show notifications', desktopCapture: 'Capture your screen',
};
export function may(m) {
  const hosts = [...(m.host_permissions ?? []), ...(m.permissions ?? []).filter((p) => /:\/\/|<all_urls>/.test(p)), ...(m.content_scripts ?? []).flatMap((c) => c.matches ?? [])];
  const out = [];
  if (hosts.some(EVERY)) out.push('Read and change everything on every site you visit, including sites you\'re signed in to and passwords filled in there');
  else if (hosts.length) { const names = [...new Set(hosts.map((h) => h.replace(/^[^:]+:\/\//, '').replace(/^\*\./, '').split('/')[0]))]; out.push(`Read and change what's on ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more sites` : ''}`); }
  for (const p of m.permissions ?? []) if (CAN[p] && !out.includes(CAN[p])) out.push(CAN[p]);
  return out;
}
const broad = (m) => [...(m.host_permissions ?? []), ...(m.content_scripts ?? []).flatMap((c) => c.matches ?? [])].some(EVERY);
const needsPage = (m) => (m.permissions ?? []).includes('activeTab') && !broad(m);

// The question before one goes in. Closing it is a no.
const ask = (d) => new Promise((resolve) => {
  let said = false; const answer = (v) => { if (said) return; said = true; if (v !== null) overlay.close(false); resolve(v === true); };
  const [w] = hooks.win().getContentSize(); // in the middle, not under the pointer: a second click on the store's button isn't a yes
  if (!overlay.card('install', { ...d, at: { x: Math.max(8, Math.round(w / 2 - 210)), y: 96 } }, (v) => answer(v === true), () => answer(null))) resolve(false);
});

// ---- Loading ----
async function load(id) {
  const f = folderOf(id); if (!f) throw new Error('its files are gone');
  if (meta[id]?.every) openUp(f, true);
  const was = meta[id]?.told;
  const e = loaded(id) ?? await ses.extensions.loadExtension(f.dir);
  Object.assign(meta[id] ??= { on: true, pinned: true }, { name: words(f.dir, f.manifest, f.manifest.name) || e.name, about: words(f.dir, f.manifest, f.manifest.description), version: e.version });
  problems.delete(id);
  if (f.manifest.background?.service_worker) {
    const begin = () => ses.serviceWorkers.startWorkerForScope(`chrome-extension://${id}/`);
    await begin().catch(async () => { await new Promise((r) => setTimeout(r, 1500)); await begin(); }).catch(() => { problems.set(id, 'Its background part won\'t start in this browser, so some or all of it won\'t work.'); });
  }
  if (was !== e.version) tellInstalled(id, was, e.version);
  save(); hooks.draw();
  return e;
}
// "You've just been installed" (or updated): many set themselves up then. Sent once its listener is there.
async function tellInstalled(id, was, version) {
  for (let i = 0; i < 40 && loaded(id); i++) {
    if (kit.ctx.router.listeners.get('runtime.onInstalled')?.some((l) => l.extensionId === id)) { kit.ctx.router.sendEvent(id, 'runtime.onInstalled', was ? { reason: 'update', previousVersion: was } : { reason: 'install' }); break; }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (meta[id]) { meta[id].told = version; save(); }
}
// Chrome lets a click on some extensions work on the page in front, that once. The engine can't, so those only work with
// every site opened to them: the owner's switch on the Extensions page, off unless switched on.
function openUp(f, on) {
  const p = path.join(f.dir, 'manifest.json'), m = f.manifest, rest = (m.host_permissions ?? []).filter((h) => h !== '<all_urls>' || !m.__opened);
  if (Boolean(m.__opened) === on) return;
  if (on) { m.host_permissions = [...(m.host_permissions ?? []), '<all_urls>']; m.__opened = true; } else { m.host_permissions = rest; delete m.__opened; }
  writeFileSync(p, JSON.stringify(m, null, 2));
}

// h: { win(), draw(), openTab(url, { show }), bring(wc), closeTab(wc), front() -> the owner's tab in front, panel(name), download(url) }
export async function setUp(session, h) {
  ses = session; hooks = h;
  kit = new ElectronChromeExtensions({
    session: ses,
    createTab: async (d) => { const t = h.openTab(allowed(d.url) ? d.url : '', { show: d.active !== false }); return [t.wc, h.win()]; },
    selectTab: (wc) => h.bring(wc),
    removeTab: (wc) => h.closeTab(wc),
    createWindow: async (d) => ownWindow(d),
    removeWindow: (w) => { if (w !== h.win() && !w.isDestroyed()) w.close(); },
    requestPermissions: async (e, p) => ask({ title: `${meta[e.id]?.name ?? e.name} asks for more`, ok: 'Allow', may: may({ permissions: p.permissions, host_permissions: p.origins }) }),
  });
  for (const id of ['crx-mv2-preload', 'crx-mv3-preload']) ses.unregisterPreloadScript(id); // ours in its place
  for (const type of ['frame', 'service-worker']) ses.registerPreloadScript({ id: `extension-api-${type}`, type, filePath: path.join(HERE, 'extensions', 'api.cjs') });
  const handle = kit.ctx.router.apiHandler();
  handle('tabs.captureVisibleTab', async ({ extension }, a, b) => {
    const m = extension.manifest, o = (typeof a === 'object' ? a : b) ?? {}, t = h.front();
    if (!t || !(m.permissions ?? []).includes('activeTab') && !broad(m)) return undefined;
    const img = await t.wc.capturePage();
    return o.format === 'png' ? img.toDataURL() : `data:image/jpeg;base64,${img.toJPEG(o.quality ?? 90).toString('base64')}`;
  });
  handle('downloads.download', (_e, d) => { if (/^(https?|data|blob):/.test(d?.url ?? '')) h.download(d.url); return 1; }, { permission: 'downloads' });
  handle('contextMenus.update', ({ extension }, id, d) => { const it = kit.api.contextMenus.menus.get(extension.id)?.get(id); if (it) Object.assign(it, d, { id: it.id, onclick: undefined }); });
  kit.api.browserAction.observers.add({ send: () => h.draw(), isDestroyed: () => false });
  // A link in a popup opens as a tab; so does anything it opens.
  kit.on('browser-action-popup-created', (p) => p.browserWindow?.webContents.setWindowOpenHandler(({ url }) => { if (allowed(url)) h.openTab(url, { show: true }); return { action: 'deny' }; }));
  await installChromeWebStore({
    session: ses, extensionsPath: DIR, loadExtensions: false, autoUpdate: false,
    beforeInstall: async ({ id, localizedName, manifest, icon, frame }) => {
      if (frame?.origin !== STORE || !ID.test(id)) return { action: 'deny' };
      const yes = await ask({ title: `Add ${localizedName || manifest.name}?`, ok: 'Add it', icon: icon?.isEmpty() ? '' : icon.resize({ width: 48 }).toDataURL(), may: may(manifest) });
      if (yes) coming.add(id);
      return { action: yes ? 'allow' : 'deny' };
    },
  });
  // The store's button loads it by itself; this finishes the job. Removing it on the store's page forgets it here.
  ses.extensions.on('extension-loaded', (_e, x) => { if (coming.delete(x.id)) { meta[x.id] = { ...meta[x.id], on: true, pinned: meta[x.id]?.pinned ?? true }; load(x.id).then(() => overlay.toast(`${meta[x.id].name} is in. Its button is on the toolbar.`, 'good'), (err) => overlay.toast(err.message, 'bad')); } });
  ses.extensions.on('extension-unloaded', (_e, x) => setTimeout(() => { if (meta[x.id] && !existsSync(path.join(DIR, x.id))) { delete meta[x.id]; save(); } icons.delete(x.id); h.draw(); }, 1500));
  // Before the tabs of last time open, so they're there from the first page; none may hold the window up.
  const on = Object.keys(meta).filter((id) => ID.test(id) && meta[id].on);
  await Promise.race([Promise.all(on.map((id) => load(id).catch((err) => { problems.set(id, `It couldn't be loaded: ${err.message}`); }))), new Promise((r) => setTimeout(r, 8000))]);
  setTimeout(checkUpdates, 60_000).unref?.(); setInterval(checkUpdates, 5 * 3600_000).unref?.();
}
const allowed = (u) => /^(https?|chrome-extension):\/\//.test(u ?? '');
function ownWindow(d) {
  const url = [d.url].flat()[0], w = new BrowserWindow({ parent: hooks.win(), width: Math.min(1400, d.width || 480), height: Math.min(1000, d.height || 640), autoHideMenuBar: true, title: 'Extension', webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  w.webContents.setWindowOpenHandler(({ url: u }) => { if (allowed(u)) hooks.openTab(u, { show: true }); return { action: 'deny' }; });
  kit.addTab(w.webContents, w);
  if (allowed(url)) w.loadURL(url).catch(() => {});
  return w;
}

// ---- Tabs ----
export const addTab = (tab) => { if (kit && tab.who === 'main' && !tab.wc.isDestroyed()) kit.addTab(tab.wc, hooks.win()); };
export const selectTab = (tab) => { if (kit && tab.who === 'main' && !tab.wc.isDestroyed()) kit.selectTab(tab.wc); };
// What extensions add to a page's right-click menu, made flat: a group's name, then its things.
export function pageItems(wc, params) {
  if (!kit || wc.session !== ses) return [];
  const flat = (list) => list.flatMap((i) => (i.submenu ? [{ label: i.label, enabled: false }, ...flat(i.submenu.items)] : i.type === 'separator' ? [{ type: 'separator' }] : [{ label: i.label.replace(/&/g, '&&'), enabled: i.enabled, click: () => i.click() }]));
  try { return flat(kit.getContextMenuItems(wc, params)); } catch (err) { console.error('extension menu', err.message); return []; }
}

// ---- Their buttons ----
function iconOf(id) {
  const act = kit.api.browserAction.actionMap.get(id), t = hooks.front()?.wc.id, own = act?.tabs[t]?.icon;
  const key = `${act?.iconModified ?? 0}|${own ? `${t}|${act.tabs[t].iconModified}` : ''}|${Boolean(loaded(id))}`, had = icons.get(id);
  if (had?.key === key) return had.src;
  const now = { key, src: had?.src ?? '' }; icons.set(id, now);
  (async () => {
    let src = '';
    if (act) { const r = kit.api.browserAction.handleCRXRequest({ url: `crx://extension-icon/${id}/32/2${own ? `?tabId=${t}` : ''}` }); if (r?.status === 200) src = `data:image/png;base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`; }
    if (!src) { const f = folderOf(id), p = f && Object.entries(f.manifest.icons ?? {}).sort((a, b) => Math.abs(a[0] - 32) - Math.abs(b[0] - 32))[0]?.[1], full = p && path.join(f.dir, p); if (full?.startsWith(f.dir) && existsSync(full)) src = `data:image/${/\.svg$/i.test(p) ? 'svg+xml' : 'png'};base64,${readFileSync(full).toString('base64')}`; }
    if (src && src !== now.src) { now.src = src; hooks.draw(); }
  })().catch(() => {});
  return now.src;
}
// For the toolbar, every time the header is drawn: small and quick.
export function buttons() {
  if (!kit) return [];
  const t = hooks.front()?.wc.id;
  return Object.entries(meta).filter(([id, m]) => m.on && m.pinned && loaded(id)).map(([id, m]) => {
    const a = kit.api.browserAction.actionMap.get(id), mine = a?.tabs[t] ?? {}, color = mine.color ?? a?.color;
    return { id, name: m.name, title: mine.title ?? a?.title ?? m.name, icon: iconOf(id), badge: String(mine.text ?? a?.text ?? '').slice(0, 5), color: Array.isArray(color) ? `rgba(${color[0]},${color[1]},${color[2]},${(color[3] ?? 255) / 255})` : /^#[0-9a-f]{3,8}$/i.test(color ?? '') ? color : '' };
  });
}
export const list = () => Object.entries(meta).map(([id, m]) => {
  const f = folderOf(id), k = f?.manifest ?? {};
  return { id, name: m.name, about: m.about, version: k.version ?? m.version, on: Boolean(m.on), pinned: Boolean(m.pinned), icon: iconOf(id), may: may(k), options: Boolean(loaded(id) && (k.options_page || k.options_ui?.page)), needsPage: needsPage(k) || Boolean(k.__opened), every: Boolean(m.every), problem: problems.get(id) ?? '', keys: keysOf(id).map((x) => `${x.text}: ${x.about}`) };
}).sort((a, b) => a.name.localeCompare(b.name));

const need = (id) => { if (!ID.test(id) || !Object.hasOwn(meta, id)) throw new Error('that extension isn\'t here'); return meta[id]; };
export const does = {
  extPress: (id, rect) => {
    const m = need(id), k = folderOf(id)?.manifest ?? {}; if (rect) lastRects[id] = rect;
    const t = hooks.front(); if (!t) { overlay.toast('Open a page first', 'info'); return; }
    if (needsPage(k) && !m.every && !m.hinted) { m.hinted = true; save(); overlay.toast(`If ${m.name} does nothing on pages, let it use every site: Menu, Extensions.`); }
    const [w] = hooks.win().getContentSize();
    kit.api.browserAction.activateClick({ eventType: 'click', extensionId: id, tabId: t.wc.id, anchorRect: rect ?? lastRects[id] ?? { x: w - 90, y: 50, width: 30, height: 30 } });
  },
  extMenu: (id) => {
    const m = need(id), k = folderOf(id)?.manifest ?? {}, own = (() => { try { return kit.ctx.store.buildMenuItems(id, 'action').concat(kit.ctx.store.buildMenuItems(id, 'browser_action')); } catch { return []; } })();
    overlay.popup([{ label: m.name, enabled: false }, ...own.map((i) => ({ label: i.label.replace(/&/g, '&&'), enabled: i.enabled, click: () => i.click() })), { type: 'separator' },
      { label: 'Its options', enabled: Boolean(k.options_page || k.options_ui?.page), click: () => does.extOptions(id) },
      { label: 'Take off the toolbar', click: () => does.extPin(id, false) }, { label: 'Turn off', click: () => does.extOn(id, false) }, { type: 'separator' }, { label: 'All extensions', click: () => hooks.panel('extensions') }]);
  },
  extPin: (id, on) => { need(id).pinned = Boolean(on); save(); hooks.draw(); },
  extOn: async (id, on) => { need(id).on = Boolean(on); save(); if (on) await load(id).catch((err) => { problems.set(id, `It couldn't be loaded: ${err.message}`); }); else if (loaded(id)) ses.extensions.removeExtension(id); hooks.draw(); },
  extEvery: async (id, on) => { const m = need(id), f = folderOf(id); if (!f) return; m.every = Boolean(on); openUp(f, m.every); save(); if (loaded(id)) { ses.extensions.removeExtension(id); await load(id); } hooks.draw(); },
  extOptions: (id) => { need(id); const k = folderOf(id)?.manifest ?? {}, p = k.options_page || k.options_ui?.page; if (p && loaded(id)) hooks.openTab(new URL(p, `chrome-extension://${id}/`).href, { show: true }); },
  extRemove: async (id) => { const { name } = need(id); await uninstallExtension(id, { session: ses, extensionsPath: DIR }); delete meta[id]; problems.delete(id); icons.delete(id); save(); await ses.clearStorageData({ origin: `chrome-extension://${id}` }).catch(() => {}); overlay.toast(`${name} is gone`, 'good'); hooks.draw(); },
  extStore: () => { hooks.openTab(`${STORE}/category/extensions`, { show: true }); },
  extUpdate: async () => { const n = await checkUpdates(); overlay.toast(n === null ? 'The store couldn\'t be reached' : n ? `${n} updated` : 'All up to date', n === null ? 'bad' : 'good'); },
};

// One by its store address or id (James's way in): fetched, then the same card. It answers before the owner has.
export async function add(text) {
  const id = /[a-p]{32}/.exec(String(text ?? ''))?.[0]; if (!id) throw new Error('that isn\'t a store address or an extension\'s id');
  if (meta[id]?.on && loaded(id)) return `${meta[id].name} is already in.`;
  if (coming.has(id)) return 'It\'s already being asked about.';
  coming.add(id);
  try {
    let f = folderOf(id); const fresh = !f;
    if (fresh) { await downloadExtension(id, DIR); f = folderOf(id); }
    if (!f) throw new Error('the store didn\'t give it');
    if (f.manifest.manifest_version !== 3) { if (fresh) rmSync(path.join(DIR, id), { recursive: true, force: true }); throw new Error('it was made for older browsers and the store no longer supports it'); }
    const name = words(f.dir, f.manifest, f.manifest.name);
    ask({ title: `Add ${name}?`, ok: 'Add it', may: may(f.manifest) }).then(async (yes) => {
      coming.delete(id);
      if (!yes) { if (fresh) rmSync(path.join(DIR, id), { recursive: true, force: true }); return; }
      meta[id] = { ...meta[id], on: true, pinned: meta[id]?.pinned ?? true, name };
      await load(id); overlay.toast(`${name} is in. Its button is on the toolbar.`, 'good');
    }).catch((err) => { coming.delete(id); overlay.toast(`${name}: ${err.message}`, 'bad'); });
    return name;
  } catch (err) { coming.delete(id); throw err; }
}
export function find(name) {
  const n = String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''); if (!n) return null;
  const all = Object.entries(meta).map(([id, m]) => [id, m.name.toLowerCase().replace(/[^a-z0-9]/g, '')]);
  return (all.find(([id, x]) => id === n || x === n) ?? all.find(([, x]) => x.includes(n)))?.[0] ?? null;
}

// New versions. One that wants to do more than before is switched off until the owner turns it back on, as Chrome does.
let checking = false;
async function checkUpdates() {
  if (checking || !ses) return 0;
  checking = true;
  try {
    const before = new Map(ses.extensions.getAllExtensions().map((e) => [e.id, { version: e.version, may: may(folderOf(e.id)?.manifest ?? {}) }]));
    if (!before.size) return 0;
    await updateExtensions(ses); let n = 0;
    for (const [id, was] of before) {
      const e = loaded(id); if (!e || e.version === was.version || !meta[id]) continue;
      n++;
      const more = may(folderOf(id).manifest).filter((x) => !was.may.includes(x));
      if (more.length) { await does.extOn(id, false); problems.set(id, `The new version wants to do more: ${more.join('; ')}. It's off until you turn it on.`); overlay.toast(`${meta[id].name} wants to do more now, so it's off. See Menu, Extensions.`); } else { if (meta[id].every) ses.extensions.removeExtension(id); await load(id); }
    }
    return n;
  } catch (err) { console.error('extension updates', err.message); return null; } finally { checking = false; }
}

// ---- Their keys: what each one suggests, after the browser's own ----
function keysOf(id) {
  const c = folderOf(id)?.manifest.commands ?? {};
  return Object.entries(c).map(([name, d]) => ({ id, name, text: d.suggested_key?.windows ?? d.suggested_key?.default ?? '', about: (d.description && !/^__MSG_/.test(d.description) ? d.description : /^_execute/.test(name) ? 'Open it' : words(folderOf(id).dir, folderOf(id).manifest, d.description ?? name)) })).filter((x) => x.text);
}
let keyCache = null, keyFor = '';
export function key(i) {
  if (!kit || !(i.control || i.alt)) return false;
  const now = Object.entries(meta).filter(([id, m]) => m.on && loaded(id)).map(([id, m]) => `${id}${m.version}`).join();
  if (now !== keyFor) { keyFor = now; keyCache = Object.keys(meta).filter((id) => meta[id].on && loaded(id)).flatMap(keysOf); }
  const pressed = [i.control && 'ctrl', i.alt && 'alt', i.shift && 'shift', i.code.replace(/^(Key|Digit)/, '').toLowerCase()].filter(Boolean).join('+');
  const hit = keyCache.find((k) => k.text.toLowerCase().replace(/\s/g, '').replace('command', 'ctrl').replace('macctrl', 'ctrl') === pressed); if (!hit) return false;
  if (/^_execute/.test(hit.name)) does.extPress(hit.id);
  else { const t = hooks.front(); kit.ctx.router.sendEvent(hit.id, 'commands.onCommand', hit.name, t && kit.ctx.store.tabDetailsCache.get(t.wc.id)); }
  return true;
}
