"""The one place that decides whether, and how, the companion may interrupt. Pure: same inputs, same answer, no clock, no database.

Levels: 0 silent dashboard update, 1 subtle notification, 2 animated companion appearance, 3 urgent alert the user has authorised.
decide() returns dict(level, hold, reason): hold means "not now, ask again later"; the event is on the dashboard meanwhile.
"""
from datetime import datetime
from zoneinfo import ZoneInfo

WANT = dict(meeting=2, task=2, reminder=2, water=1, email=1, briefing=1, focus=1, info=0)
STALE = dict(meeting=900, water=1800, email=7200, briefing=4 * 3600)         # seconds after which an old event is only listed


def in_quiet(now, quiet, tz):
    if not quiet.get('enabled'):
        return False
    t = datetime.fromtimestamp(now, ZoneInfo(tz))
    m = t.hour * 60 + t.minute
    a, b = (int(x[:2]) * 60 + int(x[3:]) for x in (quiet['start'], quiet['end']))
    return a <= m < b if a <= b else (m >= a or m < b) if a != b else False


def decide(event, ctx, prefs, state):
    """event: id, category, priority (low, medium, high, urgent), due, userInitiated
    ctx: now, tz, fullscreen, focus, meeting, idle (seconds), typing, presenting, locked, appVisible
    prefs: the profile's interruption section
    state: appearances [(time, category, level)], dismissed {event id: time}, delivered {event id: time}"""
    now, cat, pr = ctx['now'], event['category'], event.get('priority', 'medium')
    out = lambda level, reason, hold=False: dict(level=level, reason=reason, hold=hold)  # noqa: E731
    if event.get('userInitiated'):
        return out(2, 'you asked')                                           # always available
    if event['id'] in state['dismissed']:
        return out(0, 'already dismissed')
    if event['id'] in state['delivered']:
        return out(0, 'already shown once')
    if event.get('due') and now - event['due'] > STALE.get(cat, 12 * 3600):
        return out(0, 'too late to be useful')
    urgent = pr == 'urgent'
    if urgent and prefs['urgentAuthorized']:
        return out(3, 'urgent, and you allowed urgent alerts') if not ctx['locked'] else out(0, 'the computer is locked', True)
    if ctx['locked']:
        return out(0, 'the computer is locked', True)
    if in_quiet(now, prefs['quiet'], ctx['tz']):
        return out(0, 'quiet hours', True)
    if ctx['focus']:
        return out(0, 'focus session', True)
    if ctx['presenting']:
        return out(0, 'presenting', True)
    if ctx['fullscreen'] and not prefs['duringFullscreen']:
        return out(0, 'a fullscreen app is open', True)
    if ctx['meeting'] and cat != 'meeting':
        return out(0, 'you are in a meeting', True)
    if prefs['reactToActivity'] and ctx['idle'] > 300:
        return out(0, 'you are away', True)
    want = WANT.get(cat, 1)
    if pr == 'low':
        want = min(want, 1)
    if want == 0:
        return out(0, 'for the dashboard only')
    hour = [x[0] for x in state['appearances'] if now - x[0] < 3600 and x[2] >= 2]
    routine = [x[0] for x in state['appearances'] if x[1] != 'meeting']      # subtle notifications count too
    if cat != 'meeting' and pr not in ('high', 'urgent') and routine and now - max(routine) < prefs['cooldownMinutes'] * 60:
        return out(0, 'cooldown', True)
    if want == 2:
        if not prefs['level2']:
            return out(1, 'appearances are switched off')
        if len(hour) >= prefs['maxPerHour']:
            return out(1, 'the hourly limit for appearances is reached')
        if prefs['reactToActivity'] and ctx['typing'] and cat != 'meeting' and pr not in ('high', 'urgent'):
            return out(1, 'you are busy typing')
    return out(want, 'allowed')
