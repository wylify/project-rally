// Mud bench: what a pool of mud (mud.ts) does to a rally car and the trail
// bug, on a flat strip with one pool on it.
//   deno run -A --unstable-sloppy-imports scripts/mud-bench.ts
//
//  through  driven through an 8 m pool (0.25 m deep) at 40, 70 and 100 km/h,
//           on a steady throttle and coasting: speed lost to the mud (against
//           the same run on dry ground), and the most it pitched.
//  restart  standing in the middle of a pool, full throttle for 6 s, on the
//           flat and uphill: how far it got and how fast, and whether it got out.
import { Vehicle, RALLY_GEOMETRY, defaultParams } from '../src/vehicle.ts';
import type { Surface } from '../src/biomes.ts';
import { clamp } from '../src/noise.ts';
import { makeBuggy } from '../src/trail/vehicle.ts';
import { MudField, mudSurface } from '../src/mud.ts';

const DT = 1 / 120;
const DIRT: Surface = { name: 'gravel', grip: 0.82, rolling: 0.018, slipPeak: 0.18, falloff: 0.84, bumpiness: 0.025 };
type Car = 'rally' | 'bug';

function vehicle(kind: Car): Vehicle {
  const car = new Vehicle();
  if (kind === 'bug') makeBuggy(car);
  else {
    Object.assign(car.params, defaultParams);
    car.setGeometry(RALLY_GEOMETRY);
  }
  return car;
}

/** A straight flat (or climbing from z = 0) strip with one pool at z = 0. */
function strip(field: MudField, slope = 0) {
  const h = (z: number) => (z > -20 ? (z + 20) * slope : 0);
  const N = 1600;
  const xs = new Array(N).fill(0), zs = Array.from({ length: N }, (_, i) => i - 400), dxs = new Array(N).fill(0), dzs = new Array(N).fill(1);
  const e = 0.3;
  return {
    xs, zs, dxs, dzs, ys: zs.map(h), length: N, level: NaN, mud: field,
    heightAt: (_x: number, z: number) => h(z),
    physicsHeightAt: (_x: number, z: number) => h(z),
    normalAt: (_x: number, z: number, out: { x: number; y: number; z: number }) => {
      const nz = h(z - e) - h(z + e), ny = 2 * e, l = Math.hypot(nz, ny);
      out.x = 0; out.y = ny / l; out.z = nz / l;
    },
    surfaceAt: (x: number, z: number) => {
      const m = field.at(x, z);
      return m > 0 ? { surface: mudSurface(DIRT, m), onRoad: false, dist: Math.abs(x), mud: m } : { surface: DIRT, onRoad: false, dist: Math.abs(x) };
    },
    obstaclesNear: (_x: number, _z: number, out: unknown[]) => ((out.length = 0), out),
    distanceToRoad: (x: number) => Math.abs(x),
    nearestIndex: (_x: number, z: number) => clamp(Math.round(z + 400), 0, N - 1),
    checkpoints: [], notes: [], startIndex: 0, finishIndex: N, waterLevel: null,
  };
}

function pool(depth: number, len = 8): MudField {
  const f = new MudField();
  // (Round, wide enough for both wheel tracks; the edge wobble off.)
  f.add({ x: 0, z: 0, ax: len / 2 / 0.87, az: 2.6, s: 0, c: 1, depth, seed: 0.5, color: 0, on: 0, owner: -1 });
  return f;
}

function place(car: Vehicle, st: never, z: number, kmh: number, y = 0) {
  car.reset(st, 0);
  car.p.set(0, y + car.geometry.resetLift, z);
  car.v.set(0, 0, kmh / 3.6);
  for (const wh of car.wheels) wh.spinRate = kmh / 3.6 / car.params.wheelRadius;
  for (let t = 0; t < 0.5; t += DT) car.step(DT, { steer: 0, throttle: 0, brake: 0, handbrake: 0 }, st);
}

