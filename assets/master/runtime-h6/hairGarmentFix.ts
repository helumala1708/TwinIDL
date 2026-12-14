import * as THREE from 'three';

/**
 * Local collision refinement that runs AFTER HairCollider (hairCollide.ts is unchanged).
 * HairCollider pushes the hair out of bone capsules fitted to the clothes in the rest pose; at the shoulders, upper arms
 * and when the torso twists the real cloth (skinned to several bones) leaves those capsules, and hair cards cut through it.
 * This pass tests the DRAWN hair against the real deformed garment surface:
 *  - at load: a point cloud of the cardigan / top / exposed body skin between hips and neck (one point per VOX voxel,
 *    outer garments first; body skin covered by clothes is dropped), with skin indices/weights and rest normals;
 *  - per frame: those points are skinned on the CPU (bone matrices, no morphs), hashed into a grid, and every hair vertex
 *    and hair triangle centre that is behind the surface or closer than MARGIN is pushed out along the surface normal;
 *    the correction is spread over each card (max-preserving neighbour smoothing) and a second test removes what is left.
 * stats.residual = hair points still inside after the pass (what the QA audit should also see).
 */
const VOX = 0.008, CELL = 0.015, MARGIN = 0.005, REACH = 0.03, TB = 1 << 14;
type GP = { mesh: THREE.SkinnedMesh; bp: Float32Array; bn: Float32Array; si: Uint16Array; sw: Float32Array; n: number };
type Part = { src: THREE.SkinnedMesh; proxy: THREE.Mesh; world: Float32Array; disp: Float32Array; nbOff: Int32Array; nbIdx: Int32Array; pos: THREE.BufferAttribute };
/** hair5: forward limit per long-hair vertex, in the upper-chest frame (rest offset + slack), weighted by (1 - head weight). */
type Lim = { rest: Float32Array; w: Float32Array; phase: Float32Array };

export class HairGarmentFix {
  enabled = true;
  stats = { points: 0, pushed: 0, residual: 0, ms: 0 };
  private G: GP[] = [];
  private P = new Float32Array(0); private N = new Float32Array(0); private total = 0;
  private head = new Int32Array(TB); private next = new Int32Array(0);
  private m4 = new THREE.Matrix4(); private inv = new THREE.Matrix4(); private neck: THREE.Object3D | null = null; private nv = new THREE.Vector3();

  private lims = new Map<Part, Lim>(); private chest: THREE.Object3D | null = null; private fwdL = new THREE.Vector3(0, 0, 1);
  private cm = new THREE.Matrix4(); private ci = new THREE.Matrix4(); private cq = new THREE.Quaternion();
  stats2 = { limited: 0 }; private frame = 0;

