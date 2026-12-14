// @ts-nocheck  Reaches into the verbatim H5 classes on purpose: same inputs, same outputs, less work.
import * as THREE from 'three';
import { HairCollider } from '../../../engine/original/renderer/character/hairCollide';
import { HairGarmentFix } from '../../../engine/original/renderer/character/hairGarmentFix';
import { HandSkirtGuard } from '../../../engine/original/renderer/character/handSkirtGuard';

/**
 * The same arithmetic as the approved H5 classes, without objects created per vertex. Every constant and every order of operations is theirs.
 * `npm run smoke` (KP_ONLY=kannamma) compares them vertex by vertex with the original files while she dances.
 */
const ANG = 24, SEG = 4, CELL = 0.015, MARGIN = 0.005, REACH = 0.03;

/** Same result as BufferGeometry.computeVertexNormals for an indexed mesh, on plain arrays. */
function normals(g) {
  const P = g.attributes.position.array, I = g.index.array, n = g.attributes.normal, N = n.array;
  N.fill(0);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, bx = P[b], by = P[b + 1], bz = P[b + 2];
    const ux = P[c] - bx, uy = P[c + 1] - by, uz = P[c + 2] - bz, vx = P[a] - bx, vy = P[a + 1] - by, vz = P[a + 2] - bz;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    N[a] += x; N[a + 1] += y; N[a + 2] += z; N[b] += x; N[b + 1] += y; N[b + 2] += z; N[c] += x; N[c + 1] += y; N[c + 2] += z;
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.sqrt(N[i] * N[i] + N[i + 1] * N[i + 1] + N[i + 2] * N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  n.needsUpdate = true;
}
function smooth(D, T, off, idx, n, keep, w) {
  for (let i = 0; i < n; i++) {
    const o0 = off[i], o1 = off[i + 1], a = i * 3; let sx = 0, sy = 0, sz = 0;
    for (let o = o0; o < o1; o++) { const j = idx[o] * 3; sx += D[j]; sy += D[j + 1]; sz += D[j + 2]; }
    const m = o1 - o0 || 1, x = 0.5 * D[a] + 0.5 * sx / m, y = 0.5 * D[a + 1] + 0.5 * sy / m, z = 0.5 * D[a + 2] + 0.5 * sz / m;
    if (keep && D[a] ** 2 + D[a + 1] ** 2 + D[a + 2] ** 2 >= x * x + y * y + z * z) { T[a] = D[a]; T[a + 1] = D[a + 1]; T[a + 2] = D[a + 2]; } else { const k = w ? w[i] : 1; T[a] = x * k; T[a + 1] = y * k; T[a + 2] = z * k; }
  }
  D.set(T);
}
const _m = new THREE.Matrix4(), _w = new THREE.Matrix4();

export class FastHairCollider extends HairCollider {
  /** set when HairGarmentFix follows: it writes the final positions and normals itself */
  followed = false;
  update() {
    if (!this.enabled) return super.update();
    this.root.updateMatrixWorld(true);
    const C = this.caps.map((c) => {
      const a = c.a.getWorldPosition(new THREE.Vector3()), ax = c.b.getWorldPosition(new THREE.Vector3()).sub(a), len = ax.length(); ax.divideScalar(len || 1);
      const x = new THREE.Vector3(1, 0, 0).applyQuaternion(c.a.getWorldQuaternion(new THREE.Quaternion())); x.addScaledVector(ax, -x.dot(ax)).normalize();
      let max = 0; for (const r of c.prof) if (r > max) max = r;
      return { len, a, ax, x, y: new THREE.Vector3().crossVectors(ax, x), P: c.prof, max2: max * max };
    });
    _m.copy(this.root.matrixWorld).invert();
    const iv = _m.elements;
    for (const P of this.parts) {
      P.src.visible = false; P.proxy.visible = true;
      const n = P.pos.count, W = P.world, D = P.disp, g = P.src.geometry, si = g.attributes.skinIndex.array, sw = g.attributes.skinWeight, S = sw.array, sc = sw.normalized ? 1 / (S instanceof Uint8Array ? 255 : 65535) : 1, R = P.rest, sk = P.src.skeleton;
      P.bones ??= new Float64Array(sk.bones.length * 16);
      const B = P.bones; sk.bones.forEach((b, i) => { _w.multiplyMatrices(b.matrixWorld, sk.boneInverses[i]); B.set(_w.elements, i * 16); });
      const bm = P.src.bindMatrix.elements, e = _w.multiplyMatrices(P.src.matrixWorld, P.src.bindMatrixInverse).elements;
      for (let i = 0; i < n; i++) {
        const px = R[i * 3], py = R[i * 3 + 1], pz = R[i * 3 + 2], qx = bm[0] * px + bm[4] * py + bm[8] * pz + bm[12], qy = bm[1] * px + bm[5] * py + bm[9] * pz + bm[13], qz = bm[2] * px + bm[6] * py + bm[10] * pz + bm[14]; let x = 0, y = 0, z = 0;
        for (let c = 0; c < 4; c++) { const w = S[i * 4 + c] * sc; if (w === 0) continue; const b = si[i * 4 + c] * 16; x += w * (B[b] * qx + B[b + 4] * qy + B[b + 8] * qz + B[b + 12]); y += w * (B[b + 1] * qx + B[b + 5] * qy + B[b + 9] * qz + B[b + 13]); z += w * (B[b + 2] * qx + B[b + 6] * qy + B[b + 10] * qz + B[b + 14]); }
        W[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; W[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; W[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      }
      D.fill(0);
      this.pushFast(W, D, n, C);
      P.tmp ??= new Float32Array(n * 3);
      for (let it = 0; it < 3; it++) smooth(D, P.tmp, P.nbOff, P.nbIdx, n, false);
      this.pushFast(W, D, n, C);
      if (!this.followed) {
        const A = P.pos.array;
        for (let i = 0; i < n; i++) { const x = W[i * 3] + D[i * 3], y = W[i * 3 + 1] + D[i * 3 + 1], z = W[i * 3 + 2] + D[i * 3 + 2]; A[i * 3] = iv[0] * x + iv[4] * y + iv[8] * z + iv[12]; A[i * 3 + 1] = iv[1] * x + iv[5] * y + iv[9] * z + iv[13]; A[i * 3 + 2] = iv[2] * x + iv[6] * y + iv[10] * z + iv[14]; }
        P.pos.needsUpdate = true; normals(P.proxy.geometry);
      }
      P.proxy.matrixWorld.copy(this.root.matrixWorld);
    }
  }
  private pushFast(W, D, n, C) {
    for (let i = 0; i < n; i++) {
      let px = W[i * 3] + D[i * 3], py = W[i * 3 + 1] + D[i * 3 + 1], pz = W[i * 3 + 2] + D[i * 3 + 2];
      for (let ci = 0; ci < C.length; ci++) {
        const F = C[ci]; let vx = px - F.a.x, vy = py - F.a.y, vz = pz - F.a.z; const s = vx * F.ax.x + vy * F.ax.y + vz * F.ax.z, t = s / F.len;
        if (t < 0 || t > 1) continue;
        vx -= F.ax.x * s; vy -= F.ax.y * s; vz -= F.ax.z * s;
        const r2 = vx * vx + vy * vy + vz * vz; if (r2 >= F.max2) continue;
        const r = Math.sqrt(r2); if (r < 1e-6) continue;
        const ang = ((Math.atan2(vx * F.y.x + vy * F.y.y + vz * F.y.z, vx * F.x.x + vy * F.x.y + vz * F.x.z) / (Math.PI * 2) + 1) % 1) * ANG;
        const sf = Math.min(Math.max(t, 0), 0.999) * SEG - 0.5, s0 = Math.max(0, Math.floor(sf)), s1 = Math.min(SEG - 1, s0 + 1), fs = Math.min(Math.max(sf - s0, 0), 1), a0 = Math.floor(ang) % ANG, a1 = (a0 + 1) % ANG, fa = ang - Math.floor(ang), Q = F.P;
        const Rr = (Q[s0 * ANG + a0] * (1 - fa) + Q[s0 * ANG + a1] * fa) * (1 - fs) + (Q[s1 * ANG + a0] * (1 - fa) + Q[s1 * ANG + a1] * fa) * fs;
        if (Rr <= 0 || r >= Rr) continue;
        const k = (Rr - r) / r; D[i * 3] += vx * k; D[i * 3 + 1] += vy * k; D[i * 3 + 2] += vz * k; px += vx * k; py += vy * k; pz += vz * k;
      }
    }
  }
}
export class FastHairGarmentFix extends HairGarmentFix {
  private cells = new Int32Array(0); private hit = -1; private ox = 0; private oy = 0; private oz = 0; private sx = 0; private sy = 0; private sz = 0;
  private pool = new Int32Array(1 << 16); private used = 0; private touched: number[] = [];
  /** the points of the 27 buckets probe() looks at, in its order, kept for one frame: hair points share cells */
  private list(cx, cy, cz, at) {
    const H = this.head, X = this.next, from = this.used + 1; let o = from;
    for (let dx = -1; dx <= 1; dx++) { const hx = Math.imul(cx + dx, 73856093); for (let dy = -1; dy <= 1; dy++) { const hy = hx ^ Math.imul(cy + dy, 19349663); for (let dz = -1; dz <= 1; dz++) {
      for (let i = H[(hy ^ Math.imul(cz + dz, 83492791)) & 16383]; i >= 0; i = X[i]) { if (o >= this.pool.length) { const n = new Int32Array(this.pool.length * 2); n.set(this.pool); this.pool = n; } this.pool[o++] = i; }
    } } }
    this.pool[this.used] = o - from;
    if (at >= 0) { this.cells[at] = this.used + 1; this.touched.push(at); this.used = o; }
    return from - 1;
  }
  private near(x, y, z) {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), cz = Math.floor(z / CELL), gx = cx - this.ox, gy = cy - this.oy, gz = cz - this.oz, at = gx >= 0 && gy >= 0 && gz >= 0 && gx < this.sx && gy < this.sy && gz < this.sz ? (gx * this.sy + gy) * this.sz + gz : -1;
    this.hit = -1;
    const c = at >= 0 ? this.cells[at] : 0, h = c ? c - 1 : this.list(cx, cy, cz, at), Q = this.pool, P = this.P, end = h + 1 + Q[h]; let best = REACH * REACH, bi = -1;
    for (let q = h + 1; q < end; q++) { const i = Q[q] * 3, ax = P[i] - x, ay = P[i + 1] - y, az = P[i + 2] - z, d = ax * ax + ay * ay + az * az; if (d < best) { best = d; bi = Q[q]; } }
    if (bi < 0) return 1;
    this.hit = bi; const N = this.N;
    return (x - P[bi * 3]) * N[bi * 3] + (y - P[bi * 3 + 1]) * N[bi * 3 + 1] + (z - P[bi * 3 + 2]) * N[bi * 3 + 2];
  }
  update() {
    const parts = this.hairCol?.parts;
    if (!this.enabled || !parts || !this.hairCol.enabled) return;
    for (const g of this.G) g.mesh.skeleton.update();      // H5 read the matrices HairCollider had just refreshed
    this.frame++; this.skinGarments();
    const yCut = this.neck ? this.neck.getWorldPosition(this.nv).y + 0.04 : 1e9, N = this.N;
    this.inv.copy(this.root.matrixWorld).invert(); const iv = this.inv.elements;
    this.sx = 110; this.sy = 130; this.sz = 110; const c0 = this.root.matrixWorld.elements; this.ox = Math.floor(c0[12] / CELL) - 55; this.oy = Math.floor(c0[13] / CELL) + 10; this.oz = Math.floor(c0[14] / CELL) - 55;
    if (!this.cells.length) this.cells = new Int32Array(this.sx * this.sy * this.sz); for (const t of this.touched) this.cells[t] = 0; this.touched.length = 0; this.used = 0;
    for (const p of parts) {
      const n = p.pos.count, W = p.world, D = p.disp, F = p.F ??= new Float32Array(n * 3), E = p.E ??= new Float32Array(n * 3), T = p.T ??= new Float32Array(n * 3);
      for (let i = 0; i < n * 3; i++) F[i] = W[i] + D[i];
      const L = this.lims.get(p);
      if (L && this.chest) {
        this.cm.copy(this.chest.matrixWorld); this.ci.copy(this.cm).invert(); const ce = this.ci.elements, me = this.cm.elements, fw = this.fwdL, fx = me[0] * fw.x + me[4] * fw.y + me[8] * fw.z, fy = me[1] * fw.x + me[5] * fw.y + me[9] * fw.z, fz = me[2] * fw.x + me[6] * fw.y + me[10] * fw.z, fl = Math.hypot(fx, fy, fz) || 1, C = p.C ??= new Float32Array(n * 3);
        C.fill(0); let any = false;
        for (let i = 0; i < n; i++) {
          if (L.w[i] <= 0) continue;
          const x = F[i * 3], y = F[i * 3 + 1], z = F[i * 3 + 2], dv = (ce[0] * x + ce[4] * y + ce[8] * z + ce[12] - L.rest[i * 3]) * fw.x + (ce[1] * x + ce[5] * y + ce[9] * z + ce[13] - L.rest[i * 3 + 1]) * fw.y + (ce[2] * x + ce[6] * y + ce[10] * z + ce[14] - L.rest[i * 3 + 2]) * fw.z;
          if (dv > this.fwdSlack) { const k = -(dv - this.fwdSlack) * L.w[i] / fl; C[i * 3] = fx * k; C[i * 3 + 1] = fy * k; C[i * 3 + 2] = fz * k; any = true; }
        }
        if (any) { for (let it = 0; it < 2; it++) smooth(C, T, p.nbOff, p.nbIdx, n, true, L.w); for (let i = 0; i < n * 3; i++) F[i] += C[i]; }
      }
      const idx = p.proxy.geometry.index.array, tn = idx.length / 3;
      E.fill(0);
      const add = (i, k, s) => { const need = MARGIN - s, cur = E[i * 3] * N[k * 3] + E[i * 3 + 1] * N[k * 3 + 1] + E[i * 3 + 2] * N[k * 3 + 2]; if (need > cur) { const d = need - cur; E[i * 3] += N[k * 3] * d; E[i * 3 + 1] += N[k * 3 + 1] * d; E[i * 3 + 2] += N[k * 3 + 2] * d; } };
      const pass = () => {
        for (let i = 0; i < n; i++) { if (F[i * 3 + 1] > yCut) continue; const s = this.near(F[i * 3] + E[i * 3], F[i * 3 + 1] + E[i * 3 + 1], F[i * 3 + 2] + E[i * 3 + 2]), k = this.hit; if (k >= 0 && s < MARGIN) add(i, k, s); }
        for (let t = 0; t < tn; t++) {
          const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
          if (F[a * 3 + 1] > yCut && F[b * 3 + 1] > yCut && F[c * 3 + 1] > yCut) continue;
          const s = this.near((F[a * 3] + E[a * 3] + F[b * 3] + E[b * 3] + F[c * 3] + E[c * 3]) / 3, (F[a * 3 + 1] + E[a * 3 + 1] + F[b * 3 + 1] + E[b * 3 + 1] + F[c * 3 + 1] + E[c * 3 + 1]) / 3, (F[a * 3 + 2] + E[a * 3 + 2] + F[b * 3 + 2] + E[b * 3 + 2] + F[c * 3 + 2] + E[c * 3 + 2]) / 3), k = this.hit;
          if (k >= 0 && s < MARGIN) { add(a, k, s); add(b, k, s); add(c, k, s); }
        }
      };
      pass();
      for (let it = 0; it < 2; it++) smooth(E, T, p.nbOff, p.nbIdx, n, true);
      pass();
      const A = p.pos.array;
      for (let i = 0; i < n; i++) { const x = F[i * 3] + E[i * 3], y = F[i * 3 + 1] + E[i * 3 + 1], z = F[i * 3 + 2] + E[i * 3 + 2]; A[i * 3] = iv[0] * x + iv[4] * y + iv[8] * z + iv[12]; A[i * 3 + 1] = iv[1] * x + iv[5] * y + iv[9] * z + iv[13]; A[i * 3 + 2] = iv[2] * x + iv[6] * y + iv[10] * z + iv[14]; }
      p.pos.needsUpdate = true; normals(p.proxy.geometry);
    }
  }
}
/** Without the pass that only fills the statistics, and without skinning the skirt again when no arm bone moves it. */
export class FastHandSkirtGuard extends HandSkirtGuard {
  private armless: boolean | null = null;
  update(dt) {
    if (!this.enabled) return;
    this.root.updateMatrixWorld(true);
    this.armless ??= this.S.every((g) => { const arm = new Set(g.mesh.skeleton.bones.map((b, i) => /Arm|Hand|Shoulder/.test(b.name) ? i : -1)); for (let i = 0; i < g.si.length; i++) if (g.sw[i] && arm.has(g.si[i])) return false; return true; });
    this.skin();
    const d = new THREE.Vector3(), qw = new THREE.Quaternion(), qp = new THREE.Quaternion(), MAXDEG = 22;
    for (const sd of this.sides) {
      const target = new THREE.Quaternion();
      for (let it = 0; it < 4; it++) {
        const n = this.worst(sd, d); if (d.lengthSq() < 1e-10 && n === 0) break;
        sd.arm.getWorldPosition(this.a); const hand = sd.probes[0].getWorldPosition(this.b), r = this.c.subVectors(hand, this.a), L = r.length() || 1, axis = r.clone().cross(d); if (axis.lengthSq() < 1e-12) break; axis.normalize();
        const step = qw.setFromAxisAngle(axis, Math.min(d.length() / L, THREE.MathUtils.degToRad(MAXDEG))); target.premultiply(step);
        this.applyWorld(sd.arm, step); sd.arm.updateMatrixWorld(true); if (!this.armless) this.skin();
      }
      const angT = 2 * Math.acos(Math.min(1, Math.abs(target.w)));
      this.applyWorld(sd.arm, qp.copy(target).invert()); sd.arm.updateMatrixWorld(true);
      sd.q.slerp(target, angT >= THREE.MathUtils.degToRad(sd.deg) ? 1 : 1 - Math.exp(-6 * dt)); sd.deg = THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(sd.q.w))));
      if (sd.deg > MAXDEG) sd.q.slerp(new THREE.Quaternion(), 1 - MAXDEG / sd.deg);
      this.applyWorld(sd.arm, sd.q); sd.arm.updateMatrixWorld(true);
    }
  }
}
