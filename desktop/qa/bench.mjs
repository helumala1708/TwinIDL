// QA bench: a hidden Electron window with the same avatar runtime as the Studio, driven by a job file.
// usage: electron qa/bench.mjs <job.json>   job = [{op, ...}]   (see qa/bench-page.ts)
import { app, BrowserWindow, net, protocol } from 'electron';
import fs from 'node:fs';
import { enoughMemory } from './guard.mjs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = {
  '/bench.js': path.join(root, 'desktop', process.env.KP_OUT ?? 'dist', 'qa/bench-page.js'),
  '/avatar/master.glb': path.join(root, 'assets/master/kannamma_master.glb'),
  '/avatar/identity-field.json': path.join(root, 'assets/identity/identity-field.json'),
};
for (const f of ['asset.json', 'landmarks.json', 'neutral_base.glb', 'skin_masks.png', 'identity-field.json']) files[`/avatar/neutral/${f}`] = path.join(root, 'assets/neutral', f);
app.setPath('userData', path.join(app.getPath('temp'), 'kannamma-platform-bench'));
protocol.registerSchemesAsPrivileged([{ scheme: 'kbench', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
if (!enoughMemory(700)) app.exit(3);
setTimeout(() => { console.log('BENCH LIMIT REACHED, closing'); app.exit(2); }, Number(process.env.KP_LIMIT_S ?? 900) * 1000);
console.log('bench PID', process.pid);
app.whenReady().then(async () => {
  let code = 0;
  try {
    protocol.handle('kbench', (req) => {
      const p = new URL(req.url).pathname;
      if (p === '/') return new Response('<!doctype html><canvas id="c"></canvas><script type="module" src="bench.js"></script>', { headers: { 'content-type': 'text/html' } });
      const av = /^\/avatar\/(neutral|masculine)\/((?:wardrobe\/)?[a-z0-9_-]+\.(?:json|png|glb|kgm))$/.exec(p);
      if (av) { const f = path.join(root, 'assets', av[1], av[2]); return fs.existsSync(f) ? net.fetch(pathToFileURL(f).toString()) : new Response('no', { status: 404 }); }
      return files[p] ? net.fetch(pathToFileURL(files[p]).toString()) : new Response('no', { status: 404 });
    });
    const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, backgroundThrottling: false } });
    w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') console.log('[page]', e.message); });
    await w.loadURL('kbench://app/');
    if (process.argv.includes('--person')) await w.webContents.executeJavaScript('window.usePerson(' + (process.argv.includes('--masculine') ? '"masculine"' : '') + ')');
    for (const jf of process.argv.slice(process.argv.indexOf('--jobs') > 0 ? process.argv.indexOf('--jobs') + 1 : -1)) for (const job of JSON.parse(fs.readFileSync(jf, 'utf8'))) {
      const { save, ...args } = job;
      const r = await w.webContents.executeJavaScript(args.op === 'room' ? `window.roomBench(${JSON.stringify(args)})` : `window.ready.then(() => window.bench(${JSON.stringify(args)}))`);
      if (r?.calls) console.log('room', args.theme, JSON.stringify({ ...r, png: undefined }));
      if (r?.png && save) {
        const f = path.resolve(root, save);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, Buffer.from(r.png.split(',')[1], 'base64'));
        fs.writeFileSync(f.replace(/\.png$/, '.json'), JSON.stringify({ viewProj: r.viewProj }));
      } else if (save) { const f = path.resolve(root, save); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(r)); }
      else console.log(job.op, JSON.stringify(r));
    }
  } catch (e) { console.error('BENCH FAILED', e); code = 1; }
  app.exit(code);
});
