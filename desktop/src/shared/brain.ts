import type { Reminder } from '../../engine/original/shared/types';

/** The original's reminder, plus what the original brain also decides: her emotion, the answers that fit, and what happens if nobody answers. */
export interface PlatformReminder extends Reminder {
  /** a repeating thing: answered with a smile, not a dance */ routine?: boolean; eventId: string; category: string; priority: string;
  emotion?: 'reminding' | 'concerned' | 'sad';
  /** Absent for tasks: the original's Done / Not yet / Forgot completely. */
  actions?: { id: string; label: string }[];
  ignored?: { afterMs: number; headline: string; line: string };
}
export type PlatformCommand = { type: 'hide'; reason: 'paused' | 'handled' | 'quiet' } | { type: 'show'; reminder: PlatformReminder } | { type: 'event'; event: string } | { type: 'say'; line: string; mood?: 'neutral' | 'happy' | 'encouraging' } | { type: 'arrive' } | { type: 'go' };
