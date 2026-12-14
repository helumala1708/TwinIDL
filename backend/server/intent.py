"""What the user wants, by meaning-bearing cues instead of fixed phrases. Returns a step for think.act(), or None when it is open conversation
(which is for the language model). A question, a wish or a "not yet" is never mistaken for a finished thing."""
import re

TIME = r"(?:\b(?:at|by|around|from)? ?\d{1,2}(?::\d\d)? ?(?:am|pm|a\.m\.|p\.m\.)|\b\d{1,2}:\d\d\b|\bin (?:\d+|an?|half an?|one|two|three|five|ten|fifteen|twenty|thirty) ?(?:minutes?|mins?|hours?|days?|weeks?)?\b|\b(?:tomorrow|today|tonight|this (?:morning|afternoon|evening)|next \w+|on (?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:mon|tues|wednes|thurs|fri|satur|sun)day|every \w+|noon|midnight|at \d{1,2}))"
QUIET = r"\b(focus|focusing|concentrat\w+|studying|study|deep work|heads? down|quiet|silence|silent|peace|(?:do not|don'?t) (?:disturb|interrupt|bother)|(?:no|without|hold|mute|pause|stop) (?:my |any |the |all )?(?:interruptions?|notifications?|disturbances?|alerts?)|leave me alone)\b"
ASK = r"^(?:please |hey |ok(?:ay)?,? |so,? |kannamma,? )*"
NOTYET = r"\b(not|haven'?t|hasn'?t|didn'?t|never|still (?:need|have|must)|need to|have to|must|should|going to|gonna|will|want to|about to|yet|help me|hope|wish|if|when|once|until|unless|after|before|maybe|think|almost|nearly|half|isn'?t|aren'?t|wasn'?t|can'?t|cannot|won'?t|wonder|who|whether)\b"


