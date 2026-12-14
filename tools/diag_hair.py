"""Milestone A: hair mesh diagnosis of the approved export (boundary edges, islands, thickness, normals, alpha, skin weights)."""
import sys, os, json, io
import numpy as np
from collections import defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from glb import Glb
from PIL import Image
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); g = Glb(f'{R}/assets/master/kannamma_master.glb')
for n, ps in g.meshes().items():
    if 'Hair' not in n: continue
    for p in ps:
        X, T = p['pos'], p['tri']; key = {}; idx = np.array([key.setdefault(tuple(np.round(x, 5)), len(key)) for x in X]); W = idx[T]
        par = list(range(len(key)))
        def f(a):
            while par[a] != a: par[a] = par[par[a]]; a = par[a]
            return a
        for t in W: par[f(t[0])] = f(t[1]); par[f(t[1])] = f(t[2])
        E = defaultdict(int)
        for t in W:
            for a, b in ((0, 1), (1, 2), (2, 0)): E[tuple(sorted((t[a], t[b])))] += 1
        isl = len({f(i) for i in W.ravel()}); j = defaultdict(float)
        for k, w in zip(p['joints'].ravel(), p['weights'].ravel()): j[g.j['nodes'][g.j['skins'][0]['joints'][k]]['name']] += w
        area = np.linalg.norm(np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]), axis=1)
        print(n, p['mat'], 'verts', len(X), 'tris', len(T), 'islands', isl, 'boundary%%=%.0f' % (100 * np.mean([v == 1 for v in E.values()])), 'nonmanifold', sum(v > 2 for v in E.values()),
              'degenerate', int((area < 1e-9).sum()), 'top', round(float(X[:, 1].max()), 3), {k: round(v / len(X), 2) for k, v in sorted(j.items(), key=lambda t: -t[1])[:4]})
for i, m in enumerate(g.j['materials']): print(i, m['name'], m.get('alphaMode'), m.get('alphaCutoff'), 'double', m.get('doubleSided'), {k: v for k, v in m.get('pbrMetallicRoughness', {}).items()}, m.get('extras'), list(m.get('extensions', {}).keys())) if any(s in m['name'] for s in ('Hair', 'Skin', 'Brow', 'Lash', 'Human')) else None
os.makedirs(f'{R}/phase2-output/tex', exist_ok=True)
for im in g.j['images']:
    bv = g.j['bufferViews'][im['bufferView']]; b = g.bin[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]; I = Image.open(io.BytesIO(b)); a = np.asarray(I.convert('RGBA')).reshape(-1, 4)
    op = a[a[:, 3] > 128][:, :3] / 255.; lin = np.where(op <= .04045, op / 12.92, ((op + .055) / 1.055) ** 2.4)
    print(im['name'], I.size, I.mode, 'alpha<128 %.0f%%' % (100 * (a[:, 3] < 128).mean()), 'alpha mid %.0f%%' % (100 * ((a[:, 3] > 20) & (a[:, 3] < 235)).mean()), 'lin mean', np.round(lin.mean(0), 3)); I.save(f"{R}/phase2-output/tex/{im['name']}.png")
