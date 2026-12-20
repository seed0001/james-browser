import { EventEmitter } from 'node:events';
import { AudioPlayerStatus } from '@discordjs/voice';
import { config } from '../config.js';
import { log } from '../log.js';
import { Call, LIVE_PAUSE } from './call.js';

// Talking to him out loud at the PC, in his app: the owner's microphone in, his voice out of the PC's speakers. It is a
// call like a Discord one (call.js: the same hearing, voice, talking over him, live conversation), with the app
// (browser/ui/pages.js) as the room. Sound comes in as 48 kHz mono 16-bit, a tenth of a second at a time; sentences go
// out one at a time, each played in the app, which says when it began and ended.

export const DESK = 'desk'; // who speaks here: the owner, always
const people = (list) => { const m = new Map(list.map((p) => [p.id, p])); m.filter = (f) => people([...m.values()].filter(f)); return m; };
const FRAME = 960;          // samples in 20 ms
const START = 0.018, LOUDER = 0.05, END = 0.012; // how loud is a voice (louder while his own may still come back), and quiet
const BEFORE = 15, MOST = 30_000; // 300 ms kept from before a voice began; the longest one stretch can be

class Speaker extends EventEmitter {
  constructor(desk) { super(); this.desk = desk; this.state = { status: AudioPlayerStatus.Idle }; this.n = 0; }
  play(resource) { const id = ++this.n; this.state = { status: AudioPlayerStatus.Buffering, resource, id }; this.desk.clip(id, resource); }
  stop() {
    if (this.state.status === AudioPlayerStatus.Idle) return false;
    const { id } = this.state; this.state = { status: AudioPlayerStatus.Idle }; this.desk.send({ stop: id }); this.emit(AudioPlayerStatus.Idle);
    return true;
  }
  // From the app: the sentence began, or is over (or couldn't be played).
  told(id, what) {
    const s = this.state; if (s.id !== Number(id) || s.status === AudioPlayerStatus.Idle) return;
    if (what === 'playing' && s.status !== AudioPlayerStatus.Playing) { s.resource.began = Date.now(); s.status = AudioPlayerStatus.Playing; this.emit(AudioPlayerStatus.Playing); return; }
    if (what === 'ended' || what === 'failed') { clearTimeout(s.resource.safety); this.state = { status: AudioPlayerStatus.Idle }; this.emit(AudioPlayerStatus.Idle); }
  }
}

export class Desk extends Call {
  constructor(onLine, options) {
    const owner = { id: DESK, displayName: config.ownerName, user: { bot: false } }, members = people([owner]);
    super({ id: DESK, name: 'his app on this PC', members, guild: { members: { cache: members, fetch: async () => owner } } }, onLine, options);
  }
  makePlayer() { return new Speaker(this); }
  connect() { log('voice', { message: 'talking out loud in his app' }); }
  resourceOf(stream) { return { stream, raw: Boolean(stream.raw), began: 0, get playbackDuration() { return this.began ? Date.now() - this.began : 0; } }; }

  // ---- To the app ----
  get out() { return (this.listeners ??= new Set()); }
  send(m) { const line = `${JSON.stringify(m)}\n`; for (const res of this.out) res.write(line); }
  listen(res) { this.out.add(res); res.on('close', () => this.out.delete(res)); res.write(`${JSON.stringify({ on: true })}\n`); }
  async clip(id, r) {
    const parts = []; try { for await (const c of r.stream) parts.push(c); } catch (err) { log('error', { where: 'speech', message: err.message }); }
    const audio = Buffer.concat(parts);
    if (this.player.state.id !== id) return; // stopped while it was coming in
    if (!audio.length || !this.out.size) return this.player.told(id, 'failed');
    // If the app never says it ended, it is taken as over well after it must have.
    r.safety = setTimeout(() => this.player.told(id, 'ended'), (r.raw ? audio.length / 192 : audio.length / 2) + 15_000);
    this.send({ clip: id, raw: r.raw, audio: audio.toString('base64') });
  }
  told(id, what) { this.player.told(id, what); }

  // ---- From the microphone: where a voice begins and ends, the way Discord says it for a call ----
  hearing(mono) {
    const v = (this.vad ??= { on: false, loud: 0, quiet: 0, ms: 0, before: [], sound: null });
    for (let at = 0; at + FRAME * 2 <= mono.length; at += FRAME * 2) {
      const frame = mono.subarray(at, at + FRAME * 2), stereo = Buffer.alloc(FRAME * 4);
      let sum = 0;
      for (let i = 0; i < FRAME; i++) { const s = frame.readInt16LE(i * 2); sum += s * s; stereo.writeInt16LE(s, i * 4); stereo.writeInt16LE(s, i * 4 + 2); }
      const level = Math.sqrt(sum / FRAME) / 32768;
      if (!v.on) {
        v.before.push(stereo); if (v.before.length > BEFORE) v.before.shift();
        v.loud = level > (this.aloud ? LOUDER : START) ? v.loud + 1 : 0;
        if (v.loud < 3 || this.listening.has(DESK)) continue;
        const live = Boolean(this.live?.());
        Object.assign(v, { on: true, quiet: 0, ms: 0, pause: live ? LIVE_PAUSE : config.voice.silenceMs, sound: new EventEmitter() });
        this.listening.add(DESK);
        this.take(DESK, this.channel.members.get(DESK), v.sound, live);
        for (const b of v.before.splice(0)) v.sound.emit('data', b);
        continue;
      }
      v.sound.emit('data', stereo);
      v.ms += 20; v.quiet = level < END ? v.quiet + 20 : 0;
      if (v.quiet >= v.pause || v.ms >= MOST) { v.on = false; v.loud = 0; v.sound.emit('end'); v.sound = null; }
    }
  }

  // His own voice coming back from the speakers is not something said to him. What is left over once his words of the last
  // few seconds are taken out is.
  notOwn(text) {
    const said = String(text ?? '').trim();
    if (!said || Date.now() - this.lastAloud > 3000 && !this.aloud) return said;
    const word = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
    const all = [...this.spoken, ...(this.before ?? [])].join(' '), his = new Set(all.split(/\s+/).map(word).filter(Boolean)), run = all.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    // Written out a little differently from how he said it ("light house", "10" for "ten") is still his.
    const isHis = (w) => !w || his.has(w) || (w.length >= 3 && run.includes(w));
    const words = said.split(/\s+/), left = words.filter((w) => !isHis(word(w)));
    if (left.length >= words.length * 0.5) return said;
    return left.length >= 2 ? left.join(' ') : '';
  }
  newAnswer() { this.before = this.spoken.slice(-3); super.newAnswer(); }

  leave() { this.send({ off: true }); for (const res of this.out) res.end(); this.out.clear(); this.vad?.sound?.emit('end'); super.leave(); }
}
