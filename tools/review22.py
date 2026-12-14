"""Phase 2.2 comparison: original | Phase 2 | Phase 2.1 | Phase 2.2 (neutral, smile, closed, open, three-quarter, side, hair, hair moving).
  review22.py                   photographs in test_photos/
  review22.py validation 10     synthetic people of a split
Earlier phases are run from their own checkpoint (phase2-output/p21run, see prepare()). For synthetic people the true face is known,
so 'resemblance' compares the avatar with the TRUE face; 'reached' only says the avatar got to the fit's own estimate."""
import json
import os
import subprocess
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path[:0] = [HERE, f'{ROOT}/backend']
import look  # noqa: E402
from person_fit import GAIN, Engine, align  # noqa: E402
from photo_analysis import decode, measure  # noqa: E402

OUT = 'phase2-output/quality_review'
OLD = f'{ROOT}/phase2-output/p21run'
exe = f'{ROOT}/desktop/node_modules/electron/dist/electron.exe'
tag = sys.argv[1] if len(sys.argv) > 1 else 'photos'


def prepare():
    if os.path.exists(OLD):
        return
    subprocess.run(['cmd', '/c', 'xcopy', '/E', '/I', '/Q', '/R', os.path.normpath(f'{ROOT}/checkpoints/phase2_1'), os.path.normpath(OLD)], capture_output=True)
    subprocess.run(f'attrib -R "{os.path.normpath(OLD)}\\*" /S /D', shell=True)
    for d in ('desktop/node_modules', 'models', 'assets/master', 'assets/identity'):
        subprocess.run(['cmd', '/c', 'mklink', '/J', os.path.normpath(f'{OLD}/{d}'), os.path.normpath(f'{ROOT}/{d}')], capture_output=True)
    subprocess.run(['node', 'build.mjs'], cwd=f'{OLD}/desktop', capture_output=True)


def photos():
    if tag != 'photos':
        n = int(sys.argv[2])
        meta = json.load(open(f'{ROOT}/phase2-output/pop/{tag}/meta.json'))[1:n + 1]
        T = np.load(f'{ROOT}/phase2-output/pop/{tag}/truth.npz')['lm']
        return [(f'{tag}_{m["i"]:03d}', open(f'{ROOT}/phase2-output/pop/{tag}/{m["i"]:03d}.png', 'rb').read(), m, T[m['i']]) for m in meta]
    d = f'{ROOT}/test_photos'
    return [(f'photo_{i + 1:02d}', open(f'{d}/{f}', 'rb').read(), None, None) for i, f in enumerate(sorted(f for f in os.listdir(d) if f.lower().endswith(('.jpg', '.jpeg', '.png', '.webp'))))]


prepare()
E = Engine()
N = E.lm
REF = align(np.load(f'{ROOT}/phase2-output/pop/reference/truth.npz')['lm'][0], N)
BL = {'X_BlinkLeft': 1, 'X_BlinkRight': 1}
EX = dict(smile={'X_SmileGentle': 1, 'X_LidSmileLeft': .6, 'X_LidSmileRight': .6}, closed=BL, mouth={'X_JawOpen': 1})
P = photos()
J, rep, jobs21 = [], [], []
os.makedirs(f'{OLD}/test_photos', exist_ok=True)
for f in os.listdir(f'{OLD}/test_photos'):
    os.remove(f'{OLD}/test_photos/{f}')
for name, b, meta, truth in P:
    d = f'{OUT}/{name}/'
    os.makedirs(f'{ROOT}/{d}', exist_ok=True)
    bgr, fov = decode(b)
    cv2.imwrite(f'{ROOT}/{d}original.png', bgr)
    cv2.imwrite(f'{OLD}/test_photos/{name}.png', bgr)
    try:
        a = E.analyse(bgr, fov)
    except ValueError as e:
        rep.append(dict(name=name, rejected=str(e)))
        continue
    h = a['hair']
    spec = dict(style=h['style'] or 'bun', **({k: h[k] for k in ('root', 'color', 'highlight', 'highlightAmount')} | h['fine'] if h['visible'] else {k: h[k] for k in ('root', 'color', 'highlight', 'highlightAmount')}))
    J += [dict(op='expression', expression={}), dict(op='offsetY', y=0), dict(op='distance', distance=.85), dict(op='materials', materials=a['materials']), dict(op='person', on=True, weights=a['identity']['weights'], residual=a['identity']['residual'], save=d + 'stats.json'), dict(op='hairStyle', hair=spec)]
    J += [dict(op='shot', px=420, yaw=y, save=f'{d}{t}.png') for t, y in (('front', 0), ('threequarter', 40), ('side', 88))]
    for t, x in EX.items():
        J += [dict(op='expression', expression=x), dict(op='shot', px=420, yaw=0, save=f'{d}{t}.png')]
    J += [dict(op='expression', expression={}), dict(op='distance', distance=.55), dict(op='offsetY', y=.04), dict(op='shot', px=420, yaw=30, save=f'{d}hair.png'), dict(op='offsetY', y=-.3), dict(op='distance', distance=2.3), dict(op='simulate', clip='dance', time=1.4, fps=60), dict(op='shot', px=420, yaw=35, save=f'{d}motion.png'), dict(op='rest')]
    r = dict(name=name, analysis=a, meta=meta)
    if truth is not None:
        w = np.array([a['identity']['weights'][k] for k in E.keys])
        got = np.tensordot(w, E.basis, 1) + E.A @ np.array(a['identity']['residual']).reshape(-1, 3)
        r['rel'] = (align(N + got, N) - (N - N.mean(0)), align(truth, N) - REF)
        r['m'] = (measure(N + got), measure(N + align(truth, N) - REF))
    rep.append(r)
