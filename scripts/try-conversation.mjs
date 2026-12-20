// The conversation engine on a made-up clock: every case of the specification (section 13), no model, no sound, under a
// second. The same test runs in Jarvis Phone on its own copy. Run: npm run try-conversation
const { createEngine, completeness, isStall, nextFilter, readNext, withoutNext, cadenceOf, useTool, toldTiming, toSomebodyElse, DEFAULTS } = await import(process.argv[2] ?? '../src/voice/conversation.js');
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); };

// A room: a clock moved by hand, people talking, and a model that says what `mind` tells it to.
function room({ disk = {}, mind = () => ({}), live = true, company = false } = {}) {
  let t = 1_000_000, id = 0; const timers = new Map(), did = [];
  const r = { did, disk, voice: null, t: () => t };
  const answer = (what, x) => {
    const m = mind(what, x, r) ?? {}; did.push({ what, at: t, x, m });
    const job = { over: false }; r.job = job;
    set(() => { if (job.over) return; // words came first
      if (!m.say) { job.over = true; return eng.finished(readNext(m.next ?? ''), { silent: true }); }
      const start = () => { if (job.over) return; if (r.holding) { r.waiting = start; return; } r.voice = job; eng.aloud(); set(() => { if (job.over) return; job.over = true; r.voice = null; eng.finished(readNext(m.next ?? '')); }, m.ms ?? 3000); };
      start();
    }, m.think ?? 600);
  };
  const set = (fn, ms) => { timers.set(++id, { at: t + ms, fn }); return id; };
  const eng = createEngine({ load: () => (disk.kept ? JSON.parse(disk.kept) : null), save: (v) => { disk.kept = JSON.stringify(v); }, now: () => t, later: set, forget: (i) => timers.delete(i), names: () => ['James'], company: () => company,
    hooks: { respond: (x) => answer('answer', x), wake: (note, info) => answer('wake', { note, ...info }), cancel: () => { if (r.job) r.job.over = true; did.push({ what: 'cancel', at: t }); }, hold: (on) => { r.holding = on; if (!on && r.waiting) { const w = r.waiting; r.waiting = null; w(); } }, changed: (s) => did.push({ what: 'state', at: t, s }), log: (what, m) => did.push({ what: 'log', at: t, kind: what, m }) } });
  if (live) eng.set({ live: true });
  r.eng = eng;
  r.pass = (ms) => { const end = t + ms; for (;;) { const next = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) break; timers.delete(next[0]); t = Math.max(t, next[1].at); next[1].fn(); } t = end; };
  // Someone talks for ms, then their words arrive a little later. Talking over the agent's voice stops it.
  r.say = (text, ms = 1500, { who = 'Travis', write = 300, cadence } = {}) => {
    const start = t; eng.sound(who);
    if (r.voice) { r.pass(450); r.voice.over = true; r.voice = null; eng.cut(); }
    r.pass(Math.max(0, start + ms - t)); const end = t; eng.soundOver(who); r.pass(write); return eng.heard(who, text, { start, end, voicedMs: ms, cadence });
  };
  r.noise = (who = 'Travis') => { eng.sound(who); r.pass(300); eng.soundOver(who); r.pass(200); eng.nothing(who); };
  r.count = (what) => did.filter((d) => d.what === what).length;
  r.last = (what) => did.findLast((d) => d.what === what);
  r.now = () => t; return r;
}
const talk = (d) => d.x.parts.map((p) => p.text).join(' ');

