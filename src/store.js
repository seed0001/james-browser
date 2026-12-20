import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from './config.js';

// Everything he knows, on disk in data/mind.db:
//   lines     every line said to him, around him or by him, saved the moment it exists
//   facts     lasting facts about people, preferences, events (a corrected fact is retired, never deleted)
//   projects  one living record per project: goal, where it stands, what's next, decisions, open and finished work
//   episodes  the story so far, one summary per stretch of talk
//   vectors   the meaning of each fact, episode and stretch of talk, for finding them again

const db = new DatabaseSync(process.env.MIND_DB || path.join(DATA_DIR, 'mind.db'));
db.exec(`
PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS lines (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, who TEXT NOT NULL, place TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS facts (id INTEGER PRIMARY KEY, about TEXT NOT NULL, fact TEXT NOT NULL, kind TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, updated INTEGER NOT NULL, replaced_by INTEGER, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS projects (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, goal TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '', next TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS project_items (id INTEGER PRIMARY KEY, project INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS episodes (id INTEGER PRIMARY KEY, first_line INTEGER NOT NULL, last_line INTEGER NOT NULL, at INTEGER NOT NULL, summary TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS vectors (kind TEXT NOT NULL, ref INTEGER NOT NULL, vec BLOB NOT NULL, PRIMARY KEY (kind, ref));
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
`);

const q = (sql) => db.prepare(sql);
const S = {
  addLine: q('INSERT INTO lines (at, who, place, kind, text) VALUES (?, ?, ?, ?, ?)'),
  lines: q('SELECT * FROM lines WHERE id > ? ORDER BY id LIMIT ?'),
  between: q('SELECT * FROM lines WHERE id BETWEEN ? AND ? ORDER BY id'),
  countAfter: q('SELECT COUNT(*) n, MIN(at) oldest, MAX(at) newest FROM lines WHERE id > ?'),
  addFact: q('INSERT INTO facts (about, fact, kind, source, created, updated) VALUES (?, ?, ?, ?, ?, ?)'),
  fact: q('SELECT * FROM facts WHERE id = ?'),
  facts: q('SELECT * FROM facts WHERE active = 1 ORDER BY updated DESC'),
  touchFact: q('UPDATE facts SET updated = ? WHERE id = ?'),
  retire: q('UPDATE facts SET active = 0, replaced_by = ?, updated = ? WHERE id = ?'),
  project: q('SELECT * FROM projects WHERE name = ?'),
  projects: q('SELECT * FROM projects ORDER BY updated DESC'),
  addProject: q('INSERT INTO projects (name, created, updated) VALUES (?, ?, ?)'),
  setProject: q('UPDATE projects SET goal = ?, state = ?, next = ?, status = ?, updated = ? WHERE id = ?'),
  items: q('SELECT * FROM project_items WHERE project = ? ORDER BY id'),
  addItem: q('INSERT INTO project_items (project, kind, text, at) VALUES (?, ?, ?, ?)'),
  itemKind: q('UPDATE project_items SET kind = ?, at = ? WHERE id = ?'),
  addEpisode: q('INSERT INTO episodes (first_line, last_line, at, summary) VALUES (?, ?, ?, ?)'),
  episode: q('SELECT * FROM episodes WHERE id = ?'),
  episodes: q('SELECT * FROM episodes ORDER BY id DESC LIMIT ?'),
  vec: q('INSERT OR REPLACE INTO vectors (kind, ref, vec) VALUES (?, ?, ?)'),
  vecs: q('SELECT * FROM vectors'),
  get: q('SELECT v FROM meta WHERE k = ?'),
  set: q('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)'),
};

export function transaction(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (err) { db.exec('ROLLBACK'); throw err; }
}

export const meta = (k, d = null) => S.get.get(k)?.v ?? d;
export const setMeta = (k, v) => S.set.run(k, String(v));

// ---- Lines ---- kind: 'to' (said to him), 'room' (said around him), 'me' (what he said)
export const addLine = ({ at = Date.now(), who, place, kind, text }) => Number(S.addLine.run(at, who, place, kind, text).lastInsertRowid);
export const setLine = (id, text) => db.prepare('UPDATE lines SET text = ? WHERE id = ?').run(text, Number(id)).changes > 0;
export const cutLine = (id) => db.prepare("DELETE FROM lines WHERE id = ? AND kind = 'me'").run(Number(id)).changes > 0; // something he never got to say
export const linesAfter = (id, limit = 1000) => S.lines.all(id, limit);
export const linesBetween = (a, b) => S.between.all(a, b);
export const waiting = (id) => S.countAfter.get(id);
// Lines with all of these words, newest first; before: only older than that line.
export const searchLines = (text, before = 1e15, limit = 100) => { const w = String(text ?? '').split(/\s+/).filter(Boolean); return db.prepare(`SELECT * FROM lines WHERE id < ?${w.map(() => " AND (text LIKE ? ESCAPE '!' OR who LIKE ? ESCAPE '!')").join('')} ORDER BY id DESC LIMIT ?`).all(before, ...w.flatMap((x) => { const l = `%${x.replace(/[!%_]/g, '!$&')}%`; return [l, l]; }), limit); };
export const removeLine = (id) => Number(id) < lastLine() && db.prepare('DELETE FROM lines WHERE id = ?').run(Number(id)).changes > 0;
export const lastLine = () => db.prepare('SELECT COALESCE(MAX(id), 0) id FROM lines').get().id; // (the newest line can't be removed: see removeLine)

