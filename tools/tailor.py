"""Tailoring operations on top of garments.py."""
import numpy as np

import garments as G
import neutral_head as H
from garments import ANK, ARM, HIP, KNEE, LEGX, NECK, NV, P, WAIST, X, Y, Z, ax, band, clip, col, compact, cutall, join, lap, largest, lathe, loop, neck_d, rim, shell, top, trousers  # noqa: F401
from mpfb import smoothstep
import rig

FRONT = G.J['Spine2'][2]


def tee(**k):
    m, f = top(**k)
    return rim(cutall(m, f))


def runs(m, L, test):
    """longest consecutive stretch of an edge loop whose points satisfy test(p)"""
    ok = np.array([bool(test(m.pos[i])) for i in L])
    if ok.all() or not ok.any():
        return [L] if ok.all() else []
    s = int(np.argmin(ok))
    L, ok = np.roll(L, -s), np.roll(ok, -s)
    out, cur = [], []
    for i, o in zip(L, ok):
        if o:
            cur.append(i)
        elif cur:
            out.append(cur)
            cur = []
    if cur:
        out.append(cur)
    return sorted(out, key=len, reverse=True)


def near_neck(p, r):
    return np.linalg.norm((p - (NECK + [0, .012, .012])) / [1, 1.25, 1.15]) < r


def jacket(sleeve=1.93, hem=None, off=.02, gap=(.012, .03), neck=.07, loose=.006, collar=.032, lapel=0., vdepth=0., zip_=False, smooth=14, armoff=.013, closed=False, cuff=0.):
    """open-front garment: shell, cut down the middle, with a collar and (optionally) lapels"""
    hem = WAIST - .1 if hem is None else hem
    m, f = top(sleeve=sleeve, hem=hem, off=off, loose=loose, neck=neck, smooth=smooth, armoff=armoff)
    if not closed:
        t = np.clip((Y - hem) / (NECK[1] - hem), 0, 1)
        w = gap[1] + (gap[0] - gap[1]) * t + vdepth * smoothstep((t - .45) / .5)
        f['open'] = np.where(Z > FRONT - .01, ax - w, 9)[m.ids]
    hide = set(G.HIDE)
    m = cutall(m, f)
    if not closed:                       # an open garment hides nothing: the top underneath shows
        G.HIDE.clear()
        G.HIDE.update(hide)
        G.HIDE.update(np.nonzero((ARM > .25) & (ARM < sleeve - .12))[0].tolist())
    base = m
    L = loop(m, lambda q: q[:, 1].max())
    extra = []
    if L and collar:
        for r in runs(m, L, lambda p: near_neck(p, neck + .03))[:1]:
            up = lambda dy, o: lambda p, n, s, c: p + [0, dy, 0] + np.c_[(p - NECK)[:, 0], np.zeros(len(p)), (p - NECK)[:, 2]] / (np.hypot((p - NECK)[:, 0], (p - NECK)[:, 2])[:, None] + 1e-6) * o  # noqa: E731
            extra.append(band(m, r, [up(collar * .55, -.002), up(collar * .5, .001), up(collar * .02, .006), up(-collar * .55, .011), up(-collar * .5, .006)], 0, closed=False))
    if L and lapel:
        top_y, low = NECK[1] - .03, G.J['Spine1'][1]
        for s in (-1, 1):
            for r in runs(m, L, lambda p, s=s: p[0] * s > .003 and low < p[1] < top_y and p[2] > FRONT)[:1]:
                r = r if m.pos[r[0]][1] < m.pos[r[-1]][1] else r[::-1]

                def wing(k, s=s):
                    def fn(p, n, t, c):
                        w_ = lapel * np.sin(np.pi * np.clip(t * .86 + .02, 0, 1)) ** .8
                        return p + np.c_[s * w_ * k, np.zeros(len(p)), .0 * w_] + n * .0032
                    return fn
                extra.append(band(m, r, [lambda p, n, t, c: p + n * .003, wing(.5), wing(.5)], 1, closed=False))
    m = join(rim(base), *extra)
    if cuff:
        for s in (-1, 1):
            pass
    return m


def pleated(y0, y1, flare, folds=26, depth=.008, rows=14, cols=208, **k):
    return lathe(y0, y1, flare, rows=rows, cols=cols, folds=folds, depth=depth, **k)


def waistband(y, h=.016, off=.011, mat=1):
    hide = set(G.HIDE)
    m = shell((np.abs(Y - y) < h * 2.4 + .02) & (G.arm_w < .25), np.full(NV, off), smooth=4)
    m = cutall(m, dict(a=(Y - (y - h))[m.ids], b=((y + h) - Y)[m.ids]))
    G.HIDE.clear()
    G.HIDE.update(hide)
    m = rim(m)
    m.mat[:] = mat
    return m


def skirt(y0, y1, flare, folds=0, depth=.0, band_mat=None, hide=True, **k):
    s = pleated(y0, y1, flare, folds, depth, **k) if folds > 14 else lathe(y0, y1, flare, folds=folds, depth=depth, **k)
    if hide:
        G.HIDE.update(np.nonzero((Y < y0 - .012) & (Y > max(HIP - .05, y1 + .05)) & (G.arm_w < .2))[0].tolist())
    parts = [s]
    if band_mat is not None:
        parts.append(waistband(y0 - .004, mat=band_mat))
    return join(*parts)


def dress(sleeve=.5, neck=.085, vneck=0., waist=None, hem=None, flare=.1, folds=9, depth=.012, off=.008, rows=16, strap=False, **k):
    waist = WAIST + .035 if waist is None else waist
    m, f = top(sleeve=sleeve, hem=waist - .012, off=off, neck=neck, vneck=vneck, smooth=12)
    if strap:
        f['strap'] = (np.where(Y > NECK[1] - .115, .02 - np.abs(ax - .075), 9))[m.ids]
    b = rim(cutall(m, f))
    return join(b, skirt(waist, hem, flare, folds, depth, rows=rows, off=off + .003, **k))


