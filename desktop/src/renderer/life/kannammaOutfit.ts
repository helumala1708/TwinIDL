import * as THREE from 'three';
import { nearest } from './nearest';
import { HandSkirtGuard } from '../avatar/handSkirtGuard';
import { CLASSIC, CLASSIC_MESHES, fabricMaterial, garmentGeometry, loadKgm, regionOf, type CatalogueItem, type Kgm, type Region } from '../avatar/wardrobe';

type Any = any;
type Outfit = Record<string, { id: string; colors?: Record<string, string> }>;
interface Worn { item: CatalogueItem; mesh: THREE.SkinnedMesh | null; kgm: Kgm | null }
const DIR = 'avatar/neutral/';
/**
 * The wardrobe on the original Kannamma. Her file, face, hair and skin are never changed: garments are extra meshes on her own skeleton, which is the
 * one they were made for (her body below the neck equals the wardrobe's base to 0.0 mm). Her own clothes are only hidden, and come back exactly.
 */
export class KannammaOutfit {
  private body: THREE.SkinnedMesh; private classic: THREE.Mesh[] = []; private full: THREE.BufferAttribute; private rest: THREE.SkinnedMesh | null = null; private restFull: Uint32Array | null = null;
  private items: CatalogueItem[] | null = null; private fit: { p: number[][]; d: number[][] } | null = null; private job = 0; readonly ownGuard: unknown; private baseY: number;
  readonly worn = new Map<string, Worn>();
  constructor(private ch: Any) {
    let body: THREE.SkinnedMesh | null = null;
    ch.object3d.traverse((o: THREE.Object3D) => {
      const m = o as THREE.SkinnedMesh; if (!m.isMesh) return;
      if (m.isSkinnedMesh && m.geometry.getAttribute('position').count === 11164) body = m;
      if (CLASSIC_MESHES.has(m.name) || CLASSIC_MESHES.has(m.parent?.name ?? '')) this.classic.push(m);
    });
    if (!body) throw new Error('her body was not found');
    this.body = body; this.full = this.body.geometry.index!; this.ownGuard = ch.handGuard; this.baseY = ch.object3d.children[0].position.y;
  }
  async catalogue() { return this.items ??= [...CLASSIC, ...(await (await fetch(`${DIR}wardrobe/catalogue.json`)).json() as CatalogueItem[])]; }
  /** Nothing, or exactly her own clothes: she is as she was approved. */
  async set(outfit: Outfit) {
    const job = ++this.job, own = !Object.keys(outfit).length, all = await this.catalogue(), want: [string, CatalogueItem, Kgm | null][] = [];
    for (const [slot, w] of Object.entries(own ? Object.fromEntries(CLASSIC.map((c) => [c.slot, { id: c.id }])) : outfit)) {
      const item = all.find((i) => i.id === w.id); if (!item || item.slot !== slot) continue;
      const have = this.worn.get(slot);
      want.push([slot, item, item.meshes ? null : have?.item.id === item.id ? have.kgm : await this.fitted(await loadKgm(`${DIR}wardrobe/${item.id}.kgm`))]);
    }
    if (!own && !this.rest) { const k = await this.fitted(await loadKgm(`${DIR}body.kgm`)); if (job === this.job && !this.rest) { this.rest = this.add('K_BodyRest', k, this.body.material); this.tint(this.rest); this.restFull = Uint32Array.from(k.arrays.index); this.rest.visible = false; } }
    if (job !== this.job || !this.ch.object3d.children[0]) return;      // a newer change overtook this one, or she left the room while the garment was loading
    for (const [slot, w] of [...this.worn]) if (!want.some(([s, i]) => s === slot && i.id === w.item.id)) { this.drop(w); this.worn.delete(slot); }
    for (const [slot, item, kgm] of want) {
      let w = this.worn.get(slot);
      if (!w) { w = { item, kgm, mesh: kgm ? this.add(`G_${item.id}`, kgm, kgm.groups!.map((g) => { const m = fabricMaterial(g); m.userData.part = g.name; m.userData.color = g.color; return m; })) : null }; this.worn.set(slot, w); }
      if (w.mesh) for (const m of [w.mesh.material].flat() as THREE.MeshStandardMaterial[]) m.color.set(outfit[slot]?.colors?.[m.userData.part as string] ?? m.userData.color as string);
    }
    const items = [...this.worn.values()], shown = new Set(items.flatMap((w) => w.item.meshes ?? [])), whole = items.every((w) => w.item.meshes) && shown.size === CLASSIC_MESHES.size;
    for (const m of this.classic) m.visible = shown.has(m.name) || shown.has(m.parent?.name ?? '');
    if (this.rest) this.rest.visible = !whole;
    if (whole) { if (this.body.geometry.index !== this.full) { this.body.geometry.setIndex(this.full); this.body.geometry.dispose(); } } else this.cover(shown);
    this.ch.object3d.children[0].position.y = this.baseY + Math.max(0, ...items.map((w) => w.item.lift ?? 0));
    const skirt = items.find((w) => w.item.skirt);
    this.ch.handGuard = !skirt ? { update() { /* trousers need no guard */ } } : skirt.item.meshes ? this.ownGuard : this.skirtGuard(skirt.mesh!);
  }
  private add(name: string, k: Kgm, material: THREE.Material | THREE.Material[]) {
    const m = new THREE.SkinnedMesh(garmentGeometry(k, this.body.skeleton.bones.map((b) => b.name)), material); m.name = name; m.frustumCulled = false; m.bindMode = this.body.bindMode; m.userData.keepMaterial = 1;
    this.body.parent!.add(m); m.position.copy(this.body.position); m.quaternion.copy(this.body.quaternion); m.scale.copy(this.body.scale);
    m.bind(this.body.skeleton, this.body.bindMatrix);
    return m;
  }
  /** Her skin's shading is stored on her vertices: the skin under her clothes takes it from the nearest of them. */
  private tint(m: THREE.SkinnedMesh) {
    const g = m.geometry, P = g.getAttribute('position'), B = this.body.geometry.getAttribute('position'), near = nearest(B.count, (i, c) => B.getComponent(i, c), P.count, (i, c) => P.getComponent(i, c));
    for (const n of ['color', 'color_1', 'uv1']) {
      const src = this.body.geometry.getAttribute(n) as THREE.BufferAttribute | undefined; if (!src) continue;
      const out = new Float32Array(P.count * src.itemSize);
      for (let i = 0; i < P.count; i++) for (let k = 0; k < src.itemSize; k++) out[i * src.itemSize + k] = src.getComponent(near[i]!, k);
      g.setAttribute(n, new THREE.BufferAttribute(out, src.itemSize));
    }
  }
  private drop(w: Worn) { if (!w.mesh) return; w.mesh.removeFromParent(); w.mesh.geometry.dispose(); for (const m of [w.mesh.material].flat()) m.dispose(); }
  /** Necklines and ears: her neck and head differ from the wardrobe's base, so what touches them moves with the difference. */
  private async fitted(k: Kgm): Promise<Kgm> {
    const f = this.fit ??= await (await fetch(`${DIR}wardrobe/kannamma-fit.json`)).json() as { p: number[][]; d: number[][] }, P = k.arrays.position;
    for (let i = 0; i < P.length; i += 3) {
      if (P[i + 1]! < 1.035) continue;
      let w = 0, x = 0, y = 0, z = 0;
      for (let j = 0; j < f.p.length; j++) { const p = f.p[j]!, a = P[i]! - p[0]!, b = P[i + 1]! - p[1]!, c = P[i + 2]! - p[2]!, q = a * a + b * b + c * c; if (q > 0.0012) continue; const g = Math.exp(-q / 0.00008) + 1e-9, d = f.d[j]!; w += g; x += g * d[0]!; y += g * d[1]!; z += g * d[2]!; }
      if (w > 0) { P[i]! += x / w; P[i + 1]! += y / w; P[i + 2]! += z / w; }
    }
    return k;
  }
  /** Skin under clothes is not drawn, so it can never poke through. */
  private cover(shown: Set<string>) {
    const hidden = new Set<Region>([...this.worn.values()].flatMap((w) => w.item.covers ?? [])), top = shown.has('K_Top'), cardigan = shown.has('K_Cardigan');
    let cropY = Infinity;
    if (top) for (const m of this.classic) if (m.name === 'K_Top' || m.parent?.name === 'K_Top') { const a = m.geometry.getAttribute('position'); for (let i = 0; i < a.count; i++) cropY = Math.min(cropY, a.getY(i)); }
    for (const [m, rest, F] of [[this.body, false, this.full.array], [this.rest!, true, this.restFull!]] as const) {
      const g = m.geometry, si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), pos = g.getAttribute('position'), names = m.skeleton.bones.map((b) => b.name), hide = new Uint8Array(si.count), keep: number[] = [];
      for (let v = 0; v < si.count; v++) {
        let best = 0; for (let c = 1; c < 4; c++) if (sw.getComponent(v, c) > sw.getComponent(v, best)) best = c;
        const r = regionOf(names[si.getComponent(v, best)]!);
        hide[v] = hidden.has(r) || (rest && top && r === 'torso' && pos.getY(v) > cropY + 0.008) || (rest && cardigan && (r === 'upperarm' || r === 'forearm' || (r === 'torso' && pos.getY(v) > 1.02))) ? 1 : 0;
      }
      for (const w of this.worn.values()) { const h = (w.kgm?.arrays as Any)?.[rest ? 'hideRest' : 'hideBase'] as Uint8Array | undefined; if (h && h.length === hide.length) for (let v = 0; v < h.length; v++) hide[v]! |= h[v]!; }
      for (let i = 0; i < F.length; i += 3) if (!(hide[F[i]!] && hide[F[i + 1]!] && hide[F[i + 2]!])) keep.push(F[i]!, F[i + 1]!, F[i + 2]!);
      g.setIndex(keep.length ? keep : [0, 0, 0]); g.dispose();      // re-uploaded at the next frame
    }
  }
  /** The guard measures the skirt at rest: she is put there for a moment, out of any room, and back. */
  private skirtGuard(mesh: THREE.SkinnedMesh) {
    const o = this.ch.object3d as THREE.Object3D, parent = o.parent, at = o.position.clone(), q = o.quaternion.clone(), bones = this.body.skeleton.bones, keep = bones.map((b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()] as const);
    o.parent = null; o.position.set(0, 0, 0); o.quaternion.identity(); o.updateMatrixWorld(true); this.body.skeleton.pose(); o.updateMatrixWorld(true);
    const g = new HandSkirtGuard(o, [mesh]);
    bones.forEach((b, i) => { b.position.copy(keep[i]![0]); b.quaternion.copy(keep[i]![1]); b.scale.copy(keep[i]![2]); }); o.parent = parent; o.position.copy(at); o.quaternion.copy(q); o.updateMatrixWorld(true);
    return { update: (dt: number) => g.update(dt) };
  }
}
