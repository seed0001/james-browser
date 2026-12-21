// The web of sites: every site a dot (bigger the more it's visited), every page opened there a small dot round it, a
// line wherever one led to another, drawn on a canvas and laid out by pushes and pulls. The Web page (webPage) has it
// whole, with a search, a time slider and "Watch it grow"; James's own page has a small live one. Data: record.js web().
const GROUPS = [['Video, music, social', ['Video and music', 'Social']], ['Code, AI, learning', ['Code and servers', 'AI', 'Learning', 'News']], ['Mail, shops, money', ['Mail and calendar', 'Shopping', 'Money']], ['Search and the rest', ['Search', 'Other']]];
const groupOf = (kind) => Math.max(0, GROUPS.findIndex(([, k]) => k.includes(kind)));
const lasted = (ms) => (ms >= 3_600_000 ? `${Math.floor(ms / 3_600_000)} h ${Math.round((ms % 3_600_000) / 60_000)} min` : ms >= 60_000 ? `${Math.round(ms / 60_000)} min` : ms > 0 ? `${Math.max(1, Math.round(ms / 1000))} s` : '0 min');
const times = (n, one) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;

function makeWeb(canvas, { mini = false, onPick = () => {}, onHover = () => {} } = {}) {
  const g = canvas.getContext('2d'), sites = new Map(), pages = new Map();
  let links = [], pageLinks = [], view = { x: 0, y: 0, k: 1 }, heat = 1, until = Infinity, chosen = null, over = null, words = '', drag = null, fitted = false, still = 0, gone = false, C = null, newest = null;
  const colours = () => { const s = getComputedStyle(document.documentElement), v = (n) => s.getPropertyValue(n).trim(); C = { dots: [v('--blue'), v('--teal'), v('--green'), v('--muted')], text: v('--text'), muted: v('--muted'), line: v('--muted'), card: v('--card'), font: v('--font-ui') || 'Segoe UI', calm: v('--dist') === '0' }; still = 0; };
  colours(); window.theme?.on(() => { for (const ms of [60, 400, 1200]) setTimeout(() => { if (!gone) colours(); }, ms); }); // the theme fades in
  const seed = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h / 4294967296; };
  const shown = (o) => o.first <= until;
  const hit = (s) => !words || s.id.includes(words) || s.pages.some((p) => p.title.toLowerCase().includes(words));

  function set(d) {
    const had = sites.size, seen = new Set();
    pages.clear();
    for (const s of d.sites) {
      seen.add(s.id); let o = sites.get(s.id);
      if (!o) { // a new one starts beside a site it's tied to
        const l = d.links.find((x) => (x.b === s.id && sites.has(x.a)) || (x.a === s.id && sites.has(x.b))), by = l && sites.get(l.a === s.id ? l.b : l.a), a = seed(s.id) * 6.283, r = by ? by.R + 40 : 60 + 12 * Math.sqrt(sites.size) * 4;
        o = { x: (by?.x ?? 0) + Math.cos(a) * r, y: (by?.y ?? 0) + Math.sin(a) * r, vx: 0, vy: 0, born: had ? performance.now() : 0 }; sites.set(s.id, o); heat = Math.max(heat, 0.5);
      }
      const grew = o.pages && s.pages.length > o.pages.length;
      Object.assign(o, s, { r: Math.min(26, 5 + 2 * Math.sqrt(s.n)), g: groupOf(s.kind) }); o.R = o.r + 9 + 6.2 * Math.sqrt(s.pages.length);
      if (grew) heat = Math.max(heat, 0.2);
      [...s.pages].sort((a, b) => a.first - b.first).forEach((p, i) => { const a = i * 2.39996 + seed(s.id) * 6.283, dist = o.r + 9 + 6.2 * Math.sqrt(i); pages.set(p.id, Object.assign(p, { site: o, dx: Math.cos(a) * dist, dy: Math.sin(a) * dist, r: Math.min(4.2, 1.7 + 0.6 * Math.sqrt(p.n)) })); });
    }
    for (const k of sites.keys()) if (!seen.has(k)) sites.delete(k);
    links = d.links.map((l) => ({ ...l, a: sites.get(l.a), b: sites.get(l.b) })).filter((l) => l.a && l.b);
    for (const s of sites.values()) s.ties = 1; for (const l of links) { l.a.ties++; l.b.ties++; }
    pageLinks = d.pageLinks.map((l) => ({ ...l, a: pages.get(l.a), b: pages.get(l.b) })).filter((l) => l.a && l.b);
    newest = [...pages.values()].reduce((a, p) => (!a || p.last > a.last ? p : a), null);
    if (chosen) chosen = sites.get(chosen.id) ?? null;
    if (!had) for (let i = 0; i < 260; i++) step();
    if (!had || mini) { fitted = false; }
    still = 0;
  }
  // One step of the layout. Pushes between every two, springs along the lines, a pull to the middle.
  function step() {
    const list = [...sites.values()];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j]; let dx = b.x - a.x, dy = b.y - a.y; const d2 = dx * dx + dy * dy || 1, d = Math.sqrt(d2), min = a.R + b.R + 14;
        if (d > 900) continue;
        const f = (900 + a.R * b.R * 1.6) / d2 + (d < min ? (min - d) * 0.06 : 0); dx = (dx / d) * f; dy = (dy / d) * f;
        const wa = b.R / (a.R + b.R), wb = 1 - wa; a.vx -= dx * wa * 2; a.vy -= dy * wa * 2; b.vx += dx * wb * 2; b.vy += dy * wb * 2;
      }
      a.vx -= a.x * 0.0035; a.vy -= a.y * 0.0045;
    }
    for (const l of links) { const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y, d = Math.hypot(dx, dy) || 1, f = ((d - l.a.R - l.b.R - 60) / d) * 0.03 * Math.min(2.5, 1 + Math.log2(l.n) * 0.4) / Math.sqrt(Math.max(l.a.ties, l.b.ties)); l.a.vx += dx * f; l.a.vy += dy * f; l.b.vx -= dx * f; l.b.vy -= dy * f; }
    for (const a of list) { a.vx *= 0.72; a.vy *= 0.72; if (a !== drag?.site) { const v = Math.hypot(a.vx, a.vy), k = (v > 24 ? 24 / v : 1) * heat; a.x += a.vx * k; a.y += a.vy * k; } }
    // two sites never lie over each other, whatever pulls them together
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const a = list[i], b = list[j], dx = b.x - a.x, dy = b.y - a.y, min = a.R + b.R + 10; if (Math.abs(dx) > min || Math.abs(dy) > min) continue; const d = Math.hypot(dx, dy) || 1; if (d < min) { const p = ((min - d) / d) * 0.25; if (a !== drag?.site) { a.x -= dx * p; a.y -= dy * p; } if (b !== drag?.site) { b.x += dx * p; b.y += dy * p; } } }
    heat = drag?.site ? 0.5 : heat * 0.985; if (heat < 0.02) heat = 0;
  }
  function fit(all = false) {
    const list = [...sites.values()].filter(shown); if (!list.length) return;
    const w = canvas.clientWidth, h = canvas.clientHeight; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const s of list) { x0 = Math.min(x0, s.x - s.R); y0 = Math.min(y0, s.y - s.R); x1 = Math.max(x1, s.x + s.R); y1 = Math.max(y1, s.y + s.R); }
    const k = Math.max(0.04, Math.min(mini ? 1.3 : 1.8, (w - 40) / (x1 - x0), (h - (all || !mini ? 60 : 30)) / (y1 - y0)));
    view = { k, x: w / 2 - ((x0 + x1) / 2) * k, y: h / 2 - ((y0 + y1) / 2) * k };
  }
  function draw(now) {
    const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); if (mini) fitted = false; }
    if (!fitted) { fit(); if (heat < 0.1 || !mini) fitted = true; }
    const { x, y, k } = view, focus = over?.site ?? over ?? chosen, near = focus && new Set([focus, ...links.filter((l) => l.a === focus || l.b === focus).flatMap((l) => [l.a, l.b])]);
    const lit = (s) => (words ? hit(s) : !near || near.has(s));
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    g.translate(x, y); g.scale(k, k);
    const bend = (ax, ay, bx, by, amt) => { const mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay; return [mx - dy * amt, my + dx * amt]; };
    // site to site
    for (const l of links) {
      if (l.first > until || !shown(l.a) || !shown(l.b)) continue;
      const on = focus ? l.a === focus || l.b === focus : lit(l.a) && lit(l.b), [cx, cy] = bend(l.a.x, l.a.y, l.b.x, l.b.y, 0.12);
      g.strokeStyle = on && focus ? C.dots[l.a.g] : C.line; g.globalAlpha = on ? (focus ? 0.75 : 0.3) : 0.06; g.lineWidth = Math.min(5, 1 + Math.log2(l.n + 1) * 0.6) / Math.max(0.5, Math.sqrt(k));
      g.beginPath(); g.moveTo(l.a.x, l.a.y); g.quadraticCurveTo(cx, cy, l.b.x, l.b.y); g.stroke();
      if (on && !C.calm && (focus || mini)) { const t = ((now / 2600) + seed(l.a.id + l.b.id)) % 1, u = 1 - t; g.globalAlpha = 0.9; g.fillStyle = C.dots[l.a.g]; g.beginPath(); g.arc(u * u * l.a.x + 2 * u * t * cx + t * t * l.b.x, u * u * l.a.y + 2 * u * t * cy + t * t * l.b.y, 2.4 / Math.sqrt(k), 0, 7); g.fill(); }
    }
    // page to page: the way through a site always, between sites from closer up
    g.lineWidth = 0.8 / Math.sqrt(k);
    for (const l of pageLinks) {
      if (l.first > until) continue; const same = l.a.site === l.b.site, on = focus && (l.a.site === focus || l.b.site === focus); if (!same && !on && k < 2.2) continue;
      const ax = l.a.site.x + l.a.dx, ay = l.a.site.y + l.a.dy, bx = l.b.site.x + l.b.dx, by = l.b.site.y + l.b.dy, [cx, cy] = bend(ax, ay, bx, by, 0.18);
      g.strokeStyle = C.dots[l.a.site.g]; g.globalAlpha = lit(l.a.site) && lit(l.b.site) ? (on ? 0.7 : 0.38) : 0.05; g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(cx, cy, bx, by); g.stroke();
    }
    // the dots
    for (const s of sites.values()) {
      if (!shown(s)) continue; const on = lit(s), c = C.dots[s.g], age = s.born ? (now - s.born) / 900 : 2, grow = age < 1 ? 1 - (1 - age) ** 3 : 1;
      g.fillStyle = c; g.globalAlpha = on ? 0.07 : 0.02; g.beginPath(); g.arc(s.x, s.y, s.R * grow, 0, 7); g.fill();
      g.globalAlpha = on ? 0.62 : 0.1; g.beginPath(); for (const p of s.pages) if (shown(p)) { const px = s.x + p.dx * grow, py = s.y + p.dy * grow; g.moveTo(px + p.r, py); g.arc(px, py, p.r, 0, 7); } g.fill();
      g.globalAlpha = on ? 1 : 0.16; g.beginPath(); g.arc(s.x, s.y, s.r * grow, 0, 7); g.fill();
      if (s === chosen) { g.lineWidth = 2 / k; g.strokeStyle = C.text; g.beginPath(); g.arc(s.x, s.y, s.r + 4 / k, 0, 7); g.stroke(); }
    }
    if (newest && shown(newest) && !words) { const px = newest.site.x + newest.dx, py = newest.site.y + newest.dy, t = C.calm ? 0.4 : (now / 1600) % 1; g.strokeStyle = C.text; g.lineWidth = 1.5 / k; g.globalAlpha = 0.8 * (1 - t); g.beginPath(); g.arc(px, py, newest.r + (3 + t * 12) / Math.sqrt(k), 0, 7); g.stroke(); }
    if (over?.site) { g.globalAlpha = 1; g.strokeStyle = C.text; g.lineWidth = 1.5 / k; g.beginPath(); g.arc(over.site.x + over.dx, over.site.y + over.dy, over.r + 2.5 / k, 0, 7); g.stroke(); }
    // names: the biggest first, none over another
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.textAlign = 'center'; g.textBaseline = 'top'; const boxes = [];
    const name = (text, sx, sy, size, bold, must, colour) => {
      g.font = `${bold ? 600 : 400} ${size}px ${C.font}`; const t = text.length > 34 ? `${text.slice(0, 33)}…` : text, tw = g.measureText(t).width, b = [sx - tw / 2 - 3, sy - 1, sx + tw / 2 + 3, sy + size + 3];
      if (b[2] < 0 || b[0] > w || b[3] < 0 || b[1] > h || (!must && boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]))) return;
      boxes.push(b); g.lineWidth = 3; g.strokeStyle = C.card; g.globalAlpha = 0.85; g.lineJoin = 'round'; g.strokeText(t, sx, sy); g.globalAlpha = 1; g.fillStyle = colour; g.fillText(t, sx, sy);
    };
    const ordered = [...sites.values()].filter((s) => shown(s) && lit(s)).sort((a, b) => (b === focus) - (a === focus) || b.r - a.r).slice(0, mini ? 14 : 200);
    for (const s of ordered) if (s === focus || s.r * k > (mini ? 5 : 4)) name(s.id, x + s.x * k, y + (s.y + s.r) * k + 3, s === focus ? 13 : mini ? 11 : 12, true, s === focus, C.text);
    if (!mini && k > 1.7) for (const s of ordered) for (const p of s.pages) if (shown(p) && (!focus || s === focus || k > 3)) name(p.title, x + (s.x + p.dx) * k, y + (s.y + p.dy + p.r) * k + 2, 11, false, false, C.muted);
    if (over?.site) name(over.title, x + (over.site.x + over.dx) * k, y + (over.site.y + over.dy + over.r) * k + 5, 12, true, true, C.text);
    g.globalAlpha = 1;
  }
  let lastAt = 0;
  function loop(now) {
    if (gone || !canvas.isConnected) { gone = true; return; }
    requestAnimationFrame(loop);
    if (document.hidden || (mini && now - lastAt < 32)) return; lastAt = now;
    const busy = heat > 0; if (busy) { step(); if (mini) fitted = false; }
    still = busy || drag || over ? 0 : still + 1;
    if (still > 30 && C.calm) return; // nothing moves: nothing to draw
    if (still > 30 && !mini && now % 100 > 34) return;
    draw(now);
  }
  requestAnimationFrame(loop);
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function under(sx, sy) {
    const wx = (sx - view.x) / view.k, wy = (sy - view.y) / view.k, slack = 4 / view.k; let best = null, bd = 1e9;
    for (const s of sites.values()) { if (!shown(s)) continue; const d = Math.hypot(wx - s.x, wy - s.y); if (d < s.r + slack) return s; if (d < s.R + slack) for (const p of s.pages) { const q = Math.hypot(wx - s.x - p.dx, wy - s.y - p.dy); if (shown(p) && q < p.r + slack && q < bd) { bd = q; best = p; } } }
    return best;
  }
  canvas.onmousemove = (e) => {
    const [sx, sy] = at(e);
    if (drag) { drag.moved ||= Math.hypot(sx - drag.x, sy - drag.y) > 4; if (drag.site) { drag.site.x = (sx - view.x) / view.k; drag.site.y = (sy - view.y) / view.k; heat = 0.5; } else if (!mini) { view.x = drag.vx + sx - drag.x; view.y = drag.vy + sy - drag.y; } still = 0; return; }
    over = under(sx, sy); canvas.style.cursor = over || mini ? 'pointer' : 'grab'; onHover(over, sx, sy); still = 0;
  };
  canvas.onmouseleave = () => { over = null; onHover(null); };
  canvas.onmousedown = (e) => { if (e.button) return; const [x, y] = at(e), o = under(x, y); drag = { x, y, vx: view.x, vy: view.y, on: o, site: mini ? null : o && !o.site ? o : null }; };
  const up = () => { if (gone) { removeEventListener('mouseup', up); return; } const d = drag; drag = null; if (d && !d.moved) { if (!mini) chosen = d.on ? d.on.site ?? d.on : null; onPick(d.on); still = 0; } };
  addEventListener('mouseup', up);
  if (!mini) canvas.addEventListener('wheel', (e) => { e.preventDefault(); const [sx, sy] = at(e), k = Math.max(0.04, Math.min(7, view.k * Math.exp(-e.deltaY * 0.0014))), f = k / view.k; view = { k, x: sx - (sx - view.x) * f, y: sy - (sy - view.y) * f }; still = 0; }, { passive: false });
  return {
    set, fit: () => { fit(true); still = 0; }, find: (t) => { words = t.trim().toLowerCase(); still = 0; return words ? [...sites.values()].filter(hit) : []; }, until: (t) => { until = t; still = 0; },
    zoom: (f) => { const w = canvas.clientWidth / 2, h = canvas.clientHeight / 2, k = Math.max(0.04, Math.min(7, view.k * f)), q = k / view.k; view = { k, x: w - (w - view.x) * q, y: h - (h - view.y) * q }; still = 0; },
    to: (id) => { const s = sites.get(id); if (!s) return; chosen = s; const k = Math.max(view.k, Math.min(2.4, 220 / s.R)); view = { k, x: canvas.clientWidth / 2 - s.x * k, y: canvas.clientHeight / 2 - s.y * k }; still = 0; onPick(s); },
    count: () => { let n = 0, m = 0; for (const s of sites.values()) if (shown(s)) { n++; for (const p of s.pages) if (shown(p)) m++; } return [n, m]; },
    unpick: () => { chosen = null; still = 0; }, spot: (id) => { const s = sites.get(id); return s && [view.x + s.x * view.k, view.y + s.y * view.k]; }, stop: () => { gone = true; },
  };
}

