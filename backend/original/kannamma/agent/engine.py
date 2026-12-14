"""Kannamma's decision engine — the "reason" step.

Pure functions only: given a snapshot of a task, the current time and the
policy settings, return an AgentDecision. No database, scheduler, network, LLM
or UI code lives here, which keeps the logic deterministic and easy to test.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from kannamma.agent.decisions import AgentAction, AgentDecision, Mood, Urgency
from kannamma.agent.policy import (
    DEFAULT_SETTINGS,
    SOON_FACTOR,
    PolicySettings,
    ReminderPolicy,
    LOW_LEAD,
    low_reminder_at,
    next_daily_slot,
    policy_for,
)
from kannamma.agent.quiet import before_bed_time, defer_past_quiet, is_quiet, window_containing
from kannamma.models.enums import ACTIVE_STATUSES, AlarmKind, Category, Priority, TaskStatus
from kannamma.timeutil import ensure_aware, humanize_delta


@dataclass(frozen=True)
class TaskSnapshot:
    """The subset of task state the engine reasons about (the "observe" output)."""

    title: str
    due_at: datetime
    priority: Priority
    status: TaskStatus
    id: int | None = None
    snoozed_until: datetime | None = None
    next_reminder_at: datetime | None = None
    last_reminded_at: datetime | None = None
    reminder_count: int = 0
    snooze_count: int = 0
    category: Category = Category.OTHER
    course: str | None = None
    repeat_every_hours: float | None = None
    focus_until: datetime | None = None

    @classmethod
    def from_task(cls, task: Any) -> TaskSnapshot:
        return cls(
            id=task.id,
            title=task.title,
            due_at=task.due_at,
            priority=Priority(task.priority),
            status=TaskStatus(task.status),
            snoozed_until=task.snoozed_until,
            next_reminder_at=task.next_reminder_at,
            last_reminded_at=task.last_reminded_at,
            reminder_count=task.reminder_count or 0,
            snooze_count=task.snooze_count or 0,
            category=Category(getattr(task, "category", None) or Category.OTHER),
            course=getattr(task, "course", None),
            repeat_every_hours=getattr(task, "repeat_every_hours", None),
            focus_until=getattr(task, "focus_until", None),
        )


# --------------------------------------------------------------------------- helpers

def _hours(delta: timedelta) -> float:
    return round(delta.total_seconds() / 3600, 2)


def _until(now: datetime, when: datetime) -> str:
    return humanize_delta((when - now).total_seconds())


def _policy(task: TaskSnapshot, settings: PolicySettings) -> ReminderPolicy:
    return policy_for(task.priority, settings, task.repeat_every_hours)


def ring_start(task: TaskSnapshot, settings: PolicySettings = DEFAULT_SETTINGS) -> datetime:
    """When reminders for this task begin (the start of its alert window)."""
    due = ensure_aware(task.due_at)
    policy = _policy(task, settings)
    if policy.alert_window is None:
        return low_reminder_at(due, settings)
    return due - policy.alert_window


def classify_urgency(task: TaskSnapshot, now: datetime, settings: PolicySettings = DEFAULT_SETTINGS) -> Urgency:
    if task.status in (TaskStatus.SUBMITTED, TaskStatus.DISMISSED):
        return Urgency.DONE
    due = ensure_aware(task.due_at)
    now = ensure_aware(now)
    if now >= due:
        return Urgency.OVERDUE
    start = ring_start(task, settings)
    if now >= start:
        return Urgency.URGENT
    if _policy(task, settings).alert_window is None:
        soon_from = start - timedelta(hours=24)  # Low: the day before its reminder
    else:
        soon_from = due - (due - start) * SOON_FACTOR
    if now >= soon_from:
        return Urgency.SOON
    return Urgency.NONE


def is_worried(task: TaskSnapshot, now: datetime, settings: PolicySettings = DEFAULT_SETTINGS) -> bool:
    """Overdue, or snoozed `worried_threshold`+ times inside its reminder window."""
    if task.status not in ACTIVE_STATUSES:
        return False
    return ensure_aware(now) >= ensure_aware(task.due_at) or task.snooze_count >= settings.worried_threshold


def _plan(at: datetime | None, task: TaskSnapshot, now: datetime, settings: PolicySettings) -> datetime | None:
    """Apply quiet hours to a planned reminder time (defer, or the High before-bed exception)."""
    if at is None:
        return None
    planned = defer_past_quiet(at, settings)
    if task.priority is Priority.HIGH:
        bed = before_bed_time(ensure_aware(task.due_at), now, settings)
        if bed is not None and now < bed < planned:
            planned = bed
    return planned


def _next_ring_time(task: TaskSnapshot, now: datetime, settings: PolicySettings) -> datetime | None:
    """Next reminder after ringing now: the repeat interval, but never skip past the deadline."""
    due = ensure_aware(task.due_at)
    policy = _policy(task, settings)
    if policy.daily:  # Low daily mode: tomorrow's slot
        return next_daily_slot(due, now, settings)
    if policy.repeat_every is None:  # Low once mode: only the overdue nudge is left
        return due if now < due else None
    candidate = now + policy.repeat_every
    if now + settings.min_gap < due < candidate:
        return due  # one more ping exactly when it falls due
    return candidate


def _ring_mood(task: TaskSnapshot, now: datetime, kind: AlarmKind, settings: PolicySettings) -> Mood:
    if is_worried(task, now, settings):
        return Mood.WORRIED
    if kind is AlarmKind.CHECKIN:
        return Mood.ENCOURAGING
    return Mood.ALERT


def _waiting_mood(task: TaskSnapshot, now: datetime, settings: PolicySettings) -> Mood:
    return Mood.WORRIED if is_worried(task, now, settings) else Mood.IDLE


def _alarm_message(task: TaskSnapshot, now: datetime, urgency: Urgency, next_at: datetime | None, kind: AlarmKind,
                   settings: PolicySettings) -> str:
    due = ensure_aware(task.due_at)
    policy = _policy(task, settings)
    again = f" I'll remind you again in {_until(now, next_at)}." if next_at else ""
    if kind is AlarmKind.CHECKIN:
        return f"Checking in on {task.title} after your focus session.{again}"
    if kind is AlarmKind.BEFORE_BED:
        return f"{task.title} is due before quiet hours end — one reminder before bed."
    if urgency is Urgency.OVERDUE:
        overdue_for = _until(due, now)
        if overdue_for == "less than a minute":
            head = f"{task.title} is due right now and it isn't marked submitted."
        else:
            head = f"{task.title} was due {overdue_for} ago and still isn't marked submitted."
        if policy.daily:
            return f"{head} I'll remind you once a day until it's done."
        if policy.repeat_every is None:
            return f"{head} This is my one overdue nudge."
        return f"{head} Finish it, or tell me it's done — I'll keep checking every {humanize_delta(policy.repeat_every.total_seconds())}."
    if policy.alert_window is None:
        return f"{task.title} is due in {_until(now, due)}.{again}"
    window_h = int(policy.alert_window.total_seconds() // 3600)
    return (
        f"{task.title} is {task.priority.value} priority and due within {window_h} hours — {_until(now, due)} left. "
        f"Let's get it submitted.{again}"
    )


# --------------------------------------------------------------------------- reasoning

def evaluate(task: TaskSnapshot, now: datetime, settings: PolicySettings = DEFAULT_SETTINGS) -> AgentDecision:
    """Decide what to do about a task right now (called by the scheduler)."""
    now = ensure_aware(now)
    due = ensure_aware(task.due_at)
    urgency = classify_urgency(task, now, settings)
    policy = _policy(task, settings)
    base = {"task_id": task.id, "urgency": urgency}

    def wait(at: datetime | None, reason: str, message: str, mood: Mood | None = None, **kw) -> AgentDecision:
        return AgentDecision(
            action=AgentAction.WAIT,
            message=message,
            mood=mood or _waiting_mood(task, now, settings),
            next_reminder_at=at,
            next_reminder_hours=_hours(at - now) if at else None,
            reason=reason,
            **base,
            **kw,
        )

    if task.status is TaskStatus.SUBMITTED:
        return AgentDecision(action=AgentAction.STOP_REMINDERS, message=f"{task.title} is submitted. No more reminders needed.",
                             mood=Mood.IDLE, reason="status=submitted", **base)
    if task.status is TaskStatus.DISMISSED:
        return AgentDecision(action=AgentAction.STOP_REMINDERS, message=f"Reminders for {task.title} are switched off.",
                             mood=Mood.IDLE, reason="status=dismissed", **base)

    # 1. Snooze
    snooze_expired = False
    if task.status is TaskStatus.SNOOZED:
        until = ensure_aware(task.snoozed_until) if task.snoozed_until else None
        if until and now < until:
            return AgentDecision(
                action=AgentAction.SNOOZE,
                message=f"Staying quiet about {task.title} for another {_until(now, until)}.",
                mood=_waiting_mood(task, now, settings),
                next_reminder_at=until,
                next_reminder_hours=_hours(until - now),
                reason="snooze still active",
                **base,
            )
        snooze_expired = True

    # 2. "I'm on it" focus period: silent, then a gentle check-in.
    focus_done = False
    if task.focus_until:
        focus_until = ensure_aware(task.focus_until)
        if now < focus_until:
            return wait(focus_until, "focus period", f"{task.title}: you're working on it. Checking in in {_until(now, focus_until)}.",
                        mood=Mood.ENCOURAGING, clear_snooze=snooze_expired)
        focus_done = True

    # 3. Is a ring wanted right now?
    kind = AlarmKind.CHECKIN if focus_done else AlarmKind.REMINDER
    start = ring_start(task, settings)
    if not focus_done and policy.daily:
        # Low daily mode: one reminder a day at low_default_time until Done (overdue included).
        scheduled = ensure_aware(task.next_reminder_at) if task.next_reminder_at else None
        if scheduled is None and not snooze_expired:
            if settings.time_scale and settings.time_scale != 1:
                first = now  # demo mode: start right away
            elif now >= due - LOW_LEAD:
                first = now  # due within the hour (or overdue): don't wait for tomorrow
            else:
                first = next_daily_slot(due, now, settings)
            if now < first:
                return wait(_plan(first, task, now, settings), "low daily: first reminder",
                            f"{task.title} is due in {_until(now, due)}. I'll remind you once a day.")
        elif scheduled and now < scheduled and not snooze_expired:
            return wait(scheduled, "low daily: next reminder not due yet",
                        f"Watching {task.title}. Next daily reminder in {_until(now, scheduled)}.")
    elif not focus_done:
        if now < start:
            at = _plan(start, task, now, settings)
            return wait(at, "outside alert window",
                        f"{task.title} is due in {_until(now, due)}. I'll start reminding you in {_until(now, start)}.",
                        clear_snooze=snooze_expired)
        if policy.repeat_every is None:
            # Low once mode: one reminder, then one overdue nudge, then silence.
            last = ensure_aware(task.last_reminded_at) if task.last_reminded_at else None
            if now >= due:
                nudged = last is not None and last >= due
                if nudged and not snooze_expired:
                    return wait(None, "low: overdue nudge already sent", f"{task.title} is overdue. I've nudged you once; no more alarms.")
                if not nudged:
                    kind = AlarmKind.OVERDUE_NUDGE
            elif last is not None and last >= start and not snooze_expired:
                return wait(_plan(due, task, now, settings), "low: single reminder already sent",
                            f"{task.title}: reminder sent. I'll nudge once more only if it goes overdue.")
        else:
            scheduled = ensure_aware(task.next_reminder_at) if task.next_reminder_at else None
            if scheduled and now < scheduled and not snooze_expired:
                return wait(scheduled, "in window, next reminder not due yet",
                            f"Watching {task.title}. Next reminder in {_until(now, scheduled)}.")

    # 4. Quiet hours gate (with the High before-bed exception).
    window = window_containing(now, settings)
    if window is not None:
        quiet_start, quiet_end = window
        last = ensure_aware(task.last_reminded_at) if task.last_reminded_at else None
        already_tonight = last is not None and last >= quiet_start
        if task.priority is Priority.HIGH and due <= quiet_end and not already_tonight:
            kind = AlarmKind.BEFORE_BED
        else:
            return wait(quiet_end, "quiet hours", f"Quiet hours. I'll bring up {task.title} when they end.", mood=Mood.SLEEPING)

    # 5. Ring.
    next_at = _plan(_next_ring_time(task, now, settings), task, now, settings)
    reasons = {
        AlarmKind.CHECKIN: "focus period over: check-in",
        AlarmKind.BEFORE_BED: "before-bed reminder (deadline inside quiet hours)",
        AlarmKind.OVERDUE_NUDGE: "low: single overdue nudge",
    }
    reason = reasons.get(kind) or ("snooze expired" if snooze_expired else ("overdue" if urgency is Urgency.OVERDUE else "reminder due"))
    return AgentDecision(
        action=AgentAction.RING_ALARM,
        message=_alarm_message(task, now, urgency, next_at, kind, settings),
        mood=_ring_mood(task, now, kind, settings),
        next_reminder_at=next_at,
        next_reminder_hours=_hours(next_at - now) if next_at else None,
        reason=reason,
        kind=kind,
        clear_snooze=snooze_expired,
        clear_focus=focus_done,
        **base,
    )


def decide_ring_now(task: TaskSnapshot, now: datetime, settings: PolicySettings = DEFAULT_SETTINGS) -> AgentDecision:
    """Ring immediately regardless of schedule or quiet hours. Only for the explicit demo alarm."""
    now = ensure_aware(now)
    urgency = classify_urgency(task, now, settings)
    next_at = _plan(_next_ring_time(task, now, settings), task, now, settings)
    return AgentDecision(
        task_id=task.id,
        action=AgentAction.RING_ALARM,
        message=_alarm_message(task, now, urgency, next_at, AlarmKind.REMINDER, settings),
        mood=_ring_mood(task, now, AlarmKind.REMINDER, settings),
        next_reminder_at=next_at,
        next_reminder_hours=_hours(next_at - now) if next_at else None,
        urgency=urgency,
        reason="demo alarm",
        kind=AlarmKind.REMINDER,
    )


# --------------------------------------------------------------------------- user actions

def decide_snooze(task: TaskSnapshot, hours: float, now: datetime, settings: PolicySettings = DEFAULT_SETTINGS) -> AgentDecision:
    now = ensure_aware(now)
    if task.status in (TaskStatus.SUBMITTED, TaskStatus.DISMISSED):
        return evaluate(task, now, settings)
    if hours <= 0:
        raise ValueError("Snooze hours must be positive.")
    until = now + settings.scaled(timedelta(hours=hours))
    due = ensure_aware(task.due_at)
    message = f"Okay, I'll stay quiet about {task.title} for {humanize_delta(hours * 3600)}."
    if now < due <= until:
        message += " Heads up — the deadline lands before I check in again."
    elif due <= now:
        message += " It's already overdue, so please don't let this one slide."
    worried = due <= now or task.snooze_count + 1 >= settings.worried_threshold
    return AgentDecision(
        task_id=task.id,
        action=AgentAction.SNOOZE,
        message=message,
        mood=Mood.WORRIED if worried else Mood.IDLE,
        next_reminder_at=until,
        next_reminder_hours=_hours(until - now),
        urgency=classify_urgency(task, now, settings),
        reason=f"user snoozed {hours}h (snooze #{task.snooze_count + 1})",
    )


def decide_working(task: TaskSnapshot, now: datetime, settings: PolicySettings = DEFAULT_SETTINGS) -> AgentDecision:
    """"I'm on it": quiet for the focus period, then a gentle check-in. Not a snooze."""
    now = ensure_aware(now)
    if task.status in (TaskStatus.SUBMITTED, TaskStatus.DISMISSED):
        return evaluate(task, now, settings)
    focus_until = now + settings.focus_period
    return AgentDecision(
        task_id=task.id,
        action=AgentAction.FOCUS,
        message=f"Go go go! I'll check in on {task.title} in {humanize_delta(settings.focus_minutes * 60)}.",
        mood=Mood.ENCOURAGING,
        next_reminder_at=focus_until,
        next_reminder_hours=_hours(focus_until - now),
        urgency=classify_urgency(task, now, settings),
        reason=f"user is working on it ({settings.focus_minutes:g} min focus)",
        focus_until=focus_until,
        clear_snooze=True,
    )


def decide_open(task: TaskSnapshot, now: datetime, settings: PolicySettings = DEFAULT_SETTINGS) -> AgentDecision:
    """User tapped the task name to open its link. Recorded, but the schedule doesn't change."""
    now = ensure_aware(now)
    return AgentDecision(
        task_id=task.id,
        action=AgentAction.OPEN_LINK,
        message=f"Opening {task.title}.",
        mood=Mood.WORRIED if is_worried(task, now, settings) else Mood.ALERT,
        next_reminder_at=ensure_aware(task.next_reminder_at) if task.next_reminder_at else None,
        urgency=classify_urgency(task, now, settings),
        reason="user opened the task link",
    )


