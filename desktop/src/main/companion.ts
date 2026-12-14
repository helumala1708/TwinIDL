import { BrowserWindow, screen } from 'electron';
import { ClickThrough } from '../../engine/original/main/clickthrough';
import type { Rect } from '../../engine/original/shared/types';
import type { PlatformCommand } from '../shared/brain';
import type { Notice } from '../shared/items';
import type { Profile } from '../shared/profile';

/** How long she stays loaded after leaving, so a second reminder is quick. Then everything is given back. */
const KEEP = Number(process.env.KP_KEEP_MS ?? 45000);
/**
 * Desktop mode: the original's window (the whole work area, transparent, never focused) with the original's click-through: the mouse is hers only
 * over her body, her buttons and cards. If the page stops reporting, nothing catches the mouse at all.
 */
export class CompanionWindow {
  win: BrowserWindow | null = null; notices: Notice[] = []; hiddenForFullscreen = false; scene = 'hidden'; rects: Rect[] = [];
  private clicks: ClickThrough | null = null; private ready = false; private queue: PlatformCommand[] = []; private beat = 0; private dog: ReturnType<typeof setInterval> | null = null; private keep: ReturnType<typeof setTimeout> | null = null; private wanted = false;
  constructor(private o: { create(opts: Electron.BrowserWindowConstructorOptions): BrowserWindow; profile(): Profile | null; moved(x: number): void; changed(): void }) {}
  /** True while she, or a card of hers, is really on the screen. */
  get visible() { return !!this.win && this.win.isVisible(); }
  open() {
    if (this.keep) { clearTimeout(this.keep); this.keep = null; }
    if (this.win) return this.win;
    const w = this.o.create({ ...screen.getPrimaryDisplay().workArea, show: false, transparent: true, frame: false, resizable: false, movable: false, maximizable: false, fullscreenable: false, hasShadow: false, skipTaskbar: true, focusable: false, backgroundColor: '#00000000' });
    this.win = w; this.ready = false; this.scene = 'hidden'; this.rects = [];
    this.clicks = new ClickThrough(w);
    w.on('closed', () => { if (this.win === w) this.forget(); });
    this.beat = Date.now();
    this.dog = setInterval(() => { if (Date.now() - this.beat > 1500) { this.rects = []; this.clicks?.setRects([]); } }, 400);
    this.apply(); this.o.changed();
    return w;
  }
  /** She is on the desktop, or on her way there. */
  coming = false;
  send(c: PlatformCommand) { if (c.type === 'show' || c.type === 'arrive') { this.coming = true; this.o.changed(); } this.open(); if (!this.ready) this.queue.push(c); else this.win!.webContents.send('command', c); }
  sceneReady() { this.ready = true; this.queue.splice(0).forEach((c) => this.win?.webContents.send('command', c)); this.cards(); }
  /** The Director says when there is something to see; the original hides the window otherwise. */
  show(on: boolean) { this.wanted = on; this.sync(); if (!on) this.rest(); }
  cards() { this.sync(); }
  private sync() {
    const w = this.win; if (!w || w.isDestroyed()) return;
    const on = (this.wanted || this.notices.some((n) => n.level < 2)) && !this.hiddenForFullscreen;
    if (on) { if (!w.isVisible()) w.showInactive(); this.clicks?.start(); } else { this.clicks?.stop(); if (w.isVisible()) { w.hide(); this.rest(); } }
    this.o.changed();
  }
  private rest() { if (this.keep) clearTimeout(this.keep); this.keep = setTimeout(() => { if (!this.visible && this.scene === 'hidden') this.hide(); }, KEEP); }
  apply() {
    const p = this.o.profile(), w = this.win; if (!w || w.isDestroyed()) return;
    w.setContentProtection(!!p?.privacy.hideFromScreenShare);
    w.setAlwaysOnTop(p?.desktop.alwaysOnTop !== false, 'floating');      // above windows, but never over a fullscreen program
  }
  hitRects(r: Rect[]) { this.beat = Date.now(); this.rects = r; this.clicks?.setRects(r); }
  setScene(s: string) { this.scene = s; this.coming = s !== 'hidden'; if (s === 'hidden') this.rest(); }
  setFullscreenHidden(on: boolean) { if (on === this.hiddenForFullscreen) return; this.hiddenForFullscreen = on; this.sync(); }
  private forget() { this.coming = false; this.win = null; this.clicks?.stop(); this.clicks = null; this.ready = false; this.queue = []; this.rects = []; this.wanted = false; this.scene = 'hidden'; if (this.dog) clearInterval(this.dog); this.dog = null; if (this.keep) clearTimeout(this.keep); this.keep = null; this.o.changed(); }
  hide() { const w = this.win; this.notices = []; this.forget(); if (w && !w.isDestroyed()) w.destroy(); }
}
