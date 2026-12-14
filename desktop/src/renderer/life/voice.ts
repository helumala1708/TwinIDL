import { estimateMs, type SpeakOptions, type Voice } from '../../../engine/original/renderer/voice/voice';
import type { Profile } from '../../shared/profile';
import { sentenceCues, type Cue } from '../../shared/reactions';
import { chooseVoice, delivery, pieces } from '../../shared/voice';
import { soundClock, speak, stopSpeaking } from '../speech';
import type { LivingCharacter } from './character';

/** The original's Voice, spoken by the voice the user chose, with lips timed to each real sentence. It always resolves, as the original requires. */
export class NaturalVoice implements Voice {
  muted = false; onProblem: ((s: string) => void) | null = null;
  /** Called when a piece is really heard (0, 1, 2, ...). Gestures and faces wait for this. */
  onSentence: ((i: number, text: string) => void) | null = null;
  /** Said instead of what is shown, once: the short form of a long answer. */
  instead: string | null = null;
  /** How the next words are meant (see delivery()). Set by the Director together with the face. */
  emo = '';
  /** How much of what is being said has been heard, 0..1, by the clock of the sound. */
  onProgress: ((p: number) => void) | null = null;
  get audible() { return this.sound; }
  private raf = 0; private run = 0;
  constructor(private ch: LivingCharacter, private get: () => Profile | null, private aloud: () => boolean = () => true) {}
  private get sound() { const p = this.get(); return !this.muted && !!p?.companion.voice.enabled && this.aloud(); }
  /** While she is still walking in, or still saying something else, her next words are already being made. */
  prepare(text: string, emo = '') { const p = this.get(); if (!p || !this.sound) return; void window.kannamma.listVoices().then((l) => { const c = chooseVoice(l, p.companion.voice, this.ch.base); if (c.voice) for (const s of pieces(text)) void window.kannamma.sayVoice(s, c.voice.id, p.companion.voice.rate, /[.!?]["')]?$/.test(s) ? 0.14 : 0.05, true, emo); }); }
  /** The last words were cut off: what was not heard is not shown as said. */
  cut = false;
  cancel() { this.cut = true; this.run++; cancelAnimationFrame(this.raf); this.ch.viseme = null; stopSpeaking(); }
  async speak(text: string, o: SpeakOptions = {}): Promise<void> {
    if (this.instead) { text = this.instead; this.instead = null; }
    if (!text.trim() || o.signal?.aborted) return;
    const all = pieces(text).reduce((n, s) => n + s.length, 0) || 1, emo = this.emo || (o.sad ? delivery('caring') : ''); let before = 0;
    this.cut = false;
    const me = ++this.run, p = this.get(), end = () => { if (me === this.run) { cancelAnimationFrame(this.raf); this.ch.viseme = null; } o.onLevel?.(0); };
    const abort = () => { if (me === this.run) this.cancel(); };
    o.signal?.addEventListener('abort', abort, { once: true });
    const silent = async () => { this.onProgress?.(1);
      const list = pieces(text), all = text.length || 1; let t = 0;
      for (const [i, s] of list.entries()) { const ms = estimateMs(text, o.sad) * s.length / all; setTimeout(() => { if (me === this.run) { this.onSentence?.(i, s); this.lips(s, ms / 1000 - 0.05, me, o, null); } }, t); t += ms; }
      await Promise.race([new Promise((r) => setTimeout(r, estimateMs(text, o.sad))), new Promise((r) => o.signal?.addEventListener('abort', r, { once: true }))]);
    };
    try {
      if (!this.sound || !p) await silent();
      else {
        const v = { ...p.companion.voice, rate: p.companion.voice.rate }, guard = new Promise<'late'>((r) => setTimeout(() => r('late'), estimateMs(text, o.sad) * 2.2 + 16000));
        const r = await Promise.race([speak(text, v, this.ch.base, { onSentence: (s, sec, env, i) => { if (me === this.run) { this.onSentence?.(i, s); this.lips(s, sec - (/[.!?]$/.test(s) ? 0.17 : 0.08), me, o, env, [before / all, s.length / all]); before += s.length; } } }, emo), guard, new Promise<'abort'>((x) => o.signal?.addEventListener('abort', () => x('abort'), { once: true }))]);
        if (typeof r === 'object' && !r.ok && me === this.run) { this.onProblem?.(r.error); await silent(); }
      }
    } finally { o.signal?.removeEventListener('abort', abort); end(); }
  }
  /** The shapes come from the words, when and how far the mouth opens from the sound itself. */
  private lips(text: string, seconds: number, me: number, o: SpeakOptions, env: Float32Array | null, part?: [number, number]) {
    const c = sentenceCues(text, 1), last = c.length ? c[c.length - 1]!.at : 1, k = Math.max(0.1, seconds) / last, cues: Cue[] = c.map((x) => ({ ...x, at: x.at * k })), now = env ? soundClock : () => performance.now() / 1000, t0 = now();
    cancelAnimationFrame(this.raf);
    const f = () => {
      if (me !== this.run) return;
      const t = now() - t0; if (part) this.onProgress?.(Math.min(1, part[0] + part[1] * Math.min(1, t / Math.max(0.1, seconds)))); let q: Cue | null = null; for (const x of cues) { if (x.at > t) break; q = x; }
      const e = env ? Math.max(env[Math.min(env.length - 1, Math.floor(t * 100))] ?? 0, env[Math.min(env.length - 1, Math.floor(t * 100) + 3)] ?? 0) : 1, open = env ? (e < 0.06 ? 0 : 0.35 + 0.75 * e) : 1;
      this.ch.viseme = t > last * k + 0.05 ? null : q && open ? { shape: q.shape, level: Math.min(1, q.level * open) } : { shape: 'rest', level: 0 };
      o.onLevel?.((q?.level ?? 0) * Math.min(1, open)); if (this.ch.viseme || part && t < seconds) this.raf = requestAnimationFrame(f);
    };
    this.raf = requestAnimationFrame(f);
  }
}
