"""Every theme outfit on this base (KP_BASE): front, three-quarter, back, walking, dancing; then single items not in an outfit."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look
b = os.environ.get('KP_BASE', 'feminine'); D = f"{look.ROOT}/assets/{'neutral' if b == 'feminine' else 'masculine'}/wardrobe"
O = json.load(open(D + '/outfits.json')); T = sys.argv[1].split(',') if len(sys.argv) > 1 else list(O)
J = []
hair = dict(op='hairStyle', hair=dict(style='crop' if b == 'masculine' else 'bun'))
for i, t in enumerate(T):
    fit = dict(op='outfit', outfit={s: dict(id=x) for s, x in O[t].items()})
    cam = [dict(op='distance', distance=4.3), dict(op='offsetY', y=-.56)]
    J += [(f'{t} front', ([hair] if not i else []) + [fit, dict(op='rest')] + cam, {}), (f'{t} 3q', [], dict(yaw=40)), (f'{t} back', [], dict(yaw=180)), (f'{t} walk', [dict(op='simulate', clip='walk', time=.55, fps=30)], dict(yaw=35)), (f'{t} dance', [dict(op='simulate', clip='dance', time=1.3, fps=30)], dict(yaw=15)), (f'{t} close', [dict(op='rest'), dict(op='distance', distance=1.5), dict(op='offsetY', y=-.2)], dict(yaw=20))]
look.run(J, 'ward_' + b, 6, px=460, maxw=2000, head=[dict(op='person', on=True, weights={}), look.MAT])
