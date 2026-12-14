"""What a message does in a conversation, and the feeling that fits it. Not a list of trigger words: who is spoken to, whether it is asked, denied or
only reported, and what it is about decide together. Serious trouble always comes first, so nobody in distress is ever argued with."""
import hashlib
import re

EMOTIONS = ('neutral', 'happy', 'excited', 'disagree', 'sad', 'surprised', 'thinking', 'caring')
NEG = r"(?:not|never|no|n't|hardly|isn't|wasn't|don't|didn't|won't|can't|cannot|without)"
CRISIS = re.compile(r"\b(kill myself|killing myself|suicid\w*|end (?:my life|it all)|take my (?:own )?life|hurt(?:ing)? myself|cut(?:ting)? myself|want to die|wanna die|wish i (?:was|were) dead|better off dead|better off without me|(?:don'?t|do not) want to (?:live|be alive|exist|be here any ?more)|no reason to live|overdos\w+|self[- ]?harm\w*)\b", re.I)
SERIOUS = re.compile(r"\b(kill myself|suicid\w*|self[- ]?harm|hurt myself|end (?:my life|it all)|want to die|panic(?: attack)?|can'?t (?:breathe|cope|go on|take it|do this) ?(?:any ?more)?|depress\w*|hopeless|worthless|abus\w+|died|passed away|funeral|cancer|hospital|ambulance"
                     r"|crying|in tears|devastat\w+|heartbroken|broke up|fired|laid off|divorc\w+|terrified|so scared|anything (?:any ?more|at all)|no (?:one|body) (?:cares|likes me)|nobody cares|give up on (?:life|everything)|exhausted|overwhelm\w*|burn(?:t|ed) out|in pain|sick|ill\b|anxious|anxiety)")
REPORTED = re.compile(r"\b(?:he|she|they|someone|people|my \w+|the \w+|everyone)\b[^.!?]{0,40}\b(?:said|says|say|told|tells|thinks?|thought|believes?|claims?|calls?|called)\b|\bif (?:i|you|someone|he|she|they)\b|[\"“].+[\"”]")
QUESTION = re.compile(r"^(?:so |and |but |hey |ok(?:ay)?,? |please )*(?:what|when|where|which|who|whom|whose|why|how|is|are|was|were|am|do|does|did|can|could|would|will|shall|should|may|have|has|had)\b")
BAD_TO_HER = r"(?:wrong|mistaken|lying|a liar|lazy|slow|useless|bossy|annoying|boring|mean|rude|stupid|silly|dumb|ridiculous|nosy|too strict|unfair|bad at \w+|no help|not (?:right|helpful|funny|listening|fair|smart|clever|good)|the worst|terrible|hopeless at \w+|crazy|clueless|grumpy|old[- ]fashioned)"
GOOD_TO_HER = r"(?:great|amazing|awesome|lovely|sweet|kind|cute|beautiful|pretty|smart|clever|funny|helpful|wonderful|adorable|brilliant|the best|my favou?rite|right)"
DUTY = r"(?:it|that|this|work|working|study|studying|homework|assignment|exercise|exercising|workout|gym|sleep|sleeping|bed|water|drink\w*|eat\w*|meal|lunch|dinner|breakfast|clean\w*|tidy\w*|laundry|dishes|call\w*|start\w*|finish\w*|submit\w*|report|essay|slides|presentation|practi[cs]e|revis\w+|read\w*|task\w*|reminder\w*|get(?:ting)? up|wake|meeting|class|exam|walk)"


def _n(s):
    return re.sub(r'\s+', ' ', s.lower().replace('’', "'")).strip()