/** Speed (km/h) when the car's middle passes z = 12, and the most it pitched (deg). */
function run(kind: Car, field: MudField, kmh: number, throttle: number): { v: number; pitch: number; min: number } {
  const st = strip(field) as never;
  const car = vehicle(kind);
  place(car, st, -40, kmh);
  // Bring it up to speed again (the settle lost a little), then drive.
  car.v.z = kmh / 3.6;
  let pitch = 0;
  let min = Infinity;
  for (let t = 0; t < 10 && car.p.z < 12; t += DT) {
    // (Steady: the throttle that holds the speed on the dry, from a quick hunt.)
    car.step(DT, { steer: clamp(car.p.x * 0.3 + car.v.x * 0.2, -1, 1), throttle, brake: 0, handbrake: 0 }, st);
    if (car.p.z > -6) {
      pitch = Math.max(pitch, Math.abs(Math.asin(clamp(car.forward.y, -1, 1))) * 57.3);
      min = Math.min(min, car.v.length() * 3.6);
    }
  }
  return { v: car.v.length() * 3.6, pitch, min };
}

/** The throttle that holds `kmh` on the dry flat (a few steps of a search). */
function holding(kind: Car, kmh: number): number {
  let lo = 0, hi = 1;
  for (let k = 0; k < 10; k++) {
    const mid = (lo + hi) / 2;
    if (run(kind, new MudField(), kmh, mid).v < kmh) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

const pad = (s: string | number, n: number) => String(s).padStart(n);

console.log('== Through an 8 m pool, 0.25 m deep (speed at 12 m past its middle) ==');
console.log('car    km/h | steady throttle: dry  mud  lost | coasting: dry  mud  lost | lowest km/h | pitch deg (dry/mud)');
for (const kind of ['rally', 'bug'] as Car[])
  for (const kmh of [40, 70, 100]) {
    const thr = holding(kind, kmh);
    const d = run(kind, new MudField(), kmh, thr);
    const m = run(kind, pool(0.25), kmh, thr);
    const dc = run(kind, new MudField(), kmh, 0);
    const mc = run(kind, pool(0.25), kmh, 0);
    const lost = (a: number, b: number) => `${pad(((1 - b / a) * 100).toFixed(0), 3)}%`;
    console.log(`${kind.padEnd(6)} ${pad(kmh, 4)} | ${pad(d.v.toFixed(0), 19)} ${pad(m.v.toFixed(0), 4)} ${lost(d.v, m.v)} | ${pad(dc.v.toFixed(0), 13)} ${pad(mc.v.toFixed(0), 4)} ${lost(dc.v, mc.v)} | ${pad(m.min.toFixed(0), 11)} | ${d.pitch.toFixed(1)}/${m.pitch.toFixed(1)}`);
  }

console.log('\n== Shallow pool (0.12 m) at 70 km/h, steady throttle ==');
for (const kind of ['rally', 'bug'] as Car[]) {
  const thr = holding(kind, 70);
  const d = run(kind, new MudField(), 70, thr);
  const m = run(kind, pool(0.12), 70, thr);
  console.log(`${kind.padEnd(6)} lost ${((1 - m.v / d.v) * 100).toFixed(0)}%`);
}

console.log('\n== Restart: standing in the middle of a pool, full throttle for 6 s ==');
console.log('car    depth slope | metres  km/h  out of the pool');
for (const kind of ['rally', 'bug'] as Car[])
  for (const depth of [0.15, 0.3])
    for (const slope of [0, 0.1, 0.2]) {
      const field = pool(depth, 12);
      const st = strip(field, slope) as never;
      const car = vehicle(kind);
      // (Its middle at the pool's middle, on the slope.)
      place(car, st, 0, 0, 20 * slope);
      car.v.set(0, 0, 0);
      const z0 = car.p.z;
      let out = -1;
      for (let t = 0; t < 6; t += DT) {
        car.step(DT, { steer: clamp(car.p.x * 0.3 + car.v.x * 0.2, -1, 1), throttle: 1, brake: 0, handbrake: 0 }, st);
        if (out < 0 && car.wheels.every((w) => !(w.mud > 0))) out = t;
      }
      console.log(`${kind.padEnd(6)} ${depth.toFixed(2)}  ${pad((slope * 100).toFixed(0) + '%', 4)} | ${pad((car.p.z - z0).toFixed(1), 6)} ${pad((car.v.length() * 3.6).toFixed(0), 5)}  ${out < 0 ? 'STUCK' : `after ${out.toFixed(1)} s`}`);
    }
