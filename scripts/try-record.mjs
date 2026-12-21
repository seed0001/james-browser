// Recording a tab, in the real window on a fresh data folder (never the owner's). Silent: the test tab's sound only goes
// into the file, never to the speakers (RECORD_SILENT), and the microphone and camera are Chromium's made-up ones, so
// nothing real is listened to or filmed. Checks the file with ffprobe/ffmpeg when they're on this PC.
// Run: npm run try-record   (pictures are written to the folder it prints)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const me = fileURLToPath(import.meta.url);
if (!process.versions.electron) {
  const { default: exe } = await import('electron');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'atlas-record-')), out = process.env.LOOK_OUT || path.join(dir, 'pictures');
  const r = spawnSync(exe, [me, '--quiet'], { env: { ...process.env, ATLAS_DATA: dir, ATLAS_RECORDINGS: path.join(dir, 'videos'), JAMES_OFF: '1', RECORD_SILENT: '1', LOOK_OUT: out }, stdio: 'inherit', timeout: 110_000 });
  console.log(`Pictures: ${out}`);
  process.exit(r.status ?? 1);
}

const { app, BrowserWindow, shell, webContents } = await import('electron');
app.commandLine.appendSwitch('use-fake-device-for-media-stream'); // a made-up microphone and camera
const away = (w) => { w.setSkipTaskbar(true); w.setPosition(-6000, 40); };
for (const name of ['focus', 'moveTop', 'maximize', 'restore']) BrowserWindow.prototype[name] = () => {};
const showInactive = BrowserWindow.prototype.showInactive;
BrowserWindow.prototype.show = BrowserWindow.prototype.showInactive = function () { away(this); showInactive.call(this); away(this); };
BrowserWindow.prototype.isFocused = () => true;
app.on('browser-window-created', (_e, w) => away(w));
const OUT = process.env.LOOK_OUT; mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 10_000) => { const end = Date.now() + ms; for (;;) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; if (Date.now() > end) return null; await sleep(150); } };
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : `\n     ${String(more).slice(0, 800)}`}`); };
const tool = (name) => { for (const d of (process.env.PATH ?? '').split(';')) if (existsSync(path.join(d, `${name}.exe`))) return path.join(d, `${name}.exe`); const w = path.join(os.homedir(), 'AppData/Local/Microsoft/WinGet/Packages'); try { for (const p of readdirSync(w).filter((x) => /FFmpeg/i.test(x))) for (const b of readdirSync(path.join(w, p))) { const f = path.join(w, p, b, 'bin', `${name}.exe`); if (existsSync(f)) return f; } } catch {} return null; };

// A "game": something moving every frame. It makes no sound at all, and every tab is muted besides; the sound in the
// file comes from Chromium's made-up microphone, which is never played.
const GAME = '<title>The game</title><body style="margin:0;background:#0d1a30;overflow:hidden"><canvas id=c></canvas><script>c.width=innerWidth;c.height=innerHeight;const x=c.getContext("2d");let n=0;(function f(){n++;x.fillStyle="#0d1a30";x.fillRect(0,0,c.width,c.height);x.fillStyle="#19c3b1";x.fillRect((n*9)%c.width,c.height/2-40,80,80);x.fillStyle="#fff";x.font="48px sans-serif";x.fillText("frame "+n,40,80);requestAnimationFrame(f)})();</script>';
const server = createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(q.url.startsWith('/game') ? GAME : `<title>Page ${q.url}</title><h1 style="font:40px sans-serif">Another page ${q.url}</h1>`); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const site = `http://game.localhost:${server.address().port}`;

