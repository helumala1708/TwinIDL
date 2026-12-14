import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export interface CameraEvent { event: 'on' | 'off' | 'wave' | 'dismiss' | 'back' | 'away' | 'seen' | 'error' | 'frame'; text?: string; message?: string }
/** The camera exists only while this worker runs. Turning it off closes its input; if it has not left within a second, this very process, held by its own handle, is ended. */
export class Camera {
  private p: ChildProcess | null = null;
  state: 'off' | 'starting' | 'on' = 'off';
  private waiting: ((s: string | null) => void)[] = [];
  constructor(private root: string, private emit: (e: CameraEvent) => void, private changed: () => void) {}
  get pid() { return this.p?.pid ?? null; }
  start(o: { gestures: boolean; presence: boolean; dismiss: string; preview?: boolean }, video?: string) {
    if (this.p) return;
    const py = path.join(this.root, '.venv', 'Scripts', 'python.exe');
    if (!existsSync(py)) { this.emit({ event: 'error', message: 'The camera worker is not installed (see README).' }); return; }
    const p = spawn(py, ['-B', path.join(this.root, 'backend', 'camera.py'), JSON.stringify(o), ...(video ? [video] : [])], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.p = p; this.state = 'starting'; this.changed();
    let buf = '';
    p.stdout!.setEncoding('utf8').on('data', (d: string) => {
      buf += d;
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const l = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!l.startsWith('@@')) continue;
        let e: CameraEvent; try { e = JSON.parse(l.slice(2)) as CameraEvent; } catch { continue; }
        if (this.p !== p) continue;                    // nothing from a camera that has been switched off
        if (e.event === 'on') { this.state = 'on'; this.changed(); }
        if (e.event === 'seen') { const w = this.waiting; this.waiting = []; w.forEach((f) => f(e.text ?? null)); }
        this.emit(e);
      }
    });
    p.stdin!.on('error', () => undefined);
    const gone = () => { if (this.p === p) { this.p = null; this.state = 'off'; const w = this.waiting; this.waiting = []; w.forEach((f) => f(null)); this.changed(); } };
    p.on('exit', gone); p.on('error', gone);
  }
  look(): Promise<string | null> { if (!this.p || this.state !== 'on') return Promise.resolve(null); return new Promise((r) => { this.waiting.push(r); this.p!.stdin!.write('{"cmd":"look"}\n'); setTimeout(() => r(null), 8000); }); }
  stop() {
    const p = this.p;
    if (!p) return;
    this.p = null; this.state = 'off';
    const w = this.waiting; this.waiting = []; w.forEach((f) => f(null));
    p.stdin?.end();
    setTimeout(() => { if (p.exitCode === null) p.kill(); }, 1000);
    this.changed();
  }
}
