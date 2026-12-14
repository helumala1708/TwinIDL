import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseVoice, sentences, type VoiceInfo } from '../src/shared/voice.ts';

const V = (id: string, gender: 'feminine' | 'masculine', lang = 'en-US', natural = false): VoiceInfo => ({ id, name: id, gender, lang, accent: '', natural });
// David first, as on the computer where the bug was found
const DAVID = V('windows:David', 'masculine'), ZIRA = V('windows:Zira', 'feminine'), MARK = V('windows:Mark', 'masculine'), HEART = V('kokoro:af_heart', 'feminine', 'en-US', true), BELLA = V('kokoro:af_bella', 'feminine', 'en-US', true), MICHAEL = V('kokoro:am_michael', 'masculine', 'en-US', true);
const ALL = [DAVID, ZIRA, MARK, HEART, BELLA, MICHAEL], AUTO = { gender: 'auto', voiceId: null, rate: 1, volume: 0.9, enabled: true } as const;
const id = (c: ReturnType<typeof chooseVoice>) => c.voice?.id ?? null;
test('the default follows the avatar, also with only Windows voices and David first', () => {
  assert.equal(id(chooseVoice(ALL, AUTO, 'feminine')), 'kokoro:af_heart');
  assert.equal(id(chooseVoice(ALL, AUTO, 'masculine')), 'kokoro:am_michael');
  assert.equal(id(chooseVoice([DAVID, ZIRA, MARK], AUTO, 'feminine')), 'windows:Zira');
});
test('either default can be overridden', () => {
  assert.equal(id(chooseVoice(ALL, { ...AUTO, gender: 'masculine' }, 'feminine')), 'kokoro:am_michael');
  assert.equal(id(chooseVoice(ALL, { ...AUTO, gender: 'feminine', voiceId: 'windows:Zira' }, 'masculine')), 'windows:Zira');
});
test('a missing feminine voice is replaced by a feminine one, with a note', () => {
  const c = chooseVoice(ALL, { ...AUTO, gender: 'feminine', voiceId: 'kokoro:af_gone' }, 'masculine');
  assert.equal(id(c), 'kokoro:af_heart'); assert.match(c.note!, /not available/);
});
test('with no feminine voice at all there is silence and a reason, never a masculine voice', () => {
  const c = chooseVoice([DAVID, MARK, MICHAEL], AUTO, 'feminine');
  assert.equal(c.voice, null); assert.match(c.note!, /No feminine voice/);
  assert.equal(chooseVoice([], AUTO, 'feminine').voice, null);
});
test('for every combination of installed voices and failures the gender never changes', () => {
  let n = 0;
  for (let m = 0; m < 64; m++) for (let b = 0; b < 64; b++) for (const gender of ['auto', 'feminine', 'masculine'] as const) for (const base of ['feminine', 'masculine'] as const) for (const voiceId of [null, 'kokoro:x', ...ALL.map((v) => v.id)]) {
    const c = chooseVoice(ALL.filter((_, i) => m >> i & 1), { ...AUTO, gender, voiceId }, base, new Set(ALL.filter((_, i) => b >> i & 1).map((v) => v.id)));
    if (c.voice) assert.equal(c.voice.gender, gender === 'auto' ? base : gender); else assert.ok(c.note);
    n++;
  }
  assert.equal(n, 64 * 64 * 3 * 2 * 8);
});
test('sentences are cut for speaking without losing anything', () => {
  assert.deepEqual(sentences("Hello, Nila. Good to see you! Ready?"), ['Hello, Nila. Good to see you!', 'Ready?']);
  assert.deepEqual(sentences('No ending'), ['No ending']);
  assert.deepEqual(sentences('  '), []);
  for (const t of ['It costs 3.50 today. Fine.', 'Wait... what?', 'At 6 p.m. we go.', '...', 'Hm. Dr. Rao called.']) assert.equal(sentences(t).join('').replace(/\s/g, ''), t.replace(/\s/g, ''));
});
