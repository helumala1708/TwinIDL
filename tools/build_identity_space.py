"""Identity space on the neutral base: interpretable controls fitted to MPFB targets, and the synthetic populations used to
calibrate (train), choose settings (validation) and report (held-out test). Writes assets/neutral/identity-field.json and
phase2-output/pop/<split>/{jobs_*.json, truth.npz}."""
import json
import os
import sys

import numpy as np
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import mpfb  # noqa: E402
from glb import Glb  # noqa: E402
from mpfb import centres, face_target, smoothstep, wendland  # noqa: E402

import neutral_head as H  # noqa: E402
from neutral_head import B, vid  # noqa: E402

m1 = Glb(f'{mpfb.ASSET}/neutral_base.glb').meshes()
B = m1['K_Body'][0]['pos'].astype(float)
LJ = json.load(open(f'{mpfb.ASSET}/landmarks.json'))
lm, tri, bary = np.array(LJ['points']), np.array(LJ['tri']), np.array(LJ['bary'])
eye_y = LJ['eyeY']
brow = np.concatenate([p['pos'] for p in m1['K_Brows']]).astype(float)
head = B[:, 1] > eye_y - .145
base_v = head & (vid < mpfb.N)
pin = B[B[:, 1] < eye_y - .15][::6]
X = np.concatenate([B[base_v], brow, pin])
nh, nb = int(base_v.sum()), len(brow)
tree = cKDTree(B[base_v])
near6 = tree.query(brow, k=6)[1]
feat = B[head]
feat = feat[(feat[:, 2] > lm[:, 2].min()) & (feat[:, 1] > lm[152][1] - .01) & (feat[:, 1] < lm[10][1] + .01)]
cen, rad = centres(np.r_[B[head], brow], feat, (45, 120, 230), (.11, .055, .026))
# the eyes and lips carry most of a likeness: one finer level around them
Lm = lm[[*range(0, 1), 17, 13, 14, 61, 291, 39, 269, 181, 405, 33, 133, 159, 145, 263, 362, 386, 374, 160, 158, 144, 153, 387, 385, 373, 380]]
fine = feat[cKDTree(Lm).query(feat)[0] < .011]
fine = fine[fine[:, 0] >= -.0005]
for q_ in mpfb.fps(fine, 110):
    for s_ in ((1, -1) if q_[0] > .001 else (1,)):
        cen, rad = np.r_[cen, [[s_ * max(q_[0], 0), q_[1], q_[2]]]], np.r_[rad, .0135]
A = wendland(X, cen, rad).astype(float)
EYEF = np.ones(nh)
for c_, r_ in H.BALLS:
    EYEF += (H.EYE_SCALE - 1) * (1 - smoothstep((np.linalg.norm((B[base_v] - c_) / [.032, .026, .045], axis=1) - .42) / .58))
