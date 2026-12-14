import * as THREE from 'three';
import type { Answer, Bridge, Command, Reminder, Reply, ReplyLine, SceneState } from '../../shared/types';
import type { AnimName, CompanionCharacter, Mood } from '../character/types';
import { bang, confetti } from '../fx';
import type { Stage } from '../stage';
import type { Bubble } from '../ui/bubble';
import type { Voice } from '../voice/voice';
import { defaultReply, GOODBYE_SAD, POKE_WAITING, POKES } from './scripts';

const SPEED: Partial<Record<AnimName, number>> = { walk: 0.97, sadWalk: 0.74 }; // m/s, matches the clips
const FACE_LEFT = -Math.PI / 2, FACE_RIGHT = Math.PI / 2, FACE_USER = 0;
const STAND_AT = 0.65;      // fraction of the screen width where she stops
const FIDGET_AFTER = 9000;  // ms of no answer before she looks around
const REPLY_TIMEOUT = 1500; // ms to wait for the brain's words before using the defaults
const angDiff = (a: number, b: number) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The reminder scene (section 5 of the 3D prompt):
 * hidden → walk in from the right → turn to the user → wave + ask → wait with the three buttons →
 * react to the answer → walk off → hidden. Poke and fidget happen while she stands.
 *
 * Every step belongs to a run. A new command (another reminder, pause, quiet hours, answered on
 * another device) starts a new run: speech stops, waits resolve early, and the old run's next
 * check of `live()` ends it. Poses cross-fade, so nothing pops.
 */
export class Director {
  state: SceneState = 'hidden';
  private x = 0;
  private yaw = FACE_LEFT;
  private yawT = FACE_LEFT;
  private target: number | null = null;
  private gait: AnimName = 'walk';
  private run = 0;
  private abort = new AbortController();
  private walkRes: ((ok: boolean) => void) | null = null;
  private turnRes: ((ok: boolean) => void) | null = null;
  private reminder: Reminder | null = null;
  private mood: Mood = 'neutral';
  private anim: AnimName = 'idle';
  private talking = false;
  private waitingSince = 0;
  private poking = false;
  private pokeIndex = 0;
  private head = new THREE.Vector3();
  /** Runs after every frame while she's visible (companion mode updates the hit areas here). */
  afterFrame: (() => void) | null = null;

  constructor(
    private ch: CompanionCharacter,
    private stage: Stage,
    private bubble: Bubble,
    private voice: Voice,
    private bridge: Bridge,
    private userName: string,
  ) {}

  /* ---------- commands from the brain ---------- */

  command(c: Command) {
    if (c.type === 'show') void this.ask(c.reminder);
    else void this.dismiss();
  }

  /** Walk in (if hidden), turn to the user, wave and ask, then wait for an answer. */
  async ask(rem: Reminder) {
    const live = this.begin();
    this.reminder = rem;
    this.setMood('neutral');
    if (this.state === 'hidden') this.appear();
    this.setState('entering');
    if (Math.abs(this.x - this.standX()) > 0.05 && !(await this.walkTo(this.standX(), 'walk'))) return;
    if (!live()) return;
    this.play('idle');
    if (!(await this.turnTo(FACE_USER)) || !live()) return;

    this.setState('asking');
    void this.playOnce('wave').then(() => { if (live() && this.anim === 'wave') this.play('talk'); });
    await this.say(rem.headline, rem.line);
    if (!live()) return;
    this.play('idle');
    this.setState('waiting');
    this.waitingSince = performance.now();
    this.bubble.showButtons((a) => void this.answer(a));
  }

  /** Pause, quiet hours, or answered elsewhere: stop talking and walk off. */
  async dismiss() {
    const live = this.begin();
    if (this.state === 'hidden') return;
    this.reminder = null;
    this.setMood('neutral');
    await this.leave('walk', live);
  }

  /* ---------- the three answers ---------- */

  async answer(a: Answer) {
    const rem = this.reminder;
    if (!rem || this.state !== 'waiting') return;
    const live = this.begin();
    this.reminder = null;
    this.setState('reacting');
    this.bubble.hideButtons();
    const reply = await this.reply(rem.alarmId, a);
    if (!live()) return;
    const lines = fill(reply.lines, defaultReply(a, this.userName));
    if (a === 'done') await this.reactDone(lines, live);
    else if (a === 'not_yet') await this.reactNotYet(lines, live);
    else await this.reactForgot(lines, reply.link ?? rem.task.link ?? null, live);
  }

