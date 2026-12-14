import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { originalRecord, companionOf, isOriginal, type AvatarRecord } from '../shared/avatarRecord';
import type { AppState } from '../shared/ipc';
import { flowStep, type Deep, type Profile } from '../shared/profile';
import { THEMES } from '../shared/theme';
import { applyTheme } from './applyTheme';
import type { Notice } from '../shared/items';
import { NoticeCard } from './NoticeCard';
import { Connections, Email } from './pages/Connections';
import { Calendar } from './pages/Calendar';
import { Dashboard } from './pages/Dashboard';
import { Reminders } from './pages/Reminders';
import { CameraLight, CameraSettings } from './CameraControls';
import { Talk } from './Talk';
import { MyCompanion } from './pages/MyCompanion';
import { Account } from './pages/Account';
import { forgetPending, Onboarding } from './pages/Onboarding';
import { Infinity_, Logo, Wordmark } from './Brand';
import { Settings } from './pages/Settings';
import { Wardrobe } from './pages/Wardrobe';
import { RoomControls } from './RoomControls';
import { ThemePicker } from './ThemePicker';
import { WorldView } from './WorldView';
import { setQuality } from './quality';
import { Demo, isDemo } from './Demo';
import { clock } from './clock';
import { ClockSettings, HeaderClock } from './HeaderClock';
import { Icon } from './Icon';
import { TestLab } from './pages/TestLab';

const Studio = lazy(() => import('./Studio'));
const PAGES = ['Home', 'My Companion', 'Reminders', 'Calendar', 'Email', 'Wardrobe', 'Settings'] as const;
type Page = (typeof PAGES)[number] | 'Test with me' | 'Stage';

