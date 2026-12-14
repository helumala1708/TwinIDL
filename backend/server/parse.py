"""Natural language -> reminder, by rules. Deterministic and local. What is unclear becomes a question, never a guess.

parse(text, now, tz) -> dict(ok=True, reminder=...) or dict(ok=False, question=..., options=[...], partial=...)
"""
import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

WD = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
MO = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
NUM = {w: i for i, w in enumerate('zero one two three four five six seven eight nine ten eleven twelve'.split())} | dict(a=1, an=1, fifteen=15, twenty=20, thirty=30, forty=40, fifty=50, half=.5)
N = r'(\d+(?:\.\d+)?|' + '|'.join(sorted(NUM, key=len, reverse=True)) + ')'
UNIT = dict(min=60, hour=3600, day=86400, week=604800)
DAYPART = dict(morning=(9, 0), noon=(12, 0), midday=(12, 0), afternoon=(15, 0), evening=(18, 0), tonight=(20, 0), night=(21, 0), midnight=(0, 0))
WDR = r'(mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)'
MOR = r'(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'


def _num(s):
    return NUM[s] if s in NUM else float(s)


def _wd(s):
    return next(i for i, w in enumerate(WD) if w.startswith(s[:3]))


def _mo(s):
    return next(i for i, w in enumerate(MO) if w.startswith(s[:3])) + 1


def local(tz, y, mo, d, h=0, m=0):
    return datetime(y, mo, d, h, m, tzinfo=tz)


def ask(q, options, pick=None, **partial):
    """pick: the person may also choose their own time. Its text has {date} (YYYY-MM-DD) and {time} ("3:30 pm") to fill in."""
    return dict(ok=False, question=q, options=options, partial=partial, **(dict(pick=pick) if pick else {}))


def _label(dt):
    return f'{WD[dt.weekday()].capitalize()} {dt.day} {MO[dt.month - 1].capitalize()}, {dt.strftime("%I:%M %p").lstrip("0")}'


