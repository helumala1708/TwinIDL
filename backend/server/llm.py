"""Language model providers. Nothing is downloaded here, ever, and nothing starts until a conversation needs it.

local     the user's own Ollama and a model they already have, run privately on a free port as a child of this server.
external  an OpenAI-compatible address the user typed in, with their own key. Off unless they switch it on; https only.
rules     no model: chat.py answers (always available, also when a model fails).
"""
import ctypes
import json
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from ctypes import wintypes

SMALL = ('qwen3:0.6b',)      # so small that it needs its own way of being asked (small.py)
IDLE = 120          # seconds without a question before the model leaves memory
FLOOR_MB = 300      # below this the model is closed at once, so the app never is
MARGIN_MB = 350     # what must stay free beside the model


class Unavailable(Exception):
    pass


def free_mb():
    if sys.platform != 'win32':
        return 1 << 20

    class M(ctypes.Structure):
        _fields_ = [('n', wintypes.DWORD), ('load', wintypes.DWORD)] + [(k, ctypes.c_ulonglong) for k in ('total', 'avail', 'tp', 'ap', 'tv', 'av', 'ax')]
    m = M()
    m.n = ctypes.sizeof(m)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
    return m.avail >> 20


def job():
    """a Windows job holding only the process put into it; Windows ends that process when this server goes, however it goes"""
    class B(ctypes.Structure):
        _fields_ = [('a', ctypes.c_int64), ('b', ctypes.c_int64), ('flags', wintypes.DWORD), ('c', ctypes.c_size_t), ('d', ctypes.c_size_t), ('e', wintypes.DWORD), ('f', ctypes.c_size_t), ('g', wintypes.DWORD), ('h', wintypes.DWORD)]

    class X(ctypes.Structure):
        _fields_ = [('b', B), ('io', ctypes.c_uint64 * 6), ('m', ctypes.c_size_t * 4)]
    k = ctypes.WinDLL('kernel32', use_last_error=True)
    k.CreateJobObjectW.restype = wintypes.HANDLE
    k.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    k.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    k.CloseHandle.argtypes = [wintypes.HANDLE]
    j = k.CreateJobObjectW(None, None)
    x = X()
    x.b.flags = 0x2000
    if not j or not k.SetInformationJobObject(j, 9, ctypes.byref(x), ctypes.sizeof(x)):
        raise Unavailable('The language model could not be started safely.')
    return k, j


def post(url, body, timeout, headers=None):
    r = urllib.request.Request(url, json.dumps(body).encode(), {'Content-Type': 'application/json', **(headers or {})})
    try:
        with urllib.request.urlopen(r, timeout=timeout) as x:
            return json.loads(x.read())
    except (urllib.error.URLError, OSError, ValueError) as e:
        raise Unavailable('The language model did not answer.') from e


def post_stream(url, body, timeout, headers=None):
    """the pieces of an answer as they are written: Ollama's lines, or server-sent events"""
    r = urllib.request.Request(url, json.dumps(body).encode(), {'Content-Type': 'application/json', **(headers or {})})
    end = time.time() + timeout
    try:
        with urllib.request.urlopen(r, timeout=timeout) as x:
            for line in x:
                if time.time() > end:
                    raise Unavailable('The language model did not answer.')
                line = line.decode('utf8', 'replace').strip()
                if line.startswith('data:'):
                    line = line[5:].strip()
                if not line or line == '[DONE]':
                    continue
                j = json.loads(line)
                yield (j.get('message') or {}).get('content') or ((j.get('choices') or [{}])[0].get('delta') or {}).get('content') or ''
    except (urllib.error.URLError, OSError, ValueError) as e:
        raise Unavailable('The language model did not answer.') from e


def ollama():
    p = shutil.which('ollama') or os.path.join(os.environ.get('LOCALAPPDATA', ''), 'Programs', 'Ollama', 'ollama.exe')
    return p if os.path.isfile(p) else None


def models():
    """what is already on this computer, read from Ollama's own list on disk; nothing is started to find out"""
    root = os.environ.get('OLLAMA_MODELS') or os.path.join(os.path.expanduser('~'), '.ollama', 'models')
    base, out, seen = os.path.join(root, 'manifests', 'registry.ollama.ai', 'library'), [], set()
    for d, _, files in sorted(os.walk(base)):
        for f in sorted(files):
            try:
                m = json.load(open(os.path.join(d, f), encoding='utf8'))
                w = [x for x in m['layers'] if x['mediaType'].endswith('.model')][0]
            except (OSError, ValueError, KeyError, IndexError):
                continue
            if w['digest'] in seen:
                continue
            seen.add(w['digest'])
            out.append(dict(id=f'{os.path.relpath(d, base)}:{f}'.replace(os.sep, '/'), mb=w['size'] >> 20, need=673 + MARGIN_MB if f'{os.path.basename(d)}:{f}' in SMALL else int((w['size'] >> 20) * 1.15) + 250 + MARGIN_MB))      # the small one was measured: 673 MB at its peak
    return out


