// James's own pages: live, memory, persona, model, Discord, voice. What they show comes from him (or, for settings, from
// browser/james.js, so they work while he's off). Everything he or anyone said goes in as plain text, never as markup.
const J = { page: 'home', mem: 'facts', status: null, after: 0, feed: [], echo: '', said: '' };
const jam = async (what, ...a) => { const r = await window.browser.james(what, ...a); if (r.error) throw new Error(r.error); return r.value; };
const api = (method, where, body) => jam('call', method, where, body);
const PAGES = { home: 'Home', live: 'Live', memory: 'Memory', persona: 'Persona', model: 'Model', discord: 'Discord', voice: 'Voice and hearing', conversation: 'Conversation' };
const RUN = { off: 'Off', starting: 'Starting', on: 'On', stopping: 'Stopping', elsewhere: 'In the old window', failed: 'Stopped', nomodel: 'No model chosen' };
const clock = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const secs = (ms) => (ms == null ? '–' : `${(ms / 1000).toFixed(1)} s`);
const day = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const btn = (text, onclick, kind = '') => el('button', { className: `btn ${kind}`, textContent: text, onclick });
const input = (value, more = {}) => el('input', { className: 'text', value: value ?? '', spellcheck: false, autocomplete: 'off', ...more });
const area = (value, more = {}) => el('textarea', { className: 'text', value: value ?? '', rows: 2, ...more });
// A button for something that can't be undone: the first press asks, the second does it.
function sureBtn(text, again, fn) { const b = btn(text, () => { if (b.dataset.sure) fn(); else { b.dataset.sure = '1'; b.textContent = again; setTimeout(() => { delete b.dataset.sure; b.textContent = text; }, 4000); } }, 'red'); return b; }
// Runs something and says how it went beside the button.
function note() { const n = el('span', { className: 'note' }); n.say = (t, bad) => { n.textContent = t; n.classList.toggle('bad', Boolean(bad)); }; return n; }
const tryTo = async (n, fn) => { try { const t = await fn(); if (t) n.say(t); } catch (err) { n.say(`${err.message[0].toUpperCase()}${err.message.slice(1)}`, true); } };

// ---- How he is, in the toolbar and at the top of his menu ----
function howIsHe() {
  const r = S?.run ?? { state: 'off' }, s = J.status;
  if (r.state !== 'on') return { word: RUN[r.state], look: r.state === 'failed' ? 'bad' : r.state === 'starting' || r.state === 'stopping' ? 'busy' : 'off' };
  if (!s) return { word: 'On', look: 'good' };
  return s.talking ? { word: 'Speaking', look: 'busy' } : s.thinking ? { word: 'Thinking', look: 'busy' } : s.call ? { word: `In ${s.call}`, look: 'good' } : s.discord ? { word: 'On Discord', look: 'good' } : { word: 'On', look: 'good' };
}
function drawChip() {
  if (!S) return;
  const h = howIsHe(), c = $('jameschip');
  const doing = J.status?.talking ? ' speaking' : J.status?.thinking ? ' thinking' : '';
  c.className = `chip ${h.look}${doing}`; c.replaceChildren(el('i'), `${S.james}: ${h.word}`); c.title = `${S.james}'s pages`;
  const side = document.querySelector('.side .how'); if (side) { side.className = `how ${h.look}${doing}`; side.replaceChildren(el('i'), h.word); }
}

// ---- The frame: his menu on the left, the page on the right ----
let body = null;
function jamesPage(box) {
  body = el('section', { className: 'jpage' });
  const r = S.run.state;
  box.replaceChildren(el('div', { className: 'james' },
    el('nav', { className: 'side' }, el('h1', { textContent: S.james }), el('div', { className: 'how' }),
      ...Object.entries(PAGES).map(([k, t]) => el('button', { className: k === J.page ? 'on' : '', textContent: t, onclick: () => openPage(k) })),
      el('div', { className: 'power' }, r === 'on' ? btn('Restart', () => jam('restart')) : null, r === 'on' || r === 'starting' ? btn('Turn off', () => jam('stop')) : null, r === 'off' || r === 'failed' ? btn(`Start ${S.james}`, () => jam('start'), 'go') : null)), body));
  drawChip();
  ({ home: homePage, live: livePage, memory: memoryPage, persona: personaPage, model: modelPage, discord: discordPage, voice: voicePage, conversation: talkPage })[J.page]();
}
function openPage(k) { J.page = k; jamesPage($('under')); }
const heading = (title, ...kids) => el('h1', {}, title, el('span', { className: 'grow' }), ...kids);
const notOn = () => S.run.state === 'elsewhere' ? `${S.james} is still running in the old window. Close that window and he starts here by himself.` : S.run.state === 'starting' ? `${S.james} is starting. His model takes a little while to load.` : S.run.state === 'failed' || S.run.state === 'nomodel' ? S.run.note : S.run.state === 'stopping' ? `${S.james} is shutting down.` : `${S.james} is off.`;
const on = () => S?.run.state === 'on';

