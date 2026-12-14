import { execFileSync } from 'node:child_process';
import { screen, type BrowserWindow } from 'electron';
import { emptyRecord } from '../shared/avatarRecord';

export interface T {
  check(name: string, ok: boolean, info?: unknown): void;
  js<R>(w: BrowserWindow, code: string): Promise<R>;
  until(fn: () => Promise<boolean> | boolean, ms?: number): Promise<boolean>;
  shot(w: BrowserWindow, name: string): Promise<void>;
  file?(name: string, dataUrl: string): void;
  sleep(ms: number): Promise<unknown>;
  setTheme(id: 'rebel' | 'noir' | 'muse' | 'bloom' | 'dream'): void;
}
export const click = (t: T, w: BrowserWindow, sel: string) => t.js(w, `(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)throw new Error('missing '+${JSON.stringify(sel)});e.click();return true})()`);
export const page = async (t: T, w: BrowserWindow, name: string) => { await t.js(w, `void [...document.querySelectorAll('nav button')].find(b=>b.textContent===${JSON.stringify(name)}).click()`); await t.sleep(350); };
export const type = (t: T, w: BrowserWindow, sel: string, v: string) => t.js(w, `(()=>{const i=document.querySelector(${JSON.stringify(sel)});const p=Object.getPrototypeOf(i);Object.getOwnPropertyDescriptor(p,'value').set.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event(i.tagName==='SELECT'?'change':'input',{bubbles:true}));return true})()`);

/** Phase 5 */
export async function wardrobe(t: T, w: BrowserWindow) {
  const worn = () => t.js<Record<string, { id: string; colors?: Record<string, string> }>>(w, `window.kannamma.loadAvatar().then(r=>r.outfit)`);
  const identity = () => t.js<string>(w, `window.__world.actor.avatar.fingerprint()`);
  const meshes = () => t.js<string[]>(w, `(()=>{const o=[];window.__world.actor.avatar.object3d.traverse(m=>{if(m.isMesh&&m.visible&&/^(G_|K_(Cardigan|Top|Skirt|Tights|Loafers))/.test(m.name))o.push(m.name)});return o})()`);
  for (const base of ['masculine', 'feminine'] as const) {
    await t.js(w, `window.kannamma.saveAvatar(${JSON.stringify(emptyRecord(base))})`);
    await page(t, w, 'Home');
    await page(t, w, 'Wardrobe');
    t.setTheme('rebel');
    await t.until(() => t.js<boolean>(w, `document.querySelector('#world')?.dataset.avatar===${JSON.stringify(base)} && !!document.querySelector('[data-item]')`), 30000);
    const head0 = await t.js<string>(w, `JSON.stringify([...window.__world.actor.avatar.person.points().slice(0,60)])`);
    for (const id of ['rebel', 'noir', 'muse', 'bloom', 'dream'] as const) {
      t.setTheme(id);
      await t.until(() => t.js<boolean>(w, `document.querySelector('#wear-theme').textContent.toLowerCase().includes('${id}')`));
      await t.sleep(300);
      await click(t, w, '#wear-theme');
      const ok = await t.until(async () => { const o = await worn(); return Object.values(o).some((i) => i.id.startsWith(id) || (id === 'bloom' && i.id.startsWith('classic'))) && (await meshes()).length >= 3; }, 8000);
      await t.sleep(500);
      const pics = await t.js<boolean>(w, `[...document.querySelectorAll('.garments img')].every(i=>i.complete?i.naturalWidth>0:true)`);
      t.check(`${base} ${id}: outfit is worn as real meshes`, ok && pics, (await meshes()).join(' '));
      await t.shot(w, `wardrobe-${base}-${id}.png`);
    }
    t.check(`${base}: clothes never change the face`, await t.js<string>(w, `JSON.stringify([...window.__world.actor.avatar.person.points().slice(0,60)])`) === head0);
  }
  t.setTheme('muse');
  await t.sleep(800);
  await click(t, w, '[data-slot=top]');
  await t.sleep(200);
  await click(t, w, '[data-item=muse-blouse]');
  t.check('one garment can be changed alone (a dress gives way to top and bottom)', await t.until(async () => { const o = await worn(); return o.top?.id === 'muse-blouse' && !o.full && !!o.bottom; }, 5000));
  await t.until(() => t.js<boolean>(w, `!!document.querySelector('[data-part]')`), 4000);
  await type(t, w, '[data-part]', '#2244aa');
  t.check('colour is changed on the mesh and saved', await t.until(async () => { const o = await worn(), c = await t.js<string>(w, `(()=>{let c='';window.__world.actor.avatar.object3d.traverse(m=>{if(m.name==='G_muse-blouse')c=[m.material].flat()[0].color.getHexString()});return c})()`); return o.top?.colors?.Fabric === '#2244aa' && c === '2244aa'; }, 5000));
  await type(t, w, '#fav-name', 'Test look');
  await click(t, w, '#fav-save');
  t.check('favourite outfit is saved', await t.until(() => t.js<boolean>(w, `!!document.querySelector('[data-fav="Test look"]')`), 4000));
  await click(t, w, '#theme-defaults');
  t.check('theme defaults are restored', await t.until(async () => !(await worn()).top?.colors, 5000));
  await page(t, w, 'Home');
  await page(t, w, 'Wardrobe');
  t.check('favourites survive leaving the page', await t.until(() => t.js<boolean>(w, `!!document.querySelector('[data-fav="Test look"]')`), 5000));
  await click(t, w, '[data-fav="Test look"]');
  t.check('a favourite can be worn again', await t.until(async () => (await worn()).top?.colors?.Fabric === '#2244aa', 5000));
  t.check('unknown garments are ignored, not guessed', await t.js<boolean>(w, `window.__world.actor.avatar.person.setOutfit({top:{id:'nothing-like-this'},bottom:{id:'basic-jeans'}}).then(()=>true,()=>false)`));
  // every clip, dressed: nothing becomes invalid
  const bad = await t.js<string[]>(w, `(async()=>{const a=window.__world.actor.avatar.person,bad=[];await a.setOutfit({full:{id:'dream-dress'},outer:{id:'dream-knit'},footwear:{id:'dream-flats'}});for(const c of a.clipNames){a.play(c);for(let i=0;i<24;i++)a.tick(a.clipLength(c)/24);a.object3d.traverse(m=>{if(m.isSkinnedMesh&&m.name.startsWith('G_')){m.computeBoundingBox();const b=m.boundingBox;if(![b.min.x,b.max.y].every(Number.isFinite)||b.max.y-b.min.y>2.5)bad.push(c+' '+m.name)}})}a.play('idle');return bad})()`);
  t.check('garments stay intact through all 21 clips', bad.length === 0, bad.slice(0, 4).join(', '));
  void identity;
}

