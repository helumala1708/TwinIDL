import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nearest } from '../src/renderer/life/nearest.ts';

test('the fast nearest-point search equals trying every point', () => {
  let s = 7; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (const [n, m, k] of [[1, 5, 1], [2000, 900, 1], [1500, 700, 0.05]] as const) {
    const A = Float32Array.from({ length: n * 3 }, () => Math.round(r() * 400 * k) / 400), B = Float32Array.from({ length: m * 3 }, () => r() * 2 - 0.5);
    const got = nearest(n, (i, c) => A[i * 3 + c]!, m, (i, c) => B[i * 3 + c]!);
    for (let j = 0; j < m; j++) { let best = 0, d = Infinity; for (let i = 0; i < n; i++) { const x = A[i * 3]! - B[j * 3]!, y = A[i * 3 + 1]! - B[j * 3 + 1]!, z = A[i * 3 + 2]! - B[j * 3 + 2]!, e = x * x + y * y + z * z; if (e < d) { d = e; best = i; } } assert.equal(got[j], best); }
  }
});
