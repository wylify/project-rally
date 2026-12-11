// WP7 phys6 bench: rocks the Baja Bug climbs, and how it rides whoops.
//   deno run -A --unstable-sloppy-imports scripts/trail-phys6-bench.ts [rocks|whoops|grip]
//
//  rocks   straight at one trail rock (under one side's wheels, and dead centre
//          under the belly) at a crawl, 20, 40 and 60 km/h, holding that speed:
//          over or stopped, the slowest it got (and the share of speed lost),
//          time to get past, damage, and the most the body tilted.
//  whoops  12 whoops of 0.45 m every 9 m (track.ts's shape), held at 50-110 km/h:
//          how far the body moves against how far the ground and the wheels do,
//          the pitch and how late it follows the ground, wheels off the ground.
//  grip    the bug's grip: a skid-pad and a climb up loose ground.
import { Vehicle } from '../src/vehicle.ts';
import type { DriveInput } from '../src/vehicle.ts';
import type { Surface } from '../src/biomes.ts';
import type { Obstacle } from '../src/stage.ts';
import { clamp, smoothstep } from '../src/noise.ts';
import { Damage } from '../src/damage.ts';
import { makeBuggy } from '../src/trail/vehicle.ts';
import { markClimbable, rockTop } from '../src/trail/rocks.ts';

const DT = 1 / 120;
const DIRT: Surface = { name: 'hardpack', grip: 0.86, rolling: 0.016, slipPeak: 0.17, falloff: 0.83, bumpiness: 0.02 };
const LOOSE: Surface = { name: 'verge', grip: 0.72, rolling: 0.03, slipPeak: 0.2, falloff: 0.75, bumpiness: 0.05 };
const mode = Deno.args[0] ?? 'all';

function strip(h: (z: number, x: number) => number = () => 0, obs: Obstacle[] = [], surface = DIRT) {
  const N = 1600;
  const xs = new Array(N).fill(0), zs = Array.from({ length: N }, (_, i) => i - 100), dxs = new Array(N).fill(0), dzs = new Array(N).fill(1);
  const e = 0.3;
  return {
    xs, zs, dxs, dzs, ys: zs.map((z) => h(z, 0)), length: N, level: NaN,
    heightAt: (x: number, z: number) => h(z, x),
    physicsHeightAt: (x: number, z: number) => h(z, x),
    normalAt: (x: number, z: number, out: { x: number; y: number; z: number }) => {
      const nx = h(z, x - e) - h(z, x + e), nz = h(z - e, x) - h(z + e, x), ny = 2 * e, l = Math.hypot(nx, ny, nz);
      out.x = nx / l; out.y = ny / l; out.z = nz / l;
    },
    surfaceAt: () => ({ surface, onRoad: false, dist: 0 }),
    obstaclesNear: (_x: number, _z: number, out: Obstacle[]) => { out.length = 0; for (const b of obs) out.push(b); return out; },
    distanceToRoad: (x: number) => Math.abs(x),
    nearestIndex: (_x: number, z: number) => clamp(Math.round(z + 100), 0, N - 1),
    checkpoints: [], notes: [], startIndex: 0, finishIndex: N, waterLevel: null,
  };
}

/** PARAMS='{"damper":3000}' tries other settings on the bug (for tuning). */
const OVERRIDE = JSON.parse(Deno.env.get('PARAMS') ?? '{}');
const bug = () => {
  const car = makeBuggy(new Vehicle());
  Object.assign(car.params, OVERRIDE);
  return car;
};
const f0 = (n: number, w = 5) => (Number.isFinite(n) ? n.toFixed(0) : '-').padStart(w);
const f1 = (n: number, w = 5) => (Number.isFinite(n) ? n.toFixed(1) : '-').padStart(w);
const f2 = (n: number, w = 5) => (Number.isFinite(n) ? n.toFixed(2) : '-').padStart(w);
const deg = (r: number) => (r * 180) / Math.PI;