def step(said):
    s = re.sub(r'\s+', ' ', said.lower().replace('’', "'")).strip()
    t = s.strip(' .!?')
    mk = lambda k, what='', when='': dict(step=k, what=what, when=when, say='')  # noqa: E731
    # remember a fact (not a reminder)
    m = re.search(r"\b(?:remember|keep in mind|note|don'?t forget)(?:,)? that (.+)$", t)
    if m and not re.search(TIME, m[1]):
        return mk('remember', said[said.lower().replace('’', "'").find(m[1]):].strip(' .!?') if m[1] in said.lower() else m[1])
    # quiet time
    if re.search(QUIET, t):
        if re.search(r"\b(over|finished|done|ended|end|stop(?: the)? focus|stop (?:being|the) (?:quiet|silen\w+)|talk to me|you can (?:talk|speak)|no longer|cancel)\b", t) and not re.search(r"\b(no|stop) (?:interruptions?|notifications?)", t):
            return mk('end_focus')
        if not re.match(r"(how|what|why|when|where|who|can't|i can(?:not|'?t)|is|are|does|did|tell me|explain|suggest|give me (?:tips|ideas|advice))\b", t) and not re.search(r"\b(tips?|advice|how (?:do|can|to)|trouble|hard to|struggl\w+|difficult)\b", t):
            return mk('focus')
    if re.search(r"\b(reading|writing|working|coding|practi[sc]ing)\b.*\bfor\b.*\b(minutes?|hours?|mins?)\b", t) and re.search(r"\b(quiet|disturb|interrupt|alone|no )", t):
        return mk('focus')
    # change what is there
    m = re.match(ASK + r"(?:can|could|would|will)? ?(?:you|we)? ?(?:please )?(?:delete|remove|cancel|get rid of|drop|scrap|clear|erase)\b (.+)$", t)
    if m:
        return mk('delete', re.sub(r"\b(the|my|reminders?|tasks?|about|to|for|please)\b", ' ', m[1]).strip())
    m = re.match(ASK + r"(?:can|could|would|will|let'?s)? ?(?:you|we)? ?(?:please )?(?:move|push|shift|postpone|reschedule|delay|change|bring forward)\b (.+?) (?:back )?(?:to|until|till|for) (.+)$", t)
    if m:
        return mk('move_reminder', m[1], m[2])
    # finished
    done = re.search(r"\b(?:i(?:'ve| have| am|'m)? ?(?:just |already |finally |now )*(?:finish(?:ed)?|complet(?:ed?)|done(?: with)?|did|sent|submitted|paid|called|bought|cleaned|wrapped up|got done with|ticked off|handed in)|(?:just )?(?:finished|completed|got done with|wrapped up)) (.+)", t) or re.search(r"^(?:the |my )?(.+?) (?:is|are|has been|got) (?:now |finally |already |all )*(?:finished|done|complete|completed|sent|submitted|paid)\b", t) or re.match(r"mark (.+?) (?:as )?(?:done|finished|complete)", t)
    if done and not re.search(NOTYET, t) and not said.strip().endswith('?'):
        return mk('complete', re.sub(r"\b(finally|already|now|today|just)\b", ' ', done[1]).strip(' ,'))
    # reminders and tasks
    prep = re.search(r"\bhelp me\b|\bhow (?:do|can|should)\b|\badvice\b|\btips?\b", t)
    m = None if prep else (
        re.match(ASK + r"(?:can|could|would|will) you (?:please )?(?:make sure|see to it) (?:that )?i (.+)$", t) or re.match(ASK + r"(?:make sure|see to it) (?:that )?i (.+)$", t)
        or re.match(ASK + r"(?:can|could|would|will)? ?(?:you)? ?(?:please )?(?:remind|nudge|ping|alert|notify|buzz|poke|tell) me (?:again )?(?:to |about |of |that |when )?(.+)$", t)
        or re.match(ASK + r"(?:i )?(?:want|would like|'d like|need) to be reminded (?:to |about |of )?(.+)$", t) or re.match(r"i (?:must not|mustn'?t|can'?t|cannot|should not|shouldn'?t) forget (?:to |about )?(.+)$", t)
        or re.match(ASK + r"(?:don'?t|do not) let me forget (?:to |about )?(.+)$", t) or re.match(ASK + r"remember to (.+)$", t)
        or re.match(ASK + r"(?:can you |could you |please )?(?:put|add|write|stick|set|create|make) (?:a |an )?(?:reminder|task|alarm)? ?(?:to |for |about )?(.+?)(?: (?:on|to|in) (?:my |the )?(?:list|to-?do(?: list)?|tasks?|reminders?))(.*)$", t)
        or re.match(ASK + r"(?:can you |could you |please )?(?:set|add|create|make) (?:a |an )(?:reminder|task|alarm) (?:to |for |about )?(.+)$", t)
        or re.match(ASK + r"(?:can|could|would|will) you (?:please )?(wake me.+)$", t) or re.match(ASK + r"(wake me.+)$", t))
    if m:
        rest = ' '.join(x for x in m.groups() if x).strip()
        if not (t.startswith(('tell me', 'can you tell me', 'could you tell me', 'please tell me')) and not re.search(TIME, rest)) and not re.match(r"(a |an )?(joke|story|something|more|who|what|why|how)\b", rest):
            times = [x[0].strip() for x in re.finditer(TIME, rest)]
            what = re.sub(TIME, ' ', rest)
            what = re.sub(r"\bwake me(?: up)?\b.*", 'wake up', re.sub(r'\s+', ' ', what)).strip(' ,.')
            what = re.sub(r"\b(?:at|on|by|for|to|from|in|around)$", '', what).strip(' ,.')
            what = re.sub(r"^(?:to|about|of|for)\s+", '', what)
            return mk('create_reminder', what, ' '.join(times))
    q = bool(re.match(r"(what|which|when|where|who|how|do|did|does|is|are|am|any|anything|have|has|show|list|tell|give|read|check|summari[sz]e|brief|can|could|may|okay|so|please|i have)\b", t))
    if re.search(r"\b(e-?mails?|mails?|inbox)\b", t) and not re.search(r"\b(send|write|compose|reply|draft|forward)\b", t) or re.search(r"\b(anyone|anybody|someone) (?:important )?(?:write|written|wrote|email\w*|mail\w*) (?:to )?me\b", t):
        return mk('email')
    if re.search(r"\b(send|compose|forward)\b.*\b(e-?mail|message|mail)\b|\bpay\b.*\b(bill|online)\b|\b(order|book|buy)\b.*\b(online|now|for me)\b", t) and not prep:
        return mk('cannot')
    if re.search(r"\b(what|where)\b.*\b(work on|tackle|start|begin|do next|do first|focus on|prioriti\w+)\b|\bmost (?:important|urgent)\b.*\b(thing|task|now|today)\b|\bwhat'?s next\b|\bwhat now\b", t) and not prep:
        return mk('next_step')
    if q and re.search(r"\b(meetings?|calls?|calendar|appointments?|schedule)\b|\b(busy|free)\b.*\b(today|tomorrow|week|afternoon|morning|monday|tuesday|wednesday|thursday|friday)\b", t) and not prep:
        return mk('meetings', '', 'tomorrow' if 'tomorrow' in t else 'week' if re.search(r'week|next|coming up', t) else 'today')
    if re.search(r"\b(overview|brief(?:ing)?|rundown|summary)\b|\bmy day (?:look|going)|\bhow (?:does|is|will) (?:my|the) day\b|\bwhat(?:'s| is) (?:happening|going on) today\b", t) and not prep:
        return mk('day')
    if q and re.search(r"\b(tasks?|to-?dos?|reminders?|on my (?:plate|list)|left to do|(?:got|have|need) to do|pending)\b", t) and not prep:
        return mk('tasks')
    if re.search(r"\bdanc(?:e|ing)\b", t) and re.search(r"^(?:please )?(?:can you |could you |will you |would you )?(?:show|do|give|dance|let|start|please)", t) and not re.search(r"\bhow (?:do|can|to) (?:i|we|learn)", t):
        return mk('dance')
    if re.match(ASK + r"(?:can you |could you )?(?:give (?:me|us) a )?wave\b", t):
        return mk('wave')
    return None