// ---- The page ----
let webDays = 0, theWeb = null;
async function webPage(box) {
  theWeb?.stop();
  const canvas = el('canvas', { id: 'web' }), card = el('aside', { className: 'webcard', hidden: true }), count = el('span', { className: 'num webcount' }), day = el('span', { className: 'num' });
  const find = el('input', { className: 'text', placeholder: 'Find a site or page' }), slider = el('input', { type: 'range', min: 0, max: 1000, value: 1000, title: 'Drag back in time' });
  const seg = el('div', { className: 'seg' }), play = el('button', { className: 'btn', textContent: 'Watch it grow' });
  let data = null, timer = 0, open = null;
  const web = theWeb = makeWeb(canvas, { onPick: (o) => show(o) });
  const range = () => { const all = data.sites.flatMap((s) => s.pages.map((p) => p.first)); return [Math.min(...all), Math.max(...all)]; };
  const told = () => { const [s, p] = web.count(); count.textContent = `${times(s, 'site')}, ${times(p, 'page')}`; };
  const when = (v) => { if (!data?.sites.length) return; const [a, b] = range(), t = v >= 1000 ? Infinity : a + ((b - a) * v) / 1000; web.until(t); day.textContent = v >= 1000 ? 'Now' : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); told(); };
  const stop = () => { clearInterval(timer); timer = 0; play.textContent = 'Watch it grow'; };
  play.onclick = () => { if (timer) return stop(); let v = 0; web.fit(); play.textContent = 'Stop'; timer = setInterval(() => { if (!canvas.isConnected) return stop(); v += 4; slider.value = v; when(v); if (v >= 1000) stop(); }, 50); };
  slider.oninput = () => { stop(); when(Number(slider.value)); };
  find.oninput = () => web.find(find.value);
  find.onkeydown = (e) => { if (e.key === 'Enter') { const s = web.find(find.value).sort((a, b) => b.id.includes(find.value) - a.id.includes(find.value) || b.n - a.n)[0]; if (s) { find.value = ''; web.find(''); web.to(s.id); } } };
  function show(o) {
    const s = o?.site ?? o; open = s?.id ?? null; card.hidden = !s; if (!s) return;
    const row = (p) => el('button', { className: `wp${p === o ? ' on' : ''}`, title: p.url, onclick: () => go('openAt', p.url) }, el('b', { textContent: p.title }), el('small', { textContent: `${times(p.n, 'visit')}${p.ms ? `, ${lasted(p.ms)}` : ''}` }));
    const tied = data.links.filter((l) => l.a === s.id || l.b === s.id).sort((a, b) => b.n - a.n).slice(0, 8).map((l) => { const other = l.a === s.id ? l.b : l.a; return el('button', { className: 'btn small', textContent: `${l.a === s.id ? 'to' : 'from'} ${other}`, onclick: () => web.to(other) }); });
    card.replaceChildren(el('h2', {}, el('span', { textContent: s.id }), el('button', { className: 'icon', title: 'Close', onclick: () => { web.unpick(); show(null); } }, icon('x'))),
      el('p', { textContent: `${times(s.n, 'visit')}${s.ms ? `, ${lasted(s.ms)}` : ''}. First ${new Date(s.first).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}. ${s.kind}.` }),
      el('div', { className: 'line' }, el('button', { className: 'btn go', textContent: 'Open the site', onclick: () => go('openAt', s.url) })), tied.length ? el('div', { className: 'line tied' }, ...tied) : null,
      el('h3', { textContent: times(s.pages.length + (s.more ?? 0), 'page') }), el('div', { className: 'wps' }, ...[...s.pages].sort((a, b) => (b === o) - (a === o) || b.ms - a.ms || b.n - a.n).map(row)));
  }
  const ranges = () => seg.replaceChildren(...[[1, 'Today'], [7, '7 days'], [30, '30 days'], [0, 'All']].map(([d, t]) => el('button', { className: d === webDays ? 'on' : '', textContent: t, onclick: () => { webDays = d; webPage(box); } })));
  ranges();
  const empty = el('p', { className: 'empty webempty', hidden: true, textContent: 'Nothing here yet. Each site you open becomes a dot, and each page a smaller one round it.' });
  box.replaceChildren(el('div', { className: 'webpage' }, el('div', { className: 'webtop' }, el('h1', { textContent: 'Web of sites' }), count, el('span', { className: 'grow' }), find, seg, done()), canvas, empty, card,
    el('div', { className: 'webbar' }, el('div', { className: 'legend' }, ...GROUPS.map(([name], i) => el('span', { className: `g${i}` }, el('i'), name))), el('span', { className: 'grow' }), play, slider, day,
      el('button', { className: 'icon', title: 'Closer', onclick: () => web.zoom(1.35) }, icon('plus')), el('button', { className: 'btn', textContent: 'See all', onclick: () => web.fit() }))));
  const fill = async () => { data = await window.browser.ask('web', webDays); if (!canvas.isConnected) return; web.set(data); empty.hidden = data.sites.length > 0; if (!timer) when(Number(slider.value)); if (open) { const s = data.sites.find((x) => x.id === open); if (s && !card.matches(':hover')) show(s); } };
  await fill(); webPage.again = () => (canvas.isConnected ? fill() : null);
}
window.browser.on((what) => { if (what === 'recorded') webPage.again?.(); });
