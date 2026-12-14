"""The whole connection flow against a local stand-in for Google and Microsoft: no real account and no network."""
import base64
import hashlib
import http.server
import json
import os
import threading
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request

from backend.server import connect as C
from backend.tests.test_items import T0, Base


class Fake(http.server.BaseHTTPRequestHandler):
    log, codes, issued, broken = [], {}, {}, False

    def do_POST(self):
        q = {a: b[0] for a, b in urllib.parse.parse_qs(self.rfile.read(int(self.headers['Content-Length'])).decode()).items()}
        Fake.log.append(('POST', self.path, q))
        if self.path.endswith('/token') and q.get('grant_type') == 'authorization_code':
            ch = Fake.codes.get(q['code'])
            if not ch or base64.urlsafe_b64encode(hashlib.sha256(q['code_verifier'].encode()).digest()).rstrip(b'=').decode() != ch:
                return self.out(400, {})
            return self.out(200, dict(access_token='ACCESS-ONE', refresh_token='REFRESH-SECRET', expires_in=3600))
        if self.path.endswith('/token'):
            return self.out(200, dict(access_token='ACCESS-TWO', expires_in=3600)) if q.get('refresh_token') == 'REFRESH-SECRET' else self.out(400, {})
        self.out(200, {})

    def do_GET(self):
        Fake.log.append(('GET', self.path, self.headers.get('Authorization')))
        if Fake.broken:
            return self.out(Fake.broken, {})
        if not (self.headers.get('Authorization') or '').startswith('Bearer ACCESS-'):
            return self.out(401, {})
        p = self.path
        iso = lambda t: time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(t))  # noqa: E731
        if 'userinfo' in p:
            return self.out(200, dict(email='me@gmail.com'))
        if p.endswith('/v1.0/me'):
            return self.out(200, dict(mail='me@outlook.com'))
        if '/calendar/v3' in p:
            return self.out(200, dict(items=[dict(id='1', summary='Planning', start=dict(dateTime=iso(T0 + 600)), end=dict(dateTime=iso(T0 + 2400)), hangoutLink='https://meet.google.com/abc-defg-hij'), dict(id='2', summary='Cancelled', status='cancelled', start=dict(dateTime=iso(T0)), end=dict(dateTime=iso(T0))), dict(id='3', summary='Holiday', start=dict(date='2026-11-25'), end=dict(date='2026-11-26')), dict(id='4', summary='Bad link', start=dict(dateTime=iso(T0 + 9000)), end=dict(dateTime=iso(T0 + 9600)), location='javascript:alert(1) https://evil.example/x')]))
        if 'messages?' in p and 'gmail' in p:
            return self.out(200, dict(messages=[dict(id='a'), dict(id='b')]))
        if '/messages/a' in p:
            return self.out(200, dict(internalDate=str(int((T0 - 600) * 1000)), labelIds=['UNREAD', 'INBOX'], snippet='Hi. The deck is attached. Please review the budget slide by Friday. Thanks', payload=dict(headers=[dict(name='From', value='"Priya N" <priya@example.com>'), dict(name='Subject', value='Budget deck')])))
        if '/messages/b' in p:
            return self.out(200, dict(internalDate=str(int((T0 - 60) * 1000)), labelIds=['UNREAD'], snippet='Deals deals. Unsubscribe here', payload=dict(headers=[dict(name='From', value='newsletter@shop.example'), dict(name='Subject', value='Please review our offers')])))
        if 'calendarView' in p:
            return self.out(200, dict(value=[dict(id='x', subject='Client call', start=dict(dateTime=iso(T0 + 1200)[:-1] + '.0000000'), end=dict(dateTime=iso(T0 + 3000)[:-1] + '.0000000'), onlineMeeting=dict(joinUrl='https://teams.microsoft.com/l/meetup-join/19%3ameeting/0'))]))
        if 'mailFolders' in p:
            return self.out(200, dict(value=[dict(id='y', subject='Contract', **{'from': dict(emailAddress=dict(name='Sam', address='sam@example.com'))}, receivedDateTime=iso(T0 - 100), bodyPreview='Could you sign the contract today?', isRead=False, webLink='https://outlook.live.com/x')]))
        self.out(404, {})

    def out(self, s, d):
        b = json.dumps(d).encode()
        self.send_response(s)
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def log_message(self, *a):
        pass


