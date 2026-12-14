"""Conversation, by rules and locally. It does real things with the user's own data; what it cannot do, it says it cannot do.
A language model can be added later behind the same function without touching anything else."""
import hashlib
import re
from . import emotion
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import Depends

from .items import text

LINES = {
    'hello': dict(gentle=['Hello, {name}. I am glad you are here.', 'Hi, {name}. How can I help?'], cheerful=['Hi, {name}! Good to see you!', 'Hey, {name}! What shall we do?'], professional=['Hello, {name}. What do you need?', 'Good to see you, {name}.'], playful=['Well, look who it is! Hi, {name}.', 'Hey, {name}. Miss me?'], calm=['Hello, {name}.', 'Hi, {name}. No hurry.'], motivational=['Hi, {name}. Ready when you are.', 'Hello, {name}. Let us make today count.']),
    'done': dict(gentle=['Well done. "{x}" is finished.'], cheerful=['Yay! "{x}" is done!'], professional=['"{x}" is marked as complete.'], playful=['Look at you go. "{x}", done.'], calm=['"{x}" is done. Nicely handled.'], motivational=['"{x}" is done. Keep that momentum.']),
    'created': dict(gentle=['Of course. {x}: {when}.'], cheerful=['You got it! {x}: {when}.'], professional=['Noted. {x}: {when}.'], playful=['I will nudge you. {x}: {when}.'], calm=['I will remember. {x}: {when}.'], motivational=['Locked in. {x}: {when}.']),
    'thanks': dict(gentle=['Always.', 'You are welcome.'], cheerful=['Any time!'], professional=['You are welcome.'], playful=['I accept payment in compliments.'], calm=['You are welcome.'], motivational=['Any time. On to the next thing.']),
    'bye': dict(gentle=['Take care. I will be here.'], cheerful=['See you soon!'], professional=['Goodbye.'], playful=['Off you go, then. Bye!'], calm=['Until later.'], motivational=['Go well. See you soon.']),
    'focus': dict(gentle=['I will stay quiet for {x} minutes.'], cheerful=['Focus time! Quiet for {x} minutes.'], professional=['Focus started: {x} minutes.'], playful=['My lips are sealed for {x} minutes.'], calm=['{x} minutes of quiet.'], motivational=['{x} minutes. You can do this.']),
    'feeling': dict(gentle=['I am here if you want to talk, or we can take one small step together.'], cheerful=['I am right here with you. Want to do one small thing together?'], professional=['Would it help to look at what is on your list?'], playful=['I am all ears. Well, two. Want to clear one small thing together?'], calm=['Take your time. I am here.'], motivational=['One small step is enough for now. Which one?']),
    'unknown': dict(gentle=['I am sorry, I do not understand that yet.'], cheerful=['Hmm, that one is beyond me for now!'], professional=['I do not support that yet.'], playful=['You have out-talked me. I do not know that one yet.'], calm=['I do not know that one.'], motivational=['I cannot do that yet.']),
}
CAN = 'I can set and change reminders, tell you about your day, tasks, meetings and important email, start a focus session, and wave, dance or move around the room.'


def line(key, p, seed, **k):
    opts = LINES[key][p['companion']['personality']]
    i = hashlib.sha256(f'{key}{seed}'.encode()).digest()[0] % len(opts)
    return opts[i].format(**k)


def find(items, words, kinds=('task', 'reminder')):
    """the open item that shares the most words with what was said; None if nothing or a tie"""
    w = {x for x in re.findall(r'\w+', words.lower()) if len(x) > 2 and x not in ('the', 'task', 'reminder', 'with', 'for', 'done', 'and')}
    s = sorted(((len(w & set(re.findall(r'\w+', i['title'].lower()))), i['kind'] == 'task', i) for i in items if i['kind'] in kinds and i['status'] == 'open'), key=lambda t: (t[0], t[1]), reverse=True)
    if not s or not s[0][0]:
        return None
    ties = {i['title'] for n, _, i in s if n == s[0][0]}
    return s[0][2] if len(ties) == 1 else None


