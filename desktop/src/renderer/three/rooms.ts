import * as THREE from 'three';
import type { ThemeId } from '../../shared/theme';
import { Kit, paint, rng, type V3 } from './kit';

/** A named place in a room the companion can stand at, and the direction it faces there (radians, 0 = towards the camera). */
export interface Spot { id: string; label: string; x: number; z: number; face: number }
export interface Room { kit: Kit; spots: Spot[]; lights: THREE.Light[]; tick?: (t: number) => void }
const W = 7.2, D = 6.4, H = 3.1;       // room size, metres. Back wall z = -D/2.
const BACK = -D / 2;

function point(color: string, i: number, p: V3, dist: number) { const l = new THREE.PointLight(color, i, dist, 1.8); l.position.set(...p); return l; }
/** Floor, back wall with an opening, side walls and skirting. */
function hull(k: Kit, floor: string, wall: string, trim: string, o: { win?: [number, number, number, number]; left?: string; right?: string; ceiling?: string; sideWin?: [number, number, number, number] } = {}) {
  k.plane(floor, W, D + 2, [0, 0, 1], [-Math.PI / 2, 0, 0]).plane(o.ceiling ?? wall, W, D + 2, [0, H, 1], [Math.PI / 2, 0, 0]);
  for (const s of [-1, 1]) k.box(trim, [0.05, 0.07, D + 2], [s * (W / 2 - 0.025), H - 0.035, 1]);
  k.box(trim, [W, 0.07, 0.05], [0, H - 0.035, BACK + 0.025]);
  const w = o.win;
  if (!w) k.box(wall, [W, H, 0.1], [0, H / 2, BACK - 0.05]);
  else { const [x, y, ww, h] = w; k.box(wall, [W / 2 + x - ww / 2, H, 0.1], [(-W / 2 + x - ww / 2) / 2, H / 2, BACK - 0.05]).box(wall, [W / 2 - x - ww / 2, H, 0.1], [(W / 2 + x + ww / 2) / 2, H / 2, BACK - 0.05]).box(wall, [ww, y - h / 2, 0.1], [x, (y - h / 2) / 2, BACK - 0.05]).box(wall, [ww, H - y - h / 2, 0.1], [x, (H + y + h / 2) / 2, BACK - 0.05]); }
  for (const s of [-1, 1]) {
    const m = (s < 0 ? o.left : o.right) ?? wall, sw = s > 0 ? undefined : o.sideWin;
    if (!sw) k.box(m, [0.1, H, D + 2], [s * (W / 2 + 0.05), H / 2, 1]);
    else { const [z, y, ww, h] = sw; k.box(m, [0.1, H, z - ww / 2 - BACK], [s * (W / 2 + 0.05), H / 2, (BACK + z - ww / 2) / 2]).box(m, [0.1, H, D / 2 + 2 - z - ww / 2], [s * (W / 2 + 0.05), H / 2, (D / 2 + 2 + z + ww / 2) / 2]).box(m, [0.1, y - h / 2, ww], [s * (W / 2 + 0.05), (y - h / 2) / 2, z]).box(m, [0.1, H - y - h / 2, ww], [s * (W / 2 + 0.05), (H + y + h / 2) / 2, z]); }
    k.box(trim, [0.02, 0.1, D + 2], [s * (W / 2 - 0.01), 0.05, 1]);
  }
  k.box(trim, [W, 0.1, 0.02], [0, 0.05, BACK + 0.01]);
}