w = np.r_[np.ones(nh + nb), np.full(len(pin), 2.)]
lam = np.where(rad > .1, 2e-3, np.where(rad > .05, 5e-3, np.where(rad > .02, 2e-2, 3e-2))) * len(X) / 400
Gi = np.linalg.inv((A * w[:, None]).T @ A + np.diag(lam))
mirror = cKDTree(np.c_[cen, rad * 10]).query(np.c_[cen * [-1, 1, 1], rad * 10])[1]
T = lambda inc, dec=None, f=1.: (inc, dec, f)  # noqa: E731
C = [   # key, group, label, targets, peak mm at weight 1
    ('face.width', 'Face', 'Face width', [T('head-scale-horiz-incr', 'head-scale-horiz-decr')], 11), ('face.length', 'Face', 'Face length', [T('head-scale-vert-incr', 'head-scale-vert-decr')], 12),
    ('face.round', 'Face', 'Roundness', [T('head-round'), T('head-rectangular', None, -.6)], 7), ('face.square', 'Face', 'Squareness', [T('head-square'), T('head-oval', None, -.6)], 7),
    ('face.heart', 'Face', 'Heart to pear', [T('head-invertedtriangular'), T('head-triangular', None, -1)], 7), ('face.diamond', 'Face', 'Diamond', [T('head-diamond')], 6),
    ('face.fat', 'Face', 'Fullness', [T('head-fat-incr', 'head-fat-decr')], 7), ('face.weight', 'Face', 'Slim to full', [T(f'macrodetails/universal-{mpfb.SEX}-young-averagemuscle-maxweight', f'macrodetails/universal-{mpfb.SEX}-young-averagemuscle-minweight')], 7), ('face.age', 'Face', 'Mature to youthful', [T('head-age-incr', 'head-age-decr')], 4),
    ('forehead.height', 'Forehead', 'Forehead height', [T('forehead-scale-vert-incr', 'forehead-scale-vert-decr')], 7), ('forehead.bulge', 'Forehead', 'Forehead curve', [T('forehead-nubian-incr', 'forehead-nubian-decr')], 5),
    ('forehead.temple', 'Forehead', 'Temple width', [T('forehead-temple-incr', 'forehead-temple-decr')], 5),
    ('jaw.width', 'Jaw', 'Jaw width', [T('chin-bones-incr', 'chin-bones-decr')], 9), ('jaw.shape', 'Jaw', 'Jaw drop', [T('chin-jaw-drop-incr', 'chin-jaw-drop-decr')], 7),
    ('chin.height', 'Chin', 'Chin height', [T('chin-height-incr', 'chin-height-decr')], 8), ('chin.width', 'Chin', 'Chin width', [T('chin-width-incr', 'chin-width-decr')], 6),
    ('chin.prominence', 'Chin', 'Chin prominence', [T('chin-prominent-incr', 'chin-prominent-decr')], 7), ('chin.point', 'Chin', 'Pointed chin', [T('chin-triangle')], 4),
    ('cheek.volume', 'Cheeks', 'Cheek fullness', [T('cheek-volume-incr', 'cheek-volume-decr')], 8), ('cheek.bones', 'Cheeks', 'Cheekbones', [T('cheek-bones-incr', 'cheek-bones-decr')], 7),
    ('cheek.inner', 'Cheeks', 'Inner cheek', [T('cheek-inner-incr', 'cheek-inner-decr')], 5), ('cheek.height', 'Cheeks', 'Cheek height', [T('cheek-trans-up', 'cheek-trans-down')], 5),
    ('eye.size', 'Eyes', 'Eye size', [T('eye-scale-incr', 'eye-scale-decr')], 3.8), ('eye.openness', 'Eyes', 'Eye openness', [T(f'eye-height{i}-incr', f'eye-height{i}-decr', k) for i, k in ((1, .6), (2, 1), (3, .6))], 3),
    ('eye.innerHeight', 'Eyes', 'Inner lid', [T('eye-height1-incr', 'eye-height1-decr')], 1.8), ('eye.outerHeight', 'Eyes', 'Outer lid', [T('eye-height3-incr', 'eye-height3-decr')], 1.8),
    ('eye.tilt', 'Eyes', 'Eye tilt', [T('eye-corner2-up', 'eye-corner2-down')], 3.4), ('eye.innerCorner', 'Eyes', 'Inner corner', [T('eye-corner1-up', 'eye-corner1-down')], 2.2),
    ('eye.spacing', 'Eyes', 'Eye spacing', [T('eye-trans-out', 'eye-trans-in')], 5), ('eye.height', 'Eyes', 'Eye position', [T('eye-trans-up', 'eye-trans-down')], 5),
    ('eye.crease', 'Eyes', 'Eyelid crease', [T('eye-eyefold-up', 'eye-eyefold-down')], 1.8), ('eye.epicanthus', 'Eyes', 'Inner fold', [T('eye-epicanthus-in', 'eye-epicanthus-out')], 1.8), ('eye.bag', 'Eyes', 'Lower lid', [T('eye-bag-incr', 'eye-bag-decr')], 1.8),
    ('nose.width', 'Nose', 'Nose width', [T('nose-scale-horiz-incr', 'nose-scale-horiz-decr')], 5), ('nose.nostrils', 'Nose', 'Nostril width', [T('nose-nostrils-width-incr', 'nose-nostrils-width-decr')], 3),
    ('nose.length', 'Nose', 'Nose length', [T('nose-scale-vert-incr', 'nose-scale-vert-decr')], 6), ('nose.bridge', 'Nose', 'Bridge width', [T('nose-width1-incr', 'nose-width1-decr'), T('nose-width2-incr', 'nose-width2-decr')], 2.2),
    ('nose.tipWidth', 'Nose', 'Tip width', [T('nose-point-width-incr', 'nose-point-width-decr')], 2.6), ('nose.projection', 'Nose', 'Nose projection', [T('nose-scale-depth-incr', 'nose-scale-depth-decr')], 7),
    ('nose.tip', 'Nose', 'Tip rotation', [T('nose-point-up', 'nose-point-down')], 4), ('nose.hump', 'Nose', 'Bridge curve', [T('nose-hump-incr', 'nose-hump-decr')], 3), ('nose.volume', 'Nose', 'Nose volume', [T('nose-volume-incr', 'nose-volume-decr')], 3),
    ('mouth.width', 'Mouth', 'Mouth width', [T('mouth-scale-horiz-incr', 'mouth-scale-horiz-decr')], 6.5), ('mouth.height', 'Mouth', 'Mouth position', [T('mouth-trans-up', 'mouth-trans-down')], 5), ('mouth.corners', 'Mouth', 'Mouth corners', [T('mouth-angles-up', 'mouth-angles-down')], 3.2),
    ('lip.upper', 'Mouth', 'Upper lip', 'lip-upper', 3), ('lip.lower', 'Mouth', 'Lower lip', 'lip-lower', 3.4), ('lip.bow', 'Mouth', "Cupid's bow", [T('mouth-cupidsbow-incr', 'mouth-cupidsbow-decr')], 1.8),
    ('brow.height', 'Brows', 'Brow position', [T('eyebrows-trans-up', 'eyebrows-trans-down')], 5.5), ('brow.angle', 'Brows', 'Brow angle', [T('eyebrows-angle-up', 'eyebrows-angle-down')], 4.5), ('brow.arch', 'Brows', 'Brow arch', 'brow-arch', 4), ('brow.thickness', 'Brows', 'Brow thickness', 'brow-thickness', 2),
    ('asym.jaw', 'Asymmetry', 'Jaw', [T('asym/asym-jaw-1-l', 'asym/asym-jaw-1-r')], 3), ('asym.mouth', 'Asymmetry', 'Mouth', [T('asym/asymm-mouth-1-l', 'asym/asymm-mouth-1-r')], 2),
    ('asym.nose', 'Asymmetry', 'Nose', [T('asym/asymm-nose-1-l', 'asym/asymm-nose-1-r')], 2.5), ('asym.eye', 'Asymmetry', 'Eyes', [T('asym/asym-eye-1-l', 'asym/asym-eye-1-r')], 2),
]
get = lambda n: mpfb.lib(n) if '/' in n else face_target(n)  # noqa: E731
mouth = {k: lm[v] for k, v in dict(l=61, r=291, up=0, mu=13, ml=14, low=17).items()}
seam, corner, half, z_lip = (mouth['mu'][1] + mouth['ml'][1]) / 2, (mouth['l'][1] + mouth['r'][1]) / 2, abs(mouth['r'][0] - mouth['l'][0]) / 2, mouth['mu'][2]


