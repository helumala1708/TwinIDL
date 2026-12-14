"""Calibrate the photo measurements on 48 synthetic people (never the test people): shrinkage slope, residual error, r2."""
import json
import os
import sys

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, 'backend'))
from photo_analysis import analyse, detect, deviation, frontalize, measure  # noqa: E402

F = f'{ROOT}/phase2-output/calib'
truth = json.load(open(f'{F}/truth.json'))
ref = analyse(cv2.imread(f'{F}/reference_front.png'))['measurements']
json.dump(dict(source='synthetic average adult: MPFB feminine macro, equal race mix, no facial targets; measured by the same detector', measurements=ref),
          open(f'{ROOT}/assets/identity/reference-measurements.json', 'w'), indent=1)
gref = measure(np.array(truth['reference']))
X, Y, lost = [], [], 0
for n in truth:
    for t in ('front', 'view2'):
        if n == 'reference':
            continue
        im = cv2.imread(f'{F}/{n}_{t}.png')
        d = detect(im)
        if d is None:
            lost += 1
            continue
        X.append(deviation(measure(frontalize(d, im.shape, 40)), ref))
        Y.append(deviation(measure(np.array(truth[n])), gref))
out = {}
for k in ref:
    x, y = np.array([v[k] for v in X]), np.array([v[k] for v in Y])
    mx, my = x.mean(), y.mean()
    x, y = x - mx, y - my
    s = float(np.clip((x * y).sum() / (x * x).sum(), 0, 1.5))
    r = y - s * x
    out[k] = dict(slope=round(s, 3), intercept=round(float(my - s * mx), 4), residual=round(float(r.std()), 4), r2=round(float(max(0, 1 - r.var() / y.var())), 3), spread=round(float(y.std()), 4))
    print('%-22s slope %.2f residual %.4f spread %.4f r2 %.2f' % (k, s, r.std(), y.std(), out[k]['r2']))
json.dump(dict(people=48, photos=len(X), undetected=lost, measurements=out), open(f'{ROOT}/assets/identity/calibration.json', 'w'), indent=1)
print('photos', len(X), 'undetected', lost)
