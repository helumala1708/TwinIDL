import * as THREE from 'three';
import type { Rect } from '../shared/types';
import type { CompanionCharacter } from './character/types';
import type { Stage } from './stage';

const top = new THREE.Vector3(), foot = new THREE.Vector3();

/** Her clickable area in window px: a column from the top of her head to her feet. */
export function bodyHitRect(ch: CompanionCharacter, stage: Stage, x: number): Rect {
  const t = stage.toScreen(ch.headTop(top)), f = stage.toScreen(foot.set(x, ch.object3d.position.y, 0));
  const h = Math.max(0, f.y - t.y), w = h * (ch.hasOwnShadow ? 0.4 : 0.32);
  return { x: f.x - w / 2, y: t.y, w, h };
}
