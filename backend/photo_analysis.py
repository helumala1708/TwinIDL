"""Local photograph analysis: landmarks, pose/perspective-corrected proportions, skin tone and per-measurement uncertainty.

Everything stays in memory. Nothing is written to disk and nothing is sent anywhere.
"""
import os

import cv2
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL = os.path.join(ROOT, 'models', 'face_landmarker.task')
_landmarker = None


def _get():
    global _landmarker
    if _landmarker is None:
        from mediapipe.tasks.python import BaseOptions, vision
        _landmarker = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
            base_options=BaseOptions(model_asset_buffer=open(MODEL, 'rb').read()), num_faces=2,
            output_facial_transformation_matrixes=True, output_face_blendshapes=True))
    return _landmarker


def detect(bgr):
    """-> {xyz: 478x3 in pixels (z in the same scale as x), M: 4x4 head pose, shapes: blendshapes, faces: count} or None"""
    import mediapipe as mp
    rgb = np.ascontiguousarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
    r = _get().detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
    if not r.face_landmarks:
        return None
    h, w = bgr.shape[:2]
    size = [max(p.x for p in f) - min(p.x for p in f) for f in r.face_landmarks]
    k = int(np.argmax(size))
    return dict(xyz=np.array([[p.x * w, p.y * h, p.z * w] for p in r.face_landmarks[k]]), M=np.array(r.facial_transformation_matrixes[k]),
                shapes={b.category_name: float(b.score) for b in r.face_blendshapes[k]}, faces=len(r.face_landmarks))


_mirror = None


def detect_steady(bgr):
    """detection averaged over small rotations, sizes and the mirror image (all mapped back), which removes most of the detector's jitter.
    Adds 'jitter': the spread between the copies, in face widths, per landmark."""
    global _mirror
    import json
    if _mirror is None:
        _mirror = np.array(json.load(open(os.path.join(ROOT, 'assets', 'neutral', 'landmark-mirror.json'))))
    d0 = detect(bgr)
    if d0 is None:
        return None
    h, w = bgr.shape[:2]
    c = tuple(float(v) for v in (d0['xyz'][:, :2].min(0) + d0['xyz'][:, :2].max(0)) / 2)
    P, S = [d0['xyz']], [d0['shapes']]
    for ang, sc, gain, flip in ((-5, 1, 1, 0), (5, .92, 1.15, 0), (0, 1.08, .88, 0), (0, 1, 1, 1), (4, .95, 1, 1), (-4, 1.04, 1, 1)):
        A = cv2.getRotationMatrix2D(c, ang, sc)
        im = cv2.convertScaleAbs(cv2.warpAffine(bgr, A, (w, h), borderMode=cv2.BORDER_REPLICATE), alpha=gain)
        d = detect(im[:, ::-1] if flip else im)
        if d is None:
            continue
        q = d['xyz'].copy()
        sh = d['shapes']
        if flip:
            q = q[_mirror]
            q[:, 0] = w - q[:, 0]
            sh = {k.replace('Left', '@').replace('Right', 'Left').replace('@', 'Right'): v for k, v in sh.items()}
        B = cv2.invertAffineTransform(A)
        q[:, :2] = q[:, :2] @ B[:, :2].T + B[:, 2]
        q[:, 2] /= sc
        P.append(q)
        S.append(sh)
    P = np.array(P)
    fw = np.linalg.norm(P[0][234] - P[0][454])
    return dict(d0, xyz=P.mean(0), shapes={k: float(np.mean([s[k] for s in S])) for k in d0['shapes']}, jitter=(np.linalg.norm(P.std(0)[:, :2], axis=1) / fw))


def euler(M):
    """yaw, pitch, roll in degrees from the detector's head pose"""
    R = M[:3, :3] / np.linalg.norm(M[:3, :3], axis=0)
    return dict(yaw=float(np.degrees(np.arctan2(R[0, 2], R[2, 2]))), pitch=float(np.degrees(np.arcsin(np.clip(-R[1, 2], -1, 1)))),
                roll=float(np.degrees(np.arctan2(R[1, 0], R[1, 1]))))


