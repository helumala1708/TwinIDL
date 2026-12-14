"""Blender, headless: read shape keys of the platform's master copy into arrays. Never saves the .blend."""
import bpy, os, numpy as np
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'phase2-output', 'master_keys.npz')
os.makedirs(os.path.dirname(OUT), exist_ok=True)
o = bpy.data.objects['Human']; kb = o.data.shape_keys.key_blocks; n = len(o.data.vertices)
def co(d): a = np.empty(n * 3, np.float32); d.foreach_get('co', a); return a.reshape(-1, 3)
basis = co(kb[0].data); names, vals, mute, rel, D = [], [], [], [], []
for k in kb[1:]:
    names.append(k.name); vals.append(k.value); mute.append(k.mute); rel.append(k.relative_key.name)
    D.append(co(k.data) - co(k.relative_key.data))
for k in kb:
    if k.name.startswith('X_'): k.value = 0
info = [(m.name, m.type, m.show_viewport, m.show_render) for m in o.modifiers]; print('MODS', info)
drivers = [] if not o.data.shape_keys.animation_data else [d.data_path for d in o.data.shape_keys.animation_data.drivers]
for m in o.modifiers: m.show_viewport = m.type == 'CORRECTIVE_SMOOTH'  # the lattice is disabled in the master (already baked)
o.hide_set(False) if o.name in bpy.context.view_layer.objects else None
bpy.context.view_layer.update()
def ev():
    dg = bpy.context.evaluated_depsgraph_get(); me = o.evaluated_get(dg).to_mesh(); a = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', a); return a.reshape(-1, 3)
E0 = ev(); M = np.array(o.matrix_world); E0 = E0 @ M[:3, :3].T + M[:3, 3]
vg = {g.index: g.name for g in o.vertex_groups}
np.savez_compressed(OUT, names=names, vals=vals, mute=mute, rel=rel, D=np.array(D), basis=basis, final=E0.astype(np.float32), M=M, drivers=np.array(drivers))
print('DUMP', len(names), E0.shape, M.tolist(), 'scale', os.path.getsize(OUT)); print('DRIVERS', len(drivers), drivers[:8])
print('SCENES', [(s.name, o.name in s.objects) for s in bpy.data.scenes], bpy.context.scene.name)
print('UNBOUND eyes etc', [(x.name, x.type) for x in bpy.data.objects if x.type in ('LATTICE',)])
