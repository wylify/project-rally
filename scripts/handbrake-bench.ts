// The handbrake's versions, measured on a flat pad: every version, surface and
// rally car, driven as the three kinds of controls do.
//   deno run -A --unstable-sloppy-imports scripts/handbrake-bench.ts [firmer rally ...] [trace=rally]
//
//   stop     80-0 km/h with the lever alone, wheels straight (m)
//   hairpin  into a corner at 40 and 60 km/h with full lock: a short pull
//            (0.6 s) and a long one (1.5 s); how far the car has turned and
//            how fast it still goes when the lever is let go
//   caught   after letting go: seconds until it goes straight again (slide
//            under 5 degrees) with the wheel centred and some throttle, and
//            the largest slide on the way
//   tilt     the most it leans in any of it (degrees; over 45 = rolling)
// (caught, slide and tilt also at 120 km/h, with and without gas, on keys, touch and pad)
//   buggy=1  the trail buggy in place of the rally cars, Plain against Firmer
//   park=1   instead: how far the car creeps with the lever held on flat and slopes
import { Vehicle } from '../src/vehicle.ts';
import { CARS } from '../src/cars/specs.ts';
import { makeBuggy } from '../src/trail/vehicle.ts';
import { HANDBRAKES, PLAIN_HANDBRAKE, DEFAULT_HANDBRAKE } from '../src/handbrake.ts';
import type { Handbrake } from '../src/handbrake.ts';
import type { Surface } from '../src/biomes.ts';

const DT = 1 / 120;
const N = 3000;
const DEG = 180 / Math.PI;
const SURFACES: Record<string, Surface> = {
  tarmac: { name: 'tarmac', grip: 1.02, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0 },
  concrete: { name: 'concrete', grip: 0.98, rolling: 0.012, slipPeak: 0.14, falloff: 0.8, bumpiness: 0 },
  'wet tarmac': { name: 'tarmac', grip: 0.82, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0 },
  gravel: { name: 'gravel', grip: 0.82, rolling: 0.018, slipPeak: 0.18, falloff: 0.84, bumpiness: 0 },
  'wet gravel': { name: 'gravel', grip: 0.7, rolling: 0.018, slipPeak: 0.18, falloff: 0.84, bumpiness: 0 },
  snow: { name: 'packed snow', grip: 0.55, rolling: 0.02, slipPeak: 0.2, falloff: 0.88, bumpiness: 0 },
};
/** How the steering gets to full lock (per second), and how far it goes. */
const CONTROLS = { keys: { rate: 3.6, most: 1 }, touch: { rate: 5, most: 1 }, pad: { rate: 12, most: 0.7 } };

type Inp = { steer: number; throttle: number; brake: number; handbrake: number };
function pad(surface: Surface) {
  const xs = new Float32Array(N), zs = new Float32Array(N).map((_, i) => i);
  return {
    xs, zs, dxs: new Float32Array(N), dzs: new Float32Array(N).fill(1), ys: [] as number[], length: N, level: 0,
    heightAt: () => 0,
    physicsHeightAt: () => 0,
    normalAt: (_x: number, _z: number, o: { x: number; y: number; z: number }) => ((o.x = 0), (o.y = 1), (o.z = 0)),
    surfaceAt: () => ({ surface, onRoad: true, dist: 0 }),
    obstaclesNear: () => [],
  } as never;
}
const args = Deno.args.filter((a) => !a.includes('='));
const trace = Deno.args.find((a) => a.startsWith('trace='))?.slice(6);
const ALL: Record<string, Handbrake> = { before: PLAIN_HANDBRAKE, ...HANDBRAKES };
const buggy = Deno.args.includes('buggy=1');
const ids = trace ? [trace] : args.length ? args : buggy ? ['before', 'firmer'] : Object.keys(ALL);
const newCar = () => (buggy ? makeBuggy(new Vehicle()) : new Vehicle());

