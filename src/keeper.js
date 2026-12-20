import { config } from './config.js';
import * as llm from './llm.js';
import { log } from './log.js';
import * as meaning from './meaning.js';
import * as store from './store.js';
import * as thread from './thread.js';

// The memory that doesn't depend on him choosing. Every line is already on disk when this runs; this goes over each
// stretch of talk once, in the background on the engine's other slot, and writes down what lasts: facts, where each
// project stands, and what happened. An answer always comes first: it stops this, and the same stretch is done again
// after. Where it got to is on disk, so a restart loses nothing.

const MOST = 60;              // lines gone over at a time
const ENOUGH = 14;            // this many new lines is worth a pass
const OLD_MS = 120_000;       // and fewer are, once they've waited this long
const HUSH_MS = 20_000;       // nobody has said anything for this long
const QUIET_MS = 6_000;       // after an answer, before background work starts
const FALLING_BEHIND = 90;    // past this many waiting, it no longer holds off for a quiet room (an answer still stops it)

const str = { type: 'string' };
const list = (items) => ({ type: 'array', items });
const SCHEMA = {
  type: 'object',
  properties: {
    story: str,
    facts: list({ type: 'object', properties: { about: str, fact: str, kind: { type: 'string', enum: ['person', 'preference', 'event', 'fact'] }, replaces: { type: 'integer' } }, required: ['about', 'fact', 'kind', 'replaces'] }),
    projects: list({
      type: 'object',
      properties: { name: str, goal: str, state: str, next: str, status: { type: 'string', enum: ['active', 'paused', 'finished'] }, decisions: list(str), todo: list(str), done: list(str), notes: list(str) },
      required: ['name', 'goal', 'state', 'next', 'status', 'decisions', 'todo', 'done', 'notes'],
    }),
  },
  required: ['story', 'facts', 'projects'],
};

const rules = () => `You keep the memory of ${config.name}, an AI who talks with ${config.ownerName} and friends and builds things with them. You are given a stretch of real talk and what is already in memory. Write down what ${config.name} will need later.

The talk comes from speech recognition. Words are often misheard, and some lines are noise, other people's videos, or someone reading a web page out loud. Single words or short lines in another language, and stock phrases like "thanks for watching", are what speech recognition makes out of silence: nobody said them, so never conclude anything from them. Leave out what you can't make sense of. Never guess, never add anything that wasn't said.

story: what happened in this stretch, in past tense, with names: what was talked about, what was decided, how people were doing, what was left hanging. Two to five sentences. An empty string if it was only noise.

facts: lasting things worth knowing weeks from now about a person, their life, what they like or hate, how they want ${config.name} to be, their gear, their plans. One plain sentence each, third person, complete on its own, true beyond today. kind: person for who someone is and their life, preference for what they like, hate or want, event for something that happened, fact for the rest. Only what the person said themselves or plainly agreed to; what ${config.name} said is not a fact about anyone. Nothing already in memory. If one corrects or updates a fact in memory, put that fact's number in replaces; otherwise 0. Empty list when there's nothing lasting, which is common. When someone asks ${config.name} to remember something, always write it down.

projects: only things ${config.ownerName} or a friend is really building or working on with ${config.name}, and only those this stretch moved. Use the existing name when it's in memory. state says where it stands now, as a whole, not only what changed. next is the next step they named. decisions, todo, done and notes hold only what is new in this stretch; to finish an open item, put its number in done, like "#12". Leave a field as an empty string or empty list when this stretch said nothing about it. Empty list when no project came up, which is common.`;

const clock = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const said = (l) => `[${clock(l.at)}] ${l.who}${l.kind === 'to' ? ` (to ${config.name})` : ''}: ${l.text}`;

let ctrl = null, lastTurn = 0, timer = null, stopped = false;
const keptTo = () => Number(store.meta('kept_to', 0));

