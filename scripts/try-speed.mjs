// How fast his model reads and writes with given engine settings, without starting him. No window, its own port, and the
// engine is closed at the end. Run: node scripts/try-speed.mjs name -- engine settings...   (James must be closed.)
import { spawn } from 'node:child_process';
import { closeSync, openSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../src/config.js';
const at = process.argv.indexOf('--'), name = process.argv[2], extra = process.argv.slice(at + 1), e = config.engine, port = 4798, url = `http://127.0.0.1:${port}`;
const up = (u) => fetch(u, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok).catch(() => false), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (await up(`http://127.0.0.1:${e.port}/health`)) { console.log('James is running: not measured'); process.exit(2); }
const file = path.join(os.tmpdir(), `james-speed-${name}.log`), out = openSync(file, 'w');
const child = spawn(path.join(e.dir, 'llama-server.exe'), ['-m', e.model, '--host', '127.0.0.1', '--port', String(port), '-dev', 'Vulkan0', '-ngl', '99', '-fit', 'off', '-t', String(e.threads), '-ub', String(e.batch), '-b', String(e.batch), '-np', '2', '-kvu', '-c', String(e.context), '--jinja', ...extra], { cwd: e.dir, windowsHide: true, stdio: ['ignore', out, out], env: { ...process.env, GGML_OP_OFFLOAD_MIN_BATCH: '512' } });
closeSync(out); let gone = false; child.on('exit', () => { gone = true; }); process.on('exit', () => child.kill());
const t0 = Date.now(); while (!gone && Date.now() - t0 < 100_000 && !await up(`${url}/health`)) await sleep(300);
if (gone || !await up(`${url}/health`)) { console.log(`${name}: didn't start\n${readFileSync(file, 'utf8').split('\n').filter((l) => /error|fail|memory/i.test(l)).slice(-6).join('\n')}`); process.exit(1); }
console.log(`${name}: ready in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
const system = `${readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.slice(1)), '..', 'persona.default.md'), 'utf8')}\n\n${readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.slice(1)), '..', 'WORK-LOG.md'), 'utf8').slice(0, 7000)}`;
const messages = [{ role: 'system', content: system }], writes = [];
for (const q of ['Hey James, what is there to do around Gardendale, Alabama on a weekend?', 'Tell me how a steam engine works, start to finish.', 'What do you make of people who build their own robots at home?', 'Give me a short story about a dog that finds a radio.']) {
  messages.push({ role: 'user', content: q });
  const r = await fetch(`${url}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, max_tokens: 200, temperature: 0.7, seed: 7, chat_template_kwargs: { enable_thinking: false } }) }).then((x) => x.json());
  if (r.error) { console.log(r.error); break; }
  messages.push({ role: 'assistant', content: r.choices[0].message.content }); const t = r.timings; writes.push(t);
  console.log(`  read ${t.prompt_n} in ${(t.prompt_ms / 1000).toFixed(2)} s, wrote ${t.predicted_n} at ${t.predicted_per_second.toFixed(1)} a second`);
}
const n = writes.reduce((s, t) => s + t.predicted_n, 0), ms = writes.reduce((s, t) => s + t.predicted_ms, 0);
console.log(`${name}: ${(n / ms * 1000).toFixed(1)} tokens a second overall. Last answer: ${messages.at(-1).content.slice(0, 90).replace(/\n/g, ' ')}`);
console.log(readFileSync(file, 'utf8').split('\n').filter((l) => /buffer size|moe.?cache/i.test(l)).map((l) => `  ${l.slice(0, 190)}`).slice(0, 14).join('\n'));
process.exit(0);
