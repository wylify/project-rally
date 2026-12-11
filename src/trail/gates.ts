// Smoke gates: whether a car drove through one. Kept free of the DOM and of
// three.js so a headless test (scripts/trail-gates-test.ts) can use it.
//
// A gate is the line between its two sticks, across the trail at its sample
// (square to its facing: gateFacing).
// The car is through when its move from one physics step to the next crosses
// that line, from the near side to the far side, anywhere between the sticks
// (with some room: GATE_REACH). It does not matter where the centreline or
// the car's progress along it is, or at what angle the car comes in.

import type { Gate } from './types';

/** What a gate test needs of the road: the centreline and its direction. */
export interface GateRoad {
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
  dxs: ArrayLike<number>;
  dzs: ArrayLike<number>;
}

/** Room beyond each stick still counted as through (m): the stick's own
 *  clearance (0.5) and about half the buggy's width (0.9), so a car whose
 *  side brushes the stick is through. */
export const GATE_REACH = 1.4;
/** Longest move (m) between two physics steps still judged: anything longer
 *  is a reset or a teleport, never a crossing (220 km/h is 0.5 m a step). */
export const GATE_MAX_STEP = 8;

/** Whether the move from (x0, z0) to (x1, z1) goes through gate `g`: across
 *  its line, near side to far side (so the car is heading forward through
 *  it, within ±90° of its facing), between the sticks widened by GATE_REACH. */
export function throughGate(road: GateRoad, g: Gate, x0: number, z0: number, x1: number, z1: number): boolean {
  const mx = x1 - x0;
  const mz = z1 - z0;
  if (mx * mx + mz * mz > GATE_MAX_STEP * GATE_MAX_STEP) return false;
  const i = g.index;
  const [fx, fz] = gateFacing(road, g);
  const cx = road.xs[i];
  const cz = road.zs[i];
  // Along the trail from the gate's line: behind it before, on or past it after.
  const s0 = (x0 - cx) * fx + (z0 - cz) * fz;
  const s1 = (x1 - cx) * fx + (z1 - cz) * fz;
  if (!(s0 < 0 && s1 >= 0)) return false;
  // Where the move meets the line, sideways from the gate's middle along (-dz, dx).
  const t = s0 / (s0 - s1);
  const px = x0 + mx * t - cx;
  const pz = z0 + mz * t - cz;
  const side = px * -fz + pz * fx;
  return Math.abs(side) <= g.half + GATE_REACH;
}

/** How far past gate `g`'s line (m, along the trail there) a point is; < 0 before it. */
export function pastGate(road: GateRoad, g: Gate, x: number, z: number): number {
  const i = g.index;
  const [fx, fz] = gateFacing(road, g);
  return (x - road.xs[i]) * fx + (z - road.zs[i]) * fz;
}

/** The way through gate `g` (unit, on the ground): its own facing if it has
 *  one (the generator turns some toward the line players take), else the
 *  trail's heading at its sample. Its sticks stand square to this. */
export function gateFacing(road: GateRoad, g: Gate): [number, number] {
  const fx = g.fx ?? road.dxs[g.index];
  const fz = g.fz ?? road.dzs[g.index];
  const l = Math.hypot(fx, fz) || 1;
  return [fx / l, fz / l];
}
