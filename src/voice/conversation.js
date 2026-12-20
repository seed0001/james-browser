// The Adaptive Conversational Engine: when to wait, when to answer, and when to go
// on by itself in a live conversation. The same file is in James and in Jarvis Phone, each with its own copy; nothing
// in it knows about Discord, Android or a model. It only keeps time, remembers how each person talks, and calls the hooks:
//
//   respond({ parts })   someone seems to have finished: what they said. The model answers, or says nothing
//   wake(note, info)     it has been quiet for as long as was asked for: the model may speak, or say nothing
//   cancel()             words came before the answer was heard: drop it
//   hold(on)             there is a sound while an answer is being worked out: don't start talking over it (off: carry on)
//   dropped(parts)       said, but never going to be answered (told to be quiet, the call ended): to be kept all the same
//   live(on)             live conversation was switched on or off
//   changed(state)       listening, waiting, evaluating or speaking
//   log(what, more)
//
// The host tells it: sound(), nothing(), heard(), then aloud(), finished() or cut() about the agent's own voice.
// No model is ever asked while it waits. A timer ending is a chance to speak, never an order to.

export const DEFAULTS = {
  live: false,            // off: the agent works as it did before this engine
  silenceMs: 1200,        // quiet after a finished thought before it is answered, until a person's own pace is known
  minMs: 700, maxMs: 8000, // the shortest and longest that can become
  adaptive: true,         // use what has been learned about the person's pauses
  learning: true,         // go on learning it
  proactive: true,        // may speak by itself when it has gone quiet
  speakUpMs: 20000,       // how long quiet has to last for that, when the model doesn't say
  speakUpMinMs: 5000, speakUpMaxMs: 600000,
  deadSpotMs: 60000,      // with several people in the room: never before it has been this quiet
  followUpMs: 15000,      // there, what someone says this soon after the agent spoke to them may be for it without its name
  aloneMost: 3,           // times it is asked to speak up in a row with nobody answering; then it waits for a person
};
export const LIMITS = { silenceMs: [300, 10000], minMs: [200, 5000], maxMs: [1000, 60000], speakUpMs: [3000, 600000], speakUpMinMs: [2000, 120000], speakUpMaxMs: [10000, 3600000], deadSpotMs: [5000, 3600000], followUpMs: [0, 120000], aloneMost: [1, 10] };
const CALLED = { silenceMs: 'the quiet before answering', minMs: 'the shortest wait', maxMs: 'the longest wait', speakUpMs: 'the quiet before speaking up', speakUpMinMs: 'the soonest it may speak up', speakUpMaxMs: 'the latest it may speak up', deadSpotMs: 'the dead spot', followUpMs: 'the time to answer without a name', aloneMost: 'how many times in a row' };
const KEPT = 60;                    // pauses remembered for each person
const ENOUGH = 8;                   // pauses before any of it counts
const EARLY_MS = 1500;              // going on talking this soon after the agent began: it came in too early
const FOR_NOW_MS = 30 * 60000;      // how long a "for now" lasts
export const MARK = 'Live conversation is on', OVER = '(Live conversation is off from here on: no more <next …/> tags.)';
const LOST_MS = 25000;              // a sound nobody told us the words of

const clamp = (v, [a, b]) => Math.min(b, Math.max(a, v));
const round = (v) => Math.round(v);
const secs = (ms) => `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`;

