import {
  joinVoiceChannel, createAudioPlayer, createAudioResource, entersState, AudioPlayerStatus, VoiceConnectionStatus,
  EndBehaviorType, NoSubscriberBehavior, StreamType,
} from '@discordjs/voice';
import { EventEmitter } from 'node:events';
import OpusScript from 'opusscript';
import { config } from '../config.js';
import { log } from '../log.js';
import { speechDurationMs, speechSpan, toMono16k, transcribe, transcribeShort } from './hearing.js';
import { cadenceOf } from './conversation.js';
import { hush } from './hush.js';
import { speak } from './speech.js';

const MS = 192;       // bytes in a thousandth of a second of sound (48 kHz stereo 16-bit)
const PAUSE = 300;    // after this much silence, what was said so far is checked, without waiting for the line to end
const AGAIN = 300;    // and while they go on talking, each time this much more has been said
export const LIVE_PAUSE = 450, LIVE_SHORTEST = 220; // live conversation: the engine decides when a person is done, so stretches are short and "yeah" counts
const SHORTEST = 180; // less voice than this is a click or a breath, never a word

// Being in a voice call: hearing each person (one stretch of speech at a time, ended by a short silence) and speaking
// sentences in order as they're written. Each sentence's audio is fetched as soon as it exists, so the next one is
// ready when the last one ends.

export class Call {
  constructor(channel, onLine, { stoppedBy = () => '', onStop = () => {}, onShort = () => {}, live = () => false, onSound = () => {}, onSoundOver = () => {}, onNothing = () => {}, onAloud = () => {} } = {}) {
    this.channel = channel;
    this.onLine = onLine; // (userId, text) for every line heard
    // What from this person stops him now: 'words' (any real words, he's talking out loud), 'order' (only being told
    // to stop, he's working quietly) or '' (nothing).
    this.stoppedBy = stoppedBy;
    this.onStop = onStop;   // (text): stop now
    this.onShort = onShort; // (userId, text): what stopped him, when it was too short to be a line of its own
    // Live conversation (conversation.js): is it on, someone began to make a sound, it ended and is being written out, it
    // was no words; and his own voice can be heard.
    Object.assign(this, { live, onSound, onSoundOver, onNothing, onAloud });
    this.held = false;     // he is not to start talking just now (someone is making a sound)
    this.spoken = [];      // the sentences of this answer that were heard, or begun
    this.lastAloud = 0;
    this.listening = new Set();
    this.queue = [];       // { text, audio: Promise<stream> }
    this.playing = false;
    this.saying = '';      // what he's answering, for what a line said meanwhile means
    this.hearingNow = 0;   // speech being turned into words
    this.gen = 0;          // bumped when talking is stopped: queued audio from before is dropped
    this.player = this.makePlayer();
    this.player.on(AudioPlayerStatus.Idle, () => { this.lastAloud = Date.now(); this.playing = false; this.next(); this.settled(); });
    this.player.on(AudioPlayerStatus.Playing, () => { if (this.playing) this.onAloud(); });
    this.player.on('error', (err) => { log('error', { where: 'voice player', message: err.message }); this.playing = false; this.next(); });
    this.connect();
  }

