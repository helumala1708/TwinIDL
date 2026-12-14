import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { BootConfig, Bridge } from '../shared/types';
import type { AnimName, CompanionCharacter } from './character/types';
import type { Stage } from './stage';
import { hairAudit } from './character/hairAudit';

/**
 * EXPERIMENTAL character inspector (--inspect, usually with --character=v10): an enlarged, opaque, interactive view to
 * isolate defects. Orbit camera (drag / wheel / right-drag), full-body and face presets, clip selector, pause/step,
 * playback speed, look-at test, wireframe, hair-spring switch, and visibility toggles for hair, head (with eyes, brows,
 * lashes, liner), body skin and clothing (split from the single body mesh by its face-shader region ids).
 */
declare global { interface Window { __inspect?: InspectApi } }
interface InspectApi {
  ready: boolean; anims: AnimName[];
  view(v: View): void; setLook(m: 'app' | 'studio' | 'neutral' | 'pbr'): void; setMaterials(m: 'native' | 'app'): void;
  hairCollide(on: boolean): unknown;
  hairAudit(): unknown;
  hairJitter(frames?: number): Promise<unknown>;
  stage(name: string, on: boolean): boolean;
  bend(fwdDeg: number, sideDeg?: number): boolean;
  guards(): unknown;
  info(): { sha256: string; url: string; look: string; materials: Record<string, unknown>[] };
  play(a: AnimName): void; pose(a: AnimName, t: number): void; resume(): void;
  show(part: Part, on: boolean): void; wireframe(on: boolean): void; hairPhysics(on: boolean): void; look(p: { x: number; y: number } | null): void;
  audit(): Record<string, unknown>[];
  /** QA: set a facial morph target (glTF target name, e.g. X_JawOpen) on every mesh that has it; returns how many meshes. */
  morph(name: string, value: number): number;
  /** QA: eyes as they are t s into a blink cycle (pauses eye life). */ blinkAt(t: number, smile?: number): boolean; eyeLife(on: boolean): boolean;
  /** QA: set her mood (drives the morph-face eyes through eye life). */ mood(m: string): void;
}
type Part = 'hair' | 'head' | 'skin' | 'clothing';
type View = 'body' | 'face' | 'faceq' | 'back' | 'side' | 'upper' | 'threequarter' | 'hair';

