import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { BrowserWindow } from 'electron';
import { emptyRecord, masculineRecord } from '../shared/avatarRecord';
import type { T } from './smokeFeatures';

/** Looking at a character closely, in the app's own renderer. KP_JOB: [{who, theme, clip, mood, look:[x,y], blink, t:[seconds], cam:[yaw,dist,up], record, bg, name, w, h}] */
export async function look(t: T, w: BrowserWindow) {
  const jobs = JSON.parse(process.env.KP_JOBF ? readFileSync(process.env.KP_JOBF, 'utf8') : '[]') as Record<string, unknown>[], dir = path.resolve('..', 'phase2-output', 'look'); mkdirSync(dir, { recursive: true });
  const js = <R,>(x: string) => t.js<R>(w, x); let cur = '';
  await js(`window.kannamma.saveProfile({companion:{voice:{enabled:false}},interruption:{quiet:{enabled:false}}})`);
  for (const j of jobs) {
    const rec = { ...(j.who === 'masculine' ? masculineRecord() : emptyRecord('feminine')), ...(j.who === 'kannamma' ? { provider: 'kannamma' } : {}), ...(j.record as object ?? {}) }, key = JSON.stringify(rec);
    if (key !== cur) {
      cur = key; await js(`delete document.querySelector('#world').dataset.who`); await js(`window.kannamma.saveAvatar(${key})`);
      for (const p of ['Reminders', 'Home']) { await js(`void [...document.querySelectorAll('nav button')].find(b=>b.textContent===${JSON.stringify(p)}).click()`); await t.sleep(400); }
      await t.until(() => js<boolean>(`document.querySelector('#world')?.dataset.who===${JSON.stringify(rec.provider)} && window.__world?.actor?.avatar.base===${JSON.stringify(rec.base)}`), 90000); await t.sleep(1500);
    }
    if (j.theme) { t.setTheme(j.theme as never); await t.sleep(1800); }
    const out = await js<string[]>(`(async()=>{const J=${JSON.stringify(j)},W=window.__world,D=W.actor.director,ch=D.ch;D.begin();W.controls.enabled=false;W.controls.minDistance=.05;W.controls.minPolarAngle=0;W.controls.maxPolarAngle=3;W.controls.maxAzimuthAngle=Infinity;W.controls.minAzimuthAngle=-Infinity;W.eager=true;
      if(!window.__du)window.__du=D.constructor.prototype.update;const real=W.actor.director.update;D.update=()=>{};const step=dt=>{D.ch.object3d.position.set(D.x,0,0);D.ch.setFacing(0);D.place.track.rotation.y=0;if(J.blink!==undefined&&ch.eyeLife){ch.eyeLife.nextBlink=1e9}ch.update(dt)};
      const sc=document.createElement('canvas'),outs=[];ch.setMood(J.mood||'neutral');ch.lookAt(J.look?{x:innerWidth*J.look[0],y:innerHeight*J.look[1]}:null);if(J.clip)void ch.play(J.clip,{fade:0});else void ch.play('idle',{fade:0});for(let i=0;i<40;i++)step(1/30);let time=0;
      const keep={p:W.camera.position.clone(),t:W.controls.target.clone(),f:W.camera.fov};W.setFraming(0);if(J.w)W.resize(J.w,J.h||J.w);
      for(const at of J.t||[0]){while(time<at){step(1/60);time+=1/60}for(const[k,y]of(J.cams||[J.cam||[0,.8,0]]).entries()){const h=ch.object3d.getObjectByName('mixamorigHead').getWorldPosition(keep.p.clone()),b=J.body?ch.object3d.getWorldPosition(keep.p.clone()):h;const c=J.body?{x:b.x,y:b.y+1.1,z:b.z}:{x:h.x,y:h.y+.1,z:h.z};const a=y[0]*Math.PI/180;W.camera.position.set(c.x+Math.sin(a)*y[1],c.y+(y[2]||0),c.z+Math.cos(a)*y[1]);W.controls.target.set(c.x,c.y,c.z);W.step(0);const s=W.canvas;sc.width=s.width;sc.height=s.height;const x=sc.getContext('2d');x.drawImage(s,0,0);outs.push(sc.toDataURL('image/png'))}}
      if(J.feet){const V0=W.camera.position;const run=(clip)=>{void ch.play(clip,{fade:0});const g=ch.actions.get(clip),dur=g.getClip().duration,n=80;const P={};let sway=[1e9,-1e9],roll=[1e9,-1e9],st=[];for(let i=0;i<=n;i++){ch.mixer.setTime(dur*i/n);ch.object3d.updateMatrixWorld(true);for(const s of['Left','Right']){const b=ch.object3d.getObjectByName('mixamorig'+s+'ToeBase').getWorldPosition(V0.clone());(P[s]??=[]).push([b.x,b.y,b.z])}const h=ch.object3d.getObjectByName('mixamorigHips'),hp=h.getWorldPosition(V0.clone());sway=[Math.min(sway[0],hp.x),Math.max(sway[1],hp.x)];const a=ch.object3d.getObjectByName('mixamorigLeftUpLeg').getWorldPosition(V0.clone()),b=ch.object3d.getObjectByName('mixamorigRightUpLeg').getWorldPosition(V0.clone());const r=Math.atan2(a.y-b.y,Math.hypot(a.x-b.x,a.z-b.z))*57.3;roll=[Math.min(roll[0],r),Math.max(roll[1],r)]}const sp=[],lat=[];for(const s of['Left','Right']){const lo=Math.min(...P[s].map(p=>p[1]));for(let i=1;i<=n;i++)if(P[s][i][1]<lo+.012&&P[s][i-1][1]<lo+.012){sp.push(-(P[s][i][2]-P[s][i-1][2])*n/dur);lat.push(Math.abs(P[s][i][0]-P[s][i-1][0])*n/dur)}}const md=a=>a.sort((x,y)=>x-y)[a.length>>1];return{clip,ground:+(md(sp)/1.26).toFixed(3),lateral:+(md(lat)/1.26).toFixed(3),swayMm:Math.round((sway[1]-sway[0])*1000/1.26),hipRollDeg:+(roll[1]-roll[0]).toFixed(1)}};outs.push(JSON.stringify(['walk','sadWalk'].map(run)))}
      if(J.info)outs.push(JSON.stringify(${j.info ?? 0}));D.update=real;if(Object.hasOwn(D,'update'))delete D.update;W.camera.position.copy(keep.p);W.controls.target.copy(keep.t);W.controls.enabled=true;return outs})()`);
    out.forEach((u, i) => { if (u.startsWith('data:')) writeFileSync(path.join(dir, `${j.name}${out.length > 1 ? '_' + i : ''}.png`), Buffer.from(u.split(',')[1]!, 'base64')); else console.log('     INFO', j.name, u); });
    t.check(`look ${j.name}`, out.length > 0, out.length);
  }
}

