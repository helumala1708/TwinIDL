import os, sqlite3, tempfile, time, unittest
from backend.server.app import create
from backend.tests.client import Client


class Accounts(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.path = os.path.join(self.dir, 'a.db')
        self.api = create(self.path, 's3cret')
        self.c = Client(self.api, 's3cret')

    def reg(self, email='a@example.com', pw='correct horse 1', name='Ann'):
        return self.c.post('/v1/auth/register', dict(email=email, password=pw, name=name, timeZone='Asia/Kolkata'))

    def test_needs_the_launch_secret(self):
        self.assertEqual(Client(self.api, 'wrong').get('/v1/health')[0], 403)
        self.assertEqual(self.c.get('/v1/health')[0], 200)

    def test_register_login_logout(self):
        s, r = self.reg()
        self.assertEqual(s, 200)
        t = r['token']
        self.assertEqual(self.c.get('/v1/me', t)[1]['user']['name'], 'Ann')
        self.assertEqual(self.c.get('/v1/me', t)[1]['profile']['timeZone'], 'Asia/Kolkata')
        self.c.post('/v1/auth/logout', {}, t)
        self.assertEqual(self.c.get('/v1/me', t)[0], 401)
        self.assertEqual(self.c.post('/v1/auth/login', dict(email='A@EXAMPLE.com', password='correct horse 1'))[0], 200)

    def test_password_is_never_stored(self):
        self.reg(pw='a very secret phrase 9')
        raw = b''.join(open(os.path.join(self.dir, f), 'rb').read() for f in os.listdir(self.dir))
        self.assertNotIn(b'a very secret phrase 9', raw)
        self.assertIn(b'$argon2id$', raw)

    def test_session_token_is_stored_only_as_a_hash(self):
        t = self.reg()[1]['token']
        raw = b''.join(open(os.path.join(self.dir, f), 'rb').read() for f in os.listdir(self.dir))
        self.assertNotIn(t.encode(), raw)

    def test_bad_input(self):
        for kw in (dict(email='x'), dict(pw='short'), dict(pw='aaaaaaaaaaaa'), dict(name=''), dict(pw='password123'), dict(email='annabel@x.org', pw='annabel-12345')):
            self.assertEqual(self.reg(**kw)[0], 400, kw)
        self.reg()
        self.assertEqual(self.reg(email='A@example.com')[0], 409)
        self.assertEqual(self.c.post('/v1/auth/login', dict(email='a@example.com', password=['x']))[0], 401)

    def test_lockout(self):
        self.reg()
        for _ in range(5):
            self.assertEqual(self.c.post('/v1/auth/login', dict(email='a@example.com', password='wrong wrong'))[0], 401)
        self.assertEqual(self.c.post('/v1/auth/login', dict(email='a@example.com', password='correct horse 1'))[0], 429)
        self.api.state.store.x('UPDATE users SET locked_until=0')
        self.assertEqual(self.c.post('/v1/auth/login', dict(email='a@example.com', password='correct horse 1'))[0], 200)

    def test_unknown_account_and_wrong_password_look_the_same(self):
        self.reg()
        a = self.c.post('/v1/auth/login', dict(email='no@example.com', password='whatever 123'))
        b = self.c.post('/v1/auth/login', dict(email='a@example.com', password='whatever 123'))
        self.assertEqual(a, b)

    def test_expired_session(self):
        t = self.reg()[1]['token']
        self.api.state.store.x('UPDATE sessions SET expires=?', time.time() - 1)
        self.assertEqual(self.c.get('/v1/me', t)[0], 401)

    def test_isolation(self):
        a, b = self.reg()[1]['token'], self.reg(email='b@example.com', name='Bo')[1]['token']
        self.c.put('/v1/docs/avatar', dict(value=dict(mine='A')), a)
        self.assertIsNone(self.c.get('/v1/docs/avatar', b)[1]['value'])
        self.c.put('/v1/docs/avatar', dict(value=dict(mine='B')), b)
        self.c.delete('/v1/docs/avatar', b)
        self.assertEqual(self.c.get('/v1/docs/avatar', a)[1]['value'], dict(mine='A'))
        self.assertNotIn('b@example.com', str(self.c.post('/v1/me/export', {}, a)[1]))

    def test_profile_is_cleaned(self):
        t = self.reg()[1]['token']
        r = self.c.patch('/v1/me', dict(profile=dict(themeId='evil', companion=dict(name='K' * 90, personality='rude', animation=9), interruption=dict(maxPerHour=-4, quiet=dict(start='99:99')), extra='x')), t)[1]['profile']
        self.assertEqual((r['themeId'], r['companion']['personality'], r['companion']['animation'], r['interruption']['maxPerHour'], r['interruption']['quiet']['start'], len(r['companion']['name'])), ('muse', 'gentle', 1.0, 0, '22:00', 40))
        self.assertNotIn('extra', r)
        self.assertFalse(r['privacy']['camera'] or r['privacy']['microphone'])

    def test_change_password_ends_other_sessions(self):
        a = self.reg()[1]['token']
        b = self.c.post('/v1/auth/login', dict(email='a@example.com', password='correct horse 1'))[1]['token']
        self.assertEqual(self.c.post('/v1/me/password', dict(old='nope nope no', new='another phrase 22'), a)[0], 401)
        n = self.c.post('/v1/me/password', dict(old='correct horse 1', new='another phrase 22'), a)[1]['token']
        self.assertEqual([self.c.get('/v1/me', t)[0] for t in (a, b, n)], [401, 401, 200])

    def test_delete_account_removes_everything(self):
        a, b = self.reg()[1]['token'], self.reg(email='b@example.com', name='Bo')[1]['token']
        self.c.put('/v1/docs/avatar', dict(value=dict(secretmark='zebra-773')), a)
        self.assertEqual(self.c.post('/v1/me/delete', dict(password='wrong'), a)[0], 401)
        self.assertEqual(self.c.post('/v1/me/delete', dict(password='correct horse 1'), a)[0], 200)
        self.assertEqual(self.c.get('/v1/me', a)[0], 401)
        self.assertEqual(self.c.get('/v1/me', b)[0], 200)
        self.assertNotIn(b'zebra-773', b''.join(open(os.path.join(self.dir, f), 'rb').read() for f in os.listdir(self.dir)))

    def test_limits(self):
        t = self.reg()[1]['token']
        self.assertEqual(self.c.put('/v1/docs/avatar', dict(value=dict(x='y' * 700_000)), t)[0], 413)
        self.assertEqual(self.c.put('/v1/docs/other', dict(value={}), t)[0], 404)
        self.assertEqual(self.c.put('/v1/docs/secret:x', dict(value={}), t)[0], 404)


if __name__ == '__main__':
    unittest.main()
