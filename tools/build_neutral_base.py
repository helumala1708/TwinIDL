"""Build assets/neutral/neutral_base.glb: the feminine platform base.

From the approved character: topology, rig, 21 clips, garments, eyeballs, teeth. The head is the calibrated average human (tools/neutral_head.py).
Expressions are anatomical units on that head; the blink travels on each eyeball's own surface; lashes are grown on the lid edge.
Also writes assets/neutral/{asset.json, landmarks.json, masks}. The master is only read.
"""
import io
import json
import os
import struct
import sys

import cv2
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path[:0] = [HERE, os.path.join(ROOT, 'backend')]
import mpfb  # noqa: E402
import neutral_head as H  # noqa: E402
from glb import CT, NC  # noqa: E402
from mpfb import smoothstep  # noqa: E402
from neutral_head import ALL, B, BALLS, MESH, MIR, Nb, eye_y, mls, sphere, unit, vid, vidM  # noqa: E402

OUT = mpfb.ASSET
MASC = mpfb.BASE == 'masculine'
g, mesh, pr = H.G, MESH, MESH['K_Body'][0]
LJ = json.load(open(f'{ROOT}/assets/neutral/landmarks.json'))
tri_i, bary = np.array(LJ['tri']), np.array(LJ['bary'])          # carried by topology since Phase 2
at = lambda A: (A[vid][tri_i] * bary[..., None]).sum(1)  # noqa: E731
lm = at(ALL)
json.dump(dict(points=np.round(lm, 6).tolist(), tri=tri_i.tolist(), bary=np.round(bary, 6).tolist(), similarity=dict(scale=H.SC, src=H.SIM_A.tolist(), dst=H.SIM_B.tolist()), eyeY=float(eye_y)),
          open(f'{OUT}/landmarks.json', 'w'), separators=(',', ':'))
front = (np.abs(B[:, 1] - eye_y) < .06) & (B[:, 2] > .06)

# ------------------------------------------------------------------ attachments
E0 = mesh['K_Eyes'][0]['pos'].astype(float)
EYE, eyeR = E0.copy(), []
for s_, (c, r) in zip((-1, 1), BALLS):
    k = np.sign(E0[:, 0]) == s_
    c0, r0 = sphere(E0[k])
    EYE[k] = (E0[k] - c0) * r / r0 + c
    eyeR.append((k, c, r / r0, cKDTree((EYE[k] - c) / np.linalg.norm(EYE[k] - c, axis=1)[:, None]), np.linalg.norm(EYE[k] - c, axis=1)))


def eye_surface(side, d):
    """distance of the eyeball surface (cornea included) from its centre, along directions d"""
    _, _, _, t, rad = eyeR[side]
    return rad[t.query(d / np.linalg.norm(d, axis=1)[:, None], k=4)[1]].max(1)


M0, M1 = (np.array([L_[[61, 291]].mean(0), L_[[13, 14]].mean(0)]) for L_ in (H.LM_OLD, lm))
kx = float(np.clip(np.ptp(lm[[61, 291], 0]) / np.ptp(H.LM_OLD[[61, 291], 0]), .8, 1.02))


def inside_mouth(P, n):
    """upper teeth end just under the lip line, lower teeth and tongue sit below them"""
    Q = (P - M0[1]) * [kx * .86, .97, 1] + M1[1] + [0, 0, -.0060]
    if n == 'K_Tongue':
        return (Q - Q.mean(0)) * [.95, .62, 1] + Q.mean(0) + [0, -.0065, -.006]
    top = Q[:, 1].min() if n == 'K_TeethUpper' else Q[:, 1].max()
    return Q + [0, (M1[1, 1] - (.0024 if n == 'K_TeethUpper' else .0046)) - top, 0 if n == 'K_TeethUpper' else -.0016]


