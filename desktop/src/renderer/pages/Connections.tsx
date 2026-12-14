import { useCallback, useEffect, useState } from 'react';
import { when, type Mail } from '../../shared/items';
import type { Profile } from '../../shared/profile';

interface Conn { id: string; name: string; configured: boolean; connected: boolean; account: string | null; scopes: string[]; lastSync: number | null; problem: string | null; waiting: boolean }
const api = (m: string, p: string, b?: unknown) => window.kannamma.api(m, p, b);
/** Account status is always what the server reports: nothing is shown as connected unless it is. */
export function Connections({ profile }: { profile: Profile }) {
  const [list, setList] = useState<Conn[]>([]), [note, setNote] = useState('');
  const load = useCallback(() => { void api('GET', '/v1/connections').then((r) => { if (r.status === 200) setList((r.data as { connections: Conn[] }).connections); }); }, []);
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, [load]);
  const connect = async (c: Conn) => { setNote(''); const r = await window.kannamma.connectAccount(c.id); if (r.status !== 200) setNote((r.data as { error?: string })?.error ?? 'That did not work.'); else setNote(`Finish signing in to ${c.name} in your browser.`); load(); };
  return <section className="connections">{list.map((c) => <div className="tile" key={c.id} data-provider={c.id} data-connected={c.connected || undefined}><strong>{c.name === 'Google' ? 'Gmail and Google Calendar' : 'Outlook and Microsoft Calendar'}</strong>
    <p className="state" data-state={c.connected ? c.problem ? 'problem' : 'on' : c.configured ? 'off' : 'awaiting'}>{c.connected ? c.problem ? 'Needs attention' : 'Connected' : c.waiting ? 'Waiting for your browser' : c.configured ? 'Not connected' : 'Awaiting configuration'}</p>
    {c.connected ? <dl><dt>Account</dt><dd>{c.account ?? 'unknown'}</dd><dt>Last read</dt><dd>{c.lastSync ? when(c.lastSync, profile.timeZone, profile.clock24) : 'not yet'}</dd><dt>Permission</dt><dd>{c.scopes.map((s) => s === 'mail' ? 'read email' : 'read calendar').join(', ') || 'none'}</dd></dl>
      : <p className="status">{c.configured ? 'Will ask for permission to read email, to read the calendar, and to see your address. Never to send, change or delete.' : `A free registration with ${c.name} is missing on this computer. The steps are in docs/CONNECTIONS.md.`}</p>}
    {c.problem && <p className="warn">{c.problem}</p>}{c.waiting && <p className="status">Waiting for you to finish in the browser…</p>}
    <div className="row">{c.connected ? <><button onClick={() => void api('POST', '/v1/connections/sync', {}).then(load)}>Read now</button><button data-disconnect={c.id} onClick={() => void api('DELETE', `/v1/connections/${c.id}`).then(() => { setNote(`${c.name} disconnected. What was read from it was deleted here.`); load(); })}>Disconnect</button></> : <button className="primary" data-connect={c.id} disabled={!c.configured} onClick={() => void connect(c)}>Connect</button>}</div></div>)}
    {note && <p role="status">{note}</p>}<p className="status">Permission is for reading only. Nothing can be sent, changed or deleted in your accounts.</p></section>;
}
export function Email({ profile }: { profile: Profile }) {
  const [mail, setMail] = useState<Mail[]>([]), [note, setNote] = useState(''), tz = profile.timeZone, h24 = profile.clock24;
  const load = useCallback(() => { void api('GET', '/v1/mail').then((r) => { if (r.status === 200) setMail((r.data as { mail: Mail[] }).mail); }); }, []);
  useEffect(() => { load(); return window.kannamma.onChanged(load); }, [load]);
  const follow = (m: Mail, s: number) => void api('POST', '/v1/mail', { id: m.id, due: Date.now() / 1000 + s }).then((r) => setNote(r.status === 200 ? 'Reminder added.' : 'That could not be added.'));
  const row = (m: Mail) => <li key={m.id} data-mail={m.subject}><div className="grow"><strong>{m.from}</strong> {m.subject}<br /><small>{when(m.at, tz, h24)} {m.source}. {m.summary}</small></div><div className="row">{m.link && <button className="chip" onClick={() => void window.kannamma.openLink(m.link!)}>Open</button>}<button className="chip" onClick={() => follow(m, 3600)}>{m.action ? 'Remind me to follow up' : 'Remind me'}</button></div></li>;
  return <div className="email">{mail.some((m) => m.important) && <><h2>Important</h2><ul className="plain items">{mail.filter((m) => m.important).map(row)}</ul></>}{mail.some((m) => !m.important) && <details><summary>Everything else from the last days</summary><ul className="plain items">{mail.filter((m) => !m.important).map(row)}</ul></details>}{!mail.length && <p className="status">No email has been read. Connect an account below.</p>}{note && <p role="status">{note}</p>}<Connections profile={profile} /></div>;
}
