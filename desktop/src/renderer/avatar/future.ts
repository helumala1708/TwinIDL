import type * as THREE from 'three';
import type { Base } from '../../shared/avatarRecord';
import type { CompanionAvatar } from './provider';

/**
 * RESERVED for phases 13 and 14. Interfaces only: nothing here is implemented or called.
 *   photograph -> personalized 3D model -> internal GLB storage -> compatibility engine -> companion
 * A finished pipeline registers itself with registerAvatarProvider(); rooms, reactions, wardrobe pages and the desktop companion
 * only know CompanionAvatar (provider.ts), so none of them depends on one particular mesh.
 */
export interface GlbImporter { import(file: ArrayBuffer): Promise<{ scene: THREE.Group; clips: THREE.AnimationClip[] }> }
export interface GlbExporter { export(avatar: CompanionAvatar): Promise<ArrayBuffer> }
/** Per user, like every other document; the file never leaves the computer. */
export interface AvatarAssetStore { put(id: string, glb: ArrayBuffer): Promise<void>; get(id: string): Promise<ArrayBuffer | null>; remove(id: string): Promise<void> }
export interface SkeletonRetargeter { retarget(source: THREE.Skeleton, target: THREE.Skeleton, clips: THREE.AnimationClip[]): THREE.AnimationClip[] }
/** Maps another model's face shapes onto the names in contracts/avatar/expression-controls.json. */
export interface ExpressionAdapter { adapt(scene: THREE.Group): { set(weights: Readonly<Record<string, number>>): void; missing: string[] } }
export interface CollisionConfig { skirts: string[]; torso: string[]; capsules: { from: string; to: string; radius: number }[]; hair: 'procedural' | 'mesh' | 'none' }
export interface CompatibilityEngine { adapt(glb: ArrayBuffer, base: Base, collision: CollisionConfig): Promise<CompanionAvatar> }
