// Crash bench: drives the real vehicle model into rails, walls and trees on a
// flat pad and reports how it comes out of each hit.
//   deno run -A scripts/crash-bench.ts

import * as THREE from 'three';
import { Vehicle } from '../src/vehicle.ts';
import type { Surface } from '../src/biomes.ts';
import { RAIL_TOP } from '../src/stage.ts';
import type { Obstacle } from '../src/stage.ts';

const DT = 1 / 120;
const N = 4000;
const GRAVEL: Surface = { name: 'gravel', grip: 0.82, rolling: 0.018, slipPeak: 0.18, falloff: 0.84, bumpiness: 0 };

function pad(obstacles: Obstacle[]) {
  const xs = new Float32Array(N), zs = new Float32Array(N), dxs = new Float32Array(N).fill(0), dzs = new Float32Array(N).fill(1);
  for (let i = 0; i < N; i++) zs[i] = i - 200;
  return {
    xs, zs, dxs, dzs, ys: [] as number[], length: N, level: 0,
    heightAt: () => 0,
    physicsHeightAt: () => 0,
    normalAt: (_x: number, _z: number, o: { x: number; y: number; z: number }) => { o.x = 0; o.y = 1; o.z = 0; },
    surfaceAt: () => ({ surface: GRAVEL, onRoad: true, dist: 0 }),
    obstaclesNear: (_x: number, _z: number, out: Obstacle[]) => { out.length = 0; out.push(...obstacles); return out; },
  };
}

/** A guard rail along a line, built like Stage.addRail builds one (circles of r 0.3). */
function rail(x0: number, z0: number, x1: number, z1: number, extra: Partial<Obstacle> = {}): Obstacle[] {
  const out: Obstacle[] = [];
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.round(len / 0.48);
  for (let m = 0; m <= n; m++) {
    // The end posts stay round (as Stage.addRail leaves them).
    const dir = m === 0 || m === n ? {} : { tx: (x1 - x0) / len, tz: (z1 - z0) / len };
    out.push({ x: x0 + ((x1 - x0) * m) / n, z: z0 + ((z1 - z0) * m) / n, r: 0.3, kind: 'wall', scale: 1, h: RAIL_TOP.armco, ...dir, ...extra });
  }
  return out;
}

const heading = (car: Vehicle) => {
  const f = new THREE.Vector3(0, 0, 1).applyQuaternion(car.q);
  return (Math.atan2(f.x, f.z) * 180) / Math.PI;
};
const travel = (car: Vehicle) => (Math.atan2(car.v.x, car.v.z) * 180) / Math.PI;
const hspeed = (car: Vehicle) => Math.hypot(car.v.x, car.v.z) * 3.6;

function place(car: Vehicle, st: never, x: number, y: number, z: number, yawDeg: number, kmh: number, vy = 0) {
  car.reset(st, 5);
  const yaw = (yawDeg * Math.PI) / 180;
  car.p.set(x, y, z);
  car.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  car.v.set(Math.sin(yaw) * kmh / 3.6, vy, Math.cos(yaw) * kmh / 3.6);
  car.w.set(0, 0, 0);
  for (const wh of car.wheels) wh.spinRate = kmh / 3.6 / car.params.wheelRadius;
  car.gear = 4;
}

type Inp = { steer: number; throttle: number; brake: number; handbrake: number };
const COAST: Inp = { steer: 0, throttle: 0.4, brake: 0, handbrake: 0 };

function run(car: Vehicle, st: never, secs: number, inp: Inp = COAST) {
  let maxJump = 0, maxYawRate = 0, maxH = 0;
  const prev = car.p.clone();
  for (let t = 0; t < secs; t += DT) {
    car.step(DT, inp, st);
    // Movement this step beyond what the velocity explains (a teleport).
    const moved = Math.hypot(car.p.x - prev.x, car.p.z - prev.z);
    maxJump = Math.max(maxJump, moved - Math.hypot(car.v.x, car.v.z) * DT);
    maxYawRate = Math.max(maxYawRate, Math.abs(car.w.y));
    maxH = Math.max(maxH, hspeed(car));
    prev.copy(car.p);
  }
  return { maxJump, maxYawRate: (maxYawRate * 180) / Math.PI, maxH };
}

const f0 = (n: number) => n.toFixed(0).padStart(5);
const f2 = (n: number) => n.toFixed(2).padStart(5);

