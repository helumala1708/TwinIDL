import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { BrowserWindow } from 'electron';
import { emptyRecord, masculineRecord } from '../shared/avatarRecord';
import { tree, type T } from './smokeFeatures';

type Any = any;
/** A companion made from a picture by the photo test (photo0, photo2, ...). */
const photoRecord = (k: string) => { const { n: _n, f: _f, ...r } = JSON.parse(readFileSync(path.resolve('..', 'phase2-output', 'look', `rec_${k.slice(5)}.json`), 'utf8')); return r; };
const J = (x: unknown) => JSON.stringify(x);
/** Parity with the original, as recorded at runtime from the original itself. Reminders come from the real server; nothing here is a demo event. */
export async function parity(t: T, w0: BrowserWindow, c: Any) {
  let w = w0; const ref = c.reference, who = (process.env.KP_WHO ?? 'kannamma,feminine,masculine').split(','), only = (process.env.KP_T ?? '1,2,3,4,5,7,9,x').split(',');
  await t.js(w, `window.kannamma.saveProfile({companion:{voice:{enabled:${process.env.KP_VOICE === '1'}},animation:0.6},interruption:{quiet:{enabled:false},cooldownMinutes:0,maxPerHour:60,reactToActivity:false,level2:true,voiceNotifications:${process.env.KP_VOICE === '1'}}})`);
  c.desktopOnly(true);
  const add = (title: string, o: Any = {}) => t.js<string>(w, `window.kannamma.api('POST','/v1/items',${J({ kind: 'reminder', type: 'task', title, due: 0, asTask: true, ...o })}.due===0?{...${J({ kind: 'reminder', type: 'task', title, asTask: true, ...o })},due:Date.now()/1000-1}:${J({ kind: 'reminder', type: 'task', title, asTask: true, ...o })}).then(r=>r.data.created?.id??JSON.stringify(r))`);
  const items = () => t.js<Any[]>(w, `window.kannamma.api('GET','/v1/items').then(r=>r.data.items)`);
  const D = () => c.companion.win as BrowserWindow, d = <R,>(x: string) => t.js<R>(D(), x), X = 'window.__desk.director';
  const hook = async () => {
    await t.until(() => !!D(), 8000); await t.until(() => d<boolean>(`!!window.__desk`), 90000);
    await d(`(()=>{if(window.__log)return;window.__log=[];window.__gap=0;{let l=0;window.__gaps=[];const f=(x)=>{const w=window.__desk.director.anim==='walk';if(w&&l){const g=x-l;window.__gap=Math.max(window.__gap,g);if(g>60)window.__gaps.push(Math.round(g))}l=w?x:0;requestAnimationFrame(f)};requestAnimationFrame(f)}const P=window.__desk.director,c=window.__desk.ch;let last='';const t0=performance.now();window.__morph=()=>{const o={};c.object3d.traverse(x=>{const m=x.morphTargetDictionary;if(m&&x.morphTargetInfluences)for(const k in m)o[k]=Math.max(o[k]||0,x.morphTargetInfluences[m[k]])});return o};window.__peak=async(ms)=>{const m={},s=performance.now();while(performance.now()-s<ms){const q=window.__morph();for(const k in q)m[k]=Math.max(m[k]||0,q[k]);await new Promise(r=>setTimeout(r,25))}return Object.fromEntries(Object.entries(m).filter(([,v])=>v>.03).map(([k,v])=>[k,+v.toFixed(2)]))};window.__lines=[];P.onLine=(x)=>window.__lines.push(x);window.__conf=0;new MutationObserver(l=>{for(const r of l)for(const n of r.addedNodes)if(n.style&&n.style.width==='9px')window.__conf++;else if(n.textContent==='!')window.__bang=true}).observe(document.body,{childList:true});setInterval(()=>{const k=P.state+'/'+P.currentAnim+'/'+P.currentMood;if(k!==last){last=k;window.__log.push([+((performance.now()-t0)/1000).toFixed(2),k,+P.position.toFixed(2),+c.object3d.rotation.y.toFixed(2),P.bubble.text.headline])}},16)})()`);
  };
  const state = (s: string, ms = 60000) => t.until(() => d<boolean>(`${X}.state===${J(s)}`), ms);
  const mark = () => d<number>(`window.__log.length`), since = async (n: number) => (await d<Any[][]>(`window.__log.slice(${n})`));
  /** every step of the original, in the original's order (what lies between may differ) */
  const follows = (log: Any[][], want: string[]) => { let i = 0; for (const l of log) { if (i < want.length) { const [s, a, m] = want[i]!.split('/'), [x, y, z] = String(l[1]).split('/'); if (s === x && a!.split('|').includes(y!) && m === z) i++; } } return i === want.length ? '' : `missing ${want[i]} in ${log.map((l) => l[1]).join(' > ')}`; };
  const click = (a: string) => d(`document.querySelector('#lifebubble [data-a=${a}]').click()`);
  const bell = async (title: string, o: Any = {}) => { const id = await add(title, o), r = await c.tick(); if (!(r?.show ?? []).some((e: Any) => e.title === title)) console.log('     NOT SHOWN', title, J(await t.js(w, `window.kannamma.api('GET','/v1/today').then(r=>r.data.waiting)`)), 'id', id); if (process.env.KP_TRACE) console.log('     brain', J(c.brain.current), c.brain.waiting, c.companion.scene, !!c.companion.win); await hook(); return id; };
  for (const kind of who) {
    const rec = kind === 'kannamma' ? { ...emptyRecord('feminine'), provider: 'kannamma' } : (/photo/.test(kind) ? photoRecord(kind) : kind === 'masculine' ? masculineRecord() : emptyRecord('feminine'));
    if (D()) c.companion.hide();
    await t.js(w, `window.kannamma.saveAvatar(${J(rec)})`);
    const N = kind.toUpperCase(); await t.until(() => t.js<boolean>(w, `document.querySelector('#world')?.dataset.who===${J(rec.provider)} && window.__world?.actor?.avatar.base===${J(rec.base)}`), 90000); await t.sleep(1500);
    // ---- 1 arrival, from the real server
    t.check(`${N} 1 hidden at first: no window at all`, !D());
    const id = await bell('Finish the slides', { notes: 'https://docs.example.com/slides' });
    const n0 = 0;
    await state('asking', 60000); const asking = await d<Any>(`(async()=>{const q=await window.__peak(1600);if(${process.env.KP_VOICE==='1'}){const e=performance.now()+25000;let n=0;while(${X}.state==='asking'&&performance.now()<e){const m=await window.__peak(150);for(const k in m)q[k]=Math.max(q[k]||0,m[k])}}return{said:(window.__audio?.said??[]).map(s=>[s.id,s.gender,+s.seconds.toFixed(1),s.waited,s.text]),anim:${X}.currentAnim,mouth:Object.entries(q).filter(([k])=>/Jaw|Lip|Mouth/.test(k)).length,q}})()`);
    if (kind !== 'masculine') await t.shot(D(), `parity-${kind}-ask.png`);
    await state('waiting', 60000);
    let log = await since(n0); const inn = log.find((l) => /^entering\/walk/.test(l[1]));
    t.check(`${N} 1 enters, walks, turns, waves, speaks, waits: as the original`, !follows(log, ref.arrive), follows(log, ref.arrive) || log.map((l) => l[1]).join(' > '));
    t.check(`${N} 1 comes from beyond the right edge`, !!inn && inn[2] > await d<number>(`window.__desk.stage.worldW/2-0.4`), inn?.[2]);
    const walk = log.filter((l) => /^entering\/walk/.test(l[1]))[0]!, stop = log.find((l) => /^entering\/idle/.test(l[1]))!, speed = Math.abs(stop[2] - walk[2]) / (stop[0] - walk[0]);
    t.check(`${N} 1 walks at the original's speed, so her feet do not slide`, Math.abs(speed - ref.walkSpeed) < 0.17, `${speed.toFixed(2)} m/s, longest frame while walking ${Math.round(await d<number>(`window.__gap`))} ms, over 60 ms: ${await d(`window.__gaps.join()`)}`);
    t.check(`${N} 1 the words come from the real brain`, await d<boolean>(`${X}.bubble.text.headline.length>0`) && c.brain.current?.headline === await d<string>(`${X}.bubble.text.headline`), `${c.brain.current?.headline} ${c.brain.current?.line}`);
    t.check(`${N} 1 her lips move while she speaks`, asking.mouth >= 4, J(asking.q)); if (process.env.KP_VOICE === '1') t.check(`${N} 1 and real sound came out, in a fitting voice`, asking.said.length > 0 && asking.said.every((s: Any) => s[1] === (kind === 'masculine' ? 'male' : 'female') || s[1] === kind || s[1] === 'feminine' && kind !== 'masculine'), J(asking.said));
    t.check(`${N} 1 the answers are Done, Not yet, Forgot completely`, (await d<string>(`[...document.querySelectorAll('#opts button')].map(b=>b.textContent).join()`)) === 'Done,Not yet,Forgot completely');
    if (only.includes('x')) {
      t.check(`${N} blinks`, ((await d<Any>(`window.__peak(7000)`)).X_BlinkLeft ?? 0) > 0.8);
      const head = await d<number[]>(`(async()=>{const c=window.__desk.ch,o=[],r=${X}.position;for(const x of[20,innerWidth-20]){for(let i=0;i<30;i++){c.lookAt({x,y:300});await new Promise(r=>setTimeout(r,33))}const h=c.object3d.getObjectByName('mixamorigHead').matrixWorld.elements;o.push(Math.round(Math.atan2(h[8],h[10])*57.3))}c.lookAt(null);return o})()`);
      t.check(`${N} turns her head and eyes to the pointer`, head[1]! - head[0]! > 25, head.join(' .. '));
      const p = await mark(); await d(`void ${X}.poke()`); await t.sleep(700);
      t.check(`${N} startles when touched: "${ref.poke_line}"`, (await d<string>(`${X}.currentAnim+'/'+${X}.currentMood`)) === 'react/shocked' && (await d<string>(`${X}.bubble.text.headline`)) === ref.poke_line, (await since(p)).map((l) => l[1]).join(' > ')); await t.until(() => d<boolean>(`!${X}.poking`), 9000);
      t.check(`${N} then goes on waiting for the answer`, await t.until(() => d<boolean>(`${X}.state==='waiting'&&${X}.bubble.buttonsShowing`), 6000));
      const f = await mark(); t.check(`${N} looks around when ignored`, await t.until(() => d<boolean>(`${X}.currentAnim==='lookAround'`), 16000), (await since(f)).map((l) => l[1]).join(' > '));
    }
    // ---- 2 done
    let n = await mark(); await click('done'); await t.sleep(900); const hap = await d<Any>(`window.__peak(400)`); if (kind !== 'masculine') await t.shot(D(), `parity-${kind}-done.png`); await state('hidden', 60000); log = await since(n);
    t.check(`${N} 2 Done: happy, jumps, dances, waves, walks off, hides: as the original`, !follows(log, ref.done), follows(log, ref.done) || log.map((l) => l[1]).join(' > '));
    t.check(`${N} 2 confetti`, (await d<number>(`window.__conf`)) === ref.confetti, await d(`window.__conf`));
    t.check(`${N} 2 a happy face`, hap.X_SmileGentle > 0.25 && hap.X_LidSmileLeft > 0.4 && hap.X_CheekRaiseL > 0.1, J(hap));
    t.check(`${N} 2 the task is really done in the database`, (await items()).filter((i) => i.title === 'Finish the slides').every((i) => i.status === 'done'));
    t.check(`${N} 2 the window is hidden and draws nothing`, !D() || !D().isVisible() && (await d<number>(`(async()=>{const a=window.__desk.frames;await new Promise(r=>setTimeout(r,1200));return window.__desk.frames-a})()`)) === 0); void id;
    // ---- 3 not yet
    if (only.includes('3')) {
      const i3 = await bell('Call mother'); await state('waiting', 90000); n = await mark(); await click('not_yet'); await t.sleep(1500); const sad = await d<Any>(`window.__peak(500)`); if (kind !== 'masculine') await t.shot(D(), `parity-${kind}-sad.png`); await state('hidden', 90000); log = await since(n);
      t.check(`${N} 3 Not yet: sad, sad walk, looks back, leaves: as the original`, !follows(log, ref.not_yet), follows(log, ref.not_yet) || log.map((l) => l[1]).join(' > '));
      t.check(`${N} 3 she promised to come back`, await d<boolean>(`window.__lines.some(x=>/I'll come back!/.test(x))`), await d(`window.__lines.slice(-4)`));
      t.check(`${N} 3 a sad face, brows included`, sad.X_BlinkLeft > 0.25 && sad.X_BrowInnerUp > 0.4, J(sad));
      const it = (await items()).find((i) => i.id === i3); t.check(`${N} 3 really rescheduled, about an hour from now`, it?.status === 'open' && Math.abs(it.due - Date.now() / 1000 - 3600) < 120, it && it.due - Date.now() / 1000);
    }
    // ---- 4 forgot
    if (only.includes('4')) {
      await bell('Send the report', { notes: 'https://docs.example.com/report' }); await state('waiting', 90000); n = await mark(); const links = c.openedLinks.length; await click('forgot'); await t.sleep(600); const sh = await d<Any>(`window.__peak(700)`); if (kind !== 'masculine') await t.shot(D(), `parity-${kind}-forgot.png`); await t.until(() => d<boolean>(`${X}.currentMood==='stern'`), 15000); await t.sleep(700); const st = await d<Any>(`window.__peak(500)`); await state('hidden', 90000); log = await since(n);
      t.check(`${N} 4 Forgot: shocked, stern, scolds, leaves: as the original`, !follows(log, ref.forgot), follows(log, ref.forgot) || log.map((l) => l[1]).join(' > '));
      t.check(`${N} 4 the "!" pops`, await d<boolean>(`!!window.__bang`)); t.check(`${N} 4 a shocked face`, sh.X_EyeWideLeft > 0.3 && sh.X_BrowInnerUp > 0.4, J(sh)); t.check(`${N} 4 a stern face`, (st.X_BrowDownLeft ?? 0) > 0.3, J(st));
      t.check(`${N} 4 help is offered: the task's own page is opened`, c.openedLinks.length > links && c.openedLinks.at(-1) === 'https://docs.example.com/report');
    }
    // ---- 5 no answer
    if (only.includes('5')) {
      const i5 = await bell('Water the plants'); await state('waiting', 90000); n = await mark(); await d(`(()=>{${X}.patience=12})()`); t.check(`${N} 5 waits three minutes in real use`, c.brain.current ? (await d<number>(`${X}.reminder.ignored.afterMs`)) === 180000 : false);
      await state('hidden', 60000); log = await since(n);
      t.check(`${N} 5 waits, looks around, says one soft line, leaves`, log.some((l) => /lookAround/.test(l[1])) && log.some((l) => /reacting\/sadIdle\/sad/.test(l[1])) && log.some((l) => /^leaving\/walk/.test(l[1])), log.map((l) => l[1]).join(' > '));
      await c.tick(); await t.sleep(1500); t.check(`${N} 5 does not come back at once`, (await d<string>(`${X}.state`)) === 'hidden' && !c.brain.current);
      const it = (await items()).find((i) => i.id === i5); t.check(`${N} 5 the silence is remembered by the brain`, it?.brain?.ignored === 1 && it.due > Date.now() / 1000 + 800, J(it?.brain));
    }
    // ---- 7 interruption
    if (only.includes('7')) {
      await bell('Small thing', { priority: 'medium' }); await state('waiting', 90000); await click('done'); await t.until(() => d<boolean>(`/dance|hipHop|jump/.test(${X}.currentAnim)`), 15000); await t.sleep(500); n = await mark();
      const big = await t.js<string>(w, `window.kannamma.api('POST','/v1/items',{kind:'meeting',title:'Board meeting',due:Date.now()/1000+120,link:'https://meet.google.com/abc-defg-hij'}).then(r=>r.data.created.id)`); await c.tick();
      t.check(`${N} 7 a meeting interrupts her dance`, await t.until(() => d<boolean>(`${X}.state==='entering'||${X}.state==='asking'`), 6000));
      const calm = await d<Any>(`(async()=>{const c=window.__desk.ch;let frozen=0,last=null,max=0;for(let i=0;i<40;i++){await new Promise(r=>setTimeout(r,50));const h=c.object3d.getObjectByName('mixamorigLeftHand').matrixWorld.elements.slice(12,15);if(last){const m=Math.hypot(h[0]-last[0],h[1]-last[1],h[2]-last[2]);max=Math.max(max,m);if(m<1e-6)frozen++}last=h}let w=0;for(const[,a]of c.actions)w+=a.isRunning()?a.getEffectiveWeight():0;return{frozen,max,w}})()`);
      t.check(`${N} 7 no frozen pose, no jump, one animation in charge`, calm.frozen < 6 && calm.max < 0.5 && calm.w < 1.35, J(calm));
      await state('waiting', 60000); t.check(`${N} 7 and asks with the meeting's answers`, (await d<string>(`[...document.querySelectorAll('#opts button')].map(b=>b.textContent).join()`)) === 'Join,Snooze,Dismiss', (await since(n)).map((l) => l[1]).join(' > '));
      const L = c.openedLinks.length; await click('join'); await state('hidden', 60000); t.check(`${N} 7 Join opens the meeting`, c.openedLinks.length > L && /meet\.google/.test(c.openedLinks.at(-1))); void big;
    }
    // ---- 9 an answer that cannot be saved, and a reminder that is dismissed without an answer
    if (only.includes('9')) {
      await bell('Save me'); await state('waiting', 90000); n = await mark(); const conf = await d<number>(`window.__conf`);
      c.failNext(1); await click('done'); await t.sleep(2500); log = await since(n);
      t.check(`${N} 9 an answer that was not saved is not celebrated`, !log.some((l) => /jump|dance|hipHop|happy/.test(l[1])) && (await d<number>(`window.__conf`)) === conf, log.map((l) => l[1]).join(' > '));
      t.check(`${N} 9 she says so, and asks again`, await t.until(() => d<boolean>(`${X}.state==='waiting'&&${X}.bubble.buttonsShowing`), 15000) && await d<boolean>(`window.__lines.some(x=>/could not save/.test(x))`)); t.check(`${N} 9 and the task is still open`, (await items()).some((i) => i.title === 'Save me' && i.status === 'open'));
      n = await mark(); await click('done'); await state('hidden', 60000); t.check(`${N} 9 the second try is saved and celebrated`, (await since(n)).some((l) => /jump/.test(l[1])) && (await items()).filter((i) => i.title === 'Save me').every((i) => i.status === 'done'));
      const lost = await bell('Lost'); await state('waiting', 90000); c.setCompanion(false); await t.sleep(1500); t.check(`${N} 9 dismissed without an answer: the brain is told and is free again`, !c.brain.current && (await items()).find((i) => i.id === lost)?.brain?.ignored === 1);
      await bell('Next one'); t.check(`${N} 9 and the next reminder still comes`, await state('waiting', 90000)); await d(`void ${X}.walkToSpot('center')`); t.check(`${N} 9 the reminder survives`, await d<boolean>(`!!${X}.reminder`)); await t.sleep(500); await click('done'); await state('hidden', 60000);
      const page = await bell('Ticked on a page'); await state('waiting', 90000); await t.js(w, `window.kannamma.api('POST','/v1/items/${page}/done',{})`); await c.tick(); t.check(`${N} 9 answered on a page: she stops asking and leaves`, !c.brain.current && await state('hidden', 30000));
    }
    if (only.includes('real')) {
      await bell('Real patience'); await state('waiting', 90000); const t0 = Date.now(); n = await mark(); await t.until(() => d<boolean>(`${X}.state==='reacting'`), 200000); const s0 = (Date.now() - t0) / 1000; t.check(`${N} 5 gives up after the original's three minutes, in real time`, s0 > 176 && s0 < 190, `${s0.toFixed(1)} s`); log = await since(n); t.check(`${N} 5 looking around meanwhile`, log.filter((l) => /lookAround/.test(l[1])).length >= 8, log.filter((l) => /lookAround/.test(l[1])).length); await state('hidden', 40000);
    }
    if (only.includes('x')) {
      t.check(`${N} all 21 clips belong to this character`, (await d<number>(`window.__desk.ch.available.length`)) === 21);
      const moods = await d<Record<string, Any>>(`(async()=>{const c=window.__desk.ch,o={};c.eyeLife.nextBlink=1e9;for(const m of['neutral','happy','sad','shocked','stern','encouraging','sleeping']){c.setMood(m);c.eyeLife.nextBlink=1e9;for(let i=0;i<50;i++)c.update(1/30);c.eyeLife.nextBlink=1e9;o[m]=window.__morph()}c.setMood('neutral');return o})()`);
      for (const [m, v] of Object.entries(ref.moods as Record<string, Record<string, number>>)) for (const [k, x] of Object.entries(v)) t.check(`${N} mood ${m}: ${k} as the original`, Math.abs((moods[m]?.[k] ?? 0) - x) < 0.16, `${(moods[m]?.[k] ?? 0).toFixed(2)} / ${x}`);
      console.log('     memory', kind, J(tree()));
    }
  }
  c.desktopOnly(false);
  void w;
}

