import * as THREE from 'three';

export type Slot = 'top' | 'outer' | 'bottom' | 'full' | 'legwear' | 'footwear' | 'ears' | 'neck' | 'wrist' | 'hands' | 'head' | 'face' | 'waist';
export interface WornItem { id: string; colors?: Record<string, string> }
export type Outfit = Partial<Record<Slot, WornItem>>;
export type Region = 'head' | 'torso' | 'hips' | 'thigh' | 'shin' | 'foot' | 'upperarm' | 'forearm' | 'hand';
export interface CatalogueItem { id: string; slot: Slot; label: string; base: string; triangles: number; colors: { name: string; color: string }[]; lift?: number; themes?: string[]; skirt?: boolean; meshes?: string[]; covers?: Region[] }
interface Group { start: number; count: number; name: string; color: string; fabric: string; rough: number; metal: number }
export interface Kgm { id?: string; slot?: Slot; label?: string; groups?: Group[]; covers: Region[]; joints: string[]; lift?: number; skirt?: boolean; arrays: { position: Float32Array; normal: Float32Array; uv: Float32Array; joints: Uint8Array; weights: Float32Array; index: Uint32Array; hideBase?: Uint8Array; hideRest?: Uint8Array } }

/** The outfit the feminine base was approved with: meshes inside its own GLB, offered as ordinary wardrobe items. */
export const CLASSIC: CatalogueItem[] = [
  { id: 'classic-cardigan', slot: 'outer', label: 'Lace cardigan', base: 'feminine', triangles: 9152, colors: [], meshes: ['K_Cardigan'], covers: [] },
  { id: 'classic-top', slot: 'top', label: 'Lace top', base: 'feminine', triangles: 2348, colors: [], meshes: ['K_Top', 'K_TopLining'], covers: [] },
  { id: 'classic-skirt', slot: 'bottom', label: 'Black skirt', base: 'feminine', triangles: 13684, colors: [], meshes: ['K_Skirt', 'K_Shorts'], covers: ['hips'], skirt: true },
  { id: 'classic-tights', slot: 'legwear', label: 'Patterned tights', base: 'feminine', triangles: 6456, colors: [], meshes: ['K_Tights'], covers: ['thigh', 'shin', 'foot'] },
  { id: 'classic-loafers', slot: 'footwear', label: 'Loafers', base: 'feminine', triangles: 10032, colors: [], meshes: ['K_Loafers'], covers: ['foot'] },
  { id: 'classic-necklace', slot: 'neck', label: 'Layered necklaces', base: 'feminine', triangles: 2690, colors: [], meshes: ['K_NecklaceLong', 'K_NecklaceShort', 'K_PendantDaisy', 'K_PendantHeart'] },
  { id: 'classic-bangles', slot: 'wrist', label: 'Bangles and red thread', base: 'feminine', triangles: 2112, colors: [], meshes: ['K_BangleA', 'K_BangleB', 'K_RedThread'] },
  { id: 'classic-studs', slot: 'ears', label: 'Pearl studs', base: 'feminine', triangles: 240, colors: [], meshes: ['K_StudL', 'K_StudR'] },
];
export const CLASSIC_MESHES = new Set(CLASSIC.flatMap((c) => c.meshes!));
export const DEFAULT_OUTFIT: Record<string, Outfit> = {
  feminine: Object.fromEntries(CLASSIC.map((c) => [c.slot, { id: c.id }])),
  masculine: { top: { id: 'basic-tee' }, bottom: { id: 'basic-jeans' }, footwear: { id: 'basic-sneakers' } },
};

export async function loadKgm(url: string): Promise<Kgm> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const buf = await r.arrayBuffer(), n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  const T = { float32: Float32Array, uint32: Uint32Array, uint8: Uint8Array } as const, arrays: Record<string, unknown> = {};
  for (const [k, a] of Object.entries(head.arrays as Record<string, { offset: number; length: number; type: keyof typeof T }>)) arrays[k] = new T[a.type](buf.slice(4 + n + a.offset, 4 + n + a.offset + a.length * T[a.type].BYTES_PER_ELEMENT));
  return { ...head, arrays };
}

/** Which part of the body a vertex belongs to: its strongest joint. */
export function regionOf(joint: string): Region {
  const j = joint.replace('mixamorig', '').replace(/^(Left|Right)/, '');
  if (/^(Hand)/.test(j)) return 'hand';
  if (j === 'ForeArm') return 'forearm';
  if (j === 'Arm') return 'upperarm';
  if (j === 'UpLeg') return 'thigh';
  if (j === 'Leg') return 'shin';
  if (j === 'Foot' || j === 'ToeBase') return 'foot';
  if (j === 'Hips') return 'hips';
  if (/^(Spine|Shoulder)/.test(j)) return 'torso';
  return 'head';
}

