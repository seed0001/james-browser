import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { config, DATA_DIR } from '../config.js';
import { log } from '../log.js';
import { createEngine } from './conversation.js';

// His conversation engine: the one in conversation.js, with its settings and what it has learned about each person's way
// of talking kept in data/conversation.json. What it does to the call is put in by index.js (setHooks).

const FILE = path.join(DATA_DIR, 'conversation.json');
let hooks = {};
export const setHooks = (h) => { hooks = h; };
const pass = (name) => (...a) => hooks[name]?.(...a);

export const talk = createEngine({
  names: () => [config.name],
  company: () => Boolean(hooks.company?.()),
  load: () => JSON.parse(readFileSync(FILE, 'utf8')),
  save: (v) => { writeFileSync(`${FILE}.tmp`, JSON.stringify(v, null, 1)); renameSync(`${FILE}.tmp`, FILE); },
  hooks: {
    respond: pass('respond'), wake: pass('wake'), cancel: pass('cancel'), hold: pass('hold'), dropped: pass('dropped'),
    live: (on) => { log('voice', { message: `live conversation switched ${on ? 'on' : 'off'}` }); hooks.live?.(on); },
    log: (what, more) => log(what === 'error' ? 'error' : 'talk', what === 'error' ? { where: 'conversation', ...more } : { what, ...more }),
  },
});
