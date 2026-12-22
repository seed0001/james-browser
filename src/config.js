import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import dotenv from 'dotenv';

// Everything read from .env, and where everything is, in one place. Two ways to run:
//   from the project folder: settings, memory and logs are in it; models and engines are in the shared folders beside it.
//   installed: the program folder is never written to. What belongs to the person is in their own %LOCALAPPDATA%\James,
//   the engine and Node come with the app, and there is no model until they choose one.

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RESOURCES = path.dirname(ROOT);
export const INSTALLED = path.basename(RESOURCES) === 'resources';
const env = process.env;
export const HOME_DIR = INSTALLED ? env.JAMES_HOME || path.join(env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'James') : ROOT;
mkdirSync(HOME_DIR, { recursive: true });
export const ENV_FILE = env.ATLAS_ENV || path.join(HOME_DIR, '.env'); // ATLAS_ENV: settings to try things with
dotenv.config({ path: ENV_FILE, quiet: true });

export const DATA_DIR = env.ATLAS_DATA || path.join(HOME_DIR, 'data'); // ATLAS_DATA: a copy to try things on, never his own
export const LOG_DIR = path.join(HOME_DIR, 'logs');
mkdirSync(DATA_DIR, { recursive: true });
mkdirSync(LOG_DIR, { recursive: true });
export const NODE = INSTALLED ? path.join(RESOURCES, 'runtime', 'node.exe') : 'node';
export const PERSONA_FILE = path.join(HOME_DIR, 'persona.md');
if (!existsSync(PERSONA_FILE)) try { copyFileSync(path.join(ROOT, 'persona.default.md'), PERSONA_FILE); } catch {}

const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const list = (v) => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const SHARED = path.resolve(ROOT, '..');
const MODELS_DIR = path.join(INSTALLED ? HOME_DIR : SHARED, 'models');
// Where models are looked for. Installed: the usual places people already have them.
export const MODEL_DIRS = INSTALLED ? [path.join(os.homedir(), 'Downloads'), path.join(os.homedir(), '.lmstudio', 'models'), path.join(os.homedir(), '.cache', 'lm-studio', 'models'), MODELS_DIR] : [MODELS_DIR];
export const DEFAULT_MODEL = INSTALLED ? '' : path.join(MODELS_DIR, 'qwen4', 'Qwen4-35B-A3B-Uncensored-Q4_K_M.gguf');
const MODEL = env.MODEL_PATH || DEFAULT_MODEL;
// The layer numbers below were measured for the default model. Any other one is fitted to the card by the engine
// itself, unless numbers are given for it.
const FIT = path.resolve(MODEL).toLowerCase() !== path.resolve(DEFAULT_MODEL).toLowerCase() && !env.ENGINE_CPU_LAYERS && !env.ENGINE_GPU_LAYERS;
const CONTEXT = Math.max(16384, num(env.ENGINE_CONTEXT, 65536));

