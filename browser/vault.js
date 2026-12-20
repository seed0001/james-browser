import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { safeStorage } from 'electron';
import { DIR } from './data.js';

// The password vault (data/browser/vault.json). Everything in it, names and sites included, is one AES-256-GCM block.
// Its key is kept under Windows' own protection for the owner's account; with a vault password set, the key is also locked
// with that, and the vault stays shut each time the browser opens until it's typed in.
// A password leaves here in only three ways: into the matching site's own form, to the header when the owner presses Show,
// or to the clipboard when the owner presses Copy. James asks for a sign-in by site and never gets the password.

const FILE = path.join(DIR, 'vault.json');
let box = null;     // what is on disk: { wrapped, salt?, data }
let key = null;     // the open key, or null while locked
let logins = [];    // { id, site, user, password, at, used }

const seal = (k, text) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', k, iv), body = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64'); };
const unseal = (k, text) => { const b = Buffer.from(text, 'base64'), d = createDecipheriv('aes-256-gcm', k, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); };
const stretch = (password, salt) => scryptSync(password.normalize('NFKC'), Buffer.from(salt, 'base64'), 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 2 ** 20 });

function keep() {
  box.data = seal(key, JSON.stringify(logins));
  if (existsSync(FILE)) copyFileSync(FILE, `${FILE}.bak`);
  writeFileSync(`${FILE}.tmp`, JSON.stringify(box));
  renameSync(`${FILE}.tmp`, FILE);
}

export let broken = '';
export function load() {
  if (!safeStorage.isEncryptionAvailable()) { broken = 'Windows can\'t protect the vault\'s key right now.'; return; }
  if (!existsSync(FILE)) { key = randomBytes(32); box = { wrapped: safeStorage.encryptString(key.toString('base64')).toString('base64') }; return; }
  try {
    box = JSON.parse(readFileSync(FILE, 'utf8'));
    const inner = safeStorage.decryptString(Buffer.from(box.wrapped, 'base64'));
    if (box.salt) return; // has a vault password: shut until it's given
    key = Buffer.from(inner, 'base64'); logins = JSON.parse(unseal(key, box.data));
  } catch (err) { key = null; broken = `The vault can't be opened (${err.message}). Nothing in it has been changed.`; }
}
export const state = () => ({ locked: !key, hasPassword: Boolean(box?.salt), broken, count: logins.length });

export function unlock(password) {
  if (key || broken) return Boolean(key);
  try {
    const k = Buffer.from(unseal(stretch(password, box.salt), safeStorage.decryptString(Buffer.from(box.wrapped, 'base64'))), 'base64');
    logins = JSON.parse(unseal(k, box.data)); key = k; return true;
  } catch { return false; }
}
export function lock() { if (!box?.salt) return; key = null; logins = []; }
// Sets, changes or (with nothing) takes off the vault password. The vault has to be open.
export function setPassword(password) {
  if (!key) throw new Error('the vault is locked');
  const plain = key.toString('base64');
  if (password) { box.salt = randomBytes(16).toString('base64'); box.wrapped = safeStorage.encryptString(seal(stretch(password, box.salt), plain)).toString('base64'); }
  else { delete box.salt; box.wrapped = safeStorage.encryptString(plain).toString('base64'); }
  keep();
}

// A sign-in belongs to one site: the same scheme and host (www. or not). A lookalike address never matches.
export function siteOf(url) { try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? `${u.protocol}//${u.host.replace(/^www\./, '')}` : ''; } catch { return ''; } }
export const forSite = (url) => { const s = siteOf(url); return s ? logins.filter((l) => l.site === s).sort((a, b) => (b.used ?? 0) - (a.used ?? 0)) : []; };
export const list = () => logins.map(({ id, site, user, at, used }) => ({ id, site, user, at, used })).sort((a, b) => a.site.replace(/^https?:\/\//, '').localeCompare(b.site.replace(/^https?:\/\//, '')));
export const get = (id) => logins.find((l) => l.id === id);
// new, changed, or same: what saving this would do.
export function compare(url, user, password) { const l = logins.find((x) => x.site === siteOf(url) && (x.user === user || (!user && x.password === password))); return !l ? 'new' : l.password === password ? 'same' : 'changed'; }
function put(url, user, password) {
  const site = siteOf(url); if (!site || !password) return false;
  const l = logins.find((x) => x.site === site && x.user === user);
  if (l) { if (l.password === password) return false; Object.assign(l, { password, at: Date.now() }); } else logins.push({ id: randomBytes(8).toString('hex'), site, user: user ?? '', password, at: Date.now(), used: 0 });
  return true;
}
export function save(url, user, password) { if (!key) throw new Error('the vault is locked'); const did = put(url, user, password); if (did) keep(); return did; }
export function used(id) { const l = get(id); if (l) { l.used = Date.now(); keep(); } }
export function remove(id) { logins = logins.filter((l) => l.id !== id); keep(); }

// A password file exported from Chrome, Edge, Firefox or most password managers (CSV).
export function bringIn(file) {
  if (!key) throw new Error('the vault is locked');
  const rows = csv(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')), head = (rows.shift() ?? []).map((h) => h.trim().toLowerCase());
  const at = (...names) => head.findIndex((h) => names.includes(h));
  const u = at('url', 'login_uri', 'website', 'web site'), n = at('username', 'login_username', 'user', 'login name'), p = at('password', 'login_password');
  if (u < 0 || p < 0) throw new Error('that file doesn\'t have address and password columns');
  let added = 0;
  for (const r of rows) if (r[p] && put(/^[a-z]+:/i.test(r[u]) ? r[u] : `https://${r[u]}`, r[n] ?? '', r[p])) added++;
  if (added) keep();
  return added;
}
function csv(text) {
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter((r) => r.length > 1);
}
