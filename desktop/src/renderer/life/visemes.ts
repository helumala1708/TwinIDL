/** Mouth shapes for speech; values are weights at full loudness. */
export const VISEMES: Record<string, Record<string, number>> = {
  rest: {}, aa: { X_JawOpen: 0.62 }, ee: { X_MouthWide: 0.75, X_JawOpen: 0.16 }, ih: { X_MouthWide: 0.35, X_JawOpen: 0.26 }, oh: { X_LipFunnel: 0.55, X_JawOpen: 0.34 }, oo: { X_LipPucker: 0.6, X_JawOpen: 0.12 },
  mbp: { X_LipPress: 0.9 }, fv: { X_LowerLipTuck: 0.8, X_UpperLipRaise: 0.2 }, th: { X_JawOpen: 0.18, X_MouthWide: 0.2 }, l: { X_JawOpen: 0.28 }, s: { X_MouthWide: 0.4, X_UpperLipRaise: 0.25, X_LowerLipDepress: 0.2 }, r: { X_LipFunnel: 0.35, X_JawOpen: 0.12 },
};
