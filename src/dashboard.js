import { createServer } from 'node:http';
import { closeSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { config, DATA_DIR, PERSONA_FILE } from './config.js';
import * as engine from './engine.js';
import * as brain from './brain.js';
import * as history from './history.js';
import * as laya from './laya.js';
import * as meaning from './meaning.js';
import { log } from './log.js';
import { state } from './state.js';
import * as store from './store.js';
import * as thread from './thread.js';
import { LIMITS, withoutNext } from './voice/conversation.js';
import { talk } from './voice/live.js';

// What the app asks him, on this PC only (port DASHBOARD_PORT, 4699): what he's doing, the call as it goes, his persona,
// and everything in his memory, to see and to change. Only the app can: it has the key it started him with (a web page
// can reach this port too).

const KEY = process.env.JAMES_KEY;
const PERSONA = PERSONA_FILE;
const LOG = path.join(DATA_DIR, 'log.jsonl');
const SHOWN = new Set(['heard', 'turn', 'search', 'error', 'voice', 'warm', 'engine', 'ready', 'exit', 'persona', 'kept', 'tool', 'laya', 'memory', 'talk']);
const TAIL_BYTES = 512 * 1024;

let hooks = { stopTalking: () => false, say: async () => { throw new Error('he is still starting'); } };
export function setHooks(h) { hooks = { ...hooks, ...h }; }

// The last part of the log, newest last.
function recent() {
  let fd;
  try {
    const size = statSync(LOG).size;
    const start = Math.max(0, size - TAIL_BYTES);
    const buf = Buffer.alloc(size - start);
    fd = openSync(LOG, 'r');
    readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString('utf8').split('\n');
    if (start > 0) lines.shift(); // cut mid-line
    return lines.filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; } finally { if (fd !== undefined) closeSync(fd); }
}

async function status() {
  const all = recent();
  const turns = all.filter((e) => e.type === 'turn' && !e.stopped && !e.error && e.firstSentenceMs);
  const last = turns.slice(-20);
  const avg = last.length ? Math.round(last.reduce((s, e) => s + e.firstSentenceMs, 0) / last.length) : null;
  const models = all.filter((e) => e.type === 'model').slice(-20);
  const speed = models.length ? Math.round(models.reduce((s, e) => s + (e.perSecond || 0), 0) / models.length) : null;
  return {
    name: config.name,
    discord: state.discord,
    discordProblem: state.discordProblem,
    saying: state.saying,
    call: state.call, desk: Boolean(hooks.atDesk?.()),
    live: talk.live, conversation: talk.state,
    talking: Boolean(hooks.talking?.()),
    thinking: state.thinking,
    engine: Boolean(config.away) || await engine.healthy(),
    model: config.away ? config.away.model : path.basename(config.engine.model),
    uptimeMs: Date.now() - state.startedAt,
    firstSentenceAvgMs: avg,
    lastFirstSentenceMs: turns.at(-1)?.firstSentenceMs ?? null,
    wordsPerSecond: speed,
    answers: all.filter((e) => e.type === 'turn' && e.time >= state.startedAt).length,
    historyMessages: history.all().length,
    laya: laya.isReady(),
    facts: store.facts().length,
    lines: store.lastLine(),
  };
}

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1_000_000) reject(new Error('too big')); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (err) { reject(err); } });
    req.on('error', reject);
  });
}

async function route(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  const p = url.pathname;
  if (!KEY || req.headers['x-key'] !== KEY) return send(res, 403, { error: 'He is in his app now.' });
  if (req.method === 'GET' && p === '/api/status') return send(res, 200, await status());
  if (req.method === 'GET' && p === '/api/log') {
    const after = Number(url.searchParams.get('after')) || 0;
    return send(res, 200, recent().filter((e) => SHOWN.has(e.type) && e.time > after).slice(-300));
  }
  if (req.method === 'GET' && p === '/api/persona') return send(res, 200, { text: readFileSync(PERSONA, 'utf8') });
  if (req.method === 'PUT' && p === '/api/persona') {
    const { text } = await readBody(req);
    if (typeof text !== 'string' || !text.trim()) return send(res, 400, { error: 'The persona can\'t be empty.' });
    writeFileSync(PERSONA, `${text.trim()}\n`);
    log('persona', { message: 'persona saved from the dashboard' });
    brain.refresh('new persona').catch((err) => log('error', { where: 'persona', message: err.message }));
    return send(res, 200, { ok: true });
  }
  if (req.method === 'GET' && p === '/api/history') {
    return send(res, 200, history.all().filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content && !m.wake).map((m) => ({ role: m.role, content: withoutNext(m.content) })).filter((m) => m.content));
  }