function rig(surface: Surface, hand: Handbrake, tuning: object) {
  const st = pad(surface);
  const car = newCar();
  Object.assign(car.params, tuning);
  car.updateInertia();
  car.handbrake = hand;
  let tilt = 0;
  const step = (inp: Inp) => {
    car.step(DT, inp, st);
    tilt = Math.max(tilt, Math.acos(Math.min(1, car.up.y)) * DEG);
  };
  const at = (kmh: number) => {
    car.reset(st, 5);
    for (let t = 0; t < 0.5; t += DT) step({ steer: 0, throttle: 0, brake: 0, handbrake: 0 });
    for (let t = 0; t < 30 && car.speed * 3.6 < kmh; t += DT) step({ steer: 0, throttle: 1, brake: 0, handbrake: 0 });
  };
  return { car, step, at, tilt: () => tilt };
}

function stop(surface: Surface, hand: Handbrake, tuning: object, throttle = 0) {
  const r = rig(surface, hand, tuning);
  r.at(80);
  const z = r.car.p.z;
  for (let t = 0; t < 12 && r.car.speed * 3.6 > 1; t += DT) r.step({ steer: 0, throttle, brake: 0, handbrake: 1 });
  return { m: r.car.p.z - z, kmh: r.car.speed * 3.6 };
}

function hairpin(surface: Surface, hand: Handbrake, tuning: object, kmh: number, secs: number, how: keyof typeof CONTROLS, throttle = 0, log = false) {
  const r = rig(surface, hand, tuning);
  const { car } = r;
  r.at(kmh);
  const c = CONTROLS[how];
  let steer = 0, yaw = 0, slide = 0;
  const go = (want: number, inp: Omit<Inp, 'steer'>) => {
    const rate = want === 0 ? 8 : c.rate;
    steer += Math.max(-rate * DT, Math.min(rate * DT, want - steer));
    r.step({ steer, ...inp });
    yaw += car.w.y * DT * DEG;
  };
  for (let t = 0, k = 0; t < secs; t += DT, k++) {
    go(c.most, { throttle, brake: 0, handbrake: 1 });
    if (log && k % 12 === 0) console.log(t.toFixed(1), 'kmh', (car.speed * 3.6).toFixed(0), 'turned', (-yaw).toFixed(0), 'slide', (car.slipAngle * DEG).toFixed(0), 'gear', car.gear);
  }
  const out = car.speed * 3.6, turned = Math.abs(yaw);
  let calm = 0, caught = 4;
  for (let t = 0; t < 4; t += DT) {
    go(0, { throttle: 0.5, brake: 0, handbrake: 0 });
    slide = Math.max(slide, Math.abs(car.slipAngle) * DEG);
    calm = Math.abs(car.slipAngle) * DEG < 5 && Math.abs(car.w.y) < 0.25 ? calm + DT : 0;
    if (calm > 0.25) {
      caught = t - 0.25;
      break;
    }
  }
  return { out, turned, caught: Math.max(0, caught), slide, after: Math.abs(yaw) - turned, tilt: r.tilt() };
}

/** Lever held on a slope (grade: rise per metre; +z is uphill for positive), from standing or from rolling. */
function park(surface: Surface, hand: Handbrake, tuning: object, grade: number, kmh = 0) {
  const st = pad(surface) as unknown as Record<string, unknown>;
  const k = Math.hypot(1, grade);
  st.heightAt = st.physicsHeightAt = (_x: number, z: number) => z * grade;
  st.normalAt = (_x: number, _z: number, o: { x: number; y: number; z: number }) => ((o.x = 0), (o.y = 1 / k), (o.z = -grade / k), o);
  st.ys = Array.from({ length: N }, (_, i) => i * grade);
  const car = newCar();
  Object.assign(car.params, tuning);
  car.updateInertia();
  car.handbrake = hand;
  car.reset(st as never, 20);
  const step = (handbrake: number, throttle = 0) => car.step(DT, { steer: 0, throttle, brake: 0, handbrake }, st as never);
  if (kmh) for (let t = 0; t < 30 && car.speed * 3.6 < kmh; t += DT) step(0, 1);
  for (let t = 0; t < 8; t += DT) step(1);
  const z = car.p.z;
  for (let t = 0; t < 5; t += DT) step(1);
  return { drift: car.p.z - z, kmh: car.speed * 3.6 };
}

