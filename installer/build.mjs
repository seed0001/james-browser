// Makes the installer: npm run installer -> dist/James-Setup-<version>.exe
// Only the files named here go in. No .env, no memory, no passwords, no chat models (only his hearing, Whisper): a person's own things are made on their
// own PC when they first open it. The finished program folder is searched for any of that before the installer is kept.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { build, Platform } from 'electron-builder';
import { RELEASES } from './releases.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..'), PARTS = path.join(HERE, 'parts');

// James may touch web pages and his own memory, nothing else on a person's PC. If that isn't so, nothing is built.
execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'try-reach.mjs')], { stdio: 'inherit', cwd: ROOT });

// The engine and Node, copied into this project once and kept here.
const engine = path.join(PARTS, 'engine'), runtime = path.join(PARTS, 'runtime');
if (!existsSync(path.join(engine, 'llama-server.exe'))) { mkdirSync(engine, { recursive: true }); cpSync(process.env.ENGINE_FROM || path.resolve(ROOT, '..', 'engines', 'llama.cpp-vulkan'), engine, { recursive: true }); }
if (!existsSync(path.join(runtime, 'node.exe'))) {
  const from = process.env.NODE_FROM || 'C:\\Tools\\node-24.22.2';
  mkdirSync(runtime, { recursive: true });
  for (const f of ['node.exe', 'LICENSE']) cpSync(path.join(from, f), path.join(runtime, f));
}

const ear = path.join('Xenova', 'whisper-base.en'), hearing = path.join(PARTS, 'hearing', ear);
if (!existsSync(path.join(hearing, 'config.json'))) cpSync(path.resolve(ROOT, '..', 'models', ear), hearing, { recursive: true });

// Nothing of the person who builds it goes out. Runs on the finished folder, before it is packed.
function look(dir) {
  const mine = dotenv.parse(readFileSync(path.join(ROOT, '.env'), 'utf8'));
  const secret = Object.entries(mine).filter(([k, v]) => v.length >= 8 && /TOKEN|KEY|IDS|VOICE_ID/.test(k));
  const bad = [];
  const walk = (d) => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name), rel = path.relative(dir, p);
      if (f.isDirectory()) { walk(p); continue; }
      if (!rel.startsWith(path.join('resources', 'hearing')) && /^\.env|\.(gguf|onnx|safetensors|db|jsonl|log)$|^(persona\.md|history\.json|vault\.json|session\.bin|control\.json)$/i.test(f.name)) bad.push(`${rel}: shouldn't be in it`);
      if (statSync(p).size > 20e6) continue; // the big program files
      const text = readFileSync(p, 'latin1');
      for (const [k, v] of secret) if (text.includes(v)) bad.push(`${rel}: has the ${k} in it`);
      if (!/node_modules|^resources.hearing/.test(rel) && /travis|C:[\\/]+Bots/i.test(text)) bad.push(`${rel}: has the builder's name or folders in it`);
    }
  };
  walk(dir);
  if (bad.length) throw new Error(`not packed:\n${bad.slice(0, 30).join('\n')}`);
  console.log('nothing personal in it');
}

// --version=0.2.1 --out=dist-next: another version beside the real one, for trying an update (scripts/try-setup.ps1).
const told = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const version = told('version'), out = /^dist[\w-]*$/.test(told('out') ?? '') ? told('out') : 'dist';
rmSync(path.join(ROOT, out), { recursive: true, force: true });
await build({
  projectDir: ROOT,
  targets: Platform.WINDOWS.createTarget(process.argv.includes('--folder') ? 'dir' : 'nsis'),
  publish: 'never',
  config: {
    appId: 'com.jamesbrowser.app', productName: 'James', copyright: 'James',
    extraMetadata: { name: 'james', main: 'browser/main.js', description: 'Assisted web browser', ...(version && { version }) },
    directories: { output: out, buildResources: 'installer' },
    publish: RELEASES, // where installed copies look for new versions; never change it, or the copies out there stop finding them
    asar: false, // his mind runs in its own Node, which reads plain files
    npmRebuild: false,
    files: ['browser/**/*', '!browser/ui/make-icon.py', 'src/**/*', '!src/search.js', 'tools/laya/questions.json', 'persona.default.md', 'package.json',
      '!**/node_modules/onnxruntime-web/**/*', '!**/node_modules/onnxruntime-node/bin/napi-v*/{darwin,linux}/**/*', '!**/node_modules/onnxruntime-node/bin/napi-v*/win32/arm64/**/*','!**/node_modules/**/*.{map,md,ts,mts,cts}'],
    extraResources: [{ from: 'installer/parts/engine', to: 'engine' }, { from: 'installer/parts/runtime', to: 'runtime' }, { from: 'installer/parts/hearing', to: 'hearing' }],
    electronLanguages: ['en-US'],
    afterPack: ({ appOutDir }) => look(appOutDir),
    win: { icon: 'browser/ui/icon.png', executableName: 'James' },
    nsis: {
      oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, deleteAppDataOnUninstall: false, include: 'installer/installer.nsh',
      createDesktopShortcut: true, createStartMenuShortcut: true, shortcutName: 'James', uninstallDisplayName: 'James', artifactName: 'James-Setup-${version}.${ext}',
    },
  },
});