export const config = {
  name: env.BOT_NAME || 'James',
  token: env.DISCORD_TOKEN,
  ownerIds: list(env.OWNER_IDS),
  ownerName: env.OWNER_NAME || os.userInfo().username,
  // Text channels where he reads every message for his name; DMs and @mentions are always read.
  chatChannelIds: list(env.CHAT_CHANNEL_IDS),
  dashboardPort: num(env.DASHBOARD_PORT, 4699),
  // Where he thinks when it isn't the model on this PC (MODEL_SOURCE): OpenRouter or NVIDIA's free models, on the owner's
  // own key. Then every line of his goes there. null: on this PC.
  away: ({
    openrouter: { id: 'openrouter', name: 'OpenRouter', key: env.OPENROUTER_API_KEY || '', model: env.OPENROUTER_MODEL || '', url: env.OPENROUTER_URL || 'https://openrouter.ai/api/v1' },
    nvidia: { id: 'nvidia', name: 'NVIDIA', key: env.NVIDIA_API_KEY || '', model: env.NVIDIA_MODEL || '', url: env.NVIDIA_URL || 'https://integrate.api.nvidia.com/v1' },
  })[env.MODEL_SOURCE] ?? null,

  // His pictures (pictures.js): a picture model at OpenRouter, on the same key, wherever he thinks.
  pictures: { key: env.OPENROUTER_API_KEY || '', model: env.OPENROUTER_IMAGE_MODEL || 'bytedance-seed/seedream-5-5', url: env.OPENROUTER_URL || 'https://openrouter.ai/api/v1' },

  engine: {
    dir: env.ENGINE_DIR || (INSTALLED ? path.join(RESOURCES, 'engine') : path.join(SHARED, 'engines', 'llama.cpp-vulkan')),
    model: MODEL, fit: FIT,
    device: env.ENGINE_DEVICE || (INSTALLED ? '' : 'Vulkan0'), // empty: the engine picks the graphics card, or the processor if there is none
    port: num(env.ENGINE_PORT, 4698),
    // Shared by his conversation and the background memory work (two slots). Measured 2026-12-19 on this card, reading
    // 2957 tokens: 98304 with 20 layers in RAM took 9.9 s (the card was overfull), 65536 with 26 took 4.9 s, writing
    // the same 32 tokens a second.
    context: CONTEXT,
    // Expert layers kept in RAM instead of on the 16 GB card (the rest of the model is on the card).
    cpuLayers: num(env.ENGINE_CPU_LAYERS, 26),
    // Instead of a fixed set of experts on the card: this many MiB there for the ones in use, swapped as they change
    // (with ENGINE_CPU_LAYERS=99). ENGINE_LOAD_MODE=none locks the model in RAM, without which this is slower, not
    // faster. 31.8 tokens a second against 27 here, 2026-12-19. Only with layer numbers given: a newly chosen model clears them.
    cacheMib: FIT ? 0 : num(env.ENGINE_CACHE_MIB, 0),
    loadMode: FIT ? '' : env.ENGINE_LOAD_MODE || '',
    // Layers put on the card (99 = all). A dense model bigger than the card needs fewer, the rest run in RAM.
    gpuLayers: num(env.ENGINE_GPU_LAYERS, 99),
    threads: num(env.ENGINE_THREADS, Math.min(6, Math.max(2, Math.floor(os.availableParallelism() / 2)))), // as fast as 8, and leaves the processor room for Laya and memory search
    batch: num(env.ENGINE_BATCH, 2048),
  },

  // The conversation he's reading at any moment, in tokens. Past "most", the oldest part moves out of view (it stays
  // in his memory: the story, the facts, the projects, and every line, searchable) and about "keep" stays word for word.
  // "full": during one answer, where pages he read earlier in it start being put away.
  thread: { most: num(env.THREAD_MOST, Math.min(36000, Math.round(CONTEXT * 0.55))), keep: num(env.THREAD_KEEP, Math.min(8000, Math.round(CONTEXT * 0.12))), full: num(env.THREAD_FULL, Math.min(48000, Math.round(CONTEXT * 0.73))) },

  // Memory search (an embedding model, on the processor; without one he searches by words) and Laya, the decision model
  // (on the processor; only in the project folder).
  embed: { port: num(env.EMBED_PORT, 4697), model: env.EMBED_MODEL_PATH || (INSTALLED ? '' : path.join(MODELS_DIR, 'bge-m3', 'bge-m3-f16.gguf')) },
  // What a line with his name, said while he's answering, means: stop, carry on, steer, or something new. LAYA=off turns it off.
  laya: { on: env.LAYA !== 'off' && !INSTALLED, port: num(env.LAYA_PORT, 4818), dir: path.join(ROOT, 'tools', 'laya') },

  tavily: { apiKey: env.TAVILY_API_KEY, depth: env.TAVILY_DEPTH || 'basic', maxResults: num(env.TAVILY_MAX_RESULTS, 5) },
  fish: { apiKey: env.FISH_API_KEY, voiceId: env.FISH_VOICE_ID, model: env.FISH_TTS_MODEL || 's1' },
  groq: { apiKey: env.GROQ_API_KEY, models: list(env.GROQ_STT_MODELS || 'whisper-large-v3-turbo,whisper-large-v3') },
  whisper: { model: env.WHISPER_MODEL || 'Xenova/whisper-base.en', dir: env.WHISPER_DIR || (INSTALLED ? path.join(RESOURCES, 'hearing') : MODELS_DIR) }, // his hearing on this PC; comes with the app

  voice: {
    silenceMs: num(env.VOICE_SILENCE_MS, 800),
    minMs: num(env.VOICE_MIN_UTTERANCE_MS, 1000),
    overMs: num(env.VOICE_INTERRUPT_MS, 450), // how long the owner's words over him have to last to stop him ("okay, thanks" is about 700)
  },
};

export function persona() {
  try { return readFileSync(PERSONA_FILE, 'utf8').trim().replaceAll('{owner}', config.ownerName); } catch { return ''; }
}

export function checkConfig() {
  const missing = [];
  if (!config.token) missing.push('a Discord token');
  if (!config.ownerIds.length) missing.push('your Discord user ID');
  return missing;
}
