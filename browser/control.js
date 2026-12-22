import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { DATA_DIR } from '../src/config.js';
import { CONTROL } from './data.js';
import { use } from './hands.js';

// James's way in: this PC only, on a port picked at each start, and only with the key written to
// data/browser/control.json (a web page can reach 127.0.0.1, so the port alone isn't enough).

const key = randomBytes(24).toString('hex');
const same = (a) => { const x = Buffer.from(String(a ?? '')), y = Buffer.from(key); return x.length === y.length && timingSafeEqual(x, y); };

export function start() {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const end = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
      // One of his pictures (src/pictures.js), for the tab that shows it. A tab can't send the key, so the name is the
      // key here: each ends in 16 random characters. Only that folder, only a picture's name, never a path.
      const pic = req.method === 'GET' && /^\/picture\/(\d+-[0-9a-f]{16}\.(png|jpg|webp|gif))$/.exec(req.url ?? '');
      if (pic) {
        try { const b = readFileSync(path.join(DATA_DIR, 'pictures', pic[1])); res.writeHead(200, { 'Content-Type': `image/${pic[2] === 'jpg' ? 'jpeg' : pic[2]}`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(b); } catch { res.writeHead(404); res.end(); }
        return;
      }
      if (!same(req.headers['x-key']) || req.headers.origin) return end(403, { error: 'no' });
      if (req.method === 'GET') return end(200, { ok: true });
      let text = '';
      req.setEncoding('utf8').on('data', (d) => { text += d; });
      req.on('end', async () => {
        const gone = new AbortController();
        res.on('close', () => gone.abort()); // he was told to stop
        try { const { tool, args, owner } = JSON.parse(text); end(200, await use(tool, args ?? {}, { owner: owner === true, signal: gone.signal })); } catch (err) { end(200, { error: err.message }); }
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => { writeFileSync(CONTROL, JSON.stringify({ port: server.address().port, key, pid: process.pid })); resolve(); });
    app.on('quit', () => { try { rmSync(CONTROL, { force: true }); } catch {} });
  });
}
