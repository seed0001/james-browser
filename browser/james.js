import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { dialog, ipcMain } from 'electron';
import { config, DEFAULT_MODEL, ENV_FILE, HOME_DIR, INSTALLED, LOG_DIR, MODEL_DIRS, NODE, ROOT } from '../src/config.js';
import { pcm } from '../src/voice/windows-voice.js';

// The app and James are one thing: opening it starts him, closing it stops him. His mind (src/) runs as its own
// process beside the window, so a heavy web page can't stall his voice. This file starts and stops it, carries what his
// pages ask for, and keeps his settings (.env). Keys and the Discord token go in and are never shown again.

let child = null, again = false, looking = 0, waiting = null, hooks = { draw: () => {} };
const key = randomBytes(24).toString('hex');
export const run = { state: 'off', note: '' }; // off, starting, on, stopping, elsewhere, failed, nomodel
const set = (state, note = '') => { run.state = state; run.note = note; hooks.draw(); };
const API = () => `http://127.0.0.1:${config.dashboardPort}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Settings ----
const OPEN = ['BOT_NAME', 'OWNER_NAME', 'OWNER_IDS', 'CHAT_CHANNEL_IDS', 'FISH_VOICE_ID', 'FISH_TTS_MODEL', 'VOICE_SILENCE_MS', 'VOICE_MIN_UTTERANCE_MS', 'MODEL_PATH', 'EMBED_MODEL_PATH', 'ENGINE_CONTEXT', 'ENGINE_CPU_LAYERS', 'ENGINE_GPU_LAYERS'];
const SECRET = ['DISCORD_TOKEN', 'FISH_API_KEY', 'GROQ_API_KEY'];
const envText = () => { try { return readFileSync(ENV_FILE, 'utf8'); } catch { return ''; } };
const env = () => dotenv.parse(envText());
export function settings() {
  const e = env();
  return { installed: INSTALLED, values: { ...Object.fromEntries(OPEN.map((k) => [k, e[k] ?? ''])), BOT_NAME: e.BOT_NAME || config.name, OWNER_NAME: e.OWNER_NAME || config.ownerName }, saved: Object.fromEntries(SECRET.map((k) => [k, Boolean(e[k])])) };
}
export function save(changes) {
  let text = envText();
  for (const [k, v] of Object.entries(changes)) {
    if (!OPEN.includes(k) && !SECRET.includes(k)) throw new Error(`${k} isn't one of his settings`);
    const clean = String(v ?? '').replace(/[\r\n]+/g, ' ').trim();
    const line = `${k}=${/[#"'\s`\\]/.test(clean) ? (clean.includes("'") ? `"${clean}"` : `'${clean}'`) : clean}`;
    const at = new RegExp(`^(\\uFEFF?)[ \\t]*${k}[ \\t]*=[^\\r\\n]*`, 'm');
    text = at.test(text) ? text.replace(at, (_, bom) => bom + line) : `${text.replace(/\s*$/, '')}\n${line}\n`;
  }
  writeFileSync(`${ENV_FILE}.tmp`, text);
  renameSync(`${ENV_FILE}.tmp`, ENV_FILE);
  if (changes.BOT_NAME) config.name = changes.BOT_NAME.trim();
  if (changes.OWNER_NAME) config.ownerName = changes.OWNER_NAME.trim();
  hooks.draw();
}
// This process read .env when it started; he must get what's in the file now, so those names are left out of what he inherits.
function cleanEnv() { const e = { ...process.env }; for (const k of [...OPEN, ...SECRET, ...Object.keys(env())]) delete e[k]; delete e.ELECTRON_RUN_AS_NODE; return e; }

// ---- Running him ----
const answering = () => fetch(`${API()}/api/status`, { headers: { 'x-key': key }, signal: AbortSignal.timeout(1500) }).then((r) => r.status).catch(() => 0);
export async function start() {
  if (child || run.state === 'starting') return;
  clearTimeout(waiting);
  const model = env().MODEL_PATH || DEFAULT_MODEL;
  if (!model || !existsSync(model)) { set('nomodel', model ? `The model he was using isn't there any more (${model}). Choose one on his Model page.` : 'He needs a model to think with. Choose one on his Model page.'); return; }
  const mine = ++looking;
  if (run.state !== 'elsewhere') set('starting');
  const there = await answering();
  if (mine !== looking || child) return; // turned off, or started again, meanwhile
  if (there) { // a James is up that this window didn't start: never two on one Discord login
    set('elsewhere'); waiting = setTimeout(start, 2000); return;
  }
  set('starting');
  const out = openSync(path.join(LOG_DIR, 'james.log'), 'w');
  const me = child = spawn(NODE, [path.join(ROOT, 'src', 'index.js')], { cwd: HOME_DIR, windowsHide: true, stdio: ['ignore', out, out, 'ipc'], env: { ...cleanEnv(), JAMES_KEY: key } });
  closeSync(out);
  let why = '';
  me.on('message', (m) => { if (m?.ready) set('on'); if (m?.failed) why = m.failed; });
  me.on('error', (err) => { why = err.code === 'ENOENT' ? INSTALLED ? 'Part of the program is missing. Installing it again puts it back.' : 'Node.js isn\'t installed on this PC.' : err.message; });
  me.on('close', (code) => {
    if (child !== me) return;
    child = null;
    const asked = run.state === 'stopping';
    if (again) { again = false; start(); } else if (asked) set('off'); else set('failed', why || `He stopped by himself (${code}). ${path.join(LOG_DIR, 'james.log')} has what happened.`);
  });
}
export async function stop() {
  clearTimeout(waiting); looking++;
  const me = child;
  if (!me) { set('off'); return; }
  set('stopping');
  const gone = new Promise((r) => me.once('close', r));
  try { me.send({ stop: true }); } catch {}
  if (await Promise.race([gone.then(() => true), sleep(8000)]) !== true) { me.kill(); await Promise.race([gone, sleep(2000)]); }
}
export async function restart() { if (!child) return start(); again = true; await stop(); }
export async function call(method, where, body) {
  if (!/^\/api\//.test(where)) throw new Error('not one of his');
  const res = await fetch(`${API()}${where}`, { method, headers: { 'x-key': key, 'Content-Type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const r = await res.json();
  if (!res.ok) throw new Error(r.error ?? `he answered ${res.status}`);
  return r;
}

// ---- Models on this PC ----
export function models() {
  const low = (p) => (p ? path.resolve(p).toLowerCase() : ''), now = env().MODEL_PATH || DEFAULT_MODEL, found = [];
  const look = (dir, deep) => {
    let list; try { list = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const f of list) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) { if (deep < 4) look(p, deep + 1); continue; }
      if (!/\.gguf$/i.test(f.name) || /mmproj|bge-|embed|-0000[2-9]-of-|-000[1-9]\d-of-/i.test(f.name)) continue;
      try { found.push({ path: p, name: f.name.replace(/\.gguf$/i, ''), size: statSync(p).size }); } catch { /* gone, or not his to read */ }
    }
  };
  for (const d of MODEL_DIRS) look(d, 0);
  if (now && !found.some((m) => low(m.path) === low(now)) && existsSync(now)) found.push({ path: now, name: path.basename(now, '.gguf'), size: statSync(now).size });
  return found.map((m) => ({ ...m, now: low(m.path) === low(now), tuned: low(m.path) === low(DEFAULT_MODEL) })).sort((a, b) => b.now - a.now || a.name.localeCompare(b.name));
}

// ---- Is the Discord token good, and can he read messages? Asked of Discord itself. ----
async function discord(token = env().DISCORD_TOKEN) {
  if (!token) return { ok: false, why: 'No token yet.' };
  const ask = (p) => fetch(`https://discord.com/api/v10${p}`, { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(8000) });
  try {
    const me = await ask('/users/@me');
    if (me.status === 401) return { ok: false, why: 'Discord says this token isn\'t valid.' };
    if (!me.ok) return { ok: false, why: `Discord answered ${me.status}.` };
    const { username } = await me.json(), about = await ask('/applications/@me').then((r) => (r.ok ? r.json() : {}));
    const reads = about.flags === undefined ? null : Boolean(about.flags & ((1 << 18) | (1 << 19)));
    // View channels, send messages, read history, connect, speak.
    return { ok: true, name: username, reads, invite: about.id ? `https://discord.com/oauth2/authorize?client_id=${about.id}&scope=bot&permissions=3214336` : '', portal: about.id ? `https://discord.com/developers/applications/${about.id}/bot` : '' };
  } catch (err) { return { ok: false, why: `Discord couldn't be reached (${err.message}).` }; }
}
async function sample() {
  const e = env();
  if (!e.FISH_API_KEY) {
    const sound = await pcm(`This is ${config.name}. That's what I sound like.`), h = Buffer.alloc(44);
    h.write('RIFF', 0); h.writeUInt32LE(36 + sound.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
    h.writeUInt32LE(48000, 24); h.writeUInt32LE(192000, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(sound.length, 40);
    return `data:audio/wav;base64,${Buffer.concat([h, sound]).toString('base64')}`;
  }
  const res = await fetch('https://api.fish.audio/v1/tts', { method: 'POST', signal: AbortSignal.timeout(20_000), headers: { Authorization: `Bearer ${e.FISH_API_KEY}`, model: e.FISH_TTS_MODEL || config.fish.model, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: `This is ${config.name}. That's what I sound like.`, format: 'mp3', ...(e.FISH_VOICE_ID && { reference_id: e.FISH_VOICE_ID }) }) });
  if (!res.ok) throw new Error(`Fish Audio answered ${res.status}`);
  return `data:audio/mpeg;base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
}

const ASK = {
  call, desk, settings, models, start, stop, restart, sample, save,
  discord: (token) => discord(token || undefined),
  async chooseModel() { const { filePaths: [p] } = await dialog.showOpenDialog(hooks.win(), { title: 'Choose a model', defaultPath: MODEL_DIRS.find((d) => existsSync(d)), filters: [{ name: 'Models', extensions: ['gguf'] }], properties: ['openFile'] }); return p ?? null; },
};
// ---- Talking out loud in his app (src/voice/desk.js): the page's microphone goes to him, his voice comes back to it ----
let deskOn = 0; // which time it was switched on; a stream from an earlier time stops
async function desk(on) {
  const me = ++deskOn;
  await call('POST', '/api/desk', { on: Boolean(on) });
  if (!on) return true;
  const res = await fetch(`${API()}/api/desk/listen`, { headers: { 'x-key': key } });
  const tell = (m) => { const w = hooks.win(); if (w && !w.isDestroyed()) w.webContents.send('desk', m); };
  (async () => {
    let rest = '';
    try { for await (const c of res.body) { if (me !== deskOn) break; rest += Buffer.from(c).toString('utf8'); let i; while ((i = rest.indexOf('\n')) >= 0) { const line = rest.slice(0, i); rest = rest.slice(i + 1); if (line) tell(JSON.parse(line)); } } } catch { /* he stopped, or it was switched off */ }
    if (me === deskOn) tell({ off: true });
  })();
  return true;
}
let sound = [], sending = false;
async function hear() { // a tenth of a second at a time, in order
  if (sending || !sound.length) return; sending = true;
  const body = Buffer.concat(sound.splice(0));
  try { await fetch(`${API()}/api/desk/hear`, { method: 'POST', headers: { 'x-key': key, 'Content-Type': 'application/octet-stream' }, body }); } catch { /* he is going down; the stream says so */ }
  sending = false; if (sound.length) hear();
}

export function wire(h) {
  hooks = h;
  ipcMain.on('desk-hear', (e, buf) => { if (hooks.fromHeader(e) && buf?.byteLength && buf.byteLength <= 96_000) { sound.push(Buffer.from(buf)); hear(); } });
  ipcMain.on('desk-told', (e, id, what) => { if (hooks.fromHeader(e)) call('POST', '/api/desk/told', { id: Number(id), what: String(what) }).catch(() => {}); });
  ipcMain.handle('james', async (e, what, ...a) => {
    if (!hooks.fromHeader(e) || !Object.hasOwn(ASK, what)) return { error: 'no' };
    try { return { value: await ASK[what](...a) }; } catch (err) { return { error: err.message }; }
  });
}
export const inCall = () => call('GET', '/api/status').then((s) => s.call).catch(() => null);
