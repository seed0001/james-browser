// The new tab page, laid out and dressed as the theme's "New tab page" settings say (BROWSER-THEMES.md C13): the
// theme's backdrop or a picture, a clock (digital, with seconds, analog or a mission timer), the date and a greeting,
// a big search field, shortcut tiles (the bookmarks), recent pages, the last downloads, a James card you can talk to,
// a weather and PC readout, and the theme's own centrepiece (Reactor's core, Sonar's scope, Survey's scale bar, the
// drafting title block, Orbital's planet). Everything people or sites wrote goes in as plain text.
const NT = { clockTimer: 0, opened: Date.now() };
const ntSet = () => window.theme.current() ?? {};
const SVGNS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; };
// A tile's tint from its site's name, kept to navy, blue, teal and green.
const tileHue = (host) => { let h = 0; for (const c of host) h = (h * 31 + c.charCodeAt(0)) | 0; return [212, 200, 186, 172, 158, 224, 145][Math.abs(h) % 7]; };

function ntClock() {
  const s = ntSet(), now = new Date(), box = el('div', { className: `nt-clockbox ${s.ntClock}` });
  if (s.ntClock === 'off') return null;
  if (s.ntClock === 'analog') {
    const face = svgEl('svg', { viewBox: '0 0 120 120', class: 'nt-analog' });
    face.append(svgEl('circle', { cx: 60, cy: 60, r: 56, class: 'rim' }));
    for (let i = 0; i < 60; i++) { const a = (i / 60) * Math.PI * 2, r1 = i % 5 ? 52 : 47; face.append(svgEl('line', { x1: 60 + Math.sin(a) * r1, y1: 60 - Math.cos(a) * r1, x2: 60 + Math.sin(a) * 54, y2: 60 - Math.cos(a) * 54, class: i % 5 ? 'tick' : 'tick big' })); }
    const hand = (cls, len) => svgEl('line', { x1: 60, y1: 60, x2: 60, y2: 60 - len, class: cls });
    const hh = hand('hh', 28), mm = hand('mm', 42), ss = hand('ss', 46);
    face.append(hh, mm, ss, svgEl('circle', { cx: 60, cy: 60, r: 3, class: 'hub' }));
    const set = () => { const d = new Date(); hh.setAttribute('transform', `rotate(${(d.getHours() % 12) * 30 + d.getMinutes() / 2} 60 60)`); mm.setAttribute('transform', `rotate(${d.getMinutes() * 6 + d.getSeconds() / 10} 60 60)`); ss.setAttribute('transform', `rotate(${d.getSeconds() * 6} 60 60)`); };
    set(); box.append(face); box.tick = set; return box;
  }
  const t = el('div', { className: 'nt-clock' });
  const set = () => {
    const d = new Date();
    if (s.ntClock === 'mission') { const up = Math.floor((Date.now() - NT.opened) / 1000); t.replaceChildren(el('small', { textContent: 'T+' }), `${String(Math.floor(up / 3600)).padStart(2, '0')}:${String(Math.floor(up / 60) % 60).padStart(2, '0')}:${String(up % 60).padStart(2, '0')}`, el('small', { className: 'loc', textContent: d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false }) })); return; }
    const parts = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...(s.ntClock === 'seconds' && { second: '2-digit' }) }).split(' ');
    t.replaceChildren(parts[0], el('small', { textContent: parts[1] ?? '' }));
  };
  set(); box.append(t); box.tick = set; return box;
}

function ntFlourish() {
  const s = ntSet(); if (!s.ntFlourish || !s.flourish || s.flourish === 'none') return null;
  const f = s.flourish, g = svgEl('svg', { viewBox: '0 0 400 400', class: `nt-flourish ${f}`, 'aria-hidden': 'true' });
  if (f === 'core') { for (const r of [60, 95, 130, 165]) g.append(svgEl('circle', { cx: 200, cy: 200, r, class: 'ring' })); g.append(svgEl('circle', { cx: 200, cy: 200, r: 42, class: 'glow' })); }
  if (f === 'scope') { for (const r of [50, 100, 150, 190]) g.append(svgEl('circle', { cx: 200, cy: 200, r, class: 'ring' })); for (let a = 0; a < 360; a += 30) g.append(svgEl('line', { x1: 200, y1: 200, x2: 200 + Math.sin((a * Math.PI) / 180) * 190, y2: 200 - Math.cos((a * Math.PI) / 180) * 190, class: 'spoke' })); g.append(svgEl('path', { d: 'M200 200 L200 10 A190 190 0 0 1 334 66 Z', class: 'arm' })); }
  if (f === 'scale') { const w = 300; g.setAttribute('viewBox', '0 0 400 60'); for (let i = 0; i < 5; i++) g.append(svgEl('rect', { x: 50 + (i * w) / 5, y: 20, width: w / 5, height: 8, class: i % 2 ? 'fill' : 'hollow' })); for (let i = 0; i <= 5; i++) g.append(svgEl('text', { x: 50 + (i * w) / 5, y: 44, class: 'lbl' }, `${i * 200}`)); g.append(svgEl('text', { x: 360, y: 44, class: 'lbl' }, 'm')); }
  if (f === 'titleblock') { g.setAttribute('viewBox', '0 0 300 90'); g.append(svgEl('rect', { x: 2, y: 2, width: 296, height: 86, class: 'box' }), svgEl('line', { x1: 2, y1: 34, x2: 298, y2: 34, class: 'box' }), svgEl('line', { x1: 200, y1: 34, x2: 200, y2: 88, class: 'box' }), svgEl('text', { x: 10, y: 24, class: 'big' }, `${S.james.toUpperCase()} BROWSER`), svgEl('text', { x: 10, y: 54, class: 'lbl' }, 'DRAWN BY'), svgEl('text', { x: 10, y: 74, class: 'val' }, (S.owner ?? '').toUpperCase()), svgEl('text', { x: 208, y: 54, class: 'lbl' }, 'SHEET'), svgEl('text', { x: 208, y: 74, class: 'val' }, new Date().toISOString().slice(0, 10))); }
  if (f === 'planet') { g.append(svgEl('circle', { cx: 200, cy: 640, r: 470, class: 'limb' }), svgEl('circle', { cx: 200, cy: 640, r: 474, class: 'air' })); }
  return g;
}