def reply(I, uid, said, now):
    p, t = I.profile(uid), said.lower().strip(' .!?')
    name = I.s.q('SELECT name FROM users WHERE id=?', uid)[0]['name'].split()[0]
    tz = ZoneInfo(p['timeZone'])
    style = p['companion']['style']
    out = lambda txt, intent, **k: dict(text=txt, intent=intent, **k)  # noqa: E731
    L = lambda key, **k: line(key, p, said, name=name, **k)  # noqa: E731
    memo = I.s.get_doc(uid, 'chat') or {}
    # an answer to the question just asked
    if memo.get('options') and now - memo.get('at', 0) < 300:
        opts = memo['options']
        pick = next((o for o in opts if isinstance(o, dict) and (t == o['label'].lower() or t in o['label'].lower() or o['label'].lower().replace(':00', '').replace(' ', '') in t.replace(' ', ''))), None)
        if not pick and re.fullmatch(r'(the )?(first|second|third)( one)?', t):
            k = ('first', 'second', 'third').index(re.search(r'first|second|third', t)[0])
            pick = opts[k] if k < len(opts) and isinstance(opts[k], dict) else None
        if not pick and re.search(r'\b(morning|evening)\b', t) and len(opts) == 2 and all(isinstance(o, dict) for o in opts):
            pick = opts[0 if 'morning' in t else 1]
        I.s.delete_doc(uid, 'chat')
        if pick:
            return make(I, uid, pick['text'], L, out, now)
        if memo.get('title') and re.search(r'\d|tomorrow|today|tonight|morning|noon|evening|hour|minute|day', t) and not re.match(r'remind|what|show|how', t):
            return make(I, uid, f'{memo["title"]} {memo.get("tail", "")} {said}', L, out, now)
        if re.search(r'\b(cancel|never ?mind|forget it|no)\b', t):
            return out('All right, I left it.', 'cancel')
    if emotion.CRISIS.search(t.replace('’', "'")):
        return out('I am really glad you told me, and I am not able to give you the help you deserve here. Please talk to someone now: a person you trust, your local emergency number, or a crisis line. In India you can call Tele-MANAS on 14416; in the US or Canada, call or text 988; elsewhere, findahelpline.com lists local lines. I will stay here with you.', 'care', mood='attentive', urgent=True)
    if re.match(r"(please )?(can you |could you )?(remind me|set (a |an )?(reminder|alarm)|don'?t let me forget|add (a |an )?(reminder|task)|create (a |an )?(reminder|task)|remember to)\b", t):
        return make(I, uid, said, L, out, now)
    if re.search(r'\b(every|each|daily|weekly|monthly|hourly)\b', t) and not re.match(r"(i|i'm|i've|i'll|my|we|our|he|she|they|it|the|that|this|there|you)\b", t) and not re.match(r'(what|when|how|why|which|who|do|does|did|is|are|can i|show|list|tell|delete|remove|cancel|snooze|stop)\b', t) and re.search(r'\b(every|each) (other |\d|one|two|three|four|five|six|ten|half|minute|hour|day|week|month|year|mon|tue|wed|thu|fri|sat|sun|morning|afternoon|evening|night)|\b(daily|weekly|monthly|hourly)\b', t):
        return make(I, uid, said, L, out, now)
    if re.match(r'(hi|hello|hey|good (morning|afternoon|evening)|namaste|vanakkam)\b', t) and len(t.split()) <= 5:
        return out(L('hello'), 'greet', clip='wave', mood='happy')
    if re.search(r'\b(thanks|thank you|thx)\b', t):
        return out(L('thanks'), 'thanks', mood='happy')
    if re.match(r'(bye|goodbye|good night|see you|go away|leave me)\b', t):
        return out(L('bye'), 'bye', leave=True)
    m = re.search(r'\b(?:focus|concentrate|do not disturb|quiet)\b(?:.*?\b(\d+) ?(min|minute|hour|hr))?', t)
    if m and re.search(r'\b(stop|end|finish|cancel)\b', t):
        I.set_focus(uid, {})
        return out('Focus ended.', 'focus-end')
    if m and not t.startswith('what'):
        n = int(m[1]) * (60 if m[2] and m[2].startswith('h') else 1) if m[1] else 25
        n = min(480, max(1, n))
        I.set_focus(uid, dict(minutes=n))
        return out(L('focus', x=n), 'focus', quiet=True)
    m = re.match(r"(?:i (?:have |'ve )?(?:finished|completed|done|did)|i'm done with|mark|complete|finish)\s+(.+?)(?:\s+(?:as )?(?:done|complete|completed|finished))?$", t)
    if m:
        it = find(I.s.items(uid, 'open'), m[1])
        if not it:
            return out('Which one do you mean? I could not match that to one open item.', 'ask')
        I.act(uid, it['id'], 'complete', {})
        left = [x for x in I.today(uid)['tasks'] if x['due'] and x['due'] < I.day(uid)[1]]
        return out(L('done', x=it['title']) + ('' if left or it['kind'] != 'task' else ' That was everything for today!'), 'complete', mood='happy', event=None if it.get('recurrence') else 'milestone' if not left and it['kind'] == 'task' else 'completed')
    m = re.match(r'(?:snooze|postpone) (.+?)(?: (?:for|by) (\d+) ?(min|hour).*)?$', t)
    if m:
        it = find(I.s.items(uid, 'open'), m[1], ('reminder',))
        if not it:
            return out('Which reminder should I snooze?', 'ask')
        n = int(m[2] or 10) * (60 if m[3] == 'hour' else 1)
        I.act(uid, it['id'], 'snooze', dict(minutes=min(1440, max(1, n))))
        return out(f'"{it["title"]}" again in {n} minutes.', 'snooze')
    m = re.match(r'(?:delete|remove|cancel) (?:the |my )?(?:reminder|task)?\s*(?:to |about |for )?(.+)$', t)
    if m:
        it = find(I.s.items(uid, 'open'), m[1])
        return out(f'Shall I delete "{it["title"]}"? You can do it on the Reminders page.', 'confirm', page='Reminders') if it else out('I could not find that one.', 'ask')
    if re.search(r'\b(what time|the time|time is it)\b', t):
        return out('It is ' + datetime.fromtimestamp(now, tz).strftime('%I:%M %p').lstrip('0') + '.', 'time')
    if re.search(r"\b(what day|the date|today'?s date|which day)\b", t):
        return out('It is ' + datetime.fromtimestamp(now, tz).strftime('%A, %d %B %Y') + '.', 'date')
    if re.search(r'\b(brief|my day|today look|plan for today|summary)\b', t):
        b = I.briefing(uid)
        return out(b['text'] if style != 'brief' else ' '.join(b['lines'][:2]), 'briefing')
    if re.search(r'\b(meeting|calendar|schedule|next call)', t):
        up = I.meetings(uid, now, now + 7 * 86400)
        if not up:
            return out('There is nothing on your calendar for the next week.', 'meetings')
        f = lambda m: f'{m["title"]}, {datetime.fromtimestamp(m["start"], tz).strftime("%A %I:%M %p").replace(" 0", " ")}'  # noqa: E731
        return out('Next: ' + '; '.join(map(f, up[:1 if style == 'brief' or 'next' in t else 3])) + '.', 'meetings')
    if re.search(r'\b(e?mails?|inbox)\b', t):
        mail = I.external(uid)[1]
        return out(f'{len(mail)} important: ' + '; '.join(f'{m["from"]}, {m["subject"]}' for m in mail[:3]) + '.' if mail else 'No important email, or no email account is connected.', 'mail')
    if re.search(r'\b(tasks?|to ?do|reminders?|what.*(left|pending|need to do))\b', t):
        o = [x for x in I.s.items(uid, 'open') if x['kind'] == 'task' or (x['kind'] == 'reminder' and not x.get('taskId'))]
        return out('You have nothing open.' if not o else f'{len(o)} open: ' + ', '.join(x['title'] for x in o[:2 if style == 'brief' else 4]) + ('.' if len(o) <= 4 else ', and more.'), 'list')
    if re.search(r'\bdance\b', t):
        return out('With pleasure.', 'dance', clip='dance', seconds=7, mood='happy')
    if re.search(r'\bwave\b', t):
        return out('Hello!', 'wave', clip='wave', mood='happy')
    m = re.search(r'\b(?:go|walk|move|come)\b.*\b(window|desk|center|centre|here|bed|sofa|lounge|back)\b', t)
    if m:
        return out('On my way.', 'walk', spot=dict(here='center', centre='center', back='center').get(m[1], m[1]))
    if re.search(r'\bjoke\b', t):
        from . import smalltalk, think
        return out(think.conversation(I).pick(uid, smalltalk.JOKES, said), 'joke', mood='happy')
    if re.search(r"\b(who are you|your name|what are you)\b", t):
        return out('I am your twin. Welcome to TwinIDL.', 'who')      # every companion, feminine or masculine, introduces itself the same way
    if re.search(r'\b(how are you|how do you feel)\b', t):
        from . import smalltalk, think
        return out(think.conversation(I).pick(uid, smalltalk.LINES['her'], said), 'how', feel='happy')
    if re.search(r"\bi('?m| am| feel)\b.*\b(sad|tired|stressed|anxious|lonely|overwhelmed|worried|upset|exhausted)\b", t) and not re.search(r"\bnot (?:so |that |really )?(?:sad|tired|stressed|anxious|lonely|overwhelmed|worried|upset|exhausted)", t):
        from . import smalltalk, think
        k = smalltalk.kind(said)
        k = k if k in ('sad', 'worry', 'tired', 'vent') else 'worry'
        return out(think.conversation(I).pick(uid, smalltalk.LINES[k], said), 'feeling', feel=smalltalk.FEEL[k])
    if re.search(r"\b(help|what can you do)\b", t):
        return out(CAN, 'help')
    if re.search(r"\b(joyful|happy|great|good news)\b", t) and t.startswith(('i', "i'm")):
        return out('That is lovely to hear.', 'glad', mood='happy')
    from .parse import parse
    if not re.match(r"(i|i'm|i've|i'll|i'd|my|we|we're|our|he|she|they|it|it's|the|that|this|there|you|today|yesterday)\b", t) and re.search(r'\b(at \d|tomorrow|tonight|every (day|week|morning|\d|two)|in \d+ (min|hour))', t):
        r = parse(said, datetime.fromtimestamp(now, tz), p['timeZone'])
        if r['ok'] or r.get('partial', {}).get('title'):
            return make(I, uid, said, L, out, now)
    b = emotion.banter(said, p['companion']['personality'])
    if b:
        return out(b[0], 'banter')
    if emotion.act(said) == 'distress':
        x = emotion.LINES['distress'][len(said) % 2]
        return out(' '.join(x), 'care')
    from . import smalltalk, think
    x = smalltalk.reply(think.conversation(I), uid, said)
    if x:
        return out(x[0], 'chat', feel=smalltalk.FEEL.get(x[1], 'neutral'))
    return out(L('unknown') + (' ' + CAN if style != 'brief' else ''), 'unknown')


