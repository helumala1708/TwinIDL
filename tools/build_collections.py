"""The theme collections (TwinIDL): adds garments to a base's wardrobe (KP_BASE) and writes collections.json, the complete outfits of every world.
The garments that were there before are not rebuilt. Arguments: ids to rebuild only those."""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import garments as G  # noqa: E402
import mpfb  # noqa: E402
import tailor as T  # noqa: E402
from garments import ANK, ARM, HIP, KNEE, MASC, NV, WAIST, X, Y, Z, ax, band, cutall, join, loop, mat, rim, save, shell, shoes, top, trousers  # noqa: E402
from tailor import cargo, dress, jacket, skirt, stockings, tee, waistband  # noqa: E402

ONLY, NEW, LOOKS = sys.argv[1:], [], {}
THIGH = (HIP + KNEE) / 2
SHIN = (KNEE + ANK) / 2
leather = lambda c, r=.42: mat('Leather', c, 'leather', r)  # noqa: E731
sole = lambda c: mat('Sole', c, 'plain', .85)  # noqa: E731
SPARE = ('legwear',)


def add(theme, item, slot, label, fn, mats, **k):
    if ONLY and item not in ONLY:
        return
    G.HIDE.clear()
    m = fn()
    if slot in SPARE:
        G.HIDE.clear()
    NEW.append(save(item, slot, label, m, mats, themes=[theme], **k))
    print('  %-24s %5d triangles' % (item, NEW[-1]['triangles']), flush=True)


def look(theme, id, name, **slots):
    LOOKS.setdefault(theme, []).append(dict(id=id, name=name, outfit=slots))


def collared(h=.034, out=.012, mat_=1, cuff=False, placket=True, **k):
    """a shirt: a turned-down collar, and a strip down the front where the buttons would be"""
    m, f = top(**k)
    m = cutall(m, f)
    parts = []
    hide = set(G.HIDE)
    L = loop(m, lambda q: q[:, 1].mean() - 2 * abs(q[:, 0].mean()))
    if L:
        up = lambda dy, o: lambda p, n, s, c: p + [0, dy, 0] + (p - c) / (np.linalg.norm((p - c) * [1, 0, 1], axis=1)[:, None] + 1e-6) * [1, 0, 1] * o  # noqa: E731
        parts.append(band(m, L, [up(h * .55, -.003), up(h * .45, .001), up(h * .05, out * .4), up(-h * .7, out * .5), up(-h * .35, out * .1)], mat_))
    if placket:
        hem = k.get('hem', WAIST - .1)
        s = shell((Z > T.FRONT - .02) & (ax < .05) & (ARM < .05) & (G.hand_w < .5), np.full(NV, k.get('off', .009) + k.get('loose', 0) * .7 + .0022), smooth=k.get('smooth', 10))
        s = cutall(s, dict(a=(.0105 - ax)[s.ids], b=(Y - hem - .004)[s.ids], c=(G.NECK[1] - .03 - Y)[s.ids]))
        s = rim(s, depth=.002)
        s.mat[:] = mat_
        parts.append(s)
    G.HIDE.clear()
    G.HIDE.update(hide)
    return join(rim(m), *parts)


def patch(cx, cy, w, h, off, mat_=1, front=True, smooth=10):
    """a printed or sewn-on panel lying on the cloth"""
    hide = set(G.HIDE)
    s = shell((G.N[:, 2] > .15) & (Z > T.FRONT - .02) & (np.abs(X - cx) < w + .04) & (np.abs(Y - cy) < h + .04) & (G.arm_w < .3), np.full(NV, off), smooth=smooth)
    s = cutall(s, dict(a=(w - np.abs(X - cx))[s.ids], b=(h - np.abs(Y - cy))[s.ids]))
    G.HIDE.clear()
    G.HIDE.update(hide)
    s = rim(s, depth=.0015)
    s.mat[:] = mat_
    return s


CHEST = G.J['Spine2'][1] - (.012 if MASC else .02)


def graphic(**k):
    o = k.get('off', .011) + k.get('loose', 0) * .25 + .004
    return join(tee(**k), patch(0, CHEST, .062, .05, o), patch(0, CHEST - .0, .035, .024, o + .002, 2))


def knees(m, off, wide):
    """worn-through knees: lighter panels"""
    hide = set(G.HIDE)
    out = [m]
    for s in (-1, 1):
        for y, h in ((KNEE + .015, .016), (KNEE + .085, .009)):
            q = shell((np.sign(X) == s) & (np.abs(Y - y) < h + .04) & (G.leg_w > .4) & (Z > np.median(Z[np.abs(Y - y) < .03]) - .02), np.full(NV, off + wide * .55 + .0035), smooth=6)
            cx = np.median(G.LEGX[np.abs(Y - y) < .02])
            q = cutall(q, dict(a=(h - np.abs(Y - y))[q.ids], b=(.034 - np.abs(X - s * cx))[q.ids], c=(Z - np.median(Z[(np.abs(Y - y) < .03) & (G.leg_w > .4)]) - .006)[q.ids]))
            q = rim(q, depth=.0015)
            q.mat[:] = 1
            out.append(q)
    G.HIDE.clear()
    G.HIDE.update(hide)
    return join(*out)


