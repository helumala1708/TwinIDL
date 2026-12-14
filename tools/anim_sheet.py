"""Frames of hair in motion: 4 styles x 5 clips."""
import json, os, subprocess
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); J = [dict(op='distance', distance=2.6), dict(op='offsetY', y=-.36)]; F = []
for s, y in (('long-straight', 35), ('long-curly', 35), ('ponytail', 60), ('coily', 35), ('shoulder-bangs', 0)):
    J.append(dict(op='hairStyle', hair=dict(style=s)))
    for c, t in (('idle', 1), ('walk', .9), ('dance', 1.3), ('wave', 1.6), ('turnLeft', .7), ('hipHop', 2)):
        J += [dict(op='simulate', clip=c, time=t, fps=60), dict(op='shot', px=300, yaw=y, save=f'phase2-output/anim/{s}_{c}.png')]; F.append(f'phase2-output/anim/{s}_{c}.png={s} {c}')
    J.append(dict(op='rest'))
json.dump(J, open(f'{ROOT}/phase2-output/j_a.json', 'w'))
subprocess.run([f'{ROOT}/desktop/node_modules/electron/dist/electron.exe', 'qa/bench.mjs', '--person', '../phase2-output/j_a.json'], cwd=f'{ROOT}/desktop', capture_output=True)
subprocess.run([f'{ROOT}/.venv/Scripts/python', 'tools/sheet.py', 'phase2-output/anim.png', '6', *F], cwd=ROOT)
