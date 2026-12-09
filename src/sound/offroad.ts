// The trail buggy off road: suspension thumps, bump-stop clunks, take-offs and
// landings, a tube-frame rattle, washboard chatter and wind in the air. Everything
// comes from what the wheels are doing and everything is made from noise here.
//
// Two classes: OffroadEvents turns wheel states into events and levels (no
// browser APIs, so scripts/offroad-audio-check.ts runs it headless) and
// OffroadAudio plays them. Volume and mute belong to whatever `out` is.

import { noiseBuffer } from './noiseBank';
import type { WheelState } from '../vehicle';

/** The parts of `Vehicle` this listens to. */
export interface OffroadCar {
  wheels: WheelState[];
  airborne: boolean;
  speed: number; // m/s
  params: { restLength: number; bumpStop: number };
  /** World velocity: gives landings their true sink speed. */
  v?: { y: number };
}

export type OffroadEventType = 'thump' | 'clunk' | 'takeoff' | 'landing' | 'chatter';

export interface OffroadEvent {
  type: OffroadEventType;
  strength: number; // 0..1
  /** Wheel index, for thumps and clunks. */
  wheel?: number;
  /** Seconds in the air, for landings. */
  airTime?: number;
  /** Sink speed at touchdown (m/s), for landings. */
  sink?: number;
}

export interface OffroadFrame {
  events: OffroadEvent[];
  /** Level of the frame rattle, 0..1. */
  rattle: number;
  /** Level of the washboard chatter, 0..1, and its beat in Hz. */
  chatter: number;
  chatterHz: number;
  /** Wind while airborne, 0..1. */
  whoosh: number;
}

/** Thresholds and rate limits. Speeds are compression speeds in m/s. */
export const OFFROAD_TUNING = {
  thumpRate: 0.75,
  /** How far a wheel must come up to thump: more than a washboard ripple (m). */
  thumpRise: 0.11,
  thumpFull: 2.8,
  clunkRate: 0.7,
  clunkFull: 2.6,
  landingAir: 0.3, // s with all wheels off
  /** All wheels off this long: it is a jump, not a skip over a bump (s). */
  takeoffAir: 0.1,
  /** Sink speed (m/s) of the hardest landing the sound tells apart. */
  landingFull: 9,
  washboardWavelength: 0.8, // m
  /** Seconds between two of a kind: on one wheel, and on any wheel. */
  wheelGap: { thump: 0.22, clunk: 0.35 },
  anyGap: { thump: 0.11, clunk: 0.16 },
  /** Most thumps, clunks and chatter onsets in any one second. */
  perSecond: 8,
};

const T = OFFROAD_TUNING;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** Share of the way to a new value in `dt` with this time constant. */
const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / tau);

export class OffroadEvents {
  private time = 0;
  private primed = false;
  private last = [0, 0, 0, 0];
  private mean = [0, 0, 0, 0];
  private square = [0, 0, 0, 0];
  private sign = [0, 0, 0, 0];
  /** The stroke a wheel is on: where it started, its fastest, already heard. */
  private trough = [0, 0, 0, 0];
  private peak = [0, 0, 0, 0];
  private thumped = [false, false, false, false];
  /** Reversals of the compression speed per second, smoothed. */
  private reversals = [0, 0, 0, 0];
  private wheelAt = { thump: [-1, -1, -1, -1], clunk: [-1, -1, -1, -1] };
  private anyAt = { thump: -1, clunk: -1 };
  private recent: number[] = [];
  private airTime = 0;
  private fallSpeed = 0;
  /** How fast it rose as it left the ground, and whether the take-off was heard. */
  private launch = 0;
  private launched = false;
  private quietUntil = 0;
  private chatterOn = false;
  private chatterAt = -1;

  /** Forget what the wheels were doing (after a pause, reset or car change). */
  reset(): void {
    this.primed = false;
    this.mean.fill(0);
    this.square.fill(0);
    this.sign.fill(0);
    this.reversals.fill(0);
    this.peak.fill(0);
    this.thumped.fill(false);
    this.airTime = 0;
    this.fallSpeed = 0;
    this.launch = 0;
    this.launched = false;
    this.chatterOn = false;
  }

