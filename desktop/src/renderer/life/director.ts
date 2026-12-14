import { delivery } from '../../shared/voice';
import * as THREE from 'three';
import { Director } from '../../../engine/original/renderer/scene/director';
import type { AnimName, Mood } from '../../../engine/original/renderer/character/types';
import type { ReplyLine } from '../../../engine/original/shared/types';
import type { PlatformCommand, PlatformReminder } from '../../shared/brain';
import type { Spot } from '../three/rooms';
import type { LivingCharacter } from './character';
import type { Nav, P2 } from './nav';

type Any = any;
const FACE_RIGHT = Math.PI / 2, WALK = 0.97;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]!;
/** The original keeps these members private. They are called and extended here; none of its source is changed. */
const Original = Director as unknown as { new (...a: Any[]): Any };

export interface Place { kind: 'desktop' | 'room'; track?: THREE.Object3D; spots?: Spot[]; scale?: number; nav?: Nav; /** world heading that faces the user from here */ toUser?(): number }
export interface Mind { intensity(): number; focus(): boolean; quiet(): boolean }
export type Emotion = 'neutral' | 'happy' | 'excited' | 'disagree' | 'sad' | 'surprised' | 'thinking' | 'caring' | 'playful' | 'calm' | 'annoyed';
interface Feel { mood: Mood; overlay?: LivingCharacter['overlay']; loop?: AnimName; once?: AnimName }
/** A feeling in conversation: her face, the gestures while she speaks, and what she does as she begins. */
const FEEL: Record<Emotion, Feel> = {
  neutral: { mood: 'neutral' }, happy: { mood: 'happy' }, excited: { mood: 'happy', once: 'jump' },
  disagree: { mood: 'stern', overlay: 'arguing', loop: 'argue2' }, sad: { mood: 'sad', loop: 'sadIdle' }, surprised: { mood: 'shocked', overlay: 'amazed', once: 'surprised' },
  playful: { mood: 'happy' }, calm: { mood: 'neutral', loop: 'idle' }, annoyed: { mood: 'stern' },      // annoyed with somebody else: no arguing at the user
  thinking: { mood: 'neutral', overlay: 'thinking' }, caring: { mood: 'encouraging', overlay: 'caring', loop: 'idle' },
};
export type LifeEvent = 'app.open' | 'completed' | 'milestone' | 'snoozed' | 'dismissed' | 'focus.start' | 'focus.end' | 'listening' | 'thinking' | 'speaking' | 'idle' | 'gesture.wave' | 'presence.back' | 'reminder' | 'meeting' | 'urgent';

/**
 * THE behaviour engine: the original Director. Arrival, asking, waiting, the three answers, pokes, fidgets and interruption are its own code,
 * the same for every character and in both places. Added here: a floor with depth (rooms), resting while she stays, meetings, what happens
 * when nobody answers (from the original's Python body), and conversation.
 */
export class PlatformDirector extends Original {
  lastLine = ''; onLine: ((s: string) => void) | null = null; onRest: (() => void) | null = null;
  /** Seconds before she gives up waiting: the original brain's IGNORED_LEAVE_AFTER. */
  patience = 180;
  place: Place = { kind: 'desktop' };
  stays = false;      // summoned by the user, or living in a room: she rests instead of leaving
  private path = { x: 0, z: 0 }; private spot = 'center'; private floor: Mood | null = null; private restAt = 0; private nextIdle = 30; private since = 0; private held = false; private spoken = new Map<string, number>();
  constructor(readonly ch: LivingCharacter, readonly stage: Any, readonly bubble: Any, readonly voice: Any, readonly bridge: Any, userName: string, private mind: Mind) { super(ch, stage, bubble, voice, bridge, userName); }

