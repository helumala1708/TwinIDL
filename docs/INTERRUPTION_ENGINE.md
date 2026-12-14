# Interruption engine

**Status:** design, schemas and default preferences are built. The engine itself is **not built** (Phase 5).

## Levels

| Level | Behaviour |
|---|---|
| 0 | Silent dashboard update |
| 1 | Subtle notification |
| 2 | Animated companion appearance |
| 3 | Urgent alert, only for categories the user authorized |

## Contract

`decide(event, context, preferences, history) -> { level, reasons[], retryAt }`

A pure function: no clock, database or OS access inside, so every rule is testable. `reasons` is shown in Activity History, so the user can always see why something did or did not appear. It runs in the backend; the Electron main process supplies context and shows the result.

**User-initiated interactions skip the engine entirely.** Opening the app, summoning the companion or asking a question always works, including in quiet hours and focus mode.

## Rules, in order

1. **Dedupe:** same `dedupeKey` already delivered: stop.
2. **Dismissed before:** level 0, unless repeats are enabled. Snooze, Reschedule and Remind later are explicit new times, not repeats.
3. **Base level from priority:** low 0, medium 1, high 2, urgent 3.
4. **Category cap:** limit to `maxLevelByCategory`. An authorized urgent event may exceed it.
5. **Level 3 gate:** without authorization for that category, reduce to 2.
6. **Context caps:** the lowest one wins.

| Context | Cap | Authorized level 3 |
|---|---|---|
| Quiet hours | 0 | only if `allowInQuietHours` |
| Fullscreen app, game or presentation | 0 | only if `allowInFullscreen` |
| In a meeting | 0 (the next meeting's reminder: 1) | allowed at 1 |
| Focus mode | 0 | allowed |
| Screen locked or user away | 0, reconsider on return | reconsider on return |
| Typing in the last 10 seconds | 1 | allowed |
| Context unknown | 1 | allowed |

7. **Budget:** more than `maxUnsolicitedPerHour` (rolling 60 minutes) reduces to 0.
8. **Cooldown:** routine events (low and medium) within `routineCooldownMinutes` reduce to 0.

Levels 1, 2 and 3 all count as unsolicited appearances. **Meeting reminders and authorized level 3 skip the cooldown, but still use the budget.** When the budget is spent they are delivered at level 1 rather than lost, because missing a meeting is worse than a small toast.

Events reduced by context, budget or cooldown get a `retryAt`, are merged into one digest and expire when stale. They never queue up and arrive as a burst.

## Defaults (all user-overridable)

Two unsolicited appearances an hour; 30-minute routine cooldown; meetings 5 minutes before; no repeats after dismissal; quiet hours 23:00 to 07:00; nothing authorized for level 3.

## Context sources (Windows)

| Signal | Source | Kept |
|---|---|---|
| Fullscreen, presentation | `SHQueryUserNotificationState` | state only |
| Foreground application | foreground window's process name | category only; never window titles |
| Activity | Electron `powerMonitor` idle time and lock state | idle seconds only |
| Meeting | calendar busy times | busy or free |
| Focus mode, quiet hours | the app's own state | yes |

Focus awareness can be turned off. Keystrokes are never read, only idle time: "typing in the last 10 seconds" means "input in the last 10 seconds". Context is polled only when an event is pending.

## Conflict with the old engine

*Resolved as approved: the original's rules decide when and how; this engine is the gate in front.*

The existing Kannamma repeats high-priority reminders hourly and medium ones every three hours until done. Its **scheduling** can be reused; **delivery** must go through this engine, and dismissal must end repeats.

## Reactions

The engine chooses the level; the original Director performs it (the former reaction table is gone). Level 2 uses a walk-in, a wave and a gentle reminder. Celebration needs a meaningful completion and has its own daily cap. Level 1 never animates the body.

## Test plan

One test per rule; every pair of contexts; property tests that no context ever raises a level, that the budget is never exceeded above level 1, and that a user-initiated action is never blocked; time zone and daylight-saving changes; a simulated week with an appearance count.