look.bench(J, 'rev22')
subprocess.run([f'{ROOT}/.venv/Scripts/python', 'tools/review.py'], cwd=OLD, capture_output=True, env={k: v for k, v in os.environ.items() if k != 'KP_OUT'})
REC = {}


def recog(name):
    from photo_analysis import detect
    g = {t: detect(cv2.imread(f'{ROOT}/{OUT}/{name}/{t}.png')) for t in ('front', 'smile', 'closed', 'mouth')}
    if any(v is None for v in g.values()):
        return 'a face was not detected in ' + str([k for k, v in g.items() if v is None])
    s = lambda t, k: max(g[t]['shapes'][k + 'Left'], g[t]['shapes'][k + 'Right']) if k != 'jawOpen' else g[t]['shapes'][k]  # noqa: E731
    v = dict(smile=(s('front', 'mouthSmile'), s('smile', 'mouthSmile')), blink=(s('front', 'eyeBlink'), s('closed', 'eyeBlink')), jaw=(s('front', 'jawOpen'), s('mouth', 'jawOpen')))
    REC[name] = v
    return ', '.join('%s %.2f -> %.2f' % (k, *x) for k, x in v.items())


COLS = ['original', 'phase2', 'phase21', 'front', 'threequarter', 'side', 'smile', 'closed', 'mouth', 'hair', 'motion']
LAB = dict(phase2='Phase 2', phase21='Phase 2.1', front='Phase 2.2', motion='hair moving')
S, font = 230, ImageFont.load_default(14)
ok = [r for r in rep if 'analysis' in r]
sheet = Image.new('RGB', (S * len(COLS), (S + 18) * len(ok)), 'white')
dr = ImageDraw.Draw(sheet)
L = ['# Phase 2.2 review: ' + tag, '', '"Reached" means the avatar got to the fit\'s own estimate. "Resemblance" compares with the true face and exists only for synthetic people.', '']
R2 = None
if ok and 'rel' in ok[0]:
    G, T = (np.array([r['rel'][k] for r in ok]).reshape(len(ok), -1) for k in (0, 1))
    c = lambda M: M - T.mean(0)  # noqa: E731
    err = np.sqrt(((G - T) ** 2).reshape(len(ok), -1, 3).sum(2).mean(1)) * 1e3
    base = np.sqrt(((T - E.m['y_mean']) ** 2).reshape(len(ok), -1, 3).sum(2).mean(1)) * 1e3
for i, r in enumerate(ok):
    for k, col in enumerate(COLS):
        f = f'{OLD}/phase2-output/generalized_identity_review/{r["name"]}/{"phase2" if col == "phase2" else "front"}.png' if col in ('phase2', 'phase21') else f'{ROOT}/{OUT}/{r["name"]}/{col}.png'
        dr.text((k * S + 4, i * (S + 18) + 1), (r['name'] + ' ' if k == 0 else '') + LAB.get(col, col), fill='black', font=font)
        if os.path.exists(f):
            im = Image.open(f).convert('RGB')
            im.thumbnail((S, S))
            sheet.paste(im, (k * S, i * (S + 18) + 18))
    a, h = r['analysis'], r['analysis']['hair']
    L += [f'## {r["name"]}', '', f'- Hair: {h["style"]} ({h.get("certainty")}, {h["confidence"]:.0%}); alternatives {[x["style"] for x in h.get("alternatives", [])]}; measured {h.get("fine")}; not measured {h.get("notMeasured")}' if h['visible'] else '- Hair: NOT SEEN (placeholder bun)']
    if r['meta']:
        L.append(f'- True hair: {r["meta"]["hair"]["style"]} ({r["meta"]["hair"]["colorName"]})')
    if 'm' in r:
        mg, mt = r['m']
        sd = E.info['measures']
        bad = [k for k in mg if abs(mg[k] - mt[k]) > 2 * sd[k]['sd']]
        L.append(f'- Resemblance to the true face: {err[i]:.2f} mm average point error (an average face would be {base[i]:.2f} mm off). Clearly wrong: {bad or "none"}')
    L.append('- Expressions recognised by an independent detector: ' + recog(r['name']))
    L += [f'- Reached its own estimate: {sum(p["matched"] for p in a["proportions"])} of {len(a["proportions"])} proportions. Warnings: {a["warnings"] or "none"}', '']
for r in rep:
    if 'rejected' in r:
        L += [f'## {r["name"]}', 'Rejected: ' + r['rejected'], '']
sheet.save(f'{ROOT}/{OUT}/overview_{tag}.png')
open(f'{ROOT}/{OUT}/report_{tag}.md', 'w').write('\n'.join(L))
n = sum(r['meta']['hair']['style'] == r['analysis']['hair']['style'] for r in ok if r['meta'])
for k in ('smile', 'blink', 'jaw'):
    a_ = np.array([v[k] for v in REC.values()])
    print(k, 'detector score neutral %.2f -> expression %.2f, recognised (rise of 0.25 or more) in %d of %d' % (*a_.mean(0), (a_[:, 1] - a_[:, 0] > .25).sum(), len(ok)))
print(len(ok), 'reviewed,', len(rep) - len(ok), 'rejected', '| hairstyle right', n, '| error %.2f vs average face %.2f mm' % (err.mean(), base.mean()) if 'rel' in ok[0] else '')