// ---------------------------------------------------------------- glancing hits
for (const [label, wall] of [
  ['guard rail', rail(4, -100, 4, 300)],
  ['building', [{ x: 4 + 5, z: 100, r: 5, kind: 'house', scale: 1, box: { cx: 4 + 5, cz: 100, ux: 1, uz: 0, hw: 5, hd: 200 } } as Obstacle]],
] as [string, Obstacle[]][]) {
  console.log(`\n== ${label}: 90 km/h into a wall at x=4 (heading° from the wall, after 2 s) ==`);
  console.log(' angle | km/h after | heading after | travel after | peak yaw°/s | max jump m');
  for (const ang of [10, 20, 35, 50, 70, 90]) {
    const st = pad(wall) as never;
    const car = new Vehicle();
    // Start ~1 m before the wall along the path.
    const yaw = ang;
    const back = 3.2 / Math.max(Math.sin((ang * Math.PI) / 180), 0.2);
    place(car, st, 4 - 0.9 - 2.1 * Math.sin((ang * Math.PI) / 180) - Math.sin((yaw * Math.PI) / 180) * back, 0.72, -Math.cos((yaw * Math.PI) / 180) * back, yaw, 90);
    run(car, st, 0.3);
    const r = run(car, st, 2);
    console.log(`  ${f0(ang)} | ${f0(hspeed(car))}      | ${f0(heading(car))}         | ${f0(travel(car))}        | ${f0(r.maxYawRate)}       | ${f2(r.maxJump)}`);
  }
}

// ---------------------------------------------------------------- tree corner hit
console.log('\n== tree (r 0.4) hit off-centre at 60 km/h (after 1.5 s) ==');
console.log(' offset | km/h after | heading after | peak yaw°/s');
for (const off of [0, 0.4, 0.8, 1.1]) {
  const st = pad([{ x: off, z: 10, r: 0.4, kind: 'tree', scale: 1 }]) as never;
  const car = new Vehicle();
  place(car, st, 0, 0.72, 0, 0, 60);
  const r = run(car, st, 1.5);
  console.log(`  ${f2(off)} | ${f0(hspeed(car))}      | ${f0(heading(car))}         | ${f0(r.maxYawRate)}`);
}

// ---------------------------------------------------------------- landing on rails
console.log('\n== landing on a rail from a jump (55 km/h, falling 4 m/s) ==');
console.log(' case                 | peak km/h | km/h after 1.5 s | max jump m | peak yaw°/s');
for (const [label, obs, x, yaw] of [
  ['rail along, under car', rail(0, -50, 0, 200), 0, 0],
  ['rail along, 0.6 off', rail(0.6, -50, 0.6, 200), 0, 0],
  ['rail across car', rail(-20, 3, 20, 3), 0, 0],
  ['rail at 30°', rail(-20, -8, 20, 15), 0, 0],
  ['parapet along', rail(0.7, -50, 0.7, 200, { y0: -1.3, y1: RAIL_TOP.parapet }), 0, 0],
] as [string, Obstacle[], number, number][]) {
  const st = pad(obs) as never;
  const car = new Vehicle();
  place(car, st, x, 2.4, 0, yaw, 55, -4);
  const r = run(car, st, 1.5);
  console.log(` ${label.padEnd(20)} | ${f0(r.maxH)}     | ${f0(hspeed(car))}            | ${f2(r.maxJump)}      | ${f0(r.maxYawRate)}`);
}

// ---------------------------------------------------------------- landing sweep
// Landings across and beside an armco at every offset, fall speed and a slight
// angle: how far the car rolls, and how often it ends on its side or roof.
{
  let over = 0, n = 0, minSum = 0;
  for (const ox of [0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.2])
    for (const vy of [-2, -4, -7])
      for (const yawd of [0, 8]) {
        const st = pad(rail(ox, -50, ox, 250)) as never;
        const car = new Vehicle();
        place(car, st, 0, 2.4, 0, yawd, 54, vy);
        let minUp = 1;
        for (let t = 0; t < 3; t += DT) {
          car.step(DT, COAST, st);
          minUp = Math.min(minUp, car.up.y);
        }
        n++;
        minSum += minUp;
        if (car.up.y < 0.5) over++;
      }
  console.log(`\n== landing sweep: ${over} of ${n} end on side/roof · mean lowest up.y ${(minSum / n).toFixed(2)} ==`);
}
