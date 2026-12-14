"""What the companion remembers, per user: facts the user approved, and the recent conversation. All of it can be seen, changed and deleted."""
import base64
import json
import queue
import threading
import re
import uuid

from fastapi import Depends
from fastapi.responses import StreamingResponse

import os
from pathlib import Path

from . import chat, cloud, emotion, items, llm, think, trial
from .items import bad, text

MAX, TURNS = 100, 40
SECRET = re.compile(r"\b(pass ?word|passcode|pass ?phrase|pin (?:code|number)?\s*(?:is|:)|otp|cvv|secret key|api key|private key|aadhaa?r|pan (?:card|number)|social security|ssn|passport (?:no|num)|credit card|debit card|account number|ifsc)\b|(?:\d[ -]?){12,19}", re.I)


class Memory:
    def __init__(self, I):  # noqa: E741
        self.I, self.s, self.ram = I, I.s, {}

    def on(self, uid):
        return self.I.profile(uid)['memory']['enabled']

    def facts(self, uid):
        return (self.s.get_doc(uid, 'memories') or {}).get('items', [])

    def check(self, t):
        t = re.sub(r'\s+', ' ', text(t, 'The memory', 200))
        if SECRET.search(t):
            bad('That looks like a password, a number of a card or an identity document. I do not keep those.')
        return t

    def add(self, uid, t):
        if not self.on(uid):
            bad('Memory is switched off.', 409)
        t, f = self.check(t), self.facts(uid)
        if any(x['text'].lower() == t.lower() for x in f):
            return next(x for x in f if x['text'].lower() == t.lower())
        if len(f) >= MAX:
            bad('The memory is full. Delete something first.', 409)
        x = dict(id=str(uuid.uuid4()), text=t, at=items.clock())
        self.s.put_doc(uid, 'memories', dict(items=f + [x]))
        return x

    def edit(self, uid, i, t):
        t, f = self.check(t), self.facts(uid)
        x = next((x for x in f if x['id'] == i), None) or bad('That is not here any more.', 404)
        x['text'] = t
        self.s.put_doc(uid, 'memories', dict(items=f))
        return x

    def forget(self, uid, i=None):
        f = self.facts(uid)
        if i and not any(x['id'] == i for x in f):
            bad('That is not here any more.', 404)
        self.s.put_doc(uid, 'memories', dict(items=[x for x in f if i and x['id'] != i]))

    def turns(self, uid):
        return (self.s.get_doc(uid, 'talk') or {}).get('turns', []) if self.on(uid) else self.ram.get(uid, [])

    def said(self, uid, you, me, secret, open_=False):
        if secret or SECRET.search(you):
            return
        t = (self.turns(uid) + [dict(you=you[:300], me=me[:600], at=items.clock(), **(dict(open=True) if open_ else {}))])
        if self.on(uid):
            self.s.put_doc(uid, 'talk', dict(turns=t[-TURNS:]))
        else:
            self.ram[uid] = t[-4:]      # only while the app runs, so a conversation still makes sense

    def clear(self, uid):
        self.ram.pop(uid, None)
        self.s.delete_doc(uid, 'talk')
        self.s.delete_doc(uid, 'chat')
        think.conversation(self.I).clear(uid)


