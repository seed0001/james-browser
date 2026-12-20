// Runs beside every page in the owner's own tabs (apart from the page's scripts, which can't see or call it). It notices a
// sign-in being sent, so the vault can offer to keep it, and puts a saved one into the form. main.js decides everything;
// it checks which site this frame really belongs to itself and never takes the page's word for it.
const { ipcRenderer } = require('electron');

const SECRET = 'data-vault-secret'; // a field that has held a password: never read out to James, even if the page shows it
const visible = (e) => e.checkVisibility?.({ checkVisibilityCSS: true, checkOpacity: true }) && e.getBoundingClientRect().width > 8;
function inputs(root = document, out = []) {
  for (const e of root.querySelectorAll('*')) { if (e.tagName === 'INPUT') out.push(e); if (e.shadowRoot) inputs(e.shadowRoot, out); }
  return out;
}
const secretNow = (e) => e.type === 'password' || e.hasAttribute(SECRET);
const USER = /user|email|e-mail|login|account|identifier|phone|\bid\b/i;
const looksUser = (e) => /username|email/.test(e.autocomplete) || e.type === 'email' || USER.test(`${e.name} ${e.id} ${e.placeholder} ${e.getAttribute('aria-label') ?? ''} ${e.labels?.[0]?.textContent ?? ''}`);
const writable = (e) => ['text', 'email', 'tel', ''].includes(e.type) && !e.hasAttribute(SECRET);

function fields() {
  const all = inputs().filter((e) => visible(e) && !e.disabled && !e.readOnly);
  const pass = all.filter(secretNow).filter((e) => e.autocomplete !== 'one-time-code');
  const p = pass.find((e) => e.autocomplete === 'current-password') ?? pass[0];
  const before = p ? all.slice(0, all.indexOf(p)).filter((e) => writable(e) && (!p.form || !e.form || e.form === p.form)) : [];
  const users = all.filter((e) => writable(e) && looksUser(e) && !/search/i.test(`${e.name} ${e.type} ${e.getAttribute('role') ?? ''}`));
  return { pass, p, user: before.findLast(looksUser) ?? before.at(-1) ?? users[0] };
}

// ---- Noticing a sign-in ----
let lastUser = '', sent = '';
function notice() {
  const { pass, user } = fields();
  if (user?.value) { lastUser = user.value.trim(); ipcRenderer.send('signin-user', lastUser); }
  const filled = pass.filter((e) => e.value);
  if (!filled.length) return;
  // Changing a password: the new one is the one typed twice, or the last.
  const twice = filled.find((e, i) => filled.some((x, j) => j > i && x.value === e.value));
  const password = (filled.length > 1 ? twice ?? filled.at(-1) : filled[0]).value;
  const now = `${lastUser}\n${password}`;
  if (now === sent) return;
  sent = now; setTimeout(() => { sent = ''; }, 3000);
  ipcRenderer.send('signin-seen', { user: lastUser, password });
}
const pressed = (e) => e.composedPath().some((x) => x.matches?.('button,input[type=submit],input[type=image],input[type=button],[role=button],a'));
window.addEventListener('submit', notice, true);
window.addEventListener('click', (e) => { if (pressed(e)) notice(); }, true);
window.addEventListener('keydown', (e) => { if (e.key === 'Enter') notice(); }, true);

// ---- Filling one in ----
function put(e, value) {
  if (!e || e.value === value) return;
  e.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, value);
  e.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: value })); e.dispatchEvent(new Event('change', { bubbles: true }));
}
function send(from) {
  const root = from.form ?? document;
  const buttons = [...root.querySelectorAll('button,input[type=submit],[role=button]')].filter((b) => visible(b) && !b.disabled);
  const name = (b) => `${b.textContent} ${b.value ?? ''} ${b.getAttribute('aria-label') ?? ''}`.trim();
  const other = /google|apple|facebook|microsoft|github|passkey|sso|show|hide|forgot|create|sign ?up|register|cancel|back/i;
  const b = buttons.find((x) => /^(log ?in|sign ?in|log ?on|continue|next|submit|verify)\b/i.test(name(x)) && !other.test(name(x))) ?? (from.form && buttons.find((x) => x.type === 'submit' && !other.test(name(x))));
  if (b) b.click(); else if (from.form) from.form.requestSubmit();
  else for (const t of ['keydown', 'keypress', 'keyup']) from.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true }));
}
ipcRenderer.on('signin-fill', (_e, { user, password, go, auto }) => {
  const f = fields();
  if (auto && f.p && (f.pass.length > 1 || f.p.autocomplete === 'new-password' || f.p.value)) return; // making an account or changing a password, or typed in already
  if (f.user && user && (!f.p || f.user !== f.p)) put(f.user, user);
  if (f.p) { f.p.setAttribute(SECRET, ''); put(f.p, password); }
  if (go && (f.p || f.user)) setTimeout(() => send(f.p ?? f.user), 250);
});

// ---- Telling main.js when there is somewhere to sign in ----
let told = '';
function look() {
  for (const e of inputs()) if (e.type === 'password' && !e.hasAttribute(SECRET)) e.setAttribute(SECRET, '');
  const f = fields(), now = f.p ? (f.p.value ? 'filled' : 'password') : f.user && looksUser(f.user) && (/username|email/.test(f.user.autocomplete) || /log|sign/i.test(location.pathname + location.hostname)) ? 'user' : 'none';
  if (now !== told) { told = now; ipcRenderer.send('signin-form', now); }
}
let soon = null;
const later = () => { soon ??= setTimeout(() => { soon = null; look(); }, 250); };
window.addEventListener('DOMContentLoaded', () => { look(); new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'style', 'class', 'hidden', 'disabled'] }); });
window.addEventListener('load', look);
window.addEventListener('pageshow', () => { told = ''; later(); });
