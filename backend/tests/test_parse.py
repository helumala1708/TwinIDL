import unittest
from datetime import datetime
from zoneinfo import ZoneInfo

from backend.server.parse import next_due, parse

TZ = 'Asia/Kolkata'
NOW = datetime(2026, 11, 25, 14, 30, tzinfo=ZoneInfo(TZ))      # a Wednesday, 2:30 PM


def p(s, now=NOW, tz=TZ):
    return parse(s, now, tz)


def at(r, tz=TZ):
    return datetime.fromtimestamp(r['reminder']['due'], ZoneInfo(tz)).strftime('%Y-%m-%d %H:%M')


class Parse(unittest.TestCase):
    def ok(self, text, title, when, rec=None, kind='task'):
        r = p(text)
        self.assertTrue(r['ok'], (text, r))
        self.assertEqual((r['reminder']['title'], at(r), r['reminder']['type']), (title, when, kind), text)
        if rec is not None:
            self.assertEqual({k: r['reminder']['recurrence'].get(k) for k in rec}, rec, text)
        else:
            self.assertIsNone(r['reminder']['recurrence'], text)

    def asks(self, text, word):
        r = p(text)
        self.assertFalse(r['ok'], (text, r))
        self.assertIn(word, r['question'].lower(), (text, r))
        for o in r['options']:
            if isinstance(o, dict):
                a = p(o['text'])
                self.assertTrue(a['ok'], (text, o, a))
                self.assertEqual(a['reminder']['title'].lower(), r['partial']['title'].lower(), (text, o))

    def test_roadmap_examples(self):
        self.ok('Remind me to call my mother at 7 PM.', 'Call my mother', '2026-11-25 19:00')
        self.asks('Remind me about my presentation tomorrow.', 'what time')
        self.ok('Remind me to drink water every two hours.', 'Drink water', '2026-11-25 16:30', dict(every=2, unit='hour'), 'water')

    def test_times(self):
        self.ok('remind me to stretch in 20 minutes', 'Stretch', '2026-11-25 14:50')
        self.ok('remind me to check the oven in half an hour', 'Check the oven', '2026-11-25 15:00')
        self.ok('in an hour remind me to leave', 'Leave', '2026-11-25 15:30')
        self.ok('remind me to leave in 2 hours and 15 minutes', 'Leave', '2026-11-25 16:45')
        self.ok('call Ravi tomorrow at 10:30 am', 'Call Ravi', '2026-11-26 10:30')
        self.ok('Submit the report on Friday at 5pm', 'Submit the report', '2026-11-27 17:00')
        self.ok('Pay rent on 1 December at 9 am', 'Pay rent', '2026-12-01 09:00')
        self.ok('Pay rent on December 1st at 9:15 a.m.', 'Pay rent', '2026-12-01 09:15')
        self.ok('Renew passport on 2027-02-03 at 18:00', 'Renew passport', '2027-02-03 18:00')
        self.ok('take medicine tonight', 'Take medicine', '2026-11-25 20:00')
        self.ok('take medicine tomorrow morning', 'Take medicine', '2026-11-26 09:00')
        self.ok('lunch with Sam tomorrow at noon', 'Lunch with Sam', '2026-11-26 12:00')
        self.ok('remind me to run at 6 tomorrow morning', 'Run', '2026-11-26 06:00')
        self.ok('remind me at 9 tonight to lock the door', 'Lock the door', '2026-11-25 21:00')
        self.ok('wake up at 6 am', 'Wake up', '2026-11-26 06:00')
        self.ok('send invoice the day after tomorrow at 3 pm', 'Send invoice', '2026-11-27 15:00')
        self.ok("Don't let me forget the team meeting tomorrow at 11 am", 'The team meeting', '2026-11-26 11:00', kind='meeting')

    def test_recurrence(self):
        self.ok('take vitamins every day at 8 am', 'Take vitamins', '2026-11-26 08:00', dict(every=1, unit='day'))
        self.ok('every morning remind me to meditate', 'Meditate', '2026-11-26 09:00', dict(every=1, unit='day'))
        self.ok('yoga every Monday and Thursday at 7 am', 'Yoga', '2026-11-26 07:00', dict(every=1, unit='week', days=[0, 3]))
        self.ok('stand up every weekday at 9:30 am', 'Stand up', '2026-11-26 09:30', dict(days=[0, 1, 2, 3, 4]), 'meeting')
        self.ok('water plants every other day at 6 pm', 'Water plants', '2026-11-25 18:00', dict(every=2, unit='day'), 'water')
        self.ok('pay the bill every month at 10 am', 'Pay the bill', '2026-11-26 10:00', dict(every=1, unit='month', day=26))
        self.ok('look away from the screen every 30 minutes', 'Look away from the screen', '2026-11-25 15:00', dict(every=30, unit='min'))
        self.ok('back up photos every Sunday at 8 pm', 'Back up photos', '2026-11-29 20:00', dict(days=[6]))

    def test_ambiguity_is_asked_about(self):
        self.asks('remind me to call mom', 'when')
        self.asks('remind me to call mom at 7', 'morning or the evening')
        self.asks('remind me to call mom tomorrow at 7', 'morning or the evening')
        self.asks('call mom tomorrow at 7:30', 'morning or the evening')
        self.asks('dentist next Friday at 4 pm', 'which day')
        self.asks('dentist on 3/4/2027 at 4 pm', 'which day')
        self.asks('take vitamins every day', 'what time')
        self.asks('call the bank today at 9 am', 'already passed')
        self.assertIn('what should', p('remind me at 7 pm')['question'].lower())
        self.assertIn('what should', p('   ')['question'].lower())
        self.assertIn('does not exist', p('x on 31 February at 9 am')['question'])
        self.assertIn('very often', p('blink every 1 minute')['question'])


    def test_you_can_pick_your_own_time(self):
        def fill(r, day, t):
            return p(r['pick']['text'].replace('{date}', day).replace('{time}', t))
        r = p('water')      # no time at all: a date and a time of your own, beside the suggestions
        self.assertEqual((r['question'], r['pick']['kind']), ('When should I remind you?', 'datetime'))
        for day, t, want in (('2026-11-27', '3:45 pm', '2026-11-27 15:45'), ('2026-11-25', '4:05 pm', '2026-11-25 16:05'), ('2026-12-31', '12:30 pm', '2026-12-31 12:30'), ('2026-11-26', '12:10 am', '2026-11-26 00:10'), ('2027-01-02', '7:00 am', '2027-01-02 07:00')):
            a = fill(r, day, t)
            self.assertTrue(a['ok'], (day, t, a))
            self.assertEqual((a['reminder']['title'], at(a), a['reminder']['recurrence']), ('Water', want, None), (day, t))
        a = fill(r, '2026-11-25', '9:00 am')      # earlier today: asked again, never moved by itself
        self.assertIn('already passed', a['question'])
        self.assertEqual(fill(a, '2026-11-25', '6:20 pm')['reminder']['due'], datetime(2026, 11, 25, 18, 20, tzinfo=ZoneInfo(TZ)).timestamp())
        r = p('remind me to pay the rent tomorrow')      # the day is known: only the time is picked
        self.assertEqual(r['pick']['kind'], 'time')
        a = fill(r, '', '7:15 am')
        self.assertEqual((a['reminder']['title'], at(a)), ('Pay the rent', '2026-11-26 07:15'))
        r = p('take vitamins every day')      # it repeats: the picked time is every day's time
        a = fill(r, '', '8:30 pm')
        self.assertEqual((a['reminder']['title'], at(a), a['reminder']['recurrence']['unit']), ('Take vitamins', '2026-11-25 20:30', 'day'))
        self.assertNotIn('pick', p('remind me to call Asha at 7 pm'))
    def test_unambiguous_today(self):
        self.ok('call mom today at 7', 'Call mom', '2026-11-25 19:00')

    def test_not_fooled(self):
        self.ok('buy 2 tickets to May festival tomorrow at 10 am', 'Buy 2 tickets to May festival', '2026-11-26 10:00')
        self.ok('read chapter 7 at 8 pm', 'Read chapter 7', '2026-11-25 20:00')
        self.ok('tell mom the sun is out in 10 minutes', 'Tell mom the sun is out', '2026-11-25 14:40')

    def test_time_zones(self):
        r = parse('call at 7 pm', NOW, 'America/New_York')
        self.assertEqual(at(r, 'America/New_York'), '2026-11-25 19:00')

    def test_junk_never_crashes(self):
        for s in ('', '?', 'at at at', 'every', 'on on', '99:99', 'at 25', 'in in in', '0/0', '31/31/99', 'every zero days', 'remind me', 'x' * 5000, '🎉🎉', 'next', 'tomorrow', 'at 7 pm', "it's 5 o'clock", 'every 0 hours', 'in 0 minutes x'):
            self.assertIn('ok', p(s), s[:40])

    def test_next_due(self):
        z = ZoneInfo('America/New_York')
        d = datetime(2026, 10, 31, 8, 0, tzinfo=z).timestamp()            # clocks go back on 1 November
        n = next_due(d, dict(every=1, unit='day'), 'America/New_York', d)
        self.assertEqual(datetime.fromtimestamp(n, z).strftime('%d %H:%M'), '01 08:00')
        self.assertEqual(n - d, 25 * 3600)
        d = datetime(2026, 1, 31, 9, 0, tzinfo=z).timestamp()
        r = dict(every=1, unit='month', day=31)
        n = next_due(d, r, 'America/New_York', d)
        self.assertEqual(datetime.fromtimestamp(n, z).strftime('%m-%d'), '02-28')
        self.assertEqual(datetime.fromtimestamp(next_due(n, r, 'America/New_York', n), z).strftime('%m-%d'), '03-31')
        d = datetime(2026, 11, 25, 9, 0, tzinfo=z).timestamp()
        n = next_due(d, dict(every=1, unit='week', days=[0, 2]), 'America/New_York', d)
        self.assertEqual(datetime.fromtimestamp(n, z).strftime('%a'), 'Mon')
        n = next_due(d, dict(every=2, unit='hour'), 'America/New_York', d + 9 * 3600)      # asleep for nine hours: one next time, not five late ones
        self.assertEqual(n - d, 10 * 3600)


if __name__ == '__main__':
    unittest.main()
