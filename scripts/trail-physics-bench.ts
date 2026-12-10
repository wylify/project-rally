// WP7 physics bench (playtest notes C2–C6): the real vehicle model on test
// strips, before/after numbers for each fix.
//   deno run -A --unstable-sloppy-imports scripts/trail-physics-bench.ts [climb|offtrail|roll|land|bush|cactus]
//
//  climb  C2  full throttle up steady slopes from a crawl: gear changes, speed
//  offtrail C3  steered off the fixed trail stages at speed: rolls, and energy
//               the physics adds (a catapult)
//  roll     C4  a side roll at speed: energy gained, how far it goes, when it stops
//  land     C5  drops and big jumps, five in a row: suspension damage
//  bush   C6  driving into a desert shrub: speed kept, damage
//  cactus      driving into a desert cactus: knocked over, speed kept, damage
import * as THREE from 'three';
import { Vehicle, RALLY_GEOMETRY, defaultParams } from '../src/vehicle.ts';
import type { DriveInput } from '../src/vehicle.ts';
import type { Surface } from '../src/biomes.ts';
import type { Obstacle } from '../src/stage.ts';
import { clamp, smoothstep } from '../src/noise.ts';
import { Damage } from '../src/damage.ts';
import { makeBuggy } from '../src/trail/vehicle.ts';
import { TrailTrack } from '../src/trail/track.ts';
import { TRAIL_STAGES } from '../src/trail/specs.ts';
import { Knockables } from '../src/knock.ts';
import { cacti } from '../src/trail/cactus.ts';

const DT = 1 / 120;
const DIRT: Surface = { name: 'hardpack', grip: 0.86, rolling: 0.016, slipPeak: 0.17, falloff: 0.83, bumpiness: 0.02 };
const VERGE: Surface = { name: 'verge', grip: 0.72, rolling: 0.03, slipPeak: 0.2, falloff: 0.75, bumpiness: 0.05 };
const mode = Deno.args[0] ?? 'all';

type Car = 'buggy' | 'rally';
function vehicle(kind: Car): Vehicle {
  const car = new Vehicle();
  if (kind === 'buggy') makeBuggy(car);
  else {
    Object.assign(car.params, defaultParams);
    car.setGeometry(RALLY_GEOMETRY);
  }
  return car;
}

interface StripOpts {
  h?: (z: number, x: number) => number;
  /** Half width of the road; beyond it the ground is the verge. */
  half?: number;
  obstacles?: Obstacle[];
}
function strip(o: StripOpts = {}) {
  const h = o.h ?? (() => 0);
  const half = o.half ?? Infinity;
  const N = 1600;
  const xs = new Array(N).fill(0), zs = Array.from({ length: N }, (_, i) => i - 100), dxs = new Array(N).fill(0), dzs = new Array(N).fill(1);
  const ys = zs.map((z) => h(z, 0));
  const e = 0.3;
  const obs = o.obstacles ?? [];
  return {
    xs, zs, dxs, dzs, ys, length: N, level: NaN,
    heightAt: (x: number, z: number) => h(z, x),
    physicsHeightAt: (x: number, z: number) => h(z, x),
    normalAt: (x: number, z: number, out: { x: number; y: number; z: number }) => {
      const nx = h(z, x - e) - h(z, x + e), nz = h(z - e, x) - h(z + e, x), ny = 2 * e, l = Math.hypot(nx, ny, nz);
      out.x = nx / l; out.y = ny / l; out.z = nz / l;
    },
    surfaceAt: (x: number) => (Math.abs(x) < half ? { surface: DIRT, onRoad: true, dist: Math.abs(x) } : { surface: VERGE, onRoad: false, dist: Math.abs(x) }),
    obstaclesNear: (_x: number, _z: number, out: Obstacle[]) => { out.length = 0; for (const b of obs) out.push(b); return out; },
    distanceToRoad: (x: number) => Math.abs(x),
    nearestIndex: (_x: number, z: number) => clamp(Math.round(z + 100), 0, N - 1),
    checkpoints: [], notes: [], startIndex: 0, finishIndex: N, waterLevel: null,
  };
}

