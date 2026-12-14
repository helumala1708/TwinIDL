import { useEffect, useRef, useState } from 'react';
import registry from '../../../contracts/avatar/identity-controls.json' with { type: 'json' };
import { isAvatarRecord, isOriginal, type AvatarRecord, type Base , masculineRecord } from '../shared/avatarRecord';
import { resolveExpression, resolveIdentity } from '../shared/avatar';
import type { PhotoResult } from '../shared/ipc';
import { hairFromStyle, HAIR_STYLES, type HairSpec } from './avatar/hairStyles';
import { DEFAULT_MATERIALS, type MaterialSpec } from './avatar/materials';
import { AvatarStage, VIEWS, type View } from './avatar/stage';
import { AVATAR_NOTICE, avatarMissing } from './avatar/missing';
import { BASIC } from '../shared/outfit';

type Values = Record<string, number>;
type RGB = [number, number, number];
const CONTROLS = registry.controls;
const GROUPS: { id: string; label: string; regions: string[] }[] = [{ id: 'start', label: 'Start', regions: [] }, { id: 'face', label: 'Face', regions: ['face', 'forehead', 'jaw', 'chin', 'cheeks', 'asymmetry'] }, { id: 'eyes', label: 'Eyes', regions: ['eyes', 'brows'] }, { id: 'nose', label: 'Nose', regions: ['nose'] }, { id: 'mouth', label: 'Lips', regions: ['mouth'] }, { id: 'hair', label: 'Hair', regions: [] }, { id: 'colour', label: 'Colour', regions: [] }, { id: 'body', label: 'Body', regions: [] }, { id: 'motion', label: 'Preview', regions: [] }];
/** Edits that were not saved yet, kept while the user looks at another page. In memory only, and forgotten when somebody else signs in. */
interface Draft { base: Base; fit: Values; residual: number[] | null; edits: Values; likeness: number; materials: MaterialSpec; hair: HairSpec; body: Values; from?: File | null }
let draft: Draft | null = null;
export const forgetDraft = () => { draft = null; };
/** What a hairstyle cannot show is said, not offered. */
const hairLimits = (kind: HairSpec['kind']): Record<string, string> => kind === 'crop' ? { fringe: 'not part of this style' } : kind === 'tousled' ? { fringe: 'not part of this style' } : kind === 'coily' ? { part: 'not part of this style', fringe: 'not part of this style' } : kind === 'bun' ? { lengthScale: 'tied up' } : {};
const EXPRESSIONS: Record<string, Values> = {
  Neutral: {}, 'Eyes closed': { X_BlinkLeft: 1, X_BlinkRight: 1 }, Smile: { X_SmileGentle: 1, X_LidSmileLeft: 0.6, X_LidSmileRight: 0.6 }, 'Jaw open': { X_JawOpen: 1 },
  Oo: { X_LipPucker: 1 }, Ee: { X_MouthWide: 1 }, 'M/B/P': { X_LipPress: 1 }, 'Brows up': { X_BrowInnerUp: 1, X_BrowOuterUpLeft: 1, X_BrowOuterUpRight: 1 }, 'Look aside': { X_LookLeft: 1 },
};
const MOTIONS: Record<string, string | null> = { Still: null, Idle: 'idle', Walk: 'walk', Wave: 'wave', Dance: 'dance' };
const VIEW_LABEL: Record<View, string> = { front: 'Front', threeQuarter: 'Three-quarter', side: 'Side' };
const toHex = (c: RGB) => '#' + c.map((v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055)).toString(16).padStart(2, '0')).join('');
const fromHex = (h: string) => [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }) as RGB;

const BODY_LABELS: Record<string, string> = { height: 'Height', legs: 'Leg length', weight: 'Slim to full', muscle: 'Soft to muscular', shoulders: 'Shoulder width', chest: 'Chest depth', bust: 'Bust', waist: 'Waist', hips: 'Hip width', arms: 'Arms', thighs: 'Thighs', calves: 'Calves' };
const defaultHair = (b: Base | null) => hairFromStyle(b === 'masculine' ? 'textured-waves' : 'shoulder-wavy');

