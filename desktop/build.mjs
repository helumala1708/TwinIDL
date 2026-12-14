// Bundles main, preload and renderer into dist/.
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';

import { verifyEngine } from './engine/verify.mjs';

const engine = verifyEngine();
if (engine.bad.length) { console.error('The original engine was changed:', engine.bad.join(', ')); process.exit(1); }
const OUT = process.env.KP_OUT ?? 'dist';   // tests build elsewhere, so a running app is never disturbed
rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/renderer`, { recursive: true });
for (const f of ['app.html', 'companion.html', 'styles.css']) cpSync(`src/renderer/${f}`, `${OUT}/renderer/${f}`);
cpSync('src/renderer/looks', `${OUT}/renderer/looks`, { recursive: true });
mkdirSync(`${OUT}/renderer/brand`, { recursive: true });
const ART = process.env.KP_ART ?? '../references';      // the tests try the slot with a picture of their own
const art = ['png', 'jpg', 'jpeg', 'webp'].map((x) => `twinidl_mirror.${x}`).find((f) => existsSync(`${ART}/${f}`)) ?? '';
if (art) cpSync(`${ART}/${art}`, `${OUT}/renderer/brand/${art}`);
cpSync('src/renderer/previews', `${OUT}/renderer/previews`, { recursive: true });
cpSync('engine/fonts', `${OUT}/renderer/fonts`, { recursive: true });
cpSync('src/renderer/thumbs', `${OUT}/renderer/thumbs`, { recursive: true });
const common = { bundle: true, sourcemap: true, logLevel: 'warning', target: 'es2022' };
await Promise.all([
  build({ ...common, entryPoints: ['src/main/main.ts'], outfile: `${OUT}/main/main.cjs`, platform: 'node', format: 'cjs', external: ['electron'], banner: { js: "if (process.argv.includes('--smoke')) process.on('uncaughtException', (e) => { console.log('STARTUP ERROR', e); process.exit(5); });" } }),
  build({ ...common, entryPoints: ['src/preload/preload.ts'], outfile: `${OUT}/preload/preload.cjs`, platform: 'node', format: 'cjs', external: ['electron'] }),
  // code splitting: the 3D code is its own chunk, so it loads only when an environment is shown
  build({ ...common, entryPoints: { app: 'src/renderer/app.tsx', companion: 'src/renderer/companion.tsx' }, outdir: `${OUT}/renderer`, platform: 'browser',
    format: 'esm', splitting: true, minify: true, define: { 'process.env.NODE_ENV': '"production"', __MIRROR_ART__: JSON.stringify(art) } }),
  build({ ...common, entryPoints: ['qa/bench-page.ts'], outfile: `${OUT}/qa/bench-page.js`, platform: 'browser', format: 'esm' }),
]);
