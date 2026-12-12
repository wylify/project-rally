// The game's sound, all synthesised. The engine and exhaust run sample by sample
// on the audio thread (sound/engineDsp.ts, with sound/bugDsp.ts on top for the
// Baja Bug); tyres, weather and crashes are in
// sound/world.ts. This file wires them together, mixes them for the camera in
// use and turns what the car is doing into sound events.

import workletUrl from './sound/engine.worklet.ts?worker&url';
import { BugVoice } from './sound/bugDsp';
import type { EngineEvent, EngineState } from './sound/engineDsp';
import type { BangMessage, EngineMessage } from './sound/engine.worklet';
import { Trackside } from './sound/trackside';
import type { TracksideFrame } from './sound/trackside';
import { engineProfile } from './sound/profiles';
import { WorldSound, groundOf } from './sound/world';
import { OffroadAudio, RALLY_RIDE, TRAIL_RIDE } from './sound/offroad';
import type { Ground } from './sound/world';
import type { CamMode } from './camera';
import type { Vehicle } from './vehicle';

export interface AudioScene {
  /** On the start line, revving against launch control. */
  launch: boolean;
  handbrake: boolean;
  camera: CamMode;
  wet: number;
  precip: 'rain' | 'snow' | null;
  /** 0..1 engine damage that should be heard. */
  engineDamage: number;
  trackside: TracksideFrame;
}

/** Each 0..1. */
export interface Volumes {
  master: number;
  engine: number;
  effects: number;
}

/** Exhaust level, exhaust brightness (Hz), close-up level, echo send. */
/** The audio buffer: 'interactive' is the smallest (~10 ms), and any hold-up on
 *  the audio thread empties it into a click; 'balanced' leaves some room, at a
 *  delay too small to hear behind the engine. */
const LATENCY: AudioContextLatencyCategory = 'balanced';

const MIX: Record<CamMode, [number, number, number, number]> = {
  chase: [0.85, 9000, 0.7, 0.16],
  far: [0.68, 6500, 0.45, 0.28],
  close: [0.92, 11000, 0.85, 0.12],
  bonnet: [0.55, 2600, 1.5, 0.07],
};

export class CarAudio {
  private ctx: AudioContext | null = null;
  /** Jumps, landings, bushes and cacti, and on a trail the rough ride too
   *  (src/sound/offroad.ts). Null until sound starts. */
  private offroad: OffroadAudio | null = null;
  private offroadOn = false;
  private worldGain: GainNode | null = null;
  private volumeGain!: GainNode;
  private exhaustTone!: BiquadFilterNode;
  private exhaustGain!: GainNode;
  private closeGain!: GainNode;
  private engineVolume!: GainNode;
  /** Dips the engine for a moment so a crash comes through. */
  private duck!: GainNode;
  private effectsVolume!: GainNode;
  private slapSend!: GainNode;
  private longSend!: GainNode;
  /** The hollow ring of halls and rock sheds; made the first time one is entered. */
  private hollowSend: GainNode | null = null;
  private limiterNode: DynamicsCompressorNode | null = null;
  private echoIn!: GainNode;
  private trackside: Trackside | null = null;
  /** Called when something bangs in the exhaust, with its strength. */
  onBang: (strength: number) => void = () => {};
  private engineIn!: ChannelSplitterNode;
  private world: WorldSound | null = null;
  private send: (m: EngineMessage) => void = () => {};
  private carId = 'kestrel';
  private volumes: Volumes = { master: 1, engine: 1, effects: 1 };
  private active = false;
  private suspendTimer = 0;
  muted = false;

  // What the car was doing last frame, to spot changes.
  private gear = 2;
  private exhaustEchoVolume!: GainNode;
  private airTime = 0;
  private fallSpeed = 0;
  private handbrake = false;
  private compression = [0, 0, 0, 0];
  private knockCooldown = 0;
  private crashedAt = -1;
  private crashLoudness = 0;

  /** Weak devices (ULTRA LOW): mix at 24 kHz, half the work for the engine
   *  synth and half the memory for the noise loops. Read when sound starts. */
  lowRate = false;

  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    let ctx: AudioContext;
    try {
      ctx = new AudioContext(this.lowRate ? { latencyHint: LATENCY, sampleRate: 24000 } : { latencyHint: LATENCY });
    } catch {
      // Not every browser takes a chosen rate.
      ctx = new AudioContext({ latencyHint: LATENCY });
    }
    this.ctx = ctx;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 8;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.18;
    this.limiterNode = limiter;
    this.volumeGain = ctx.createGain();
    this.volumeGain.gain.value = 0;
    limiter.connect(this.volumeGain).connect(ctx.destination);

