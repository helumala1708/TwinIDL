import { useCallback, useEffect, useState } from 'react';
import { fromLocal, repeatText, toLocal, when, type Item, type Meeting, type Recurrence } from '../../shared/items';
import { PRESETS, buildRepeat, readRepeat, type RepeatForm } from '../../shared/repeat';
import type { Profile } from '../../shared/profile';
import { useClock } from '../clock';
import { QuickAdd } from './Dashboard';

type Scope = 'one' | 'series';
const api = (m: string, p: string, b?: unknown) => window.kannamma.api(m, p, b), DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** One form for a new reminder, for this time only, and for a whole series. */
function ReminderForm({ item, scope, tz, onClose }: { item: Item | null; scope: Scope; tz: string; onClose(note?: string): void }) {
  const first = toLocal(item?.due ? item.due : Math.ceil(Date.now() / 1000 / 900) * 900 + 900, tz), [title, setTitle] = useState(item?.title ?? ''), [date, setDate] = useState(item && !item.due ? '' : first.slice(0, 10)), [at, setAt] = useState(item && !item.due ? '' : first.slice(11)), [notes, setNotes] = useState(item?.notes ?? ''), [pr, setPr] = useState(item?.priority ?? 'medium'), [r, setR] = useState<RepeatForm>(() => readRepeat(item?.recurrence ?? null, tz)), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const up = (x: Partial<RepeatForm>) => setR({ ...r, ...x }), repeats = scope === 'series' && (!item || item.kind === 'reminder'), need = !item || item.kind !== 'task' || !!date || !!at;
  const save = async () => {
    if (!title.trim()) return setErr('What should I remind you about?');
    const due = date && at ? fromLocal(`${date}T${at}`, tz) : null;
    if (need && due === null) return setErr('Choose a date and a time.');
    const rec = repeats ? buildRepeat(r, tz) : null;
    if (typeof rec === 'string') return setErr(rec);
    if (!item && due! < Date.now() / 1000 - 60 && !rec) return setErr('That time has already passed.');
    const b: Record<string, unknown> = { title, notes, priority: pr };
    if (!item) Object.assign(b, { kind: 'reminder', type: /\b(drink|water|hydrate)\b/i.test(title) ? 'water' : 'task', due, recurrence: rec, asTask: !rec && !/\b(drink|water|hydrate)\b/i.test(title) });
    else { if (`${date}T${at}` !== first || !item.due) b.due = due; if (scope === 'one') b.scope = 'one'; else if (repeats && JSON.stringify(buildRepeat(readRepeat(item.recurrence, tz), tz)) !== JSON.stringify(rec)) { b.recurrence = rec; b.due = due; } }
    setBusy(true);
    const x = item ? await api('PATCH', `/v1/items/${item.id}`, b) : await api('POST', '/v1/items', b);
    setBusy(false);
    if (x.status !== 200) return setErr((x.data as { error?: string })?.error ?? 'That could not be saved.');
    onClose((x.data as { duplicate?: boolean }).duplicate ? 'That reminder is already set.' : item ? 'Saved.' : 'Reminder added.');
  };
  return <form className="stack editor" data-form={item ? scope : 'new'} onSubmit={(e) => { e.preventDefault(); void save(); }}><h2>{item ? scope === 'one' ? 'Only this time' : 'Edit reminder' : 'New reminder'}</h2>
    <label>Title<input data-edit="title" value={title} maxLength={200} autoFocus placeholder="Drink water" onChange={(e) => setTitle(e.target.value)} /></label>
    <div className="row"><label>Date<input data-edit="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label><label>Time<input data-edit="time" type="time" value={at} onChange={(e) => setAt(e.target.value)} /></label><label>Priority<select data-edit="priority" value={pr} onChange={(e) => setPr(e.target.value)}>{['low', 'medium', 'high', 'urgent'].map((x) => <option key={x} value={x}>{x[0]!.toUpperCase() + x.slice(1)}</option>)}</select></label></div>
    {repeats && <><label>Repeat<select data-edit="repeat" value={r.kind} onChange={(e) => up({ kind: e.target.value as RepeatForm['kind'] })}>{PRESETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      {r.kind === 'days' && <div className="row" role="group" aria-label="Days">{DAYS.map((d, i) => <button type="button" key={d} className="chip" data-day={i} aria-pressed={r.days.includes(i)} onClick={() => up({ days: r.days.includes(i) ? r.days.filter((x) => x !== i) : [...r.days, i].sort() })}>{d}</button>)}</div>}
      {r.kind === 'interval' && <div className="row"><label>Every<input data-edit="every" type="number" min={1} max={999} value={r.every} onChange={(e) => up({ every: Number(e.target.value) })} /></label><label>Unit<select data-edit="unit" value={r.unit} onChange={(e) => up({ unit: e.target.value as 'min' })}><option value="min">Minutes</option><option value="hour">Hours</option></select></label></div>}
      {r.kind === 'other' && <p className="status">{repeatText(item?.recurrence ?? null)}</p>}
      {r.kind !== 'once' && <div className="row"><label>Ends<select data-edit="ends" value={r.ends} onChange={(e) => up({ ends: e.target.value as RepeatForm['ends'] })}><option value="never">Never</option><option value="date">On a date</option><option value="count">After a number of times</option></select></label>{r.ends === 'date' && <label>Last day<input data-edit="until" type="date" value={r.until} onChange={(e) => up({ until: e.target.value })} /></label>}{r.ends === 'count' && <label>Times<input data-edit="count" type="number" min={1} max={999} value={r.count} onChange={(e) => up({ count: Number(e.target.value) })} /></label>}</div>}</>}
    <label>Notes (optional)<textarea data-edit="notes" rows={2} value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} /></label>{err && <p className="warn" role="alert">{err}</p>}
    <div className="row"><button className="primary" data-edit="save" disabled={busy}>Save</button><button type="button" onClick={() => onClose()}>Cancel</button></div></form>;
}
function left(s: number) { const m = Math.round(s / 60); return m < 1 ? 'now' : m < 60 ? `in ${m} min` : m < 1440 ? `in ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `in ${Math.round(m / 1440)} day${m >= 2160 ? 's' : ''}`; }
export function Reminders({ profile }: { profile: Profile }) {
  const [items, setItems] = useState<Item[]>([]), [meet, setMeet] = useState<Meeting[]>([]), [tab, setTab] = useState<'reminders' | 'tasks' | 'finished' | 'history'>('reminders'), [form, setForm] = useState<{ id: string | null; scope: Scope } | null>(null), [choose, setChoose] = useState<{ id: string; what: 'edit' | 'delete' } | null>(null), [hist, setHist] = useState<{ at: number; kind: string; title?: string; reason?: string; minutes?: number }[]>([]), [note, setNote] = useState(''), tz = profile.timeZone, h24 = profile.clock24, clock = useClock();
  const load = useCallback(() => { void api('GET', '/v1/items').then((r) => { if (r.status === 200) setItems((r.data as { items: Item[] }).items); }); void api('GET', '/v1/history').then((r) => { if (r.status === 200) setHist((r.data as { history: typeof hist }).history); }); void api('GET', '/v1/today').then((r) => { if (r.status === 200) setMeet((r.data as { meetings: Meeting[] }).meetings); }); }, []);
  useEffect(() => { load(); return window.kannamma.onChanged(load); }, [load]);
  const go = (id: string, a: string, b: unknown = {}) => void api('POST', `/v1/items/${id}/${a}`, b).then((r) => { setNote(r.status === 200 ? '' : (r.data as { error?: string })?.error ?? 'That did not work.'); load(); });
  const remove = (i: Item) => void api('DELETE', `/v1/items/${i.id}`).then(load);
  const now = Math.floor(clock.now / 60) * 60, key = (t: number) => toLocal(t, tz).slice(0, 10), today = key(now), open = items.filter((i) => i.status === 'open'), rem = open.filter((i) => i.kind === 'reminder' && i.due !== null).sort((a, b) => a.due! - b.due!), linked = new Set(rem.map((i) => i.taskId).filter(Boolean)), next = rem.find((i) => i.due! >= now) ?? rem[0];
  const row = (i: Item) => {
    if (form?.id === i.id) return <li key={i.id} data-item-title={i.title}><ReminderForm item={i} scope={form.scope} tz={tz} onClose={(n) => { setForm(null); setNote(n ?? ''); load(); }} /></li>;
    const rec = i.kind === 'reminder' && !!i.recurrence;
    return <li key={i.id} data-item-title={i.title} data-repeat={rec || undefined}><div className="grow"><strong>{i.title}</strong><br /><small>{i.due ? when(i.due, tz, h24, now) : 'No date'}{i.recurrence ? ` · ${repeatText(i.recurrence)}` : ''}{i.status !== 'open' ? ` · ${i.status}` : i.snoozed ? ' · snoozed' : i.due && i.due < now && i.kind === 'reminder' ? ' · due now' : ''}{i.priority === 'high' || i.priority === 'urgent' ? ` · ${i.priority}` : ''}</small>{i.notes && <small className="block">{i.notes}</small>}</div>
      {choose?.id === i.id ? <div className="row" role="group" data-choose={choose.what}><span className="status">{choose.what === 'edit' ? 'Edit' : 'Delete'}</span><button data-scope="one" onClick={() => { setChoose(null); if (choose.what === 'edit') setForm({ id: i.id, scope: 'one' }); else go(i.id, 'skip'); }}>Only this time</button><button data-scope="series" onClick={() => { setChoose(null); if (choose.what === 'edit') setForm({ id: i.id, scope: 'series' }); else remove(i); }}>The whole series</button><button onClick={() => setChoose(null)}>Cancel</button></div>
        : <div className="row">{i.status === 'open' ? <><button data-do="complete" onClick={() => go(i.id, 'complete')}>{rec || i.type === 'water' ? 'Done' : 'Complete'}</button>{i.kind === 'reminder' && <><button data-do="dismiss" onClick={() => go(i.id, rec ? 'skip' : 'dismiss')}>{rec ? 'Skip' : 'Dismiss'}</button><button data-do="snooze" onClick={() => go(i.id, 'snooze', { minutes: 10 })}>Snooze 10 min</button></>}<button data-do="edit" onClick={() => rec ? setChoose({ id: i.id, what: 'edit' }) : setForm({ id: i.id, scope: 'series' })}>Edit</button></> : <button data-do="reopen" onClick={() => go(i.id, 'reopen')}>Reopen</button>}
          <button data-do="delete" onClick={() => rec ? setChoose({ id: i.id, what: 'delete' }) : remove(i)}>Delete</button></div>}</li>;
  };
  const list = tab === 'tasks' ? open.filter((i) => i.kind === 'task' && !linked.has(i.id)) : items.filter((i) => i.status !== 'open' && !items.some((x) => x.taskId === i.id));
  const doneToday = hist.filter((h) => h.kind === 'completed' && key(h.at) === today);
  const day = [...rem.filter((i) => key(i.due!) <= today).map((i) => ({ t: i.due!, el: row(i) })), ...meet.filter((m) => !m.allDay && m.end > now).map((m) => ({ t: m.start, el: <li key={m.id}><div className="grow"><strong>{m.title}</strong><br /><small>{when(m.start, tz, h24, now)} · Meeting</small></div></li> }))].sort((a, b) => a.t - b.t);
  const later = rem.filter((i) => key(i.due!) > today && !i.recurrence), routines = rem.filter((i) => i.recurrence && key(i.due!) > today);
  const part = (id: string, title: string, rows: unknown[], empty: string) => <section className="tile" data-part={id}><h2>{title}{rows.length > 0 && <small> {rows.length}</small>}</h2>{rows.length ? <ul className="plain items">{rows as never}</ul> : <p className="status">{empty}</p>}</section>;
  return <div className="reminders"><div className="remtop"><section className="tile nextup" data-part="next"><h2>Next</h2>{next ? <><p className="big">{next.title}</p><p>{when(next.due!, tz, h24, now)}{next.recurrence ? ` · ${repeatText(next.recurrence)}` : ''}</p><p className="status" data-countdown>{left(next.due! - now)}</p></> : <p className="status">Nothing is planned.</p>}</section>
    <section className="tile"><h2>Add</h2><QuickAdd onAdded={load} placeholder="Take vitamins every day at 8 AM" tz={profile.timeZone} /><button className="primary" data-do="new" onClick={() => setForm({ id: null, scope: 'series' })}>New reminder</button></section></div>
    {note && <p role="status" className="status" data-note>{note}</p>}
    {form && form.id === null && <section className="tile"><ReminderForm item={null} scope="series" tz={tz} onClose={(n) => { setForm(null); setNote(n ?? ''); load(); }} /></section>}
    <div className="row" role="tablist">{(['reminders', 'tasks', 'finished', 'history'] as const).map((x) => <button key={x} role="tab" className="chip" data-tab={x} aria-selected={x === tab} onClick={() => setTab(x)}>{x[0]!.toUpperCase() + x.slice(1)}</button>)}</div>
    {tab === 'history' ? <><ul className="plain">{hist.map((h, i) => <li key={i}><span className="t">{when(h.at, tz, h24)}</span><span className="grow">{h.kind[0]!.toUpperCase() + h.kind.slice(1)}{h.title ? `: ${h.title}` : ''} {h.reason && <small>({h.reason})</small>}{h.minutes && <small> {h.minutes} min</small>}</span></li>)}</ul>{!hist.length && <p className="status">Nothing yet.</p>}<button onClick={() => void api('DELETE', '/v1/history').then(load)}>Delete history</button></>
      : tab === 'reminders' ? <div className="remgrid">{part('today', 'Today', day.map((x) => x.el), 'Nothing left for today.')}{part('upcoming', 'Upcoming', later.map(row), 'Nothing planned for later.')}{part('routines', 'Routines', routines.map(row), 'No more routines after today.')}{part('completed', 'Completed today', doneToday.map((h, i) => <li key={i}><span className="grow">{h.title}</span><small>{when(h.at, tz, h24, now)}</small></li>), 'Nothing finished yet today.')}</div>
        : <ul className="plain items">{list.map(row)}{!list.length && <p className="status">Nothing here.</p>}</ul>}
  </div>;
}
