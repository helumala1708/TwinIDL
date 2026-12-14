"""Every hairstyle from four views, with a close-up."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look
S = sys.argv[1:] or ['short-straight', 'shoulder-straight', 'long-straight', 'short-wavy', 'shoulder-wavy', 'long-wavy', 'short-curly', 'long-curly', 'coily', 'ponytail', 'bun', 'shoulder-bangs']
J = []
for i, s in enumerate(S):
    d = 1.75 if s.startswith('long') or s == 'ponytail' else 1.15
    J.append((f'{s} 0', [dict(op='hairStyle', hair=dict(style=s)), dict(op='offsetY', y=-.1 if d > 1.5 else 0), dict(op='distance', distance=d)], {}))
    J += [(f'{s} {y}', [], dict(yaw=y)) for y in (40, 90, 170)]
    J.append((f'{s} close', [dict(op='offsetY', y=.045), dict(op='distance', distance=.5)], dict(yaw=25)))
look.run(J, 'hair22', 5 if len(S) < 5 else 10, px=420, maxw=2000, head=[dict(op='person', on=True, weights={}), look.MAT])
