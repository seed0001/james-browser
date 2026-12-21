// The header and the pages that aren't websites (start page, history, bookmarks, downloads, settings). It only shows
// what main.js says there is and asks main.js to do things; page titles and addresses only ever go in as plain text.
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const ICONS = {
  back: 'M10 3 5 8l5 5', forward: 'm6 3 5 5-5 5', reload: 'M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3', x: 'm4 4 8 8m0-8-8 8',
  home: 'M3 7.5 8 3l5 4.5V13H9.5V9.5h-3V13H3z', plus: 'M8 3.5v9M3.5 8h9', key: 'M9.5 9.5a3.5 3.5 0 1 0-3-3l-4 4v3h3V12H7v-1.5h1.5z', star: 'm8 2.2 1.8 3.7 4 .6-2.9 2.8.7 4L8 11.4l-3.6 1.9.7-4-2.9-2.8 4-.6z',
  down: 'M8 2.5v7m-3-3 3 3 3-3M3 13h10', menu: 'M8 3.5v.01M8 8v.01M8 12.5v.01', up: 'm4 10 4-4 4 4', dn: 'm4 6 4 4 4-4',
  sound: 'M3 6.5v3h2l3 2.5V4L5 6.5zM10.5 6a3 3 0 0 1 0 4', mute: 'M3 6.5v3h2l3 2.5V4L5 6.5zM11 6.5l3 3m0-3-3 3',
  lock: 'M4.5 7.5h7v5.5h-7zM6 7.5V5.5a2 2 0 0 1 4 0v2', open: 'M4.5 7.5h7v5.5h-7zM6 7.5V5.5a2 2 0 0 1 3.9-.6', page: 'M4.5 2.5h5l2.5 2.5v8.5h-7.5zM9.5 2.5V5H12',
  shield: 'M8 2.5 12.5 4v3.5c0 3-2 5-4.5 6-2.5-1-4.5-3-4.5-6V4z', clock: 'M8 3a5 5 0 1 0 0 10A5 5 0 0 0 8 3zm0 2.2V8l2 1.3', search: 'M7 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm3 7 3 3', globe: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM2.5 8h11M8 2.5c-2 2-2 9 0 11m0-11c2 2 2 9 0 11',
  look: 'M8 2.5a5.5 5.5 0 1 0 0 11c1 0 1.3-.8.9-1.6-.4-.8 0-1.6 1-1.6h1.3a2.3 2.3 0 0 0 2.3-2.3c0-3-2.5-5.5-5.5-5.5zM5 7.5h.01M6.5 5h.01M9.5 5h.01',
};
const SVG = 'http://www.w3.org/2000/svg';
const icon = (name) => { const s = document.createElementNS(SVG, 'svg'); s.setAttribute('viewBox', '0 0 16 16'); const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', ICONS[name]); if (name === 'menu') p.setAttribute('stroke-width', '2.6'); s.append(p); return s; };
for (const [id, i] of Object.entries({ new: 'plus', back: 'back', forward: 'forward', reload: 'reload', home: 'home', key: 'key', star: 'star', downloads: 'down', menu: 'menu', findback: 'up', findnext: 'dn', findclose: 'x' })) $(id).append(icon(i));
const go = (name, ...a) => window.browser.do(name, ...a);

let S = null, typing = false, picks = [], picked = -1, showing = '';
const front = () => S?.tabs.find((t) => t.id === S.front);
const hostOf = (u) => { try { return new URL(u).host || u; } catch { return u; } };
const size = (n) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
// Where pages go: under the header, and right of the tabs when they're down the side.
const sendPlace = () => { const h = $('header').getBoundingClientRect().height, side = document.documentElement.dataset.vertical === 'on' ? $('vtabs').getBoundingClientRect().width : 0; document.documentElement.style.setProperty('--hdr', `${h}px`); window.browser.header(h, side); };
new ResizeObserver(sendPlace).observe($('header')); new ResizeObserver(sendPlace).observe($('vtabs'));
window.theme?.on(() => { sendPlace(); if (S) { last.tabs = ''; last.site = ''; draw(); } });

window.browser.on((what, value) => {
  if (what === 'state') { const was = S?.front; S = value; if (S.front !== was) { typing = false; hideSuggestions(); } draw(); }
  if (what === 'type') { const start = $('start'); if (start && front()?.blank) start.focus(); else { $('address').focus(); $('address').select(); } }
  if (what === 'find') { $('find').hidden = false; $('findtext').focus(); $('findtext').select(); }
});

function tabFace(t) {
  if (t.loading) return el('span', { className: 'spin' });
  if (!t.icon) return el('span', { className: 'dot' });
  return el('img', { src: t.icon, alt: '', onerror() { this.replaceWith(el('span', { className: 'dot' })); } });
}
const inJames = () => S.panel === 'james';
const seenTabs = new Set();
function tabOf(t) {
  const quiet = (e) => e.stopPropagation();
  const x = el('button', { className: 'x', title: 'Close (Ctrl+W)', onmousedown: quiet, onclick: () => go('closeTab', t.id) }, icon('x'));
  const playing = t.sound && !t.muted && document.documentElement.dataset.tabsound !== 'icon';
  const snd = t.sound || t.muted ? el('button', { className: 'snd', title: t.muted ? 'Unmute' : 'Mute', onmousedown: quiet, onclick: () => go('mute', t.id) }, playing ? el('span', { className: 'bars' }, el('i'), el('i'), el('i')) : icon(t.muted ? 'mute' : 'sound')) : null;
  const his = t.working ? el('span', { className: 'his', textContent: S.james, title: t.guest ? `${S.james} is using this one for someone else in the call. None of your sign-ins are in it.` : `${S.james} is using this tab` }) : null;
  const fresh = seenTabs.size && !seenTabs.has(t.id); seenTabs.add(t.id);
  const tab = el('div', { className: `tab${S.recording?.tab === t.id ? ' recording' : ''}${t.id === S.front && !inJames() ? ' front' : ''}${t.loading ? ' busy' : ''}${t.working ? ' his-tab' : ''}${t.acting ? ' acting' : ''}${fresh ? ' new' : ''}`, draggable: true }, tabFace(t), el('span', { className: 'name', textContent: t.title }), his, snd, x, t.loading ? el('span', { className: 'bar' }) : null);
  if (t.tint) tab.style.setProperty('--tint', t.tint);
  tab.onmouseenter = () => peek(t, tab); tab.onmouseleave = unpeek;
  tab.setAttribute('role', 'tab'); tab.setAttribute('aria-selected', t.id === S.front);
  tab.onclick = (e) => { if (!e.target.closest('button')) go('front', t.id); };
  tab.onauxclick = (e) => { if (e.button === 1) go('closeTab', t.id); };
  tab.oncontextmenu = (e) => { e.preventDefault(); unpeek(); go('tabMenu', t.id); };
  if (S.recording?.tab === t.id) tab.prepend(el('span', { className: 'recmark', title: 'Being recorded' }));
  tab.ondragstart = (e) => { unpeek(); e.dataTransfer.setData('text/tab', t.id); tab.classList.add('dragging'); };
  tab.ondragend = () => tab.classList.remove('dragging');
  tab.ondragover = (e) => e.preventDefault();
  tab.ondrop = (e) => { const id = Number(e.dataTransfer.getData('text/tab')); if (id && id !== t.id) go('move', id, S.tabs.findIndex((y) => y.id === t.id)); };
  return tab;
}

// A picture of the page when the pointer rests on a tab (Look: "A picture of the page on hover").
let peekTimer = 0;
function peek(t, tab) {
  clearTimeout(peekTimer);
  if (window.theme.current()?.tabPreviews === false || t.blank) return;
  peekTimer = setTimeout(() => {
    if (!tab.isConnected || !tab.matches(':hover')) return;
    const r = tab.getBoundingClientRect(), vertical = document.documentElement.dataset.vertical === 'on';
    // drawn by the browser above the web pages (overlay.js), which would cover anything drawn here
    go('peek', t.id, vertical ? r.right + 8 : r.left, vertical ? r.top : r.bottom + 6);
  }, 600);
}
function unpeek() { clearTimeout(peekTimer); go('unpeek'); }

// Only redrawn when something in it changed, so a click or a drag on a tab isn't lost to a redraw halfway.
const last = {};
const changed = (name, value) => { const v = JSON.stringify(value); if (last[name] === v) return false; last[name] = v; return true; };

function draw() {
  const f = front(), his = inJames();
  $('jamestab').textContent = S.james; $('jamestab').className = his ? 'front' : '';
  drawChip();
  const vertical = document.documentElement.dataset.vertical === 'on';
  drawRec();
  if (changed('tabs', [S.tabs, S.front, his, vertical, document.documentElement.dataset.tabsound, S.recording?.tab])) {
    $(vertical ? 'tabs' : 'vtabs').replaceChildren();
    const list = S.tabs.map(tabOf);
    if (vertical) $('vtabs').replaceChildren(el('button', { className: 'btn newv', onclick: () => go('newTab') }, icon('plus'), 'New tab'), ...list); else $('tabs').replaceChildren(...list);
  }
  window.theme?.site(!his && f && !f.blank ? hostOf(f.url) : '', f?.tint ?? '');
  const audible = S.tabs.some((t) => t.sound && !t.muted); window.backdrop?.sound(audible);
  for (const t of S.tabs) { if (wasLoading.get(t.id) && !t.loading) window.backdrop?.loaded(); wasLoading.set(t.id, t.loading); }
  progress(f, his);
  drawSite(f, his);
  workFrame(f, his);
  $('back').disabled = his || !S.back; $('forward').disabled = his || !S.forward; $('reload').disabled = his;
  if (changed('reload', f?.loading)) { $('reload').replaceChildren(icon(f?.loading ? 'x' : 'reload')); $('reload').title = f?.loading ? 'Stop' : 'Reload (Ctrl+R)'; }
  if (!typing) { $('address').value = his ? '' : f?.url ?? ''; shortAddress(); }
  $('lock').textContent = !his && /^http:/.test(f?.url ?? '') && !/^http:\/\/(localhost|127\.|\[::1)/.test(f.url) ? 'Not secure' : '';
  $('zoom').hidden = S.zoom === 100; $('zoom').textContent = `${S.zoom}%`;
  $('star').className = `icon${S.marked ? ' on' : ''}`; $('star').disabled = his || !f || f.blank || f.guest;
  $('downloads').className = `icon${S.downloads.some((d) => d.state === 'coming in') ? ' busy' : ''}`;
  $('marks').hidden = !S.settings.bookmarksBar || !S.bookmarks.length;
  if (changed('marks', S.bookmarks)) $('marks').replaceChildren(...S.bookmarks.map((b) => el('button', { title: b.url, onclick: (e) => (e.ctrlKey ? go('openBeside', b.url) : go('go', b.url)), onauxclick: (e) => { if (e.button === 1) go('openBeside', b.url); } }, el('img', { src: iconFor(b.url), alt: '', onerror() { this.remove(); } }), b.title)));
  $('find').hidden = !S.finding; $('found').textContent = S.found ? `${S.found.at} of ${S.found.of}` : ''; $('find').classList.toggle('none', Boolean(S.found && !S.found.of && $('findtext').value));
  drawExtButtons();
  $('key').hidden = his || !S.key.form && !S.key.saved;
  const ready = S.update?.state === 'ready' && !S.update.later ? S.update.next : '';
  if (changed('asks', [S.asks, S.offers, ready])) $('asks').replaceChildren(...(ready ? [el('div', { className: 'ask' }, el('span', { textContent: `Version ${ready} is ready. Updating closes ${S.james} and opens it again in under a minute.` }), el('button', { className: 'btn go', textContent: 'Update now', onclick: () => go('updateNow') }), el('button', { className: 'btn', textContent: 'When I close it', onclick: () => go('updateLater') }))] : []), ...S.offers.map((o) => el('div', { className: 'ask' }, el('span', { textContent: `${o.update ? 'Update the saved password' : 'Save the sign-in'}${o.user ? ` for ${o.user}` : ''} on ${o.site.replace(/^https?:\/\//, '')}?` }), el('button', { className: 'btn go', textContent: o.update ? 'Update' : 'Save', onclick: () => go('offer', o.id, 'save') }), el('button', { className: 'btn', textContent: 'Not now', onclick: () => go('offer', o.id, 'no') }), el('button', { className: 'btn', textContent: 'Never for this site', onclick: () => go('offer', o.id, 'never') }))), ...S.asks.map((a) => el('div', { className: 'ask' }, el('span', { textContent: `${a.host} wants to use: ${a.what}` }), el('button', { className: 'btn go', textContent: 'Allow', onclick: () => go('answer', a.id, true) }), el('button', { className: 'btn', textContent: 'Block', onclick: () => go('answer', a.id, false) }))));
  under();
}

// While a tab is being recorded: the time, pause and stop, at the top whatever is in front. Click the time to go to the tab.
let recTick = 0;
function drawRec() {
  const r = S.recording, bar = $('recbar');
  bar.hidden = !r; clearInterval(recTick);
  if (!r) { last.rec = ''; return; }
  const time = () => { if (r.counting) return `Starting in ${r.counting}`; const s = Math.max(0, Math.floor(((r.pausedAt || Date.now()) - r.since - r.pausedMs) / 1000)); return `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor(s / 60) % 60).padStart(Math.floor(s / 3600) ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`; };
  if (changed('rec', [r.counting, r.pausedAt, r.since, r.tab])) {
    const t = S.tabs.find((x) => x.id === r.tab);
    bar.className = `${r.pausedAt ? 'paused' : ''}${r.counting ? ' counting' : ''}`;
    bar.replaceChildren(
      el('button', { className: 'when', title: `Recording ${t?.title ?? 'a tab'}. Click to go to it.`, onclick: () => go('recordGoTo') }, el('i'), el('span', { className: 'num', textContent: time() })),
      r.counting ? null : el('button', { className: 'icon', title: r.pausedAt ? 'Carry on recording' : 'Pause', onclick: () => go('recordPause') }, el('b', { className: r.pausedAt ? 'resume' : 'pause' })),
      el('button', { className: 'icon stop', title: r.counting ? 'Cancel' : 'Stop and save (Alt+Shift+R)', onclick: () => go('recordStop') }, el('b')));
  }
  if (!r.counting && !r.pausedAt) recTick = setInterval(() => { const n = bar.querySelector('.num'); if (n) n.textContent = time(); }, 500);
}

// A site's icon: the icon address the browser last saw on that site (main.js keeps one per site).
const iconFor = (url) => S.icons?.[hostOf(url)] ?? '';
const wasLoading = new Map();

// The page loading: fast to 30%, easing toward 85%, then done (Look: "Page loading": a line, a fill, the edge light).
let load = { id: null, at: 0, timer: 0 };
function progress(f, his) {
  const busy = !his && f?.loading, line = $('progress'), fill = document.querySelector('#where .fill'), root = document.documentElement;
  const show = (v, on) => { line.style.width = fill.style.width = `${v}%`; line.style.opacity = fill.style.opacity = on ? '1' : '0'; root.style.setProperty('--load', `${v}%`); };
  line.classList.toggle('james', Boolean(f?.working && window.theme.current()?.progressJames));
  if (busy && load.id !== f.id) { clearInterval(load.timer); load = { id: f.id, at: 8, timer: setInterval(() => { load.at += load.at < 30 ? 6 : (85 - load.at) * 0.06; show(load.at, true); }, 120) }; show(8, true); }
  if (!busy && load.id !== null) { clearInterval(load.timer); load.id = null; show(100, true); setTimeout(() => { if (load.id === null) show(0, false); }, 320); }
}
// The button before the address: padlock, not secure, the browser's own page; it opens the site's card.
function drawSite(f, his) {
  const b = $('site'), url = his || !f || f.blank ? '' : f.url;
  if (!url) { b.hidden = true; return; }
  const local = /^https?:\/\/(localhost|127\.|\[::1)/.test(url), https = /^https:/.test(url), file = /^(file|view-source|chrome|devtools):/.test(url);
  const kind = file ? 'page' : https || local ? 'good' : 'bad';
  if (!changed('site', [kind, url, S.key.saved])) return;
  b.hidden = false; b.className = kind;
  b.title = kind === 'good' ? `${hostOf(url)}: the connection is secure. Click for this site's look, permissions and data.` : kind === 'bad' ? 'Not secure: what you send to this site can be read on the way.' : 'A page on this PC';
  b.replaceChildren(icon(kind === 'good' ? 'lock' : kind === 'bad' ? 'open' : 'page'), el('span', { className: 'word', textContent: kind === 'good' ? 'Secure' : kind === 'bad' ? 'Not secure' : '' }));
  $('lock').textContent = '';
  const where = $('where'); where.classList.toggle('edge-good', kind === 'good' && document.documentElement.dataset.security === 'edge'); where.classList.toggle('edge-bad', kind === 'bad' && document.documentElement.dataset.security === 'edge');
}
// Shown short when not typing: no https://, the site's own name stands out, the rest quieter.
function shortAddress() {
  const v = $('addrview'), a = $('address'), full = document.documentElement.dataset.full === 'on';
  let u = null; try { u = new URL(a.value); } catch { /* typed words */ }
  if (!u || full || !/^https?:$/.test(u.protocol) || document.activeElement === a) { v.replaceChildren(); a.classList.remove('shown-short'); return; }
  const rest = `${u.pathname === '/' ? '' : u.pathname}${u.search}${u.hash}`;
  v.replaceChildren(el('b', { textContent: u.host.replace(/^www\./, '') }), rest);
  a.classList.add('shown-short');
  v.style.setProperty('--al', `${a.offsetLeft}px`); v.style.left = `${a.offsetLeft}px`;
}
// A frame round the page while James works in it, a flash when he gives it back (Look: James).
let workedOn = null;
function workFrame(f, his) {
  const w = $('workframe'), s = window.theme.current() ?? {}, on = !his && f && f.working && !f.blank && !f.error && !S.panel && s.workFrame !== 'off';
  const r = { top: $('header').getBoundingClientRect().bottom, left: document.documentElement.dataset.vertical === 'on' ? $('vtabs').getBoundingClientRect().right : 0 };
  w.style.top = `${r.top}px`; w.style.left = `${r.left}px`; w.style.right = '0'; w.style.bottom = '0';
  if (on) { w.className = `on${s.workFrame === 'edge' ? ' edge' : ''}`; workedOn = f.id; }
  else if (workedOn !== null && f?.id === workedOn && s.handBack && !his) { workedOn = null; w.className = ''; void w.offsetWidth; w.className = 'flash'; }
  else if (!w.classList.contains('flash')) w.className = '';
  window.browser.frame?.(on ? 3 : 0);
}

// ---- Address bar ----
function hideSuggestions() { $('suggestions').hidden = true; picks = []; picked = -1; }
const address = $('address');
address.onfocus = () => { shortAddress(); setTimeout(() => address.select()); };
address.onblur = () => setTimeout(() => { if (document.activeElement !== address) { typing = false; hideSuggestions(); address.value = inJames() ? '' : front()?.url ?? ''; shortAddress(); } }, 150);
address.oninput = async () => {
  typing = true;
  const t = address.value, got = await window.browser.ask('suggest', t);
  if (t !== address.value || !typing) return;
  picks = got ?? []; picked = -1; drawPicks();
};
function drawPicks() {
  $('suggestions').hidden = !picks.length;
  const words = address.value.toLowerCase().split(/\s+/).filter(Boolean);
  // the title with the typed words in bold, as plain text pieces (never markup)
  const marked = (text) => { const out = []; let rest = String(text ?? ''); while (rest) { const lo = rest.toLowerCase(); let at = -1, len = 0; for (const w of words) { const i = lo.indexOf(w); if (i >= 0 && (at < 0 || i < at)) { at = i; len = w.length; } } if (at < 0) { out.push(rest); break; } if (at) out.push(rest.slice(0, at)); out.push(el('mark', { textContent: rest.slice(at, at + len) })); rest = rest.slice(at + len); } return out; };
  $('suggestions').replaceChildren(...picks.map((p, i) => el('div', { className: `sug${i === picked ? ' on' : ''}`, onmousedown: (e) => { e.preventDefault(); leave(p.url); } }, el('span', { className: 'k' }, icon(p.kind === 'bookmark' ? 'star' : 'clock')), el('b', {}, ...marked(p.title)), el('span', { textContent: p.url }))));
}
function leave(to) { typing = false; hideSuggestions(); address.blur(); go('go', to); }
address.onkeydown = (e) => {
  if (e.key === 'Enter') leave(picked >= 0 ? picks[picked].url : e.ctrlKey && /^[\w-]+$/.test(address.value) ? `${address.value}.com` : address.value);
  else if (e.key === 'Escape') { typing = false; hideSuggestions(); address.value = inJames() ? '' : front()?.url ?? ''; address.select(); }
  else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && picks.length) {
    e.preventDefault();
    const all = picks.length + 1; // the last step is what was typed
    picked = (((picked < 0 ? picks.length : picked) + (e.key === 'ArrowDown' ? 1 : -1)) + all) % all;
    if (picked === picks.length) picked = -1;
    drawPicks();
  }
};

$('jamestab').onclick = () => go('james');
$('jameschip').onclick = () => go('james');
$('new').onclick = () => go('newTab');
$('back').onclick = () => go('back');
$('forward').onclick = () => go('forward');
$('home').onclick = () => go('home');
$('reload').onclick = () => go(front()?.loading ? 'stop' : 'reload');
$('star').onclick = () => go('bookmark');
$('key').onclick = () => go('keyMenu');
$('zoom').onclick = () => go('zoom', 1);
$('downloads').onclick = () => go('panel', 'downloads');
$('site').onclick = () => go('siteCard');
$('menu').onclick = () => { const r = $('menu').getBoundingClientRect(); window.browser.menu(Math.round(r.right - 240), Math.round(r.bottom + 4)); };
$('findtext').oninput = () => go('find', $('findtext').value, false, false);
$('findtext').onkeydown = (e) => { if (e.key === 'Enter') go('find', $('findtext').value, e.shiftKey, true); if (e.key === 'Escape') go('findEnd'); };
$('findnext').onclick = () => go('find', $('findtext').value, false, true);
$('findback').onclick = () => go('find', $('findtext').value, true, true);
$('findclose').onclick = () => go('findEnd');

// ---- Under the header, when it isn't a website ----
function under() {
  const f = front(), box = $('under');
  box.className = inJames() ? 'own' : '';
  box.dataset.kind = inJames() ? 'james' : S.panel ? 'panel' : f?.error ? 'error' : f?.blank ? 'newtab' : '';
  box.dataset.panel = inJames() ? '' : S.panel || '';
  const want = (inJames() ? `james ${S.run.state} ${S.james}` : S.panel) || (f?.error ? `error ${f.id} ${f.error.url} ${f.error.why}` : f?.blank ? `start ${f.id}` : '');
  if (!want) { if (showing) box.replaceChildren(); showing = ''; return; }
  const fresh = want !== showing; showing = want;
  if (inJames()) { if (fresh) jamesPage(box); }
  else if (S.panel === 'history') { if (fresh) historyPage(box); }
  else if (S.panel === 'passwords') { if (fresh) passwordsPage(box); }
  else if (S.panel === 'settings') { if (changed('settings', [S.settings, S.update]) || fresh) settingsPage(box); }
  else if (S.panel === 'bookmarks') { if (changed('bookmarksPage', S.bookmarks) || fresh) bookmarksPage(box); }
  else if (S.panel === 'downloads') { if (changed('downloadsPage', S.downloads) || fresh) downloadsPage(box); }
  else if (S.panel === 'look') { if (fresh) lookPage(box); }
  else if (S.panel === 'web') { if (fresh) webPage(box); }
  else if (S.panel === 'analytics') { if (fresh) analyticsPage(box); }
  else if (S.panel === 'extensions') { if (fresh) extensionsPage(box); }
  else if (S.panel === 'recordings') { if (fresh) recordingsPage(box); }
  else if (f.error) { if (fresh) errorPage(box, f.error); }
  else if (changed('start', [S.bookmarks, S.downloads.length]) || fresh) newTabPage(box);
}
const done = () => el('button', { className: 'btn', textContent: 'Done', onclick: () => go('panel', S.panel) });
const sheet = (title, ...kids) => el('div', { className: 'sheet' }, el('h1', {}, title, el('span', { className: 'grow' }), ...(kids.head ?? []), done()), ...kids);
const nothing = (text) => el('p', { className: 'empty', textContent: text });

// A page that didn't load: a drawing of what went wrong in the theme's lines, the cause in words, and what to try.
// With no internet it tries again by itself every few seconds and loads the page when the connection is back.
let offlineTimer = 0;
function errorPage(box, e) {
  clearInterval(offlineTimer);
  const why = String(e.why ?? ''), offline = /INTERNET_DISCONNECTED|NETWORK_CHANGED|ADDRESS_UNREACHABLE/i.test(why) || !navigator.onLine;
  const kind = offline ? 'cable' : /NAME_NOT_RESOLVED|CONNECTION_REFUSED|UNREACHABLE/i.test(why) ? 'link' : /TIMED_OUT|TIMEOUT/i.test(why) ? 'clock' : /CERT|SSL/i.test(why) ? 'lock' : 'link';
  const title = { cable: 'You\'re not connected to the internet', link: 'This site can\'t be reached', clock: 'The site took too long to answer', lock: 'This site\'s security can\'t be trusted' }[kind];
  const tip = { cable: 'It tries again by itself and opens the page as soon as you\'re back online.', link: 'Check the address for typing mistakes, or try again in a moment.', clock: 'The site may be busy. Try again in a moment.', lock: 'Someone could be pretending to be this site. Going on isn\'t offered: your sign-ins and what you type could be read.' }[kind];
  const art = { cable: 'M10 34h14m0-6v12m0-6h8m8-10v20M40 34h14M24 22l6 6m4 4 6 6', link: 'M22 38l-4 4a6 6 0 0 1-8-8l8-8a6 6 0 0 1 8 0M42 26l4-4a6 6 0 0 0-8-8l-8 8a6 6 0 0 0 0 8M26 30l2-2m8 8 2-2', clock: 'M32 14a18 18 0 1 0 0 36 18 18 0 0 0 0-36zm0 8v10l7 5', lock: 'M20 30h24v20H20zM25 30v-6a7 7 0 0 1 14 0v6M32 38v5' }[kind];
  const svg = document.createElementNS(SVG, 'svg'); svg.setAttribute('viewBox', '0 0 64 64'); svg.setAttribute('class', `err-art ${kind}`); const pth = document.createElementNS(SVG, 'path'); pth.setAttribute('d', art); svg.append(pth);
  const details = el('details', { className: 'err-more' }, el('summary', { textContent: 'Details' }), el('code', { textContent: `${why}\n${e.url}` }));
  box.replaceChildren(el('div', { className: `start err ${kind}` }, svg, el('h1', { textContent: title }), el('p', { className: 'err-url', textContent: hostOf(e.url) }), el('p', { className: 'empty', textContent: tip }),
    el('div', { className: 'line' }, el('button', { className: 'btn go', textContent: 'Try again', onclick: () => go('reload') })), details));
  if (offline) offlineTimer = setInterval(() => { if (navigator.onLine && front()?.error) { clearInterval(offlineTimer); go('reload'); go('toast', 'Back online', 'good'); } }, 4000);
}
function startPage(box) { newTabPage(box); }
function historyPage(box) {
  const list = el('div'), find = el('input', { className: 'text', placeholder: 'Search history' });
  box.replaceChildren(el('div', { className: 'sheet' }, el('h1', {}, 'History', el('span', { className: 'grow' }), find, done()), list));
  const fill = async () => {
    const text = find.value, got = await window.browser.ask('history', text);
    if (text !== find.value) return;
    const rows = []; let day = '';
    for (const v of got) {
      const at = new Date(v.at), d = at.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
      if (d !== day) rows.push(el('h2', { className: 'day', textContent: day = d }));
      const row = el('div', { className: 'row' },
        el('time', { textContent: at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) }),
        el('div', { className: 'main', onclick: () => go('go', v.url) }, el('b', { textContent: v.title }), el('small', { textContent: v.url })),
        v.by === S.james ? el('span', { className: 'by', textContent: S.james }) : null,
        el('button', { className: 'icon', title: 'Remove', onclick: () => { go('forget', v.url, v.at); row.remove(); } }, icon('x')));
      rows.push(row);
    }
    list.replaceChildren(...(rows.length ? rows : [nothing(text ? 'Nothing matches.' : 'No pages visited yet.')]));
  };
  find.oninput = fill; fill(); find.focus();
}
function bookmarksPage(box) {
  const rows = S.bookmarks.map((b) => el('div', { className: 'row' }, el('div', { className: 'main', onclick: () => go('go', b.url) }, el('b', { textContent: b.title }), el('small', { textContent: b.url })), el('button', { className: 'icon', title: 'Remove', onclick: () => go('unbookmark', b.url) }, icon('x'))));
  box.replaceChildren(sheet('Bookmarks', ...(rows.length ? rows : [nothing('No bookmarks yet. The star in the address bar adds the page you\'re on.')])));
}
async function passwordsPage(box, said = '') {
  const V = await window.browser.vault('list');
  if (S.panel !== 'passwords') return;
  const again = (text) => passwordsPage(box, text), note = said ? el('p', { textContent: said }) : null;
  const field = (type, placeholder, more = {}) => el('input', { className: 'text', type, placeholder, spellcheck: false, autocomplete: 'off', ...more });
  const enter = (input, fn) => { input.onkeydown = (e) => { if (e.key === 'Enter') fn(); }; return input; };
  if (V.broken) { box.replaceChildren(sheet('Passwords', nothing(V.broken))); return; }
  if (V.locked) {
    const p = field('password', 'Vault password');
    const open = async () => { if (await window.browser.vault('unlock', p.value)) again(); else again('That isn\'t the vault password.'); };
    box.replaceChildren(sheet('Passwords', note, el('p', { textContent: 'The vault is locked.' }), el('div', { className: 'line' }, enter(p, open), el('button', { className: 'btn go', textContent: 'Open the vault', onclick: open }))));
    p.focus(); return;
  }
  const rows = V.logins.map((l) => {
    const pass = el('code', { textContent: '••••••••' });
    const show = el('button', { className: 'btn', textContent: 'Show' });
    show.onclick = async () => { const on = show.textContent === 'Show'; pass.textContent = on ? await window.browser.vault('show', l.id) : '••••••••'; show.textContent = on ? 'Hide' : 'Show'; };
    const copy = el('button', { className: 'btn', textContent: 'Copy', title: 'Copied for 45 seconds', onclick: () => { go('copyPassword', l.id); copy.textContent = 'Copied'; } });
    const x = el('button', { className: 'btn red', textContent: 'Remove' });
    x.onclick = () => { if (x.dataset.sure) { go('removeLogin', l.id); row.remove(); } else { x.dataset.sure = '1'; x.textContent = 'Click again'; } };
    const host = l.site.replace(/^https?:\/\//, '');
    const row = el('div', { className: 'row' }, el('div', { className: 'main', onclick: () => go('go', l.site) }, el('b', { textContent: host }), el('small', { textContent: l.user || '(no name)' })), pass, show, copy, x);
    row.dataset.find = `${host} ${l.user}`.toLowerCase();
    return row;
  });
  const find = field('text', 'Search passwords', { oninput: () => { for (const r of rows) r.hidden = !r.dataset.find.includes(find.value.toLowerCase()); } });
  const site = field('text', 'example.com'), user = field('text', 'Name or email'), pw = field('password', 'Password');
  const add = () => { if (site.value.trim() && pw.value) { go('addLogin', site.value.trim(), user.value.trim(), pw.value); setTimeout(() => again('Saved.'), 150); } };
  const one = field('password', V.hasPassword ? 'New vault password' : 'Vault password'), two = field('password', 'The same again');
  const setIt = async () => { if (!one.value || one.value !== two.value) { again('The two didn\'t match, so nothing changed.'); return; } await window.browser.vault('password', one.value); again('The vault password is set. There is no way back in without it, so don\'t lose it.'); };
  box.replaceChildren(el('div', { className: 'sheet' }, el('h1', {}, 'Passwords', el('span', { className: 'grow' }), find, done()), note,
    ...(rows.length ? rows : [nothing('Nothing saved yet. Sign in to a site and the browser offers to keep it.')]),
    el('h2', { textContent: 'Add one by hand' }), el('div', { className: 'line' }, site, user, enter(pw, add), el('button', { className: 'btn', textContent: 'Add', onclick: add })),
    el('h2', { textContent: 'Bring in passwords from another browser' }), el('div', { className: 'line' }, el('span', { textContent: 'Export them there as a CSV file, then choose it here.' }), el('button', { className: 'btn', textContent: 'Choose file', onclick: async () => { const r = await window.browser.vault('import'); if (r) again(r); } })),
    el('h2', { textContent: V.hasPassword ? 'Vault password' : 'Set a vault password' }), el('p', { className: 'empty', textContent: V.hasPassword ? `The vault asks for it each time the browser opens. ${S.james} can't sign in anywhere until it's open.` : `The vault is encrypted under your Windows account. With a vault password as well, it also stays locked each time the browser opens until you type it, for you and ${S.james}.` }),
    el('div', { className: 'line' }, one, enter(two, setIt), el('button', { className: 'btn', textContent: V.hasPassword ? 'Change' : 'Set', onclick: setIt }), V.hasPassword ? el('button', { className: 'btn', textContent: 'Lock now', onclick: () => { go('lockVault'); setTimeout(() => again(), 100); } }) : null, V.hasPassword ? el('button', { className: 'btn red', textContent: 'Take it off', onclick: async () => { await window.browser.vault('password', ''); again('The vault password is off.'); } }) : null)));
}
function downloadsPage(box) {
  const b = (text, id, how) => el('button', { className: 'btn', textContent: text, onclick: () => go('download', id, how) });
  const rows = S.downloads.map((d) => {
    const coming = d.state === 'coming in' || d.state === 'paused', ok = d.state === 'done';
    const about = coming ? `${size(d.got)}${d.size ? ` of ${size(d.size)}` : ''}, ${d.state}` : ok ? `${size(d.got)}, ${d.path}` : d.state;
    return el('div', { className: 'row' }, el('div', { className: 'main', onclick: () => { if (ok) go('download', d.id, 'open'); } }, el('b', { textContent: d.name }), el('small', { textContent: about })),
      coming && d.size ? el('progress', { max: d.size, value: d.got }) : null,
      ...(coming ? [b(d.state === 'paused' ? 'Resume' : 'Pause', d.id, 'pause'), b('Cancel', d.id, 'cancel')] : [ok ? b('Open', d.id, 'open') : null, ok ? b('Show in folder', d.id, 'folder') : null, b('Clear', d.id, 'clear')]));
  });
  box.replaceChildren(sheet('Downloads', ...(rows.length ? rows : [nothing('Nothing downloaded since the browser was opened. Files go to your Downloads folder.')])));
}
function settingsPage(box) {
  const set = (label, small, control) => el('div', { className: 'set' }, el('label', {}, label, small ? el('small', { textContent: small }) : null), control);
  const check = (key) => el('input', { type: 'checkbox', checked: S.settings[key], onchange: (e) => go('set', { [key]: e.target.checked }) });
  const sure = (text, what) => {
    const x = el('button', { className: 'btn red', textContent: text });
    let asked = false;
    x.onclick = () => { if (asked) { go('clear', what); x.textContent = 'Cleared'; x.disabled = true; } else { asked = true; x.textContent = 'Click again to clear'; } };
    return x;
  };
  const engines = { Google: 'https://www.google.com/search?q=%s', DuckDuckGo: 'https://duckduckgo.com/?q=%s', Bing: 'https://www.bing.com/search?q=%s' };
  const perms = Object.entries(S.settings.permissions), u = S.update;
  const told = u && { '': 'New versions come in by themselves.', looking: 'Looking for a new version.', newest: 'This is the newest version.', coming: `Version ${u.next} is downloading.`, ready: `Version ${u.next} is ready. It goes in when you close ${S.james}, or now.`, failed: 'A new version couldn\'t be looked for or downloaded. It tries again by itself.' }[u.state];
  box.replaceChildren(sheet('Settings',
    set('Home page', 'Where the home button and new tabs go. Empty shows your bookmarks.', el('input', { className: 'text', value: S.settings.home, placeholder: 'example.com', onchange: (e) => go('set', { home: e.target.value.trim() }) })),
    set('Search with', '', el('select', { onchange: (e) => go('set', { search: e.target.value }) }, ...Object.entries(engines).map(([n, u]) => el('option', { textContent: n, value: u, selected: u === S.settings.search })))),
    set('Open last time\'s tabs at start', '', check('restoreTabs')),
    set('Show the bookmarks bar', 'Ctrl+Shift+B', check('bookmarksBar')),
    set('History', `Every page you and ${S.james} have been to.`, sure('Clear history', 'history')),
    set('Sign-ins and site data', 'Signs you out of every site.', sure('Clear sign-ins', 'signins')),
    set('Saved copies of pages and pictures', '', sure('Clear', 'cache')),
    u ? set(`Version ${u.now}`, told, u.state === 'ready' ? el('button', { className: 'btn go', textContent: 'Update now', onclick: () => go('updateNow') }) : el('button', { className: 'btn', textContent: 'Check for updates', disabled: u.state === 'looking' || u.state === 'coming', onclick: () => go('updateCheck') })) : null,
    perms.length ? el('h2', { textContent: 'What sites may use' }) : null,
    ...perms.map(([k, yes]) => set(k.replace('|', ': '), yes ? 'Allowed' : 'Blocked', el('button', { className: 'btn', textContent: 'Ask again', onclick: () => go('forgetPermission', k) })))));
}
