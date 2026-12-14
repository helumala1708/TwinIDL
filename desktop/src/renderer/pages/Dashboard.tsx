import { useCallback, useEffect, useState } from 'react';
import { picked, time, toLocal, when, type Focus, type Question, type Today } from '../../shared/items';
import type { Profile, User } from '../../shared/profile';
import { NoticeCard } from '../NoticeCard';

const api = (m: string, p: string, b?: unknown) => window.kannamma.api(m, p, b);
export function useToday() {
  const [t, setT] = useState<Today | null>(null);
  const load = useCallback(() => { void api('GET', '/v1/today').then((r) => { if (r.status === 200) setT(r.data as Today); }); }, []);
  useEffect(() => { load(); const i = setInterval(load, 20000), off = window.kannamma.onChanged(load); return () => { clearInterval(i); off(); }; }, [load]);
  return [t, load] as const;
}
/** One line of plain language. If it is unclear, the answer is a question, never a guess. */
export function QuickAdd({ onAdded, placeholder = 'Remind me to…', tz = Intl.DateTimeFormat().resolvedOptions().timeZone }: { onAdded(): void; placeholder?: string; tz?: string }) {
  const [text, setText] = useState(''), [q, setQ] = useState<Question | null>(null), [note, setNote] = useState(''), [day, setDay] = useState(''), [at, setAt] = useState('');
  const send = async (s: string) => {
    if (!s.trim()) return;
    const r = await api('POST', '/v1/items', { text: s }), d = r.data as { created: { title: string } | null; label?: string; error?: string } & Partial<Question>;
    if (r.status !== 200) { setNote(d?.error ?? 'That did not work.'); return; }
    if (!d.created) { const soon = toLocal(Math.ceil((Date.now() / 1000 + 3600) / 900) * 900, tz); setDay(soon.slice(0, 10)); setAt(soon.slice(11)); setQ(d as Question); setNote(''); return; }      // the picker starts about an hour from now
    setQ(null); setText(''); setNote(`${d.created.title}: ${d.label ?? 'added'}`); onAdded();
  };
  return <div className="quickadd"><form className="row" onSubmit={(e) => { e.preventDefault(); void send(text); }}><input id="quick" value={text} maxLength={300} placeholder={placeholder} aria-label="New reminder" onChange={(e) => setText(e.target.value)} /><button className="primary" id="quick-add">Add</button></form>
    {q && <div className="question" role="status"><p>{q.question}</p><div className="row">{q.options.map((o) => { const l = typeof o === 'string' ? o : o.label; return <button key={l} data-option={l} onClick={() => typeof o === 'string' ? setText(`${String(q.partial?.title ?? text)} ${o.toLowerCase()}`) : void send(o.text)}>{l}</button>; })}<button onClick={() => setQ(null)}>Cancel</button></div>
      {q.pick && <form className="row choose" onSubmit={(e) => { e.preventDefault(); const s = q.pick && picked(q.pick, day, at); if (s) void send(s); }}>{q.pick.kind === 'datetime' && <label>Date<input id="pick-date" type="date" required value={day} min={toLocal(Date.now() / 1000, tz).slice(0, 10)} onChange={(e) => setDay(e.target.value)} /></label>}<label>Time<input id="pick-time" type="time" required value={at} onChange={(e) => setAt(e.target.value)} /></label><button className="primary" id="pick-set">Set</button></form>}</div>}
    {note && <p role="status" className="status">{note}</p>}</div>;
}
function FocusTimer({ focus, reload }: { focus: Focus | null; reload(): void }) {
  const [, tick] = useState(0), [m, setM] = useState(25);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const left = focus ? Math.max(0, focus.until - Date.now() / 1000) : 0;
  useEffect(() => { if (focus && left <= 0) reload(); }, [focus, left <= 0]);
  const set = (b: unknown) => void api('POST', '/v1/focus', b).then(reload);
  return <section className="tile" id="focus"><h2>Focus</h2>{focus ? <><p className="big" data-left>{Math.floor(left / 60)}:{String(Math.floor(left % 60)).padStart(2, '0')}</p><div className="row"><button id="focus-stop" onClick={() => set({})}>End focus</button><button onClick={() => set({ minutes: Math.ceil(left / 60) + 10 })}>+10 min</button></div></>
    : <div className="row"><input aria-label="Minutes" type="number" min={1} max={480} value={m} onChange={(e) => setM(Number(e.target.value))} /><button className="primary" id="focus-start" onClick={() => set({ minutes: Math.min(480, Math.max(1, m || 25)) })}>Start</button></div>}</section>;
}
export function Dashboard({ user, profile, companionVisible, onGo }: { user: User; profile: Profile; companionVisible: boolean; onGo(p: string): void }) {
  const [t, load] = useToday(), [brief, setBrief] = useState<string[]>([]), tz = profile.timeZone, h24 = profile.clock24;
  useEffect(() => { void api('GET', '/v1/briefing').then((r) => { if (r.status === 200) setBrief((r.data as { lines: string[] }).lines); }); }, [t?.now]);
  const hour = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: tz })), name = user.name.split(' ')[0];
  const done = (id: string) => void api('POST', `/v1/items/${id}/complete`, {}).then(load);
  if (!t) return <main className="dash"><p>Loading…</p></main>;
  const overdue = (d: number | null) => d !== null && d < t.now;
  return <main className="dash" id="dashboard">
    <header><h1>{hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}, {name}</h1><p className="tagline" id="date">{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz })}</p></header>
    <QuickAdd onAdded={load} tz={tz} />
    {!!t.waiting.length && <section id="waiting"><h2>Waiting for you</h2>{t.waiting.slice(0, 4).map((n) => <NoticeCard key={n.id} notice={n} timeZone={tz} h24={h24} onDone={load} />)}</section>}
    <section className="tile" id="briefing"><h2>Today in brief</h2><ul>{brief.map((l) => <li key={l}>{l}</li>)}</ul></section>
    <section className="tile" id="schedule"><h2>Schedule</h2>{t.meetings.length ? <ul className="plain">{t.meetings.map((m) => <li key={m.id}><span className="t">{m.allDay ? 'All day' : time(m.start, tz, h24)}</span><span className="grow">{m.title}</span>{m.link && m.end > t.now && <button className="chip" onClick={() => void window.kannamma.openLink(m.link!)}>Join</button>}</li>)}</ul> : <p className="status">Nothing scheduled today.</p>}
      {t.upcoming.some((m) => !t.meetings.some((x) => x.id === m.id)) && <><h3>Upcoming</h3><ul className="plain">{t.upcoming.filter((m) => !t.meetings.some((x) => x.id === m.id)).slice(0, 3).map((m) => <li key={m.id}><span className="t">{when(m.start, tz, h24)}</span><span className="grow">{m.title}</span></li>)}</ul></>}</section>
    <section className="tile" id="tasks"><h2>Tasks</h2>{t.tasks.length ? <ul className="plain">{t.tasks.slice(0, 7).map((x) => <li key={x.id}><input type="checkbox" aria-label={`Complete ${x.title}`} data-task={x.title} onChange={() => done(x.id)} /><span className="grow">{x.title}</span>{x.due && <span className={overdue(x.due) ? 't late' : 't'}>{when(x.due, tz, h24)}</span>}</li>)}</ul> : <p className="status">No open tasks.</p>}</section>
    <section className="tile" id="reminders"><h2>Reminders</h2>{t.reminders.length ? <ul className="plain">{t.reminders.slice(0, 6).map((r) => <li key={r.id}><span className="t">{when(r.due!, tz, h24)}</span><span className="grow">{r.title}</span></li>)}</ul> : <p className="status">None today or tomorrow.</p>}</section>
    <section className="tile" id="mail"><h2>Important email</h2>{t.mail.length ? <ul className="plain">{t.mail.map((m) => <li key={m.id}><span className="grow"><strong>{m.from}</strong> {m.subject}</span></li>)}</ul> : <p className="status">No email account is connected. <button className="chip" onClick={() => onGo('Email')}>Connect</button></p>}</section>
    <FocusTimer focus={t.focus} reload={load} />
    <section className="tile" id="companion-status"><h2>{profile.companion.name || 'Companion'}</h2><p className="status">{t.focus ? 'Quiet while you focus.' : t.quiet ? 'Quiet hours.' : t.waiting.some((w) => w.hold) ? 'Holding something until a better moment.' : 'Here with you.'} {t.doneToday > 0 && `${t.doneToday} done today.`}</p>
      <div className="row"><button id="summon" onClick={() => void window.kannamma.setCompanionVisible(!companionVisible)}>{companionVisible ? 'Hide from desktop' : 'Show on desktop'}</button><button onClick={() => onGo('Reminders')}>All reminders</button><button onClick={() => onGo('Wardrobe')}>Change outfit</button></div></section>
  </main>;
}