function rebel(): Room {
  const k = new Kit();
  k.mat('floor', '#8f8a8a', { map: k.texture(512, paint.plaster('#3a3536', 0.09), [1, 1]), tile: 0.3, rough: 0.42 });
  k.mat('brick', '#ffffff', { map: k.texture(512, paint.brick('#57342c', '#2a1e1b'), [1, 1]), tile: 0.55, rough: 0.95 });
  k.mat('wall', '#1c1719', { rough: 0.95 }); k.mat('steel', '#2c2c31', { metal: 0.85, rough: 0.38 }); k.mat('black', '#121113', { rough: 0.55 });
  k.mat('leather', '#19161a', { rough: 0.38 }); k.mat('cushion', '#221c20', { rough: 0.42 }); k.mat('crimson', '#7d1020', { rough: 0.75 });
  k.mat('neon', '#ff2a48', { glow: 1.5 }); k.mat('neon2', '#ff7a5c', { glow: 1.2 }); k.mat('screen', '#ffffff', { glow: 0.9, map: k.texture(256, (g, s, r) => { g.fillStyle = '#1b0408'; g.fillRect(0, 0, s, s); for (let i = 0; i < 46; i++) { const h = s * 0.1 + r() * s * 0.6; g.fillStyle = `rgba(255,${40 + r() * 60},${70},.85)`; g.fillRect(i * s / 46, s / 2 - h / 2, s / 60, h); } }) });
  k.mat('city', '#ffffff', { glow: 0.85, map: k.texture(1024, paint.skyline(['#1a0710', '#5a1420'], ['#ffb27a', '#ff5a5a', '#ffd9a8', '#ff8a6a'], '#150b10', false)) });
  k.mat('wood', '#ffffff', { map: k.texture(256, paint.wood('#4a3024', 5), [1, 1]), tile: 0.7, rough: 0.7 }); k.mat('rug', '#ffffff', { map: k.texture(512, paint.rug('#1a1416', '#7d1424', '#34181d', 2)), rough: 1 });
  k.mat('poster', '#ffffff', { map: k.texture(256, paint.abstract('#150f11', ['#c01f36', '#ff5a48', '#f3e6dc', '#39262a'])) }); k.mat('poster2', '#ffffff', { map: k.texture(256, (g, s) => { g.fillStyle = '#b3162c'; g.fillRect(0, 0, s, s); g.fillStyle = '#0f0b0c'; g.font = `900 ${s * 0.27}px Impact`; g.textAlign = 'center'; ['LOUD', 'FAST', 'FREE'].forEach((w, i) => g.fillText(w, s / 2, s * (0.33 + 0.28 * i))); }) });
  k.mat('leaf', '#2e3d2b', { side: THREE.DoubleSide, rough: 0.7 }); k.mat('amp', '#26211f', { rough: 0.9 }); k.mat('chrome', '#b9b9c2', { metal: 1, rough: 0.2 });
  hull(k, 'floor', 'brick', 'steel', { win: [1.35, 1.75, 3.6, 2.1], left: 'brick', right: 'wall', ceiling: 'wall' });
  k.plane('city', 5.2, 3.2, [1.35, 1.75, BACK - 0.9]);
  for (let i = 0; i <= 6; i++) k.box('steel', [0.035, 2.1, 0.05], [1.35 - 1.8 + i * 0.6, 1.75, BACK]);
  for (let i = 0; i <= 3; i++) k.box('steel', [3.6, 0.035, 0.05], [1.35, 0.7 + i * 0.7, BACK]);
  k.box('steel', [W, 0.16, 0.16], [0, H - 0.3, BACK + 0.3]).box('steel', [0.16, 0.16, D], [-1.4, H - 0.14, 0]).box('steel', [0.16, 0.16, D], [1.9, H - 0.14, 0]);      // beams
  k.cyl('steel', 0.09, 0.09, W, [0, H - 0.55, BACK + 0.55], [0, 0, Math.PI / 2]);
  // neon sign: a lightning bolt in a ring
  const nx = -1.95, ny = 1.95, nz = BACK + 0.06;
  k.torus('neon', 0.52, 0.018, [nx, ny, nz]); k.tube('neon2', [[nx + 0.12, ny + 0.36, nz + 0.02], [nx - 0.17, ny + 0.02, nz + 0.02], [nx + 0.05, ny + 0.03, nz + 0.02], [nx - 0.12, ny - 0.36, nz + 0.02]], 0.02);
  k.halo('#ff2a48', [nx, ny, nz + 0.1], 2.4, 0.4);
  k.box('neon', [0.03, 0.03, 3.4], [W / 2 - 0.04, 2.55, -0.9]); k.halo('#ff2a48', [W / 2 - 0.1, 2.5, -0.9], 2.6, 0.22);
  k.sofa('leather', 'cushion', 'steel', [-2.35, 0, -1.9], 2.1, 0.3, { arm: 0.2 });
  k.soft('crimson', [0.42, 0.36, 0.14], [-2.85, 0.68, -1.85], [-0.2, 0.3, 0.12], 0.06).soft('crimson', [0.36, 0.3, 0.12], [-1.75, 0.66, -2.0], [-0.2, 0.2, -0.2], 0.05);
  k.box('wood', [0.95, 0.06, 0.55], [-1.85, 0.36, -0.75], [0, 0.3, 0]); for (const a of [-1, 1]) k.box('steel', [0.04, 0.33, 0.5], [-1.85 + a * 0.4, 0.165, -0.75 - a * 0.12], [0, 0.3, 0]);
  k.box('black', [0.3, 0.02, 0.2], [-1.95, 0.4, -0.75], [0, 0.5, 0]).cyl('crimson', 0.035, 0.03, 0.09, [-1.6, 0.435, -0.8]);
  k.plane('rug', 2.9, 2.3, [-1.5, 0.006, -0.9], [-Math.PI / 2, 0, 0.2]);
  // amplifier and guitar
  k.soft('amp', [0.62, 0.56, 0.34], [2.9, 0.28, -2.75], [0, -0.25, 0], 0.02).box('black', [0.54, 0.38, 0.02], [2.86, 0.24, -2.57], [0, -0.25, 0]).box('chrome', [0.52, 0.05, 0.02], [2.86, 0.48, -2.57], [0, -0.25, 0]);
  const gx = 2.2, gz = -2.85; k.add('crimson', new THREE.SphereGeometry(0.2, 20, 12), [gx, 0.38, gz], [0.15, 0, 0.08], [0.95, 1.1, 0.16]).add('crimson', new THREE.SphereGeometry(0.15, 20, 12), [gx + 0.02, 0.6, gz - 0.03], [0.15, 0, 0.08], [0.95, 0.9, 0.17]).box('wood', [0.05, 0.75, 0.025], [gx - 0.04, 1.0, gz - 0.1], [-0.15, 0, 0.08]).box('black', [0.08, 0.17, 0.02], [gx - 0.08, 1.43, gz - 0.165], [-0.15, 0, 0.08]).cyl('chrome', 0.02, 0.02, 0.02, [gx, 0.48, gz + 0.04], [1.57, 0, 0]);
  // desk with screen on the right
  k.box('wood', [0.7, 0.05, 1.7], [3.15, 0.74, -0.6]).box('steel', [0.6, 0.72, 0.04], [3.15, 0.36, -1.4]).box('steel', [0.6, 0.72, 0.04], [3.15, 0.36, 0.2]);
  k.box('black', [0.03, 0.46, 0.82], [3.3, 1.08, -0.6]).plane('screen', 0.78, 0.42, [3.28, 1.08, -0.6], [0, -Math.PI / 2, 0]).box('black', [0.2, 0.02, 0.2], [3.28, 0.775, -0.6]).box('black', [0.16, 0.02, 0.42], [2.98, 0.775, -0.6]);
  k.chair('leather', 'steel', [2.45, 0, -0.45], -Math.PI / 2 + 0.25);
  k.picture('black', 'poster2', 0.62, 0.86, [-W / 2 + 0.02, 1.75, -1.5], Math.PI / 2).picture('black', 'poster', 0.75, 0.75, [-W / 2 + 0.02, 1.8, -0.4], Math.PI / 2).picture('steel', 'poster', 0.8, 1.1, [W / 2 - 0.02, 1.75, 1.2], -Math.PI / 2);
  k.shelf('steel', [0.9, 1.7, 0.3], [-W / 2 + 0.22, 0, 0.9], 4, Math.PI / 2); for (let i = 0; i < 4; i++) k.books(['crimson', 'black', 'amp', 'wood'], [-W / 2 + 0.2, 0.03 + i * 0.42, 0.9], 0.75, 0.3, 0.2, Math.PI / 2);
  k.plant('black', 'leaf', [0.1, 0, -2.85], { len: 0.75, n: 16, w: 0.07, bend: 0.5, pot: 0.18, h: 0.36 });
  k.lamp('steel', 'neon2', [-3.25, 0, -2.75], 1.5, 0.12);
  k.floorLight('#ff2a48', 5, 4, [-1.9, 0.012, -1.6], 0.16); k.floorLight('#ff6a4a', 3, 3.4, [1.4, 0.012, -1.8], 0.12);
  k.finish();
  return { kit: k, lights: [point('#ff3a52', 2.6, [-1.95, 2.0, -2.2], 5), point('#ff9a6c', 2, [1.4, 1.9, -2.4], 6)],
    spots: [{ id: 'center', label: 'Centre', x: 0, z: 0.3, face: 0 }, { id: 'window', label: 'Window', x: 1.5, z: -2.1, face: 0.1 }, { id: 'desk', label: 'Desk', x: 2.1, z: 0.5, face: -0.3 }, { id: 'neon', label: 'Neon sign', x: -0.6, z: -1.6, face: 0.15 }] };
}