/** Hair and brows as the desktop really shows them: holes in the figure, shimmer under sub-pixel movement, brow cover, brow against skin. */
export async function surface(t: T, w: BrowserWindow, c: { companion: { win: BrowserWindow | null; hide(): void }; setCompanion(on: boolean): void }) {
  const dir = path.resolve('..', 'phase2-output', 'look'); mkdirSync(dir, { recursive: true });
  await t.js(w, `window.kannamma.saveProfile({companion:{voice:{enabled:false}},interruption:{quiet:{enabled:false}}})`);
  for (const who of (process.env.KP_WHO ?? 'kannamma').split(',')) {
    c.companion.hide(); await t.js(w, `window.kannamma.saveAvatar(${JSON.stringify({ ...(who === 'masculine' ? masculineRecord() : emptyRecord('feminine')), ...(who === 'kannamma' ? { provider: 'kannamma' } : {}) })})`); await t.sleep(1500);
    c.setCompanion(true); await t.until(() => !!c.companion.win, 5000); const d = c.companion.win!; await t.until(() => t.js<boolean>(d, `!!window.__desk && window.__desk.director.state==='resting'`), 90000);
    const r = await t.js<Record<string, unknown> & { png: string; face: string }>(d, `(async()=>{const K=window.__desk,S=K.stage,ch=K.ch,R=S.renderer,g=R.getContext();K.director.update=()=>{};S.stop();S.shadow.visible=false;const W=g.drawingBufferWidth,H=g.drawingBufferHeight,buf=()=>{R.render(S.scene,S.camera);const b=new Uint8Array(W*H*4);g.readPixels(0,0,W,H,g.RGBA,g.UNSIGNED_BYTE,b);return b};
      const o={};ch.eyeLife.nextBlink=1e9;const holes=b=>{let n=0,bad=0;for(let y=4;y<H-4;y++)for(let x=4;x<W-4;x++){const i=(y*W+x)*4+3;if(b[i]<40)continue;let inn=true;for(const[a,c]of[[3,0],[-3,0],[0,3],[0,-3],[2,2],[-2,-2],[2,-2],[-2,2]])if(b[((y+c)*W+x+a)*4+3]<40){inn=false;break}if(!inn)continue;n++;if(b[i]<250)bad++}return+(100*bad/n).toFixed(2)};
      for(const clip of['idle','walk','dance','jump','wave']){void ch.play(clip,{fade:0});let m=0;for(let k=0;k<8;k++){for(let i=0;i<6;i++)ch.update(1/30);m=Math.max(m,holes(buf()))}o['holes_'+clip]=m}
      void ch.play('idle',{fade:0});for(let i=0;i<60;i++)ch.update(1/30);
      const V=S.camera.position.clone();const head=()=>{const h=ch.object3d.getObjectByName('mixamorigHead').getWorldPosition(V.clone());const p=S.toScreen(h),k=W/innerWidth;return[p.x*k|0,H-(p.y*k|0)]};
      const[hx,hy]=head(),px=S.worldW/W;let last=null,sum=0,n=0;const x0=S.camera.position.x;for(let k=0;k<16;k++){S.camera.position.x=x0+px*0.23*k;const b=buf();if(last){for(let y=hy-40;y<hy+130;y++)for(let x=hx-70;x<hx+70;x++){const i=(y*W+x)*4;sum+=Math.abs(b[i]-last[i])+Math.abs(b[i+1]-last[i+1])+Math.abs(b[i+2]-last[i+2]);n+=3}}last=b}S.camera.position.x=x0;o.shimmer=+(sum/n).toFixed(3);
      const brow=[];ch.object3d.traverse(m=>{if(m.name==='K_Brows')brow.push(m)});if(brow[0]){const on=buf();brow[0].visible=false;const off=buf();brow[0].visible=true;let ink=0;for(let i=0;i<on.length;i+=4)ink+=Math.max(0,off[i]-on[i]);o.browInk=Math.round(ink/255*10)/10;
        const keep=S.camera.near;let worst=0;for(const m of['neutral','happy','sad','shocked','stern','encouraging']){ch.setMood(m);for(let i=0;i<40;i++)ch.update(1/30);const ink2=(()=>{const a=buf();brow[0].visible=false;const b=buf();brow[0].visible=true;let s=0;for(let i=0;i<a.length;i+=4)s+=Math.max(0,b[i]-a[i]);return s/255})();o['brow_'+m]=Math.round(ink2*10)/10}ch.setMood('neutral');
        S.camera.position.set(0,0,0);}
      S.layout();ch.setMood('neutral');for(let i=0;i<30;i++)ch.update(1/30);
      {const tile=(k)=>{const[x,y]=head(),c=S.camera;if(k>1)c.setViewOffset(W*k,H*k,x*k-W/2,(H-y)*k-H/2-30*k,W,H);const b=buf();c.clearViewOffset();return b};const ink=(k)=>{const a=tile(k);brow[0].visible=false;const b=tile(k);brow[0].visible=true;let s=0;for(let i=0;i<a.length;i+=4)s+=Math.max(0,b[i]-a[i]);return s/255/k/k};if(brow[0]){o.browNow=+ink(1).toFixed(1);o.browTrue=+ink(4).toFixed(1)}
      const eyes=[],lay=[];ch.object3d.traverse(m=>{if(m.name==='K_Eyes')eyes.push(m);if(m.name==='K_Eyes_layer')lay.push(m)});const pic=(n)=>{const c=document.createElement('canvas');const[x,y]=head();buf();c.width=c.height=360;const q=c.getContext('2d');q.imageSmoothingEnabled=false;q.drawImage(R.domElement,x-30,H-y-60,60,60,0,0,360,360);o['pic_'+n]=c.toDataURL()};
      const M=eyes[0].material,keep={e:S.scene.environmentIntensity,c:M.clearcoat,r:M.roughness,ma:M.map};pic('asis');lay[0].visible=false;pic('nolayer');lay[0].visible=true;S.scene.environmentIntensity=0;pic('noenv');S.scene.environmentIntensity=keep.e;
      o.eyemat=[M.type,M.roughness,M.metalness,M.clearcoat,M.clearcoatRoughness,M.specularIntensity,M.ior,M.transmission,M.emissiveIntensity,M.alphaTest,!!M.normalMap,!!M.roughnessMap,M.map.image&&M.map.image.width,M.map.minFilter,M.map.generateMipmaps,lay[0].material.opacity,lay[0].material.roughness,lay[0].material.clearcoat];
      M.map.minFilter=1006;M.map.needsUpdate=false;const gl=g;const P=R.properties.get(M.map);gl.bindTexture(gl.TEXTURE_2D,P.__webglTexture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);R.resetState();pic('nomip');
      {const c=S.camera,[x,y]=head();c.setViewOffset(W*5,H*5,x*5-W/2,(H-y)*5-H/2-30*5,W,H);buf();const cv=document.createElement('canvas');cv.width=cv.height=360;cv.getContext('2d').drawImage(R.domElement,W/2-150,H/2-150,300,300,0,0,360,360);o.pic_zoom=cv.toDataURL();c.clearViewOffset()}}
      o.near=S.camera.near;S.layout();ch.setMood('neutral');for(let i=0;i<30;i++)ch.update(1/30);buf();o.png=R.domElement.toDataURL('image/png');
      return o})()`);
    const { png, ...all } = r, o = Object.fromEntries(Object.entries(all).filter(([k]) => !k.startsWith('pic_'))); for (const [k, v] of Object.entries(all)) if (k.startsWith('pic_')) writeFileSync(path.join(dir, `e_${who}_${k.slice(4)}.png`), Buffer.from((v as string).split(',')[1]!, 'base64')); writeFileSync(path.join(dir, `desk_${who}.png`), Buffer.from(png.split(',')[1]!, 'base64')); console.log('     SURFACE', who, JSON.stringify(o));
    const holes = Object.entries(o).filter(([k]) => k.startsWith('holes')).map(([, v]) => v as number); t.check(`${who}: no unintended transparency on the desktop`, Math.max(...holes) < 0.5, holes.join(' '));
  }
}

