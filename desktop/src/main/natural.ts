import { exec } from 'node:child_process';
import os from 'node:os';
import type { BrowserWindow } from 'electron';
import { emptyRecord, masculineRecord } from '../shared/avatarRecord';
import type { T } from './smokeFeatures';

/** Ordinary conversation in the real app, for five minutes or KP_TALK_S, for both characters. */
export async function natural(t: T, w: BrowserWindow) {
  const js = <R,>(x: string) => t.js<R>(w, x), J = JSON.stringify, X = 'window.__performer';
  const go = async (n: string) => { await js(`void [...document.querySelectorAll('nav button')].find(b=>b.textContent===${J(n)}).click()`); await t.sleep(350); };
  const rem = () => js<{ id: string; title: string; due: number }[]>(`window.kannamma.api('GET','/v1/items').then(r=>(r.items??r.data?.items??[]).filter(i=>i.kind==='reminder'&&i.status==='open'))`);
  await js(`window.kannamma.saveProfile({companion:{voice:{enabled:true},animation:0.8,personality:'playful'},interruption:{quiet:{enabled:false}}})`);
  const zone = await js<string>(`window.kannamma.getState().then(s=>s.profile.timeZone)`), at = (d: number) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(d * 1000));
  const LM = process.env.KP_LLM; if (LM) await js(`window.kannamma.saveProfile({ai:{provider:'local',model:${J(LM)}}})`);
  const gen: { by: string; first: number; fps: number; low: number }[] = []; let least = 1e9; const watch = setInterval(() => { least = Math.min(least, os.freemem() / 1048576); }, 500);
  const themes = ['rebel', 'noir', 'muse', 'bloom', 'dream'] as const;
  for (const who of (process.env.KP_WHO ?? 'kannamma,masculine').split(',')) {
    await js(`window.kannamma.saveAvatar(${J(who === 'masculine' ? masculineRecord() : { ...emptyRecord('feminine'), provider: 'kannamma' })})`); await go('Reminders'); await go('Home');
    await t.until(() => js<boolean>(`!!${X} && ${X}.ch.base==='${who === 'masculine' ? 'masculine' : 'feminine'}' && ${X}===window.__world?.actor?.director`), 60000); w.show(); w.focus(); await t.sleep(4000);
    await js(`window.kannamma.api('DELETE','/v1/talk')`); const n0 = (await rem()).length;
    const seen: string[] = []; const firsts: number[] = [];
    const ask = async (s: string) => {
      await t.until(() => js<boolean>(`document.querySelector('.talk')?.dataset.state==='idle' && !${X}.sounding && ${X}.state==='resting'`), 60000); await t.sleep(400);
      const r = await js<{ fps: number; gap: number; ms: number; last: number; text: string; anims: string[]; moods: string[] }>(`(async()=>{const D=${X},t0=performance.now(),a=new Set(),m=new Set();let first=0,last=0,fr=0,gap=0,pv=t0;dispatchEvent(new CustomEvent('kannamma:ask',{detail:${J(s)}}));while(performance.now()-t0<30000){await new Promise(r=>requestAnimationFrame(r));const n=performance.now()-t0;if(!first){fr++;gap=Math.max(gap,n+t0-pv)}pv=n+t0;a.add(D.anim);m.add(D.mood);const A=window.__audio;if(A){const x=new Float32Array(A.tap.fftSize);A.tap.getFloatTimeDomainData(x);let e=0;for(let i=x.length-800;i<x.length;i++)e+=x[i]*x[i];if(Math.sqrt(e/800)>.008){if(!first)first=n;last=n}}if(first&&n>last+1200&&!D.sounding&&document.querySelector('.talk')?.dataset.state==='idle')break}return{ms:Math.round(first),last:Math.round(last),fps:first?+(fr/first*1000).toFixed(1):0,gap:Math.round(gap),text:D.lastLine,anims:[...a],moods:[...m]}})()`);
      const ai = (await js<{ data: { last: { by: string; first: number; text: string; note?: string } } }>(`window.kannamma.api('GET','/v1/ai')`)).data.last ?? {}; gen.push({ by: ai.by, first: ai.first, fps: r.fps, low: r.gap }); console.log('     TALK', who, J(s), '=>', ai.by, ai.text, J({ token: ai.first, sound: r.ms, fps: r.fps, gap: r.gap, anims: r.anims, moods: r.moods, note: ai.note })); seen.push(r.text); firsts.push(r.ms); t.check(`${who} answers "${s}" aloud`, r.ms > 0 && r.last > r.ms + 150, `${r.ms}-${r.last}`); return r;
    };
    await ask('I had such a weird day today'); t.setTheme(themes[1]);
    const v = await ask("Ugh, my boss yelled at me in front of everyone, it's so unfair"); t.check(`${who}: ranting is met with no Argue 2`, !v.anims.includes('argue2'), J(v.anims));
    t.check(`${who}: nothing was created by talking`, (await rem()).length === n0);
    t.setTheme(themes[2]); await ask("I have an interview on Friday at 10. I'm really nervous."); t.check(`${who}: an event alone creates nothing`, (await rem()).length === n0);
    t.setTheme(themes[3]); await ask('Yes, an hour before.'); const a = await rem(); t.check(`${who}: yes creates one reminder, on Friday at 9`, a.length === n0 + 1 && a.some((i) => at(i.due).startsWith('Fri') && /09:00/.test(at(i.due))), J(a));
    await ask('Mostly the technical questions'); t.setTheme(themes[4]); await ask('Thursday evening instead'); const b = await rem(); t.check(`${who}: the time can be changed afterwards`, b.length === n0 + 1 && b.some((i) => /^Thu.*18:00/.test(at(i.due))), J(b));
    await ask("Actually, don't remind me"); t.check(`${who}: and taken back`, (await rem()).length === n0);
    await ask('My exam is on Saturday at 11'); await ask("It's fine, no need"); t.check(`${who}: declining creates nothing`, (await rem()).length === n0);
    t.setTheme(themes[0]); const end = Date.now() + Number(process.env.KP_TALK_S ?? 0) * 1000, chat = ['I just woke up', 'I had the strangest dream', 'There was a purple elephant in my kitchen', 'It was making pancakes', 'My neighbour is playing music again', 'I kind of like it though', 'I think jazz is better in the morning', 'I watched a movie last night', 'It was about a lonely robot', 'I liked the ending', 'My friend Asha called me', 'She is moving to another city', 'We have known each other since school', 'I was thinking about learning the guitar', 'Tell me a joke', 'You are funny', 'Maybe I will cook pasta', 'My mother makes the best one', 'I love pasta', 'Thanks for listening', 'I painted my room blue', 'It took the whole day', 'My cat hates it', 'She hides under the bed', 'I found an old photo', 'We looked so young', 'Tell me another joke'];
    for (const s of chat) if (Date.now() < end) await ask(s);
    if (end > Date.now()) console.log('     the list of sentences ended early');
    t.check(`${who}: casual talk created nothing`, (await rem()).length === n0);
    const f = firsts.filter(Boolean).sort((x, y) => x - y); console.log('     FIRST SOUND ms', who, J({ median: f[Math.floor(f.length / 2)], worst: f[f.length - 1], n: f.length }));
    if (LM) {
      const m = gen.filter((g) => g.by === 'model'), med = (x: number[]) => x.sort((p, q) => p - q)[Math.floor(x.length / 2)];
      const ram = await new Promise<string>((res) => exec(`powershell -NoProfile -Command "Get-Process llama-server -ErrorAction SilentlyContinue | % { [string][int]($_.WorkingSet64/1MB)+' MB working set, '+[int]($_.PeakWorkingSet64/1MB)+' peak, '+[int]($_.PrivateMemorySize64/1MB)+' private' }"`, (_e, o) => res(o.trim())));
      console.log('     MODEL', J({ answers: gen.length, byModel: m.length, token: med(m.map((g) => g.first)), fps: med(m.map((g) => g.fps)), worstFps: Math.min(...m.map((g) => g.fps)), worstGap: Math.max(...m.map((g) => g.low)), leastFree: Math.round(least), ram })); clearInterval(watch);
    } else t.check(`${who}: what is answering is shown`, /no language model/i.test(await js<string>(`document.querySelector('#mode')?.textContent??''`)));
  }
}
