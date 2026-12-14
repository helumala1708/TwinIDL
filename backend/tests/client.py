"""Calls the API in-process, without a network or extra packages."""
import asyncio
import json


class Client:
    def __init__(self, api, secret):
        self.api, self.secret = api, secret

    def call(self, method, path, body=None, token=None):
        raw, sent = json.dumps(body).encode() if body is not None else b'', []
        path, _, q = path.partition('?')
        head = [(b'x-kannamma-secret', self.secret.encode()), (b'content-length', str(len(raw)).encode()), (b'content-type', b'application/json')] + ([(b'authorization', b'Bearer ' + token.encode())] if token else [])

        got = []

        async def receive():
            if got:
                await asyncio.sleep(3600)      # the client stays connected and sends nothing more
            got.append(1)
            return dict(type='http.request', body=raw, more_body=False)

        async def send(m):
            sent.append(m)

        async def go():
            await self.api(dict(type='http', asgi=dict(version='3.0'), http_version='1.1', method=method, path=path, raw_path=path.encode(), query_string=q.encode(), headers=head, scheme='http', server=('127.0.0.1', 1), client=('127.0.0.1', 2), root_path=''), receive, send)
        try:
            asyncio.run(go())
        except Exception:      # the app answers 500 and re-raises
            pass
        data = b''.join(m.get('body', b'') for m in sent if m['type'] == 'http.response.body')
        return next(m['status'] for m in sent if m['type'] == 'http.response.start'), json.loads(data or b'null')

    def get(self, p, t=None): return self.call('GET', p, None, t)
    def post(self, p, b, t=None): return self.call('POST', p, b, t)
    def put(self, p, b, t=None): return self.call('PUT', p, b, t)
    def patch(self, p, b, t=None): return self.call('PATCH', p, b, t)
    def delete(self, p, t=None): return self.call('DELETE', p, None, t)
