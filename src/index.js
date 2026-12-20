import { Client, Events, GatewayIntentBits, Partials, ChannelType } from 'discord.js';
import { config, checkConfig } from './config.js';
import { log } from './log.js';
import * as engine from './engine.js';
import * as brain from './brain.js';
import { Call } from './voice/call.js';
import { loadLocal } from './voice/hearing.js';
import { hush } from './voice/hush.js';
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

const isOwner = (id) => config.ownerIds.includes(String(id));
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
async function onVoiceLine(userId, text) {
  const here = call;
  const who = await nameOf(here.channel.guild, userId);
  const owner = isOwner(userId);
  const where = `voice call in ${here.channel.name}`;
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
    // Something was added just as he finished: it gets its own answer.
    if (turn.more.length && !turn.ctrl.signal.aborted) startVoice({ who, owner, where, text: turn.more.map((m) => m.text).join(' ') });
  });
}
const busy = () => Boolean(voiceTurn || turns.size || call?.talking);
function stopVoice(why = '') {
  if (why && busy()) log('hushed', { message: `stopped for "${why}"` });
  voiceTurn?.ctrl.abort(); for (const t of turns) t.ctrl.abort(); // what he's saying, and what he had lined up
  call?.stopTalking();
}

function joinCall(channel) {
  if (call?.channel.id === channel.id) return;
  call?.leave();
  call = new Call(channel, (userId, text) => onVoiceLine(userId, text).catch((err) => log('error', { where: 'voice line', message: err.message })), {
    // Only the owner. Over his voice any words do it; while he's working without a sound, talk in the room doesn't call
    // it off, being told to stop does.
    stoppedBy: (userId) => (!isOwner(userId) ? '' : call?.aloud ? 'words' : busy() ? 'order' : ''),
    onStop: (text) => stopVoice(text),
    onShort: (_userId, text) => brain.heardInRoom(config.ownerName, text, `voice call in ${channel.name}`),
  });
  call.onLeave = () => { if (call?.channel.id === channel.id) { call = null; state.call = null; } };
  state.call = channel.name;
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
  talking: () => call?.talking,
  stopTalking: () => { const was = Boolean(call || appTurn); appTurn?.abort(); if (call) stopVoice(); return was; },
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
      const reply = await brain.answer({ who, where, text, owner: isOwner(msg.author.id) });
      for (const part of split(reply || '…')) await msg.reply({ content: part, allowedMentions: { repliedUser: false } });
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
  await engine.start();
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
