// Extensions, the record (analytics), the web of sites and James's own page, in the real window on a fresh data folder
// (never the owner's). It goes to the real Chrome Web Store and puts two real extensions in. No model, no Discord.
// Run: npm run try-extras   (pictures are written to the folder it prints)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const me = fileURLToPath(import.meta.url);
if (!process.versions.electron) {
  const { default: exe } = await import('electron');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'atlas-extras-')), out = process.env.LOOK_OUT || path.join(dir, 'pictures');
  // A few months of made-up browsing, so there is something to draw.
  mkdirSync(path.join(dir, 'browser'), { recursive: true });
  const hosts = ['github.com', 'www.youtube.com', 'news.ycombinator.com', 'en.wikipedia.org', 'www.reddit.com', 'openrouter.ai', 'huggingface.co', 'www.amazon.com', 'mail.google.com', 'docs.python.org', 'stackoverflow.com', 'www.npmjs.com', 'railway.com', 'discord.com', 'www.nasa.gov', 'threejs.org', 'www.ebay.com', 'arxiv.org', 'www.weather.gov', 'www.paypal.com', 'fish.audio', 'store.steampowered.com', 'www.theverge.com', 'electronjs.org', 'www.imdb.com', 'maps.google.com', 'www.instructables.com', 'openai.com', 'www.bbc.com', 'itch.io'];
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const lines = []; let at = Date.now() - 95 * 864e5, host = 0;
  while (at < Date.now() - 3600_000) { if (rnd() < 0.35) host = Math.floor(rnd() ** 1.7 * hosts.length); const p = Math.floor(rnd() ** 2 * 26); lines.push(JSON.stringify({ url: `https://${hosts[host]}/${p ? `page-${p}` : ''}`, title: p ? `Page ${p} of ${hosts[host]}` : hosts[host], at: Math.round(at), by: rnd() < 0.2 ? 'James' : 'Owner' })); at += rnd() < 0.12 ? rnd() * 40 * 3600_000 : rnd() * 9 * 60_000; }
  writeFileSync(path.join(dir, 'browser', 'history.jsonl'), `${lines.join('\n')}\n`);
  const r = spawnSync(exe, [me, '--quiet'], { env: { ...process.env, ATLAS_DATA: dir, JAMES_OFF: '1', LOOK_OUT: out }, stdio: 'inherit', timeout: 150_000 });
  console.log(`Pictures: ${out}`);
  process.exit(r.status ?? 1);
}

const { app, BrowserWindow, powerMonitor } = await import('electron');
powerMonitor.getSystemIdleTime = () => 0; // nobody may be at the PC while this runs
const away = (w) => { w.setSkipTaskbar(true); w.setPosition(-6000, 40); };
for (const name of ['focus', 'moveTop', 'maximize', 'restore']) BrowserWindow.prototype[name] = () => {};
const showInactive = BrowserWindow.prototype.showInactive;
BrowserWindow.prototype.show = BrowserWindow.prototype.showInactive = function () { away(this); showInactive.call(this); away(this); };
BrowserWindow.prototype.isFocused = () => true; // it stands for the owner being there
app.on('browser-window-created', (_e, w) => away(w));
const OUT = process.env.LOOK_OUT; mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 10_000) => { const end = Date.now() + ms; for (;;) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; if (Date.now() > end) return null; await sleep(150); } };
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : `\n     ${String(more).slice(0, 800)}`}`); };
const PAGE = (q) => `<title>${q.url === '/' ? 'Front page' : `Page ${q.url.split('?')[0]}`}</title><body style="height:3000px;font:20px sans-serif"><h1>Hello ${q.url}</h1><a id=a href="/two">two</a> <a id=b href="/three">three</a> <a id=c href="http://other.localhost:${server.address().port}/far">far</a> <a id=d target=_blank href="/new">new tab</a><input id=t>`;
const server = createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(PAGE(q)); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const site = `http://first.localhost:${server.address().port}`;

