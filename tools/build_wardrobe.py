"""Builds every garment of a base (KP_BASE) into assets/<base>/wardrobe and writes its catalogue and the themes' default outfits."""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import garments as G  # noqa: E402
import mpfb  # noqa: E402
import tailor as T  # noqa: E402
from garments import ANK, HIP, KNEE, MASC, WAIST, mat, save, shoes, trousers  # noqa: E402
from tailor import cargo, dress, jacket, join, necklace, skirt, stockings, tee, waistband, wrist  # noqa: E402

CAT, OUT = [], {t: {} for t in ('rebel', 'noir', 'muse', 'bloom', 'dream')}
ONLY = sys.argv[1:]


def add(theme, default, item, slot, label, fn, mats, **k):
    if theme and default:
        OUT[theme][slot] = item
    if ONLY and item not in ONLY:
        return
    G.HIDE.clear()
    m = fn()
    if slot in ('neck', 'ears', 'wrist', 'hands', 'waist', 'legwear', 'head', 'face'):
        G.HIDE.clear()
    CAT.append(save(item, slot, label, m, mats, themes=[theme] if theme else ['rebel', 'noir', 'muse', 'bloom', 'dream'], **k))
    print('  %-24s %5d triangles' % (item, CAT[-1]['triangles']))


THIGH = (HIP + KNEE) / 2
leather = lambda c: mat('Leather', c, 'leather', .42)  # noqa: E731
metal = lambda c='#c9ced8': mat('Metal', c, 'metal', .25, 1.)  # noqa: E731
sole = lambda c: mat('Sole', c, 'plain', .85)  # noqa: E731


def chain(drop, r=.0013, pend=None):
    m, q = necklace(drop, r)
    if pend:
        c = q[0] + [0, -pend[0] * .9, .002]
        m = join(m, T.blob(c, pend[0], 1, pend[1]))
    return m


def beads(drop, n=46, r=.0042):
    _, q = necklace(drop, .0008)
    i = np.linspace(0, len(q), n, endpoint=False).astype(int)
    return join(*[T.blob(q[k], r) for k in i])


def ears(drop=.0, r=.0034, stretch=(1, 1, 1)):
    ls = T.lobes()
    w = np.zeros(G.W.shape[1])
    w[G.rig.JI['Head']] = 1
    return join(*[T.blob(c + [0, -drop, .001], r, 0, stretch, w) for c in ls])


def watch(side=1):
    b = wrist(side, 1.86, .05, .004)
    k = np.argmin(np.linalg.norm(G.P - (G.J['LeftForeArm'] * [side, 1, 1] * .14 + G.J['LeftHand'] * [side, 1, 1] * .86), axis=1))
    c = G.P[k] + G.N[k] * .005
    return join(b, T.blob(c, .0115, 1, (1, 1, 1)))


# ------------------------------------------------------------------ basics, for every theme
add(None, False, 'basic-tee', 'top', 'Crew T-shirt', lambda: tee(sleeve=.62, off=.008, loose=.006), [mat('Fabric', '#e8e4dd', 'knit')])
add(None, False, 'basic-jeans', 'bottom', 'Straight jeans', lambda: trousers(off=.006, wide=.012), [mat('Denim', '#2f3d55', 'denim')])
add(None, False, 'basic-sneakers', 'footwear', 'Sneakers', lambda: shoes(height=.018), [mat('Upper', '#f2f0ec', 'plain', .6), sole('#d9d5cc')], lift=.013)