def analytic(kind):
    o = np.zeros_like(X)
    if kind.startswith('lip'):
        s = 1 if kind == 'lip-upper' else -1
        line = seam + (corner - seam) * np.clip(np.abs(X[:, 0]) / half, 0, 1) ** 2
        border = abs((mouth['up'] if s > 0 else mouth['low'])[1] - seam)
        t = (X[:, 1] - line) * s
        rise = smoothstep(t / border) * (1 - smoothstep((t - border) / (border * 1.3))) * np.sqrt(np.clip(1 - (np.abs(X[:, 0]) / (half * 1.02)) ** 2, 0, 1)) * smoothstep((X[:, 2] - (z_lip - .022)) / .012)
        o[:, 1], o[:, 2] = s * rise, .45 * rise
    else:
        bx = np.abs(brow[:, 0])
        x0, x1 = np.percentile(bx, 2), np.percentile(bx, 98)
        u = (np.abs(X[:, 0]) - x0) / (x1 - x0)
        mid = np.polyval(np.polyfit((bx - x0) / (x1 - x0), brow[:, 1], 3), np.clip(u, 0, 1))
        dy = X[:, 1] - mid
        band = np.exp(-(dy / .009) ** 2) * smoothstep((X[:, 2] - (brow[:, 2].min() - .015)) / .012) * smoothstep((u + .25) / .25) * (1 - smoothstep((u - 1) / .25))
        o[:, 1] = band * (np.sin(np.pi * np.clip(u, 0, 1)) ** 2 * smoothstep(u / .5) if kind == 'brow-arch' else dy / .005)
    o[nh + nb:] = 0
    return o


