import { app, BrowserWindow, ipcMain, nativeImage, session, shell } from 'electron';
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { config } from '../src/config.js';
import { DIR, settings, set, uniquePath } from './data.js';

// Recording one tab: its picture and its sound, and if wanted the microphone (talking over it) and the camera (a small
// round picture in a corner). For a game, a site being looked round with reactions, anything in a tab. The tab keeps
// being recorded behind other tabs and across pages and sites, and its sound keeps playing for the person meanwhile.
// One recording at a time. Files are ordinary MP4s (VP9 picture; H.264 comes out broken from this engine), in
// Videos\<name>, written as they're made so nothing is lost if the browser goes down; the list is recordings.json.
// The work is done in a hidden page (ui/recorder.html) in a session of its own, which only ever gets the tab chosen here.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIST = path.join(DIR, 'recordings.json');
export const folder = () => process.env.ATLAS_RECORDINGS || path.join(app.getPath('videos'), config.name);
const DEFAULTS = { sound: true, mic: false, micId: '', micLevel: 100, cam: false, camId: '', corner: 'br', quality: '1080', countdown: true }; // always 60 pictures a second: asking the engine for 30 gave about 19
export const choices = () => ({ ...DEFAULTS, ...(settings.recordWith ?? {}) });

let list = []; try { list = JSON.parse(readFileSync(LIST, 'utf8')); } catch { list = []; }
const save = () => writeFileSync(LIST, JSON.stringify(list, null, 1));
// Recordings whose file was deleted or moved outside the browser drop off the list.
export const all = () => { const have = list.filter((r) => existsSync(r.file)); if (have.length !== list.length) { list = have; save(); } return list.map((r) => ({ ...r, src: pathToFileURL(r.file).href })); };

let hooks = { draw: () => {}, toast: () => {}, tabOf: () => null };
let page = null, loading = null, now = null; // now: { id, tab, file, out, started, pausedMs, pausedAt, opts, title, url, thumb }
export const state = () => (now ? { tab: now.tab.id, since: now.started, pausedMs: now.pausedMs, pausedAt: now.pausedAt, counting: now.counting ?? 0, mic: now.opts.mic, cam: now.opts.cam } : null);

