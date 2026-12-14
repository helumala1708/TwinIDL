"""Photograph -> person (identity, materials, hair). Closed-form statistics, deterministic, local.

Learned once from synthetic people by tools/train_person_fit.py (ridge regression; no neural network is trained):
  * 478 detected points + head pose + expression scores -> the true 3D positions of 468 face points relative to the neutral base
  * observed skin, lip, iris, brow and hair colours + eye whites -> the true material colours (removes lighting, as far as it can be)
  * hair-mask features -> hairstyle class probabilities
Face points are then reached by solving for the interpretable controls, and what they cannot express becomes a small smooth residual.
"""
import json
import os

import numpy as np

from appearance import observe, srgb_hex
from photo_analysis import detect_steady, euler, frontalize, measure

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHAPES = ['mouthSmileLeft', 'mouthSmileRight', 'jawOpen', 'mouthPucker', 'eyeSquintLeft', 'eyeSquintRight', 'browInnerUp', 'browDownLeft', 'browDownRight', 'eyeBlinkLeft', 'eyeBlinkRight', 'eyeWideLeft', 'eyeWideRight']
LAB = dict(face_width='face width', jaw_width='jaw width', lower_jaw_width='lower jaw', chin_width='chin width', chin_height='chin length', lower_face='lower face', cheek_width='cheekbones', mid_cheek='cheek fullness',
           eye_width='eye width', eye_aspect='eye openness', eye_spacing='eye spacing', eye_tilt='eye tilt', eye_position='eye position', nose_width='nose width', nose_length='nose length', nose_bridge='nose bridge',
           mouth_width='mouth width', mouth_position='mouth position', mouth_corners='mouth corners', upper_lip='upper lip', lower_lip='lower lip', brow_height='brow position', brow_angle='brow angle', brow_arch='brow arch',
           brow_thickness='brow thickness', nose_projection_depth='nose projection', chin_prominence_depth='chin prominence')


# The regression is cautious and under-states differences. This restores their size; chosen on validation people so that avatars vary
# as much as real inputs do (tools/train_person_fit.py). It is also the Studio's likeness slider.
GAIN = 1.12


def align(P, ref):
    """similarity without rotation: the same centre and size as ref"""
    a, b = P - P.mean(0), ref - ref.mean(0)
    return a * np.sqrt((b ** 2).sum() / (a ** 2).sum())


def shape_features(det, size, fov, ref):
    P = frontalize(det, size, fov)[:468]
    e = euler(det['M'])
    return np.r_[(align(P, ref) if ref is not None else P - P.mean(0)).ravel(), np.array([e['yaw'], e['pitch'], e['roll']]) / 20, [det['shapes'].get(k, 0) for k in SHAPES]]


def colour_features(o):
    fb = o['skin']
    L = lambda c: np.log(np.clip(c if c is not None else fb, 2e-4, 1))  # noqa: E731
    w = L(o['white'])
    return dict(skin=np.r_[L(o['skin']), w, 1], lips=np.r_[L(o['lips']), L(o['skin']), w, 1], iris=np.r_[L(o['iris']), L(o['skin']), w, 1], brow=np.r_[L(o['brow']), L(o['skin']), w, 1],
                hair=np.r_[L(o.get('hair')), L(o.get('hairHigh')), L(o['skin']), w, 1])


def hair_vector(m, o):
    a = (o['hairFeatures'] - m['h_mean']) / m['h_sd']
    b = (o['hairGrid'] - m['g_mean']) @ m['g_pc'].T / m['g_sd']
    return np.r_[a, b]


