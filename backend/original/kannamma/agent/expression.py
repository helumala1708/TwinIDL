"""Kannamma's expression: which emotion she shows and which animation plays.

Pure functions (no DB, no clock reads): the brain decides her emotion; bodies only
play it. The animation block names a *state*, not a file, so the MVP's PNG/WebP/GIF
assets can later be swapped for a Live2D or 3D model without changing the API.

Emotions (Stage 3 animation states):
  idle       gentle breathing/blinking while waiting
  happy      task submitted / celebrating / "I'm on it"
  reminding  alert expression while reminding
  concerned  the user hasn't responded
  sad        deadline is close, overdue, or snoozed repeatedly
  leaving    says a short line, turns/walks away, then hides
"""

from __future__ import annotations

from datetime import timedelta
from enum import StrEnum
from typing import Any

from kannamma.models.enums import AlarmKind

CLOSE_TO_DEADLINE = timedelta(hours=2)   # "deadline is close" → sad
UNANSWERED_AFTER = timedelta(minutes=10)  # open this long with no answer → concerned
IGNORED_LEAVE_AFTER = timedelta(minutes=3)  # body plays "leaving" if nobody answers


class Emotion(StrEnum):
    IDLE = "idle"
    HAPPY = "happy"
    REMINDING = "reminding"
    CONCERNED = "concerned"
    SAD = "sad"
    LEAVING = "leaving"


# Named animation slots a model provides (assets/avatar/animations/<slot>.vrma or clips in a .glb).
# "talk" plays on top of idle/reminding/concerned while her voice speaks.
EMOTION_TO_SLOT = {
    Emotion.IDLE: "idle",
    Emotion.REMINDING: "remind",
    Emotion.CONCERNED: "remind",
    Emotion.SAD: "sad",
    Emotion.HAPPY: "happy_dance",
    Emotion.LEAVING: "walk_away",
}
TALK_SLOT = "talk"

# Which mood image to fall back to while an emotion has no animation asset yet.
EMOTION_TO_MOOD = {
    Emotion.IDLE: "idle",
    Emotion.HAPPY: "celebrating",
    Emotion.REMINDING: "alert",
    Emotion.CONCERNED: "worried",
    Emotion.SAD: "worried",
    Emotion.LEAVING: "idle",
}


def alarm_emotion(
    *,
    overdue: bool,
    due_in: timedelta,
    snooze_count: int,
    worried_threshold: int,
    ignored_count: int,
    open_for: timedelta,
    kind: AlarmKind | str | None = None,
    unanswered_after: timedelta = UNANSWERED_AFTER,
) -> Emotion:
    """Emotion while an alarm is on screen. sad > concerned > reminding."""
    if overdue or snooze_count >= worried_threshold or (timedelta(0) <= due_in <= CLOSE_TO_DEADLINE):
        return Emotion.SAD
    if ignored_count > 0 or open_for >= unanswered_after:
        return Emotion.CONCERNED
    return Emotion.REMINDING


def reply_emotion(action: str, *, sad: bool = False) -> Emotion:
    """Emotion for her reply to a button press (she then plays `leaving`)."""
    if action in ("done", "working"):
        return Emotion.HAPPY
    if action.startswith("snooze"):
        return Emotion.SAD if sad else Emotion.IDLE
    return Emotion.REMINDING  # open: she waits while you work


def animation(emotion: Emotion | str, *, then: Emotion | str | None = None, enter: str | None = None,
              hold_ms: int | None = None, dance: bool | None = None) -> dict[str, Any]:
    """The animation instruction a body plays.

    state     the looping animation to play now (one of Emotion)
    enter     how she arrives: "pop_in" (MVP: fade + rise) or None if she's already on screen
    next      the state to play after `hold_ms` (e.g. "leaving"), or None to keep looping
    asset_url where the MVP asset for `state` lives (GIF/WebP/PNG, falling back to her mood image)
    """
    emotion = Emotion(emotion)
    return {
        "state": emotion.value,
        "slot": EMOTION_TO_SLOT[emotion],
        "talk": emotion is not Emotion.LEAVING and emotion is not Emotion.HAPPY,  # play "talk" while speaking
        # happy: the short dance is for Submitted; "I'm on it" is a smile + small bounce.
        "dance": bool(dance if dance is not None else emotion is Emotion.HAPPY),
        "enter": enter,
        "next": Emotion(then).value if then else None,
        "hold_ms": hold_ms,
        "loop": emotion is not Emotion.LEAVING,
        "asset_url": f"/api/companion/animation/{emotion.value}",
        "renderer": "sprite",  # later: "live2d" / "3d" with the same states
    }
