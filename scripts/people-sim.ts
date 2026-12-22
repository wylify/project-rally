// Drives a car at 30, 80 and 150 km/h past and into the people on real stages
// (peopleAside.ts), with the spectators the stage places and the guests the
// street really draws. Reports anyone overlapping the car, the highest speed
// anyone moved at, single-frame moves (faster than a person can), and hides:
// all but the speed must be 0. One stage per run; run stages side by side:
//   deno run -A --unstable-sloppy-imports scripts/people-sim.ts sakura-oldtown
// The car keeps out of the houses and the creek, as the real one must.

import { Stage } from '../src/stage.ts';
import { biomeById, specById, withLevels } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { PeopleAside, type CarState, type PeopleWorld } from '../src/peopleAside.ts';
import { strollers, type StreetHost } from '../src/nipponStreet.ts';
import { Guests } from '../src/onsenPeople.ts';
import { inChannel } from '../src/nipponStream.ts';

const HW = 0.88;
const HL = 2.05;
/** Someone this close to the car's outline counts as overlapping it (m). */
const BODY = 0.25;
/** Faster than this between two frames is not a person running (m/s). */
const HUMAN = 5.3;

const id = Deno.args[0] ?? 'sakura-oldtown';
const spec = withLevels(specById(id));
const stage = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
const world = stage as unknown as PeopleWorld;
const people = new PeopleAside();
const homes: { x: number; z: number }[] = [];
let hides = 0;
const draw = (_x: number, _z: number, dy: number) => {
  if (dy < -5) hides++;
};

let spectators = 0;
for (const p of stage.props)
  if (p.kind === 'spectator') {
    spectators++;
    homes.push({ x: p.x, z: p.z });
    people.add({ owner: stage, members: [{ x: p.x, z: p.z }], ground: (x, z) => stage.heightAt(x, z), yaw: p.rot, draw }, world);
  }
const made = new Guests();
const host = stage.creekHost;
if (host)
  strollers({ road: stage, b: stage.biome, a: 0, e: stage.length, k: 0, plots: (stage as unknown as { fabric: { plots: unknown[] } }).fabric.plots, sh: host, half: (i: number) => stage.halfAt(i) } as unknown as StreetHost, made);
let guests = 0;
let refused = 0;
for (const m of made.made) {
  if (people.add({ ...m.spec, owner: stage, draw }, world)) {
    guests += m.spec.members.length;
    homes.push(...m.spec.members);
  } else refused += m.spec.members.length;
}
hides = 0;
console.log(`${id}: ${spectators} spectators, ${guests} guests (${refused} with nowhere to go: not placed)`);

/** Is any part of the car's outline, at (x, z) heading (fx, fz), in a house or the creek? */
const obs: ReturnType<Stage['obstaclesNear']> = [];
function blocked(x: number, z: number, fx: number, fz: number): boolean {
  stage.obstaclesNear(x, z, obs);
  for (let a = -HL; a <= HL + 1e-6; a += HL / 8)
    for (let s = -HW; s <= HW + 1e-6; s += HW / 3) {
      const px = x + fx * a + fz * s;
      const pz = z + fz * a - fx * s;
      if (host && inChannel(host, px, pz)) return true;
      for (const o of obs) {
        const b = o.box;
        if (!b || o.kind !== 'house') continue;
        const rx = px - b.cx;
        const rz = pz - b.cz;
        if (Math.abs(rx * b.ux + rz * b.uz) < b.hw && Math.abs(rz * b.ux - rx * b.uz) < b.hd) return true;
      }
    }
  return false;
}

/** Where the car is at time t (null: the run is over). */
type Path = (t: number, dt: number) => { x: number; z: number; fx?: number; fz?: number; off?: boolean } | null;