def frontalize(det, shape, fov_deg):
    """Undo perspective (assumed field of view) and head rotation. Returns 478x3: x right, y up, z forward, head-centred.

    The detector's z is relative depth in x units under weak perspective; with the head distance implied by its pose solution,
    each point is pushed to its true depth, which removes the 'near parts look bigger' distortion before rotating upright.
    """
    h, w = shape[:2]
    P = det['xyz'].copy()
    f = max(h, w) / 2 / np.tan(np.radians(fov_deg) / 2)
    c = np.array([w / 2, h / 2])
    face_px = np.linalg.norm(P[234] - P[454])          # cheek to cheek, including depth
    Z0 = f * 1.0 / face_px                             # distance in face widths
    z = (P[:, 2] - P[:, 2].mean()) / face_px           # detector: smaller z = nearer
    Zi = Z0 + z
    X = (P[:, 0] - c[0]) / f * Zi
    Y = -(P[:, 1] - c[1]) / f * Zi
    Q = np.stack([X, Y, -z], 1)
    Q -= Q.mean(0)
    # upright axes taken from the landmarks themselves: the lateral axis from symmetric pairs, the vertical from the midline
    pairs = [(33, 263), (133, 362), (61, 291), (234, 454), (172, 397), (70, 300), (98, 327), (50, 280)]
    ex = np.mean([(Q[b] - Q[a]) / np.linalg.norm(Q[b] - Q[a]) for a, b in pairs], 0)
    ex /= np.linalg.norm(ex)
    # Pitch is not observable from the midline alone (a sloping face looks pitched), so it comes from the pose solution.
    R = det['M'][:3, :3] / np.linalg.norm(det['M'][:3, :3], axis=0)
    ey = R[:, 1] - ex * (R[:, 1] @ ex)
    ey /= np.linalg.norm(ey)
    return Q @ np.stack([ex, ey, np.cross(ex, ey)], 1)


L, RR = 0, 1
EYE = dict(outer=(33, 263), inner=(133, 362), top=(159, 386), bottom=(145, 374), top2=(158, 385), bottom2=(153, 380), top3=(160, 387), bottom3=(144, 373))
BROW = dict(inner=(107, 336), outer=(70, 300), mid=(105, 334), low_mid=(52, 282), up_mid=(105, 334), low_in=(55, 285))


def measure(P):
    """Scale-free measurements from frontal 3D points. Only x and y are used except where the name ends in _depth."""
    d = lambda a, b: float(np.hypot(*(P[a, :2] - P[b, :2])))  # noqa: E731
    dy = lambda a, b: float(P[a, 1] - P[b, 1])  # noqa: E731
    both = lambda f: (f(0) + f(1)) / 2  # noqa: E731
    W = d(234, 454)
    H = d(10, 152)
    eye_w = both(lambda s: d(EYE['outer'][s], EYE['inner'][s]))
    eye_h = both(lambda s: np.mean([d(EYE['top' + k][s], EYE['bottom' + k][s]) for k in ('', '2', '3')]))
    eye_y = float(np.mean([P[i, 1] for i in (33, 133, 263, 362)]))
    tilt = both(lambda s: np.arctan2(dy(EYE['outer'][s], EYE['inner'][s]), abs(P[EYE['outer'][s], 0] - P[EYE['inner'][s], 0])))
    brow_mid_y = both(lambda s: np.mean([P[i, 1] for i in ((46, 53, 52, 65, 55, 70, 63, 105, 66, 107) if s == 0 else (276, 283, 282, 295, 285, 300, 293, 334, 296, 336))]))
    brow_ang = both(lambda s: np.arctan2(dy(BROW['outer'][s], BROW['inner'][s]), abs(P[BROW['outer'][s], 0] - P[BROW['inner'][s], 0])))
    arch = both(lambda s: P[BROW['mid'][s], 1] - (P[BROW['inner'][s], 1] + P[BROW['outer'][s], 1]) / 2)
    thick = both(lambda s: np.mean([d(a, b) for a, b in (((105, 52), (66, 65), (63, 53)) if s == 0 else ((334, 282), (296, 295), (293, 283)))]))
    return dict(
        face_width=W / H,
        jaw_width=d(172, 397) / W,
        lower_jaw_width=d(150, 379) / W,
        chin_width=d(148, 377) / W,
        chin_height=dy(17, 152) / H,
        lower_face=dy(2, 152) / H,
        cheek_width=d(123, 352) / W,
        mid_cheek=d(207, 427) / W,
        eye_width=eye_w / W,
        eye_aspect=eye_h / eye_w,
        eye_spacing=d(133, 362) / W,
        eye_tilt=float(tilt),
        eye_position=(eye_y - P[152, 1]) / H,
        nose_width=d(129, 358) / W,
        nose_length=dy(168, 2) / H,
        nose_bridge=d(193, 417) / W,
        mouth_width=d(61, 291) / W,
        mouth_position=((P[13, 1] + P[14, 1]) / 2 - P[152, 1]) / H,
        mouth_corners=float((P[61, 1] + P[291, 1]) / 2 - (P[13, 1] + P[14, 1]) / 2) / W,
        upper_lip=dy(0, 13) / W,
        lower_lip=dy(14, 17) / W,
        brow_height=(brow_mid_y - eye_y) / H,
        brow_angle=float(brow_ang),
        brow_arch=float(arch) / W,
        brow_thickness=thick / W,
        nose_projection_depth=float(P[1, 2] - (P[129, 2] + P[358, 2]) / 2) / W,
        chin_prominence_depth=float(P[152, 2] - P[2, 2]) / W,
    )


