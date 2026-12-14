"""Garments grown on a base's own body (KP_BASE): offset shells cut along clean lines, with rims, or lathed skirts. Original geometry.
A garment stores joint weights, so it follows every clip, and the body-shape field moves it with the skin at run time."""
import json
import os
import sys

import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.spatial import ConvexHull, cKDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mpfb  # noqa: E402
import neutral_head as H  # noqa: E402
import rig  # noqa: E402
from mpfb import smoothstep  # noqa: E402

NV = rig.NV
P = rig.POS[:NV]
TRI = np.concatenate([rig.QUADS[:, [0, 1, 2]], rig.QUADS[:, [0, 2, 3]]])
UV0 = np.zeros((NV, 2))
UV0[rig.QUADS.ravel()] = rig.UVS[rig.QUADT.ravel()]
N = rig.vnormals(P, TRI)
W = rig.W[:NV]
J = {n: rig.JOINTS[i] for n, i in rig.JI.items()}
col = lambda *names: sum(W[:, rig.JI[n]] for n in names)  # noqa: E731
HAND = [n for n in rig.JI if 'Hand' in n]
MASC = mpfb.BASE == 'masculine'
X, Y, Z = P.T
ax = np.abs(X)
arm_w = col('LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', *HAND)
hand_w = col(*HAND)
leg_w = col('LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase')
A_, E_, W_ = J['LeftArm'], J['LeftForeArm'], J['LeftHand']
_q = np.c_[ax, Y, Z]


def along(a, b):
    d = b - a
    return ((_q - a) @ d) / (d @ d)


ARM = np.where(arm_w > .22, np.where(along(E_, W_) > 0, 1 + np.maximum(along(E_, W_), 0), np.minimum(along(A_, E_), 1)), -1.)      # 0 shoulder, 1 elbow, 2 wrist
HIP, KNEE, ANK = J['LeftUpLeg'][1], J['LeftLeg'][1], J['LeftFoot'][1]
WAIST = J['Spine'][1]
NECK = J['Neck']
HEADCUT = H.eye_y - .115
LEGX = np.where(Y > KNEE, np.interp(Y, [KNEE, HIP], [J['LeftLeg'][0], J['LeftUpLeg'][0]]), np.interp(Y, [ANK, KNEE], [J['LeftFoot'][0], J['LeftLeg'][0]]))
LEGZ = np.where(Y > KNEE, np.interp(Y, [KNEE, HIP], [J['LeftLeg'][2], J['LeftUpLeg'][2]]), np.interp(Y, [ANK, KNEE], [J['LeftFoot'][2], J['LeftLeg'][2]]))
neck_d = np.linalg.norm((P - (NECK + [0, .012, .012])) / [1, 1.25, 1.15], axis=1)       # distance from the base of the neck
BODYTREE = cKDTree(P)


class Mesh:
    def __init__(self, pos, tri, w, uv, mat='main'):
        self.pos, self.tri, self.w, self.uv = pos, tri, w, uv
        self.mat = np.zeros(len(tri), int)


def lap(n, tri):
    e = np.unique(np.sort(np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]), 1), axis=0)
    A = coo_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(n, n)).tocsr()
    return diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A


def shell(mask, off, lo=.003, smooth=8, push=None, k=.6, wsmooth=3):
    """offset copy of the body where mask is true; off may vary per vertex; push() reshapes before smoothing"""
    t = TRI[mask[TRI].all(1)]
    ids = np.unique(t)
    back = np.full(NV, -1)
    back[ids] = np.arange(len(ids))
    t = back[t]
    off = np.broadcast_to(off, NV)[ids]
    q = P[ids] + N[ids] * off[:, None]
    if push is not None:
        q = push(q, ids)
    M = lap(len(ids), t)
    if np.ndim(k):
        k = np.asarray(k)[ids][:, None]
    b, n = P[ids], N[ids]
    for _ in range(smooth):
        q = q * (1 - k) + (M @ q) * k
        d = ((q - b) * n).sum(1)
        need = np.minimum(off, np.maximum(lo, off * .55))
        q = q + n * np.maximum(need - d, 0)[:, None]
    w = W[ids].copy()
    for _ in range(wsmooth):
        w = .5 * w + .5 * (M @ w)
    m = Mesh(q, t, w, UV0[ids].copy())
    m.ids = ids
    return m


