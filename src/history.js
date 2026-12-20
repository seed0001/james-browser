import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

// The one conversation he's in (voice and text together), word for word as the model reads it, kept in
// data/history.json. Every message carries `line`, its place in his memory (store.js), so what has moved out of view
// is known exactly.

const FILE = path.join(DATA_DIR, 'history.json');
let messages = load();

function load() {
  try {
    const m = JSON.parse(readFileSync(FILE, 'utf8'));
    return Array.isArray(m) ? m : [];
  } catch { return []; }
}

export function save() {
  const tmp = `${FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(messages, null, 1));
  renameSync(tmp, FILE);
}

export const all = () => messages;
export const size = (list) => Math.ceil(JSON.stringify(list).length / 3.3);
export function add(list) { messages.push(...list); save(); }
// A line taken out of his memory is taken out of what he's reading too.
export function drop(line) { const n = messages.length; messages = messages.filter((m) => m.line !== line); if (messages.length !== n) save(); return messages.length !== n; }
export function clear() { messages = []; save(); }

// Where the last `keep` tokens start, always at something someone said (never in the middle of an answer).
export function tailStart(keep) {
  let from = messages.length, tokens = 0;
  while (from > 0 && tokens + size([messages[from - 1]]) <= keep) tokens += size([messages[--from]]);
  while (from < messages.length && messages[from].role !== 'user') from++;
  return from;
}

// Messages from before his memory had numbered lines get their numbers, matched by their words.
export function number(lines) {
  let after = 0;
  for (const m of messages) {
    if (m.role !== 'user' || m.line) continue;
    const l = lines.find((x) => x.id > after && x.kind === 'to' && m.content.endsWith(`${x.who}: ${x.text}`));
    if (l) { m.line = Math.max(after + 1, l.id - (m.content.split('\n').length - 1)); after = l.id; }
  }
  save();
}
