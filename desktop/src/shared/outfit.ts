import { isOriginal, type AvatarRecord, type Base } from './avatarRecord.ts';
import type { ThemeId } from './theme';

export type Outfit = AvatarRecord['outfit'];
export interface Favourite { id: string; name: string; base: Base; outfit: Outfit }
/** Per profile. What is worn now lives in the avatar record. */
export interface WardrobePrefs { version: 1 | 2; favourites: Favourite[]; dressForTheme: boolean; byTheme: Partial<Record<string, Outfit>> }
export const EMPTY_WARDROBE: WardrobePrefs = { version: 2, favourites: [], dressForTheme: true, byTheme: {} };
/** Before version 2 the setting was off from the start, so an old "off" is not a choice anybody made. */
export const readPrefs = (p: unknown): WardrobePrefs => { const w = p as WardrobePrefs | null; return !w || !Array.isArray(w.favourites) ? structuredClone(EMPTY_WARDROBE) : w.version === 2 ? w : { ...w, version: 2, dressForTheme: true }; };
/** Each kind of companion has its own outfit in each world. */
export const outfitKey = (r: AvatarRecord, theme: string) => `${isOriginal(r) ? 'kannamma' : r.base}:${theme}`;
/** What a world suggests. In Bloom the original Kannamma is simply herself. */
export const themeOutfit = (r: AvatarRecord, theme: string, defaults: Record<string, Record<string, string>>): Outfit => isOriginal(r) && theme === 'bloom' ? {} : normalise(Object.fromEntries(Object.entries(defaults[theme] ?? {}).map(([s, id]) => [s, { id }])));

/** One complete outfit of a world's collection (assets/<base>/wardrobe/collections.json). */
export interface Look { id: string; name: string; outfit: Record<string, string> }
export const lookOutfit = (l: Look): Outfit => normalise(Object.fromEntries(Object.entries(l.outfit).map(([s, id]) => [s, { id }])));
/** Her own clothes are the original's way of wearing nothing else. */
export const isWorn = (l: Look, worn: Outfit) => { const a = lookOutfit(l), k = Object.keys(a); return k.length === Object.keys(worn).length && k.every((s) => worn[s]?.id === a[s]!.id); };
export const SLOTS: { id: string; label: string; required?: boolean }[] = [
  { id: 'full', label: 'Dresses' }, { id: 'top', label: 'Tops', required: true }, { id: 'outer', label: 'Jackets and knitwear' }, { id: 'bottom', label: 'Bottoms', required: true }, { id: 'legwear', label: 'Stockings' },
  { id: 'footwear', label: 'Shoes' }, { id: 'neck', label: 'Necklaces' }, { id: 'ears', label: 'Earrings' }, { id: 'wrist', label: 'Wrist' },
];
export const BASIC: Outfit = { top: { id: 'basic-tee' }, bottom: { id: 'basic-jeans' }, footwear: { id: 'basic-sneakers' } };

/** A dress replaces top and bottom; without a dress both are always worn. */
export function normalise(o: Outfit): Outfit {
  const r = { ...o };
  if (r.full) { delete r.top; delete r.bottom; } else { r.top ??= BASIC.top!; r.bottom ??= BASIC.bottom!; }
  return r;
}
export function wear(o: Outfit, slot: string, id: string | null): Outfit {
  const r = { ...o };
  if (!id) { if (slot === 'full' || !SLOTS.find((s) => s.id === slot)?.required) delete r[slot]; return normalise(r); }
  if ((slot === 'top' || slot === 'bottom') && r.full) delete r.full;
  r[slot] = { id };
  return normalise(r);
}
export const favouriteKey = (base: Base, theme: ThemeId) => `${base}:${theme}`;
