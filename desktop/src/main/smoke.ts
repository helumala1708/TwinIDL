import type { App, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { emptyRecord } from '../shared/avatarRecord';
import * as features from './smokeFeatures';
import { custom, look, motion, photo, surface } from './look';
import { feelings } from './feelings';
import { natural } from './natural';
import { cloudTest } from './cloudTest';
import { art, brandTest, outfits2, twinidl } from './twinTest';
import { speakTest } from './speakTest';
import { studioTest } from './studioTest';
import { latency } from './latency';
import { outfitTest } from './outfitTest';
import { recurring } from './recurring';
import { perf } from './perf';
import { parity, rooms } from './parity';
import { THEME_IDS, type ThemeId } from '../shared/theme';

interface Ctx extends features.Desk {
  serverPid(): number | null; secondInstance(): Promise<number | null>;
  brain: { current: { eventId: string; headline: string; line: string; emotion?: string } | null; waiting: number; replay(): void }; failNext(n: number): void; desktopOnly(on: boolean): void; stageNow(): string; roomScene(): string;
  voices: { missing: Set<string>; list(): Promise<{ id: string; gender: string }[]>; say(x: string, id: string, r: number): Promise<{ ok: boolean; id?: string }>; pid: number | null };
  camera: { state: string; pid: number | null }; setVideo(v: string | null): void;
  app: App; out: string; rendererErrors: string[];
  getApp(): BrowserWindow | null; getCompanion(): BrowserWindow | null;
  relaunch?(): Promise<BrowserWindow>; openApp(): void; setCompanion(on: boolean): void; setTheme(id: ThemeId): void;
}
const rendererErrorCount = (c: Ctx) => c.rendererErrors.length;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Drives the real app end to end and exits non-zero on any failure (`npm run smoke`). */
export async function runSmoke(c: Ctx) {
  let failed = 0;
  const check = (name: string, ok: boolean, info: unknown = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`, info); };
  const js = <T>(w: BrowserWindow, code: string) => w.webContents.executeJavaScript(code) as Promise<T>;
  const until = async (fn: () => Promise<boolean> | boolean, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { try { if (await fn()) return true; } catch { /* page not ready */ } }
    return false;
  };
  const shot = async (w: BrowserWindow, name: string) => writeFileSync(path.join(c.out, name), (await w.webContents.capturePage()).toPNG());
  // Private memory: private memorys would count pages shared between our processes several times.
  const metrics = () => c.app.getAppMetrics().map((m) => [m.type, Math.round((m.memory.privateBytes ?? 0) / 1024)] as const);
  const mem = () => metrics().reduce((s, [, mb]) => s + mb, 0);
  const frames = (w: BrowserWindow) => js<number>(w, `Number(document.querySelector('canvas')?.dataset.frames ?? 0)`);
  try {
    mkdirSync(c.out, { recursive: true });
    check('app window opens', await until(() => !!c.getApp()?.isVisible()));
    const w = c.getApp()!;
    const only = process.env.KP_ONLY?.split(',');
    const tools: features.T = { check, js, until, shot, sleep, setTheme: c.setTheme, file: (n, u) => writeFileSync(path.join(c.out, n), Buffer.from(u.slice(u.indexOf(',') + 1), 'base64')) };
    const face0 = path.resolve(c.out, '..', '..', 'phase2-output', 'pop', 'validation', '001.png');
    const all = { brand: (t: features.T, win: BrowserWindow) => brandTest(t, win), speak2: (t: features.T, win: BrowserWindow) => speakTest(t, win), outfits2: (t: features.T, win: BrowserWindow) => outfits2(t, win), art: (t: features.T, win: BrowserWindow) => art(t, win), twinidl: (t: features.T, win: BrowserWindow) => twinidl(t, win, c as never), studio2: (t: features.T, win: BrowserWindow) => studioTest(t, win), cloud: (t: features.T, win: BrowserWindow) => cloudTest(t, win), natural: (t: features.T, win: BrowserWindow) => natural(t, win), feelings: (t: features.T, win: BrowserWindow) => feelings(t, win), latency: (t: features.T, win: BrowserWindow) => latency(t, win, c as never), outfits: (t: features.T, win: BrowserWindow) => outfitTest(t, win, c as never), recurring: (t: features.T, win: BrowserWindow) => recurring(t, win, c as never), custom: (t: features.T, win: BrowserWindow) => custom(t, win, c), motion: (t: features.T, win: BrowserWindow) => motion(t, win, { companion: c.companion as never, setCompanion: c.setCompanion }), reactions: (t: features.T, win: BrowserWindow) => features.reactions(t, win), perf: (t: features.T, win: BrowserWindow) => perf(t, win), photo: (t: features.T, win: BrowserWindow) => photo(t, win), surface: (t: features.T, win: BrowserWindow) => surface(t, win, { companion: c.companion as never, setCompanion: c.setCompanion }), look: (t: features.T, win: BrowserWindow) => look(t, win), rooms: (t: features.T, win: BrowserWindow) => rooms(t, win, { ...c, companion: c.companion as never }), parity: (t: features.T, win: BrowserWindow) => parity(t, win, { ...c, companion: c.companion as never, reference: JSON.parse(readFileSync(path.resolve(c.out, '..', 'engine', 'reference', 'original-scenes.json'), 'utf8')) }), quality: (t: features.T, win: BrowserWindow) => features.quality(t, win, { ...c, companion: c.companion, relaunch: c.relaunch }), mind: features.mind, lab: (t: features.T, win: BrowserWindow) => features.lab(t, win, { ...c, companion: c.companion, camera: c.camera, setVideo: c.setVideo, videos: { wave: path.resolve(c.out, '..', '..', 'phase2-output', 'wave.avi') } }), demo: (t: features.T, win: BrowserWindow) => features.demo(t, win, { ...c, companion: c.companion }), kannamma: (t: features.T, win: BrowserWindow) => features.kannamma(t, win, { ...c, companion: c.companion, relaunch: c.relaunch }), voice: (t: features.T, win: BrowserWindow) => features.voiceTest(t, win, { ...c, companion: c.companion, voices: c.voices, relaunch: c.relaunch }), visits: features.visits, memory: (t: features.T, win: BrowserWindow) => features.desktopMemory(t, win, { ...c, companion: c.companion, mem, parts: () => metrics().map((m) => m.join(' ')).join(', ') }), system: (t: features.T, win: BrowserWindow) => features.system(t, win, { ...c, companion: c.companion, camera: c.camera, setVideo: c.setVideo, serverPid: c.serverPid, secondInstance: c.secondInstance, relaunch: c.relaunch, videos: { calm: path.resolve(c.out, '..', '..', 'phase2-output', 'calm.avi') } }), connections: features.connections, camera: (t: features.T, win: BrowserWindow) => features.cameraTest(t, win, { ...c, companion: c.companion, camera: c.camera, setVideo: c.setVideo, videos: { wave: path.resolve(c.out, '..', '..', 'phase2-output', 'wave.avi'), calm: path.resolve(c.out, '..', '..', 'phase2-output', 'calm.avi') } }), conversation: features.conversation, productivity: features.productivity, interruptions: features.interruptions, wardrobe: features.wardrobe, accounts: (t: features.T, win: BrowserWindow) => features.accounts(t, win, { face: existsSync(face0) ? readFileSync(face0).toString('base64') : '', relaunch: c.relaunch }) } as Record<string, (t: features.T, w: BrowserWindow, c: Ctx) => Promise<void>>;
    if (only) {
      for (const f of only) { if (f !== 'accounts' && f !== 'twinidl') { await features.signIn(tools, c.getApp()!); await until(() => js<boolean>(c.getApp()!, `document.querySelectorAll('nav button').length>3`), 20000); } await all[f]!(tools, c.getApp()!, c); }
      check('no renderer errors', c.rendererErrors.length === 0, c.rendererErrors.slice(0, 3));
      console.log(`memory ${mem()} MB`);
      console.log(failed ? `SMOKE FAILED (${failed})` : 'SMOKE PASSED');
      c.app.exit(failed ? 1 : 0);
      return;
    }
    await features.signIn(tools, w);
    if (process.env.KP_PROBE) {      // what one room with one avatar costs, piece by piece
      const row = (n: string) => console.log('PROBE ' + n.padEnd(26), metrics().map((m) => m.join(' ')).join(', '), 'total', mem());
      await sleep(1500); row('empty room muse');
      for (const base of ['feminine', 'masculine']) {
        await js(w, `window.kannamma.saveAvatar(${JSON.stringify(emptyRecord('feminine'))}.base==='${base}'?${JSON.stringify(emptyRecord('feminine'))}:${JSON.stringify(emptyRecord('masculine'))})`);
        await js(w, `void [...document.querySelectorAll('nav button')].find(b=>b.textContent==='Reminders').click()`); await sleep(150);
        await js(w, `void [...document.querySelectorAll('nav button')].find(b=>b.textContent==='Home').click()`);
        await until(() => js<boolean>(w, `document.querySelector('#world')?.dataset.avatar==='${base}'`), 40000); await sleep(2500); row(base + ' in room');
        await js(w, 'globalThis.gc?.()'); await sleep(1500); row('  after gc');
        console.log('PROBE ', await js<string>(w, `JSON.stringify(window.__world?.renderer.info.memory)+' heap '+Math.round(performance.memory.usedJSHeapSize/1048576)+' size '+document.querySelector('#world').width+'x'+document.querySelector('#world').height`));
      }
      console.log('errors', rendererErrorCount(c));
      c.app.exit(0); return;
    }
    const worldReady = (base: string) => until(() => js<boolean>(w, `document.querySelector('#world')?.dataset.avatar==='${base}'`), 40000);
    const put = (base: string) => js(w, `window.kannamma.saveAvatar(${JSON.stringify(emptyRecord('feminine'))}.base==='${base}'?${JSON.stringify(emptyRecord('feminine'))}:${JSON.stringify(emptyRecord('masculine'))})`);
    const reopen = async () => { await js(w, `void [...document.querySelectorAll('nav button')].find(b=>b.textContent==='Reminders').click()`); await sleep(150); await js(w, `void [...document.querySelectorAll('nav button')].find(b=>b.textContent==='Home').click()`); };
    for (const base of ['masculine', 'feminine']) {
      await put(base); await reopen();
      check(`${base} companion stands in the room`, await worldReady(base));
      console.log('     ' + base + ' in room:', metrics().map((m) => m.join(' ')).join(', '));
      const ids = new Set<string>();
      for (const id of THEME_IDS) { c.setTheme(id); await until(() => js<boolean>(w, `document.querySelector('#world')?.dataset.scene==='${id}'`)); await sleep(300); ids.add(await js<string>(w, `document.querySelector('#world').dataset.identity`)); if (base === 'masculine') await shot(w, `world-${id}-masculine.png`); }
      check(`${base} identity is identical in all five themes`, ids.size === 1 && ![...ids][0]!.includes('undefined'), [...ids].join(' '));
    }
    await js(w, `void document.querySelector('[data-spot=window]').click()`);
    check('companion walks to a place in the room', await until(() => js<boolean>(w, `document.querySelector('[data-spot=window]').getAttribute('aria-pressed')==='true'`), 15000));
    await js(w, `void document.querySelector('[data-act=wave]').click()`); await sleep(900); await shot(w, 'world-wave.png');
    await js(w, `void document.querySelector('[data-act=dance]').click()`); await sleep(1500); await shot(w, 'world-dance.png');
    await js(w, `void document.querySelector('[data-act=stop]').click()`);
    await js(w, `void document.querySelector('#theme-menu').click()`); await sleep(300);
    check('theme previews are real pictures', await js<boolean>(w, `[...document.querySelectorAll('.themecards img')].length===5 && [...document.querySelectorAll('.themecards img')].every(i=>i.naturalWidth>=400)`));
    await js(w, `void document.querySelector('[data-theme-choice=bloom]').click()`);
    check('choosing a preview switches live', await until(() => js<boolean>(w, `document.querySelector('#world').dataset.scene==='bloom'`), 5000));
    await shot(w, 'world-themes.png');
    await js(w, `void document.querySelector('#theme-menu').click()`);
    const backgrounds = new Set<string>();
    for (const id of THEME_IDS) {
      c.setTheme(id);
      const ready = await until(() => js<boolean>(w, `document.documentElement.dataset.theme==='${id}' && document.querySelector('canvas')?.dataset.scene==='${id}'`));
      check(`theme ${id} loads exactly one scene`, ready && await js<number>(w, `document.querySelectorAll('canvas').length`) === 1);
      await sleep(500);
      backgrounds.add(await js<string>(w, `getComputedStyle(document.body).backgroundColor`));
      const a = await frames(w), t = Date.now();
      await sleep(3000);
      console.log(`     ${((await frames(w) - a) / (Date.now() - t) * 1000).toFixed(1)} scene frames/s, private memory ${mem()} MB`);
      await shot(w, `theme-${id}.png`);
    }
    check('all five themes have distinct UI backgrounds', backgrounds.size === 5);
    for (const page of ['Reminders', 'Calendar', 'Email', 'Wardrobe', 'Settings', 'Home']) {
      await js(w, `void [...document.querySelectorAll('nav button')].find(b=>b.textContent==='${page}').click()`);
      check(`page ${page}`, await until(() => js<boolean>(w, `document.querySelector('nav [aria-current]')?.textContent==='${page}'`), 3000));
      if (page === 'Wardrobe') { await sleep(500); await shot(w, 'wardrobe.png'); }
    }
    // Leak check: repeated theme switching must level off, not keep growing.
    const rounds: number[] = [];
    for (let r = 0; r < 4; r++) {
      for (const id of THEME_IDS) { c.setTheme(id); await until(() => js<boolean>(w, `document.querySelector('canvas')?.dataset.scene==='${id}'`)); await sleep(250); }
      await sleep(1000);
      rounds.push(mem());
    }
    check('memory levels off over 20 theme switches', rounds[3]! - rounds[1]! < 60, `MB after each round of five: ${rounds.join(', ')}`);
    await js(w, `window.kannamma.deleteAvatar()`);
    // Avatar Studio, driven through the real file input with a synthetic test face (if it has been generated).
    const face = path.resolve(c.out, '..', '..', 'phase2-output', 'pop', 'validation', '003.png');
    const baked = () => js<number>(w, `Number(document.querySelector('#avatar')?.dataset.baked ?? 0)`);
    await js(w, `void [...document.querySelectorAll('nav button')].find(b=>b.textContent==='My Companion').click()`); await until(() => js<boolean>(w, `!!document.querySelector('#create-personal')`), 8000); await js(w, `void document.querySelector('#create-personal').click()`);
    check('a base must be chosen first', await until(() => js<boolean>(w, `!!document.querySelector('#base-choice')`), 8000));
    check('a photograph without a chosen base is refused', await js<boolean>(w, `window.kannamma.analysePhoto(new Uint8Array([1]), undefined).then(()=>false,()=>true)`));
    await js(w, `void document.querySelector('[data-base=feminine]').click()`);
    check('studio loads the avatar', await until(() => js<boolean>(w, `document.querySelector('#avatar')?.dataset.ready==='1'`), 40000));
    check('only one 3D context is open', await js<number>(w, `document.querySelectorAll('canvas').length`) === 1);
    await until(async () => await baked() >= 1);
    await sleep(800);
    await shot(w, 'studio-empty.png');
    if (existsSync(face)) {
      const n = await baked(), t = Date.now();
      await js(w, `(async()=>{const b=Uint8Array.from(atob('${readFileSync(face).toString('base64')}'),c=>c.charCodeAt(0));const d=new DataTransfer();d.items.add(new File([b],'t.png',{type:'image/png'}));const i=document.querySelector('#photo');i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}))})()`);
      check('photograph produces an avatar', await until(async () => (await js<boolean>(w, `[...document.querySelectorAll('.panel summary')].some(e=>/could not be measured/.test(e.textContent))`)) && await baked() > n, 90000), `${((Date.now() - t) / 1000).toFixed(1)} s`);
      await sleep(1200);
      await shot(w, 'studio-generated.png');
      console.log(`     private memory ${mem()} MB`);
      const nonzero = () => js<number>(w, `[...document.querySelectorAll('input[data-key]')].filter(i=>Math.abs(i.value)>0.05).length`);
      check('several identity controls moved', await nonzero() > 6, await nonzero());
      const set = (v: number) => js(w, `(()=>{const i=document.querySelector('input[data-key="face.width"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'${v}');i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
      const get = () => js<string>(w, `document.querySelector('input[data-key="face.width"]').value`);
      const v0 = await get();
      const pick = (sel: string, v: string) => js(w, `(()=>{const i=document.querySelector('${sel}');Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i),'value').set.call(i,'${v}');i.dispatchEvent(new Event(i.tagName==='SELECT'?'change':'input',{bubbles:true}))})()`);
      const skin0 = await js<string>(w, `document.querySelector('[data-color=skin]').value`);
      let h0 = await baked();
      await pick('#hair', 'long-curly');
      check('hairstyle changes on its own', await until(async () => await baked() > h0) && await get() === v0 && await js<string>(w, `document.querySelector('[data-color=skin]').value`) === skin0);
      await sleep(500);
      await shot(w, 'studio-hair.png');
      h0 = await baked();
      await pick('[data-color=skin]', '#6b4a36');
      check('skin colour changes on its own', await until(async () => await baked() > h0) && await get() === v0 && await js<string>(w, `document.querySelector('#hair').value`) === 'long-curly');
      await js(w, `void [...document.querySelectorAll('.chip')].find(b=>b.textContent==='Dance').click()`);
      await sleep(1500);
      const fps = await js<number>(w, `new Promise(r=>{let n=0;const t=performance.now();(function f(){n++;const d=performance.now()-t;d<3000?requestAnimationFrame(f):r(n/d*1000)})()})`);
      console.log(`     dancing with long curly hair: ${fps.toFixed(1)} FPS, private memory ${mem()} MB`);
      await shot(w, 'studio-dance.png');
      await js(w, `void [...document.querySelectorAll('.chip')].find(b=>b.textContent==='Still').click()`);
      await sleep(600);
      const b0 = await baked();
      await set(0.9);
      check('slider re-bakes the avatar', await until(async () => await baked() > b0) && Math.abs(Number(await get()) - 0.9) < 0.02);
      await js(w, `void [...document.querySelectorAll('.panel button')].find(b=>b.textContent==='Reset all adjustments').click()`);
      check('reset restores the fitted value', await until(async () => await get() === v0, 3000));
      const idle = () => js<boolean>(w, `[...document.querySelectorAll('.panel button')].find(b=>b.textContent==='Regenerate').disabled===false`);
      await js(w, `void [...document.querySelectorAll('.panel button')].find(b=>b.textContent==='Regenerate').click()`);
      await until(async () => !(await idle()), 3000);
      check('regenerate is deterministic', await until(idle, 60000) && await get() === v0);
      await js(w, `void [...document.querySelectorAll('.panel button')].find(b=>b.textContent==='Remove photograph').click()`);
      check('removing the photograph clears the result', await until(async () => await nonzero() === 0 && await js<boolean>(w, `!document.querySelector('.compare figure img')`), 4000));
      // body shape, masculine base, saving
      const slide = (k: string, v: number) => js(w, `(()=>{const i=document.querySelector('input[data-key="${k}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'${v}');i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
      let k0 = await baked();
      await slide('body-weight', 0.8);
      check('body shape changes on its own', await until(async () => await baked() > k0) && Math.abs(Number(await get())) < 0.02);
      await js(w, `void document.querySelector('.panel [data-base=masculine]').click()`);
      check('switching to the masculine base works', await until(() => js<boolean>(w, `document.querySelector('.panel [data-base=masculine]').getAttribute('aria-pressed')==='true' && document.querySelector('#avatar').dataset.ready==='1'`), 30000));
      await sleep(2500);
      await shot(w, 'studio-masculine.png');
      const facem = path.resolve(c.out, '..', '..', 'phase2-output', 'pop_m', 'validation', '004.png');
      if (existsSync(facem) && existsSync(path.join(path.dirname(face), '..', '..', '..', 'assets', 'masculine', 'fit-model.npz'))) {
        k0 = await baked();
        await js(w, `(async()=>{const b=Uint8Array.from(atob('${readFileSync(facem).toString('base64')}'),c=>c.charCodeAt(0));const d=new DataTransfer();d.items.add(new File([b],'t.png',{type:'image/png'}));const i=document.querySelector('#photo');i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}))})()`);
        check('photograph produces a masculine avatar', await until(async () => await js<boolean>(w, `[...document.querySelectorAll('.panel summary')].some(e=>/could not be measured/.test(e.textContent))`) && await baked() > k0, 90000));
        await sleep(1500);
        await shot(w, 'studio-masculine-photo.png');
      }
      await js(w, `void document.querySelector('#save-avatar').click()`);
      check('avatar is saved', await until(() => js<boolean>(w, `window.kannamma.loadAvatar().then(r=>r?.base==='masculine')`), 5000));
      check('a damaged avatar is refused', await js<boolean>(w, `window.kannamma.saveAvatar({schemaVersion:1,base:'x'}).then(()=>false,()=>true)`));
      check('saved avatar contains no image', await js<boolean>(w, `window.kannamma.loadAvatar().then(r=>!/data:|base64|blob:/.test(JSON.stringify(r)))`));
      check('saved avatar can be deleted', await js<boolean>(w, `window.kannamma.deleteAvatar().then(()=>window.kannamma.loadAvatar()).then(r=>r===null)`));
      const bad = await js<{ ok: boolean; error?: string }>(w, `window.kannamma.analysePhoto(new Uint8Array([1,2,3]), 'feminine')`);
      check('a non-image is refused politely', bad.ok === false && !!bad.error, bad.error);
    } else console.log('SKIP photo checks: run tools/rebuild_identity.sh first');
    await js(w, `void [...document.querySelectorAll('nav button')].find(b=>b.textContent==='Home').click()`);
    check('leaving the studio frees its 3D context', await until(() => js<boolean>(w, `!document.querySelector('#avatar')`), 4000));
    const left = new Set<string>(), heap: number[] = [], exact: number[] = [];
    const cycles: number[] = [];
    const VISITS = Number(process.env.KP_VISITS ?? 40);
    for (let i = 0; i < VISITS; i++) {
      await js(w, `void [...document.querySelectorAll('nav button')].find(b=>b.textContent==='My Companion').click()`); await until(() => js<boolean>(w, `!!document.querySelector('#create-personal')`), 8000); await js(w, `void document.querySelector('#create-personal').click()`);
      await until(() => js<boolean>(w, `!!document.querySelector('[data-base]')`), 8000);
      await js(w, `void document.querySelector('#base-choice [data-base=${i % 2 ? 'masculine' : 'feminine'}]')?.click()`);
      await until(async () => await baked() >= 1, 40000);
      await js(w, `void [...document.querySelectorAll('nav button')].find(b=>b.textContent==='Home').click()`);
      await sleep(2500);
      await js(w, 'globalThis.gc?.()');
      await sleep(400);
      cycles.push(mem());
      const eh = await features.exactHeap(w); exact.push(Math.round((eh.used + eh.backing) * 10) / 10);
      if (i % 5 === 4) console.log('     visit', i + 1, metrics().map((m) => m.join(' ')).join(', '));
      left.add(await js<string>(w, `document.documentElement.dataset.gpuLeft ?? ''`));
      heap.push(Math.round(await js<number>(w, `performance.memory.usedJSHeapSize / 1048576`)));
    }
    const slope = (a: number[]) => { const q = a.slice(4), d: number[] = []; for (let i = 0; i < q.length; i++) for (let j = i + 1; j < q.length; j++) d.push((q[j]! - q[i]!) / (j - i)); return d.sort((x, y) => x - y)[d.length >> 1]!; };      // median slope: one odd reading cannot tilt it
    check('repeated studio visits: no growth', slope(cycles) < 3, `${slope(cycles).toFixed(1)} MB per visit; Home MB: ${cycles.join(', ')}`);
    const peak = (a: number[]) => Math.max(...a);      // readings alternate with garbage collection, so peaks are compared
    if (VISITS < 20) console.log('NOT TESTED: heap growth needs at least 20 visits');      // an empty comparison once passed as -Infinity
    else check('repeated studio visits: exact heap with array buffers does not grow', peak(exact.slice(12)) - peak(exact.slice(1, 9)) < 8, `peak ${peak(exact.slice(1, 9))} -> ${peak(exact.slice(12))} MB: ${exact.join(', ')}; bucketed reading, not judged: ${heap.join(', ')}`);
    check('every geometry and texture is released', [...left].every((x) => x === '0,0'), [...left].join(' | '));
    const before = mem();
    c.setCompanion(true);
    check('companion window opens', await until(() => !!c.getCompanion()?.isVisible()));
    await sleep(1000);
    await shot(c.getCompanion()!, 'companion.png');
    check('companion cannot take keyboard focus', !c.getCompanion()!.isFocusable());
    w.minimize();
    check('minimizing unloads the 3D environment', await until(() => js<boolean>(w, `document.querySelectorAll('canvas').length===0`), 6000));
    await sleep(2000);
    console.log(`     private memory ${before} -> ${mem()} MB`);
    check('companion survives minimize', !!c.getCompanion()?.isVisible());
    w.restore();
    check('restoring reloads the environment', await until(() => js<boolean>(w, `document.querySelectorAll('canvas').length===1`)));
    w.close();
    check('closing destroys the app window', await until(() => c.getApp() === null, 4000));
    await sleep(12000);
    check('companion survives close', !!c.getCompanion()?.isVisible(), `companion-only private memory ${mem()} MB: ${metrics().map((m) => m.join(' ')).join(', ')}`);
    c.setCompanion(false);
    check('companion dismisses', c.getCompanion() === null);
    c.openApp();
    check('app reopens', await until(() => !!c.getApp()?.isVisible()));
    const w2 = c.getApp()!;
    await until(() => js<boolean>(w2, `!!window.kannamma`));
    check('renderer has no Node access', await js<boolean>(w2, `typeof require==='undefined' && typeof process==='undefined'`));
    check('camera is refused', await js<boolean>(w2, `navigator.mediaDevices.getUserMedia({video:true}).then(()=>false,(e)=>e.name==='NotAllowedError')`));
    check('invalid theme is refused', await js<boolean>(w2, `window.kannamma.setTheme('x').then(()=>false,()=>true)`));
    check('no renderer errors', c.rendererErrors.length === 0, c.rendererErrors.slice(0, 3));
  } catch (e) { check('smoke run completed', false, e); }
  console.log(failed ? `SMOKE FAILED (${failed})` : 'SMOKE PASSED');
  c.app.exit(failed ? 1 : 0);
}
