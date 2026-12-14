"""Gmail, Google Calendar, Outlook and Microsoft Calendar, read-only, through OAuth 2 with PKCE and a loopback redirect.

There is no permission to send, change or delete anything, so nothing here could. Tokens are sealed with Windows DPAPI before they are
stored. Client ids come from config/oauth.json or the environment, never from source code; without one, the provider is shown as not set up.
"""
import base64
import hashlib
import hmac
import http.server
import json
import os
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from fastapi import Depends

from . import items as M
from .items import bad

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PROVIDERS = {
    'google': dict(name='Google', auth='https://accounts.google.com/o/oauth2/v2/auth', token='https://oauth2.googleapis.com/token', revoke='https://oauth2.googleapis.com/revoke', api='https://www.googleapis.com', gmail='https://gmail.googleapis.com',
                   scopes=dict(calendar='https://www.googleapis.com/auth/calendar.events.readonly', mail='https://www.googleapis.com/auth/gmail.readonly', email='https://www.googleapis.com/auth/userinfo.email'), extra=dict(access_type='offline', prompt='consent')),
    'microsoft': dict(name='Microsoft', auth='https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token='https://login.microsoftonline.com/common/oauth2/v2.0/token', revoke=None, api='https://graph.microsoft.com',
                      scopes=dict(calendar='Calendars.Read', mail='Mail.Read', email='User.Read', offline='offline_access'), extra=dict(prompt='select_account')),
}
LINK = re.compile(r'https://(?:[\w-]+\.)?(?:zoom\.us/j/|meet\.google\.com/|teams\.microsoft\.com/l/meetup-join/|teams\.live\.com/meet/|[\w-]+\.webex\.com/)[^\s"<>\\]{3,600}', re.I)


class Failed(Exception):
    pass


def config():
    try:
        c = json.load(open(os.path.join(ROOT, 'config', 'oauth.json'), encoding='utf8'))
    except (OSError, ValueError):
        c = {}
    for k, env in (('google', 'KANNAMMA_GOOGLE'), ('microsoft', 'KANNAMMA_MICROSOFT')):
        if os.environ.get(env + '_CLIENT_ID'):
            c[k] = dict(client_id=os.environ[env + '_CLIENT_ID'], client_secret=os.environ.get(env + '_CLIENT_SECRET'))
    return {k: v for k, v in c.items() if k in PROVIDERS and isinstance(v, dict) and v.get('client_id')}


def call(url, data=None, token=None, form=True):
    req = urllib.request.Request(url, data=None if data is None else (urllib.parse.urlencode(data) if form else json.dumps(data)).encode(), headers={'Accept': 'application/json', **({'Authorization': 'Bearer ' + token} if token else {})})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        raise Failed(str(e.code)) from None            # the body may hold private data: never kept, never logged
    except (urllib.error.URLError, OSError, ValueError):
        raise Failed('network') from None


# ------------------------------------------------------------------ what matters in a message, by rules
ACTION = re.compile(r"\b(please (?:review|confirm|approve|sign|send|reply|respond|complete|submit|share|let me know|fill)|action required|can you|could you|rsvp|need (?:you|your)|waiting (?:for|on) you|your (?:approval|signature|response)|by (?:today|tomorrow|eod|monday|tuesday|wednesday|thursday|friday)|due (?:on|by|today|tomorrow)|deadline|overdue|reminder:)", re.I)
BULK = re.compile(r'(no-?reply|newsletter|notifications?@|mailer|marketing|promo|digest|updates@|unsubscribe)', re.I)


def judge(m):
    text = f"{m['subject']} {m['snippet']}"
    act = ACTION.search(text)
    score = (2 if act else 0) + (1 if m.get('flagged') else 0) + (1 if m.get('unread') else 0) - (3 if BULK.search(m['address'] + ' ' + m['snippet']) else 0)
    body = re.sub(r'\s+', ' ', m['snippet']).strip()
    parts = re.split(r'(?<=[.!?])\s+', body)
    key = next((p for p in parts if ACTION.search(p)), parts[0] if parts else '')
    return dict(id=m['id'], subject=m['subject'][:160], **{'from': m['from'][:80]}, at=m['at'], summary=key[:200], action=act[0].lower() if act else None, important=score >= 2, unread=bool(m.get('unread')), link=m['link'], source=m['source'])


def stamp(s):
    try:
        d = datetime.fromisoformat(re.sub(r'(\.\d{6})\d+', r'\1', s.replace('Z', '+00:00')))
        return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).timestamp()
    except ValueError:
        return None


def find_link(*texts):
    for t in texts:
        m = LINK.search(t or '')
        if m:
            return m[0].rstrip('.,)>')
    return None


