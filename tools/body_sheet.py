"""Body customization and masculine look sheets (KP_BASE)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look
b = os.environ.get('KP_BASE', 'feminine'); M = b == 'masculine'
D = 4.4; Y = -.55
base = [dict(op='distance', distance=D), dict(op='offsetY', y=Y)]
V = [('default', {}), ('full', dict(weight=1)), ('slim', dict(weight=-1)), ('muscular', dict(muscle=1)), ('soft', dict(muscle=-1)), ('broad', dict(shoulders=1, hips=-.6)), ('narrow', dict(shoulders=-1, hips=.8)), ('tall', dict(height=1, legs=1)), ('short', dict(height=-1, legs=-.8))]
hair = dict(op='hairStyle', hair=dict(style='side-part' if M else 'shoulder-wavy'))
J = []
for n, v in V:
    J.append((n, [hair] * (n == 'default') + base + [dict(op='body', body=v), dict(op='rest')], {}))
J += [('walk ' + n, [dict(op='body', body=v), dict(op='simulate', clip='walk', time=.5, fps=30)], dict(yaw=30)) for n, v in (('full', dict(weight=1)), ('tall', dict(height=1, legs=1)), ('dance', dict(shoulders=1)))]
J += [('basic ' + n, [dict(op='body', body={}), dict(op='rest'), dict(op='outfit', outfit=dict(top=dict(id='basic-tee'), bottom=dict(id='basic-jeans'), footwear=dict(id='basic-sneakers')))], dict(yaw=y)) for n, y in (('front', 0), ('3q', 40), ('back', 180))]
look.run(J, 'body_' + b, 8, px=520, maxw=2000, head=[dict(op='person', on=True, weights={}), look.MAT])
if M:
    J = []
    for s in ('buzz', 'crop', 'side-part', 'quiff', 'slick-back', 'curly-top', 'coily', 'shoulder-wavy'):
        for y in (0, 40, 120):
            J.append((f'{s} {y}', [dict(op='distance', distance=1.0), dict(op='offsetY', y=0), dict(op='hairStyle', hair=dict(style=s)), dict(op='materials', materials=dict(beard=dict(buzz=.2, crop=.6, quiff=1.).get(s, 0)))], dict(yaw=y)))
    look.run(J, 'masc_hair', 6, px=420, maxw=2000, head=[dict(op='person', on=True, weights={}), look.MAT])
