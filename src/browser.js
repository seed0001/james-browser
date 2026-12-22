import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { config, DATA_DIR, LOG_DIR, ROOT } from './config.js';

// His hands in the browser: the app he lives in, shared with the owner.

const EXE = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const CONTROL = path.join(DATA_DIR, 'browser', 'control.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function reach() {
  try {
    const c = JSON.parse(readFileSync(CONTROL, 'utf8'));
    const r = await fetch(`http://127.0.0.1:${c.port}/`, { headers: { 'x-key': c.key }, signal: AbortSignal.timeout(2000) });
    return r.ok ? c : null;
  } catch { return null; }
}

let opening = null;
async function ready() {
  const c = await reach();
  if (c) return c;
  opening ??= (async () => {
    if (!existsSync(EXE)) throw new Error('the browser isn\'t answering'); // installed, the app is always what started him
    const out = openSync(path.join(LOG_DIR, 'browser.log'), 'a');
    const { ELECTRON_RUN_AS_NODE, ...env } = process.env;
    const child = spawn(EXE, [path.join(ROOT, 'browser', 'main.js'), '--quiet'], { cwd: ROOT, detached: true, stdio: ['ignore', out, out], env });
    closeSync(out);
    child.on('error', () => {});
    child.unref();
    for (let i = 0; i < 100; i++) { await sleep(200); const got = await reach(); if (got) return got; }
    throw new Error('the browser didn\'t open; see logs/browser.log');
  })().finally(() => { opening = null; });
  return opening;
}

export const where = ready; // where the browser answers: { port, key }

// Returns { text, about }: what he reads, and the name of what he clicked or wrote in.
export async function use(tool, args, { owner, signal }) {
  const c = await ready();
  signal?.throwIfAborted();
  const res = await fetch(`http://127.0.0.1:${c.port}/`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-key': c.key }, body: JSON.stringify({ tool, args, owner: Boolean(owner) }) });
  const r = await res.json();
  if (r.error) throw new Error(r.error);
  return r;
}

const ACTIONS = ['back', 'forward', 'reload', 'stop_loading', 'list_tabs', 'new_tab', 'switch_tab', 'owner_tab', 'close_tab', 'reopen_tab', 'show', 'scroll', 'press_key', 'play', 'pause', 'seek', 'mute', 'unmute', 'zoom', 'sign_in', 'saved_logins', 'full_screen', 'minimize', 'bookmark', 'remove_bookmark', 'bookmarks', 'history', 'delete_history', 'download', 'downloads', 'save_pdf', 'print', 'home_page'];
const s = (description) => ({ type: 'string', description });
const n = (description) => ({ type: 'integer', description });
const tool = (name, description, properties, required = []) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });

