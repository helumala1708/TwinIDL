"""Turns one rendered frame into a video of one hand waving (the forearm swings about the elbow), and runs both videos through the real worker."""
import subprocess, sys, cv2, numpy as np
import os; R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
base, up = cv2.imread(R + '/phase2-output/gv/wave_000.png'), cv2.imread(R + '/phase2-output/gv/wave_%03d.png' % int(sys.argv[1]) if len(sys.argv) > 1 else R + '/phase2-output/gv/wave_045.png')
H, W = up.shape[:2]
bg = base[5, 5].astype(int)
m = (np.abs(up.astype(int) - bg).sum(2) > 40).astype(np.uint8)
m[:, :W // 2 + 70] = 0
m[int(H * .50):] = 0
n, lab, st, _ = cv2.connectedComponentsWithStats(m)
k = 1 + int(st[1:, 4].argmax()); m = (lab == k).astype(np.uint8)
ys, xs = np.nonzero(m); elbow = (float(xs[ys > ys.max() - 12].mean()), float(ys.max()))
v = cv2.VideoWriter(R + '/phase2-output/wave.avi', cv2.VideoWriter_fourcc(*'MJPG'), 12, (W, H)); keep = []
for i in range(72):
    f = base.copy()
    if 10 < i:
        A = cv2.getRotationMatrix2D(elbow, 8 + 24 * np.sin(2 * np.pi * (i - 10) / 9), 1.35)
        mm = cv2.warpAffine(m * 255, A, (W, H)); im = cv2.warpAffine(up, A, (W, H), borderMode=cv2.BORDER_REPLICATE)
        a = cv2.GaussianBlur(mm, (3, 3), 0)[..., None] / 255.
        f = (f * (1 - a) + im * a).astype(np.uint8)
    v.write(f)
    if i % 8 == 4: keep.append(cv2.resize(f, (200, 200)))
v.release(); cv2.imwrite(R + '/phase2-output/gv_wave.png', cv2.hconcat(keep[:8]))
for n in ('wave', 'calm'):
    p = subprocess.Popen([R + '/.venv/Scripts/python.exe', R + '/backend/camera.py', '{"gestures": true, "presence": true, "dismiss": "thumb_down"}', f'{R}/phase2-output/{n}.avi'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    print(n, [x.strip() for x in p.stdout if x.startswith('@@')]); p.stdin.close(); p.wait(20)
