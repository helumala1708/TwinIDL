"""Listening without a language model. These are prepared lines chosen by what the user is doing (sharing, planning, letting off steam), and the app says so:
this is not a model, and it never pretends to know something it does not."""
import re

from . import emotion, events

LINES = dict(
    vent=['Ugh, that sounds really frustrating.', 'I can see why that gets to you.', 'That would get under my skin too.', 'Go on, let it out. I am listening.', 'That is a lot to put up with.', 'No wonder you are upset.', 'I hear you. That was not fair to you.', 'And you had to just stand there and take it?', 'What was the worst part of it?', 'Of course that made you angry.'],
    sad=['Oh, I am sorry.', 'That sounds heavy.', 'I am right here with you.', 'Do you want to tell me about it?', 'That must have hurt.', 'Take your time. I am listening.'],
    worry=['That sounds like a lot on your mind.', 'I understand why you would be nervous.', 'What worries you the most about it?', 'It makes sense to feel that way.', 'I am here. Tell me more.'],
    glad=['Oh, that is lovely!', 'I love hearing that!', 'You sound happy, and it suits you.', 'Tell me everything!', 'That made me smile.'],
    plan=['Ooh, that sounds nice. What are you looking forward to most?', 'I like that plan.', 'Who is going with you?', 'How did you come up with that?', 'That sounds like a good day.'],
    past=['Oh really?', 'And how was that for you?', 'What happened then?', 'Huh. Tell me more about that.', 'What did you make of it?', 'I want to hear the rest.'],
    opinion=['Hm, interesting. What makes you think so?', 'I can see that.', 'Tell me why.', 'I had not thought of it that way.', 'You have thought about this, I can tell.'],
    tired=['You have earned a rest.', 'It sounds like it was a long one.', 'Was it the day itself, or did you sleep badly?', 'Then let us take it slowly together.'],
    bored=['Then let us find some trouble. Tell me something nobody knows about you.', 'Bored, hm? What would you do today if nobody could say no?', 'Tell me the last thing that made you laugh.'],
    share=['Mm-hm, go on.', 'Tell me more.', 'And how do you feel about that?', 'I am listening.', 'Really? What is that like?', 'I like it when you tell me things.', 'How come?', 'Is that so?'],
    react=['Hm.', 'Right?', 'I know.', 'Mm-hm.', 'Fair enough.', 'Ha, okay.'],
    her=['I am a program, so I do not feel the way you do, but I like this: you, talking to me. How are you?', 'For a program, rather well. What about you, really?'],
    ask=['That is one I cannot answer on my own. With a language model switched on in Settings I could try.', 'I honestly do not know. That needs a language model, and none is running right now.'],
    think=['I would rather hear it from you. What do you think?', 'I am not sure I have an opinion on that. Which way do you lean?', 'Tell me your side first.'],
    why=['Just a feeling. Why do you ask?', 'Hm, you tell me.', 'Because I like to keep you guessing.'],
    argue=['Oh, you are on. Give me your strongest opinion.', 'Careful, I do not give up easily. What are we fighting about?'],
    unwell=['Oh no. How bad is it?', 'I am sorry you have to go through that.', 'That sounds miserable.'],
    miss=['I missed you too.', 'There you are. I was hoping you would come by.'])
JOKES = ['I tried to catch some fog earlier. I mist.', 'I would tell you a joke about time travel, but you did not like it.', 'Why did the calendar worry? Its days were numbered.', 'I used to be afraid of hurdles. I got over it.', 'What do you call a bear with no teeth? A gummy bear.', 'I am reading a book about gravity. I cannot put it down.']
ORDERS = re.compile(r"^(?:please |can you |could you |would you |will you |kannamma,? )*(?:explain|describe|teach|solve|define|recommend|suggest|open|play|send|call|search|find|book|order|buy|turn|switch|start|stop|close|sing|translate|calculate|write|read|send|email|text|download|install|print|draw|make|show|give|check|set|add|create|delete|remove)\b")


