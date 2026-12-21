import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { powerMonitor } from 'electron';
import { config } from '../src/config.js';
import * as data from './data.js';

// The record of what happens in the browser, for the Analytics page, the web of sites and James's own page. It stays on
// this PC (activity.jsonl, one event a line) and is sent nowhere. The owner's own tabs only, never the guests'.
// Never kept: what is typed (keys are only counted), passwords, what pages say, and the parts of an address that sign
// somebody in. Taking a page out of the history, or clearing it, takes it out of here too.
//   { t: 'visit', at, url, title, by, from, how }   how: link, opened, back, search
//   { t: 'stay', v, at, url, title, ms, clicks, keys, wheel, depth }   v: its visit's `at`; ms with the owner really there
//   { t: 'page', v, at, url, load, first, reqs, kb, hosts, words }     how heavy and how quick the page was
//   { t: 'search', at, url, q }   { t: 'download', at, url, name, kb }   { t: 'fail', at, url, why }
//   { t: 'open' | 'close' | 'tab' | 'shut' | 'switch' | 'mark', at }

const FILE = path.join(data.DIR, 'activity.jsonl');
let events = [];
try {
  events = readFileSync(FILE, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  // A page's title often comes after the visit is written down: the later lines have it.
  const titles = new Map(events.filter((e) => e.v && e.title).map((e) => [`${e.v}${e.url}`, e.title]));
  for (const e of events) if (e.t === 'visit') e.title = titles.get(`${e.at}${e.url}`) ?? e.title;
} catch {
  // The first time: it starts from the history there already is.
  events = data.history('', Infinity).reverse().map((v) => ({ t: 'visit', at: v.at, url: clean(v.url), title: v.title, by: v.by }));
  if (events.length) rewrite();
}
function rewrite() { writeFileSync(`${FILE}.tmp`, events.map((e) => `${JSON.stringify(e)}\n`).join('')); renameSync(`${FILE}.tmp`, FILE); }
const listeners = [];
export const onAdd = (fn) => listeners.push(fn);
export const paused = () => Boolean(data.settings.recordOff);
export function add(e) {
  if (paused()) return;
  events.push(e);
  try { appendFileSync(FILE, `${JSON.stringify(e)}\n`); } catch (err) { console.error('record', err.message); }
  for (const fn of listeners) fn(e);
}
data.onForget((gone, all) => {
  if (all) { events = []; rewrite(); return; }
  if (!gone.length) return;
  const ats = new Set(gone.map((v) => v.at)), urls = new Set(gone.map((v) => clean(v.url)));
  events = events.filter((e) => !e.url || !(ats.has(e.v ?? e.at) || (/^(download|fail)$/.test(e.t) && urls.has(e.url))));
  const left = new Set(events.filter((e) => e.t === 'visit').map((e) => e.url));
  for (const e of events) if (e.from && urls.has(e.from) && !left.has(e.from)) delete e.from;
  rewrite();
});

// An address without the parts that sign somebody in.
const SECRET = /token|secret|passw|pwd|auth|session|sid$|signature|^sig$|^key$|api_?key|^code$|^state$|ticket|otp|nonce|credential|jwt/i;
function clean(u) {
  try { const x = new URL(u); x.username = x.password = ''; x.hash = /token|code=/i.test(x.hash) ? '' : x.hash; for (const k of [...x.searchParams.keys()]) if (SECRET.test(k)) x.searchParams.delete(k); return x.href.slice(0, 1500); } catch { return String(u ?? '').slice(0, 1500); }
}
export const siteOf = (u) => { try { const x = new URL(u); return x.protocol === 'file:' ? 'This PC' : x.host.replace(/^(www|m)\./, ''); } catch { return ''; } };
const SEARCH = [[/(^|\.)google\.[a-z.]+$/, 'q', /^\/search/], [/(^|\.)bing\.com$/, 'q', /^\/search/], [/(^|\.)duckduckgo\.com$/, 'q', /^\//], [/(^|\.)youtube\.com$/, 'search_query', /^\/results/], [/(^|\.)amazon\.[a-z.]+$/, 'k', /^\/s/], [/(^|\.)github\.com$/, 'q', /^\/search/]];
function searched(u) { try { const x = new URL(u), hit = SEARCH.find(([h, k, p]) => h.test(x.hostname) && p.test(x.pathname) && x.searchParams.get(k)); return hit ? x.searchParams.get(hit[1]).trim().slice(0, 200) : ''; } catch { return ''; } }
const own = (tab) => tab?.who === 'main';

// ---- Taking it down (main.js says when) ----
// whole: a page of its own, not one the site drew over the last without loading anything.
export function visited(tab, url, title, by, at, whole) {
  if (!own(tab) || !/^(https?|file):/.test(url)) return;
  const now = clean(url), was = tab.rec, how = tab.how ?? 'link'; tab.how = null;
  if (was?.v.url === now) return; // a reload
  leave(tab);
  // A tab from last time, opened again by itself: time on it counts, but it isn't a new visit.
  const same = how === 'restored' && events.findLast((e) => e.t === 'visit' && e.url === now);
  if (same) { tab.rec = { v: same, ms: 0, clicks: 0, keys: 0, wheel: 0, depth: 0, weighed: true }; return; }
  const q = searched(url), from = was?.v.url ?? (tab.openerUrl ? clean(tab.openerUrl) : undefined);
  const v = { t: 'visit', at: at ?? Date.now(), url: now, title: named(title, url) || now, by, ...(from && from !== now && { from }), how: q ? 'search' : how };
  tab.openerUrl = null; tab.rec = { v, ms: 0, clicks: 0, keys: 0, wheel: 0, depth: 0, weighed: !whole };
  add(v);
  if (q && events.findLast((e) => e.t === 'search')?.q !== q) add({ t: 'search', at: v.at, url: now, q });
}
// Before a page has a title the engine gives its address as one: not kept, it can have a sign-in in it.
const named = (title, url) => (title && !(url.includes(title) || title.includes(url.replace(/^\w+:\/\//, ''))) ? title : '');
export function titled(tab, title) { const t = tab.rec && named(title, tab.url || tab.rec.v.url); if (t) tab.rec.v.title = t; }
export function leave(tab) {
  const r = tab.rec; if (!r || (!r.ms && !r.clicks && !r.keys)) return;
  add({ t: 'stay', v: r.v.at, at: Date.now(), url: r.v.url, title: r.v.title, ms: r.ms, clicks: r.clicks, keys: r.keys, wheel: Math.round(r.wheel), depth: r.depth });
  Object.assign(r, { ms: 0, clicks: 0, keys: 0, wheel: 0 });
}
export function wire(tab) {
  if (!own(tab)) return;
  tab.wc.on('input-event', (_e, i) => {
    const r = tab.rec; if (!r) return;
    if (i.type === 'mouseDown') r.clicks++; else if (i.type === 'rawKeyDown' || i.type === 'keyDown') r.keys++;  });
  tab.wc.on('did-stop-loading', () => { const r = tab.rec; if (!r || r.weighed) return; r.weighed = true; setTimeout(() => weigh(tab, r), 1500); });
  tab.wc.on('did-fail-load', (_e, code, why, url, main) => { if (main && code !== -3) add({ t: 'fail', at: Date.now(), url: clean(url), why: String(why).slice(0, 80) }); });
}
// Read from the browser's own timings, in a world of its own: nothing of what the page says is looked at but its length.
const WEIGH = `(() => { const n = performance.getEntriesByType('navigation')[0], all = performance.getEntriesByType('resource'); const hosts = {}; let kb = (n?.transferSize ?? 0); for (const r of all) { kb += r.transferSize || 0; try { const h = new URL(r.name).hostname; if (h && h !== location.hostname) hosts[h] = 1; } catch {} } return { load: Math.round(n?.loadEventEnd || n?.domContentLoadedEventEnd || 0), first: Math.round(n?.responseStart || 0), reqs: all.length + 1, kb: Math.round(kb / 1024), hosts: Object.keys(hosts).slice(0, 40), words: (document.body?.innerText ?? '').split(/\\s+/).length }; })()`;
const WORLD = 1017;
async function weigh(tab, r) {
  if (tab.rec !== r || tab.wc.isDestroyed() || tab.error) return;
  const p = await tab.wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: WEIGH }]).catch(() => null);
  if (p && tab.rec === r) add({ t: 'page', v: r.v.at, at: Date.now(), url: r.v.url, title: r.v.title, ...p });
}
// Every second: is the owner really on this page (window in front, hands on the PC in the last minute, or it's playing)?
let timer = null, began = 0;
export function start({ front, here }) {
  began = Date.now(); add({ t: 'open', at: began });
  timer = setInterval(() => {
    const tab = front();
    if (tab?.rec && here() && (powerMonitor.getSystemIdleTime() < 60 || tab.wc.isCurrentlyAudible())) {
      tab.rec.ms += 1000;
      const r = tab.rec; tab.wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: '[scrollY, Math.round(100 * Math.min(1, (scrollY + innerHeight) / Math.max(1, document.documentElement.scrollHeight)))]' }]).then(([y, d]) => { r.wheel += Math.abs(y - (r.y ?? 0)); r.y = y; if (d > r.depth) r.depth = d; }).catch(() => {});
      if (tab.rec.ms >= 60_000) leave(tab);
    }
  }, 1000);
}
export function stop(tabs) { clearInterval(timer); for (const t of tabs) leave(t); if (began) add({ t: 'close', at: Date.now(), ms: Date.now() - began }); }
export const note = (t, more = {}) => add({ t, at: Date.now(), ...more, ...(more.url && { url: clean(more.url) }) });

// ---- Reading it back ----
const DAY = 86_400_000;
const midnight = (t = Date.now()) => new Date(t).setHours(0, 0, 0, 0);
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const base = (h) => { const p = h.split('.'); return p.slice(p.length > 2 && p.at(-1).length === 2 && /^(co|com|org|net|gov|ac|edu)$/.test(p.at(-2)) ? -3 : -2).join('.'); };
const KINDS = [
  ['Video and music', /youtube|netflix|twitch|vimeo|hulu|disneyplus|spotify|soundcloud|tiktok|primevideo|max\.com|music\./], ['Social', /facebook|instagram|twitter|^x\.com|reddit|discord|linkedin|pinterest|threads|bsky|whatsapp|snapchat|telegram/],
  ['Mail and calendar', /^mail\.|gmail|outlook|calendar\.|proton/], ['AI', /openai|chatgpt|claude|anthropic|openrouter|huggingface|gemini|perplexity|grok|x\.ai|civitai|fish\.audio|elevenlabs|ollama/],
  ['Code and servers', /github|gitlab|stackoverflow|npmjs|railway|vercel|cloudflare|runpod|localhost|127\.0\.0\.1|developer\.|docs\.|pypi|electronjs/], ['Search', /google\.[a-z.]+$|bing\.com|duckduckgo/],
  ['Shopping', /amazon|ebay|walmart|etsy|bestbuy|target\.com|aliexpress|newegg|temu/], ['News', /news|cnn|bbc|nytimes|foxnews|reuters|apnews|guardian|theverge|arstechnica|washingtonpost/], ['Learning', /wikipedia|wikimedia|khanacademy|coursera|arxiv|udemy/], ['Money', /bank|paypal|chase|adsense|stripe|cash\.app|venmo|wellsfargo/],
];
const kindOf = (site) => (/^(mail|calendar)\./.test(site) ? 'Mail and calendar' : KINDS.find(([, r]) => r.test(site))?.[0] ?? 'Other');
const top = (map, by, n) => [...map.values()].sort((a, b) => b[by] - a[by]).slice(0, n);
const sum = (list, k) => list.reduce((a, e) => a + (e[k] || 0), 0);

// One stretch of days (0: all of it), beside the stretch before it.
export function stats(days = 7) {
  const now = Date.now(), first = events[0]?.at ?? now, from = days ? midnight(now) - (days - 1) * DAY : midnight(first);
  const inside = events.filter((e) => e.at >= from), before = days ? events.filter((e) => e.at >= from - days * DAY && e.at < from) : [];
  const of = (list, t) => list.filter((e) => e.t === t);
  const total = (list) => { const v = of(list, 'visit'), s = of(list, 'stay'), p = of(list, 'page'); return { ms: sum(s, 'ms'), visits: v.length, sites: new Set(v.map((e) => siteOf(e.url))).size, pages: new Set(v.map((e) => pageKey(e.url))).size, searches: of(list, 'search').length, clicks: sum(s, 'clicks'), keys: sum(s, 'keys'), wheel: sum(s, 'wheel'), kb: sum(p, 'kb'), words: Math.round(sum(p, 'words')), reqs: sum(p, 'reqs'), load: p.length ? Math.round(p.map((e) => e.load).sort((a, b) => a - b)[p.length >> 1]) : 0, downloads: of(list, 'download').length, tabs: of(list, 'tab').length, switches: of(list, 'switch').length, fails: of(list, 'fail').length }; };
  const visits = of(inside, 'visit'), stays = of(inside, 'stay'), pages = of(inside, 'page');
  const sites = new Map(), byPage = new Map(), daysOut = new Map(), hours = Array.from({ length: 7 }, () => Array(24).fill(0)), kinds = new Map(), who = new Map(), how = new Map(), others = new Map();
  const site = (u) => { const h = siteOf(u); if (!sites.has(h)) sites.set(h, { site: h, url: '', visits: 0, ms: 0, pages: new Set(), kb: 0, loads: [], last: 0 }); return sites.get(h); };
  const page = (e) => { const k = pageKey(e.url); if (!byPage.has(k)) byPage.set(k, { url: e.url, title: e.title, visits: 0, ms: 0, depth: 0 }); const p = byPage.get(k); if (e.title && e.title !== e.url) p.title = e.title; return p; };
  const dayOf = (t) => { const k = dayKey(t); if (!daysOut.has(k)) daysOut.set(k, { day: k, ms: 0, visits: 0, his: 0 }); return daysOut.get(k); };
  for (let t = from; t <= now && daysOut.size < 400; t += DAY) dayOf(t + DAY / 2);
  const count = (m, k, n = 1) => m.set(k, { name: k, n: (m.get(k)?.n ?? 0) + n });
  for (const e of visits) { const s = site(e.url), d = dayOf(e.at); s.visits++; s.pages.add(pageKey(e.url)); s.url ||= new URL(e.url).origin; s.last = e.at; page(e).visits++; d.visits++; if (e.by !== config.ownerName) d.his++; count(who, e.by ?? '?'); if (e.how) count(how, e.how); }
  for (const e of stays) { const s = site(e.url), p = page(e), d = new Date(e.at); s.ms += e.ms; p.ms += e.ms; p.depth = Math.max(p.depth, e.depth || 0); dayOf(e.at).ms += e.ms; hours[d.getDay()][d.getHours()] += e.ms; count(kinds, kindOf(siteOf(e.url)), e.ms); }
  if (!stays.length) for (const e of visits) { const d = new Date(e.at); hours[d.getDay()][d.getHours()]++; count(kinds, kindOf(siteOf(e.url))); }
  for (const e of pages) { const s = site(e.url), mine = base(siteOf(e.url)); s.kb += e.kb; if (e.load) s.loads.push(e.load); for (const h of new Set((e.hosts ?? []).map(base))) if (h !== mine) count(others, h); }
  const list = [...sites.values()].filter((s) => s.site).map((s) => ({ ...s, pages: s.pages.size, load: s.loads.length ? Math.round(sum(s.loads.map((x) => ({ x })), 'x') / s.loads.length) : 0, loads: undefined, kind: kindOf(s.site) }));
  const active = [...new Set(events.filter((e) => e.t === 'visit').map((e) => dayKey(e.at)))].sort(); let streak = 0;
  for (let t = midnight(now) + DAY / 2; active.includes(dayKey(t)); t -= DAY) streak++;
  return {
    days, from, first, count: events.length, paused: paused(), measured: stays.length > 0, timed: events.find((e) => e.t === 'stay')?.at ?? null, now: total(inside), before: days && first < from ? total(before) : null, streak,
    byDay: [...daysOut.values()].sort((a, b) => (a.day < b.day ? -1 : 1)), hours, kinds: top(kinds, 'n', 11), who: top(who, 'n', 5), how: top(how, 'n', 6), others: top(others, 'n', 14),
    sites: list.sort((a, b) => b.ms - a.ms || b.visits - a.visits).slice(0, 40), slow: list.filter((s) => s.load).sort((a, b) => b.load - a.load).slice(0, 8).map(({ site, load, url }) => ({ site, load, url })), heavy: list.filter((s) => s.kb).sort((a, b) => b.kb - a.kb).slice(0, 8).map(({ site, kb, url }) => ({ site, kb, url })),
    pages: [...byPage.values()].sort((a, b) => b.ms - a.ms || b.visits - a.visits).slice(0, 25), searches: of(inside, 'search').slice(-40).reverse(), holes: holes(visits).slice(0, 5), fails: of(inside, 'fail').slice(-10).reverse(), today: today(),
  };
}

// The same page, whatever else is in its address.
export function pageKey(u) {
  try { const x = new URL(u), keep = ['v', 'q', 'id', 'p', 'search_query', 'list'].filter((k) => x.searchParams.get(k)).slice(0, 1).map((k) => `?${k}=${x.searchParams.get(k)}`)[0] ?? ''; return `${siteOf(u)}${x.pathname.replace(/\/+$/, '')}${keep}`; } catch { return u; }
}
// Where each visit came from. Older ones, from before this was written down: the page just before it, if it was close.
function trails(visits) {
  const last = new Map();
  return visits.map((e) => { const w = last.get(e.by); last.set(e.by, e); return { e, from: e.from ?? (!e.how && w && e.at - w.at < 30 * 60_000 && w.url !== e.url ? w.url : null) }; });
}
// Rabbit holes: one link after another, longest first.
function holes(visits) {
  const out = []; const ends = new Map();
  for (const { e, from } of trails(visits)) {
    const k = from && pageKey(from), chain = k && (e.how === 'link' || !e.how) && ends.get(k);
    if (chain && e.at - chain.at(-1).at < 60 * 60_000) { ends.delete(k); if (!chain.some((x) => pageKey(x.url) === pageKey(e.url))) chain.push(e); ends.set(pageKey(e.url), chain); } else { const c = [e]; out.push(c); ends.set(pageKey(e.url), c); }
  }
  return out.filter((c) => c.length > 2).sort((a, b) => b.length - a.length).map((c) => ({ steps: c.length, at: c[0].at, ms: c.at(-1).at - c[0].at, path: c.slice(0, 40).map((e) => ({ title: e.title, url: e.url, site: siteOf(e.url) })) }));
}
// Today by the minute: { at, ms, site }, neighbours on the same site joined.
function today() {
  const out = [], from = midnight();
  for (const e of events) if (e.t === 'stay' && e.at >= from) { const s = siteOf(e.url), w = out.at(-1), at = Math.max(from, e.at - e.ms); if (w && w.site === s && at - (w.at + w.ms) < 120_000) w.ms = e.at - w.at; else out.push({ at, ms: e.ms, site: s }); }
  return out;
}

// ---- The web: every site a dot, its pages round it, a line wherever one led to another ----
export function web(days = 0) {
  const from = days ? midnight() - (days - 1) * DAY : 0, sites = new Map(), links = new Map(), pageLinks = new Map();
  const visits = events.filter((e) => e.t === 'visit' && e.at >= from);
  const site = (u, at) => { const id = siteOf(u); if (!id) return null; if (!sites.has(id)) sites.set(id, { id, url: /^http/.test(u) ? new URL(u).origin : u, n: 0, ms: 0, first: at, last: at, kind: kindOf(id), pages: new Map() }); return sites.get(id); };
  const page = (s, u, title, at) => { const id = pageKey(u); if (!s.pages.has(id)) s.pages.set(id, { id, url: u, title: title || u, n: 0, ms: 0, first: at, last: at }); return s.pages.get(id); };
  for (const { e, from: f } of trails(visits)) {
    const s = site(e.url, e.at); if (!s) continue;
    s.n++; s.last = e.at; const p = page(s, e.url, e.title, e.at); p.n++; p.last = e.at; if (e.title) p.title = e.title;
    if (!f) continue;
    const a = siteOf(f), pa = pageKey(f);
    if (a && a !== s.id && sites.has(a)) { const k = `${a}\n${s.id}`; const l = links.get(k) ?? { a, b: s.id, n: 0, first: e.at }; l.n++; links.set(k, l); }
    if (pa !== p.id && sites.get(a)?.pages.has(pa)) { const k = `${pa}\n${p.id}`; const l = pageLinks.get(k) ?? { a: pa, b: p.id, sa: a, sb: s.id, n: 0, first: e.at }; l.n++; pageLinks.set(k, l); }
  }
  for (const e of events) if (e.t === 'stay' && e.at >= from) { const s = sites.get(siteOf(e.url)); if (s) { s.ms += e.ms; const p = s.pages.get(pageKey(e.url)); if (p) p.ms += e.ms; } }
  const kept = [...sites.values()].sort((a, b) => b.n - a.n).slice(0, 600), names = new Set(kept.map((s) => s.id));
  const nodes = kept.map((s) => ({ ...s, pages: [...s.pages.values()].sort((a, b) => b.n - a.n).slice(0, 120), more: Math.max(0, s.pages.size - 120) })), shown = new Set(nodes.flatMap((s) => s.pages.map((p) => p.id)));
  return { sites: nodes, links: [...links.values()].filter((l) => names.has(l.a) && names.has(l.b)), pageLinks: [...pageLinks.values()].filter((l) => shown.has(l.a) && shown.has(l.b)).slice(-4000), total: { sites: sites.size, pages: [...sites.values()].reduce((a, s) => a + s.pages.size, 0) } };
}

// ---- James's own page: today, where the last trail went, and this day a while ago ----
export function home() {
  const s = stats(1), visits = events.filter((e) => e.t === 'visit'), ago = [];
  for (const [n, words] of [[7, 'A week ago'], [30, 'A month ago'], [90, 'Three months ago'], [365, 'A year ago']]) {
    const a = midnight() - n * DAY, seen = new Set(), list = visits.filter((e) => e.at >= a && e.at < a + DAY && !seen.has(pageKey(e.url)) && seen.add(pageKey(e.url)));
    if (list.length) ago.push({ words, at: a, pages: list.filter((e) => e.how !== 'search').slice(0, 6).map((e) => ({ title: e.title, url: e.url, site: siteOf(e.url) })) });
  }
  return { now: s.now, today: s.today, streak: s.streak, trail: holes(visits.filter((e) => e.at > Date.now() - 2 * DAY)).sort((a, b) => b.at - a.at)[0] ?? null, ago, week: stats(7).byDay, best: s.sites[0] ?? null };
}
// For James, in words.
export function told(days = 1) {
  const s = stats(days), min = (ms) => (ms >= 3_600_000 ? `${(ms / 3_600_000).toFixed(1)} hours` : `${Math.round(ms / 60_000)} minutes`);
  return [`${days === 1 ? 'Today' : days ? `The last ${days} days` : 'All of it'}: ${min(s.now.ms)} on pages, ${s.now.visits} visits to ${s.now.sites} sites and ${s.now.pages} pages, ${s.now.searches} searches.${s.before ? ` The stretch before: ${min(s.before.ms)}, ${s.before.visits} visits.` : ''}`,
    `Most time: ${s.sites.slice(0, 8).map((x) => `${x.site} (${min(x.ms)}, ${x.visits} visits)`).join('; ') || 'nothing yet'}.`, s.kinds.length ? `Kinds: ${s.kinds.slice(0, 6).map((k) => `${k.name}${s.measured ? ` ${min(k.n)}` : ''}`).join(', ')}.` : '',
    s.searches.length ? `Latest searches: ${s.searches.slice(0, 8).map((x) => x.q).join('; ')}.` : '', s.holes[0] ? `Longest trail: ${s.holes[0].steps} pages, from ${s.holes[0].path[0].title} to ${s.holes[0].path.at(-1).title}.` : ''].filter(Boolean).join('\n');
}

// ---- The notepad the owner and James both write on ----
const PAD = path.join(data.DIR, 'notepad.json');
let pad = []; try { pad = JSON.parse(readFileSync(PAD, 'utf8')); } catch {}
const keepPad = () => { writeFileSync(`${PAD}.tmp`, JSON.stringify(pad, null, 1)); renameSync(`${PAD}.tmp`, PAD); };
export const notes = () => pad;
export function noteAdd(text, by) { const t = String(text ?? '').trim().slice(0, 1000); if (!t) return null; const n = { id: Math.max(0, ...pad.map((x) => x.id)) + 1, text: t, by, at: Date.now(), done: false }; pad.push(n); keepPad(); return n; }
export function noteSet(id, changes) { const n = pad.find((x) => x.id === Number(id)); if (!n) return false; if ('done' in changes) n.done = Boolean(changes.done); if (changes.text) n.text = String(changes.text).slice(0, 1000); keepPad(); return true; }
export function noteDrop(id) { const n = pad.length; pad = pad.filter((x) => x.id !== Number(id)); if (pad.length !== n) keepPad(); return pad.length !== n; }
