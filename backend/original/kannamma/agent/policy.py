"""Reminder policy per priority. Tune behaviour here, not in the engine.

| Priority | Reminders start                  | Repeat                                   |
|----------|----------------------------------|------------------------------------------|
| High     | 24 h before the deadline         | every 1 h until Done                     |
| Medium   | 6 h before (profile setting)     | every 3 h (profile setting: 3/4/5/6 h)   |
| Low      | daily mode (default): once a day at 9:00 local, until Done              |
|          | once mode: 9:00 on the due date (or 1 h before if earlier) + one overdue nudge |

A per-task `repeat_every_hours` overrides the repeat interval for any priority.
In demo mode `time_scale` (60) shrinks every *wait* — repeat intervals, snoozes
and focus periods — but never real clock times such as deadlines or windows.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone, tzinfo

from kannamma.models.enums import Priority

HIGH_WINDOW = timedelta(hours=24)
HIGH_REPEAT_HOURS = 1.0
LOW_LEAD = timedelta(hours=1)          # Low: "1 h before the deadline if that is earlier"

# A task counts as "soon" when it is within this multiple of its alert window.
SOON_FACTOR = 2

# Don't schedule a "due now" ping closer than this (scaled in demo mode).
MIN_GAP = timedelta(minutes=5)


@dataclass(frozen=True)
class PolicySettings:
    """Everything the pure engine needs from the profile and config, passed in explicitly."""

    medium_window_hours: float = 6
    medium_repeat_hours: float = 3
    low_default_time: time = time(9, 0)
    low_mode: str = "daily"           # "daily" (once a day until Done) or "once" (single reminder + nudge)
    focus_minutes: float = 45
    quiet_start: time | None = time(23, 0)
    quiet_end: time | None = time(7, 0)
    worried_threshold: int = 2
    tz: tzinfo = timezone.utc
    time_scale: float = 1.0

    def scaled(self, delta: timedelta) -> timedelta:
        return delta / self.time_scale if self.time_scale and self.time_scale != 1 else delta

    @property
    def focus_period(self) -> timedelta:
        return self.scaled(timedelta(minutes=self.focus_minutes))

    @property
    def min_gap(self) -> timedelta:
        return self.scaled(MIN_GAP)


LOW_DAILY = "daily"
LOW_ONCE = "once"

DEFAULT_SETTINGS = PolicySettings()
# The v2 rules (before the 6 h / 3 h Medium and daily Low change), handy for tests and as a profile preset.
V2_SETTINGS = PolicySettings(medium_window_hours=48, medium_repeat_hours=4, low_mode=LOW_ONCE)


@dataclass(frozen=True)
class ReminderPolicy:
    alert_window: timedelta | None      # None = Low: a single reminder at a fixed time
    repeat_every: timedelta | None      # None = no repeats (Low default)
    repeat_hours: float | None          # nominal (unscaled) hours, for wording
    user_chosen_repeat: bool = False    # the task has its own repeat_every_hours
    daily: bool = False                 # Low daily mode: one reminder per day at low_default_time


def policy_for(
    priority: Priority,
    settings: PolicySettings = DEFAULT_SETTINGS,
    repeat_every_hours: float | None = None,
) -> ReminderPolicy:
    priority = Priority(priority)
    if priority is Priority.HIGH:
        window, hours = HIGH_WINDOW, HIGH_REPEAT_HOURS
    elif priority is Priority.MEDIUM:
        window, hours = timedelta(hours=settings.medium_window_hours), float(settings.medium_repeat_hours)
    else:
        window, hours = None, None

    custom = bool(repeat_every_hours and repeat_every_hours > 0)
    if custom:
        hours = float(repeat_every_hours)
    daily = priority is Priority.LOW and not custom and settings.low_mode == LOW_DAILY
    if daily:
        hours = 24.0
    repeat = settings.scaled(timedelta(hours=hours)) if hours and not daily else None
    return ReminderPolicy(alert_window=window, repeat_every=repeat, repeat_hours=hours, user_chosen_repeat=custom, daily=daily)


def low_reminder_at(due: datetime, settings: PolicySettings = DEFAULT_SETTINGS) -> datetime:
    """Low tasks: 9:00 local on the due date, or 1 h before the deadline if that is earlier."""
    local_due = due.astimezone(settings.tz)
    at_default = datetime.combine(local_due.date(), settings.low_default_time, tzinfo=settings.tz)
    return min(at_default.astimezone(timezone.utc), (due - LOW_LEAD).astimezone(timezone.utc))


def next_daily_slot(due: datetime, now: datetime, settings: PolicySettings = DEFAULT_SETTINGS) -> datetime:
    """Low daily mode: the next low_default_time (local) after `now`.

    On the due date the slot moves to 1 h before the deadline if that is earlier.
    In demo mode the day shrinks with time_scale (24 h -> 24 min).
    """
    if settings.time_scale and settings.time_scale != 1:
        return now + settings.scaled(timedelta(hours=24))
    local = now.astimezone(settings.tz)
    slot = datetime.combine(local.date(), settings.low_default_time, tzinfo=settings.tz).astimezone(timezone.utc)
    if slot <= now:
        slot = datetime.combine(local.date() + timedelta(days=1), settings.low_default_time, tzinfo=settings.tz).astimezone(timezone.utc)
    lead = due - LOW_LEAD
    if now < lead < slot:
        slot = lead
    return slot
