import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { carryNormal, type BodyField } from './bodyField';
import { IdentityField, type FieldData, type Weights } from './identityField';

export interface Part {
  near?: Int32Array;      // the vertices the identity can move
  full?: ArrayLike<number>;      // the complete index, when covered skin is left out of the drawn one
  mesh: THREE.SkinnedMesh; name: string;
  base: Float32Array; normal: Float32Array | null; uv: Float32Array | null;
  morphs: { name: string; delta: Float32Array; moved: Int32Array }[];
}
export interface ApplyStats { ms: number; scale: number; minDet: number; maxMoveMm: number }

const HAIR = /Hair/;
const FACE_ONLY = /K_(Body|Brows|Eyes|Lashes|LowerLash2|UpperLash2|TeethLower|TeethUpper|Tongue)/;

const MIN_DET = 0.12;
const scaled = (w: Weights, k: number): Weights => Object.fromEntries(Object.entries(w).map(([n, v]) => [n, n === 'base.human' ? v : v * k]));
/** Garment and hair textures are far larger than the Studio can show; the face keeps full resolution. */
async function shrinkTextures(root: THREE.Object3D, max = 1024) {
  const todo = new Set<THREE.Texture>();
  root.traverse((o) => {
    for (const m of [(o as THREE.Mesh).material].flat() as THREE.MeshStandardMaterial[]) if (m && !/Skin|Human|Brow|Lash/.test(m.name))
      for (const v of Object.values(m)) if ((v as THREE.Texture)?.isTexture) todo.add(v as THREE.Texture);
  });
  for (const t of todo) {
    const img = t.image as ImageBitmap, k = max / Math.max(img?.width ?? 0, img?.height ?? 0);
    if (!(img instanceof ImageBitmap) || k >= 1) continue;
    const small = await createImageBitmap(img, { resizeWidth: Math.round(img.width * k), resizeHeight: Math.round(img.height * k), resizeQuality: 'medium', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    t.source = new THREE.Source(small);
    t.needsUpdate = true;
    img.close();
  }
}

/** The approved character with a baked identity layer and independent live expressions. */
export class AvatarModel {
  readonly object3d = new THREE.Group();
  protected parts: Part[] = [];
  protected field: IdentityField;
  protected body: BodyField | null = null;
  private tint = new THREE.Color(1, 1, 1);
  private skinBase = new Map<THREE.MeshStandardMaterial, THREE.Color>();
  expressionNames: string[] = [];

  constructor(data: FieldData) { this.field = new IdentityField(data); }

  async load(buf: ArrayBuffer) {
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    await shrinkTextures(gltf.scene);
    await this.adopt(gltf);
  }
  protected async adopt(gltf: { scene: THREE.Group }, attach?: (m: THREE.MeshStandardMaterial) => void) {
    const done = new Set<THREE.Material>();
    this.object3d.add(gltf.scene);
    const cornea: [THREE.SkinnedMesh, THREE.Material][] = [], seen = new Set<THREE.BufferGeometry>();
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      mesh.frustumCulled = false;
      for (const m of [mesh.material].flat() as THREE.MeshStandardMaterial[]) {
        if (attach ? m.userData.role === 'eye' : (m.transparent && !/Hair/.test(m.name))) {   // eyes: opaque iris pass + soft cornea layer (same rule as the approved runtime)
          const layer = m.clone();
          layer.transparent = true; layer.depthWrite = false; layer.alphaTest = 0;
          m.transparent = false; m.alphaTest = 0.5; m.depthWrite = true;
          if (attach) { layer.userData = { ...m.userData, top: 1 }; attach(layer); }      // the pass on top has its own material: without this it hid the chosen eye colour
          cornea.push([mesh, layer]);
        } else if (!attach && m.transparent) { m.transparent = false; m.depthWrite = true; m.alphaTest = 0.35; }
        approvedMaterialExtras(m);
        if (attach && !done.has(m)) { done.add(m); attach(m); }
        if (m.name === 'R_HairRigidMat') softHairEdges(m);
        if (m.name === 'P5B_SkinLite') this.skinBase.set(m, m.color.clone());
      }
      const g = mesh.geometry;
      if (seen.has(g)) return;
      seen.add(g);
      const dict = mesh.morphTargetDictionary ?? {};
      const base = Float32Array.from(g.getAttribute('position').array as Float32Array);
      const name = /^K_/.test(mesh.name) ? mesh.name : (mesh.parent?.name ?? mesh.name);
      const morphs = Object.entries(dict).map(([n, i]) => {
        const delta = Float32Array.from(g.morphAttributes.position![i]!.array as Float32Array), moved: number[] = [];
        for (let v = 0; v < delta.length; v += 3) if (delta[v] || delta[v + 1] || delta[v + 2]) moved.push(v / 3);
        return { name: n, delta, moved: Int32Array.from(moved) };
      });
      this.parts.push({ mesh, name, base, morphs,
        normal: g.getAttribute('normal') ? Float32Array.from(g.getAttribute('normal').array as Float32Array) : null,
        uv: /K_Eyes/.test(name) && g.getAttribute('uv') ? Float32Array.from(g.getAttribute('uv').array as Float32Array) : null });
    });
    for (const [mesh, mat] of cornea) {
      const layer = new THREE.SkinnedMesh(mesh.geometry, mat);
      layer.name = mesh.name + '_layer'; layer.renderOrder = 1; layer.frustumCulled = false;
      layer.bindMode = mesh.bindMode; layer.bind(mesh.skeleton, mesh.bindMatrix);
      mesh.parent!.add(layer);
    }
    this.expressionNames = [...new Set(this.parts.flatMap((p) => p.morphs.map((m) => m.name)))];
  }

  /** Bakes an identity. All-zero weights restore the approved arrays bit for bit. */
  setIdentity(w: Weights, qaNaive = false, residual: number[] | null = null): ApplyStats {   // qaNaive: negative control, leaves expressions un-warped
    const t0 = performance.now(), F = this.field;
    const scale = this.safeScale(w, residual);
    F.setWeights(scaled(w, scale), residual, scale);
    let minDet = 1, maxMove = 0;
    for (const p of this.parts) {
      const g = p.mesh.geometry, pos = g.getAttribute('position') as THREE.BufferAttribute, P = pos.array as Float32Array, b = p.base;
      const nrm = p.normal ? g.getAttribute('normal') as THREE.BufferAttribute : null, N = nrm?.array as Float32Array | undefined;
      P.set(b);
      if (N) N.set(p.normal!);
      if (F.active) for (let i = 0; i < b.length; i += 3) {
        if (!F.inside(b[i]!, b[i + 1]!, b[i + 2]!)) continue;
        F.point(b[i]!, b[i + 1]!, b[i + 2]!, true);
        P[i] = F.out[0]!; P[i + 1] = F.out[1]!; P[i + 2] = F.out[2]!;
        maxMove = Math.max(maxMove, Math.hypot(P[i]! - b[i]!, P[i + 1]! - b[i + 1]!, P[i + 2]! - b[i + 2]!));
        minDet = Math.min(minDet, F.det());
        if (N) {   // normals transform by the cofactor matrix (det * inverse transpose)
          const J = F.J, x = N[i]!, y = N[i + 1]!, z = N[i + 2]!;
          const nx = (J[4]! * J[8]! - J[5]! * J[7]!) * x + (J[5]! * J[6]! - J[3]! * J[8]!) * y + (J[3]! * J[7]! - J[4]! * J[6]!) * z;
          const ny = (J[2]! * J[7]! - J[1]! * J[8]!) * x + (J[0]! * J[8]! - J[2]! * J[6]!) * y + (J[1]! * J[6]! - J[0]! * J[7]!) * z;
          const nz = (J[1]! * J[5]! - J[2]! * J[4]!) * x + (J[2]! * J[3]! - J[0]! * J[5]!) * y + (J[0]! * J[4]! - J[1]! * J[3]!) * z;
          const l = Math.hypot(nx, ny, nz) || 1;
          N[i] = nx / l; N[i + 1] = ny / l; N[i + 2] = nz / l;
        }
      }
      pos.needsUpdate = true;
      if (nrm) nrm.needsUpdate = true;
      const dict = p.mesh.morphTargetDictionary ?? {};
      let touched = false;
      for (const m of p.morphs) {
        const D = g.morphAttributes.position![dict[m.name]!]!.array as Float32Array;
        if (m.moved.length) touched = true;
        D.set(m.delta);
        if (F.active && !qaNaive) for (const v of m.moved) {
          const i = v * 3;
          F.point(b[i]! + m.delta[i]!, b[i + 1]! + m.delta[i + 1]!, b[i + 2]! + m.delta[i + 2]!);
          D[i] = F.out[0]! - P[i]!; D[i + 1] = F.out[1]! - P[i + 1]!; D[i + 2] = F.out[2]! - P[i + 2]!;
        }
      }
      const bf = this.body;
      if (bf?.active) for (let i = 0; i < b.length; i += 3) {     // body shape: after identity, below the chin only
        bf.point(P[i]!, P[i + 1]!, P[i + 2]!, b[i + 1]!, !!N);
        P[i] = bf.out[0]!; P[i + 1] = bf.out[1]!; P[i + 2] = bf.out[2]!;
        if (N) carryNormal(N, i, bf.J);
      }
      if (p.name === 'K_Body') this.shadeMorphs(p);
      if (touched) g.dispose();   // three caches morph targets in a texture keyed by geometry: force a rebuild
      if (p.uv) this.roundIris(p);
    }
    return { ms: performance.now() - t0, scale, minDet, maxMoveMm: maxMove * 1000 };
  }

  /** While a slider is held: only the vertices that can move, no expression shapes. `identity` has its own arrays, so the next setIdentity is exact again. */
  private nudges = 0; private nudgeScale = 1;
  protected nudge(w: Weights, residual: number[] | null, body = false) {
    const F = this.field, scale = this.nudges++ % 3 ? this.nudgeScale : this.nudgeScale = this.safeScale(w, residual, 4), bf = this.body;
    F.setWeights(scaled(w, scale), residual, scale);
    for (const p of this.parts) {
      const b = p.base;
      if (!p.near) { const l: number[] = []; for (let i = 0; i < b.length; i += 3) if (F.touches(b[i]!, b[i + 1]!, b[i + 2]!)) l.push(i); p.near = Int32Array.from(l); }
      if (body ? !p.mesh.visible : !p.near.length) continue;
      const g = p.mesh.geometry, pos = g.getAttribute('position') as THREE.BufferAttribute, P = pos.array as Float32Array, nrm = p.normal ? g.getAttribute('normal') as THREE.BufferAttribute : null, N = nrm?.array as Float32Array | undefined, base = p.normal;
      const one = (i: number) => {
        F.point(b[i]!, b[i + 1]!, b[i + 2]!, !!N); let x = F.out[0]!, y = F.out[1]!, z = F.out[2]!;
        if (N) { N[i] = base![i]!; N[i + 1] = base![i + 1]!; N[i + 2] = base![i + 2]!; carryNormal(N, i, F.J); }
        if (bf?.active) { bf.point(x, y, z, b[i + 1]!, !!N); x = bf.out[0]!; y = bf.out[1]!; z = bf.out[2]!; if (N) carryNormal(N, i, bf.J); }
        P[i] = x; P[i + 1] = y; P[i + 2] = z;
      };
      if (body) for (let i = 0; i < b.length; i += 3) one(i); else for (const i of p.near) one(i);
      pos.needsUpdate = true; if (nrm) nrm.needsUpdate = true;
      if (p.uv && !body) this.roundIris(p);
    }
  }

  /** Skin shading must follow the expression: normal targets are re-derived from the baked shapes (about 40 ms). */
  private shadeMorphs(p: Part) {
    const g = p.mesh.geometry, ix = p.full ?? g.index!.array, P = g.getAttribute('position').array as Float32Array, n = P.length / 3, dict = p.mesh.morphTargetDictionary ?? {};
    if (!p.morphs.length) return;
    const weld = new Int32Array(n), seen = new Map<string, number>();      // seam vertices share one normal
    for (let v = 0; v < n; v++) { const k = `${p.base[v * 3]!.toFixed(5)},${p.base[v * 3 + 1]!.toFixed(5)},${p.base[v * 3 + 2]!.toFixed(5)}`; const s = seen.get(k); if (s === undefined) { seen.set(k, v); weld[v] = v; } else weld[v] = s; }
    const acc = (D: Float32Array | null, tris: ArrayLike<number>) => {
      const N = new Float32Array(n * 3), at = (i: number) => P[i]! + (D ? D[i]! : 0);
      for (let q = 0; q < tris.length; q++) {
        const t = tris[q]!;
        const a = ix[t]! * 3, b = ix[t + 1]! * 3, c = ix[t + 2]! * 3, ax = at(a), ay = at(a + 1), az = at(a + 2);
        const ux = at(b) - ax, uy = at(b + 1) - ay, uz = at(b + 2) - az, vx = at(c) - ax, vy = at(c + 1) - ay, vz = at(c + 2) - az;
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
        for (const i of [a, b, c]) { const w = weld[i / 3]! * 3; N[w]! += x; N[w + 1]! += y; N[w + 2]! += z; }
      }
      return N;
    };
    const old = g.morphAttributes.normal;
    g.morphAttributes.normal = p.mesh.geometry.morphAttributes.position!.map((a, i) => old?.[i] ?? new THREE.BufferAttribute(new Float32Array(a.count * 3), 3));
    for (const m of p.morphs) {
      const k = dict[m.name]!, D = g.morphAttributes.position![k]!.array as Float32Array, out = g.morphAttributes.normal[k]!.array as Float32Array;
      out.fill(0);
      if (!m.moved.length) continue;
      const hit = new Uint8Array(n), ring = new Uint8Array(n), tris: number[] = [];
      for (const v of m.moved) hit[weld[v]!] = 1;
      for (let t = 0; t < ix.length; t += 3) if (hit[weld[ix[t]!]!] || hit[weld[ix[t + 1]!]!] || hit[weld[ix[t + 2]!]!]) for (let j = 0; j < 3; j++) ring[weld[ix[t + j]!]!] = 1;
      for (let t = 0; t < ix.length; t += 3) if (ring[weld[ix[t]!]!] || ring[weld[ix[t + 1]!]!] || ring[weld[ix[t + 2]!]!]) tris.push(t);
      const A = acc(null, tris), B = acc(D, tris);
      for (let v = 0; v < n; v++) {
        const w = weld[v]! * 3;
        if (!ring[weld[v]!]) continue;
        const la = Math.hypot(A[w]!, A[w + 1]!, A[w + 2]!) || 1, lb = Math.hypot(B[w]!, B[w + 1]!, B[w + 2]!) || 1;
        for (let c = 0; c < 3; c++) out[v * 3 + c] = B[w + c]! / lb - A[w + c]! / la;
      }
    }
    for (const a of g.morphAttributes.normal) a.needsUpdate = true;
  }

  /** Fold guard: the largest factor (at most 1) on the identity weights that keeps the warp invertible on the face and on its
   *  strongest expression poses. The base release is never scaled. */
  private safeScale(w: Weights, residual: number[] | null, every = 1) {
    const F = this.field, body = this.parts.find((p) => p.name === 'K_Body' && p.morphs.length);
    if (!body || (!Object.values(w).some(Boolean) && !residual)) return 1;
    const b = body.base, pts: number[] = [];
    for (let i = 0; i < b.length; i += 6 * every) if (F.inside(b[i]!, b[i + 1]!, b[i + 2]!)) pts.push(b[i]!, b[i + 1]!, b[i + 2]!);
    for (const m of body.morphs) if (/^X_(BlinkLeft|BlinkRight|JawOpen|SmileGentle|LipPucker|MouthWide)$/.test(m.name))
      for (let n = 0; n < m.moved.length; n += 2 * every) { const i = m.moved[n]! * 3; pts.push(b[i]! + m.delta[i]!, b[i + 1]! + m.delta[i + 1]!, b[i + 2]! + m.delta[i + 2]!); }
    let k = 1;
    for (; k > 0.3; k -= 0.1) {
      F.setWeights(scaled(w, k), residual, k);
      let ok = true;
      for (let i = 0; i < pts.length && ok; i += 3) { F.point(pts[i]!, pts[i + 1]!, pts[i + 2]!, true); ok = F.det() > MIN_DET; }
      if (ok) break;
    }
    return Math.max(0.3, Math.round(k * 10) / 10);
  }

  /** The warp may stretch the eyeball; re-map its texture so the iris stays circular. Geometry (and the lid seal) is untouched. */
  private roundIris(p: Part) {
    const g = p.mesh.geometry, attr = g.getAttribute('uv') as THREE.BufferAttribute, U = attr.array as Float32Array, b = p.base, uv = p.uv!;
    const P = g.getAttribute('position').array as Float32Array;
    U.set(uv);
    if (this.field.active) for (const side of [1, -1]) {
      const ids: number[] = [];
      let zMax = -Infinity;
      for (let v = 0; v < b.length / 3; v++) if (Math.sign(b[v * 3]!) === side) { ids.push(v); zMax = Math.max(zMax, b[v * 3 + 2]!); }
      const front = ids.filter((v) => b[v * 3 + 2]! > zMax - 0.004);
      if (front.length < 6) continue;
      const mean = (A: Float32Array, k: number, s = 3) => front.reduce((a, v) => a + A[v * s + k]!, 0) / front.length;
      const c = [mean(b, 0), mean(b, 1)], q = [mean(P, 0), mean(P, 1)], u = [mean(uv, 0, 2), mean(uv, 1, 2)];
      let xx = 1e-12, yy = 1e-12, sx = 0, sy = 0, ux = 0, vy = 0;
      for (const v of front) {
        const x = b[v * 3]! - c[0]!, y = b[v * 3 + 1]! - c[1]!;
        xx += x * x; yy += y * y; sx += x * (P[v * 3]! - q[0]!); sy += y * (P[v * 3 + 1]! - q[1]!);
        ux += x * (uv[v * 2]! - u[0]!); vy += y * (uv[v * 2 + 1]! - u[1]!);
      }
      const s = Math.sqrt((sx / xx) * (sy / yy));
      for (const v of ids) {
        const z = b[v * 3 + 2]!, k = Math.min(1, Math.max(0, (z - (zMax - 0.012)) / 0.008));
        if (!k) continue;
        U[v * 2]! += k * (ux / xx) * ((P[v * 3]! - q[0]!) / s - (b[v * 3]! - c[0]!));
        U[v * 2 + 1]! += k * (vy / yy) * ((P[v * 3 + 1]! - q[1]!) / s - (b[v * 3 + 1]! - c[1]!));
      }
    }
    attr.needsUpdate = true;
  }

  /** Live layer. Unlisted expressions go to zero; identity arrays are never touched. */
  setExpression(w: Readonly<Record<string, number>>) {
    this.object3d.traverse((o) => {
      const m = o as THREE.Mesh, d = m.morphTargetDictionary;
      if (d && m.morphTargetInfluences) for (const [n, i] of Object.entries(d)) m.morphTargetInfluences[i] = w[n] ?? 0;
    });
  }

  /** Multiplies the approved skin albedo; white is the approved look. */
  setSkinTint(rgb: [number, number, number]) {
    this.tint.setRGB(...rgb);
    for (const [m, c] of this.skinBase) m.color.copy(c).multiply(this.tint);
  }
  setHairVisible(on: boolean) { this.object3d.traverse((o) => { if (HAIR.test(o.name)) o.visible = on; }); }
  setFaceOnly(on: boolean) { for (const c of this.parts) c.mesh.visible = !on || FACE_ONLY.test(c.name); }
  /** Untextured review material: shows geometry only, so colour cannot fake a resemblance. */
  setClay(on: boolean) {
    const clay = new THREE.MeshStandardMaterial({ color: 0xb9b4ae, roughness: 0.75 });
    for (const p of this.parts) {
      if (/Eyes|Lash|Brow/.test(p.name)) continue;
      p.mesh.userData.look ??= p.mesh.material;
      p.mesh.material = on ? clay : p.mesh.userData.look;
    }
  }
  /** Live rest positions of a mesh, one array per primitive (shared with the GPU: do not write). */
  positions(name: string) { return this.parts.filter((p) => p.name === name).map((p) => p.mesh.geometry.getAttribute('position').array as Float32Array); }
  protected meshesOf(names: string[]) { return this.parts.filter((p) => names.includes(p.name)).map((p) => p.mesh); }
  /** Puts every bone in its bind pose. */
  pose() { for (const p of this.parts) p.mesh.skeleton.pose(); this.object3d.updateMatrixWorld(true); }
  protected restBone(n: string, out: THREE.Vector3) {
    const sk = this.parts[0]!.mesh.skeleton, i = sk.bones.findIndex((b) => b.name === 'mixamorig' + n);
    return out.setFromMatrixPosition(new THREE.Matrix4().copy(sk.boneInverses[i]!).invert());
  }
  /** QA only: replaces rest positions, to render synthetic test people with the same renderer. */
  overridePositions(data: Record<string, number[][]>) {
    for (const [name, prims] of Object.entries(data)) {
      const parts = this.parts.filter((p) => p.name === name);
      prims.forEach((pos, i) => {
        const g = parts[i]?.mesh.geometry;
        if (!g || g.getAttribute('position').array.length !== pos.length) throw new Error(`override mismatch: ${name} ${i}`);
        (g.getAttribute('position').array as Float32Array).set(pos);
        g.getAttribute('position').needsUpdate = true;
        g.computeVertexNormals();
      });
    }
  }
  /** QA only: paints the matching parts pure magenta and everything else black, so leaks can be counted in pixels. */
  setMarker(match: string | null) {
    const on = match ? new RegExp(match) : null, hit = new THREE.MeshBasicMaterial({ color: 0xff00ff, toneMapped: false }), rest = new THREE.MeshBasicMaterial({ color: 0, toneMapped: false, side: THREE.DoubleSide });
    for (const p of this.parts) {
      p.mesh.userData.look ??= p.mesh.material;
      p.mesh.material = !on ? p.mesh.userData.look : on.test(p.name) ? hit : rest;
      if (on && /Lash|Brow|Hair/.test(p.name)) p.mesh.visible = false; else if (!on || FACE_ONLY.test(p.name)) p.mesh.visible = true;
    }
    this.object3d.traverse((o) => { if (/_layer$/.test(o.name)) o.visible = !on; });
  }
  /** QA only: diagnosis switches for the approved hair. */
  hairDebug(mode: string) {
    this.object3d.traverse((o) => {
      const mesh = o as THREE.Mesh;
      for (const m of mesh.material ? [mesh.material].flat() as THREE.MeshStandardMaterial[] : []) {
        if (!/R_Hair/.test(m.name)) continue;
        if (mode === 'opaque') { m.alphaTest = 0; m.alphaToCoverage = false; m.onBeforeCompile = () => {}; m.customProgramCacheKey = () => 'dbg'; m.map = null; m.color.set(0x4a2c1c); }
        if (mode === 'front') m.side = THREE.FrontSide;
        if (mode === 'islands') { m.map = null; m.alphaTest = 0; m.onBeforeCompile = () => {}; m.customProgramCacheKey = () => 'dbg'; m.vertexColors = true; }
        if (mode === 'nocap' && /Cap/.test(m.name)) mesh.visible = false;
        if (mode === 'caponly' && !/Cap/.test(m.name)) mesh.visible = false;
        m.needsUpdate = true;
      }
    });
  }
  /** Read-only copies for validation. */
  snapshot(name: string) {
    return this.parts.filter((p) => p.name === name).map((p) => ({
      tri: Array.from(p.mesh.geometry.index!.array), pos: Array.from(p.mesh.geometry.getAttribute('position').array),
      morphs: Object.fromEntries(p.morphs.map((m) => [m.name, Array.from(p.mesh.geometry.morphAttributes.position![p.mesh.morphTargetDictionary![m.name]!]!.array)])) }));
  }
  /** FNV-1a over every live base array and morph target: equality means bit-identical geometry. */
  hash(includeMorphs = true) {
    let h = 0x811c9dc5;
    const eat = (A: ArrayLike<number> & { buffer: ArrayBufferLike; byteOffset: number; byteLength: number }) => {
      const u = new Uint8Array(A.buffer, A.byteOffset, A.byteLength);
      for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i]!, 0x01000193);
    };
    for (const p of this.parts) {
      const g = p.mesh.geometry;
      eat(g.getAttribute('position').array as Float32Array);
      if (p.normal) eat(g.getAttribute('normal').array as Float32Array);
      if (p.uv) eat(g.getAttribute('uv').array as Float32Array);
      if (includeMorphs) for (const a of g.morphAttributes.position ?? []) eat(a.array as Float32Array);
    }
    return (h >>> 0).toString(16);
  }
  originalHash() {
    const w = this.field.active;
    if (w) throw new Error('neutral only');
    let h = 0x811c9dc5;
    for (const p of this.parts) for (const A of [p.base, p.normal, p.uv, ...p.morphs.map((m) => m.delta)]) if (A) {
      const u = new Uint8Array(A.buffer);
      for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i]!, 0x01000193);
    }
    return (h >>> 0).toString(16);
  }
  dispose() {
    for (const p of this.parts) { p.mesh.skeleton.dispose(); p.base = p.normal = p.uv = new Float32Array(0); p.morphs.length = 0; p.mesh.userData = {}; }
    this.object3d.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      if ((m as THREE.SkinnedMesh).isSkinnedMesh) (m as THREE.SkinnedMesh).skeleton.dispose();
      for (const x of m.material ? [m.material].flat() as THREE.MeshStandardMaterial[] : []) { for (const v of Object.values(x)) if ((v as THREE.Texture)?.isTexture) (v as THREE.Texture).dispose(); x.dispose(); }
    });
  }
}