async function ntReadout() {
  const box = el('div', { className: 'nt-readout' });
  const fill = async () => {
    const r = await window.browser.ask('readout').catch(() => null);
    if (!r) return;
    box.replaceChildren(
      r.weather ? el('span', {}, el('b', { textContent: `${Math.round(r.weather.temp)}°` }), ` ${r.weather.words}`) : el('span', { className: 'muted', textContent: 'Weather: set your place on the Look page' }),
      el('span', {}, 'CPU ', el('b', { className: 'num', textContent: `${r.cpu}%` })), el('span', {}, 'Memory ', el('b', { className: 'num', textContent: `${r.mem}%` })), el('span', {}, 'Tabs ', el('b', { className: 'num', textContent: String(S.tabs.length) })));
  };
  fill(); box.refresh = fill; return box;
}

function ntJamesCard(kind) {
  if (kind === 'off') return null;
  const st = howIsHe(), said = [...J.feed].reverse().find((e) => e.type === 'turn' && e.text);
  const ask = el('input', { className: 'text', placeholder: `Ask ${S.james}`, spellcheck: false });
  const out = el('div', { className: 'nt-said', textContent: said ? said.text.slice(0, 260) : `${S.james} is ${st.word.toLowerCase()}.` });
  ask.onkeydown = async (e) => {
    if (e.key !== 'Enter' || !ask.value.trim()) return;
    if (S.run.state !== 'on') { out.textContent = `${S.james} isn't on. Start him from his pages.`; return; }
    const t = ask.value.trim(); ask.value = ''; out.textContent = '…'; out.classList.add('thinking');
    try { const r = await api('POST', '/api/say', { text: t }); out.textContent = r.text || '(nothing)'; } catch (err) { out.textContent = err.message; } finally { out.classList.remove('thinking'); }
  };
  const mic = kind === 'full' ? btn(VOICE.on ? 'Listening' : 'Talk out loud', async () => { if (VOICE.on) await voiceOff(); else await voiceOn(); mic.textContent = VOICE.on ? 'Listening' : 'Talk out loud'; mic.classList.toggle('on', VOICE.on); }, `mic${VOICE.on ? ' on' : ''}`) : null;
  const working = S.tabs.filter((t) => t.working);
  return el('div', { className: `nt-card nt-james ${kind}` },
    el('div', { className: 'nt-james-head' }, el('span', { className: `chip ${st.look}` }, el('i'), `${S.james}: ${st.word}`), el('span', { className: 'grow' }), btn('His pages', () => go('james'))),
    out, el('div', { className: 'line' }, ask, mic),
    kind === 'full' && working.length ? el('small', { className: 'nt-working', textContent: `Working in: ${working.map((t) => t.title).join(', ')}` }) : null);
}