function noir(): Room {
  const k = new Kit();
  k.mat('floor', '#ffffff', { map: k.texture(512, paint.marble('#15161a', '#8b93a6'), [1, 1]), tile: 0.35, rough: 0.16 });
  k.mat('wall', '#1b1d22', { rough: 0.8 }); k.mat('panel', '#202329', { rough: 0.5 }); k.mat('silver', '#c9ced8', { metal: 1, rough: 0.22 }); k.mat('black', '#0e0f12', { rough: 0.3 });
  k.mat('velvet', '#2a2d35', { rough: 0.9 }); k.mat('cushion', '#343843', { rough: 0.95 }); k.mat('white', '#d9dce3', { rough: 0.8 });
  k.mat('city', '#ffffff', { glow: 0.95, map: k.texture(1024, paint.skyline(['#060913', '#1c2a4c'], ['#ffe2b0', '#cfe0ff', '#fff3d8', '#a9c4ff', '#ffc98a'], '#0b0f1a')) });
  k.mat('glass', '#9fb2cc', { opacity: 0.1, rough: 0.05, metal: 0.2 }); k.mat('art', '#ffffff', { map: k.texture(512, paint.abstract('#e7e8ec', ['#15161a', '#6f7685', '#aeb4c0', '#2b2e37'])) }); k.mat('rug', '#ffffff', { map: k.texture(512, paint.rug('#2b2e36', '#8b93a6', '#3a3e49', 1)), rough: 1 });
  k.mat('shade', '#ffe9c8', { glow: 1.05 }); k.mat('warm', '#ffdca8', { glow: 1.2 }); k.mat('smoke', '#3a4150', { opacity: 0.45, rough: 0.05, metal: 0.6 }); k.mat('marble', '#ffffff', { map: k.texture(256, paint.marble('#e8e9ec', '#767c8a'), [1, 1]), tile: 0.8, rough: 0.2 }); k.mat('leaf', '#26332b', { side: THREE.DoubleSide }); k.mat('curtain', '#23262e', { side: THREE.DoubleSide, rough: 0.95 });
  hull(k, 'floor', 'wall', 'silver', { win: [0, 1.62, 5.4, 2.66], left: 'panel', right: 'panel' });
  k.plane('city', 8.6, 5.2, [0, 1.75, BACK - 1.4]);
  k.plane('glass', 5.4, 2.66, [0, 1.62, BACK - 0.02]);
  for (const x of [-2.7, -0.9, 0.9, 2.7]) k.box('black', [0.05, 2.66, 0.07], [x, 1.62, BACK]);
  for (const y of [0.29, 2.95]) k.box('black', [5.4, 0.05, 0.07], [0, y, BACK]);
  k.curtain('curtain', 0.85, 2.95, [-3.1, 1.5, BACK + 0.12], 6, 0.05).curtain('curtain', 0.85, 2.95, [3.1, 1.5, BACK + 0.12], 6, 0.05).cyl('silver', 0.016, 0.016, 7, [0, 2.98, BACK + 0.12], [0, 0, Math.PI / 2]);
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) k.box('silver', [0.008, 2.8, 0.012], [s * (W / 2 - 0.004), 1.5, -2.6 + i * 1.1]);      // wall inlay
  k.plane('rug', 3.6, 2.6, [0, 0.006, -0.9], [-Math.PI / 2, 0, 0]);
  k.sofa('velvet', 'cushion', 'silver', [-2.55, 0, -0.7], 2.3, Math.PI / 2 - 0.12, { arm: 0.14, back: 0.4, seat: 0.4, radius: 0.09 });
  k.soft('white', [0.4, 0.34, 0.13], [-2.55, 0.64, -1.4], [-0.15, 1.45, 0.2], 0.06).soft('velvet', [0.44, 0.3, 0.13], [-2.62, 0.62, 0.05], [-0.15, 1.5, -0.1], 0.06);
  k.cyl('marble', 0.44, 0.44, 0.035, [-1.25, 0.4, -0.75], [0, 0, 0], 48).cyl('silver', 0.02, 0.2, 0.39, [-1.25, 0.195, -0.75]).torus('silver', 0.44, 0.008, [-1.25, 0.4, -0.75], [Math.PI / 2, 0, 0]);
  k.lathe('smoke', [[0, 0], [0.04, 0], [0.006, 0.02], [0.006, 0.1], [0.05, 0.16], [0.045, 0.22]], [-1.1, 0.418, -0.65]).lathe('black', [[0, 0], [0.05, 0], [0.07, 0.08], [0.03, 0.2], [0.04, 0.24]], [-1.38, 0.418, -0.85]);
  k.soft('velvet', [0.78, 0.2, 0.74], [2.45, 0.36, -1.7], [0, -0.75, 0], 0.08).soft('velvet', [0.78, 0.62, 0.16], [2.7, 0.62, -1.95], [-0.12, -0.75, 0], 0.08); for (const a of [0, 1.57, 3.14, 4.71]) k.cyl('silver', 0.012, 0.012, 0.28, [2.45 + Math.cos(a + 0.8) * 0.36, 0.14, -1.7 + Math.sin(a + 0.8) * 0.36], [0, 0, 0], 8);
  k.box('black', [0.42, 0.72, 2.3], [3.35, 0.36, 0.5]); for (let i = 0; i < 3; i++) k.box('silver', [0.01, 0.012, 0.5], [3.13, 0.42, -0.25 + i * 0.76]); k.box('marble', [0.46, 0.03, 2.36], [3.35, 0.735, 0.5]);
  k.lamp('silver', 'shade', [3.35, 0.75, -0.4], 0.5, 0.16, false).halo('#ffdca8', [3.35, 1.25, -0.4], 1.5, 0.35);
  k.lathe('smoke', [[0, 0], [0.07, 0], [0.09, 0.12], [0.04, 0.26], [0.055, 0.3]], [3.35, 0.75, 1.1]); for (let i = 0; i < 5; i++) k.tube('silver', [[3.35, 1.0, 1.1], [3.35 + Math.cos(i) * 0.06, 1.2, 1.1 + Math.sin(i) * 0.06], [3.35 + Math.cos(i * 1.3) * 0.2, 1.42, 1.1 + Math.sin(i * 1.3) * 0.2]], 0.004, false, 10).ball('white', 0.022, [3.35 + Math.cos(i * 1.3) * 0.2, 1.44, 1.1 + Math.sin(i * 1.3) * 0.2]);
  k.picture('silver', 'art', 1.5, 1.0, [W / 2 - 0.02, 1.75, 0.5], -Math.PI / 2, 0.02).picture('silver', 'art', 1.1, 1.4, [-W / 2 + 0.02, 1.7, -0.7], Math.PI / 2, 0.02);
  k.torus('silver', 0.5, 0.012, [0, 2.5, -0.9], [Math.PI / 2, 0, 0]).torus('warm', 0.49, 0.009, [0, 2.485, -0.9], [Math.PI / 2, 0, 0]).torus('silver', 0.3, 0.01, [0, 2.7, -0.9], [Math.PI / 2, 0, 0]).torus('warm', 0.29, 0.008, [0, 2.69, -0.9], [Math.PI / 2, 0, 0]).cyl('silver', 0.006, 0.006, 0.6, [0, 2.8, -0.9]).halo('#ffdca8', [0, 2.5, -0.9], 2.2, 0.22);
  k.lamp('silver', 'shade', [-3.2, 0, -2.45], 1.55, 0.2).halo('#ffdca8', [-3.2, 1.55, -2.45], 2.0, 0.4);
  k.plant('black', 'leaf', [3.1, 0, -2.6], { len: 1.0, n: 14, w: 0.16, pot: 0.2, h: 0.45, bend: 0.6 });
  k.floorLight('#8fa6d8', 6, 3.4, [0, 0.011, -1.7], 0.2); k.floorLight('#ffcf94', 2.6, 2.6, [-3, 0.012, -2.2], 0.2);
  k.finish();
  return { kit: k, lights: [point('#ffd9a0', 4.5, [-3.0, 1.6, -2.2], 5), point('#ffe2b4', 4, [0, 2.4, -0.9], 5.5)],
    spots: [{ id: 'center', label: 'Centre', x: 0.2, z: 0.3, face: 0 }, { id: 'window', label: 'Skyline', x: 0.6, z: -2.4, face: 0.1 }, { id: 'lounge', label: 'Lounge', x: -0.7, z: 0.35, face: 0.35 }, { id: 'console', label: 'Console', x: 2.3, z: 0.6, face: -0.4 }] };
}