def clip(m, f, fill=None):
    """keeps f >= 0, cutting triangles exactly along the line; f is per body vertex or a function of position"""
    v = f(m.pos) if callable(f) else f
    t, keep = m.tri, v >= 0
    inside = keep[t].sum(1)
    out = [t[inside == 3]]
    mt = [m.mat[inside == 3]]
    newp, neww, newu, neww2, cache = [], [], [], [], {}
    base = len(m.pos)
    nid, newid = [], []

    def cut(a, b):
        key = (min(a, b), max(a, b))
        if key not in cache:
            s = v[a] / (v[a] - v[b])
            newp.append(m.pos[a] * (1 - s) + m.pos[b] * s)
            neww.append(m.w[a] * (1 - s) + m.w[b] * s)
            newu.append(m.uv[a] * (1 - s) + m.uv[b] * s)
            cache[key] = base + len(newp) - 1
        return cache[key]
    for tr, mm, c in zip(t[(inside > 0) & (inside < 3)], m.mat[(inside > 0) & (inside < 3)], inside[(inside > 0) & (inside < 3)]):
        r = [i for i in range(3) if keep[tr[i]] == (c == 1)][0]
        a, b, d = tr[r], tr[(r + 1) % 3], tr[(r + 2) % 3]
        if c == 1:
            out.append(np.array([[a, cut(a, b), cut(a, d)]]))
            mt.append([mm])
        else:
            p, q = cut(b, a), cut(d, a)
            out.append(np.array([[p, b, d], [p, d, q]]))
            mt.append([mm, mm])
    pos = np.r_[m.pos, np.array(newp).reshape(-1, 3)]
    w = np.r_[m.w, np.array(neww).reshape(-1, m.w.shape[1])]
    uv = np.r_[m.uv, np.array(newu).reshape(-1, 2)]
    return compact(pos, np.concatenate(out), w, uv, np.concatenate(mt))


def compact(pos, tri, w, uv, mat):
    u, inv = np.unique(tri, return_inverse=True)
    m = Mesh(pos[u], inv.reshape(-1, 3), w[u], uv[u])
    m.mat = np.asarray(mat)
    return m


def boundary(m):
    e = np.concatenate([m.tri[:, [0, 1]], m.tri[:, [1, 2]], m.tri[:, [2, 0]]])
    s = {tuple(x) for x in e}
    return [x for x in s if (x[1], x[0]) not in s]


def rim(m, depth=.004, curl=.0015):
    """turns every open edge inward, so garments have thickness and no paper edge"""
    e = np.array(boundary(m))
    if not len(e):
        return m
    n = rig.vnormals(m.pos, m.tri)
    ids = np.unique(e)
    # smooth the cut line a little along itself
    back = {v: i for i, v in enumerate(ids)}
    nb = [[] for _ in ids]
    for a, b in e:
        nb[back[a]].append(b)
        nb[back[b]].append(a)
    for _ in range(5):
        mean = np.array([m.pos[x].mean(0) if len(x) >= 2 else m.pos[i] for i, x in zip(ids, nb)])
        m.pos[ids] = .5 * m.pos[ids] + .5 * mean
    base = len(m.pos)
    inner = m.pos[ids] - n[ids] * depth
    t = np.array([[a, base + back[a], b] for a, b in e] + [[b, base + back[a], base + back[b]] for a, b in e])
    r = Mesh(np.r_[m.pos, inner], np.r_[m.tri, t[:, [0, 1, 2]]], np.r_[m.w, m.w[ids]], np.r_[m.uv, m.uv[ids]])
    r.mat = np.r_[m.mat, np.zeros(len(t), int)]
    return r


def join(*ms):
    pos, tri, w, uv, mat, o = [], [], [], [], [], 0
    for k, m in enumerate(ms):
        pos.append(m.pos)
        tri.append(m.tri + o)
        w.append(m.w)
        uv.append(m.uv)
        mat.append(m.mat)
        o += len(m.pos)
    r = Mesh(np.concatenate(pos), np.concatenate(tri), np.concatenate(w), np.concatenate(uv))
    r.mat = np.concatenate(mat)
    return r


def loop(m, pick):
    """one ordered open edge (the one whose mean position scores highest)"""
    nxt = {}
    for a, b in boundary(m):
        nxt[a] = b
    loops, seen = [], set()
    for s in list(nxt):
        if s in seen:
            continue
        L, c = [], s
        while c in nxt and c not in seen:
            seen.add(c)
            L.append(c)
            c = nxt[c]
        if len(L) > 8:
            loops.append(L)
    return max(loops, key=lambda L: pick(m.pos[L])) if loops else None


