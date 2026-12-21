// Recordings (recorder.js): every tab recording, newest first. Click one to watch it here; drag it out to send it
// (into Discord, an email, a folder); rename it, find it in its folder, or put it in the Recycle Bin.
const RC = { playing: null };
const clockLen = (ms) => { const s = Math.round(ms / 1000), h = Math.floor(s / 3600); return `${h ? `${h}:` : ''}${String(Math.floor(s / 60) % 60).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`; };
const bytes = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const whenWas = (at) => new Date(at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

async function recordingsPage(box) {
  const got = await window.browser.ask('recordings'); if (S.panel !== 'recordings' || !got) return;
  const { list } = got;
  if (RC.playing && !list.some((r) => r.id === RC.playing)) RC.playing = null;
  const what = (r) => [r.sound ? 'tab sound' : 'no tab sound', r.mic ? 'your voice' : '', r.cam ? 'your camera' : ''].filter(Boolean).join(', ');
  const sure = (label, fn) => el('button', { className: 'btn small red', textContent: label, onclick: (e) => { e.stopPropagation(); if (e.target.dataset.sure) fn(); else { e.target.dataset.sure = '1'; e.target.textContent = 'Click again'; setTimeout(() => { if (e.target.isConnected) { delete e.target.dataset.sure; e.target.textContent = label; } }, 3000); } } });
  const acts = (r) => el('div', { className: 'line' },
    btn('Rename', () => go('recRename', r.id)), btn('Show in folder', () => go('recFile', r.id)), btn('Open in player', () => go('recOpen', r.id)), el('span', { className: 'grow' }), sure('Delete', () => go('recRemove', r.id)));
  const card = (r) => {
    const c = el('section', { className: `rc${RC.playing === r.id ? ' on' : ''}`, draggable: true, title: 'Click to watch. Drag it out to send it.' },
      el('div', { className: 'pic' }, r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { className: 'none' }), el('span', { className: 'len num', textContent: clockLen(r.ms) })),
      el('b', { textContent: r.name }), el('small', { textContent: `${r.site || 'a page'} · ${whenWas(r.at)} · ${bytes(r.size)}` }));
    c.onclick = () => { RC.playing = r.id; recordingsPage(box); box.scrollTo({ top: 0, behavior: 'smooth' }); };
    // A real file drag, done by the browser itself: dropped anywhere that takes files, it's the MP4.
    c.ondragstart = (e) => { e.preventDefault(); go('recDrag', r.id); };
    return c;
  };
  const r = list.find((x) => x.id === RC.playing);
  const player = r ? el('section', { className: 'rplay' },
    el('video', { src: r.src, controls: true, autoplay: true, preload: 'metadata' }),
    el('div', { className: 'about' }, el('h2', { textContent: r.name }), el('p', {}, el('a', { href: '#', textContent: r.title || r.url, title: r.url, onclick: (e) => { e.preventDefault(); go('openAt', r.url); } })),
      el('p', { className: 'muted', textContent: `${whenWas(r.at)} · ${clockLen(r.ms)} · ${bytes(r.size)} · ${what(r)}` }),
      el('div', { className: 'drag', draggable: true, ondragstart: (e) => { e.preventDefault(); go('recDrag', r.id); } }, el('b', { textContent: 'Drag me out to send it' }), el('small', { textContent: 'into Discord, an email or a folder' })),
      acts(r))) : null;
  const head = [btn('Open the folder', () => go('recFolder'))];
  box.replaceChildren(el('div', { className: 'sheet recs' },
    el('h1', {}, 'Recordings', el('span', { className: 'grow' }), ...head, done()),
    player,
    list.length ? el('div', { className: 'rgrid' }, ...list.map(card)) : nothing('Nothing recorded yet. Right-click a tab, or use Menu → Record this tab, or press Alt+Shift+R on the tab.')));
}
window.browser.on((what, v) => {
  if (what !== 'recordings') return;
  if (v?.show) RC.playing = v.show;
  if (S?.panel === 'recordings') { const box = $('under'), top = box.scrollTop; recordingsPage(box).then(() => { if (!v?.show) box.scrollTop = top; }); }
});