if (req.method === 'POST' && p === '/api/history/clear') { await thread.clear(); log('voice', { message: 'conversation cleared from the dashboard (his memory stays)' }); return send(res, 200, { ok: true }); }
  if (req.method === 'POST' && p === '/api/say') { const { text } = await readBody(req); if (!String(text ?? '').trim()) throw new Error('nothing was said'); return send(res, 200, { text: await hooks.say(String(text).trim()) }); }
  if (req.method === 'GET' && p === '/api/memory') {
    return send(res, 200, { facts: store.facts(), removed: store.removedFacts(), projects: store.projects().map((x) => ({ ...x, items: Object.entries(store.project(x.name)).filter(([k]) => ['decisions', 'todo', 'done', 'notes'].includes(k)).flatMap(([, l]) => l) })), story: store.episodes(5000).reverse() });
  }
  if (req.method === 'GET' && p === '/api/memory/lines') return send(res, 200, store.searchLines(url.searchParams.get('find'), Number(url.searchParams.get('before')) || undefined));
  if (req.method === 'GET' && p === '/api/memory/find') return send(res, 200, await meaning.find(url.searchParams.get('about') ?? '', { limit: 15, min: 0.45, ms: 5000 }));
  if (req.method === 'POST' && p === '/api/memory') { const ok = change(await readBody(req)); return send(res, ok ? 200 : 404, ok ? { ok } : { error: 'That isn\'t in his memory any more.' }); }
  if (p === '/api/conversation') {
    if (req.method === 'POST') { const b = await readBody(req); if (b.forget) talk.forgetPerson(String(b.forget)); else talk.set(b.set ?? {}); }
    return send(res, 200, { settings: talk.settings, limits: LIMITS, state: talk.state, due: talk.due, counts: talk.counts, people: Object.fromEntries(talk.people().map((w) => [w, talk.about(w)])) });
  }
  // Talking out loud in the app (voice/desk.js): on and off, the microphone's sound, his voice back, what was played.
  if (p === '/api/desk' && req.method === 'POST') { const b = await readBody(req); const why = hooks.desk?.(b.on === true) ?? 'he is still starting'; return send(res, why ? 409 : 200, why ? { error: why } : { ok: true }); }
  if (p === '/api/desk/listen' && req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' }); return hooks.deskListen ? hooks.deskListen(res) : res.end(); }
  if (p === '/api/desk/hear' && req.method === 'POST') { const parts = []; let n = 0; for await (const c of req) { n += c.length; if (n > 2_000_000) throw new Error('too big'); parts.push(c); } hooks.deskHear?.(Buffer.concat(parts)); return send(res, 200, { ok: true }); }
  if (p === '/api/desk/told' && req.method === 'POST') { const b = await readBody(req); hooks.deskTold?.(b.id, String(b.what)); return send(res, 200, { ok: true }); }
  if (req.method === 'POST' && p === '/api/stop-talking') return send(res, 200, { ok: hooks.stopTalking() });
  return send(res, 404, { error: 'not found' });
}

// Changing what he knows by hand. What he is reading is brought up to date a moment after the last change.
let soon = null, changes = 0;
// A change made while he's already reading gets read too, after.
async function readIn() { let seen; do { seen = changes; await thread.refresh('memory changed by hand'); } while (seen !== changes); }
const readAgain = () => { changes++; meaning.catchUp().catch((err) => log('error', { where: 'memory search', message: err.message })); clearTimeout(soon); soon = setTimeout(() => { readIn().catch((err) => log('error', { where: 'memory', message: err.message })); }, 4000); };
const CHANGE = {
  fact_add: (b) => store.addFact({ about: b.about, fact: b.fact, source: 'written in the app' }),
  fact_edit: (b) => { const ok = store.editFact(b.id, b); meaning.drop('fact', b.id); return ok; },
  fact_remove: (b) => { const ok = store.retireFact(b.id); meaning.drop('fact', b.id); return ok; },
  fact_back: (b) => store.bringBackFact(b.id),
  fact_delete: (b) => store.deleteFact(b.id),
  project_add: (b) => store.updateProject({ name: b.name }),
  project_edit: (b) => store.editProject(b.id, b),
  project_remove: (b) => store.removeProject(b.id),
  item_add: (b) => store.addItem(b.project, b.kind, b.text),
  item_edit: (b) => store.editItem(b.id, b),
  item_remove: (b) => store.removeItem(b.id),
  story_edit: (b) => { const ok = store.editEpisode(b.id, b.summary); meaning.drop('episode', b.id); return ok; },
  story_remove: (b) => { const ok = store.removeEpisode(b.id); meaning.drop('episode', b.id); return ok; },
  line_remove: (b) => { if (Number(b.id) === store.lastLine()) throw new Error('that is the newest line; it can go once something else has been said'); const ok = store.removeLine(b.id); meaning.dropLine(Number(b.id)); history.drop(Number(b.id)); return ok; },
};
function change(b) {
  if (!Object.hasOwn(CHANGE, b.do)) throw new Error('no such change');
  const ok = Boolean(CHANGE[b.do](b));
  if (ok) { log('memory', { message: `changed in the app: ${b.do.replace('_', ' ')}` }); readAgain(); }
  return ok;
}

export function start() {
  const server = createServer((req, res) => route(req, res).catch((err) => send(res, 500, { error: err.message })));
  server.on('error', (err) => log('error', { where: 'dashboard', message: err.message }));
  server.listen(config.dashboardPort, '127.0.0.1', () => log('dashboard', { message: `http://127.0.0.1:${config.dashboardPort}` }));
}
