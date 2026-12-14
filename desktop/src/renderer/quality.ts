/** How much detail is drawn. Shape, colours and animation are the same at every level. */
export type Quality = 'low' | 'medium' | 'high';
interface Level { ratio: number; colour: number; detail: number; room: number; particles: number }
export const LEVELS: Record<Quality, Level> = {
  low: { ratio: 0.85, colour: 1024, detail: 512, room: 0.5, particles: 0.4 },
  medium: { ratio: 1, colour: 1024, detail: 1024, room: 1, particles: 1 },
  high: { ratio: 1.5, colour: 4096, detail: 4096, room: 1, particles: 1.5 },
};
let now: Level = LEVELS.low;
export const setQuality = (q: Quality) => { now = LEVELS[q]; };
export const quality = () => now;