# Angles and small signed offsets are compared by difference; everything else by ratio.
ADDITIVE = {'eye_tilt', 'brow_angle', 'brow_arch', 'mouth_corners', 'nose_projection_depth', 'chin_prominence_depth'}
LABELS = dict(
    face_width='Face width to length', jaw_width='Jaw width', lower_jaw_width='Lower jaw width', chin_width='Chin width', chin_height='Chin height', lower_face='Lower face length',
    cheek_width='Cheekbone width', mid_cheek='Cheek fullness', eye_width='Eye width', eye_aspect='Eye openness', eye_spacing='Eye spacing', eye_tilt='Eye tilt',
    eye_position='Eye position', nose_width='Nose width', nose_length='Nose length', nose_bridge='Nose bridge width', mouth_width='Mouth width',
    mouth_position='Mouth position', mouth_corners='Mouth corners', upper_lip='Upper lip', lower_lip='Lower lip', brow_height='Brow position', brow_angle='Brow angle',
    brow_arch='Brow arch', brow_thickness='Brow thickness', nose_projection_depth='Nose projection', chin_prominence_depth='Chin prominence')


def deviation(m, ref):
    return {k: (m[k] - ref[k]) if k in ADDITIVE else float(np.log(max(m[k], 1e-4) / max(ref[k], 1e-4))) for k in m}


def skin_tone(bgr, P):
    """Median of cheek and forehead patches in linear light. Illumination colour is unknown, so this is an estimate."""
    h, w = bgr.shape[:2]
    r = max(2, int(0.035 * np.linalg.norm(P[234, :2] - P[454, :2])))
    patches = []
    for i in (50, 280, 151, 101, 330, 205, 425):
        x, y = P[i, :2].astype(int)
        if r <= x < w - r and r <= y < h - r:
            patches.append(np.median(bgr[y - r:y + r, x - r:x + r].reshape(-1, 3), 0)[::-1])
    if len(patches) < 3:
        return None
    a = np.array(patches) / 255
    lin = np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)
    lum = lin @ [.2126, .7152, .0722]
    keep = np.abs(np.log(lum / np.median(lum))) < .35      # drop shadow and highlight patches
    med = np.median(lin[keep] if keep.sum() >= 3 else lin, 0)
    s = np.where(med <= .0031308, med * 12.92, 1.055 * med ** (1 / 2.4) - .055)
    spread = float(np.std(np.log(lum)))
    return dict(hex='#%02x%02x%02x' % tuple(int(round(float(v) * 255)) for v in s), linear=med.tolist(), unevenness=round(spread, 3), reliable=spread < .25)


def decode(data):
    if len(data) > 25_000_000:
        raise ValueError('The photograph is larger than 25 MB.')
    from PIL import Image, ImageOps
    import io
    Image.MAX_IMAGE_PIXELS = 60_000_000
    im = Image.open(io.BytesIO(data))
    if im.format not in ('JPEG', 'PNG', 'WEBP'):
        raise ValueError('Please use a JPEG, PNG or WebP photograph.')
    f35 = im.getexif().get_ifd(0x8769).get(0xA405)   # 35 mm equivalent focal length; all other metadata is dropped
    im = ImageOps.exif_transpose(im).convert('RGB')
    im.thumbnail((1280, 1280))
    fov = float(np.degrees(2 * np.arctan(18 / f35))) if f35 and 8 <= f35 <= 300 else None
    return cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2BGR), fov


