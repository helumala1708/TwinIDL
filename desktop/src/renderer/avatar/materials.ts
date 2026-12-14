import * as THREE from 'three';

type RGB = [number, number, number];   // linear light
/** Every colour is independent. Nothing is multiplied onto Kannamma's paint: the skin texture holds masks, not colour. */
export interface MaterialSpec {
  skin: RGB; flush: number; freckles: number;
  lips: RGB; lipstick: RGB | null; lipstickAmount: number;
  iris: RGB; beard: number; brow: RGB; browDensity: number; lash: RGB; blush: number; hosiery: RGB;
}
export const DEFAULT_MATERIALS: MaterialSpec = {
  skin: [0.46, 0.27, 0.19], flush: 0.35, freckles: 0, lips: [0.36, 0.15, 0.13], lipstick: null, lipstickAmount: 0,
  iris: [0.07, 0.035, 0.018], beard: 0, brow: [0.02, 0.012, 0.009], browDensity: 1, lash: [0.01, 0.007, 0.006], blush: 0, hosiery: [0.035, 0.03, 0.034],
};
type Uniforms = Record<string, { value: unknown }>;

export class AvatarMaterials {
  private u: Uniforms = {};
  lipTone = 0;
  private brows: THREE.MeshStandardMaterial[] = [];
  private lashes: THREE.MeshStandardMaterial[] = [];
  spec: MaterialSpec = structuredClone(DEFAULT_MATERIALS);

  constructor(private masks: THREE.Texture, irises: { u: number; v: number; r: number }[]) {
    masks.colorSpace = THREE.NoColorSpace;
    masks.flipY = false;
    masks.anisotropy = 4;
    const c = irises.filter((i) => i.r > 0.1);
    this.u = {
      uSkin: { value: new THREE.Vector3() }, uLips: { value: new THREE.Vector3() }, uLipGloss: { value: 0 }, uFlush: { value: 0 }, uBlush: { value: 0 }, uFreckles: { value: 0 },
      uBeard: { value: 0 }, uBeardMap: { value: null }, uBeardCol: { value: new THREE.Vector3() }, uIris: { value: new THREE.Vector3() }, uHose: { value: new THREE.Vector3() },
      uE0: { value: new THREE.Vector3(c[0]?.u, c[0]?.v, c[0]?.r) }, uE1: { value: new THREE.Vector3(c[1]?.u, c[1]?.v, c[1]?.r) },
    };
  }

