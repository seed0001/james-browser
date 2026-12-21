// The theme's surface behind the browser's own parts: the drawn texture (textures.js), soft glow fields and the moving
// background (motion.js), with the vignette, fine grain and scan lines over them (theme.css). Each layer shows only on
// the parts the theme lets it (the Look page's "Where"), clipped to them, so a part left out is plain.
// Web pages are never painted over: while a site is in front only the tab strip and toolbar carry the theme, and the
// motion is drawn only that high. It reacts to James (livelier while he thinks or speaks, a ring each time he says
// something, a pulse for each thing he does), to pages finishing loading, to sound playing and to the mouse. It stops
// when the window isn't in front, runs calmer on battery, and draws one still frame when Windows asks for less motion.
//   window.backdrop = { event(strength), loaded(), james(status), sound(on), ring(x, y) }
(() => {
  const root = document.documentElement, reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const wrap = document.createElement('div'); wrap.className = 'backdrop'; wrap.setAttribute('aria-hidden', 'true');
  const tex = document.createElement('canvas'); tex.className = 'bd-tex';
  const fields = document.createElement('canvas'); fields.className = 'bd-fields';
  const net = document.createElement('canvas'); net.className = 'bd-net';
  const veil = document.createElement('div'); veil.className = 'bd-veil';
  wrap.append(tex, fields, net, veil);
  document.body.prepend(wrap);
  const fx = fields.getContext('2d'), M = window.makeMotion(net);
  const hex = (h) => { const n = parseInt(String(h ?? '#000').replace('#', '').padEnd(6, '0').slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a)).toFixed(3)})`;

  let T = null, W = innerWidth, H = innerHeight, mh = H, raf = 0, last = performance.now(), focused = document.hasFocus(), battery = false;
  const st = { busyUntil: 0, speakUntil: 0, sound: false, james: null };

  // Which parts show which layer: rectangles of the parts let in, as one clip path.
  const rectOf = (sel) => { const e = document.querySelector(sel); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return r.width && r.height ? r : null; };
  function parts() {
    const strip = rectOf('#strip'), header = rectOf('#header'), under = rectOf('#under'), side = rectOf('#vtabs');
    const kind = document.getElementById('under')?.dataset.kind ?? '';
    const tool = header && strip ? new DOMRect(header.left, strip.bottom, header.width, header.bottom - strip.bottom) : header;
    return { strip: [strip, side], toolbar: [tool], newtab: kind === 'newtab' ? [under] : [], james: kind === 'james' ? [under] : [], panels: kind === 'panel' ? [under] : [], errors: kind === 'error' ? [under] : [], under: under && kind ? under : null };
  }
  const clip = (rects) => (rects.length ? `path('${rects.map((r) => `M${r.left} ${r.top}H${r.right}V${r.bottom}H${r.left}Z`).join(' ')}')` : 'inset(100%)');
  function layout() {
    if (!T) return;
    const p = parts();
    const texWhere = [...T.texWhere, ...(T.texWhere.includes('newtab') ? ['errors'] : [])], moWhere = T.motionWhere;
    const texRects = texWhere.flatMap((w) => p[w] ?? []).filter(Boolean), moRects = moWhere.flatMap((w) => p[w] ?? []).filter(Boolean);
    tex.style.clipPath = clip(texRects); veil.style.clipPath = clip(texRects);
    net.style.clipPath = clip(moRects); fields.style.clipPath = clip([...moRects, ...texRects]);
    // only as high as anything with motion goes, so a site in front costs only the header's strip of drawing
    const deepest = Math.max(0, ...moRects.map((r) => r.bottom));
    const want = Math.max(40, Math.min(H, Math.ceil(deepest)));
    if (want !== mh) { mh = want; net.style.height = `${mh}px`; M.size(W, mh); }
  }

  // The texture: painted once per theme, size and texture setting; scale and angle as the Look page sets them.
  let texKey = '';
  function paintTex() {
    if (!T || !window.textures) return;
    const drawn = window.textures.names.includes(T.texture);
    const ang = T.texAngle || 0, grow = ang ? Math.ceil(Math.hypot(W, H)) : 0, w = grow || W, h = grow || H;
    const key = [T.texture, w, h, T.mode, T.accent, T.accent2, T.bg, T.texScale, T.texTint, ang].join('|');
    if (key === texKey) return; texKey = key;
    tex.hidden = !drawn;
    if (!drawn) return;
    tex.style.width = `${w}px`; tex.style.height = `${h}px`;
    tex.style.left = `${(W - w) / 2}px`; tex.style.top = `${(H - h) / 2}px`; tex.style.transform = ang ? `rotate(${ang}deg)` : '';
    const tint = T.texTint === 'accent' ? hex(T.accent) : T.texTint === 'accent2' ? hex(T.accent2) : null;
    window.textures.paint(tex, T.texture, { w, h, dpr: Math.min(2, devicePixelRatio || 1), light: T.mode === 'light', accent: hex(T.accent), accent2: hex(T.accent2), scale: T.texScale, tint });
  }

  function size() {
    W = innerWidth; H = innerHeight;
    fields.width = Math.max(64, Math.round(W / 6)); fields.height = Math.max(48, Math.round(H / 6));
    M.size(W, mh); paintTex(); layout();
  }

  function frame(t) {
    raf = 0;
    if (!T) return;
    const dt = Math.min(50, t - last) / 16.7; last = t;
    const lively = T.reactJames && (t < st.speakUntil ? 0.85 : t < st.busyUntil ? 0.6 : 0);
    M.excite(Math.max(lively || 0, T.reactSound && st.sound ? 0.35 : 0));
    M.frame(t);
    // glow fields: a few soft lights in the theme's colours, as strong as its glow
    const fw = fields.width, fh = fields.height, acc = hex(T.accent), a2 = hex(T.accent2), bg = hex(T.bg), Tm = t / 1000;
    fx.clearRect(0, 0, fw, fh);
    const cols = [acc, a2, acc.map((v, i) => (v + bg[i]) / 2)];
    for (let i = 0; i < 3; i++) {
      const ph = Tm * 0.04 * T.speed * (1 + i * 0.2) + i * 2.1;
      const x = fw * (0.5 + 0.42 * Math.sin(ph * 0.9 + i) * Math.cos(ph * 0.37 + i * 0.6)), y = fh * (0.5 + 0.4 * Math.cos(ph * 0.7 + i * 1.3) * Math.sin(ph * 0.29 + i));
      const rad = Math.max(fw, fh) * (0.34 + 0.05 * Math.sin(ph * 1.3)), a = (i === 0 ? 0.5 : 0.32);
      const g = fx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, rgba(cols[i], a)); g.addColorStop(0.55, rgba(cols[i], a * 0.3)); g.addColorStop(1, rgba(cols[i], 0));
      fx.fillStyle = g; fx.fillRect(0, 0, fw, fh);
    }
    schedule(dt);
  }
  let skip = false;
  function schedule() {
    if (raf || !T || document.hidden || reduce.matches || root.dataset.anim === 'off') return;
    if (T.pauseUnfocused && !focused) return;
    if (T.motion === 'none' && T.glow <= 0) return;
    // on battery: every other frame
    raf = requestAnimationFrame((t) => { if (T.batterySaver && battery && (skip = !skip)) { raf = 0; schedule(); return; } frame(t); });
  }
  function still() { cancelAnimationFrame(raf); raf = 0; frame(performance.now()); }

  window.theme.on((s) => {
    const was = T; T = s;
    M.theme(s);
    if (!was) size(); else { paintTex(); layout(); }
    if (reduce.matches || root.dataset.anim === 'off') still(); else schedule();
  });
  // Where the parts are changes when panels open and close, tabs go to the side, or the window resizes.
  const sizes = new ResizeObserver(() => layout()); sizes.observe(document.body);
  sizes.observe(document.getElementById('under')); // it has no height while a site is in front, and grows when a page of the browser's own fills it
  new MutationObserver(() => layout()).observe(document.getElementById('under'), { attributes: true, attributeFilter: ['data-kind', 'class', 'hidden'] }); // shown again after a site: measured once it's there
  addEventListener('resize', size);
  addEventListener('focus', () => { focused = true; last = performance.now(); schedule(); });
  addEventListener('blur', () => { focused = false; });
  document.addEventListener('visibilitychange', () => { last = performance.now(); schedule(); });
  reduce.addEventListener?.('change', () => (reduce.matches ? still() : schedule()));
  navigator.getBattery?.().then((b) => { const f = () => { battery = !b.charging; }; f(); b.addEventListener('chargingchange', f); }).catch(() => {});
  addEventListener('mousemove', (e) => { if (T?.reactMouse) M.mouse(e.clientX, e.clientY); });
  document.addEventListener('mouseleave', () => M.mouse(null));

  const chip = () => { const r = document.getElementById('jameschip')?.getBoundingClientRect(); return r ? [r.left + r.width / 2, r.top + r.height / 2] : [W / 2, 20]; };
  window.backdrop = {
    event: (k = 1) => M.event(k),
    loaded() { if (T?.reactLoad) M.event(0.8); },
    // what James is doing (pages.js, each look at his status)
    james(s) {
      const now = performance.now(), was = st.james; st.james = s;
      if (s?.thinking) st.busyUntil = now + 2000;
      if (s?.talking) { st.speakUntil = now + 1500; if (!was?.talking) { const [x, y] = chip(); M.ring(x, y, T?.james); } }
    },
    did() { st.busyUntil = performance.now() + 4000; M.event(1); },
    said() { const [x, y] = chip(); M.ring(x, y, T?.james); st.speakUntil = performance.now() + 3000; },
    sound(on) { st.sound = on; },
    ring: (x, y, c) => M.ring(x, y, c),
  };
})();
