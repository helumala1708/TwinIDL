"""Quiet hours (default 23:00–07:00 local). Pure functions; the engine passes settings in.

No alarms during quiet hours: a reminder that falls inside them moves to the end.
Exception: a High task whose deadline lands inside quiet hours (or before they
end) gets one "before bed" reminder when quiet hours start.
"""

from __future__ import annotations

from datetime import datetime, time, timedelta, timezone

from kannamma.agent.policy import PolicySettings

Window = tuple[datetime, datetime]


def parse_hhmm(value: str | time | None) -> time | None:
    if value is None or isinstance(value, time):
        return value
    value = value.strip()
    if not value:
        return None
    hours, _, minutes = value.partition(":")
    return time(int(hours), int(minutes or 0))


def _enabled(settings: PolicySettings) -> bool:
    return settings.quiet_start is not None and settings.quiet_end is not None and settings.quiet_start != settings.quiet_end


def _windows_around(t: datetime, settings: PolicySettings) -> list[Window]:
    """Quiet windows (UTC) starting on the local days around `t`, in order."""
    tz = settings.tz
    local = t.astimezone(tz)
    crosses_midnight = settings.quiet_start > settings.quiet_end
    windows: list[Window] = []
    for offset in (-1, 0, 1, 2):
        day = local.date() + timedelta(days=offset)
        start = datetime.combine(day, settings.quiet_start, tzinfo=tz)
        end_day = day + timedelta(days=1) if crosses_midnight else day
        end = datetime.combine(end_day, settings.quiet_end, tzinfo=tz)
        windows.append((start.astimezone(timezone.utc), end.astimezone(timezone.utc)))
    return windows


def window_containing(t: datetime, settings: PolicySettings) -> Window | None:
    if not _enabled(settings):
        return None
    for start, end in _windows_around(t, settings):
        if start <= t < end:
            return start, end
    return None


def is_quiet(t: datetime, settings: PolicySettings) -> bool:
    return window_containing(t, settings) is not None


def next_window_after(t: datetime, settings: PolicySettings) -> Window | None:
    """The first quiet window that starts strictly after `t`."""
    if not _enabled(settings):
        return None
    for start, end in _windows_around(t, settings):
        if start > t:
            return start, end
    return None


def defer_past_quiet(at: datetime, settings: PolicySettings) -> datetime:
    """Move a reminder time that falls inside quiet hours to the moment they end."""
    window = window_containing(at, settings)
    return window[1] if window else at


def before_bed_time(due: datetime, now: datetime, settings: PolicySettings) -> datetime | None:
    """Start of the next quiet window if a High deadline lands inside it or before it ends."""
    window = next_window_after(now, settings)
    if window and due <= window[1]:
        return window[0]
    return None
