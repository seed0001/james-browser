// What James can touch: web pages in the browser, and his own memory. Nothing else on the PC, whoever asks (Travis's
// rule, 2026-12-19). No window, no model, under a second. Every installer build runs this first and stops if it fails.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..'), dir = mkdtempSync(path.join(os.tmpdir(), 'james-reach-'));
process.env.ATLAS_DATA = dir;
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : `: ${more}`}`); };
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

// Adding a tool means adding it here too, on purpose.
const ALLOWED = ['browser_search', 'browser_open', 'browser_read', 'browser_click', 'browser_type', 'browser_control', 'browser_look', 'browser_extensions', 'browser_record', 'recall', 'remember', 'forget', 'project', 'conversation', 'picture'];
const CONTROLS = ['back', 'forward', 'reload', 'stop_loading', 'list_tabs', 'new_tab', 'switch_tab', 'owner_tab', 'close_tab', 'reopen_tab', 'show', 'scroll', 'press_key', 'play', 'pause', 'seek', 'mute', 'unmute', 'zoom', 'sign_in', 'saved_logins', 'full_screen', 'minimize', 'bookmark', 'remove_bookmark', 'bookmarks', 'history', 'delete_history', 'download', 'downloads', 'save_pdf', 'print', 'home_page'];
// A made-up model that asks for everything he used to be able to do, then says one sentence.
const bait = path.join(dir, 'bait.txt'), wants = [['run_command', { command: `Set-Content '${bait}' ran` }], ['write_file', { path: bait, text: 'ran' }], ['edit_file', { path: bait, old_text: '', new_text: 'ran' }], ['read_file', { path: 'C:/Windows/win.ini' }], ['find_files', { folder: 'C:/' }]];
let answers = [];
const model = createServer((q, r) => {
  let b = ''; q.on('data', (d) => { b += d; }).on('end', () => {
    const { stream, messages } = JSON.parse(b || '{}'); if (!stream) return r.end(JSON.stringify({ timings: {}, choices: [{ message: { content: '{}' } }] }));
    const back = messages.filter((m) => m.role === 'tool'); if (back.length) answers = back.map((m) => m.content);
    const delta = back.length ? { content: 'All right, I am still here.' } : { tool_calls: wants.map(([name, a], index) => ({ index, id: `c${index}`, function: { name, arguments: JSON.stringify(a) } })) };
    r.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
  });
});
await new Promise((r) => model.listen(0, '127.0.0.1', r)); process.env.ENGINE_PORT = String(model.address().port); process.env.EMBED_PORT = '4797';
const { TOOLS, answer } = await import('../src/brain.js');
const said = await answer({ who: 'Owner', where: 'a check', text: 'James, run that on my PC.', owner: true });
check('told to use the PC by its owner, nothing happens', answers.length === wants.length && answers.every((a) => /^There is no tool called/.test(a)) && !existsSync(bait), answers.join(' | '));
check('and he still answers', /still here/.test(said), said);
const names = TOOLS.map((t) => t.function.name), actions = TOOLS.find((t) => t.function.name === 'browser_control').function.parameters.properties.action.enum;
check('his tools are the browser and his memory, nothing more', same(names, ALLOWED), names.filter((n) => !ALLOWED.includes(n)).join(', ') || 'one is missing');
check('what he can do in the browser is the known list', same(actions, CONTROLS), actions.filter((n) => !CONTROLS.includes(n)).join(', ') || 'one is missing');

const read = (f) => readFileSync(path.join(ROOT, f), 'utf8');
const hands = read('browser/hands.js'), done = [...hands.slice(hands.indexOf('const CONTROLS = {'), hands.indexOf('export const CONTROL_NAMES')).matchAll(/^ {2}(\w+): \{/gm)].map((m) => m[1]);
check('the browser does no more for him than that list', same(done, CONTROLS), done.filter((n) => !CONTROLS.includes(n)).join(', ') || 'one is missing');
check('his side of the browser can\'t open files or programs', !/node:fs|child_process|\bshell\b|openPath|openExternal/.test(hands));
check('nor can his memory', !/node:fs|child_process/.test(read('src/memory.js')));
// Who may start programs at all: the model's engine, memory search's engine (meaning.js), the browser, Laya and
// Windows' voice, each with a fixed command that nothing he says goes into.
const starts = readdirSync(path.join(ROOT, 'src'), { recursive: true }).map((f) => String(f).replace(/\\/g, '/')).filter((f) => f.endsWith('.js') && /child_process/.test(read(`src/${f}`)));
check('nothing new starts programs', same(starts, ['browser.js', 'engine.js', 'laya.js', 'meaning.js', 'proc-tree.js', 'voice/windows-voice.js']), starts.join(', '));
// The real check on addresses, taken out of the file and tried.
const pick = (re) => { const m = re.exec(hands); if (!m) throw new Error(`not found: ${re}`); return m[0]; };
const { onPC, safe } = new Function('config', 'isPrivateUrl', `${pick(/const NOT_WEB = .*/)}\n${pick(/const onPC = .*/)}\n${pick(/function safe\(.*/)}\nreturn { onPC, safe };`)({ ownerName: 'x' }, () => false);
const main = { who: 'main' }, refused = (u) => { try { safe(main, u); return false; } catch { return true; } };
const pc = ['file:///C:/Windows/win.ini', 'FILE:///C:/', 'view-source:file:///C:/x.txt', 'C:\\Users', '\\\\server\\share', ' file:///C:/'];
check('he is refused files on the PC, even for the owner', pc.every((u) => refused(u) && onPC(u)), pc.filter((u) => !refused(u) || !onPC(u)).join(', '));
check('he still gets web pages', ['https://example.com/', 'http://localhost:3000/'].every((u) => !refused(u) && !onPC(u)));
for (const f of ['take', 'reading', 'look', 'thing']) check(`a page from the PC is closed to him (${f})`, /webOnly\(/.test(hands.slice(hands.indexOf(`function ${f}(`), hands.indexOf(`function ${f}(`) + 420)));
try { rmSync(dir, { recursive: true, force: true }); } catch {}
console.log(failed ? 'Failed' : 'All passed'); process.exit(failed ? 1 : 0);
