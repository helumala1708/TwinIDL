import * as THREE from 'three';
import type { ThemeId } from '../../shared/theme';
import { clock, parts } from '../clock';

const BACK = -3.2;
interface Look { at: [number, number, number]; r: number; rim: string; metal: number; rough: number; face: string; ink: string; hand: string; second: string; glow: number; numerals: 'none' | 'roman' | 'arabic' | 'stars'; font: string; shape?: 'scallop' }
const LOOK: Record<Exclude<ThemeId, 'rebel'>, Look> = {
  noir: { at: [0.9, 2.22, BACK + 0.07], r: 0.34, rim: '#c9ced8', metal: 1, rough: 0.2, face: '#0c0d10', ink: '#c9ced8', hand: '#dfe4ec', second: '#8fa6d8', glow: 0.35, numerals: 'none', font: 'sans-serif' },
  muse: { at: [0.99, 2.06, BACK + 0.03], r: 0.27, rim: '#6b4426', metal: 0, rough: 0.5, face: '#f4e8cd', ink: '#3b2616', hand: '#2b1b10', second: '#a5532c', glow: 0.1, numerals: 'roman', font: 'Georgia, serif' },
  bloom: { at: [2.07, 2.14, BACK + 0.23], r: 0.2, rim: '#b79ad6', metal: 0, rough: 0.9, face: '#fff6e6', ink: '#7d5fa6', hand: '#6f529a', second: '#e08fb4', glow: 0.1, numerals: 'arabic', font: '"Segoe UI", sans-serif', shape: 'scallop' },
  dream: { at: [1.72, 2.2, BACK + 0.62], r: 0.23, rim: '#d9b46a', metal: 0.9, rough: 0.3, face: '#fff5ee', ink: '#c59a52', hand: '#b98a45', second: '#e2a0ae', glow: 0.12, numerals: 'stars', font: 'Georgia, serif' },
};
/** A real clock on the wall of a world. The hands are turned, or the digits lit, only when the shared heartbeat says the time has changed. */
export class RoomClock {
  readonly group = new THREE.Group();
  private own: { dispose(): void }[] = []; private hands: THREE.Object3D[] = []; private shown = ''; private led: { g: CanvasRenderingContext2D; t: THREE.CanvasTexture } | null = null; private off: () => void;
  constructor(readonly theme: ThemeId) {
    this.group.name = 'RoomClock';
    if (theme === 'rebel') this.digital(); else this.analog(LOOK[theme]);
    this.off = clock.on(() => this.tick()); this.tick();
  }
  /** For the tests: what can be read from the clock itself, not from the store. */
  get reading() { if (this.led) return this.shown; const a = (o: THREE.Object3D) => (((-o.rotation.z / (2 * Math.PI)) % 1) + 1) % 1; return `${Math.floor(a(this.hands[0]!) * 12 + 1e-6)}:${Math.floor(a(this.hands[1]!) * 60 + 1e-6)}:${Math.round(a(this.hands[2]!) * 60) % 60}`; }
  private tick() {
    const c = clock.settings, { h, m, s } = parts();
    this.group.visible = c.room;
    if (this.led) {
      const two = (n: number) => String(n).padStart(2, '0'), t = `${c.h24 ? two(h) : String(h % 12 || 12).padStart(2, ' ')}:${two(m)}${c.seconds ? `:${two(s)}` : ''}${c.h24 ? '' : h < 12 ? 'A' : 'P'}`;
      if (t !== this.shown) { this.shown = t; this.draw(t); }
      return;
    }
    const z = (o: THREE.Object3D, v: number) => { o.rotation.z = -v * 2 * Math.PI; };
    z(this.hands[0]!, ((h % 12) + m / 60 + s / 3600) / 12); z(this.hands[1]!, (m + s / 60) / 60); z(this.hands[2]!, s / 60);
    this.hands[2]!.visible = c.seconds;
  }
  private keep<T extends { dispose(): void }>(x: T) { this.own.push(x); return x; }
  private mat(color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) { return this.keep(new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o })); }
  private put(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, to: THREE.Object3D = this.group) { const o = new THREE.Mesh(this.keep(g), m); o.position.set(x, y, z); to.add(o); return o; }
  private texture(w: number, h: number) { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = this.keep(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return { g: c.getContext('2d')!, t }; }
  private analog(L: Look) {
    this.group.position.set(...L.at);
    const rim = this.mat(L.rim, { metalness: L.metal, roughness: L.rough }), r = L.r, { g, t } = this.texture(256, 256);
    if (L.shape === 'scallop') { for (let i = 0; i < 12; i++) this.put(new THREE.SphereGeometry(r * 0.2, 14, 10), rim, Math.sin(i * Math.PI / 6) * r * 1.02, Math.cos(i * Math.PI / 6) * r * 1.02, 0.005).scale.z = 0.4; this.put(new THREE.TorusGeometry(r * 0.98, 0.02, 8, 48), rim, 0, 0, 0.02); }
    else this.put(new THREE.TorusGeometry(r, L.numerals === 'roman' ? 0.036 : L.numerals === 'none' ? 0.013 : 0.02, 10, 56), rim, 0, 0, 0.015);
    if (L.numerals === 'roman') this.put(new THREE.TorusGeometry(r * 0.9, 0.006, 6, 48), this.mat('#b08a4a', { metalness: 0.8, roughness: 0.4 }), 0, 0, 0.03);
    if (L.numerals === 'stars') { const ray = this.keep(new THREE.ConeGeometry(0.016, 0.1, 4)); for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, o = new THREE.Mesh(ray, rim), d = r + (i % 2 ? 0.055 : 0.075); o.position.set(Math.sin(a) * d, Math.cos(a) * d, 0.01); o.rotation.z = -a; o.scale.setScalar(i % 2 ? 0.7 : 1); this.group.add(o); } }
    if (L.numerals === 'stars') this.put(new THREE.CylinderGeometry(0.004, 0.004, 0.62, 6), rim, 0, r + 0.36, 0);      // hangs from the ceiling
    g.fillStyle = L.face; g.fillRect(0, 0, 256, 256); g.translate(128, 128); g.fillStyle = g.strokeStyle = L.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    const ROMAN = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
    if (L.numerals === 'stars') { const k = g.createRadialGradient(0, 0, 10, 0, 0, 128); k.addColorStop(0, '#fffaf2'); k.addColorStop(1, '#f6dfe2'); g.fillStyle = k; g.fillRect(-128, -128, 256, 256); g.fillStyle = L.ink; g.globalAlpha = 0.35; g.beginPath(); g.arc(0, 38, 20, 0, 7); g.arc(8, 33, 17, 0, 7, true); g.fill('evenodd'); g.globalAlpha = 1; }
    for (let i = 0; i < 60; i++) {
      g.save(); g.rotate(i * Math.PI / 30);
      const hour = i % 5 === 0, quarter = i % 15 === 0;
      if (L.numerals === 'none') { if (hour) g.fillRect(quarter ? -3.5 : -1.5, -112, quarter ? 7 : 3, quarter ? 26 : 16); }
      else if (L.numerals === 'stars') { if (hour) { g.translate(0, -100); g.beginPath(); const R = quarter ? 13 : 7; for (let k = 0; k < 8; k++) { const q = k % 2 ? R * 0.35 : R; g.lineTo(Math.sin(k * Math.PI / 4) * q, -Math.cos(k * Math.PI / 4) * q); } g.fill(); } }
      else { g.fillRect(hour ? -1.5 : -0.7, -118, hour ? 3 : 1.4, hour ? 9 : 5); }
      g.restore();
      if (hour && (L.numerals === 'roman' || L.numerals === 'arabic')) { const a = i * Math.PI / 30; g.font = `${L.numerals === 'roman' ? 'bold 25' : '600 31'}px ${L.font}`; g.save(); g.translate(Math.sin(a) * 92, -Math.cos(a) * 92); if (L.numerals === 'roman') g.rotate(a); g.fillText(L.numerals === 'roman' ? ROMAN[i / 5]! : String(i / 5 || 12), 0, 1); g.restore(); }
    }
    if (L.numerals === 'arabic') { g.fillStyle = '#e8a9c4'; for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(Math.sin(k * 1.2566) * 6, 36 - Math.cos(k * 1.2566) * 6, 4.6, 0, 7); g.fill(); } g.fillStyle = '#f4d48a'; g.beginPath(); g.arc(0, 36, 4, 0, 7); g.fill(); }
    t.needsUpdate = true;
    this.put(new THREE.CylinderGeometry(r, r, 0.03, 48).rotateX(Math.PI / 2), rim, 0, 0, -0.005);
    this.put(new THREE.CircleGeometry(r * 0.97, 48), this.mat('#ffffff', { map: t, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: L.glow, roughness: 0.6 }), 0, 0, 0.012);
    const hm = this.mat(L.hand, { metalness: L.metal * 0.6, roughness: 0.35, emissive: L.hand, emissiveIntensity: L.numerals === 'none' ? 0.5 : 0.05 }), sm = this.mat(L.second, { emissive: L.second, emissiveIntensity: 0.25 });
    const hand = (len: number, w: number, z: number, m: THREE.Material) => { const p = new THREE.Group(); this.put(new THREE.BoxGeometry(w, len, 0.006), m, 0, len / 2 - r * 0.1, z, p); this.group.add(p); this.hands.push(p); };
    hand(r * 0.58, r * 0.065, 0.02, hm); hand(r * 0.86, r * 0.042, 0.028, hm); hand(r * 0.92, r * 0.016, 0.036, sm);
    this.put(new THREE.SphereGeometry(r * 0.05, 12, 8), hm, 0, 0, 0.036);
  }
  private digital() {
    // hangs from the steel beam on two rods
    this.group.position.set(1.12, 2.2, BACK + 0.55);
    const steel = this.mat('#2b2c31', { metalness: 0.85, roughness: 0.45 }), dark = this.mat('#0d0d10', { roughness: 0.4, metalness: 0.4 });
    this.put(new THREE.BoxGeometry(0.98, 0.36, 0.09), steel); this.put(new THREE.BoxGeometry(0.9, 0.28, 0.012), dark, 0, 0, 0.045);
    for (const x of [-0.36, 0.36]) this.put(new THREE.CylinderGeometry(0.009, 0.009, 0.24, 8), steel, x, 0.29, 0);
    for (const x of [-0.455, 0.455]) for (const y of [-0.145, 0.145]) this.put(new THREE.SphereGeometry(0.013, 8, 6), this.mat('#6b6d75', { metalness: 1, roughness: 0.3 }), x, y, 0.045);
    this.led = this.texture(512, 160);
    this.put(new THREE.PlaneGeometry(0.88, 0.275), this.keep(new THREE.MeshBasicMaterial({ map: this.led.t, toneMapped: false })), 0, 0, 0.053);
    this.put(new THREE.PlaneGeometry(1.5, 0.85), this.keep(new THREE.MeshBasicMaterial({ color: '#ff1a38', map: this.halo(), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })), 0, 0, 0.06);
  }
  private halo() { const { g, t } = this.texture(64, 64), k = g.createRadialGradient(32, 32, 2, 32, 32, 32); k.addColorStop(0, '#fff'); k.addColorStop(1, '#000'); g.fillStyle = k; g.fillRect(0, 0, 64, 64); t.needsUpdate = true; return t; }
  private draw(text: string) {
    const { g, t } = this.led!, SEG: Record<string, string> = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', ' ': '' };
    const R: Record<string, [number, number, number, number]> = { a: [8, 0, 40, 11], g: [8, 46, 40, 11], d: [8, 92, 40, 11], f: [0, 7, 11, 42], b: [45, 7, 11, 42], e: [0, 54, 11, 42], c: [45, 54, 11, 42] };
    const main = text.replace(/[AP]$/, ''), suffix = /[AP]$/.exec(text)?.[0], w = [...main].reduce((n, c) => n + (c === ':' ? 26 : 70), 0), k = Math.min(1.25, (suffix ? 420 : 480) / w);
    g.setTransform(1, 0, 0, 1, 0, 0); g.shadowBlur = 0; g.fillStyle = '#120306'; g.fillRect(0, 0, 512, 160);
    g.setTransform(k, 0, 0, k, (512 - (suffix ? 52 : 0) - w * k) / 2, 80 - 51 * k);
    let x = 4;
    for (const c of main) {
      if (c === ':') { g.fillStyle = '#ff2a44'; g.shadowColor = '#ff1a38'; g.shadowBlur = 12; g.fillRect(x + 3, 28, 11, 11); g.fillRect(x + 3, 66, 11, 11); x += 26; continue; }
      for (const s of 'abcdefg') { const on = SEG[c]?.includes(s), [a, b, q, h] = R[s]!; g.fillStyle = on ? '#ff3049' : '#2a0a10'; g.shadowColor = '#ff1a38'; g.shadowBlur = on ? 14 : 0; g.fillRect(x + a, b, q, h); }
      x += 70;
    }
    if (suffix) { g.setTransform(1, 0, 0, 1, 0, 0); g.shadowBlur = 8; g.font = 'bold 34px "Segoe UI", sans-serif'; g.textAlign = 'right'; g.fillStyle = '#ff3049'; g.fillText(suffix + 'M', 504, suffix === 'A' ? 62 : 126); }
    t.needsUpdate = true;
  }
  dispose() { this.off(); this.group.removeFromParent(); for (const x of this.own) x.dispose(); }
}