/** Ported from the H6 snapshot (assets/master/runtime-h6/glbCharacter.ts): cut-outs, hosiery. */
function approvedMaterialExtras(m: THREE.MeshStandardMaterial) {
  for (const v of Object.values(m)) {
    const t = v as THREE.Texture;
    if (!t?.isTexture || t.userData.kFree) continue;
    t.userData.kFree = true;
    t.onUpdate = () => { const img = t.image as unknown; if (img instanceof ImageBitmap) img.close(); };   // keep only the GPU copy
  }
  const x = m.userData as { kAlphaCut?: number; kA2C?: number; kDenier?: number[] };
  if (typeof x.kAlphaCut === 'number' && m.alphaTest > 0) m.alphaTest = x.kAlphaCut;
  if (x.kA2C) m.alphaToCoverage = true;
  const d = x.kDenier;
  if (Array.isArray(d) && d.length >= 4) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.kDenierCol = { value: new THREE.Vector3(d[0], d[1], d[2]) };
      sh.uniforms.kDenierPow = { value: d[3] };
      sh.fragmentShader = 'uniform vec3 kDenierCol;\nuniform float kDenierPow;\n' + sh.fragmentShader.replace('#include <map_fragment>',
        '#include <map_fragment>\n{ float kF = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));\n diffuseColor.rgb = mix(diffuseColor.rgb, kDenierCol, pow(kF, kDenierPow)); }');
    };
    m.customProgramCacheKey = () => 'kDenier';
  }
}
function softHairEdges(m: THREE.MeshStandardMaterial) {
  m.alphaTest = 0; m.alphaToCoverage = true; m.transparent = false; m.depthWrite = true;
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>',
      'diffuseColor.a = smoothstep(0.12, 0.5, diffuseColor.a);\nif (diffuseColor.a < 0.004) discard;\n#include <alphatest_fragment>');
  };
  m.customProgramCacheKey = () => 'kSoftHair';
}