const f1 = (n: number) => n.toFixed(1).padStart(6);
const f0 = (n: number) => n.toFixed(0).padStart(5);
const keep = (car: Vehicle, x = 0) => clamp((car.p.x - x) * 0.25 + car.v.x * 0.15, -1, 1);

function place(car: Vehicle, st: never, z: number, kmh: number, h: (z: number, x: number) => number = () => 0) {
  car.reset(st, 0);
  car.p.set(0, h(z, 0) + car.geometry.resetLift, z);
  car.v.set(0, 0, kmh / 3.6);
  for (const wh of car.wheels) wh.spinRate = kmh / 3.6 / car.params.wheelRadius;
  for (let t = 0; t < 0.6; t += DT) car.step(DT, { steer: 0, throttle: 0, brake: 0, handbrake: 0 }, st);
}

// ---------------------------------------------------------------- C2 climb
function climb(): void {
  console.log('\n== C2: full throttle up a slope from 10 km/h (15 s) ==');
  console.log('car    surface  slope | shifts | up/down pairs <1.5 s | km/h after 5 s / 15 s | metres');
  for (const kind of ['buggy', 'rally'] as Car[])
    for (const surf of ['dirt', 'loose'])
      for (const slope of [0, 0.1, 0.2, 0.3, 0.4]) {
        const h = (z: number) => (z > 0 ? z * slope : 0);
        const st = strip({ h }) as never;
        if (surf === 'loose') (st as { surfaceAt: unknown }).surfaceAt = () => ({ surface: VERGE, onRoad: false, dist: 0 });
        const car = vehicle(kind);
        place(car, st, 0.5, 10, h);
        let shifts = 0, hunts = 0, last = car.gear, lastT = -9, lastDir = 0, v5 = 0;
        const z0 = car.p.z;
        for (let t = 0; t < 15; t += DT) {
          car.step(DT, { steer: keep(car), throttle: 1, brake: 0, handbrake: 0 }, st);
          if (car.gear !== last) {
            const dir = Math.sign(car.gear - last);
            shifts++;
            if (dir !== lastDir && lastDir !== 0 && t - lastT < 1.5) hunts++;
            lastDir = dir;
            lastT = t;
            last = car.gear;
          }
          if (Math.abs(t - 5) < DT / 2) v5 = car.forwardSpeed * 3.6;
        }
        console.log(`${kind.padEnd(6)} ${surf.padEnd(7)} ${(slope * 100).toFixed(0).padStart(4)}% | ${f0(shifts)}  | ${f0(hunts)}                | ${f0(v5)} / ${f0(car.forwardSpeed * 3.6)}          | ${f0(car.p.z - z0)}`);
      }
}

// ---------------------------------------------------------------- C3 off the trail
/**
 * The fixed trail stages: from a run-up along the trail at 50, 75 and 100
 * km/h, the car is steered off it every 211 m, to either side, aiming 25 m
 * out, and held there at speed for 4 s. Counts rolls, and the most energy
 * (kinetic + height, per kg) gained in any 0.25 s: the engine adds at most
 * ~35; more is the physics flinging the car.
 */
