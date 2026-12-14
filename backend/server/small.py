"""Talking with a very small local model. Measured with qwen3:0.6b: a long prompt and its own long answers make it ramble, so it gets a short one, examples that fit
the moment, four earlier messages, and at most two sentences. What it says is its own; what must never be said is dropped here."""
import re

from . import emotion, events, smalltalk

ROLE = "You are {user}'s twin in TwinIDL and their close friend. If asked who you are, say: I am your twin. Welcome to TwinIDL. Never call yourself Kannamma. Your manner is {tone}. Reply like a text message between friends: one short sentence about what {user} said, then maybe one short question. Never claim to do things or set reminders."
EX = dict(
    bad=[('I dropped my phone and the screen cracked.', 'Oh no, your poor phone! Is it still usable?'), ("The bus driver shouted at me, I'm furious.", "He shouted at you? No wonder you're furious, that is awful."), ('And nobody apologised.', 'Not even a sorry? That really hurts.')],
    plain=[("I'm learning to bake bread.", 'Ooh, fresh bread smells amazing. How did the first loaf turn out?'), ('I saw a huge owl last night.', "A huge owl? Lucky you, I'd have stared at it all night!")],
    worry=[("I have a dentist appointment on Monday, I'm scared.", "Dentists make everyone nervous, you're not alone. Is it the drill that scares you?"), ('I always forget my lines on stage.', 'Going blank up there is a horrible feeling. Does it happen at the start?')],
    argue=[('No, cats are way better than dogs.', 'No way, dogs win every time! Cats just judge you all day.'), ("You're wrong, tea is horrible.", 'Excuse me? Tea is liquid comfort, and I will defend it forever!')],
    sad=[('My dog died.', "I'm so sorry. Losing him must hurt so much."), ('I feel so alone.', "I'm here with you. Do you want to tell me about it?")],
    ask=[('How far is the moon?', 'About 384,000 kilometres from Earth.'), ('Who wrote Hamlet?', 'William Shakespeare wrote Hamlet.')],
    good=[('I won the race!', "You won? That's amazing, I'm so proud of you!"), ('My painting got sold!', "Somebody bought your painting? That's wonderful!")])
CUE = dict(bad='{user} is upset. Be on their side, and give no advice.', plain='', worry='{user} is nervous. Be understanding.', argue='You disagree with {user} and tease them.', sad='{user} is hurting. Be gentle.', ask='Answer correctly and briefly. If you do not know, say so.', good='{user} is happy. Celebrate with them.')
COLD = re.compile(r"\b(glad|happy|amazing|great|wonderful|excit\w+|fun|awesome|beautiful|lucky|enjoy\w*|congrat\w*|lovely|cool|smile)\b", re.I)
ME = re.compile(r"\b(?:as an ai|language model|assistant|be (?:curious|playful|gentle|sympathetic)|text message|is there anything else|how can i help|let me know)\b", re.I)


def kind(said, recent=()):
    a, k = emotion.act(said), smalltalk.kind(said)
    if a in ('contradict', 'tease', 'dodge'):
        return 'argue'
    if re.search(r'\b(?:sick|tired) of\b', said.lower()):
        return 'bad'
    if a in ('distress', 'sorrow') or k in ('sad', 'miss'):
        return 'sad'
    if a in ('triumph', 'joy', 'news') or k == 'glad':
        return 'good'
    if events.vent(said) or k in ('vent', 'unwell', 'tired'):
        return 'bad'
    if k == 'worry':
        return 'worry'
    if k == 'argue':
        return 'argue'
    if k == 'ask':
        return 'ask'
    if recent and len(said.split()) < 9 and recent[-1].get('kind') in ('worry', 'bad', 'sad'):      # still the same subject
        return recent[-1]['kind']
    return 'plain'


def prompt(name, user, tone, said, recent, cue=''):
    last = [dict(x, kind=kind(x['you'])) for x in recent[-1:]]
    k = kind(said, last)
    system = (ROLE + ' ' + CUE[k]).format(name=name, user=user, tone=tone).strip() + (' ' + cue if cue else '')
    turns = [x for q, a in EX[k] for x in (dict(role='user', content=q), dict(role='assistant', content=a))]
    for x in last:
        turns += [dict(role='user', content=x['you'][:160]), dict(role='assistant', content=x['me'][:160])]
    return k, system, turns + [dict(role='user', content=said)]


def allowed(sentence, k, recent):
    n = re.sub(r'[^a-z ]', '', sentence.lower()).strip()
    old = [re.sub(r'[^a-z ]', '', x.lower()).strip() for r in recent[-6:] for x in re.split(r'(?<=[.!?])\s+', r['me'])] + [re.sub(r'[^a-z ]', '', x.lower()).strip() for l in EX.values() for _, a in l for x in re.split(r'(?<=[.!?])\s+', a) if len(x) > 8]
    head = ' '.join(n.split()[:3])
    return bool(n) and not any(head and x.startswith(head) for r in recent[-4:] for x in (re.sub(r'[^a-z ]', '', r['me'].lower()).strip(),)) and n not in old and not ME.search(sentence) and not (k in ('sad', 'bad', 'worry') and COLD.search(sentence)) and not re.search(r"\bremind|\b(?:ill|i will|let me|im going to|ive) (?:just )?(?:keep|note|make|take|put|write|have|let you|check|find|get|help)", n)


def tidy(s):
    s = re.sub(r'[\u2018\u2019]', "'", re.sub(r'[\u2013\u2014]', ', ', s))
    return re.sub(r'\s+', ' ', re.sub(r'[^\x20-\u024f]', ' ', s.replace('*', ''))).strip(' "')


OWN = set(re.findall(r'[a-z]{3,}', 'phone screen bus driver bread bake baking loaf oven owl dentist dentists drill lines stage cats dogs tea moon hamlet shakespeare race painting sold'))


def borrowed(sentence, said, recent):
    """words of an example that nobody used in this conversation"""
    w = lambda x: set(re.findall(r'[a-z]{3,}', x.lower()))  # noqa: E731
    return bool((w(sentence) & OWN) - w(said) - {y for r in recent[-4:] for y in w(r['you'])})


SEEN = dict(type='object', properties=dict(upcoming=dict(type='boolean'), title=dict(type='string'), when=dict(type='string')), required=['upcoming', 'title', 'when'])
SEE = 'Does the message mention an upcoming event or something the speaker must do at a future time? Answer JSON: upcoming, title, when (the exact time words from the message). Past events, opinions and questions: upcoming=false.'
