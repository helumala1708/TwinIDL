"""Categorise every shape key of the master and check that the dump matches the exported GLB.
Writes contracts/avatar/shape-key-audit.json."""
import collections
import json
import os
import re
import sys

import numpy as np
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from glb import Glb  # noqa: E402

ROOT = os.path.dirname(HERE)
d = np.load(f'{ROOT}/phase2-output/master_keys.npz')
names = [str(x) for x in d['names']]
D, fin, vals = d['D'], d['final'], d['vals']
g = Glb(f'{ROOT}/assets/master/kannamma_master.glb').meshes()['K_Body'][0]['pos']
dist, idx = cKDTree(fin).query(np.c_[g[:, 0], -g[:, 2], g[:, 1]])
print('export match: %d GLB vertices, %d within 0.01 mm, median %.4f mm, max %.3f mm' % (len(g), (dist < 1e-5).sum(), np.median(dist) * 1e3, dist.max() * 1e3))
chin = fin[idx][:, 2].max() - 0.26


def categorise(n, L):
    mv = L > 2e-5
    if n.startswith('X_'):
        return ('Corrective', 'blink corrective') if n.endswith('Mid') else ('Helper', 'lip shape option, not an expression') if 'LipOpt' in n else ('Expression', 'expression target')
    if not mv.any():
        return 'Helper', 'no geometric effect'
    if n.startswith('$md'):
        return 'Body proportions', 'MPFB macro: moves head and body together'
    if re.search(r'neck|arm|leg|foot|hand|torso|hip|breast|buttock|stomach|pelvis|shoulder|waist|bust|thigh|calf|knee|ankle|wrist|finger|measure', n, re.I) and 'Chin' not in n:
        return 'Body proportions', 'body target or neck fit'
    if re.match(r'^([lr]-)?(head|forehead|cheek|chin|eye|eyebrows|nose|mouth|ear)-', n):
        return 'Identity', 'native MPFB facial target'
    if re.search(r'smooth|fix|seal|weld|corr|clear|back|restore|bind|hide', n, re.I):
        return 'Corrective', 'custom repair of the approved face'
    if not np.isin(np.nonzero(mv)[0], idx).any():
        return 'Helper', 'moves only vertices that are not exported'
    if 'Chin' in n:
        return 'Unsupported', 'custom sculpt that forms the approved look; must keep its value'
    if (fin[mv][:, 2] > chin).mean() < 0.5:
        return 'Body proportions', 'custom key, mostly below the head'
    return 'Unsupported', 'custom sculpt that forms the approved look; must keep its value'


rows = []
for k, n in enumerate(names):
    L = np.linalg.norm(D[k], axis=1)
    c, why = categorise(n, L)
    rows.append(dict(name=n, category=c, reason=why, reuse=c == 'Identity', value=round(float(vals[k]), 3), muted=bool(d['mute'][k]),
                     maxMm=round(float(L.max() * 1e3), 2), vertices=int((L > 2e-5).sum())))
fl = D.reshape(len(D), -1)
nn = np.linalg.norm(fl, axis=1)
nn[nn == 0] = 1
C = (fl @ fl.T) / np.outer(nn, nn)
dup = [(names[a], names[b], round(float(C[a, b]), 4)) for a in range(len(names)) for b in range(a + 1, len(names)) if C[a, b] > 0.995]
non = [r for r in rows if not r['name'].startswith('X_')]
counts = dict(collections.Counter(r['category'] for r in non))
json.dump(dict(source='assets/master/kannamma_master.blend, object Human', note='Measurements are exact; categories are assigned by rule from the name and the measured region. The Basis key is excluded.',
               nonExpressionCounts=counts, expressionPrefixKeys=len(rows) - len(non), nearDuplicates=dup, keys=rows),
          open(f'{ROOT}/contracts/avatar/shape-key-audit.json', 'w'), indent=1)
print(len(non), counts, 'X_ keys', len(rows) - len(non))
print('near-duplicates', dup)
for c in ('Unsupported', 'Corrective', 'Helper', 'Body proportions', 'Identity'):
    print(f'-- {c}:', ', '.join(f"{r['name']}={r['value']}" for r in non if r['category'] == c and not r['name'].startswith('$')))
