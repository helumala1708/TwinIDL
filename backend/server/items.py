"""Reminders, tasks, meetings, focus, briefing, history, and delivery through the interruption engine."""
import time
import uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import Depends, HTTPException

from .interrupt import decide, in_quiet
from .parse import UNIT, _add_days, next_due, parse
from .profile import clean_profile

KINDS = ('reminder', 'task', 'meeting')
TYPES = ('task', 'water', 'meeting', 'reminder')
PRIORITY = ('low', 'medium', 'high', 'urgent')
ACTIONS = dict(meeting=['join', 'snooze', 'dismiss'], task=['complete', 'snooze', 'reschedule'], water=['done', 'skip'], email=['open', 'later', 'dismiss'], reminder=['done', 'snooze', 'dismiss'], briefing=['open', 'dismiss'], focus=['dismiss'])
clock = time.time            # replaced in tests


def bad(m, s=400):
    raise HTTPException(s, m)


def num(v, lo, hi, name):
    if not isinstance(v, (int, float)) or isinstance(v, bool) or not lo <= v <= hi:
        bad(f'{name} is not valid.')
    return v


def text(v, name, n=200, need=True):
    if not isinstance(v, str) or (need and not v.strip()):
        bad(f'{name} is missing.')
    return v.strip()[:n]


def recurrence(r):
    if r is None:
        return None
    if not isinstance(r, dict) or r.get('unit') not in ('min', 'hour', 'day', 'week', 'month', 'year'):
        bad('The repeat is not valid.')
    out = dict(every=int(num(r.get('every'), 1, 999, 'The repeat')), unit=r['unit'])
    if out['unit'] == 'min' and out['every'] < 5:
        bad('Repeats need at least 5 minutes between them.')
    if r.get('days'):
        out['days'] = sorted({int(num(d, 0, 6, 'The weekday')) for d in r['days']})
    if r.get('day'):
        out['day'] = int(num(r['day'], 1, 31, 'The day'))
    if r.get('until') is not None:
        out['until'] = num(r['until'], 0, 4e9, 'The last day')
    elif r.get('count') is not None:
        out['count'] = int(num(r['count'], 1, 999, 'The number of times'))
    return out


def anchor(it):
    """what a calendar repeat is tied to: the wall-clock time, and the weekday or the day of the month. The first time falls on a chosen day."""
    r = it['recurrence']
    if not r or r['unit'] in ('min', 'hour'):
        return it
    d = datetime.fromtimestamp(it['due'], ZoneInfo(it['timeZone']))
    if r['unit'] == 'week':
        r['days'] = r.get('days') or [d.weekday()]
        while d.weekday() not in r['days']:
            d = _add_days(d, 1)
        it['due'] = d.timestamp()
    if r['unit'] == 'month':
        r['day'] = r.get('day') if r.get('day', 0) > 28 and d.day >= 28 else d.day
    r['at'] = [d.hour, d.minute]
    if r.get('until') is not None and it['due'] > r['until']:
        bad('The last day is before the first time.')
    return it


