// The vault and staying signed in, on a made-up site and a fresh data folder (never Travis's own). Starts the browser
// twice, because the point is what's still there the second time. Run: npm run try-vault
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const me = fileURLToPath(import.meta.url);
if (!process.versions.electron) {
  const { default: exe } = await import('electron');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'atlas-vault-'));
  let bad = 0;
  for (const round of ['1', '2', '3']) { const r = spawnSync(exe, [me, '--quiet'], { env: { ...process.env, ATLAS_DATA: dir, ROUND: round, JAMES_OFF: '1', SHOTS: process.env.SHOTS ?? '' }, encoding: 'utf8', timeout: 45_000 }); process.stdout.write(r.stdout.replace(/^\s*\n/gm, '')); if (r.status !== 0) { bad++; console.log(`round ${round} ended with ${r.status ?? r.signal}\n${r.stderr.slice(-1500)}`); } }
  rmSync(dir, { recursive: true, force: true });
  console.log(bad ? '\nFailed' : '\nAll passed'); process.exit(bad ? 1 : 0);
}

const { app } = await import('electron');
const M = await import('../browser/main.js');
const round = process.env.ROUND, dir = process.env.ATLAS_DATA, PORT = 47811, at = `http://127.0.0.1:${PORT}`;
const SECRET = 'correct-horse-77', sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : `\n${String(more).slice(0, 900)}`}`); };
const FORM = (bad) => `<title>Sign in</title>${bad ? '<p>Wrong password</p>' : ''}<form method="post" action="/login"><label>Email <input name="email" type="email"></label><label>Password <input name="pw" type="password"></label><button type="button" onclick="pw.type='text'">Show</button><button>Sign in</button></form>`;
const server = createServer((q, r) => {
  const u = new URL(q.url, at), cookies = q.headers.cookie ?? ''; let body = '';
  const page = (html, head = {}, code = 200) => { r.writeHead(code, { 'Content-Type': 'text/html', ...head }); r.end(html); };
  q.on('data', (d) => { body += d; }).on('end', () => {
    const f = new URLSearchParams(body);
    if (u.pathname === '/login' && q.method === 'POST') return f.get('email') === 'travis@test.dev' && f.get('pw') === SECRET ? page('', { Location: '/in', 'Set-Cookie': ['stay=1; Max-Age=99999; Path=/; HttpOnly', 'short=1; Path=/; HttpOnly'] }, 302) : page(FORM(true));
    if (u.pathname === '/in') return page(`<title>Home</title><p>long one ${/stay=1/.test(cookies)}, short one ${/short=1/.test(cookies)}</p>`);
    if (u.pathname === '/step') return page('<title>Sign in</title><form action="/step2"><input name="email" type="email" autocomplete="username"><button>Next</button></form>');
    if (u.pathname === '/step2') return page('<title>Sign in</title><form method="post" action="/login"><input type="hidden" name="email" value="travis@test.dev"><input name="pw" type="password"><button>Log in</button></form>');
    return page(FORM());
  });
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

app.whenReady().then(async () => {
  for (let i = 0; i < 50 && !M.frontTab(); i++) await sleep(100);
  await sleep(1200);
  const { use } = await import('../browser/hands.js'), { offers } = await import('../browser/signins.js'), vault = await import('../browser/vault.js');
  const ask = async (tool, args, owner = true) => (await use(tool, args, { owner }).catch((e) => ({ text: `ERROR ${e.message}` }))).text;
  const num = (t, w) => Number(t.match(new RegExp(`<(\\d+)[^<>]*${w}`))?.[1]);
  const signIn = async (pw) => { const p = await ask('browser_open', { url: at }); await ask('browser_type', { number: num(p, 'Email'), text: 'travis@test.dev' }); return ask('browser_type', { number: num(p, 'Password'), text: pw, enter: true }); };
  const shot = async (name) => { if (!process.env.SHOTS) return; await sleep(500); const { desktopCapturer } = await import('electron'); const w = (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1400, height: 900 } })).find((x) => x.id === M.win.getMediaSourceId()); if (w) writeFileSync(path.join(process.env.SHOTS, `${name}.png`), w.thumbnail.toPNG()); };
  let r;
  if (round === '1') {
    r = await signIn('wrong-one'); await sleep(3000); check('a refused sign-in isn\'t offered', /Wrong password/.test(r) && !offers.length, r);
    r = await signIn(SECRET); await sleep(3000); check('a good sign-in is offered', /long one true, short one true/.test(r) && offers[0]?.user === 'travis@test.dev' && offers[0]?.password === SECRET, `${r}\n${JSON.stringify(offers.map((o) => o.user))}`);
    await shot('offer');
    M.does.offer(offers[0]?.id, 'save'); check('saved', vault.list().length === 1);
    M.does.addLogin('example.com', 'travis', 'another-secret-99');
    const onDisk = readdirSync(path.join(dir, 'browser'), { withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(path.join(dir, 'browser', f.name), 'latin1')).join('');
    check('nothing readable on disk', !/correct-horse|another-secret|travis@test\.dev/.test(onDisk));
    M.does.panel('passwords'); await shot('passwords'); M.does.panel('passwords');
  }
  if (round === '2') {
    r = await ask('browser_open', { url: `${at}/in` }); check('still signed in after closing the browser, both kinds', /long one true, short one true/.test(r), r);
    r = await ask('browser_open', { url: at }); await sleep(800); r = await ask('browser_read', {}); check('the form fills in by itself', /travis@test\.dev/.test(r) && /Password \(filled in\)/.test(r), r);
    r = await ask('browser_click', { number: num(r, 'Show') }); r = await ask('browser_read', {}); check('James can\'t read it even when the page shows it', !r.includes(SECRET) && /filled in/.test(r), r);
    r = await ask('browser_control', { action: 'sign_in' }); check('James signs in with the vault', /form is gone/.test(r) && /long one true/.test(r) && !r.includes(SECRET), r);
    r = await ask('browser_open', { url: `${at}/step` }); r = await ask('browser_control', { action: 'sign_in' }); check('and on a site that asks in two steps', /form is gone/.test(r) && /long one true/.test(r), r);
    r = await ask('browser_control', { action: 'saved_logins' }); check('he can see which sites are saved, not the passwords', /example\.com: travis/.test(r) && !/secret|horse/.test(r), r);
    r = await ask('browser_control', { action: 'saved_logins' }, false); check('someone else can\'t', /only Travis/.test(r), r);
    r = await ask('browser_control', { action: 'sign_in' }, false); check('someone else can\'t have him sign in', /only Travis/.test(r), r);
    r = await ask('browser_open', { url: `http://localhost:${PORT}` }); r = await ask('browser_control', { action: 'sign_in' }); check('a different address for the same page gets nothing', /nothing is saved/.test(r), r);
    writeFileSync(path.join(dir, 'out.csv'), 'name,url,username,password,note\nShop,https://www.shop.test/login,"bo,b","p""w,1",\n'); check('brings in an exported file', vault.bringIn(path.join(dir, 'out.csv')) === 1 && vault.forSite('https://shop.test/x')[0]?.password === 'p"w,1');
    vault.setPassword('open sesame');
  }
  if (round === '3') {
    check('locked at start once it has a password', vault.state().locked && !vault.list().length);
    await ask('browser_open', { url: at }); r = await ask('browser_control', { action: 'sign_in' }); check('James can\'t use it while it\'s locked', /vault is locked/.test(r), r);
    check('the wrong password doesn\'t open it', !vault.unlock('open sesam') && vault.state().locked);
    check('the right one does', vault.unlock('open sesame') && vault.list().length === 3);
    r = await ask('browser_control', { action: 'sign_in' }); check('and then he can sign in', /form is gone/.test(r), r);
  }
  server.close(); server.closeAllConnections();
  app.on('quit', () => { if (failed) app.exit(1); });
  M.does.quit();
}).catch((err) => { console.log(`FAIL ${err.stack}`); app.exit(1); });
