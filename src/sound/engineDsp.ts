// The engine, synthesised sample by sample: one pressure pulse per cylinder
// firing, run through exhaust pipe resonances, plus intake roar, turbo,
// gearbox whine, overrun crackles, anti-lag, limiter and gear shifts.
//
// Pure DSP with no browser APIs, so it runs in an AudioWorklet, in the
// ScriptProcessor fallback, or offline. Output is two buses: the exhaust, and
// the sounds heard from close to the car (intake, turbo, gearbox, clunks).

import type { EngineProfile } from './profiles';

export interface EngineState {
  rpm: number;
  throttle: number; // 0..1
  speed: number; // m/s
  redline: number;
  /** Start line: launch control holds the revs and spits. */
  launch: boolean;
  /** 0..1 engine damage: misfires and rattle. */
  damage: number;
  /** Wheels off the ground or clutch out: the engine isn't pulling the car. */
  unloaded: boolean;
}

export type EngineEvent = { type: 'shift'; up: boolean } | { type: 'engage' } | { type: 'profile'; profile: EngineProfile };

const TAU = Math.PI * 2;
/** How much each cylinder differs at idle. */
const LOPE = [0.4, -0.35, 0.18, -0.22, 0.08, -0.12];
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Two-pole state variable filter. */
class Svf {
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 1;
  private ic1 = 0;
  private ic2 = 0;
  low = 0;
  band = 0;
  high = 0;
  constructor(private sr: number) {
    this.set(1000, 0.7);
  }
  set(freq: number, q: number): void {
    const g = Math.tan(Math.PI * Math.min(freq / this.sr, 0.45));
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }
  run(v0: number): void {
    const v3 = v0 - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    this.low = v2;
    this.band = v1 * this.k; // unity gain at the centre frequency
    this.high = v0 - this.k * v1 - v2;
  }
}

/** A length of pipe open at one end: a damped, inverting feedback delay. */
class Pipe {
  private buf = new Float32Array(4096);
  private i = 0;
  private lp = 0;
  delay = 100;
  run(x: number, feedback: number, damp: number): number {
    const r = (this.i - this.delay) & 4095;
    this.lp += (this.buf[r] - this.lp) * damp;
    const y = x - this.lp * feedback;
    this.buf[this.i] = y;
    this.i = (this.i + 1) & 4095;
    return y;
  }
}

/** One bang in flight. */
interface Burst {
  t: number; // samples since it started (negative: still waiting)
  amp: number;
  decay: number; // per sample
  env: number;
}

export class EngineDsp {
  private s: EngineState = { rpm: 950, throttle: 0, speed: 0, redline: 7600, launch: false, damage: 0, unloaded: false };
  private rpm = 950;
  private throttle = 0;
  private phase = 0; // 0..1 over two crank revolutions
  private prevU: number[] = [];
  private cylAmp: number[] = [];
  private jitter: number[] = [];
  private headerPipe = new Pipe();
  private tailPipe = new Pipe();
  private formants: Svf[];
  private tone: Svf;
  private rough: Svf;
  private intakeBp: Svf;
  private intakeHonk: Svf;
  private turboBp: Svf;
  private bovBp: Svf;
  private clunkBp: Svf;
  private tickHp: Svf;
  private dcX = 0;
  private dcY = 0;
  private bursts: Burst[] = [];
  /** Loudest bang that has started since `takeBang`, for the flames. */
  private flash = 0;
  private idleness = 0;
  private breathLp = 0;
  private idleLp1 = 0;
  private idleLp2 = 0;
  private tickAmp = 0;
  private popLp1 = 0;
  private popLp2 = 0;
  /** One lift-off crack per lift: armed again once back on the throttle. */
  private crackArmed = false;
  private spool = 0;
  private boostPrev = 0;
  private bov = 0;
  private bovPhase = 0;
  private turboPhase = 0;
  /** The whistle: follows the boost up quickly and sings on as it falls. */
  private air = 0;
  private turboPhase2 = 0;
  private bovLp = 0;
  private heat = 0; // unburnt fuel waiting in the exhaust
  private cutTimer = 0; // ignition cut during a shift
  private engageBang = false;
  private blip = 0; // extra rpm from a downshift blip
  private clunk = 0;
  private clunkPhase = 0;
  private limiterPhase = 0;
  private limiterCut = false;
  private alsTimer = 0;
  private idleDrift = 0;
  private tick = 0;
  private whinePhase = 0;
  private finalPhase = 0;
  private seed = 22222;
  private profile: EngineProfile;
  private readonly sr: number;

