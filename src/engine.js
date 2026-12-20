import { spawn, execFile } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { config, DATA_DIR, LOG_DIR } from './config.js';
import { log } from './log.js';

// His brain: the model chosen on his Model page, run by llama.cpp's server.
// Two slots: one holds the conversation, so whatever he has already read stays read and each answer only reads what's
// new. The other does the background work (memory, and reading a shortened conversation in before switching to it).

export const URL_ = `http://127.0.0.1:${config.engine.port}`;
const PID = path.join(DATA_DIR, 'engine.pid');
const EXE = path.join(config.engine.dir, 'llama-server.exe');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const up = (url, ms = 2000) => fetch(url, { signal: AbortSignal.timeout(ms) }).then((r) => r.ok).catch(() => false);
export const healthy = () => up(`${URL_}/health`, 3000);

// The graphics cards to use when none is named: the real ones, without the graphics built into the processor (using
// both slowed reading from 319 to 232 tokens a second, measured 2026-12-19). None found: the engine decides.
const BUILT_IN = /Radeon\(TM\)( \d+M)? Graphics|Radeon \d+M\b|(UHD|HD|Iris|Intel\(R\)) .*Graphics|Intel\(R\) Graphics/i;
export const realCards = (listed) => [...String(listed).matchAll(/^\s*(\w+\d+): (.+?) \(\d+ MiB/gm)].filter(([, , name]) => !BUILT_IN.test(name) || /Arc.* [AB]\d{3}/i.test(name)).map(([, id]) => id).join(',');
const cards = () => new Promise((ok) => execFile(EXE, ['--list-devices'], { cwd: config.engine.dir, windowsHide: true, timeout: 15_000 }, (_err, out, err) => ok(realCards(`${out}\n${err}`))));

function args() {
  const e = config.engine;
  return ['-m', e.model, '--host', '127.0.0.1', '--port', String(e.port),
    ...(e.device ? ['-dev', e.device] : []), ...(e.fit ? ['-fit', 'on'] : ['-ngl', String(e.gpuLayers), '-fit', 'off', '-ncmoe', String(e.cpuLayers)]), '-t', String(e.threads),
    ...(e.cacheMib ? ['--moe-cache-mib', String(e.cacheMib)] : []), ...(e.loadMode ? ['-lm', e.loadMode] : []),
    '-ub', String(e.batch), '-b', String(e.batch), '-np', '2', '-kvu', '--no-cache-idle-slots', '--checkpoint-min-step', '2048',
    '-c', String(e.context), '--jinja', '--prio', '1'];
}

export async function start() {
  if (await healthy()) {
    const has = await fetch(`${URL_}/props`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json()).then((p) => p.model_path).catch(() => '');
    if (!has || path.resolve(has).toLowerCase() === path.resolve(config.engine.model).toLowerCase()) { log('engine', { message: 'already running; using it' }); return; }
    stop(); // his own engine, still up with the model he had before
    for (let i = 0; i < 40 && await healthy(); i++) await sleep(250);
    if (await healthy()) throw new Error(`another engine is using port ${config.engine.port} with a different model (${path.basename(has)})`);
  }
  if (!existsSync(EXE)) throw new Error(`the engine isn't there (${EXE})`);
  if (!existsSync(config.engine.model)) throw new Error(`the model isn't there (${config.engine.model})`);

  const t0 = Date.now();
  config.engine.device ||= await cards();
  const out = openSync(path.join(LOG_DIR, 'engine.log'), 'w');
  // From 512 new tokens up, the RAM layers are copied to the card to be read there. The copy alone takes a second, so a
  // line someone says (under that) is worked where it is: 40 tokens in 0.25 s instead of 1.1.
  const child = spawn(EXE, args(), { cwd: config.engine.dir, windowsHide: true, stdio: ['ignore', out, out], env: { ...process.env, GGML_OP_OFFLOAD_MIN_BATCH: '512' } });
  closeSync(out);
  let dead = null;
  child.on('error', (err) => { dead = err.message; });
  child.on('exit', (code) => { dead ??= `it stopped with code ${code}`; });
  while (dead === null) {
    if (await healthy()) {
      writeFileSync(PID, String(child.pid));
      log('engine', { message: `model loaded in ${((Date.now() - t0) / 1000).toFixed(1)}s` });
      return;
    }
    await sleep(300);
  }
  // The cache needs a fixed amount of the card. When other programs have it, he starts on what is free instead.
  const e = config.engine;
  if (e.cacheMib || e.loadMode) {
    log('engine', { message: `the faster setup didn't fit (${dead}); starting on what's free` });
    Object.assign(e, { fit: true, cacheMib: 0, loadMode: '' });
    return start();
  }
  throw new Error(`the model didn't load (${dead}); see logs/engine.log`);
}

// Only the engines he started (checked by their path), never another llama-server on this PC.
export function stopPid(file) {
  let pid = 0;
  try { pid = Number(readFileSync(file, 'utf8')); } catch { return; }
  if (!pid) return;
  execFile('powershell.exe', ['-NoProfile', '-Command', `Get-Process -Id ${pid} -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${EXE}' } | Stop-Process -Force`], { windowsHide: true }, () => {});
}
export const stop = () => stopPid(PID);
