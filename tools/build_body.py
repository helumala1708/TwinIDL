"""assets/<base>/body.kgm: the body faces the base GLB leaves out (so any wardrobe can show skin), and
assets/<base>/body-field.json: body-shape controls as a smooth field that moves skin, garments and joints together, never the head."""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mpfb  # noqa: E402
import neutral_head as H  # noqa: E402
import rig  # noqa: E402
from mpfb import fps, smoothstep, wendland  # noqa: E402

P = rig.POS
have = set(H.vid.tolist())
seen = {tuple(sorted(H.vid[t])) for t in H.MESH['K_Body'][0]['tri']}
Q, T = rig.QUADS, rig.QUADT
tri, tt = [], []
for f, t in zip(Q, T):
    for a, b, c in ((0, 1, 2), (0, 2, 3)):
        tri.append([f[a], f[b], f[c]])
        tt.append([t[a], t[b], t[c]])
tri, tt = np.array(tri), np.array(tt)
inK = np.array([all(v in have for v in f) for f in tri])
# faces whose four corners are all in the base mesh are already drawn there, unless the base mesh has a hole at that place
drawn = {tuple(sorted(x)) for x in np.sort(H.vid[H.MESH['K_Body'][0]['tri']], 1)}
keep = np.array([not (k and (P[f, 1].mean() > H.eye_y - .16 or tuple(sorted(f)) in drawn or tuple(sorted([f[0], f[1], f[2]])) in drawn)) for k, f in zip(inK, tri)])
qd = np.repeat([any(tuple(sorted(x)) in drawn for x in ((f[0], f[1], f[2]), (f[0], f[2], f[3]), (f[0], f[1], f[3]), (f[1], f[2], f[3]))) for f in Q], 2)
keep &= ~qd
keep &= ~(P[tri].mean(1)[:, 1] > H.eye_y - .138)          # the head is complete in the base mesh
F, uvi = tri[keep], tt[keep]
key, inv = np.unique(np.c_[F.ravel(), uvi.ravel()], axis=0, return_inverse=True)
FV = inv.reshape(-1, 3)
N = rig.vnormals(P[:rig.NV], tri)
j, w = rig.top4(rig.W[key[:, 0]])
uv = rig.UVS[key[:, 1]] * [1, -1] + [0, 1]
rig.write_kgm(f'{mpfb.ASSET}/body.kgm', dict(name='K_BodyRest', material='skin', covers=[], joints=rig.JN, rest=np.round(rig.JOINTS, 6).tolist()),
              position=P[key[:, 0]].astype(np.float32), normal=N[key[:, 0]].astype(np.float32), uv=uv.astype(np.float32), joints=j, weights=w, index=FV.astype(np.uint32))
print('body rest faces', len(FV), 'vertices', len(key))

# ------------------------------------------------------------------ body-shape controls
L = mpfb.lib
X = P[:rig.NV]
fit = np.arange(rig.NV)
scale = .8345
sx = mpfb.SEX
avg = f'macrodetails/universal-{sx}-young-averagemuscle-averageweight'


def macro(a, b=None):
    d = L(f'macrodetails/universal-{sx}-young-{a}') - L(b or avg)
    return d


def two(folder, name, a='incr', b='decr'):
    return (L(f'{folder}/{name}-{a}') - L(f'{folder}/{name}-{b}')) / 2


C = []


def add(key_, label, inc, dec=None):
    C.append((key_, label, inc, dec if dec is not None else -inc))


add('weight', 'Slim to full', macro('averagemuscle-maxweight'), macro('averagemuscle-minweight'))
add('muscle', 'Soft to muscular', macro('maxmuscle-averageweight'), macro('minmuscle-averageweight'))
TORSO = {'shoulders': ('Shoulder width', [('torso', 'torso-scale-horiz')]), 'chest': ('Chest depth', [('torso', 'torso-scale-depth')]), 'waist': ('Waist', [('torso', 'measure-waist-circ')]),
         'hips': ('Hip width', [('hip', 'hip-scale-horiz')]), 'bust': ('Bust', [('torso', 'measure-bust-circ')]),
         'arms': ('Arm fullness', [('arms', 'r-upperarm-fat'), ('arms', 'l-upperarm-fat'), ('arms', 'r-lowerarm-fat'), ('arms', 'l-lowerarm-fat')]),
         'thighs': ('Thighs', [('legs', 'r-upperleg-fat'), ('legs', 'l-upperleg-fat')]), 'calves': ('Calves', [('legs', 'r-lowerleg-fat'), ('legs', 'l-lowerleg-fat')])}
for k, (label, parts) in TORSO.items():
    got = []
    for f, n in parts:
        try:
            got.append(two(f, n))
        except FileNotFoundError:
            pass
    if got:
        add(k, label, sum(got))
EXTRA = [dict(key='legs', label='Leg length'), dict(key='height', label='Height')]
# the two halves of a control are fitted separately: slim and full are not mirror images
head = smoothstep((X[:, 1] - (H.eye_y - .155)) / .04)[:, None]
anchor = np.r_[fps(X[X[:, 1] < H.eye_y - .10], 150), fps(X[np.abs(X[:, 0]) > .18], 40)]
cen = np.r_[anchor, fps(X[(X[:, 1] < H.eye_y - .12) & (np.abs(X[:, 0]) < .2)], 170)]
rad = np.r_[np.full(len(anchor), .24), np.full(len(cen) - len(anchor), .115)]
A = wendland(X, cen, rad).astype(float)
lam = np.where(rad > .2, .5, 1.5)
G = np.linalg.inv(A.T @ A + np.diag(lam))
LIM = dict(weight=1.7, muscle=.9, bust=.6 if sx == 'female' else .3, waist=.6, hips=.7, shoulders=.8, chest=.7, neck=.7, arms=.8, thighs=.7, calves=.8, legs=1.)
out, names = [], []
for k, label, inc, dec in C:
    row = []
    for d in (inc, dec):
        y = d[fit] * scale
        y = y * (1 - head) * LIM.get(k, 1)
        if k != 'legs':
            y[:, 1] *= smoothstep((X[:, 1] - .02) / .05)
        cf = G @ (A.T @ y)
        r2 = 1 - ((A @ cf - y) ** 2).sum() / ((y ** 2).sum() + 1e-12)
        row.append(np.round(cf.ravel(), 6).tolist())
    names.append((k, label))
    out.append(row)
    print('%-10s fit R2 %.2f, largest move %.0f mm' % (k, r2, 1e3 * np.linalg.norm(A @ np.array(row[0]).reshape(-1, 3), axis=1).max()))
json.dump(dict(version=1, hipY=round(float(rig.JOINTS[rig.JI['LeftUpLeg'], 1]), 4), hips0=round(float(rig.J0[rig.JI['Hips'], 1]), 5), base=mpfb.BASE, top=round(float(H.eye_y - .12), 4), controls=[dict(key=k, label=l_) for k, l_ in names] + EXTRA, centers=np.round(np.c_[cen, rad], 4).tolist(), plus=[o[0] for o in out], minus=[o[1] for o in out]),
          open(f'{mpfb.ASSET}/body-field.json', 'w'), separators=(',', ':'))
