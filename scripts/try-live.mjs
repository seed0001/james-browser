// A live conversation with the whole of him: his real start-up, model, hearing and memory code, on an empty memory. Only
// Discord is made up: people speak with Windows' voice as Discord's own packets, and what he says plays to nobody. No
// Fish, Groq or search key is used. Close James first: the model needs the card. Run: npm run try-live, or with
// one part of it, about a minute each: npm run try-live -- talk | quiet | room
// npm run try-live -- wiring (or wiring talk, wiring quiet, wiring room, which can run side by side): a made-up model instead of his, so it can run while James is on. It checks everything but
// what his own model makes of it.
import { registerHooks } from 'node:module';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const args = process.argv.slice(2), wiring = args.includes('wiring'), only = args.find((a) => a !== 'wiring'), P = 4790 + 3 * ['talk', 'quiet', 'room'].indexOf(only);
const dir = mkdtempSync(path.join(os.tmpdir(), 'james-live-'));
Object.assign(process.env, { ATLAS_DATA: dir, GROQ_API_KEY: '', FISH_API_KEY: '', TAVILY_API_KEY: '', BOT_NAME: 'James', OWNER_NAME: 'Travis', OWNER_IDS: '1', DISCORD_TOKEN: 'made up', JAMES_KEY: 'k', DASHBOARD_PORT: String(P + 2), ENGINE_PORT: String(P + 1), EMBED_PORT: String(P), LAYA: 'off' });
const real = console.log; console.log = () => {};
const say = (...a) => real(...a);
let failed = 0; const check = (name, ok, more = '') => { if (!ok) failed++; say(`${ok ? 'OK  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); };

if (wiring) { // answers by what it was last told
  const { createServer } = await import('node:http');
  const reply = (m) => { const t = m.at(-1).content ?? '';
    if (m.at(-1).role === 'tool') return 'All right.<next after="user"/>';
    if (/turn live/.test(t)) return { live: true }; if (/cutting me off/.test(t)) return { they_said: 'give_me_longer', always: true };
    if (/sense of time/.test(t)) return 'What about dark green? <next after="user"/>'; if (/story/.test(t)) return 'The lighthouse stood at the end of a long road. '.repeat(20);
    if (/idea/.test(t)) return 'I will think about it. <next after="5" about="the color"/>'; if (/ask Chris/.test(t)) return 'Chris, what kind of dog do you have?<next after="user"/>';
    if (/wrench|drill/.test(t)) return '<next after="user"/>'; return 'That makes sense to me. <next after="user"/>'; };
  for (const port of [P, P + 1]) createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }).on('end', async () => {
    if (!q.url.includes('chat')) return r.end(JSON.stringify(q.url.includes('embed') ? { data: [], embedding: [] } : { status: 'ok' })); const { stream, messages } = JSON.parse(b);
    if (messages.slice(-2).every((m) => m.role === 'assistant') && messages.length > 1) { r.statusCode = 400; return r.end('Cannot have 2 or more assistant messages at the end of the list.'); }
    if (!stream) return r.end(JSON.stringify({ timings: {}, choices: [{ message: { content: '{"facts":[],"projects":[],"story":""}' } }] }));
    const a = reply(messages), send = (d) => r.write(`data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`); await new Promise((ok) => setTimeout(ok, 300));
    if (typeof a === 'object') send({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'conversation', arguments: JSON.stringify(a) } }] }); else for (const w of a.match(/.{1,5}/gs)) send({ content: w }); r.end('data: [DONE]\n\n'); }); }).listen(port, '127.0.0.1');
}
const W = (globalThis.W = { client: null, player: null, speaking: new EventEmitter(), streams: {}, EventEmitter });
const FAKE = {
  'discord.js': `const W = globalThis.W; const any = new Proxy({}, { get: (_, k) => k });
export const Events = any, GatewayIntentBits = any, Partials = any, ChannelType = any;
export class Client extends W.EventEmitter { constructor() { super(); W.client = this; this.user = { id: '9', tag: 'James#1' }; this.guilds = { cache: new Map() }; } async login() { this.emit('ClientReady', this); } }`,
  '@discordjs/voice': `const W = globalThis.W;
export const AudioPlayerStatus = { Idle: 'idle', Playing: 'playing' }, VoiceConnectionStatus = {}, EndBehaviorType = {}, NoSubscriberBehavior = {}, StreamType = { Raw: 'raw' };
export const entersState = async () => {}, createAudioResource = (stream) => ({ stream, began: 0, get playbackDuration() { return this.began ? Date.now() - this.began : 0; } });
export function createAudioPlayer() { const p = new W.EventEmitter(); p.state = { status: 'idle' }; W.player = p; let n = 0;
  p.play = async (r) => { const me = ++n; let size = 0; for await (const c of r.stream) size += c.length; if (me !== n) return; r.began = Date.now(); p.state = { status: 'playing', resource: r }; p.emit('playing'); p.timer = setTimeout(() => { if (me === n) p.stop(); }, size / 192); };
  p.stop = () => { n++; clearTimeout(p.timer); if (p.state.status === 'idle') return; p.state = { status: 'idle' }; p.emit('idle'); }; return p; }
export const joinVoiceChannel = () => Object.assign(new W.EventEmitter(), { subscribe() {}, destroy() {}, receiver: { speaking: W.speaking, subscribe: (id, o) => (W.streams[id] = Object.assign(new W.EventEmitter(), { wait: o.end.duration })) } });`,
};
registerHooks({ resolve: (s, c, next) => (FAKE[s] ? { url: `fake:${s}`, format: 'module', shortCircuit: true } : next(s, c)), load: (u, c, next) => (u.startsWith('fake:') ? { format: 'module', shortCircuit: true, source: FAKE[u.slice(5)] } : next(u, c)) });

const { default: OpusScript } = await import('opusscript'), { pcm } = await import('../src/voice/windows-voice.js');
const people = new Map([['1', { id: '1', displayName: 'seed', user: {} }]]);
people.filter = function (f) { return new Map([...this].filter(([, m]) => f(m))); };
const channel = { id: 'c', name: 'General', guild: { id: 'g', members: { cache: people, fetch: async () => null } }, members: people, isVoiceBased: () => true };
const t0 = Date.now(); await import('../src/index.js');
const { loadLocal } = await import('../src/voice/hearing.js'); await loadLocal();
say(`started in ${Math.round((Date.now() - t0) / 1000)} s`);
W.client.emit('VoiceStateUpdate', {}, { id: '1', channel });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (where, body) => (await fetch(`http://127.0.0.1:${P + 2}${where}`, { method: body ? 'POST' : 'GET', headers: { 'x-key': 'k' }, body: body && JSON.stringify(body) })).json();
const log = () => readFileSync(path.join(dir, 'log.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const turns = () => log().filter((e) => e.type === 'turn');
const enc = new OpusScript(48000, 2, OpusScript.Application.AUDIO);
const trim = (b) => { let a = 0, z = b.length; const loud = (i) => Math.abs(b.readInt16LE(i)) > 400; while (a < z - 4 && !loud(a)) a += 4; while (z > a + 4 && !loud(z - 4)) z -= 4; return Buffer.from(b.subarray(a, z)); };
// Someone says it, at the speed of talk. Comes back when they stop.
async function speaks(text, id = '1') {
  const sound = trim(await pcm(text)); W.speaking.emit('start', id); const stream = W.streams[id], began = Date.now();
  for (let i = 0, n = 0; i + 3840 <= sound.length; i += 3840, n++) { const wait = began + n * 20 - Date.now(); if (wait > 0) await sleep(wait); stream.emit('data', Buffer.from(enc.encode(sound.subarray(i, i + 3840), 960))); }
  setTimeout(() => stream.emit('end'), stream.wait); return Date.now();
}
const until = async (f, ms = 25000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await f(); if (v) return v; await sleep(100); } return null; };
const st = () => api('/api/status');
const done = async (n, ms) => { const ok = await until(() => turns().length > n, ms); await until(async () => { const s = await st(); return !s.talking && !s.thinking; }, 60000); return ok ? turns().at(-1) : null; };
const show = (who, t, e) => say(`     ${who}: ${t}\n     James: ${e ? e.text || '(nothing)' : '(not asked)'}${e?.firstSentenceMs ? `  [${e.firstSentenceMs} ms]` : ''}`);
let n, e; const part = (p) => !only || only === p;
// ---- Out loud in his app (src/voice/desk.js): this stands in for the app, its microphone and its speakers ----
const desk = { clips: [], playing: null, stopped: 0, back: false };
async function deskOpen() {
  await api('/api/desk', { on: true });
  const res = await fetch(`http://127.0.0.1:${P + 2}/api/desk/listen`, { headers: { 'x-key': 'k' } });
  (async () => { let rest = ''; for await (const c of res.body) { rest += Buffer.from(c).toString(); let i; while ((i = rest.indexOf('\n')) >= 0) { const m = JSON.parse(rest.slice(0, i)); rest = rest.slice(i + 1); deskGot(m); } } })().catch(() => {});
}
const told = (id, what) => api('/api/desk/told', { id, what });
function deskGot(m) {
  if (m.stop && desk.playing?.id === m.stop) { clearTimeout(desk.playing.t); desk.playing = null; desk.stopped++; }
  if (!m.clip) return;
  const audio = Buffer.from(m.audio, 'base64'); desk.clips.push(audio.length);
  told(m.clip, 'playing'); desk.playing = { id: m.clip, audio, at: Date.now(), t: setTimeout(() => { desk.playing = null; told(m.clip, 'ended'); }, audio.length / 192) };
}
const mono = (st) => { const out = Buffer.alloc(st.length / 2); for (let i = 0; i * 4 < st.length; i++) out.writeInt16LE(st.readInt16LE(i * 4), i * 2); return out; };
// Said into the microphone at the speed of talk, a tenth of a second at a time, with quiet before and after.
async function deskSays(text, { loud = 1 } = {}) {
  let sound = mono(trim(await pcm(text))); if (loud !== 1) for (let i = 0; i < sound.length; i += 2) sound.writeInt16LE(Math.round(sound.readInt16LE(i) * loud), i);
  sound = Buffer.concat([Buffer.alloc(9600 * 3), sound, Buffer.alloc(9600 * 12)]); const began = Date.now();
  for (let i = 0, k = 0; i < sound.length; i += 9600, k++) { const wait = began + k * 100 - Date.now(); if (wait > 0) await sleep(wait); await fetch(`http://127.0.0.1:${P + 2}/api/desk/hear`, { method: 'POST', headers: { 'x-key': 'k' }, body: sound.subarray(i, i + 9600) }); }
  return Date.now();
}
try {
  if (only === 'desk') {
  const r = await api('/api/desk', { on: true }); check('not while he is in your Discord call', /Discord call/.test(r.error ?? ''), JSON.stringify(r));
  W.client.emit('VoiceStateUpdate', { id: '1', channel }, { id: '1', channel: null }); await sleep(300);
  await deskOpen(); check('talking out loud in the app switches on', (await st()).desk === true && (await st()).call);
  await api('/api/conversation', { set: { live: false } });
  n = turns().length; await deskSays('I wonder if it will rain later today.'); await sleep(5000); check('live conversation off: without his name, not answered', turns().length === n);
  n = turns().length; await deskSays('James, what color is the sky?'); e = await done(n); show('Travis, out loud', 'James, what color is the sky?', e); check('with his name: answered out loud in the app', e?.text && desk.clips.length > 0, desk.clips);
  await api('/api/conversation', { set: { live: true, speakUpMs: 600000, speakUpMaxMs: 600000 } });
  n = turns().length; await deskSays('I have been thinking about the old truck, and whether to sell it.'); e = await done(n); show('Travis, out loud', '… the old truck …', e); check('live conversation on: answered with no name', /truck/i.test(e?.heard ?? ''), JSON.stringify(log().filter((x) => ['heard', 'blip', 'talk', 'hushed'].includes(x.type)).slice(-8).map((x) => [x.type, x.text ?? x.message, x.ms])));
  // His own voice back into the microphone, as from the speakers, while he talks: nothing.
  n = turns().length; const stopped = desk.stopped; await deskSays('Tell me a long story about a lighthouse keeper, at least ten sentences.'); await until(() => desk.playing, 30000);
  if (desk.playing) { const own = desk.playing.audio, back = mono(own.subarray(0, Math.min(own.length, 192 * 2500))); for (let i = 0; i < back.length; i += 2) back.writeInt16LE(Math.round(back.readInt16LE(i) * 0.6), i);
    for (let i = 0; i < back.length; i += 9600) { await fetch(`http://127.0.0.1:${P + 2}/api/desk/hear`, { method: 'POST', headers: { 'x-key': 'k' }, body: back.subarray(i, i + 9600) }); await sleep(100); } await fetch(`http://127.0.0.1:${P + 2}/api/desk/hear`, { method: 'POST', headers: { 'x-key': 'k' }, body: Buffer.alloc(9600 * 15) }); await sleep(1500); }
  check('his own voice coming back is not taken as someone talking', desk.stopped === stopped && (await st()).talking, `stopped ${desk.stopped - stopped} ${JSON.stringify(log().slice(-14).map((x) => [x.type, x.text ?? x.message ?? x.why, x.ms]))}`);
  await deskSays('Okay hold up, what was his name?'); check('talked over in the app, he stops', await until(() => desk.stopped > stopped, 8000));
  e = await done(n + 1); show('Travis, out loud', 'Okay hold up, what was his name?', e);
  await api('/api/desk', { on: false }); check('and switches off', (await st()).desk === false && !(await st()).call);
  }
  if (only === 'desk') throw Object.assign(new Error('done'), { fine: true });
  if (part('talk')) {
  n = turns().length; await speaks('James, turn live conversation on.'); e = await done(n); show('Travis', 'James, turn live conversation on.', e); check('switched on by asking', (await st()).live === true);
  }
  await api('/api/conversation', { set: { live: true } });
  await api('/api/conversation', { set: { speakUpMs: 600000, speakUpMaxMs: 600000 } });
  if (part('talk')) {
  n = turns().length; await speaks('I have been thinking about the'); await sleep(1300); const end = await speaks('old truck, and whether I should sell it or fix it.'); await until(() => W.player.state.status === 'playing'); const took = Date.now() - end; e = await done(n);
  show('Travis', 'I have been thinking about the … old truck, and whether I should sell it or fix it.', e); check('a thought with a pause in it gets one answer, with no name said', turns().length === n + 1 && /thinking/i.test(e?.heard) && /truck/i.test(e?.heard), e?.heard); check('he is heard soon after the last word', took < 6000, `${took} ms`);
  n = turns().length; await speaks('Tell me a long story about a lighthouse keeper, at least ten sentences.'); await until(() => W.player.state.status === 'playing'); await sleep(5000); await speaks('Okay hold up, what was his name?'); check('talked over, he stops', W.player.state.status !== 'playing');
  await done(n + 1); const { default: Db } = { default: (await import('../src/store.js')) }, mine = Db.linesAfter(0).filter((l) => l.kind === 'me'), cut = mine.find((l) => l.text.endsWith('—')), full = turns()[n];
  check('only what was heard of the story is kept', cut && cut.text.length < 400, cut?.text); show('Travis', 'Okay hold up, what was his name?', turns().at(-1)); say(`     (he had written ${full.text.length} letters of it)`);
  const hist = JSON.parse(readFileSync(path.join(dir, 'history.json'), 'utf8')); check('in the conversation he reads too', hist.some((m) => m.role === 'assistant' && m.content?.endsWith('—')));
  n = turns().length; await speaks('You keep cutting me off. Always give me longer to finish.'); e = await done(n); show('Travis', 'You keep cutting me off. Always give me longer to finish.', e); const c = await api('/api/conversation'); check('told to wait longer, for good', c.people.Travis.addedMs >= 700, JSON.stringify(c.people.Travis));
  }
  if (part('quiet')) {
  n = turns().length; await api('/api/conversation', { set: { speakUpMs: 6000, speakUpMaxMs: 30000 } }); await speaks('I am going to sit here and think about what color to paint the shop. Jump in if you get an idea.'); e = await done(n); show('Travis', '… what color to paint the shop. Jump in if you get an idea.', e);
  const { due } = await api('/api/conversation'); say(`     next: ${due ? `${due.kind} in ${Math.round(due.inMs / 1000)} s` : 'waits for someone to speak'}`);
  const looked = due && await until(() => log().find((x) => x.what === 'look'), Math.min(90000, due.inMs + 3000)); check('quiet: he gets a chance to speak', looked, looked?.message);
  if (looked) { e = await done(n + 1, 15000); say(`     James, by himself: ${e?.text || '(nothing)'}`); } await api('/api/conversation', { set: { proactive: false } });
  }
  if (part('room')) {
  await api('/api/conversation', { set: { proactive: false } });
  people.set('2', { id: '2', displayName: 'Chris', user: {} }); await sleep(500); await until(async () => !(await st()).talking); if (!only) await sleep(16000);
  n = turns().length; await speaks('Chris, did you bring the drill with you?'); await sleep(6000); check('two people here: the owner without his name is not answered', turns().length === n);
  await speaks('James, ask Chris what kind of dog he has.'); e = await done(n); show('Travis', 'James, ask Chris what kind of dog he has.', e);
  n = turns().length; await speaks('He is a big brown lab named Duke.', '2'); e = await done(n, 12000); show('Chris', 'He is a big brown lab named Duke.', e); check('Chris answers him without his name, and he takes it', e?.text);
  n = turns().length; await speaks('Travis, hand me that wrench over there.', '2'); e = await done(n, 12000); show('Chris', 'Travis, hand me that wrench over there.', e); check('but what Chris says to Travis he leaves alone', !e?.text);
  }
  const all = turns().map((x) => x.text).join(' '); check('no tag or note was ever said', !/<|next after|sense of time/i.test(all)); const errors = log().filter((x) => x.type === 'error'); for (const x of log().filter((l) => l.type === 'talk')) say(`     engine: ${x.message}`); check('no errors', !errors.length, errors.map((x) => `${x.where}: ${x.message}`).join(' | '));
  const reads = log().filter((x) => x.type === 'model'); say(`     model used ${reads.length} times, reading ${reads.map((x) => `${x.read} in ${(x.readMs / 1000).toFixed(1)}s`).join(', ')}; first sentence after ${turns().filter((x) => x.firstSentenceMs).map((x) => x.firstSentenceMs).join(', ')} ms`);
} catch (err) { if (!err.fine) { failed++; say(err.stack); } }
say(failed ? `\n${failed} failed` : '\nAll passed'); process.exitCode = failed ? 1 : 0;
process.on('exit', () => { try { rmSync(dir, { recursive: true, force: true }); } catch {} });
process.emit('SIGTERM'); // his own way of going down: the model goes with him
