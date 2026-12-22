// His pictures, end to end, without OpenRouter, his key or his own data: a stand-in picture model on this PC, a fresh
// data folder, the browser with its window never on screen. Made, kept, shown, changed, and put on a post two ways
// (a file picker out of sight behind a button, and a page that only takes a paste). Run: npm run try-picture
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'james-picture-'));
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : `\n${String(more).slice(0, 1200)}`}`); };
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const asked = [];
const PAGE = `<!doctype html><title>Post box</title><main><h1>Write a post</h1>
<div contenteditable="true" aria-label="What is happening" id="t"></div>
<button id="b" aria-label="Add photos">Add photos</button><input type="file" id="f" accept="image/jpeg,image/png,image/webp" style="display:none">
<p id="o">No picture yet.</p><button>Post</button></main>
<script>b.onclick=()=>f.click();f.onchange=()=>{const x=f.files[0];const r=new FileReader();r.onload=()=>{o.textContent='Got '+x.name+' '+x.type+' '+x.size+' bytes, starts '+new Uint8Array(r.result)[1]};r.readAsArrayBuffer(x)}</script>`;
const PASTE = `<!doctype html><title>Paste box</title><main><h1>Only pasting works here</h1><div contenteditable="true" aria-label="Message" id="t"></div><p id="o">No picture yet.</p></main>
<script>t.addEventListener('paste',e=>{const x=e.clipboardData.files[0];if(x){e.preventDefault();o.textContent='Pasted '+x.name+' '+x.type+' '+x.size+' bytes'}})</script>`;
const server = createServer((q, r) => {
  if (q.method === 'POST' && q.url === '/api/v1/images') {
    let b = ''; q.on('data', (d) => { b += d; }).on('end', () => {
      asked.push({ key: q.headers.authorization, ...JSON.parse(b) });
      r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ created: 1, data: [{ b64_json: PNG, media_type: 'image/png' }], usage: { cost: 0.02 } }));
    }); return;
  }
  r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(q.url === '/paste' ? PASTE : PAGE);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const at = `http://127.0.0.1:${server.address().port}`;

Object.assign(process.env, { ATLAS_DATA: dir, ATLAS_ENV: path.join(dir, 'none.env'), JAMES_OFF: '1', OPENROUTER_API_KEY: 'made-up-key', OPENROUTER_URL: `${at}/api/v1`, OPENROUTER_IMAGE_MODEL: '' });
const browser = await import('../src/browser.js'), pictures = await import('../src/pictures.js');
spawn(path.resolve('node_modules/electron/dist/electron.exe'), [path.resolve('scripts/unseen.mjs'), '--quiet'], { env: process.env, stdio: 'ignore' });
const CONTROL = path.join(dir, 'browser', 'control.json');
for (let i = 0; i < 100 && !existsSync(CONTROL); i++) await new Promise((r) => setTimeout(r, 200));

const sent = [], me = { owner: true, who: 'Owner', where: 'a check', pictures: sent };
const pic = (args) => pictures.use('picture', args, me).catch((err) => `ERROR ${err.message}`);
const web = (tool, args) => browser.use(tool, args, me).then((r) => r.text, (err) => `ERROR ${err.message}`);
const num = (text, words) => Number(text.match(new RegExp(`<(\\d+)[^<>]*${words}`, 'i'))?.[1]);
try {
  const c = JSON.parse(readFileSync(CONTROL, 'utf8'));
  let r = await pic({ action: 'make', prompt: 'a lighthouse at dusk, navy and teal', shape: 'portrait' });
  const files = () => readdirSync(path.join(dir, 'pictures')).filter((f) => /\.png$/.test(f));
  check('makes a picture and keeps it in his own folder', /Made: picture 1 \(cost \$0\.020\)/.test(r) && files().length === 1 && readFileSync(path.join(dir, 'pictures', files()[0])).subarray(1, 4).toString() === 'PNG', r);
  check('asked the picture model the right way, with the key', asked[0]?.model === 'bytedance-seed/seedream-5-5' && asked[0].prompt.startsWith('a lighthouse') && asked[0].aspect_ratio === '4:5' && asked[0].key === 'Bearer made-up-key' && !asked[0].input_references, JSON.stringify(asked[0]));
  check('it is put on screen in a tab of its own', /on screen in a tab/.test(r), r);
  check('a text channel would get it with his answer', sent.length === 1 && existsSync(sent[0].file) && sent[0].name === 'picture-1.png', JSON.stringify(sent));
  const shown = await fetch(`http://127.0.0.1:${c.port}/picture/${files()[0]}`);
  check('the tab can load it', shown.status === 200 && shown.headers.get('content-type') === 'image/png' && Buffer.from(await shown.arrayBuffer()).toString('base64') === PNG, shown.status);
  const others = await Promise.all(['/picture/1-0000000000000000.png', '/picture/..%2Fbrowser%2Fcontrol.json', '/picture/../browser/control.json', '/browser/control.json'].map((u) => fetch(`http://127.0.0.1:${c.port}${u}`).then((x) => x.status)));
  check('nothing else can be loaded that way', others.every((s) => s === 404 || s === 403), others.join(' '));

  let p = await web('browser_open', { url: at });
  check('the post page hides its file picker behind a button', num(p, 'Add photos') && !/file picker/.test(p), p);
  r = await pic({ action: 'attach', number: num(p, 'Add photos') });
  check('puts the picture on the post through the hidden picker', /file picker/.test(r) && /Got picture-1\.png image\/png 70 bytes, starts 80/.test(r), r);
  await web('browser_open', { url: at });
  r = await pic({ action: 'attach' });
  check('finds the picker by itself when given no number', /Got picture-1\.png/.test(r), r);
  p = await web('browser_open', { url: `${at}/paste` });
  r = await pic({ action: 'attach', number: num(p, 'Message') });
  check('pastes it where a page has no picker', /pasted onto the field/.test(r) && /Pasted picture-1\.png image\/png 70 bytes/.test(r), r);
  const tabs = await web('browser_control', { action: 'list_tabs' });
  check('his working tab stayed his, the picture has its own', /Paste box[^\n]*you are in this one/.test(tabs) && /\/picture\//.test(tabs), tabs);

  r = await pic({ action: 'edit', picture: 1, prompt: 'make the sky darker' });
  check('changes a picture into a new one, sending the old one along', /Picture 1 changed; the new one is picture 2/.test(r) && asked[1]?.input_references?.[0]?.image_url?.url === `data:image/png;base64,${PNG}` && files().length === 2, `${r}\n${JSON.stringify(asked[1]).slice(0, 300)}`);
  r = await pic({ action: 'list' });
  check('lists them', /Picture 1: a lighthouse/.test(r) && /Picture 2 \(picture 1, changed\): make the sky darker/.test(r), r);
  r = await pic({ action: 'show', picture: 9 });
  check('says so when there is no such picture', /there is no picture 9; there are: 1, 2/.test(r), r);
} finally {
  try { process.kill(JSON.parse(readFileSync(CONTROL, 'utf8')).pid); } catch {}
  server.close(); server.closeAllConnections();
}
console.log(failed ? `\n${failed} failed` : '\nAll passed');
await new Promise((r) => setTimeout(r, 2500)); try { rmSync(dir, { recursive: true, force: true }); } catch {}
process.exit(failed ? 1 : 0);
