import * as THREE from 'three';

/**
 * QA only (inspector): real hair-vs-garment intersection test on the CURRENT deformed frame.
 * Garments (cardigan / top / lining / body) are skinned on the CPU (morphs + bones), per-vertex normals are rebuilt from the
 * skinned triangles, and a 10 mm hash grid is built. Every final hair point (the collided proxy = after push + smoothing +
 * re-push, i.e. what is drawn) and every hair triangle centre is tested against the nearest garment vertex:
 *   inside  = (p - q) . n < -TOL (behind the garment surface) and within 25 mm.
 * Triangle centres catch card faces that cut through the garment between two vertices that are both outside.
 * Region = nearest skeleton segment of the garment vertex (shoulder / upper arm / chest / back / other).
 */
type Hit = { inside: number; tested: number; byHair: Record<string, number>; byGarment: Record<string, number>; byRegion: Record<string, number>; maxDepthMM: number };
const CELL = 0.01, TOL = 0.001, MAXD = 0.025;

export function hairAudit(root: THREE.Object3D, hairCol: unknown): Hit | null {
  const hc = hairCol as { parts?: { proxy: THREE.Mesh; src: THREE.SkinnedMesh }[] } | null;
  root.updateMatrixWorld(true);
  const hairMeshes: { name: string; pos: Float32Array; index: ArrayLike<number> | null; mw: THREE.Matrix4 }[] = [];
  if (hc?.parts?.length) {
    for (const p of hc.parts) { const g = p.proxy.geometry; hairMeshes.push({ name: p.proxy.name, pos: g.getAttribute('position').array as Float32Array, index: g.index ? g.index.array : null, mw: p.proxy.matrixWorld }); }
  } else return null;
  // garments, skinned
  const G: { name: string; P: Float32Array; N: Float32Array; region: Uint8Array }[] = [];
  const v = new THREE.Vector3();
  const bones = ['Spine2', 'Neck', 'LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm'].map((n) => root.getObjectByName('mixamorig' + n) ?? root.getObjectByName(n));
  const bp = bones.map((b) => (b ? b.getWorldPosition(new THREE.Vector3()) : null));
  const spine = bones[0]; const fwd = new THREE.Vector3(0, 0, 1); if (spine) fwd.applyQuaternion(spine.getWorldQuaternion(new THREE.Quaternion()));
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return;
    const nm = `${m.name} ${m.parent?.name ?? ''}`; const key = (/Cardigan|K_Top|TopLining|K_Body/.exec(nm) ?? [''])[0]; if (!key) return;
    const g = m.geometry; const n = g.getAttribute('position').count; const P = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; }
    const N = new Float32Array(n * 3); const idx = g.index ? g.index.array : null; const tn = idx ? idx.length / 3 : n / 3;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let t = 0; t < tn; t++) {
      const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
      a.fromArray(P, i1 * 3).sub(v.fromArray(P, i0 * 3)); b.fromArray(P, i2 * 3).sub(v); c.crossVectors(a, b);
      for (const k of [i0, i1, i2]) { N[k * 3] += c.x; N[k * 3 + 1] += c.y; N[k * 3 + 2] += c.z; }
    }
    for (let i = 0; i < n; i++) { v.fromArray(N, i * 3).normalize(); N[i * 3] = v.x; N[i * 3 + 1] = v.y; N[i * 3 + 2] = v.z; }
    // region per garment vertex: nearest of shoulders / upper arms (arm), else chest vs back by the spine forward axis
    const region = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      v.fromArray(P, i * 3); let r = 4;
      const dS = Math.min(bp[2] ? v.distanceTo(bp[2]) : 9, bp[3] ? v.distanceTo(bp[3]) : 9), dA = Math.min(bp[4] && bp[6] ? segDist(v, bp[4], bp[6]) : 9, bp[5] && bp[7] ? segDist(v, bp[5], bp[7]) : 9);
      if (bp[1] && v.y > bp[1].y) { region[i] = 5; continue; }                 // scalp / neck skin: roots live there, not a garment clip
      if (dA < 0.07 && dA < dS) r = 1; else if (dS < 0.09) r = 0; else if (bp[0]) r = v.clone().sub(bp[0]).dot(fwd) > 0 ? 2 : 3;
      region[i] = r;
    }
    G.push({ name: key, P, N, region });
  });
  const grid = new Map<string, [number, number][]>();
  const cell = (x: number, y: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`;
  G.forEach((g, gi) => { for (let i = 0; i < g.P.length / 3; i++) { if (g.region[i] === 5) continue; const k = cell(g.P[i * 3], g.P[i * 3 + 1], g.P[i * 3 + 2]); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push([gi, i]); } });
  const RN = ['shoulder', 'upperArm', 'chest', 'back', 'other'];
  const out: Hit = { inside: 0, tested: 0, byHair: {}, byGarment: {}, byRegion: {}, maxDepthMM: 0 };
  let cur = '';
  const test = (x: number, y: number, z: number) => {
    out.tested++;
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), cz = Math.floor(z / CELL);
    let best = MAXD * MAXD, bg = -1, bi = -1;
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) {
      const l = grid.get(`${cx + dx},${cy + dy},${cz + dz}`); if (!l) continue;
      for (const [gi, i] of l) { const P = G[gi].P; const d = (P[i * 3] - x) ** 2 + (P[i * 3 + 1] - y) ** 2 + (P[i * 3 + 2] - z) ** 2; if (d < best) { best = d; bg = gi; bi = i; } }
    }
    if (bg < 0) return;
    const g = G[bg]; const s = (x - g.P[bi * 3]) * g.N[bi * 3] + (y - g.P[bi * 3 + 1]) * g.N[bi * 3 + 1] + (z - g.P[bi * 3 + 2]) * g.N[bi * 3 + 2];
    if (s < -TOL) {
      out.inside++; out.byHair[cur] = (out.byHair[cur] ?? 0) + 1; out.byGarment[g.name] = (out.byGarment[g.name] ?? 0) + 1; const r = RN[g.region[bi]]; out.byRegion[r] = (out.byRegion[r] ?? 0) + 1;
      out.maxDepthMM = Math.max(out.maxDepthMM, -s * 1000);
    }
  };
  for (const h of hairMeshes) {
    cur = h.name;
    const n = h.pos.length / 3; const W = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { v.fromArray(h.pos, i * 3).applyMatrix4(h.mw); W[i * 3] = v.x; W[i * 3 + 1] = v.y; W[i * 3 + 2] = v.z; test(v.x, v.y, v.z); }
    const idx = h.index; const tn = idx ? idx.length / 3 : n / 3;
    for (let t = 0; t < tn; t++) {
      const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
      test((W[i0 * 3] + W[i1 * 3] + W[i2 * 3]) / 3, (W[i0 * 3 + 1] + W[i1 * 3 + 1] + W[i2 * 3 + 1]) / 3, (W[i0 * 3 + 2] + W[i1 * 3 + 2] + W[i2 * 3 + 2]) / 3);
    }
  }
  out.maxDepthMM = +out.maxDepthMM.toFixed(1);
  return out;
}

function segDist(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) {
  const ab = b.clone().sub(a); const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / (ab.lengthSq() || 1)));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}