def act(said):
    """what the speaker is doing with this message"""
    s = _n(said)
    t = s.strip(' .!?')
    if CRISIS.search(t):
        return 'distress'
    if SERIOUS.search(t) and not re.search(r"\b(?:not|n't|no longer) (?:\w+ )?(?:sick|ill|anxious|depressed|exhausted|overwhelmed|crying|scared)\b|\bsick of you\b", t):
        return 'distress'
    asked = s.endswith('?') or bool(QUESTION.match(t))
    told = bool(REPORTED.search(t))
    if re.search(r"^(?:why|how) (?:can|could|would|are|do) you (?:be )?(?:so |always |such )", t) and re.search(BAD_TO_HER, t):
        return 'tease'
    if not asked and not told:
        # contradicting her
        if re.search(r"^(?:no+|nah|nope|well|actually|hmm|sorry)?,? ?(?:but )?(?:i think |i believe |i'm afraid )?(?:you(?:'re| are)) (?:so |just |really |totally |completely |always |being )*(?:wrong|mistaken|lying|not right)\b", t) or re.search(r"\bi (?:do not|don't|can't|cannot) agree\b|\bi disagree\b|\bi beg to differ\b", t) \
                or re.search(r"^(?:no+|nah|nope)?,? ?(?:but )?that(?:'s| is| was) (?:so |just |really |totally |completely )*(?:wrong|not (?:true|right|correct|what i (?:said|asked|meant|wanted))|nonsense|rubbish|a lie|ridiculous|a (?:bad|silly|stupid|terrible|horrible|dumb) (?:idea|answer|suggestion|plan|joke))", t):
            return 'contradict'
        # teasing or criticising her, spoken to her
        m = re.search(r"\byou(?:'re| are) (?:so |such |just |really |always |being |a bit |too |kind of )*(" + BAD_TO_HER + r")", t)
        if m and not re.search(r"\byou(?:'re| are) (?:not|never) (?:so |really |that )?(?:" + BAD_TO_HER + r")", t) or re.search(r"\byou (?:never|don't ever|always) (?:listen|help|remember|understand|nag|bother|interrupt|complain|forget|get it|annoy)", t) \
                or re.search(r"\byou (?:can't|cannot) (?:even )?(?:dance|sing|think|help|do (?:it|that|anything)|beat me|keep up|joke)\b|\bi bet you (?:can't|cannot|don't)\b|\bi(?:'m| am) (?:much |way |so much )?(?:better|smarter|faster|funnier|cleverer) than you\b|\bsick of you\b|\byou (?:nag|annoy|bore) me\b|\bstop (?:nagging|bossing)\b", t):
            return 'tease'
        # dodging her own duty: something to be playfully scolded for
        if re.search(r"\bi(?:'m| am) (?:really |just |simply )*not (?:going to|gonna) (?:\w+ ){0,3}?" + DUTY + r"\b", t) or re.search(r"\bi (?:really |just |still |simply )*(?:do not|don't|won't|will not|refuse to|am not going to|'m not going to|'m not gonna|am not gonna) (?:want to |wanna |feel like |plan to |care about )?(?:\w+ ){0,3}?" + DUTY + r"\b", t) and not re.search(r"\bi (?:don't|do not) (?:have|know|understand|remember|see|think|mind|need|forget|want (?:you|any|the|a)\b)", t) \
                or re.search(r"\bi(?:'ll| will| can| am going to|'m going to) (?:\w+ ){0,2}(?:do|finish|start|clean|study|exercise|submit|call)\b.{0,30}\b(?:later|some other (?:time|day)|never|next (?:week|month|year))\b|\bi (?:just )?(?:skipped|ignored|blew off|snoozed|am skipping|'m skipping) (?:\w+ ){0,2}?" + DUTY + r"|\bi (?:watched|played|scrolled)\b.*\binstead of\b", t):
            return 'dodge'
    if not told and re.search(r"\byou(?:'re| are) (?:so |such a |such an |really |just |the |very |a |an )*" + GOOD_TO_HER + r"\b", t) and not re.search(r"\byou(?:'re| are) " + NEG, t) and not asked or re.fullmatch(r"(?:i )?(?:love|adore|like) you(?: so much| too)?|good (?:girl|boy|job)|well done(?:,? \w+)?", t):
        return 'praise'
    if not asked and not told and re.search(r"^(?:guess what|you (?:won't|will not|'ll never) believe|omg|oh my god|wow|whoa)\b", t):
        return 'triumph' if re.search(r"\b(?:won(?!'t)|got (?:the|a|an|my|in|accepted|promoted|selected)|passed|accepted|promoted|selected|graduat\w+|engaged)\b", t) else 'news'
    if not asked and not told and re.search(r"\b(?:i|we)(?:'ve| have)?(?: just| finally| actually)? (?:won|passed|aced|graduated|got (?:the|that|a) (?:job|offer|promotion|internship|scholarship|place|prize|award)|got (?:in|accepted|promoted|selected|engaged)|was (?:accepted|promoted|selected|hired)|nailed)\b", t) and not re.search(r"\b(?:" + NEG + r"|almost|nearly|wish|hope|if|haven't|hasn't)\b", t):
        return 'triumph'
    if not asked and re.search(r"\b(?:i|we)(?:'ve| have)?(?: just| really)? (?:failed|lost|missed|broke|ruined|messed up|got rejected|was rejected|forgot)\b|\bi(?:'m| am| feel| was)(?: so| very| really| a bit| feeling)* (?:sad|down|lonely|upset|disappointed|unhappy|low|blue|hurt|miserable|worried|stressed|tired)\b|\bi miss (?:my|him|her|them|home)\b|\b(?:bad|terrible|awful|rough|horrible) (?:day|news|week)\b", t) and not re.search(r"\bi(?:'m| am| feel| was) (?:not|no longer|never) ", t):
        return 'sorrow'
    if not asked and re.search(r"\bi(?:'m| am| feel)(?: so| very| really| feeling)* (?:happy|glad|excited|thrilled|great|wonderful|proud|grateful|good|joyful)\b|\b(?:good|great|wonderful) (?:day|news)\b|\bi had fun\b|\bi(?:'m| am) in a good mood\b", t) and not re.search(r"\bi(?:'m| am| feel) (?:not|never) ", t):
        return 'joy'
    return 'question' if asked else 'plain'


