"""How Kannamma talks: structured facts in, `{headline, line}` out.

    engine -> AgentDecision (facts) -> MessageComposer -> {headline, line}

* headline: 1–5 words, warm, uses the user's name ("Hey Harshini!").
* line: one short sentence, at most 18 words.

`TemplateComposer` is the default and always works offline. `LLMComposer` is
optional (needs ANTHROPIC_API_KEY): it only rewords alarm messages, has a hard
~3 s timeout, and falls back to templates on any problem. Composers never
decide the action, mood or timing — those come from the engine.
"""

from __future__ import annotations

import json
import logging
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone, tzinfo
from enum import StrEnum
from typing import Any, Protocol

from kannamma.models.enums import Personality, ReminderTone
from kannamma.timeutil import ensure_aware

log = logging.getLogger("kannamma.voice")

HEADLINE_MAX_WORDS = 5
LINE_MAX_WORDS = 18
TITLE_MAX_WORDS = 6


class Situation(StrEnum):
    RING = "ring"                    # normal reminder
    WORRIED = "worried"              # snoozed too many times
    OVERDUE = "overdue"              # ringing after the deadline
    CHECKIN = "checkin"              # after an "I'm on it" focus period
    BEFORE_BED = "before_bed"        # High deadline inside quiet hours
    OVERDUE_NUDGE = "overdue_nudge"  # Low task's single overdue nudge
    LATER = "later"                  # user tapped "Remind me later", choosing
    DONE = "done"
    SNOOZE = "snooze"
    WORKING = "working"
    OPEN = "open"
    ALREADY_HANDLED = "already_handled"
    HELLO = "hello"                  # voice preview


ALARM_SITUATIONS = frozenset(
    {Situation.RING, Situation.WORRIED, Situation.OVERDUE, Situation.CHECKIN, Situation.BEFORE_BED, Situation.OVERDUE_NUDGE}
)


@dataclass(frozen=True)
class SpeechFacts:
    situation: Situation
    now: datetime
    tz: tzinfo = timezone.utc
    user_name: str = ""
    companion_name: str = "Kannamma"
    personality: Personality = Personality.CALM
    tone: ReminderTone = ReminderTone.BALANCED
    title: str = ""
    course: str | None = None
    category: str = "other"
    priority: str = "medium"
    due_at: datetime | None = None
    snooze_count: int = 0
    reminder_count: int = 0
    snooze_hours: float | None = None
    next_at: datetime | None = None       # when she'll be back (snooze / focus end)
    focus_minutes: float = 45
    repeat_hours: float | None = None
    repeat_is_user_choice: bool = False
    seed: int = 0


@dataclass(frozen=True)
class Message:
    headline: str
    line: str

    @property
    def speak(self) -> str:
        return f"{self.headline} {self.line}".strip()

    def to_dict(self) -> dict[str, str]:
        return {"headline": self.headline, "line": self.line, "speak": self.speak}


class MessageComposer(Protocol):
    def compose(self, facts: SpeechFacts) -> Message: ...


def word_count(text: str) -> int:
    return len(text.split())


def fits(message: Message, situation: Situation | None = None) -> bool:
    if not 1 <= word_count(message.headline) <= HEADLINE_MAX_WORDS:
        return False
    if word_count(message.line) > LINE_MAX_WORDS:
        return False
    return bool(message.line.strip()) or situation is Situation.LATER


# --------------------------------------------------------------------------- phrasing helpers

_NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]
_ORDINALS = ["zeroth", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"]


def _number(n: int) -> str:
    return _NUMBERS[n] if 0 <= n < len(_NUMBERS) else str(n)


def _ordinal(n: int) -> str:
    return _ORDINALS[n] if 0 <= n < len(_ORDINALS) else f"{n}th"


def _clock(dt: datetime, tz: tzinfo) -> str:
    local = dt.astimezone(tz)
    hour = local.hour % 12 or 12
    suffix = "AM" if local.hour < 12 else "PM"
    return f"{hour} {suffix}" if local.minute == 0 else f"{hour}:{local.minute:02d} {suffix}"


def back_phrase(at: datetime, now: datetime, tz: tzinfo) -> str:
    """'4:10 PM', or '9 AM tomorrow' when it isn't today."""
    clock = _clock(at, tz)
    days = (at.astimezone(tz).date() - now.astimezone(tz).date()).days
    if days == 0:
        return clock
    if days == 1:
        return f"{clock} tomorrow"
    return f"{clock} on {at.astimezone(tz):%A}"


def due_phrase(due: datetime, now: datetime, tz: tzinfo) -> str:
    """'in 40 minutes', 'at 5 PM', 'tonight at 11:59 PM', 'tomorrow at 5 PM', 'on Friday', 'on Oct 12'."""
    due, now = ensure_aware(due), ensure_aware(now)
    remaining = due - now
    if remaining < timedelta(hours=1):
        minutes = max(1, int(remaining.total_seconds() // 60))
        return "in a minute" if minutes == 1 else f"in {minutes} minutes"
    local_due, local_now = due.astimezone(tz), now.astimezone(tz)
    days = (local_due.date() - local_now.date()).days
    if days == 0:
        if remaining < timedelta(hours=3):
            hours = max(1, round(remaining.total_seconds() / 3600))  # 1 h 59 min → "in 2 hours"
            return "in an hour" if hours == 1 else f"in {hours} hours"
        return f"tonight at {_clock(due, tz)}" if local_due.hour >= 18 else f"at {_clock(due, tz)}"
    if days == 1:
        return f"tomorrow at {_clock(due, tz)}"
    if days < 7:
        return f"on {local_due:%A}"
    return f"on {local_due:%b} {local_due.day}"


def ago_phrase(due: datetime, now: datetime) -> str:
    seconds = (ensure_aware(now) - ensure_aware(due)).total_seconds()
    if seconds < 60:
        return "just now"
    minutes = int(seconds // 60)
    if minutes < 60:
        return "a minute ago" if minutes == 1 else f"{minutes} minutes ago"
    hours = minutes // 60
    if hours < 24:
        return "an hour ago" if hours == 1 else f"{hours} hours ago"
    days = hours // 24
    return "yesterday" if days == 1 else f"{days} days ago"


def _hours_words(hours: float | None) -> str:
    if not hours:
        return "a while"
    if hours == 1:
        return "one hour"
    if float(hours).is_integer():
        return f"{_number(int(hours))} hours"
    return f"{hours:g} hours"


def _minutes_words(minutes: float) -> str:
    if minutes >= 60 and float(minutes / 60).is_integer():
        return _hours_words(minutes / 60)
    return f"{minutes:g} minutes"


def _repeat_words(hours: float | None) -> str:
    if not hours:
        return "regularly"
    return "every hour" if hours == 1 else f"every {hours:g} hours"


def _short_title(title: str) -> str:
    words = title.split()
    return " ".join(words[:TITLE_MAX_WORDS]) if len(words) > TITLE_MAX_WORDS else title


def _plural(title: str) -> bool:
    last = title.split()[-1].lower() if title.split() else ""
    return last.endswith("s") and not last.endswith("ss") and len(last) > 3


def _first_name(name: str) -> str:
    return name.split()[0] if name.strip() else "friend"


def _cap(text: str) -> str:
    return text[:1].upper() + text[1:] if text else text


# --------------------------------------------------------------------------- templates

P = Personality
T = ReminderTone
S = Situation

HEADLINES: dict[Situation, dict[Personality, list[str]]] = {
    S.RING: {
        P.CALM: ["Hey {name}.", "Hi {name}.", "{name}, a moment?"],
        P.CUTE: ["Hey {name}!", "Psst, {name}!", "Hiii {name}!"],
        P.ENERGETIC: ["Hey {name}!", "{name}, let's go!", "Yo {name}!"],
        P.STRICT: ["{name}. Focus.", "{name}, attention please.", "Hey {name}."],
        P.MOTIVATING: ["Hey {name}!", "You've got this, {name}!", "Ready, {name}?"],
    },
    S.WORRIED: {
        P.CALM: ["{name}...", "Oh, {name}..."],
        P.CUTE: ["{name}...", "Umm, {name}..."],
        P.ENERGETIC: ["{name}...", "Whoa, {name}!"],
        P.STRICT: ["{name}.", "{name}, seriously."],
        P.MOTIVATING: ["{name}...", "Come on, {name}!"],
    },
    S.OVERDUE: {
        P.CALM: ["{name}...", "Oh, {name}..."],
        P.CUTE: ["{name}...", "Uh-oh, {name}..."],
        P.ENERGETIC: ["{name}...", "Whoa, {name}!"],
        P.STRICT: ["{name}.", "{name}, this is late."],
        P.MOTIVATING: ["{name}...", "Come on, {name}!"],
    },
    S.CHECKIN: {
        P.CALM: ["Hi {name}.", "Checking in, {name}."],
        P.CUTE: ["Peekaboo, {name}!", "Hiii {name}!"],
        P.ENERGETIC: ["Check-in time, {name}!", "Hey {name}!"],
        P.STRICT: ["Status, {name}?", "{name}. Check-in."],
        P.MOTIVATING: ["How's it going, {name}?", "Hey {name}!"],
    },
    S.BEFORE_BED: {
        P.CALM: ["Before bed, {name}...", "Hi {name}."],
        P.CUTE: ["Sleepy check, {name}!", "Psst, {name}!"],
        P.ENERGETIC: ["One more thing, {name}!", "Hey {name}!"],
        P.STRICT: ["Before you sleep, {name}.", "{name}. One thing."],
        P.MOTIVATING: ["Last push, {name}!", "Hey {name}!"],
    },
    S.OVERDUE_NUDGE: {
        P.CALM: ["Hi {name}.", "{name}..."],
        P.CUTE: ["Psst, {name}...", "Hiii {name}!"],
        P.ENERGETIC: ["Hey {name}!", "{name}!"],
        P.STRICT: ["{name}.", "{name}, a reminder."],
        P.MOTIVATING: ["Hey {name}!", "Quick one, {name}!"],
    },
    S.DONE: {
        P.CALM: ["You did it!", "Well done, {name}."],
        P.CUTE: ["Yay, you did it!", "You did it!"],
        P.ENERGETIC: ["You did it!", "Boom, done!"],
        P.STRICT: ["Good. Done.", "You did it."],
        P.MOTIVATING: ["You did it!", "So proud, {name}!"],
    },
    S.WORKING: {
        P.CALM: ["Good. Go ahead.", "Lovely, {name}."],
        P.CUTE: ["Yay, go go go!", "Yay, {name}!"],
        P.ENERGETIC: ["Yay, go go go!", "Let's gooo!"],
        P.STRICT: ["Good. Get to work.", "Good. Begin."],
        P.MOTIVATING: ["That's the spirit!", "Yay, go go go!"],
    },
    S.OPEN: {p: ["Opening it now!"] for p in P},
    S.LATER: {p: ["When should I come back?"] for p in P},
    S.ALREADY_HANDLED: {p: ["All sorted!"] for p in P},
    S.HELLO: {
        P.CALM: ["Hi {name}."],
        P.CUTE: ["Hiii {name}!"],
        P.ENERGETIC: ["Hey hey, {name}!"],
        P.STRICT: ["Hello, {name}."],
        P.MOTIVATING: ["Hey {name}!"],
    },
}

LINES: dict[Situation, dict[ReminderTone, list[str]]] = {
    S.RING: {
        T.GENTLE: [
            "{Title} {is} due {when}. Shall we finish {it} now?",
            "Just a soft reminder: {title} {is} due {when}. Want to start?",
            "{Title} {is} due {when}. Even ten minutes now would help.",
        ],
        T.BALANCED: [
            "{Title} {is} due {when}. Shall we finish {it} now?",
            "{Title} {is} due {when}. Let's knock out the next piece.",
            "Heads up: {title} {is} due {when}. Ready to start?",
        ],
        T.PERSISTENT: [
            "{Title} {is} due {when}. Let's finish {it} now, no more waiting.",
            "{Title} {is} due {when}. Start now, please. I'll keep asking.",
            "{Title} {is} due {when}. Open {it} and begin right now.",
        ],
    },
    S.WORRIED: {
        T.GENTLE: [
            "We've pushed {title} back {snoozes} times. Can we do just 20 minutes?",
            "{Title} {is} due {when}. Shall we try one tiny step together?",
        ],
        T.BALANCED: [
            "That's {snoozes} snoozes on {title}. Can we do just 20 minutes now?",
            "{Title} {is} due {when}, and we keep pushing {it}. Start now?",
        ],
        T.PERSISTENT: [
            "{Snoozes} snoozes on {title}. No more pushing. Twenty minutes, right now.",
            "{Title} {is} due {when}. We can't keep snoozing this one.",
        ],
    },
    S.OVERDUE: {
        T.GENTLE: [
            "{Title} {was} due {ago}. Can we do just 20 minutes now?",
            "{Title} {was} due {ago}. It's okay. Let's finish {it} together.",
        ],
        T.BALANCED: [
            "{Title} {was} due {ago}. Can we do just 20 minutes now?",
            "{Title} {was} due {ago}. Let's wrap {it} up now.",
        ],
        T.PERSISTENT: [
            "{Title} {was} due {ago}. Please do {it} right now.",
            "{Title} {was} due {ago}. I'll keep asking until it's done.",
        ],
    },
    S.CHECKIN: {
        T.GENTLE: ["How's {title} going? Take a breath, then keep going.", "Checking in on {title}. Is it done yet?"],
        T.BALANCED: ["How's {title} going? Tap Done if it's finished.", "Focus time's up. How far did you get with {title}?"],
        T.PERSISTENT: ["Focus time's up. Is {title} done? If not, keep going.", "Time check on {title}. Finish it, or keep at it."],
    },
    S.BEFORE_BED: {
        T.GENTLE: ["{Title} {is} due {when}. One last look before bed?"],
        T.BALANCED: ["{Title} {is} due {when}, before you wake. Finish {it} tonight?"],
        T.PERSISTENT: ["{Title} {is} due {when}. Please finish {it} before you sleep."],
    },
    S.OVERDUE_NUDGE: {
        T.GENTLE: ["{Title} slipped past {its} time. No pressure, just letting you know."],
        T.BALANCED: ["{Title} {was} due {ago}. This is my only nudge about {it}."],
        T.PERSISTENT: ["{Title} {was} due {ago}. Please do {it} today. Last nudge."],
    },
    S.DONE: {
        T.GENTLE: ["So proud of you. No more reminders for this one.", "{Title}: done. Rest a little, you earned it."],
        T.BALANCED: ["So proud of you. No more reminders for this one.", "{Title}: done. No more reminders for this one."],
        T.PERSISTENT: ["{Title}: done. That's how it's done. No more reminders.", "So proud of you. No more reminders for this one."],
    },
    S.WORKING: {
        T.GENTLE: ["I'll peek in after {focus}.", "Take your time. I'll peek in after {focus}."],
        T.BALANCED: ["I'll peek in after {focus}.", "Focus mode on. I'll check on you in {focus}."],
        T.PERSISTENT: ["Go. I'll check on you in {focus}.", "I'll peek in after {focus}. Stay on it."],
    },
    S.OPEN: {t: ["Tap Done when {title} is finished."] for t in T},
    S.LATER: {t: [""] for t in T},
    S.ALREADY_HANDLED: {t: ["That one was already handled on another device."] for t in T},
    S.HELLO: {t: ["I'm {companion}. I'll keep your deadlines from sneaking up on you."] for t in T},
}

# Used when nothing else fits in 18 words (e.g. a very long title).
SAFE_LINES: dict[Situation, str] = {
    S.RING: "This one is due {when}. Shall we start now?",
    S.WORRIED: "We keep pushing this one. Can we do just 20 minutes?",
    S.OVERDUE: "This one was due {ago}. Can we do 20 minutes now?",
    S.CHECKIN: "Focus time's up. How's it going?",
    S.BEFORE_BED: "This is due before morning. One last look before bed?",
    S.OVERDUE_NUDGE: "This one is overdue. Just letting you know once.",
    S.DONE: "So proud of you. No more reminders for this one.",
    S.OPEN: "Tap Done when it's finished.",
}

_SNOOZE_HEADLINES = {
    P.CALM: "Okay, {hours}.",
    P.CUTE: "Okie, {hours}!",
    P.ENERGETIC: "{Hours}, got it!",
    P.STRICT: "{Hours}. Noted.",
    P.MOTIVATING: "Okay, {hours}.",
}


class TemplateComposer:
    """Offline composer: several variants per situation × personality × tone."""

    def compose(self, facts: SpeechFacts) -> Message:
        values = self._values(facts)
        headline = self._headline(facts, values)
        for line in self._candidate_lines(facts):
            msg = Message(headline, self._fill(line, values))
            if fits(msg, facts.situation):
                return msg
        safe = SAFE_LINES.get(facts.situation, "")
        return Message(headline, self._fill(safe, values))

    # ----------------------------------------------------------------- internals
    @staticmethod
    def _values(f: SpeechFacts) -> dict[str, str]:
        title = _short_title(f.title or "this task")
        plural = _plural(title)
        hours = _hours_words(f.snooze_hours)
        snoozes = _number(f.snooze_count)
        return {
            "name": _first_name(f.user_name),
            "companion": f.companion_name or "Kannamma",
            "title": title,
            "Title": _cap(title),
            "is": "are" if plural else "is",
            "was": "were" if plural else "was",
            "it": "them" if plural else "it",
            "its": "their" if plural else "its",
            "when": due_phrase(f.due_at, f.now, f.tz) if f.due_at else "soon",
            "ago": ago_phrase(f.due_at, f.now) if f.due_at else "a while ago",
            "back": back_phrase(f.next_at, f.now, f.tz) if f.next_at else "soon",
            "focus": _minutes_words(f.focus_minutes),
            "hours": hours,
            "Hours": _cap(hours),
            "snoozes": snoozes,
            "Snoozes": _cap(snoozes),
            "ordinal": _ordinal(f.snooze_count),
            "repeat": _repeat_words(f.repeat_hours),
        }

    @staticmethod
    def _fill(template: str, values: dict[str, str]) -> str:
        return template.format(**values) if template else ""

    def _headline(self, f: SpeechFacts, values: dict[str, str]) -> str:
        if f.situation is S.SNOOZE:
            template = "{Hours}..." if f.snooze_count >= 2 else _SNOOZE_HEADLINES[f.personality]
            return self._fill(template, values)
        options = HEADLINES[f.situation][f.personality]
        for i in range(len(options)):
            text = self._fill(options[(f.seed + i) % len(options)], values)
            if word_count(text) <= HEADLINE_MAX_WORDS:
                return text
        return "Hey!"

    @staticmethod
    def _candidate_lines(f: SpeechFacts) -> list[str]:
        if f.situation is S.SNOOZE:
            lines = []
            if f.due_at and f.next_at and f.now < ensure_aware(f.due_at) <= ensure_aware(f.next_at):
                lines.append("Careful, {title} {is} due before then. Back at {back}.")
            if f.snooze_count >= 2:
                lines.append("That's your {ordinal} snooze. I'll be back at {back}.")
            if f.tone is T.PERSISTENT:
                lines.append("I'll be back at {back}. Please be ready then.")
            lines.append("See you at {back}.")
            return lines
        options = LINES[f.situation][f.tone]
        rotated = [options[(f.seed + i) % len(options)] for i in range(len(options))]
        if f.situation is S.RING and f.repeat_is_user_choice and f.reminder_count % 2 == 1:
            rotated.insert(0, "You asked me to remind you {repeat}. {Title} {is} due {when}.")
        return rotated


# --------------------------------------------------------------------------- dialogue

DIALOGUE_MAX_WORDS = 22
SUBMITTABLE = {"school", "job_application", "work"}

# One natural sentence she *says* (the speech-bubble line in Stage 3). Warm, a little cute,
# supportive — never shaming. Keys are chosen by `dialogue_key` from situation + emotion.
DIALOGUE: dict[str, dict[str, list[str]]] = {
    "ask": {
        "submit": ["{name}, did you submit your {title}?", "{name}, did you submit {title} yet? It's due {when}.",
                   "Hi {name}! Have you submitted {title}? It's due {when}."],
        "finish": ["{name}, how's {title} going? It's due {when}.", "{name}, is {title} done yet?",
                   "Hi {name}! Have you had a chance to look at {title}?"],
    },
    "concerned": {
        "submit": ["{name}? Just checking you saw me. Did you submit {title}?",
                   "{name}, I'm still here. {Title} {is} due {when}, okay?"],
        "finish": ["{name}? Just checking you saw me. {Title} {is} due {when}.",
                   "{name}, I'm still here. How's {title} going?"],
    },
    "sad": {
        "submit": ["{name}, {title} {is} due {when}. Can we do a little now, together?",
                   "{name}, I'm a bit worried about {title}. Shall we start with ten minutes?"],
        "finish": ["{name}, {title} {is} due {when}. Can we do a little now, together?",
                   "{name}, I'm a bit worried about {title}. Just ten minutes?"],
    },
    "overdue": {
        "submit": ["{name}, {title} slipped past {its} deadline. It's okay. Can we finish {it} now?",
                   "{name}, {title} {was} due {ago}. Let's get {it} in together, okay?"],
        "finish": ["{name}, {title} slipped past {its} time. It's okay. Can we do {it} now?",
                   "{name}, {title} {was} due {ago}. Shall we do {it} together?"],
    },
    "checkin": {"any": ["{name}, how did your focus time go? Is {title} done?", "Hi {name}! Peeking in. How far did you get with {title}?"]},
    "before_bed": {"any": ["{name}, one last thing before bed: {title} {is} due {when}.", "Before you sleep, {name}: {title} {is} due {when}. Almost there?"]},
    "done": {"any": ["Yay! You did it, {name}! I'm so proud of you.", "{Title} done! You're amazing, {name}. Rest a little now."]},
    "working": {"any": ["You've got this, {name}! I'll check on you in {focus}.", "Yay, go go go! I'll peek in after {focus}."]},
    "snooze": {"any": ["Okay! I'll come back at {back}.", "Sure, {name}. See you at {back}."]},
    "snooze_sad": {"any": ["Okay… I'll come back. Don't make me worry, okay?", "Alright, {name}. I'll be back at {back}. Don't make me worry, okay?"]},
    "ignored": {"any": ["Okay… I'll come back later. Don't make me worry, okay?"]},
    "open": {"any": ["Go for it! I'll wait right here.", "Opening it for you. You've got this!"]},
    "later": {"any": ["When should I come back?"]},
    "handled": {"any": ["Already taken care of on your other device. Thank you!"]},
    "hello": {"any": ["Hi {name}! I'm {companion}. I'll help you keep your deadlines, gently."]},
}

_DIALOGUE_SAFE = {
    "ask": "{name}, is this one done yet?",
    "concerned": "{name}? Just checking you saw me.",
    "sad": "{name}, can we do a little of this now, together?",
    "overdue": "{name}, this one slipped past its time. It's okay. Can we do it now?",
}


def dialogue_key(situation: Situation, emotion: str) -> str:
    if situation is S.DONE:
        return "done"
    if situation is S.WORKING:
        return "working"
    if situation is S.SNOOZE:
        return "snooze_sad" if emotion == "sad" else "snooze"
    if situation is S.OPEN:
        return "open"
    if situation is S.LATER:
        return "later"
    if situation is S.ALREADY_HANDLED:
        return "handled"
    if situation is S.HELLO:
        return "hello"
    if situation is S.CHECKIN:
        return "checkin"
    if situation is S.BEFORE_BED:
        return "before_bed"
    if emotion == "concerned":
        return "concerned"
    if situation in (S.OVERDUE, S.OVERDUE_NUDGE):
        return "overdue"
    if emotion == "sad":
        return "sad"
    return "ask"


def dialogue(facts: SpeechFacts, emotion: str, key: str | None = None) -> str:
    """The one natural sentence she says, e.g. "Harshini, did you submit your Capstone slides?"."""
    key = key or dialogue_key(facts.situation, emotion)
    values = TemplateComposer._values(facts)
    # Titles stay exactly as typed. Only submission-type tasks get "did you submit your …?";
    # others get a gentler "how's … going?" so verb titles like "Pay rent" still read naturally.
    group = DIALOGUE[key]
    style = "submit" if facts.category in SUBMITTABLE else "finish"
    options = group.get(style) or group["any"]
    # Alarms rotate by reminder number, so the first ring always asks the natural question;
    # replies rotate by the task seed.
    start = max(0, facts.reminder_count - 1) if facts.situation in ALARM_SITUATIONS else facts.seed
    for i in range(len(options)):
        text = options[(start + i) % len(options)].format(**values)
        if word_count(text) <= DIALOGUE_MAX_WORDS:
            return text
    return _DIALOGUE_SAFE.get(key, "{name}, I'm here when you need me.").format(**values)


# --------------------------------------------------------------------------- LLM composer

_LLM_SYSTEM = (
    "You write what a warm personal companion character says when she reminds her user about a deadline. "
    "Reply with JSON {\"headline\": ..., \"line\": ...}. The headline is 1-5 words and uses the user's first name. "
    "The line is one short spoken sentence of at most 18 words that names the task. Match the given personality "
    "and reminder tone. Use only the facts given; never invent times, numbers or promises. No emoji."
)

_LLM_SCHEMA = {
    "type": "object",
    "properties": {"headline": {"type": "string"}, "line": {"type": "string"}},
    "required": ["headline", "line"],
    "additionalProperties": False,
}


def _llm_facts(f: SpeechFacts) -> dict[str, Any]:
    data = {k: v for k, v in asdict(f).items() if k not in {"tz", "seed", "now", "due_at", "next_at"}}
    data["user_name"] = _first_name(f.user_name)
    data["situation"] = f.situation.value
    data["personality"] = f.personality.value
    data["tone"] = f.tone.value
    if f.due_at:
        data["due"] = due_phrase(f.due_at, f.now, f.tz) if f.due_at > f.now else f"was due {ago_phrase(f.due_at, f.now)}"
    if f.next_at:
        data["back_at"] = back_phrase(f.next_at, f.now, f.tz)
    return data


@dataclass
class LLMComposer:
    """Rewords alarm messages with Claude. Never changes action, mood or timing."""

    fallback: MessageComposer
    model: str
    api_key: str | None = None
    timeout: float = 3.0
    client: Any = None
    _disabled: bool = field(default=False, repr=False)

    def compose(self, facts: SpeechFacts) -> Message:
        if self._disabled or facts.situation not in ALARM_SITUATIONS:
            return self.fallback.compose(facts)
        try:
            msg = self._call(facts)
            if fits(msg, facts.situation):
                return msg
            log.info("LLM message too long, using templates: %r", msg)
        except Exception as exc:  # timeouts, auth, refusal, bad JSON — templates always work
            log.warning("LLM composer failed, using templates: %s", exc)
        return self.fallback.compose(facts)

    def _client(self):
        if self.client is None:
            try:
                import anthropic
            except ImportError:
                self._disabled = True
                raise
            self.client = anthropic.Anthropic(api_key=self.api_key, timeout=self.timeout, max_retries=0)
        return self.client

    def _call(self, facts: SpeechFacts) -> Message:
        output_config: dict[str, Any] = {"format": {"type": "json_schema", "schema": _LLM_SCHEMA}}
        if "haiku" not in self.model:
            output_config["effort"] = "low"  # short, latency-sensitive output
        response = self._client().messages.create(
            model=self.model,
            max_tokens=2000,
            system=_LLM_SYSTEM,
            messages=[{"role": "user", "content": json.dumps(_llm_facts(facts))}],
            output_config=output_config,
            timeout=self.timeout,
        )
        if response.stop_reason == "refusal":
            raise RuntimeError("model declined")
        text = next(b.text for b in response.content if b.type == "text")
        data = json.loads(text)
        return Message(str(data["headline"]).strip(), str(data["line"]).strip())


# --------------------------------------------------------------------------- factory

_template = TemplateComposer()
_composer: MessageComposer | None = None


def get_composer() -> MessageComposer:
    """The configured composer: LLM (if ANTHROPIC_API_KEY is set) over templates."""
    global _composer
    if _composer is None:
        from kannamma.config import settings

        if settings.anthropic_api_key:
            _composer = LLMComposer(fallback=_template, model=settings.llm_model, api_key=settings.anthropic_api_key)
        else:
            _composer = _template
    return _composer


def template_composer() -> TemplateComposer:
    return _template
