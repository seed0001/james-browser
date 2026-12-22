// Runs inside a web page (as text, sent in by hands.js): reads what a person would see, in order, and works its
// controls. Each control gets an id that stays with it for as long as the page is open.

export function collect(mainFrame) {
  const S = window.__hands ??= (() => { const o = { doc: Math.random().toString(36).slice(2), ids: new WeakMap(), els: new Map(), next: 1 }; Object.defineProperty(window, '__hands', { value: o, enumerable: false }); return o; })();
  S.els = new Map();
  const idOf = (el) => { let i = S.ids.get(el); if (!i) S.ids.set(el, i = S.next++); S.els.set(i, el); return i; };
  const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'FRAME', 'OBJECT', 'EMBED', 'HEAD', 'CANVAS']);
  const ROLES = new Set(['button', 'link', 'tab', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'checkbox', 'radio', 'switch', 'option', 'combobox', 'textbox', 'searchbox', 'slider']);
  const items = []; // { s } words, { c, kind, label, state } a control, { b: id } a new line
  const shown = (el) => (el.checkVisibility ? el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: false }) : true) || getComputedStyle(el).display === 'contents';
  const named = (el) => {
    const by = el.getAttribute('aria-labelledby');
    const ref = by && tidy(by.split(/\s+/).map((i) => el.getRootNode().getElementById?.(i)?.textContent ?? '').join(' '));
    return tidy(el.getAttribute('aria-label')) || ref || tidy(el.innerText) || tidy(el.getAttribute('title')) || tidy(el.querySelector('img[alt]')?.alt) || tidy(el.querySelector('svg title')?.textContent);
  };
  const fieldName = (el) => tidy(el.getAttribute('aria-label')) || tidy(el.labels?.[0]?.innerText) || tidy(el.placeholder) || tidy(el.getAttribute('title')) || tidy(el.name) || named(el);
  function control(el) {
    const tag = el.tagName, role = el.getAttribute('role');
    if (tag === 'INPUT') {
      const type = el.type;
      if (type === 'hidden') return null;
      const label = clip(fieldName(el), 120);
      if (type === 'checkbox' || type === 'radio') return { kind: type, label, state: el.checked ? 'on' : 'off' };
      if (['submit', 'button', 'reset', 'image'].includes(type)) return { kind: 'button', label: clip(tidy(el.value) || label || type, 120) };
      if (type === 'file') return { kind: 'file picker', label };
      return { kind: 'field', label, state: type === 'password' || el.hasAttribute('data-vault-secret') || /password/.test(el.autocomplete) ? (el.value ? 'filled in' : 'empty') : el.value ? `"${clip(tidy(el.value), 100)}"` : 'empty' };
    }
    if (tag === 'TEXTAREA') return { kind: 'field', label: clip(fieldName(el), 120), state: el.value ? `"${clip(tidy(el.value), 200)}"` : 'empty' };
    if (tag === 'SELECT') return { kind: 'choice', label: clip(tidy(el.getAttribute('aria-label')) || tidy(el.labels?.[0]?.innerText) || tidy(el.name), 120), state: `"${tidy(el.selectedOptions[0]?.label)}"; can be: ${clip([...el.options].map((o) => tidy(o.label)).join(', '), 400)}` };
    if (el.isContentEditable && !el.parentElement?.isContentEditable) return { kind: 'field', label: clip(fieldName(el), 120), state: 'writable' };
    if (tag === 'A' && el.hasAttribute('href')) return { kind: 'link', label: named(el), href: /^https?:/.test(el.href) ? el.href : undefined };
    if (tag === 'BUTTON' || tag === 'SUMMARY') return { kind: 'button', label: named(el) };
    if (tag === 'VIDEO' || tag === 'AUDIO') return { kind: tag.toLowerCase(), label: tidy(el.getAttribute('aria-label') || el.title), state: `${el.paused ? 'stopped' : 'playing'}${Number.isFinite(el.duration) ? `, ${Math.round(el.currentTime)} of ${Math.round(el.duration)} seconds` : ''}` };
    if (role && ROLES.has(role)) return { kind: role === 'combobox' || role === 'textbox' || role === 'searchbox' ? (el.isContentEditable ? 'field' : 'button') : role, label: named(el), state: el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true' ? 'on' : undefined };
    return null;
  }
  const line = (el) => { if (items.length && items.at(-1).b === undefined) items.push({ b: idOf(el) }); else if (items.length) items.at(-1).b = idOf(el); else items.push({ b: idOf(el) }); };
  function walk(node, skip) {
    if (node.nodeType === 3) { const t = node.data.replace(/\s+/g, ' '); if (t.trim()) items.push({ s: t }); return; }
    if (node.nodeType !== 1 || SKIP.has(node.tagName) || skip?.has(node)) return;
    const el = node;
    if (!shown(el)) return;
    const c = control(el);
    if (c) {
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') c.state = [c.state, 'greyed out'].filter(Boolean).join(', ');
      const heading = el.querySelector?.('h1,h2,h3,h4');
      const block = getComputedStyle(el).display !== 'inline' || heading;
      if (block) line(el);
      if ((!c.label && !c.state) || c.label === 'About this result') return;
      // A whole card that is one link: its title is the link, its words follow.
      const long = c.label.length > 160;
      items.push({ c: idOf(el), ...c, label: long ? clip(heading ? tidy(heading.innerText) : c.label, 110) : c.label });
      if (long) { items.push({ s: ' ' }); for (const k of (el.shadowRoot ?? el).childNodes) walk(k, skip); }
      if (block) line(el);
      return;
    }
    const tag = el.tagName;
    if (tag === 'IMG') { const a = tidy(el.alt); if (a.length > 3) items.push({ s: ` (picture: ${clip(a, 120)}) ` }); return; }
    if (tag === 'BR') { line(el); return; }
    if (tag === 'svg') return;
    const d = getComputedStyle(el).display;
    const cell = tag === 'TD' || tag === 'TH';
    const block = !cell && !d.startsWith('inline') && d !== 'contents';
    if (block) line(el);
    if (/^H[1-6]$/.test(tag)) items.push({ s: `${'#'.repeat(+tag[1])} ` });
    if (tag === 'LI') items.push({ s: '- ' });
    if (tag === 'PRE') { items.push({ s: el.innerText }); line(el); return; }
    const kids = el.shadowRoot ? el.shadowRoot.childNodes : tag === 'SLOT' && el.assignedNodes().length ? el.assignedNodes() : el.childNodes;
    for (const k of kids) walk(k, skip);
    if (cell) items.push({ s: ' | ' });
    if (block) line(el);
  }
  // What's on top first (a box asking something), then what the page is about, then its menus and edges.
  const done = new Set();
  const sections = [];
  const part = (name, els) => { const from = items.length; for (const el of els) { if ([...done].some((d) => d.contains(el))) continue; walk(el, done); done.add(el); line(el); } if (items.length > from) sections.push({ name, from }); };
  if (!document.body) return { doc: S.doc, items, sections };
  if (mainFrame) {
    part('box', [...document.querySelectorAll('dialog[open],[role="dialog"],[role="alertdialog"],[aria-modal="true"]')].filter((e) => shown(e) && tidy(e.innerText)));
    const find = [...document.querySelectorAll('input[type="search"],[role="search"] input,[role="search"] textarea,input[name="q"],textarea[name="q"]')].find((e) => e.type !== 'hidden' && shown(e));
    if (find) part('search', [find]);
    const google = /(^|\.)google\.[a-z.]+$/.test(location.hostname) && location.pathname === '/search' && document.querySelector('#center_col');
    const about = google || [...document.querySelectorAll('main,[role="main"],article')].filter(shown).sort((a, b) => (b.innerText?.length ?? 0) - (a.innerText?.length ?? 0))[0];
    if (about && (about.innerText?.length ?? 0) > 200) part('main', [about]);
  }
  part('rest', [document.body]);
  return { doc: S.doc, items, sections };
}

