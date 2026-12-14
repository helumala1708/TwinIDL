"""Evaluation of photo analysis and fitting on the synthetic people (tools/make_test_faces.py), whose true 3D proportions are known.
  python evaluate_fit.py             -> measure, fit and report; writes phase2-output/eval.json
"""
import json
import os
import sys

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, 'backend'))
from fit import Model, fit  # noqa: E402
from photo_analysis import ADDITIVE, analyse, deviation, measure  # noqa: E402

F = f'{ROOT}/phase2-output/faces'
truth = json.load(open(f'{F}/truth.json'))
img = lambda n, t: cv2.imread(f'{F}/{n}_{t}.png')  # noqa: E731
M = Model()
names = [n for n in truth if n != 'reference']
gt_ref = measure(np.array(truth['reference']))
out, meas = {}, {}
for n in names:
    gt = deviation(measure(np.array(truth[n])), gt_ref)
    out[n] = {'truth': {k: gt[k] for k in M.names}, 'runs': {}}
    for t in ('front', 'turned', 'tilted', 'near'):
        try:
            a = analyse(img(n, t))
        except ValueError as e:
            out[n]['runs'][t] = dict(error=str(e))
            print(n, t, 'REJECTED', e)
            continue
        f = fit(M, a)
        dev = deviation(a['measurements'], M.ref)
        out[n]['runs'][t] = dict(dev={k: dev[k] for k in M.names}, sd={k: a['sd'][k] for k in M.names}, fit=f, pose=a['pose'], skin=a['skin'], warnings=a['warnings'])
json.dump(out, open(f'{ROOT}/phase2-output/eval.json', 'w'))
print('\nmeasured vs true deviation, front photos (correlation across people; error; spread of truth)')
for k in M.names:
    g = np.array([out[n]['truth'][k] for n in names])
    m = np.array([out[n]['runs']['front']['dev'][k] for n in names])
    v = np.array([out[n]['runs']['front']['fit']['proportions'][M.names.index(k)]['avatar'] for n in names])
    sd = np.mean([out[n]['runs']['front']['sd'][k] for n in names])
    print('%-17s r(meas,true) %5.2f  r(avatar,true) %5.2f  err %.3f  spread %.3f  claimed sd %.3f' % (k, np.corrcoef(g, m)[0, 1], np.corrcoef(g, v)[0, 1], np.sqrt(np.mean((m - g) ** 2)), g.std(), sd))
print('\nweights (front)')
for i, key in enumerate(M.keys):
    if key == 'base.human':
        continue
    print('%-16s' % key, ' '.join('%6.2f' % out[n]['runs']['front']['fit']['weights'][key] for n in names))
for n in names:
    print(n, {t: (r.get('fit', {}).get('residual'), r.get('fit', {}).get('foldScale')) for t, r in out[n]['runs'].items()}, {k: round(v) for k, v in out[n]['runs'].get('tilted', {}).get('pose', {}).items()})
# identification: nearest true person from each avatar's proportions
KN = [k for k in M.names if M.cal.get(k, {}).get('r2', 1) >= .5]   # chosen on the calibration people only
print('reliable measurements', len(KN), 'of', len(M.names))
Z = np.array([[out[n]['truth'][k] for k in KN] for n in names])
s = Z.std(0)
tot = hit = 0
for n in names:
    for t, r in out[n]['runs'].items():
        if 'fit' in r:
            v = np.array([p['avatar'] for p in r['fit']['proportions'] if p['name'] in KN])
            tot += 1
            hit += names[int(np.argmin((((Z - v) / s) ** 2).sum(1)))] == n
print('closest-person test: %d/%d avatars are nearest to their own source person (chance 1/%d)' % (hit, tot, len(names)))
W = {(n, t): np.array(list(r['fit']['weights'].values())) for n in names for t, r in out[n]['runs'].items() if 'fit' in r}
same = [np.linalg.norm(a - b) for (n, t), a in W.items() for (n2, t2), b in W.items() if n == n2 and t < t2]
diff = [np.linalg.norm(a - b) for (n, t), a in W.items() for (n2, t2), b in W.items() if n < n2]
print('weight distance: same person, different photo %.2f (max %.2f); different people %.2f (min %.2f)' % (np.mean(same), max(same), np.mean(diff), min(diff)))