if (Deno.args.includes('park=1')) {
  for (const [name, s] of Object.entries(SURFACES))
    for (const grade of [0, 0.08, -0.08, 0.18, -0.18]) {
      const a = park(s, HANDBRAKES.firmer, {}, grade), b = park(s, HANDBRAKES.firmer, {}, grade, 30);
      console.log(name.padEnd(12), String(grade).padStart(6), 'standing', a.drift.toFixed(3), 'm', a.kmh.toFixed(2), 'km/h | from 30', b.drift.toFixed(3), 'm', b.kmh.toFixed(2), 'km/h');
    }
  Deno.exit(0);
}

if (trace) {
  for (const th of [0, 1]) for (const v of [40, 60]) {
    console.log(`-- ${trace}, tarmac, ${v} km/h, throttle ${th}`);
    hairpin(SURFACES.tarmac, ALL[trace], {}, v, 1.5, 'keys', th, true);
  }
  Deno.exit(0);
}

const tunings: { id: string; tuning: object }[] = buggy ? [{ id: 'buggy', tuning: {} }] : [...new Map(CARS.map((c) => [JSON.stringify(c.tuning), c])).values()];
console.log(buggy ? 'trail buggy' : `${CARS.length} rally cars, ${tunings.length} different setup${tunings.length > 1 ? 's' : ''} (${tunings.map((c) => c.id).join(', ')})`);
let bad = 0;
const fault = (s: string) => (bad++, console.log('FAIL', s));
for (const id of ids) {
  const hand = ALL[id];
  console.log(`\n== ${hand.name}${id === DEFAULT_HANDBRAKE ? ' (default)' : ''}`);
  console.log('surface       80-0 m  full gas | 40 short        40 long         60 short        60 long         (turned, km/h left) | caught s  slide  tilt');
  for (const spec of tunings)
    for (const [name, s] of Object.entries(SURFACES)) {
      const a = stop(s, hand, spec.tuning), g = stop(s, hand, spec.tuning, 1);
      const cells: string[] = [];
      let caught = 0, slide = 0, tilt = 0;
      for (const v of [40, 60, 120])
        for (const secs of [0.6, 1.5])
          for (const how of Object.keys(CONTROLS) as (keyof typeof CONTROLS)[])
            for (const th of [0, 1]) {
              const h = hairpin(s, hand, spec.tuning, v, secs, how, th);
              caught = Math.max(caught, h.caught);
              slide = Math.max(slide, h.slide);
              tilt = Math.max(tilt, h.tilt);
              if (how === 'keys' && th === 0 && v < 100) cells.push(`${h.turned.toFixed(0).padStart(3)}° ${h.out.toFixed(0).padStart(2)}`.padEnd(16));
            }
      console.log(name.padEnd(12), a.m.toFixed(1).padStart(7), g.kmh > 2 ? `  ${g.kmh.toFixed(0)} km/h`.padEnd(9) : `${g.m.toFixed(0)} m`.padStart(7).padEnd(9), '|', cells.join(''), ' '.repeat(20), '|', caught.toFixed(1).padStart(6), slide.toFixed(0).padStart(7), tilt.toFixed(0).padStart(6));
      if (tilt > 45) fault(`${id}: rolls on ${name}`);
      if (id !== 'before' && caught >= 4) fault(`${id}: not caught on ${name}`);
      if (!buggy && id === 'firmer' && name === 'tarmac' && (a.m < 26 || a.m > 29)) fault('firmer: 26-29 m wanted');
      if (!buggy && id === 'rally' && name === 'tarmac' && (a.m < 25 || a.m > 30)) fault('rally: 25-30 m wanted');
      if (!buggy && id === 'arcade' && name === 'tarmac' && (a.m < 16 || a.m > 20)) fault('arcade: 16-20 m wanted');
    }
}
console.log(bad ? `\n${bad} faults` : '\nno faults');
if (bad) Deno.exit(1);