def band(m, L, steps, mat=0, closed=True):
    """extrudes an edge loop through a list of functions(p, normal, t along the loop) -> p"""
    n = rig.vnormals(m.pos, m.tri)[L]
    base, rows = m.pos[L], [m.pos[L]]
    c = base.mean(0)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(base, axis=0), axis=1))]
    s = s / s[-1]
    for f in steps:
        rows.append(f(rows[-1].copy(), n, s, c))
    k = len(L)
    pos = np.concatenate(rows)
    tri = []
    for r in range(len(rows) - 1):
        for i in range(k if closed else k - 1):
            a, b = r * k + i, r * k + (i + 1) % k
            tri += [[a, a + k, b], [b, a + k, b + k]]
    q = Mesh(pos, np.array(tri), np.tile(m.w[L], (len(rows), 1)), np.c_[np.tile(s * .22, len(rows)), np.repeat(np.arange(len(rows)) * .009, k)])
    q.mat = np.full(len(tri), mat)
    return q


def lathe(y0, y1, flare, rows=14, cols=96, folds=0, depth=0., off=.012, zc=None, hang=0.):
    """a skirt: rings from the waist down, never inside the body, with fold depth growing towards the hem"""
    core = (arm_w < .25) & (Y < y0 + .02)
    pos, w, uv = [], [], []
    ang = np.linspace(0, 2 * np.pi, cols, endpoint=False)
    u = np.stack([np.sin(ang), np.cos(ang)], 1)
    prev = None
    c = np.array([0, P[(np.abs(Y - y0) < .02) & core][:, 2].mean()])
    for r in range(rows):
        t = r / (rows - 1)
        y = y0 + (y1 - y0) * t
        s = P[core & (np.abs(Y - y) < .022)]
        rad = np.full(cols, .02)
        if len(s):
            q = s[:, [0, 2]] - c
            rad = np.max(q @ u.T, 0)              # support function: the convex outline, so it bridges the legs
            rad = np.array([np.max([np.linalg.norm(p_) if abs(np.arctan2(p_[0] * d[1] - p_[1] * d[0], p_ @ d)) < .12 else 0 for p_ in q]) for d in u])
            hull = q[ConvexHull(q).vertices]
            hx, hy = hull.T
            rad2 = []
            for d in u:
                best = 0
                for i in range(len(hull)):
                    a, b = hull[i], hull[(i + 1) % len(hull)]
                    M_ = np.array([[d[0], a[0] - b[0]], [d[1], a[1] - b[1]]])
                    if abs(np.linalg.det(M_)) > 1e-12:
                        s_, k_ = np.linalg.solve(M_, a)
                        if 0 <= k_ <= 1 and s_ > 0:
                            best = max(best, s_)
                rad2.append(best)
            rad = np.array(rad2)
        rad = rad + off * (.35 + .65 * smoothstep(t / .14)) + flare * t ** .8
        if prev is not None:
            rad = np.maximum(rad, prev * (1 - hang * .02))
        prev = rad.copy()
        f = depth * t ** 1.2 * np.cos(ang * folds) if folds else 0
        rr = rad + f + depth * t
        pos.append(np.c_[u[:, 0] * rr + c[0], np.full(cols, y), u[:, 1] * rr + c[1]])
        uv.append(np.c_[ang / 6.283 * 3, np.full(cols, t)])
    pos, uv = np.concatenate(pos), np.concatenate(uv)
    tri = []
    for r in range(rows - 1):
        for i in range(cols):
            a, b = r * cols + i, r * cols + (i + 1) % cols
            tri += [[a, b, a + cols], [b, b + cols, a + cols]]
    tri = np.array(tri)
    d, k = cKDTree(P[core]).query(pos, k=12)
    ww = W[core][k]
    g = 1 / (d + .01)
    w = (ww * g[..., None]).sum(1) / g.sum(1)[:, None]
    # between the legs both thighs share the cloth
    M = lap(len(pos), tri)
    for _ in range(14):
        w = .4 * w + .6 * (M @ w)
    tri = tri[:, [0, 2, 1]]
    m = Mesh(pos, tri, w, uv)
    return m


# ------------------------------------------------------------------ building blocks
def top(sleeve=.5, hem=None, off=.009, loose=0., neck=.068, vneck=0., smooth=10, open_=0., armoff=None, strap=None):
    hem = WAIST - .10 if hem is None else hem
    core = ((Y > hem - .05) | (ARM > .15)) & (Y < HEADCUT + .02) & (hand_w < .5) & (leg_w < .995)
    o = np.full(NV, off)
    arm = ARM > .0
    o = np.where(arm, off if armoff is None else armoff, o)
    o = o + loose * smoothstep((J['Spine2'][1] - Y) / .22) * (ARM < .05)
    neck_edge = smoothstep((neck + .05 - neck_d) / .05)
    o = o * (1 - .55 * neck_edge)
    m = shell(core, o, smooth=smooth)
    v = lambda arr: arr[m.ids]  # noqa: E731
    f = {}
    f['hem'] = v(np.where(ARM > .15, 9, Y - hem))
    f['slv'] = v(np.where(ARM < 0, 9, (sleeve - ARM) * .19))
    f['neck'] = v(np.minimum(neck_d - neck, 9) if not vneck else np.where(Z > J['Neck'][2], neck_d - neck - vneck * np.clip(1 - ax / .05, 0, 1) * (Y < NECK[1] + .03), neck_d - neck))
    f['chin'] = v((.3 - col('Head')) * .08)
    if strap is not None:
        f['strap'] = v(strap)
    return m, f