  update(dt: number, car: OffroadCar): OffroadFrame {
    const frame: OffroadFrame = { events: [], rattle: 0, chatter: 0, chatterHz: 0, whoosh: 0 };
    if (!(dt > 0)) return frame;
    const step = Math.min(0.1, Math.max(dt, 1 / 240));
    this.time += step;
    const { restLength, bumpStop } = car.params;
    const stopAt = restLength - bumpStop;

    // Jumps first: a landing speaks for all four wheels.
    let landed = false;
    if (car.airborne) {
      if (this.airTime === 0) this.launch = car.v ? Math.max(0, car.v.y) : 0;
      this.airTime += step;
      if (car.v) this.fallSpeed = Math.max(0, -car.v.y);
      // Leaving the ground: the springs let go, the air rushes in. Not
      // rate-limited (one per jump), and not heard leaving a skip.
      if (this.primed && !this.launched && this.airTime >= T.takeoffAir) {
        this.launched = true;
        const strength = clamp01(0.15 + clamp01(car.speed / 30) * 0.55 + clamp01(this.launch / 5) * 0.4);
        frame.events.push({ type: 'takeoff', strength });
      }
    } else {
      if (this.primed && this.airTime >= T.landingAir) {
        const sink = car.v ? this.fallSpeed : 4.9 * this.airTime;
        // Mostly how fast it comes down: a long flat jump lands softer than a drop.
        const strength = clamp01(0.08 + (0.85 * sink) / T.landingFull + (this.airTime - T.landingAir) * 0.12);
        frame.events.push({ type: 'landing', strength, airTime: this.airTime, sink });
        this.quietUntil = this.time + 0.3;
        landed = true;
      }
      this.airTime = 0;
      this.launched = false;
    }
    while (this.recent.length && this.time - this.recent[0] > 1) this.recent.shift();

    let rough = 0;
    let buzz = 0;
    let touching = 0;
    const hits: OffroadEvent[] = [];
    for (let i = 0; i < 4; i++) {
      const w = car.wheels[i];
      const comp = w.contact ? w.compression : 0;
      const before = this.primed ? this.last[i] : comp;
      this.last[i] = comp;
      const rate = (comp - before) / step;

      if (!this.primed || rate <= 0) {
        this.trough[i] = comp;
        this.peak[i] = 0;
        this.thumped[i] = false;
      } else {
        if (this.peak[i] === 0) this.trough[i] = before;
        this.peak[i] = Math.max(this.peak[i], rate);
      }

      // How much the speed varies (roughness), and how often it turns round.
      const k = ease(step, 0.25);
      const felt = w.contact ? Math.max(-4, Math.min(4, rate)) : 0;
      this.mean[i] += (felt - this.mean[i]) * k;
      this.square[i] += (felt * felt - this.square[i]) * k;
      const dir = felt > 0.12 ? 1 : felt < -0.12 ? -1 : 0;
      const turned = dir !== 0 && this.sign[i] !== 0 && dir !== this.sign[i];
      if (dir !== 0) this.sign[i] = dir;
      const r = ease(step, 0.3);
      this.reversals[i] += ((turned ? 1 / step : 0) - this.reversals[i]) * r;

      if (!w.contact) continue;
      touching++;
      const rms = Math.sqrt(Math.max(0, this.square[i] - this.mean[i] * this.mean[i]));
      rough += rms;
      // Washboard: turning round many times a second, by small amounts.
      // (Whoops and rocks move far, but turn round only a few times a second.)
      buzz += clamp01((this.reversals[i] - 9) / 8) * clamp01((rms - 0.15) / 0.6);

      if (rate <= 0) continue;
      // A landing drowns the thumps, but reaching the stops is still heard.
      const quiet = landed || this.time < this.quietUntil;
      if (comp > stopAt && before <= stopAt && rate > T.clunkRate) {
        hits.push({ type: 'clunk', strength: clamp01(0.25 + (0.75 * (rate - T.clunkRate)) / (T.clunkFull - T.clunkRate)), wheel: i });
      } else if (!quiet && !this.thumped[i] && this.peak[i] > T.thumpRate && comp - this.trough[i] > T.thumpRise) {
        this.thumped[i] = true;
        hits.push({ type: 'thump', strength: clamp01(0.15 + (0.85 * (this.peak[i] - T.thumpRate)) / (T.thumpFull - T.thumpRate)), wheel: i });
      }
    }
    this.primed = true;

    // Clunks before thumps, hardest first, then the rate limits.
    hits.sort((a, b) => (a.type === b.type ? b.strength - a.strength : a.type === 'clunk' ? -1 : 1));
    for (const e of hits) {
      const type = e.type as 'thump' | 'clunk';
      const i = e.wheel!;
      if (this.recent.length >= T.perSecond) break;
      if (this.time - this.wheelAt[type][i] < T.wheelGap[type] || this.time - this.anyAt[type] < T.anyGap[type]) continue;
      this.wheelAt[type][i] = this.anyAt[type] = this.time;
      this.recent.push(this.time);
      frame.events.push(e);
    }

    const speedK = clamp01((car.speed - 0.5) / 3);
    if (touching) {
      const rms = rough / touching;
      frame.rattle = clamp01((rms - 0.07) / 0.9) * speedK * (0.35 + 0.65 * clamp01(car.speed / 18));
      frame.chatter = clamp01((buzz / touching) * 1.4) * clamp01((car.speed - 4) / 6);
      // The chatter is the sound of a washboard: the frame stays under it.
      frame.rattle *= 1 - 0.55 * frame.chatter;
    }
    frame.chatterHz = Math.min(45, Math.max(8, car.speed / T.washboardWavelength));
    // One onset per stretch of washboard, not one per ripple.
    if (!this.chatterOn && frame.chatter > 0.25 && this.time - this.chatterAt > 1 && this.recent.length < T.perSecond) {
      this.chatterOn = true;
      this.chatterAt = this.time;
      this.recent.push(this.time);
      frame.events.push({ type: 'chatter', strength: frame.chatter });
    } else if (this.chatterOn && frame.chatter < 0.08) this.chatterOn = false;

    frame.whoosh = car.airborne ? clamp01((this.airTime - 0.08) / 0.3) * clamp01(car.speed / 24) : 0;
    return frame;
  }
}

