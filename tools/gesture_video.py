"""Test videos for the camera worker, made from the app's own rendered character (no person is filmed).
wave.avi: someone arrives and waves. calm.avi: someone is there, gesturing while talking, and must not trigger anything."""
import os
import subprocess
import sys

import cv2

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look  # noqa: E402

R = look.ROOT
S = dict(wave=[('wave', 12 * 6)], calm=[('talk', 12 * 4), ('argue', 12 * 6)])
for name, clips in S.items():
    J = [dict(op='person', on=True, weights={}), look.MAT, dict(op='hairStyle', hair=dict(style='crop')), dict(op='outfit', outfit=dict(top=dict(id='basic-tee'), bottom=dict(id='basic-jeans'))), dict(op='distance', distance=3.0 if name == 'wave' else 2.6), dict(op='offsetY', y=.03 if name == 'wave' else -.12)]
    n = 0
    for clip, k in clips:
        J.append(dict(op='playclip', clip=clip))
        for _ in range(k):
            J += [dict(op='advance', time=1 / 12), dict(op='shot', px=640, yaw=0, save=f'phase2-output/gv/{name}_{n:03d}.png')]
            n += 1
    look.bench(J, 'gv')
    v = cv2.VideoWriter(f'{R}/phase2-output/{name}.avi', cv2.VideoWriter_fourcc(*'MJPG'), 12, (640, 640))
    for i in range(n):
        v.write(cv2.imread(f'{R}/phase2-output/gv/{name}_{i:03d}.png'))
    v.release()
    r = subprocess.run([f'{R}/.venv/Scripts/python.exe', f'{R}/backend/camera.py', '{"gestures": true, "presence": true, "dismiss": "thumb_down"}', f'{R}/phase2-output/{name}.avi'], stdin=subprocess.PIPE, capture_output=True, text=True, timeout=200)
    print(name, [x for x in r.stdout.splitlines() if x.startswith('@@')])
    ims = [cv2.resize(cv2.imread(f'{R}/phase2-output/gv/{name}_{i:03d}.png'), (200, 200)) for i in range(0, n, max(1, n // 8))][:8]
    cv2.imwrite(f'{R}/phase2-output/gv_{name}.png', cv2.hconcat(ims))