  private async reactDone(lines: ReplyLine[], live: () => boolean) {
    this.setMood('happy');
    this.play('idle'); // happy face first
    await sleep(450);
    if (!live()) return;
    const speech = this.say(lines[0].headline, lines[0].line);
    const jump = this.playOnce('jump');
    setTimeout(() => { if (live()) this.confettiAtHead(); }, 250);
    await jump;
    if (!live()) return;
    const dances = (['dance', 'hipHop'] as AnimName[]).filter((d) => this.ch.available.includes(d));
    const dance = this.playOnce(dances[Math.floor(Math.random() * dances.length)] ?? 'dance');
    await speech; await dance;
    if (!live()) return;
    void this.playOnce('wave');
    await this.say(lines[1].headline, lines[1].line);
    if (!live()) return;
    await this.leave('walk', live);
  }

  private async reactNotYet(lines: ReplyLine[], live: () => boolean) {
    this.setMood('sad');
    this.play('sadIdle');
    await sleep(400);
    if (!live()) return;
    await this.say(lines[0].headline, lines[0].line, true);
    if (!live()) return;
    await this.say(lines[1].headline, lines[1].line, true);
    if (!live()) return;
    this.bubble.clear();
    // Sad walk part of the way, stop, look back, promise to return, then go.
    if (!(await this.turnTo(FACE_RIGHT)) || !live()) return;
    const partWay = Math.min(this.x + 1.2, this.stage.worldW / 2 - 0.6);
    if (!(await this.walkTo(partWay, 'sadWalk')) || !live()) return;
    this.play('sadIdle');
    if (!(await this.turnTo(-0.5)) || !live()) return;
    await this.say(GOODBYE_SAD.headline, GOODBYE_SAD.line, true);
    if (!live()) return;
    await this.leave('sadWalk', live);
  }

  private async reactForgot(lines: ReplyLine[], link: string | null, live: () => boolean) {
    this.setMood('shocked');
    this.bangAtHead();
    const shock = this.playOnce('surprised');
    await this.say(lines[0].headline, lines[0].line);
    if (!live()) return;
    this.setMood('stern');
    if (link) this.bridge.openLink(link);
    await shock;
    if (!live()) return;
    this.play('argue');
    await this.say(lines[1].headline, lines[1].line);
    if (!live()) return;
    this.setMood('neutral');
    await this.leave('walk', live);
  }

  /** Click on her while she stands: a startle, a short line, then back to what she was doing. */
  async poke() {
    if (this.state === 'hidden' || this.state === 'leaving' || this.target !== null || this.poking) return;
    this.poking = true;
    const run = this.run, prevMood = this.mood, prevAnim = this.anim;
    this.setMood('shocked');
    const react = this.playOnce('react');
    if (!this.talking) {
      const l = this.state === 'waiting' ? POKE_WAITING : POKES[this.pokeIndex++ % POKES.length];
      void this.say(l.headline, l.line).then(() => {
        if (run === this.run && this.state === 'waiting' && this.reminder) this.bubble.say(this.reminder.headline, this.reminder.line);
      });
    }
    await react;
    this.poking = false;
    if (run !== this.run) return;
    this.setMood(prevMood === 'shocked' ? 'neutral' : prevMood);
    this.play(prevAnim === 'react' ? 'idle' : prevAnim);
    if (this.state === 'waiting') this.waitingSince = performance.now();
  }

  /* ---------- every frame ---------- */

  update(dt: number) {
    if (this.state === 'hidden') return;
    if (this.target !== null) {
      const dx = this.target - this.x, dist = Math.abs(dx);
      this.yawT = dx < 0 ? FACE_LEFT : FACE_RIGHT;
      const turned = Math.abs(angDiff(this.yaw, this.yawT)) < 0.5;
      if (dist < 0.02) {
        this.x = this.target;
        this.target = null;
        this.play(this.gait === 'sadWalk' ? 'sadIdle' : 'idle');
        this.settle('walk', true);
      } else if (turned) this.x += Math.sign(dx) * Math.min(dist, (SPEED[this.gait] ?? 1) * dt);
    }
    // Turn toward the target yaw (reaches it in ~0.4 s).
    this.yaw += angDiff(this.yaw, this.yawT) * (1 - Math.exp(-9 * dt));
    if (this.turnRes && Math.abs(angDiff(this.yaw, this.yawT)) < 0.05) { this.yaw = this.yawT; this.settle('turn', true); }

    this.ch.object3d.position.set(this.x, 0, 0);
    this.ch.setFacing(this.yaw);
    this.ch.update(dt);
    this.stage.shadow.position.x = this.x;

    // Fidget: no answer for a while → look around once.
    if (this.state === 'waiting' && !this.poking && this.anim === 'idle' && performance.now() - this.waitingSince > FIDGET_AFTER) {
      this.waitingSince = performance.now() + 4000;
      void this.playOnce('lookAround').then(() => { if (this.state === 'waiting' && this.anim === 'lookAround') this.play('idle'); });
    }

    const head = this.stage.toScreen(this.ch.headTop(this.head));
    this.bubble.follow(head.x, head.y, dt);
  }

