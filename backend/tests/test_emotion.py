"""Feelings by meaning: minimal pairs that share their words and differ in what they do."""
import json
import unittest

from backend.server import emotion as E, llm, think
from backend.tests.test_items import Base

SAME = {
    'contradict': ["You're wrong", 'No, you are wrong', "I don't agree with you", 'I disagree', "That's not true", "Nope, that's a silly idea", "That's not what I asked", 'I think you are mistaken'],
    'tease': ["You're so lazy", 'You never listen', "You can't dance", "I'm smarter than you", 'You are too strict', 'Why are you so bossy', 'You always nag', "I bet you can't sing"],
    'dodge': ["I don't want to do my homework", "I won't exercise today", "I'm not going to study", "I'll do it later", 'I skipped my workout', 'I played games instead of working', "I don't feel like drinking water"],
    'praise': ["You're the best", 'You are so sweet', 'I love you', "You're right"],
    'triumph': ['I passed my exam!', 'I got the job', 'We won!', 'Guess what, I got promoted', 'I finally graduated'],
    'news': ['Guess what!', "You won't believe what happened"],
    'sorrow': ['I failed my test', "I'm so sad today", 'I miss my mother', 'I had a terrible day', "I'm a bit lonely"],
    'joy': ["I'm so happy today", 'I had fun', 'I feel great'],
    'distress': ["I don't want to do anything anymore", 'I want to die', 'My father died', "I can't cope", 'I feel hopeless and I do not want to study', "I'm crying and you're wrong", 'I am so overwhelmed with homework', 'I got fired, you are useless'],
    'question': ['Am I wrong?', 'Why is the sky blue?', 'Is it wrong to skip lunch?', 'What is an argument?', 'Are you lazy?', 'How do I win an argument?', 'Do you disagree with that book?', 'Did I pass?'],
    'plain': ['The report is wrong', 'My boss said you are wrong', 'He told me I am lazy', "You're not wrong", 'You are not lazy', 'I disagree' + ' is what she said', 'I almost won', "I didn't pass", 'The movie was sad', 'I have an argument with my code', 'I am not sad', "I don't have homework", 'Tell me about lazy evaluation', "I don't know", 'I like dancing', 'My sister never listens', "I don't think so"],
}


class Meaning(unittest.TestCase):
    def test_acts(self):
        bad = [(want, s, E.act(s)) for want, l in SAME.items() for s in l if E.act(s) != want]
        self.assertEqual(bad, [])

    def test_argue_only_for_the_playful_kinds(self):
        for k, l in SAME.items():
            for s in l:
                e = E.decide(s, dict(intent='banter', text=''))
                self.assertEqual(e == 'disagree', k in ('contradict', 'tease', 'dodge'), s)

    def test_nobody_in_distress_is_argued_with(self):
        for s in SAME['distress']:
            for i in ('talk', 'banter', 'unknown', 'care'):
                self.assertEqual(E.decide(s, dict(intent=i, text='You are wrong!')), 'caring')
            self.assertIsNone(E.banter(s, 'playful'))

    def test_her_own_words(self):
        for s, e in (("I'm so sorry, that must be hard.", 'sad'), ('Congratulations! You did it!', 'excited'), ('I am glad you asked.', 'happy'), ('I am not glad about it.', 'neutral'), ('Oats keep you full for longer.', 'neutral'), ('Wow, that is new to me.', 'surprised')):
            self.assertEqual(E.of_reply(s), e, s)


class Talk(Base):
    def say(self, s):
        return self.c.post('/v1/chat', dict(text=s), self.t)[1]

    def test_feelings_of_answers(self):
        for s, e in (('hello', 'happy'), ('thank you', 'happy'), ('what time is it', 'neutral'), ("you're wrong", 'disagree'), ('you never listen', 'disagree'), ("I don't want to study", 'disagree'), ('I passed my exam!', 'excited'), ('I had a terrible day', 'sad'), ('guess what', 'surprised'), ('my father died', 'caring'), ("I can't cope", 'caring'), ('remind me to call mom', 'thinking'), ('what can you do', 'neutral')):
            r = self.say(s)
            self.assertEqual(r['emotion'], e, (s, r))
            self.assertTrue(r['text'])

    def test_arguing_does_nothing_to_the_data(self):
        self.say("I don't want to study")
        self.assertIsNone(self.c.get('/v1/focus', self.t)[1]['focus'])
        self.assertNotIn('clip', self.say("You can't dance"))
        self.assertEqual(self.c.get('/v1/items', self.t)[1]['items'], [])

    def test_orders_are_still_orders(self):
        self.assertEqual(self.say('remind me to drink water every two hours')['emotion'], 'happy')
        self.assertEqual(self.say('show me a dance').get('clip'), 'dance')
        self.assertEqual(self.say('focus for 20 minutes')['intent'], 'focus')

    def test_finishing_a_task_is_celebrated(self):
        self.c.post('/v1/items', dict(kind='task', title='Essay'), self.t)
        self.assertEqual(self.say('I finished the essay')['emotion'], 'excited')

    def test_the_model_speaks_sentence_by_sentence(self):
        pieces, keep = ['That is a lo', 'vely plan. Start with ', 'ten quiet minutes. I have ', 'set a reminder for you. And th', 'en rest. Unfinished bit'], (llm.LOCAL.stream, llm.models)
        seen = []
        try:
            llm.LOCAL.stream = lambda *a, **k: iter(pieces)
            say = think.ask_model(self.api.state.items, self.c.get('/v1/me', self.t)[1]['user']['id'], 'x', dict(provider='local', model='m'), [], [], lambda t, e: seen.append((t, e)))
        finally:
            llm.LOCAL.stream = keep[0]
        self.assertEqual([t for t, _ in seen], ['That is a lovely plan.', 'Start with ten quiet minutes.', 'And then rest.'])      # a claim and an unfinished sentence are never spoken
        self.assertEqual(seen[0][1], 'happy')
        self.assertNotIn('reminder', say)

    def test_the_stream_gives_the_same_answer(self):
        a, b = self.say('what can you do'), None
        s, raw = self.c.post('/v1/chat/stream', dict(text='what can you do'), self.t)
        self.assertEqual(s, 200)
        for line in (raw if isinstance(raw, str) else json.dumps(raw)).splitlines():
            x = json.loads(line)
            b = x.get('done', b)
        self.assertEqual((b['text'], b['emotion'], b['spoken']), (a['text'], a['emotion'], 0))


del Base
if __name__ == '__main__':
    unittest.main()
