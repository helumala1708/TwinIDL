import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AvatarModel, type ApplyStats } from './avatarModel';
import type { FieldData, Weights } from './identityField';

export const VIEWS = { front: 0, threeQuarter: 40, side: 88 } as const;
export type View = keyof typeof VIEWS;

/** Renders only when something changed: an idle studio costs no GPU time. Light rig: the approved 'pbr' look. */
export class AvatarStage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(18, 1, 0.05, 20);
  private env: THREE.WebGLRenderTarget;
  private target = new THREE.Vector3(0, 1.2, 0);
  private distance = 1.25;
  yaw = 0;
  private pitch = 0;
  private roll = 0;
  private lights: THREE.DirectionalLight[] = [];
  private queued = 0;
  lift = 0;

  constructor(readonly canvas: HTMLCanvasElement, readonly model: AvatarModel, rig: 'approved' | 'platform' = 'approved') {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    const pm = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.env = pm.fromScene(room, 0.04);
    room.dispose();
    pm.dispose();
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = 0.5;
    this.scene.background = new THREE.Color(0x8d8a90);
    this.scene.add(new THREE.HemisphereLight(0xfff6ef, 0xa0958e, 0.3 * Math.PI));
    const light = (c: number, i: number, p: [number, number, number]) => { const l = new THREE.DirectionalLight(c, i * Math.PI); l.position.set(...p); this.scene.add(l); this.lights.push(l); };
    if (rig === 'approved') { light(0xfff1e8, 0.95, [-1, 0.8, 1.25]); light(0xf4f5ff, 0.45, [0.9, -0.15, 1.5]); light(0xffeadf, 0.2, [0.45, 0.35, -0.95]); }
    else {   // platform rig: neutral white, so skin is not pushed towards yellow
      (this.scene.children[0] as THREE.HemisphereLight).color.set(0xffffff); (this.scene.children[0] as THREE.HemisphereLight).groundColor.set(0xb3aeb0);
      light(0xfffdfb, 0.85, [-0.8, 0.9, 1.3]); light(0xf6f7ff, 0.42, [1.0, 0.05, 1.4]); light(0xffffff, 0.45, [0.6, 0.7, -1.1]);
      this.renderer.toneMappingExposure = 1.0;
    }
    this.scene.add(model.object3d);
  }
  static async create(canvas: HTMLCanvasElement) {
    const get = async (u: string) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r; };
    const field = await (await get('avatar/identity-field.json')).json() as FieldData;
    const model = new AvatarModel(field);
    await model.load(await (await get('avatar/master.glb')).arrayBuffer());
    const s = new AvatarStage(canvas, model);
    s.frame();
    return s;
  }
  static async createPerson(canvas: HTMLCanvasElement, base: import('../../shared/avatarRecord').Base = 'feminine') {
    const { Person } = await import('./person');
    const s = new AvatarStage(canvas, await Person.create(base), 'platform');
    s.frame();
    return s;
  }
  get person() { return this.model as import('./person').Person; }
  /** Frames the face using the eyes mesh, so it works for any identity. */
  frame() {
    const box = new THREE.Box3();
    this.model.object3d.traverse((o) => { if (/K_Eyes/.test(o.name) && (o as THREE.Mesh).geometry) box.expandByObject(o); });
    if (!box.isEmpty()) { box.getCenter(this.target); this.target.y -= 0.02; this.target.z -= 0.05; }
  }
  setSize(w: number, h: number) { this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.request(); }
  setYaw(deg: number) { this.yaw = deg; this.request(); }
  setDistance(d: number) { this.distance = d; this.request(); }
  setIdentity(w: Weights): ApplyStats { const s = this.model.setIdentity(w); this.request(); return s; }
  request() { if (!this.queued) this.queued = requestAnimationFrame(() => { this.queued = 0; this.render(); }); }
  render() {
    const a = THREE.MathUtils.degToRad(this.yaw), c = this.camera;
    const p = THREE.MathUtils.degToRad(this.pitch), d = this.distance / Math.min(1, c.aspect);   // keep the whole head in view when the canvas is narrow
    c.position.set(this.target.x + Math.sin(a) * Math.cos(p) * d, this.target.y + Math.sin(p) * d, this.target.z + Math.cos(a) * Math.cos(p) * d);
    c.position.y += this.lift;
    c.up.set(0, 1, 0);
    c.lookAt(this.target.x, this.target.y + this.lift, this.target.z);
    if (this.roll) c.rotateZ(THREE.MathUtils.degToRad(this.roll));
    c.updateMatrixWorld();
    this.renderer.render(this.scene, c);
  }
  /** QA only */
  aimX(x: number) { this.target.x = x; }
  setBackground(c: [number, number, number] | null) { (this.scene.background as THREE.Color).setHex(0x8d8a90); if (c) (this.scene.background as THREE.Color).setRGB(...c); }
  /** QA only: photograph-like lighting for synthetic test images; null restores the studio rig. */
  setLight(l: { az: number; el: number; key: number; fill: number; warm: number } | null) {
    const [k, f] = this.lights as [THREE.DirectionalLight, THREE.DirectionalLight];
    k.userData.d ??= { p: k.position.clone(), i: k.intensity, c: k.color.clone(), f: f.intensity };
    const d = k.userData.d;
    if (!l) { k.position.copy(d.p); k.intensity = d.i; k.color.copy(d.c); f.intensity = d.f; return; }
    const a = THREE.MathUtils.degToRad(l.az), e = THREE.MathUtils.degToRad(l.el);
    k.position.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(2);
    k.intensity = l.key * Math.PI; f.intensity = l.fill * Math.PI;
    k.color.setRGB(1 + l.warm * 0.5, 1, 1 - l.warm * 0.7);
  }
  /** Fixed-size PNG plus the matrix that produced it, for calibration and tests. */
  shot(px: number, yaw: number, o: { pitch?: number; roll?: number; fov?: number; distance?: number } = {}) {
    const old = this.renderer.getSize(new THREE.Vector2()), r = this.renderer.getPixelRatio(), y0 = this.yaw;
    this.renderer.setPixelRatio(1); this.renderer.setSize(px, px, false); this.camera.aspect = 1; this.camera.updateProjectionMatrix();
    this.yaw = yaw;
    const fov0 = this.camera.fov, d0 = this.distance;
    this.camera.fov = o.fov ?? fov0; this.distance = o.distance ?? d0; this.camera.updateProjectionMatrix();
    this.pitch = o.pitch ?? 0; this.roll = o.roll ?? 0;
    this.render();
    const png = this.canvas.toDataURL('image/png');
    const viewProj = new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).toArray();
    this.camera.fov = fov0; this.distance = d0; this.pitch = this.roll = 0;
    this.renderer.setPixelRatio(r); this.yaw = y0; this.setSize(old.x, old.y);
    return { png, viewProj };
  }
  /** QA only: number of magenta pixels from one view (see AvatarModel.setMarker). */
  countMarker(px: number, yaw: number) {
    const rt = new THREE.WebGLRenderTarget(px, px), bg = this.scene.background, buf = new Uint8Array(px * px * 4), y0 = this.yaw, d0 = this.distance;
    this.scene.background = new THREE.Color(0);
    this.yaw = yaw; this.distance = 0.7; this.camera.aspect = 1; this.camera.updateProjectionMatrix();
    this.renderer.setRenderTarget(rt); this.render();
    this.renderer.readRenderTargetPixels(rt, 0, 0, px, px, buf);
    this.renderer.setRenderTarget(null); rt.dispose();
    this.scene.background = bg; this.yaw = y0; this.distance = d0;
    let n = 0;
    for (let i = 0; i < buf.length; i += 4) if (buf[i]! > 120 && buf[i + 1]! < 100 && buf[i + 2]! > 120) n++;
    return n;
  }
  dispose() {
    cancelAnimationFrame(this.queued);
    this.model.dispose();
    this.env.dispose();
    this.scene.environment = null;
    for (const l of this.lights) l.dispose();
    this.scene.clear();
    this.renderer.renderLists.dispose();
    const m = this.renderer.info.memory;
    document.documentElement.dataset.gpuLeft = `${m.geometries},${m.textures}`;   // read by the tests: what three.js still counts as allocated
    this.renderer.setPixelRatio(1); this.renderer.setSize(1, 1, false);      // gives the drawing buffer back at once
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