def mount(api, seal, unseal):
    I, user, body = api.state.items, api.state.user, api.state.body  # noqa: E741
    M = api.state.memory = Memory(I)

    def cfg(uid):
        a = I.profile(uid)['ai']
        if a['provider'] == 'external':
            d, k = I.s.get_doc(uid, 'ai') or {}, I.s.get_doc(uid, 'secret:ai')
            if not d.get('url') or not k:
                return dict(provider='rules')
            try:
                return dict(provider='external', groq=d['url'] == cloud.BASE, url=d['url'], model=d['model'], key=unseal(base64.b64decode(k['v'])).decode())
            except (OSError, ValueError):
                return dict(provider='rules')
        return dict(a) if a['provider'] == 'local' and a['model'] else dict(provider='rules')

    @api.post('/v1/chat')
    def talk(b=Depends(body), u=Depends(user)):
        said, uid, p = text(b.get('text'), 'The message', 500), u['id'], I.profile(u['id'])
        c = cfg(uid)
        mem = [x['text'] for x in M.facts(uid)] if M.on(uid) else []
        r = think.reply(I, uid, said, items.clock(), c, M.turns(uid), mem, lambda w: _try(M, uid, w))
        M.said(uid, said, r['text'], r.get('intent') == 'care', r.get('open'))
        return dict(r, emotion=emotion.decide(said, r), provider=c['provider'] if r.get('by') == 'model' else 'rules', personality=p['companion']['personality'])

    @api.get('/v1/phrases')
    def phrases(u=Depends(user)):
        """what she is likely to say next. `fixed` has nothing personal in it and may be kept as sound; `personal` is prepared and forgotten"""
        p, n = I.profile(u['id'])['companion'], u['name'].split()[0] if u.get('name') else ''
        own = [x for k in ('hello',) for x in chat.LINES[k][p['personality']]]
        fixed = [x for k in ('thanks', 'bye', 'feeling', 'unknown') for x in chat.LINES[k][p['personality']] if '{' not in x]
        fixed += ['Of course.', 'You got it!', 'Noted.', 'I will nudge you.', 'I will remember.', 'Locked in.', 'On my way.', 'Hello!', 'With pleasure.', 'I tried to catch some fog earlier. I mist.', 'Focus ended.', 'When should I remind you?', chat.CAN]
        fixed += [' '.join(y for y in x if y) for k, l in emotion.LINES.items() for x in l] if p['personality'] != 'professional' else [emotion.banter(s, 'professional')[0] for s in ("you're wrong", 'you are lazy', "I don't want to study")]
        c = cfg(u['id'])
        if c['provider'] == 'local':
            threading.Thread(target=llm.LOCAL.warm, args=(c['model'],), daemon=True).start()
        from . import convo, smalltalk
        fixed += ['Okay, I have removed that reminder.', 'That one is already set.', 'That time has already passed.', 'Done.', 'Changed.', 'All right.', 'Okay, no reminder.', 'Sure, I will leave it.', 'Gladly. Which day is it?', 'Gladly. At what time?'] + convo.ASKS + smalltalk.JOKES + [x for k, l in smalltalk.LINES.items() for x in l] + [x for f in convo.Convo.FOLLOW.values() for x in f.values()] + ['How do you feel about it?', 'What worries you most about it?', 'What are you looking forward to most?']
        return dict(fixed=list(dict.fromkeys(fixed)), personal=[x.format(name=n) for x in own])

    @api.post('/v1/chat/stream')
    def talk_stream(b=Depends(body), u=Depends(user)):
        """the same conversation, but each sentence is sent as soon as it exists"""
        said, uid, p = text(b.get('text'), 'The message', 500), u['id'], I.profile(u['id'])
        q = queue.Queue()

        def work():
            try:
                c, fed = cfg(uid), []
                mem = [x['text'] for x in M.facts(uid)] if M.on(uid) else []
                first = emotion.FEEL.get(emotion.act(said))
                r = think.reply(I, uid, said, items.clock(), c, M.turns(uid), mem, lambda w: _try(M, uid, w), lambda t, e, **how: (fed.append(t), q.put(dict(part=t, emotion=first or e, **how))))
                M.said(uid, said, r['text'], r.get('intent') == 'care', r.get('open'))
                M.last = dict(by=r.get('by'), first=cloud.GROQ.first if c.get('groq') else llm.LOCAL.first, text=r['text'], note=r.get('note'))
                q.put(dict(done=dict(r, emotion=emotion.decide(said, r), spoken=len(fed), provider=c['provider'] if r.get('by') == 'model' else 'rules', personality=p['companion']['personality'])))
            except Exception as e:
                q.put(dict(error=getattr(e, 'detail', None) or 'That did not work.'))
            q.put(None)
        threading.Thread(target=work, daemon=True).start()

        def lines():
            while (x := q.get()) is not None:
                yield json.dumps(x) + '\n'
        return StreamingResponse(lines(), media_type='application/x-ndjson')

    @api.get('/v1/memory')
    def see(u=Depends(user)):
        return dict(enabled=M.on(u['id']), items=M.facts(u['id']), turns=M.turns(u['id']))

    @api.post('/v1/memory')
    def add(b=Depends(body), u=Depends(user)):
        return M.add(u['id'], b.get('text'))

    @api.patch('/v1/memory/{i}')
    def edit(i: str, b=Depends(body), u=Depends(user)):
        return M.edit(u['id'], i, b.get('text'))

    @api.delete('/v1/memory/{i}')
    def drop(i: str, u=Depends(user)):
        M.forget(u['id'], i)
        return dict(ok=True)

    @api.delete('/v1/memory')
    def drop_all(u=Depends(user)):
        M.forget(u['id'])
        return dict(ok=True)

    @api.delete('/v1/talk')
    def clear(u=Depends(user)):
        M.clear(u['id'])
        return dict(ok=True)

    @api.get('/v1/ai')
    def ai(u=Depends(user)):
        free = llm.free_mb()
        d = I.s.get_doc(u['id'], 'ai') or {}
        groq = d.get('url') == cloud.BASE
        return dict(groq=dict(cloud.GROQ.status(u['id']), model=d['model'], name=cloud.MODELS.get(d['model'], d['model'])) if groq else None, groqModels=[dict(id=k, name=v) for k, v in cloud.MODELS.items()], trial=trial.STATE, provider=I.profile(u['id'])['ai']['provider'], model=I.profile(u['id'])['ai']['model'], ollama=bool(llm.ollama()), free=free, running=bool(llm.LOCAL.p), last=getattr(M, 'last', {}), models=[dict(m, fits=free >= m['need'] or bool(llm.LOCAL.p)) for m in llm.models()], external=dict(url=d.get('url'), model=d.get('model')) if d.get('url') else None)

    @api.post('/v1/ai')
    def set_external(b=Depends(body), u=Depends(user)):
        url, key, model = text(b.get('url'), 'The address', 200), text(b.get('key'), 'The key', 400), text(b.get('model'), 'The model', 80)
        if not re.fullmatch(r'https://[a-zA-Z0-9.-]+(?::\d{2,5})?(?:/[\w./-]*)?', url):
            bad('The address must start with https://')
        key = key.strip()
        if url.rstrip('/') == cloud.BASE:
            url = cloud.BASE
            if not cloud.KEY.fullmatch(key):
                bad('That does not look like a Groq key. It begins with gsk_')
            if model not in cloud.MODELS:
                bad('Please choose one of the models.')
        elif 'groq.com' in url:
            bad(f'For Groq the address is {cloud.BASE}')
        if b.get('consent') is not True:
            bad('Please confirm that your messages may be sent to this service.')
        I.s.put_doc(u['id'], 'secret:ai', dict(v=base64.b64encode(seal(key.encode())).decode()))
        I.s.put_doc(u['id'], 'ai', dict(url=url, model=model))
        cloud.GROQ.forget(u['id'])
        return dict(ok=True)

    @api.post('/v1/ai/test')
    def test_ai(u=Depends(user)):
        c = stored(u['id'])
        return cloud.GROQ.test(u['id'], c['key'], c['model'])

    @api.post('/v1/ai/model')
    def choose(b=Depends(body), u=Depends(user)):
        stored(u['id'])
        if b.get('model') not in cloud.MODELS:
            bad('Please choose one of the models.')
        I.s.put_doc(u['id'], 'ai', dict(url=cloud.BASE, model=b['model']))
        cloud.GROQ.forget_state(u['id'])
        return dict(ok=True)

    @api.post('/v1/ai/trial')
    def compare(b=Depends(body), u=Depends(user)):
        c = stored(u['id'])
        if b.get('consent') is not True:
            bad('Please confirm first.')
        trial.run(u['id'], c['key'], str(Path(__file__).resolve().parents[2] / 'phase2-output'))
        return dict(ok=True)

    def stored(uid):
        d, k = I.s.get_doc(uid, 'ai') or {}, I.s.get_doc(uid, 'secret:ai')
        if d.get('url') != cloud.BASE or not k:
            bad('Set up Groq first.')
        try:
            return dict(model=d['model'], key=unseal(base64.b64decode(k['v'])).decode())
        except (OSError, ValueError):
            bad('The key cannot be read on this computer. Please enter it again.')

    @api.delete('/v1/ai')
    def drop_external(u=Depends(user)):
        for k in ('secret:ai', 'ai'):
            I.s.delete_doc(u['id'], k)
        cloud.GROQ.forget(u['id'])
        return dict(ok=True)

    @api.post('/v1/ai/stop')
    def stop(u=Depends(user)):
        llm.LOCAL.stop()
        return dict(ok=True)


def _try(M, uid, w):
    try:
        return bool(M.add(uid, w))
    except Exception:
        return False