/** The same Director inside the five rooms. */
export async function rooms(t: T, w: BrowserWindow, c: Any) {
  const X = 'window.__world.actor.director', js = <R,>(x: string) => t.js<R>(w, x);
  await js(`window.kannamma.saveProfile({companion:{voice:{enabled:false},animation:0.6},interruption:{quiet:{enabled:false},cooldownMinutes:0,maxPerHour:12,reactToActivity:false}})`);
  const go = async (n: string) => { await js(`void [...document.querySelectorAll('nav button')].find(b=>b.textContent===${J(n)}).click()`); await t.sleep(350); };
  for (const kind of (process.env.KP_WHO ?? 'kannamma,feminine,masculine').split(',')) {
    const rec = kind === 'kannamma' ? { ...emptyRecord('feminine'), provider: 'kannamma' } : (/photo/.test(kind) ? photoRecord(kind) : kind === 'masculine' ? masculineRecord() : emptyRecord('feminine')), N = kind.toUpperCase();
    await js(`window.kannamma.saveAvatar(${J(rec)})`); await go('Reminders'); await go('Home');
    await t.until(() => js<boolean>(`document.querySelector('#world')?.dataset.who===${J(rec.provider)} && window.__world?.actor?.avatar.base===${J(rec.base)} && !!window.__performer`), 90000); await js(`window.__world.eager=true`);
    await js(`(()=>{const P=${X};window.__log=[];window.__lines=[];P.onLine=(x)=>window.__lines.push(x);window.__conf=0;window.__xz=[];new MutationObserver(l=>{for(const r of l)for(const n of r.addedNodes)if(n.style&&n.style.width==='9px')window.__conf++}).observe(document.body,{childList:true});let last='';clearInterval(window.__iv);window.__iv=setInterval(()=>{const k=P.state+'/'+P.currentAnim+'/'+P.currentMood;if(k!==last){last=k;window.__log.push([performance.now(),k])}const e=P.ch.object3d.matrixWorld.elements;window.__xz.push([+e[12].toFixed(2),+e[14].toFixed(2)])},16)})()`);
    const mark = () => js<number>(`window.__log.length`), since = (n: number) => js<Any[][]>(`window.__log.slice(${n})`), state = (x: string, ms = 60000) => t.until(() => js<boolean>(`${X}.state===${J(x)}`), ms);
    const follows = (log: Any[][], want: string[]) => { let i = 0; for (const l of log) { const [x, a, m] = String(l[1]).split('/'); if (i < want.length) { const [y, b, n] = want[i]!.split('/'); if (x === y && b!.split('|').includes(a!) && m === n) i++; } } return i === want.length ? '' : `missing ${want[i]} in ${log.map((l) => l[1]).join(' > ')}`; };
    if (kind === 'kannamma') for (const th of ['rebel', 'noir', 'muse', 'bloom', 'dream'] as const) {
      t.setTheme(th); await t.until(() => js<boolean>(`document.querySelector('#world').dataset.scene==='${th}'`), 20000); await t.sleep(500);
      const ids = await js<string[]>(`window.__world.spots.map(s=>s.id)`); await js(`(()=>{clearInterval(window.__nv);window.__np=[];window.__nv=setInterval(()=>{const e=${X}.ch.object3d.matrixWorld.elements;window.__np.push([e[12],e[14]])},30)})()`); for (const id of [...ids, ids[0], ids[2], ids[1], ids[3]]) { await js(`void ${X}.walkToSpot('${id}')`); await t.sleep(250); await t.until(() => js<boolean>(`${X}.state==='resting'&&${X}.target===null&&${X}.anim==='idle'`), 20000); await t.sleep(250); t.check(`room ${th}: she reaches ${id}`, (await js<string>(`${X}.position_`)) === id && (await js<number>(`(()=>{const s=window.__world.spots.find(s=>s.id==='${id}'),e=${X}.ch.object3d.matrixWorld.elements;return Math.hypot(e[12]-s.x,e[14]-s.z)})()`)) < 0.5); }
      const bad = await js<string[]>(`window.__world.inFurniture(window.__np)`); t.check(`room ${th}: nowhere on her real way was she inside furniture`, bad.length === 0, `${await js(`window.__np.length`)} points; ${bad.join(', ')}`);
      t.check(`room ${th}: she is still herself`, (await js<string>(`document.querySelector('#world').dataset.identity`)) === await js<string>(`${X}.ch.fingerprint()`));
    }
    t.setTheme('bloom'); await t.sleep(800); await state('resting', 10000);
    const bell = async (title: string) => { const id = await js<string>(`window.kannamma.api('POST','/v1/items',{kind:'reminder',type:'task',title:${J(title)},asTask:true,due:Date.now()/1000-1}).then(r=>r.data.created.id)`); await c.tick(); return id; };
    await t.sleep(1500); await t.until(() => js<boolean>(`${X}.state==='resting'&&${X}.anim==='idle'&&!${X}.speaking`), 20000); await js(`${X}.walkToSpot(window.__world.spots.find(s=>s.id!=='center').id)`); t.check(`${N} walks to a place in the room`, await t.until(() => js<boolean>(`${X}.state==='resting'&&${X}.position_&&${X}.position_!=='center'&&${X}.target===null`), 20000));
    let n = await mark(); await bell('Finish the slides');
    t.check(`${N} room: the real brain plays in the room, not on the desktop`, await state('waiting', 60000) && c.stageNow() === 'room' && !c.companion.win, (await since(n)).map((l) => l[1]).join(' > '));
    t.check(`${N} room: walks over, turns, waves, speaks, waits`, !follows(await since(n), ['entering/walk/neutral', 'entering/idle/neutral', 'asking/wave/neutral', 'asking/talk/neutral', 'waiting/idle/neutral']), follows(await since(n), ['entering/walk/neutral', 'entering/idle/neutral', 'asking/wave/neutral', 'asking/talk/neutral', 'waiting/idle/neutral']));
    const face = await js<number>(`(()=>{const e=${X}.ch.object3d.matrixWorld.elements,W=window.__world;return Math.abs(Math.atan2(e[8],e[10])-Math.atan2(W.camera.position.x-e[12],W.camera.position.z-e[14]))*57.3})()`); t.check(`${N} room: she faces the user`, face < 12, face.toFixed(0)); await t.shot(w, `room-${kind}-ask.png`);
    n = await mark(); await js(`document.querySelector('#lifebubble [data-a=done]').click()`); await t.sleep(1000); await t.shot(w, `room-${kind}-done.png`); const rest = await state('resting', 60000); await t.sleep(250); if (!rest) console.log('     STUCK', J(await js(`(()=>{const D=${X};return{state:D.state,yaw:D.yaw,yawT:D.yawT,turn:!!D.turnRes,target:D.target,x:D.x,path:D.path,legs:D.legs,talking:D.talking,tr:D.place.track.rotation.y}})()`)));
    t.check(`${N} room: Done is celebrated, then she goes back to her place`, !follows(await since(n), ['reacting/idle/happy', 'reacting/jump/happy', 'reacting/dance|hipHop/happy', 'reacting/wave/happy', 'leaving/walk/happy', 'resting/idle/neutral']) && (await js<number>(`window.__conf`)) === 50, follows(await since(n), ['reacting/idle/happy', 'reacting/jump/happy', 'reacting/dance|hipHop/happy', 'reacting/wave/happy', 'leaving/walk/happy', 'resting/idle/neutral']));
    await t.sleep(600); await bell('Call mother'); await state('waiting', 60000); n = await mark(); await js(`document.querySelector('#lifebubble [data-a=not_yet]').click()`); await t.sleep(400); await state('resting', 90000);
    t.check(`${N} room: Not yet: sad, sad walk, looks back, goes`, !follows(await since(n), ['reacting/sadIdle/sad', 'reacting/sadWalk/sad', 'reacting/sadIdle/sad', 'leaving/sadWalk/sad', 'resting/idle/neutral']), follows(await since(n), ['reacting/sadIdle/sad', 'reacting/sadWalk/sad', 'reacting/sadIdle/sad', 'leaving/sadWalk/sad', 'resting/idle/neutral']));
    n = await mark(); await js(`(()=>{const h=window.__world.headOnScreen(),f=window.__world.footOnScreen(),c=document.querySelector('#world');for(const k of['pointerdown','pointerup'])c.dispatchEvent(new PointerEvent(k,{clientX:h.x,clientY:(h.y+f.y)/2,pointerId:1,bubbles:true}))})()`); await t.sleep(700);
    t.check(`${N} room: startles when clicked`, (await since(n)).some((l) => /react\/shocked/.test(l[1])), (await since(n)).map((l) => l[1]).join(' > ')); await t.until(() => js<boolean>(`!${X}.poking&&${X}.state==='resting'&&!${X}.talking`), 12000);
    // events of the day, through the app and the real server
    await t.sleep(600); n = await mark(); await js(`(async()=>{const r=await window.kannamma.api('POST','/v1/items',{kind:'task',title:'Wash the cup'});await window.kannamma.api('POST','/v1/items/'+r.data.created.id+'/complete',{})})()`);
    t.check(`${N} room: a task ticked off anywhere makes her jump for joy`, await t.until(async () => (await since(n)).some((l) => /jump\/happy/.test(l[1])), 8000), (await since(n)).map((l) => l[1]).join(' > ')); await t.until(() => js<boolean>(`${X}.state==='resting'&&${X}.anim==='idle'`), 30000);
    await js(`window.kannamma.api('POST','/v1/focus',{minutes:25})`); await t.sleep(900); n = await mark(); await js(`(async()=>{const r=await window.kannamma.api('POST','/v1/items',{kind:'task',title:'Quiet cup'});await window.kannamma.api('POST','/v1/items/'+r.data.created.id+'/complete',{})})()`); await t.sleep(2500); t.check(`${N} room: in focus nothing is celebrated aloud`, !(await since(n)).some((l) => /jump|dance|wave|talk/.test(l[1])), (await since(n)).map((l) => l[1]).join(' > ')); await bell('Held'); await t.sleep(1500); t.check(`${N} room: focus holds her back`, (await js<string>(`${X}.state`)) === 'resting' && !c.brain.current); n = await mark(); await js(`window.kannamma.api('POST','/v1/focus',{})`); t.check(`${N} room: the end of focus is greeted`, await t.until(async () => (await since(n)).some((l) => /wave\/happy/.test(l[1])), 8000)); await t.until(() => js<boolean>(`${X}.state==='resting'&&${X}.anim==='idle'`), 20000);
    await c.tick(); t.check(`${N} room: and what was held comes now`, await state('waiting', 40000)); await js(`document.querySelector('#lifebubble [data-a=done]').click()`); await t.sleep(300); await state('resting', 60000);
    await js(`window.dispatchEvent(new CustomEvent('kannamma:ask',{detail:'Show me a dance'}))`); t.check(`${N} room: dances in conversation`, await t.until(() => js<boolean>(`/dance|hipHop/.test(${X}.anim)&&${X}.mood==='happy'`), 8000)); await t.until(() => js<boolean>(`${X}.state==='resting'&&!${X}.talking`), 30000);
    n = await mark(); await js(`window.kannamma.saveProfile({interruption:{quiet:{enabled:true,start:'00:00',end:'23:59'}}})`); await c.tick(); t.check(`${N} room: sleeps in quiet hours`, await t.until(() => js<boolean>(`${X}.mood==='sleeping'`), 20000)); await t.sleep(700); t.check(`${N} room: with closed eyes`, (await js<number>(`(()=>{let m=0;${X}.ch.object3d.traverse(o=>{const i=o.morphTargetDictionary?.X_BlinkLeft;if(i!==undefined&&o.morphTargetInfluences)m=Math.max(m,o.morphTargetInfluences[i])});return m})()`)) > 0.8);
    await js(`window.kannamma.saveProfile({interruption:{quiet:{enabled:false}}})`); await c.tick(); t.check(`${N} room: and wakes`, await t.until(() => js<boolean>(`${X}.mood==='neutral'`), 20000));
    const xz = await js<number[][]>(`window.__xz`), b = [Math.min(...xz.map((p) => p[0]!)), Math.max(...xz.map((p) => p[0]!)), Math.min(...xz.map((p) => p[1]!)), Math.max(...xz.map((p) => p[1]!))]; t.check(`${N} room: never left the floor`, b[0]! > -3.3 && b[1]! < 3.3 && b[2]! > -3 && b[3]! < 3, b.join(' '));
    const f0 = await js<number>(`+document.querySelector('#world').dataset.frames`); await t.sleep(4000); console.log('     room', kind, ((await js<number>(`+document.querySelector('#world').dataset.frames`)) - f0) / 4, 'fps', J(tree()));
  }
}
