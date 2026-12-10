// Recovery test (WP7 resets): the car rolled onto its side or roof in awkward
// places on the real trail stages, then righted the way the game does it.
//   deno run -A --unstable-sloppy-imports scripts/trail-recover-test.ts
//
// For each case: the car is laid on its side or roof and left 4 s. It must
// count as tipped (recover.ts `tipped`, what the game's timers use), and not get
// back up by itself. Then it is righted (rightInPlace, or onto the trail when
// there's nowhere clear) and left 4 s: it must stand on its wheels, at rest,
// facing the way it did, within 10 m, dry, and clear of obstacles.
// Also: a rally car (rally physics) on its side propped against a bank and
// a rock must count as tipped.
import * as THREE from 'three';
import { Vehicle, RALLY_GEOMETRY, defaultParams } from '../src/vehicle.ts';
import type { Obstacle } from '../src/stage.ts';
import { makeBuggy } from '../src/trail/vehicle.ts';
import { TrailTrack } from '../src/trail/track.ts';
import { TRAIL_STAGES } from '../src/trail/specs.ts';
import { TrailRun } from '../src/trail/mode.ts';
import { tipped, rightInPlace, spotClear, headingOf, uprightSpot } from '../src/trail/recover.ts';
import { strip } from './rally-roll-bench.ts';

const DT = 1 / 120;
const OPTS = { time: 'noon', weather: 'clear', sectorKm: 2, changing: false } as const;
const IDLE = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };

