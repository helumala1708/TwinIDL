"""Upcoming events in ordinary talk. "I have an interview on Friday at 10" is not an order: it is understood, never acted on. Only what is really said is
used; a missing day or time stays missing. Times are read by parse.py, the same reader reminders use."""
import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from .parse import parse

WD = r"(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)"
MO = r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
DAY = (r"(?:the )?day after tomorrow|tomorrow(?: (?:morning|afternoon|evening|night))?|tonight|today|this (?:morning|afternoon|evening)|(?:on |this |next |coming )*" + WD + r"\b(?: (?:morning|afternoon|evening|night))?"
       r"|(?:on )?(?:the )?\d{1,2}(?:st|nd|rd|th)?(?: of)? " + MO + r"\b|(?:on )?" + MO + r" \d{1,2}(?:st|nd|rd|th)?\b|in (?:\d+|a|an|one|two|three|four|five|six) (?:days?|weeks?)")
CLOCK = r"(?:at |by |around |from )?\d{1,2}(?::\d\d)? ?(?:am|pm)\b|(?:at|by|around) \d{1,2}(?::\d\d)?(?: ?o'?clock)?\b|(?:at |by )?(?:noon|midnight)\b|in (?:\d+|an?|half an|one|two|three|five|ten|fifteen|twenty|thirty) ?(?:hours?|minutes?|mins?)\b"
WEEK = r"next week(?:end)?|this week(?:end)?|next month|later this (?:week|month)|in a few days|soon"
WHEN = re.compile(r"\b(?:" + DAY + r"|" + CLOCK + r"|" + WEEK + r")")
NOUN = (r"interview|exams?|tests?|quiz(?:zes)?|finals?|midterms?|meetings?|appointments?|dentist|doctor(?:'s)?|check-?up|surgery|operation|flight|train|bus|trip|journey|presentation|deadline|submission|assignment|project|class|lecture|lab|seminar|workshop"
        r"|party|wedding|reception|engagement|funeral|concert|game|match|tournament|race|date|call|shift|audition|rehearsal|performance|recital|viva|defen[cs]e|review|reservation|dinner|lunch|breakfast|brunch|birthday|anniversary|graduation|ceremony|puja|conference|webinar|hackathon|demo|court|hearing|delivery|haircut|session|reunion|festival|holiday|rent|bill|payment|visa|orientation|competition|event")
PAST = re.compile(r"\b(?:yesterday|last (?:night|week|month|year|" + WD + r")|ago|was|were|had|went|did|used to|already (?:did|done|went|had))\b")
NOT = re.compile(r"\b(?:don't|do not|doesn't|didn't|won't|never|no longer|isn't|not) (?:have|need|want|going|got|plan|think|on|happening)|\b(?:cancel(?:l?ed)?|postponed|called off|if i|if my|wish|imagine|suppose|pretend|would have|could have|should have|every (?:day|week|month|year|morning|evening|night|" + WD + r")|usually|always|sometimes)\b")
ORDER = re.compile(r"^(?:please |hey |ok(?:ay)?,? |kannamma,? |can you |could you |will you )*(?:remind|set|add|create|put|schedule|delete|remove|cancel|move|snooze|wake|show|tell|list|what|when|where|who|why|how|do|does|did|is|are|am i|can|could|should|would|will)\b")
VENT = re.compile(r"\b(?:ugh+|argh+|hate|sick of|fed up|so (?:annoy\w+|angry|mad|frustrat\w+|unfair|stupid|tired of)|annoy(?:s|ed|ing)|furious|pissed|frustrat\w+|ridiculous|unbelievable|can't (?:believe|stand)|cannot (?:believe|stand)|drives? me (?:crazy|nuts|mad|up the wall)|unfair|had enough|the worst|idiot\w*|terrible|awful|screw\w*|damn|jerk|yell(?:s|ed|ing)? at me|blame[sd]? me|ignore[sd]? me|nobody (?:listens|helps)|whatever i do|no matter what)\b")