def make(I, uid, said, L, out, now):
    r = I.create(uid, dict(text=said[:300]))
    if not r['created']:
        I.s.put_doc(uid, 'chat', dict(options=r['options'], title=r.get('partial', {}).get('title'), at=now))
        return out(r['question'], 'clarify', options=[o if isinstance(o, str) else o['label'] for o in r['options']], mood='attentive')
    if r.get('duplicate'):
        return out(f'"{r["created"]["title"]}" is already set, every time as planned.' if r['created'].get('recurrence') else f'"{r["created"]["title"]}" is already set.', 'created', mood='happy')
    full = L('created', x=r['created']['title'], when=r['label'])
    return out(full, 'created', mood='happy', speak=f'{full.split(".")[0].split("!")[0]}{"!" if "!" in full[:24] else "."} {r["created"]["title"]}, {when_spoken(I, uid, r["created"], now)}.')


def when_spoken(I, uid, it, now):
    """the time as a person would say it; the full date is on the screen"""
    from .parse import _rec_text
    tz = ZoneInfo(I.profile(uid)['timeZone'])
    d, n = datetime.fromtimestamp(it['due'], tz), datetime.fromtimestamp(now, tz)
    clock = (d.strftime('%I:%M %p') if d.minute else d.strftime('%I %p')).lstrip('0')
    if it.get('recurrence'):
        r = it['recurrence']
        return _rec_text(r) + ('' if r['unit'] in ('min', 'hour') else f' at {clock}')
    days = (d.date() - n.date()).days
    return ('in a minute' if d.timestamp() - now < 90 else f'in {round((d.timestamp() - now) / 60)} minutes') if d.timestamp() - now < 3600 else f'at {clock}' if days == 0 else f'tomorrow at {clock}' if days == 1 else f'on {d:%A} at {clock}' if days < 7 else f'on {d.day} {d:%B}'

