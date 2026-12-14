import * as THREE from 'three';

const CELL = 0.08, N = 110, HALF = (N * CELL) / 2, BODY = 0.2;
export interface P2 { x: number; z: number }
/** Where furniture stands in a room (anything between ankle and chest height), and how to walk around it. */
export class Nav {
  private full = new Uint8Array(N * N); private near = new Uint8Array(N * N);
  constructor(group: THREE.Object3D) {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
    group.updateMatrixWorld(true);
    group.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      const pos = m.geometry.getAttribute('position'), ix = m.geometry.index, n = ix ? ix.count : pos.count, at = (i: number, v: THREE.Vector3) => v.fromBufferAttribute(pos, ix ? ix.getX(i) : i).applyMatrix4(m.matrixWorld);
      if ((m.material as THREE.Material).blending === THREE.AdditiveBlending) return;      // pools of light
      for (let i = 0; i + 2 < n; i += 3) {
        at(i, a); at(i + 1, b); at(i + 2, c);
        if (Math.max(a.y, b.y, c.y) < 0.16 || Math.min(a.y, b.y, c.y) > 1.5) continue;
        const s = Math.max(1, Math.min(300, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.05)));
        for (let u = 0; u <= s; u++) for (let v = 0; v <= s - u; v++) { p.copy(a).multiplyScalar(1 - (u + v) / s).addScaledVector(b, u / s).addScaledVector(c, v / s); if (p.y >= 0.16 && p.y <= 1.5) { const k = this.key(p); if (k >= 0) this.full[k] = 1; } }
      }
    });
    const r = Math.ceil(BODY / CELL);
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) if (this.full[z * N + x]) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dz * dz <= r * r && x + dx >= 0 && x + dx < N && z + dz >= 0 && z + dz < N) this.near[(z + dz) * N + x + dx] = 1;
  }
  private key(p: P2) { const x = Math.floor((p.x + HALF) / CELL), z = Math.floor((p.z + HALF) / CELL); return x < 0 || z < 0 || x >= N || z >= N ? -1 : z * N + x; }
  private at(k: number): P2 { return { x: ((k % N) + 0.5) * CELL - HALF, z: (Math.floor(k / N) + 0.5) * CELL - HALF }; }
  private free(k: number) { return k >= 0 && !this.near[k]; }
  clear(a: P2, b: P2) { const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (CELL / 2)); for (let i = 0; i <= n; i++) if (!this.free(this.key({ x: a.x + (b.x - a.x) * i / (n || 1), z: a.z + (b.z - a.z) * i / (n || 1) }))) return false; return true; }
  /** A place she can stand, as close as possible. */
  stand(p: P2): P2 { if (this.free(this.key(p))) return p; let best = p, d = 1e9; for (let k = 0; k < N * N; k++) if (!this.near[k]) { const q = this.at(k), e = (q.x - p.x) ** 2 + (q.z - p.z) ** 2; if (e < d) { d = e; best = q; } } return best; }
  /** The corners of the shortest way (A* over the floor, then straightened). The last point is where she stops. */
  way(from: P2, to: P2): P2[] {
    const end = this.stand(to), begin = this.stand(from);
    if (this.clear(begin, end)) return [end];
    const s = this.key(begin), g = this.key(end), cost = new Float32Array(N * N).fill(1e9), prev = new Int32Array(N * N).fill(-1), done = new Uint8Array(N * N), open: number[] = [s], h = (k: number) => Math.hypot((k % N) - (g % N), Math.floor(k / N) - Math.floor(g / N));
    cost[s] = 0;
    while (open.length) {
      let bi = 0; for (let i = 1; i < open.length; i++) if (cost[open[i]!]! + h(open[i]!) < cost[open[bi]!]! + h(open[bi]!)) bi = i;
      const k = open.splice(bi, 1)[0]!; if (k === g) break; if (done[k]) continue; done[k] = 1;
      const x = k % N, z = Math.floor(k / N);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dz || x + dx < 0 || x + dx >= N || z + dz < 0 || z + dz >= N) continue; const q = (z + dz) * N + x + dx; if (!this.free(q) || done[q]) continue; const c = cost[k]! + Math.hypot(dx, dz); if (c < cost[q]!) { cost[q] = c; prev[q] = k; open.push(q); } }
    }
    if (prev[g]! < 0) return [];      // no way: better to stay than to walk through a wall
    const path: P2[] = [end]; for (let k = prev[g]!; k >= 0 && k !== s; k = prev[k]!) path.unshift(this.at(k));
    const out: P2[] = []; let here = begin, i = 0;
    while (i < path.length) { let j = path.length - 1; while (j > i && !this.clear(here, path[j]!)) j--; here = path[j]!; out.push(here); i = j + 1; }
    return out;
  }
}
