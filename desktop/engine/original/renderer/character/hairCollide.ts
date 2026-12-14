import * as THREE from 'three';

/**
 * Runtime hair-vs-body/clothing collision (Three.js, no Blender physics).
 *
 * The long hair mesh is skinned to Head / HairA / HairB only, so when she turns, bends or dances it sweeps through the
 * cardigan; even in the rest pose part of it lies inside the cardigan's back. Each frame this:
 *  1. skins the hair vertices on the CPU (same bones/weights the GPU would use),
 *  2. pushes every vertex that is inside the body+garment volume back to its surface,
 *  3. smooths the push over the mesh (curl shapes kept, no crumpling), re-checks, and draws the result as a plain mesh.
 *
 * The volume is a chain of "fitted capsules" along the spine, neck and upper arms. Each capsule stores a radius PROFILE
 * (ANG angles around x SEG steps along the bone), fitted once in the rest pose to the actual cardigan, top, lining and body
 * vertices (+ MARGIN). So the hair rests on the real garment surface instead of floating on a fat cylinder.
 * Cost: ~2k vertices per frame on the CPU, well under a millisecond.
 */
const SEGS: [string, string][] = [
  ['mixamorigHips', 'mixamorigSpine'], ['mixamorigSpine', 'mixamorigSpine1'], ['mixamorigSpine1', 'mixamorigSpine2'],
  ['mixamorigSpine2', 'mixamorigNeck'], ['mixamorigNeck', 'mixamorigHead'],
  ['mixamorigLeftShoulder', 'mixamorigLeftArm'], ['mixamorigLeftArm', 'mixamorigLeftForeArm'],
  ['mixamorigRightShoulder', 'mixamorigRightArm'], ['mixamorigRightArm', 'mixamorigRightForeArm'],
];
const ANG = 24, SEG = 4, MARGIN = 0.008, EXT = 0.15, PCT = 1.0;

interface Cap { a: THREE.Object3D; b: THREE.Object3D; prof: Float32Array; }
interface HairPart { src: THREE.SkinnedMesh; proxy: THREE.Mesh; rest: Float32Array; pos: THREE.BufferAttribute;
  world: Float32Array; disp: Float32Array; nbOff: Int32Array; nbIdx: Int32Array; }

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _ax = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3();
const _v = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

export class HairCollider {
  enabled = true;
  private caps: Cap[] = [];
  private parts: HairPart[] = [];
  stats = { pushed: 0, maxPush: 0 };

  constructor(private root: THREE.Object3D, hair: THREE.SkinnedMesh[], garments: THREE.SkinnedMesh[]) {
    root.updateMatrixWorld(true);
    for (const [na, nb] of SEGS) {
      const a = root.getObjectByName(na), b = root.getObjectByName(nb);
      if (a && b) this.caps.push({ a, b, prof: new Float32Array(ANG * SEG) });
    }
    if (!this.caps.length || !hair.length) { this.enabled = false; return; }
    this.fit(garments);
    for (const src of hair) this.parts.push(this.makePart(src));
  }

  /** frame of capsule c: origin a, unit axis, x/y perpendiculars (from bone a's own X axis, so they turn with her) */
  private frame(c: Cap) {
    c.a.getWorldPosition(_a); c.b.getWorldPosition(_b);
    _ax.subVectors(_b, _a); const len = _ax.length(); _ax.divideScalar(len || 1);
    c.a.getWorldQuaternion(_q); _x.set(1, 0, 0).applyQuaternion(_q);
    _x.addScaledVector(_ax, -_x.dot(_ax)).normalize(); _y.crossVectors(_ax, _x);
    return len;
  }

  /** cylindrical coords of world point p in capsule c (frame must be set): returns [t (0..1 along), angle bin float, radius] */
  private cyl(p: THREE.Vector3, len: number): [number, number, number] {
    _v.subVectors(p, _a); const s = _v.dot(_ax); const t = s / len;
    _v.addScaledVector(_ax, -s); const r = _v.length();
    const ang = (Math.atan2(_v.dot(_y), _v.dot(_x)) / (Math.PI * 2) + 1) % 1;
    return [t, ang * ANG, r];
  }

  private skinnedWorld(m: THREE.SkinnedMesh, i: number, out: THREE.Vector3) {
    out.fromBufferAttribute(m.geometry.getAttribute('position') as THREE.BufferAttribute, i);
    m.applyBoneTransform(i, out); return out.applyMatrix4(m.matrixWorld);
  }

