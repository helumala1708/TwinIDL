import { readFileSync } from 'node:fs';
import path from 'node:path';
import { companionOf, isAvatarRecord, isOriginal, type AvatarRecord } from '../shared/avatarRecord';
import { outfitKey, readPrefs, themeOutfit } from '../shared/outfit';

/**
 * World -> outfit. It lives here, not in a window, so it works from every place a world can be chosen (header, tray, presentation), for the room and
 * the desktop alike, and one after another: however fast worlds are changed, the last one wins.
 */
export class Outfits {
  private queue: Promise<unknown> = Promise.resolve(); private defaults = new Map<string, Record<string, Record<string, string>>>();
  constructor(private root: string, private o: { theme(): string; user(): string | null; doc(k: string): Promise<unknown>; put(k: string, v: unknown): Promise<unknown>; tell(r: AvatarRecord): void }) {}
  private of(base: string) { const d = base === 'masculine' ? 'masculine' : 'neutral'; let x = this.defaults.get(d); if (!x) { x = JSON.parse(readFileSync(path.join(this.root, 'assets', d, 'wardrobe', 'outfits.json'), 'utf8')) as Record<string, Record<string, string>>; this.defaults.set(d, x); } return x; }
  /** Dresses the companion for the world that is current when its turn comes. Only the clothes of the saved record are touched. */
  match(): Promise<void> { const r = this.queue.then(() => this.run()).catch((e) => { console.error('outfit', e); }); this.queue = r; return r; }
  private async run() {
    const u = this.o.user(); if (!u) return;
    const prefs = readPrefs(await this.o.doc('wardrobe')); if (!prefs.dressForTheme) return;
    const a = await this.o.doc('avatar'), rec = companionOf(isAvatarRecord(a) ? a : null), theme = this.o.theme(), outfit = prefs.byTheme[outfitKey(rec, theme)] ?? themeOutfit(rec, theme, this.of(rec.base));
    if (JSON.stringify(outfit) === JSON.stringify(rec.outfit)) return;
    const next = { ...rec, outfit };
    if (this.o.user() !== u) return;      // signed out meanwhile
    await this.o.put('avatar', next); if (!isOriginal(next)) await this.o.put('personal', next);
    this.o.tell(next);
  }
}
