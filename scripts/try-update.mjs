// An installed James updating itself for real, from a folder on this PC in place of the releases page. Run by try-setup.ps1:
// node scripts/try-update.mjs <installed James.exe> <folder with the next version>
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, createReadStream, existsSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';

const EXE = path.resolve(process.argv[2]), NEXT = path.resolve(process.argv[3]), DIR = path.dirname(EXE), PORT = 9378;
const HOME = mkdtempSync(path.join(os.tmpdir(), 'james-up-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, spoil = true, sent = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : `\n${String(more).slice(0, 900)}`}`); };
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return true; } catch {} await sleep(250); } return false; };
const version = () => { try { return JSON.parse(readFileSync(path.join(DIR, 'resources', 'app', 'package.json'), 'utf8')).version; } catch { return ''; } };
const ps = (c) => spawnSync('powershell.exe', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).stdout.trim();
const running = () => ps(`(Get-Process | Where-Object { $_.Path -like '${DIR}\\*' }).Id`).split(/\s+/).filter(Boolean);
const was = version(), yml = readFileSync(path.join(NEXT, 'latest.yml'), 'utf8'), next = /^version: (\S+)/m.exec(yml)[1];

// The releases page: first with a checksum that doesn't fit the file, then the true one.
const server = createServer((q, r) => {
  const name = path.basename(new URL(q.url, 'http://x').pathname), f = [NEXT, path.resolve('dist')].map((d) => path.join(d, name)).find(existsSync) ?? ''; // the old version's files stay up too, as on the releases page
  if (name === 'latest.yml') return r.end(spoil ? yml.replace(/sha512: .{8}/g, 'sha512: AAAAAAAA') : yml);
  if (!existsSync(f)) { r.statusCode = 404; return r.end(); }
  const size = statSync(f).size, m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range ?? '');
  const many = /^bytes=(\d+-\d+(?:, ?\d+-\d+)+)$/.exec(q.headers.range ?? ''); // several pieces in one request
  if (many) {
    const all = many[1].split(/, ?/).map((x) => x.split('-').map(Number)), fd = openSync(f, 'r'), out = [];
    for (const [a, b] of all) { const part = Buffer.alloc(b - a + 1); readSync(fd, part, 0, part.length, a); sent += part.length; out.push(Buffer.from(`\r\n--pieces\r\nContent-Type: application/octet-stream\r\nContent-Range: bytes ${a}-${b}/${size}\r\n\r\n`), part); }
    closeSync(fd); out.push(Buffer.from('\r\n--pieces--\r\n')); const body = Buffer.concat(out);
    r.writeHead(206, { 'Content-Type': 'multipart/byteranges; boundary=pieces', 'Content-Length': body.length }); return r.end(body);
  }
  const [a, b] = m ? [Number(m[1]), m[2] ? Number(m[2]) : size - 1] : [0, size - 1];
  if (/\.exe$/.test(name)) sent += b - a + 1;
  r.writeHead(m ? 206 : 200, { 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes', ...(m && { 'Content-Range': `bytes ${a}-${b}/${size}` }) });
  createReadStream(f, { start: a, end: b }).pipe(r);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const env = { ...process.env, JAMES_HOME: HOME, JAMES_UPDATES: `http://127.0.0.1:${server.address().port}`, DASHBOARD_PORT: '4799', ENGINE_PORT: '4798', EMBED_PORT: '4797' };

async function open() {
  const app = spawn(EXE, [`--remote-debugging-port=${PORT}`], { env, stdio: 'ignore' });
  let page; await until(async () => { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((p) => /ui\/index\.html/.test(p.url)); return page; }, 20_000);
  const ws = new WebSocket(page.webSocketDebuggerUrl), asks = new Map(); let id = 0;
  await new Promise((r) => { ws.onopen = r; }); ws.onmessage = (m) => { const r = JSON.parse(m.data); asks.get(r.id)?.(r.result); asks.delete(r.id); };
  const send = (method, params) => new Promise((ok) => { const n = ++id; asks.set(n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
  const ui = async (code) => (await send('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true })).result?.value;
  if (!await until(() => ui(`return Boolean(S.update.state)`), 15_000)) throw new Error('it never looked for a new version'); // only then has it finished opening
  return { app, ui, shot: async (n) => { const r = await send('Page.captureScreenshot', {}); if (process.env.SHOTS) writeFileSync(path.join(process.env.SHOTS, `up-${n}.png`), Buffer.from(r.data, 'base64')); } };
}
const log = () => { try { return readFileSync(path.join(HOME, 'logs', 'updates.log'), 'utf8').slice(-900); } catch { return 'no updates.log'; } };
const press = (A, t) => A.ui(`const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(t)} && x.checkVisibility()); if (!b) return false; b.click(); return true;`);
try {
  let A = await open();
  await A.ui(`window.browser.do('set', { home: 'example.com' }); window.browser.do('panel', 'settings')`);
  check('a file that isn\'t the released one is refused', await until(() => A.ui(`return S.update.state === 'failed'`), 45_000) && version() === was, `${await A.ui('return JSON.stringify(S.update)')}\n${log()}`);
  spoil = false; sent = 0;
  const t0 = Date.now(); await press(A, 'Check for updates');
  check(`finds and brings in ${next} by itself`, await until(() => A.ui(`return S.update.state === 'ready' && S.update.next === ${JSON.stringify(next)}`), 45_000), `${await A.ui('return JSON.stringify(S.update)')}\n${log()}`);
  console.log(`     ${((Date.now() - t0) / 1000).toFixed(0)} s, ${(sent / 1e6).toFixed(0)} MB of a ${(statSync(path.join(NEXT, `James-Setup-${next}.exe`)).size / 1e6).toFixed(0)} MB installer`);
  check('downloads only what changed', sent < 100e6, log());
  await sleep(500); await A.shot('ready');
  const t1 = Date.now(); const shown = await A.ui(`return JSON.stringify({ update: S.update, panel: S.panel, bar: document.getElementById('asks').innerText })`);
  check('asks before closing', await press(A, 'Update now'), `${shown}\n"later": true means somebody pressed "When I close it" in the window while this ran`);
  check('closes completely first', await until(() => A.app.exitCode !== null, 15_000));
  const done = await until(() => version() === next && running().length > 0, 60_000);
  check(`updates and opens again by itself (${((Date.now() - t1) / 1000).toFixed(0)} s)`, done, `version ${version()}, running ${running()}\n${log()}`);
  await sleep(4000); for (const id of running()) ps(`Stop-Process -Id ${id} -Force -ErrorAction SilentlyContinue`); // the copy this check made open
  await until(() => !running().length, 8000);
  A = await open(); await A.ui(`window.browser.do('panel', 'settings')`);
  check('says it is the newest', await until(() => A.ui(`return S.update.now === ${JSON.stringify(next)} && S.update.state === 'newest'`), 10_000), await A.ui('return JSON.stringify(S.update)'));
  check('kept their settings', await A.ui(`return S.settings.home`) === 'example.com'); await A.shot('newest');
  A.ui(`window.browser.do('quit')`).catch(() => {}); check('closes', await until(() => A.app.exitCode !== null, 15_000));
  // Closed with a version still waiting, it installs it now: let that finish before anything uninstalls it.
  if (version() !== next) { await sleep(3000); await until(() => !ps(`(Get-Process | Where-Object { $_.Path -like '*\\james-updater\\*' }).Id`), 60_000); }
} catch (err) { check(err.message, false, err.stack); for (const id of running()) ps(`Stop-Process -Id ${id} -Force`); }
server.close(); await sleep(500); try { rmSync(HOME, { recursive: true, force: true }); } catch {}
console.log(failed ? 'Failed' : 'All passed'); process.exit(failed ? 1 : 0);
