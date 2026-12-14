from __future__ import annotations

from enum import StrEnum


class Priority(StrEnum):
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


class TaskStatus(StrEnum):
    PENDING = "pending"        # active, Kannamma is watching it
    SNOOZED = "snoozed"        # user asked for quiet until `snoozed_until`
    SUBMITTED = "submitted"    # done — reminders stop for good
    DISMISSED = "dismissed"    # user chose to stop tracking it


ACTIVE_STATUSES = (TaskStatus.PENDING, TaskStatus.SNOOZED)


class Category(StrEnum):
    SCHOOL = "school"
    WORK = "work"
    JOB_APPLICATION = "job_application"
    BILL = "bill"
    APPOINTMENT = "appointment"
    HABIT = "habit"
    PERSONAL = "personal"
    OTHER = "other"


class TaskSource(StrEnum):
    MANUAL = "manual"
    MOCK = "mock"
    DEMO = "demo"          # the explicit "Trigger demo alarm" task
    CANVAS = "canvas"
    GMAIL = "gmail"
    CALENDAR = "calendar"


class EventType(StrEnum):
    CREATED = "created"
    IMPORTED = "imported"
    UPDATED = "updated"
    RING_ALARM = "ring_alarm"
    SNOOZED = "snoozed"
    WORKING = "working"        # "I'm on it" — focus period started
    OPENED = "opened"          # user tapped the task name to open its link
    SUBMITTED = "submitted"
    DISMISSED = "dismissed"
    REOPENED = "reopened"


class AlarmKind(StrEnum):
    REMINDER = "reminder"            # a normal scheduled ring
    CHECKIN = "checkin"              # gentle ping after an "I'm on it" focus period
    BEFORE_BED = "before_bed"        # High deadline lands in/before the end of quiet hours
    OVERDUE_NUDGE = "overdue_nudge"  # the single nudge a Low task gets once it is overdue


class Personality(StrEnum):
    CALM = "calm"
    CUTE = "cute"
    ENERGETIC = "energetic"
    STRICT = "strict"
    MOTIVATING = "motivating"


class ReminderTone(StrEnum):
    GENTLE = "gentle"
    BALANCED = "balanced"
    PERSISTENT = "persistent"


class VisualStyle(StrEnum):
    ANIME_3D = "anime_3d"
    CARTOON = "cartoon"
    PIXEL = "pixel"


class CompanionCorner(StrEnum):
    BOTTOM_RIGHT = "bottom_right"
    BOTTOM_LEFT = "bottom_left"
