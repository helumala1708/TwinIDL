import { useEffect, useMemo, useState } from 'react';
import type { AvatarRecord } from '../../shared/avatarRecord';
import { EMPTY_WARDROBE, isWorn, lookOutfit, normalise, outfitKey, readPrefs, SLOTS, wear, type Look, type Outfit, type WardrobePrefs } from '../../shared/outfit';
import { THEMES, type ThemeId } from '../../shared/theme';
import type { CatalogueItem } from '../avatar/wardrobe';
import { useWorld } from '../WorldView';

/** Every item shown here is a real garment; the picture is a render of it and the companion in the room wears it at once. */
export function Wardrobe({ themeId, record, onChange }: { themeId: ThemeId; record: AvatarRecord | null; onChange(r: AvatarRecord): void }) {
  const world = useWorld();
  const [items, setItems] = useState<CatalogueItem[]>([]), [defaults, setDefaults] = useState<Record<string, Outfit>>({}), [prefs, setPrefs] = useState<WardrobePrefs>(EMPTY_WARDROBE), [all, setAll] = useState(false), [slot, setSlot] = useState('top'), [tab, setTab] = useState<'looks' | 'pieces'>('looks'), [looks, setLooks] = useState<Record<string, Look[]>>({}), [note, setNote] = useState(''), [name, setName] = useState('');
  const base = record?.base, dir = base === 'masculine' ? 'masculine' : 'neutral';
  useEffect(() => { void window.kannamma.loadPrefs('wardrobe').then((p) => setPrefs(readPrefs(p))); }, []);
  useEffect(() => {
    if (!base) return;
    let live = true;
    void fetch(`avatar/${dir}/wardrobe/outfits.json`).then((r) => r.json()).then((o: Record<string, Record<string, string>>) => { if (live) setDefaults(Object.fromEntries(Object.entries(o).map(([t, x]) => [t, normalise(Object.fromEntries(Object.entries(x).map(([s, id]) => [s, { id }])))]))); });
    void fetch(`avatar/${dir}/wardrobe/collections.json`).then((r) => r.ok ? r.json() : {}).then((l: Record<string, Look[]>) => { if (live) setLooks(l); });
    const load = () => world?.actor?.avatar.base === base ? world.actor.avatar.catalogue().then((c) => { if (live) setItems(c); }) : undefined;
    const t = setInterval(() => { if (world?.actor?.avatar.base === base) { clearInterval(t); void load(); } }, 200);
    return () => { live = false; clearInterval(t); };
  }, [base, world]);
  const worn: Outfit = useMemo(() => record && Object.keys(record.outfit).length ? record.outfit : base === 'feminine' ? (defaults.bloom ?? {}) : normalise({}), [record, defaults, base]);
  if (!record || !base) return <p>Create your avatar first; the wardrobe is fitted to it.</p>;
  const key = outfitKey(record, themeId), suggested: Outfit = record.provider === 'kannamma' && themeId === 'bloom' ? {} : defaults[themeId] ?? {};
  // what is chosen by hand in a world is what is worn there the next time
  const put = (o: Outfit, remember = true) => { const r = { ...record, outfit: Object.keys(o).length ? normalise(o) : {} }; if (remember && prefs.dressForTheme) { const p = { ...prefs, byTheme: { ...prefs.byTheme, [key]: r.outfit } }; setPrefs(p); void window.kannamma.savePrefs('wardrobe', p); } onChange(r); void window.kannamma.saveAvatar(r).catch(() => setNote('The outfit could not be saved.')); };
  const store = (p: WardrobePrefs, msg: string) => { setPrefs(p); void window.kannamma.savePrefs('wardrobe', p).then(() => setNote(msg)).catch(() => setNote('That could not be saved.')); };
  const fits = (i: CatalogueItem) => all || !i.themes || i.themes.includes(themeId) || (i.id.startsWith('classic') && themeId === 'bloom') || worn[i.slot]?.id === i.id;
  const slots = SLOTS.filter((s) => items.some((i) => i.slot === s.id));
  const here = items.filter((i) => i.slot === slot && (fits(i) && !(i.id.startsWith('classic') && !all && themeId !== 'bloom' && worn[i.slot]?.id !== i.id)));
  const cur = worn[slot], curItem = items.find((i) => i.id === cur?.id);
  const mine = prefs.favourites.filter((f) => f.base === base);
  const mineLook = (l: Look): Outfit => record.provider === 'kannamma' && l.id === 'bloom-1' ? {} : lookOutfit(l);
  return <div className="wardrobe">
    <h2 className="collection">{THEMES[themeId].label.toUpperCase()} COLLECTION <small>Choose your look.</small></h2>
    <div className="row" role="tablist" aria-label="Wardrobe"><button role="tab" className="chip" data-tab="looks" aria-selected={tab === 'looks'} aria-pressed={tab === 'looks'} onClick={() => setTab('looks')}>Outfits</button><button role="tab" className="chip" data-tab="pieces" aria-selected={tab === 'pieces'} aria-pressed={tab === 'pieces'} onClick={() => setTab('pieces')}>Single pieces and colours</button></div>
    <div className="looks" hidden={tab !== 'looks'}>{(looks[themeId] ?? []).map((l) => <button key={l.id} data-look={l.id} aria-pressed={isWorn(l, worn)} onClick={() => { put(mineLook(l)); setNote(`Wearing “${l.name}”.`); }}><img src={`looks/${base}-${l.id}.jpg`} alt="" loading="lazy" /><span>{l.name}</span></button>)}</div>
    <div hidden={tab !== 'pieces'}>
    <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show garments from every theme</label>
    <div className="row" role="tablist" aria-label="Kind">{slots.map((s) => <button key={s.id} role="tab" className="chip" data-slot={s.id} aria-selected={s.id === slot} aria-pressed={s.id === slot} onClick={() => setSlot(s.id)}>{s.label}</button>)}</div>
    <div className="garments">{here.map((i) => <button key={i.id} data-item={i.id} aria-pressed={cur?.id === i.id} onClick={() => put(wear(worn, i.slot, i.id))}><img src={`thumbs/${base}-${i.id}.jpg`} alt="" loading="lazy" /><span>{i.label}</span></button>)}
      {!here.length && <p className="status">This theme has none. Show garments from every theme to see more.</p>}</div>
    {cur && !SLOTS.find((s) => s.id === slot)?.required && <button onClick={() => put(wear(worn, slot, null))}>Take it off</button>}
    {!!curItem?.colors.length && <div className="row">{curItem.colors.map((c) => <label key={c.name}><input type="color" data-part={c.name} value={cur?.colors?.[c.name] ?? c.color} onChange={(e) => put({ ...worn, [slot]: { id: cur!.id, colors: { ...cur!.colors, [c.name]: e.target.value } } })} /> {c.name}</label>)}
      <button onClick={() => put({ ...worn, [slot]: { id: cur!.id } })}>Original colours</button></div>}
    </div>
    <label className="check"><input id="auto-outfit" type="checkbox" checked={prefs.dressForTheme} onChange={(e) => { const on = e.target.checked, p = { ...prefs, dressForTheme: on }; setPrefs(p); void window.kannamma.savePrefs('wardrobe', p).then(() => on ? window.kannamma.matchOutfit() : true).then(() => setNote(on ? 'The outfit follows the world.' : 'The outfit stays the same in every world.')).catch(() => setNote('That could not be saved.')); }} /> Automatically match outfits to my world</label>
    <div className="row"><button className="primary" id="wear-theme" onClick={() => { put(prefs.byTheme[key] ?? suggested, false); setNote(`Wearing the ${THEMES[themeId].label} outfit.`); }}>Wear the {THEMES[themeId].label} outfit</button><button id="theme-defaults" onClick={() => { const b = { ...prefs.byTheme }; delete b[key]; store({ ...prefs, byTheme: b }, `Wearing the ${THEMES[themeId].label} outfit.`); put(suggested, false); }}>Reset to theme outfit</button></div>
    <h2>Favourites</h2>
    <form className="row" onSubmit={(e) => { e.preventDefault(); const n = name.trim().slice(0, 40); if (!n) return; store({ ...prefs, favourites: [...prefs.favourites.filter((f) => !(f.base === base && f.name === n)), { id: `${Date.now()}`, name: n, base, outfit: worn }].slice(-40) }, `Saved as “${n}”.`); setName(''); }}>
      <input id="fav-name" value={name} maxLength={40} placeholder="Name this outfit" onChange={(e) => setName(e.target.value)} /><button id="fav-save" disabled={!name.trim()}>Save outfit</button></form>
    <ul className="plain">{mine.map((f) => <li key={f.id}><button data-fav={f.name} onClick={() => put(f.outfit)}>{f.name}</button><button aria-label={`Delete ${f.name}`} onClick={() => store({ ...prefs, favourites: prefs.favourites.filter((x) => x.id !== f.id) }, 'Favourite deleted.')}>Delete</button></li>)}</ul>
    {note && <p role="status">{note}</p>}
  </div>;
}
