import * as THREE from 'three';

/**
 * Steady hair and brows. No geometry, texture or colour is changed; the fine strands stay fine.
 *  Distance: averaged down into small mipmaps, strand alpha falls under its own threshold, so locks and brows thin out and shimmer. The alpha is
 *  raised again by the mip level that is being read, which keeps the covered area the same near and far.
 *  Brows: the cards lie a fraction of a millimetre above the skin. They are pulled towards the eye in depth only, so skin never cuts through them.
 */
export function steadySurfaces(root: THREE.Object3D, anisotropy: number) {
  const done = new Set<THREE.Material>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh; if (!mesh.isMesh) return;
    for (const m of [mesh.material].flat() as THREE.MeshStandardMaterial[]) {
      if (/^K_Eyes/.test(mesh.name) && m.map && !done.has(m)) { done.add(m); sharpEyes(m); continue; }
      if (done.has(m) || !m.map || !m.alphaToCoverage) continue;
      done.add(m);
      const brow = /Brow/.test(m.name);
      m.map.anisotropy = Math.max(m.map.anisotropy, anisotropy); m.map.needsUpdate = false;
      const before = m.onBeforeCompile; m.userData.plain = before; const key = m.customProgramCacheKey.bind(m)();
      m.onBeforeCompile = (sh, r) => { before.call(m, sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
{ vec2 kT = vMapUv * vec2(textureSize(map, 0)); float kL = max(0.0, 0.5 * log2(max(dot(dFdx(kT), dFdx(kT)), dot(dFdy(kT), dFdy(kT)))));
  diffuseColor.a = ${brow ? 'smoothstep(0.22, 0.56, diffuseColor.a * (1.0 + kL * 0.03))' : 'clamp(diffuseColor.a * (1.0 + kL * 0.2), 0.0, 1.0)'}; }`); };
      m.customProgramCacheKey = () => `${key}|steady${/Brow/.test(m.name) ? 'b' : ''}`;
      // blended, not covered: four samples a pixel are too few for a card two pixels high, and it flickered with every step
      if (brow) { m.alphaTest = 0; m.alphaToCoverage = false; m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; }
      m.needsUpdate = true;
    }
  });
}
/** The irises are small islands in the eye texture: at a distance the small mipmaps mix them into the white, and the eyes look empty. A much sharper level is read. */
function sharpEyes(m: THREE.MeshStandardMaterial) {
  const before = m.onBeforeCompile; m.userData.plain = before; const key = m.customProgramCacheKey.bind(m)();
  m.onBeforeCompile = (sh, r) => { before.call(m, sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'diffuseColor *= texture2D(map, vMapUv, -2.6);'); };
  m.customProgramCacheKey = () => `${key}|sharp`; m.needsUpdate = true;
}
/**
 * On a transparent window, alpha-to-coverage also leaves its partial alpha in the picture, and the desktop shows through hair that is in truth
 * fully covered. After everything is drawn, every sample that has something solid in it (depth was written) is made opaque. Soft things without
 * depth, the floor shadow and the edges between samples, stay soft.
 */
export function sealAlpha(): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }', fragmentShader: 'void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }',
    transparent: true, depthWrite: false, depthFunc: THREE.GreaterDepth, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor,
  }));
  m.frustumCulled = false; m.renderOrder = 10000; m.name = 'seal';
  return m;
}