  private fit(garments: THREE.SkinnedMesh[]) {
    const samples: number[][][] = this.caps.map(() => Array.from({ length: ANG * SEG }, () => []));
    for (const g of garments) {
      g.skeleton.update();
      const n = g.geometry.getAttribute('position').count;
      for (let i = 0; i < n; i++) {
        this.skinnedWorld(g, i, _p);
        let best = -1, bd = 1e9, bt = 0, bang = 0, br = 0;
        this.caps.forEach((c, ci) => {
          const len = this.frame(c); const [t, ang, r] = this.cyl(_p, len);
          if (t < -EXT || t > 1 + EXT) return;
          const d = r + (t < 0 ? -t * len : t > 1 ? (t - 1) * len : 0);
          if (d < bd) { bd = d; best = ci; bt = t; bang = ang; br = r; }
        });
        if (best < 0 || br > 0.25) continue;
        const sb = Math.min(SEG - 1, Math.max(0, Math.floor(THREE.MathUtils.clamp(bt, 0, 0.999) * SEG)));
        samples[best][sb * ANG + (Math.floor(bang) % ANG)].push(br);
      }
    }
    this.caps.forEach((c, ci) => {
      const S = samples[ci];
      for (let k = 0; k < ANG * SEG; k++) {
        const v = S[k].sort((x, y) => x - y); c.prof[k] = v.length ? v[Math.min(v.length - 1, Math.floor(v.length * PCT))] : 0;
      }
      // empty bins: take the neighbouring angles' value (a garment always wraps the whole bone)
      for (let pass = 0; pass < ANG; pass++) for (let sb = 0; sb < SEG; sb++) for (let k = 0; k < ANG; k++) {
        const i = sb * ANG + k; if (c.prof[i] > 0) continue;
        const l = c.prof[sb * ANG + (k + ANG - 1) % ANG], r = c.prof[sb * ANG + (k + 1) % ANG]; if (l > 0 || r > 0) c.prof[i] = Math.max(l, r);
      }
      for (let k = 0; k < ANG * SEG; k++) if (c.prof[k] > 0) c.prof[k] += MARGIN;
    });
  }

  private radius(c: Cap, t: number, ang: number) {
    const sf = THREE.MathUtils.clamp(t, 0, 0.999) * SEG - 0.5, s0 = Math.max(0, Math.floor(sf)), s1 = Math.min(SEG - 1, s0 + 1), fs = THREE.MathUtils.clamp(sf - s0, 0, 1);
    const a0 = Math.floor(ang) % ANG, a1 = (a0 + 1) % ANG, fa = ang - Math.floor(ang);
    const P = c.prof, g = (s: number, a: number) => P[s * ANG + a];
    return (g(s0, a0) * (1 - fa) + g(s0, a1) * fa) * (1 - fs) + (g(s1, a0) * (1 - fa) + g(s1, a1) * fa) * fs;
  }