// ---- Has a thought been finished? From the words, and how the voice ended. 0 (surely not) to 1 (surely). ----
const set = (s) => new Set(s.split(' '));
const FILLERS = set('um umm uh uhh uhm er erm hmm hm mm like basically');
const OPEN = set('and but or nor because cause cuz the a an my your his her their our its if while although unless whereas than as into um umm uh uhh uhm er erm hmm every gonna wanna i\'m we\'re they\'re you\'re');
const HALF = set('to of for with in on at by from so then that which who when where how is are was were be been am have has had will would could should can just about like also maybe i we they he she very really not or until');
const ALONE = set('yes yeah yep yup no nope nah right okay ok sure exactly correct thanks agreed true definitely absolutely maybe what why how really');
const wordsOf = (t) => String(t ?? '').toLowerCase().replace(/[’`]/g, "'").match(/[\p{L}\p{N}]+(?:'[\p{L}]+)*/gu) ?? [];
export function completeness(text, cadence = null) {
  const t = String(text ?? '').trim(), w = wordsOf(t);
  if (!w.length) return 0;
  const last = w.at(-1), two = w.slice(-2).join(' ');
  const asks = /\?["'”’)]*$/.test(t);
  let c;
  if (/(?:\.{2,}|…|[-–—])["'”’)]*$/.test(t)) c = 0.1;
  else if (asks) c = OPEN.has(last) ? 0.5 : 1;
  else if (OPEN.has(last) || /^(?:you know|i mean|kind of|sort of|such as|i think|i guess|i was|it's like)$/.test(two)) c = 0.1;
  else if (/,["'”’)]*$/.test(t)) c = 0.2;
  else if (/\b(?:think|hope|guess|say|said|believe|suppose|told you) so$/.test(w.join(' '))) c = 0.9;
  else if (HALF.has(last) && w.length > 2) c = /[.!]["'”’)]*$/.test(t) ? 0.55 : 0.35; // "I like that." or "I like that"...
  else if (w.length <= 2) c = w.every((x) => ALONE.has(x)) ? 0.85 : 0.6;
  else c = /[.!]["'”’)]*$/.test(t) ? 0.9 : 0.6;
  // "If we put the motor on the back" has a second half coming.
  const final = t.split(/[.!?]\s+/).at(-1);
  if (!asks && /^(?:(?:and|but|so|well|okay|yeah),? )?(?:if|when|because|since|while|although|after|before|unless|once)\b/i.test(final) && !/,/.test(final) && wordsOf(final).length < 11) c = Math.min(c, 0.35);
  // A voice that stays level, or drags out its last sound, is thinking; one that drops has landed.
  if (cadence && !asks) {
    if (cadence.fall <= -2) c += 0.1;
    else if (cadence.level) c -= 0.15;
    if (cadence.held) c -= 0.15;
  }
  if (w.slice(-4).filter((x) => FILLERS.has(x)).length > 1) c -= 0.15;
  return Math.min(1, Math.max(0, c));
}
// "Give me a second": said on its own, it needs no answer, only time.
const STALL = /^(?:(?:okay|ok|wait|no|just|please|hey|oh|well|yeah|um|uh|hold on|hang on)[ ,.]*)*(?:(?:can you |could you )?(?:give me|gimme|just) (?:a|one|another|a quick) (?:second|sec|minute|min|moment)|hold on|hang on|hold up|(?:one|a) (?:second|sec|moment|minute)|let me think(?: about (?:it|that|this))?|i'm thinking|(?:wait|hold on|hang on) (?:a|one) (?:second|sec|minute|moment))(?:[ ,.]*(?:please|okay|ok|real quick|to think|here|for a (?:second|sec|minute)))*$/i;
export const isStall = (text, names = []) => {
  let t = String(text ?? '').replace(/[’`]/g, "'").trim();
  for (const n of names.filter(Boolean)) t = t.replace(new RegExp(`(?:^|[ ,.]+)${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[ ,.!?])`, 'gi'), ' ');
  return STALL.test(t.replace(/[.!,…]+$/g, '').replace(/\s+/g, ' ').trim());
};

// What somebody plainly says about the agent's timing. The model is the one to act on it, with its tool; this is for when
// it only said it would: finished() then does it. Only when that is what the line is about, so nothing long.
const TOLD = [
  ['you_cut_me_off', /\b(?:you(?:'re| are)? (?:just |keep |kept |always |still )*(?:interrupt(?:ed|ing)?|cut(?:ting)?) me(?: off)?|(?:don't|stop|quit) (?:interrupt(?:ing)?|cut(?:ting)?) me(?: off)?|i (?:wasn't|was not|am not|'m not|hadn't) (?:done|finished)(?: talking| yet)?|let me finish)\b/],
  ['give_me_longer', /\b(?:(?:give me|wait) (?:a (?:little|bit) |a little bit )?(?:longer|more time)|slow down with your answers)\b/],
  ['you_waited_too_long', /\byou (?:waited|wait|took|take) (?:way )?(?:too|so) long\b/],
  ['answer_sooner', /\b(?:you can |you could |please )?(?:speak|answer|respond|reply|talk) (?:a (?:little|bit) |a little bit )?(?:sooner|faster|quicker)\b/],
  ['talk_less', /\b(?:talk less|you talk too much|stop (?:jumping|butting) in)\b/], ['talk_more', /\b(?:talk more|speak up more|jump in more)\b/],
];
export function toldTiming(text) {
  const t = ` ${String(text ?? '').toLowerCase().replace(/[’`]/g, "'")} `;
  if (wordsOf(t).length > 22) return null;
  const hit = TOLD.find(([, re]) => re.test(t));
  return hit ? { what: hit[0], always: /\b(?:always|from now on|in general|every time|never)\b/.test(t) } : null;
}
// A line that opens by calling somebody else: "Chris, hand me that wrench", "Hey Chris, did you lock up?" others: the
// names of the people here, when they are known. Otherwise a name is told by what follows it ("Tuesday, probably" isn't one).
const ASKS = '(?:you|did|do|does|can|could|would|will|hand|give|get|grab|come|look|are|is|was|what|where|when|why|who|how|let\'s|want|have|put|take|hold|pass|bring|go|stop|check|tell)';
export function toSomebodyElse(text, mine = [], others = null) {
  const m = String(text ?? '').trim().match(/^(?:([Hh]ey|[Yy]o|[Hh]i|[Oo]kay|[Oo]k|OK|[Ss]o|[Aa]nd|[Nn]o|[Yy]eah|[Ww]ell)[ ,]+)?([\p{Lu}][\p{L}'’-]+)\s*([,.!?]*)\s*(.*)$/u);
  if (!m) return false;
  const name = m[2].toLowerCase(), first = (n) => String(n ?? '').toLowerCase().split(/\s+/)[0];
  if (mine.some((n) => first(n) === name) || mine.some((n) => n && new RegExp(`(?:^|[^\\p{L}])${String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'iu').test(text))) return false;
  if (others) return others.some((n) => first(n) === name) && (Boolean(m[3]) || Boolean(m[1]) || new RegExp(`^${ASKS}\\b`, 'i').test(m[4]));
  return m[3].startsWith(',') && !ALONE.has(name) && !OPEN.has(name) && !HALF.has(name) && !FILLERS.has(name) && !/^(?:hey|yo|hi|well|okay|ok|alright|oh|now|look|listen|wait|sorry|please|actually|anyway|also|then|today|tomorrow|tonight|(?:mon|tues|wednes|thurs|fri|satur|sun)day)$/.test(name) && new RegExp(`^${ASKS}\\b`, 'i').test(m[4]);
}