HIDE = set()
_rest = None


def covers_of(hide):
    """per drawn skin vertex, 1 where the garment hides it: first the base mesh, then the body that fills its gaps"""
    global _rest
    if _rest is None:
        import struct
        b = open(f'{mpfb.ASSET}/body.kgm', 'rb').read()
        n = struct.unpack_from('<I', b)[0]
        a = json.loads(b[4:4 + n])['arrays']['position']
        pos = np.frombuffer(b, np.float32, a['length'], 4 + n + a['offset']).reshape(-1, 3)
        _rest = BODYTREE.query(pos)[1]
    h = np.zeros(NV, np.uint8)
    h[list(hide)] = 1
    v = H.vid
    k = np.where(v < NV, h[np.minimum(v, NV - 1)], 0).astype(np.uint8)
    return k, h[_rest]


def largest(m, keep=.12):
    """drops stray islands"""
    from scipy.sparse.csgraph import connected_components
    t = m.tri
    A = coo_matrix((np.ones(len(t) * 2), (np.r_[t[:, 0], t[:, 1]], np.r_[t[:, 1], t[:, 2]])), shape=(len(m.pos),) * 2)
    _, lab = connected_components(A, directed=False)
    c = np.bincount(lab[t[:, 0]], minlength=lab.max() + 1)
    ok = (c >= keep * c.max())[lab[t[:, 0]]]
    q = compact(m.pos, t[ok], m.w, m.uv, m.mat[ok])
    return q


def cutall(m, fs):
    for k in fs:
        val = fs[k]
        # values live on the vertices of the first mesh; carry them through each cut as an extra weight column
        pass
    cols_ = np.stack(list(fs.values()), 1)
    w0 = m.w.shape[1]
    HIDE.update(m.ids[cols_.min(1) > .011].tolist())       # skin well inside the cut lines is not drawn while this is worn
    m.w = np.c_[m.w, cols_]
    for i in range(cols_.shape[1]):
        m = clip(m, m.w[:, w0 + i])
    m.w = m.w[:, :w0]
    return largest(m)


def collar(m, h=.03, out=.012, mat=0, pick=lambda q: q[:, 1].mean() - 2 * abs(q[:, 0].mean())):
    L = loop(m, pick)
    if not L:
        return m
    up = lambda dy, o: lambda p, n, s, c: p + [0, dy, 0] + (p - c) / (np.linalg.norm((p - c) * [1, 0, 1], axis=1)[:, None] + 1e-6) * [1, 0, 1] * o  # noqa: E731
    return join(m, band(m, L, [up(h * .55, -.004), up(h * .45, 0), up(h * .05, out * .35), up(-h * .6, out * .4)], mat))


def trousers(hem=None, off=.007, wide=.0, rise=None, smooth=12, mat=0, belt=None):
    hem = ANK + .02 if hem is None else hem
    rise = WAIST - .055 if rise is None else rise
    core = (Y < rise + .05) & (Y > hem - .05) & (arm_w < .3)
    below = smoothstep((HIP - .03 - Y) / (HIP - ANK))

    def push(q, ids):
        sgn = np.sign(P[ids, 0])
        r = np.stack([q[:, 0] - sgn * LEGX[ids], q[:, 2] - LEGZ[ids]], 1)
        n_ = np.linalg.norm(r, axis=1)[:, None] + 1e-6
        inner = (P[ids, 0] * sgn < LEGX[ids])
        g = (wide * below[ids] * np.where(inner, .6, 1))[:, None]
        q = q.copy()
        q[:, [0, 2]] += r / n_ * g
        q[:, 0] = np.where(sgn > 0, np.maximum(q[:, 0], .003), np.minimum(q[:, 0], -.003)) if len(ids) else q[:, 0]
        return q
    m = shell(core, np.full(NV, off), smooth=smooth, push=push)
    m = cutall(m, dict(hem=(Y - hem)[m.ids], rise=(rise - Y)[m.ids]))
    if belt is not None:
        m.mat[m.pos[m.tri][:, :, 1].min(1) > rise - .018] = belt
    return rim(m)


