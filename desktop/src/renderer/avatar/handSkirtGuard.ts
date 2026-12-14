import * as THREE from 'three';

/**
 * hair5 candidate: keep the hands and fingers outside the animated skirt (e.g. Walk Backward swings the hands into it).
 * Runs right after the body animation (before the hair), because it changes the arm pose the hair collision depends on.
 * - Skirt: point cloud (one point per VOX voxel) with skin indices/weights + rest normals, CPU-skinned per frame.
 * - Hand probes: wrist, every finger joint and an extrapolated fingertip, per side.
 * - If any probe is inside the skirt or closer than MARGIN, the needed outward displacement (largest over the probes,
 *   along the skirt normal) is turned into a small rotation of the upper arm (Arm bone) about the shoulder: angle =
 *   |d| / |hand - shoulder|, axis = (hand - shoulder) x d. Two refinement iterations, clamped to MAXDEG, smoothed in time
 *   (fast in, slow out) so the swing stays natural; no stretching, the fingers keep their animated pose.
 * stats: probes inside before / after the correction, applied angle per side.
 */
const VOX = 0.012, CELL = 0.02, MARGIN = 0.012, MAXDEG = 48, TB = 1 << 13;
type SP = { mesh: THREE.SkinnedMesh; bp: Float32Array; bn: Float32Array; si: Uint16Array; sw: Float32Array; n: number };
type Side = { arm: THREE.Bone; probes: THREE.Object3D[]; tips: [THREE.Object3D, THREE.Object3D][]; q: THREE.Quaternion; deg: number };

export class HandSkirtGuard {
  enabled = true;
  stats = { insideBefore: 0, insideAfter: 0, degL: 0, degR: 0, ms: 0 };
  private S: SP[] = []; private total = 0; private P = new Float32Array(0); private N = new Float32Array(0);
  private head = new Int32Array(TB); private next = new Int32Array(0); private sides: Side[] = [];
  private m4 = new THREE.Matrix4(); private a = new THREE.Vector3(); private b = new THREE.Vector3(); private c = new THREE.Vector3();

