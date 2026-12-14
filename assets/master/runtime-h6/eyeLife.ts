import * as THREE from 'three';

/**
 * Eye life for morph-target faces (face v5+ GLBs that carry X_Blink*, X_Look*, X_EyeWide* targets).
 *  - Blinks every 2.5-6 s (sometimes a double blink): quick close (75 ms), short hold, gentler reopen (180 ms).
 *    X_Blink*Mid is driven at 4w(1-w) so the lid rides over the eyeball instead of cutting through it.
 *  - After each reopen: an attentive beat - the upper lids lift a touch (X_EyeWide ~0.14) and the gaze settles
 *    onto its target with a small damped overshoot.
 *  - One shared gaze target for both eyes (pointer look + small saccades every 1.2-3.5 s); the lids follow the gaze
 *    (lower a little when looking down, lift a little when looking up).
 *  - Mood (the same targets the painted face uses): eye openness lowers or widens the lids (sleeping = closed, no blinks),
 *    a smile lifts the lower lids (X_LidSmile*) with a gentle mouth smile (X_SmileGentle <= 0.5, the checked blink combo).
 * Characters without these morph targets are unaffected (active === false).
 */
type Slot = { mesh: THREE.Mesh; idx: number };
const NAMES = ['X_BlinkLeft', 'X_BlinkRight', 'X_BlinkLeftMid', 'X_BlinkRightMid', 'X_EyeWideLeft', 'X_EyeWideRight',
  'X_LookLeft', 'X_LookRight', 'X_LookUp', 'X_LookDown', 'X_LidSmileLeft', 'X_LidSmileRight', 'X_SmileGentle'] as const;
const CLOSE = 0.075, HOLD = 0.035, OPEN = 0.18, LIFT_IN = 0.12, LIFT_HOLD = 0.7, LIFT_OUT = 0.9, LIFT = 0.14;
const SMILE_HOLD = 0.85;   // held smile on the lower lids; the beat after a reopen fills it to 1 (the blink-checked maximum)
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Blink weight t seconds after the blink starts (0 open .. 1 closed); returns -1 once the blink is over. */
export function blinkCurve(t: number): number {
  if (t < 0) return 0;
  if (t < CLOSE) return Math.sin((Math.PI / 2) * (t / CLOSE));                       // fast close
  if (t < CLOSE + HOLD) return 1;
  const u = (t - CLOSE - HOLD) / OPEN;
  if (u < 1) return 0.5 * (1 + Math.cos(Math.PI * u));                                // gentler, eased reopen
  return -1;
}
/** Attentive upper-lid lift t seconds after the reopen finished. */
export function liftCurve(t: number): number {
  if (t < 0) return 0;
  if (t < LIFT_IN) return LIFT * Math.sin((Math.PI / 2) * (t / LIFT_IN));
  if (t < LIFT_IN + LIFT_HOLD) return LIFT;
  const u = (t - LIFT_IN - LIFT_HOLD) / LIFT_OUT;
  return u < 1 ? LIFT * 0.5 * (1 + Math.cos(Math.PI * u)) : 0;
}

export class EyeLife {
  enabled = true;
  private slots = new Map<string, Slot[]>();
  private time = 0;
  private nextBlink = 1.5 + Math.random() * 2;
  private blinkStart = -1;
  private liftStart = -1;
  private pendingDouble = false;
  private gaze = new THREE.Vector2();
  private gazeVel = new THREE.Vector2();
  private saccade = new THREE.Vector2();
  private nextSaccade = 1.2;
  private closeBase = 0;   // mood: held lid closure 0..1
  private wideBase = 0;    // mood: held upper-lid lift 0..1
  private smile = 0;       // mood: lower-lid smile 0..1

  constructor(root: THREE.Object3D) {
    root.traverse((o) => {
      const m = o as THREE.Mesh; const d = m.morphTargetDictionary;
      if (!d || !m.morphTargetInfluences) return;
      for (const n of NAMES) if (n in d) { const a = this.slots.get(n) ?? []; a.push({ mesh: m, idx: d[n] }); this.slots.set(n, a); }
    });
  }
  get active() { return this.slots.has('X_BlinkLeft') && this.slots.has('X_BlinkRight'); }

  private set(name: string, v: number) { for (const s of this.slots.get(name) ?? []) s.mesh.morphTargetInfluences![s.idx] = v; }
  private setBlink(w: number) {
    const mid = 4 * w * (1 - w);
    this.set('X_BlinkLeft', w); this.set('X_BlinkRight', w); this.set('X_BlinkLeftMid', mid); this.set('X_BlinkRightMid', mid);
  }

