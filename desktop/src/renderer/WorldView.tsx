import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { isOriginal, type AvatarRecord } from '../shared/avatarRecord';
import type { LivingCharacter, PersonCharacter } from './life/character';
import type { PlatformDirector } from './life/director';
import { HostContext, type Host } from './life/host';
import type { RoomStage } from './life/room';
import { THEMES, type ThemeId } from '../shared/theme';
import type { World } from './three/world';
import { AVATAR_NOTICE, avatarMissing } from './avatar/missing';

/** The live room, shared with whatever page is open over it. Null while no room is shown. */
export const WorldContext = createContext<World | null>(null);
export const useWorld = () => useContext(WorldContext);

/** Loads the 3D code on demand; unmounting disposes every GPU resource. `record` changes re-dress or rebuild the avatar, never the room. */
export function WorldView({ themeId, record, inset, children }: { themeId: ThemeId; record: AvatarRecord | null; inset: number; children?: ReactNode }) {
  const host = useRef<HTMLCanvasElement>(null);
  const [world, setWorld] = useState<World | null>(null);
  const [error, setError] = useState(''), [coming, setComing] = useState(false);
  useEffect(() => {
    let w: World | null = null, cancelled = false, ro: ResizeObserver | null = null;
    import('./three/world').then(({ World }) => {
      const c = host.current;
      if (cancelled || !c) return;
      w = new World(c);
      w.setTheme(THEMES[themeId]);
      const fit = () => w!.resize(c.clientWidth, c.clientHeight);
      ro = new ResizeObserver(fit);
      ro.observe(c);
      fit();
      w.start();
      setWorld(w);
      (window as unknown as { __world?: World }).__world = w;      // read by the tests
    }).catch((e) => { console.error(e); setError('The room could not be shown. Restarting the app usually helps.'); });
    return () => { cancelled = true; ro?.disconnect(); w?.dispose(); setWorld(null); delete (window as unknown as { __world?: World }).__world; };
  }, []);
  useEffect(() => { if (world && world.canvas.dataset.scene !== themeId) { world.setTheme(THEMES[themeId]); if (world.actor) world.canvas.dataset.identity = world.actor.avatar.fingerprint(); } }, [world, themeId]);
  useEffect(() => { world?.setFraming(inset); }, [world, inset]);
  const host_ = useContext(HostContext), live = useRef<{ make: ((c: LivingCharacter, s: RoomStage) => PlatformDirector) | null }>({ make: null });
  live.current.make = (c, st) => host_.direct(c, st);
  const job = useRef(0);
  useEffect(() => {
    if (!world) return;
    setError('');
    const n = ++job.current;
    if (!record) { world.setAvatar(null); delete world.canvas.dataset.avatar; return; }
    const cur = world.actor?.avatar;
    const same = cur && !cur.original && !isOriginal(record) && cur.base === record.base && (cur as PersonCharacter).movement === (record.movement ?? record.base);
    if (cur?.original && isOriginal(record)) { void cur.dress(record.outfit).catch((e) => { console.error(e); setError('The clothes could not be changed. Please try again.'); }); return; }
    if (same) { const { outfit, ...rest } = record; if (JSON.stringify(rest) === (cur as PersonCharacter).outfitOnly) { void cur.dress(outfit).catch((e) => { console.error(e); setError('The clothes could not be changed. Please try again.'); }); return; } }
    if (!same) { delete world.canvas.dataset.who; world.setAvatar(null); setComing(true); }      // never two characters in memory at once
    (same ? (cur as PersonCharacter).apply(record).then(() => null) : import('./life/character').then((m) => m.createCharacter(record, world.camera))).then((a) => {
      if (n !== job.current) { a?.dispose(); return; }
      setComing(false);
      if (a) world.setAvatar(a, (stage) => live.current.make!(a, stage));
      world.canvas.dataset.avatar = record.base;
      world.canvas.dataset.identity = world.actor!.avatar.fingerprint();
      world.canvas.dataset.who = record.provider;
    }).catch(async (e) => { console.error(e); setError(await avatarMissing() ? AVATAR_NOTICE : 'Your companion could not be shown. Please try again, or choose another look in My Companion.'); });
    return () => { job.current++; };
  }, [world, record]);
  return <WorldContext.Provider value={world}>
    <div className="environment">
      {coming && !error && <p className="coming" role="status"><i className="dots" /> On the way…</p>}<canvas id="world" ref={host} aria-label="Room. Drag to look around, scroll to zoom." />
      {error && <p role="alert" className="worlderror">{error}</p>}
    </div>
    {children}
  </WorldContext.Provider>;
}
