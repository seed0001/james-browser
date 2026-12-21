// James's own page: him in the middle of it, and widgets round him. Each can be hidden (Widgets) or dragged somewhere
// else by its title; that is kept in this window's own storage. Data: record.js home(), and what he says about himself.
const H = { data: null, facts: null, ids: [], timer: 0 };
const WIDGETS = { orb: `Him`, web: 'The web', pad: 'Notepad', dial: 'Your day', trail: 'Last trail', ago: 'Time machine', learned: 'What he\'s learned', quick: 'How quick he is', week: 'This week' };
const kept = () => { let k = {}; try { k = JSON.parse(localStorage.getItem('home') ?? '{}'); } catch {} const all = Object.keys(WIDGETS); return { off: (k.off ?? []).filter((x) => all.includes(x)), order: [...(k.order ?? []).filter((x) => all.includes(x)), ...all.filter((x) => !(k.order ?? []).includes(x))] }; };
const keep = (k) => localStorage.setItem('home', JSON.stringify(k));

function homePage() {
  const k = kept(), grid = el('div', { className: 'hw' });
  const pick = el('details', { className: 'hpick' }, el('summary', { className: 'btn', textContent: 'Widgets' }), el('div', {}, ...Object.entries(WIDGETS).map(([id, name]) => el('label', { className: 'tg' }, el('input', { type: 'checkbox', checked: !k.off.includes(id), onchange: (e) => { const n = kept(); n.off = e.target.checked ? n.off.filter((x) => x !== id) : [...n.off, id]; keep(n); homePage(); document.querySelector('.hpick').open = true; } }), id === 'orb' ? S.james : name))));
  body.replaceChildren(el('div', { id: 'jhome' }, el('div', { className: 'htop' }, el('span', { id: 'hello' }), el('span', { className: 'grow' }), pick), grid));
  for (const id of k.order) if (!k.off.includes(id)) {
    const head = el('h2', { draggable: true, textContent: id === 'orb' ? '' : WIDGETS[id], title: 'Drag to move' }), box = el('section', { className: `hx h-${id}` }, id === 'orb' ? null : head, el('div', { id: `h-${id}` }));
    head.ondragstart = (e) => e.dataTransfer.setData('text/widget', id);
    box.ondragover = (e) => { if (e.dataTransfer.types.includes('text/widget')) { e.preventDefault(); box.classList.add('drop'); } }; box.ondragleave = () => box.classList.remove('drop');
    box.ondrop = (e) => { const from = e.dataTransfer.getData('text/widget'); box.classList.remove('drop'); if (!from || from === id) return; const n = kept(); n.order = n.order.filter((x) => x !== from); n.order.splice(n.order.indexOf(id), 0, from); keep(n); homePage(); };
    grid.append(box);
  }
  orbWidget(); padWidget(); webWidget(); homeFill(); homeFacts();
}
const slot = (id) => $(`h-${id}`);

// ---- Him: an orb that breathes, quickens when he thinks and moves with his voice; and somewhere to talk to him ----
function orbWidget() {
  const box = slot('orb'); if (!box) return;
  const canvas = el('canvas', { className: 'orb' }), word = el('b', { id: 'orbword' }), line = el('p', { id: 'orbline' }), say = el('input', { className: 'text', placeholder: `Say something to ${S.james}`, spellcheck: true });
  say.onkeydown = async (e) => { if (e.key !== 'Enter' || !say.value.trim()) return; if (!on()) { line.textContent = notOn(); return; } const t = say.value.trim(); say.value = ''; J.echo = t; try { await api('POST', '/api/say', { text: t }); } catch (err) { J.echo = ''; line.textContent = err.message; } };
  canvas.title = 'Talk out loud'; canvas.onclick = () => { if (on()) (VOICE.on ? voiceOff() : voiceOn()); };
  box.replaceChildren(canvas, word, line, say);
  const g = canvas.getContext('2d'); let level = 0, spin = 0, was = 0;
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  let c = [css('--james') || css('--teal'), css('--blue')], calm = css('--dist') === '0'; const off = () => !canvas.isConnected;
  window.theme?.on(() => { for (const ms of [60, 400, 1200]) setTimeout(() => { if (!off()) { c = [css('--james') || css('--teal'), css('--blue')]; calm = css('--dist') === '0'; } }, ms); });
  (function frame(now) {
    if (off()) return; requestAnimationFrame(frame); if (document.hidden || now - was < (calm ? 500 : 30)) return; const dt = Math.min(0.1, (now - was) / 1000); was = now;
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1; if (!w) return; if (canvas.width !== Math.round(w * dpr)) { canvas.width = w * dpr; canvas.height = h * dpr; }
    const st = J.status, live = on() && st, want = !live ? 0.08 : st.talking ? 0.62 + 0.38 * Math.abs(Math.sin(now / 130) * Math.sin(now / 470)) : st.thinking ? 0.5 : 0.25; level += (want - level) * 0.12; spin += dt * (live ? (st.thinking ? 2.6 : st.talking ? 1.2 : 0.35) : 0.08);
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); const cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.3 * (1 + (calm ? 0 : 0.03 * Math.sin(now / 1500)));
    g.globalAlpha = live ? 1 : 0.35;
    const glow = g.createRadialGradient(cx, cy, R * 0.3, cx, cy, R * 1.6); glow.addColorStop(0, c[0]); glow.addColorStop(1, 'transparent'); g.globalAlpha *= 0.16 + level * 0.3; g.fillStyle = glow; g.fillRect(0, 0, w, h); g.globalAlpha = live ? 1 : 0.4;
    for (let ring = 0; ring < 5; ring++) {
      g.beginPath(); const amp = R * (0.03 + 0.13 * level) * (1 - ring * 0.12), n = 3 + ring;
      for (let i = 0; i <= 120; i++) { const a = (i / 120) * 6.2832, r = R * (1 - ring * 0.13) + amp * Math.sin(a * n + spin * (ring % 2 ? -1.6 : 1.3) + ring) + amp * 0.5 * Math.sin(a * (n + 2) - spin * 2.1), x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.closePath(); g.strokeStyle = c[ring % 2]; g.lineWidth = ring ? 1.4 : 2.4; g.globalAlpha = (live ? 0.95 : 0.4) - ring * 0.13; g.stroke();
    }
  })(0);
  orbTold();
}
function orbTold() {
  const w = $('orbword'), l = $('orbline'); if (!w) return;
  w.textContent = howIsHe().word; const said = [...J.feed].reverse().find((e) => e.type === 'turn' && e.text);
  const t = !on() ? notOn() : J.status?.saying || (J.echo ? '…' : said?.text) || ''; if (l.textContent !== t) l.textContent = t;
}