/** Holds `kmh` (throttle and brake on the error), steering back to x = `x`. */
const cruise = (car: Vehicle, kmh: number, x = 0): DriveInput => {
  const err = kmh / 3.6 - car.forwardSpeed;
  return { steer: clamp((car.p.x - x) * 0.25 + car.v.x * 0.15, -1, 1), throttle: clamp(err * 0.6, 0, 1), brake: clamp(-err * 0.2, 0, 1), handbrake: 0 };
};

function start(car: Vehicle, st: never, z: number, kmh: number, x = 0): void {
  car.reset(st, 0);
  car.p.set(x, car.geometry.resetLift, z);
  car.v.set(0, 0, kmh / 3.6);
  for (const wh of car.wheels) wh.spinRate = kmh / 3.6 / car.params.wheelRadius;
  for (let t = 0; t < 1; t += DT) car.step(DT, cruise(car, kmh, x), st);
}

// ---------------------------------------------------------------- rocks
function rocks(): void {
  console.log('\n== Rocks: straight at one rock, holding the speed (throttle up to full) ==');
  console.log('where = under the left wheels, or dead centre under the belly; uphill = left wheels, on a 25% climb; across = left wheels, on a 30% side slope.');
  console.log('scale  top m | where  km/h | over?  | slowest km/h (lost) | secs past | damage: worst wheel suspension / body | most pitch / roll °');
  // (uphill: the rock on a 25% climb; across: on a 30% side slope, its low side.)
  const ground = { wheels: () => 0, centre: () => 0, uphill: (z: number) => Math.max(0, z - 5) * 0.25, across: (_z: number, x: number) => x * 0.3 };
  for (const scale of [0.45, 0.55, 0.65, 0.75, 0.85, 0.9, 1.0, 1.2])
    for (const where of (scale === 0.65 || scale === 0.85 ? ['wheels', 'centre', 'uphill', 'across'] : ['wheels', 'centre']) as (keyof typeof ground)[])
      for (const kmh of where === 'uphill' || where === 'across' ? [20, 40] : [6, 20, 40, 60]) {
        const RZ = 30;
        const o: Obstacle = { x: where === 'centre' ? 0 : 0.95, z: RZ, r: 1.1 * scale, kind: 'rock', scale };
        markClimbable(o); // as TrailTrack marks a rock
        const st = strip(ground[where], [o]) as never;
        const car = bug();
        start(car, st, 0, kmh);
        const dmg = new Damage();
        let slowest = Infinity, maxPitch = 0, maxRoll = 0, tPast = NaN, t0 = NaN;
        const reach = 1.4 * scale + 2.6;
        for (let t = 0; t < 40 && car.p.z < RZ + 8; t += DT) {
          car.step(DT, cruise(car, kmh), st);
          dmg.apply(car.hits);
          dmg.tick(DT);
          car.hits.length = 0;
          const near = car.p.z > RZ - reach && car.p.z < RZ + reach;
          if (near) {
            if (Number.isNaN(t0)) t0 = t;
            slowest = Math.min(slowest, car.forwardSpeed * 3.6);
            maxPitch = Math.max(maxPitch, Math.abs(deg(Math.asin(clamp(car.forward.y, -1, 1)))));
            maxRoll = Math.max(maxRoll, Math.abs(deg(Math.asin(clamp(car.right.y, -1, 1)))));
          }
          if (Number.isNaN(tPast) && car.p.z > RZ + reach) tPast = t - t0;
        }
        const over = car.p.z > RZ + 8 && car.up.y > 0.5;
        const susp = Math.max(...dmg.susp);
        const lost = (1 - Math.max(0, slowest) / kmh) * 100;
        console.log(
          `${f2(scale, 5)}  ${f2(rockTop(scale), 5)} | ${where.padEnd(6)} ${f0(kmh, 4)} | ${(over ? 'over' : 'STOP').padEnd(6)} | ${f0(Math.max(0, slowest), 5)} (${f0(lost, 3)}%)        | ${f1(tPast, 6)}    | ${f2(susp)} / ${f2(dmg.total)}       | ${f0(maxPitch, 3)} / ${f0(maxRoll, 3)}` +
            (o.climb ? '' : '   (solid)'),
        );
      }
}