# ------------------------------------------------------------------ expressions, as displacements of every vertex
left = lambda: smoothstep(.5 + H.P0[:, 0] / .024)[:, None]  # noqa: E731
sym = lambda d: H.harmonic(np.r_[(d[:mpfb.N] + d[MIR[:mpfb.N]] * [-1, 1, 1]) / 2, d[mpfb.N:]])  # noqa: E731
t_ = lambda n: H.harmonic(mpfb.face_target(n)) * H.SC  # noqa: E731
mouthy = H.P0[:, 1] < lm[1, 1] + .012
CH = sym(t_('cheek-trans-up'))
CH *= (1 - smoothstep((H.P0[:, 1] - (lm[145, 1] - .006)) / .012))[:, None]
lower_lip = smoothstep((lm[[13, 14], 1].mean() - H.P0[:, 1] + .0004) / .0012)[:, None]
puller, comp = sym(unit('mouth-corner-puller')), sym(unit('mouth-compression'))
# the closed-lip smile: corners up and out, cheeks up, lips stretched a little thinner; the lips stay together
smile = .60 * puller + .22 * sym(unit('mouth-retraction')) + .45 * CH
jaw = .64 * sym(unit('mouth-open'))
DN = {
    'X_JawOpen': jaw, 'X_SmileGentle': smile, 'X_SmileLeft': smile * left(), 'X_SmileRight': smile * (1 - left()), 'X_CheekRaiseL': CH * left(), 'X_CheekRaiseR': CH * (1 - left()),
    'X_LipPress': .35 * comp, 'X_V_MBP': .25 * comp, 'X_MouthClose': .2 * comp, 'X_LipPucker': .8 * sym(unit('mouth-pursing')), 'X_LipFunnel': .55 * sym(unit('mouth-protusion')), 'X_MouthWide': .75 * sym(unit('mouth-retraction')),
    'X_UpperLipRaise': .45 * sym(unit('mouth-elevation')), 'X_LowerLipDepress': .45 * sym(unit('mouth-depression-retraction')), 'X_LowerLipTuck': .5 * comp * lower_lip + lower_lip * np.array([0, .0012, -.0022]) * np.exp(-((H.P0 - lm[14]) / [.02, .010, .02]) ** 2).prod(1)[:, None],
}
for s_ in 'LR':
    n_ = dict(L='left', R='right')[s_]
    N_ = dict(L='Left', R='Right')[s_]
    u = lambda k: unit(f'eyebrows-{n_}-{k}')  # noqa: E731,B023
    DN |= {f'X_BrowUp{s_}': .7 * u('up'), f'X_BrowDown{s_}': .6 * u('down'), f'X_BrowOuterUp{N_}': .7 * u('extern-up'), f'X_BrowDown{N_}': .6 * u('down')}
DN['X_BrowInnerUp'] = .6 * (unit('eyebrows-left-inner-up') + unit('eyebrows-right-inner-up'))
# the mesh has concentric rings of vertices around each eye; ring 14 is the lid edge
F_ = np.concatenate([vid[mesh['K_Body'][0]['tri']], vidM[mesh['K_Body'][1]['tri']]])
ADJ = {}
for a_, b_ in H.EDGES:
    ADJ.setdefault(a_, set()).add(b_)
    ADJ.setdefault(b_, set()).add(a_)


def rings(c, n=26):
    U = np.unique(F_)
    cand = U[(np.hypot(*(H.P0[U, :2] - c[:2]).T) < .006) & (H.P0[U, 2] < c[2] + .006) & (H.P0[U, 2] > c[2] - .04)]
    ring = {cand[np.argmin(np.hypot(*(H.P0[cand, :2] - c[:2]).T))]}
    no, seen = np.full(len(ALL), -1), set(ring)
    for k in range(n):
        no[list(ring)] = k
        ring = set().union(*[ADJ[v] for v in ring]) - seen
        seen |= ring
    return no


RING = [rings(c) for c, _ in BALLS]
UP, LO = {}, {}
for s_, side in (('R', 0), ('L', 1)):
    e_ = np.nonzero(RING[side] == 14)[0]
    p_ = H.P0[e_]
    sg = -1 if s_ == 'R' else 1
    out_, in_ = e_[np.argmax(p_[:, 0] * sg)], e_[np.argmin(p_[:, 0] * sg)]
    A_, B_ = H.P0[out_], H.P0[in_]
    above = H.P0[e_, 1] > A_[1] + (B_[1] - A_[1]) * (H.P0[e_, 0] - A_[0]) / (B_[0] - A_[0])
    mid_ = ~np.isin(e_, [out_, in_])
    so = lambda I: np.r_[out_, I[np.argsort(-H.P0[I, 0] * sg)], in_]  # noqa: E731,B023
    UP[s_], LO[s_] = so(e_[mid_ & above]), so(e_[mid_ & ~above])


def polar(P, c):
    d = P - c
    return np.arctan2(d[:, 1], d[:, 2]), np.hypot(d[:, 1], d[:, 2]), np.linalg.norm(d, axis=1)


def place(P, c, ang, rho):
    return np.stack([P[:, 0], c[1] + rho * np.sin(ang), c[2] + rho * np.cos(ang)], 1)


