// The finished program, the way somebody who has just installed it meets it: an empty profile, no keys, no Node on the
// path, no model chosen. Pressed through its own window. Run: npm run try-installed [James.exe] (MODEL=<a .gguf file>)
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EXE = path.resolve(process.argv[2] ?? 'dist/win-unpacked/James.exe'), HOME = mkdtempSync(path.join(os.tmpdir(), 'james-new-')), PORT = 9377;
const MODEL = process.env.MODEL || 'C:\\Bots\\models\\qwen4\\Qwen4-35B-A3B-Uncensored-Q4_K_M.gguf';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : `\n${String(more).slice(0, 700)}`}`); };
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return true; } catch {} await sleep(250); } return false; };
const newest = (dir) => { let m = 0; for (const f of readdirSync(dir, { withFileTypes: true, recursive: true })) if (f.isFile()) m = Math.max(m, statSync(path.join(f.parentPath, f.name)).mtimeMs); return m; };

const W = process.env.SystemRoot, env = { SystemRoot: W, windir: W, PATH: `${W}\\System32;${W};${W}\\System32\\WindowsPowerShell\\v1.0`, PATHEXT: process.env.PATHEXT, ComSpec: process.env.ComSpec, TEMP: process.env.TEMP, TMP: process.env.TMP, USERPROFILE: process.env.USERPROFILE, USERNAME: process.env.USERNAME, LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: process.env.APPDATA, JAMES_HOME: HOME, DASHBOARD_PORT: '4799', ENGINE_PORT: '4798', EMBED_PORT: '4797' };
const started = Date.now(), app = spawn(EXE, [`--remote-debugging-port=${PORT}`], { env, stdio: 'ignore' });
let ws, id = 0; const asks = new Map();
const ui = (code) => new Promise((ok, no) => { const n = ++id; asks.set(n, (r) => (r.result?.exceptionDetails ? no(new Error(r.result.exceptionDetails.exception?.description)) : ok(r.result?.result?.value))); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true } })); });
const text = () => ui('return document.getElementById("under").innerText');
const press = (t) => ui(`const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(t)} && x.checkVisibility()); if (!b) return false; b.click(); return true;`);
const shot = async (name) => { if (!process.env.SHOTS) return; await sleep(400); const n = ++id; const r = await new Promise((ok) => { asks.set(n, ok); ws.send(JSON.stringify({ id: n, method: 'Page.captureScreenshot', params: {} })); }); if (r.result?.data) writeFileSync(path.join(process.env.SHOTS, `new-${name}.png`), Buffer.from(r.result.data, 'base64')); };
try {
  let page; await until(async () => { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((p) => /ui\/index\.html/.test(p.url)); return page; }, 20_000);
  check(`opens (${Date.now() - started} ms)`, page); ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); ws.onmessage = (m) => { const r = JSON.parse(m.data); asks.get(r.id)?.(r); asks.delete(r.id); };
  await until(async () => /Choose the model/.test(await text()), 8000);
  check('starts by asking for a model, nothing chosen', /Choose the model/.test(await text()) && !/In use/.test(await text()) && /No model chosen/.test(await text()), await text()); await shot('first');
  await press('Live'); await sleep(300); check('says what he needs on the live page', /needs a model/.test(await text()), await text());
  await press('Voice and hearing'); await sleep(500); check('no key is needed for voice or hearing', (await text()).match(/optional/g)?.length === 2, await text()); await shot('voice');
  const heard = await ui(`const r = await window.browser.james('sample'); return r.error ?? r.value.slice(0, 22) + r.value.length;`); check('has a voice with no key', /^data:audio\/wav/.test(heard) && Number(heard.slice(22)) > 100_000, heard);
  await press('Model'); await sleep(400);
  const t0 = Date.now(); console.log(`     ${await ui(`return await saveAll(null, { MODEL_PATH: ${JSON.stringify(MODEL)} })`)}`);
  const up = await until(() => ui(`return S.run.state === 'on' || S.run.state === 'failed'`), 60_000), state = await ui('return S.run.state + " " + S.run.note');
  check(`starts on the model chosen (${((Date.now() - t0) / 1000).toFixed(0)} s)`, up && /^on/.test(state), state + (existsSync(path.join(HOME, 'logs', 'james.log')) ? readFileSync(path.join(HOME, 'logs', 'james.log'), 'utf8').slice(-600) : ''));
  if (!/^on/.test(state)) throw new Error('nothing more can be checked');
  const api = (m, w, b) => ui(`return await api(${JSON.stringify(m)}, ${JSON.stringify(w)}, ${JSON.stringify(b)})`);
  const r = await api('POST', '/api/say', { text: 'James, say the word lighthouse and nothing else.' }); check('answers', /lighthouse/i.test(r.text), r.text);
  const s = await api('GET', '/api/status'); console.log(`     first sentence ${s.lastFirstSentenceMs} ms, ${s.wordsPerSecond} tokens a second`);
  await api('POST', '/api/memory', { do: 'fact_add', about: 'Lantern', fact: 'The lantern room has ten windows.' });
  const f = await api('GET', '/api/memory/find?about=lantern%20windows'); check('finds things in his memory by words', f.some((h) => /ten windows/.test(h.text)), JSON.stringify(f));
  const p = await api('GET', '/api/persona'); check('comes with a persona, with nobody\'s name in it', /\{owner\}/.test(p.text) && !/travis/i.test(p.text), p.text.slice(0, 300));
  spawnSync(EXE, ['https://example.com/'], { env, timeout: 8000 });
  check('opens a link another program hands it', await until(() => ui(`return S.tabs.some((t) => t.url === 'https://example.com/' && t.title === 'Example Domain') && S.panel === ''`), 10_000), await ui('return JSON.stringify(S.tabs)')); await shot('link');
  const h = await ui(`return JSON.stringify(await window.browser.ask('history', ''))`); check('history carries their own name', h.includes(`"by":"${os.userInfo().username}"`), h);
  const agent = (await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json())['User-Agent']; console.log(`     sites see: ${agent}`);
  const log = readFileSync(path.join(HOME, 'data', 'log.jsonl'), 'utf8').split('\n').filter((l) => /"type":"error"/.test(l)); check('no errors in his log', !log.length, log.join('\n'));
  check('his hearing loaded', /local Whisper ready/.test(readFileSync(path.join(HOME, 'logs', 'james.log'), 'utf8')), readFileSync(path.join(HOME, 'logs', 'james.log'), 'utf8'));
  check('keeps their things in their own folder', ['.env', 'persona.md', 'data', 'logs'].every((x) => existsSync(path.join(HOME, x)))); check('writes nothing into the program folder', newest(path.dirname(EXE)) < started);
  ui(`window.browser.do('quit')`).catch(() => {});
} catch (err) { check(err.message, false, err.stack); app.kill(); }
check('closes completely', await until(() => app.exitCode !== null, 15_000)); await sleep(800);
const left = spawnSync('powershell.exe', ['-NoProfile', '-Command', `Get-Process | Where-Object { $_.Path -like '${path.dirname(EXE)}\\*' } | ForEach-Object { $_.Path }`], { encoding: 'utf8' }).stdout.trim(); check('leaves nothing running', !left, left);
try { rmSync(HOME, { recursive: true, force: true }); } catch (err) { console.log(`left behind: ${HOME} (${err.code})`); }
console.log(failed ? 'Failed' : 'All passed'); process.exit(failed ? 1 : 0);
