import { Bubble } from '../../../engine/original/renderer/ui/bubble';

const TASK = [{ id: 'done', label: 'Done' }, { id: 'not_yet', label: 'Not yet' }, { id: 'forgot', label: 'Forgot completely' }];
/** The original bubble. Meetings and messages bring their own answers; tasks keep the original three. */
export class LifeBubble extends (Bubble as unknown as { new (root: HTMLElement): any }) {
  constructor(root: HTMLElement) { super(root); }
  /** While set, words appear as they are heard, and until then only that she is about to speak. */
  paced = false; private whole = '';
  say(h: string, l = '') { if (!this.paced) { this.whole = ''; super.say(h, l); return; } this.whole = l; super.say(h, '\u2026'); (this.l as HTMLElement).dataset.waiting = '1'; }
  /** Shows the words heard so far; returns them. */
  progress(p: number): string {
    const w = this.whole; if (!w) return '';
    let n = p >= 1 ? w.length : Math.floor(w.length * p); while (n < w.length && n > 0 && /\S/.test(w[n]!)) n++;      // whole words
    const s = w.slice(0, n), el = this.l as HTMLElement;
    if (s) { delete el.dataset.waiting; if (el.textContent !== s) el.textContent = s; }
    if (p >= 1) this.whole = '';
    return s;
  }
  use(a: { id: string; label: string }[] | null) {
    const opts = this.opts as HTMLElement; opts.textContent = '';
    (a ?? TASK).forEach((x, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = i === 0 ? 'b' : i === 1 ? 'b soft' : a ? 'b soft' : 'b warn'; b.dataset.a = x.id; b.textContent = x.label; opts.append(b); });
  }
}