/** Sparse little knocks of loose tube and tin: the grain of the frame rattle. */
function rattleBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const buf = ctx.createBuffer(1, Math.round(sr * seconds), sr);
  const d = buf.getChannelData(0);
  const len = d.length;
  const knocks = Math.round(seconds * 38);
  for (let n = 0; n < knocks; n++) {
    const at = Math.floor(Math.random() * len);
    const amp = 0.15 + Math.random() ** 3 * 0.85;
    const decay = sr * (0.002 + Math.random() * 0.007);
    // Wrapped round the end, so the loop has no seam.
    for (let i = 0; i < decay * 5; i++) d[(at + i) % len] += (Math.random() * 2 - 1) * amp * Math.exp(-i / decay);
  }
  return buf;
}

interface OffroadBuffers {
  deep: AudioBuffer;
  soft: AudioBuffer;
  ticks: AudioBuffer;
}

/**
 * The noise buffers, built once per AudioContext (about 9 ms) and shared by every
 * OffroadAudio on it, so switching rally <-> trail is cheap. Sources only read
 * them, and they go with the context, so dispose has nothing to free.
 */
const buffers = new WeakMap<BaseAudioContext, OffroadBuffers>();

function offroadBuffers(ctx: BaseAudioContext): OffroadBuffers {
  let b = buffers.get(ctx);
  if (!b) {
    b = { deep: noiseBuffer(ctx, 'brown', 5), soft: noiseBuffer(ctx, 'pink', 5), ticks: rattleBuffer(ctx, 3.7) };
    buffers.set(ctx, b);
  }
  return b;
}

interface Loop {
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

export class OffroadAudio {
  readonly events = new OffroadEvents();
  /** Most one-shot sounds sounding at once (fewer at ULTRA LOW's 24 kHz). */
  readonly maxVoices: number;
  private bus: GainNode;
  private deep: AudioBuffer;
  private soft: AudioBuffer;
  private ticks: AudioBuffer;
  private rattle: Loop;
  private whoosh: Loop;
  private chatter: Loop;
  /** Beats the chatter at the rate the ripples pass. */
  private beat: OscillatorNode;
  private beatDepth: GainNode;
  private chatterBeat: GainNode;
  private voices = new Set<AudioBufferSourceNode>();
  private active = true;
  private disposed = false;

