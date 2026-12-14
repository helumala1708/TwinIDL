/**
 * The two-layer face model (docs/AVATAR_ENGINE.md).
 *
 *   identity   -> baked once into base vertex positions, then frozen
 *   expression -> per-frame weights over morph targets
 *
 * Their key spaces are disjoint, so neither layer can write to the other.
 */
import expressionRegistry from '../../../contracts/avatar/expression-controls.json' with { type: 'json' };
import identityRegistry from '../../../contracts/avatar/identity-controls.json' with { type: 'json' };

export type IdentityValues = Readonly<Record<string, number>>;
export type ExpressionWeights = Readonly<Record<string, number>>;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const IDENTITY_KEYS: ReadonlySet<string> = new Set(identityRegistry.controls.map((c) => c.key));
/** Controls callers may drive. Static shapes, aliases and correctives are excluded. */
export const EXPRESSION_KEYS: ReadonlySet<string> = new Set(
  expressionRegistry.controls.filter((c) => c.role === 'expression' || c.role === 'gaze').map((c) => c.name));

function finite(key: string, v: number) {
  if (!Number.isFinite(v)) throw new RangeError(`${key} is not a finite number`);
  return v;
}

/** Photo-fit values plus the user's own refinements, so a refit never loses manual edits. */
export function resolveIdentity(fit: IdentityValues, userOffsets: IdentityValues = {}): IdentityValues {
  const out: Record<string, number> = {};
  for (const key of new Set([...Object.keys(fit), ...Object.keys(userOffsets)])) {
    if (!IDENTITY_KEYS.has(key)) throw new RangeError(`not an identity control: ${key}`);
    out[key] = clamp(finite(key, fit[key] ?? 0) + finite(key, userOffsets[key] ?? 0), -1, 1);
  }
  return Object.freeze(out);
}

/** Final morph weights for one frame, including the derived blink correctives. */
export function resolveExpression(input: ExpressionWeights): ExpressionWeights {
  const out: Record<string, number> = {};
  for (const [key, v] of Object.entries(input)) {
    if (!EXPRESSION_KEYS.has(key)) throw new RangeError(`not a drivable expression control: ${key}`);
    out[key] = clamp(finite(key, v), 0, 1);
  }
  for (const side of ['Left', 'Right']) {
    const w = out[`X_Blink${side}`];
    if (w !== undefined) out[`X_Blink${side}Mid`] = 4 * w * (1 - w); // lid rides over the eyeball (same rule as approved H5)
  }
  // The approved eyeballs poke through closed lids when they look sideways, so gaze fades out as the lids close.
  const shut = Math.max(out['X_BlinkLeft'] ?? 0, out['X_BlinkRight'] ?? 0);
  for (const g of ['X_LookLeft', 'X_LookRight']) if (out[g] !== undefined) out[g] *= (1 - shut) ** 2;
  return Object.freeze(out);
}
