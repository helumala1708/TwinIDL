import type { BrowserWindow } from 'electron';
import { emptyRecord } from '../shared/avatarRecord';
import type { T } from './smokeFeatures';

/** How long a person waits, stage by stage, in the running app with the room drawn. The first line is measured cold. */
export async function latency(t: T, w: BrowserWindow, c: { voices: { pid: number | null } }) {
  const js = <R,>(x: string) => t.js<R>(w, x), J = JSON.stringify;
  await js(`window.kannamma.saveProfile({companion:{voice:{enabled:true}},interruption:{quiet:{enabled:false}}})`); await js(`window.kannamma.saveAvatar(${J({ ...emptyRecord('feminine'), provider: 'kannamma' })})`);
  for (const p of ['Reminders', 'Home']) { await js(`void [...document.querySelectorAll('nav button')].find(b=>b.textContent===${J(p)}).click()`); await t.sleep(400); }
  await t.until(() => js<boolean>(`!!window.__performer && document.querySelector('#world')?.dataset.who==='kannamma'`), 60000); w.show(); w.focus();
  await t.sleep(process.env.KP_SETTLE ? Number(process.env.KP_SETTLE) : 1200);
  await js(`(()=>{const K=window.kannamma;window.__L=[];const P=window.__performer;const o=P.setMood;void o;window.__peek=setInterval(()=>{const D=window.__performer;if(!D)return;const k=[D.anim,D.mood,D.ch.overlay||''].join('/');if(k!==window.__pk){window.__pk=k;window.__L.push([Math.round(performance.now()),'body',k])}},16)})()`);
  const ask = async (s: string) => {
    await t.until(() => js<boolean>(`document.querySelector('.talk')?.dataset.state==='idle' && !window.__performer.sounding`), 60000); await t.sleep(400);
    const r = await js<{ total: number; chat: number; seen: number; body: [number, string][]; sound: number; end: number; gaps: number[]; line: string }>(`(async()=>{const n0=window.__audio?.said.length??0,t0=performance.now();window.__L=[];dispatchEvent(new CustomEvent('kannamma:ask',{detail:${J(s)}}));let chat=0,seen=0,sound=0;const A=()=>window.__audio;while(performance.now()-t0<45000){const now=performance.now();if(!chat&&document.querySelector('.talk').dataset.state!=='thinking'&&now-t0>30)chat=now-t0;if(!seen&&document.querySelector('#bL')?.textContent&&!document.querySelector('#lifebubble').hidden&&now-t0>60)seen=now-t0;if(A()&&A().said.length>n0){const x=new Float32Array(A().tap.fftSize);A().tap.getFloatTimeDomainData(x);let e=0;for(const v of x)e+=v*v;if(Math.sqrt(e/x.length)>.008){sound=now-t0;break}}await new Promise(r=>setTimeout(r,8))}const body=window.__L.map(l=>[Math.round(l[0]-t0),l[2]]);while(window.__performer.sounding&&performance.now()-t0<60000)await new Promise(r=>setTimeout(r,30));return{chat:Math.round(chat),seen:Math.round(seen),sound:Math.round(sound),end:Math.round(performance.now()-t0),body,gaps:(A()?.said??[]).slice(n0).map(x=>Math.round(x.gap*1000)),line:window.__performer.lastLine}})()`);
    console.log('     LATENCY', J({ said: s, answered: r.chat, text: r.seen, 'FIRST SOUND': r.sound, end: r.end, gaps: r.gaps, line: r.line.slice(0, 60), body: r.body.slice(0, 5) })); return r;
  };
  console.log('     VOICE PROCESS before the first question:', c.voices.pid ? 'running' : 'not started');
  for (const s of ['hello', 'what time is it', 'thank you', 'what can you do', 'remind me to drink water every two hours', 'tell me a joke', 'wave to me', 'hello']) await ask(s);
  t.check('measured', true);
}