  // ------------------------------------------------------------------ commands
  command(c: PlatformCommand) {
    if (c.type === 'event') { void this.event(c.event as LifeEvent); return; }
    if (c.type === 'say') { void this.converse(c.line, c.mood ?? 'neutral'); return; }
    if (c.type === 'arrive') { this.stays = true; void this.arrive(); return; }
    if (c.type === 'go') { this.stays = false; void this.dismiss(); return; }
    super.command(c);
  }
  async ask(rem: PlatformReminder) {
    this.asked = rem;
    this.patience = rem.ignored ? rem.ignored.afterMs / 1000 : 180;
    this.bubble.use(rem.actions ?? null);
    this.floor = rem.emotion === 'sad' ? 'sad' : rem.emotion === 'concerned' ? 'encouraging' : null;      // her worry shows before she says a word
    this.voice.prepare?.(`${rem.headline} ${rem.line}`.trim());
    const from = this.state;
    if (this.place.kind === 'room') this.route(this.meetingSpot());
    if (from === 'resting') this.begin();
    this.since = 0;
    this.ch.lookAt(null);
    this.note(`${rem.headline} ${rem.line}`.trim());
    await super.ask(rem);
  }
  async answer(a: string) {
    const rem = this.reminder as PlatformReminder | null;
    if (!rem || this.state !== 'waiting') return;
    this.floor = null;
    if (a === 'done' && rem.routine) {      // the tenth glass of water today: glad, brief, and off she goes
      const live = this.begin();
      this.reminder = null; this.setState('reacting'); this.bubble.hideButtons();
      const r = await this.reply(rem.alarmId, a);
      if (!live()) return;
      this.setMood('happy'); this.play('idle');
      await this.say(r.lines?.[0]?.headline || 'Lovely!', r.lines?.[0]?.line ?? '');
      if (live()) await this.leave('walk', live);
      return;
    }
    if (!rem.actions || ['done', 'not_yet', 'forgot'].includes(a)) return super.answer(a);
    // meetings and messages: the original's pattern (react, speak, leave) with the platform's answers
    const live = this.begin();
    this.reminder = null; this.setState('reacting'); this.bubble.hideButtons();
    const r = await this.reply(rem.alarmId, a), l: ReplyLine = r.lines?.[0]?.headline ? r.lines[0] : { headline: a === 'join' ? 'Have a good meeting!' : a === 'snooze' || a === 'later' ? "I'll come back." : 'Okay.', line: '' };
    if (!live()) return;
    if (a === 'join' || a === 'open') { this.setMood('encouraging'); const link = r.link ?? rem.task.link; if (link) this.bridge.openLink(link); void this.playOnce('wave'); } else { this.setMood('neutral'); this.play('idle'); }
    await this.say(l.headline, l.line);
    if (live()) await this.leave('walk', live);
  }
  /** Nobody answered: concern, one soft line, and she goes (kannamma/agent/expression.py and companion_service.if_ignored). */
  async ignored() {
    const rem = this.reminder as PlatformReminder | null;
    if (!rem) return;
    const live = this.begin();
    this.reminder = null; this.setState('reacting'); this.setMood('sad'); this.play('sadIdle');
    void this.bridge.ignored?.(rem.alarmId);
    await this.say(rem.ignored?.headline ?? '', rem.ignored?.line ?? "Okay… I'll come back later.", true);
    if (live()) { this.floor = null; await this.leave('walk', live); }
  }
  /** The user called her, or she comes home: walk in, turn, wave. */
  async arrive() {
    if (this.state !== 'hidden') return;
    const live = this.begin();
    this.floor = null; this.setMood('neutral');
    if (this.place.kind === 'room') this.route(this.place.spots?.[0]);
    this.appear(); this.setState('entering');
    if (!(await this.walkTo(this.standX(), 'walk')) || !live()) return;
    this.play('idle');
    if (!(await this.turnTo(0)) || !live()) return;
    this.setMood('happy'); await this.playOnce('wave');
    if (live()) this.rest();
  }
  /** Already standing in the room when the room is shown. */
  settleIn(spots: Spot[], id = 'center') {
    this.place.spots = spots;
    const s = spots.find((x) => x.id === id) ?? spots[0];
    if (!s) return;
    this.begin(); this.legs = []; this.at({ ...s, ...this.place.nav?.stand(s) }); this.ch.object3d.visible = true; this.setMood('neutral'); this.rest();
  }

