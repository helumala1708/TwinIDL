"""Geometry of the neutral head: exact vertices of a calibrated average human on the avatar's topology (no smooth warp of any sculpt).
Anything MPFB defines as a target can be asked for with human(face) and unit(name); attachments follow by local similarity."""
import json
import os
import sys

import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path[:0] = [HERE, f'{ROOT}/backend']
import mpfb  # noqa: E402
from glb import Glb  # noqa: E402
from mpfb import smoothstep  # noqa: E402

EYE_SCALE = dict(feminine=1.24, masculine=1.16)[mpfb.BASE]                     # the only shared stylisation: eyes a little larger than life, around each person's own eye
G = Glb(f'{ROOT}/assets/master/kannamma_master.glb')
MESH = G.meshes()
B, BM = (MESH['K_Body'][k]['pos'].astype(float) for k in (0, 1))
_t = cKDTree(mpfb.FIN)
vid, vidM = _t.query(B)[1], _t.query(BM)[1]
LM_OLD = np.array(json.load(open(f'{ROOT}/assets/identity/landmark-map.json'))['points'])
eye_y = float(np.concatenate([p['pos'] for p in MESH['K_Eyes']])[:, 1].mean())
# vertices cut into the mesh after MPFB get the smooth (harmonic) interpolation of their neighbours' displacement
_e = np.concatenate([np.concatenate([v[p['tri']][:, [0, 1]], v[p['tri']][:, [1, 2]], v[p['tri']][:, [2, 0]]]) for v, p in ((vid, MESH['K_Body'][0]), (vidM, MESH['K_Body'][1]))])
EDGES = _e = np.unique(np.sort(_e, 1), axis=0)
_n = len(mpfb.BASIS)
_wt = 1 / (np.linalg.norm(mpfb.BASIS[_e[:, 0]] - mpfb.BASIS[_e[:, 1]], axis=1) + 2e-4)
_W = coo_matrix((np.r_[_wt, _wt], (np.r_[_e[:, 0], _e[:, 1]], np.r_[_e[:, 1], _e[:, 0]])), shape=(_n, _n)).tocsr()
_Lp = (diags(np.asarray(_W.sum(1)).ravel()) - _W).tocsr()
_used = np.unique(_e)
_unk, _kn = _used[_used >= mpfb.N], _used[_used < mpfb.N]
_lu = splu((_Lp[_unk][:, _unk] + diags(np.full(len(_unk), 1e-9))).tocsc())


def harmonic(d):
    d = d.copy()
    d[_unk] = -_lu.solve(np.asarray(_Lp[_unk][:, _kn] @ d[_kn]))
    return d


def fill(P):
    """positions on the MPFB base -> smooth positions for the added vertices too"""
    return mpfb.BASIS + harmonic(P - mpfb.BASIS)


_m = cKDTree(mpfb.BASIS).query(mpfb.BASIS * [-1, 1, 1])
_m1 = cKDTree(mpfb.BASIS[:mpfb.N]).query(mpfb.BASIS[:mpfb.N] * [-1, 1, 1])
MIR = np.r_[np.where(_m1[0] < 6e-4, _m1[1], np.arange(mpfb.N)), np.where(_m[0] < 2e-4, _m[1], np.arange(mpfb.N * 0, _n))[mpfb.N:]]
EYEBALL = (np.arange(14670, 14742), np.arange(14598, 14670))
_sel = np.unique(vid[(B[:, 1] > LM_OLD[152][1] - .012) & (vid < mpfb.N)])
_q = mpfb.FIN[_sel]


def sim(P):
    p = P[_sel]
    s = np.sqrt(((_q - _q.mean(0)) ** 2).sum() / ((p - p.mean(0)) ** 2).sum())
    return float(s), p.mean(0), _q.mean(0)


def sphere(P):
    x = np.linalg.lstsq(np.c_[2 * P, np.ones(len(P))], (P ** 2).sum(1), rcond=None)[0]
    return x[:3], float(np.sqrt(x[3] + x[:3] @ x[:3]))


def stylise(P, balls, k=EYE_SCALE):
    out = P.copy()
    for c, r in balls:
        f = 1 - smoothstep((np.linalg.norm((P - c) / [.032, .026, .045], axis=1) - .42) / .58)
        out += (P - c) * ((k - 1) * f)[:, None]
    return out


def human(face=(), race=mpfb.AVERAGE, style=True, **kw):
    """-> all MPFB-space vertices placed on the avatar's head, and the two eyeballs (centre, radius), wearer's right first"""
    P = fill(mpfb.human(race, face, **kw))
    s, a, b = sim(P)
    P = (P - a) * s + b
    balls = sorted((sphere(P[i]) for i in EYEBALL), key=lambda t: t[0][0])
    if style:
        P = stylise(P, balls)
        balls = [(c, r * EYE_SCALE) for c, r in balls]
    return P, balls


def fade(y):
    return smoothstep((y - (eye_y - (.165 if mpfb.BASE == 'feminine' else .148))) / (.06 if mpfb.BASE == 'feminine' else .042))[:, None]


