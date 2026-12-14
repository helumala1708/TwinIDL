import { useEffect, useState } from 'react';
import type { Base } from '../shared/avatarRecord';
import type { Deep, Profile } from '../shared/profile';
import { chooseVoice, wantedGender, type Gender, type VoiceInfo } from '../shared/voice';
import { speak, stopSpeaking } from './speech';

export function VoicePicker({ profile, save, base }: { profile: Profile; save(p: Deep<Profile>): void; base: Base }) {
  const [list, setList] = useState<VoiceInfo[] | null>(null), [note, setNote] = useState(''), [playing, setPlaying] = useState(''), [lang, setLang] = useState(''), v = profile.companion.voice, g = wantedGender(v, base);
  useEffect(() => { void window.kannamma.listVoices().then(setList); return () => stopSpeaking(); }, []);
  const set = (x: Deep<Profile['companion']['voice']>) => save({ companion: { voice: x } });
  const listen = async (x: VoiceInfo) => { setPlaying(x.id); setNote(''); const r = await speak(`Hello, I'm ${profile.companion.name || 'your companion'}. It's lovely to see you.`, { ...v, gender: x.gender, voiceId: x.id }, base); setPlaying((p) => p === x.id ? '' : p); if (!r.ok) setNote(r.error); else if (r.note) setNote(r.note); };
  if (!list) return <p className="status">Looking for voices…</p>;
  const now = chooseVoice(list, v, base), langs = [...new Map(list.map((x) => [x.lang, x.accent])).entries()], shown = list.filter((x) => x.gender === g && (!lang || x.lang === lang));
  return <div className="stack voices">
    <label className="inline">Voice type<select id="voice-gender" value={v.gender} onChange={(e) => set({ gender: e.target.value as 'auto' | Gender, voiceId: null })}><option value="auto">Match the avatar ({base})</option><option value="feminine">Feminine</option><option value="masculine">Masculine</option></select></label>
    <label className="inline">Language and accent<select id="voice-lang" value={lang} onChange={(e) => setLang(e.target.value)}><option value="">All</option>{langs.map(([l, a]) => <option key={l} value={l}>{/^en-(US|GB)$/.test(l) ? `English (${l === 'en-GB' ? 'British' : 'American'})` : a}</option>)}</select></label>
    <p className="status" id="voice-now">{now.voice ? `Speaking with ${now.voice.name}, ${now.voice.gender}.` : now.note}{now.voice && now.note ? ` ${now.note}` : ''}</p>
    <ul className="plain items" role="radiogroup" aria-label="Voice">{shown.map((x) => <li key={x.id} data-voice={x.id}><div className="grow"><strong>{x.name}</strong> <small>{x.accent}, {x.natural ? 'natural' : 'Windows voice, plainer'}</small></div><div className="row"><button className="chip" data-preview={x.id} disabled={playing === x.id} onClick={() => void listen(x)}>{playing === x.id ? 'Playing…' : 'Preview'}</button><button className="chip" role="radio" data-choose={x.id} aria-checked={now.voice?.id === x.id} onClick={() => set({ gender: x.gender, voiceId: x.id })}>{now.voice?.id === x.id ? 'In use' : 'Use'}</button></div></li>)}</ul>
    {!shown.length && <p className="warn">No {g} voice{lang ? ' with this accent' : ''} is available.</p>}
    <label>Speaking speed<input id="voice-rate" type="range" min={0.6} max={1.5} step={0.05} value={v.rate} onChange={(e) => set({ rate: Number(e.target.value) })} /></label>
    <label>Volume<input id="voice-volume" type="range" min={0} max={1} step={0.05} value={v.volume} onChange={(e) => set({ volume: Number(e.target.value) })} /></label>
    <label className="check"><input type="checkbox" checked={v.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Speak aloud</label>
    {note && <p role="status">{note}</p>}<p className="status">Voices run on this computer. Nothing that is said is sent anywhere.</p>
  </div>;
}
