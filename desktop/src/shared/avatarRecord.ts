/** Everything that makes an avatar, as plain data. No photograph, and no field a theme could change. */
export const BASES = ['feminine', 'masculine'] as const;
export type Base = (typeof BASES)[number];
export interface AvatarRecord {
  schemaVersion: 1;
  provider: string;
  base: Base;
  identity: { weights: Record<string, number>; residual: number[] | null };
  body: Record<string, number>;
  materials: Record<string, unknown>;
  /** How the body moves. Left out: as the base suggests. */
  movement?: Base;
  hair: Record<string, unknown>;
  outfit: Record<string, { id: string; colors?: Record<string, string> }>;
}
const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const numMap = (v: unknown, lim: number) => !!v && typeof v === 'object' && Object.entries(v).every(([k, x]) => /^[a-zA-Z.]{1,40}$/.test(k) && isNum(x) && Math.abs(x as number) <= lim);
/** Guards everything that is stored or comes from another process. */
export function isAvatarRecord(v: unknown): v is AvatarRecord {
  const r = v as AvatarRecord;
  if (!r || typeof r !== 'object' || r.schemaVersion !== 1 || typeof r.provider !== 'string' || !BASES.includes(r.base)) return false;
  if (r.movement !== undefined && !BASES.includes(r.movement)) return false;
  if (!r.identity || !numMap(r.identity.weights, 1.5) || !(r.identity.residual === null || (Array.isArray(r.identity.residual) && r.identity.residual.length < 20000 && r.identity.residual.every(isNum)))) return false;
  if (!numMap(r.body, 1) || !r.materials || typeof r.materials !== 'object' || !r.hair || typeof r.hair !== 'object' || !r.outfit || typeof r.outfit !== 'object') return false;
  return Object.entries(r.outfit).every(([s, i]) => /^[a-z]{2,12}$/.test(s) && !!i && /^[a-z0-9-]{1,48}$/.test(i.id) && (i.colors === undefined || Object.values(i.colors).every((c) => /^#[0-9a-f]{6}$/i.test(c)))) && JSON.stringify(r).length < 600_000;
}
export const emptyRecord = (base: Base): AvatarRecord => ({ schemaVersion: 1, provider: 'procedural', base, identity: { weights: {}, residual: null }, body: {}, materials: {}, hair: {}, outfit: {} });

/** The approved Kannamma (H5). See docs/PRODUCT_REFINEMENT.md for how it was identified. */
export const APPROVED_SHA256 = '907538f125f114afcf84f9c8ed8c1fcc6e242b564eca27b1488ef2a6f0d20a11';
export const ORIGINAL = 'kannamma';
export const originalRecord = (): AvatarRecord => ({ ...emptyRecord('feminine'), provider: ORIGINAL });
export const isOriginal = (r: AvatarRecord | null | undefined) => r?.provider === ORIGINAL;
/** Someone without a saved companion has the original Kannamma. A saved companion is never replaced by her. */
export const companionOf = (r: AvatarRecord | null): AvatarRecord => r ?? originalRecord();
export const defaultRecord = (b: Base): AvatarRecord => b === 'feminine' ? originalRecord() : masculineRecord();
/** Where a masculine companion without a photograph starts. Plain settings: every one can be changed, and a photograph replaces the face entirely. */
export const masculineRecord = (): AvatarRecord => ({ ...emptyRecord('masculine'),
  identity: { weights: { 'face.width': -0.2, 'face.length': 0.1, 'jaw.width': -0.3, 'cheek.bones': 0.35, 'cheek.volume': -0.3, 'chin.width': -0.15, 'eye.size': 0.3, 'eye.openness': 0.05, 'nose.width': -0.25, 'nose.tipWidth': -0.2, 'lip.upper': -0.3, 'lip.lower': -0.35, 'mouth.corners': 0.1, 'mouth.width': -0.15, 'brow.thickness': 0.45, 'brow.height': -0.4, 'brow.arch': -0.3, 'jaw.shape': -0.1 }, residual: null },
  materials: { skin: [0.5, 0.285, 0.185], lips: [0.36, 0.165, 0.13], iris: [0.085, 0.04, 0.018], brow: [0.012, 0.0075, 0.0055], lash: [0.006, 0.004, 0.0035], flush: 0.3 },
  hair: { style: 'textured-waves' },
  outfit: { top: { id: 'noir-shirt' }, bottom: { id: 'muse-trousers' }, footwear: { id: 'basic-sneakers' }, wrist: { id: 'muse-watch' } },
});