/** Cloth shading without texture files: weave, knit, denim, leather and so on are computed from the garment's own coordinates. */
const FABRIC: Record<string, string> = {
  plain: 'kF = 1.0 + 0.03 * kn(p * 60.0);',
  knit: 'vec2 q = p * vec2(300.0, 340.0); q.x += mod(floor(q.y), 2.0) * 0.5; vec2 c = fract(q) - 0.5; kF = 0.93 + 0.12 * smoothstep(0.5, 0.1, length(c)); kB = 0.0006 * smoothstep(0.5, 0.1, length(c));',
  chunky: 'vec2 q = p * vec2(95.0, 110.0); float s = fract(q.x); float d = abs(fract(q.y + abs(s - 0.5) * 1.2) - 0.5); kF = 0.78 + 0.3 * smoothstep(0.5, 0.08, d) * smoothstep(0.0, 0.12, min(s, 1.0 - s)); kB = 0.0022 * smoothstep(0.5, 0.1, d);',
  crochet: 'vec2 q = p * 70.0; vec2 c = fract(q) - 0.5; float a = atan(c.y, c.x), r = length(c); float f = smoothstep(0.04, 0.0, abs(r - 0.28 - 0.07 * cos(a * 5.0))); kF = 0.72 + 0.34 * max(f, smoothstep(0.1, 0.04, r)) + 0.12 * smoothstep(0.4, 0.5, max(abs(c.x), abs(c.y))); kB = 0.002 * f;',
  denim: 'float a = (p.x + p.y) * 2600.0; float t = sin(a) * smoothstep(2.2, 0.8, fwidth(a)); kF = 0.9 + 0.09 * t + 0.1 * kn(p * 18.0) + 0.05 * kn(p * 220.0);',
  leather: 'float n = kn(p * 210.0) * 0.6 + kn(p * 90.0) * 0.4; kF = 0.92 + 0.14 * n + 0.1 * kn(p * 9.0); kB = 0.0012 * n;',
  satin: 'kF = 1.0 + 0.02 * kn(p * 12.0);',
  wool: 'kF = 0.9 + 0.1 * kn(p * 320.0) + 0.1 * kn(p * 120.0) + 0.06 * sin((p.x + p.y) * 900.0);',
  linen: 'kF = 0.93 + 0.06 * sin(p.x * 1500.0) * 0.5 + 0.06 * sin(p.y * 1500.0) * 0.5 + 0.07 * kn(p * vec2(30.0, 260.0));',
  lace: 'vec2 q = p * 55.0; vec2 c = fract(q) - 0.5; float a = atan(c.y, c.x), r = length(c); kF = 0.82 + 0.25 * smoothstep(0.05, 0.0, abs(r - 0.3 - 0.08 * cos(a * 6.0)));',
  plaid: 'vec2 q = fract(p * 22.0); float s = smoothstep(0.02, 0.0, abs(q.x - 0.5) - 0.16) + smoothstep(0.02, 0.0, abs(q.y - 0.5) - 0.16); kF = 1.0 - 0.26 * s + 0.3 * (step(abs(q.x - 0.5), 0.02) + step(abs(q.y - 0.5), 0.02));',
  floral: 'vec2 q = p * 26.0; q.x += mod(floor(q.y), 2.0) * 0.5; vec2 c = fract(q) - 0.5; float a = atan(c.y, c.x), r = length(c); float f = smoothstep(0.03, 0.0, r - 0.17 - 0.07 * cos(a * 5.0)); kF = 1.15 - 0.75 * f + 0.5 * smoothstep(0.05, 0.02, r);',
  metal: 'kF = 1.0;',
};
export function fabricMaterial(g: { color: string; fabric: string; rough: number; metal: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: g.color, roughness: g.rough, metalness: g.metal, side: THREE.DoubleSide });
  m.envMapIntensity = g.metal > 0.5 ? 1.3 : g.fabric === 'satin' ? 1.1 : 0.55;
  const code = FABRIC[g.fabric] ?? FABRIC.plain!;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec2 kUv;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nkUv = uv;');
    sh.vertexShader = sh.vertexShader.replace('varying vec2 kUv;', '#ifndef USE_UV\n#ifndef USE_ANISOTROPY\n#endif\n#endif\nvarying vec2 kUv;');
    sh.fragmentShader = `varying vec2 kUv;
float kh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float kn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(kh(i), kh(i + vec2(1, 0)), f.x), mix(kh(i + vec2(0, 1)), kh(i + vec2(1, 1)), f.x), f.y) * 2.0 - 1.0; }
` + sh.fragmentShader.replace('#include <map_fragment>', `float kF = 1.0, kB = 0.0; { vec2 p = kUv; ${code} } diffuseColor.rgb *= kF;`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (kB != 0.0) { vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition); float bx = clamp(dFdx(kB), -0.002, 0.002), by = clamp(dFdy(kB), -0.002, 0.002); vec3 r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1); normal = normalize(abs(det) * normal - sign(det) * (bx * r1 + by * r2)); }');
  };
  m.customProgramCacheKey = () => 'kFab-' + g.fabric;
  return m;
}
export function garmentGeometry(k: Kgm, names: string[]): THREE.BufferGeometry {
  const map = k.joints.map((n) => Math.max(0, names.indexOf(n))), g = new THREE.BufferGeometry(), A = k.arrays;
  g.setAttribute('position', new THREE.BufferAttribute(A.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(A.normal, 3)); g.setAttribute('uv', new THREE.BufferAttribute(A.uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array.from(A.joints, (j) => map[j]!), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(A.weights, 4));
  g.setIndex(new THREE.BufferAttribute(A.index, 1));
  (k.groups ?? []).forEach((x, i) => g.addGroup(x.start, x.count, i));
  return g;
}
