import type { Mood } from './types';

/** Face parameters for the painted (Path B) face. */
export interface FaceParams {
  eye: number;     // eye openness, 1 normal, >1 wide, ~0 closed
  happy: number;   // 1 = closed happy-arc eyes
  smile: number;   // -1 frown … 1 big smile
  browIn: number;  // 1 sad (inner brows up), negative = stern
  browUp: number;  // surprise
  mouth: number;   // mouth open 0..1
  tear: number;    // 0..1
}

const BASE: Record<Mood, FaceParams> = {
  neutral:     { eye: 1,    happy: 0, smile: 0.5,  browIn: 0,    browUp: 0,   mouth: 0,    tear: 0 },
  happy:       { eye: 1,    happy: 1, smile: 1,    browIn: 0,    browUp: 0.3, mouth: 0.25, tear: 0 },
  sad:         { eye: 0.62, happy: 0, smile: -1,   browIn: 1,    browUp: 0,   mouth: 0,    tear: 1 },
  shocked:     { eye: 1.25, happy: 0, smile: -0.3, browIn: 0,    browUp: 1,   mouth: 0.7,  tear: 0 },
  stern:       { eye: 0.85, happy: 0, smile: -0.2, browIn: -0.6, browUp: 0,   mouth: 0,    tear: 0 },
  encouraging: { eye: 1.05, happy: 0, smile: 0.85, browIn: 0,    browUp: 0.2, mouth: 0.1,  tear: 0 },
  sleeping:    { eye: 0.03, happy: 0, smile: 0.3,  browIn: 0,    browUp: 0,   mouth: 0,    tear: 0 },
};

export function faceTargets(mood: Mood): FaceParams { return BASE[mood]; }

/**
 * Blends the face toward the mood (~250 ms), blinks every 2–5.5 s for 0.12 s
 * (never during the closed-eye happy smile or asleep), and flaps the mouth while talking.
 */
export class MoodFace {
  private cur: FaceParams = { ...BASE.neutral };
  private nextBlink = 2;

  step(dt: number, t: number, target: FaceParams, talking: boolean, level: number): FaceParams {
    if (t > this.nextBlink + 0.12) this.nextBlink = t + 2 + Math.random() * 3.5;
    const canBlink = target.happy < 0.5 && target.eye > 0.2;
    const blinking = canBlink && t > this.nextBlink && t < this.nextBlink + 0.12;
    const tg: FaceParams = {
      ...target,
      eye: blinking ? 0.05 : target.eye,
      // Talking opens the happy eyes so the closed smile doesn't look like she's asleep mid-sentence.
      happy: talking ? 0 : target.happy,
      mouth: talking ? level * (0.2 + 0.8 * Math.abs(Math.sin(t * 13) * Math.sin(t * 5.3 + 1.2))) : target.mouth,
    };
    const k = 1 - Math.exp(-12 * dt), kFast = 1 - Math.exp(-28 * dt);
    for (const key of Object.keys(tg) as (keyof FaceParams)[]) {
      const rate = key === 'eye' || key === 'mouth' ? kFast : k;
      this.cur[key] += (tg[key] - this.cur[key]) * rate;
    }
    return this.cur;
  }
}