  // ------------------------------------------------------------------ resting
  rest() {
    if (this.state === 'hidden') return;
    this.setState('resting'); this.floor = null; this.restAt = performance.now(); this.nextIdle = 14 + Math.random() * 18;
    this.setMood(this.mind.quiet() ? 'sleeping' : 'neutral'); this.play('idle');
    this.bubble.clear();
    this.onRest?.();
  }
  update(dt: number) {
    if (this.state === 'hidden') return;
    super.update(dt);
    const now = performance.now();
    this.attend(now);
    if (this.state === 'waiting' && this.reminder) { this.since ||= now; if (now - this.since > this.patience * 1000 && !this.poking) { this.since = 0; void this.ignored(); } } else this.since = 0;
    if (this.state !== 'resting') return;
    const asleep = this.mind.quiet();
    if (asleep !== (this.mood === 'sleeping') && !this.poking && !this.talking) this.setMood(asleep ? 'sleeping' : 'neutral');
    if (this.mind.focus() || asleep || this.poking || this.talking || this.held || this.ch.overlay) { this.restAt = now; return; }
    if (now - this.restAt > this.nextIdle * 1000 / Math.max(0.25, this.mind.intensity() * 1.6) && this.mind.intensity() > 0.1) {
      this.restAt = now; this.nextIdle = 16 + Math.random() * 24;
      const run = this.run;
      if (this.mind.intensity() > 0.45 && Math.random() < 0.4) void this.stroll(); else void this.playOnce('lookAround').then(() => { if (run === this.run && this.state === 'resting' && this.anim === 'lookAround') this.play('idle'); });
    }
  }
  private gazing = false;
  /** Listening: eye contact, a little life in the head, and now and then a nod. Thinking: her eyes go up and to the side. */
  private attend(now: number) {
    const o = this.ch.overlay;
    if (o === 'listening' || o === 'thinking') {
      const h = this.stage.toScreen(this.ch.headTop(HEAD)), t = now / 1000, nod = Math.max(0, Math.sin(t * 2.2)) ** 14;
      this.ch.lookAt(o === 'listening' ? { x: h.x + Math.sin(t * 0.8) * 16, y: h.y + 70 + Math.sin(t * 1.3) * 10 + nod * 110 } : { x: h.x + 150 + Math.sin(t * 0.7) * 20, y: h.y - 90 });
      this.gazing = true;
    } else if (this.gazing) { this.gazing = false; this.ch.lookAt(null); }
  }
  /** A few steps of her own accord. */
  private async stroll() {
    if (this.place.kind === 'room') { const s = (this.place.spots ?? []).filter((x) => x.id !== this.spot); if (s.length) await this.walkToSpot(pick(s).id); return; }
    const w = this.stage.worldW, to = Math.max(-w / 2 + 0.9, Math.min(w / 2 - 0.9, this.x + (Math.random() - 0.5) * 1.6));
    await this.stepTo(to);
  }
  private async stepTo(x: number) {
    const live = this.begin(); this.setState('resting'); this.setMood('neutral');
    if (Math.abs(x - this.x) > 0.06 && !(await this.walkTo(x, 'walk'))) return;
    if (!live() || !(await this.turnTo(0)) || !live()) return;
    this.rest();
  }
  async walkToSpot(id: string) {
    const s = this.place.spots?.find((x) => x.id === id);
    if (!s) return;
    if (this.state === 'waiting' && this.reminder) { void this.converse('Answer me first, okay?'); return; }
    if (this.state !== 'resting') return;
    const live = this.begin(); this.setState('resting'); this.setMood('neutral'); this.reminder = null;
    this.route(s);
    if (this.standX() > 0.06 && !(await this.walkTo(this.standX(), 'walk'))) return;
    if (!live()) return;
    if (!(await this.turnWorld(s.face)) || !live()) return;
    this.rest();
  }
  /** The place she stands at, or nothing while she is on her way. */
  get position_() { return this.spot; }
  get speaking() { return this.talking; }

