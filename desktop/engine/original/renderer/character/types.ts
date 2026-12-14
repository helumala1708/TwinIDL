import type * as THREE from 'three';

/** Every body animation she knows. Each character maps these to its own clip names. */
export const ANIM_NAMES = [
  'idle', 'walk', 'sadWalk', 'lookAround', 'wave', 'talk', 'talk1', 'argue', 'secret',
  'sadIdle', 'surprised', 'yell', 'react', 'jump', 'dance',
  // extra clips in the built GLB (desktop/tools/build-character.mjs)
  'argue2', 'hipHop', 'breakdance', 'charge', 'turnLeft', 'walkBack',
] as const;
export type AnimName = (typeof ANIM_NAMES)[number];

export const MOODS = ['neutral', 'happy', 'sad', 'shocked', 'stern', 'encouraging', 'sleeping'] as const;
export type Mood = (typeof MOODS)[number];

export interface PlayOptions {
  /** Play once and resolve when it ends (else loop and resolve immediately). */
  once?: boolean;
  /** Cross-fade seconds (default 0.3). */
  fade?: number;
  /** Restart a looping clip from frame 0 even if it is already playing. */
  restart?: boolean;
}

/** The one interface the rest of the app uses, whichever model (VRM or GLB) is loaded. */
export interface CompanionCharacter {
  load(): Promise<void>;
  play(anim: AnimName, opts?: PlayOptions): Promise<void>;
  setMood(mood: Mood): void;
  setTalking(on: boolean, level?: number): void;
  lookAt(screenPoint: { x: number; y: number } | null): void;
  setFacing(yaw: number): void;
  update(dt: number): void;
  /** Forget hair/cloth momentum (after a teleport or a snapped pose). */
  resetPhysics(): void;
  readonly object3d: THREE.Object3D;
  /** Clip names this model actually has, for the viewer. */
  readonly available: AnimName[];
  /** Length of a clip in seconds (0 if missing). */
  duration(anim: AnimName): number;
  /** Model height in metres in its rest pose. */
  readonly height: number;
  /** True when the character draws its own shadow (the stage then hides its 3D one). */
  readonly hasOwnShadow?: boolean;
  /** World position of the top of her head (for the bubble and hit box). */
  headTop(target: THREE.Vector3): THREE.Vector3;
}