def hoodie(**k):
    """a pullover whose neck rises into a folded hood at the back, with a kangaroo pocket"""
    m, f = top(**k)
    m = cutall(m, f)
    hide = set(G.HIDE)
    L = loop(m, lambda q: q[:, 1].mean() - 2 * abs(q[:, 0].mean()))
    parts = []
    if L:
        c0 = m.pos[L].mean(0)
        back = lambda p: np.clip((c0[2] + .02 - p[:, 2]) / .07, 0, 1)[:, None]  # noqa: E731

        def step(dy, o, by, bo):
            return lambda p, n, s, c: p + np.c_[np.zeros(len(p)), dy + by * back(p)[:, 0], np.zeros(len(p))] + (p - c) / (np.linalg.norm((p - c) * [1, 0, 1], axis=1)[:, None] + 1e-6) * [1, 0, 1] * (o + bo * back(p))
        parts.append(band(m, L, [step(.014, .004, .006, .004), step(.010, .010, .012, .012), step(-.004, .010, .004, .022), step(-.018, .006, -.022, .010), step(-.010, -.004, -.026, -.010), step(-.002, -.010, -.010, -.024)], 0))
    o = k.get('off', .01) + k.get('loose', 0) + .003
    parts.append(patch(0, WAIST - .045, .075, .042, o, 1, smooth=12))
    G.HIDE.clear()
    G.HIDE.update(hide)
    return join(rim(m), *parts)


def cuffed(hem, off, wide, **k):
    """joggers: gathered at the ankle by a ribbed band"""
    t = trousers(off=off, wide=wide, hem=hem - .014, **k)
    hide = set(G.HIDE)
    c = shell((G.leg_w > .4) & (np.abs(Y - hem) < .07), np.full(NV, off + .004), smooth=5)
    c = rim(cutall(c, dict(a=(Y - (hem - .035))[c.ids], b=((hem + .022) - Y)[c.ids])))
    c.mat[:] = 1
    G.HIDE.clear()
    G.HIDE.update(hide)
    return join(t, c)


def ribbed(m, y, off):
    """a knitted waistband at the hem of a jacket"""
    hide = set(G.HIDE)
    b = shell((np.abs(Y - y) < .06) & (G.arm_w < .25) & ~((Z > T.FRONT - .03) & (ax < .02)), np.full(NV, off), smooth=6)
    b = rim(cutall(b, dict(a=(Y - (y - .02))[b.ids], c=((y + .02) - Y)[b.ids], d=np.where(Z > T.FRONT - .03, ax - .022, 9)[b.ids])))
    b.mat[:] = 1
    G.HIDE.clear()
    G.HIDE.update(hide)
    return join(m, b)


