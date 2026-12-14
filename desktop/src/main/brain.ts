import type { BrainSource } from '../../engine/original/main/brain';
import type { Answer, Command, Reply } from '../../engine/original/shared/types';
import type { PlatformCommand, PlatformReminder } from '../shared/brain';
import type { Notice } from '../shared/items';

type Call = (m: string, p: string, b?: unknown) => Promise<{ status: number; data: unknown }>;
const RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
/**
 * The real brain behind the original's BrainSource seam (its milestone 4, which was never built). The server decides when, in what mood and with
 * which words, using the original's own engine, expression and voice; this only passes it on, one reminder at a time, to whoever is on stage.
 */
export class PlatformBrain implements BrainSource {
  private send: ((c: PlatformCommand) => void) | null = null; private n = 0; private open: PlatformReminder | null = null; private answering = ''; private queue: PlatformReminder[] = []; private free: ReturnType<typeof setTimeout> | null = null;
  constructor(private call: Call, private after: (eventId: string) => void) {}
  start(send: (c: Command) => void) { this.send = send as (c: PlatformCommand) => void; }
  stop() { this.open = null; this.queue = []; if (this.free) clearTimeout(this.free); }
  get current() { return this.open; }
  get waiting() { return this.queue.length; }
  /** Something the server allowed to appear. */
  feed(n: Notice & { words?: { routine?: boolean; headline: string; line: string; emotion?: 'reminding' | 'concerned' | 'sad'; actions?: { id: string; label: string }[]; ignored?: { afterMs: number; headline: string; line: string } } }) {
    if (this.open?.eventId === n.id || this.queue.some((r) => r.eventId === n.id)) return;
    const r: PlatformReminder = { alarmId: ++this.n, eventId: n.id, category: n.category, priority: n.priority, headline: n.words?.headline || n.title, line: n.words?.line ?? '', task: { title: n.title, link: n.link ?? null }, emotion: n.words?.emotion, routine: n.words?.routine, actions: n.words?.actions, ignored: n.words?.ignored };
    const more = this.open && this.weight(r) < this.weight(this.open);
    if (!this.open) this.show(r); else if (more) { this.queue.unshift(this.open); this.show(r); } else { this.queue.push(r); this.queue.sort((a, b) => this.weight(a) - this.weight(b)); }
  }
  private weight(r: PlatformReminder) { return (RANK[r.priority] ?? 2) + (r.category === 'meeting' ? -0.5 : 0); }
  private show(r: PlatformReminder) { if (this.free) { clearTimeout(this.free); this.free = null; } this.open = r; this.seen = false; this.send?.({ type: 'show', reminder: r }); }
  async respond(alarmId: number, answer: Answer | string): Promise<Reply> {
    const r = this.open;
    if (!r || r.alarmId !== alarmId) return { lines: [] };      // handled elsewhere
    this.answering = r.eventId;      // the server's own "this is over" must not cut off the reaction to this very answer
    const x = await this.call('POST', '/v1/brain', { event: r.eventId, answer }).finally(() => { this.answering = ''; });
    if (x.status !== 200) return { lines: [], failed: true } as Reply;      // still open: it was not saved
    this.after(r.eventId);
    if (this.open !== r) return x.data as Reply;      // something more urgent came meanwhile
    this.open = null;
    return x.data as Reply;
  }
  /** Tells the stage she is leaving to let go of the reminder. */
  leaving: (() => void) | null = null;
  private seen = false;
  /** What the stage is doing. If she rests or is gone and the reminder was never answered (dismissed by hand, window closed), the server is told
   *  so it comes back by its own rules, and the next one is not held up for ever. */
  stage(state: string) {
    if (['entering', 'asking', 'waiting'].includes(state)) { if (this.open) this.seen = true; return; }
    if (state !== 'hidden' && state !== 'resting') return;
    const r = this.open;
    if (r && this.seen && this.answering !== r.eventId) { this.open = null; void this.call('POST', '/v1/brain', { event: r.eventId, answer: 'ignored' }).then(() => this.after(r.eventId)).catch(() => undefined); }
    this.idle();
  }
  /** She has finished and gone (or rests): the next one may come. */
  idle() { if (this.open || !this.queue.length || this.free) return; this.free = setTimeout(() => { this.free = null; const r = this.queue.shift(); if (r && !this.open) this.show(r); }, 2500); }
  /** Answered on a page, deleted, or no longer allowed. */
  gone(eventId: string) {
    if (eventId === this.answering) return;
    this.queue = this.queue.filter((r) => r.eventId !== eventId); if (this.open?.eventId === eventId) { this.open = null; this.send?.({ type: 'hide', reason: 'handled' }); } }
  pause(reason: 'paused' | 'quiet') { if (this.open) { this.queue.unshift(this.open); this.open = null; } this.send?.({ type: 'hide', reason }); }
  /** The stage changed (room to desktop, or back): play the open reminder again where the user is. */
  replay() { this.seen = false; this.leaving?.(); if (this.open) this.send?.({ type: 'show', reminder: this.open }); }
}