for s_, side, N_, nm in (('R', 0, 'Right', 'right'), ('L', 1, 'Left', 'left')):
    (c, r), P, R_ = BALLS[side], H.P0, RING[side]
    x_ = lambda I: P[I][np.argsort(P[I, 0]), 0]  # noqa: E731,B023
    an = lambda I: polar(P[I], c)[0][np.argsort(P[I, 0])]  # noqa: E731,B023
    tu, tl = np.interp(P[:, 0], x_(UP[s_]), an(UP[s_])), np.interp(P[:, 0], x_(LO[s_]), an(LO[s_]))
    inside = smoothstep((P[:, 0] - x_(UP[s_])[0]) / .0025) * smoothstep((x_(UP[s_])[-1] - P[:, 0]) / .0025)
    gap = np.maximum(tu - tl, 0) * inside
    a0, p0, _ = polar(P, c)
    k_ = np.where(R_ < 0, 99, R_)
    wt = np.where(k_ < 13, smoothstep((k_ - 9) / 4), 1 - smoothstep((k_ - 15) / 8))
    upper = a0 > (tu + tl) / 2
    skin = (k_ >= 13) & (k_ < 99)

    def lid(wu, wl):
        da = np.where(upper, -wu, wl) * gap * wt
        Q = place(P, c, a0 + da, p0)
        need = (eye_surface(side, Q - c) + np.where(k_ == 13, .00035, .0006)) / np.linalg.norm(Q - c, axis=1)
        Q = c + (Q - c) * np.where(skin & (wt > 0) & (np.linalg.norm(Q - c, axis=1) < 1.6 * r), np.maximum(need, 1), 1)[:, None]
        return np.where((np.abs(da) > 1e-6)[:, None], Q, P)
    full, half = lid(.86, .17), lid(.43, .085)
    DN[f'X_Blink{N_}'], DN[f'X_Blink{N_}Mid'] = full - P, half - (P + full) / 2
    DN[f'X_LidSmile{N_}'], DN[f'X_Squint{N_}'], DN[f'X_EyeWide{N_}'] = lid(.06, .24) - P, lid(.34, .16) - P, lid(-.16, -.04) - P
for n_ in ('X_LipOptA', 'X_LipOptB', 'X_LipOptC'):
    DN[n_] = np.zeros_like(ALL)
DN = {n_: d * H.fade(mpfb.FIN[:, 1]) for n_, d in DN.items()}
PIV = lm[[234, 454]].mean(0)
PIV[2] += .012
chin0, chin1 = lm[152], at(ALL + DN['X_JawOpen'])[152]
ang = np.arctan2(*(chin0 - PIV)[[1, 2]]) - np.arctan2(*(chin1 - PIV)[[1, 2]])
ang = -ang * 1.12


def swing(P):
    d = P - PIV
    c_, s_ = np.cos(ang), np.sin(ang)
    return np.stack([P[:, 0], PIV[1] + d[:, 1] * c_ + d[:, 2] * s_, PIV[2] - d[:, 1] * s_ + d[:, 2] * c_], 1)


print('jaw angle %.1f deg' % np.degrees(ang))

# ------------------------------------------------------------------ lashes: tapered strips rooted on the lid edge, carried by it
rng = np.random.default_rng(11)


def spline(Q, t):
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(Q, axis=0), axis=1))]
    s /= s[-1]
    from scipy.interpolate import CubicSpline
    f = CubicSpline(s, Q)
    return f(t), f(t, 1)


