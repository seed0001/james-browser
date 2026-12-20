import { Readable } from 'node:stream';
import { config } from '../config.js';
import { pcm } from './windows-voice.js';

// His voice: Fish Audio, as Ogg Opus, which Discord plays as it is (no converting). With no key for it, the voice that
// comes with Windows, as plain sound (raw: true).

// Returns a stream of audio for one sentence, however long it is.
export async function speak(text, signal) {
  if (!config.fish.apiKey) return Object.assign(Readable.from([await pcm(text)], { objectMode: false }), { raw: true });
  const res = await fetch('https://api.fish.audio/v1/tts', {
    method: 'POST', signal,
    headers: { Authorization: `Bearer ${config.fish.apiKey}`, model: config.fish.model, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, format: 'opus', latency: 'balanced', ...(config.fish.voiceId && { reference_id: config.fish.voiceId }) }),
  });
  if (!res.ok) throw new Error(`Fish Audio answered ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
  const stream = Readable.fromWeb(res.body);
  stream.on('error', () => {}); // a stream cut by "stop talking" just ends that sentence
  return stream;
}
