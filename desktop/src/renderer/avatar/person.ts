import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { emptyRecord, type AvatarRecord, type Base } from '../../shared/avatarRecord';
import { AvatarModel, type ApplyStats, type Part } from './avatarModel';
import { BodyField, type BodyData, type BodyValues } from './bodyField';
import { HandSkirtGuard } from './handSkirtGuard';
import { Hair, type Capsule, type HeadInput } from './hair';
import { DEFAULT_HAIR, hairFromStyle, type HairSpec } from './hairStyles';
import { IdentityField, type FieldData, type Weights } from './identityField';
import { AvatarMaterials, DEFAULT_MATERIALS, type MaterialSpec } from './materials';
import type { CompanionAvatar } from './provider';
import { CLASSIC, CLASSIC_MESHES, DEFAULT_OUTFIT, fabricMaterial, garmentGeometry, loadKgm, regionOf, type CatalogueItem, type Kgm, type Outfit, type Region, type Slot } from './wardrobe';

export interface AssetConfig {
  version: number; model: string; irises: { u: number; v: number; r: number }[];
  features: { hair: 'procedural' | 'none'; hairPhysics: boolean; handSkirtGuard: boolean; gazeFade: boolean };
  meshes: { head: string; eyes: string; brows: string; skirts: string[]; torso: string[] };
}
interface Landmarks { tri: number[][]; bary: number[][] }
/** Normal and roughness maps are drawn far smaller than stored. Colour maps (lace cut-outs) keep their size. */
async function shrinkDetail(root: THREE.Object3D, max = 512, all = false) {
  const seen = new Set<THREE.Texture>(), keep = new Set<THREE.Texture>();
  root.traverse((o) => { for (const m of [(o as THREE.Mesh).material].flat() as THREE.MeshStandardMaterial[]) if (m) { if (m.map) keep.add(m.map); for (const t of [m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap]) if (t) seen.add(t); if (all && m.map) seen.add(m.map); } });
  for (const t of seen) {
    const img = t.image as unknown;
    if ((keep.has(t) && !all) || !(img instanceof ImageBitmap) || Math.max(img.width, img.height) <= max) continue;
    const lim = keep.has(t) ? max * 2 : max, k = Math.min(1, lim / Math.max(img.width, img.height)); if (k === 1) continue;
    const small = await createImageBitmap(img, { resizeWidth: Math.round(img.width * k), resizeHeight: Math.round(img.height * k), resizeQuality: 'medium', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    img.close();
    t.source = new THREE.Source(small);
    t.needsUpdate = true;
  }
}
/** Identity = interpretable control weights plus a small photo-specific residual warp on the same centres. */
export interface Identity { weights: Weights; residual?: number[] | null }

/**
 * A person: neutral base + identity + materials + hair + wardrobe + expression + animation, each set independently.
 * Behaviour is switched by asset.json, never by a file name.
 */
export class Person extends AvatarModel implements CompanionAvatar {
  readonly capabilities = { identityEdit: true, bodyEdit: true, hairEdit: true, wardrobe: true, expressions: true, clips: true };
  outfit: Outfit = {};
  bodyValues: BodyValues = {};
  private identity: Identity = { weights: {}, residual: null };
  private worn = new Map<Slot, { item: CatalogueItem; parts: Part[]; hide?: [Uint8Array, Uint8Array] }>();
  private items: CatalogueItem[] | null = null;
  private rest = new Map<THREE.Skeleton, THREE.Matrix4[]>();
  private hipTracks = new Map<THREE.KeyframeTrack, Float32Array>();
  private lift = 0;
  private outfitJob = 0;
  readonly materials: AvatarMaterials;
  hair: Hair | null = null;
  hairSpec: HairSpec = structuredClone(DEFAULT_HAIR);
  guard: HandSkirtGuard | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private clips = new Map<string, THREE.AnimationClip>();
  private action: THREE.AnimationAction | null = null;

  private constructor(readonly base: Base, private dir: string, readonly config: AssetConfig, field: FieldData, private landmarks: Landmarks, masks: THREE.Texture) {
    super(field);
    this.materials = new AvatarMaterials(masks, config.irises);
    this.materials.lipTone = base === 'masculine' ? 0.55 : 0;
  }
  static async create(base: Base, lite = false, worn: Set<string> | null = null): Promise<Person> {
    const dir = `avatar/${base === 'feminine' ? 'neutral' : 'masculine'}/`;
    const get = async (f: string) => { const r = await fetch(dir + f); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r; };
    const config = await (await get('asset.json')).json() as AssetConfig;
    const [field, body, lm, glb, png, beard, rest] = await Promise.all([get('identity-field.json').then((r) => r.json()), get('body-field.json').then((r) => r.json()), get('landmarks.json').then((r) => r.json()), get(config.model).then((r) => r.arrayBuffer()),
      get('skin_masks.png').then((r) => r.blob()), get('beard_mask.png').then((r) => r.blob()), loadKgm(dir + 'body.kgm')]);
    const texture = async (blob: Blob) => {
      const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), t = new THREE.Texture(bmp);
      t.onUpdate = () => bmp.close();   // the GPU has it now
      t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true;
      return t;
    };
    const p = new Person(base, dir, config, field as FieldData, lm as Landmarks, await texture(png));
    p.materials.setBeardMask(await texture(beard));
    p.body = new BodyField(body as BodyData);
    const gltf = await new GLTFLoader().parseAsync(glb, '');
    await shrinkDetail(gltf.scene, lite ? 256 : 512, lite);
    if (lite && worn) { const drop: THREE.Object3D[] = []; gltf.scene.traverse((o) => { const n = /^K_/.test(o.name) ? o.name : o.parent?.name ?? ''; if ((o as THREE.Mesh).isMesh && CLASSIC_MESHES.has(n) && !worn.has(n)) drop.push(o); }); for (const o of drop) { const m = o as THREE.Mesh; m.geometry.dispose(); m.removeFromParent(); } }
    await p.adopt(gltf, (m) => p.materials.attach(m));
    p.materials.apply(DEFAULT_MATERIALS);
    p.addMesh('K_BodyRest', rest, [p.partsOf(config.meshes.head)[0]!.mesh.material as THREE.Material]);
    for (const c of gltf.animations) {        // clips turn joints and move the hips; every other track only repeats the rest pose
      c.tracks = c.tracks.filter((t) => t.name.endsWith('.quaternion') || /Hips\.position$/.test(t.name));
      for (const t of c.tracks) if (t.name.endsWith('.position')) p.hipTracks.set(t, Float32Array.from(t.values as ArrayLike<number>));
      p.clips.set(c.name, c);
    }
    for (const k of p.skeletons()) p.rest.set(k, k.boneInverses.map((m) => m.clone()));
    await p.setOutfit(DEFAULT_OUTFIT[base]!);
    p.scaleHips();
    if (config.features.hair === 'procedural') p.createHair();
    return p;
  }
  // ------------------------------------------------------------------ meshes shared by body and wardrobe
  private partsOf(name: string) { return this.parts.filter((p) => p.name === name); }
  private skeletons() { return [...new Set(this.parts.map((p) => p.mesh.skeleton))]; }
  private addMesh(name: string, k: Kgm, mats: THREE.Material[]): Part {
    const like = this.partsOf(this.config.meshes.head)[0]!.mesh, g = garmentGeometry(k, like.skeleton.bones.map((b) => b.name));
    const mesh = new THREE.SkinnedMesh(g, mats.length === 1 && !k.groups?.length ? mats[0]! : mats);
    mesh.name = name; mesh.frustumCulled = false; mesh.bindMode = like.bindMode;
    like.parent!.add(mesh);
    mesh.bind(like.skeleton, like.bindMatrix);
    const part: Part = { mesh, name, base: Float32Array.from(k.arrays.position), normal: Float32Array.from(k.arrays.normal), uv: null, morphs: [] };
    this.parts.push(part);
    return part;
  }
  async catalogue(): Promise<CatalogueItem[]> {
    if (!this.items) {
      const r = await fetch(`${this.dir}wardrobe/catalogue.json`);
      this.items = [...(this.base === 'feminine' ? CLASSIC : []), ...(r.ok ? await r.json() as CatalogueItem[] : [])];
    }
    return this.items;
  }
  /** Wears exactly this outfit. Garments are separate from identity, body, hair and expressions, and touch none of them. */
  async setOutfit(outfit: Outfit) {
    const job = ++this.outfitJob, all = await this.catalogue(), next = new Map<Slot, { item: CatalogueItem; kgm: Kgm | null; colors?: Record<string, string> }>();
    for (const [slot, w] of Object.entries(outfit) as [Slot, { id: string; colors?: Record<string, string> } | undefined][]) {
      const item = w && all.find((i) => i.id === w.id);
      if (!item || item.slot !== slot) continue;                       // unknown garments are ignored, never guessed
      const have = this.worn.get(slot);
      next.set(slot, { item, colors: w.colors, kgm: item.meshes || have?.item.id === item.id ? null : await loadKgm(`${this.dir}wardrobe/${item.id}.kgm`) });
    }
    if (job !== this.outfitJob) return;                                // a newer change overtook this one
    for (const [slot, w] of [...this.worn]) if (next.get(slot)?.item.id !== w.item.id) { this.remove(w.parts); this.worn.delete(slot); }
    for (const [slot, n] of next) {
      if (n.kgm) {
        const mats = n.kgm.groups!.map((g) => { const m = fabricMaterial(g); m.userData.part = g.name; m.userData.color = g.color; return m; });
        this.worn.set(slot, { item: n.item, hide: [n.kgm.arrays.hideBase!, n.kgm.arrays.hideRest!], parts: [this.addMesh(`G_${n.item.id}`, n.kgm, mats)] });
      } else if (!this.worn.has(slot)) this.worn.set(slot, { item: n.item, parts: [] });
      for (const p of this.worn.get(slot)!.parts) for (const m of [p.mesh.material].flat() as THREE.MeshStandardMaterial[]) m.color.set(n.colors?.[m.userData.part as string] ?? m.userData.color as string);
    }
    this.outfit = outfit;
    const shown = new Set([...this.worn.values()].flatMap((w) => w.item.meshes ?? []));
    for (const p of this.parts) if (CLASSIC_MESHES.has(p.name)) p.mesh.visible = shown.has(p.name);
    this.cover(new Set([...this.worn.values()].flatMap((w) => w.item.covers ?? [])), shown.has('K_Top'), shown.has('K_Cardigan'));
    this.lift = Math.max(0, ...[...this.worn.values()].map((w) => w.item.lift ?? 0));
    this.rebake();
    const skirts = [...this.worn.values()].filter((w) => w.item.skirt).flatMap((w) => w.item.meshes ? this.meshesOf(w.item.meshes.filter((n) => n === 'K_Skirt')) : w.parts.map((p) => p.mesh));
    this.withRestPose(() => { this.guard = skirts.length ? new HandSkirtGuard(this.object3d, skirts) : null; });
    if (this.hair) this.setHair(this.hairSpec);
  }
  private remove(parts: Part[]) {
    for (const p of parts) { p.mesh.geometry.dispose(); for (const m of [p.mesh.material].flat()) m.dispose(); p.mesh.removeFromParent(); this.parts.splice(this.parts.indexOf(p), 1); }
  }
  /** Skin under clothes is not drawn, so it can never poke through. */
  private cover(hidden: Set<Region>, classicTop: boolean, classicCardigan: boolean) {
    let cropY = Infinity;      // the classic top is cropped: the skin below it must show
    if (classicTop) for (const A of this.positions('K_Top')) for (let i = 1; i < A.length; i += 3) cropY = Math.min(cropY, A[i]!);
    for (const p of [...this.partsOf(this.config.meshes.head), ...this.partsOf('K_BodyRest')]) {
      const g = p.mesh.geometry, si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), names = p.mesh.skeleton.bones.map((b) => b.name);
      p.full ??= Uint32Array.from(g.index!.array);
      const hide = new Uint8Array(si.count), rest = p.name === 'K_BodyRest';
      for (let v = 0; v < si.count; v++) {
        let best = 0;
        for (let c = 1; c < 4; c++) if (sw.getComponent(v, c) > sw.getComponent(v, best)) best = c;
        const r = regionOf(names[si.getComponent(v, best)]!);
        hide[v] = hidden.has(r) || (rest && classicTop && r === 'torso' && p.base[v * 3 + 1]! > cropY + 0.008) || (rest && classicCardigan && (r === 'upperarm' || r === 'forearm' || (r === 'torso' && p.base[v * 3 + 1]! > 1.02))) ? 1 : 0;
      }
      for (const w of this.worn.values()) { const m = w.hide?.[rest ? 1 : 0]; if (m && m.length === hide.length) for (let v = 0; v < m.length; v++) hide[v]! |= m[v]!; }
      const keep: number[] = [], F = p.full;
      for (let t = 0; t < F.length; t += 3) if (!(hide[F[t]!] && hide[F[t + 1]!] && hide[F[t + 2]!])) keep.push(F[t]!, F[t + 1]!, F[t + 2]!);
      const old = g.index!;
      g.setIndex(keep.length ? keep : [0, 0, 0]);
      if (old !== g.index) g.dispose();      // three re-uploads what is still used
    }
  }
  /** Moves the joints with the body, so limbs still bend at the elbow and knee after a shape change. */
  private fitSkeleton() {
    const bf = this.body!, done = new Set<THREE.Bone>();
    for (const [sk, inv] of this.rest) {
      const world = inv.map((m) => m.clone().invert());
      if (bf.active) for (const w of world) { const e = w.elements; bf.point(e[12]!, e[13]!, e[14]!, e[13]!); e[12] = bf.out[0]!; e[13] = bf.out[1]!; e[14] = bf.out[2]!; }
      sk.boneInverses = world.map((w) => w.clone().invert());
      sk.bones.forEach((b) => done.add(b));
    }
    this.pose();
  }
  /** The hips travel in proportion to leg length, so feet stay on the floor. */
  private scaleHips() {
    const sk = this.parts[0]!.mesh.skeleton, i = sk.bones.findIndex((b) => /Hips$/.test(b.name)), now = new THREE.Matrix4().copy(sk.boneInverses[i]!).invert().elements[13]!, k = now / (this.body!.data.hips0 ?? now);
    for (const [t, v] of this.hipTracks) for (let n = 0; n < v.length; n++) (t.values as Float32Array)[n] = v[n]! * k;
  }
  private rebake() { super.setIdentity(this.identity.weights, false, this.identity.residual ?? null); this.object3d.scale.setScalar(this.body!.height); this.object3d.position.y = this.lift * this.body!.height; this.object3d.updateMatrixWorld(true); }
  setBody(v: BodyValues) {
    this.bodyValues = v;
    this.body!.set(v);
    this.withRestPose(() => { this.fitSkeleton(); this.scaleHips(); this.rebake(); if (this.guard) this.guard = new HandSkirtGuard(this.object3d, [...this.worn.values()].filter((w) => w.item.skirt).flatMap((w) => w.item.meshes ? this.meshesOf(['K_Skirt']) : w.parts.map((p) => p.mesh))); this.hair?.build(this.hairSpec, this.headInput()); });
    this.hair?.update(1 / 60);
  }
  /** While a face slider is held. setPerson() afterwards makes everything exact, with the expressions and the hair. */
  dragPerson(id: Identity) { this.identity = id; this.nudge(id.weights, id.residual ?? null); }
  /** While a body slider is held. setBody() afterwards makes everything exact. */
  dragBody(v: BodyValues) {
    this.bodyValues = v; this.body!.set(v);
    this.withRestPose(() => { this.fitSkeleton(); this.scaleHips(); this.nudge(this.identity.weights, this.identity.residual ?? null, true); this.object3d.scale.setScalar(this.body!.height); this.object3d.position.y = this.lift * this.body!.height; this.object3d.updateMatrixWorld(true); });
  }
  fingerprint() { return this.hash(false); }
  async apply(r: AvatarRecord) {
    this.setMaterials({ ...DEFAULT_MATERIALS, ...(r.materials as Partial<MaterialSpec>) });
    const h = r.hair as Partial<HairSpec>;
    this.hairSpec = h.style ? hairFromStyle(h.style, h) : hairFromStyle(this.base === 'feminine' ? 'shoulder-wavy' : 'textured-waves');
    this.identity = r.identity;
    this.setBody(r.body);
    await this.setOutfit(Object.keys(r.outfit).length ? r.outfit as Outfit : DEFAULT_OUTFIT[this.base]!);
  }
  record(): AvatarRecord { return { ...emptyRecord(this.base), identity: { weights: this.identity.weights, residual: this.identity.residual ?? null }, body: this.bodyValues, materials: this.materials.spec as unknown as Record<string, unknown>, hair: this.hairSpec as unknown as Record<string, unknown>, outfit: this.outfit as AvatarRecord['outfit'] }; }
  private bone(n: string) { return this.object3d.getObjectByName('mixamorig' + n)!; }
  private createHair() {
    const caps: Capsule[] = [];
    const add = (a: string, b: string, r: number) => { const x = this.bone(a), y = this.bone(b); if (x && y) caps.push({ a: x, b: y, r }); };
    add('Spine2', 'Neck', 0.05); add('Neck', 'Head', 0.03);
    for (const s of ['Left', 'Right']) { add(s + 'Shoulder', s + 'Arm', 0.037); add(s + 'Arm', s + 'ForeArm', 0.035); add(s + 'ForeArm', s + 'Hand', 0.028); }
    add('Spine1', 'Spine2', 0.07);
    this.hair = new Hair(this.object3d, this.bone('Head'), caps, this.bone('Spine2'), this.bone('Spine'));
    this.object3d.add(this.hair.group);
  }
  /** Landmark positions of this person (rest pose). */
  points(): Float32Array {
    const P = this.positions(this.config.meshes.head)[0]!, out = new Float32Array(this.landmarks.tri.length * 3);
    this.landmarks.tri.forEach((t, i) => { for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) out[i * 3 + c]! += P[t[k]! * 3 + c]! * this.landmarks.bary[i]![k]!; });
    return out;
  }
  private headInput(): HeadInput {
    const L = this.points(), v = (i: number) => new THREE.Vector3(L[i * 3]!, L[i * 3 + 1]!, L[i * 3 + 2]!), avg = (a: number, b: number) => v(a).add(v(b)).multiplyScalar(0.5);
    const right = new THREE.Vector3();
    const rest = (n: string) => this.restBone(n, right.clone());
    return {
      body: this.positions(this.config.meshes.head)[0]!, garments: [...this.worn.values()].filter((w) => ['top', 'outer', 'full'].includes(w.item.slot)).flatMap((w) => w.item.meshes ? w.item.meshes.flatMap((n) => this.positions(n)) : w.parts.map((p) => p.mesh.geometry.getAttribute('position').array as Float32Array)).concat(this.positions('K_BodyRest')),
      lm: { top: v(10), templeL: v(284), templeR: v(54), sideL: v(454), sideR: v(234), chin: v(152), browL: avg(334, 282), browR: avg(105, 52), jawL: v(397), jawR: v(172), eye: v(33).add(v(263)).add(v(133)).add(v(362)).multiplyScalar(0.25) },
      neckY: rest('Neck').y, shoulderY: rest('LeftArm').y,
    };
  }
  setHair(spec: HairSpec) { this.hairSpec = spec; this.withRestPose(() => this.hair?.build(spec, this.headInput())); this.hair?.update(1 / 60); }
  setHairColors(s: Partial<HairSpec>) { this.hairSpec = { ...this.hairSpec, ...s }; this.hair?.setColors(this.hairSpec); }
  setPerson(id: Identity, rebuildHair = true): ApplyStats {
    this.identity = id;
    const s = this.setIdentity(id.weights, false, id.residual ?? null);
    if (rebuildHair) this.setHair(this.hairSpec);
    return s;
  }
  setMaterials(m: Partial<MaterialSpec>) { this.materials.apply(m); }

  private withRestPose(fn: () => void) {
    const t = this.action?.time ?? 0;
    this.mixer?.stopAllAction();
    this.pose();
    fn();
    if (this.action) { this.action.reset().play(); this.action.time = t; this.mixer!.update(0); this.object3d.updateMatrixWorld(true); }
  }
  clipLength(n: string) { return this.clips.get(n)?.duration ?? 1; }
  get clipNames() { return [...this.clips.keys()]; }
  play(name: string | null, fade = 0) {
    if (fade && this.mixer && this.action && name && this.clips.has(name)) {      // cross-fade between clips
      const next = this.mixer.clipAction(this.clips.get(name)!);
      if (next === this.action) return;
      next.reset().play();
      next.crossFadeFrom(this.action, fade, false);
      this.action = next;
      return;
    }
    this.mixer ??= new THREE.AnimationMixer(this.object3d);
    this.mixer.stopAllAction();
    this.action = null;
    this.pose();
    const c = name ? this.clips.get(name) : null;
    if (c) { this.action = this.mixer.clipAction(c); this.action.reset().play(); this.mixer.update(0); }
    this.object3d.updateMatrixWorld(true);
    this.hair?.reset();
  }
  tick(dt: number) {
    const t0 = this.action?.time ?? 0;
    this.mixer?.update(dt);
    if (this.hair && this.action && this.action.time < t0) this.hair.looped = true;
    this.object3d.updateMatrixWorld(true);
    if (this.action) this.guard?.update(dt);
    this.object3d.updateMatrixWorld(true);
    if (this.config.features.hairPhysics) this.hair?.update(dt);
  }
  override dispose() {
    this.hair?.dispose();
    this.mixer?.stopAllAction();
    this.mixer?.uncacheRoot(this.object3d);
    this.mixer = null; this.action = null; this.clips.clear(); this.guard = null; this.hair = null;
    super.dispose();
    this.materials.dispose();
    this.object3d.clear();
    this.parts.length = 0; this.worn.clear(); this.items = null; this.rest.clear(); this.hipTracks.clear(); this.body = null;
  }
}
