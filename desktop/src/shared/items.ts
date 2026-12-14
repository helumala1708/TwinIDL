export interface Recurrence { every: number; unit: 'min' | 'hour' | 'day' | 'week' | 'month' | 'year'; days?: number[]; day?: number; until?: number; count?: number; at?: [number, number] }
export interface Item { id: string; kind: 'reminder' | 'task' | 'meeting'; title: string; type: string; due: number | null; end?: number; link?: string | null; status: 'open' | 'done' | 'dismissed'; notes: string; priority: string; recurrence: Recurrence | null; taskId?: string | null; snoozed?: number }
export interface Meeting { id: string; title: string; start: number; end: number; link?: string | null; source: string; allDay?: boolean }
export interface Mail { id: string; subject: string; from: string; at: number; summary?: string; action?: string | null; important?: boolean; link?: string; source: string }
export interface Notice { id: string; itemId: string | null; mailId?: string; category: string; title: string; detail?: string; priority: string; due: number | null; link?: string | null; actions: string[]; level: number; reason: string; hold?: boolean }
export interface Focus { since: number; until: number }
export interface Today { now: number; timeZone: string; focus: Focus | null; meetings: Meeting[]; upcoming: Meeting[]; tasks: Item[]; reminders: Item[]; waiting: Notice[]; mail: Mail[]; linked: string[]; doneToday: number; quiet: boolean }
/** The person may also choose their own time: the text has {date} (YYYY-MM-DD) and {time} to fill in. "time" asks for the time only. */
export interface Pick { kind: 'datetime' | 'time'; text: string }
export interface Question { ok: false; question: string; options: (string | { label: string; text: string })[]; partial?: Record<string, unknown>; pick?: Pick }
/** What to send for a picked date ("2026-12-03") and time ("15:30"): "Water on 2026-12-03 at 3:30 pm". Null if something is missing. */
export function picked(p: Pick, date: string, at: string): string | null {
  const d = /^\d{4}-\d\d-\d\d$/.exec(date)?.[0], m = /^(\d\d):(\d\d)$/.exec(at.slice(0, 5));
  if (!m || +m[1]! > 23 || +m[2]! > 59 || (p.kind === 'datetime' && !d)) return null;
  const h = +m[1]!, fill = (s: string, k: string, v: string) => { const i = s.lastIndexOf(k); return i < 0 ? s : s.slice(0, i) + v + s.slice(i + k.length); };
  return fill(p.kind === 'datetime' ? fill(p.text, '{date}', d!) : p.text, '{time}', `${h % 12 || 12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`);
}
export const ACTION_LABEL: Record<string, string> = { join: 'Join', snooze: 'Snooze', dismiss: 'Dismiss', complete: 'Complete', reschedule: 'Reschedule', done: 'Done', skip: 'Skip', open: 'Open', later: 'Remind later' };
const LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function repeatText(r: Recurrence | null) {
  if (!r) return '';
  const end = r.until ? ` until ${new Date(r.until * 1000).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}` : r.count ? `, ${r.count} times` : '';
  return plan(r) + end;
}
function plan(r: Recurrence) {
  if (r.unit === 'week' && r.every === 1 && r.days?.join() === '5,6') return 'Every weekend';
  if (r.unit === 'week' && r.every === 1 && r.days?.length) return r.days.join() === '0,1,2,3,4' ? 'Every weekday' : r.days.length === 1 ? `Every ${LONG[r.days[0]!]}` : `Every ${r.days.map((d) => DAYS[d]).join(', ')}`;
  const u = r.unit === 'min' ? 'minute' : r.unit;
  return r.every === 1 ? `Every ${u}` : `Every ${r.every} ${u}s`;
}
export const time = (t: number, tz: string, h24 = false) => new Date(t * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: !h24, timeZone: tz });
const key = (t: number, tz: string) => new Date(t * 1000).toLocaleDateString('en-CA', { timeZone: tz });
export function when(t: number, tz: string, h24 = false, now = Date.now() / 1000) {
  const k = key(t, tz), d = k === key(now, tz) ? '' : k === key(now + 86400, tz) ? 'Tomorrow ' : k === key(now - 86400, tz) ? 'Yesterday ' : new Date(t * 1000).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', ...(k.slice(0, 4) === key(now, tz).slice(0, 4) ? {} : { year: 'numeric' }), timeZone: tz }) + ', ';
  return d + time(t, tz, h24);
}
/** Wall-clock text of a date-time input in a given time zone -> seconds. */
export function fromLocal(v: string, tz: string): number | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(v);
  if (!m) return null;
  const want = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  let t = want;
  for (let i = 0; i < 3; i++) t += want - Date.parse(toLocal(t / 1000, tz) + ':00Z');
  return t / 1000;
}
export function toLocal(t: number, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t * 1000).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
