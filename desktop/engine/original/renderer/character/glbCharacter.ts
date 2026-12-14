import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { makeFaceMaterial, makeFaceUniforms } from './faceShader';
import { HairSpring } from './hairSpring';
import { HairCollider } from './hairCollide';
import { HairGarmentFix } from './hairGarmentFix';
import { HandSkirtGuard } from './handSkirtGuard';
import { relaxClothWeights } from './clothWeightFix';
import { HairSideGuard } from './hairSideGuard';
import { EyeLife } from './eyeLife';
import { faceTargets, MoodFace } from './moodFace';
import type { AnimName, CompanionCharacter, Mood, PlayOptions } from './types';
import { ANIM_NAMES } from './types';

/** Clip names inside the prototype GLB; the built GLB (asset tool) uses AnimName directly. */
const PROTOTYPE_CLIPS: Partial<Record<AnimName, string>> = {
  sadWalk: 'sadwalk', sadIdle: 'sadidle', lookAround: 'look', talk1: 'talk2',
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const MAX_YAW = THREE.MathUtils.degToRad(25);
const MAX_PITCH = THREE.MathUtils.degToRad(12);

/** Path B: the prototype-style GLB with a shader-painted face and a two-bone hair spring. */
export class GlbCharacter implements CompanionCharacter {
  readonly object3d = new THREE.Group();
  available: AnimName[] = [];
  height = 1.72;

  private mixer!: THREE.AnimationMixer;
  private actions = new Map<AnimName, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  private pendingOnce: (() => void) | null = null;
  private uniforms = makeFaceUniforms();
  private face = new MoodFace();
  private hair: HairSpring | null = null;
  hairCol: HairCollider | null = null;
  hairFix: HairGarmentFix | null = null;
  handGuard: HandSkirtGuard | null = null;
  clothRelax: unknown = null;
  sideGuard: HairSideGuard | null = null;
  /** QA only (inspector): extra forward / side bend of the spine in radians, added after the animation. */
  qaBend = { fwd: 0, side: 0 };
  private spineChain: THREE.Object3D[] = [];
  /** Morph-target eye life (blinks, gaze, attentive lid lift) - only for faces that carry X_Blink* targets. */
  eyeLife: EyeLife | null = null;
  private head: THREE.Bone | null = null;
  private neck: THREE.Bone | null = null;
  private spine: THREE.Bone | null = null;
  private mood: Mood = 'neutral';
  private talking = false;
  private talkLevel = 1;
  private lookPoint: { x: number; y: number } | null = null;
  // Head/neck rotation as the animation left it, before the look offset. three's mixer only writes
  // a bone when its animated value changes, so without restoring these the offset would stack up.
  private headBase = new THREE.Quaternion();
  private neckBase = new THREE.Quaternion();
  private look = new THREE.Vector2(); // smoothed, -1..1
  private time = 0;
  /** EXPERIMENTAL (--character=v10 / --inspect): hair spring switch and model flag. */
  hairPhysics = true;
  isV10 = false;
  /** SHA-256 of the GLB bytes actually parsed (diagnostics). */
  loadedSha256 = '';
  private nativeMats = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private appMats = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  /** Diagnostics: 'native' = materials exactly as exported in the GLB; 'app' = with this app's overrides. */
  setMaterialMode(mode: 'native' | 'app') {
    for (const [mesh, mat] of (mode === 'native' ? this.nativeMats : this.appMats)) mesh.material = mat;
  }
  /** Diagnostics: per-mesh material summary (type, roughness, metalness, maps, alpha handling). */
  materialReport() {
    const rows: Record<string, unknown>[] = [];
    for (const [mesh] of this.appMats) {
      const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[];
      for (const m of mats) rows.push({ mesh: mesh.name || mesh.parent?.name, type: m.type, name: m.name, rough: m.roughness, metal: m.metalness,
        map: !!m.map, mapColorSpace: m.map?.colorSpace, vertexColors: m.vertexColors, transparent: m.transparent, alphaTest: m.alphaTest,
        keep: !!(mesh.userData.keepMaterial || mesh.parent?.userData.keepMaterial) });
    }
    return rows;
  }

  constructor(private url: string, private camera: THREE.Camera) {}

  async load() {
    // Fetch the bytes ourselves (no cache) and hash exactly what gets parsed, so we can prove which model is rendered.
    const buf = await (await fetch(this.url, { cache: 'no-store' })).arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    this.loadedSha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    console.info(`[glb] ${this.url} ${buf.byteLength} bytes sha256=${this.loadedSha256}`);
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    const model = gltf.scene;
    this.object3d.add(model);
    let hairA: THREE.Object3D | null = null, hairB: THREE.Object3D | null = null;
    let keptTop = 0; // EXPERIMENTAL (--character=v10): top of the kept-material head/hair, for her height
    // Diagnostics: keep an untouched clone of every mesh's exported material ("native GLB" mode in the inspector).
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) this.nativeMats.set(m, Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone());
    });
    // Final v2 candidate = its materials carry runtime extras (kA2C / kDenier). It gets per-component handling below;
    // older kept-material experiments keep the original blanket cut-out rule.
    let fv2 = false;
    model.traverse((o) => { const ms = (o as THREE.Mesh).material; if (ms) for (const m of (Array.isArray(ms) ? ms : [ms])) if (m.userData.kA2C || m.userData.kDenier) fv2 = true; });
    const corneaLayers: [THREE.SkinnedMesh, THREE.Material][] = [];
    model.traverse((o) => {
      // EXPERIMENTAL (--character=v10): meshes flagged keepMaterial (glTF extras) keep their own materials instead
      // of the painted face shader. Alpha (hair cards, brows) renders as cut-out to avoid sorting artefacts.
      // (a multi-material mesh becomes a Group of meshes; the flag then sits on the parent)
      if ((o as THREE.SkinnedMesh).isSkinnedMesh && (o.userData.keepMaterial || o.parent?.userData.keepMaterial)) {
        const mesh = o as THREE.SkinnedMesh;
        for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[]) {
          if (fv2) {
            // Per component, from the GLB's own alpha mode (GLTFLoader: BLEND -> transparent, MASK -> alphaTest = cutoff):
            //  opaque (skin, lips, tights, skirt, shoes, jewelry): untouched GLB material.
            //  BLEND (eyes): opaque pass for iris/sclera (cut at 0.5, writes depth) + a second, transparent pass of the same
            //    eye mesh drawn afterwards without depth writes -> soft cornea/eye-wet layer and reflections, no sorting errors.
            //  MASK (hair, crochet): the GLB cutoff + alpha-to-coverage (kA2C); hair gets a soft coverage ramp, see below.
            if (m.transparent) {
              const layer = m.clone(); layer.transparent = true; layer.depthWrite = false; layer.alphaTest = 0;
              m.transparent = false; m.alphaTest = 0.5; m.depthWrite = true;
              corneaLayers.push([mesh, layer]);
            }
            applyRuntimeExtras(m);
            if (m.name === 'R_HairRigidMat') softHairEdges(m);
            continue;
          }
          if (m.transparent || m.alphaMap || m.map?.format === THREE.RGBAFormat) {
            m.transparent = false; m.alphaTest = 0.4; m.depthWrite = true; m.side = THREE.DoubleSide;
          }
          applyRuntimeExtras(m);
        }
        mesh.frustumCulled = false;
        mesh.geometry.computeBoundingBox(); keptTop = Math.max(keptTop, mesh.geometry.boundingBox!.max.y);
      } else if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
        const mesh = o as THREE.SkinnedMesh;
        // COLOR_0 is RGBA: rgb is the paint colour, alpha × 10 is the region id.
        const ca = mesh.geometry.getAttribute('color');
        const n = ca.count, rgb = new Float32Array(n * 3), region = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          rgb[i * 3] = ca.getX(i); rgb[i * 3 + 1] = ca.getY(i); rgb[i * 3 + 2] = ca.getZ(i); region[i] = ca.getW(i);
        }
        mesh.geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
        mesh.geometry.setAttribute('aRegion', new THREE.BufferAttribute(region, 1));
        mesh.material = makeFaceMaterial(this.uniforms);
        mesh.frustumCulled = false;
        mesh.geometry.computeBoundingBox();
        this.height = mesh.geometry.boundingBox!.max.y;
      }
      if (o.name === 'HairA') hairA = o;
      if (o.name === 'HairB') hairB = o;
      if (o.name === 'mixamorigHead') this.head = o as THREE.Bone;
      if (o.name === 'mixamorigNeck') this.neck = o as THREE.Bone;
      if (o.name === 'mixamorigSpine2') this.spine = o as THREE.Bone;
    });
    // final v2: the eyes' transparent layer, drawn after everything opaque (same geometry, same skeleton, renderOrder 1)
    for (const [mesh, mat] of corneaLayers) {
      const layer = new THREE.SkinnedMesh(mesh.geometry, mat);
      layer.name = mesh.name + '_layer'; layer.userData.keepMaterial = 1; layer.renderOrder = 1; layer.frustumCulled = false;
      layer.position.copy(mesh.position); layer.quaternion.copy(mesh.quaternion); layer.scale.copy(mesh.scale);
      layer.bindMode = mesh.bindMode; layer.bind(mesh.skeleton, mesh.bindMatrix);
      mesh.parent!.add(layer);
    }
    // all meshes kept-material (--character=p6): her height IS the kept top; mixed (v10): never lower than the body
    let anyPainted = false; model.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh && !(o.userData.keepMaterial || o.parent?.userData.keepMaterial)) anyPainted = true; });
    this.height = anyPainted ? Math.max(this.height, keptTop) : (keptTop > 0 ? keptTop : this.height);
    if (this.head) this.headBase.copy(this.head.quaternion);
    if (this.neck) this.neckBase.copy(this.neck.quaternion);
    // kept-material models (final v2 candidate): the shoulder-level lengths ride mostly on the chest (bodyFollow 0.85)
    // Hair tuning + collision: validated on the V73 clothing/hair candidates only (head21 and older keep the original behaviour).
    const collideOk = /kannamma_head_v73_(cloth|hair\d?c?)_candidate\.glb$|kannamma_head_v(7[4-9]|[89]\d)[a-z_]*_candidate\.glb$/.test(this.url);
    const hair5 = /kannamma_head_v73_hair([5-9])c?_candidate\.glb$/.test(this.url);   // hair5+: forward limits, region limit, hand/skirt guard
    // hair6c (parked, not approved): cloth weight relax, long-hair curl sway, finer hand probes.
    const hair6c = /kannamma_head_v73_hair6c_candidate\.glb$/.test(this.url);
    // hair6 (= approved H5 + ear-to-shoulder hair fix only): side-hair arm guard + under-layer depth offset.
    const hair6 = /kannamma_head_v73_hair6_candidate\.glb$/.test(this.url);
    if (hair6c) this.clothRelax = relaxClothWeights(model);
    const tuning = collideOk ? { aK: 62, aD: 13, bK: 30, bD: 7.5, bGain: 0.55, txMin: -0.12, txMax: 0.16, tzMax: 0.10, fwdLimit: hair5 ? 0.17 : 0 } : undefined;
    this.spineChain = ['mixamorigSpine', 'mixamorigSpine1', 'mixamorigSpine2'].map((n) => model.getObjectByName(n)).filter((o): o is THREE.Object3D => !!o);
    if (hairA && hairB && this.head) this.hair = new HairSpring(hairA, hairB, this.head, this.object3d, this.spine, keptTop > 0 ? 0.85 : 0, tuning);
    // EXPERIMENTAL (--character=v10): the new curl hair is skinned to Head/Neck/Spine/Shoulders, not to the HairA/HairB
    // spring bones, so the spring has nothing to move. Off by default; the inspector can switch it on for comparison.
    // Kept-material models: spring only when the model has its own HairA/HairB bones (final v2 candidate); else off as before.
    if (keptTop > 0) { this.hairPhysics = !!(hairA && hairB && this.hair); this.isV10 = true; }
    // Hair vs body/clothing collision (runtime, Three.js): the long hair mesh is skinned on the CPU, pushed out of capsules
    // fitted to the cardigan / top / body in this rest pose, and drawn as a plain mesh. Only for models with HairA/HairB.
    if (hairA && hairB && keptTop > 0 && collideOk) {
      const hairMs: THREE.SkinnedMesh[] = [], garm: THREE.SkinnedMesh[] = [];
      model.traverse((o) => {
        const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return;
        const nm = `${m.name} ${m.parent?.name ?? ''}`; const mats = (Array.isArray(m.material) ? m.material : [m.material]).map((x) => x.name);
        if ((mats.includes('R_HairRigidMat') || mats.includes('R_HairUnderMat')) && m.geometry.getAttribute('position').count > 1000) hairMs.push(m);   // R_HairUnderMat: hair4 under-layer
        else if (/Cardigan|K_Top|TopLining|K_Body/.test(nm)) garm.push(m);
      });
      if (hairMs.length && garm.length) this.hairCol = new HairCollider(this.object3d, hairMs, garm);
      // hair4 candidate on: refine against the real deformed cloth surface after the capsule push (local fix, see hairGarmentFix.ts)
      if (this.hairCol && /kannamma_head_v73_hair([4-9])c?_candidate\.glb$/.test(this.url)) this.hairFix = new HairGarmentFix(this.object3d, garm, this.hairCol, hair5 ? 0.02 : 0, /Curls/, hair6c ? { sway: 0.009, extraPass: false } : hair6 ? { lite: true } : undefined);
      if (hair6 && this.hairCol) {
        this.sideGuard = new HairSideGuard(this.object3d, this.hairCol, garm.filter((m) => /Cardigan|K_Body/.test(`${m.name} ${m.parent?.name ?? ''}`)));
        // flicker: the under-layer can end up coplanar with the cards (both pushed to the same cloth margin) -> keep it behind in depth
        for (const p of ((this.hairCol as unknown as { parts?: { proxy: THREE.Mesh }[] }).parts ?? [])) if (/Under/.test(p.proxy.name)) {
          const src = p.proxy.material as THREE.Material; const mat = src.clone();                   // clone() drops the shader patch: carry it over
          mat.onBeforeCompile = src.onBeforeCompile; mat.customProgramCacheKey = () => src.customProgramCacheKey() + '|under';
          mat.polygonOffset = true; mat.polygonOffsetFactor = 2; mat.polygonOffsetUnits = 4; p.proxy.material = mat;
        }
      }
      if (hair5) {
        const skirts: THREE.SkinnedMesh[] = [];
        model.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh && /Skirt/.test(`${m.name} ${m.parent?.name ?? ''}`)) skirts.push(m); });
        if (skirts.length) this.handGuard = hair6c ? new HandSkirtGuard(this.object3d, skirts, 0.016, true) : new HandSkirtGuard(this.object3d, skirts);
      }
    }
    { const el = new EyeLife(this.object3d); if (el.active) this.eyeLife = el; }
    model.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) this.appMats.set(m, m.material); });

    this.mixer = new THREE.AnimationMixer(model);
    const byName = new Map(gltf.animations.map((c) => [c.name, c]));
    for (const name of ANIM_NAMES) {
      const clip = byName.get(name) ?? byName.get(PROTOTYPE_CLIPS[name] ?? name);
      if (clip) this.actions.set(name, this.mixer.clipAction(clip));
    }
    this.available = ANIM_NAMES.filter((n) => this.actions.has(n));
    this.mixer.addEventListener('finished', (e) => {
      if (e.action === this.current && this.pendingOnce) { const r = this.pendingOnce; this.pendingOnce = null; r(); }
    });
    this.play('idle', { fade: 0 });
  }

  play(anim: AnimName, opts: PlayOptions = {}): Promise<void> {
    const fade = opts.fade ?? 0.3;
    const a = this.actions.get(anim);
    if (!a) { console.warn(`no clip for ${anim}`); return Promise.resolve(); }
    // A new play ends any once-animation someone is waiting on, so awaiting scripts never hang.
    if (this.pendingOnce) { const r = this.pendingOnce; this.pendingOnce = null; r(); }
    if (this.current === a && !opts.once && !opts.restart) return Promise.resolve();
    a.reset();
    a.setLoop(opts.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = !!opts.once;
    a.setEffectiveWeight(1);
    a.fadeIn(fade).play();
    if (this.current && this.current !== a) this.current.fadeOut(fade);
    this.current = a;
    if (!opts.once) return Promise.resolve();
    return new Promise((res) => { this.pendingOnce = res; });
  }

  duration(anim: AnimName) { return this.actions.get(anim)?.getClip().duration ?? 0; }

  /** Name of the animation playing now (for the viewer HUD). */
  get playing(): AnimName | null {
    for (const [n, a] of this.actions) if (a === this.current) return n;
    return null;
  }

  /** Debug/QA: world position and facing (degrees, 0 = toward camera) of a bone. */
  debugBone(name: string) {
    const b = this.object3d.getObjectByName(name);
    if (!b) return null;
    const p = b.getWorldPosition(new THREE.Vector3());
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(b.getWorldQuaternion(new THREE.Quaternion()));
    return { x: +p.x.toFixed(3), y: +p.y.toFixed(3), z: +p.z.toFixed(3), yaw: Math.round(THREE.MathUtils.radToDeg(Math.atan2(fwd.x, fwd.z))) };
  }

  resetPhysics() { this.hair?.reset(); }

  setMood(mood: Mood) { this.mood = mood; }
  setTalking(on: boolean, level = 1) { this.talking = on; this.talkLevel = clamp(level, 0, 1); }
  lookAt(p: { x: number; y: number } | null) { this.lookPoint = p; }
  setFacing(yaw: number) { this.object3d.rotation.y = yaw; }

  headTop(target: THREE.Vector3) {
    if (this.head) { this.head.getWorldPosition(target); target.y += 0.2; }
    else target.set(this.object3d.position.x, this.height, 0);
    return target;
  }

  update(dt: number) {
    this.time += dt;
    if (this.head) this.head.quaternion.copy(this.headBase);
    if (this.neck) this.neck.quaternion.copy(this.neckBase);
    this.mixer.update(dt);
    if (this.head) this.headBase.copy(this.head.quaternion);
    if (this.neck) this.neckBase.copy(this.neck.quaternion);
    // order: animation -> (QA bend) -> skeleton -> hand/skirt guard (changes the arms, so before the hair) -> look ->
    //        hair spring -> hair vs body/garment collision -> cloth refinement (smoothing + recheck inside)
    if ((this.qaBend.fwd || this.qaBend.side) && this.spineChain.length) {
      const k = 1 / this.spineChain.length; const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.qaBend.fwd * k, 0, this.qaBend.side * k));
      for (const b of this.spineChain) b.quaternion.multiply(q);
    }
    this.object3d.updateMatrixWorld(true);
    this.handGuard?.update(dt);
    this.applyLook(dt);
    if (this.hairPhysics) this.hair?.step(dt, this.time);
    this.hairCol?.update();
    this.hairFix?.update();
    this.sideGuard?.update();

    this.eyeLife?.step(dt, this.look, faceTargets(this.mood));
    const f = this.face.step(dt, this.time, faceTargets(this.mood), this.talking, this.talkLevel);
    const u = this.uniforms;
    u.uEye.value = f.eye; u.uHappy.value = f.happy; u.uSmile.value = f.smile; u.uBrowIn.value = f.browIn;
    u.uBrowUp.value = f.browUp; u.uMouth.value = f.mouth; u.uTear.value = f.tear; u.uTime.value = this.time;
    u.uGaze.value.set(this.look.x, this.look.y);
  }

  /** Eyes always follow the pointer; the head turns too (≤25°) only while she faces the user. */
  private applyLook(dt: number) {
    const target = new THREE.Vector2();
    if (this.lookPoint && this.head) {
      const hp = this.head.getWorldPosition(new THREE.Vector3()).project(this.camera);
      const hx = (hp.x * 0.5 + 0.5) * innerWidth, hy = (-hp.y * 0.5 + 0.5) * innerHeight;
      const scale = innerHeight * 0.35;
      target.set(clamp((this.lookPoint.x - hx) / scale, -1, 1), clamp(-(this.lookPoint.y - hy) / scale, -1, 1));
    }
    this.look.lerp(target, 1 - Math.exp(-6 * dt));
    const facing = 1 - clamp(Math.abs(this.object3d.rotation.y) / 0.35, 0, 1);
    if (!this.head || facing <= 0) return;
    const yaw = this.look.x * MAX_YAW * facing;
    let pitch = -this.look.y * MAX_PITCH * facing;
    // New models (Phase 6+): the cursor is almost always below her face on a desktop, which kept her head tilted down
    // ("looking at the floor"). Allow only a small downward glance; looking up stays as before.
    if (this.isV10 && pitch > 0) pitch = Math.min(pitch, MAX_PITCH * 0.25);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * 0.6, yaw * 0.6, 0));
    this.head.quaternion.multiply(q);
    if (this.neck) this.neck.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * 0.4, yaw * 0.4, 0)));
    (this.neck ?? this.head).updateMatrixWorld(true);
  }
}