def kind(said):
    s = re.sub(r'\s+', ' ', said.lower().replace('’', "'")).strip()
    t = s.strip(' .!?')
    if re.search(r"^(?:and )?(?:how are you|how(?:'re| are) (?:you|things)|how do you feel|what about you|and you|how was your day|are you (?:ok|okay|happy|there))\b", t):
        return 'her'
    if re.search(r"\b(?:i )?miss(?:ed)? you\b", t):
        return 'miss'
    if re.search(r"\bwhat if i\b|\bwill i (?:be|ever|fail|make)\b", t):
        return 'worry'
    if re.match(r"(?:and |so )?(?:what do you think|what'?s your opinion|do you (?:think|like|agree)|don'?t you think|right)\b", t):
        return 'think'
    if re.match(r"(?:but )?(?:why|really|how come|what)$", t):
        return 'why'
    if re.match(r"(?:can|will|could) (?:you|we) (?:argue|fight|debate)\b|(?:argue|fight|debate) with me", t):
        return 'argue'
    if s.endswith('?') or emotion.QUESTION.match(t):
        return 'ask'
    if ORDERS.match(t):
        return None
    if events.vent(said):
        return 'vent'
    a = emotion.act(said)
    if re.search(r"\b(?:headache|fever|sick|unwell|hurts?|in pain|a cold)\b", t) and not re.search(r"\b(?:not|n't) ", t):
        return 'unwell'
    if a == 'sorrow':
        return 'tired' if re.search(r"\btired\b", t) and not re.search(r"\b(sad|lonely|upset|hurt)\b", t) else 'sad'
    if a in ('joy', 'triumph') or re.search(r"\b(?:can't wait|so excited|looking forward|it was (?:so )?(?:fun|great|amazing|wonderful)|i love (?!you)\w+)\b", t) and not re.search(r"\b(?:not|n't) (?:so )?(?:excited|fun)", t):
        return 'glad'
    if re.search(r"\b(?:nervous|worried|scared|afraid|stressed|anxious|not ready|freaking out)\b", t) and not re.search(r"\b(?:not|n't|never) (?:so |that |really )?(?:nervous|worried|scared|afraid|stressed)", t):
        return 'worry'
    if re.search(r"\b(?:bored|nothing to do|boring day)\b", t):
        return 'bored'
    if re.search(r"\b(?:tired|sleepy|exhaust\w+|long day|worn out|drained)\b", t):
        return 'tired'
    if len(t.split()) <= 2:
        return 'react'
    if re.search(r"\b(?:i think|i believe|i feel like|in my opinion|i guess|it seems|should|better than|favou?rite|i prefer|i (?:don't )?like)\b", t):
        return 'opinion'
    if re.search(r"\b(?:going to|gonna|planning|will|'ll|want to|thinking of|next (?:week|month|year)|tomorrow|tonight|this weekend)\b", t):
        return 'plan'
    if re.search(r"\b(?:today|yesterday|last (?:night|week)|this morning|was|were|went|had|did|met|saw|ate|watched|made|told|said|came|got|\w{3,}ed)\b", t):
        return 'past'
    return 'share'


def reply(C, uid, said):
    """a line for what the user is doing, not used lately, or None if it was an order"""
    k = kind(said)
    if k in ('past', 'share', 'opinion', 'plan') and C.of(uid).get('vented', -9) >= C.of(uid)['turn'] - 2:      # still about the same thing
        k = 'vent'
    if not k:
        return None
    if k == 'vent' and C.of(uid).get('vented', -9) >= C.of(uid)['turn'] - 2:
        return C.pick(uid, LINES['vent'][1:], said), k
    return C.pick(uid, LINES[k], said), k


FEEL = dict(unwell='caring', vent='caring', sad='sad', worry='caring', glad='happy', tired='caring', plan='happy', her='happy', miss='happy', bored='neutral')
