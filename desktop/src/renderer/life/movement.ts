import * as THREE from 'three';
import type { AnimName } from '../../../engine/original/renderer/character/types';

/**
 * How a body moves, apart from what it does. The Director and its clips are the same for everyone; a profile re-poses the clips once, when the
 * character is loaded. Nothing is downloaded and nothing runs per frame.
 */
export interface Movement {
  /** how much of the hips' own turning and swaying stays */ hips: number; sway: number;
  /** counter-turn of the chest */ chest: number;
  /** degrees the legs and arms are brought in */ stance: number; arms: number;
  /** 0 as animated .. 1 relaxed */ wrists: number; head: number;
  /** how much of the left arm's part in a wave is given to the resting arm */ oneArm: number;
  /** how much of the arms' swing stays; how much longer a step takes (longer steps at the same ground speed, so feet stay put) */ swing: number; pace: number;
}
export type Style = 'feminine' | 'masculine';
export const FeminineAnimationProfile: null = null;      // the original movement, untouched
const M = (o: Partial<Movement>): Movement => ({ hips: 1, sway: 1, chest: 1, stance: 0, arms: 0, wrists: 0, head: 0, oneArm: 0, swing: 1, pace: 1, ...o });
const still = M({ hips: 0.6, stance: 5.5, arms: 5, wrists: 0.6, head: 0.55 }), big = M({ hips: 0.75, chest: 1.05, wrists: 0.3, head: 0.15 });
export const MasculineAnimationProfile: Partial<Record<AnimName, Movement>> = {
  walk: M({ swing: 0.58, pace: 1.13, hips: 0.4, sway: 0.75, chest: 1.3, stance: -0.8, arms: 4, wrists: 0.7, head: 0.5 }), sadWalk: M({ swing: 0.7, pace: 1.15, hips: 0.45, sway: 0.8, chest: 1.1, arms: 3, wrists: 0.6 }), walkBack: M({ hips: 0.45, sway: 0.8, chest: 1.1, arms: 3, wrists: 0.6, head: 0.4 }),
  idle: still, lookAround: { ...still, head: 0.15 }, talk: { ...still, arms: 3, wrists: 0.4, head: 0.35 }, talk1: { ...still, arms: 3, wrists: 0.4, head: 0.35 }, sadIdle: { ...still, head: 0, stance: 3 },
  wave: M({ hips: 0.6, stance: 3, wrists: 0.15, head: 0.4, oneArm: 0.92 }), surprised: M({ hips: 0.7, stance: 3, wrists: 0.3 }), react: M({ hips: 0.7, wrists: 0.2 }), argue: { ...big, stance: 3 }, argue2: { ...big, stance: 3 }, secret: big, yell: big,
  jump: M({ hips: 0.85, wrists: 0.3 }), dance: big, hipHop: big, turnLeft: M({ hips: 0.6, wrists: 0.5 }),
};
export const profileOf = (s: Style) => s === 'masculine' ? MasculineAnimationProfile : FeminineAnimationProfile;

