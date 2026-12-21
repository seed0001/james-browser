// The moving part of a theme, drawn on one canvas. One engine for the window's backdrop (backdrop.js) and for every
// small live picture on the Look page (look.js), so a theme's motion looks the same in both.
// The eleven first motions came from Fast Jarvis's window (gui/backdrop.js); snow, falling needles, rain with far
// lightning, aurora (blue and green only) and current lines were added for James's browser (BROWSER-THEMES.md).
//   const m = makeMotion(canvas)
//   m.theme({ motion, speed, amount, accent, accent2, bg, mode })   colours as '#rrggbb'
//   m.size(w, h, dpr)  m.frame(t)  m.event(strength)  m.excite(0..1)  m.mouse(x, y | null)  m.ring(x, y)
(() => {
  const hex = (h) => { const n = parseInt(String(h ?? '#5b8db8').trim().replace('#', '').padEnd(6, '0').slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a)).toFixed(3)})`;

  function makeMotion(canvas) {
    const nx = canvas.getContext('2d');
    let W = 0, H = 0, dpr = 1, motion = 'none', speed = 1, amount = 1, accent = [91, 141, 184], accent2 = accent, bgc = [20, 22, 26], light = false;
    let pts = [], pulses = [], sparks = [], scans = [], nodes = [], sweep = 0, blips = [], swells = [], ripples = [], rippleAt = 0, shoot = [], bolts = [], flashAt = 0, flash = 0, bands = [];
    let ex = 0, exTarget = 0, mx = null, my = null, last = performance.now(), t0 = last;
    const rings = [];
    const hot = (k = 0.45) => mix(accent, light ? [20, 24, 30] : [255, 255, 255], k);
    const many = (base, lo, hi) => Math.round(Math.min(hi, Math.max(lo, base)) * amount);
    const flowMote = (x = Math.random() * W, y = Math.random() * H) => ({ x, y, tail: [], k: Math.random(), life: 0.4 + Math.random() * 0.6 });

    function seed() {
      if (!W) return;
      pts = []; pulses = []; sparks = []; nodes = []; scans = []; blips = []; swells = []; ripples = []; shoot = []; bolts = []; bands = [];
      if (motion === 'network') {
        for (let i = 0, n = many((W * H) / 26000, 14, 110); i < n; i++) pts.push({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 0.25, vy: (Math.random() - 0.5) * 0.25, r: 0.8 + Math.random() * 1.5, k: Math.random() });
      } else if (motion === 'drift' || motion === 'snow' || motion === 'needles') {
        const n = many((W * H) / (motion === 'snow' ? 9000 : 30000), 12, motion === 'snow' ? 260 : 90);
        for (let i = 0; i < n; i++) pts.push({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 0.12, vy: motion === 'drift' ? -0.05 - Math.random() * 0.12 : 0.15 + Math.random() * 0.45, r: 0.6 + Math.random() * (motion === 'snow' ? 2.4 : 1.8), k: Math.random(), a: Math.random() * 6.283, spin: (Math.random() - 0.5) * 0.03 });
      } else if (motion === 'scan') {
        const step = W < 400 ? 40 : 120;
        for (let x = step; x < W; x += step) for (let y = step; y < H; y += step) nodes.push({ x, y, lit: 0 });
        scans = [{ y: -40, v: 1, strong: false }];
      } else if (motion === 'rain' || motion === 'storm') {
        const gap = motion === 'storm' ? 9 : 18;
        for (let x = gap / 2; x < W; x += gap / amount) pts.push({ x, y: Math.random() * H * 1.4 - H * 0.4, v: 1.2 + Math.random() * 3, len: 6 + ((Math.random() * 16) | 0), k: Math.random(), hot: 0 });
        flashAt = performance.now() + 4000 + Math.random() * 20000;
      } else if (motion === 'radar') {
        sweep = Math.random() * 6.283;
      } else if (motion === 'flow' || motion === 'current') {
        for (let i = 0, n = many((W * H) / (motion === 'current' ? 16000 : 9000), 30, 260); i < n; i++) pts.push(flowMote());
      } else if (motion === 'traffic') {
        const g = W < 400 ? 12 : 32, DIR = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
        for (let i = 0, n = many((W * H) / 60000, 6, 46); i < n; i++) {
          let x = Math.round((Math.random() * W) / g), y = Math.round((Math.random() * H) / g), d = ((Math.random() * 4) | 0) * 2, len = 0;
          const path = [[x * g, y * g, 0]];
          for (let k = 0, m = 8 + ((Math.random() * 26) | 0); k < m; k++) {
            if (Math.random() < 0.28) d = (d + (Math.random() < 0.5 ? 1 : 7)) % 8;
            x += DIR[d][0]; y += DIR[d][1]; len += Math.hypot(DIR[d][0], DIR[d][1]) * g; path.push([x * g, y * g, len]);
          }
          pts.push({ path, len, runs: [{ t: Math.random(), v: 0.4 + Math.random() * 0.6 }] });
        }
      } else if (motion === 'warp') {
        for (let i = 0, n = many((W * H) / 7000, 40, 320); i < n; i++) pts.push({ a: Math.random() * 6.283, d: Math.random(), k: Math.random() });
      } else if (motion === 'tide') {
        for (let i = 0, n = many((W * H) / 40000, 8, 70); i < n; i++) pts.push({ x: Math.random() * W, y: Math.random() * H, r: 0.8 + Math.random() * 2.6, v: 0.15 + Math.random() * 0.5, k: Math.random() });
      } else if (motion === 'hexpulse') {
        const r = 24, dx = r * 1.5, dy = r * Math.sqrt(3);
        for (let i = -1; i * dx < W + r; i++) for (let j = -1; j * dy < H + dy; j++) nodes.push({ x: i * dx, y: j * dy + (i & 1 ? dy / 2 : 0), lit: 0, k: Math.random() });
      } else if (motion === 'aurora') {
        for (let i = 0; i < 4; i++) bands.push({ y: 0.18 + i * 0.12, k: Math.random() * 10, c: i % 2 });
        for (let i = 0, n = many((W * H) / 14000, 20, 160); i < n; i++) pts.push({ x: Math.random() * W, y: Math.random() * H, r: 0.4 + Math.random() * 1.1, k: Math.random() });
      }
    }

    function event(strength = 1) {
      if (!W) return;
      if (motion === 'network' && pts.length > 1) {
        const a = pts[(Math.random() * pts.length) | 0]; let best = null, bd = Infinity;
        for (const p of pts) { if (p === a) continue; const d = (p.x - a.x) ** 2 + (p.y - a.y) ** 2; if (d < bd) { bd = d; best = p; } }
        if (best) pulses.push({ a, b: best, t: 0 }); if (pulses.length > 24) pulses.shift();
      } else if (motion === 'sparks') burst(W * (0.1 + Math.random() * 0.8), H + 4, Math.round(10 * strength));
      else if (motion === 'scan') { if (scans.length < 3) scans.push({ y: -40, v: 3.2, strong: true }); }
      else if (motion === 'drift' || motion === 'snow' || motion === 'needles') { for (let i = 0; i < 6; i++) { const p = pts[(Math.random() * pts.length) | 0]; if (p) p.flash = 1; } }
      else if (motion === 'rain' || motion === 'storm') { for (let i = 0; i < Math.round(7 * strength); i++) { const c = pts[(Math.random() * pts.length) | 0]; if (c) { c.y = -20; c.v = 5 + Math.random() * 3; c.hot = 1; } } if (motion === 'storm' && strength >= 1) flashAt = performance.now(); }
      else if (motion === 'radar') { const a = sweep + 0.15 + Math.random() * 0.5, d = (0.12 + Math.random() * 0.5) * Math.min(W, H); blips.push({ x: W * 0.5 + Math.cos(a) * d, y: H * 0.52 + Math.sin(a) * d, life: 0, big: strength > 1 }); if (blips.length > 40) blips.shift(); }
      else if (motion === 'flow' || motion === 'current') { const x = W * (0.15 + Math.random() * 0.7), y = H * (0.15 + Math.random() * 0.7); for (let i = 0; i < Math.round(14 * strength); i++) { const m = flowMote(x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 60); m.hot = 1; pts.push(m); } if (pts.length > 420) pts.splice(0, pts.length - 420); }
      else if (motion === 'traffic') { for (let i = 0; i < Math.round(3 * strength); i++) { const p = pts[(Math.random() * pts.length) | 0]; if (p && p.runs.length < 5) p.runs.push({ t: 0, v: 1.6 + Math.random(), hot: 1 }); } }
      else if (motion === 'warp') { shoot.push({ x: -40, y: H * (0.1 + Math.random() * 0.5), vx: 14 + Math.random() * 10, vy: 2 + Math.random() * 4, life: 1 }); if (shoot.length > 6) shoot.shift(); }
      else if (motion === 'tide') { swells.push({ x: -200, amp: 14 * strength }); if (swells.length > 4) swells.shift(); }
      else if (motion === 'hexpulse') { ripples.push({ x: W * (0.15 + Math.random() * 0.7), y: H * (0.15 + Math.random() * 0.7), r: 0, strong: true }); if (ripples.length > 6) ripples.shift(); }
      else if (motion === 'aurora') { for (const b of bands) b.boost = 1; }
    }
    function burst(x, y, n) {
      for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.4, v = 2 + Math.random() * 5; sparks.push({ x, y, px: x, py: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, decay: 0.008 + Math.random() * 0.02 }); }
      if (sparks.length > 260) sparks.splice(0, sparks.length - 260);
    }
    // The mouse: particles move aside for it within reach.
    const shove = (p, reach = 90, k = 1.6) => { if (mx === null) return; const dx = p.x - mx, dy = p.y - my, d2 = dx * dx + dy * dy; if (d2 > reach * reach || d2 < 1) return; const d = Math.sqrt(d2), f = (1 - d / reach) * k; p.x += (dx / d) * f; p.y += (dy / d) * f; };

    function frame(t) {
      const dt = Math.min(50, t - last) / 16.7; last = t;
      const T = (t - t0) / 1000;
      ex += (exTarget - ex) * 0.03 * dt;
      const pace = speed * dt, lineCol = light ? mix(accent, [0, 0, 0], 0.25) : accent;
      nx.setTransform(dpr, 0, 0, dpr, 0, 0);
      nx.clearRect(0, 0, W, H);
      if (!W || motion === 'none') return;

      if (motion === 'network') {
        const go = (0.6 + ex * 2.2) * pace;
        for (const p of pts) { p.x += p.vx * go; p.y += p.vy * go; shove(p); if (p.x < -20) p.x = W + 20; else if (p.x > W + 20) p.x = -20; if (p.y < -20) p.y = H + 20; else if (p.y > H + 20) p.y = -20; }
        const reach = Math.min(130, Math.max(40, W / 6)) + ex * 40, reach2 = reach * reach, lineA = 0.2 + ex * 0.18;
        nx.lineWidth = 1;
        for (let i = 0; i < pts.length; i++) { const a = pts[i]; for (let j = i + 1; j < pts.length; j++) { const b = pts[j], d2 = (a.x - b.x) ** 2 + (a.y - b.y) ** 2; if (d2 > reach2) continue; nx.strokeStyle = rgba(lineCol, lineA * (1 - Math.sqrt(d2) / reach)); nx.beginPath(); nx.moveTo(a.x, a.y); nx.lineTo(b.x, b.y); nx.stroke(); } }
        for (const p of pts) { const tw = 0.55 + 0.45 * Math.sin(T * (1.2 + p.k) + p.k * 9); nx.fillStyle = rgba(hot(0.2), (0.3 + 0.4 * tw) * (0.7 + ex * 0.5)); nx.beginPath(); nx.arc(p.x, p.y, p.r, 0, 6.283); nx.fill(); }
        for (let i = pulses.length - 1; i >= 0; i--) { const s = pulses[i]; s.t += 0.028 * pace; if (s.t >= 1) { pulses.splice(i, 1); continue; } const x = s.a.x + (s.b.x - s.a.x) * s.t, y = s.a.y + (s.b.y - s.a.y) * s.t; const g = nx.createRadialGradient(x, y, 0, x, y, 14); g.addColorStop(0, rgba(hot(), 0.95)); g.addColorStop(1, rgba(accent, 0)); nx.fillStyle = g; nx.beginPath(); nx.arc(x, y, 14, 0, 6.283); nx.fill(); }
      } else if (motion === 'scan') {
        if (!scans.length) scans.push({ y: -40, v: 1, strong: false });
        for (let i = scans.length - 1; i >= 0; i--) {
          const s = scans[i]; s.y += s.v * (1 + ex * 1.5) * pace * 2.2 * Math.max(0.35, H / 700);
          if (s.y > H + 60) { scans.splice(i, 1); if (!scans.some((x) => !x.strong)) scans.push({ y: -40, v: 1, strong: false }); continue; }
          const band = nx.createLinearGradient(0, s.y - 70, 0, s.y + 2); band.addColorStop(0, rgba(accent, 0)); band.addColorStop(1, rgba(accent, s.strong ? 0.22 : 0.12 + ex * 0.08));
          nx.fillStyle = band; nx.fillRect(0, s.y - 70, W, 72); nx.fillStyle = rgba(hot(0.3), s.strong ? 0.85 : 0.45 + ex * 0.3); nx.fillRect(0, s.y, W, 1.5);
          for (const n of nodes) if (Math.abs(n.y - s.y) < 4) n.lit = Math.max(n.lit, s.strong ? 1 : 0.75);
        }
        for (const n of nodes) { n.lit = Math.max(0, n.lit - 0.008 * pace); nx.fillStyle = rgba(n.lit > 0.05 ? hot(0.3 * n.lit) : lineCol, 0.12 + n.lit * 0.8); nx.fillRect(n.x - 1.5, n.y - 1.5, 3, 3); if (n.lit > 0.05) { nx.strokeStyle = rgba(accent, n.lit * 0.6); nx.lineWidth = 1; nx.beginPath(); nx.moveTo(n.x - 8, n.y); nx.lineTo(n.x + 8, n.y); nx.moveTo(n.x, n.y - 8); nx.lineTo(n.x, n.y + 8); nx.stroke(); } }
      } else if (motion === 'sparks') {
        if (Math.random() < (0.15 + ex * 0.8) * pace * amount) burst(W * Math.random(), H + 4, 1 + ((Math.random() * 3) | 0));
        nx.lineCap = 'round';
        for (let i = sparks.length - 1; i >= 0; i--) { const s = sparks[i]; s.px = s.x; s.py = s.y; s.vy += 0.035 * pace; s.vx *= 0.995; s.vy *= 0.995; s.x += s.vx * pace * 1.4; s.y += s.vy * pace * 1.4 - 1.2 * pace; s.life -= s.decay * pace; if (s.life <= 0 || s.y < -20) { sparks.splice(i, 1); continue; } nx.strokeStyle = rgba(s.life > 0.6 ? hot(0.7) : s.life > 0.3 ? hot(0.3) : accent, s.life); nx.lineWidth = 1 + s.life * 1.4; nx.beginPath(); nx.moveTo(s.px - s.vx * 2.5, s.py - s.vy * 2.5); nx.lineTo(s.x, s.y); nx.stroke(); }
      } else if (motion === 'drift' || motion === 'snow' || motion === 'needles') {
        nx.lineCap = 'round';
        for (const p of pts) {
          p.x += (p.vx + Math.sin(T * 0.3 + p.k * 6) * (motion === 'drift' ? 0.08 : 0.25)) * pace * (1 + ex); p.y += p.vy * pace * (1 + ex); p.a += p.spin * pace; shove(p);
          if (p.y < -10) { p.y = H + 10; p.x = Math.random() * W; } if (p.y > H + 12) { p.y = -10; p.x = Math.random() * W; }
          if (p.x < -10) p.x = W + 10; else if (p.x > W + 10) p.x = -10;
          p.flash = Math.max(0, (p.flash ?? 0) - 0.01 * pace);
          const tw = 0.5 + 0.5 * Math.sin(T * (0.8 + p.k) + p.k * 7), al = 0.12 + tw * 0.25 + ex * 0.15 + p.flash * 0.6;
          if (motion === 'needles') { const l = 5 + p.r * 4; nx.strokeStyle = rgba(p.flash ? hot(0.5) : p.k > 0.75 ? accent2 : lineCol, al + 0.1); nx.lineWidth = 1; for (const d of [-0.12, 0.12]) { nx.beginPath(); nx.moveTo(p.x, p.y); nx.lineTo(p.x + Math.cos(p.a + d) * l, p.y + Math.sin(p.a + d) * l); nx.stroke(); } }
          else { nx.fillStyle = rgba(p.flash ? hot(0.5) : motion === 'snow' ? (light ? mix(accent, [255, 255, 255], 0.2) : [240, 246, 252]) : hot(0.15), motion === 'snow' ? al + 0.25 : al); nx.beginPath(); nx.arc(p.x, p.y, p.r * (1 + p.flash), 0, 6.283); nx.fill(); }
        }
      } else if (motion === 'rain' || motion === 'storm') {
        const go = (1 + ex * 1.6) * pace;
        if (motion === 'storm') {
          if (t > flashAt) { flash = 1; flashAt = t + (40000 + Math.random() * 50000) / speed; const x = W * (0.15 + Math.random() * 0.7); const path = [[x, 0]]; let y = 0, xx = x; while (y < H * 0.55) { y += 10 + Math.random() * 24; xx += (Math.random() - 0.5) * 30; path.push([xx, y]); } bolts.push({ path, life: 1 }); }
          if (flash > 0) { nx.fillStyle = rgba(mix(accent2, [255, 255, 255], 0.6), flash * 0.16); nx.fillRect(0, 0, W, H); flash -= 0.025 * dt; }
          for (let i = bolts.length - 1; i >= 0; i--) { const b = bolts[i]; b.life -= 0.04 * dt; if (b.life <= 0) { bolts.splice(i, 1); continue; } nx.strokeStyle = rgba(mix(accent2, [255, 255, 255], 0.7), b.life * 0.5); nx.lineWidth = 1.2; nx.beginPath(); b.path.forEach(([x, y], k) => (k ? nx.lineTo(x, y) : nx.moveTo(x, y))); nx.stroke(); }
          nx.lineCap = 'round';
          for (const c of pts) { c.y += c.v * go * 2.4; c.hot = Math.max(0, c.hot - 0.012 * pace); if (c.y > H + 30) { c.y = -Math.random() * 120; c.v = 1.5 + Math.random() * 3; } const l = 8 + c.v * 4; nx.strokeStyle = rgba(c.hot ? hot(0.3) : lineCol, 0.1 + c.k * 0.14 + ex * 0.08 + c.hot * 0.4); nx.lineWidth = 0.8 + c.k * 0.6; nx.beginPath(); nx.moveTo(c.x - l * 0.12, c.y - l); nx.lineTo(c.x, c.y); nx.stroke(); }
        } else for (const c of pts) {
          c.y += c.v * go; c.hot = Math.max(0, c.hot - 0.012 * pace);
          if (c.y - c.len * 14 > H) { c.y = -Math.random() * 200; c.v = 1.2 + Math.random() * 3; c.len = 6 + ((Math.random() * 16) | 0); }
          for (let k = 0; k < c.len; k++) {
            const y = Math.floor((c.y - k * 14) / 14) * 14; if (y < -14 || y > H) continue;
            nx.fillStyle = k === 0 ? rgba(hot(0.6), 0.6 + c.hot * 0.4) : rgba(c.hot ? hot(0.25) : lineCol, (1 - k / c.len) * (0.14 + ex * 0.12 + c.hot * 0.4));
            const m = ((y / 14) * 7 + c.x) | 0;
            if (m % 3 === 0) nx.fillRect(c.x - 3, y, 7, 2); else if (m % 3 === 1) nx.fillRect(c.x - 1, y - 3, 2, 8); else { nx.fillRect(c.x - 3, y - 2, 2, 2); nx.fillRect(c.x + 1, y + 2, 3, 2); }
          }
        }
      } else if (motion === 'radar') {
        const cx = W * 0.5, cy = H * 0.52, far = Math.hypot(W, H) / 2;
        sweep = (sweep + (0.012 + ex * 0.02) * pace) % 6.283;
        if (nx.createConicGradient) { const cg = nx.createConicGradient(sweep - 1.1, cx, cy); cg.addColorStop(0, rgba(accent, 0)); cg.addColorStop(0.17, rgba(accent, 0.2 + ex * 0.12)); cg.addColorStop(0.1751, rgba(accent, 0)); cg.addColorStop(1, rgba(accent, 0)); nx.fillStyle = cg; nx.fillRect(0, 0, W, H); }
        nx.strokeStyle = rgba(hot(0.4), 0.75); nx.lineWidth = 1.5; nx.beginPath(); nx.moveTo(cx, cy); nx.lineTo(cx + Math.cos(sweep) * far, cy + Math.sin(sweep) * far); nx.stroke();
        if (Math.random() < 0.012 * pace * amount) event(0.5);
        for (let i = blips.length - 1; i >= 0; i--) { const b = blips[i], at = Math.atan2(b.y - cy, b.x - cx), behind = ((sweep - at) % 6.283 + 6.283) % 6.283; if (!b.life && behind < 0.2) b.life = 1; if (!b.life) continue; b.life -= 0.004 * pace; if (b.life <= 0) { blips.splice(i, 1); continue; } nx.fillStyle = rgba(hot(0.5), b.life); nx.beginPath(); nx.arc(b.x, b.y, b.big ? 4 : 2.6, 0, 6.283); nx.fill(); nx.strokeStyle = rgba(accent, b.life * 0.7); nx.lineWidth = 1; nx.beginPath(); nx.arc(b.x, b.y, 6 + (1 - b.life) * 26, 0, 6.283); nx.stroke(); }
      } else if (motion === 'flow' || motion === 'current') {
        const go = (1 + ex * 1.8) * pace, cur = motion === 'current';
        nx.lineCap = 'round';
        for (let i = pts.length - 1; i >= 0; i--) {
          const p = pts[i];
          const a = cur ? Math.sin(p.y * 0.006 + T * 0.1) * 0.5 : Math.sin(p.x * 0.0031 + T * 0.07) * 2.2 + Math.cos(p.y * 0.0037 - T * 0.05) * 2.2 + Math.sin((p.x + p.y) * 0.0012 + T * 0.03) * 1.6;
          p.tail.push(p.x, p.y); if (p.tail.length > (cur ? 60 : 36)) p.tail.splice(0, 2);
          p.x += Math.cos(a) * (0.9 + p.k * 1.3) * go * (cur ? 1.6 : 1); p.y += Math.sin(a) * (0.9 + p.k * 1.3) * go; shove(p, 70, 1);
          p.life -= 0.0022 * pace; p.hot = Math.max(0, (p.hot ?? 0) - 0.008 * pace);
          if (p.life <= 0 || p.x < -30 || p.x > W + 30 || p.y < -30 || p.y > H + 30) { if (pts.length > 260) pts.splice(i, 1); else pts[i] = cur ? flowMote(-20, Math.random() * H) : flowMote(); continue; }
          const n = p.tail.length / 2, al = Math.min(1, p.life * 3) * (0.16 + ex * 0.14 + p.hot * 0.5);
          for (let k = 1; k < n; k++) { nx.strokeStyle = rgba(p.hot ? hot(0.4) : (p.k > 0.7 ? accent2 : lineCol), al * (k / n)); nx.lineWidth = 0.6 + (k / n) * (1 + p.k); nx.beginPath(); nx.moveTo(p.tail[k * 2 - 2], p.tail[k * 2 - 1]); nx.lineTo(p.tail[k * 2], p.tail[k * 2 + 1]); nx.stroke(); }
          nx.fillStyle = rgba(hot(0.5), al * 1.6); nx.beginPath(); nx.arc(p.x, p.y, 1 + p.k, 0, 6.283); nx.fill();
        }
      } else if (motion === 'traffic') {
        const go = (0.5 + ex * 1.4) * pace;
        const at = (p, d) => { const pa = p.path; let k = 1; while (k < pa.length - 1 && pa[k][2] < d) k++; const a = pa[k - 1], b = pa[k], f = b[2] > a[2] ? (d - a[2]) / (b[2] - a[2]) : 0; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
        nx.lineJoin = 'round'; nx.lineCap = 'round';
        for (const p of pts) {
          nx.strokeStyle = rgba(lineCol, 0.07 + ex * 0.05); nx.lineWidth = 1; nx.beginPath(); p.path.forEach(([x, y], k) => (k ? nx.lineTo(x, y) : nx.moveTo(x, y))); nx.stroke();
          const a0 = p.path[0], a1 = p.path[p.path.length - 1];
          nx.strokeStyle = rgba(lineCol, 0.22); for (const e of [a0, a1]) { nx.beginPath(); nx.arc(e[0], e[1], 3, 0, 6.283); nx.stroke(); }
          for (let i = p.runs.length - 1; i >= 0; i--) {
            const r = p.runs[i]; r.t += (r.v * 3.4 * go) / Math.max(60, p.len);
            if (r.t >= 1.15) { if (p.runs.length > 1 || r.hot) p.runs.splice(i, 1); else r.t = -Math.random() * 1.5; continue; }
            if (r.t < 0) continue;
            const d = Math.min(1, r.t) * p.len;
            for (let k = 0; k < 9; k++) { const dd = d - k * 7; if (dd < 0) break; const [x, y] = at(p, dd); nx.fillStyle = rgba(k === 0 ? hot(0.7) : r.hot ? hot(0.3) : accent, (1 - k / 9) * (r.hot ? 0.95 : 0.6)); nx.beginPath(); nx.arc(x, y, k === 0 ? 2.4 : 1.6 - k * 0.1, 0, 6.283); nx.fill(); }
            if (r.t > 0.98 && r.t < 1.1) { nx.strokeStyle = rgba(accent, (1.15 - r.t) * 5); nx.beginPath(); nx.arc(a1[0], a1[1], 4 + (r.t - 0.98) * 90, 0, 6.283); nx.stroke(); }
          }
          if (!p.runs.length) p.runs.push({ t: -Math.random() * 2, v: 0.4 + Math.random() * 0.6 });
        }
      } else if (motion === 'warp') {
        const cx = W * 0.5, cy = H * 0.48, far = Math.hypot(W, H) * 0.6, go = (0.0012 + ex * 0.006) * pace;
        nx.lineCap = 'round';
        for (const p of pts) { p.d += go * (0.4 + p.d * 2.4) * (0.5 + p.k); if (p.d > 1) { p.d = 0.02 + Math.random() * 0.1; p.a = Math.random() * 6.283; } const r = p.d * p.d * far, x = cx + Math.cos(p.a) * r, y = cy + Math.sin(p.a) * r, streak = (2 + ex * 60) * p.d, tw = 0.6 + 0.4 * Math.sin(T * (1 + p.k * 2) + p.k * 20); nx.strokeStyle = rgba(p.k > 0.8 ? accent2 : hot(0.6), Math.min(1, p.d * 2.2) * (0.35 + 0.5 * tw)); nx.lineWidth = 0.6 + p.d * 1.8 * (0.5 + p.k); nx.beginPath(); nx.moveTo(x - Math.cos(p.a) * streak, y - Math.sin(p.a) * streak); nx.lineTo(x, y); nx.stroke(); }
        for (let i = shoot.length - 1; i >= 0; i--) { const s = shoot[i]; s.x += s.vx * dt; s.y += s.vy * dt; s.life -= 0.012 * dt; if (s.life <= 0 || s.x > W + 80) { shoot.splice(i, 1); continue; } const g = nx.createLinearGradient(s.x - s.vx * 9, s.y - s.vy * 9, s.x, s.y); g.addColorStop(0, rgba(accent, 0)); g.addColorStop(1, rgba(hot(0.8), s.life)); nx.strokeStyle = g; nx.lineWidth = 2; nx.beginPath(); nx.moveTo(s.x - s.vx * 9, s.y - s.vy * 9); nx.lineTo(s.x, s.y); nx.stroke(); }
      } else if (motion === 'tide') {
        const go = (1 + ex * 1.5) * pace;
        for (let i = swells.length - 1; i >= 0; i--) { swells[i].x += 9 * go; if (swells[i].x > W + 400) swells.splice(i, 1); }
        const lines = H < 120 ? 3 : 7;
        for (let l = 0; l < lines; l++) {
          const y0 = H * (0.14 + l * (0.875 / lines)), amp = Math.min(10 + l * 3, H / 8) + ex * 14;
          nx.strokeStyle = rgba(l % 3 === 0 ? hot(0.3) : lineCol, 0.2 + ex * 0.12 - l * 0.012); nx.lineWidth = l % 3 === 0 ? 1.6 : 1; nx.beginPath();
          for (let x = -10; x <= W + 10; x += 10) { let y = y0 + Math.sin(x * 0.0052 + T * (0.5 + l * 0.07) * speed + l * 1.7) * amp + Math.sin(x * 0.013 - T * 0.33 * speed + l) * amp * 0.4; for (const s of swells) { const d = (x - s.x) / 180; y -= s.amp * Math.exp(-d * d) * (1 + l * 0.15); } if (x < 0) nx.moveTo(x, y); else nx.lineTo(x, y); }
          nx.stroke();
        }
        for (const p of pts) { p.y -= p.v * go; p.x += Math.sin(T * 0.6 + p.k * 9) * 0.25 * go; shove(p); if (p.y < -10) { p.y = H + 10; p.x = Math.random() * W; } const tw = 0.5 + 0.5 * Math.sin(T * (0.7 + p.k) + p.k * 11); nx.strokeStyle = rgba(hot(0.3), 0.16 + tw * 0.3 + ex * 0.15); nx.lineWidth = 1; nx.beginPath(); nx.arc(p.x, p.y, p.r, 0, 6.283); nx.stroke(); nx.fillStyle = rgba(hot(0.7), 0.25 + tw * 0.3); nx.beginPath(); nx.arc(p.x - p.r * 0.3, p.y - p.r * 0.3, p.r * 0.25, 0, 6.283); nx.fill(); }
      } else if (motion === 'hexpulse') {
        if (t > rippleAt) { rippleAt = t + (5200 - ex * 3000) / speed; ripples.push({ x: W * Math.random(), y: H * Math.random(), r: 0, strong: false }); }
        for (let i = ripples.length - 1; i >= 0; i--) { const r = ripples[i]; r.r += (r.strong ? 5 : 2.6) * (1 + ex) * pace; if (r.r > Math.hypot(W, H)) ripples.splice(i, 1); }
        const R = 24;
        for (const n of nodes) {
          for (const r of ripples) { const d = Math.abs(Math.hypot(n.x - r.x, n.y - r.y) - r.r); if (d < 26) n.lit = Math.max(n.lit, (1 - d / 26) * (r.strong ? 1 : 0.6) * Math.max(0.15, 1 - r.r / (Math.max(W, H) * 0.9))); }
          if (mx !== null && Math.hypot(n.x - mx, n.y - my) < 40) n.lit = Math.max(n.lit, 0.5);
          const tw = n.k > 0.93 ? 0.25 + 0.25 * Math.sin(T * (0.6 + n.k * 2) + n.k * 40) : 0, a = Math.max(n.lit, tw * (0.5 + ex));
          n.lit = Math.max(0, n.lit - 0.016 * pace); if (a < 0.03) continue;
          nx.beginPath(); for (let k = 0; k < 6; k++) { const an = (k * 6.283) / 6, x = n.x + Math.cos(an) * (R - 3), y = n.y + Math.sin(an) * (R - 3); if (k) nx.lineTo(x, y); else nx.moveTo(x, y); } nx.closePath();
          nx.fillStyle = rgba(accent, a * 0.22); nx.fill(); nx.strokeStyle = rgba(hot(0.35), a * 0.9); nx.lineWidth = 1.2; nx.stroke();
        }
      } else if (motion === 'aurora') {
        // curtains of light in the accent and the second accent only (both kept to blue and green by the guard)
        for (const b of bands) {
          b.boost = Math.max(0, (b.boost ?? 0) - 0.006 * dt);
          const col = b.c ? accent2 : accent, y0 = H * b.y, amp = H * 0.06;
          for (let x = 0; x < W; x += 6) {
            const y = y0 + Math.sin(x * 0.004 + T * 0.18 * speed + b.k) * amp + Math.sin(x * 0.011 - T * 0.11 * speed + b.k * 2) * amp * 0.4;
            const hgt = H * (0.12 + 0.08 * Math.sin(x * 0.006 + T * 0.25 * speed + b.k)), al = (0.05 + 0.04 * Math.sin(x * 0.02 + T * speed + b.k)) * (1 + ex + b.boost * 2);
            const g = nx.createLinearGradient(0, y - hgt, 0, y + 4); g.addColorStop(0, rgba(col, 0)); g.addColorStop(0.8, rgba(col, al)); g.addColorStop(1, rgba(hot(0.4), al * 1.6));
            nx.fillStyle = g; nx.fillRect(x, y - hgt, 6, hgt + 4);
          }
        }
        for (const p of pts) { const tw = 0.5 + 0.5 * Math.sin(T * (0.5 + p.k) + p.k * 30); nx.fillStyle = rgba(hot(0.6), 0.12 + tw * 0.35); nx.beginPath(); nx.arc(p.x, p.y, p.r, 0, 6.283); nx.fill(); }
      }

      for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; r.r += (3.2 + ex * 2) * dt; r.life -= 0.011 * dt; if (r.life <= 0) { rings.splice(i, 1); continue; } nx.strokeStyle = rgba(r.c ?? accent, 0.5 * r.life); nx.lineWidth = 2 * r.life + 0.5; nx.beginPath(); nx.arc(r.x, r.y, r.r, 0, 6.283); nx.stroke(); }
    }

    return {
      theme(s) {
        const was = [motion, amount, W, H].join();
        motion = s.motion ?? 'none'; speed = Number(s.speed) || 1; amount = Number(s.amount) || 1;
        accent = hex(s.accent); accent2 = hex(s.accent2); bgc = hex(s.bg); light = s.mode === 'light';
        if ([motion, amount, W, H].join() !== was) seed();
      },
      size(w, h, d = Math.min(2, devicePixelRatio || 1)) { if (w === W && h === H && d === dpr) return; W = w; H = h; dpr = d; canvas.width = Math.max(1, Math.round(w * d)); canvas.height = Math.max(1, Math.round(h * d)); seed(); },
      frame, event, excite: (v) => { exTarget = v; }, mouse: (x, y) => { mx = x ?? null; my = y ?? null; },
      ring: (x, y, c) => { rings.push({ x, y, r: 6, life: 1, c: c ? hex(c) : null }); if (rings.length > 14) rings.shift(); },
      get motion() { return motion; },
    };
  }
  window.makeMotion = makeMotion;
})();
