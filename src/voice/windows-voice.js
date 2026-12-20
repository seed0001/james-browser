import { spawn } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

// The voice he has without any key: the one that comes with Windows. Kept running, so a sentence doesn't wait for it to
// start; answers come back in the order they were asked for.
const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'windows-voice.ps1');
let child = null, waiting = [];

function start() {
  if (child) return;
  const me = child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', FILE], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const over = (why) => { if (child !== me) return; child = null; const left = waiting; waiting = []; for (const w of left) w.no(new Error(why)); };
  me.on('error', (err) => over(`Windows' voice didn't start: ${err.message}`));
  me.on('close', () => over('Windows\' voice stopped'));
  me.stdin.on('error', () => {});
  createInterface({ input: me.stdout }).on('line', (l) => { const w = waiting.shift(); if (!w) return; if (l.startsWith('!')) w.no(new Error(l.slice(1))); else w.ok(Buffer.from(l, 'base64')); });
}
// 48 kHz stereo 16-bit PCM for some words.
export function pcm(text) {
  start();
  return new Promise((ok, no) => { waiting.push({ ok, no }); child.stdin.write(`${Buffer.from(String(text), 'utf8').toString('base64')}\n`); });
}