  private makePart(src: THREE.SkinnedMesh): HairPart {
    const geo = src.geometry.clone(); for (const k of Object.keys(geo.attributes)) if (k === 'skinIndex' || k === 'skinWeight') geo.deleteAttribute(k);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute; pos.setUsage(THREE.DynamicDrawUsage);
    const proxy = new THREE.Mesh(geo, src.material); proxy.name = src.name + '_collided'; proxy.frustumCulled = false;
    proxy.matrixAutoUpdate = false; proxy.renderOrder = src.renderOrder;
    this.root.add(proxy); src.visible = false;
    const n = pos.count; const sets: Set<number>[] = Array.from({ length: n }, () => new Set());
    const idx = geo.getIndex();
    const tri = (i: number) => (idx ? idx.getX(i) : i);
    const nt = (idx ? idx.count : n) / 3;
    for (let f = 0; f < nt; f++) { const a = tri(f * 3), b = tri(f * 3 + 1), c = tri(f * 3 + 2); sets[a].add(b).add(c); sets[b].add(a).add(c); sets[c].add(a).add(b); }
    // welded neighbours (split UV seams share positions)
    const key = (i: number) => `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
    const groups = new Map<string, number[]>(); for (let i = 0; i < n; i++) { const k = key(i); (groups.get(k) ?? groups.set(k, []).get(k)!).push(i); }
    for (const g of groups.values()) if (g.length > 1) for (const i of g) for (const j of g) if (i !== j) for (const q of sets[j]) sets[i].add(q);
    const nbOff = new Int32Array(n + 1); let tot = 0; for (let i = 0; i < n; i++) { nbOff[i] = tot; tot += sets[i].size; } nbOff[n] = tot;
    const nbIdx = new Int32Array(tot); for (let i = 0; i < n; i++) { let o = nbOff[i]; for (const q of sets[i]) nbIdx[o++] = q; }
    return { src, proxy, rest: (src.geometry.getAttribute('position').array as Float32Array).slice(), pos, world: new Float32Array(n * 3), disp: new Float32Array(n * 3), nbOff, nbIdx };
  }

  private push(W: Float32Array, D: Float32Array, n: number, frames: { len: number; a: THREE.Vector3; ax: THREE.Vector3; x: THREE.Vector3; y: THREE.Vector3 }[]) {
    let pushed = 0, maxP = 0;
    for (let i = 0; i < n; i++) {
      _p.set(W[i * 3] + D[i * 3], W[i * 3 + 1] + D[i * 3 + 1], W[i * 3 + 2] + D[i * 3 + 2]);
      for (let ci = 0; ci < this.caps.length; ci++) {
        const F = frames[ci]; _v.subVectors(_p, F.a); const s = _v.dot(F.ax); const t = s / F.len;
        if (t < 0 || t > 1) continue;
        _v.addScaledVector(F.ax, -s); const r = _v.length(); if (r < 1e-6) continue;
        const ang = ((Math.atan2(_v.dot(F.y), _v.dot(F.x)) / (Math.PI * 2) + 1) % 1) * ANG;
        const R = this.radius(this.caps[ci], t, ang); if (R <= 0 || r >= R) continue;
        const k = (R - r) / r; D[i * 3] += _v.x * k; D[i * 3 + 1] += _v.y * k; D[i * 3 + 2] += _v.z * k;
        _p.addScaledVector(_v, k); pushed++; maxP = Math.max(maxP, R - r);
      }
    }
    return [pushed, maxP];
  }

  update() {
    if (!this.enabled) { for (const p of this.parts) { p.src.visible = true; p.proxy.visible = false; } return; }
    this.root.updateMatrixWorld(true);
    const frames = this.caps.map((c) => { const len = this.frame(c); return { len, a: _a.clone(), ax: _ax.clone(), x: _x.clone(), y: _y.clone() }; });
    _m.copy(this.root.matrixWorld).invert();
    let pushedAll = 0, maxAll = 0;
    for (const P of this.parts) {
      P.src.visible = false; P.proxy.visible = true; P.src.skeleton.update();
      const n = P.pos.count, W = P.world, D = P.disp;
      for (let i = 0; i < n; i++) { this.skinnedWorld(P.src, i, _p); W[i * 3] = _p.x; W[i * 3 + 1] = _p.y; W[i * 3 + 2] = _p.z; }
      D.fill(0);
      this.push(W, D, n, frames);
      // smooth the push over the mesh so curls move as a whole, then make sure nothing ended up inside again
      const T = new Float32Array(n * 3);
      for (let it = 0; it < 3; it++) {
        for (let i = 0; i < n; i++) {
          const o0 = P.nbOff[i], o1 = P.nbOff[i + 1]; let sx = 0, sy = 0, sz = 0;
          for (let o = o0; o < o1; o++) { const j = P.nbIdx[o]; sx += D[j * 3]; sy += D[j * 3 + 1]; sz += D[j * 3 + 2]; }
          const m = o1 - o0 || 1;
          T[i * 3] = 0.5 * D[i * 3] + 0.5 * sx / m; T[i * 3 + 1] = 0.5 * D[i * 3 + 1] + 0.5 * sy / m; T[i * 3 + 2] = 0.5 * D[i * 3 + 2] + 0.5 * sz / m;
        }
        D.set(T);
      }
      const [pc, mp] = this.push(W, D, n, frames); pushedAll += pc; maxAll = Math.max(maxAll, mp);
      const A = P.pos.array as Float32Array;
      for (let i = 0; i < n; i++) {
        _p.set(W[i * 3] + D[i * 3], W[i * 3 + 1] + D[i * 3 + 1], W[i * 3 + 2] + D[i * 3 + 2]).applyMatrix4(_m);
        A[i * 3] = _p.x; A[i * 3 + 1] = _p.y; A[i * 3 + 2] = _p.z;
      }
      P.pos.needsUpdate = true; P.proxy.geometry.computeVertexNormals(); P.proxy.matrixWorld.copy(this.root.matrixWorld);
    }
    this.stats = { pushed: pushedAll, maxPush: maxAll };
  }
}
