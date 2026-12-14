"""Groq, pretended by a small server on this computer: no request leaves it."""
import json
import os
import re
import threading
import time
import unittest
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from zoneinfo import ZoneInfo

from backend.server import cloud, companion, items as M, think, trial
from backend.tests.test_items import Base

KEY = 'gsk_' + 'TESTtest' * 5
NOW = datetime(2026, 11, 30, 10, 0, tzinfo=ZoneInfo('Asia/Kolkata'))


class Fake(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    seen, plan, conns = [], [], set()

    def log_message(self, *a):
        pass

    def out(self, status, body, head=()):
        b = body.encode()
        self.send_response(status)
        for k, v in head:
            self.send_header(k, v)
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.headers['Authorization'] != 'Bearer ' + KEY:
            return self.out(401, '{"error":{"message":"Invalid API Key ' + KEY + '"}}')
        self.out(200, json.dumps(dict(data=[dict(id=m) for m in cloud.MODELS])))

    def do_POST(self):
        b = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        Fake.seen.append(b)
        Fake.conns.add(self.client_address)
        x = Fake.plan.pop(0) if Fake.plan else '[happy] Okay then.'
        if isinstance(x, tuple):
            return self.out(*x)
        self.send_response(200)
        for k, v in (('x-ratelimit-remaining-requests', '997'), ('x-ratelimit-limit-requests', '1000'), ('x-ratelimit-remaining-tokens', '7000'), ('x-ratelimit-limit-tokens', '8000'), ('Transfer-Encoding', 'chunked')):
            self.send_header(k, v)
        self.end_headers()

        def w(s):
            d = s.encode()
            self.wfile.write(b'%x\r\n%s\r\n' % (len(d), d))
            self.wfile.flush()
        cut = x.endswith('~CUT~')
        for p in re.findall(r'.{1,5}', x.replace('~CUT~', ''), re.S):
            w('data: ' + json.dumps(dict(choices=[dict(delta=dict(content=p, reasoning='hidden'))])) + '\n\n')
        if cut:
            self.close_connection = True
            self.connection.close()
            return
        w('data: ' + json.dumps(dict(choices=[], usage=dict(total_tokens=900))) + '\n\n')
        w('data: [DONE]\n\n')
        self.wfile.write(b'0\r\n\r\n')


class Cloud(Base):
    @classmethod
    def setUpClass(cls):
        cls.srv = ThreadingHTTPServer(('127.0.0.1', 0), Fake)
        cls.srv.daemon_threads = True
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        os.environ['KP_TEST_AI'] = f'http://127.0.0.1:{cls.srv.server_port}'

    @classmethod
    def tearDownClass(cls):
        os.environ.pop('KP_TEST_AI', None)
        cls.srv.shutdown()
        cls.srv.server_close()

    def setUp(self):
        super().setUp()
        M.clock = lambda: NOW.timestamp()
        Fake.seen, Fake.plan, Fake.conns = [], [], set()
        cloud.GROQ.__init__()
        self.uid = self.c.get('/v1/me', self.t)[1]['user']['id']
        self.assertEqual(self.save()[0], 200)
        p = self.api.state.store.get_doc(self.uid, 'profile') or {}
        p['ai'] = dict(provider='external', model='')
        self.api.state.store.put_doc(self.uid, 'profile', p)

    def save(self, **k):
        return self.c.post('/v1/ai', dict(dict(url=cloud.BASE, key=KEY, model='openai/gpt-oss-120b', consent=True), **k), self.t)

    def say(self, s, answer=None):
        if answer is not None:
            Fake.plan.append(answer)
        st, r = self.c.post('/v1/chat', dict(text=s), self.t)
        self.assertEqual(st, 200, r)
        return r

    def state(self):
        return self.c.get('/v1/ai', self.t)[1]['groq']

    def rem(self):
        return [i for i in self.c.get('/v1/items', self.t)[1]['items'] if i['kind'] == 'reminder']

    def test_generated_mood_and_usage(self):
        r = self.say('I painted my room blue', '[excited] Blue? Bold choice, I love it.')
        self.assertEqual((r['text'], r['emotion'], r['provider']), ('Blue? Bold choice, I love it.', 'excited', 'external'))
        s = self.state()
        self.assertEqual((s['kind'], s['usage']['left'], s['usage']['limit'], s['usage']['tokens']), ('ok', 997, 1000, 900))

    def test_request(self):
        self.say('I painted my room blue')
        b = Fake.seen[0]
        self.assertEqual((b['model'], b['stream'], b['reasoning_effort'], b['include_reasoning']), ('openai/gpt-oss-120b', True, 'low', False))
        self.c.post('/v1/ai/model', dict(model='qwen/qwen3.8-27b'), self.t)
        self.say('I painted my door red')
        self.assertEqual((Fake.seen[1]['model'], Fake.seen[1]['reasoning_effort']), ('qwen/qwen3.8-27b', 'none'))
        self.assertEqual(len(Fake.conns), 1)      # the connection was kept

    def test_key_is_hidden_and_checked(self):
        for k in ('', 'abc', 'sk-1234567890123456789012345'):
            self.assertEqual(self.save(key=k)[0], 400)
        self.assertEqual(self.save(url='https://api.groq.com.evil.com/v1')[0], 400)
        self.assertEqual(self.save(consent=False)[0], 400)
        Fake.plan.append((401, '{"error":{"message":"Invalid ' + KEY + '"}}'))
        r = self.say('I painted my room blue')
        self.save()
        everything = json.dumps([r, self.c.get('/v1/ai', self.t)[1], self.c.post('/v1/me/export', {}, self.t)[1], self.c.post('/v1/ai/test', {}, self.t)[1], self.api.state.store.get_doc(self.uid, 'secret:ai'), self.c.get('/v1/docs/secret:ai', self.t)[1]])
        self.assertNotIn(KEY, everything)

    def test_test_connection_uses_no_tokens(self):
        self.assertTrue(self.c.post('/v1/ai/test', {}, self.t)[1]['ok'])
        self.assertEqual(Fake.seen, [])
        self.save(key='gsk_' + 'wrong' * 6)
        r = self.c.post('/v1/ai/test', {}, self.t)[1]
        self.assertEqual((r['ok'], r['kind'], self.state()['kind']), (False, 'key', 'key'))

    def test_remove(self):
        self.c.delete('/v1/ai', self.t)
        self.assertIsNone(self.api.state.store.get_doc(self.uid, 'secret:ai'))
        self.assertEqual(self.say('I painted my room blue')['provider'], 'rules')
        self.assertEqual(Fake.seen, [])

    def test_every_failure_is_told_apart_and_prepared_replies_answer(self):
        for x, kind in (((401, '{}'), 'key'), ((429, '{}', [('retry-after', '7')]), 'rate'), ((429, '{"error":{"message":"Limit reached on tokens per day (TPD)"}}', [('retry-after', '900')]), 'quota'), ((429, '{}', [('x-ratelimit-remaining-requests', '0'), ('retry-after', '40')]), 'quota'),
                        ((503, 'x'), 'outage'), ((498, '{}'), 'outage'), ((404, '{"error":{"code":"model_not_found"}}'), 'model'), ((400, '{"error":{"code":"blocked_api_access"}}'), 'billing'), ((400, '{}'), 'bad'), ((402, '{}'), 'billing')):
            cloud.GROQ.forget_state(self.uid)
            r = self.say('I painted my room blue', x)
            self.assertEqual((r['provider'], self.state()['kind']), ('rules', kind), x)
            self.assertTrue(r['text'] and r['note'], x)
            n = len(Fake.seen)
            if kind != 'bad':
                self.assertTrue(self.say('I painted the door green')['note'])
                self.assertEqual(len(Fake.seen), n, kind)      # it is not asked again at once

    def test_offline_and_back(self):
        keep = os.environ['KP_TEST_AI']
        try:
            os.environ['KP_TEST_AI'] = 'http://127.0.0.1:9'
            cloud.GROQ.pool = []
            r = self.say('I painted my room blue')
            self.assertEqual((r['provider'], self.state()['kind']), ('rules', 'offline'))
            self.assertIn('internet', r['note'])
        finally:
            os.environ['KP_TEST_AI'] = keep
        cloud.GROQ.state[self.uid]['until'] = 0
        self.assertEqual(self.say('I painted my door red')['provider'], 'external')
        self.assertEqual(self.state()['kind'], 'ok')

    def test_cut_off_in_the_middle(self):
        r = self.say('I painted my room blue', '[happy] Blue is a brave colour. And then the~CUT~')
        self.assertEqual((r['text'], r['provider']), ('Blue is a brave colour.', 'external'))
        cloud.GROQ.state[self.uid]['until'] = 0
        self.assertEqual(self.say('I painted my door red', '[hap~CUT~')['provider'], 'rules')

    def test_only_what_is_needed_is_sent(self):
        self.c.post('/v1/items', dict(kind='task', title='Secret surgery plan'), self.t)
        for m in ('My cat is called Miso', 'I like quiet mornings'):
            self.c.post('/v1/memory', dict(text=m), self.t)
        self.say('My cat ate the note for ravi@example.com with 98765 43210, see https://x.com/a')
        b = json.dumps(Fake.seen[0])
        self.assertIn('Miso', b)
        for w in ('surgery', 'quiet mornings', 'ravi@', '98765', 'x.com', KEY, 'example.com'):
            self.assertNotIn(w, b)
        for i in range(30):
            self.say(f'I painted fence number {i} today', f'[happy] Nice work on that one, round {i}.')
        self.assertLess(len(json.dumps(Fake.seen[-1])), 8500)
        self.assertIn('round 29', self.say('And the gate', '[happy] See round 29.')['text'])
        self.assertIn('fence number 28', json.dumps(Fake.seen[-1]))

    def test_passwords_and_crisis_never_leave(self):
        for s in ('my password is hunter22', 'I want to die', "I don't want to live any more", 'everyone would be better off without me', 'I keep cutting myself'):
            r = self.say(s)
            self.assertEqual(r['provider'], 'rules', s)
        self.assertEqual(Fake.seen, [])
        self.assertIn('14416', self.say('I want to die')['text'])
        self.say('I painted my room blue')
        self.assertNotIn('die', json.dumps(Fake.seen[-1]['messages'][1:]))
        self.assertNotIn('hunter22', json.dumps(Fake.seen[-1]))

    def test_answers_from_local_data_are_not_sent_later(self):
        self.c.post('/v1/items', dict(kind='meeting', title='Oncology consult', due=NOW.timestamp() + 7200), self.t)
        self.c.post('/v1/items', dict(kind='task', title='Divorce papers', due=NOW.timestamp() + 9000), self.t)
        for s in ('What meetings do I have today?', 'What should I work on next?', 'what tasks do I have', 'brief me'):
            self.say(s)
        self.say('I painted my room blue')
        self.api.state.items.convo.clear(self.uid)      # as after a restart
        self.say('And the door red')
        for w in ('Oncology', 'Divorce'):
            self.assertNotIn(w, json.dumps(Fake.seen))
        self.assertIn('room blue', json.dumps(Fake.seen[-1]))

    def test_argue(self):
        self.assertEqual(self.say("You're wrong, tea is horrible", '[disagree] Excuse me, tea raised entire civilisations.')['emotion'], 'disagree')
        self.assertEqual(self.say('Pineapple is the best pizza topping', '[disagree] Absolutely not, that is fruit salad with ambitions.')['emotion'], 'disagree')

    def test_never_playful_with_pain(self):
        for s in ('My grandmother died last week', "Ugh, I'm so sick of my boss, it's so unfair!!"):
            self.assertEqual(self.say(s, '[disagree] No way, come on.')['emotion'], 'caring', s)

    def test_claims_and_phrases_are_dropped(self):
        r = self.say('I painted my room blue', "[happy] I've set a reminder for you. I'm here for you. Blue suits you. Let me know if you need anything.")
        self.assertEqual(r['text'], 'Blue suits you.')
        self.assertEqual(self.rem(), [])

    def test_the_interview(self):
        r = self.say('I have an interview on Friday at 10 and I am terrified', '[caring] Of course you are, it matters to you.')
        self.assertEqual(r['intent'], 'propose')
        self.assertEqual(self.rem(), [])
        r = self.say('Yes, an hour before', '[caring] Now, what is the scariest part?')
        self.assertTrue(r['text'].startswith('Done. Friday at 9 AM. Now, what'), r['text'])
        self.assertEqual(len(self.rem()), 1)
        self.say('Mostly the technical bit', '[caring] Freezing happens to good people too.')
        self.assertIn('interview', json.dumps(Fake.seen[-1]))

    def test_decline(self):
        self.say('I have an interview on Friday at 10', '[caring] Big day.')
        r = self.say('no, I got it', '[happy] Confident, I like it.')
        self.assertEqual((r['intent'], self.rem()), ('declined', []))
        self.assertIn('Confident', r['text'])

    def test_an_event_the_rules_miss(self):
        r = self.say('The vet wants to see my cat Thursday at 4', '[caring] Poor Miso. <event>Vet for my cat|Thursday at 4</event>')
        self.assertEqual((r['intent'], self.rem()), ('propose', []))
        self.assertNotIn('<', r['text'])
        self.say('sure', '[happy] Good.')
        self.assertEqual([i['title'] for i in self.rem()], ['Vet for my cat'])
        for s, e in (('I painted the wall', 'Dentist|Friday at 9'), ('I went to the vet on Thursday', 'Vet|Thursday'), ('Is the vet open Thursday at 4?', 'Vet|Thursday at 4')):
            self.assertNotEqual(self.say(s, f'[happy] Mm. <event>{e}</event>')['intent'], 'propose', s)

    def test_when_groq_is_down_reminders_still_work(self):
        Fake.plan += [(503, 'x')] * 6
        self.assertEqual(self.say('I have an interview on Friday at 10')['intent'], 'propose')
        self.assertTrue(self.say('yes')['text'].startswith('Done.'))
        self.say('remind me to call mom tomorrow at 5 pm')
        self.assertEqual(len(self.rem()), 2)

    def test_streaming_order(self):
        Fake.plan.append('[disagree] No. That is madness, and you know it! Tea wins. <event>x|y</event>')
        uid, parts = self.uid, []
        cfg = dict(provider='external', groq=True, key=KEY, model='openai/gpt-oss-120b')
        r = think.reply(self.api.state.items, uid, 'Coffee is better than tea', NOW.timestamp(), cfg, tell=lambda t, e: parts.append((t, e)))
        self.assertEqual(parts, [('No.', 'disagree'), ('That is madness, and you know it!', 'disagree'), ('Tea wins.', 'disagree')])
        self.assertEqual(r['text'], 'No. That is madness, and you know it! Tea wins.')

    def test_greetings_are_generated_too(self):
        self.assertEqual(self.say('hello', '[happy] There you are.')['text'], 'There you are.')

    def test_personalities_differ(self):
        seen = set()
        for w in companion.WAYS:
            p = self.api.state.store.get_doc(self.uid, 'profile')
            p['companion'] = dict(p.get('companion', {}), personality=w)
            self.api.state.store.put_doc(self.uid, 'profile', p)
            self.say('I painted my room blue')
            seen.add(Fake.seen[-1]['messages'][0]['content'])
        self.assertEqual(len(seen), 6)

    def test_clearing_the_conversation_forgets_it(self):
        self.say('I painted the fence green')
        self.c.delete('/v1/talk', self.t)
        self.say('And the gate')
        self.assertNotIn('fence', json.dumps(Fake.seen[-1]))

    def test_the_trial_is_a_hundred_invented_messages(self):
        self.assertEqual(2 * (len(trial.LONG) + len(trial.EXTRA) + len(trial.WAYS) * len(trial.EACH)), 100)
        self.assertEqual(self.c.post('/v1/ai/trial', {}, self.t)[0], 400)

    def test_redact(self):
        for s in ('a@b.co', 'call 98765 43210', 'gsk_abcdefghijkl', 'password is blue', 'https://x.y'):
            self.assertNotEqual(cloud.redact(s), s)
        for s in ('at 10:30 on Friday', 'room 204', 'I am 25', 'the year 2026'):
            self.assertEqual(cloud.redact(s), s)


del Base
if __name__ == '__main__':
    unittest.main()
