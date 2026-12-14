"""The comparison of the two models the user agreed to: 50 invented messages each, sent through the same prompt the app uses. Nothing of the user is in it
(the person in it is called Sam), nothing of the user is touched, and the key is never written anywhere."""
import json
import os
import threading
import time

from . import cloud, companion

# (personality, messages): one continuous conversation, then the same few messages to every other personality
LONG = ["Morning! I barely slept, the neighbour's dog barked until three.", "Its name is Biscuit, which makes it harder to hate.", "Anyway, I finally started that watercolour class with my sister Mira.", "She's annoyingly good at it. Mine looked like a wet sock.", "You're laughing at me, aren't you?",
        "Ugh, work was awful. My manager Dev presented my whole project as his own!!", "And everybody clapped. I just sat there like an idiot.", "He didn't even look at me. Two months of work, gone.", "What was the name of the dog again?", "Haha, right. I might start barking back.",
        "I think pineapple belongs on pizza and I will die on this hill.", "You're wrong. Sweet and salty is the best thing humans ever did.", "Fine, what would you put on it then?", "That's the worst answer I've ever heard.", "I have an interview on Friday at 10. Kind of terrified.", "Mostly that I'll freeze when they ask technical stuff.",
        "Mira says I should just picture them in pyjamas.", "Do you think she'd say the same about Dev?", "Changing the subject, I watched a film about a lighthouse keeper.", "He writes letters to someone who never answers.", "I don't know why but I cried at the end.", "My grandfather used to write me letters. He died in March.", "I keep one in my wallet.", "Thanks for not saying something cheesy.",
        "Okay, enough sad stuff. Tell me something funny.", "That was terrible. Do better.", "Why do cats knead blankets?", "If you were an animal, what would you be?", "The vet wants to see Mira's cat Thursday at 4 and I'm driving them.", "Her cat hates me by the way. It's personal.",
        "Guess what! Dev got found out, the director asked who really made it!", "I told her everything. My hands were shaking.", "Who was it that stole my project, I forget his name, ha.", "So now I'm in a weirdly good mood and I bought paint.", "I'm going to paint Biscuit.", "Goodnight, I'm finally going to sleep."]
EACH = ["I burned dinner again.", "You're so bossy today."]
WAYS = ['gentle', 'cheerful', 'professional', 'calm', 'motivational']
EXTRA = ["I feel kind of invisible lately.", "Are you even real?", "I love rainy days.", "I should probably call my mum."]
STATE = dict(running=False, done=0, total=0, note='')


def run(uid, key, folder):
    if STATE['running']:
        return
    STATE.update(running=True, done=0, total=2 * (len(LONG) + len(EXTRA) + len(WAYS) * len(EACH)), note='')
    out = {m: [] for m in cloud.MODELS}
    off = set()
    plan = [('playful', [*LONG, *EXTRA])] + [(w, EACH) for w in WAYS]

    def go():
        try:
            for way, lines in plan:
                turns = {m: [] for m in cloud.MODELS}
                for said in lines:
                    for m in cloud.MODELS:
                        if m in off:
                            continue
                        for attempt in range(4):
                            p = dict(companion=dict(personality=way, style='normal'))
                            rd, t0, first = companion.Reader(said, old=[x['me'] for x in turns[m][-6:]]), time.time(), []
                            rd.tell = lambda s, e, first=first, t0=t0, **how: first.append(round((time.time() - t0) * 1000))
                            cloud.GROQ.forget_state(uid + ':trial')
                            try:
                                for piece in cloud.GROQ.stream(uid + ':trial', key, m, companion.prompt('Kannamma', 'Sam', p, said, turns[m])):
                                    rd.put(piece)
                            except cloud.Problem as e:
                                if e.kind in ('rate', 'outage', 'offline') and attempt < 3 and e.wait < 180:
                                    time.sleep(max(3, e.wait + 1))
                                    continue
                                off.add(m)
                                STATE['note'] = f'{m}: {e.kind}'
                                break
                            text = rd.end()
                            turns[m].append(dict(you=said, me=text, mood=rd.mood))
                            out[m].append(dict(way=way, you=said, me=text, mood=rd.mood, event=rd.event, token=cloud.GROQ.first, sentence=first[0] if first else None, raw=rd.raw if rd.raw.strip() != text else None))
                            STATE['done'] += 1
                            break
                    use = cloud.GROQ.usage(uid + ':trial')
                    time.sleep(5 if use.get('tokensLeft', 9999) > 2500 else 15)
        finally:
            STATE['running'] = False
            os.makedirs(folder, exist_ok=True)
            with open(os.path.join(folder, 'groq_trial.json'), 'w', encoding='utf8') as f:
                json.dump(dict(results=out, usage=cloud.GROQ.usage(uid + ':trial'), note=STATE['note']), f, indent=1, ensure_ascii=False)
    threading.Thread(target=go, daemon=True).start()