# ---- the body below the head. Feminine: the approved one. Masculine: the male MPFB body on the same skeleton size, carrying only the broad
# proportions of the approved stylisation (never its bust or waist detail)
BODY = mpfb.FIN
if mpfb.BASE == 'masculine':
    _L = lambda s: mpfb.lib(f'macrodetails/universal-{s}-young-averagemuscle-averageweight') + sum(mpfb.lib(f'macrodetails/{r}-{s}-young') / 3 for r in mpfb.RACES)  # noqa: E731
    _f, _ml = mpfb.BASIS + _L('female'), mpfb.BASIS + _L('male') * .85 + .15 * mpfb.lib('macrodetails/universal-male-young-maxmuscle-averageweight')
    _fit = np.arange(13380)
    _fit = _fit[(mpfb.FIN[_fit, 1] < eye_y - .13)]

    def _to(src, dst):
        a, b = src[_fit], dst[_fit]
        k = np.sqrt(((b - b.mean(0)) ** 2).sum() / ((a - a.mean(0)) ** 2).sum())
        return (src - a.mean(0)) * k + b.mean(0)
    _c = mpfb.FIN - _to(_f, mpfb.FIN)
    from mpfb import Warp, centres, fps  # noqa: E402
    _cn = fps(mpfb.FIN[_fit], 130)
    _cn = np.r_[_cn, _cn * [-1, 1, 1]]
    _W = Warp(_cn, np.full(len(_cn), .34), mpfb.FIN[_fit][::2], _c[_fit][::2], np.ones(len(_fit[::2])), np.full(len(_cn), 6.))
    _m0 = _to(_ml, mpfb.FIN)
    BODY = fill_body = _m0 + _W(mpfb.FIN) - mpfb.FIN
    BODY[mpfb.N:] = mpfb.FIN[mpfb.N:] + (harmonic(np.where(np.arange(_n)[:, None] < mpfb.N, BODY - mpfb.FIN, 0)))[mpfb.N:]
    _mi = MIR[:mpfb.N]
    BODY[:mpfb.N] = (BODY[:mpfb.N] + BODY[_mi] * [-1, 1, 1]) / 2
    BODY[:, 1] += .0006 - BODY[:13380, 1].min()


def onto(P, base=None):
    """a placed head on the avatar's own neck and body"""
    base = BODY if base is None else base
    return base + (P - base) * fade(mpfb.FIN[:, 1])


def fill_sym(P):
    """left/right symmetric version, added vertices re-interpolated"""
    Q = P.copy()
    n = mpfb.N
    ok = MIR[:n] != np.arange(n)
    ok |= np.abs(mpfb.BASIS[:n, 0]) < 3e-4
    Q[:n][ok] = ((P[:n] + P[MIR[:n]] * [-1, 1, 1]) / 2)[ok]
    return P + harmonic(Q - P)


P0, BALLS = human()
P0 = fill_sym(P0)
c_ = (BALLS[1][0] + BALLS[0][0] * [-1, 1, 1]) / 2
r_ = (BALLS[0][1] + BALLS[1][1]) / 2
BALLS = [(c_ * [-1, 1, 1], r_), (c_, r_)]
_L = json.load(open(f'{ROOT}/assets/neutral/landmarks.json'))
_lm = (P0[vid][np.array(_L['tri'])] * np.array(_L['bary'])[..., None]).sum(1)
IN_UP, IN_LO = (78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308), (78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308)


def close_lips(P, L, k=1.):
    """brings the two lips together at rest; each lip gives half"""
    yu, yl = (L[list(i)][:, 1] for i in (IN_UP, IN_LO))
    yu, yl = (yu + yu[::-1]) / 2, (yl + yl[::-1]) / 2
    x = (L[list(IN_UP), 0] - L[list(IN_UP), 0][::-1]) / 2
    U, D = np.interp(P[:, 0], x, yu), np.interp(P[:, 0], x, yl)
    m = (U + D) / 2
    edge = 1 - smoothstep((np.abs(P[:, 0]) - x.max()) / .004)
    w = np.exp(-((P[:, 1] - m) / .0075) ** 2) * smoothstep((P[:, 2] - (L[13, 2] - .02)) / .008) * edge
    d = np.zeros_like(P)
    d[:, 1] = np.where(P[:, 1] > m, -1, 1) * np.maximum(U - D, 0) / 2 * k * w
    return d


P0 = P0 + close_lips(P0, _lm, 1.7)
ALL = onto(P0)                       # every vertex of the finished neutral body
Nb, NM = ALL[vid], ALL[vidM]
SC, SIM_A, SIM_B = sim(fill(mpfb.human(mpfb.AVERAGE)))


def mls(src, dst, P, sigma, k=48):
    """moves P with its neighbourhood src -> dst: weighted local similarity, so shapes keep their proportions"""
    d, i = cKDTree(src).query(P, k=min(k, len(src)))
    w = np.exp(-(d / np.maximum(sigma, d[:, [0]])) ** 2) + 1e-12
    w /= w.sum(1, keepdims=True)
    a, b = (src[i] * w[..., None]).sum(1), (dst[i] * w[..., None]).sum(1)
    X, Y = src[i] - a[:, None], dst[i] - b[:, None]
    U, S, V = np.linalg.svd(np.einsum('nk,nka,nkb->nab', w, X, Y))
    D = np.ones_like(S)
    D[:, 2] = np.sign(np.linalg.det(U) * np.linalg.det(V))
    R = np.einsum('nab,nb,nbc->nac', U, D, V)
    s = np.clip((S * D).sum(1) / ((X ** 2).sum(2) * w).sum(1), .5, 2)
    return b + s[:, None] * np.einsum('na,nab->nb', P - a, R)


def unit(name):
    """an MPFB expression unit as a displacement of every vertex, at the size of the neutral head"""
    d = mpfb.lib(f'expression/units/caucasian/{name}').copy()
    return harmonic(d) * SC