if not MASC:
    add('rebel', True, 'rebel-jacket', 'outer', 'Leather jacket', lambda: jacket(hem=WAIST - .03, off=.019, gap=(.02, .045), collar=.036, lapel=.034), [leather('#1b1719'), leather('#241d20')])
    add('rebel', True, 'rebel-top', 'top', 'Dark fitted top', lambda: tee(sleeve=.2, off=.0065, neck=.085, hem=WAIST - .1), [mat('Fabric', '#2a1216', 'knit')])
    add('rebel', True, 'rebel-cargo', 'bottom', 'Cargo pants', lambda: cargo(off=.007, wide=.02, hem=ANK + .035, belt=1), [mat('Fabric', '#23211f', 'plain', .95), leather('#151213')])
    add('rebel', True, 'rebel-boots', 'footwear', 'Boots', lambda: shoes(height=.095, off=.0145, sole=.026, heel=.008), [leather('#171315'), sole('#0f0d0e')], lift=.028)
    add('rebel', True, 'rebel-chain', 'neck', 'Chain necklace', lambda: chain(.05, .0021), [metal('#a9adb5')])
    add('rebel', True, 'rebel-cuff', 'wrist', 'Leather cuff', lambda: wrist(1, 1.86, .075, .004), [leather('#1a1516')])
    add('noir', True, 'noir-dress', 'full', 'Elegant black dress', lambda: dress(sleeve=.18, neck=.09, vneck=.045, hem=KNEE - .06, flare=.035, folds=10, depth=.005, rows=18), [mat('Fabric', '#14151a', 'satin', .62)], skirt=True)
    add('noir', False, 'noir-trousers', 'bottom', 'Tailored trousers', lambda: trousers(off=.006, wide=.016, rise=WAIST - .02, belt=1), [mat('Fabric', '#1d2027', 'wool', .9), mat('Belt', '#0e0f12', 'leather', .5)])
    add('noir', False, 'noir-blouse', 'top', 'Sophisticated blouse', lambda: tee(sleeve=1.82, off=.009, loose=.008, neck=.08, vneck=.05, armoff=.011, hem=WAIST - .07), [mat('Fabric', '#c9ced8', 'satin', .38)])
    add('noir', True, 'noir-shoes', 'footwear', 'Black court shoes', lambda: shoes(height=-.012, off=.005, sole=.012, heel=.02), [mat('Upper', '#0f1013', 'satin', .3), sole('#1a1c22')], lift=.022)
    add('noir', True, 'noir-necklace', 'neck', 'Silver necklace', lambda: chain(.04, .0012, (.0062, (1, 1.25, .6))), [metal(), mat('Stone', '#eef2fa', 'metal', .08, .6)])
    add('noir', True, 'noir-earrings', 'ears', 'Silver drop earrings', lambda: ears(.012, .0034, (.8, 2.6, .8)), [metal()])
    add('noir', True, 'noir-watch', 'wrist', 'Slim watch', watch, [metal(), mat('Dial', '#14161b', 'metal', .1, .4)])
    add('muse', True, 'muse-cardigan', 'outer', 'Neutral cardigan', lambda: jacket(sleeve=1.9, hem=WAIST - .09, off=.018, gap=(.035, .05), collar=0, loose=.008, vdepth=.02), [mat('Yarn', '#cbb596', 'chunky', .98)])
    add('muse', True, 'muse-blouse', 'top', 'Cream blouse', lambda: tee(sleeve=.9, off=.008, neck=.075, hem=WAIST - .05), [mat('Fabric', '#f1e7d3', 'linen', .9)])
    add('muse', True, 'muse-skirt', 'bottom', 'Pleated skirt', lambda: skirt(WAIST - .01, KNEE + .06, .085, 26, .009, 1), [mat('Fabric', '#8a6a44', 'wool', .95), mat('Waistband', '#6d5233', 'wool')], skirt=True)
    add('muse', False, 'muse-trousers', 'bottom', 'Tailored trousers', lambda: trousers(off=.006, wide=.024, rise=WAIST - .01, belt=1), [mat('Fabric', '#a58c68', 'wool', .95), mat('Belt', '#5b3a24', 'leather', .5)])
    add('muse', True, 'muse-loafers', 'footwear', 'Loafers', lambda: shoes(height=-.004, off=.006, sole=.013, heel=.006), [mat('Upper', '#6b432a', 'leather', .4), sole('#3b2718')], lift=.016)
    add('muse', True, 'muse-pearls', 'neck', 'Pearl necklace', lambda: beads(.03), [mat('Pearls', '#f4ead9', 'plain', .18)])
    add('muse', True, 'muse-watch', 'wrist', 'Leather strap watch', watch, [leather('#6b432a'), metal('#c9a15e')])
    add('bloom', False, 'bloom-cardigan', 'outer', 'Lavender crochet cardigan', lambda: jacket(sleeve=1.78, hem=WAIST - .14, off=.018, gap=(.05, .07), collar=0, loose=.014, vdepth=.02, armoff=.015), [mat('Yarn', '#b79ad6', 'crochet', .98)])
    add('bloom', False, 'bloom-top', 'top', 'Crop top', lambda: tee(sleeve=.3, off=.007, neck=.088, hem=WAIST + .055), [mat('Fabric', '#d9c6ea', 'lace', .95)])
    add('bloom', False, 'bloom-skirt', 'bottom', 'Black skirt', lambda: skirt(WAIST + .0, THIGH + .02, .1, 12, .014, 1), [mat('Fabric', '#17151c', 'plain', .92), mat('Waistband', '#17151c', 'plain')], skirt=True)
    add('bloom', False, 'bloom-stockings', 'legwear', 'Floral stockings', stockings, [mat('Fabric', '#3b3442', 'floral', .9)])
    add('bloom', False, 'bloom-loafers', 'footwear', 'Platform loafers', lambda: shoes(height=.0, off=.0075, sole=.03, heel=.0), [mat('Upper', '#1b181d', 'leather', .4), sole('#131115')], lift=.03)
    OUT['bloom'] = dict(outer='classic-cardigan', top='classic-top', bottom='classic-skirt', legwear='classic-tights', footwear='classic-loafers', neck='classic-necklace', wrist='classic-bangles', ears='classic-studs')
    add('dream', True, 'dream-dress', 'full', 'Pastel dress', lambda: dress(sleeve=.34, neck=.09, hem=KNEE + .03, flare=.13, folds=14, depth=.013, waist=WAIST + .05, rows=18), [mat('Fabric', '#f1c9d2', 'satin', .6)], skirt=True)
    add('dream', True, 'dream-knit', 'outer', 'Soft knit bolero', lambda: jacket(sleeve=1.86, hem=WAIST + .07, off=.016, gap=(.05, .075), collar=0, loose=.004), [mat('Yarn', '#fff4ec', 'chunky', .98)])
    add('dream', False, 'dream-sweater', 'top', 'Soft sweater', lambda: tee(sleeve=1.9, off=.013, loose=.012, neck=.076, armoff=.015, hem=WAIST - .08), [mat('Yarn', '#e9dcf2', 'chunky', .98)])
    add('dream', False, 'dream-trousers', 'bottom', 'Relaxed trousers', lambda: trousers(off=.008, wide=.03), [mat('Fabric', '#f3e6dc', 'linen', .95)])
    add('dream', True, 'dream-flats', 'footwear', 'Comfortable flats', lambda: shoes(height=-.014, off=.006, sole=.009), [mat('Upper', '#f3d4d8', 'satin', .6), sole('#e9d3c6')], lift=.01)
    add('dream', True, 'dream-pearls', 'neck', 'Pearl necklace', lambda: beads(.02, 52, .0034), [mat('Pearls', '#fff4ee', 'plain', .15)])
    add('dream', True, 'dream-earrings', 'ears', 'Pearl drops', lambda: ears(.006, .0046), [mat('Pearls', '#fff4ee', 'plain', .15)])
    add('dream', True, 'dream-bracelet', 'wrist', 'Fine bracelet', lambda: wrist(-1, 1.88, .018, .0032), [metal('#e0bd86')])