function muse(): Room {
  const k = new Kit();
  k.mat('floor', '#ffffff', { map: k.texture(512, paint.wood('#96683f', 6), [1, 1]), tile: 0.55, rough: 0.5 });
  k.mat('wall', '#ffffff', { map: k.texture(256, paint.plaster('#dccbae', 0.03), [1, 1]), tile: 0.5, rough: 0.95 }); k.mat('trim', '#f3ead9', { rough: 0.7 }); k.mat('wood', '#ffffff', { map: k.texture(256, paint.wood('#7a5132', 4), [1, 1]), tile: 0.9, rough: 0.55 }); k.mat('walnut', '#5b3a24', { rough: 0.5 });
  k.mat('linen', '#d8c6a8', { rough: 0.98 }); k.mat('cushion', '#e2d3b8', { rough: 0.98 }); k.mat('terra', '#b0623c', { rough: 0.9 }); k.mat('olive', '#6d6a43', { rough: 0.95 }); k.mat('cream', '#f1e7d3', { rough: 0.95 }); k.mat('brass', '#b58b4a', { metal: 0.9, rough: 0.35 }); k.mat('leaf', '#5f7346', { side: THREE.DoubleSide, rough: 0.75 }); k.mat('clay', '#a5673f', { rough: 0.95 });
  k.mat('b1', '#6b3f2a'); k.mat('b2', '#8a6a44'); k.mat('b3', '#3f4a3a'); k.mat('b4', '#c9b48f'); k.mat('b5', '#7b2f2a');
  k.mat('sky', '#ffffff', { glow: 1.1, map: k.texture(512, paint.garden(['#fff4dc', '#f7e7bf'], ['#8ea165', '#a9b57c', '#6f8450', '#c3c58c'], ['#f2e3b0', '#e7c98a'])) }); k.mat('rug', '#ffffff', { map: k.texture(512, paint.rug('#b9895f', '#6b3f2a', '#e0cba6', 0)), rough: 1 });
  k.mat('art1', '#ffffff', { map: k.texture(256, paint.landscape('#ecd9b4', ['#b98d5a', '#8a6a44', '#5f6b42', '#4b4a30'])) }); k.mat('art2', '#ffffff', { map: k.texture(256, paint.abstract('#efe2c8', ['#8a4b2c', '#c08b52', '#5b5638', '#2f2a22'])) }); k.mat('art3', '#ffffff', { map: k.texture(256, paint.botanical('#f3e8d2', '#5b6440')) }); k.mat('canvas', '#ffffff', { map: k.texture(256, paint.abstract('#f6eddb', ['#c07a4a', '#d9b27a', '#7b7a50', '#a3543a'])) });
  k.mat('shade', '#fff0d0', { glow: 1.0 }); k.mat('curtain', '#f2e6cf', { side: THREE.DoubleSide, opacity: 0.92, rough: 1 });
  hull(k, 'floor', 'wall', 'trim', { win: [-1.2, 1.7, 2.9, 2.0], ceiling: 'trim' });
  k.plane('sky', 5.2, 3.6, [-1.2, 1.7, BACK - 1]);
  for (const x of [-2.65, -1.7, -0.7, 0.25]) k.box('trim', [0.05, 2.0, 0.08], [x, 1.7, BACK]); for (const y of [0.7, 1.4, 2.7]) k.box('trim', [2.9, 0.05, 0.08], [-1.2, y, BACK]);
  k.box('trim', [3.1, 0.05, 0.26], [-1.2, 0.68, BACK + 0.1]).curtain('curtain', 0.6, 2.4, [-2.95, 1.65, BACK + 0.14], 4, 0.045).curtain('curtain', 0.6, 2.4, [0.55, 1.65, BACK + 0.14], 4, 0.045).cyl('brass', 0.013, 0.013, 4.2, [-1.2, 2.88, BACK + 0.14], [0, 0, Math.PI / 2]);
  // bookcase wall
  k.shelf('wood', [2.1, 2.5, 0.32], [2.35, 0, BACK + 0.18], 6); for (let i = 0; i < 6; i++) { const y = 0.035 + i * 0.4125; if (i !== 3) k.books(['b1', 'b2', 'b3', 'b4', 'b5'], [2.35 - (i % 2 ? 0.2 : 0), y, BACK + 0.2], i % 2 ? 1.5 : 1.95, 0.32, 0.22); else { k.books(['b1', 'b4', 'b3'], [1.75, y, BACK + 0.2], 0.7, 0.3, 0.2); k.lathe('terra', [[0, 0], [0.07, 0], [0.1, 0.1], [0.04, 0.22], [0.06, 0.26]], [2.5, y, BACK + 0.2]); k.ball('brass', 0.08, [2.9, y + 0.1, BACK + 0.2]).cyl('brass', 0.05, 0.06, 0.02, [2.9, y + 0.01, BACK + 0.2]); } if (i % 2) k.lathe('cream', [[0, 0], [0.05, 0], [0.07, 0.09], [0.05, 0.18], [0.055, 0.2]], [3.2, y, BACK + 0.22]); }
  // easel
  for (const s of [-1, 1]) k.box('walnut', [0.035, 1.75, 0.03], [-2.6 + s * 0.26, 0.86, -1.25], [-0.16, 0.5, -s * 0.12]); k.box('walnut', [0.035, 1.7, 0.03], [-2.75, 0.82, -1.6], [0.28, 0.5, 0]).box('walnut', [0.75, 0.04, 0.07], [-2.57, 0.72, -1.2], [0, 0.5, 0]); k.box('cream', [0.78, 0.96, 0.03], [-2.6, 1.22, -1.28], [-0.16, 0.5, 0]).plane('canvas', 0.76, 0.94, [-2.588, 1.222, -1.258], [-0.16, 0.5, 0]);
  k.cyl('walnut', 0.17, 0.17, 0.04, [-2.0, 0.62, -0.75]); for (const a of [0, 2.1, 4.2]) k.cyl('walnut', 0.014, 0.018, 0.64, [-2.0 + Math.cos(a) * 0.1, 0.31, -0.75 + Math.sin(a) * 0.1], [Math.sin(a) * 0.18, 0, -Math.cos(a) * 0.18], 8);
  // long work table with brushes
  k.table('wood', 'walnut', [1.9, 0.76, 0.8], [2.2, 0, 0.1], Math.PI / 2, 0.05); for (let i = 0; i < 5; i++) k.box(['b4', 'cream', 'terra', 'olive', 'b2'][i]!, [0.3 - i * 0.02, 0.02, 0.22], [2.15, 0.77 + i * 0.02, 0.65], [0, 0.2 * i, 0]);
  k.lathe('clay', [[0, 0], [0.05, 0], [0.055, 0.12], [0.05, 0.12]], [2.3, 0.76, -0.45]); for (let i = 0; i < 7; i++) k.cyl(['walnut', 'brass', 'b1'][i % 3]!, 0.005, 0.006, 0.24, [2.3 + (k.rand() - 0.5) * 0.05, 0.9, -0.45 + (k.rand() - 0.5) * 0.05], [(k.rand() - 0.5) * 0.4, 0, (k.rand() - 0.5) * 0.4], 6); k.cyl('cream', 0.11, 0.07, 0.05, [2.2, 0.785, 0.0]); for (let i = 0; i < 4; i++) k.ball('terra', 0.042, [2.2 + Math.cos(i * 1.6) * 0.045, 0.83, Math.sin(i * 1.6) * 0.045]);
  k.chair('linen', 'walnut', [1.45, 0, 0.25], Math.PI / 2 + 0.3);
  k.sofa('linen', 'cushion', 'walnut', [-2.75, 0, 0.75], 1.7, Math.PI / 2, { arm: 0.15 }); k.soft('terra', [0.4, 0.34, 0.13], [-2.72, 0.66, 0.35], [-0.15, 1.5, 0.15], 0.06).soft('olive', [0.36, 0.3, 0.13], [-2.7, 0.64, 1.2], [-0.15, 1.6, -0.15], 0.06);
  k.plane('rug', 3.0, 2.2, [-0.5, 0.006, 0.0], [-Math.PI / 2, 0, 0]);
  k.picture('walnut', 'art1', 1.1, 0.75, [W / 2 - 0.02, 1.8, 0.1], -Math.PI / 2).picture('brass', 'art3', 0.5, 0.7, [W / 2 - 0.02, 1.8, 1.3], -Math.PI / 2).picture('walnut', 'art2', 0.8, 1.0, [-W / 2 + 0.02, 1.8, 0.7], Math.PI / 2).picture('brass', 'art3', 0.42, 0.56, [-W / 2 + 0.02, 1.8, -0.3], Math.PI / 2);
  k.plant('clay', 'leaf', [0.85, 0, -2.75], { len: 0.95, n: 18, w: 0.19, pot: 0.2, h: 0.38, bend: 0.85 }).plant('cream', 'leaf', [-1.9, 0.71, BACK + 0.12], { len: 0.24, n: 10, w: 0.07, pot: 0.07, h: 0.13 }).plant('clay', 'leaf', [-0.4, 0.71, BACK + 0.12], { len: 0.2, n: 12, w: 0.06, pot: 0.06, h: 0.11 });
  k.lamp('brass', 'shade', [-3.2, 0, 1.85], 1.5, 0.2).halo('#ffe2ac', [-3.2, 1.5, 1.85], 1.4, 0.25);
  // sun patches from the window
  for (let i = 0; i < 3; i++) k.floorLight('#ffdf9e', 1.1, 2.4, [-0.5 + i * 0.85, 0.013, -1.2], 0.42, -0.45);
  k.halo('#fff0c8', [-1.2, 1.9, BACK + 0.2], 3.6, 0.14);
  k.finish();
  return { kit: k, lights: [point('#ffe6ba', 2.6, [-1.2, 2.1, -2.0], 7)],
    spots: [{ id: 'center', label: 'Centre', x: 0.1, z: 0.4, face: 0 }, { id: 'window', label: 'Window', x: -0.6, z: -2.0, face: 0.1 }, { id: 'books', label: 'Bookcase', x: 1.6, z: -1.7, face: -0.15 }, { id: 'easel', label: 'Easel', x: -1.5, z: -1.0, face: 0.4 }] };
}