let fails = 0;
function check(label: string, ok: boolean, info = ''): void {
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${info ? ` (${info})` : ''}`);
}

const tracks = TRAIL_STAGES.map((spec) => {
  const t = new TrailTrack(spec, OPTS);
  for (let k = 0; k < 2000 && !(t.complete && t.final >= t.length); k++) t.advance(t.length, 6000, performance.now() + 1e6);
  return { spec, t };
});

function car(kind: 'buggy' | 'rally'): Vehicle {
  const c = new Vehicle();
  if (kind === 'buggy') makeBuggy(c);
  else {
    Object.assign(c.params, defaultParams);
    c.setGeometry(RALLY_GEOMETRY);
  }
  return c;
}

/** Lays the car at (x, z) facing `yaw`, rolled by `roll` (rad), just above the ground. */
function lay(c: Vehicle, t: TrailTrack, x: number, z: number, yaw: number, roll: number): void {
  c.reset(t as never, Math.max(0, t.nearestIndex(x, z)));
  c.q.setFromEuler(new THREE.Euler(0, yaw, roll, 'YXZ'));
  c.p.set(x, t.heightAt(x, z) + 1.2, z);
  c.v.set(0, 0, 0);
  c.w.set(0, 0, 0);
}

/** Lays the car on its side across a slope, roof uphill, its left side on the ground. */
function layOnBank(c: Vehicle, t: TrailTrack, x: number, z: number): void {
  c.reset(t as never, Math.max(0, t.nearestIndex(x, z)));
  const n0 = { x: 0, y: 1, z: 0 };
  t.normalAt(x, z, n0);
  const n = new THREE.Vector3(n0.x, n0.y, n0.z);
  const up = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y).normalize();
  const left = n.clone().negate();
  const fwd = new THREE.Vector3().crossVectors(left, up);
  c.q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(left, up, fwd));
  c.p.set(x, t.heightAt(x, z) + c.geometry.halfW + 0.3, z);
  c.v.set(0, 0, 0);
  c.w.set(0, 0, 0);
}

/** Steps the car `secs` with no input (`handbrake`: pulled); the
 *  longest stretch it counted as tipped (s). */
function sim(c: Vehicle, t: TrailTrack, secs: number, handbrake = 0): number {
  let tippedFor = 0, longest = 0;
  for (let s = 0; s < secs; s += DT) {
    c.step(DT, { ...IDLE, handbrake }, t as never);
    c.hits.length = 0;
    tippedFor = tipped(c) ? tippedFor + DT : 0;
    longest = Math.max(longest, tippedFor);
  }
  return longest;
}

const angle = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) * (180 / Math.PI);

interface Case { name: string; t: TrailTrack; x: number; z: number; yaw: number; roll: number; i: number; bank?: boolean; expectMove?: boolean }

/** One case: lie there, count as tipped, right it, check where it ends up. */
function run(k: Case): void {
  const { t } = k;
  const c = car('buggy');
  if (k.bank) layOnBank(c, t, k.x, k.z);
  else lay(c, t, k.x, k.z, k.yaw, k.roll);
  // (Long enough to tumble down a bank and come to rest.)
  const tippedFor = sim(c, t, 7);
  const sunk = t.waterLevel !== null && c.p.y < t.waterLevel - 0.2;
  if (!sunk && !tipped(c) && c.wheelsDown() >= 3) {
    console.log(`  -  ${k.name}: fell back on its wheels by itself (up.y ${c.up.y.toFixed(2)}); nothing to right`);
    return;
  }
  if (sunk) console.log(`  -  ${k.name}: rolled into the water; the water reset puts it on the trail`);
  else check(`${k.name}: lying there counts as tipped`, tippedFor > 3, `tipped ${tippedFor.toFixed(1)} s, up.y ${c.up.y.toFixed(2)}, wheels down ${c.wheelsDown()}, ${c.speed.toFixed(2)} m/s, ${t.waterLevel === null ? '' : `${(c.p.y - t.waterLevel).toFixed(2)} m over the water`}`);
  const lie = c.p.clone();
  const yaw = headingOf(c);
  const tr = new TrailRun(t);
  // As if every gate before here was passed.
  for (const g of t.gates) if (g.index < k.i) tr.lastGate = g.index;
  let how = 'righted where it lay';
  if (sunk || !rightInPlace(t, c, null)) {
    how = sunk ? 'out of the water onto the trail' : 'onto the trail';
    tr.reset(c, tr.nearest(c.p.x, c.p.z, k.i));
  }
  const moved = Math.hypot(c.p.x - lie.x, c.p.z - lie.z);
  const clear = spotClear(t, c.p.x, c.p.z, c.geometry.halfL);
  const gate = tr.nextGate();
  const before = !gate || how !== 'onto the trail' || tr.nearest(c.p.x, c.p.z, k.i) <= gate.index;
  // (Handbrake on: righted on a slope, it would roll off. The foot brake would reverse.)
  const left = sim(c, t, 4, 1);
  const yawAfter = headingOf(c);
  // (Dropped from reset height: briefly "tipped" while it falls.)
  const ok = c.up.y > 0.85 && c.wheelsDown() >= 2 && left < 0.5 && c.speed < 2.5;
  const facing = how !== 'righted where it lay' || angle(yaw, yawAfter) < 10;
  const near = how !== 'righted where it lay' || moved <= 10.01;
  const dry = t.waterLevel === null || c.p.y > t.waterLevel;
  check(
    `${k.name}: ${how}, on its wheels and clear`,
    ok && facing && clear && near && dry && before && (k.expectMove === undefined || k.expectMove === moved > 0.5),
    `moved ${moved.toFixed(1)} m, up.y ${c.up.y.toFixed(2)}, wheels ${c.wheelsDown()}, ${c.speed.toFixed(2)} m/s, yaw off ${angle(yaw, yawAfter).toFixed(0)}°, clear ${clear}`,
  );
}

const obs: Obstacle[] = [];
/** A hard rock or tree near the trail, with open ground on one side. */
function findObstacle(t: TrailTrack, kind: 'rock' | 'tree' | 'cactus', from = 200): { o: Obstacle; x: number; z: number; yaw: number; i: number } | null {
  for (let i = t.startIndex + from; i < t.length - 200; i += 7) {
    for (const o of t.obstaclesIn(t.xs[i] - 40, t.zs[i] - 40, t.xs[i] + 40, t.zs[i] + 40, obs as never)) {
      const want = kind === 'cactus' ? o.knock : !o.soft && !o.knock && o.kind === kind;
      if (!want || o.r < 0.4) continue;
      const dx = t.xs[i] - o.x, dz = t.zs[i] - o.z, d = Math.hypot(dx, dz);
      if (d < 8 || d > 40) continue;
      // The car beside it, on the trail side, lying along it (its roof toward it).
      const ux = dx / d, uz = dz / d;
      const x = o.x + ux * (o.r + 1.1), z = o.z + uz * (o.r + 1.1);
      const n = { x: 0, y: 1, z: 0 };
      t.normalAt(x, z, n);
      if (n.y < 0.95 || (t.waterLevel !== null && t.heightAt(x, z) < t.waterLevel + 1)) continue;
      return { o, x, z, yaw: Math.atan2(-uz, ux), i };
    }
  }
  return null;
}

/** Off the trail, ground sloping by about `slope` (rise over run). */
function findSlope(t: TrailTrack, lo: number, hi: number): { x: number; z: number; yaw: number; i: number } | null {
  const n = { x: 0, y: 1, z: 0 };
  for (let i = t.startIndex + 100; i < t.length - 100; i += 13)
    for (const side of [-1, 1])
      for (const off of [14, 22, 30]) {
        const x = t.xs[i] - t.dzs[i] * off * side, z = t.zs[i] + t.dxs[i] * off * side;
        t.normalAt(x, z, n);
        const s = Math.hypot(n.x, n.z) / n.y;
        if (s < lo || s > hi) continue;
        if (t.waterLevel !== null && t.heightAt(x, z) < t.waterLevel + 1) continue;
        if (t.obstaclesNear(x, z, obs).some((o) => !o.soft && Math.hypot(o.x - x, o.z - z) < 8)) continue;
        // Lying across the slope, the low side down (it would roll on down otherwise).
        return { x, z, yaw: Math.atan2(n.z, -n.x), i };
      }
  return null;
}

/** Dry land within a few metres of the lake's edge. */
function findShore(t: TrailTrack): { x: number; z: number; yaw: number; i: number } | null {
  if (t.waterLevel === null) return null;
  const n = { x: 0, y: 1, z: 0 };
  for (let i = t.startIndex + 50; i < t.length - 50; i += 5)
    for (const side of [-1, 1])
      for (let off = 6; off < 80; off += 2) {
        const x = t.xs[i] - t.dzs[i] * off * side, z = t.zs[i] + t.dxs[i] * off * side;
        const h = t.heightAt(x, z);
        if (h > t.waterLevel + 0.6 || h < t.waterLevel + 0.15) continue;
        t.normalAt(x, z, n);
        if (n.y < 0.9) continue;
        // Water within 3 m.
        let wet = false;
        for (let a = 0; a < 8 && !wet; a++) wet = t.heightAt(x + Math.cos(a) * 3, z + Math.sin(a) * 3) < t.waterLevel;
        if (wet) return { x, z, yaw: Math.atan2(t.dxs[i], t.dzs[i]), i };
      }
  return null;
}

console.log('== Buggy on its side or roof, righted ==');
const SIDE = Math.PI / 2;
const ROOF = Math.PI;
{
  const { t, spec } = tracks[0];
  for (const off of [600, 1800]) {
    const i = t.startIndex + off;
    const yaw = Math.atan2(t.dxs[i], t.dzs[i]);
    run({ name: `${spec.name}, flat on the trail at ${off}, side`, t, x: t.xs[i], z: t.zs[i], yaw, roll: SIDE, i, expectMove: false });
    run({ name: `${spec.name}, flat on the trail at ${off}, roof`, t, x: t.xs[i], z: t.zs[i], yaw: yaw + 0.5, roll: ROOF, i, expectMove: false });
  }
}
for (const { t, spec } of tracks) {
  const s = findSlope(t, 0.25, 0.45);
  if (s) run({ name: `${spec.name}, 25-45% slope off the trail, side`, t, ...s, roll: SIDE });
  const steep = findSlope(t, 0.7, 1.2);
  if (steep) run({ name: `${spec.name}, steep bank (70-120%), on its side roof uphill`, t, ...steep, roll: 0, bank: true });
  const bank = findSlope(t, 0.45, 0.7);
  if (bank) run({ name: `${spec.name}, 45-70% bank, on its side roof uphill`, t, ...bank, roll: 0, bank: true });
}
for (const kind of ['rock', 'tree', 'cactus'] as const) {
  let n = 0;
  for (const { t, spec } of tracks) {
    if (n >= 2) break;
    const f = findObstacle(t, kind);
    if (!f) continue;
    n++;
    for (const roll of [SIDE, -SIDE, ROOF]) run({ name: `${spec.name}, against a ${kind} (r ${f.o.r.toFixed(1)}), ${roll === ROOF ? 'roof' : roll > 0 ? 'side' : 'other side'}`, t, x: f.x, z: f.z, yaw: f.yaw, roll, i: f.i });
  }
  if (!n) console.log(`(no ${kind} found on any trail)`);
}
{
  let n = 0;
  for (const { t, spec } of tracks) {
    const s = findShore(t);
    if (!s) continue;
    n++;
    run({ name: `${spec.name}, at the water's edge, side`, t, ...s, roll: SIDE });
    run({ name: `${spec.name}, at the water's edge, roof`, t, ...s, roll: ROOF });
  }
  if (!n) console.log('(no trail with a lake)');
}

