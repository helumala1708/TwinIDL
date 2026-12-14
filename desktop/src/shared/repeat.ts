import { fromLocal, toLocal, type Recurrence } from './items.ts';

/** What the form shows, and the plan the scheduler stores. */
export interface RepeatForm { kind: 'once' | 'day' | 'weekdays' | 'weekends' | 'week' | 'month' | 'days' | 'interval' | 'other'; days: number[]; every: number; unit: 'min' | 'hour'; ends: 'never' | 'date' | 'count'; until: string; count: number; other: Recurrence | null }
export const PRESETS: [RepeatForm['kind'], string][] = [['once', 'Once'], ['day', 'Every day'], ['weekdays', 'Weekdays (Monday to Friday)'], ['weekends', 'Weekends'], ['week', 'Every week'], ['month', 'Every month'], ['days', 'Custom days'], ['interval', 'Every X minutes or hours'], ['other', 'As it is now']];
export function readRepeat(r: Recurrence | null, tz: string): RepeatForm {
  const days = r?.days ?? [], k = days.join(), one = r?.every === 1;
  const kind: RepeatForm['kind'] = !r ? 'once' : r.unit === 'min' || r.unit === 'hour' ? 'interval' : one && r.unit === 'day' ? 'day' : one && r.unit === 'month' ? 'month' : one && r.unit === 'week' ? k === '0,1,2,3,4' ? 'weekdays' : k === '5,6' ? 'weekends' : days.length > 1 ? 'days' : 'week' : 'other';
  return { kind, days, every: kind === 'interval' ? r!.every : 2, unit: r?.unit === 'min' ? 'min' : 'hour', ends: r?.until ? 'date' : r?.count ? 'count' : 'never', until: r?.until ? toLocal(r.until, tz).slice(0, 10) : '', count: r?.count ?? 10, other: kind === 'other' ? r : null };
}
/** The plan, or a sentence saying what is missing. */
export function buildRepeat(f: RepeatForm, tz: string): Recurrence | null | string {
  if (f.kind === 'once') return null;
  if (f.kind === 'days' && !f.days.length) return 'Choose at least one day.';
  if (f.kind === 'interval' && !(Number.isInteger(f.every) && f.every >= (f.unit === 'min' ? 5 : 1) && f.every <= 999)) return f.unit === 'min' ? 'Choose at least 5 minutes.' : 'Choose a number of hours.';
  if (f.kind === 'other' && !f.other) return 'Choose how often it repeats.';
  const base: Recurrence = f.kind === 'day' ? { every: 1, unit: 'day' } : f.kind === 'weekdays' ? { every: 1, unit: 'week', days: [0, 1, 2, 3, 4] } : f.kind === 'weekends' ? { every: 1, unit: 'week', days: [5, 6] } : f.kind === 'week' ? { every: 1, unit: 'week' } : f.kind === 'month' ? { every: 1, unit: 'month' } : f.kind === 'days' ? { every: 1, unit: 'week', days: [...f.days].sort((a, b) => a - b) } : f.kind === 'interval' ? { every: f.every, unit: f.unit } : { every: f.other!.every, unit: f.other!.unit, ...(f.other!.days ? { days: f.other!.days } : {}), ...(f.other!.day ? { day: f.other!.day } : {}) };
  if (f.ends === 'date') { const u = fromLocal(`${f.until}T23:59`, tz); if (u === null) return 'Choose the last day.'; base.until = u + 59; }
  if (f.ends === 'count') { if (!(Number.isInteger(f.count) && f.count >= 1 && f.count <= 999)) return 'Choose how many times.'; base.count = f.count; }
  return base;
}