hi = lambda c, s: [mat('Upper', c, 'linen', .85), sole(s)]  # noqa: E731
if not MASC:
    R = 'rebel'
    add(R, 'rebel-graphic', 'top', 'Oversized graphic tee', lambda: graphic(sleeve=.92, off=.011, loose=.02, neck=.074, hem=WAIST - .17, armoff=.02), [mat('Fabric', '#1c1a1b', 'plain', .95), mat('Print', '#a3122c', 'plain', .9), mat('Print 2', '#d9d4d0', 'plain', .9)])
    add(R, 'rebel-shorts', 'bottom', 'Denim shorts', lambda: trousers(off=.008, wide=.03, hem=THIGH + .05, belt=1), [mat('Denim', '#23262c', 'denim'), leather('#151213')])
    add(R, 'rebel-combat', 'footwear', 'Combat boots', lambda: shoes(height=.14, off=.0145, sole=.032, heel=.006), [leather('#121011', .5), sole('#0c0b0b')], lift=.034)
    add(R, 'rebel-crop', 'top', 'Black crop top', lambda: tee(sleeve=.06, off=.0065, neck=.088, hem=WAIST + .06), [mat('Fabric', '#151315', 'knit')])
    add(R, 'rebel-wide', 'bottom', 'Wide-leg trousers', lambda: trousers(off=.007, wide=.05, rise=WAIST - .005, belt=1), [mat('Fabric', '#1b191b', 'wool', .95), leather('#0e0c0d')])
    add(R, 'rebel-hightops', 'footwear', 'High-top sneakers', lambda: shoes(height=.05, off=.0085, sole=.018), hi('#191718', '#e6e2de'), lift=.018)
    add(R, 'rebel-denim', 'outer', 'Denim jacket', lambda: jacket(hem=WAIST - .05, off=.019, gap=(.03, .05), collar=.032, loose=.004), [mat('Denim', '#39465a', 'denim'), mat('Denim 2', '#2f3a4b', 'denim')])
    add(R, 'rebel-mini', 'bottom', 'Dark skirt', lambda: skirt(WAIST, THIGH + .015, .045, 0, 0, 1), [mat('Fabric', '#191619', 'plain', .55), mat('Waistband', '#131013', 'plain', .5)], skirt=True)
    add(R, 'rebel-tights', 'legwear', 'Black tights', stockings, [mat('Fabric', '#151214', 'plain', .8)])
    add(R, 'rebel-ankle', 'footwear', 'Ankle boots', lambda: shoes(height=.05, off=.0105, sole=.016, heel=.026), [leather('#161214', .35), sole('#0d0b0c')], lift=.03)
    add(R, 'rebel-street', 'top', 'Crimson streetwear top', lambda: hoodie(sleeve=1.88, off=.011, loose=.014, neck=.076, hem=WAIST - .05, armoff=.017), [mat('Fabric', '#8f1228', 'wool', .95), mat('Pocket', '#7a0e21', 'wool', .95)])
    add(R, 'rebel-slim', 'bottom', 'Black slim trousers', lambda: trousers(off=.005, wide=.004, rise=WAIST - .03, belt=1), [mat('Fabric', '#171517', 'plain', .9), leather('#0e0c0d')])
    ACC = dict(neck='rebel-chain', wrist='rebel-cuff')
    look(R, 'rebel-1', 'Leather and cargo', outer='rebel-jacket', top='rebel-top', bottom='rebel-cargo', footwear='rebel-boots', **ACC)
    look(R, 'rebel-2', 'Graphic and shorts', top='rebel-graphic', bottom='rebel-shorts', footwear='rebel-combat', wrist='rebel-cuff')
    look(R, 'rebel-3', 'Crop and wide leg', top='rebel-crop', bottom='rebel-wide', footwear='rebel-hightops', neck='rebel-chain')
    look(R, 'rebel-4', 'Denim and dark skirt', outer='rebel-denim', top='rebel-top', bottom='rebel-mini', legwear='rebel-tights', footwear='rebel-ankle')
    look(R, 'rebel-5', 'Crimson street', top='rebel-street', bottom='rebel-slim', footwear='rebel-hightops')
    R = 'noir'
    add(R, 'noir-blazer', 'outer', 'Black blazer', lambda: jacket(sleeve=1.9, hem=WAIST - .13, off=.018, gap=(.02, .035), collar=.028, lapel=.036, vdepth=.022, neck=.074), [mat('Fabric', '#15171c', 'wool', .9), mat('Lapel', '#0f1014', 'satin', .5)])
    add(R, 'noir-shell', 'top', 'Silver shell top', lambda: tee(sleeve=.12, off=.007, neck=.088, vneck=.025, hem=WAIST - .05), [mat('Fabric', '#b9bec8', 'satin', .42)])
    add(R, 'noir-pencil', 'bottom', 'Fitted skirt', lambda: skirt(WAIST - .005, KNEE + .01, .008, 0, 0, 1), [mat('Fabric', '#17191e', 'wool', .9), mat('Waistband', '#101116', 'satin', .5)], skirt=True)
    add(R, 'noir-evening', 'top', 'Evening top', lambda: tee(sleeve=.02, off=.0065, neck=.1, vneck=.05, hem=WAIST - .04), [mat('Fabric', '#24262d', 'satin', .35)])
    add(R, 'noir-maxi', 'bottom', 'Long evening skirt', lambda: skirt(WAIST, ANK + .05, .085, 12, .012, 1, rows=20), [mat('Fabric', '#121318', 'satin', .5), mat('Waistband', '#8d929c', 'satin', .4)], skirt=True)
    add(R, 'noir-highneck', 'top', 'High-neck top', lambda: tee(sleeve=1.9, off=.0065, neck=.05, armoff=.007, hem=WAIST - .06), [mat('Fabric', '#2a2d34', 'knit', .9)])
    add(R, 'noir-wide', 'bottom', 'Wide-leg trousers', lambda: trousers(off=.006, wide=.046, rise=WAIST - .005, belt=1), [mat('Fabric', '#d5d7db', 'wool', .92), mat('Belt', '#0e0f12', 'leather', .5)])
    look(R, 'noir-1', 'Black dress', full='noir-dress', footwear='noir-shoes', neck='noir-necklace', ears='noir-earrings', wrist='noir-watch')
    look(R, 'noir-2', 'Satin and tailoring', top='noir-blouse', bottom='noir-trousers', footwear='noir-shoes', ears='noir-earrings')
    look(R, 'noir-3', 'Blazer and fitted skirt', outer='noir-blazer', top='noir-shell', bottom='noir-pencil', footwear='noir-shoes', wrist='noir-watch')
    look(R, 'noir-4', 'Monochrome evening', top='noir-evening', bottom='noir-maxi', footwear='noir-shoes', neck='noir-necklace', ears='noir-earrings')
    look(R, 'noir-5', 'High neck, wide leg', top='noir-highneck', bottom='noir-wide', footwear='noir-shoes', wrist='noir-watch')
    R = 'muse'
    add(R, 'muse-linen', 'top', 'Linen blouse', lambda: collared(h=.026, sleeve=1.45, off=.009, loose=.012, neck=.078, armoff=.016, hem=WAIST - .04), [mat('Fabric', '#f3ead8', 'linen', .95), mat('Collar', '#e6d9bf', 'linen', .95)])
    add(R, 'muse-sweater', 'top', 'Earth-tone sweater', lambda: tee(sleeve=1.9, off=.013, loose=.012, neck=.066, armoff=.016, hem=WAIST - .07), [mat('Yarn', '#a0623d', 'chunky', .98)])
    add(R, 'muse-long', 'bottom', 'Long skirt', lambda: skirt(WAIST - .01, ANK + .07, .09, 16, .012, 1, rows=20), [mat('Fabric', '#d8c5a3', 'linen', .95), mat('Waistband', '#c4ae88', 'linen')], skirt=True)
    add(R, 'muse-vintage', 'top', 'Vintage shirt', lambda: collared(h=.034, sleeve=.72, off=.0085, loose=.006, neck=.075, hem=WAIST - .05), [mat('Fabric', '#8d7a52', 'plaid', .95), mat('Collar', '#7d6b46', 'plaid', .95)])
    add(R, 'muse-wide', 'bottom', 'Wide-leg pants', lambda: trousers(off=.006, wide=.05, rise=WAIST - .005, belt=1), [mat('Fabric', '#5f4630', 'wool', .95), mat('Belt', '#3b2718', 'leather', .5)])
    add(R, 'muse-smock', 'outer', 'Studio smock', lambda: jacket(sleeve=1.35, hem=HIP - .015, off=.02, gap=(.03, .05), collar=.02, loose=.012, armoff=.017), [mat('Fabric', '#8f9a86', 'linen', .95), mat('Trim', '#7f8a76', 'linen', .95)])
    add(R, 'muse-studio', 'top', 'Striped studio top', lambda: tee(sleeve=1.2, off=.008, loose=.004, neck=.08, hem=WAIST - .09), [mat('Fabric', '#efe6d4', 'wool', .95)])
    add(R, 'muse-crop', 'bottom', 'Cropped trousers', lambda: trousers(off=.006, wide=.026, hem=SHIN, rise=WAIST - .02), [mat('Fabric', '#6e7660', 'plain', .95)])
    add(R, 'muse-canvas', 'footwear', 'Canvas shoes', lambda: shoes(height=.006, off=.0065, sole=.012), hi('#e9dfca', '#f6f1e6'), lift=.012)
    look(R, 'muse-1', 'Cardigan and pleats', outer='muse-cardigan', top='muse-blouse', bottom='muse-skirt', footwear='muse-loafers', neck='muse-pearls', wrist='muse-watch')
    look(R, 'muse-2', 'Linen and tailoring', top='muse-linen', bottom='muse-trousers', footwear='muse-loafers', wrist='muse-watch')
    look(R, 'muse-3', 'Sweater and long skirt', top='muse-sweater', bottom='muse-long', footwear='muse-loafers')
    look(R, 'muse-4', 'Vintage and wide leg', top='muse-vintage', bottom='muse-wide', footwear='muse-loafers', wrist='muse-watch')
    look(R, 'muse-5', 'In the studio', outer='muse-smock', top='muse-studio', bottom='muse-crop', footwear='muse-canvas')
    R = 'bloom'
    add(R, 'bloom-sage', 'outer', 'Sage cardigan', lambda: jacket(sleeve=1.86, hem=WAIST - .06, off=.017, gap=(.03, .045), collar=0, loose=.008, vdepth=.02), [mat('Yarn', '#9fb08c', 'chunky', .98)])
    add(R, 'bloom-cami', 'top', 'Cream top', lambda: tee(sleeve=.24, off=.007, neck=.084, hem=WAIST - .03), [mat('Fabric', '#f6efe0', 'lace', .95)])
    add(R, 'bloom-sage-skirt', 'bottom', 'Sage skirt', lambda: skirt(WAIST - .0, KNEE + .09, .1, 14, .012, 1), [mat('Fabric', '#8ba077', 'linen', .95), mat('Waistband', '#7c9169', 'linen')], skirt=True)
    add(R, 'bloom-knit', 'top', 'Cream knit top', lambda: tee(sleeve=1.55, off=.011, loose=.008, neck=.078, armoff=.014, hem=WAIST - .06), [mat('Yarn', '#f4ead6', 'chunky', .98)])
    add(R, 'bloom-trousers', 'bottom', 'Pastel trousers', lambda: trousers(off=.006, wide=.028, rise=WAIST - .01), [mat('Fabric', '#cbb7e0', 'linen', .95)])
    add(R, 'bloom-dress', 'full', 'Floral dress', lambda: dress(sleeve=.5, neck=.086, vneck=.02, hem=KNEE - .02, flare=.1, folds=14, depth=.012, waist=WAIST + .02, rows=18), [mat('Fabric', '#c9d3b4', 'floral', .92)], skirt=True)
    add(R, 'bloom-easy', 'top', 'Lavender oversized top', lambda: tee(sleeve=.95, off=.011, loose=.02, neck=.078, armoff=.019, hem=WAIST - .14), [mat('Fabric', '#b9a1da', 'plain', .95)])
    add(R, 'bloom-culottes', 'bottom', 'Soft culottes', lambda: trousers(off=.007, wide=.055, hem=KNEE - .05, rise=WAIST - .02), [mat('Fabric', '#f1e9dc', 'linen', .95)])
    add(R, 'bloom-canvas', 'footwear', 'Canvas sneakers', lambda: shoes(height=.015, off=.007, sole=.014), hi('#efe6f4', '#faf6ee'), lift=.014)
    CL = dict(outer='classic-cardigan', top='classic-top', bottom='classic-skirt', legwear='classic-tights', footwear='classic-loafers', neck='classic-necklace', wrist='classic-bangles', ears='classic-studs')
    look(R, 'bloom-1', 'The original', **CL)
    look(R, 'bloom-2', 'Sage cardigan and skirt', outer='bloom-sage', top='bloom-cami', bottom='bloom-sage-skirt', footwear='bloom-loafers')
    look(R, 'bloom-3', 'Cream knit, pastel trousers', top='bloom-knit', bottom='bloom-trousers', footwear='bloom-canvas')
    look(R, 'bloom-4', 'Floral dress', full='bloom-dress', footwear='bloom-loafers')
    look(R, 'bloom-5', 'Lavender everyday', top='bloom-easy', bottom='bloom-culottes', footwear='bloom-canvas')
    R = 'dream'
    add(R, 'dream-ivory', 'full', 'Ivory dress', lambda: dress(sleeve=.1, neck=.094, vneck=.03, hem=SHIN + .02, flare=.11, folds=12, depth=.013, waist=WAIST + .04, rows=20), [mat('Fabric', '#f5eddf', 'satin', .6)], skirt=True)
    add(R, 'dream-cardigan', 'outer', 'Blush cardigan', lambda: jacket(sleeve=1.88, hem=WAIST - .02, off=.016, gap=(.03, .045), collar=0, loose=.006, vdepth=.025), [mat('Yarn', '#e9b9bd', 'chunky', .98)])
    add(R, 'dream-cami', 'top', 'Ivory camisole', lambda: tee(sleeve=.06, off=.0065, neck=.092, hem=WAIST - .04), [mat('Fabric', '#f8f0e6', 'satin', .6)])
    add(R, 'dream-flow', 'bottom', 'Flowing skirt', lambda: skirt(WAIST - .0, SHIN - .02, .13, 18, .014, 1, rows=20), [mat('Fabric', '#f3e4dc', 'satin', .65), mat('Waistband', '#e9d3c9', 'satin')], skirt=True)
    add(R, 'dream-knit-skirt', 'bottom', 'Knit skirt', lambda: skirt(WAIST - .0, KNEE + .02, .025, 0, 0, 1), [mat('Yarn', '#d9cbe8', 'knit', .98), mat('Waistband', '#cbbadd', 'knit')], skirt=True)
    add(R, 'dream-blouse', 'top', 'Cream blouse', lambda: collared(h=.024, sleeve=1.8, off=.009, loose=.012, neck=.08, armoff=.015, hem=WAIST - .1), [mat('Fabric', '#faf1e2', 'satin', .6), mat('Collar', '#f1e3cd', 'satin', .6)])
    add(R, 'dream-robe', 'outer', 'Long lounge robe', lambda: jacket(sleeve=1.8, hem=HIP - .02, off=.021, gap=(.04, .05), collar=0, loose=.012, armoff=.017, vdepth=.02), [mat('Fabric', '#e7dcef', 'satin', .6)])
    add(R, 'dream-lounge', 'bottom', 'Lounge trousers', lambda: trousers(off=.008, wide=.045, rise=WAIST - .02), [mat('Fabric', '#f0e7f2', 'satin', .65)])
    look(R, 'dream-1', 'Pastel dress and bolero', full='dream-dress', outer='dream-knit', footwear='dream-flats', neck='dream-pearls', ears='dream-earrings', wrist='dream-bracelet')
    look(R, 'dream-2', 'Ivory dress', full='dream-ivory', footwear='dream-flats', neck='dream-pearls', ears='dream-earrings')
    look(R, 'dream-3', 'Blush and flowing skirt', outer='dream-cardigan', top='dream-cami', bottom='dream-flow', footwear='dream-flats', wrist='dream-bracelet')
    look(R, 'dream-4', 'Soft pastel knit', top='dream-sweater', bottom='dream-knit-skirt', footwear='dream-flats', ears='dream-earrings')
    look(R, 'dream-5', 'Blouse and relaxed trousers', top='dream-blouse', bottom='dream-trousers', footwear='dream-flats', neck='dream-pearls')
    look(R, 'dream-6', 'Elegant lounge', outer='dream-robe', top='dream-cami', bottom='dream-lounge', footwear='dream-flats')
