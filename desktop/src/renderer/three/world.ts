import { quality } from '../quality';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Theme, ThemeId } from '../../shared/theme';
import type { LivingCharacter } from '../life/character';
import { PlatformDirector } from '../life/director';
import { preparing } from '../speech';
import { RoomClock } from './clock';
import { Nav } from '../life/nav';
import { Resident } from '../life/resident';
import { RoomStage } from '../life/room';
import { APPROVED_ENV, APPROVED_EXPOSURE, approvedLights } from '../avatar/approvedLight';
import { ROOMS, type Room, type Spot } from './rooms';

/**
 * One room, one avatar, one renderer. Switching themes replaces the room and the light only: the avatar object is never rebuilt, so its
 * identity cannot change. The room is built when shown and released when it is not.
 */
const SCALE = 1.26;                       // the avatar rig is 1.33 m tall; rooms are built at life size
const HERE = new THREE.Vector3();
export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(36, 1, 0.35, 30);
  readonly stage = new THREE.Group();
  /** Kannamma is drawn here, in her approved light, over the room and in the room's depth: no world can change her colours. */
  private own = new THREE.Scene();
  private roomExposure = 1;
  controls: OrbitControls;
  /** Who lives here: the original Director with one character, seen from the app. */
  actor: Resident | null = null;
  private track = new THREE.Group();
  private room: Room | null = null;
  private env: THREE.WebGLRenderTarget;
  private hemi = new THREE.HemisphereLight();
  private key = new THREE.DirectionalLight();
  private rim = new THREE.DirectionalLight();
  private face = new THREE.DirectionalLight('#fffaf5', 1.15);      // neutral light on the person, so a coloured room never hides the face
  private fx: { points: THREE.Points; vel: Float32Array; falls: boolean; speed: number } | null = null;
  private shadow: THREE.Mesh;
  private raf = 0; private last = 0; private frames = 0; private t = 0; private slow = 0; private disposed = false;
  private ratio: number;
  readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  eager = false;
  /** Frames a second while an answer is being made and not yet heard (0: no limit). */
  waiting = 0; private due = 0;
  onFrame: ((dt: number) => void) | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
    this.ratio = Math.min(devicePixelRatio, quality().ratio);
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    const pm = new THREE.PMREMGenerator(this.renderer), r = new RoomEnvironment();
    this.env = pm.fromScene(r, 0.04); r.dispose(); pm.dispose();
    this.scene.environment = this.env.texture;
    this.scene.add(this.hemi, this.key, this.rim, this.face, this.face.target, this.stage);
    this.stage.scale.setScalar(SCALE);
    this.own.environment = this.env.texture; this.own.environmentIntensity = APPROVED_ENV; this.own.add(...approvedLights());
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d')!, q = g.createRadialGradient(32, 32, 2, 32, 32, 31); q.addColorStop(0, 'rgba(0,0,0,.62)'); q.addColorStop(0.55, 'rgba(0,0,0,.24)'); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.8), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, toneMapped: false }));
    this.shadow.rotation.x = -Math.PI / 2; this.shadow.position.y = 0.016; this.shadow.renderOrder = 3; this.shadow.visible = false;
    this.scene.add(this.shadow);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, enablePan: false, minDistance: 1.3, maxDistance: 5.4, minPolarAngle: 0.95, maxPolarAngle: 1.56, minAzimuthAngle: -0.75, maxAzimuthAngle: 0.75, rotateSpeed: 0.5, zoomSpeed: 0.7 });
    this.resetCamera();
  }
  resetCamera() { this.camera.position.set(0.35, 1.5, 5.0); this.controls.target.set(0.15, 1.12, 0); this.controls.update(); }
  get spots(): Spot[] { return this.room?.spots ?? []; }
  setTheme(t: Theme) {
    const old = this.room;
    this.room = ROOMS[t.id as ThemeId]();
    this.scene.add(this.room.kit.group, ...this.room.lights);
    if (old) { old.kit.dispose(); for (const l of old.lights) { l.removeFromParent(); l.dispose(); } }
    const { ambient, key, rim, exposure } = t.lighting;
    this.renderer.toneMappingExposure = this.roomExposure = exposure;
    this.scene.environmentIntensity = 0.38;
    this.hemi.color.set(ambient.sky); this.hemi.groundColor.set(ambient.ground); this.hemi.intensity = ambient.intensity;
    this.key.color.set(key.color); this.key.intensity = key.intensity; this.key.position.fromArray(key.position);
    this.rim.color.set(rim.color); this.rim.intensity = rim.intensity; this.rim.position.fromArray(rim.position);
    this.scene.background = new THREE.Color(t.environment.background);
    this.scene.fog = new THREE.Fog(t.environment.fog.color, t.environment.fog.near, t.environment.fog.far);
    this.particles(t);
    this.wallClock?.dispose(); this.wallClock = new RoomClock(t.id as ThemeId); this.scene.add(this.wallClock.group);
    this.nav = new Nav(this.room.kit.group);
    if (this.actor) { this.actor.director.place.nav = this.nav; this.actor.enterRoom(this.room.spots); }
    this.canvas.dataset.scene = t.id;
    this.renderer.renderLists.dispose();
  }
  private particles(t: Theme) {
    if (this.fx) { this.fx.points.geometry.dispose(); (this.fx.points.material as THREE.PointsMaterial).map?.dispose(); (this.fx.points.material as THREE.Material).dispose(); this.fx.points.removeFromParent(); }
    const n = Math.round(t.effects.count * quality().particles), P = new Float32Array(n * 3), V = new Float32Array(n), kind = t.effects.particles, outside = kind === 'rain';
    for (let i = 0; i < n; i++) { P.set([(Math.random() - 0.5) * (outside ? 8 : 6.6), Math.random() * 3, outside ? -3.6 - Math.random() * 0.8 : -2.9 + Math.random() * 5], i * 3); V[i] = 0.6 + Math.random() * 0.8; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d')!;
    if (kind === 'petals') { x.fillStyle = '#fff'; x.beginPath(); x.ellipse(16, 16, 12, 6, 0.6, 0, 7); x.fill(); } else if (kind === 'rain') { x.fillStyle = '#fff'; x.fillRect(15, 2, 2, 28); } else if (kind === 'sparkles') { x.fillStyle = '#fff'; x.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, q = i % 2 ? 3 : 15; x.lineTo(16 + Math.cos(a) * q, 16 + Math.sin(a) * q); } x.fill(); } else { const q = x.createRadialGradient(16, 16, 0, 16, 16, 15); q.addColorStop(0, '#fff'); q.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = q; x.fillRect(0, 0, 32, 32); }
    const m = new THREE.PointsMaterial({ color: t.effects.color, size: ({ petals: 0.05, rain: 0.09, sparkles: 0.045, dust: 0.022, embers: 0.03 } as Record<string, number>)[kind] ?? 0.03, map: new THREE.CanvasTexture(c), transparent: true, opacity: kind === 'dust' ? 0.5 : 0.8, depthWrite: false, blending: kind === 'petals' ? THREE.NormalBlending : THREE.AdditiveBlending, toneMapped: false });
    const points = new THREE.Points(g, m); points.frustumCulled = false;
    this.scene.add(points);
    this.fx = { points, vel: V, falls: kind === 'rain' || kind === 'petals', speed: t.effects.speed };
  }
  setAvatar(a: LivingCharacter | null, make?: (stage: RoomStage) => PlatformDirector) {
    this.actor?.dispose();
    this.actor = null;
    this.renderer.renderLists.dispose();
    this.shadow.visible = false;
    if (!a || !make) return;
    (a.original ? this.own : this.scene).add(this.stage);
    this.track.position.set(0, 0, 0); this.track.rotation.set(0, 0, 0);
    this.stage.add(this.track); this.track.add(a.object3d);
    const d = make(new RoomStage(this.camera, this.canvas));
    d.place = { kind: 'room', track: this.track, scale: SCALE, spots: [], toUser: () => { const p = a.object3d.getWorldPosition(new THREE.Vector3()); return Math.max(-0.7, Math.min(0.7, Math.atan2(this.camera.position.x - p.x, this.camera.position.z - p.z))); } };
    d.stays = true;
    this.actor = new Resident(d);
    d.place.nav = this.nav ?? undefined;
    if (this.room) this.actor.enterRoom(this.room.spots);
  }
  resize(w: number, h: number) { this.renderer.setSize(Math.max(1, w), Math.max(1, h), false); this.camera.aspect = w / Math.max(1, h); if (this.inset && w > 860) this.camera.setViewOffset(w, h, -this.inset / 2, 0, w, h); else this.camera.clearViewOffset(); this.camera.updateProjectionMatrix(); }
  private inset = 0;
  /** Keeps the person clear of the panels drawn over the left of the window. */
  setFraming(px: number) { this.inset = px; const s = this.renderer.getSize(new THREE.Vector2()); this.resize(s.x, s.y); }
  /** Project from a point in the room to the window, for placing a speech bubble. */
  /** For the tests, and independent of Nav: rays cast down on real geometry. Which of these points are inside furniture? */
  inFurniture(pts: [number, number][]): string[] {
    const ray = new THREE.Raycaster(), solid: THREE.Object3D[] = [], seen = new Set<string>(), out: string[] = [];
    this.room!.kit.group.updateMatrixWorld(true);
    this.room!.kit.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).blending !== THREE.AdditiveBlending) solid.push(o); });
    for (const [x, z] of pts) { const k = `${x.toFixed(1)} ${z.toFixed(1)}`; if (seen.has(k)) continue; seen.add(k); for (const [dx, dz] of [[0, 0], [0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]] as const) { ray.set(new THREE.Vector3(x + dx, 1.5, z + dz), new THREE.Vector3(0, -1, 0)); ray.far = 1.34; if (ray.intersectObjects(solid, false).length) { out.push(k); break; } } }
    return out;
  }
  nav: Nav | null = null;
  wallClock: RoomClock | null = null;
  footOnScreen() { const a = this.actor; return a ? a.director.stage.toScreen(a.director.ch.object3d.getWorldPosition(new THREE.Vector3())) : null; }
  headOnScreen() { const a = this.actor; if (!a) return null; return a.director.stage.toScreen(a.director.ch.headTop(new THREE.Vector3())); }
  step(dt: number) {
    this.t += dt;
    if (!this.still) {
      this.room?.tick?.(this.t);
      const f = this.fx;
      if (f) { const P = f.points.geometry.getAttribute('position') as THREE.BufferAttribute, A = P.array as Float32Array; for (let i = 0; i < f.vel.length; i++) { const k = i * 3; A[k + 1] = (A[k + 1]! + (f.falls ? -1 : 0.6) * f.speed * f.vel[i]! * dt + 3) % 3; if (!(f.speed > 1)) A[k] = A[k]! + Math.sin(this.t * 0.6 + i) * 0.06 * dt; } P.needsUpdate = true; }
    }
    const a = this.actor;
    if (a) { a.director.update(dt); const p = a.director.ch.object3d.getWorldPosition(HERE); this.shadow.visible = a.director.ch.object3d.visible; this.shadow.position.x = p.x; this.shadow.position.z = p.z + 0.02; this.face.target.position.set(p.x, 1.2, p.z); this.face.position.set(this.camera.position.x + 0.4, 2.1, this.camera.position.z + 0.6); }
    this.controls.update();
    this.camera.position.x = THREE.MathUtils.clamp(this.camera.position.x, -3.3, 3.3);
    this.camera.position.y = THREE.MathUtils.clamp(this.camera.position.y, 0.5, 2.6);
    this.onFrame?.(dt);
    const r = this.renderer;
    r.toneMappingExposure = this.roomExposure;
    r.render(this.scene, this.camera);
    if (this.stage.parent === this.own && this.actor?.director.ch.object3d.visible) { r.autoClear = false; r.toneMappingExposure = APPROVED_EXPOSURE; r.render(this.own, this.camera); r.autoClear = true; }
  }
  start() {
    this.last = performance.now();
    const loop = (now: number) => {
      if (this.disposed) return;
      this.waiting = preparing() ? 50 : 0;
      const idle = !this.actor ? 4 : !document.hasFocus() && !this.eager ? 15 : this.waiting ? this.waiting : 0;      // in front of the user the room is never slowed, also not while a voice is being made
      const pace = !this.actor ? 'empty' : idle === 15 ? 'behind' : idle ? 'voice' : 'full'; if (this.canvas.dataset.pace !== pace) this.canvas.dataset.pace = pace;
      if (idle && this.waiting === idle) { this.due = Math.max(this.due, now - 40); if (now < this.due) { this.raf = requestAnimationFrame(loop); return; } this.due += 1000 / idle; }      // an even share of the screen's frames, not every second one
      else if (idle && now - this.last < 1000 / idle - 4) { this.raf = requestAnimationFrame(loop); return; }      // the voice and the room share one small power budget
      const raw = Math.max(0, now - this.last) / 1000;
      this.last = now;
      this.step(Math.min(raw, 0.05));
      // integrated graphics: lower the resolution before the frame rate suffers
      this.slow = this.slow * 0.97 + (raw > 0.021 && !idle ? 1 : 0) * 0.03;
      if (this.slow > 0.6 && this.ratio > 0.75 && this.frames > 90) { this.ratio = Math.max(0.75, this.ratio - 0.125); this.renderer.setPixelRatio(this.ratio); this.slow = 0; }
      this.canvas.dataset.frames = String(++this.frames);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
  dispose() { this.wallClock?.dispose(); this.wallClock = null;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.controls.dispose();
    this.setAvatar(null);
    this.room?.kit.dispose();
    this.room?.lights.forEach((l) => l.dispose());
    if (this.fx) { this.fx.points.geometry.dispose(); (this.fx.points.material as THREE.PointsMaterial).map?.dispose(); (this.fx.points.material as THREE.Material).dispose(); }
    this.shadow.geometry.dispose(); (this.shadow.material as THREE.MeshBasicMaterial).map?.dispose(); (this.shadow.material as THREE.Material).dispose();
    this.env.dispose();
    this.scene.environment = null;
    for (const l of [this.hemi, this.key, this.rim, this.face]) l.dispose();
    this.scene.clear(); this.own.traverse((o) => { if ((o as THREE.Light).isLight) (o as THREE.Light).dispose(); }); this.own.environment = null; this.own.clear();
    this.renderer.renderLists.dispose();
    const m = this.renderer.info.memory;
    document.documentElement.dataset.gpuLeft = `${m.geometries},${m.textures}`;
    this.renderer.setPixelRatio(1); this.renderer.setSize(1, 1, false);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