function offTrail(): void {
  console.log('\n== C3/C4: steered off the fixed trail stages at speed (slow: about two minutes) ==');
  const OPTS = { time: 'noon', weather: 'clear', sectorKm: 2, changing: false } as const;
  let total = 0, rolls = 0, quick = 0;
  const gains: number[] = [];
  for (const spec of TRAIL_STAGES) {
    const t = new TrailTrack(spec, OPTS);
    for (let k = 0; k < 2000 && !(t.complete && t.final >= t.length); k++) t.advance(t.length, 6000, performance.now() + 1e6);
    for (let i0 = 500; i0 < t.length - 600; i0 += 211)
      for (const kmh of [50, 75, 100])
        for (const side of [-1, 1]) {
          const car = vehicle('buggy');
          car.reset(t as never, i0 - 40);
          car.v.set((t.dxs[i0 - 40] * kmh) / 3.6, 0, (t.dzs[i0 - 40] * kmh) / 3.6);
          for (const wh of car.wheels) wh.spinRate = kmh / 3.6 / car.params.wheelRadius;
          const ring: number[] = [];
          let i = i0 - 40, left = -1, rolledAt = NaN, gain = 0;
          for (let s = 0; s < 9; s += DT) {
            const n = t.nearestIndex(car.p.x, car.p.z);
            if (n >= 0) i = Math.max(i, Math.min(n, i + 30));
            const k = Math.min(t.length - 1, i + 15);
            const off = i >= i0 ? side * (t.halfAt(k) + 25) : 0;
            const ang = Math.atan2(t.xs[k] - t.dzs[k] * off - car.p.x, t.zs[k] + t.dxs[k] * off - car.p.z) - Math.atan2(car.forward.x, car.forward.z);
            const steer = clamp(-Math.atan2(Math.sin(ang), Math.cos(ang)) * 2.2, -1, 1);
            const err = kmh / 3.6 - car.forwardSpeed;
            car.step(DT, { steer, throttle: clamp(err * 0.4, 0, 1), brake: clamp(-err * 0.15, 0, 1), handbrake: 0 }, t as never);
            car.hits.length = 0;
            if (left < 0 && t.distanceToRoad(car.p.x, car.p.z) > t.halfAt(i)) left = s;
            const E = 0.5 * car.speed * car.speed + 9.81 * car.p.y;
            ring.push(E);
            if (ring.length > 30) ring.shift();
            if (left >= 0 && ring.length === 30) gain = Math.max(gain, E - Math.min(...ring));
            if (left >= 0 && Number.isNaN(rolledAt) && car.up.y < 0.25) rolledAt = s - left;
            if (left >= 0 && s - left > 4) break;
          }
          if (left < 0) continue;
          total++;
          gains.push(gain);
          if (rolledAt < 4) rolls++;
          if (rolledAt < 1) quick++;
        }
  }
  gains.sort((a, b) => a - b);
  console.log(`left the trail ${total} times | rolled within 4 s: ${rolls}, within 1 s: ${quick}`);
  console.log(`energy gained in 0.25 s, J/kg: p90 ${gains[Math.floor(gains.length * 0.9)].toFixed(0)} p99 ${gains[Math.floor(gains.length * 0.99)].toFixed(0)} max ${gains[gains.length - 1].toFixed(0)}`);
}

// ---------------------------------------------------------------- C4 roll
function roll(): void {
  console.log('\n== C4: sliding sideways at speed, tipped 70° and rolling (both ways), coasting ==');
  console.log('car    km/h way | energy gained in 0.25 s J/kg | highest m | travel m | rest after s');
  for (const kind of ['buggy', 'rally'] as Car[])
    for (const kmh of [40, 70, 100])
      for (const way of [-1, 1]) {
        const st = strip() as never;
        const car = vehicle(kind);
        place(car, st, 0, 0);
        car.q.setFromEuler(new THREE.Euler(0, 0, -1.2 * way));
        car.p.y = car.geometry.resetLift + 0.4;
        car.v.set(kmh / 3.6, 0, 0);
        car.w.set(0, 0, -3 * way);
        const ring: number[] = [];
        let gain = 0, top = 0, rest = NaN;
        const x0 = car.p.x, y0 = car.p.y;
        for (let t = 0; t < 15; t += DT) {
          car.step(DT, { steer: 0, throttle: 0, brake: 0, handbrake: 0 }, st);
          car.hits.length = 0;
          const E = 0.5 * car.speed * car.speed + 9.81 * car.p.y;
          ring.push(E);
          if (ring.length > 30) ring.shift();
          gain = Math.max(gain, E - Math.min(...ring));
          top = Math.max(top, car.p.y - y0);
          if (Number.isNaN(rest) && car.speed < 0.5 && car.w.length() < 0.5 && t > 0.5) rest = t;
        }
        console.log(`${kind.padEnd(6)} ${f0(kmh)} ${way > 0 ? ' +' : ' -'}  | ${f1(gain)}                       | ${f1(top)}    | ${f1(Math.hypot(car.p.x - x0, car.p.z))}  | ${Number.isNaN(rest) ? '  -' : f1(rest)}`);
      }
}