class Local:
    """one model at a time, for the whole server"""

    def __init__(self):
        self.p = self.port = self.kj = None
        self.first = None       # ms to the first token of the last answer
        self.lock, self.used, self.model = threading.Lock(), 0, None

    def start(self, need):
        if self.p and self.p.poll() is None:
            return
        exe = ollama()
        if not exe:
            raise Unavailable('Ollama is not installed on this computer.')
        if free_mb() < need:
            raise Unavailable('There is not enough free memory for the language model just now.')
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            self.port = s.getsockname()[1]
        # the user's model library is only read: pruning is off, and nothing here ever pulls, creates or deletes a model
        env = dict(os.environ, OLLAMA_HOST=f'127.0.0.1:{self.port}', OLLAMA_NOPRUNE='1', OLLAMA_NO_CLOUD='1', OLLAMA_NOHISTORY='1', OLLAMA_MAX_LOADED_MODELS='1', OLLAMA_NUM_PARALLEL='1', OLLAMA_KEEP_ALIVE=f'{IDLE}s')
        self.kj = job()
        self.p = subprocess.Popen([exe, 'serve'], env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=0x08000000)
        if not self.kj[0].AssignProcessToJobObject(self.kj[1], int(self.p._handle)):
            self.p.kill()
            raise Unavailable('The language model could not be started safely.')
        for _ in range(100):
            try:
                urllib.request.urlopen(f'http://127.0.0.1:{self.port}/api/version', timeout=1).read()
                break
            except OSError:
                time.sleep(.1)
        else:
            self._stop()
            raise Unavailable('The language model did not start.')
        threading.Thread(target=self._idle, daemon=True).start()

    def _idle(self):
        while self.p:
            time.sleep(5)
            with self.lock:
                if self.p and (time.time() - self.used > IDLE or free_mb() < FLOOR_MB):
                    self._stop()

    def _stop(self):
        p, kj, self.p, self.kj = self.p, self.kj, None, None
        if kj:
            kj[0].CloseHandle(kj[1])        # ends the child in the job and what it started, and nothing else
        if p:
            try:
                p.wait(5)
            except subprocess.TimeoutExpired:
                pass

    def stop(self):
        with self.lock:
            self._stop()

    def stream(self, model, system, turns, limit=130, timeout=45, fmt=None, temp=.5):
        m = next((x for x in models() if x['id'] == model), None)
        if not m:
            raise Unavailable('The chosen language model is not on this computer.')
        with self.lock:
            self.used = time.time() + timeout
            try:
                t0, self.first = time.time(), None
                self.start(m['need'])
                for piece in post_stream(f'http://127.0.0.1:{self.port}/api/chat', dict(model=model, stream=True, keep_alive=f'{IDLE}s', messages=[dict(role='system', content=system)] + turns, options=dict(temperature=temp, top_p=.8, top_k=20, repeat_penalty=1.1, num_ctx=1024 if model.startswith(SMALL) else 2048, num_predict=limit, num_thread=4), **(dict(think=False) if model.startswith('qwen3') else {}), **(dict(format=fmt) if fmt else {})), timeout):
                    if free_mb() < FLOOR_MB:
                        raise Unavailable('The computer ran low on memory, so the language model was closed.')
                    if piece and self.first is None:
                        self.first = round((time.time() - t0) * 1000)
                    yield piece
            except Unavailable:
                self._stop()        # a model that is too slow is ended, so the next question does not wait behind it
                raise
            finally:
                self.used = time.time()

    def warm(self, model):
        """loads the model before the first question, if it fits"""
        try:
            for _ in self.stream(model, '', [dict(role='user', content='Hi')], limit=1):
                pass
        except Unavailable:
            pass

    def ask(self, *a, **k):
        return ''.join(self.stream(*a, **k))


LOCAL = Local()


def external(url, key, model, system, turns, limit=300, timeout=30):
    if not url.startswith('https://'):
        raise Unavailable('The address must start with https://')
    r = post(url.rstrip('/') + '/chat/completions', dict(model=model, temperature=.4, max_tokens=limit, messages=[dict(role='system', content=system)] + turns), timeout, {'Authorization': 'Bearer ' + key})
    try:
        return r['choices'][0]['message']['content']
    except (KeyError, IndexError, TypeError):
        raise Unavailable('The language model gave no answer.') from None


def external_stream(url, key, model, system, turns, limit=300, timeout=30):
    if not url.startswith('https://'):
        raise Unavailable('The address must start with https://')
    yield from post_stream(url.rstrip('/') + '/chat/completions', dict(model=model, temperature=.4, max_tokens=limit, stream=True, messages=[dict(role='system', content=system)] + turns), timeout, {'Authorization': 'Bearer ' + key})