// What the page weighs right now, to see when it has settled.
export const pulse = () => ({ at: location.href, ready: document.readyState, n: document.body?.innerText.length ?? 0, type: document.contentType });

export function act(doc, id, what, value) {
  const S = window.__hands, el = S?.doc === doc ? S.els.get(id) : null;
  if (!el?.isConnected) return { gone: true };
  el.scrollIntoView({ block: what === 'show' ? 'start' : 'center', behavior: 'instant' });
  if (what === 'show') return { ok: true };
  if (what === 'link') return { ok: true, url: el.href || el.src || el.currentSrc || '' };
  const box = el.getBoundingClientRect();
  const spot = { bubbles: true, cancelable: true, composed: true, view: window, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, button: 0 };
  const press = () => {
    el.dispatchEvent(new PointerEvent('pointerover', spot)); el.dispatchEvent(new MouseEvent('mouseover', spot)); el.dispatchEvent(new MouseEvent('mousemove', spot));
    el.dispatchEvent(new PointerEvent('pointerdown', { ...spot, pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 1 })); el.dispatchEvent(new MouseEvent('mousedown', { ...spot, buttons: 1 }));
    el.focus?.({ preventScroll: true });
    el.dispatchEvent(new PointerEvent('pointerup', { ...spot, pointerId: 1, pointerType: 'mouse', isPrimary: true })); el.dispatchEvent(new MouseEvent('mouseup', spot));
    if (el.isConnected) el.click();
  };
  if (what === 'click') { if (el.disabled) return { no: 'it is greyed out' }; press(); return { ok: true }; }
  // what === 'type'
  if (el.disabled || el.readOnly) return { no: 'it can\'t be written in' };
  if (el.tagName === 'SELECT') {
    const want = value.trim().toLowerCase(), opts = [...el.options];
    const o = opts.find((x) => x.label.trim().toLowerCase() === want) ?? opts.find((x) => x.label.toLowerCase().includes(want));
    if (!o) return { no: `it has no such choice; it has: ${opts.map((x) => x.label.trim()).join(', ')}` };
    el.value = o.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true };
  }
  if (el.tagName === 'INPUT' && ['checkbox', 'radio', 'file', 'submit', 'button'].includes(el.type)) return { no: `it is a ${el.type}, not a place to write` };
  el.focus();
  if (el.isContentEditable) {
    const r = document.createRange(); r.selectNodeContents(el); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    if (value) document.execCommand('insertText', false, value); else document.execCommand('delete');
    return { ok: true };
  }
  if (!('value' in el)) return { no: 'it is not a place to write; click it first' };
  Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(el, value);
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value })); el.dispatchEvent(new Event('change', { bubbles: true }));
  if (value && !el.value) return { no: `it doesn't take that (it is a ${el.type} field)` };
  return { ok: true };
}