def lashes(A):
    """positions for body A (same random numbers every call, so every expression is the same lash moved)"""
    rg = np.random.default_rng(5)
    L_, V, T = A, [], []
    rest = ALL
    for s_, side in (('R', 0), ('L', 1)):
        c = BALLS[side][0]
        sg = -1 if s_ == 'R' else 1
        for kind, ring, n, length in (('up', UP, 46, .0041 if MASC else .0062), ('lo', LO, 26, .0017 if MASC else .0026)):
            Q, Q0 = L_[list(ring[s_])], rest[list(ring[s_])]
            t = np.linspace(.04, .95, n) + rg.uniform(-.006, .006, n)
            R, D = spline(Q, t)
            R0, _ = spline(Q0, t)
            rot = (polar(R, c)[0] - polar(R0, c)[0])
            out = R0 - c
            out /= np.linalg.norm(out, axis=1)[:, None]
            R0n = R0 + out * .0003
            up = np.array([0, 1. if kind == 'up' else -1., 0])
            ln = length * (.62 + .38 * np.sin(np.pi * t ** .8)) * rg.uniform(.82, 1.12, n) * np.where(t < .5, 1.08, .86)
            fan = np.array([sg, 0, 0]) * ((.5 - t)[:, None] * 1.1 + .15)
            d0 = out * .95 + up * (.12 if kind == 'up' else .35) + fan
            d0 /= np.linalg.norm(d0, axis=1)[:, None]
            d1 = out * .25 + up * (1.0 if kind == 'up' else .7) + fan * 1.1
            d1 /= np.linalg.norm(d1, axis=1)[:, None]
            w = .00028 if kind == 'up' else .00017
            tan = np.cross(d0, up)
            tan /= np.linalg.norm(tan, axis=1)[:, None]
            for k, u in enumerate((0, .35, .7, 1)):
                mid = R0n + ln[:, None] * (d0 * (u - u * u / 2) + d1 * (u * u / 2)) * 1.1
                for sd in (-1, 1):
                    p = mid + tan * sd * w * (1 - u * .93)
                    # rigid motion of the lash with its piece of lid: rotate about the eye's horizontal axis, then follow the root
                    q = p - R0
                    cs, sn = np.cos(rot * .85), np.sin(rot * .85)
                    V.append((k, sd, np.stack([q[:, 0], q[:, 1] * cs + q[:, 2] * sn, -q[:, 1] * sn + q[:, 2] * cs], 1) + R))
            base = sum(len(x) for x in T)
        # liner: a dark edge that thickens outward
        Q, Q0 = L_[list(UP[s_])], rest[list(UP[s_])]
        t = np.linspace(.01, .99, 33)
        R, _ = spline(Q, t)
        o2 = R - c
        o2 /= np.linalg.norm(o2, axis=1)[:, None]
        th = (.0007 if MASC else .0015) * (.35 + .65 * (1 - t) ** .6) * np.sin(np.pi * np.clip(t * 1.15 + .06, 0, 1)) ** .4
        rise_ = np.array([0, 1., 0]) - o2 * o2[:, [1]]
        V.append(('a', 0, R + o2 * .00035 - rise_ * .0001))
        V.append(('b', 0, R + o2 * .00045 + rise_ * th[:, None]))
    P, F = [], []
    off, i = 0, 0
    while i < len(V):
        if V[i][0] in ('a',):
            n = len(V[i][2])
            P += [V[i][2], V[i + 1][2]]
            a = off + np.arange(n - 1)
            F += [np.stack([a, a + 1, a + n], 1), np.stack([a + 1, a + n + 1, a + n], 1)]
            off += 2 * n
            i += 2
        else:
            n = len(V[i][2])
            block = [V[i + k][2] for k in range(8)]
            P += block
            a = off + np.arange(n)
            for k in range(3):
                b0, b1, b2, b3 = a + n * 2 * k, a + n * (2 * k + 1), a + n * (2 * k + 2), a + n * (2 * k + 3)
                F += [np.stack([b0, b1, b2], 1), np.stack([b1, b3, b2], 1)]
            off += 8 * n
            i += 8
    return np.concatenate(P), np.concatenate(F)


LASH, LASHF = lashes(ALL)
print('lash vertices', len(LASH), 'triangles', len(LASHF))

# ------------------------------------------------------------------ write into the glTF
j = json.loads(json.dumps(g.j))
binb = bytearray(g.bin)
TY = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4'}


def new_view(a):
    while len(binb) % 4:
        binb.append(0)
    j['bufferViews'].append(dict(buffer=0, byteOffset=len(binb), byteLength=a.nbytes))
    binb.extend(a.tobytes())
    return len(j['bufferViews']) - 1


def new_acc(a, ct=5126, sparse=False):
    a = np.ascontiguousarray(a.reshape(len(a), -1).astype(CT[ct]))
    d = dict(componentType=ct, count=len(a), type=TY[a.shape[1]], min=a.min(0).tolist(), max=a.max(0).tolist())
    nz = np.nonzero(np.abs(a).max(1) > 1e-7)[0]
    if sparse and len(nz) < .6 * len(a):
        nz = nz if len(nz) else np.array([0])
        d['sparse'] = dict(count=len(nz), indices=dict(bufferView=new_view(nz.astype(np.uint32)), componentType=5125), values=dict(bufferView=new_view(a[nz])))
    else:
        d['bufferView'] = new_view(a)
    j['accessors'].append(d)
    return len(j['accessors']) - 1


def normals(V, F, merge=None):
    key = np.unique(np.round(merge if merge is not None else V, 6), axis=0, return_inverse=True)[1].ravel()
    f = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    o = np.zeros((key.max() + 1, 3))
    for c in range(3):
        np.add.at(o, key[F[:, c]], f)
    o = o[key]
    return o / (np.linalg.norm(o, axis=1, keepdims=True) + 1e-12)


def set_targets(m, names, per_prim):
    m.setdefault('extras', {})['targetNames'] = names
    m['weights'] = [0] * len(names)
    for p_, D in zip(m['primitives'], per_prim):
        p_['targets'] = [dict(POSITION=new_acc(D[n_], sparse=True)) for n_ in names]


