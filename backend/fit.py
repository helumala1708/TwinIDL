"""Photo proportions -> identity weights, by bounded regularised least squares.

Model: how the photographed person differs from a fixed reference face is transferred to the approved character.
    deviation_model(w) = measure(phi_w(landmarks)) vs measure(landmarks)      (exact, on the avatar's own geometry)
    deviation_photo    = measurements(photo)       vs reference measurements  (same detector, same formulas)
The weights minimise the difference, each term divided by its uncertainty, with a weak pull towards zero. Someone with exactly the
reference proportions therefore gets the approved face. Nothing is random: the same photo always gives the same weights.
"""
import json
import os

import numpy as np
from scipy.optimize import least_squares

from photo_analysis import LABELS, deviation, measure

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = 'base.human'    # releases the approved character's own sculpt; set by the stylization choice, never fitted
DEFAULT_HUMAN = 0.85   # 0 = approved Kannamma shape, 1 = ordinary human anatomy
PRIOR_SD = 0.75        # spread expected of a weight before seeing the photo
# Per-measurement detector calibration (tools/calibrate.py): true deviation ~ slope * measured + intercept, with a residual sd.
# A feature the detector cannot see gets a slope near zero, so it cannot move the avatar.
MIN_DET = 0.2          # fold guard
SKIP = {'nose_projection_depth', 'chin_prominence_depth'}   # depth from one photo is not trustworthy
NEVER = {'nose.projection': 'Depth cannot be measured from one frontal photograph.', 'chin.prominence': 'Depth cannot be measured from one frontal photograph.'}


class Model:
    def __init__(self):
        f = json.load(open(f'{ROOT}/assets/identity/identity-field.json'))
        self.controls = f['controls']
        self.keys = [c['key'] for c in f['controls']]
        c = np.array(f['centers'])
        self.cen, self.rad = c[:, :3], c[:, 3]
        self.coef = np.array(f['coef']).reshape(len(self.keys), -1, 3)
        self.lm = np.array(json.load(open(f'{ROOT}/assets/identity/landmark-map.json'))['points'])
        self.basis = np.einsum('pc,kcd->kpd', self._w(self.lm), self.coef)   # landmark displacement per control
        self.ib = self.keys.index(BASE) if BASE in self.keys else None
        self.set_human(DEFAULT_HUMAN)
        self.names = [k for k in self.neutral if k not in SKIP]
        self.ref = json.load(open(f'{ROOT}/assets/identity/reference-measurements.json'))['measurements'] if os.path.exists(f'{ROOT}/assets/identity/reference-measurements.json') else None
        self.cal = json.load(open(f'{ROOT}/assets/identity/calibration.json'))['measurements'] if os.path.exists(f'{ROOT}/assets/identity/calibration.json') else {}
        self.free = [i for i, k in enumerate(self.keys) if k not in NEVER and k != BASE]

    def set_human(self, v):
        self.human = v if self.ib is not None else 0.0
        self.neutral = measure(self.landmarks(np.zeros(len(self.keys))))

    def with_base(self, w):
        w = np.array(w, float)
        if self.ib is not None:
            w[self.ib] = self.human
        return w

    def _w(self, P):
        s = np.linalg.norm(P[:, None] - self.cen[None], axis=2) / self.rad
        return np.where(s < 1, (1 - np.minimum(s, 1)) ** 4 * (4 * s + 1), 0)

    def landmarks(self, w):
        return self.lm + np.tensordot(self.with_base(w), self.basis, 1)

    def dev(self, w):
        m = deviation(measure(self.landmarks(w)), self.neutral)
        return np.array([m[k] for k in self.names])

    def min_det(self, w, P):
        C = np.tensordot(self.with_base(w), self.coef, 1)
        u = P[:, None] - self.cen[None]
        d = np.linalg.norm(u, axis=2)
        t = np.clip(1 - d / self.rad, 0, None)
        g = -20 * t ** 3 / self.rad ** 2
        J = np.eye(3) + np.einsum('pc,pcj,ci->pij', g, u, C)
        return float(np.linalg.det(J).min())


def tint(analysis):
    """Skin multiplier relative to the approved albedo, measured by the same routine on the approved render."""
    s = analysis.get('skin')
    f = f'{ROOT}/assets/identity/approved-skin.json'
    if not s or not os.path.exists(f):
        return None
    return [round(float(v), 3) for v in np.clip(np.array(s['linear']) / np.array(json.load(open(f))['linear']), .15, 2.2)]


def fit(model, analysis, gain=1.0, human=DEFAULT_HUMAN):
    model.set_human(human)
    dp = deviation(analysis['measurements'], model.ref)
    cal = lambda k: model.cal.get(k, dict(slope=1.0, intercept=0.0, residual=.03, r2=0))  # noqa: E731
    goal = gain * np.array([dp[k] * cal(k)['slope'] + cal(k)['intercept'] for k in model.names])
    sd = np.array([np.hypot(analysis['sd'][k] * cal(k)['slope'], cal(k)['residual']) for k in model.names])
    free = model.free
    n = len(model.keys)

    def full(x):
        w = np.zeros(n)
        w[free] = x
        return w

    def res(x):
        return np.r_[(model.dev(full(x)) - goal) / sd, x / PRIOR_SD]
    r = least_squares(res, np.zeros(len(free)), bounds=(-1, 1), loss='linear', max_nfev=200)
    w = full(r.x)
    # fold guard on the face itself
    P = model.lm
    k = 1.0
    while model.min_det(w * k, P) < MIN_DET and k > .3:
        k -= .05
    w = w * k
    Jm = r.jac[:len(model.names)]
    cov = np.linalg.inv(Jm.T @ Jm + np.eye(len(free)) / PRIOR_SD ** 2)
    post = np.sqrt(np.diag(cov))
    got = model.dev(w)
    controls = {}
    for i, key in enumerate(model.keys):
        if key == BASE:
            continue
        if key in NEVER:
            controls[key] = dict(weight=0.0, uncertainty=None, confidence='not measurable', note=NEVER[key])
            continue
        j = free.index(i)
        info = 1 - (post[j] / PRIOR_SD) ** 2
        controls[key] = dict(weight=round(float(w[i]), 4), uncertainty=round(float(post[j]), 3), information=round(float(info), 3),
                             confidence='good' if info > .8 else 'fair' if info > .5 else 'low', atLimit=bool(abs(r.x[j]) > .995))
    rows = [dict(name=k, label=LABELS[k], photo=round(float(goal[i]), 4), avatar=round(float(got[i]), 4), sd=round(float(sd[i]), 4), reliability=cal(k)['r2']) for i, k in enumerate(model.names)]
    return dict(weights={k: round(float(v), 5) for k, v in zip(model.keys, model.with_base(w))}, human=model.human, skinTint=tint(analysis), controls=controls, proportions=rows, foldScale=round(k, 2),
                residual=round(float(np.sqrt(np.mean(((got - goal) / sd) ** 2))), 3), iterations=int(r.nfev))
