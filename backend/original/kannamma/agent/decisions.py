"""Structured agent outputs. These are plain data — no database, no UI."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime
from enum import StrEnum
from typing import Any

from kannamma.models.enums import AlarmKind


class AgentAction(StrEnum):
    WAIT = "WAIT"
    RING_ALARM = "RING_ALARM"
    SNOOZE = "SNOOZE"
    FOCUS = "FOCUS"                  # "I'm on it": quiet focus period, not a snooze
    OPEN_LINK = "OPEN_LINK"          # user opened the task link; schedule unchanged
    STOP_REMINDERS = "STOP_REMINDERS"
    CELEBRATE = "CELEBRATE"


class Mood(StrEnum):
    IDLE = "idle"
    ALERT = "alert"
    WORRIED = "worried"
    ENCOURAGING = "encouraging"
    SLEEPING = "sleeping"
    CELEBRATING = "celebrating"


class Urgency(StrEnum):
    NONE = "none"          # not in the reminder window yet
    SOON = "soon"          # approaching the reminder window
    URGENT = "urgent"      # inside the reminder window
    OVERDUE = "overdue"    # past the deadline and not submitted
    DONE = "done"          # submitted or dismissed


@dataclass(frozen=True)
class AgentDecision:
    """What Kannamma decided to do about one task, and why.

    `message` is a plain factual description (logs, decision preview). The words
    she actually says come from a MessageComposer (kannamma/agent/voice.py).

    Example::

        {
          "action": "RING_ALARM",
          "message": "Capstone Progress Slides is high priority and due within 24 hours.",
          "next_reminder_hours": 1,
          "mood": "alert",
          "kind": "reminder"
        }
    """

    action: AgentAction
    message: str
    mood: Mood
    next_reminder_at: datetime | None = None
    next_reminder_hours: float | None = None
    urgency: Urgency = Urgency.NONE
    reason: str = ""
    task_id: int | None = None
    kind: AlarmKind | None = None
    # Engine-to-loop instructions (not shown to users)
    clear_snooze: bool = field(default=False, compare=False)
    clear_focus: bool = field(default=False, compare=False)
    focus_until: datetime | None = field(default=None, compare=False)

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        for key in ("clear_snooze", "clear_focus", "focus_until"):
            data.pop(key, None)
        data["action"] = self.action.value
        data["mood"] = self.mood.value
        data["urgency"] = self.urgency.value
        data["kind"] = self.kind.value if self.kind else None
        data["next_reminder_at"] = self.next_reminder_at.isoformat() if self.next_reminder_at else None
        return data