BODY_NAMES = list(mesh['K_Body'][0]['morphs'])
KEEP_OUT = [n['name'] for n in j['nodes'] if 'mesh' in n and 'Hair' in n['name']] + ['K_UpperLash2', 'K_LowerLash2'] + ([n['name'] for n in j['nodes'] if 'mesh' in n and n['name'] not in ('K_Body', 'K_Brows', 'K_Eyes', 'K_Lashes', 'K_TeethUpper', 'K_TeethLower', 'K_Tongue')] if MASC else [])
for node in j['nodes']:
    if 'mesh' not in node or node['name'] in KEEP_OUT:
        continue
    n_, m = node['name'], j['meshes'][node['mesh']]
    for k, p_ in enumerate(m['primitives']):
        P = g.acc(p_['attributes']['POSITION']).astype(float)
        F = g.acc(p_['indices']).reshape(-1, 3).astype(int)
        n0 = g.acc(p_['attributes']['NORMAL']).astype(float)
        if n_ == 'K_Body':
            Q = (Nb, H.NM)[k]
        elif n_ == 'K_Eyes':
            Q = EYE
        elif n_ in ('K_TeethUpper', 'K_TeethLower', 'K_Tongue'):
            Q = inside_mouth(P, n_)
        elif n_ == 'K_Brows':
            Q = mls(B[front], Nb[front], P, .006)
        elif n_.startswith('K_Stud'):
            Q = mls(B, Nb, P, .006)
        elif n_ == 'K_Lashes':
            nv = len(LASH)
            ja = np.zeros((nv, 4), int)
            ja[:, 0] = g.acc(p_['attributes']['JOINTS_0'])[0, 0]
            wa = np.zeros((nv, 4))
            wa[:, 0] = 1
            p_['attributes'] = dict(POSITION=new_acc(LASH), NORMAL=new_acc(normals(LASH, LASHF)), JOINTS_0=new_acc(ja, 5121), WEIGHTS_0=new_acc(wa))
            p_['indices'] = new_acc(LASHF.reshape(-1, 1), 5123)
            continue
        elif MASC:
            continue
        elif P[:, 1].max() < eye_y - .16 or n_ in ('K_NecklaceLong',):
            continue
        else:
            Q = P + (mls(B, Nb, P, .01) - P) * H.fade(P[:, 1])
        if np.abs(Q - P).max() < 1e-7:
            continue
        mix = smoothstep(np.linalg.norm(Q - P, axis=1) / .0008)[:, None] if n_ == 'K_Body' else 1.
        if n_ == 'K_Eyes':
            mix = 0.
        nn = n0 * (1 - mix) + normals(Q, F, P) * mix
        p_['attributes']['POSITION'] = new_acc(Q)
        p_['attributes']['NORMAL'] = new_acc(nn / np.linalg.norm(nn, axis=1, keepdims=True).clip(1e-9))
    if n_ == 'K_Body':
        set_targets(m, BODY_NAMES, [{x: DN[x][v] for x in BODY_NAMES} for v in (vid, vidM)])
    elif n_ == 'K_Brows':
        P = mesh['K_Brows'][0]['pos'].astype(float)
        Q0 = mls(B[front], Nb[front], P, .006)
        names = m['extras']['targetNames']
        set_targets(m, names, [{x: mls(Nb[front], (Nb + DN[x][vid])[front], Q0, .006) - Q0 for x in names}])
    elif n_ == 'K_Lashes':
        names = [x for x in BODY_NAMES if np.abs(lashes(ALL + DN[x])[0] - LASH).max() > 1e-5]
        set_targets(m, names, [{x: lashes(ALL + DN[x])[0] - LASH for x in names}])
    elif n_ == 'K_Eyes':
        names = m['extras']['targetNames']
        D = {}
        for x, (yaw, pit) in dict(X_LookLeft=(17, 0), X_LookRight=(-17, 0), X_LookUp=(0, 12), X_LookDown=(0, -14)).items():
            cy, sy, cp, sp = *(f(np.radians(yaw)) for f in (np.cos, np.sin)), *(f(np.radians(pit)) for f in (np.cos, np.sin))
            Rm = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, cp, sp], [0, -sp, cp]])
            D[x] = np.zeros_like(EYE)
            for k_, c_, _, _, _ in eyeR:
                D[x][k_] = (EYE[k_] - c_) @ Rm.T + c_ - EYE[k_]
        set_targets(m, names, [D])
    elif n_ in ('K_TeethLower', 'K_Tongue'):
        Q = inside_mouth(mesh[n_][0]['pos'].astype(float), n_)
        set_targets(m, m['extras']['targetNames'], [{'X_JawOpen': swing(Q) - Q}])
