"""Ordinary conversation: events are noticed, never acted on without a yes, and the talk goes on."""
import unittest
from datetime import datetime
from zoneinfo import ZoneInfo

from backend.server import convo, events, items as M, llm, think
from backend.tests.test_items import Base

IST = ZoneInfo('Asia/Kolkata')
NOW = datetime(2026, 11, 30, 10, 0, tzinfo=IST)      # a Monday


class Noticing(unittest.TestCase):
    def test_upcoming(self):
        for s, title, when in (('I have an interview on Friday.', 'Interview', '12-04'), ("I need to submit my assignment tomorrow.", 'Submit my assignment', '12-01'), ("I'm going to the airport at 6 AM.", 'Go to the airport', '12-01 06:00'), ('I have to call my professor this evening.', 'Call my professor', '11-30 18:00'),
                               ('I have an interview Friday at 10. I am really nervous.', 'Interview', '12-04 10:00'), ('My exam is tomorrow at 2', 'Exam', '12-01 14:00'), ("I've got a dentist appointment on Thursday at 4:30 pm", 'Dentist appointment', '12-03 16:30'), ("We're flying to Delhi on Saturday", 'Flying to Delhi', '12-05'),
                               ('I have a meeting with my manager tomorrow at 11', 'Meeting with my manager', '12-01 11:00'), ('The rent is due on 5 December', 'Rent', '12-05'), ("Oh, and I'm meeting Priya on Sunday at 5", 'Meeting Priya', '12-06 17:00'), ('I must finish the slides by Wednesday', 'Finish the slides', '12-02')):
            e = events.find(s, NOW, 'Asia/Kolkata')
            self.assertEqual(len(e), 1, (s, e))
            d = datetime.fromtimestamp(e[0]['due'], IST).strftime('%m-%d %H:%M')
            self.assertEqual(e[0]['title'], title)
            self.assertTrue(d.startswith(when), (s, d))

    def test_a_week_is_not_a_day(self):
        e = events.find("My mom's birthday is next week.", NOW, 'Asia/Kolkata')
        self.assertEqual((e[0]['title'], e[0]['due'], e[0]['loose']), ("Mom's birthday", None, True))

    def test_several(self):
        e = events.find('I have an exam on Thursday at 9 and I have to call the bank on Friday.', NOW, 'Asia/Kolkata')
        self.assertEqual([x['title'] for x in e], ['Exam', 'Call the bank'])

    def test_not_events(self):
        for s in ('I had an interview on Friday', 'My exam was yesterday', 'I don\'t have a meeting tomorrow', 'The meeting tomorrow is cancelled', 'Do I have a meeting tomorrow?', 'If I have an exam tomorrow I will cry', 'I love Fridays', 'I think tomorrow will be better', 'I usually have a class on Monday', 'I was going to call him at 6', 'Today was fun', 'I need to relax',
                  'My sister went to a party on Friday', 'I feel good today', 'I should sleep tonight', "I'm going crazy today", 'remind me to call mom tomorrow at 5 pm', 'What is on Friday', 'I wish I had a date tomorrow', 'I will be fine tomorrow', 'I go to the gym every Monday at 6'):
            self.assertEqual(events.find(s, NOW, 'Asia/Kolkata'), [], s)

    def test_venting(self):
        for s in ("Ugh, I'm so sick of my boss", 'My roommate never cleans and it drives me crazy', "I can't believe he did that, it's so unfair", 'I hate this stupid project so much'):
            self.assertTrue(events.vent(s), s)
        for s in ('I hate mondays', 'Is it unfair?', 'I had a nice day', 'The worst is over'):
            self.assertFalse(events.vent(s), s)

    def test_moments(self):
        ev = dict(due=datetime(2026, 12, 4, 10, 0, tzinfo=IST).timestamp(), clock=True)
        for s, w in (('an hour before', '04 09:00'), ('Yes, an hour before', '04 09:00'), ('half an hour before', '04 09:30'), ('30 minutes before please', '04 09:30'), ('the previous evening', '03 18:00'), ('the night before', '03 20:00'), ('a day before', '03 10:00'), ('two hours earlier', '04 08:00'), ('at 8', '04 08:00'), ('at 8:30 am', '04 08:30'), ('tomorrow at 9 am', '01 09:00'), ('that morning', '04 08:00'), ('the day before', '03 10:00'), ('an hour and a half', None), ('yes', None), ('I love it', None), ('Thursday evening', '03 18:00')):
            m = events.moment(s, ev, NOW, 'Asia/Kolkata')
            self.assertEqual(m and datetime.fromtimestamp(m, IST).strftime('%d %H:%M'), w, s)


