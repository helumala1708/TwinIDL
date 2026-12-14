import * as THREE from 'three';
import { quality } from '../quality';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Room building blocks. Everything is original and made in code: no downloaded models or pictures. Pieces are collected per material and
 * merged, so a whole room is a few dozen draw calls.
 */
export type V3 = [number, number, number];
type Draw = (g: CanvasRenderingContext2D, s: number, r: () => number) => void;
export function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const shade = (hex: string, k: number) => { const c = new THREE.Color(hex); return '#' + c.offsetHSL(0, 0, k).getHexString(); };

export interface MatOptions { rough?: number; metal?: number; emissive?: string; glow?: number; map?: THREE.Texture; opacity?: number; side?: THREE.Side; tile?: number }
export class Kit {
  readonly group = new THREE.Group();
  readonly rand = rng(7);
  private mats = new Map<string, { m: THREE.Material; parts: THREE.BufferGeometry[]; tile: number; cast: boolean }>();
  private owned: { dispose(): void }[] = [];
  readonly animated: ((t: number, dt: number) => void)[] = [];

  texture(size: number, draw: Draw, repeat?: [number, number], colour = true): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    size = Math.max(128, Math.round(size * quality().room));
    c.width = c.height = size;
    draw(c.getContext('2d')!, size, rng(size + this.owned.length * 31));
    const t = new THREE.CanvasTexture(c);
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
    t.onUpdate = () => { c.width = c.height = 1; t.onUpdate = null as never; };     // only the GPU copy is kept
    this.owned.push(t);
    return t;
  }
  /** Registers a material once; pieces refer to it by name. tile: texture repeats per metre, mapped from the sides like wallpaper. */
  mat(name: string, color: string, o: MatOptions = {}) {
    const m = o.glow ? new THREE.MeshBasicMaterial({ color, map: o.map ?? null, toneMapped: false, transparent: o.opacity !== undefined, opacity: o.opacity ?? 1, side: o.side ?? THREE.FrontSide })
      : new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.85, metalness: o.metal ?? 0, map: o.map ?? null, emissive: o.emissive ?? '#000000', transparent: o.opacity !== undefined, opacity: o.opacity ?? 1, side: o.side ?? THREE.FrontSide });
    if (o.glow && o.glow !== 1) (m as THREE.MeshBasicMaterial).color.multiplyScalar(o.glow);
    if (m instanceof THREE.MeshStandardMaterial) m.envMapIntensity = (o.metal ?? 0) > 0.4 ? 0.9 : (o.rough ?? 0.85) < 0.4 ? 0.55 : 0.22;
    if (o.opacity !== undefined) m.depthWrite = false;
    this.mats.set(name, { m, parts: [], tile: o.tile ?? 0, cast: !o.glow && o.opacity === undefined });
    return name;
  }
  get(name: string) { return this.mats.get(name)!.m; }
  add(name: string, g: THREE.BufferGeometry, pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: V3 | number = 1) {
    const e = this.mats.get(name);
    if (!e) throw new Error('no material ' + name);
    let q = g.index ? g.toNonIndexed() : g;
    if (q !== g) g.dispose();
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale));
    q.applyMatrix4(m);
    if (e.tile) {        // world-size texture coordinates, chosen per face direction
      const P = q.getAttribute('position'), N = q.getAttribute('normal'), U = new Float32Array(P.count * 2);
      for (let i = 0; i < P.count; i += 3) {
        const x = Math.abs(N.getX(i)), y = Math.abs(N.getY(i)), z = Math.abs(N.getZ(i));
        for (let k = i; k < i + 3; k++) { const u = x > y && x > z ? P.getZ(k) : P.getX(k), v = y > x && y >= z ? P.getZ(k) : P.getY(k); U[k * 2] = u * e.tile; U[k * 2 + 1] = v * e.tile; }
      }
      q.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    }
    for (const a of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(a)) q.deleteAttribute(a);
    e.parts.push(q);
    return this;
  }
  box(n: string, s: V3, p: V3, r: V3 = [0, 0, 0]) { return this.add(n, new THREE.BoxGeometry(...s), p, r); }
  soft(n: string, s: V3, p: V3, r: V3 = [0, 0, 0], radius = 0.06) { return this.add(n, new RoundedBoxGeometry(s[0], s[1], s[2], 3, Math.min(radius, Math.min(...s) * 0.49)), p, r); }
  cyl(n: string, r0: number, r1: number, h: number, p: V3, r: V3 = [0, 0, 0], seg = 20) { return this.add(n, new THREE.CylinderGeometry(r0, r1, h, seg), p, r); }
  ball(n: string, r: number, p: V3, s: V3 = [1, 1, 1]) { return this.add(n, new THREE.SphereGeometry(r, 20, 14), p, [0, 0, 0], s); }
  plane(n: string, w: number, h: number, p: V3, r: V3 = [0, 0, 0]) { return this.add(n, new THREE.PlaneGeometry(w, h), p, r); }
  torus(n: string, R: number, r: number, p: V3, rot: V3 = [0, 0, 0], arc = Math.PI * 2) { return this.add(n, new THREE.TorusGeometry(R, r, 8, 32, arc), p, rot); }
  lathe(n: string, pts: [number, number][], p: V3, seg = 28) { return this.add(n, new THREE.LatheGeometry(pts.map((q) => new THREE.Vector2(...q)), seg), p); }
  tube(n: string, pts: V3[], r: number, closed = false, seg = 48) { return this.add(n, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed), seg, r, 6, closed)); }

  // ------------------------------------------------------------------ compound pieces
  curtain(n: string, w: number, h: number, p: V3, folds = 7, depth = 0.05, rotY = 0) {
    const g = new THREE.PlaneGeometry(w, h, folds * 8, 10), P = g.getAttribute('position');
    for (let i = 0; i < P.count; i++) { const u = P.getX(i) / w + 0.5, v = 0.5 - P.getY(i) / h; P.setZ(i, Math.sin(u * folds * 6.283) * depth * (0.55 + 0.45 * v) + Math.sin(u * 23) * 0.008); }
    g.computeVertexNormals();
    return this.add(n, g, p, [0, rotY, 0]);
  }
  leaf(len: number, w: number, bend: number) {
    const g = new THREE.PlaneGeometry(w, len, 2, 6), P = g.getAttribute('position');
    for (let i = 0; i < P.count; i++) { const t = Math.min(1, Math.max(0, P.getY(i) / len + 0.5)), x = P.getX(i) / (w / 2); P.setXYZ(i, x * w * 0.5 * Math.sin(Math.PI * Math.min(0.98, Math.max(0.05, t ** 0.8))), t * len * (1 - bend * t * 0.35), bend * len * t * t * 0.7 + Math.abs(x) * w * 0.12); }
    g.computeVertexNormals();
    return g;
  }
  plant(pot: string, leafMat: string, p: V3, o: { h?: number; n?: number; w?: number; len?: number; bend?: number; pot?: number } = {}) {
    const n = o.n ?? 14, R = o.pot ?? 0.13, h = o.h ?? 0.25;
    this.lathe(pot, [[0, 0], [R * 0.72, 0], [R * 0.95, h * 0.95], [R, h], [R * 0.86, h], [R * 0.8, h * 0.85], [0, h * 0.85]], p);
    for (let i = 0; i < n; i++) { const a = i * 2.4, len = (o.len ?? 0.5) * (0.65 + 0.5 * this.rand()), tilt = 0.15 + 0.75 * (i / n); const g = this.leaf(len, (o.w ?? 0.13) * (0.8 + 0.4 * this.rand()), o.bend ?? 0.8); g.rotateX(tilt); g.rotateY(a); this.add(leafMat, g, [p[0], p[1] + h * 0.85, p[2]]); }
    return this;
  }
  vine(leafMat: string, path: V3[], n = 26, size = 0.06) {
    const c = new THREE.CatmullRomCurve3(path.map((q) => new THREE.Vector3(...q)));
    this.add(leafMat, new THREE.TubeGeometry(c, 30, 0.005, 4));
    for (let i = 0; i < n; i++) { const q = c.getPoint(i / n), g = this.leaf(size * (0.7 + 0.6 * this.rand()), size * 0.7, 0.5); g.rotateX(0.6 + this.rand()); g.rotateY(this.rand() * 6.28); this.add(leafMat, g, [q.x, q.y, q.z]); }
    return this;
  }
  books(mats: string[], p: V3, width: number, h = 0.24, d = 0.17, rotY = 0) {
    const c = Math.cos(rotY), s = Math.sin(rotY);
    for (let x = 0; x < width - 0.03;) { const w = 0.022 + 0.028 * this.rand(), hh = h * (0.72 + 0.28 * this.rand()), lean = this.rand() < 0.1 ? 0.14 : 0; this.box(mats[Math.floor(this.rand() * mats.length)]!, [w * 0.94, hh, d * (0.85 + 0.15 * this.rand())], [p[0] + (x + w / 2 - width / 2) * c, p[1] + hh / 2, p[2] - (x + w / 2 - width / 2) * s], [0, rotY, lean]); x += w + lean * 0.12; if (this.rand() < 0.05) x += 0.06; }
    return this;
  }
  picture(frame: string, art: string, w: number, h: number, p: V3, rotY = 0, t = 0.03) {
    const z = (d: number): V3 => [p[0] + Math.sin(rotY) * d, p[1], p[2] + Math.cos(rotY) * d];
    this.box(frame, [w + t * 2, h + t * 2, 0.03], z(0.015), [0, rotY, 0]);
    return this.plane(art, w, h, z(0.032), [0, rotY, 0]);
  }
  /** Sofa facing +z before rotation. */
  sofa(body: string, cushion: string, leg: string, p: V3, w: number, rotY = 0, o: { seat?: number; arm?: number; back?: number; radius?: number } = {}) {
    const c = Math.cos(rotY), s = Math.sin(rotY), seat = o.seat ?? 0.42, arm = o.arm ?? 0.16, R = o.radius ?? 0.06, at = (x: number, y: number, z: number): V3 => [p[0] + x * c + z * s, p[1] + y, p[2] - x * s + z * c], r: V3 = [0, rotY, 0], d = 0.86;
    this.soft(body, [w, 0.2, d], at(0, seat - 0.16, 0), r, R);
    this.soft(body, [w, o.back ?? 0.5, 0.2], at(0, seat + 0.12, -d / 2 + 0.1), r, R);
    for (const x of [-1, 1]) this.soft(body, [arm, 0.36, d], at(x * (w / 2 - arm / 2), seat + 0.02, 0), r, R);
    const n = Math.max(1, Math.round((w - arm * 2) / 0.7)), cw = (w - arm * 2) / n;
    for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * cw; this.soft(cushion, [cw - 0.015, 0.16, d - 0.22], at(x, seat + 0.0, 0.09), r, 0.06); this.soft(cushion, [cw - 0.03, 0.4, 0.17], at(x, seat + 0.24, -d / 2 + 0.27), [-0.16, rotY, 0], 0.08); }
    for (const x of [-1, 1]) for (const z of [-1, 1]) this.cyl(leg, 0.02, 0.016, seat - 0.24, at(x * (w / 2 - 0.08), (seat - 0.24) / 2, z * (d / 2 - 0.08)), [0, 0, 0], 8);
    return this;
  }
  bed(frame: string, sheet: string, blanket: string, pillow: string, p: V3, w: number, l: number, rotY = 0, head = 0.8) {
    const c = Math.cos(rotY), s = Math.sin(rotY), at = (x: number, y: number, z: number): V3 => [p[0] + x * c + z * s, p[1] + y, p[2] - x * s + z * c], r: V3 = [0, rotY, 0];
    this.soft(frame, [w + 0.08, 0.24, l + 0.06], at(0, 0.2, 0), r, 0.03);
    this.soft(frame, [w + 0.12, head, 0.09], at(0, head / 2 + 0.08, -l / 2 - 0.04), r, 0.045);
    this.soft(sheet, [w, 0.2, l], at(0, 0.4, 0), r, 0.08);
    this.soft(blanket, [w + 0.06, 0.12, l * 0.68], at(0, 0.48, l * 0.17), r, 0.055);
    this.soft(sheet, [w + 0.05, 0.06, 0.2], at(0, 0.54, -l * 0.19), r, 0.03);
    for (const x of [-1, 1]) { this.soft(pillow, [w * 0.42, 0.14, 0.34], at(x * w * 0.24, 0.57, -l / 2 + 0.24), [-0.4, rotY, 0], 0.07); this.soft(sheet, [w * 0.4, 0.12, 0.32], at(x * w * 0.24, 0.54, -l / 2 + 0.36), [-0.28, rotY, 0], 0.06); }
    return this;
  }
  table(top: string, leg: string, s: V3, p: V3, rotY = 0, t = 0.04) {
    const c = Math.cos(rotY), q = Math.sin(rotY);
    this.soft(top, [s[0], t, s[2]], [p[0], p[1] + s[1] - t / 2, p[2]], [0, rotY, 0], 0.012);
    for (const x of [-1, 1]) for (const z of [-1, 1]) { const lx = x * (s[0] / 2 - 0.05), lz = z * (s[2] / 2 - 0.05); this.cyl(leg, 0.02, 0.014, s[1] - t, [p[0] + lx * c + lz * q, p[1] + (s[1] - t) / 2, p[2] - lx * q + lz * c], [0, 0, 0], 8); }
    return this;
  }
  shelf(n: string, s: V3, p: V3, rows: number, rotY = 0) {
    const c = Math.cos(rotY), q = Math.sin(rotY), at = (x: number, y: number, z = 0): V3 => [p[0] + x * c + z * q, p[1] + y, p[2] - x * q + z * c], r: V3 = [0, rotY, 0];
    for (const x of [-1, 1]) this.box(n, [0.03, s[1], s[2]], at(x * (s[0] / 2 - 0.015), s[1] / 2), r);
    for (let i = 0; i <= rows; i++) this.box(n, [s[0], 0.025, s[2]], at(0, 0.0125 + (s[1] - 0.025) * i / rows), r);
    this.box(n, [s[0], s[1], 0.012], at(0, s[1] / 2, -s[2] / 2 + 0.006), r);
    return this;
  }
  chair(seat: string, leg: string, p: V3, rotY = 0) {
    const c = Math.cos(rotY), s = Math.sin(rotY), at = (x: number, y: number, z: number): V3 => [p[0] + x * c + z * s, p[1] + y, p[2] - x * s + z * c], r: V3 = [0, rotY, 0];
    this.soft(seat, [0.46, 0.07, 0.44], at(0, 0.46, 0), r, 0.03);
    this.soft(seat, [0.44, 0.36, 0.05], at(0, 0.78, -0.22), [-0.12, rotY, 0], 0.025);
    for (const x of [-1, 1]) for (const z of [-1, 1]) this.cyl(leg, 0.016, 0.012, 0.44, at(x * 0.19, 0.22, z * 0.18), [0, 0, 0], 8);
    for (const x of [-1, 1]) this.cyl(leg, 0.014, 0.014, 0.4, at(x * 0.19, 0.66, -0.2), [-0.1, 0, 0], 8);
    return this;
  }
  /** Floor lamp: a glowing shade with a halo. Real point lights are added sparingly by the room. */
  lamp(stem: string, shadeMat: string, p: V3, h: number, r = 0.18, floor = true) {
    if (floor) this.cyl(stem, 0.14, 0.15, 0.025, [p[0], p[1] + 0.0125, p[2]]); else this.cyl(stem, 0.05, 0.06, 0.02, [p[0], p[1] + 0.01, p[2]]);
    this.cyl(stem, 0.011, 0.011, h - 0.1, [p[0], p[1] + (h - 0.1) / 2, p[2]], [0, 0, 0], 8);
    return this.add(shadeMat, new THREE.CylinderGeometry(r * 0.68, r, r * 1.15, 24, 1, true), [p[0], p[1] + h, p[2]]);
  }
  halo(color: string, p: V3, size: number, opacity = 0.5) {
    const t = this.haloTex ??= this.texture(64, (g, s) => { const q = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.3, 'rgba(255,255,255,.35)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, s, s); });
    const m = new THREE.SpriteMaterial({ map: t, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
    const s = new THREE.Sprite(m);
    s.position.set(...p); s.scale.setScalar(size);
    this.owned.push(m);
    this.group.add(s);
    return s;
  }
  private haloTex: THREE.Texture | null = null;
  strings(wire: string, bulb: string, path: V3[], n: number, drop = 0.03) {
    const c = new THREE.CatmullRomCurve3(path.map((q) => new THREE.Vector3(...q)));
    this.add(wire, new THREE.TubeGeometry(c, 40, 0.004, 4));
    for (let i = 0; i <= n; i++) { const q = c.getPoint(i / n); this.ball(bulb, 0.016, [q.x, q.y - drop, q.z]); }
    return this;
  }
  floorLight(color: string, w: number, d: number, p: V3, opacity = 0.4, rotY = 0) {
    const t = this.haloTex ?? (this.halo('#000000', [0, -50, 0], 0.01, 0), this.haloTex!);
    const m = new THREE.MeshBasicMaterial({ map: t, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), g = new THREE.PlaneGeometry(w, d), o = new THREE.Mesh(g, m);
    o.rotation.set(-Math.PI / 2, 0, rotY); o.position.set(...p); o.renderOrder = 1;
    this.owned.push(m, g); this.group.add(o);
    return o;
  }
  /** Merges everything collected so far. */
  finish(shadows = true) {
    for (const [name, e] of this.mats) {
      if (!e.parts.length) { e.m.dispose(); continue; }
      const g = mergeGeometries(e.parts, false)!;
      for (const p of e.parts) p.dispose();
      const m = new THREE.Mesh(g, e.m);
      m.name = name; m.receiveShadow = shadows; m.castShadow = false; m.matrixAutoUpdate = false;
      if ((e.m as THREE.Material).transparent) m.renderOrder = 2;
      this.group.add(m);
    }
    return this.group;
  }
  dispose() {
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); for (const x of [m.material].flat()) x.dispose(); } });
    for (const o of this.owned) o.dispose();
    this.group.removeFromParent();
  }
}