if MASC:      # joints follow the masculine body; only rotations are animated, so clips carry over unchanged
    import rig
    par = {c: i for i, n in enumerate(j['nodes']) for c in n.get('children', [])}
    sk = j['skins'][0]
    W0 = {k: rig.REST0[i] for i, k in enumerate(sk['joints'])}
    W1 = {k: np.r_[np.c_[rig.REST0[i][:3, :3], rig.JOINTS[i]], [[0, 0, 0, 1]]] for i, k in enumerate(sk['joints'])}
    for k in sk['joints']:
        p_ = par.get(k)
        if p_ in W1:
            j['nodes'][k]['translation'] = (np.linalg.inv(W1[p_]) @ W1[k])[:3, 3].tolist()
        else:
            d_ = rig.JOINTS[sk['joints'].index(k)] - rig.J0[sk['joints'].index(k)]
            print('root joint moves by', d_.round(4))
            HIPD = d_
    for k in sk['joints']:
        j['nodes'][k].pop('matrix', None)
    sk['inverseBindMatrices'] = new_acc(np.array([np.linalg.inv(W1[k]).T.ravel() for k in sk['joints']]))
    j['accessors'][-1]['type'] = 'MAT4'
    j['accessors'][-1].pop('min')
    j['accessors'][-1].pop('max')
g.bin = bytes(binb)
# explicit roles instead of file or material name patterns in the runtime
for mat in j['materials']:
    n = mat['name']
    role = dict(P5B_SkinLite='skin', R_MouthInterior='mouth', R_BrowMat='brow', R_LashMat='lash', R_TeethUpperMat='teeth', R_TeethLowerMat='teeth', R_TongueMat='tongue',
                P63_TightsMat='hosiery').get(n, 'eye' if n.startswith('Human') else 'garment')
    mat.setdefault('extras', {})['role'] = role
    mat['extras']['lace'] = 'Lace' in n
    if role in ('skin',):
        mat.pop('normalTexture', None)
        mat['pbrMetallicRoughness'] = dict(metallicFactor=0, roughnessFactor=.58)
# garments do not need 2048 textures at the sizes they are shown
used_img = set()