// ---- Words: finished or not ----
const DONE = ['What time is it?', 'I fixed the truck yesterday.', 'Yeah.', 'That works for me.', 'What are you waiting for?', 'If it rains, we stay home.', 'No, I do not think so.'];
const NOT = ['I was thinking about the', 'So what I want is, um', 'We could go with the blue one and', 'Because', 'If we put the motor on the back', 'It needs to be, you know', 'I went to the store, ', 'Well I think...', 'The problem with my.'];
check('finished thoughts are known', DONE.every((x) => completeness(x) >= 0.8), DONE.filter((x) => completeness(x) < 0.8).join(' / '));
check('unfinished ones too', NOT.every((x) => completeness(x) <= 0.4), NOT.filter((x) => completeness(x) > 0.4).join(' / '));
check('a voice left hanging makes it less finished, one that drops more', completeness('We can do that', { fall: 0.2, level: true, held: true }) < completeness('We can do that') && completeness('We can do that', { fall: -4 }) > completeness('We can do that'));
check('asking for a moment is known', ['Give me a second.', 'Hold on, James.', 'Okay, just a minute please.', 'Let me think about it.', 'Wait, one second.'].every((x) => isStall(x, ['James'])) && !['Hold on to the rope.', 'Give me a second opinion.', 'Let me think, the blue one is better.', 'Wait for me.'].some((x) => isStall(x, ['James'])));
// A voice made of sound: falling, level and long.
const sing = (ms, f) => { const a = new Float32Array(ms * 16); let ph = 0; for (let i = 0; i < a.length; i++) { ph += (2 * Math.PI * f(i / a.length)) / 16000; a[i] = 0.2 * Math.sin(ph) + 0.1 * Math.sin(2 * ph) + 0.05 * Math.sin(3 * ph); } return a; };
const falls = cadenceOf(sing(900, (x) => 160 - 60 * x)), level = cadenceOf(sing(900, () => 120)), up = cadenceOf(sing(900, (x) => 110 + 60 * x));
check('a falling, a level and a rising voice are told apart', falls.fall < -2 && level.level && level.held && up.fall > 2, JSON.stringify({ falls, level, up }));
const t0 = performance.now(); cadenceOf(sing(3000, () => 120)); check('that takes almost nothing', performance.now() - t0 < 60, `${Math.round(performance.now() - t0)} ms`);

// ---- The tag that is never heard ----
for (const cut of [1, 2, 3, 7, 50]) {
  let out = ''; const f = nextFilter((x) => { out += x; }), s = 'It is 3 < 4, next time. <next after="45" about="Travis\'s motor"/>';
  for (let i = 0; i < s.length; i += cut) f.push(s.slice(i, i + cut)); f.end();
  check(`the tag is taken out of the words (${cut} letters at a time)`, out.trim() === 'It is 3 < 4, next time.' && f.next().afterMs === 45000 && f.next().about === "Travis's motor", JSON.stringify(out));
}
check('waiting for the person, and only a pause', readNext('<next after="user"/>').wait && readNext('<next unfinished="4"/>').unfinishedMs === 4000 && readNext('<next after="2 minutes">').afterMs === 120000 && readNext('no tag') === null);
for (const bent of ['<(next after="30" about="what is still open")>', '(next after=30)', '[next after="30"/]', '<next after=30>', '<next after="30" about="the (old) boat"/>']) { let o = ''; const f = nextFilter((x) => { o += x; }); for (const ch of `Sure (next week). ${bent}`) f.push(ch); f.end(); check(`bent out of shape it is still the tag: ${bent}`, o.trim() === 'Sure (next week).' && f.next()?.afterMs === 30000 && withoutNext(`Sure. ${bent}`) === 'Sure.', o); }
check('a tag cut short is not left in the words', withoutNext('Fine. <next aft') === 'Fine.');

