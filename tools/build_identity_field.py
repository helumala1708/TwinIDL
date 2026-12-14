"""Build the identity warp field from MPFB facial targets, plus the landmark map used for fitting.

For each control the MPFB 'incr' and 'decr' targets give a delta per vertex of the same base topology. Each delta is placed
at that vertex's position on the *approved* face and fitted with smooth, compactly supported radial functions (Wendland C2).
Existing master shape keys are used where present; only missing directions are read from the installed MPFB library
(numbers only: no shape key is added to the master).
Output: assets/identity/identity-field.json, assets/identity/landmark-map.json
"""
import gzip
import json
import os
import sys

import cv2
import numpy as np
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path[:0] = [HERE, os.path.join(ROOT, 'backend')]
from glb import Glb  # noqa: E402
from photo_analysis import detect, skin_tone  # noqa: E402

LIB = os.path.join(os.environ['APPDATA'], 'Blender Foundation/Blender/5.3/extensions/user_default/mpfb/data/targets')
N_BASE = 19158   # MakeHuman base vertices; later ones were cut in by the approved mouth subdivision
RANGE = 1.6   # weight 1 = the limit of the slider
P2 = ('l-', 'r-')

# key, group, label, [(folder, target stem, factor)], peak displacement in mm at weight 1
S = lambda folder, inc, dec, f=1.0: (folder, inc, dec, f)  # noqa: E731
CONTROLS = [
    ('face.width', 'Face', 'Face width', [S('head', 'head-scale-horiz-incr', 'head-scale-horiz-decr')], 7),
    ('face.length', 'Face', 'Face length', [S('head', 'head-scale-vert-incr', 'head-scale-vert-decr')], 8),
    ('jaw.width', 'Jaw', 'Jaw width', [S('chin', 'chin-bones-incr', 'chin-bones-decr')], 6),
    ('jaw.shape', 'Jaw', 'Jaw drop', [S('chin', 'chin-jaw-drop-incr', 'chin-jaw-drop-decr')], 5),
    ('chin.height', 'Chin', 'Chin height', [S('chin', 'chin-height-incr', 'chin-height-decr')], 5),
    ('chin.width', 'Chin', 'Chin width', [S('chin', 'chin-width-incr', 'chin-width-decr')], 4),
    ('chin.prominence', 'Chin', 'Chin prominence', [S('chin', 'chin-prominent-incr', 'chin-prominent-decr')], 5),
    ('cheek.volume', 'Cheeks', 'Cheek fullness', [S('cheek', p + 'cheek-volume-incr', p + 'cheek-volume-decr') for p in P2], 5),
    ('cheek.bones', 'Cheeks', 'Cheekbones', [S('cheek', p + 'cheek-bones-incr', p + 'cheek-bones-decr') for p in P2], 5),
    ('eye.size', 'Eyes', 'Eye size', [S('eyes', p + 'eye-scale-incr', p + 'eye-scale-decr') for p in P2], 2.6),
    ('eye.openness', 'Eyes', 'Eye openness', [S('eyes', p + f'eye-height{i}-incr', p + f'eye-height{i}-decr', k) for p in P2 for i, k in ((1, .6), (2, 1), (3, .6))], 2.2),
    ('eye.tilt', 'Eyes', 'Eye corner tilt', [S('eyes', p + 'eye-corner2-up', p + 'eye-corner2-down') for p in P2], 2.5),
    ('eye.spacing', 'Eyes', 'Eye spacing', [S('eyes', p + 'eye-trans-out', p + 'eye-trans-in') for p in P2], 4),
    ('eye.height', 'Eyes', 'Eye position', [S('eyes', p + 'eye-trans-up', p + 'eye-trans-down') for p in P2], 4),
    ('nose.width', 'Nose', 'Nose width', [S('nose', 'nose-scale-horiz-incr', 'nose-scale-horiz-decr'), S('nose', 'nose-nostrils-width-incr', 'nose-nostrils-width-decr')], 4),
    ('nose.length', 'Nose', 'Nose length', [S('nose', 'nose-scale-vert-incr', 'nose-scale-vert-decr')], 4),
    ('nose.bridge', 'Nose', 'Bridge width', [S('nose', 'nose-width1-incr', 'nose-width1-decr'), S('nose', 'nose-width2-incr', 'nose-width2-decr')], 1.5),
    ('nose.projection', 'Nose', 'Nose projection', [S('nose', 'nose-scale-depth-incr', 'nose-scale-depth-decr')], 5),
    ('nose.tip', 'Nose', 'Nose tip rotation', [S('nose', 'nose-point-up', 'nose-point-down')], 3),
    ('mouth.width', 'Mouth', 'Mouth width', [S('mouth', 'mouth-scale-horiz-incr', 'mouth-scale-horiz-decr')], 4.5),
    ('mouth.height', 'Mouth', 'Mouth position', [S('mouth', 'mouth-trans-up', 'mouth-trans-down')], 4),
    ('mouth.corners', 'Mouth', 'Mouth corners', [S('mouth', 'mouth-angles-up', 'mouth-angles-down')], 2.5),
    ('lip.upper', 'Mouth', 'Upper lip fullness', 'lip-upper', 2.2),
    ('lip.lower', 'Mouth', 'Lower lip fullness', 'lip-lower', 2.6),
    ('brow.height', 'Brows', 'Brow position', [S('eyebrows', 'eyebrows-trans-up', 'eyebrows-trans-down')], 4),
    ('brow.angle', 'Brows', 'Brow angle', [S('eyebrows', 'eyebrows-angle-up', 'eyebrows-angle-down')], 3),
    ('brow.arch', 'Brows', 'Brow arch', 'brow-arch', 2.5),
    ('brow.thickness', 'Brows', 'Brow thickness', 'brow-thickness', 1.4),
]
d = np.load(f'{ROOT}/phase2-output/master_keys.npz')
KEY = {str(n): i for i, n in enumerate(d['names'])}
to_gl = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)  # noqa: E731
FIN = to_gl(d['final'])