  /** For hit-testing and QA. */
  get position() { return this.x; }
  get currentAnim() { return this.anim; }
  get currentMood() { return this.mood; }

  /* ---------- helpers ---------- */

  /** Start a new run: cancel the old one (speech, walks, turns, buttons) and return its liveness check. */
  private begin() {
    const id = ++this.run;
    this.abort.abort();
    this.abort = new AbortController();
    this.voice.cancel();
    this.talking = false;
    this.ch.setTalking(false);
    this.settle('walk', false);
    this.settle('turn', false);
    this.target = null;
    this.bubble.hideButtons();
    this.bubble.clear();
    return () => id === this.run;
  }

  private appear() {
    this.x = this.stage.worldW / 2 + 0.8; // just off the right edge
    this.yaw = this.yawT = FACE_LEFT;
    this.ch.object3d.visible = true;
    this.ch.resetPhysics();
    this.bridge.setVisible(true);
    this.stage.start((dt) => { this.update(dt); this.afterFrame?.(); });
  }

  private disappear() {
    this.ch.object3d.visible = false;
    this.bubble.hide();
    this.setMood('neutral');
    this.play('idle');
    this.setState('hidden');
    this.stage.stop();
    this.bridge.setVisible(false);
  }

  private async leave(gait: AnimName, live: () => boolean) {
    this.setState('leaving');
    this.bubble.hide();
    if (!(await this.turnTo(FACE_RIGHT)) || !live()) return;
    if (!(await this.walkTo(this.stage.worldW / 2 + 0.8, gait)) || !live()) return;
    this.disappear();
  }

  private say(headline: string, line: string, sad = false) {
    this.bubble.say(headline, line);
    this.talking = true;
    this.ch.setTalking(true);
    return this.voice.speak(`${headline} ${line}`.trim(), {
      sad, signal: this.abort.signal,
      onLevel: (l) => { if (this.talking) this.ch.setTalking(true, l); },
    }).then(() => { this.talking = false; this.ch.setTalking(false); });
  }

  private reply(alarmId: number, a: Answer): Promise<Reply> {
    const fallback = new Promise<Reply>((r) => setTimeout(() => r({ lines: [] }), REPLY_TIMEOUT));
    return Promise.race([this.bridge.respond(alarmId, a).catch(() => ({ lines: [] })), fallback]);
  }

  private walkTo(x: number, gait: AnimName): Promise<boolean> {
    this.settle('walk', false);
    this.target = x;
    this.gait = gait;
    this.play(gait);
    return new Promise((res) => { this.walkRes = res; });
  }

  private turnTo(yaw: number): Promise<boolean> {
    this.settle('turn', false);
    this.yawT = yaw;
    return new Promise((res) => { this.turnRes = res; });
  }

  private settle(which: 'walk' | 'turn', ok: boolean) {
    const r = which === 'walk' ? this.walkRes : this.turnRes;
    if (which === 'walk') this.walkRes = null; else this.turnRes = null;
    r?.(ok);
  }

  private play(a: AnimName) { this.anim = a; void this.ch.play(a); }
  private playOnce(a: AnimName) { this.anim = a; return this.ch.play(a, { once: true }); }
  private setMood(m: Mood) { this.mood = m; this.ch.setMood(m); }
  private setState(s: SceneState) { if (s !== this.state) { this.state = s; this.bridge.sceneState(s); } }
  private standX() { return Math.min(this.stage.worldX(STAND_AT), this.stage.worldW / 2 - 0.7); }

  private confettiAtHead() { const p = this.stage.toScreen(this.ch.headTop(this.head)); confetti(p.x, p.y); }
  /** The "!" pops beside her head, below the bubble (which sits above her head). */
  private bangAtHead() { const p = this.stage.toScreen(this.ch.headTop(this.head)); bang(p.x + 62, p.y + 18); }
}

/** The brain's lines first; any missing line (or empty headline) comes from the defaults. */
function fill(lines: ReplyLine[], defaults: ReplyLine[]) {
  return defaults.map((d, i) => (lines[i]?.headline ? lines[i] : d));
}
