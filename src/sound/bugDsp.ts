// The Baja Bug's voice: the usual engine DSP, plus what an air-cooled flat-four
// needs on top (fan whine, chuffing hollow exhaust, uneven beat, stinger pops).
// Pure DSP like engineDsp.ts. A profile without `bug` extras passes through
// untouched.

import { EngineDsp } from './engineDsp';
import type { EngineEvent, EngineState } from './engineDsp';
import type { EngineProfile } from './profiles';
import type { BugExtras, BugProfile } from './bugProfiles';

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Read (never written) from EngineDsp so the extras stay locked to its firings. */
interface Peek {
  phase: number;
  rpm: number;
  throttle: number;
  idleness: number;
}

/** Band-pass with unity gain at the centre. */
class Band {
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 1;
  private ic1 = 0;
  private ic2 = 0;
  constructor(private sr: number) {}
  set(freq: number, q: number): this {
    const g = Math.tan(Math.PI * Math.min(freq / this.sr, 0.45));
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
    return this;
  }
  run(v0: number): number {
    const v3 = v0 - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    return v1 * this.k;
  }
}

interface Pop {
  wait: number; // samples still to go
  amp: number;
  env: number;
}

/** Leaves quiet sound alone and rounds off anything near full scale. */
const soft = (x: number) => {
  const a = Math.abs(x);
  return a < 0.75 ? x : Math.sign(x) * (0.75 + 0.23 * Math.tanh((a - 0.75) / 0.23));
};

export class BugVoice {
  private readonly dsp: EngineDsp;
  private extras: BugExtras | null = null;
  private profile!: EngineProfile;
  private s: EngineState | null = null;
  private prevU = [1, 1, 1, 1];
  private beat = 1;
  private beatNow = 1;
  private chuffEnv = 0;
  private thudEnv = 0;
  private readonly chuffBand: Band;
  private readonly thudBand: Band;
  private readonly popBand: Band;
  private readonly fanAir: Band;
  private comb = new Float32Array(2048);
  private combAt = 0;
  private combLp = 0;
  private combDelay = 100;
  private biteLp = 0;
  private fanPhase = 0;
  private fanPhase2 = 0;
  private puttPhase = 0;
  private puttLp = 0;
  private holdLeft = 0;
  private heldExhaust = 0;
  private heldClose = 0;
  private pops: Pop[] = [];
  private lastThrottle = 0;
  private armed = false;
  private flash = 0;
  private seed = 91731;

  constructor(
    private readonly sr: number,
    profile: EngineProfile,
  ) {
    this.dsp = new EngineDsp(sr, profile);
    this.chuffBand = new Band(sr).set(600, 1.1);
    this.thudBand = new Band(sr);
    this.popBand = new Band(sr).set(1300, 0.9);
    this.fanAir = new Band(sr);
    this.use(profile);
  }

  private use(profile: EngineProfile): void {
    this.profile = profile;
    this.extras = (profile as Partial<BugProfile>).bug ?? null;
    this.pops.length = 0;
    this.comb.fill(0);
    const b = this.extras;
    if (!b) return;
    this.thudBand.set(b.thudHz, 3.5);
    this.combDelay = Math.min(2047, Math.round(this.sr / (2 * b.hollowHz)));
  }

  setState(s: EngineState): void {
    this.s = s;
    this.dsp.setState(s);
  }

  event(e: EngineEvent): void {
    this.dsp.event(e);
    if (e.type === 'profile') this.use(e.profile);
    else if (e.type === 'shift' && !e.up && this.extras) this.volley(this.extras.pops * 0.3, 0.25);
  }

  takeBang(): number {
    const f = Math.max(this.flash, this.dsp.takeBang());
    this.flash = 0;
    return f;
  }

  private rand(): number {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x;
    return (x >>> 0) / 4294967296;
  }

  /** A ragged run of cracks over `seconds`, thinning out. */
  private volley(count: number, seconds: number): void {
    const b = this.extras!;
    const n = Math.round(count * (0.6 + this.rand() * 0.8));
    for (let i = 0; i < n && this.pops.length < 24; i++) {
      const at = 0.04 + seconds * Math.pow(this.rand(), 1.5);
      this.pops.push({ wait: Math.round(at * this.sr), amp: b.popLevel * (0.25 + 0.75 * this.rand() * this.rand()), env: 1 });
    }
  }