def library(folder, name):
    out = np.zeros((len(FIN), 3))
    with gzip.open(f'{LIB}/{folder}/{name}.target.gz', 'rt') as f:
        for line in f:
            p = line.split()
            if len(p) == 4 and p[0].isdigit() and int(p[0]) < N_BASE:
                out[int(p[0])] = [float(x) * 0.1 for x in p[1:]]   # decimetres, y up, z forward (= glTF axes)
    return out


used = {'master key': [], 'library': [], 'analytic': []}


def target(folder, name):
    if name in KEY:
        used['master key'].append(name)
        return to_gl(d['D'][KEY[name]]).astype(float)
    used['library'].append(name)
    return library(folder, name)


probe = [(n, f) for n, f in (('chin-height-decr', 'chin'), ('nose-point-up', 'nose'), ('head-oval', 'head')) if n in KEY]
for n, f in probe:   # the library reader must reproduce keys the master already has
    a, b = to_gl(d['D'][KEY[n]])[:N_BASE], library(f, n)[:N_BASE]
    print('library check %-18s corr %.5f scale %.4f' % (n, (a * b).sum() / np.sqrt((a * a).sum() * (b * b).sum()), (a * b).sum() / (b * b).sum()))

meshes = Glb(f'{ROOT}/assets/master/kannamma_master.glb').meshes()
body = meshes['K_Body'][0]
B = body['pos'].astype(float)
_, vid = cKDTree(FIN).query(B)
eyes = np.concatenate([p['pos'] for p in meshes['K_Eyes']])
eye_y = eyes[:, 1].mean()
head = B[:, 1] > eye_y - 0.145
_cal = cv2.imread(f'{ROOT}/phase2-output/cal/front_nohair.png')
json.dump(skin_tone(_cal, detect(_cal)['xyz']), open(f'{ROOT}/assets/identity/approved-skin.json', 'w'))
print('eye height %.3f, head vertices %d' % (eye_y, head.sum()))

