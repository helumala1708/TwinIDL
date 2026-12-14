"""Negative control: the same eyelid test with expressions added on top WITHOUT re-deriving them. It must fail, or the test is blind."""
import json, os, subprocess
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
jobs = json.load(open(f'{ROOT}/phase2-output/j_leak.json'))[:2]
jobs[1].update(on=True, save='phase2-output/leak_naive.json')
json.dump(jobs, open(f'{ROOT}/phase2-output/j_naive.json', 'w'))
subprocess.run([f'{ROOT}/desktop/node_modules/electron/dist/electron.exe', 'qa/bench.mjs', '../phase2-output/j_naive.json'], cwd=f'{ROOT}/desktop', check=True, capture_output=True)
G, N = json.load(open(f'{ROOT}/phase2-output/leak_eyes.json')), json.load(open(f'{ROOT}/phase2-output/leak_naive.json'))
T = ('blink 1', 'blink+smile', 'blink+Up', 'blink+Down'); worst = lambda R, p: max(max(R[p][t]) for t in T)
fails = [p for p in N if worst(N, p) > 10]
print('naive method fails %d of %d cases; warp method fails %d' % (len(fails), len(N), sum(worst(G, p) > 10 for p in G)))
for p in [x for x in N if not x.endswith(('+', '-'))]: print('  %-24s naive %5d px   warp %3d px' % (p, worst(N, p), worst(G, p)))
