// The look, checked in the real window on a fresh data folder (never the owner's): every theme on every surface
// (new tab, a panel, James's pages, the Look page, a page that didn't load, a site), pictures of each put together
// into one sheet per surface, how well each theme's words read, no errors from the window, and James's look tool,
// opening a theme file, time of day, tabs down the left, the menus and the toasts. No model, no Discord.
// Run: npm run try-look   (the sheets are written to the folder it prints)
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const me = fileURLToPath(import.meta.url);
if (!process.versions.electron) {
  const { default: exe } = await import('electron');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'atlas-look-')), out = process.env.LOOK_OUT || path.join(dir, 'pictures');
  const r = spawnSync(exe, [me, '--quiet'], { env: { ...process.env, ATLAS_DATA: dir, JAMES_OFF: '1', LOOK_OUT: out }, stdio: 'inherit', timeout: 240_000 });
  process.exit(r.status ?? 1);
}

const { app, BrowserWindow } = await import('electron');
// A hidden window can't be photographed: this one is shown, but far off the screen and out of the taskbar.
const away = (w) => { w.setSkipTaskbar(true); w.setPosition(-6000, 40); };
for (const name of ['focus', 'moveTop', 'maximize', 'restore']) BrowserWindow.prototype[name] = () => {};
const showInactive = BrowserWindow.prototype.showInactive;
BrowserWindow.prototype.show = BrowserWindow.prototype.showInactive = function () { away(this); showInactive.call(this); away(this); };
app.on('browser-window-created', (_e, w) => away(w));
const OUT = process.env.LOOK_OUT; mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : `\n     ${String(more).slice(0, 800)}`}`); };

const server = createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<title>A test site</title><h1 style="font:40px sans-serif">A test site</h1><p>Words on a page.</p>'); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const site = `http://127.0.0.1:${server.address().port}/`;