// ---------------------------------------------------------------- whoops
/** As track.ts shapes whoops (shapeAt). */
const whoopsH = (n: number, size: number, sp: number) => (z: number) => {
  const len = (n + 1) * sp;
  if (z < 0 || z > len) return 0;
  const env = smoothstep(0, sp, z) * (1 - smoothstep(len - sp, len, z));
  return size * 0.5 * (1 - Math.cos((z * 2 * Math.PI) / sp)) * env;
};

function whoops(): void {
  const N = 12, SIZE = 0.45, SP = 9;
  const h = whoopsH(N, SIZE, SP);
  console.log(`\n== Whoops: ${N} x ${SIZE} m every ${SP} m, holding the speed (middle 8 whoops measured) ==`);
  console.log('body = how far the body (centre) goes up and down; ground = under the centre; wheel = suspension travel used (mean of 4)');
  console.log('km/h | body m / ground m (ratio) | wheel travel m | pitch ° body / ground, lag ms | wheel off ground % (skips/whoop) | all 4 off s | bump stops % | out km/h | roll° | body on ground %');
  for (const kmh of [50, 70, 90, 110]) {
    const st = strip(h) as never;
    const car = bug();
    start(car, st, -40, kmh);
    for (let t = 0; t < 10 && car.p.z < -0.5; t += DT) car.step(DT, cruise(car, kmh), st);
    const from = 2 * SP, to = (N - 2) * SP;
    let yMin = Infinity, yMax = -Infinity, gMin = Infinity, gMax = -Infinity;
    const cMin = [9, 9, 9, 9], cMax = [-9, -9, -9, -9];
    const pitch: number[] = [], gpitch: number[] = [];
    let scrape = 0, off = 0, n = 0, skips = 0, air = 0, longestAir = 0, bump = 0, maxRoll = 0;
    const offRun = [0, 0, 0, 0];
    const P = car.params;
    for (let t = 0; t < 20 && car.p.z < (N + 3) * SP; t += DT) {
      car.step(DT, cruise(car, kmh), st);
      car.hits.length = 0;
      maxRoll = Math.max(maxRoll, Math.abs(deg(Math.asin(clamp(car.right.y, -1, 1)))));
      if (car.p.z < from || car.p.z > to) continue;
      n++;
      yMin = Math.min(yMin, car.p.y); yMax = Math.max(yMax, car.p.y);
      const g = h(car.p.z); gMin = Math.min(gMin, g); gMax = Math.max(gMax, g);
      pitch.push(deg(Math.asin(clamp(car.forward.y, -1, 1))));
      const fz = car.p.z + 1.4 * car.forward.z, rz = car.p.z - 1.38 * car.forward.z;
      gpitch.push(deg(Math.atan2(h(fz) - h(rz), fz - rz)));
      let all = true;
      car.wheels.forEach((w, i) => {
        cMin[i] = Math.min(cMin[i], w.compression); cMax[i] = Math.max(cMax[i], w.compression);
        if (!w.contact) { off++; offRun[i] += DT; } else { if (offRun[i] >= 0.04) skips++; offRun[i] = 0; all = false; }
        if (w.compression > P.restLength - P.bumpStop) bump++;
      });
      if (all) { air += DT; longestAir = Math.max(longestAir, air); } else air = 0;
      if (car.bodyScrape > 0) scrape++;
    }
    // Lag: the shift (ms) that best lines the body's pitch up with the ground's.
    let bestLag = 0, best = -Infinity;
    for (let s = 0; s < 40; s++) {
      let c = 0;
      for (let i = 0; i + s < pitch.length; i++) c += pitch[i + s] * gpitch[i];
      if (c > best) { best = c; bestLag = s; }
    }
    const pp = (a: number[]) => Math.max(...a) - Math.min(...a);
    const travel = cMax.reduce((a, v, i) => a + v - cMin[i], 0) / 4;
    const body = yMax - yMin, ground = gMax - gMin;
    console.log(
      `${f0(kmh, 4)} | ${f2(body)} / ${f2(ground)} (${f2(body / ground, 4)})  | ${f2(travel, 6)}         | ${f1(pp(pitch))} / ${f1(pp(gpitch))}, ${f0(bestLag * DT * 1000, 4)}       | ${f1((off / n / 4) * 100, 5)} (${f2(skips / 8, 4)})                | ${f2(longestAir, 5)}       | ${f1((bump / n / 4) * 100, 5)}        | ${f0(car.forwardSpeed * 3.6, 4)}     | ${f0(maxRoll, 3)}   | ${f1((scrape / n) * 100)}`,
    );
  }
}

