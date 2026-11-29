// Synthesised audio (no sample files): engine from detuned oscillators,
// surface rumble and slide crunch from filtered noise, impact thumps.

export class CarAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private oscs: OscillatorNode[] = [];
  private engineFilter!: BiquadFilterNode;
  private engineGain!: GainNode;
  private rumbleGain!: GainNode;
  private rumbleFilter!: BiquadFilterNode;
  private slideGain!: GainNode;
  private slideFilter!: BiquadFilterNode;
  private noiseBuf!: AudioBuffer;
  muted = false;

  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    // Engine
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 2.5;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * 2 - 1;
      curve[i] = Math.tanh(x * 2.5);
    }
    shaper.curve = curve;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const mix = ctx.createGain();
    mix.gain.value = 0.35;
    const types: OscillatorType[] = ['sawtooth', 'square', 'sawtooth'];
    const mults = [1, 0.5, 2.01];
    types.forEach((t, i) => {
      const o = ctx.createOscillator();
      o.type = t;
      o.frequency.value = 30 * mults[i];
      const g = ctx.createGain();
      g.gain.value = [0.5, 0.35, 0.15][i];
      o.connect(g).connect(mix);
      o.start();
      this.oscs.push(o);
    });
    mix.connect(shaper).connect(this.engineFilter).connect(this.engineGain).connect(this.master);

    // Noise source shared by rumble and slide.
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const mkNoise = () => {
      const s = ctx.createBufferSource();
      s.buffer = this.noiseBuf;
      s.loop = true;
      s.start();
      return s;
    };
    this.rumbleFilter = ctx.createBiquadFilter();
    this.rumbleFilter.type = 'bandpass';
    this.rumbleFilter.frequency.value = 300;
    this.rumbleFilter.Q.value = 0.8;
    this.rumbleGain = ctx.createGain();
    this.rumbleGain.gain.value = 0;
    mkNoise().connect(this.rumbleFilter).connect(this.rumbleGain).connect(this.master);

    this.slideFilter = ctx.createBiquadFilter();
    this.slideFilter.type = 'bandpass';
    this.slideFilter.frequency.value = 1200;
    this.slideFilter.Q.value = 1.2;
    this.slideGain = ctx.createGain();
    this.slideGain.gain.value = 0;
    mkNoise().connect(this.slideFilter).connect(this.slideGain).connect(this.master);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05);
  }

  update(rpm: number, throttle: number, speed: number, slide: number, surfaceRough: number, soft: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const f = (rpm / 60) * 2; // 4-cylinder firing frequency
    const mults = [1, 0.5, 2.01];
    this.oscs.forEach((o, i) => o.frequency.setTargetAtTime(f * mults[i], t, 0.02));
    this.engineFilter.frequency.setTargetAtTime(300 + throttle * 1800 + rpm * 0.25, t, 0.03);
    this.engineGain.gain.setTargetAtTime(0.22 + throttle * 0.28, t, 0.05);
    const sp = Math.min(1, speed / 35);
    this.rumbleGain.gain.setTargetAtTime(sp * (0.15 + surfaceRough * 3), t, 0.05);
    this.rumbleFilter.frequency.setTargetAtTime(220 + sp * 500, t, 0.05);
    this.slideGain.gain.setTargetAtTime(slide * 0.5, t, 0.04);
    this.slideFilter.frequency.setTargetAtTime(soft ? 700 : 1500, t, 0.1);
  }

  /** A bright splintering burst for glass and lamps. */
  glass(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 3500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5, t);
    for (let i = 1; i <= 5; i++) g.gain.setValueAtTime(0.45 / i, t + i * 0.035);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random());
    s.stop(t + 0.45);
  }

  impact(strength: number): void {
    const ctx = this.ctx;
    if (!ctx || strength < 1.5) return;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 500;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(Math.min(1, strength / 10), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random());
    s.stop(t + 0.4);
  }
}
