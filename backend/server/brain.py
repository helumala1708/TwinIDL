"""The original brain, at work on the user's real data. Nothing here invents a mood or a sentence:

  kannamma.agent.engine      when a deadline rings, and when it rings again
  kannamma.agent.expression  how she feels about it (reminding, concerned, sad) and when she gives up waiting
  kannamma.agent.voice       every word she says

They are unmodified copies (backend/original, hash-checked). interrupt.py stays in front of them as the gate: quiet hours, focus, cooldown, limits.
"""
import os
import sys
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import Depends

from . import items as M

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'original'))
from kannamma.agent import engine, expression, voice  # noqa: E402
from kannamma.agent.decisions import AgentAction  # noqa: E402
from kannamma.agent.policy import PolicySettings, policy_for  # noqa: E402
from kannamma.models.enums import AlarmKind, Personality, Priority, ReminderTone, TaskStatus  # noqa: E402

P, S = Personality, voice.Situation
PERSONALITY = dict(gentle=P.CALM, calm=P.CALM, cheerful=P.ENERGETIC, playful=P.CUTE, professional=P.STRICT, motivational=P.MOTIVATING)
PRIORITY = dict(urgent=Priority.HIGH, high=Priority.HIGH, medium=Priority.MEDIUM, low=Priority.LOW)
BACK = dict(not_yet=60, forgot=30)                                    # minutes; the original's FakeBrain and scene scripts promise these
MEETING = [dict(id='join', label='Join'), dict(id='snooze', label='Snooze'), dict(id='dismiss', label='Dismiss')]
MAIL = [dict(id='open', label='Open'), dict(id='later', label='Later'), dict(id='dismiss', label='Dismiss')]
ROUTINE = [dict(id='done', label='Done'), dict(id='not_yet', label='Not yet'), dict(id='forgot', label='Forgot'), dict(id='skip', label='Skip this time')]
WATER = [dict(id='done', label='Done'), dict(id='not_yet', label='Not yet'), dict(id='dismiss', label='Skip')]
SCHOOL = ('assignment', 'essay', 'homework', 'slides', 'capstone', 'exam', 'thesis', 'paper', 'application', 'report', 'submit')
dt = lambda t: datetime.fromtimestamp(t, timezone.utc)  # noqa: E731