// ---------------------------------------------------------------- grip
function grip(): void {
  console.log('\n== Grip ==');
  // Skid-pad: the most cornering it holds on a 30 m circle of hardpack.
  for (const surface of [DIRT, LOOSE]) {
    let bestG = 0;
    for (let kmh = 30; kmh <= 90; kmh += 2) {
      const st = strip(() => 0, [], surface) as never;
      const car = bug();
      start(car, st, 0, kmh);
      const R = 30, cx = car.p.x - R;
      let ok = true;
      for (let t = 0; t < 6; t += DT) {
        const dx = car.p.x - cx, dz = car.p.z;
        const r = Math.hypot(dx, dz);
        const err = kmh / 3.6 - car.forwardSpeed;
        const steer = clamp(0.3 + (r - R) * 0.3, -1, 1);
        car.step(DT, { steer, throttle: clamp(err * 0.6, 0, 1), brake: 0, handbrake: 0 }, st);
        if (t > 3 && Math.abs(r - R) > 4) { ok = false; break; }
      }
      if (ok) bestG = Math.max(bestG, (kmh / 3.6) ** 2 / R / 9.81);
    }
    // Climb: full throttle from a standstill up 30% on this ground, 6 s.
    const slope = 0.3;
    const h = (z: number) => (z > 0 ? z * slope : 0);
    const st = strip(h, [], surface) as never;
    const car = bug();
    car.reset(st, 0);
    car.p.set(0, car.geometry.resetLift, 0.5);
    for (let t = 0; t < 0.6; t += DT) car.step(DT, { steer: 0, throttle: 0, brake: 1, handbrake: 0 }, st);
    let spin = 0, n = 0;
    for (let t = 0; t < 6; t += DT) {
      car.step(DT, { steer: clamp(car.p.x * 0.25 + car.v.x * 0.15, -1, 1), throttle: 1, brake: 0, handbrake: 0 }, st);
      for (const w of car.wheels) if (!w.front) { n++; if (w.slide > 0.5) spin++; }
    }
    // Brake: 60 -> 0 on the flat.
    const st2 = strip(() => 0, [], surface) as never;
    const c2 = bug();
    start(c2, st2, 0, 60);
    const z0 = c2.p.z;
    for (let t = 0; t < 10 && c2.forwardSpeed > 0.3; t += DT) c2.step(DT, { steer: 0, throttle: 0, brake: 1, handbrake: 0 }, st2);
    console.log(`${surface.name.padEnd(9)} | skid-pad 30 m: ${f2(bestG)} g | 30% climb from rest, 6 s: ${f0(car.forwardSpeed * 3.6)} km/h, rears spinning ${f0((spin / n) * 100)}% | brake 60-0: ${f1(c2.p.z - z0)} m`);
  }
}

if (mode === 'all' || mode === 'rocks') rocks();
if (mode === 'all' || mode === 'whoops') whoops();
if (mode === 'all' || mode === 'grip') grip();