def vent(said):
    """letting off steam: at least two signs, or one in a longer message, and not at her"""
    s = said.lower().replace('’', "'")
    n = len(VENT.findall(s)) + s.count('!!') + bool(re.search(r"\b[A-Z]{4,}\b", said))
    return not s.strip().endswith('?') and (n >= 2 or n == 1 and len(s.split()) >= 7)


def clauses(said):
    s = re.sub(r'\s+', ' ', said.replace('’', "'")).strip()
    return [c.strip(' ,') for c in re.split(r"(?<=[.!?;])\s+|,? (?:and|but)(?: then| also)? (?=(?:i|i'm|i've|my|we|we're|the|then|a|an)\b)|,? then (?=i\b)", s, flags=re.I) if c.strip(' ,')]


def _due(when, now, tz):
    """(timestamp, has a day, has a time) from the words that say when; the time of day is completed only where people agree on it"""
    ask = lambda x: parse('remind me to xyz ' + x, now, tz)  # noqa: E731
    clock = bool(re.search(CLOCK, when)) and not re.fullmatch(r"\s*in (?:\d+|a|an|one|two|three|four|five|six) (?:days?|weeks?)\s*", when)
    part = re.search(r"\b(morning|afternoon|evening|night|tonight)\b", when)
    r = ask(when)
    if not r['ok'] and clock:
        m = re.search(r"\b(?:at|by|around) (\d{1,2})(?::(\d\d))?", when)
        if m and int(m[1]) <= 12:
            h = int(m[1])
            pm = (part and part[1] != 'morning') or (not part and (h == 12 or 1 <= h <= 6))
            r = ask(re.sub(r"\b(?:at|by|around) \d{1,2}(?::\d\d)?(?: ?o'?clock)?", f"at {h}:{m[2] or '00'} {'pm' if pm else 'am'}", when, count=1))
    if not r['ok'] and not clock:
        r = ask(when + ' at 9 am')
        if not r['ok'] and 'passed' in r['question']:
            r = ask(when + ' at 11:59 pm')
    if not r['ok']:      # "next Friday" said early in the week: the coming one
        m = re.search(WD, when)
        o = [x for x in r.get('options', []) if isinstance(x, dict)]
        if m and o:
            r = parse('remind me to ' + o[0]['text'], now, tz)
    return (r['reminder']['due'], clock or bool(part)) if r['ok'] else (None, False)


