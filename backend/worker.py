"""One-shot worker: photograph bytes on stdin, one JSON line on stdout, then exit (so MediaPipe holds no memory between uses)."""
import json
import os
import sys

os.environ.setdefault('GLOG_minloglevel', '3')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def main():
    try:
        data = sys.stdin.buffer.read()
        base = sys.argv[1] if len(sys.argv) > 1 else 'feminine'          # chosen by the user, never inferred
        if base not in ('feminine', 'masculine'):
            raise ValueError('Unknown base.')
        from person_fit import Engine
        from photo_analysis import decode
        bgr, fov = decode(data)
        out = dict(ok=True, person=Engine(base).analyse(bgr, fov))
    except ValueError as e:
        out = dict(ok=False, error=str(e))
    except Exception as e:   # never echo image content
        out = dict(ok=False, error=f'The photograph could not be processed ({type(e).__name__}).')
    sys.stdout.write('\n@@RESULT@@' + json.dumps(out) + '\n')


main()
