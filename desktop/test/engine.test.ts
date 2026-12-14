import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
// @ts-expect-error plain script
import { verifyEngine } from '../engine/verify.mjs';

test('the original engine is byte for byte the original', () => { const r = verifyEngine(); assert.deepEqual(r.bad, []); assert.ok(r.files >= 33); });
test('and equals Kannama_agent itself, where that is on this computer', (t) => {
  const O = path.resolve(import.meta.dirname, '..', '..', '..', 'Kannama_agent');
  if (!existsSync(O)) { t.skip('Kannama_agent is not here'); return; }
  for (const l of readFileSync(path.resolve(import.meta.dirname, '../engine/MANIFEST.sha256'), 'utf8').trim().split(/\r?\n/)) {
    const f = l.slice(66);
    if (f.startsWith('fonts/')) continue;
    const here = f.startsWith('backend/') ? path.resolve(import.meta.dirname, '../..', f) : path.resolve(import.meta.dirname, '../engine', f), there = f.startsWith('backend/original/') ? path.join(O, f.slice(17)) : path.join(O, 'desktop/src', f.slice(9));
    assert.ok(readFileSync(here).equals(readFileSync(there)), f);
  }
});
