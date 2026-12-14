import { useSyncExternalStore } from 'react';

export interface ClockSettings { tz: string; h24: boolean; seconds: boolean; date: boolean; room: boolean }
/** One heartbeat for every clock in the window: it beats on the second of the computer's own clock, so the header and the rooms always agree. */
let settings: ClockSettings = { tz: Intl.DateTimeFormat().resolvedOptions().timeZone, h24: false, seconds: false, date: true, room: true };
let now = Math.floor(Date.now() / 1000), timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const tell = () => { for (const f of [...listeners]) f(); };
const beat = () => { timer = setTimeout(() => { now = Math.floor(Date.now() / 1000); tell(); beat(); }, 1000 - (Date.now() % 1000) + 4); };
export const clock = {
  get settings() { return settings; },
  get now() { return now; },
  set(s: Partial<ClockSettings>) { const n = { ...settings, ...s }; if (JSON.stringify(n) === JSON.stringify(settings)) return; settings = n; now = Math.floor(Date.now() / 1000); formats.clear(); queueMicrotask(tell); },
  on(f: () => void) { listeners.add(f); if (!timer) { now = Math.floor(Date.now() / 1000); beat(); } return () => { listeners.delete(f); if (!listeners.size && timer) { clearTimeout(timer); timer = null; } }; },
};
const formats = new Map<string, Intl.DateTimeFormat>();
const fmt = (k: string, o: Intl.DateTimeFormatOptions) => { let f = formats.get(k); if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: settings.tz, ...o }); formats.set(k, f); } return f; };
/** Hours, minutes and seconds on the wall in the user's time zone. */
export function parts(t = now) {
  const p = Object.fromEntries(fmt('p', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(t * 1000).map((x) => [x.type, x.value]));
  return { h: Number(p.hour), m: Number(p.minute), s: Number(p.second) };
}
export function timeText(seconds = settings.seconds) {
  const { h, m, s } = parts(), two = (n: number) => String(n).padStart(2, '0');
  return `${settings.h24 ? two(h) : h % 12 || 12}:${two(m)}${seconds ? `:${two(s)}` : ''}${settings.h24 ? '' : h < 12 ? ' AM' : ' PM'}`;
}
export const dateText = () => fmt('d', { weekday: 'long', month: 'long', day: 'numeric' }).format(now * 1000);
let snap = '';
const read = () => { const s = `${settings.seconds ? now : Math.floor(now / 60)}|${JSON.stringify(settings)}`; return s === snap ? snap : (snap = s); };
/** Draws again only when what is shown changes: once a minute, or once a second if the seconds are shown. */
export function useClock() { useSyncExternalStore(clock.on, read); return clock; }
