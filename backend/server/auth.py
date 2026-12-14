"""Local accounts: argon2id password hashes, opaque session tokens stored only as hashes, lock-out after repeated failures."""
import hashlib
import re
import secrets
import time
import uuid

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

PH = PasswordHasher(time_cost=3, memory_cost=48 * 1024, parallelism=2)
DUMMY = PH.hash('not a real password')
EMAIL = re.compile(r'^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,24}$')
LIFE, TRIES, LOCK = 30 * 86400, 5, 300
COMMON = {'password', 'password1', 'password123', '1234567890', 'qwertyuiop', 'letmein123', 'iloveyou12', 'kannamma123'}


class AuthError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _h(token):
    return hashlib.sha256(token.encode()).hexdigest()


class LocalAuth:
    def __init__(self, store):
        self.s = store

    @staticmethod
    def check_password(p, email=''):
        if not isinstance(p, str) or len(p) < 10:
            raise AuthError('Use at least 10 characters for the password.')
        if len(p) > 200:
            raise AuthError('That password is too long.')
        if p.lower() in COMMON or len(set(p)) < 4 or (email and email.split('@')[0].lower() in p.lower() and len(email.split('@')[0]) > 3):
            raise AuthError('That password is too easy to guess.')

    def register(self, email, password, name):
        email, name = (email or '').strip(), (name or '').strip()
        if not EMAIL.match(email):
            raise AuthError('Enter a valid email address.')
        if not 1 <= len(name) <= 60:
            raise AuthError('Enter your name.')
        self.check_password(password, email)
        if self.s.q('SELECT 1 FROM users WHERE email=?', email):
            raise AuthError('An account with this email already exists on this computer.', 409)
        uid = str(uuid.uuid4())
        self.s.x('INSERT INTO users(id,email,password,name,created) VALUES (?,?,?,?,?)', uid, email, PH.hash(password), name, time.time())
        return self._open(uid)

    def login(self, email, password):
        r = self.s.q('SELECT * FROM users WHERE email=?', (email or '').strip())
        u = r[0] if r else None
        if u and u['locked_until'] > time.time():
            raise AuthError('Too many attempts. Try again in a few minutes.', 429)
        try:
            PH.verify(u['password'] if u else DUMMY, password if isinstance(password, str) else '')      # the same work whether or not the account exists
            ok = bool(u)
        except (VerificationError, InvalidHashError):
            ok = False
        if not ok:
            if u:
                n = u['failures'] + 1
                self.s.x('UPDATE users SET failures=?, locked_until=? WHERE id=?', 0 if n >= TRIES else n, time.time() + LOCK if n >= TRIES else 0, u['id'])
            raise AuthError('The email or password is not right.', 401)
        if PH.check_needs_rehash(u['password']):
            self.s.x('UPDATE users SET password=? WHERE id=?', PH.hash(password), u['id'])
        self.s.x('UPDATE users SET failures=0, locked_until=0 WHERE id=?', u['id'])
        return self._open(u['id'])

    def _open(self, uid):
        t = secrets.token_urlsafe(32)
        now = time.time()
        self.s.x('DELETE FROM sessions WHERE expires<?', now)
        self.s.x('INSERT INTO sessions VALUES (?,?,?,?)', _h(t), uid, now, now + LIFE)
        return dict(token=t, user=self.user(uid))

    def user(self, uid):
        u = self.s.q('SELECT id,email,name,created FROM users WHERE id=?', uid)
        return dict(u[0]) if u else None

    def session(self, token):
        r = self.s.q('SELECT user_id FROM sessions WHERE token_hash=? AND expires>?', _h(token or ''), time.time())
        return self.user(r[0]['user_id']) if r else None

    def logout(self, token):
        self.s.x('DELETE FROM sessions WHERE token_hash=?', _h(token or ''))

    def logout_everywhere(self, uid):
        self.s.x('DELETE FROM sessions WHERE user_id=?', uid)

    def verify(self, uid, password):
        r = self.s.q('SELECT password FROM users WHERE id=?', uid)
        try:
            return bool(r) and PH.verify(r[0]['password'], password if isinstance(password, str) else '')
        except (VerificationError, InvalidHashError):
            return False

    def change_password(self, uid, old, new):
        if not self.verify(uid, old):
            raise AuthError('The current password is not right.', 401)
        self.check_password(new, self.user(uid)['email'])
        self.s.x('UPDATE users SET password=? WHERE id=?', PH.hash(new), uid)
        self.logout_everywhere(uid)
        return self._open(uid)

    def rename(self, uid, name):
        name = (name or '').strip()
        if not 1 <= len(name) <= 60:
            raise AuthError('Enter your name.')
        self.s.x('UPDATE users SET name=? WHERE id=?', name, uid)
