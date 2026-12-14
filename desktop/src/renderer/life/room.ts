import * as THREE from 'three';
import type { Rect } from '../../../engine/original/shared/types';

/** A room in the shape of the original Stage, so the original Director can play in it. The room draws itself; nothing here renders. */
export class RoomStage {
  worldW = 4.6; readonly shadow = { position: { x: 0 } }; readonly renderer: { domElement: HTMLCanvasElement };
  constructor(private camera: THREE.PerspectiveCamera, canvas: HTMLCanvasElement) { this.renderer = { domElement: canvas }; }
  worldX(f: number) { return (f - 0.5) * this.worldW; }
  toScreen(v: THREE.Vector3) { const p = v.clone().project(this.camera), c = this.renderer.domElement; return { x: (p.x * 0.5 + 0.5) * c.clientWidth, y: (-p.y * 0.5 + 0.5) * c.clientHeight }; }
  start() { /* the room is already drawing */ }
  stop() { /* the room goes on without her */ }
}
export type { Rect };
