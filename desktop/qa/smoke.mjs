// Builds into dist-qa and drives that copy, leaving a running app untouched. The app ends itself (see SMOKE_LIMIT in main.ts).
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';
import { existsSync } from 'node:fs';
import { enoughMemory } from './guard.mjs';

if (existsSync('../phase2-output/STOP')) { console.log('NOT STARTED: phase2-output/STOP exists'); process.exit(4); }
const t = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit', '-p', '.'], { stdio: 'inherit' });
if (t.status) { console.log('NOT STARTED: the code does not compile'); process.exit(t.status); }
if (!enoughMemory(Number(process.env.KP_NEED_MB ?? 1100))) process.exit(3);
const env = { ...process.env, KP_OUT: 'dist-qa' };
const b = spawnSync(process.execPath, ['build.mjs'], { stdio: 'inherit', env });
if (b.status) process.exit(b.status);
const p = spawn(electron, ['dist-qa/main/main.cjs', '--smoke'], { stdio: ['ignore', 'pipe', 'inherit'], env });
console.log(`started Electron test, PID ${p.pid}`);
let alive = false;
p.stdout.on('data', (d) => { alive = true; process.stdout.write(d); });
// Only this launcher's own child, through its own handle, and only if it never came to life.
setTimeout(() => { if (!alive) { console.log(`PID ${p.pid} never started, closing it`); p.kill(); } }, 45000).unref();
p.on('exit', (code) => { console.log(`PID ${p.pid} ended by itself, code ${code}`); process.exit(code ?? 1); });
