// Menu → Look: the browser's themes (looks.js). Taken from Fast Jarvis's Settings / Look and made much larger:
//   - a strip of every state at once (tabs, address bar, buttons, toggles, toasts, a card, James's chip), and
//     "Play states" to run loading, thinking, speaking and done,
//   - the gallery: every theme as a live miniature of the browser (its texture painted small, its motion running at a
//     quarter of the speed), filters, favourites, "In use" and "N changed"; hovering one shows it on the whole window,
//   - tuning the theme in use: every setting in fourteen groups, each changing the window as it moves, a "Changed"
//     filter with an undo for each, a search over all of them, and "Back to its own settings" per group and in all,
//   - your own themes: duplicate, rename, delete, save to a file, open one, and "Make one up" within the rules,
//   - time of day (follow Windows, sunrise and sunset, or set times) and each site's own accent.
const LOOK = { filter: 'all', find: '', changedOnly: false, open: new Set(['colours']), minis: [], raf: 0 };
const lk = (...a) => window.browser.do('look', ...a);
const LS = () => window.theme.state;

function lookPage(box) {
  const L = LS(); if (!L) { box.replaceChildren(nothing('The themes are still loading.')); return; }
  stopMinis();
  const page = el('div', { className: 'sheet wide look' });
  box.replaceChildren(page);
  drawLook(page);
}
// Drawn again when the themes change, keeping where the page was scrolled to and what was open.
window.theme?.on(() => {
  const page = document.querySelector('.sheet.look'); if (!page || LOOK.dragging) return;
  const y = $('under').scrollTop, focus = document.activeElement?.dataset?.key;
  drawLook(page);
  $('under').scrollTop = y;
  if (focus) document.querySelector(`[data-key="${focus}"]`)?.focus();
});

function drawLook(page) {
  const L = LS(), s = window.theme.current();
  stopMinis();
  page.replaceChildren(
    el('h1', {}, 'Look', el('span', { className: 'grow' }), el('span', { className: 'look-now', textContent: `${s.name}${L.schedule.mode !== 'off' ? ` · ${L.day ? 'day' : 'night'}` : ''}` }), done()),
    statesStrip(s), gallery(L, s), tuning(L, s), yours(L, s), timeOfDay(L), sites(L));
  startMinis();
}