const main = await import('../browser/main.js');
const recorder = await import('../browser/recorder.js');
let dragged = null; const startDrag = webContents.prototype?.startDrag; void startDrag;
let binned = null; shell.trashItem = async (f) => { binned = f; unlinkSync(f); }; // not into the owner's Recycle Bin
app.whenReady().then(() => setTimeout(() => test().catch((err) => { console.error(err); app.exit(1); }), 0));
async function test() {
  await until(() => main.win && main.tabs.length, 20_000);
  const { win, does } = main; win.setContentSize(1440, 900);
  win.webContents.startDrag = (item) => { dragged = item; };
  const errors = []; const watch = (wc) => wc.on('console-message', (e) => { const l = e.level ?? e; if (l === 'error' || l === 3) errors.push(e.message); }); watch(win.webContents);
  const over = () => win.contentView.children.find((v) => /overlay\.html$/.test(v.webContents?.getURL() ?? ''))?.webContents;
  const js = (c) => win.webContents.executeJavaScript(c), shot = async (name, wc = win.webContents) => { const img = await Promise.race([wc.capturePage(), sleep(4000)]); if (img && !img.isEmpty()) writeFileSync(path.join(OUT, `${name}.png`), img.toPNG()); };
  await sleep(1200);
  app.on('web-contents-created', (_e, wc) => wc.setAudioMuted(true));
  for (const t of main.tabs) t.wc.setAudioMuted(true);
  const game = main.tabs[0]; does.go(`${site}/game`, game.id); does.front(game.id); await until(() => game.title === 'The game');
  const other = main.openTab(`${site}/elsewhere`, { show: false }); await until(() => /elsewhere/.test(other.title));

  // The tab's own right-click menu, then the card.
  does.tabMenu(game.id); await sleep(400);
  const items = await over().executeJavaScript(`[...document.querySelectorAll('.menu .item .lbl')].map((b) => b.textContent)`);
  check('a tab\'s right-click menu has "Record this tab"', items.includes('Record this tab'), items);
  await over().executeJavaScript(`[...document.querySelectorAll('.menu .item')].find((b) => b.textContent.includes('Record this tab')).click()`);
  const card = await until(() => over().executeJavaScript(`document.querySelector('.record')?.textContent ?? ''`), 8000);
  check('the card says what will be recorded', /Record this tab/.test(card) && /The game/.test(card), card);
  const opts = await over().executeJavaScript(`[...document.querySelectorAll('.record select')].map((s) => s.options.length + ':' + [...s.options].map((o) => o.textContent).join('|'))`);
  check('it lists the microphones', opts.length === 1 && opts.every((o) => !o.startsWith('0') && !/found/.test(o)), opts);
  await shot('card', over());
  // Everything on: tab sound, microphone, 1080p, the count from 3.
  await over().executeJavaScript(`for (const l of document.querySelectorAll('.record .tg')) { const i = l.querySelector('input'); if (!i.checked) i.click(); }`);
  await over().executeJavaScript(`[...document.querySelectorAll('.record .btn')].find((b) => b.textContent === 'Start recording').click()`);
  await until(() => recorder.state()?.counting, 3000);
  await sleep(300); check('it counts down first, in the header', /Starting in [123]/.test(await js(`document.getElementById('recbar').textContent`)), await js(`document.getElementById('recbar').outerHTML`));
  await until(() => recorder.state()?.since, 6000);
  const t0 = Date.now() - 800;
  await sleep(1500);
  check('the bar shows the time while it records', /0:0[1-9]/.test(await js(`document.getElementById('recbar').textContent`)), await js(`document.getElementById('recbar').textContent`));
  check('the tab being recorded has a red dot', await js(`Boolean(document.querySelector('.tab.recording .recmark'))`));
  await shot('recording');
  does.front(other.id); await sleep(1500); check('it carries on behind another tab', recorder.state()?.tab === game.id);
  await shot('behind');
  does.panel('recordings'); await sleep(400); does.panel('recordings'); // pages open over it don't stop it either
  does.recordPause(); await sleep(1500); check('it pauses', Boolean(recorder.state()?.pausedAt) && /0:0/.test(await js(`document.getElementById('recbar').textContent`)));
  does.recordPause(); await sleep(1200);
  const pausedFor = 1500;
  does.front(game.id); await sleep(1000);
  const stopped = recorder.stop(); const item = await Promise.race([stopped, sleep(10_000)]); const t1 = Date.now();
  check('stopping saves it', item && existsSync(item.file) && item.size > 100_000, JSON.stringify(item));
  check('the list has it', recorder.all()[0]?.id === item?.id);
  const toast = await until(() => over().executeJavaScript(`document.querySelector('.toast.act')?.textContent ?? ''`), 3000);
  check('a toast says it\'s saved, with Show', /Recording saved/.test(toast) && /Show/.test(toast), toast);

  const probe = tool('ffprobe'), ff = tool('ffmpeg');
  if (item && probe && ff) {
    const run = (exe, a) => spawnSync(exe, a, { encoding: 'utf8' });
    const info = JSON.parse(run(probe, ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,codec_name,width,height,nb_read_frames:format=duration', '-of', 'json', item.file]).stdout || '{}');
    const v = info.streams?.find((s) => s.codec_type === 'video'), a = info.streams?.find((s) => s.codec_type === 'audio'), dur = Number(info.format?.duration);
    const expect = (t1 - t0 + 800 - pausedFor) / 1000;
    check('the file is VP9 picture with sound', v?.codec_name === 'vp9' && Boolean(a), JSON.stringify(info));
    check(`it's as long as it was recording, less the pause (${dur.toFixed(1)} s of about ${expect.toFixed(1)})`, Math.abs(dur - expect) < 2.2, JSON.stringify(info.format));
    // How smooth: the usual gap between one picture and the next (the pause in the middle makes a plain count per second wrong).
    const at = run(probe, ['-v', 'error', '-select_streams', 'v', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', item.file]).stdout.trim().split(/\s+/).map(Number), gaps = at.slice(1).map((t, i) => t - at[i]).sort((x, y) => x - y), usual = gaps[gaps.length >> 1];
    check(`smooth enough (${(1 / usual).toFixed(0)} pictures a second)`, 1 / usual >= 50, `${at.length} pictures, usual gap ${usual}`);
    // Every frame is decoded by ffprobe itself. (ffmpeg writing to nowhere re-times the frames to a fixed rate and then
    // complains about its own re-timing, which says nothing about the file.)
    const errs = run(probe, ['-v', 'error', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', item.file]).stderr.trim(); check('it plays without errors', !errs, errs.slice(0, 400));
    const times = run(probe, ['-v', 'error', '-select_streams', 'v', '-show_entries', 'packet=pts', '-of', 'csv=p=0', item.file]).stdout.trim().split(/\s+/).map(Number);
    check('no two pictures share a time in the file', times.length > 10 && times.every((t, i) => !i || t > times[i - 1]), `${times.length} pictures`);
    const vol = run(ff, ['-hide_banner', '-i', item.file, '-vn', '-af', 'volumedetect', '-f', 'null', '-']).stderr.match(/max_volume: (-?[\d.]+)/)?.[1];
    check(`the sound is in it (loudest ${vol} dB)`, Number(vol) > -30, vol);
    run(ff, ['-v', 'error', '-ss', '1.5', '-i', item.file, '-frames:v', '1', '-y', path.join(OUT, 'frame.png')]);
    check('a picture from inside it was taken', existsSync(path.join(OUT, 'frame.png')));
  } else check('ffprobe and ffmpeg are on this PC to check the file', false, 'not found; the file was not checked');

  // The Recordings page: watch, rename, drag out, delete.
  does.recShow(item.id); await sleep(1500);
  const p = await js(`(() => { const v = document.querySelector('.rplay video'); return { cards: document.querySelectorAll('.rc').length, ready: v?.readyState, dur: v?.duration, err: v?.error?.message ?? null }; })()`);
  check('the Recordings page lists it and plays it', p.cards === 1 && p.ready >= 1 && p.dur > 1 && !p.err, JSON.stringify(p));
  await sleep(600); await shot('recordings');
  await js(`document.querySelector('.rplay .drag').dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true }))`); await sleep(300);
  check('dragging it out hands over the file', dragged?.file === item.file, JSON.stringify(dragged));
  const oldFile = item.file; does.recRename(item.id, 'My run'); await sleep(400); const renamed = recorder.all()[0];
  check('it can be renamed, file and all', renamed.name === 'My run' && existsSync(renamed.file) && !existsSync(oldFile), JSON.stringify({ ...renamed, thumb: '' }));

  // Closing the tab while it records keeps what was recorded. Started by its key this time, without the count.
  does.front(game.id); await sleep(300);
  const before = recorder.all().length;
  main.win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'R', modifiers: ['alt', 'shift'] }); await sleep(800);
  const cardAgain = await until(() => over().executeJavaScript(`document.querySelector('.record')?.textContent ?? ''`), 5000);
  check('Alt+Shift+R opens the card', Boolean(cardAgain));
  await over().executeJavaScript(`for (const l of document.querySelectorAll('.record .tg')) { const i = l.querySelector('input'); if (i.checked) i.click(); }`);
  await over().executeJavaScript(`[...document.querySelectorAll('.record .btn')].find((b) => b.textContent === 'Start recording').click()`);
  await until(() => recorder.state()?.since, 6000); await sleep(2000);
  does.go(`http://other.localhost:${server.address().port}/far-away`, game.id); await sleep(1500);
  check('it keeps recording on another site', recorder.state()?.tab === game.id);
  does.closeTab(game.id);
  await until(() => !recorder.state() && recorder.all().length > before, 10_000);
  check('closing the tab saves what was recorded', recorder.all().length === before + 1 && recorder.all()[0].ms > 2500, JSON.stringify(recorder.all()[0]));
  does.recRemove(renamed.id); await sleep(500);
  check('delete puts it in the Recycle Bin and off the list', binned === renamed.file && !recorder.all().some((r) => r.id === renamed.id));
  check('no errors from the window', !errors.length, errors.join('\n'));
  console.log(failed ? `\n${failed} failed` : '\nAll passed');
  setTimeout(() => app.exit(failed ? 1 : 0), 100);
}