async function newTabPage(box) {
  clearInterval(NT.clockTimer);
  const s = ntSet(), owner = S.owner ?? '';
  const hour = new Date().getHours(), part = hour < 5 ? 'Up late' : hour < 12 ? 'Morning' : hour < 18 ? 'Afternoon' : 'Evening';
  const search = s.ntSearch === 'large' ? el('div', { className: 'nt-search' }, icon('search'), el('input', { id: 'start', className: 'text', placeholder: 'Search or type an address', spellcheck: false, autocomplete: 'off' })) : null;
  const input = search?.querySelector('input');
  if (input) input.onkeydown = (e) => { if (e.key === 'Enter' && input.value.trim()) go('go', input.value); };
  // shortcuts: the bookmarks, as many as the rows and columns hold, then a + to add one
  const n = s.ntRows * s.ntCols, marks = S.bookmarks.slice(0, Math.max(0, n - 1));
  const tile = (b, i) => {
    const host = hostOf(b.url).replace(/^www\./, ''), t = el('button', { className: 'nt-tile', title: b.url, onclick: (e) => (e.ctrlKey ? go('openBeside', b.url) : go('go', b.url)) });
    t.style.setProperty('--tile-h', tileHue(host)); t.style.animationDelay = `${i * 25}ms`;
    const img = iconFor(b.url) ? el('img', { src: iconFor(b.url), alt: '', onerror() { this.replaceWith(el('span', { className: 'letter', textContent: host[0]?.toUpperCase() ?? '?' })); } }) : el('span', { className: 'letter', textContent: host[0]?.toUpperCase() ?? '?' });
    t.append(el('span', { className: 'ico' }, img), el('span', { className: 'nm', textContent: b.title }));
    if (s.ntShortcuts === 'list') t.append(el('small', { textContent: host }));
    t.oncontextmenu = (e) => { e.preventDefault(); go('tileMenu', b.url); };
    return t;
  };
  const add = el('button', { className: 'nt-tile add', title: 'Add a shortcut', onclick: () => { add.replaceWith(addForm()); } }, el('span', { className: 'ico' }, icon('plus')), el('span', { className: 'nm', textContent: 'Add' }));
  const addForm = () => { const u = el('input', { className: 'text', placeholder: 'example.com' }), nm = el('input', { className: 'text', placeholder: 'Name (optional)' }); const f = el('div', { className: 'nt-add' }, u, nm, btn('Add', () => { if (u.value.trim()) go('addMark', u.value.trim(), nm.value.trim()); }, 'go')); setTimeout(() => u.focus()); return f; };
  const tiles = s.ntShortcuts === 'off' ? null : el('div', { className: `nt-tiles ${s.ntShortcuts}` }, ...marks.map(tile), add);
  if (tiles) tiles.style.setProperty('--cols', s.ntCols);
  // recent pages and downloads
  const recent = s.ntRecent ? await window.browser.ask('history', '').then((h) => { const seen = new Set(); return (h ?? []).filter((v) => !seen.has(v.url) && seen.add(v.url)).slice(0, s.ntRecent); }).catch(() => []) : [];
  if (!box.isConnected || !front()?.blank || S.panel || inJames()) return;
  const recentBox = recent.length ? el('div', { className: 'nt-card nt-recent' }, el('h2', { className: 'label', textContent: 'Pick up where you left off' }),
    ...recent.map((v) => el('button', { className: 'row', onclick: () => go('go', v.url) }, el('img', { src: iconFor(v.url), alt: '', onerror() { this.style.visibility = 'hidden'; } }), el('div', { className: 'main' }, el('b', { textContent: v.title }), el('small', { textContent: hostOf(v.url) })), el('time', { textContent: new Date(v.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) }), v.by === S.james ? el('span', { className: 'by', textContent: S.james }) : null))) : null;
  const dl = s.ntDownloads && S.downloads.length ? el('div', { className: 'nt-card nt-downloads' }, el('h2', { className: 'label', textContent: 'Downloads' }),
    ...S.downloads.slice(0, 3).map((d) => el('button', { className: 'row', onclick: () => (d.state === 'done' ? go('download', d.id, 'open') : go('panel', 'downloads')) }, icon('down'), el('div', { className: 'main' }, el('b', { textContent: d.name }), el('small', { textContent: d.state === 'done' ? size(d.got) : d.state })), d.state === 'coming in' && d.size ? el('progress', { max: d.size, value: d.got }) : null))) : null;
  const clock = ntClock(), readout = s.ntReadout ? await ntReadout() : null;
  const head = el('div', { className: 'nt-head' }, clock, s.ntDate ? el('div', { className: 'nt-date', textContent: new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) }) : null,
    s.ntGreeting && owner ? el('div', { className: 'nt-greet', textContent: `${part}, ${owner}` }) : null);
  const page = el('div', { className: `nt ${s.ntLayout}` }, ntFlourish(),
    el('div', { className: 'nt-main' }, head, search, s.ntLayout === 'minimal' ? null : tiles),
    s.ntLayout === 'minimal' ? null : el('div', { className: 'nt-side' }, ntJamesCard(s.ntJames), recentBox, dl, readout));
  if (s.ntBackdrop === 'picture' && s.ntPicture) { page.classList.add('picture'); page.style.backgroundImage = `linear-gradient(rgba(0,0,0,var(--nt-dim)), rgba(0,0,0,var(--nt-dim))), url("${s.ntPicture}")`; }
  if (s.ntBackdrop === 'solid') page.classList.add('solid');
  box.replaceChildren(page);
  if (clock?.tick || readout) NT.clockTimer = setInterval(() => { if (!clock?.isConnected && !readout?.isConnected) { clearInterval(NT.clockTimer); return; } clock?.tick?.(); if (readout && Date.now() % 30000 < 1000) readout.refresh(); }, 1000);
  if (input && document.hasFocus()) input.focus();
}
// The theme changed while the new tab page is showing: lay it out again.
window.theme?.on(() => { const b = $('under'); if (b?.dataset.kind === 'newtab' && S) newTabPage(b); });
