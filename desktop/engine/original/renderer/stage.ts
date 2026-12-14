import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * The transparent 3D stage. Ground (y = 0, z = 0) sits exactly on the bottom edge of the window,
 * which is the top of the taskbar. The camera is framed so a character `height` metres tall
 * fills `sizeFraction` of the window height; a small FOV keeps her size steady as she walks.
 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(20, 1, 0.1, 100);
  readonly shadow: THREE.Mesh;
  worldW = 6;
  worldH = 3.6;
  private running = false;
  private clock = new THREE.Clock();
  private onFrame: (dt: number) => void = () => {};

  constructor(private canvas: HTMLCanvasElement, private height: number, private sizeFraction: number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Lights: hemisphere fill, soft warm key, lilac rim. Intensities are ×π for physical light units.
    this.scene.add(new THREE.HemisphereLight(0xfff4ea, 0x4a4458, 0.95 * Math.PI));
    const key = new THREE.DirectionalLight(0xfff1e2, 0.75 * Math.PI);
    key.position.set(-2, 3.5, 5);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xc7a6ff, 0.55 * Math.PI);
    rim.position.set(3, 2.5, -3);
    this.scene.add(rim);

    this.lights = { hemi: this.scene.children[0] as THREE.HemisphereLight, key, rim };
    this.shadow = makeContactShadow();
    this.scene.add(this.shadow);

    addEventListener('resize', () => this.layout());
    this.layout();
  }

  private lights!: { hemi: THREE.HemisphereLight; key: THREE.DirectionalLight; rim: THREE.DirectionalLight };

  /**
   * EXPERIMENTAL (Phase 8 model only): physically based "studio" look. The default stage has no tone mapping and no
   * environment, so PBR materials clip harshly and look flat/plastic, and the strong lilac rim tints skin pink.
   * Here: neutral tone mapping, a soft procedural room environment for natural reflections, a warm key, a gentle
   * fill, a neutral warm rim and a weaker flat hemisphere.
   */
  useStudioLook() { this.setLook('studio'); }

  private fill: THREE.DirectionalLight | null = null;
  private envTex: THREE.Texture | null = null;
  look: 'app' | 'studio' | 'neutral' | 'pbr' = 'app';
  /**
   * Lighting modes (diagnostics + Phase 8): 'app' = the original stage lights, no tone mapping, no environment;
   * 'studio' = Phase 8 look; 'neutral' = flat white light only, no tone mapping (shows raw material colours).
   */
  setLook(mode: 'app' | 'studio' | 'neutral' | 'pbr') {
    this.look = mode;
    const { hemi, key, rim } = this.lights;
    if (!this.fill) { this.fill = new THREE.DirectionalLight(0xfff4ec, 0); this.fill.position.set(3, 1.5, 4); this.scene.add(this.fill); }
    if ((mode === 'studio' || mode === 'pbr') && !this.envTex) {
      const pm = new THREE.PMREMGenerator(this.renderer); this.envTex = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    }
    if (mode === 'app') {
      this.renderer.toneMapping = THREE.NoToneMapping; this.scene.environment = null;
      hemi.intensity = 0.95 * Math.PI; hemi.color.set(0xfff4ea); hemi.groundColor.set(0x4a4458);
      key.intensity = 0.75 * Math.PI; key.color.set(0xfff1e2); key.position.set(-2, 3.5, 5);
      rim.intensity = 0.55 * Math.PI; rim.color.set(0xc7a6ff); rim.position.set(3, 2.5, -3); this.fill.intensity = 0;
    } else if (mode === 'studio') {
      this.renderer.toneMapping = THREE.NeutralToneMapping; this.renderer.toneMappingExposure = 1.05;
      this.scene.environment = this.envTex; this.scene.environmentIntensity = 0.45;
      hemi.intensity = 0.45 * Math.PI; hemi.color.set(0xfff1e6); hemi.groundColor.set(0x5a4a44);
      key.intensity = 1.25 * Math.PI; key.color.set(0xffe9d6); key.position.set(-2.2, 3.2, 4.5);
      rim.intensity = 0.35 * Math.PI; rim.color.set(0xffe2cc); rim.position.set(2.5, 2.8, -3); this.fill.intensity = 0.35 * Math.PI;
    } else if (mode === 'pbr') {
      // Final v2 candidate (real PBR materials, matched to the Blender preview): PBR Neutral tone mapping at the preview's
      // exposure, the shared soft room environment for reflections, a neutral sky/ground fill (no purple ground light
      // darkening the underside of the nose and chin), and the Blender reference rig's directions measured from her face:
      // warm soft key front-left above, neutral frontal fill from just below face height, restrained warm rim.
      this.renderer.toneMapping = THREE.NeutralToneMapping; this.renderer.toneMappingExposure = 1.05;
      this.scene.environment = this.envTex; this.scene.environmentIntensity = 0.5;
      hemi.intensity = 0.3 * Math.PI; hemi.color.set(0xfff6ef); hemi.groundColor.set(0xa0958e);
      key.intensity = 0.95 * Math.PI; key.color.set(0xfff1e8); key.position.set(-1.0, 0.8, 1.25);
      this.fill.intensity = 0.45 * Math.PI; this.fill.color.set(0xf4f5ff); this.fill.position.set(0.9, -0.15, 1.5);
      rim.intensity = 0.2 * Math.PI; rim.color.set(0xffeadf); rim.position.set(0.45, 0.35, -0.95);
    } else {
      this.renderer.toneMapping = THREE.NoToneMapping; this.scene.environment = null;
      hemi.intensity = 1.0 * Math.PI; hemi.color.set(0xffffff); hemi.groundColor.set(0xffffff);
      key.intensity = 0; rim.intensity = 0; this.fill.intensity = 0;
    }
  }

  /** Re-frame for the loaded model's real height (metres). */
  setCharacterHeight(h: number) { this.height = h; this.layout(); }

  setSize(sizeFraction: number) { this.sizeFraction = clamp(sizeFraction, 0.3, 0.6); this.layout(); }

  layout() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const charPx = h * this.sizeFraction;
    this.worldH = h * (this.height / charPx);
    this.worldW = this.worldH * this.camera.aspect;
    const d = this.worldH / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.camera.position.set(0, this.worldH / 2, d);
    this.camera.lookAt(0, this.worldH / 2, 0);
    this.camera.updateProjectionMatrix();
  }

  /** Screen x fraction (0 = left edge, 1 = right) → world x on the ground. */
  worldX(fraction: number) { return (fraction - 0.5) * this.worldW; }

  /** World point → window CSS px. */
  toScreen(v: THREE.Vector3) {
    const p = v.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * innerWidth, y: (-p.y * 0.5 + 0.5) * innerHeight };
  }

  start(onFrame: (dt: number) => void) {
    this.onFrame = onFrame;
    if (this.running) return;
    this.running = true;
    this.clock.getDelta();
    const loop = () => {
      if (!this.running) return;
      const dt = Math.min(this.clock.getDelta(), 1 / 20);
      this.onFrame(dt);
      this.renderer.render(this.scene, this.camera);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /** Stop rendering entirely (she's hidden): no GPU work until start() again. */
  stop() {
    this.running = false;
    this.renderer.clear();
  }
}

function makeContactShadow() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  r.addColorStop(0, 'rgba(0,0,0,0.55)');
  r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.9),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
  );
  // Tilted toward the camera so the shadow reads on a ground line seen almost edge-on.
  mesh.rotation.x = -Math.PI / 2 + 0.5;
  mesh.position.y = 0.01;
  mesh.scale.set(1, 0.55, 1);
  mesh.renderOrder = -1;
  return mesh;
}
