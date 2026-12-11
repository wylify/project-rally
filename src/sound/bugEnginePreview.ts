// Dev page (bug-engine.html): hear each Baja Bug voice by hand, in a rev sweep,
// or on a pretend drive through the gears. The game uses B.

import workletUrl from './bugEngine.worklet.ts?worker&url';
import type { BugMessage } from './bugEngine.worklet';
import { BugVoice } from './bugDsp';
import { BUG_VOICES } from './bugProfiles';
import { engineProfile } from './profiles';
import type { EngineProfile } from './profiles';
import type { EngineState } from './engineDsp';

// From vehicle.ts and trail/vehicle.ts: the bug's revs and gearing.
const IDLE = 950;
const REDLINE = 6800;
const RATIOS = [0, 0, 3.4, 2.25, 1.65, 1.3, 1.06, 0.88];
const FINAL_DRIVE = 6.87;
const RADIUS = 0.51;

const VOICES: { id: string; name: string; blurb: string; profile: EngineProfile }[] = [
  ...BUG_VOICES,
  { id: 'today', name: 'Today (reference)', blurb: 'A rally turbo four (Kestrel), for comparison. Not a candidate.', profile: engineProfile('kestrel') },
];

type Mode = 'manual' | 'sweep' | 'drive';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const throttleInput = $('throttle') as HTMLInputElement;
const volumeInput = $('volume') as HTMLInputElement;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

interface Engine {
  send(m: BugMessage): void;
  dispose(): void;
}

let ctx: AudioContext | null = null;
let master: GainNode;
let input: ChannelSplitterNode;
let loaded: Promise<boolean> | null = null;
let engine: Engine | null = null;
let voice = VOICES[0];
let mode: Mode = 'manual';
let muted = false;
let playing = false;
/** Bumped by every start and stop, so a slow start can't outlive a stop. */
let generation = 0;
const count = { made: 0, freed: 0, bangs: 0 };

/** The engine's part of the game's graph (audio.ts), chase camera. */
function context(): AudioContext {
  if (ctx) return ctx;
  ctx = new AudioContext({ latencyHint: 'balanced' });
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.knee.value = 8;
  limiter.ratio.value = 6;
  limiter.attack.value = 0.004;
  limiter.release.value = 0.18;
  master = ctx.createGain();
  master.gain.value = 0;
  limiter.connect(master).connect(ctx.destination);
  input = ctx.createChannelSplitter(2);
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.Q.value = 0.5;
  tone.frequency.value = 9000;
  const exhaust = ctx.createGain();
  exhaust.gain.value = 0.85;
  const close = ctx.createGain();
  close.gain.value = 0.7;
  input.connect(tone, 0);
  tone.connect(exhaust).connect(limiter);
  input.connect(close, 1);
  close.connect(limiter);
  return ctx;
}

async function makeEngine(c: AudioContext, profile: EngineProfile): Promise<Engine> {
  loaded ??= c.audioWorklet
    ? c.audioWorklet.addModule(workletUrl).then(
        () => true,
        (e) => (console.warn('Engine worklet unavailable, using the fallback', e), false),
      )
    : Promise.resolve(false);
  count.made++;
  if (await loaded) {
    const node = new AudioWorkletNode(c, 'bug-engine', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { profile } });
    node.connect(input);
    node.port.onmessage = (e: MessageEvent<{ bang?: number; disposed?: boolean }>) => {
      if (e.data.bang) count.bangs++;
      if (e.data.disposed) {
        count.freed++;
        node.port.close();
      }
    };
    return {
      send: (m) => node.port.postMessage(m),
      dispose: () => {
        node.port.postMessage({ type: 'dispose' } satisfies BugMessage);
        node.disconnect();
      },
    };
  }
  // Plain http on another machine has no worklet: run on the main thread.
  const dsp = new BugVoice(c.sampleRate, profile);
  const node = c.createScriptProcessor(1024, 0, 2);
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
    if (dsp.takeBang()) count.bangs++;
  };
  node.connect(input);
  return {
    send: (m) => {
      if (m.type === 'state') dsp.setState(m.state);
      else if (m.type !== 'dispose') dsp.event(m);
    },
    dispose: () => {
      node.onaudioprocess = null;
      node.disconnect();
      count.freed++;
    },
  };
}