  // ------------------------------------------------------------------ conversation and events
  private note(s: string) { this.lastLine = s; this.onLine?.(s); }
  /** She says something that is not a reminder. Until she is really heard she only thinks; face and gestures begin with the first sound, follow the
   *  sentences, and end with the last. `more`: another sentence follows, so she does not come to rest in between. */
  async converse(text: string, feel: Mood | Emotion = 'neutral', clip?: AnimName, more = false, spoken?: string, how?: { style?: string; intensity?: number }): Promise<void> {
    if (this.state === 'hidden' || !text) return;
    const emo = delivery(feel, how?.style, how?.intensity);
    const F = FEEL[feel as Emotion] ?? { mood: feel as Mood }, calm = this.mind.focus() || this.mind.intensity() < 0.25;
    if (this.target !== null && this.state === 'resting') { this.voice.onSentence = null; this.setMood(F.mood); this.note(text); this.voice.emo = emo; const end = this.pace(text, more); await this.say('', text); end(); return; }      // talks while walking
    const back = this.state, rem = this.reminder, going = this.flow;
    const live = this.begin(); this.reminder = null; this.setState(back === 'waiting' && rem ? 'waiting' : 'resting'); this.reminder = rem;
    if (clip === 'wave' && this.mind.intensity() < 0.25) clip = undefined;
    if (!going) { if (this.anim !== 'idle') this.play('idle'); this.ch.overlay = 'thinking'; }      // she is about to speak
    this.flow = more;
    let begun = false, own = false;
    const gesture = (i: number) => {
      if (own || this.mind.intensity() <= 0.1) return;
      const want: AnimName = F.loop && !calm ? F.loop : (['talk', 'talk1'] as AnimName[])[calm ? 0 : (this.turn + i) % 2]!;
      const a = this.ch.available.includes(want) ? want : 'talk';
      if (this.anim !== a) this.play(a);
    };
    this.voice.onSentence = (i: number) => {
      if (!live()) return;
      if (!begun) {
        begun = true; this.ch.overlay = F.overlay ?? null; this.setMood(F.mood);
        const once = clip ?? (calm ? undefined : F.once);
        if (feel === 'excited' && !calm) setTimeout(() => { if (live()) this.confettiAtHead(); }, 250);
        if (once && this.ch.available.includes(once)) { own = true; void this.playOnce(once).then(() => { own = false; if (live() && this.anim === once) this.talking ? gesture(i + 1) : this.play('idle'); }); } else gesture(i);
      } else gesture(i);
    };
    this.note(text); this.voice.instead = spoken ?? null; this.voice.emo = emo;
    const end = this.pace(text, more);
    await this.say('', text, feel === 'sad' || feel === 'caring');
    if (!live()) { end(false); return; }
    end();
    this.voice.onSentence = null; this.turn++;
    if (more) return;
    this.ch.overlay = null; this.flow = false;
    if (rem && back === 'waiting') { this.play('idle'); this.setMood(this.floor ?? 'neutral'); this.bubble.say(rem.headline, rem.line); this.bubble.showButtons((a: string) => void this.answer(a)); } else { if (own) { const t0 = performance.now(); while (own && live() && performance.now() - t0 < 2600) await sleep(40); } if (live()) this.rest(); }
  }
  /** Words appear when they are heard. Without sound they are simply there. What was delivered stays in the conversation (onReveal). */
  onReveal: ((s: string) => void) | null = null; private told = ''; private flowing = false;
  private pace(text: string, more: boolean) {
    if (!this.flowing) this.told = '';
    this.flowing = more;
    const before = this.told, show = (s: string) => this.onReveal?.(`${before} ${s}`.trim());
    if (!this.voice.audible) { show(text); this.told = `${before} ${text}`.trim(); return (_ = true) => { this.voice.emo = ''; }; }
    this.bubble.paced = true;
    const mine = (p: number) => { const s = this.bubble.progress(p) as string; if (s) show(s); };
    this.voice.onProgress = mine;
    return (done = true) => {
      const whole = done && !this.voice.cut;
      if (this.voice.onProgress === mine) { this.voice.onProgress = null; this.voice.emo = ''; this.bubble.paced = false; if (whole) this.bubble.progress(1); }
      if (whole) { this.told = `${before} ${text}`.trim(); show(text); }
    };
  }
  /** After the last sentence of an answer that came in pieces. */
  settle_() { this.flow = false; this.flowing = false; this.ch.overlay = null; this.voice.onSentence = null; if (this.state === 'resting' && !this.sounding) this.rest(); }
  private flow = false; private turn = 0;
  /** Interrupts her sentence and nothing else. */
  hush() { this.voice.cancel(); this.ch.viseme = null; }
  async event(e: LifeEvent): Promise<void> {
    const attend = e === 'listening' || e === 'thinking';
    if (attend || e === 'idle') this.ch.overlay = attend ? e : null;
    if (attend && this.state === 'resting' && this.target === null && !['idle', 'talk'].includes(this.anim)) this.play('idle');      // nothing unrelated while she listens or thinks
    if (this.state === 'hidden' || ['listening', 'thinking', 'speaking', 'idle'].includes(e)) return;
    if (e === 'completed' || e === 'milestone') { if (this.sounding || this.ch.overlay) return; }      // she is already answering, and that is her reaction
    const free = this.state === 'resting' && this.target === null;      // a reminder being performed is never cut off by something smaller
    if (e === 'focus.start') { this.hush(); if (free) { this.begin(); this.setMood('neutral'); this.rest(); } return; }
    if (!free || this.mind.focus()) return;
    switch (e) {
      case 'completed': return this.celebrate(false);
      case 'milestone': return this.celebrate(true);
      case 'snoozed': { const live = this.begin(); this.setMood('sad'); await this.playOnce('sadIdle'); if (live()) this.rest(); return; }
      case 'gesture.wave': return this.act('wave', 'happy');      // the user waved: always answered
      case 'focus.end': case 'app.open': if (this.mind.intensity() >= 0.25) return this.act('wave', 'happy'); { const live = this.begin(); this.setMood('happy'); await sleep(2500); if (live()) this.rest(); return; }
      case 'presence.back': case 'dismissed': { const live = this.begin(); this.setMood('encouraging'); await sleep(2500); if (live()) this.rest(); return; }
      default: return;
    }
  }
  /** The original's way of being glad (reactDone), for things finished elsewhere in the app. */
  async celebrate(big: boolean) {
    const live = this.begin(); this.setState('resting'); this.setMood('happy'); this.play('idle');
    await sleep(450); if (!live()) return;
    // many small things in a row: after two, a smile is enough (the platform's calm rule; answers to her own questions are always celebrated)
    const now = performance.now(); this.glad = this.glad.filter((x) => now - x < 600000); const enough = !big && this.glad.length >= 2; if (!enough) this.glad.push(now);
    if (enough || this.mind.intensity() < (big ? 0.1 : 0.25)) { await sleep(1500); if (live()) this.rest(); return; }
    const jump = this.playOnce('jump'); setTimeout(() => { if (live()) this.confettiAtHead(); }, 250);
    await jump; if (!live()) return;
    if (big) { const d = (['dance', 'hipHop'] as AnimName[]).filter((x) => this.ch.available.includes(x)); await this.playOnce(pick(d)); if (!live()) return; }
    void this.playOnce('wave').then(() => { if (live()) this.rest(); });
  }
  /** One body clip with a mood, then rest. */
  async act(clip: AnimName, mood: Mood = 'happy', seconds?: number): Promise<void> {
    if (!['resting'].includes(this.state) || !this.ch.available.includes(clip)) return;
    const live = this.begin(); this.setState('resting'); this.setMood(mood);
    if (seconds) { this.play(clip); await sleep(seconds * 1000); } else await this.playOnce(clip);
    if (live()) this.rest();
  }
  async poke() {
    if (this.state === 'resting') {      // the original's poke; afterwards she rests instead of waiting
      const woke = this.mood === 'sleeping';
      await super.poke();
      if (this.state === 'resting') { if (woke) this.setMood('neutral'); this.restAt = performance.now(); }
      return;
    }
    await super.poke();
  }
  /** Picked up and put down somewhere else. */
  hold(on: boolean) { this.held = on; if (on && this.state === 'resting') { this.begin(); this.setMood('shocked'); this.play('surprised'); } else if (!on && this.state === 'resting') this.rest(); }
  dragTo(x: number) { if (!this.held || this.target !== null) return; const w = this.stage.worldW; this.x = Math.max(-w / 2 + 0.5, Math.min(w / 2 - 0.5, x)); }

