import * as THREE from 'three';
import { hello, sentenceCues, visemes, wordCues } from '../src/shared/reactions.ts';
import { Nav } from '../src/renderer/life/nav.ts';
import { emptyRecord, isAvatarRecord } from '../src/shared/avatarRecord.ts';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { EXPRESSION_KEYS, IDENTITY_KEYS, resolveExpression, resolveIdentity } from '../src/shared/avatar.ts';
import { normalise, wear } from '../src/shared/outfit.ts';
import { THEME_IDS, THEMES } from '../src/shared/theme.ts';
import { picked } from '../src/shared/items.ts';

const dir = new URL('../../contracts/', import.meta.url);
const read = (f: string) => JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false });
for (const f of readdirSync(dir)) if (f.endsWith('.schema.json')) ajv.addSchema(read(f));
const run = (id: string, data: unknown) => { const v = ajv.getSchema(`kannamma/${id}`)!; return { ok: v(data), errors: v.errors }; };
const accept = (id: string, d: unknown) => { const r = run(id, d); assert.ok(r.ok, JSON.stringify(r.errors)); };
const reject = (id: string, d: unknown) => assert.equal(run(id, d).ok, false);

const avatar = () => ({
  schemaVersion: 1, avatarId: 'a1', base: { kind: 'feminine', assetVersion: 'h5' },
  identity: { values: { 'jaw.width': 0.4 } as Record<string, number>, userOffsets: {}, provenance: { method: 'manual', pipelineVersion: '0', photoCount: 0, fitResidual: null } },
  appearance: { skin: { tone: '#a0705a', undertone: 'warm' }, eyes: { irisColor: '#3a2418' }, brows: { color: '#1a1010', styleId: 'x' }, hair: { styleId: 'x', color: '#1a1010', highlight: null } },
  body: { height: 0.5, build: 0.5, shoulders: 0.5, waist: 0.5, hips: 0.5 }, stylization: { strength: 0.5 },
});
const luminance = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i]!, 0);
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };

test('registry matches the audited H5 asset', () => {
  const c = read('avatar/expression-controls.json').controls as { mesh: string; drivenByApprovedRuntime: boolean }[];
  assert.equal(c.length, 41);
  assert.equal(c.filter((x) => x.mesh === 'K_Body').length, 37);
  assert.equal(c.filter((x) => x.drivenByApprovedRuntime).length, 13);
});
test('identity and expression key spaces are disjoint', () => {
  for (const k of IDENTITY_KEYS) assert.ok(!EXPRESSION_KEYS.has(k));
  assert.throws(() => resolveIdentity({ X_JawOpen: 1 }));
  assert.throws(() => resolveExpression({ 'jaw.width': 1 }));
});
test('expression-state schema and code agree on the drivable controls', () => {
  assert.deepEqual(Object.keys(read('expression-state.schema.json').properties.weights.properties).sort(), [...EXPRESSION_KEYS].sort());
});
test('static lip shapes, aliases and correctives cannot be driven directly', () => {
  for (const k of ['X_LipOptA', 'X_V_MBP', 'X_BlinkLeftMid']) assert.throws(() => resolveExpression({ [k]: 1 }));
});
test('identity adds user offsets, clamps, and is frozen', () => {
  const v = resolveIdentity({ 'jaw.width': 0.8 }, { 'jaw.width': 0.5, 'chin.width': -0.2 });
  assert.deepEqual({ ...v }, { 'jaw.width': 1, 'chin.width': -0.2 });
  assert.ok(Object.isFrozen(v));
  assert.throws(() => resolveIdentity({ 'jaw.width': NaN }));
});
test('blink correctives are derived', () => {
  assert.equal(resolveExpression({ X_BlinkLeft: 0.5 })['X_BlinkLeftMid'], 1);
  assert.equal(resolveExpression({ X_BlinkLeft: 1 })['X_BlinkLeftMid'], 0);
});
test('sideways gaze fades out as the lids close', () => {
  assert.equal(resolveExpression({ X_BlinkLeft: 1, X_LookLeft: 1 })['X_LookLeft'], 0);
  assert.equal(resolveExpression({ X_LookLeft: 0.6 })['X_LookLeft'], 0.6);
});
test('avatar schema accepts identity and rejects expression, theme or outfit data', () => {
  accept('avatar-parameters', avatar());
  for (const extra of ['themeId', 'expression', 'garments']) reject('avatar-parameters', { ...avatar(), [extra]: 'x' });
  const a = avatar();
  a.identity.values['X_JawOpen'] = 1;
  reject('avatar-parameters', a);
});
for (const id of THEME_IDS) test(`theme ${id}: valid, cannot carry identity, readable`, () => {
  const t = THEMES[id];
  accept('theme', t);
  for (const k of ['identity', 'face', 'skin', 'hair', 'body', 'appearance']) reject('theme', { ...t, [k]: {} });
  for (const bg of [t.ui.surface, t.ui.surfaceAlt]) for (const fg of [t.ui.text, t.ui.textMuted]) assert.ok(contrast(fg, bg) >= 4.5, `${fg} on ${bg}: ${contrast(fg, bg).toFixed(2)}`);
  assert.ok(contrast(t.ui.accent, t.ui.onAccent) >= 4.5, `accent ${contrast(t.ui.accent, t.ui.onAccent).toFixed(2)}`);
});
test('themes span fierce to soft', () => assert.deepEqual(THEME_IDS.map((i) => THEMES[i].fierceness), [5, 4, 3, 2, 1]));
test('interruption defaults match the agreed proposal', () => {
  const d = read('interruption-defaults.json');
  accept('interruption-preferences', d);
  assert.deepEqual([d.maxUnsolicitedPerHour, d.routineCooldownMinutes, d.meetingLeadMinutes, d.repeatAfterDismissal, d.urgentAlerts.authorized], [2, 30, 5, false, false]);
});
test('user profile validates and refuses credentials', () => {
  const p = {
    schemaVersion: 1, userId: 'u', displayName: 'A', locale: 'en', timeZone: 'UTC', themeId: 'muse', interruption: read('interruption-defaults.json'),
    companion: { name: 'K', voice: { engine: 'system', voiceId: null, rate: 1, pitch: 1 }, personality: 'calm', activeAvatarId: null },
    privacy: { cameraEnabled: false, microphoneEnabled: false, keepSourcePhoto: false, foregroundAppAwareness: true },
  };
  accept('user-profile', p);
  for (const k of ['password', 'token', 'photo']) reject('user-profile', { ...p, [k]: 'x' });
});
test('events carry only the actions for their category', () => {
  const e = (payload: object) => ({ eventId: 'e', dedupeKey: 'd', createdAt: '2026-01-01T00:00:00Z', dueAt: null, userInitiated: false, priority: 'medium', title: 't', payload });
  accept('companion-event', e({ category: 'task', taskId: 't', actions: ['complete', 'snooze', 'reschedule'] }));
  reject('companion-event', e({ category: 'task', taskId: 't', actions: ['join', 'snooze', 'dismiss'] }));
});

