import * as THREE from 'three';
import { GlbCharacter } from '../../../engine/original/renderer/character/glbCharacter';
import { EyeLife } from '../../../engine/original/renderer/character/eyeLife';
import { HairCollider } from '../../../engine/original/renderer/character/hairCollide';
import { HairGarmentFix } from '../../../engine/original/renderer/character/hairGarmentFix';
import { HandSkirtGuard } from '../../../engine/original/renderer/character/handSkirtGuard';
import { DEFAULT_OUTFIT, type CatalogueItem } from '../avatar/wardrobe';
import { KannammaOutfit } from './kannammaOutfit';
import { profileOf, restyle } from './movement';
import { steadySurfaces } from './surface';
import { ANIM_NAMES, type AnimName, type CompanionCharacter, type Mood, type PlayOptions } from '../../../engine/original/renderer/character/types';
import { APPROVED_SHA256, isOriginal, type AvatarRecord } from '../../shared/avatarRecord';
import type { Person } from '../avatar/person';
import { quality } from '../quality';
import { VISEMES } from './visemes';
import { FastHairCollider, FastHairGarmentFix, FastHandSkirtGuard } from './fast';

type Any = any;      // eslint-disable-line -- the original keeps these fields private; they are read here, never redefined
/** What the platform adds to the face. The original's eyes, lids, gaze and smile (EyeLife) are left as they are; these are the other muscles. */
const FACE: Record<Mood, Record<string, number>> = {
  neutral: {}, happy: { X_CheekRaiseL: 0.3, X_CheekRaiseR: 0.3, X_BrowOuterUpLeft: 0.15, X_BrowOuterUpRight: 0.15 },
  sad: { X_BrowInnerUp: 0.75, X_LipPress: 0.2, X_LowerLipDepress: 0.12 }, shocked: { X_BrowInnerUp: 0.7, X_BrowOuterUpLeft: 0.6, X_BrowOuterUpRight: 0.6, X_JawOpen: 0.3 },
  stern: { X_BrowDownLeft: 0.6, X_BrowDownRight: 0.6, X_LipPress: 0.3 }, encouraging: { X_BrowInnerUp: 0.25, X_CheekRaiseL: 0.15, X_CheekRaiseR: 0.15 }, sleeping: {},
};
const OVERLAY: Record<string, Record<string, number>> = { arguing: { X_BrowDownLeft: 0.5, X_BrowDownRight: 0.16, X_BrowOuterUpRight: 0.5, X_LipPress: 0.1 }, caring: { X_BrowInnerUp: 0.42 }, amazed: { X_BrowInnerUp: 0.5, X_EyeWideLeft: 0.35, X_EyeWideRight: 0.35 }, listening: { X_BrowInnerUp: 0.35, X_EyeWideLeft: 0.15, X_EyeWideRight: 0.15 }, thinking: { X_BrowInnerUp: 0.3, X_LipPress: 0.3, X_LookUp: 0.35, X_LookLeft: 0.3 } };

/**
 * Every companion. It IS the original GlbCharacter: play, play-once, cross-fades, moods, gaze, head turns, blinking and the order of a frame
 * are inherited from it, unmodified. Subclasses differ only in load(): where the body comes from. Appearance can therefore never cost behaviour.
 */
