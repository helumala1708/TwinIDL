"""Comparison report for any set of photographs.
  python review.py                     everything in test_photos/ (or, if empty, the synthetic held-out people)
  python review.py validation 8        n synthetic people of a split
Photographs are split by a hash of their content: 60% development, 20% validation, 20% held-out. Nothing here depends on a name.
"""
import hashlib
import json
import os
import subprocess
import sys
import time

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, f'{ROOT}/backend')
import fit as old  # noqa: E402  (Phase 2 fitter, unchanged)
from person_fit import Engine  # noqa: E402
from photo_analysis import analyse, decode  # noqa: E402

OUT = 'phase2-output/generalized_identity_review'
os.makedirs(f'{ROOT}/{OUT}', exist_ok=True)
font = ImageFont.load_default(15)


def photos():
    if len(sys.argv) > 1:
        split, n = sys.argv[1], int(sys.argv[2])
        meta = json.load(open(f'{ROOT}/phase2-output/pop/{split}/meta.json'))[1:n + 1]
        return [(f'{split}_{m["i"]:03d}', split, open(f'{ROOT}/phase2-output/pop/{split}/{m["i"]:03d}.png', 'rb').read(), m) for m in meta]
    d, out = f'{ROOT}/test_photos', []
    for f in sorted(os.listdir(d)) if os.path.isdir(d) else []:
        if f.lower().endswith(('.jpg', '.jpeg', '.png', '.webp')):
            b = open(f'{d}/{f}', 'rb').read()
            h = int(hashlib.sha256(b).hexdigest(), 16) % 10
            out.append((os.path.splitext(f)[0], 'development' if h < 6 else 'validation' if h < 8 else 'heldout', b, None))
    return out


E, M = Engine(), old.Model()
EX = dict(neutral={}, smile={'X_SmileGentle': 1, 'X_LidSmileLeft': .6, 'X_LidSmileRight': .6}, closed={'X_BlinkLeft': 1, 'X_BlinkRight': 1}, mouth={'X_JawOpen': 1})
new, prev, reports = [], [], []
for name, split, b, meta in photos():
    bgr, fov = decode(b)
    t0 = time.time()
    try:
        a = E.analyse(bgr, fov)
    except ValueError as e:
        reports.append(dict(name=name, split=split, rejected=str(e)))
        print(name, 'REJECTED', e)
        continue
    sec = time.time() - t0
    P = f'{OUT}/{name}/'
    os.makedirs(f'{ROOT}/{P}', exist_ok=True)
    cv2.imwrite(f'{ROOT}/{P}original.png', bgr)
    h = a['hair']
    spec = dict(style=h['style'] or 'bun',   # no hair seen: tied back and reported as a placeholder, never guessed
                 **({k: h[k] for k in ('root', 'color', 'highlight', 'highlightAmount')} if h['visible'] else {}))
    new += [dict(op='distance', distance=.85), dict(op='materials', materials=a['materials']), dict(op='person', on=True, weights=a['identity']['weights'], residual=a['identity']['residual'], save=P + 'stats.json'), dict(op='hairStyle', hair=spec)]
    for tag, yaw in (('front', 0), ('threequarter', 40), ('side', 88)):
        new.append(dict(op='shot', px=420, yaw=yaw, save=f'{P}{tag}.png'))
    for tag, x in EX.items():
        if tag != 'neutral':
            new += [dict(op='expression', expression=x), dict(op='shot', px=420, yaw=0, save=f'{P}{tag}.png')]
    new += [dict(op='expression', expression={}), dict(op='distance', distance=.5), dict(op='offsetY', y=.045), dict(op='shot', px=420, yaw=25, save=f'{P}hair.png'), dict(op='shot', px=420, yaw=150, save=f'{P}hair_back.png'), dict(op='offsetY', y=0)]
    if meta and meta['i'] <= 400:
        new.append(dict(op='points', save=f'{P}points.json'))
    try:
        o = old.fit(M, analyse(bgr, fov))
        prev += [dict(op='distance', distance=.85), dict(op='identity', weights=o['weights'], save=P + 'old_stats.json'), dict(op='tint', rgb=o['skinTint'] or [1, 1, 1]), dict(op='shot', px=420, yaw=0, save=f'{P}phase2.png')]
    except ValueError:
        pass
    reports.append(dict(name=name, split=split, analysisSeconds=round(sec, 2), analysis=a, truth=meta))