// ------------------------------------------------------------------ painted textures
export const paint = {
  brick: (a: string, mortar: string): Draw => (g, s, r) => { g.fillStyle = mortar; g.fillRect(0, 0, s, s); const rows = 10, h = s / rows, w = s / 4; for (let y = 0; y < rows; y++) for (let x = -1; x < 5; x++) { g.fillStyle = shade(a, (r() - 0.5) * 0.09); const ox = (y % 2) * w * 0.5; g.fillRect(x * w + ox + 2, y * h + 2, w - 4, h - 4); for (let k = 0; k < 8; k++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,220,200'},.06)`; g.fillRect(x * w + ox + 2 + r() * (w - 14), y * h + 2 + r() * (h - 8), 8 + r() * 8, 2 + r() * 4); } } },
  wood: (a: string, planks = 6): Draw => (g, s, r) => { const w = s / planks; for (let i = 0; i < planks; i++) { const c = shade(a, (r() - 0.5) * 0.06); g.fillStyle = c; g.fillRect(i * w, 0, w, s); for (let k = 0; k < 26; k++) { g.strokeStyle = `rgba(0,0,0,${0.03 + r() * 0.06})`; g.beginPath(); const x = i * w + r() * w; g.moveTo(x, 0); g.bezierCurveTo(x + (r() - 0.5) * 10, s * 0.3, x + (r() - 0.5) * 10, s * 0.6, x + (r() - 0.5) * 6, s); g.stroke(); } g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(i * w, 0, 2, s); const j = r() * s; g.fillRect(i * w, j, w, 2); } },
  marble: (a: string, vein: string): Draw => (g, s, r) => { g.fillStyle = a; g.fillRect(0, 0, s, s); for (let k = 0; k < 16; k++) { g.strokeStyle = vein; g.globalAlpha = 0.08 + r() * 0.22; g.lineWidth = 0.5 + r() * 2; g.beginPath(); let x = r() * s, y = 0; g.moveTo(x, y); while (y < s) { x += (r() - 0.5) * s * 0.16; y += s * 0.06; g.lineTo(x, y); } g.stroke(); } g.globalAlpha = 1; },
  plaster: (a: string, k = 0.03): Draw => (g, s, r) => { g.fillStyle = a; g.fillRect(0, 0, s, s); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${k * r()})`; const q = 3 + r() * 22; g.beginPath(); g.arc(r() * s, r() * s, q, 0, 7); g.fill(); } },
  rug: (a: string, b: string, c: string, style = 0): Draw => (g, s, r) => { g.fillStyle = a; g.fillRect(0, 0, s, s); g.strokeStyle = b; g.lineWidth = s * 0.02; g.strokeRect(s * 0.05, s * 0.05, s * 0.9, s * 0.9); g.lineWidth = s * 0.006; g.strokeRect(s * 0.085, s * 0.085, s * 0.83, s * 0.83); if (style === 0) for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) { g.fillStyle = (i + j) % 2 ? b : c; g.save(); g.translate(s * (0.16 + 0.113 * i), s * (0.16 + 0.113 * j)); g.rotate(Math.PI / 4); g.fillRect(-s * 0.022, -s * 0.022, s * 0.044, s * 0.044); g.restore(); } else if (style === 1) for (let k = 6; k > 0; k--) { g.fillStyle = k % 2 ? c : a; g.beginPath(); for (let i = 0; i <= 120; i++) { const t = i / 120 * 6.283, q = s * 0.06 * k * (1 + 0.08 * Math.cos(t * 12)); g.lineTo(s / 2 + Math.cos(t) * q, s / 2 + Math.sin(t) * q); } g.fill(); } else for (let i = 0; i < 9; i++) { g.strokeStyle = i % 2 ? b : c; g.lineWidth = s * 0.012; g.beginPath(); for (let x = 0; x <= 24; x++) g.lineTo(s * (0.12 + 0.76 * x / 24), s * (0.16 + 0.085 * i + (x % 2 ? 0.02 : -0.02))); g.stroke(); } for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},.05)`; g.fillRect(r() * s, r() * s, 2, 2); } },
  skyline: (sky: [string, string], lit: string[], body: string, moon = true): Draw => (g, s, r) => { const q = g.createLinearGradient(0, 0, 0, s); q.addColorStop(0, sky[0]); q.addColorStop(1, sky[1]); g.fillStyle = q; g.fillRect(0, 0, s, s); for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.6})`; g.fillRect(r() * s, r() * s * 0.45, 1.5, 1.5); } if (moon) { g.fillStyle = '#e8ebf2'; g.shadowColor = '#cfd8ee'; g.shadowBlur = 24; g.beginPath(); g.arc(s * 0.74, s * 0.2, s * 0.04, 0, 7); g.fill(); g.shadowBlur = 0; } for (let layer = 0; layer < 3; layer++) { let x = -10; while (x < s) { const w = s * (0.035 + r() * 0.06), h = s * (0.2 + r() * (0.24 + layer * 0.07)) * (1.15 - layer * 0.2) + (layer === 1 && r() < 0.12 ? s * 0.16 : 0); g.fillStyle = shade(body, (2 - layer) * 0.035); g.fillRect(x, s - h, w, h); const cw = s * 0.0065, ch = s * 0.009; for (let yy = s - h + 6; yy < s - 4; yy += ch * 1.9) for (let xx = x + 3; xx < x + w - 4; xx += cw * 1.9) if (r() < 0.16 + layer * 0.14) { g.fillStyle = lit[Math.floor(r() * lit.length)]!; g.globalAlpha = 0.35 + 0.65 * r(); g.fillRect(xx, yy, cw, ch); g.globalAlpha = 1; } x += w + r() * 4; } } },
  garden: (sky: [string, string], leaf: string[], flower: string[]): Draw => (g, s, r) => { const q = g.createLinearGradient(0, 0, 0, s); q.addColorStop(0, sky[0]); q.addColorStop(1, sky[1]); g.fillStyle = q; g.fillRect(0, 0, s, s); for (let i = 0; i < 700; i++) { const y = s * (0.4 + 0.6 * r()); g.fillStyle = leaf[Math.floor(r() * leaf.length)]!; g.globalAlpha = 0.35 + 0.5 * r(); g.beginPath(); g.ellipse(r() * s, y, s * 0.03 * (0.4 + r()), s * 0.02 * (0.4 + r()), r() * 3, 0, 7); g.fill(); } for (let i = 0; i < 130; i++) { g.fillStyle = flower[Math.floor(r() * flower.length)]!; g.globalAlpha = 0.8; g.beginPath(); g.arc(r() * s, s * (0.55 + 0.45 * r()), s * 0.008 * (0.6 + r()), 0, 7); g.fill(); } g.globalAlpha = 1; },
  clouds: (a: string, b: string, c: string): Draw => (g, s, r) => { const q = g.createLinearGradient(0, 0, 0, s); q.addColorStop(0, a); q.addColorStop(0.6, b); q.addColorStop(1, c); g.fillStyle = q; g.fillRect(0, 0, s, s); for (let k = 0; k < 16; k++) { const x = r() * s, y = s * (0.25 + 0.65 * r()), w = s * (0.08 + 0.14 * r()); for (let i = 0; i < 16; i++) { const px = x + (r() - 0.5) * w * 2, py = y + (r() - 0.5) * w * 0.5, R = w * (0.2 + 0.3 * r()), f = g.createRadialGradient(px, py, 0, px, py, R); f.addColorStop(0, 'rgba(255,255,255,.35)'); f.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = f; g.beginPath(); g.arc(px, py, R, 0, 7); g.fill(); } } },
  abstract: (bg: string, cs: string[]): Draw => (g, s, r) => { g.fillStyle = bg; g.fillRect(0, 0, s, s); for (let i = 0; i < 9; i++) { g.fillStyle = cs[Math.floor(r() * cs.length)]!; g.globalAlpha = 0.75; g.beginPath(); if (r() < 0.5) g.ellipse(r() * s, r() * s, s * (0.08 + 0.22 * r()), s * (0.08 + 0.22 * r()), r() * 3, 0, 7); else { g.moveTo(r() * s, r() * s); for (let k = 0; k < 3; k++) g.quadraticCurveTo(r() * s, r() * s, r() * s, r() * s); } g.fill(); } g.globalAlpha = 1; g.strokeStyle = cs[0]!; g.lineWidth = 2; for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(r() * s, r() * s); g.bezierCurveTo(r() * s, r() * s, r() * s, r() * s, r() * s, r() * s); g.stroke(); } },
  landscape: (sky: string, hills: string[]): Draw => (g, s, r) => { g.fillStyle = sky; g.fillRect(0, 0, s, s); hills.forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, s); let y = s * (0.4 + 0.15 * i); for (let x = 0; x <= s; x += s / 12) { y += (r() - 0.5) * s * 0.08; g.lineTo(x, y); } g.lineTo(s, s); g.fill(); }); },
  botanical: (bg: string, ink: string): Draw => (g, s, r) => { g.fillStyle = bg; g.fillRect(0, 0, s, s); g.strokeStyle = g.fillStyle = ink; g.lineWidth = 2; g.beginPath(); g.moveTo(s / 2, s * 0.92); g.quadraticCurveTo(s * 0.46, s * 0.5, s * 0.52, s * 0.1); g.stroke(); for (let i = 0; i < 12; i++) { const y = s * (0.82 - 0.06 * i), d = i % 2 ? 1 : -1; g.globalAlpha = 0.55 + 0.3 * r(); g.beginPath(); g.ellipse(s / 2 + d * s * 0.12, y, s * 0.11, s * 0.028, -d * 0.6, 0, 7); g.fill(); } g.globalAlpha = 1; },
  wallpaper: (bg: string, ink: string, k = 5): Draw => (g, s, r) => { g.fillStyle = bg; g.fillRect(0, 0, s, s); g.strokeStyle = g.fillStyle = ink; for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) { const x = (i + (j % 2) * 0.5 + 0.25) * s / k % s, y = (j + 0.5) * s / k; g.globalAlpha = 0.5; for (let p = 0; p < 5; p++) { const a = p * 1.2566; g.beginPath(); g.ellipse(x + Math.cos(a) * s * 0.016, y + Math.sin(a) * s * 0.016, s * 0.014, s * 0.008, a, 0, 7); g.fill(); } g.globalAlpha = 0.28; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y + s * 0.02); g.quadraticCurveTo(x + (r() - 0.5) * 20, y + s * 0.05, x, y + s * 0.085); g.stroke(); } g.globalAlpha = 1; },
  quilt: (a: string, b: string): Draw => (g, s) => { g.fillStyle = a; g.fillRect(0, 0, s, s); g.strokeStyle = b; g.lineWidth = 2; for (let i = -8; i < 16; i++) { g.beginPath(); g.moveTo(i * s / 8, 0); g.lineTo(i * s / 8 + s, s); g.moveTo(i * s / 8 + s, 0); g.lineTo(i * s / 8, s); g.stroke(); } },
};
