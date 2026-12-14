import os
import tempfile
import unittest
from datetime import datetime
from zoneinfo import ZoneInfo

from backend.server import items as M
from backend.server.app import create
from backend.tests.client import Client

T0 = datetime(2026, 11, 25, 14, 30, tzinfo=ZoneInfo('Asia/Kolkata')).timestamp()


class Base(unittest.TestCase):
    def setUp(self):
        self.now = T0
        self.old, M.clock = M.clock, lambda: self.now
        self.path = os.path.join(tempfile.mkdtemp(), 'a.db')
        self.start()
        self.t = self.c.post('/v1/auth/register', dict(email='a@example.com', password='correct horse 1', name='Ann', timeZone='Asia/Kolkata'))[1]['token']

    def start(self):
        self.api = create(self.path, 's')
        self.c = Client(self.api, 's')

    def tearDown(self):
        M.clock = self.old

    def say(self, s):
        return self.c.post('/v1/items', dict(text=s), self.t)[1]

    def do(self, iid, a, **b):
        return self.c.post(f'/v1/items/{iid}/{a}', b, self.t)

    def item(self, iid):
        return next((i for i in self.c.get('/v1/items', self.t)[1]['items'] if i['id'] == iid), None)

    def tick(self, **ctx):
        return self.c.post('/v1/tick', ctx, self.t)[1]['show']

    def go(self, minutes):
        self.now += minutes * 60

    def prefs(self, **k):
        p = self.c.get('/v1/me', self.t)[1]['profile']
        p['interruption'].update(k)
        self.c.patch('/v1/me', dict(profile=p), self.t)