// ---- Facts ----
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const facts = () => S.facts.all();
export const factById = (id) => S.fact.get(Number(id));
export function addFact({ about, fact, kind = 'fact', source = '', at = Date.now() }) {
  about = String(about ?? '').trim(); fact = String(fact ?? '').replace(/\s+/g, ' ').trim();
  if (!about || !fact) throw new Error('a fact needs "about" and "fact"');
  const same = facts().find((f) => norm(f.fact) === norm(fact));
  if (same) { S.touchFact.run(at, same.id); return { ...same, known: true }; }
  return factById(S.addFact.run(about, fact, kind, source, at, at).lastInsertRowid);
}
export const removedFacts = () => db.prepare('SELECT * FROM facts WHERE active = 0 AND replaced_by IS NULL ORDER BY updated DESC').all();
export const deleteFact = (id) => db.prepare('DELETE FROM facts WHERE id = ? AND active = 0').run(Number(id)).changes > 0;
export const bringBackFact = (id) => db.prepare('UPDATE facts SET active = 1, updated = ? WHERE id = ?').run(Date.now(), Number(id)).changes > 0;
export function editFact(id, { about, fact }) {
  if (!String(about ?? '').trim() || !String(fact ?? '').trim()) throw new Error('a fact needs who it is about and what it says');
  return db.prepare('UPDATE facts SET about = ?, fact = ?, updated = ? WHERE id = ?').run(about.trim(), fact.replace(/\s+/g, ' ').trim(), Date.now(), Number(id)).changes > 0;
}
export const retireFact = (id, by = null) => S.retire.run(by, Date.now(), Number(id)).changes > 0;