# ---- landmark map: detect on a front render, find each landmark's triangle, read that triangle on the approved face.
# First pass uses the approved face itself. Once the plain average human has been rendered (make_test_faces.py), detection runs on
# that ordinary face instead and is carried over by the shared topology: the detector misplaces jaw points on a stylised face.
REFB = f'{ROOT}/phase2-output/reference_body.npy'
SRC = 'faces/reference_front' if os.path.exists(REFB) else 'cal/front_nohair'
Bsrc = np.load(REFB) if os.path.exists(REFB) else B
print('landmark source:', SRC)
img = cv2.imread(f'{ROOT}/phase2-output/{SRC}.png')
VP = np.array(json.load(open(f'{ROOT}/phase2-output/{SRC}.json'))['viewProj']).reshape(4, 4).T
lm = detect(img)['xyz'][:, :2]
h = np.c_[Bsrc, np.ones(len(Bsrc))] @ VP.T
scr = np.c_[(h[:, 0] / h[:, 3] * .5 + .5), (.5 - h[:, 1] / h[:, 3] * .5)] * img.shape[0]
depth = h[:, 2] / h[:, 3]
T = body['tri']
T = T[head[T].all(1)]
a, b, c = scr[T[:, 0]], scr[T[:, 1]], scr[T[:, 2]]
area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
front = area < -1e-9
T, a, b, c, area = T[front], a[front], b[front], c[front], area[front]
lmap, miss = [], []
vis = np.unique(T)
tree = cKDTree(scr[vis])
for i in range(468):
    q = lm[i]
    wa = ((b[:, 0] - q[0]) * (c[:, 1] - q[1]) - (b[:, 1] - q[1]) * (c[:, 0] - q[0])) / area
    wb = ((c[:, 0] - q[0]) * (a[:, 1] - q[1]) - (c[:, 1] - q[1]) * (a[:, 0] - q[0])) / area
    wc = 1 - wa - wb
    hit = np.nonzero((wa >= -1e-6) & (wb >= -1e-6) & (wc >= -1e-6))[0]
    if len(hit):
        z = wa[hit] * depth[T[hit, 0]] + wb[hit] * depth[T[hit, 1]] + wc[hit] * depth[T[hit, 2]]
        k = hit[np.argmin(z)]
        p = wa[k] * B[T[k, 0]] + wb[k] * B[T[k, 1]] + wc[k] * B[T[k, 2]]
    else:
        miss.append(i)
        dd, j = tree.query(q, k=8)
        near = vis[j[dd < dd[0] + 3]]   # outside the silhouette: the nearest outline point
        p = B[near[np.argmin(depth[near])]]
    lmap.append(p)
lmap = np.array(lmap)
# the approved face is nearly symmetric, the detector is not: average each landmark with its mirror partner
d2 = np.linalg.norm(lmap[:, None, :2] - lmap[None, :, :2] * [-1, 1], axis=2)
partner = d2.argmin(1)
ok = partner[partner] == np.arange(468)
lmap[ok] = (lmap[ok] + lmap[partner[ok]] * [-1, 1, 1]) / 2
print('symmetrised landmarks', int(ok.sum()), 'jaw/oval', np.round(lmap[[234, 172, 150, 148, 152]] * 1e3).tolist())
print('landmarks on surface %d, snapped to nearest vertex %d %s' % (468 - len(miss), len(miss), miss[:40]))

# ---- samples: exported head surface with the target deltas; everything below the neck is pinned
brow = np.concatenate([p['pos'] for p in meshes['K_Brows']]).astype(float)
base_v = head & (vid < N_BASE)
pin = B[(B[:, 1] < eye_y - 0.15)][::6]
X = np.concatenate([B[base_v], brow, pin])
sl_h, sl_b = slice(0, base_v.sum()), slice(base_v.sum(), base_v.sum() + len(brow))

mouth_i = {k: lmap[v] for k, v in dict(corner_l=61, corner_r=291, up=0, mid_u=13, mid_l=14, low=17).items()}
seam_y = (mouth_i['mid_u'][1] + mouth_i['mid_l'][1]) / 2
corner_y = (mouth_i['corner_l'][1] + mouth_i['corner_r'][1]) / 2
half_w = abs(mouth_i['corner_r'][0] - mouth_i['corner_l'][0]) / 2
z_lip = mouth_i['mid_u'][2]