// ---- Live ----
function livePage() {
  const feed = el('div', { id: 'feed' }), words = area('', { rows: 1, placeholder: `Talk to ${S.james}`, id: 'say' });
  const stop = btn('Stop', () => api('POST', '/api/stop-talking'), ''); stop.id = 'stop';
  const mic = btn('', () => (VOICE.on ? voiceOff() : voiceOn()), 'mic'); mic.id = 'mic';
  const send = async () => {
    const t = words.value.trim(); if (!t || !on()) return;
    words.value = ''; J.echo = t; drawFeed(true);
    try { await api('POST', '/api/say', { text: t }); } catch (err) { J.feed.push({ type: 'error', time: Date.now(), where: S.james, message: err.message }); }
    J.echo = ''; await poll();
  };
  words.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  body.replaceChildren(el('div', { className: 'live' }, el('div', { id: 'facts' }), feed, el('div', { className: 'talk' }, mic, words, btn('Send', send, 'go'), stop)));
  drawMic(); drawFeed(true); drawStats(); if (on()) words.focus();
}
function entry(e) {
  const t = el('time', { textContent: clock(e.time) }), line = (cls, ...kids) => el('div', { className: `ev ${cls}` }, t, el('div', {}, ...kids)), b = (x) => el('b', { textContent: `${x} ` });
  if (e.type === 'heard') return line(new RegExp(`\\b${S.james}\\b`, 'i').test(e.text ?? '') ? '' : 'room', b(e.who), e.text);
  if (e.type === 'turn') {
    const reply = e.text ? el('div', { className: 'reply' }, b(S.james), e.text, e.stopped ? el('small', { textContent: ' cut off' }) : null, e.firstSentenceMs ? el('small', { textContent: ` ${secs(e.firstSentenceMs)}` }) : null) : null;
    return /^voice/.test(e.where ?? '') ? (reply ? line('', reply) : null) : line('', el('div', {}, b(e.who), e.heard), reply);
  }
  if (e.type === 'error') return line('bad', `${e.where}: ${e.message}`);
  return line('sys', e.type === 'search' ? `Searched for ${e.message}` : e.type === 'kept' ? `Memory: ${e.message}` : e.message ?? e.why ?? e.type);
}
function drawFeed(toEnd) {
  const box = $('feed'); if (!box) return;
  const end = toEnd || box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const extra = [];
  if (J.echo) extra.push(el('div', { className: 'ev' }, el('time', { textContent: clock(Date.now()) }), el('div', {}, el('b', { textContent: `${S.owner} ` }), J.echo)));
  if (J.status?.thinking) extra.push(el('div', { className: 'ev' }, el('time'), el('div', {}, el('div', { className: 'reply' }, el('b', { textContent: `${S.james} ` }), J.status.saying || 'is thinking'))));
  box.replaceChildren(...(on() || J.feed.length ? [] : [nothing(notOn())]), ...J.feed.map(entry).filter(Boolean), ...extra);
  if (!on() && J.feed.length) box.append(nothing(notOn()));
  if (end) box.scrollTop = box.scrollHeight;
}
function drawStats() {
  const box = $('facts'), s = J.status; if (!box) return;
  const p = (text, look) => el('span', { className: `pill ${look}` }, el('i'), text);
  box.replaceChildren(...(on() && s ? [p(s.engine ? s.model.replace(/\.gguf$/, '') : 'Model not loaded', s.engine ? 'good' : 'bad'), p(s.discord ? `Discord: ${s.discord}` : s.discordProblem || 'Discord: connecting', s.discord && !s.discordProblem ? 'good' : s.discordProblem ? 'bad' : 'busy'), s.call ? p(s.call, 'good') : null, el('span', { className: 'grow' }), el('span', { className: 'num', title: 'Time to his first sentence: the last answer, and the average of the last 20', textContent: `First sentence ${secs(s.lastFirstSentenceMs)}, average ${secs(s.firstSentenceAvgMs)}` })] : []).filter(Boolean));
  const stop = $('stop'); if (stop) stop.disabled = !(s?.talking || s?.thinking);
}
let polling = false;
async function poll() {
  if (polling || !S) return; polling = true;
  if (!on() && VOICE.on) voiceStop();
  try {
    if (!on()) { if (J.status) { J.status = null; drawChip(); drawStats(); } return; }
    const was = JSON.stringify([J.status?.thinking, J.status?.saying]);
    J.status = await api('GET', '/api/status'); drawChip(); drawStats(); drawMic(); window.backdrop?.james(J.status);
    const more = await api('GET', `/api/log?after=${J.after}`);
    if (J.after) for (const e of more) { if (e.type === 'turn') window.backdrop?.said(); else if (e.type === 'tool') window.backdrop?.did(); }
    if (more.length) { J.after = more.at(-1).time; J.feed = [...J.feed, ...more].slice(-300); if (J.echo && more.some((e) => e.type === 'turn' && e.heard === J.echo)) J.echo = ''; }
    if (more.length || was !== JSON.stringify([J.status.thinking, J.status.saying])) drawFeed();
  } catch { /* he is going down or coming up; the next look says so */ } finally { polling = false; }
}
setInterval(poll, 700);