exe = f'{ROOT}/desktop/node_modules/electron/dist/electron.exe'
for tag, jobs, extra in (('new', new, ['--person']), ('old', prev, [])):
    json.dump(jobs, open(f'{ROOT}/phase2-output/j_rev_{tag}.json', 'w'))
    r = subprocess.run([exe, 'qa/bench.mjs', *extra, f'../phase2-output/j_rev_{tag}.json'], cwd=f'{ROOT}/desktop', capture_output=True, text=True)
    if r.returncode:
        print(r.stdout[-1500:])
S = 250
COLS = ('original', 'phase2', 'front', 'threequarter', 'side', 'hair', 'hair_back', 'smile', 'closed', 'mouth')
ok = [r for r in reports if 'analysis' in r]
sheet = Image.new('RGB', (S * len(COLS), (S + 18) * len(ok)), 'white')
d = ImageDraw.Draw(sheet)
for i, r in enumerate(ok):
    for k, c in enumerate(COLS):
        f = f'{ROOT}/{OUT}/{r["name"]}/{c}.png'
        d.text((k * S + 4, i * (S + 18) + 1), (r['name'] + ' ' if k == 0 else '') + dict(phase2='Phase 2', front='Phase 2.1').get(c, c), fill='black', font=font)
        if os.path.exists(f):
            im = Image.open(f).convert('RGB')
            im.thumbnail((S, S))
            sheet.paste(im, (k * S, i * (S + 18) + 18))
sheet.save(f'{ROOT}/{OUT}/overview{"_" + sys.argv[1] if len(sys.argv) > 1 else ""}.png')
L = ['# Generalized identity review', '', f'{len(ok)} photographs analysed, {len(reports) - len(ok)} rejected. Lighting and camera are identical for every avatar. No resemblance percentage is given.', '']
for r in reports:
    L += [f'## {r["name"]} ({r["split"]})', '']
    if 'rejected' in r:
        L += ['Rejected: ' + r['rejected'], '']
        continue
    a = r['analysis']
    st = json.load(open(f'{ROOT}/{OUT}/{r["name"]}/stats.json'))
    good = [p['label'] for p in a['proportions'] if p['matched'] and p['reliability'] != 'not reliable']
    bad = [p['label'] for p in a['proportions'] if not p['matched'] and p['reliability'] != 'not reliable']
    unk = [p['label'] for p in a['proportions'] if p['reliability'] == 'not reliable']
    c, h = a['colours'], a['hair']
    L += [f'- **Match (avatar reaches the photo estimate):** {", ".join(good) or "none"}', f'- **Do not match:** {", ".join(bad) or "none"}', f'- **Not reliably estimated:** {", ".join(unk)}; {", ".join(a["cannotEstimate"])}',
          f'- **Colours:** skin {c["skin"]} ({c["depth"]}, {c["undertone"]}), lips {c["lips"]}, iris {c["iris"]}, brows {c["brow"]}, hair {c["hair"]}; {c["makeup"]}; skin marks seen: {a["marks"]}',
          f'- **Hair:** {h["style"]} ({h["confidence"]:.0%} model confidence), alternatives {[x["style"] for x in h.get("alternatives", [])]}' if h['visible'] else '- **Hair: NOT SEEN in this photograph.** The bun shown is a placeholder, not an estimate.',
          f'- **Geometry:** smallest warp determinant {st["minDet"]:.2f} (fold below 0), fold guard scale {st["scale"]}, largest move {st["maxMoveMm"]:.1f} mm', f'- **Analysis:** {r["analysisSeconds"]} s. Warnings: {a["warnings"] or "none"}', '']
    if r['truth']:
        t = r['truth']
        L += [f'- *Synthetic ground truth:* hair {t["hair"]["style"]}', '']
    json.dump(a, open(f'{ROOT}/{OUT}/{r["name"]}/analysis.json', 'w'), indent=1)
open(f'{ROOT}/{OUT}/report{"_" + sys.argv[1] if len(sys.argv) > 1 else ""}.md', 'w').write('\n'.join(L))
print(len(ok), 'reviewed')
