import { hairFromStyle, type HairSpec } from '../src/renderer/avatar/hairStyles';
import type { MaterialSpec } from '../src/renderer/avatar/materials';
import { AvatarStage } from '../src/renderer/avatar/stage';

type Job = { op: string; body?: Record<string, number>; outfit?: import('../src/renderer/avatar/wardrobe').Outfit; light?: { az: number; el: number; key: number; fill: number; warm: number } | null; hair?: Partial<HairSpec> & { style: string }; materials?: Partial<MaterialSpec>; residual?: number[] | null; clip?: string | null; time?: number; loops?: number; y?: number; fps?: number; match?: string | null; tests?: { id: string; expression: Record<string, number> }[]; views?: number[]; people?: Record<string, { weights: Record<string, number>; residual?: number[] | null }>; weights?: Record<string, number>; expression?: Record<string, number>; yaw?: number; px?: number; on?: boolean; distance?: number; names?: string[]; data?: Record<string, number[][]>; pitch?: number; roll?: number; fov?: number; rgb?: [number, number, number] };
const w = window as unknown as { usePerson(base?: 'feminine' | 'masculine'): Promise<void>; ready: Promise<void>; bench(j: Job): Promise<unknown> };
let s: AvatarStage;
const canvas = () => document.getElementById('c') as HTMLCanvasElement;
let start: Promise<void> | null = null;
Object.defineProperty(w, 'ready', { get: () => (start ??= AvatarStage.create(canvas()).then((x) => { s = x; })) });
w.usePerson = (base: 'feminine' | 'masculine' = 'feminine') => (start = AvatarStage.createPerson(canvas(), base).then((x) => { s = x; }));
w.bench = async (j) => {
  switch (j.op) {
    case 'identity': return s.model.setIdentity(j.weights ?? {});
    case 'expression': s.model.setExpression(j.expression ?? {}); return null;
    case 'shot': return s.shot(j.px ?? 640, j.yaw ?? 0, j);
    case 'override': s.model.overridePositions(j.data ?? {}); return null;
    case 'distance': s.setDistance(j.distance ?? 1.25); return null;
    case 'clay': s.model.setClay(!!j.on); return null;
    case 'hair': s.model.setHairVisible(!!j.on); return null;
    case 'faceOnly': s.model.setFaceOnly(!!j.on); return null;
    case 'tint': s.model.setSkinTint(j.rgb ?? [1, 1, 1]); return null;
    case 'hash': return s.model.hash();
    case 'originalHash': return s.model.originalHash();
    case 'snapshot': return Object.fromEntries((j.names ?? []).map((n) => [n, s.model.snapshot(n)]));
    case 'leaks': {   // visible marker pixels for every person x expression x view
      s.model.setHairVisible(false);
      s.model.setMarker(j.match!);
      const out: Record<string, Record<string, number[]>> = {};
      for (const [who, w] of Object.entries(j.people!)) {
        const st = s.model.setIdentity(w.weights, !!j.on, w.residual ?? null);
        out[who] = { scale: [st.scale], minDet: [st.minDet] };
        for (const t of j.tests!) { s.model.setExpression(t.expression); out[who]![t.id] = (j.views ?? [0]).map((v) => s.countMarker(512, v)); }
      }
      s.model.setMarker(null); s.model.setExpression({}); s.model.setIdentity({});
      return out;
    }
    case 'hairDebug': s.model.hairDebug(j.match!); return null;
    case 'background': s.setBackground(j.rgb ?? null); return null;
    case 'light': s.setLight(j.light ?? null); return null;
    case 'person': return s.person.setPerson({ weights: j.weights ?? {}, residual: j.residual }, !j.on);
    case 'hairStyle': s.person.setHair(hairFromStyle(j.hair!.style, j.hair)); return { ...s.person.hair!.stats };
    case 'body': s.person.setBody(j.body ?? {}); s.frame(); return null;
    case 'outfit': await s.person.setOutfit(j.outfit ?? {}); return null;
    case 'frame': s.frame(); return null;
    case 'materials': s.person.setMaterials(j.materials ?? {}); return null;
    case 'points': return Array.from(s.person.points());
    case 'simulate': {   // plays a clip at a fixed step and checks the hair every frame
      const p = s.person, dt = 1 / (j.fps ?? 60);
      p.play(j.clip ?? null);
      let hand = 0, before = 0, maxDeg = 0, handFrames = 0, torso = 0, clear = 0, cuts = 0, root = 0, stretch = 0, jump = 0, ms = 0, n = 0, prev: number[] | null = null;
      for (let t = 0; t < (j.loops ? j.loops * p.clipLength(j.clip ?? '') : j.time ?? 1); t += dt, n++) {
        p.tick(dt);
        ms += p.hair!.stats.ms;
        { const a = p.guard?.stats; if (a) { hand = Math.max(hand, a.insideAfter); before = Math.max(before, a.insideBefore); handFrames += a.insideAfter > 0 ? 1 : 0; maxDeg = Math.max(maxDeg, a.degL, a.degR); } }
        torso = Math.max(torso, p.hair!.torsoDepth());
        const q = p.hair!.inspect(), e = q.H;
        clear = Math.max(clear, p.hair!.clearance());
        q.rest.forEach((r, g) => {
          for (let k = 0; k < q.np; k++) {
            const i = (g * q.np + k) * 3, x = r[k * 3]!, y = r[k * 3 + 1]!, z = r[k * 3 + 2]!;
            if (k === 0) root = Math.max(root, Math.hypot(q.pos[i]! - (e[0]! * x + e[4]! * y + e[8]! * z + e[12]!), q.pos[i + 1]! - (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!), q.pos[i + 2]! - (e[2]! * x + e[6]! * y + e[10]! * z + e[14]!)));
            else { const a = Math.hypot(x - r[k * 3 - 3]!, y - r[k * 3 - 2]!, z - r[k * 3 - 1]!), b = Math.hypot(q.pos[i]! - q.pos[i - 3]!, q.pos[i + 1]! - q.pos[i - 2]!, q.pos[i + 2]! - q.pos[i - 1]!); if (a > 1e-4) stretch = Math.max(stretch, Math.abs(b / a - 1)); }
          }
        });
        if (p.hair!.cut) cuts++;
        if (prev && !p.hair!.cut) { const m = q.H, P = q.pos; for (let i = 0; i < P.length; i += 3) { const x = P[i]! - m[12]!, y = P[i + 1]! - m[13]!, z = P[i + 2]! - m[14]!; P[i] = m[0]! * x + m[1]! * y + m[2]! * z; P[i + 1] = m[4]! * x + m[5]! * y + m[6]! * z; P[i + 2] = m[8]! * x + m[9]! * y + m[10]! * z; }
          const d: number[] = []; for (let i = 0; i < prev.length; i += 27) d.push(Math.hypot(q.pos[i]! - prev[i]!, q.pos[i + 1]! - prev[i + 1]!, q.pos[i + 2]! - prev[i + 2]!)); d.sort((a, b) => a - b); jump = Math.max(jump, d[Math.floor(d.length * 0.99)]!); }
        prev = p.hair!.inspect().pos; { const m = q.H, P = prev.slice(); for (let i = 0; i < P.length; i += 3) { const x = P[i]! - m[12]!, y = P[i + 1]! - m[13]!, z = P[i + 2]! - m[14]!; prev[i] = m[0]! * x + m[1]! * y + m[2]! * z; prev[i + 1] = m[4]! * x + m[5]! * y + m[6]! * z; prev[i + 2] = m[8]! * x + m[9]! * y + m[10]! * z; } }
      }
      return { clip: j.clip, handInSkirt: hand, handBefore: before, handFrames, armDeg: +maxDeg.toFixed(1), where: p.hair!.where, torsoMm: +torso.toFixed(2), cuts, visible: p.hair!.group.visible && p.hair!.group.children.every((o) => o.visible), finite: p.hair!.inspect().pos.every(Number.isFinite), frames: n, skullMm: +clear.toFixed(2), rootMm: +(root * 1000).toFixed(4), stretchPct: +(stretch * 100).toFixed(2), p99StepMm: +(jump * 1000).toFixed(1), hairMs: +(ms / n).toFixed(2) };
    }
    case 'playclip': s.person.play(j.clip ?? null); return null;
    case 'advance': s.person.tick(j.time ?? 1 / 30); return null;
    case 'rest': s.person.play(null); s.person.tick(1 / 60); return null;
    case 'aimX': s.aimX(j.y ?? 0); return null;
    case 'offsetY': s.lift = j.y ?? 0; return null;
    case 'clips': return s.person.clipNames;
    case 'names': return s.model.expressionNames;
    default: throw new Error(`unknown op ${j.op}`);
  }
};

