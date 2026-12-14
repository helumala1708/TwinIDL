"""Groq, spoken to directly: one kept-open https connection, streamed, with every kind of failure told apart. The key is only ever in the Authorization
header; nothing here logs, and an error never carries what the service answered. Nothing is ever bought: a used up quota ends in prepared replies."""
import http.client
import json
import os
import re
import socket
import ssl
import threading
import time
from urllib.parse import urlsplit

from . import llm

HOST = 'api.groq.com'
BASE = f'https://{HOST}/openai/v1'
MODELS = {'openai/gpt-oss-120b': 'GPT-OSS 120B', 'qwen/qwen3.8-27b': 'Qwen 3.8 27B (preview)'}
KEY = re.compile(r'gsk_[A-Za-z0-9]{20,200}')
SAY = dict(offline='No internet connection, so AI conversation is unavailable.', key='The Groq key was not accepted. Please check it in Settings.', rate='Groq asks for a short pause.', quota='The free Groq quota is used up for now.',
           outage='Groq is not answering just now.', model='The chosen Groq model is not available to this account.', billing='Groq refused this without a paid plan. Nothing was bought.', bad='Groq could not answer that.')
HIDE = [(re.compile(r'\S+@\S+\.\S+'), '[email]'), (re.compile(r'\b(?:gsk|sk|pk|ghp|xox[bp])[_-][A-Za-z0-9_-]{8,}'), '[key]'), (re.compile(r'(?:\+?\d[ ()-]?){9,}\d'), '[number]'), (re.compile(r'https?://\S+'), '[link]'),
        (re.compile(r'(?i)\b(pass ?word|passcode|pin(?: code| number)?|otp|cvv)( is|:| =)? +\S+'), r'\1 [hidden]')]


def redact(s):
    for a, b in HIDE:
        s = a.sub(b, s)
    return s


def test_url():      # the automated tests speak to a pretended Groq on this computer; without the variable only https://api.groq.com exists
    u = os.environ.get('KP_TEST_AI', '')
    return u if re.fullmatch(r'http://127\.0\.0\.1:\d+', u) else None


class Problem(llm.Unavailable):
    def __init__(self, kind, wait=0):
        super().__init__(SAY[kind])
        self.kind, self.wait = kind, wait


def seconds(v):
    """"2m59.56s", "7.66s", "120" """
    v = str(v or '').strip()
    if re.fullmatch(r'\d+(\.\d+)?', v):
        return float(v)
    t = re.findall(r'(\d+(?:\.\d+)?)(ms|d|h|m|s)', v)
    return sum(float(n) * dict(ms=.001, s=1, m=60, h=3600, d=86400)[u] for n, u in t)


def judge(status, headers, text):
    """what kind of refusal this is"""
    h, t = {k.lower(): v for k, v in headers}, text.lower()
    if status == 401:
        return Problem('key')
    if status == 429:
        wait = seconds(h.get('retry-after')) or seconds(h.get('x-ratelimit-reset-tokens')) or 20
        day = 'per day' in t or '(rpd)' in t or '(tpd)' in t or h.get('x-ratelimit-remaining-requests') == '0' or wait > 180
        return Problem('quota' if day else 'rate', min(86400, wait or 60))
    if status == 402 or 'blocked_api_access' in t or 'billing' in t:
        return Problem('billing', 3600)
    if status in (404, 403) or 'model_decommissioned' in t or 'model_not_found' in t or 'model_terms_required' in t:
        return Problem('model' if 'model' in t or status == 404 else 'key', 60)
    if status >= 498:
        return Problem('outage', 20)
    return Problem('bad')


