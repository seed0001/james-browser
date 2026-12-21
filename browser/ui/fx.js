// Touch effects on the browser's own pages (theme.css styles them; each one follows its Look setting and stops when
// Windows asks for less motion). Taken from Fast Jarvis's window (gui/fx.js) and widened:
//   - tilt: cards and new-tab tiles lean a little toward the pointer (Look: "Cards lean toward the mouse"),
//   - cursor light: a soft light follows the pointer across cards, panels and the toolbar (Look: cursor light),
//   - ripple: buttons, tabs, chips and rows ripple in the accent where they're clicked (Look: ripple),
//   - rolling numbers: counts roll to their new value (Look: rolling numbers).
(() => {
  const root = document.documentElement;
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || root.dataset.anim === 'off' || root.dataset.anim === 'minimal';

  // ---- tilt and cursor light ----
  const TILT = '.tiles button, .nt-tile, .look-theme, .row.card, .nt-card, details, .tilt';
  const LIGHT = `${TILT}, #bar, .sheet .set, .side, .nt-search, .tab`;
  let over = null, lit = null, raf = 0, px = 0, py = 0;
  function apply() {
    raf = 0;
    if (lit) { const r = lit.getBoundingClientRect(); lit.style.setProperty('--gx', `${(((px - r.left) / r.width) * 100).toFixed(1)}%`); lit.style.setProperty('--gy', `${(((py - r.top) / r.height) * 100).toFixed(1)}%`); }
    if (!over || root.dataset.tilt !== 'on') return;
    const r = over.getBoundingClientRect(), x = (px - r.left) / r.width, y = (py - r.top) / r.height, max = r.width * r.height > 160_000 ? 1.2 : 6;
    over.style.setProperty('--rx', `${((0.5 - y) * max).toFixed(2)}deg`); over.style.setProperty('--ry', `${((x - 0.5) * max).toFixed(2)}deg`);
  }
  const leave = (el) => { if (!el) return; el.classList.remove('fx-tilt'); el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); };
  document.addEventListener('pointermove', (e) => {
    if (calm() || e.pointerType === 'touch') return;
    const t = e.target.closest?.(TILT), l = root.dataset.cursorlight === 'on' ? e.target.closest?.(LIGHT) : null;
    if (t !== over) { leave(over); over = t; t?.classList.add('fx-tilt'); }
    if (l !== lit) { lit?.classList.remove('fx-lit'); lit = l; l?.classList.add('fx-lit'); }
    px = e.clientX; py = e.clientY;
    if ((t || l) && !raf) raf = requestAnimationFrame(apply);
  }, { passive: true });
  document.addEventListener('pointerleave', () => { leave(over); over = null; lit?.classList.remove('fx-lit'); lit = null; });

  // ---- ripple ----
  const RIPPLE = '.btn, .chip, .icon, .tab, #jamestab, .side > button, .pick button, .row .main, .nt-tile, .look-theme, .sug, .look-pick button';
  document.addEventListener('pointerdown', (e) => {
    if (calm() || e.button !== 0 || root.dataset.ripple !== 'on') return;
    const b = e.target.closest?.(RIPPLE);
    if (!b || b.disabled) return;
    const r = b.getBoundingClientRect();
    let box = b.querySelector(':scope > .fx-ripples');
    if (!box) { box = document.createElement('span'); box.className = 'fx-ripples'; box.setAttribute('aria-hidden', 'true'); b.append(box); }
    const d = Math.hypot(r.width, r.height) * 2, dot = document.createElement('i');
    dot.style.width = dot.style.height = `${d}px`; dot.style.left = `${e.clientX - r.left - d / 2}px`; dot.style.top = `${e.clientY - r.top - d / 2}px`;
    box.append(dot);
    dot.addEventListener('animationend', () => dot.remove(), { once: true });
  });

  // ---- rolling numbers: anything marked .num-roll ----
  const was = new WeakMap();
  const parse = (s) => { const m = /^([^\d-]*)(-?[\d,]*\d(?:\.\d+)?)(.*)$/s.exec(String(s).trim()); return m ? { pre: m[1], n: Number(m[2].replace(/,/g, '')), dec: (m[2].split('.')[1] ?? '').length, comma: m[2].includes(','), post: m[3] } : null; };
  const fmt = (v, p) => { const s = v.toFixed(p.dec); return p.pre + (p.comma ? Number(s).toLocaleString('en-US', { minimumFractionDigits: p.dec, maximumFractionDigits: p.dec }) : s) + p.post; };
  window.rollTo = (n, text) => {
    const to = parse(text), from = was.get(n);
    if (!to || from == null || from === to.n || calm() || root.dataset.rolling === 'off') { n.textContent = text; if (to) was.set(n, to.n); return; }
    was.set(n, to.n);
    const t0 = performance.now(), step = (t) => { const k = Math.min(1, (t - t0) / 600), e = 1 - (1 - k) ** 3; n.textContent = fmt(from + (to.n - from) * e, to); if (k < 1) requestAnimationFrame(step); else n.textContent = text; };
    requestAnimationFrame(step);
  };
  window.theme?.on((s) => { root.dataset.rolling = s.rollingNumbers ? 'on' : 'off'; });
})();