const main = await import('../browser/main.js');
const extensions = await import('../browser/extensions.js'), record = await import('../browser/record.js'), data = await import('../browser/data.js'), looks = await import('../browser/looks.js');
app.whenReady().then(() => setTimeout(() => test().catch((err) => { console.error(err); app.exit(1); }), 0));
async function test() {
  await until(() => main.win && main.tabs.length, 20_000);
  const { win, does } = main; win.setContentSize(1440, 900);
  const errors = []; win.webContents.on('console-message', (e) => { const l = e.level ?? e; if (l === 'error' || l === 3) errors.push(e.message); });
  const over = () => win.contentView.children.find((v) => /overlay\.html$/.test(v.webContents?.getURL() ?? ''))?.webContents;
  const js = (c) => win.webContents.executeJavaScript(c), shot = async (name, wc = win.webContents) => { const img = await Promise.race([wc.capturePage(), sleep(4000)]); if (img && !img.isEmpty()) writeFileSync(path.join(OUT, `${name}.png`), img.toPNG()); };
  await sleep(1500);

  // ---- the record ----
  const front = () => main.frontTab(), click = async (id) => { const u = front().url; await front().wc.executeJavaScript(`document.getElementById('${id}').click()`, true); await until(() => main.frontTab().url !== u); await sleep(500); };
  does.go(`${site}/`, main.tabs[0].id); does.front(main.tabs[0].id); await until(() => front().title === 'Front page'); await sleep(2200);
  front().wc.sendInputEvent({ type: 'mouseDown', x: 300, y: 300, button: 'left', clickCount: 1 }); front().wc.sendInputEvent({ type: 'mouseUp', x: 300, y: 300, button: 'left', clickCount: 1 });
  front().wc.sendInputEvent({ type: 'mouseWheel', x: 300, y: 300, deltaX: 0, deltaY: -240 }); front().wc.sendInputEvent({ type: 'keyDown', keyCode: 'A' }); front().wc.sendInputEvent({ type: 'keyUp', keyCode: 'A' }); await sleep(1200);
  await click('a'); await click('b'); await click('c'); await click('d');
  does.go(`${site}/secret?token=abc123&q=fine`); await until(() => /secret/.test(front().url)); await sleep(2500);
  const w = record.web(), one = w.sites.find((s) => s.id.startsWith('first.localhost')), far = w.sites.find((s) => s.id.startsWith('other.localhost'));
  check('each page of a site is a dot of its own', one?.pages.length >= 4, JSON.stringify(one?.pages.map((p) => p.id)));
  check('pages have their titles', one?.pages.some((p) => p.title === 'Page /two'), JSON.stringify(one?.pages));
  check('a link to another site is a line', far && w.links.some((l) => l.a === one.id && l.b === far.id), JSON.stringify(w.links.slice(-4)));
  check('page led to page', w.pageLinks.some((l) => l.a.endsWith('/two') && l.b.endsWith('/three')), JSON.stringify(w.pageLinks.slice(-6)));
  check('the history from before is in it', w.sites.length > 25);
  const st = record.stats(1);
  check('time on pages counted', st.now.ms >= 2000 && st.now.ms < 60_000, st.now.ms); check('a click, a key and the wheel counted', st.now.clicks >= 1 && st.now.keys >= 1 && st.now.wheel > 0, JSON.stringify(st.now));
  check('page weight and speed taken', st.now.reqs > 0 && st.now.words > 0, JSON.stringify(st.now));
  const raw = () => readFileSync(path.join(data.DIR, 'activity.jsonl'), 'utf8');
  check('no sign-in part of an address is kept', !raw().includes('abc123') && raw().includes('q=fine'));
  check('the trail is there', st.holes.some((h) => h.steps >= 4), JSON.stringify(st.holes.map((h) => h.steps)));
  const gone = data.history('/three')[0]; does.forget(gone.url, gone.at); check('out of the history is out of here', !record.web().pageLinks.some((l) => l.b.endsWith('/three')) && !raw().includes('/three","title'), raw().split('\n').filter((l) => l.includes('/three')).join('\n'));

  // ---- the pages ----
  does.panel('web'); await sleep(2500); await shot('web');
  await js(`theWeb.to('github.com')`); await sleep(700); await shot('web-site'); check('a site opens its card', await js(`document.querySelector('.webcard h2 span')?.textContent`) === 'github.com');
  does.panel('analytics'); await sleep(1200); await shot('analytics'); await js(`document.getElementById('under').scrollTop = 800`); await sleep(300); await shot('analytics-2'); await js(`document.getElementById('under').scrollTop = 1900`); await sleep(300); await shot('analytics-3');
  does.james(); await sleep(1800); await shot('home'); await js(`document.querySelector('.jpage').scrollTop = 900`); await sleep(300); await shot('home-2');
  await js(`(() => { const i = document.querySelector('#h-pad > input'); i.value = 'Milk'; i.onkeydown({ key: 'Enter' }); })()`); await sleep(500); check('the notepad takes a line', record.notes().some((n) => n.text === 'Milk') && await js(`document.getElementById('padlist').textContent.includes('Milk')`));
  const { use } = await import('../browser/hands.js'), as = (t, a, owner = true) => use(t, a, { owner, signal: AbortSignal.timeout(20_000) }).then((r) => r.text, (e) => `NO: ${e.message}`);
  await as('browser_record', { action: 'write', value: 'From him' }); await sleep(500); check('he writes on it too', await js(`document.getElementById('padlist').textContent.includes('From him')`));
  check('he can be asked about the browsing', /visits to/.test(await as('browser_record', { action: 'browsing', value: '30' }))); check('nobody else can', /^NO/.test(await as('browser_record', { action: 'browsing' }, false)) && /^NO/.test(await as('browser_extensions', { action: 'list' }, false)));
  const dark = looks.state().themes.find((t) => t.mode === 'dark') ?? looks.state().themes.at(-1); looks.does.pick(dark.id); await sleep(1500); await js(`document.querySelector('.jpage').scrollTop = 0`); await sleep(200); await shot('home-dark'); does.panel('web'); await sleep(1500); await shot('web-dark');

  // ---- extensions, from the real store ----
  if (process.env.TRY_SW) (await import('electron')).session.fromPartition('persist:main').serviceWorkers.on('console-message', (_e, m) => console.log('SW', m.level, m.message.slice(0, 200)));
  const DR = 'eimadpbcbfnmbkopoojfekhnkhdbieeh', cardUp = () => over()?.executeJavaScript(`document.querySelector('.install')?.textContent ?? ''`);
  const press = (text) => over().executeJavaScript(`[...document.querySelectorAll('.install button')].find((b) => b.textContent === ${JSON.stringify(text)})?.click()`);
  const tab = does.openAt(`https://chromewebstore.google.com/detail/dark-reader/${DR}`) ?? main.frontTab();
  const pressStore = () => tab.wc.executeJavaScript(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /^Add to /.test(x.textContent.trim())); if (!b || b.disabled) return ''; b.click(); return b.textContent; })()`, true);
  const found = await until(pressStore, 20_000); if (!found) { await shot('store', tab.wc); check('the store\'s own button is there', false, await tab.wc.executeJavaScript(`[...document.querySelectorAll('button')].map((b) => b.textContent).join(' | ')`)); }
  else {
    check('the store\'s own button asks first', /Add Dark Reader/.test(await until(cardUp, 15_000) ?? ''), await cardUp()); await sleep(200); await shot('card', over());
    await over().executeJavaScript('window.browser.close()'); await sleep(1500); check('closing the card is a no', !extensions.list().length, JSON.stringify(extensions.list()));
    does.reload(); await sleep(1500); await until(pressStore, 20_000); await until(cardUp, 15_000); await press('Add it'); await sleep(300); check('a fast click isn\'t a yes', !extensions.list().length); await sleep(900); await press('Add it');
    check('after a yes it\'s in', await until(() => extensions.list().find((x) => x.id === DR && x.on), 20_000), JSON.stringify(extensions.list()));
  }
  check('James asking puts up the same card', /is being asked on screen/.test(await as('browser_extensions', { action: 'add', value: 'ddkjiahejlhfcafbddmgiahcphecmpfh' }))); await until(cardUp); await sleep(900); await press('Add it');
  check('and that one\'s in', await until(() => extensions.list().find((x) => /uBlock/.test(x.name)), 20_000), JSON.stringify(extensions.list()));
  await sleep(2500); check('no part of either failed', extensions.list().every((x) => !x.problem), JSON.stringify(extensions.list().map((x) => [x.name, x.problem])));
  check('both have a button', await until(async () => await js(`document.querySelectorAll('#exts .ext img').length`) === 2), await js(`document.getElementById('exts').innerHTML.slice(0, 300)`));
  if (extensions.list().some((x) => x.id === DR)) {
    does.openAt(`${site}/dark`); const page = main.frontTab(); check('Dark Reader darkens a page', await until(() => page.wc.executeJavaScript(`(() => { const c = getComputedStyle(document.documentElement).backgroundColor.match(/\\d+/g); return c && c[3] !== '0' && Number(c[0]) < 90; })()`), 8000), await page.wc.executeJavaScript('getComputedStyle(document.documentElement).backgroundColor'));
    does.extPress(DR, { x: 1200, y: 50, width: 30, height: 30 }); const pop = await until(() => BrowserWindow.getAllWindows().find((x) => x !== win && x.webContents.getURL().includes(DR)), 6000); await sleep(1500); check('its button opens its popup', pop && (await pop.webContents.executeJavaScript('document.body.innerText')).length > 20); if (pop && !pop.isDestroyed()) { await shot('popup', pop.webContents); pop.destroy(); }
  }
  does.panel('extensions'); await sleep(800); await shot('extensions');
  const ub = extensions.list().find((x) => /uBlock/.test(x.name)); if (ub) { await does.extOn(ub.id, false); check('off takes its button away', await until(async () => await js(`document.querySelectorAll('#exts .ext').length`) === 1)); await does.extOn(ub.id, true); await does.extRemove(ub.id); await sleep(500); check('removed is gone from the disk', !existsSync(path.join(data.DIR, 'extensions', ub.id)) && !extensions.find('ublock')); }
  check('no errors in the window', !errors.length, errors.join('\n'));
  console.log(failed ? `${failed} failed` : 'All passed'); app.exit(failed ? 1 : 0);
}