  constructor(sr: number, profile: EngineProfile) {
    this.sr = sr;
    const f = () => new Svf(sr);
    this.formants = [f(), f(), f()];
    this.tone = f();
    this.rough = f();
    this.intakeBp = f();
    this.intakeHonk = f();
    this.turboBp = f();
    this.bovBp = f();
    this.clunkBp = f();
    this.tickHp = f();
    this.profile = profile;
    this.setProfile(profile);
  }

  private setProfile(p: EngineProfile): void {
    this.profile = p;
    this.prevU = p.firing.map(() => 1);
    this.cylAmp = p.firing.map(() => 1);
    this.jitter = p.firing.map(() => 0);
    this.headerPipe.delay = Math.round((p.headerMs / 1000) * this.sr);
    this.tailPipe.delay = Math.round((p.pipeMs / 1000) * this.sr);
    p.formants.forEach(([hz, q], i) => this.formants[i].set(hz, q));
    this.rough.set(1800, 0.6);
    this.bovBp.set(750, 0.9);
    this.clunkBp.set(1100, 3);
    this.tickHp.set(1900, 1.2);
  }

  /** Strength of the biggest bang since last asked (0: none). */
  takeBang(): number {
    const f = this.flash;
    this.flash = 0;
    return f;
  }

  setState(s: EngineState): void {
    this.s = s;
  }

  event(e: EngineEvent): void {
    if (e.type === 'profile') {
      this.setProfile(e.profile);
      this.spool = this.air = this.heat = this.bov = 0;
      this.bursts.length = 0;
      return;
    }
    if (e.type === 'engage') {
      this.clunk = 0.8;
      return;
    }
    const p = this.profile;
    const hard = this.s.throttle > 0.5;
    this.clunk = e.up ? 1 : 0.75;
    if (e.up) {
      // Flat-shift: spark cut, then the fuel that piled up goes off.
      this.cutTimer = 0.075;
      this.engageBang = hard;
      if (hard && p.turbo > 0 && this.spool > 0.35) this.bov = Math.max(this.bov, this.spool * 0.6);
    } else {
      this.blip = 1300;
      const n = 1 + Math.floor(this.rand() * 3 * p.crackle);
      for (let i = 0; i < n; i++) this.burst(0.25 + this.rand() * 0.35 * p.bang, 0.012, 0.05 + i * 0.045 + this.rand() * 0.03);
    }
  }

  private rand(): number {
    // xorshift: fast and repeatable for offline renders.
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x;
    return (x >>> 0) / 4294967296;
  }

  private burst(amp: number, decaySec: number, delaySec = 0): void {
    if (this.bursts.length >= 12) return;
    // Very short bangs would turn into clicks.
    const decay = Math.exp(-1 / (Math.max(0.014, decaySec) * this.sr));
    this.bursts.push({ t: -Math.round(delaySec * this.sr), amp, decay, env: 1 });
  }