/** Photograph to companion, in the running app, with several faces. These are synthetic or drawn people; real photographs are in test_photos/ if there are any. */
export async function photo(t: T, w: BrowserWindow) {
  const fs = await import('node:fs'), dir = path.resolve('..', 'phase2-output', 'look'), list = JSON.parse(process.env.KP_PHOTOS ?? '[]') as { f: string; base: string; expect: string }[], got: { n: string; w: Record<string, number>; skin: string; hair: unknown }[] = [];
  for (const [i, p] of list.entries()) {
    const b64 = fs.readFileSync(p.f).toString('base64'), n = path.basename(p.f, path.extname(p.f)) + '_' + p.base;
    const r = await t.js<{ ok: boolean; error?: string; person?: { identity: { weights: Record<string, number>; residual: number[] | null }; materials: Record<string, number[]>; hair: Record<string, unknown> }; warnings?: string[] }>(w, `window.kannamma.analysePhoto(Uint8Array.from(atob('${b64}'),c=>c.charCodeAt(0)),'${p.base}')`);
    console.log('     PHOTO', n, r.ok, r.error ?? '', JSON.stringify((r as { warnings?: unknown }).warnings ?? (r as { report?: unknown }).report ?? '').slice(0, 200));
    t.check(`photo ${n}: ${p.expect}`, p.expect === 'refused' ? !r.ok && !!r.error : r.ok, r.error ?? '');
    if (!r.ok || !r.person) continue;
    got.push({ n, w: r.person.identity.weights, skin: JSON.stringify(r.person.materials.skin), hair: r.person.hair.style });
    const h = r.person.hair as Record<string, unknown>, rec = { ...emptyRecord(p.base as 'feminine'), identity: r.person.identity, materials: r.person.materials, hair: h.style ? { style: h.style, root: h.root, color: h.color, highlight: h.highlight, highlightAmount: h.highlightAmount, ...(h.fine as object) } : {} };
    await t.js(w, `window.kannamma.saveAvatar(${JSON.stringify(rec)})`);
    fs.writeFileSync(path.join(dir, `rec_${i}.json`), JSON.stringify({ ...rec, n, f: p.f }));
  }
  for (let a = 0; a < got.length; a++) for (let b = a + 1; b < got.length; b++) { const A = got[a]!, B = got[b]!, k = new Set([...Object.keys(A.w), ...Object.keys(B.w)]), far = [...k].filter((x) => Math.abs((A.w[x] ?? 0) - (B.w[x] ?? 0)) > 0.15); const rms = Math.sqrt([...k].reduce((q, x) => q + ((A.w[x] ?? 0) - (B.w[x] ?? 0)) ** 2, 0) / k.size); console.log('     DIST', A.n, B.n, rms.toFixed(3)); if (A.n.slice(0, 3) === B.n.slice(0, 3)) { t.check(`${A.n} and ${B.n}: the same person stays the same`, rms < 0.2, rms.toFixed(3)); continue; } t.check(`${A.n} and ${B.n} differ in the shape of the face, not only in colour`, far.length >= 6, `${far.length} features: ${far.slice(0, 8).join(', ')}; hair ${A.hair}/${B.hair}`); }
}

