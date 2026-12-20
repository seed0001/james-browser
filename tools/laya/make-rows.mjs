// Turns the real call log into rows Laya learns "for_him" from: teach/for_him.jsonl, and the ones held back to check
// it, teach/for_him_check.jsonl. Which lines were said to him was marked by hand, by their number in the log
// (heard lines and answers, counted from 0, as the log stood on 2026-12-19). Run: node tools/laya/make-rows.mjs
process.env.MIND_DB = ':memory:';
import { readFileSync, writeFileSync } from 'node:fs';
const { lineState } = await import('../../src/laya.js');
const { clean } = await import('../../src/voice/hearing.js');
const here = new URL('.', import.meta.url);

const TO_HIM = new Set([8, 10, 17, 64, 93, 100, 147, 149, 268, 269, 276, 586, 587, 588, 592, 711, 712, 713, 714, 715, 752, 761, 768, 769, 770, 771, 772, 773, 774, 775, 776, 779, 782, 783, 784, 785, 786, 1074, 1077, 1078, 1081, 1082, 1083, 1085]);
const UNCLEAR = new Set([18, 19, 583, 584, 590, 591, 702, 704, 706, 719, 724, 726, 727, 730, 732, 760, 764, 765, 789, 797, 1084]);
const CHECK = (i) => i >= 1059 || (i >= 690 && i < 757) || (i >= 250 && i < 300);
const NAME = /\b(atlas|james)\b/i;

const log = readFileSync(new URL('../../data/log.jsonl', here), 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } })
  .filter((e) => e.type === 'heard' || (e.type === 'turn' && e.text)).slice(0, 1088)
  .map((e) => ({ at: e.time, who: e.type === 'turn' ? 'AI' : e.who, kind: e.type === 'turn' ? 'me' : 'room', text: e.text }));
const rows = [], check = [];
let skip = 0;
log.forEach((l, i) => {
  if (l.kind === 'me' || UNCLEAR.has(i) || NAME.test(l.text) || !clean(l.text)) return;
  const ai = TO_HIM.has(i);
  const soon = log.slice(Math.max(0, i - 6), i).some((b) => b.kind === 'me');
  if (!ai && !CHECK(i) && !soon && skip++ % 4) return; // far from anything he said: every fourth is plenty
  (CHECK(i) ? check : rows).push({ state: lineState(log.slice(Math.max(0, i - 40), i), l), label: ai ? 'ai' : 'room' });
});

// Written ones, for what one night didn't cover. [who, others in the last minutes, what was said before, seconds since the AI, line, label]
const W = JSON.parse(readFileSync(new URL('teach/for_him_written.json', here), 'utf8'));
for (const [who, others, before, ago, text, label] of W) {
  const at = 1e12;
  const b = [...others.map((o) => ({ who: o, kind: 'room', at: at - 200_000, text: 'Yeah.' })), ...before.map(([w, t]) => ({ who: w, kind: w === 'AI' ? 'me' : 'room', at: w === 'AI' ? at - ago * 1000 : at - 1000, text: t }))];
  rows.push({ state: lineState(b, { who, text, at }), label });
}
const write = (f, r) => writeFileSync(new URL(`teach/${f}`, here), `${r.map((x) => JSON.stringify(x)).join('\n')}\n`);
write('for_him.jsonl', rows); write('for_him_check.jsonl', check);
const n = (r, l) => r.filter((x) => x.label === l).length;
console.log(`to learn from: ${n(rows, 'ai')} to him, ${n(rows, 'room')} not | held back: ${n(check, 'ai')} to him, ${n(check, 'room')} not`);
process.exit(0);
