import { useState } from 'react';
import { ACTION_LABEL, fromLocal, toLocal, when, type Notice } from '../shared/items';

const SNOOZE = [5, 10, 30, 60];
/** Carries out a notification's action. Returns a message for the user, or null when done. */
export async function act(n: Notice, a: string, body: Record<string, unknown> = {}): Promise<string | null> {
  const K = window.kannamma;
  if (a === 'join' && n.link) await K.openLink(n.link);
  if (a === 'open') { if (n.link) await K.openLink(n.link); else await K.openApp(); }
  if (a === 'later' && n.mailId) { const r = await K.api('POST', '/v1/items', { kind: 'reminder', type: 'reminder', title: `Email: ${n.title}`.slice(0, 200), due: Date.now() / 1000 + 3600 }); if (r.status !== 200) return 'That could not be saved.'; }
  const r = n.itemId && !['open', 'later'].includes(a) ? await K.api('POST', `/v1/items/${n.itemId}/${a}`, body) : await K.api('POST', '/v1/events', { dismiss: n.id });
  return r.status === 200 ? null : (r.data as { error?: string })?.error ?? 'That did not work.';
}
/** Shape and motion come from the theme; actions come from what the notification is about. */
export function NoticeCard({ notice: n, timeZone, h24, onDone, compact = false }: { notice: Notice; timeZone: string; h24?: boolean; onDone(a: string): void; compact?: boolean }) {
  const [mode, setMode] = useState<'' | 'snooze' | 'reschedule'>(''), [at, setAt] = useState(() => toLocal(Date.now() / 1000 + 3600, timeZone)), [error, setError] = useState('');
  const go = async (a: string, body?: Record<string, unknown>) => { const e = await act(n, a, body); if (e) setError(e); else onDone(a); };
  return <article className={`notice ${n.category}`} data-notice={n.category} data-id={n.id}>
    <header><strong>{n.title}</strong>{!['dismiss', 'skip'].some((a) => n.actions.includes(a)) && <button className="x" aria-label="Dismiss" data-action="dismiss" onClick={() => void go('dismiss')}>×</button>}</header>
    {n.detail && <p>{n.detail}</p>}
    {n.due && <small>{n.category === 'meeting' ? 'Starts ' : ''}{when(n.due, timeZone, h24)}</small>}
    {mode === '' && <div className="row">{n.actions.map((a, i) => <button key={a} data-action={a} className={i === 0 ? 'primary' : ''} onClick={() => { if (a === 'snooze' || a === 'reschedule') setMode(a); else void go(a); }}>{ACTION_LABEL[a]}</button>)}</div>}
    {mode === 'snooze' && <div className="row">{SNOOZE.map((m) => <button key={m} data-snooze={m} onClick={() => void go('snooze', { minutes: m })}>{m < 60 ? `${m} min` : '1 hour'}</button>)}</div>}
    {mode === 'reschedule' && <div className="row">{compact ? [['In 1 hour', 3600], ['In 3 hours', 10800], ['Tomorrow', 86400]].map(([l, s]) => <button key={l} onClick={() => void go('reschedule', { due: Date.now() / 1000 + Number(s) })}>{l}</button>) : <><input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /><button className="primary" onClick={() => { const t = fromLocal(at, timeZone); if (t) void go('reschedule', { due: t }); }}>Move</button></>}<button onClick={() => setMode('')}>Back</button></div>}
    {error && <p role="alert" className="warn">{error}</p>}
  </article>;
}
