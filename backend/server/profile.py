"""What a profile may contain. Unknown or invalid values are replaced, never stored."""
from zoneinfo import available_timezones

THEMES = ('rebel', 'noir', 'muse', 'bloom', 'dream')
PERSONALITIES = ('gentle', 'cheerful', 'professional', 'playful', 'calm', 'motivational')
STEPS = ('meet', 'base', 'photo', 'avatar', 'wardrobe', 'name', 'voice', 'personality', 'theme', 'done')
DEFAULT_PROFILE = dict(
    themeId='muse', timeZone='UTC', onboarding='meet', clock24=False, clock=dict(seconds=False, date=True, room=True),
    companion=dict(name='Kannamma', voice=dict(gender='auto', voiceId=None, rate=1.0, volume=.9, enabled=True), personality='gentle', speaking='normal', style='friendly', animation=.6),
    interruption=dict(maxPerHour=2, cooldownMinutes=30, meetingLeadMinutes=5, quiet=dict(enabled=True, start='22:00', end='07:00'), urgentAuthorized=False, duringFullscreen=False, level2=True, voiceNotifications=False, tone='balanced', sound=False, reactToActivity=True),
    privacy=dict(camera=False, microphone=False, foregroundApp=True, hideFromScreenShare=True, keepHistory=True, gestures=False, presence=False, dismissGesture='fist'),
    memory=dict(enabled=True),
    ai=dict(provider='rules', model=''),
    graphics=dict(quality='low'),
    desktop=dict(size=1.0, x=None, y=None, clickThrough=True, alwaysOnTop=True),
)
CHOICE = dict(tone=('gentle', 'balanced', 'persistent'), quality=('low', 'medium', 'high'), provider=('rules', 'local', 'external'), gender=('auto', 'feminine', 'masculine'), themeId=THEMES, onboarding=STEPS, personality=PERSONALITIES, speaking=('quiet', 'normal', 'talkative'), dismissGesture=('fist', 'thumb_down', 'open'), style=('brief', 'friendly', 'detailed'))
RANGE = dict(rate=(.5, 1.6), volume=(0., 1.), animation=(0., 1.), maxPerHour=(0, 12), cooldownMinutes=(0, 240), meetingLeadMinutes=(0, 60), size=(.6, 1.8), x=(-20000, 20000), y=(-20000, 20000))
_zones = None


def _time(v):
    try:
        h, m = v.split(':')
        return 0 <= int(h) < 24 and 0 <= int(m) < 60 and len(v) == 5
    except (ValueError, AttributeError):
        return False


def _clean(v, d, key=None):
    global _zones
    if isinstance(d, dict):
        v = v if isinstance(v, dict) else {}
        return {k: _clean(v.get(k, x), x, k) for k, x in d.items()}
    if key in CHOICE:
        return v if v in CHOICE[key] else d
    if key in RANGE:
        if v is None and d is None:
            return None
        lo, hi = RANGE[key]
        ok = isinstance(v, (int, float)) and not isinstance(v, bool) and v == v
        return (type(d)(min(hi, max(lo, v))) if d is not None else min(hi, max(lo, v))) if ok else d
    if key in ('start', 'end'):
        return v if _time(v) else d
    if key == 'timeZone':
        _zones = _zones or available_timezones()
        return v if v in _zones else d
    if key == 'voiceId':
        return v if isinstance(v, str) and len(v) < 300 and v.startswith(('kokoro:', 'windows:')) else None      # older ids were positions in a browser list, not verified voices
    if isinstance(d, bool):
        return v if isinstance(v, bool) else d
    if key == 'name':
        return v.strip()[:40] or d if isinstance(v, str) else d
    if isinstance(d, str):
        return v.strip()[:40] if isinstance(v, str) else d
    return d


def clean_profile(p):
    return _clean(p, DEFAULT_PROFILE)
