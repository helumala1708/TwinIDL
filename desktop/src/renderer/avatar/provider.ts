import type * as THREE from 'three';
import type { AvatarRecord, Base } from '../../shared/avatarRecord';
import type { CatalogueItem, Outfit } from './wardrobe';

/**
 * The only avatar surface the rest of the app may use. It makes bodies only. What they do is the original Director's business:
 * life/character.ts wraps every body in the original CompanionCharacter. Kannamma herself is not made here; she is the original's own GlbCharacter.
 */
export interface CompanionAvatar {
  readonly base: Base;
  /** True only for the original Kannamma, who keeps her approved light. */
  readonly original?: boolean;
  readonly object3d: THREE.Object3D;
  readonly capabilities: { identityEdit: boolean; bodyEdit: boolean; hairEdit: boolean; wardrobe: boolean; expressions: boolean; clips: boolean };
  readonly clipNames: string[];
  clipLength(name: string): number;
  play(name: string | null, fade?: number): void;
  tick(dt: number): void;
  setExpression(weights: Readonly<Record<string, number>>): void;
  apply(record: AvatarRecord): Promise<void>;
  setOutfit(outfit: Outfit): Promise<void>;
  catalogue(): Promise<CatalogueItem[]>;
  /** Changes if and only if the person's shape changes. Used to prove that themes never touch identity. */
  fingerprint(): string;
  dispose(): void;
}
export interface AvatarProvider { readonly id: string; create(base: Base, lite?: boolean, worn?: Set<string>): Promise<CompanionAvatar> }

const providers = new Map<string, AvatarProvider>();
export const registerAvatarProvider = (p: AvatarProvider) => { providers.set(p.id, p); };
export async function createAvatar(record: AvatarRecord, lite = false): Promise<CompanionAvatar> {
  const p = providers.get(record.provider);
  if (!p) throw new Error(`no avatar provider: ${record.provider}`);
  const worn = lite && Object.keys(record.outfit).length ? new Set((await import('./wardrobe')).CLASSIC.filter((c) => Object.values(record.outfit).some((o) => o.id === c.id)).flatMap((c) => c.meshes!)) : undefined;
  const a = await p.create(record.base, lite, worn);
  await a.apply(record);
  return a;
}
registerAvatarProvider({ id: 'procedural', create: async (base, lite, worn) => (await import('./person')).Person.create(base, lite, worn ?? null) });
