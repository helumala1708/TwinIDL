"""Where does a face go wrong? Renders each stage of the pipeline for validation people under one light and camera."""
import json, os, pickle, subprocess, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
sys.path[:0] = [HERE, ROOT + '/backend']
from person_fit import Engine, align, shape_features
from photo_analysis import measure
E = Engine(); N = E.lm
REF = align(np.load(f'{ROOT}/phase2-output/pop/reference/truth.npz')['lm'][0], N)
import build_identity_space as B
B.make('diag', 9, 202)
J = json.load(open(f'{ROOT}/phase2-output/pop/diag/jobs_00.json'))
obs = {s['meta']['i']: s for s in pickle.load(open(f'{ROOT}/phase2-output/pop/validation/obs.pkl', 'rb'))}
mat = dict(op='materials', materials=dict(skin=[.45, .28, .21], lips=[.36, .13, .11], iris=[.07, .035, .018], brow=[.03, .016, .011], flush=.35))
hair = dict(op='hairStyle', hair=dict(style='bun'))
d = f'phase2-output/diag22'; jobs = [dict(op='distance', distance=.85), mat]; rows = []
def shot(i, t): return [hair, dict(op='shot', px=360, yaw=0, save=f'{d}/{i}_{t}.png')]
acc = {}
for i in range(1, 9):
    s = obs[i]; x = shape_features(s['det'], s['shape'], 40., E.m['ref']); tr = align(s['truth'], N) - REF; pr = E.predict_shape(x)
    jobs += [dict(op='override', data=J[i * 6]['data'])] + shot(i, '1truth')
    st = {'0neutral': np.zeros_like(tr), '1truth': None}
    for t, (target, gain) in {'2oracle': (tr, 1), '3pred': (pr, 1), '4pred13': (pr, 1.3)}.items():
        w, R, got = E.solve(target, gain); st[t] = got
        jobs += [dict(op='override', data={}), dict(op='person', on=True, weights={k: float(v) for k, v in zip(E.keys, w)}, residual=R.ravel().tolist())] + shot(i, t)
    jobs += [dict(op='override', data={}), dict(op='person', on=True, weights={}, residual=None)] + shot(i, '0neutral')
    rows += [f'{d}/{i}_{t}.png={i} {t}' for t in ('0neutral', '1truth', '2oracle', '3pred', '4pred13')]
    for t, g in st.items(): acc.setdefault(t, []).append(measure(s['truth'] if t == '1truth' else N + g))
json.dump(jobs, open(f'{ROOT}/phase2-output/j_diag22.json', 'w'))
env = dict(os.environ, KP_OUT='dist-qa')
r = subprocess.run([f'{ROOT}/desktop/node_modules/electron/dist/electron.exe', 'qa/bench.mjs', '--person', '--jobs', '../phase2-output/j_diag22.json'], cwd=f'{ROOT}/desktop', capture_output=True, text=True, env=env); print(r.returncode, [l for l in r.stdout.splitlines() if 'FAIL' in l or 'rror' in l][:3], r.stderr[-300:])
print('reference human vs neutral base:'); rm, nm = measure(np.load(f'{ROOT}/phase2-output/pop/reference/truth.npz')['lm'][0]), measure(N)
for k in ('face_width', 'jaw_width', 'lower_jaw_width', 'chin_width', 'mid_cheek', 'eye_width', 'eye_aspect', 'mouth_width', 'upper_lip', 'lower_lip', 'nose_width'):
    print('%-16s ref %.3f neutral %.3f |' % (k, rm[k], nm[k]), *['%s %.3f sd %.3f' % (t, np.mean([m[k] for m in L]), np.std([m[k] for m in L])) for t, L in acc.items() if t[0] != '0'])
subprocess.run([f'{ROOT}/.venv/Scripts/python', 'tools/sheet.py', f'{d}.png', '10', *rows], cwd=ROOT)
from PIL import Image
im = Image.open(f'{ROOT}/{d}.png'); im.thumbnail((2400, 2400)); im.save(f'{ROOT}/{d}.png')
