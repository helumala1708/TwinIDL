import * as THREE from 'three';

/**
 * hair6 candidate, applied once at load (before the collision helpers read the skin weights). Design unchanged; only how
 * the cloth follows the bones:
 *  - Skirt: KEEP_LEG of each thigh (UpLeg) weight stays, the rest moves to the Hips -> the skirt no longer lifts with every step.
 *  - Cardigan: vertices that follow an arm only partly (arm total < SLEEVE: armpit / side panel / hem pulled by the forearms)
 *    keep KEEP_ARM of their Shoulder/Arm/ForeArm weight, the rest moves to the nearest torso bone (Spine2 / Spine1 / Hips by
 *    height). Sleeves (arm total >= SLEEVE) are untouched -> no torso stretching when she raises or swings her arms.
 */
export function relaxClothWeights(model: THREE.Object3D, opt = { KEEP_LEG: 0.65, KEEP_ARM: 0.35, SLEEVE: 0.6 }) {
  const out = { skirtVerts: 0, cardiganVerts: 0, hemVerts: 0 };
  const meshes: THREE.SkinnedMesh[] = [];
  model.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh && /Skirt|Cardigan/.test(`${m.name} ${m.parent?.name ?? ''}`)) meshes.push(m); });
  // skirt first, then the cardigan (its hem then follows the relaxed skirt)
  meshes.sort((a, b) => (/Skirt/.test(`${a.name} ${a.parent?.name ?? ''}`) ? 0 : 1) - (/Skirt/.test(`${b.name} ${b.parent?.name ?? ''}`) ? 0 : 1));
  const skirtPts: { p: THREE.Vector3; w: Map<string, number> }[] = [];
  for (const o of meshes) {
    const m = o;
    const nm = `${m.name} ${m.parent?.name ?? ''}`; const skirt = /Skirt/.test(nm);
    const g = m.geometry; const si = g.getAttribute('skinIndex') as THREE.BufferAttribute, sw = g.getAttribute('skinWeight') as THREE.BufferAttribute;
    if (!si || !sw) continue;
    const bones = m.skeleton.bones; const idx = (n: string) => bones.findIndex((b) => b.name === n);
    const hips = idx('mixamorigHips'), s1 = idx('mixamorigSpine1'), s2 = idx('mixamorigSpine2');
    const yS1 = s1 >= 0 ? bones[s1].getWorldPosition(new THREE.Vector3()).y : 0, yS2 = s2 >= 0 ? bones[s2].getWorldPosition(new THREE.Vector3()).y : 0;
    const v = new THREE.Vector3(); let changed = 0;
    for (let i = 0; i < si.count; i++) {
      const ids = [0, 1, 2, 3].map((c) => si.getComponent(i, c)), ws = [0, 1, 2, 3].map((c) => sw.getComponent(i, c));
      const name = (b: number) => bones[b]?.name ?? '';
      let moved = 0, target = hips;
      if (skirt) {
        for (let c = 0; c < 4; c++) if (ws[c] > 0 && /UpLeg$/.test(name(ids[c]))) { const d = ws[c] * (1 - opt.KEEP_LEG); ws[c] -= d; moved += d; }
      } else {
        const armTot = ids.reduce((s, b, c) => s + (/(Shoulder|Arm|ForeArm)$/.test(name(b)) ? ws[c] : 0), 0);
        if (armTot > 0.02 && armTot < opt.SLEEVE) {
          for (let c = 0; c < 4; c++) if (ws[c] > 0 && /(Shoulder|Arm|ForeArm)$/.test(name(ids[c]))) { const d = ws[c] * (1 - opt.KEEP_ARM); ws[c] -= d; moved += d; }
          m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld);
          target = v.y > yS2 ? s2 : v.y > yS1 ? s1 : hips;
        }
      }
      if (moved <= 0 || target < 0) continue;
      let slot = ids.indexOf(target);
      if (slot < 0) { slot = ws.indexOf(Math.min(...ws)); if (ws[slot] > 0) { moved += ws[slot]; } ids[slot] = target; ws[slot] = 0; }
      ws[slot] += moved; const tot = ws.reduce((a, b) => a + b, 0) || 1;
      for (let c = 0; c < 4; c++) { si.setComponent(i, c, ids[c]); sw.setComponent(i, c, ws[c] / tot); }
      changed++;
    }
    si.needsUpdate = true; sw.needsUpdate = true;
    if (skirt) {
      out.skirtVerts += changed;
      for (let i = 0; i < si.count; i += 3) {                                         // sample of the relaxed skirt for the hem blend
        const w = new Map<string, number>(); for (let c = 0; c < 4; c++) { const ww = sw.getComponent(i, c); if (ww > 0) w.set(bones[si.getComponent(i, c)].name, ww); }
        m.getVertexPosition(i, v); skirtPts.push({ p: v.clone().applyMatrix4(m.matrixWorld), w });
      }
    } else {
      out.cardiganVerts += changed;
      // hem: below hip level, blend toward the nearest skirt vertex's weights so the two layers move together
      const yH = hips >= 0 ? bones[hips].getWorldPosition(new THREE.Vector3()).y : 0;
      if (skirtPts.length) for (let i = 0; i < si.count; i++) {
        m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld);
        const f = Math.min(0.6, Math.max(0, (yH + 0.03 - v.y) / 0.06)); if (f <= 0) continue;
        let best = Infinity, bw: Map<string, number> | null = null; for (const q of skirtPts) { const d = q.p.distanceToSquared(v); if (d < best) { best = d; bw = q.w; } }
        if (!bw || best > 0.05 * 0.05) continue;
        const W = new Map<string, number>(); for (let c = 0; c < 4; c++) { const ww = sw.getComponent(i, c); if (ww > 0) W.set(bones[si.getComponent(i, c)].name, (W.get(bones[si.getComponent(i, c)].name) ?? 0) + ww * (1 - f)); }
        for (const [k, ww] of bw) W.set(k, (W.get(k) ?? 0) + ww * f);
        const top = [...W.entries()].sort((a2, b2) => b2[1] - a2[1]).slice(0, 4); const tot = top.reduce((s2, e) => s2 + e[1], 0) || 1;
        for (let c = 0; c < 4; c++) { const e = top[c]; const bi = e ? idx(e[0]) : 0; si.setComponent(i, c, bi >= 0 ? bi : 0); sw.setComponent(i, c, e && bi >= 0 ? e[1] / tot : 0); }
        out.hemVerts++;
      }
      si.needsUpdate = true; sw.needsUpdate = true;
    }
  }
  return out;
}