def google_events(p, tok, now):
    q = urllib.parse.urlencode(dict(timeMin=datetime.fromtimestamp(now - 86400, timezone.utc).isoformat(), timeMax=datetime.fromtimestamp(now + 31 * 86400, timezone.utc).isoformat(), singleEvents='true', orderBy='startTime', maxResults=100))
    out = []
    for e in call(f"{p['api']}/calendar/v3/calendars/primary/events?{q}", token=tok).get('items', []):
        a, b, day = e.get('start', {}), e.get('end', {}), 'date' in e.get('start', {})
        s, t = stamp(a.get('dateTime') or a.get('date', '') + 'T00:00:00+00:00'), stamp(b.get('dateTime') or b.get('date', '') + 'T00:00:00+00:00')
        if e.get('status') == 'cancelled' or not s or not t:
            continue
        out.append(dict(id='g:' + e['id'], title=(e.get('summary') or 'Busy')[:200], start=s, end=t, allDay=day, link=find_link(e.get('hangoutLink'), e.get('location'), e.get('description'), *[x.get('uri') for x in (e.get('conferenceData') or {}).get('entryPoints', [])]), source='Google'))
    return out


def google_mail(p, tok):
    out = []
    for m in call(f"{p['gmail']}/gmail/v1/users/me/messages?maxResults=15&q=" + urllib.parse.quote('in:inbox newer_than:3d -category:promotions -category:social'), token=tok).get('messages', [])[:15]:
        d = call(f"{p['gmail']}/gmail/v1/users/me/messages/{m['id']}?format=metadata&metadataHeaders=From&metadataHeaders=Subject", token=tok)
        h = {x['name'].lower(): x['value'] for x in d.get('payload', {}).get('headers', [])}
        f = re.match(r'\s*"?([^"<]*)"?\s*<?([^>]*)>?', h.get('from', ''))
        out.append(judge(dict(id='g:' + m['id'], subject=h.get('subject', '(no subject)'), **{'from': (f[1].strip() or f[2]) if f else ''}, address=h.get('from', ''), at=int(d.get('internalDate', 0)) / 1000, snippet=d.get('snippet', ''), unread='UNREAD' in d.get('labelIds', []), flagged=bool({'IMPORTANT', 'STARRED'} & set(d.get('labelIds', []))), link='https://mail.google.com/mail/u/0/#inbox/' + urllib.parse.quote(m['id']), source='Gmail')))
    return out


