import { existsSync, rmSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { app, BrowserWindow, dialog, ipcMain, powerMonitor, shell, Menu, nativeImage, net, protocol, screen, session, Tray, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AppState } from '../shared/ipc';
import { isThemeId, THEME_IDS, THEMES, type ThemeId } from '../shared/theme';
import { isAvatarRecord, isOriginal } from '../shared/avatarRecord';
import { merge, type Deep, type Profile, type User } from '../shared/profile';
import { authCall, backendPid, forgetSession, logout, request, startBackend, stopBackend, type Reply, stream } from './backend';
import { Listener, recognise } from './speech';
import { Camera } from './camera';
import { Outfits } from './outfits';
import { PlatformBrain } from './brain';
import { Voices } from './voices';
import type { Rect } from '../../engine/original/shared/types';
import type { PlatformCommand } from '../shared/brain';
import { CompanionWindow } from './companion';
import type { Notice } from '../shared/items';
import { analysePhoto } from './photo';
import { loadTheme, saveTheme } from './settings';
import { runSmoke } from './smoke';

const SMOKE = process.argv.includes('--smoke');
const SMOKE_LIMIT = Number(process.env.KP_LIMIT_S ?? 540) * 1000;
// A test run always ends itself: nothing outside ever has to stop it.
if (SMOKE) setTimeout(() => { console.log('TEST LIMIT REACHED, closing'); camera.stop(); voices.stop(); stopBackend(); app.exit(2); }, SMOKE_LIMIT);
if (SMOKE) { let low = 0; setInterval(() => { low = os.freemem() < 220 * 1048576 ? low + 1 : 0; if (low >= 4) { console.log('LOW MEMORY, test closed itself'); app.exit(4); } }, 500); }
if (SMOKE) app.commandLine.appendSwitch('js-flags', '--expose-gc');
const DIST = path.resolve(__dirname, '..');
const RENDERER = path.join(DIST, 'renderer');
const ROOT = path.resolve(DIST, '..', '..');
const FAKE_VOICE = path.join(ROOT, 'phase2-output', 'voice.wav');
// Tests never touch the real microphone or camera: Chromium is given recordings instead.
if (SMOKE) { app.commandLine.appendSwitch('use-fake-device-for-media-stream'); if (existsSync(FAKE_VOICE)) app.commandLine.appendSwitch('use-file-for-fake-audio-capture', FAKE_VOICE); }
/** The only files outside dist that the renderer may read. */
const AVATAR_FILES: Record<string, string> = {
  '/avatar/master.glb': path.join(ROOT, 'assets', 'master', 'kannamma_master.glb'),
  '/avatar/kannamma_head_v73_hair5_candidate.glb': path.join(ROOT, 'assets', 'master', 'kannamma_master.glb'),      // the same approved bytes under the name the original engine knows
  '/avatar/identity-field.json': path.join(ROOT, 'assets', 'identity', 'identity-field.json'),
};
const ORIGIN = 'kplatform://app';

// Smoke runs use their own profile, so they never touch the user's settings.
if (SMOKE) { app.setPath('userData', path.join(app.getPath('temp'), 'kannamma-platform-smoke')); for (const d of ['profiles', 'data', 'session.bin']) rmSync(path.join(app.getPath('userData'), d), { recursive: true, force: true }); }
else app.setPath('userData', process.env.KP_USERDATA ?? path.join(app.getPath('appData'), 'KannammaPlatform'));

protocol.registerSchemesAsPrivileged([{ scheme: 'kplatform', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let appWin: BrowserWindow | null = null;
let tray: Tray | null = null;
let themeId: ThemeId = 'muse';
let quitting = false;
const profileListeners: (() => void)[] = [], changeListeners: ((path: string) => void)[] = [];
let user: User | null = null, profile: Profile | null = null, ready = false, problem: string | null = null;

const state = (): AppState => ({
  ready, problem, user, profile,
  themeId, companionVisible: !!companion.win && companion.coming, companionPinned: pinned, camera: camera.state, cameraProblem,
  windowVisible: !!appWin && appWin.isVisible() && !appWin.isMinimized(),
});
function broadcast() {
  for (const w of [appWin, companion.win]) if (w && !w.isDestroyed()) w.webContents.send('state', state());
  buildTrayMenu();
}

const rendererErrors: string[] = [];
const secure = { preload: path.join(DIST, 'preload', 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true };

function guard(w: BrowserWindow) {
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.on('console-message', (e) => {
    if (e.level === 'error') rendererErrors.push(e.message);
    if (e.level === 'error' || (e.level === 'warning' && !e.message.includes('X4008'))) console.log(`[renderer ${e.level}] ${e.message}`); });
}

/** Application mode. Closing destroys the window (freeing its memory); the companion service lives on in the tray. */
function openApp() {
  if (appWin) { if (appWin.isMinimized()) appWin.restore(); appWin.show(); appWin.focus(); return; }
  const a = screen.getPrimaryDisplay().workArea;
  const w = new BrowserWindow({
    width: Math.min(1280, a.width), height: Math.min(800, a.height), minWidth: 720, minHeight: 520, show: false,
    title: 'TwinIDL', backgroundColor: '#101012', autoHideMenuBar: true, webPreferences: secure,
  });
  appWin = w;
  guard(w);
  w.once('ready-to-show', () => w.show());
  w.on('minimize', broadcast);
  w.on('restore', broadcast);
  w.on('show', broadcast);
  w.on('hide', broadcast);
  // she cannot be answered in a window nobody sees: an open reminder goes with the user to the desktop
  const away = () => { if (stageNow === 'room' && brain.current && !quitting) { stageNow = 'desktop'; brain.replay(); } };
  w.on('minimize', away); w.on('hide', away);
  w.on('closed', () => { if (appWin === w) { appWin = null; roomReady = false; away(); } if (!quitting) broadcast(); });
  void w.loadURL(`${ORIGIN}/app.html`);
}

/** Desktop mode: see companion.ts. */
const companion = new CompanionWindow({
  create: (o) => { const w = new BrowserWindow({ ...o, webPreferences: { ...secure, backgroundThrottling: false } }); guard(w); void w.loadURL(`${ORIGIN}/companion.html`); return w; },
  profile: () => profile, moved: () => undefined, changed: () => { if (!quitting) { if (!companion.win && stageNow === 'desktop') brain.stage('hidden'); broadcast(); } },
});
/** pinned: the user asked for it, so it stays. Otherwise it came with a reminder and leaves afterwards. */
let pinned = false;
/** Off at every start. Pages never get the camera: only the local worker does, and only after the user switches it on (Phase 11). */
const camera = new Camera(ROOT, (e) => {
  if (e.event === 'error') cameraProblem = e.message ?? 'The camera stopped.';
  if (e.event === 'on') cameraProblem = null;
  if (e.event === 'frame') { if (preview && appWin && !appWin.isDestroyed()) appWin.webContents.send('frame', e); return; }
  if (preview) { if (appWin && !appWin.isDestroyed()) appWin.webContents.send('camera', e); return; }      // while testing, a gesture only lights its lamp
  if (e.event === 'wave') { if (!companion.win || companion.scene === 'hidden') { setCompanion(true); } else companion.win.webContents.send('camera', e); }
  if (e.event === 'dismiss' && companion.win) setCompanion(false);
  if (appWin && !appWin.isDestroyed()) appWin.webContents.send('camera', e);
}, () => broadcast());
let cameraProblem: string | null = null;
const voices = new Voices(ROOT, { keep: SMOKE ? 45 : 900, store: path.join(app.getPath('userData'), 'voice-phrases'), active: () => !!appWin && !appWin.isDestroyed() && appWin.isVisible() && !appWin.isMinimized() });
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');      // the companion may speak a reminder nobody clicked for
/** Where she is: in the room while the app window is open in front of the user and she was not called to the desktop, otherwise on the desktop. */
let roomReady = false;
const roomUsable = () => !!appWin && !appWin.isDestroyed() && appWin.isVisible() && !appWin.isMinimized() && roomReady && !pinned;
const inRoom = () => roomUsable() && !forceDesktop && (!!appWin?.isFocused() || SMOKE);
let forceDesktop = false, stageNow: 'room' | 'desktop' = 'room';
let failNext = 0;      // tests only: the next answer cannot be saved
const brain = new PlatformBrain((m, p, b) => failNext > 0 && failNext-- ? Promise.resolve({ status: 503, data: {} }) : call(m, p, b), (id) => { appNotices = appNotices.filter((n) => n.id !== id); companion.notices = companion.notices.filter((n) => n.id !== id); companion.cards(); toPages(); changed(); });
brain.leaving = () => { if (appWin && !appWin.isDestroyed()) appWin.webContents.send('command', { type: 'hide', reason: 'handled' }); };
brain.start((c) => {
  const cmd = c as PlatformCommand;
  if (cmd.type === 'show') stageNow = inRoom() ? 'room' : 'desktop';
  if (stageNow === 'room' && appWin && !appWin.isDestroyed()) appWin.webContents.send('command', cmd); else if (cmd.type === 'show' || companion.win) companion.send(cmd);
});
function setCompanion(on: boolean, byUser = true) {
  if (on) { if (byUser) { pinned = true; companion.hiddenForFullscreen = false; } companion.send({ type: 'arrive' }); }
  else { const was = pinned; pinned = false; if (was && companion.win && companion.scene !== 'hidden' && byUser && !SMOKE) companion.send({ type: 'go' }); else companion.hide(); }
  broadcast();
}

function setTheme(id: ThemeId) { themeId = id; saveTheme(id); if (profile) { profile = { ...profile, themeId: id }; void call('PATCH', '/v1/me', { profile }); } broadcast(); void outfits.match(); }

function buildTrayMenu() {
  tray?.setToolTip(camera.state === 'off' ? 'TwinIDL' : 'TwinIDL: CAMERA ON');
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open TwinIDL', click: openApp },
    ...(camera.state !== 'off' ? [{ label: 'Turn the camera off', click: () => camera.stop() }, { type: 'separator' as const }] : []),
    { label: 'Focus for 25 minutes', enabled: !!user, click: () => void call('POST', '/v1/focus', { minutes: 25 }).then(changed) },
    { label: 'Reset companion position', enabled: !!user, click: () => void saveProfile({ desktop: { x: null, y: null } }) },
    { label: 'Show companion on desktop', type: 'checkbox', checked: !!companion.win, click: (i) => setCompanion(i.checked) },
    { label: 'Theme', submenu: THEME_IDS.map((id) => ({ label: THEMES[id].label, type: 'radio' as const, checked: id === themeId, click: () => setTheme(id) })) },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

function createTray() {
  const s = 16, px = Buffer.alloc(s * s * 4);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    if (Math.hypot(x - 7.5, y - 7.5) < 7) px.set([108, 80, 168, 255], (y * s + x) * 4); // BGRA disc
  }
  tray = new Tray(nativeImage.createFromBitmap(px, { width: s, height: s }));
  tray.setToolTip('TwinIDL');
  tray.on('click', openApp);
  buildTrayMenu();
}

/** Only our own top-level pages may call into the main process. */
function trusted(e: IpcMainInvokeEvent) {
  const f = e.senderFrame;
  if (!f || f !== e.sender.mainFrame || !f.url.startsWith(`${ORIGIN}/`)) throw new Error('forbidden');
}
const ipc = (ch: string, fn: (...a: unknown[]) => unknown) => ipcMain.handle(ch, (e, ...a: unknown[]) => { trusted(e); return fn(...a); });
function handle(channel: string, fn: (arg: unknown) => void) {
  ipcMain.handle(channel, (e: IpcMainInvokeEvent, arg: unknown) => {
    trusted(e);
    fn(arg);
    return state();
  });
}
handle('state:get', () => {});
handle('theme:set', (id) => { if (!isThemeId(id)) throw new Error('unknown theme'); setTheme(id); });
handle('companion:set', (on) => { if (typeof on !== 'boolean') throw new Error('expected boolean'); setCompanion(on); });
handle('app:open', openApp);
// ------------------------------------------------------------------ interruptions: the server decides, this process only reports and shows
let appNotices: Notice[] = [], locked = false, busyTicks = 0;
const changed = () => { for (const w of [appWin, companion.win]) if (w && !w.isDestroyed()) w.webContents.send('changed'); };
const toPages = () => { companion.cards(); if (appWin && !appWin.isDestroyed()) appWin.webContents.send('notices', appNotices); if (companion.win && !companion.win.isDestroyed()) companion.win.webContents.send('notices', companion.notices); };
async function tick(extra: Record<string, unknown> = {}) {
  if (!user || profile?.onboarding !== 'done') return null;
  const idle = powerMonitor.getSystemIdleTime();
  busyTicks = idle < 3 ? busyTicks + 1 : 0;
  const r = await call('POST', '/v1/tick', { idle, typing: busyTicks >= 4, locked: locked || powerMonitor.getSystemIdleState(60) === 'locked', appVisible: !!appWin?.isFocused(), ...extra });
  if (r.status !== 200) { if (r.status === 401) await refresh(); return null; }
  const d = r.data as { show: Notice[]; fullscreen: boolean; focus: unknown; quiet?: boolean; gone?: string[] };
  companion.setFullscreenHidden(d.fullscreen && !profile.interruption.duringFullscreen);
  const m = { focus: !!d.focus, quiet: !!d.quiet };
  if (m.focus !== mind.focus || m.quiet !== mind.quiet) { mind = m; tellMind(); }
  for (const id of d.gone ?? []) brain.gone(id);
  for (const n of d.show) deliver(n);
  if (d.show.length) changed();
  return d;
}
function deliver(n: Notice) {
  if (n.level >= 2) { if (n.level === 3) companion.setFullscreenHidden(false); brain.feed(n); return; }
  // a subtle notification is a card and nothing more: she is not troubled for it
  if (roomUsable() && appWin!.isFocused() || SMOKE && roomUsable() && !forceDesktop) appNotices = [...appNotices.filter((x) => x.id !== n.id), n].slice(-4);
  else { companion.notices = [...companion.notices.filter((x) => x.id !== n.id), n].slice(-4); companion.open(); companion.cards(); }
  toPages();
}
let mind = { focus: false, quiet: false };
const tellMind = () => { for (const w of [appWin, companion.win]) if (w && !w.isDestroyed()) w.webContents.send('mind', mind); };
ipc('brain:respond', (id, a) => { if (typeof id !== 'number' || typeof a !== 'string' || !/^[a-z_]{2,12}$/.test(a)) throw new Error('invalid answer'); return brain.respond(id, a); });
const fromDesk = (e: IpcMainEvent) => !!companion.win && e.sender === companion.win.webContents, fromApp = (e: IpcMainEvent) => !!appWin && !appWin.isDestroyed() && e.sender === appWin.webContents;
ipcMain.on('scene:ready', (e) => { if (fromDesk(e)) { companion.sceneReady(); tellMind(); } });
ipcMain.on('scene:visible', (e, on) => { if (fromDesk(e)) companion.show(on === true); });
ipcMain.on('scene:state', (e, s) => { if (typeof s !== 'string') return; if (fromDesk(e)) companion.setScene(s); else if (fromApp(e)) roomScene = s; else return; if ((fromDesk(e) ? 'desktop' : 'room') === stageNow) brain.stage(s); if (fromDesk(e)) broadcast(); });
ipcMain.on('scene:rects', (e, r) => { if (fromDesk(e) && Array.isArray(r) && r.length < 12 && r.every((x) => x && [x.x, x.y, x.w, x.h].every((v) => Number.isFinite(v)))) companion.hitRects(r as Rect[]); });
ipcMain.on('room:ready', (e, on) => { if (!fromApp(e)) return; roomReady = on === true; if (roomReady) tellMind(); else if (stageNow === 'room' && brain.current) { stageNow = 'desktop'; brain.replay(); } });
let roomScene = 'hidden';
ipc('companion:place', (f) => { if (typeof f === 'number' && f >= 0 && f <= 1) void saveProfile({ desktop: { x: Math.round(f * 1000) } }); });
setInterval(() => { if (!SMOKE) void tick(); }, 5000);
ipc('speech:recognise', (b) => { if (!(b instanceof Uint8Array) || b.length > 2_000_000) throw new Error('expected a short recording'); if (!profile?.privacy.microphone) throw new Error('the microphone is off'); return recognise(ROOT, b); });
ipc('connect', async (k) => {
  if (k !== 'google' && k !== 'microsoft') throw new Error('unknown provider');
  const r = await call('POST', `/v1/connections/${k}/start`, {}), url = (r.data as { url?: string } | null)?.url;
  if (r.status !== 200 || !url) return r;
  if (!/^https:\/\/(accounts\.google\.com|login\.microsoftonline\.com)\//.test(url)) throw new Error('unexpected address');
  if (SMOKE) openedLinks.push(url); else await shell.openExternal(url);      // the sign-in page opens in the user's own browser, never inside the app
  return { status: 200, data: { waiting: true } };
});
setInterval(() => { if (!SMOKE && user && profile?.onboarding === 'done' && !locked) void call('POST', '/v1/connections/sync', {}).then(changed); }, 300000);
ipc('voice:list', () => voices.list());
ipc('voice:say', (text, id, rate, tail, low, emo) => {
  if (typeof text !== 'string' || typeof id !== 'string' || typeof rate !== 'number' || !Number.isFinite(rate) || text.length > 1000) throw new Error('invalid speech request');
  return voices.say(text, id, rate, typeof tail === 'number' && tail >= 0.02 && tail <= 0.3 ? tail : 0.14, low === true, typeof emo === 'string' && emo.length < 40 ? emo : '');
});
ipcMain.on('voice:cancel', (e) => { if (fromApp(e) || fromDesk(e)) voices.cancel(); });
ipc('speech:ready', () => { if (profile?.privacy.microphone) listener.ready(); else listener.rest(); return true; });
ipc('voice:warm', async (id, rate) => { if (typeof id !== 'string' || typeof rate !== 'number' || !user) throw new Error('invalid voice'); if (profile?.ai.provider === 'local' && os.freemem() < (profile.ai.model === 'qwen3:0.6b' ? 600_000_000 : 3_600_000_000)) return false; const r = await call('GET', '/v1/phrases'), d = r.data as { fixed?: string[]; personal?: string[] }; return voices.warm(id, rate, d?.fixed ?? [], d?.personal ?? []); });
const listener = new Listener(ROOT);
ipcMain.on('speech:start', (e) => { if (fromApp(e) && profile?.privacy.microphone) listener.start(); });
ipcMain.on('speech:feed', (e, b) => { if (fromApp(e) && profile?.privacy.microphone && b instanceof Uint8Array && b.length <= 65536) listener.feed(b); });
ipcMain.on('speech:cancel', (e) => { if (fromApp(e)) listener.cancel(); });
ipc('speech:end', () => { if (!profile?.privacy.microphone) { listener.cancel(); throw new Error('the microphone is off'); } return listener.end().finally(() => setTimeout(() => { if (profile?.privacy.microphone) listener.ready(); }, 1500)); });
ipc('chat:ask', async (id, text) => {
  if (typeof id !== 'number' || typeof text !== 'string' || !text.trim() || text.length > 500) throw new Error('invalid message');
  if (profile?.ai.provider === 'local' && profile.ai.model !== 'qwen3:0.6b' && voices.pid && os.freemem() < 2_400_000_000) { voices.stop(); await new Promise((f) => setTimeout(f, 600)); }
  let data: unknown = null, bad: string | null = null;
  const status = await stream(ROOT, '/v1/chat/stream', { text }, (x) => { if (typeof x.part === 'string') appWin?.webContents.send('chat:part', id, x); else if (x.done) data = x.done; else if (typeof x.error === 'string') bad = x.error; else if (typeof x.detail === 'string') bad = x.detail; });
  if (status === 401) await refresh();
  for (const f of changeListeners) f('/v1/chat');
  return data ? { status: 200, data } : { status: status === 200 ? 500 : status, data: { error: bad ?? 'That did not work.' } };
});
let preview = false;
ipc('camera:set', (on, pre) => {
  if (on !== true) { camera.stop(); return true; }
  if (!user || !profile?.privacy.camera) throw new Error('the camera is off in Settings');
  cameraProblem = null;
  if (camera.state !== 'off') camera.stop();
  preview = pre === true;
  camera.start({ preview, gestures: preview || profile.privacy.gestures, presence: profile.privacy.presence, dismiss: profile.privacy.dismissGesture }, SMOKE ? testVideo ?? 'missing.avi' : undefined);      // tests never open the real camera
  return true;
});
// Presentation: a temporary account made by the server, with labelled sample data. Nobody else's data is open while it runs, and it is deleted at the end.
ipc('demo:start', async () => {
  if (user) { camera.stop(); setCompanion(false); await logout(ROOT); await refresh(); }
  const r = await authCall(ROOT, '/v1/auth/demo', { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  await refresh();
  return r.status === 200;
});
ipc('demo:end', async () => { if (!user?.email.endsWith('@demo.invalid')) throw new Error('no presentation is running'); setCompanion(false); await call('DELETE', '/v1/demo'); forgetSession(); await refresh(); return true; });
ipc('camera:look', () => camera.look());
let testVideo: string | null = null;
profileListeners.push(() => { if (!user || !profile?.privacy.microphone) listener.rest(); });
profileListeners.push(() => { if (!user || !profile?.privacy.camera) camera.stop(); });
ipc('companion:notices', () => companion.notices);
ipc('notices', () => appNotices);
ipc('notice:done', (id) => { appNotices = appNotices.filter((n) => n.id !== id); companion.notices = companion.notices.filter((n) => n.id !== id); toPages(); changed(); });
ipc('link:open', async (u) => { if (typeof u !== 'string' || !/^https:\/\/[^\s"<>]{3,800}$/.test(u)) throw new Error('not a web link'); if (SMOKE) { openedLinks.push(u); return true; } await shell.openExternal(u); return true; });
const openedLinks: string[] = [];
profileListeners.push(() => { companion.apply(); if (!user) { brain.stop(); appNotices = []; companion.notices = []; } });
changeListeners.push(() => changed());
// ------------------------------------------------------------------ account, profile and documents, all through the local server
const call = (m: string, p: string, body?: unknown) => request(ROOT, m, p, body);
async function refresh() {
  const r = await call('GET', '/v1/me');
  ready = r.status !== 503;
  problem = r.status === 503 ? (r.data as { error?: string }).error ?? 'The local server is not running.' : null;
  if (r.status === 200) { const d = r.data as { user: User; profile: Profile }; user = d.user; profile = d.profile; themeId = d.profile.themeId; } else { user = null; profile = null; if (r.status === 401) forgetSession(); }
  onProfile();
  broadcast();
}
/** Everything that depends on who is logged in and how they set things up. Later phases add to this. */
function onProfile() { for (const f of profileListeners) f(); }
const doc = async (k: string) => ((await call('GET', `/v1/docs/${k}`)).data as { value?: unknown } | null)?.value ?? null;
const putDoc = async (k: string, v: unknown) => { const r = await call('PUT', `/v1/docs/${k}`, { value: v }); if (r.status !== 200) throw new Error((r.data as { error?: string } | null)?.error ?? 'not saved'); };
async function saveProfile(p: unknown) {
  if (!user || !profile || typeof p !== 'object' || !p) throw new Error('not logged in');
  const r = await call('PATCH', '/v1/me', { profile: merge(profile, p as Deep<Profile>) });
  if (r.status === 200) { const d = r.data as { user: User; profile: Profile }; user = d.user; profile = d.profile; themeId = d.profile.themeId; saveTheme(themeId); onProfile(); broadcast(); }
  return r.status === 200;
}
const creds = (v: unknown) => { if (!v || typeof v !== 'object') throw new Error('expected details'); return Object.fromEntries(Object.entries(v).filter(([k, x]) => ['email', 'password', 'name', 'timeZone', 'old', 'new'].includes(k) && typeof x === 'string' && x.length < 400)); };
const entered = async (r: Reply) => { if (r.status === 200) await refresh(); return r; };
ipc('auth:register', async (b) => entered(await authCall(ROOT, '/v1/auth/register', creds(b))));
ipc('auth:login', async (b) => entered(await authCall(ROOT, '/v1/auth/login', creds(b))));
ipc('auth:password', async (b) => entered(await authCall(ROOT, '/v1/me/password', creds(b))));
ipc('auth:logout', async () => { await logout(ROOT); setCompanion(false); await refresh(); return true; });
ipc('auth:delete', async (b) => { const r = await call('POST', '/v1/me/delete', creds(b)); if (r.status === 200) { forgetSession(); setCompanion(false); await refresh(); } return r; });
ipc('profile:save', saveProfile);
/** Pages may use these addresses and no others; the session is added here. */
const API = /^\/v1\/(me|history|items(\/[a-z0-9-]{1,40}(\/[a-z]{1,14})?)?|parse|today|focus|briefing|chat|memory(\/[a-z0-9-]{1,40})?|talk|ai(\/(stop|test|model|trial))?|connections(\/[a-z]{1,12}(\/[a-z]{1,12})?)?|events|mail)(\?[a-zA-Z0-9=&.%_-]{0,200})?$/;
ipc('api', async (m, p, b) => {
  if (typeof m !== 'string' || !['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(m) || typeof p !== 'string' || !API.test(p)) throw new Error('not allowed');
  if (p === '/v1/chat' && profile?.ai.provider === 'local' && profile.ai.model !== 'qwen3:0.6b' && voices.pid && os.freemem() < 2_400_000_000) { voices.stop(); await new Promise((f) => setTimeout(f, 600)); }      // the idle voice makes room for the language model, and comes back when it is needed
  const r = await call(m, p, b);
  if (r.status === 401) await refresh(); else if (p === '/v1/me' && m === 'PATCH' && r.status === 200) await refresh();
  if (m !== 'GET') for (const f of changeListeners) f(p);
  return r;
});
ipc('data:export', async () => {
  const r = await call('POST', '/v1/me/export', {});
  if (r.status !== 200 || !appWin) return null;
  const d = await dialog.showSaveDialog(appWin, { title: 'Export my data', defaultPath: 'kannamma-export.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (d.canceled || !d.filePath) return null;
  await writeFile(d.filePath, JSON.stringify(r.data, null, 2), 'utf8');
  return d.filePath;
});
const outfits = new Outfits(ROOT, { theme: () => themeId, user: () => user?.id ?? null, doc, put: putDoc, tell: (r) => { for (const w of [appWin, companion.win]) if (w && !w.isDestroyed()) w.webContents.send('avatar', r); } });
ipc('outfit:match', async () => { await outfits.match(); return true; });
ipc('prefs:load', (k) => { if (k !== 'wardrobe' && k !== 'personal' && k !== 'humantests') throw new Error('unknown document'); return doc(k); });
ipc('prefs:save', async (k, v) => { if ((k !== 'wardrobe' && k !== 'personal' && k !== 'humantests') || !v || typeof v !== 'object' || (k === 'personal' && !isAvatarRecord(v))) throw new Error('unknown document'); await putDoc(k, v); return true; });
ipc('avatar:load', async () => { const r = await doc('avatar'); return isAvatarRecord(r) ? r : null; });
ipc('avatar:save', async (r) => { if (!isAvatarRecord(r)) throw new Error('not a valid avatar'); await putDoc('avatar', r); if (!isOriginal(r)) await putDoc('personal', r); onProfile(); return true; });
ipc('avatar:delete', async () => { const r = await call('DELETE', '/v1/docs/avatar'); await call('DELETE', '/v1/docs/personal'); onProfile(); return r.status === 200; });
ipcMain.handle('photo:analyse', (e, bytes: unknown, base: unknown) => {
  trusted(e);
  if (!(bytes instanceof Uint8Array)) throw new Error('expected bytes');
  if (base !== 'feminine' && base !== 'masculine') throw new Error('the base must be chosen');   // never inferred from the photograph
  return analysePhoto(ROOT, bytes, base);
});

if (!SMOKE && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => { if (argv.includes('--quit')) app.quit(); else openApp(); });      // `electron . --quit` closes the running application properly
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { camera.stop(); voices.stop(); stopBackend(); });
  app.on('window-all-closed', () => { /* keep the companion service running in the tray */ });
  void app.whenReady().then(async () => {
    // Read and answered directly: net.fetch on file URLs kept about 4 MB in the main process per Studio visit.
    const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.map': 'application/json' };
    const serve = async (f: string) => {
      try { return new Response(await readFile(f), { headers: { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store' } }); } catch { return new Response('not found', { status: 404 }); }
    };
    protocol.handle('kplatform', async (req) => {
      const url = new URL(req.url);
      const av = url.hostname === 'app' ? /^\/avatar\/(neutral|masculine)\/((?:wardrobe\/)?[a-z0-9_-]+\.(?:json|png|glb|kgm))$/.exec(url.pathname) : null;   // avatar assets only: fixed folders, plain names
      if (av) return serve(path.join(ROOT, 'assets', av[1]!, ...av[2]!.split('/')));
      const avatar = url.hostname === 'app' ? AVATAR_FILES[url.pathname] : undefined;
      if (avatar) return serve(avatar);
      const file = path.normalize(path.join(RENDERER, decodeURIComponent(url.pathname)));
      if (url.hostname !== 'app' || !file.startsWith(RENDERER + path.sep)) return new Response('forbidden', { status: 403 });
      return serve(file);
    });
    // Everything is refused, except the microphone and the camera when the user has switched them on in this account.
    const allowed = (url: string, kinds: string[]) => url.startsWith(`${ORIGIN}/`) && !!user && kinds.length > 0 && kinds.every((k) => k === 'audio' && !!profile?.privacy.microphone);
    session.defaultSession.setPermissionRequestHandler((w, p, cb, d) => cb(p === 'media' && w === appWin?.webContents && allowed(w.getURL(), (d as { mediaTypes?: string[] }).mediaTypes ?? [])));
    session.defaultSession.setPermissionCheckHandler((w, p, origin, d) => p === 'media' && w === appWin?.webContents && allowed(origin.endsWith('/') ? origin : `${origin}/`, d.mediaType && d.mediaType !== 'unknown' ? [d.mediaType] : []));
    themeId = loadTheme();
    void startBackend(ROOT).then(refresh, (e: Error) => { problem = e.message; broadcast(); });
    powerMonitor.on('lock-screen', () => { locked = true; });
    powerMonitor.on('unlock-screen', () => { locked = false; });
    createTray();
    openApp();
    if (SMOKE) powerMonitor.getSystemIdleState(60);
    if (SMOKE) await runSmoke({ relaunch: async () => { appWin?.destroy(); stopBackend(); await new Promise((r) => setTimeout(r, 1500)); user = profile = null; await refresh(); openApp(); await new Promise((r) => setTimeout(r, 1500)); return appWin!; }, app, getApp: () => appWin, getCompanion: () => companion.win, voices, serverPid: backendPid, secondInstance: () => new Promise((r) => { app.requestSingleInstanceLock(); const p = spawn(process.execPath, [path.join(DIST, 'main', 'main.cjs'), '--second'], { env: { ...process.env, KP_USERDATA: app.getPath('userData') }, stdio: 'ignore' }); const t = setTimeout(() => r(null), 20000); p.on('exit', (code) => { clearTimeout(t); r(code); }); }), companion: companion as never, brain, failNext: (n: number) => { failNext = n; }, desktopOnly: (on: boolean) => { forceDesktop = on; }, stageNow: () => stageNow, roomScene: () => roomScene, tick, openedLinks, camera, setVideo: (v: string | null) => { testVideo = v; }, fakeVoice: existsSync(FAKE_VOICE), openApp, setCompanion, setTheme, rendererErrors, out: path.resolve(DIST, '..', 'smoke-output') });
  });
}