// ---- Talking to him out loud: this PC's microphone and speakers (src/voice/desk.js does the rest, as in a call) ----
// Kept going whatever page is open. His sentences come one at a time and are played here, so the microphone's echo
// cancelling hears them as the PC's own sound.
const VOICE = { on: false, starting: false, ctx: null, mic: null, node: null, gather: [], have: 0, playing: null, why: '' };
function drawMic() {
  const b = $('mic'); if (!b) return;
  b.textContent = VOICE.starting ? 'Starting…' : VOICE.on ? 'Listening' : 'Talk out loud';
  b.classList.toggle('on', VOICE.on); b.disabled = VOICE.starting || !on();
  b.title = VOICE.on ? `${S.james} hears you through this PC's microphone and answers out loud. ${J.status?.live ? 'Live conversation is on: no name needed.' : `Say "${S.james}" for him to answer, or turn live conversation on.`} Click to stop.` : `Talk to ${S.james} out loud, here at the PC`;
}
function voiceSays(m) { J.feed.push({ type: 'error', time: Date.now(), where: 'Talking out loud', message: m }); drawFeed(true); }
async function voiceOn() {
  if (VOICE.on || VOICE.starting) return; VOICE.starting = true; drawMic();
  try {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
      .catch((err) => { throw new Error(err.name === 'NotAllowedError' ? 'Windows isn\'t letting apps use the microphone. Turn on Settings > Privacy & security > Microphone > "Let desktop apps access your microphone".' : err.name === 'NotFoundError' ? 'No microphone was found on this PC.' : `The microphone didn't start (${err.message}).`); });
    await jam('desk', true);
    const ctx = new AudioContext({ sampleRate: 48000 }); await ctx.resume();
    const src = ctx.createMediaStreamSource(mic);
    const take = (block) => { // 48 kHz floats -> a tenth of a second of 16-bit, then on to him
      VOICE.gather.push(block); VOICE.have += block.length; if (VOICE.have < 4800) return;
      const out = new Int16Array(VOICE.have); let i = 0;
      for (const b of VOICE.gather.splice(0)) for (const s of b) out[i++] = Math.max(-32768, Math.min(32767, Math.round(s * 32767)));
      VOICE.have = 0; window.browser.desk.hear(out.buffer);
    };
    try { await ctx.audioWorklet.addModule('mic.js'); VOICE.node = new AudioWorkletNode(ctx, 'mic'); VOICE.node.port.onmessage = (e) => take(e.data); }
    catch { VOICE.node = ctx.createScriptProcessor(2048, 1, 1); VOICE.node.onaudioprocess = (e) => take(e.inputBuffer.getChannelData(0).slice()); }
    const mute = ctx.createGain(); mute.gain.value = 0; // the microphone isn't played back
    src.connect(VOICE.node).connect(mute).connect(ctx.destination);
    Object.assign(VOICE, { on: true, ctx, mic });
  } catch (err) { voiceSays(err.message); voiceStop(); } finally { VOICE.starting = false; drawMic(); }
}
function voiceStop() {
  VOICE.on = false; VOICE.playing?.src.stop(); VOICE.playing = null;
  VOICE.mic?.getTracks().forEach((t) => t.stop()); VOICE.ctx?.close().catch(() => {}); Object.assign(VOICE, { ctx: null, mic: null, node: null, gather: [], have: 0 });
  drawMic();
}
async function voiceOff() { voiceStop(); await jam('desk', false).catch(() => {}); }
// A sentence of his: played, and he's told when it began and ended.
async function play({ clip: id, raw, audio }) {
  const told = (what) => window.browser.desk.told(id, what);
  if (!VOICE.ctx) return told('failed');
  try {
    const bytes = Uint8Array.from(atob(audio), (c) => c.charCodeAt(0));
    let buf;
    if (raw) { const s = new Int16Array(bytes.buffer, 0, bytes.length >> 1), n = s.length >> 1; buf = VOICE.ctx.createBuffer(2, n, 48000); const l = buf.getChannelData(0), r = buf.getChannelData(1); for (let i = 0; i < n; i++) { l[i] = s[i * 2] / 32768; r[i] = s[i * 2 + 1] / 32768; } }
    else buf = await VOICE.ctx.decodeAudioData(bytes.buffer);
    if (!VOICE.ctx) return told('failed');
    const src = VOICE.ctx.createBufferSource(); src.buffer = buf; src.connect(VOICE.ctx.destination);
    VOICE.playing = { id, src }; src.onended = () => { if (VOICE.playing?.id === id) VOICE.playing = null; told('ended'); };
    src.start(); told('playing');
  } catch (err) { console.error('his voice', err); told('failed'); }
}
window.browser.desk.on((m) => {
  if (m.clip) play(m);
  else if (m.stop && VOICE.playing?.id === m.stop) { const p = VOICE.playing; VOICE.playing = null; p.src.onended = null; p.src.stop(); }
  else if (m.off && VOICE.on) { voiceStop(); voiceSays(J.status?.call && !J.status?.desk ? `${S.james} went into your Discord call, so talking out loud here stopped.` : `Talking out loud stopped: ${S.james} isn't there.`); }
});