// ---- The notepad you both write on ----
function padWidget() {
  const box = slot('pad'); if (!box) return;
  const list = el('div', { id: 'padlist' }), write = el('input', { className: 'text', placeholder: 'Write something down', maxLength: 1000 });
  write.onkeydown = (e) => { if (e.key === 'Enter' && write.value.trim()) { go('noteAdd', write.value); write.value = ''; } };
  box.replaceChildren(list, write); drawPad();
}
function drawPad() {
  const box = $('padlist'); if (!box || !H.data) return;
  box.replaceChildren(...(H.data.notes.length ? H.data.notes.map((n) => el('div', { className: `pn${n.done ? ' done' : ''}${n.by === S.james ? ' his' : ''}` }, el('input', { type: 'checkbox', checked: n.done, onchange: (e) => go('noteDone', n.id, e.target.checked) }), el('span', { textContent: n.text }), n.by === S.james ? el('small', { textContent: S.james }) : null, el('button', { className: 'icon', title: 'Rub out', onclick: () => go('noteDrop', n.id) }, icon('x')))) : [nothing(`Empty. ${S.james} can read this and write on it too.`)]));
  box.scrollTop = box.scrollHeight;
}

// ---- The web, small and live ----
let miniWeb = null;
function webWidget() {
  const box = slot('web'); if (!box) return; miniWeb?.stop();
  const canvas = el('canvas', { className: 'miniweb', title: 'Open the whole web' }); box.replaceChildren(canvas, el('small', { id: 'webcount' }));
  miniWeb = makeWeb(canvas, { mini: true, onPick: () => go('panel', 'web') });
  webAgain();
}
async function webAgain() { const d = await window.browser.ask('web', 0); if (!$('webcount')) return; miniWeb.set(d); $('webcount').textContent = `${times(d.total.sites, 'site')}, ${times(d.total.pages, 'page')}`; }

