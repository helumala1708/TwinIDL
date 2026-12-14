import type { BrowserWindow } from 'electron';
import { emptyRecord, masculineRecord } from '../shared/avatarRecord';
import type { T } from './smokeFeatures';

/** The whole way from a (pretended) Groq stream to the voice, the face and Argue 2. */
export async function cloudTest(t: T, w: BrowserWindow) {
  const js = <R,>(x: string) => t.js<R>(w, x), J = JSON.stringify, X = 'window.__performer', KEY = 'gsk_' + 'TESTtest'.repeat(5);
  const go = async (n: string) => { await js(`void [...document.querySelectorAll('nav button')].find(b=>b.textContent===${J(n)}).click()`); await t.sleep(400); };
  const set = (sel: string, v: string) => js(`(()=>{const i=document.querySelector(${J(sel)});Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i),'value').set.call(i,${J(v)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  const rem = () => js<{ due: number }[]>(`window.kannamma.api('GET','/v1/items').then(r=>r.data.items.filter(i=>i.kind==='reminder'&&i.status==='open'))`);
  await js(`window.kannamma.saveProfile({companion:{voice:{enabled:true},animation:0.8,personality:'playful'},interruption:{quiet:{enabled:false}}})`);
  // the key goes in through the settings, as the user does it
  await go('Settings'); for (const b of await js<string[]>(`[...document.querySelectorAll('button')].map(b=>b.textContent)`)) if (/^(Intelligence|AI)/.test(b)) await go(b);
  const there = await t.until(() => js<boolean>(`!!document.querySelector('#groq-key')`), 8000); t.check('the Groq form is in Settings', there);
  await js(`(()=>{let e=document.querySelector('#groq');while(e){if(e.tagName==='DETAILS')e.open=true;e=e.parentElement}document.querySelector('#groq').scrollIntoView({block:'start'})})()`); await t.sleep(900); await t.shot(w, 'groq-form');
  t.check('it can be seen and filled in', await js<boolean>(`document.querySelector('#groq-key').getBoundingClientRect().width>120 && document.querySelector('#groq-save').scrollWidth<=document.querySelector('#groq').clientWidth`));
  t.check('the key field hides what is typed', await js<boolean>(`document.querySelector('#groq-key').type==='password'`)); t.check('nothing can be saved without agreeing', await js<boolean>(`document.querySelector('#groq-save').disabled`));
  await set('#groq-key', 'gsk_' + 'wrongwrong'.repeat(3)); await js(`document.querySelector('#groq-ok').click()`); await t.sleep(200); await js(`document.querySelector('#groq-save').click()`);
  await t.until(() => js<boolean>(`document.querySelector('#groq-status')?.dataset.kind==='key'`), 8000); t.check('a wrong key is said to be wrong', await js<boolean>(`document.querySelector('#groq-status')?.dataset.kind==='key' && /not accepted/.test(document.body.textContent)`)); await t.shot(w, 'groq-wrong-key');
  await js(`document.querySelector('#groq-remove').click()`); await t.until(() => js<boolean>(`!!document.querySelector('#groq-key')`), 8000);
  await set('#groq-key', KEY); await js(`(()=>{const c=document.querySelector('#groq-ok');if(!c.checked)c.click()})()`); await t.sleep(200); await js(`document.querySelector('#groq-save').click()`);
  t.check('a good key is saved, tested and used', await t.until(() => js<boolean>(`document.querySelector('#groq-status')?.dataset.kind==='ok' && document.querySelector('#groq-use')?.textContent==='In use'`), 10000)); t.check('the key is nowhere in the page', !(await js<string>(`document.documentElement.outerHTML+JSON.stringify(await0)`.replace('+JSON.stringify(await0)', ''))).includes(KEY)); await js(`(()=>{let e=document.querySelector('#groq');while(e){if(e.tagName==='DETAILS')e.open=true;e=e.parentElement}document.querySelector('#groq').scrollIntoView({block:'start'})})()`); await t.sleep(900); await t.shot(w, 'groq-connected');
  for (const who of (process.env.KP_WHO ?? 'kannamma,masculine').split(',').filter((x) => x !== 'none')) {
    await js(`window.kannamma.saveAvatar(${J(who === 'masculine' ? masculineRecord() : { ...emptyRecord('feminine'), provider: 'kannamma' })})`); await go('Reminders'); await go('Home'); await js(`window.kannamma.api('DELETE','/v1/talk')`);
    await t.until(() => js<boolean>(`!!${X} && ${X}.ch.base==='${who === 'masculine' ? 'masculine' : 'feminine'}' && ${X}===window.__world?.actor?.director`), 60000); w.show(); w.focus(); await t.sleep(7000);
    const ask = async (s: string) => {
      await t.until(() => js<boolean>(`document.querySelector('.talk')?.dataset.state==='idle' && !${X}.sounding && ${X}.state==='resting'`), 60000); await t.sleep(500);
      const r = await js<{ first: number; last: number; fps: number; gap: number; text: string; log: [number, string, string][] }>(`(async()=>{const D=${X},t0=performance.now(),log=[];let first=0,last=0,fr=0,gap=0,pv=0,prev='';dispatchEvent(new CustomEvent('kannamma:ask',{detail:${J(s)}}));while(performance.now()-t0<30000){await new Promise(r=>requestAnimationFrame(r));const n=performance.now()-t0;if(!first){fr++;gap=Math.max(gap,n-pv)}pv=n;const k=D.anim+'/'+D.mood;if(k!==prev){prev=k;log.push([Math.round(n),D.anim,D.mood])}const A=window.__audio;if(A){const x=new Float32Array(A.tap.fftSize);A.tap.getFloatTimeDomainData(x);let e=0;for(let i=x.length-800;i<x.length;i++)e+=x[i]*x[i];if(Math.sqrt(e/800)>.008){if(!first)first=n;last=n}}if(first&&n>last+1500&&!D.sounding&&document.querySelector('.talk')?.dataset.state==='idle')break}return{first:Math.round(first),last:Math.round(last),fps:+(fr/first*1000).toFixed(1),gap:Math.round(gap),text:D.lastLine,log}})()`);
      const ai = (await js<{ data: { last: { by: string; first: number } } }>(`window.kannamma.api('GET','/v1/ai')`)).data.last; console.log('     CLOUD', who, J(s), '=>', ai.by, J({ text: r.text, token: ai.first, sound: r.first, end: r.last, fps: r.fps, gap: r.gap, log: r.log.slice(0, 9) })); return { ...r, by: ai.by };
    };
    const during = (r: { first: number; last: number; log: [number, string, string][] }) => r.log.filter((l) => l[0] >= r.first - 350 && l[0] <= r.last + 100);
    let r = await ask('There was a purple elephant in my kitchen'); t.check(`${who}: a generated answer is spoken`, r.by === 'model' && r.first > 0, r.first);
    r = await ask('I think pineapple belongs on pizza'); t.check(`${who}: a silly opinion is argued with Argue 2, with the voice`, during(r).some((l) => l[1] === 'argue2') && !r.log.some((l) => l[1] === 'argue2' && l[0] < r.first - 350), J(r.log));
    r = await ask('My boss took my work, it is so unfair'); t.check(`${who}: ranting has no Argue 2`, !r.log.some((l) => l[1] === 'argue2') && r.by === 'model', J(r.log));
    r = await ask('My grandfather wrote me letters and he died in March'); t.check(`${who}: pain is met with care`, !r.log.some((l) => ['argue2', 'jump', 'dance'].includes(l[1])) && r.by === 'model', J(r.log));
    r = await ask('I got the job!'); t.check(`${who}: joy is shown while it is said`, during(r).some((l) => l[2] === 'happy' || l[1] === 'jump'), J(r.log));
    const n = (await rem()).length; r = await ask('I have an interview on Friday at 10'); t.check(`${who}: an event is only offered`, (await rem()).length === n && /\?$/.test(r.text), r.text);
    r = await ask('yes, an hour before'); t.check(`${who}: a yes creates it, and the talk goes on`, (await rem()).length === n + 1 && /^Done\. Friday at 9 AM\. Now/.test(r.text), r.text);
    r = await ask('test outage please, my friend Asha called'); t.check(`${who}: when Groq is down a prepared reply is spoken and it is shown`, r.by === 'rules' && r.first > 0 && await t.until(() => js<boolean>(`/AI unavailable/.test(document.querySelector('#mode')?.textContent??'')`), 6000)); if (who === 'kannamma') await t.shot(w, 'groq-down');
    await js(`window.kannamma.api('POST','/v1/ai/test',{})`); r = await ask('There was a purple elephant in my kitchen again'); t.check(`${who}: and it comes back`, r.by === 'model');
    for (const i of await rem() as unknown as { id: string }[]) await js(`window.kannamma.api('DELETE','/v1/items/${i.id}')`);
  }
}