// Along the road from 180 m before to 60 m after, `off` to the side (weaving by `weave`).
const along = (kmh: number, off: number, weave = 0) => (spot: number): Path => {
  const v = kmh / 3.6;
  const i0 = Math.max(1, spot - 180);
  const i1 = Math.min(stage.length - 2, spot + 60);
  let cur = 0;
  let px = NaN;
  let pz = NaN;
  let dist = 0;
  let stopped = 0;
  return (_t, dt) => {
    const i = i0 + dist;
    if (i >= i1 || stopped > 2) return null;
    const k = Math.floor(i);
    const f = i - k;
    const l = Math.hypot(stage.dxs[k], stage.dzs[k]) || 1;
    const tx = stage.dxs[k] / l;
    const tz = stage.dzs[k] / l;
    const x0 = stage.xs[k] + (stage.xs[k + 1] - stage.xs[k]) * f;
    const z0 = stage.zs[k] + (stage.zs[k + 1] - stage.zs[k]) * f;
    const want = off + weave * Math.sin((dist / v) * 1.7);
    // Sideways no faster than a car can go (it points where it goes, within some 20 degrees).
    let next = cur + Math.max(-v * dt * 0.35, Math.min(v * dt * 0.35, want - cur));
    // A wall in the way: nearer the middle of the road, and if that is no good either it stands there.
    for (let tries = 0; ; tries++) {
      const x = x0 - tz * next;
      const z = z0 + tx * next;
      const hx = Number.isNaN(px) || Math.hypot(x - px, z - pz) < 1e-4 ? tx : (x - px) / Math.hypot(x - px, z - pz);
      const hz = Number.isNaN(px) || Math.hypot(x - px, z - pz) < 1e-4 ? tz : (z - pz) / Math.hypot(x - px, z - pz);
      if (!blocked(x, z, hx, hz)) {
        cur = next;
        px = x;
        pz = z;
        dist += v * dt;
        return { x, z, fx: hx, fz: hz };
      }
      if (tries > 30 || Math.abs(next) < 0.05) {
        if (Number.isNaN(px)) {
          dist += v * dt;
          return { x, z, fx: hx, fz: hz, off: true };
        }
        stopped += dt;
        return { x: px, z: pz };
      }
      next *= 0.85;
    }
  };
};
// Straight off the road at someone, until a wall stops it (and it stands there).
const into = (kmh: number) => (spot: number): Path => {
  const h = homes.find((p) => Math.abs(stage.nearestIndex(p.x, p.z) - spot) < 30);
  if (!h) return () => null;
  const i = Math.max(1, stage.nearestIndex(h.x, h.z) - 30);
  const d = Math.hypot(h.x - stage.xs[i], h.z - stage.zs[i]);
  const ux = (h.x - stage.xs[i]) / d;
  const uz = (h.z - stage.zs[i]) / d;
  const v = kmh / 3.6;
  let at = 0;
  let stopped = 0;
  return (t, dt) => {
    const n = Math.min(v * t, d + 12);
    if (!stopped && !blocked(stage.xs[i] + ux * n, stage.zs[i] + uz * n, ux, uz)) at = n;
    else stopped += dt;
    if (stopped > 2 || at >= d + 12) return null;
    return { x: stage.xs[i] + ux * at, z: stage.zs[i] + uz * at };
  };
};
// Creeping up to someone, stopping, backing off.
const creep = (spot: number): Path => {
  const at = into(12)(spot);
  return (t, dt) => (t < 12 ? at(t, dt) : t < 18 ? at(12 - (t - 12), dt) : null);
};

// Twelve places along the road where people are.
const all = [...new Set(homes.map((h) => Math.round(stage.nearestIndex(h.x, h.z) / 80) * 80))].filter((i) => i > 60).sort((a, b) => a - b);
const spots = Array.from({ length: Math.min(12, all.length) }, (_, k) => all[Math.floor((k * all.length) / Math.min(12, all.length))]);

let failed = false;
let top = 0;
const last: number[] = [];
function drive(name: string, kmh: number, fps: number, path: (spot: number) => Path): void {
  const dt = 1 / fps;
  let overlaps = 0;
  let jumps = 0;
  let fastest = 0;
  hides = 0;
  for (const spot of spots) {
    people.reset();
    const at = path(spot);
    let prev = at(0, dt);
    if (!prev) continue;
    const car: CarState = { x: prev.x, z: prev.z, vx: 0, vz: 0, fx: 0, fz: 1, halfW: HW, halfL: HL };
    last.length = 0;
    for (let t = dt, frame = 0; ; t += dt, frame++) {
      const p = at(t, dt);
      if (!p) break;
      car.vx = (p.x - prev.x) / dt;
      car.vz = (p.z - prev.z) / dt;
      const l = Math.hypot(car.vx, car.vz);
      if (p.fx !== undefined) {
        car.fx = p.fx;
        car.fz = p.fz!;
      } else if (l > 0.3) {
        car.fx = car.vx / l;
        car.fz = car.vz / l;
      }
      car.x = p.x;
      car.z = p.z;
      prev = p;
      people.update(dt, car, world);
      let n = 0;
      people.each((x, z) => {
        if (p.off) return;
        const rx = x - car.x;
        const rz = z - car.z;
        if (Math.abs(rx * car.fx + rz * car.fz) < HL + BODY && Math.abs(rx * car.fz - rz * car.fx) < HW + BODY) overlaps++;
        // (The first frames place them for a car that was not there before.)
        if (frame > 1) {
          const v = Math.hypot(x - last[n], z - last[n + 1]) / dt;
          fastest = Math.max(fastest, v);
          if (v > HUMAN) jumps++;
        }
        last[n] = x;
        last[n + 1] = z;
        n += 2;
      });
    }
  }
  top = Math.max(top, fastest);
  if (overlaps || jumps || hides) failed = true;
  console.log(`  ${name.padEnd(18)} ${String(kmh).padStart(3)} km/h ${fps} fps: overlap ${overlaps}, fastest ${fastest.toFixed(1)} m/s, single-frame moves ${jumps}, hides ${hides}`);
}

const half = stage.halfAt(spots[0] ?? 100);
for (const fps of [60, 30])
  for (const kmh of [30, 80, 150]) {
    drive('centre line', kmh, fps, along(kmh, 0));
    for (const s of [-1, 1]) drive(`edge ${s < 0 ? 'right' : 'left'}`, kmh, fps, along(kmh, s * (half - 0.6)));
    for (const s of [-1, 1]) drive(`on walk ${s < 0 ? 'right' : 'left'}`, kmh, fps, along(kmh, s * (half + 1)));
    drive('weaving', kmh, fps, along(kmh, 0, half + 3));
    drive('straight at them', kmh, fps, into(kmh));
  }
drive('creep and reverse', 12, 60, creep);
console.log(`${id}: ${failed ? 'FAIL' : 'OK'}, fastest anyone moved ${top.toFixed(1)} m/s`);
if (failed) Deno.exit(1);
