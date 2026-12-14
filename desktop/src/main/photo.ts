import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { PhotoResult } from '../shared/ipc';

const MAX = 25_000_000;
let busy = false;

/** Runs the one-shot Python worker. The photograph goes through a pipe and is never written to disk. */
export function analysePhoto(root: string, bytes: Uint8Array, base: 'feminine' | 'masculine'): Promise<PhotoResult> {
  const py = path.join(root, '.venv', 'Scripts', 'python.exe');
  if (!existsSync(py)) return Promise.resolve({ ok: false, error: 'The photo analysis environment is not installed (see README).' });
  if (bytes.byteLength > MAX) return Promise.resolve({ ok: false, error: 'The photograph is larger than 25 MB.' });
  if (busy) return Promise.resolve({ ok: false, error: 'Another photograph is still being analysed.' });
  busy = true;
  return new Promise<PhotoResult>((resolve) => {
    const p = spawn(py, ['-B', path.join(root, 'backend', 'worker.py'), base], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '', done = false;
    const finish = (r: PhotoResult) => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    const timer = setTimeout(() => { p.kill(); finish({ ok: false, error: 'The analysis took too long.' }); }, 90_000);
    p.stdout.setEncoding('utf8').on('data', (d: string) => { out += d; });
    p.stdin.on('error', () => { /* worker exited early; 'close' reports it */ });
    p.on('error', () => finish({ ok: false, error: 'The photo analysis could not start.' }));
    p.on('close', () => {
      const i = out.lastIndexOf('@@RESULT@@');
      try { finish(JSON.parse(out.slice(i + 10)) as PhotoResult); } catch { finish({ ok: false, error: 'The photo analysis stopped unexpectedly.' }); }
    });
    p.stdin.end(Buffer.from(bytes));
  }).finally(() => { busy = false; });
}
