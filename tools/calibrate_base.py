"""The average human face the platform is centred on. MPFB's macro average is heavy-featured (lips twice, nose 16%, mouth 15% above the
canonical MediaPipe face), so facial targets are solved once until its proportions match adult female averages. Nobody in particular.
Goals: craniofacial anthropometry of young women in face widths (lip heights, fissure, alar and mouth width; Farkas-type tables, rounded),
and the canonical MediaPipe face for proportions with no table (softened where it is not female-specific: jaw, chin, nose). Writes assets/neutral/base-face.json."""
import json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
sys.path[:0] = [HERE, f'{ROOT}/backend']
import mpfb
mpfb.BASE_FACE = {}
from scipy.spatial import cKDTree
from glb import Glb
from photo_analysis import measure
GOAL = dict(face_width=.88, jaw_width=.748, lower_jaw_width=.505, chin_width=.15, chin_height=.200, lower_face=.404, cheek_width=.83, mid_cheek=.575, eye_width=.20, eye_aspect=.325, eye_spacing=.232, eye_tilt=.075,
            eye_position=.685, nose_width=.236, nose_length=.288, nose_bridge=.10, mouth_width=.338, mouth_position=.288, mouth_corners=.0, upper_lip=.062, lower_lip=.078, brow_height=.116, brow_angle=-.14, brow_arch=.033,
            brow_thickness=.040, nose_projection_depth=.140, chin_prominence_depth=-.155)
if mpfb.BASE == 'masculine':     # adult male averages: wider, longer lower face, thinner lips, larger nose, lower brows
    GOAL.update(face_width=.865, jaw_width=.795, lower_jaw_width=.555, chin_width=.185, chin_height=.222, lower_face=.425, cheek_width=.84, mid_cheek=.585, eye_width=.19, eye_aspect=.29, eye_spacing=.23, nose_width=.258, nose_length=.302, mouth_width=.35, mouth_corners=-.006, upper_lip=.05, lower_lip=.066, brow_height=.098, brow_angle=-.115, brow_arch=.024, brow_thickness=.045, nose_projection_depth=.165, chin_prominence_depth=-.125)
TOL = {k: max(.02 * abs(v), .004) for k, v in GOAL.items()}; TOL.update(eye_tilt=.015, brow_angle=.03, brow_height=.004, mouth_corners=.003, brow_thickness=.004, face_width=.012)
P = lambda a: (a + '-incr', a + '-decr')
AX = [P('head-scale-horiz'), P('head-scale-vert'), ('head-oval', 'head-square'), ('head-invertedtriangular', 'head-triangular'), P('head-fat'), P('chin-bones'), P('chin-jaw-drop'), P('chin-height'), P('chin-width'), P('chin-prominent'),
      P('cheek-volume'), P('cheek-bones'), P('cheek-inner'), P('eye-height1'), P('eye-height2'), P('eye-height3'), ('eye-corner1-up', 'eye-corner1-down'), ('eye-corner2-up', 'eye-corner2-down'), ('eye-trans-out', 'eye-trans-in'), ('eye-trans-up', 'eye-trans-down'), P('eye-scale'),
      P('nose-scale-horiz'), P('nose-scale-vert'), P('nose-scale-depth'), P('nose-nostrils-width'), P('nose-width1'), P('nose-width2'), P('nose-point-width'), P('nose-volume'), ('nose-trans-up', 'nose-trans-down'),
      P('mouth-scale-horiz'), P('mouth-scale-vert'), ('mouth-trans-up', 'mouth-trans-down'), ('mouth-angles-up', 'mouth-angles-down'), P('mouth-upperlip-volume'), P('mouth-lowerlip-volume'), P('mouth-upperlip-height'), P('mouth-lowerlip-height'),
      ('mouth-upperlip-middle-up', 'mouth-upperlip-middle-down'), ('mouth-lowerlip-middle-up', 'mouth-lowerlip-middle-down'), P('mouth-cupidsbow'), P('mouth-scale-depth'), ('eyebrows-trans-up', 'eyebrows-trans-down'), ('eyebrows-angle-up', 'eyebrows-angle-down')]
body = Glb(f'{ROOT}/assets/master/kannamma_master.glb').meshes()['K_Body'][0]['pos'].astype(float)
_, vid = cKDTree(mpfb.FIN).query(body)
L = json.load(open(f'{ROOT}/assets/neutral/landmarks.json')); tri, bary = np.array(L['tri']), np.array(L['bary'])
lm = lambda P_: (P_[vid][tri] * bary[..., None]).sum(1)  # noqa: E731
M0 = mpfb.BASIS + mpfb.lib(f'macrodetails/universal-{mpfb.SEX}-young-averagemuscle-averageweight') + sum(mpfb.lib(f'macrodetails/{r}-{mpfb.SEX}-young') / 3 for r in mpfb.RACES)
base = lm(M0); D = []
for a, b in AX:
    D.append((lm(mpfb.face_target(a)), lm(mpfb.face_target(b))))
pos, neg = np.array([d[0] for d in D]), np.array([d[1] for d in D])
point = lambda w: base + np.tensordot(np.maximum(w, 0), pos, 1) + np.tensordot(np.maximum(-w, 0), neg, 1)  # noqa: E731
K = list(GOAL); g = np.array([GOAL[k] for k in K]); t = np.array([TOL[k] for k in K])
f = lambda w: (np.array([measure(point(w))[k] for k in K]) - g) / t  # noqa: E731
w = np.zeros(len(AX))
for it in range(40):
    r = f(w); J = np.array([(f(w + e) - f(w - e)) / .04 for e in np.eye(len(w)) * .02]).T
    step = np.linalg.solve(J.T @ J + 4. * np.eye(len(w)), -J.T @ r - 4. * w)
    w = np.clip(w + .5 * step, -.95, .95)
m0, m1 = measure(base), measure(point(w))
for k in K: print('%-22s goal %.3f  before %.3f  after %.3f' % (k, GOAL[k], m0[k], m1[k]))
face = {(a if x > 0 else b): round(abs(float(x)), 3) for (a, b), x in zip(AX, w) if abs(x) > .02}
print(face)
json.dump(dict(face=face, goal=GOAL, before={k: round(v, 4) for k, v in m0.items()}, after={k: round(v, 4) for k, v in m1.items()}), open(f'{mpfb.ASSET}/base-face.json', 'w'), indent=1)