// ---- Memory ----
async function memoryPage() {
  const tabs = { facts: 'Facts', projects: 'Projects', story: 'Story', lines: 'Everything said', talk: 'In view now', find: 'Search by meaning' };
  const out = el('div'), n = note();
  body.replaceChildren(el('div', { className: 'sheet wide' }, heading('Memory', n), el('div', { className: 'pick' }, ...Object.entries(tabs).map(([k, t]) => el('button', { className: k === J.mem ? 'on' : '', textContent: t, onclick: () => { J.mem = k; memoryPage(); } }))), out));
  if (!on()) { out.replaceChildren(nothing(`${notOn()} His memory can be opened while he's on.`)); return; }
  const change = (b) => tryTo(n, async () => { await api('POST', '/api/memory', b); await memoryPage(); });
  const here = J.mem;
  await tryTo(n, async () => {
    if (here === 'lines') return linesView(out, n);
    if (here === 'find') return findView(out, n);
    if (here === 'talk') return talkView(out);
    const m = await api('GET', '/api/memory');
    if (J.mem === here) out.replaceChildren(...({ facts: factsView, projects: projectsView, story: storyView })[here](m, change));
  });
}
function editRow(show, fields, save, remove, removeText = 'Remove') {
  const row = el('div', { className: 'row top' });
  const view = () => row.replaceChildren(show, btn('Edit', edit), remove ? sureBtn(removeText, 'Click again', remove) : '');
  const edit = () => { const f = fields(); row.replaceChildren(el('div', { className: 'editing' }, ...f), btn('Save', () => save(...f.map((x) => x.value)), 'go'), btn('Cancel', view)); f.at(-1).focus(); };
  view(); return row;
}
const searchable = (rows, placeholder) => { const i = input('', { placeholder, oninput: () => { for (const r of rows) r.hidden = !r.textContent.toLowerCase().includes(i.value.toLowerCase()); } }); return i; };
function factsView(m, change) {
  const rows = m.facts.map((f) => editRow(el('div', { className: 'main plain' }, el('b', { textContent: f.about }), el('span', { textContent: f.fact }), el('small', { textContent: `${day(f.updated)}${f.source ? `, ${f.source}` : ''}` })),
    () => [input(f.about), area(f.fact)], (about, fact) => change({ do: 'fact_edit', id: f.id, about, fact }), () => change({ do: 'fact_remove', id: f.id })));
  const about = input('', { placeholder: 'Who or what' }), fact = input('', { placeholder: 'The fact, as a sentence' }); fact.style.flex = '1';
  return [el('div', { className: 'line' }, about, fact, btn('Add', () => change({ do: 'fact_add', about: about.value, fact: fact.value }))), el('div', { className: 'line' }, searchable(rows, `Search ${m.facts.length} facts`)),
    ...(rows.length ? rows : [nothing('No facts yet.')]),
    ...(m.removed.length ? [el('h2', { textContent: 'Removed' }), ...m.removed.map((f) => el('div', { className: 'row top' }, el('div', { className: 'main plain' }, el('b', { textContent: f.about }), el('span', { textContent: f.fact })), btn('Put back', () => change({ do: 'fact_back', id: f.id })), sureBtn('Delete for good', 'Click again', () => change({ do: 'fact_delete', id: f.id }))))] : [])];
}
function projectsView(m, change) {
  const name = input('', { placeholder: 'A new project\'s name' });
  const KINDS = { todo: 'Open', done: 'Done', decision: 'Decisions', note: 'Notes' };
  return [el('div', { className: 'line' }, name, btn('Add', () => change({ do: 'project_add', name: name.value }))), ...(m.projects.length ? [] : [nothing('No projects yet.')]), ...m.projects.map((p) => {
    const f = { name: input(p.name), goal: area(p.goal), state: area(p.state), next: area(p.next) };
    const status = el('select', {}, ...[...new Set(['active', 'paused', 'done', p.status])].map((x) => el('option', { value: x, textContent: x, selected: x === p.status })));
    const item = (i) => editRow(el('div', { className: 'main plain' }, el('span', { textContent: i.text })), () => [area(i.text)], (text) => change({ do: 'item_edit', id: i.id, text }), () => change({ do: 'item_remove', id: i.id }));
    const add = area('', { rows: 1, placeholder: 'Add to this project' }), kind = el('select', {}, ...Object.entries(KINDS).map(([v, t]) => el('option', { value: v, textContent: t })));
    const tick = (i) => { const r = item(i); r.prepend(el('input', { type: 'checkbox', checked: i.kind === 'done', title: 'Done', onchange: (e) => change({ do: 'item_edit', id: i.id, kind: e.target.checked ? 'done' : 'todo' }) })); return r; };
    return el('details', {}, el('summary', {}, el('b', { textContent: p.name }), el('small', { textContent: ` ${p.status}, ${day(p.updated)}` })),
      el('div', { className: 'form' }, 'Name', f.name, 'Goal', f.goal, 'Where it stands', f.state, 'Next', f.next, 'Status', status),
      el('div', { className: 'line' }, btn('Save', () => change({ do: 'project_edit', id: p.id, name: f.name.value, goal: f.goal.value, state: f.state.value, next: f.next.value, status: status.value }), 'go'), sureBtn('Delete project', 'Click again to delete it', () => change({ do: 'project_remove', id: p.id }))),
      ...Object.entries(KINDS).flatMap(([k, t]) => { const l = p.items.filter((i) => i.kind === k); return l.length ? [el('h2', { textContent: t }), ...l.map(k === 'todo' || k === 'done' ? tick : item)] : []; }),
      el('div', { className: 'line' }, add, kind, btn('Add', () => add.value.trim() && change({ do: 'item_add', project: p.id, kind: kind.value, text: add.value }))));
  })];
}
function storyView(m, change) {
  const rows = m.story.map((e) => editRow(el('div', { className: 'main plain' }, el('b', { textContent: day(e.at) }), el('span', { textContent: e.summary })), () => [area(e.summary, { rows: 5 })], (summary) => change({ do: 'story_edit', id: e.id, summary }), () => change({ do: 'story_remove', id: e.id })));
  return [el('div', { className: 'line' }, searchable(rows, 'Search the story')), ...(rows.length ? rows : [nothing('No story yet.')])];
}
async function linesView(out, n) {
  const find = input('', { placeholder: 'Search every line ever said' }), list = el('div'), more = btn('Older', () => fill(true)); let last;
  const fill = async (older) => {
    const got = await api('GET', `/api/memory/lines?find=${encodeURIComponent(find.value)}${older && last ? `&before=${last}` : ''}`);
    if (!older) list.replaceChildren();
    last = got.at(-1)?.id; more.hidden = got.length < 100;
    list.append(...got.map((l) => { const row = el('div', { className: 'row top' }, el('time', { textContent: `${day(l.at)} ${clock(l.at)}` }), el('div', { className: 'main plain' }, el('b', { textContent: l.who }), el('span', { textContent: l.text })), sureBtn('Delete', 'Click again', () => tryTo(n, async () => { await api('POST', '/api/memory', { do: 'line_remove', id: l.id }); row.remove(); }))); return row; }));
    if (!list.children.length) list.append(nothing('Nothing matches.'));
  };
  find.oninput = () => fill(); out.replaceChildren(el('div', { className: 'line' }, find), list, more); await fill();
}
function findView(out, n) {
  const about = input('', { placeholder: 'What to look for, in your own words' }), list = el('div');
  about.onkeydown = (e) => { if (e.key === 'Enter') tryTo(n, async () => { const got = await api('GET', `/api/memory/find?about=${encodeURIComponent(about.value)}`); const K = { fact: 'Fact', episode: 'Story', talk: 'Said' }; list.replaceChildren(...(got.length ? got.map((h) => el('div', { className: 'row top' }, el('div', { className: 'main plain' }, el('b', { textContent: K[h.kind] }), el('span', { textContent: h.text })))) : [nothing('Nothing like that in his memory.')])); }); };
  out.replaceChildren(el('p', { className: 'empty', textContent: 'This is how he looks things up himself. Press Enter to search.' }), el('div', { className: 'line' }, about), list); about.focus();
}
async function talkView(out) {
  const h = await api('GET', '/api/history');
  out.replaceChildren(el('p', { className: 'empty', textContent: 'The conversation he\'s carrying word for word. Clearing it leaves his facts, projects and story alone.' }), el('div', { className: 'line' }, sureBtn('Clear it', 'Click again to clear', async () => { await api('POST', '/api/history/clear'); memoryPage(); })), ...(h.length ? h.slice(-200).map((m) => el('div', { className: `said ${m.role}`, textContent: m.content })) : [nothing('Nothing yet.')]));
}