    this.engineVolume = ctx.createGain();
    this.effectsVolume = ctx.createGain();
    this.duck = ctx.createGain();
    this.duck.connect(limiter);
    this.engineVolume.connect(this.duck);
    this.effectsVolume.connect(limiter);

    // Two echoes, mixed by where the car is: slaps off trees and walls, and
    // the longer roll of a canyon.
    this.echoIn = ctx.createGain();
    const echo = (buffer: AudioBuffer) => {
      const send = ctx.createGain();
      send.gain.value = 0;
      const verb = ctx.createConvolver();
      verb.buffer = buffer;
      this.echoIn.connect(send).connect(verb).connect(limiter);
      return send;
    };
    this.slapSend = echo(this.echoImpulse(ctx, 1.1, 6.5, 0.03, [[0.085, 0.55], [0.2, 0.3]]));
    this.longSend = echo(this.echoImpulse(ctx, 2.8, 4.5, 0.09, [[0.26, 0.5], [0.49, 0.36], [0.83, 0.22]]));

    this.exhaustTone = ctx.createBiquadFilter();
    this.exhaustTone.type = 'lowpass';
    this.exhaustTone.Q.value = 0.5;
    this.exhaustGain = ctx.createGain();
    this.closeGain = ctx.createGain();
    this.engineIn = ctx.createChannelSplitter(2);
    this.engineIn.connect(this.exhaustTone, 0);
    this.exhaustTone.connect(this.exhaustGain).connect(this.engineVolume);
    this.engineIn.connect(this.closeGain, 1);
    this.closeGain.connect(this.engineVolume);
    // Echo is taken after the volume controls.
    const exhaustEcho = ctx.createGain();
    this.exhaustGain.connect(exhaustEcho);
    this.exhaustEchoVolume = exhaustEcho;
    exhaustEcho.connect(this.echoIn);

    const worldGain = ctx.createGain();
    worldGain.gain.value = 0.6;
    worldGain.connect(this.effectsVolume);
    // Crashes skip the steady layers' trim, and echo off the surroundings.
    const crash = ctx.createGain();
    crash.gain.value = 0.7;
    crash.connect(this.effectsVolume);
    crash.connect(this.echoIn);
    this.world = new WorldSound(ctx, worldGain, crash);
    this.worldGain = worldGain;
    this.setOffroad(this.offroadOn);
    this.trackside = new Trackside(ctx, this.effectsVolume);

