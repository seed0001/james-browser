import * as browser from './browser.js';
import { config } from './config.js';
import * as history from './history.js';
import * as keeper from './keeper.js';
import * as llm from './llm.js';
import { log } from './log.js';
import * as memory from './memory.js';
import * as pictures from './pictures.js';
import { state } from './state.js';
import * as store from './store.js';
import * as thread from './thread.js';
import { MARK, nextFilter, OVER, TOOL, useTool as setTalk, withoutNext } from './voice/conversation.js';
import { talk } from './voice/live.js';

// One answer: the line he was given, read on top of the conversation so far, with what he knows about it put in front
// of it, and his tools. What he says streams out sentence by sentence (onSentence) so voice can start speaking before
// he's done.

// The browser, his memory and his own pictures: that is all he can touch. Nothing here may run a program or reach a
// file on the PC (kept by scripts/try-reach.mjs, which every installer build has to pass).
export const TOOLS = [...browser.BROWSER_TOOLS, ...memory.MEMORY_TOOLS, ...pictures.PICTURE_TOOLS, TOOL];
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
    if (pictures.isPicture(name)) { result = await pictures.use(name, args, ctx); log('tool', { tool: name, message: pictures.did(args) }); return String(result); }
    if (memory.isMemory(name)) result = await memory.use(name, args, ctx);
    else if (name === TOOL.function.name) result = setTalk(talk, args, ctx.who);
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

const MAYBE = '(without your name, right after you spoke: yours only if it answers you; if it is for somebody else, only the tag) ';
// How live conversation works, told once: it stays in view with the conversation, so it isn't told again until it has
// moved out of it. Switched off since: that is told once too.
function liveNote(live) {
  const last = thread.prompt().slice(1).findLast((m) => m.role === 'user' && (m.content?.includes(MARK) || m.content?.includes(OVER)));
  const told = Boolean(last?.content.includes(MARK) && !last.content.includes(OVER));
  return live ? (told ? `${talk.reminder()}\n` : `${talk.rules()}\n`) : told ? `${OVER}\n` : '';
}

// What he was cut off in the middle of: only what was heard is kept, in the conversation and in his memory.
// kept: what answerNow() put in work.kept. heard: the words that came out loud.
export function onlyHeard(kept, heard) {
  if (!kept) return;
  let left = heard.split(/\s+/).filter(Boolean).length;
  for (const m of kept.messages.filter((x) => x.role === 'assistant' && x.content)) {
    const w = withoutNext(m.content).split(/\s+/).filter(Boolean);
    if (w.length <= left) { left -= w.length; continue; }
    m.content = left ? `${w.slice(0, left).join(' ')}—` : m.tool_calls ? null : '';
    left = 0;
  }
  // Said by himself and never heard: it didn't happen.
  if (kept.wake && !heard && kept.messages.length === 2) { const all = history.all(), i = all.lastIndexOf(kept.messages[0]); if (i >= 0) all.splice(i, 2); }
  history.save();
  if (kept.line) { if (heard) store.setLine(kept.line, `${heard}—`); else store.cutLine(kept.line); }
  log('voice', { message: heard ? `cut off; heard up to "${heard.slice(-60)}"` : 'called off before any of it was heard' });
  if (!answering) thread.keepUp();
}

