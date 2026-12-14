"""Minimal GLB reader: rest positions, indices, morph deltas and skin data as numpy arrays (glTF axes, metres)."""
import json
import struct

import numpy as np

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


class Glb:
    def __init__(self, path):
        b = open(path, 'rb').read()
        n = struct.unpack_from('<I', b, 12)[0]
        self.j = json.loads(b[20:20 + n])
        self.bin = b[28 + n:]

    def _view(self, v, off, ct, nc, count):
        bv = self.j['bufferViews'][v]
        dt = np.dtype(CT[ct])
        w = dt.itemsize * nc
        st = bv.get('byteStride') or w
        raw = np.frombuffer(self.bin, np.uint8, count=(count - 1) * st + w, offset=bv.get('byteOffset', 0) + off)
        rows = raw.reshape(count, w) if st == w else np.stack([raw[i * st:i * st + w] for i in range(count)])
        return rows.copy().view(dt).reshape(count, nc)

    def acc(self, i):
        a = self.j['accessors'][i]
        nc = NC[a['type']]
        out = (self._view(a['bufferView'], a.get('byteOffset', 0), a['componentType'], nc, a['count'])
               if 'bufferView' in a else np.zeros((a['count'], nc), CT[a['componentType']]))
        if 'sparse' in a:
            s = a['sparse']
            ix = self._view(s['indices']['bufferView'], s['indices'].get('byteOffset', 0), s['indices']['componentType'], 1, s['count'])[:, 0]
            out[ix] = self._view(s['values']['bufferView'], s['values'].get('byteOffset', 0), a['componentType'], nc, s['count'])
        return out

    def meshes(self):
        """mesh node name -> list of primitives {pos, tri, uv, mat, joints, weights, morphs{name: delta}}"""
        out = {}
        for node in self.j['nodes']:
            if 'mesh' not in node:
                continue
            m = self.j['meshes'][node['mesh']]
            names = m.get('extras', {}).get('targetNames', [])
            out[node['name']] = [dict(
                pos=self.acc(p['attributes']['POSITION']), tri=self.acc(p['indices']).reshape(-1, 3).astype(np.int64),
                uv=self.acc(p['attributes']['TEXCOORD_0']) if 'TEXCOORD_0' in p['attributes'] else None,
                mat=self.j['materials'][p['material']]['name'], joints=self.acc(p['attributes']['JOINTS_0']),
                weights=self.acc(p['attributes']['WEIGHTS_0']),
                morphs={t: self.acc(x['POSITION']) for t, x in zip(names, p.get('targets', []))}) for p in m['primitives']]
        return out
