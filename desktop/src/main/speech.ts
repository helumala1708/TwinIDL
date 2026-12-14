import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type Heard = { ok: true; text: string; confidence: number } | { ok: false; error: string };
/** Runs the one-shot local recogniser. The recording goes through a pipe and is never written to disk. */
export function recognise(root: string, pcm: Uint8Array): Promise<Heard> {
  const py = path.join(root, '.venv', 'Scripts', 'python.exe');
  if (!existsSync(py)) return Promise.resolve({ ok: false, error: 'Speech recognition is not installed (see README).' });
  return new Promise((resolve) => {
    const p = spawn(py, ['-B', path.join(root, 'backend', 'stt.py')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '';
    const end = (r: Heard) => { clearTimeout(t); resolve(r); };
    const t = setTimeout(() => { p.kill(); end({ ok: false, error: 'That took too long.' }); }, 40_000);      // only the process started here
    p.stdout.setEncoding('utf8').on('data', (d: string) => { out += d; });
    p.stdin.on('error', () => undefined);
    p.on('error', () => end({ ok: false, error: 'Speech recognition could not start.' }));
    p.on('close', () => { try { end(JSON.parse(out.slice(out.lastIndexOf('@@RESULT@@') + 10)) as Heard); } catch { end({ ok: false, error: 'Speech recognition stopped unexpectedly.' }); } });
    p.stdin.end(Buffer.from(pcm));
  });
}

/** The same recogniser, listening along while the user speaks: started when the microphone opens, so its model is loaded before the first word ends. */
export class Listener {
  private p: ReturnType<typeof spawn> | null = null; private out = ''; private bytes = 0;
  constructor(private root: string) {}
  private spare: ReturnType<typeof spawn> | null = null;
  private open() {
    const py = path.join(this.root, '.venv', 'Scripts', 'python.exe'); if (!existsSync(py)) return null;
    const p = spawn(py, ['-B', path.join(this.root, 'backend', 'stt.py')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    p.stdin!.on('error', () => undefined); p.on('error', () => undefined); p.on('exit', () => { if (this.spare === p) this.spare = null; });
    return p;
  }
  /** One recogniser with its model loaded, deaf until the microphone is opened. Only if the user allowed the microphone and there is memory for it. */
  ready() { if (!this.spare && !this.p && os.freemem() > 650 * 1048576) this.spare = this.open(); }
  rest() { this.spare?.stdin?.end(); this.spare = null; }
  start() {
    this.cancel();
    const p = this.spare ?? this.open(); this.spare = null; if (!p) return;
    this.p = p; this.out = ''; this.bytes = 0;
    p.stdout!.setEncoding('utf8').on('data', (d: string) => { if (this.p === p) this.out += d; });
    setTimeout(() => { if (this.p === p) this.cancel(); }, 90_000);      // never left listening
  }
  feed(b: Uint8Array) { if (this.p && (this.bytes += b.length) < 2_000_000) this.p.stdin!.write(Buffer.from(b)); }
  end(): Promise<Heard> {
    const p = this.p; if (!p) return Promise.resolve({ ok: false, error: 'Speech recognition could not start.' });
    return new Promise((resolve) => {
      const done = () => { clearTimeout(t); if (this.p === p) this.p = null; try { resolve(JSON.parse(this.out.slice(this.out.lastIndexOf('@@RESULT@@') + 10)) as Heard); } catch { resolve({ ok: false, error: 'Speech recognition stopped unexpectedly.' }); } };
      const t = setTimeout(() => { p.kill(); done(); }, 40_000);      // only the process started here
      p.once('close', done); p.stdin!.end();
    });
  }
  /** Its input ends, and it goes by itself. */
  cancel() { const p = this.p; this.p = null; p?.stdin?.end(); }
}