test('every garment a theme names is a real asset for both bases', () => {
  const classic = ['classic-cardigan', 'classic-top', 'classic-skirt', 'classic-tights', 'classic-loafers', 'classic-necklace', 'classic-bangles', 'classic-studs'];
  for (const [base, dirname] of [['feminine', 'neutral'], ['masculine', 'masculine']] as const) {
    const d = new URL(`../../assets/${dirname}/wardrobe/`, import.meta.url), files = new Set(readdirSync(d));
    for (const c of JSON.parse(readFileSync(new URL('catalogue.json', d), 'utf8')) as { id: string; triangles: number }[]) { assert.ok(files.has(`${c.id}.kgm`), c.id); assert.ok(c.triangles > 100, c.id); }
    for (const id of THEME_IDS) for (const i of [...THEMES[id].wardrobe[base], ...THEMES[id].accessories[base]]) assert.ok(files.has(`${i.itemId}.kgm`) || (base === 'feminine' && classic.includes(i.itemId)), `${base} ${id} ${i.itemId}`);
  }
});
test('outfit rules: a dress replaces top and bottom, and no one is left without clothes', () => {
  const d = wear({ top: { id: 'a' }, bottom: { id: 'b' } }, 'full', 'dress');
  assert.deepEqual(Object.keys(d), ['full']);
  assert.deepEqual(Object.keys(wear(d, 'top', 'x')).sort(), ['bottom', 'top']);
  assert.ok(wear({ top: { id: 'a' }, bottom: { id: 'b' } }, 'top', null).top);
  assert.deepEqual(Object.keys(normalise({})).sort(), ['bottom', 'top']);
});
test('saved avatars: only plain, bounded data is accepted', () => {
  const ok = emptyRecord('masculine');
  assert.ok(isAvatarRecord(ok));
  for (const bad of [{ ...ok, base: 'other' }, { ...ok, body: { weight: 2 } }, { ...ok, body: { weight: NaN } }, { ...ok, identity: { weights: { 'jaw.width': 9 }, residual: null } }, { ...ok, outfit: { top: { id: '../../x' } } }, { ...ok, outfit: { top: { id: 'tee', colors: { Fabric: 'url(x)' } } } }, null, 'x']) assert.equal(isAvatarRecord(bad), false);
});
test('avatar records have no theme or photograph field', () => {
  assert.deepEqual(Object.keys(emptyRecord('feminine')).sort(), ['base', 'body', 'hair', 'identity', 'materials', 'outfit', 'provider', 'schemaVersion']);
});
const COMP = { name: 'N', voice: { gender: 'auto', voiceId: null, rate: 1, volume: 0.9, enabled: true }, personality: 'gentle', speaking: 'normal', style: 'friendly', animation: 0.6 } as const;
const CTX = { focus: false, quiet: false, name: 'Asha', recentClips: 0 };
test('greeting: in the words of the personality, and none when asked to be quiet', () => {
  assert.match(hello({ companion: COMP } as never, 'Asha'), /Asha/);
  assert.equal(hello({ companion: { ...COMP, speaking: 'quiet' } } as never, 'Asha'), '');
});
test('greeting: every companion introduces itself as your twin, never as Kannamma or by its own name', () => {
  for (const personality of ['gentle', 'cheerful', 'professional', 'playful', 'calm', 'motivational'] as const) {
    const l = hello({ companion: { ...COMP, name: 'Kannamma', personality } } as never, 'Asha');
    assert.match(l, /Asha/, personality);
    assert.match(l, /I am your twin\. Welcome to TwinIDL\./, personality);
    assert.doesNotMatch(l, /Kannamma/, personality);
  }
});
test('rooms: the way leads around furniture, and there is none through a wall', () => {
  const box = (w: number, d: number, x: number, z: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1, d), new THREE.MeshBasicMaterial()); m.position.set(x, 0.5, z); return m; };
  const g = new THREE.Group(); g.add(box(1, 1, 0, 0));
  const n = new Nav(g), from = { x: -1.5, z: 0 }, way = n.way(from, { x: 1.5, z: 0 });
  assert.ok(!n.clear(from, { x: 1.5, z: 0 }) && way.length >= 2);
  let a = from; for (const p of way) { assert.ok(n.clear(a, p)); a = p; }
  assert.deepEqual(a, { x: 1.5, z: 0 });
  assert.deepEqual(n.way(from, { x: -1.5, z: 1 }), [{ x: -1.5, z: 1 }]);
  g.add(box(0.2, 9, 1, 0)); assert.deepEqual(new Nav(g).way(from, { x: 1.5, z: 0 }), []);
  const s = n.stand({ x: 0, z: 0 }); assert.ok(Math.max(Math.abs(s.x), Math.abs(s.z)) > 0.6);
});
test('lip shapes follow the letters', () => {
  assert.deepEqual(visemes('mama'), ['mbp', 'aa', 'mbp', 'aa']);
  assert.deepEqual(visemes('food'), ['fv', 'oo', 'th']);
  assert.equal(visemes('see')[1], 'ee');
  assert.deepEqual(visemes('?!'), []);
  for (const r of [0.6, 1, 1.5]) { const c = wordCues('wonderful', r); assert.ok(c.every((x, i) => !i || x.at > c[i - 1]!.at)); assert.equal(c[c.length - 1]!.shape, 'rest'); }
  const a = sentenceCues('Hello there, Asha. How are you?', 1), b = sentenceCues('Hello there, Asha. How are you?', 1.5);
  assert.ok(a[a.length - 1]!.at > b[b.length - 1]!.at && a[a.length - 1]!.at > 1 && a[a.length - 1]!.at < 4);
});

test('reminders: a date and time you pick are sent exactly as picked', () => {
  const d = { kind: 'datetime' as const, text: 'Water on {date} at {time}' }, t = { kind: 'time' as const, text: 'Take vitamins every day at {time}' };
  for (const [at, want] of [['15:45', '3:45 pm'], ['00:10', '12:10 am'], ['12:30', '12:30 pm'], ['09:05', '9:05 am'], ['23:59', '11:59 pm']] as const) {
    assert.equal(picked(d, '2026-12-03', at), `Water on 2026-12-03 at ${want}`);
    assert.equal(picked(t, '', at), `Take vitamins every day at ${want}`);
  }
  for (const [day, at] of [['', '15:45'], ['2026-12-03', ''], ['tomorrow', '15:45'], ['2026-12-03', '25:00'], ['2026-12-03', '9:5']]) assert.equal(picked(d, day, at), null, day + ' ' + at);
  assert.equal(picked({ kind: 'datetime', text: 'Read {date} notes on {date} at {time}' }, '2026-12-03', '08:00'), 'Read {date} notes on 2026-12-03 at 8:00 am');      // only the last place is filled
});
