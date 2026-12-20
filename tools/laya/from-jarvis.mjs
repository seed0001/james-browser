// Real lines from Fast Jarvis's call log, for teaching Laya who a line is said to (teach/for_him_jarvis.jsonl).
// A line with his name in it was said to him: it's kept with the name taken out. So were the pieces of the same
// thought just before it. Lines without the name are the room's, except right after he spoke, where nobody can say
// from the log alone, so those are left out. Only read, never changed. Run: node tools/laya/from-jarvis.mjs [most rows]
process.env.ATLAS_DATA ||= (await import('node:fs')).mkdtempSync((await import('node:path')).join((await import('node:os')).tmpdir(), 'atlas-rows-'));
import { createReadStream, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const { lineState } = await import('../../src/laya.js');
const { clean } = await import('../../src/voice/hearing.js');
const MOST = Number(process.argv[2]) || 1600;
const NAME = /\b(?:jarvis|jervis|garvis|travis's bot)\b/i;
const strip = (t) => t.replace(/(?:^|[,\s]+)(?:hey|yo|okay|alright|all right|yeah|so|and)?[,\s]*\b(?:jarvis|jervis|garvis)\b[,\s]*(?=[.!?]|$)/gi, (m, o) => (o === 0 ? '' : '')).replace(/^\s*(?:hey|yo|hi|hello)?[,\s]*\b(?:jarvis|jervis|garvis)\b[,.!\s]*/i, '').replace(/,?\s*\b(?:jarvis|jervis|garvis)\b,?/gi, '').replace(/\s+/g, ' ').replace(/^[\s,.!?]+/, '').trim();
const log = [];
for (const f of ['log.old.jsonl', 'log.jsonl']) for await (const l of createInterface({ input: createReadStream(`C:/Bots/jarvis-fast/data/${f}`) })) {
  if (!l.startsWith('{"type":"heard"') && !l.startsWith('{"type":"turn"')) continue;
  let e; try { e = JSON.parse(l); } catch { continue; }
  if (!e.text || (e.type === 'turn' && !/^voice/.test(e.where ?? ''))) continue;
  log.push({ at: e.time, who: e.type === 'turn' ? 'AI' : e.who, kind: e.type === 'turn' ? 'me' : 'room', text: e.text.replace(/\s+/g, ' ') });
}
const ai = [], room = [];
log.forEach((l, i) => {
  if (l.kind === 'me') return;
  const before = log.slice(Math.max(0, i - 40), i).map((b) => (b.kind === 'me' ? b : { ...b, text: strip(b.text) || '...' }));
  if (NAME.test(l.text)) { const text = strip(l.text); if (text.split(' ').length >= 3 && clean(text)) ai.push({ i, state: lineState(before, { ...l, text }) }); return; }
  if (!clean(l.text)) return;
  const next = log[i + 1];
  if (next?.who === l.who && next.at - l.at < 12_000 && NAME.test(next.text)) { if (l.text.split(' ').length >= 4) ai.push({ i, state: lineState(before, l) }); return; }
  const spoke = log.slice(Math.max(0, i - 6), i).findLast((b) => b.kind === 'me');
  if (spoke && l.at - spoke.at < 90_000 && l.who === 'Travis') return;
  room.push({ i, state: lineState(before, l) });
});
// Spread evenly over the whole log.
const some = (list, n) => list.filter((_, k) => Math.floor((k * n) / list.length) !== Math.floor(((k - 1) * n) / list.length) || list.length <= n);
const rows = [...some(ai, MOST / 2).map((r) => ({ state: r.state, label: 'ai' })), ...some(room, MOST / 2).map((r) => ({ state: r.state, label: 'room' }))];
writeFileSync(new URL('teach/for_him_jarvis.jsonl', import.meta.url), `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
console.log(`${log.length} lines of calls: ${ai.length} said to him, ${room.length} to the room; kept ${rows.length}`);
for (const r of [...rows.slice(40, 43), ...rows.slice(-3)]) console.log(`\n[${r.label}] ${r.state}`);
process.exit(0);
