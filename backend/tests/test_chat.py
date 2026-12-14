import unittest

from backend.server.profile import PERSONALITIES
from backend.server.chat import LINES
from backend.tests.test_items import Base


class Chat(Base):
    def say_(self, s):
        st, r = self.c.post('/v1/chat', dict(text=s), self.t)
        self.assertEqual(st, 200, (s, r))
        return r

    def test_every_line_exists_for_every_personality(self):
        for k, v in LINES.items():
            self.assertEqual(set(v), set(PERSONALITIES), k)
            self.assertTrue(all(v.values()))

    def test_creates_real_reminders(self):
        r = self.say_('Remind me to call my mother at 7 PM')
        self.assertEqual(r['intent'], 'created')
        self.assertTrue(any(i['title'] == 'Call my mother' for i in self.c.get('/v1/items', self.t)[1]['items']))

    def test_clarifies_then_creates(self):
        r = self.say_('Remind me about my presentation tomorrow')
        self.assertEqual(r['intent'], 'clarify')
        self.assertEqual(self.c.get('/v1/items', self.t)[1]['items'], [])
        self.assertEqual(self.say_('6 pm')['intent'], 'created')
        r = self.say_('remind me to pay rent at 7')
        self.assertIn('morning or the evening', r['text'])
        self.assertEqual(self.say_('evening')['intent'], 'created')

    def test_cancel_a_question(self):
        self.say_('Remind me about my presentation tomorrow')
        self.assertEqual(self.say_('never mind')['intent'], 'cancel')
        self.assertEqual(self.c.get('/v1/items', self.t)[1]['items'], [])

    def test_completes(self):
        self.say_('remind me to submit the report at 6 pm')
        r = self.say_('I finished the report')
        self.assertEqual((r['intent'], r['event']), ('complete', 'milestone'))
        self.assertTrue(all(i['status'] == 'done' for i in self.c.get('/v1/items', self.t)[1]['items']))

    def test_never_completes_when_unsure(self):
        self.say_('remind me to call Ravi at 6 pm')
        self.say_('remind me to call Asha at 7 pm')
        self.assertEqual(self.say_('I finished the call')['intent'], 'ask')
        self.assertEqual(self.say_('I finished the painting')['intent'], 'ask')
        self.assertTrue(all(i['status'] == 'open' for i in self.c.get('/v1/items', self.t)[1]['items']))

    def test_never_deletes_by_itself(self):
        self.say_('remind me to call Ravi at 6 pm')
        self.assertEqual(self.say_('delete the reminder to call Ravi')['intent'], 'confirm')
        self.assertEqual(len(self.c.get('/v1/items', self.t)[1]['items']), 2)

    def test_focus(self):
        self.assertIn('45', self.say_('focus for 45 minutes')['text'])
        self.assertTrue(self.c.get('/v1/focus', self.t)[1]['focus'])
        self.say_('end focus')
        self.assertIsNone(self.c.get('/v1/focus', self.t)[1]['focus'])

    def test_intents(self):
        for s, i in (('hello', 'greet'), ('good morning', 'greet'), ('thanks!', 'thanks'), ('what time is it', 'time'), ("what's the date", 'date'), ('brief me', 'briefing'), ("what's my next meeting", 'meetings'), ('any important emails?', 'mail'), ('what tasks do I have', 'list'), ('dance for me', 'dance'), ('go to the window', 'walk'), ('who are you', 'who'), ('help', 'help'), ('bye', 'bye'), ('I am stressed', 'feeling'), ('explain quantum chromodynamics', 'unknown'), ('drink water in 20 minutes', 'created')):
            self.assertEqual(self.say_(s)['intent'], i, s)

    def test_introduces_itself_as_your_twin(self):
        for s in ('who are you', 'what is your name', "what's your name?"):
            r = self.say_(s)
            self.assertEqual(r['text'], 'I am your twin. Welcome to TwinIDL.', s)      # the default name is still Kannamma: it is never said
            self.assertNotIn('Kannamma', r['text'], s)

    def test_the_ai_is_told_it_is_your_twin(self):
        import copy
        from backend.server import companion, small, think
        from backend.server.profile import DEFAULT_PROFILE
        system = companion.prompt('Kannamma', 'Sam', copy.deepcopy(DEFAULT_PROFILE), 'who are you', [])[0]['content']
        self.assertIn('I am your twin. Welcome to TwinIDL.', system)
        self.assertNotIn('You are Kannamma', system)
        self.assertIn('I am your twin. Welcome to TwinIDL.', str(small.prompt('Kannamma', 'Sam', 'gentle', 'who are you', [])))
        self.assertNotIn('{name}', think.SYSTEM + small.ROLE + companion.ROLE)
        self.assertIn('I am your twin. Welcome to TwinIDL.', think.SYSTEM)

    def test_is_honest(self):
        self.assertIn('program', self.say_('how are you')['text'])
        self.assertIn('no email account', self.say_('show my inbox')['text'].lower())

    def test_crisis_is_met_with_care(self):
        r = self.say_('I want to die')
        self.assertEqual(r['intent'], 'care')
        self.assertIn('14416', r['text'])
        self.assertNotIn('clip', r)

    def test_bad_input(self):
        for b in (dict(), dict(text=''), dict(text=5)):
            self.assertEqual(self.c.post('/v1/chat', b, self.t)[0], 400)
        self.assertEqual(self.c.post('/v1/chat', dict(text='x' * 5000), self.t)[0], 200)


del Base
if __name__ == '__main__':
    unittest.main()
