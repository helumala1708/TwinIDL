"""Shared: render a list of (label, jobs, shot options) on one sheet with the app's own renderer."""
import json
import os
import subprocess

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAT = dict(op='materials', materials=dict(skin=[.45, .28, .21], lips=[.36, .13, .11], iris=[.07, .035, .018], brow=[.03, .016, .011], flush=.35))


def bench(jobs, name='look', timeout=1500):
    """runs a job list; bench output is returned"""
    f = f'{ROOT}/phase2-output/j_{name}.json'
    json.dump(jobs, open(f, 'w'))
    r = subprocess.run([f'{ROOT}/desktop/node_modules/electron/dist/electron.exe', 'qa/bench.mjs', '--person', *(['--masculine'] if os.environ.get('KP_BASE') == 'masculine' else []), '--jobs', f'../phase2-output/j_{name}.json'], cwd=f'{ROOT}/desktop', capture_output=True, text=True, env=dict(os.environ, KP_OUT='dist-qa'), timeout=timeout)
    if r.returncode or 'FAILED' in r.stderr:
        print('BENCH', r.returncode, r.stdout[-800:], r.stderr[-800:])
    return r


def run(jobs, dirname, cols, px=360, maxw=2000, head=()):
    J, rows = list(head), []
    for label, ops, kw in jobs:
        f = f'phase2-output/{dirname}/{label.replace(" ", "_")}.png'
        J += list(ops) + [dict(op='shot', px=px, save=f, **kw)]
        rows.append(f'{f}={label}')
    r = bench(J)
    subprocess.run([f'{ROOT}/.venv/Scripts/python', 'tools/sheet.py', f'phase2-output/{dirname}.png', str(cols), *rows], cwd=ROOT)
    f = f'{ROOT}/phase2-output/{dirname}.png'
    im = Image.open(f)
    im.thumbnail((maxw, maxw))
    im.save(f)
    return r
