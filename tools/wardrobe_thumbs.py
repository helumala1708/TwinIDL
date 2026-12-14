"""A picture of every garment, rendered on the avatar (KP_BASE), for the wardrobe page."""
import json
import os
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look  # noqa: E402

b = os.environ.get('KP_BASE', 'feminine')
D = f"{look.ROOT}/assets/{'neutral' if b == 'feminine' else 'masculine'}/wardrobe"
C = json.load(open(D + '/catalogue.json'))
if b == 'feminine':
    C += [dict(id='classic-' + i, slot=s) for i, s in (('cardigan', 'outer'), ('top', 'top'), ('skirt', 'bottom'), ('tights', 'legwear'), ('loafers', 'footwear'), ('necklace', 'neck'), ('bangles', 'wrist'), ('studs', 'ears'))]
VIEW = dict(top=(1.75, -.24, 15), outer=(1.85, -.26, 20), bottom=(2.5, -.78, 20), full=(3.1, -.55, 15), legwear=(2.6, -.9, 20), footwear=(1.0, -1.14, 40), neck=(.8, -.14, 10), ears=(.42, -.04, 60), wrist=(.75, -.42, 0))
H = dict(op='hairStyle', hair=dict(style='crop' if b == 'masculine' else 'bun'))
J = [dict(op='person', on=True, weights={}), look.MAT, H]
for c in C:
    d, y, yaw = VIEW[c['slot']]
    o = {c['slot']: dict(id=c['id'])}
    if c['slot'] in ('outer', 'neck', 'wrist', 'ears'):
        o['top'] = dict(id='basic-tee')
    if c['slot'] not in ('full', 'bottom', 'legwear'):
        o['bottom'] = dict(id='basic-jeans')
    J += [dict(op='aimX', y=(.34 if 'bracelet' not in c['id'] else -.34) if c['slot'] == 'wrist' else 0), dict(op='outfit', outfit=o), dict(op='rest'), dict(op='distance', distance=d), dict(op='offsetY', y=y), dict(op='shot', px=220, yaw=yaw, save=f'phase2-output/thumbs/{b}-{c["id"]}.png')]
look.bench(J, 'thumbs')
os.makedirs(look.ROOT + '/desktop/src/renderer/thumbs', exist_ok=True)
S = Image.new('RGB', (12 * 110, (len(C) + 11) // 12 * 110))
for i, c in enumerate(C):
    im = Image.open(f'{look.ROOT}/phase2-output/thumbs/{b}-{c["id"]}.png').convert('RGB').resize((160, 160), Image.LANCZOS)
    im.save(f'{look.ROOT}/desktop/src/renderer/thumbs/{b}-{c["id"]}.jpg', quality=84)
    S.paste(im.resize((110, 110)), (i % 12 * 110, i // 12 * 110))
S.save(f'{look.ROOT}/phase2-output/thumbs_{b}.png')
print(len(C), 'pictures')