  /** hair6: subtle independent curl sway (sideways / backward only, per-card phase, tips most) + one more push pass. */
  private opt = { sway: 0, extraPass: false, lite: false };
  constructor(private root: THREE.Object3D, garments: THREE.SkinnedMesh[], private hairCol: unknown, private fwdSlack = 0, private exempt: RegExp = /Curls/, opt?: { sway?: number; extraPass?: boolean; lite?: boolean }) {
    if (opt) Object.assign(this.opt, opt);
    root.updateMatrixWorld(true);
    const neck = root.getObjectByName('mixamorigNeck') ?? root.getObjectByName('Neck'); this.neck = neck ?? null;
    const hips = root.getObjectByName('mixamorigHips') ?? root.getObjectByName('Hips');
    const yTop = neck ? neck.getWorldPosition(new THREE.Vector3()).y + 0.01 : 1e9, yBot = hips ? hips.getWorldPosition(new THREE.Vector3()).y - 0.05 : -1e9;
    const order = (m: THREE.SkinnedMesh) => (/Cardigan/.test(m.name + (m.parent?.name ?? '')) ? 0 : /K_Top|TopLining/.test(m.name + (m.parent?.name ?? '')) ? 1 : 2);
    const taken = new Set<string>(); const clothVox = new Set<string>(); const CV = 0.015;
    const cvk = (x: number, y: number, z: number) => `${x},${y},${z}`;
    const v = new THREE.Vector3(), nrm = new THREE.Vector3();
    for (const m of [...garments].sort((a, b) => order(a) - order(b))) {
      const g = m.geometry; const pa = g.getAttribute('position'); const na = g.getAttribute('normal'); const sia = g.getAttribute('skinIndex'); const swa = g.getAttribute('skinWeight');
      if (!pa || !na || !sia || !swa) continue;
      const isBody = order(m) === 2; const keep: number[] = [];
      for (let i = 0; i < pa.count; i++) {
        m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld);
        if (v.y > yTop || v.y < yBot) continue;
        const k = `${Math.floor(v.x / VOX)},${Math.floor(v.y / VOX)},${Math.floor(v.z / VOX)}`; if (taken.has(k)) continue;
        const vx = Math.floor(v.x / CV), vy = Math.floor(v.y / CV), vz = Math.floor(v.z / CV);
        if (isBody) {                                                                                   // skin under the clothes
          let covered = false;
          for (let a = -1; a <= 1 && !covered; a++) for (let b = -1; b <= 1 && !covered; b++) for (let c = -1; c <= 1 && !covered; c++) if (clothVox.has(cvk(vx + a, vy + b, vz + c))) covered = true;
          if (covered) continue;
        } else clothVox.add(cvk(vx, vy, vz));
        taken.add(k); keep.push(i);
      }
      const n = keep.length; if (!n) continue;
      const bp = new Float32Array(n * 3), bn = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      keep.forEach((i, j) => {
        v.fromBufferAttribute(pa as THREE.BufferAttribute, i).applyMatrix4(m.bindMatrix); bp.set([v.x, v.y, v.z], j * 3);
        nrm.fromBufferAttribute(na as THREE.BufferAttribute, i).transformDirection(m.bindMatrix); bn.set([nrm.x, nrm.y, nrm.z], j * 3);
        for (let c = 0; c < 4; c++) { si[j * 4 + c] = sia.getComponent(i, c); sw[j * 4 + c] = swa.getComponent(i, c); }
      });
      this.G.push({ mesh: m, bp, bn, si, sw, n }); this.total += n;
    }
    this.P = new Float32Array(this.total * 3); this.N = new Float32Array(this.total * 3); this.next = new Int32Array(this.total);
    this.stats.points = this.total;
    if (!this.total) this.enabled = false;
    // forward limit setup (hair5): rest positions of the long hair in the upper-chest (Spine2) frame + per-vertex weight
    this.chest = root.getObjectByName('mixamorigSpine2') ?? null;
    const parts = (hairCol as { parts?: Part[] } | null)?.parts;
    if (fwdSlack > 0 && this.chest && parts) {
      this.chest.updateMatrixWorld(true); this.ci.copy(this.chest.matrixWorld).invert();
      this.fwdL.set(0, 0, 1).applyQuaternion(root.getWorldQuaternion(this.cq)).applyQuaternion(this.chest.getWorldQuaternion(new THREE.Quaternion()).invert());
      for (const p of parts) {
        if (this.exempt.test(p.proxy.name)) continue;
        const g = p.src.geometry; const n = g.getAttribute('position').count; const rest = new Float32Array(n * 3); const w = new Float32Array(n);
        const si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'); const bones = p.src.skeleton.bones;
        for (let i = 0; i < n; i++) {
          p.src.getVertexPosition(i, v); v.applyMatrix4(p.src.matrixWorld).applyMatrix4(this.ci); rest.set([v.x, v.y, v.z], i * 3);
          let wh = 0; for (let c = 0; c < 4; c++) { const b = bones[si.getComponent(i, c)]; if (b && /Head$/.test(b.name)) wh += sw.getComponent(i, c); }
          w[i] = Math.max(0, Math.min(1, (1 - wh - 0.15) / 0.6));
        }
        // per-card phase: connected components over the neighbour lists
        const lab = new Int32Array(n).fill(-1); let k = 0;
        for (let s0 = 0; s0 < n; s0++) { if (lab[s0] >= 0) continue; const st = [s0]; while (st.length) { const q = st.pop()!; if (lab[q] >= 0) continue; lab[q] = k; for (let o = p.nbOff[q]; o < p.nbOff[q + 1]; o++) if (lab[p.nbIdx[o]] < 0) st.push(p.nbIdx[o]); } k++; }
        const phase = new Float32Array(n); for (let i = 0; i < n; i++) phase[i] = ((lab[i] * 2.399963) % (Math.PI * 2));
        this.lims.set(p, { rest, w, phase });
      }
    }
  }

  private hash(x: number, y: number, z: number) { return (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (TB - 1); }

  private skinGarments() {
    let o = 0; const e = this.m4.elements;
    for (const g of this.G) {
      const B = g.mesh.skeleton.boneMatrices!; this.m4.multiplyMatrices(g.mesh.matrixWorld, g.mesh.bindMatrixInverse); const M = e;
      for (let j = 0; j < g.n; j++, o++) {
        let x = 0, y = 0, z = 0, nx = 0, ny = 0, nz = 0;
        const px = g.bp[j * 3], py = g.bp[j * 3 + 1], pz = g.bp[j * 3 + 2], qx = g.bn[j * 3], qy = g.bn[j * 3 + 1], qz = g.bn[j * 3 + 2];
        for (let c = 0; c < 4; c++) {
          const w = g.sw[j * 4 + c]; if (!w) continue; const b = g.si[j * 4 + c] * 16;
          x += w * (B[b] * px + B[b + 4] * py + B[b + 8] * pz + B[b + 12]); y += w * (B[b + 1] * px + B[b + 5] * py + B[b + 9] * pz + B[b + 13]); z += w * (B[b + 2] * px + B[b + 6] * py + B[b + 10] * pz + B[b + 14]);
          nx += w * (B[b] * qx + B[b + 4] * qy + B[b + 8] * qz); ny += w * (B[b + 1] * qx + B[b + 5] * qy + B[b + 9] * qz); nz += w * (B[b + 2] * qx + B[b + 6] * qy + B[b + 10] * qz);
        }
        this.P[o * 3] = M[0] * x + M[4] * y + M[8] * z + M[12]; this.P[o * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; this.P[o * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
        let ax = M[0] * nx + M[4] * ny + M[8] * nz, ay = M[1] * nx + M[5] * ny + M[9] * nz, az = M[2] * nx + M[6] * ny + M[10] * nz; const l = Math.hypot(ax, ay, az) || 1;
        this.N[o * 3] = ax / l; this.N[o * 3 + 1] = ay / l; this.N[o * 3 + 2] = az / l;
      }
    }
    this.head.fill(-1);
    for (let i = 0; i < this.total; i++) {
      const h = this.hash(Math.floor(this.P[i * 3] / CELL), Math.floor(this.P[i * 3 + 1] / CELL), Math.floor(this.P[i * 3 + 2] / CELL));
      this.next[i] = this.head[h]; this.head[h] = i;
    }
  }

  /** signed distance of p to the nearest garment point along its normal; returns [s, pointIndex] (index -1 if none in reach) */
  private probe(x: number, y: number, z: number): [number, number] {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), cz = Math.floor(z / CELL); let best = REACH * REACH, bi = -1;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (let i = this.head[this.hash(cx + dx, cy + dy, cz + dz)]; i >= 0; i = this.next[i]) {
        const d = (this.P[i * 3] - x) ** 2 + (this.P[i * 3 + 1] - y) ** 2 + (this.P[i * 3 + 2] - z) ** 2; if (d < best) { best = d; bi = i; }
      }
    }
    if (bi < 0) return [1, -1];
    return [(x - this.P[bi * 3]) * this.N[bi * 3] + (y - this.P[bi * 3 + 1]) * this.N[bi * 3 + 1] + (z - this.P[bi * 3 + 2]) * this.N[bi * 3 + 2], bi];
  }

  update() {
    const parts = (this.hairCol as { parts?: Part[]; enabled?: boolean } | null)?.parts;
    if (!this.enabled || !parts || !(this.hairCol as { enabled?: boolean }).enabled) return;
    const t0 = performance.now(); this.frame++; this.skinGarments();
    const yCut = this.neck ? this.neck.getWorldPosition(this.nv).y + 0.04 : 1e9;
    this.inv.copy(this.root.matrixWorld).invert(); const iv = this.inv.elements;
    let pushed = 0, residual = 0, lim = 0;
    for (const p of parts) {
      const n = p.pos.count, W = p.world, D = p.disp; const F = new Float32Array(n * 3);
      for (let i = 0; i < n * 3; i++) F[i] = W[i] + D[i];
      const L = this.lims.get(p);
      if (L && this.chest) {                                                         // keep the long hair behind the shoulders
        this.cm.copy(this.chest.matrixWorld); this.ci.copy(this.cm).invert(); const ce = this.ci.elements, me = this.cm.elements;
        const fw = this.fwdL; const fx = me[0] * fw.x + me[4] * fw.y + me[8] * fw.z, fy = me[1] * fw.x + me[5] * fw.y + me[9] * fw.z, fz = me[2] * fw.x + me[6] * fw.y + me[10] * fw.z;
        const fl = Math.hypot(fx, fy, fz) || 1; const C = new Float32Array(n * 3);
        if (this.opt.sway > 0) {                                                       // subtle curl sway: side + back only
          const sx = me[0], sy = me[1], sz = me[2]; const sl = Math.hypot(sx, sy, sz) || 1; const t = performance.now() / 1000;
          for (let i = 0; i < n; i++) {
            const w = L.w[i]; if (w <= 0) continue; const a = this.opt.sway * w * w; const ph = L.phase[i];
            const side = a * Math.sin(t * 1.9 + ph) / sl, back = a * 0.6 * (0.5 + 0.5 * Math.sin(t * 1.37 + ph * 1.7)) / fl;
            F[i * 3] += sx * side - fx * back; F[i * 3 + 1] += sy * side - fy * back; F[i * 3 + 2] += sz * side - fz * back;
          }
        }
        for (let i = 0; i < n; i++) {
          if (L.w[i] <= 0) continue;
          const x = F[i * 3], y = F[i * 3 + 1], z = F[i * 3 + 2];
          const lx = ce[0] * x + ce[4] * y + ce[8] * z + ce[12], ly = ce[1] * x + ce[5] * y + ce[9] * z + ce[13], lz = ce[2] * x + ce[6] * y + ce[10] * z + ce[14];
          const dv = (lx - L.rest[i * 3]) * fw.x + (ly - L.rest[i * 3 + 1]) * fw.y + (lz - L.rest[i * 3 + 2]) * fw.z;
          if (dv > this.fwdSlack) { const k = -(dv - this.fwdSlack) * L.w[i] / fl; C[i * 3] = fx * k; C[i * 3 + 1] = fy * k; C[i * 3 + 2] = fz * k; lim++; }
        }
        for (let it = 0; it < 2; it++) {                                             // spread over the card, keep the larger pull
          const T = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) {
            const o0 = p.nbOff[i], o1 = p.nbOff[i + 1]; let sx = 0, sy = 0, sz = 0;
            for (let o = o0; o < o1; o++) { const j = p.nbIdx[o]; sx += C[j * 3]; sy += C[j * 3 + 1]; sz += C[j * 3 + 2]; }
            const m = o1 - o0 || 1; const ax = 0.5 * C[i * 3] + 0.5 * sx / m, ay = 0.5 * C[i * 3 + 1] + 0.5 * sy / m, az = 0.5 * C[i * 3 + 2] + 0.5 * sz / m;
            const own = C[i * 3] ** 2 + C[i * 3 + 1] ** 2 + C[i * 3 + 2] ** 2 >= ax * ax + ay * ay + az * az;
            T[i * 3] = own ? C[i * 3] : ax * L.w[i]; T[i * 3 + 1] = own ? C[i * 3 + 1] : ay * L.w[i]; T[i * 3 + 2] = own ? C[i * 3 + 2] : az * L.w[i];
          }
          C.set(T);
        }
        for (let i = 0; i < n * 3; i++) F[i] += C[i];
      }
      const idx = p.proxy.geometry.index?.array; const tn = idx ? idx.length / 3 : 0;
      const E = new Float32Array(n * 3);
      let passNo = -1;
      const pass = (apply: boolean) => {
        if (apply) passNo++;
        let hits = 0;
        const add = (i: number, k: number, s: number) => {
          const need = MARGIN - s; const cur = E[i * 3] * this.N[k * 3] + E[i * 3 + 1] * this.N[k * 3 + 1] + E[i * 3 + 2] * this.N[k * 3 + 2];
          if (need > cur) { const d = need - cur; E[i * 3] += this.N[k * 3] * d; E[i * 3 + 1] += this.N[k * 3 + 1] * d; E[i * 3 + 2] += this.N[k * 3 + 2] * d; }
        };
        for (let i = 0; i < n; i++) {
          if (F[i * 3 + 1] > yCut) continue;
          const [s, k] = this.probe(F[i * 3] + E[i * 3], F[i * 3 + 1] + E[i * 3 + 1], F[i * 3 + 2] + E[i * 3 + 2]);
          if (k >= 0 && s < (apply ? MARGIN : 0)) { hits++; if (apply) add(i, k, s); }
        }
        const tri = !this.opt.lite || !apply || passNo === 0;                       // lite (H6): face centres in the first push pass only (same every frame)
        for (let t = 0; tri && t < tn; t++) {
          const a = idx![t * 3], b = idx![t * 3 + 1], c = idx![t * 3 + 2];
          if (F[a * 3 + 1] > yCut && F[b * 3 + 1] > yCut && F[c * 3 + 1] > yCut) continue;
          const x = (F[a * 3] + E[a * 3] + F[b * 3] + E[b * 3] + F[c * 3] + E[c * 3]) / 3, y = (F[a * 3 + 1] + E[a * 3 + 1] + F[b * 3 + 1] + E[b * 3 + 1] + F[c * 3 + 1] + E[c * 3 + 1]) / 3, z = (F[a * 3 + 2] + E[a * 3 + 2] + F[b * 3 + 2] + E[b * 3 + 2] + F[c * 3 + 2] + E[c * 3 + 2]) / 3;
          const [s, k] = this.probe(x, y, z);
          if (k >= 0 && s < (apply ? MARGIN : 0)) { hits++; if (apply) { add(a, k, s); add(b, k, s); add(c, k, s); } }
        }
        return hits;
      };
      pushed += pass(true);
      // spread over the card (keep the larger of own / smoothed so nothing is pulled back in), then fix what is left
      const T = new Float32Array(n * 3);
      for (let it = 0; it < 2; it++) {
        for (let i = 0; i < n; i++) {
          const o0 = p.nbOff[i], o1 = p.nbOff[i + 1]; let sx = 0, sy = 0, sz = 0;
          for (let o = o0; o < o1; o++) { const j = p.nbIdx[o]; sx += E[j * 3]; sy += E[j * 3 + 1]; sz += E[j * 3 + 2]; }
          const m = o1 - o0 || 1; const ax = 0.5 * E[i * 3] + 0.5 * sx / m, ay = 0.5 * E[i * 3 + 1] + 0.5 * sy / m, az = 0.5 * E[i * 3 + 2] + 0.5 * sz / m;
          const keepOwn = E[i * 3] ** 2 + E[i * 3 + 1] ** 2 + E[i * 3 + 2] ** 2 >= ax * ax + ay * ay + az * az;
          T[i * 3] = keepOwn ? E[i * 3] : ax; T[i * 3 + 1] = keepOwn ? E[i * 3 + 1] : ay; T[i * 3 + 2] = keepOwn ? E[i * 3 + 2] : az;
        }
        E.set(T);
      }
      pass(true); if (this.opt.extraPass) pass(true); if ((this.frame & 3) === 0) residual += pass(false); else residual = this.stats.residual;
      const A = p.pos.array as Float32Array;
      for (let i = 0; i < n; i++) {
        const x = F[i * 3] + E[i * 3], y = F[i * 3 + 1] + E[i * 3 + 1], z = F[i * 3 + 2] + E[i * 3 + 2];
        A[i * 3] = iv[0] * x + iv[4] * y + iv[8] * z + iv[12]; A[i * 3 + 1] = iv[1] * x + iv[5] * y + iv[9] * z + iv[13]; A[i * 3 + 2] = iv[2] * x + iv[6] * y + iv[10] * z + iv[14];
      }
      p.pos.needsUpdate = true; p.proxy.geometry.computeVertexNormals();
    }
    this.stats = { points: this.total, pushed, residual, ms: +(performance.now() - t0).toFixed(2) }; this.stats2 = { limited: lim };
  }
}