def pocket(side, cy, h=.085, w=.06, off=.02, mat=0, like=None):
    """a cargo pocket on the outer thigh"""
    hide = set(G.HIDE)
    core = (np.sign(X) == side) & (np.abs(Y - cy) < h + .03) & (ax > LEGX + .01) & (G.arm_w < .2)
    m = shell(core, np.full(NV, off), smooth=2)
    m = cutall(m, dict(a=(Y - (cy - h / 2))[m.ids], b=((cy + h / 2) - Y)[m.ids], c=(w - np.abs(Z - P[core][:, 2].mean()))[m.ids], d=(ax - LEGX - .018)[m.ids]))
    G.HIDE.clear()
    G.HIDE.update(hide)
    m = rim(m, depth=.012)
    m.mat[:] = mat
    return m


def cargo(**k):
    t = trousers(**k)
    y = (HIP + KNEE) / 2 - .01
    return join(t, pocket(-1, y, off=.013 + k.get('wide', 0) * .6), pocket(1, y, off=.013 + k.get('wide', 0) * .6))


def stockings(top_y=None, off=.0016):
    top_y = HIP - .02 if top_y is None else top_y
    m = shell((G.leg_w > .4) & (Y < top_y + .05), np.full(NV, off), lo=.001, smooth=1, k=.2, wsmooth=0)
    return rim(cutall(m, dict(a=(top_y - Y)[m.ids])), depth=.001)


def ring(points, r, mat=0, closed=True, seg=6):
    """a thin tube along points on the body, carried by the skin under it"""
    q = np.asarray(points)
    n = len(q)
    t = np.roll(q, -1, 0) - np.roll(q, 1, 0) if closed else np.gradient(q, axis=0)
    t /= np.linalg.norm(t, axis=1)[:, None]
    ref = np.array([0, 1., 0])
    b = np.cross(t, ref)
    b /= np.linalg.norm(b, axis=1)[:, None] + 1e-9
    u = np.cross(b, t)
    a = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    pos = (q[:, None] + r * (np.cos(a)[None, :, None] * b[:, None] + np.sin(a)[None, :, None] * u[:, None])).reshape(-1, 3)
    tri = []
    for i in range(n if closed else n - 1):
        for k in range(seg):
            p0, p1 = i * seg + k, i * seg + (k + 1) % seg
            q0, q1 = ((i + 1) % n) * seg + k, ((i + 1) % n) * seg + (k + 1) % seg
            tri += [[p0, p1, q0], [p1, q1, q0]]
    w = G.W[G.BODYTREE.query(pos)[1]]
    m = G.Mesh(pos, np.array(tri), w, pos[:, :2] * 8)
    m.mat = np.full(len(tri), mat)
    return m


def blob(c, r, mat=0, stretch=(1, 1, 1), w=None):
    u, v = np.meshgrid(np.linspace(0, 2 * np.pi, 12, endpoint=False), np.linspace(0, np.pi, 8))
    pos = np.array(c) + r * np.stack([np.cos(u) * np.sin(v), np.cos(v), np.sin(u) * np.sin(v)], -1).reshape(-1, 3) * stretch
    tri = []
    for i in range(7):
        for k in range(12):
            a, b = i * 12 + k, i * 12 + (k + 1) % 12
            tri += [[a, b, a + 12], [b, b + 12, a + 12]]
    ww = np.tile(G.W[G.BODYTREE.query([c])[1]], (len(pos), 1)) if w is None else np.tile(w, (len(pos), 1))
    m = G.Mesh(pos, np.array(tri), ww, pos[:, :2] * 8)
    m.mat = np.full(len(tri), mat)
    return m


def necklace(drop=.05, r=.0012, width=.06, n=90, lift=.004):
    """hangs around the neck: rays from a centre line are stopped by the body, lower at the front"""
    out = []
    for a in np.linspace(0, 2 * np.pi, n, endpoint=False):
        f = (1 + np.cos(a)) / 2                                  # 1 at the front
        y = NECK[1] + .022 - drop * f ** 2.2 + .006 * (1 - f)
        c = np.array([0, y, NECK[2] + .004])
        d = np.array([np.sin(a), 0, np.cos(a)])
        rel = P - c
        t = rel @ d
        perp = np.linalg.norm(rel - t[:, None] * d, axis=1)
        ok = (perp < .011) & (t > 0) & (t < .13) & (col('Head') < .4)
        t_ = t[ok].max() if ok.any() else width
        out.append(c + d * (min(t_, .03 + width * 1.2) + lift))
    q = np.array(out)
    for _ in range(6):
        q = (np.roll(q, 1, 0) + q * 2 + np.roll(q, -1, 0)) / 4
    return ring(q, r), q


def wrist(side, at=1.86, w=.06, off=.0045, mat=0):
    hide = set(G.HIDE)
    m = shell((np.sign(X) == side) & (ARM > at - .3) & (ARM < at + .3), np.full(NV, off), smooth=3)
    m = cutall(m, dict(a=((ARM - (at - w)) * .2)[m.ids], b=(((at + w) - ARM) * .2)[m.ids]))
    G.HIDE.clear()
    G.HIDE.update(hide)
    m = rim(m, depth=.002)
    m.mat[:] = mat
    return m


def lobes():
    """ear lobes of this base, from where the approved studs sit"""
    out = []
    for n in ('K_StudL', 'K_StudR'):
        c = H.MESH[n][0]['pos'].astype(float).mean(0)
        out.append(H.mls(H.B, H.Nb, c[None], .006)[0])
    return out
