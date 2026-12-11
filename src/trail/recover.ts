// Getting a trail car going again (WP7 resets).
//
//  - Righting it where it lies: a car on its side or roof is set back on its
//    wheels at the same spot, facing the same way, nudged a few metres clear
//    of rocks, trees, cacti, water and steep ground so it doesn't tip straight
//    over again (`uprightSpot`, `putUpright`).
//  - Back onto the trail: when there is no such spot, or the car is stuck
//    upright, out of bounds or in water, it goes onto the nearest point of the
//    trail, facing along it (`TrailRun.reset`, never past the next gate still
//    to pass).
//
// `tipped` is the "can't get back on its wheels" test both modes use.

import * as THREE from 'three';
import type { Vehicle } from '../vehicle';
import type { Obstacle } from '../stage';
import type { TrailTrack } from './track';
import type { Gate } from './types';
import { pastGate } from './gates';

/** What righting a car needs to know about the ground (TrailTrack has it all). */
export type RecoverGround = Pick<TrailTrack, 'heightAt' | 'normalAt' | 'obstaclesNear' | 'waterLevel' | 'nearestIndex' | 'xs' | 'zs' | 'dxs' | 'dzs' | 'length'> & {
  surfaceAt(x: number, z: number): { depth?: number };
  ceilingAt?(x: number, z: number): number;
};

/** Below this (car's up, world y) it counts as on its roof or side whatever it is doing. */
const UP_FLIPPED = 0.3;
/** Barely moving (m/s, rad/s): what "lying there" means for a car not on its wheels. */
const REST_SPEED = 1.5;
const REST_SPIN = 1.5;

/** Whether the car is on its side or roof and can't get back by itself: upside
 *  down enough, or not standing on its wheels (fewer than two of them carrying
 *  real weight) while barely moving. The second part catches a car lying on its
 *  side propped against a slope, a bank or a rock, whose up can point well
 *  above the horizon. (Airborne cars move, so a jump never counts.) */
export function tipped(car: Vehicle): boolean {
  if (car.up.y < UP_FLIPPED) return true;
  if (car.speed > REST_SPEED || car.w.length() > REST_SPIN) return false;
  return car.wheelsDown() < 2;
}

/** On its side or roof right now, still sliding or not (what R checks: a car
 *  that is, gets righted where it lies; one on its wheels goes back to the trail). */
export function onSideOrRoof(car: Vehicle): boolean {
  return car.up.y < UP_FLIPPED || (car.wheelsDown() < 2 && car.speed < 5);
}

/** Steepest ground the righted car may stand on, as rise over run (~22°). */
const MAX_SLOPE = 0.4;
/** Biggest step up or down within the ring around the spot (m): a drop or a bank. */
const MAX_STEP = 1.6;
/** Slope a righted car should prefer within reach, so it stays put. */
const GENTLE_SLOPE = 0.25;
/** Rings searched around the car (m from where it lies). */
const RINGS = [0, 1.5, 3, 4.5, 6, 8, 10];
const DIRS = 16;
/** Water deeper than this (m) is no place to set a car down. */
const WET = 0.25;

const obs: Obstacle[] = [];
const n = { x: 0, y: 1, z: 0 };

/** Whether a car with half length `half` can stand at (x, z): dry, not too
 *  steep, no drop or bank close by, nothing hard within reach. */
