import { useEffect, useRef, useState } from 'react';
import type { AppState } from '../../shared/ipc';
import type { Deep, Profile } from '../../shared/profile';
import { Recorder } from '../microphone';
import { speak, stopSpeaking } from '../speech';
import { useWorld } from '../WorldView';
import type { Base } from '../../shared/avatarRecord';

const TESTS = [
  ['camera', 'Camera permission', 'Allow the camera below and turn it on. A red sign must appear at the top.'], ['preview', 'Camera preview', 'You should see yourself, moving, within a second.'], ['hand', 'Hand detection', 'Hold up an open hand. A box should follow it, and the status should say "open hand".'],
  ['wave', 'Wave', 'Wave an open hand from side to side, four times. "Wave" should light up. Then talk with your hands as usual for ten seconds: it must not light up.'], ['dismiss', 'Dismiss sign', 'Hold your chosen sign still for a second. "Dismiss" should light up.'],
  ['mic', 'Microphone', 'Allow the microphone, press Record, and say anything. The level should move.'], ['speech', 'Speech recognition', 'Press Record and say: "Remind me to call my mother at seven in the evening." Then read what was understood.'],
  ['voice', 'Voice', 'Press Speak and listen. Does it sound warm, natural and not robotic?'], ['lips', 'Lips', 'Watch the face while it speaks. Do the lips follow the words and stop with the voice?'],
] as const;
type Id = (typeof TESTS)[number][0];
interface Result { worked: boolean; at: number; note?: string }
interface Frame { jpg: string; hands: { score: number; shape: string; box: number[] }[]; faces: number; ms: number }
const WORDS: Record<string, string> = { open: 'open hand', fist: 'closed fist', thumb_up: 'thumb up', thumb_down: 'thumb down', other: 'a hand' };

