// The overlay's page (overlay.js): menus, the site card, a small name box, and toasts, in the theme (theme.js paints
// it the same as the window). Keyboard: arrows move through a menu, Enter picks, Escape closes.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
  const layer = $('layer');
  let items = [], at = -1;

  // The layer grows to the window's size as something opens: placed again once it has.
  let placed = null;
  addEventListener('resize', () => { if (placed?.[0].isConnected) placeAt(...placed); });
  function placeAt(box, p) {
    placed = [box, p];
    document.body.append(box);
    const r = box.getBoundingClientRect();
    box.style.left = `${Math.max(6, Math.min(p.x, innerWidth - r.width - 6))}px`;
    box.style.top = `${Math.max(6, Math.min(innerHeight - r.height - 6, p.y + r.height > innerHeight - 6 ? p.y - r.height : p.y))}px`;
    box.style.transformOrigin = `${p.x > innerWidth - r.width - 6 ? 'right' : 'left'} ${p.y + r.height > innerHeight - 6 ? 'bottom' : 'top'}`;
    layer.append(box);
  }
  function menu({ items: list, at: p }) {
    items = []; at = -1;
    const box = el('div', { className: 'menu popup', role: 'menu' });
    for (const it of list) {
      if (it.type === 'separator') { box.append(el('div', { className: 'sep' })); continue; }
      if (it.heading) { box.append(el('div', { className: 'head', textContent: it.label })); continue; }
      const b = el('button', { className: 'item', role: 'menuitem', disabled: !it.enabled, onclick: () => window.browser.pick(it.id) },
        el('span', { className: 'chk', textContent: it.checked ? '✓' : '' }), el('span', { className: 'lbl', textContent: it.label }), el('span', { className: 'acc', textContent: it.accel || '' }));
      b.onmouseenter = () => { at = items.indexOf(b); mark(); };
      box.append(b); if (it.enabled) items.push(b);
    }
    placeAt(box, p);
    box.focus();
  }
  const mark = () => items.forEach((b, i) => b.classList.toggle('on', i === at));

  // The site card: who you're talking to, its own colour, dark pages, zoom, what it may use, its data.
  const SW = ['#2460d8', '#1d4f91', '#0b6fb8', '#4fb3ff', '#0f7c8a', '#19c3b1', '#0f766e', '#1b8a5d', '#3fae7c', '#7fd65a', '#5b8db8', '#4a6382'];
  function site(d) {
    const ans = (v) => window.browser.answer(v);
    const sw = (c) => { const b = el('button', { className: `sw${d.accent === c ? ' on' : ''}`, title: c, onclick: () => ans({ accent: c }) }); b.style.background = c; return b; };
    const custom = el('input', { type: 'color', value: /^#/.test(d.accent ?? '') ? d.accent : '#2460d8', title: 'Any colour (kept to navy, blue, teal and green)' });
    custom.onchange = () => ans({ accent: custom.value });
    const seg = (k, opts, cur) => el('div', { className: 'seg' }, ...opts.map(([v, l]) => el('button', { className: String(cur) === String(v) ? 'on' : '', textContent: l, onclick: () => ans({ [k]: v }) })));
    const box = el('div', { className: 'card popup site', role: 'dialog' },
      el('div', { className: `who ${d.secure ? 'good' : 'bad'}` }, el('b', { textContent: d.host }), el('small', { textContent: d.secure ? 'The connection is secure.' : 'Not secure: what you send here can be read on the way.' })),
      el('div', { className: 'sec' }, el('div', { className: 'lbl', textContent: 'This site\'s colour' }), el('div', { className: 'sws' }, ...SW.map(sw), custom),
        el('div', { className: 'line' }, el('button', { className: `btn small${d.accent === 'auto' ? ' on' : ''}`, textContent: 'From its icon', onclick: () => ans({ accent: 'auto' }) }), el('button', { className: `btn small${!d.accent ? ' on' : ''}`, textContent: 'The theme\'s', onclick: () => ans({ accent: null }) }))),
      el('div', { className: 'sec' }, el('div', { className: 'lbl', textContent: 'Ask it for' }), seg('dark', [['', 'As the theme'], ['light', 'Light pages'], ['dark', 'Dark pages']], d.dark === undefined ? '' : d.dark ? 'dark' : 'light')),
      el('div', { className: 'sec row' }, el('div', { className: 'lbl', textContent: 'Zoom' }), el('div', { className: 'zoom' }, el('button', { className: 'btn small', textContent: '−', onclick: () => ans({ zoom: 'out' }) }), el('span', { className: 'num', textContent: `${d.zoom}%` }), el('button', { className: 'btn small', textContent: '+', onclick: () => ans({ zoom: 'in' }) }), el('button', { className: 'btn small', textContent: '100%', onclick: () => ans({ zoom: 1 }) }))),
      d.perms.length ? el('div', { className: 'sec' }, el('div', { className: 'lbl', textContent: 'It may use' }), ...d.perms.map(([k, yes]) => el('div', { className: 'perm' }, el('span', { textContent: `${k.split('|')[1]}: ${yes ? 'allowed' : 'blocked'}` }), el('button', { className: 'btn small', textContent: 'Ask again', onclick: () => ans({ forget: k }) })))) : null,
      el('div', { className: 'sec line end' }, el('button', { className: 'btn small red', textContent: 'Clear this site\'s data', onclick: (e) => { if (e.target.dataset.sure) ans({ clear: true }); else { e.target.dataset.sure = '1'; e.target.textContent = 'Click again: signs you out here'; } } })));
    placeAt(box, d.at);
  }
  function ask(d) {
    const input = el('input', { className: 'text', value: d.value ?? '', maxLength: 40 });
    const ok = () => { window.browser.answer(input.value); window.browser.close(); };
    input.onkeydown = (e) => { if (e.key === 'Enter') ok(); };
    const box = el('div', { className: 'card popup ask', role: 'dialog' }, el('b', { textContent: d.title }), input, el('div', { className: 'line end' }, el('button', { className: 'btn', textContent: 'Cancel', onclick: () => window.browser.close() }), el('button', { className: 'btn go', textContent: d.ok ?? 'OK', onclick: ok })));
    placeAt(box, d.at); setTimeout(() => { input.focus(); input.select(); });
  }

  // Before an extension goes in, or gets to do more: what it could do, and yes or no.
  function install(d) {
    const yes = el('button', { className: 'btn go', textContent: d.ok ?? 'Allow', disabled: true, onclick: () => window.browser.answer(true) });
    setTimeout(() => { yes.disabled = false; }, 700); // a click meant for the page underneath isn't a yes
    placeAt(el('div', { className: 'card popup install', role: 'dialog' },
      el('div', { className: 'top' }, d.icon ? el('img', { src: d.icon, alt: '' }) : null, el('b', { textContent: d.title })),
      el('div', { className: 'sec' }, el('div', { className: 'lbl', textContent: d.may.length ? 'It will be able to' : 'It asks for nothing special.' }), d.may.length ? el('ul', {}, ...d.may.map((t) => el('li', { textContent: t }))) : null),
      el('div', { className: 'sec line end' }, el('button', { className: 'btn', textContent: 'No', onclick: () => window.browser.close() }), yes)), d.at);
  }

  // Before a tab is recorded: what goes in. The choices are kept for next time.
  function record(d) {
    const v = { sound: d.sound, mic: d.mic, micId: d.micId, micLevel: d.micLevel, cam: false, camId: d.camId, corner: d.corner, // the camera in a corner isn't offered: it gave no picture when tried (2026-12-21)
      quality: d.quality, countdown: d.countdown };
    const pick = (list, cur, set, none) => { const s = el('select', { className: 'text', onchange: () => set(s.value) }, ...(list.length ? list : [{ id: '', name: none }]).map((x) => el('option', { value: x.id, textContent: x.name, selected: x.id === cur }))); return s; };
    const seg = (k, opts) => { const box = el('div', { className: 'seg' }); const paint = () => box.replaceChildren(...opts.map(([val, l]) => el('button', { className: String(v[k]) === String(val) ? 'on' : '', textContent: l, onclick: () => { v[k] = val; paint(); } }))); paint(); return box; };
    const tg = (k, label, more) => { const extra = el('div', { className: 'more' }, ...(more ?? [])); extra.hidden = !v[k]; return el('div', { className: 'opt' }, el('label', { className: 'tg' }, el('input', { type: 'checkbox', checked: v[k], onchange: (e) => { v[k] = e.target.checked; extra.hidden = !v[k]; } }), label), extra); };
    const level = el('input', { type: 'range', min: 0, max: 200, step: 5, value: v.micLevel, oninput: () => { v.micLevel = Number(level.value); lv.textContent = `${level.value}%`; } }), lv = el('span', { className: 'num', textContent: `${v.micLevel}%` });
    const go = el('button', { className: 'btn go rec', textContent: 'Start recording', onclick: () => window.browser.answer({ start: v }) });
    placeAt(el('div', { className: 'card popup record', role: 'dialog' },
      el('div', { className: 'top' }, el('span', { className: 'recdot' }), el('div', {}, el('b', { textContent: 'Record this tab' }), el('small', { textContent: d.title }))),
      el('div', { className: 'sec' },
        tg('sound', 'The tab\'s sound'),
        tg('mic', 'My microphone, to talk over it', [pick(d.mics, v.micId, (x) => { v.micId = x; }, 'No microphone found'), el('div', { className: 'line' }, el('small', { textContent: 'Loudness' }), level, lv)])),
      el('div', { className: 'sec row' }, el('div', { className: 'lbl', textContent: 'Size' }), seg('quality', [['720', '720p'], ['1080', '1080p'], ['1440', '1440p'], ['shown', 'As shown']])),
      el('div', { className: 'sec' }, el('label', { className: 'tg' }, el('input', { type: 'checkbox', checked: v.countdown, onchange: (e) => { v.countdown = e.target.checked; } }), 'Count down from 3 first')),
      el('p', { className: 'note', textContent: 'Only this tab is recorded, even behind other tabs. Saved to your Videos folder. Alt+Shift+R starts and stops it.' }),
      el('div', { className: 'sec line end' }, el('button', { className: 'btn', textContent: 'Cancel', onclick: () => window.browser.close() }), go)), d.at);
    setTimeout(() => go.focus());
  }

  if (new URLSearchParams(location.search).has('peek')) document.body.classList.add('peeking');
  window.browser.on((what, v) => {
    if (what === 'peek') {
      $('layer').replaceChildren();
      if (v) $('layer').append(el('div', { id: 'peek' }, v.pic ? el('img', { src: v.pic, alt: '' }) : null, el('div', { className: 'cap' }, el('b', { textContent: v.title }), el('small', { textContent: v.host }))));
      return;
    }
    if (what === 'show') { layer.replaceChildren(); document.body.classList.add('open'); ({ menu, site, ask, install, record })[v.kind]?.(v); }
    if (what === 'hide') { document.body.classList.remove('open'); layer.replaceChildren(); items = []; }
    if (what === 'toasts') {
      const have = new Set(v.map((t) => String(t.id)));
      for (const n of [...$('toasts').children]) if (!have.has(n.dataset.id)) { n.classList.add('leaving'); setTimeout(() => n.remove(), 200); }
      for (const t of v) if (!$('toasts').querySelector(`[data-id="${t.id}"]`)) { const n = el('div', { className: `toast ${t.kind}${t.label ? ' act' : ''}` }, el('span', { textContent: t.text }), t.label ? el('button', { className: 'btn small', textContent: t.label, onclick: () => window.browser.toast(t.id) }) : null); n.dataset.id = t.id; $('toasts').append(n); }
    }
  });
  // A click outside what's shown closes it; Escape too; arrows and Enter in a menu.
  document.addEventListener('mousedown', (e) => { if (document.body.classList.contains('open') && !e.target.closest('.popup')) window.browser.close(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { window.browser.close(); return; }
    if (!items.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; mark(); items[at].focus(); }
    if (e.key === 'Enter' && at >= 0) { e.preventDefault(); items[at].click(); }
  });
})();
