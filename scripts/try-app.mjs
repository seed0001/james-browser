// The app with James in it, pressed the way Travis presses it: his pages, setup, typing to him, his memory, restarting.
// On a copy of his memory and a settings file with no Discord token, so he never goes online. It borrows the engine if
// James is already running. Run: npm run try-app (SHOTS=<folder> for pictures, MODEL=<part of a name> to change models)
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const me = fileURLToPath(import.meta.url), ROOT = path.resolve(path.dirname(me), '..');
if (!process.versions.electron) {
  const { default: exe } = await import('electron'), { DatabaseSync } = await import('node:sqlite');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'atlas-app-'));
  for (const f of ['history.json', 'memory.json']) try { copyFileSync(path.join(ROOT, 'data', f), path.join(dir, f)); } catch {}
  const db = new DatabaseSync(path.join(ROOT, 'data', 'mind.db'), { readOnly: true }); db.exec(`VACUUM INTO '${path.join(dir, 'mind.db').replace(/\\/g, '/')}'`); db.close();
  writeFileSync(path.join(dir, 'try.env'), '# kept comment\nBOT_NAME=James\nOWNER_NAME=Travis\n');
  if (process.env.DESK) { // a microphone that says one line, then is quiet a while, over and over (Windows' voice)
    const { pcm } = await import('../src/voice/windows-voice.js'), st = await pcm('James, what color is the sky?'), n = st.length / 4, quiet = 48000 * 6, w = Buffer.alloc(44 + (n + quiet) * 2);
    w.write('RIFF', 0); w.writeUInt32LE(36 + (n + quiet) * 2, 4); w.write('WAVEfmt ', 8); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(48000, 24); w.writeUInt32LE(96000, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write('data', 36); w.writeUInt32LE((n + quiet) * 2, 40);
    for (let i = 0; i < n; i++) w.writeInt16LE(st.readInt16LE(i * 4), 44 + i * 2);
    writeFileSync(process.env.DESK_WAV = path.join(dir, 'mic.wav'), w);
  }
  const r = spawnSync(exe, [me, '--quiet'], { env: { ...process.env, ATLAS_DATA: dir, ATLAS_ENV: path.join(dir, 'try.env'), DASHBOARD_PORT: '4799', ATLAS_SLOT: '1', LAYA: 'off' }, encoding: 'utf8', timeout: 112_000 });
  console.log(r.stdout.replace(/^\s*\n/gm, '')); if (r.status !== 0) console.log(`ended with ${r.status ?? r.signal}\n${r.stderr.slice(-2500)}`);
  await new Promise((ok) => setTimeout(ok, 1500));
  try { rmSync(dir, { recursive: true, force: true }); } catch (err) { console.log(`left behind: ${dir} (${err.code})`); }
  console.log(r.status === 0 ? 'All passed' : 'Failed'); process.exit(r.status === 0 ? 0 : 1);
}

