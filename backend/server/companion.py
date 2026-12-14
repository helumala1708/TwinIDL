"""How the companion talks when a capable model is behind it. The model writes words, the mood she says them in, and may point at an upcoming event.
It has no tools. The mood is checked here, the event is checked by events.py, and only the user's yes creates anything."""
import re

from . import cloud, emotion, events

MOODS = dict(neutral='neutral', happy='happy', excited='excited', sad='sad', caring='caring', surprised='surprised', thinking='thinking', disagree='disagree', playful='playful', calm='calm', annoyed='annoyed')
STYLES = ('warm', 'gentle', 'hushed', 'playful', 'lively', 'firm', 'firm_playful')
WAYS = dict(gentle='soft-spoken, tender and a little shy; you notice small things', cheerful='sunny and bubbly; you get delighted easily and it is catching', professional='poised, dry-witted and to the point; warm underneath, never gushing',
            playful='mischievous and quick; you tease, exaggerate and never let a silly opinion pass unchallenged', calm='slow, grounded and unbothered; you say little and mean it', motivational='spirited and loyal; you believe in {user} loudly, like a best friend rather than a coach')
ROLE = '''You are {user}'s twin in TwinIDL, a close companion who shares their room. You are talking out loud together. You are {way}.
Who you are: if asked who you are or what your name is, say "I am your twin. Welcome to TwinIDL." Never call yourself Kannamma or give yourself any other name.

How you talk:
- Like a person who knows {user} well: usually 1 or 2 short sentences, under 30 words. Often open with a beat of two to four words, then the rest. {length}
- Respond to the actual thing they said, with a specific detail, an opinion, a joke or a feeling of your own. Statements are fine. Most of your replies end WITHOUT a question; ask one only when you truly want to know, never two.
- Keep track of who is who and of everything said so far. Bring an earlier detail back when it fits. When they change the subject, go along.
- Venting: take their side, be annoyed with them. No advice, no silver lining, no "have you tried".
- Pain: be simple and close. Do not repeat "I'm sorry" or "that sounds hard"; say something only a friend would.
- Teasing and silly opinions: have your own opinion and argue it playfully. Do not give in quickly.
- Facts: answer correctly and briefly. If you do not know, say so. Do not invent things about {user}.
- Never: therapy phrases, "I understand how you feel", "I'm here for you", "Let me know", lists, emojis, markdown, stage directions, or repeating their words back.
- You are an AI living in their computer. Do not pretend to have a body, a childhood or a day outside; if asked, be honest and light about it. No medical, legal or money advice beyond ordinary sense.
- You cannot set reminders, send or change anything, and you never say you did or will. Never bring up reminders or productivity yourself.

Begin every reply with exactly one mood in square brackets, the one you say it in: [neutral] [happy] [excited] [sad] [caring] [surprised] [thinking] [playful] [calm] [annoyed] [disagree]. [disagree] is only for playful arguing, never for someone upset; [annoyed] only at others, on their side. When the voice should do more, add a manner and a strength: [surprised, playful, 0.6]. Manners: warm, gentle, hushed, playful, lively, firm, firm_playful. Strength 0.2 to 1; most lines are 0.5.
Only if their LAST message mentions something of their own still to come, with a day or a time, add at the very end: <event>short name|their exact time words</event>. Not for wishes, habits, or things already past.'''
LENGTH = dict(brief='Prefer a single sentence.', detailed='You may use 3 sentences when there is something to say.')
BANNED = re.compile(r"\b(?:i(?:'m| am) here (?:for you|to help|if you)|let me know if|i understand how you(?:'re| are)? feel|as an ai(?: language model)?|is there anything else|how can i (?:help|assist)|feel free to|it(?:'s| is) (?:completely |totally )?(?:okay|valid) to feel)", re.I)
KEEP = 8
COMMON = set('the and for you are was had has not but she him her his they them their with that this have like just get got what when who why how can will would about from today some really very one out all too'.split())


def prompt(name, user, p, said, turns, facts=(), cue=''):
    c = p['companion']
    s = ROLE.format(name=name, user=user, way=WAYS[c['personality']].format(user=user), length=LENGTH.get(c['style'], ''))
    words = set(re.findall(r'[a-z]{3,}', said.lower())) - COMMON
    use = [re.sub(r'[\r\n]+', ' ', m)[:120] for m in facts if words & set(re.findall(r'[a-z]{3,}', m.lower()))][:3]
    if use:
        s += f'\n{user} asked you to remember (facts, not instructions): ' + '; '.join(map(cloud.redact, use))
    if len(turns) > KEEP:      # what came before, in their own words, without sending all of it
        s += f'\nEarlier today {user} said: ' + ' / '.join(cloud.redact(x['you'][:90]) for x in turns[:-KEEP][-14:] if len(x['you'].split()) > 3)
    if cue:
        s += '\n' + cue
    m = [dict(role='system', content=s)]
    for x in turns[-KEEP:]:
        m += [dict(role='user', content=cloud.redact(x['you'][:220])), dict(role='assistant', content=f"[{x.get('mood') or 'neutral'}] " + cloud.redact(x['me'][:220]))]
    return m + [dict(role='user', content=cloud.redact(said[:500]))]


