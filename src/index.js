import { Client, Events, GatewayIntentBits, Partials, ChannelType } from 'discord.js';
import { config, checkConfig } from './config.js';
import { log } from './log.js';
import * as engine from './engine.js';
import * as brain from './brain.js';
import { Call } from './voice/call.js';
import { Desk, DESK } from './voice/desk.js';
import { loadLocal } from './voice/hearing.js';
import { hush } from './voice/hush.js';
import { toSomebodyElse } from './voice/conversation.js';
import { talk, setHooks as setTalkHooks } from './voice/live.js';
import * as dashboard from './dashboard.js';
import * as history from './history.js';
import * as keeper from './keeper.js';
import * as laya from './laya.js';
import * as meaning from './meaning.js';
import * as store from './store.js';
import { state } from './state.js';

// James's mind: the model on this PC, his memory, and Discord (text and voice). The app (browser/) starts this and is
// where everything about him is set up and seen. Start order: the model, then the conversation read in, then Discord.
// So he comes online ready and the first thing said to him is answered straight away. Without a Discord token he still
// runs, and can be talked to in the app.

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.DirectMessages],
  partials: [Partials.Channel],
});

const isOwner = (id) => id === DESK || config.ownerIds.includes(String(id)); // DESK: whoever talks out loud in his app on this PC
const NAME = new RegExp(`\\b${config.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');

// ---- Turns: one at a time, in order. ----
let chain = Promise.resolve();
let voiceTurn = null; // the voice answer being written: { ctrl, text, more } (more: lines added while he works)
const turns = new Set(); // voice answers not begun yet
function queue(fn) { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; }

// ---- Voice ----
let call = null;

async function nameOf(guild, userId) {
  if (isOwner(userId)) return config.ownerName;
  const m = guild.members.cache.get(userId) ?? await guild.members.fetch(userId).catch(() => null);
  return m?.displayName ?? 'Someone';
}

// Only a line with his name in it is for him, always; everything else is the room, and he never answers it.
// While he is talking or working, the owner saying his name can also mean stop, carry on, or
// something to add to what he's doing.
async function onVoiceLine(userId, text, how = null) {
  const here = call;
  const who = await nameOf(here.channel.guild, userId);
  const owner = isOwner(userId);
  const where = `voice call in ${here.channel.name}`;
  if (talk.live) { liveLine({ userId, who, owner, where, text, how: how ?? {} }); return; }
  // The owner telling him to be quiet, with his name or without: he stops, and doesn't answer it. With more said in the
  // same line he stops, and the line then counts like any other.
  const quiet = owner ? hush(text) : '';
  if (quiet) stopVoice(text);
  if (quiet === 'only' || !NAME.test(text)) { brain.heardInRoom(who, text, where); return; }
  if (owner && !quiet && (voiceTurn || here.talking)) {
    const working = voiceTurn;
    const means = await laya.whileBusy(working?.text ?? here.saying, who, text);
    if (means === 'stop') { brain.heardInRoom(who, text, where); stopVoice(); return; }
    if (means === 'keep_going') { brain.heardInRoom(who, text, where); return; }
    if (means === 'guide' && working && working === voiceTurn) { working.more.push({ who, text }); return; }
  }
  startVoice({ who, owner, where, text });
}

// ---- Live conversation ---- (conversation.js decides when; switched on and off by asking him, or on his Conversation page)
// Alone with the owner, no name is needed. With anyone else in the call, everyone has to say it, the owner too;
// what is said without it is the room. Two ways round that: going on with what they were telling him, or
// answering him right after he spoke to them, which his model judges and says nothing if it wasn't for him.
const company = () => (call?.channel.members?.filter((m) => !m.user.bot).size ?? 0) > 1;
const label = (userId) => (isOwner(userId) ? config.ownerName : call?.channel.guild.members.cache.get(userId)?.displayName ?? 'Someone');
function liveLine({ userId, who, owner, where, text, how }) {
  const key = label(userId), quiet = owner ? hush(text) : '';
  if (quiet) { stopVoice(text); talk.hush(); }
  if (quiet === 'only') { talk.nothing(key); brain.heardInRoom(who, text, where); return; }
  const needed = (company() || !owner) && !NAME.test(text);
  const people = [...(call?.channel.members?.filter((m) => !m.user.bot && m.id !== userId).values() ?? [])].flatMap((m) => [label(m.id), m.displayName]);
  const follows = needed && !toSomebodyElse(text, [config.name], people) ? talk.follows(key, how.start) : '';
  if (needed && !follows) { talk.nothing(key, { between: true }); brain.heardInRoom(who, text, where); return; }
  talk.heard(key, text, { ...how, maybe: follows === 'maybe' });
}
function startLive({ parts = null, wake = '' }) {
  if (!call) { talk.reset(); return; }
  const here = call, who = parts?.at(-1).who ?? config.ownerName, where = `voice call in ${here.channel.name}`;
  const turn = { ctrl: new AbortController(), text: parts?.map((p) => p.text).join(' ') ?? '', more: [], live: true };
  turns.add(turn);
  queue(async () => {
    turns.delete(turn);
    // Called off before he got to it: what was said is still kept.
    if (turn.ctrl.signal.aborted || call !== here) { for (const p of parts ?? []) brain.heardInRoom(p.who, p.text, where); return; }
    voiceTurn = turn; here.newAnswer();
    let said = '';
    try {
      said = await brain.answer({ who, where, parts, wake, text: turn.text, owner: (parts ?? []).every((p) => p.who === config.ownerName), signal: turn.ctrl.signal, work: turn, onSentence: (s) => { if (!turn.ctrl.signal.aborted) here.say(s); } });
    } catch (err) { log('error', { where: 'voice turn', message: err.message }); }
    if (turn.ctrl.signal.aborted) brain.onlyHeard(turn.kept, turn.heard ?? '');
    else { turn.written = true; afterVoice(here, turn, said); }
    if (voiceTurn === turn && !here.talking) voiceTurn = null;
  });
}
// The people in the call he called by name: one of them may be about to answer him.
const namedIn = (here, said) => [...(here.channel.members?.filter((m) => !m.user.bot).values() ?? [])].map((m) => label(m.id)).filter((name) => { const first = name.split(/\s+/)[0]; return first.length > 1 && new RegExp(`(?:^|[^\\p{L}\\p{N}])${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(String(said ?? '')); });
// Everything he had to say has been heard (or he chose to say nothing): the engine takes it from there.
function afterVoice(here, turn, said) {
  here.quiet().then(() => {
    if (voiceTurn === turn) voiceTurn = null;
    if (!turn.ctrl.signal.aborted && call === here) talk.finished(turn.next ?? null, { silent: !String(said ?? '').trim(), named: namedIn(here, said) });
  });
}
setTalkHooks({
  company,
  respond: ({ parts }) => startLive({ parts }),
  wake: (note) => startLive({ wake: note }),
  cancel: () => stopVoice(),
  hold: (on) => call?.hold(on),
  dropped: (parts) => { if (call) for (const p of parts) brain.heardInRoom(p.who, p.text, `voice call in ${call.channel.name}`); },
});