/** Movement on the real desktop window: the same frames with and without the surface fixes, and at a higher resolution. */
export async function motion(t: T, w: BrowserWindow, c: { companion: { win: BrowserWindow | null; hide(): void }; setCompanion(on: boolean): void }) {
  const dir = path.resolve('..', 'phase2-output', 'look'); mkdirSync(dir, { recursive: true });
  await t.js(w, `window.kannamma.saveProfile({companion:{voice:{enabled:false}},interruption:{quiet:{enabled:false}}})`);
  for (const who of (process.env.KP_WHO ?? 'kannamma').split(',')) {
    c.companion.hide(); await t.js(w, `window.kannamma.saveAvatar(${JSON.stringify(who === 'masculine' ? masculineRecord() : { ...emptyRecord('feminine'), ...(who === 'kannamma' ? { provider: 'kannamma' } : {}) })})`); await t.sleep(1500);
    c.setCompanion(true); await t.until(() => !!c.companion.win, 5000); const d = c.companion.win!; await t.until(() => t.js<boolean>(d, `!!window.__desk && window.__desk.director.state==='resting'`), 90000);
    const r = await t.js<{ info: Record<string, unknown>; pics: Record<string, string> }>(d, `(async()=>{const K=window.__desk,S=K.stage,ch=K.ch,R=S.renderer,g=R.getContext(),info={},pics={};K.director.update=()=>{};S.stop();S.shadow.visible=false;const seal=S.scene.getObjectByName('seal');const M=[],B=[];ch.object3d.traverse(o=>{if(o.name==='K_Brows')B.push(o);for(const m of [o.material].flat())if(m&&m.userData.plain)M.push(m)});const K0=M.map(m=>[m.onBeforeCompile,m.customProgramCacheKey,m.polygonOffset]);
      const set=on=>{M.forEach((m,i)=>{const pk='plain'+K0[i][1].call(m);m.onBeforeCompile=on?K0[i][0]:m.userData.plain;m.customProgramCacheKey=on?K0[i][1]:()=>pk;m.polygonOffset=on?K0[i][2]:false;m.needsUpdate=true});if(seal)seal.visible=on;S.camera.near=on?K0.near:.1;S.camera.far=on?K0.far:100;S.camera.updateProjectionMatrix()};K0.near=S.camera.near;K0.far=S.camera.far;
      const head=()=>{const h=ch.object3d.getObjectByName('mixamorigHead').getWorldPosition(S.camera.position.clone()),p=S.toScreen(h),k=R.domElement.width/innerWidth;return[p.x*k|0,p.y*k|0,k]};
      const crop=(q,w,h,up)=>{const c=document.createElement('canvas');c.width=w*q;c.height=h*q;const[x,y,k]=head(),X=c.getContext('2d');X.fillStyle='#5f6472';X.fillRect(0,0,c.width,c.height);X.imageSmoothingEnabled=true;X.drawImage(R.domElement,x-w*k/2,y-up*k,w*k,h*k,0,0,w*q,h*q);return c.toDataURL()};
      const ink=()=>{const[x,y]=head(),H=R.domElement.height,n=90,a=new Uint8Array(n*n*4),b=new Uint8Array(n*n*4);R.render(S.scene,S.camera);g.readPixels(x-n/2,H-y-20,n,n,g.RGBA,g.UNSIGNED_BYTE,a);B[0].visible=false;R.render(S.scene,S.camera);g.readPixels(x-n/2,H-y-20,n,n,g.RGBA,g.UNSIGNED_BYTE,b);B[0].visible=true;let s=0;for(let i=0;i<a.length;i+=4)s+=Math.max(0,b[i]-a[i]);return s/255};
      const shimmer=()=>{let last=null,sum=0,n=0;const x0=S.camera.position.x,px=S.worldW/R.domElement.width,H=R.domElement.height;for(let k=0;k<16;k++){S.camera.position.x=x0+px*.23*k*(R.domElement.width/innerWidth);R.render(S.scene,S.camera);const[x,y,q]=head(),w=140*q|0,h=170*q|0,b=new Uint8Array(w*h*4);g.readPixels(x-w/2|0,H-y-(40*q|0)-h/2|0,w,h,g.RGBA,g.UNSIGNED_BYTE,b);if(last)for(let i=0;i<b.length;i+=4){sum+=Math.abs(b[i]-last[i])+Math.abs(b[i+1]-last[i+1])+Math.abs(b[i+2]-last[i+2]);n+=3}last=b}S.camera.position.x=x0;return+(sum/n).toFixed(3)};
      for(const on of[false,true]){set(on);const k=on?'after':'before';for(const clip of['idle','walk','dance','talk']){void ch.play(clip,{fade:0});for(let i=0;i<30;i++)ch.update(1/30);const v=[];for(let i=0;i<24;i++){ch.update(1/30);v.push(ink())}const m=v.reduce((a,b)=>a+b)/v.length,jump=v.slice(1).map((x,i)=>Math.abs(x-v[i])).reduce((a,b)=>a+b)/23;info[k+'_brow_'+clip]=[+m.toFixed(1),+(100*jump/m).toFixed(0)+'%']}
        for(const[clip,yaw]of[['walk',1.2],['dance',0]]){void ch.play(clip,{fade:0});ch.setFacing(yaw);for(let i=0;i<40;i++)ch.update(1/30);for(let f=0;f<5;f++){for(let i=0;i<7;i++)ch.update(1/30);ch.setFacing(yaw);ch.object3d.updateMatrixWorld(true);R.render(S.scene,S.camera);pics[k+'_'+clip+'_'+f]=crop(3,130,130,55)}ch.setFacing(0)}
        void ch.play('idle',{fade:0});for(let i=0;i<40;i++)ch.update(1/30);info[k+'_shimmer']=shimmer()}
      for(const p of[1.5,2]){R.setPixelRatio(p);S.layout();info['shimmer_x'+p]=shimmer();const t0=performance.now();for(let i=0;i<20;i++){R.render(S.scene,S.camera);g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,new Uint8Array(4))}info['ms_x'+p]=+((performance.now()-t0)/20).toFixed(1)}
      return{info,pics}})()`);
    console.log('     MOTION', who, JSON.stringify(r.info), JSON.stringify((await import('./smokeFeatures')).tree()));
    for (const [k, v] of Object.entries(r.pics)) writeFileSync(path.join(dir, `mo_${who}_${k}.png`), Buffer.from(v.split(',')[1]!, 'base64'));
    t.check(`${who}: motion frames`, Object.keys(r.pics).length === 20, '');
  }
}

