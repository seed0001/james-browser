// Works the browser the way James does, on a fresh data folder (never Travis's own): a test page served here, then
// real sites. No model and no Discord. Run: npm run try-browser (add "here" to skip the real sites).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
process.env.ATLAS_DATA = mkdtempSync(path.join(os.tmpdir(), 'atlas-browser-'));
process.env.JAMES_OFF = '1'; // the browser alone
const { use } = await import('../src/browser.js');
// The browser is started here with its window hidden, so nothing comes up on the screen.
const open = (...more) => spawn(path.resolve('node_modules/electron/dist/electron.exe'), [path.resolve('scripts/unseen.mjs'), ...more], { env: process.env, stdio: 'ignore' });
open('--quiet');
for (let i = 0; i < 75 && !existsSync(path.join(process.env.ATLAS_DATA, 'browser', 'control.json')); i++) await new Promise((r) => setTimeout(r, 200));

let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok && !process.env.LOUD ? '' : `\n${String(more).slice(0, 1500)}`}`); };
const me = { owner: true }, guest = { owner: false };
const run = async (tool, args = {}, who = me) => { const t = Date.now(); const r = await use(tool, args, who).catch((err) => ({ text: `ERROR ${err.message}` })); run.ms = Date.now() - t; return r.text; };
const control = (action, value, who) => run('browser_control', { action, value }, who);
const num = (text, words) => Number(text.match(new RegExp(`<(\\d+)[^<>]*${words}`, 'i'))?.[1]);

const PAGE = `<!doctype html><title>Test page</title><nav><a href="/two">Second page</a> <a href="/two" target="_blank">Opens beside</a></nav>
<main><h1>Lighthouse</h1><p>The lamp is blue. ${'Filler words for length. '.repeat(20)}</p>
<form action="/said"><label>Your name <input name="who"></label><select name="size" aria-label="Size"><option>Small</option><option>Large</option></select><label><input type="checkbox" name="ok"> Agree</label><button>Send it</button></form>
<button onclick="document.getElementById('o').textContent='The button worked'">Press me</button><p id="o"></p>
<div contenteditable aria-label="Notes">old note</div><input type="password" aria-label="Secret" value="hunter2">
<div style="display:none">HIDDEN WORDS</div><div id="sh"></div><a href="/file.bin" download>The file</a>
<p id="k"></p><iframe src="/frame" width="300" height="100"></iframe>
${Array.from({ length: 120 }, (_, i) => `<p>Paragraph ${i} of the long part, with a fair number of words in it to fill the page up.</p>`).join('')}<p>The needle is here.</p></main>
<script>const s=document.getElementById('sh').attachShadow({mode:'open'});s.innerHTML='<button>Shadow button</button>';s.querySelector('button').onclick=()=>{document.getElementById('o').textContent='Shadow pressed'};
addEventListener('keydown',e=>{document.getElementById('k').textContent='Key pressed: '+e.key+' trusted '+e.isTrusted});</script>`;
const server = createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/file.bin') { r.writeHead(200, { 'Content-Disposition': 'attachment; filename="atlas-browser-test.bin"' }); return r.end('x'.repeat(5000)); }
  if (u.pathname === '/missing') { r.writeHead(404, { 'Content-Type': 'text/html' }); return r.end('<p>Not here</p>'); }
  r.writeHead(200, { 'Content-Type': 'text/html' });
  r.end(u.pathname === '/3d' ? `<title>3D</title><canvas id="c"></canvas><p id="r">no 3D</p><script>const g=c.getContext('webgl2');if(g){const e=g.getExtension('WEBGL_debug_renderer_info');g.clearColor(0,1,0,1);g.clear(g.COLOR_BUFFER_BIT);const p=new Uint8Array(4);g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,p);r.textContent=(p[1]===255?'WebGL 2 works':'WebGL 2 drew nothing')+' on '+g.getParameter(e?e.UNMASKED_RENDERER_WEBGL:g.RENDERER)+', WebGPU '+('gpu' in navigator?'there':'not there')}</script>` : u.pathname === '/two' ? '<title>Two</title><p>This is page two.</p>' : u.pathname === '/frame' ? '<p>Words inside the frame, enough of them to count.</p><button>Frame button</button>' : u.pathname === '/said' ? `<title>Said</title><p>Got: ${u.search}</p>` : PAGE);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const at = `http://127.0.0.1:${server.address().port}`;

