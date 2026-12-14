"""A conversation that goes on: what was mentioned, what was offered, what was declined, and what we were talking about. It lives in this process's memory
only and is never stored; a declined event is forgotten with it. Nothing is created here without a yes, and nothing is called done before it is read back."""
import hashlib
import re
from datetime import datetime
from zoneinfo import ZoneInfo

from . import emotion, events, items

YES = re.compile(r"^(?:oh |um+,? |hmm,? |well,? |actually,? )*(?:yes|yeah|yep|yup|ya|sure|ok(?:ay)?|alright|all right|of course|definitely|absolutely|certainly|fine|go on|i guess so|if you (?:like|want)|that'?d be (?:great|nice|good|lovely|helpful)|yea|mhm|mm-?hm|please(?: do)?|do it|do that|go ahead|go for it|remind me|that (?:would|'d) be (?:great|nice|good|lovely|helpful|perfect)|that'?d help|i(?:'d| would) (?:like|love|appreciate) that|why not|sounds good|good idea|great idea|perfect)\b")
NO = re.compile(r"^(?:oh |um+,? |hmm,? |well,? |actually,? )*(?:no+\b|nope|nah|not (?:necessary|needed|now|really|this time|today)|no need|i(?:'ve| have) got it|i(?:'ll| will) manage|it'?s (?:fine|ok(?:ay)?|alright|all right)|i(?:'m| am) (?:good|fine|ok(?:ay)?)\b|i(?:'ll| will) remember|don'?t (?:remind|bother|worry|need)|do not remind|never ?mind|skip (?:it|that)|leave it|that'?s (?:ok(?:ay)?|fine|all right|alright)|i don'?t (?:need|want) (?:a |any |that |it|one))")
ASKS = ['Would you like me to remind you about that?', 'Shall I remind you beforehand?', 'Do you want a little reminder for that?', 'Would a reminder help?']
KEEP_TURNS = 4


def spoken(ts, now, tz, clock=True):
    d, n = datetime.fromtimestamp(ts, tz), datetime.fromtimestamp(now, tz)
    k, days = (d.strftime('%I:%M %p') if d.minute else d.strftime('%I %p')).lstrip('0'), (d.date() - n.date()).days
    day = 'today' if days == 0 else 'tomorrow' if days == 1 else f'{d:%A}' if 0 < days < 7 else f'{d:%A}, {d.day} {d:%B}'
    return f'{day} at {k}' if clock else day


def create_reminder(I, uid, args):  # noqa: E741
    """The one tool. Every argument is checked; success is claimed only for what can be read back."""
    now, title, due = items.clock(), args.get('title'), args.get('due')
    if args.get('confirmed') is not True:
        return dict(ok=False, error='not confirmed')
    if not isinstance(title, str) or not 2 <= len(title.strip()) <= 200:
        return dict(ok=False, error='title')
    if not isinstance(due, (int, float)) or isinstance(due, bool) or not now + 20 < due < now + 3 * 366 * 86400:
        return dict(ok=False, error='time')
    if args.get('timeZone') != I.profile(uid)['timeZone']:
        return dict(ok=False, error='time zone')
    if args.get('recurrence') is not None:
        return dict(ok=False, error='recurrence')
    try:
        r = I.create(uid, dict(kind='reminder', type='task' if args.get('kind') == 'task' else 'reminder', title=title.strip(), due=due, priority='high'))
        x = I.s.get_item(uid, r['created']['id'])
    except Exception as e:
        return dict(ok=False, error=type(e).__name__)
    if not x or x['status'] != 'open' or abs(x['due'] - due) > 1 or x['title'] != title.strip() and not r.get('duplicate'):
        return dict(ok=False, error='not saved')
    return dict(ok=True, id=x['id'], due=x['due'], duplicate=bool(r.get('duplicate')))