else:
    R = 'rebel'
    add(R, 'rebel-graphic', 'top', 'Oversized graphic tee', lambda: graphic(sleeve=.9, off=.012, loose=.016, neck=.074, hem=WAIST - .15, armoff=.02), [mat('Fabric', '#1c1a1b', 'plain', .95), mat('Print', '#a3122c', 'plain', .9), mat('Print 2', '#d9d4d0', 'plain', .9)])
    add(R, 'rebel-jeans', 'bottom', 'Worn jeans', lambda: knees(trousers(off=.006, wide=.012, belt=1), .006, .012), [mat('Denim', '#22252c', 'denim'), mat('Worn', '#8f939c', 'denim')])
    add(R, 'rebel-hoodie', 'top', 'Dark hoodie', lambda: hoodie(sleeve=1.9, off=.012, loose=.012, neck=.076, armoff=.018, hem=WAIST - .11), [mat('Fabric', '#252225', 'wool', .95), mat('Pocket', '#1d1b1d', 'wool', .95)])
    add(R, 'rebel-joggers', 'bottom', 'Joggers', lambda: cuffed(ANK + .05, .008, .016), [mat('Fabric', '#1d1b1d', 'plain', .95), mat('Cuff', '#141214', 'knit')])
    add(R, 'rebel-hightops', 'footwear', 'High-top sneakers', lambda: shoes(height=.045, off=.0085, sole=.017), hi('#191718', '#e6e2de'), lift=.017)
    add(R, 'rebel-denim', 'outer', 'Denim jacket', lambda: jacket(hem=WAIST - .07, off=.021, gap=(.025, .045), collar=.034, loose=.004, neck=.076), [mat('Denim', '#39465a', 'denim'), mat('Denim 2', '#2f3a4b', 'denim')])
    add(R, 'rebel-black', 'bottom', 'Black trousers', lambda: trousers(off=.006, wide=.006, belt=1), [mat('Fabric', '#161516', 'plain', .92), leather('#0e0c0d')])
    add(R, 'rebel-bomber', 'outer', 'Crimson bomber', lambda: ribbed(jacket(hem=WAIST - .08, off=.022, gap=(.02, .03), collar=.02, loose=.012, neck=.076, armoff=.018), WAIST - .085, .019), [mat('Fabric', '#8f1228', 'satin', .6), mat('Rib', '#1a1718', 'knit')])
    ACC = dict(neck='rebel-chain', wrist='rebel-cuff')
    look(R, 'rebel-1', 'Leather and cargo', outer='rebel-jacket', top='rebel-tee', bottom='rebel-cargo', footwear='rebel-boots', **ACC)
    look(R, 'rebel-2', 'Graphic and worn jeans', top='rebel-graphic', bottom='rebel-jeans', footwear='rebel-hightops', neck='rebel-chain')
    look(R, 'rebel-3', 'Hoodie and joggers', top='rebel-hoodie', bottom='rebel-joggers', footwear='rebel-hightops')
    look(R, 'rebel-4', 'Denim and boots', outer='rebel-denim', top='rebel-tee', bottom='rebel-black', footwear='rebel-boots', wrist='rebel-cuff')
    look(R, 'rebel-5', 'Crimson bomber', outer='rebel-bomber', top='rebel-tee', bottom='rebel-joggers', footwear='rebel-boots')
    R = 'noir'
    add(R, 'noir-turtleneck', 'top', 'Charcoal turtleneck', lambda: tee(sleeve=1.9, off=.0085, loose=.003, neck=.05, armoff=.009, hem=WAIST - .09), [mat('Yarn', '#3a3d44', 'knit', .95)])
    add(R, 'noir-formal', 'bottom', 'Formal trousers', lambda: trousers(off=.007, wide=.02, rise=WAIST - .04, belt=1), [mat('Fabric', '#2a2d34', 'wool', .92), mat('Belt', '#0e0f12', 'leather', .5)])
    add(R, 'noir-polo', 'top', 'Black polo', lambda: collared(h=.032, sleeve=.72, off=.008, loose=.003, neck=.072, hem=WAIST - .09, placket=False), [mat('Fabric', '#141519', 'knit', .95), mat('Collar', '#0f1013', 'knit', .95)])
    add(R, 'noir-dinner', 'outer', 'Dinner jacket', lambda: jacket(sleeve=1.9, hem=WAIST - .16, off=.02, gap=(.02, .05), collar=.026, lapel=.052, vdepth=.04, neck=.078), [mat('Fabric', '#0f1014', 'wool', .85), mat('Lapel', '#1b1d23', 'satin', .28)])
    add(R, 'noir-dress-shirt', 'top', 'White dress shirt', lambda: collared(h=.036, out=.01, sleeve=1.92, off=.0075, loose=.002, neck=.066, armoff=.008), [mat('Fabric', '#eef0f3', 'plain', .8), mat('Collar', '#e3e6ea', 'plain', .75)])
    look(R, 'noir-1', 'Dark blazer', outer='noir-blazer', top='noir-shirt', bottom='noir-trousers', footwear='noir-shoes', wrist='noir-watch')
    look(R, 'noir-2', 'Black fitted shirt', top='noir-shirt', bottom='noir-formal', footwear='noir-shoes', wrist='noir-watch')
    look(R, 'noir-3', 'Charcoal turtleneck', top='noir-turtleneck', bottom='noir-formal', footwear='noir-shoes')
    look(R, 'noir-4', 'Polo and tailoring', top='noir-polo', bottom='noir-trousers', footwear='noir-shoes', wrist='noir-watch')
    look(R, 'noir-5', 'Evening', outer='noir-dinner', top='noir-dress-shirt', bottom='noir-trousers', footwear='noir-shoes', wrist='noir-watch')
    R = 'muse'
    add(R, 'muse-sweater', 'top', 'Knit sweater', lambda: tee(sleeve=1.9, off=.013, loose=.008, neck=.066, armoff=.016, hem=WAIST - .11), [mat('Yarn', '#c8b08a', 'chunky', .98)])
    add(R, 'muse-linen', 'top', 'Linen shirt with collar', lambda: collared(h=.034, sleeve=1.35, off=.01, loose=.012, neck=.073, armoff=.016, hem=WAIST - .13), [mat('Fabric', '#f2ead9', 'linen', .95), mat('Collar', '#e5d9c1', 'linen', .95)])
    add(R, 'muse-relaxed', 'bottom', 'Relaxed pants', lambda: trousers(off=.008, wide=.03, hem=ANK + .03), [mat('Fabric', '#b7a27c', 'linen', .95)])
    add(R, 'muse-jacket', 'outer', 'Earth-tone jacket', lambda: jacket(sleeve=1.9, hem=WAIST - .13, off=.021, gap=(.025, .04), collar=.036, loose=.008, neck=.076), [mat('Fabric', '#6f5b3c', 'wool', .95), mat('Collar', '#4c3a26', 'leather', .6)])
    add(R, 'muse-band', 'top', 'Studio shirt', lambda: collared(h=.016, out=.003, sleeve=1.2, off=.009, loose=.008, neck=.068, armoff=.013, hem=WAIST - .12), [mat('Fabric', '#8b9aa3', 'linen', .95), mat('Band', '#7b8a93', 'linen', .95)])
    add(R, 'muse-chinos', 'bottom', 'Chinos', lambda: trousers(off=.006, wide=.01, hem=ANK + .035, belt=1), [mat('Fabric', '#a98f63', 'plain', .95), mat('Belt', '#5b3a24', 'leather', .5)])
    add(R, 'muse-canvas', 'footwear', 'Canvas shoes', lambda: shoes(height=.008, off=.0065, sole=.012), hi('#d9ccb2', '#f3ecdf'), lift=.012)
    look(R, 'muse-1', 'Vintage cardigan', outer='muse-knit', top='muse-shirt', bottom='muse-trousers', footwear='muse-loafers', wrist='muse-watch')
    look(R, 'muse-2', 'Knit and tailoring', top='muse-sweater', bottom='muse-trousers', footwear='muse-loafers', wrist='muse-watch')
    look(R, 'muse-3', 'Linen and relaxed', top='muse-linen', bottom='muse-relaxed', footwear='muse-canvas')
    look(R, 'muse-4', 'Earth-tone jacket', outer='muse-jacket', top='muse-shirt', bottom='muse-chinos', footwear='muse-loafers')
    look(R, 'muse-5', 'In the studio', top='muse-band', bottom='muse-chinos', footwear='muse-canvas', wrist='muse-watch')
    R = 'bloom'
    add(R, 'bloom-sage', 'top', 'Sage shirt', lambda: collared(h=.034, sleeve=1.3, off=.009, loose=.008, neck=.072, armoff=.013, hem=WAIST - .12), [mat('Fabric', '#9fb08c', 'linen', .95), mat('Collar', '#8fa17b', 'linen', .95)])
    add(R, 'bloom-cream', 'bottom', 'Cream pants', lambda: trousers(off=.007, wide=.024, hem=ANK + .03, belt=1), [mat('Fabric', '#f0e7d6', 'linen', .95), mat('Belt', '#c9b48f', 'leather', .6)])
    add(R, 'bloom-knit', 'top', 'Soft knit sweater', lambda: tee(sleeve=1.9, off=.013, loose=.01, neck=.068, armoff=.016, hem=WAIST - .1), [mat('Yarn', '#e9ddc9', 'chunky', .98)])
    add(R, 'bloom-jeans', 'bottom', 'Light jeans', lambda: trousers(off=.006, wide=.014, hem=ANK + .02, belt=1), [mat('Denim', '#8299b5', 'denim'), leather('#7d5c40')])
    add(R, 'bloom-lavender', 'top', 'Lavender shirt', lambda: collared(h=.03, sleeve=.7, off=.009, loose=.01, neck=.073, hem=WAIST - .12), [mat('Fabric', '#bda8dc', 'plain', .95), mat('Collar', '#ab95cc', 'plain', .95)])
    add(R, 'bloom-hoodie', 'top', 'Cozy hoodie', lambda: hoodie(sleeve=1.9, off=.012, loose=.012, neck=.076, armoff=.018, hem=WAIST - .11), [mat('Fabric', '#cfc2e2', 'wool', .98), mat('Pocket', '#c0b1d6', 'wool', .98)])
    add(R, 'bloom-joggers', 'bottom', 'Soft joggers', lambda: cuffed(ANK + .05, .008, .018), [mat('Fabric', '#d9d4cb', 'wool', .98), mat('Cuff', '#c5bfb4', 'knit')])
    look(R, 'bloom-1', 'Pastel cardigan', outer='bloom-cardigan', top='bloom-shirt', bottom='bloom-trousers', footwear='bloom-sneakers', wrist='bloom-bracelet')
    look(R, 'bloom-2', 'Sage and cream', top='bloom-sage', bottom='bloom-cream', footwear='bloom-sneakers')
    look(R, 'bloom-3', 'Knit and jeans', top='bloom-knit', bottom='bloom-jeans', footwear='bloom-sneakers', wrist='bloom-bracelet')
    look(R, 'bloom-4', 'Lavender casual', top='bloom-lavender', bottom='bloom-trousers', footwear='bloom-sneakers')
    look(R, 'bloom-5', 'Cozy', top='bloom-hoodie', bottom='bloom-joggers', footwear='bloom-sneakers')
    R = 'dream'
    add(R, 'dream-ivory', 'top', 'Ivory shirt', lambda: collared(h=.034, sleeve=1.88, off=.0085, loose=.006, neck=.07, armoff=.01, hem=WAIST - .12), [mat('Fabric', '#f7f0e2', 'linen', .95), mat('Collar', '#ece1cc', 'linen', .95)])
    add(R, 'dream-beige', 'bottom', 'Beige pants', lambda: trousers(off=.006, wide=.012, hem=ANK + .025, belt=1), [mat('Fabric', '#d9c4a5', 'plain', .95), mat('Belt', '#b59870', 'leather', .6)])
    add(R, 'dream-cardigan', 'outer', 'Pastel cardigan', lambda: jacket(sleeve=1.9, hem=WAIST - .1, off=.02, gap=(.03, .045), collar=0, loose=.008, vdepth=.03, neck=.076), [mat('Yarn', '#d7c9e6', 'chunky', .98)])
    add(R, 'dream-tee', 'top', 'Soft tee', lambda: tee(sleeve=.66, off=.008, loose=.006, neck=.074), [mat('Fabric', '#f6efe6', 'knit')])
    add(R, 'dream-robe', 'outer', 'Long lounge cardigan', lambda: jacket(sleeve=1.88, hem=HIP - .02, off=.022, gap=(.04, .05), collar=.02, loose=.01, neck=.077, armoff=.018), [mat('Yarn', '#e6dccb', 'wool', .98), mat('Trim', '#d5c8b2', 'wool', .98)])
    add(R, 'dream-lounge', 'bottom', 'Lounge trousers', lambda: trousers(off=.009, wide=.036), [mat('Fabric', '#e9e1ee', 'satin', .7)])
    look(R, 'dream-1', 'Cream sweater', outer='dream-sweater', top='dream-shirt', bottom='dream-trousers', footwear='dream-shoes', neck='dream-chain')
    look(R, 'dream-2', 'Ivory and beige', top='dream-ivory', bottom='dream-beige', footwear='dream-shoes')
    look(R, 'dream-3', 'Pastel cardigan', outer='dream-cardigan', top='dream-tee', bottom='dream-beige', footwear='dream-shoes')
    look(R, 'dream-4', 'Soft blue', top='dream-shirt', bottom='dream-trousers', footwear='dream-shoes', neck='dream-chain')
    look(R, 'dream-5', 'Elegant lounge', outer='dream-robe', top='dream-tee', bottom='dream-lounge', footwear='dream-shoes')