def shrink(raw, mime, cap):
    im = Image.open(io.BytesIO(raw))
    if max(im.size) <= cap:
        return raw
    im = im.resize((cap, cap * im.size[1] // im.size[0]), Image.LANCZOS)
    f = io.BytesIO()
    im.save(f, 'PNG' if mime == 'image/png' else 'JPEG', **({} if mime == 'image/png' else dict(quality=88)))
    return f.getvalue()


dead = {i for i, n in enumerate(j['nodes']) if n.get('name') in KEEP_OUT}
for n in j['nodes']:
    if 'children' in n:
        n['children'] = [c for c in n['children'] if c not in dead]
for sc in j['scenes']:
    sc['nodes'] = [c for c in sc.get('nodes', []) if c not in dead]
    sc.pop('extras', None)
j['scene'] = max(range(len(j['scenes'])), key=lambda i: len(j['scenes'][i]['nodes']))
j['scenes'] = [j['scenes'][j['scene']]]
j['scene'] = 0
meshes_used = sorted({n['mesh'] for i, n in enumerate(j['nodes']) if 'mesh' in n and i not in dead})
for i in dead:
    j['nodes'][i].pop('mesh', None)
    j['nodes'][i].pop('skin', None)
mats_used = sorted({p['material'] for m in meshes_used for p in j['meshes'][m]['primitives']})


def texes(o):
    if isinstance(o, dict):
        for k, v in o.items():
            if k.lower().endswith('texture') and isinstance(v, dict) and 'index' in v:
                yield v
            else:
                yield from texes(v)


tex_used = sorted({t['index'] for m in mats_used for t in texes(j['materials'][m])})
img_used = sorted({j['textures'][t]['source'] for t in tex_used})
re_mesh, re_mat, re_tex, re_img = ({o: i for i, o in enumerate(L)} for L in (meshes_used, mats_used, tex_used, img_used))
for m in mats_used:
    for t in texes(j['materials'][m]):
        t['index'] = re_tex[t['index']]
for m in meshes_used:
    for p_ in j['meshes'][m]['primitives']:
        p_['material'] = re_mat[p_['material']]
for n in j['nodes']:
    if 'mesh' in n:
        n['mesh'] = re_mesh[n['mesh']]
imgs = [j['images'][i] for i in img_used]
j['meshes'], j['materials'] = [j['meshes'][m] for m in meshes_used], [j['materials'][m] for m in mats_used]
j['textures'] = [{**j['textures'][t], 'source': re_img[j['textures'][t]['source']]} for t in tex_used]
j['images'] = imgs
acc_used = set()
for m in j['meshes']:
    for p_ in m['primitives']:
        acc_used |= set(p_['attributes'].values()) | {p_['indices']} | {v for t in p_.get('targets', []) for v in t.values()}
for a in j['animations']:
    acc_used |= {x for s_ in a['samplers'] for x in (s_['input'], s_['output'])}
for s_ in j['skins']:
    acc_used.add(s_['inverseBindMatrices'])
acc_used = sorted(acc_used)
re_acc = {o: i for i, o in enumerate(acc_used)}
for m in j['meshes']:
    for p_ in m['primitives']:
        p_['attributes'] = {k: re_acc[v] for k, v in p_['attributes'].items() if not k.startswith('COLOR')}
        p_['indices'] = re_acc[p_['indices']]
        for t in p_.get('targets', []):
            for k in t:
                t[k] = re_acc[t[k]]
for a in j['animations']:
    for s_ in a['samplers']:
        s_['input'], s_['output'] = re_acc[s_['input']], re_acc[s_['output']]
for s_ in j['skins']:
    s_['inverseBindMatrices'] = re_acc[s_['inverseBindMatrices']]
j['accessors'] = [j['accessors'][a] for a in acc_used]
out, views, re_bv = bytearray(), [], {}


def add(raw, extra=None):
    while len(out) % 4:
        out.append(0)
    views.append({**(extra or {}), 'buffer': 0, 'byteOffset': len(out), 'byteLength': len(raw)})
    out.extend(raw)
    return len(views) - 1


def move(i):
    if i not in re_bv:
        bv = j['bufferViews'][i]
        o = bv.get('byteOffset', 0)
        re_bv[i] = add(bytes(binb[o:o + bv['byteLength']]), {k: bv[k] for k in ('byteStride', 'target') if k in bv})
    return re_bv[i]


for a in j['accessors']:
    if 'bufferView' in a:
        a['bufferView'] = move(a['bufferView'])
    if 'sparse' in a:
        for k in ('indices', 'values'):
            a['sparse'][k]['bufferView'] = move(a['sparse'][k]['bufferView'])
for im in j['images']:
    bv = j['bufferViews'][im['bufferView']]
    o = bv.get('byteOffset', 0)
    im['bufferView'] = add(shrink(bytes(binb[o:o + bv['byteLength']]), im['mimeType'], 1024 if 'brow' not in im['name'] else 1024))
j['bufferViews'], j['buffers'] = views, [{'byteLength': len(out)}]
j['asset']['generator'] = 'kannamma-platform neutral base'
js = json.dumps(j, separators=(',', ':')).encode()
js += b' ' * (-len(js) % 4)
out += b'\0' * (-len(out) % 4)
blob = b'glTF' + struct.pack('<II', 2, 28 + len(js) + len(out)) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(out)) + b'BIN\0' + bytes(out)
open(f'{OUT}/neutral_base.glb', 'wb').write(blob)
json.dump(dict(version=1, base=mpfb.BASE, model='neutral_base.glb', features=dict(hair='procedural', hairPhysics=True, handSkirtGuard=not MASC, gazeFade=True),
               meshes=dict(head='K_Body', eyes='K_Eyes', brows='K_Brows', skirts=[] if MASC else ['K_Skirt'], torso=['K_Body'] if MASC else ['K_Cardigan', 'K_Top', 'K_Body'])), open(f'{OUT}/asset.json', 'w'), indent=1)
print('neutral_base.glb %.1f MB (master 37.4 MB), meshes %d, images %d' % (len(blob) / 1048576, len(j['meshes']), len(j['images'])))

# ---- neutral skin masks in UV space: R lips, G flush zones, B fine shading detail (0.5 = none)
S = 1024
uv = pr['uv'] * S
posmap = np.zeros((S, S, 3), np.float32)
cov = np.zeros((S, S), np.uint8)
for t in pr['tri']:
    a = uv[t]
    lo, hi = np.maximum(np.floor(a.min(0)).astype(int) - 1, 0), np.minimum(np.ceil(a.max(0)).astype(int) + 2, S)
    if (hi <= lo).any():
        continue
    xx, yy = np.meshgrid(np.arange(lo[0], hi[0]) + .5, np.arange(lo[1], hi[1]) + .5)
    d = (a[1, 0] - a[0, 0]) * (a[2, 1] - a[0, 1]) - (a[2, 0] - a[0, 0]) * (a[1, 1] - a[0, 1])
    if abs(d) < 1e-9:
        continue
    l1 = ((xx - a[0, 0]) * (a[2, 1] - a[0, 1]) - (a[2, 0] - a[0, 0]) * (yy - a[0, 1])) / d
    l2 = ((a[1, 0] - a[0, 0]) * (yy - a[0, 1]) - (xx - a[0, 0]) * (a[1, 1] - a[0, 1])) / d
    m = (l1 > -.05) & (l2 > -.05) & (l1 + l2 < 1.05)
    P = Nb[t[0]] * (1 - l1 - l2)[..., None] + Nb[t[1]] * l1[..., None] + Nb[t[2]] * l2[..., None]
    sub = (slice(lo[1], hi[1]), slice(lo[0], hi[0]))
    posmap[sub][m] = P[m]
    cov[sub][m] = 1
face = cov.astype(bool) & (posmap[..., 1] > eye_y - .13)
ring = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185]
uvp = np.array([(pr['uv'][tri_i[i]] * bary[i][:, None]).sum(0) for i in ring]) * S * 8
big = np.zeros((S * 8 // 4, S * 8 // 4), np.uint8)
from scipy.interpolate import splev, splprep  # noqa: E402
tck, _ = splprep(np.r_[uvp, uvp[:1]].T / 4, s=len(ring) * 2., per=True)
cv2.fillPoly(big, [np.round(np.stack(splev(np.linspace(0, 1, 400), tck), 1)).astype(int)], 255)
lips = cv2.GaussianBlur(cv2.resize(big, (S, S), interpolation=cv2.INTER_AREA).astype(np.float32) / 255, (0, 0), 1.3)
flush = np.zeros((S, S), np.float32)
for i, (sx, sy, k) in {50: (.02, .015, 1), 280: (.02, .015, 1), 1: (.012, .011, .55), 101: (.018, .012, .6), 330: (.018, .012, .6), 234: (.012, .022, .5), 454: (.012, .022, .5), 152: (.014, .008, .25)}.items():
    flush = np.maximum(flush, k * np.exp(-((posmap[..., 0] - lm[i][0]) / sx) ** 2 - ((posmap[..., 1] - lm[i][1]) / sy) ** 2 - ((posmap[..., 2] - lm[i][2]) / .04) ** 2))
flush *= face
detail = np.full((S, S), .5, np.float32)
noise = cv2.GaussianBlur(np.random.default_rng(7).standard_normal((S, S)).astype(np.float32), (0, 0), 1.1)
detail += noise / noise.std() * .012
mask = np.stack([np.clip(detail, 0, 1), flush, lips], 2)   # cv2 writes BGR -> file is R lips, G flush, B detail
hole = (cov == 0).astype(np.uint8)
# beard zone, kept apart from the colour masks: upper lip, chin, jaw and lower cheeks, fading out
bz = np.zeros((S, S), np.float32)
for i, (sx, sy, k) in {164: (.026, .010, .8), 17: (.018, .010, .55), 152: (.032, .020, 1), 148: (.02, .02, 1), 377: (.02, .02, 1), 172: (.018, .026, .95), 397: (.018, .026, .95), 136: (.02, .022, 1), 365: (.02, .022, 1), 58: (.011, .026, .8), 288: (.011, .026, .8), 132: (.009, .024, .5), 361: (.009, .024, .5)}.items():
    bz = np.maximum(bz, k * np.exp(-((posmap[..., 0] - lm[i][0]) / sx) ** 4 - ((posmap[..., 1] - lm[i][1]) / sy) ** 4 - ((posmap[..., 2] - lm[i][2]) / .05) ** 4))
bz = cv2.GaussianBlur(bz * face * (1 - lips), (0, 0), 7)
cv2.imwrite(f'{OUT}/beard_mask.png', (np.clip(bz, 0, 1) * 255).astype(np.uint8))
m8 = (mask * 255).round().clip(0, 255).astype(np.uint8)
m8 = cv2.inpaint(m8, (cv2.dilate(cov, np.ones((9, 9))) - cov).astype(np.uint8), 3, cv2.INPAINT_NS)
cv2.imwrite(f'{OUT}/skin_masks.png', m8)
eye = cv2.imread(f'{ROOT}/phase2-output/tex/FaceV6Iris-brown_eye.png', cv2.IMREAD_UNCHANGED)
hsv = cv2.cvtColor(eye[..., :3], cv2.COLOR_BGR2HSV)
iris = ((hsv[..., 2] < 150)).astype(np.float32)
iris = cv2.morphologyEx(iris, cv2.MORPH_OPEN, np.ones((25, 25)))
n_, lab, st, ce = cv2.connectedComponentsWithStats(iris.astype(np.uint8))
irises = [dict(u=round(float(c[0]) / eye.shape[1], 4), v=round(float(c[1]) / eye.shape[0], 4), r=round(float(np.sqrt(s_[4] / np.pi)) / eye.shape[1], 4)) for c, s_ in zip(ce[1:], st[1:]) if s_[4] > 9000]
a = json.load(open(f'{OUT}/asset.json'))
a['irises'] = irises
json.dump(a, open(f'{OUT}/asset.json', 'w'), indent=1)
print('lip pixels', int((lips > .5).sum()), 'irises', irises)
