import * as THREE from 'three';

/**
 * H6: ear-to-shoulder side hair vs the moving arms. Runs LAST in the hair chain (after HairCollider + HairGarmentFix).
 * - Region: hair vertices beside the torso (lateral offset in the upper-chest frame > LAT0) and below ear height; roots near
 *   the ears are untouched (weight ramps in over RAMP below the anchor), so they stay attached to the head.
 * - Dynamic boundaries rebuilt EVERY frame from the animated bones, per side: shoulder (Shoulder->Arm), upper arm
 *   (Arm->ForeArm), forearm (ForeArm->Hand), armpit (Arm joint -> chest side). Radii fitted once to the real cardigan sleeves
 *   / arm skin (90th percentile + margin).
 * - Continuous collision: a vertex the arm reaches is pushed out on the side it was on in the PREVIOUS frame (closest point
 *   of last frame's position on the current segment), so a fast swing cannot carry the arm through the curl.
 * - Smooth: the correction eases in fast / releases slowly (no snapping), is spread over each card (max-preserving), capped
 *   at MAXD, then a hard check keeps nothing deeper than TOL inside a boundary.
 */
const LAT0 = 0.045, RAMP = 0.05, MAXD = 0.045, TOL = 0.004, MARGIN = 0.008, JMAX = 0.012;
type Part = { src: THREE.SkinnedMesh; proxy: THREE.Mesh; pos: THREE.BufferAttribute; nbOff: Int32Array; nbIdx: Int32Array };
type Cap = { a: THREE.Object3D; b: THREE.Object3D | null; bOff?: THREE.Vector3; r: number; name: string };
type PS = { p: Part; w: Float32Array; idx: Int32Array; prev: Float32Array; prev2: Float32Array; E: Float32Array; init: number };

export class HairSideGuard {
  enabled = true;
  stats = { verts: 0, snapped: 0, pushed: 0, maxDispMM: 0, deepAfter: 0, ms: 0, caps: [] as string[] };
  private caps: Cap[] = []; private ps: PS[] = [];
  private A = new THREE.Vector3(); private B = new THREE.Vector3(); private m = new THREE.Matrix4(); private mi = new THREE.Matrix4();
  private chest: THREE.Object3D | null;

