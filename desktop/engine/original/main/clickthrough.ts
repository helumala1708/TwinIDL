import { BrowserWindow, screen } from 'electron';
import type { Rect } from '../shared/types';

const POLL_MS = 33;

/**
 * Keeps the window click-through except over her body, her bubble and its buttons.
 * While she is visible, the cursor is polled ~30×/s: inside a hit rect the window takes the mouse,
 * everywhere else clicks fall through to the app underneath. The same cursor feed drives her eyes.
 */
export class ClickThrough {
  private rects: Rect[] = [];
  private timer: NodeJS.Timeout | null = null;
  private catching = false;

  constructor(private win: BrowserWindow) {
    win.setIgnoreMouseEvents(true, { forward: true });
  }

  setRects(rects: Rect[]) { this.rects = rects; }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), POLL_MS);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.setCatching(false);
  }

  private tick() {
    if (this.win.isDestroyed()) return this.stop();
    const c = screen.getCursorScreenPoint();
    const b = this.win.getBounds();
    const p = { x: c.x - b.x, y: c.y - b.y };
    this.win.webContents.send('cursor', p);
    this.setCatching(this.rects.some((r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h));
  }

  private setCatching(on: boolean) {
    if (on === this.catching) return;
    this.catching = on;
    if (on) this.win.setIgnoreMouseEvents(false);
    else this.win.setIgnoreMouseEvents(true, { forward: true });
  }
}