// ---- The live strip: every state at once ----
function statesStrip(s) {
  const tab = (cls, text, extra = []) => el('div', { className: `tab ${cls}` }, el('span', { className: cls.includes('busy') ? 'spin' : 'dot' }), el('span', { className: 'name', textContent: text }), ...extra);
  const chip = (cls, text) => el('span', { className: `chip ${cls}` }, el('i'), text);
  const strip = el('div', { className: 'look-states fr-card' },
    el('div', { className: 'ls-row' }, el('span', { className: 'label', textContent: 'Tabs' }), el('div', { className: 'ls-tabs' },
      tab('front', 'Front tab'), tab('', 'Other tab'), tab('hoverish', 'Hover'), tab('busy', 'Loading', [el('span', { className: 'bar' })]), tab('', 'Playing', [el('span', { className: 'snd' }, el('span', { className: 'bars' }, el('i'), el('i'), el('i')))]), tab('his-tab acting', `${S.james}'s tab`, [el('span', { className: 'his', textContent: S.james })]))),
    el('div', { className: 'ls-row' }, el('span', { className: 'label', textContent: 'Address' }), el('div', { className: 'ls-addr' },
      el('div', { className: 'ls-where' }, el('span', { className: 'ls-site good' }, icon('lock')), el('b', { textContent: 'example.com' }), el('span', { textContent: '/page' })),
      el('div', { className: 'ls-where focus' }, el('span', { textContent: 'typing an address|' })),
      el('div', { className: 'ls-where' }, el('span', { className: 'ls-site bad' }, icon('open'), ' Not secure'), el('b', { textContent: 'plain-site.net' })))),
    el('div', { className: 'ls-row' }, el('span', { className: 'label', textContent: 'Controls' }), el('div', { className: 'line' },
      el('button', { className: 'btn go', textContent: 'Main' }), el('button', { className: 'btn', textContent: 'Second' }), el('button', { className: 'btn red', textContent: 'Remove' }),
      el('input', { type: 'checkbox', className: 'switch', checked: true, title: 'On' }), el('input', { type: 'checkbox', className: 'switch', title: 'Off' }), el('input', { className: 'text', placeholder: 'A field', style: '' }))),
    el('div', { className: 'ls-row' }, el('span', { className: 'label', textContent: 'Messages' }), el('div', { className: 'line' },
      el('span', { className: 'ls-toast good', textContent: 'Saved' }), el('span', { className: 'ls-toast info', textContent: 'Version ready' }), el('span', { className: 'ls-toast james', textContent: `From ${S.james}` }), el('span', { className: 'ls-toast bad', textContent: 'Couldn\'t load' }))),
    el('div', { className: 'ls-row' }, el('span', { className: 'label', textContent: S.james }), el('div', { className: 'line ls-chips' }, chip('good', 'On'), chip('busy thinking', 'Thinking'), chip('busy speaking', 'Speaking'), chip('off', 'Off')),
      el('span', { className: 'grow' }), btn('Play states', () => playStates(strip))),
    el('div', { className: 'ls-card look-card' }, el('span', { className: 'stencil', textContent: 'PANEL 03' }), el('b', { textContent: 'A card in this theme\'s frame' }), el('small', { textContent: `${s.name} · ${s.mode} · ${s.frame} frame` })));
  return strip;
}
function playStates(strip) {
  const steps = [['Loading', 'busy'], ['Thinking', 'busy thinking'], ['Speaking', 'busy speaking'], ['Done', 'good']];
  const c = strip.querySelector('.ls-chips .chip'), t = strip.querySelector('.ls-tabs .tab.front');
  steps.forEach(([w, cls], i) => setTimeout(() => {
    c.className = `chip ${cls}`; c.replaceChildren(el('i'), w);
    t.classList.toggle('busy', i === 0); t.querySelector('.dot, .spin').className = i === 0 ? 'spin' : 'dot';
    if (i === 0) window.backdrop?.event(1); if (i === 2) window.backdrop?.said(); if (i === 3) window.backdrop?.loaded();
  }, i * 1500));
}

