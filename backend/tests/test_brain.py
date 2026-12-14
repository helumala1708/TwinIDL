"""The original brain on the platform's data: words, feelings, escalation, answers, and the gate in front of it."""
import hashlib
import os
import unittest

from backend.server import items as M
from backend.server.profile import PERSONALITIES
from backend.tests.test_items import T0, Base

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


class BrainT(Base):
    def setUp(self):
        super().setUp()
        self.prefs(cooldownMinutes=0, maxPerHour=12, quiet=dict(enabled=False), reactToActivity=False)

    def add(self, title='Call mother', **k):
        return self.c.post('/v1/items', dict(dict(kind='reminder', type='task', title=title, due=T0 + 60, asTask=True), **k), self.t)[1]['created']

    def ring(self, minutes=2):
        self.go(minutes)
        return [e for e in self.tick() if e['level'] >= 2]

    def answer(self, e, a):
        s, r = self.c.post('/v1/brain', dict(event=e['id'], answer=a), self.t)
        self.assertEqual(s, 200, r)
        return r

    def it(self, i):
        return next(x for x in self.c.get('/v1/items', self.t)[1]['items'] if x['id'] == i)

    def test_the_copies_are_the_originals(self):
        for line in open(os.path.join(ROOT, 'desktop', 'engine', 'MANIFEST.sha256'), encoding='utf8'):
            h, f = line.split()[0], line.split(None, 1)[1].strip().lstrip('*')
            if f.startswith('backend/'):
                self.assertEqual(hashlib.sha256(open(os.path.join(ROOT, f), 'rb').read()).hexdigest(), h, f)

    def test_a_reminder_carries_words_feeling_and_patience(self):
        self.add()
        w = self.ring()[0]['words']
        self.assertTrue(w['headline'] and 'Call mother' in w['line'])
        self.assertEqual((w['emotion'], w['ignored']['afterMs']), ('reminding', 180000))
        self.assertIn('come back later', w['ignored']['line'])
        self.assertNotIn('actions', w)                        # tasks keep the original three answers

    def test_done(self):
        i = self.add()
        r = self.answer(self.ring()[0], 'done')
        self.assertEqual(self.it(i['id'])['status'], 'done')
        self.assertEqual(len(r['lines']), 2)
        self.assertEqual(self.ring(60), [])

    def test_not_yet_comes_back_in_an_hour_and_feelings_escalate(self):
        i = self.add()
        seen = []
        e = self.ring()[0]
        for _ in range(4):
            seen.append(e['words']['emotion'])
            t = M.clock()
            self.answer(e, 'not_yet')
            self.assertAlmostEqual(self.it(i['id'])['due'], t + 3600, delta=2)
            self.assertEqual(self.ring(30), [])
            e = self.ring(31)[0]
        self.assertEqual(seen, ['reminding', 'reminding', 'sad', 'sad'])
        self.assertIn('worried', e['words']['line'])

    def test_second_not_yet_is_said_sadly(self):
        self.add()
        a = self.answer(self.ring()[0], 'not_yet')['lines'][0]['line']
        b = self.answer(self.ring(61)[0], 'not_yet')['lines'][0]['line']
        self.assertNotIn('worry', a)
        self.assertIn('worry', b)

    def test_forgot_helps_and_checks_in_half_an_hour(self):
        i = self.add(notes='see https://docs.example.com/x.')
        t = M.clock() + 120
        r = self.answer(self.ring()[0], 'forgot')
        self.assertEqual((r['lines'][0]['headline'], r['link']), ('You forgot?!', 'https://docs.example.com/x'))
        self.assertAlmostEqual(self.it(i['id'])['due'], t + 1800, delta=2)
        e = self.ring(31)[0]
        self.assertRegex(e['words']['line'], 'focus time|Peeking|How far')
        r = self.answer(e, 'done')
        self.assertTrue(r['lines'][0]['headline'])

    def test_forgot_without_a_page_does_not_claim_to_open_one(self):
        self.add()
        self.assertEqual(self.answer(self.ring()[0], 'forgot')['lines'][1]['headline'], "Let's start right now.")

    def test_silence_makes_her_concerned_not_noisy(self):
        i = self.add()
        self.answer(self.ring()[0], 'ignored')
        self.assertEqual(self.it(i['id'])['brain']['ignored'], 1)
        self.assertEqual(self.ring(60), [])
        self.assertEqual(self.ring(60), [])
        e = self.ring(61)[0]                                  # medium: the original's three hours
        self.assertEqual(e['words']['emotion'], 'concerned')
        self.assertIn('still', (e['words']['line'] + ' still') if 'checking' in e['words']['line'] else e['words']['line'])

    def test_an_answer_clears_concern(self):
        i = self.add()
        self.answer(self.ring()[0], 'ignored')
        self.answer(self.ring(181)[0], 'not_yet')
        self.assertEqual(self.it(i['id'])['brain']['ignored'], 0)

    def test_every_personality_and_tone_has_its_own_words(self):
        seen = set()
        uid = self.c.get('/v1/me', self.t)[1]['user']['id']
        for n, p in enumerate(PERSONALITIES):
            for tone in ('gentle', 'balanced', 'persistent'):
                st = self.api.state.store
                prof = st.get_doc(uid, 'profile')
                prof['companion'] = {**prof.get('companion', {}), 'personality': p}
                prof['interruption'] = {**prof.get('interruption', {}), 'tone': tone}
                st.put_doc(uid, 'profile', prof)
                it = dict(id='x', kind='task', title='Capstone slides', due=T0 + 7200, priority='high', brain=None)
                st.put_item(uid, 'x', 'task', dict(title='Capstone slides', priority='high', recurrence=None, taskId=None, type='task', notes='', timeZone='Asia/Kolkata'), T0 + 7200, 'open')
                w = self.api.state.brain.words(uid, dict(category='task', title=it['title'], itemId='x', due=T0))
                self.assertTrue(w['headline'] and w['line'] and len(w['line'].split()) <= 22)
                seen.add(w['headline'])
        self.assertGreaterEqual(len(seen), 4)

    def test_deadlines_follow_the_original_policy(self):
        self.c.post('/v1/items', dict(kind='task', title='Capstone slides', due=T0 + 30 * 3600, priority='high'), self.t)
        self.assertEqual(self.ring(60), [])                   # high: from 24 hours before
        self.assertEqual(len(self.ring(6 * 60)), 1)
        self.assertEqual(self.ring(30), [])
        self.assertEqual(len(self.ring(31)), 1)               # and every hour

    def test_medium_deadline_rings_from_six_hours_every_three(self):
        self.c.post('/v1/items', dict(kind='task', title='Essay', due=T0 + 10 * 3600, priority='medium'), self.t)
        self.assertEqual(self.ring(3 * 60), [])
        e = self.ring(61)
        self.assertEqual(len(e), 1)
        self.assertIn('Essay', e[0]['words']['line'])
        self.assertEqual(self.ring(2 * 60), [])
        self.assertEqual(len(self.ring(61)), 1)

    def test_close_or_overdue_is_sad(self):
        self.c.post('/v1/items', dict(kind='task', title='Essay', due=T0 + 3600, priority='high'), self.t)
        self.assertEqual(self.ring()[0]['words']['emotion'], 'sad')
        e = self.ring(61)[0]
        self.assertEqual(e['words']['emotion'], 'sad')

    def test_deadline_answers(self):
        x = self.c.post('/v1/items', dict(kind='task', title='Essay', due=T0 + 5 * 3600, priority='high'), self.t)[1]['created']['id']
        self.answer(self.ring()[0], 'not_yet')
        self.assertEqual(self.ring(40), [])
        e = self.ring(21)[0]
        self.answer(e, 'forgot')
        self.assertEqual(self.ring(20), [])
        e = self.ring(11)[0]
        self.answer(e, 'done')
        self.assertEqual(self.it(x)['status'], 'done')
        self.assertEqual(self.ring(120), [])

    def test_a_dismissed_deadline_stays_dismissed_until_it_is_changed(self):
        x = self.c.post('/v1/items', dict(kind='task', title='Essay', due=T0 + 3600, priority='high'), self.t)[1]['created']['id']
        e = self.ring()[0]
        self.c.post('/v1/events', dict(dismiss=e['id']), self.t)
        self.assertEqual(self.ring(61), [])
        self.assertEqual(self.ring(181), [])
        self.assertEqual(self.it(x)['status'], 'open')
        self.c.post(f'/v1/items/{x}/reschedule', dict(due=M.clock() + 3600), self.t)
        self.assertEqual(len(self.ring(2)), 1)

    def test_the_gate_stays_in_front(self):
        self.add()
        self.c.post('/v1/focus', dict(minutes=30), self.t)
        self.assertEqual(self.ring(), [])
        self.c.post('/v1/focus', {}, self.t)
        self.assertEqual(len(self.ring(1)), 1)

    def test_the_gate_limits_deadlines_too(self):
        self.prefs(maxPerHour=2, cooldownMinutes=0, quiet=dict(enabled=False))
        for n in range(6):
            self.c.post('/v1/items', dict(kind='task', title=f'T{n}', due=T0 + 3600, priority='high'), self.t)
        self.assertEqual(len(self.ring()), 2)

    def test_held_by_focus_is_not_counted_as_rung(self):
        x = self.c.post('/v1/items', dict(kind='task', title='Essay', due=T0 + 3600, priority='high'), self.t)[1]['created']['id']
        self.c.post('/v1/focus', dict(minutes=30), self.t)
        self.ring()
        self.assertFalse((self.it(x).get('brain') or {}).get('rings'))

    def test_meeting_has_its_own_answers(self):
        m = self.c.post('/v1/items', dict(kind='meeting', title='Review', due=T0 + 360, link='https://meet.google.com/abc-defg-hij'), self.t)[1]['created']['id']
        e = self.ring()[0]
        self.assertEqual([a['id'] for a in e['words']['actions']], ['join', 'snooze', 'dismiss'])
        r = self.answer(e, 'join')
        self.assertEqual(r['link'], 'https://meet.google.com/abc-defg-hij')
        self.assertEqual(self.it(m)['dismissed'], T0 + 360)

    def test_answered_on_a_page_means_handled(self):
        i = self.add()
        e = self.ring()[0]
        self.c.post(f'/v1/items/{i["id"]}/done', {}, self.t)
        self.assertIn(e['id'], self.c.post('/v1/tick', dict(idle=1), self.t)[1]['gone'])
        self.assertTrue(self.answer(e, 'done')['handled'])

    def test_water(self):
        i = self.add('Drink water', type='water', asTask=False, recurrence=dict(every=2, unit='hour'), priority='high')
        self.go(2)
        e = [x for x in self.tick()][0]
        self.assertEqual([a['id'] for a in e['words']['actions']], ['done', 'not_yet', 'dismiss'])
        self.answer(e, 'done')
        self.assertEqual(self.it(i['id'])['status'], 'open')
        self.assertGreater(self.it(i['id'])['due'], M.clock() + 6000)

    def test_isolation(self):
        self.add()
        e = self.ring()[0]
        b = self.c.post('/v1/auth/register', dict(email='b@example.com', password='correct horse 2', name='Bo'))[1]['token']
        r = self.c.post('/v1/brain', dict(event=e['id'], answer='done'), b)[1]
        self.assertTrue(r.get('handled') or r.get('lines') is not None)
        self.assertTrue(all(x['status'] == 'open' for x in self.c.get('/v1/items', self.t)[1]['items']))


del Base
if __name__ == '__main__':
    unittest.main()