// ---- Projects ----
export const projects = () => S.projects.all();
// "Project Lighthouse", "the Lighthouse project" and "Lighthouse" are one project.
const projectName = (n) => { const t = String(n ?? '').trim(); return t.replace(/^(?:the\s+)?project\s+|\s+project$/gi, '').replace(/^the\s+/i, '').trim() || t; };
export function project(name) {
  const p = S.project.get(projectName(name));
  if (!p) return null;
  const items = S.items.all(p.id);
  const of = (kind) => items.filter((i) => i.kind === kind);
  return { ...p, decisions: of('decision'), todo: of('todo'), done: of('done'), notes: of('note') };
}
export function updateProject({ name, goal, state, next, status, decisions = [], todo = [], done = [], notes = [] }) {
  name = projectName(name);
  if (!name) throw new Error('a project needs a name');
  const now = Date.now();
  if (!S.project.get(name)) S.addProject.run(name, now, now);
  const p = project(name);
  S.setProject.run(goal?.trim() || p.goal, state?.trim() || p.state, next?.trim() || p.next, status || p.status, now, p.id);
  const has = (list, text) => list.some((i) => norm(i.text) === norm(text));
  const add = (kind, list, given) => { for (const t of given ?? []) if (String(t).trim() && !has(list, t)) { S.addItem.run(p.id, kind, String(t).trim(), now); list.push({ text: t }); } };
  // Finished work moves out of the open list: matched by its id ("#12"), or its own words.
  for (const d of done ?? []) {
    const id = Number(String(d).match(/^#(\d+)/)?.[1]);
    const open = p.todo.find((t) => t.id === id || norm(t.text) === norm(d));
    if (open) { S.itemKind.run('done', now, open.id); p.todo.splice(p.todo.indexOf(open), 1); }
    else if (!id) add('done', p.done, [d]);
  }
  add('decision', p.decisions, decisions); add('todo', p.todo, todo); add('note', p.notes, notes);
  return project(name);
}
// Changed by hand, whole: what is given is what it becomes (unlike updateProject, which adds to it).
export function editProject(id, { name, goal = '', state = '', next = '', status = 'active' }) {
  if (!String(name ?? '').trim()) throw new Error('a project needs a name');
  const other = S.project.get(name.trim());
  if (other && other.id !== Number(id)) throw new Error(`there is already a project called ${name.trim()}`);
  return db.prepare('UPDATE projects SET name = ?, goal = ?, state = ?, next = ?, status = ?, updated = ? WHERE id = ?').run(name.trim(), goal.trim(), state.trim(), next.trim(), status, Date.now(), Number(id)).changes > 0;
}
export function editItem(id, { text, kind }) {
  if (kind && !['decision', 'todo', 'done', 'note'].includes(kind)) throw new Error('no such kind');
  return db.prepare('UPDATE project_items SET text = COALESCE(?, text), kind = COALESCE(?, kind) WHERE id = ?').run(text?.trim() || null, kind ?? null, Number(id)).changes > 0;
}
export const addItem = (project, kind, text) => S.addItem.run(Number(project), kind, String(text).trim(), Date.now());
export const removeItem = (id) => db.prepare('DELETE FROM project_items WHERE id = ?').run(Number(id)).changes > 0;
export const removeProject = (id) => transaction(() => { db.prepare('DELETE FROM project_items WHERE project = ?').run(Number(id)); return db.prepare('DELETE FROM projects WHERE id = ?').run(Number(id)).changes > 0; });
export function projectText(p, { full = false } = {}) {
  const day = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const part = (title, list, ids) => (list.length ? `\n${title}:\n${list.map((i) => `- ${ids ? `#${i.id} ` : `${day(i.at)}: `}${i.text}`).join('\n')}` : '');
  const tail = (list, n) => (full ? list : list.slice(-n));
  return `PROJECT ${p.name} (${p.status}, updated ${day(p.updated)})${p.goal ? `\nGoal: ${p.goal}` : ''}${p.state ? `\nWhere it stands: ${p.state}` : ''}${p.next ? `\nNext: ${p.next}` : ''}`
    + part('Decisions', tail(p.decisions, 12)) + part('Open', tail(p.todo, 20), true) + part('Done', tail(p.done, 8)) + part('Notes', tail(p.notes, 8));
}

// ---- Episodes ----
export const addEpisode = ({ first, last, at, summary }) => Number(S.addEpisode.run(first, last, at, summary).lastInsertRowid);
export const episodes = (n = 10) => S.episodes.all(n).reverse();
export const editEpisode = (id, summary) => { if (!String(summary ?? '').trim()) throw new Error('it needs some words'); return db.prepare('UPDATE episodes SET summary = ? WHERE id = ?').run(summary.trim(), Number(id)).changes > 0; };
export const removeEpisode = (id) => db.prepare('DELETE FROM episodes WHERE id = ?').run(Number(id)).changes > 0;
export const episodeById = (id) => S.episode.get(Number(id));

// ---- Vectors ----
export const addVector = (kind, ref, vec) => S.vec.run(kind, Number(ref), new Uint8Array(vec.buffer, vec.byteOffset, vec.byteLength));
export const dropVector = (kind, ref) => db.prepare('DELETE FROM vectors WHERE kind = ? AND ref = ?').run(kind, Number(ref));
export const clearVectors = () => db.exec('DELETE FROM vectors');
export const vectors = () => S.vecs.all().map((v) => ({ kind: v.kind, ref: v.ref, vec: new Float32Array(new Uint8Array(v.vec).buffer) }));

// ---- First start: what he already had ----
// His saved facts, and every line of the conversation he's carrying (from the log, which has the real times).
export function bringIn(ownName) {
  if (meta('brought_in')) return 0;
  let n = 0;
  transaction(() => {
    const old = path.join(DATA_DIR, 'memory.json');
    if (existsSync(old)) for (const f of JSON.parse(readFileSync(old, 'utf8')).facts ?? []) addFact({ ...f, at: f.createdAt });
    const hist = path.join(DATA_DIR, 'history.json'), log = path.join(DATA_DIR, 'log.jsonl');
    const carried = existsSync(hist) ? JSON.parse(readFileSync(hist, 'utf8')) : [];
    const firstSaid = carried.find((m) => m.role === 'assistant' && m.content)?.content.trim();
    if (firstSaid && existsSync(log)) {
      const all = readFileSync(log, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
      const start = all.findIndex((e) => e.type === 'turn' && e.text === firstSaid);
      // The line that first answer was for was heard just before it.
      const from = start < 0 ? all.length : all.findLastIndex((e, i) => i < start && e.type === 'heard' && e.text === all[start].heard);
      const name = new RegExp(`\\b${ownName}\\b`, 'i');
      for (const e of all.slice(from < 0 ? start : from)) {
        if (e.type === 'heard') { addLine({ at: e.time, who: e.who, place: 'voice call', kind: name.test(e.text) ? 'to' : 'room', text: e.text }); n++; }
        if (e.type === 'turn') {
          if (!/^voice/.test(e.where)) { addLine({ at: e.time - (e.ms ?? 0), who: e.who, place: e.where, kind: 'to', text: e.heard }); n++; }
          if (e.text) { addLine({ at: e.time, who: ownName, place: e.where, kind: 'me', text: e.text }); n++; }
        }
      }
    }
    setMeta('brought_in', Date.now());
  });
  return n;
}