function level(): void {
  if (!ctx) return;
  master.gain.setTargetAtTime(playing && !muted ? Number(volumeInput.value) * 0.8 : 0, ctx.currentTime, 0.03);
}

/** Plays the chosen voice, replacing whatever is sounding. */
async function start(): Promise<void> {
  const mine = ++generation;
  const c = context();
  await c.resume();
  const next = await makeEngine(c, voice.profile);
  if (mine !== generation) {
    next.dispose();
    return;
  }
  engine?.dispose();
  engine = next;
  playing = true;
  level();
  paint();
}

function stop(): void {
  const mine = ++generation;
  playing = false;
  level();
  const old = engine;
  engine = null;
  restart(mode);
  paint();
  // Let the level fade before cutting the node loose. (No node yet if a start
  // is still on its way; it drops its own, and the context still sleeps.)
  setTimeout(() => {
    old?.dispose();
    setTimeout(() => {
      if (mine === generation) void ctx?.suspend();
    }, 150);
  }, 150);
}

// ------------------------------------------------------------ what the car does

const car = { rpm: IDLE, speed: 0, gear: 2, shift: 0, throttle: 0, unloaded: true, t: 0, phase: 0 };

function restart(m: Mode): void {
  mode = m;
  Object.assign(car, { rpm: IDLE, speed: 0, gear: 2, shift: 0, throttle: 0, unloaded: true, t: 0, phase: 0 });
  if (m !== 'manual') throttleInput.value = '0';
}

/** Engine on its own: revs chase the throttle, quicker up than down. */
function freeRev(dt: number, throttle: number): void {
  const target = IDLE + throttle * (REDLINE - IDLE);
  const rate = target > car.rpm ? 3.2 : 1.8;
  car.rpm += (target - car.rpm) * Math.min(1, dt * rate);
  car.throttle = throttle;
  car.unloaded = true;
  car.speed = 0;
}

/** Idle, pull to the limiter, hold, lift off (pops), settle. */
function sweep(dt: number): void {
  const t = car.t % 11;
  car.unloaded = true;
  car.speed = 0;
  if (t < 2.5) {
    car.throttle = 0;
    car.rpm += (IDLE - car.rpm) * Math.min(1, dt * 6);
  } else if (t < 6.5) {
    car.throttle = 1;
    car.rpm = Math.min(REDLINE, IDLE + (REDLINE - IDLE) * ((t - 2.5) / 3.2));
  } else {
    car.throttle = 0;
    car.rpm = IDLE + (car.rpm - IDLE) * Math.exp(-dt * 0.9);
  }
  throttleInput.value = String(car.throttle);
}

/** Pull away, up through the gears, lift, a jump, then brake to a stop. */
function drive(dt: number): void {
  const t = car.t;
  let throttle = 0;
  let brake = 0;
  let air = false;
  if (car.phase === 0) {
    if (t > 2.5) car.phase = 1;
  } else if (t < 14) throttle = 1;
  else if (t < 16) throttle = 0;
  else if (t < 20) {
    throttle = 1;
    air = t > 18 && t < 18.9;
  } else {
    brake = 9;
    if (car.speed < 0.2 && t > 24) {
      car.t = 0;
      car.phase = 0;
      car.speed = 0;
    }
  }

  const ratio = RATIOS[car.gear] * FINAL_DRIVE;
  if (!air) {
    const push = car.shift > 0 ? 0 : throttle * (0.7 + RATIOS[car.gear] * 1.7);
    car.speed = Math.max(0, car.speed + (push - brake - 0.0022 * car.speed * car.speed - (throttle ? 0 : 1)) * dt);
  }
  let target = (car.speed / RADIUS) * ratio * (60 / (Math.PI * 2));
  // Clutch slip pulling away.
  const slip = IDLE + throttle * 3800;
  if (car.speed < 9 && target < slip) target = slip + (target - slip) * clamp(car.speed / 9, 0, 1);
  target = clamp(target, IDLE, REDLINE);
  car.rpm += (target - car.rpm) * Math.min(1, dt * (car.shift > 0 ? 14 : 25));

  const before = car.gear;
  if (car.shift > 0) car.shift -= dt;
  else if (car.rpm > REDLINE - 800 && car.gear < RATIOS.length - 1 && !air) {
    car.gear++;
    car.shift = 0.16;
  } else if (car.rpm < 3600 && car.gear > 2) {
    car.gear--;
    car.shift = 0.12;
  }
  if (car.gear !== before) engine?.send({ type: 'shift', up: car.gear > before });

  car.throttle = car.shift > 0 && throttle ? 0.4 : throttle;
  car.unloaded = air || car.shift > 0;
  throttleInput.value = String(throttle);
}

