/** For every point of one set the nearest of another (the lowest index, if two are equally near): exactly what trying them all gives, through a k-d tree. */
export function nearest(n: number, at: (i: number, c: number) => number, m: number, of: (i: number, c: number) => number): Int32Array {
  const X = new Float64Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) X[i * 3 + c] = at(i, c);
  const id = Int32Array.from({ length: n }, (_, i) => i);
  const build = (lo: number, hi: number, d: number) => { if (hi - lo < 2) return; id.subarray(lo, hi).sort((a, b) => X[a * 3 + d]! - X[b * 3 + d]!); const k = (lo + hi) >> 1; build(lo, k, (d + 1) % 3); build(k + 1, hi, (d + 1) % 3); };
  build(0, n, 0);
  const out = new Int32Array(m), q = [0, 0, 0]; let best = 0, far = Infinity;
  const find = (lo: number, hi: number, d: number) => {
    if (lo >= hi) return;
    const k = (lo + hi) >> 1, i = id[k]!, x = X[i * 3]! - q[0]!, y = X[i * 3 + 1]! - q[1]!, z = X[i * 3 + 2]! - q[2]!, e = x * x + y * y + z * z, s = q[d]! - X[i * 3 + d]!;
    if (e < far || e === far && i < best) { far = e; best = i; }
    const nd = (d + 1) % 3;
    if (s < 0) { find(lo, k, nd); if (s * s <= far) find(k + 1, hi, nd); } else { find(k + 1, hi, nd); if (s * s <= far) find(lo, k, nd); }
  };
  for (let j = 0; j < m; j++) { for (let c = 0; c < 3; c++) q[c] = of(j, c); best = 0; far = Infinity; find(0, n, 0); out[j] = best; }
  return out;
}
