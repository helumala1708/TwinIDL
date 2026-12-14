import { useState } from 'react';
import type { Deep, Profile } from '../shared/profile';
import { dateText, timeText, useClock } from './clock';

/** The same choices in the header and in Settings. */
export function ClockSettings({ profile, save }: { profile: Profile; save(p: Deep<Profile>): void }) {
  const box = (id: string, label: string, on: boolean, set: (v: boolean) => void) => <label className="check"><input type="checkbox" data-clock={id} checked={on} onChange={(e) => set(e.target.checked)} /> {label}</label>;
  return <div className="stack clockset">{box('h24', '24-hour format', profile.clock24, (v) => save({ clock24: v }))}{box('seconds', 'Show seconds', profile.clock.seconds, (v) => save({ clock: { seconds: v } }))}{box('date', 'Show the date', profile.clock.date, (v) => save({ clock: { date: v } }))}{box('room', 'Show the clock in the room', profile.clock.room, (v) => save({ clock: { room: v } }))}</div>;
}
export function HeaderClock({ profile, save }: { profile: Profile; save(p: Deep<Profile>): void }) {
  const c = useClock(), [open, setOpen] = useState(false);
  return <div className="headclock"><button id="clock" aria-expanded={open} aria-label="Clock settings" onClick={() => setOpen(!open)}><time data-time>{timeText()}</time>{c.settings.date && <small data-date>{dateText()}</small>}</button>
    {open && <div className="clockpanel"><ClockSettings profile={profile} save={save} /><button onClick={() => setOpen(false)}>Close</button></div>}</div>;
}
