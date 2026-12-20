// Puts a new version out to everybody who has James installed: release.bat, or npm run release [-- 0.3.0] [-- "what's new"]
// It takes the next number (or the one given), builds the installer, and puts it on the releases page. Installed copies
// find it within a few hours. Nothing is visible to anyone until every file is up; if anything fails, nothing goes out.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { RELEASES } from './releases.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), REPO = `${RELEASES.owner}/${RELEASES.repo}`;
const args = process.argv.slice(2), sure = args.includes('--yes'), built = args.includes('--built'); // --built: what's in dist now, as it is
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tryGh = (...a) => { const r = spawnSync('gh', a, { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; };
const parts = (v) => v.split('.').map(Number), newer = (a, b) => { const [x, y] = [parts(a), parts(b)]; const i = x.findIndex((n, k) => n !== y[k]); return i >= 0 && x[i] > y[i]; };
const FILE = path.join(ROOT, 'package.json'), LOCK = path.join(ROOT, 'package-lock.json');
const was = JSON.parse(readFileSync(FILE, 'utf8')).version;

if (tryGh('repo', 'view', REPO, '--json', 'name') === null) throw new Error(`the releases page (github.com/${REPO}) isn't there, or this PC isn't signed in to GitHub`);
const out = tryGh('release', 'view', '--repo', REPO, '--json', 'tagName', '-q', '.tagName')?.replace(/^v/, '') ?? '0.0.0';
const given = args.find((a) => /^\d+\.\d+\.\d+$/.test(a)), next = given ?? (newer(was, out) ? was : out.replace(/\d+$/, (n) => Number(n) + 1));
if (!newer(next, out)) throw new Error(`version ${next} isn't newer than ${out}, which people already have`);
const notes = args.find((a) => !a.startsWith('--') && a !== given) ?? `James ${next}`;

if (!sure) {
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const said = await ask.question(`\nThis puts James ${next} out to everybody who has it installed (they have ${out === '0.0.0' ? 'nothing yet' : out}).\nType yes to go on: `);
  ask.close();
  if (said.trim().toLowerCase() !== 'yes') { console.log('Nothing was put out.'); process.exit(0); }
}

const number = (v) => { for (const f of [FILE, LOCK]) { if (!existsSync(f)) continue; const j = JSON.parse(readFileSync(f, 'utf8')); j.version = v; if (j.packages?.['']) j.packages[''].version = v; writeFileSync(f, `${JSON.stringify(j, null, 2)}\n`); } };
if (next !== was) number(next);
try {
  if (!built) execFileSync(process.execPath, [path.join(ROOT, 'installer', 'build.mjs')], { stdio: 'inherit', cwd: ROOT });
  const files = [`James-Setup-${next}.exe`, `James-Setup-${next}.exe.blockmap`, 'latest.yml'].map((f) => path.join(ROOT, 'dist', f));
  for (const f of files) if (!existsSync(f)) throw new Error(`${f} wasn't made`);
  if (!readFileSync(files[2], 'utf8').startsWith(`version: ${next}`)) throw new Error('latest.yml is for another version');
  console.log(`Putting ${next} up...`);
  gh('release', 'create', `v${next}`, ...files, '--repo', REPO, '--title', `James ${next}`, '--notes', notes, '--draft');
  gh('release', 'edit', `v${next}`, '--repo', REPO, '--draft=false', '--latest');
  console.log(`James ${next} is out: https://github.com/${REPO}/releases/latest`);
} catch (err) { if (next !== was) number(was); console.error(`\nNot put out: ${err.stderr || err.message}`); process.exit(1); }
