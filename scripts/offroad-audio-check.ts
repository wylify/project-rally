// Off-road audio check: the real buggy over a test strip, its wheel states fed
// once a frame to OffroadEvents (the logic behind OffroadAudio, no sound).
//   deno run -A --unstable-sloppy-imports scripts/offroad-audio-check.ts [-v]
//
// Pass marks (docs/trail-mode-plan.md, WP5):
//  - never more than 12 events in any one second
//  - smooth road: next to nothing; whoops: thumps, no take-offs; big jump: one take-off and one landing;
//    washboard: chatter; rock garden: thumps, quietly
import * as THREE from 'three';
import { Vehicle } from '../src/vehicle.ts';
import type { DriveInput } from '../src/vehicle.ts';
import type { Surface } from '../src/biomes.ts';
import type { Obstacle } from '../src/stage.ts';
import { valueNoise, smoothstep, clamp } from '../src/noise.ts';
import { makeBuggy } from '../src/trail/vehicle.ts';
import { OffroadEvents } from '../src/sound/offroad.ts';
import type { OffroadEventType } from '../src/sound/offroad.ts';

const DT = 1 / 120;
const DIRT: Surface = { name: 'hardpack', grip: 0.86, rolling: 0.016, slipPeak: 0.17, falloff: 0.83, bumpiness: 0.02 };
const verbose = Deno.args.includes('-v');

// The strip of scripts/trail-bench.ts, with the game's own small roughness
// added (EndlessTrack.physicsHeightAt).
type Ground = (z: number, x: number) => number;
function strip(h: Ground, rough: number) {
  const N = 1600;
  const zs = Array.from({ length: N }, (_, i) => i - 100);
  const e = 0.3;
  const ph = (x: number, z: number) => h(z, x) + valueNoise(x * 0.35, z * 0.35, 7) * rough * 0.45;
  return {
    xs: new Array(N).fill(0), zs, dxs: new Array(N).fill(0), dzs: new Array(N).fill(1), ys: zs.map((z) => h(z, 0)), length: N, level: NaN,
    heightAt: (x: number, z: number) => h(z, x),
    physicsHeightAt: ph,
    normalAt: (x: number, z: number, o: THREE.Vector3Like) => {
      const nx = h(z, x - e) - h(z, x + e), nz = h(z - e, x) - h(z + e, x), ny = 2 * e, l = Math.hypot(nx, ny, nz);
      o.x = nx / l; o.y = ny / l; o.z = nz / l;
    },
    surfaceAt: () => ({ surface: DIRT, onRoad: false, dist: 0 }),
    obstaclesNear: (_x: number, _z: number, out: Obstacle[]) => { out.length = 0; return out; },
    distanceToRoad: (x: number) => Math.abs(x),
    nearestIndex: (_x: number, z: number) => clamp(Math.round(z + 100), 0, N - 1),
    checkpoints: [], notes: [], startIndex: 0, finishIndex: N, waterLevel: null,
  };
}

const flat: Ground = () => 0;
const whoops = (n: number, size: number, sp: number): Ground => (z) => {
  const len = n * sp;
  if (z < 0 || z > len) return 0;
  return size * 0.5 * (1 - Math.cos((z * 2 * Math.PI) / sp)) * smoothstep(0, sp, z) * (1 - smoothstep(len - sp, len, z));
};
const jump = (size: number, ramp: number, land: number): Ground => (z) => {
  if (z < 0) return 0;
  return z <= ramp ? size * (z / ramp) ** 2 : size * (1 - smoothstep(0, land, z - ramp));
};
/** As track.ts shapes it. */
const washboard = (size: number, from: number, to: number): Ground => (z) =>
  size * Math.sin((z * 2 * Math.PI) / 0.8) * smoothstep(from, from + 12, z) * (1 - smoothstep(to - 12, to, z));
const rocks = (size: number, from: number, to: number): Ground => (z, x) => {
  const env = smoothstep(from - 2, from + 6, z) * (1 - smoothstep(to - 6, to + 2, z));
  return size * smoothstep(0.15, 0.75, valueNoise(x * 0.85, z * 0.85, 211)) * env;
};

interface Tally {
  secs: number;
  counts: Record<OffroadEventType, number>;
  peakPerSec: number;
  rattle: number; // mean level
  chatter: number; // mean level
  air: number; // longest airtime reported
  log: string[];
}