export function runInspector(ch: CompanionCharacter, stage: Stage, _bridge: Bridge, cfg: BootConfig) {
  const hud = document.getElementById('hud')!;
  stage.renderer.setClearColor(0x24222c, 1);
  stage.shadow.visible = true;
  const cam = stage.camera; cam.fov = 30; cam.near = 0.01; cam.updateProjectionMatrix();
  const controls = new OrbitControls(cam, stage.renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.1; controls.minDistance = 0.15; controls.maxDistance = 8;
  // Stage.layout() re-frames the camera on resize; keep the user's orbit instead.
  addEventListener('resize', () => { const p = cam.position.clone(); queueMicrotask(() => { cam.position.copy(p); cam.aspect = innerWidth / innerHeight; cam.fov = 30; cam.updateProjectionMatrix(); controls.update(); }); });

  /* ---------- parts ---------- */
  const groups: Record<Part, THREE.Object3D[]> = { hair: [], head: [], skin: [], clothing: [] };
  let body: THREE.SkinnedMesh | null = null;
  ch.object3d.traverse((o) => {
    const n = o.name, pn = o.parent?.name ?? '';
    if (!(o as THREE.Mesh).isMesh) return;
    const nm = n + ' ' + pn;
    if (/Hair/.test(nm)) groups.hair.push(o);
    else if (/(V10_|K_)(Head|Eyes|Brows|Lashes|Liner)/.test(nm)) groups.head.push(o);
    else if (/K_(Top|TopLining|Cardigan|Skirt|Shorts|Tights|Shoes)/.test(nm)) groups.clothing.push(o);   // Phase 6+: separate garments
    else if (/K_Body/.test(nm)) groups.skin.push(o);
    else if ((o as THREE.SkinnedMesh).isSkinnedMesh && !body) body = o as THREE.SkinnedMesh;
  });
  // body + clothing are one mesh: build two index lists from the region id per triangle (0 = skin, 1 = old hair)
  const shown: Record<Part, boolean> = { hair: true, head: true, skin: true, clothing: true };
  let fullIndex: THREE.BufferAttribute | null = null, skinIdx: number[] = [], clothIdx: number[] = [];
  if (body) {
    const g = (body as THREE.SkinnedMesh).geometry; const reg = g.getAttribute('aRegion');
    if (!g.index) { const a = new Uint32Array(g.getAttribute('position').count); a.forEach((_, i) => (a[i] = i)); g.setIndex(new THREE.BufferAttribute(a, 1)); }
    fullIndex = g.index!.clone();
    if (reg) for (let t = 0; t < fullIndex.count; t += 3) {
      const a = fullIndex.getX(t), b = fullIndex.getX(t + 1), c = fullIndex.getX(t + 2);
      const r = Math.round(reg.getX(a) * 10);
      (r <= 1 ? skinIdx : clothIdx).push(a, b, c);
    }
  }
  function applyBodyIndex() {
    if (!body || !fullIndex) return;
    const g = (body as THREE.SkinnedMesh).geometry; body.visible = shown.skin || shown.clothing;
    if (shown.skin && shown.clothing) g.setIndex(fullIndex);
    else g.setIndex(shown.skin ? skinIdx : clothIdx);
  }
  function show(part: Part, on: boolean) {
    shown[part] = on;
    if ((part === 'skin' || part === 'clothing') && body) applyBodyIndex();
    groups[part].forEach((o) => (o.visible = on));
    render();
  }
  let wire = false;
  function wireframe(on: boolean) {
    wire = on;
    ch.object3d.traverse((o) => {
      const m = (o as THREE.Mesh).material; if (!m) return;
      (Array.isArray(m) ? m : [m]).forEach((x) => { (x as THREE.MeshStandardMaterial).wireframe = on; });
    });
    render();
  }
  const glb = ch as unknown as { hairPhysics?: boolean; isV10?: boolean; resetPhysics(): void };
  const glbAny = ch as unknown as { loadedSha256?: string; setMaterialMode?(m: 'native' | 'app'): void; materialReport?(): Record<string, unknown>[] };
  let matMode: 'native' | 'app' = 'app';
  function hairPhysics(on: boolean) { if ('hairPhysics' in glb) { glb.hairPhysics = on; ch.resetPhysics(); } render(); }

  /* ---------- camera presets ---------- */
  const tmp = new THREE.Vector3();
  function view(v: View) {
    ch.headTop(tmp); const head = tmp.clone(); head.y -= 0.13;
    if (v === 'face') {
      controls.target.copy(head); cam.position.set(head.x, head.y + 0.02, head.z + 0.75);
    } else if (v === 'faceq') {   // QA: face close-up from a three-quarter angle (32 deg toward her left, like the Blender 3/4 renders)
      controls.target.copy(head); cam.position.set(head.x + 0.24, head.y + 0.02, head.z + 0.38);
    } else if (v === 'hair') {
      controls.target.copy(head).add(new THREE.Vector3(0, -0.05, 0)); cam.position.set(head.x - 0.6, head.y + 0.15, head.z - 0.75);
    } else if (v === 'upper') {
      const c = head.clone(); c.y -= 0.22; controls.target.copy(c); cam.position.set(c.x, c.y + 0.03, c.z + 1.5);
    } else if (v === 'threequarter') {
      const h = ch.height; controls.target.set(0, h * 0.55, 0); cam.position.set(2.3, h * 0.65, 2.7);
    } else {
      const h = ch.height; controls.target.set(0, h * 0.52, 0);
      const d = 3.6;
      cam.position.set(v === 'side' ? d : 0, h * 0.6, v === 'side' ? 0 : v === 'back' ? -d : d);
    }
    controls.update();
  }

  /* ---------- playback ---------- */
  const S = { anim: 'idle' as AnimName, paused: false, speed: 1, follow: false };
  let frozen = false;
  function play(a: AnimName) { S.anim = a; frozen = false; ch.play(a); render(); }
  function pose(a: AnimName, t: number) {
    S.anim = a; ch.setFacing(0); ch.play(a, { fade: 0, restart: true }); ch.update(0); ch.resetPhysics();
    for (let k = 0; k < t; k += 1 / 60) ch.update(Math.min(1 / 60, t - k));
    frozen = true; render();
  }
  addEventListener('mousemove', (e) => { if (S.follow) ch.lookAt({ x: e.clientX, y: e.clientY }); });

  /* ---------- panel ---------- */
  function render() {
    const opts = ch.available.map((a) => `<option value="${a}" ${a === S.anim ? 'selected' : ''}>${a}</option>`).join('');
    const tog = (k: string, label: string, on: boolean) => `<button data-t="${k}" class="${on ? 'on' : ''}">${label}</button>`;
    hud.innerHTML = `<h1>Kannamma inspector</h1>
      <div class="status">EXPERIMENTAL · ${cfg.characterUrl.split('/').pop()} · ${ch.available.length} clips${glb.isV10 ? ' · Version 10 head' : ''}</div>
      <div class="status">sha256 ${(glbAny.loadedSha256 || '?').slice(0, 16)}…</div>
      <div>View</div><div class="row">${['body', 'upper', 'face', 'hair', 'threequarter', 'side', 'back'].map((v) => `<button data-v="${v}">${v}</button>`).join('')}</div>
      <div>Lighting</div><div class="row">${(['app', 'studio', 'neutral'] as const).map((m) => `<button data-l="${m}" class="${stage.look === m ? 'on' : ''}">${m}</button>`).join('')}</div>
      <div>Materials</div><div class="row">${(['app', 'native'] as const).map((m) => `<button data-m="${m}" class="${matMode === m ? 'on' : ''}">${m === 'native' ? 'native GLB' : 'app'}</button>`).join('')}</div>
      <div>Animation</div><div class="row"><select id="clip" style="flex:1;height:26px">${opts}</select>
        <button data-a="pause" class="${S.paused || frozen ? 'on' : ''}">${S.paused || frozen ? 'resume' : 'pause'}</button><button data-a="step">step</button></div>
      <div class="row">${[0.25, 0.5, 1].map((s) => `<button data-s="${s}" class="${S.speed === s ? 'on' : ''}">${s}×</button>`).join('')}
        ${tog('follow', 'head follows mouse', S.follow)}</div>
      <div>Show</div><div class="row">${tog('hair', 'hair', shown.hair)}${tog('head', 'head', shown.head)}${tog('skin', 'body skin', shown.skin)}${tog('clothing', 'clothing', shown.clothing)}</div>
      <div class="row">${tog('wire', 'wireframe', wire)}${tog('phys', 'hair spring', !!glb.hairPhysics)}</div>
      <div class="status">Drag: orbit · wheel: zoom · right-drag: pan · Space: pause</div>`;
    (hud.querySelector('#clip') as HTMLSelectElement).onchange = (e) => play((e.target as HTMLSelectElement).value as AnimName);
  }
  hud.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.v) view(d.v as View);
    if (d.l) stage.setLook(d.l as 'app');
    if (d.m) { matMode = d.m as 'app'; glbAny.setMaterialMode?.(matMode); }
    if (d.a === 'pause') { if (frozen) { frozen = false; S.paused = false; } else S.paused = !S.paused; }
    if (d.a === 'step') { S.paused = true; frozen = false; ch.update(1 / 30); }
    if (d.s) S.speed = Number(d.s);
    if (d.t === 'follow') { S.follow = !S.follow; if (!S.follow) ch.lookAt(null); }
    if (d.t === 'hair' || d.t === 'head' || d.t === 'skin' || d.t === 'clothing') { show(d.t, !shown[d.t]); return; }
    if (d.t === 'wire') { wireframe(!wire); return; }
    if (d.t === 'phys') { hairPhysics(!glb.hairPhysics); return; }
    render();
  });
  addEventListener('keydown', (e) => { if (e.key === ' ') { S.paused = !S.paused; frozen = false; render(); } });

  /** Read-only runtime audit: per skinned mesh, vertex/bone counts, influences, and bind consistency
   *  (bone.matrixWorld x boneInverse must be identity in the bind pose). */
  function audit() {
    const out: Record<string, unknown>[] = [];
    ch.object3d.updateMatrixWorld(true);
    ch.object3d.traverse((o) => {
      const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return;
      const sk = m.skeleton; const saved = sk.bones.map((b) => b.quaternion.clone());
      const savedP = sk.bones.map((b) => b.position.clone());
      sk.pose(); ch.object3d.updateMatrixWorld(true);
      let maxErr = 0; const tmp = new THREE.Matrix4();
      sk.bones.forEach((b, i) => {
        tmp.multiplyMatrices(b.matrixWorld, sk.boneInverses[i]).premultiply(new THREE.Matrix4().copy(m.bindMatrixInverse));
        const e = tmp.elements, I = new THREE.Matrix4().elements; for (let k = 0; k < 16; k++) maxErr = Math.max(maxErr, Math.abs(e[k] - I[k]));
      });
      sk.bones.forEach((b, i) => { b.quaternion.copy(saved[i]); b.position.copy(savedP[i]); });
      const w = m.geometry.getAttribute('skinWeight'); let multi = 0, maxInfl = 0;
      for (let i = 0; i < w.count; i++) { let c = 0; for (let k = 0; k < 4; k++) if (w.getComponent(i, k) > 1e-4) c++; maxInfl = Math.max(maxInfl, c); if (c > 1) multi++; }
      out.push({ name: m.name || m.parent?.name, verts: m.geometry.getAttribute('position').count, bones: sk.bones.length,
        bindIdentityMaxError: +maxErr.toExponential(2), maxInfluences: maxInfl, multiInfluenceVerts: multi, keepMaterial: !!(m.userData.keepMaterial || m.parent?.userData.keepMaterial) });
    });
    ch.object3d.updateMatrixWorld(true); return out;
  }
  window.__inspect = { ready: true, anims: ch.available, view, play, pose, resume: () => { frozen = false; S.paused = false; render(); },
    show, wireframe, hairPhysics, look: (p) => ch.lookAt(p), audit,
    morph: (name, value) => {
      let n = 0;
      const el = (ch as unknown as { eyeLife?: { enabled: boolean } | null }).eyeLife; if (el) el.enabled = false;   // QA owns the eyes now
      const names = /^X_Blink(Left|Right)$/.test(name) ? [name, name + 'Mid'] : [name];                              // blink rides over the eyeball
      ch.object3d.traverse((o) => {
        const m = o as THREE.Mesh; const d = m.morphTargetDictionary;
        if (!d || !m.morphTargetInfluences) return;
        names.forEach((nm, i) => { if (nm in d) { m.morphTargetInfluences![d[nm]] = i === 0 ? value : 4 * value * (1 - value); if (i === 0) n++; } });
      });
      render(); return n;
    },
    blinkAt: (t: number, smile = 0) => {
      const el = (ch as unknown as { eyeLife?: { enabled: boolean; sample(t: number, smile?: number): void } | null }).eyeLife;
      if (!el) return false; el.enabled = false; el.sample(t, smile); render(); return true;
    },
    mood: (m: string) => { (ch as unknown as { setMood?(m: string): void }).setMood?.(m); },
    eyeLife: (on: boolean) => { const el = (ch as unknown as { eyeLife?: { enabled: boolean } | null }).eyeLife; if (el) el.enabled = on; return !!el; },
    setLook: (m) => { stage.setLook(m); render(); },
    setMaterials: (m) => { matMode = m; glbAny.setMaterialMode?.(m); render(); },
    bend: (fwdDeg: number, sideDeg = 0) => { const c = ch as unknown as { qaBend?: { fwd: number; side: number } }; if (c.qaBend) { c.qaBend.fwd = fwdDeg * Math.PI / 180; c.qaBend.side = sideDeg * Math.PI / 180; } return !!c.qaBend; },
    guards: () => { const c = ch as unknown as { handGuard?: { stats: unknown } | null; hairFix?: { stats: unknown; stats2: unknown } | null }; return { hand: c.handGuard?.stats ?? null, fix: c.hairFix?.stats ?? null, limit: c.hairFix?.stats2 ?? null, side: (ch as unknown as { sideGuard?: { stats: unknown } | null }).sideGuard?.stats ?? null }; },
    stage: (name: string, on: boolean) => { const c = ch as unknown as Record<string, { enabled: boolean } | null>; const o = c[name]; if (o && 'enabled' in o) { o.enabled = on; return true; } return false; },
    hairJitter: (frames = 90) => new Promise((resolve) => {                       // per-vertex snapping of the DRAWN hair over consecutive real frames
      const parts = ((ch as unknown as { hairCol?: { parts?: { proxy: THREE.Mesh }[] } | null }).hairCol?.parts ?? []);
      const grab = () => { const out: number[] = []; const v = new THREE.Vector3(); for (const p of parts) { const a = p.proxy.geometry.getAttribute('position'); for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a as THREE.BufferAttribute, i).applyMatrix4(p.proxy.matrixWorld); out.push(v.x, v.y, v.z); } } return Float32Array.from(out); };
      const hist: Float32Array[] = []; let snaps = 0, n = 0; const acc: number[] = [];
      const step = () => {
        hist.push(grab()); if (hist.length > 3) hist.shift();
        if (hist.length === 3) { const [a, b, c] = hist; for (let i = 0; i < a.length; i += 3) { const d = Math.hypot(c[i] - 2 * b[i] + a[i], c[i + 1] - 2 * b[i + 1] + a[i + 1], c[i + 2] - 2 * b[i + 2] + a[i + 2]); if (d > 0.01) snaps++; if ((i / 3) % 7 === 0) acc.push(d); } }
        if (++n < frames) requestAnimationFrame(step); else { acc.sort((x, y) => x - y); resolve({ snapsPerFrame: +(snaps / Math.max(1, frames - 2)).toFixed(1), p99mm: +(acc[Math.floor(acc.length * 0.99)] * 1000).toFixed(2), maxmm: +(acc[acc.length - 1] * 1000).toFixed(1) }); }
      };
      requestAnimationFrame(step);
    }),
    hairAudit: () => { const r = hairAudit(ch.object3d, (ch as unknown as { hairCol?: unknown }).hairCol ?? null); const f = (ch as unknown as { hairFix?: { stats: unknown } | null }).hairFix; return r ? { ...r, fix: f ? f.stats : null } : null; },
    hairCollide: (on: boolean) => { const hc = (ch as unknown as { hairCol?: { enabled: boolean; stats: unknown } | null }).hairCol; if (hc) { hc.enabled = on; ch.update(0); render(); } return hc ? hc.stats : null; },
    info: () => ({ sha256: glbAny.loadedSha256 ?? '', url: cfg.characterUrl, look: stage.look, materials: glbAny.materialReport?.() ?? [] }) };
  hud.hidden = false; hud.style.width = '330px';
  render(); view('body');
  stage.start((dt) => {
    ch.object3d.position.set(0, 0, 0);
    if (!S.paused && !frozen) ch.update(dt * S.speed);
    controls.update();
  });
}