coef, rep, kept, deltas = [], [], [], []
for key, group, label, spec, peak in C:
    Y = np.zeros_like(X)
    if isinstance(spec, str):
        Y = analytic(spec)
    else:
        try:
            d = sum(f * ((get(a) - get(b)) / 2 if b else get(a)) for a, b, f in spec)
        except FileNotFoundError as e:
            print('no MPFB target for', key, os.path.basename(str(e.filename)))
            continue
        Y[:nh] = d[vid[base_v]] * EYEF[:, None]
        Y[nh:nh + nb] = Y[:nh][near6].mean(1)
    n_ = np.linalg.norm(Y, axis=1)
    Y *= peak * 1e-3 / np.percentile(n_[n_ > .05 * n_.max()], 99)
    Cf = Gi @ (A.T @ (Y * w[:, None]))
    if group != 'Asymmetry':
        Cf = (Cf + Cf[mirror] * [-1, 1, 1]) / 2
    F = A @ Cf
    r2 = 1 - ((F - Y) ** 2).sum() / (Y ** 2).sum()
    if r2 < .45:
        print('dropped', key, 'R2 %.2f' % r2)
        continue
    Cf *= peak * 1e-3 / np.linalg.norm(F, axis=1).max()
    coef.append(Cf)
    kept.append((key, group, label))
    rep.append(dict(key=key, r2=round(float(r2), 3), peakMm=peak))
json.dump(dict(version=3, controls=[dict(key=a, group=b, label=c) for a, b, c in kept], centers=np.round(np.c_[cen, rad], 5).tolist(), coef=[np.round(c.ravel(), 7).tolist() for c in coef]),
          open(f'{mpfb.ASSET}/identity-field.json', 'w'), separators=(',', ':'))
json.dump(rep, open(f'{mpfb.ASSET}/field-report.json', 'w'), indent=1)
print('controls %d, centres %d, R2 median %.3f min %.3f' % (len(kept), len(cen), np.median([r['r2'] for r in rep]), min(r['r2'] for r in rep)))
if mpfb.BASE == 'feminine':
  json.dump(dict(status='phase-2.1', range=[-1, 1], controls=[dict(key=a, region=b.lower(), label=c) for a, b, c in kept], planned=[]), open(f'{ROOT}/contracts/avatar/identity-controls.json', 'w', newline='\n'), indent=2)
s = json.load(open(f'{ROOT}/contracts/avatar-parameters.schema.json'))
vals = {'type': 'object', 'additionalProperties': False, 'properties': {a: {'type': 'number', 'minimum': -1, 'maximum': 1} for a, _, _ in kept}}
s['properties']['identity']['properties']['values'] = s['properties']['identity']['properties']['userOffsets'] = vals
if mpfb.BASE == 'feminine':
  json.dump(s, open(f'{ROOT}/contracts/avatar-parameters.schema.json', 'w', newline='\n'), indent=2)

# ------------------------------------------------------------------ synthetic people (plain MPFB humans, never through the warp)
AX = [(a, b) for key, g_, l_, spec, p in C if not isinstance(spec, str) for a, b, f in spec if b and '/' not in a]
AX += [('mouth-upperlip-volume-incr', 'mouth-upperlip-volume-decr'), ('mouth-lowerlip-volume-incr', 'mouth-lowerlip-volume-decr'), ('mouth-upperlip-height-incr', 'mouth-upperlip-height-decr'), ('mouth-lowerlip-height-incr', 'mouth-lowerlip-height-decr')]
MAG = lambda a: .26 if 'scale-vert' in a and a.startswith('head') else .4 if a.startswith('head-scale') else .75 if 'lip-' in a else .45 if 'volume' in a else .5  # noqa: E731
place, fsel = None, None