// ---- Persona ----
async function personaPage() {
  const n = note();
  if (!on()) { body.replaceChildren(el('div', { className: 'sheet wide' }, heading('Persona'), nothing(`${notOn()} His persona can be changed while he's on.`))); return; }
  const words = area('', { className: 'text persona' });
  body.replaceChildren(el('div', { className: 'sheet wide full' }, heading('Persona', n, btn('Save', () => tryTo(n, async () => { await api('PUT', '/api/persona', { text: words.value }); return 'Saved. He\'s reading it now.'; }), 'go')), words));
  await tryTo(n, async () => { words.value = (await api('GET', '/api/persona')).text; });
}

// ---- Settings pages ----
const field = (label, small, control) => el('div', { className: 'set' }, el('label', {}, label, small ? el('small', { textContent: small }) : null), control);
const secret = (saved, what) => input('', { type: 'password', placeholder: saved ? 'Saved. Type here to replace it' : what });
// Saves, then restarts him if he's on (he reads his settings when he starts).
async function saveAll(n, changes) {
  const some = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
  await jam('save', some);
  if (S.run.state === 'nomodel') { jam('start').catch(() => {}); return changes.MODEL_PATH ? `Saved. ${S.james} is starting on it.` : 'Saved.'; }
  if (on() || S.run.state === 'failed' || S.run.state === 'starting') { jam('restart').catch(() => {}); return `Saved. ${S.james} is restarting with it.`; }
  return 'Saved.';
}
const typed = (i) => i.value.trim() || undefined; // a key left empty stays as it was

