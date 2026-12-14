import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { BrowserWindow } from 'electron';
import type { T } from './smokeFeatures';

/** Every control of the appearance page, used the way a person uses it: is it really under the pointer, and does the drawn avatar change, in the view that is on screen? */
export async function studioTest(t: T, w: BrowserWindow) {
  const js = <R,>(x: string) => t.js<R>(w, x), rows: Record<string, unknown>[] = [], strict = process.env.KP_STRICT !== '0';
  await js(`window.kannamma.saveProfile({companion:{voice:{enabled:false}},interruption:{quiet:{enabled:false}}})`);
  await js(`(()=>{const S=window.__st={};
    S.pic=()=>{const c=document.querySelector('#avatar'),k=S.k??=document.createElement('canvas');k.width=200;k.height=Math.round(200*c.height/c.width);const x=k.getContext('2d',{willReadFrequently:true});x.drawImage(c,0,0,k.width,k.height);return x.getImageData(0,0,k.width,k.height).data};
    S.diff=(a,b)=>{let n=0,m=0;if(a.length!==b.length)return 99999;for(let i=0;i<a.length;i+=4){const d=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));if(d>6)n++;m=Math.max(m,d)}return n};
    S.name=e=>e.dataset.key||e.dataset.color||e.id||e.closest('label')?.querySelector('span')?.textContent||e.closest('label')?.textContent.trim();
    S.set=(e,v)=>{Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set.call(e,v);e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}))};
    S.calm=ms=>new Promise(r=>setTimeout(r,ms));
    S.hit=e=>{e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),h=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return h===e||!!h&&(e.contains(h)||(h.tagName==='LABEL'&&h.contains(e)))?'':(h?h.tagName+'.'+h.className+'#'+h.id:'nothing')+' '+JSON.stringify([r.left,r.top,r.width,r.height].map(Math.round))};
  })()`);
  for (const base of (process.env.KP_WHO ?? 'feminine,masculine').split(',')) {
    await js(`window.kannamma.deleteAvatar()`);
    await js(`void [...document.querySelectorAll('nav button')].find(b=>b.textContent==='Home').click()`); await t.sleep(500);
    await js(`void [...document.querySelectorAll('nav button')].find(b=>b.textContent==='My Companion').click()`); await t.until(() => js<boolean>(`!!document.querySelector('#create-personal,#base-choice,#avatar')`), 15000);
    await js(`void document.querySelector('#create-personal')?.click()`); await t.until(() => js<boolean>(`!!document.querySelector('#base-choice,#avatar')`), 15000);
    await js(`void document.querySelector('#base-choice [data-base=${base}]')?.click()`);
    await t.sleep(400); await js(`void document.querySelector('.panel [data-base=${base}]')?.click()`);
    await t.until(() => js<boolean>(`document.querySelector('#avatar')?.dataset.ready==='1'&&document.querySelector('.panel [data-base=${base}]').getAttribute('aria-pressed')==='true'`), 60000); await t.sleep(2500);
    t.check(`${base}: this really is the ${base} character`, await js<boolean>(`document.querySelector('.panel [data-base=${base}]').getAttribute('aria-pressed')==='true'`));
    // controls are grouped in tabs (new page) or sections (old page): every group is opened in turn, as a person would
    const groups = await js<string[]>(`[...document.querySelectorAll('[data-group]')].map(e=>e.dataset.group)`);
    for (const g of groups.length ? groups : ['']) {
      if (g) await js(`void document.querySelector('[data-group="${g}"]').click()`); else await js(`document.querySelectorAll('.panel details').forEach(d=>d.open=true)`);
      await t.sleep(900);
      const list = await js<string[]>(`[...document.querySelectorAll('.panel input[type=range],.panel input[type=color],.panel select')].filter(e=>e.offsetParent).map(__st.name)`);
      for (const [i, name] of list.entries()) {
        const r = await js<{ hit: string; disabled: boolean; px: number; back: boolean; shown: string; type: string; kept: boolean }>(`(async()=>{const S=__st,E=()=>[...document.querySelectorAll('.panel input[type=range],.panel input[type=color],.panel select')].filter(e=>e.offsetParent)[${i}];let e=E();const hit=S.hit(e),o=e.value,a=S.pic(),ty=e.type;let px=0,shown='';
          const vs=ty==='range'?[e.max,e.min]:ty==='color'?['#c03030','#2040c0']:[[...e.options].map(x=>x.value).find(x=>x!==o&&/long|quiff/.test(x))??e.options[0].value];
          let kept=true;for(const v of vs){S.set(E(),v);await S.calm(ty==='range'?480:750);const b=S.pic();px=Math.max(px,S.diff(a,b));kept&&=E().value===v||Math.abs(E().value-v)<.02;shown=E().closest('label')?.querySelector('em,output')?.textContent??''}
          S.set(E(),o);await S.calm(450);return{hit,disabled:e.disabled,px,back:E().value===o,shown,type:ty,kept}})()`);
        rows.push({ base, g, name, ...r });
      }
    }
    const mine = rows.filter((r) => r.base === base);
    console.log(`     ${base}: ${mine.length} controls; covered: ${mine.filter((r) => r.hit).map((r) => `${r.name} by ${r.hit}`).join(' | ') || 'none'}; disabled: ${mine.filter((r) => r.disabled).map((r) => r.name).join(', ') || 'none'}`);
    console.log(`     no visible change (<12 of the drawn pixels): ${mine.filter((r) => (r.px as number) < 12).map((r) => `${r.g}/${r.name} ${r.px}`).join(', ') || 'none'}`);
    console.log(`     no value shown: ${mine.filter((r) => r.type === 'range' && !r.shown).length}; value not kept: ${mine.filter((r) => !r.kept).map((r) => r.name).join(', ') || 'none'}`);
    if (strict) { t.check(`${base}: nothing lies over a control`, mine.every((r) => !r.hit)); t.check(`${base}: every enabled control changes the drawn avatar`, mine.every((r) => r.disabled || (r.px as number) >= 12), mine.filter((r) => !r.disabled && (r.px as number) < 12).map((r) => r.name).join(', ')); t.check(`${base}: every slider shows its value and keeps it`, mine.every((r) => r.disabled || r.kept) && mine.every((r) => r.disabled || r.type !== 'range' || !!r.shown)); }
    // a real drag with the mouse: how often does the avatar change while the button is down?
    for (const key of ['face.width', 'eye.size', 'body-waist', 'body-shoulders']) {
      const tab = await js<string>(`(()=>{const c=document.querySelector('[data-controls~="${key}"]');if(c)c.click();return c?.dataset.group??''})()`); if (tab) await t.sleep(700);
      const box = await js<number[] | null>(`(()=>{const e=document.querySelector('input[data-key="${key}"]');if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();__st.n=0;__st.vals=[];const g=document.querySelector('#avatar');let last=__st.pic();__st.stop=false;(async()=>{while(!__st.stop){await new Promise(requestAnimationFrame);const p=__st.pic();if(__st.diff(p,last)>3){__st.n++;__st.vals.push(+e.value)}last=p}})();return[r.left,r.top+r.height/2,r.width]})()`);
      if (!box) { t.check(`${base}: ${key} is there to drag`, false); continue; }
      const ev = (type: 'mouseDown' | 'mouseMove' | 'mouseUp', x: number) => w.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(box[1]!), button: 'left', clickCount: 1, modifiers: type === 'mouseMove' ? ['leftbuttondown'] : [] } as Electron.MouseInputEvent);
      ev('mouseMove', box[0]! + box[2]! / 2); ev('mouseDown', box[0]! + box[2]! / 2); const t0 = Date.now();
      for (let i = 1; i <= 24; i++) { ev('mouseMove', box[0]! + box[2]! / 2 + i / 24 * box[2]! * 0.42); await t.sleep(40); }
      const during = await js<number>(`__st.n`), val = await js<number>(`+document.querySelector('input[data-key="${key}"]').value`), ms = Date.now() - t0;
      ev('mouseUp', box[0]! + box[2]! * 0.92); await t.sleep(500);
      const after = await js<number>(`(__st.stop=true,__st.n)`);
      console.log(`     ${base} drag ${key}: ${during} changes of the drawn avatar in ${ms} ms while held, ${after - during} after release, value ${val}`);
      if (strict) t.check(`${base}: ${key} follows the mouse while it is held`, during >= 5 && val > 0.5, `${during} changes, value ${val}`);
    }
    await js(`void [...document.querySelectorAll('.panel button')].find(b=>/Reset all adjustments|Reset appearance/.test(b.textContent))?.click()`); await t.sleep(600);
    await t.shot(w, `studio-${base}.png`);
  }
  writeFileSync(path.resolve('..', 'phase2-output', 'studio_controls.json'), JSON.stringify(rows, null, 1));
}