    void this.startEngine(ctx);
    this.applyVolume();
  }

  /** The engine runs in an AudioWorklet; without one (plain http) on the main thread. */
  private async startEngine(ctx: AudioContext): Promise<void> {
    if (ctx.audioWorklet) {
      try {
        await ctx.audioWorklet.addModule(workletUrl);
        const node = new AudioWorkletNode(ctx, 'rally-engine', {
          numberOfInputs: 0,
          outputChannelCount: [2],
          processorOptions: { profile: engineProfile(this.carId) },
        });
        node.connect(this.engineIn);
        node.port.onmessage = (e: MessageEvent<BangMessage>) => this.onBang(e.data.bang);
        this.send = (m) => node.port.postMessage(m);
        return;
      } catch (e) {
        console.warn('Engine worklet unavailable, using the fallback', e);
      }
    }
    const dsp = new BugVoice(ctx.sampleRate, engineProfile(this.carId));
    const node = ctx.createScriptProcessor(1024, 0, 2);
    const a = new Float32Array(128);
    const b = new Float32Array(128);
    node.onaudioprocess = (e) => {
      const left = e.outputBuffer.getChannelData(0);
      const right = e.outputBuffer.getChannelData(1);
      for (let i = 0; i < left.length; i += 128) {
        dsp.process(a, b);
        left.set(a, i);
        right.set(b, i);
      }
      const bang = dsp.takeBang();
      if (bang) this.onBang(bang);
    };
    node.connect(this.engineIn);
    this.send = (m) => (m.type === 'state' ? dsp.setState(m.state) : dsp.event(m));
  }

  /** Inside a hall or a shed: close, dense and boomy, with a few quick returns off the walls and roof. */
  private hollowImpulse(ctx: AudioContext): AudioBuffer {
    const seconds = 1.25;
    const len = Math.round(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = Math.round(ctx.sampleRate * 0.008); i < len; i++) {
        const t = i / ctx.sampleRate;
        // Dull (a one-pole low pass), fast to build and to fade: a big empty shell.
        lp += ((Math.random() * 2 - 1) - lp) * 0.32;
        d[i] = lp * Math.exp(-t * 4.6) * Math.min(1, t * 90) * 0.22;
      }
      for (const [sec, amp] of [[0.011, 0.6], [0.019, 0.5], [0.031, 0.42], [0.047, 0.34], [0.068, 0.26], [0.093, 0.2]]) {
        const at = Math.round(sec * (ch ? 1.13 : 1) * ctx.sampleRate);
        for (let i = 0; i < 70 && at + i < len; i++) d[at + i] += (Math.random() * 2 - 1) * amp * (1 - i / 70) * 0.5;
      }
    }
    return buf;
  }

  /** An outdoor echo: a decaying wash with a few distinct returns. */
  private echoImpulse(ctx: AudioContext, seconds: number, fall: number, gap: number, slaps: number[][]): AudioBuffer {
    const len = Math.round(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = Math.round(ctx.sampleRate * gap); i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-fall * i) / len) * 0.1;
      for (const [sec, amp] of slaps) {
        // The two ears hear each return at slightly different times.
        const at = Math.round(sec * (ch ? 1.18 : 1) * ctx.sampleRate);
        for (let i = 0; i < 90 && at + i < len; i++) d[at + i] += (Math.random() * 2 - 1) * amp * (1 - i / 90);
      }
    }
    return buf;
  }

  setCar(id: string): void {
    if (id === this.carId) return;
    this.carId = id;
    this.send({ type: 'profile', profile: engineProfile(id) });
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.applyVolume();
  }

  setVolumes(v: Volumes): void {
    this.volumes = { ...v };
    this.applyVolume();
  }

  /** The off-road ride (a trail run) or a rally car's. */
  setOffroad(on: boolean): void {
    this.offroadOn = on;
    const ride = on ? TRAIL_RIDE : RALLY_RIDE;
    if (this.offroad && this.offroad.ride !== ride) {
      this.offroad.dispose();
      this.offroad = null;
    }
    if (!this.offroad && this.ctx && this.worldGain) {
      this.offroad = new OffroadAudio(this.ctx, this.worldGain, this.effectsVolume, ride);
      // A landing pushes the engine back for a moment, like a crash does, so
      // it is heard through the master limiter.
      this.offroad.onJump = (kind, strength) => this.duckFor(kind === 'landing' ? 0.25 + 0.55 * strength : 0.15 * strength, 0.1 + 0.2 * strength);
      this.offroad.setActive(this.active);
    }
  }

  /** After a teleport (a reset): no false landing. */
  resetOffroad(): void {
    this.offroad?.events.reset();
  }

  /** Silent in menus, while paused and when the tab is hidden. */
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.offroad?.setActive(on);
    this.active = on;
    const ctx = this.ctx;
    if (!ctx) return;
    clearTimeout(this.suspendTimer);
    if (on) void ctx.resume();
    else {
      this.world?.silence();
      this.trackside?.silence();
      // Let the fade finish, then stop the audio thread to save power.
      this.suspendTimer = window.setTimeout(() => void ctx.suspend(), 400);
    }
    this.applyVolume();
  }

  private applyVolume(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { master, engine, effects } = this.volumes;
    const t = ctx.currentTime;
    this.volumeGain.gain.setTargetAtTime(this.muted || !this.active ? 0 : master * 0.8, t, 0.04);
    this.engineVolume.gain.setTargetAtTime(engine, t, 0.04);
    this.exhaustEchoVolume.gain.setTargetAtTime(engine, t, 0.04);
    this.effectsVolume.gain.setTargetAtTime(effects, t, 0.04);
  }

  private event(e: EngineEvent): void {
    this.send(e);
  }

  /** Call once per frame while driving. */
  update(dt: number, car: Vehicle, scene: AudioScene): void {
    const ctx = this.ctx;
    if (!ctx || !this.world) return;
    const t = ctx.currentTime;

    // Gear changes.
    if (car.gear !== this.gear) {
      if (car.gear >= 2 && this.gear >= 2 && car.speed > 2) this.event({ type: 'shift', up: car.gear > this.gear });
      else this.event({ type: 'engage' });
      this.gear = car.gear;
    }

    const ground: Ground[] = [];
    let slide = 0;
    let knock = 0;
    for (let i = 0; i < 4; i++) {
      const w = car.wheels[i];
      const rise = (w.compression - this.compression[i]) / Math.max(dt, 1 / 240);
      this.compression[i] = w.compression;
      if (!w.contact || !w.surface) continue;
      ground.push(groundOf(w.surface.name));
      slide = Math.max(slide, w.slide);
      if (car.speed > 10) knock = Math.max(knock, rise);
    }

    // Jumps: the engine flares in the air and the car thumps down.
    this.knockCooldown -= dt;
    if (car.airborne) {
      this.airTime += dt;
      this.fallSpeed = Math.max(0, -car.v.y);
    } else {
      if (this.airTime > 0.3) {
        // (The jump sounds of sound/offroad.ts are the landing.)
        if (!this.offroad) this.world.thump(0.2 + this.fallSpeed / 10);
        this.knockCooldown = 0.6;
      } else if (knock > 3.2 && this.knockCooldown <= 0) {
        // (The buggy's rough ride makes its own knocks.)
        if (!this.offroad?.ride.rough) this.world.thump((knock - 2.5) / 8);
        this.knockCooldown = 0.8;
      }
      this.airTime = 0;
    }

    if (scene.handbrake && !this.handbrake && car.speed > 3) this.world.handbrake();
    this.handbrake = scene.handbrake;

    const state: EngineState = {
      rpm: (car.rpm + (car.airborne ? car.throttleOut * 1100 : 0)) * engineProfile(this.carId).rpmScale,
      throttle: car.throttleOut,
      speed: car.speed,
      redline: car.params.redline * engineProfile(this.carId).rpmScale,
      launch: scene.launch,
      damage: scene.engineDamage,
      unloaded: car.airborne || car.shiftTimer > 0,
    };
    this.send({ type: 'state', state });

    const [level, bright, close, echo] = MIX[scene.camera];
    this.exhaustGain.gain.setTargetAtTime(level, t, 0.1);
    this.exhaustTone.frequency.setTargetAtTime(bright, t, 0.1);
    this.closeGain.gain.setTargetAtTime(close, t, 0.1);
    this.trackside?.update(dt, scene.trackside);
    this.offroad?.update(dt, car);
    const around = this.trackside!.echo;
    // The camera sets how much echo you hear; the place sets which kind.
    this.slapSend.gain.setTargetAtTime(echo * around.slap * 1.1, t, 0.5);
    this.longSend.gain.setTargetAtTime(echo * around.long * 1.4, t, 0.8);
    if (around.hollow > 0.01 && !this.hollowSend) {
      const send = ctx.createGain();
      send.gain.value = 0;
      const verb = ctx.createConvolver();
      verb.buffer = this.hollowImpulse(ctx);
      this.echoIn.connect(send).connect(verb).connect(this.limiterNode!);
      this.hollowSend = send;
    }
    this.hollowSend?.gain.setTargetAtTime(around.hollow * (0.55 + echo * 1.6), t, 0.1);

    this.world.update({
      speed: car.speed,
      ground,
      slide,
      wet: scene.wet,
      rain: scene.precip === 'rain',
      scrape: car.bodyScrape,
    });
  }

  /** `volume` below 1 is for light things knocked over. */
  impact(strength: number, volume = 1): void {
    const ctx = this.ctx;
    if (!ctx || !this.world || strength < 2) return;
    // Even a modest knock should be felt; 12 m/s and up is the full crash.
    const severity = Math.min(1, 0.2 + (strength - 2) / 12);
    // Grinding along a wall is one crash, not dozens on top of each other.
    const loudness = severity * volume;
    if (ctx.currentTime - this.crashedAt < 0.18 && loudness <= this.crashLoudness) return;
    this.crashedAt = ctx.currentTime;
    this.crashLoudness = loudness;
    this.world.impact(severity, volume);
    const t = ctx.currentTime;
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setTargetAtTime(1 - 0.6 * loudness, t, 0.008);
    this.duck.gain.setTargetAtTime(1, t + 0.12 + 0.2 * severity, 0.18);
  }

  /** Pull the engine down by `depth` (0..1) and let it come back after `hold` s. */
  private duckFor(depth: number, hold: number): void {
    const ctx = this.ctx;
    if (!ctx || depth <= 0) return;
    const t = ctx.currentTime;
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setTargetAtTime(1 - Math.min(0.8, depth), t, 0.01);
    this.duck.gain.setTargetAtTime(1, t + hold, 0.15);
  }

  /** A wheel over a rail: `wheel` 0..3 picks the side it is heard on. */
  clank(strength: number, wheel: number): void {
    this.world?.clank(strength, wheel % 2 ? 0.3 : -0.3);
  }

  /** A barrel or a cone struck. */
  boom(strength: number): void {
    this.world?.boom(strength);
  }

  glass(): void {
    this.world?.glass();
  }
}