// The places he can think that aren't this PC. Each has its own key and its own list of models.
const AWAY = {
  openrouter: { name: 'OpenRouter', KEY: 'OPENROUTER_API_KEY', MODEL: 'OPENROUTER_MODEL', hint: 'Paste the key (sk-or-...)', from: 'From openrouter.ai/keys. Kept on this PC and never shown again.', check: true,
    about: (j) => `${j} can think with a model at OpenRouter instead. It runs on your own key, and what is said to him is sent there.` },
  nvidia: { name: 'NVIDIA', KEY: 'NVIDIA_API_KEY', MODEL: 'NVIDIA_MODEL', hint: 'Paste the key (nvapi-...)', from: 'From build.nvidia.com, free with an NVIDIA account. Kept on this PC and never shown again.',
    about: (j) => `${j} can think with one of the models NVIDIA runs for free. The key is free too; NVIDIA limits how many requests a minute it takes. What is said to him is sent there.` },
};
async function modelPage(said, top) {
  const n = note(), [list, { values: v, saved, installed }] = await Promise.all([jam('models'), jam('settings')]);
  if (J.page !== 'model') return;
  if (said) n.say(said);
  if (top) setTimeout(() => { for (let e = body; e; e = e.parentElement) e.scrollTop = 0; }, 0); // back to the top, where it says where he thinks now
  const where = AWAY[v.MODEL_SOURCE] ? v.MODEL_SOURCE : '';
  // Saved: the page is drawn again, so it shows what is in use now.
  const saveAnd = (changes) => tryTo(n, async () => { modelPage(await saveAll(n, changes)); });
  const use = (p) => saveAnd({ MODEL_SOURCE: '', MODEL_PATH: p, ENGINE_CPU_LAYERS: '', ENGINE_GPU_LAYERS: '' });
  const ctx = input(v.ENGINE_CONTEXT, { placeholder: '65536', inputMode: 'numeric' }), gpu = input(v.ENGINE_GPU_LAYERS, { placeholder: 'Automatic', inputMode: 'numeric' }), cpu = input(v.ENGINE_CPU_LAYERS, { placeholder: 'Automatic', inputMode: 'numeric' });
  const search = v.EMBED_MODEL_PATH, useSearch = (p) => tryTo(n, () => saveAll(n, { EMBED_MODEL_PATH: p }));
  const picked = el('div', { className: 'line' }, el('span', { textContent: search ? search.split(/[\\/]/).at(-1) : installed ? 'None. He searches his memory by words.' : 'bge-m3' }), btn('Choose', async () => { const p = await jam('chooseModel'); if (p) useSearch(p); }), search ? btn(installed ? 'Use none' : 'Use bge-m3', () => useSearch('')) : null);

  const part = (id) => {
    const A = AWAY[id], mine = where === id;
    let chosen = v[A.MODEL], all = null;
    const key = secret(saved[A.KEY], A.hint), find = input('', { placeholder: 'Search the models, or type one\'s exact name' }), found = el('div', { className: 'orlist' }), keyHow = el('div', { className: 'check' }), nowLine = el('div', { className: 'line' });
    const price = (m) => (m.in == null ? '' : m.in === 0 && m.out === 0 ? ', free' : `, $${m.in.toFixed(2)} in and $${(m.out ?? 0).toFixed(2)} out for a million tokens`);
    const drawNow = () => nowLine.replaceChildren(el('b', { textContent: chosen || 'None chosen yet' }), ...(mine && chosen && chosen === v[A.MODEL] ? [el('span', { className: 'pill good' }, el('i'), 'In use')] : []));
    const drawList = () => {
      if (!all) return;
      const q = find.value.trim().toLowerCase(), hits = all.filter((m) => !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q));
      found.replaceChildren(...hits.slice(0, 60).map((m) => el('div', { className: `row card${m.id === chosen ? ' now' : ''}` }, el('div', { className: 'main plain' }, el('b', { textContent: m.name }), el('small', { textContent: `${m.name === m.id ? '' : m.id}${m.context ? `, holds ${Math.round(m.context / 1000)}k tokens` : ''}${price(m)}`.replace(/^, /, '') })),
        m.tools === false ? el('span', { className: 'pill bad', title: `${S.james} looks things up and remembers through tools. This model can't call them.` }, el('i'), 'No tools') : null,
        mine && m.id === v[A.MODEL] ? el('span', { className: 'pill good' }, el('i'), 'In use') : btn('Use this one', () => { chosen = m.id; drawNow(); drawList(); useIt(); }))),
        ...(hits.length > 60 ? [el('p', { className: 'empty', textContent: `${hits.length - 60} more. Type more of the name.` })] : []),
        ...(!hits.length && q ? [el('div', { className: 'line' }, el('span', { className: 'empty', textContent: 'Not in the list.' }), btn(`Use "${find.value.trim()}" anyway`, () => { chosen = find.value.trim(); drawNow(); useIt(); }))] : []));
    };
    const load = () => { found.replaceChildren(el('p', { className: 'empty', textContent: `Getting the list from ${A.name}` })); jam('awayModels', id).then((l) => { all = l; drawList(); }, (err) => found.replaceChildren(el('div', { className: 'line' }, el('span', { className: 'note bad', textContent: `The list didn't come (${err.message}). The model's exact name can be typed above.` }), btn('Try again', load)))); };
    find.oninput = () => { if (all) drawList(); else if (find.value.trim()) { chosen = find.value.trim(); drawNow(); } };
    const checkKey = async () => { keyHow.replaceChildren(el('span', { className: 'empty', textContent: `Checking with ${A.name}` })); const d = await jam('awayKey', id, typed(key)); keyHow.replaceChildren(el('span', { className: `pill ${d.ok ? 'good' : 'bad'}` }, el('i'), d.ok ? `The key works${d.left != null ? `: $${Number(d.left).toFixed(2)} left on it` : ''}` : d.why)); };
    // What happened is said right here, by the key and by the button, not only at the top of a long page.
    const said = note(), saidKey = note();
    const useIt = async () => {
      said.say(''); saidKey.say('');
      if (!saved[A.KEY] && !typed(key)) { const t = `Paste your ${A.name} key here first. Then choose the model.`; saidKey.say(t, true); said.say(t, true); key.focus(); key.scrollIntoView({ block: 'center' }); return; }
      if (!chosen) { said.say('Choose a model from the list first.', true); return; }
      said.say('Saving');
      try { modelPage(await saveAll(n, { MODEL_SOURCE: id, [A.MODEL]: chosen, [A.KEY]: typed(key) }), true); } catch (err) { said.say(`It wasn't saved: ${err.message}`, true); }
    };
    key.onkeydown = (e) => { if (e.key === 'Enter' && chosen) useIt(); };
    drawNow(); load();
    return [el('h2', { textContent: A.name }), el('p', { textContent: A.about(S.james) }),
      field('Key', A.from, el('div', { className: 'line' }, key, A.check ? btn('Check it', () => checkKey().catch(() => {})) : null)), el('div', { className: 'line' }, saidKey), ...(A.check ? [keyHow] : []),
      field('Model', 'Press "Use this one" on a model and he switches to it.', nowLine),
      el('div', { className: 'line' }, find), found,
      el('div', { className: 'line end' }, said, btn(mine ? 'Save and restart him' : `Use ${A.name}`, useIt, 'go'))];
  };

  // The model that makes his pictures: at OpenRouter, on the same key, wherever he thinks.
  const pictures = () => {
    const pick = el('select', { className: 'text' }), said = note();
    jam('pictureModels').then(({ list, usual }) => {
      const now = v.OPENROUTER_IMAGE_MODEL || usual;
      pick.replaceChildren(...[...(list.some((m) => m.id === now) ? [] : [{ id: now, name: now, edits: true }]), ...list].map((m) => el('option', { value: m.id, textContent: `${m.name}${m.edits ? '' : ' (makes pictures, can\'t change one)'}`, selected: m.id === now })));
    }, (err) => said.say(`The list didn't come (${err.message}).`, true));
    pick.onchange = () => tryTo(said, () => saveAll(said, { OPENROUTER_IMAGE_MODEL: pick.value }));
    return [el('h2', { textContent: 'Pictures' }), el('p', { textContent: `${S.james} makes and changes pictures with a picture model at OpenRouter, on the OpenRouter key above. Each picture is paid for from that key.` }),
      field('Picture model', saved.OPENROUTER_API_KEY ? 'Choosing one saves it.' : 'Needs the OpenRouter key above.', pick), el('div', { className: 'line' }, said)];
  };

  body.replaceChildren(el('div', { className: 'sheet wide' }, heading('Model', n),
    el('div', { className: 'line' }, el('span', { className: 'pill good' }, el('i'), where ? `${S.james} thinks at ${AWAY[where].name}` : `${S.james} thinks on this PC`)),
    el('h2', { textContent: 'On this PC' }),
    ...(list.length ? [] : [el('p', { textContent: `Any chat model in a .gguf file works, as long as this PC can hold it. Ones in your Downloads folder show up here by themselves.` })]),
    ...list.map((m) => el('div', { className: `row card${m.now ? ' now' : ''}` }, el('div', { className: 'main plain' }, el('b', { textContent: m.name }), el('small', { textContent: `${size(m.size)}${m.tuned ? ', tuned for this PC' : ''}` })), m.now ? el('span', { className: 'pill good' }, el('i'), 'In use') : btn('Use this one', () => use(m.path)))),
    el('div', { className: 'line' }, btn(list.length ? 'Choose another file' : 'Choose a file', async () => { const p = await jam('chooseModel'); if (p) use(p); })),
    ...part('openrouter'), ...pictures(), ...part('nvidia'),
    el('h2', { textContent: 'How the one on this PC runs' }),
    field('Context', 'How many tokens it can hold at once, his conversation and background memory work together.', ctx),
    field('Layers on the graphics card', 'Empty lets him work it out.', gpu), field('Expert layers kept in RAM', 'For mixture-of-experts models too big for the card. Empty lets him work it out.', cpu),
    field('Memory search model', 'An embedding model (.gguf) lets him find things in his memory by what they mean. It always runs on this PC.', picked),
    el('div', { className: 'line end' }, btn('Save and restart him', () => tryTo(n, () => saveAll(n, { ENGINE_CONTEXT: ctx.value, ENGINE_GPU_LAYERS: gpu.value, ENGINE_CPU_LAYERS: cpu.value })), 'go'))));
}

