import type { Heard } from '../shared/ipc';

/** Push to talk. The microphone is open only between start() and stop(). What is heard is recognised while the user is still speaking, stays in memory and is dropped. */
export class Recorder {
  private stream: MediaStream | null = null; private ac: AudioContext | null = null; private node: ScriptProcessorNode | null = null; private parts: Int16Array[] = []; private live = false;
  get active() { return !!this.stream; }
  /** `live`: the recogniser listens along, so finish() is quick. */
  async start(level?: (v: number) => void, live = false): Promise<void> {
    if (live) window.kannamma.speechStart();
    try { this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 }, video: false }); } catch (e) { if (live) window.kannamma.speechCancel(); throw e; }
    this.parts = []; this.live = live;
    const ac = this.ac = new AudioContext({ sampleRate: 16000 }), src = ac.createMediaStreamSource(this.stream), node = this.node = ac.createScriptProcessor(2048, 1, 1), mute = ac.createGain(); mute.gain.value = 0;
    node.onaudioprocess = (e) => {
      const x = e.inputBuffer.getChannelData(0), out = new Int16Array(x.length); let s = 0;
      for (let i = 0; i < x.length; i++) { out[i] = Math.max(-1, Math.min(1, x[i]!)) * 32767; s += x[i]! ** 2; }
      this.parts.push(out); if (this.live) window.kannamma.speechFeed(new Uint8Array(out.buffer)); level?.(Math.min(1, Math.sqrt(s / x.length) * 6));
    };
    src.connect(node); node.connect(mute); mute.connect(ac.destination);
  }
  /** -> 16 kHz mono 16-bit samples */
  async stop(): Promise<Uint8Array> {
    await new Promise((r) => setTimeout(r, 130));      // the last block is still on its way
    const n = this.parts.reduce((a, p) => a + p.length, 0), out = new Int16Array(n); let i = 0;
    for (const p of this.parts) { out.set(p, i); i += p.length; }
    this.close();
    return new Uint8Array(out.buffer);
  }
  /** Ends the recording and returns what was understood. */
  async finish(): Promise<Heard> {
    const pcm = await this.stop();
    if (pcm.length <= 6400) { window.kannamma.speechCancel(); return { ok: false, error: 'I did not hear anything.' }; }
    return window.kannamma.speechEnd();
  }
  private close() { this.stream?.getTracks().forEach((t) => t.stop()); this.node?.disconnect(); if (this.node) this.node.onaudioprocess = null; void this.ac?.close().catch(() => undefined); this.stream = null; this.ac = null; this.node = null; this.parts = []; }
  cancel() { if (this.live && this.stream) window.kannamma.speechCancel(); this.close(); }
}