  /** Attaches by the explicit role stored in the asset, never by file or material name. */
  attach(m: THREE.MeshStandardMaterial) {
    const role = m.userData.role as string | undefined;
    if (role === 'skin') {
      m.map = this.masks;
      m.color.set(0xffffff);
      m.roughness = 0.56;
      this.patch(m, 'skin', `
uniform vec3 uSkin, uLips; uniform float uFlush, uBlush, uFreckles, uLipGloss, uBeard; uniform sampler2D uBeardMap; uniform vec3 uBeardCol;
float kHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec4 kMask;`, `
kMask = texture2D(map, vMapUv);
vec3 kSkin = uSkin;
float kMel = clamp(1.0 - dot(uSkin, vec3(0.3, 0.5, 0.2)) * 1.6, 0.0, 1.0);
kSkin = mix(kSkin, kSkin * vec3(1.06, 0.74, 0.70), kMask.g * uFlush * mix(1.0, 0.6, kMel));
kSkin = mix(kSkin, kSkin * vec3(1.08, 0.60, 0.62), kMask.g * kMask.g * uBlush);
vec2 kCell = vMapUv * 420.0; vec2 kId = floor(kCell); vec2 kP = fract(kCell) - 0.5 - (vec2(kHash(kId), kHash(kId + 7.3)) - 0.5) * 0.6;
kSkin *= 1.0 - 0.35 * uFreckles * smoothstep(0.1, 0.6, kMask.g) * step(0.6, kHash(kId + 3.1)) * smoothstep(0.26, 0.08, length(kP));
kSkin *= exp((kMask.b - 0.5) * 1.5);
if (uBeard > 0.0) { float bz = texture2D(uBeardMap, vMapUv).r; vec2 bc = vMapUv * vec2(760.0, 620.0); float hs = kHash(floor(bc)); vec2 bp = fract(bc) - 0.5 - (vec2(hs, kHash(floor(bc) + 9.1)) - 0.5) * 0.5;
  float dots = smoothstep(0.36, 0.12, length(bp * vec2(1.0, 0.6))); float far = clamp(fwidth(bc.x) * 1.4 - 0.4, 0.0, 1.0); dots = mix(dots, 0.5, far);
  kSkin = mix(kSkin, uBeardCol, clamp(smoothstep(0.08, 0.6, bz) * (0.30 * min(uBeard * 2.0, 1.0) + 0.75 * dots * uBeard + 0.35 * max(uBeard - 0.5, 0.0)), 0.0, 0.95)); }
diffuseColor.rgb = mix(kSkin, uLips * exp((kMask.b - 0.5)), smoothstep(0.35, 0.8, kMask.r));`,
      '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, mix(0.5, 0.3, uLipGloss), kMask.r);',
      // cheap skin translucency: a little of the skin colour survives in shadow, warmer than the lit side
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(0.10, 0.055, 0.045);');
    } else if (role === 'eye' && m.userData.top) {      // the eye as it was painted, tinted from its own brown: with the default colour nothing changes
      this.patch(m, 'eyeTop', 'uniform vec3 uIris, uE0, uE1;', `#include <map_fragment>
{ vec3 e = distance(vMapUv, uE0.xy) < distance(vMapUv, uE1.xy) ? uE0 : uE1; float d = distance(vMapUv, e.xy) / e.z; float l = dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2));
  float ring = smoothstep(1.0, 0.9, d) * smoothstep(0.30, 0.40, d) * (1.0 - smoothstep(0.25, 0.5, l)); diffuseColor.rgb = mix(diffuseColor.rgb, min(diffuseColor.rgb * uIris / vec3(0.07, 0.035, 0.018), vec3(0.9)), ring); }`);
    } else if (role === 'eye') {
      this.patch(m, 'eye', 'uniform vec3 uIris, uE0, uE1;', `#include <map_fragment>
{ vec3 e = distance(vMapUv, uE0.xy) < distance(vMapUv, uE1.xy) ? uE0 : uE1; float d = distance(vMapUv, e.xy) / e.z;
  float l = dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2)); float ring = smoothstep(1.04, 0.94, d) * smoothstep(0.30, 0.40, d);
  float spark = smoothstep(0.25, 0.5, l);
  vec3 c = uIris * (0.55 + 16.0 * l) * mix(0.55, 1.25, smoothstep(0.0, 1.0, 1.0 - abs(d - 0.5) * 1.8));
  diffuseColor.rgb = mix(diffuseColor.rgb, min(c, vec3(0.9)), ring * (1.0 - spark)); }`);
    } else if (role === 'hosiery') {
      this.patch(m, 'hose', 'uniform vec3 uHose;', '#include <map_fragment>\ndiffuseColor.rgb = uHose * (0.35 + 14.0 * dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2)));');
    } else if (role === 'brow') this.brows.push(this.flat(m));
    else if (role === 'lash') this.lashes.push(m);
  }
  /** Brow cards: the texture supplies only coverage; the colour is the material's own. */
  private flat(m: THREE.MeshStandardMaterial) {
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '{ vec2 kT = vMapUv * vec2(textureSize(map, 0)); float kL = max(0.0, 0.5 * log2(max(dot(dFdx(kT), dFdx(kT)), dot(dFdy(kT), dFdy(kT))))); diffuseColor.a *= smoothstep(0.12, 0.85, texture2D(map, vMapUv).a * (1.0 + kL * 0.07)); }');
    };
    m.alphaTest = 0; m.alphaToCoverage = false; m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2;
    m.customProgramCacheKey = () => 'kBrow';
    return m;
  }
  private patch(m: THREE.MeshStandardMaterial, key: string, head: string, map: string, rough?: string, emissive?: string) {
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.u);
      let f = head + '\n' + sh.fragmentShader.replace('#include <map_fragment>', map);
      if (rough) f = f.replace('#include <roughnessmap_fragment>', rough);
      if (emissive) f = f.replace('#include <emissivemap_fragment>', emissive);
      sh.fragmentShader = f;
    };
    m.customProgramCacheKey = () => 'kP3-' + key;
    m.needsUpdate = true;
  }

  setBeardMask(t: THREE.Texture) { t.colorSpace = THREE.NoColorSpace; t.flipY = false; this.u.uBeardMap!.value = t; }
  dispose() { this.masks.dispose(); (this.u.uBeardMap!.value as THREE.Texture | null)?.dispose(); this.brows = []; this.lashes = []; }
  apply(spec: Partial<MaterialSpec>) {
    this.spec = { ...this.spec, ...spec };
    const s = this.spec, v = (k: string, c: RGB) => (this.u[k]!.value as THREE.Vector3).set(...c);
    v('uSkin', s.skin); v('uIris', s.iris); v('uHose', s.hosiery);
    const k = s.lipstick ? s.lipstickAmount : 0;
    const t = this.lipTone;      // an unpainted masculine mouth is closer to the skin
    v('uLips', s.lips.map((x, i) => (x * (1 - t) + s.skin[i]! * 0.72 * t) * (1 - k) + (s.lipstick?.[i] ?? 0) * k) as RGB);
    this.u.uLipGloss!.value = k; this.u.uFlush!.value = s.flush; this.u.uBlush!.value = s.blush; this.u.uFreckles!.value = s.freckles;
    this.u.uBeard!.value = s.beard; (this.u.uBeardCol!.value as THREE.Vector3).set(s.brow[0] * 0.9 + 0.006, s.brow[1] * 0.9 + 0.005, s.brow[2] * 0.9 + 0.004);
    for (const m of this.brows) { m.color.setRGB(...s.brow); m.opacity = s.browDensity; }
    for (const m of this.lashes) m.color.setRGB(...s.lash);
  }
}
