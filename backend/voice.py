"""The natural voice worker (Kokoro-82M, on this computer). Started on demand; ends when its input closes or after a long silence (first argument, seconds).
stdin: {"id", "text", "voice", "rate", "low"?, "tail"?, "emo"?} per line, {"cancel": id} (what was asked up to there is no longer wanted) or {"warm": voice}. stdout: {"id", "ok", "pcm" (base64, 16-bit mono 24 kHz), "voice"} per line. Nothing is written to disk.
An unknown voice is an error here, never another voice."""
import base64
import ctypes
import json
import os
import queue
import itertools
import sys
import threading

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import delivery  # noqa: E402

DIR = os.path.join(os.path.dirname(HERE), 'models', 'kokoro')
RATE, IDLE = 24000, int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 45


def full_power():
    """Windows slows hidden background processes down to save energy (measured here: 2.5 times). A voice that is being waited for is not background work."""
    if sys.platform != 'win32':
        return

    class P(ctypes.Structure):
        _fields_ = [('version', ctypes.c_ulong), ('control', ctypes.c_ulong), ('state', ctypes.c_ulong)]
    p = P(1, 1, 0)
    ctypes.windll.kernel32.SetProcessInformation(ctypes.c_void_p(-1), 4, ctypes.byref(p), ctypes.sizeof(p))


def trim(a, tail=.14):
    """the model pads every sentence with silence, which turns into unnatural pauses; a short natural gap is kept"""
    n = RATE // 100
    e = np.sqrt(np.convolve(a * a, np.ones(n) / n, 'same'))
    on = np.flatnonzero(e > max(.004, .02 * e.max()))
    if not len(on):
        return a
    a = a[max(0, on[0] - int(.03 * RATE)):on[-1] + int(tail * RATE)].copy()
    f = min(len(a) // 2, int(.01 * RATE))
    a[:f] *= np.linspace(0, 1, f)
    a[-f:] *= np.linspace(1, 0, f)
    return a


class Voice:
    def __init__(self):
        import onnxruntime as ort
        o = ort.SessionOptions()
        o.intra_op_num_threads, o.log_severity_level = min(4, os.cpu_count() or 2), 4
        o.add_session_config_entry('session.dynamic_block_base', '4')      # fast and slow cores share the work by what they manage, not in equal parts
        self.s = ort.InferenceSession(os.path.join(DIR, 'model_quantized.onnx'), o, providers=['CPUExecutionProvider'])
        self.vocab = json.load(open(os.path.join(DIR, 'tokenizer.json'), encoding='utf8'))['model']['vocab']
        self.g, self.styles = {}, {}

    def load(self, voice):
        if voice not in self.styles:
            self.styles[voice] = np.fromfile(os.path.join(DIR, 'voices', voice + '.bin'), np.float32).reshape(-1, 1, 256)
        return self.styles[voice]

    def say(self, text, voice, rate=1.0, tail=.14, opts=None, emo=''):
        f = os.path.join(DIR, 'voices', voice + '.bin')
        if not voice.replace('_', '').isalnum() or not os.path.isfile(f):
            raise KeyError('that voice is not installed')
        self.load(voice)
        gb = voice[0] == 'b'
        if gb not in self.g:
            from g2p import G2P
            self.g[gb] = G2P(DIR, gb)
        ids = [self.vocab[c] for c in self.g[gb](text[:400]) if c in self.vocab][:500]
        if not ids:
            return np.zeros(0, np.float32)
        p = delivery.plan(emo)
        style = delivery.bend(self.load(voice), len(ids), voice, self.load, p) if p else self.styles[voice][len(ids)]
        speed = min(1.6, max(.5, rate * (1 + p['rate']))) if p else rate
        a = trim(self.s.run(None, {'input_ids': [[0, *ids, 0]], 'style': style, 'speed': np.array([speed], np.float32)}, opts)[0].reshape(-1), tail)
        return delivery.finish(a, p) if p else a


def main():
    full_power()
    q, count, dead, now = queue.PriorityQueue(), itertools.count(), [0], dict(id=None, opts=None, low=False)

    def read():
        for line in sys.stdin:
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if 'cancel' in r:
                dead[0] = max(dead[0], int(r['cancel']))
                if now['id'] is not None and now['id'] <= dead[0] and now['opts'] is not None:
                    now['opts'].terminate = True      # what is being made for an interrupted line is dropped at once
                continue
            q.put((2 if r.get('low') else 0, next(count), r))
            if not r.get('low') and now['low'] and now['opts'] is not None:
                now['opts'].terminate = True      # somebody is waiting: what was only being prepared comes later
        os._exit(0)
    threading.Thread(target=read, daemon=True).start()
    v = None
    while True:
        try:
            _, _, r = q.get(timeout=IDLE)
        except queue.Empty:
            return
        try:
            if v is None:
                v = Voice()
            if 'warm' in r:
                v.say('Hello.', str(r['warm']))
                out = {}
                continue
            if not r.get('low') and r['id'] <= dead[0]:
                raise InterruptedError
            import onnxruntime as ort
            o = ort.RunOptions()
            now.update(id=None if r.get('low') else r['id'], opts=o, low=bool(r.get('low')))
            a = v.say(str(r['text']), str(r['voice']), float(min(1.6, max(.5, r.get('rate', 1)))), float(min(.3, max(.02, r.get('tail', .14)))), o, r.get('emo', ''))
            out = dict(id=r['id'], ok=True, voice=r['voice'], pcm=base64.b64encode((np.clip(a, -1, 1) * 32767).astype('<i2').tobytes()).decode())
        except Exception as e:
            out = dict(id=r.get('id'), ok=False, error=type(e).__name__)
            if r.get('low') and now['opts'] is not None and now['opts'].terminate and r.get('tries', 0) < 4:
                q.put((2, next(count), dict(r, tries=r.get('tries', 0) + 1)))
                out = {}
        finally:
            now.update(id=None, opts=None, low=False)
        if out.get('id') is None:
            continue
        sys.stdout.write('@@' + json.dumps(out) + '\n')
        sys.stdout.flush()


if __name__ == '__main__':
    main()
