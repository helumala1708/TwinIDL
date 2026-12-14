import { cloudText, type Cloud } from './pages/Intelligence';
import { useEffect, useRef, useState } from 'react';
import type { Focus, Notice } from '../shared/items';
import type { Profile, User } from '../shared/profile';
import { isDemo } from './Demo';
import { Recorder } from './microphone';
import type { PlatformDirector } from './life/director';
import { host } from './life/host';
import { hello } from '../shared/reactions';
import { warmVoice } from './speech';
import { delivery } from '../shared/voice';
import { useWorld } from './WorldView';
import { avatarMissing } from './avatar/missing';

interface Answer { note?: string; by?: string; text: string; intent: string; mood?: 'happy' | 'attentive'; clip?: string; seconds?: number; spot?: string; options?: string[]; leave?: boolean; quiet?: boolean; event?: 'completed' | 'milestone'; page?: string }
let greeted = false;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The conversation in the room: what is said, the character saying it, and its reactions to what happens in the app. */
export function Talk({ user, profile, notices, onGo, show }: { user: User; profile: Profile; notices: Notice[]; onGo(p: string): void; show: boolean }) {
  const world = useWorld(), [line, setLine] = useState(''), [said, setSaid] = useState(''), [heard, setHeard] = useState(''), [text, setText] = useState(''), [options, setOptions] = useState<string[]>([]), [state, setState] = useState<'idle' | 'listening' | 'thinking' | 'speaking'>('idle'), [note, setNote] = useState(''), perf = useRef<PlatformDirector | null>(null), rec = useRef(new Recorder()), bubble = useRef<HTMLDivElement>(null), live = useRef({ profile, focus: false, quiet: false, name: user.name.split(' ')[0]! });
  const shown = useRef(show); shown.current = show;
  live.current.profile = profile; live.current.name = user.name.split(' ')[0]!;
  useEffect(() => {      // follow the character that is in the room now
    let since = 0;
    const t = setInterval(() => {
      // the greeting is spent only when it can be seen: the character present on the visible page for 900 ms
      if (!greeted && !isDemo(user.email) && perf.current && shown.current) { since ||= Date.now(); if (Date.now() - since >= 900) { greeted = true; const l = hello(live.current.profile, live.current.name); host.aloud = true; if (live.current.focus || live.current.quiet) { /* not now */ } else if (l) void perf.current.converse(l, 'happy', 'wave'); else void perf.current.event('app.open'); } } else since = 0;
      const a = world?.actor?.director ?? null;
      if (perf.current === a) return;
      if (perf.current) { perf.current.onLine = null; perf.current.onReveal = null; }
      perf.current = a;
      (window as unknown as { __performer?: PlatformDirector | null }).__performer = a;
      host.onProblem = setNote;
      if (a) { a.onLine = setLine; a.onReveal = setHeard; since = 0; }
      window.kannamma.roomReady(!!a);
    }, 200);
    return () => { clearInterval(t); window.kannamma.roomReady(false); perf.current = null; };
  }, [world]);
  // the real brain: the same commands the desktop gets, played by the same Director in the room
  useEffect(() => window.kannamma.onCommand((c) => { host.aloud = c.type !== 'show' || live.current.profile.interruption.voiceNotifications; perf.current?.command(c); if (c.type === 'show') onGo('Home'); }), []);
  useEffect(() => window.kannamma.onMind((m) => { host.focus = m.focus; host.quiet = m.quiet; }), []);
  useEffect(() => { const f = (e: PointerEvent) => { const d = perf.current; if (d && !d.ch.overlay) d.ch.lookAt(['resting', 'waiting'].includes(d.state) ? { x: e.clientX, y: e.clientY } : null); }; addEventListener('pointermove', f); return () => removeEventListener('pointermove', f); }, []);
  useEffect(() => {      // a click on her in the room is a poke
    const c = world?.canvas; if (!c) return;
    let p: { x: number; y: number } | null = null;
    const dn = (e: PointerEvent) => { p = { x: e.clientX, y: e.clientY }; }, up = (e: PointerEvent) => { const d = perf.current, h = world!.headOnScreen(), f = d && world!.footOnScreen(); if (p && d && h && f && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6 && Math.abs(e.clientX - h.x) < (f.y - h.y) * 0.17 && e.clientY > h.y && e.clientY < f.y) void d.poke(); p = null; };
    c.addEventListener('pointerdown', dn); c.addEventListener('pointerup', up); return () => { c.removeEventListener('pointerdown', dn); c.removeEventListener('pointerup', up); };
  }, [world]);
  host.profile = profile; host.userName = user.name.split(' ')[0]!;
  const turn = useRef(0);
  const [cl, setCl] = useState<Cloud | null>(null);
  useEffect(() => { if (profile.ai.provider !== 'external') { setCl(null); return; } if (state !== 'idle') return; const f = () => { void window.kannamma.api('GET', '/v1/ai').then((r) => { if (r.status === 200) setCl((r.data as { groq: Cloud | null }).groq); }); }; f(); const t = setInterval(f, 15000); return () => clearInterval(t); }, [profile.ai.provider, state]);
  const asking = useRef<(s: string) => void>(() => undefined);
  useEffect(() => { const h = (e: Event) => asking.current((e as CustomEvent<string>).detail); addEventListener('kannamma:ask', h); return () => removeEventListener('kannamma:ask', h); }, []);
  useEffect(() => () => rec.current.cancel(), []);
  const focus = useRef<Focus | null>(null), done = useRef<number | null>(null), known = useRef(new Set<string>());
  useEffect(() => {      // what happens in the app reaches the character through the reaction engine only
    const load = async () => {
      const r = await window.kannamma.api('GET', '/v1/today');
      if (r.status !== 200) return;
      const d = r.data as { focus: Focus | null; gladToday: number; quiet: boolean; tasks: { due: number | null }[]; now: number };
      live.current.focus = host.focus = !!d.focus; live.current.quiet = host.quiet = d.quiet;
      if (!!d.focus !== !!focus.current) { const was = focus.current; focus.current = d.focus; if (was !== null || d.focus) void perf.current?.event(d.focus ? 'focus.start' : 'focus.end'); if (d.focus) perf.current?.hush(); }
      if (done.current !== null && d.gladToday > done.current) { const left = d.tasks.filter((t) => t.due && t.due < d.now + 43200).length; void perf.current?.event((!left && d.gladToday >= 3) || d.gladToday % 10 === 0 ? 'milestone' : 'completed'); }
      done.current = d.gladToday;
    };
    void load();
    const i = setInterval(() => void load(), 15000), off = window.kannamma.onChanged(() => void load());
    return () => { clearInterval(i); off(); };
  }, [JSON.stringify(profile.interruption)]);      // quiet hours changed in Settings count at once, not up to 15 s later
  useEffect(() => {
    for (const n of notices) known.current.add(n.id);      // cards; what deserves her comes through the brain
  }, [notices]);
  useEffect(() => window.kannamma.onCamera((e) => { if (e === 'wave') void perf.current?.event('gesture.wave'); if (e === 'dismiss') perf.current?.hush(); if (e === 'back' && !live.current.focus) void perf.current?.event('presence.back'); }), []);
  useEffect(() => {      // the bubble stays near the head
    if (!world) return;
    const f = () => { const p = world.headOnScreen(), b = bubble.current; if (p && b) { b.style.left = `${Math.round(p.x)}px`; b.style.top = `${Math.round(Math.max(96, p.y - 24))}px`; } };
    world.onFrame = f;
    return () => { if (world.onFrame === f) world.onFrame = null; };
  }, [world]);
  useEffect(() => { if (!line || state === 'speaking') return; const t = setTimeout(() => setLine(''), 7000); return () => clearTimeout(t); }, [line, state]);
  const ask = async (s: string) => {
    s = s.trim();
    if (!s) return;
    const me = ++turn.current;      // a late end of an older answer must not touch this one
    setText(''); setSaid(s); setHeard(''); setOptions([]); setState('thinking');
    perf.current?.hush();
    void perf.current?.event('thinking');
    host.aloud = true;
    const p = perf.current, actor = world?.actor ?? null;
    let chain: Promise<unknown> = Promise.resolve();
    const [r] = await Promise.all([window.kannamma.chat(s, (x) => {      // a sentence of the language model: said while the next one is still being written
      if (me !== turn.current || !p) return;
      setState('speaking'); (p.voice as { prepare?(t: string, emo: string): void }).prepare?.(x.part, delivery(x.emotion, x.style, x.intensity));
      chain = chain.then(() => me === turn.current ? p.converse(x.part, x.emotion as 'neutral', undefined, true, undefined, { style: x.style, intensity: x.intensity }) : undefined);
    }), pause(90)]);
    if (me !== turn.current) return;
    const a = r.data as Answer & { error?: string; emotion?: string; spoken?: number; speak?: string };
    if (r.status !== 200) { setState('idle'); setNote(a?.error ?? 'That did not work.'); void perf.current?.event('idle'); return; }
    setOptions(a.options ?? []); setNote(a.note ? `${a.note} This is the short answer.` : '');
    setState('speaking');
    if (a.spoken && p) { await chain; if (me === turn.current) { p.lastLine = a.text; p.settle_(); } }
    else {
      const spot = a.spot && actor ? world?.spots.find((x) => x.id.startsWith(a.spot!) || a.spot === 'bed' && x.id.startsWith('bed') || a.spot === 'sofa' && x.id === 'lounge') : undefined;
      if (spot && p) { void p.event('idle'); p.lastLine = a.text; setLine(a.text); const walk = actor!.walkTo(spot.id); await p.converse(a.text, 'neutral'); await walk; }
      else if (p) await p.converse(a.text, (a.emotion ?? 'neutral') as 'neutral', profile.companion.animation >= 0.1 && a.clip ? (a.clip === 'dance' && Math.random() < 0.4 ? 'hipHop' : a.clip as 'wave') : undefined, false, a.speak); else { setLine(a.text); if (await avatarMissing() && me === turn.current) setHeard(a.text); }
    }
    if (me !== turn.current) return;
    setState('idle');
    if (a.page) onGo(a.page);
    if (a.leave && p) void p.walkToSpot(world?.spots.find((x) => x.id !== 'center' && x.id !== p.position_)?.id ?? 'center').then(() => pause(6000)).then(() => { if (me === turn.current && perf.current === p && p.state === 'resting') void p.walkToSpot('center'); });
  };
  useEffect(() => { const t = setTimeout(() => void warmVoice(profile.companion.voice, perf.current?.ch.base ?? 'feminine'), 2500); return () => clearTimeout(t); }, [JSON.stringify(profile.companion.voice), world]);
  useEffect(() => { const t = setTimeout(() => void window.kannamma.speechReady(), 5000); return () => clearTimeout(t); }, [profile.privacy.microphone]);
  asking.current = (s) => void ask(s);
  const mic = async () => {
    setNote('');
    if (rec.current.active) {
      setState('thinking');
      void perf.current?.event('thinking');
      const r = await rec.current.finish();
      if (!r.ok || !r.text) { setState('idle'); setNote(r.ok ? 'I did not catch that.' : r.error); void perf.current?.event('idle'); return; }
      if (r.confidence < 0.45) { setState('idle'); setText(r.text); setNote('I am not sure I heard that right. Check it and press Enter.'); void perf.current?.event('idle'); return; }
      await ask(r.text);
      return;
    }
    if (!profile.privacy.microphone) { setNote('The microphone is off. You can allow it in Settings, Privacy.'); return; }
    perf.current?.hush();
    try { void warmVoice(profile.companion.voice, perf.current?.ch.base ?? 'feminine'); await rec.current.start(undefined, true); setState('listening'); void perf.current?.event('listening'); } catch { setNote('The microphone could not be opened.'); }
  };
  return <>
    <span id="line" hidden>{line}</span>
    {show && <div className="talk" data-state={state}>
      {said && <p className="said" aria-label="You said">{said}</p>}
      {state === 'thinking' && <p className="said" id="preparing" role="status"><i className="dots" /></p>}
      {heard && <p id="answer" aria-live="polite">{heard}</p>}
      {!!options.length && <div className="row">{options.map((o) => <button key={o} className="chip" data-answer={o} onClick={() => void ask(o)}>{o}</button>)}</div>}
      {note && <p className="status" role="status">{note}</p>}
      <small id="mode" data-mode={profile.ai.provider} data-ai={cl?.kind ?? ''} role="status">{profile.ai.provider === 'rules' ? 'Prepared replies, no language model. Choose one in Settings for open conversation.' : profile.ai.provider === 'local' ? `Language model on this computer: ${profile.ai.model}` : cl ? cloudText(cl) : 'Language model by a service'}</small>
      <form className="row" onSubmit={(e) => { e.preventDefault(); void ask(text); }}><button type="button" id="mic" aria-pressed={state === 'listening'} title="Push to talk" onClick={() => void mic()}>{state === 'listening' ? 'Stop' : 'Speak'}</button><input id="say" value={text} maxLength={300} placeholder={`Talk to ${profile.companion.name || 'your companion'}…`} aria-label="Message" onFocus={() => void warmVoice(profile.companion.voice, perf.current?.ch.base ?? 'feminine')} onChange={(e) => setText(e.target.value)} /><button className="primary" id="send" disabled={state === 'thinking'}>Send</button></form>
    </div>}
  </>;
}