const B = (n: string) => `mixamorig${n}`, Z = new THREE.Vector3(0, 0, 1);
/** Returns the clip as this body would perform it. The skeleton is left as it was found. */
export function restyle(clip: THREE.AnimationClip, m: Movement, root: THREE.Object3D, idle: THREE.AnimationClip | null): THREE.AnimationClip {
  const bone = (n: string) => root.getObjectByName(B(n)) as THREE.Bone, names = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...['Left', 'Right'].flatMap((s) => ['UpLeg', 'Leg', 'Foot', 'Shoulder', 'Arm', 'ForeArm', 'Hand'].map((x) => s + x))];
  const bones = Object.fromEntries(names.map((n) => [n, bone(n)])), keep = new Map(names.map((n) => [n, bones[n]!.quaternion.clone()])), keepP = bones.Hips!.position.clone();
  const find = (c: THREE.AnimationClip | null, n: string, p = 'quaternion') => c?.tracks.find((t) => t.name === `${B(n)}.${p}` || t.name.endsWith(`[${B(n)}].${p}`)) ?? null;
  const N = Math.max(2, Math.round(clip.duration * 30) + 1), times = Float32Array.from({ length: N }, (_, i) => clip.duration * i / (N - 1));
  const at = (c: THREE.AnimationClip | null, n: string, t: number) => { const k = find(c, n), o = new THREE.Quaternion(); if (!k) return o.copy(keep.get(n)!); return o.fromArray(Array.from((k as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant().evaluate(t) as ArrayLike<number>)).normalize(); };
  const curves = new Map(names.map((n) => { const k = find(clip, n), I = k ? (k as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant() : null; return [n, Array.from(times, (t) => I ? new THREE.Quaternion().fromArray(Array.from(I.evaluate(t) as ArrayLike<number>)).normalize() : keep.get(n)!.clone())] as const; }));
  const mean = (n: string) => { const l = curves.get(n)!, a = l[0]!, s = [0, 0, 0, 0]; for (const q of l) { const d = q.dot(a) < 0 ? -1 : 1; s[0]! += q.x * d; s[1]! += q.y * d; s[2]! += q.z * d; s[3]! += q.w * d; } return new THREE.Quaternion(...(s as [number, number, number, number])).normalize(); };
  const toward = (q: THREE.Quaternion, c: THREE.Quaternion, k: number) => { const d = c.clone().invert().multiply(q); if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w); const a = 2 * Math.acos(Math.min(1, d.w)), s = Math.sqrt(Math.max(0, 1 - d.w * d.w)); return s < 1e-5 ? q.clone() : c.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(d.x / s, d.y / s, d.z / s), a * k)); };
  const mh = mean('Hips'), mc = mean('Spine2'), ma = Object.fromEntries(['LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm'].map((n) => [n, mean(n)])), rest = (n: string) => at(idle, n, 0), out = new Map(names.map((n) => [n, new Float32Array(N * 4)])), W = new Map<string, THREE.Quaternion>();
  const world = (b: THREE.Object3D) => b.getWorldQuaternion(new THREE.Quaternion()), rq = world(root).invert(), T = new THREE.Quaternion();
  const turn = (b: THREE.Object3D, deg: number) => { b.updateWorldMatrix(true, false); const p = rq.clone().multiply(world(b.parent!)); T.setFromAxisAngle(Z, deg * Math.PI / 180); b.quaternion.premultiply(p.clone().invert().multiply(T).multiply(p)); };
  for (let i = 0; i < N; i++) {
    for (const n of names) bones[n]!.quaternion.copy(curves.get(n)![i]!);
    bones.Hips!.updateWorldMatrix(true, true);
    for (const n of ['Spine', 'LeftUpLeg', 'RightUpLeg', 'LeftFoot', 'RightFoot']) W.set(n, world(bones[n]!));
    bones.Hips!.quaternion.copy(toward(bones.Hips!.quaternion, mh, m.hips));
    bones.Spine2!.quaternion.copy(toward(bones.Spine2!.quaternion, mc, m.chest));
    // what hangs from the hips keeps its direction in the world: the steps stay the steps
    for (const n of ['Spine', 'LeftUpLeg', 'RightUpLeg']) bones[n]!.quaternion.copy(world(bones.Hips!).invert().multiply(W.get(n)!));
    if (m.stance) { turn(bones.LeftUpLeg!, -m.stance); turn(bones.RightUpLeg!, m.stance); bones.Hips!.updateWorldMatrix(true, true); for (const s of ['Left', 'Right']) bones[`${s}Foot`]!.quaternion.copy(world(bones[`${s}Leg`]!).invert().multiply(W.get(`${s}Foot`)!)); }
    if (m.swing < 1) for (const n in ma) { bones[n]!.quaternion.copy(toward(bones[n]!.quaternion, ma[n]!, m.swing)); if (n.endsWith('ForeArm')) bones[n]!.quaternion.slerp(rest(n), 0.45); else bones[n]!.quaternion.slerp(rest(n), 0.3); }
    if (m.arms) { turn(bones.LeftArm!, -m.arms); turn(bones.RightArm!, m.arms); }
    for (const s of ['Left', 'Right']) bones[`${s}Hand`]!.quaternion.slerp(keep.get(`${s}Hand`)!, m.wrists);
    if (m.head) for (const n of ['Neck', 'Head']) bones[n]!.quaternion.slerp(keep.get(n)!, m.head * 0.6);
    if (m.oneArm) for (const n of ['LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand']) bones[n]!.quaternion.slerp(rest(n), m.oneArm);
    for (const n of names) bones[n]!.quaternion.toArray(out.get(n)!, i * 4);
  }
  const tracks = clip.tracks.filter((t) => !names.some((n) => t === find(clip, n))).map((t) => {
    if (t !== find(clip, 'Hips', 'position')) { if (m.pace === 1) return t; const k = t.clone(); k.scale(m.pace); return k; }
    const v = t.values.slice(), n = v.length / 3; let c = 0; for (let i = 0; i < n; i++) c += v[i * 3]! / n; for (let i = 0; i < n; i++) v[i * 3] = c + (v[i * 3]! - c) * m.sway;
    return new THREE.VectorKeyframeTrack(t.name, t.times.map((x) => x * m.pace) as unknown as number[], v as unknown as number[]);
  });
  const slow = times.map((t) => t * m.pace);
  for (const n of names) tracks.push(new THREE.QuaternionKeyframeTrack(find(clip, n)?.name ?? `${B(n)}.quaternion`, slow as unknown as number[], out.get(n)! as unknown as number[]));
  for (const n of names) bones[n]!.quaternion.copy(keep.get(n)!);
  bones.Hips!.position.copy(keepP); root.updateMatrixWorld(true);
  return new THREE.AnimationClip(clip.name, clip.duration * m.pace, tracks);
}
