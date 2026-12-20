import { settings } from './data.js';

// What was typed in the address bar: an address, or words to search for.
export const isPrivateHost = (h) => {
  h = String(h).toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (h === 'localhost' || /\.(localhost|local|lan|internal|home|ts\.net)$/.test(h) || (!h.includes('.') && !h.includes(':'))) return true;
  if (h.includes(':')) return h === '::1' || h === '::' || /^(f[cd]|fe[89ab])/.test(h) || h.startsWith('::ffff:');
  const m = h.match(/^(\d+)\.(\d+)\.\d+\.\d+$/); if (!m) return false;
  const a = +m[1], b = +m[2];
  return a === 127 || a === 10 || a === 0 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
};
export const searchUrl = (words, site = settings.search) => site.replace('%s', encodeURIComponent(words));
export function toUrl(text) {
  const t = String(text ?? '').trim();
  if (!t) return '';
  if (/^(https?|file|view-source|blob|data):/i.test(t)) return t;
  if (/^[a-z]:[\\/]/i.test(t)) return `file:///${t.replace(/\\/g, '/')}`;
  if (!/\s/.test(t)) {
    const host = t.match(/^(\[[0-9a-f:]+\]|[^/:?#]+)(:\d+)?(?=[/?#]|$)/i)?.[1];
    if (host && (host === 'localhost' || /^\[/.test(host) || /^\d+(\.\d+){3}$/.test(host) || /^([\p{L}\d_-]+\.)+\p{L}{2,}$/u.test(host) || /^[\w-]+:\d+/.test(t))) {
      try { return new URL(`${isPrivateHost(host) ? 'http' : 'https'}://${t}`).href; } catch {}
    }
  }
  return searchUrl(t);
}
// Addresses only the owner's own lines may reach: this PC, its network, its files.
export function isPrivateUrl(url) {
  try { const u = new URL(url); return !/^https?:$/.test(u.protocol) || isPrivateHost(u.hostname); } catch { return true; }
}