W = f'{mpfb.ASSET}/wardrobe'
old = json.load(open(W + '/catalogue.json'))
new = {c['id'] for c in NEW}
cat = [c for c in old if c['id'] not in new] + NEW
json.dump(cat, open(W + '/catalogue.json', 'w'), indent=1)
have = {c['id']: c['slot'] for c in cat}
classic = dict(outer='classic-cardigan', top='classic-top', bottom='classic-skirt', legwear='classic-tights', footwear='classic-loafers', neck='classic-necklace', wrist='classic-bangles', ears='classic-studs')
for t, ls in LOOKS.items():
    assert len({json.dumps({k: v for k, v in o['outfit'].items() if k in ('top', 'bottom', 'full', 'outer')}, sort_keys=True) for o in ls}) == len(ls), t
    for o in ls:
        for s, i in o['outfit'].items():
            assert have.get(i) == s or classic.get(s) == i, (o['id'], s, i)
assert {t: ls[0]['outfit'] for t, ls in LOOKS.items()} == json.load(open(W + '/outfits.json')), 'the first look of a world is its default'
json.dump(LOOKS, open(W + '/collections.json', 'w'), indent=1)
print(mpfb.BASE, len(NEW), 'new garments;', {t: len(x) for t, x in LOOKS.items()})