function bloom(): Room {
  const k = new Kit();
  k.mat('floor', '#ffffff', { map: k.texture(512, paint.wood('#a9855c', 6), [1, 1]), tile: 0.6, rough: 0.6 });
  k.mat('wall', '#ffffff', { map: k.texture(512, paint.wallpaper('#cfc0de', '#9377b4', 5), [1, 1]), tile: 0.55, rough: 0.95 }); k.mat('wall2', '#d6c8e3', { rough: 0.95 }); k.mat('trim', '#faf6ee', { rough: 0.7 }); k.mat('white', '#f6f0e6', { rough: 0.75 }); k.mat('wood', '#ffffff', { map: k.texture(256, paint.wood('#b08a60', 4), [1, 1]), tile: 0.9, rough: 0.6 });
  k.mat('lav', '#b79ad6', { rough: 0.98 }); k.mat('quilt', '#ffffff', { map: k.texture(256, paint.quilt('#cbb3e2', '#b49acf'), [1, 1]), tile: 1.1, rough: 1 }); k.mat('cream', '#f7efdf', { rough: 0.98 }); k.mat('sage', '#9db38c', { rough: 0.98 }); k.mat('green', '#6f9460', { side: THREE.DoubleSide, rough: 0.75 }); k.mat('green2', '#86a875', { side: THREE.DoubleSide, rough: 0.75 }); k.mat('pot', '#d9b89a', { rough: 0.95 }); k.mat('pot2', '#c9b4de', { rough: 0.8 }); k.mat('gold', '#c9a15e', { metal: 0.8, rough: 0.4 });
  k.mat('sky', '#ffffff', { glow: 1.05, map: k.texture(512, paint.garden(['#fdf3ff', '#e9f1dc'], ['#8fb07c', '#a8c48f', '#74986a', '#bcd0a2'], ['#b892dc', '#e6c6f2', '#fff0c8', '#d8a8e0'])) }); k.mat('curtain', '#f3e9fa', { side: THREE.DoubleSide, opacity: 0.88, rough: 1 }); k.mat('rug', '#ffffff', { map: k.texture(512, paint.rug('#efe4f6', '#b79ad6', '#dcc8ec', 1)), rough: 1 }); k.mat('bulb', '#ffe2a8', { glow: 1.5 }); k.mat('wire', '#8d7f6a'); k.mat('shade', '#ffe9cc', { glow: 1.05 }); k.mat('flower', '#e6b8e8', { rough: 0.9 }); k.mat('b1', '#b79ad6'); k.mat('b2', '#e9d9b8'); k.mat('b3', '#8fae84'); k.mat('b4', '#d8a8c0');
  k.mat('art1', '#ffffff', { map: k.texture(256, paint.botanical('#f8f1e2', '#8a70aa')) }); k.mat('art2', '#ffffff', { map: k.texture(256, paint.botanical('#efe6f6', '#5f8a58')) }); k.mat('art3', '#ffffff', { map: k.texture(256, paint.landscape('#f3e2f4', ['#cdb4e0', '#a9c39a', '#8bb07a'])) }); k.mat('screen', '#f4ecff', { glow: 0.8 });
  hull(k, 'floor', 'wall', 'trim', { win: [0.35, 1.7, 2.2, 1.7], left: 'wall2', right: 'wall2', ceiling: 'trim' });
  k.plane('sky', 4.2, 3.2, [0.35, 1.7, BACK - 0.9]);
  for (const x of [-0.75, 0.35, 1.45]) k.box('trim', [0.05, 1.7, 0.08], [x, 1.7, BACK]); for (const y of [0.85, 1.7, 2.55]) k.box('trim', [2.2, 0.045, 0.08], [0.35, y, BACK]); k.box('trim', [2.4, 0.04, 0.28], [0.35, 0.83, BACK + 0.12]);
  k.curtain('curtain', 0.75, 2.5, [-0.95, 1.55, BACK + 0.16], 5, 0.05).curtain('curtain', 0.75, 2.5, [1.65, 1.55, BACK + 0.16], 5, 0.05).cyl('gold', 0.013, 0.013, 3.4, [0.35, 2.83, BACK + 0.16], [0, 0, Math.PI / 2]);
  k.bed('white', 'cream', 'quilt', 'lav', [-2.35, 0, -1.95], 1.45, 2.05, 0, 1.0); k.soft('sage', [0.36, 0.3, 0.13], [-2.35, 0.66, -2.45], [-0.4, 0, 0.05], 0.06).soft('cream', [1.5, 0.05, 0.5], [-2.35, 0.565, -1.05], [0, 0.04, 0], 0.025);
  k.ball('cream', 0.09, [-1.95, 0.66, -1.7], [1, 0.95, 0.9]).ball('cream', 0.062, [-1.95, 0.79, -1.7]).ball('cream', 0.022, [-1.99, 0.85, -1.7]).ball('cream', 0.022, [-1.91, 0.85, -1.7]);      // a small soft toy
  k.box('white', [0.45, 0.48, 0.4], [-1.3, 0.24, -2.85]).box('gold', [0.1, 0.012, 0.01], [-1.3, 0.34, -2.645]).lamp('gold', 'shade', [-1.3, 0.48, -2.85], 0.42, 0.13, false).halo('#ffd9a0', [-1.3, 0.92, -2.8], 1.3, 0.4);
  // desk corner
  k.table('wood', 'white', [1.5, 0.74, 0.62], [2.75, 0, -2.75], 0); k.box('white', [0.42, 0.6, 0.5], [3.2, 0.4, -2.75]).box('screen', [0.42, 0.26, 0.012], [2.65, 0.92, -2.85], [-0.2, 0, 0]).box('white', [0.44, 0.012, 0.28], [2.65, 0.75, -2.7]); k.books(['b1', 'b2', 'b3', 'b4'], [3.15, 0.75, -2.88], 0.45, 0.2, 0.14); k.lathe('pot2', [[0, 0], [0.035, 0], [0.042, 0.1], [0.036, 0.1]], [2.2, 0.75, -2.8]); for (let i = 0; i < 5; i++) k.cyl(['b1', 'b3', 'b4'][i % 3]!, 0.005, 0.005, 0.17, [2.2 + (k.rand() - 0.5) * 0.03, 0.87, -2.8], [(k.rand() - 0.5) * 0.4, 0, (k.rand() - 0.5) * 0.4], 6);
  k.chair('lav', 'white', [2.6, 0, -2.0], Math.PI + 0.2);
  for (const [y, w] of [[1.65, 1.2], [2.1, 1.2]] as const) { k.box('wood', [0.2, 0.03, w], [W / 2 - 0.1, y, -1.1]); k.books(['b1', 'b2', 'b3', 'b4'], [W / 2 - 0.1, y + 0.015, -1.3], 0.55, 0.22, 0.15, -Math.PI / 2); } k.plant('pot', 'green', [W / 2 - 0.12, 1.66, -0.65], { len: 0.2, n: 10, w: 0.06, pot: 0.055, h: 0.1 }).plant('pot2', 'green2', [W / 2 - 0.12, 2.115, -0.7], { len: 0.18, n: 12, w: 0.05, pot: 0.05, h: 0.1, bend: 1.2 }).vine('green2', [[W / 2 - 0.1, 2.2, -0.7], [W / 2 - 0.22, 2.0, -0.6], [W / 2 - 0.2, 1.75, -0.5], [W / 2 - 0.24, 1.5, -0.55]], 20, 0.06);
  k.plant('pot', 'green', [2.0, 0, -2.75], { len: 0.85, n: 17, w: 0.19, pot: 0.17, h: 0.34 }).plant('pot2', 'green2', [3.2, 0, 0.6], { len: 0.9, n: 22, w: 0.1, pot: 0.2, h: 0.4, bend: 1 }).plant('pot', 'green', [-3.25, 0, -0.45], { len: 0.55, n: 14, w: 0.12, pot: 0.14, h: 0.26 }).plant('pot2', 'green', [-0.35, 0.85, BACK + 0.14], { len: 0.22, n: 10, w: 0.06, pot: 0.06, h: 0.11 }).plant('pot', 'green2', [1.0, 0.85, BACK + 0.14], { len: 0.2, n: 11, w: 0.05, pot: 0.055, h: 0.1 });
  for (let i = 0; i < 7; i++) k.ball('flower', 0.026, [0.35 + Math.cos(i * 0.9) * 0.06, 1.02 + Math.sin(i * 1.7) * 0.04, BACK + 0.14 + Math.sin(i * 0.9) * 0.05]); k.lathe('pot2', [[0, 0], [0.05, 0], [0.06, 0.1], [0.04, 0.13]], [0.35, 0.85, BACK + 0.14]);
  k.vine('green', [[-0.9, 2.85, BACK + 0.2], [-0.1, 2.68, BACK + 0.22], [0.7, 2.8, BACK + 0.2], [1.6, 2.66, BACK + 0.22], [1.9, 2.3, BACK + 0.2]], 56, 0.075);
  k.strings('wire', 'bulb', [[-3.5, 2.5, BACK + 0.1], [-2.7, 2.25, BACK + 0.12], [-1.9, 2.5, BACK + 0.1], [-1.2, 2.3, BACK + 0.12]], 14).strings('wire', 'bulb', [[-W / 2 + 0.06, 2.5, -2.6], [-W / 2 + 0.06, 2.25, -1.7], [-W / 2 + 0.06, 2.45, -0.8], [-W / 2 + 0.06, 2.2, 0.2]], 14); k.halo('#ffd79a', [-2.35, 2.35, BACK + 0.2], 2.6, 0.2);
  k.picture('wood', 'art1', 0.42, 0.56, [-2.75, 1.75, BACK + 0.02]).picture('gold', 'art3', 0.5, 0.5, [-2.05, 1.75, BACK + 0.02]).picture('wood', 'art2', 0.5, 0.68, [-W / 2 + 0.02, 1.7, -1.0], Math.PI / 2).picture('wood', 'art1', 0.5, 0.68, [-W / 2 + 0.02, 1.7, 0.3], Math.PI / 2).picture('gold', 'art2', 0.55, 0.75, [W / 2 - 0.02, 1.75, 0.8], -Math.PI / 2);
  k.plane('rug', 2.5, 2.5, [0.2, 0.006, 0.0], [-Math.PI / 2, 0, 0]); k.soft('sage', [0.62, 0.2, 0.62], [-1.5, 0.1, 0.35], [0, 0.4, 0], 0.1).soft('lav', [0.5, 0.18, 0.5], [2.1, 0.09, -0.9], [0, 0.2, 0], 0.09);
  for (let i = 0; i < 2; i++) k.floorLight('#ffe6bd', 1.0, 1.9, [0.0 + i * 0.95, 0.013, -1.6], 0.36, -0.2); k.floorLight('#ffcf98', 2, 2, [-1.3, 0.014, -2.3], 0.2);
  k.finish();
  return { kit: k, lights: [point('#ffd9a4', 2.2, [-1.3, 1.3, -2.2], 5), point('#fff0d8', 1.8, [0.35, 2.1, -2.2], 6)],
    spots: [{ id: 'center', label: 'Centre', x: 0.2, z: 0.35, face: 0 }, { id: 'window', label: 'Window', x: 0.5, z: -2.15, face: 0.05 }, { id: 'desk', label: 'Desk', x: 1.9, z: -1.2, face: -0.2 }, { id: 'bedside', label: 'Bedside', x: -1.1, z: -1.3, face: 0.25 }] };
}