function startVoice({ who, owner, where, text }) {
  const turn = { ctrl: new AbortController(), text, more: [] };
  turns.add(turn);
  queue(async () => {
    turns.delete(turn);
    if (turn.ctrl.signal.aborted) { brain.heardInRoom(who, text, where); return; } // quieted before he got to it
    if (!call) return;
    const here = call;
    voiceTurn = turn;
    try {
      here.saying = `talking, answering "${text.slice(0, 200)}"`;
      await brain.answer({ who, where, text, owner, signal: turn.ctrl.signal, work: turn, onSentence: (s) => { if (!turn.ctrl.signal.aborted) here.say(s); } });
    } catch (err) { log('error', { where: 'voice turn', message: err.message }); }
    if (voiceTurn === turn) voiceTurn = null;
    if (talk.live) { turn.more = []; afterVoice(here, turn, 'said'); return; } // he was asked to switch live conversation on
    // Something was added just as he finished: it gets its own answer.
    if (turn.more.length && !turn.ctrl.signal.aborted) startVoice({ who, owner, where, text: turn.more.map((m) => m.text).join(' ') });
  });
}
const busy = () => Boolean(voiceTurn || turns.size || call?.talking);
function stopVoice(why = '') {
  if (why && busy()) log('hushed', { message: `stopped for "${why}"` });
  // Of a live answer, only what was heard is kept. Still being written: it's put right when it ends.
  const turn = voiceTurn;
  if (turn?.live && !turn.ctrl.signal.aborted) { turn.heard = call?.heardSoFar() ?? ''; if (turn.written) { if (call?.talking) brain.onlyHeard(turn.kept, turn.heard); voiceTurn = null; } }
  turn?.ctrl.abort(); for (const t of turns) t.ctrl.abort(); // what he's saying, and what he had lined up
  call?.stopTalking();
}

