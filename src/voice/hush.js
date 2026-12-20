import { config } from '../config.js';

// Is this line telling him to be quiet? While he's talking any real words stop him (call.js); this is for the rest: to
// call off what he's doing without a sound, and to know that the line itself wants no answer.
// Plain words, no model: it has to be quick, and the same every time. The stop
// words must be the whole of what's said in one breath ("that's enough", "James, shut the fuck up for a second"), so
// "that's enough dog food" or "I told him to stop there" is not one. Who said it is checked by the caller.

// Said on its own in any part of the line.
const PLAIN = new Set(['be quiet', 'quiet down', 'keep quiet', 'stay quiet', 'shut up', 'shut it', 'shut your mouth', 'zip it', 'hush', 'shush', 'stop talking', 'quit talking', 'stop speaking', 'stop rambling', 'quit rambling', 'that is enough', 'enough already', 'enough of that', 'enough of this', 'i have heard enough', 'stop stop', 'stop stop stop']);
// Everyday words: only when they open the line, or his name is in it.
const SHORT = new Set(['stop', 'enough', 'quiet', 'silence', 'stop it', 'stop that', 'cut it out', 'knock it off']);
// Says nothing about what is meant: taken out first.
const AROUND = /\b(?:the (?:fuck|hell)|fucking|fuck|fuckin|god ?damn(?:ed|it)?|damn(?:it)?|bloody|jesus(?: christ)?|christ|please|okay|ok|all right|alright|right|now|just|hey|yo|oh|well|no|yeah|yes|dude|man|bro|buddy|seriously|already|for (?:a|one) (?:second|sec|minute|moment|bit)|i said|i need you to|you need to|you can|can you|could you|would you|will you|i want you to|go ahead and)\b/g;

const named = () => new RegExp(`\\b${config.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
const bare = (t) => t.replace(named(), ' ').replace(AROUND, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();

// 'only': that is all the line says. 'part': it says so, and something else as well. '': it doesn't.
export function hush(text) {
  const t = String(text ?? '').toLowerCase().replace(/[’`]/g, "'").replace(/\bthat'?s\b/g, 'that is').replace(/\bi'?ve\b/g, 'i have');
  const his = named().test(t);
  const bits = t.split(/[.,!?;:…\n]+|\s[-–—]+\s/).map((b) => ({ words: bare(b), any: /[a-z]/.test(b) })).filter((b) => b.any && b.words);
  // With the marks left out too: "James stop. Talking." is one thing said.
  const all = bare(t.replace(/[.,!?;:…]+/g, ' '));
  if (PLAIN.has(all) || SHORT.has(all)) return 'only';
  const is = bits.map((b, i) => PLAIN.has(b.words) || (SHORT.has(b.words) && (i === 0 || his)));
  if (!is.some(Boolean)) return '';
  return is.every(Boolean) ? 'only' : 'part';
}
