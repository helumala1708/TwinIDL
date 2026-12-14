"""Independent check on pixels: photograph each generated avatar (front render), measure it with the detector, and ask which input person
it is closest to. Nothing here reads the weights. Hair, clothes and stylisation are in the picture, so this is a hard test."""
import itertools, json, os, sys
import cv2, numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, f'{ROOT}/backend')
from photo_analysis import detect, deviation, frontalize, measure  # noqa: E402
ev = json.load(open(f'{ROOT}/phase2-output/eval.json')); N = list(ev)
cal = json.load(open(f'{ROOT}/assets/identity/calibration.json'))['measurements']; K = [k for k in cal if cal[k]['r2'] >= .5]
def m(f):
    im = cv2.imread(f'{ROOT}/phase2-output/{f}'); im = cv2.resize(im, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC) if im.shape[0] < 500 else im
    return measure(frontalize(detect(im), im.shape, 18))
A, I = [m(f'review/{n}_front.png') for n in N], [m(f'faces/{n}_front.png') for n in N]
def mat(L):   # centred on the group mean, so only differences between people count
    V = np.array([[deviation(x, L[0])[k] for k in K] for x in L]); V = V - V.mean(0); return V
a, i = mat(A), mat(I); s = i.std(0); a, i = a / s, i / s
C = np.array([[float(np.dot(x, y) / (np.linalg.norm(x) * np.linalg.norm(y))) for y in i] for x in a])
print('similarity (rows avatars, columns inputs)'); print(np.round(C, 2))
hit = int((C.argmax(1) == np.arange(len(N))).sum()); own = np.trace(C)
perm = [sum(C[r, p[r]] for r in range(len(N))) for p in itertools.permutations(range(len(N)))]
print('rendered avatar identified: %d/%d (chance 1 in %d); permutation p = %.4f' % (hit, len(N), len(N), np.mean([x >= own - 1e-9 for x in perm])))
print('strength: avatar differences are %.0f%% of input differences (slope through the origin)' % (100 * (a * i).sum() / (i * i).sum()))
