"""Synthetic test people: MPFB base humans (macro race/age targets + facial targets) WITHOUT Kannamma's sculpt, at fixed, named
settings. They are inputs for testing only. Writes phase2-output/faces/jobs.json for qa/bench.mjs plus ground-truth 3D landmarks.

Known limits: same base topology and skin texture as the avatar, eyes borrowed from it, computer-rendered. Not photographs."""
import gzip
import json
import os
import sys

import numpy as np
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from glb import Glb  # noqa: E402

LIB = os.path.join(os.environ['APPDATA'], 'Blender Foundation/Blender/5.3/extensions/user_default/mpfb/data/targets')
d = np.load(f'{ROOT}/phase2-output/master_keys.npz')
to_gl = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1).astype(float)  # noqa: E731
BASIS, FIN = to_gl(d['basis']), to_gl(d['final'])
N = 19158
_, k6 = cKDTree(BASIS[:N]).query(BASIS[N:], k=4)
wk = 1 / (np.linalg.norm(BASIS[N:, None] - BASIS[k6], axis=2) + 1e-6)
wk /= wk.sum(1, keepdims=True)


def lib(path):
    out = np.zeros_like(BASIS)
    with gzip.open(f'{LIB}/{path}.target.gz', 'rt') as f:
        for line in f:
            p = line.split()
            if len(p) == 4 and p[0].isdigit() and int(p[0]) < N:
                out[int(p[0])] = [float(x) * .1 for x in p[1:]]
    out[N:] = (out[k6] * wk[..., None]).sum(1)
    return out


RACES = ('african', 'asian', 'caucasian')


def human(race, face, sex='female', age='young'):
    P = BASIS.copy()
    P += lib(f'macrodetails/universal-{sex}-{age}-averagemuscle-averageweight')
    for r, w in race.items():
        P += w * lib(f'macrodetails/{r}-{sex}-{age}')
    for k, w in face.items():
        folder = dict(head='head', chin='chin', cheek='cheek', eye='eyes', nose='nose', mouth='mouth', eyebrows='eyebrows', forehead='forehead')
        if k.startswith(('cheek-', 'eye-')):
            for s in 'lr':
                P += w * lib(f"{folder[k.split('-')[0]]}/{s}-{k}")
        else:
            P += w * lib(f"{folder[k.split('-')[0]]}/{k}")
    return P


