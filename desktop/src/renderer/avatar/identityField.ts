/**
 * The identity layer: a smooth 3D warp  phi(x) = x + sum_k w_k f_k(x),  f_k = sum_c C[k][c] * W(|x - c| / r_c).
 * One field moves every head mesh (skin, lashes, brows, eyeballs, teeth, tongue, hairline) together, and expression targets
 * are re-derived as phi(base + E) - phi(base), so whatever touched before the warp still touches after it.
 * Data: assets/identity/identity-field.json, built by tools/build_identity_field.py.
 */
export interface FieldData {
  version: number;
  controls: { key: string; group: string; label: string }[];
  centers: number[][];          // [x, y, z, radius] in rest pose, metres
  coef: number[][];             // per control: centers * 3
}
export type Weights = Record<string, number>;
const CELL = 0.03;

export class IdentityField {
  private grid = new Map<number, Int32Array>();
  private C: Float64Array;      // combined coefficients for the current weights
  private readonly lo = [Infinity, Infinity, Infinity];
  private readonly hi = [-Infinity, -Infinity, -Infinity];
  /** Jacobian of the last point() call, row major. */
  readonly J = new Float64Array(9);
  readonly out = new Float64Array(3);
  active = false;

  constructor(readonly data: FieldData, private cell = CELL) {
    this.C = new Float64Array(data.centers.length * 3);
    const cells = new Map<number, number[]>();      // cell size should be near the radii: far smaller cells cost tens of MB
    data.centers.forEach(([x, y, z, r], i) => {
      [x!, y!, z!].forEach((v, a) => { this.lo[a] = Math.min(this.lo[a]!, v - r!); this.hi[a] = Math.max(this.hi[a]!, v + r!); });
      for (let a = this.q(x! - r!); a <= this.q(x! + r!); a++) for (let b = this.q(y! - r!); b <= this.q(y! + r!); b++)
        for (let c = this.q(z! - r!); c <= this.q(z! + r!); c++) { const k = this.key(a, b, c); const l = cells.get(k); if (l) l.push(i); else cells.set(k, [i]); }
    });
    for (const [k, l] of cells) this.grid.set(k, Int32Array.from(l));
  }
  private q(v: number) { return Math.floor(v / this.cell); }
  private key(a: number, b: number, c: number) { return (a + 512) * 1048576 + (b + 512) * 1024 + (c + 512); }

  setWeights(w: Weights, residual: number[] | null = null, rk = 1) {
    this.C.fill(0);
    this.active = false;
    this.data.controls.forEach(({ key }, k) => {
      const v = w[key] ?? 0;
      if (!v) return;
      this.active = true;
      const row = this.data.coef[k]!;
      for (let i = 0; i < row.length; i++) this.C[i]! += v * row[i]!;
    });
    if (residual) { this.active = true; for (let i = 0; i < residual.length; i++) this.C[i]! += rk * residual[i]!; }
  }

  inside(x: number, y: number, z: number) {
    const { lo, hi } = this;
    return x >= lo[0]! && x <= hi[0]! && y >= lo[1]! && y <= hi[1]! && z >= lo[2]! && z <= hi[2]!;
  }

  /** whether any centre can reach this point */
  touches(x: number, y: number, z: number) { return this.inside(x, y, z) && this.grid.has(this.key(this.q(x), this.q(y), this.q(z))); }

  /** Evaluates phi into `out`; with `jac`, its Jacobian into `J`. */
  point(x: number, y: number, z: number, jac = false) {
    let dx = 0, dy = 0, dz = 0;
    const J = this.J;
    if (jac) { J.fill(0); J[0] = J[4] = J[8] = 1; }
    const list = this.inside(x, y, z) ? this.grid.get(this.key(this.q(x), this.q(y), this.q(z))) : undefined;
    if (list) for (let n = 0; n < list.length; n++) {
      const i = list[n]!, c = this.data.centers[i]!, r = c[3]!, ux = x - c[0]!, uy = y - c[1]!, uz = z - c[2]!, d2 = ux * ux + uy * uy + uz * uz;
      if (d2 >= r * r) continue;
      const s = Math.sqrt(d2) / r, t = 1 - s, w = t * t * t * t * (4 * s + 1);   // Wendland C2
      const a = this.C[i * 3]!, b = this.C[i * 3 + 1]!, e = this.C[i * 3 + 2]!;
      dx += a * w; dy += b * w; dz += e * w;
      if (jac) {
        const g = -20 * t * t * t / (r * r), gx = g * ux, gy = g * uy, gz = g * uz;
        J[0]! += a * gx; J[1]! += a * gy; J[2]! += a * gz; J[3]! += b * gx; J[4]! += b * gy; J[5]! += b * gz; J[6]! += e * gx; J[7]! += e * gy; J[8]! += e * gz;
      }
    }
    this.out[0] = x + dx; this.out[1] = y + dy; this.out[2] = z + dz;
  }
  /** Determinant of the last Jacobian; at or below zero the warp has folded. */
  det() { const J = this.J; return J[0]! * (J[4]! * J[8]! - J[5]! * J[7]!) - J[1]! * (J[3]! * J[8]! - J[5]! * J[6]!) + J[2]! * (J[3]! * J[7]! - J[4]! * J[6]!); }
}
