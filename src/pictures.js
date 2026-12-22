import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as browser from './browser.js';
import { config, DATA_DIR } from './config.js';

// His pictures: made and changed by a picture model at OpenRouter (its Image API, on the owner's key), kept in his own
// data folder, shown in a tab of the browser, and put on a web page's post by the browser itself. He never names a
// file or a folder: a picture is its number, and the only place one is ever written is data/pictures.

const DIR = path.join(DATA_DIR, 'pictures'), INDEX = path.join(DIR, 'pictures.json');
const P = config.pictures;
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const TYPE = Object.fromEntries(Object.entries(EXT).map(([t, e]) => [e, t]));

let list = null; // [{ id, file, prompt, from, at, model }]
function all() {
  if (!list) { try { list = JSON.parse(readFileSync(INDEX, 'utf8')); } catch { list = []; } }
  return list.filter((p) => existsSync(path.join(DIR, p.file)));
}
function keep(entry) { mkdirSync(DIR, { recursive: true }); all(); list.push(entry); writeFileSync(`${INDEX}.tmp`, JSON.stringify(list, null, 1)); renameSync(`${INDEX}.tmp`, INDEX); }
function one(number) {
  const have = all(); if (!have.length) throw new Error('there are no pictures yet; make one first');
  const n = Number(String(number ?? '').replace(/\D/g, ''));
  const p = n ? have.find((x) => x.id === n) : have.at(-1); // no number: the last one made
  if (!p) throw new Error(`there is no picture ${number}; there are: ${have.slice(-12).map((x) => x.id).join(', ')}`);
  return p;
}
const bytes = (p) => readFileSync(path.join(DIR, p.file));
const typeOf = (p) => TYPE[path.extname(p.file).slice(1)] ?? 'image/png';
const line = (p) => `Picture ${p.id}${p.from ? ` (picture ${p.from}, changed)` : ''}: ${p.prompt.slice(0, 160)}`;

// "square", "wide", "tall", "portrait", "landscape", or a ratio like 4:5.
const SHAPES = { square: '1:1', wide: '16:9', tall: '9:16', portrait: '4:5', landscape: '3:2' };
const shapeOf = (s) => { const w = String(s ?? '').trim().toLowerCase(); return SHAPES[w] ?? (/^\d{1,2}(\.\d)?:\d{1,2}(\.\d)?$/.test(w) ? w : ''); };

async function ask(prompt, { shape, from, signal }) {
  if (!P.key) throw new Error(`pictures are made at OpenRouter, and there is no OpenRouter key yet; ${config.ownerName} can paste one on your Model page`);
  const words = String(prompt ?? '').trim(); if (!words) throw new Error('say what the picture should be');
  const ratio = shapeOf(shape);
  const res = await fetch(`${P.url}/images`, {
    method: 'POST', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(240_000)]) : AbortSignal.timeout(240_000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${P.key}`, 'X-Title': config.name },
    body: JSON.stringify({ model: P.model, prompt: words, n: 1, ...(ratio && { aspect_ratio: ratio }), ...(from && { input_references: [{ type: 'image_url', image_url: { url: `data:${typeOf(from)};base64,${bytes(from).toString('base64')}` } }] }) }),
  });
  if (!res.ok) {
    const said = await res.text().catch(() => ''); let why = said.slice(0, 300); try { why = JSON.parse(said).error?.message ?? why; } catch {}
    if (res.status === 401) throw new Error('OpenRouter refused the key (your Model page)');
    if (res.status === 402) throw new Error(`OpenRouter says the account can't pay for it: ${why}`);
    if (res.status === 403) throw new Error(`OpenRouter says the key's spending limit is used up: ${why}`);
    if (res.status === 429) throw new Error('OpenRouter says that\'s too many requests just now');
    throw new Error(`the picture model (${P.model}) answered ${res.status}: ${why}`);
  }
  const d = await res.json(), got = d.data?.[0];
  let buf, type = got?.media_type;
  if (got?.b64_json) buf = Buffer.from(got.b64_json, 'base64');
  else if (/^https:/.test(got?.url ?? '')) { const r = await fetch(got.url, { signal: AbortSignal.timeout(60_000) }); if (!r.ok) throw new Error(`the picture couldn't be fetched (${r.status})`); buf = Buffer.from(await r.arrayBuffer()); type ||= r.headers.get('content-type')?.split(';')[0]; }
  if (!buf?.length) throw new Error(`the picture model (${P.model}) sent no picture${d.error?.message ? `: ${d.error.message}` : ''}`);
  const ext = EXT[type] ?? (buf[0] === 0xff ? 'jpg' : buf.subarray(0, 4).toString('latin1') === 'RIFF' ? 'webp' : 'png');
  const id = (all().at(-1)?.id ?? 0) + 1, file = `${id}-${randomBytes(8).toString('hex')}.${ext}`;
  mkdirSync(DIR, { recursive: true });
  writeFileSync(path.join(DIR, file), buf);
  const entry = { id, file, prompt: words, ...(from && { from: from.id }), at: Date.now(), model: P.model, ...(d.usage?.cost != null && { cost: d.usage.cost }) };
  keep(entry);
  return entry;
}