  // ------------------------------------------------------------------ the floor
  setMood(m: Mood) { super.setMood(m === 'neutral' && this.floor && ['entering', 'asking', 'waiting'].includes(this.state) || m === 'neutral' && this.floor && this.state === 'hidden' ? this.floor! : m); }
  say(h: string, l: string, sad = false) { 
    const id = ++this.line, r = super.say(h, l, sad) as Promise<void>; this.sounding = true; this.note(`${h} ${l}`.trim());
    // the end of an interrupted line must not say that she is silent while the next one is being spoken
    return r.then(() => { if (id === this.line) this.sounding = false; else if (this.sounding) { this.talking = true; this.ch.setTalking(true); } });
  }
  private line = 0; private sounding = false;
  begin() { const live = super.begin(); this.voice.onSentence = null; this.sounding = false; this.ch.viseme = null; if (this.poking) this.poking = false; return live; }
  async leave(gait: AnimName, live: () => boolean) {
    this.floor = null;
    if (this.place.kind === 'desktop' && !this.stays) return super.leave(gait, live);
    this.setState('leaving'); this.bubble.hide();
    if (this.place.kind === 'room') this.route(this.place.spots?.find((s) => s.id !== this.spot) ?? this.place.spots?.[0]);
    const to = this.place.kind === 'room' ? this.standX() : Math.min(this.stage.worldW / 2 - 0.9, this.x + 1.1);
    if (!(await this.turnTo(this.place.kind === 'room' ? FACE_RIGHT : to >= this.x ? FACE_RIGHT : -FACE_RIGHT, true)) || !live()) return;
    if (!(await this.walkTo(to, gait)) || !live()) return;
    this.setMood('neutral'); this.play('idle');
    if (!(await this.turnTo(0)) || !live()) return;
    this.rest();
  }
  /** Angles are the original's: 0 faces the user, +90° faces right along the path. `along`: keep it relative to the path. */
  turnTo(yaw: number, along = false): Promise<boolean> {
    if (this.place.kind === 'room' && this.state === 'reacting' && Math.abs(yaw - FACE_RIGHT) < 1e-6) { const s = (this.place.spots ?? []).filter((q: Spot) => q.id !== this.spot); if (s.length) this.route(pick(s)); return super.turnTo(FACE_RIGHT); }      // the part-way walk of a sad goodbye
    if (this.place.kind !== 'room' || along || Math.abs(Math.abs(yaw) - FACE_RIGHT) < 1e-6) return super.turnTo(yaw);
    return this.turnWorld((this.place.toUser?.() ?? 0) + yaw);
  }
  private turnWorld(w: number): Promise<boolean> { let y = w - (this.place.track?.rotation.y ?? 0); y = Math.atan2(Math.sin(y), Math.cos(y)); return super.turnTo(y); }
  walkTo(x: number, gait: AnimName): Promise<boolean> {
    if (this.place.kind !== 'room') return super.walkTo(x, gait);
    return this.walkLegs(this.state === 'reacting' ? this.path.x * 0.5 : x, gait);
  }
  /** The original's walk, leg after leg, around the furniture. The sad goodbye goes only part of the first leg. */
  private async walkLegs(x: number, gait: AnimName): Promise<boolean> {
    const run = this.run, part = this.state === 'reacting';
    if (!(await super.walkTo(x, gait)) || run !== this.run) return false;
    if (part) return true;
    while (this.legs.length) {
      this.lay(this.legs.shift()!);
      if (this.path.x > 0.02 && (!(await super.walkTo(this.path.x, gait)) || run !== this.run)) return false;
    }
    if (this.goal?.id) this.spot = this.goal.id;
    return true;
  }
  /** 0..1 across the screen, if the user has put her somewhere. */
  home: number | null = null;
  standX(): number { return this.place.kind === 'room' ? this.path.x : this.home !== null ? Math.max(-this.stage.worldW / 2 + 0.7, Math.min(this.stage.worldW / 2 - 0.7, this.stage.worldX(this.home))) : super.standX(); }
  appear() {
    if (this.place.kind !== 'room') { super.appear(); return; }
    // from the right-hand edge of the room, towards wherever the path leads
    const t = this.place.track!, s = this.goal ?? { x: 0, z: 0 };
    t.position.set(2.2, 0, 0.35); t.rotation.y = 0; this.x = 0; this.yaw = this.yawT = -FACE_RIGHT; this.route(s as Spot);
    this.ch.object3d.visible = true; this.ch.resetPhysics(); this.bridge.setVisible(true);
  }
  private goal: { x: number; z: number; id?: string } | null = null;
  private meetingSpot() { return this.place.spots?.find((s) => s.id === 'center') ?? this.place.spots?.[0]; }
  private at(s: Spot) { const k = this.place.scale ?? 1, t = this.place.track!; t.position.set(s.x / k, 0, s.z / k); t.rotation.y = 0; this.x = 0; this.path = { x: 0, z: 0 }; this.yaw = this.yawT = s.face; this.spot = s.id; this.ch.object3d.position.set(0, 0, 0); this.ch.setFacing(this.yaw); this.ch.resetPhysics(); if (this.state === 'hidden') this.state = 'resting'; }
  /** Lays the original's one-dimensional walk along a line across the room: the line turns, she does not jump and keeps facing where she faced. */
  private route(s: { x: number; z: number; id?: string } | undefined) {
    const t = this.place.track; if (!t || !s) return;
    this.goal = s;
    const k = this.place.scale ?? 1, me = new THREE.Vector3(this.x, 0, 0).applyAxisAngle(UP, t.rotation.y).add(t.position), way = this.place.nav?.way({ x: me.x * k, z: me.z * k }, s) ?? [s];
    this.lay(way[0] ?? { x: me.x * k, z: me.z * k }); this.legs = way.slice(1);
    this.spot = way.length && s.id && this.path.x < 0.05 && !this.legs.length ? s.id : '';
  }
  private legs: P2[] = [];
  private lay(s: P2) {
    const t = this.place.track!, k = this.place.scale ?? 1, p = new THREE.Vector3(this.x, 0, 0).applyAxisAngle(UP, t.rotation.y).add(t.position), gx = s.x / k, gz = s.z / k, dx = gx - p.x, dz = gz - p.z, d = Math.hypot(dx, dz), old = t.rotation.y, now = d > 0.02 ? Math.atan2(-dz, dx) : old;
    t.position.set(p.x, 0, p.z); t.rotation.y = now; this.x = 0; this.path = { x: d, z: 0 };
    const keep = (y: number) => { const v = y + old - now; return Math.atan2(Math.sin(v), Math.cos(v)); };
    this.yaw = keep(this.yaw); this.yawT = keep(this.yawT);
    this.ch.object3d.position.set(0, 0, 0); this.ch.setFacing(this.yaw);
  }
  /** The original gives the brain 1.5 s and then plays its default words. Here that could celebrate something that was never saved, so she waits for the truth. */
  async reply(alarmId: number, a: string) {
    const run = this.run, r = await Promise.race([this.bridge.respond(alarmId, a).catch(() => ({ lines: [], failed: true })), sleep(15000).then(() => ({ lines: [], failed: true }))]);
    if (!r.failed || run !== this.run) return r;
    const rem = this.asked!, live = this.begin();      // ends the original's scene before it reacts
    this.reminder = rem; this.setState('waiting'); this.setMood('sad'); this.play('idle');
    void this.say('Oh no.', 'I could not save that. Shall we try again?').then(() => { if (!live()) return; this.setMood('neutral'); this.waitingSince = performance.now(); this.since = 0; this.bubble.use(rem.actions ?? null); this.bubble.showButtons((x: string) => void this.answer(x)); });
    return r;
  }
  private glad: number[] = [];
  private asked: PlatformReminder | null = null;
  dispose() { this.begin(); this.bubble.hide(); this.state = 'hidden'; }
  get walkSpeed() { return WALK; }
}
const UP = new THREE.Vector3(0, 1, 0), HEAD = new THREE.Vector3();
