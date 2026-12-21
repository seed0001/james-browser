// Paints the theme main.js sends (looks.js): every setting becomes a CSS variable or a data- attribute on <html>,
// which ui.css, pages.css and theme.css read. Switching crossfades the colours (420 ms when picked, 4 minutes when the
// time of day changes it). The site in front can carry its own accent. backdrop.js and look.js listen through
// window.theme.on(fn). window.theme.preview(id) shows another theme for a moment without saving it.
(() => {
  const root = document.documentElement;
  const rgb = (h) => { const n = parseInt(String(h ?? '#000').replace('#', '').padEnd(6, '0').slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const hex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
  const mix = (a, b, k) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * k));
  const rgba = (h, a) => `rgba(${rgb(h).join(',')},${a})`;
  const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const FONTS = { segoe: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif', inter: '"Inter", "Segoe UI", sans-serif', grotesk: '"Space Grotesk", "Inter", sans-serif', mono: '"JetBrains Mono", "Cascadia Mono", monospace', bahnschrift: '"Bahnschrift", "Segoe UI", sans-serif', cascadia: '"Cascadia Code", "Cascadia Mono", monospace' };
  const COLOURS = ['bg', 'panel', 'line', 'text', 'text2', 'accent', 'accent2', 'james', 'you', 'good', 'bad', 'warn', 'selection', 'link'];
  const AREAS = ['tabs', 'address', 'marks', 'newtab', 'james', 'history', 'downloads', 'passwords', 'settings', 'menus'];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  let L = null, shown = null, site = { host: '', tint: '' }, previewing = null, previewTimer = 0, painted = null, tween = null;
  const listeners = new Set();

  // The theme as it should look now: the saved one, or one being previewed, with the site's accent over it.
  function wanted() {
    if (!L) return null;
    const id = previewing ?? L.showing, base = L.themes.find((t) => t.id === id) ?? L.themes[0];
    const s = { ...base };
    const own = L.sites?.[site.host]?.accent, tint = own === 'auto' || (!own && L.autoSite) ? site.tint : own;
    if (tint && /^#[0-9a-f]{6}$/i.test(tint) && !previewing) { s.accent = tint; s.you = tint; s.selection = tint; s.link = tint; s.siteAccent = tint; }
    return s;
  }

  function paint(s, colours = s) {
    const light = s.mode === 'light', st = root.style, set = (k, v) => st.setProperty(k, String(v));
    const c = colours, pad = { compact: 0.85, normal: 1, roomy: 1.2 }[s.density] ?? 1;
    // colours, under the names the older styles use too
    set('--bg', c.bg); set('--card', c.panel); set('--panel', c.panel); set('--line', c.line); set('--text', c.text); set('--muted', c.text2); set('--text-2', c.text2);
    set('--strip', mix(c.bg, light ? '#0f1b33' : '#000000', light ? 0.05 : 0.25));
    set('--blue', c.accent); set('--accent', c.accent); set('--accent-2', c.accent2); set('--blue-soft', mix(c.panel, c.accent, light ? 0.1 : 0.18));
    set('--teal', c.james); set('--teal-soft', mix(c.panel, c.james, light ? 0.12 : 0.2)); set('--james', c.james); set('--you', c.you);
    set('--green', c.good); set('--green-soft', mix(c.panel, c.good, light ? 0.12 : 0.18)); set('--red', c.bad); set('--red-soft', mix(c.panel, c.bad, light ? 0.1 : 0.16)); set('--warn', c.warn);
    set('--link', c.link); set('--sel', s.selectionStyle === 'solid' ? c.selection : rgba(c.selection, 0.28)); set('--sel-text', s.selectionStyle === 'solid' ? (lum(c.selection) > 0.45 ? '#111418' : '#ffffff') : 'inherit');
    set('--on-accent', lum(c.accent) > 0.45 ? '#111418' : '#ffffff'); set('--on-james', lum(c.james) > 0.45 ? '#111418' : '#ffffff'); set('--hover', rgba(c.text, light ? 0.06 : 0.08)); set('--hover-2', rgba(c.text, light ? 0.1 : 0.14));
    set('--field', mix(c.panel, c.bg, light ? 0.6 : 0.5)); set('--mist', mix(c.text2, c.panel, 0.35));
    for (const a of AREAS) set(`--area-${a}`, s[`area_${a}`]);
    // light, glass, depth
    const glowC = s.glowColour === 'james' ? c.james : s.glowColour === 'accent2' ? c.accent2 : c.accent;
    set('--glow', s.glow); set('--glow-c', glowC); set('--focus-glow', `0 0 0 ${(2 + s.focusGlow * 3).toFixed(1)}px ${rgba(glowC, (0.12 + s.focusGlow * 0.3).toFixed(2))}, 0 0 ${(s.focusGlow * 22).toFixed(0)}px ${rgba(glowC, (s.focusGlow * 0.4).toFixed(2))}`);
    set('--bloom', s.bloom); set('--glass', rgba(c.panel, (1 - s.glass * 0.55).toFixed(3))); set('--glass-strip', rgba(c.panel, (0.92 - s.glass * 0.6).toFixed(3))); set('--frost', `${s.frost}px`);
    const sh = s.shadowTint === 'accent' ? c.accent : s.shadowTint === 'black' ? '#000000' : (light ? '#0f1b33' : '#000000'), k = s.shadow * (light ? 1 : 1.8);
    set('--shadow-s', `0 1px 2px ${rgba(sh, (0.08 * k).toFixed(3))}`); set('--shadow-m', `0 4px 14px ${rgba(sh, (0.12 * k).toFixed(3))}`); set('--shadow-l', `0 12px 32px ${rgba(sh, (0.16 * k).toFixed(3))}`);
    // shape and type
    set('--r', `${s.corners}px`); set('--rc', `${s.controlCorners}px`); set('--pad', pad);
    set('--font-ui', FONTS[s.uiFont] ?? FONTS.segoe); set('--font-head', FONTS[s.headFont] ?? FONTS.segoe); set('--font-num', s.numFont === 'same' ? 'inherit' : FONTS[s.numFont] ?? 'inherit');
    set('--ui-size', `${s.uiSize}px`); set('--head-weight', s.headWeight); set('--label-spacing', `${s.labelSpacing}em`);
    // frames, tabs, toolbar
    set('--frame-c', s.frameColour === 'accent' ? c.accent : s.frameColour === 'accent2' ? c.accent2 : mix(c.line, c.text, light ? 0.25 : 0.2)); set('--frame-w', `${s.frameWeight}px`);
    set('--tab-h', `${s.tabHeight}px`); set('--strip-h', `${s.tabHeight + 6}px`); set('--tab-max', `${s.tabMax}px`); set('--tab-min', `${s.tabMin}px`); set('--marker', `${s.markerWeight}px`); set('--side-w', `${s.verticalWidth}px`);
    set('--bar-h', `${s.barHeight}px`); set('--icon', `${s.iconSize}px`); set('--icon-stroke', s.iconStyle === 'bold' ? 2.1 : 1.6);
    // motion and feel
    const lvl = reduce.matches ? 'off' : s.animLevel, dur = { full: 1, calm: 0.7, minimal: 0.6, off: 0 }[lvl];
    set('--dur', dur); set('--dist', { full: 1, calm: 0.5, minimal: 0, off: 0 }[lvl]); set('--lift', `${-s.hoverLift}px`); set('--press', s.pressDepth);
    set('--ease', { crisp: 'cubic-bezier(.2,.8,.2,1)', smooth: 'cubic-bezier(.4,0,.2,1)', springy: 'cubic-bezier(.34,1.56,.64,1)' }[s.easing]); set('--ease-out', 'cubic-bezier(.4,0,1,1)');
    set('--tex-strength', s.texStrength); set('--vignette', s.vignette); set('--grain', s.filmGrain); set('--nt-dim', s.ntDim);
    if (s.siteAccent) set('--site', s.siteAccent); else st.removeProperty('--site');
    const d = root.dataset;
    Object.assign(d, {
      theme: s.id, mode: s.mode, texture: s.texture, motion: s.motion, frame: s.frame, flourish: s.flourish,
      tabshape: s.tabShape, fronttab: s.frontTab, backtabs: s.backTabs, dividers: on(s.tabDividers), tabloading: s.tabLoading, loadline: on(s.tabLoadLine), tabclose: s.tabClose,
      tabicon: s.tabIcon, tabsound: s.tabSound, jamestabs: s.jamesTabs, vertical: on(s.vertical), fromsite: on(s.tabFromSite),
      barstyle: s.barStyle, addrshape: s.addrShape, addrrest: s.addrRest, addrfocus: s.addrFocus, addrwidth: s.addrWidth, security: s.security, progress: s.progress, iconstyle: s.iconStyle,
      scrollwidth: s.scrollWidth, scrollthumb: s.scrollThumb, anim: lvl, transition: s.pageTransition, tabopen: s.tabOpen, menuopen: s.menuOpen, easing: s.easing,
      rivets: on(s.rivets), stencils: on(s.stencils), scanlines: on(s.scanlines), edgelight: on(s.edgeLight), edgemotion: s.edgeMotion, cursorlight: on(s.cursorLight), ambient: on(s.ambient),
      smallcaps: on(s.smallCaps), smoothing: s.smoothing, tilt: on(s.tilt), ripple: on(s.ripple), areas: on(s.areaColours), density: s.density, domain: on(s.domainHighlight), full: on(s.fullAddress),
      chip: s.chipStyle, thinking: s.thinking, speaking: s.speaking, ntlayout: s.ntLayout, ntbackdrop: s.ntBackdrop, nttile: s.ntTile,
    });
    for (const w of ['cards', 'panels', 'menus', 'popups', 'tiles']) d[`frame${w}`] = on(s.frameOn.includes(w));
    for (const w of ['strip', 'toolbar', 'newtab', 'james', 'panels']) d[`tex${w}`] = on(s.texWhere.includes(w));
    for (const b of ['back', 'forward', 'reload', 'home', 'star', 'key', 'zoom', 'chip', 'downloads']) d[`btn${b}`] = on(s.buttons.includes(b));
    root.style.colorScheme = s.mode;
  }
  const on = (v) => (v ? 'on' : 'off');

  // Colours tween from what's painted to what's wanted; everything else changes at once.
  function apply(ms = 420) {
    const s = wanted(); if (!s) return;
    const from = painted ?? s, to = Object.fromEntries(COLOURS.map((k) => [k, s[k]]));
    cancelAnimationFrame(tween?.raf ?? 0); clearInterval(tween?.timer ?? 0);
    if (!painted || ms <= 0 || reduce.matches || root.dataset.anim === 'off') { painted = to; paint(s, to); tell(s); return; }
    const start = performance.now(), fromC = Object.fromEntries(COLOURS.map((k) => [k, from[k] ?? to[k]]));
    const step = () => {
      const k = Math.min(1, (performance.now() - start) / ms), e = 1 - (1 - k) ** 3;
      painted = Object.fromEntries(COLOURS.map((c) => [c, mix(fromC[c], to[c], e)]));
      paint(s, painted);
      if (k >= 1) { clearInterval(tween?.timer ?? 0); return; }
      if (ms < 5000) tween = { raf: requestAnimationFrame(step) };
    };
    root.classList.add('theme-switching'); setTimeout(() => root.classList.remove('theme-switching'), Math.min(ms, 900));
    if (ms >= 5000) { tween = { timer: setInterval(step, 250) }; step(); } else step();
    tell(s);
  }
  function tell(s) { shown = s; for (const fn of listeners) { try { fn(s); } catch (err) { console.error(err); } } }

  window.browser?.on((what, value) => {
    if (what !== 'looks') return;
    const first = !L; L = value;
    apply(first ? 0 : value.fade ?? 420);
  });

  window.theme = {
    get state() { return L; },
    current: () => shown,
    settings: (id) => L?.themes.find((t) => t.id === id),
    on(fn) { listeners.add(fn); if (shown) fn(shown); return () => listeners.delete(fn); },
    // The front tab's site (ui.js calls this on every draw): its own accent, or one from its icon.
    site(host, tint) { if (host === site.host && tint === site.tint) return; site = { host: host ?? '', tint: tint ?? '' }; apply(260); },
    preview(id, ms = 10_000) { if (previewing === id) return; previewing = id; clearTimeout(previewTimer); previewTimer = setTimeout(() => window.theme.unpreview(), ms); apply(300); },
    unpreview() { if (previewing === null) return; previewing = null; clearTimeout(previewTimer); apply(300); },
    do: (...a) => window.browser.do('look', ...a),
  };
  reduce.addEventListener?.('change', () => apply(0));
})();
