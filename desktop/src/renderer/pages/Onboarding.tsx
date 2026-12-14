import { lazy, Suspense, useState } from 'react';
import { companionOf, defaultRecord, isOriginal, type AvatarRecord, type Base } from '../../shared/avatarRecord';
import { useWave } from './Account';
import { FLOW, flowStep, PERSONALITIES, type Deep, type FlowStep, type Profile } from '../../shared/profile';
import { VoicePicker } from '../VoicePicker';
import { Logo } from '../Brand';
import { WorldCards } from './Home';
import { Wardrobe } from './Wardrobe';

const Studio = lazy(() => import('../Studio'));
const TITLE: Record<FlowStep, string> = { photo: 'How would you like to begin?', base: 'Who will your twin be?', avatar: 'Appearance', theme: 'Choose your world', wardrobe: 'Dress Your Twin', voice: 'Voice and personality' };
const SHORT: Record<FlowStep, string> = { photo: 'Start', base: 'Character', avatar: 'Appearance', theme: 'World', wardrobe: 'Outfit', voice: 'Voice' };
export function PersonalityPicker({ profile, save }: { profile: Profile; save(p: Deep<Profile>): void }) {
  return <div className="choices" role="radiogroup" aria-label="Personality">{PERSONALITIES.map((p) => <button key={p.id} role="radio" data-personality={p.id} aria-checked={profile.companion.personality === p.id} onClick={() => save({ companion: { personality: p.id } })}><strong>{p.label}</strong><small>{p.about}</small></button>)}</div>;
}
/** Always in the same place: back on the left, on on the right. */
export function BottomBar({ onBack, onNext, label = 'Save & Continue →', ok = true, busy = false, note = '' }: { onBack?(): void; onNext(): void; label?: string; ok?: boolean; busy?: boolean; note?: string }) {
  return <footer className="bottombar">{onBack ? <button id="back" disabled={busy} onClick={onBack}>Back</button> : <span />}<p role="status">{note}</p><button id="next" className="primary" disabled={!ok || busy} aria-busy={busy} onClick={onNext}>{busy ? 'Saving…' : label}</button></footer>;
}
/** Account -> how to begin -> feminine or masculine -> appearance -> world -> that world's clothes, once -> voice and personality -> in. Resumes where it stopped. */
export function Onboarding({ profile, record, save, onRecord }: { profile: Profile; record: AvatarRecord | null; save(p: Deep<Profile>): void; onRecord(r: AvatarRecord | null): void }) {
  const step = flowStep(profile.onboarding), i = FLOW.indexOf(step), now = companionOf(record), orig = isOriginal(now), [name, setName] = useState<string | null>(null), [picked, setPicked] = useState(pending.photo?.name ?? ''), [how, setHow_] = useState(pending.how), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useWave(step === 'base' ? now.provider + now.base : 0);
  const setHow = (h: How) => { pending.how = h; setHow_(h); };
  const go = (s: FlowStep | 'done', more: Deep<Profile> = {}) => { if (busy) return; setBusy(true); void window.kannamma.saveProfile({ ...more, onboarding: s }).then(() => setError(''), () => setError('That could not be saved. Please try again.')).finally(() => setBusy(false)); };
  // the original Kannamma is never reshaped, and somebody taken as they are has nothing to shape either
  const shaped = !(how === 'asis');
  const next = () => go(step === 'base' && !shaped ? 'theme' : FLOW[i + 1] ?? 'done'), back = () => go(step === 'theme' && !shaped ? 'base' : FLOW[Math.max(0, i - 1)]!);
  const choose = (b: Base) => { setError(''); if (record && record.base === b && (shaped || isOriginal(record) === (b === 'feminine'))) return; const r = shaped && b === 'feminine' ? { ...defaultRecord(b) } : defaultRecord(b); void window.kannamma.saveAvatar(r).then(() => onRecord(r), () => setError('That could not be saved. Please try again.')); };
  const head = <div className="onboardhead"><Logo size={30} /><ol className="steps" aria-label="Getting started">{FLOW.map((s, k) => <li key={s} data-done={k < i || undefined} aria-current={k === i ? 'step' : undefined}><i>{k < i ? '✓' : k + 1}</i>{SHORT[s]}</li>)}</ol></div>;
  if (step === 'avatar') return <div className="onboard-studio" id="onboarding" data-step="avatar">{head}<Suspense fallback={<p>One moment…</p>}><Studio key={now.base} initialPhoto={pending.photo} initialBase={now.base} onSaved={(r) => { pending.photo = null; onRecord(r); go('theme'); }} onBack={() => go('base')} /></Suspense></div>;
  const suggested = profile.companion.name === 'Kannamma' && now.base === 'masculine' ? '' : profile.companion.name, typed = name ?? suggested;
  const bar = step === 'photo' ? <BottomBar onNext={next} ok={how !== 'photo' || !!picked} busy={busy} note={error} /> : step === 'base' ? <BottomBar onBack={back} onNext={next} ok={!!record} busy={busy} note={error} /> : step === 'theme' ? <BottomBar onBack={back} onNext={next} busy={busy} note={error} /> : step === 'wardrobe' ? <BottomBar onBack={back} onNext={next} busy={busy} note={error} />
    : <BottomBar onBack={back} ok={!!typed.trim()} busy={busy} note={error} label="Enter Your World →" onNext={() => go('done', { companion: { name: typed.trim() } })} />;
  return <div className="onboardflow" id="onboarding" data-step={step}>{head}
    <main className={step === 'theme' ? 'onboardcard wide' : 'onboardcard'}><h1>{TITLE[step]}</h1>
      {step === 'photo' && <><p>You can change all of this later.</p>
        <div className="choices one" role="radiogroup" aria-label="How to begin">
          <button role="radio" data-how="asis" aria-checked={how === 'asis'} onClick={() => setHow('asis')}><strong>Start with a ready-made twin</strong><small>Kannamma, the original, or our masculine companion.</small></button>
          <button role="radio" data-how="hand" aria-checked={how === 'hand'} onClick={() => setHow('hand')}><strong>Shape your twin by hand</strong><small>Face, hair, colours and body, exactly as you like.</small></button>
          <button role="radio" data-how="photo" aria-checked={how === 'photo'} onClick={() => setHow('photo')}><strong>Start from a photograph</strong><small>Read on this computer, held in memory, never saved.</small></button></div>
        {how === 'photo' && <><label className="file">{picked || 'Choose a photograph'}<input id="ob-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { pending.photo = e.target.files?.[0] ?? null; setPicked(pending.photo?.name ?? ''); }} /></label><p className="status">A clear photograph of yourself, facing the camera. Use only your own, or one you have permission to use. Resemblance has not been tested with real people.</p></>}</>}
      {step === 'base' && <><p>You choose. It is never guessed, and you can change your mind at any time.</p>
        <div className="choices">{(['feminine', 'masculine'] as const).map((b) => <button key={b} data-base={b} aria-pressed={record?.base === b} onClick={() => choose(b)}><strong>{b === 'feminine' ? 'Feminine' : 'Masculine'}</strong><small>{how !== 'asis' ? 'Shaped by you on the next page' : b === 'feminine' ? 'Kannamma, the original' : 'Our masculine companion'}</small></button>)}</div></>}
      {step === 'theme' && <><p>Five places to live in. Your twin stays the same in all of them.</p><WorldCards large value={profile.themeId} onOpen={(id) => void window.kannamma.setTheme(id)} /></>}
      {step === 'wardrobe' && <Wardrobe themeId={profile.themeId} record={now} onChange={onRecord} />}
      {step === 'voice' && <><label className="stack">Name<input id="companion-name" aria-label="Companion name" value={typed} maxLength={40} placeholder="What would you like to call them?" onChange={(e) => setName(e.target.value)} /></label><h2>Voice</h2><VoicePicker profile={profile} save={save} base={now.base} /><h2>Personality</h2><PersonalityPicker profile={profile} save={save} /></>}
      {orig && step === 'base' && how !== 'asis' && <p className="status">Kannamma herself is never changed. You will shape a twin of your own.</p>}
    </main>{bar}
  </div>;
}
type How = 'asis' | 'hand' | 'photo';
/** The photograph between two steps: in memory only. */
const pending: { photo: File | null; how: How } = { photo: null, how: 'asis' };
export const forgetPending = () => { pending.photo = null; pending.how = 'asis'; };
