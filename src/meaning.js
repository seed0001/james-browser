import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { config, DATA_DIR, LOG_DIR } from './config.js';
import { stopPid } from './engine.js';
import { log } from './log.js';
import * as store from './store.js';
import { keywords, words } from './words.js';

// Finding what he knows by what it means, not only by its words: bge-m3 from the shared models folder, on the
// processor, so it never takes the card from his answers. If it's down, the words alone are used.

const URL_ = `http://127.0.0.1:${config.embed.port}`;
const PID = path.join(DATA_DIR, 'embed.pid');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const up = () => fetch(`${URL_}/health`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok).catch(() => false);

const on = Boolean(config.embed.model); // no model for it: everything is searched by its words

export async function start() {
  if (!on) return;
  // Meanings from one model can't be compared with another's: a different model starts them over.
  const before = store.meta('embed_model'), now = path.basename(config.embed.model);
  if (before && before !== now) { store.clearVectors(); index = []; }
  store.setMeta('embed_model', now);
  if (await up()) return;
  if (!existsSync(config.embed.model)) throw new Error(`the memory search model isn't there (${config.embed.model})`);
  const out = openSync(path.join(LOG_DIR, 'embed.log'), 'w');
  const child = spawn(path.join(config.engine.dir, 'llama-server.exe'), ['-m', config.embed.model, '--embedding', '--host', '127.0.0.1', '--port', String(config.embed.port),
    '-dev', 'none', '-ngl', '0', '-t', '6', '-c', '8192', '-b', '8192', '-ub', '8192', '-np', '1'], { cwd: config.engine.dir, windowsHide: true, stdio: ['ignore', out, out] });
  closeSync(out);
  let dead = null;
  child.on('error', (err) => { dead = err.message; });
  child.on('exit', (code) => { dead ??= `it stopped with code ${code}`; });
  while (dead === null) {
    if (await up()) { writeFileSync(PID, String(child.pid)); return; }
    await sleep(200);
  }
  throw new Error(`the memory search model didn't load (${dead}); see logs/embed.log`);
}
export const stop = () => stopPid(PID);

export async function embed(texts, ms = 20_000) {
  const res = await fetch(`${URL_}/v1/embeddings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input: texts }), signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`memory search answered ${res.status}`);
  return (await res.json()).data.sort((a, b) => a.index - b.index).map((d) => {
    const v = Float32Array.from(d.embedding);
    const len = Math.hypot(...v) || 1;
    return v.map((x) => x / len);
  });
}

// ---- Everything searchable, in memory. kind: fact, episode, talk (ref = the first line of a stretch of talk) ----
const TALK_LINES = 8;
let index = [];
const textOf = {
  fact: (id) => { const f = store.factById(id); return f?.active ? `${f.about}: ${f.fact}` : null; },
  episode: (id) => store.episodeById(id)?.summary ?? null,
  talk: (id) => talkText(id),
};
const talkText = (id) => store.linesBetween(id, id + TALK_LINES - 1).map((l) => `${l.who}: ${l.text}`).join('\n') || null;

export function load() { index = store.vectors(); }

// Whatever has no vector yet gets one (new facts, new episodes, finished stretches of talk).
let lastRun = Promise.resolve(0); // one at a time, so nothing is put in twice
export function catchUp() { const run = lastRun.then(catchUpNow); lastRun = run.catch(() => 0); return run; }
const talks = () => { const last = store.lastLine(), ids = []; for (let id = 1; id + TALK_LINES - 1 <= last; id += TALK_LINES) ids.push(id); return ids; };
async function catchUpNow() {
  if (!on) return 0;
  const have = new Set(index.map((v) => `${v.kind}${v.ref}`));
  const want = [];
  for (const f of store.facts()) if (!have.has(`fact${f.id}`)) want.push(['fact', f.id]);
  for (const e of store.episodes(1e6)) if (!have.has(`episode${e.id}`)) want.push(['episode', e.id]);
  for (const id of talks()) if (!have.has(`talk${id}`)) want.push(['talk', id]);
  for (let i = 0; i < want.length; i += 16) {
    const part = want.slice(i, i + 16).map(([kind, ref]) => ({ kind, ref, text: textOf[kind](ref) })).filter((p) => p.text);
    if (!part.length) continue;
    const vecs = await embed(part.map((p) => p.text.slice(0, 6000)), 120_000);
    store.transaction(() => part.forEach((p, k) => { if (textOf[p.kind](p.ref) !== p.text) return; /* changed meanwhile: the next run does it */ store.addVector(p.kind, p.ref, vecs[k]); index.push({ kind: p.kind, ref: p.ref, vec: vecs[k] }); }));
  }
  return want.length;
}

// Something was changed or taken out: its old meaning goes (changed ones get a new one from catchUp).
export function drop(kind, ref) { store.dropVector(kind, ref); index = index.filter((v) => !(v.kind === kind && v.ref === Number(ref))); }
export const dropLine = (id) => drop('talk', id - ((id - 1) % TALK_LINES));

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

// What he knows that bears on some words, closest first: { kind, ref, score, text }. Meaning counts, and shared
// uncommon words lift it. before: only talk from before that line (the rest he's already reading).
export async function find(text, { limit = 8, min = 0.5, kinds = ['fact', 'episode', 'talk'], before = Infinity, skip = new Set(), ms = 1500 } = {}) {
  let vec = null;
  if (on) try { [vec] = await embed([String(text).slice(0, 4000)], ms); } catch (err) { log('error', { where: 'memory search', message: err.message }); }
  const keys = keywords(text);
  const hits = [];
  const all = on ? index : [...store.facts().map((f) => ({ kind: 'fact', ref: f.id })), ...store.episodes(1e6).map((e) => ({ kind: 'episode', ref: e.id })), ...talks().map((ref) => ({ kind: 'talk', ref }))];
  for (const v of all) {
    if (!kinds.includes(v.kind) || skip.has(`${v.kind}${v.ref}`)) continue;
    if (v.kind === 'talk' && v.ref + TALK_LINES > before) continue;
    const near = vec ? dot(vec, v.vec) : 0;
    if (vec && near < min - 0.15) continue;
    const t = textOf[v.kind](v.ref);
    if (!t) continue;
    const has = new Set(words(t));
    const shared = keys.length ? keys.filter((k) => has.has(k)).length / keys.length : 0;
    const score = vec ? near + 0.15 * shared : shared;
    if (score >= min) hits.push({ kind: v.kind, ref: v.ref, score, text: t });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

const day = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
export function show(hits) {
  return hits.map((h) => {
    if (h.kind === 'fact') return `- ${h.text}`;
    if (h.kind === 'episode') return `- (${day(store.episodeById(h.ref).at)}) ${h.text}`;
    return `- Said on ${day(store.linesBetween(h.ref, h.ref)[0]?.at ?? Date.now())}:\n${h.text.split('\n').map((l) => `    ${l}`).join('\n')}`;
  }).join('\n');
}
