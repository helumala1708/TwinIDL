"""Masculine base: photograph against avatar for held-out synthetic people."""
import os, sys, json
os.environ['KP_BASE'] = 'masculine'
H = os.path.dirname(os.path.abspath(__file__)); R = os.path.dirname(H); sys.path[:0] = [H, R + '/backend']
import cv2, look
from person_fit import Engine
from photo_analysis import detect
E = Engine('masculine'); J = []; os.makedirs(R + '/phase2-output/mrev', exist_ok=True); n = 12; names = []
for i in range(1, n + 1):
    im = cv2.imread(f'{R}/phase2-output/pop_m/heldout/{i:03d}.png')
    try: a = E.analyse(im)
    except ValueError as e: print(i, e); continue
    h = a['hair']; names.append(i); cv2.imwrite(f'{R}/phase2-output/mrev/{i}_photo.png', cv2.resize(im, (420, 420)))
    ops = [dict(op='expression', expression={}), dict(op='distance', distance=.95), dict(op='materials', materials={'beard': 0, **a['materials']}), dict(op='person', on=True, weights=a['identity']['weights'], residual=a['identity']['residual']), dict(op='hairStyle', hair=dict(style=h['style'] or 'crop', **{k: h[k] for k in ('root', 'color', 'highlight', 'highlightAmount')}, **h['fine']))]
    J += [(f'{i} avatar', ops, {}), (f'{i} 3q', [], dict(yaw=40)), (f'{i} smile', [dict(op='expression', expression={'X_SmileGentle': 1, 'X_LidSmileLeft': .6, 'X_LidSmileRight': .6})], {}), (f'{i} closed', [dict(op='expression', expression={'X_BlinkLeft': 1, 'X_BlinkRight': 1})], {}), (f'{i} jaw', [dict(op='expression', expression={'X_JawOpen': 1})], {})]
look.run(J, 'mrev', 5, px=420)
from PIL import Image
K = ['photo', 'avatar', '3q', 'smile', 'closed', 'jaw']; s = Image.new('RGB', (12 * 165, 6 * 165), 'white'); ok = dict(smile=0, closed=0, jaw=0)
for q, i in enumerate(names):
    for k, t in enumerate(K): s.paste(Image.open(f'{R}/phase2-output/mrev/{i}_{t}.png').convert('RGB').resize((165, 165)), ((q % 2 * 6 + k) * 165, q // 2 * 165))
    d = {t: detect(cv2.imread(f'{R}/phase2-output/mrev/{i}_{t}.png')) for t in ('avatar', 'smile', 'closed', 'jaw')}
    g = lambda t, k: max(v for n_, v in d[t]['shapes'].items() if n_.startswith(k)) if d[t] else 0
    for t, k in (('smile', 'mouthSmile'), ('closed', 'eyeBlink'), ('jaw', 'jawOpen')): ok[t] += g(t, k) - g('avatar', k) > .25
s.save(R + '/phase2-output/mrev.png'); print('recognised of', len(names), ok)