  /** Slow decisions, made once per block. */
  private control(dt: number): { ignition: boolean; cutLimiter: boolean } {
    const p = this.profile;
    const s = this.s;
    const wantThrottle = s.throttle;
    const lifted = this.throttle - wantThrottle > 0.25;
    this.throttle += (wantThrottle - this.throttle) * Math.min(1, dt * 30);

    // Revs, with a lumpy idle and the downshift blip.
    this.idleDrift += (this.rand() - 0.5) * dt * 900;
    this.idleDrift *= 1 - dt * 4;
    const idle = s.rpm < 1500 ? this.idleDrift : 0;
    this.blip *= Math.exp(-dt * 11);
    const target = s.rpm + idle + this.blip;
    this.rpm += (target - this.rpm) * Math.min(1, dt * 28);

    // Limiter and launch control both chop the spark in a fast stutter.
    const launching = s.launch && this.throttle > 0.6;
    const limiting = launching || s.rpm >= s.redline - 60;
    let cutLimiter = false;
    if (limiting) {
      this.limiterPhase += dt * (launching ? 15 : 21);
      cutLimiter = this.limiterPhase % 1 < 0.45;
      if (cutLimiter && !this.limiterCut) {
        if (this.rand() < (launching ? 0.75 : 0.4) * p.crackle) this.burst((0.25 + this.rand() * 0.55) * p.bang, 0.016);
      }
    } else this.limiterPhase = 0;
    this.limiterCut = cutLimiter;

    const wasCut = this.cutTimer > 0;
    if (wasCut) {
      this.cutTimer -= dt;
      if (this.cutTimer <= 0 && this.engageBang) {
        this.burst((0.7 + this.rand() * 0.5) * p.bang, 0.024);
        if (this.rand() < 0.45) this.burst(0.45 * p.bang, 0.012, 0.045 + this.rand() * 0.03);
        this.engageBang = false;
      }
    }

    // Heat builds under load and is spent as crackles once the throttle shuts.
    const revs = clamp((this.rpm - 2500) / 4500, 0, 1);
    if (this.throttle > 0.6) this.heat = Math.min(1, this.heat + dt * 0.9 * (0.3 + revs));
    if (this.throttle > 0.6) this.crackArmed = true;
    if (lifted && this.crackArmed && this.heat > 0.35 && revs > 0.35) {
      // The first crack right after lifting off.
      this.crackArmed = false;
      this.burst((0.6 + this.rand() * 0.6) * p.bang * this.heat, 0.03, 0.03 + this.rand() * 0.05);
    }
    if (this.throttle < 0.15 && this.heat > 0.02) {
      this.heat = Math.max(0, this.heat - dt * 0.55);
      const rate = 26 * p.crackle * this.heat * revs;
      if (this.rand() < rate * dt) {
        const big = this.rand() < 0.12;
        this.burst((big ? 0.7 : 0.12 + this.rand() * 0.3) * p.bang, big ? 0.022 : 0.004 + this.rand() * 0.008, this.rand() * 0.02);
      }
    }

    // Anti-lag: a ragged volley off throttle keeps the turbo spinning.
    const als = p.antiLag > 0 && this.throttle < 0.15 && this.rpm > 3800 && s.speed > 8 && this.heat > 0.15;
    if (als) {
      this.alsTimer -= dt;
      if (this.alsTimer <= 0) {
        this.alsTimer = 0.07 + this.rand() * 0.22;
        if (this.rand() < p.antiLag * 0.7) this.burst((0.35 + this.rand() * 0.6) * p.bang, 0.014 + this.rand() * 0.012);
      }
    } else this.alsTimer = 0.18;

    // Turbo: spools with load, dumps through the valve when the throttle shuts.
    const boost = p.turbo > 0 ? clamp((this.rpm - 2200) / 3000, 0, 1) * (launching ? 1 : this.throttle) : 0;
    const want = als ? Math.max(boost, 0.45 * p.antiLag) : boost;
    this.spool += (want - this.spool) * Math.min(1, dt * (want > this.spool ? 2.6 : 1.3));
    if (p.turbo > 0 && lifted && this.boostPrev > 0.4) this.bov = Math.max(this.bov, this.boostPrev);
    this.boostPrev = this.spool;

    // Damage: misfires.
    const misfire = s.damage > 0.25 && this.rand() < s.damage * dt * 9;
    if (misfire && this.rand() < 0.5) this.burst(0.3, 0.008);

    const ignition = this.cutTimer <= 0 && !cutLimiter && !misfire;

    // Idling is a different sound: soft, lumpy thuds rather than a drone.
    this.idleness = clamp((1900 - this.rpm) / 700, 0, 1) * (1 - this.throttle);

    // Filters that follow revs and load.
    const load = this.throttle;
    this.tone.set(900 + load * 3600 + this.rpm * 0.42, 0.6);
    this.intakeBp.set(350 + this.rpm * 0.12, 0.8);
    this.intakeHonk.set(clamp(this.rpm / 30, 80, 300) * 2, 3);
    this.air += (this.spool - this.air) * Math.min(1, dt * (this.spool > this.air ? 1.8 : 0.75));
    this.turboBp.set(480 + this.air * 900, 3.5);
    return { ignition, cutLimiter };
  }