def person(rng):
    """a random woman: ancestry mixture, weight, age, face shape and every feature varied independently"""
    race = dict(zip(mpfb.RACES, rng.dirichlet([.8, .8, .8])))
    face = {}
    for a, b in AX:
        x = float(np.clip(rng.normal(0, .5), -1, 1))
        k = a if x > 0 else b
        face[k] = face.get(k, 0) + abs(x) * MAG(a)
    face[SHAPES[rng.integers(len(SHAPES))]] = float(rng.uniform(0, .5))
    wt, old = float(np.clip(rng.normal(0, .35), -.8, .8)), float(max(0, rng.normal(-.05, .2)))
    return race, face, wt, old


def solid(race, face, wt=0., old=0.):
    """placed, unstylised human head: all vertices and eyeballs"""
    P = mpfb.human(race, face)
    P = P + abs(wt) * (mpfb.lib(f"macrodetails/universal-{mpfb.SEX}-young-averagemuscle-{'max' if wt > 0 else 'min'}weight") - mpfb.lib(f'macrodetails/universal-{mpfb.SEX}-young-averagemuscle-averageweight'))
    if old:
        P = P + old * sum(w_ * (mpfb.lib(f'macrodetails/{r}-{mpfb.SEX}-old') - mpfb.lib(f'macrodetails/{r}-{mpfb.SEX}-young')) for r, w_ in race.items())
    P = H.fill(P)
    s, a, b = H.sim(P)
    P = (P - a) * s + b
    balls = sorted((H.sphere(P[i]) for i in H.EYEBALL), key=lambda t: t[0][0])
    P = P + H.close_lips(P, (P[vid][tri] * bary[..., None]).sum(1))
    return H.onto(P), balls

SHAPES = ['head-round', 'head-square', 'head-oval', 'head-invertedtriangular', 'head-triangular', 'head-diamond', 'head-rectangular']
STYLES = mpfb.STYLES or ['short-straight', 'shoulder-straight', 'long-straight', 'short-wavy', 'shoulder-wavy', 'long-wavy', 'short-curly', 'long-curly', 'coily', 'ponytail', 'bun', 'shoulder-bangs']
HAIRC = [([.008, .006, .006], 'black'), ([.03, .016, .011], 'dark brown'), ([.09, .045, .026], 'brown'), ([.16, .06, .025], 'auburn'), ([.38, .24, .12], 'blonde'), ([.25, .23, .22], 'grey'), ([.62, .59, .55], 'white'), ([.12, .11, .105], 'dark grey'), ([.24, .035, .02], 'red')]

def overrides(Pa, balls):
    """what the renderer needs to show this exact head instead of the neutral one"""
    import build_neutral_base as NB
    f = lambda a: a.round(5).ravel().tolist()  # noqa: E731
    Nn, No = H.ALL[vid], Pa[vid]
    front = (np.abs(Nn[:, 1] - eye_y) < .06) & (Nn[:, 2] > .06)
    m0_, m1_ = lm[[13, 14]].mean(0), (No[tri] * bary[..., None]).sum(1)[[13, 14]].mean(0)
    over = dict(K_Body=[f(Pa[vid]), f(Pa[H.vidM])], K_Brows=[f(H.mls(Nn[front], No[front], p['pos'].astype(float), .006)) for p in m1['K_Brows']], K_Lashes=[f(NB.lashes(Pa)[0])])
    for n in ('K_TeethUpper', 'K_TeethLower', 'K_Tongue'):
        over[n] = [f(p['pos'].astype(float) + m1_ - m0_) for p in m1[n]]
    E_ = m1['K_Eyes'][0]['pos'].astype(float).copy()
    for s_, (c0, r0), (c, r) in zip((-1, 1), H.BALLS, balls):
        k = np.sign(E_[:, 0]) == s_
        E_[k] = (E_[k] - c0) * r / r0 + c
    over['K_Eyes'] = [f(E_)]
    return over