  constructor(
    private ctx: AudioContext,
    out: AudioNode,
  ) {
    this.maxVoices = ctx.sampleRate <= 24000 ? 8 : 14;
    this.bus = ctx.createGain();
    this.bus.connect(out);
    ({ deep: this.deep, soft: this.soft, ticks: this.ticks } = offroadBuffers(ctx));
    this.rattle = this.loop(this.ticks, 'bandpass', 1100, 1.4, this.bus);
    this.whoosh = this.loop(this.soft, 'bandpass', 500, 0.6, this.bus);
    // The chatter runs through a second gain that the oscillator swings.
    this.chatterBeat = ctx.createGain();
    this.chatterBeat.gain.value = 0.55;
    this.chatterBeat.connect(this.bus);
    this.chatter = this.loop(this.soft, 'bandpass', 260, 1.1, this.chatterBeat);
    this.beat = ctx.createOscillator();
    this.beat.type = 'triangle';
    this.beat.frequency.value = 20;
    this.beatDepth = ctx.createGain();
    this.beatDepth.gain.value = 0.45;
    this.beat.connect(this.beatDepth).connect(this.chatterBeat.gain);
    this.beat.start();
  }

  /** One-shot sounds still playing. */
  get voiceCount(): number {
    return this.voices.size;
  }

  private loop(buffer: AudioBuffer, type: BiquadFilterType, hz: number, q: number, out: AudioNode): Loop {
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(out);
    source.start(0, Math.random() * buffer.duration);
    return { source, filter, gain };
  }

  /** A burst of noise that swells and dies away, then frees its nodes. */
  private hit(buffer: AudioBuffer, type: BiquadFilterType, hz: number, q: number, gain: number, decay: number, delay = 0, attack = 0.004): void {
    if (gain < 0.002 || this.voices.size >= this.maxVoices) return;
    const t = this.ctx.currentTime + delay;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0005, t + attack + decay);
    source.connect(filter).connect(g).connect(this.bus);
    this.voices.add(source);
    source.onended = () => {
      this.voices.delete(source);
      source.disconnect();
      filter.disconnect();
      g.disconnect();
    };
    source.start(t, Math.random() * buffer.duration);
    source.stop(t + attack + decay + 0.05);
  }

  /** Suspension soaking something up: soft and low. `tone` 1 = hard ground. */
  thump(strength: number, tone = 1): void {
    const s = clamp01(strength);
    const hz = (95 + Math.random() * 45) * tone;
    this.hit(this.deep, 'lowpass', hz, 0.8, 0.15 + 0.5 * s, 0.1 + 0.08 * s, 0, 0.012);
    if (s > 0.45) this.hit(this.soft, 'lowpass', 480 * tone, 0.6, 0.08 * s, 0.07, 0.004);
  }

  /** The wheel reaching the bump stop: a short, hard knock. */
  clunk(strength: number): void {
    const s = clamp01(strength);
    this.hit(this.deep, 'lowpass', 220, 1.2, 0.35 + 0.45 * s, 0.07, 0, 0.002);
    this.hit(this.soft, 'bandpass', 520 + Math.random() * 180, 4, 0.2 + 0.4 * s, 0.045, 0, 0.001);
    this.hit(this.soft, 'bandpass', 1500 + Math.random() * 400, 3, 0.1 * s, 0.02, 0, 0.001);
  }

  /** Leaving the ground: the coilovers top out against their stops with a
   *  clack and a ringing spring, and a rush of air. */
  takeoff(strength: number): void {
    const s = clamp01(strength);
    // Air first, so a full voice list still keeps the rush.
    this.hit(this.soft, 'bandpass', 650 + 500 * s, 0.7, 0.1 + 0.22 * s, 0.45 + 0.3 * s, 0, 0.12);
    this.hit(this.soft, 'bandpass', 760 + Math.random() * 120, 6, 0.22 + 0.3 * s, 0.05, 0, 0.001);
    this.hit(this.deep, 'lowpass', 170, 1, 0.12 + 0.25 * s, 0.08, 0.008, 0.003);
    this.hit(this.soft, 'bandpass', 330 + Math.random() * 60, 22, 0.25 + 0.35 * s, 0.28, 0.012, 0.002);
  }