def parse(text, now, tz_name):
    tz = ZoneInfo(tz_name)
    now = now.astimezone(tz)
    src = re.sub(r'\s+', ' ', (text or '').strip())[:300]
    if not src:
        return ask('What should I remind you about?', [])
    src = re.sub(r'(?i)\b([ap])\.\s?m\.?(?=[\s,.!?]|$)', r'\1m', src)
    t = ' ' + src.lower().replace('’', "'") + ' '
    cut = []          # spans of the sentence that describe time, removed from the title

    def take(rx):
        m = re.search(rx, t)
        if m and not any(a < m.end() and m.start() < b for a, b in cut):
            cut.append(m.span())
            return m
        return None

    # ---- when a repeat ends: "until 5 December", "for 10 times"
    ends = {}
    if re.search(r'\b(every|each|daily|weekly|monthly|hourly|yearly|weekdays|weekends)\b', t):
        m = take(r'\b(?:for )?(?:the next )?' + N + r' times\b')
        if m and _num(m[1]) == int(_num(m[1])) and _num(m[1]) >= 1:
            ends['count'] = int(_num(m[1]))
        m, y = take(r'\b(?:until|till|through) (\d{4})-(\d{1,2})-(\d{1,2})\b'), None
        if m:
            y = (int(m[1]), int(m[2]), int(m[3]))
        else:
            m = take(r'\b(?:until|till|through) (?:the )?(\d{1,2})(?:st|nd|rd|th)?(?: of)? ' + MOR + r'(?:,? (\d{4}))?\b')
            if m:
                y = (m[3] and int(m[3]), _mo(m[2]), int(m[1]))
            else:
                m = take(r'\b(?:until|till|through) ' + MOR + r' (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?\b')
                if m:
                    y = (m[3] and int(m[3]), _mo(m[1]), int(m[2]))
        if y:
            try:
                e = datetime(y[0] or now.year, y[1], y[2], 23, 59, 59, tzinfo=tz)
                if not y[0] and e < now:
                    e = e.replace(year=now.year + 1)
            except ValueError:
                return ask('That date does not exist. When should it end?', [])
            ends = dict(until=e.timestamp())

    # ---- recurrence
    rec = None
    m = take(r'\b(?:every|each) (?:other|second|2nd) (day|week|month)\b')
    if m:
        rec = dict(every=2, unit=m[1])
    if not rec:
        m = take(r'\b(?:every|each) ' + N + r' (minute|min|hour|hr|day|week|month)s?\b')
        if m:
            u = dict(minute='min', min='min', hour='hour', hr='hour').get(m[2], m[2])
            n = _num(m[1])
            if u != 'hour' and u != 'min' and n != int(n) or n <= 0:
                return ask('How often should I repeat it?', ['Every day', 'Every week'])
            if u == 'hour' and n != int(n):
                u, n = 'min', n * 60
            rec = dict(every=int(n), unit=u)
    if not rec:
        m = take(r'\b(?:every|each) (weekday|work ?day)s?\b|\bon weekdays\b')
        if m:
            rec = dict(every=1, unit='week', days=[0, 1, 2, 3, 4])
    if not rec:
        m = take(r'\b(?:every|each) weekends?\b')
        if m:
            rec = dict(every=1, unit='week', days=[5, 6])
    if not rec:
        m = take(r'\b(?:every|each) ' + WDR + r'(?:s)?(?:(?:,| and|, and) ' + WDR + r's?)*\b')
        if m:
            rec = dict(every=1, unit='week', days=sorted({_wd(x) for x in re.findall(WDR, m[0])}))
    if not rec:
        m = take(r'\bon (' + WDR[1:-1].replace('(?:', '(?:') + r')s\b')
        if m:
            rec = dict(every=1, unit='week', days=[_wd(m[1])])
    if not rec:
        m = take(r'\b(?:every|each) (half hour|half an hour|minute|hour|day|week|month|year|morning|afternoon|evening|night)\b|\b(hourly|daily|weekly|monthly|yearly|annually)\b')
        if m:
            w = m[1] or m[2]
            if w in DAYPART:
                rec = dict(every=1, unit='day')
                cut.pop()
                cut.append(m.span())
                part = w
            else:
                part = None
                rec = dict(every=30, unit='min') if w.startswith('half') else dict(every=1, unit=dict(minute='min', hourly='hour', daily='day', weekly='week', monthly='month', yearly='year', annually='year').get(w, w))
        else:
            part = None
    else:
        part = None
    if rec and rec['unit'] == 'min' and rec['every'] < 5:
        return ask('That is very often. How about a longer gap?', ['Every 15 minutes', 'Every 30 minutes', 'Every hour'])

    # ---- relative: in 20 minutes
    due, day, clock, vague = None, None, None, None
    m = take(r'\b(?:in|after) (?:about )?' + N + r'(?: and a half)? (minute|min|hour|hr|day|week)s?(?: and ' + N + r' (?:minute|min)s?)?\b') or take(r'\b(?:in|after) half an hour\b')
    if m:
        if 'half an hour' in m[0]:
            due = now + timedelta(minutes=30)
        else:
            n = _num(m[1]) + (.5 if 'and a half' in m[0] else 0)
            u = dict(minute='min', min='min', hour='hour', hr='hour').get(m[2], m[2])
            secs = n * UNIT[u] + (_num(m[3]) * 60 if m.lastindex and m.lastindex >= 3 and m[3] else 0)
            if u in ('day', 'week'):
                day = (now + timedelta(seconds=secs)).date()
            else:
                due = (now + timedelta(seconds=secs)).replace(microsecond=0)

    # ---- day
    if due is None and day is None:
        if take(r'\b(?:the )?day after tomorrow\b'):
            day = (now + timedelta(days=2)).date()
        elif take(r'\btomorrow\b|\btmrw\b|\btmr\b'):
            day = (now + timedelta(days=1)).date()
        elif take(r'\btoday\b'):
            day = now.date()
        elif re.search(r'\btonight\b|\bthis (?:morning|afternoon|evening)\b', t):
            day = now.date()
        else:
            m = take(r'\b(?:on |this |coming )?(next )' + WDR + r'\b')
            if m:
                d = (_wd(m[2]) - now.weekday()) % 7 or 7
                a, b = now + timedelta(days=d), now + timedelta(days=d + 7)
                if d <= 3:                       # "next Friday" said on a Wednesday is genuinely ambiguous
                    vague = ('day', [a, b])
                day = a.date() if d > 3 or True else b.date()
            else:
                m = take(r'\b(\d{4})-(\d{1,2})-(\d{1,2})\b')
                if m:
                    try:
                        day = datetime(int(m[1]), int(m[2]), int(m[3])).date()
                    except ValueError:
                        return ask('That date does not exist. Which day did you mean?', ['Today', 'Tomorrow'])
                else:
                    m = take(r'\b(?:on )?(?:the )?(\d{1,2})(?:st|nd|rd|th)?(?: of)? ' + MOR + r'(?:,? (\d{4}))?\b')
                    k = (int(m[1]), _mo(m[2]), m[3]) if m else None
                    if not m:
                        m = take(r'\b(?:on )?' + MOR + r' (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?\b')
                        k = (int(m[2]), _mo(m[1]), m[3]) if m else None
                    if k:
                        try:
                            day = datetime(int(k[2] or now.year), k[1], k[0]).date()
                        except ValueError:
                            return ask('That date does not exist. Which day did you mean?', ['Today', 'Tomorrow'])
                        if not k[2] and day < now.date():
                            day = datetime(now.year + 1, k[1], k[0]).date()
                    else:
                        m = re.search(r'\b(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?\b', t)
                        if m:
                            cut.append(m.span())
                            a, b, y = int(m[1]), int(m[2]), int(m[3] or now.year)
                            y += 2000 if y < 100 else 0
                            opts = []
                            for d_, mo_ in ((a, b), (b, a)):
                                try:
                                    x = datetime(y, mo_, d_).date()
                                    if x not in opts:
                                        opts.append(x)
                                except ValueError:
                                    pass
                            if not opts:
                                return ask('That date does not exist. Which day did you mean?', ['Today', 'Tomorrow'])
                            day = opts[0]
                            if len(opts) > 1:
                                vague = ('day', [datetime(x.year, x.month, x.day, tzinfo=tz) for x in opts])
                        elif not rec:
                            m = take(r'\b(?:on |this |coming )?' + WDR + r'\b(?!s)')
                            if m and m[1] not in ('sat', 'sun', 'mon', 'wed', 'may') or m and re.search(r'\bon ' + m[1], t):
                                day = (now + timedelta(days=(_wd(m[1]) - now.weekday()) % 7)).date()
                                if day == now.date():
                                    vague = ('sameday', None)
                            elif m:
                                cut.pop()

    # ---- clock
    if due is None:
        m = take(r'\b(?:at |by |around |from |starting (?:at )?)?(\d{1,2})(?:[:.](\d{2}))? ?(am|pm)\b')
        if m:
            h, mi = int(m[1]), int(m[2] or 0)
            if not 1 <= h <= 12 or mi > 59:
                return ask('What time did you mean?', ['9:00 AM', '2:00 PM', '6:00 PM'])
            clock = (h % 12 + (12 if m[3] == 'pm' else 0), mi)
        else:
            m = take(r'\b(?:at |by |around )?([01]?\d|2[0-3])[:.]([0-5]\d)\b')
            if m:
                clock = (int(m[1]), int(m[2]))
                if 1 <= clock[0] <= 11 and not m[1].startswith('0') and not re.search(r'\b(morning|afternoon|evening|night|tonight)\b', t):
                    vague = vague or ('ampm', clock)
            else:
                m = take(r"\b(?:at|by|around) (\d{1,2})(?: ?o'?clock)?\b(?! ?(?:%|minutes?|mins?|hours?|days?|weeks?))") or take(r"\b(\d{1,2}) ?o'?clock\b")
                if m:
                    h = int(m[1])
                    if h > 23:
                        return ask('What time did you mean?', ['9:00 AM', '2:00 PM', '6:00 PM'])
                    clock = (h, 0)
                    if 1 <= h <= 12:
                        vague = vague or ('ampm', clock)
        if not part:
            m = take(r'\b(?:in the |this |at )?(morning|afternoon|evening|noon|midday|midnight)\b') or take(r'\b(tonight)\b|\bat (night)\b')
            part = next((g for g in (m.groups() if m else ()) if g), None)
        if part and clock and vague and vague[0] == 'ampm':
            h, mi = clock
            pm = part in ('afternoon', 'evening', 'tonight', 'night')
            clock, vague = ((h % 12 + (12 if pm and not (part in ('night', 'tonight') and h == 12) else 0)), mi), None
        elif part and not clock:
            clock = DAYPART[part]

    title = _title(src, t, cut)
    kind = _kind(title)
    if not title:
        return ask('What should I remind you about?', [], due=due.timestamp() if due else None)
    base = dict(title=title, type=kind)
    if vague and vague[0] == 'day':
        c = clock or (9, 0)
        return ask('Which day do you mean?', [dict(label=_label(x.replace(hour=c[0], minute=c[1], second=0)), text=f'{title} on {x.strftime("%Y-%m-%d")} at {c[0]:02d}:{c[1]:02d}' + (' ' if c[0] > 12 else '')) for x in vague[1]], **base)
    if vague and vague[0] == 'ampm':
        h, mi = vague[1]
        d = day or now.date()
        both = [local(tz, d.year, d.month, d.day, h % 12 + k, mi) for k in (0, 12)]
        future = [x for x in both if x > now]
        if day == now.date() and len(future) == 1:
            clock = (future[0].hour, future[0].minute)
        else:
            def phrase(k):
                return f'{title} {_rec_text(rec)}' + (f' on {d:%Y-%m-%d}' if day and not rec else '') + f' at {h % 12 or 12}:{mi:02d} {"am" if k == 0 else "pm"}'
            return ask(f'{h % 12 or 12}:{mi:02d} in the morning or the evening?', [dict(label=f'{h % 12 or 12}:{mi:02d} {"AM" if k == 0 else "PM"}', text=re.sub(r'\s+', ' ', phrase(k))) for k in (0, 12)], **base)
    if rec and rec['unit'] in ('min', 'hour') and due is None:
        due = now + timedelta(seconds=rec['every'] * UNIT[rec['unit']])
        if clock:
            d = day or now.date()
            due = local(tz, d.year, d.month, d.day, *clock)
            if due <= now:
                due += timedelta(days=1)
        due = due.replace(microsecond=0)
    elif due is None:
        if clock is None and (day or rec):
            when = 'that day' if not rec else 'each time'
            tail = (f' on {day:%Y-%m-%d}' if day and not rec else '')
            return ask(f'What time should I remind you {when}?', [dict(label=lab, text=re.sub(r'\s+', ' ', f'{title} {_rec_text(rec)}{tail} at {x}')) for lab, x in (('9:00 AM', '9:00 am'), ('1:00 PM', '1:00 pm'), ('6:00 PM', '6:00 pm'))], pick=dict(kind='time', text=re.sub(r'\s+', ' ', f'{title} {_rec_text(rec)}{tail} at {{time}}')), **base)
        if clock is None:
            return ask('When should I remind you?', [dict(label='In 1 hour', text=f'{title} in 1 hour'), dict(label='This evening', text=f'{title} today at 6:00 pm') if now.hour < 17 else dict(label='Tomorrow morning', text=f'{title} tomorrow at 9:00 am'), dict(label='Tomorrow at 9:00 AM', text=f'{title} tomorrow at 9:00 am')][:3], pick=dict(kind='datetime', text=f'{title} on {{date}} at {{time}}'), **base)
        if rec and rec['unit'] == 'week' and rec.get('days'):
            for k in range(8):
                c = now + timedelta(days=k)
                due = local(tz, c.year, c.month, c.day, *clock)
                if c.weekday() in rec['days'] and due > now:
                    break
        else:
            d = day or now.date()
            due = local(tz, d.year, d.month, d.day, *clock)
            if due <= now:
                if day is None or vague and vague[0] == 'sameday':
                    due = _add_days(due, 7 if vague and vague[0] == 'sameday' else 1)
                elif not rec:
                    nxt = _add_days(due, 1)
                    return ask('That time has already passed. When should I remind you?', [dict(label=_label(nxt), text=f'{title} on {nxt:%Y-%m-%d} at {nxt.strftime("%I:%M %p").lower()}'), dict(label='In 1 hour', text=f'{title} in 1 hour')], pick=dict(kind='datetime', text=f'{title} on {{date}} at {{time}}'), **base)
                else:
                    due = _add_days(due, 1)
    if rec and rec['unit'] in ('week', 'month', 'year') and not rec.get('days') and rec['unit'] == 'week':
        rec['days'] = [due.weekday()]
    if rec and rec['unit'] == 'month':
        rec['day'] = due.day
    if rec:
        rec.update(ends)
    return dict(ok=True, reminder=dict(base, due=due.timestamp(), recurrence=rec, timeZone=tz_name, label=_label(due) + (f' ({_rec_text(rec)})' if rec else '')))