def decide_submit(task: TaskSnapshot, now: datetime, settings: PolicySettings = DEFAULT_SETTINGS) -> AgentDecision:
    now = ensure_aware(now)
    due = ensure_aware(task.due_at)
    if task.status is TaskStatus.SUBMITTED:
        return evaluate(task, now, settings)
    if now <= due:
        message = f"You submitted {task.title} with {_until(now, due)} to spare! I'm so proud of you."
    else:
        message = f"{task.title} is submitted. A little late, but done is what counts — well done!"
    if task.snooze_count:
        message += f" ({task.snooze_count} snooze{'s' if task.snooze_count != 1 else ''} and you still made it.)"
    return AgentDecision(
        task_id=task.id,
        action=AgentAction.CELEBRATE,
        message=message,
        mood=Mood.CELEBRATING,
        urgency=Urgency.DONE,
        reason="user marked submitted",
    )


def decide_dismiss(task: TaskSnapshot, now: datetime, settings: PolicySettings = DEFAULT_SETTINGS) -> AgentDecision:
    return AgentDecision(
        task_id=task.id,
        action=AgentAction.STOP_REMINDERS,
        message=f"Alright, I've stopped all reminders for {task.title}.",
        mood=Mood.IDLE,
        urgency=Urgency.DONE,
        reason="user stopped tracking",
    )


# --------------------------------------------------------------------------- overall mood

def select_mood(
    tasks: Iterable[TaskSnapshot],
    now: datetime,
    settings: PolicySettings = DEFAULT_SETTINGS,
    *,
    ringing_mood: Mood | None = None,
    celebrated_recently: bool = False,
) -> Mood:
    """Kannamma's single mood across everything, in this priority order:

    celebrating (last 90 s) > ringing alarm (alert, or worried/encouraging for
    that alarm) > worried > encouraging > alert (approaching) > sleeping > idle.
    """
    now = ensure_aware(now)
    if celebrated_recently:
        return Mood.CELEBRATING
    if ringing_mood is not None:
        return ringing_mood
    active = [t for t in tasks if t.status in ACTIVE_STATUSES]
    if any(is_worried(t, now, settings) for t in active):
        return Mood.WORRIED
    if any(t.focus_until and now < ensure_aware(t.focus_until) for t in active):
        return Mood.ENCOURAGING
    if any(classify_urgency(t, now, settings) is Urgency.URGENT for t in active):
        return Mood.ALERT
    if is_quiet(now, settings):
        return Mood.SLEEPING
    return Mood.IDLE