// ---- People ----
{ const r = room({ mind: () => ({ say: 'Yes.', next: '<next after="user"/>' }) });
  for (const x of ['Okay so here is the plan.', 'We take the back road.', 'Then we cut across the field.']) { r.say(x, 900); r.pass(100); }
  r.pass(4000); check('someone who talks fast gets one answer to all of it', r.count('answer') === 1 && talk(r.last('answer')).startsWith('Okay so') && talk(r.last('answer')).endsWith('field.'), `${r.count('answer')} answers`); }
{ const r = room({ mind: () => ({ say: 'Right.', next: '<next after="user"/>' }) });
  for (const [x, gap] of [['I was thinking about the', 2000], ['motor on the, um', 2200], ['on the back of the boat, and', 1800], ['whether it should be electric.', 0]]) { r.say(x); r.pass(Math.max(0, gap - 300)); }
  r.pass(5000); check('long pauses in the middle of a thought are waited through', r.count('answer') === 1 && r.eng.counts.early === 0, `${r.count('answer')} answers`); }
{ const r = room({ mind: () => ({ say: 'Nice.', next: '<next after="user"/>' }) }); r.say('I fixed the truck yesterday.'); const end = r.t() - 300; r.pass(6000);
  const wait = r.last('answer').at - end; check('a finished sentence is answered soon', wait >= 700 && wait < 1800, `${wait} ms after the last word`); }
{ // Someone slow: the engine comes in too early at first, and learns.
  const disk = {}, r = room({ disk, mind: () => ({ say: 'Okay.', ms: 4000, next: '<next after="user"/>' }) }); const before = r.eng.waitFor('Travis', 0.1);
  let first = 0, last = 0;
  for (let i = 0; i < 24; i++) { const e0 = r.eng.counts.early; r.say('So the thing about the'); r.pass(3300); r.say('engine is that it runs hot.'); r.pass(12000); const e = r.eng.counts.early - e0; if (i < 8) first += e; if (i >= 16) last += e; }
  const a = r.eng.about('Travis'); check('it learns to wait for someone slow', first > 0 && last === 0 && r.eng.waitFor('Travis', 0.1) > before, `cut in ${first} times in the first 8, ${last} in the last 8; waits ${before} then ${r.eng.waitFor('Travis', 0.1)} ms; mid-thought pauses about ${a.midThoughtMs} ms`);
  for (let i = 0; i < 20; i++) { r.say('That is done.', 700, { who: 'Chris', write: 100 }); r.pass(300); r.say('Next one is done too.', 700, { who: 'Chris', write: 100 }); r.pass(8000); }
  check('and each person has a pace of their own', r.eng.waitFor('Chris', 0.9) < r.eng.waitFor('Travis', 0.9), `Chris ${r.eng.waitFor('Chris', 0.9)} ms, Travis ${r.eng.waitFor('Travis', 0.9)} ms`);
  const again = room({ disk, live: false }); check('all of it is still there after a restart', again.eng.live && again.eng.waitFor('Travis', 0.1) === r.eng.waitFor('Travis', 0.1) && again.eng.about('Chris').pausesKnown === r.eng.about('Chris').pausesKnown); }
{ const r = room({ mind: () => ({ say: 'Okay.', next: '<next after="user"/>' }) }); const w = r.eng.waitFor('Travis', 0.9); r.say('That is it.'); r.pass(1900); r.say('Oh, and one more thing.'); r.pass(9000);
  check('one time of coming in too early changes nothing much', r.eng.waitFor('Travis', 0.9) === w, `${w} ms both times`); }

// ---- Cutting in ----
{ const r = room({ mind: () => ({ say: 'A long story.', ms: 20000 }) }); r.say('Tell me a story.'); r.pass(6000); check('it is speaking', r.eng.state === 'speaking');
  r.eng.sound('Travis'); r.pass(450); r.voice.over = true; r.voice = null; r.eng.cut(); check('the person talks over it: it listens', r.eng.state === 'listening');
  r.pass(800); r.eng.soundOver('Travis'); r.pass(200); r.eng.heard('Travis', 'Actually, make it about a dog.', { start: r.t() - 1450, end: r.t() - 200 }); r.pass(4000);
  check('and answers the new words, not the old story', r.count('answer') === 2 && talk(r.last('answer')) === 'Actually, make it about a dog.' && r.eng.counts.interrupted === 1); }
{ const r = room({ mind: () => ({ say: 'Sure.', think: 3000, next: '<next after="user"/>' }) }); r.say('Let us go with blue.'); r.pass(2500); check('it is working out an answer', r.eng.state === 'evaluating');
  r.say('No wait, green is better.'); check('words before the answer is heard call it off', r.count('cancel') === 1); r.pass(9000); check('and it answers what was said last', talk(r.last('answer')) === 'No wait, green is better.' && !r.holding); }
{ const r = room({ mind: () => ({ say: 'Sure.', think: 2000, next: '<next after="user"/>' }) }); r.say('Let us go with blue.'); r.pass(2000); r.noise(); check('a cough while it thinks calls nothing off', r.count('cancel') === 0); r.pass(3000); check('and the answer is still said', r.did.some((d) => d.s === 'speaking')); }
{ const r = room({ mind: () => ({ say: 'Yes.' }) }); r.say('Is it done?'); for (let i = 0; i < 3; i++) { r.pass(200); r.noise(); } r.pass(3000); check('noises while it waits only put it off a little', r.count('answer') === 1); }

