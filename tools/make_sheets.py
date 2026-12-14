"""Review images: photo next to avatar (textured, clay, three views) and an expression sheet for every test person."""
import json, os, subprocess
from PIL import Image, ImageDraw
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); O = 'phase2-output/review'
ev = json.load(open(f'{ROOT}/phase2-output/eval.json')); P = {'approved': {}, **{n: r['runs']['front']['fit']['weights'] for n, r in ev.items()}}
B = {'X_BlinkLeft': 1, 'X_BlinkRight': 1}
EX = {'blink': B, 'smile': {'X_SmileGentle': 1}, 'jaw': {'X_JawOpen': 1}, 'oo': {'X_LipPucker': 1}, 'ee': {'X_MouthWide': 1}, 'mbp': {'X_LipPress': 1}, 'brows up': {'X_BrowInnerUp': 1, 'X_BrowOuterUpLeft': 1, 'X_BrowOuterUpRight': 1}, 'look': {'X_LookLeft': 1}}
J = [{'op': 'distance', 'distance': .85}]
for n, w in P.items():
    J += [{'op': 'identity', 'weights': w}, {'op': 'tint', 'rgb': (ev[n]['runs']['front']['fit']['skinTint'] if n in ev else None) or [1, 1, 1]}]
    for tag, yaw in (('front', 0), ('tq', 40), ('side', 88)): J.append({'op': 'shot', 'px': 360, 'yaw': yaw, 'save': f'{O}/{n}_{tag}.png'})
    J += [{'op': 'hair', 'on': False}, {'op': 'clay', 'on': True}, {'op': 'shot', 'px': 360, 'yaw': 0, 'save': f'{O}/{n}_clay.png'}, {'op': 'clay', 'on': False}, {'op': 'hair', 'on': True}]
    for e, x in EX.items(): J += [{'op': 'expression', 'expression': x}, {'op': 'shot', 'px': 360, 'yaw': 0, 'save': f'{O}/{n}_x_{e}.png'}]
    J.append({'op': 'expression', 'expression': {}})
json.dump(J, open(f'{ROOT}/phase2-output/j_sheet.json', 'w'))
subprocess.run([f'{ROOT}/desktop/node_modules/electron/dist/electron.exe', 'qa/bench.mjs', '../phase2-output/j_sheet.json'], cwd=f'{ROOT}/desktop', check=True, capture_output=True)
def sheet(out, rows, s=250):
    S = Image.new('RGB', (len(rows[0]) * s, len(rows) * (s + 16)), 'white'); d = ImageDraw.Draw(S)
    for r, row in enumerate(rows):
        for c, (f, t) in enumerate(row):
            d.text((c * s + 4, r * (s + 16) + 2), t, fill='black')
            if f and os.path.exists(f'{ROOT}/{f}'): S.paste(Image.open(f'{ROOT}/{f}').convert('RGB').resize((s, s)), (c * s, r * (s + 16) + 16))
    S.save(f'{ROOT}/phase2-output/{out}')
sheet('compare.png', [[(f'phase2-output/faces/{n}_front.png' if n != 'approved' else None, f'{n}: input')] + [(f'{O}/{n}_{t}.png', t) for t in ('front', 'tq', 'side', 'clay')] for n in P])
sheet('expressions.png', [[(f'{O}/{n}_x_{e}.png', f'{n} {e}') for e in EX] for n in P], 230)