def _add_days(dt, n):
    """the same wall-clock time n days later, whatever the clocks do in between"""
    return (dt.replace(tzinfo=None) + timedelta(days=n)).replace(tzinfo=dt.tzinfo)


def _rec_text(rec):
    if not rec:
        return ''
    u = dict(min='minute').get(rec['unit'], rec['unit'])
    if rec.get('days') and rec['unit'] == 'week' and rec['every'] == 1:
        if rec['days'] == [0, 1, 2, 3, 4]:
            return 'every weekday'
        if rec['days'] == [5, 6]:
            return 'every weekend'
        return 'every ' + ' and '.join(WD[d].capitalize() for d in rec['days'])
    return f'every {u}' if rec['every'] == 1 else f'every {rec["every"]} {u}s'


def _title(src, t, cut):
    keep, i = '', 0
    for a, b in sorted(cut):
        a, b = max(a - 1, 0), max(b - 1, 0)           # t has one leading space
        keep += src[i:a] + ' '
        i = max(i, b)
    keep += src[i:]
    s = ' ' + keep + ' '
    s = re.sub(r"(?i)^\s*(?:hey |ok |okay |please |can you |could you |would you |i need you to |i want you to )*(?:please )?", ' ', s)
    s = re.sub(r"(?i)^\s*(?:remind me|set (?:up )?(?:a |an )?(?:reminder|alarm)(?: for me)?|add (?:a |an )?(?:reminder|task)|create (?:a |an )?(?:reminder|task)|remember|don'?t let me forget|i (?:need|have|want) to|make sure i)\b", ' ', s)
    s = re.sub(r'(?i)^\s*(?:to|that|about|for|of)\b(?: to\b)?', ' ', s)
    s = re.sub(r'(?i)\b(?:at|on|by|from|every|starting|in the)\s*(?=[.,!?]?\s*$)', ' ', s)
    s = re.sub(r'\s+', ' ', s).strip(' ,.!?;:-')
    s = re.sub(r'(?i)^(?:to|that|about)\s+', '', s)
    return s[:1].upper() + s[1:] if s else ''


