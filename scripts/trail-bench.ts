// Trail bench: the real vehicle model, set up as the trail buggy (and as a
// rally car to compare), over trail features on a test strip, then driven
// on autopilot down the fixed trail stages.
//   deno run -A --unstable-sloppy-imports scripts/trail-bench.ts [strip|drive|builder]
//   (builder: TRAIL BUILDER trails at the extreme settings, buggy only; not in 'all')
//
// Pass marks (docs/trail-mode-plan.md, WP2):
//  - whoops at 60 km/h: no rollover
//  - big jump: lands with the nose within ±25° of the slope (throttle held lifts
//    it a little: rear wheels first), no rollover
//  - air pitch: brake / throttle in the air moves the nose by 10°+ either way
//  - rock garden: crawled through
//  - fixed stages on autopilot: no rollovers, every gate driven through (orange too)
//    (judged by TrailRun, as in the game)
import * as THREE from 'three';
import { Vehicle, RALLY_GEOMETRY, defaultParams } from '../src/vehicle.ts';
import type { DriveInput } from '../src/vehicle.ts';
import type { Surface } from '../src/biomes.ts';
import type { Obstacle } from '../src/stage.ts';
import { valueNoise, smoothstep, clamp } from '../src/noise.ts';
import { makeBuggy } from '../src/trail/vehicle.ts';
import { TrailTrack } from '../src/trail/track.ts';
import { TRAIL_STAGES, trailSpecFromSeed } from '../src/trail/specs.ts';
import { TRAIL_BIOMES } from '../src/trail/biomes.ts';
import { parseOptsCode, withTrailBuild } from '../src/trail/build.ts';
import type { TrailSpec } from '../src/trail/types.ts';
import { TrailRun } from '../src/trail/mode.ts';
import { Knockables } from '../src/knock.ts';
import { cacti } from '../src/trail/cactus.ts';

const DT = 1 / 120;
const DIRT: Surface = { name: 'hardpack', grip: 0.86, rolling: 0.016, slipPeak: 0.17, falloff: 0.83, bumpiness: 0.02 };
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