class Brain:
    def __init__(self, I):  # noqa: E741
        self.I, self.s = I, I.s
        I.brain = self

    def settings(self, uid):
        p = self.I.profile(uid)
        return PolicySettings(tz=ZoneInfo(p['timeZone']), quiet_start=None, quiet_end=None)      # quiet hours are the gate's business

    @staticmethod
    def rec(it):
        return dict(dict(rings=0, snoozes=0, ignored=0, next=None, last=None, until=None, focus=None), **(it.get('brain') or {}))

    def snapshot(self, it):
        b = self.rec(it)
        return engine.TaskSnapshot(title=it['title'], due_at=dt(it['due']), priority=PRIORITY[it['priority']], status=TaskStatus.SNOOZED if b['until'] else TaskStatus.PENDING, id=it['id'], snoozed_until=dt(b['until']) if b['until'] else None, next_reminder_at=dt(b['next']) if b['next'] else None, last_reminded_at=dt(b['last']) if b['last'] else None, reminder_count=b['rings'], snooze_count=b['snoozes'], focus_until=dt(b['focus']) if b['focus'] else None)

    def deadlines(self, uid, now):
        """tasks with a deadline and no reminder of their own ring when the original engine says so"""
        open_ = self.s.items(uid, 'open')
        linked = {x['taskId'] for x in open_ if x.get('taskId')}
        out = []
        for it in open_:
            if it['kind'] != 'task' or not it['due'] or it['id'] in linked or not it.get('track', True):
                continue
            if (it.get('brain') or {}).get('muted') == it['due']:      # dismissed by the user: silent until its time is changed
                continue
            d = engine.evaluate(self.snapshot(it), dt(now), self.settings(uid))
            if d.action is AgentAction.RING_ALARM:
                b = self.rec(it)
                out.append(dict(id=f'{it["id"]}~{b["rings"]}.{b["snoozes"]}.{b["ignored"]}', itemId=it['id'], category='task', title=it['title'], priority=it['priority'], due=now, link=it.get('link'), actions=M.ACTIONS['task'], kind=(d.kind or AlarmKind.REMINDER).value))
        return out

    # ------------------------------------------------------------ words and feeling
    def facts(self, uid, it, situation, title=None, **k):
        p, b = self.I.profile(uid), self.rec(it or {})
        name = self.s.q('SELECT name FROM users WHERE id=?', uid)[0]['name']
        t = title or (it or {}).get('title', '')
        cat = 'school' if any(w in t.lower() for w in SCHOOL) else 'other'
        # a reminder set for this very moment has no deadline to be late for; an owned deadline does
        due = self.deadline(it)
        return voice.SpeechFacts(situation=situation, now=dt(M.clock()), tz=ZoneInfo(p['timeZone']), user_name=name, companion_name=p['companion']['name'], personality=PERSONALITY[p['companion']['personality']], tone=ReminderTone(p['interruption']['tone']), title=t, category=cat, due_at=dt(due) if due else None, snooze_count=b['snoozes'], reminder_count=max(1, b['rings']), seed=sum(map(ord, t)), **k)

    def deadline(self, it):
        if not it:
            return None
        if it['kind'] == 'task':
            return it['due']
        t = self.s.get_item  # noqa: F841
        return (it.get('brain') or {}).get('due')

    def words(self, uid, e):
        w, it = self.said(uid, e), self.s.get_item(uid, e['itemId']) if e.get('itemId') else None
        if it and it.get('recurrence'):      # a routine: a smile and a few words, no dance
            w['routine'] = True
            if it['kind'] == 'reminder':
                w.setdefault('actions', ROUTINE)
        return w

    def said(self, uid, e):
        """what she says when she comes for this event, how she feels, which answers fit, and what she does if nobody answers"""
        now, cat = M.clock(), e['category']
        it = self.s.get_item(uid, e['itemId']) if e.get('itemId') else None
        name = self.s.q('SELECT name FROM users WHERE id=?', uid)[0]['name'].split()[0]
        after = int(expression.IGNORED_LEAVE_AFTER.total_seconds() * 1000)
        ignored = dict(afterMs=after, headline='', line=voice.dialogue(self.facts(uid, it, S.RING, e['title']), 'concerned', key='ignored'))
        if cat == 'meeting':
            m = max(0, round((e['due'] - now) / 60))
            return dict(headline=f'{name}!', line=f'{e["title"]} starts ' + ('now.' if m < 1 else 'in a minute.' if m == 1 else f'in {m} minutes.'), emotion='reminding', actions=MEETING if e.get('link') else MEETING[1:], ignored=ignored)
        if cat == 'email':
            return dict(headline='An important email.', line=f'{e.get("detail", "")}: {e["title"]}'.strip(': '), emotion='reminding', actions=MAIL, ignored=ignored)
        b = self.rec(it or {})
        due = self.deadline(it)
        # `due` set: a deadline the original rules know. Otherwise only her history with this reminder decides.
        left = (due - now) if due else 1e9
        emo = expression.alarm_emotion(overdue=bool(due and left < 0), due_in=timedelta(seconds=left if due else 1e7), snooze_count=b['snoozes'], worried_threshold=2, ignored_count=b['ignored'], open_for=timedelta(0))
        kind = e.get('kind')
        sit = S.CHECKIN if kind == 'checkin' or b.get('why') == 'forgot' else S.BEFORE_BED if kind == 'before_bed' else S.OVERDUE if due and left < 0 else S.WORRIED if emo is expression.Emotion.SAD else S.RING
        f = self.facts(uid, it, sit, e['title'])
        if cat == 'water':
            return dict(headline='Water break!', line='Did you drink a glass of water?', emotion=emo.value, actions=WATER, ignored=ignored)
        if due:
            h = voice.TemplateComposer().compose(f).headline
            return dict(headline=h, line=voice.dialogue(f, emo.value), emotion=emo.value, ignored=ignored)
        # the user's own words for something set for now: the original's headline, and its "done yet" question
        h = voice.TemplateComposer().compose(f).headline
        line = {'sad': f"{name}, I'm a bit worried about this one: {e['title']}. Just ten minutes?", 'concerned': f'{name}? Just checking you saw me. {e["title"]}.'}.get(emo.value, f'{e["title"]}. Is it done yet?' if b['rings'] or b['snoozes'] else f'It is time: {e["title"]}. Did you do it?')
        if sit is S.CHECKIN:
            line = voice.dialogue(f, emo.value, key='checkin')
        return dict(headline=h, line=line, emotion=emo.value, ignored=ignored)

    def shown(self, uid, e):
        it = self.s.get_item(uid, e['itemId']) if e.get('itemId') else None
        if not it or it['kind'] not in ('task', 'reminder') or e['category'] in ('meeting', 'email'):
            return
        now, b = M.clock(), self.rec(it)
        if it['kind'] == 'task':
            d = engine.evaluate(self.snapshot(it), dt(now), self.settings(uid))
            b.update(next=d.next_reminder_at.timestamp() if d.next_reminder_at else None, until=None, focus=None)
        b.update(rings=b['rings'] + 1, last=now)
        it['brain'] = b
        self.I.save(uid, it)

    # ------------------------------------------------------------ the answer
    def find(self, uid, event):
        for sep in ('@', '~'):
            if sep in event:
                it = self.s.get_item(uid, event.split(sep)[0])
                if it:
                    return it
        return None

    def respond(self, uid, event, a):
        it, now = self.find(uid, event), M.clock()
        tz = ZoneInfo(self.I.profile(uid)['timeZone'])
        L = lambda h, x='': dict(headline=h, line=x)  # noqa: E731
        if event.startswith('mail:') or (it and it['kind'] == 'meeting') or (not it and '@' in event):
            return self.other(uid, event, it, a, L)
        if not it or it['status'] != 'open':
            f = self.facts(uid, it, S.ALREADY_HANDLED, (it or {}).get('title', ''))
            return dict(lines=[L('Already done!', voice.dialogue(f, 'idle'))], handled=True)
        b = self.rec(it)
        if a == 'done':
            f = self.facts(uid, it, S.DONE)
            msg = voice.TemplateComposer().compose(f)
            self.I.act(uid, it['id'], 'complete' if it['kind'] == 'task' else 'done', {})
            it2 = self.s.get_item(uid, it['id'])
            if it2:
                it2['brain'] = None
                self.I.save(uid, it2)
            return dict(lines=[L(msg.headline, voice.dialogue(f, 'happy')), L('No more reminders for this one.' if not it.get('recurrence') else 'See you next time!', 'See you at your next deadline!' if not it.get('recurrence') else '')])
        if a in ('not_yet', 'forgot', 'ignored'):
            mins = BACK.get(a) or max(15, int((policy_for(PRIORITY[it['priority']], self.settings(uid), None).repeat_every or timedelta(hours=24)).total_seconds() // 60))
            r = it.get('recurrence')
            if r and r['unit'] in ('min', 'hour'):      # a delay never swallows the next time of a short routine
                mins = min(mins, max(5, r['every'] * M.UNIT[r['unit']] // 120))
            back = now + min(1440, mins) * 60
            b.update(snoozes=b['snoozes'] + (a == 'not_yet'), ignored=b['ignored'] + 1 if a == 'ignored' else 0, why=a)
            if it['kind'] == 'reminder':
                self.I.act(uid, it['id'], 'snooze', dict(minutes=min(1440, mins)))
                it = self.s.get_item(uid, it['id'])
            elif a == 'forgot':
                b.update(focus=back, until=None)
            elif a == 'not_yet':
                b.update(until=back)
            else:
                b.update(next=back)
            it['brain'] = b
            self.I.save(uid, it)
            self.I.dismiss_event(uid, event)
            self.I.log(uid, dict(not_yet='not yet', forgot='forgot', ignored='no answer')[a], it)
            when = voice.back_phrase(dt(back), dt(now), tz)
            if a == 'ignored':
                return dict(lines=[], back=back)
            if a == 'not_yet':
                sad = b['snoozes'] >= 2 or b['ignored'] > 0
                f = self.facts(uid, it, S.SNOOZE, snooze_hours=1, next_at=dt(back))
                return dict(lines=[L('Oh... not yet?', voice.dialogue(f, 'sad' if sad else 'idle')), L(f"I'll come back at {when}.", 'Please try to finish it, okay?')], back=back)
            due = self.deadline(it)
            why = (voice.due_phrase(dt(due), dt(now), tz) if due > now else voice.ago_phrase(dt(due), dt(now))) if due else ''
            link = it.get('link') or self.link(it)
            return dict(lines=[L('You forgot?!', ("It's due " + why + '!' if due > now else 'It was due ' + why + '!') if due else 'Good thing I came.'), L("I'm opening it for you." if link else "Let's start right now.", "Start with the first step. I'll check on you in 30 minutes.")], link=link, back=back)
        if a in ('dismiss', 'skip'):
            self.I.act(uid, it['id'], 'skip' if it.get('recurrence') or it.get('type') == 'water' else 'dismiss', {}) if it['kind'] == 'reminder' else self.I.dismiss_event(uid, event)
            if it['kind'] == 'task':
                self.I.dismiss_event(uid, event, True)
            return dict(lines=[L('Okay.', 'Skipped this time. See you at the next one.' if it.get('recurrence') else 'I left it as it is.')])
        M.bad('Unknown answer.')

    @staticmethod
    def link(it):
        import re
        m = re.search(r'https://[^\s<>"]{3,300}', it.get('notes') or '')
        return m[0].rstrip('.,)') if m else None

    def other(self, uid, event, it, a, L):
        mail = event.startswith('mail:')
        if a == 'join':
            link = it.get('link') if it else next((m.get('link') for m in self.I.external(uid)[0] if event.startswith(m['id'] + '@')), None)
            if it and link:
                self.I.act(uid, it['id'], 'join', {})
            self.I.dismiss_event(uid, event)
            return dict(lines=[L('Have a good meeting!', "I'll be quiet until it's over.")], link=link)
        if a in ('snooze', 'later'):
            if it:
                self.I.act(uid, it['id'], 'snooze', dict(minutes=5))
            elif mail:
                m = next((m for m in self.I.external(uid)[1] if event == 'mail:' + m['id']), None)
                if m:
                    self.I.create(uid, dict(kind='reminder', type='reminder', title=f'Email: {m["subject"]}'[:200], due=M.clock() + 3600))
            self.I.dismiss_event(uid, event)
            return dict(lines=[L("I'll come back.", 'In five minutes.' if it else 'In an hour.' if mail else '')])
        if a == 'open' and mail:
            m = next((m for m in self.I.external(uid)[1] if event == 'mail:' + m['id']), None)
            self.I.dismiss_event(uid, event)
            return dict(lines=[L('Here it is.', '')], link=(m or {}).get('link'))
        if a in ('dismiss', 'done', 'ignored', 'not_yet'):
            if it and it['kind'] == 'meeting' and a != 'ignored':
                self.I.act(uid, it['id'], 'dismiss', {})
            self.I.dismiss_event(uid, event)
            return dict(lines=[] if a == 'ignored' else [L('Okay.', '')])
        M.bad('Unknown answer.')


def mount(api):
    B = api.state.brain = Brain(api.state.items)
    user, body = api.state.user, api.state.body

    @api.post('/v1/brain')
    def respond(b=Depends(body), u=Depends(user)):
        return B.respond(u['id'], M.text(b.get('event'), 'The event', 200), M.text(b.get('answer'), 'The answer', 20))