async function discordPage() {
  const n = note(), { values: v, saved } = await jam('settings');
  if (J.page !== 'discord') return;
  const token = secret(saved.DISCORD_TOKEN, 'Paste the bot token'), name = input(v.BOT_NAME), owner = input(v.OWNER_NAME), ids = input(v.OWNER_IDS, { placeholder: 'A long number' }), chans = input(v.CHAT_CHANNEL_IDS, { placeholder: 'Every channel he can see' });
  const how = el('div', { className: 'check' });
  const look = async (t) => {
    how.replaceChildren(el('span', { className: 'empty', textContent: 'Checking with Discord' }));
    const d = await jam('discord', t);
    how.replaceChildren(el('span', { className: `pill ${d.ok ? 'good' : 'bad'}` }, el('i'), d.ok ? `The token works: ${d.name}` : d.why), ...(d.ok && d.reads === false ? [el('span', { className: 'pill bad' }, el('i'), 'Message Content Intent is off, so he can\'t read messages')] : []),
      ...(d.portal ? [btn('Open his page on Discord', () => go('newTab', d.portal))] : []), ...(d.invite ? [btn('Add him to a server', () => go('newTab', d.invite))] : []));
    return d;
  };
  body.replaceChildren(el('div', { className: 'sheet wide' }, heading('Discord', n), how,
    ...(saved.DISCORD_TOKEN ? [] : [el('p', { textContent: 'He needs a bot of his own on Discord. Make one in the developer portal, open its Bot page, turn on Message Content Intent, then copy the token here.' }), el('div', { className: 'line' }, btn('Open the developer portal', () => go('newTab', 'https://discord.com/developers/applications')))]),
    field('Bot token', 'Kept on this PC, and never shown again once saved.', token),
    field('Your Discord user ID', 'How he knows it\'s you. In Discord, turn on Developer Mode, then right-click your name and choose Copy User ID. Put a comma between several.', ids),
    field('His name', 'What people say to get him to answer.', name), field('Your name', '', owner), field('Text channels where he listens for his name', 'Channel IDs with commas between them. He always answers direct messages and mentions.', chans),
    el('div', { className: 'line end' }, btn('Save and restart him', () => tryTo(n, async () => {
      if (!name.value.trim()) throw new Error('he needs a name');
      if (!/^\s*\d{15,21}(\s*,\s*\d{15,21})*\s*$/.test(ids.value)) throw new Error('your Discord user ID is a number of 17 to 20 digits');
      if (typed(token)) { const d = await look(typed(token)); if (!d.ok) throw new Error(`${d.why} Nothing was saved.`); }
      const said = await saveAll(n, { DISCORD_TOKEN: typed(token), OWNER_IDS: ids.value, BOT_NAME: name.value, OWNER_NAME: owner.value, CHAT_CHANNEL_IDS: chans.value });
      token.value = ''; token.placeholder = 'Saved. Type here to replace it'; return said;
    }), 'go'))));
  if (saved.DISCORD_TOKEN) look().catch(() => {});
}

