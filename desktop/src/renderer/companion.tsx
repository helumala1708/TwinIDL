import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import { bodyHitRect } from '../../engine/original/renderer/hit';
import { Stage } from '../../engine/original/renderer/stage';
import type { Rect } from '../../engine/original/shared/types';
import { companionOf } from '../shared/avatarRecord';
import type { PlatformCommand } from '../shared/brain';
import type { AppState } from '../shared/ipc';
import type { Notice } from '../shared/items';
import { applyTheme } from './applyTheme';
import { CameraLight } from './CameraControls';
import { createCharacter, type LivingCharacter } from './life/character';
import type { PlatformDirector } from './life/director';
import { sealAlpha } from './life/surface';
import { host } from './life/host';
import { NoticeCard } from './NoticeCard';
import { AVATAR_NOTICE, avatarMissing } from './avatar/missing';

const K = window.kannamma;
/** The desktop: the original Stage and the original Director over the whole work area. Nothing is drawn while she is away. */
class Desktop {
  stage!: Stage; ch!: LivingCharacter; director!: PlatformDirector; frames = 0; canvasWho = ''; private rects = ''; private extra: () => Rect[] = () => [];
  static async create(canvas: HTMLCanvasElement, s: AppState, extra: () => Rect[]) {
    const d = new Desktop(), k = s.profile!.desktop.size;
    d.extra = extra;
    d.stage = new Stage(canvas, 1.72, 0.47 * k);
    d.stage.renderer.setPixelRatio(Math.min(devicePixelRatio, s.profile!.graphics.quality === 'high' ? 1.5 : 1));
    d.stage.setLook('pbr');
    const record = companionOf(await K.loadAvatar());
    d.ch = await createCharacter(record, d.stage.camera, s.profile!.graphics.quality === 'low');
    d.ch.object3d.visible = false;
    d.stage.scene.add(d.ch.object3d);
    d.stage.setCharacterHeight(d.ch.height); d.stage.setSize(0.47 * k);
    // depth only where she can be: the original's 0.1 to 100 m leaves too little precision for brows and hair at 10 m
    const layout = d.stage.layout.bind(d.stage), cam = d.stage.camera;
    d.stage.layout = () => { layout(); const z = cam.position.length(); cam.near = Math.max(0.1, z - 2.5); cam.far = z + 4; cam.updateProjectionMatrix(); };
    d.stage.layout(); d.stage.scene.add(sealAlpha());
    // everything slow (shaders, textures, first simulation) happens now, unseen, so she never freezes on her way in
    d.ch.object3d.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) for (const x of [m.material].flat()) for (const v of Object.values(x)) if ((v as THREE.Texture)?.isTexture) d.stage.renderer.initTexture(v as THREE.Texture); });
    d.ch.object3d.visible = true; await d.stage.renderer.compileAsync(d.stage.scene, d.stage.camera);
    for (let i = 0; i < 3; i++) { d.ch.update(1 / 60); d.stage.renderer.render(d.stage.scene, d.stage.camera); await new Promise((r) => setTimeout(r, 20)); }
    d.stage.renderer.getContext().finish(); d.stage.renderer.clear(); d.ch.object3d.visible = false;
    d.director = host.direct(d.ch, d.stage);
    const x = s.profile!.desktop.x; d.director.home = x !== null && x >= 0 && x <= 1000 ? x / 1000 : null;
    d.director.afterFrame = () => d.hit();
    const r = d.stage.renderer.render.bind(d.stage.renderer); d.stage.renderer.render = (a, b) => { d.frames++; canvas.dataset.frames = String(d.frames); r(a, b); };
    d.canvasWho = record.provider; canvas.dataset.who = record.provider; canvas.dataset.ready = '1';
    return d;
  }
  /** What catches the mouse: her body, her bubble, and cards. Everything else belongs to the programs underneath. */
  hit() {
    const l: Rect[] = this.director.state === 'hidden' ? [] : [bodyHitRect(this.ch, this.stage, this.director.position)], b = this.director.bubble.rect() as Rect | null;
    if (b && this.director.bubble.buttonsShowing) l.push(b);
    l.push(...this.extra());
    const key = l.map((r) => [r.x | 0, r.y | 0, r.w | 0, r.h | 0].join()).join(';');
    if (key !== this.rects) { this.rects = key; }
    K.hitRects(l.map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) })));
  }
  dispose() { this.director.dispose(); this.stage.stop(); this.ch.dispose(); this.stage.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); for (const x of [m.material].flat()) { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose(); } } }); this.stage.renderer.dispose(); this.stage.renderer.forceContextLoss(); }
}
function Companion() {
  const [s, setS] = useState<AppState | null>(null), [notices, setNotices] = useState<Notice[]>([]), canvas = useRef<HTMLCanvasElement>(null), cards = useRef<HTMLDivElement>(null), desk = useRef<Desktop | null>(null), [gone, setGone] = useState(false), [missing, setMissing] = useState(false);
  useEffect(() => { void K.getState().then(setS); return K.onState(setS); }, []);
  useEffect(() => { if (s) applyTheme(s.themeId); }, [s?.themeId]);
  useEffect(() => { void K.companionNotices().then(setNotices); return K.onNotice(setNotices); }, []);
  useEffect(() => K.onMind((m) => { host.focus = m.focus; host.quiet = m.quiet; }), []);
  if (s?.profile) { host.profile = s.profile; host.userName = s.user?.name.split(' ')[0] ?? ''; }
  const ready = !!s?.profile;
  useEffect(() => {
    if (!ready) return;
    let dead = false; const waiting: PlatformCommand[] = [];
    const off = K.onCommand((c) => { if (!desk.current) { waiting.push(c); return; } run(c); });
    const run = (c: PlatformCommand) => { host.aloud = c.type !== 'show' || !!host.profile?.interruption.voiceNotifications || !!host.profile?.companion.voice.enabled && c.reminder.priority === 'urgent'; desk.current!.director.command(c); };
    const rects = (): Rect[] => [...(cards.current?.querySelectorAll('.notice, .cameralight') ?? [])].map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    void Desktop.create(canvas.current!, s!, rects).then((d) => {
      if (dead) { d.dispose(); return; }
      desk.current = d; (window as unknown as { __desk: Desktop }).__desk = d;
      K.sceneReady(); waiting.splice(0).forEach(run);
    }).catch((e) => { console.error(e); setGone(true); K.sceneReady(); void avatarMissing().then(setMissing); });
    const t = setInterval(() => { if (!desk.current || desk.current.director.state === 'hidden') K.hitRects(rects().map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }))); }, 250);
    const offC = K.onCursor((p) => { const d = desk.current; if (!d) return; if (d.director.state === 'resting' || d.director.state === 'waiting') d.ch.lookAt(p); else d.ch.lookAt(null); });
    const offWear = K.onAvatar((r) => { const d = desk.current; if (d && d.canvasWho === companionOf(r).provider && d.ch.base === r.base) void d.ch.dress(r.outfit).catch((e) => console.error(e)); });
    const offCam = K.onCamera((e) => { if (e === 'wave') void desk.current?.director.event('gesture.wave'); if (e === 'back') void desk.current?.director.event('presence.back'); });
    return () => { dead = true; clearInterval(t); off(); offC(); offCam(); offWear(); desk.current?.dispose(); desk.current = null; };
  }, [ready]);
  const size = s?.profile?.desktop.size;
  useEffect(() => { if (size) desk.current?.stage.setSize(0.47 * size); }, [size]);
  // a click on her is the original's poke; a drag carries her along the ground; a double click opens the app
  const press = useRef<{ x: number; moved: boolean; t: number } | null>(null);
  const over = (x: number, y: number) => { const d = desk.current; if (!d || d.director.state === 'hidden') return false; const r = bodyHitRect(d.ch, d.stage, d.director.position); return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; };
  const down = (e: React.PointerEvent) => { if (over(e.clientX, e.clientY)) { press.current = { x: e.clientX, moved: false, t: e.timeStamp }; (e.target as Element).setPointerCapture?.(e.pointerId); } };
  const move = (e: React.PointerEvent) => { const p = press.current, d = desk.current; if (!p || !d) return; if (!p.moved && Math.abs(e.clientX - p.x) > 8 && ['resting', 'waiting'].includes(d.director.state)) { p.moved = true; d.director.hold(true); } if (p.moved) d.director.dragTo(d.stage.worldX(e.clientX / innerWidth)); };
  const up = () => { const p = press.current, d = desk.current; press.current = null; if (!p || !d) return; if (p.moved) { d.director.hold(false); void K.companionPlace(d.director.position / d.stage.worldW + 0.5); } else void d.director.poke(); };
  if (!s?.profile) return null;
  return <div className="desk" onPointerDown={down} onPointerMove={move} onPointerUp={up} onDoubleClick={(e) => { if (over(e.clientX, e.clientY)) void K.openApp(); }}>
    <canvas id="figure" ref={canvas} />
    <div className="cards" ref={cards}><CameraLight s={s} />{notices.filter((n) => n.level < 2 || gone).slice(-2).map((n) => <NoticeCard key={n.id} compact notice={n} timeZone={s.profile!.timeZone} h24={s.profile!.clock24} onDone={() => { setNotices((l) => l.filter((x) => x.id !== n.id)); void K.noticeDone(n.id); }} />)}{missing ? <article className="notice"><strong>3D avatar not included</strong><p>{AVATAR_NOTICE}</p></article> : gone && !notices.length && <article className="notice"><strong>Your companion could not be shown</strong><p>Open the app and try again.</p></article>}</div>
  </div>;
}
createRoot(document.getElementById('root')!).render(<Companion />);
