"""Milestone G: expressions and hair movement for many distinct identities on the neutral base.
Identities come from real pipeline output (analysis of synthetic photographs), plus every control at both limits."""
import json, os, subprocess, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); sys.path.insert(0, f'{ROOT}/backend')
import cv2
from person_fit import Engine
E = Engine(); O = f'{ROOT}/phase2-output'
split, n = 'validation', 16
people = {'neutral base': dict(weights={})}
for i in range(1, n + 1):
    try: a = E.analyse(cv2.imread(f'{O}/pop/{split}/{i:03d}.png')); people[f'{split}_{i:03d}'] = a['identity']
    except ValueError: pass
real = list(people)
for k in E.keys: people[k + '+'], people[k + '-'] = dict(weights={k: 1}), dict(weights={k: -1})
B = lambda w: {'X_BlinkLeft': w, 'X_BlinkRight': w, 'X_BlinkLeftMid': 4 * w * (1 - w), 'X_BlinkRightMid': 4 * w * (1 - w)}
eye = [dict(id='open', expression={}), dict(id='closed', expression=B(1)), dict(id='closed+smile', expression={**B(1), 'X_SmileGentle': .5, 'X_LidSmileLeft': 1, 'X_LidSmileRight': 1}), dict(id='closed+up', expression={**B(1), 'X_LookUp': 1})]
mouth = [dict(id=i, expression=x) for i, x in (('rest', {}), ('smile', {'X_SmileGentle': 1}), ('mbp', {'X_LipPress': 1}), ('oo', {'X_LipPucker': 1}), ('ee', {'X_MouthWide': 1}), ('fv', {'X_LowerLipTuck': 1}), ('jaw', {'X_JawOpen': 1}))]
J = [dict(op='faceOnly', on=True), dict(op='leaks', match='K_Eyes', tests=eye, views=[0, 40, -40], people=people, save='phase2-output/p_eyes.json'), dict(op='leaks', match='K_Teeth|K_Tongue', tests=mouth, views=[0, 40], people=people, save='phase2-output/p_mouth.json')]
json.dump(J, open(f'{O}/j_p.json', 'w'))
exe = f'{ROOT}/desktop/node_modules/electron/dist/electron.exe'
r = subprocess.run([exe, 'qa/bench.mjs', '--person', '../phase2-output/j_p.json'], cwd=f'{ROOT}/desktop', capture_output=True, text=True); print(r.stdout[-400:] if r.returncode else '', end='')
A, M = json.load(open(f'{O}/p_eyes.json')), json.load(open(f'{O}/p_mouth.json')); bad, worst = [], {}
for w in people:
    o, c = max(A[w]['open']), max(max(A[w][t]) for t in ('closed', 'closed+smile', 'closed+up')); m = max(max(M[w][t]) for t in ('rest', 'smile', 'mbp', 'oo', 'fv')); d = A[w]['minDet'][0]
    f = [t for t, x in (('lids', c > 10), ('teeth', m > 12), ('fold', d <= .05), ('jaw shut', max(M[w]['jaw']) < 200)) if x]
    worst[w] = dict(open=o, closed=c, teeth=m, jaw=max(M[w]['jaw']), minDet=round(d, 2), guard=A[w]['scale'][0])
    if f: bad.append((w, f, worst[w]))
R = [worst[w] for w in real]
print('%d cases (%d generated people). generated people: max eye px when closed %d (open %d), max teeth px %d, min det %.2f, guard used %d' % (len(people), len(real) - 1, max(r['closed'] for r in R), np.mean([r['open'] for r in R]), max(r['teeth'] for r in R), min(r['minDet'] for r in R), sum(r['guard'] < 1 for r in R)))
print('failures %d' % len(bad)); [print('  ', *b) for b in bad[:12]]