  /** look: shared gaze target in -1..1 (x: viewer right = her left, y: up). mood: eye openness (1 normal, ~0 closed,
   *  >1 wide) and smile (-1..1, 0.5 = resting) from the mood targets. */
  step(dt: number, look: THREE.Vector2, mood?: { eye: number; smile: number }) {
    if (!this.enabled || !this.active) return;
    this.time += dt;
    // mood: ease toward the held lid pose (~250 ms)
    const e = mood?.eye ?? 1, sm = mood?.smile ?? 0.5, a = 1 - Math.exp(-dt / 0.25);
    this.closeBase += (clamp((1 - e) / 0.97, 0, 1) - this.closeBase) * a;
    this.wideBase += (clamp((e - 1) * 2, 0, 0.6) - this.wideBase) * a;
    this.smile += (SMILE_HOLD * clamp((sm - 0.5) / 0.5, 0, 1) - this.smile) * a;
    if (this.closeBase > 0.9 && this.blinkStart < 0) this.nextBlink = Math.max(this.nextBlink, this.time + 1);   // asleep: no blinks
    // blinks
    if (this.blinkStart < 0 && this.time >= this.nextBlink) {
      this.blinkStart = this.time;
      this.saccade.set((Math.random() - 0.5) * 0.24, (Math.random() - 0.5) * 0.14);   // blinks often come with a gaze shift
    }
    let w = 0;
    if (this.blinkStart >= 0) {
      w = blinkCurve(this.time - this.blinkStart);
      if (w < 0) {
        w = 0; this.liftStart = this.time; this.blinkStart = -1;
        if (!this.pendingDouble && Math.random() < 0.15) { this.pendingDouble = true; this.nextBlink = this.time + 0.12; }
        else { this.pendingDouble = false; this.nextBlink = this.time + 2.5 + Math.random() * 3.5; }
      }
    }
    // gaze: spring toward pointer look + saccade (slightly under-damped = settles with a small overshoot)
    if (this.time >= this.nextSaccade) { this.saccade.set((Math.random() - 0.5) * 0.16, (Math.random() - 0.5) * 0.1); this.nextSaccade = this.time + 1.2 + Math.random() * 2.3; }
    const tx = clamp(look.x * 0.7 + this.saccade.x, -1, 1), ty = clamp(look.y * 0.6 + this.saccade.y, -1, 1);
    const k = 140, c = 2 * Math.sqrt(k) * 0.72, h = Math.min(dt, 1 / 30);
    this.gazeVel.x += ((tx - this.gaze.x) * k - this.gazeVel.x * c) * h; this.gazeVel.y += ((ty - this.gaze.y) * k - this.gazeVel.y * c) * h;
    this.gaze.x += this.gazeVel.x * h; this.gaze.y += this.gazeVel.y * h;
    this.apply(w, this.liftStart >= 0 ? liftCurve(this.time - this.liftStart) : 0);
  }

  private apply(w: number, lift: number) {
    const gx = this.gaze.x, gy = this.gaze.y;
    this.set('X_LookLeft', clamp(gx, 0, 1)); this.set('X_LookRight', clamp(-gx, 0, 1));
    this.set('X_LookUp', clamp(gy, 0, 1)); this.set('X_LookDown', clamp(-gy, 0, 1));
    const c = this.closeBase, held = c + (1 - c) * clamp(-gy, 0, 1) * 0.25;              // mood closure; lids lower a little looking down
    const lid = Math.max(c + (1 - c) * w, held);
    this.setBlink(lid);
    // after a reopen: neutral -> the upper lids lift a touch (attentive); smiling -> she reopens INTO the smile instead: the
    // lower lids and cheeks fill up a little more (outer half), and the upper-lid lift is mostly dropped so it can't undo the smile
    const sm = clamp(this.smile / SMILE_HOLD, 0, 1), beat = lift / LIFT;
    const wide = Math.max(lift * (1 - 0.8 * sm), clamp(gy, 0, 1) * 0.2, this.wideBase) * (1 - lid);
    this.set('X_EyeWideLeft', wide); this.set('X_EyeWideRight', wide);
    const lidSmile = clamp(this.smile + (1 - SMILE_HOLD) * sm * beat, 0, 1);
    this.set('X_LidSmileLeft', lidSmile); this.set('X_LidSmileRight', lidSmile); this.set('X_SmileGentle', 0.5 * this.smile / SMILE_HOLD);
  }

  /** QA: pose the eyes as they are t seconds into a blink cycle (blink, reopen, attentive lift / smile beat), gaze centred.
   *  smile: 0 neutral .. 1 her happy-mood smile (held through the blink). */
  sample(t: number, smile = 0) {
    const total = CLOSE + HOLD + OPEN; const w = t < total ? Math.max(0, blinkCurve(t)) : 0;
    this.gaze.set(0, 0); this.gazeVel.set(0, 0); this.closeBase = 0; this.wideBase = 0; this.smile = SMILE_HOLD * clamp(smile, 0, 1);
    this.apply(w, t >= total ? liftCurve(t - total) : 0);
  }
  static readonly cycle = { close: CLOSE, hold: HOLD, open: OPEN, liftIn: LIFT_IN, liftHold: LIFT_HOLD, liftOut: LIFT_OUT };
}