// How a stretch of speech ended, from its sound (numbers from -1 to 1): fall, how far the pitch moved over the last half
// second in semitones; level, it hardly moved; held, the last sound was drawn out. Null when there is too little voice.
export function cadenceOf(samples, rate = 16000) {
  const size = round(rate * 0.032), step = round(rate * 0.016), from = Math.max(0, samples.length - round(rate * 2.2));
  const frames = [];
  for (let s = from; s + size <= samples.length; s += step) {
    let e = 0; for (let i = 0; i < size; i++) e += samples[s + i] ** 2;
    e = Math.sqrt(e / size);
    let best = 0, lag = 0;
    if (e > 0.008) {
      for (let l = round(rate / 350); l <= round(rate / 75); l++) {
        let a = 0, b = 0, c = 0;
        for (let i = 0; i + l < size; i += 2) { const x = samples[s + i], y = samples[s + i + l]; a += x * y; b += x * x; c += y * y; }
        const r = a / (Math.sqrt(b * c) || 1);
        if (r > best + 0.02) { best = r; lag = l; }
      }
    }
    frames.push({ e, pitch: best > 0.6 ? 12 * Math.log2(rate / lag / 100) : null });
  }
  while (frames.length && frames.at(-1).e <= 0.008) frames.pop();
  const tail = frames.slice(-32), voiced = tail.map((f, i) => ({ i, p: f.pitch })).filter((f) => f.p !== null);
  if (voiced.length < 8) return null;
  const mid = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];
  const center = mid(voiced.map((f) => f.p)), near = voiced.filter((f) => Math.abs(f.p - center) < 7); // not an octave's mistake
  if (near.length < 8) return null;
  const third = Math.max(2, Math.floor(near.length / 3));
  const fall = mid(near.slice(-third).map((f) => f.p)) - mid(near.slice(0, third).map((f) => f.p));
  let run = 0;
  for (let i = near.length - 1; i > 0 && near[i].i - near[i - 1].i === 1 && Math.abs(near[i].p - near[i - 1].p) < 0.6; i--) run++;
  return { fall: Math.round(fall * 10) / 10, level: Math.abs(fall) < 0.8, held: run >= 22 }; // 22 steps: about a third of a second
}

