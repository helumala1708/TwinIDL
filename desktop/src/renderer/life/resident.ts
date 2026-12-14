import type { AnimName, Mood } from '../../../engine/original/renderer/character/types';
import type { Spot } from '../three/rooms';
import type { PlatformDirector } from './director';

/** A thin window onto the Director for the app's buttons and the tests. It decides nothing itself. */
export class Resident {
  constructor(readonly director: PlatformDirector) {}
  get avatar() { return this.director.ch; }
  get position() { return this.director.position_; }
  get mood(): Mood { return this.director.currentMood; }
  get anim(): AnimName { return this.director.currentAnim; }
  get activity(): 'idle' | 'walk' | 'gesture' { return this.director.target !== null ? 'walk' : this.director.anim === 'idle' || this.director.anim === 'talk' ? 'idle' : 'gesture'; }
  get busy() { return this.director.state !== 'resting' || this.activity !== 'idle'; }
  get viseme() { return this.director.ch.viseme; }
  enterRoom(spots: Spot[]) {
    const d = this.director, s = d.state;
    d.place.spots = spots;
    if (s === 'hidden' && d.ch.object3d.visible !== false || s === 'resting') d.settleIn(spots, d.position_);
  }
  walkTo(id: string) { return this.director.walkToSpot(id); }
  gesture(clip: string, seconds?: number) { return this.director.act(clip as AnimName, clip === 'dance' || clip === 'wave' || clip === 'hipHop' ? 'happy' : 'neutral', seconds); }
  get root() { return this.director.place.track!; }
  stop() { const d = this.director; if (['resting'].includes(d.state)) { d.begin(); d.rest(); } }
  dispose() { this.director.dispose(); this.director.ch.dispose(); }
}