const main = await import('../browser/main.js');
const looks = await import('../browser/looks.js');
// Electron is only ready once this file has loaded: the checks run after that.
app.whenReady().then(() => setTimeout(() => test().catch((err) => { console.error(err); app.exit(1); }), 0));
async function test() {
for (let i = 0; i < 150 && !(main.win && main.tabs.length); i++) await sleep(100);
const win = main.win;
win.setContentSize(1280, 800);
const errors = [];
const listen = (wc, who) => wc.on('console-message', (e) => { const level = e.level ?? e; if (level === 'error' || level === 3) errors.push(`${who}: ${e.message}`); });
listen(win.webContents, 'header');
for (const v of win.contentView.children) if (v.webContents?.getURL().includes('overlay.html')) listen(v.webContents, 'overlay');
await sleep(1500);

const within = (p, ms, what) => Promise.race([p, sleep(ms).then(() => { throw new Error(`${what} took over ${ms} ms`); })]);
const grab = (wc = win.webContents) => within(wc.capturePage(), 4000, 'a picture');
const shot = async (wc) => { try { const img = await grab(wc); return img.isEmpty() ? null : img.resize({ width: 640 }).toDataURL(); } catch (err) { console.log(`     ${err.message}`); return null; } };
const js = (code) => win.webContents.executeJavaScript(code);

// ---- every theme, every surface ----
const L = looks.state(), themes = L.themes.map((t) => t.id);
check(`20 themes ship (${themes.length})`, themes.length === 20);
// One tab of each kind, opened once; each theme is photographed going between them.
const blank = main.tabs[0], notLoaded = main.openTab('http://127.0.0.1:59999/', { after: null, show: false }), good = main.openTab(site, { after: null, show: false });
await sleep(1500);
const surfaces = {
  newtab: async () => { main.does.front(blank.id); await sleep(300); },
  panel: async () => { main.does.panel('history'); await sleep(200); },
  james: async () => { main.does.james(); await sleep(250); },
  look: async () => { main.does.panel('look'); await sleep(450); },
  error: async () => { main.does.front(notLoaded.id); await sleep(200); },
  site: async () => { main.does.front(good.id); await sleep(200); },
};
const sheets = Object.fromEntries(Object.keys(surfaces).map((k) => [k, []]));
const t0 = Date.now();
for (const id of themes) {
  looks.does.pick(id); await sleep(480);
  for (const [k, go] of Object.entries(surfaces)) {
    await go();
    const pic = await shot();
    if (!pic) check(`picture of ${id} on ${k}`, false, 'empty picture');
    sheets[k].push({ id, name: looks.settings(id).name, pic });
  }
}
console.log(`pictures of ${themes.length} themes on ${Object.keys(surfaces).length} surfaces in ${Math.round((Date.now() - t0) / 1000)} s`);

// The sheets: each surface, every theme side by side, put together in a hidden page and photographed.
const sheetWin = new BrowserWindow({ show: false, width: 1600, height: 1000 });
for (const [k, list] of Object.entries(sheets)) {
  const html = `<!doctype html><body style="margin:0;background:#222;font:13px Segoe UI;color:#eee;display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding:6px">${list.map((s) => `<figure style="margin:0"><img style="width:100%;display:block" src="${s.pic ?? ''}"><figcaption>${s.name}</figcaption></figure>`).join('')}</body>`;
  const file = path.join(OUT, `sheet-${k}.html`); writeFileSync(file, html);
  await sheetWin.loadFile(file);
  const h = await sheetWin.webContents.executeJavaScript('document.body.scrollHeight');
  sheetWin.setContentSize(1600, h); await sleep(300);
  const img = await grab(sheetWin.webContents);
  writeFileSync(path.join(OUT, `sheet-${k}.png`), img.toPNG());
}
sheetWin.destroy();
console.log(`sheets: ${OUT}`);

// ---- how well the words read in every theme ----
const bad = [];
for (const id of themes) {
  const s = looks.settings(id);
  for (const [a, b, min] of [['text', 'bg', 7], ['text', 'panel', 7], ['text2', 'panel', 4.5], ['text2', 'bg', 4.5], ['accent', 'panel', 3]]) {
    const c = looks.contrast(s[a], s[b]); if (c < min) bad.push(`${s.name}: ${a} on ${b} ${c.toFixed(2)} (needs ${min})`);
  }
  for (const k of ['bg', 'panel', 'accent', 'accent2', 'james', 'text']) if (looks.guard(s[k]) !== s[k].toLowerCase()) bad.push(`${s.name}: ${k} ${s[k]} is outside navy, blue, teal and green`);
}
check('every theme reads well and stays in the colours', !bad.length, bad.join('\n     '));

// ---- James's look tool, settings, a theme file, time of day ----
let r = looks.look({ action: 'pick', theme: 'Blueprint' });
check('James picks a theme by name', /Blueprint/.test(r) && looks.showing() === 'blueprint', r);
r = looks.look({ action: 'set', setting: 'glow', value: '0.9' });
check('James changes one setting', /0\.9/.test(r) && looks.settings().glow === 0.9, r);
r = looks.look({ action: 'set', setting: 'accent', value: '#ff8800' });
check('an orange accent is kept out', !/#ff8800/i.test(looks.settings().accent), looks.settings().accent);
r = looks.look({ action: 'reset' });
check('back to its own settings', looks.settings().glow === looks.state().own.blueprint.glow, r);
check('the list James reads names every theme', themes.every((id) => looks.look({ action: 'list' }).includes(looks.settings(id).name)));
r = looks.does.importText(JSON.stringify({ james: 'theme', version: 1, name: 'From a file', mode: 'dark', base: 'midnight', values: { glow: 0.3, accent: '#9933ff', nonsense: 1, corners: 99 } }));
const imp = looks.settings(looks.state().current);
check('a theme file opens, values only and checked', imp.name === 'From a file' && imp.glow === 0.3 && !('nonsense' in imp) && imp.corners <= 16 && imp.accent !== '#9933ff', JSON.stringify({ name: imp.name, glow: imp.glow, corners: imp.corners, accent: imp.accent }));
looks.does.remove(looks.state().current);
looks.does.schedule({ mode: 'times', day: 'daylight', night: 'midnight', dayAt: '0:00', nightAt: '23:59' });
check('time of day: day theme by the clock', looks.showing() === 'daylight' || new Date().getHours() * 60 + new Date().getMinutes() >= 1439, looks.showing());
looks.does.schedule({ mode: 'off' });
looks.does.randomise();
const rnd = looks.settings();
check('a made-up theme reads well', looks.contrast(rnd.text, rnd.bg) >= 7 && looks.contrast(rnd.accent, rnd.panel) >= 3);
looks.does.reset();

// ---- the window: tabs down the left, the Look page's controls, menus, toasts ----
looks.does.pick('gunmetal'); main.does.newTab(); await sleep(500);
looks.does.set('vertical', true); await sleep(700);
const side = await js(`[document.documentElement.dataset.vertical, document.getElementById('vtabs').getBoundingClientRect().width, document.querySelectorAll('#vtabs .tab').length]`);
const tabBox = main.tabs.find((t) => !t.blank)?.view.getBounds() ?? main.tabs[0].view.getBounds();
check('tabs down the left', side[0] === 'on' && side[1] > 100 && side[2] >= 1, JSON.stringify(side));
check('pages sit beside the side tabs', tabBox.x >= side[1] - 2, JSON.stringify(tabBox));
writeFileSync(path.join(OUT, 'vertical.png'), (await grab()).toPNG());
looks.does.set('vertical', false); await sleep(400);
main.does.panel('look'); await sleep(900);
const page = await js(`[document.querySelectorAll('.look-theme').length, document.querySelectorAll('.look-group').length, document.querySelectorAll('.look-set').length, !!document.querySelector('.look-states')]`);
check('the Look page shows every theme, 14 groups and their settings', page[0] === 20 && page[1] === 14 && page[2] > 100 && page[3], JSON.stringify(page));
await js(`document.querySelector('.look-group input[type=checkbox].switch, .look-group .look-seg button:not(.on)')?.click()`); await sleep(500);
check('a control on the Look page changes the theme', looks.state().themes.find((t) => t.id === 'gunmetal').changed.length >= 1, JSON.stringify(looks.state().themes.find((t) => t.id === 'gunmetal').changed));
looks.does.reset('gunmetal');
await js(`document.querySelectorAll('.look-theme')[3].dispatchEvent(new MouseEvent('mouseenter')); 0`); await sleep(900);
const previewed = await js(`document.documentElement.dataset.theme`);
check('hovering a theme shows it on the window', previewed && previewed !== 'gunmetal', previewed);
await js(`document.querySelectorAll('.look-theme')[3].dispatchEvent(new MouseEvent('mouseleave')); 0`); await sleep(600);
writeFileSync(path.join(OUT, 'look-page.png'), (await grab()).toPNG());
const ov = win.contentView.children.find((v) => v.webContents?.getURL().includes('overlay.html') && !v.webContents.getURL().includes('peek'));
main.does.lookMenu('harbor'); await sleep(500);
const menu = await ov.webContents.executeJavaScript(`[document.querySelectorAll('.menu .item').length, getComputedStyle(document.querySelector('.menu')).backgroundColor]`).catch((e) => [0, e.message]);
check('menus are drawn in the theme', menu[0] >= 6, JSON.stringify(menu));
const menuPic = await grab(ov.webContents); writeFileSync(path.join(OUT, 'menu.png'), menuPic.toPNG());
const sz = menuPic.getSize(), corner = menuPic.crop({ x: sz.width - 4, y: 2, width: 1, height: 1 }).toBitmap();
const box = await ov.webContents.executeJavaScript(`(() => { const r = document.querySelector('.menu').getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; })()`);
check('the menu sits inside the window', box[0] >= 0 && box[1] <= box[2], JSON.stringify(box));
check('around the menu the layer is see-through', corner[3] === 0, `alpha ${corner[3]}`);
await ov.webContents.executeJavaScript(`document.querySelector('.menu .item').click()`); await sleep(400);
check('picking from a menu does it', looks.showing() === 'harbor', looks.showing());
main.does.toast('A toast', 'good'); await sleep(400);
check('toasts show', await ov.webContents.executeJavaScript(`document.querySelectorAll('.toast').length`) === 1);
looks.does.pick('daylight');
await sleep(600);

check('no errors from the window', !errors.length, errors.join('\n     '));
server.close();
console.log(failed ? `${failed} failed` : 'All passed');
app.exit(failed ? 1 : 0);
}