class Groq:
    def __init__(self):
        self.lock, self.pool, self.state, self.use, self.fails, self.first = threading.Lock(), [], {}, {}, 0, None

    # ---------------------------------------------------------------- what the user sees
    def status(self, uid):
        s, now = self.state.get(uid, dict(kind='untested')), time.time()
        left = max(0, int(s.get('until', 0) - now))
        return dict(kind=s['kind'], message='' if s['kind'] in ('ok', 'untested') else SAY[s['kind']], wait=left, usage=self.usage(uid))

    def usage(self, uid):
        u = self.use.get(uid, {})
        return u if u.get('day') == time.strftime('%Y-%m-%d', time.gmtime()) else {}

    def note(self, uid, kind, wait=0):
        self.state[uid] = dict(kind=kind, until=time.time() + wait)
        if kind != 'ok':
            self.fails += 1

    def forget_state(self, uid):
        self.state.pop(uid, None)

    def forget(self, uid):
        self.state.pop(uid, None)
        self.use.pop(uid, None)

    def count(self, uid, headers, usage=None):
        d = time.strftime('%Y-%m-%d', time.gmtime())
        u = self.use.get(uid, {})
        u = u if u.get('day') == d else dict(day=d, replies=0, tokens=0)
        if headers is not None:
            h = {k.lower(): v for k, v in headers}
            u['replies'] += 1
            for k, n in (('left', 'x-ratelimit-remaining-requests'), ('limit', 'x-ratelimit-limit-requests'), ('tokensLeft', 'x-ratelimit-remaining-tokens'), ('tokensLimit', 'x-ratelimit-limit-tokens')):
                if re.fullmatch(r'\d+', h.get(n, '')):
                    u[k] = int(h[n])
        if usage and isinstance(usage.get('total_tokens'), int):
            u['tokens'] += usage['total_tokens']
        self.use[uid] = u

    # ---------------------------------------------------------------- the wire
    def open(self):
        u = test_url()
        if u:
            return http.client.HTTPConnection(urlsplit(u).netloc, timeout=15)
        c = http.client.HTTPSConnection(HOST, timeout=8, context=ssl.create_default_context())
        c.connect()
        c.sock.settimeout(15)
        return c

    def send(self, key, method, path, body=None):
        """(connection, response); a connection that went stale while it was idle is replaced once"""
        data = json.dumps(body).encode() if body is not None else None
        head = {'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json', 'Accept': 'text/event-stream' if body else 'application/json', 'User-Agent': 'kannamma/1.0'}
        with self.lock:
            kept = [c for c, at in self.pool if time.time() - at < 50]
            self.pool = []
        for c in kept[:1] + [None]:
            old = c is not None
            try:
                c = c or self.open()
                c.request(method, '/openai/v1' + path, data, head)
                return c, c.getresponse()
            except (OSError, http.client.HTTPException) as e:
                if c is not None:
                    c.close()
                if old:
                    continue
                if isinstance(e, (socket.gaierror, ConnectionRefusedError)) or getattr(e, 'winerror', 0) in (10051, 10065, 10050) or isinstance(e, OSError) and e.errno in (101, 113):
                    raise Problem('offline', 8) from None
                raise Problem('outage' if isinstance(e, (socket.timeout, ssl.SSLError, http.client.HTTPException, ConnectionError)) else 'offline', 8) from None

    def keep(self, c):
        with self.lock:
            self.pool = [(c, time.time())]

    def test(self, uid, key, model):
        """is the key good, and is the model there? This uses no tokens."""
        try:
            c, r = self.send(key, 'GET', '/models')
            t = r.read(400000).decode('utf8', 'replace')
            if r.status != 200:
                c.close()
                raise judge(r.status, r.getheaders(), t)
            self.keep(c)
            try:
                ids = {m['id'] for m in json.loads(t)['data']}
            except (ValueError, KeyError, TypeError):
                raise Problem('outage', 8) from None
            if model not in ids:
                raise Problem('model')
            self.note(uid, 'ok')
            return dict(ok=True, models=[m for m in MODELS if m in ids])
        except Problem as e:
            self.note(uid, e.kind, e.wait)
            return dict(ok=False, kind=e.kind, message=SAY[e.kind])

    def body(self, model, messages, limit, temp):
        b = dict(model=model, messages=messages, stream=True, stream_options=dict(include_usage=True), temperature=temp, top_p=.95)
        if model.startswith('openai/gpt-oss'):
            b.update(reasoning_effort='low', include_reasoning=False, max_completion_tokens=limit + 320)
        elif model.startswith('qwen/'):
            b.update(reasoning_effort='none', max_completion_tokens=limit)
        else:
            b.update(max_completion_tokens=limit)
        return b

    def stream(self, uid, key, model, messages, limit=160, temp=.8):
        s = self.state.get(uid, {})
        if s.get('kind') not in (None, 'ok') and s.get('until', 0) > time.time():      # asked to wait, so it is not asked again before that
            self.fails += 1
            raise Problem(s['kind'], s['until'] - time.time())
        if s.get('kind') == 'key':
            self.fails += 1
            raise Problem('key')
        t0, self.first, c, done, got = time.time(), None, None, False, False
        try:
            c, r = self.send(key, 'POST', '/chat/completions', self.body(model, messages, limit, temp))
            if r.status != 200:
                raise judge(r.status, r.getheaders(), r.read(20000).decode('utf8', 'replace'))
            self.count(uid, r.getheaders())
            while True:
                line = r.readline(65536)
                if not line:
                    break
                line = line.decode('utf8', 'replace').strip()
                if not line.startswith('data:'):
                    continue
                line = line[5:].strip()
                if line == '[DONE]':
                    done = True
                    break
                try:
                    j = json.loads(line)
                except ValueError:
                    raise Problem('outage', 8) from None
                if j.get('error'):
                    raise judge(int(j['error'].get('status_code') or 503) if str(j['error'].get('status_code') or 503).isdigit() else 503, [], json.dumps(j['error']))
                use = j.get('usage') or (j.get('x_groq') or {}).get('usage')
                if use:
                    self.count(uid, None, use)
                p = ((j.get('choices') or [{}])[0].get('delta') or {}).get('content')
                if p:
                    if self.first is None:
                        self.first = round((time.time() - t0) * 1000)
                    got = True
                    yield p
            if not done and not got:
                raise Problem('outage', 8)
            self.note(uid, 'ok')
            if done:
                r.read()
                self.keep(c)
                c = None
        except Problem as e:
            self.note(uid, e.kind, e.wait)
            raise
        except (OSError, http.client.HTTPException):
            self.note(uid, 'outage', 8)
            raise Problem('outage', 8) from None
        finally:
            if c is not None:
                c.close()


GROQ = Groq()