class Reminders(Base):
    def test_create_edit_delete(self):
        r = self.say('call mother at 7 pm')['created']
        self.c.patch('/v1/items/' + r['id'], dict(title='Call amma', due=T0 + 99999), self.t)
        self.assertEqual((self.item(r['id'])['title'], self.item(r['id'])['due']), ('Call amma', T0 + 99999))
        self.assertEqual(self.c.delete('/v1/items/' + r['id'], self.t)[0], 200)
        self.assertIsNone(self.item(r['id']))
        self.assertEqual(self.do(r['id'], 'complete')[0], 404)

    def test_ambiguous_creates_nothing(self):
        r = self.say('remind me about my presentation tomorrow')
        self.assertIsNone(r['created'])
        self.assertTrue(r['question'] and r['options'])
        self.assertEqual(self.c.get('/v1/items', self.t)[1]['items'], [])
        self.assertTrue(self.say(r['options'][0]['text'])['created'])

    def test_dismiss_does_not_complete_the_task(self):
        r = self.say('submit the report in 10 minutes')
        self.go(11)
        self.assertEqual(self.tick()[0]['actions'], ['complete', 'snooze', 'reschedule'])
        self.do(r['created']['id'], 'dismiss')
        self.assertEqual(self.item(r['created']['id'])['status'], 'dismissed')
        self.assertEqual(self.item(r['task']['id'])['status'], 'open')

    def test_complete_finishes_task_and_reminder_both_ways(self):
        r = self.say('submit the report in 10 minutes')
        self.do(r['created']['id'], 'complete')
        self.assertEqual(self.item(r['task']['id'])['status'], 'done')
        r = self.say('email Sam in 10 minutes')
        self.do(r['task']['id'], 'complete')
        self.assertEqual(self.item(r['created']['id'])['status'], 'done')
        self.go(11)
        self.assertEqual(self.tick(), [])

    def test_snooze_and_reschedule(self):
        r = self.say('submit the report in 10 minutes')
        i = r['created']['id']
        self.go(11)
        self.assertEqual(len(self.tick()), 1)
        self.do(i, 'snooze', minutes=40)
        self.assertEqual(self.tick(), [])
        self.go(41)
        self.assertEqual(len(self.tick()), 1)
        self.assertEqual(self.do(i, 'reschedule', due=self.now - 5)[0], 400)
        self.do(i, 'reschedule', due=self.now + 86400)
        self.assertEqual(self.item(r['task']['id'])['due'], self.now + 86400)

    def test_recurring_water(self):
        r = self.say('remind me to drink water every two hours')['created']
        self.go(121)
        e = self.tick()[0]
        self.assertEqual((e['category'], e['actions'], e['level']), ('water', ['done', 'skip'], 1))
        self.do(r['id'], 'done')
        self.assertEqual(self.item(r['id'])['due'], T0 + 4 * 3600)
        self.assertEqual(self.item(r['id'])['status'], 'open')
        self.go(9 * 60)                 # away for hours: one next time, no pile
        self.do(r['id'], 'skip')
        self.assertGreater(self.item(r['id'])['due'], self.now)

    def test_recurring_snooze_keeps_the_rhythm(self):
        r = self.say('take vitamins every day at 3 pm')['created']
        base = r['due']
        self.go(31)
        self.do(r['id'], 'snooze', minutes=20)
        self.go(21)
        self.do(r['id'], 'done')
        self.assertEqual(self.item(r['id'])['due'], base + 86400)

    def test_persist_across_restart(self):
        r = self.say('call mother at 7 pm')['created']
        self.start()
        self.assertEqual(self.item(r['id'])['title'], 'Call mother')

    def test_history(self):
        r = self.say('call mother at 7 pm')['created']
        self.do(r['id'], 'complete')
        self.assertEqual([h['kind'] for h in self.c.get('/v1/history', self.t)[1]['history']], ['completed', 'created'])
        self.c.delete('/v1/history', self.t)
        self.assertEqual(self.c.get('/v1/history', self.t)[1]['history'], [])

    def test_history_can_be_switched_off(self):
        p = self.c.get('/v1/me', self.t)[1]['profile']
        p['privacy']['keepHistory'] = False
        self.c.patch('/v1/me', dict(profile=p), self.t)
        self.say('call mother at 7 pm')
        self.assertEqual(self.c.get('/v1/history', self.t)[1]['history'], [])

    def test_isolation(self):
        r = self.say('call mother at 7 pm')['created']
        b = self.c.post('/v1/auth/register', dict(email='b@example.com', password='correct horse 2', name='Bo'))[1]['token']
        self.assertEqual(self.c.get('/v1/items', b)[1]['items'], [])
        for x in (self.c.patch('/v1/items/' + r['id'], dict(title='x'), b), self.c.delete('/v1/items/' + r['id'], b), self.c.post(f'/v1/items/{r["id"]}/complete', {}, b)):
            self.assertEqual(x[0], 404)
        self.assertEqual(self.item(r['id'])['title'], 'Call mother')

    def test_meeting_links(self):
        mk = lambda link: self.c.post('/v1/items', dict(kind='meeting', title='Sync', due=T0 + 600, end=T0 + 2400, link=link), self.t)  # noqa: E731
        for bad in ('http://x.com', 'javascript:alert(1)', 'file:///c:/x', 'https://a b'):
            self.assertEqual(mk(bad)[0], 400)
        self.assertEqual(mk('https://meet.example.com/x')[0], 200)

    def test_bad_values(self):
        for b in (dict(kind='x'), dict(kind='reminder', title='a'), dict(kind='reminder', title='', due=T0), dict(kind='reminder', title='a', due='x'), dict(kind='reminder', title='a', due=T0, recurrence=dict(every=0, unit='day')), dict(kind='reminder', title='a', due=T0, recurrence=dict(every=1, unit='min'))):
            self.assertEqual(self.c.post('/v1/items', b, self.t)[0], 400, b)

    def test_today_and_briefing(self):
        self.say('submit the report today at 6 pm')
        self.c.post('/v1/items', dict(kind='meeting', title='Design review', due=T0 + 3600, end=T0 + 7200), self.t)
        t = self.c.get('/v1/today', self.t)[1]
        self.assertEqual((len(t['tasks']), len(t['meetings'])), (1, 1))
        b = self.c.get('/v1/briefing', self.t)[1]['text']
        for w in ('1 meeting left', 'Design review at 3:30 PM', '1 task due today: Submit the report'):
            self.assertIn(w, b)

    def test_focus(self):
        self.c.post('/v1/focus', dict(minutes=25), self.t)
        self.assertTrue(self.c.get('/v1/focus', self.t)[1]['focus'])
        self.go(26)
        self.assertIsNone(self.c.get('/v1/focus', self.t)[1]['focus'])


