import { spawn } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { config, DATA_DIR, LOG_DIR } from './config.js';
import { log } from './log.js';
import { killTreeSync } from './proc-tree.js';
import * as store from './store.js';

// Laya, the decision model, on the processor (tools/laya). Two quick calls about what people say in a call:
//   whileBusy  a line for him while he's talking or working: carry on, stop, something to add, or something new?
// Stopping him or adding to his work counts only when Laya marks it sure ("auto"). Not loaded or too slow: his name
// decides, as before.
// Every call is kept in data/decisions.jsonl. Taught by tools/laya/teach.py from real lines; the words of the
// questions and states here and in tools/laya/questions.json must stay the same as what it was taught on.

const { port, dir } = config.laya;
const URL_ = `http://127.0.0.1:${port}`;
const PY = path.join(dir, 'venv', 'Scripts', 'python.exe');
const FILE = path.join(DATA_DIR, 'decisions.jsonl');
export const QUESTIONS = JSON.parse(readFileSync(path.join(dir, 'questions.json'), 'utf8'));

let proc = null, ready = false;
export const isReady = () => ready;
const up = () => fetch(`${URL_}/health`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok).catch(() => false);

export async function start() {
  if (!existsSync(PY)) { log('error', { where: 'Laya', message: 'not installed (tools/laya/venv)' }); return; }
  if (await up()) { ready = true; return; }
  const out = openSync(path.join(LOG_DIR, 'laya.log'), 'w');
  proc = spawn(PY, ['-I', path.join(dir, 'serve.py')], { cwd: dir, windowsHide: true, stdio: ['ignore', out, out], env: { ...process.env, LAYA_PORT: String(port) } });
  closeSync(out);
  proc.on('error', (err) => { log('error', { where: 'Laya', message: err.message }); proc = null; });
  proc.on('exit', (code) => { if (ready) log('error', { where: 'Laya', message: `it stopped (${code}); see logs/laya.log` }); ready = false; proc = null; });
  const t0 = Date.now();
  while (proc && Date.now() - t0 < 300_000) {
    if (await up()) { ready = true; log('laya', { message: `Laya ready in ${((Date.now() - t0) / 1000).toFixed(0)}s` }); return; }
    await new Promise((r) => setTimeout(r, 500));
  }
}
export function stop() { if (proc) try { killTreeSync([proc.pid]); } catch {} proc = null; ready = false; }

async function decide(kind, state) {
  if (!ready) return null;
  try {
    const res = await fetch(`${URL_}/decide`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state, questions: { [kind]: QUESTIONS[kind] } }), signal: AbortSignal.timeout(2000) });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    const a = data.answers[kind];
    const out = { choice: a.choice, sure: a.route === 'auto', confidence: a.answer_confidence, ms: data.ms };
    try { appendFileSync(FILE, `${JSON.stringify({ at: Date.now(), kind, state, ...out })}\n`); } catch {}
    return out;
  } catch (err) { log('error', { where: 'Laya', message: err.message }); return null; }
}

// What Laya reads for a line: who's there, what he last said and how long ago, what was said since, and the line.
export function lineState(before, { who, text, at }) {
  const others = [...new Set(before.filter((l) => l.kind !== 'me' && l.who !== who && at - l.at < 300_000).map((l) => l.who))].sort();
  const i = before.findLastIndex((l) => l.kind === 'me');
  const ago = i < 0 ? Infinity : (at - before[i].at) / 1000;
  const flat = (t, n) => t.replace(/\s+/g, ' ').slice(-n);
  const out = [others.length ? `${who} is with ${others.join(', ')}.` : `${who} is alone with the AI.`];
  if (ago > 600) out.push('The AI has not spoken for a long time.');
  else {
    out.push(`${ago < 15 ? 'Moments' : ago < 90 ? 'A minute' : 'Some minutes'} ago the AI said: "${flat(before[i].text, 200)}"`);
    for (const l of before.slice(i + 1).slice(-3)) out.push(`Then ${l.who}: "${flat(l.text, 120)}"`);
  }
  out.push(`${who} now says: "${text}"`);
  return out.join('\n');
}

// null when it can't say, or isn't sure.
export async function whileBusy(doing, who, text) {
  const d = await decide('while_busy', `Task in progress: ${doing}\n${who} just said: "${text}"`);
  if (d) log('laya', { message: `"${text.slice(0, 60)}" while busy: ${d.choice}${d.sure ? '' : ' (not sure)'}`, ...d });
  return d && (d.sure || d.choice === 'stop') ? d.choice : null; // a wrong stop costs little; talking on after one doesn't
}