// ---- Speaking by itself, or not ----
{ const r = room({ mind: (w) => (w === 'answer' ? { say: 'We still have to pick a motor.', next: '<next after="30" about="which motor"/>' } : { say: 'One more thing on that motor.' }) }); r.say('That is the hull done.'); r.pass(34500); check('not before the time the model asked for', r.count('wake') === 0); r.pass(3000);
  const w = r.last('wake'); check('then one look, with what is still open and how long it has been', r.count('wake') === 1 && /which motor/.test(w.x.note) && /quiet for 30 s/.test(w.x.note) && w.x.last === 'you', w?.x.note.slice(0, 150)); r.pass(3_600_000);
  check('nobody answers: it stops by itself', r.count('wake') === DEFAULTS.aloneMost && !r.eng.due, `${r.count('wake')} looks in an hour`);
  const looks = r.did.filter((d) => d.what === 'wake').map((d) => d.at); check('each further apart than the last', looks[2] - looks[1] > looks[1] - looks[0]); r.say('Sorry, I was out.'); r.pass(60000); check('and is back as soon as someone speaks', r.count('answer') === 2 && r.count('wake') > 3); }
{ const r = room({ mind: () => ({ next: '<next after="user"/>' }) }); r.say('Chris, can you hand me that?'); r.pass(600000); check('saying nothing is a choice, and it then stays quiet', r.count('answer') === 1 && r.count('wake') === 0 && !r.did.some((d) => d.s === 'speaking') && r.eng.counts.silent === 1); }
{ const r = room({ mind: (w) => (w === 'answer' ? { next: '<next unfinished="4"/>' } : { say: 'Were you going to say something about the boat?' }) }); r.say('The boat.'); r.pass(5000); r.pass(4000); check('"they were only pausing" gives them that long, then one look', r.count('wake') === 1 && r.last('wake').x.kind === 'recheck'); }
{ const r = room({ mind: () => ({ say: 'Okay.' }) }); r.eng.set({ proactive: false }); r.say('That is done.'); r.pass(600000); check('speaking up switched off: never by itself', r.count('answer') === 1 && r.count('wake') === 0); }
{ const r = room({ mind: () => ({ say: 'Okay.' }) }); r.say('Give me a second, James.'); r.pass(20000); check('"give me a second" is answered with quiet', r.count('answer') === 0 && r.count('wake') === 0); r.say('All right, it is in the garage.'); r.pass(4000); check('and then it goes on, with only what was said after', r.count('answer') === 1 && talk(r.last('answer')) === 'All right, it is in the garage.'); }
{ const r = room({ live: false }); check('switched off it does nothing at all', r.eng.heard('Travis', 'Hello there.') === null && (r.pass(600000), r.did.length === 0)); }
{ const r = room({ mind: () => ({ say: 'Okay.' }) }); r.say('Tell me about it.'); r.pass(4000); r.eng.cut(); r.eng.hush(); r.pass(600000); check('told to be quiet, it stays quiet', r.count('wake') === 0); }