// ---- The day, the trail, the past ----
const NS = (tag, props) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(props)) e.setAttribute(k, v); return e; };
function dial(today, total) {
  const s = NS('svg', { viewBox: '0 0 200 200', class: 'dial' }), start = new Date().setHours(0, 0, 0, 0), pt = (t, r) => { const a = (t / 864e5) * 6.2832 - 1.5708; return `${(100 + Math.cos(a) * r).toFixed(2)} ${(100 + Math.sin(a) * r).toFixed(2)}`; };
  s.append(NS('circle', { cx: 100, cy: 100, r: 80, class: 'dbase' }));
  for (let i = 0; i < 24; i++) s.append(NS('path', { d: `M${pt(i * 36e5, i % 6 ? 68 : 65)}L${pt(i * 36e5, 70)}`, class: 'dtick' }));
  for (const t of today) { const a = t.at - start, b = a + Math.max(t.ms, 240_000), p = NS('path', { d: `M${pt(a, 80)}A80 80 0 ${b - a > 432e5 ? 1 : 0} 1 ${pt(b, 80)}`, class: 'dseg' }); s.append(tip(p, `${t.site}, ${clock(t.at)}: ${lasted(t.ms)}`)); }
  const now = Date.now() - start; s.append(NS('path', { d: `M${pt(now, 72)}L${pt(now, 92)}`, class: 'dnow' }));
  for (const [t, x, y] of [['12 am', 100, 48], ['6 am', 152, 103], ['12 pm', 100, 159], ['6 pm', 48, 103]]) { const e = NS('text', { x, y, class: 'dh' }); e.textContent = t; s.append(e); }
  const big = NS('text', { x: 100, y: 103, class: 'dbig' }); big.textContent = lasted(total); s.append(big);
  return s;
}
async function homeFill() {
  H.data = await window.browser.ask('home'); if (!$('jhome') || !H.data) return;
  const d = H.data, hr = new Date().getHours(), put = (id, ...kids) => slot(id)?.replaceChildren(...kids.filter(Boolean));
  $('hello').textContent = `${hr < 5 ? 'Up late' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'}, ${S.owner}`;
  drawPad();
  put('dial', dial(d.today, d.now.ms), el('p', { textContent: `${times(d.now.sites, 'site')}, ${times(d.now.pages, 'page')}, ${d.now.searches === 1 ? '1 search' : `${d.now.searches} searches`} today${d.best && d.best.ms ? `. Most on ${d.best.site}` : ''}.` }));
  put('trail', d.trail ? el('p', { textContent: `${d.trail.steps} pages, starting ${clock(d.trail.at)}` }) : nothing('No trail yet. Follow a few links in a row and it shows how you got there.'), d.trail ? trailOf(d.trail, 7) : null);
  put('ago', ...(d.ago.length ? d.ago.flatMap((a) => [el('h3', { textContent: `${a.words}, ${new Date(a.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` }), ...a.pages.map((p) => el('button', { className: 'wp', title: p.url, onclick: () => go('openAt', p.url) }, el('b', { textContent: p.title }), el('small', { textContent: p.site })))]) : [nothing('In a week it starts bringing back what you were reading a week, a month and a year before.')]));
  const timed = d.week.some((x) => x.ms); put('week', columns(d.week, timed ? 'ms' : 'visits', timed ? lasted : big), el('button', { className: 'btn', textContent: 'All analytics', onclick: () => go('panel', 'analytics') }));
  quickWidget();
}
function quickWidget() {
  const box = slot('quick'); if (!box) return; const t = J.feed.filter((e) => e.type === 'turn' && e.firstSentenceMs).slice(-24);
  if (!t.length) { box.replaceChildren(nothing('How long he takes to start answering, once he has answered something.')); return; }
  const most = Math.max(...t.map((e) => e.firstSentenceMs));
  box.replaceChildren(el('b', { className: 'num hbig', textContent: secs(t.at(-1).firstSentenceMs) }), el('small', { textContent: ' to his first sentence, last time' }), el('div', { className: 'spark' }, ...t.map((e) => { const b = el('i'); b.style.height = `${Math.max(4, (e.firstSentenceMs / most) * 100)}%`; return tip(b, `${clock(e.time)}: ${secs(e.firstSentenceMs)}`); })));
}
async function homeFacts() {
  const box = slot('learned'); if (!box) return;
  if (!on()) { box.replaceChildren(nothing(notOn())); return; }
  try {
    const m = await api('GET', '/api/memory'), f = m.facts.slice(-6).reverse(), todo = m.projects.flatMap((p) => p.items.filter((i) => i.kind === 'todo').map((i) => ({ p: p.name, t: i.text }))).slice(0, 5); if (!slot('learned')) return;
    box.replaceChildren(...(f.length ? f.map((x) => el('p', { className: 'fact' }, el('b', { textContent: x.about ? `${x.about}: ` : '' }), x.fact)) : [nothing('Nothing yet.')]), ...(todo.length ? [el('h3', { textContent: 'Still to do' }), ...todo.map((x) => el('p', { className: 'fact' }, el('b', { textContent: `${x.p}: ` }), x.t))] : []), el('button', { className: 'btn', textContent: 'His memory', onclick: () => openPage('memory') }));
  } catch { box.replaceChildren(nothing('He isn\'t answering yet.')); setTimeout(() => { if ($('jhome') && on()) homeFacts(); }, 5000); }
}
let homeSoon = 0, seenTurns = 0;
window.browser.on((what) => { if (what === 'recorded' && $('jhome')) { clearTimeout(homeSoon); homeSoon = setTimeout(() => { homeFill(); if ($('webcount')) webAgain(); }, 300); } });
setInterval(() => { if (!$('jhome')) return; orbTold(); const n = J.feed.length ? J.feed.at(-1).time : 0; if (n !== seenTurns) { seenTurns = n; quickWidget(); } }, 400);
