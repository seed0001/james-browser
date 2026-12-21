// Analytics: what's been done in the browser, from record.js. All of it is on this PC. And the Extensions page.
const A = { days: 7, table: false };
const big = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : Math.round(n).toLocaleString('en-US'));
const weight = (kb) => (kb >= 1048576 ? `${(kb / 1048576).toFixed(1)} GB` : kb >= 1024 ? `${(kb / 1024).toFixed(kb > 10240 ? 0 : 1)} MB` : `${Math.round(kb)} KB`);
const dayName = (k, o = { weekday: 'short', month: 'short', day: 'numeric' }) => new Date(`${k}T12:00`).toLocaleDateString('en-US', o);
// One small box that says what the pointer is on.
function tip(node, text) {
  node.onmouseenter = node.onmousemove = (e) => { let t = $('tip'); if (!t) { t = el('div', { id: 'tip' }); document.body.append(t); } t.textContent = text; t.hidden = false; const r = t.getBoundingClientRect(); t.style.left = `${Math.max(6, Math.min(innerWidth - r.width - 6, e.clientX + 12))}px`; t.style.top = `${e.clientY + 18 + r.height > innerHeight ? e.clientY - r.height - 10 : e.clientY + 18}px`; };
  node.onmouseleave = () => { const t = $('tip'); if (t) t.hidden = true; };
  return node;
}
// Bars across, longest first: a name, the bar, the number at its end.
function bars(list, say, press) {
  const most = Math.max(1, ...list.map((x) => x.n));
  return el('div', { className: 'bars-h' }, ...list.map((x) => { const f = el('i'); f.style.width = `${Math.max(0.6, (x.n / most) * 100)}%`; return tip(el(press ? 'button' : 'div', { className: 'bh', ...(press && { onclick: () => press(x) }) }, el('span', { className: 'nm', textContent: x.name }), el('span', { className: 'tr' }, f), el('span', { className: 'num', textContent: say(x.n) })), `${x.name}: ${say(x.n)}`); }));
}
// Days as columns, with the most in the day marked at the side.
function columns(days, key, say) {
  const most = Math.max(1, ...days.map((d) => d[key])), every = Math.ceil(days.length / 10);
  return el('div', { className: 'cols' }, el('span', { className: 'top num', textContent: say(most) }), el('div', { className: 'cw' }, ...days.map((d, i) => { const b = el('i'); b.style.height = `${d[key] ? Math.max(1.5, (d[key] / most) * 100) : 0}%`; return tip(el('div', { className: 'c' }, el('div', { className: 'cb' }, b), el('small', { textContent: i % every === 0 ? dayName(d.day, days.length > 7 ? { month: 'short', day: 'numeric' } : { weekday: 'short' }) : '' })), `${dayName(d.day)}: ${lasted(d.ms)}, ${times(d.visits, 'visit')}`); })));
}
function hoursGrid(h, measured) {
  const most = Math.max(1, ...h.flat()), names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], hour = (i) => `${i % 12 || 12} ${i < 12 ? 'am' : 'pm'}`;
  return el('div', { className: 'hg' }, el('span'), ...Array.from({ length: 24 }, (_, i) => el('small', { textContent: i % 3 === 0 ? hour(i) : '' })), ...names.flatMap((d, r) => [el('small', { textContent: d }), ...h[r].map((v, i) => { const c = el('i'); c.style.setProperty('--v', v ? `${Math.round(14 + 86 * Math.sqrt(v / most))}%` : '0%'); return tip(c, `${d}, ${hour(i)}: ${measured ? lasted(v) : times(v, 'visit')}`); })]));
}
// Today from midnight to now, each stretch of a site where it was.
function dayLine(today) {
  const start = new Date().setHours(0, 0, 0, 0), line = el('div', { className: 'dl' });
  for (const t of today) { const b = el('i'); b.style.left = `${((t.at - start) / 864e5) * 100}%`; b.style.width = `max(2px, ${(t.ms / 864e5) * 100}%)`; line.append(tip(b, `${t.site}, ${clock(t.at)}: ${lasted(t.ms)}`)); }
  return el('div', {}, line, el('div', { className: 'dlh' }, ...['12 am', '6 am', '12 pm', '6 pm', '12 am'].map((x) => el('small', { textContent: x }))));
}
const trailOf = (h, most = 12) => el('ol', { className: 'trail' }, ...h.path.slice(0, most).map((p) => el('li', {}, el('button', { title: p.url, onclick: () => go('openAt', p.url) }, el('b', { textContent: p.title }), el('small', { textContent: p.site })))), h.path.length > most ? el('li', { className: 'empty', textContent: `and ${h.path.length - most} more` }) : null);