/** For a real person, a real camera and a real microphone. It shows what is detected, and never passes a test by itself. */
export function TestLab({ s, profile, save, base }: { s: AppState; profile: Profile; save(p: Deep<Profile>): void; base: Base }) {
  const [res, setRes] = useState<Partial<Record<Id, Result>>>({}), [frame, setFrame] = useState<Frame | null>(null), [lit, setLit] = useState<Record<string, number>>({}), [level, setLevel] = useState(0), [rec, setRec] = useState<'' | 'on' | 'wait'>(''), [heard, setHeard] = useState(''), [talking, setTalking] = useState(''), [err, setErr] = useState(''), r = useRef(new Recorder()), world = useWorld(), p = profile.privacy;
  useEffect(() => { void window.kannamma.loadPrefs('humantests').then((x) => setRes((x as Partial<Record<Id, Result>>) ?? {})); }, []);
  useEffect(() => window.kannamma.onCamera((e) => setLit((l) => ({ ...l, [e]: Date.now() }))), []);
  useEffect(() => window.kannamma.onFrame((f) => setFrame(f as Frame)), []);
  useEffect(() => { if (s.camera === 'off') setFrame(null); }, [s.camera]);
  useEffect(() => () => { void window.kannamma.setCamera(false); r.current.cancel(); stopSpeaking(); }, []);      // leaving the page always turns the camera off
  useEffect(() => { const t = setInterval(() => setLit((l) => ({ ...l })), 500); return () => clearInterval(t); }, []);
  const mark = (id: Id, worked: boolean | null) => { const n = { ...res }; if (worked === null) delete n[id]; else n[id] = { worked, at: Date.now() / 1000 }; setRes(n); void window.kannamma.savePrefs('humantests', n); };
  const record = async () => {
    setErr('');
    if (rec === 'on') { setRec('wait'); const pcm = await r.current.stop(), x = await window.kannamma.recognise(pcm); setHeard(x.ok ? `"${x.text || '(nothing)'}", certainty ${Math.round(x.confidence * 100)}%` : x.error); setRec(''); setLevel(0); return; }
    try { await r.current.start((v) => setLevel(v)); setRec('on'); } catch { setErr('The microphone could not be opened. Is it allowed below, and connected?'); }
  };
  const hear = async () => { setTalking('preparing'); const text = "Hello! I'm so glad you're here. Shall we make something beautiful together today?"; const perf = (window as unknown as { __performer?: { converse(t: string): Promise<void> } }).__performer; setTalking('speaking'); if (perf && world?.actor) await perf.converse(text); else { const x = await speak(text, profile.companion.voice, base); if (!x.ok) setErr(x.error); } setTalking(''); };
  const on = (e: string) => Date.now() - (lit[e] ?? 0) < 2500, n = TESTS.filter(([id]) => res[id]).length;
  const panel = (id: Id) => {
    if (id === 'camera') return <div className="row">{!p.camera ? <button id="lab-allow" onClick={() => save({ privacy: { camera: true, gestures: true } })}>Allow the camera</button> : s.camera === 'off' ? <button className="primary" id="lab-camera" onClick={() => void window.kannamma.setCamera(true, true).catch(() => setErr('The camera could not be started.'))}>Turn it on</button> : <button onClick={() => void window.kannamma.setCamera(false)}>Turn it off</button>}<span className="status">Permission {p.camera ? 'given' : 'not given'}. Camera {s.camera}.{s.cameraProblem ? ` ${s.cameraProblem}` : ''}</span></div>;
    if (id === 'preview') return <div className="preview">{frame ? <><img alt="What the camera sees" src={`data:image/jpeg;base64,${frame.jpg}`} />{frame.hands.map((h, i) => <i key={i} style={{ left: `${h.box[0]! * 100}%`, top: `${h.box[1]! * 100}%`, width: `${h.box[2]! * 100}%`, height: `${h.box[3]! * 100}%` }} />)}</> : <span>Off</span>}</div>;
    if (id === 'hand') return <p className="state">{!frame ? 'Camera off' : frame.hands.length ? frame.hands.map((h) => `${WORDS[h.shape]} (${Math.round(h.score * 100)}%)`).join(', ') : 'No hand seen'}{frame ? `. ${frame.faces} ${frame.faces === 1 ? 'person' : 'people'}. ${frame.ms} ms per picture.` : ''}</p>;
    if (id === 'wave' || id === 'dismiss') return <div className="row"><span className="lamp" data-on={on(id) || undefined}>{id === 'wave' ? 'Wave' : 'Dismiss'}</span>{id === 'dismiss' && <select aria-label="Sign" value={p.dismissGesture} onChange={(e) => { save({ privacy: { dismissGesture: e.target.value as Profile['privacy']['dismissGesture'] } }); void window.kannamma.setCamera(false); }}><option value="fist">closed fist</option><option value="thumb_down">thumb down</option><option value="open">open hand</option></select>}</div>;
    if (id === 'mic') return <div className="row">{!p.microphone && <button id="lab-mic" onClick={() => save({ privacy: { microphone: true } })}>Allow the microphone</button>}<button id="lab-record" disabled={!p.microphone || rec === 'wait'} onClick={() => void record()}>{rec === 'on' ? 'Stop' : rec === 'wait' ? 'One moment…' : 'Record'}</button><meter min={0} max={1} value={level} /><span className="status">{rec === 'on' ? 'Listening' : 'Off'}</span></div>;
    if (id === 'speech') return <p className="state" id="lab-heard">{heard || 'Nothing recorded yet.'}</p>;
    if (id === 'voice') return <div className="row"><button id="lab-speak" disabled={!!talking} onClick={() => void hear()}>{talking ? 'Speaking…' : 'Speak'}</button></div>;
    return <p className="state">{world?.actor?.viseme ? `Mouth: ${world.actor.viseme.shape}` : 'Mouth at rest'}</p>;
  };
  return <div id="lab"><p>Only a person can tell whether these really work. Nothing here passes by itself, and everything is optional.</p><p className="status" id="lab-count">{n === 0 ? 'No test has been done by a person yet.' : `${n} of ${TESTS.length} done by a person: ${TESTS.filter(([id]) => res[id]?.worked).length} worked, ${TESTS.filter(([id]) => res[id] && !res[id]!.worked).length} did not.`}</p>{err && <p role="alert" className="warn">{err}</p>}
    {TESTS.map(([id, title, how]) => <section className="tile" key={id} data-test={id}><h2>{title}</h2><p>{how}</p>{panel(id)}<div className="row verdict"><button className="chip" aria-pressed={res[id]?.worked === true} data-ok={id} onClick={() => mark(id, true)}>It worked</button><button className="chip" aria-pressed={res[id]?.worked === false} data-no={id} onClick={() => mark(id, false)}>It did not</button>{res[id] && <button className="chip" onClick={() => mark(id, null)}>Clear</button>}<span className="status">{res[id] ? new Date(res[id]!.at * 1000).toLocaleString() : 'Not tested by a person'}</span></div></section>)}
    <p className="status">The preview is shown only while this page is open. Pictures stay in memory and are never saved.</p></div>;
}
