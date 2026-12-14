import { IdentityField } from './identityField';

/** assets/<base>/body-field.json. The field moves skin, garments and joints together; it fades to nothing below the chin. */
export interface BodyData { version: number; base: string; top: number; hips0?: number; hipY: number; controls: { key: string; label: string }[]; centers: number[][]; plus: number[][]; minus: number[][] }
export type BodyValues = Record<string, number>;

/** Slim and full (or soft and muscular) are separate shapes, not mirror images: each half of a slider has its own field. */
export class BodyField {
  private f: IdentityField;
  height = 1;
  legs = 0;
  /** how far a point at this rest height is lifted by leg length */
  rise(y0: number) { return this.legs * Math.min(1, Math.max(0, y0 / this.data.hipY)); }
  constructor(readonly data: BodyData) {
    const keys = data.controls.filter((c) => c.key !== 'height' && c.key !== 'legs').map((c) => c.key);
    this.f = new IdentityField({ version: 1, controls: keys.flatMap((k) => [`${k}+`, `${k}-`]).map((key) => ({ key, group: 'body', label: key })), centers: data.centers, coef: keys.flatMap((_, i) => [data.plus[i]!, data.minus[i]!]) }, 0.12);
  }
  get active() { return this.f.active || this.legs !== 0; }
  set(v: BodyValues) {
    const w: Record<string, number> = {};
    for (const [k, x] of Object.entries(v)) { const c = Math.min(1, Math.max(-1, x)); if (k !== 'height' && k !== 'legs') w[c >= 0 ? `${k}+` : `${k}-`] = Math.abs(c); }
    this.f.setWeights(w);
    this.legs = 0.034 * Math.min(1, Math.max(-1, v.legs ?? 0));
    this.height = 1 + 0.09 * Math.min(1, Math.max(-1, v.height ?? 0));
  }
  readonly out = new Float64Array(3);
  readonly J = new Float64Array(9);
  /** y0: height of the point in the neutral rest pose, which decides how much of the field applies. */
  point(x: number, y: number, z: number, y0: number, jac = false) {
    const t = Math.min(1, Math.max(0, (this.data.top + 0.035 - y0) / 0.05)), k = t * t * (3 - 2 * t), F = this.f;
    if (!k) { this.out[0] = x; this.out[1] = y + this.rise(y0); this.out[2] = z; if (jac) { this.J.fill(0); this.J[0] = this.J[4] = this.J[8] = 1; } return; }
    F.point(x, y, z, jac);
    this.out[0] = x + (F.out[0]! - x) * k; this.out[1] = y + (F.out[1]! - y) * k + this.rise(y0); this.out[2] = z + (F.out[2]! - z) * k;
    if (jac) for (let i = 0; i < 9; i++) this.J[i] = (F.J[i]! - (i % 4 ? 0 : 1)) * k + (i % 4 ? 0 : 1);
  }
}
/** In place: n becomes the normal after a deformation with Jacobian J (cofactor matrix). */
export function carryNormal(N: Float32Array, i: number, J: ArrayLike<number>) {
  const x = N[i]!, y = N[i + 1]!, z = N[i + 2]!;
  const a = (J[4]! * J[8]! - J[5]! * J[7]!) * x + (J[5]! * J[6]! - J[3]! * J[8]!) * y + (J[3]! * J[7]! - J[4]! * J[6]!) * z;
  const b = (J[2]! * J[7]! - J[1]! * J[8]!) * x + (J[0]! * J[8]! - J[2]! * J[6]!) * y + (J[1]! * J[6]! - J[0]! * J[7]!) * z;
  const c = (J[1]! * J[5]! - J[2]! * J[4]!) * x + (J[2]! * J[3]! - J[0]! * J[5]!) * y + (J[0]! * J[4]! - J[1]! * J[3]!) * z;
  const l = Math.hypot(a, b, c) || 1;
  N[i] = a / l; N[i + 1] = b / l; N[i + 2] = c / l;
}