let last = performance.now();
let air = 0;
setInterval(() => {
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (playing && engine) {
    car.t += dt;
    if (mode === 'manual') freeRev(dt, Number(throttleInput.value));
    else if (mode === 'sweep') sweep(dt);
    else drive(dt);
    // In the air the engine flares, as in the game.
    air = mode === 'drive' && car.t > 18 && car.t < 18.9 ? car.throttle * 1100 : 0;
    const scale = voice.profile.rpmScale;
    const state: EngineState = {
      rpm: (car.rpm + air) * scale,
      throttle: car.throttle,
      speed: car.speed,
      redline: REDLINE * scale,
      launch: false,
      damage: 0,
      unloaded: car.unloaded,
    };
    engine.send({ type: 'state', state });
  }
  $('state').textContent = [
    playing ? `playing ${voice.name} · ${mode}${muted ? ' · MUTED' : ''}` : 'stopped (press a voice)',
    `rpm ${Math.round((car.rpm + (playing ? air : 0)) * voice.profile.rpmScale)} · throttle ${car.throttle.toFixed(2)}` +
      (mode === 'drive' ? ` · gear ${car.gear - 1} · ${Math.round(car.speed * 3.6)} km/h` : ''),
    `context ${ctx ? `${ctx.state} ${ctx.sampleRate} Hz` : 'not started'} · engines alive ${count.made - count.freed} (made ${count.made}, freed ${count.freed}) · bangs ${count.bangs}`,
  ].join('\n');
}, 16);

// ------------------------------------------------------------ controls

function paint(): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-voice]')) b.setAttribute('aria-pressed', String(b.dataset.voice === voice.id));
  for (const m of ['manual', 'sweep', 'drive']) $(m).setAttribute('aria-pressed', String(m === mode));
  $('mute').setAttribute('aria-pressed', String(muted));
}

for (const v of VOICES) {
  const row = document.createElement('div');
  row.className = 'voice';
  const b = document.createElement('button');
  b.textContent = v.name;
  b.dataset.voice = v.id;
  b.onclick = () => {
    voice = v;
    paint();
    void start();
  };
  const label = document.createElement('span');
  label.textContent = v.blurb;
  row.append(b, label);
  $('voices').append(row);
}

for (const m of ['manual', 'sweep', 'drive'] as const) {
  $(m).onclick = () => {
    restart(m);
    paint();
    if (!playing) void start();
  };
}
throttleInput.oninput = () => {
  // Touching the slider takes over from a sweep or drive.
  if (mode === 'manual') return;
  const held = throttleInput.value;
  const rpm = car.rpm;
  restart('manual');
  car.rpm = rpm;
  throttleInput.value = held;
  paint();
};
volumeInput.oninput = level;
$('stop').onclick = stop;
$('mute').onclick = () => {
  muted = !muted;
  level();
  paint();
};
// Leaving the page (or a hot reload) lets the audio hardware go.
addEventListener('pagehide', () => void ctx?.close());
import.meta.hot?.dispose(() => void ctx?.close());
paint();
