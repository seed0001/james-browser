import * as browser from './browser.js';
import { config } from './config.js';
import * as history from './history.js';
import * as keeper from './keeper.js';
import * as llm from './llm.js';
import { log } from './log.js';
import * as memory from './memory.js';
import { state } from './state.js';
import * as store from './store.js';
import * as thread from './thread.js';

// One answer: the line he was given, read on top of the conversation so far, with what he knows about it put in front
// of it, and his tools. What he says streams out sentence by sentence (onSentence) so voice can start speaking before
// he's done.

// The browser and his memory: that is all he can touch. Nothing here may run a program or reach a file on the PC
// (kept by scripts/try-reach.mjs, which every installer build has to pass).
export const TOOLS = [...browser.BROWSER_TOOLS, ...memory.MEMORY_TOOLS];
thread.setTools(TOOLS);

const stamp = (t = Date.now()) => new Date(t).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// What's said around him: on disk at once, and read by him as it's said. While he's answering it waits its turn, so
// the conversation stays in the order he read it.
let waiting = [], answering = false, lastStamp = 0;
export function heardInRoom(who, text, where = 'voice call', kind = 'room') {
  const at = Date.now();
  const line = store.addLine({ at, who, place: where, kind, text });
  const when = at - lastStamp > 300_000 ? `[${stamp(at)}, ${where}] ` : '';
  if (when) lastStamp = at;
  waiting.push({ role: 'user', content: `${when}${who}: ${text}`, line });
  if (!answering) settle();
}
function settle() {
  if (!waiting.length) return;
  history.add(waiting); waiting = [];
  thread.keepUp();
}

// His first reading of himself: persona, memory, and the end of the conversation.
export const warm = () => thread.refresh('ready', { first: true });
export const refresh = (why) => thread.refresh(why);

// Splits streamed text into sentences as they finish.
function sentences(onSentence) {
  let buf = '';
  return {
    push(piece) {
      buf += piece;
      for (;;) {
        const m = buf.match(/^([\s\S]{12,}?[.!?…]+["')\]]*)\s+/);
        if (!m) break;
        onSentence(m[1].trim());
        buf = buf.slice(m[0].length);
      }
    },
    flush() { const rest = buf.trim(); buf = ''; if (rest) onSentence(rest); },
  };
}

async function useTool(call, ctx) {
  const name = call.function.name;
  try {
    const args = JSON.parse(call.function.arguments || '{}');
    let result;
    if (browser.isBrowser(name)) {
      const r = await browser.use(name, args, ctx);
      log(name === 'browser_search' ? 'search' : 'tool', { tool: name, message: name === 'browser_search' ? args.query : browser.did(name, args, r.about) });
      return String(r.text);
    }
    if (memory.isMemory(name)) result = await memory.use(name, args, ctx);
    else result = `There is no tool called ${name}.`;
    const about = args.about ?? args.name ?? args.fact ?? '';
    log('tool', { tool: name, message: `${name.replace('_', ' ')}${about ? `: ${about}` : ''}` });
    return String(result);
  } catch (err) {
    log('error', { where: name || 'tool', message: err.message });
    return `${name} failed: ${err.message}`;
  }
}

// Pages he has read stay in front of him while he works; the older ones are cut to their heading when there is no more
// room, and again when he's done (all but the last two), so a long look around doesn't push the conversation out.
const OLD = '\n(You read this page earlier. Open it again if you need its words.)';
function putAway(turn, keep = 2) {
  let cut = 0;
  for (const m of turn.filter((x) => x.view).slice(0, -keep || undefined)) {
    if (m.content.endsWith(OLD) || m.content.length < 600) continue;
    m.content = m.content.split('\n').slice(0, 2).join('\n').slice(0, 400) + OLD; cut++;
  }
  return cut;
}

// work (optional): { more: [] } lines added while he's working, read between his steps.
export function answer(ask) { return thread.main(() => answerNow(ask)); }
async function answerNow({ who, where, text, owner = false, signal, onSentence, work }) {
  const started = Date.now();
  answering = true;
  keeper.stepAside();
  state.thinking = true;
  let said = '', firstMs = 0, searchMs = 0;
  const turn = [];
  state.saying = '';
  const out = sentences((s) => { if (!firstMs) firstMs = Date.now() - started; onSentence?.(s); });
  try {
    // Said around him since: first, in order. (Normally already read.)
    if (waiting.length) { history.add(waiting); waiting = []; }
    const recent = history.all().slice(-2).filter((m) => m.role === 'user').map((m) => m.content).join('\n').slice(-400);
    const line = store.addLine({ who, place: where, kind: 'to', text });
    lastStamp = Date.now();
    const known = await memory.bearingOn(text, recent).catch((err) => { log('error', { where: 'recall', message: err.message }); return ''; });
    searchMs = Date.now() - started;
    turn.push({ role: 'user', line, content: `(Memory searched: ${known ? `this may bear on it.\n${known}` : 'nothing more than you already see.'})\n\n[${stamp()}, ${where}] ${who}: ${text}` });
    for (;;) {
      signal?.throwIfAborted();
      if (history.size([...thread.prompt(), ...turn]) > config.thread.full) putAway(turn, 1);
      const { content, toolCalls } = await llm.step([...thread.prompt(), ...turn], TOOLS, { slot: thread.currentSlot(), signal, onText: (p) => { said += p; state.saying = said; out.push(p); } });
      if (!toolCalls.length) { out.flush(); turn.push({ role: 'assistant', content }); break; }
      out.flush();
      if (said && !/\s$/.test(said)) said += ' ';
      turn.push({ role: 'assistant', content: content || null, tool_calls: toolCalls });
      for (const call of toolCalls) turn.push({ role: 'tool', tool_call_id: call.id, ...(browser.isBrowser(call.function.name) && { view: true }), content: signal?.aborted ? 'Stopped before this was done.' : await useTool(call, { who, where, owner, signal }) });
      for (const m of work?.more.splice(0) ?? []) turn.push({ role: 'user', line: store.addLine({ who: m.who, place: where, kind: 'to', text: m.text }), content: `[${stamp()}, while you're working] ${m.who}: ${m.text}` });
    }
    return said.trim();
  } catch (err) {
    // Stopped, or failed: the line, the work done so far and what he got out are kept.
    if (turn.length && turn.at(-1).role !== 'assistant') turn.push({ role: 'assistant', content: lastPart(said, turn) });
    if (!signal?.aborted) { log('turn', { where, who, heard: text, text: said.trim(), error: err.message, ms: Date.now() - started }); throw err; }
    return said.trim();
  } finally {
    const cut = putAway(turn);
    if (turn.length) history.add(turn);
    if (said.trim()) store.addLine({ who: config.name, place: where, kind: 'me', text: said.trim() });
    const stopped = signal?.aborted;
    if (turn.length && turn.at(-1).role === 'assistant') log('turn', { where, who, heard: text, text: said.trim(), ...(stopped && { stopped }), ms: Date.now() - started, recallMs: searchMs, firstSentenceMs: firstMs || undefined });
    answering = false;
    state.thinking = false; state.saying = '';
    keeper.stepAside();
    setImmediate(() => { settle(); if (cut) thread.keepUp(); });
  }
}
// What he had said of the step that was cut off (the steps before it are already in the turn).
function lastPart(said, turn) {
  const before = turn.filter((m) => m.role === 'assistant' && m.content).map((m) => m.content).join(' ');
  return said.slice(before.length).trim();
}
