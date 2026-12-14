import { useCallback, useEffect, useState } from 'react';
import { fromLocal, time, toLocal, type Meeting } from '../../shared/items';
import type { Profile } from '../../shared/profile';

const api = (m: string, p: string, b?: unknown) => window.kannamma.api(m, p, b);
/** Meetings you enter here, and, once an account is connected, the ones from Google and Microsoft. Connected calendars are never changed. */
export function Calendar({ profile }: { profile: Profile }) {
  const tz = profile.timeZone, h24 = profile.clock24, [ev, setEv] = useState<Meeting[]>([]), [title, setTitle] = useState(''), [at, setAt] = useState(() => toLocal(Math.ceil(Date.now() / 1800000) * 1800 + 1800, tz)), [len, setLen] = useState(30), [link, setLink] = useState(''), [note, setNote] = useState('');
  const load = useCallback(() => { void api('GET', '/v1/events').then((r) => { if (r.status === 200) setEv((r.data as { events: Meeting[] }).events); }); }, []);
  useEffect(() => { load(); return window.kannamma.onChanged(load); }, [load]);
  const add = async () => { const t = fromLocal(at, tz); const r = await api('POST', '/v1/items', { kind: 'meeting', title, due: t, end: (t ?? 0) + len * 60, link: link.trim() || null, priority: 'high' }); if (r.status === 200) { setTitle(''); setLink(''); setNote('Added.'); load(); } else setNote((r.data as { error?: string })?.error ?? 'That could not be added.'); };
  const days = [...new Set(ev.map((e) => new Date(e.start * 1000).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz })))];
  return <div className="calendar">
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void add(); }}><label>Meeting<input id="m-title" value={title} maxLength={200} required onChange={(e) => setTitle(e.target.value)} /></label><div className="row"><label>Starts<input id="m-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></label><label>Minutes<input type="number" min={5} max={1440} value={len} onChange={(e) => setLen(Number(e.target.value) || 30)} /></label></div><label>Link (optional)<input id="m-link" value={link} placeholder="https://" onChange={(e) => setLink(e.target.value)} /></label><button className="primary" id="m-add">Add meeting</button></form>
    {note && <p role="status">{note}</p>}
    {days.map((d) => <section key={d}><h2>{d}</h2><ul className="plain">{ev.filter((e) => new Date(e.start * 1000).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz }) === d).map((e) => <li key={e.id} data-event={e.title}><span className="t">{e.allDay ? 'All day' : `${time(e.start, tz, h24)} to ${time(e.end, tz, h24)}`}</span><span className="grow">{e.title} {e.source !== 'local' && <small>{e.source}</small>}</span>{e.link && <button className="chip" onClick={() => void window.kannamma.openLink(e.link!)}>Join</button>}{e.source === 'local' && <button className="chip" data-do="delete" onClick={() => void api('DELETE', `/v1/items/${e.id}`).then(load)}>Delete</button>}</li>)}</ul></section>)}
    {!ev.length && <p className="status">No meetings in the next month.</p>}
  </div>;
}