/** What the user made stays what the user made: in every world, in every outfit, and after a restart. */
export async function custom(t: T, w0: BrowserWindow, c: { relaunch?: () => Promise<BrowserWindow> }) {
  let w = w0; const js = <R,>(x: string) => t.js<R>(w, x), X = 'window.__world.actor.avatar';
  const ready = (p: string, b: string) => t.until(() => js<boolean>(`document.querySelector('#world')?.dataset.who==='${p}' && ${X.replace('.actor.', '.actor?.')}?.base==='${b}'`), 90000);
  const look = () => js<{ print: string; sha?: string; iris: number[] | null; hair: string | null; outfit: string[]; move: string | null; locks: number }>(`(()=>{const a=${X},p=a.person;return{print:a.fingerprint(),sha:a.sha256,iris:p?p.materials.spec.iris:null,hair:p?p.hairSpec.style:null,outfit:p?[...p.worn.entries()].map(([k,v])=>k+':'+v.item.id).sort():[],move:a.movement??null,locks:p?p.hair.stats.locks:0}})()`);
  await js(`window.kannamma.saveProfile({companion:{name:'Asha',voice:{enabled:false,gender:'feminine',voiceId:'kokoro:bf_emma'},personality:'playful'},interruption:{quiet:{enabled:false}}})`);
  await js(`window.kannamma.savePrefs('wardrobe',{version:2,favourites:[],dressForTheme:false,byTheme:{}})`);      // with the automatic outfits off, nothing at all may change with the world
  const made: [string, Record<string, unknown>][] = [['Kannamma', { ...emptyRecord('feminine'), provider: 'kannamma' }],
    ['feminine', { ...emptyRecord('feminine'), identity: { weights: { 'face.width': 0.5, 'eye.size': 0.5, 'nose.width': -0.4, 'jaw.width': 0.3 }, residual: null }, materials: { iris: [0.02, 0.12, 0.05] }, hair: { style: 'long-curly' }, body: { waist: 0.3 }, outfit: { full: { id: 'noir-dress' }, footwear: { id: 'noir-shoes' } } }],
    ['masculine', { ...masculineRecord(), materials: { ...masculineRecord().materials, iris: [0.03, 0.07, 0.16] }, hair: { style: 'quiff' }, outfit: { top: { id: 'bloom-shirt' }, outer: { id: 'rebel-jacket' }, bottom: { id: 'rebel-cargo' }, footwear: { id: 'rebel-boots' } }, movement: 'masculine' }]];
  for (const [n, r] of made) {
    await js(`document.querySelector('#world') && delete document.querySelector('#world').dataset.who`); await js(`window.kannamma.saveAvatar(${JSON.stringify(r)})`);
    for (const p of ['Reminders', 'Home']) { await js(`void [...document.querySelectorAll('nav button')].find(b=>b.textContent==='${p}').click()`); await t.sleep(400); }
    await ready(r.provider as string, r.base as string); await t.sleep(1500); const a = await look();
    if (n !== 'Kannamma') { const m = r as { materials: { iris: number[] }; hair: { style: string }; outfit: object }; t.check(`${n}: the chosen eyes, hair and clothes are really worn`, JSON.stringify(a.iris) === JSON.stringify(m.materials.iris) && a.hair === m.hair.style && a.locks > 50 && Object.keys(m.outfit).length === a.outfit.length, JSON.stringify(a)); }
    for (const th of ['rebel', 'noir', 'muse', 'bloom', 'dream'] as const) { t.setTheme(th); await t.until(() => js<boolean>(`document.querySelector('#world').dataset.scene==='${th}'`), 20000); await t.sleep(700); const b = await look(), f0 = await js<number>(`+document.querySelector('#world').dataset.frames`); await t.sleep(500); t.check(`${n} in ${th}: same face, eyes, hair and clothes, and alive`, JSON.stringify(a) === JSON.stringify(b) && (await js<number>(`+document.querySelector('#world').dataset.frames`)) > f0, JSON.stringify(b).slice(0, 160)); }
    w = await c.relaunch!(); await ready(r.provider as string, r.base as string); await t.sleep(1500); const z = await look();
    t.check(`${n}: after a restart everything is as it was`, JSON.stringify(a) === JSON.stringify(z) && await js<boolean>(`document.querySelector('#world').dataset.scene==='dream'`), JSON.stringify(z).slice(0, 200));
    t.check(`${n}: name, voice and personality too`, await js<boolean>(`window.kannamma.getState().then(s=>s.profile.companion.name==='Asha'&&s.profile.companion.voice.voiceId==='kokoro:bf_emma'&&s.profile.companion.personality==='playful')`));
  }
  // one garment at a time, on the mesh
  const meshes = () => js<string[]>(`(()=>{const o=[];${X}.object3d.traverse(m=>{if(m.isMesh&&m.visible&&/^G_/.test(m.name))o.push(m.name)});return o.sort()})()`);
  for (const [slot, id] of [['top', 'noir-shirt'], ['bottom', 'muse-trousers'], ['outer', 'dream-sweater'], ['footwear', 'bloom-sneakers'], ['wrist', 'noir-watch']] as const) { const b = await meshes(); await js(`(async()=>{const p=${X}.person,o=Object.fromEntries([...p.worn.entries()].map(([k,v])=>[k,{id:v.item.id}]));o['${slot}']={id:'${id}'};await p.setOutfit(o)})()`); const a = await meshes(), gone = b.filter((x) => !a.includes(x)), come = a.filter((x) => !b.includes(x)); t.check(`changing only the ${slot} changes only the ${slot}`, come.length === 1 && come[0] === `G_${id}` && gone.length <= 1, `${gone} -> ${come}`); }
}