const HOST = originalRecord();      // one object, so she is not loaded again at every change of state
function App() {
  const [s, setS] = useState<AppState | null>(null), [page, setPage] = useState<Page>('Home'), [record, setRecord] = useState<AvatarRecord | null>(null), [themes, setThemes] = useState(false), [making, setMaking] = useState(false), [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const off = window.kannamma.onState(setS);
    void window.kannamma.getState().then(setS);
    return off;
  }, []);
  const [notices, setNotices] = useState<Notice[]>([]);
  useEffect(() => { void window.kannamma.notices().then(setNotices); return window.kannamma.onNotice(setNotices); }, []);
  const uid = s?.user?.id ?? null;
  useEffect(() => { setRecord(null); setPage('Home'); setThemes(false); setMaking(false); setLoaded(false); forgetPending(); void import('./Studio').then((m) => m.forgetDraft()); }, [uid]);      // nothing of one account is left on screen for the next
  useEffect(() => { if (uid && !(page === 'My Companion' && making)) void window.kannamma.loadAvatar().then((r) => { setRecord(r); setLoaded(true); }); }, [page, uid, making]);
  const brand = !s?.ready || !s.user || (!!s.profile && s.profile.onboarding !== 'done' && ['photo', 'base', 'avatar'].includes(flowStep(s.profile.onboarding)));      // until somebody has moved in, the app looks like TwinIDL and not like one of its worlds
  useEffect(() => { if (s) applyTheme(s.themeId, brand); }, [s?.themeId, brand]);
  const save = useCallback((p: Deep<Profile>) => { void window.kannamma.saveProfile(p); }, []);
  // a change of world dresses the companion in the main process; this window only follows
  useEffect(() => window.kannamma.onAvatar((r) => { setRecord(r); setLoaded(true); }), []);
  if (!s) return null;
  setQuality(s.profile?.graphics.quality ?? 'low');
  const t = THEMES[s.themeId], profile = s.profile, user = s.user;
  clock.set(profile ? { tz: profile.timeZone, h24: profile.clock24, ...profile.clock } : {});
  if (!s.ready) return <div className="shell solo"><main className="center splash"><Logo full size={64} />{s.problem ? <p role="alert">{s.problem}</p> : <i className="dots" role="status" aria-label="Starting" />}</main></div>;
  if (!user || !profile) return <Account />;
  if (profile.onboarding !== 'done') return flowStep(profile.onboarding) === 'avatar'
    ? <div className="shell solo"><Onboarding profile={profile} record={record} save={save} onRecord={setRecord} /></div>
    : <>{s.windowVisible && <WorldView themeId={s.themeId} record={record ?? HOST} inset={flowStep(profile.onboarding) === 'wardrobe' ? -600 : 560}><Onboarding profile={profile} record={record} save={save} onRecord={setRecord} /></WorldView>}</>;
  const studio = page === 'My Companion' && making;
  return <>
    {s.windowVisible && !studio && <WorldView key={profile.graphics.quality} themeId={s.themeId} record={loaded && !s.companionPinned && !s.companionVisible ? record ?? HOST : null} inset={560}>
      {page === 'My Companion' && <main className="pagepanel"><MyCompanion record={companionOf(record)} onRecord={setRecord} onCreate={() => setMaking(true)} onWardrobe={() => setPage('Wardrobe')} /></main>}
      {page === 'Home' && <RoomControls />}
      {page === 'Home' && (s.companionPinned || s.companionVisible) && <div className="noavatar" id="away">{profile.companion.name} is on your desktop. <button className="primary" onClick={() => void window.kannamma.setCompanionVisible(false)}>Call back</button></div>}
      <Talk key={'t' + user.id} user={user} profile={profile} notices={notices} onGo={(p) => setPage(p as Page)} show={page === 'Home'} />
      {page === 'Home' && <Dashboard key={user.id} user={user} profile={profile} companionVisible={s.companionVisible} onGo={(p) => setPage(p as Page)} />}
      {page === 'Reminders' && <main className="pagepanel wide"><h1>Reminders</h1><Reminders key={user.id} profile={profile} /></main>}
      {page === 'Calendar' && <main className="pagepanel"><h1>Calendar</h1><Calendar key={user.id} profile={profile} /><Connections profile={profile} /></main>}
      {page === 'Email' && <main className="pagepanel"><h1>Email</h1><Email key={user.id} profile={profile} /></main>}
      {page === 'Wardrobe' && <main className="pagepanel"><h1>Wardrobe</h1><Wardrobe key={companionOf(record).provider + companionOf(record).base} themeId={s.themeId} record={companionOf(record)} onChange={setRecord} /></main>}
      {page === 'Test with me' && <main className="pagepanel"><h1>Test with me</h1><TestLab s={s} profile={profile} save={save} base={companionOf(record).base} /></main>}
      {isDemo(user.email) && <Demo go={{ page: (p) => setPage(p as Page), record: (r) => { setRecord(r); void window.kannamma.saveAvatar(r); }, theme: (x) => void window.kannamma.setTheme(x as typeof s.themeId) }} />}
      {page === 'Settings' && <main className="pagepanel"><h1>Settings</h1><Settings key={user.id} user={user} profile={profile} save={save} base={companionOf(record).base} extra={<><details id="clock-section"><summary>Clock</summary><ClockSettings profile={profile} save={save} /></details><CameraSettings s={s} profile={profile} save={save} /><details id="lab-section"><summary>Test with me</summary><p>Check the camera, gestures, microphone, voice and lips yourself.</p><button id="open-lab" onClick={() => setPage('Test with me')}>Open</button></details><details><summary>Presentation</summary><p>A guided tour for an audience, in a temporary account with sample data. You are logged out first, so nothing of yours can be shown.</p><button id="start-demo" onClick={() => void window.kannamma.startDemo()}>Start the presentation</button></details></>} /></main>}
    </WorldView>}
    <div className="shell">
      <header><span className="twinmark" title="Twin in Digital Life"><Infinity_ size={30} /><Wordmark /></span><strong className="brand">{profile.companion.name || 'Kannamma'}</strong>
        <span className="grow" /><HeaderClock profile={profile} save={save} />
        <button id="theme-menu" aria-expanded={themes} onClick={() => setThemes(!themes)}>Theme: {t.label}</button></header>
      {themes && <div className="themepanel"><ThemePicker value={s.themeId} onChoose={(id) => void window.kannamma.setTheme(id)} /><button onClick={() => setThemes(false)}>Close</button></div>}
      <nav aria-label="Pages">{PAGES.map((p) => <button key={p} aria-current={p === page ? 'page' : undefined} onClick={() => setPage(p)}><Icon name={p} />{p}</button>)}</nav>
      {studio ? <Suspense fallback={<main><p>Loading…</p></main>}>{s.windowVisible && <Studio onBack={() => setMaking(false)} onSaved={(r) => { setRecord(r); setMaking(false); void window.kannamma.matchOutfit(); }} />}</Suspense>
        : null}
      <CameraLight s={s} />
      <div className="noticestack" aria-live="polite">{notices.map((n) => <NoticeCard key={n.id} notice={n} timeZone={profile.timeZone} h24={profile.clock24} onDone={() => void window.kannamma.noticeDone(n.id)} />)}</div>
    </div>
  </>;
}

createRoot(document.getElementById('root')!).render(<App />);
