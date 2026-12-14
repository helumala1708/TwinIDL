"""The camera worker. It exists only while the user has the camera on: it ends, and the camera light goes out, when its input closes.

Frames stay in this process's memory for one step and are overwritten. Nothing is written to disk or recorded. Only while the user has the test page open is a small preview passed to it, in memory. Nothing is sent, no face is identified
and no expression or emotion is read: the face detector answers only whether somebody is there.
stdin: one JSON command per line ({"cmd": "look"}); stdout: one JSON event per line.
  camera.py '{"gestures": true, "presence": true, "dismiss": "fist"}' [video file, for tests]
"""
import base64
import json
import os
import sys
import threading
import time

os.environ.setdefault('GLOG_minloglevel', '3')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cv2  # noqa: E402
import numpy as np  # noqa: E402

from gestures import Gestures, Presence, shape  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
stop, look = threading.Event(), threading.Event()


def say(**e):
    sys.stdout.write('@@' + json.dumps(e) + '\n')
    sys.stdout.flush()


def commands():
    for line in sys.stdin:
        try:
            if json.loads(line).get('cmd') == 'look':
                look.set()
        except ValueError:
            pass
    stop.set()


def describe(img, hands, faces):
    g = float(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).mean())
    out = ['It is quite dark.' if g < 45 else 'It is very bright.' if g > 210 else '']
    out.append('I do not see anyone.' if not faces else 'I see one person.' if faces == 1 else f'I see {faces} people.')
    for _, p in hands[:1]:
        out.append(dict(open='You are holding up an open hand.', fist='I see a closed fist.', thumb_up='I see a thumbs up.', thumb_down='I see a thumbs down.').get(shape(p), 'I see a hand.'))
    return ' '.join(x for x in out if x)


def main():
    opt = json.loads(sys.argv[1])
    video = sys.argv[2] if len(sys.argv) > 2 else None
    threading.Thread(target=commands, daemon=True).start()
    cap = cv2.VideoCapture(video) if video else cv2.VideoCapture(0, cv2.CAP_DSHOW)
    if not cap.isOpened():
        say(event='error', message='The camera could not be opened. Another program may be using it.')
        return
    if not video:
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision
    load = lambda f: BaseOptions(model_asset_buffer=open(os.path.join(ROOT, 'models', f), 'rb').read())  # noqa: E731
    hands = vision.HandLandmarker.create_from_options(vision.HandLandmarkerOptions(base_options=load('hand_landmarker.task'), running_mode=vision.RunningMode.VIDEO, num_hands=2, min_hand_detection_confidence=.6, min_hand_presence_confidence=.6, min_tracking_confidence=.55))
    faces = vision.FaceDetector.create_from_options(vision.FaceDetectorOptions(base_options=load('blaze_face_short_range.tflite'), min_detection_confidence=.6))
    G, P = Gestures(opt.get('dismiss', 'fist')), Presence()
    say(event='on')
    n, t0, bad, nf = 0, time.time(), 0, 0
    fps = cap.get(cv2.CAP_PROP_FPS) or 15 if video else 12
    while not stop.is_set():
        t1 = time.time()
        ok, img = cap.read()
        if not ok:
            bad += 1
            if video or bad > 30:
                break
            time.sleep(.1)
            continue
        bad = 0
        n += 1
        t = n / fps if video else t1 - t0
        k = 320 / img.shape[1]
        rgb = np.ascontiguousarray(cv2.cvtColor(cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB))
        h, w = rgb.shape[:2]
        m = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
        found = []
        if opt.get('gestures') or look.is_set():
            r = hands.detect_for_video(m, int(t * 1000) + n)
            found = [(c[0].score, np.array([[p.x, p.y * h / w] for p in lm])) for lm, c in zip(r.hand_landmarks, r.handedness)]
        if opt.get('gestures'):
            g = G.feed(t, found)
            if g:
                say(event=g)
        if n % 6 == 1 or look.is_set():
            nf = len(faces.detect(m).detections)
            if opt.get('presence'):
                e = P.feed(t, nf)
                if e:
                    say(event=e)
        if look.is_set():
            look.clear()
            say(event='seen', text=describe(img, found, nf))
        if opt.get('preview') and n % 2:         # only while the test page is open: one small picture, through the pipe, in memory
            j = cv2.imencode('.jpg', cv2.resize(img, (320, int(img.shape[0] * 320 / img.shape[1]))), [cv2.IMWRITE_JPEG_QUALITY, 60])[1]
            box = lambda p: [float(x) for x in (p[:, 0].min(), p[:, 1].min() * w / h, np.ptp(p[:, 0]), np.ptp(p[:, 1]) * w / h)]  # noqa: E731
            say(event='frame', jpg=base64.b64encode(j).decode(), hands=[dict(score=float(s), shape=shape(p), box=box(p)) for s, p in found], faces=nf, ms=int((time.time() - t1) * 1000))
        img[:] = 0                               # the frame is gone before the next one is read
        rgb[:] = 0
        if not video:
            time.sleep(max(0, 1 / fps - (time.time() - t1)))
    cap.release()
    say(event='off', frames=n)


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        say(event='error', message=f'The camera worker stopped ({type(e).__name__}).')