function recorderPage() {
  if (page && !page.isDestroyed()) return loading;
  const ses = session.fromPartition('recorder');
  const ours = (wc) => Boolean(page && !page.isDestroyed() && wc === page.webContents);
  ses.setPermissionRequestHandler((wc, what, answer) => answer(ours(wc) && (what === 'media' || what === 'display-capture')));
  // Asked again while a camera is open, sometimes with no page named; a no then closes the camera. Only the recording page
  // lives in this session (it can't go anywhere else), so the answer is yes for the whole of it.
  ses.setPermissionCheckHandler((_wc, what) => what === 'media');
  // The page asks to share something; what it gets is the tab being recorded, nothing else. RECORD_SILENT (checks
  // only): the tab's sound goes into the file and not to the speakers.
  ses.setDisplayMediaRequestHandler((_q, answer) => {
    const t = now?.tab;
    if (!t || t.wc.isDestroyed()) { try { answer({}); } catch {} return; }
    answer({ video: t.wc.mainFrame, ...(now.opts.sound && { audio: t.wc.mainFrame }), enableLocalEcho: !process.env.RECORD_SILENT });
  });
  page = new BrowserWindow({ show: false, webPreferences: { partition: 'recorder', preload: path.join(HERE, 'recorder.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  page.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.webContents.on('will-navigate', (e) => e.preventDefault());
  page.on('closed', () => { page = null; if (now) finish('The recorder stopped.'); });
  loading = page.loadFile(path.join(HERE, 'ui', 'recorder.html'));
  return loading;
}
const run = async (code) => { await recorderPage(); return page.webContents.executeJavaScript(code, true); };
const fromPage = (e) => Boolean(page && !page.isDestroyed() && e.sender === page.webContents);

// The microphones and cameras there are, for the card.
export async function devices() { try { return await run('devices()'); } catch { return { mics: [], cams: [] }; } }

const safe = (s) => String(s || 'Recording').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Recording';
const stamp = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`;
const hostOf = (u) => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; } };

export async function start(tab, opts = {}) {
  if (now) return { error: 'Something is already being recorded. Stop that first.' };
  if (!tab || tab.blank || tab.error || tab.wc.isDestroyed()) return { error: 'Open a page in the tab first.' };
  const o = { ...choices(), ...opts };
  set({ recordWith: Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, o[k]])) });
  const dir = folder(); mkdirSync(dir, { recursive: true });
  const file = uniquePath(dir, `${safe(hostOf(tab.url) || tab.title)} ${stamp()}.mp4`);
  let thumb = ''; try { const img = await tab.wc.capturePage(); if (!img.isEmpty()) thumb = img.resize({ width: 320, quality: 'good' }).toDataURL(); } catch {}
  const b = tab.view.getBounds();
  now = { id: Date.now(), tab, file, out: null, started: 0, pausedMs: 0, pausedAt: 0, opts: o, title: tab.title, url: tab.url, thumb, bytes: 0, counting: o.countdown ? 3 : 0 };
  hooks.draw();
  // The count before it starts, shown in the header, so the first seconds aren't the click.
  for (let n = now.counting; n > 0 && now; n--) { now.counting = n; hooks.draw(); await new Promise((r) => setTimeout(r, 1000)); }
  if (!now || now.tab !== tab) return { error: 'Stopped before it started.' };
  now.counting = 0;
  now.out = createWriteStream(file);
  const scale = hooks.scale?.() || 1; // "As shown": the tab's own size in real pixels
  const r = await run(`start(${JSON.stringify({ ...o, w: Math.round(b.width * scale), h: Math.round(b.height * scale) })})`).catch((err) => ({ error: err.message }));
  if (r?.error) { const out = now.out; now = null; out.end(); hooks.draw(); return { error: `Couldn't start recording: ${r.error}` }; }
  now.type = r.type; now.started = Date.now(); hooks.draw();
  return { file };
}

export async function pause() {
  if (!now?.started) return;
  if (now.pausedAt) { now.pausedMs += Date.now() - now.pausedAt; now.pausedAt = 0; await run('resume()').catch(() => {}); } else { now.pausedAt = Date.now(); await run('pause()').catch(() => {}); }
  hooks.draw();
}

let stopping = null;
export function stop() {
  if (!now) return Promise.resolve(null);
  if (!now.started) { now = null; hooks.draw(); return Promise.resolve(null); } // still counting down
  if (stopping) return stopping;
  const r = now;
  stopping = new Promise((resolve) => { r.done = resolve; });
  run('stop()').catch(() => { if (now === r) finish('The recorder stopped.'); });
  setTimeout(() => { if (now === r) finish(); }, 8000); // the page didn't answer: what was written is kept (this recording only, never a later one)
  return stopping;
}
// The tab went: what was recorded so far is kept.
export function tabGone(tab) { if (now?.tab === tab) stop(); }

function finish(trouble) {
  const r = now; if (!r) return; now = null; const done = r.done; stopping = null;
  const end = () => {
    const ms = Math.max(0, (r.pausedAt || Date.now()) - r.started - r.pausedMs);
    let size = 0; try { size = statSync(r.file).size; } catch {}
    if (!size) { hooks.draw(); hooks.toast(trouble || 'Nothing was recorded.', 'bad'); done?.(null); return; }
    const item = { id: r.id, file: r.file, name: path.basename(r.file, '.mp4'), title: r.title, url: r.url, site: hostOf(r.url), at: r.started, ms, size, thumb: r.thumb, mic: r.opts.mic, cam: r.opts.cam, sound: r.opts.sound };
    list.unshift(item); save(); hooks.draw();
    hooks.toast(trouble ? `${trouble} What was recorded is saved.` : `Recording saved (${lasted(ms)})`, trouble ? 'bad' : 'good', { label: 'Show', act: () => hooks.show(item.id) });
    done?.(item);
  };
  if (r.out && !r.out.closed) r.out.end(end); else end();
}
const lasted = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`; };

// ---- What's been recorded ----
export function rename(id, name) {
  const r = list.find((x) => x.id === id), n = safe(name); if (!r || !n) return false;
  const to = uniquePath(path.dirname(r.file), `${n}.mp4`);
  try { renameSync(r.file, to); } catch { return false; }
  r.file = to; r.name = path.basename(to, '.mp4'); save(); return true;
}
// To the Recycle Bin, so it can still be got back.
export async function remove(id) {
  const r = list.find((x) => x.id === id); if (!r) return false;
  try { if (existsSync(r.file)) await shell.trashItem(r.file); } catch { return false; }
  list = list.filter((x) => x !== r); save(); return true;
}
export const showFile = (id) => { const r = list.find((x) => x.id === id); if (r) shell.showItemInFolder(r.file); };
export const openFile = (id) => { const r = list.find((x) => x.id === id); if (r) shell.openPath(r.file); };
export const openFolder = () => { mkdirSync(folder(), { recursive: true }); shell.openPath(folder()); };
// Dragging a recording out of the page: into Discord, an email, a folder.
export function drag(wc, id) {
  const r = list.find((x) => x.id === id); if (!r || !existsSync(r.file)) return;
  let icon = r.thumb ? nativeImage.createFromDataURL(r.thumb) : nativeImage.createEmpty();
  if (!icon.isEmpty()) icon = icon.resize({ width: 96 });
  wc.startDrag({ file: r.file, icon: icon.isEmpty() ? nativeImage.createFromPath(path.join(HERE, 'ui', 'icon.png')).resize({ width: 48 }) : icon });
}

export function setUp(h) { hooks = { ...hooks, ...h }; }

// The hidden page sends the file in pieces as it's made, and says when it has ended or something went wrong.
ipcMain.on('rec-piece', (e, buf) => { if (fromPage(e) && now?.out && !now.out.closed) { now.out.write(Buffer.from(buf)); now.bytes += buf.byteLength; } });
ipcMain.on('rec-ended', (e, why) => { if (fromPage(e)) finish(why || undefined); });