AV = dict(african=1 / 3, asian=1 / 3, caucasian=1 / 3)
FACES = {
    'reference': (AV, {}, {}),
    'A_long_narrow': (dict(caucasian=1), {'head-scale-horiz-decr': .35, 'head-scale-vert-incr': .2, 'nose-scale-vert-incr': .4, 'nose-scale-horiz-decr': .5, 'chin-height-incr': .4, 'mouth-scale-horiz-decr': .5}, dict(tint=[1.25, 1.3, 1.4])),
    'B_round_wide': (dict(asian=1), {'head-round': .6, 'head-scale-horiz-incr': .6, 'cheek-volume-incr': .9, 'chin-height-decr': .6, 'nose-scale-vert-decr': .4, 'eye-height2-decr': .3}, dict(tint=[1.15, 1.15, 1.15])),
    'C_square_jaw': (dict(caucasian=.5, african=.5), {'head-square': .5, 'chin-bones-incr': .9, 'chin-width-incr': .9, 'chin-jaw-drop-incr': .4, 'eyebrows-trans-down': .5, 'mouth-scale-horiz-incr': .6}, dict(tint=[.85, .85, .9])),
    'D_full_features': (dict(african=1), {'nose-scale-horiz-incr': .7, 'nose-nostrils-width-incr': .5, 'mouth-lowerlip-volume-incr': .8, 'mouth-upperlip-volume-incr': .8, 'mouth-scale-horiz-incr': .5, 'cheek-bones-incr': .5}, dict(tint=[.55, .55, .6])),
    'E_heart_wide_eyes': (dict(asian=.5, caucasian=.5), {'head-invertedtriangular': .6, 'chin-width-decr': .8, 'eye-trans-out': .7, 'eye-scale-incr': .6, 'eye-corner2-up': .7, 'nose-scale-horiz-decr': .4, 'eyebrows-trans-up': .6}, dict(tint=[1.1, 1.1, 1.15])),
    'F_close_eyes_long_nose': (dict(african=.3, caucasian=.7), {'eye-trans-in': .7, 'eye-scale-decr': .4, 'eye-corner2-down': .6, 'nose-scale-vert-incr': .8, 'mouth-trans-down': .4, 'head-oval': .5, 'eyebrows-angle-down': .6}, dict(tint=[.95, .95, 1])),
}
OUT = 'faces'
if 'calibration' in sys.argv:   # 48 people for calibrating the detector; none of them is a test person
    OUT = 'calib'
    rng = np.random.default_rng(20261128)
    AX = [('head-scale-horiz-incr', 'head-scale-horiz-decr', .3), ('head-scale-vert-incr', 'head-scale-vert-decr', .2), ('head-round', 'head-oval', .5),
          ('head-square', 'head-invertedtriangular', .4), ('chin-bones-incr', 'chin-bones-decr', .7), ('chin-width-incr', 'chin-width-decr', .7),
          ('chin-height-incr', 'chin-height-decr', .6), ('cheek-volume-incr', 'cheek-volume-decr', .7), ('cheek-bones-incr', 'cheek-bones-decr', .6),
          ('eye-scale-incr', 'eye-scale-decr', .5), ('eye-height2-incr', 'eye-height2-decr', .5), ('eye-corner2-up', 'eye-corner2-down', .7),
          ('eye-trans-out', 'eye-trans-in', .6), ('nose-scale-horiz-incr', 'nose-scale-horiz-decr', .7), ('nose-scale-vert-incr', 'nose-scale-vert-decr', .5),
          ('nose-point-up', 'nose-point-down', .6), ('nose-width1-incr', 'nose-width1-decr', .5), ('mouth-scale-horiz-incr', 'mouth-scale-horiz-decr', .6),
          ('mouth-trans-up', 'mouth-trans-down', .5), ('mouth-angles-up', 'mouth-angles-down', .5), ('mouth-upperlip-volume-incr', 'mouth-upperlip-volume-decr', .6),
          ('mouth-lowerlip-volume-incr', 'mouth-lowerlip-volume-decr', .6), ('eyebrows-trans-up', 'eyebrows-trans-down', .7), ('eyebrows-angle-up', 'eyebrows-angle-down', .7)]
    FACES = {'reference': FACES['reference']}
    for i in range(48):
        r = rng.dirichlet([.6, .6, .6])
        u = rng.uniform(-1, 1, len(AX))
        FACES[f'c{i:02d}'] = (dict(zip(RACES, r)), {(a if x > 0 else b): abs(x) * m for (a, b, m), x in zip(AX, u)}, dict(tint=[float(rng.uniform(.5, 1.2))] * 3))
CALIB_SHOTS = lambda i: (('front', 0, 0, 0, 1.0, 30), ('view2', 7 if i % 2 else -7, 4 if i % 3 else -4, 2, .7, 40))  # noqa: E731
TEST_SHOTS = (('front', 0, 0, 0, 1.0, 18), ('turned', 14, 0, 0, 1.0, 18), ('tilted', -8, 8, 7, 1.0, 18), ('near', 0, 0, 0, .42, 44))
meshes = Glb(f'{ROOT}/assets/master/kannamma_master.glb').meshes()
Bp = [p['pos'].astype(float) for p in meshes['K_Body']]
vids = [cKDTree(FIN).query(b)[1] for b in Bp]
lmap = np.array(json.load(open(f'{ROOT}/assets/identity/landmark-map.json'))['points'])
# each landmark as a barycentric point of a body triangle, so ground truth follows the topology
T = meshes['K_Body'][0]['tri']
cent = Bp[0][T].mean(1)
_, near = cKDTree(cent).query(lmap, k=60)
bary = []
for q, cand in zip(lmap, near):
    best = None
    for t in cand:
        a, b, c = Bp[0][T[t]]
        v0, v1, v2 = b - a, c - a, q - a
        d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
        den = d00 * d11 - d01 * d01
        if abs(den) < 1e-18:
            continue
        v, w = (d11 * d20 - d01 * d21) / den, (d00 * d21 - d01 * d20) / den
        u = np.clip([1 - v - w, v, w], 0, 1)
        u /= u.sum()
        e = np.linalg.norm(u @ Bp[0][T[t]] - q)
        if best is None or e < best[0]:
            best = (e, t, u)
    bary.append(best)