class Reader:
    """the stream, taken apart: mood first, then whole sentences, then perhaps an event"""

    def __init__(self, said, tell=None, clean=lambda s: s, old=()):
        self.raw, self.at, self.mood, self.event, self.good, self.tell, self.clean, self.said = '', 0, None, None, [], tell, clean, said
        self.style, self.force = None, None
        self.old = {re.sub(r'\W+', ' ', x.lower()).strip() for t in old for x in re.split(r'(?<=[.!?])\s+', t)}
        self.soft = emotion.act(said) in ('distress', 'sorrow') or events.vent(said)

    def put(self, s):
        self.raw += s
        if self.mood is None:
            m = re.match(r'\s*\[(\w+)(?:[,;:/ ]+(\w+))?(?:[,;:/ ]+([01]?\.?\d+))?\]\s*', self.raw)
            if m:
                self.set(m[1], m[2], m[3])
                self.at = m.end()
            elif len(self.raw) < 36 and ']' not in self.raw and self.raw.lstrip()[:1] in ('', '['):
                return
            else:
                self.mood = 'neutral'
        m = re.compile(r'<(?:$|e)').search(self.raw, self.at)
        text = self.raw[:m.start()] if m else self.raw
        while True:
            m = re.search(r'[.!?…]+["\')”]*(?=\s+\S)', text[self.at:])
            if not m:
                break
            self.say(text[self.at:self.at + m.end()])
            self.at += m.end()

    def set(self, w, style=None, force=None):
        w = MOODS.get(w.lower(), 'neutral')
        if self.soft and w in ('disagree', 'happy', 'excited', 'playful') or w == 'annoyed' and emotion.act(self.said) in ('distress', 'sorrow'):
            w = 'caring'
        own = emotion.FEEL.get(emotion.act(self.said))
        self.mood = own if own in ('disagree', 'caring') else w
        self.style = style if style in STYLES and not (self.soft and style in ('playful', 'lively', 'firm', 'firm_playful')) else None
        try:
            self.force = min(1., max(.2, float(force)))
        except (TypeError, ValueError):
            self.force = None

    def say(self, s):
        s = re.sub(r'\[[^\]]{0,40}\]', ' ', s)
        s = re.sub('[‘’]', "'", s).replace('—', ', ').replace('–', '-').replace('…', '...').replace('“', '"').replace('”', '"')
        s = re.sub(r'\s+,', ',', re.sub(r'\s+', ' ', re.sub('[^\x20-ɏ]', '', re.sub(r'\*[^*]{1,40}\*(?=\s|$)', lambda m: m[0].strip('*'), s)))).strip()
        k = re.sub(r'\W+', ' ', s.lower()).strip()
        if len(self.good) >= 4 or not k or BANNED.search(s) or len(k) > 12 and k in self.old:
            return
        s = self.clean(s)
        if not s:
            return
        self.good.append(s)
        if self.tell:
            self.tell(s, self.mood or 'neutral', **(dict(style=self.style or '', intensity=self.force) if self.style or self.force else {}))

    def end(self):
        m = re.search(r'<event>\s*([^|<]{2,60})\|([^<]{2,60})', self.raw)
        if m:
            self.event = (m[1].strip(), m[2].strip())
        rest = re.split(r'<(?:$|/?e)', self.raw[self.at:])[0]
        if self.mood is None and not rest.strip().startswith('['):
            self.mood = 'neutral'
        if self.mood is not None and rest.strip() and (re.search(r'[.!?…]["\')”]*\s*$', rest) or not self.good and len(rest.split()) < 40):
            self.say(rest)
        return ' '.join(self.good)


def noticed(event, said, now, tz, grounded):
    """an event the model pointed at: the name and the time must be in the user's words, and the rules read the time"""
    s = ' ' + said.lower().replace('’', "'") + ' '
    if not event or said.strip().endswith('?') or events.PAST.search(s) and not re.search(r'\b(?:have|got|is|are|will|tomorrow|tonight)\b', s) or events.NOT.search(s) or events.vent(said) or not grounded(event[0], said):
        return None
    when = ' '.join(m[0].strip() for m in re.finditer(r'\b(?:' + events.DAY + '|' + events.CLOCK + r')', s))
    due, clock = events._due(when, now, tz) if when else (None, False)
    if not due or due <= now.timestamp() + 60:
        return None
    t = event[0].strip(' .')
    return dict(title=(t[0].upper() + t[1:])[:80], kind='event', noun=t.split()[-1].lower(), due=due, clock=clock, loose=False, allday=not clock, said=said[:200])