class Connect(Base):
    def setUp(self):
        self.srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Fake)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        u = f'http://127.0.0.1:{self.srv.server_address[1]}'
        self.saved = {k: dict(v) for k, v in C.PROVIDERS.items()}
        C.PROVIDERS['google'].update(token=u + '/g/token', revoke=u + '/g/revoke', api=u, gmail=u)
        C.PROVIDERS['microsoft'].update(token=u + '/m/token', api=u)
        Fake.log, Fake.codes, Fake.broken = [], {}, False
        self.env = {k: os.environ.get(k) for k in ('KANNAMMA_GOOGLE_CLIENT_ID', 'KANNAMMA_MICROSOFT_CLIENT_ID')}
        for k in self.env:
            os.environ[k] = 'client-x'
        super().setUp()

    def tearDown(self):
        for k, v in self.saved.items():
            C.PROVIDERS[k].clear()
            C.PROVIDERS[k].update(v)
        for k, v in self.env.items():
            os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)
        self.srv.shutdown()
        self.srv.server_close()
        super().tearDown()

    def begin(self, k='google', t=None):
        s, r = self.c.post(f'/v1/connections/{k}/start', {}, t or self.t)
        self.assertEqual(s, 200, r)
        return {a: b[0] for a, b in urllib.parse.parse_qs(urllib.parse.urlparse(r['url']).query).items()}

    def test_redirect_hosts(self):
        self.assertTrue(self.begin('google')['redirect_uri'].startswith('http://127.0.0.1:'))
        self.assertRegex(self.begin('microsoft')['redirect_uri'], r'^http://localhost:\d+/callback$')

    def back(self, q, **over):
        Fake.codes['CODE'] = q['code_challenge']
        return urllib.request.urlopen(q['redirect_uri'] + '?' + urllib.parse.urlencode(dict(dict(state=q['state'], code='CODE'), **over))).read().decode()

    def connect(self, k='google'):
        q = self.begin(k)
        self.assertIn('Connected', self.back(q))
        return q

    def conn(self, k='google'):
        return next(c for c in self.c.get('/v1/connections', self.t)[1]['connections'] if c['id'] == k)

    def files(self):
        d = os.path.dirname(self.path)
        out = b''
        for f in os.listdir(d):
            with open(os.path.join(d, f), 'rb') as h:
                out += h.read()
        return out

    def test_not_set_up_is_said_plainly(self):
        for k in self.env:
            os.environ.pop(k)
        s, r = self.c.post('/v1/connections/google/start', {}, self.t)
        if 'google' not in C.config():
            self.assertEqual(s, 409)
            self.assertFalse(self.conn()['configured'] or self.conn()['connected'])
        self.assertEqual(self.c.get('/v1/mail', self.t)[1]['mail'], [])

    def test_only_read_permissions_are_asked_for(self):
        for k in ('google', 'microsoft'):
            s = self.begin(k)['scope'].lower()
            for word in ('send', 'modify', 'readwrite', 'compose', 'mail.google.com/', 'full'):
                self.assertNotIn(word, s)

    def test_flow_uses_pkce_state_and_loopback(self):
        q = self.begin()
        self.assertEqual(q['code_challenge_method'], 'S256')
        self.assertTrue(q['redirect_uri'].startswith('http://127.0.0.1:'))
        with self.assertRaises(urllib.error.HTTPError):
            self.back(q, state='forged')
        self.assertFalse(self.conn()['connected'])
        self.assertIn('Connected', self.back(q))
        c = self.conn()
        self.assertEqual((c['connected'], c['account'], sorted(c['scopes'])), (True, 'me@gmail.com', ['calendar', 'mail']))

    def test_declining(self):
        q = self.begin()
        u = q['redirect_uri'] + '?' + urllib.parse.urlencode(dict(state=q['state'], error='access_denied'))
        self.assertIn('Nothing was connected', urllib.request.urlopen(u).read().decode())
        self.assertFalse(self.conn()['connected'])

    def test_wrong_verifier_fails(self):
        q = self.begin()
        Fake.codes['CODE'] = 'somebody-elses-challenge'
        self.assertIn('Nothing was connected', urllib.request.urlopen(q['redirect_uri'] + '?' + urllib.parse.urlencode(dict(state=q['state'], code='CODE'))).read().decode())

    def test_tokens_are_never_stored_in_the_clear_or_exported(self):
        self.connect()
        raw = self.files()
        for s in (b'REFRESH-SECRET', b'ACCESS-ONE'):
            self.assertNotIn(s, raw)
        out = json.dumps(self.c.post('/v1/me/export', {}, self.t)[1])
        self.assertNotIn('REFRESH', out)
        self.assertNotIn('secret:', out)
        self.assertEqual(self.c.get('/v1/docs/secret:google', self.t)[0], 404)

    def test_calendar_and_mail(self):
        self.connect()
        self.connect('microsoft')
        ev = {e['title']: e for e in self.c.get('/v1/events', self.t)[1]['events']}
        self.assertEqual(set(ev), {'Planning', 'Holiday', 'Bad link', 'Client call'})
        self.assertEqual(ev['Planning']['link'], 'https://meet.google.com/abc-defg-hij')
        self.assertIsNone(ev['Bad link']['link'])
        self.assertTrue(ev['Client call']['link'].startswith('https://teams.microsoft.com/'))
        self.assertTrue(ev['Holiday']['allDay'])
        m = {x['subject']: x for x in self.c.get('/v1/mail', self.t)[1]['mail']}
        self.assertTrue(m['Budget deck']['important'])
        self.assertEqual(m['Budget deck']['summary'], 'Please review the budget slide by Friday.')
        self.assertFalse(m['Please review our offers']['important'])
        self.assertTrue(m['Contract']['action'])

    def test_meeting_reminder_and_briefing(self):
        self.connect()
        self.prefs(cooldownMinutes=0, quiet=dict(enabled=False))
        self.assertIn('Planning at 2:40 PM', self.c.get('/v1/briefing', self.t)[1]['text'])
        self.go(5.1)
        e = [x for x in self.tick() if x['category'] == 'meeting'][0]
        self.assertEqual((e['title'], e['actions']), ('Planning', ['join', 'dismiss']))

    def test_important_mail_card(self):
        self.connect()
        e = [x for x in self.tick() if x['category'] == 'email']
        self.assertEqual([(x['title'], x['actions'], x['level']) for x in e], [('Budget deck', ['open', 'later', 'dismiss'], 1)])
        self.go(60)
        self.assertEqual([x for x in self.tick() if x['category'] == 'email'], [])

    def test_follow_up_only_when_asked(self):
        self.connect()
        self.assertEqual(self.c.get('/v1/items', self.t)[1]['items'], [])
        m = next(x for x in self.c.get('/v1/mail', self.t)[1]['mail'] if x['subject'] == 'Budget deck')
        self.assertEqual(self.c.post('/v1/mail', dict(id=m['id'], due=T0 + 9999), self.t)[0], 200)
        self.assertIn('Reply to Priya N: Budget deck', [i['title'] for i in self.c.get('/v1/items', self.t)[1]['items']])

    def test_refresh(self):
        self.connect()
        c = self.api.state.connections
        uid = self.c.get('/v1/me', self.t)[1]['user']['id']
        v = json.loads(c.unseal(base64.b64decode(self.api.state.store.get_doc(uid, 'secret:google')['v'])))
        v['until'] = 0
        self.api.state.store.put_doc(uid, 'secret:google', dict(v=base64.b64encode(c.seal(json.dumps(v).encode())).decode()))
        self.c.post('/v1/connections/sync', {}, self.t)
        self.assertIsNone(self.conn()['problem'])
        self.assertTrue(any(x[2] == 'Bearer ACCESS-TWO' for x in Fake.log if x[0] == 'GET'))

    def test_problems_are_shown_and_old_data_kept(self):
        self.connect()
        for code, word in ((500, 'reached'), (401, 'connect this account again')):
            Fake.broken = code
            self.c.post('/v1/connections/sync', {}, self.t)
            self.assertIn(word, self.conn()['problem'])
            self.assertTrue(self.c.get('/v1/mail', self.t)[1]['mail'])

    def test_disconnect_removes_everything_and_revokes(self):
        self.connect()
        self.connect('microsoft')
        self.assertEqual(self.c.delete('/v1/connections/google', self.t)[0], 200)
        self.assertFalse(self.conn()['connected'])
        self.assertTrue(any('/g/revoke' in x[1] and x[2].get('token') == 'REFRESH-SECRET' for x in Fake.log if x[0] == 'POST'))
        self.assertEqual({e['source'] for e in self.c.get('/v1/events', self.t)[1]['events']}, {'Microsoft'})
        self.assertEqual({m['source'] for m in self.c.get('/v1/mail', self.t)[1]['mail']}, {'Outlook'})

    def test_only_reads_are_ever_sent(self):
        self.connect()
        self.connect('microsoft')
        self.c.post('/v1/connections/sync', {}, self.t)
        self.c.delete('/v1/connections/google', self.t)
        for x in Fake.log:
            self.assertTrue(x[0] == 'GET' or x[1].endswith(('/token', '/revoke')), x[:2])

    def test_isolation(self):
        self.connect()
        b = self.c.post('/v1/auth/register', dict(email='b@example.com', password='correct horse 2', name='Bo'))[1]['token']
        self.assertFalse(any(c['connected'] for c in self.c.get('/v1/connections', b)[1]['connections']))
        self.assertEqual(self.c.get('/v1/mail', b)[1]['mail'], [])
        self.assertEqual(self.c.get('/v1/events', b)[1]['events'], [])


del Base
if __name__ == '__main__':
    unittest.main()
