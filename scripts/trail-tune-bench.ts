// Trail tuning bench: the Baja Bug as built against the bug with T-panel
// overrides, on a few test strips. Paste the line COPY VALUES gave:
//   deno run -A --unstable-sloppy-imports scripts/trail-tune-bench.ts 'TRAIL TUNING {"frontDrive":0.2}'
// With no argument it compares the rear-engine starting point.
//
//  climb    full throttle up a slope from 10 km/h, 10 s: metres and km/h
//  descend  full brake down a slope from 40 km/h: metres to a stop (or km/h at 60 m)
//  jump     off the ground at 75 km/h, 4 m/s up, throttle held: nose angle at touchdown
//  slalom   steering swung left/right at 70 km/h: peak yaw rate and slide angle
import { Vehicle } from '../src/vehicle.ts';
import type { Surface } from '../src/biomes.ts';
import { clamp } from '../src/noise.ts';
import { makeBuggy } from '../src/trail/vehicle.ts';
import { TrailTuning, REAR_ENGINE_PRESET } from '../src/trail/tuning.ts';
import type { TuneKey } from '../src/trail/tuning.ts';

const DT = 1 / 120;
const DIRT: Surface = { name: 'hardpack', grip: 0.86, rolling: 0.016, slipPeak: 0.17, falloff: 0.83, bumpiness: 0.02 };
const SAND: Surface = { name: 'sand', grip: 0.62, rolling: 0.08, slipPeak: 0.22, falloff: 0.8, bumpiness: 0.04 };
const MUD: Surface = { name: 'red mud', grip: 0.66, rolling: 0.03, slipPeak: 0.19, falloff: 0.82, bumpiness: 0.03 };

const arg = Deno.args.join(' ').trim();
const overrides: Partial<Record<TuneKey, number>> = arg ? JSON.parse(arg.replace(/^TRAIL TUNING\s*/, '')) : REAR_ENGINE_PRESET;

function bug(tuned: boolean): Vehicle {
  const car = makeBuggy(new Vehicle());
  if (tuned) {
    const t = new TrailTuning();
    Object.assign(t.values, t.defaults, overrides);
    t.apply(car);
  }
  return car;
}

function strip(h: (z: number) => number, surface: Surface) {
  const N = 1600;
  const e = 0.3;
  return {
    xs: new Array(N).fill(0), zs: Array.from({ length: N }, (_, i) => i - 100), dxs: new Array(N).fill(0), dzs: new Array(N).fill(1),
    ys: Array.from({ length: N }, (_, i) => h(i - 100)), length: N, level: NaN,
    heightAt: (_x: number, z: number) => h(z),
    physicsHeightAt: (_x: number, z: number) => h(z),
    normalAt: (_x: number, z: number, out: { x: number; y: number; z: number }) => {
      const nz = h(z - e) - h(z + e), ny = 2 * e, l = Math.hypot(ny, nz);
      out.x = 0; out.y = ny / l; out.z = nz / l;
    },
    surfaceAt: (x: number) => ({ surface, onRoad: true, dist: Math.abs(x) }),
    obstaclesNear: (_x: number, _z: number, out: unknown[]) => ((out.length = 0), out),
    distanceToRoad: (x: number) => Math.abs(x),
    nearestIndex: (_x: number, z: number) => clamp(Math.round(z + 100), 0, N - 1),
    checkpoints: [], notes: [], startIndex: 0, finishIndex: N, waterLevel: null,
  } as never;
}

const keep = (car: Vehicle) => clamp(car.p.x * 0.25 + car.v.x * 0.15, -1, 1);
const f = (n: number, d = 0, w = 6) => n.toFixed(d).padStart(w);

function place(car: Vehicle, st: never, z: number, kmh: number, h: (z: number) => number): void {
  car.reset(st, 0);
  car.p.set(0, h(z) + car.geometry.resetLift, z);
  car.v.set(0, 0, kmh / 3.6);
  for (const wh of car.wheels) wh.spinRate = kmh / 3.6 / car.params.wheelRadius;
  for (let t = 0; t < 0.6; t += DT) car.step(DT, { steer: 0, throttle: 0, brake: 0, handbrake: 0 }, st);
}

