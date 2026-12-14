import * as THREE from 'three';

/**
 * Path B only: the prototype GLB has no facial geometry, so eyes, lashes, brows, lips, blush,
 * the tear, the necklace, the lace texture and the tights' flowers are painted in the fragment
 * shader in bind-pose coordinates (ported unchanged from reference/…/demo/index.html).
 * Region ids live in `aRegion`: 0 skin, 1 hair, 2 lilac top, 3 cardigan, 4 skirt, 5 tights, 6 shoes.
 *
 * The prototype was authored for three r128's linear output, so all its colours are sRGB values;
 * they are converted to linear at the end so they look the same under r170's sRGB output.
 */
export interface FaceUniforms {
  uEye: { value: number };
  uHappy: { value: number };
  uSmile: { value: number };
  uBrowIn: { value: number };
  uBrowUp: { value: number };
  uMouth: { value: number };
  uGaze: { value: THREE.Vector2 };
  uTear: { value: number };
  uTime: { value: number };
}

export function makeFaceUniforms(): FaceUniforms {
  return {
    uEye: { value: 1 }, uHappy: { value: 0 }, uSmile: { value: 0.5 }, uBrowIn: { value: 0 }, uBrowUp: { value: 0 },
    uMouth: { value: 0 }, uGaze: { value: new THREE.Vector2() }, uTear: { value: 0 }, uTime: { value: 0 },
  };
}

const PAINT_FACE = /* glsl */ `
varying float vRegion; varying vec3 vBind;
uniform float uEye, uHappy, uSmile, uBrowIn, uBrowUp, uMouth, uTear, uTime; uniform vec2 uGaze;
float sst(float a, float b, float x){ return smoothstep(a, b, x); }
vec3 srgbToLinear(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 paintFace(vec3 col, vec3 p){
  vec2 f = p.xy; float s = f.x < 0.0 ? -1.0 : 1.0; float ax = abs(f.x);
  // blush
  col = mix(col, vec3(0.80, 0.44, 0.45), 0.20 * sst(0.02, 0.0, length((vec2(ax, f.y) - vec2(0.046, 1.433)) * vec2(1.0, 1.35))));
  // brows
  float u = clamp((ax - 0.011) / 0.04, 0.0, 1.0);
  float by = 1.4815 + 0.0045 * sin(u * 2.6) - 0.002 * u + uBrowUp * 0.005 + uBrowIn * 0.0065 * (1.0 - u);
  float bt = mix(0.0042, 0.0024, u);
  float brow = sst(bt, bt * 0.35, abs(f.y - by)) * sst(0.010, 0.013, ax) * sst(0.053, 0.049, ax);
  col = mix(col, vec3(0.13, 0.09, 0.07), brow * 0.92);
  // eyes
  vec2 q = vec2(ax - 0.0315, f.y - 1.4605);
  float ex = 0.0192, eh = 0.0100 * clamp(uEye, 0.0, 1.3);
  float hy = q.y > 0.0 ? eh : eh * 0.72;
  if (uEye > 0.16 && uHappy < 0.5) {
    float e = (q.x / ex) * (q.x / ex) + (q.y / max(hy, 1e-4)) * (q.y / max(hy, 1e-4));
    float scl = sst(1.0, 0.82, e);
    col = mix(col, vec3(0.96, 0.93, 0.89), scl);
    vec2 iq = vec2(f.x - (s * 0.0315 + uGaze.x * 0.0042), f.y - (1.4600 + uGaze.y * 0.0024));
    float ir = length(iq);
    float iris = sst(0.0094, 0.0082, ir) * scl;
    col = mix(col, mix(vec3(0.16, 0.08, 0.04), vec3(0.36, 0.20, 0.10), sst(0.0025, 0.0088, ir)), iris);
    col = mix(col, vec3(0.03, 0.02, 0.02), sst(0.0042, 0.0034, ir) * scl);
    col = mix(col, vec3(1.0), sst(0.0022, 0.0012, length(iq - vec2(-0.003, 0.0032))) * scl);
    float lash = sst(0.6, 0.05, abs(e - 1.0)) * sst(-0.3 * eh, 0.1 * eh, q.y);
    float wing = sst(0.0019, 0.0007, abs(q.y - (eh * 0.35 + (q.x - ex * 0.8) * 0.55))) * sst(ex * 0.75, ex * 0.9, q.x) * sst(ex * 1.45, ex * 1.25, q.x);
    col = mix(col, vec3(0.05, 0.03, 0.03), clamp(lash + wing, 0.0, 1.0) * 0.95);
    col = mix(col, vec3(0.22, 0.13, 0.10), sst(0.35, 0.0, abs(e - 1.0)) * sst(0.0, -0.4 * eh, q.y) * 0.5);
  } else {
    float k = uHappy > 0.5 ? 1.0 : -0.35;
    float ly = 0.0005 + k * 0.0045 * (1.0 - (q.x / ex) * (q.x / ex));
    float line = sst(0.0021, 0.0008, abs(q.y - ly)) * sst(ex * 1.15, ex * 0.95, abs(q.x));
    col = mix(col, vec3(0.05, 0.03, 0.03), line);
  }
  // Subtle nose definition, painted in bind coordinates so it follows the rig.
  // Soft bridge shading and two nostrils; no protruding geometry to clip through hair.
  float bridge = exp(-pow(f.x / 0.010, 2.0)) * exp(-pow((f.y - 1.435) / 0.020, 2.0));
  col = mix(col, vec3(0.96, 0.70, 0.56), bridge * 0.10);
  float noseTip = exp(-pow(f.x / 0.012, 2.0) - pow((f.y - 1.420) / 0.005, 2.0));
  col = mix(col, vec3(0.67, 0.37, 0.29), noseTip * 0.10);
  float nostril = exp(-pow((ax - 0.008) / 0.003, 2.0) - pow((f.y - 1.416) / 0.002, 2.0));
  col = mix(col, vec3(0.25, 0.12, 0.11), nostril * 0.34);
  // lips
  float w = 0.021 + 0.0017 * uSmile; float xx = f.x / w;
  if (abs(xx) < 1.15) {
    float c = clamp(1.0 - xx * xx, 0.0, 1.0);
    float ym = 1.4055 + uSmile * 0.0032 * xx * xx - abs(min(uSmile, 0.0)) * 0.0012 * c;
    float op = uMouth * 0.0048 * pow(c, 0.6);
    float lipT = 0.0050 * pow(c, 0.55) + 0.0007 * c * (1.0 - sst(0.0, 0.25, abs(xx))) * -1.0;
    float lipB = 0.0068 * pow(c, 0.7);
    float yu0 = ym + op * 0.5, yl0 = ym - op * 0.5;
    float upper = sst(0.0006, 0.0, yu0 - f.y) * sst(0.0006, 0.0, f.y - (yu0 + lipT));
    float lower = sst(0.0006, 0.0, f.y - yl0) * sst(0.0006, 0.0, (yl0 - lipB) - f.y);
    float inner = sst(0.0004, 0.0, abs(f.y - ym) - op * 0.5) * step(0.0002, op);
    col = mix(col, vec3(0.48, 0.18, 0.23), upper);
    col = mix(col, vec3(0.56, 0.23, 0.29), lower);
    col = mix(col, vec3(0.83, 0.55, 0.58), lower * sst(0.003, 0.0, length(vec2(f.x * 0.5, f.y - (yl0 - lipB * 0.45)))) * 0.5);
    col = mix(col, vec3(0.16, 0.04, 0.06), inner);
    col = mix(col, vec3(0.93, 0.90, 0.86), inner * sst(op * 0.5 - 0.0011, op * 0.5 - 0.0005, f.y - ym) * step(0.0018, op));
    col = mix(col, vec3(0.30, 0.10, 0.12), sst(0.0006, 0.0, abs(f.y - ym)) * step(op, 0.0004) * c);
  }
  // tear
  if (uTear > 0.01) {
    // a bigger drop than the prototype's, so the sad mood reads at ~400 px tall
    float ph = fract(uTime * 0.4);
    vec2 tc = vec2(-0.038, 1.452 - ph * 0.036);
    float td = length((f - tc) * vec2(1.0, 0.62));
    float drop = sst(0.0046, 0.0030, td) * uTear * (1.0 - ph * ph);
    col = mix(col, vec3(0.62, 0.84, 1.0), drop);
    col = mix(col, vec3(1.0), sst(0.0014, 0.0006, length(f - tc - vec2(-0.0012, 0.0012))) * drop);
  }
  return col;
}`;

