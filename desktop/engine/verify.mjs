// The original engine must stay byte for byte what it is in Kannama_agent. The build refuses anything else.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..', '..');
export function verifyEngine() {
  const want = new Map(readFileSync(path.join(here, 'MANIFEST.sha256'), 'utf8').trim().split(/\r?\n/).map((l) => { const [, h, f] = /^([0-9a-f]{64}) [ *](.+)$/.exec(l); return [f, h]; })), bad = [];
  const at = (f) => f.startsWith('backend/') ? path.join(root, f) : path.join(here, f);
  for (const [f, h] of want) if (!existsSync(at(f)) || createHash('sha256').update(readFileSync(at(f))).digest('hex') !== h) bad.push(f);
  const walk = (d, pre) => { for (const n of readdirSync(d)) { const f = path.join(d, n); if (statSync(f).isDirectory()) { if (n !== '__pycache__') walk(f, `${pre}/${n}`); } else if (n !== '__init__.py' && !want.has(`${pre}/${n}`)) bad.push(`unexpected ${pre}/${n}`); } };
  walk(path.join(here, 'original'), 'original'); if (existsSync(path.join(root, 'backend', 'original'))) walk(path.join(root, 'backend', 'original'), 'backend/original');
  return { files: want.size, bad };
}