console.log('\n== Nowhere clear: onto the trail, never past the next gate ==');
{
  const { t } = tracks[0];
  const tr = new TrailRun(t);
  const g = tr.nextGate()!;
  const c = car('buggy');
  // A spot nowhere clear: ring the car with rocks.
  const i = g.index + 40;
  const x = t.xs[i] - t.dzs[i] * 30, z = t.zs[i] + t.dxs[i] * 30;
  const fake = Object.create(t) as TrailTrack;
  const ring: Obstacle[] = [];
  for (let a = 0; a < 60; a++) for (const r of [2, 5, 8, 11, 14]) ring.push({ x: x + Math.cos(a / 9.5) * r, z: z + Math.sin(a / 9.5) * r, r: 1, kind: 'rock', scale: 1 });
  fake.obstaclesNear = (_x: number, _z: number, out: Obstacle[]) => { out.length = 0; out.push(...ring); return out; };
  lay(c, t, x, z, 0, SIDE);
  check('ringed by rocks: no clear spot', uprightSpot(fake, c, g) === null);
  const at = tr.reset(c, tr.nearest(x, z, i));
  check('onto the trail short of the gate still to pass', at <= g.index - 20 && at >= t.startIndex, `at ${at}, gate ${g.index}`);
  sim(c, t, 3);
  check('standing on its wheels there', c.up.y > 0.9 && c.wheelsDown() >= 3, `up.y ${c.up.y.toFixed(2)}`);
}