const lineIn = (userId, text, how) => onVoiceLine(userId, text, how).catch((err) => log('error', { where: 'voice line', message: err.message }));
function joinCall(channel) {
  if (call?.channel.id === channel.id) return;
  call?.leave();
  call = new Call(channel, lineIn, ears(channel));
  settle(channel);
}
// Out loud in his app on this PC: the same as a call, with the PC's microphone and speakers. Not while he's in a Discord
// call, which he went into because the owner is there.
function joinDesk() {
  if (call && !(call instanceof Desk)) return `${config.name} is in your Discord call (${call.channel.name}). Leave the call to talk to him here.`;
  if (!call) { call = new Desk(lineIn, ears({ name: 'his app on this PC' })); settle(call.channel); }
  return '';
}
function leaveDesk() { if (call instanceof Desk) leaveCall(); }
function ears(channel) {
  return {
    // Only the owner. Over his voice any words do it; while he's working without a sound, talk in the room doesn't call
    // it off, being told to stop does.
    stoppedBy: (userId) => (talk.live ? (isOwner(userId) && call?.aloud ? 'words' : '') : !isOwner(userId) ? '' : call?.aloud ? 'words' : busy() ? 'order' : ''),
    onStop: (text) => { stopVoice(text); talk.cut(); },
    live: () => talk.live,
    // An open microphone in the room can hum for a minute: only the owner's sound holds him back for longer than a moment.
    onSound: (userId) => { const key = label(userId); talk.sound(key); if (!isOwner(userId)) setTimeout(() => talk.nothing(key), 8000); },
    onSoundOver: (userId) => talk.soundOver(label(userId)),
    onNothing: (userId) => talk.nothing(label(userId)),
    onAloud: () => talk.aloud(),
    onShort: (_userId, text) => brain.heardInRoom(config.ownerName, text, `voice call in ${channel.name}`),
  };
}
function settle(channel) {
  call.onLeave = () => { if (call?.channel.id === channel.id) { talk.reset(); call = null; state.call = null; } };
  state.call = channel.name;
  talk.reset();
}

function leaveCall() { call?.leave(); call = null; state.call = null; }

// ---- Said to him in the app ----
let appTurn = null;
function say(text) {
  const ctrl = new AbortController();
  return queue(async () => {
    if (ctrl.signal.aborted) return '';
    appTurn = ctrl;
    try { return await brain.answer({ who: config.ownerName, where: 'the app', text, owner: true, signal: ctrl.signal }); } finally { appTurn = null; }
  });
}

dashboard.setHooks({
  say,
  desk: (on) => (on ? joinDesk() : (leaveDesk(), '')),
  deskListen: (res) => { if (call instanceof Desk) call.listen(res); else { res.end(`${JSON.stringify({ off: true })}\n`); } },
  deskHear: (sound) => { if (call instanceof Desk) call.hearing(sound); },
  deskTold: (id, what) => { if (call instanceof Desk) call.told(id, what); },
  atDesk: () => call instanceof Desk,
  talking: () => call?.talking,
  stopTalking: () => { const was = Boolean(call || appTurn); appTurn?.abort(); if (call) { stopVoice(); talk.hush(); } return was; },
});

// He goes where the owner is: into the call they're in, out when they leave.
client.on(Events.VoiceStateUpdate, (before, after) => {
  if (!isOwner(after.id)) return;
  if (after.channel?.isVoiceBased()) joinCall(after.channel);
  else if (!after.channel && before.channel && call?.channel.id === before.channel.id) leaveCall();
});

// ---- Text ----
client.on(Events.MessageCreate, async (msg) => {
  if (msg.author.bot || !msg.content.trim()) return;
  const dm = msg.channel.type === ChannelType.DM;
  const mentioned = msg.mentions.users.has(client.user.id);
  const inChat = !config.chatChannelIds.length || config.chatChannelIds.includes(msg.channelId);
  if (!dm && !mentioned && !(inChat && NAME.test(msg.content))) return;
  const who = isOwner(msg.author.id) ? config.ownerName : (msg.member?.displayName ?? msg.author.username);
  const where = dm ? 'a DM' : `#${msg.channel.name}`;
  const text = msg.content.replace(new RegExp(`<@!?${client.user.id}>`, 'g'), config.name).trim();
  queue(async () => {
    const typing = setInterval(() => msg.channel.sendTyping().catch(() => {}), 8000);
    msg.channel.sendTyping().catch(() => {});
    try {
      const pictures = []; // the ones he makes while answering go with the last part of his answer
      const reply = await brain.answer({ who, where, text, owner: isOwner(msg.author.id), pictures });
      const parts = split(reply || '…');
      for (const [i, part] of parts.entries()) await msg.reply({ content: part, allowedMentions: { repliedUser: false }, ...(i === parts.length - 1 && pictures.length && { files: pictures.slice(-10).map((p) => ({ attachment: p.file, name: p.name })) }) });
    } catch (err) {
      log('error', { where: 'text turn', message: err.message });
    } finally { clearInterval(typing); }
  });
});