// Put in a tab of its own, so the page he is working on stays where it is.
async function show(p, ctx) { const c = await browser.where(); await browser.use('browser_picture', { action: 'show', url: `http://127.0.0.1:${c.port}/picture/${p.file}` }, ctx); }
async function made(p, ctx) {
  ctx.pictures?.push({ file: path.join(DIR, p.file), name: `picture-${p.id}${path.extname(p.file)}` }); // a text channel gets it with his answer
  let seen = ''; try { await show(p, ctx); seen = ' It is on screen in a tab of its own.'; } catch { /* the browser isn't up: it is still made */ }
  return `${p.from ? `Picture ${p.from} changed; the new one is picture ${p.id}` : `Made: picture ${p.id}`}${p.cost != null ? ` (cost $${Number(p.cost).toFixed(3)})` : ''}.${seen}${ctx.pictures ? ' It goes to the channel with your answer.' : ''} You can't see pictures yourself: it is what you asked for in words.`;
}

const DO = {
  make: async ({ prompt, shape }, ctx) => made(await ask(prompt, { shape, signal: ctx.signal }), ctx),
  edit: async ({ picture, prompt, shape }, ctx) => made(await ask(prompt, { shape, from: one(picture), signal: ctx.signal }), ctx),
  list: () => all().slice(-30).map(line).join('\n') || 'There are no pictures yet.',
  show: async ({ picture }, ctx) => { const p = one(picture); await show(p, ctx); return `Picture ${p.id} is on screen.`; },
  async attach({ picture, number }, ctx) {
    const p = one(picture);
    const r = await browser.use('browser_picture', { action: 'attach', number, name: `picture-${p.id}${path.extname(p.file)}`, type: typeOf(p), data: bytes(p).toString('base64') }, ctx);
    return `${r.how}\n\n${r.text}`;
  },
};

const s = (description) => ({ type: 'string', description });
export const PICTURE_TOOLS = [{ type: 'function', function: { name: 'picture',
  description: 'Your pictures, for posts and anything else. make: a new picture from a description (say everything that should be in it: subject, style, colours, any words written on it). edit: change one of your pictures by saying what to change; it becomes a new picture and the old one stays. list: the pictures you have. show: put one on screen. attach: put one on the post you are writing on the web page you are on, the way a person adds a photo. For attach, open the site\'s post box first, then give the number of its file picker, its add-photo button or the post\'s text field as number (or none, and it is found). Never click a site\'s own photo or upload button yourself: that opens a window on the PC that you can\'t use. After attach, read what changed on the page to see the picture is there before you post.',
  parameters: { type: 'object', properties: {
    action: { type: 'string', enum: Object.keys(DO) },
    prompt: s('make: what the picture is. edit: what to change'),
    shape: s('square, wide (16:9), tall (9:16), portrait (4:5), landscape (3:2), or a ratio like 2:3. Left out, the model picks'),
    picture: { type: 'integer', description: 'Which picture, by its number. Left out: the last one made' },
    number: { type: 'integer', description: 'attach: the number, on the page, of the file picker, the add-photo button or the post\'s text field' },
  }, required: ['action'] } } }];
export const isPicture = (name) => name === 'picture';
export async function use(_name, args, ctx) {
  if (!Object.hasOwn(DO, args.action)) throw new Error(`there is no such action; there are: ${Object.keys(DO).join(', ')}`);
  return DO[args.action](args, ctx);
}
export const did = (a) => `picture: ${a.action}${a.picture ? ` ${a.picture}` : ''}${a.prompt ? `: ${String(a.prompt).slice(0, 80)}` : ''}`;
