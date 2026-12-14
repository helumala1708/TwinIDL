"""Complete timelines: every clip twice through (so its loop point is included), checked every frame."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look
CL = ['argue', 'argue2', 'breakdance', 'charge', 'dance', 'hipHop', 'idle', 'jump', 'look', 'react', 'sadidle', 'sadwalk', 'secret', 'surprised', 'talk', 'talk2', 'turnLeft', 'walk', 'walkBack', 'wave', 'yell']
ST = sys.argv[1].split(',') if len(sys.argv) > 1 else ['long-straight', 'long-curly', 'short-straight', 'short-curly', 'ponytail', 'shoulder-bangs', 'coily']
CL = sys.argv[2].split(',') if len(sys.argv) > 2 else CL
J = [dict(op='person', on=True, weights={})]
for s in ST:
    J.append(dict(op='hairStyle', hair=dict(style=s)))
    J += [dict(op='simulate', clip=c, loops=2, fps=30) for c in CL]
r = look.bench(J, 'motion')
R = [json.loads(l.split(' ', 1)[1]) for l in r.stdout.splitlines() if l.startswith('simulate ')]
W = {}
for i, x in enumerate(R):
    x['style'] = ST[i // len(CL)]
json.dump(R, open(look.ROOT + '/phase2-output/motion_check.json', 'w'), indent=0)
for s in ST:
    q = [x for x in R if x['style'] == s]
    w = lambda k: max(q, key=lambda x: x[k])
    print('%-18s skull %.1f mm (%s) | torso %.1f mm (%s) | p99 step %.0f mm (%s) | stretch %.2f%% | root %.4f | visible %s | hair %.1f ms | cuts %d / %d frames' % (s, w('skullMm')['skullMm'], w('skullMm')['clip'], w('torsoMm')['torsoMm'], w('torsoMm')['clip'], w('p99StepMm')['p99StepMm'], w('p99StepMm')['clip'], w('stretchPct')['stretchPct'], w('rootMm')['rootMm'], all(x['visible'] and x['finite'] for x in q), w('hairMs')['hairMs'], sum(x['cuts'] for x in q), sum(x['frames'] for x in q)))
q = R[:len(CL)]
print('hands: before %d, after %d (worst), frames inside %d, clips %s, arm moved up to %.0f deg' % (max(x['handBefore'] for x in q), max(x['handInSkirt'] for x in q), sum(x['handFrames'] for x in q), [x['clip'] for x in q if x['handInSkirt']], max(x['armDeg'] for x in q)))
