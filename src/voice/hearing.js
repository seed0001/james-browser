import { config } from '../config.js';
import { log } from '../log.js';

// His ears: Whisper on this PC, with no key and no internet. With a Groq key, Groq's bigger Whisper first (in the cloud),
// each model in turn when one is rate limited, and the one on this PC when Groq can't.

const RATE = 16000;
const restUntil = new Map(); // Groq model -> time it can be tried again

// 48 kHz stereo 16-bit PCM (what Discord's Opus decodes to) -> 16 kHz mono float samples.
export function toMono16k(pcm) {
  const frames = Math.floor(pcm.length / 4);
  const out = new Float32Array(Math.floor(frames / 3));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let k = 0; k < 3; k++) {
      const f = (i * 3 + k) * 4;
      sum += pcm.readInt16LE(f) + pcm.readInt16LE(f + 2);
    }
    out[i] = sum / 6 / 32768;
  }
  return out;
}

export function wav(samples) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2);
  return buf;
}

async function groq(audio, model) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/wav' }), 'speech.wav');
  form.append('model', model);
  form.append('response_format', 'json');
  form.append('temperature', '0');
  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${config.groq.apiKey}` }, body: form });
  if (res.status === 429) {
    const body = await res.text().catch(() => '');
    const m = body.match(/try again in (?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?/i);
    const wait = m ? ((Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0)) * 1000 : 60_000;
    restUntil.set(model, Date.now() + Math.max(wait, 5000));
    throw new Error(`${model} is rate limited`);
  }
  if (!res.ok) throw new Error(`Groq ${model} answered ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
  return String((await res.json()).text ?? '').trim();
}

let local = null;
export function loadLocal() {
  local ??= (async () => {
    const t0 = Date.now();
    const { pipeline, env } = await import('@huggingface/transformers');
    env.cacheDir = config.whisper.dir;
    env.localModelPath = config.whisper.dir;
    env.allowRemoteModels = false; // only the copy in the shared models folder, never a download mid-call
    const asr = await pipeline('automatic-speech-recognition', config.whisper.model, { device: 'cpu' });
    log('hearing', { message: `local Whisper ready in ${((Date.now() - t0) / 1000).toFixed(1)}s` });
    return asr;
  })();
  local.catch(() => { local = null; });
  return local;
}

// How long the person actually spoke: 48 kHz stereo 16-bit PCM, counted from the first voiced 20 ms frame to the
// last, ignoring leading/trailing silence. Blips and noise under two seconds never reach transcription.
export function speechDurationMs(pcm, threshold) { const { from, to } = speechSpan(pcm, threshold); return to - from; }
// Where in it the talk is, in thousandths of a second.
export function speechSpan(pcm, threshold = 0.012) {
  const totalFrames = Math.floor(pcm.length / 4);
  if (!totalFrames) return { from: 0, to: 0 };
  const frameFrames = 960; // 20 ms at 48 kHz
  let first = -1, last = -1;
  for (let start = 0; start < totalFrames; start += frameFrames) {
    const end = Math.min(start + frameFrames, totalFrames);
    let sum = 0, n = 0;
    for (let f = start; f < end; f++) {
      const v = (pcm.readInt16LE(f * 4) + pcm.readInt16LE(f * 4 + 2)) / 65536;
      sum += v * v;
      n++;
    }
    if (n && Math.sqrt(sum / n) >= threshold) {
      if (first < 0) first = start;
      last = end;
    }
  }
  return first < 0 ? { from: 0, to: 0 } : { from: first / 48, to: last / 48 };
}

// The same for something short said while he's talking, to see if it tells him to stop. Always on this PC: quick, and it
// uses up nothing.
export async function transcribeShort(pcm) {
  const asr = await loadLocal();
  return clean((await asr(toMono16k(pcm)))?.text ?? '');
}

// Words in one stretch of speech, or '' for none.
export async function transcribe(pcm, minMs = config.voice.minMs) {
  if (speechDurationMs(pcm) < minMs) return '';
  const samples = toMono16k(pcm);
  if (config.groq.apiKey) {
    for (const model of config.groq.models) {
      if ((restUntil.get(model) ?? 0) > Date.now()) continue;
      try { return clean(await groq(wav(samples), model)); } catch (err) { log('error', { where: 'hearing', message: err.message }); }
    }
  }
  const asr = await loadLocal();
  const out = await asr(samples);
  return clean(out?.text ?? '');
}

// Whisper's stock lines for silence and noise are not speech, and neither is anything with no real word in it.
const STOCK = /^(?:thank(?:s| you)(?: (?:so|very) much| a lot)?(?: for (?:watching|listening|joining(?: us)?))?|you|bye(?:-bye)?|good ?bye|good luck|see (?:you|ya)(?: (?:next time|soon))?|(?:please )?(?:like and )?subscribe(?: to (?:my|the|this) channel)?|(?:music|applause|laughter|silence|inaudible|blank[ _]audio|no speech))$/i;
const BRACKETS = /\[[^\]]*\]|\([^)]*\)|[♪♫♬*_~`]/g;
const EDGES = /^[\s.,!?;:'"“”\-–—]+|[\s.,!?;:'"“”\-–—]+$/g;
const FILLERS = new Set(`um umm ummm uhm uh uhh uhhh hmm hmmm hm mm mmm mhm mhmm ah ahh eh ehh oh ohh ooh huh ha hah haha heh hehe er erm hmph shh shhh psst tsk tsks brr brrr zzz`.split(' '));

function hasRealWord(text) {
  for (const token of text.toLowerCase().match(/[a-z]+(?:'[a-z]+)*/g) ?? []) {
    const word = token.replace(/'s$/, '');
    if (word.length < 2 || FILLERS.has(token) || FILLERS.has(word)) continue;
    if (!/[aeiouy]/.test(word) || /(.)\1\1/.test(word)) continue;
    return true;
  }
  return false;
}

export function clean(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const bare = t.replace(BRACKETS, ' ').replace(/\s+/g, ' ').replace(EDGES, '').trim();
  if (!bare || STOCK.test(bare) || !hasRealWord(bare)) return '';
  return t;
}