export default function Studio({ initialPhoto, initialBase, onSaved, onBack }: { initialPhoto?: File | null; initialBase?: Base; onSaved?(r: AvatarRecord): void; onBack?(): void } = {}) {
  const [base, setBase] = useState<Base | null>(null);
  const [body, setBody] = useState<Values>({});
  const [saved, setSaved] = useState<AvatarRecord | null | undefined>(undefined);
  const [note, setNote] = useState(''), [group, setGroup] = useState('start'), [saving, setSaving] = useState(false), [zoom, setZoom] = useState(1), [past, setPast] = useState<Draft[]>([]);
  const [auto, setAuto] = useState(false);
  const [hold, setHold] = useState(!!initialPhoto && draft?.from !== initialPhoto);      // a new photograph is measured before the 3D avatar is loaded: both at once is too much for 8 GB
  const host = useRef<HTMLCanvasElement>(null), stage = useRef<AvatarStage | null>(null), file = useRef<HTMLInputElement>(null), bytes = useRef<Uint8Array | null>(null);
  const [status, setStatus] = useState('One moment…');
  const [photo, setPhoto] = useState<string | null>(null);
  const [result, setResult] = useState<PhotoResult | null>(null);
  const [fit, setFit] = useState<Values>({});
  const [residual, setResidual] = useState<number[] | null>(null);
  const [edits, setEdits] = useState<Values>({});
  const [likeness, setLikeness] = useState(1);
  const [materials, setMaterials] = useState<MaterialSpec>(DEFAULT_MATERIALS);
  const [hair, setHair] = useState<HairSpec>(() => hairFromStyle('shoulder-wavy'));
  const [expr, setExpr] = useState('Neutral');
  const [motion, setMotion] = useState('Still');
  const [view, setView] = useState<View>('front');
  const [thumbs, setThumbs] = useState<Partial<Record<View, string>>>({});
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {   // a saved avatar opens as it was left; otherwise the base must be chosen, and is never guessed
    void window.kannamma.loadAvatar().then(async (r) => {
      if (isOriginal(r)) { const own = await window.kannamma.loadPrefs('personal'); r = isAvatarRecord(own) ? own : null; }
      if (isOriginal(r)) r = null;      // Kannamma is never edited here; a personalized companion starts from its own base
      setSaved(r);
      if (draft && (draft.from ?? null) === (initialPhoto ?? null) && (!initialBase || draft.base === initialBase)) { touched.current = true; put(draft); if (initialPhoto) void initialPhoto.arrayBuffer().then((b) => { bytes.current = new Uint8Array(b); setPhoto(URL.createObjectURL(initialPhoto)); }); return; }
      if (initialBase && (initialPhoto || r?.base !== initialBase)) { choose_(initialBase); if (initialPhoto) void initialPhoto.arrayBuffer().then((b) => { bytes.current = new Uint8Array(b); setPhoto(URL.createObjectURL(initialPhoto)); setAuto(true); }); } else if (r) restore(r);
    });
  }, []);
  const put = (d: Draft) => { setFit(d.fit); setResidual(d.residual); setEdits(d.edits); setLikeness(d.likeness); setMaterials(d.materials); setHair(d.hair); setBody(d.body); setBase(d.base); };
  const now: Draft | null = base ? { base, fit, residual, edits, likeness, materials, hair, body } : null, nowRef = useRef(now); nowRef.current = now;
  const touched = useRef(false), lastMark = useRef('');
  useEffect(() => () => { if (touched.current && nowRef.current) draft = { ...nowRef.current, from: initialPhoto ?? null }; }, []);
  /** One step back for each control that was moved, however far it was dragged. */
  const mark = (what: string) => { touched.current = true; const t = what + Math.floor(performance.now() / 4000); if (nowRef.current && what !== lastMark.current.replace(/\d+$/, '') || t !== lastMark.current) { const d = nowRef.current!; setPast((p) => [...p, d].slice(-30)); } lastMark.current = t; };
  const undo = () => { const d = past[past.length - 1]; if (!d) return; setPast(past.slice(0, -1)); lastMark.current = ''; put(d); };
  const restore = (r: AvatarRecord) => {
    setFit(r.identity.weights); setResidual(r.identity.residual); setEdits({}); setLikeness(1); setBody(r.body);
    setMaterials({ ...DEFAULT_MATERIALS, ...(r.materials as Partial<MaterialSpec>) });
    const h = r.hair as Partial<HairSpec>;
    setHair(h.style && HAIR_STYLES[h.style] ? hairFromStyle(h.style, h) : defaultHair(r.base));
    setBase(r.base);
  };
  useEffect(() => {
    if (!base || hold) return;
    let cancelled = false;
    setReady(false);
    const canvas = host.current!;
    AvatarStage.createPerson(canvas, base).then(async (s) => {
      if (cancelled) { s.dispose(); return; }
      await s.person.setOutfit(BASIC);      // a plain outfit: clothes are chosen for a world, later, and only once
      if (cancelled) { s.dispose(); return; }
      stage.current = s;
      s.setDistance(0.92);
      s.setSize(canvas.clientWidth, canvas.clientHeight);
      canvas.dataset.ready = '1';
      setStatus('');
      setReady(true);
    }).catch(async (e) => { const gone = await avatarMissing(); if (!cancelled) setStatus(gone ? AVATAR_NOTICE : `The avatar could not load: ${String(e)}`); });
    const ro = new ResizeObserver(() => stage.current?.setSize(canvas.clientWidth, canvas.clientHeight));
    ro.observe(canvas);
    return () => { cancelled = true; ro.disconnect(); stage.current?.dispose(); stage.current = null; };
  }, [base, hold]);
  useEffect(() => () => { bytes.current = null; }, []);

  // Each system has its own place in the queue, so changing one never touches another. While something is being dragged the avatar follows with every
  // frame it can draw; once the hand rests, the slow and exact parts (expressions, hair, the small pictures) are done.
  const snap = useRef<ReturnType<typeof setTimeout>>(undefined), dirty = useRef(new Set<string>()), pump = useRef(0), drawnHair = useRef<HairSpec | null>(null);
  const after = () => {
    stage.current?.request();
    clearTimeout(snap.current);
    snap.current = setTimeout(() => {
      const s = stage.current;
      if (!s) return;
      if (motion === 'Still' && group !== 'body') setThumbs(Object.fromEntries((Object.keys(VIEWS) as View[]).map((v) => [v, s.shot(220, VIEWS[v]).png])));
      s.canvas.dataset.baked = String(Number(s.canvas.dataset.baked ?? 0) + 1);
    }, 420);
  };
  useEffect(() => () => { clearTimeout(snap.current); clearTimeout(settle.current); cancelAnimationFrame(pump.current); pump.current = 0; }, []);
  const person = () => { const scaled = Object.fromEntries(Object.entries(fit).map(([k, v]) => [k, v * likeness])); return { weights: resolveIdentity(scaled, edits), residual: residual?.map((v) => v * likeness) ?? null }; };
  const cur = useRef({ person, body, hair }); cur.current = { person, body, hair };
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const change = (what: string) => {
    if (!ready) return;
    dirty.current.add(what);
    if (!pump.current) pump.current = requestAnimationFrame(() => {
      pump.current = 0;
      const s = stage.current, c = cur.current;
      if (!s) return;
      if (dirty.current.has('identity')) s.person.dragPerson(c.person());
      if (dirty.current.has('body')) s.person.dragBody(c.body);
      if (dirty.current.has('hair')) hairNow(s);
      for (const w of dirty.current) if (w !== 'hair') rest.current.add(w);
      dirty.current.clear();
      s.request();
      clearTimeout(settle.current);
      settle.current = setTimeout(() => {
        const s2 = stage.current, c2 = cur.current; if (!s2) return;
        if (rest.current.has('identity')) s2.person.setPerson(c2.person());
        if (rest.current.has('body')) { s2.person.setBody(c2.body); if (group !== 'body') s2.frame(); }
        rest.current.clear();
        after();
      }, 260);
    });
  };
  const rest = useRef(new Set<string>());
  const hairNow = (s: AvatarStage) => {
    const h = cur.current.hair, d = drawnHair.current, shape = (x: HairSpec) => JSON.stringify({ ...x, root: 0, color: 0, highlight: 0, highlightAmount: 0 });
    if (d && shape(d) === shape(h)) s.person.setHairColors(h); else s.person.setHair(h);
    drawnHair.current = h;
  };
  useEffect(() => { drawnHair.current = null; if (ready) { stage.current?.person.setBody(body); stage.current?.frame(); stage.current?.person.setHair(hair); stage.current?.person.setPerson(person()); after(); } }, [ready]);
  useEffect(() => change('identity'), [fit, residual, edits, likeness]);
  useEffect(() => change('body'), [body]);
  useEffect(() => change('hair'), [hair]);
  useEffect(() => { if (ready) { stage.current?.person.setMaterials(materials); after(); } }, [ready, materials]);
  useEffect(() => { if (ready) { stage.current?.model.setExpression(resolveExpression(EXPRESSIONS[expr]!)); after(); } }, [ready, expr]);
  useEffect(() => { stage.current?.setYaw(VIEWS[view]); }, [view, ready]);
  /** The body is shown whole while it is shaped; the face is shown close. */
  const place = () => { const s = stage.current; if (!s) return; const whole = motion !== 'Still' ? [2.1, -0.24] : group === 'body' ? [4.9, -0.5] : [0.92, 0]; s.setDistance(whole[0]! / zoom); s.lift = whole[1]!; s.request(); };
  useEffect(() => { if (!ready) return; if (group !== 'body') stage.current?.frame(); place(); if (motion === 'Still') after(); }, [group, zoom, ready]);
  useEffect(() => {   // animation: the render loop runs only while something moves
    const s = stage.current;
    if (!ready || !s) return;
    s.person.play(MOTIONS[motion] ?? null);
    place();
    if (motion === 'Still') { s.person.tick(1 / 60); after(); return; }
    let raf = 0, last = performance.now();
    const loop = (t: number) => { s.person.tick(Math.min((t - last) / 1000, 1 / 20)); last = t; s.render(); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [ready, motion]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  // where a companion without a photograph starts; a photograph replaces it
  const first = (b: Base | null) => { const r = b === 'masculine' ? masculineRecord() : null; return { fit: r?.identity.weights ?? {}, mats: { ...DEFAULT_MATERIALS, ...(r?.materials as Partial<MaterialSpec> | undefined) } }; };
  const resetAll = () => { mark('reset'); if (result?.ok || !Object.keys(saved?.identity.weights ?? {}).length) { setEdits({}); setLikeness(1); } else setEdits({}); if (!photo) { setFit(first(base).fit); setResidual(null); setEdits({}); setMaterials(first(base).mats); setHair(defaultHair(base)); } setBody({}); };
  const reset = () => { setResult(null); setFit(first(base).fit); setResidual(null); setEdits({}); setLikeness(1); setMaterials(first(base).mats); setHair(defaultHair(base)); setBody({}); };
  const choose_ = (b: Base) => { if (b === base) return; setBase(b); setFit(first(b).fit); setResidual(null); setEdits({}); setResult(null); setBody({}); setMaterials(first(b).mats); setHair(defaultHair(b)); setPast([]); if (bytes.current) setStatus('The base changed. Press Regenerate to fit the photograph to it.'); };
  const lock = useRef(false);
  const save = async () => {
    const pr = stage.current?.person;
    if (!pr || !base || lock.current) return;      // a double click saves once
    lock.current = true; setSaving(true);
    document.documentElement.dataset.saves = String(Number(document.documentElement.dataset.saves ?? 0) + 1);      // read by the tests
    clearTimeout(settle.current); rest.current.clear(); dirty.current.clear();
    pr.setPerson(person()); pr.setBody(body); pr.setHair(hair); pr.setMaterials(materials);      // exactly what is on the sliders, even if they moved a moment ago
    const latest = await window.kannamma.loadAvatar(), worn = latest?.base === base && latest.provider !== 'kannamma' ? latest.outfit : saved?.base === base ? saved.outfit : null;      // the world may have been changed meanwhile
    const r = { ...pr.record(), ...(saved?.base === base && saved.movement ? { movement: saved.movement } : {}), outfit: worn ?? (base === 'masculine' ? masculineRecord().outfit : {}) };
    await window.kannamma.saveAvatar(r).then(() => { setSaved(r); touched.current = false; draft = null; setNote('Saved. The photograph is not part of it.'); onSaved?.(r); }).catch(() => setNote('That could not be saved. Please try again.')).finally(() => { lock.current = false; setSaving(false); });
  };
  const forget = async () => { if (await window.kannamma.deleteAvatar()) { setSaved(null); setNote('Saved avatar deleted.'); } else setNote('The saved avatar could not be deleted.'); };
  const generate = async () => {
    if (!bytes.current || !base) return;
    setBusy(true);
    setStatus('Measuring the photograph on this computer…');
    const r = await window.kannamma.analysePhoto(bytes.current, base).catch((): PhotoResult => ({ ok: false, error: 'The photo analysis could not start.' }));
    setBusy(false);
    setResult(r);
    setStatus(r.ok ? '' : r.error);
    if (!r.ok) return;
    const p = r.person;
    touched.current = true;
    setFit(p.identity.weights); setResidual(p.identity.residual); setEdits({}); setLikeness(1);
    setMaterials({ ...DEFAULT_MATERIALS, ...p.materials });
    const h = p.hair;
    setHair(h.visible && h.style ? hairFromStyle(base === 'masculine' && h.style === 'short-wavy' ? 'textured-waves' : h.style, { root: h.root!, color: h.color!, highlight: h.highlight!, highlightAmount: h.highlightAmount!, ...h.fine }) : hairFromStyle(base === 'masculine' ? 'crop' : 'bun', h.color ? { root: h.root!, color: h.color, highlight: h.highlight!, highlightAmount: h.highlightAmount! } : {}));
  };
  const choose = async (f: File | undefined) => {
    if (!f) return;
    bytes.current = new Uint8Array(await f.arrayBuffer());
    setPhoto(URL.createObjectURL(f));
    reset();
    await generate();
  };
  const clearPhoto = () => { bytes.current = null; if (file.current) file.current.value = ''; setPhoto(null); reset(); setStatus(''); };
  useEffect(() => { if (auto && base) { setAuto(false); void generate().finally(() => setHold(false)); } }, [auto, base]);
  const drag = useRef<{ x: number; yaw: number } | null>(null);
  const p = result?.ok ? result.person : null;
  const say = (v: number, min: number, max: number, home: number) => min < 0 || home === 0 ? `${Math.round(v * 100)}` : `${Math.round(v * 100)}%`;
  /** A slider with its value and its own way back. `no`: why the avatar cannot do this, then it is disabled and says so. */
  const slide = (label: string, v: number, min: number, max: number, set: (v: number) => void, note = '', key = label, home = 0, no = '') => <div className="slider" key={key} data-off={no || undefined}>
    <label><span>{label}</span><input type="range" data-key={key} min={min} max={max} step="any" value={v} disabled={!!no} aria-valuetext={say(v, min, max, home)} onChange={(e) => { mark(key); set(Number(e.target.value)); }} onKeyDown={(e) => { const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (k) { e.preventDefault(); mark(key); set(Math.min(max, Math.max(min, v + k * (max - min) / 50))); } }} /><em title={no || note}>{no || (say(v, min, max, home) + (note ? ` ${note}` : ''))}</em></label>
    <button type="button" className="undo1" aria-label={`Reset ${label}`} title={`Reset ${label}`} disabled={!!no || Math.abs(v - home) < 0.005} onClick={() => { mark(key + '!'); set(home); }}>{'\u21ba'}</button></div>;
  const shape = HAIR_STYLES[hair.style]!.shape;

  if (saved === undefined) return <main><p>Loading…</p></main>;
  if (!base) return <main id="base-choice"><h1>Who would you like to create?</h1><p>You choose it; it is never worked out from a photograph. You can change it later.</p>
    <div className="row">{(['feminine', 'masculine'] as const).map((b) => <button key={b} className="primary" data-base={b} onClick={() => { choose_(b); }}>{b === 'feminine' ? 'Feminine' : 'Masculine'}</button>)}</div></main>;
  const lim = hairLimits(shape.kind), paint = (k: string, label: string, value: RGB, set: (c: RGB) => void, home: RGB) => <span className="paint" key={k}><label><input type="color" data-color={k} value={toHex(value)} onChange={(e) => { mark(k); set(fromHex(e.target.value)); }} /> {label}</label>{toHex(value) !== toHex(home) && <button type="button" className="undo1" aria-label={`Reset ${label}`} title={`Reset ${label}`} onClick={() => { mark(k + '!'); set(home); }}>{'↺'}</button>}</span>;
  const mats0 = first(base).mats, hair0 = hairFromStyle(hair.style), face = (c: (typeof CONTROLS)[number]) => slide(c.label, Math.max(-1, Math.min(1, (fit[c.key] ?? 0) * likeness + (edits[c.key] ?? 0))), -1, 1, (v) => setEdits((e) => ({ ...e, [c.key]: v - (fit[c.key] ?? 0) * likeness })), '', c.key, Math.max(-1, Math.min(1, (fit[c.key] ?? 0) * likeness)));
  const keys: Record<string, string> = { ...Object.fromEntries(GROUPS.map((g) => [g.id, CONTROLS.filter((c) => g.regions.includes(c.region)).map((c) => c.key).join(' ')])), body: Object.keys(BODY_LABELS).map((k) => 'body-' + k).join(' ') };
  return <div className={photo ? 'studio with-photo' : 'studio'}>
    <section className="card compare">
      {photo && <figure><img src={photo} alt="Your photograph" /><figcaption>Original photograph</figcaption></figure>}
      <figure>
        <canvas key={base} id="avatar" ref={host} onPointerDown={(e) => { drag.current = { x: e.clientX, yaw: stage.current?.yaw ?? 0 }; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { if (drag.current) stage.current?.setYaw(drag.current.yaw - (e.clientX - drag.current.x) * 0.5); }} onPointerUp={() => { drag.current = null; }} onWheel={(e) => setZoom((z) => Math.min(2.2, Math.max(0.6, z * (e.deltaY < 0 ? 1.1 : 0.91))))} />
        <figcaption>Drag to turn, scroll to zoom</figcaption>
      </figure>
      <div className="thumbs">{(Object.keys(VIEWS) as View[]).map((v) => <button key={v} aria-pressed={view === v} onClick={() => { setView(v); stage.current?.setYaw(VIEWS[v]); }}>
        {thumbs[v] && <img src={thumbs[v]} alt="" />}{VIEW_LABEL[v]}</button>)}<span className="grow" /><button aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.6, z / 1.2))}>−</button><button aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(2.2, z * 1.2))}>+</button></div>
    </section>

    <section className="card panel">
      <div className="panelhead"><h1>Appearance</h1><span className="grow" /><button id="undo" disabled={!past.length} onClick={undo}>Undo</button><button id="reset-appearance" onClick={resetAll}>Reset appearance</button></div>
      <div className="tabs" role="tablist" aria-label="What to change">{GROUPS.map((g) => <button key={g.id} role="tab" data-group={g.id} data-controls={keys[g.id]} aria-selected={group === g.id} onClick={() => setGroup(g.id)}>{g.label}</button>)}</div>
      <div className="scroll">
      <div hidden={group !== 'start'}>
        <div className="row" role="group" aria-label="Base">{(['feminine', 'masculine'] as const).map((b) => <button key={b} className="chip" data-base={b} aria-pressed={b === base} disabled={busy} onClick={() => choose_(b)}>{b === 'feminine' ? 'Feminine' : 'Masculine'}</button>)}</div>
        <p className="status">This page is about the person. Clothes come with the world you choose.</p>
        <div className="row">
          <input ref={file} id="photo" type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void choose(e.target.files?.[0])} />
          <button className="primary" disabled={busy} onClick={() => file.current?.click()}>Choose photograph</button>
          <button disabled={busy || !photo} onClick={() => void generate()}>Regenerate</button>
          <button disabled={busy || !photo} onClick={clearPhoto}>Remove photograph</button>
        </div>
        <p className="status">Use only a photograph of yourself, or of someone who has agreed. It stays in memory on this computer and is not saved. Resemblance has not been tested with real people.</p>
        {slide('Likeness', likeness, 0, 1.5, setLikeness, '', 'Likeness', 1, Object.keys(fit).length || residual ? '' : 'needs a photograph')}
        {p && <>
          {p.warnings.map((w) => <p key={w} className="warn">{w}</p>)}
          {!p.hair.visible && <p className="warn">No hair could be seen. The style shown is a placeholder: please choose one.</p>}
          {p.hair.visible && <p className={p.hair.certainty === 'likely' ? 'status' : 'warn'}>{p.hair.certainty === 'likely' ? 'Closest hairstyle' : p.hair.certainty === 'uncertain' ? 'Hairstyle uncertain. Best match' : 'Hairstyle not recognised. Nearest guess'}: {HAIR_STYLES[p.hair.style!]?.label}</p>}
          {p.hair.visible && <div className="row" id="hair-alternatives">{[p.hair.style!, ...(p.hair.alternatives ?? []).filter((a) => p.hair.certainty !== 'likely' || a.p >= 0.08).map((a) => a.style)].slice(0, 4).map((k) => <button key={k} className="chip" aria-pressed={hair.style === k} onClick={() => setHair({ ...hairFromStyle(k), root: hair.root, color: hair.color, highlight: hair.highlight, highlightAmount: hair.highlightAmount, ...p.hair.fine })}>{HAIR_STYLES[k]?.label}</button>)}</div>}
          <details><summary>What could not be measured</summary><ul>{p.cannotEstimate.map((c) => <li key={c}>{c}</li>)}
            {p.proportions.filter((q) => q.reliability === 'not reliable').map((q) => <li key={q.name}>{q.label}</li>)}</ul></details>
        </>}
        <div className="row"><button disabled={!Object.keys(edits).length} onClick={() => { mark('edits'); setEdits({}); }}>Reset all adjustments</button><button disabled={!saved} onClick={() => void forget()}>Delete my companion</button></div>
      </div>
      {GROUPS.filter((g) => g.regions.length).map((g) => <div key={g.id} hidden={group !== g.id}>{g.regions.map((r) => <fieldset key={r}><legend>{r === 'asymmetry' ? 'Left and right' : r}</legend>{CONTROLS.filter((c) => c.region === r).map(face)}</fieldset>)}
        {g.id === 'eyes' && <><fieldset><legend>Colour</legend><div className="row">{paint('iris', 'Eyes', materials.iris, (c) => setMaterials((m) => ({ ...m, iris: c })), mats0.iris)}{paint('brow', 'Brows', materials.brow, (c) => setMaterials((m) => ({ ...m, brow: c })), mats0.brow)}{paint('lash', 'Lashes', materials.lash, (c) => setMaterials((m) => ({ ...m, lash: c })), mats0.lash)}</div>{slide('Brow density', materials.browDensity, 0.2, 1, (v) => setMaterials((m) => ({ ...m, browDensity: v })), '', 'Brow density', 1)}</fieldset></>}</div>)}
      <div hidden={group !== 'hair'}>
        <label className="pick"><span>Style</span><select id="hair" value={hair.style} onChange={(e) => { mark('style'); setHair({ ...hairFromStyle(e.target.value), root: hair.root, color: hair.color, highlight: hair.highlight, highlightAmount: hair.highlightAmount }); }}>
          {Object.entries(HAIR_STYLES).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}</select></label>
        <div className="row">{([['root', 'Roots'], ['color', 'Colour'], ['highlight', 'Highlights']] as const).map(([k, l]) => paint('hair-' + k, l, hair[k], (c) => setHair((h) => ({ ...h, [k]: c })), hair0[k]))}</div>
        {slide('Highlight amount', hair.highlightAmount, 0, 1, (v) => setHair((h) => ({ ...h, highlightAmount: v })), '', 'highlightAmount', hair0.highlightAmount)}
        {slide('Length', hair.lengthScale, 0.6, 1.3, (v) => setHair((h) => ({ ...h, lengthScale: v })), '', 'lengthScale', 1, lim.lengthScale)}
        {slide('Volume', hair.volumeScale, 0.5, 2, (v) => setHair((h) => ({ ...h, volumeScale: v })), '', 'volumeScale', 1)}
        {slide('Density', hair.density / shape.density, 0.6, 1.4, (v) => setHair((h) => ({ ...h, density: shape.density * v })), '', 'density', 1)}
        {slide('Part', hair.part, -1, 1, (v) => setHair((h) => ({ ...h, part: v })), '', 'part', shape.part, lim.part)}
        {slide('Fringe', hair.fringe, 0, 1, (v) => setHair((h) => ({ ...h, fringe: v })), '', 'fringe', shape.fringe, lim.fringe)}
        {slide('Hairline', hair.hairline, -1, 1, (v) => setHair((h) => ({ ...h, hairline: v })), '', 'hairline', 0)}
      </div>
      <div hidden={group !== 'colour'}>
        <div className="row">{paint('skin', 'Skin', materials.skin, (c) => setMaterials((m) => ({ ...m, skin: c })), mats0.skin)}{paint('lips', 'Lips', materials.lips, (c) => setMaterials((m) => ({ ...m, lips: c })), mats0.lips)}{paint('lipstick', 'Lipstick', materials.lipstick ?? [0.35, 0.04, 0.06], (c) => setMaterials((m) => ({ ...m, lipstick: c, lipstickAmount: m.lipstickAmount || 0.8 })), [0.35, 0.04, 0.06])}</div>
        {slide('Lipstick', materials.lipstickAmount, 0, 1, (v) => setMaterials((m) => ({ ...m, lipstick: m.lipstick ?? [0.35, 0.04, 0.06], lipstickAmount: v })))}
        {slide('Facial hair', materials.beard, 0, 1, (v) => setMaterials((m) => ({ ...m, beard: v })), '', 'beard', mats0.beard)}
        {slide('Blush', materials.blush, 0, 1, (v) => setMaterials((m) => ({ ...m, blush: v })), '', 'blush', mats0.blush)}
        {slide('Freckles', materials.freckles, 0, 1, (v) => setMaterials((m) => ({ ...m, freckles: v })), '', 'freckles', mats0.freckles)}
      </div>
      <div hidden={group !== 'body'}>{Object.entries(BODY_LABELS).map(([k, l]) => slide(l, body[k] ?? 0, -1, 1, (v) => setBody((b) => ({ ...b, [k]: v })), '', 'body-' + k))}
        <div className="row"><button disabled={!Object.values(body).some(Boolean)} onClick={() => { mark('body!'); setBody({}); }}>Reset body</button></div></div>
      <div hidden={group !== 'motion'}><p className="status">Only a look at how they move. Nothing here is saved.</p>
        <div className="row">{Object.keys(EXPRESSIONS).map((e) => <button key={e} className="chip" aria-pressed={e === expr} onClick={() => setExpr(e)}>{e}</button>)}</div>
        <div className="row">{Object.keys(MOTIONS).map((m) => <button key={m} className="chip" aria-pressed={m === motion} onClick={() => setMotion(m)}>{m}</button>)}</div></div>
      </div>
    </section>
    <footer className="bottombar">{onBack ? <button id="back" onClick={onBack} disabled={saving}>Back</button> : <span />}<p role="status">{note || status}</p>
      <button id="save-avatar" className="primary" disabled={busy || !ready || saving} aria-busy={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save & Continue →'}</button></footer>
  </div>;
}