// ---------------------------------------------------------------- the test strip
/** A straight strip along +z with the ground `h(z, x)`. */
function strip(h: (z: number, x: number) => number) {
  const N = 1600;
  const xs = new Array(N).fill(0), zs = Array.from({ length: N }, (_, i) => i - 100), dxs = new Array(N).fill(0), dzs = new Array(N).fill(1);
  const ys = zs.map((z) => h(z, 0));
  const e = 0.3;
  return {
    xs, zs, dxs, dzs, ys, length: N, level: NaN,
    heightAt: (x: number, z: number) => h(z, x),
    physicsHeightAt: (x: number, z: number) => h(z, x),
    normalAt: (x: number, z: number, o: { x: number; y: number; z: number }) => {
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

const whoops = (n: number, size: number, sp: number, at = 0) => (z: number) => {
  const s = z - at, len = n * sp;
  if (s < 0 || s > len) return 0;
  return size * 0.5 * (1 - Math.cos((s * 2 * Math.PI) / sp)) * smoothstep(0, sp, s) * (1 - smoothstep(len - sp, len, s));
};
/** As track.ts shapes them. */
const jump = (size: number, ramp: number, land: number, at = 0) => (z: number) => {
  const s = z - at;
  if (s < 0) return 0;
  return s <= ramp ? size * (s / ramp) ** 2 : size * (1 - smoothstep(0, land, s - ramp));
};
const drop = (size: number, at = 0) => (z: number) => {
  const s = z - at;
  if (s < 0) return 0;
  return s < 6 ? -size * smoothstep(0, 6, s) : -size * (1 - smoothstep(6, 156, s));
};
const rocks = (size: number, from: number, to: number) => (z: number, x: number) => {
  const env = smoothstep(from - 2, from + 6, z) * (1 - smoothstep(to - 6, to + 2, z));
  return size * smoothstep(0.15, 0.75, valueNoise(x * 0.85, z * 0.85, 211)) * env;
};

const fwd = new THREE.Vector3();
const pitchDeg = (car: Vehicle) => (Math.asin(clamp(fwd.set(0, 0, 1).applyQuaternion(car.q).y, -1, 1)) * 180) / Math.PI;
const rollDeg = (car: Vehicle) => (Math.asin(clamp(car.right.y, -1, 1)) * 180) / Math.PI;

interface Run {
  rolled: boolean;
  air: number; // longest time with all four wheels off
  maxRoll: number;
  hits: number; // landing knocks
  landPitch: number; // nose pitch minus ground slope at the first touchdown after the longest flight (deg)
  kmh: number; // speed at the end
  z: number;
  ok: boolean;
}

/** Brings the car up to `kmh` on the flat before z = 0, then drives with `inp` until z = `to`. */
function ride(kind: Car, h: (z: number, x: number) => number, kmh: number, to: number, inp: (car: Vehicle, t: number) => DriveInput, secs = 20): Run {
  const st = strip(h) as never;
  const car = vehicle(kind);
  car.reset(st, 0);
  car.p.set(0, h(-100, 0) + car.geometry.resetLift, -100);
  car.v.set(0, 0, kmh / 3.6);
  for (const wh of car.wheels) wh.spinRate = kmh / 3.6 / car.params.wheelRadius;
  // Settle and hold the speed to the start of the feature.
  for (let t = 0; t < 30 && car.p.z < -2; t += DT) {
    const err = kmh / 3.6 - car.forwardSpeed;
    car.step(DT, { steer: clamp(car.p.x * 0.3 + car.v.x * 0.2, -1, 1), throttle: clamp(err * 0.5, 0, 1), brake: clamp(-err * 0.3, 0, 1), handbrake: 0 }, st);
  }
  let air = 0, longest = 0, maxRoll = 0, landPitch = NaN, wasAir = false, rolled = false;
  const hits0 = car.hits.length;
  let t = 0;
  for (; t < secs && car.p.z < to; t += DT) {
    car.step(DT, inp(car, t), st);
    if (car.airborne) air += DT;
    else {
      if (wasAir && air > longest) {
        longest = air;
        const slope = (Math.atan((h(car.p.z + 1, car.p.x) - h(car.p.z - 1, car.p.x)) / 2) * 180) / Math.PI;
        landPitch = pitchDeg(car) - slope;
      }
      air = 0;
    }
    wasAir = car.airborne;
    maxRoll = Math.max(maxRoll, Math.abs(rollDeg(car)));
    if (car.up.y < 0.25) rolled = true;
  }
  const hits = car.hits.slice(hits0).filter((x) => x.kind === 'landing').length;
  return { rolled, air: longest, maxRoll, hits, landPitch, kmh: car.forwardSpeed * 3.6, z: car.p.z, ok: car.p.z >= to && !rolled };
}

/** Straight ahead, held on the strip's centreline, with this throttle (and brake). */
const ahead = (throttle: number, brake = 0) => (car: Vehicle): DriveInput => ({ steer: clamp(car.p.x * 0.25 + car.v.x * 0.15, -1, 1), throttle, brake, handbrake: 0 });

const f0 = (n: number) => (Number.isNaN(n) ? '   -' : n.toFixed(0).padStart(4));
const f1 = (n: number) => n.toFixed(1).padStart(5);

function stripTests(): number {
  let fails = 0;
  const line = (label: string, r: Run, pass: boolean) => {
    if (!pass) fails++;
    console.log(`${label.padEnd(34)} ${r.rolled ? 'ROLLED' : r.ok ? 'through' : 'STOPPED'} | air ${f1(r.air)} s | land ${f0(r.landPitch)}° | roll ${f0(r.maxRoll)}° | knocks ${r.hits} | out ${f0(r.kmh)} km/h ${pass ? '' : ' <-- FAIL'}`);
  };
  for (const kind of ['buggy', 'rally'] as Car[]) {
    const B = kind === 'buggy';
    console.log(`\n== ${kind.toUpperCase()} on the test strip ==`);
    for (const kmh of [40, 60, 80]) line(`whoops 12 x 0.5 m / 8 m at ${kmh}`, ride(kind, whoops(12, 0.5, 8), kmh, 110, ahead(0.6)), !B || kmh > 60 || !ride(kind, whoops(12, 0.5, 8), kmh, 110, ahead(0.6)).rolled);
    for (const kmh of [50, 70]) line(`kicker 1.0 m at ${kmh}`, ride(kind, jump(1, 14, 26), kmh, 80, ahead(0.6)), true);
    for (const kmh of [70, 90, 110]) {
      const r = ride(kind, jump(2.6, 24, 90), kmh, 160, ahead(0.7));
      line(`big jump 2.6 m at ${kmh}`, r, !B || (!r.rolled && Math.abs(r.landPitch) <= 25));
    }
    // Pitch in the air: from 90 km/h, brake / throttle held once off the lip.
    const off = (thr: number, brk: number) => (car: Vehicle) => (car.p.z > 24 && car.airborne ? ahead(thr, brk)(car) : ahead(0.7)(car));
    const nose = ride(kind, jump(2.6, 24, 90), 90, 160, off(0, 1));
    const tail = ride(kind, jump(2.6, 24, 90), 90, 160, off(1, 0));
    line('big jump 90, brake in the air', nose, true);
    line('big jump 90, throttle in the air', tail, !B || tail.landPitch - nose.landPitch >= 10);
    line('drop 1.5 m at 50', ride(kind, drop(1.5), 50, 60, ahead(0.5)), !B || !ride(kind, drop(1.5), 50, 60, ahead(0.5)).rolled);
    const crawl = ride(kind, rocks(0.4, 0, 40), 12, 45, ahead(0.45), 15);
    line('rock garden 0.4 m at 12 (15 s)', crawl, !B || crawl.ok);
  }
  return fails;
}

// ---------------------------------------------------------------- autopilot down the fixed stages
const OPTS = { time: 'noon', weather: 'clear', sectorKm: 2, changing: false } as const;

function drive(kind: Car, t: TrailTrack): { secs: number; kmh: number; resets: number; air: number; hits: number; done: boolean; gates: string; allGates: boolean; log: string[] } {
  const log: string[] = [];
  const car = vehicle(kind);
  car.reset(t as never, t.startIndex);
  const run = new TrailRun(t);
  const was = new THREE.Vector3().copy(car.p);
  const end = t.finishIndex;
  let i = t.startIndex, secs = 0, resets = 0, upside = 0, slow = 0, air = 0, longest = 0;
  const hits0 = car.hits.length;
  // Cacti fall over, as in the game (TrailView hands them to knock.ts as they are drawn).
  const kn = new Knockables();
  const owner = new THREE.Group();
  const known = new Set<Obstacle>();
  const near: Obstacle[] = [];
  let cactusHits = 0;
  while (i < end - 5 && secs < 3600) {
    const n = t.nearestIndex(car.p.x, car.p.z);
    if (n >= 0) i = Math.max(i, Math.min(n, i + 30));
    // Look ahead along the trail's racing line.
    const spd = Math.max(5, car.forwardSpeed);
    const L = Math.round(6 + spd * 0.55);
    const k = Math.min(t.length - 1, i + L);
    const off = t.lineAt(k);
    const tx = t.xs[k] - t.dzs[k] * off - car.p.x;
    const tz = t.zs[k] + t.dxs[k] * off - car.p.z;
    const ang = Math.atan2(tx, tz) - Math.atan2(car.forward.x, car.forward.z);
    // Back toward the line when it drifts off it: the road's side vector (-dz, dx) points right.
    const lateral = (car.p.x - t.xs[i]) * -t.dzs[i] + (car.p.z - t.zs[i]) * t.dxs[i];
    const steer = clamp(-Math.atan2(Math.sin(ang), Math.cos(ang)) * 2.2 - (lateral - t.lineAt(i)) * 0.12, -1, 1);
    // Speed for the bends ahead: v = sqrt(a * R) over the next 80 m.
    let vmax = kind === 'buggy' ? 34 : 30;
    for (let d = 10; d <= 80; d += 10) {
      const a = Math.min(t.length - 1, i + d), b = Math.min(t.length - 1, i + d + 10);
      let dh = Math.atan2(t.dxs[b], t.dzs[b]) - Math.atan2(t.dxs[a], t.dzs[a]);
      dh = Math.abs(Math.atan2(Math.sin(dh), Math.cos(dh)));
      const R = 10 / Math.max(dh, 1e-3);
      vmax = Math.min(vmax, Math.sqrt(6 * R) + d * 0.15);
    }
    if (t.halfAt(i) < 1.8) vmax = Math.min(vmax, 14);
    // Crests (the road falls away beyond a rise) and steep descents.
    for (let d = 10; d <= 60; d += 10) {
      const a = Math.min(t.length - 1, i + d), b = Math.min(t.length - 1, i + d + 15), c = Math.min(t.length - 1, i + d + 30);
      const fall = t.ys[b] - t.ys[a] - (t.ys[c] - t.ys[b]);
      if (fall > 0.6) vmax = Math.min(vmax, 22 + d * 0.15);
      if (t.ys[a] - t.ys[c] > 0.15 * (c - a)) vmax = Math.min(vmax, 12 + d * 0.1);
    }
    const err = vmax - car.forwardSpeed;
    // Off the throttle in the air, as a driver would (it would pitch the nose up).
    was.copy(car.p);
    car.step(DT, { steer, throttle: car.airborne ? 0 : clamp(err * 0.4, 0, 1), brake: car.airborne ? 0 : clamp(-err * 0.15, 0, 1), handbrake: 0 }, t as never);
    for (const o of t.obstaclesNear(car.p.x, car.p.z, near))
      if (o.knock && !known.has(o)) {
        known.add(o);
        kn.add(owner, 'cactus', { x: o.x, y: t.heightAt(o.x, o.z) - 0.15, z: o.z, rot: 0, s: o.scale }, []);
      }
    cacti.lastHit = null;
    kn.update(DT, car, t as never);
    if (cacti.lastHit) cactusHits++;
    secs += DT;
    run.step(was, car.p, secs);
    if (car.airborne) air += DT;
    else {
      if (air > 1.6) log.push(`  ${kind} ${air.toFixed(1)} s in the air, landing at ${i} (${where(t, i)})`);
      longest = Math.max(longest, air);
      air = 0;
    }
    upside = car.up.y < 0.3 ? upside + DT : 0;
    slow = car.speed < 1 ? slow + DT : 0;
    if (upside > 1 || slow > 4) {
      log.push(`  ${kind} reset at ${i}: ${upside > 1 ? 'on its roof/side' : 'stuck'} (${where(t, i)})`);
      resets++;
      car.reset(t as never, i + 5);
      upside = slow = 0;
    }
  }
  const total = t.gates.length; // (every gate, the orange warning gates too)
  const missed = run.nextGate();
  if (cactusHits) log.push(`  ${kind} knocked over ${cactusHits} cact${cactusHits > 1 ? 'i' : 'us'}`);
  if (missed) log.push(`  ${kind} first gate not driven through: ${missed.index} (half ${missed.half.toFixed(1)}, ${where(t, missed.index)})`);
  return { secs, kmh: ((end - t.startIndex) / secs) * 3.6, resets, air: longest, hits: car.hits.slice(hits0).filter((x) => x.kind === 'landing').length, done: i >= end - 5, gates: `${run.passed}/${total}`, allGates: run.passed === total, log };
}

/** What the trail is like at sample i: its kind, half width and any feature there. */
function where(t: TrailTrack, i: number): string {
  const f = t.features.filter((x) => i >= x.from - 40 && i <= x.to + 20).map((x) => `${x.kind} ${x.from}-${x.to} size ${x.size.toFixed(2)}`);
  const corner = t.notesIn(i - 30, i + 10).filter((n) => !n.kind).map((n) => `corner ${n.severity}`);
  return [t.kindAt(i), `half ${t.halfAt(i).toFixed(1)}`, ...f, ...corner].join(', ');
}

function driveTests(): number {
  let fails = 0;
  console.log('\n== Fixed trail stages on autopilot ==');
  console.log('stage                  car   | time    | avg km/h | resets | longest air | landing knocks | gates');
  for (const spec of TRAIL_STAGES) {
    const t = new TrailTrack(spec, OPTS);
    for (let k = 0; k < 2000 && !(t.complete && t.final >= t.length); k++) t.advance(t.length, 6000, performance.now() + 1e6);
    for (const kind of ['buggy', 'rally'] as Car[]) {
      const r = drive(kind, t);
      const pass = kind !== 'buggy' || (r.done && r.resets === 0 && r.allGates);
      if (!pass) fails++;
      const mm = Math.floor(r.secs / 60), ss = (r.secs % 60).toFixed(1).padStart(4, '0');
      console.log(`${spec.name.padEnd(22)} ${kind.padEnd(5)} | ${mm}:${ss} | ${f1(r.kmh)}    | ${String(r.resets).padStart(6)} | ${f1(r.air)} s     | ${String(r.hits).padStart(14)} | ${r.gates}${pass ? '' : '  <-- FAIL'}`);
      for (const l of r.log) console.log(l);
    }
  }
  return fails;
}

/** TRAIL BUILDER extremes (options codes, trail/build.ts), in every landscape. */
const EXTREMES: [string, string][] = [
  ['S1A0G2H2', 'terrain, tight, more gates, steep'],
  ['S2J2', 'speed, more jumps'],
  ['S2J2H2A0', 'speed, more jumps, steep, tight'],
  ['X1G2A0J2H2', 'changing every km, all extremes'],
  ['R0H2', 'less road, steep'],
  ['R2J2G0A2H0', 'more road, more jumps, fewer wide gates, gentle'],
];

function builderTests(): number {
  let fails = 0;
  console.log('\n== TRAIL BUILDER extremes on autopilot (buggy) ==');
  console.log('trail                                   | time    | avg km/h | resets | longest air | gates');
  // (Codes after 'builder' replace the list; BIOMES=alpine,jungle picks landscapes.)
  const list: [string, string][] = Deno.args.length > 1 ? Deno.args.slice(1).map((c) => [c, c]) : EXTREMES;
  const only = Deno.env.get('BIOMES')?.split(',');
  for (const [code, what] of list)
    for (const b of TRAIL_BIOMES.filter((x) => !only || only.includes(x.id)))
      for (const seed of (Deno.env.get("SEEDS")?.split(",").map(Number) ?? [31337, 90210])) {
        const o = parseOptsCode(code)!;
        const spec: TrailSpec = withTrailBuild(trailSpecFromSeed(seed, 0, { biome: b.id, lengthKm: 6 }), o.style, o.build);
        const t = new TrailTrack(spec, OPTS);
        for (let k = 0; k < 2000 && !(t.complete && t.final >= t.length); k++) t.advance(t.length, 6000, performance.now() + 1e6);
        const r = drive('buggy', t);
        const pass = r.done && r.resets === 0 && r.allGates;
        if (!pass) fails++;
        const mm = Math.floor(r.secs / 60), ss = (r.secs % 60).toFixed(1).padStart(4, '0');
        console.log(`${`${code} ${b.id} ${seed}`.padEnd(39)} | ${mm}:${ss} | ${f1(r.kmh)}    | ${String(r.resets).padStart(6)} | ${f1(r.air)} s     | ${r.gates}${pass ? '' : `  <-- FAIL (${what})`}`);
        for (const l of r.log) console.log(l);
      }
  return fails;
}

let fails = 0;
if (mode === 'builder') fails += builderTests();
else {
  if (mode !== 'drive') fails += stripTests();
  if (mode !== 'strip') fails += driveTests();
}
console.log(`\nfails: ${fails}`);
