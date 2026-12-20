import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { clipboard, dialog, ipcMain, Menu, safeStorage } from 'electron';
import * as data from './data.js';
import * as vault from './vault.js';

// Signing in: what signin.cjs notices on a page, the offer to keep it, filling a saved one in, and staying signed in
// after the browser closes. Only for the owner's own tabs; the guests' tabs don't have signin.cjs at all.

let hooks = {}; // from main.js: tabs, draw, front, win
export const offers = []; // { id, tab, site, user, password, update }
let nextId = 1;
const frameKey = (f) => `${f.processId}:${f.routingId}`;

export function start(h) {
  hooks = h;
  vault.load();
  const from = (e) => { const tab = hooks.tabs.find((t) => t.who === 'main' && t.wc === e.sender); return tab && e.senderFrame ? { tab, frame: e.senderFrame, url: e.senderFrame.url } : null; };
  ipcMain.on('signin-user', (e, user) => { const f = from(e); if (f) f.tab.lastUser = { site: vault.siteOf(f.url), user: String(user).slice(0, 300) }; });
  ipcMain.on('signin-form', (e, kind) => {
    const f = from(e); if (!f) return;
    f.tab.forms ??= new Map();
    if (kind === 'none') f.tab.forms.delete(frameKey(f.frame)); else f.tab.forms.set(frameKey(f.frame), { frame: f.frame, kind, url: f.url });
    // Filled in by itself once per page, and only in the site's own page, never in somebody else's frame inside it.
    const own = vault.siteOf(f.url) === vault.siteOf(f.tab.wc.getURL());
    const [login] = own && (kind === 'user' || kind === 'password') ? vault.forSite(f.url) : [];
    if (login && f.tab.filled !== `${f.url} ${kind}`) { f.tab.filled = `${f.url} ${kind}`; fill(f.frame, login, false); }
    hooks.draw();
  });
  ipcMain.on('signin-seen', (e, { user, password }) => {
    const f = from(e), site = f && vault.siteOf(f.url);
    if (!site || typeof password !== 'string' || !password || data.settings.neverSave?.includes(site)) return;
    const name = String(user || (f.tab.lastUser?.site === site ? f.tab.lastUser.user : '') || '').slice(0, 300);
    const what = vault.state().locked ? 'new' : vault.compare(f.url, name, password);
    if (what === 'same') return;
    clearInterval(f.tab.seen?.timer);
    const seen = { site, url: f.url, user: name, password, update: what === 'changed', until: Date.now() + 60_000 };
    f.tab.seen = seen;
    // Offered once the sign-in form is gone: that's when it worked. Still there means it was refused.
    seen.timer = setInterval(() => {
      const t = f.tab, gone = !hooks.tabs.includes(t);
      if (gone || Date.now() > seen.until) { clearInterval(seen.timer); return; }
      if (t.wc.isLoadingMainFrame() || [...(t.forms?.values() ?? [])].some((x) => x.kind !== 'user')) return;
      clearInterval(seen.timer); t.seen = null;
      const old = offers.findIndex((o) => o.site === site); if (old >= 0) offers.splice(old, 1);
      offers.push({ id: nextId++, tab: t, ...seen }); hooks.draw();
    }, 1200);
  });
  ipcMain.handle('vault', async (e, what, ...a) => {
    if (!hooks.fromHeader(e)) return null;
    if (what === 'list') return { ...vault.state(), logins: vault.list() };
    if (what === 'show') return vault.get(a[0])?.password ?? '';
    if (what === 'unlock') { const ok = vault.unlock(String(a[0])); hooks.draw(); return ok; }
    if (what === 'password') { vault.setPassword(a[0] ? String(a[0]) : ''); return true; }
    if (what === 'import') {
      const { filePaths: [file] } = await dialog.showOpenDialog(hooks.win(), { title: 'Choose the exported password file', filters: [{ name: 'Password export', extensions: ['csv'] }], properties: ['openFile'] });
      if (!file) return null;
      try { return `${vault.bringIn(file)} sign-ins added. That file has every password in it in plain words, so delete it now: ${file}`; } catch (err) { return `Nothing was added: ${err.message}.`; }
    }
    return null;
  });
}

const fill = (frame, login, go) => { try { frame.send('signin-fill', { user: login.user, password: login.password, go, auto: !go }); } catch {} };

// Called when a tab goes to a new page.
export function moved(tab) { tab.forms = new Map(); tab.filled = ''; }
export const stateFor = (tab) => ({ form: Boolean(tab?.forms?.size), saved: tab?.who === 'main' ? vault.forSite(tab.url).length : 0, locked: vault.state().locked });

