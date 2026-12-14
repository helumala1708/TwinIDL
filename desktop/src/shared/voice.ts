import type { Base } from './avatarRecord';
import type { Profile } from './profile';

export type Gender = 'feminine' | 'masculine';
/** `gender` is verified: reported by Windows for its voices, measured on real audio for the natural ones. Never guessed from a position in a list. */
export interface VoiceInfo { id: string; name: string; gender: Gender; lang: string; accent: string; natural: boolean }
export type Said = { ok: true; id: string; rate: number; pcm: Uint8Array } | { ok: false; error: string };
export type Choice = { voice: VoiceInfo; note: string | null } | { voice: null; note: string };
export const wantedGender = (v: Profile['companion']['voice'], base: Base): Gender => v.gender === 'auto' ? base : v.gender;
const DEFAULTS: Record<Gender, string[]> = { feminine: ['kokoro:af_heart', 'kokoro:af_bella', 'kokoro:af_sarah', 'kokoro:bf_emma'], masculine: ['kokoro:am_michael', 'kokoro:am_fenrir', 'kokoro:bm_george'] };
/** The one place a voice is chosen. Whatever is missing, the gender never changes: the result is a voice of the wanted gender, or silence and a reason. */
export function chooseVoice(list: VoiceInfo[], v: Profile['companion']['voice'], base: Base, broken: ReadonlySet<string> = new Set()): Choice {
  const g = wantedGender(v, base), ok = list.filter((x) => x.gender === g && !broken.has(x.id));
  const exact = v.voiceId ? ok.find((x) => x.id === v.voiceId) : undefined;
  if (exact) return { voice: exact, note: null };
  const english = ok.filter((x) => x.lang.startsWith('en'));
  const d = DEFAULTS[g].map((id) => ok.find((x) => x.id === id)).find(Boolean) ?? english[0] ?? ok[0];
  if (!d) return { voice: null, note: `No ${g} voice is available on this computer, so nothing is spoken. Choose another voice in Settings, Voice.` };
  return { voice: d, note: v.voiceId || broken.size ? `The chosen voice is not available. Using ${d.name}, also ${g}.` : null };
}
const SOUNDS = ['happy', 'excited', 'playful', 'sad', 'caring', 'calm', 'surprised', 'disagree', 'annoyed', 'thinking'];
/** Faces the Director uses that are feelings in the voice too. */
const FACE: Record<string, string> = { shocked: 'surprised', stern: 'disagree', encouraging: 'caring', concerned: 'caring' };
/** What the voice is told: "surprised/playful/0.6", or nothing for the plain voice. Gentle, unless a strength is given: not every line is a performance. */
export function delivery(feel: string, style = '', strength?: number): string {
  const f = FACE[feel] ?? feel; if (!SOUNDS.includes(f)) return '';
  return `${f}/${/^[a-z_]{0,14}$/.test(style) ? style : ''}/${Math.min(1, Math.max(0.2, Number.isFinite(strength) ? strength! : 0.65)).toFixed(2)}`;
}
/** Short pieces, so the first is heard soon and the next is ready before it ends. */
export function sentences(text: string): string[] {
  const out: string[] = [];
  for (const s of text.trim().split(/(?<=[.!?])\s+/)) {
    if (!s) continue;
    const last = out[out.length - 1];
    if (last !== undefined && ((last.length < 25 && last.length + s.length < 110) || last.length < 4 || /\b(Mr|Mrs|Ms|Dr|St)\.$|\b[ap]\.m\.$/i.test(last))) out[out.length - 1] = `${last} ${s}`; else out.push(s);
  }
  return out;
}
/** What is made and heard one after another: whole sentences, and long ones divided where a speaker would breathe. The first piece is short, so something is heard soon. */
export function pieces(text: string): string[] {
  const out: string[] = [];
  for (const s of text.trim().split(/(?<=[.!?]["')]?)\s+/)) {
    if (!s) continue;
    const last = out[out.length - 1];
    if (last !== undefined && (last.length < 4 || /\b(Mr|Mrs|Ms|Dr|St)\.$|\b[ap]\.m\.$/i.test(last))) { out[out.length - 1] = `${last} ${s}`; continue; }
    let rest = s;
    for (;;) {
      const limit = out.length ? 64 : 40; if (rest.length <= limit + 14) break;
      let at = -1;
      for (const m of rest.matchAll(/[,;:\u2014]\s+|\s+(?=(?:and|or|but|so|because|when|while|which|that|if)\s)/g)) { const e = m.index! + m[0].trimEnd().length; if (e >= 12 && e <= limit && rest.length - e >= 12) at = e; else if (e > limit) { if (at < 0 && e < limit + 24 && rest.length - e >= 12) at = e; break; } }
      if (at < 0) break;
      out.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}
