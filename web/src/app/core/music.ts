import { Injectable, signal } from '@angular/core';

/**
 * Chill background music, generated live with the Web Audio API — no audio files, no licensing.
 * A slow lo-fi loop: jazzy 7th chords on soft electric-piano voices, a lazy swung beat and vinyl crackle,
 * all through a low-pass filter. Scheduled with a look-ahead clock so timing stays tight.
 */
@Injectable({ providedIn: 'root' })
export class Music {
  readonly playing = signal(false);
  private ctx?: AudioContext;
  private master?: GainNode;
  private bus?: BiquadFilterNode;
  private noise?: AudioBuffer;
  private timer?: number;
  private step = 0;
  private nextTime = 0;
  private crackle?: AudioBufferSourceNode;

  private readonly bpm = 72;
  // ii–V–I–vi in F, voiced as 7ths/9ths (MIDI notes)
  private readonly chords = [
    [55, 58, 62, 65, 69], // Gm9
    [48, 52, 55, 58, 62], // C9
    [53, 57, 60, 64, 67], // Fmaj9
    [50, 53, 57, 60, 64], // Dm9
  ];
  private readonly melody = [72, 74, 77, 76, 74, 72, 69, 72, 74, 0, 77, 79, 77, 74, 72, 0];

  async toggle() {
    if (this.playing()) this.stop();
    else await this.start();
  }

  async start() {
    if (this.playing()) return;
    if (!this.ctx) this.build();
    await this.ctx!.resume();
    this.master!.gain.cancelScheduledValues(this.ctx!.currentTime);
    this.master!.gain.setTargetAtTime(0.32, this.ctx!.currentTime, 0.8);
    this.step = 0;
    this.nextTime = this.ctx!.currentTime + 0.1;
    this.startCrackle();
    this.timer = window.setInterval(() => this.schedule(), 50);
    this.playing.set(true);
  }

  stop() {
    if (!this.ctx || !this.playing()) return;
    this.master!.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
    window.clearInterval(this.timer);
    const c = this.crackle;
    setTimeout(() => {
      try {
        c?.stop();
      } catch {}
    }, 1500);
    this.playing.set(false);
  }

  private build() {
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.bus = ctx.createBiquadFilter();
    this.bus.type = 'lowpass';
    this.bus.frequency.value = 2400;
    this.bus.Q.value = 0.5;
    // gentle wobble on the filter, like a worn tape
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.08;
    lfoGain.gain.value = 500;
    lfo.connect(lfoGain).connect(this.bus.frequency);
    lfo.start();
    this.bus.connect(this.master).connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  private hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

  private schedule() {
    const ctx = this.ctx!;
    const sixteenth = 60 / this.bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.2) {
      const s = this.step % 64; // 4 bars of 16ths
      const swing = s % 2 === 1 ? sixteenth * 0.18 : 0;
      const t = this.nextTime + swing;
      const bar = Math.floor(s / 16);
      if (s % 16 === 0) this.chord(this.chords[bar], t, sixteenth * 16);
      if (s % 16 === 8) this.chord(this.chords[bar].slice(1, 4), t, sixteenth * 6, 0.5);
      if (s % 4 === 2 && Math.random() < 0.55) {
        const n = this.melody[(this.step / 4) % this.melody.length | 0];
        if (n) this.note(n, t, sixteenth * 3, 0.05, 'sine');
      }
      if (s % 16 === 0 || s % 16 === 10) this.kick(t);
      if (s % 8 === 4) this.snare(t);
      if (s % 2 === 0) this.hat(t, s % 4 === 0 ? 0.035 : 0.02);
      this.nextTime += sixteenth;
      this.step++;
    }
  }

  private chord(notes: number[], t: number, dur: number, vel = 1) {
    for (const n of notes) this.note(n, t + Math.random() * 0.02, dur, 0.035 * vel, 'triangle');
  }

  private note(m: number, t: number, dur: number, vol: number, type: OscillatorType) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o2.type = 'sine';
    o.frequency.value = this.hz(m);
    o2.frequency.value = this.hz(m) * 2.001; // soft bell partial, slightly detuned
    const g2 = ctx.createGain();
    g2.gain.value = 0.15;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.03);
    g.gain.exponentialRampToValueAtTime(vol * 0.4, t + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    o2.connect(g2).connect(g);
    g.connect(this.bus!);
    o.start(t);
    o2.start(t);
    o.stop(t + dur + 0.05);
    o2.stop(t + dur + 0.05);
  }

  private kick(t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g).connect(this.bus!);
    o.start(t);
    o.stop(t + 0.4);
  }

  private noiseHit(t: number, dur: number, vol: number, type: BiquadFilterType, freq: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise!;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.bus!);
    src.start(t, Math.random());
    src.stop(t + dur + 0.02);
  }

  private snare = (t: number) => this.noiseHit(t, 0.22, 0.12, 'bandpass', 1800);
  private hat = (t: number, v: number) => this.noiseHit(t, 0.05, v, 'highpass', 7000);

  private startCrackle() {
    const ctx = this.ctx!;
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() < 0.0008 ? (Math.random() * 2 - 1) * 0.6 : (Math.random() * 2 - 1) * 0.006;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = 0.5;
    src.connect(g).connect(this.master!);
    src.start();
    this.crackle = src;
  }
}
