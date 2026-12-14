import { useEffect, useRef, useState } from 'react';
import { masculineRecord, emptyRecord, originalRecord, type AvatarRecord } from '../shared/avatarRecord';
import type { VoiceInfo } from '../shared/voice';
import { speak, stopSpeaking } from './speech';

type Go = { page(p: string): void; record(r: AvatarRecord): void; theme(t: string): void };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => boolean, ms = 30000) => { for (const t = Date.now() + ms; Date.now() < t; await wait(150)) if (f()) return true; return false; };
interface W { __world?: { actor: { busy: boolean; avatar: { base: string }; gesture(c: string, s?: number): Promise<void> } | null; canvas: HTMLCanvasElement }; __performer?: { converse(t: string): Promise<void>; lastLine: string } }
const w = () => window as unknown as W, api = (m: string, p: string, b?: unknown) => window.kannamma.api(m, p, b);
const here = (who: string, base?: string) => until(() => w().__world?.canvas.dataset.who === who && (!base || w().__world?.actor?.avatar.base === base));
const say = async (t: string) => { await until(() => !!w().__performer, 8000); await w().__performer?.converse(t); };
const wave = () => { const a = w().__world?.actor; if (a) void a.gesture('wave'); };
const ask = (t: string) => { window.dispatchEvent(new CustomEvent('kannamma:ask', { detail: t })); };
/** A sample face, made by numbers. It is nobody's photograph. */
const SAMPLE: AvatarRecord = { ...emptyRecord('feminine'), identity: { weights: { 'face.width': 0.45, 'jaw.width': 0.35, 'nose.width': 0.3, 'eye.size': 0.25, 'cheek.volume': 0.3 }, residual: null }, body: { waist: -0.15, shoulders: 0.1 }, hair: { style: 'short-wavy' } };
interface Step { title: string; text: string; note?: string; run(g: Go, live: () => boolean): Promise<void> }
export const STEPS: Step[] = [
  { title: 'Meet Kannamma', text: 'The heart of the app: an animated companion who welcomes you and keeps you company.', run: async (g) => { g.record(originalRecord()); g.page('Stage'); await here('kannamma'); wave(); await say('I am your twin. Welcome to TwinIDL.'); } },
  { title: 'Feminine or masculine', text: 'You choose who is with you. It is never guessed.', run: async (g, live) => { g.page('Stage'); g.record(masculineRecord()); await here('procedural', 'masculine'); wave(); await wait(4200); if (live()) { g.record(originalRecord()); await here('kannamma'); } } },
  { title: 'A companion of your own', text: 'From one photograph, or shaped by hand. Read on this computer and never saved.', note: 'Shown with a sample face made from numbers, not a photograph. Likeness has not been tested with real people.', run: async (g) => { g.page('Stage'); g.record(SAMPLE); await here('procedural', 'feminine'); wave(); } },
  { title: 'Five worlds', text: 'Rebel, Noir, Muse, Bloom and Dream. The room changes; the companion never does.', run: async (g, live) => { g.page('Stage'); g.record(originalRecord()); await here('kannamma'); for (const t of ['rebel', 'noir', 'muse', 'bloom', 'dream']) { if (!live()) return; g.theme(t); await until(() => w().__world?.canvas.dataset.scene === t, 8000); await wait(2600); } if (live()) g.theme('bloom'); } },
  { title: 'Wardrobe', text: 'Personalized companions dress for every world. Kannamma keeps her own clothes.', run: async (g, live) => { g.page('Stage'); const o = await (await fetch('avatar/neutral/wardrobe/outfits.json')).json() as Record<string, Record<string, string>>; for (const t of ['rebel', 'noir', 'dream']) { if (!live()) return; g.theme(t); g.record({ ...SAMPLE, outfit: Object.fromEntries(Object.entries(o[t] ?? {}).map(([s, id]) => [s, { id }])) }); await here('procedural', 'feminine'); await wait(4200); } } },
  { title: 'A voice you choose', text: 'Natural voices that run on this computer. These are samples; nothing is chosen for you.', run: async (g, live) => { g.page('Stage'); g.theme('bloom'); g.record(originalRecord()); await here('kannamma'); const l: VoiceInfo[] = await window.kannamma.listVoices(); for (const n of ['Heart', 'Emma', 'Michael']) { const v = l.find((x) => x.name === n && x.natural); if (!v || !live()) continue; await speak(`Hello, this is ${n}. How do I sound?`, { gender: v.gender, voiceId: v.id, rate: 1, volume: 0.9, enabled: true }, 'feminine'); } } },
  { title: 'Natural conversation', text: 'Say it your way. With a language model on this computer she also talks freely; without one she still understands your day.', run: async (g) => { g.page('Home'); await wait(600); ask('What should I work on next?'); } },
  { title: 'Reminders in your own words', text: 'She does it first, and then tells you what really happened.', run: async (g) => { g.page('Home'); await wait(400); ask('Could you make sure I call my mother at 7 pm?'); } },
  { title: 'On your desktop', text: 'She can stay on your desktop while you work. Clicks beside her go to what is underneath.', run: async () => { await window.kannamma.setCompanionVisible(true); } },
  { title: 'She knows when to wait', text: 'During focus a reminder is held. When focus ends, it appears.', note: 'A sample reminder is due now; watch "Waiting for you".', run: async (g, live) => { await window.kannamma.setCompanionVisible(false); g.page('Home'); await api('POST', '/v1/focus', { minutes: 25 }); await api('POST', '/v1/items', { kind: 'reminder', type: 'reminder', title: 'Sample: stretch for a minute', due: Date.now() / 1000 - 1 }); await say('You are in focus now, so I am keeping this to myself.'); await wait(5000); if (!live()) return; await api('POST', '/v1/focus', {}); await say('Focus is over. Here is what I kept for you.'); } },
];
export const isDemo = (email?: string) => !!email?.endsWith('@demo.invalid');
/** Guides an audience through the real app, in a temporary account that is deleted at the end. */
export function Demo({ go, onStart }: { go: Go; onStart?(): void }) {
  const [i, setI] = useState(-1), [busy, setBusy] = useState(false), run = useRef(0), s = STEPS[i];
  useEffect(() => { onStart?.(); return () => { run.current++; stopSpeaking(); }; }, []);
  const to = (n: number) => { const me = ++run.current; stopSpeaking(); setI(n); setBusy(true); void STEPS[n]!.run(go, () => run.current === me).catch(() => undefined).then(() => { if (run.current === me) setBusy(false); }); };
  const end = () => { run.current++; stopSpeaking(); void window.kannamma.endDemo(); };
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.target as HTMLElement).closest('input, textarea, select')) return; if (e.key === 'ArrowRight' || e.key === 'PageDown') { if (i < STEPS.length - 1) to(i + 1); } if (e.key === 'ArrowLeft' || e.key === 'PageUp') { if (i > 0) to(i - 1); } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); });
  return <><div className="demobadge" role="note">Demonstration. Sample data only: no email or calendar is connected.</div>
    <section className="demo" aria-label="Presentation" data-step={i} data-stage={i < 6 || undefined}>{s ? <><p className="eyebrow">{i + 1} of {STEPS.length}</p><h2>{s.title}</h2><p>{s.text}</p>{s.note && <p className="status">{s.note}</p>}</> : <><p className="eyebrow">Presentation</p><h2>A tour with Kannamma</h2><p>Ten short scenes, in the real app. Use the buttons or the arrow keys.</p></>}
      <div className="row">{i > 0 && <button id="demo-back" onClick={() => to(i - 1)}>Back</button>}{s && <button id="demo-again" onClick={() => to(i)}>Again</button>}{i < STEPS.length - 1 ? <button className="primary" id="demo-next" onClick={() => to(i + 1)}>{i < 0 ? 'Begin' : 'Next'}</button> : <button className="primary" onClick={end}>Finish</button>}<span className="grow" />{busy && <i className="dots" aria-label="Showing" />}<button className="quiet" id="demo-end" onClick={end}>End</button></div></section></>;
}