  constructor(private root: THREE.Object3D, skirts: THREE.SkinnedMesh[]) {
    root.updateMatrixWorld(true);
    const v = new THREE.Vector3(), nrm = new THREE.Vector3(); const taken = new Set<string>();
    const hips = root.getObjectByName('mixamorigHips'); const hp = hips ? hips.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
    // skirt layers (outer + inner): every normal is made to point away from the hip axis, so 'inside' means toward the legs
    for (const m of skirts) {
      const g = m.geometry; const pa = g.getAttribute('position'), na = g.getAttribute('normal'), sia = g.getAttribute('skinIndex'), swa = g.getAttribute('skinWeight');
      if (!pa || !na || !sia || !swa) continue; const keep: number[] = [];
      for (let i = 0; i < pa.count; i++) {
        m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld);
        const k = `${Math.floor(v.x / VOX)},${Math.floor(v.y / VOX)},${Math.floor(v.z / VOX)}`; if (taken.has(k)) continue; taken.add(k); keep.push(i);
      }
      const n = keep.length; const bp = new Float32Array(n * 3), bn = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      keep.forEach((i, j) => {
        v.fromBufferAttribute(pa as THREE.BufferAttribute, i).applyMatrix4(m.bindMatrix); bp.set([v.x, v.y, v.z], j * 3);
        nrm.fromBufferAttribute(na as THREE.BufferAttribute, i).transformDirection(m.bindMatrix);
        m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); const nw = new THREE.Vector3().fromBufferAttribute(na as THREE.BufferAttribute, i).transformDirection(m.matrixWorld);
        if (nw.x * (v.x - hp.x) + nw.z * (v.z - hp.z) < 0) nrm.negate();
        bn.set([nrm.x, nrm.y, nrm.z], j * 3);
        for (let c = 0; c < 4; c++) { si[j * 4 + c] = sia.getComponent(i, c); sw[j * 4 + c] = swa.getComponent(i, c); }
      });
      this.S.push({ mesh: m, bp, bn, si, sw, n }); this.total += n;
    }
    this.P = new Float32Array(this.total * 3); this.N = new Float32Array(this.total * 3); this.next = new Int32Array(this.total);
    for (const s of ['Left', 'Right']) {
      const arm = root.getObjectByName(`mixamorig${s}Arm`) as THREE.Bone | undefined; const hand = root.getObjectByName(`mixamorig${s}Hand`);
      if (!arm || !hand) continue;
      const probes: THREE.Object3D[] = [hand]; const tips: [THREE.Object3D, THREE.Object3D][] = [];
      for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
        let last: THREE.Object3D | undefined, prev: THREE.Object3D | undefined;
        for (let j = 1; j <= 4; j++) { const b = root.getObjectByName(`mixamorig${s}Hand${f}${j}`); if (b) { probes.push(b); prev = last; last = b; } }
        if (last && prev) tips.push([prev, last]);
      }
      this.sides.push({ arm, probes, tips, q: new THREE.Quaternion(), deg: 0 });
    }
    if (!this.total || !this.sides.length) this.enabled = false;
  }

  private hash(x: number, y: number, z: number) { return (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (TB - 1); }

  private skin() {
    let o = 0; const M = this.m4.elements;
    for (const g of this.S) {
      g.mesh.skeleton.update(); const B = g.mesh.skeleton.boneMatrices!; this.m4.multiplyMatrices(g.mesh.matrixWorld, g.mesh.bindMatrixInverse);
      for (let j = 0; j < g.n; j++, o++) {
        let x = 0, y = 0, z = 0, nx = 0, ny = 0, nz = 0;
        const px = g.bp[j * 3], py = g.bp[j * 3 + 1], pz = g.bp[j * 3 + 2], qx = g.bn[j * 3], qy = g.bn[j * 3 + 1], qz = g.bn[j * 3 + 2];
        for (let c = 0; c < 4; c++) {
          const w = g.sw[j * 4 + c]; if (!w) continue; const b = g.si[j * 4 + c] * 16;
          x += w * (B[b] * px + B[b + 4] * py + B[b + 8] * pz + B[b + 12]); y += w * (B[b + 1] * px + B[b + 5] * py + B[b + 9] * pz + B[b + 13]); z += w * (B[b + 2] * px + B[b + 6] * py + B[b + 10] * pz + B[b + 14]);
          nx += w * (B[b] * qx + B[b + 4] * qy + B[b + 8] * qz); ny += w * (B[b + 1] * qx + B[b + 5] * qy + B[b + 9] * qz); nz += w * (B[b + 2] * qx + B[b + 6] * qy + B[b + 10] * qz);
        }
        this.P[o * 3] = M[0] * x + M[4] * y + M[8] * z + M[12]; this.P[o * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; this.P[o * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
        const ax = M[0] * nx + M[4] * ny + M[8] * nz, ay = M[1] * nx + M[5] * ny + M[9] * nz, az = M[2] * nx + M[6] * ny + M[10] * nz; const l = Math.hypot(ax, ay, az) || 1;
        this.N[o * 3] = ax / l; this.N[o * 3 + 1] = ay / l; this.N[o * 3 + 2] = az / l;
      }
    }
    this.head.fill(-1);
    for (let i = 0; i < this.total; i++) { const h = this.hash(Math.floor(this.P[i * 3] / CELL), Math.floor(this.P[i * 3 + 1] / CELL), Math.floor(this.P[i * 3 + 2] / CELL)); this.next[i] = this.head[h]; this.head[h] = i; }
  }

  /** worst penetration of the side's probes: returns [count inside, needed displacement vector (world)] */
  private worst(sd: Side, out: THREE.Vector3): number {
    out.set(0, 0, 0); let need = 0, inside = 0;
    const pts: THREE.Vector3[] = sd.probes.map((o) => o.getWorldPosition(new THREE.Vector3()));
    for (const [a, b] of sd.tips) { const pa = a.getWorldPosition(new THREE.Vector3()), pb = b.getWorldPosition(new THREE.Vector3()); pts.push(pb.clone().add(pb.clone().sub(pa).multiplyScalar(0.8))); }
    for (const p of pts) {
      const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL), cz = Math.floor(p.z / CELL); let best = 0.075 * 0.075, bi = -1;
      for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) for (let dz = -3; dz <= 3; dz++)
        for (let i = this.head[this.hash(cx + dx, cy + dy, cz + dz)]; i >= 0; i = this.next[i]) {
          const d = (this.P[i * 3] - p.x) ** 2 + (this.P[i * 3 + 1] - p.y) ** 2 + (this.P[i * 3 + 2] - p.z) ** 2; if (d < best) { best = d; bi = i; }
        }
      if (bi < 0) continue;
      const s = (p.x - this.P[bi * 3]) * this.N[bi * 3] + (p.y - this.P[bi * 3 + 1]) * this.N[bi * 3 + 1] + (p.z - this.P[bi * 3 + 2]) * this.N[bi * 3 + 2];
      if (s < 0) inside++;
      if (s < MARGIN && MARGIN - s > need) { need = MARGIN - s; out.set(this.N[bi * 3], this.N[bi * 3 + 1], this.N[bi * 3 + 2]).multiplyScalar(need); }
    }
    return inside;
  }

  update(dt: number) {
    if (!this.enabled) return;
    const t0 = performance.now(); this.root.updateMatrixWorld(true); this.skin();
    let before = 0, after = 0; const d = new THREE.Vector3(), qw = new THREE.Quaternion(), qp = new THREE.Quaternion();
    for (const sd of this.sides) {
      before += this.worst(sd, d);
      // target correction (world rotation about the shoulder), from the current animated pose
      const target = new THREE.Quaternion();
      for (let it = 0; it < 7; it++) {
        const n = this.worst(sd, d); if (d.lengthSq() < 1e-10 && n === 0) break;
        sd.arm.getWorldPosition(this.a); const hand = sd.probes[0].getWorldPosition(this.b); const r = this.c.subVectors(hand, this.a); const L = r.length() || 1;
        const axis = r.clone().cross(d); if (axis.lengthSq() < 1e-12) break; axis.normalize();
        const ang = Math.min(d.length() / L, THREE.MathUtils.degToRad(MAXDEG));
        const step = qw.setFromAxisAngle(axis, ang); target.premultiply(step);
        this.applyWorld(sd.arm, step); sd.arm.updateMatrixWorld(true); this.skin();
      }
      // undo the trial, then apply the time-smoothed correction (fast in, slow out)
      const angT = 2 * Math.acos(Math.min(1, Math.abs(target.w)));
      this.applyWorld(sd.arm, qp.copy(target).invert()); sd.arm.updateMatrixWorld(true);
      const k = angT >= THREE.MathUtils.degToRad(sd.deg) ? 1 : 1 - Math.exp(-6 * dt);                       // instant in, smooth out
      sd.q.slerp(target, k); sd.deg = THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(sd.q.w))));
      if (sd.deg > MAXDEG) sd.q.slerp(new THREE.Quaternion(), 1 - MAXDEG / sd.deg);
      this.applyWorld(sd.arm, sd.q); sd.arm.updateMatrixWorld(true);
      // what smoothing or the limit left inside is resolved now; the result is kept, so the arm eases back from there
      for (let it = 0; it < 14; it++) {
        this.skin();
        if (!this.worst(sd, d)) break;
        sd.arm.getWorldPosition(this.a); const r = this.c.subVectors(sd.probes[0].getWorldPosition(this.b), this.a), axis = r.clone().cross(d); if (axis.lengthSq() < 1e-12) break;
        const step = qw.setFromAxisAngle(axis.normalize(), Math.min((d.length() + 0.002) / (r.length() || 1), 0.35));
        sd.q.premultiply(step); this.applyWorld(sd.arm, step); sd.arm.updateMatrixWorld(true);
      }
    }
    this.skin();
    for (const sd of this.sides) after += this.worst(sd, d);
    this.stats = { insideBefore: before, insideAfter: after, degL: +this.sides[0]?.deg.toFixed(1), degR: +(this.sides[1]?.deg ?? 0).toFixed(1), ms: +(performance.now() - t0).toFixed(2) };
  }

  /** premultiply a world-space rotation onto a bone (keeps its parent) */
  private applyWorld(b: THREE.Object3D, qWorld: THREE.Quaternion) {
    const pq = b.parent ? b.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    const wq = pq.clone().multiply(b.quaternion); wq.premultiply(qWorld); b.quaternion.copy(pq.invert().multiply(wq));
  }
}