  /** Coming down from a jump: a heavier hit the faster it sinks. The body's
   *  weight with a crack on top, the axles reaching their stops one after the
   *  other, then the frame and everything loose on it, and dirt thrown up. */
  landing(strength: number): void {
    const s = clamp01(strength);
    const hard = s * s;
    // The weight: deeper and longer the harder it lands.
    this.hit(this.deep, 'lowpass', 120 - 50 * s, 0.9, 0.25 + 0.9 * s, 0.16 + 0.38 * s, 0, 0.004);
    // The crack of it: barely there on a hop, sharp on a big one.
    this.hit(this.soft, 'bandpass', 1300 + Math.random() * 300, 1.4, 0.04 + 0.42 * hard, 0.04, 0, 0.001);
    if (s > 0.35) {
      // Front axle on its stops, then the rear (the bug pitches through).
      this.clunkAt(s, 0);
      this.clunkAt(s * 0.85, 0.05 + 0.04 * (1 - s));
    }
    // A boom under it all for the big ones.
    if (s > 0.55) this.hit(this.deep, 'lowpass', 55, 1.6, (s - 0.45) * 1.3, 0.45, 0.004, 0.01);
    this.hit(this.ticks, 'bandpass', 950, 1.2, 0.18 + 0.6 * s, 0.25 + 0.45 * s, 0.025, 0.01);
    this.hit(this.ticks, 'bandpass', 2300, 2, 0.06 + 0.3 * s, 0.2 + 0.3 * s, 0.07, 0.01);
    // Dirt and stones thrown up, pattering down.
    if (s > 0.25) this.hit(this.soft, 'highpass', 2400, 0.7, 0.05 + 0.12 * s, 0.3 + 0.3 * s, 0.05, 0.03);
  }

  /** A bump-stop knock, `delay` seconds from now (part of a landing). */
  private clunkAt(strength: number, delay: number): void {
    this.hit(this.deep, 'lowpass', 200, 1.2, 0.3 + 0.4 * strength, 0.07, delay, 0.002);
    this.hit(this.soft, 'bandpass', 560 + Math.random() * 160, 4, 0.15 + 0.3 * strength, 0.045, delay, 0.001);
  }

  /** Where each level is heading: asked for every frame, scheduled only when it changes. */
  private targets = new Map<AudioParam, number>();

  private set(param: AudioParam, value: number, tau: number): void {
    if (this.targets.get(param) === value) return;
    this.targets.set(param, value);
    param.setTargetAtTime(value, this.ctx.currentTime, tau);
  }

  /** Call once per frame while driving. `surfaceKind` is a surface name, for the
   *  tone of the thumps; without it each wheel's own surface is used. */
  update(dt: number, car: OffroadCar, surfaceKind?: string): OffroadFrame | null {
    if (!this.active || this.disposed) return null;
    const frame = this.events.update(dt, car);
    for (const e of frame.events) {
      if (e.type === 'thump') {
        const name = surfaceKind ?? car.wheels[e.wheel!].surface?.name ?? '';
        const tone = /sand|mud|peat|snow|grass|moss|slush/.test(name) ? 0.75 : /rock|stone|tarmac|concrete/.test(name) ? 1.3 : 1;
        this.thump(e.strength, tone);
      } else if (e.type === 'clunk') this.clunk(e.strength);
      else if (e.type === 'takeoff') this.takeoff(e.strength);
      else if (e.type === 'landing') this.landing(e.strength);
    }
    this.levels(frame.rattle, frame.chatter, frame.chatterHz, frame.whoosh, car.speed);
    return frame;
  }

  /** The three steady layers. */
  levels(rattle: number, chatter: number, chatterHz: number, whoosh: number, speed: number): void {
    this.set(this.rattle.gain.gain, 0.55 * rattle, 0.09);
    this.set(this.rattle.filter.frequency, 850 + 800 * rattle, 0.2);
    this.set(this.chatter.gain.gain, 0.5 * chatter, 0.07);
    this.set(this.beat.frequency, chatterHz || 20, 0.1);
    this.set(this.whoosh.gain.gain, 0.24 * whoosh, whoosh > 0 ? 0.12 : 0.05);
    this.set(this.whoosh.filter.frequency, 300 + Math.min(40, speed) * 14, 0.2);
  }

  /** Off while paused and in menus; nothing carries over when it comes back. */
  setActive(on: boolean): void {
    if (on === this.active || this.disposed) return;
    this.active = on;
    this.events.reset();
    this.set(this.bus.gain, on ? 1 : 0, 0.04);
    if (!on) {
      this.levels(0, 0, 0, 0, 0);
      // Let the fade finish before cutting what is still sounding or queued.
      const at = this.ctx.currentTime + 0.2;
      for (const v of this.voices) v.stop(at);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const v of this.voices) {
      v.onended = null;
      v.stop();
      v.disconnect();
    }
    this.voices.clear();
    for (const l of [this.rattle, this.whoosh, this.chatter]) {
      l.source.stop();
      l.source.disconnect();
      l.filter.disconnect();
      l.gain.disconnect();
    }
    this.beat.stop();
    this.beat.disconnect();
    this.beatDepth.disconnect();
    this.chatterBeat.disconnect();
    this.bus.disconnect();
  }
}