def analyse(bgr, fov=None):
    det = detect(bgr)
    if det is None:
        raise ValueError('No face was found. Use a clear, front-facing photograph.')
    pose, warn = euler(det['M']), []
    face_px = float(np.linalg.norm(det['xyz'][234, :2] - det['xyz'][454, :2]))
    if det['faces'] > 1:
        warn.append('More than one face was found; the largest is used.')
    if face_px < 90:
        raise ValueError('The face is too small. Use a photograph where the face is at least 90 pixels wide.')
    if abs(pose['yaw']) > 35 or abs(pose['pitch']) > 30:
        raise ValueError('The head is turned too far. Use a near-frontal photograph.')
    if abs(pose['yaw']) > 15:
        warn.append('The head is turned %.0f degrees; side-to-side measurements are less certain.' % abs(pose['yaw']))
    x0, y0 = np.maximum(det['xyz'][:, :2].min(0).astype(int), 0)
    x1, y1 = det['xyz'][:, :2].max(0).astype(int)
    sharp = float(cv2.Laplacian(cv2.resize(cv2.cvtColor(bgr[y0:y1, x0:x1], cv2.COLOR_BGR2GRAY), (256, 256)), cv2.CV_64F).var())
    if sharp < 15:
        warn.append('The face looks blurred.')
    sh = det['shapes']
    g = lambda *k: max(sh.get(x, 0) for x in k)  # noqa: E731
    expr = dict(smile=g('mouthSmileLeft', 'mouthSmileRight'), jawOpen=g('jawOpen'), blink=g('eyeBlinkLeft', 'eyeBlinkRight'), squint=g('eyeSquintLeft', 'eyeSquintRight'),
                browUp=g('browInnerUp', 'browOuterUpLeft', 'browOuterUpRight'), browDown=g('browDownLeft', 'browDownRight'))
    if expr['smile'] > .45:
        warn.append('The person is smiling; mouth, cheek and eye measurements are less certain.')
    if expr['jawOpen'] > .25:
        warn.append('The mouth is open; lip and chin measurements are less certain.')
    if expr['blink'] > .5:
        warn.append('The eyes look partly closed.')
    f0 = fov or 40.0
    base = measure(frontalize(det, bgr.shape, f0))
    # --- uncertainty: repeat detection under small image changes, and repeat the geometry under other camera assumptions
    h, w = bgr.shape[:2]
    c = (float((x0 + x1) / 2), float((y0 + y1) / 2))
    runs = []
    for ang, sc, gain, flip in ((-6, 1, 1, 0), (6, 1, 1, 0), (0, .85, 1, 0), (0, .7, 1, 0), (3, .92, 1.25, 0), (-3, .95, .75, 0), (0, 1, 1, 1), (4, .9, 1, 1)):
        A = cv2.getRotationMatrix2D(c, ang, sc)
        im = cv2.warpAffine(bgr, A, (w, h), borderMode=cv2.BORDER_REPLICATE)
        im = cv2.convertScaleAbs(im, alpha=gain)
        dt = detect(im[:, ::-1] if flip else im)
        if dt:
            runs.append(measure(frontalize(dt, im.shape, f0)))
    if len(runs) < 4:
        raise ValueError('The face could not be measured reliably. Use a clearer photograph.')
    cams = [measure(frontalize(det, bgr.shape, f)) for f in ((f0 * .95, f0 * 1.05) if fov else (25.0, 65.0))]
    dev_runs = {k: np.array([deviation(r, base)[k] for r in runs]) for k in base}
    allm = {k: float(np.mean([base[k]] + [r[k] for r in runs])) for k in base}
    out, sd = {}, {}
    for k in base:
        noise = float(np.sqrt(np.mean(dev_runs[k] ** 2)))
        cam = float(max(abs(deviation(x, base)[k]) for x in cams))
        s = np.hypot(noise, cam * .5)
        s = np.hypot(s, .0010 * abs(pose['yaw']) + .0012 * abs(pose['pitch']))
        if k in ('mouth_width', 'mouth_corners', 'upper_lip', 'lower_lip', 'mid_cheek'):
            s = np.hypot(s, .18 * expr['smile'])
        if k in ('upper_lip', 'lower_lip', 'chin_height', 'lower_face', 'mouth_position', 'face_width'):
            s = np.hypot(s, .25 * expr['jawOpen'])
        if k == 'eye_aspect':
            s = np.hypot(s, .4 * max(expr['blink'], expr['squint'] * .5))
        if k.startswith('brow'):
            s = np.hypot(s, .12 * max(expr['browUp'], expr['browDown']))
        sd[k], out[k] = float(s), allm[k]
    return dict(measurements=out, sd=sd, pose=pose, expression=expr, warnings=warn, fov=f0, fovSource='photo metadata' if fov else 'assumed',
                facePixels=face_px, sharpness=sharp, skin=skin_tone(bgr, det['xyz']), landmarks=det['xyz'][:, :2].tolist())
