import type { Base } from '../shared/avatarRecord';
import type { Profile } from '../shared/profile';
import { chooseVoice, pieces, type VoiceInfo } from '../shared/voice';

/** All speech in every window goes through here: conversation, greetings, reminders, previews, the desktop companion. */
export type VoiceSettings = Profile['companion']['voice'];
/** `envelope`: how loud the real sound is, every 10 ms, 0..1. The lips follow it. */
export interface Utterance { onSentence?(text: string, seconds: number, envelope: Float32Array, index: number): void }
export type Spoken = { ok: true; note: string | null } | { ok: false; error: string };
let ctx: AudioContext | null = null, gain: GainNode, tap: AnalyserNode, session = 0, sources: AudioBufferSourceNode[] = [], finish: (() => void) | null = null;
/** The clock of the sound itself: it stands still while the sound is paused. */
export const soundClock = () => ctx ? ctx.currentTime : performance.now() / 1000;
let busy = 0;
/** true while speech is being made */
export const preparing = () => busy > 0;
// the time one piece takes: a fixed part and a part for each character, learned as it speaks
let fixed = 260, per = 30;
const guess = (n: number) => fixed + per * n;
const timed = async (t: string, id: string, rate: number, tail: number, emo = '') => {
  busy++; const t0 = performance.now(), r = await window.kannamma.sayVoice(t, id, rate, tail, false, emo).finally(() => { busy--; }), ms = performance.now() - t0;
  if (r.ok && ms > 60 && t.length > 4) { const k = Math.min(3, ms / guess(t.length)); fixed = Math.min(900, Math.max(120, fixed * (0.75 + 0.25 * k))); per = Math.min(95, Math.max(14, per * (0.75 + 0.25 * k))); }
  return r;
};
const audio = () => { if (!ctx) { ctx = new AudioContext({ latencyHint: 'interactive' }); gain = ctx.createGain(); tap = ctx.createAnalyser(); tap.fftSize = 4096; gain.connect(tap); tap.connect(ctx.destination); (window as unknown as { __audio: unknown }).__audio = { tap, ctx, said: [] }; } return ctx; };
function envelope(x: Float32Array, rate: number) {
  const n = Math.round(rate / 100), out = new Float32Array(Math.ceil(x.length / n)); let top = 0.02;
  for (let i = 0; i < out.length; i++) { let e = 0, k = Math.min(n, x.length - i * n); for (let j = 0; j < k; j++) e += x[i * n + j]! ** 2; out[i] = Math.sqrt(e / Math.max(1, k)); top = Math.max(top, out[i]!); }
  for (let i = 0; i < out.length; i++) out[i] = Math.min(1, out[i]! / (top * 0.62));
  return out;
}
export async function speak(text: string, v: VoiceSettings, base: Base, cb: Utterance = {}, emo = ''): Promise<Spoken> {
  stopSpeaking();
  const t00 = performance.now(), id = ++session, parts = pieces(text);
  if (!parts.length) return { ok: true, note: null };
  const list: VoiceInfo[] = await window.kannamma.listVoices(), broken = new Set<string>(), tail = (i: number) => /[.!?]["')]?$/.test(parts[i]!) ? 0.14 : 0.05;
  let c = chooseVoice(list, v, base), first = null as Awaited<ReturnType<typeof window.kannamma.sayVoice>> | null;
  // a voice that cannot speak is set aside; the next one has the same gender, or nothing is said
  while (c.voice) { first = await timed(parts[0]!, c.voice.id, v.rate, tail(0), emo); if (first.ok || id !== session) break; broken.add(c.voice.id); c = chooseVoice(list, v, base, broken); }
  if (id !== session) return { ok: true, note: null };
  if (!c.voice || !first?.ok) return { ok: false, error: c.note ?? 'Nothing could be spoken.' };
  const a = audio(), voice = c.voice;
  await a.resume();
  gain.gain.value = v.volume;
  // The pieces are made one after another in the background. Speaking starts as soon as no later piece is expected to come late.
  type R = Awaited<ReturnType<typeof timed>>;
  const made: (R | null)[] = [first], jobs: Promise<R>[] = [Promise.resolve(first)];
  for (let i = 1; i < parts.length; i++) jobs.push(jobs[i - 1]!.then(async (p): Promise<R> => { if (id !== session || !p.ok) return { ok: false, error: 'Stopped.' }; const r = await timed(parts[i]!, voice.id, v.rate, tail(i), emo); made[i] = r; return r; }));
  const secs = (r: R | null | undefined) => r?.ok ? r.pcm.byteLength / 2 / r.rate : 0;
  for (let k = 1; k < parts.length; k++) {
    let buffered = made.reduce((n, r) => n + secs(r), 0), work = 0, late = false;
    for (let m = k; m < parts.length; m++) { work += guess(parts[m]!.length) * 1.1 / 1000; if (work > buffered + (m === 1 && secs(first) < 1.3 && /[.!?]$/.test(parts[0]!) ? 1.0 : 0.12)) late = true;      // after a short opener ("Of course.") a breath is natural
      buffered += parts[m]!.length * 0.058 / v.rate; }
    if (!late) break;
    if (!(await jobs[k]!).ok || id !== session) break;
  }
  if (id !== session) return { ok: true, note: null };
  let at = 0;
  for (let i = 0; i < parts.length; i++) {
    const r = await jobs[i]!;
    if (id !== session) return { ok: true, note: null };
    if (!r.ok) return { ok: false, error: r.error };
    const pcm = new Int16Array(r.pcm.buffer, r.pcm.byteOffset, r.pcm.byteLength >> 1);
    if (!pcm.length) continue;
    const b = a.createBuffer(1, pcm.length, r.rate), ch = b.getChannelData(0);
    for (let k = 0; k < pcm.length; k++) ch[k] = pcm[k]! / 32768;
    const s = a.createBufferSource(), env = envelope(ch, r.rate); s.buffer = b; s.connect(gain);
    const gap = at ? Math.max(0, a.currentTime - at) : 0;      // how late this piece is; the tests read it
    at = Math.max(at, a.currentTime + 0.01);
    s.start(at); sources.push(s);
    (window as unknown as { __audio: { said: unknown[] } }).__audio.said.push({ emo, id: r.id, gender: voice.gender, text: parts[i], seconds: b.duration, gap, volume: v.volume, perChar: Math.round(per), waited: i ? 0 : Math.round(performance.now() - t00) });
    const wait = at - a.currentTime + (a.outputLatency || 0), done = new Promise<void>((ok) => { s.onended = () => ok(); });
    setTimeout(() => { if (id === session) cb.onSentence?.(parts[i]!, b.duration, env, i); }, Math.max(0, wait * 1000));
    at += b.duration;
    await Promise.race([done, new Promise<void>((ok) => { finish = ok; })]);
    sources = sources.filter((x) => x !== s);
    if (id !== session) return { ok: true, note: null };
  }
  return { ok: true, note: c.note };
}
export function stopSpeaking() { session++; if (busy) window.kannamma.cancelVoice(); for (const s of sources) { try { s.stop(); } catch { /* already ended */ } } sources = []; finish?.(); finish = null; }
/** Gets the voice ready while there is still time: at the start, when the user begins to type, when the microphone opens. Costs nothing if it already is. */
export async function warmVoice(v: VoiceSettings, base: Base) { if (!v.enabled) return; const c = chooseVoice(await window.kannamma.listVoices(), v, base); if (c.voice) void window.kannamma.warmVoice(c.voice.id, v.rate); }
