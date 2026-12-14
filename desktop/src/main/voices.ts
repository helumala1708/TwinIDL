import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pieces, type Gender, type Said, type VoiceInfo } from '../shared/voice';

const NATURAL: Record<string, [string, Gender, string]> = {      // genders measured on their audio: backend/tests/test_voice.py
  af_heart: ['Heart', 'feminine', 'American'], af_bella: ['Bella', 'feminine', 'American'], af_sarah: ['Sarah', 'feminine', 'American'], bf_emma: ['Emma', 'feminine', 'British'], bf_isabella: ['Isabella', 'feminine', 'British'],
  am_michael: ['Michael', 'masculine', 'American'], am_fenrir: ['Fenrir', 'masculine', 'American'], am_puck: ['Puck', 'masculine', 'American'], bm_george: ['George', 'masculine', 'British'], bm_fable: ['Fable', 'masculine', 'British'],
};
const RT = "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $null=[Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]; ";
const LIST = RT + "@([Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | % { @{id=$_.Id;name=$_.DisplayName;gender=\"$($_.Gender)\";lang=$_.Language} }) | ConvertTo-Json -Compress";
// the request comes through standard input as data and is never part of the command
const SAY = RT + "Add-Type -AssemblyName System.Runtime.WindowsRuntime; $in=New-Object IO.StreamReader([Console]::OpenStandardInput(),[Text.Encoding]::UTF8); $q=$in.ReadToEnd()|ConvertFrom-Json; $v=[Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices|?{$_.Id -eq $q.id}|Select -First 1; if(-not $v){exit 3}; $s=New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer; $s.Voice=$v; if($s.Voice.Id -ne $q.id){exit 4}; $s.Options.SpeakingRate=$q.rate; $m=[WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'}|Select -First 1; $t=$m.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream]).Invoke($null,@($s.SynthesizeTextToStreamAsync($q.text))); $t.Wait(); $r=[IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($t.Result); $o=New-Object IO.MemoryStream; $r.CopyTo($o); [Console]::Out.Write((@{id=$s.Voice.Id;wav=[Convert]::ToBase64String($o.ToArray())}|ConvertTo-Json -Compress))";
function ps(script: string, input = ''): Promise<string> {
  return new Promise((res, rej) => {
    const exe = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const p = spawn(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let out = ''; const t = setTimeout(() => p.kill(), 20000);      // only the process started here
    p.stdout!.setEncoding('utf8').on('data', (d: string) => { out += d; });
    p.stdin!.on('error', () => undefined); p.on('error', rej);
    p.on('close', (c) => { clearTimeout(t); if (c === 0) res(out); else rej(new Error(`voice ${c}`)); });
    p.stdin!.end(input);
  });
}
const EMO = /^[a-z]{3,10}(?:\/[a-z_]{0,14}(?:\/[01](?:\.\d{1,2})?)?)?$/;
/** Every voice the companion can use, and their sound. A request names one exact voice and gets that voice or an error; nothing here ever picks another. */
export class Voices {
  private p: ChildProcess | null = null; private n = 0; private wait = new Map<number, (r: Said) => void>(); private cache = new Map<string, Said>(); private known: Promise<VoiceInfo[]> | null = null;
  missing = new Set<string>();      // tests make voices disappear here
  /** `keep`: how long the engine stays ready after the last word. `store`: where the fixed phrases are kept. */
  constructor(private root: string, private o: { keep: number; store: string | null; active?(): boolean } = { keep: 45, store: null }) { setInterval(() => { if (this.p && !this.wait.size && Date.now() - this.last > 60000 && os.freemem() < 380 * 1048576) this.stop(); }, 20000).unref(); }
  private last = 0; private filling = false; private low = new Set<number>();
  get busy() { return this.wait.size > 0; }
  get pid() { return this.p?.pid ?? null; }
  async list() { const l = await (this.known ??= this.find()); return l.filter((v) => !this.missing.has(v.id)); }
  private async find(): Promise<VoiceInfo[]> {
    const dir = path.join(this.root, 'models', 'kokoro'), out: VoiceInfo[] = [];
    if (existsSync(path.join(dir, 'model_quantized.onnx')) && existsSync(path.join(dir, 'voices'))) for (const f of readdirSync(path.join(dir, 'voices'))) { const k = f.replace('.bin', ''), v = NATURAL[k]; if (v) out.push({ id: `kokoro:${k}`, name: v[0], gender: v[1], lang: k[0] === 'b' ? 'en-GB' : 'en-US', accent: v[2], natural: true }); }
    try {
      const j = JSON.parse(await ps(LIST)) as { id: string; name: string; gender: string; lang: string }[] | { id: string; name: string; gender: string; lang: string };
      for (const w of [j].flat()) if (w.gender === 'Female' || w.gender === 'Male') out.push({ id: `windows:${w.id}`, name: w.name, gender: w.gender === 'Female' ? 'feminine' : 'masculine', lang: w.lang, accent: new Intl.DisplayNames(['en'], { type: 'language' }).of(w.lang) ?? w.lang, natural: false });
    } catch { this.known = null; }      // asked again next time
    return out;
  }
  /** The engine is started and has spoken once, inaudibly, before it is needed, if there is memory for it. Then the fixed phrases are made, one at a time. */
  async warm(id: string, rate: number, fixed: string[], personal: string[]) {
    this.fixed = new Set(fixed.flatMap(pieces));
    if (!id.startsWith('kokoro:') || !(await this.list()).some((v) => v.id === id)) return false;
    if (!this.p) { if (os.freemem() < 700 * 1048576) return false; this.start(); this.p!.stdin!.write(JSON.stringify({ warm: id.slice(7) }) + '\n'); }
    this.last = Date.now();
    if (!this.filling && this.o.store) { this.filling = true; void this.fill(id, rate, personal.flatMap(pieces), 'happy//0.65').then(() => this.fill(id, rate, [...this.fixed])).finally(() => { this.filling = false; }); }
    return true;
  }
  private fixed = new Set<string>();
  private async fill(id: string, rate: number, list: string[], emo = '') {
    for (const t of new Set(list)) { const tail = /[.!?]$/.test(t) ? 0.14 : 0.05; if (this.cache.has(`${id}|${rate}|${tail}${emo && '|' + emo}|${t}`) || this.kept(t, id, rate, tail, emo)) continue; await new Promise((r) => setTimeout(r, 700)); while (this.busy) await new Promise((r) => setTimeout(r, 1500)); if (!this.p || this.o.active?.() === false || os.freemem() < 420 * 1048576) return; await this.say(t, id, rate, tail, true, emo); }
  }
  private file(t: string, id: string, rate: number, tail: number, emo = '') { return this.o.store && this.fixed.has(t) ? path.join(this.o.store, createHash('sha256').update(`${id}|${rate}|${tail}${emo && '|' + emo}|${t}`).digest('hex').slice(0, 24) + '.pcm') : null; }
  private kept(t: string, id: string, rate: number, tail: number, emo = ''): Said | null { const f = this.file(t, id, rate, tail, emo); try { return f && existsSync(f) ? { ok: true, id, rate: 24000, pcm: new Uint8Array(readFileSync(f)) } : null; } catch { return null; } }
  /** Everything that was asked for and is not yet made is dropped, except what is prepared in the background. */
  cancel() { const top = this.n; this.p?.stdin?.write(JSON.stringify({ cancel: top }) + '\n'); for (const [n, f] of [...this.wait]) if (!this.low.has(n) && n <= top) { this.wait.delete(n); f({ ok: false, error: 'Stopped.' }); } }
  async say(text: string, id: string, rate: number, tail = 0.14, low = false, emo = ''): Promise<Said> {
    if (!id.startsWith('kokoro:') || !EMO.test(emo)) emo = '';      // Windows voices have no such thing; anything unknown is the plain voice
    if (!(await this.list()).some((v) => v.id === id)) return { ok: false, error: 'That voice is not available.' };
    rate = Math.min(1.6, Math.max(0.5, rate));
    const key = `${id}|${rate}|${tail}${emo && '|' + emo}|${text}`, hit = this.cache.get(key) ?? this.kept(text, id, rate, tail, emo);
    if (hit) return hit;
    const soon = this.making.get(key); if (soon) { const r = await soon; if (r.ok) return r; }
    const job = this.make(text, id, rate, tail, low, emo); this.making.set(key, job);
    const r = await job.finally(() => { if (this.making.get(key) === job) this.making.delete(key); });
    if (r.ok) { this.cache.set(key, r); if (this.cache.size > 90) this.cache.delete(this.cache.keys().next().value!); const f = this.file(text, id, rate, tail, emo); if (f) try { mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, r.pcm); } catch { /* it is only a convenience */ } }
    return r;
  }
  private making = new Map<string, Promise<Said>>();
  private async make(text: string, id: string, rate: number, tail: number, low: boolean, emo: string): Promise<Said> {
    return id.startsWith('kokoro:') ? this.kokoro(text, id, rate, tail, low, emo) : this.windows(text, id, rate);
  }
  private async windows(text: string, id: string, rate: number): Promise<Said> {
    try {
      const j = JSON.parse(await ps(SAY, JSON.stringify({ id: id.slice(8), text, rate }))) as { id: string; wav: string };
      if (`windows:${j.id}` !== id) return { ok: false, error: 'Windows used another voice, so nothing was played.' };
      const w = Buffer.from(j.wav, 'base64'); let o = 12;
      while (o < w.length - 8 && w.toString('latin1', o, o + 4) !== 'data') o += 8 + w.readUInt32LE(o + 4);
      return { ok: true, id, rate: w.readUInt32LE(24), pcm: new Uint8Array(w.subarray(o + 8)) };
    } catch { return { ok: false, error: 'That Windows voice could not speak.' }; }
  }
  private start() {
    const py = path.join(this.root, '.venv', 'Scripts', 'python.exe');
    if (!existsSync(py)) return false;
    if (!this.p) {
      const p = spawn(py, ['-B', path.join(this.root, 'backend', 'voice.py'), String(this.o.keep)], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      this.p = p; let buf = '';
      p.stdout!.setEncoding('utf8').on('data', (d: string) => {
        buf += d;
        for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
          const l = buf.slice(0, i); buf = buf.slice(i + 1);
          if (!l.startsWith('@@')) continue;
          const j = JSON.parse(l.slice(2)) as { id: number; ok: boolean; voice?: string; pcm?: string }, f = this.wait.get(j.id); this.wait.delete(j.id); this.low.delete(j.id); this.last = Date.now();
          f?.(j.ok && j.pcm !== undefined ? { ok: true, id: `kokoro:${j.voice}`, rate: 24000, pcm: new Uint8Array(Buffer.from(j.pcm, 'base64')) } : { ok: false, error: 'That voice could not speak.' });
        }
      });
      const gone = () => { if (this.p !== p) return; this.p = null; for (const f of this.wait.values()) f({ ok: false, error: 'The voice stopped unexpectedly.' }); this.wait.clear(); };
      p.stdin!.on('error', () => undefined); p.on('exit', gone); p.on('error', gone);
    }
    return true;
  }
  private kokoro(text: string, id: string, rate: number, tail: number, low: boolean, emo: string): Promise<Said> {
    if (!this.start()) return Promise.resolve({ ok: false, error: 'The natural voices are not installed (see docs/INSTALL.md).' });
    this.last = Date.now();
    return new Promise((res) => {
      const n = ++this.n; if (low) this.low.add(n); const t = setTimeout(() => { this.wait.delete(n); res({ ok: false, error: 'The voice took too long.' }); }, 30000);
      this.wait.set(n, (r) => { clearTimeout(t); res(r.ok && r.id !== id ? { ok: false, error: 'Another voice answered, so nothing was played.' } : r); });
      this.p!.stdin!.write(JSON.stringify({ id: n, text, voice: id.slice(7), rate, tail, low, emo }) + '\n');
    });
  }
  stop() { const p = this.p; if (!p) return; this.p = null; for (const f of this.wait.values()) f({ ok: false, error: 'Stopped.' }); this.wait.clear(); p.stdin?.end(); }
}
