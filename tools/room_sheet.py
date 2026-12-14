"""Renders the rooms with the app's own code.  room_sheet.py [theme,theme] [json of extra job fields]"""
import json
import os
import subprocess
import sys

from PIL import Image

H = os.path.dirname(os.path.abspath(__file__))
R = os.path.dirname(H)
T = sys.argv[1].split(',') if len(sys.argv) > 1 else ['rebel', 'noir', 'muse', 'bloom', 'dream']
EX = json.loads(sys.argv[2]) if len(sys.argv) > 2 else {}
J = [dict(op='room', theme=t, w=1280, h=720, seconds=1, save=f'phase2-output/rooms/{t}.png', **EX) for t in T]
f = R + '/phase2-output/j_room.json'
json.dump(J, open(f, 'w'))
r = subprocess.run([R + '/desktop/node_modules/electron/dist/electron.exe', 'qa/bench.mjs', '--jobs', '../phase2-output/j_room.json'], cwd=R + '/desktop', capture_output=True, text=True, env=dict(os.environ, KP_OUT='dist-qa'), timeout=300)
print(r.returncode, '\n'.join(x for x in r.stdout.splitlines() if 'rror' in x or '"calls"' in x)[:1800], r.stderr[-700:] if r.returncode else '')
s = Image.new('RGB', (1000 * min(len(T), 2), 563 * ((len(T) + 1) // 2)))
for i, t in enumerate(T):
    s.paste(Image.open(f'{R}/phase2-output/rooms/{t}.png').convert('RGB').resize((1000, 563)), (i % 2 * 1000, i // 2 * 563))
s.save(R + '/phase2-output/rooms.png')
