// The hidden recording page (recorder.js). It asks to share and is given the tab being recorded (picture and sound),
// adds the microphone and the camera if wanted, and records it all into one MP4, sent out in pieces every second.
// Nothing it records is played here: the tab's sound plays from the tab itself.
let rec = null, parts = [], ctx = null, chain = Promise.resolve(), stopped = false;
const TYPES = ['video/mp4;codecs=vp9,mp4a.40.2', 'video/mp4;codecs=vp9,opus', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'];
const SIZES = { 720: [1280, 720], 1080: [1920, 1080], 1440: [2560, 1440] };

async function devices() {
  const all = await navigator.mediaDevices.enumerateDevices();
  const named = (kind, word) => all.filter((d) => d.kind === kind && d.deviceId !== 'communications').map((d, i) => ({ id: d.deviceId === 'default' ? '' : d.deviceId, name: d.deviceId === 'default' ? `Windows' own (${d.label.replace(/^Default - /, '')})` : d.label || `${word} ${i + 1}` }));
  return { mics: named('audioinput', 'Microphone'), cams: named('videoinput', 'Camera') };
}

// The camera in a round picture in a corner: every frame of the tab is drawn again with the camera's latest on top.
function withCamera(tabTrack, camTrack, corner) {
  const gen = new MediaStreamTrackGenerator({ kind: 'video' }), out = gen.writable.getWriter();
  // Drawn on the graphics card (a 2D canvas managed about 35 pictures a second at 1080p; this keeps all 60).
  const canvas = new OffscreenCanvas(16, 16), gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: false });
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, '#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }'));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float; uniform sampler2D tab, cam; uniform vec2 size, mid, crop; uniform float rad, has; out vec4 o;
    void main() {
      vec2 px = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y); // from the top left, like the picture
      vec3 c = texture(tab, px / size).rgb;
      float d = distance(px, mid);
      if (has > .5 && d < rad) { vec2 uv = .5 + (px - mid) / (2. * rad) * crop; vec3 f = texture(cam, uv).rgb; float ring = smoothstep(rad - max(3., rad * .05) - 1., rad - max(3., rad * .05), d); c = mix(f, vec3(1.), ring * .9); c = mix(c, texture(tab, px / size).rgb, smoothstep(rad - 1., rad, d)); }
      o = vec4(c, 1.);
    }`));
  gl.linkProgram(prog); gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const U = (n) => gl.getUniformLocation(prog, n);
  const tex = (unit) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  tex(0); tex(1); gl.uniform1i(U('tab'), 0); gl.uniform1i(U('cam'), 1);
  let camSize = null, last = -1e9;
  const seen = window.seen = { cam: 0, drawn: 0, trouble: '' }; // for looking in when something's off
  // The camera plays in a video element (reading its frames one by one gave none here), and each picture takes its latest.
  const camVideo = document.createElement('video'); camVideo.muted = true; camVideo.playsInline = true; camVideo.srcObject = new MediaStream([camTrack]);
  camVideo.play().catch((err) => { seen.trouble = `camera: ${err.message}`; });
  const t0 = performance.now(); camTrack.addEventListener('ended', () => { seen.ended = Math.round(performance.now() - t0); });
  seen.state = () => `${camTrack.readyState} muted:${camTrack.muted} ready:${camVideo.readyState} ${camVideo.videoWidth}x${camVideo.videoHeight}`;
  (async () => {
    const rd = new MediaStreamTrackProcessor({ track: tabTrack }).readable.getReader();
    for (;;) {
      const { value: f, done } = await rd.read(); if (done) break;
      if (f.timestamp - last < 8000) { f.close(); continue; } last = f.timestamp; // two pictures inside the same few thousandths of a second would get one time in the file, which players trip on
      const w = f.displayWidth, h = f.displayHeight;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
      gl.activeTexture(gl.TEXTURE0); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f);
      if (camTrack.readyState !== 'live') camSize = null; // the camera went (unplugged): the recording carries on without it
      else if (camVideo.readyState >= 2 && camVideo.videoWidth > 2) { gl.activeTexture(gl.TEXTURE1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, camVideo); camSize = [camVideo.videoWidth, camVideo.videoHeight]; seen.cam++; }
      const d = Math.round(Math.min(w, h) * 0.26), m = Math.round(d * 0.12), x = corner.endsWith('r') ? w - d - m : m, y = corner.startsWith('b') ? h - d - m : m;
      gl.uniform2f(U('size'), w, h); gl.uniform2f(U('mid'), x + d / 2, y + d / 2); gl.uniform1f(U('rad'), d / 2); gl.uniform1f(U('has'), camSize ? 1 : 0);
      if (camSize) { const s = Math.min(...camSize); gl.uniform2f(U('crop'), s / camSize[0], s / camSize[1]); } // the middle square of the camera's picture
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); seen.drawn++;
      if (seen.drawn === 30) { const e = gl.getError(); if (e) seen.trouble = `drawing: ${e}`; if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) seen.trouble = `shader: ${gl.getProgramInfoLog(prog)}`; }
      const frame = new VideoFrame(canvas, { timestamp: f.timestamp }); f.close();
      await out.write(frame).catch(() => {}); frame.close?.();
    }
    out.close().catch(() => {});
  })();
  return gen;
}

async function start(o) {
  stopped = false; parts = [];
  const [w, h] = SIZES[o.quality] ?? [Math.max(320, o.w || 1920), Math.max(240, o.h || 1080)];
  // The camera first, then the tab (asked for after the tab, the camera opened and then gave no picture).
  // The camera picked last time may be unplugged: then whichever one Windows offers.
  let cam = null;
  if (o.cam) try { cam = await navigator.mediaDevices.getUserMedia({ video: { ...(o.camId && { deviceId: { exact: o.camId } }), width: { ideal: 1280 }, height: { ideal: 720 } } }).catch(() => navigator.mediaDevices.getUserMedia({ video: true })); } catch (err) { return { error: `the camera: ${err.message}` }; }
  let tab; try { tab = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60, width: { max: w }, height: { max: h } }, audio: Boolean(o.sound) }); } catch (err) { cam?.getTracks().forEach((t) => t.stop()); throw err; }
  const tabVideo = tab.getVideoTracks()[0], tracks = [tab, ...(cam ? [cam] : [])];
  const video = cam ? withCamera(tabVideo, cam.getVideoTracks()[0], o.corner || 'br') : tabVideo;
  // The sound: the tab's and the microphone's, mixed into one.
  let mix = null, sound = false;
  if (tab.getAudioTracks().length || o.mic) { ctx = new AudioContext({ sampleRate: 48000 }); mix = ctx.createMediaStreamDestination(); }
  if (tab.getAudioTracks().length) { ctx.createMediaStreamSource(new MediaStream(tab.getAudioTracks())).connect(mix); sound = true; }
  if (o.mic) {
    try {
      const m = await navigator.mediaDevices.getUserMedia({ audio: { ...(o.micId && { deviceId: { exact: o.micId } }), echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).catch(() => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })); // the microphone as it is: the engine's clean-up made noises of its own in the quiet tracks.push(m);
      const gain = ctx.createGain(); gain.gain.value = Math.max(0, Math.min(2, (o.micLevel ?? 100) / 100)); ctx.createMediaStreamSource(m).connect(gain).connect(mix); sound = true;
    } catch (err) { tracks.forEach((s) => s.getTracks().forEach((t) => t.stop())); return { error: `the microphone: ${err.message}` }; }
  }
  const out = new MediaStream([video, ...(sound ? mix.stream.getAudioTracks() : [])]);
  const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  const px = w * h, bits = px >= 3e6 ? 24e6 : px >= 1.5e6 ? 14e6 : 8e6;
  rec = new MediaRecorder(out, { mimeType: type, videoBitsPerSecond: bits, audioBitsPerSecond: 160_000 });
  rec.ondataavailable = (e) => { if (e.data.size) chain = chain.then(async () => window.recOut.piece(await e.data.arrayBuffer())); };
  rec.onstop = () => { tracks.forEach((s) => s.getTracks().forEach((t) => t.stop())); video.stop?.(); ctx?.close().catch(() => {}); ctx = null; chain = chain.then(() => window.recOut.ended(stopped ? '' : 'The tab stopped being recordable.')); rec = null; };
  rec.onerror = (e) => { stopped = false; try { rec?.stop(); } catch {} console.error(e.error); };
  // The tab closing, or anything else that ends its picture, ends the recording; what's there is kept.
  tabVideo.onended = () => { if (rec && rec.state !== 'inactive') rec.stop(); };
  rec.start(1000);
  return { type, w: tabVideo.getSettings().width, h: tabVideo.getSettings().height };
}
function pause() { if (rec?.state === 'recording') rec.pause(); }
function resume() { if (rec?.state === 'paused') rec.resume(); }
function stop() { stopped = true; if (rec && rec.state !== 'inactive') rec.stop(); else window.recOut.ended(''); }
