// Live checks of the services Atlas uses, all at once: the browser, his voice, and both of his ears (Groq and the
// local Whisper), the ears fed the voice's own audio. Run: npm run check. The model and Discord are checked by starting him.
import { execFileSync } from 'node:child_process';
import { config } from '../src/config.js';
import { use } from '../src/browser.js';
import { speak } from '../src/voice/speech.js';
import { transcribe, loadLocal, toMono16k } from '../src/voice/hearing.js';

const LINE = 'The quick brown fox jumps over the lazy dog near the river bank.';
const time = async (name, fn) => {
  const t0 = Date.now();
  try { const r = await fn(); console.log(`OK   ${name} (${Date.now() - t0} ms): ${String(r).replace(/\s+/g, ' ').slice(0, 160)}`); return r; }
  catch (err) { console.log(`FAIL ${name} (${Date.now() - t0} ms): ${err.message}`); return null; }
};

const [, ogg] = await Promise.all([
  time('browser', async () => (await use('browser_search', { query: 'current weather in Austin Texas' }, { owner: true })).text),
  time('voice (Fish)', async () => {
    const chunks = [];
    for await (const c of await speak(LINE)) chunks.push(c);
    return Buffer.concat(chunks);
  }).then((b) => { if (b) console.log(`     ${b.length} bytes of Ogg Opus`); return b; }),
]);

if (ogg) {
  // Decoded the way Discord's audio arrives: 48 kHz stereo 16-bit.
  const pcm = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-f', 's16le', '-ar', '48000', '-ac', '2', 'pipe:1'], { input: ogg, maxBuffer: 64 * 1024 * 1024 });
  await time('hearing (Groq)', () => transcribe(pcm));
  await time('hearing (local Whisper)', async () => { const asr = await loadLocal(); return (await asr(toMono16k(pcm))).text; });
}
console.log(`model file: ${config.engine.model}\nengine: ${config.engine.dir}`);
process.exit(0);
