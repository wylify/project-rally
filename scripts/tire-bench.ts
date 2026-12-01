// Tyre tuning bench: drives the real vehicle model on a flat pad of one
// surface with each tyre, and rates the tyres for every biome / weather.
//   deno run -A scripts/tire-bench.ts

import { Vehicle } from '../src/vehicle.ts';
import { BIOMES } from '../src/biomes.ts';
import type { Surface } from '../src/biomes.ts';
import { TIRES, TIRE_SPECS, rateTires, recommendTire } from '../src/tires.ts';
import type { TireId } from '../src/tires.ts';
import { TIMES, WEATHERS, applyConditions, conditionsFor } from '../src/weather.ts';
import { SEASONS, applySeason } from '../src/seasons.ts';

const DT = 1 / 120;
const N = 4000;

function pad(surface: Surface) {
  const xs = new Float32Array(N), zs = new Float32Array(N), dxs = new Float32Array(N).fill(0), dzs = new Float32Array(N).fill(1);
  for (let i = 0; i < N; i++) zs[i] = i;
  return {
    xs, zs, dxs, dzs, ys: [] as number[], length: N, level: 0,
    heightAt: () => 0,
    physicsHeightAt: () => 0,
    normalAt: (_x: number, _z: number, o: { x: number; y: number; z: number }) => { o.x = 0; o.y = 1; o.z = 0; },
    surfaceAt: () => ({ surface, onRoad: true, dist: 0 }),
    obstaclesNear: () => [],
  };
}

function run(surface: Surface, tire: TireId) {
  const st = pad(surface) as never;
  const car = new Vehicle();
  car.tire = tire;
  const go = (secs: number, inp: { steer: number; throttle: number; brake: number; handbrake: number }, until?: () => boolean) => {
    let t = 0;
    for (; t < secs; t += DT) {
      car.step(DT, inp, st);
      if (until?.()) break;
    }
    return t;
  };
  const kmh = () => car.v.length() * 3.6;
  // 0-80 km/h
  car.reset(st, 5);
  go(0.5, { steer: 0, throttle: 0, brake: 0, handbrake: 0 });
  const accel = go(30, { steer: 0, throttle: 1, brake: 0, handbrake: 0 }, () => kmh() >= 80);
  // 80-0 braking distance
  const z0 = car.p.z;
  go(20, { steer: 0, throttle: 0, brake: 1, handbrake: 0 }, () => kmh() < 1);
  const brake = car.p.z - z0;
  // Corner: at 60 km/h, half lock, part throttle for 2.5 s: how far it turns.
  car.reset(st, 5);
  go(0.5, { steer: 0, throttle: 0, brake: 0, handbrake: 0 });
  go(30, { steer: 0, throttle: 1, brake: 0, handbrake: 0 }, () => kmh() >= 60);
  const yaw0 = Math.atan2(2 * (car.q.w * car.q.y), 1 - 2 * car.q.y * car.q.y);
  go(2.5, { steer: 0.5, throttle: 0.45, brake: 0, handbrake: 0 });
  const dir = Math.atan2(car.v.x, car.v.z); // direction of travel, not nose
  const turn = Math.abs(dir - 0) * 180 / Math.PI;
  void yaw0;
  return { accel, brake, turn, endKmh: kmh() };
}

const SURFACES: Surface[] = [
  { name: 'tarmac', grip: 1.02, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0 },
  { name: 'tarmac', grip: 1.02 * 0.8, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0 }, // rain
  { name: 'gravel', grip: 0.82, rolling: 0.018, slipPeak: 0.18, falloff: 0.84, bumpiness: 0 },
  { name: 'gravel', grip: 0.82 * 0.86, rolling: 0.018, slipPeak: 0.18, falloff: 0.84, bumpiness: 0 }, // rain
  { name: 'sand road', grip: 0.72, rolling: 0.036, slipPeak: 0.2, falloff: 0.86, bumpiness: 0 },
  { name: 'red mud', grip: 0.74, rolling: 0.05, slipPeak: 0.2, falloff: 0.82, bumpiness: 0 },
  { name: 'packed snow', grip: 0.55, rolling: 0.02, slipPeak: 0.2, falloff: 0.88, bumpiness: 0 },
  { name: 'ice', grip: 0.36, rolling: 0.01, slipPeak: 0.13, falloff: 0.9, bumpiness: 0 },
];
const LABEL = ['dry tarmac', 'wet tarmac', 'dry gravel', 'wet gravel', 'sand road', 'mud', 'packed snow', 'ice'];

console.log('\n== Driving bench (0-80 s · 80-0 m · turn° in 2.5 s at 60 km/h) ==');
for (let i = 0; i < SURFACES.length; i++) {
  const base = run(SURFACES[i], 'allround');
  const cells = TIRES.map((t) => {
    const r = t === 'allround' ? base : run(SURFACES[i], t);
    const d = (a: number, b: number) => `${a >= b ? '+' : ''}${Math.round((a / b - 1) * 100)}%`;
    return t === 'allround'
      ? `${r.accel.toFixed(1)}s ${r.brake.toFixed(0)}m ${r.turn.toFixed(0)}°`.padEnd(22)
      : `${d(base.accel, r.accel)} ${d(base.brake, r.brake)} ${d(r.turn, base.turn)}`.padEnd(22);
  });
  console.log(LABEL[i].padEnd(12), cells.join(' | '));
}
console.log(' '.repeat(12), TIRES.map((t) => TIRE_SPECS[t].name.padEnd(22)).join(' | '), '(others: accel / braking / turning vs all-round, + = better)');

console.log('\n== Recommendation across every biome · season · time · weather ==');
const tally: Record<string, Record<TireId, number>> = {};
for (const b of BIOMES)
  for (const season of SEASONS)
    for (const time of TIMES)
      for (const w of WEATHERS) {
        const sb = applySeason(b, season);
        const c = conditionsFor(sb, time, w);
        const rec = recommendTire(rateTires([applyConditions(sb, c)]));
        const key = `${c.precip ?? (w === 'fog' ? 'fog' : 'dry')}${c.tempC <= 0 ? '+freeze' : ''} · ${sb.road.name}`;
        tally[key] ??= { allround: 0, sport: 0, mud: 0, studded: 0 };
        tally[key][rec]++;
      }
for (const [k, v] of Object.entries(tally).sort()) console.log(k.padEnd(40), TIRES.filter((t) => v[t]).map((t) => `${TIRE_SPECS[t].name} ${v[t]}`).join(', '));