export function spotClear(g: RecoverGround, x: number, z: number, half: number, maxSlope = MAX_SLOPE): boolean {
  const h = g.heightAt(x, z);
  if (!Number.isFinite(h)) return false;
  if (g.waterLevel !== null && h < g.waterLevel + 0.4) return false;
  if ((g.surfaceAt(x, z).depth ?? 0) > WET) return false;
  if (g.ceilingAt && Number.isFinite(g.ceilingAt(x, z))) return false;
  g.normalAt(x, z, n);
  if (n.y < 1 / Math.hypot(1, maxSlope)) return false;
  // The ground round the car: no slope steeper than MAX_SLOPE under its
  // length, and no drop or bank just beyond.
  for (const r of [half, half + 2.5])
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const dh = g.heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r) - h;
      if (Math.abs(dh) > (r <= half ? maxSlope * r : MAX_STEP + maxSlope * half)) return false;
      if (g.waterLevel !== null && h + dh < g.waterLevel + 0.2) return false;
    }
  // Rocks, trees, cacti, walls, posts (bushes are soft, the car pushes through).
  const reach = half + 1;
  for (const o of g.obstaclesNear(x, z, obs)) {
    if (o.soft) continue;
    if ((o.x - x) ** 2 + (o.z - z) ** 2 < (reach + o.r) ** 2) return false;
  }
  return true;
}

/** Heading the car faces (yaw about world up), flattened onto the ground;
 *  for a car nose up or down, its right side tells which way it faced. */
export function headingOf(car: Vehicle): number {
  const f = new THREE.Vector3(0, 0, 1).applyQuaternion(car.q);
  if (Math.hypot(f.x, f.z) > 0.3) return Math.atan2(f.x, f.z);
  const r = new THREE.Vector3(-1, 0, 0).applyQuaternion(car.q);
  return Math.atan2(r.z, -r.x) || 0;
}

/** Near a gate (m) the righted car is kept on the side of its line it lay on. */
const GATE_NEAR = 30;

/** Where to set the car back on its wheels: the nearest clear spot within
 *  10 m of where it lies (first the spot itself), leaning toward the trail
 *  when several are as near; null if there is none. Never further past the
 *  next gate still to pass (`gate`) than the car already is. */
export function uprightSpot(g: RecoverGround, car: Vehicle, gate?: Gate | null): { x: number; z: number } | null {
  const half = car.geometry.halfL;
  const x0 = car.p.x;
  const z0 = car.p.z;
  // Toward the trail first (the nearest sample), then round both ways.
  const i = g.nearestIndex(x0, z0);
  const toward = i >= 0 ? Math.atan2(g.zs[i] - z0, g.xs[i] - x0) : 0;
  const near = gate && Math.hypot(g.xs[gate.index] - x0, g.zs[gate.index] - z0) < GATE_NEAR ? gate : null;
  // (Before its line: stay before it. Already past it: no further.)
  const past = near ? pastGate(g, near, x0, z0) : 0;
  const limit = past < 0 ? -0.5 : past;
  // A gentle spot first (righted on a steep one it would roll away), then
  // anything the car can stand on.
  for (const slope of [GENTLE_SLOPE, MAX_SLOPE])
    for (const r of RINGS) {
      for (let k = 0; k < (r ? DIRS : 1); k++) {
        const step = Math.ceil(k / 2) * (k % 2 ? 1 : -1);
        const a = toward + (step / DIRS) * Math.PI * 2;
        const x = x0 + Math.cos(a) * r;
        const z = z0 + Math.sin(a) * r;
        if (near && pastGate(g, near, x, z) > limit) continue;
        if (spotClear(g, x, z, half, slope)) return { x, z };
      }
    }
  return null;
}

/** Sets the car on its wheels at (x, z) facing `yaw`, at rest (like
 *  Vehicle.reset, which also picks the stretch of road it is on). */
export function putUpright(g: RecoverGround, car: Vehicle, x: number, z: number, yaw: number): void {
  const i = g.nearestIndex(x, z);
  car.reset(g as never, i >= 0 ? i : 0);
  car.p.set(x, g.heightAt(x, z) + car.geometry.resetLift, z);
  car.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
}

/** Rights a tipped car where it lies (see uprightSpot). False, and nothing
 *  moved, if there's nowhere clear near it: put it on the trail instead. */
export function rightInPlace(g: RecoverGround, car: Vehicle, gate?: Gate | null): boolean {
  const s = uprightSpot(g, car, gate);
  if (!s) return false;
  putUpright(g, car, s.x, s.z, headingOf(car));
  return true;
}
