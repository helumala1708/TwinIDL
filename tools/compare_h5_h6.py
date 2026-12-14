"""Read-only: summarise the original project's own H5 / H6 review data (flicker frames + arm-side penetration)."""
import glob, json, os, sys
import numpy as np
from PIL import Image
base = os.path.join(sys.argv[1], 'assets/companion/work/kannamma_R/renders/final_v2_review/runtime')
out = {}
for w in ('head73h5', 'head73h6'):
    fl = {}
    for key in ['walk_side', 'walk_threequarter', 'dance_side', 'wave_threequarter', 'walkBack_side']:
        M = []
        for f in sorted(glob.glob(f'{base}/{w}/flicker/{key}_*.jpg')):
            a = np.asarray(Image.open(f).convert('RGB')).astype(int); r, g, b = a[..., 0], a[..., 1], a[..., 2]
            M.append((r < 110) & (r > b + 8) & (g < 80) & (r - g > 12))
        M = np.array(M); fig = M.any(0); ys = np.nonzero(fig.any(1))[0]; h = ys.max() - ys.min()
        band = np.zeros_like(fig); band[ys.min() + int(h * .30):ys.min() + int(h * .75)] = True
        tog = ((M[1:-1] != M[:-2]) & (M[2:] == M[:-2]) & band).sum(axis=(1, 2))
        fl[key] = round(100 * tog.mean() / max((M & band).sum(axis=(1, 2)).mean(), 1), 2)
    s = json.load(open(f'{base}/{w}/side/side.json')); rows = [(c, v, d) for c, r in s['res'].items() for v, d in r.items()]
    mo = json.load(open(f'{base}/{w}/motion/motion.json'))
    hi = {c: round(float(np.mean([x['hairInside'] for x in v if 'hairInside' in x])), 1) for c, v in mo['res'].items() if isinstance(v, list)}
    out[w] = dict(flickerPct=fl, shoulderMean=round(np.mean([d['shoulderMean'] for *_, d in rows]), 1), upperArmMean=round(np.mean([d['upperArmMean'] for *_, d in rows]), 1),
                  upperArmMax=max(d['upperArmMax'] for *_, d in rows), shoulderMax=max(d['shoulderMax'] for *_, d in rows), hairInsideMean=hi, clips=sorted(s['res']))
print(json.dumps(out, indent=1))