// Where James clicked or wrote, shown on the page for a moment (the theme's "A ripple where he clicks", "A glow on the
// field he types in", "Numbered marks of his last clicks"). Drawn over the page, takes no clicks, removes itself.
export function mark(doc, id, kind, colour, trail) {
  const S = window.__hands, el = S?.doc === doc ? S.els.get(id) : null;
  if (!el?.isConnected) return;
  const b = el.getBoundingClientRect(), d = document.createElement('div'), c = /^#[0-9a-f]{6}$/i.test(colour) ? colour : '#0f7c8a';
  const put = (node, css) => { node.setAttribute('style', `${css};position:fixed;pointer-events:none;z-index:2147483647;box-sizing:border-box`); return node; };
  if (kind === 'none') d.hidden = true;
  else if (kind === 'type') {
    put(d, `left:${b.left - 3}px;top:${b.top - 3}px;width:${b.width + 6}px;height:${b.height + 6}px;border:2px solid ${c};border-radius:6px;box-shadow:0 0 14px ${c}99;transition:opacity .6s;opacity:1`);
  } else {
    put(d, `left:${b.left + b.width / 2 - 22}px;top:${b.top + b.height / 2 - 22}px;width:44px;height:44px;border:2px solid ${c};border-radius:50%;transform:scale(.3);transition:transform .55s cubic-bezier(.2,.8,.2,1),opacity .55s;opacity:.9`);
  }
  document.documentElement.append(d);
  requestAnimationFrame(() => { if (kind !== 'type') d.style.transform = 'scale(1.4)'; setTimeout(() => { d.style.opacity = '0'; }, kind === 'type' ? 900 : 120); });
  setTimeout(() => d.remove(), 1700);
  if (kind === 'click' && trail) {
    S.trail = (S.trail ?? []).filter((n) => n.isConnected).slice(-2);
    const n = put(document.createElement('div'), `left:${b.left + b.width / 2 + 8}px;top:${b.top + b.height / 2 - 20}px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:${c};color:#fff;font:600 11px/18px system-ui,sans-serif;text-align:center;opacity:.92;transition:opacity 1s`);
    n.textContent = String((S.clicks = (S.clicks ?? 0) + 1));
    document.documentElement.append(n); S.trail.push(n);
    setTimeout(() => { n.style.opacity = '0'; setTimeout(() => n.remove(), 1000); }, 6000);
  }
}

