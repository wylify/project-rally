// Rally side-roll bench (WP7 resets): a rally car rolled onto its side, how
// far it slides or flies afterwards. Before the spring guard was turned on for
// rally, the springs kept pushing while the car lay on its side and launched it.
//   deno run -A --unstable-sloppy-imports scripts/rally-roll-bench.ts
import * as THREE from 'three';
import { Vehicle, RALLY_GEOMETRY, defaultParams } from '../src/vehicle.ts';
import type { Surface } from '../src/biomes.ts';
import type { Obstacle } from '../src/stage.ts';
import { clamp } from '../src/noise.ts';

const DT = 1 / 120;
const GRAVEL: Surface = { name: 'gravel', grip: 0.82, rolling: 0.018, slipPeak: 0.18, falloff: 0.84, bumpiness: 0.02 };

export function strip(h: (x: number, z: number) => number, obs: Obstacle[] = []) {
  const N = 1600;
  const xs = new Array(N).fill(0), zs = Array.from({ length: N }, (_, i) => i - 100), dxs = new Array(N).fill(0), dzs = new Array(N).fill(1);
  const e = 0.3;
  return {
    xs, zs, dxs, dzs, ys: zs.map((z) => h(0, z)), length: N, level: NaN,
    heightAt: h,
    physicsHeightAt: h,
    normalAt: (x: number, z: number, out: { x: number; y: number; z: number }) => {
      const nx = h(x - e, z) - h(x + e, z), nz = h(x, z - e) - h(x, z + e), ny = 2 * e, l = Math.hypot(nx, ny, nz);
      out.x = nx / l; out.y = ny / l; out.z = nz / l;
    },
    surfaceAt: () => ({ surface: GRAVEL, onRoad: true, dist: 0 }),
    obstaclesNear: (_x: number, _z: number, out: Obstacle[]) => { out.length = 0; out.push(...obs); return out; },
    distanceToRoad: (x: number) => Math.abs(x),
    nearestIndex: (_x: number, z: number) => clamp(Math.round(z + 100), 0, N - 1),
    checkpoints: [], notes: [], startIndex: 0, finishIndex: N, waterLevel: null,
  };
}

const f1 = (n: number) => n.toFixed(1).padStart(6);

interface Case { label: string; kmh: number; way: number; h?: (x: number, z: number) => number; obs?: Obstacle[]; tilt?: number; spin?: number }
const cases: Case[] = [];
for (const kmh of [40, 70, 100]) for (const way of [-1, 1]) cases.push({ label: `flat, sliding ${kmh} km/h`, kmh, way });
cases.push({ label: 'flat, dropped on its side at rest', kmh: 0, way: 1, tilt: Math.PI / 2, spin: 0 });
cases.push({ label: 'flat, on its roof at rest', kmh: 0, way: 1, tilt: Math.PI, spin: 0 });
// A 30% cross slope, the car lying across it (downhill side down).
cases.push({ label: '30% cross slope, on its side at rest', kmh: 0, way: 1, h: (x) => x * 0.3, tilt: Math.PI / 2, spin: 0 });
cases.push({ label: '30% cross slope, sliding 60 km/h downhill', kmh: 60, way: -1, h: (x) => x * 0.3 });
// Rolled toward a rock 4 m away.
cases.push({ label: 'sliding 50 km/h into a rock', kmh: 50, way: 1, obs: [{ x: 14, z: 0, r: 1.2, kind: 'rock', scale: 1 }] });

export function rollCase(c: Case, guard: number) {
  const h = c.h ?? (() => 0);
  const st = strip(h, c.obs) as never;
  const car = new Vehicle();
  Object.assign(car.params, defaultParams);
  car.params.springGuard = guard;
  car.setGeometry(RALLY_GEOMETRY);
  car.reset(st, 100);
  const tilt = c.tilt ?? 1.2;
  car.q.setFromEuler(new THREE.Euler(0, 0, -tilt * c.way));
  car.p.set(0, h(0, 0) + car.geometry.resetLift + (c.tilt ? 0.6 : 0.4), 0);
  car.v.set((c.kmh / 3.6) * c.way, 0, 0);
  car.w.set(0, 0, -(c.spin ?? 3) * c.way);
  const ring: number[] = [];
  let gain = 0, top = 0, rest = NaN;
  const x0 = car.p.x;
  for (let t = 0; t < 15; t += DT) {
    car.step(DT, { steer: 0, throttle: 0, brake: 0, handbrake: 0 }, st);
    car.hits.length = 0;
    const E = 0.5 * car.speed * car.speed + 9.81 * car.p.y;
    ring.push(E);
    if (ring.length > 30) ring.shift();
    gain = Math.max(gain, E - Math.min(...ring));
    if (t > 0.3) top = Math.max(top, car.p.y - h(car.p.x, car.p.z));
    if (Number.isNaN(rest) && car.speed < 0.5 && car.w.length() < 0.5 && t > 0.5) rest = t;
  }
  return { gain, top, travel: Math.hypot(car.p.x - x0, car.p.z), rest, upY: car.up.y };
}

if (import.meta.main) {
  console.log('rally car rolled onto its side, coasting 15 s: before (spring guard off) → after (on)');
  console.log('case                                  | energy gain J/kg | centre above ground, most m | travel m      | rest after s');
  for (const c of cases) {
    const a = rollCase(c, 0), b = rollCase(c, 1);
    const r = (n: number) => (Number.isNaN(n) ? '   -' : f1(n));
    console.log(`${(c.label + (c.kmh ? (c.way > 0 ? " +" : " -") : "")).padEnd(44)} | ${f1(a.gain)} → ${f1(b.gain)} | ${f1(a.top)} → ${f1(b.top)} | ${f1(a.travel)} → ${f1(b.travel)} | ${r(a.rest)} → ${r(b.rest)}`);
  }
}