const { app, desktopCapturer } = await import('electron');
if (process.env.DESK_WAV) for (const [k, v] of [['use-fake-device-for-media-stream'], ['use-fake-ui-for-media-stream'], ['use-file-for-fake-audio-capture', process.env.DESK_WAV]]) app.commandLine.appendSwitch(k, v);
const M = await import('../browser/main.js'), james = await import('../browser/james.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), envFile = process.env.ATLAS_ENV;
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : `\n${String(more).slice(0, 900)}`}`); };
const ui = (code) => M.win.webContents.executeJavaScript(`(async () => { ${code} })()`, true);
const text = () => ui('return document.getElementById("under").innerText');
const press = (words, n = 0) => ui(`const b = [...document.querySelectorAll('button')].filter((x) => x.textContent.trim() === ${JSON.stringify(words)} && x.checkVisibility())[${n}]; if (!b) return false; b.click(); return true;`);
const until = async (fn, ms = 40_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(250); } return false; };
const shot = async (name) => { if (!process.env.SHOTS) return; await sleep(400); const w = (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1400, height: 900 } })).find((x) => x.id === M.win.getMediaSourceId()); if (w) writeFileSync(path.join(process.env.SHOTS, `app-${name}.png`), w.thumbnail.toPNG()); };

app.whenReady().then(async () => {
  await until(() => M.win && james.run.state !== 'off'); await sleep(1500);
  check('opens on his Discord page when he has no token', /Bot token/.test(await text()), await text()); await shot('setup');
  await press('Live'); check('says he is starting', /starting/.test(await text()) || james.run.state === 'on', await text());
  const t0 = Date.now(), up = await until(() => james.run.state === 'on' || james.run.state === 'failed', 60_000);
  check(`he starts without Discord (${((Date.now() - t0) / 1000).toFixed(0)} s)`, up && james.run.state === 'on', `${james.run.state} ${james.run.note}\n${readFileSync(path.join(ROOT, 'logs', 'james.log'), 'utf8').slice(-800)}`);
  if (james.run.state !== 'on') throw new Error('nothing more can be checked');
  if (process.env.DESK) { // talking to him out loud in the window (DESK=1): the microphone above, his voice played in the page
    await press('Live'); await sleep(800); await ui(`document.getElementById('mic').click()`);
    check('"Talk out loud" switches on', await until(() => ui('return VOICE.on'), 10_000) && (await james.call('GET', '/api/status')).desk, await ui('return JSON.stringify(J.feed.slice(-2))'));
    const t1 = Date.now(); let heard = null;
    await until(async () => { const l = await james.call('GET', '/api/log?after=0'); heard = l.find((e) => e.type === 'turn' && /his app/.test(e.where)); return heard; }, 60_000);
    check(`hears the microphone and answers (${((Date.now() - t1) / 1000).toFixed(0)} s)`, heard, JSON.stringify((await james.call('GET', '/api/log?after=0')).filter((e) => /heard|blip|error|voice/.test(e.type)).slice(-6)));
    if (heard) console.log(`     heard: ${heard.heard}\n     James: ${heard.text}`);
    check('his voice plays in the window', await until(() => ui('return Boolean(VOICE.playing)'), 30_000));
    await shot('talking'); await ui(`document.getElementById('mic').click()`); await sleep(800);
    check('and switches off', !(await ui('return VOICE.on')) && !(await james.call('GET', '/api/status')).desk);
    app.on('quit', () => { if (failed) app.exit(1); }); M.does.quit(); return;
  }
  if (process.env.MODEL) { // the other half, on its own: changing his model from the page (MODEL=part of its name)
    await press('Model'); await sleep(900);
    await ui(`[...document.querySelectorAll('.row.card')].find((r) => r.textContent.includes(${JSON.stringify(process.env.MODEL)})).querySelector('button').click()`);
    const t1 = Date.now(); await until(() => james.run.state !== 'on', 8000); await until(() => james.run.state === 'on' || james.run.state === 'failed', 75_000);
    const s = james.run.state === 'on' ? await james.call('GET', '/api/status') : {};
    check(`he comes back on it (${((Date.now() - t1) / 1000).toFixed(0)} s): ${s.model}`, String(s.model).includes(process.env.MODEL), `${james.run.state} ${james.run.note}`);
    const r = await james.call('POST', '/api/say', { text: 'James, say the word lighthouse and nothing else.' }); console.log(`     he said: ${r.text}`); check('and answers', /lighthouse/i.test(r.text), r.text);
    const st = await james.call('GET', '/api/status'); console.log(`     first sentence ${st.lastFirstSentenceMs} ms, ${st.wordsPerSecond} tokens a second`);
    app.on('quit', () => { if (failed) app.exit(1); }); M.does.quit(); return;
  }
  await press('Live'); await sleep(1500); check('live page says what is missing', /No Discord token/.test(await text()), await text());

  await ui(`const s = document.getElementById('say'); s.value = 'James, say the word lighthouse and nothing else.'; s.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));`);
  check('answers what is typed to him', await until(async () => /James [\s\S]*lighthouse[\s\S]*\d s/i.test((await text()).split('nothing else.').at(-1))), await text()); await shot('live');

  await press('Memory'); await sleep(1200); await shot('facts');
  await ui(`const [a, f] = document.querySelectorAll('.jpage .line input'); a.value = 'Testing'; f.value = 'The lantern room has nine windows.';`); await press('Add'); await sleep(1200);
  check('adds a fact', /nine windows/.test(await text()), await text());
  await press('Edit'); await ui(`document.querySelector('.editing textarea').value = 'The lantern room has ten windows.'`); await press('Save'); await sleep(1200);
  check('changes a fact', /ten windows/.test(await text()) && !/nine windows/.test(await text()), await text());
  await press('Remove'); await press('Click again'); await sleep(1200); check('removes a fact, and it can come back', /Removed[\s\S]*ten windows/.test(await text()), await text());
  await press('Put back'); await sleep(1200); check('puts it back', !/Removed[\s\S]*ten windows/.test(await text()) && /ten windows/.test(await text()), await text());
  await press('Search by meaning'); await sleep(2500); await ui(`const i = document.querySelector('.jpage .line input'); i.value = 'how many windows does the lamp room have'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));`);
  check('finds it by meaning after the change', await until(async () => /ten windows/.test(await text()), 8000), await text());
  await press('Projects'); await sleep(900); await ui(`document.querySelector('.jpage .line input').value = 'Lantern Keep'`); await press('Add'); await sleep(1200);
  check('adds a project', /Lantern Keep/.test(await text()), await text()); await ui(`document.querySelector('details').open = true`); await shot('projects');
  for (const [tab, name] of [['Story', 'story'], ['Everything said', 'lines'], ['In view now', 'talk']]) { await press(tab); await sleep(1200); const t = await text(); check(`shows: ${tab}`, t.length > 400 && !/undefined|\[object/.test(t), t); if (name === 'lines') await shot(name); }

  await press('Persona'); await sleep(900); check('shows his persona', (await ui(`return document.querySelector('textarea.persona').value`)).length > 1000); await shot('persona');
  await press('Model'); await sleep(900); const models = await text(); check('lists the models on this PC, the one in use marked', /Qwen4-35B[\s\S]*In use/.test(models) && /herbalit/i.test(models) && !/bge-m3-f16/.test(models), models); await shot('model');
  await press('Voice and hearing'); await sleep(700); check('voice page', /Fish Audio key[\s\S]*Groq key/.test(await text()), await text()); await shot('voice');

  await press('Discord'); await sleep(900);
  await ui(`const i = [...document.querySelectorAll('.set input')]; i[0].value = 'not.a.real.token'; i[1].value = '123456789012345678';`); await press('Save and restart him');
  check('a bad token is refused and not saved', await until(async () => /isn't valid/.test(await text()), 12_000) && !/not\.a\.real/.test(readFileSync(envFile, 'utf8')), await text());
  await ui(`const i = [...document.querySelectorAll('.set input')]; i[0].value = ''; i[2].value = 'Jimmy';`); await press('Save and restart him');
  check('a new name is saved, the rest of the file kept, and he restarts', await until(() => james.run.state !== 'on', 8000) && await until(() => james.run.state === 'on', 60_000) && /^# kept comment/.test(readFileSync(envFile, 'utf8')) && /BOT_NAME=Jimmy/.test(readFileSync(envFile, 'utf8')), `${james.run.state}\n${readFileSync(envFile, 'utf8')}`);
  await sleep(1500); check('he goes by it at once', (await james.call('GET', '/api/status')).name === 'Jimmy' && await ui(`return document.getElementById('jamestab').textContent`) === 'Jimmy');
  const open = await fetch('http://127.0.0.1:4799/api/memory').then((r) => r.status); check('nothing else on this PC\'s browsers can ask him things', open === 403, open);

  M.does.newTab('https://example.com'); await sleep(2500); check('a normal tab takes the window', !M.inPages()); await shot('tab'); M.does.james(); await sleep(300); check('and his tab brings him back', M.inPages());
  app.on('quit', () => { if (failed) app.exit(1); });
  M.does.quit();
}).catch(async (err) => { console.log(`FAIL ${err.stack}`); await james.stop(); app.exit(1); });
