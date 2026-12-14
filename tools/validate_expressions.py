"""Expression compatibility: eyelid closure, eyeball / teeth / tongue leaks, folding, stretch and expression strength for every fitted
person, every control at both limits, and deliberately harsh combinations. Baseline = the approved character under the same test."""
import json
import os
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path[:0] = [HERE, os.path.join(ROOT, 'backend')]
from fit import Model  # noqa: E402
from glb import Glb  # noqa: E402

M = Model()
ev = json.load(open(f'{ROOT}/phase2-output/eval.json'))
people = {'neutral': {}}
people.update({n: r['runs']['front']['fit']['weights'] for n, r in ev.items()})
HUMAN = {'base.human': M.human}
people['human base'] = {'base.human': 1}
for k in (k for k in M.keys if k != 'base.human'):
    people[k + '+'], people[k + '-'] = {**HUMAN, k: 1}, {**HUMAN, k: -1}
    people['K ' + k + '+'], people['K ' + k + '-'] = {k: 1}, {k: -1}   # on the approved face
people['eyes max'] = {**HUMAN, 'eye.size': 1, 'eye.openness': 1, 'eye.tilt': 1, 'eye.spacing': 1}
people['eyes min'] = {**HUMAN, 'eye.size': -1, 'eye.openness': -1, 'eye.tilt': -1, 'eye.spacing': -1}
people['mouth max'] = {**HUMAN, 'mouth.width': 1, 'lip.upper': 1, 'lip.lower': 1}
people['mouth min'] = {**HUMAN, 'mouth.width': -1, 'lip.upper': -1, 'lip.lower': -1}
B = lambda w: {'X_BlinkLeft': w, 'X_BlinkRight': w, 'X_BlinkLeftMid': 4 * w * (1 - w), 'X_BlinkRightMid': 4 * w * (1 - w)}  # noqa: E731
eye_tests = [dict(id='open', expression={})] + [dict(id=f'blink {w}', expression=B(w)) for w in (.5, .75, 1)]
eye_tests += [dict(id='blink+smile', expression={**B(1), 'X_SmileGentle': .5, 'X_LidSmileLeft': 1, 'X_LidSmileRight': 1})]
eye_tests += [dict(id=f'blink+{g}', expression={**B(1), f'X_Look{g}': 1}) for g in ('Left', 'Right', 'Up', 'Down')]
# the runtime rule (resolveExpression): sideways gaze fades out as the lids close
eye_tests += [dict(id=f'runtime blink {w}+{g}', expression={**B(w), f'X_Look{g}': (1 - w) ** 2}) for w in (.85, .95) for g in ('Left', 'Right')]
mouth_tests = [dict(id='rest', expression={}), dict(id='smile', expression={'X_SmileGentle': 1}), dict(id='press (M/B/P)', expression={'X_LipPress': 1}), dict(id='pucker (oo)', expression={'X_LipPucker': 1}),
               dict(id='wide (ee)', expression={'X_MouthWide': 1}), dict(id='tuck (f/v)', expression={'X_LowerLipTuck': 1}), dict(id='jaw open (ah)', expression={'X_JawOpen': 1})]
jobs = [dict(op='faceOnly', on=True), dict(op='leaks', match='K_Eyes', tests=eye_tests, views=[0, 40, -40], people=people, save='phase2-output/leak_eyes.json'),
        dict(op='leaks', match='K_Teeth|K_Tongue', tests=mouth_tests, views=[0, 40], people=people, save='phase2-output/leak_mouth.json')]
