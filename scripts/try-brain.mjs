// Tries his brain without Discord, voice or web search, on a COPY of his memory (never his own):
// what gets saved by itself, how fast he answers, what he can find again, and being stopped. Run: npm run try-brain
import { cpSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const dir = mkdtempSync(path.join(os.tmpdir(), 'atlas-try-'));
for (const f of ['history.json', 'memory.json', 'log.jsonl']) try { cpSync(new URL(`../data/${f}`, import.meta.url), path.join(dir, f)); } catch {}
process.env.ATLAS_DATA = dir; process.env.TAVILY_API_KEY = '';
const [{ config }, store, history, meaning, engine, brain, keeper, thread] = await Promise.all(['config', 'store', 'history', 'meaning', 'engine', 'brain', 'keeper', 'thread'].map((m) => import(`../src/${m}.js`)));
const say = (...a) => console.log('\n##', ...a);
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${more ? ` | ${more}` : ''}`); };
const turns = () => readFileSync(path.join(dir, 'log.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const ask = async (text, extra = {}) => { const t = Date.now(); const r = await brain.answer({ who: 'Travis', where: 'voice call in General', text, owner: true, onSentence: () => {}, ...extra }); const e = turns().findLast((x) => x.type === 'turn'); console.log(`\nTravis: ${text}\n${config.name} (${e.firstSentenceMs} ms to first sentence, recall ${e.recallMs} ms, ${Date.now() - t} ms in all): ${r}`); return { r, e }; };
export { dir, config, store, history, meaning, engine, brain, keeper, thread, say, check, ask, turns };
const only = process.argv[2];
try {
  const n = store.bringIn(config.name); history.number(store.linesAfter(0, 1e6)); meaning.load();
  check('his conversation so far came into memory', n > 300 && store.facts().length === 2, `${n} lines`);
  await Promise.all([meaning.start().then(() => meaning.catchUp()), engine.start()]);
  await brain.warm();
  if (!only || only === 'keep') {
    say('memory by itself: the whole of last night'); const t = Date.now(); let passes = 0;
    while (await keeper.pass()) passes++;
    console.log(`${passes} passes in ${((Date.now() - t) / 1000).toFixed(0)} s`);
    for (const f of store.facts()) console.log(`fact ${f.id} [${f.kind}] ${f.about}: ${f.fact}`);
    for (const p of store.projects()) console.log(store.projectText(store.project(p.name)));
    for (const e of store.episodes(50)) console.log(`story: ${e.summary}`);
    check('facts were saved without him choosing', store.facts().length > 2);
    await brain.refresh('try');
  }
  if (!only || only === 'talk') {
    say('speed: forty room lines, then a line to him');
    for (let i = 0; i < 40; i++) { brain.heardInRoom(i % 2 ? 'Chris' : 'Travis', `And the next part of the page says something about plan number ${i}, which costs a bit more than the last one.`); await new Promise((r) => setTimeout(r, 60)); }
    await new Promise((r) => setTimeout(r, 2500));
    const { e } = await ask('James, you still with me?'); check('answers quickly after a lot of room talk', e.firstSentenceMs < 1500, `${e.firstSentenceMs} ms`);
    await ask('James, what kind of dog do I have, and how much do I feed him?');
    const pr = await ask('James, remember that the new project is called Lighthouse. It is a map of every computer in my house that lights up when one of them is thinking.'); 
    await ask('James, for Lighthouse we are going with dark blue and the first thing to do is draw the house.');
    await keeper.pass(); while (await keeper.pass()) {}
    const p = store.projects().map((x) => store.projectText(store.project(x.name))).join('\n'); console.log(p); check('the project was written down by itself', /lighthouse/i.test(p));
    say('shortening the conversation'); await brain.refresh('try'); const l = await ask('James, where are we at on Lighthouse?'); check('knows the project after shortening', /blue|house/i.test(l.r));
  }
  if (!only || only === 'laya') {
    say('Laya, beside the model'); const laya = await import('../src/laya.js'); await laya.start(); check('Laya loaded', laya.isReady());
    await ask("James, I'm thinking about what to feed my dog.");
    for (const [line, want] of [['Shut the fuck up for a second.', 'stop'], ['Yeah, exactly, keep going.', 'keep_going'], ['It is the second folder, not the first one.', 'guide']]) { const got = await laya.whileBusy('talking, answering "look through my project folders"', 'Travis', line); check(`while he works: ${line}`, got === want, got ?? 'not sure'); }
    const busy = brain.answer({ who: 'Travis', where: 'voice call in General', text: 'James, tell me a long story.', owner: true, onSentence: () => {}, signal: AbortSignal.timeout(6000) });
    await new Promise((r) => setTimeout(r, 1500)); const t2 = Date.now(); const stopIt = await laya.whileBusy('telling a story', 'Travis', 'All right, stop talking.'); check('stopped mid-answer', stopIt === 'stop', stopIt); console.log(`while he's writing: ${Date.now() - t2} ms`); await busy; laya.stop();
  }
  if (!only || only === 'project') {
    say('a project he knows'); store.updateProject({ name: 'Project Lighthouse', goal: 'A map of every computer in the house that lights up when one is thinking', state: 'The house is drawn in dark blue; the lights are not wired up.', next: 'Wire the lights to the bridge nodes.' });
    const a = await ask('James, where are we at on Lighthouse?'); check('answers from the record', /light|wire|bridge/i.test(a.r) && a.e.firstSentenceMs < 2000, `${a.e.firstSentenceMs} ms`);
    const b = await ask("James, remember that Chris's birthday is on March third."); check('remembering takes no tool trip', b.e.firstSentenceMs < 2000, `${b.e.firstSentenceMs} ms`);
    store.setMeta('kept_to', store.lastLine() - 2); await keeper.pass(); check('and it was saved', store.facts().some((f) => /march/i.test(f.fact)), store.facts()[0]?.fact);
  }
  if (!only || only === 'stop') {
    say('being stopped');
    const ctrl = new AbortController(); setTimeout(() => ctrl.abort(), 1500); await ask('James, count from one to three hundred out loud, one number per line.', { signal: ctrl.signal });
    const after = await ask('James, you there?'); check('answers after being stopped', after.r.length > 0);
  }
} catch (err) { failed++; console.log('FAILED', err.stack); } finally { keeper.stop(); meaning.stop(); engine.stop(); console.log(`\n${failed ? `${failed} FAILED` : 'ALL OK'}\ncopy used: ${dir}`); setTimeout(() => process.exit(failed ? 1 : 0), 1500); }