def smoothstep(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def analytic(kind):
    """Shapes without a usable MPFB target, or where the target would open the lip seam: zero displacement on the seam itself."""
    used['analytic'].append(kind)
    out = np.zeros_like(X)
    if kind.startswith('lip'):
        up = kind == 'lip-upper'
        line = seam_y + (corner_y - seam_y) * np.clip(np.abs(X[:, 0]) / half_w, 0, 1) ** 2
        border = abs((mouth_i['up'] if up else mouth_i['low'])[1] - seam_y)
        t = (X[:, 1] - line) * (1 if up else -1)
        lat = np.sqrt(np.clip(1 - (np.abs(X[:, 0]) / (half_w * 1.02)) ** 2, 0, 1))
        rise = smoothstep(t / border) * (1 - smoothstep((t - border) / (border * 1.3)))
        near = smoothstep((X[:, 2] - (z_lip - 0.022)) / 0.012)
        out[:, 1] = (1 if up else -1) * rise * lat * near
        out[:, 2] = 0.45 * rise * lat * near
    else:
        ax = np.abs(X[:, 0])
        bx = np.abs(brow[:, 0])
        x0, x1 = np.percentile(bx, 2), np.percentile(bx, 98)
        u = (ax - x0) / (x1 - x0)
        coef = np.polyfit((bx - x0) / (x1 - x0), brow[:, 1], 3)
        mid = np.polyval(coef, np.clip(u, 0, 1))
        dy = X[:, 1] - mid
        band = np.exp(-(dy / 0.009) ** 2) * smoothstep((X[:, 2] - (brow[:, 2].min() - 0.015)) / 0.012)
        ends = smoothstep((u + .25) / .25) * (1 - smoothstep((u - 1) / .25))
        out[:, 1] = band * ends * (np.sin(np.pi * np.clip(u, 0, 1)) ** 2 * smoothstep(u / .5) if kind == 'brow-arch' else dy / 0.005)
    out[len(X) - len(pin):] = 0
    return out


def fps(P, n, start=0):
    sel, dist = [start], np.linalg.norm(P - P[start], axis=1)
    for _ in range(min(n, len(P)) - 1):
        j = int(dist.argmax())
        sel.append(j)
        dist = np.minimum(dist, np.linalg.norm(P - P[j], axis=1))
    return P[sel]


H = np.concatenate([B[head], brow])
H[:, 0] = np.abs(H[:, 0])   # symmetric centres
feat = H[(H[:, 2] > lmap[:, 2].min()) & (H[:, 1] > lmap[152][1] - .005) & (H[:, 1] < brow[:, 1].max() + .012) & (H[:, 0] < np.abs(lmap[[33, 263], 0]).max() + .02)]
levels = [(fps(H, 45), .11), (fps(H, 110), .055), (fps(feat, 190), .026)]
cen, rad = [], []
for P, r in levels:
    for p in P:
        for s in ((1, -1) if p[0] > 0.001 else (1,)):
            cen.append([s * p[0], p[1], p[2]])
            rad.append(r)
cen, rad = np.array(cen), np.array(rad)


def phi_matrix(Q):
    out = np.zeros((len(Q), len(cen)))
    for i in range(0, len(Q), 2000):
        s = np.linalg.norm(Q[i:i + 2000, None] - cen[None], axis=2) / rad
        out[i:i + 2000] = np.where(s < 1, (1 - s) ** 4 * (4 * s + 1), 0)
    return out


A = phi_matrix(X)
w = np.ones(len(X))
w[len(X) - len(pin):] = 2
lam = np.where(rad > .1, 2e-3, np.where(rad > .05, 5e-3, 2e-2))
G = (A * w[:, None]).T @ A + np.diag(lam * len(X) / 400)
Gi = np.linalg.inv(G)
tree_h = cKDTree(B[base_v])
coefs, report = [], []
for key, group, label, spec, peak in CONTROLS:
    if isinstance(spec, str):
        Y = analytic(spec)
    else:
        delta = np.zeros_like(FIN)
        for folder, inc, dec, f in spec:
            delta += f * (target(folder, inc) - target(folder, dec)) / 2
        Y = np.zeros_like(X)
        Y[sl_h] = delta[vid[base_v]]
        _, near = tree_h.query(brow, k=6)
        Y[sl_b] = Y[sl_h][near].mean(1)   # the brow cards ride on the skin
    m = np.linalg.norm(Y, axis=1)
    peak = peak * RANGE
    Y *= peak * 1e-3 / np.percentile(m[m > 0.05 * m.max()], 99)
    C = Gi @ (A.T @ (Y * w[:, None]))
    # enforce exact left/right symmetry
    mirror = cKDTree(np.c_[cen, rad * 10]).query(np.c_[cen * [-1, 1, 1], rad * 10])[1]
    C = (C + C[mirror] * [-1, 1, 1]) / 2
    F = A @ C
    r2 = 1 - ((F - Y) ** 2).sum() / (Y ** 2).sum()
    C *= peak * 1e-3 / np.linalg.norm(F, axis=1).max()
    coefs.append(C)
    report.append(dict(key=key, r2=round(float(r2), 3), source='analytic' if isinstance(spec, str) else [x[1] for x in spec], peakMm=peak))
    print('%-16s R2 %.3f' % (key, r2))
# ---- 'base.human': releases Kannamma's own sculpt towards ordinary human anatomy (the plain average MPFB human, same topology).
# 0 = approved face, 1 = human proportions. Eyes are only partly released so the character keeps its anime eyes.
if os.path.exists(REFB):
    R = np.load(REFB).astype(float)
    sel = head & (B[:, 1] > lmap[152][1] - .012) & (vid < N_BASE)
    P0, Q0 = R[sel], B[sel]
    mu_p, mu_q = P0.mean(0), Q0.mean(0)
    sc = np.sqrt(((Q0 - mu_q) ** 2).sum() / ((P0 - mu_p) ** 2).sum())
    R = (R - mu_p) * sc + mu_q
    delta = R - B
    eye_c = [lmap[[33, 133, 159, 145]].mean(0), lmap[[263, 362, 386, 374]].mean(0)]
    near_eye = np.max([np.exp(-(np.linalg.norm((B - e) / [.034, .02, .04], axis=1)) ** 4) for e in eye_c], axis=0)
    delta *= (1 - .6 * near_eye)[:, None]
    fade = smoothstep((B[:, 1] - (eye_y - .15)) / .05)           # nothing below the neck moves
    delta *= fade[:, None]
    Y = np.zeros_like(X)
    Y[sl_h] = delta[base_v]
    _, nb = tree_h.query(brow, k=6)
    Y[sl_b] = Y[sl_h][nb].mean(1)
    Y = (Y + 0)
    G2 = (A * w[:, None]).T @ A + np.diag(lam * len(X) / 400 * 8)
    C = np.linalg.solve(G2, A.T @ (Y * w[:, None]))
    C = (C + C[mirror] * [-1, 1, 1]) / 2
    F = A @ C
    print('base.human R2 %.3f, max move %.1f mm' % (1 - ((F - Y) ** 2).sum() / (Y ** 2).sum(), 1e3 * np.linalg.norm(F, axis=1).max()))
    CONTROLS.append(('base.human', 'Base', 'Human base', [], 0))
    coefs.append(C)
    report.append(dict(key='base.human', r2=round(float(1 - ((F - Y) ** 2).sum() / (Y ** 2).sum()), 3), source='plain MPFB average human minus approved face', peakMm=None))
json.dump(dict(version=2, controls=[dict(key=c[0], group=c[1], label=c[2]) for c in CONTROLS],
               centers=np.round(np.c_[cen, rad], 5).tolist(), coef=[np.round(C.ravel(), 7).tolist() for C in coefs]),
          open(f'{ROOT}/assets/identity/identity-field.json', 'w'), separators=(',', ':'))
json.dump(dict(points=np.round(lmap, 6).tolist(), snapped=miss), open(f'{ROOT}/assets/identity/landmark-map.json', 'w'), separators=(',', ':'))
json.dump(dict(controls=report, sources={k: sorted(set(v)) for k, v in used.items()}, centers=len(cen)), open(f'{ROOT}/assets/identity/field-report.json', 'w'), indent=1)
print('centres', len(cen), 'field KB', os.path.getsize(f'{ROOT}/assets/identity/identity-field.json') // 1024)
print({k: len(set(v)) for k, v in used.items()})