// work (optional): { more: [] } lines added while he's working, read between his steps.
// parts (live conversation): what was said, by whom, in order: [{ who, text }]. wake: instead of a line, what the engine
// tells him when it has been quiet; nobody said it, and it is never kept.
export function answer(ask) { return thread.main(() => answerNow(ask)); }
// pictures (a text channel): an empty list; the pictures he makes while answering are put in it, to go with the answer.
async function answerNow({ who, where, text = '', owner = false, signal, onSentence, work, parts, wake, pictures: sent }) {
  const started = Date.now();
  answering = true;
  keeper.stepAside();
  state.thinking = true;
  let said = '', firstMs = 0, searchMs = 0;
  const turn = [];
  state.saying = '';
  const live = Boolean(talk.live && (parts || wake));
  const spoken = sentences((s) => { if (!firstMs) firstMs = Date.now() - started; onSentence?.(s); });
  // The tag that tells the engine what to do next is taken out on the way: it is never heard, shown or remembered.
  const step = () => nextFilter((p) => { said += p; state.saying = said; spoken.push(p); });
  try {
    // Said around him since: first, in order. (Normally already read.)
    if (waiting.length) { history.add(waiting); waiting = []; }
    if (wake) turn.push({ role: 'user', content: wake, wake: true });
    else {
    const recent = history.all().slice(-2).filter((m) => m.role === 'user').map((m) => m.content).join('\n').slice(-400);
    const lines = (parts ?? [{ who, text }]).map((p) => ({ ...p, line: store.addLine({ ...(p.end && { at: p.end }), who: p.who, place: where, kind: 'to', text: p.text }) }));
    if (parts) text = parts.map((p) => p.text).join(' ');
    lastStamp = Date.now();
    const known = await memory.bearingOn(text, recent).catch((err) => { log('error', { where: 'recall', message: err.message }); return ''; });
    searchMs = Date.now() - started;
    const note = liveNote(live);
    lines.forEach((l, i) => turn.push({ role: 'user', line: l.line, content: i ? `${l.maybe ? MAYBE : ''}${l.who}: ${l.text}` : `${note}(Memory searched: ${known ? `this may bear on it.\n${known}` : 'nothing more than you already see.'})\n\n[${stamp()}, ${where}] ${l.maybe ? MAYBE : ''}${l.who}: ${l.text}` }));
    }
    for (;;) {
      signal?.throwIfAborted();
      if (history.size([...thread.prompt(), ...turn]) > config.thread.full) putAway(turn, 1);
      const out = step();
      const { content, toolCalls } = await llm.step([...thread.prompt(), ...turn], TOOLS, { slot: thread.currentSlot(), signal, onText: (p) => out.push(p) });
      out.end(); if (work) work.next = out.next() ?? work.next;
      if (!toolCalls.length) { spoken.flush(); turn.push({ role: 'assistant', content }); break; }
      spoken.flush();
      if (said && !/\s$/.test(said)) said += ' ';
      turn.push({ role: 'assistant', content: content || null, tool_calls: toolCalls });
      for (const call of toolCalls) turn.push({ role: 'tool', tool_call_id: call.id, ...(browser.isBrowser(call.function.name) && { view: true }), content: signal?.aborted ? 'Stopped before this was done.' : await useTool(call, { who, where, owner, signal, pictures: sent }) });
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
    // Of a look that came to nothing, nothing stays. Of one where he spoke, the engine's note doesn't: only that time
    // passed (the model won't read two messages of his own in a row).
    const looked = Boolean(wake) && !said.trim() && turn.length <= 2, keep = turn.map((m) => (m.wake ? { ...m, content: '(Some time passes.)' } : m));
    if (keep.length && !looked) history.add(keep);
    const line = said.trim() ? store.addLine({ who: config.name, place: where, kind: 'me', text: said.trim() }) : 0;
    if (work) work.kept = { messages: looked ? [] : keep, line, wake: Boolean(wake) };
    const stopped = signal?.aborted;
    if (turn.length && turn.at(-1).role === 'assistant') log('turn', { where, who, heard: wake ? '' : text, text: said.trim(), ...(wake && { byHimself: true }), ...(stopped && { stopped }), ms: Date.now() - started, recallMs: searchMs, firstSentenceMs: firstMs || undefined });
    answering = false;
    state.thinking = false; state.saying = '';
    keeper.stepAside();
    setImmediate(() => { settle(); if (cut || wake) thread.keepUp(); });
  }
}
// What he had said of the step that was cut off (the steps before it are already in the turn).
function lastPart(said, turn) {
  const before = turn.filter((m) => m.role === 'assistant' && m.content).map((m) => withoutNext(m.content)).join(' ');
  return said.slice(before.length).trim();
}
