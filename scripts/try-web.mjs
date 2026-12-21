// What a website finds here, against any other browser: Google's sign-in (by itself and from ChatGPT), sharing the screen,
// the browser's own password box, saving a page. The real browser on an empty data folder, never on screen; the address it
// signs in with doesn't exist. Run: npm run try-web (or with one part: google, chatgpt, here)
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
if (!process.versions.electron) {
  const only = process.argv[2], parts = only ? [only] : ['google', 'chatgpt', 'here'];
  const codes = await Promise.all(parts.map((part) => new Promise((done) => { const dir = mkdtempSync(path.join(os.tmpdir(), 'james-web-')); let out = '';
    const p = spawn(path.resolve('node_modules/electron/dist/electron.exe'), [path.resolve('scripts/try-web.mjs'), '--quiet'], { env: { ...process.env, ATLAS_DATA: dir, JAMES_OFF: '1', PART: part } }); const t = setTimeout(() => { out += '\nFAIL it was stuck after this'; p.kill(); }, 70_000);
    p.stdout.on('data', (d) => { out += d; }); p.on('exit', (code) => { clearTimeout(t); console.log(`== ${part}\n${out.trim() || 'it never got going'}`); try { rmSync(dir, { recursive: true, force: true }); } catch {} done(code); }); })));
  const bad = codes.filter((c) => c !== 0).length; console.log(bad ? `\n${bad} part(s) failed (${codes})` : '\nAll passed'); process.exit(bad ? 1 : 0);
}
const { app, BrowserWindow, dialog, Menu } = await import('electron'), part = process.env.PART, shots = process.env.SHOTS;
await import('./unseen.mjs');
const main = await import('../browser/main.js'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0; const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : `  (${String(more).replace(/\s+/g, ' ').slice(0, 500)})`}`); };
const until = async (fn, ms = 15_000) => { const end = Date.now() + ms; while (Date.now() < end) { const r = await Promise.resolve().then(fn).catch(() => null); if (r) return r; await sleep(150); } return null; };
const js = (wc, code) => wc.executeJavaScript(code, true), text = (wc) => js(wc, 'document.body.innerText');
const shot = async (wc, name) => { if (shots) try { writeFileSync(path.join(shots, `${name}.png`), (await wc.capturePage()).toPNG()); } catch {} }; // (a hidden window often has no picture)
// On Google's page: an address nobody has. A browser Google trusts is told there is no such account.
const BOX = '#identifierId,input[type=email],input[name=identifier]';
async function google(wc, name) {
  const box = await until(() => js(wc, `location.host==='accounts.google.com'&&!!document.querySelector('${BOX}')`), 20_000);
  if (!box) return check(`${name}: Google's sign-in comes up`, false, `${await js(wc, `location.host+' '+[...document.querySelectorAll('input')].map(i=>i.type+'#'+i.id).join()`).catch((e) => e.message)} ${wc.getURL()} ${await text(wc).catch(() => '')}`);
  await sleep(1200); await js(wc, `document.querySelector('${BOX}').focus()`); await wc.insertText('zz-no-such-person-48213377@gmail.com'); await sleep(500); await js(wc, `(document.querySelector('#identifierNext button')??[...document.querySelectorAll('button')].find(b=>/^next$/i.test(b.innerText.trim()))).click()`);
  const said = await until(async () => { const t = await text(wc); return /find (?:this|your) account|find an account|not be secure|sign you in/i.test(t) && t; }, 15_000);
  await shot(wc, name); check(`${name}: Google takes this browser`, said && /find/i.test(said) && !/not be secure/i.test(said), said ?? `${wc.getURL().split('?')[0]} ${await text(wc)}`);
}
app.whenReady().then(async () => {
  await until(() => main.frontTab()); await sleep(300);
  try {
    if (part === 'google') { const tab = main.openTab('https://accounts.google.com/ServiceLogin?hl=en'); await google(tab.wc, 'google'); }
    if (part === 'chatgpt') {
      const tab = main.openTab('https://chatgpt.com/auth/login'); const press = (re) => js(tab.wc, `(()=>{const b=[...document.querySelectorAll('button,a')].find(x=>${re}.test(x.innerText)&&x.checkVisibility());if(!b)return false;b.click();return true})()`);
      let hit = false; for (const end = Date.now() + 35_000; Date.now() < end && !hit;) { hit = await press('/continue with google/i').catch(() => false); if (!hit) { await press('/^log in$/i').catch(() => {}); await sleep(1500); } }
      await shot(tab.wc, 'chatgpt-first'); check('ChatGPT offers "Continue with Google"', hit, `${tab.wc.getURL()} ${await text(tab.wc).catch(() => '')}`);
      if (hit) { const at = await until(() => main.tabs.find((t) => /accounts\.google\.com/.test(t.wc.getURL())), 20_000); await google((at ?? tab).wc, 'from-chatgpt'); }
    }
    if (part === 'here') {
      const server = createServer((q, r) => { r.setHeader('Content-Type', 'text/html'); if (q.url === '/locked' && q.headers.authorization !== `Basic ${Buffer.from('me:let me in').toString('base64')}`) { r.writeHead(401, { 'WWW-Authenticate': 'Basic realm="The shed"' }); return r.end('no'); } r.end(`<title>Here</title><p>${q.url === '/locked' ? 'You are in' : 'A page'}</p>`); });
      await new Promise((r) => server.listen(0, '127.0.0.1', r)); const at = `http://127.0.0.1:${server.address().port}`, box = () => BrowserWindow.getAllWindows().find((w) => w !== main.win && /login\.html/.test(w.webContents.getURL()));
      const tab = main.openTab(`${at}/locked`); let w = await until(box); check('a locked site brings up the password box', w && await until(async () => /The shed/.test(await text(w.webContents))));
      if (w) { await shot(w.webContents, 'login'); await js(w.webContents, `u.value='me';p.value='let me in';f.requestSubmit()`).catch(() => {}); check('and the right password opens it', await until(async () => /You are in/.test(await text(tab.wc)))); check('the box is gone', await until(() => !box())); }
      const two = main.openTab(`${at}/`); await until(async () => /A page/.test(await text(two.wc)));
      // The list of what to share is the browser's own menu (overlay.js): picked there, like a person does.
      let menu = []; const over = () => main.win.contentView.children.find((v) => /overlay\.html$/.test(v.webContents?.getURL() ?? '')).webContents;
      const js2 = async (pick) => { const r = js(two.wc, share); await until(async () => { menu = await js(over(), `[...document.querySelectorAll('.menu .item')].map((b) => b.querySelector('.lbl').textContent)`); return menu.length > 1; }); await js(over(), `[...document.querySelectorAll('.menu .item')].find((b) => ${pick}.test(b.querySelector('.lbl').textContent))?.click()`); return r; };
      const share = `navigator.mediaDevices.getDisplayMedia({video:true}).then(s=>{const n=s.getVideoTracks().length;s.getTracks().forEach(t=>t.stop());return 'shared '+n},e=>'no: '+e.name)`;
      let r = await js2('/./'); check('a page can share the screen that was picked', r === 'shared 1', `${r} ${menu}`); r = await js2('/^Don.t share$/'); check('"Don\'t share" shares nothing', /^no/.test(r), r);
      const file = path.join(process.env.ATLAS_DATA, 'saved.html'); dialog.showSaveDialog = async () => ({ filePath: file }); await main.does.savePage(two.id); check('a page is saved', existsSync(file));
      main.does.source(two.id); check('its source opens', await until(() => main.tabs.some((t) => /^view-source:/.test(t.wc.getURL()))));
      const ua = await js(two.wc, 'navigator.userAgent'); check('it says truthfully what it is', / James\/[\d.]+$/.test(ua) && !/Electron/.test(ua), ua);
    }
  } catch (err) { check('no errors', false, err.stack); }
  setTimeout(() => app.exit(failed ? 1 : 0), 100);
});