class Conversation(Base):
    def setUp(self):
        super().setUp()
        M.clock = lambda: NOW.timestamp()

    def say(self, s, want=None):
        st, r = self.c.post('/v1/chat', dict(text=s), self.t)
        self.assertEqual(st, 200, r)
        if want:
            self.assertEqual(r['intent'], want, (s, r))
        return r

    def rem(self):
        return [i for i in self.c.get('/v1/items', self.t)[1]['items'] if i['kind'] == 'reminder']

    def at(self, i=0):
        return datetime.fromtimestamp(self.rem()[i]['due'], IST).strftime('%a %H:%M')

    def test_the_example(self):
        r = self.say("I have an interview Friday at 10. I'm really nervous.", 'propose')
        self.assertTrue(r['text'].endswith('?'))
        self.assertEqual((self.rem(), r['emotion']), ([], 'caring'))
        r = self.say('Yes, an hour before.', 'set')
        self.assertTrue(r['text'].startswith('Done. Friday at 9 AM.'), r['text'])
        self.assertIn('interview worries you', r['text'])
        self.assertEqual((len(self.rem()), self.at(), r['tool']['ok'], r['tool']['args']['confirmed']), (1, 'Fri 09:00', True, True))

    def test_nothing_without_a_yes(self):
        for s in ('I have an interview on Friday.', "My mom's birthday is next week.", 'I need to submit my assignment tomorrow.', "I'm going to the airport at 6 AM.", 'I have to call my professor this evening.'):
            self.c.delete('/v1/talk', self.t)
            self.say(s, 'propose')
            self.assertEqual(self.rem(), [], s)

    def test_ways_to_say_yes(self):
        for s in ('Yes', 'Sure', 'Please do', 'Remind me', 'yeah that would be great', 'ok'):
            self.c.delete('/v1/talk', self.t)
            for i in self.rem():
                self.c.delete('/v1/items/' + i['id'], self.t)
            self.say('I have an interview on Friday at 10')
            self.say(s, 'set')
            self.assertEqual(self.at(), 'Fri 09:00', s)

    def test_ways_to_say_no_and_it_is_not_offered_again(self):
        for s in ('No', 'Not necessary', "It's fine", "Don't remind me", 'nah', "I'm good, thanks"):
            self.c.delete('/v1/talk', self.t)
            self.say('I have an interview on Friday at 10')
            self.say(s, 'declined')
            r = self.say('I have an interview on Friday at 10, you know')
            self.assertNotEqual(r['intent'], 'propose', s)
            self.assertNotIn('remind', r['text'].lower())
        self.assertEqual(self.rem(), [])
        self.assertEqual(self.c.get('/v1/memory', self.t)[1]['items'], [])

    def test_previous_evening(self):
        self.say('I have an exam on Thursday at 9')
        self.say('The previous evening', 'set')
        self.assertEqual(self.at(), 'Wed 18:00')

    def test_only_asks_for_what_is_missing(self):
        self.say("My mom's birthday is next week.")
        self.assertIn('Which day', self.say('Yes please')['text'])
        self.assertEqual(self.rem(), [])
        self.say('Wednesday', 'set')
        self.assertEqual((self.at(), self.rem()[0]['title']), ('Wed 09:00', "Mom's birthday"))

    def test_a_question_is_not_an_answer(self):
        self.say('I have an exam on Thursday at 9')
        self.say('What meetings do I have today?')
        self.assertEqual(self.rem(), [])

    def test_today_asks_for_the_time(self):
        self.say('My assignment is due tonight')
        M.clock = lambda: NOW.timestamp() + 8 * 3600
        self.c.delete('/v1/talk', self.t)
        self.say('I have to submit my essay today', 'propose')
        self.assertIn('what time', self.say('yes')['text'])
        self.say('at 9 pm', 'set')
        self.assertEqual(self.at(), 'Mon 21:00')

    def test_changing_it(self):
        self.say('I have an interview on Friday at 10')
        self.say('yes', 'set')
        for s, w in (('Actually, two hours before', 'Fri 08:00'), ('Remind me earlier', 'Fri 07:30'), ('Thursday instead', 'Thu 07:30'), ('Wednesday evening instead', 'Wed 18:00'), ('make it 8 pm', None)):
            r = self.say(s, 'set')
            self.assertTrue(r['text'].startswith('Changed.'), (s, r))
            if w:
                self.assertEqual(self.at(), w, s)
        self.assertEqual(len(self.rem()), 1)

    def test_changing_the_offer(self):
        self.say('I have an interview on Friday at 10')
        r = self.say("Actually it's at 11 instead", 'propose')
        self.assertIn('11 AM', r['text'])
        self.say('yes', 'set')
        self.assertEqual(self.at(), 'Fri 10:00')

    def test_taking_it_back(self):
        self.say('I have an interview on Friday at 10')
        self.say('yes')
        self.say("Actually, don't remind me", 'declined')
        self.assertEqual(self.rem(), [])

    def test_references(self):
        self.say('I have an interview on Friday at 10')
        self.say('no')
        self.say('I had a nice lunch today')
        self.say('remind me about that interview', 'set')
        self.assertEqual(self.at(), 'Fri 09:00')
        self.assertIn('nice lunch', self.say('What was I saying?')['text'])

    def test_several_events(self):
        r = self.say('I have an exam on Thursday at 9 and I have to call the bank on Friday at 3 pm.', 'propose')
        r = self.say('yes', 'set')
        self.assertIn('call the bank', r['text'])
        self.say('yes please', 'set')
        self.assertEqual(sorted(i['title'] for i in self.rem()), ['Call the bank', 'Exam'])

    def test_changing_the_subject_is_allowed(self):
        self.say('I have an interview on Friday at 10')
        r = self.say('Did I tell you about my cat?')
        self.assertNotIn(r['intent'], ('set', 'declined'))
        self.say('She sleeps all day')
        self.say('yes, remind me', 'set')
        self.assertEqual(self.at(), 'Fri 09:00')

    def test_an_old_offer_is_not_answered_by_a_later_yes(self):
        self.say('I have an interview on Friday at 10')
        for s in ('My cat is so funny', 'She sleeps all day', 'I like her a lot', 'She eats too much', 'Anyway, it was a long day'):
            self.say(s)
        self.say('yes')
        self.assertEqual(self.rem(), [])

    def test_ranting_is_listened_to(self):
        seen = []
        for s in ("Ugh, I'm so sick of my boss", 'He yelled at me in front of everyone, it was so unfair', 'And I have a meeting with him tomorrow at 9, I hate it so much', "I can't believe I put up with this every day", 'Nobody listens and it drives me crazy'):
            r = self.say(s)
            self.assertEqual(r['emotion'], 'caring', (s, r))
            for w in ('remind', 'task', 'schedule', 'focus', 'try ', 'should', 'tip', 'list'):
                self.assertNotRegex(r['text'].lower(), r'\b' + w.strip() + r'\b', (s, r))
            seen.append(r['text'])
        self.assertEqual(len(set(seen)), 5)
        self.assertEqual(self.rem(), [])

    def test_distress_is_never_a_reminder(self):
        r = self.say('My father died and the funeral is tomorrow at 10')
        self.assertEqual((r['emotion'], self.rem()), ('caring', []))
        self.assertNotIn('remind', r['text'].lower())

    def test_a_long_chat_does_not_repeat_or_push(self):
        talk = ['Hi there', 'I just woke up', 'I had the strangest dream', 'There was a purple elephant in my kitchen', 'It was making pancakes', 'Anyway, I made coffee', 'My neighbour is playing music again', 'I kind of like it though', 'I think jazz is better in the morning', "I'm a bit tired", 'I watched a movie last night', 'It was about a lonely robot', 'I liked the ending', 'My friend Asha called me', 'She is moving to another city',
                'I will miss having her around', 'We have known each other since school', "I'm bored now", 'I was thinking about learning the guitar', 'My fingers are too short, I guess', 'Tell me a joke', 'Tell me another joke', 'Haha', 'You are funny', 'I should cook something', 'Maybe pasta', 'I love pasta', 'My mother makes the best one', 'I miss her cooking', 'Thanks for listening']
        out = [self.say(s) for s in talk]
        texts = [r['text'] for r in out]
        self.assertEqual([t for a, t in zip(texts, texts[1:]) if a == t], [])
        self.assertLessEqual(max(texts.count(t) for t in texts), 2, texts)
        for s, r in zip(talk, out):
            self.assertNotIn(r['intent'], ('propose', 'created', 'clarify', 'unknown', 'set'), (s, r))
            self.assertNotRegex(r['text'].lower(), r'remind|reminders|focus session|tasks', (s, r))
        self.assertEqual(self.rem(), [])

    def test_commands_still_work(self):
        self.say('remind me to call mom tomorrow at 5 pm', 'created')
        self.say('Drink water every 2 hours', 'created')
        self.say('Take vitamins every day at 8 AM', 'created')
        self.assertEqual(len(self.rem()), 3)
        self.assertEqual(self.say('focus for 10 minutes')['intent'], 'focus')

    def test_habits_are_not_orders(self):
        self.say('I go to the gym every Monday at 6')
        self.assertEqual(self.rem(), [])

    def test_the_tool_refuses_what_is_not_right(self):
        I = self.api.state.items
        uid = self.c.get('/v1/me', self.t)[1]['user']['id']
        ok = dict(title='Interview', due=NOW.timestamp() + 7200, timeZone='Asia/Kolkata', recurrence=None, confirmed=True)
        zone = I.profile(uid)['timeZone']
        ok['timeZone'] = zone
        for bad in (dict(confirmed=False), dict(confirmed='yes'), dict(title=''), dict(title=None), dict(due=NOW.timestamp() - 60), dict(due='tomorrow'), dict(due=True), dict(timeZone='Mars/Base'), dict(recurrence=dict(every=1, unit='day')), dict(due=9e10)):
            self.assertFalse(convo.create_reminder(I, uid, dict(ok, **bad))['ok'], bad)
        self.assertEqual(self.rem(), [])
        self.assertTrue(convo.create_reminder(I, uid, ok)['ok'])
        self.assertTrue(convo.create_reminder(I, uid, ok)['duplicate'])
        self.assertEqual(len(self.rem()), 1)

    def test_a_failed_save_is_not_called_done(self):
        I, keep = self.api.state.items, self.api.state.items.create
        self.say('I have an interview on Friday at 10')
        try:
            I.create = lambda *a, **k: (_ for _ in ()).throw(OSError())
            r = self.say('yes', 'failed')
        finally:
            I.create = keep
        self.assertNotIn('Done', r['text'])
        self.assertEqual((self.rem(), r['tool']['ok']), ([], False))

    def test_nothing_of_this_is_stored(self):
        self.say('I have an interview on Friday at 10')
        self.say('no')
        uid = self.c.get('/v1/me', self.t)[1]['user']['id']
        self.assertEqual([d for d in ('convo', 'pending', 'events') if self.api.state.store.get_doc(uid, d)], [])
        self.c.delete('/v1/talk', self.t)
        self.assertEqual(think.conversation(self.api.state.items).of(uid)['events'], [])

    def test_two_users_do_not_mix(self):
        self.say('I have an interview on Friday at 10')
        b = self.c.post('/v1/auth/register', dict(email='b@example.com', password='correct horse 2', name='Bo'))[1]['token']
        self.c.post('/v1/chat', dict(text='yes'), b)
        self.assertEqual(self.rem() + [i for i in self.c.get('/v1/items', b)[1]['items']], [])

    def test_a_model_may_talk_but_not_act(self):
        keep, seen = (llm.LOCAL.stream, llm.models), []

        def fake(model, system, turns, **k):
            seen.append(system)
            yield 'That sounds exciting. I have set a reminder for you. '
        try:
            llm.LOCAL.stream = fake
            I = self.api.state.items
            uid = self.c.get('/v1/me', self.t)[1]['user']['id']
            parts = []
            cfg = dict(provider='local', model='m')
            r = think.reply(I, uid, 'I have an interview on Friday at 10', NOW.timestamp(), cfg, tell=lambda t, e: parts.append(t))
            self.assertEqual((r['intent'], self.rem()), ('propose', []))
            self.assertTrue(r['text'].startswith('That sounds exciting.') and 'have set' not in r['text'] and parts[-1].endswith('?'), r)
            parts.clear()
            r = think.reply(I, uid, 'yes', NOW.timestamp(), cfg, tell=lambda t, e: parts.append(t))
            self.assertEqual((len(self.rem()), parts[0]), (1, 'Done. Friday at 9 AM.'))
            self.assertIn('interview', seen[-1])
        finally:
            llm.LOCAL.stream = keep[0]


del Base
if __name__ == '__main__':
    unittest.main()