json.dump(jobs, open(f'{ROOT}/phase2-output/j_leak.json', 'w'))
exe = f'{ROOT}/desktop/node_modules/electron/dist/electron.exe'
subprocess.run([exe, 'qa/bench.mjs', '../phase2-output/j_leak.json'], cwd=f'{ROOT}/desktop', check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
E, T = json.load(open(f'{ROOT}/phase2-output/leak_eyes.json')), json.load(open(f'{ROOT}/phase2-output/leak_mouth.json'))

# geometry, computed independently of the renderer
mesh = Glb(f'{ROOT}/assets/master/kannamma_master.glb').meshes()
pr = mesh['K_Body'][0]
X = pr['pos'].astype(float)
head = X[:, 1] > 1.05
ids = np.nonzero(head)[0]
remap = np.full(len(X), -1)
remap[ids] = np.arange(len(ids))
tri = remap[pr['tri'][head[pr['tri']].all(1)]]
X = X[ids]
D = {k: v[ids].astype(float) for k, v in pr['morphs'].items()}


def warp(P, C, jac=False):
    out, det = P.copy(), np.ones(len(P))
    for i in range(0, len(P), 1500):
        u = P[i:i + 1500, None] - M.cen[None]
        d = np.linalg.norm(u, axis=2)
        t = np.clip(1 - d / M.rad, 0, None)
        out[i:i + 1500] += (t ** 4 * (4 * d / M.rad + 1)) @ C
        if jac:
            det[i:i + 1500] = np.linalg.det(np.eye(3) + np.einsum('pc,pcj,ci->pij', -20 * t ** 3 / M.rad ** 2, u, C))
    return out, det


def edges(P):
    return np.concatenate([np.linalg.norm(P[tri[:, a]] - P[tri[:, b]], axis=1) for a, b in ((0, 1), (1, 2), (2, 0))])


e0 = edges(X)
ok = e0 > 3e-4
big = {k: np.nonzero(np.linalg.norm(v, axis=1) > 1e-5)[0] for k, v in D.items()}
rep = {}
for who, w in people.items():
    s_ = E[who]['scale'][0]   # the runtime fold guard
    w = {k: v if k == 'base.human' else v * s_ for k, v in w.items()}
    C = np.tensordot(np.array([w.get(k, 0) for k in M.keys]), M.coef, 1)
    Y, det = warp(X, C, True)
    r = edges(Y)[ok] / e0[ok]
    strength, mind = [], det.min()
    if who == 'neutral' or not who.endswith(('+', '-')):
        for k in ('X_BlinkLeft', 'X_JawOpen', 'X_SmileGentle', 'X_LipPucker', 'X_BrowInnerUp', 'X_MouthWide', 'X_LipPress', 'X_BrowDownLeft'):
            v, dd = warp(X[big[k]] + D[k][big[k]], C, True)
            strength.append(np.linalg.norm(v - Y[big[k]]) / np.linalg.norm(D[k][big[k]]))
            mind = min(mind, dd.min())
    rep[who] = dict(guard=s_, minDet=round(float(mind), 3), stretchMax=round(float(r.max()), 2), stretchMin=round(float(r.min()), 2), strength=[round(float(s), 2) for s in strength])
b = {t: max(E['neutral'][t]) for t in E['neutral'] if t not in ('scale', 'minDet')}
bm = {t: max(T['neutral'][t]) for t in T['neutral'] if t not in ('scale', 'minDet')}
print('baseline eye pixels', E['neutral'])
print('baseline mouth pixels', T['neutral'])
bad = []
for who in people:
    e = {t: max(v) for t, v in E[who].items() if t not in ('scale', 'minDet')}
    m = {t: max(v) for t, v in T[who].items() if t not in ('scale', 'minDet')}
    closed = {t: v for t, v in e.items() if t in ('blink 1', 'blink+smile', 'blink+Up', 'blink+Down')}
    raw_gaze = max(e['blink+Left'], e['blink+Right'])   # defect already in the approved master; the runtime fades gaze out instead
    leak = max(closed.values())
    teeth = max(m[t] for t in m if t in ('rest', 'smile', 'press (M/B/P)', 'pucker (oo)', 'tuck (f/v)') and bm[t] <= 3) if any(bm[t] <= 3 for t in m) else 0
    rep[who].update(rawGazeLeak=raw_gaze, eyeOpen=e['open'], closedLeak=leak, closedLeakPct=round(100 * leak / max(e['open'], 1), 2), mouthClosedLeak=teeth, jawOpen=m['jaw open (ah)'])
    limit = max(b[t] for t in closed) + 8   # pixels, at 512 x 512; the eyes cover about 3800 when open
    fail = [n for n, c in (('lids', leak > limit), ('teeth', teeth > 12), ('fold', rep[who]['minDet'] <= .05), ('jaw', m['jaw open (ah)'] < .4 * bm['jaw open (ah)']),
                           ('runtime gaze', max(v for t, v in e.items() if t.startswith('runtime')) > 1.15 * e['open'] * max(max(v for t, v in b.items() if t.startswith('runtime')), 1) / b['open'] + 12),
                           ('weak', bool(rep[who]['strength']) and min(rep[who]['strength']) < .6)) if c]
    rep[who]['failures'] = fail
    if fail:
        bad.append(who)
    if fail or not who.endswith(('+', '-')):
        print('%-24s' % who, rep[who])
json.dump(rep, open(f'{ROOT}/phase2-output/expression_report.json', 'w'), indent=1)
print('fold guard used in', {p: r['guard'] for p, r in rep.items() if r['guard'] < 1})
print('%d cases, %d with failures: %s' % (len(people), len(bad), bad))
