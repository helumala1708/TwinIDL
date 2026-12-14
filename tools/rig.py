"""Whole-body data shared by the body-shape field and the garment generator, for either base (KP_BASE).
Body faces and weights come from MPFB (CC0); positions are the platform base's own; joints follow the base's body."""
import json
import os
import struct
import sys

import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mpfb  # noqa: E402
import neutral_head as H  # noqa: E402

_D = os.environ['APPDATA'] + '/Blender Foundation/Blender/5.3/extensions/user_default/mpfb/data'
SK = H.G.j['skins'][0]
JN = [H.G.j['nodes'][k]['name'] for k in SK['joints']]
JI = {n.replace('mixamorig', ''): i for i, n in enumerate(JN)}
NV = 13380


def _load():
    F, T, uvs, grp = [], [], [], None
    for line in open(f'{_D}/3dobjs/base.obj'):
        if line.startswith('vt '):
            uvs.append([float(v) for v in line.split()[1:3]])
        elif line.startswith('g '):
            grp = line[2:].strip()
        elif line.startswith('f ') and grp in ('body', 'helper-skirt'):
            p = [x.split('/') for x in line.split()[1:]]
            F.append((grp, [int(x[0]) - 1 for x in p]))
            T.append([int(x[1]) - 1 for x in p])
    return F, T, np.array(uvs)


_F, _T, UVS = _load()
QUADS = np.array([f for g, f in _F if g == 'body'])
QUADT = np.array([t for (g, f), t in zip(_F, _T) if g == 'body'])
SKIRTQ = np.array([f for g, f in _F if g == 'helper-skirt'])
W = np.zeros((mpfb.N, len(JN)))
for _b, _l in json.load(open(f'{_D}/rigs/standard/weights.mixamo.json'))['weights'].items():
    for _v, _x in _l:
        if _v < mpfb.N:
            W[_v, JI[_b.split(':')[1]]] += _x
# where the approved mesh has weights, they win (shoulders and neck were corrected there)
_pr = H.MESH['K_Body'][0]
_have = H.vid < NV
_w0 = np.zeros((len(H.vid), len(JN)))
for _c in range(4):
    _w0[np.arange(len(H.vid)), _pr['joints'][:, _c]] += _pr['weights'][:, _c]
W[H.vid[_have]] = _w0[_have]
W /= W.sum(1, keepdims=True) + 1e-9
REST0 = np.linalg.inv(np.array([m.reshape(4, 4).T for m in H.G.acc(SK['inverseBindMatrices']).astype(float)]))
J0 = REST0[:, :3, 3].copy()
POS = H.ALL                                     # rest positions of this base
DISP = POS - mpfb.FIN


def joints():
    """joint positions of this base: each moves with the skin around it"""
    out = J0.copy()
    for i, n in enumerate(JN):
        if 'Hair' in n or 'Head' in n:
            continue
        w = W[:NV, i] * np.exp(-(np.linalg.norm(mpfb.FIN[:NV] - J0[i], axis=1) / .07) ** 2)
        if w.sum() > .05:
            out[i] += (w[:, None] * DISP[:NV]).sum(0) / w.sum()
    m = {i: JN.index(n.replace('Left', '@').replace('Right', 'Left').replace('@', 'Right')) for i, n in enumerate(JN)}
    d = out - J0
    return J0 + np.array([(d[i] + d[m[i]] * [-1, 1, 1]) / 2 for i in range(len(JN))])


JOINTS = joints()


def top4(w):
    k = np.argsort(-w, 1)[:, :4]
    v = np.take_along_axis(w, k, 1)
    return k.astype(np.uint8), (v / (v.sum(1, keepdims=True) + 1e-9)).astype(np.float32)


def write_kgm(path, meta, **arrays):
    """small binary mesh: u32 header length, JSON header, little-endian arrays"""
    out, head = bytearray(), dict(meta, arrays={})
    for k, a in arrays.items():
        a = np.ascontiguousarray(a)
        while len(out) % 4:
            out.append(0)
        head['arrays'][k] = dict(offset=len(out), length=int(a.size), type=a.dtype.name)
        out += a.tobytes()
    h = json.dumps(head, separators=(',', ':')).encode()
    h += b' ' * (-len(h) % 4)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'wb').write(struct.pack('<I', len(h)) + h + bytes(out))


def vnormals(P, F):
    f = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    o = np.zeros_like(P)
    for c in range(3):
        np.add.at(o, F[:, c], f)
    return o / (np.linalg.norm(o, axis=1, keepdims=True) + 1e-12)