def find(said, now, tz_name):
    """the upcoming things that were mentioned, as dict(title, kind, due, clock, loose, feel)"""
    if said.strip().endswith('?') or ORDER.match(said.lower().strip()):
        return []
    tz, out = ZoneInfo(tz_name), []
    for c in clauses(said):
        s = ' ' + c.lower().strip(' .!') + ' '
        if c.endswith('?') or PAST.search(s) or NOT.search(s):
            continue
        times = [m for m in WHEN.finditer(s)]
        if not times:
            continue
        loose = not any(re.search(r"\b(?:" + DAY + r"|" + CLOCK + r")", m[0]) for m in times)
        bare = re.sub(r'\s+', ' ', WHEN.sub(' ', s)).strip(' ,')
        bare = re.sub(r"\b(?:on|at|by|this|next|coming|the|from|for|around|in)$", '', bare).strip(' ,')
        what, kind = None, 'event'
        m = re.match(r"^(?:so |well |oh |and |anyway,? |also,? |actually,? |by the way,? |yeah,? |guess what,? )*(?:i|we)(?:'ve| have)?(?: just| really| also| still)?(?: got| have)?(?:'ve got)? (?:a |an |my |our |the |another |this |two |some )+(?:(?!to )[\w'-]+ ){0,3}?(?:" + NOUN + r")\b(?: (?:with|at|for|in|about|to) (?:the |my |a |an |our )?[\w'-]+(?: [\w'-]+)?)?$", bare)
        if m:
            what = re.sub(r"^.*?\b(?:have|got|'ve) (?:got )?(?:just |really |also |still )?(?:a |an |my |our |the |another |this |two |some )+", '', bare)
        if not what:
            m = re.match(r"^(?:so |well |oh |and |anyway,? |also,? |actually,? |by the way,? )*(?:my|our|the) ((?:[\w'-]+ ){0,4}?(?:" + NOUN + r"))(?: (?:with|for|at) [\w' -]{2,24}?)? (?:is|are|starts?|begins?|comes?|'s)(?: due| coming up| scheduled| happening| again)?$", bare)
            if m:
                what = m[1]
        if not what:
            m = re.match(r"^(?:so |well |oh |and |anyway,? |also,? |actually,? |then )*(?:i|we)(?:'ve| have|'m| am|'re| are)?(?: just| really| also| still)? ?(?:got to|gotta|have to|need to|must|should|supposed to|has to|ought to|am going to|going to|'m going to|will|'ll) (?!(?:the|a|an|my|our|his|her|their)\b)([a-z][\w' -]{2,60})$", bare)
            if m and not re.match(r"(?:be|feel|think|say|see|know|try|rest|relax|die|cry|miss|stay|just|probably|go to (?:bed|sleep)|sleep)\b", m[1]):
                what, kind = m[1], 'task'
        if not what:
            m = re.match(r"^(?:so |well |oh |and |anyway,? |also,? |actually,? |then )*(?:i'm|i am|we're|we are) (going|flying|leaving|heading|travell?ing|driving|taking|meeting|seeing|visiting|picking up|presenting|starting|moving|hosting|having)( [\w' -]{2,50})$", bare)
            if m and not re.match(r" (?:to (?:be|feel|bed|sleep|miss|cry|die)|crazy|mad|insane|through|a (?:good|bad|great|hard|rough)|fun|trouble|problems|my best)\b", m[2]):
                v, o = m[1], m[2].strip()
                t = re.match(r"to (?:the |my |a |an )?(.+)", o)
                if v == 'going' and t and not re.match(r"to (?:the|my|a|an|\w+ airport)\b", o) and not re.match(r"to [a-z]+(?: office| airport| hospital)?$", o):
                    what, kind = t[1], 'task'
                else:
                    what, kind = (f'Go to {o[3:]}' if v in ('going', 'heading') and o.startswith('to ') else f'Leave for {o[4:]}' if v == 'leaving' and o.startswith('for ') else f'{v} {o}'), 'event'
        if not what:
            continue
        what = re.sub(r"\b(?:for|at|on|by|in)$", '', re.sub(r'\s+', ' ', what)).strip(" ,'")
        if len(what) < 3:
            continue
        when = ' '.join(m[0].strip() for m in times if not re.fullmatch(WEEK, m[0].strip()))
        due, clock = (None, False) if loose else _due(when, now, tz_name)
        if due is None and not loose:
            continue
        if due is not None and due <= now.timestamp() + 60:
            continue
        proper = {w.lower(): w for w in re.findall(r"[A-Za-z'-]+", c)[1:] if w[0].isupper() and w[:1] + w[1:2] != "I'" and w != 'I'}
        what = re.sub(r"[a-z'-]+", lambda x: proper.get(x[0], x[0]), what)
        title = what[0].upper() + what[1:]
        title = re.sub(r"\b(mom|dad|mum|amma|appa)\b", lambda x: x[0].capitalize(), title)
        n = re.search(r"\b(?:" + NOUN + r")\b", what)
        out.append(dict(title=title[:120], kind=kind, noun=n[0] if n else what.split()[-1], due=due, clock=clock, loose=loose, allday=bool(due) and not clock, said=c[:200]))
    del tz
    return out[:4]


