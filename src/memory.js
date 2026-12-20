import * as meaning from './meaning.js';
import * as store from './store.js';
import * as thread from './thread.js';

// What he knows, put in front of him when a line touches on it, and the tools to look further back. The saving itself happens without him (keeper.js).

// Already in front of him in this conversation: not put there twice.
let shown = new Set(), shownFor = 0;

// For one line: what he knows that bears on it and isn't already in view. Projects named in it come whole.
export async function bearingOn(text, recent = '') {
  if (shownFor !== thread.firstLine()) { shownFor = thread.firstLine(); shown = new Set(); }
  const lower = ` ${text.toLowerCase()} `;
  const named = store.projects().filter((p) => p.name.length > 2 && lower.includes(p.name.toLowerCase()) && !shown.has(`project${p.id}:${p.updated}`)).slice(0, 2);
  // A short line ("what about that one?") only means something with what came before it.
  const ask = text.split(/\s+/).length < 7 ? `${recent}\n${text}`.trim() : text;
  const hits = await meaning.find(ask, { limit: 4, min: 0.6, before: shownFor, skip: new Set([...shown, ...thread.atTop()]), ms: 400 });
  for (const h of hits) shown.add(`${h.kind}${h.ref}`);
  for (const p of named) shown.add(`project${p.id}:${p.updated}`);
  return [...named.map((p) => `The whole record, as it stands right now:\n${store.projectText(store.project(p.name), { full: true })}`), ...(hits.length ? [meaning.show(hits)] : [])].join('\n');
}

const s = (description) => ({ type: 'string', description });
export const MEMORY_TOOLS = [
  { type: 'function', function: { name: 'recall', description: 'Look further back in your memory: every line ever said, the facts and the story, by meaning. Your memory was already searched for the line you are answering and what it found is in front of you, so this is only for when the answer is not in anything you can see.', parameters: { type: 'object', properties: { about: s('What to look for, in plain words') }, required: ['about'] } } },
  { type: 'function', function: { name: 'remember', description: 'Only for when someone says the word "remember" and tells you what to keep. Everything else that is said is saved without you.', parameters: { type: 'object', properties: { about: s('Who or what it is about'), fact: s('The fact, as one full sentence') }, required: ['about', 'fact'] } } },
  { type: 'function', function: { name: 'forget', description: 'Take a fact out of memory when someone says it is wrong or wants it gone.', parameters: { type: 'object', properties: { fact: s('The fact to take out, in its own words') }, required: ['fact'] } } },
  { type: 'function', function: { name: 'project', description: 'Open the record of a project you cannot see in front of you (no name lists them all). Records are written and kept current by themselves from what is said, so there is nothing to save or update.', parameters: { type: 'object', properties: { name: s('The project') } } } },
];

const DO = {
  async recall({ about }) {
    const hits = await meaning.find(about, { limit: 10, min: 0.45, ms: 5000 });
    return hits.length ? meaning.show(hits) : 'Nothing in memory about that.';
  },
  async remember({ about, fact }, { who, where }) {
    const f = store.addFact({ about, fact, source: `${who} in ${where}` });
    meaning.catchUp().catch(() => {});
    return `Saved: ${f.about}: ${f.fact}`;
  },
  async forget({ fact }) {
    const [hit] = await meaning.find(fact, { limit: 1, min: 0.6, kinds: ['fact'], ms: 5000 });
    if (!hit) return 'No fact like that is in memory.';
    store.retireFact(hit.ref);
    return `Taken out: ${hit.text}`;
  },
  async project({ name }) {
    if (!name) return store.projects().map((p) => `${p.name} (${p.status}): ${p.state || p.goal}`).join('\n') || 'There are no projects in memory yet.';
    const p = store.project(name);
    return p ? store.projectText(p, { full: true }) : `There is no project called ${name}. The projects: ${store.projects().map((x) => x.name).join(', ') || 'none yet'}.`;
  },
};
export const isMemory = (name) => name in DO;
export const use = (name, args, ctx) => DO[name](args, ctx);
