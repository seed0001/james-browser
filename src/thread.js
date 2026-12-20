import { config, persona } from './config.js';
import * as history from './history.js';
import * as llm from './llm.js';
import { log } from './log.js';
import * as store from './store.js';

// What he is reading: his persona, what he knows, and the conversation. The engine keeps what it has already read, so
// the rule here is that nothing already read ever changes; new lines only go on the end. What he knows at the top is
// refreshed only when the conversation is shortened, and that is read in on the other slot first, then switched to,
// so nobody waits for it.

let slot = Number(process.env.ATLAS_SLOT) || 0;        // the engine slot holding the conversation
let top = '';        // persona and what he knows, as last read
let from = 0;        // the first message of the conversation in view
let tools = [];
let inTop = new Set(); // which facts and episodes are at the top, so they aren't put in front of him again

export const otherSlot = () => 1 - slot;
export const currentSlot = () => slot;
export const atTop = () => inTop;
export const setTools = (t) => { tools = t; };
export const firstLine = () => history.all().slice(from).find((m) => m.line)?.line ?? Infinity;
const messages = (t = top, f = from) => [{ role: 'system', content: t }, ...history.all().slice(f)];
export const prompt = () => messages();

// One thing at a time per slot: `main` for the conversation, `side` for background work.
function lane() {
  let last = Promise.resolve();
  return (fn) => { const run = last.then(fn, fn); last = run.catch(() => {}); return run; };
}
export const main = lane();
export const side = lane();

const day = (t) => new Date(t).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

// His persona, then what he knows.
export function build(beforeLine = Infinity, included = new Set()) {
  const parts = [`Your name is ${config.name}.`, persona()];
  const know = ['# YOUR MEMORY', `Everything said to you and around you is saved by itself, and sorted into the facts, projects and story below. You never have to choose to save something. Searching it is done for you too: before you see a line, your whole memory has been searched for it, and whatever bears on it is put right in front of it. So answer straight from what you see. Looking the same thing up again finds nothing new and only keeps people waiting; recall is for when someone wants more than what is there. If something is in none of these, you don't know it, so say so.`];

  parts.push(`# YOUR BROWSER\nThe app you live in is a web browser, and ${config.ownerName} uses it too. You have your own tab in it: search in it, open the results, follow links, read on, use the sites. When something could have changed, or you don't know it, or someone wants it looked into, go and find out, and read the pages themselves rather than the search results alone. What you say out of it, you say the way you talk: never read out addresses or the numbers on things.`);

  const facts = store.facts();
  if (facts.length) {
    const order = { person: 0, preference: 1, project: 2, fact: 3, event: 4 };
    const lines = []; let used = 0;
    for (const f of [...facts].sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || b.updated - a.updated)) {
      const l = `- ${f.about}: ${f.fact}`;
      if (used + l.length > 7000) break;
      lines.push(l); used += l.length; included.add(`fact${f.id}`);
    }
    know.push(`## Facts${lines.length < facts.length ? ` (${lines.length} of ${facts.length}; recall finds the rest)` : ''}\n${lines.join('\n')}`);
  }
  const projects = store.projects();
  if (projects.length) {
    const active = projects.filter((p) => p.status === 'active').slice(0, 5).map((p) => store.projectText(store.project(p.name)));
    const rest = projects.filter((p) => p.status !== 'active').concat(projects.filter((p) => p.status === 'active').slice(5)).map((p) => `${p.name} (${p.status})`);
    know.push(`## Projects\n${active.join('\n\n')}${rest.length ? `\n\nOther projects: ${rest.join(', ')}` : ''}`);
  }
  // The story of what is no longer in view word for word.
  const story = store.episodes(400).filter((e) => e.first_line < beforeLine);
  const told = []; let used = 0;
  for (const e of story.reverse()) { const l = `- ${day(e.at)}: ${e.summary}`; if (used + l.length > 7000) break; told.unshift(l); used += l.length; included.add(`episode${e.id}`); }
  if (told.length) know.push(`## The story so far\n${told.join('\n')}`);
  parts.push(know.join('\n\n'));
  return parts.join('\n\n');
}

// Shortens the conversation in view to about `keep` tokens, with fresh persona and memory at the top: read in on the
// other slot while he carries on, then switched to. Also how he reads himself in at the start (first = true).
let refreshing = null;
export function refresh(why, { first = false } = {}) {
  refreshing ??= side(async () => {
    const t0 = Date.now();
    const nextFrom = history.tailStart(config.thread.keep);
    const nextIn = new Set();
    const nextTop = build(history.all().slice(nextFrom).find((m) => m.line)?.line ?? Infinity, nextIn);
    const target = first ? slot : otherSlot();
    const r = await llm.read(messages(nextTop, nextFrom), tools, { slot: target });
    await main(async () => { slot = target; top = nextTop; from = nextFrom; inTop = nextIn; });
    log('warm', { message: `${why}: read ${r.read} tokens in ${(r.ms / 1000).toFixed(1)}s`, ms: Date.now() - t0 });
  }).finally(() => { refreshing = null; });
  return refreshing;
}

export const tokens = () => history.size(messages());
export const tooLong = () => tokens() > config.thread.most;

// Reads whatever is new (what's being said around him) as it's said, so there's nothing left to catch up on when
// someone talks to him. Lines that come in while it's reading are read together next.
let reading = false, again = false;
export function keepUp() {
  if (reading) { again = true; return; }
  reading = true;
  main(() => llm.read(messages(), tools, { slot })).catch((err) => log('error', { where: 'reading along', message: err.message }))
    .finally(() => { reading = false; if (again) { again = false; keepUp(); } });
}

// The conversation cleared: nothing in view but his persona and memory.
export async function clear() { await main(async () => { history.clear(); from = 0; }); await refresh('conversation cleared'); }