# ------------------------------------------------------------------ answers about a time
NUM = dict(a=1, an=1, one=1, two=2, three=3, four=4, five=5, six=6, ten=10, fifteen=15, twenty=20, thirty=30, forty=40, fifty=50, sixty=60, couple=2)
OFFSET = re.compile(r"\b(?:(half an hour)|(\d+|an?|one|two|three|four|five|six|ten|fifteen|twenty|thirty|forty|fifty|sixty|a couple(?: of)?)(?: and a (half))? ?(minutes?|mins?|hours?|hrs?|days?|weeks?)) (?:before(?:hand)?|earlier|ahead|prior|in advance)\b")


def moment(said, ev, now, tz_name):
    """the time a reply means, in relation to the event: "an hour before", "the previous evening", "at 8", "Thursday". None if it names none."""
    tz, s = ZoneInfo(tz_name), said.lower().replace('’', "'")
    e = datetime.fromtimestamp(ev['due'], tz) if ev.get('due') else None
    if e:
        m = OFFSET.search(s)
        if m:
            base = e if ev['clock'] else e.replace(hour=9, minute=0)
            if m[1]:
                return (base - timedelta(minutes=30)).timestamp()
            w = m[2].replace('a couple of', 'couple').replace('a couple', 'couple')
            n = NUM.get(w) or int(w) if w in NUM or w.isdigit() else 1
            n += .5 if m[3] else 0
            u = m[4]
            if u[0] in 'dw':
                return base.replace(tzinfo=None).__add__(-timedelta(days=n * (7 if u[0] == 'w' else 1))).replace(tzinfo=tz).timestamp()
            return (base - timedelta(minutes=n * (60 if u[0] == 'h' else 1))).timestamp()
        m = re.search(r"\b(?:the )?(?:previous|day before|night before|evening before|morning before|eve)\b(?: (evening|night|day|morning|afternoon))?|\b(?:the )?(evening|night|morning|afternoon|day) before\b", s)
        if m:
            p = m[1] or m[2] or ('night' if 'night before' in m[0] else 'evening' if re.search('evening before|eve', m[0]) else 'morning' if 'morning before' in m[0] else 'day')
            h = dict(evening=18, night=20, morning=9, afternoon=15).get(p)
            d = (e.replace(tzinfo=None) - timedelta(days=1))
            d = d.replace(hour=h, minute=0) if h else d if ev['clock'] else d.replace(hour=9, minute=0)
            return d.replace(tzinfo=tz).timestamp()
        if re.search(r"\b(?:that|the same|in the|on the) (?:morning|day)\b|\bmorning of\b", s) and not re.search(CLOCK, s):
            return e.replace(hour=8, minute=0).timestamp()
        m = re.search(r"\b(?:at|by|around|to|make it)? ?(\d{1,2})(?::(\d\d))? ?(am|pm)?\b", s)
        if m and not re.search(r"\b(?:" + DAY + r")", s) and not re.search(r"\bin \d+ (?:min|hour|day)", s) and int(m[1]) <= 23 and (m[3] or re.search(r"\b(?:at|by|around|to|make it) \d", s) or re.fullmatch(r"\W*\d{1,2}(?::\d\d)?\W*", s)):
            h = int(m[1])
            if m[3]:
                h = h % 12 + (12 if m[3] == 'pm' else 0)
            elif h <= 12 and ev['clock'] and h < 12 and abs((h + 12) - e.hour) < abs(h - e.hour) and h + 12 <= e.hour:
                h += 12
            elif h <= 6 and not ev['clock']:
                h += 12
            return e.replace(hour=h, minute=int(m[2] or 0), second=0).timestamp()
    when = ' '.join(m[0].strip() for m in re.finditer(r"\b(?:" + DAY + r"|" + CLOCK + r")", s))
    if when:
        d, clock = _due(when, now, tz_name)
        if d:
            if not clock and e and ev['clock']:
                x = datetime.fromtimestamp(d, tz)
                d = x.replace(hour=e.hour, minute=e.minute).timestamp()
            return d
    return None
