import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { INSTALLED, LOG_DIR } from '../src/config.js';

// New versions, for the installed program only. It looks shortly after opening and every few hours, brings a new one in
// while the person carries on, and puts it in once everything here has closed: when they say so (it then opens again by
// itself), or the next time they close it. Where versions come from is written in by installer/build.mjs; a version only
// goes in if it is exactly the file that was released (its SHA-512 is checked by electron-updater).
const FIRST = 15_000, EVERY = 4 * 60 * 60_000;
export const update = { now: app.getVersion(), state: '', next: '', later: false }; // state: '', looking, newest, coming, ready, failed
let up = null, draw = () => {}, reopen = false;
const set = (state, next = update.next) => { if (!up) return; Object.assign(update, { state, next }); draw(); };
const note = (kind) => (m) => { try { appendFileSync(path.join(LOG_DIR, 'updates.log'), `${new Date().toISOString()} ${kind} ${m?.stack ?? m}\n`); } catch { /* a log that can't be written stops nothing */ } };

export async function start(redraw) {
  if (!INSTALLED) return;
  draw = redraw;
  up = (await import('electron-updater')).default.autoUpdater;
  Object.assign(up, { logger: { info: note('info'), warn: note('warn'), error: note('error'), debug: () => {} }, autoDownload: true, autoInstallOnAppQuit: false, allowDowngrade: false });
  const here = process.env.JAMES_UPDATES; // only for its own check: versions from a folder on this PC
  if (/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(here ?? '')) up.setFeedURL({ provider: 'generic', url: here });
  up.on('update-not-available', () => set('newest', ''));
  up.on('update-available', (i) => set('coming', i.version));
  up.on('update-downloaded', (i) => { update.later = false; set('ready', i.version); });
  up.on('error', () => set('failed'));
  // Everything has closed by now, James included, so nothing is cut off and no file is in use.
  app.on('quit', (_e, code) => { if (update.state === 'ready' && code === 0) up.quitAndInstall(true, reopen); });
  setTimeout(check, Number(process.env.JAMES_UPDATES ? 500 : FIRST));
  setInterval(check, EVERY);
}
export function check() {
  if (!up || ['looking', 'coming', 'ready'].includes(update.state)) return;
  set('looking');
  up.checkForUpdates().then((r) => r?.downloadPromise).catch(() => set('failed')); // what went wrong is in updates.log
}
export function later() { update.later = true; draw(); }
export function openAgain() { if (update.state !== 'ready') return false; reopen = true; return true; }