class Convo:
    def __init__(self, I):  # noqa: E741
        self.I, self.m = I, {}

    def of(self, uid):
        c = self.m.setdefault(uid, dict(pending=None, queue=[], events=[], topic=[], used=[], set=None, turn=0))
        return c

    def clear(self, uid):
        self.m.pop(uid, None)

    def key(self, ev):
        return (re.sub(r'[^a-z0-9 ]', '', ev['title'].lower()).strip(), int((ev['due'] or 0) // 86400))

    def pick(self, uid, lines, seed=''):
        """a line that was not used lately; the choice is stable for the same words"""
        c = self.of(uid)
        fresh = [x for x in lines if x not in c['used']] or [min(lines, key=lambda x: c['used'].index(x) if x in c['used'] else -1)]
        x = fresh[hashlib.sha256(f'{seed}{c["turn"]}'.encode()).digest()[0] % len(fresh)]
        c['used'] = [u for u in c['used'] if u != x][-40:] + [x]
        return x

    def know(self, uid, ev, state):
        c, k = self.of(uid), self.key(ev)
        c['events'] = [e for e in c['events'] if self.key(e['ev']) != k][-11:] + [dict(ev=ev, state=state)]

    def named(self, uid, t):
        """the event a reference means: "that interview", "the meeting I mentioned" """
        c = self.of(uid)
        for e in reversed(c['events']):
            n = e['ev']['noun']
            w = [x for x in re.findall(r'[a-z]+', e['ev']['title'].lower()) if len(x) > 3]
            if re.search(r'\b' + re.escape(n) + r'\b', t) or any(re.search(r'\b' + re.escape(x) + r'\b', t) for x in w):
                return e
        return None

    # ------------------------------------------------------------ before anything else is tried
    def before(self, uid, said, now):
        c = self.of(uid)
        c['turn'] += 1
        p, tz = self.I.profile(uid), None
        tz = ZoneInfo(p['timeZone'])
        n, t = datetime.fromtimestamp(now, tz), re.sub(r'\s+', ' ', said.lower().replace('’', "'")).strip(' .!')
        x = c['pending']
        if x and (c['turn'] - x['turn'] > KEEP_TURNS or now - x['at'] > 900):
            self.know(uid, x['ev'], 'left')
            c['pending'] = x = None
        if x:
            r = self.answer(uid, c, x, said, t, now, n, tz, p)
            if r:
                return r
        s = c['set']
        if s and now - s['at'] < 1800:
            r = self.change(uid, c, s, said, t, now, n, tz, p)
            if r:
                return r
        if re.search(r"\bwhat (?:was i|were we|did i) (?:saying|talking about|say|talk about|telling you)\b|\bwhere were we\b", t):
            if not c['topic']:
                return dict(text='We have only just started. What is on your mind?', intent='chat')
            return dict(text=f'You were telling me: "{c["topic"][-1]}" {self.pick(uid, ["Go on.", "What happened then?", "Tell me more."], t)}', intent='chat')
        m = re.match(r"(?:ok(?:ay)?,? |actually,? |please |can you |could you |yes,? )*remind me (?:about|of|for|before) (?:that|the|my) (?!.*\b(?:at \d|tomorrow|every)\b)(.+)$|(?:ok(?:ay)?,? |actually,? )*(?:please )?remind me (?:about (?:that|it)|of (?:that|it))(.*)$", t)
        if m:
            e = self.named(uid, t) or (c['events'][-1] if re.search(r"\b(?:that|it)$", t) and c['events'] else None)
            if e and e['state'] != 'set':
                return self.accept(uid, c, e['ev'], said, t, now, n, tz, p)
            if e:
                return dict(text='That one is already set.', intent='chat')
        return None

    def answer(self, uid, c, x, said, t, now, n, tz, p):
        ev = x['ev']
        if said.strip().endswith('?') and not re.search(r'\b(?:remind|before|earlier|instead)\b', t) and not YES.match(t):
            return None
        at = events.moment(said, ev, n, p['timeZone'])
        other = [e for e in events.find(said, n, p['timeZone']) if self.key(e) != self.key(ev)]
        if x['need'] == 'day':
            d, clock = events._due(' '.join(m[0].strip() for m in re.finditer(r"\b(?:" + events.DAY + '|' + events.CLOCK + r")", t)), n, p['timeZone']) if re.search(r"\b(?:" + events.DAY + r")", t) else (None, False)
            if d:
                ev = dict(ev, due=d, clock=clock, loose=False, allday=not clock)
                return self.accept(uid, c, ev, said, '', now, n, tz, p)
            if NO.match(t):
                return self.decline(uid, c, x, t, now)
        if NO.match(t) and not (at and re.search(r"\bbefore|\bearlier|\binstead|\bat \d", t)):
            return self.decline(uid, c, x, t, now)
        if x['need'] == 'time' and at:
            return self.make(uid, c, ev, at, t, now, tz, p)
        if YES.match(t) and not other:
            return self.accept(uid, c, ev, said, t, now, n, tz, p)
        short = len(t.split()) <= 9
        if at and not other and (short and not re.match(r"(?:i|my|we|he|she|they)\b", t) or re.search(r"\bremind me\b|\binstead\b|\b(?:before|beforehand|in advance)$", t)):
            if re.search(r"\b(?:actually )?(?:it'?s|it is)\b.*\b(?:at|on|not)\b|\binstead\b", t) and not re.search(r"before|earlier|previous", t) and not re.search(r"remind", t):      # the event itself is at another time
                ev = dict(ev, due=at, clock=True if re.search(events.CLOCK, t) else ev['clock'], loose=False)
                x.update(ev=ev, turn=c['turn'])
                return dict(text=f'Ah, {spoken(ev["due"], now, tz, ev["clock"])}. Shall I remind you before that?', intent='propose')
            return self.make(uid, c, ev, at, t, now, tz, p)
        return None      # something else: the conversation simply goes on, and the offer stays open for a little while

    def accept(self, uid, c, ev, said, t, now, n, tz, p):
        at = events.moment(said, ev, n, p['timeZone']) if t else None
        if ev.get('loose') and not at:
            c['pending'] = dict(ev=ev, need='day', turn=c['turn'], at=now)
            return dict(text='Gladly. Which day is it?', intent='propose')
        if not at:
            d = datetime.fromtimestamp(ev['due'], tz)
            if not ev['clock'] and d.hour == 23:      # today, at no particular time
                c['pending'] = dict(ev=ev, need='time', turn=c['turn'], at=now)
                return dict(text='Gladly. At what time?', intent='propose')
            at = ev['due']
            if ev['kind'] == 'event' and ev['clock']:
                at -= 3600 if ev['due'] - now > 5400 else 900 if ev['due'] - now > 1500 else 0
        return self.make(uid, c, ev, at, t, now, tz, p)

    def make(self, uid, c, ev, at, t, now, tz, p):
        if at <= now + 20:
            c['pending'] = dict(ev=ev, need='time', turn=c['turn'], at=now)
            return dict(text='That time has already passed. When should I remind you?', intent='propose')
        args = dict(title=ev['title'], due=float(int(at)), timeZone=p['timeZone'], recurrence=None, kind=ev['kind'], confirmed=True)
        r = create_reminder(self.I, uid, args)
        c['pending'] = None
        tool = dict(name='create_reminder', args=args, ok=r['ok'])
        if not r['ok']:
            self.know(uid, ev, 'left')
            return dict(text='I could not save that reminder, so please do not rely on it. Shall we try again?', intent='failed', tool=tool)
        self.know(uid, ev, 'set')
        c['set'] = dict(ev=ev, id=r['id'], due=at, at=now)
        return dict(text=('That one is already set. ' if r['duplicate'] else 'Done. ') + spoken(at, now, tz)[0].upper() + spoken(at, now, tz)[1:] + '.', intent='set', tool=dict(tool, id=r['id']), go_on=self.follow(uid, ev, t))

    def decline(self, uid, c, x, t, now):
        c['pending'] = None
        self.know(uid, x['ev'], 'declined')
        return dict(text=self.pick(uid, ['All right.', 'Okay, no reminder.', 'Sure, I will leave it.'], t), intent='declined', go_on=self.follow(uid, x['ev'], t))

    def change(self, uid, c, s, said, t, now, n, tz, p):
        it = self.I.s.get_item(uid, s['id'])
        if not it or it['status'] != 'open':
            c['set'] = None
            return None
        if re.search(r"^(?:actually,? |no,? |wait,? |hmm,? |oh,? |on second thought,? )*(?:please )?(?:don'?t|do not|no need to) remind me\b(?! (?:about|of|to) (?!that|it))|^(?:actually,? |wait,? )+(?:cancel|forget|drop|remove|delete) (?:it|that|the reminder)\b|^(?:cancel|remove|delete) that reminder$", t):
            try:
                self.I.delete(uid, s['id'])
            except Exception:
                return dict(text='I could not remove it.', intent='failed')
            if self.I.s.get_item(uid, s['id']):
                return dict(text='I could not remove it.', intent='failed')
            c['set'] = None
            self.know(uid, s['ev'], 'declined')
            return dict(text='Okay, I have removed that reminder.', intent='declined', tool=dict(name='delete_reminder', args=dict(id=it['id']), ok=True))
        at = None
        if re.search(r"^(?:actually,? |no,? |hmm,? |wait,? |please |could you |can you )*(?:remind me )?(?:a bit |a little |much )?earlier(?: please)?$", t):
            at = s['due'] - 1800
        elif re.search(r"^(?:actually,? |no,? |hmm,? |wait,? |please |could you |can you )*(?:remind me )?(?:a bit |a little |much )?later(?: please)?$", t):
            at = s['due'] + 900
        elif re.search(r"\binstead\b|^(?:actually|no|wait|hmm|make it|change (?:it|that)|better)\b", t) and not re.match(r"(?:actually,? |no,? |wait,? )*(?:i|my|we|he|she|they|it'?s|that'?s|you)\b", t) and len(t.split()) <= 10:
            at = events.moment(said, dict(s['ev'], due=s['ev']['due'] or s['due'], clock=s['ev']['clock']), n, p['timeZone'])
            if at and re.search(r"\b(?:" + events.DAY + r")", t) and not re.search(events.CLOCK, t) and not re.search(r"before|previous|morning|afternoon|evening|night", t):
                d, o = datetime.fromtimestamp(at, tz), datetime.fromtimestamp(s['due'], tz)
                at = d.replace(hour=o.hour, minute=o.minute).timestamp()
        if not at:
            return None
        if at <= now + 20:
            return dict(text='That time has already passed.', intent='ask')
        try:
            self.I.edit(uid, s['id'], dict(due=float(int(at))))
            ok = abs(self.I.s.get_item(uid, s['id'])['due'] - int(at)) <= 1
        except Exception:
            ok = False
        if not ok:
            return dict(text='I could not change it. It stays as it was.', intent='failed')
        s['due'] = at
        return dict(text=f'Changed. {spoken(at, now, tz)[0].upper()}{spoken(at, now, tz)[1:]}.', intent='set', tool=dict(name='move_reminder', args=dict(id=s['id'], due=at), ok=True))

    # ------------------------------------------------------------ after an ordinary answer
    def offer(self, uid, said, now):
        """a reminder may be offered, once for each event, and never to somebody who is hurting or letting off steam"""
        c, p = self.of(uid), self.I.profile(uid)
        if emotion.hurting(said) or events.vent(said) or any(events.vent(x) for x in c['topic'][-1:]) and len(c['topic']) and c.get('vented', -9) >= c['turn'] - 1:
            return None
        n = datetime.fromtimestamp(now, ZoneInfo(p['timeZone']))
        new = [e for e in events.find(said, n, p['timeZone']) if all(self.key(e) != self.key(k['ev']) and not (k['ev']['noun'] == e['noun'] and k['ev']['due'] == e['due']) for k in c['events'])]
        have = {re.sub(r'\W+', ' ', i['title'].lower()).strip() for i in self.I.s.items(uid, 'open')}
        new = [e for e in new if re.sub(r'\W+', ' ', e['title'].lower()).strip() not in have]
        if new and re.search(r"\?|\b(?:help me|can you|could you|tell me|advise|don'?t disturb)\b", said.lower()):      # something is asked: that is answered instead
            for e in new:
                self.know(uid, e, 'mentioned')
            return None
        if not new:
            return None
        for e in new:
            self.know(uid, e, 'mentioned')
        c['queue'] = (c['queue'] + new[1:])[:3]
        c['pending'] = dict(ev=new[0], need=None, turn=c['turn'], at=now)
        return self.pick(uid, ASKS, said)

    def offer_event(self, uid, ev, said, now):
        c = self.of(uid)
        if c['pending'] or any(self.key(ev) == self.key(k['ev']) or k['ev']['due'] == ev['due'] for k in c['events']):
            return None
        self.know(uid, ev, 'mentioned')
        c['pending'] = dict(ev=ev, need=None, turn=c['turn'], at=now)
        return self.pick(uid, ASKS, said)

    def next_offer(self, uid, now):
        """another thing from the same message"""
        c = self.of(uid)
        while c['queue']:
            e = c['queue'].pop(0)
            if e['due'] is None or e['due'] > now + 60:
                c['pending'] = dict(ev=e, need=None, turn=c['turn'], at=now)
                t = e['title'][0].lower() + e['title'][1:] if not re.match(r'(?:Mom|Dad|Mum|Amma|Appa)\b', e['title']) else e['title']
                return f'And "{t}", shall I remind you about that too?'
        return None

    def heard(self, uid, said):
        c = self.of(uid)
        if events.vent(said):
            c['vented'] = c['turn']
        if len(said.split()) >= 3 and not said.strip().endswith('?') and not events.ORDER.match(said.lower().strip()) and not YES.match(said.lower()) and not NO.match(said.lower()):
            c['topic'] = c['topic'][-5:] + [said.strip()[:200]]

    FOLLOW = dict(interview=dict(worry='What part of the interview worries you most?', plain='What is the interview for?'), exam=dict(worry='Which part of it worries you?', plain='How do you feel about it?'), test=dict(worry='Which part of it worries you?', plain='How do you feel about it?'),
                  birthday=dict(plain='Do you have something in mind for them?'), wedding=dict(plain='Whose wedding is it?'), party=dict(plain='That sounds fun. Who will be there?'), flight=dict(plain='Where are you off to?', worry='Is it the flight or the trip that worries you?'), trip=dict(plain='Where are you off to?'),
                  presentation=dict(worry='Is it the talking or the questions that worry you?', plain='What is it about?'), meeting=dict(plain='Is it one you look forward to?', worry='What worries you about it?'), date=dict(plain='Ooh. Are you excited?'), dentist=dict(plain='Nothing serious, I hope?'), doctor=dict(plain='Nothing serious, I hope?'), assignment=dict(plain='How is it coming along?', worry='What is the hardest part of it?'), airport=dict(plain='Where are you off to?'))

    def follow(self, uid, ev, t):
        """back to what we were talking about"""
        c = self.of(uid)
        all_ = ' '.join(c['topic'][-1:] + [ev['said'], t]).lower()
        worry = bool(re.search(r"\b(nervous|anxious|worried|worry|scared|afraid|stress\w*|panick\w*|dread\w*|freaking out|not ready)\b", all_)) and not re.search(r"\bnot (?:nervous|worried|scared|anxious)\b", all_)
        glad = bool(re.search(r"\b(excited|can'?t wait|looking forward|so happy|thrilled)\b", all_))
        f = self.FOLLOW.get(ev['noun'].rstrip('s') if ev['noun'].rstrip('s') in self.FOLLOW else ev['noun'], {})
        x = f.get('worry') if worry else None
        x = x or ('What worries you most about it?' if worry else 'What are you looking forward to most?' if glad else f.get('plain') or 'How do you feel about it?')
        return dict(text=x, feel='caring' if worry else 'happy' if glad else 'neutral') if x not in c['used'][-6:] and not c['used'].append(x) else None