function climb(tuned: boolean, surf: Surface, slope: number): string {
  const h = (z: number) => (z > 0 ? z * slope : 0);
  const st = strip(h, surf);
  const car = bug(tuned);
  place(car, st, 0.5, 10, h);
  const z0 = car.p.z;
  for (let t = 0; t < 10; t += DT) car.step(DT, { steer: keep(car), throttle: 1, brake: 0, handbrake: 0 }, st);
  return `${f(car.p.z - z0)} m ${f(car.forwardSpeed * 3.6)} km/h`;
}

function descend(tuned: boolean, surf: Surface, slope: number): string {
  const h = (z: number) => -Math.max(0, z) * slope;
  const st = strip(h, surf);
  const car = bug(tuned);
  place(car, st, 0.5, 40, h);
  const z0 = car.p.z;
  for (let t = 0; t < 15; t += DT) {
    car.step(DT, { steer: keep(car), throttle: 0, brake: 1, handbrake: 0 }, st);
    if (car.forwardSpeed < 0.5) return `stops in ${f(car.p.z - z0)} m`;
    if (car.p.z - z0 > 60) return `${f(car.forwardSpeed * 3.6)} km/h at 60 m`;
  }
  return `${f(car.forwardSpeed * 3.6)} km/h after 15 s`;
}

function jump(tuned: boolean, throttle: number): string {
  const h = () => 0;
  const st = strip(h, DIRT);
  const car = bug(tuned);
  place(car, st, 0.5, 75, h);
  car.v.y = 4;
  car.p.y += 0.3;
  let air = 0;
  for (let t = 0; t < 4; t += DT) {
    car.step(DT, { steer: 0, throttle, brake: 0, handbrake: 0 }, st);
    if (car.airborne) air += DT;
    else if (air > 0.2) break;
  }
  // Nose angle: + up.
  const nose = Math.asin(clamp(car.forward.y, -1, 1)) * 57.3;
  return `${f(air, 2)} s air, nose ${f(nose, 1)}°`;
}

function slalom(tuned: boolean): string {
  const h = () => 0;
  const st = strip(h, DIRT);
  const car = bug(tuned);
  place(car, st, 0.5, 70, h);
  let yaw = 0, slide = 0;
  for (let t = 0; t < 6; t += DT) {
    const steer = Math.sin(t * Math.PI * 0.8) * 0.6;
    car.step(DT, { steer, throttle: car.forwardSpeed < 70 / 3.6 ? 0.7 : 0.2, brake: 0, handbrake: 0 }, st);
    yaw = Math.max(yaw, Math.abs(car.w.y));
    slide = Math.max(slide, Math.abs(car.slipAngle));
  }
  return `yaw ${f(yaw * 57.3, 0, 4)}°/s, slide ${f(slide * 57.3, 1, 5)}°`;
}

console.log(`overrides: ${JSON.stringify(overrides)}\n`);
const row = (name: string, run: (tuned: boolean) => string) => console.log(`${name.padEnd(26)} | ${run(false).padEnd(26)} | ${run(true)}`);
console.log(`${'test'.padEnd(26)} | ${'as built'.padEnd(26)} | tuned`);
for (const [sn, s] of [['dirt', DIRT], ['sand', SAND], ['mud', MUD]] as const)
  for (const slope of [0.3, 0.45]) row(`climb ${sn} ${slope * 100}%`, (t) => climb(t, s, slope));
for (const [sn, s] of [['dirt', DIRT], ['sand', SAND]] as const) row(`descend ${sn} 40% braking`, (t) => descend(t, s, 0.4));
row('jump, throttle held', (t) => jump(t, 1));
row('jump, off the throttle', (t) => jump(t, 0));
row('slalom 70 km/h', slalom);
