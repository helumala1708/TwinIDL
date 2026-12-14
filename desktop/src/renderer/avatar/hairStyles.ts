/** Hairstyle assets are parameters, not meshes: each is grown from the person's own scalp (see hair.ts). */
export interface HairSpec {
  style: string;
  end: 'ear' | 'jaw' | 'shoulder' | 'chest' | 'waist';
  lengthScale: number;       // fine adjustment of the length
  kind: 'loose' | 'coily' | 'ponytail' | 'bun' | 'crop' | 'tousled';
  top: number; sides: number;  // crop: hair length on top and at the sides, metres
  comb: number;              // crop: -1 forward .. 0 to the side .. 1 back
  quiff: number;             // crop: how far the front stands up
  wave: number;              // sideways amplitude, metres
  curl: number;              // helix radius, metres
  frequency: number;         // waves per metre
  volume: number;            // how far hair lifts from the scalp, metres
  volumeScale: number;       // the person's own volume, 1 = the style's default
  density: number;           // number of locks, 1 = default
  lockWidth: number;         // metres
  part: number;              // -1 wearer's left .. 0 centre .. 1 right
  fringe: number;            // 0 none .. 1 full
  hairline: number;          // -1 lower .. 1 higher
  root: [number, number, number]; color: [number, number, number]; highlight: [number, number, number]; highlightAmount: number;
}
type Shape = Omit<HairSpec, 'root' | 'color' | 'highlight' | 'highlightAmount' | 'style' | 'hairline'>;
const loose: Shape = { end: 'shoulder', lengthScale: 1, kind: 'loose', wave: 0, curl: 0, frequency: 10, volume: 0.011, volumeScale: 1, density: 1, lockWidth: 0.0135, part: 0.25, fringe: 0, top: 0.05, sides: 0.012, comb: 0, quiff: 0 };
const crop: Shape = { ...loose, kind: 'crop', end: 'ear', volume: 0.006, lockWidth: 0.009, density: 1, part: 0.5 };
export const HAIR_STYLES: Record<string, { label: string; shape: Shape }> = {
  'short-straight': { label: 'Short straight', shape: { ...loose, end: 'ear', volume: 0.013, part: 0.45 } },
  'shoulder-straight': { label: 'Shoulder straight', shape: { ...loose, volume: 0.009 } },
  'long-straight': { label: 'Long straight', shape: { ...loose, end: 'waist', volume: 0.009, part: 0 } },
  'short-wavy': { label: 'Short wavy', shape: { ...loose, end: 'jaw', wave: 0.0085, frequency: 12, volume: 0.016, part: 0.4 } },
  'shoulder-wavy': { label: 'Shoulder wavy', shape: { ...loose, wave: 0.0115, frequency: 9.5, volume: 0.015 } },
  'long-wavy': { label: 'Long wavy', shape: { ...loose, end: 'chest', wave: 0.0135, frequency: 8.5, volume: 0.016, part: 0.15 } },
  'short-curly': { label: 'Short curly', shape: { ...loose, end: 'jaw', curl: 0.0095, frequency: 19, volume: 0.024, lockWidth: 0.0115, density: 0.95, part: 0.35 } },
  'long-curly': { label: 'Long curly', shape: { ...loose, end: 'chest', curl: 0.012, frequency: 12.5, volume: 0.022, lockWidth: 0.0125, density: 0.9, part: 0.15 } },
  coily: { label: 'Coily', shape: { ...loose, kind: 'coily', end: 'ear', curl: 0.0052, frequency: 40, volume: 0.046, lockWidth: 0.0105, density: 1.5, part: 0 } },
  ponytail: { label: 'Ponytail', shape: { ...loose, kind: 'ponytail', end: 'chest', wave: 0.005, frequency: 8, volume: 0.006, part: 0 } },
  bun: { label: 'Bun', shape: { ...loose, kind: 'bun', end: 'ear', volume: 0.006, part: 0 } },
  'shoulder-bangs': { label: 'Shoulder with bangs', shape: { ...loose, fringe: 1, part: 0, volume: 0.011 } },
  'long-wavy-bangs': { label: 'Long wavy with bangs', shape: { ...loose, end: 'chest', wave: 0.012, frequency: 8.5, volume: 0.014, fringe: 1, part: 0 } },
  buzz: { label: 'Buzz cut', shape: { ...crop, top: 0.007, sides: 0.005, density: 1.5, lockWidth: 0.008 } },
  crop: { label: 'Textured crop', shape: { ...crop, top: 0.038, sides: 0.011, comb: -0.8, wave: 0.0015, frequency: 30 } },
  'side-part': { label: 'Side part', shape: { ...crop, top: 0.07, sides: 0.02, comb: 0, part: 0.75, volume: 0.011, quiff: 0.35 } },
  quiff: { label: 'Quiff', shape: { ...crop, top: 0.075, sides: 0.012, comb: 0.7, volume: 0.02, quiff: 1 } },
  'slick-back': { label: 'Slicked back', shape: { ...crop, top: 0.115, sides: 0.045, comb: 1, volume: 0.007, quiff: 0.15 } },
  'curly-top': { label: 'Curly top', shape: { ...crop, top: 0.06, sides: 0.016, comb: -0.3, curl: 0.0048, frequency: 34, volume: 0.02 } },
  'textured-waves': { label: 'Textured waves', shape: { ...crop, kind: 'tousled', top: 0.105, sides: 0.026, comb: 0.15, part: 0.75, volume: 0.027, quiff: 0.5, wave: 0.0022, frequency: 13, lockWidth: 0.0082, density: 1 } },
  'short-bangs': { label: 'Bob with bangs', shape: { ...loose, end: 'jaw', fringe: 1, part: 0, volume: 0.011 } },
};
export const DEFAULT_HAIR: HairSpec = { style: 'shoulder-wavy', ...HAIR_STYLES['shoulder-wavy']!.shape, hairline: 0, root: [0.02, 0.011, 0.008], color: [0.035, 0.018, 0.012], highlight: [0.11, 0.055, 0.03], highlightAmount: 0.35 };
const DARK: Partial<HairSpec> = { root: [0.006, 0.004, 0.003], color: [0.017, 0.0095, 0.0065], highlight: [0.06, 0.034, 0.021], highlightAmount: 0.3 };
export function hairFromStyle(style: string, over: Partial<HairSpec> = {}): HairSpec {
  const s = HAIR_STYLES[style];
  if (!s) throw new RangeError(`unknown hairstyle: ${style}`);
  return { ...DEFAULT_HAIR, ...s.shape, ...(s.shape.kind === 'tousled' ? DARK : {}), style, ...over };
}
