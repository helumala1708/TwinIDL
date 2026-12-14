"""Shared helpers: plain MPFB humans (no Kannamma sculpt) on the topology of the approved mesh, and smooth warps."""
import gzip
import json
import os

import numpy as np
from scipy.spatial import cKDTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB = os.path.join(os.environ['APPDATA'], 'Blender Foundation/Blender/5.3/extensions/user_default/mpfb/data/targets')
N = 19158   # vertices of the MakeHuman base; later ones were cut in by the approved mouth subdivision
_d = np.load(f'{ROOT}/phase2-output/master_keys.npz')
to_gl = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1).astype(float)  # noqa: E731
BASIS, FIN = to_gl(_d['basis']), to_gl(_d['final'])
_, _k = cKDTree(BASIS[:N]).query(BASIS[N:], k=4)
_w = 1 / (np.linalg.norm(BASIS[N:, None] - BASIS[_k], axis=2) + 1e-6)
_w /= _w.sum(1, keepdims=True)
_cache = {}
BASE = os.environ.get('KP_BASE', 'feminine')          # which platform base is being built
SEX = dict(feminine='female', masculine='male')[BASE]
ASSET = f"{ROOT}/assets/{dict(feminine='neutral', masculine='masculine')[BASE]}"
POP = f"{ROOT}/phase2-output/{dict(feminine='pop', masculine='pop_m')[BASE]}"
os.makedirs(ASSET, exist_ok=True)
# hairstyles the recogniser is trained on for this base; None = the original feminine list
STYLES = None if BASE == 'feminine' else ['buzz', 'crop', 'side-part', 'quiff', 'slick-back', 'curly-top', 'short-wavy', 'shoulder-straight', 'shoulder-wavy', 'long-curly', 'coily', 'bun']
RACES = ('african', 'asian', 'caucasian')
AVERAGE = dict(african=1 / 3, asian=1 / 3, caucasian=1 / 3)
FOLDER = dict(head='head', forehead='forehead', chin='chin', cheek='cheek', eye='eyes', nose='nose', mouth='mouth', eyebrows='eyebrows', neck='neck', ear='ears')
# the macro average is far heavier-featured than real averages; tools/calibrate_base.py solves this once for everyone
_bf = f'{ASSET}/base-face.json'
BASE_FACE = json.load(open(_bf))['face'] if os.path.exists(_bf) else {}


def lib(path):
    if path not in _cache:
        out = np.zeros_like(BASIS)
        with gzip.open(f'{LIB}/{path}.target.gz', 'rt') as f:
            for line in f:
                p = line.split()
                if len(p) == 4 and p[0].isdigit() and int(p[0]) < N:
                    out[int(p[0])] = [float(x) * .1 for x in p[1:]]
        out[N:] = (out[_k] * _w[..., None]).sum(1)
        _cache[path] = out
    return _cache[path]


def face_target(name):
    """MPFB facial target by name; paired features without an l-/r- prefix apply to both sides."""
    side = name[:2] in ('l-', 'r-')
    folder = FOLDER[(name[2:] if side else name).split('-')[0]]
    if not side and folder in ('cheek', 'eyes', 'ears'):
        return lib(f'{folder}/l-{name}') + lib(f'{folder}/r-{name}')
    return lib(f'{folder}/{name}')


def human(race, face=(), age='young'):
    P = BASIS + lib(f'macrodetails/universal-{SEX}-{age}-averagemuscle-averageweight')
    for r, w in race.items():
        P = P + w * lib(f'macrodetails/{r}-{SEX}-{age}')
    for k, w in BASE_FACE.items():
        P = P + w * face_target(k)
    for k, w in dict(face).items():
        P = P + w * face_target(k)
    return P


def wendland(P, cen, rad):
    out = np.zeros((len(P), len(cen)), np.float32)
    for i in range(0, len(P), 2000):
        s = np.linalg.norm(P[i:i + 2000, None] - cen[None], axis=2) / rad
        out[i:i + 2000] = np.where(s < 1, (1 - np.minimum(s, 1)) ** 4 * (4 * s + 1), 0)
    return out


def fps(P, n, start=0):
    sel, dist = [start], np.linalg.norm(P - P[start], axis=1)
    for _ in range(min(n, len(P)) - 1):
        j = int(dist.argmax())
        sel.append(j)
        dist = np.minimum(dist, np.linalg.norm(P - P[j], axis=1))
    return P[sel]


def smoothstep(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


class Warp:
    """x -> x + sum C W(|x-c|/r): fitted to displacements, evaluable anywhere."""

    def __init__(self, cen, rad, X, Y, w, lam, symmetric=True):
        self.cen, self.rad = cen, rad
        A = wendland(X, cen, rad).astype(float)
        G = (A * w[:, None]).T @ A + np.diag(lam)
        self.C = np.linalg.solve(G, A.T @ (Y * w[:, None]))
        if symmetric:
            m = cKDTree(np.c_[cen, rad * 10]).query(np.c_[cen * [-1, 1, 1], rad * 10])[1]
            self.C = (self.C + self.C[m] * [-1, 1, 1]) / 2
        F = A @ self.C
        self.r2 = 1 - ((F - Y) ** 2).sum() / (Y ** 2).sum()

    def __call__(self, P):
        return P + wendland(P, self.cen, self.rad) @ self.C

    def det(self, P):
        out = np.ones(len(P))
        for i in range(0, len(P), 1500):
            u = P[i:i + 1500, None] - self.cen[None]
            t = np.clip(1 - np.linalg.norm(u, axis=2) / self.rad, 0, None)
            out[i:i + 1500] = np.linalg.det(np.eye(3) + np.einsum('pc,pcj,ci->pij', -20 * t ** 3 / self.rad ** 2, u, self.C))
        return out


def centres(head, feature, n=(45, 110, 190), r=(.11, .055, .026)):
    """Mirror-symmetric warp centres: coarse and middle over the head, fine over the features."""
    H, F = head.copy(), feature.copy()
    H[:, 0], F[:, 0] = np.abs(H[:, 0]), np.abs(F[:, 0])
    cen, rad = [], []
    for P, k, q in ((H, n[0], r[0]), (H, n[1], r[1]), (F, n[2], r[2])):
        for p in fps(P, k):
            for s in ((1, -1) if p[0] > .001 else (1,)):
                cen.append([s * p[0], p[1], p[2]])
                rad.append(q)
    return np.array(cen), np.array(rad)