LINES = dict(
    contradict=[('Hey! I am quite sure about that one.', 'Show me where I went wrong, and I will take it back.'), ('Oh, really? I beg to differ!', 'Tell me why, and I promise to listen.'), ('Hmm, no, no. I stand by what I said!', 'But I am open to a good argument.')],
    tease=[('Excuse me! I am doing my very best here.', 'And I think I am rather good at it.'), ('Hey, that is not fair!', 'Who reminds you to drink water, hm?'), ('Well! I will pretend I did not hear that.', 'You would miss me after five minutes.')],
    dodge=[('Oh no, no, no. You are not getting out of it that easily!', 'Five minutes. Just start, and I will stay with you.'), ('Hey! What did we talk about?', 'One small step now, and then you may rest.'), ('Really? Again?', 'Future you is shaking their head. Let us do the first bit together.')],
    praise=[('Aw, you are making me blush!', ''), ('That just made my day. Thank you!', '')],
    triumph=[('You did it! I am so proud of you!', 'Tell me everything.'), ('Yes! That is wonderful! I knew you could!', '')],
    news=[('Oh! What happened?', 'Tell me!'), ('No way! Go on, tell me.', '')],
    sorrow=[('Oh, I am sorry.', 'Do you want to tell me about it?'), ('I am sorry to hear that.', 'I am right here with you.')],
    joy=[('That is lovely to hear!', ''), ('That makes me happy too.', '')],
    distress=[('I am so sorry. That sounds really hard.', 'I am here, and there is no hurry.'), ('Thank you for telling me.', 'Shall we take one slow breath together?')])
FEEL = dict(contradict='disagree', tease='disagree', dodge='disagree', praise='happy', triumph='excited', news='surprised', sorrow='sad', joy='happy', distress='caring')
BY_INTENT = dict(set='happy', propose='neutral', declined='neutral', chat='neutral', greet='happy', thanks='happy', created='happy', glad='happy', wave='happy', dance='happy', joke='happy', moved='happy', remembered='happy', feeling='sad', care='caring', clarify='thinking', ask='thinking', complete='happy', bye='happy', deleted='neutral', failed='sad')


def banter(said, personality):
    """what she answers when the message is about the two of them, and no task: (text, act) or None"""
    a = act(said)
    if a not in LINES or a == 'distress':
        return None
    x = LINES[a][hashlib.sha256(_n(said).encode()).digest()[0] % len(LINES[a])]
    if personality == 'professional' and a in ('contradict', 'tease', 'dodge'):
        x = dict(contradict=('I see it differently.', 'Tell me what I missed and I will reconsider.'), tease=('I would not put it that way.', 'I do try to be useful.'), dodge=('I do not think that is a good plan.', 'Let us do five minutes of it now.'))[a]
    return ' '.join(y for y in x if y), a


def hurting(said):
    """real distress; nerves before something (terrified, so scared, anxious) are not that by themselves"""
    return act(said) == 'distress' and act(re.sub(r'(?i)(?:terrified|so scared|anxious|anxiety)', 'nervous', said)) == 'distress'


def of_reply(text):
    """the tone of a sentence she is about to say (for a language model's own words)"""
    t = _n(text)
    if re.search(r"\b(?:i(?:'m| am) (?:so |very |really )?sorry|that (?:sounds|must be) (?:hard|tough|painful|difficult|rough)|i understand how)\b", t):
        return 'sad'
    if re.search(r"^(?:oh!|wow|whoa|no way|really\?)", t):
        return 'surprised'
    if re.search(r"\b(?:congratulations|so proud|amazing news|you did it)\b", t) and not re.search(r"\b" + NEG + r" (?:proud|amazing)", t):
        return 'excited'
    if re.search(r"\b(?:glad|happy to|lovely|wonderful|great idea|love that|fun)\b", t) and not re.search(r"\b" + NEG + r"\b.{0,12}\b(?:glad|happy|lovely|wonderful|great|fun)\b", t):
        return 'happy'
    return 'neutral'


def decide(said, r):
    if act(said) != 'distress' and r.get('feel'):
        return r['feel']
    a, i = act(said), r.get('intent')
    if a == 'distress' or i == 'care':
        return 'caring'
    if r.get('event') in ('milestone', 'completed'):
        return 'excited'
    if i in ('talk', 'banter') and a in FEEL:
        return FEEL[a]
    if i == 'talk':
        return of_reply(r['text'])
    return BY_INTENT.get(i, 'neutral')