class Interruptions(Base):
    def rem(self, n, minutes=10, pr='medium'):
        return [self.c.post('/v1/items', dict(kind='reminder', title=f'r{i}', due=self.now + minutes * 60, priority=pr, type='reminder'), self.t)[1]['created'] for i in range(n)]

    def test_shown_once_never_repeated(self):
        self.rem(1)
        self.go(11)
        self.assertEqual([e['level'] for e in self.tick()], [2])
        for _ in range(50):
            self.go(7)
            self.assertEqual(self.tick(), [])

    def test_no_alert_after_dismissal(self):
        r = self.rem(1)[0]
        self.go(11)
        self.tick()
        self.do(r['id'], 'dismiss')
        self.go(300)
        self.assertEqual(self.tick(), [])
        self.assertEqual(self.c.get('/v1/today', self.t)[1]['waiting'], [])

    def test_cooldown_thirty_minutes(self):
        self.rem(3)
        self.go(11)
        self.assertEqual(len(self.tick()), 1)
        self.go(10)
        self.assertEqual(self.tick(), [])
        self.assertEqual(len(self.c.get('/v1/today', self.t)[1]['waiting']), 3)
        self.go(21)
        self.assertEqual(len(self.tick()), 1)

    def test_two_appearances_per_hour(self):
        self.prefs(cooldownMinutes=0, reactToActivity=False)
        self.rem(5)
        self.go(11)
        self.assertEqual(sorted(e['level'] for e in self.tick()), [1, 1, 1, 2, 2])

    def test_limit_never_exceeded_in_a_simulated_day(self):
        import random
        rnd = random.Random(4)
        for _ in range(120):
            self.c.post('/v1/items', dict(kind='reminder', title='x', due=T0 + rnd.randint(0, 86400), priority=rnd.choice(M.PRIORITY), type=rnd.choice(('reminder', 'water'))), self.t)
        seen, ids = [], []
        for _ in range(24 * 60):
            self.go(1)
            for e in self.tick(fullscreen=rnd.random() < .2, idle=rnd.choice((0, 0, 0, 900)), typing=rnd.random() < .4):
                ids.append(e['id'])
                if e['level'] >= 2:
                    seen.append(self.now)
        self.assertEqual(len(ids), len(set(ids)))
        for t in seen:
            self.assertLessEqual(sum(t - 3600 < x <= t for x in seen), 2)
        self.assertGreater(len(ids), 10)

    def test_held_then_delivered(self):
        for ctx in (dict(fullscreen=True), dict(presenting=True), dict(locked=True), dict(idle=900)):
            with self.subTest(ctx):
                self.go(90)
                self.rem(1)
                self.go(11)
                self.assertEqual(self.tick(**ctx), [])
                w = self.c.get('/v1/today', self.t)[1]['waiting']
                self.assertTrue(any(x['hold'] for x in w), w)
                self.assertEqual(len(self.tick()), 1)

    def test_focus_silences_everything_unauthorised(self):
        self.rem(1, pr='urgent')
        self.c.post('/v1/focus', dict(minutes=60), self.t)
        self.go(11)
        self.assertEqual(self.tick(), [])
        self.prefs(urgentAuthorized=True)
        self.assertEqual([e['level'] for e in self.tick()], [3])

    def test_after_focus_held_items_come_one_at_a_time(self):
        self.rem(4)
        self.c.post('/v1/focus', dict(minutes=30), self.t)
        self.go(31)
        self.assertEqual(len(self.tick()), 1)

    def test_quiet_hours(self):
        self.prefs(quiet=dict(enabled=True, start='14:00', end='16:00'))
        self.rem(1)
        self.go(11)
        self.assertEqual(self.tick(), [])
        self.go(90)
        self.assertEqual(len(self.tick()), 1)

    def test_meeting_five_minutes_before_with_join(self):
        self.c.post('/v1/items', dict(kind='meeting', title='Sync', due=T0 + 1800, end=T0 + 3600, link='https://meet.example.com/x'), self.t)
        self.go(24)
        self.assertEqual(self.tick(), [])
        self.go(1.1)
        e = self.tick()[0]
        self.assertEqual((e['category'], e['actions'], e['level']), ('meeting', ['join', 'snooze', 'dismiss'], 2))
        self.go(2)
        self.assertEqual(self.tick(), [])

    def test_meeting_ignores_routine_cooldown_but_not_focus(self):
        self.rem(1, minutes=1)
        self.c.post('/v1/items', dict(kind='meeting', title='Sync', due=T0 + 600, end=T0 + 3600), self.t)
        self.go(2)
        self.assertEqual(len(self.tick()), 1)
        self.go(4)
        self.assertEqual([e['category'] for e in self.tick()], ['meeting'])

    def test_meeting_snooze(self):
        m = self.c.post('/v1/items', dict(kind='meeting', title='Sync', due=T0 + 600, end=T0 + 3600), self.t)[1]['created']
        self.go(6)
        self.assertEqual(len(self.tick()), 1)
        self.do(m['id'], 'snooze', minutes=3)
        self.assertEqual(self.tick(), [])
        self.go(3.1)
        self.assertEqual(len(self.tick()), 1)

    def test_during_a_meeting_only_meetings(self):
        self.c.post('/v1/items', dict(kind='meeting', title='Sync', due=T0 + 60, end=T0 + 3600), self.t)
        self.rem(1)
        self.go(11)
        self.assertEqual([e['category'] for e in self.tick()], ['meeting'])
        self.go(60)
        self.assertEqual([e['category'] for e in self.tick()], ['reminder'])

    def test_typing_makes_it_subtle(self):
        self.rem(1)
        self.go(11)
        self.assertEqual([e['level'] for e in self.tick(typing=True)], [1])

    def test_stale_is_only_listed(self):
        self.rem(1)
        self.go(60 * 14)
        self.assertEqual(self.tick(), [])

    def test_restart_does_not_repeat(self):
        self.rem(1)
        self.go(11)
        self.assertEqual(len(self.tick()), 1)
        self.start()
        self.assertEqual(self.tick(), [])


if __name__ == '__main__':
    unittest.main()