else:
    add('rebel', True, 'rebel-jacket', 'outer', 'Leather jacket', lambda: jacket(hem=WAIST - .06, off=.021, gap=(.02, .045), collar=.038, lapel=.036, neck=.075), [leather('#1b1719'), leather('#241d20')])
    add('rebel', True, 'rebel-tee', 'top', 'Dark T-shirt', lambda: tee(sleeve=.6, off=.008, loose=.004), [mat('Fabric', '#251518', 'knit')])
    add('rebel', True, 'rebel-cargo', 'bottom', 'Cargo trousers', lambda: cargo(off=.007, wide=.018, hem=ANK + .035, belt=1), [mat('Fabric', '#262421', 'plain', .95), leather('#151213')])
    add('rebel', True, 'rebel-boots', 'footwear', 'Boots', lambda: shoes(height=.085, off=.0145, sole=.022, heel=.006), [leather('#171315'), sole('#0f0d0e')], lift=.024)
    add('rebel', True, 'rebel-chain', 'neck', 'Dog tag chain', lambda: chain(.085, .0016, (.009, (.8, 1.35, .25))), [metal('#a9adb5'), metal('#bfc3cb')])
    add('rebel', True, 'rebel-cuff', 'wrist', 'Leather cuff', lambda: wrist(1, 1.86, .075, .004), [leather('#1a1516')])
    add('noir', True, 'noir-shirt', 'top', 'Black fitted shirt', lambda: tee(sleeve=1.9, off=.0075, loose=.002, neck=.07, armoff=.008), [mat('Fabric', '#121317', 'satin', .6)])
    add('noir', True, 'noir-trousers', 'bottom', 'Tailored trousers', lambda: trousers(off=.006, wide=.012, belt=1), [mat('Fabric', '#1d2027', 'wool', .9), mat('Belt', '#0e0f12', 'leather', .5)])
    add('noir', True, 'noir-blazer', 'outer', 'Blazer', lambda: jacket(sleeve=1.9, hem=WAIST - .15, off=.019, gap=(.02, .03), collar=.03, lapel=.04, vdepth=.02, neck=.076), [mat('Fabric', '#20242c', 'wool', .88), mat('Lapel', '#171a20', 'satin', .5)])
    add('noir', True, 'noir-shoes', 'footwear', 'Dress shoes', lambda: shoes(height=.004, off=.006, sole=.012, heel=.008), [mat('Upper', '#101114', 'leather', .22), sole('#17181c')], lift=.015)
    add('noir', True, 'noir-watch', 'wrist', 'Steel watch', watch, [metal(), mat('Dial', '#14161b', 'metal', .1, .4)])
    add('muse', True, 'muse-knit', 'outer', 'Neutral knitwear', lambda: jacket(sleeve=1.9, hem=WAIST - .09, off=.019, gap=(.02, .035), collar=.022, loose=.006, neck=.074), [mat('Yarn', '#b49b78', 'chunky', .98)])
    add('muse', True, 'muse-shirt', 'top', 'Linen shirt', lambda: tee(sleeve=1.86, off=.009, loose=.008, neck=.075, vneck=.03, armoff=.01), [mat('Fabric', '#efe6d4', 'linen', .95)])
    add('muse', True, 'muse-trousers', 'bottom', 'Tailored trousers', lambda: trousers(off=.006, wide=.014, belt=1), [mat('Fabric', '#8d7553', 'wool', .95), mat('Belt', '#5b3a24', 'leather', .5)])
    add('muse', True, 'muse-loafers', 'footwear', 'Loafers', lambda: shoes(height=-.002, off=.006, sole=.012, heel=.005), [mat('Upper', '#6b432a', 'leather', .4), sole('#3b2718')], lift=.014)
    add('muse', True, 'muse-watch', 'wrist', 'Leather strap watch', watch, [leather('#6b432a'), metal('#c9a15e')])
    add('bloom', True, 'bloom-cardigan', 'outer', 'Pastel cardigan', lambda: jacket(sleeve=1.88, hem=WAIST - .12, off=.02, gap=(.035, .05), collar=0, loose=.01, vdepth=.015, neck=.076), [mat('Yarn', '#b9a5d4', 'chunky', .98)])
    add('bloom', True, 'bloom-shirt', 'top', 'Relaxed shirt', lambda: tee(sleeve=.66, off=.009, loose=.01, neck=.074), [mat('Fabric', '#f4eee2', 'linen', .95)])
    add('bloom', True, 'bloom-trousers', 'bottom', 'Casual trousers', lambda: trousers(off=.006, wide=.018), [mat('Fabric', '#8c9a7e', 'plain', .95)])
    add('bloom', True, 'bloom-sneakers', 'footwear', 'Canvas sneakers', lambda: shoes(height=.02, off=.007, sole=.015), [mat('Upper', '#efe6f4', 'linen', .9), sole('#faf6ee')], lift=.015)
    add('bloom', True, 'bloom-bracelet', 'wrist', 'Woven bracelet', lambda: wrist(-1, 1.87, .03, .0034), [mat('Cord', '#8a70aa', 'wool')])
    add('dream', True, 'dream-sweater', 'outer', 'Cream sweater', lambda: jacket(sleeve=1.9, hem=WAIST - .1, off=.02, collar=0, loose=.012, neck=.07, closed=True, armoff=.016), [mat('Yarn', '#f7ecdc', 'chunky', .98)])
    add('dream', True, 'dream-shirt', 'top', 'Soft pastel shirt', lambda: tee(sleeve=1.84, off=.008, loose=.006, neck=.07, armoff=.009), [mat('Fabric', '#cfdcee', 'linen', .95)])
    add('dream', True, 'dream-trousers', 'bottom', 'Relaxed trousers', lambda: trousers(off=.008, wide=.024), [mat('Fabric', '#efe3d6', 'linen', .95)])
    add('dream', True, 'dream-shoes', 'footwear', 'Comfortable shoes', lambda: shoes(height=.0, off=.007, sole=.013), [mat('Upper', '#e3d3c2', 'plain', .95), sole('#f6efe6')], lift=.014)
    add('dream', True, 'dream-chain', 'neck', 'Fine chain', lambda: chain(.05, .001), [metal('#e0bd86')])

if not ONLY:
    json.dump(CAT, open(f'{mpfb.ASSET}/wardrobe/catalogue.json', 'w'), indent=1)
    json.dump(OUT, open(f'{mpfb.ASSET}/wardrobe/outfits.json', 'w'), indent=1)
    have = {c['id'] for c in CAT}
    for f in os.listdir(f'{mpfb.ASSET}/wardrobe'):
        if f.endswith('.kgm') and f[:-4] not in have:
            os.remove(f'{mpfb.ASSET}/wardrobe/{f}')           # garments that are no longer built
print(mpfb.BASE, len(CAT), 'items')