function dream(): Room {
  const k = new Kit(), r = rng(3);
  k.mat('floor', '#ffffff', { map: k.texture(512, paint.marble('#f3e2de', '#d9aab2'), [1, 1]), tile: 0.3, rough: 0.3 });
  k.mat('wall', '#ffffff', { map: k.texture(256, paint.plaster('#f2dad8', 0.02), [1, 1]), tile: 0.4, rough: 0.95 }); k.mat('wall2', '#eccfd3', { rough: 0.95 }); k.mat('trim', '#fffaf6', { rough: 0.6 }); k.mat('ivory', '#fff6ec', { rough: 0.9 }); k.mat('blush', '#f1c4c8', { rough: 0.98 }); k.mat('rose', '#e7a6b2', { rough: 0.98 }); k.mat('lilac', '#dccdec', { rough: 0.98 }); k.mat('mint', '#cfe6da', { rough: 0.95 }); k.mat('gold', '#e0bd86', { metal: 0.75, rough: 0.35 }); k.mat('pearl', '#fff4ee', { rough: 0.2, metal: 0.1 }); k.mat('cloud', '#ffffff', { rough: 1, emissive: '#5a4347' });
  k.mat('sky', '#ffffff', { glow: 1.02, map: k.texture(1024, paint.clouds('#cfd6f4', '#f7d9e2', '#ffeede')) }); k.mat('sheer', '#fff3f3', { side: THREE.DoubleSide, opacity: 0.5, rough: 1 }); k.mat('curtain', '#f9d9dc', { side: THREE.DoubleSide, rough: 1 }); k.mat('rug', '#ffffff', { map: k.texture(512, paint.rug('#fff4ef', '#f1c4c8', '#f8dfe2', 1)), rough: 1 }); k.mat('glow', '#fff0d6', { glow: 1.25 }); k.mat('shade', '#ffeedd', { glow: 1.05 }); k.mat('wire', '#e7cfc2'); k.mat('leaf', '#b9cfae', { side: THREE.DoubleSide }); k.mat('art', '#ffffff', { map: k.texture(256, paint.clouds('#e9d9f2', '#fbdfe4', '#fff1e2')) }); k.mat('art2', '#ffffff', { map: k.texture(256, paint.abstract('#fff6ee', ['#f1c4c8', '#dccdec', '#e7b98a', '#cfe6da'])) });
  hull(k, 'floor', 'wall', 'trim', { win: [0.9, 1.6, 2.6, 2.5], left: 'wall2', right: 'wall2', ceiling: 'trim' });
  k.plane('sky', 6.4, 4.6, [0.9, 1.75, BACK - 1.2]);
  // arch
  const arch = new THREE.Shape(); arch.moveTo(-1.32, -1.28); arch.lineTo(1.32, -1.28); arch.lineTo(1.32, 1.3); arch.lineTo(-1.32, 1.3); arch.lineTo(-1.32, -1.28); const hole = new THREE.Path(); hole.moveTo(-1.18, -1.28); hole.lineTo(-1.18, 0.1); hole.absarc(0, 0.1, 1.18, Math.PI, 0, true); hole.lineTo(1.18, -1.28); hole.lineTo(-1.18, -1.28); arch.holes.push(hole); k.add('wall', new THREE.ExtrudeGeometry(arch, { depth: 0.08, bevelEnabled: false, curveSegments: 24 }), [0.9, 1.63, BACK - 0.02]);
  k.torus('trim', 1.18, 0.03, [0.9, 1.73, BACK + 0.06], [0, 0, 0], Math.PI).box('trim', [0.06, 1.4, 0.06], [-0.28, 1.04, BACK + 0.06]).box('trim', [0.06, 1.4, 0.06], [2.08, 1.04, BACK + 0.06]).box('trim', [0.03, 2.6, 0.04], [0.9, 1.6, BACK + 0.03]).box('trim', [2.36, 0.03, 0.04], [0.9, 1.73, BACK + 0.03]);
  k.curtain('curtain', 0.7, 2.75, [-0.62, 1.45, BACK + 0.2], 5, 0.055).curtain('curtain', 0.7, 2.75, [2.42, 1.45, BACK + 0.2], 5, 0.055).curtain('sheer', 1.0, 2.7, [0.0, 1.45, BACK + 0.14], 6, 0.035).curtain('sheer', 1.0, 2.7, [1.8, 1.45, BACK + 0.14], 6, 0.035).cyl('gold', 0.013, 0.013, 4.0, [0.9, 2.85, BACK + 0.2], [0, 0, Math.PI / 2]);
  // round canopy bed
  k.cyl('ivory', 1.05, 1.08, 0.26, [-2.25, 0.15, -1.85], [0, 0, 0], 56).cyl('blush', 1.0, 1.02, 0.2, [-2.25, 0.36, -1.85], [0, 0, 0], 56); k.add('ivory', new THREE.SphereGeometry(1.0, 40, 12, 0, 6.283, 0, 1.57), [-2.25, 0.44, -1.85], [0, 0, 0], [1, 0.12, 1]); k.add('rose', new THREE.CylinderGeometry(1.03, 1.04, 0.1, 56, 1, false, -1.1, 2.6), [-2.25, 0.47, -1.82]);
  for (const [x, z, c, a] of [[-2.65, -2.45, 'lilac', 0.3], [-2.2, -2.55, 'ivory', 0], [-1.8, -2.4, 'blush', -0.35], [-2.4, -2.2, 'mint', 0.15]] as const) k.soft(c, [0.44, 0.34, 0.15], [x, 0.7, z], [-0.35, a, 0], 0.075);
  k.torus('gold', 0.42, 0.014, [-2.25, 2.85, -1.95], [Math.PI / 2, 0, 0]); for (let i = 0; i < 4; i++) { const a = 2.2 + i * 0.95 * 0.9; k.curtain('sheer', 0.9, 2.45, [-2.25 - Math.cos(a) * 0.1 + (i - 1.5) * 0.52, 1.62, -2.72 + Math.abs(i - 1.5) * 0.28], 4, 0.05, (1.5 - i) * 0.42); }
  // lounge
  k.sofa('blush', 'ivory', 'gold', [2.55, 0, -0.35], 1.75, -Math.PI / 2 + 0.2, { arm: 0.22, radius: 0.1, back: 0.46 }); k.soft('lilac', [0.4, 0.34, 0.14], [2.6, 0.68, -0.85], [-0.1, -1.4, 0.15], 0.07).soft('mint', [0.34, 0.3, 0.13], [2.5, 0.66, 0.2], [-0.1, -1.3, -0.1], 0.06);
  k.cyl('pearl', 0.36, 0.36, 0.035, [1.45, 0.42, -0.45], [0, 0, 0], 40).cyl('gold', 0.02, 0.03, 0.4, [1.45, 0.2, -0.45]).cyl('gold', 0.2, 0.22, 0.02, [1.45, 0.01, -0.45]).lathe('lilac', [[0, 0], [0.05, 0], [0.07, 0.09], [0.035, 0.2], [0.05, 0.24]], [1.35, 0.44, -0.5]); for (let i = 0; i < 9; i++) { const a = i * 2.4; k.ball(i % 2 ? 'rose' : 'ivory', 0.034, [1.35 + Math.cos(a) * 0.08, 0.76 + Math.sin(i) * 0.05, -0.5 + Math.sin(a) * 0.08]); k.tube('leaf', [[1.35, 0.66, -0.5], [1.35 + Math.cos(a) * 0.08, 0.76 + Math.sin(i) * 0.05, -0.5 + Math.sin(a) * 0.08]], 0.003, false, 4); } k.cyl('ivory', 0.035, 0.026, 0.06, [1.6, 0.47, -0.35]);
  k.table('ivory', 'gold', [0.42, 1.0, 0.95], [3.3, 0, -2.35], 0); k.torus('gold', 0.3, 0.016, [W / 2 - 0.05, 1.5, -2.35], [0, Math.PI / 2, 0]).add('pearl', new THREE.CircleGeometry(0.29, 40), [W / 2 - 0.06, 1.5, -2.35], [0, -Math.PI / 2, 0]).lamp('gold', 'shade', [3.3, 1.0, -2.7], 0.32, 0.1, false).halo('#ffdcc4', [3.3, 1.34, -2.7], 1.1, 0.4);
  k.plane('rug', 3.0, 3.0, [0.4, 0.006, 0.1], [-Math.PI / 2, 0, 0]); k.soft('lilac', [0.6, 0.26, 0.6], [-0.95, 0.13, -0.75], [0, 0.3, 0], 0.13).soft('mint', [0.46, 0.2, 0.46], [-1.5, 0.1, 0.1], [0, 0, 0], 0.1);
  k.strings('wire', 'glow', [[-3.5, 2.8, -2.4], [-2.9, 2.5, -1.2], [-3.4, 2.75, 0.2], [-3.1, 2.5, 1.4]], 16).strings('wire', 'glow', [[-0.6, 2.95, BACK + 0.1], [0.2, 2.82, BACK + 0.1], [0.9, 2.95, BACK + 0.1], [1.7, 2.82, BACK + 0.1], [2.4, 2.95, BACK + 0.1]], 18);
  k.picture('gold', 'art', 0.8, 0.6, [-W / 2 + 0.02, 1.7, 0.1], Math.PI / 2, 0.02).picture('gold', 'art2', 0.7, 0.9, [W / 2 - 0.02, 1.75, 0.9], -Math.PI / 2, 0.02); k.plant('ivory', 'leaf', [2.95, 0, 1.0], { len: 0.8, n: 18, w: 0.1, pot: 0.18, h: 0.36, bend: 1 });
  k.floorLight('#ffd9d0', 3.6, 3.0, [0.7, 0.012, -1.5], 0.26); k.halo('#ffe9e2', [0.9, 1.8, BACK + 0.25], 3.4, 0.1);
  k.finish();
  // slowly floating clouds and stars
  const float: { o: THREE.Object3D; y: number; p: number; a: number }[] = [], cg = new THREE.SphereGeometry(0.16, 14, 10), cm = new THREE.MeshStandardMaterial({ color: '#fffafa', roughness: 1, emissive: '#6a5256' });
  for (let i = 0; i < 5; i++) { const c = new THREE.Group(); for (let j = 0; j < 5; j++) { const b = new THREE.Mesh(cg, cm); b.position.set((j - 2) * 0.13, Math.sin(j * 1.9) * 0.05, (r() - 0.5) * 0.1); b.scale.setScalar(0.7 + 0.5 * Math.sin((j + 0.7) * 0.62)); c.add(b); } const p: V3[] = [[-0.9, 2.45, -2.2], [2.7, 2.5, -1.7], [1.6, 2.75, -0.7], [-2.9, 2.3, 0.6], [0.4, 2.85, -1.6]]; c.position.set(...p[i]!); c.scale.setScalar(0.75 + 0.35 * r()); k.group.add(c); float.push({ o: c, y: c.position.y, p: r() * 6, a: 0.05 }); }
  const sg = new THREE.OctahedronGeometry(0.05), sm = new THREE.MeshBasicMaterial({ color: '#ffe6bd', toneMapped: false });
  for (let i = 0; i < 12; i++) { const s = new THREE.Mesh(sg, sm); s.position.set((r() - 0.5) * 6, 1.9 + r() * 1.0, -2.6 + r() * 2.6); s.scale.set(0.5, 0.9, 0.5); k.group.add(s); float.push({ o: s, y: s.position.y, p: r() * 6, a: 0.09 }); }
  return { kit: k, lights: [point('#ffd9cf', 2, [0.9, 2.2, -2.0], 6.5), point('#ffe6d2', 2.5, [-2.3, 2.2, -1.4], 5)], tick: (t) => { for (const f of float) { f.o.position.y = f.y + Math.sin(t * 0.5 + f.p) * f.a; f.o.rotation.y = Math.sin(t * 0.2 + f.p) * 0.4; } },
    spots: [{ id: 'center', label: 'Centre', x: 0.35, z: 0.45, face: 0 }, { id: 'window', label: 'Window', x: 0.9, z: -2.1, face: 0 }, { id: 'lounge', label: 'Lounge', x: 1.4, z: 0.4, face: -0.25 }, { id: 'bed', label: 'Canopy', x: -0.7, z: -1.6, face: 0.3 }] };
}
export const ROOMS: Record<ThemeId, () => Room> = { rebel, noir, muse, bloom, dream };