// ---- The gallery ----
const FILTERS = { all: 'All', light: 'Light', dark: 'Dark', favs: 'Favourites', industrial: 'Industrial', clean: 'Clean', space: 'Space and sea', mine: 'Yours' };
function gallery(L, s) {
  const pick = el('div', { className: 'look-pick' }, ...Object.entries(FILTERS).map(([k, v]) => el('button', { className: k === LOOK.filter ? 'on' : '', textContent: v, onclick: () => { LOOK.filter = k; drawLook(document.querySelector('.sheet.look')); } })));
  const keep = (t) => ({ all: true, light: t.mode === 'light', dark: t.mode === 'dark', favs: L.favs.includes(t.id), industrial: t.kind === 'industrial', clean: t.kind === 'clean', space: t.kind === 'space' || t.kind === 'sea', mine: Boolean(t.mine) })[LOOK.filter];
  const list = [...L.themes].sort((a, b) => (L.favs.includes(b.id) - L.favs.includes(a.id))).filter(keep);
  const recent = L.recent.filter((id) => id !== s.id).map((id) => L.themes.find((t) => t.id === id)).filter(Boolean);
  return el('section', { className: 'look-gallery' },
    el('h2', { className: 'label', textContent: 'Themes' }), pick,
    recent.length && LOOK.filter === 'all' ? el('p', { className: 'look-recent' }, 'Recent: ', ...recent.map((t) => el('button', { className: 'linkish', textContent: t.name, onclick: () => lk('pick', t.id) }))) : null,
    list.length ? el('div', { className: 'look-themes' }, ...list.map((t) => themeCard(t, L, s))) : nothing(LOOK.filter === 'mine' ? 'None yet. "Duplicate" below makes one from the theme in use.' : 'None here.'));
}
// The CSS variables a miniature needs, from a theme's own values.
function miniVars(node, t) {
  const light = t.mode === 'light', mixc = (a, b, k) => { const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); const x = p(a), y = p(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(',')})`; };
  const v = { '--bg': t.bg, '--card': t.panel, '--panel': t.panel, '--line': t.line, '--text': t.text, '--muted': t.text2, '--blue': t.accent, '--teal': t.james, '--green': t.good, '--red': t.bad,
    '--strip': mixc(t.bg, light ? '#0f1b33' : '#000000', light ? 0.05 : 0.25), '--field': mixc(t.panel, t.bg, 0.55), '--blue-soft': mixc(t.panel, t.accent, light ? 0.1 : 0.18), '--r': `${Math.min(t.corners, 8)}px`, '--font-head': t.headFont };
  for (const [k, x] of Object.entries(v)) node.style.setProperty(k, x);
  node.dataset.mode = t.mode; node.dataset.frame = t.frame; node.dataset.tabshape = t.tabShape;
}
function themeCard(t, L, s) {
  const inUse = t.id === s.id, mini = el('div', { className: 'look-mini', 'aria-hidden': 'true' });
  miniVars(mini, t);
  const tex = el('canvas', { className: 'mini-tex' }), mo = el('canvas', { className: 'mini-mo' });
  mini.append(tex, mo,
    el('div', { className: 'm-strip' }, el('i', { className: 'm-tab front' }), el('i', { className: 'm-tab' }), el('i', { className: 'm-tab his' })),
    el('div', { className: 'm-bar' }, el('i', { className: 'm-ic' }), el('i', { className: 'm-ic' }), el('i', { className: 'm-addr' }), el('i', { className: 'm-chip' })),
    el('div', { className: 'm-body' }, el('div', { className: 'm-tiles' }, el('i'), el('i'), el('i'), el('i')), el('div', { className: 'm-card' }, el('i', { className: 'm-h' }), el('i', { className: 'm-l' }), el('i', { className: 'm-l short' }))));
  const changed = t.changed.length, star = el('button', { className: `look-star${L.favs.includes(t.id) ? ' on' : ''}`, title: L.favs.includes(t.id) ? 'Take out of favourites' : 'Favourite (Ctrl+Shift+L goes through favourites)', onclick: (e) => { e.stopPropagation(); lk('fav', t.id); } }, icon('star'));
  const more = el('button', { className: 'look-more', title: 'More', onclick: (e) => { e.stopPropagation(); go('lookMenu', t.id); } }, icon('menu'));
  const card = el('div', { className: `look-theme${inUse ? ' on' : ''}`, tabIndex: 0, role: 'button', 'aria-pressed': String(inUse), title: t.note },
    mini, el('div', { className: 'look-name' }, el('span', { textContent: t.name }), inUse ? el('span', { className: 'tag window', textContent: 'In use' }) : null, changed ? el('span', { className: 'tag', textContent: `${changed} changed` }) : null, el('span', { className: 'grow' }), star, more),
    el('small', { className: 'look-note', textContent: t.note }));
  let hover = 0;
  card.onmouseenter = () => { hover = setTimeout(() => window.theme.preview(t.id), 350); };
  card.onmouseleave = () => { clearTimeout(hover); window.theme.unpreview(); };
  card.onclick = () => { clearTimeout(hover); window.theme.unpreview(); lk('pick', t.id); };
  card.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); card.onclick(); } };
  LOOK.minis.push({ t, mini, tex, mo });
  return card;
}
// The miniatures: textures painted once; motion run for the ones on screen, at a quarter of the speed, 24 times a second.
function startMinis() {
  const hexc = (h) => { const n = parseInt(String(h).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const io = new IntersectionObserver((es) => { for (const e of es) { const m = LOOK.minis.find((x) => x.mini === e.target); if (m) m.visible = e.isIntersecting; } });
  for (const m of LOOK.minis) {
    io.observe(m.mini);
    requestAnimationFrame(() => {
      const w = m.mini.clientWidth || 260, h = m.mini.clientHeight || 150;
      if (window.textures.names.includes(m.t.texture)) { m.tex.style.opacity = String(Math.min(1, m.t.texStrength + 0.1)); window.textures.paint(m.tex, m.t.texture, { w, h, dpr: Math.min(2, devicePixelRatio || 1), light: m.t.mode === 'light', accent: hexc(m.t.accent), accent2: hexc(m.t.accent2), scale: 0.45 * (m.t.texScale || 1) }); }
      m.motion = window.makeMotion(m.mo); m.motion.size(w, h); m.motion.theme({ ...m.t, speed: (m.t.speed || 1) * 0.25, amount: 0.8 }); m.motion.frame(performance.now());
    });
  }
  LOOK.io = io;
  let lastT = 0;
  const loop = (t) => {
    LOOK.raf = requestAnimationFrame(loop);
    if (t - lastT < 41 || document.hidden || document.documentElement.dataset.anim === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    lastT = t;
    for (const m of LOOK.minis) if (m.visible && m.motion) m.motion.frame(t);
  };
  LOOK.raf = requestAnimationFrame(loop);
}
function stopMinis() { cancelAnimationFrame(LOOK.raf); LOOK.io?.disconnect(); LOOK.minis = []; }

// ---- Tuning the theme in use ----
const DELAYED = new Set(['range', 'color']);
function control(key, o, s, own) {
  const v = s[key], at = (x) => lk('set', key, x);
  let c;
  if (o.type === 'toggle') c = el('input', { type: 'checkbox', className: 'switch', checked: Boolean(v), onchange: (e) => at(e.target.checked) });
  else if (o.type === 'range') {
    const out = el('span', { className: 'num look-val', textContent: `${+Number(v).toFixed(2)}${o.unit ?? ''}` });
    const r = el('input', { type: 'range', min: o.min, max: o.max, step: o.step, value: v });
    let t = 0;
    r.oninput = () => { out.textContent = `${+Number(r.value).toFixed(2)}${o.unit ?? ''}`; LOOK.dragging = true; clearTimeout(t); t = setTimeout(() => at(Number(r.value)), 60); };
    r.onchange = () => { LOOK.dragging = false; at(Number(r.value)); };
    c = el('div', { className: 'look-range' }, r, out);
  } else if (o.type === 'pick') {
    const n = Object.keys(o.values).length;
    c = n <= 4 ? el('div', { className: 'look-seg' }, ...Object.entries(o.values).map(([k, l]) => el('button', { className: k === v ? 'on' : '', textContent: l, onclick: () => at(k) })))
      : el('select', { onchange: (e) => at(e.target.value) }, ...Object.entries(o.values).map(([k, l]) => el('option', { value: k, textContent: l, selected: k === v })));
  } else if (o.type === 'many') {
    c = el('div', { className: 'look-many' }, ...Object.entries(o.values).map(([k, l]) => { const b = el('label', { className: `look-chk${v.includes(k) ? ' on' : ''}` }, el('input', { type: 'checkbox', checked: v.includes(k), onchange: (e) => at(e.target.checked ? [...v, k] : v.filter((x) => x !== k)) }), l); return b; }));
  } else if (o.type === 'color') {
    const sw = el('input', { type: 'color', value: v });
    const tx = el('input', { className: 'text look-hex', value: v, spellcheck: false, maxLength: 7 });
    let t = 0;
    sw.oninput = () => { tx.value = sw.value; LOOK.dragging = true; clearTimeout(t); t = setTimeout(() => at(sw.value), 80); };
    sw.onchange = () => { LOOK.dragging = false; at(sw.value); };
    tx.onchange = () => { if (/^#[0-9a-f]{6}$/i.test(tx.value.trim())) at(tx.value.trim()); else tx.value = v; };
    const kids = [sw, tx];
    if (o.text) { // how well it reads: against the background and the panels, with a fix when it's under 4.5 to 1
      const ratio = Math.min(contrastOf(v, s.bg), contrastOf(v, s.panel)), ok = ratio >= 4.5;
      kids.push(el('span', { className: `look-contrast${ok ? '' : ' bad'}`, title: 'How well it reads against the background and panels (4.5 to 1 or more reads well)', textContent: `${ratio.toFixed(1)}:1` }));
      if (!ok) kids.push(btn('Fix', () => at(fixContrast(v, s))));
    }
    if (key === 'accent') kids.push(btn('Colours from this', () => fromAccent(s)));
    c = el('div', { className: 'look-colour' }, ...kids);
  } else if (o.type === 'picture') {
    const f = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true });
    f.onchange = () => { const file = f.files[0]; if (!file) return; if (file.size > 6e6) { go('toast', 'That picture is over 6 MB. Pick a smaller one.', 'bad'); return; } const r = new FileReader(); r.onload = () => at(r.result); r.readAsDataURL(file); };
    c = el('div', { className: 'line' }, f, btn(v ? 'Change picture' : 'Choose a picture', () => f.click()), v ? btn('Take it off', () => at('')) : null);
  }
  c.dataset.key = key;
  const needs = o.needs && !(o.needs.includes('=') ? String(s[o.needs.split('=')[0]]) === o.needs.split('=')[1] : s[o.needs]);
  const isChanged = s.changed?.includes(key);
  const row = el('div', { className: `set look-set${needs ? ' needs' : ''}${isChanged ? ' changed' : ''}` },
    el('label', {}, o.label, isChanged ? el('button', { className: 'look-undo', title: `Back to ${s.name}'s own (${shown(own[key])})`, onclick: () => lk('undo', key) }, '↺') : null, o.hint ? el('small', { textContent: o.hint }) : null), c);
  if (needs) row.title = 'Turn on the setting above first';
  return row;
}
const shown = (v) => (Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v));
function contrastOf(a, b) { const l = (h) => { const n = parseInt(h.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }; const x = l(a), y = l(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
// Lighter on a dark theme, darker on a light one, until it reads at 4.5 to 1 against both.
function fixContrast(v, s) {
  let n = parseInt(v.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const to = s.mode === 'dark' ? 255 : 0;
  for (let i = 0; i < 40; i++) { const h = `#${c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`; if (Math.min(contrastOf(h, s.bg), contrastOf(h, s.panel)) >= 4.6) return h; c = c.map((x) => x + (to - x) * 0.08); }
  return s.mode === 'dark' ? '#f2f5f9' : '#111820';
}
// Every colour from the accent alone: tinted neutrals and lighter and darker steps of it.
function fromAccent(s) {
  const [h, sat] = hslOf(s.accent), dark = s.mode === 'dark', set = (k, l, sa = sat) => lk('set', k, hslHex(h, sa, l));
  if (dark) { set('bg', 6, sat * 0.4); set('panel', 11, sat * 0.35); set('line', 22, sat * 0.3); set('text', 92, 20); set('text2', 64, 14); set('accent2', 78); }
  else { set('bg', 95, sat * 0.3); set('panel', 99, sat * 0.2); set('line', 84, sat * 0.25); set('text', 13, 30); set('text2', 38, 14); set('accent2', 34); }
}
function hslOf(hx) { let [r, g, b] = [1, 3, 5].map((i) => parseInt(hx.slice(i, i + 2), 16) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; if (mx === mn) return [0, 0, l * 100]; const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); const hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [hh * 60, s * 100, l * 100]; }
function hslHex(h, s, l) { s /= 100; l /= 100; const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); return `#${[f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`; }

function tuning(L, s) {
  const own = L.own[s.id] ?? s, find = LOOK.find.toLowerCase();
  const search = el('input', { className: 'text', placeholder: 'Find a setting (glow, tabs, corners…)', value: LOOK.find, oninput: (e) => { LOOK.find = e.target.value; const p = document.querySelector('.sheet.look'); const y = $('under').scrollTop; drawLook(p); $('under').scrollTop = y; const i = document.querySelector('.look-find input'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } });
  const onlyChanged = el('label', { className: `look-chk${LOOK.changedOnly ? ' on' : ''}` }, el('input', { type: 'checkbox', checked: LOOK.changedOnly, onchange: (e) => { LOOK.changedOnly = e.target.checked; drawLook(document.querySelector('.sheet.look')); } }), `Only what's changed (${s.changed?.length ?? 0})`);
  const groups = L.groups.map(([g, title, opts]) => {
    const keys = Object.entries(opts).filter(([k, o]) => (!find || `${o.label} ${o.hint ?? ''} ${title} ${k}`.toLowerCase().includes(find)) && (!LOOK.changedOnly || s.changed?.includes(k)));
    if (!keys.length) return null;
    const changedHere = keys.filter(([k]) => s.changed?.includes(k)).length;
    const d = el('details', { className: 'look-group', open: LOOK.open.has(g) || Boolean(find) || LOOK.changedOnly },
      el('summary', {}, el('b', { textContent: title }), el('small', { textContent: ` ${keys.length} setting${keys.length === 1 ? '' : 's'}${changedHere ? `, ${changedHere} changed` : ''}` })),
      ...keys.map(([k, o]) => control(k, o, s, own)),
      changedHere ? el('div', { className: 'line end' }, btn('Back to its own settings', () => lk('reset', s.id, g))) : null);
    d.ontoggle = () => { if (d.open) LOOK.open.add(g); else LOOK.open.delete(g); };
    return d;
  }).filter(Boolean);
  return el('section', { className: 'look-tune' },
    el('h2', { className: 'label' }, `Tune ${s.name}`, el('span', { className: 'grow' }), s.changed?.length ? btn('Back to its own settings', () => lk('reset', s.id)) : null),
    el('p', { className: 'empty', textContent: `Every change shows at once and is kept for ${s.name} only, so each theme can be tuned and switched between.` }),
    el('div', { className: 'line look-find' }, search, onlyChanged), ...(groups.length ? groups : [nothing('No setting matches.')]));
}

// ---- Your own themes ----
function yours(L, s) {
  return el('section', { className: 'look-yours' }, el('h2', { className: 'label', textContent: 'Your own themes' }),
    el('div', { className: 'line' },
      btn(`Duplicate ${s.name}`, () => lk('duplicate', s.id)), s.mine ? btn('Rename', () => go('lookRename', s.id)) : null,
      btn('Save to a file', () => go('lookExport', s.id)), btn('Open a theme file', () => go('lookImport')), btn('Make one up', () => lk('randomise'))),
    el('p', { className: 'empty', textContent: '"Make one up" builds a look from navy, blue, teal and green, with a texture, motion and frame that go together, and checks it reads well. "Back to its own settings" undoes it.' }));
}

// ---- Time of day ----
function timeOfDay(L) {
  const sc = L.schedule, opt = (id) => el('option', { value: id, textContent: L.themes.find((t) => t.id === id)?.name ?? id }), themes = L.themes.map((t) => t.id);
  const sel = (k) => { const x = el('select', { onchange: (e) => lk('schedule', { [k]: e.target.value }) }, ...themes.map(opt)); x.value = sc[k]; return x; };
  const time = (k) => el('input', { type: 'time', className: 'text', value: sc[k].padStart(5, '0'), onchange: (e) => lk('schedule', { [k]: e.target.value }) });
  const lat = el('input', { className: 'text look-num', placeholder: 'Latitude', value: L.location?.lat ?? '' }), lon = el('input', { className: 'text look-num', placeholder: 'Longitude', value: L.location?.lon ?? '' });
  const mins = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  const [a, b] = sc.mode === 'sun' && L.sun ? [L.sun.rise, L.sun.set] : [mins(sc.dayAt), mins(sc.nightAt)];
  const line = el('div', { className: 'look-day' });
  line.style.setProperty('--a', `${(a / 1440) * 100}%`); line.style.setProperty('--b', `${(b / 1440) * 100}%`); line.style.setProperty('--now', `${((new Date().getHours() * 60 + new Date().getMinutes()) / 1440) * 100}%`);
  line.append(el('i', { className: 'now' }), ...['0:00', '6:00', '12:00', '18:00', '24:00'].map((t) => el('span', { textContent: t })));
  const modes = { off: 'Off', windows: 'Follow Windows', sun: 'Sunrise and sunset', times: 'Set times' };
  return el('section', { className: 'look-time' }, el('h2', { className: 'label', textContent: 'Time of day' }),
    el('div', { className: 'look-seg' }, ...Object.entries(modes).map(([k, l]) => el('button', { className: k === sc.mode ? 'on' : '', textContent: l, onclick: () => lk('schedule', { mode: k }) }))),
    sc.mode === 'off' ? el('p', { className: 'empty', textContent: 'The theme you pick stays all day.' }) : el('div', {},
      el('div', { className: 'set' }, el('label', {}, 'Day theme'), sel('day')), el('div', { className: 'set' }, el('label', {}, 'Night theme'), sel('night')),
      sc.mode === 'times' ? el('div', { className: 'set' }, el('label', {}, 'Day starts, night starts'), el('div', { className: 'line' }, time('dayAt'), time('nightAt'))) : null,
      sc.mode === 'sun' ? el('div', { className: 'set' }, el('label', {}, 'Your place', el('small', { textContent: L.sun ? `Sunrise ${clockOf(L.sun.rise)}, sunset ${clockOf(L.sun.set)} today. Worked out here; your place isn't sent anywhere for this.` : 'Latitude and longitude, from any map. Kept on this PC.' })), el('div', { className: 'line' }, lat, lon, btn('Save', () => lk('location', lat.value, lon.value)))) : null,
      sc.mode !== 'windows' ? line : null,
      el('p', { className: 'empty', textContent: 'The change happens as a slow four-minute fade.' })));
}
const clockOf = (m) => { m = ((Math.round(m) % 1440) + 1440) % 1440; return new Date(2000, 0, 1, Math.floor(m / 60), m % 60).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };

// ---- Sites ----
function sites(L) {
  const rows = Object.entries(L.sites).map(([host, v]) => el('div', { className: 'row' },
    el('span', { className: 'look-dot' }), el('div', { className: 'main plain' }, el('b', { textContent: host }), el('small', { textContent: `${v.accent ? (v.accent === 'auto' ? 'Colour from its icon' : `Accent ${v.accent}`) : 'Theme colour'}${v.dark !== undefined ? `, asked for ${v.dark ? 'dark' : 'light'} pages` : ''}` })),
    btn('Remove', () => lk('site', host, { accent: null, dark: null }))));
  rows.forEach((r, i) => { const v = Object.values(L.sites)[i]; if (v.accent && v.accent !== 'auto') r.querySelector('.look-dot').style.background = v.accent; });
  return el('section', { className: 'look-sites' }, el('h2', { className: 'label', textContent: 'Sites' }),
    el('div', { className: 'set' }, el('label', {}, 'Each site in its own colour', el('small', { textContent: 'Tabs of a site take a colour from its icon while in front, kept to navy, blue, teal and green.' })), el('input', { type: 'checkbox', className: 'switch', checked: L.autoSite, onchange: (e) => lk('autoSite', e.target.checked) })),
    el('div', { className: 'set' }, el('label', {}, 'Ask sites for dark pages with a dark theme', el('small', { textContent: 'Sites that have a dark look of their own show it. Nothing is repainted.' })), el('input', { type: 'checkbox', className: 'switch', checked: L.darkPages, onchange: (e) => lk('darkPages', e.target.checked) })),
    el('p', { className: 'empty', textContent: 'To give one site its own colour, click the padlock in the address bar on that site.' }), ...rows);
}