/**
 * Final v2 candidate: per-material runtime settings carried as glTF material extras (Blender custom properties).
 * Models without these extras (production, older experiments) are unaffected.
 *  kAlphaCut  the cut-out threshold to use instead of the generic 0.4 (the hair's own exporter cutoff).
 *  kA2C       anti-aliased cut-out: alpha-to-coverage on the MSAA canvas (three.js smooths the threshold over one pixel),
 *             so hair-card and lace edges are no longer stair-stepped. Order-independent, no sorting.
 *  kDenier    [r, g, b, power] sheer hosiery. Blender darkens the tights toward the nylon colour at grazing angles with a
 *             Layer Weight "Facing" node that glTF cannot carry; without it the app showed only the light skin-through
 *             texture (pale pink legs). Re-created here: colour = mix(texture, nylon, (1 - |N.V|)^power), linear RGB.
 */
/**
 * Final v2 hair cards: instead of a hard threshold, the strand alpha drives MSAA coverage through a soft ramp
 * (alpha 0.12 -> 0, 0.5 -> fully covered): solid strand cores stay solid, fine strand tips and edges render as partial
 * coverage instead of stair-steps, faint card margins stay invisible. Order-independent (no blending, no sorting).
 */
function softHairEdges(m: THREE.MeshStandardMaterial) {
  m.alphaTest = 0; m.alphaToCoverage = true; m.transparent = false; m.depthWrite = true;
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>',
      'diffuseColor.a = smoothstep(0.12, 0.5, diffuseColor.a);\nif (diffuseColor.a < 0.004) discard;\n#include <alphatest_fragment>');
  };
  m.customProgramCacheKey = () => 'kSoftHair';
  m.needsUpdate = true;
}