// ---------------------------------------------------------------- C5 land
/** As track.ts shapes a big jump: a ramp up, then a long landing slope. */
const bigJump = (size: number, ramp: number, land: number) => (z: number) => {
  if (z < 0) return 0;
  return z <= ramp ? size * (z / ramp) ** 2 : size * (1 - smoothstep(0, land, z - ramp));
};
function land(): void {
  console.log('\n== C5: landings, suspension damage (5 runs in a row on one car; the HUD says SUSPENSION over 0.4) ==');
  console.log('car    case                        | air s | sink m/s | knocks | worst susp after 5');
  const cases: [string, (z: number, x: number) => number, number, number, number][] = [];
  for (const drop of [2, 4, 6]) cases.push([`flat drop ${drop} m at 60`, () => 0, 60, drop, 0]);
  for (const kmh of [100, 120, 140])
    for (const pitch of [0, 1, -1]) cases.push([`big jump 2.6 m at ${kmh}${pitch > 0 ? ' thr' : pitch < 0 ? ' brk' : ''}`, bigJump(2.6, 24, 90), kmh, 0, pitch]);
  for (const kind of ['buggy', 'rally'] as Car[])
    for (const [label, h, kmh, drop, pitch] of cases) {
      const dmg = new Damage();
      let knocks = 0, sink = 0, longest = 0;
      for (let run = 0; run < 5; run++) {
        const st = strip({ h }) as never;
        const car = vehicle(kind);
        place(car, st, -40, kmh, h);
        car.p.y += drop;
        let air = 0;
        for (let t = 0; t < 6 && car.p.z < 150; t += DT) {
          const inAir = car.airborne && car.p.z > 0;
          const thr = inAir ? Math.max(0, pitch) : clamp((kmh / 3.6 - car.forwardSpeed) * 0.5, 0, 1);
          car.step(DT, { steer: keep(car), throttle: thr, brake: inAir ? Math.max(0, -pitch) : 0, handbrake: 0 }, st);
          if (car.airborne) air += DT;
          else air = 0;
          longest = Math.max(longest, air);
          sink = Math.max(sink, -car.v.y);
          knocks += car.hits.filter((x) => x.kind === 'landing').length;
          dmg.apply(car.hits);
          dmg.tick(DT);
          car.hits.length = 0;
        }
      }
      console.log(`${kind.padEnd(6)} ${label.padEnd(27)} | ${f1(longest)} | ${f1(sink)}   | ${f0(knocks)}  | ${Math.max(...dmg.susp).toFixed(2)}`);
    }
}