  constructor(private root: THREE.Object3D, hairCol: unknown, cloth: THREE.SkinnedMesh[]) {
    root.updateMatrixWorld(true);
    const g = (n: string) => root.getObjectByName('mixamorig' + n) ?? null;
    this.chest = g('Spine2'); const head = g('Head'); const spine1 = g('Spine1');
    const parts = (hairCol as { parts?: Part[] } | null)?.parts;
    if (!parts || !this.chest || !head) { this.enabled = false; return; }
    // capsules
    const latW = new THREE.Vector3(1, 0, 0).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
    for (const s of ['Left', 'Right']) {
      const sh = g(s + 'Shoulder'), arm = g(s + 'Arm'), fa = g(s + 'ForeArm'), hand = g(s + 'Hand');
      if (!arm || !fa) continue;
      if (sh) this.caps.push({ a: sh, b: arm, r: 0.05, name: s + ' shoulder' });
      this.caps.push({ a: arm, b: fa, r: 0.05, name: s + ' upper arm' });
      if (hand) this.caps.push({ a: fa, b: hand, r: 0.04, name: s + ' forearm' });
      if (spine1) {                                                                 // armpit: arm joint -> chest side (in Spine1 space)
        const ap = arm.getWorldPosition(new THREE.Vector3()), sp = spine1.getWorldPosition(new THREE.Vector3());
        const side = Math.sign(ap.clone().sub(sp).dot(latW)) || 1;
        const target = sp.clone().addScaledVector(latW, side * 0.08).add(new THREE.Vector3(0, 0.02, 0));
        this.caps.push({ a: arm, b: spine1, bOff: target.applyMatrix4(spine1.matrixWorld.clone().invert()), r: 0.04, name: s + ' armpit' });
      }
    }
    // fit radii to the real sleeves / arm skin (rest pose)
    const pts: { p: THREE.Vector3; bone: string }[] = []; const v = new THREE.Vector3();
    for (const m of cloth) {
      const ga = m.geometry; const n = ga.getAttribute('position').count; const si = ga.getAttribute('skinIndex'), sw = ga.getAttribute('skinWeight');
      for (let i = 0; i < n; i += 2) {
        let bw = 0, bi = 0; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bi = si.getComponent(i, k); } }
        m.getVertexPosition(i, v); pts.push({ p: v.clone().applyMatrix4(m.matrixWorld), bone: m.skeleton.bones[bi]?.name ?? '' });
      }
    }
    for (const c of this.caps) {
      this.ends(c); const ds: number[] = []; if (c.bOff) continue;                    // armpit keeps its fixed radius
      const own = new Set([c.a.name, c.b?.name ?? '']);                               // only this limb's own cloth / skin
      for (const { p, bone } of pts) { if (!own.has(bone)) continue; const [d, t] = this.segDist(p, this.A, this.B); if (t > 0.05 && t < 0.95 && d < 0.1) ds.push(d); }
      ds.sort((x, y) => x - y); const q = ds.length ? ds[Math.floor(ds.length * 0.9)] : c.r;
      const cap = /shoulder/.test(c.name) ? 0.045 : /upper/.test(c.name) ? 0.055 : 0.045;
      c.r = Math.min(cap, Math.max(0.032, q + MARGIN));
    }
    this.stats.caps = this.caps.map((c) => `${c.name} ${(c.r * 1000).toFixed(0)}mm`);
    // side-hair region per part
    const ci = this.chest.matrixWorld.clone().invert(); const latL = latW.clone().transformDirection(ci);
    const yAnchor = head.getWorldPosition(new THREE.Vector3()).y;
    for (const p of parts) {
      const n = p.pos.count; const w = new Float32Array(n); const ids: number[] = [];
      for (let i = 0; i < n; i++) {
        p.src.getVertexPosition(i, v); v.applyMatrix4(p.src.matrixWorld); const y = v.y; v.applyMatrix4(ci);
        const lat = Math.abs(v.dot(latL)); const wl = Math.min(1, Math.max(0, (lat - LAT0) / 0.03)); const wy = Math.min(1, Math.max(0, (yAnchor - y) / RAMP));
        w[i] = wl * wy; if (w[i] > 0) ids.push(i);
      }
      this.ps.push({ p, w, idx: Int32Array.from(ids), prev: new Float32Array(n * 3), prev2: new Float32Array(n * 3), E: new Float32Array(n * 3), init: 0 });
      this.stats.verts += ids.length;
    }
  }

  private ends(c: Cap) {
    c.a.getWorldPosition(this.A);
    if (c.bOff && c.b) this.B.copy(c.bOff).applyMatrix4(c.b.matrixWorld); else if (c.b) c.b.getWorldPosition(this.B);
  }
  /** distance of p to segment A-B, parameter t, closest point -> out */
  private segDist(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, out?: THREE.Vector3): [number, number] {
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z; const l2 = abx * abx + aby * aby + abz * abz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / l2));
    const cx = a.x + abx * t, cy = a.y + aby * t, cz = a.z + abz * t; if (out) out.set(cx, cy, cz);
    return [Math.hypot(p.x - cx, p.y - cy, p.z - cz), t];
  }

  update() {
    if (!this.enabled) return;
    const t0 = performance.now();
    this.m.copy(this.root.matrixWorld); this.mi.copy(this.m).invert();
    const segs = this.caps.map((c) => { this.ends(c); return { a: this.A.clone(), b: this.B.clone(), r: c.r }; });
    const chestP = this.chest!.getWorldPosition(new THREE.Vector3()); const up = new THREE.Vector3(0, 1, 0);
    const back = new THREE.Vector3(0, 0, -1).applyQuaternion(this.chest!.getWorldQuaternion(new THREE.Quaternion())).projectOnPlane(up).normalize();
    const inward = new THREE.Vector3();
    const noInward = (d: THREE.Vector3, at: THREE.Vector3) => {                       // never push into the torso: redirect back/out
      inward.subVectors(chestP, at).projectOnPlane(up); if (inward.lengthSq() < 1e-8) return; inward.normalize();
      const k = d.dot(inward); if (k > 0) { d.addScaledVector(inward, -k).addScaledVector(back, k * 0.8); if (d.lengthSq() < 1e-8) d.copy(back); d.normalize(); }
    };
    const p = new THREE.Vector3(), q = new THREE.Vector3(), c = new THREE.Vector3(), cq = new THREE.Vector3(), dir = new THREE.Vector3();
    let pushed = 0, maxD = 0, deep = 0, snapped = 0;
    for (const S of this.ps) {
      const A = S.p.pos.array as Float32Array; const n = S.p.pos.count; const W = new Float32Array(n * 3);
      if (!S.idx.length) continue;
      for (const i of S.idx) { p.fromArray(A, i * 3).applyMatrix4(this.m); W[i * 3] = p.x; W[i * 3 + 1] = p.y; W[i * 3 + 2] = p.z; }
      if (S.init === 0) { S.prev.set(W); S.prev2.set(W); }
      const T = new Float32Array(n * 3);
      for (const i of S.idx) {
        p.fromArray(W, i * 3); q.fromArray(S.prev, i * 3); let best = 0; let nx = 0, ny = 0, nz = 0;
        for (const s of segs) {
          const [d] = this.segDist(p, s.a, s.b, c); if (d >= s.r) continue;
          const [dq] = this.segDist(q, s.a, s.b, cq);
          if (dq > s.r * 0.5) dir.subVectors(q, cq).normalize();                       // continuous: stay on last frame's side
          else if (d > 1e-5) dir.subVectors(p, c).normalize(); else dir.set(0, 1, 0);
          noInward(dir, c);
          const tx = c.x + dir.x * s.r - p.x, ty = c.y + dir.y * s.r - p.y, tz = c.z + dir.z * s.r - p.z; const m2 = tx * tx + ty * ty + tz * tz;
          if (m2 > best) { best = m2; nx = tx; ny = ty; nz = tz; }
        }
        T[i * 3] = nx * S.w[i]; T[i * 3 + 1] = ny * S.w[i]; T[i * 3 + 2] = nz * S.w[i];
      }
      // spread over the card (max-preserving), then ease in fast / out slow against last frame's correction
      for (let it = 0; it < 2; it++) {
        const U = T.slice();
        for (const i of S.idx) {
          const o0 = S.p.nbOff[i], o1 = S.p.nbOff[i + 1]; let sx = 0, sy = 0, sz = 0;
          for (let o = o0; o < o1; o++) { const j = S.p.nbIdx[o]; sx += U[j * 3]; sy += U[j * 3 + 1]; sz += U[j * 3 + 2]; }
          const k = o1 - o0 || 1; const ax = (0.5 * U[i * 3] + 0.5 * sx / k) * S.w[i], ay = (0.5 * U[i * 3 + 1] + 0.5 * sy / k) * S.w[i], az = (0.5 * U[i * 3 + 2] + 0.5 * sz / k) * S.w[i];
          if (ax * ax + ay * ay + az * az > U[i * 3] ** 2 + U[i * 3 + 1] ** 2 + U[i * 3 + 2] ** 2) { T[i * 3] = ax; T[i * 3 + 1] = ay; T[i * 3 + 2] = az; }
        }
      }
      for (const i of S.idx) {
        const e0 = S.E[i * 3] ** 2 + S.E[i * 3 + 1] ** 2 + S.E[i * 3 + 2] ** 2, t2 = T[i * 3] ** 2 + T[i * 3 + 1] ** 2 + T[i * 3 + 2] ** 2;
        const k = t2 >= e0 ? 0.7 : 0.12;
        for (let a = 0; a < 3; a++) S.E[i * 3 + a] += (T[i * 3 + a] - S.E[i * 3 + a]) * k;
        let L = Math.hypot(S.E[i * 3], S.E[i * 3 + 1], S.E[i * 3 + 2]); if (L > MAXD) { for (let a = 0; a < 3; a++) S.E[i * 3 + a] *= MAXD / L; L = MAXD; }
        // temporal coherence (anti-snap): the drawn position may deviate at most JMAX (x region weight) from the constant-velocity
        // prediction, so a vertex the capsule collider flips through the body slides instead of jumping (flicker)
        p.set(W[i * 3] + S.E[i * 3], W[i * 3 + 1] + S.E[i * 3 + 1], W[i * 3 + 2] + S.E[i * 3 + 2]);
        if (S.init >= 2) {
          const px = 2 * S.prev[i * 3] - S.prev2[i * 3], py = 2 * S.prev[i * 3 + 1] - S.prev2[i * 3 + 1], pz = 2 * S.prev[i * 3 + 2] - S.prev2[i * 3 + 2];
          const dx = p.x - px, dy = p.y - py, dz = p.z - pz; const dl = Math.hypot(dx, dy, dz); const lim = JMAX / Math.max(S.w[i], 0.05);
          if (dl > lim) { const k = lim / dl; const nx = px + dx * k, ny = py + dy * k, nz = pz + dz * k; S.E[i * 3] += nx - p.x; S.E[i * 3 + 1] += ny - p.y; S.E[i * 3 + 2] += nz - p.z; p.set(nx, ny, nz); snapped++; }
        }
        // hard check: never deeper than TOL inside an arm boundary (continuous: pushed to last frame's side)
        for (const s of segs) {
          const [d] = this.segDist(p, s.a, s.b, c);
          if (d < s.r - TOL && S.w[i] > 0.5) {
            if (T[i * 3] || T[i * 3 + 1] || T[i * 3 + 2]) dir.set(T[i * 3], T[i * 3 + 1], T[i * 3 + 2]).normalize(); else dir.subVectors(p, c).normalize();
            const add = s.r - TOL - d; for (let a = 0; a < 3; a++) S.E[i * 3 + a] += dir.getComponent(a) * add; p.addScaledVector(dir, add); deep++;
          }
        }
        if (L > 1e-4) { pushed++; maxD = Math.max(maxD, L); }
      }
      for (const i of S.idx) {
        const x = W[i * 3] + S.E[i * 3], y = W[i * 3 + 1] + S.E[i * 3 + 1], z = W[i * 3 + 2] + S.E[i * 3 + 2];
        S.prev2[i * 3] = S.prev[i * 3]; S.prev2[i * 3 + 1] = S.prev[i * 3 + 1]; S.prev2[i * 3 + 2] = S.prev[i * 3 + 2];
        S.prev[i * 3] = x; S.prev[i * 3 + 1] = y; S.prev[i * 3 + 2] = z;
        p.set(x, y, z).applyMatrix4(this.mi); A[i * 3] = p.x; A[i * 3 + 1] = p.y; A[i * 3 + 2] = p.z;
      }
      S.init = Math.min(2, S.init + 1);
      S.p.pos.needsUpdate = true;                                                  // normals: already rebuilt by the cloth pass this frame
    }
    this.stats = { ...this.stats, snapped, pushed, maxDispMM: +(maxD * 1000).toFixed(1), deepAfter: deep, ms: +(performance.now() - t0).toFixed(2) };
  }
}
