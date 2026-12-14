"""Repeating reminders: plans, ends, this time or the whole series, duplicates, snooze, restart, daylight saving."""
import unittest
from datetime import datetime
from zoneinfo import ZoneInfo

from backend.server import items as M
from backend.server.parse import parse
from backend.tests.test_items import T0, Base

IST = ZoneInfo('Asia/Kolkata')


class R(Base):
    def setUp(self):
        super().setUp()
        self.prefs(cooldownMinutes=0, maxPerHour=12, quiet=dict(enabled=False), reactToActivity=False)

    def add(self, rec, title='Take vitamins', due=T0 + 600, **k):
        s, r = self.c.post('/v1/items', dict(dict(kind='reminder', type='reminder', title=title, due=due, recurrence=rec), **k), self.t)
        self.assertEqual(s, 200, r)
        return r

    def it(self, i):
        return next((x for x in self.c.get('/v1/items', self.t)[1]['items'] if x['id'] == i), None)

    def do(self, i, a, **b):
        s, r = self.c.post(f'/v1/items/{i}/{a}', b, self.t)
        self.assertEqual(s, 200, r)
        return self.it(i)

    def wall(self, t):
        return datetime.fromtimestamp(t, IST)

    def test_done_moves_to_the_next_time_and_the_plan_stays(self):
        x = self.add(dict(every=1, unit='day'))['created']
        self.go(11)
        y = self.do(x['id'], 'done')
        self.assertEqual((y['status'], y['due'] - x['due']), ('open', 86400))

    def test_done_early_also_moves_on(self):
        for rec, step in ((dict(every=2, unit='hour'), 7200), (dict(every=30, unit='min'), 1800), (dict(every=1, unit='day'), 86400)):
            x = self.add(rec, title=f'T{step}')['created']
            self.assertEqual(self.do(x['id'], 'done')['due'] - x['due'], step)

    def test_skip_only_this_time(self):
        x = self.add(dict(every=2, unit='hour'))['created']
        self.go(11)
        y = self.do(x['id'], 'skip')
        self.assertEqual((y['status'], y['due'] - x['due']), ('open', 7200))

    def test_snooze_does_not_move_the_plan(self):
        x = self.add(dict(every=1, unit='day'))['created']
        self.go(11)
        self.do(x['id'], 'snooze', minutes=10)
        self.go(5)
        self.do(x['id'], 'snooze', minutes=10)
        self.go(11)
        self.assertEqual(self.do(x['id'], 'done')['due'] - x['due'], 86400)

    def test_weekdays_weekends_custom_days(self):
        for days in ([0, 1, 2, 3, 4], [5, 6], [1, 3]):
            x = self.add(dict(every=1, unit='week', days=days), title=str(days))['created']
            for _ in range(8):
                self.assertIn(self.wall(x['due']).weekday(), days)
                y = self.do(x['id'], 'skip')
                self.assertGreater(y['due'], x['due'])
                x = y

    def test_month_end(self):
        d = datetime(2027, 1, 31, 8, 0, tzinfo=IST).timestamp()
        x = self.add(dict(every=1, unit='month'), due=d)['created']
        seen = []
        for _ in range(3):
            x = self.do(x['id'], 'skip')
            seen.append(self.wall(x['due']).strftime('%m-%d %H'))
        self.assertEqual(seen, ['02-28 08', '03-31 08', '04-30 08'])

    def test_ends_after_a_number_of_times(self):
        x = self.add(dict(every=1, unit='day', count=3))['created']
        for s in ('open', 'open', 'done'):
            self.assertEqual(self.do(x['id'], 'done')['status'], s)

    def test_missed_times_count(self):
        x = self.add(dict(every=1, unit='day', count=3))['created']
        self.go(24 * 60 * 5)
        self.assertEqual(self.do(x['id'], 'done')['status'], 'done')

    def test_ends_on_a_day(self):
        x = self.add(dict(every=1, unit='day', until=T0 + 600 + 86400 + 5))['created']
        self.assertEqual(self.do(x['id'], 'done')['status'], 'open')
        self.assertEqual(self.do(x['id'], 'done')['status'], 'done')
        self.assertEqual(self.c.post('/v1/items', dict(kind='reminder', title='z', due=T0 + 600, recurrence=dict(every=1, unit='day', until=T0)), self.t)[0], 400)

    def test_edit_this_time_only(self):
        x = self.add(dict(every=1, unit='day'), priority='high')['created']
        s, one = self.c.call('PATCH', f'/v1/items/{x["id"]}', dict(scope='one', title='Vitamins with milk', due=x['due'] + 3600), self.t)
        self.assertEqual(s, 200, one)
        a = self.c.get('/v1/items', self.t)[1]['items']
        self.assertEqual(len(a), 2)
        d = next(i for i in a if i['id'] != x['id'])
        self.assertEqual((d['title'], d['due'], d['recurrence'], d['seriesId']), ('Vitamins with milk', x['due'] + 3600, None, x['id']))
        y = self.it(x['id'])
        self.assertEqual((y['title'], y['due'] - x['due']), ('Take vitamins', 86400))
        self.assertEqual(self.do(d['id'], 'done')['status'], 'done')
        self.assertEqual(self.it(x['id'])['status'], 'open')

    def test_a_refused_edit_of_one_changes_nothing(self):
        x = self.add(dict(every=1, unit='day'))['created']
        self.assertEqual(self.c.call('PATCH', f'/v1/items/{x["id"]}', dict(scope='one', title=''), self.t)[0], 400)
        self.assertEqual([i['due'] for i in self.c.get('/v1/items', self.t)[1]['items']], [x['due']])

    def test_edit_the_series(self):
        x = self.add(dict(every=1, unit='day'))['created']
        self.c.call('PATCH', f'/v1/items/{x["id"]}', dict(due=x['due'] + 3600, recurrence=dict(every=2, unit='day')), self.t)
        y = self.do(x['id'], 'done')
        self.assertEqual(y['due'] - x['due'], 2 * 86400 + 3600)

    def test_editing_the_time_of_a_snoozed_series_wins(self):
        x = self.add(dict(every=1, unit='day'))['created']
        self.go(11)
        self.do(x['id'], 'snooze', minutes=30)
        self.c.call('PATCH', f'/v1/items/{x["id"]}', dict(due=x['due'] + 7200), self.t)
        self.assertEqual(self.do(x['id'], 'done')['due'], x['due'] + 7200 + 86400)

    def test_delete_the_series(self):
        x = self.add(dict(every=1, unit='day'))['created']
        self.c.call('DELETE', f'/v1/items/{x["id"]}', None, self.t)
        self.assertIsNone(self.it(x['id']))

    def test_no_duplicates(self):
        a = self.add(dict(every=1, unit='day'))
        b = self.add(dict(every=1, unit='day'), title='take VITAMINS ')
        self.assertTrue(b['duplicate'] and a['created']['id'] == b['created']['id'])
        self.assertNotIn('duplicate', self.add(dict(every=1, unit='day'), due=T0 + 7200))
        one = self.add(None, title='Once')
        self.assertTrue(self.add(None, title='Once')['duplicate'])
        self.do(one['created']['id'], 'done')
        self.assertNotIn('duplicate', self.add(None, title='Once'))

    def test_survives_a_restart(self):
        x = self.add(dict(every=1, unit='week', days=[0, 2], count=5))['created']
        y = self.do(x['id'], 'done')
        z = self.api.state.store.get_item(self.c.get('/v1/me', self.t)[1]['user']['id'], x['id'])
        self.assertEqual((z['due'], z['recurrence'], z['occ']), (y['due'], y['recurrence'], 1))

    def test_one_alert_after_many_missed_times(self):
        self.add(dict(every=1, unit='hour'))
        self.go(60 * 9)
        self.assertEqual(len(self.tick()), 1)

    def test_she_treats_a_routine_calmly(self):
        self.add(dict(every=1, unit='day'))
        self.add(None, title='Big thing', due=T0 + 605)
        self.go(11)
        w = {e['title']: e['words'] for e in self.tick()}
        self.assertTrue(w['Take vitamins']['routine'])
        self.assertEqual([a['id'] for a in w['Take vitamins']['actions']], ['done', 'not_yet', 'forgot', 'skip'])
        self.assertNotIn('routine', w['Big thing'])

    def test_her_answers_keep_the_plan(self):
        x = self.add(dict(every=2, unit='hour'))['created']
        for a in ('done', 'skip', 'not_yet'):
            self.go(max(1, (self.it(x['id'])['due'] - M.clock()) / 60 + 1))
            e = self.tick()[0]
            before = self.it(x['id'])
            s, r = self.c.post('/v1/brain', dict(event=e['id'], answer=a), self.t)
            self.assertEqual(s, 200, r)
            y = self.it(x['id'])
            if a == 'not_yet':
                self.assertLessEqual(y['due'] - M.clock(), 3600)
                self.assertEqual(self.do(x['id'], 'done')['due'], before['due'] + 7200)
            else:
                self.assertEqual(y['due'], before['due'] + 7200)

    def test_a_routine_is_not_a_reason_to_celebrate(self):
        x = self.add(dict(every=1, unit='day'))['created']
        self.do(x['id'], 'done')
        t = self.c.get('/v1/today', self.t)[1]
        self.assertEqual((t['doneToday'], t['gladToday']), (1, 0))

    def test_the_gate_holds_routines_too(self):
        self.add(dict(every=1, unit='day'))
        self.c.post('/v1/focus', dict(minutes=60), self.t)
        self.go(11)
        self.assertEqual([e for e in self.tick() if e['level'] > 0], [])

    def test_wall_clock_through_both_clock_changes(self):
        tz = 'America/New_York'
        for start, hour, minute, n in (((2026, 3, 6), 8, 0, 4), ((2026, 10, 30), 8, 0, 4), ((2026, 3, 6), 2, 30, 4)):
            it = M.anchor(dict(due=datetime(*start, hour, minute, tzinfo=ZoneInfo(tz)).timestamp(), timeZone=tz, recurrence=dict(every=1, unit='day')))
            t, seen = it['due'], []
            for _ in range(n):
                t = M.next_due(t, it['recurrence'], tz, t)
                seen.append(datetime.fromtimestamp(t, ZoneInfo(tz)).strftime('%d %H:%M'))
            self.assertTrue(seen[-1].endswith(f'{hour:02d}:{minute:02d}'), seen)

    def test_said_in_words(self):
        now = datetime(2026, 11, 30, 8, 21, tzinfo=IST)
        for text, title, rec, at in (('Drink water every 2 hours', 'Drink water', dict(every=2, unit='hour'), '10:21'), ('Take vitamins every day at 8 AM', 'Take vitamins', dict(every=1, unit='day'), '08:00'),
                                     ('Attend class every Monday at 10 AM', 'Attend class', dict(every=1, unit='week', days=[0]), '10:00'), ('Call Mom every Sunday at 7 PM', 'Call Mom', dict(every=1, unit='week', days=[6]), '19:00'),
                                     ('Stretch every weekday at 4 pm', 'Stretch', dict(every=1, unit='week', days=[0, 1, 2, 3, 4]), '16:00'), ('Hike every weekend at 7 am', 'Hike', dict(every=1, unit='week', days=[5, 6]), '07:00'),
                                     ('Stand up every 30 minutes', 'Stand up', dict(every=30, unit='min'), '08:51'), ('Gym every Tuesday and Thursday at 6 pm', 'Gym', dict(every=1, unit='week', days=[1, 3]), '18:00'),
                                     ('Take antibiotics every day at 9 pm for 7 times', 'Take antibiotics', dict(every=1, unit='day', count=7), '21:00'), ('Water plants every week at 9 am until 20 December', 'Water plants', None, '09:00')):
            r = parse(text, now, 'Asia/Kolkata')
            self.assertTrue(r['ok'], (text, r))
            p = r['reminder']
            self.assertEqual((p['title'], datetime.fromtimestamp(p['due'], IST).strftime('%H:%M')), (title, at), text)
            if rec:
                self.assertEqual({k: p['recurrence'].get(k) for k in rec}, rec, text)
            else:
                self.assertEqual(datetime.fromtimestamp(p['recurrence']['until'], IST).strftime('%d %m'), '20 12')

    def test_said_in_the_chat(self):
        for s in ('Drink water every 2 hours', 'Take vitamins every day at 8 AM', 'Attend class every Monday at 10 AM', 'Call Mom every Sunday at 7 PM', 'Team meeting every Friday at 3 pm'):
            r = self.c.post('/v1/chat', dict(text=s), self.t)[1]
            self.assertIn('every', r['text'].lower(), (s, r))
        rows = self.c.get('/v1/items', self.t)[1]['items']
        self.assertEqual(sum(bool(i['recurrence']) for i in rows), 5)
        self.c.post('/v1/chat', dict(text='Call Mom every Sunday at 7 PM'), self.t)
        self.assertEqual(len(self.c.get('/v1/items', self.t)[1]['items']), len(rows))
        n = len(rows)
        self.c.post('/v1/chat', dict(text='what do I have every day'), self.t)
        self.assertEqual(len(self.c.get('/v1/items', self.t)[1]['items']), n)


del Base
if __name__ == '__main__':
    unittest.main()
