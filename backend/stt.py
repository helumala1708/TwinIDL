"""Local speech recognition: 16 kHz mono 16-bit samples on stdin, one JSON line on stdout when they end, then exit. Nothing is written or sent.
The samples are heard as they arrive, so almost everything is understood before the user has finished speaking."""
import json
import os
import sys


def full_power():
    """not slowed down as background work: the user is waiting"""
    if sys.platform == 'win32':
        import ctypes

        class P(ctypes.Structure):
            _fields_ = [('version', ctypes.c_ulong), ('control', ctypes.c_ulong), ('state', ctypes.c_ulong)]
        p = P(1, 1, 0)
        ctypes.windll.kernel32.SetProcessInformation(ctypes.c_void_p(-1), 4, ctypes.byref(p), ctypes.sizeof(p))


def main():
    try:
        full_power()
        import vosk
        vosk.SetLogLevel(-1)
        root = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'models')
        d = next((os.path.join(root, x) for x in sorted(os.listdir(root)) if x.startswith('vosk-model') and os.path.isdir(os.path.join(root, x))), None)
        if not d:
            raise FileNotFoundError
        r = vosk.KaldiRecognizer(vosk.Model(d), 16000)
        r.SetWords(True)
        odd = bytearray()
        parts = []
        while True:
            b = sys.stdin.buffer.read1(8000)
            if not b:
                break
            odd += b
            n = len(odd) // 2 * 2
            if n and r.AcceptWaveform(bytes(odd[:n])):
                parts.append(json.loads(r.Result()))
            del odd[:n]
        parts.append(json.loads(r.FinalResult()))
        w = [k for x in parts for k in x.get('result', [])]
        x = dict(text=' '.join(x['text'] for x in parts if x.get('text')))
        out = dict(ok=True, text=x.get('text', ''), confidence=round(sum(k['conf'] for k in w) / len(w), 2) if w else 0)
    except (ImportError, FileNotFoundError) as e:
        print(repr(e), file=sys.stderr)
        out = dict(ok=False, error='Speech recognition is not installed (see README).')
    except Exception as e:
        out = dict(ok=False, error=f'That could not be understood ({type(e).__name__}).')
    sys.stdout.write('\n@@RESULT@@' + json.dumps(out) + '\n')


main()