eyes = meshes['K_Eyes']
anchor_fin = {s: FIN[vids[0]] for s in (1, -1)}
iris = {s: np.mean([p for pr in eyes for p in pr['pos'] if np.sign(p[0]) == s], 0) for s in (1, -1)}
lid_ids = {s: [33, 133, 159, 145, 160, 144, 158, 153] if s < 0 else [263, 362, 386, 374, 387, 373, 385, 380] for s in (1, -1)}


def pts(P):
    b = P[vids[0]]
    return np.array([u @ b[T[t]] for _, t, u in bary])


jobs, truth = [{'op': 'faceOnly', 'on': True}, {'op': 'distance', 'distance': 1.0}], {}
for name, (race, face, look) in FACES.items():
    P = human(race, face)
    gt0 = pts(P)
    # put every face at the avatar's scale and place so the camera and eyes line up
    s = np.linalg.norm(lmap[33] - lmap[263]) / np.linalg.norm(gt0[33] - gt0[263])
    off = lmap[[33, 133, 263, 362]].mean(0) - gt0[[33, 133, 263, 362]].mean(0) * s
    P = P * s + off
    gt = pts(P)
    if name == 'reference':
        np.save(f'{ROOT}/phase2-output/reference_body.npy', P[vids[0]])   # used by build_identity_field.py to place landmarks by topology
    over = {'K_Body': [P[v].round(6).ravel().tolist() for v in vids]}
    ov_eye = []
    for pr in eyes:   # eyeball: scaled and centred in the lid opening
        E = pr['pos'].astype(float)
        out = np.zeros_like(E)
        for sd in (1, -1):
            m = np.sign(E[:, 0]) == sd
            src, dst = lmap[lid_ids[sd]], gt[lid_ids[sd]]
            k = max(np.ptp(dst[:, 0]) / np.ptp(src[:, 0]), .75)
            c = src.mean(0)
            out[m] = (E[m] - c) * k + dst.mean(0) - [0, 0, .0012]
        ov_eye.append(out.round(6).ravel().tolist())
    over['K_Eyes'] = ov_eye
    body0 = Bp[0]
    tree = cKDTree(body0)
    for part in ('K_Brows', 'K_Lashes', 'K_UpperLash2', 'K_LowerLash2', 'K_TeethUpper', 'K_TeethLower', 'K_Tongue'):
        prs = []
        for pr in meshes[part]:
            q = pr['pos'].astype(float)
            dd, j = tree.query(q, k=4)
            w = 1 / (dd + 1e-5)
            w /= w.sum(1, keepdims=True)
            shift = ((P[vids[0]][j] - body0[j]) * w[..., None]).sum(1)
            prs.append((q + shift).round(6).ravel().tolist())
        over[part] = prs
    f = f'phase2-output/faces/{name}.override.json'
    jobs += [{'op': 'override', 'data': over}, {'op': 'tint', 'rgb': look.get('tint', [1, 1, 1])}]
    for tag, yaw, pitch, roll, dist, fov in (CALIB_SHOTS(len(truth)) if OUT == 'calib' else TEST_SHOTS):
        jobs.append({'op': 'shot', 'px': 640, 'yaw': yaw, 'pitch': pitch, 'roll': roll, 'fov': fov, 'distance': dist, 'save': f'phase2-output/{OUT}/{name}_{tag}.png'})
    truth[name] = gt.tolist()
os.makedirs(f'{ROOT}/phase2-output/{OUT}', exist_ok=True)
json.dump(jobs, open(f'{ROOT}/phase2-output/{OUT}/jobs.json', 'w'))
json.dump(truth, open(f'{ROOT}/phase2-output/{OUT}/truth.json', 'w'))
print(len(FACES), 'faces; landmark placement error mean %.4f mm' % (1e3 * np.mean([b[0] for b in bary])))
