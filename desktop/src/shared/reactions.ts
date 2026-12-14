import type { Profile } from './profile';

export const hello = (p: Profile, name: string) => p.companion.speaking === 'quiet' ? '' : HELLO[p.companion.personality].replace('{n}', name);
/** Every companion, feminine or masculine, introduces itself as the user's twin, never by a name of its own. */
export const INTRO = 'I am your twin. Welcome to TwinIDL.';
const HELLO: Record<Profile['companion']['personality'], string> = { gentle: `Hello, {n}. ${INTRO}`, cheerful: `Hi, {n}! ${INTRO}`, professional: `Hello, {n}. ${INTRO}`, playful: `There you are, {n}! ${INTRO}`, calm: `Hello, {n}. ${INTRO}`, motivational: `Hi, {n}. ${INTRO} Let us go.` };
// ------------------------------------------------------------------ lip synchronisation
const PAIR: [RegExp, string][] = [[/^(oo|ou|ow|ew|ue)/, 'oo'], [/^(ee|ea|ie|ei|ey)/, 'ee'], [/^(oa|oe|au|aw|oy|oi)/, 'oh'], [/^(ai|ay)/, 'ih'], [/^(ph)/, 'fv'], [/^(th)/, 'th'], [/^(sh|ch|zh)/, 's'], [/^qu/, 'oo'], [/^[mbp]/, 'mbp'], [/^[fv]/, 'fv'], [/^[wu]/, 'oo'], [/^o/, 'oh'], [/^a/, 'aa'], [/^e(?=$)/, 'rest'], [/^e/, 'ih'], [/^[iy]/, 'ih'], [/^l/, 'l'], [/^r/, 'r'], [/^[szcjx]/, 's'], [/^[dtnkgh]/, 'th']];
export interface Cue { at: number; shape: string; level: number }
const VOWEL = new Set(['aa', 'ee', 'ih', 'oh', 'oo']);
/** Mouth shapes for one word, spread over its estimated duration. The voice gives word timing but no sound, so shapes come from spelling. */
export function visemes(word: string): string[] {
  let s = word.toLowerCase().replace(/[^a-z]/g, ''), out: string[] = [];
  while (s) { const hit = PAIR.find(([re]) => re.test(s)); const n = hit ? s.match(hit[0])![0].length : 1; if (hit && hit[1] !== 'rest' && out[out.length - 1] !== hit[1]) out.push(hit[1]); s = s.slice(n); }
  if (!out.length && /\d/.test(word)) out = ['ih', 's', 'oh'];
  return out;
}
export function wordCues(word: string, rate: number): Cue[] {
  const v = visemes(word);
  if (!v.length) return [];
  const w = v.map((x) => VOWEL.has(x) ? 1.5 : 1), total = Math.max(0.12, (0.062 * w.reduce((a, b) => a + b, 0) + 0.03) / rate), sum = w.reduce((a, b) => a + b, 0);
  let t = 0;
  const out = v.map((shape, i) => { const c = { at: t, shape, level: VOWEL.has(shape) ? 0.9 : 0.75 }; t += total * w[i]! / sum; return c; });
  out.push({ at: t, shape: 'rest', level: 0 });
  return out;
}
/** Timing for a whole sentence, used until (or unless) the voice reports where each word starts. */
export function sentenceCues(text: string, rate: number): Cue[] {
  let t = 0.05; const out: Cue[] = [];
  for (const m of text.matchAll(/[A-Za-z0-9']+|[.,!?;:]/g)) { if (/^[.,!?;:]$/.test(m[0])) { t += (m[0] === ',' ? 0.16 : 0.34) / rate; continue; } const c = wordCues(m[0], rate); for (const x of c) out.push({ ...x, at: x.at + t }); t += (c.length ? c[c.length - 1]!.at : 0.1) + 0.035 / rate; }
  return out;
}
