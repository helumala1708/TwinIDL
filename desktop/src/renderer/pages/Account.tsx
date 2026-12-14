import { useEffect, useState } from 'react';
import { useWorld } from '../WorldView';
import { Logo } from '../Brand';
import { Home } from './Home';

export const HELLO = 'I am your twin. Welcome to TwinIDL.';
/** Kannamma waves once, when she has arrived. */
export function useWave(when: unknown = 0) {
  const world = useWorld();
  useEffect(() => { let n = 0; const t = setInterval(() => { if (world?.actor) { clearInterval(t); setTimeout(() => { const a = world.actor; if (a && !a.busy) void a.gesture('wave'); }, 900); } else if (++n > 300) clearInterval(t); }, 200); return () => clearInterval(t); }, [world, when]);
  return world;
}
/** Home, sign up and sign in. Accounts live on this computer only, and the page says so. */
export function Account() {
  const [mode, setMode] = useState<'welcome' | 'signup' | 'login'>('welcome'), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [name, setName] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    const r = mode === 'signup' ? await window.kannamma.register({ email, password, name, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }) : await window.kannamma.login({ email, password });
    setPassword('');
    setBusy(false);
    if (r.status !== 200) setError((r.data as { error?: string } | null)?.error ?? 'That did not work.');
  };
  if (mode === 'welcome') return <Home onStart={() => setMode('signup')} onSignIn={() => setMode('login')} />;
  return <div className="authpage"><div className="homebar"><Logo full size={46} /></div><main className="authcard" data-auth={mode}><h1>{mode === 'signup' ? 'Create your account' : 'Welcome back'}</h1>
    <form className="stack" onSubmit={(e) => void submit(e)}>
      {mode === 'signup' && <label>What should I call you?<input id="name" value={name} maxLength={60} autoComplete="name" required autoFocus onChange={(e) => setName(e.target.value)} /></label>}
      <label>Email<input id="email" type="email" value={email} autoComplete="username" required autoFocus={mode === 'login'} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>Password<input id="password" type="password" value={password} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required minLength={mode === 'signup' ? 10 : 1} onChange={(e) => setPassword(e.target.value)} /></label>
      {mode === 'signup' && <p className="status">At least 10 characters. It cannot be recovered if you forget it, because nobody else has it.</p>}
      {error && <p role="alert" className="warn">{error}</p>}
      <div className="row"><button className="primary big" id="submit" disabled={busy}>{busy ? 'One moment…' : mode === 'signup' ? 'Create account' : 'Log in'}</button><button type="button" className="big" onClick={() => { setMode('welcome'); setError(''); }}>Back</button></div>
    <p className="status">Your account and everything in it stay on this computer.</p>
    </form></main></div>;
}
