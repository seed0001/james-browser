import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { app } from 'electron';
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