/** Phase 6: the whole path a new person takes, through the real interface. */
export async function signIn(t: T, w: BrowserWindow) {
  await t.until(() => t.js<boolean>(w, `window.kannamma.getState().then(s=>s.ready)`), 30000);
  if (await t.js<boolean>(w, `window.kannamma.getState().then(s=>!!s.user)`)) return;
  await t.js(w, `window.kannamma.register({email:'tester@example.com',password:'a long test phrase',name:'Tester',timeZone:'Asia/Kolkata'})`);
  await t.js(w, `window.kannamma.saveProfile({onboarding:'done',companion:{name:'Kannamma'}})`);
  await t.until(() => t.js<boolean>(w, `!!document.querySelector('nav button')`), 8000);
}
export async function accounts(t: T, w: BrowserWindow, c: { face: string; relaunch?: () => Promise<BrowserWindow> }) {
  const has = (sel: string, ms = 8000) => t.until(() => t.js<boolean>(w, `!!document.querySelector(${JSON.stringify(sel)})`), ms);
  const at = (step: string, ms = 10000) => has(`#onboarding[data-step=${step}]`, ms), js0 = (x: string) => t.js<boolean>(w, x), next = async () => { await t.until(() => js0(`!document.querySelector('#next')?.disabled`), 8000); await t.sleep(100); await click(t, w, '#next'); };
  const state = () => t.js<{ user: { email: string; name: string } | null; profile: { onboarding: string; themeId: string; companion: { name: string; personality: string } } | null }>(w, `window.kannamma.getState()`);
  t.check('local server starts and the welcome page shows', await has('#welcome', 30000));
  t.check('nothing works before logging in', (await t.js<number>(w, `window.kannamma.api('GET','/v1/me').then(r=>r.status)`)) === 401 && (await t.js(w, `window.kannamma.loadAvatar()`)) === null);
  t.check('addresses outside the list are refused', await t.js<boolean>(w, `Promise.all(['/v1/auth/login','/v1/docs/avatar','/v1/../x','http://x','/v1/me/export'].map(p=>window.kannamma.api('POST',p,{}).then(()=>false,()=>true))).then(a=>a.every(Boolean))`));
  await t.sleep(1200); await t.shot(w, 'onboard-1-welcome.png');
  await click(t, w, '#go-signup');
  await has('#name');
  await type(t, w, '#name', 'Asha'); await type(t, w, '#email', 'asha@example.com'); await type(t, w, '#password', 'shortpw');
  await t.js(w, `void document.querySelector('form').requestSubmit()`); await t.sleep(500);
  t.check('a weak password is refused', !(await state()).user);
  await type(t, w, '#password', 'a river under stars');
  await click(t, w, '#submit');
  t.check('account is created and the first page opens', await at('photo'));
  t.check('the page never receives the session token', !/token/i.test(JSON.stringify(await t.js(w, `window.kannamma.getState()`))));
  t.check('the photograph is optional', await js0(`!document.querySelector('#next').disabled&&!!document.querySelector('[data-how=asis]')`)); await t.shot(w, 'onboard-2-photo.png');
  await click(t, w, '[data-how=photo]');
  await t.js(w, `(async()=>{const b=Uint8Array.from(atob('${c.face}'),c=>c.charCodeAt(0));const d=new DataTransfer();d.items.add(new File([b],'me.png',{type:'image/png'}));const i=document.querySelector('#ob-photo');i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  await t.sleep(300); await next();
  t.check('feminine or masculine must be chosen by the person', await at('base') && await js0(`document.querySelector('#next').disabled`));
  await click(t, w, '[data-base=feminine]'); await t.until(() => js0(`!document.querySelector('#next').disabled`), 8000); await next(); await at('avatar');
  t.check('the photograph becomes an avatar', await t.until(() => t.js<boolean>(w, `[...document.querySelectorAll('.panel summary')].some(e=>/could not be measured/.test(e.textContent))`), 90000));
  await t.sleep(1500); await t.shot(w, 'onboard-3-avatar.png');
  await t.js(w, `(()=>{const i=document.querySelector('input[data-key="body-waist"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'0.4');i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  await t.sleep(900);
  await click(t, w, '#save-avatar');
  t.check('appearance is customised and saved', await at('theme') && await t.js<boolean>(w, `window.kannamma.loadAvatar().then(r=>r.provider==='procedural' && r.body.waist===0.4 && Object.keys(r.identity.weights).length>10)`));
  t.check('theme step', await at('theme')); await click(t, w, '[data-world=noir]'); await t.sleep(1200); await t.shot(w, 'onboard-4-theme.png'); await next();
  t.check('wardrobe step', await at('wardrobe') && await t.until(() => js0(`!!document.querySelector('[data-item]')&&document.querySelectorAll('[data-look]').length>=5`), 20000));
  await click(t, w, '#wear-theme'); await t.sleep(1200); await t.shot(w, 'onboard-5-wardrobe.png'); await next();
  t.check('voice step', await at('voice')); await t.sleep(400); await t.shot(w, 'onboard-6-voice.png');
  t.check('the name offered is Kannamma', await js0(`document.querySelector('#companion-name').value==='Kannamma'`));
  await type(t, w, '#companion-name', 'Tara');
  t.check('voices are the ones on this computer, of the kind of the avatar', await t.until(() => t.js<boolean>(w, `window.kannamma.listVoices().then(async l=>{const g=(await window.kannamma.loadAvatar()).base,want=l.filter(v=>v.gender===g).map(v=>v.id).sort().join(),got=[...document.querySelectorAll('[data-voice]')].map(e=>e.dataset.voice).sort().join();return want.length>0&&want===got})`), 10000), await t.js(w, `document.querySelectorAll('[data-voice]').length`));
  await click(t, w, '[data-personality=playful]'); await t.sleep(300); await t.shot(w, 'onboard-7-personality.png'); await next();
  t.check('the personal world opens with the companion in it', await t.until(() => t.js<boolean>(w, `!!document.querySelector('nav button') && document.querySelector('#world')?.dataset.avatar==='feminine' && document.querySelector('.brand').textContent==='Tara'`), 40000));
  await t.sleep(1000); await t.shot(w, 'onboard-8-world.png');
  const s1 = await state();
  t.check('choices are stored', s1.profile!.themeId === 'noir' && s1.profile!.companion.personality === 'playful' && s1.profile!.onboarding === 'done');
  const look = await t.js<string>(w, `document.querySelector('#world').dataset.identity`);
  await page(t, w, 'Settings');
  t.check('settings page', await has('#logout')); await t.shot(w, 'settings.png');
  await click(t, w, '#logout');
  t.check('logging out leaves nothing behind', await has('#welcome') && (await t.js(w, `window.kannamma.loadAvatar()`)) === null && await js0(`!document.querySelector('#world')`));
  // a second person on the same computer
  await t.js(w, `window.kannamma.register({email:'ravi@example.com',password:'mango tree morning',name:'Ravi',timeZone:'Europe/London'})`);
  t.check('a second account starts empty', await at('photo') && (await t.js(w, `window.kannamma.loadAvatar()`)) === null && (await t.js(w, `window.kannamma.loadPrefs('wardrobe')`)) === null);
  await t.js(w, `window.kannamma.logout()`);
  t.check('wrong password is refused', (await t.js<number>(w, `window.kannamma.login({email:'asha@example.com',password:'mango tree morning'}).then(r=>r.status)`)) === 401);
  await t.js(w, `window.kannamma.login({email:'asha@example.com',password:'a river under stars'})`);
  t.check('logging in again restores face, outfit and theme', await t.until(() => t.js<boolean>(w, `document.querySelector('#world')?.dataset.identity===${JSON.stringify(look)} && document.querySelector('#world').dataset.scene==='noir'`), 40000), look);
  if (c.relaunch) {
    const w2 = await c.relaunch();
    t.check('the session survives closing the window and restarting the local server', await t.until(() => t.js<boolean>(w2, `window.kannamma.getState().then(s=>s.user?.email==='asha@example.com')`), 30000));
    w = w2;
    await t.until(() => t.js<boolean>(w, `!!document.querySelector('nav button')`), 10000);
  }
  await t.js(w, `window.kannamma.logout()`);
  await t.js(w, `window.kannamma.login({email:'ravi@example.com',password:'mango tree morning'})`);
  t.check('deleting an account needs the password', (await t.js<number>(w, `window.kannamma.deleteAccount({password:'x'}).then(r=>r.status)`)) === 401);
  t.check('an account can be deleted', (await t.js<number>(w, `window.kannamma.deleteAccount({password:'mango tree morning'}).then(r=>r.status)`)) === 200 && (await t.js<number>(w, `window.kannamma.login({email:'ravi@example.com',password:'mango tree morning'}).then(r=>r.status)`)) === 401);
  t.check('the other account is untouched', (await t.js<number>(w, `window.kannamma.login({email:'asha@example.com',password:'a river under stars'}).then(r=>r.status)`)) === 200 && await t.js<boolean>(w, `window.kannamma.loadAvatar().then(r=>r.base==='feminine')`));
}

interface Item { id: string; title: string; kind: string; status: string; due: number; recurrence: unknown; taskId?: string }
export interface Desk { tick(x?: Record<string, unknown>): Promise<unknown>; companion: { win: BrowserWindow | null; rects: { x: number; y: number; w: number; h: number }[]; scene: string; hiddenForFullscreen: boolean; notices: { id: string }[] }; getCompanion(): BrowserWindow | null; openedLinks: string[]; fakeVoice?: boolean; setCompanion(on: boolean): void; getApp(): BrowserWindow | null }
const items = (t: T, w: BrowserWindow) => t.js<Item[]>(w, `window.kannamma.api('GET','/v1/items').then(r=>r.data.items)`);
const api = <R>(t: T, w: BrowserWindow, m: string, p: string, b?: unknown) => t.js<{ status: number; data: R }>(w, `window.kannamma.api(${JSON.stringify(m)},${JSON.stringify(p)},${JSON.stringify(b ?? null)} ?? undefined)`);
const now = () => Date.now() / 1000;

/** Phase 7 */
export async function productivity(t: T, w: BrowserWindow, c: Desk & { relaunch?: () => Promise<BrowserWindow> }) {
  const has = (sel: string, ms = 8000) => t.until(() => t.js<boolean>(w, `!!document.querySelector(${JSON.stringify(sel)})`), ms);
  await page(t, w, 'Home');
  t.check('dashboard has every section', await has('#dashboard') && await t.js<boolean>(w, `['date','briefing','schedule','tasks','reminders','mail','focus','companion-status','quick'].every(i=>!!document.getElementById(i))`));
  t.check('greeting uses the name and today\'s date', await t.js<boolean>(w, `/^Good (morning|afternoon|evening|night), Tester$/.test(document.querySelector('#dashboard h1').textContent) && document.querySelector('#date').textContent.length>8`));
  t.check('no email account is claimed', await t.js<boolean>(w, `/No email account is connected/.test(document.querySelector('#mail').textContent)`));
  const add = async (s: string) => { await type(t, w, '#quick', s); await click(t, w, '#quick-add'); await t.sleep(500); };
  await add('Remind me to call my mother tomorrow at 7 pm');
  t.check('plain language creates a task and its reminder', await t.until(async () => (await items(t, w)).filter((i) => i.title === 'Call my mother').length === 2));
  await add('Remind me about my presentation tomorrow');
  t.check('an unclear reminder asks, and creates nothing', await has('.question') && !(await items(t, w)).some((i) => /presentation/i.test(i.title)));
  await t.shot(w, 'dash-question.png');
  await t.js(w, `void [...document.querySelectorAll('.question [data-option]')].find(b=>b.textContent==='6:00 PM').click()`);
  t.check('answering the question creates it', await t.until(async () => (await items(t, w)).some((i) => /my presentation/i.test(i.title))));
  await add('Remind me to drink water every two hours');
  t.check('repeating reminder', await t.until(async () => (await items(t, w)).some((i) => i.title === 'Drink water' && JSON.stringify(i.recurrence) === '{"every":2,"unit":"hour"}')));
  await page(t, w, 'Calendar');
  await type(t, w, '#m-title', 'Design review'); await type(t, w, '#m-link', 'javascript:alert(1)'); await click(t, w, '#m-add'); await t.sleep(500);
  t.check('an unsafe meeting link is refused', !(await items(t, w)).some((i) => i.kind === 'meeting'));
  await type(t, w, '#m-link', 'https://meet.example.com/abc'); await click(t, w, '#m-add');
  t.check('meeting is added', await has('[data-event="Design review"]')); await t.shot(w, 'calendar.png');
  await page(t, w, 'Reminders'); await has('[data-item-title="Drink water"]');
  const row = (title: string, a: string) => t.js(w, `document.querySelector('[data-item-title=${JSON.stringify(title)}] [data-do=${a}]').click()`);
  await row('Call my mother', 'edit'); await has('[data-edit=title]'); await type(t, w, '[data-edit=title]', 'Call amma'); await click(t, w, '[data-edit=save]');
  t.check('edit', await has('[data-item-title="Call amma"]'));
  t.check('the new page has its sections, and each reminder is in one of them', await t.js<boolean>(w, `['next','today','upcoming','routines','completed'].every(p=>!!document.querySelector('[data-part='+p+']')) && document.querySelectorAll('[data-part=upcoming] [data-item-title="Call amma"]').length===1 && document.querySelectorAll('[data-item-title="Call amma"]').length===1 && /Every 2 hours/.test(document.querySelector('[data-item-title="Drink water"] small').textContent)`));
  await t.shot(w, 'reminders.png');
  const before = (await items(t, w)).find((i) => i.title === 'Call amma' && i.kind === 'reminder')!;
  await row('Call amma', 'snooze');
  t.check('snooze', await t.until(async () => Math.abs((await items(t, w)).find((i) => i.id === before.id)!.due - now() - 600) < 30));
  await row('Call amma', 'dismiss');
  t.check('dismissing leaves the task open', await t.until(async () => { const a = await items(t, w); return a.find((i) => i.id === before.id)!.status === 'dismissed' && a.find((i) => i.id === before.taskId)!.status === 'open'; }));
  await row('Drink water', 'complete');
  t.check('a repeating reminder moves on', await t.until(async () => (await items(t, w)).some((i) => i.title === 'Drink water' && i.status === 'open' && i.due > now())));
  // deleting a repeating reminder asks first, and nothing is deleted until it is answered
  await row('Drink water', 'delete'); await t.sleep(500);
  t.check('deleting a repeating reminder asks which, and has deleted nothing yet', await t.js<boolean>(w, `[...document.querySelectorAll('[data-item-title="Drink water"] [data-choose=delete] [data-scope]')].map(b=>b.dataset.scope).join()==='one,series'`) && (await items(t, w)).some((i) => i.title === 'Drink water' && i.status === 'open'));
  await click(t, w, '[data-item-title="Drink water"] [data-choose=delete] [data-scope=series]');
  t.check('delete', await t.until(async () => !(await items(t, w)).some((i) => i.title === 'Drink water')));
  await click(t, w, '[data-tab=history]'); await t.sleep(500);
  t.check('history', await t.js<boolean>(w, `/Dismissed: Call amma/.test(document.querySelector('.reminders').textContent)`));
  await page(t, w, 'Home'); await has('[data-task]');
  await t.js(w, `document.querySelector('[data-task^="Call"]').click()`);
  t.check('task is completed from the dashboard', await t.until(async () => (await items(t, w)).find((i) => i.id === before.taskId)!.status === 'done'));
  await click(t, w, '#focus-start');
  t.check('focus timer runs', await has('[data-left]') && await t.until(() => t.js<boolean>(w, `/^24:5/.test(document.querySelector('[data-left]').textContent)`), 4000));
  await t.sleep(400); await t.shot(w, 'dashboard.png');
  await click(t, w, '#focus-stop');
  t.check('focus can be ended', await has('#focus-start'));
  // delivery inside the app, with the right actions for each kind
  const mk = (b: object) => api<{ created: Item }>(t, w, 'POST', '/v1/items', b).then((r) => r.data.created);
  await api(t, w, 'PATCH', '/v1/me', { profile: { interruption: { cooldownMinutes: 0, maxPerHour: 12, reactToActivity: false, quiet: { enabled: false, start: '22:00', end: '07:00' } } } });
  const card = (cat: string) => t.js<string[]>(w, `[...document.querySelectorAll('.noticestack [data-notice=${cat}] [data-action]')].map(b=>b.dataset.action)`);
  await api(t, w, 'POST', '/v1/items', { kind: 'reminder', title: 'Water', type: 'water', due: now() - 1 });
  await api(t, w, 'POST', '/v1/items', { kind: 'meeting', title: 'Stand-up', due: now() + 200, end: now() + 900, link: 'https://meet.example.com/standup' });
  const task = await mk({ kind: 'reminder', title: 'Send report', type: 'task', due: now() - 1 });
  c.getApp()!.focus();
  await t.js(w, `window.kannamma.saveProfile({interruption:{level2:false}})`);      // subtle notices stay cards with every choice; the louder ones are hers (parity, interruptions)
  await c.tick({ fullscreen: false });
  t.check('meeting card: Join, Snooze, Dismiss', await t.until(async () => (await card('meeting')).join() === 'join,snooze,dismiss'), (await card('meeting')).join());
  t.check('task card: Complete, Snooze, Reschedule', (await card('task')).filter((a) => a !== 'dismiss').join() === 'complete,snooze,reschedule');
  t.check('water card: Done, Skip', (await card('water')).join() === 'done,skip');
  await t.shot(w, 'notices.png');
  await click(t, w, '.noticestack [data-notice=meeting] [data-action=join]');
  t.check('Join opens the meeting link', await t.until(() => c.openedLinks.includes('https://meet.example.com/standup')));
  await click(t, w, '.noticestack [data-notice=task] [data-action=snooze]'); await t.sleep(200); await click(t, w, '.noticestack [data-notice=task] [data-snooze="30"]');
  t.check('snoozing from the card', await t.until(async () => Math.abs((await items(t, w)).find((i) => i.id === task.id)!.due - now() - 1800) < 60));
  await click(t, w, '.noticestack [data-notice=water] [data-action=done]');
  t.check('cards leave when answered', await t.until(() => t.js<boolean>(w, `!document.querySelector('.noticestack .notice')`)));
  if (c.relaunch) {
    const n = (await items(t, w)).length;
    const w2 = await c.relaunch();
    await t.until(() => t.js<boolean>(w2, `window.kannamma.getState().then(s=>!!s.user)`), 30000);
    t.check('everything survives a restart', (await items(t, w2)).length === n);
  }
}

/** Phase 8 */
export async function interruptions(t: T, w0: BrowserWindow, c: Desk) {
  let w = c.getApp() ?? w0;
  const mk = (title: string, pr = 'medium') => api(t, w, 'POST', '/v1/items', { kind: 'reminder', title, type: 'reminder', due: now() - 1, priority: pr });
  const prefs = (i: object, extra: object = {}) => t.js(w, `window.kannamma.saveProfile(${JSON.stringify({ interruption: i, ...extra })})`);
  await t.js(w, `window.kannamma.saveAvatar(${JSON.stringify(emptyRecord('feminine'))})`);
  await prefs({ cooldownMinutes: 0, maxPerHour: 12, reactToActivity: false, level2: true, urgentAuthorized: false, quiet: { enabled: false } });
  await api(t, w, 'POST', '/v1/focus', { minutes: 30 });
  await mk('Held by focus'); await c.tick({});
  t.check('focus keeps it silent and on the dashboard', !c.companion.win && await t.js<boolean>(w, `window.kannamma.api('GET','/v1/today').then(r=>r.data.waiting.some(x=>x.title==='Held by focus'&&x.hold&&x.reason==='focus session'))`));
  await api(t, w, 'POST', '/v1/focus', {});
  await c.tick({ fullscreen: true });
  t.check('a fullscreen app keeps it silent', !c.companion.notices.length && !c.companion.win);
  w.minimize(); await t.sleep(500);
  await c.tick({ fullscreen: false });
  t.check('when the app is not in front, the companion appears on the desktop', await t.until(() => !!c.companion.win?.isVisible(), 10000));
  const d = c.companion.win!;
  t.check('transparent, never takes focus, not in the taskbar', !d.isFocusable() && d.getBackgroundColor().toLowerCase().startsWith('#00') && d.isAlwaysOnTop());
  const X = 'window.__desk.director';
  t.check('the real avatar is drawn', await t.until(() => t.js<boolean>(d, `!!window.__desk && Number(document.querySelector('#figure').dataset.frames)>20`), 60000));
  t.check('it covers the work area only, never the taskbar', JSON.stringify(d.getBounds()) === JSON.stringify(screen.getPrimaryDisplay().workArea), JSON.stringify(d.getBounds()));
  t.check('the reminder is asked by the character herself', await t.until(() => t.js<boolean>(d, `${X}.state==='waiting' && /Held by focus/.test(document.querySelector('#bL').textContent)`), 40000));
  await t.sleep(600); await t.shot(d, 'desktop-companion.png');
  const pic = await d.webContents.capturePage(), bm = pic.toBitmap(), ps = pic.getSize(), al = (x: number, y: number) => bm[(Math.min(ps.height - 1, Math.floor(ps.height * y)) * ps.width + Math.floor(ps.width * x)) * 4 + 3]!;
  const W = d.getBounds().width, H = d.getBounds().height, body = c.companion.rects[0]!, inside = (x: number, y: number) => c.companion.rects.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  t.check('background is transparent and the companion is not', al(0.02, 0.5) === 0 && al(0.4, 0.3) === 0 && al((body.x + body.w / 2) / W, (body.y + body.h * 0.35) / H) > 200, `${al(0.02, 0.5)} ${al(0.4, 0.3)} ${al((body.x + body.w / 2) / W, (body.y + body.h * 0.35) / H)}`);
  t.check('the bubble does not cover the face', await t.js<boolean>(d, `(()=>{const D=window.__desk,h=D.stage.toScreen(D.ch.headTop(D.stage.camera.position.clone())),b=document.querySelector('#lifebubble').getBoundingClientRect();return b.bottom<=h.y+14})()`));
  t.check('clicks pass through the empty area', !inside(30, H / 2) && !inside(W * 0.4, H * 0.5) && c.companion.rects.reduce((n, r) => n + r.w * r.h, 0) < W * H * 0.2, JSON.stringify(c.companion.rects));
  t.check('the companion and her answers can be clicked', inside(body.x + body.w / 2, body.y + body.h / 2) && await (async () => { const b = await t.js<{ x: number; y: number }>(d, `(()=>{const r=document.querySelector('#opts .b').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`); return inside(b.x, b.y); })());
  await t.js(d, `(()=>{const e=(n,x)=>document.querySelector('#figure').dispatchEvent(new PointerEvent(n,{bubbles:true,pointerId:1,clientX:x,clientY:${body.y + body.h / 2}}));e('pointerdown',${body.x + body.w / 2});e('pointermove',${body.x + body.w / 2 - 40});e('pointermove',${body.x + body.w / 2 - 260});window.__dragged=${X}.position;e('pointerup',${body.x + body.w / 2 - 260})})()`); await t.sleep(700);
  t.check('it can be dragged, and the place is remembered', await t.until(() => t.js<boolean>(w, `window.kannamma.getState().then(s=>Math.abs(s.profile.desktop.x/1000-${(body.x + body.w / 2 - 260) / W})<.04)`), 4000), await t.js(w, `window.kannamma.getState().then(s=>s.profile.desktop.x)`));
  t.check('and the reminder is still there afterwards', await t.js<boolean>(d, `${X}.state==='waiting' && ${X}.bubble.buttonsShowing`));
  d.webContents.executeJavaScript(`(()=>{const e=Date.now()+4500;while(Date.now()<e);})()`).catch(() => undefined);
  t.check('if the page hangs, the window stops taking clicks', await t.until(() => c.companion.rects.length === 0, 4000));
  await t.sleep(4800); t.check('and takes them again when it recovers', await t.until(() => c.companion.rects.length > 0, 4000));
  const tall = c.companion.rects[0]!.h; await prefs({}, { desktop: { size: 1.2 } }); await t.sleep(900);
  t.check('size can be changed', c.companion.rects[0]!.h > tall * 1.1, `${tall} -> ${c.companion.rects[0]!.h}`);
  await prefs({}, { desktop: { size: 1 } });
  await t.js(d, `document.querySelector('#lifebubble [data-a=done]').click()`);
  t.check('answering lets it acknowledge and walk away', await t.until(() => c.companion.scene === 'hidden' && !d.isVisible(), 40000));
  await c.tick({}); await t.sleep(300);
  t.check('it does not come back with the same thing', c.companion.scene === 'hidden');
  await prefs({ level2: false }); await mk('Dismiss me'); await c.tick({});
  t.check('a subtle notice is a card, and she is not troubled for it', await t.until(() => t.js<boolean>(d, `!!document.querySelector('.cards [data-action=dismiss]')`), 20000) && c.companion.scene === 'hidden');
  await t.sleep(500); t.check('the card can be clicked', await t.until(() => c.companion.rects.length > 0, 2000)); await t.js(d, `document.querySelector('.cards [data-action=dismiss]').click()`);
  t.check('and goes', await t.until(() => !c.companion.win || !c.companion.win.isVisible(), 12000), JSON.stringify([c.companion, await t.js(d, `document.querySelector('.cards').innerText`)], (k, v) => ['win', 'o', 'clicks', 'dog', 'keep'].includes(k) ? undefined : v)); await prefs({ level2: true });
  for (let i = 0; i < 5; i++) await c.tick({});
  t.check('no alert is repeated after dismissal', !c.companion.win || c.companion.scene === 'hidden' && !c.companion.win.isVisible());
  c.setCompanion(true);
  t.check('the user can summon it at any time, even in focus', await (async () => { await api(t, w, 'POST', '/v1/focus', { minutes: 5 }); return t.until(() => !!c.companion.win?.isVisible(), 8000); })());
  await api(t, w, 'POST', '/v1/focus', {});
  await c.tick({ fullscreen: true });
  t.check('it steps aside for a fullscreen app', await t.until(() => !c.companion.win!.isVisible(), 3000));
  await c.tick({ fullscreen: false });
  t.check('and returns afterwards', await t.until(() => c.companion.win!.isVisible(), 3000));
  await prefs({ urgentAuthorized: true });
  await api(t, w, 'POST', '/v1/focus', { minutes: 5 });
  await mk('Urgent thing', 'urgent');
  const r = await c.tick({}) as { show: { level: number }[] };
  t.check('an authorised urgent alert gets through focus', r.show.length === 1 && r.show[0]!.level === 3);
  await api(t, w, 'POST', '/v1/focus', {});
  await t.sleep(400);
  c.setCompanion(false);
  t.check('it hides when told', !c.companion.win);
  w = c.getApp()!; w.restore();
}

/** Phase 9 */
export async function conversation(t: T, w: BrowserWindow, c: Desk & { fakeVoice?: boolean }) {
  const has = (sel: string, ms = 8000) => t.until(() => t.js<boolean>(w, `!!document.querySelector(${JSON.stringify(sel)})`), ms);
  const say = async (s: string) => { await t.until(() => t.js<boolean>(w, `document.querySelector('.talk')?.dataset.state==='idle'`), 20000); await type(t, w, '#say', s); await click(t, w, '#send'); await t.until(() => t.js<boolean>(w, `document.querySelector('.said')?.textContent===${JSON.stringify(s)} && document.querySelector('.talk').dataset.state!=='thinking'`), 10000); await t.sleep(250); };
  const line = () => t.js<string>(w, `window.__performer?.lastLine ?? ''`);
  const A = 'window.__world.actor';
  await t.js(w, `window.kannamma.saveAvatar(${JSON.stringify(emptyRecord('feminine'))})`);
  await t.js(w, `window.kannamma.saveProfile({interruption:{cooldownMinutes:0,maxPerHour:12,reactToActivity:false,quiet:{enabled:false}},companion:{animation:0.8,speaking:'normal',voice:{enabled:true}}})`);
  await page(t, w, 'Reminders'); await page(t, w, 'Home');
  // leave Home inside the greeting's 900 ms delay: the greeting must wait for the return, not be lost
  await t.until(() => t.js<boolean>(w, `!!window.__performer`), 40000); await page(t, w, 'Reminders'); await t.sleep(1500); await page(t, w, 'Home');
  t.check('greets once when the app opens: wave and a line', await t.until(() => t.js<boolean>(w, `${A}?.anim==='wave' && ${A}?.mood==='happy' && /Tester/.test(window.__performer?.lastLine??'')`), 40000), await line());
  await t.until(() => t.js<boolean>(w, `${A}.activity==='idle' && !window.__performer.speaking`), 20000);
  t.check('blinks naturally', await t.until(() => t.js<boolean>(w, `(()=>{let m=0;${A}.avatar.object3d.traverse(o=>{const i=o.morphTargetDictionary?.X_BlinkLeft;if(i!==undefined)m=Math.max(m,o.morphTargetInfluences[i])});return m>.6})()`), 15000));
  await type(t, w, '#say', 'what can you do'); await click(t, w, '#send');
  t.check('thinking state', await t.until(() => t.js<boolean>(w, `document.querySelector('.talk').dataset.state==='thinking' && ${A}.avatar.overlay==='thinking'`), 3000));
  t.check('speaks aloud', await t.until(() => t.js<boolean>(w, `window.__audio?.said.length > 0 && window.__performer.speaking && !!${A}.viseme`), 15000));
  const jaw = await t.js<{ max: number; moves: number; shapes: number }>(w, `new Promise(r=>{let max=0,last=0,moves=0;const seen=new Set(),e=performance.now()+4000;(function f(){let j=0;${A}.avatar.object3d.traverse(o=>{const d=o.morphTargetDictionary;if(d)for(const k of ['X_JawOpen','X_MouthWide','X_LipPucker','X_LipFunnel','X_LipPress'])if(d[k]!==undefined)j=Math.max(j,o.morphTargetInfluences[d[k]])});if(Math.abs(j-last)>.12){moves++;last=j}max=Math.max(max,j);if(${A}.viseme)seen.add(${A}.viseme.shape);performance.now()<e?requestAnimationFrame(f):r({max,moves,shapes:seen.size})})()})`);
  t.check('the mouth really moves with the speech', jaw.max > 0.3 && jaw.moves > 8 && jaw.shapes >= 5, JSON.stringify(jaw));
  await t.shot(w, 'talk-speaking.png');
  t.check('the mouth closes when it stops', await t.until(() => t.js<boolean>(w, `!window.__performer.speaking && !${A}.viseme`), 30000));
  await say('remind me about my presentation tomorrow');
  t.check('an unclear request is asked about, with answers to pick', await has('[data-answer="6:00 PM"]', 12000)); await t.shot(w, 'talk-clarify.png');
  await t.js(w, `document.querySelector('[data-answer="6:00 PM"]').click()`);
  t.check('the answer creates the reminder', await t.until(async () => (await items(t, w)).some((i) => /my presentation/i.test(i.title)), 10000));
  await say('go to the window');
  t.check('walks where it is asked to', await t.until(() => t.js<boolean>(w, `${A}.position==='window' && ${A}.activity==='idle'`), 15000));
  await t.until(() => t.js<boolean>(w, `${A}.activity==='idle' && !window.__performer.speaking`), 20000);
  await t.js(w, `void ${A}.walkTo('center')`); await t.sleep(250); await t.js(w, `void window.__performer.event('milestone')`);
  t.check('a reaction does not stop a walk half way', await t.until(() => t.js<boolean>(w, `${A}.position==='center' && ${A}.activity==='idle'`), 15000));
  await t.until(() => t.js<boolean>(w, `${A}.director.state==='resting' && ${A}.anim==='idle'`), 20000); await say('dance for me');
  t.check('dances', await t.until(() => t.js<boolean>(w, `${A}.activity==='gesture'`), 5000)); await t.sleep(900); await t.shot(w, 'talk-dance.png');
  await t.until(() => t.js<boolean>(w, `${A}.activity==='idle'`), 15000);
  await say('sing the national anthem of Peru');
  t.check('it says so when it cannot do something', /sorry|beyond|support|cannot|do not know/i.test(await line()), await line());
  // reactions to what happens in the app
  const mk = (title: string) => api<{ created: Item; task: Item }>(t, w, 'POST', '/v1/items', { kind: 'task', title, due: now() + 3600 }).then((r) => r.data.created.id);
  const a1 = await mk('Small thing'), a2 = await mk('Other thing'); await mk('Third thing');
  await t.until(() => t.js<boolean>(w, `${A}.activity==='idle' && !window.__performer.speaking`), 20000); await t.sleep(700);
  await api(t, w, 'POST', `/v1/items/${a1}/complete`, {});
  t.check('a routine task: a smile and a jump', await t.until(() => t.js<boolean>(w, `${A}.mood==='happy' && ${A}.anim==='jump'`), 5000)); t.check('the original way: a jump, and no dance', await t.until(() => t.js<boolean>(w, `${A}.director.state==='resting'&&${A}.anim==='idle'`), 20000));
  await api(t, w, 'POST', `/v1/items/${a2}/complete`, {});
  await api(t, w, 'POST', '/v1/focus', { minutes: 5 });
  t.check('focus makes it quiet', await t.until(() => t.js<boolean>(w, `${A}.director.mind.focus() && !window.__performer.speaking && ${A}.anim==='idle'`), 6000));
  await api(t, w, 'POST', '/v1/focus', {});
  await t.sleep(600);
  await api(t, w, 'POST', '/v1/items', { kind: 'meeting', title: 'Stand-up', due: now() + 200, end: now() + 900, link: 'https://meet.example.com/s' });
  c.getApp()!.focus(); await c.tick({});
  t.check('a meeting: she comes and asks, with a Join button', await t.until(() => t.js<boolean>(w, `${A}.director.state==='waiting' && !!document.querySelector('#lifebubble [data-a=join]')`), 30000));
  await t.js(w, `document.querySelector('#lifebubble [data-a=dismiss]').click()`); await t.until(() => t.js<boolean>(w, `${A}.director.state==='resting' && document.querySelector('.talk').dataset.state==='idle'`), 40000);
  // microphone
  t.check('the microphone is off until allowed', await (async () => { await click(t, w, '#mic'); await t.sleep(300); return t.js<boolean>(w, `document.querySelector('.talk').dataset.state==='idle' && /microphone is off/i.test(document.querySelector('.talk').textContent)`); })());
  t.check('the browser refuses it too', await t.js<boolean>(w, `navigator.mediaDevices.getUserMedia({audio:true}).then(()=>false,()=>true)`));
  t.check('recognition refuses while it is off', await t.js<boolean>(w, `window.kannamma.recognise(new Uint8Array(9000)).then(()=>false,()=>true)`));
  if (c.fakeVoice) {
    await t.js(w, `window.kannamma.saveProfile({privacy:{microphone:true}})`); await t.sleep(400);
    await click(t, w, '#mic');
    t.check('listening state', await t.until(() => t.js<boolean>(w, `document.querySelector('.talk').dataset.state==='listening' && ${A}.avatar.overlay==='listening'`), 6000)); await t.shot(w, 'talk-listening.png');
    await t.sleep(5200);
    await click(t, w, '#mic');
    const t0 = Date.now();
    t.check('speech is recognised on this computer and acted on', await t.until(() => t.js<boolean>(w, `/water|drink|remind/i.test(document.querySelector('.said')?.textContent ?? '')`), 40000), `${await t.js<string>(w, `(document.querySelector('.said')?.textContent??'')+' | '+(document.querySelector('.talk').textContent)`)} ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    t.check('the microphone is closed afterwards', await t.js<boolean>(w, `document.querySelector('#mic').getAttribute('aria-pressed')==='false'`));
    await t.js(w, `window.kannamma.saveProfile({privacy:{microphone:false}})`);
  }
  await t.js(w, `window.kannamma.saveProfile({companion:{voice:{enabled:false}}})`); await t.sleep(300);
  await say('hello');
  t.check('voice can be switched off', !(await t.js<boolean>(w, `speechSynthesis.speaking`)) && (await line()).length > 0);
  // the tasks due within six hours ring by the original's own rules: they are answered first
  await t.until(async () => { if (await t.js<boolean>(w, `${A}.director.state==='waiting'`)) await t.js(w, `document.querySelector('#lifebubble [data-a=done]')?.click()`); return t.js<boolean>(w, `${A}.director.state==='resting'&&${A}.anim==='idle'`); }, 90000);
  await say('bye');
  t.check('leaves when told goodbye, and the room stays', await t.until(() => t.js<boolean>(w, `${A}.activity==='walk'`), 5000), await t.js(w, `[${A}.director.state,${A}.anim,window.__performer.lastLine].join()`));
}

/** Phase 10, in the app: nothing may look connected, and the sign-in address must be safe. */
export async function connections(t: T, w: BrowserWindow, c: Desk) {
  await page(t, w, 'Email');
  t.check('both providers are listed', await t.until(() => t.js<boolean>(w, `document.querySelectorAll('.connections [data-provider]').length===2`), 8000));
  t.check('nothing is shown as connected', await t.js<boolean>(w, `!document.querySelector('[data-connected]') && document.querySelectorAll('[data-mail]').length===0`));
  const r = await t.js<{ status: number; data: { connections: { configured: boolean; connected: boolean }[] } }>(w, `window.kannamma.api('GET','/v1/connections')`);
  const set = r.data.connections.some((x) => x.configured);
  t.check('without registrations it says so and Connect is disabled', set || await t.js<boolean>(w, `[...document.querySelectorAll('[data-connect]')].every(b=>b.disabled) && /Awaiting configuration/.test(document.body.textContent)`), set ? 'registrations exist here' : '');
  t.check('connecting is refused, not faked', set || (await t.js<number>(w, `window.kannamma.connectAccount('google').then(r=>r.status)`)) === 409);
  t.check('unknown providers are refused', await t.js<boolean>(w, `window.kannamma.connectAccount('evil').then(()=>false,()=>true)`));
  t.check('unsafe links are refused', await t.js<boolean>(w, `Promise.all(['http://x.com','javascript:1','file:///c:/x','https://a b'].map(u=>window.kannamma.openLink(u).then(()=>false,()=>true))).then(a=>a.every(Boolean))`) && c.openedLinks.every((u) => u.startsWith('https://')));
  await t.shot(w, 'email.png');
}
/** Phase 11. The real camera is never opened: the worker is given a rendered video. */
export async function cameraTest(t: T, w: BrowserWindow, c: Desk & { camera: { state: string; pid: number | null }; setVideo(v: string | null): void; videos: { wave: string; calm: string } }) {
  const running = () => c.camera.pid !== null;
  await t.js(w, `window.kannamma.saveAvatar(${JSON.stringify(emptyRecord('feminine'))})`);
  t.check('camera is off by default', c.camera.state === 'off' && !running() && await t.js<boolean>(w, `window.kannamma.getState().then(s=>!s.profile.privacy.camera&&s.camera==='off')`));
  t.check('it cannot be turned on without permission', await t.js<boolean>(w, `window.kannamma.setCamera(true).then(()=>false,()=>true)`) && !running());
  t.check('pages can never open the camera themselves', await t.js<boolean>(w, `navigator.mediaDevices.getUserMedia({video:true}).then(()=>false,()=>true)`));
  await page(t, w, 'Settings');
  await t.js(w, `[...document.querySelectorAll('summary')].find(s=>/Camera and gestures/.test(s.textContent)).click()`);
  await click(t, w, '#camera-consent'); await t.sleep(300); await t.shot(w, 'camera-consent.png');
  t.check('permission is asked for with an explanation', await t.js<boolean>(w, `/Nothing is recorded, stored or sent/.test(document.querySelector('#consent').textContent)`));
  await click(t, w, '#consent-yes');
  t.check('permission alone does not turn it on', await t.until(() => t.js<boolean>(w, `!!document.querySelector('#camera-on')`), 5000) && !running());
  t.check('even then pages cannot open it', await t.js<boolean>(w, `navigator.mediaDevices.getUserMedia({video:true}).then(()=>false,()=>true)`));
  c.setVideo('nothing-here.avi');
  await click(t, w, '#camera-on');
  t.check('a missing camera is reported, and nothing else breaks', await t.until(() => t.js<boolean>(w, `/could not be opened/.test(document.body.textContent)`), 20000) && await t.until(() => !running(), 5000));
  await t.js(w, `window.kannamma.saveProfile({privacy:{presence:true}})`);
  c.setVideo(c.videos.wave);
  await t.sleep(300); await click(t, w, '#camera-on');
  t.check('a visible sign with an off button appears', await t.until(() => t.js<boolean>(w, `!!document.querySelector('.cameralight #camera-off')`), 5000)); await t.sleep(300); await t.shot(w, 'camera-on.png');
  t.check('waving summons the companion', await t.until(() => !!c.companion.win, 60000));
  await t.until(() => !running(), 60000);
  c.setCompanion(false);
  c.setVideo(c.videos.calm);
  await t.sleep(500); await click(t, w, '#camera-on');
  await t.until(() => c.camera.state === 'on', 30000);
  await click(t, w, '#look');
  t.check('it looks only when asked, and describes without judging', await t.until(() => t.js<boolean>(w, `/person|anyone|dark|hand/.test(document.querySelector('#seen')?.textContent??'')`), 15000), await t.js<string>(w, `document.querySelector('#seen')?.textContent??''`));
  await t.until(() => !running(), 60000);
  t.check('ordinary gesturing triggers nothing', !c.companion.win);
  await t.sleep(400); await click(t, w, '#camera-on'); await t.until(() => c.camera.state === 'on', 30000);
  const t0 = Date.now();
  await t.js(w, `document.querySelector('.cameralight #camera-off').click()`);
  t.check('it can be turned off at once', await t.until(() => !running() && c.camera.state === 'off', 1500), `${Date.now() - t0} ms`);
  t.check('the sign disappears', await t.until(() => t.js<boolean>(w, `!document.querySelector('.cameralight')`), 3000));
  await t.sleep(400); await click(t, w, '#camera-on'); await t.until(running, 5000);
  await click(t, w, '#camera-revoke');
  t.check('withdrawing permission turns it off', await t.until(() => !running(), 3000) && await t.js<boolean>(w, `window.kannamma.getState().then(s=>!s.profile.privacy.camera)`));
  t.check('the app works without it', await (async () => { await page(t, w, 'Home'); return t.until(() => t.js<boolean>(w, `!!document.querySelector('#dashboard')`), 8000); })());
}

/** Phase 12: the things that only show at the edges of the process. */
export async function system(t: T, w: BrowserWindow, c: Desk & { camera: { state: string; pid: number | null }; setVideo(v: string | null): void; videos: { calm: string }; serverPid(): number | null; secondInstance(): Promise<number | null>; relaunch?: () => Promise<BrowserWindow> }) {
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  t.check('a second copy closes itself and hands over', (await c.secondInstance()) === 0);
  await t.js(w, `window.kannamma.saveProfile({privacy:{camera:true,gestures:true}})`);
  c.setVideo(c.videos.calm);
  await t.js(w, `window.kannamma.setCamera(true)`);
  await t.until(() => c.camera.state === 'on', 30000);
  const cam = c.camera.pid!;
  await t.js(w, `window.kannamma.setCamera(false)`);
  t.check('the camera process is really gone, not only hidden', await t.until(() => !alive(cam), 2500));
  await t.js(w, `window.kannamma.saveProfile({privacy:{camera:false,gestures:false}})`);
  const s0 = c.serverPid()!;
  const w2 = await c.relaunch!();
  t.check('the local server ends when the app lets go of it', await t.until(() => !alive(s0), 5000));
  t.check('and a new one takes over with the session intact', c.serverPid() !== s0 && await t.until(() => t.js<boolean>(w2, `window.kannamma.getState().then(s=>!!s.user)`), 20000));
  for (const code of [`window.kannamma.api('GET','/v1/items/../me')`, `window.kannamma.savePrefs('other',{})`, `window.kannamma.saveAvatar({})`, `window.kannamma.setTheme('x')`, `window.kannamma.connectAccount('../x')`]) t.check(`bad call is refused: ${code.slice(16, 46)}`, await t.js<boolean>(w2, `${code}.then(()=>false,()=>true)`));
  t.check('a wrong item gives a clear message, not a crash', await t.js<boolean>(w2, `window.kannamma.api('POST','/v1/items/nope/complete',{}).then(r=>r.status===404&&typeof r.data.error==='string')`));
  t.check('pages have no Node, no remote scripts, no eval', await t.js<boolean>(w2, `typeof require==='undefined' && typeof process==='undefined' && (()=>{try{new Function('return 1')();return false}catch{return true}})()`));
}

/** What desktop mode costs with a real avatar on screen and the app window closed, and whether it stays level. */
export async function desktopMemory(t: T, w: BrowserWindow, c: Desk & { mem(): number; parts(): string }) {
  await t.js(w, `window.kannamma.saveAvatar(${JSON.stringify(emptyRecord('feminine'))})`);
  c.setCompanion(true);
  await t.until(() => t.js<boolean>(c.companion.win!, `document.querySelector('#figure')?.dataset.ready==='1'`), 40000);
  w.destroy();
  await t.sleep(6000);
  const a = c.mem(); console.log('     desktop companion with avatar:', c.parts(), 'MB');
  const f0 = await t.js<number>(c.companion.win!, `Number(document.querySelector('#figure').dataset.frames)`); await t.sleep(10000);
  const f1 = await t.js<number>(c.companion.win!, `Number(document.querySelector('#figure').dataset.frames)`);
  await t.sleep(50000);
  const b = c.mem();
  t.check('desktop mode stays level for a minute', b - a < 40, `${a} -> ${b} MB, ${((f1 - f0) / 10).toFixed(0)} frames a second`);
}

/** Exact heap after a forced full collection. performance.memory is bucketed and may be stale, so it cannot decide about leaks. */
export async function exactHeap(w: BrowserWindow) {
  const d = w.webContents.debugger;
  d.attach('1.3');
  try {
    for (let i = 0; i < 3; i++) await d.sendCommand('HeapProfiler.collectGarbage');
    const u = await d.sendCommand('Runtime.getHeapUsage') as { usedSize: number; backingStorageSize?: number; embedderHeapUsedSize?: number };
    const mb = (n = 0) => Math.round(n / 104857.6) / 10;
    return { used: mb(u.usedSize), backing: mb(u.backingStorageSize), dom: mb(u.embedderHeapUsedSize) };
  } finally { d.detach(); }
}
/** Only visits to the Studio, with exact numbers. */
export async function visits(t: T, w: BrowserWindow) {
  const n = Math.max(20, Number(process.env.KP_VISITS ?? 60)), used: number[] = [], total: number[] = [];
  let baked = 0;
  for (let i = 0; i < n; i++) {
    await page(t, w, 'My Companion');
    // the page opens on the overview, or goes on where the making was left
    await t.until(() => t.js<boolean>(w, `!!document.querySelector('#create-personal, main [data-base], #avatar')`), 8000);
    await t.js(w, `document.querySelector('#create-personal')?.click()`); await t.sleep(300);
    await t.until(() => t.js<boolean>(w, `!!document.querySelector('main [data-base], #avatar')`), 8000);
    await t.js(w, `document.querySelector('main [data-base=${i % 2 ? 'masculine' : 'feminine'}]')?.click()`);
    if (await t.until(() => t.js<boolean>(w, `Number(document.querySelector('#avatar')?.dataset.baked ?? 0) >= 1`), 40000)) baked++;
    await page(t, w, 'Home');
    await t.sleep(2500);
    const h = await exactHeap(w), raw = await t.js<number>(w, `Math.round(performance.memory.usedJSHeapSize / 1048576)`);
    used.push(h.used); total.push(Math.round((h.used + h.backing) * 10) / 10);
    console.log('     visit', i + 1, 'used', h.used, 'backing', h.backing, 'dom', h.dom, 'bucketed', raw);
  }
  t.check('the avatar really loaded on every visit', baked === n, `${baked} of ${n}`);
  const peak = (a: number[]) => Math.max(...a), mid = Math.floor(n / 2);
  t.check('exact JavaScript heap does not grow', peak(used.slice(mid)) - peak(used.slice(4, mid)) < 8, `${peak(used.slice(4, mid))} -> ${peak(used.slice(mid))}`);
  t.check('heap with array buffers does not grow', peak(total.slice(mid)) - peak(total.slice(4, mid)) < 8, `${peak(total.slice(4, mid))} -> ${peak(total.slice(mid))}`);
}

/** The voice, measured on the signal that goes to the speakers, for both avatars and in every place that speaks. */
export async function voiceTest(t: T, w0: BrowserWindow, c: Desk & { voices: { missing: Set<string>; list(): Promise<{ id: string; gender: string }[]>; say(x: string, id: string, r: number): Promise<{ ok: boolean; id?: string }>; pid: number | null }; relaunch?: () => Promise<BrowserWindow> }) {
  let w = w0;
  interface Heard { ids: string[]; genders: string[]; hz: number; rms: number; voiced: number; gaps: number[]; waited?: number; perChar?: number[] }
  // runs `code`, then listens at the output until nothing has sounded for a while
  const hear = (win: BrowserWindow, code: string, ms = 30000) => t.js<Heard>(win, `(async()=>{
    const n0=window.__audio?.said.length??0; await (async()=>{${code}})(); const t0=Date.now(), hz=[]; let quiet=Date.now(), seen=n0, r=0, k=0;
    while(Date.now()-t0<${ms}){ await new Promise(f=>setTimeout(f,60)); const A=window.__audio; if(!A||A.said.length<=n0){ continue; } if(A.said.length!==seen){seen=A.said.length;quiet=Date.now();}
      const x=new Float32Array(A.tap.fftSize); A.tap.getFloatTimeDomainData(x); let e=0; for(const v of x)e+=v*v; e=Math.sqrt(e/x.length);
      if(e>0.004)quiet=Date.now(); else if(Date.now()-quiet>2200)break;
      if(e>0.02){ r+=e;k++; const s=A.ctx.sampleRate,q=3,m=Math.floor(x.length/q),y=new Float32Array(m); for(let i=0;i<m;i++)y[i]=(x[i*q]+x[i*q+1]+x[i*q+2])/3; const R=s/q,lo=Math.floor(R/400),hi=Math.floor(R/65),L=m-hi; let z=0,b=0,bl=0; for(let i=0;i<L;i++)z+=y[i]*y[i]; for(let g=lo;g<hi;g++){let a=0,z2=0;for(let i=0;i<L;i++){a+=y[i]*y[i+g];z2+=y[i+g]*y[i+g];}a/=Math.sqrt(z*z2)+1e-9;if(a>b+0.02){b=a;bl=g;}} if(b>0.6)hz.push(R/bl); } }
    const S=(window.__audio?.said??[]).slice(n0); hz.sort((a,b)=>a-b);
    return {ids:[...new Set(S.map(s=>s.id))],genders:[...new Set(S.map(s=>s.gender))],hz:Math.round(hz[hz.length>>1]??0),rms:k?r/k:0,voiced:hz.length,gaps:S.map(s=>Math.round(s.gap*1000)),waited:S[0]?.waited,perChar:S.map(s=>s.perChar)};
  })()`);
  const fem = (h: Heard) => h.hz > 160 && h.hz < 300 && h.voiced > 4, masc = (h: Heard) => h.hz > 70 && h.hz < 160 && h.voiced > 4;
  const say = (x: string) => `void window.__performer.converse(${JSON.stringify(x)})`;
  const LONG = 'Hello, it is lovely to see you. I kept your evening free, so there is time for a walk. What would you like to do first?';
  const avatar = async (b: 'feminine' | 'masculine') => { await t.js(w, `window.kannamma.saveAvatar(${JSON.stringify(emptyRecord(b))})`); await page(t, w, 'Reminders'); await page(t, w, 'Home'); await t.until(() => t.js<boolean>(w, `window.__performer?.ch.base==='${b}'`), 40000); await t.sleep(1200); };
  const set = (o: unknown) => t.js(w, `window.kannamma.saveProfile({companion:{voice:${JSON.stringify(o)}}})`);
  const list = await c.voices.list();
  console.log('     voices', list.map((v) => `${v.id.split('\\\\').pop()} ${v.gender}`).join(', '));
  const zira = list.find((v) => /ZiraM$/.test(v.id)), david = list.find((v) => /DavidM$/.test(v.id));
  t.check('natural voices of both kinds are installed', ['feminine', 'masculine'].every((g) => list.some((v) => v.gender === g && v.id.startsWith('kokoro:'))));
  await t.js(w, `window.kannamma.saveProfile({interruption:{quiet:{enabled:false},cooldownMinutes:0,maxPerHour:12,reactToActivity:false,voiceNotifications:true}})`);
  // the greeting, which nobody triggers
  const g = await hear(w, `void window.kannamma.saveAvatar(${JSON.stringify(emptyRecord('feminine'))}).then(async()=>{const b=n=>[...document.querySelectorAll('nav button')].find(x=>x.textContent===n).click();b('Reminders');await new Promise(f=>setTimeout(f,400));b('Home')})`, 60000);
  t.check('greeting: feminine avatar, feminine sound', fem(g) && g.ids.join() === 'kokoro:af_heart', JSON.stringify(g));
  const a = await hear(w, say(LONG));
  t.check('conversation: feminine avatar, feminine sound', fem(a) && a.ids.join() === 'kokoro:af_heart', JSON.stringify(a));
  t.check('no unnatural pause between sentences (under 250 ms)', a.gaps.length >= 3 && Math.max(...a.gaps) < 250, JSON.stringify(a));
  const a2 = await hear(w, say('I made tea. The long meeting about the quarterly budget and the hiring plan starts in twenty minutes, so please get ready. You can do this. I will remind you again five minutes before it begins.')); t.check('nor with short and long sentences mixed', a2.gaps.length >= 3 && Math.max(...a2.gaps) < 250, JSON.stringify(a2));
  for (const th of ['rebel', 'bloom'] as const) { t.setTheme(th); await t.sleep(2500); const h = await hear(w, say('The world has changed, and I have not.')); t.check(`theme ${th} keeps the voice`, h.ids.join() === 'kokoro:af_heart' && fem(h), `${h.hz} Hz`); }
  await avatar('masculine');
  const m = await hear(w, say(LONG));
  t.check('masculine avatar, masculine sound', masc(m) && m.ids.join() === 'kokoro:am_michael', JSON.stringify(m));
  await set({ gender: 'feminine', voiceId: 'kokoro:bf_emma' });
  const o = await hear(w, say('You chose another voice for me.'));
  t.check('the user may override the default', fem(o) && o.ids.join() === 'kokoro:bf_emma', JSON.stringify(o));
  await avatar('feminine'); await set({ gender: 'masculine', voiceId: null });
  t.check('also the other way', masc(await hear(w, say('You chose another voice for me.'))));
  await set({ gender: 'auto', voiceId: null });
  if (zira && david) {
    await set({ gender: 'feminine', voiceId: zira.id }); const z = await hear(w, say('This is the plain Windows voice.')); t.check('Windows voice by its exact id: Zira', z.ids.join() === zira.id && fem(z), JSON.stringify(z));
    await set({ gender: 'masculine', voiceId: david.id }); const d = await hear(w, say('This is the plain Windows voice.')); t.check('Windows voice by its exact id: David', d.ids.join() === david.id && masc(d), JSON.stringify(d));
  } else console.log('NOT TESTED: Windows voices are not on this computer');
  // things going missing
  await set({ gender: 'feminine', voiceId: 'kokoro:af_bella' }); c.voices.missing.add('kokoro:af_bella');
  const u = await hear(w, say('My voice was removed.')); t.check('a removed voice is replaced by a feminine one', fem(u) && u.ids.join() === 'kokoro:af_heart', JSON.stringify(u));
  for (const v of list) if (v.gender === 'feminine' && v.id.startsWith('kokoro:')) c.voices.missing.add(v.id);
  if (zira) { const x = await hear(w, say('Only the Windows voice is left.')); t.check('without natural voices: Zira, not the Windows default David', x.ids.join() === zira.id && fem(x), JSON.stringify(x)); }
  for (const v of list) if (v.gender === 'feminine') c.voices.missing.add(v.id);
  const none = await hear(w, say('Nobody can say this.'), 6000);
  t.check('without any feminine voice: silence, never a masculine voice', none.ids.length === 0 && none.voiced === 0, JSON.stringify(none));
  t.check('and the reason is shown', await t.js<boolean>(w, `/No feminine voice is available/.test(document.body.textContent)`));
  c.voices.missing.clear();
  t.check('an unknown voice id is refused', !(await c.voices.say('x', 'kokoro:af_nobody', 1)).ok && !(await c.voices.say('x', "windows:x'; calc", 1)).ok);
  // volume and speed
  await set({ gender: 'auto', voiceId: null, volume: 1 }); const loud = await hear(w, say('How loud is this sentence now?'));
  await set({ volume: 0.3 }); const soft = await hear(w, say('How loud is this sentence now?'));
  t.check('volume changes the sound', soft.rms < loud.rms * 0.55 && soft.rms > 0, `${loud.rms.toFixed(3)} -> ${soft.rms.toFixed(3)}`);
  // Settings
  await set({ volume: 0.9 }); await page(t, w, 'Settings'); await t.js(w, `document.querySelector('#voice-section summary').click()`); await t.sleep(400);
  t.check('Settings has a Voice section with its controls', await t.js<boolean>(w, `['#voice-gender','#voice-lang','#voice-rate','#voice-volume'].every(s=>!!document.querySelector('#voice-section '+s))`));
  t.check('only voices of the chosen kind are offered', await t.js<boolean>(w, `document.querySelectorAll('[data-voice]').length>=5 && ![...document.querySelectorAll('[data-voice]')].some(e=>/am_|bm_|David|Mark/.test(e.dataset.voice))`)); await t.shot(w, 'voice.png');
  const before = await t.js<string>(w, `window.kannamma.getState().then(s=>JSON.stringify(s.profile.companion.voice))`);
  const pv = await hear(w, `document.querySelector('[data-preview="kokoro:bf_isabella"]').click()`);
  t.check('a preview is heard', pv.ids.join() === 'kokoro:bf_isabella' && fem(pv), JSON.stringify(pv));
  t.check('and previewing changes nothing', before === await t.js<string>(w, `window.kannamma.getState().then(s=>JSON.stringify(s.profile.companion.voice))`));
  await t.js(w, `document.querySelector('#voice-lang').value='en-GB';document.querySelector('#voice-lang').dispatchEvent(new Event('change',{bubbles:true}))`); await t.sleep(200);
  t.check('the accent filter works', await t.js<boolean>(w, `[...document.querySelectorAll('[data-voice]')].length>0&&[...document.querySelectorAll('[data-voice]')].every(e=>/bf_/.test(e.dataset.voice))`));
  await click(t, w, '[data-choose="kokoro:bf_isabella"]'); await t.sleep(400);
  // restart
  w = await c.relaunch!();
  t.check('the choice survives a restart', await t.until(() => t.js<boolean>(w, `window.kannamma.getState().then(s=>s.profile?.companion.voice.voiceId==='kokoro:bf_isabella')`), 20000));
  await page(t, w, 'Home'); await t.until(() => t.js<boolean>(w, `!!window.__performer`), 40000); await t.sleep(6000);
  const r = await hear(w, say('I am still the same.')); t.check('and is heard after it', r.ids.join() === 'kokoro:bf_isabella' && fem(r), JSON.stringify(r));
  const rem = (title: string) => t.js<number>(w, `window.kannamma.api('POST','/v1/items',{kind:'reminder',type:'task',title:${JSON.stringify(title)},due:Date.now()/1000-1}).then(r=>r.status)`);
  await rem('Please call your sister back today'); const n = await hear(w, `void 0`, 1) && await (async () => { const p = hear(w, '', 25000); await t.sleep(200); await c.tick(); return p; })();
  t.check('a spoken reminder uses it too', n.ids.join() === 'kokoro:bf_isabella' && fem(n), JSON.stringify(n));
  // desktop companion, app window closed
  await t.js(w, `window.kannamma.saveProfile({interruption:{level2:true}})`); await rem('Please water the plants this evening');
  w.destroy(); await t.sleep(500); c.setCompanion(true);
  const dw = c.companion.win!; await t.until(() => t.js<boolean>(dw, `document.querySelector('#figure')?.dataset.ready==='1'`), 40000);
  const p = hear(dw, '', 30000); await t.sleep(300); await c.tick(); const dh = await p;
  t.check('the desktop companion speaks with the same voice', dh.ids.join() === 'kokoro:bf_isabella' && fem(dh), JSON.stringify(dh));
  t.check('and it is one companion voice only, not two windows at once', dh.ids.length === 1);
  const pid = c.voices.pid;
  t.check('the voice process ends by itself when idle', pid === null || await t.until(() => c.voices.pid === null, 60000));
}

/** The original Kannamma is the approved file, shown unchanged, and is kept apart from what the user makes. */
export async function kannamma(t: T, w: BrowserWindow, c: Desk & { relaunch?: () => Promise<BrowserWindow> }) {
  const SHA = '907538f125f114afcf84f9c8ed8c1fcc6e242b564eca27b1488ef2a6f0d20a11', av = 'window.__world?.actor?.avatar';
  const who = (x: string, ms = 60000) => t.until(() => t.js<boolean>(w, `document.querySelector('#world')?.dataset.who==='${x}' && !!window.__world?.actor`), ms);
  const here = () => t.js<{ sha: string; print: string; n: number; tex: number[]; clips: number; morphs: number }>(w, `(()=>{const a=${av};let n=0,m=0;const tex=[];a.object3d.traverse(o=>{if(o.isMesh){if(/_layer$|_collided$/.test(o.name))return;n+=o.geometry.getAttribute('position').count;if(o.morphTargetDictionary)m=Math.max(m,Object.keys(o.morphTargetDictionary).length)}});return{sha:a.sha256,print:a.fingerprint(),n,tex,clips:a.available.length,morphs:m}})()`);
  await t.js(w, `window.kannamma.logout()`);
  t.check('welcome: TwinIDL, without any 3D', await t.until(() => t.js<boolean>(w, `!!document.querySelector('#welcome')&&document.querySelectorAll('canvas').length===0`), 20000));
  await t.sleep(1500); await t.shot(w, 'welcome.png');
  t.check('no technical words on the welcome screen', !/mesh|morph|rig\b|rigging|GLB|landmark|avatar/i.test(await t.js<string>(w, `document.querySelector('#welcome').innerText`)));
  await click(t, w, '#go-login'); await t.sleep(500); t.check('sign-in opens', await t.js<boolean>(w, `!!document.querySelector('[data-auth=login]')`)); await t.shot(w, 'login.png');
  await t.js(w, `window.kannamma.register({email:'new@example.com',password:'a quiet long phrase',name:'Meera',timeZone:'Asia/Kolkata'})`);
  const at = (s: string) => t.until(() => t.js<boolean>(w, `document.querySelector('#onboarding')?.dataset.step==='${s}'`), 15000), next = async () => { await t.until(() => t.js<boolean>(w, `!document.querySelector('#next')?.disabled`), 8000); await t.sleep(100); await click(t, w, '#next'); };
  t.check('a new user is asked how to begin, with Kannamma in the room', await at('photo') && await who('kannamma')); await t.sleep(700); await t.shot(w, 'onboard-meet.png');
  await next(); await at('base'); await click(t, w, '[data-base=masculine]');
  t.check('masculine shows the masculine companion', await who('procedural') && await t.js<boolean>(w, `${av}.base==='masculine'`)); await t.sleep(600); await t.shot(w, 'onboard-masculine.png');
  await click(t, w, '[data-base=feminine]');
  t.check('feminine shows the original Kannamma', await who('kannamma') && (await here()).sha === SHA); await t.sleep(900); await t.shot(w, 'onboard-feminine.png');
  const a = await here();
  t.check('it is the approved file, byte for byte', a.sha === SHA, a.sha);
  t.check('complete: 59,000 vertices, 21 animations, 37 facial controls', a.n > 55000 && a.clips === 21 && a.morphs === 37, JSON.stringify(a));
  t.check('she waves', await t.until(() => t.js<boolean>(w, `window.__world.actor.anim==='wave'`), 12000));
  t.check('in a small window everything fits and her face is not covered', await (async () => { const b = w.getBounds(); w.setMinimumSize(400, 400); w.setSize(820, 620); await t.sleep(900); const ok = await t.js<boolean>(w, `document.documentElement.scrollWidth<=innerWidth && (r=>r.right<=innerWidth&&r.left>=0&&r.bottom<=innerHeight)(document.querySelector('#next').getBoundingClientRect()) && (()=>{const h=window.__world.headOnScreen(),b=document.querySelector('.onboardcard').getBoundingClientRect();return h.x>0&&h.x<innerWidth&&h.y>=0&&!(h.x>b.left&&h.x<b.right&&h.y+60>b.top&&h.y<b.bottom)})()`); await t.shot(w, 'welcome-small.png'); w.setBounds(b); await t.sleep(600); return ok; })());
  await next(); t.check('taken as she is, there is nothing to shape: the world comes next', await at('theme')); await t.shot(w, 'onboard-theme.png');
  const prints = new Set<string>();
  for (const id of ['rebel', 'noir', 'muse', 'bloom', 'dream'] as const) { t.setTheme(id); await t.until(() => t.js<boolean>(w, `document.querySelector('#world')?.dataset.scene==='${id}'`), 20000); await t.sleep(700); prints.add((await here()).print); await t.shot(w, `kannamma-${id}.png`); }
  t.check('her geometry is identical in all five worlds', prints.size === 1 && prints.has(a.print), [...prints].join());
  await next(); await at('wardrobe'); await t.until(() => t.js<boolean>(w, `document.querySelectorAll('[data-look]').length>=5`), 20000); await next(); await at('voice'); t.check('her name is Kannamma', await t.js<boolean>(w, `document.querySelector('#companion-name').value==='Kannamma'`)); t.check('no voice was chosen for the user', await t.js<boolean>(w, `window.kannamma.getState().then(s=>s.profile.companion.voice.voiceId===null)`)); await t.shot(w, 'onboard-voice.png');
  await next();
  t.check('the world opens with Kannamma, named Kannamma', await t.until(() => t.js<boolean>(w, `!!document.querySelector('nav button') && document.querySelector('.brand').textContent==='Kannamma'`), 20000) && await who('kannamma'));
  const f0 = await t.js<number>(w, `Number(document.querySelector('#world').dataset.frames)`); await t.sleep(4000); const f1 = await t.js<number>(w, `Number(document.querySelector('#world').dataset.frames)`);
  t.check('she is drawn smoothly', (f1 - f0) / 4 > 45, `${((f1 - f0) / 4).toFixed(1)} frames a second`);
  // what she does (after her greeting: while she really speaks, her lips belong to the real words)
  await t.until(() => t.js<boolean>(w, `!window.__performer?.speaking`), 40000); await t.sleep(500);
  const moved = await t.js<Record<string, number>>(w, `(async()=>{const a=window.__world.actor,o={};const jaw=()=>{let m=0;a.avatar.object3d.traverse(x=>{const i=x.morphTargetDictionary?.X_JawOpen;if(i!==undefined)m=Math.max(m,x.morphTargetInfluences[i])});return m};a.avatar.viseme={shape:'aa',level:1};await new Promise(r=>setTimeout(r,700));o.jaw=jaw();a.avatar.viseme=null;let bl=0;for(let i=0;i<160;i++){await new Promise(r=>setTimeout(r,50));a.avatar.object3d.traverse(x=>{const i=x.morphTargetDictionary?.X_BlinkLeft;if(i!==undefined)bl=Math.max(bl,x.morphTargetInfluences[i])})}o.blink=bl;return o})()`);
  t.check('she speaks and blinks with her own face', moved.jaw! > 0.4 && moved.blink! > 0.6, JSON.stringify(moved));
  const cmp = await t.js<{ worst: number; arm: number; h5: number; fast: number; n: number }>(w, `(async()=>{const a=window.__world.actor,o={worst:0,arm:0,h5:0,fast:0,n:0};for(const c of['dance','wave','walkBack','hipHop','react']){void a.gesture(c,4);for(let i=0;i<14;i++){await new Promise(r=>setTimeout(r,170));const r=a.avatar.compareWithOriginal();o.worst=Math.max(o.worst,r.worst);o.arm=Math.max(o.arm,r.arm);o.h5+=r.h5;o.fast+=r.fast;o.n++}}return o})()`);
  t.check('the fast hair and hand code equals the approved H5 code (70 poses, under 0.01 mm)', cmp.worst < 1e-5 && cmp.arm < 1e-6, `worst ${(cmp.worst * 1000).toFixed(5)} mm, arm ${cmp.arm.toExponential(1)}; H5 ${(cmp.h5 / cmp.n).toFixed(1)} ms, fast ${(cmp.fast / cmp.n).toFixed(1)} ms`);
  t.check('hair physics is finite while she dances', await t.js<boolean>(w, `(async()=>{const a=window.__world.actor;void a.gesture('dance',3);for(let i=0;i<30;i++){await new Promise(r=>setTimeout(r,100));let bad=false,far=0;a.avatar.object3d.traverse(o=>{if(/_collided$/.test(o.name)){const p=o.geometry.getAttribute('position').array;for(let k=0;k<p.length;k+=3){if(!isFinite(p[k]))bad=true;far=Math.max(far,Math.hypot(p[k],p[k+2]))}}});if(bad||far>1.2)return false}return true})()`)); await t.shot(w, 'kannamma-dance.png');
  // her skin in every world, as drawn: the same point of her forehead, read back from the screen
  const skin: Record<string, number[]> = {};
  await t.js(w, `void(()=>{const a=window.__world.actor;a.stop();window.__u=a.director.update;a.director.update=()=>{};a.avatar.mixer.setTime(1);})()`);      // pose frozen, so only light can change a pixel
  for (const id of ['rebel', 'noir', 'muse', 'bloom', 'dream'] as const) {
    t.setTheme(id); await t.until(() => t.js<boolean>(w, `document.querySelector('#world')?.dataset.scene==='${id}'`), 20000); await t.sleep(600);
    skin[id] = await t.js<number[]>(w, `(()=>{const W=window.__world,c=document.createElement('canvas');const V=W.camera.position.clone();{const o=W.actor.root;o.position.set(0,0,0);o.rotation.y=0;o.updateMatrixWorld(true);W.actor.avatar.object3d.updateMatrixWorld(true)}const d=W.controls;d.enabled=false;const h=W.actor.avatar.object3d.getObjectByName('mixamorigHead').getWorldPosition(V.clone());const p0=W.camera.position.clone(),t0=d.target.clone();d.minDistance=.2;W.setFraming(0);W.camera.position.set(h.x,h.y+.12,h.z+.8);d.target.set(h.x,h.y+.1,h.z);W.step(0);const s=W.canvas;c.width=s.width;c.height=s.height;const x=c.getContext('2d');x.drawImage(s,0,0);const q=x.getImageData(s.width*.47|0,s.height*.36|0,s.width*.06|0,s.height*.05|0).data;let r=0,g=0,b=0,n=0;for(let i=0;i<q.length;i+=4){r+=q[i];g+=q[i+1];b+=q[i+2];n++}window.__face=c.toDataURL();d.minDistance=1.3;W.setFraming(560);W.camera.position.copy(p0);d.target.copy(t0);d.enabled=true;return[r/n|0,g/n|0,b/n|0]})()`);
    if (id === 'muse' || id === 'noir') { const u = await t.js<string>(w, `window.__face`); t.file?.(`kannamma-face-${id}.png`, u); }
  }
  console.log('     skin', JSON.stringify(skin));
  const vals = Object.values(skin), spread = Math.max(...[0, 1, 2].map((k) => Math.max(...vals.map((v) => v[k]!)) - Math.min(...vals.map((v) => v[k]!))));
  t.check('no world tints her skin', spread <= 6, spread);
  const ap = [233, 153, 111], off = Math.max(...vals.map((v) => Math.max(...v.map((x, k) => Math.abs(x - ap[k]!)))));
  t.check('her skin is the approved tone (within 12 of the approved frame)', off <= 12, off);
  await t.js(w, `void(()=>{const a=window.__world.actor;a.director.update=window.__u;a.enterRoom(window.__world.spots)})()`);
  // personal companion kept apart
  await t.js(w, `window.kannamma.api('POST','/v1/items',{kind:'reminder',type:'task',title:'Keep me',due:Date.now()/1000+90000})`);
  await t.js(w, `window.kannamma.saveAvatar({...${JSON.stringify(emptyRecord('feminine'))},body:{waist:0.3}})`);
  await page(t, w, 'Home'); await page(t, w, 'My Companion');
  t.check('a personalized companion does not become Kannamma', await who('procedural') && (await here()).print !== a.print); await t.sleep(500); await t.shot(w, 'my-companion.png');
  await click(t, w, '#reset-original');
  t.check('reset brings the original back', await who('kannamma') && (await here()).sha === SHA);
  t.check('reset keeps reminders, name and settings', await t.js<boolean>(w, `Promise.all([window.kannamma.api('GET','/v1/items'),window.kannamma.getState()]).then(([i,s])=>i.data.items.some(x=>x.title==='Keep me')&&s.profile.onboarding==='done'&&s.profile.companion.name==='Kannamma')`));
  t.check('and the personalized companion is kept', await t.until(() => t.js<boolean>(w, `!!document.querySelector('#use-personal')`), 5000));
  await click(t, w, '#use-personal'); t.check('and can come back as it was', await who('procedural') && await t.js<boolean>(w, `window.kannamma.loadAvatar().then(r=>r.body.waist===0.3)`));
  await t.js(w, `window.kannamma.saveProfile({companion:{name:'Anjali'}})`);
  w = await c.relaunch!();
  t.check('a returning user sees the saved companion and the chosen name', await who('procedural') && await t.until(() => t.js<boolean>(w, `document.querySelector('.brand')?.textContent==='Anjali'`), 10000));
  await page(t, w, 'My Companion'); await t.until(() => t.js<boolean>(w, `!!document.querySelector('#reset-original')`), 8000); await click(t, w, '#reset-original'); await who('kannamma');
  t.check('changing the look does not change the name', await t.js<boolean>(w, `document.querySelector('.brand').textContent==='Anjali'`));
  w.destroy(); await t.sleep(400); c.setCompanion(true); const d = c.companion.win!;
  t.check('she is the desktop companion too', await t.until(() => t.js<boolean>(d, `document.querySelector('#figure')?.dataset.ready==='1'`), 60000)); await t.sleep(2500); await t.shot(d, 'kannamma-desktop.png');
}

/** Private memory of this app and everything it started, by process id; nothing else is looked at. */
export function tree(root = process.pid): { total: number; parts: Record<string, number> } {
  const out = execFileSync('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | % { "$($_.CreationDate.Ticks) $($_.ProcessId) $($_.ParentProcessId) $([int]($_.PrivatePageCount/1MB)) $($_.Name) $(if($_.CommandLine -match "gpu-process"){"gpu"}elseif($_.CommandLine -match "type=renderer"){"window"}elseif($_.CommandLine -match "voice.py"){"voice"}elseif($_.CommandLine -match "camera.py"){"camera"}elseif($_.CommandLine -match "ollama|llama"){"model"}elseif($_.CommandLine -match "backend"){"server"}else{"main"})" }'], { maxBuffer: 1 << 22 }).toString();
  const all = out.split(/\r?\n/).map((l) => l.split(' ')).filter((r) => r.length > 5), born = new Map(all.map((r) => [r[1]!, BigInt(r[0] || 0)])), rows = all.map((r) => r.slice(1)), kids = new Set([String(root)]), parts: Record<string, number> = {};
  for (let i = 0; i < 6; i++) for (const r of rows) if (kids.has(r[1]!) && born.get(r[0]!)! >= born.get(r[1]!)! /* Windows reuses numbers: a child is never older than its parent */ && !/powershell|conhost/i.test(r[3]!)) kids.add(r[0]!);
  for (const r of rows) if (kids.has(r[0]!)) { const k = r[4] === 'main' && r[0] !== String(root) ? 'other' : r[4]!; parts[k] = (parts[k] ?? 0) + Number(r[2]); }
  return { total: Object.values(parts).reduce((a, b) => a + b, 0), parts };
}
/** H: what each level costs, for Kannamma and for a personalized companion, in the room and on the desktop. */
export async function quality(t: T, w0: BrowserWindow, c: Desk & { relaunch?: () => Promise<BrowserWindow> }) {
  let w = w0;
  const ready = (x: string) => t.until(() => t.js<boolean>(w, `document.querySelector('#world')?.dataset.who==='${x}' && !!window.__world?.actor`), 60000);
  const fps = async () => { const n = () => t.js<number>(w, `Number(document.querySelector('#world').dataset.frames)`); const a = await n(); await t.sleep(4000); return (await n() - a) / 4; };
  const total: Record<string, number> = {}, prints = new Set<string>();
  for (const q of (process.env.KP_Q ?? 'low,medium,high').split(',')) {
    await t.js(w, `window.kannamma.saveProfile({graphics:{quality:'${q}'},companion:{voice:{enabled:false}}})`);
    await t.js(w, `window.kannamma.saveAvatar(${JSON.stringify({ ...emptyRecord('feminine'), provider: 'kannamma' })})`);
    w = await c.relaunch!();
    await ready('kannamma'); await t.sleep(5000);
    prints.add(await t.js<string>(w, `window.__world.actor.avatar.fingerprint()`));
    const prof = await t.js<string>(w, `(async()=>{const W=window.__world,a=W.actor,k=a.avatar,o={};const time=(n,obj,f)=>{const g=obj[f];o[n]=0;obj[f]=function(...x){const t=performance.now();const r=g.apply(this,x);o[n]+=performance.now()-t;return r}};for(const[n,p]of[['guard','guard'],['spring','spring'],['collide','collide'],['fix','fix']])if(k[p])time(n,k[p],n==='spring'?'step':'update');time('step',W,'step');time('mixer',k.mixer,'update');const f0=+W.canvas.dataset.frames;await new Promise(r=>setTimeout(r,4000));const f=+W.canvas.dataset.frames-f0;return JSON.stringify(Object.fromEntries(Object.entries(o).map(([a,b])=>[a,+(b/f).toFixed(2)])))+' ms per frame, said '+(window.__audio?.said.length??0)})()`); console.log('     cost', prof);
    const m = tree(), f = await fps(); total[q] = m.total;
    console.log('     Kannamma,', q, m.total, 'MB', JSON.stringify(m.parts), f.toFixed(0), 'fps', await t.js<string>(w, `JSON.stringify({...window.__world.renderer.info.memory,calls:window.__world.renderer.info.render.calls,tris:window.__world.renderer.info.render.triangles,ratio:window.__world.renderer.getPixelRatio(),programs:window.__world.renderer.info.programs.length})`));
    t.check(`${q}: smooth`, f > 45, f.toFixed(1)); await t.shot(w, `quality-${q}.png`);
  }
  t.check('quality never changes her shape', prints.size === 1, [...prints].join());
  if (total.low && total.high) t.check('Low uses clearly less than High', total.high - total.low > 150, JSON.stringify(total));
  if (process.env.KP_Q) return;
  await t.js(w, `window.kannamma.saveProfile({graphics:{quality:'low'}})`);
  await t.js(w, `window.kannamma.saveAvatar(${JSON.stringify(emptyRecord('feminine'))})`); w = await c.relaunch!(); await ready('procedural'); await t.sleep(5000);
  console.log('     personalized, low', JSON.stringify(tree()));
  await t.js(w, `window.kannamma.saveAvatar(${JSON.stringify({ ...emptyRecord('feminine'), provider: 'kannamma' })})`); w.destroy(); await t.sleep(500); c.setCompanion(true);
  await t.until(() => t.js<boolean>(c.companion.win!, `document.querySelector('#figure')?.dataset.ready==='1'`), 60000); await t.sleep(20000);
  console.log('     desktop Kannamma', JSON.stringify(tree())); await t.shot(c.companion.win!, 'kannamma-desktop.png');
}
/** E, F, G in the app. */
export async function mind(t: T, w: BrowserWindow) {
  await page(t, w, 'Settings');
  const open = async (id: string) => { await t.js(w, `(()=>{const d=document.querySelector('#${id}');if(!d.open)d.querySelector('summary').click()})()`); await t.sleep(500); };
  await open('ai-section');
  t.check('thinking: Essential is the default, and nothing is running', await t.until(() => t.js<boolean>(w, `document.querySelector('[data-ai=rules]')?.getAttribute('aria-checked')==='true'`), 8000) && await t.js<boolean>(w, `window.kannamma.api('GET','/v1/ai').then(r=>r.data.provider==='rules'&&!r.data.running)`));
  t.check('a service cannot be chosen before it is set up', await t.js<boolean>(w, `document.querySelector('[data-ai=external]').disabled`));
  const n = await t.js<number>(w, `window.kannamma.api('GET','/v1/ai').then(r=>r.data.models.length)`);
  if (n) { await click(t, w, '[data-ai=local]'); t.check('a local model can be chosen, and its need is shown', await t.until(() => t.js<boolean>(w, `/needs [\\d.]+ GB/.test(document.querySelector('#ai-model')?.textContent??'') && !!document.querySelector('#ai-status')`), 6000)); t.check('choosing it starts nothing', await t.js<boolean>(w, `window.kannamma.api('GET','/v1/ai').then(r=>!r.data.running)`)); await t.shot(w, 'settings-ai.png'); }
  await click(t, w, '[data-ai=rules]'); await open('memory-section');
  await type(t, w, '#memory-text', 'I like quiet mornings'); await click(t, w, '#memory-add');
  t.check('a memory can be added and seen', await t.until(() => t.js<boolean>(w, `!!document.querySelector('[data-memory="I like quiet mornings"]')`), 5000));
  await type(t, w, '#memory-text', 'my password is hunter2'); await click(t, w, '#memory-add'); t.check('a password is refused', await t.until(() => t.js<boolean>(w, `/do not keep those/.test(document.querySelector('#memories').textContent)`), 5000));
  await click(t, w, '[data-edit]'); await t.sleep(150); await type(t, w, '[data-memory] input', 'I like slow mornings'); await t.js(w, `document.querySelector('[data-memory] form').requestSubmit()`); t.check('it can be changed', await t.until(() => t.js<boolean>(w, `!!document.querySelector('[data-memory="I like slow mornings"]')`), 5000)); await t.shot(w, 'settings-memory.png');
  await page(t, w, 'Home'); await t.until(() => t.js<boolean>(w, `!!window.__performer`), 60000);
  const say = async (x: string) => { await t.until(() => t.js<boolean>(w, `document.querySelector('.talk')?.dataset.state==='idle'`), 30000); await type(t, w, '#say', x); await click(t, w, '#send'); await t.until(() => t.js<boolean>(w, `document.querySelector('.said')?.textContent===${JSON.stringify(x)} && document.querySelector('.talk').dataset.state!=='thinking'`), 70000); await t.sleep(250); return t.js<string>(w, `window.__performer.lastLine`); };
  t.check('"remember that" asks first', /Shall I remember/.test(await say('Please remember that my sister is called Kavya')) && await t.js<boolean>(w, `!!document.querySelector('[data-answer=Yes]')`));
  await t.js(w, `document.querySelector('[data-answer=Yes]').click()`); t.check('and keeps it after a yes', await t.until(() => t.js<boolean>(w, `window.kannamma.api('GET','/v1/memory').then(r=>r.data.items.some(x=>/Kavya/.test(x.text)))`), 8000));
  t.check('natural wording makes a real reminder', /9:00 PM/.test(await say('Can you make sure I take my medicine at 9 pm?')) && (await items(t, w)).some((i) => /take my medicine/i.test(i.title)));
  t.check('natural wording starts real quiet time', /120/.test(await say("I'm going to study for two hours. Don't disturb me.")) && await t.js<boolean>(w, `window.kannamma.api('GET','/v1/focus').then(r=>!!r.data.focus)`));
  await t.js(w, `window.kannamma.api('POST','/v1/focus',{})`);
  t.check('deleting asks first', /Delete "/.test(await say('Please get rid of the medicine reminder')) && (await items(t, w)).some((i) => /medicine/i.test(i.title))); await t.js(w, `[...document.querySelectorAll('[data-answer]')].find(b=>b.textContent==='No')?.click()`); await t.sleep(800);
  t.check('what to work on comes from the real list', /medicine/i.test(await say('What should I work on next?')));
  if (process.env.KP_LLM) {
    await t.js(w, `window.kannamma.saveProfile({ai:{provider:'local',model:${JSON.stringify(process.env.KP_LLM)}}})`); await t.sleep(400); const t0 = Date.now(), a0 = await t.js<string>(w, `window.__performer.lastLine`); await type(t, w, '#say', 'How can I sleep better?'); await click(t, w, '#send'); await t.until(() => t.js<boolean>(w, `window.kannamma.api('GET','/v1/memory').then(r=>r.data.turns.at(-1)?.you==='How can I sleep better?')`), 90000); await t.sleep(600); const a = await t.js<string>(w, `window.__performer.lastLine`); console.log('     model says:', a, ((Date.now() - t0) / 1000).toFixed(1), 's', JSON.stringify(tree()));
    const by = await t.js<string>(w, `document.querySelector('.talk .status')?.textContent??''`); t.check('the language model answers in the app', a !== a0 && a.length > 25 && !/do not understand/.test(a) && await t.js<boolean>(w, `window.kannamma.api('GET','/v1/memory').then(r=>r.data.turns.at(-1).me===window.__performer.lastLine)`) && !/memory/.test(by), by || a);
    await t.js(w, `window.kannamma.api('POST','/v1/ai/stop',{})`); t.check('it leaves memory when told', await t.until(() => !tree().parts.model, 8000), JSON.stringify(tree().parts)); await t.js(w, `window.kannamma.saveProfile({ai:{provider:'rules',model:''}})`);
  }
  await page(t, w, 'Settings'); await open('memory-section'); await t.until(() => t.js<boolean>(w, `!document.querySelector('#talk-clear')?.disabled`), 6000); await click(t, w, '#talk-clear'); t.check('the conversation can be cleared without losing memories', await t.until(() => t.js<boolean>(w, `window.kannamma.api('GET','/v1/memory').then(r=>r.data.turns.length===0&&r.data.items.length===2)`), 5000));
  await click(t, w, '#memory-on'); await t.sleep(400); t.check('memory can be switched off', await t.js<boolean>(w, `window.kannamma.api('POST','/v1/memory',{text:'x'}).then(r=>r.status===409)`));
  await click(t, w, '#memory-clear'); t.check('all memories can be deleted', await t.until(() => t.js<boolean>(w, `window.kannamma.api('GET','/v1/memory').then(r=>r.data.items.length===0)`), 5000));
  await open('accounts-section'); t.check('accounts say plainly what is missing', await t.until(() => t.js<boolean>(w, `document.querySelectorAll('#accounts-section [data-provider]').length===2`), 5000) && await t.js<boolean>(w, `[...document.querySelectorAll('#accounts-section [data-provider]')].every(e=>e.dataset.connected||/Awaiting configuration|Not connected/.test(e.textContent))`)); await t.shot(w, 'settings-accounts.png');
  await open('credits'); t.check('the hair is credited as its licence requires', await t.js<boolean>(w, `/outcast945/.test(document.querySelector('#credit-hair').textContent)&&/CC BY 4.0/.test(document.querySelector('#credit-hair').textContent)&&/Modified/.test(document.querySelector('#credit-hair').textContent)`));
}
/** I: the screen for a real person. The software is checked here; no human test is claimed. */
export async function lab(t: T, w: BrowserWindow, c: Desk & { camera: { state: string; pid: number | null }; setVideo(v: string | null): void; videos: { wave: string } }) {
  await page(t, w, 'Settings'); await t.js(w, `document.querySelector('#lab-section summary').click()`); await click(t, w, '#open-lab');
  t.check('nine tests, none passed by itself', await t.until(() => t.js<boolean>(w, `document.querySelectorAll('[data-test]').length===9 && /No test has been done by a person/.test(document.querySelector('#lab-count').textContent)`), 8000)); await t.shot(w, 'lab.png');
  c.setVideo(c.videos.wave); await click(t, w, '#lab-allow'); await t.until(() => t.js<boolean>(w, `!!document.querySelector('#lab-camera')`), 5000); await click(t, w, '#lab-camera');
  t.check('the preview shows pictures (rendered video, not a person)', await t.until(() => t.js<boolean>(w, `(document.querySelector('.preview img')?.src.length??0)>2000`), 40000));
  t.check('real detection status is shown', await t.until(() => t.js<boolean>(w, `/open hand \\(\\d+%\\)/.test(document.querySelector('[data-test=hand] .state').textContent)`), 20000)); await t.shot(w, 'lab-camera.png');
  t.check('the wave lamp lights', await t.until(() => t.js<boolean>(w, `!!document.querySelector('[data-test=wave] .lamp[data-on]')`), 30000));
  t.check('testing a gesture summons nothing', !c.companion.win);
  t.check('still nothing is marked as passed', await t.js<boolean>(w, `/No test has been done/.test(document.querySelector('#lab-count').textContent) && window.kannamma.loadPrefs('humantests').then(r=>!r||!Object.keys(r).length)`));
  await click(t, w, '[data-no=wave]'); t.check('a person can say it did not work', await t.until(() => t.js<boolean>(w, `/1 of 9 done by a person: 0 worked, 1 did not/.test(document.querySelector('#lab-count').textContent)`), 4000));
  await page(t, w, 'Home'); t.check('leaving the page turns the camera off', await t.until(() => c.camera.pid === null, 4000));
}
/** K */
export async function demo(t: T, w: BrowserWindow, c: Desk) {
  await t.js(w, `window.kannamma.api('POST','/v1/items',{kind:'task',title:'PRIVATE THING'})`); await t.js(w, `window.kannamma.saveProfile({companion:{name:'Secretname'}})`);
  await page(t, w, 'Settings'); await t.js(w, `[...document.querySelectorAll('summary')].find(s=>s.textContent==='Presentation').click()`); await click(t, w, '#start-demo');
  t.check('the presentation starts in its own account', await t.until(() => t.js<boolean>(w, `!!document.querySelector('.demo') && window.kannamma.getState().then(s=>s.user.email.endsWith('@demo.invalid'))`), 15000));
  t.check('the sample data is labelled', await t.js<boolean>(w, `/Sample data only/.test(document.querySelector('.demobadge').textContent)`));
  await t.until(() => t.js<boolean>(w, `!!document.querySelector('#schedule')`), 8000); await t.sleep(800); const txt = await t.js<string>(w, `document.body.innerText`);
  t.check('nothing personal is visible', !/PRIVATE THING|Secretname|tester@/.test(txt)); t.check('samples cannot be mistaken for real data', /sample, not connected/i.test(txt) && /not from a real inbox|\(sample\)/i.test(txt) && !/Connected as/.test(txt));
  t.check('accounts are still shown as not connected', await t.js<boolean>(w, `window.kannamma.api('GET','/v1/connections').then(r=>r.data.connections.every(x=>!x.connected))`));
  const n = 10, titles: string[] = [];
  for (let i = 0; i < n; i++) {
    await click(t, w, '#demo-next'); await t.until(() => t.js<boolean>(w, `document.querySelector('.demo').dataset.step==='${i}'`), 4000); titles.push(await t.js<string>(w, `document.querySelector('.demo h2').textContent`));
    await t.until(() => t.js<boolean>(w, `!document.querySelector('.demo .dots')`), 90000); await t.sleep(i === 6 || i === 7 ? 2500 : 600); await t.shot(w, `demo-${i + 1}.png`);
    if (i === 0) t.check('1 the companion greets as your twin, not by name', await t.js<boolean>(w, `document.querySelector('#world').dataset.who==='kannamma' && /I am your twin\\. Welcome to TwinIDL/.test(window.__performer.lastLine) && !/Kannamma/.test(window.__performer.lastLine)`));
    if (i === 2) t.check('3 personalization is labelled as a sample', await t.js<boolean>(w, `/not a photograph/.test(document.querySelector('.demo').textContent) && document.querySelector('#world').dataset.who==='procedural'`));
    if (i === 2) t.check('3 someone is really there', await t.js<boolean>(w, `!!window.__world.actor && !document.querySelector('.worlderror')`));
    if (i === 4) t.check('5 dressed for the last world', await t.js<boolean>(w, `!!window.__world.actor && document.querySelector('#world').dataset.who==='procedural' && window.kannamma.loadAvatar().then(r=>Object.values(r.outfit).some(o=>/^dream/.test(o.id)))`));
    if (i === 3) t.check('4 all five worlds were shown', await t.js<boolean>(w, `document.querySelector('#world').dataset.scene==='bloom'`));
    if (i === 5) t.check('6 three voices were heard', await t.js<boolean>(w, `new Set(window.__audio.said.map(x=>x.id)).size>=3`)); if (i === 5) t.check('6 no voice was chosen', await t.js<boolean>(w, `window.kannamma.getState().then(s=>s.profile.companion.voice.voiceId===null)`));
    if (i === 6) t.check('7 the conversation is real', await t.until(() => t.js<boolean>(w, `/Finish the presentation slides/.test(window.__performer.lastLine)`), 15000), await t.js(w, `window.__performer.lastLine`));
    if (i === 7) t.check('8 a reminder was really made', await t.until(async () => (await items(t, w)).some((x) => /call my mother/i.test(x.title)), 10000));
    if (i === 8) { t.check('9 she is on the desktop', !!c.companion.win); }
    if (i === 9) t.check('10 a reminder waited for the end of focus', await t.until(() => t.js<boolean>(w, `window.kannamma.api('GET','/v1/today').then(r=>r.data.waiting.some(x=>/stretch/.test(x.title))||r.data.reminders.some(x=>/stretch/.test(x.title)))`), 15000));
  }
  t.check('ten different scenes', new Set(titles).size === 10, titles.join(' | '));
  await click(t, w, '#demo-end'); t.check('ending deletes the presentation account', await t.until(() => t.js<boolean>(w, `!!document.querySelector('#welcome')`), 15000));
  await t.js(w, `window.kannamma.login({email:'tester@example.com',password:'a long test phrase'})`); await t.until(() => t.js<boolean>(w, `!!document.querySelector('nav button')`), 10000);
  t.check('the real account is untouched', (await items(t, w)).some((x) => x.title === 'PRIVATE THING') && await t.js<boolean>(w, `window.kannamma.getState().then(s=>s.profile.companion.name==='Secretname')`));
  t.check('a normal account cannot be ended like a presentation', (await t.js<number>(w, `window.kannamma.endDemo().then(()=>1,()=>0)`)) === 0);
}

/** What the two retired unit tests of the old reaction table covered, asked of the real Director in the running app. */
export async function reactions(t: T, w: BrowserWindow) {
  const js = <R,>(x: string) => t.js<R>(w, x), X = 'window.__world.actor.director';
  await js(`window.kannamma.saveProfile({companion:{voice:{enabled:false},animation:0.8},interruption:{quiet:{enabled:false}}})`); await js(`window.kannamma.saveAvatar(${JSON.stringify(emptyRecord('feminine'))})`); await page(t, w, 'Reminders'); await page(t, w, 'Home');
  await t.until(() => js<boolean>(`!!window.__world?.actor && !!window.__performer`), 60000); await js(`window.__world.eager=true`); await t.sleep(4000); await t.until(() => js<boolean>(`${X}.state==='resting'&&!${X}.speaking&&${X}.anim==='idle'`), 30000);
  const see = async (e: string, m: Partial<{ i: number; focus: boolean; quiet: boolean }> = {}, ms = 3200, keep = false) => {
    await js(`(()=>{const D=${X};window.__m??=D.mind;D.mind={intensity:()=>${m.i ?? 0.8},focus:()=>${!!m.focus},quiet:()=>${!!m.quiet}};if(!${keep})D.glad=[];window.__a=[];window.__l=[];D.onLine=x=>window.__l.push(x);const p=D.play.bind(D),o=D.playOnce.bind(D);D.play=a=>{window.__a.push(a);return p(a)};D.playOnce=a=>{window.__a.push(a);return o(a)};D.begin();D.rest();window.__a=[]})()`);
    await js(`void ${X}.event(${JSON.stringify(e)})`); await t.sleep(ms);
    const r = await js<{ clips: string[]; mood: string; lines: string[]; overlay: string | null }>(`(()=>{const D=${X};const r={clips:window.__a.filter(a=>!['idle','talk'].includes(a)),mood:D.mood,lines:window.__l.slice(),overlay:D.ch.overlay};delete D.play;delete D.playOnce;D.begin();D.rest();return r})()`); return r;
  };
  let r = await see('completed'); t.check('a finished task: glad, but no dance', r.mood === 'happy' && r.clips.includes('jump') && !r.clips.some((c) => /dance|hipHop/.test(c)), JSON.stringify(r));
  r = await see('milestone', {}, 4200); t.check('a milestone: she dances', r.clips.some((c) => /dance|hipHop/.test(c)), JSON.stringify(r));
  r = await see('app.open', {}, 900); t.check('opening the app: a wave', r.clips.includes('wave') && r.mood === 'happy', JSON.stringify(r));
  r = await see('listening', {}, 300); t.check('listening is shown on her face only', r.overlay === 'listening' && !r.clips.length, JSON.stringify(r)); await js(`void ${X}.event('idle')`);
  r = await see('focus.start', {}, 500); t.check('focus begins: quiet', !r.clips.length && !r.lines.length && r.mood === 'neutral', JSON.stringify(r));
  for (const e of ['app.open', 'milestone', 'completed', 'focus.end', 'snoozed']) { r = await see(e, { focus: true }, 700); t.check(`in focus, ${e}: no body animation and no line`, !r.clips.length && !r.lines.length, JSON.stringify(r)); }
  for (const e of ['app.open', 'completed', 'focus.end']) { r = await see(e, { i: 0.2 }, 1500); t.check(`low animation level, ${e}: a smile and no body animation`, !r.clips.length && r.mood === 'happy', JSON.stringify(r)); }
  r = await see('milestone', { i: 0.2 }, 4200); t.check('low animation level: only a milestone moves her', r.clips.some((c) => /dance|hipHop/.test(c)), JSON.stringify(r));
  r = await see('milestone', { i: 0.05 }, 1500); t.check('animation off: not even that', !r.clips.length && r.mood === 'happy', JSON.stringify(r));
  await see('completed'); await see('completed', {}, 3200, true); r = await see('completed', {}, 1500, true); t.check('the third small thing in ten minutes: only a smile', !r.clips.length && r.mood === 'happy', JSON.stringify(r));
  await js(`(()=>{const D=${X};D.mind=window.__m;D.onLine=null})()`);
  await js(`window.kannamma.saveProfile({companion:{speaking:'quiet'}})`);
}