class Engine:
    def __init__(self, base='feminine'):
        self.base = base
        d = f"{ROOT}/assets/{dict(feminine='neutral', masculine='masculine')[base]}"
        f = json.load(open(f'{d}/identity-field.json'))
        self.keys = [c['key'] for c in f['controls']]
        c = np.array(f['centers'])
        self.cen, self.rad = c[:, :3], c[:, 3]
        self.coef = np.array(f['coef']).reshape(len(self.keys), -1, 3)
        self.lm = np.array(json.load(open(f'{d}/landmarks.json'))['points'])
        s = np.linalg.norm(self.lm[:, None] - self.cen[None], axis=2) / self.rad
        self.A = np.where(s < 1, (1 - np.minimum(s, 1)) ** 4 * (4 * s + 1), 0)
        self.basis = np.einsum('pc,kcd->kpd', self.A, self.coef)
        self.neutral = measure(self.lm)
        p = f'{d}/fit-model.npz'
        self.m = dict(np.load(p)) if os.path.exists(p) else None
        self.info = json.load(open(f'{d}/fit-model.json')) if os.path.exists(f'{d}/fit-model.json') else None

    # ------------------------------------------------------------ face
    def predict_shape(self, x):
        m = self.m
        z = np.clip((x - m['x_mean']) @ m['x_pc'].T / m['x_sd'], -3.5, 3.5)     # clipped: never extrapolate far outside what was learned
        out = np.r_[z, 1] @ m['W']
        if 'k_z' in m:                                                        # small non-linear part (kernel ridge, closed form)
            out = out + np.exp(-((m['k_z'] - z) ** 2).sum(1) / (2 * m['k_s'] ** 2)) @ m['k_a']
        return (out @ m['y_pc'] + m['y_mean']).reshape(-1, 3)

    def solve(self, target, gain=1.0):
        """controls by weighted ridge, remainder as a smooth residual warp"""
        d = target * gain
        sd = self.m['lm_sd'][:, None] if self.m is not None else np.full((len(self.lm), 1), .0012)
        Bm = (self.basis / sd).reshape(len(self.keys), -1).T
        # the placement and size of the whole head carry no identity: let them float
        N = self.lm - self.lm.mean(0)
        G = np.stack([np.broadcast_to(v, N.shape) / sd for v in np.eye(3)] + [N / sd]).reshape(4, -1).T
        M = np.c_[Bm, G]
        prior = np.r_[np.full(len(self.keys), 468 * 3 / 468 / .45 ** 2), np.full(4, 1e-9)] * self.prior
        y = (d / sd).ravel()
        x = np.linalg.solve(M.T @ M + np.diag(prior), M.T @ y)
        for _ in range(12):                                       # simple active set for the slider limits
            w = x[:len(self.keys)]
            bad = np.abs(w) > 1
            if not bad.any():
                break
            fixed = np.clip(w, -1, 1)
            free = np.r_[~bad, np.ones(4, bool)]
            y2 = y - Bm[:, bad] @ fixed[bad]
            xf = np.linalg.solve(M[:, free].T @ M[:, free] + np.diag(prior[free]), M[:, free].T @ y2)
            x = np.zeros(len(free))
            x[free] = xf
            x[:len(self.keys)][bad] = fixed[bad]
        w = np.clip(x[:len(self.keys)], -1, 1)
        rest = d - np.tensordot(w, self.basis, 1) - (np.stack([np.broadcast_to(v, N.shape) for v in np.eye(3)] + [N]).transpose(1, 2, 0) @ x[-4:])
        lam = np.where(self.rad > .1, 3., np.where(self.rad > .05, 2., 4.)) * self.res_lam
        R = np.linalg.solve(self.A.T @ self.A + np.diag(lam), self.A.T @ rest)
        R *= np.minimum(1, .006 / (np.linalg.norm(self.A @ R, axis=1).max() + 1e-9))   # never more than 6 mm
        return w, R, np.tensordot(w, self.basis, 1) + self.A @ R
    prior, res_lam = 1, 0.005

    # ------------------------------------------------------------ everything
    def analyse(self, bgr, fov=None, gain=GAIN):
        det = detect_steady(bgr)
        if det is None:
            raise ValueError('No face was found. Use a clear, front-facing photograph.')
        warn, pose = [], euler(det['M'])
        fw = float(np.linalg.norm(det['xyz'][234, :2] - det['xyz'][454, :2]))
        if fw < 90:
            raise ValueError('The face is too small. Use a photograph where the face is at least 90 pixels wide.')
        if abs(pose['yaw']) > 35 or abs(pose['pitch']) > 30:
            raise ValueError('The head is turned too far. Use a near-frontal photograph.')
        if det['faces'] > 1:
            warn.append('More than one face was found; the largest is used.')
        if abs(pose['yaw']) > 15:
            warn.append('The head is turned; side-to-side measurements are less certain.')
        sh = det['shapes']
        if max(sh.get('mouthSmileLeft', 0), sh.get('mouthSmileRight', 0)) > .45:
            warn.append('The person is smiling; mouth and cheeks are corrected for it but less certain.')
        if sh.get('jawOpen', 0) > .25:
            warn.append('The mouth is open; lip and chin measurements are less certain.')
        f0 = fov or 40.
        x = shape_features(det, bgr.shape, f0, self.m['ref'])
        z = (x - self.m['x_mean']) @ self.m['x_pc'].T / self.m['x_sd']
        unusual = float(np.mean(np.abs(z) > 3))
        if unusual > .08:
            warn.append('This face or photograph is unlike those the fit was calibrated on; treat the result with caution.')
        target = self.predict_shape(x)
        alt = [self.predict_shape(shape_features(det, bgr.shape, f, self.m['ref'])) for f in ((f0 * .95, f0 * 1.05) if fov else (26., 60.))]
        w, R, got = self.solve(target, gain)
        goal_m, got_m = measure(self.lm + target), measure(self.lm + got)
        alt_m = [measure(self.lm + a) for a in alt]
        rows = []
        for k in self.neutral:
            c = self.info['measures'][k]
            lens = max(abs(a[k] - goal_m[k]) for a in alt_m)
            ok = 'good' if c['r2'] >= .7 else 'fair' if c['r2'] >= .45 else 'not reliable'
            rows.append(dict(name=k, label=LAB[k], photo=round(goal_m[k], 4), avatar=round(got_m[k], 4), neutral=round(self.neutral[k], 4), sd=round(float(np.hypot(c['sd'], lens)), 4), reliability=ok,
                             matched=bool(abs(goal_m[k] - got_m[k]) <= max(c['sd'], .5 * abs(goal_m[k] - self.neutral[k])))))
        P = frontalize(det, bgr.shape, f0)
        pairs = [(33, 263), (61, 291), (234, 454), (172, 397), (105, 334), (129, 358)]
        asym = float(np.mean([abs(P[a, 1] - P[b, 1]) for a, b in pairs]) / np.linalg.norm(P[234, :2] - P[454, :2]))
        o = observe(bgr, det['xyz'])
        mat, seen = self.materials(o)
        hair = self.hair(o)
        cannot = ['back and sides of the head', 'nose and chin depth (estimated from typical faces only)', 'exact hair volume and density', 'ear shape', 'whether lip colour is natural or lipstick', 'eyelash length']
        if not seen['skinReliable']:
            cannot.append('exact skin tone (uneven light)')
        if o['irisPx'] < 6:
            cannot.append('iris colour (the eyes are too small in the photograph)')
        if o.get('hairCut'):
            cannot.append('full hair length (hair leaves the picture)')
        return dict(identity=dict(weights={k: round(float(v), 4) for k, v in zip(self.keys, w)}, residual=np.round(R.ravel(), 7).tolist()), materials=mat, hair=hair, colours=seen, proportions=rows, warnings=warn, pose=pose, fov=f0,
                    fovSource='photo metadata' if fov else 'assumed', cannotEstimate=cannot, asymmetry=dict(value=round(asym, 4), note='reported only; posture and lens cause it too'), unusual=round(unusual, 3), marks=len(o['marks']))

    def materials(self, o):
        fx = colour_features(o)
        c = {}
        for k, v in fx.items():
            W = self.m['col_' + k]
            c[k] = np.exp(np.clip(v @ W, np.log(.002), np.log(.9)))
        # iris: too small in most photographs to calibrate, so the visible colour is compared with the eye white, or not used at all
        self_iris = o['iris'] is not None and o['white'] is not None and o['irisPx'] >= 6
        c['iris'] = np.clip(o['iris'] / np.maximum(o['white'], .02) * .55 * .7, .01, .4) if self_iris else np.array([.07, .035, .018])
        # stay inside plausible human skin: brightness is kept, chroma is limited to the range seen across real skin tones
        s = c['skin']
        s = np.clip(s, .015, .85)
        s[1] = np.clip(s[1], s[0] * .40, s[0] * .80)
        s[2] = np.clip(s[2], s[0] * .20, s[0] * .70)
        warm = (s[0] - s[2]) / s[0]
        lips = np.clip(c['lips'], .01, .8)
        ratio = lips / s
        coloured = ratio[1] / ratio[0] < .42 or ratio[0] < .5
        hair = np.clip(c['hair'], .003, .8)
        lum = float(s @ [.2126, .7152, .0722])
        mat = dict(skin=s, flush=.35, freckles=0., lips=lips, iris=np.clip(c['iris'], .008, .5), brow=np.clip(c['brow'], .004, .4), lash=np.minimum(hair * .5, .03), blush=0.)
        if 'col_beard' in self.m and self.info.get('beardR2', 0) > .35:
            b_ = o['beard']
            mat['beard'] = round(float(np.clip(np.r_[b_, b_[:7] ** 2, b_[6] * b_[4]] @ self.m['col_beard'], 0, 1)), 2)
        mat = {k: (np.round(v, 4).tolist() if isinstance(v, np.ndarray) else v) for k, v in mat.items()}
        rel = o['skinUneven'] < .28
        return mat, dict(skin=srgb_hex(s), lips=srgb_hex(lips), iris=srgb_hex(c['iris']), brow=srgb_hex(c['brow']), hair=srgb_hex(hair), skinReliable=bool(rel), depth='deep' if lum < .12 else 'medium' if lum < .33 else 'light',
                         undertone='warm' if warm > .66 else 'cool' if warm < .5 else 'neutral', makeup='lips look coloured (lipstick possible)' if coloured else 'no strong lip colour seen',
                         sd={k: round(v, 3) for k, v in self.info['colourSd'].items()})

    def hair(self, o):
        if not o['hairVisible']:
            b = np.clip(np.exp(colour_features(o)['brow'] @ self.m['col_brow']), .004, .4) * 2      # brows are visible: the best available guess at the colour
            return dict(visible=False, style=None, confidence=0, certainty='guess', alternatives=[], fine={}, root=np.round(b * .75, 4).tolist(), color=np.round(b, 4).tolist(), highlight=np.round(np.clip(b * 2, 0, .9), 4).tolist(), highlightAmount=.15,
                        note='No hair could be seen. Choose a style. The colour is guessed from the brows.')
        m, info = self.m, self.info
        z = hair_vector(m, o)
        s = (z @ m['h_W'] + m['h_b']) * float(m['h_T'])                # temperature fitted on validation people: a stated 70% is right about 70% of the time
        p = np.exp(s - s.max())
        p /= p.sum()
        far = float(np.sqrt(np.mean(np.minimum(np.abs(z), 6) ** 2)))   # unlike anything calibrated on: trust it less
        mix = float(np.clip((far - 1.35) * .8, 0, .6))
        p = np.minimum((1 - mix) * p + mix / len(p), .9)
        order = np.argsort(-p)
        zr = np.r_[z, 1]
        attr = {k: float(zr @ m['a_' + k]) for k in info['hairAttr']}
        use = {k: v >= .35 for k, v in info['hairAttr'].items()}
        conf = float(p[order[0]])
        col = np.clip(np.exp(colour_features(o)['hair'] @ m['col_hair']), .003, .8)
        ratio = lambda a, lo, hi: np.clip(a / o['hair'], lo, hi) if a is not None else np.ones(3)  # noqa: E731
        root = col * np.clip(ratio(o['hairRoot'], .4, 1.4), .4, 1.2)
        high = np.clip(col * ratio(o['hairHigh'], 1.1, 3.5), 0, .9)
        ends = o.get('hairEnds')
        fine = {}
        for k, lo, hi in (('part', -1, 1), ('volumeScale', .65, 1.6), ('lengthScale', .88, 1.12)):
            if use.get(k):
                fine[k] = round(float(np.clip(attr[k], lo, hi)), 2)
        return dict(visible=True, style=info['styles'][order[0]], confidence=round(conf, 2), certainty='likely' if conf >= .7 else 'uncertain' if conf >= .4 else 'guess', fine=fine, notMeasured=[k for k, v in use.items() if not v], alternatives=[dict(style=info['styles'][i], p=round(float(p[i]), 2)) for i in order[1:4]],
                    root=np.round(root, 4).tolist(), color=np.round(col, 4).tolist(), highlight=np.round(high, 4).tolist(), highlightAmount=round(float(np.clip((o['hairSpread'] - .35) * .9, .05, .6)), 2),
                    endsLighter=bool(ends is not None and ends.mean() > 1.5 * o['hair'].mean()), lengthBelowChin=round(o['hairBottom'], 2), note='Closest library style. Exact hair cannot be reconstructed from one photograph.')