async function analyticsPage(box) {
  const s = await window.browser.ask('stats', A.days); if (S.panel !== 'analytics' || !s) return;
  const n = s.now, b = s.before, timed = s.measured;
  const tile = (name, value, now, was, more) => { const d = was > 0 && now !== undefined ? Math.round(((now - was) / was) * 100) : null; return el('div', { className: 'st' }, el('small', { textContent: name }), el('b', { className: 'num', textContent: value }), el('small', { textContent: d !== null ? `${d >= 0 ? '+' : ''}${d.toLocaleString('en-US')}% on the ${A.days === 1 ? 'day' : `${A.days} days`} before` : more ?? '' })); };
  const card = (title, sub, ...kids) => el('section', { className: 'ac' }, el('h2', { textContent: title }), sub ? el('p', { textContent: sub }) : null, ...kids);
  const wide = (c) => { c.classList.add('w'); return c; };
  const table = (heads, rows) => el('div', { className: 'tw' }, el('table', {}, el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', { textContent: h })))), el('tbody', {}, ...rows.map(([url, ...c]) => el('tr', { onclick: () => url && go('openAt', url), title: url ?? '' }, ...c.map((x) => el('td', { textContent: x })))))));
  const orNone = (list, fn, text) => (list.length ? fn() : nothing(text));
  const HOW = { link: 'Followed a link', opened: 'Typed or opened', search: 'Searched', back: 'Went back or forward', restored: 'Still open from last time' };
  const clear = el('button', { className: 'btn red', textContent: 'Clear it all' }); clear.onclick = () => { if (clear.dataset.sure) { go('clear', 'history'); setTimeout(() => analyticsPage(box), 300); } else { clear.dataset.sure = '1'; clear.textContent = 'Click again: clears the history too'; } };
  const top = box.scrollTop;
  box.replaceChildren(el('div', { className: 'sheet analytics' },
    el('h1', {}, 'Analytics', el('span', { className: 'grow' }), el('div', { className: 'seg' }, ...[[1, 'Today'], [7, '7 days'], [30, '30 days'], [90, '90 days'], [0, 'All']].map(([d, t]) => el('button', { className: d === A.days ? 'on' : '', textContent: t, onclick: () => { A.days = d; analyticsPage(box); } }))), done()),
    s.paused ? el('p', { className: 'note bad', textContent: 'Recording is paused.' }) : null,
    el('div', { className: 'sts' },
      tile('Time on pages', lasted(n.ms), n.ms, b?.ms, s.timed ? `Counted since ${dayName(new Date(s.timed).toLocaleDateString('en-CA'), { month: 'short', day: 'numeric' })}` : 'Counting starts now'), tile('Visits', big(n.visits), n.visits, b?.visits), tile('Sites', big(n.sites), n.sites, b?.sites), tile('Pages', big(n.pages), n.pages, b?.pages), tile('Searches', big(n.searches), n.searches, b?.searches), tile('Days in a row', big(s.streak)),
      tile('Clicks', big(n.clicks), n.clicks, b?.clicks), tile('Keys pressed', big(n.keys), n.keys, b?.keys, 'Counted, never which'), tile('Scrolled', `${big(n.wheel / 96 / 12)} ft`, n.wheel, b?.wheel), tile('Words on pages', big(n.words), n.words, b?.words), tile('Loaded', weight(n.kb), n.kb, b?.kb), tile('Requests', big(n.reqs), n.reqs, b?.reqs),
      tile('Usual page load', n.load ? secs(n.load) : '–'), tile('Tabs opened', big(n.tabs), n.tabs, b?.tabs), tile('Tab switches', big(n.switches), n.switches, b?.switches), tile('Downloads', big(n.downloads), n.downloads, b?.downloads), tile('Pages that failed', big(n.fails), n.fails, b?.fails)),
    el('div', { className: 'acs' },
      wide(card(timed ? 'Time each day' : 'Visits each day', '', columns(s.byDay, timed ? 'ms' : 'visits', timed ? lasted : big))),
      wide(card('Today', 'Midnight to midnight. Rest on a stretch to see the site.', orNone(s.today, () => dayLine(s.today), 'Nothing yet today.'))),
      wide(card('When', timed ? 'Darker is more time.' : 'Darker is more visits.', hoursGrid(s.hours, timed))),
      card('What kind', '', orNone(s.kinds, () => bars(s.kinds, timed ? lasted : big), 'Nothing yet.')),
      card('How you got there', '', orNone(s.how, () => bars(s.how.map((x) => ({ ...x, name: HOW[x.name] ?? x.name })), big), 'Counted from now on.')),
      wide(card('Sites', '', orNone(s.sites, () => table(['Site', 'Time', 'Visits', 'Pages', 'Usual load', 'Loaded'], s.sites.map((x) => [x.url, x.site, x.ms ? lasted(x.ms) : '–', big(x.visits), big(x.pages), x.load ? secs(x.load) : '–', x.kb ? weight(x.kb) : '–'])), 'Nothing yet.'))),
      wide(card('Pages', '', orNone(s.pages, () => table(['Page', 'Time', 'Visits', 'Read down to'], s.pages.map((x) => [x.url, x.title, x.ms ? lasted(x.ms) : '–', big(x.visits), x.depth ? `${x.depth}%` : '–'])), 'Nothing yet.'))),
      card('Slowest sites', 'Average time to load.', orNone(s.slow, () => bars(s.slow.map((x) => ({ name: x.site, n: x.load, url: x.url })), secs, (x) => go('openAt', x.url)), 'Counted from now on.')),
      card('Heaviest sites', 'What they loaded in all.', orNone(s.heavy, () => bars(s.heavy.map((x) => ({ name: x.site, n: x.kb, url: x.url })), weight, (x) => go('openAt', x.url)), 'Counted from now on.')),
      card('Other companies on your pages', 'Who else pages loaded things from, by how many pages.', orNone(s.others, () => bars(s.others, big), 'Counted from now on.')),
      card(`You and ${S.james}`, 'Visits.', orNone(s.who, () => bars(s.who, big), 'Nothing yet.')),
      card('Searches', '', orNone(s.searches, () => el('div', { className: 'qs' }, ...s.searches.map((q) => el('button', { onclick: () => go('openAt', q.url) }, el('span', { textContent: q.q }), el('small', { textContent: `${new URL(q.url).host.replace(/^www\./, '')}, ${dayName(new Date(q.at).toLocaleDateString('en-CA'), { month: 'short', day: 'numeric' })}` })))), 'No searches in this stretch.')),
      card('Longest trail', s.holes[0] ? `${s.holes[0].steps} pages, one link after another, in ${lasted(s.holes[0].ms)}.` : '', s.holes[0] ? trailOf(s.holes[0]) : nothing('No trail of three pages or more yet.')),
      s.fails.length ? card('Didn\'t load', '', table(['Page', 'Why'], s.fails.map((x) => [x.url, x.url, x.why.replace('ERR_', '').replace(/_/g, ' ').toLowerCase()]))) : null),
    el('div', { className: 'line foot' }, el('span', { className: 'empty', textContent: `${big(s.count)} things written down, all on this PC. Never what you type, passwords, or what pages say.` }), el('span', { className: 'grow' }), el('button', { className: 'btn', textContent: s.paused ? 'Start recording again' : 'Pause recording', onclick: () => { go('recordOff', !s.paused); setTimeout(() => analyticsPage(box), 200); } }), clear)));
  box.scrollTop = top;
}

// ---- Extensions ----
const EX = { list: [], asked: false };
function drawExtButtons() {
  if (!changed('extButtons', S.extensions)) return;
  $('exts').replaceChildren(...(S.extensions ?? []).map((x) => {
    const b = el('button', { className: 'icon ext', title: x.title || x.name }, x.icon ? el('img', { src: x.icon, alt: '' }) : el('span', { className: 'dot', textContent: x.name[0] }), x.badge ? el('span', { className: 'badge', textContent: x.badge }) : null);
    if (x.badge && x.color) b.lastChild.style.background = x.color;
    b.onclick = () => { const r = b.getBoundingClientRect(); go('extPress', x.id, { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }); };
    b.oncontextmenu = (e) => { e.preventDefault(); go('extMenu', x.id); };
    return b;
  }));
}
async function extensionsPage(box) {
  if (!EX.asked) { EX.asked = true; EX.list = await window.browser.ask('extensions') ?? []; if (S.panel !== 'extensions') return; }
  const toggle = (label, on, fn, off) => el('label', { className: 'tg' }, el('input', { type: 'checkbox', checked: on, disabled: Boolean(off), onchange: (e) => fn(e.target.checked) }), label);
  const row = (x) => el('section', { className: `ex${x.on ? '' : ' off'}` }, x.icon ? el('img', { src: x.icon, alt: '' }) : el('span', { className: 'dot', textContent: x.name[0] }),
    el('div', { className: 'main' }, el('b', { textContent: x.name }), el('small', { textContent: ` ${x.version}` }), el('p', { textContent: x.about }), x.problem ? el('p', { className: 'note bad', textContent: x.problem }) : null,
      el('details', {}, el('summary', { textContent: 'What it can do' }), el('ul', {}, ...(x.may.length ? x.may : ['Nothing special']).map((t) => el('li', { textContent: t })), ...x.keys.map((t) => el('li', { textContent: t })))),
      el('div', { className: 'line' }, toggle('On', x.on, (v) => go('extOn', x.id, v)), toggle('On the toolbar', x.pinned, (v) => go('extPin', x.id, v), !x.on), x.needsPage ? toggle('Let it use every site', x.every, (v) => go('extEvery', x.id, v)) : null, el('span', { className: 'grow' }), x.options ? btn('Options', () => go('extOptions', x.id)) : null, sureBtn('Remove', 'Click again to remove', () => go('extRemove', x.id)))));
  box.replaceChildren(el('div', { className: 'sheet' }, el('h1', {}, 'Extensions', el('span', { className: 'grow' }), btn('Look for updates', () => go('extUpdate')), btn('Chrome Web Store', () => go('extStore'), 'go'), done()),
    ...(EX.list.length ? EX.list.map(row) : [nothing('No extensions yet. Open the Chrome Web Store, find one and press "Add to Chrome".')])));
}
window.browser.on((what, v) => { if (what === 'extensions' && JSON.stringify(v) !== JSON.stringify(EX.list)) { EX.list = v; EX.asked = true; if (S?.panel === 'extensions') { const box = $('under'), top = box.scrollTop; extensionsPage(box); box.scrollTop = top; } } });