// ---- Told how to time itself ----
{ const disk = {}, r = room({ disk }); const w = () => r.eng.waitFor('Travis', 0.9), a = w();
  useTool(r.eng, { they_said: 'you_cut_me_off' }, 'Travis'); check('"you interrupted me": longer for now', w() === a + 700); r.pass(31 * 60000); check('for now ends', w() === a);
  useTool(r.eng, { they_said: 'give_me_longer', always: true }, 'Travis'); r.pass(86400000); check('"always give me longer": kept', w() === a + 700 && room({ disk, live: false }).eng.waitFor('Travis', 0.9) === a + 700);
  check('only for the one who said it', r.eng.waitFor('Chris', 0.9) === a); useTool(r.eng, { they_said: 'answer_sooner', always: true }, 'Travis'); check('"you can speak sooner"', w() === a + 200);
  const said = useTool(r.eng, { answer_after_seconds: 2, speak_up_after_seconds: 45, live: false }, 'Travis'); check('numbers and live mode by voice', !r.eng.live && r.eng.settings.silenceMs === 2000 && r.eng.settings.speakUpMs === 45000 && /off/.test(said), said);
  let no = ''; try { useTool(r.eng, { answer_after_seconds: 90 }, 'Travis'); } catch (e) { no = e.message; } check('a number out of reach is refused, with the reason', /0.3 to 10/.test(no) && r.eng.settings.silenceMs === 2000, no); }
{ const r = room({ mind: (w, x, rm) => { if (w === 'answer') rm.eng.wait(300); return { say: 'Take your time.' }; } }); r.say('Give me five minutes to look at this thing.'); r.pass(290000); check('"give me five minutes"', r.count('wake') === 0); r.pass(30000); check('then one look', r.count('wake') === 1); }
{ const r = room({ mind: () => ({ say: 'Okay.', next: '<next after="10"/>' }) }); r.say('That is done.'); r.pass(5500); for (let i = 0; i < 6; i++) { r.eng.sound('Chris'); r.pass(1500); r.eng.soundOver('Chris'); r.pass(300); r.eng.nothing('Chris', { between: true }); r.pass(3000); }
  check('other people talking to each other put off speaking up', r.count('wake') === 0); r.pass(8000); check('until they are done', r.count('wake') === 1 && r.last('wake').x.last === 'Chris'); }
{ const r = room({ mind: () => ({ say: 'A long story.', ms: 20000 }) }); r.say('Tell me a story.'); r.pass(6000); r.eng.sound('Travis'); r.pass(450); r.voice.over = true; r.voice = null; r.eng.cut(); r.eng.soundOver('Travis'); r.eng.nothing('Travis'); r.pass(40000); check('stopped by something that was no words after all: it still gets its chance later', r.count('wake') >= 1); }
// ---- Several people in the room: his name, what follows on from him, and dead spots ----
{ const r = room({ company: true, mind: (w) => (w === 'answer' ? { say: 'Which motor, Chris?', next: '<next after="10"/>' } : { say: 'So, that motor.' }) }), f = (who) => r.eng.follows(who);
  check('with company an unnamed line is not his', f('Travis') === '' && f('Chris') === ''); r.say('James, I was thinking about the', 1500, { who: 'Chris' }); check('the rest of what someone was telling him is', f('Chris') === 'rest' && f('Travis') === '');
  r.pass(9000); check('right after he spoke to someone, theirs may be, nobody else\'s', f('Chris') === 'maybe' && f('Travis') === ''); r.pass(20000); check('not for long', f('Chris') === '');
  check('and he leaves a short quiet alone, whatever the model asked for', r.count('wake') === 0); r.pass(40000); check('a dead spot is his to break', r.count('wake') === 1 && f('Travis') === 'maybe');
  const at = r.did.findLast((d) => d.what === 'wake').x.silentMs; check('of the length that is set', at >= 59000 && at < 62000, `${at} ms`);
  useTool(r.eng, { dead_spot_seconds: 120, follow_up_seconds: 0 }, 'Travis'); r.pass(5000); check('both can be changed by asking', r.eng.settings.deadSpotMs === 120000 && f('Travis') === ''); }
{ const r = room({ company: true, mind: () => ({ say: 'Chris, what dog do you have?' }) }); r.say('James, ask Chris about his dog.'); r.pass(2500); r.voice.over = true; r.voice = null; r.eng.finished(null, { named: ['Chris'] }); r.pass(3000); check('whoever he called by name can answer him too', r.eng.follows('Chris') === 'maybe' && r.eng.follows('Travis') === 'maybe' && r.eng.follows('Draco') === ''); }
{ const r = room({ company: true, mind: () => ({ next: '<next after="user"/>' }) }); r.say('James, never mind.'); r.pass(5000); check('he said nothing: nothing follows on from it', r.eng.follows('Travis') === ''); }
{ const T = { you_cut_me_off: ['You interrupted me.', "I wasn't finished.", "Don't interrupt me.", 'You keep cutting me off. Always give me longer to finish.'], give_me_longer: ['Always give me longer to finish speaking.'], you_waited_too_long: ['You waited too long.'], answer_sooner: ['You can speak sooner.'] };
  check('what people say about its timing is known', Object.entries(T).every(([k, l]) => l.every((x) => toldTiming(x)?.what === k)), Object.entries(T).flatMap(([k, l]) => l.filter((x) => toldTiming(x)?.what !== k)).join(' / ')); check('for good or for now', toldTiming(T.give_me_longer[0]).always && !toldTiming('You interrupted me.').always);
  check('and other talk isn\'t it', !['The doctor gave me longer to pay.', 'I finished the fence.', 'We should wait for the rain to stop.', 'He cut me a deal.', 'Keep talking.'].some((x) => toldTiming(x)));
  const r = room({ mind: () => ({ say: 'Got it, I will wait longer.', next: '<next after="user"/>' }) }), a = r.eng.waitFor('Travis', 0.9); r.say('Always give me longer to finish.'); r.pass(9000); check('a model that only says it will: it is done all the same', r.eng.about('Travis').addedMs === 700 && r.eng.waitFor('Travis', 0.9) === a + 700);
  const r2 = room({ mind: (w, x, rm) => { useTool(rm.eng, { they_said: 'give_me_longer', always: true }, 'Travis'); return { say: 'Done.' }; } }); r2.say('Always give me longer to finish.'); r2.pass(9000); check('one that did it: not twice', r2.eng.about('Travis').addedMs === 700); }
{ const YES = ['Chris, hand me that wrench on the bench.', 'Hey Chris, did you lock the truck?', 'Chris, are you hungry?'], NO = ['Tuesday, probably.', 'Duke, a big brown lab.', 'He is a big brown lab named Duke.', 'Yeah, can you look that up?', 'Okay, what about Friday?', 'James, ask Chris what time it is.', 'Chris has one, James.'];
  check('a line that calls somebody else is not for it', YES.every((x) => toSomebodyElse(x, ['James']) && toSomebodyElse(x, ['James'], ['Chris'])), YES.filter((x) => !toSomebodyElse(x, ['James'])).join(' / ')); check('an answer is', !NO.some((x) => toSomebodyElse(x, ['James']) || toSomebodyElse(x, ['James'], ['Travis', 'Chris'])), NO.filter((x) => toSomebodyElse(x, ['James']) || toSomebodyElse(x, ['James'], ['Travis', 'Chris'])).join(' / ')); }
{ const r = room(); r.eng.sound('Travis'); r.pass(1500); r.eng.soundOver('Travis'); r.pass(500); r.eng.sound('Travis'); r.pass(700);
  r.eng.heard('Travis', 'I have been thinking about the old truck.', { start: r.now() - 2700, end: r.now() - 1200 }); r.pass(3000);
  check('words written out late, while he has already gone on: no answer until he stops', r.count('answer') === 0 && r.eng.state === 'listening', `${r.count('answer')} ${r.eng.state}`);
  r.eng.soundOver('Travis'); r.pass(400); r.eng.heard('Travis', 'and whether to sell it.', { start: r.now() - 3400, end: r.now() - 400 }); r.pass(6000);
  check('then one answer, to all of it', r.count('answer') === 1 && /truck.*sell/.test(talk(r.last('answer'))), talk(r.last('answer'))); }
const total = performance.now(); console.log(failed ? `\n${failed} failed` : `\nAll passed (${Math.round(total)} ms)`); process.exit(failed ? 1 : 0);