// ------------------------------------------------------------------ rooms
let world: import('../src/renderer/three/world').World | null = null;
(window as unknown as Record<string, unknown>).roomBench = async (j: { theme: string; base?: 'feminine' | 'masculine'; w?: number; h?: number; spot?: string; clip?: string; seconds?: number; cam?: [number, number, number]; target?: [number, number, number]; empty?: boolean; outfit?: import('../src/renderer/avatar/wardrobe').Outfit; hair?: string; mood?: string }) => {
  const { World } = await import('../src/renderer/three/world'), { THEMES } = await import('../src/shared/theme');
  world ??= new World(canvas());
  world.renderer.setPixelRatio(1);
  if (world.canvas.dataset.scene !== j.theme) world.setTheme(THEMES[j.theme as 'muse']);
  if (!j.empty && world.actor?.avatar.base !== (j.base ?? 'feminine')) {
    const { createCharacter } = await import('../src/renderer/life/character'), { host } = await import('../src/renderer/life/host'), { emptyRecord } = await import('../src/shared/avatarRecord');
    const pending = await createCharacter({ ...emptyRecord(j.base ?? 'feminine'), ...(j.hair ? { hair: { style: j.hair } } : {}) }, world.camera); world.setAvatar(pending, (st) => host.direct(pending, st));
  }
  if (j.outfit && world.actor) await (world.actor.avatar as import('../src/renderer/life/character').PersonCharacter).person.setOutfit(j.outfit);
  const W = j.w ?? 1280, H = j.h ?? 720;
  world.resize(W, H); world.resetCamera();
  if (j.cam) world.camera.position.set(...j.cam);
  if (j.target) world.controls.target.set(...j.target);
  if (j.mood && world.actor) world.actor.director.setMood(j.mood as never);
  if (j.spot) { void world.actor?.walkTo(j.spot); for (let i = 0; i < 600 && world.actor?.activity === 'walk'; i++) world.step(1 / 30); }
  if (j.clip) void world.actor?.gesture(j.clip, 30);
  for (let t = 0; t < (j.seconds ?? 1); t += 1 / 30) world.step(1 / 30);
  const t0 = performance.now(); for (let i = 0; i < 20; i++) world.step(1 / 60); const ms = (performance.now() - t0) / 20;
  const i = world.renderer.info;
  return { png: canvas().toDataURL('image/png'), calls: i.render.calls, triangles: i.render.triangles, textures: i.memory.textures, geometries: i.memory.geometries, cpuMs: +ms.toFixed(1), at: world.actor?.position };
};
