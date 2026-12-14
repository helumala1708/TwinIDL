"""The presentation account: temporary, random, filled with labelled samples, and deleted at the end and at every start of the server."""
import secrets

from fastapi import Depends

from . import items

DOMAIN = '@demo.invalid'        # a name that can never be a real address


def purge(store):
    for u in store.q('SELECT id FROM users WHERE email LIKE ?', '%' + DOMAIN):
        store.delete_user(u['id'])


def fill(I, uid):  # noqa: E741
    now = items.clock()
    I.s.put_doc(uid, 'profile', dict(onboarding='done', themeId='bloom', timeZone=I.s.get_doc(uid, 'profile')['timeZone'], interruption=dict(quiet=dict(enabled=False), cooldownMinutes=0, maxPerHour=12, reactToActivity=False), ai=I.s.get_doc(uid, 'profile').get('ai', {})))
    I.create(uid, dict(kind='task', title='Finish the presentation slides (sample)', due=now + 5400, priority='high'))
    I.create(uid, dict(kind='task', title='Read one chapter (sample)', due=now + 90000))
    I.create(uid, dict(kind='meeting', title='Design review (sample)', due=now + 7200))
    I.s.put_doc(uid, 'cache', dict(events=[dict(id='demo-1', title='Coffee with Asha (sample, not connected)', start=now + 10800, end=now + 12600, allDay=False, link=None, source='Sample')],
                                  mail=[dict(id='demo-2', subject='Please review the slides by Friday (sample)', summary='Sample message, not from a real inbox.', at=now - 1800, action='please review', important=True, unread=True, link=None, source='Sample', **{'from': 'Sample sender'})], all=[]))


def mount(api, auth):
    I, user, s = api.state.items, api.state.user, api.state.store  # noqa: E741
    purge(s)

    @api.post('/v1/auth/demo')
    def start(b: dict | None = None):
        purge(s)
        r = auth.register(f'guest-{secrets.token_hex(6)}{DOMAIN}', secrets.token_urlsafe(24), 'Guest')
        uid = s.q('SELECT id FROM users WHERE email LIKE ?', '%' + DOMAIN)[0]['id']
        s.put_doc(uid, 'profile', dict(timeZone=(b or {}).get('timeZone') or 'UTC'))
        fill(I, uid)
        return r

    @api.delete('/v1/demo')
    def end(u=Depends(user)):
        if not u['email'].endswith(DOMAIN):
            items.bad('No presentation is running.', 403)
        s.delete_user(u['id'])
        return dict(ok=True)
