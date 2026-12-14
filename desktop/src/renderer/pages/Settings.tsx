import { useState, type ReactNode } from 'react';
import type { Deep, Profile, User } from '../../shared/profile';
import type { Base } from '../../shared/avatarRecord';
import { VoicePicker } from '../VoicePicker';
import { Connections } from './Connections';
import { Credits, Memories, Thinking } from './Intelligence';
import { PersonalityPicker } from './Onboarding';

const err = (d: unknown) => (d as { error?: string } | null)?.error ?? 'That did not work.';
export function Settings({ user, profile, save, extra, base }: { base: Base; user: User; profile: Profile; save(p: Deep<Profile>): void; extra?: ReactNode }) {
  const [name, setName] = useState(user.name), [old, setOld] = useState(''), [fresh, setFresh] = useState(''), [note, setNote] = useState(''), [del, setDel] = useState(''), [sure, setSure] = useState(false), [cname, setCname] = useState(profile.companion.name);
  const i = profile.interruption, p = profile.privacy, d = profile.desktop;
  const box = (label: string, on: boolean, set: (v: boolean) => void, id?: string) => <label className="check"><input id={id} type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /> {label}</label>;
  const num = (label: string, v: number, min: number, max: number, set: (v: number) => void, id?: string) => <label className="inline">{label}<input id={id} type="number" min={min} max={max} value={v} onChange={(e) => set(Math.min(max, Math.max(min, Number(e.target.value) || 0)))} /></label>;
  return <div className="settings">
    {note && <p role="status">{note}</p>}
    <details><summary>Account</summary><p>{user.email}</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); void window.kannamma.api('PATCH', '/v1/me', { name }).then((r) => setNote(r.status === 200 ? 'Name saved.' : err(r.data))); }}><input aria-label="Your name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /><button>Save name</button></form>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void window.kannamma.changePassword({ old, new: fresh }).then((r) => { setOld(''); setFresh(''); setNote(r.status === 200 ? 'Password changed. Other sessions were logged out.' : err(r.data)); }); }}><label>Current password<input type="password" value={old} onChange={(e) => setOld(e.target.value)} /></label><label>New password<input type="password" value={fresh} minLength={10} onChange={(e) => setFresh(e.target.value)} /></label><button disabled={!old || fresh.length < 10}>Change password</button></form>
      <div className="row"><button id="logout" onClick={() => void window.kannamma.logout()}>Log out</button></div></details>
    <details><summary>Companion</summary>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (cname.trim()) { save({ companion: { name: cname.trim() } }); setNote('Name saved.'); } }}><input id="set-companion-name" aria-label="Companion name" value={cname} maxLength={40} onChange={(e) => setCname(e.target.value)} /><button>Save name</button></form>
      <PersonalityPicker profile={profile} save={save} />
      <label className="inline">How much it talks<select value={profile.companion.speaking} onChange={(e) => save({ companion: { speaking: e.target.value as Profile['companion']['speaking'] } })}><option value="quiet">Only when I speak to it</option><option value="normal">Now and then</option><option value="talkative">Often</option></select></label>
      <label className="inline">Conversation<select value={profile.companion.style} onChange={(e) => save({ companion: { style: e.target.value as Profile['companion']['style'] } })}><option value="brief">Brief</option><option value="friendly">Friendly</option><option value="detailed">Detailed</option></select></label>
      <label className="inline">Movement<input type="range" min={0} max={1} step={0.1} value={profile.companion.animation} onChange={(e) => save({ companion: { animation: Number(e.target.value) } })} /></label></details>
    <details id="voice-section"><summary>Voice</summary><VoicePicker profile={profile} save={save} base={base} /></details>
    <details id="ai-section"><summary>Conversation</summary><Thinking profile={profile} save={save} /></details>
    <details id="memory-section"><summary>Memory</summary><Memories profile={profile} save={save} /></details>
    <details id="accounts-section"><summary>Connected accounts</summary><Connections profile={profile} /></details>
    <details><summary>Interruptions</summary>
      {num('Unsolicited appearances per hour, at most', i.maxPerHour, 0, 12, (v) => save({ interruption: { maxPerHour: v } }), 'max-hour')}{num('Minutes between routine interruptions', i.cooldownMinutes, 0, 240, (v) => save({ interruption: { cooldownMinutes: v } }), 'cooldown')}{num('Meeting reminder, minutes before', i.meetingLeadMinutes, 0, 60, (v) => save({ interruption: { meetingLeadMinutes: v } }))}
      <label className="inline">How she reminds<select id="tone" value={i.tone} onChange={(e) => save({ interruption: { tone: e.target.value as typeof i.tone } })}><option value="gentle">Gently</option><option value="balanced">Balanced</option><option value="persistent">Persistently</option></select></label>
      {box('Quiet hours', i.quiet.enabled, (v) => save({ interruption: { quiet: { enabled: v } } }))}
      <div className="row"><label className="inline">from<input type="time" value={i.quiet.start} onChange={(e) => save({ interruption: { quiet: { start: e.target.value } } })} /></label><label className="inline">to<input type="time" value={i.quiet.end} onChange={(e) => save({ interruption: { quiet: { end: e.target.value } } })} /></label></div>
      {box('The companion may appear on the desktop for reminders', i.level2, (v) => save({ interruption: { level2: v } }))}{box('Urgent reminders may interrupt focus, quiet hours and fullscreen', i.urgentAuthorized, (v) => save({ interruption: { urgentAuthorized: v } }), 'urgent')}{box('Speak reminders aloud', i.voiceNotifications, (v) => save({ interruption: { voiceNotifications: v } }))}{box('Wait while I am busy typing or away', i.reactToActivity, (v) => save({ interruption: { reactToActivity: v } }))}</details>
    <details id="quality-section"><summary>Picture quality</summary><div className="choices" role="radiogroup" aria-label="Picture quality">{([['low', 'Low', 'For ordinary laptops. Uses the least memory.'], ['medium', 'Medium', 'Finer fabric and rooms.'], ['high', 'High', 'Full detail. Needs a strong computer.']] as const).map(([q, l, about]) => <button key={q} role="radio" data-quality={q} aria-checked={profile.graphics.quality === q} onClick={() => save({ graphics: { quality: q } })}><strong>{l}</strong><small>{about}</small></button>)}</div></details>
    <details><summary>Desktop companion</summary>
      <label className="inline">Size<input id="desk-size" type="range" min={0.6} max={1.8} step={0.1} value={d.size} onChange={(e) => save({ desktop: { size: Number(e.target.value) } })} /></label>
      {box('Let clicks pass through the transparent area', d.clickThrough, (v) => save({ desktop: { clickThrough: v } }))}{box('Keep it above other windows', d.alwaysOnTop, (v) => save({ desktop: { alwaysOnTop: v } }))}{box('Hide it from screen sharing and recordings', p.hideFromScreenShare, (v) => save({ privacy: { hideFromScreenShare: v } }), 'hide-share')}
      <button onClick={() => save({ desktop: { x: null, y: null } })}>Reset position</button></details>
    <details><summary>Privacy</summary>
      {box('Notice fullscreen apps, so reminders wait (window titles are never read or kept)', p.foregroundApp, (v) => save({ privacy: { foregroundApp: v } }))}{box('Allow the microphone, only while I hold a conversation with Speak', p.microphone, (v) => save({ privacy: { microphone: v } }), 'allow-mic')}{box('Keep a history of reminders and reactions', p.keepHistory, (v) => save({ privacy: { keepHistory: v } }))}
      <p className="status">Everything is stored on this computer, in your Windows user folder. Your photograph is never stored. Someone with administrator access to this computer could read the data files.</p>
      <div className="row"><button id="export" onClick={() => void window.kannamma.exportData().then((r) => setNote(r ? `Saved a copy to ${r}` : 'Not exported.'))}>Export my data</button><button onClick={() => void window.kannamma.api('DELETE', '/v1/history').then((r) => setNote(r.status === 200 ? 'History deleted.' : err(r.data)))}>Delete history</button><button onClick={() => void window.kannamma.deleteAvatar().then((ok) => setNote(ok ? 'Avatar deleted.' : 'The avatar could not be deleted.'))}>Delete avatar</button></div></details>
    {extra}
    <details id="credits"><summary>Credits</summary><Credits /></details>
    <details><summary>Delete account</summary><p>Removes your account, avatar, reminders, connections and history from this computer. It cannot be undone.</p>
      <label className="check"><input id="sure" type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> I understand</label>
      <form className="row" onSubmit={(e) => { e.preventDefault(); void window.kannamma.deleteAccount({ password: del }).then((r) => { setDel(''); if (r.status !== 200) setNote(err(r.data)); }); }}><input id="del-pw" type="password" placeholder="Your password" value={del} onChange={(e) => setDel(e.target.value)} /><button id="del-go" disabled={!sure || !del}>Delete everything</button></form></details>
  </div>;
}