def ms_events(p, tok, now):
    q = urllib.parse.urlencode(dict(startDateTime=datetime.fromtimestamp(now - 86400, timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), endDateTime=datetime.fromtimestamp(now + 31 * 86400, timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')) | {'$top': 100, '$select': 'id,subject,start,end,isAllDay,isCancelled,onlineMeeting,location,bodyPreview'})
    out = []
    for e in call(f"{p['api']}/v1.0/me/calendarView?{q}", token=tok).get('value', []):
        s, t = stamp(e['start']['dateTime']), stamp(e['end']['dateTime'])      # Graph answers in UTC unless asked otherwise
        if e.get('isCancelled') or not s or not t:
            continue
        out.append(dict(id='m:' + e['id'], title=(e.get('subject') or 'Busy')[:200], start=s, end=t, allDay=bool(e.get('isAllDay')), link=find_link((e.get('onlineMeeting') or {}).get('joinUrl'), (e.get('location') or {}).get('displayName'), e.get('bodyPreview')), source='Microsoft'))
    return out


def ms_mail(p, tok):
    q = urllib.parse.urlencode({'$top': 15, '$orderby': 'receivedDateTime desc', '$select': 'id,subject,from,receivedDateTime,bodyPreview,isRead,importance,flag,webLink'})
    out = []
    for m in call(f"{p['api']}/v1.0/me/mailFolders/inbox/messages?{q}", token=tok).get('value', []):
        a = (m.get('from') or {}).get('emailAddress', {})
        link = m.get('webLink') or ''
        out.append(judge(dict(id='m:' + m['id'], subject=m.get('subject') or '(no subject)', **{'from': a.get('name') or a.get('address', '')}, address=a.get('address', ''), at=stamp(m['receivedDateTime']) or 0, snippet=m.get('bodyPreview', ''), unread=not m.get('isRead'), flagged=m.get('importance') == 'high' or (m.get('flag') or {}).get('flagStatus') == 'flagged', link=link if link.startswith('https://') else None, source='Outlook')))
    return out


class Connections:
    def __init__(self, store, seal, unseal):
        self.s, self.seal, self.unseal = store, seal, unseal
        self.flows = {}

    def status(self, uid):
        c = config()
        out = []
        for k, p in PROVIDERS.items():
            d = self.s.get_doc(uid, 'conn:' + k)
            f = self.flows.get((uid, k))
            out.append(dict(id=k, name=p['name'], configured=k in c, connected=bool(d), account=d.get('account') if d else None, scopes=d.get('scopes', []) if d else [], lastSync=d.get('lastSync') if d else None, problem=(d or {}).get('problem') or (f or {}).get('problem'), waiting=bool(f and f.get('server'))))
        return out

    # ------------------------------------------------------------ connect
    def start(self, uid, k):
        if k not in PROVIDERS:
            bad('Unknown provider.', 404)
        cfg = config().get(k)
        if not cfg:
            bad(f'{PROVIDERS[k]["name"]} is not set up on this computer yet. See docs/CONNECTIONS.md.', 409)
        self.cancel(uid, k)
        p, verifier, state = PROVIDERS[k], secrets.token_urlsafe(64)[:96], secrets.token_urlsafe(32)
        flow = dict(problem=None)
        outer = self

        class H(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                q = {a: b[0] for a, b in urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).items()}
                ok = False
                if urllib.parse.urlparse(self.path).path != '/callback' or not hmac.compare_digest(q.get('state', ''), state):
                    self.send_response(404)
                    self.end_headers()
                    return
                try:
                    if 'code' not in q:
                        raise Failed('declined')
                    outer.finish(uid, k, cfg, q['code'], verifier, redirect)
                    ok = True
                except Failed as e:
                    flow['problem'] = 'You declined, so nothing was connected.' if str(e) == 'declined' else 'The connection could not be completed.'
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.end_headers()
                self.wfile.write(f'<!doctype html><meta charset="utf-8"><title>Kannamma</title><body style="font:18px sans-serif;margin:15vh auto;max-width:30em">{"Connected. You can close this page and return to Kannamma." if ok else "Nothing was connected. You can close this page."}'.encode())
                threading.Thread(target=outer.cancel, args=(uid, k, False), daemon=True).start()

            def log_message(self, *a):
                pass
        srv = http.server.HTTPServer(('127.0.0.1', 0), H)
        # Google allows any port of 127.0.0.1 for desktop apps. Microsoft's portal accepts only localhost, with this path; its port may vary.
        redirect = f'http://{"localhost" if k == "microsoft" else "127.0.0.1"}:{srv.server_address[1]}/callback'
        flow['server'] = srv
        self.flows[(uid, k)] = flow
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        t = threading.Timer(300, self.cancel, (uid, k))
        t.daemon = True
        t.start()
        ch = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
        return dict(url=p['auth'] + '?' + urllib.parse.urlencode(dict(client_id=cfg['client_id'], redirect_uri=redirect, response_type='code', scope=' '.join(p['scopes'].values()), state=state, code_challenge=ch, code_challenge_method='S256', **p['extra'])))

    def cancel(self, uid, k, forget=True):
        f = self.flows.get((uid, k))
        if f and f.get('server'):
            f['server'].shutdown()
            f['server'].server_close()
            f['server'] = None
        if forget:
            self.flows.pop((uid, k), None)

    def finish(self, uid, k, cfg, code, verifier, redirect):
        p = PROVIDERS[k]
        d = dict(client_id=cfg['client_id'], code=code, code_verifier=verifier, redirect_uri=redirect, grant_type='authorization_code')
        if cfg.get('client_secret'):
            d['client_secret'] = cfg['client_secret']
        r = call(p['token'], d)
        if not r.get('access_token') or not r.get('refresh_token'):
            raise Failed('no token')
        who = call(f"{p['api']}/oauth2/v2/userinfo", token=r['access_token']).get('email') if k == 'google' else (lambda m: m.get('mail') or m.get('userPrincipalName'))(call(f"{p['api']}/v1.0/me", token=r['access_token']))
        granted = r.get('scope', ' '.join(p['scopes'].values())).split()
        self.keep(uid, k, r)
        self.s.put_doc(uid, 'conn:' + k, dict(account=who, scopes=[n for n, v in p['scopes'].items() if n in ('calendar', 'mail') and any(v.lower() in g.lower() for g in granted)], lastSync=None, problem=None))
        self.s.log(uid, 'connected', None, title=p['name'])
        try:
            self.sync(uid)
        except Failed:
            pass

    def keep(self, uid, k, r, old=None):
        v = dict(access=r['access_token'], refresh=r.get('refresh_token') or (old or {}).get('refresh'), until=time.time() + int(r.get('expires_in', 3600)) - 60)
        self.s.put_doc(uid, 'secret:' + k, dict(v=base64.b64encode(self.seal(json.dumps(v).encode())).decode()))
        return v

    def token(self, uid, k):
        d = self.s.get_doc(uid, 'secret:' + k)
        if not d:
            raise Failed('none')
        try:
            v = json.loads(self.unseal(base64.b64decode(d['v'])))
        except (OSError, ValueError):
            raise Failed('sealed') from None
        if v['until'] > time.time():
            return v['access']
        cfg = config().get(k)
        if not cfg:
            raise Failed('not set up')
        q = dict(client_id=cfg['client_id'], refresh_token=v['refresh'], grant_type='refresh_token')
        if cfg.get('client_secret'):
            q['client_secret'] = cfg['client_secret']
        return self.keep(uid, k, call(PROVIDERS[k]['token'], q), v)['access']

    def disconnect(self, uid, k):
        if k not in PROVIDERS:
            bad('Unknown provider.', 404)
        self.cancel(uid, k)
        p = PROVIDERS[k]
        try:
            if p['revoke']:
                v = json.loads(self.unseal(base64.b64decode(self.s.get_doc(uid, 'secret:' + k)['v'])))
                call(p['revoke'], dict(token=v['refresh']))
        except (Failed, TypeError, OSError, ValueError):
            pass                                  # offline: the local copy is deleted all the same
        for d in ('secret:', 'conn:'):
            self.s.delete_doc(uid, d + k)
        c = self.s.get_doc(uid, 'cache') or {}
        src = ('Google', 'Gmail') if k == 'google' else ('Microsoft', 'Outlook')
        self.s.put_doc(uid, 'cache', {x: [e for e in c.get(x, []) if e['source'] not in src] for x in ('events', 'mail', 'all')})
        self.s.log(uid, 'disconnected', None, title=p['name'])

    # ------------------------------------------------------------ read
    def sync(self, uid):
        now, old, ev, mail, problems = M.clock(), self.s.get_doc(uid, 'cache') or {}, [], [], []
        for k, p in PROVIDERS.items():
            d = self.s.get_doc(uid, 'conn:' + k)
            if not d:
                continue
            src = ('Google', 'Gmail') if k == 'google' else ('Microsoft', 'Outlook')
            try:
                tok = self.token(uid, k)
                if 'calendar' in d['scopes']:
                    ev += (google_events if k == 'google' else ms_events)(p, tok, now)
                if 'mail' in d['scopes']:
                    mail += (google_mail if k == 'google' else ms_mail)(p, tok)
                d.update(lastSync=now, problem=None)
            except (Failed, KeyError, TypeError) as e:
                d['problem'] = 'Please connect this account again.' if str(e) in ('400', '401', '403', 'sealed', 'none') else 'It could not be reached. Showing what was read last.'
                problems.append(k)
                ev += [e for e in old.get('events', []) if e['source'] in src]
                mail += [e for e in old.get('all', []) if e['source'] in src]
            self.s.put_doc(uid, 'conn:' + k, d)
        mail = sorted(mail, key=lambda m: -m['at'])
        self.s.put_doc(uid, 'cache', dict(events=sorted(ev, key=lambda e: e['start']), all=mail, mail=[m for m in mail if m['important']][:10]))
        return problems


def mount(api, seal, unseal):
    C = Connections(api.state.store, seal, unseal)
    api.state.connections = C
    user, body = api.state.user, api.state.body

    @api.get('/v1/connections')
    def status(u=Depends(user)):
        return dict(connections=C.status(u['id']))

    @api.post('/v1/connections/sync')
    def sync(u=Depends(user)):
        C.sync(u['id'])
        return dict(connections=C.status(u['id']))

    @api.post('/v1/connections/{k}/start')
    def start(k: str, u=Depends(user)):
        return C.start(u['id'], k)

    @api.delete('/v1/connections/{k}')
    def off(k: str, u=Depends(user)):
        C.disconnect(u['id'], k)
        return dict(ok=True)

    @api.get('/v1/mail')
    def mail(u=Depends(user)):
        c = api.state.store.get_doc(u['id'], 'cache') or {}
        return dict(mail=c.get('all', []))

    @api.post('/v1/mail')
    def follow_up(b=Depends(body), u=Depends(user)):
        """turns one message into a reminder, only when the user asks"""
        m = next((x for x in (api.state.store.get_doc(u['id'], 'cache') or {}).get('all', []) if x['id'] == b.get('id')), None) or bad('That message is not here any more.', 404)
        return api.state.items.create(u['id'], dict(kind='reminder', type='task', title=f'Reply to {m["from"]}: {m["subject"]}', due=M.num(b.get('due'), 0, 4e9, 'The time'), asTask=True, notes=m['summary']))