function applyRuntimeExtras(m: THREE.MeshStandardMaterial) {
  // Memory (final v2 QA): GLTFLoader decodes every texture to an ImageBitmap that three.js keeps after the GPU upload;
  // for the candidate's 13 textures that is ~160 MB in the renderer process. The GPU copy is all that is drawn, so the
  // decoded copy is released right after upload (size kept in userData.kSize for the QA estimate). Caveat: a texture can
  // not be re-uploaded afterwards (only needed after a WebGL context loss).
  for (const v of Object.values(m)) {
    const t = v as THREE.Texture;
    if (!t || !t.isTexture || t.userData.kFree) continue;
    t.userData.kFree = true;
    const prev = t.onUpdate;
    t.onUpdate = () => {
      prev?.call(t);
      const img = t.image as ImageBitmap | undefined;
      if (img && typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) { t.userData.kSize = [img.width, img.height]; img.close(); }
    };
  }
  const x = (m.userData ?? {}) as { kAlphaCut?: number; kA2C?: number; kDenier?: number[] };
  if (typeof x.kAlphaCut === 'number' && m.alphaTest > 0) m.alphaTest = x.kAlphaCut;
  if (x.kA2C) m.alphaToCoverage = true;
  const d = x.kDenier;
  if (Array.isArray(d) && d.length >= 4) {
    const col = new THREE.Vector3(d[0], d[1], d[2]), pow = d[3];
    m.onBeforeCompile = (sh) => {
      sh.uniforms.kDenierCol = { value: col }; sh.uniforms.kDenierPow = { value: pow };
      sh.fragmentShader = 'uniform vec3 kDenierCol;\nuniform float kDenierPow;\n' + sh.fragmentShader.replace('#include <map_fragment>',
        '#include <map_fragment>\n{ float kF = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));\n' +
        '  diffuseColor.rgb = mix(diffuseColor.rgb, kDenierCol, pow(kF, kDenierPow)); }');
    };
    m.customProgramCacheKey = () => 'kDenier';
  }
  m.needsUpdate = true;
}
