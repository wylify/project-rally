// The trail buggy off road: suspension thumps, bump-stop clunks, take-offs and
// landings, a tube-frame rattle, washboard chatter and wind in the air. Rally
// cars take the take-offs, landings, bushes and cacti from it (RALLY_RIDE), over
// their own road sound. Everything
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
  /** Size of the bush the car is pushing through, 0 when none. */
  inBush?: number;
}

/** Cactus hits waiting for the sound (cactus.ts knocks them; strength 0..1). */
const cactusHits: number[] = [];

/** A cactus was knocked over: OffroadAudio plays it on its next update. */
export function cactusKnock(strength: number): void {
  if (cactusHits.length < 4) cactusHits.push(strength);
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
  landingAir: 0.18, // s with all wheels off (a hop that got a take-off sound lands with one too)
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

/** How a car's suspension and body sound. */
export interface Ride {
  /** Thumps, clunks, rattle, washboard and wind (the buggy off road). */
  rough: boolean;
  /** All wheels off this long: a take-off, and a landing after it (s). */
  takeoffAir: number;
  landingAir: number;
  /** Pitch of the body thud, and of the springs (×). */
  weight: number;
  spring: number;
  /** How long springs and thud ring on (×). */
  ring: number;
  /** Bushing creak and loose bits rattling (×). */
  creak: number;
  loose: number;
}

export const TRAIL_RIDE: Ride = { rough: true, takeoffAir: T.takeoffAir, landingAir: T.landingAir, weight: 1, spring: 1, ring: 1, creak: 1, loose: 1 };
/** A rally car: heavier (a lower thud) and stiffer (tighter, shorter springs,
 *  less creak and rattle). It skips over more crests than it should hear. */
export const RALLY_RIDE: Ride = { rough: false, takeoffAir: 0.18, landingAir: 0.22, weight: 0.85, spring: 1.18, ring: 0.65, creak: 0.7, loose: 0.6 };
/** Jump and landing sounds over the rest of the off-road sounds (×). */
const JUMP_GAIN = 3.2;
/** Extra one-shot voices a jump or landing may use past `maxVoices`. */
const JUMP_VOICES = 16;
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

  constructor(private ride: { takeoffAir: number; landingAir: number } = T) {}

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
      if (this.primed && !this.launched && this.airTime >= this.ride.takeoffAir) {
        this.launched = true;
        const strength = clamp01(0.15 + clamp01(car.speed / 30) * 0.55 + clamp01(this.launch / 5) * 0.4);
        frame.events.push({ type: 'takeoff', strength });
      }
    } else {
      if (this.primed && this.airTime >= this.ride.landingAir) {
        const sink = car.v ? this.fallSpeed : 4.9 * this.airTime;
        // Mostly how fast it comes down: a long flat jump lands softer than a drop.
        const strength = clamp01(0.08 + (0.85 * sink) / T.landingFull + (this.airTime - this.ride.landingAir) * 0.12);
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
      // Count the frame a wheel leaves the ground too: over washboard the
      // wheels hop, and that drop is the other half of each ripple.
      const felt = w.contact || before > 0 ? Math.max(-4, Math.min(4, rate)) : 0;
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
      buzz += clamp01((this.reversals[i] - 14) / 10) * clamp01((rms - 0.15) / 0.6);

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
  readonly events: OffroadEvents;
  /** Most one-shot sounds sounding at once (fewer at ULTRA LOW's 24 kHz). */
  readonly maxVoices: number;
  private bus: GainNode;
  /** Jumps and landings: louder than the rest, through a limiter so a big
   *  landing can't clip. Playtest: they were too soft to hear over the engine. */
  private jumpBus: GainNode;
  private jumpLimit: DynamicsCompressorNode;
  /** Mutes the jump bus with the rest (it does not go through `bus`). */
  private jumpOn: GainNode;
  private deep: AudioBuffer;
  private soft: AudioBuffer;
  private ticks: AudioBuffer;
  /** The buggy's steady layers (none for a rally car). */
  private rough: { rattle: Loop; whoosh: Loop; chatter: Loop; beat: OscillatorNode; beatDepth: GainNode; chatterBeat: GainNode } | null = null;
  /** Leaves brushing the body while in a bush. */
  private leaves: Loop;
  private voices = new Set<AudioBufferSourceNode>();
  private active = true;
  private disposed = false;

  /** Called on each take-off and landing (0..1), so the mix can duck the
   *  engine under it, as it does for a crash. */
  onJump: ((kind: 'takeoff' | 'landing', strength: number) => void) | null = null;

  constructor(
    private ctx: AudioContext,
    out: AudioNode,
    /** Where jumps and landings go: past the steady layers' trim. */
    loud: AudioNode = out,
    readonly ride: Ride = TRAIL_RIDE,
  ) {
    this.events = new OffroadEvents(ride);
    this.maxVoices = ctx.sampleRate <= 24000 ? 8 : 14;
    this.bus = ctx.createGain();
    this.bus.connect(out);
    this.jumpLimit = ctx.createDynamicsCompressor();
    this.jumpLimit.threshold.value = -6;
    this.jumpLimit.knee.value = 6;
    this.jumpLimit.ratio.value = 6;
    this.jumpLimit.attack.value = 0.002;
    this.jumpLimit.release.value = 0.15;
    this.jumpOn = ctx.createGain();
    this.jumpLimit.connect(this.jumpOn).connect(loud);
    this.jumpBus = ctx.createGain();
    this.jumpBus.gain.value = JUMP_GAIN;
    this.jumpBus.connect(this.jumpLimit);
    ({ deep: this.deep, soft: this.soft, ticks: this.ticks } = offroadBuffers(ctx));
    this.leaves = this.loop(this.ticks, 'bandpass', 3000, 0.9, this.jumpBus);
    if (!ride.rough) return;
    const rattle = this.loop(this.ticks, 'bandpass', 1100, 1.4, this.bus);
    const whoosh = this.loop(this.soft, 'bandpass', 500, 0.6, this.bus);
    // The chatter runs through a second gain that the oscillator swings.
    const chatterBeat = ctx.createGain();
    chatterBeat.gain.value = 0.55;
    chatterBeat.connect(this.bus);
    const chatter = this.loop(this.soft, 'bandpass', 260, 1.1, chatterBeat);
    const beat = ctx.createOscillator();
    beat.type = 'triangle';
    beat.frequency.value = 20;
    const beatDepth = ctx.createGain();
    beatDepth.gain.value = 0.45;
    beat.connect(beatDepth).connect(chatterBeat.gain);
    beat.start();
    this.rough = { rattle, whoosh, chatter, beat, beatDepth, chatterBeat };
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
    this.hitTo(this.bus, this.maxVoices, buffer, type, hz, q, gain, decay, delay, attack);
  }

  /** A jump or landing sound: on the jump bus, and allowed past the voice cap
   *  (rough ground can fill it with thumps just as the car lands). */
  private jumpHit(buffer: AudioBuffer, type: BiquadFilterType, hz: number, q: number, gain: number, decay: number, delay = 0, attack = 0.004): void {
    this.hitTo(this.jumpBus, this.maxVoices + JUMP_VOICES, buffer, type, hz, q, gain, decay, delay, attack);
  }

  private hitTo(to: AudioNode, cap: number, buffer: AudioBuffer, type: BiquadFilterType, hz: number, q: number, gain: number, decay: number, delay: number, attack: number): void {
    if (gain < 0.002 || this.voices.size >= cap) return;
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
    source.connect(filter).connect(g).connect(to);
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

  /** A pitched one-shot (springs, squeaks): `f0` gliding to `f1`, with a
   *  wobble of `wobble` Hz at 7 Hz for a coil that rings. Same voice rules as
   *  `jumpHit`. */
  private tone(type: OscillatorType, f0: number, f1: number, gain: number, decay: number, delay = 0, attack = 0.003, wobble = 0): void {
    if (gain < 0.002 || this.voices.size >= this.maxVoices + JUMP_VOICES) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + attack + decay);
    let lfo: OscillatorNode | null = null;
    let depth: GainNode | null = null;
    if (wobble > 0) {
      lfo = this.ctx.createOscillator();
      lfo.frequency.value = 7 + Math.random() * 3;
      depth = this.ctx.createGain();
      depth.gain.value = wobble;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + attack + decay + 0.05);
    }
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0005, t + attack + decay);
    osc.connect(g).connect(this.jumpBus);
    const voice = osc as unknown as AudioBufferSourceNode;
    this.voices.add(voice);
    osc.onended = () => {
      this.voices.delete(voice);
      osc.disconnect();
      g.disconnect();
      lfo?.disconnect();
      depth?.disconnect();
    };
    osc.start(t);
    osc.stop(t + attack + decay + 0.05);
  }

  /** The suspension letting go (take-off, `compress` false) or soaking a
   *  landing up (`compress` true). Playtest: long noise read as air let out
   *  of a tyre, so this is pitched and short: coil springs ringing, the
   *  damper shafts knocking, a bushing creak, and on a landing the bump-stop
   *  rubber. Noise only as a few-millisecond click. `s` 0..1. */
  private suspension(s: number, compress: boolean, delay = 0): void {
    // Coil springs: a short metallic ring, two coils slightly apart.
    const R = this.ride;
    const ring = compress ? 0.06 + 0.1 * s : 0.04 + 0.08 * s;
    const f = (compress ? 170 + Math.random() * 30 : 210 + Math.random() * 30) * R.spring;
    this.tone('triangle', f, f * (compress ? 0.9 : 1.04), ring, (0.09 + 0.08 * s) * R.ring, delay, 0.002, 4);
    // The damper rod reaching the end of its travel: a dry knock.
    this.jumpHit(this.deep, 'lowpass', compress ? 300 : 360, 0.7, 0.15 + 0.25 * s, 0.035, delay + 0.01, 0.001);
    // A bushing creak, now and then: a quick rough chirp.
    // Kept faint on purpose: a hint of creak, not a squeak.
    const q = 320 + Math.random() * 160;
    this.tone('sawtooth', q, q * (compress ? 0.88 : 1.1), (0.012 + 0.02 * s) * R.creak, 0.11, delay + 0.04 + Math.random() * 0.04, 0.02, 30);
    // Bump-stop rubber squashing (landing only): a dull, short whump.
    if (compress && s > 0.3) this.tone('sine', 95 * R.weight, 60 * R.weight, 0.12 + 0.2 * s, 0.07, delay + 0.025, 0.003);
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
   *  clack and a ringing spring. (The wind comes from the air loop.) */
  takeoff(strength: number): void {
    const s = clamp01(strength);
    this.suspension(s, false);
    // Top-out clack: wheels dropping to the end of their travel.
    this.jumpHit(this.soft, 'bandpass', 760 + Math.random() * 120, 6, 0.3 + 0.4 * s, 0.035, 0, 0.001);
    this.jumpHit(this.deep, 'lowpass', 240, 1, 0.3 + 0.45 * s, 0.07, 0.006, 0.002);
  }

  /** Coming down from a jump: a heavier hit the faster it sinks. A solid thud
   *  of the weight, the axles hitting their stops one after the other, the
   *  body panels and frame clanging, a bounce, and a short rattle. */
  landing(strength: number): void {
    const s = clamp01(strength);
    const hard = s * s;
    this.suspension(s, true, 0.01);
    const R = this.ride;
    // The weight: a pitched thud that drops (felt more than heard)...
    this.tone('sine', (85 - 20 * s) * R.weight, 42 * R.weight, 0.35 + 0.6 * s, (0.14 + 0.22 * s) * R.ring, 0, 0.002);
    // ...and the part small speakers play.
    this.jumpHit(this.deep, 'lowpass', (260 + 60 * s) * R.weight, 0.9, 0.3 + 0.55 * s, 0.07 + 0.08 * s, 0.002, 0.002);
    // The crack of it: sharp, a few milliseconds.
    this.jumpHit(this.soft, 'bandpass', 1300 + Math.random() * 300, 1.4, 0.04 + 0.4 * hard, 0.025, 0, 0.001);
    if (s > 0.3) {
      // Front axle on its stops, then the rear (the bug pitches through).
      this.clunkAt(s, 0);
      this.clunkAt(s * 0.85, 0.05 + 0.04 * (1 - s));
    }
    // Sheet metal and the cage clanging: inharmonic partials, quick decay.
    const m = (0.015 + 0.04 * s) * R.loose;
    const base = 280 + Math.random() * 50;
    for (const [r, g, d] of [[1, 1, 0.07], [2.32, 0.4, 0.05]] as const) {
      this.tone('sine', base * r, base * r * 0.995, m * g, d + 0.04 * s, 0.012, 0.001);
    }
    // A bounce on the springs.
    if (s > 0.4) this.jumpHit(this.deep, 'lowpass', 200, 1, 0.12 + 0.25 * s, 0.07, 0.13 + 0.05 * s, 0.004);
    // Loose things in the car rattling: short, not a hiss.
    this.jumpHit(this.ticks, 'bandpass', 1100, 1.5, (0.12 + 0.35 * s) * R.loose, (0.08 + 0.1 * s) * R.ring, 0.03, 0.003);
    // Stones thrown up, a few knocks rather than a spray.
    if (s > 0.35) for (let n = 0; n < 3; n++) this.jumpHit(this.soft, 'bandpass', 2600 + Math.random() * 1200, 5, 0.04 + 0.06 * s, 0.015, 0.12 + Math.random() * 0.25, 0.001);
  }

  /** A bump-stop knock, `delay` seconds from now (part of a landing). */
  private clunkAt(strength: number, delay: number): void {
    this.jumpHit(this.deep, 'lowpass', 200, 1.2, 0.3 + 0.4 * strength, 0.07, delay, 0.002);
    this.jumpHit(this.soft, 'bandpass', 560 + Math.random() * 160, 1.5, 0.1 + 0.2 * strength, 0.035, delay, 0.001);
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
      // A rally car has its own road and bump sounds: only jumps here.
      if (!this.ride.rough && e.type !== 'takeoff' && e.type !== 'landing') continue;
      if (e.type === 'thump') {
        const name = surfaceKind ?? car.wheels[e.wheel!].surface?.name ?? '';
        const tone = /sand|mud|peat|snow|grass|moss|slush/.test(name) ? 0.75 : /rock|stone|tarmac|concrete/.test(name) ? 1.3 : 1;
        this.thump(e.strength, tone);
      } else if (e.type === 'clunk') this.clunk(e.strength);
      else if (e.type === 'takeoff') {
        this.takeoff(e.strength);
        this.onJump?.('takeoff', e.strength);
      } else if (e.type === 'landing') {
        this.landing(e.strength);
        this.onJump?.('landing', e.strength);
      }
    }
    this.levels(frame.rattle, frame.chatter, frame.chatterHz, frame.whoosh, car.speed);
    this.bushes(dt, car.inBush ?? 0, car.speed);
    for (const s of cactusHits) this.cactusHit(s);
    cactusHits.length = 0;
    return frame;
  }

  private wasInBush = 0;
  private bushGap = 0;

  /** Driving into and through a bush: a crash of branches and leaves on the
   *  way in, then leaves brushing the body and twigs snapping while in it. */
  private bushes(dt: number, size: number, speed: number): void {
    const s = clamp01(speed / 20) * clamp01(0.4 + 0.5 * size);
    if (size > 0 && this.wasInBush === 0 && speed > 1.5) this.bushHit(s);
    this.wasInBush = size;
    const brushing = size > 0 ? 0.25 + 0.75 * s : 0;
    this.set(this.leaves.gain.gain, 0.5 * brushing, brushing > 0 ? 0.04 : 0.12);
    this.set(this.leaves.filter.frequency, 2200 + 1800 * s, 0.1);
    if (size > 0 && speed > 1.5) {
      this.bushGap -= dt;
      if (this.bushGap <= 0) {
        this.snap(0.3 + 0.6 * s * Math.random());
        this.bushGap = 0.05 + Math.random() * (0.25 - 0.15 * s);
      }
    }
  }

  /** Into a bush: branches whipping the body, a burst of leaves, twigs breaking. */
  bushHit(strength: number): void {
    const s = clamp01(strength);
    // Branches slapping the nose and screen: dull and short.
    this.jumpHit(this.soft, 'bandpass', 700 + 300 * s, 1.2, 0.25 + 0.45 * s, 0.07, 0, 0.002);
    this.jumpHit(this.deep, 'lowpass', 220, 0.8, 0.18 + 0.3 * s, 0.06, 0.01, 0.002);
    // A burst of leaves: a rough, fast-dying rustle (not a hiss: it is chopped
    // into a few pieces).
    for (let n = 0; n < 4; n++) this.jumpHit(this.soft, 'bandpass', 2500 + Math.random() * 2500, 1.5, (0.2 + 0.35 * s) * (1 - n * 0.2), 0.04 + Math.random() * 0.04, n * 0.035 + Math.random() * 0.02, 0.004);
    // Twigs breaking.
    for (let n = 0; n < 2 + Math.round(3 * s); n++) this.snap(0.5 + 0.5 * s, 0.01 + Math.random() * 0.2);
  }

  /** Into a cactus: as loud and full as a big bush, with the trunk cracking as
   *  it gives. A heavy blow, arms and spines thrashing past the body, and the
   *  cactus hitting the ground. Not a crash (no metal, no engine duck). */
  cactusHit(strength: number): void {
    const s = clamp01(strength);
    // The thump: a dull, heavy blow on the nose.
    this.jumpHit(this.deep, 'lowpass', 150 + 60 * s, 0.9, 0.2 + 0.28 * s, 0.14 + 0.06 * s, 0, 0.002);
    // What a bush does on the way in: a slap, a burst of leaves, twigs.
    this.bushHit(s);
    // The crack of the trunk: one hard split, then smaller ones as it tears.
    this.jumpHit(this.ticks, 'bandpass', 950 + Math.random() * 200, 1.6, 0.6 + 0.5 * s, 0.05, 0.012, 0.0005);
    this.jumpHit(this.soft, 'bandpass', 1500 + Math.random() * 300, 2, 0.3 + 0.35 * s, 0.035, 0.014, 0.0005);
    for (let n = 0; n < 2 + Math.round(2 * s); n++) this.jumpHit(this.ticks, 'bandpass', 1400 + Math.random() * 1400, 2.5, 0.2 + 0.28 * s, 0.018 + Math.random() * 0.015, 0.06 + n * 0.035 + Math.random() * 0.02, 0.0005);
    // The thrash: the same rustle the bush makes while brushing the body.
    this.jumpHit(this.ticks, 'bandpass', 2200 + 1800 * s, 0.9, 0.2 + 0.3 * s, 0.45, 0.03, 0.05);
    // The crunch: soft wet flesh, a low, chopped, squelchy mush.
    for (let n = 0; n < 5; n++) this.jumpHit(this.soft, 'bandpass', 500 + Math.random() * 600, 1.8, (0.18 + 0.25 * s) * (1 - n * 0.14), 0.06 + Math.random() * 0.04, 0.04 + n * 0.035 + Math.random() * 0.015, 0.006);
    // It lands.
    this.jumpHit(this.deep, 'lowpass', 190, 1, 0.13 + 0.2 * s, 0.12, 0.36, 0.006);
  }

  /** One twig or stick snapping: a dry, very short crack. */
  private snap(strength: number, delay = 0): void {
    const s = clamp01(strength);
    this.jumpHit(this.ticks, 'bandpass', 1800 + Math.random() * 1800, 3, 0.1 + 0.22 * s, 0.012 + 0.01 * Math.random(), delay, 0.0005);
    if (s > 0.6) this.jumpHit(this.soft, 'bandpass', 900 + Math.random() * 400, 4, 0.04 + 0.06 * s, 0.02, delay + 0.003, 0.0005);
  }

  /** The three steady layers. */
  levels(rattle: number, chatter: number, chatterHz: number, whoosh: number, speed: number): void {
    const l = this.rough;
    if (!l) return;
    this.set(l.rattle.gain.gain, 0.55 * rattle, 0.09);
    this.set(l.rattle.filter.frequency, 850 + 800 * rattle, 0.2);
    this.set(l.chatter.gain.gain, 0.5 * chatter, 0.07);
    this.set(l.beat.frequency, chatterHz || 20, 0.1);
    this.set(l.whoosh.gain.gain, 0.3 * whoosh, whoosh > 0 ? 0.12 : 0.05);
    this.set(l.whoosh.filter.frequency, 300 + Math.min(40, speed) * 14, 0.2);
  }

  /** Off while paused and in menus; nothing carries over when it comes back. */
  setActive(on: boolean): void {
    if (on === this.active || this.disposed) return;
    this.active = on;
    this.events.reset();
    this.set(this.bus.gain, on ? 1 : 0, 0.04);
    this.set(this.jumpOn.gain, on ? 1 : 0, 0.04);
    if (!on) {
      this.levels(0, 0, 0, 0, 0);
      this.set(this.leaves.gain.gain, 0, 0.05);
      this.wasInBush = 0;
      cactusHits.length = 0;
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
    const r = this.rough;
    for (const l of [this.leaves, ...(r ? [r.rattle, r.whoosh, r.chatter] : [])]) {
      l.source.stop();
      l.source.disconnect();
      l.filter.disconnect();
      l.gain.disconnect();
    }
    r?.beat.stop();
    r?.beat.disconnect();
    r?.beatDepth.disconnect();
    r?.chatterBeat.disconnect();
    this.jumpBus.disconnect();
    this.jumpLimit.disconnect();
    this.jumpOn.disconnect();
    this.bus.disconnect();
  }
}
