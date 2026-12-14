import { useState } from 'react';
import type { AppState } from '../shared/ipc';
import type { Deep, Profile } from '../shared/profile';

/** Always on screen while the camera runs, in the app and on the desktop, with its own off button. */
export function CameraLight({ s }: { s: AppState }) {
  if (s.camera === 'off') return null;
  return <div className="cameralight" role="status"><i aria-hidden="true" /> Camera {s.camera === 'on' ? 'on' : 'starting'} <button id="camera-off" onClick={() => void window.kannamma.setCamera(false)}>Turn off</button></div>;
}
export function CameraSettings({ s, profile, save }: { s: AppState; profile: Profile; save(p: Deep<Profile>): void }) {
  const [ask, setAsk] = useState(false), p = profile.privacy, [note, setNote] = useState('');
  return <details><summary>Camera and gestures</summary>
    <p className="status">Optional. Everything works without it.</p>
    {!p.camera && !ask && <button id="camera-consent" onClick={() => setAsk(true)}>Allow the camera…</button>}
    {ask && !p.camera && <div className="tile" id="consent"><h2>Before you allow it</h2><ul><li>The picture is looked at on this computer, one frame at a time, and overwritten at once.</li><li>Nothing is recorded, stored or sent.</li><li>It looks for a hand and for whether someone is there. It does not recognise who you are, and it does not read your expression or mood.</li><li>It is off every time the app starts. While it is on, a red sign with an off button is always shown.</li></ul><div className="row"><button className="primary" id="consent-yes" onClick={() => { save({ privacy: { camera: true, gestures: true } }); setAsk(false); }}>I allow it</button><button onClick={() => setAsk(false)}>No</button></div></div>}
    {p.camera && <><div className="row">{s.camera === 'off' ? <button className="primary" id="camera-on" onClick={() => void window.kannamma.setCamera(true)}>Turn the camera on now</button> : <button onClick={() => void window.kannamma.setCamera(false)}>Turn it off</button>}<button id="camera-revoke" onClick={() => save({ privacy: { camera: false, gestures: false, presence: false } })}>Withdraw permission</button></div>
      {s.cameraProblem && <p className="warn">{s.cameraProblem}</p>}
      <label className="check"><input id="cam-gestures" type="checkbox" checked={p.gestures} onChange={(e) => save({ privacy: { gestures: e.target.checked } })} /> Gestures: wave to summon</label>
      <label className="inline">Dismiss by holding for a second<select id="dismiss-gesture" value={p.dismissGesture} onChange={(e) => save({ privacy: { dismissGesture: e.target.value as Profile['privacy']['dismissGesture'] } })}><option value="fist">a closed fist</option><option value="thumb_down">a thumb down</option><option value="open">an open hand</option></select></label>
      <label className="check"><input id="cam-presence" type="checkbox" checked={p.presence} onChange={(e) => save({ privacy: { presence: e.target.checked } })} /> Notice when I come back</label>
      {s.camera !== 'off' && <p className="status">Changes apply the next time you turn it on.</p>}
      <button id="look" disabled={s.camera !== 'on'} onClick={() => void window.kannamma.look().then((x) => setNote(x ?? 'It could not look just now.'))}>What do you see?</button>{note && <p role="status" id="seen">{note}</p>}</>}
  </details>;
}