  process(exhaust: Float32Array, close: Float32Array): void {
    const peek = this.dsp as unknown as Peek;
    const start = peek.phase;
    this.dsp.process(exhaust, close);
    const b = this.extras;
    const s = this.s;
    if (!b || !s) return;

    const sr = this.sr;
    const p = this.profile;
    const rpm = Math.max(500, peek.rpm);
    const load = peek.throttle;
    const idle = peek.idleness;
    const revs = clamp(rpm / s.redline, 0, 1.15);
    const inc = rpm / 120 / sr;

    // Lift off after pulling hard: the stingers go off.
    if (load > 0.6 && revs > 0.45) this.armed = true;
    if (this.armed && this.lastThrottle - load > 0.12) {
      this.armed = false;
      if (b.pops > 0) this.volley(b.pops, 1.3);
    }
    this.lastThrottle = load;

    const depth = b.lopeLoad + (b.lopeIdle - b.lopeLoad) * idle;
    const beatCoef = 1 - Math.exp(-1 / (0.002 * sr));
    const chuffFall = Math.exp(-1 / (0.014 * sr));
    const thudFall = Math.exp(-1 / (0.004 * sr));
    const popFall = Math.exp(-1 / (0.009 * sr));
    const combFall = 0.55;
    const biteCoef = 1 - Math.exp((-TAU * 1100) / sr);
    const puttCoef = 1 - Math.exp((-TAU * 1400) / sr);
    const fanHz = (rpm / 60) * b.fanOrder;
    const fanLevel = b.fan * (0.3 + 0.7 * revs * Math.sqrt(revs));
    this.fanAir.set(fanHz, 5);
    const puttHz = (rpm / 60) * 2;
    const hold = Math.max(1, Math.round(sr / 11025));

    for (let i = 0; i < exhaust.length; i++) {
      const noise = this.rand() * 2 - 1;
      const phase = (start + inc * (i + 1)) % 1;
      for (let c = 0; c < 4; c++) {
        let u = phase - p.firing[c] - p.header[c];
        u -= Math.floor(u);
        if (u < this.prevU[c]) {
          const weak = this.rand() < b.miss * idle ? 0.4 : 1;
          this.beat = (1 - depth * (1 - b.lope[c])) * weak;
          this.chuffEnv = this.beat;
          this.thudEnv = Math.max(this.thudEnv, b.thud[c] * weak);
        }
        this.prevU[c] = u;
      }
      this.beatNow += (this.beat - this.beatNow) * beatCoef;

      let x = exhaust[i] * this.beatNow;
      x += this.chuffBand.run(noise) * this.chuffEnv * b.chuff * 0.22 * (1 - load * 0.45);
      x += this.thudBand.run(this.thudEnv) * (0.55 + load * 0.35);
      this.chuffEnv *= chuffFall;
      this.thudEnv *= thudFall;

      let crack = 0;
      for (let k = this.pops.length - 1; k >= 0; k--) {
        const pop = this.pops[k];
        if (pop.wait > 0) {
          pop.wait--;
          continue;
        }
        if (pop.env === 1) this.flash = Math.max(this.flash, pop.amp);
        crack += pop.amp * pop.env * pop.env;
        pop.env *= popFall;
        if (pop.env < 0.02) this.pops.splice(k, 1);
      }
      x += Math.tanh(this.popBand.run(noise) * crack * 3.5) * 0.55;

      // The hollow tube rings after everything that goes down it.
      this.combLp += (this.comb[(this.combAt - this.combDelay) & 2047] - this.combLp) * combFall;
      const tube = x - this.combLp * 0.6;
      this.comb[this.combAt] = tube;
      this.combAt = (this.combAt + 1) & 2047;
      x += (tube * 0.7 - x) * b.hollow;

      this.biteLp += (x - this.biteLp) * biteCoef;
      x += Math.tanh((x - this.biteLp) * 5) * b.bite * (0.05 + load * 0.2) * (1 - idle * 0.6);

      if (b.putt > 0) {
        this.puttPhase = (this.puttPhase + puttHz / sr) % 1;
        const square = this.puttPhase < 0.3 ? 0.7 : -0.3;
        this.puttLp += (square - this.puttLp) * puttCoef;
        x += this.puttLp * this.beatNow * b.putt * (0.16 + load * 0.12);
      }

      // Cooling fan: two near tones and the air they push.
      this.fanPhase = (this.fanPhase + fanHz / sr) % 1;
      this.fanPhase2 = (this.fanPhase2 + (fanHz * 1.013) / sr) % 1;
      const tone = Math.sin(TAU * this.fanPhase) + Math.sin(TAU * this.fanPhase2) * 0.7 + Math.sin(TAU * 2 * this.fanPhase) * 0.25;
      let near = close[i] + (tone * 0.018 + this.fanAir.run(noise) * 0.07) * fanLevel;

      x = soft(x * b.level);
      near = soft(near * b.level);

      if (b.crush > 0) {
        if (this.holdLeft-- <= 0) {
          this.holdLeft = hold - 1;
          this.heldExhaust = Math.round(x * 24) / 24;
          this.heldClose = Math.round(near * 48) / 48;
        }
        x += (this.heldExhaust - x) * b.crush;
        near += (this.heldClose - near) * b.crush;
      }

      exhaust[i] = x;
      close[i] = near;
    }
  }
}