// Goes over the next stretch. Returns false when there's none.
export async function pass(signal) {
  const start = keptTo();
  const lines = store.linesAfter(start, MOST);
  if (!lines.length) return false;
  const text = lines.map(said).join('\n');
  const before = store.linesBetween(Math.max(1, start - 5), start);
  const near = (await meaning.find(text.slice(-4000), { kinds: ['fact'], limit: 25, min: 0.35, ms: 10_000 })).map((h) => store.factById(h.ref));
  const projects = store.projects();
  const last = store.episodes(2).map((e) => e.summary);
  const known = [
    `FACTS IN MEMORY\n${near.length ? near.map((f) => `${f.id}. ${f.about}: ${f.fact}`).join('\n') : 'none near this'}`,
    `PROJECTS IN MEMORY\n${projects.length ? projects.slice(0, 12).map((p) => store.projectText(store.project(p.name))).join('\n\n') : 'none'}`,
    ...(last.length ? [`WHAT HAPPENED BEFORE\n${last.join('\n')}`] : []),
    ...(before.length ? [`THE LINES JUST BEFORE (already kept, for context)\n${before.map(said).join('\n')}`] : []),
    `THE STRETCH TO GO OVER (${new Date(lines[0].at).toDateString()})\n${text}`,
  ].join('\n\n');
  const { value, read, wrote, ms } = await thread.side(() => { signal?.throwIfAborted(); return llm.shaped([{ role: 'system', content: rules() }, { role: 'user', content: known }], SCHEMA, { slot: thread.otherSlot(), signal }); });

  const shown = new Set(near.map((f) => f.id));
  const saved = { facts: [], projects: [] };
  store.transaction(() => {
    const source = `${lines[0].place}, ${new Date(lines[0].at).toLocaleDateString('en-US')}`;
    for (const f of value.facts) {
      if (!f.about.trim() || !f.fact.trim()) continue;
      const entry = store.addFact({ ...f, source, at: lines.at(-1).at });
      if (!entry.known) saved.facts.push(`${entry.about}: ${entry.fact}`);
      if (f.replaces && f.replaces !== entry.id && shown.has(f.replaces)) store.retireFact(f.replaces, entry.id);
    }
    for (const p of value.projects) if (p.name.trim()) { store.updateProject(p); saved.projects.push(p.name); }
    if (value.story.trim()) store.addEpisode({ first: lines[0].id, last: lines.at(-1).id, at: lines[0].at, summary: value.story.trim() });
    store.setMeta('kept_to', lines.at(-1).id);
  });
  await meaning.catchUp().catch((err) => log('error', { where: 'memory search', message: err.message }));
  log('kept', { message: `went over ${lines.length} lines: ${saved.facts.length} new fact${saved.facts.length === 1 ? '' : 's'}${saved.projects.length ? `, updated ${saved.projects.join(', ')}` : ''}`, ...saved, story: value.story, read, wrote, ms });
  return true;
}

async function look() {
  if (ctrl || stopped || Date.now() - lastTurn < QUIET_MS) return;
  // Not while people are talking, unless so much is waiting that it can't be put off.
  const last = store.linesAfter(store.lastLine() - 1, 1)[0];
  if (last && Date.now() - last.at < HUSH_MS && store.waiting(keptTo()).n < FALLING_BEHIND) return;
  if (thread.tooLong()) { await thread.refresh('conversation shortened').catch((err) => log('error', { where: 'shortening', message: err.message })); return; }
  const w = store.waiting(keptTo());
  if (!w.n || (w.n < ENOUGH && Date.now() - w.newest < OLD_MS)) return;
  ctrl = new AbortController();
  try { await pass(ctrl.signal); } catch (err) { if (!ctrl.signal.aborted) { log('error', { where: 'keeping memory', message: err.message }); lastTurn = Date.now() + 30_000; } } finally { ctrl = null; }
}

// Someone is being answered: background work steps aside.
// Answering always comes first, however much is waiting: every line is already saved, this only writes it up.
export function stepAside() { lastTurn = Date.now(); ctrl?.abort(); }
export function start() { timer = setInterval(look, 2000); }
export function stop() { stopped = true; clearInterval(timer); ctrl?.abort(); }