async function voicePage() {
  const n = note(), { values: v, saved } = await jam('settings');
  if (J.page !== 'voice') return;
  const fish = secret(saved.FISH_API_KEY, 'Fish Audio key'), groq = secret(saved.GROQ_API_KEY, 'Groq key'), voice = input(v.FISH_VOICE_ID, { placeholder: 'Fish Audio voice ID' }), model = input(v.FISH_TTS_MODEL, { placeholder: 's1' });
  const quiet = input(v.VOICE_SILENCE_MS, { placeholder: '800', inputMode: 'numeric' }), short = input(v.VOICE_MIN_UTTERANCE_MS, { placeholder: '1000', inputMode: 'numeric' });
  body.replaceChildren(el('div', { className: 'sheet wide' }, heading('Voice and hearing', n),
    el('h2', { textContent: 'His voice' }), field('Fish Audio key (optional)', 'Without one he uses the voice that comes with Windows. Never shown again once saved.', fish), field('Voice ID', '', voice), field('Voice model', '', model),
    el('div', { className: 'line' }, btn('Hear the saved voice', () => tryTo(n, async () => { n.say('Getting it'); const a = new Audio(await jam('sample')); await a.play(); return 'Playing.'; }))),
    el('h2', { textContent: 'His hearing' }), field('Groq key (optional)', 'He hears on this PC, with no key. With one, speech is sent to Groq\'s larger model instead.', groq),
    field('Silence that ends a line', 'In thousandths of a second. Shorter answers sooner but can cut people off.', quiet), field('Shortest speech he listens to', 'In thousandths of a second. Anything shorter is taken for noise.', short),
    el('div', { className: 'line end' }, btn('Save and restart him', () => tryTo(n, async () => { const said = await saveAll(n, { FISH_API_KEY: typed(fish), GROQ_API_KEY: typed(groq), FISH_VOICE_ID: voice.value, FISH_TTS_MODEL: model.value, VOICE_SILENCE_MS: quiet.value, VOICE_MIN_UTTERANCE_MS: short.value }); for (const i of [fish, groq]) if (i.value) { i.value = ''; i.placeholder = 'Saved. Type here to replace it'; } return said; }), 'go'))));
}

// ---- Conversation ---- how he times himself in a call (src/voice/conversation.js). Takes effect at once, no restart.
const TALK = [
  ['Live conversation', [
    ['live', 'Live conversation', 'A flowing talk: alone with him nobody has to say his name, he waits through your pauses, and you can talk over him. Off, he answers only when he hears his name. You can also just tell him.'],
  ]],
  ['Waiting for you to finish', [
    ['silenceMs', 'Quiet before he answers', 'Seconds, after a thought that sounds finished. He gives an unfinished one longer.'],
    ['minMs', 'Never less than', 'Seconds'], ['maxMs', 'Never more than', 'Seconds'],
    ['adaptive', 'Fit it to each person', 'Uses the pauses he has learned from them.'], ['learning', 'Keep learning how people talk', ''],
  ]],
  ['Speaking up by himself', [
    ['proactive', 'He may speak when it has gone quiet', 'He gets the chance and decides; often the answer is nothing.'],
    ['speakUpMs', 'Quiet before he may, alone with you', 'Seconds, when he hasn\'t picked a time himself'], ['speakUpMinMs', 'Never sooner than', 'Seconds'], ['speakUpMaxMs', 'Never later than', 'Seconds'],
    ['aloneMost', 'Times in a row with nobody answering', 'Then he waits until somebody speaks.'],
  ]],
  ['With other people in the call', [
    ['deadSpotMs', 'Dead spot before he may jump in', 'Seconds of quiet. Otherwise everyone has to say his name, you too.'],
    ['followUpMs', 'Time to answer him without his name', 'Seconds after he spoke to someone. If it wasn\'t meant for him he stays quiet. 0: his name is always needed.'],
  ]],
];
async function talkPage() {
  const n = note();
  if (!on()) { body.replaceChildren(el('div', { className: 'sheet wide' }, heading('Conversation', n), nothing(`${notOn()} This can be changed while he's on.`))); return; }
  const { settings: s, people } = await api('GET', '/api/conversation');
  if (J.page !== 'conversation') return;
  const save = (k, v) => tryTo(n, async () => { await api('POST', '/api/conversation', { set: { [k]: v } }); return 'Saved.'; });
  const times = (k) => (k === 'aloneMost' ? 1 : 1000);
  const control = (k) => (typeof s[k] === 'boolean' ? el('input', { type: 'checkbox', checked: s[k], onchange: (e) => save(k, e.target.checked) })
    : input(String(s[k] / times(k)), { inputMode: 'decimal', onchange: (e) => save(k, e.target.value.trim() === '' ? NaN : Number(e.target.value) * times(k)) }));
  const who = Object.entries(people).map(([name, p]) => field(name, p.pausesKnown ? `Pauses ${secs(p.betweenSentencesMs)} between sentences and ${secs(p.midThoughtMs)} in the middle of one, ${p.wordsPerSecond} words a second. He waits ${secs(p.waitsAfterFinishedMs)}, or ${secs(p.waitsAfterUnfinishedMs)} when they sound unfinished. Came in too early ${p.tooEarly} of ${p.answers} times.` : `Nothing learned yet. He waits ${secs(p.waitsAfterFinishedMs)}.`,
    sureBtn('Start over', 'Forget it?', () => tryTo(n, async () => { await api('POST', '/api/conversation', { forget: name }); await talkPage(); }))));
  body.replaceChildren(el('div', { className: 'sheet wide' }, heading('Conversation', n), ...TALK.flatMap(([title, rows]) => [el('h2', { textContent: title }), ...rows.map(([k, label, small]) => field(label, small, control(k)))]),
    el('h2', { textContent: 'How people talk' }), ...(who.length ? who : [nothing('He learns this from live conversations.')])));
}

// Before he has ever been set up, the app opens on what he needs first: a model, then Discord.
Promise.all([jam('settings'), jam('models')]).then(([{ saved, values }, list]) => { const A = AWAY[values.MODEL_SOURCE], need = (A ? !(saved[A.KEY] && values[A.MODEL]) : !list.some((m) => m.now)) ? 'model' : !saved.DISCORD_TOKEN ? 'discord' : ''; if (need) { J.page = need; if (S?.panel === 'james') jamesPage($('under')); } }).catch(() => {});