def shoes(height=.03, off=.007, sole=.013, heel=0., smooth=70, tongue=0., toe=.0):
    core = col('LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase', 'LeftLeg', 'RightLeg') > .5
    core &= Y < ANK + height + .05
    bulk = np.full(NV, off) + .004 * smoothstep((Z - J['LeftToeBase'][2]) / .03)
    m = shell(core, bulk, lo=.004, smooth=smooth, k=.08 + .67 * smoothstep((ANK + .012 - Y) / .03), wsmooth=6)
    m = cutall(m, dict(h=(ANK + height - Y)[m.ids]))
    m.pos[:, 1] = np.maximum(m.pos[:, 1], .002)
    flat = smoothstep((.016 - m.pos[:, 1]) / .012)
    m.pos[:, 1] = m.pos[:, 1] * (1 - flat) + .003 * flat
    m = rim(m)
    parts = [m]
    for s in (-1, 1):
        q = m.pos[(np.sign(m.pos[:, 0]) == s) & (m.pos[:, 1] < .035)]
        h = ConvexHull(q[:, [0, 2]])
        o = q[h.vertices][:, [0, 2]]
        # even resampling of the outline
        o = np.r_[o, o[:1]]
        L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(o, axis=0), axis=1))]
        u = np.linspace(0, L[-1], 48, endpoint=False)
        o = np.stack([np.interp(u, L, o[:, 0]), np.interp(u, L, o[:, 1])], 1)
        for _ in range(3):
            o = (o + np.roll(o, 1, 0) + np.roll(o, -1, 0)) / 3
        c = o.mean(0)
        o = c + (o - c) * 1.035
        rows = [(.010, .995), (.010, 1.015), (-sole, 1.015), (-sole, .97)]
        back = smoothstep((c[1] - .005 - o[:, 1]) / .03)
        pos = []
        for y, k in rows:
            yy = np.full(len(o), y)
            if y < 0 and heel:
                yy = yy + (sole * .35) * (1 - back) - heel * back
            pos.append(np.c_[c[0] + (o[:, 0] - c[0]) * k, yy, c[1] + (o[:, 1] - c[1]) * k])
        pos = np.concatenate(pos + [np.array([[c[0], -sole - (heel if heel else 0) * .4, c[1]], [c[0], .010, c[1]]])])
        n = len(o)
        tri = []
        for r in range(3):
            for i in range(n):
                a, b = r * n + i, r * n + (i + 1) % n
                tri += [[a, b, a + n], [b, b + n, a + n]]
        tri += [[3 * n + i, 3 * n + (i + 1) % n, 4 * n] for i in range(n)] + [[i, (i + 1) % n, 4 * n + 1] for i in range(n)]
        tri = np.array(tri)
        ar = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])
        if (ar * (pos[tri].mean(1) - pos.mean(0))).sum() < 0:
            tri = tri[:, [0, 2, 1]]
        w = W[BODYTREE.query(pos)[1]]
        f = Mesh(pos, tri, w, pos[:, [0, 2]] * 8)
        f.mat = np.ones(len(tri), int)
        parts.append(f)
    return join(*parts)


def save(item, slot, label, m, mats, covers=(), **meta):
    """mats: list of {name, color, rough, metal, fabric}; each becomes a colour the user can change"""
    n = rig.vnormals(m.pos, m.tri)
    order = np.argsort(m.mat, kind='stable')
    tri, mt = m.tri[order], m.mat[order]
    groups = [dict(start=int((mt < k).sum() * 3), count=int((mt == k).sum() * 3), **mats[k]) for k in range(len(mats)) if (mt == k).any()]
    j, w = rig.top4(m.w)
    ck, cr = covers_of(HIDE)
    HIDE.clear()
    rig.write_kgm(f'{mpfb.ASSET}/wardrobe/{item}.kgm', dict(id=item, slot=slot, label=label, base=mpfb.BASE, groups=groups, covers=list(covers), joints=rig.JN, **meta),
                  position=m.pos.astype(np.float32), normal=n.astype(np.float32), uv=m.uv.astype(np.float32), joints=j, weights=w, index=tri.ravel().astype(np.uint32), hideBase=ck, hideRest=cr)
    return dict(id=item, slot=slot, label=label, base=mpfb.BASE, triangles=len(tri), colors=[dict(name=g['name'], color=g['color']) for g in groups], **meta)


def mat(name, color, fabric='plain', rough=.85, metal=0.):
    return dict(name=name, color=color, fabric=fabric, rough=rough, metal=metal)
