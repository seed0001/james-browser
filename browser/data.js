import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../src/config.js';

// What the browser keeps between runs: bookmarks, history, settings, open tabs. Plain files in data/browser.

export const DIR = path.join(DATA_DIR, 'browser');
mkdirSync(DIR, { recursive: true });
const file = (name) => path.join(DIR, name);
function read(name, otherwise) { try { return JSON.parse(readFileSync(file(name), 'utf8')); } catch { return otherwise; } }
function write(name, value) { const tmp = file(`${name}.tmp`); writeFileSync(tmp, JSON.stringify(value, null, 1)); renameSync(tmp, file(name)); }

export const settings = { home: '', search: 'https://www.google.com/search?q=%s', restoreTabs: true, bookmarksBar: true, permissions: {}, window: null, ...read('settings.json', {}) };
export function set(changes) { Object.assign(settings, changes); write('settings.json', settings); }

// ---- Bookmarks: { url, title, at } ----
let marks = read('bookmarks.json', []);
export const bookmarks = () => marks;
export const isBookmarked = (url) => marks.some((b) => b.url === url);
export function addBookmark(url, title) { if (!url || isBookmarked(url)) return false; marks.push({ url, title: title || url, at: Date.now() }); write('bookmarks.json', marks); return true; }
export function removeBookmark(url) { const n = marks.length; marks = marks.filter((b) => b.url !== url); write('bookmarks.json', marks); return n - marks.length; }

// ---- History: { url, title, at, by }, one line each, oldest first ----
let visits = [];
try { visits = readFileSync(file('history.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch {}
const saveVisits = () => { const tmp = file('history.jsonl.tmp'); writeFileSync(tmp, visits.map((v) => `${JSON.stringify(v)}\n`).join('')); renameSync(tmp, file('history.jsonl')); };
export function visited(url, title, by) {
  const last = visits.at(-1);
  if (last?.url === url) { if (title) last.title = title; return last.at; } // a reload isn't a new visit
  const v = { url, title: title || url, at: Date.now(), by };
  visits.push(v);
  appendFileSync(file('history.jsonl'), `${JSON.stringify(v)}\n`);
  return v.at;
}
export function titled(url, title) { const v = visits.findLast((x) => x.url === url); if (v && title && v.title !== title) { v.title = title; saveSoon(); } }
let timer = null;
function saveSoon() { timer ??= setTimeout(() => { timer = null; saveVisits(); }, 3000); }
export function flush() { if (timer) { clearTimeout(timer); timer = null; saveVisits(); } }
const has = (x, words) => words.every((w) => `${x.title} ${x.url}`.toLowerCase().includes(w));
const wordsOf = (s) => String(s ?? '').toLowerCase().split(/\s+/).filter(Boolean);
export const history = (find = '', most = 300) => { const w = wordsOf(find); const out = []; for (let i = visits.length - 1; i >= 0 && out.length < most; i--) if (has(visits[i], w)) out.push(visits[i]); return out; };
let forgot = () => {}; // record.js takes the same visits out of its own
export const onForget = (fn) => { forgot = fn; };
export function forget(test) { const gone = visits.filter(test); visits = visits.filter((v) => !gone.includes(v)); saveVisits(); forgot(gone, !visits.length); return gone.length; }

// For the address bar: bookmarks first, then places been, each address once.
export function suggest(text) {
  const w = wordsOf(text); if (!w.length) return [];
  const seen = new Set(), out = [];
  for (const b of marks) if (has(b, w) && !seen.has(b.url)) { seen.add(b.url); out.push({ ...b, kind: 'bookmark' }); }
  for (const v of history(text, 200)) { if (out.length >= 7) break; if (!seen.has(v.url)) { seen.add(v.url); out.push({ ...v, kind: 'history' }); } }
  return out.slice(0, 7);
}

// ---- Tabs open last time ----
export const lastTabs = () => read('tabs.json', { urls: [], front: 0 });
export const saveTabs = (t) => write('tabs.json', t);
export const CONTROL = file('control.json');
export const uniquePath = (dir, name) => { const { name: base, ext } = path.parse(name); let p = path.join(dir, name); for (let i = 1; existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`); return p; };
