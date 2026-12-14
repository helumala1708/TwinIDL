import * as THREE from 'three';
import type { HairSpec } from './hairStyles';

/**
 * Procedural hair grown from the person's own scalp. No alpha cards, so no holes, sorting or jagged cut-outs.
 *  1. Scalp: the baked head is sampled into a radius map, so hair is rebuilt for every head instead of being stretched with it.
 *  2. Guides: one smooth centre line per clump, flowing over the skull from the part, then falling clear of face, neck and shoulders.
 *  3. Strands: each guide carries a clump of fine ribbons that face the camera and taper to nothing. They are expanded on the GPU from a
 *     small texture of guide points, so thousands of strands cost the CPU nothing. Waves and curls are added there.
 *  4. Physics: guide points below the scalp follow the head with a spring and are pushed out of the skull, torso and arms.
 */
const NP = 16, TW = NP * 2 + 3;                 // points per guide; texels per guide: points, frames, parameters
const AZ = 72, EL = 40;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Math.hypot is an order of magnitude slower, and this runs a million times a second. */
const len3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);
function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export interface HeadInput {
  /** K_Body rest positions after identity baking, and garments, in model space. */
  body: Float32Array; garments: Float32Array[];
  /** Named landmarks of this person, model space. */
  lm: { top: THREE.Vector3; templeL: THREE.Vector3; templeR: THREE.Vector3; sideL: THREE.Vector3; sideR: THREE.Vector3; chin: THREE.Vector3; browL: THREE.Vector3; browR: THREE.Vector3; jawL: THREE.Vector3; jawR: THREE.Vector3; eye: THREE.Vector3 };
  neckY: number; shoulderY: number;
}
export interface Capsule { a: THREE.Object3D; b: THREE.Object3D; r: number }
interface Guide { len: number; p: Float32Array; tips: number; fixed: number; width: number; phase: number; rnd: number; root: number; wave: number; curl: number; freq: number; taper: number; face: boolean; amp0: number; clump: number }

export class Hair {
  readonly group = new THREE.Group();
  readonly stats = { locks: 0, triangles: 0, ms: 0 };
  private guides: Guide[] = [];
  private pos = new Float32Array(0);           // simulated guide points, model space
  private prev = new Float32Array(0);
  private locks: THREE.Mesh | null = null;
  private cap: THREE.Mesh | null = null;
  private mat: THREE.MeshStandardMaterial;
  private capMat: THREE.MeshStandardMaterial;
  private u = { uRoot: { value: new THREE.Vector3() }, uCol: { value: new THREE.Vector3() }, uHigh: { value: new THREE.Vector3() }, uHighAmt: { value: 0 }, uSpec: { value: 1 }, uG: { value: null as THREE.DataTexture | null }, uW: { value: 0.0014 } };
  private C = new THREE.Vector3();
  private R = new Float32Array(AZ * EL);
  private T: { y0: number; dy: number; n: number; cx: number; cz: Float32Array; r: Float32Array } | null = null;
  private NR = 20;                             // rings per strand: more where the hair bends more
  private tex = new Float32Array(0);
  private H0inv = new THREE.Matrix4();
  private H = new THREE.Matrix4();
  private init = false;
  private Hp = new THREE.Matrix4();
  physics = true;
  private spec: HairSpec | null = null;

  /** set by the player when the clip wrapped this frame: a visible jump there is a cut, and hair settles instead of whipping */
  looped = false;
  private torsoTop = 0;
  private S0inv = new THREE.Matrix4();
  private B0inv = new THREE.Matrix4();
  constructor(private root: THREE.Object3D, private head: THREE.Object3D, private capsules: Capsule[], private chest: THREE.Object3D | null = null, private belly: THREE.Object3D | null = null) {
    this.mat = this.material(true);
    this.capMat = this.material();
    this.capMat.side = THREE.DoubleSide;
    this.group.name = 'ProceduralHair';
  }
  private material(strands = false) {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0, side: strands ? THREE.DoubleSide : THREE.FrontSide });
    m.envMapIntensity = 0.45;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.u);
      const vary = 'varying vec3 vT; varying vec4 vK; varying vec3 vS; varying float vU;\n';
      if (strands) {
        sh.vertexShader = vary + `uniform highp sampler2D uG; attribute vec4 aB; attribute vec2 aC; uniform float uW;
vec4 kG(int x, int g) { return texelFetch(uG, ivec2(x, g), 0); }
vec3 kPv;
` + sh.vertexShader.replace('#include <beginnormal_vertex>', `
int g = int(position.x + 0.5); float t = position.y * aB.w;
vec4 A = kG(${NP * 2}, g), B2 = kG(${NP * 2 + 1}, g), C2 = kG(${NP * 2 + 2}, g);   // phase freq wave curl | len width taper rnd | amp0 root dir clump
float f = t * ${(NP - 1).toFixed(1)}; int i1 = int(min(floor(f), ${(NP - 2).toFixed(1)})); float x = f - float(i1), x2 = x * x, x3 = x2 * x;
vec3 p0 = kG(max(i1 - 1, 0), g).xyz, p1 = kG(i1, g).xyz, p2 = kG(i1 + 1, g).xyz, p3 = kG(min(i1 + 2, ${NP - 1}), g).xyz;
vec3 c = 0.5 * (2.0 * p1 + (p2 - p0) * x + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * x2 + (3.0 * p1 - p0 - 3.0 * p2 + p3) * x3);
vec3 tg = normalize((p2 - p0) + (4.0 * p0 - 10.0 * p1 + 8.0 * p2 - 2.0 * p3) * x + (9.0 * p1 - 3.0 * p0 - 9.0 * p2 + 3.0 * p3) * x2 + (p2 - p1) * 0.001);
vec3 n = normalize(mix(kG(${NP} + i1, g).xyz, kG(${NP} + i1 + 1, g).xyz, x)); n = normalize(n - tg * dot(n, tg)); vec3 b = cross(tg, n);
float ramp = smoothstep(C2.x * 0.4, C2.x + 0.3, t), ph = A.x + aC.x + C2.z * t * B2.x * A.y * 6.2832, sw = sin(ph), cw = cos(ph), soft = mix(1.0, 0.78, smoothstep(0.75, 1.0, t)) * aC.y * ramp;
float tight = A.w > 0.0 ? mix(1.0, C2.w, smoothstep(0.02, 0.32, t)) : mix(1.0, C2.w, smoothstep(0.35, 1.0, t));
float ob = aB.x * B2.y * tight + (A.z + A.w) * sw * soft, on = aB.y * B2.y * 0.42 * tight + (A.z * 0.25 + A.w) * cw * soft + A.w * 0.55 * ramp;
vec3 pos3 = c + b * ob + n * on;
float dk = A.y * 6.2832 * C2.z;
vec3 td = normalize(tg + b * (A.z + A.w) * cw * soft * dk - n * (A.z * 0.25 + A.w) * sw * soft * dk);
vec3 objectNormal = normalize(n + 0.45 * (b * sw + n * cw) * step(0.0001, A.w) + b * aB.x * 0.25);
float hw = uW * (0.75 + 0.5 * aB.z) * mix(C2.y, 1.0, smoothstep(0.0, 0.022, t * B2.x)) * mix(1.0, 0.08, pow(smoothstep(B2.z, 1.0, position.y), 1.3));
kPv = (modelViewMatrix * vec4(pos3, 1.0)).xyz;
vec3 tv = normalize((modelViewMatrix * vec4(td, 0.0)).xyz), sv = cross(tv, normalize(-kPv)); sv /= max(length(sv), 0.05);
hw = max(hw, -kPv.z * 0.00022); kPv += sv * position.z * hw;
vT = tv; vS = sv; vU = position.z; vK = vec4(position.y, aB.z * 5.0 + aB.x, B2.w, mix(0.42, 1.0, smoothstep(0.0, 0.25, t)) * mix(0.6, 1.0, clamp(0.5 + aB.y * 0.5, 0.0, 1.0)) * mix(1.0, 0.72 + 0.28 * cw, step(0.0001, A.w)));`)
          .replace('#include <begin_vertex>', 'vec3 transformed = pos3;').replace('#include <project_vertex>', 'vec4 mvPosition = vec4(kPv, 1.0); gl_Position = projectionMatrix * mvPosition;');
      } else sh.vertexShader = vary + 'attribute vec3 aT; attribute vec4 aK;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvT = normalize(normalMatrix * aT); vK = aK; vS = vec3(0.0); vU = 0.0;');
      sh.fragmentShader = `uniform vec3 uRoot, uCol, uHigh; uniform float uHighAmt, uSpec; varying vec3 vT; varying vec4 vK; varying vec3 vS; varying float vU;
float kN(float x) { return fract(sin(x * 91.17) * 4375.85); }
float kS(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(kN(i), kN(i + 1.0), f); }
` + sh.fragmentShader.replace('#include <map_fragment>', `
float kU = vK.y * 7.0 + vK.z * 37.0 + vU * 1.3;
float kFib = 0.5 * kS(kU) + 0.3 * kS(kU * 2.7 + vK.x * 1.2) + 0.2 * kS(kU * 6.1 - vK.x * 2.0);
vec3 kC = mix(uRoot, uCol, smoothstep(0.0, 0.4, vK.x));
kC = mix(kC, uHigh, uHighAmt * smoothstep(0.45, 0.9, vK.z * 0.55 + kFib * 0.6) * smoothstep(0.05, 0.5, vK.x));
diffuseColor.rgb = kC * (0.72 + 0.56 * kFib) * vK.w;`)
          .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(normalize(vNormal) + vS * vU * 0.45);')
          .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