try {
  let p = await run('browser_open', { url: at });
  console.log(`opened the browser and a page in ${run.ms} ms`);
  if (/didn't open|isn't installed/.test(p)) { console.log(p); process.exit(1); }
  check('reads the page, main part first, with numbers', /Part 1 of/.test(p) && p.indexOf('Lighthouse') > 0 && num(p, 'Press me'), p);
  check('hidden words and passwords stay out', !/HIDDEN WORDS|hunter2/.test(p), p);
  check('sees into shadow parts', num(p, 'Shadow button'), p);
  let r = await run('browser_click', { number: num(p, 'Press me') }); check('a click shows only what changed', /The button worked/.test(r) && r.length < 600, r); console.log(`a click took ${run.ms} ms`);
  r = await run('browser_click', { number: num(p, 'Shadow button') }); check('clicks inside shadow parts', /Shadow pressed/.test(r), r);
  r = await run('browser_type', { number: num(p, 'Notes'), text: 'a new note' }); check('writes in an editable box', /a new note/.test(r) || /a new note/.test(await run('browser_read', { find: 'a new note' })), r);
  r = await run('browser_type', { number: num(p, 'Size'), text: 'Large' }); check('picks from a choice', /"Large"/.test(r), r);
  r = await run('browser_click', { number: num(p, 'checkbox') }); check('ticks a box', /\(on\)/.test(r), r);
  r = await control('press_key', 'x'); if (/Key pressed: x trusted true/.test(r)) check('presses a real key', true); else console.log('--   pressing a key: not checked, a hidden window has no keyboard');
  r = await run('browser_read', { find: 'needle' }); check('finds words on the page', /The needle is here/.test(r) && r.length < 900, r);
  r = await run('browser_read', { part: 2 }); check('reads the next part', /Part 2 of/.test(r), r);
  let all = ''; for (let i = 1; i <= 6; i++) all += await run('browser_read', { part: i }); check('reads a frame inside the page', /Words inside the frame/.test(all), all.slice(-1200));
  r = await run('browser_click', { number: num(all, 'Frame button') }); check('clicks inside a frame', !/ERROR/.test(r), r);
  r = await run('browser_type', { number: num(p, 'Your name'), text: 'Travis B', enter: true }); check('fills in a form and Enter sends it', /Got: \?who=Travis\+B&size=Large&ok=on/.test(r), r);
  r = await run('browser_click', { number: num(p, 'Press me') }); check('an old number is refused, not misused', /isn't on the page any more/.test(r), r);
  r = await run('browser_click', { number: num(all, 'Second page') }); check('a link from a page he left still works', /page two/.test(r), r); await control('back');
  p = await control('back'); check('back', /Lighthouse/.test(p), p);
  r = await control('forward'); check('forward', /Got:/.test(r), r);
  p = await control('back'); p += await run('browser_read', { part: 6 }) + await run('browser_read', { part: 5 });
  r = await run('browser_click', { number: num(p, 'Opens beside') }); check('follows a link into a new tab', /page two/.test(r), r);
  r = await control('list_tabs'); check('two tabs', (r.match(/^\d+:/gm) ?? []).length === 2, r);
  const first = r.match(/^(\d+): Test page/m)?.[1];
  r = await control('switch_tab', first); check('switches tabs', /Lighthouse/.test(r), r);
  r = await control('bookmark'); check('bookmarks', /Bookmarked/.test(r), r); r = await control('bookmarks'); check('lists bookmarks', /Test page/.test(r), r);
  r = await control('history', 'two'); check('searches the history', /James: Two/.test(r), r);
  r = await control('zoom', '150'); check('zooms', /150%/.test(r), r); await control('zoom', '100');
  p = ''; for (let i = 1; i <= 2; i++) p += await run('browser_read', { part: i });
  r = await control('download', String(num(p, 'The file'))); check('downloads', /atlas-browser-test/.test(r), r);
  const file = (await control('downloads')).match(/, ([A-Z]:\\.*atlas-browser-test.*\.bin)/)?.[1]; if (file) rmSync(file, { force: true });
  r = await run('browser_open', { url: `${at}/3d` }); check('3D pages (WebGL 2) run, on the graphics card', /WebGL 2 works/.test(r) && !/SwiftShader|Basic Render/i.test(r), r); console.log(`3D: ${r.match(/WebGL 2 works.*/)?.[0]}`);
  r = await run('browser_open', { url: `${at}/missing` }); check('says when a page is an error', /error 404/.test(r), r);
  r = await run('browser_open', { url: 'http://127.0.0.1:9' }); check('says when a page doesn\'t load', /didn't load/.test(r), r);
  r = await run('browser_open', { url: at }, guest); check('someone else can\'t reach this PC', /only Travis/i.test(r), r);
  r = await control('history', '', guest); check('someone else can\'t see the history', /only Travis/i.test(r), r);
  r = await control('list_tabs', '', guest); check('someone else can\'t see the tabs', !/Test page/.test(r), r);
  if (process.argv[2] !== 'here') {
    p = await run('browser_search', { query: 'James Webb telescope latest discovery' }); console.log(`Google took ${run.ms} ms`); check('Google', /google\.com\/search/.test(p) && (p.match(/<\d+:/g) ?? []).length > 5, p); console.log(p.slice(0, 1800));
    const link = [...p.matchAll(/<(\d+): ([^>]*https?:[^>]*)>/g)].map((m) => m[1])[0]; // a web result shows its address; Google's own links do not
    if (link) { r = await run('browser_click', { number: Number(link) }); console.log(`following the first result took ${run.ms} ms`); check('follows a result', !/google\.com\/search/.test(r.split('\n')[1]), r); console.log(r.slice(0, 900)); }
    p = await run('browser_open', { url: 'en.wikipedia.org' }, guest); check('someone else can still research', /Wikipedia/.test(p), p);
    r = await run('browser_type', { number: num(p, 'field: Search Wikipedia'), text: 'Lighthouse of Alexandria', enter: true }, guest); check('searches on a site', /Alexandria/.test(r.split('\n')[0]), r);
    r = await run('browser_open', { url: 'https://arxiv.org/pdf/1706.03762' }); check('reads a PDF', /Attention/.test(r) && /Page 1 of the PDF/.test(r), r);
    r = await run('browser_open', { url: 'https://news.ycombinator.com' }); check('reads a news site', (r.match(/<\d+:/g) ?? []).length > 20, r); console.log(`Hacker News took ${run.ms} ms`);
  }
  // Nothing on this PC is his to read or open, even on the owner's word, even when the owner has it on screen.
  const secret = path.join(process.env.ATLAS_DATA, 'secret.html'); writeFileSync(secret, '<title>Private</title><p>MARIGOLD</p><a href="file:///C:/">All of C</a>');
  const no = (r) => /on this PC, not on the web/.test(r) && !/MARIGOLD/.test(r);
  for (const u of [`file:///${secret.replace(/\\/g, '/')}`, secret, 'view-source:file:///C:/Windows/win.ini', 'file:///C:/']) { r = await run('browser_open', { url: u }); check(`can't open ${u.slice(0, 24)}`, no(r), r); r = await control('new_tab', u); check('nor in a new tab', no(r), r); }
  open(secret); let t; for (let i = 0; i < 25 && !t; i++) { await new Promise((ok) => setTimeout(ok, 300)); t = (await control('list_tabs')).match(/^(\d+): Private/m)?.[1]; }
  check('(the owner has a file open)', t, await control('list_tabs'));
  r = await control('owner_tab'); check('can\'t read it off the screen', no(r), r);
  r = await control('switch_tab', t); check('can\'t switch to it', no(r), r);
  r = await run('browser_read'); check('can\'t read it after trying', !/MARIGOLD/.test(r), r);
  r = await control('open_download', '1'); check('can\'t open a downloaded file', /no control called/.test(r), r);
} finally {
  if (!process.env.KEEP) try { process.kill(JSON.parse(readFileSync(path.join(process.env.ATLAS_DATA, 'browser', 'control.json'), 'utf8')).pid); } catch {}
  server.close(); server.closeAllConnections();
}
console.log(failed ? `\n${failed} failed` : '\nAll passed');
if (process.env.KEEP) console.log(process.env.ATLAS_DATA); else { await new Promise((r) => setTimeout(r, 2500)); try { rmSync(process.env.ATLAS_DATA, { recursive: true, force: true }); } catch {} }
process.exit(failed ? 1 : 0);