// ---------------------------------------------------------------- C6 bush
function bush(): void {
  console.log('\n== C6: straight into a desert shrub (scale 1.2) ==');
  console.log('car    km/h      | at touch -> slowest in 1 s | through | damage total (front)');
  for (const kind of ['buggy', 'rally'] as Car[])
    for (const soft of [false, true])
      for (const kmh of [30, 60, 90]) {
        if (kind === 'rally' && soft) continue;
        const o: Obstacle = { x: 0.3, z: 20, r: 0.35 * 1.2, kind: 'tree', scale: 1.2, sp: 'shrub' };
        if (soft) o.soft = { reach: 1, h: 1.7 }; // as TrailTrack marks a shrub
        const st = strip({ obstacles: [o] }) as never;
        const car = vehicle(kind);
        place(car, st, 0, kmh);
        const dmg = new Damage();
        let after = NaN, tHit = NaN, atTouch = NaN;
        for (let t = 0; t < 4; t += DT) {
          car.step(DT, { steer: keep(car), throttle: 0.5, brake: 0, handbrake: 0 }, st);
          if (Number.isNaN(tHit) && car.p.z > 20 - 4) { tHit = t; atTouch = car.forwardSpeed * 3.6; }
          if (t > tHit && t < tHit + 1) after = Number.isNaN(after) ? car.forwardSpeed * 3.6 : Math.min(after, car.forwardSpeed * 3.6);
          dmg.apply(car.hits);
          dmg.tick(DT);
          car.hits.length = 0;
        }
        console.log(`${kind.padEnd(6)} ${f0(kmh)} ${soft ? 'soft' : 'hard'} | ${f0(atTouch)} -> ${f0(after)}           | ${car.p.z > 24 ? 'yes' : 'NO '}     | ${dmg.total.toFixed(2)} (${dmg.front.toFixed(2)})`);
      }
}

// ---------------------------------------------------------------- cactus
function cactus(): void {
  console.log('\n== Cactus: straight into a desert cactus at a steady speed ==');
  console.log('car    scale km/h  how   | before -> after (lost)  | through | damage total (front)');
  for (const kind of ['buggy', 'rally'] as Car[])
    for (const knockable of [false, true])
      for (const scale of [0.8, 1.3])
        for (const kmh of [30, 60, 90]) {
          if (kind === 'rally' && knockable) continue;
          const o: Obstacle = { x: 0.3, z: 20, r: 0.35 * scale, kind: 'tree', scale, sp: 'cactus' };
          const kn = new Knockables();
          if (knockable) {
            o.knock = true; // as TrailTrack marks a cactus
            kn.add(new THREE.Group(), 'cactus', { x: o.x, y: 0, z: o.z, rot: 0, s: scale }, []);
          }
          const st = strip({ obstacles: [o] }) as never;
          const car = vehicle(kind);
          place(car, st, 0, kmh);
          cacti.lastHit = null;
          const dmg = new Damage();
          let before = NaN, after = NaN, tHit = NaN;
          for (let t = 0; t < 4; t += DT) {
            const sp = Math.hypot(car.v.x, car.v.z) * 3.6;
            // Cruise at the test speed up to the cactus, then hold the throttle.
            const throttle = Number.isNaN(tHit) ? clamp((kmh - car.forwardSpeed * 3.6) / 8, 0, 1) : 0.5;
            car.step(DT, { steer: keep(car), throttle, brake: 0, handbrake: 0 }, st);
            if (knockable) kn.update(DT, car, st);
            const now = Math.hypot(car.v.x, car.v.z) * 3.6;
            if (Number.isNaN(tHit) && (now < sp - 2 || cacti.lastHit)) { tHit = t; before = sp; }
            if (t >= tHit && t < tHit + 0.3) after = Number.isNaN(after) ? now : Math.min(after, now);
            dmg.apply(car.hits);
            dmg.tick(DT);
            car.hits.length = 0;
          }
          const lost = (1 - after / before) * 100;
          console.log(`${kind.padEnd(6)} ${scale.toFixed(1).padStart(5)} ${f0(kmh)}  ${knockable ? 'knock' : 'solid'} | ${f0(before)} -> ${f0(after)} (${lost.toFixed(0).padStart(3)}%) | ${car.p.z > 24 ? 'yes' : 'NO '}     | ${dmg.total.toFixed(2)} (${dmg.front.toFixed(2)})`);
        }
}

if (mode === 'all' || mode === 'climb') climb();
if (mode === 'all' || mode === 'offtrail') offTrail();
if (mode === 'all' || mode === 'roll') roll();
if (mode === 'all' || mode === 'land') land();
if (mode === 'all' || mode === 'bush') bush();
if (mode === 'all' || mode === 'cactus') cactus();