material.specularColor *= 0.3; material.specularF90 = 0.12;`)
          .replace('#include <opaque_fragment>', `
{ vec3 T = normalize(vT), V = normalize(vViewPosition); vec3 L = normalize((viewMatrix * vec4(-0.35, 0.95, 0.75, 0.0)).xyz); vec3 Hh = normalize(L + V);
  float sh = (kFib - 0.5) * 0.28; vec3 T1 = normalize(T + normal * (sh + 0.06)), T2 = normalize(T + normal * (sh - 0.14));
  float a = dot(T1, Hh), b = dot(T2, Hh); float s1 = pow(max(0.0, 1.0 - a * a), 38.0), s2 = pow(max(0.0, 1.0 - b * b), 12.0);
  float lit = smoothstep(-0.1, 0.6, dot(normal, L));
  outgoingLight += uSpec * lit * vK.w * (s1 * (0.04 + 0.20 * uCol) + s2 * 0.45 * kC); }
#include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => (strands ? 'kHairP22' : 'kHairCapP22');
    return m;
  }
  setColors(s: HairSpec) {
    this.u.uRoot.value.set(...s.root); this.u.uCol.value.set(...s.color); this.u.uHigh.value.set(...s.highlight); this.u.uHighAmt.value = s.highlightAmount;
  }

  // ------------------------------------------------------------------ scalp
  private dir(az: number, el: number, o = new THREE.Vector3()) { return o.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)); }
  private radius(az: number, el: number) {
    const x = ((az / (2 * Math.PI)) % 1 + 1) % 1 * AZ, y = clamp((el + Math.PI / 2) / Math.PI * (EL - 1), 0, EL - 1.001);
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, g = (a: number, b: number) => this.R[(a % AZ) + b * AZ]!;
    return lerp(lerp(g(i, j), g(i + 1, j), u), lerp(g(i, j + 1), g(i + 1, j + 1), u), v);
  }
  private sample(h: HeadInput) {
    const b = h.body, L = h.lm, yTop = this.maxY(b);
    this.C.set(0, lerp(L.eye.y, yTop, 0.28), (L.sideL.z + L.sideR.z) / 2 - 0.004);
    const acc = new Float32Array(AZ * EL).fill(0), w = new Float32Array(AZ * EL);
    const earX = Math.max(L.sideL.x, -L.sideR.x);
    for (let i = 0; i < b.length; i += 3) {
      const x = b[i]! - this.C.x, y = b[i + 1]! - this.C.y, z = b[i + 2]! - this.C.z;
      if (b[i + 1]! < L.chin.y - 0.03) continue;
      if (Math.abs(b[i]!) > earX + 0.0015 && b[i + 1]! < L.eye.y + 0.03 && z > -0.045) continue;   // ears
      const r = Math.hypot(x, y, z), az = Math.atan2(x, z), el = Math.asin(clamp(y / r, -1, 1));
      const ci = ((az / (2 * Math.PI)) % 1 + 1) % 1 * AZ, cj = (el + Math.PI / 2) / Math.PI * (EL - 1);
      for (let dj = -2; dj <= 2; dj++) for (let di = -3; di <= 3; di++) {
        const j = Math.round(cj) + dj; if (j < 0 || j >= EL) continue;
        const ii = ((Math.round(ci) + di) % AZ + AZ) % AZ, d = ((ci - Math.round(ci) - di) ** 2) * Math.max(0.08, Math.cos(el) ** 2) + (cj - j) ** 2, k = Math.exp(-d * 1.1);
        acc[ii + j * AZ]! += r * k; w[ii + j * AZ]! += k;
      }
    }
    for (let i = 0; i < acc.length; i++) this.R[i] = w[i]! > 0.02 ? acc[i]! / w[i]! : 0;
    for (let pass = 0; pass < 60; pass++) for (let j = 0; j < EL; j++) for (let i = 0; i < AZ; i++) if (!this.R[i + j * AZ]) {
      let s = 0, n = 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const jj = j + dj; if (jj < 0 || jj >= EL) continue; const v = this.R[((i + di + AZ) % AZ) + jj * AZ]!; if (v) { s += v; n++; } }
      if (n) this.R[i + j * AZ] = s / n;
    }
    // torso: largest radius per height slice and direction, from body and garments without arms
    const y0 = L.chin.y - 0.42, n = 44, dy = (L.chin.y + 0.0 - y0) / (n - 1), r = new Float32Array(n * 36), cz = new Float32Array(n), lo = new Float32Array(n).fill(9), hi = new Float32Array(n).fill(-9);
    for (const pass of [0, 1]) for (const a of [b, ...h.garments]) for (let i = 0; i < a.length; i += 3) {
      const j = Math.round((a[i + 1]! - y0) / dy);
      if (j < 0 || j >= n || Math.abs(a[i]!) > 0.085) continue;
      if (pass === 0) { if (Math.abs(a[i]!) < 0.05) { lo[j] = Math.min(lo[j]!, a[i + 2]!); hi[j] = Math.max(hi[j]!, a[i + 2]!); cz[j] = (lo[j]! + hi[j]!) / 2; } continue; }
      const z = a[i + 2]! - (cz[j] || this.C.z - 0.01), k = Math.round(((Math.atan2(a[i]!, z) / (2 * Math.PI)) % 1 + 1) % 1 * 36) % 36;
      r[k + j * 36] = Math.max(r[k + j * 36]!, Math.hypot(a[i]!, z));
    }
    for (let j = 0; j < n; j++) if (!cz[j]) cz[j] = this.C.z - 0.01;
    for (let it = 0; it < 12; it++) for (let j = 0; j < n; j++) for (let k = 0; k < 36; k++) if (!r[k + j * 36]) { const u = r[k + Math.min(j + 1, n - 1) * 36]!, d = r[k + Math.max(j - 1, 0) * 36]!; r[k + j * 36] = u && d ? (u + d) / 2 : 0; }
    const q = r.slice();
    for (let j = 0; j < n; j++) for (let k = 0; k < 36; k++) { let m = 0; for (const d of [-1, 0, 1]) for (const e of [-1, 0, 1]) m = Math.max(m, q[((k + d + 36) % 36) + clamp(j + e, 0, n - 1) * 36]!); r[k + j * 36] = m; }
    for (let it = 0; it < 2; it++) { const s = r.slice(); for (let j = 0; j < n; j++) for (let k = 0; k < 36; k++) r[k + j * 36] = (s[k + j * 36]! * 2 + s[(k + 1) % 36 + j * 36]! + s[(k + 35) % 36 + j * 36]!) / 4; }
    for (let it = 0; it < 4; it++) for (let j = 1; j < n - 1; j++) cz[j] = (cz[j - 1]! + cz[j]! * 2 + cz[j + 1]!) / 4;
    this.T = { y0, dy, n, cx: 0, cz, r };
  }
  private maxY(b: Float32Array) { let m = -Infinity; for (let i = 1; i < b.length; i += 3) if (b[i]! > m) m = b[i]!; return m; }
  private torso(p: THREE.Vector3, margin: number) {
    const T = this.T!, f = (p.y - T.y0) / T.dy;
    if (f < 0 || f > T.n - 1) return;
    const j = Math.floor(f), t = f - j, jj = Math.min(j + 1, T.n - 1), cz = lerp(T.cz[j]!, T.cz[jj]!, t), z = p.z - cz, a = ((Math.atan2(p.x, z) / (2 * Math.PI)) % 1 + 1) % 1 * 36, k = Math.floor(a) % 36, u = a - Math.floor(a);
    const at = (jx: number) => lerp(T.r[k + jx * 36]!, T.r[((k + 1) % 36) + jx * 36]!, u), r = lerp(at(j), at(jj), t) + margin, d = Math.hypot(p.x, z);
    if (d < r && d > 1e-5) { p.x *= r / d; p.z = cz + z * r / d; }
  }
  /** draws a point that hangs away from the body towards its surface */
  private hug(p: THREE.Vector3, margin: number, k: number) {
    const q = p.clone(), T = this.T!, f = clamp((p.y - T.y0) / T.dy, 0, T.n - 1), cz = T.cz[Math.round(f)]!;
    const d0 = Math.hypot(q.x, q.z - cz);
    q.x *= 0.02; q.z = cz + (q.z - cz) * 0.02; q.x += p.x * 1e-3;
    this.torso(q, margin);
    const d = Math.hypot(q.x, q.z - cz);
    if (d0 > d && d > 0.02) { const r = lerp(d0, d, k) / d0; p.x *= lerp(1, r, 0.35); p.z = cz + (p.z - cz) * r; }
  }
  /** Keeps a point outside the skull map; returns its azimuth and elevation. */
  private skull(p: THREE.Vector3, off: number, snap = false) {
    const x = p.x - this.C.x, y = p.y - this.C.y, z = p.z - this.C.z, r = len3(x, y, z) || 1e-6, az = Math.atan2(x, z), el = Math.asin(clamp(y / r, -1, 1));
    const want = this.radius(az, el) + off;
    if (snap || r < want) p.set(this.C.x + x * want / r, this.C.y + y * want / r, this.C.z + z * want / r);
    return { az, el };
  }
  private ang(p: THREE.Vector3) { const x = p.x - this.C.x, y = p.y - this.C.y, z = p.z - this.C.z; return { az: Math.atan2(x, z), el: Math.asin(clamp(y / (Math.hypot(x, y, z) || 1), -1, 1)) }; }

  // ------------------------------------------------------------------ guides
  build(given: HairSpec, h: HeadInput) {
    const spec = { ...given, volume: given.volume * (given.volumeScale ?? 1) };
    const t0 = performance.now();
    this.sample(h);
    this.u.uSpec.value = spec.kind === 'coily' ? 0.1 : spec.curl > 0 ? 0.65 : 1;
    this.capMat.envMapIntensity = 0.15; this.capMat.roughness = 0.9;
    this.mat.roughness = spec.kind === 'coily' ? 0.95 : 0.66;
    this.mat.envMapIntensity = spec.kind === 'coily' ? 0.08 : 0.35;
    this.setColors(spec);
    const L = h.lm, rand = rng(12345), D = Math.PI / 180;
    const top = this.ang(L.top), tp = this.ang(L.templeL.clone().add(new THREE.Vector3(-L.templeR.x, L.templeR.y, L.templeR.z)).multiplyScalar(0.5)), sd = this.ang(L.sideL.clone().add(new THREE.Vector3(-L.sideR.x, L.sideR.y, L.sideR.z)).multiplyScalar(0.5));
    const lift = spec.hairline * 5 * D;
    // hairline: elevation below which no hair grows, as a smooth curve from forehead to nape
    const K: [number, number][] = [[0, top.el + 12 * D + lift], [Math.max(20 * D, tp.az * 0.55), top.el + 11 * D + lift], [tp.az + 4 * D, tp.el + 10 * D + lift * 0.7], [sd.az - 10 * D, sd.el + 10 * D], [sd.az - 1 * D, sd.el - 4 * D], [sd.az + 9 * D, sd.el + 9 * D], [sd.az + 24 * D, sd.el + 5 * D], [sd.az + 38 * D, sd.el - 13 * D], [180 * D, sd.el - 23 * D]];
    const nape = (a: number) => spec.kind === 'tousled' ? 13 * D * smooth(122 * D, 158 * D, a) : 0;      // squared off, not pointed
    const line = (az: number) => { const a = Math.abs(az); for (let i = 1; i < K.length; i++) if (a <= K[i]![0]) { const t = smooth(K[i - 1]![0], K[i]![0], a); return lerp(K[i - 1]![1], K[i]![1], t) + nape(a); } return K[K.length - 1]![1] + nape(a); };
    const chinY = L.chin.y, earY = (L.sideL.y + L.sideR.y) / 2;
    const END = { ear: earY - 0.052, jaw: chinY + 0.006, shoulder: Math.min(h.shoulderY + 0.012, chinY - 0.052), chest: chinY - 0.19, waist: chinY - 0.31 };
    const endY = L.eye.y - (L.eye.y - END[spec.end]) * spec.lengthScale;
    const partX = spec.part * 0.034, tieEl = spec.kind === 'bun' ? 42 * D : 28 * D, tie = this.dir(Math.PI, tieEl), tieP = tie.clone().multiplyScalar(this.radius(Math.PI, tieEl) + 0.012).add(this.C);
    this.guides = [];
    const push = (pts: THREE.Vector3[], o: Partial<Guide>) => {
      const g: Guide = { len: 0, p: resample(pts, NP), fixed: 2, width: spec.lockWidth, phase: rand() * 6.283, rnd: rand(), wave: spec.wave, curl: spec.curl, freq: spec.frequency, taper: 0.82, face: false, amp0: 0.12, tips: 0.5, root: 0.72, clump: spec.curl > 0 ? 0.34 : 0.85, ...o };
      for (let k = 3; k < NP * 3; k += 3) g.len += len3(g.p[k]! - g.p[k - 3]!, g.p[k + 1]! - g.p[k - 2]!, g.p[k + 2]! - g.p[k - 1]!);
      this.guides.push(g);
    };
    const faceAz = Math.max(sd.az - 13 * D, 58 * D);
    let front = false, gx = 0;
    const relax = (p: THREE.Vector3, off: number, allowFace: boolean) => {     // clear of face, skull, neck and torso
      const a = this.ang(p);
      if (!allowFace && Math.abs(a.az) < faceAz && a.el < line(a.az) - 1 * D && p.y > chinY - 0.005 && p.z > this.C.z) {
        const s = Math.sign(p.x) || 1, r = Math.hypot(p.x - this.C.x, p.z - this.C.z);
        p.x = this.C.x + s * Math.sin(faceAz) * r; p.z = this.C.z + Math.cos(faceAz) * r;
      }
      if (p.y > chinY - 0.012) this.skull(p, off);
      if (p.y < chinY + 0.004) this.torso(p, 0.006 + off * 0.45);
      const drop = smooth(chinY + 0.02, chinY - 0.05, p.y);           // over the shoulder to the front or the back, then close to the body
      if (drop > 0) {
        const x = Math.abs(p.x);
        p.x = lerp(p.x, gx, 0.14 * drop);
        if (h.shoulderY && p.y < h.shoulderY + 0.035 && x > 0.04) { const zt = this.C.z + (front ? 0.050 : -0.05); if (front ? p.z < zt : p.z > zt) p.z = lerp(p.z, zt, 0.4 * drop); }
        if (p.y < h.shoulderY - 0.005) this.hug(p, 0.007 + off * 0.5, 0.22);
      }
    };

    if (spec.kind === 'tousled') {
      // layered, side-swept waves: long clumps on the crown that rise and roll over, a swept fringe, short tapered sides, a clean nape
      const n = Math.round(840 * spec.density), ga = Math.PI * (3 - Math.sqrt(5)), browY = (L.browL.y + L.browR.y) / 2;
      const noise = (x: number, y: number) => Math.sin(x * 5.1 + y * 3.3) * 0.5 + Math.sin(x * 2.3 - y * 6.7 + 1.7) * 0.5;
      for (let i = 0; i < n; i++) {
        const el = Math.asin(1 - 1.86 * (i + 0.5) / n), az = ((i * ga) % (2 * Math.PI)) - Math.PI;
        if (el < line(az) + 0.3 * D) continue;
        const ca = Math.cos(az), up = smooth(6 * D, 40 * D, el + 9 * D * ca), edge = smooth(line(az), line(az) + 16 * D, el), nz = noise(az, el * 2), frontal = smooth(62 * D, 18 * D, Math.abs(az)) * smooth(line(az) + 40 * D, line(az) + 6 * D, el);
        const L0 = lerp(spec.sides * lerp(0.35, 1, smooth(line(az), line(az) + 40 * D, el)), spec.top * (0.72 + 0.5 * rand()), up) * spec.lengthScale * lerp(0.75, 1, edge);
        const p = this.dir(az, el).multiplyScalar(this.radius(az, el) + 0.0008).add(this.C), pts = [p.clone()], steps = 12, st = L0 / steps, s = p.x > partX ? 1 : -1, w0 = nz * 2.4 + rand() * 0.9, v = new THREE.Vector3(), lay = rand();
        for (let k = 0; k < steps; k++) {
          const t = k / steps, ru = p.clone().sub(this.C).normalize(), q = this.ang(p);
          const sweep = new THREE.Vector3(s * lerp(0.55, 1.0, frontal) + nz * 0.5, -0.1, lerp(-0.8, 0.42 - 0.9 * spec.comb, smooth(-0.03, 0.06, p.z - this.C.z)) + 0.35 * noise(el * 3, az + 2));
          const side = new THREE.Vector3(0, -1, -0.42 - 0.2 * smooth(40 * D, 90 * D, Math.abs(az)));
          const d = sweep.multiplyScalar(up).addScaledVector(side, 1 - up);
          d.addScaledVector(ru, -d.dot(ru)).normalize();
          const cross = new THREE.Vector3().crossVectors(ru, d);
          d.addScaledVector(cross, up * 0.62 * Math.sin(w0 + t * 5.6));                                    // the wave of a whole clump
          d.addScaledVector(ru, up * ((0.85 + spec.quiff * 0.9 * frontal) * Math.max(0, 1 - t * 2.1) * (0.4 + 0.3 * lay) - 0.5 * Math.max(0, t - 0.45) + 0.28 * Math.sin(w0 * 1.7 + t * 6.5)) + (1 - up) * 0.06);
          d.y -= up * (0.95 * smooth(0.35, 1, t) + 2.4 * smooth(0.058, 0.085, Math.abs(p.x - this.C.x)));
          if (p.z > this.C.z + 0.025 && p.y < browY + 0.034 && d.y < 0) { const f = smooth(browY + 0.034, browY + 0.012, p.y); d.y *= 1 - f; d.x += (p.x - this.C.x >= 0 ? 1 : -1) * f * 0.9; d.z -= f * 0.35; }      // the fringe turns aside above the eyes
          v.lerp(d.normalize(), k ? 0.5 : 1).normalize();
          p.addScaledVector(v, st);
          const off = 0.0016 + up * spec.volume * (0.2 + 0.62 * lay) * Math.sin(Math.min(1, t * 1.9) * 1.57) + 0.0045 * smooth(95 * D, 140 * D, Math.abs(az)) * smooth(14 * D, -18 * D, el);
          this.skull(p, off);
          const fx = Math.abs(p.x - this.C.x);
          if (p.z > this.C.z + 0.02 && p.y < browY + 0.009 && fx < 0.066) break;      // and never reaches them
          if (fx > 0.098) p.x = this.C.x + Math.sign(p.x - this.C.x) * (0.098 + (fx - 0.098) * 0.25);
          if (p.y < L.eye.y - 0.004 && p.z > this.C.z + 0.02) p.y = L.eye.y - 0.004;
          pts.push(p.clone()); void q;
        }
        if (pts.length < 4) continue;
        push(pts, { fixed: up > 0.6 && L0 > 0.07 ? 9 : NP, taper: lerp(0.45, 0.62, up), amp0: 0.06, width: spec.lockWidth * lerp(0.75, 0.95 + 0.6 * rand(), up), wave: spec.wave * up, root: 0.2, clump: lerp(0.9, 0.5, up) });
      }
    } else if (spec.kind === 'crop') {
      const n = Math.round(620 * spec.density), ga = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < n; i++) {
        const el = Math.asin(1 - 1.8 * (i + 0.5) / n), az = ((i * ga) % (2 * Math.PI)) - Math.PI;
        if (el < line(az) + 0.5 * D) continue;
        const up = smooth(16 * D, 48 * D, el + 10 * D * Math.cos(az)), L0 = lerp(spec.sides, spec.top, up) * spec.lengthScale * (0.85 + 0.3 * rand()) * lerp(0.6, 1, smooth(line(az), line(az) + 14 * D, el)), front = smooth(70 * D, 15 * D, Math.abs(az)) * smooth(line(az) + 34 * D, line(az) + 4 * D, el);
        const u = this.dir(az, el), p = u.clone().multiplyScalar(this.radius(az, el) + 0.0006).add(this.C), pts = [p.clone()], steps = 9, s = p.x > partX * 1.1 ? 1 : -1;
        for (let k = 0; k < steps; k++) {
          const t = k / steps, ru = p.clone().sub(this.C).normalize(), back = spec.comb;
          const d = new THREE.Vector3(lerp(back < 0 ? p.x * 2 : s * (1 - Math.abs(back) * 0.75), 0, 1 - up * 0.9), lerp(-1, 0, up), up * (back > 0 ? -1.25 * back : -0.9 * back) - (1 - up) * 0.35);
          if (Math.abs(az) > 100 * D) d.y -= 0.7;
          d.y -= 1.6 * smooth(0.028, 0.07, Math.abs(p.x)) * (1 - spec.quiff * front);      // falls along the side of the head instead of standing off it
          d.addScaledVector(ru, -d.dot(ru)).normalize().addScaledVector(ru, (spec.volume / Math.max(L0, 0.01)) * 3.0 * (1 - t) * (1 - t) * up * smooth(0.085, 0.04, Math.abs(p.x)) + spec.quiff * front * 1.15 * (1 - t * 1.4) + (spec.top < 0.01 ? 1.2 : 0.12));
          p.addScaledVector(d.normalize(), L0 / steps);
          this.skull(p, 0.0012 + spec.volume * 0.25 * up * t);
          pts.push(p.clone());
        }
        push(pts, { fixed: spec.top > 0.06 && up > 0.5 ? 8 : NP, taper: 0.5, amp0: 0.05, width: spec.lockWidth * (0.85 + 0.5 * rand()), root: 0.15, clump: 0.75 });
      }
    } else if (spec.kind === 'coily') {
      const n = Math.round(430 * spec.density), ga = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < n; i++) {
        const el = Math.asin(1 - 1.9 * (i + 0.5) / n), az = ((i * ga) % (2 * Math.PI)) - Math.PI;
        if (el < line(az) + 2 * D) continue;
        const u = this.dir(az, el), r = this.radius(az, el), len = spec.volume * spec.lengthScale * (0.86 + 0.28 * rand()) * smooth(line(az) - 6 * D, line(az) + 22 * D, el) + 0.012;
        const side = new THREE.Vector3().crossVectors(u, new THREE.Vector3(0, 1, 0)).normalize(), bend = (rand() - 0.5) * 0.5;
        const out = u.clone().add(new THREE.Vector3(0, 0.12, -0.06));
        if (Math.abs(az) < 60 * D) out.add(new THREE.Vector3(0, 0.45, -0.35));
        out.normalize();
        const pts = Array.from({ length: 9 }, (_, k) => { const t = k / 8; return u.clone().multiplyScalar(r - 0.001).add(this.C).addScaledVector(out, len * t).addScaledVector(side, bend * len * t * t); });
        push(pts, { fixed: 6, taper: 0.3, amp0: 0.25, width: spec.lockWidth * (1.1 + 0.6 * rand()) });
      }
    } else {
      const tied = spec.kind !== 'loose', n = Math.round((tied ? 190 : spec.end === 'waist' || spec.end === 'chest' ? 400 : 330) * spec.density), ga = Math.PI * (3 - Math.sqrt(5)), edgeN = 88;
      for (let i = 0; i < n + edgeN; i++) {
        // body of the hair, then one extra row rooted along the hairline itself so the cap never reads as a band
        const row = i >= n, az0 = row ? ((i - n + 0.5) / edgeN - 0.5) * (tied ? 360 : 236) * D : ((i * ga) % (2 * Math.PI)) - Math.PI, edge = line(az0), el0 = row ? edge + (3.2 + 2.6 * ((i * 0.618) % 1)) * D : Math.asin(1 - 1.7 * (i + 0.5) / n);
        if (el0 < edge + 1 * D) continue;
        const layer = row ? 0.25 * rand() : rand(), off = 0.0035 + spec.volume * (0.25 + 0.75 * layer) * smooth(edge, edge + 26 * D, row ? edge + 11 * D : el0);
        const p = this.dir(az0, el0).multiplyScalar(this.radius(az0, el0) + 0.0005).add(this.C), pts = [p.clone()];
        if (tied) {
          const a = this.dir(az0, el0), om = Math.acos(clamp(a.dot(tie), -1, 1));
          for (let k = 1; k <= 14; k++) {
            const t = k / 14, v = om < 1e-3 ? a.clone() : a.clone().multiplyScalar(Math.sin((1 - t) * om)).addScaledVector(tie, Math.sin(t * om)).multiplyScalar(1 / Math.sin(om));
            const g = this.ang(v.clone().add(this.C)), q = v.normalize().multiplyScalar(this.radius(g.az, g.el) + (0.003 + off * 0.8) * Math.sin(Math.PI * Math.min(t * 1.4 + 0.08, 0.5)) + 0.004 * t).add(this.C);
            pts.push(q.lerp(tieP, smooth(0.88, 1, t)));
          }
          push(pts, { fixed: NP, width: spec.lockWidth * (row ? 0.9 : 1.35), wave: 0, curl: 0, taper: 0.45, root: row ? 0.02 : 0.1 });
          continue;
        }
        front = Math.abs(az0) < (66 + 22 * rand()) * D;
        const gr = rand();
        const s = Math.sign(p.x - partX * smooth(-0.05, 0.03, p.z - this.C.z)) || 1, v = new THREE.Vector3(), step = 0.0105, _g = (gx = s * (front ? lerp(0.05, 0.1, gr) : 0.012 + 0.1 * (Math.PI - Math.abs(az0)) / (Math.PI - 1.2) + 0.012 * (gr - 0.5))), maxLen = spec.end === 'ear' ? 0.17 : 0.75;
        const stop = endY + (rand() - 0.5) * (spec.end === 'waist' ? 0.05 : spec.end === 'chest' ? 0.042 : 0.02) + (1 - layer) * 0.008;
        const frontness = smooth(100 * D, 20 * D, Math.abs(az0));
        for (let len = 0, k = 0; len < maxLen && k < 90; len += step, k++) {
          const a = this.ang(p), ru = p.clone().sub(this.C).normalize();
          const above = smooth(-38 * D, 8 * D, a.el) * (p.y > chinY + 0.01 ? 1 : 0);
          const flow = new THREE.Vector3(s * lerp(0.16, 0.95, smooth(150 * D, 80 * D, Math.abs(a.az)) * (a.el > 62 * D ? 0.6 + 0.4 * frontness : 1)), lerp(-0.35 - 0.9 * smooth(60 * D, 10 * D, a.el), 0.5, smooth(0.35, 0.8, frontness) * smooth(line(a.az) + 24 * D, line(a.az) + 4 * D, a.el) * smooth(75 * D, 45 * D, Math.abs(a.az))), -0.6 * frontness * smooth(line(a.az) - 10 * D, 60 * D, a.el) - 0.3);
          flow.addScaledVector(ru, -flow.dot(ru)).normalize();
          const fall = new THREE.Vector3(s * (p.y > chinY ? 0.04 : -0.10), -1, -0.10 * frontness - 0.03);
          const d = flow.multiplyScalar(above).addScaledVector(fall.normalize(), 1 - above).normalize();
          v.lerp(d, v.lengthSq() ? 0.42 : 1).normalize();
          p.addScaledVector(v, step);
          relax(p, off * smooth(0, 0.03, len) + 0.0015, false);
          pts.push(p.clone());
          if (p.y < stop) break;
        }
        if (pts.length < 5) continue;
        for (let it = 0; it < 14; it++) { for (let k = 1; k < pts.length - 1; k++) pts[k]!.multiplyScalar(0.5).addScaledVector(pts[k - 1]!, 0.25).addScaledVector(pts[k + 1]!, 0.25); for (let k = 2; k < pts.length; k++) relax(pts[k]!, off * smooth(0, 0.03, k * step) + 0.0015, false); }
        for (let it = 0; it < 6; it++) for (let k = 2; k < pts.length - 1; k++) if (pts[k]!.y < chinY - 0.03) pts[k]!.multiplyScalar(0.5).addScaledVector(pts[k - 1]!, 0.25).addScaledVector(pts[k + 1]!, 0.25);
        push(pts, { root: row ? 0.02 : 0.1, width: spec.lockWidth * (row ? 0.6 : 1.15 + 0.6 * rand()), taper: spec.end === 'ear' || spec.end === 'jaw' ? 0.5 : 0.6 });
      }
      if (spec.kind === 'ponytail') for (let i = 0; i < 60 * spec.density; i++) {
        const a = rand() * 6.283, q = Math.sqrt(rand()), r = 0.013 * q, ox = Math.cos(a) * r, oy = Math.sin(a) * r, len = (tieP.y - endY) * (0.86 + 0.2 * rand()), spread = 1 + q * 1.5;
        const pts = Array.from({ length: 16 }, (_, k) => { const t = k / 15, arc = Math.sin(Math.min(t * 3.2, 1.57)); const p = new THREE.Vector3(tieP.x + ox * lerp(0.55, spread, smooth(0, 0.35, t)), tieP.y + oy * 0.6 * (1 - t) + 0.012 * Math.sin(Math.min(t * 8, 3.14)) - len * t ** 1.15, tieP.z - 0.004 - 0.034 * arc + 0.012 * t + oy * 0.5 * t); if (p.y < chinY + 0.01) this.torso(p, 0.006 + 0.004 * (1 + oy / 0.013)); if (p.y > chinY - 0.02 && t > 0.1) this.skull(p, 0.012); return p; });
        push(pts, { fixed: 3, width: spec.lockWidth * 1.25, amp0: 0.1, taper: 0.6 });
      }
      if (spec.kind === 'bun') {
        const c = tieP.clone().addScaledVector(tie, 0.016), ex = new THREE.Vector3(1, 0, 0), ey = new THREE.Vector3().crossVectors(tie, ex).normalize();
        for (let i = 0; i < 34; i++) {
          const f = i / 34, tilt = f * Math.PI * 2, rr = 0.0235;
          const pts = Array.from({ length: 18 }, (_, k) => { const t = k / 17, a = tilt + t * 3.4, lat = lerp(-1.25, 1.25, t), rad = rr * Math.cos(lat * 0.95) + 0.004; return c.clone().addScaledVector(ex, Math.cos(a) * rad).addScaledVector(ey, Math.sin(a) * rad).addScaledVector(tie, Math.sin(lat) * 0.021); });
          push(pts, { fixed: NP, width: spec.lockWidth * 0.75, wave: 0, curl: 0, taper: 0.45 });
        }
        for (let i = 0; i < 10; i++) {   // centre of the bun
          const a = i / 10 * 6.283, pts = Array.from({ length: 12 }, (_, k) => { const t = k / 11, r = 0.017 * (1 - t), b = a + t * 3; return c.clone().addScaledVector(ex, Math.cos(b) * r).addScaledVector(ey, Math.sin(b) * r).addScaledVector(tie, 0.019 + 0.004 * Math.sin(t * 3.14)); });
          push(pts, { fixed: NP, width: spec.lockWidth * 0.6, wave: 0, curl: 0, taper: 0.4 });
        }
      }
      if (spec.fringe > 0.05) {
        const browY = (L.browL.y + L.browR.y) / 2, m = Math.round(19 * Math.min(1, 0.4 + spec.fringe * 0.6));
        for (let row = 0; row < 3; row++) for (let i = 0; i < m; i++) {
          const f = (i + 0.5 * (row % 2)) / (m - 1) * 2 - 1, az = f * 47 * D, el = line(az) + (4 + 9 * row + 2 * rand()) * D, off = 0.0025 + 0.0028 * row + 0.0012 * rand();
          const p = this.dir(az, el).multiplyScalar(this.radius(az, el) + 0.002).add(this.C), pts = [p.clone()], stop = browY + lerp(0.03, 0.004, spec.fringe) - 0.014 * Math.abs(f) ** 2.5 + 0.008 * (rand() - 0.5);
          for (let k = 0; k < 40 && p.y > stop; k++) {
            const ru = p.clone().sub(this.C).normalize(), d = new THREE.Vector3(f * 0.16 + 0.10 * Math.sin(i * 2.4 + row) - 0.10, -1, 0.25); d.addScaledVector(ru, -d.dot(ru)).normalize();
            p.addScaledVector(d, 0.005);
            this.skull(p, off + 0.0035 * Math.sin(Math.min(k / 10, 1) * 1.57), true);
            pts.push(p.clone());
          }
          if (pts.length > 3) push(pts, { fixed: NP, width: spec.lockWidth * 1.55, wave: spec.wave * 0.25, curl: 0, face: true, amp0: 0, taper: 0.6 });
        }
      }
    }
    this.NR = spec.kind === 'tousled' ? 14 : spec.kind === 'crop' ? (spec.curl ? 16 : spec.top < 0.01 ? 4 : 10) : spec.kind === 'coily' ? 15 : spec.curl > 0 ? 44 : spec.wave > 0 ? 24 : 17;
    this.spec = spec;
    this.buildCap(line, spec);
    this.allocate();
    this.root.updateMatrixWorld(true);
    this.H0inv.copy(this.modelHead()).invert();
    this.torsoTop = L.chin.y - 0.02;
    if (this.chest) this.S0inv.copy(this.modelOf(this.chest)).invert();
    if (this.belly) this.B0inv.copy(this.modelOf(this.belly)).invert();
    this.init = false;
    this.write();
    this.stats.locks = this.guides.length;
    this.stats.triangles = this.triangles;
    this.stats.ms = performance.now() - t0;
  }
  private get triangles() { return this.tris + (this.cap?.geometry.index?.count ?? 0) / 3; }

  /** Thin root-coloured layer so no scalp shows between locks. Its edge is the smooth hairline itself. */
  private buildCap(line: (az: number) => number, spec: HairSpec) {
    const D2 = Math.PI / 180, NA = 96, NE = 20, P: number[] = [], K: number[] = [], T: number[] = [], I: number[] = [], v = new THREE.Vector3(), w = new THREE.Vector3();
    for (let j = 0; j <= NE; j++) for (let i = 0; i <= NA; i++) {
      const az = (i / NA - 0.5) * 2 * Math.PI, e0 = line(az), t = j / NE, el = lerp(e0, Math.PI / 2 - 1e-3, t ** 1.25), off = lerp(-0.0012, 0.0034, smooth(0, 0.22, t)) + 0.004 * smooth(95 * D2, 140 * D2, Math.abs(az)) * smooth(0.02, 0.2, t) * smooth(20 * D2, -12 * D2, el);
      this.dir(az, el, v).multiplyScalar(this.radius(az, el) + off).add(this.C);
      P.push(v.x, v.y, v.z);
      this.dir(az, Math.min(el + 0.02, 1.57), w).multiplyScalar(this.radius(az, el) + off).add(this.C).sub(v).normalize();
      T.push(w.x, w.y, w.z);
      K.push(0.05, i / NA * 46, 0.2, 0.3);
      if (i < NA && j < NE) { const a = j * (NA + 1) + i; I.push(a, a + 1, a + NA + 1, a + 1, a + NA + 2, a + NA + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(T, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 4));
    g.setIndex(I); g.computeVertexNormals();
    this.cap?.geometry.dispose(); this.cap?.removeFromParent();
    this.cap = new THREE.Mesh(g, this.capMat); this.cap.name = 'HairCap'; this.cap.frustumCulled = false; this.cap.matrixAutoUpdate = false;
    this.group.add(this.cap);
  }
  private allocate() {
    const n = this.guides.length, spec = this.spec!, NR = this.NR, curly = spec.curl > 0, M = spec.kind === 'tousled' ? 8 : spec.kind === 'crop' ? 7 : spec.kind === 'coily' ? 5 : curly ? 6 : 9, rand = rng(777);
    const nv = n * M * NR * 2, P = new Float32Array(nv * 3), B = new Float32Array(nv * 4), C = new Float32Array(nv * 2), I = new Uint32Array(n * M * (NR - 1) * 6);
    this.u.uW.value = spec.kind === 'tousled' ? 0.00105 : spec.kind === 'crop' ? (spec.top < 0.01 ? 0.0008 : 0.001) : spec.kind === 'coily' ? 0.0011 : curly ? 0.00125 : spec.kind === 'loose' ? 0.00135 : 0.0012;
    let o = 0, x = 0;
    for (let g = 0; g < n; g++) for (let m = 0; m < M; m++) {
      const a = (m + rand() * 0.7) / M * 6.2832, r = Math.sqrt((m + 0.4) / M), ox = Math.cos(a) * r * 1.1, on = Math.abs(Math.sin(a)) * r * 1.3 - 0.1, rnd = rand(), end = this.guides[g]!.fixed === NP ? 1 : 0.88 + 0.12 * Math.sqrt(rand());
      const jit = (rand() - 0.5) * (curly ? 0.7 : 0.8), amp = curly ? 0.82 + 0.36 * rand() : 0.65 + 0.7 * rand(), v0 = o;
      for (let k = 0; k < NR; k++) for (const u of [-1, 1]) {
        P.set([g, k / (NR - 1), u], o * 3); B.set([ox, on, rnd, end], o * 4); C.set([jit, amp], o * 2); o++;
      }
      for (let k = 0; k < NR - 1; k++) { const v = v0 + k * 2; I.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], x); x += 6; }
    }
    this.pos = new Float32Array(n * NP * 3);
    this.tex = new Float32Array(n * TW * 4);
    this.guides.forEach((q, i) => {
      this.pos.set(q.p, i * NP * 3);
      const f = 0.82 + 0.36 * q.rnd, dir = curly && q.rnd * 7 % 1 > 0.5 ? -1 : 1;
      this.tex.set([q.phase, q.freq * f, q.wave * (0.75 + 0.5 * (q.rnd * 13 % 1)), q.curl * (0.78 + 0.44 * (q.rnd * 5 % 1)), q.len, q.width * 0.62, spec.kind === 'coily' ? 0.8 : 0.62, q.rnd, q.amp0, q.root, dir, q.clump], (i * TW + NP * 2) * 4);
    });
    this.prev = this.pos.slice();
    const G = new THREE.BufferGeometry();
    G.setAttribute('position', new THREE.BufferAttribute(P, 3)); G.setAttribute('aB', new THREE.BufferAttribute(B, 4)); G.setAttribute('aC', new THREE.BufferAttribute(C, 2));
    G.setIndex(new THREE.BufferAttribute(I, 1));
    for (const a of Object.values(G.attributes)) (a as THREE.BufferAttribute).onUpload(function (this: { array: unknown }) { this.array = null; } as never);   // only the GPU needs them
    G.index!.onUpload(function (this: { array: unknown }) { this.array = null; } as never);
    G.boundingSphere = new THREE.Sphere(this.C.clone(), 3);
    this.tris = I.length / 3;
    this.locks?.geometry.dispose(); this.locks?.removeFromParent();
    this.u.uG.value?.dispose();
    this.u.uG.value = new THREE.DataTexture(this.tex, TW, n, THREE.RGBAFormat, THREE.FloatType);
    this.locks = new THREE.Mesh(G, this.mat); this.locks.name = 'HairLocks'; this.locks.frustumCulled = false;
    this.group.add(this.locks);
  }
  private tris = 0;

  // ------------------------------------------------------------------ guides to texture, with a smooth frame along each
  private write() {
    if (!this.locks) return;
    const c = new THREE.Vector3().copy(this.C).applyMatrix4(this.H), q = this.pos, X = this.tex;
    for (let g = 0; g < this.guides.length; g++) {
      let nx = 0, ny = 0, nz = 0;
      for (let k = 0; k < NP; k++) {
        const i = (g * NP + k) * 3, a = i - (k ? 3 : 0), b = i + (k < NP - 1 ? 3 : 0), o = (g * TW + k) * 4, m = o + NP * 4;
        let tx = q[b]! - q[a]!, ty = q[b + 1]! - q[a + 1]!, tz = q[b + 2]! - q[a + 2]!, l = len3(tx, ty, tz) || 1e-6; tx /= l; ty /= l; tz /= l;
        let ox = q[i]! - c.x, oy = (q[i + 1]! - c.y) * 0.55, oz = q[i + 2]! - c.z;             // outward reference
        if (k) { ox = ox * 4 + nx * 0.4; oy = oy * 4 + ny * 0.4; oz = oz * 4 + nz * 0.4; }
        const d = ox * tx + oy * ty + oz * tz; ox -= d * tx; oy -= d * ty; oz -= d * tz; l = len3(ox, oy, oz);
        if (l > 1e-5) { nx = ox / l; ny = oy / l; nz = oz / l; } else if (!k) { nx = tz; ny = 0; nz = -tx; }
        X[o] = q[i]!; X[o + 1] = q[i + 1]!; X[o + 2] = q[i + 2]!; X[m] = nx; X[m + 1] = ny; X[m + 2] = nz;
      }
    }
    this.u.uG.value!.needsUpdate = true;
  }
  private modelOf(o: THREE.Object3D) { return new THREE.Matrix4().copy(this.root.matrixWorld).invert().multiply(o.matrixWorld); }
  private modelHead() { return new THREE.Matrix4().copy(this.root.matrixWorld).invert().multiply(this.head.matrixWorld); }

  // ------------------------------------------------------------------ physics
  update(dt: number) {
    const t0 = performance.now(), fresh = !this.init;
    this.step(dt);
    this.looped = false;
    const cut = this.cut || fresh;
    if (cut) for (let i = 0; i < 14; i++) this.step(1 / 60);   // settle out of sight, so the first visible frame is already at rest on the body
    this.cut = cut;
    this.write();
    this.stats.ms = performance.now() - t0;
  }
  private step(dt: number) {
    this.H.copy(this.modelHead()).multiply(this.H0inv);
    if (this.cap) { this.cap.matrix.copy(this.H); this.cap.matrixWorldNeedsUpdate = true; }
    // carry most of the head's own motion, so hair trails by inertia instead of being left behind; a jump (clip start, loop) snaps
    const D = new THREE.Matrix4().copy(this.Hp).invert().premultiply(this.H).elements, c0 = this.C, jx = D[0]! * c0.x + D[4]! * c0.y + D[8]! * c0.z + D[12]! - c0.x, jy = D[1]! * c0.x + D[5]! * c0.y + D[9]! * c0.z + D[13]! - c0.y, jz = D[2]! * c0.x + D[6]! * c0.y + D[10]! * c0.z + D[14]! - c0.z;
    if (len3(jx, jy, jz) > (this.looped ? 0.025 : Math.max(0.07, 6 * dt)) || D[0]! + D[5]! + D[10]! < (this.looped ? 2.9 : 2.2)) this.init = false;
    this.cut = !this.init;
    this.Hp.copy(this.H);
    const inv = new THREE.Matrix4().copy(this.root.matrixWorld).invert(), a = new THREE.Vector3(), b = new THREE.Vector3(), p = new THREE.Vector3(), Hi = new THREE.Matrix4().copy(this.H).invert();
    const caps = this.capsules.map((c) => { c.a.getWorldPosition(a).applyMatrix4(inv); c.b.getWorldPosition(b).applyMatrix4(inv); return { ax: a.x, ay: a.y, az: a.z, dx: b.x - a.x, dy: b.y - a.y, dz: b.z - a.z, r: c.r }; });
    const Sm = this.chest ? this.modelOf(this.chest).multiply(this.S0inv) : new THREE.Matrix4(), Si = new THREE.Matrix4().copy(Sm).invert();   // the torso map moves with the chest
    const Bm = this.belly ? this.modelOf(this.belly).multiply(this.B0inv) : Sm, Bi = new THREE.Matrix4().copy(Bm).invert(), pb = new THREE.Vector3();
    const e = this.H.elements, h = clamp(dt, 1 / 240, 1 / 30), damp = Math.exp(-h * 7), X = this.pos, Q = this.prev, first = !this.init || !this.physics;
    this.guides.forEach((G, gi) => {
      for (let k = 0; k < NP; k++) {
        const i = (gi * NP + k) * 3, x0 = G.p[k * 3]!, y0 = G.p[k * 3 + 1]!, z0 = G.p[k * 3 + 2]!;
        let tx = e[0]! * x0 + e[4]! * y0 + e[8]! * z0 + e[12]!, ty = e[1]! * x0 + e[5]! * y0 + e[9]! * z0 + e[13]!, tz = e[2]! * x0 + e[6]! * y0 + e[10]! * z0 + e[14]!;
        if (this.chest && y0 < this.torsoTop + 0.03) {     // hair that lies on the shoulders, chest or back goes with them, not with the head
          const w = 0.85 * smooth(this.torsoTop + 0.03, this.torsoTop - 0.07, y0), wl = smooth(this.torsoTop - 0.13, this.torsoTop - 0.27, y0), m = Sm.elements, l = Bm.elements, mx = (r: number) => lerp(m[r]! * x0 + m[r + 4]! * y0 + m[r + 8]! * z0 + m[r + 12]!, l[r]! * x0 + l[r + 4]! * y0 + l[r + 8]! * z0 + l[r + 12]!, wl);
          tx = lerp(tx, mx(0), w); ty = lerp(ty, mx(1), w); tz = lerp(tz, mx(2), w);
        }
        if (first || k < G.fixed) { X[i] = Q[i] = tx; X[i + 1] = Q[i + 1] = ty; X[i + 2] = Q[i + 2] = tz; continue; }
        const s = (k - G.fixed + 1) / (NP - G.fixed), carry = 1 - 0.45 * s;
        for (const A of [X, Q]) {
          const ax = A[i]!, ay = A[i + 1]!, az = A[i + 2]!;
          A[i] = ax + carry * (D[0]! * ax + D[4]! * ay + D[8]! * az + D[12]! - ax); A[i + 1] = ay + carry * (D[1]! * ax + D[5]! * ay + D[9]! * az + D[13]! - ay); A[i + 2] = az + carry * (D[2]! * ax + D[6]! * ay + D[10]! * az + D[14]! - az);
        }
        const K = 1 - Math.exp(-h * lerp(40, 8, Math.sqrt(s)));
        const vx = (X[i]! - Q[i]!) * damp, vy = (X[i + 1]! - Q[i + 1]!) * damp, vz = (X[i + 2]! - Q[i + 2]!) * damp;
        Q[i] = X[i]!; Q[i + 1] = X[i + 1]!; Q[i + 2] = X[i + 2]!;
        X[i] = X[i]! + vx; X[i + 1] = X[i + 1]! + vy; X[i + 2] = X[i + 2]! + vz;
        X[i] = X[i]! + (tx - X[i]!) * K; X[i + 1] = X[i + 1]! + (ty - X[i + 1]!) * K; X[i + 2] = X[i + 2]! + (tz - X[i + 2]!) * K;
        for (const c of caps) {
          const px = X[i]! - c.ax, py = X[i + 1]! - c.ay, pz = X[i + 2]! - c.az, t = clamp((px * c.dx + py * c.dy + pz * c.dz) / (c.dx * c.dx + c.dy * c.dy + c.dz * c.dz || 1), 0, 1), qx = px - c.dx * t, qy = py - c.dy * t, qz = pz - c.dz * t, d = len3(qx, qy, qz);
          if (d < c.r && d > 1e-6) { const m = (c.r - d) / d; X[i] = X[i]! + qx * m; X[i + 1] = X[i + 1]! + qy * m; X[i + 2] = X[i + 2]! + qz * m; }
        }
        // length first, then push out, alternating: the last word belongs to whichever keeps the point outside, at equal length
        const j = i - 3, rest = len3(x0 - G.p[k * 3 - 3]!, y0 - G.p[k * 3 - 2]!, z0 - G.p[k * 3 - 1]!);
        for (let pass = 0; pass < 5; pass++) {
          let hit = false;
          p.set(X[i]!, X[i + 1]!, X[i + 2]!).applyMatrix4(Hi);
          if (this.ang(p).el > -0.95) { const r0 = p.distanceTo(this.C); this.skull(p, 0.006); if (p.distanceTo(this.C) > r0 + 1e-7) { p.applyMatrix4(this.H); X[i] = p.x; X[i + 1] = p.y; X[i + 2] = p.z; hit = true; } }
          if (this.chest) {     // into the torso's own rest space (chest above, waist below, blended), pushed out there, and the push carried back
            p.set(X[i]!, X[i + 1]!, X[i + 2]!).applyMatrix4(Si);
            const w = smooth(this.torsoTop - 0.13, this.torsoTop - 0.27, p.y);
            if (w > 0) { pb.set(X[i]!, X[i + 1]!, X[i + 2]!).applyMatrix4(Bi); p.lerp(pb, w); }
            if (p.y < this.torsoTop && Math.abs(p.x) < 0.13) {
              const x1 = p.x, z1 = p.z;
              this.torso(p, 0.006);
              const dx = p.x - x1, dz = p.z - z1;
              if (dx || dz) { const m = (w > 0.5 ? Bm : Sm).elements; X[i] = X[i]! + m[0]! * dx + m[8]! * dz; X[i + 1] = X[i + 1]! + m[1]! * dx + m[9]! * dz; X[i + 2] = X[i + 2]! + m[2]! * dx + m[10]! * dz; hit = true; }
            }
          }
          const lx = X[i]! - X[j]!, ly = X[i + 1]! - X[j + 1]!, lz = X[i + 2]! - X[j + 2]!, L = len3(lx, ly, lz) || 1e-6, f = rest / L;
          X[i] = X[j]! + lx * f; X[i + 1] = X[j + 1]! + ly * f; X[i + 2] = X[j + 2]! + lz * f;
          if (!hit && pass > 0) break;
        }
        // never move further in one frame than a fast swing could
        const mx = X[i]! - Q[i]!, my = X[i + 1]! - Q[i + 1]!, mz = X[i + 2]! - Q[i + 2]!, mv = len3(mx, my, mz);
        if (mv > 0.05) { Q[i] = X[i]! - mx * 0.05 / mv; Q[i + 1] = X[i + 1]! - my * 0.05 / mv; Q[i + 2] = X[i + 2]! - mz * 0.05 / mv; }
      }
    });
    this.init = true;
  }
  reset() { this.init = false; }
  /** QA: simulated guide points and their rest shape (head space), for attachment, stretch and penetration checks. */
  inspect() { return { np: NP, pos: Array.from(this.pos), rest: this.guides.map((g) => Array.from(g.p)), fixed: this.guides.map((g) => g.fixed), H: this.H.elements.slice(), face: this.guides.map((g) => g.face) }; }
  /** deepest guide point inside the torso map (garments included), mm; fixed points are the authored style and are not counted */
  where: number[] = [];
  torsoDepth() {
    if (!this.chest) return 0;
    const Sm = this.modelOf(this.chest).multiply(this.S0inv), Si = Sm.clone().invert(), Bi = this.belly ? this.modelOf(this.belly).multiply(this.B0inv).invert() : Si, p = new THREE.Vector3();
    let worst = 0;
    this.guides.forEach((G, g) => { for (let k = G.fixed; k < NP; k++) { const i = (g * NP + k) * 3; p.set(this.pos[i]!, this.pos[i + 1]!, this.pos[i + 2]!).applyMatrix4(Si); p.lerp(new THREE.Vector3(this.pos[i]!, this.pos[i + 1]!, this.pos[i + 2]!).applyMatrix4(Bi), smooth(this.torsoTop - 0.13, this.torsoTop - 0.27, p.y)); if (p.y >= this.torsoTop || Math.abs(p.x) > 0.085) continue; const x = p.x, z = p.z; this.torso(p, 0); const d = Math.hypot(p.x - x, p.z - z); if (d > worst) { worst = d; this.where = [x, p.y - this.torsoTop, z, G.p[k * 3]!, G.p[k * 3 + 1]! - this.torsoTop, G.p[k * 3 + 2]!, k, g].map((v) => +v.toFixed(3)); } } });
    return worst * 1000;
  }
  /** head motion since the last update was a cut (clip loop or start), not movement */
  cut = false;
  clearance() {   // deepest point of any guide inside the skull, in head space (mm)
    const Hi = new THREE.Matrix4().copy(this.H).invert(), p = new THREE.Vector3(); let worst = 0;
    for (let i = 0; i < this.pos.length; i += 3) { p.set(this.pos[i]!, this.pos[i + 1]!, this.pos[i + 2]!).applyMatrix4(Hi); const a = this.ang(p); if (a.el > -0.85) worst = Math.max(worst, this.radius(a.az, a.el) - p.distanceTo(this.C)); }
    return worst * 1000;
  }
  dispose() { this.u.uG.value?.dispose(); this.locks?.geometry.dispose(); this.cap?.geometry.dispose(); this.mat.dispose(); this.capMat.dispose(); this.group.removeFromParent(); }
}

function resample(pts: THREE.Vector3[], n: number) {
  const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), out = new Float32Array(n * 3);
  c.arcLengthDivisions = 60;
  for (let i = 0; i < n; i++) { const p = c.getPointAt(i / (n - 1)); out.set([p.x, p.y, p.z], i * 3); }
  return out;
}