  process(exhaust: Float32Array, close: Float32Array): void {
    const n = exhaust.length;
    const sr = this.sr;
    const p = this.profile;
    const { ignition } = this.control(n / sr);
    const s = this.s;
    const load = ignition ? this.throttle : 0;
    const rpm = Math.max(500, this.rpm);
    const revs = clamp(rpm / s.redline, 0, 1.15);
    const cycleInc = rpm / 120 / sr;
    const cyls = p.firing.length;
    // Pulses keep their shape in crank angle but get sharper with load.
    const width = (0.9 + 0.5 * (1 - load)) / cyls;
    const idle = this.idleness;
    const attack = 0.08 + idle * 0.3;
    const sharp = (3.4 + load * 2.2) * (1 - idle) + 3 * idle;
    // Two gentle low-passes that only close in at idle (coefficient 1: open).
    const idleCoef = 1 - idle * Math.exp((-TAU * 520) / sr);
    // Combustion is uneven at idle and on overrun, steady under power.
    const unsteady = 0.07 + (1 - load) * 0.16 + (rpm < 1600 ? 0.12 : 0) + s.damage * 0.25;
    const strength = ignition ? 0.62 + load * 0.38 : 0.2;
    // Saturation is what turns separate thuds into a buzz, so back it off.
    const drive = p.drive * (0.6 + load * 0.75) * (1 - idle * 0.72);
    const level = ((0.58 + load * 0.32 + revs * 0.28) / Math.tanh(drive)) * (1 + idle * 1.8);
    const rasp = p.rasp * (0.45 + load * 0.8) * (1 - idle * 0.85);
    const whineHz = clamp(s.speed, 0, 70) * 21;
    // Loudest pulling hard; nearly gone coasting and braking.
    const whine = p.whine * clamp(s.speed / 18, 0, 1) * (0.15 + 0.85 * load) * (s.unloaded ? 0.3 : 1);

    for (let i = 0; i < n; i++) {
      const noise = this.rand() * 2 - 1;
      this.phase += cycleInc;
      if (this.phase >= 1) this.phase -= 1;

      // One pressure pulse per cylinder.
      let pulse = 0;
      let gate = 0;
      for (let c = 0; c < cyls; c++) {
        let u = this.phase - p.firing[c] - p.header[c] - this.jitter[c];
        u -= Math.floor(u);
        if (u < this.prevU[c]) {
          // New firing: this one comes out a little differently.
          // At idle each cylinder has its own weight, giving the lumpy beat.
          const lope = 1 + idle * LOPE[c % LOPE.length];
          this.cylAmp[c] = p.cylGain[c] * lope * (1 + (this.rand() - 0.5) * 2 * unsteady);
          this.jitter[c] = (this.rand() - 0.5) * unsteady * 0.02;
        }
        this.prevU[c] = u;
        if (u >= width) continue;
        const x = u / width;
        // Sharp blowdown, then a decaying tail with a rarefaction dip.
        // (The last factor eases the tail to zero so it doesn't click.)
        const e = (x < attack ? x / attack : Math.exp(-(x - attack) * sharp)) * (1 - x * x * x * x);
        const v = (e - 0.25 * Math.sin(Math.PI * x)) * this.cylAmp[c];
        pulse += v;
        gate += e * this.cylAmp[c];
      }
      this.rough.run(noise);
      pulse = pulse * strength + this.rough.band * gate * rasp * strength;

      // Bangs: a short snap, a dull puff and a low thud dropping in pitch.
      let popNoise = 0;
      let popThump = 0;
      for (let b = this.bursts.length - 1; b >= 0; b--) {
        const br = this.bursts[b];
        if (br.t++ < 0) continue;
        if (br.t === 1) this.flash = Math.max(this.flash, br.amp);
        const e2 = br.env * br.env;
        const age = br.t / sr;
        const rise = Math.min(1, age / 0.004);
        popNoise += br.amp * rise * (e2 * 1.5 + e2 * e2 * e2 * e2 * 0.6);
        popThump += Math.sin(TAU * (65 * age + 1.8 * (1 - Math.exp(-age / 0.025)))) * br.env * br.amp * rise;
        br.env *= br.decay;
        if (br.env < 0.004) this.bursts.splice(b, 1);
      }
      // Two gentle low-passes and no resonance, so nothing can ring or whistle;
      // they also stay out of the exhaust pipes for the same reason.
      const popCoef = 1 - Math.exp((-TAU * 750) / sr);
      this.popLp1 += (noise * popNoise - this.popLp1) * popCoef;
      this.popLp2 += (this.popLp1 - this.popLp2) * popCoef;
      const pop = Math.tanh(this.popLp2 * 1.6 + popThump * 0.55);

      // Exhaust system.
      let x = this.headerPipe.run(pulse, 0.38, 0.55);
      x = this.tailPipe.run(x * 0.75, 0.52, 0.42);
      let body = x * 0.32;
      for (let f = 0; f < 3; f++) {
        this.formants[f].run(x);
        body += this.formants[f].band * p.formants[f][2] * (f ? 1 - idle * 0.8 : 1);
      }
      const driven = Math.tanh(body * drive) * level;
      this.tone.run(driven);
      this.idleLp1 += (this.tone.low - this.idleLp1) * idleCoef;
      this.idleLp2 += (this.idleLp1 - this.idleLp2) * idleCoef;
      // DC blocker.
      const y = this.idleLp2 - this.dcX + 0.996 * this.dcY;
      this.dcX = this.idleLp2;
      this.dcY = y;
      // At idle you also hear each puff of gas leaving the pipe.
      this.breathLp += (noise * gate - this.breathLp) * 0.035;
      exhaust[i] = Math.tanh(y * 0.6) + this.breathLp * idle * 0.05 + pop * 0.45;

      // Intake: air rushing in time with the cylinders.
      this.intakeBp.run(noise * (0.25 + gate));
      this.intakeHonk.run(pulse);
      let near = (this.intakeBp.band * 0.32 + this.intakeHonk.band * 0.3) * p.intake * (0.08 + load * (0.4 + revs * 0.75));

      // Valve train.
      // (Uneven, so it patters instead of buzzing.)
      this.tick += cycleInc * cyls * 2;
      if (this.tick >= 1) {
        this.tick -= 1;
        this.tickAmp = this.rand() * this.rand();
      }
      this.tickHp.run(this.tick < 0.03 ? noise * this.tickAmp : 0);
      near += this.tickHp.band * 0.035 * (1 + s.damage * 7);

      // Turbo whistle and rushing air.
      if (p.turbo > 0) {
        // Mostly breathy air through a narrow band, with two faint tones a
        // hair apart inside it so it shimmers instead of piercing.
        const hz = 480 + this.air * 900;
        this.turboPhase = (this.turboPhase + hz / sr) % 1;
        this.turboPhase2 = (this.turboPhase2 + (hz * 1.003) / sr) % 1;
        this.turboBp.run(noise);
        const tone = Math.sin(TAU * this.turboPhase) + Math.sin(TAU * this.turboPhase2);
        near += (tone * 0.0018 + this.turboBp.band * 0.075) * this.air * Math.sqrt(this.air) * p.turbo;
        // Blow-off: a soft, breathy "tsh-tu-tu" as the boost lets go.
        if (this.bov > 0.005) {
          this.bovPhase += (13 + this.bov * 9) / sr;
          const f = this.bovPhase % 1;
          this.bovBp.run(noise);
          this.bovLp += (this.bovBp.band - this.bovLp) * 0.22;
          // Rounded pulses, and gone in about a third of a second.
          near += this.bovLp * this.bov * p.turbo * (0.35 + 0.65 * (0.5 + 0.5 * Math.cos(TAU * f))) * 0.6;
          this.bov *= 1 - 9 / sr;
        }
      }

      // Straight-cut gears: one tone with road speed, one with the revs.
      if (whine > 0.01) {
        this.finalPhase += whineHz / sr;
        this.whinePhase += ((rpm / 60) * 8) / sr;
        this.finalPhase %= 1;
        this.whinePhase %= 1;
        near += (Math.sin(TAU * this.finalPhase) * 0.012 + Math.sin(TAU * this.whinePhase) * 0.007) * whine;
      }

      // Gear change: the sequential box goes "clack-thunk".
      if (this.clunk > 0.003) {
        this.clunkPhase += 92 / sr;
        this.clunkBp.run(noise * this.clunk * this.clunk);
        near += this.clunkBp.band * 1.1 + Math.sin(TAU * this.clunkPhase) * this.clunk * this.clunk * 0.32;
        this.clunk *= 1 - 55 / sr;
      }

      close[i] = near;
    }
  }
}