const PAINT_BODY = /* glsl */ `
{ vec3 p = vBind; int r = int(floor(vRegion * 10.0 + 0.5));
  if (r == 1) { float k = sin(p.y * 170.0 + sin(p.x * 60.0) * 4.0 + sin(p.z * 55.0) * 3.0); diffuseColor.rgb *= 0.74 + 0.4 * sst(-0.2, 1.0, k); }
  if (r == 2 || r == 3) { vec2 q = vec2(p.x + p.z * 0.7, p.y) * 260.0; float l = abs(sin(q.x) * sin(q.y)); diffuseColor.rgb *= 0.92 + 0.07 * sst(0.6, 0.9, l) + 0.03 * step(0.5, fract(p.y * 22.0)); }
  if (r == 5 && p.z > -0.02) {
    vec2 cs[5]; cs[0] = vec2(0.086, 0.63); cs[1] = vec2(0.103, 0.37); cs[2] = vec2(0.09, 0.19); cs[3] = vec2(-0.09, 0.53); cs[4] = vec2(-0.104, 0.28);
    for (int i = 0; i < 5; i++) { vec2 d = p.xy - cs[i]; float a = atan(d.y, d.x); float rr = 0.0115 * (0.7 + 0.3 * cos(5.0 * a)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.04, 0.04), sst(rr, rr * 0.8, length(d))); }
  }
  if (r == 0 && p.y > 1.355 && p.z > 0.03) diffuseColor.rgb = paintFace(diffuseColor.rgb, p);
  if (r == 0 && p.y > 1.2 && p.y < 1.34 && p.z > 0.02) {
    float ny = 1.315 - 6.0 * p.x * p.x;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.86, 0.9), sst(0.0012, 0.0004, abs(p.y - ny)) * 0.9);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.92, 0.96), sst(0.005, 0.0035, length(vec2(p.x, p.y - (ny - 0.004)))));
  }
  diffuseColor.rgb = srgbToLinear(diffuseColor.rgb);
}`;

export function makeFaceMaterial(u: FaceUniforms) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aRegion;\nvarying float vRegion;\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position; vRegion = aRegion;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${PAINT_FACE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${PAINT_BODY}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{ int r = int(floor(vRegion * 10.0 + 0.5)); if (r == 6) roughnessFactor = 0.22; if (r == 1) roughnessFactor = 0.45; if (r == 4) roughnessFactor = 0.75; }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ int r = int(floor(vRegion * 10.0 + 0.5)); if (r == 5) { float fr = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 1.4); diffuseColor.rgb *= mix(1.05, 0.38, fr); } }`);
  };
  return m;
}