// ---- What the model tells the engine, written after its words and never spoken: <next after="30" about="…"/> ----
// Small models bend it: "(next after=30)", "<(next after="30")>". All of those are it, and none of them may be heard.
const TAG = /[<(\[]{1,3}\s*\/?\s*next\s+(?=(?:after|unfinished|about)\s*=)(?:"[^"]*"|'[^']*'|[^<>"'\n)\]])*[)\]>]+(?:\s*>)?|<\s*\/?\s*next\b[^<>]*>/gi;
const BEGUN = /[<(\[]{1,3}(?:\s*\/?\s*(?:n(?:e(?:x(?:t(?:\s(?:"[^"]*"|'[^']*'|[^<>"'\n)\]])*(?:"[^"]*|'[^']*)?)?)?)?)?)?)?$/i, CUT = /^(?:<\W*ne|[<(\[]{1,3}\W*next\s+(?:after|unfinished|about))/i;
export function readNext(text) {
  let found = null;
  for (const [inside] of String(text ?? '').matchAll(TAG)) {
    const at = (k) => { const m = inside.replace(/[“”]/g, '"').match(new RegExp(`\\b${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'/]+))`, 'i')); return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim(); };
    const after = at('after'), unfinished = at('unfinished'), about = at('about').slice(0, 200);
    if (!after && !unfinished && !about) continue;
    const n = (v) => { const m = v.match(/\d+(?:\.\d+)?/); return m ? Number(m[0]) * 1000 * (/\bmin/i.test(v) ? 60 : 1) : null; };
    found = { wait: Boolean(after) && n(after) === null, afterMs: n(after), unfinishedMs: unfinished ? n(unfinished) ?? 5000 : null, about };
  }
  return found;
}
// Takes the tags out of words as they stream in. out gets what may be said. all(): everything that came, tags and all.
export function nextFilter(out) {
  let held = '', all = '';
  const go = (end) => {
    // One that opened with "<" and has closed only its bracket: its ">" may be the next thing to come.
    if (!end && [...held.matchAll(TAG)].some((x) => x[0][0] === '<' && !x[0].endsWith('>') && x.index + x[0].length === held.trimEnd().length)) return;
    let t = held.replace(TAG, ''); held = '';
    const m = t.match(BEGUN); // the beginning of one, perhaps
    if (m) { const tail = t.slice(m.index); t = t.slice(0, m.index); if (!end) held = tail; else if (!CUT.test(tail)) t += tail; }
    if (t) out(t);
  };
  return { push(p) { all += p; held += p; go(false); }, end() { go(true); }, next: () => readNext(all), all: () => all };
}
export const withoutNext = (text) => String(text ?? '').replace(TAG, '').replace(BEGUN, (x) => (CUT.test(x) ? '' : x)).trim();

// ---- One person's way of talking ----
const fresh = () => ({ sentence: [], thought: [], rate: 0, rateN: 0, words: 0, fillers: 0, turns: 0, early: 0, recent: [], autoMs: 0, extraMs: 0, initiative: 0 });
const most = (list, part) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * part))] : 0; };
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);

export function createEngine({ load = () => null, save = () => {}, hooks, names = () => [], company = () => false, now = () => Date.now(), later = (fn, ms) => setTimeout(fn, ms), forget = (t) => clearTimeout(t) }) {
  const kept = (() => { try { return load() ?? {}; } catch { return {}; } })();
  const settings = { ...DEFAULTS, ...kept.settings };
  const people = kept.people ?? {};
  const person = (who) => { const p = (people[who] ??= fresh()); for (const [k, v] of Object.entries(fresh())) p[k] ??= v; return p; };
  const put = () => { try { save({ settings, people }); } catch (err) { log('error', { message: `the conversation settings could not be saved: ${err.message}` }); } };
  const log = (what, more = {}) => hooks.log?.(what, more);

  let state = 'waiting', timer = null, due = null;   // due: { kind: 'answer' | 'recheck' | 'wake', at }
  let parts = [];               // said and not yet answered: { who, text, start, end, c }
  let sounds = new Map();       // who is making a sound, or has and is being written out -> its safety timer
  const soundAt = new Map();    // and since when
  let held = false;             // the agent has been asked not to start
  let lastEnd = 0, lastWho = '', lastVoice = '', lastC = 1; // the last words said by a person
  let tookFloorAt = 0, aloudAt = 0;   // when the agent was given the floor, and when it was first heard
  let quietSince = 0;           // since when nobody at all has spoken
  let alone = 0, openAbout = '', agentLast = false, everHeard = false;
  let session = { extraMs: 0, initiative: 0, until: 0 };
  let talkedTo = [], spokeAt = 0; // who the agent last spoke to ('*': everyone), and when it stopped
  let timing = null;            // what was said about the agent's timing, until its tool has been used for it
  let holdMs = 0;               // "give me five minutes": how long to leave them alone once this answer is over
  let pausing = false;          // the model judged they were only pausing
  let afterStall = false;       // the pause after "give me a second" says nothing about how they talk
  const counts = { answers: 0, wakes: 0, silent: 0, early: 0, interrupted: 0 };

  function to(next) { if (state === next) return; state = next; hooks.changed?.(next); }
  function stopTimer() { if (timer !== null) forget(timer); timer = null; }
  function arm(kind, at) { stopTimer(); due = { kind, at, ms: Math.max(0, at - now()) }; if (!sounds.size) timer = later(fire, Math.max(0, at - now())); }
  function disarm() { stopTimer(); due = null; }
  const forNow = () => (now() < session.until ? session : { extraMs: 0, initiative: 0 });
  const eager = (who) => clamp((people[who]?.initiative ?? 0) + forNow().initiative, [-3, 3]);

  // Decision one: how long this much quiet has to last before what was said counts as finished.
  function waitFor(who, c) {
    const p = person(who);
    let done = settings.silenceMs, open = settings.silenceMs * 2.5;
    if (settings.adaptive) {
      const blend = (base, list, more) => { if (list.length < ENOUGH) return base; const w = Math.min(1, list.length / 25); return base * (1 - w) + (most(list, 0.85) + more) * w; };
      done = blend(done, p.sentence, 200); open = Math.max(done, blend(open, p.thought, 400));
      done += p.autoMs; open += p.autoMs;
    }
    const extra = p.extraMs + forNow().extraMs;
    return round(clamp(done + (open - done) * (1 - c) + extra, [settings.minMs, settings.maxMs]));
  }
  // Decision two: how long until it may speak by itself.
  function quietFor(who, asked) {
    const base = asked ?? settings.speakUpMs * 1.4 ** -eager(who);
    const at = clamp(base, [settings.speakUpMinMs, settings.speakUpMaxMs]);
    return round((company() ? Math.max(at, settings.deadSpotMs) : at) * 1.7 ** alone);
  }
  // With several people here the agent's name is what makes a line its own. Without it, is this the rest of what this
  // person was telling it ('rest'), or said right after it spoke to them ('maybe': the model judges that)? '' is neither.
  function follows(who, start = now()) {
    if (parts.some((p) => p.who === who) || (state === 'evaluating' && lastWho === who && start - lastEnd < 2500)) return 'rest';
    if (!settings.followUpMs || !(talkedTo.includes(who) || talkedTo.includes('*'))) return '';
    return state === 'speaking' || (spokeAt > 0 && start - spokeAt < settings.followUpMs) ? 'maybe' : '';
  }
  const mostAlone = () => Math.max(1, settings.aloneMost + Math.max(-1, Math.min(2, eager(lastWho))));

  // Nobody has the floor: when, if at all, is the next look?
  function settle(next) {
    if (parts.length) return; // words are waiting for their own timer
    const ms = holdMs; holdMs = 0;
    to('waiting');
    if (next?.about) openAbout = next.about; else if (next) openAbout = '';
    if (!settings.live || !everHeard) return disarm();
    if (next) log('next', { message: `${next.wait ? 'waits for someone to speak' : next.unfinishedMs != null ? `gives them ${secs(next.unfinishedMs)} more` : next.afterMs != null ? `asked to look again after ${secs(next.afterMs)} of quiet` : 'left the time open'}${openAbout ? `; still open: ${openAbout}` : ''}` });
    if (ms) return settings.proactive ? arm('wake', now() + ms) : disarm();
    if (next?.unfinishedMs != null && alone < mostAlone()) return arm('recheck', now() + clamp(next.unfinishedMs, [settings.minMs, 60000]));
    if (!settings.proactive || next?.wait || alone >= mostAlone()) { disarm(); return; }
    arm('wake', now() + quietFor(lastWho, next?.afterMs ?? null));
  }

  function fire() {
    timer = null;
    if (!due || sounds.size || !settings.live || state === 'speaking') return; // (finished() sets it going again)
    const { kind } = due; due = null;
    to('evaluating');
    tookFloorAt = kind === 'wake' ? 0 : now(); aloudAt = 0;
    if (kind === 'answer') {
      const said = parts; parts = []; talkedTo = [...new Set(said.map((p) => p.who))]; spokeAt = 0;
      const t = toldTiming(said.map((p) => p.text).join(' ')); timing = t && { ...t, who: said.at(-1).who }; alone = 0; counts.answers++;
      log('answer', { message: `quiet for ${secs(now() - lastEnd)} after "${said.at(-1)?.text.slice(-60)}": answering`, waitedMs: now() - lastEnd, finished: said.at(-1)?.c });
      hooks.respond({ parts: said });
      return;
    }
    alone++; counts.wakes++; spokeAt = 0; if (kind === 'wake') talkedTo = ['*'];
    const info = { kind, silentMs: now() - quietSince, last: agentLast ? 'you' : lastVoice || 'somebody', about: openAbout, alone };
    log('look', { message: `quiet for ${secs(info.silentMs)}: ${kind === 'recheck' ? `${lastWho} may not have finished` : 'a chance to speak'} (${alone} in a row)` });
    hooks.wake(note(info), info);
  }

  // What the model is told when the quiet has lasted. Never shown, never kept as something somebody said.
  function note({ kind, silentMs, about, last }) {
    const p = people[lastWho], pace = p && p.thought.length >= ENOUGH ? ` ${lastWho} often stops for ${secs(most(p.thought, 0.5))} in the middle of a thought, up to ${secs(most(p.thought, 0.9))}.` : '';
    const what = kind === 'recheck' ? `You judged that ${lastWho} had not finished, and they have not gone on.` : last === 'you' ? 'You spoke last and nobody has said anything since.' : `${last} spoke last and you have not answered.`;
    return `(Not said by anyone: your own sense of time. It has been quiet for ${secs(silentMs)}. ${what}${pace}${about ? ` Still open between you: ${about}.` : ''} Look at where the conversation stands and decide: take it further, bring up something relevant, question something, ask something that matters, or stay quiet. Staying quiet is as good a choice as speaking. If you speak, just say it: something new, never a repeat of what you said, nothing about the silence or about being asked. ${howTo()})`;
  }
  const howTo = () => 'After your words, or alone to say nothing, write one tag that nobody hears: <next after="30" about="what is still open"/> to look again after that many seconds of quiet, <next after="user"/> to wait until they speak, or <next unfinished="5"/> alone when they were only pausing.';
  // What the model has to know once, while live conversation is on, and what goes with each line.
  const rules = () => `(${MARK} from here on: you talk the way people do, usually briefly. With one person here, they don't have to say your name. With several, you are given what was said to you by name, and what someone says right after you spoke to them, which is marked: if it isn't an answer to you, say nothing. What you are given is what was said up to a pause; if the thought is plainly unfinished, say nothing yet. If someone tells you how to time yourself (you cut them off, wait longer, speak sooner, talk more or less, give them a minute, live conversation on or off), use the conversation tool. ${howTo()})`;
  const reminder = () => '(Live: answer, or say nothing; then one <next …/> tag. Told something about your timing, call the conversation tool: only that changes it, saying so does not. Meant for somebody else: only the tag, no words.)';

  // ---- What the host tells it ----
  // Someone has begun to make a sound. It may turn out to be nothing.
  function sound(who) {
    if (!settings.live) return;
    stopTimer();
    if (sounds.has(who)) forget(sounds.get(who));
    sounds.set(who, later(() => nothing(who), LOST_MS + 60000)); soundAt.set(who, now());
    if (state === 'evaluating' && !held) { held = true; hooks.hold?.(true); }
    if (state === 'waiting') to('listening');
  }
  // The sound is over, and is being written out.
  function soundOver(who) { if (sounds.has(who)) { forget(sounds.get(who)); sounds.set(who, later(() => nothing(who), LOST_MS)); } }
  function clearSound(who) { if (sounds.has(who)) { forget(sounds.get(who)); sounds.delete(who); soundAt.delete(who); } }
  function letGo() { if (held && !sounds.size) { held = false; hooks.hold?.(false); } }
  // It was no words: everything goes on as it was.
  // between: it was words, but between other people. Then the quiet starts over.
  function nothing(who, { between = false } = {}) {
    if (between && settings.live) { quietSince = now(); lastVoice = who; agentLast = false; if (due && due.kind !== 'answer') due.at = now() + due.ms; }
    if (!sounds.has(who)) { if (between && due) arm(due.kind, due.at); return; }
    clearSound(who); letGo();
    if (sounds.size) return;
    if (state === 'listening') to('waiting');
    if (due) { const { ms } = due; arm(due.kind, Math.max(due.at, now() + 250)); due.ms = ms; }
  }

  // Words. start and end: when they began and stopped; voicedMs: how long was talk; cadence: cadenceOf() of the sound.
  function heard(who, text, { start = now(), end = now(), voicedMs = end - start, cadence = null, maybe = false } = {}) {
    // Words written out late, while the same person has already gone on: that new sound isn't over.
    if (!(soundAt.get(who) > end)) clearSound(who);
    if (!settings.live) return null;
    const p = person(who), w = wordsOf(text), c = completeness(text, cadence), t = now();
    const gap = start - lastEnd, same = who === lastWho && lastEnd > 0 && !afterStall;
    // Had the agent taken the floor from someone who wasn't done?
    const early = same && tookFloorAt > 0 && tookFloorAt >= lastEnd && start - (aloudAt || Math.max(tookFloorAt, start)) < EARLY_MS && !agentLast && gap < 20000;
    if (settings.learning) {
      if (same && gap >= 150 && gap < 20000 && (parts.length || early || pausing)) { const l = lastC >= 0.6 ? p.sentence : p.thought; l.push(round(gap)); if (l.length > KEPT) l.shift(); }
      if (voicedMs > 400 && w.length > 2) { p.rateN = Math.min(200, p.rateN + 1); p.rate += (w.length / (voicedMs / 1000) - p.rate) / p.rateN; }
      p.words += w.length; p.fillers += w.filter((x) => FILLERS.has(x)).length;
      if (early) cameEarly(p);
      else if (tookFloorAt > 0 && same) wentWell(p);
    }
    if (early) { counts.early++; log('early', { message: `${who} went on ${secs(gap)} after "${parts.at(-1)?.text.slice(-40) ?? 'their last words'}": that was too soon to answer` }); }
    const wasEvaluating = state === 'evaluating';
    tookFloorAt = 0; afterStall = pausing = false;
    if (wasEvaluating) hooks.cancel?.();
    held = false; hooks.hold?.(false);
    parts.push({ who, text: String(text).trim(), start, end, c, ...(maybe && { maybe }) });
    lastEnd = end; lastWho = lastVoice = who; lastC = c; quietSince = end; agentLast = false; everHeard = true; alone = 0;
    if (state !== 'speaking') to(sounds.size ? 'listening' : 'waiting');
    put();
    if (isStall(text, names())) {
      const asked = parts.pop(); hooks.dropped?.([asked]); afterStall = true;
      log('hold', { message: `${who} asked for a moment` });
      if (parts.length) arm('answer', t + 45000); else arm('recheck', t + 45000);
      return { c, waitMs: 45000, stall: true };
    }
    const waitMs = waitFor(who, c);
    arm('answer', Math.max(end + waitMs, t));
    return { c, waitMs, early };
  }
  function cameEarly(p) {
    p.early++; p.turns++; p.recent.push(1); if (p.recent.length > 10) p.recent.shift();
    // One time is chance. Three of the last ten is a habit of coming in too soon.
    if (p.recent.reduce((a, b) => a + b, 0) >= 3) { p.autoMs = Math.min(2500, p.autoMs + 200); }
  }
  function wentWell(p) {
    p.turns++; p.recent.push(0); if (p.recent.length > 10) p.recent.shift();
    if (p.recent.length === 10 && !p.recent.includes(1)) p.autoMs = Math.max(0, p.autoMs - 50);
  }

  // The agent's voice can be heard now; it has finished; or it was stopped partway.
  function aloud() { if (!settings.live) return; if (!aloudAt) aloudAt = now(); if (!parts.length) disarm(); to('speaking'); }
  // next: what the model wrote in its tag (readNext). silent: it chose to say nothing. named: the people it called by
  // name, who it was speaking to as well as whoever it was answering.
  function finished(next = null, { silent = false, named = [] } = {}) {
    if (!settings.live) return;
    doTiming();
    if (named.length && !talkedTo.includes('*')) talkedTo = [...new Set([...talkedTo, ...named])];
    if (silent) { talkedTo = []; tookFloorAt = 0; pausing = next?.unfinishedMs != null; counts.silent++; log('quiet', { message: `said nothing${next?.unfinishedMs != null ? ': they were only pausing' : next?.wait ? ', and waits for someone to speak' : ''}` }); }
    else { agentLast = true; quietSince = spokeAt = now(); }
    if (held) { held = false; hooks.hold?.(false); }
    if (parts.length) { to(sounds.size ? 'listening' : 'waiting'); if (due) arm(due.kind, due.at); return; }
    settle(next);
    if (sounds.size) to('listening');
  }
  // It was told something about its timing, and its model did nothing about it.
  function doTiming() { const t = timing; timing = null; if (t) feedback(t.who, t.what, t.always); }
  const toolUsed = () => { timing = null; };
  function cut() {
    if (!settings.live) return;
    doTiming();
    counts.interrupted++; held = false; hooks.hold?.(false); agentLast = false; spokeAt = now();
    to(sounds.size ? 'listening' : 'waiting');
    if (!parts.length) { quietSince = now(); settle(null); }
    if (sounds.size) to('listening');
  }
  // Told to be quiet: nothing more until a person speaks.
  function hush() { if (parts.length) hooks.dropped?.(parts); parts = []; disarm(); alone = mostAlone(); held = false; hooks.hold?.(false); to('waiting'); }
  // Everyone has gone, or it's a new call.
  function reset() { for (const k of [...sounds.keys()]) clearSound(k); hush(); lastEnd = 0; lastWho = ''; tookFloorAt = 0; everHeard = false; alone = 0; openAbout = ''; agentLast = false; talkedTo = []; spokeAt = 0; }

  // ---- Changing it: by hand, or by the model when it's told to ----
  function set(changes) {
    for (const [k, v] of Object.entries(changes)) {
      if (!Object.hasOwn(DEFAULTS, k)) throw new Error(`${k} isn't one of the conversation settings`);
      if (typeof DEFAULTS[k] === 'boolean') { if (typeof v !== 'boolean') throw new Error(`${k} is on or off`); continue; }
      if (!Number.isFinite(Number(v)) || v === '' || v === null) throw new Error(`${CALLED[k]} has to be a number`);
      const [a, b] = LIMITS[k]; if (Number(v) < a || Number(v) > b) throw new Error(`${CALLED[k]} goes from ${k === 'aloneMost' ? `${a} to ${b}` : `${a / 1000} to ${b / 1000} seconds`}`);
    }
    const next = { ...settings, ...Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, typeof DEFAULTS[k] === 'boolean' ? v : round(Number(v))])) };
    if (next.minMs > next.maxMs) throw new Error('the shortest wait can\'t be longer than the longest');
    if (next.speakUpMinMs > next.speakUpMaxMs) throw new Error('the shortest quiet before speaking up can\'t be longer than the longest');
    const was = settings.live;
    Object.assign(settings, next); put();
    if (was && !settings.live) { reset(); } else if (due?.kind === 'wake' && !settings.proactive) disarm();
    if (was !== settings.live) { to('waiting'); hooks.live?.(settings.live); }
    return settings;
  }
  function forgetPerson(who) { delete people[who]; put(); }
  // What a person said about the timing, as the model understood it. always: from now on; otherwise for this conversation.
  const SAYS = { you_cut_me_off: 700, give_me_longer: 700, answer_sooner: -500, you_waited_too_long: -500 }, MORE = { talk_more: 1, talk_less: -1 };
  function feedback(who, what, always = false) {
    const name = who || lastWho, p = person(name);
    if (Object.hasOwn(SAYS, what)) {
      if (what === 'you_cut_me_off' && settings.learning) cameEarly(p);
      if (always) p.extraMs = clamp(p.extraMs + SAYS[what], [-4000, 6000]);
      else { if (now() >= session.until) session = { extraMs: 0, initiative: 0 }; session.extraMs = clamp(session.extraMs + SAYS[what], [-4000, 6000]); session.until = now() + FOR_NOW_MS; }
    } else if (Object.hasOwn(MORE, what)) {
      if (always) p.initiative = clamp(p.initiative + MORE[what], [-3, 3]);
      else { if (now() >= session.until) session = { extraMs: 0, initiative: 0 }; session.initiative = clamp(session.initiative + MORE[what], [-3, 3]); session.until = now() + FOR_NOW_MS; }
    } else throw new Error(`nothing is known about "${what}"`);
    put();
    log('told', { message: `${name}: ${what.replace(/_/g, ' ')}${always ? ', always' : ', for now'}` });
    return describe(name);
  }
  // "Give me five minutes": no speaking up until then, and then one look.
  function wait(seconds) { holdMs = clamp(Number(seconds) * 1000 || 0, [1000, 3600000]); return holdMs; }

  const about = (who) => { const p = people[who]; return p && { pausesKnown: p.sentence.length + p.thought.length, betweenSentencesMs: round(mean(p.sentence)), midThoughtMs: round(mean(p.thought)), wordsPerSecond: Math.round(p.rate * 10) / 10, fillersPerHundredWords: p.words ? Math.round((p.fillers / p.words) * 1000) / 10 : 0, answers: p.turns, tooEarly: p.early, addedMs: p.extraMs + p.autoMs, initiative: p.initiative, waitsAfterFinishedMs: waitFor(who, 0.9), waitsAfterUnfinishedMs: waitFor(who, 0.1) }; };
  function describe(who = lastWho) {
    const s = settings, a = who && about(who);
    return `Live conversation is ${s.live ? 'on' : 'off'}. A finished thought is answered after ${secs(a ? a.waitsAfterFinishedMs : s.silenceMs)} of quiet${a ? ` and an unfinished one after ${secs(a.waitsAfterUnfinishedMs)} for ${who}` : ''}, never under ${secs(s.minMs)} or over ${secs(s.maxMs)}. Speaking up by yourself is ${s.proactive ? `on, after about ${secs(quietForShow(who))} of quiet, at most ${mostAlone()} times in a row; with several people in the room, only after a dead spot of ${secs(s.deadSpotMs)}` : 'off'}. With several people in the room you answer when your name is said${s.followUpMs ? `, or when someone answers you within ${secs(s.followUpMs)} of you speaking to them` : ' and not otherwise'}. Adapting to each person is ${s.adaptive ? 'on' : 'off'}; learning how they talk is ${s.learning ? 'on' : 'off'}.`;
  }
  const quietForShow = (who) => round(clamp(settings.speakUpMs * 1.4 ** -eager(who), [settings.speakUpMinMs, settings.speakUpMaxMs]));

  return {
    sound, soundOver, nothing, heard, follows, toolUsed, aloud, cut, hush, reset, set, feedback, wait, describe, rules, reminder, about, forgetPerson,
    finished,
    get live() { return settings.live; }, get state() { return state; }, get due() { return due && { ...due, inMs: due.at - now() }; },
    get held() { return held; }, get settings() { return { ...settings }; }, people: () => Object.keys(people), waitFor, counts, get unfinished() { return parts.length > 0; },
    stop() { disarm(); for (const k of [...sounds.keys()]) clearSound(k); },
  };
}

// The tool the model changes all of this with when somebody asks it to. The same in every agent.
export const TOOL = { type: 'function', function: {
  name: 'conversation',
  description: 'How you time yourself in a spoken conversation: live conversation mode (a flowing talk where the other person does not have to say your name), how long you wait before answering, and whether you speak up by yourself. Use it when someone tells you any of that, e.g. "turn live conversation on", "you interrupted me", "always give me longer to finish", "you can speak sooner", "talk more", "don\'t talk unless I ask", "give me five minutes". With nothing given it only tells you how it is set. Then go on naturally; at most a word about it.',
  parameters: { type: 'object', properties: {
    live: { type: 'boolean', description: 'Live conversation mode on or off' },
    they_said: { type: 'string', enum: ['you_cut_me_off', 'give_me_longer', 'answer_sooner', 'you_waited_too_long', 'talk_more', 'talk_less'], description: 'What they told you about your timing' },
    always: { type: 'boolean', description: 'true when they mean from now on ("always", "from now on", "in general"); leave out when it is only for now' },
    wait_seconds: { type: 'number', description: 'They want this long to themselves now ("give me five minutes" is 300)' },
    answer_after_seconds: { type: 'number', description: 'A number they gave for the quiet after which you answer' },
    shortest_wait_seconds: { type: 'number' }, longest_wait_seconds: { type: 'number' },
    speak_up: { type: 'boolean', description: 'Whether you may speak by yourself when it has gone quiet' },
    speak_up_after_seconds: { type: 'number', description: 'A number they gave for how long it has to be quiet before you do' },
    dead_spot_seconds: { type: 'number', description: 'With several people in the room: how long a dead spot has to be before you may speak into it' },
    follow_up_seconds: { type: 'number', description: 'With several people in the room: how long after you spoke to someone they can answer you without your name (0: they always need it)' },
    adapt: { type: 'boolean', description: 'Fit the waiting to how each person talks' }, learn: { type: 'boolean', description: 'Go on learning how each person talks' },
  } },
} };
const FROM = { live: ['live'], answer_after_seconds: ['silenceMs', 1000], shortest_wait_seconds: ['minMs', 1000], longest_wait_seconds: ['maxMs', 1000], speak_up: ['proactive'], speak_up_after_seconds: ['speakUpMs', 1000], dead_spot_seconds: ['deadSpotMs', 1000], follow_up_seconds: ['followUpMs', 1000], adapt: ['adaptive'], learn: ['learning'] };
export function useTool(engine, args, who) {
  if (Object.keys(args).length) engine.toolUsed();
  const changes = {};
  for (const [k, [name, times]] of Object.entries(FROM)) if (args[k] !== undefined && args[k] !== null) changes[name] = times ? Number(args[k]) * times : args[k] === true || args[k] === 'true';
  if (Object.keys(changes).length) engine.set(changes);
  if (args.they_said) engine.feedback(who, args.they_said, args.always === true || args.always === 'true');
  if (args.wait_seconds) engine.wait(args.wait_seconds);
  return `${Object.keys(changes).length || args.they_said ? 'Done. ' : ''}${args.wait_seconds ? `You stay quiet for ${Math.round(args.wait_seconds)} seconds unless they speak. ` : ''}${engine.describe(who)}`;
}
