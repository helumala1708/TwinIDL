"""Colour and hair observations from a photograph. Raw observations only: calibration happens in person_fit.py. Local, in memory."""
import os

import cv2
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_seg = None
IRIS = ((468, 469, 470, 471, 472), (473, 474, 475, 476, 477))
LIPS_OUT = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185]
LIPS_IN = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191]
EYE_L, EYE_R = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246], [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466]
BROW_L, BROW_R = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46], [300, 293, 334, 296, 336, 285, 295, 282, 283, 276]
OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]


def lin(a):
    a = np.asarray(a, np.float32) / 255
    return np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)


def srgb_hex(c):
    c = np.clip(c, 0, 1)
    s = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
    return '#%02x%02x%02x' % tuple(int(round(float(v) * 255)) for v in s)


def segment(bgr):
    """category map: 0 background 1 hair 2 body skin 3 face skin 4 clothes 5 other"""
    global _seg
    import mediapipe as mp
    if _seg is None:
        from mediapipe.tasks.python import BaseOptions, vision
        _seg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(
            base_options=BaseOptions(model_asset_buffer=open(os.path.join(ROOT, 'models', 'selfie_multiclass.tflite'), 'rb').read()), output_category_mask=True, output_confidence_masks=False))
    r = _seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))))
    return np.squeeze(r.category_mask.numpy_view()).astype(np.uint8).copy()


def segment_face(bgr, P, fw):
    """The segmenter sees only 256 x 256 pixels, so a small face loses its hair. Two face-centred crops are tried and the hair labels
    joined; outside them the whole-image labels are used. Edges are padded with blur, not black."""
    h, w = bgr.shape[:2]
    out = segment(bgr)
    c = P[:468, :2].mean(0) + [0, .05 * fw]
    for k in (2.0, 1.35):
        r = int(k * fw)
        x0, y0 = int(c[0] - r), int(c[1] - r)
        pad = max(0, -x0, -y0, x0 + 2 * r - w, y0 + 2 * r - h)
        im = cv2.copyMakeBorder(bgr, pad, pad, pad, pad, cv2.BORDER_REPLICATE) if pad else bgr
        s = segment(im[y0 + pad:y0 + pad + 2 * r, x0 + pad:x0 + pad + 2 * r])
        full = np.zeros((h + 2 * pad, w + 2 * pad), np.uint8)
        full[y0 + pad:y0 + pad + 2 * r, x0 + pad:x0 + pad + 2 * r] = s
        s = full[pad:pad + h, pad:pad + w]
        out[(s == 1) & (out != 4)] = 1
        out[(s == 3) & (out == 0)] = 3
    return out


def poly(shape, P, ids):
    m = np.zeros(shape[:2], np.uint8)
    cv2.fillPoly(m, [P[ids, :2].round().astype(np.int32)], 1)
    return m.astype(bool)


def robust(px, lo=25, hi=85):
    """median colour of the mid-luminance pixels: ignores highlights and deep shadow"""
    if len(px) < 12:
        return None
    L = px @ [.2126, .7152, .0722]
    a, b = np.percentile(L, [lo, hi])
    k = (L >= a) & (L <= b)
    return np.median(px[k], 0)


def hair_grid(bgr, hair_m, seg, o, ex, fw, nx=26, ny=34):
    """What the hair looks like, where: the head is cut out in its own frame (upright, one size) and described on a grid by hair
    coverage, strand direction and fine texture."""
    k = 8
    W, H = nx * k, ny * k
    u = fw * 2.6 / W                                           # photograph pixels per patch pixel: 2.6 face widths across, 3.4 high
    ey = np.array([-ex[1], ex[0]])
    org = o - ex * fw * 1.3 - ey * fw * 1.15
    A = np.array([[ex[0] * u, ey[0] * u, org[0]], [ex[1] * u, ey[1] * u, org[1]]])
    fl = cv2.WARP_INVERSE_MAP | cv2.INTER_LINEAR
    m = cv2.warpAffine(hair_m.astype(np.float32), A, (W, H), flags=fl)
    cl = cv2.warpAffine((seg == 4).astype(np.float32), A, (W, H), flags=fl)
    g = cv2.warpAffine(cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32), A, (W, H), flags=fl, borderMode=cv2.BORDER_REPLICATE)
    n = np.log(g + 4) - cv2.GaussianBlur(np.log(g + 4), (0, 0), 6)
    gx, gy = cv2.Sobel(n, cv2.CV_32F, 1, 0), cv2.Sobel(n, cv2.CV_32F, 0, 1)
    e = cv2.GaussianBlur(m * (gx * gx + gy * gy), (0, 0), 3) + 1e-4
    c2, s2 = cv2.GaussianBlur(m * (gx * gx - gy * gy), (0, 0), 3) / e, cv2.GaussianBlur(m * 2 * gx * gy, (0, 0), 3) / e
    ch = [m, cl, m * c2, m * s2, m * np.sqrt(c2 * c2 + s2 * s2), m * np.sqrt(e)]
    return np.stack([cv2.resize(c, (nx, ny), interpolation=cv2.INTER_AREA) for c in ch]).astype(np.float32).ravel()


