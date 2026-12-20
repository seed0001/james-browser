// Does he stop when told to, and only then? Real spoken sound (Windows' voice) and noises go through the real call code
// and his real hearing, as Discord's own packets. No Discord, no model, nothing played out loud. Run: npm run try-hush
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const dir = mkdtempSync(path.join(os.tmpdir(), 'james-hush-'));
Object.assign(process.env, { ATLAS_DATA: dir, GROQ_API_KEY: '', FISH_API_KEY: '', BOT_NAME: 'James' });
const { default: OpusScript } = await import('opusscript');
const { hush } = await import('../src/voice/hush.js'), { Call } = await import('../src/voice/call.js'), { loadLocal } = await import('../src/voice/hearing.js'), { pcm } = await import('../src/voice/windows-voice.js');
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${more ? `  (${more})` : ''}`); };

const YES = ['Quiet.', 'Be quiet.', "That's enough.", 'That’s enough, James.', 'James, shut the fuck up.', 'Shut up!', 'Stop.', 'James, stop.', 'Stop talking.', 'Okay, okay, that is enough.', 'Shut the fuck up for a second.', 'Dude, shut up.', 'All right, enough.', 'Jesus Christ, be quiet.', 'Can you be quiet please?', 'James stop. Talking.', 'Hush.'];
const PART = ['James, stop. Look up the weather instead.', "That's enough. I'm on the phone.", "You're rambling, James, shut up."];
const NO = ["That's enough dog food for him.", 'I told him to stop there.', "Don't stop.", 'We need to stop at the store.', 'He never shuts up.', 'It is quiet outside today.', 'Yeah, exactly, keep going.', 'Is that enough?', 'There is enough room in the truck, stop by later.', 'All right.', 'Yeah.', 'James, what is the weather?', 'Huh.', 'Wait, what?', 'The bus stop is closed.', 'Okay.', ''];
check('stop words are known', YES.every((t) => hush(t) === 'only'), YES.filter((t) => hush(t) !== 'only').join(' / '));
check('also with more said after them', PART.every((t) => hush(t) === 'part'), PART.filter((t) => hush(t) !== 'part').join(' / '));
check('ordinary talk is not', NO.every((t) => !hush(t)), NO.filter((t) => hush(t)).join(' / '));

await loadLocal();
const RATE = 192; // bytes in a thousandth of a second, 48 kHz stereo
const noise = (ms, at) => { const b = Buffer.alloc(ms * RATE); for (let i = 0; i < b.length; i += 2) b.writeInt16LE(Math.round(at(i / 4 / 48000) * 20000), i); return b; };
const trim = (b) => { let a = 0, z = b.length; const loud = (i) => Math.abs(b.readInt16LE(i)) > 400; while (a < z - 4 && !loud(a)) a += 4; while (z > a + 4 && !loud(z - 4)) z -= 4; return Buffer.from(b.subarray(a, z)); };
// One stretch of speech, sent the way Discord sends it: 20 ms packets, then nothing.
async function hear(sound, { who = 'me', by = 'words' } = {}) {
  const stream = new EventEmitter(), lines = []; let stoppedAt = 0, on = true;
  const call = Object.create(Call.prototype);
  Object.assign(call, { listening: new Set(), hearingNow: 0, channel: { guild: { members: { cache: new Map() } } }, connection: { receiver: { subscribe: () => stream } }, onLine: (_u, t) => lines.push(t), stoppedBy: (u) => (u === 'me' && on ? by : ''), onStop: () => { on = false; stoppedAt = Date.now(); }, onShort: (_u, t) => lines.push(t) });
  call.hear(who);
  const enc = new OpusScript(48000, 2, OpusScript.Application.AUDIO), packets = [];
  for (let i = 0; i + 3840 <= sound.length; i += 3840) packets.push(Buffer.from(enc.encode(sound.subarray(i, i + 3840), 960)));
  const t0 = Date.now(); for (let i = 0; i < packets.length; i++) { const wait = t0 + i * 20 - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); stream.emit('data', packets[i]); }
  await new Promise((r) => setTimeout(r, 800)); stream.emit('end');
  for (let i = 0; i < 40 && (call.hearingNow || i < 10); i++) await new Promise((r) => setTimeout(r, 100));
  return { stopped: stoppedAt ? stoppedAt - t0 : 0, lines };
}
const say = async (t) => trim(await pcm(t));
// Talking out loud: any words, for long enough.
for (const t of ['Okay, thanks.', "All right, that's cool.", 'Hey, stop talking.', 'Be quiet.', "That's enough.", 'I think the second one was a lot better than what you are telling me right now, so let us go with that.']) { const s = await say(t), r = await hear(s); check(`stops for "${t.slice(0, 50)}"`, r.stopped, `${Math.round(s.length / RATE)} ms of talk, he stopped ${r.stopped} ms after it began`); }
// Working without a sound: only being told to.
for (const t of ['James, stop.', "That's enough."]) check(`calls off quiet work for "${t}"`, (await hear(await say(t), { by: 'order' })).stopped);
for (const t of ['Okay, thanks.', 'I think the second one was better.']) check(`keeps working through "${t}"`, !(await hear(await say(t), { by: 'order' })).stopped);
const rnd = () => Math.random() * 2 - 1;
for (const [n, s] of Object.entries({ 'a cough': noise(350, (t) => rnd() * Math.exp(-t * 9)), 'a click': noise(40, rnd), 'a door': noise(500, (t) => Math.sin(t * 500) * Math.exp(-t * 12) + rnd() * 0.2 * Math.exp(-t * 20)), 'a hum': noise(900, (t) => Math.sin(t * 750) * 0.4), 'typing': noise(1400, (t) => (t % 0.17 < 0.012 ? rnd() : 0)), 'a long cough': noise(1300, (t) => rnd() * Math.exp(-(t % 0.45) * 10)), 'a fan': noise(1500, () => rnd() * 0.1) })) { const r = await hear(s); check(`carries on through ${n}`, !r.stopped); }
check('somebody else can\'t quiet him', !(await hear(await say('Be quiet.'), { who: 'somebody' })).stopped);
try { rmSync(dir, { recursive: true, force: true }); } catch {}
console.log(failed ? `\n${failed} failed` : '\nAll passed'); process.exit(failed ? 1 : 0);
