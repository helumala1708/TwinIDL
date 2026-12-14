"""Local API. Listens on 127.0.0.1 only, on a random port, and answers only to the Electron main process that started it."""
import hmac
import json
import os
import sys
import threading
import time

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

from .auth import AuthError, LocalAuth
from .profile import DEFAULT_PROFILE, clean_profile
from .store import Store

DOCS = {'humantests': 20_000, 'avatar': 600_000, 'personal': 600_000, 'wardrobe': 200_000}


def create(path, secret):
    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    store = Store(path)
    auth = LocalAuth(store)
    api.state.store, api.state.auth = store, auth

    @api.middleware('http')
    async def guard(req: Request, call):
        if not hmac.compare_digest(req.headers.get('x-kannamma-secret', ''), secret):
            return JSONResponse({'error': 'forbidden'}, 403)
        if int(req.headers.get('content-length') or 0) > 1_000_000:
            return JSONResponse({'error': 'That is too large.'}, 413)
        return await call(req)

    @api.exception_handler(AuthError)
    async def auth_error(_, e):
        return JSONResponse({'error': str(e)}, e.status)

    @api.exception_handler(HTTPException)
    async def http_error(_, e):
        return JSONResponse({'error': e.detail}, e.status_code)

    @api.exception_handler(Exception)
    async def other(_, e):
        print('server error', type(e).__name__, file=sys.stderr)          # never log contents
        return JSONResponse({'error': 'Something went wrong. Nothing was changed.'}, 500)

    def token(req: Request):
        h = req.headers.get('authorization', '')
        return h[7:] if h.startswith('Bearer ') else ''

    def user(req: Request):
        u = auth.session(token(req))
        if not u:
            raise HTTPException(401, 'Please log in.')
        return u
    api.state.user = user

    async def body(req: Request):
        try:
            b = json.loads(await req.body() or b'{}')
        except ValueError:
            raise HTTPException(400, 'That could not be read.') from None
        if not isinstance(b, dict):
            raise HTTPException(400, 'That could not be read.')
        return b
    api.state.body = body

    @api.get('/v1/health')
    def health():
        return dict(ok=True, users=store.q('SELECT COUNT(*) n FROM users')[0]['n'])

    @api.post('/v1/auth/register')
    def register(b: dict = Depends(body)):
        if str(b.get('email', '')).strip().lower().endswith('@demo.invalid'):
            raise HTTPException(400, 'Please use your own email address.')      # that name is for presentations, and is emptied
        r = auth.register(b.get('email'), b.get('password'), b.get('name'))
        store.put_doc(r['user']['id'], 'profile', clean_profile(dict(DEFAULT_PROFILE, timeZone=b.get('timeZone') or 'UTC')))
        return r

    @api.post('/v1/auth/login')
    def login(b: dict = Depends(body)):
        return auth.login(b.get('email'), b.get('password'))

    @api.post('/v1/auth/logout')
    def logout(req: Request):
        auth.logout(token(req))
        return dict(ok=True)

    @api.get('/v1/me')
    def me(u: dict = Depends(user)):
        return dict(user=u, profile=clean_profile(store.get_doc(u['id'], 'profile') or {}))

    @api.patch('/v1/me')
    def edit(b: dict = Depends(body), u: dict = Depends(user)):
        if 'name' in b:
            auth.rename(u['id'], b['name'])
        if 'profile' in b:
            old = store.get_doc(u['id'], 'profile') or {}
            store.put_doc(u['id'], 'profile', clean_profile({**old, **b['profile']}) if isinstance(b['profile'], dict) else clean_profile(old))
        return dict(user=auth.user(u['id']), profile=clean_profile(store.get_doc(u['id'], 'profile') or {}))

    @api.post('/v1/me/password')
    def password(b: dict = Depends(body), u: dict = Depends(user)):
        return auth.change_password(u['id'], b.get('old'), b.get('new'))

    @api.post('/v1/me/export')
    def export(u: dict = Depends(user)):
        return store.export_user(u['id'])

    @api.post('/v1/me/delete')
    def remove(b: dict = Depends(body), u: dict = Depends(user)):
        if not auth.verify(u['id'], b.get('password')):
            raise HTTPException(401, 'The password is not right.')
        store.delete_user(u['id'])
        return dict(ok=True)

    @api.get('/v1/docs/{key}')
    def get_doc(key: str, u: dict = Depends(user)):
        if key not in DOCS:
            raise HTTPException(404, 'Unknown document.')
        return dict(value=store.get_doc(u['id'], key))

    @api.put('/v1/docs/{key}')
    def put_doc(key: str, b: dict = Depends(body), u: dict = Depends(user)):
        v = b.get('value')
        if key not in DOCS or not isinstance(v, dict):
            raise HTTPException(404, 'Unknown document.')
        if len(json.dumps(v)) > DOCS[key]:
            raise HTTPException(413, 'That is too large.')
        store.put_doc(u['id'], key, v)
        return dict(ok=True)

    @api.delete('/v1/docs/{key}')
    def del_doc(key: str, u: dict = Depends(user)):
        if key not in DOCS:
            raise HTTPException(404, 'Unknown document.')
        store.delete_doc(u['id'], key)
        return dict(ok=True)
    from . import features
    features.mount(api)
    from . import demo
    demo.mount(api, auth)
    return api


def main():
    import uvicorn
    from . import windows
    from .items import Items
    Items.sense = staticmethod(windows.foreground)
    path, secret = sys.argv[1], os.environ.pop('KANNAMMA_SECRET')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    cfg = uvicorn.Config(create(path, secret), host='127.0.0.1', port=0, log_level='critical', access_log=False, lifespan='off', http='h11', ws='none')
    srv = uvicorn.Server(cfg)

    def parent_gone():               # the pipe from Electron closes when Electron does: then this process leaves by itself
        sys.stdin.buffer.read()
        srv.should_exit = True
    threading.Thread(target=parent_gone, daemon=True).start()

    def announce():
        for _ in range(600):
            if srv.started and srv.servers:
                print('@@READY@@', srv.servers[0].sockets[0].getsockname()[1], flush=True)
                return
            time.sleep(.05)
    threading.Thread(target=announce, daemon=True).start()
    srv.run()


if __name__ == '__main__':
    main()