export const does = {
  offer: (id, how) => {
    const i = offers.findIndex((o) => o.id === id); if (i < 0) return;
    const o = offers[i];
    if (how === 'save') { if (vault.state().locked) return hooks.panel('passwords'); vault.save(o.url, o.user, o.password); }
    if (how === 'never') data.set({ neverSave: [...(data.settings.neverSave ?? []), o.site] });
    offers.splice(i, 1); hooks.draw();
  },
  keyMenu: () => {
    const tab = hooks.front(), saved = tab ? vault.forSite(tab.url) : [];
    const form = [...(tab?.forms?.values() ?? [])].find((x) => vault.siteOf(x.url) === vault.siteOf(tab.url));
    Menu.buildFromTemplate([
      ...saved.map((l) => ({ label: `Fill in ${l.user || '(no name)'}`.replace(/&/g, '&&'), enabled: Boolean(form), click: () => { fill(form.frame, l, false); vault.used(l.id); } })),
      ...(saved.length ? [] : [{ label: vault.state().locked ? 'The vault is locked' : 'Nothing saved for this site', enabled: false }]),
      { type: 'separator' }, { label: 'Passwords', click: () => hooks.panel('passwords') },
    ]).popup({ window: hooks.win() });
  },
  copyPassword: (id) => { const p = vault.get(id)?.password; if (!p) return; clipboard.writeText(p); setTimeout(() => { if (clipboard.readText() === p) clipboard.clear(); }, 45_000); },
  removeLogin: (id) => vault.remove(id),
  addLogin: (url, user, password) => vault.save(/^[a-z]+:/i.test(url) ? url : `https://${url}`, user, password),
  lockVault: () => { vault.lock(); hooks.draw(); },
};

// James's way: by site, on the page he's on. He's told how it went, never the password.
export const savedLogins = (words) => vault.state().locked ? 'locked' : vault.list().filter((l) => !words || `${l.site} ${l.user}`.toLowerCase().includes(String(words).toLowerCase())).map((l) => `- ${l.site.replace(/^https?:\/\//, '')}: ${l.user || '(no name)'}`).join('\n');
export async function signIn(tab, who, settle) {
  if (vault.state().broken) throw new Error(vault.state().broken);
  if (vault.state().locked) throw new Error('the vault is locked; its owner has to open it with the vault password, under Passwords in the browser\'s menu');
  const all = vault.forSite(tab.url), fits = who ? all.filter((l) => l.user.toLowerCase().includes(String(who).toLowerCase())) : all;
  const find = () => [...(tab.forms?.values() ?? [])].filter((f) => vault.forSite(f.url).length && vault.siteOf(f.url) === vault.siteOf(tab.url)).sort((a, b) => (a.kind === 'user') - (b.kind === 'user'))[0];
  if (!all.length) throw new Error('nothing is saved in the vault for this site. Once its owner signs in here by hand, the browser offers to keep it');
  if (!fits.length) throw new Error(`no saved sign-in here fits "${who}"; there is: ${all.map((l) => l.user).join(', ')}`);
  if (!find()) throw new Error('there is no sign-in form on this page; go to the site\'s sign-in page first (or you are signed in already)');
  const [login] = fits;
  let last = '';
  for (let step = 0; step < 3; step++) {
    const form = find();
    if (!form || (last && form.kind !== 'user' && last !== 'user')) break; // the password has been sent
    if (last === 'user' && form.kind === 'user') break; // the name didn't get past the first step
    last = form.kind;
    fill(form.frame, login, true);
    await new Promise((r) => setTimeout(r, 1200));
    await settle();
  }
  vault.used(login.id);
  const still = find();
  return `${still ? `The sign-in form is still there, so ${login.user} may not have got in; see what the page says.` : `Sent the sign-in for ${login.user}, and the form is gone. If the page asks for a code or another check, that part is for a person.`}${all.length > 1 && !who ? ` (Also saved here: ${all.slice(1).map((l) => l.user).join(', ')}.)` : ''}`;
}

// ---- Staying signed in ----
// Most sign-ins are cookies with an end date, which Chromium keeps by itself. Some sites set ones that end when the
// browser closes; those are kept here, encrypted, and put back at the next start, so closing the browser signs nobody out.
const COOKIES = path.join(data.DIR, 'session.bin');
export async function keepSignedIn(ses) {
  if (!safeStorage.isEncryptionAvailable()) return;
  if (existsSync(COOKIES)) {
    let kept = [];
    try { kept = JSON.parse(safeStorage.decryptString(readFileSync(COOKIES))); } catch {}
    await Promise.all(kept.map((c) => ses.cookies.set({ url: `${c.secure ? 'https' : 'http'}://${c.domain.replace(/^\./, '')}${c.path}`, name: c.name, value: c.value, ...(!c.hostOnly && { domain: c.domain }), path: c.path, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite }).catch(() => {})));
  }
  let timer = null;
  const save = async () => { timer = null; const all = await ses.cookies.get({ session: true }); if (all.length) writeFileSync(COOKIES, safeStorage.encryptString(JSON.stringify(all))); else rmSync(COOKIES, { force: true }); };
  ses.cookies.on('changed', () => { timer ??= setTimeout(() => save().catch(() => {}), 500); });
  return async () => { clearTimeout(timer); await save().catch(() => {}); await ses.cookies.flushStore().catch(() => {}); ses.flushStorageData(); };
}
