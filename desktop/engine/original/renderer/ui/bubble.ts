import type { Answer, Rect } from '../../shared/types';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const GAP = 10; // px between the top of her head and the bubble

/**
 * Her speech bubble: a dark translucent card above her head with a gold headline, one white line
 * and (while asking) the three answer buttons. It follows her smoothly and holds still while the
 * buttons are up so they're easy to click. It always sits above her head, never over her face.
 */
export class Bubble {
  private el: HTMLElement;
  private h: HTMLElement;
  private l: HTMLElement;
  private opts: HTMLElement;
  private pos = { x: 0, y: 0, init: false };
  private onAnswer: ((a: Answer) => void) | null = null;

  constructor(root: HTMLElement) {
    root.innerHTML = `
      <div id="bH"></div>
      <div id="bL"></div>
      <div id="opts" hidden>
        <button class="b" type="button" data-a="done">Done</button>
        <button class="b soft" type="button" data-a="not_yet">Not yet</button>
        <button class="b warn" type="button" data-a="forgot">Forgot completely</button>
      </div>`;
    this.el = root;
    this.h = root.querySelector('#bH')!;
    this.l = root.querySelector('#bL')!;
    this.opts = root.querySelector('#opts')!;
    this.opts.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b && this.onAnswer) this.onAnswer(b.dataset.a as Answer);
    });
    this.el.hidden = true;
  }

  get buttonsShowing() { return !this.opts.hidden; }
  get visible() { return !this.el.hidden; }
  get text() { return { headline: this.h.textContent ?? '', line: this.l.textContent ?? '', buttons: this.buttonsShowing }; }

  say(headline: string, line = '') {
    this.h.textContent = headline;
    this.l.textContent = line;
    this.l.hidden = !line;
    this.el.hidden = false;
  }

  /** Clear the words; the bubble stays only if the buttons are still up. */
  clear() {
    this.h.textContent = '';
    this.l.textContent = '';
    this.el.hidden = this.opts.hidden;
  }

  showButtons(onAnswer: (a: Answer) => void) {
    this.onAnswer = onAnswer;
    this.opts.hidden = false;
    this.el.hidden = false;
  }

  hideButtons() {
    this.onAnswer = null;
    this.opts.hidden = true;
    if (!this.h.textContent && !this.l.textContent) this.el.hidden = true;
  }

  hide() {
    this.hideButtons();
    this.clear();
    this.el.hidden = true;
    this.pos.init = false;
  }

  /** Follow the top of her head (window px). Frozen while the buttons are showing, unless she moved far. */
  follow(headX: number, headTopY: number, dt: number) {
    if (this.el.hidden) return;
    const w = this.el.offsetWidth, h = this.el.offsetHeight;
    const tx = clamp(headX, w / 2 + 16, innerWidth - w / 2 - 16);
    const ty = Math.max(headTopY - GAP, h + 8);
    if (!this.pos.init) { this.pos = { x: tx, y: ty, init: true }; }
    else if (!this.buttonsShowing || Math.abs(tx - this.pos.x) > 60 || Math.abs(ty - this.pos.y) > 60) {
      const k = 1 - Math.exp(-10 * dt);
      this.pos.x = lerp(this.pos.x, tx, k);
      this.pos.y = lerp(this.pos.y, ty, k);
    }
    this.el.style.left = `${Math.round(this.pos.x)}px`;
    this.el.style.top = `${Math.round(this.pos.y)}px`;
  }

  rect(): Rect | null {
    if (this.el.hidden) return null;
    const r = this.el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  }
}