// Puts a picture on the post being written, the way a person adds a photo: into the page's own file picker (most keep
// it out of sight behind a button), or, where there is none, pasted and then dropped onto the post's text field.
// near: the control he pointed at, if any. The picture comes in as base64; nothing on the PC is opened.
export function attach(doc, id, name, type, b64) {
  const S = window.__hands, near = id && S?.doc === doc ? S.els.get(id) : null;
  if (id && !near?.isConnected) return { gone: true };
  const raw = atob(b64), bytes = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const dt = new DataTransfer(); dt.items.add(new File([bytes], name, { type }));
  const deep = (root, out = []) => { for (const e of root.querySelectorAll('*')) { if (e.tagName === 'INPUT' && e.type === 'file') out.push(e); if (e.shadowRoot) deep(e.shadowRoot, out); } return out; };
  const takes = (e) => { const a = (e.accept || '').toLowerCase(); return !e.disabled && (!a || /image|\.png|\.jpe?g|\.webp|\.gif|\*\/\*/.test(a)); };
  const pickers = deep(document).filter(takes);
  let input = near?.tagName === 'INPUT' && near.type === 'file' ? near : null;
  // The picker that belongs to what he pointed at: the nearest one going up from it. Otherwise the one in the box on
  // top of the page, or the page's last (a post box opened just now comes after what was already there).
  for (let e = near; e && !input; e = e.parentElement ?? e.getRootNode().host) input = pickers.find((p) => e.contains(p)) ?? (e.shadowRoot && pickers.find((p) => e.shadowRoot.contains(p))) ?? null;
  if (!input) { const box = [...document.querySelectorAll('dialog[open],[role="dialog"],[aria-modal="true"]')].at(-1); input = (box && pickers.find((p) => box.contains(p))) ?? pickers.at(-1) ?? null; }
  if (input) {
    input.files = dt.files;
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true })); input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    return { ok: true, how: 'picker' };
  }
  const field = near ?? (document.activeElement && document.activeElement !== document.body ? document.activeElement : null) ?? [...document.querySelectorAll('[contenteditable="true"],[contenteditable=""],textarea')].find((e) => e.checkVisibility?.() ?? true);
  if (!field) return { no: 'this page has nowhere to put a picture; open the post box first' };
  field.focus?.({ preventScroll: true });
  const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: dt });
  if (!field.dispatchEvent(paste)) return { ok: true, how: 'paste' }; // the page took it
  const box = field.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, dataTransfer: dt };
  field.dispatchEvent(new DragEvent('dragenter', at)); field.dispatchEvent(new DragEvent('dragover', at));
  return { ok: true, how: field.dispatchEvent(new DragEvent('drop', at)) ? 'unsure' : 'drop' };
}

export function enter(doc, id) {
  const S = window.__hands, el = S?.doc === doc ? S.els.get(id) : document.activeElement;
  if (!el) return { gone: true };
  const k = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
  const go = el.dispatchEvent(new KeyboardEvent('keydown', k)) && el.dispatchEvent(new KeyboardEvent('keypress', k));
  if (go && el.form && el.tagName === 'INPUT') { const b = el.form.querySelector('button:not([type=button]):not([type=reset]),input[type=submit],input[type=image]'); b ? b.click() : el.form.requestSubmit(); }
  el.dispatchEvent(new KeyboardEvent('keyup', k));
  return { ok: true };
}

export function media(what, value) {
  const all = [...document.querySelectorAll('video,audio')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
  const m = all.find((x) => !x.paused) ?? all[0];
  if (!m) return null;
  if (what === 'pause') m.pause(); else if (what === 'play') m.play().catch(() => {}); else if (what === 'seek') m.currentTime = value;
  return `${m.currentTime.toFixed(0)} of ${Number.isFinite(m.duration) ? m.duration.toFixed(0) : '?'} seconds`;
}
export function searchBox(q) {
  const box = [...document.querySelectorAll('textarea[name="q"],input[name="q"]')].find((e) => e.type !== 'hidden' && e.form);
  if (!box) return false;
  box.focus(); box.value = q; box.dispatchEvent(new Event('input', { bubbles: true })); box.form.requestSubmit();
  return true;
}
export const scroll = (to) => { const h = innerHeight * 0.85; if (to === 'top') scrollTo(0, 0); else if (to === 'bottom') scrollTo(0, document.documentElement.scrollHeight); else scrollBy(0, to === 'up' ? -h : h); return true; };