def same_plan(a, b):
    f = lambda r: {k: r.get(k) for k in ('every', 'unit', 'days', 'day', 'at')} if r else None  # noqa: E731
    return a['title'].casefold().strip() == b['title'].casefold().strip() and f(a['recurrence']) == f(b['recurrence']) and (bool(a['recurrence']) or int((a.get('base') or a['due']) // 60) == int(b['due'] // 60))


class Items:
    def __init__(self, store):
        self.s = store

    def profile(self, uid):
        return clean_profile(self.s.get_doc(uid, 'profile') or {})

    def log(self, uid, kind, item=None, **d):
        if self.profile(uid)['privacy']['keepHistory']:
            self.s.log(uid, kind, item['id'] if item else None, **(dict(title=item['title']) if item else {}), **d)

    def save(self, uid, it):
        meta = ('id', 'kind', 'due', 'status', 'created', 'updated')
        self.s.put_item(uid, it['id'], it['kind'], {k: v for k, v in it.items() if k not in meta}, it['due'], it['status'])
        return it

    def get(self, uid, iid):
        return self.s.get_item(uid, iid) or bad('That no longer exists.', 404)

    # ------------------------------------------------------------ create and edit
    def create(self, uid, b):
        tz = self.profile(uid)['timeZone']
        if 'text' in b:
            r = parse(text(b['text'], 'The text', 300), datetime.fromtimestamp(clock(), ZoneInfo(tz)), tz)
            if not r['ok']:
                return dict(created=None, **r)
            p = r['reminder']
            b = dict(kind='reminder', title=p['title'], type=p['type'], due=p['due'], recurrence=p['recurrence'], priority='high' if p['type'] == 'meeting' else 'medium', label=p['label'], asTask=p['type'] == 'task' and not p['recurrence'])
        kind = b.get('kind')
        if kind not in KINDS:
            bad('Unknown kind.')
        it = dict(id=str(uuid.uuid4()), kind=kind, title=text(b.get('title'), 'The title'), status='open', due=None if b.get('due') is None and kind == 'task' else num(b.get('due'), 0, 4e9, 'The time'), created=clock(), updated=clock(), notes=text(b.get('notes') or '', 'Notes', 1000, False),
                  type=b.get('type') if b.get('type') in TYPES else 'task' if kind != 'meeting' else 'meeting', priority=b.get('priority') if b.get('priority') in PRIORITY else 'medium', recurrence=recurrence(b.get('recurrence')), timeZone=tz, taskId=None)
        if kind == 'meeting':
            it['end'] = num(b.get('end') or it['due'] + 1800, it['due'], it['due'] + 7 * 86400, 'The end')
            it['link'] = self.link(b.get('link'))
        anchor(it)
        if kind == 'reminder':      # the same thing at the same time is not set twice
            twin = next((x for x in self.s.items(uid, 'open') if x['kind'] == 'reminder' and not x.get('seriesId') and same_plan(x, it)), None)
            if twin:
                return dict(ok=True, created=twin, task=None, duplicate=True, label='already set')
        task = None
        if b.get('asTask') and not it['recurrence']:
            task = self.save(uid, dict(it, id=str(uuid.uuid4()), kind='task'))
            it['taskId'] = task['id']
        elif b.get('taskId'):
            it['taskId'] = self.get(uid, b['taskId'])['id']
        self.save(uid, it)
        self.log(uid, 'created', it)
        return dict(ok=True, created=it, task=task, label=b.get('label'))

    @staticmethod
    def link(v):
        if not v:
            return None
        if not isinstance(v, str) or not v.startswith('https://') or len(v) > 800 or any(c in v for c in ' \n\r\t"<>'):
            bad('A meeting link must start with https://')
        return v

    def edit(self, uid, iid, b):
        it = self.get(uid, iid)
        if b.get('scope') == 'one' and it['kind'] == 'reminder' and it['recurrence']:      # this time only: it leaves the series, and the series goes on
            one = dict(it, id=str(uuid.uuid4()), recurrence=None, seriesId=iid, status='open', created=clock(), updated=clock(), due=it.get('base') or it['due'], taskId=None, brain=None)
            for k in ('base', 'snoozed', 'occ'):
                one.pop(k, None)
            self.save(uid, one)
            try:
                out = self.edit(uid, one['id'], {k: v for k, v in b.items() if k not in ('scope', 'recurrence')})
            except HTTPException:
                self.s.delete_item(uid, one['id'])
                raise
            self.advance(uid, it, 'done')
            return out
        if 'title' in b:
            it['title'] = text(b['title'], 'The title')
        if 'notes' in b:
            it['notes'] = text(b['notes'] or '', 'Notes', 1000, False)
        if b.get('priority') in PRIORITY:
            it['priority'] = b['priority']
        if 'due' in b:
            it['due'] = None if b['due'] is None and it['kind'] == 'task' else num(b['due'], 0, 4e9, 'The time')
            it.pop('snoozed', None)
            it.pop('base', None)
            if it['kind'] == 'meeting':
                it['end'] = max(it.get('end') or 0, it['due'] + 900)
        if 'recurrence' in b:
            it['recurrence'] = recurrence(b['recurrence'])
            it['due'] = it.pop('base', None) or it['due']
            it.pop('snoozed', None)
            it['occ'] = 0
        if it['recurrence'] and ('due' in b or 'recurrence' in b):
            anchor(it)
        if 'link' in b and it['kind'] == 'meeting':
            it['link'] = self.link(b['link'])
        if 'end' in b and it['kind'] == 'meeting':
            it['end'] = num(b['end'], it['due'], it['due'] + 7 * 86400, 'The end')
        self.save(uid, it)
        self.log(uid, 'edited', it)
        return it

    def delete(self, uid, iid):
        it = self.get(uid, iid)
        self.s.delete_item(uid, iid)
        for x in self.s.items(uid):
            if x.get('taskId') == iid:
                self.s.delete_item(uid, x['id'])      # a reminder for a task that is gone has no purpose
        self.log(uid, 'deleted', it)

    # ------------------------------------------------------------ actions
    def advance(self, uid, it, status):
        """a repeating reminder moves to its next time; a single one ends with the given status"""
        if it['kind'] == 'reminder' and it['recurrence']:
            r, base = it['recurrence'], it.get('base') or it['due']
            it.pop('snoozed', None)
            it['brain'] = None
            nxt = next_due(base, r, it['timeZone'], max(clock(), base))
            it['occ'] = it.get('occ', 0) + self.steps(base, nxt, r, it['timeZone'])
            if nxt is None or (r.get('count') and it['occ'] >= r['count']) or (r.get('until') is not None and nxt > r['until']):
                it['status'], it['due'] = status, base
                it.pop('base', None)
            else:
                it['due'] = it['base'] = nxt
        else:
            it['status'] = status
        return self.save(uid, it)

    @staticmethod
    def steps(a, b, r, tz):
        """how many times of the plan lie between, counting the missed ones"""
        if b is None:
            return 1
        if r['unit'] in ('min', 'hour'):
            return max(1, round((b - a) / (r['every'] * UNIT[r['unit']])))
        n = 0
        while a is not None and a < b and n < 1000:
            a, n = next_due(a, r, tz, a), n + 1
        return max(1, n)

    def act(self, uid, iid, a, b):
        it = self.get(uid, iid)
        now = clock()
        if a in ('complete', 'done'):
            if it.get('taskId'):
                t = self.s.get_item(uid, it['taskId'])
                if t:
                    t['status'] = 'done'
                    self.save(uid, t)
            if it['kind'] == 'task':
                it['status'] = 'done'
                self.save(uid, it)
                for r in self.s.items(uid, 'open'):
                    if r.get('taskId') == iid:
                        r['status'] = 'done'
                        self.save(uid, r)
            else:
                self.advance(uid, it, 'done')
            self.log(uid, 'completed', it, **({'routine': True} if it['recurrence'] else {}))
        elif a in ('dismiss', 'skip'):
            if it['kind'] == 'meeting':
                it['dismissed'] = it['due']
                self.save(uid, it)
            elif it['kind'] == 'reminder':
                self.advance(uid, it, 'dismissed')      # the task it belongs to is deliberately left alone
            else:
                bad('A task can be completed or rescheduled.')
            self.log(uid, 'dismissed' if a == 'dismiss' else 'skipped', it)
        elif a == 'snooze':
            m = num(b.get('minutes', 10), 1, 1440, 'The snooze')
            if it['recurrence']:
                it.setdefault('base', it['due'])
            if it['kind'] == 'meeting':
                it['snoozed'] = now + m * 60
            else:
                it['due'] = it['snoozed'] = now + m * 60
            it['status'] = 'open'
            self.save(uid, it)
            self.log(uid, 'snoozed', it, minutes=m)
        elif a == 'reschedule':
            it['due'] = num(b.get('due'), 0, 4e9, 'The time')
            if it['due'] <= now:
                bad('Choose a time in the future.')
            it.pop('snoozed', None)
            it.pop('base', None)
            it['status'] = 'open'
            self.save(uid, it)
            if it.get('taskId'):
                t = self.s.get_item(uid, it['taskId'])
                if t:
                    t['due'] = it['due']
                    self.save(uid, t)
            self.log(uid, 'rescheduled', it, due=it['due'])
        elif a == 'reopen':
            it['status'] = 'open'
            self.save(uid, it)
            self.log(uid, 'reopened', it)
        elif a == 'join':
            if not it.get('link'):
                bad('This meeting has no link.')
            it['dismissed'] = it['due']
            self.save(uid, it)
            self.log(uid, 'joined', it)
        else:
            bad('Unknown action.', 404)
        if a in ('dismiss', 'skip', 'join', 'complete', 'done'):
            st = self.state(uid)
            for k in [k for k in st['waiting'] if k.startswith(iid + '@')]:
                st['dismissed'][k] = now
                st['waiting'].pop(k)
            self.s.put_doc(uid, 'state', st)
        return self.s.get_item(uid, iid)

    # ------------------------------------------------------------ focus
    def focus(self, uid):
        f = self.s.get_doc(uid, 'focus')
        if f and f['until'] <= clock():
            self.s.delete_doc(uid, 'focus')
            self.log(uid, 'focus ended', None, minutes=round((f['until'] - f['since']) / 60))
            return None
        return f

    def set_focus(self, uid, b):
        f = self.focus(uid)
        if b.get('minutes'):
            m = num(b['minutes'], 1, 480, 'The focus time')
            f = dict(since=clock(), until=clock() + m * 60)
            self.s.put_doc(uid, 'focus', f)
            self.log(uid, 'focus started', None, minutes=m)
            return f
        if f:
            self.s.delete_doc(uid, 'focus')
            self.log(uid, 'focus ended', None, minutes=round((clock() - f['since']) / 60))
        return None

    # ------------------------------------------------------------ overview
    def external(self, uid):
        c = self.s.get_doc(uid, 'cache') or {}
        return c.get('events', []), c.get('mail', [])

    def day(self, uid, offset=0):
        tz = ZoneInfo(self.profile(uid)['timeZone'])
        d = datetime.fromtimestamp(clock(), tz).replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=None) + timedelta(days=offset)
        return d.replace(tzinfo=tz).timestamp(), (d + timedelta(days=1)).replace(tzinfo=tz).timestamp()

    def meetings(self, uid, a, b):
        ev, _ = self.external(uid)
        out = [dict(id=i['id'], title=i['title'], start=i['due'], end=i['end'], link=i.get('link'), source='local') for i in self.s.items(uid, 'open') if i['kind'] == 'meeting']
        out += [dict(id=e['id'], title=e['title'], start=e['start'], end=e['end'], link=e.get('link'), source=e['source'], allDay=e.get('allDay', False)) for e in ev]
        return sorted([m for m in out if m['end'] > a and m['start'] < b], key=lambda m: m['start'])

    def today(self, uid):
        a, b = self.day(uid)
        now, open_ = clock(), self.s.items(uid, 'open')
        st = self.state(uid)
        linked, done = {r['taskId'] for r in open_ if r.get('taskId')}, self.s.history(uid, 500, a)
        return dict(now=now, timeZone=self.profile(uid)['timeZone'], focus=self.focus(uid), meetings=self.meetings(uid, a, b), upcoming=self.meetings(uid, now, now + 7 * 86400)[:8],
                    tasks=[t for t in open_ if t['kind'] == 'task'], reminders=[r for r in open_ if r['kind'] == 'reminder' and r['due'] < b + 86400], waiting=list(st['waiting'].values()), mail=self.external(uid)[1][:6], linked=sorted(linked),
                    doneToday=sum(h['kind'] == 'completed' for h in done), gladToday=sum(h['kind'] == 'completed' and not h.get('routine') for h in done), quiet=in_quiet(now, self.profile(uid)['interruption']['quiet'], self.profile(uid)['timeZone']))

    def briefing(self, uid):
        t = self.today(uid)
        tz = ZoneInfo(t['timeZone'])
        a, b = self.day(uid)
        tm = lambda x: datetime.fromtimestamp(x, tz).strftime('%H:%M' if self.profile(uid)['clock24'] else '%I:%M %p').lstrip('0')  # noqa: E731
        L, left = [], [m for m in t['meetings'] if m['end'] > t['now'] and not m.get('allDay')]
        L.append('No meetings left today.' if not left else f'{len(left)} meeting{"s" * (len(left) > 1)} left today. Next: {left[0]["title"]} at {tm(left[0]["start"])}.')
        due = [x for x in t['tasks'] if x['due'] and x['due'] < b]
        late = [x for x in due if x['due'] < t['now']]
        L.append('No tasks due today.' if not due else f'{len(due)} task{"s" * (len(due) > 1)} due today' + (f', {len(late)} overdue' if late else '') + f': {", ".join(x["title"] for x in due[:3])}' + ('.' if len(due) <= 3 else ', and more.'))
        rem = [r for r in t['reminders'] if t['now'] < r['due'] < b and not r.get('taskId')]
        if rem:
            L.append(f'{len(rem)} reminder{"s" * (len(rem) > 1)} later: ' + ', '.join(f'{r["title"]} at {tm(r["due"])}' for r in rem[:3]) + '.')
        if t['mail']:
            L.append(f'{len(t["mail"])} important email{"s" * (len(t["mail"]) > 1)}.')
        if t['doneToday']:
            L.append(f'You have finished {t["doneToday"]} thing{"s" * (t["doneToday"] > 1)} so far.')
        return dict(lines=L, text=' '.join(L))

    # ------------------------------------------------------------ delivery
    def state(self, uid):
        st = dict(appearances=[], dismissed={}, delivered={}, waiting={}) | (self.s.get_doc(uid, 'state') or {})
        old = clock() - 14 * 86400
        st['appearances'] = [x for x in st['appearances'] if x[0] > clock() - 7200]
        for k in ('dismissed', 'delivered'):
            st[k] = {i: t for i, t in st[k].items() if t > old}
        return st

    def pending(self, uid):
        now, p, out = clock(), self.profile(uid), []
        lead = p['interruption']['meetingLeadMinutes'] * 60
        for it in self.s.due(uid, now + lead):
            if it['kind'] == 'reminder' and it['due'] <= now:
                t = it['type'] if it['type'] in ('water', 'meeting') else 'task' if it.get('taskId') or it['type'] == 'task' else 'reminder'
                cat = 'reminder' if t == 'meeting' else t
                out.append(dict(id=f'{it["id"]}@{int(it["due"])}', itemId=it['id'], category=cat, title=it['title'], priority=it['priority'], due=it['due'], actions=ACTIONS[cat]))
        for m in self.meetings(uid, now - 60, now + lead + 1):
            it = self.s.get_item(uid, m['id']) if m['source'] == 'local' else None
            fire = (it or {}).get('snoozed') or m['start'] - lead
            if m.get('allDay') or (it or {}).get('dismissed') == m['start'] or not fire <= now < m['end']:
                continue
            out.append(dict(id=f'{m["id"]}@{int((it or {}).get("snoozed") or m["start"])}', itemId=m['id'] if it else None, category='meeting', title=m['title'], priority='high', due=m['start'], link=m.get('link'), actions=[a for a in ACTIONS['meeting'] if (a != 'join' or m.get('link')) and (a != 'snooze' or it)]))
        for e in self.external(uid)[1]:
            if e.get('important'):
                out.append(dict(id='mail:' + e['id'], itemId=None, mailId=e['id'], category='email', title=e['subject'], detail=e['from'], priority='medium', due=e['at'], link=e.get('link'), actions=ACTIONS['email']))
        return out + (self.brain.deadlines(uid, now) if self.brain else [])

    brain = None      # set by brain.mount()
    sense = staticmethod(lambda: dict(fullscreen=False, presenting=False))      # set by mount(); tests leave it off

    def tick(self, uid, ctx):
        """called by the desktop app every few seconds with what is going on; returns what to show now"""
        now, p = clock(), self.profile(uid)
        st, show = self.state(uid), []
        if p['privacy']['foregroundApp']:
            seen = self.sense()
            ctx = dict(ctx, fullscreen=bool(ctx.get('fullscreen')) or seen['fullscreen'], presenting=bool(ctx.get('presenting')) or seen['presenting'])
        c = dict(now=now, tz=p['timeZone'], focus=bool(self.focus(uid)), meeting=any(m['start'] <= now < m['end'] and not m.get('allDay') for m in self.meetings(uid, now, now + 1)), **{k: ctx.get(k, d) for k, d in dict(fullscreen=False, idle=0, typing=False, presenting=False, locked=False, appVisible=False).items()})
        pend, shown = self.pending(uid), []
        ids = {e['id'] for e in pend}
        for e in sorted(pend, key=lambda e: (('urgent', 'high', 'medium', 'low').index(e['priority']), e['due'] or 0)):
            first = e['id'] not in st['waiting'] and e['id'] not in st['dismissed'] and e['id'] not in st['delivered']
            d = decide(e, c, p['interruption'], st)
            if e['id'] not in st['dismissed']:
                st['waiting'][e['id']] = dict(e, level=d['level'], reason=d['reason'], hold=d['hold'])
            if d['level'] > 0:
                st['delivered'][e['id']] = now
                st['waiting'][e['id']]['hold'] = False
                st['appearances'].append([now, e['category'], d['level']])
                show.append(dict(e, level=d['level'], reason=d['reason'], words=self.brain.words(uid, e) if self.brain else None))
                shown.append(e)
                self.log(uid, 'shown', dict(id=e['itemId'], title=e['title']), level=d['level'], reason=d['reason'])
            elif first:
                self.log(uid, 'held' if d['hold'] else 'listed', dict(id=e['itemId'], title=e['title']), reason=d['reason'])
        # a reminder whose moment was answered or deleted is no longer waiting
        def over(k, item):      # a deadline's event id lasts until the task is closed; any other ends with its moment
            if k in st['dismissed']:
                return True
            return k not in ids and not ('~' in k and item and (self.s.get_item(uid, item) or {}).get('status') == 'open')
        asked = st.get('asked', {})
        asked.update({e['id']: e.get('itemId') for e in shown})
        told = [k for k, i in asked.items() if over(k, i)]
        st['asked'] = {k: i for k, i in asked.items() if k not in told}
        gone = [k for k, v in st['waiting'].items() if k not in ids and not (v.get('itemId') and '~' in k and (self.s.get_item(uid, v['itemId']) or {}).get('status') == 'open')]
        st['waiting'] = {k: v for k, v in st['waiting'].items() if k not in gone}
        self.s.put_doc(uid, 'state', st)
        for e in shown if self.brain else []:
            self.brain.shown(uid, e)
        return dict(show=show, focus=self.focus(uid), waiting=len(st['waiting']), fullscreen=c['fullscreen'] or c['presenting'], quiet=in_quiet(now, p['interruption']['quiet'], p['timeZone']), gone=sorted({*gone, *told}))

    def dismiss_event(self, uid, eid, mute=False):
        st = self.state(uid)
        st['dismissed'][eid] = clock()
        st['waiting'].pop(eid, None)
        self.s.put_doc(uid, 'state', st)
        if '~' in eid and mute:      # a deadline has many event ids: the dismissal belongs to the deadline itself
            it = self.s.get_item(uid, eid.split('~')[0])
            if it and it['status'] == 'open':
                it['brain'] = dict(it.get('brain') or {}, muted=it['due'])
                self.save(uid, it)


def mount(api):
    I = Items(api.state.store)  # noqa: E741
    api.state.items = I
    user, body = api.state.user, api.state.body

    @api.get('/v1/items')
    def all_items(u=Depends(user)):
        return dict(items=I.s.items(u['id']))

    @api.post('/v1/items')
    def create(b=Depends(body), u=Depends(user)):
        return I.create(u['id'], b)

    @api.patch('/v1/items/{iid}')
    def edit(iid: str, b=Depends(body), u=Depends(user)):
        return I.edit(u['id'], iid, b)

    @api.delete('/v1/items/{iid}')
    def delete(iid: str, u=Depends(user)):
        I.delete(u['id'], iid)
        return dict(ok=True)

    @api.post('/v1/items/{iid}/{action}')
    def act(iid: str, action: str, b=Depends(body), u=Depends(user)):
        return I.act(u['id'], iid, action, b)

    @api.post('/v1/parse')
    def parse_(b=Depends(body), u=Depends(user)):
        tz = I.profile(u['id'])['timeZone']
        return parse(text(b.get('text'), 'The text', 300), datetime.fromtimestamp(clock(), ZoneInfo(tz)), tz)

    @api.get('/v1/today')
    def today(u=Depends(user)):
        return I.today(u['id'])

    @api.get('/v1/briefing')
    def briefing(u=Depends(user)):
        return I.briefing(u['id'])

    @api.get('/v1/focus')
    def focus(u=Depends(user)):
        return dict(focus=I.focus(u['id']))

    @api.post('/v1/focus')
    def set_focus(b=Depends(body), u=Depends(user)):
        return dict(focus=I.set_focus(u['id'], b))

    @api.get('/v1/events')
    def events(u=Depends(user)):
        n = clock()
        return dict(events=I.meetings(u['id'], n - 86400, n + 31 * 86400))

    @api.post('/v1/events')
    def dismiss_event(b=Depends(body), u=Depends(user)):
        I.dismiss_event(u['id'], text(b.get('dismiss'), 'The event', 200), True)
        return dict(ok=True)

    @api.post('/v1/tick')
    def tick(b=Depends(body), u=Depends(user)):
        return I.tick(u['id'], b)

    @api.get('/v1/history')
    def history(u=Depends(user)):
        return dict(history=I.s.history(u['id'], 200))

    @api.delete('/v1/history')
    def clear(u=Depends(user)):
        I.s.clear_history(u['id'])
        return dict(ok=True)