  makePlayer() { return createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } }); }
  // What a sentence's sound is played as. (desk.js plays it in the app instead.)
  resourceOf(stream) { return createAudioResource(stream, { inputType: stream.raw ? StreamType.Raw : StreamType.OggOpus }); }
  // What was written out of what was heard, less anything that was his own voice coming back (only in the app, where
  // he comes out of the same room's speakers).
  notOwn(text) { return text; }

  connect() {
    this.connection = joinVoiceChannel({ channelId: this.channel.id, guildId: this.channel.guild.id, adapterCreator: this.channel.guild.voiceAdapterCreator, selfDeaf: false, selfMute: false });
    this.connection.subscribe(this.player);
    this.connection.receiver.speaking.on('start', (userId) => this.hear(userId));
    this.connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([entersState(this.connection, VoiceConnectionStatus.Signalling, 5000), entersState(this.connection, VoiceConnectionStatus.Connecting, 5000)]);
      } catch { log('voice', { message: `lost the call in ${this.channel.name}` }); this.leave(); }
    });
    log('voice', { message: `joined ${this.channel.name}` });
  }

  hear(userId) {
    if (this.listening.has(userId)) return;
    const member = this.channel.guild.members.cache.get(userId);
    if (member?.user.bot) return;
    this.listening.add(userId);
    const live = Boolean(this.live?.());
    const opus = this.connection.receiver.subscribe(userId, { end: { behavior: EndBehaviorType.AfterSilence, duration: live ? LIVE_PAUSE : config.voice.silenceMs } });
    // Each packet decoded on its own: one bad packet (the first ones of a call often are) is skipped, not fatal.
    const decoder = new OpusScript(48000, 2, OpusScript.Application.AUDIO), sound = new EventEmitter();
    let bad = 0, over = false;
    const end = () => { if (over) return; over = true; try { decoder.delete(); } catch {} if (bad) log('voice', { message: `skipped ${bad} bad audio packet(s)` }); sound.emit('end'); };
    opus.on('data', (packet) => { let pcm; try { pcm = Buffer.from(decoder.decode(packet)); } catch { bad++; return; } sound.emit('data', pcm); });
    opus.once('end', end);
    opus.once('close', end);
    opus.on('error', (err) => { log('error', { where: 'voice receive', message: err.message }); end(); });
    this.take(userId, member, sound, live);
  }

  // One stretch of somebody's speech, as 48 kHz stereo 16-bit sound ('data'), until it ends ('end').
  take(userId, member, sound, live) {
    const began = Date.now(); let lastAt = began;
    if (live) this.onSound(userId);
    const chunks = [];
    let size = 0, finished = false, pause = null, checking = null, stopped = '', from = -1, looked = 0;
    // While he's talking: real words, for long enough, stop him, even before the line is finished. A noise isn't words,
    // so it changes nothing. Only what's said over him counts, not what was said before he began.
    const check = () => {
      const by = stopped ? '' : this.stoppedBy(userId);
      if (by !== 'words') from = -1; else if (from < 0) from = Math.max(0, size - PAUSE * MS);
      if (!by || checking) return checking;
      const over = Buffer.concat(chunks, size).subarray(Math.max(by === 'words' ? from : 0, size - 6000 * MS)), ms = speechDurationMs(over);
      looked = size;
      if (ms < SHORTEST) return null;
      return checking = transcribeShort(over).then((text) => {
        const now = this.stoppedBy(userId);
        if (!text || !now || !this.notOwn(text) || !(hush(text) || (now === 'words' && by === 'words' && ms >= config.voice.overMs))) return;
        stopped = text; this.onStop(text);
      }).catch((err) => log('error', { where: 'hearing', message: err.message })).finally(() => { checking = null; });
    };
    const done = async () => {
      if (finished) return;
      finished = true;
      clearTimeout(pause);
      this.listening.delete(userId);
      const pcm = Buffer.concat(chunks, size);
      const span = speechSpan(pcm), spokenMs = span.to - span.from, shortest = live ? LIVE_SHORTEST : config.voice.minMs;
      if (live) this.onSoundOver(userId);
      if (spokenMs < shortest) {
        if (live) this.onNothing(userId);
        await checking;
        if (!stopped) await check();
        if (stopped) { this.onShort(userId, stopped); return; }
        log('blip', { who: member?.displayName ?? userId, ms: Math.round(spokenMs), message: `ignored short blip (${Math.round(spokenMs)} ms)` });
        return;
      }
      const t0 = Date.now();
      this.hearingNow++;
      try {
        const text = this.notOwn(await transcribe(pcm, shortest));
        // When it was said (not when it was written out), and how the voice ended.
        const end = lastAt - Math.max(0, pcm.length / MS - span.to);
        if (text) { log('heard', { who: member?.displayName ?? userId, text, sttMs: Date.now() - t0 }); this.onLine(userId, text, live ? { start: Math.min(end, began + span.from), end, voicedMs: spokenMs, cadence: cadenceOf(toMono16k(pcm.subarray(0, Math.ceil(span.to) * MS))) } : null); }
        else if (live) this.onNothing(userId);
      } catch (err) { log('error', { where: 'hearing', message: err.message }); if (live) this.onNothing(userId); } finally { this.hearingNow--; }
    };
    sound.on('data', (pcm) => {
      lastAt = Date.now();
      chunks.push(pcm); size += pcm.length;
      clearTimeout(pause); pause = setTimeout(check, PAUSE);
      if (size - looked >= AGAIN * MS) check();
    });
    sound.once('end', done);
  }

  // A sentence to say; its audio starts being fetched now.
  say(text) {
    const words = String(text).trim();
    if (!words) return;
    const gen = this.gen;
    const audio = speak(words).catch((err) => { log('error', { where: 'speech', message: err.message }); return null; });
    this.queue.push({ gen, audio, text: words });
    this.next();
  }

  async next() {
    if (this.playing || this.held) return;
    const item = this.queue.shift();
    if (!item) return;
    this.playing = true;
    const stream = await item.audio;
    if (!stream || item.gen !== this.gen) { stream?.destroy(); this.playing = false; this.next(); this.settled(); return; }
    // A sound began while its audio was being fetched: it goes back to the front of the line.
    if (this.held) { this.playing = false; this.queue.unshift({ ...item, audio: Promise.resolve(stream) }); return; }
    this.spoken.push(item.text);
    this.player.play(this.resourceOf(stream));
  }

  get talking() { return this.playing || this.queue.length > 0; }
  // Can he be heard right now? (Between two sentences counts; still fetching the first one doesn't.)
  get aloud() { return this.player.state.status === AudioPlayerStatus.Playing || (this.talking && Date.now() - this.lastAloud < 3000); }
  get anyoneSpeaking() { return this.listening.size > 0 || this.hearingNow > 0; }

  hold(on) { this.held = on; if (!on) this.next(); }
  // Resolves once nothing is left to say.
  quiet() { return this.talking ? new Promise((r) => { (this.waiters ??= []).push(r); }) : Promise.resolve(); }
  settled() { if (!this.talking) for (const r of this.waiters?.splice(0) ?? []) r(); }
  newAnswer() { this.spoken = []; }
  // What of this answer has been heard so far. Of the sentence he's in, about as many words as fit in the time it has
  // been playing.
  heardSoFar() {
    const done = [...this.spoken], at = this.player.state;
    if (done.length && this.playing && at.status !== AudioPlayerStatus.Idle) {
      const w = done.pop().split(/\s+/), n = Math.floor(((at.resource?.playbackDuration ?? 0) / 1000) * 2.7);
      if (n > 0) done.push(w.slice(0, n).join(' '));
    }
    return done.join(' ');
  }

  stopTalking() {
    this.gen++;
    for (const item of this.queue) item.audio.then((s) => s?.destroy());
    this.queue = [];
    this.playing = false;
    this.player.stop(true);
    this.settled();
  }

  leave() {
    this.stopTalking();
    try { this.connection.destroy(); } catch {}
    this.onLeave?.();
  }
}