/** Brings the buggy to `kmh`, then holds that speed over [0, to] while listening at `fps`. */
function run(h: Ground, kmh: number, to: number, fps: number, rough = DIRT.bumpiness): Tally {
  const st = strip(h, rough) as never;
  const car = makeBuggy(new Vehicle());
  car.reset(st, 0);
  car.p.set(0, h(-100, 0) + car.geometry.resetLift, -100);
  car.v.set(0, 0, kmh / 3.6);
  for (const w of car.wheels) w.spinRate = kmh / 3.6 / car.params.wheelRadius;
  const cruise = (): DriveInput => {
    const err = kmh / 3.6 - car.forwardSpeed;
    return { steer: clamp(car.p.x * 0.25 + car.v.x * 0.15, -1, 1), throttle: car.airborne ? 0 : clamp(err * 0.5 + 0.1, 0, 1), brake: car.airborne ? 0 : clamp(-err * 0.3, 0, 1), handbrake: 0 };
  };
  for (let t = 0; t < 30 && car.p.z < -2; t += DT) car.step(DT, cruise(), st);

  const ev = new OffroadEvents();
  const tally: Tally = { secs: 0, counts: { thump: 0, clunk: 0, takeoff: 0, landing: 0, chatter: 0 }, peakPerSec: 0, rattle: 0, chatter: 0, air: 0, log: [] };
  const times: number[] = [];
  const steps = Math.round(1 / DT / fps);
  let frames = 0;
  while (tally.secs < 30 && car.p.z < to) {
    for (let i = 0; i < steps; i++) car.step(DT, cruise(), st);
    tally.secs += steps * DT;
    frames++;
    const f = ev.update(steps * DT, car);
    tally.rattle += f.rattle;
    tally.chatter += f.chatter;
    for (const e of f.events) {
      tally.counts[e.type]++;
      times.push(tally.secs);
      tally.air = Math.max(tally.air, e.airTime ?? 0);
      if (verbose) tally.log.push(`  ${tally.secs.toFixed(2)}s z ${car.p.z.toFixed(0)} ${e.type} ${e.strength.toFixed(2)}${e.wheel === undefined ? '' : ` wheel ${e.wheel}`}`);
    }
    for (let i = 0; i < times.length; i++) tally.peakPerSec = Math.max(tally.peakPerSec, times.filter((t) => t >= times[i] && t < times[i] + 1).length);
  }
  tally.rattle /= frames;
  tally.chatter /= frames;
  return tally;
}

interface Case {
  name: string;
  go: (fps: number) => Tally;
  ok: (t: Tally) => boolean;
}

const CASES: Case[] = [
  { name: 'smooth road 60 km/h', go: (fps) => run(flat, 60, 120, fps), ok: (t) => t.counts.thump + t.counts.clunk + t.counts.takeoff + t.counts.landing + t.counts.chatter === 0 && t.rattle < 0.1 },
  { name: 'whoops 12 x 0.5 m, 60 km/h', go: (fps) => run(whoops(12, 0.5, 8), 60, 110, fps), ok: (t) => t.counts.thump + t.counts.clunk >= 6 && t.counts.chatter === 0 },
  { name: 'big jump 2.6 m, 90 km/h', go: (fps) => run(jump(2.6, 24, 90), 90, 150, fps), ok: (t) => t.counts.takeoff === 1 && t.counts.landing === 1 && t.counts.chatter === 0 },
  { name: 'washboard 4.5 cm, 40 km/h', go: (fps) => run(washboard(0.045, 0, 140), 40, 140, fps), ok: (t) => t.counts.chatter >= 1 && t.chatter > 0.25 },
  { name: 'washboard 4.5 cm, 60 km/h', go: (fps) => run(washboard(0.045, 0, 140), 60, 140, fps), ok: (t) => t.counts.chatter >= 1 && t.chatter > 0.2 },
  { name: 'rock garden 0.4 m, 12 km/h', go: (fps) => run(rocks(0.4, 0, 40), 12, 42, fps), ok: (t) => t.counts.thump + t.counts.clunk >= 1 && t.counts.landing === 0 && t.chatter < 0.1 },
];

let fails = 0;
for (const fps of [60, 30]) {
  console.log(`\n== ${fps} frames a second ==`);
  console.log('case                        |  secs | thump clunk takeoff landing chatter | peak/s | rattle chatter | air');
  for (const c of CASES) {
    const t = c.go(fps);
    const pass = t.peakPerSec <= 12 && c.ok(t);
    if (!pass) fails++;
    const n = (v: number, w: number) => String(v).padStart(w);
    console.log(
      `${c.name.padEnd(27)} | ${t.secs.toFixed(1).padStart(5)} | ${n(t.counts.thump, 5)} ${n(t.counts.clunk, 5)} ${n(t.counts.takeoff, 7)} ${n(t.counts.landing, 7)} ${n(t.counts.chatter, 7)} | ${n(t.peakPerSec, 6)} | ${t.rattle.toFixed(2).padStart(6)} ${t.chatter.toFixed(2).padStart(7)} | ${t.air ? t.air.toFixed(1) + ' s' : '-'}${pass ? '' : '  <-- FAIL'}`,
    );
    for (const l of t.log) console.log(l);
  }
}
console.log(`\nfails: ${fails}`);
if (fails) Deno.exit(1);
