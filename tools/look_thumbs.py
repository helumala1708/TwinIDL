"""A picture of every complete outfit (KP_BASE), rendered by the app's own renderer: from the collar down, because the outfit is worn by any face."""
import json
import os
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look  # noqa: E402

b = os.environ.get('KP_BASE', 'feminine')
C = json.load(open(f"{look.ROOT}/assets/{'neutral' if b == 'feminine' else 'masculine'}/wardrobe/collections.json"))
L = [l for x in C.values() for l in x]
J = [dict(op='person', on=True, weights={}), look.MAT, dict(op='hairStyle', hair=dict(style='crop' if b == 'masculine' else 'bun')), dict(op='distance', distance=4.0), dict(op='offsetY', y=-.64)]
for l in L:
    J += [dict(op='outfit', outfit={s: dict(id=i) for s, i in l['outfit'].items()}), dict(op='rest'), dict(op='shot', px=560, yaw=14, save=f'phase2-output/looks/{b}-{l["id"]}.png')]
look.bench(J, 'looks')
os.makedirs(look.ROOT + '/desktop/src/renderer/looks', exist_ok=True)
S = Image.new('RGB', (6 * 180, -(-len(L) // 6) * 240), '#8d8a90')
for k, l in enumerate(L):
    im = Image.open(f'{look.ROOT}/phase2-output/looks/{b}-{l["id"]}.png').convert('RGB').crop((100, 26, 460, 506))
    im.resize((270, 360), Image.LANCZOS).save(f'{look.ROOT}/desktop/src/renderer/looks/{b}-{l["id"]}.jpg', quality=84)
    S.paste(im.resize((180, 240), Image.LANCZOS), (k % 6 * 180, k // 6 * 240))
S.save(f'{look.ROOT}/phase2-output/looks_{b}.png')
print(len(L), 'outfits')