function split(text, max = 1900) {
  const parts = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n', max);
    if (cut < max / 2) cut = rest.lastIndexOf(' ', max);
    if (cut < max / 2) cut = max;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

client.once(Events.ClientReady, async (c) => {
  log('ready', { message: `Online as ${c.user.tag}` });
  state.discord = c.user.tag; if (config.ownerIds.length) state.discordProblem = '';
  // Into the owner's call if they're in one now.
  for (const guild of c.guilds.cache.values()) {
    for (const id of config.ownerIds) {
      const state = guild.voiceStates.cache.get(id);
      if (state?.channel?.isVoiceBased()) { joinCall(state.channel); return; }
    }
  }
});

// ---- Going down: his model goes with him. ----
let ending = false;
function end(why) {
  if (ending) return;
  ending = true;
  log('exit', { why });
  leaveCall();
  talk.stop();
  keeper.stop();
  laya.stop();
  meaning.stop();
  engine.stop();
  // Gone for real before he is, so a restart never meets the old engine on its way out.
  (async () => { await new Promise((r) => setTimeout(r, 1500)); for (let i = 0; i < 20 && await engine.healthy(); i++) await new Promise((r) => setTimeout(r, 250)); process.exit(0); })();
}
process.on('message', (m) => { if (m?.stop) end('closed from the app'); });
process.on('disconnect', () => end('the app closed')); // the app is gone: he doesn't stay behind without it
for (const sig of ['SIGHUP', 'SIGINT', 'SIGBREAK', 'SIGTERM']) process.on(sig, () => end(sig === 'SIGHUP' ? 'his window was closed' : sig));
process.on('unhandledRejection', (err) => log('error', { where: 'unhandled', message: String(err?.stack ?? err).slice(0, 500) }));
// One stray error (a cut audio stream, a dropped connection) is logged and he carries on; it doesn't take him down.
process.on('uncaughtException', (err) => log('error', { where: 'uncaught', message: String(err?.stack ?? err).slice(0, 800) }));

// ---- Start ----
dashboard.start(); // up first, so it shows him loading
try {
  console.log(`Starting ${config.name}: loading the model...`);
  const brought = store.bringIn(config.name);
  if (brought) history.number(store.linesAfter(0, 1e6));
  if (brought) log('memory', { message: `brought ${brought} lines of the conversation so far into his memory` });
  meaning.load();
  const search = meaning.start().then(() => meaning.catchUp()).catch((err) => log('error', { where: 'memory search', message: err.message }));
  const A = config.away;
  if (A) {
    // Thinking somewhere else: no engine on this PC. What is missing is said now, not at his first answer.
    if (!A.key) throw new Error(`there is no ${A.name} key yet (his Model page)`);
    if (!A.model) throw new Error(`no ${A.name} model is chosen yet (his Model page)`);
    if (A.id === 'openrouter') { // OpenRouter can be asked whether the key is good, for nothing
      const ok = await fetch(`${A.url}/key`, { headers: { Authorization: `Bearer ${A.key}` }, signal: AbortSignal.timeout(10_000) }).then((r) => r.status, () => 0);
      if (ok === 401) throw new Error('OpenRouter refused the key (his Model page)');
      if (!ok) throw new Error('OpenRouter can\'t be reached; is this PC online?');
    }
    log('engine', { message: `thinking at ${A.name} with ${A.model}` });
  } else await engine.start();
  await Promise.all([brain.warm(), search]);
  keeper.start();
} catch (err) {
  log('error', { where: 'start', message: err.message });
  console.error(`[!] ${err.message}`);
  process.send?.({ failed: `He couldn't start: ${err.message}` });
  meaning.stop();
  engine.stop();
  setTimeout(() => process.exit(1), 1500);
  await new Promise(() => {});
}
loadLocal().catch((err) => log('error', { where: 'local whisper', message: err.message })); // the backup ear, ready before it's needed
if (config.laya.on) laya.start().catch((err) => log('error', { where: 'Laya', message: err.message })); // his name works without it
process.send?.({ ready: true });
const missing = checkConfig();
if (!config.token) state.discordProblem = 'No Discord token yet.';
else {
  if (missing.length) { state.discordProblem = `Still needed: ${missing.join(', ')}.`; }
  client.login(config.token).catch((err) => {
    state.discordProblem = /disallowed intents/i.test(err.message) ? 'Discord refused: turn on Message Content Intent for this bot in the Discord developer portal.' : /token/i.test(err.message) ? 'Discord says the token isn\'t valid.' : `Discord didn't let him in: ${err.message}`;
    log('error', { where: 'Discord', message: state.discordProblem });
  });
}