console.log('\n== Rally car on its side, propped up (old test: up.y < 0.3) ==');
{
  // A car on its side with its roof against a bank or a tall rock, leaning:
  // its up stands well above 0.3 (the old test), but it is not on its wheels.
  const bank = (x: number) => Math.max(0, x - 1.6) * 1.0;
  const flat = () => 0;
  const rock: Obstacle[] = [{ x: 3.1, z: 0, r: 1.5, kind: 'rock', scale: 1, h: 2.6 }];
  const ditch = (x: number) => (Math.abs(x) < 1 ? 0 : (Math.abs(x) - 1) * 0.8);
  for (const kind of ['rally', 'buggy'] as const)
    for (const [label, h, o] of [['against a 45° bank', bank, []], ['against a tall rock', flat, rock], ['in a V ditch', ditch, []]] as [string, (x: number) => number, Obstacle[]][])
      for (const lean of [50, 65, 80]) {
        const st = strip((x) => h(x), o) as never;
        const c = car(kind);
        c.reset(st, 100);
        c.q.setFromEuler(new THREE.Euler(0, 0, (-lean * Math.PI) / 180));
        c.p.set(0, 1.3, 0);
        const longest = sim(c, st as never, 5);
        const stands = c.wheelsDown() >= 3 && c.up.y > 0.85;
        check(`${kind} leaning ${lean}° ${label}: ${stands ? 'fell back on its wheels' : 'counts as tipped'}`, stands || longest > 3, `up.y ${c.up.y.toFixed(2)}${stands ? '' : ` (old up.y < 0.3 test: ${c.up.y < 0.3 ? 'caught it' : 'MISSED it'})`}, wheels ${c.wheelsDown()}, tipped ${longest.toFixed(1)} s`);
      }
  // And a car on its wheels never counts: parked, on a slope, mid-jump.
  const { t } = tracks[0];
  const c = car('rally');
  const i = t.startIndex + 600;
  lay(c, t, t.xs[i], t.zs[i], Math.atan2(t.dxs[i], t.dzs[i]), 0);
  const parked = sim(c, t, 3);
  check('parked on its wheels is not tipped (dropped in: under 0.5 s while it falls)', parked < 0.5, `longest ${parked.toFixed(2)} s`);
  const s = findSlope(t, 0.25, 0.4);
  if (s) {
    lay(c, t, s.x, s.z, s.yaw + Math.PI / 2, 0);
    const longest = sim(c, t, 3, 1);
    check('braked across a 25-40% slope is not tipped (dropped in: under 0.5 s while it falls)', longest < 0.5, `longest ${longest.toFixed(2)} s, up.y ${c.up.y.toFixed(2)}`);
  }
  lay(c, t, t.xs[i], t.zs[i], 0, 0);
  c.p.y += 6;
  c.v.set(10, 6, 0);
  let air = 0;
  for (let k = 0; k < 60; k++) {
    c.step(DT, IDLE, t as never);
    if (tipped(c)) air++;
  }
  check('in the air, upright, is not tipped', air === 0);
}

console.log(`\nfails: ${fails}`);
if (fails) Deno.exit(1);