def make(split, count, seed):
    rng = np.random.default_rng(seed)
    out = f'{mpfb.POP}/{split}'
    os.makedirs(out, exist_ok=True)
    truth, meta, jobs = [], [], []
    for i in range(-1, count):
        Pa, balls = solid(mpfb.AVERAGE, {}) if i < 0 else solid(*person(rng))
        truth.append((Pa[vid][tri] * bary[..., None]).sum(1))
        over = overrides(Pa, balls)
        st = STYLES[rng.integers(len(STYLES))] if i >= 0 else 'bun'
        hc, hn = HAIRC[rng.integers(len(HAIRC))] if i >= 0 else HAIRC[1]
        hc = (np.clip(np.array(hc) * np.exp(rng.normal(0, .22) + rng.normal(0, .06, 3)), .004, .8)).tolist() if i >= 0 else hc
        mel = float(rng.uniform(0, 1)) if i >= 0 else .35
        skin = np.array([.62, .42, .33]) * (1 - mel) ** 1.2 + np.array([.07, .032, .02]) * (1 - (1 - mel) ** 1.2)
        skin = skin * np.exp(rng.normal(0, .05, 3)) if i >= 0 else skin
        lips = skin * np.array([.85, .48, .5]) * np.exp(rng.normal(0, .15))
        hard = i >= 0 and split != 'reference'
        v = dict(yaw=float(rng.normal(0, 7)), pitch=float(rng.normal(0, 5)), roll=float(rng.normal(0, 4)), fov=float(rng.choice([18, 26, 34, 44]))) if hard else dict(yaw=0., pitch=0., roll=0., fov=26.)
        v['distance'] = float(.165 / np.tan(np.radians(v['fov'] / 2)) * (rng.uniform(.95, 1.35) if hard else 1.1))
        light = dict(az=float(rng.uniform(-60, 60)), el=float(rng.uniform(-5, 60)), key=float(rng.uniform(.5, 1.3)), fill=float(rng.uniform(.25, .7)), warm=float(rng.normal(0, .12))) if hard else None
        expr = {} if not hard or rng.random() < .55 else {'X_SmileGentle': float(rng.uniform(0, .7)), 'X_JawOpen': float(rng.choice([0, 0, .12]))}
        hair = dict(style=st, root=(np.array(hc) * .75).round(4).tolist(), color=list(hc), highlight=(np.array(hc) * 2.2 + .01).round(4).tolist(), highlightAmount=float(rng.uniform(0, .5)), part=float(rng.uniform(-.9, .9)))
        beard = float(max(0, rng.normal(.25, .4))) if mpfb.BASE == 'masculine' and i >= 0 else 0.
        if i >= 0:
            hair.update(volumeScale=float(rng.uniform(.7, 1.45)), lengthScale=float(rng.uniform(.9, 1.1)))
        iris = [[.07, .035, .018], [.16, .08, .03], [.10, .12, .05], [.10, .17, .26]][rng.integers(4)]
        bg = rng.choice([.02, .12, .3, .55, .85]) * np.exp(rng.normal(0, .25, 3)) if hard else np.array([.27, .25, .28])
        jobs += [dict(op='background', rgb=np.clip(bg, 0, 1).tolist()), dict(op='override', data=over), dict(op='materials', materials=dict(skin=skin.tolist(), lips=lips.tolist(), iris=iris, brow=(np.array(hc) * .5).tolist(), flush=.35, beard=min(beard, 1))), dict(op='hairStyle', hair=hair), dict(op='light', light=light),
                 dict(op='expression', expression=expr), dict(op='shot', px=640, save=f'phase2-output/{os.path.basename(mpfb.POP)}/{split}/{i + 1:03d}.png', **v)]
        meta.append(dict(i=i + 1, beard=min(beard, 1), view=v, expr=expr, hair=dict(hair, colorName=hn), skin=skin.tolist(), lips=lips.tolist(), iris=iris, light=light))
    np.savez_compressed(f'{out}/truth.npz', lm=np.array(truth))
    json.dump(meta, open(f'{out}/meta.json', 'w'))
    for k in range(0, len(jobs), 7 * 40):
        json.dump(jobs[k:k + 7 * 40], open(f'{out}/jobs_{k // 280:02d}.json', 'w'))
    print(split, len(truth), 'people')


if 'pop' in sys.argv:
    for split, (n, seed) in dict(reference=(0, 1), train=(560 if mpfb.BASE == 'feminine' else 420, 22101), validation=(80, 22202), heldout=(80, int(open(f'{ROOT}/phase2-output/heldout_seed.txt').read()))).items():
        if split in sys.argv:
            make(split, n, seed)