def observe(bgr, P, seg=None):
    """Raw linear-light observations plus hair-shape features in face units."""
    h, w = bgr.shape[:2]
    rgb = lin(bgr[..., ::-1])
    fw = float(np.linalg.norm(P[234, :2] - P[454, :2]))
    seg = segment_face(bgr, P, fw) if seg is None else seg
    oval, mouth, brows = poly(bgr.shape, P, OVAL), poly(bgr.shape, P, LIPS_OUT), poly(bgr.shape, P, BROW_L) | poly(bgr.shape, P, BROW_R)
    eyes = poly(bgr.shape, P, EYE_L) | poly(bgr.shape, P, EYE_R)
    k = np.ones((max(3, int(fw * .05)) | 1,) * 2, np.uint8)
    block = cv2.dilate((mouth | brows | eyes).astype(np.uint8), k).astype(bool)
    skin_m = cv2.erode((oval & (seg == 3)).astype(np.uint8), k).astype(bool) & ~block
    skin = robust(rgb[skin_m])
    quad = [robust(rgb[poly(bgr.shape, P, q) & skin_m], 10, 90) for q in ([50, 101, 36, 205, 187, 123], [280, 330, 266, 425, 411, 352], [151, 108, 69, 104, 9], [151, 337, 299, 333, 9])]
    quad = [q for q in quad if q is not None]
    uneven = float(np.std([np.log(q.mean() + 1e-4) for q in quad])) if len(quad) > 1 else 1.
    lips = robust(rgb[cv2.erode((mouth & ~poly(bgr.shape, P, LIPS_IN)).astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)], 20, 80)
    irises, whites = [], []
    for (c, *ring), ids in zip(IRIS, (EYE_L, EYE_R)):
        r = float(np.mean([np.linalg.norm(P[q, :2] - P[c, :2]) for q in ring]))
        yy, xx = np.mgrid[:h, :w]
        d = np.hypot(xx - P[c, 0], yy - P[c, 1])
        open_ = poly(bgr.shape, P, ids)
        irises.append(rgb[open_ & (d < r * .88) & (d > r * .42)])
        whites.append(rgb[open_ & (d > r * 1.2)])
    iris_px, white_px = np.concatenate(irises), np.concatenate(whites)
    iris, iris_r = robust(iris_px, 15, 70), r
    white = robust(white_px, 55, 95)
    brow_px = rgb[brows]
    brow = robust(brow_px, 2, 30)
    # ---- beard area against the cheeks: how dark, and how fine-textured
    def patch_(i, k=.035):
        r_, x_, y_ = max(2, int(fw * k)), int(P[i, 0]), int(P[i, 1])
        q_ = rgb[max(0, y_ - r_):y_ + r_, max(0, x_ - r_):x_ + r_].reshape(-1, 3)
        return (np.log(q_.mean(0) + .004), float(np.log(q_.mean(1) + .004).std())) if len(q_) else (np.zeros(3), 0.)
    jaw_, chk_ = [patch_(i) for i in (136, 365, 148, 377, 152, 199)], [patch_(i) for i in (50, 280, 101, 330)]
    d_ = np.mean([a for a, _ in jaw_], 0) - np.mean([a for a, _ in chk_], 0)
    beard = np.r_[d_, d_[0] - d_[2], np.mean([b for _, b in jaw_]), np.mean([b for _, b in chk_]), np.abs(d_).mean(), 1]
    # ---- hair, in a face frame: origin between the eyes, x along the eye line, unit = face width
    e0, e1 = P[[33, 133], :2].mean(0), P[[263, 362], :2].mean(0)
    o = (e0 + e1) / 2
    ex = (e1 - e0) / np.linalg.norm(e1 - e0)
    ey = np.array([-ex[1], ex[0]])
    hair_m = seg == 1
    yy, xx = np.nonzero(hair_m)
    out = dict(skin=skin, skinUneven=uneven, lips=lips, iris=iris, irisPx=iris_r, white=white, brow=brow, hairPixels=int(len(yy)), faceWidth=fw)
    out['beard'] = beard
    f, vis = np.zeros(32), False
    chin = float((P[152, :2] - o) @ ey / fw)
    top = float((P[10, :2] - o) @ ey / fw)
    if len(yy) > .02 * fw * fw:
        vis = True
        q = np.stack([xx, yy], 1) - o
        x, y = q @ ex / fw, q @ ey / fw
        body = np.stack(np.nonzero(~((seg == 0) | (seg == 1)))[::-1], 1)
        f[0] = np.percentile(y, 99) - chin                                   # lowest hair relative to the chin
        f[1] = top - np.percentile(y, 1)                                     # height above the forehead
        for i, (a, b) in enumerate(((top - .3, top), (top, 0), (0, chin * .5), (chin * .5, chin), (chin, chin + .25), (chin + .25, chin + .6), (chin + .6, chin + 1.1))):
            s = (y > a) & (y < b)
            f[2 + i] = np.percentile(np.abs(x[s]), 96) if s.sum() > 20 else 0   # width per band
            f[9 + i] = min(s.sum() / (fw * fw * (b - a)), 3)                     # area per band
        fore = (np.abs(x) < .28) & (y > top + .03) & (y < -.08)
        f[16] = fore.sum() / (fw * fw * .56 * max(-.08 - top - .03, .05))      # hair over the forehead (fringe)
        f[17] = float(((np.abs(x) < .1) & (y > top - .05) & (y < -.05)).sum() / (fw * fw * .04))
        # texture: boundary roughness and strand orientation
        m8 = hair_m.astype(np.uint8)
        cs, _ = cv2.findContours(m8, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        c = max(cs, key=cv2.contourArea)
        f[18] = cv2.arcLength(c, True) / (2 * np.sqrt(np.pi * max(cv2.contourArea(c), 1)))
        hull = cv2.contourArea(cv2.convexHull(c))
        f[19] = cv2.contourArea(c) / max(hull, 1)
        sc = 220 / fw
        g = cv2.resize(cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY), None, fx=sc, fy=sc, interpolation=cv2.INTER_AREA if sc < 1 else cv2.INTER_LINEAR).astype(np.float32)
        ms = cv2.erode(cv2.resize(m8, g.shape[::-1], interpolation=cv2.INTER_NEAREST), np.ones((9, 9))).astype(bool)
        loc = cv2.GaussianBlur(g, (0, 0), 8) + 4
        n_ = g / loc
        gx, gy = cv2.Sobel(n_, cv2.CV_32F, 1, 0), cv2.Sobel(n_, cv2.CV_32F, 0, 1)
        for i, sg in enumerate((3, 7)):
            jxx, jyy, jxy = (cv2.GaussianBlur(v, (0, 0), sg) for v in (gx * gx, gy * gy, gx * gy))
            coh = np.sqrt((jxx - jyy) ** 2 + 4 * jxy ** 2) / (jxx + jyy + 1e-5)
            th = .5 * np.arctan2(2 * jxy, jxx - jyy)
            if ms.sum() > 200:
                f[20 + i] = coh[ms].mean()
                f[22 + i] = np.abs(np.mean(np.exp(2j * th[ms])))
                f[24 + i] = np.cos(2 * th[ms]).mean()
        if ms.sum() > 200:
            f[26] = n_[ms].std()
            f[27] = np.abs(cv2.Laplacian(n_, cv2.CV_32F)[ms]).mean()
            ring = cv2.dilate(m8, np.ones((5, 5), np.uint8)) - m8
            f[28] = ring.sum() / (np.sqrt(m8.sum()) + 1)
        up, lo_ = y < top + .02, y > chin * .6
        px = rgb[hair_m]
        out['hair'] = robust(px, 10, 80)
        out['hairRoot'] = robust(px[up], 10, 80) if up.sum() > 60 else None
        out['hairEnds'] = robust(px[lo_], 10, 80) if lo_.sum() > 60 else None
        L = px @ np.array([.2126, .7152, .0722], np.float32)
        s = (L >= np.percentile(L, 88)) & (L <= np.percentile(L, 98))
        out['hairHigh'] = np.median(px[s], 0)
        out['hairSpread'] = float(np.std(np.log(L + .004)))
        cut = float(yy.max() / h) > .985
        out['hairCut'] = cut
        out['hairBottom'], out['hairTop'] = float(f[0]), float(f[1])
    out['hairFeatures'], out['hairVisible'], out['hairGrid'] = f, vis, hair_grid(bgr, hair_m, seg, o, ex, fw)
    # ---- marks: small dark blobs on the cheeks, and redness patterns. Detection only, never anatomy.
    g = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)[..., 0]
    s = max(1., fw / 160)
    dog = cv2.GaussianBlur(g, (0, 0), 2.2 * s) - cv2.GaussianBlur(g, (0, 0), 1.0 * s)
    n_, _, st, ce = cv2.connectedComponentsWithStats(((dog > 5.5) & skin_m).astype(np.uint8))
    out['marks'] = [dict(x=round(float(c[0]), 1), y=round(float(c[1]), 1)) for a, c in zip(st[1:, 4], ce[1:]) if 2 * s * s < a < 40 * s * s][:60]
    return out