def _kind(title):
    t = title.lower()
    if re.search(r'\b(drink|water|hydrate)\b', t):
        return 'water'
    if re.search(r'\b(meeting|call with|stand ?up|interview|1:1|zoom|teams)\b', t):
        return 'meeting'
    return 'task'


def next_due(due, rec, tz_name, after):
    """next occurrence strictly after `after`, keeping the wall-clock time across daylight-saving changes"""
    tz = ZoneInfo(tz_name)
    n = max(1, int(rec['every']))
    if rec['unit'] in ('min', 'hour'):
        step = n * UNIT[rec['unit']]
        return due + step * (int((after - due) // step) + 1) if after >= due else due
    d = datetime.fromtimestamp(due, tz)
    if rec.get('at'):      # the time of day the user chose, even if a clock change once moved one occurrence
        d = d.replace(hour=rec['at'][0], minute=rec['at'][1])
    first = d
    for k in range(1, 4000):
        if rec['unit'] == 'day':
            c = _add_days(first, n * k)
        elif rec['unit'] == 'week':
            days = rec.get('days') or [first.weekday()]
            c = _add_days(d, 1)
            start = first.date() - timedelta(days=first.weekday())
            while c.weekday() not in days or ((c.date() - timedelta(days=c.weekday()) - start).days // 7) % n:
                c = _add_days(c, 1)
        elif rec['unit'] == 'month':
            m0 = first.year * 12 + first.month - 1 + n * k
            c = _month(first, m0 // 12, m0 % 12 + 1, rec.get('day') or first.day)
        else:
            c = _month(first, first.year + n * k, first.month, first.day)
        d = c
        if c.timestamp() > after:
            return c.timestamp()
    return None


def _month(d, y, m, day):
    for x in range(day, 27, -1):
        try:
            return d.replace(year=y, month=m, day=x)
        except ValueError:
            continue
    return d.replace(year=y, month=m, day=min(day, 28))