export const BROWSER_TOOLS = [
  tool('browser_search', 'Search the internet with Google, in your browser. You get the results page; click a result\'s number to go read it.', { query: s('What to search for') }, ['query']),
  tool('browser_open', 'Go to an address in your browser and read what is there (web pages and PDFs). Only for a site\'s front page or an address you were given. Never guess a longer one: pages are reached by clicking links by their number.', { url: s('The address') }, ['url']),
  tool('browser_read', 'Read the page you are on: the next part of a long one, or just the places with certain words.', { part: n('Which part'), find: s('Words to find on the page') }),
  tool('browser_click', 'Click something on the page: a link, button, tab, checkbox. Everything that can be used has a number, like <12: a link> or <13 button: Send>.', { number: n('Its number. A link from a page you read earlier works too') }, ['number']),
  tool('browser_type', 'Write in a field on the page, or pick from a choice. Replaces what is in it.', { number: n('The field\'s number'), text: s('What to write, or the choice to pick'), enter: { type: 'boolean', description: 'true to press Enter after' } }, ['number', 'text']),
  tool('browser_control', `Everything else in the browser. back: the page before this one. owner_tab: read and work in the page ${config.ownerName} has on screen. show: put your tab on screen. sign_in: sign in on this page with what ${config.ownerName} has saved in the vault (it fills in and sends by itself; you never see or need the password). saved_logins: which sites have one. What goes in value: switch_tab and close_tab, a tab's number from list_tabs; new_tab and home_page, an address; scroll, up, down, top or bottom; press_key, a key like Escape or ctrl+a; seek, seconds; zoom, in, out or a percent; download, a link's number or an address; history, bookmarks and saved_logins, words to look for; sign_in, which account if there are several; delete_history, words or "everything".`,
    { action: { type: 'string', enum: ACTIONS }, value: s('Goes with the action, if it needs one') }, ['action']),
  tool('browser_look', `How your browser looks: its themes and every setting of them (colours, textures, motion, tabs, frames, fonts, the new tab page). Only when ${config.ownerName} asks. list: the themes and the one in use. pick: use a theme. set: change one setting of the theme in use (list shows the names). reset: back to the theme's own settings (a setting, or all). random: make one up. schedule: off, windows, sun or times. day / night: the theme for the day or the night.`,
    { action: { type: 'string', enum: ['list', 'pick', 'set', 'reset', 'random', 'schedule', 'day', 'night'] }, theme: s('A theme\'s name, for pick, day and night'), setting: s('A setting\'s name, for set and reset'), value: s('The new value, for set and schedule') }, ['action']),
  tool('browser_extensions', `Chrome extensions in your browser. Only when ${config.ownerName} asks. list: the ones there are. store: open the Chrome Web Store, searching for value. add: put one in, value is its store address or id (empty for the store page you are on); ${config.ownerName} is then asked on screen and has to click yes. on, off, remove, press (opens it, like clicking its button): value is its name.`,
    { action: { type: 'string', enum: ['list', 'store', 'add', 'on', 'off', 'remove', 'press'] }, value: s('What to search for, a store address, or an extension\'s name') }, ['action']),
  tool('browser_record', `What has been done in the browser, and the notepad you and ${config.ownerName} share on your own page. Only for ${config.ownerName}. browsing: time spent, sites, searches and trails; value is how many days back (1 is today) or "all". show_web: put the web of every site and page visited on screen. show_analytics: put the analytics on screen. notepad: read it. write: add a line, value is the text. tick, rub_out: value is the note's number.`,
    { action: { type: 'string', enum: ['browsing', 'show_web', 'show_analytics', 'notepad', 'write', 'tick', 'rub_out'] }, value: s('Goes with the action') }, ['action']),
];
const NAMES = new Set(BROWSER_TOOLS.map((t) => t.function.name));
export const isBrowser = (name) => NAMES.has(name);

// What he did, in a few words, for the dashboard.
export function did(name, a, about) {
  const it = about ? `"${about.slice(0, 80)}"` : `number ${a.number}`;
  if (name === 'browser_open') return `opened ${a.url}`;
  if (name === 'browser_read') return a.find ? `looked for "${a.find}" on the page` : `read part ${a.part ?? 1} of the page`;
  if (name === 'browser_click') return `clicked ${it}`;
  if (name === 'browser_type') return `wrote in ${it}`;
  if (name === 'browser_look') return `look: ${a.action}${a.theme ? ` ${a.theme}` : ''}${a.setting ? ` ${a.setting}` : ''}${a.value !== undefined && a.value !== '' ? ` = ${a.value}` : ''}`;
  if (name === 'browser_extensions') return `extensions: ${a.action}${a.value ? ` ${a.value}` : ''}`;
  if (name === 'browser_record') return `${a.action === 'browsing' ? 'looked at the browsing' : String(a.action).replace(/_/g, ' ')}${a.value ? ` ${a.value}` : ''}`;
  return `browser: ${String(a.action).replace(/_/g, ' ')}${a.value ? ` ${a.value}` : ''}`;
}