export abstract class LivingCharacter extends GlbCharacter implements CompanionCharacter {
  abstract readonly base: 'feminine' | 'masculine';
  abstract readonly original: boolean;
  /** Set by the voice while a word is spoken; null when silent. */
  viseme: { shape: string; level: number } | null = null;
  overlay: 'listening' | 'thinking' | 'arguing' | 'caring' | 'amazed' | null = null;
  private slots = new Map<string, { m: THREE.Mesh; i: number }[]>(); private w: Record<string, number> = {}; private moodNow: Mood = 'neutral';
  protected get g(): Any { return this; }
  override setMood(m: Mood) { this.moodNow = m; super.setMood(m); }
  get moodName() { return this.moodNow; }
  protected collectFace() {
    this.slots.clear();
    this.object3d.traverse((o) => { const m = o as THREE.Mesh; if (m.morphTargetDictionary && m.morphTargetInfluences) for (const [k, i] of Object.entries(m.morphTargetDictionary)) { const l = this.slots.get(k); if (l) l.push({ m, i }); else this.slots.set(k, [{ m, i }]); } });
  }
  private put(k: string, v: number) { for (const s of this.slots.get(k) ?? []) s.m.morphTargetInfluences![s.i] = v; }
  private at(k: string) { const s = this.slots.get(k)?.[0]; return s ? s.m.morphTargetInfluences![s.i]! : 0; }
  /** The world heading, also inside a room where the path itself is turned. */
  get heading() { return this.object3d.rotation.y + (this.object3d.parent?.rotation.y ?? 0); }
  override update(dt: number) {
    // the original was tuned at life size: a room's scale is taken away while its physics run, and only the picture is scaled
    const track = this.object3d.parent, room = track?.parent ?? null, scale = room ? room.getWorldScale(SCALE).x : 1;
    this.sim(scale);
    if (track && room) { track.parent = null; track.updateMatrixWorld(true); }
    try { super.update(Math.min(dt, 1 / 15)); } finally { if (track && room) { track.parent = room; track.updateMatrixWorld(true); } }
    this.faceLayer(dt);
  }
  private eye!: THREE.Camera; private seen = new THREE.PerspectiveCamera();
  /** The original projects her head with the camera it was given; in a scaled room that camera must see life-size coordinates. */
  protected watch(camera: THREE.Camera) { this.eye = camera; this.seen.matrixAutoUpdate = false; return this.seen; }
  private sim(s: number) { this.eye.updateMatrixWorld(); this.seen.projectionMatrix.copy((this.eye as THREE.PerspectiveCamera).projectionMatrix); this.seen.matrixWorldInverse.copy(this.eye.matrixWorldInverse).scale(new THREE.Vector3(s, s, s)); }
  private faceLayer(dt: number) {
    const t: Record<string, number> = { ...FACE[this.moodNow] }, o = this.overlay ? OVERLAY[this.overlay]! : {};
    if (this.viseme) { delete t.X_LipPress; for (const [k, v] of Object.entries(VISEMES[this.viseme.shape] ?? {})) t[k] = Math.max(t[k] ?? 0, v * this.viseme.level); }
    for (const [k, v] of Object.entries(o)) t[k] = Math.max(t[k] ?? 0, v);
    for (const k of new Set([...Object.keys(t), ...Object.keys(this.w)])) {
      const fast = /Jaw|Lip|Mouth/.test(k) ? 26 : 8, a = this.w[k] ?? 0, n = a + ((t[k] ?? 0) - a) * (1 - Math.exp(-dt * fast));
      if (n < 0.002 && !t[k]) delete this.w[k]; else this.w[k] = n;
      const eyes = /EyeWide|Look/.test(k);      // EyeLife has just written these: add, never replace
      this.put(k, eyes ? Math.max(this.at(k), this.w[k] ?? 0) : this.w[k] ?? 0);
    }
    if (this.viseme) this.put('X_SmileGentle', this.at('X_SmileGentle') * 0.75);      // a wide smile would hide the words
    // the approved eyeballs show through closed lids when they look aside (known defect of the asset): gaze fades as the lids close
    const shut = (1 - Math.max(this.at('X_BlinkLeft'), this.at('X_BlinkRight'))) ** 2; for (const k of ['X_LookLeft', 'X_LookRight']) this.put(k, this.at(k) * shut);
  }
  protected finishLoad() {
    this.collectFace();
    const self = this, hair = this.g.hair as Any;
    // the original reads her turn from the model's root; in a room part of that turn belongs to the path
    if (hair && 'root' in hair) hair.root = { get rotation() { return { y: self.heading }; }, getWorldQuaternion: (q: THREE.Quaternion) => self.object3d.getWorldQuaternion(q), updateMatrixWorld: (f: boolean) => self.object3d.updateMatrixWorld(f) };
  }
  /** Other clothes on the same person. Face, hair, body and what she is doing stay. */
  abstract dress(outfit: AvatarRecord['outfit']): Promise<void>;
  abstract catalogue(): Promise<CatalogueItem[]>;
  /** Changes if and only if her shape changes. */
  abstract fingerprint(): string;
  dispose() {
    const mixer = this.g.mixer as THREE.AnimationMixer | undefined; mixer?.stopAllAction(); if (mixer) mixer.uncacheRoot(mixer.getRoot());
    const p = this.g.pendingOnce as (() => void) | null; this.g.pendingOnce = null; p?.();
    this.free();
    this.object3d.removeFromParent(); this.object3d.clear(); this.slots.clear();
  }
  protected free() {
    const skel = new Set<THREE.Skeleton>();
    this.object3d.traverse((o) => { const m = o as THREE.SkinnedMesh; if (!m.isMesh) return; m.geometry.dispose(); if (m.skeleton) skel.add(m.skeleton); for (const x of [m.material].flat()) { for (const v of Object.values(x)) if ((v as THREE.Texture | null)?.isTexture) (v as THREE.Texture).dispose(); x.dispose(); } });
    for (const s of skel) s.dispose();
    this.g.nativeMats?.clear(); this.g.appMats?.clear();
  }
}
const SCALE = new THREE.Vector3();
/** Mode A: the original Kannamma. Nothing about her is adjustable. */
export class KannammaCharacter extends LivingCharacter {
  readonly base = 'feminine' as const; readonly original = true;
  private print = '';
  static url = 'avatar/kannamma_head_v73_hair5_candidate.glb';      // the original recognises H5 by this name
  constructor(camera: THREE.Camera, private lite = false) { super(KannammaCharacter.url, undefined as unknown as THREE.Camera); this.g.camera = this.watch(camera); }
  override async load() {
    await super.load();
    if (this.loadedSha256 !== APPROVED_SHA256) throw new Error('this is not the approved Kannamma file');
    this.print = fingerprint(this.object3d);
    await limitTextures(this.object3d, this.lite ? [1024, 256] : [quality().colour, quality().detail]);
    steadySurfaces(this.object3d, this.lite ? 4 : 8);
    // the same arithmetic without the garbage: proven equal, vertex by vertex, by compareWithOriginal()
    if (this.hairCol) { Object.setPrototypeOf(this.hairCol, FastHairCollider.prototype); (this.hairCol as Any).followed = !!this.hairFix; }
    if (this.hairFix) { Object.setPrototypeOf(this.hairFix, FastHairGarmentFix.prototype); Object.assign(this.hairFix as Any, { cells: new Int32Array(0), hit: -1, pool: new Int32Array(1 << 16), used: 0, touched: [] }); }
    if (this.handGuard) { Object.setPrototypeOf(this.handGuard, FastHandSkirtGuard.prototype); (this.handGuard as Any).armless = null; }
    this.finishLoad();
    this.outfit = new KannammaOutfit(this);
  }
  private outfit!: KannammaOutfit;
  get worn() { return this.outfit.worn; }
  async dress(o: AvatarRecord['outfit']) { await this.outfit.set(o); }
  catalogue() { return this.outfit.catalogue(); }
  get sha256() { return this.loadedSha256; }
  fingerprint() { return this.print; }
  compareWithOriginal() {
    const c = this.hairCol as Any, track = this.object3d.parent, room = track?.parent ?? null;
    if (track && room) { track.parent = null; track.updateMatrixWorld(true); }
    const take = () => c.parts.map((p: Any) => Float32Array.from(p.pos.array)), t0 = performance.now();
    HairCollider.prototype.update.call(this.hairCol!); HairGarmentFix.prototype.update.call(this.hairFix!); const t1 = performance.now(), a = take();
    this.hairCol!.update(); this.hairFix!.update(); const t2 = performance.now(), b = take();
    let worst = 0; a.forEach((A: Float32Array, k: number) => { for (let i = 0; i < A.length; i++) worst = Math.max(worst, Math.abs(A[i]! - b[k][i])); });
    const g = this.outfit.ownGuard as Any, keep = g.sides.map((x: Any) => [x.arm.quaternion.clone(), x.q.clone(), x.deg]), back = () => g.sides.forEach((x: Any, i: number) => { x.arm.quaternion.copy(keep[i][0]); x.q.copy(keep[i][1]); x.deg = keep[i][2]; x.arm.updateMatrixWorld(true); });
    HandSkirtGuard.prototype.update.call(g, 1 / 60); const q1 = g.sides.map((x: Any) => x.arm.quaternion.toArray()); back(); g.update(1 / 60); const arm = Math.max(...g.sides.map((x: Any, i: number) => Math.max(...x.arm.quaternion.toArray().map((v: number, k: number) => Math.abs(v - q1[i][k]))))); back();
    if (track && room) { track.parent = room; track.updateMatrixWorld(true); }
    return { worst, h5: t1 - t0, fast: t2 - t1, arm };
  }
}
const CLIP: Partial<Record<AnimName, string>> = { sadWalk: 'sadwalk', sadIdle: 'sadidle', lookAround: 'look', talk1: 'talk2' };
/** Mode B: a personalized body, feminine or masculine, worn by the same original character. A future GLB body gets a class like this and nothing else. */
export class PersonCharacter extends LivingCharacter {
  readonly original = false; person!: Person;
  get movement() { return this.record.movement ?? this.record.base; }
  get base() { return this.record.base; }
  constructor(camera: THREE.Camera, private record: AvatarRecord, private lite = false) { super('', undefined as unknown as THREE.Camera); this.g.camera = this.watch(camera); }
  override async load() {
    const { createAvatar } = await import('../avatar/provider'), p = this.person = await createAvatar(this.record, this.lite) as unknown as Person, P = p as Any, g = this.g;
    p.play(null);
    this.object3d.add(p.object3d);
    this.object3d.updateMatrixWorld(true);
    const bone = (n: string) => p.object3d.getObjectByName(n) as THREE.Bone;
    g.head = bone('mixamorigHead'); g.neck = bone('mixamorigNeck'); g.spine = bone('mixamorigSpine2'); g.headBase.copy(g.head.quaternion); g.neckBase.copy(g.neck.quaternion);
    this.height = new THREE.Box3().setFromObject(p.object3d).max.y; this.isV10 = true;
    const mixer: THREE.AnimationMixer = g.mixer = P.mixer ?? new THREE.AnimationMixer(p.object3d); P.mixer = mixer;
    const style = profileOf(this.record.movement ?? this.base), raw = (n: AnimName) => (P.clips.get(n) ?? P.clips.get(CLIP[n] ?? n)) as THREE.AnimationClip | undefined, idle = style?.idle && raw('idle') ? restyle(raw('idle')!, style.idle, p.object3d, null) : null;
    for (const n of ANIM_NAMES) { const r = raw(n), k = style?.[n], c = r && k ? n === 'idle' ? idle : restyle(r, k, p.object3d, idle) : r; if (c) g.actions.set(n, mixer.clipAction(c)); }
    this.available = ANIM_NAMES.filter((n) => g.actions.has(n));
    mixer.addEventListener('finished', (e) => { if (e.action === g.current && g.pendingOnce) { const r = g.pendingOnce; g.pendingOnce = null; r(); } });
    // the body's own hair and hand guard, called by the original at the original's point of the frame
    this.hairPhysics = true;
    g.hair = { step: (dt: number) => { if (g.current && g.current.time < (g.lastTime ?? 0) && p.hair) p.hair.looped = true; g.lastTime = g.current?.time; p.object3d.updateMatrixWorld(true); p.hair?.update(dt); }, reset: () => p.hair?.reset() };
    this.handGuard = { update: (dt: number) => p.guard?.update(dt) } as unknown as HandSkirtGuard;
    this.eyeLife = new EyeLife(this.object3d);
    steadySurfaces(this.object3d, 4);
    this.finishLoad();
    await this.play('idle', { fade: 0 });
  }
  override play(a: AnimName, o: PlayOptions = {}) { const r = super.play(a, o); (this.person as Any).action = this.g.current; return r; }
  /** A new outfit, colours or hair on the same body: what she is doing goes on. */
  get worn() { return (this.person as Any).worn as Map<string, unknown>; }
  get outfitOnly() { const { outfit: _o, ...r } = this.record; return JSON.stringify(r); }
  async dress(o: AvatarRecord['outfit']) { this.record = { ...this.record, outfit: o }; await this.person.setOutfit((Object.keys(o).length ? o : DEFAULT_OUTFIT[this.base]!) as never); }
  catalogue() { return this.person.catalogue(); }
  async apply(r: AvatarRecord) { this.record = r; await this.person.apply(r); this.collectFace(); this.eyeLife = new EyeLife(this.object3d); }
  fingerprint() { return this.person.fingerprint(); }
  protected override free() { this.person.dispose(); }
}
export async function createCharacter(r: AvatarRecord, camera: THREE.Camera, lite = false): Promise<LivingCharacter> {
  const c = isOriginal(r) ? new KannammaCharacter(camera, lite) : new PersonCharacter(camera, r, lite);
  await c.load();
  if (c instanceof KannammaCharacter && Object.keys(r.outfit).length) await c.dress(r.outfit);
  return c;
}
async function limitTextures(root: THREE.Object3D, [colour, detail]: [number, number]) {
  const maps = new Set<THREE.Texture>(), all = new Set<THREE.Texture>(), src = new Map<THREE.Source, THREE.Source>();
  root.traverse((o) => { for (const m of [(o as THREE.Mesh).material ?? []].flat() as THREE.MeshStandardMaterial[]) { if (m.map) maps.add(m.map); for (const v of Object.values(m)) if ((v as THREE.Texture | null)?.isTexture) all.add(v as THREE.Texture); } });
  for (const t of all) {
    const img = t.image as unknown;
    if (!(img instanceof ImageBitmap)) continue;
    const k = Math.min(1, (maps.has(t) ? colour : detail) / Math.max(img.width, img.height));
    if (k === 1) continue;
    if (!src.has(t.source)) src.set(t.source, new THREE.Source(await createImageBitmap(img, { resizeWidth: Math.round(img.width * k), resizeHeight: Math.round(img.height * k), resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })));
    t.source = src.get(t.source)!; t.needsUpdate = true;
  }
  for (const s of src.keys()) (s.data as ImageBitmap).close();
}
function fingerprint(root: THREE.Object3D) {
  let h = 2166136261;
  root.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || /_(layer|collided)$/.test(o.name)) return; for (const a of [m.geometry.getAttribute('position').array, m.geometry.index?.array]) { if (!a) continue; const b = a as Float32Array, u = new Uint8Array(b.buffer, b.byteOffset, b.byteLength); for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i]!, 16777619); } });
  return (h >>> 0).toString(16).padStart(8, '0');
}
