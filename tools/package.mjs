// Windows development build: release/Kannamma-dev-win32-x64, a folder that runs after setup.cmd has installed the Python part. Unsigned, no installer.
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'release', `Kannamma-${process.env.KP_LABEL ?? 'dev-win32-x64'}`), APP = path.join(OUT, 'resources', 'app');
if (existsSync(OUT)) { console.log(`${OUT} exists. Rename or delete it first.`); process.exit(1); }
const b = spawnSync(process.execPath, ['build.mjs'], { cwd: path.join(ROOT, 'desktop'), stdio: 'inherit', env: { ...process.env, KP_OUT: 'dist-release' } });
if (b.status) process.exit(1);
mkdirSync(OUT, { recursive: true });
cpSync(path.join(ROOT, 'desktop/node_modules/electron/dist'), OUT, { recursive: true });
renameSync(path.join(OUT, 'electron.exe'), path.join(OUT, 'Kannamma.exe'));
rmSync(path.join(OUT, 'resources', 'default_app.asar'), { force: true });
const copy = (from, to = from, filter) => cpSync(path.join(ROOT, from), path.join(APP, to), { recursive: true, filter });
copy('desktop/dist-release', 'desktop/dist', (s) => !/\.map$|[\\/]qa([\\/]|$)/.test(s));
for (const base of ['neutral', 'masculine']) copy(`assets/${base}`, `assets/${base}`, (s) => !/field-report/.test(s));
mkdirSync(path.join(APP, 'assets', 'master'), { recursive: true }); cpSync(path.join(ROOT, 'assets/master/kannamma_master.glb'), path.join(APP, 'assets/master/kannamma_master.glb'));      // the original Kannamma
copy('backend', 'backend', (s) => !/__pycache__|[\\/]tests([\\/]|$)/.test(s));
copy('contracts');
for (const m of ['face_landmarker.task', 'selfie_multiclass.tflite', 'hand_landmarker.task', 'blaze_face_short_range.tflite', 'vosk-model-small-en-in-0.4', 'kokoro']) if (existsSync(path.join(ROOT, 'models', m))) copy(`models/${m}`);
for (const d of ['INSTALL.md', 'USER_GUIDE.md', 'VOICE_REPORT.md', 'KNOWN_ISSUES.md', 'LICENSES.md', 'PRIVACY.md', 'CONNECTIONS.md']) if (existsSync(path.join(ROOT, 'docs', d))) copy(`docs/${d}`);
writeFileSync(path.join(APP, 'package.json'), JSON.stringify({ name: 'kannamma-platform', productName: 'TwinIDL', version: '0.5.0-dev', main: 'desktop/dist/main/main.cjs' }, null, 2));
writeFileSync(path.join(OUT, 'setup.cmd'), '@echo off\r\nrem Installs the Python part into this folder. Needs Python 3.13 (python.org) and an internet connection once.\r\ncd /d "%~dp0resources\\app"\r\npy -3.13 -m venv .venv || (echo Python 3.13 was not found. Install it from python.org and run this again. & pause & exit /b 1)\r\n.venv\\Scripts\\python -m pip install --disable-pip-version-check -r backend\\requirements.txt || (echo The installation did not finish. Run this again. & pause & exit /b 1)\r\necho Ready. Start Kannamma.exe\r\nif not "%1"=="/q" pause\r\n');
writeFileSync(path.join(OUT, 'BUILD_INFO.txt'), `TwinIDL (Twin in Digital Life), private development build ${process.env.KP_LABEL ?? ''}
Built ${new Date().toISOString()} from checkpoint final_dev_2026-11-30
Not signed. Not for distribution (see docs/LICENSES.md). Run setup.cmd once, then Kannamma.exe.
`);
let n = 0, size = 0;
const walk = (d) => { for (const f of readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else { n++; size += statSync(p).size; if (/\.(env|db|sqlite)$|oauth\.json$|\.blend$/i.test(f.name)) throw new Error('must not ship: ' + p); } } };
walk(OUT);
console.log(`${OUT}: ${n} files, ${(size / 1048576).toFixed(0)} MB`);
