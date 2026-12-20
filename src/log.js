import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

// One line of JSON per event in data/log.jsonl, and a short line on the console.
const FILE = path.join(DATA_DIR, 'log.jsonl');

export function log(type, fields = {}) {
  const entry = { type, time: Date.now(), ...fields };
  try { appendFileSync(FILE, `${JSON.stringify(entry)}\n`); } catch {}
  const text = fields.message ?? fields.text ?? '';
  console.log(`[${new Date().toLocaleTimeString()}] ${type}${text ? `: ${String(text).slice(0, 200)}` : ''}`);
}
