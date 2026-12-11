// Trail mode: other ways to the next smoke gate (WP7 paths7).
//
// Between some pairs of route gates over open ground a second way branches off
// the line earlier cars wore and joins it again before the next gate: across
// the inside of a bend (shorter, but rough: the land's own bumps, low rocks
// and steeper pitches), round a rock garden or whoops on the line, or round a
// steep pitch the line climbs (longer, but smooth and firm). Each is drawn as
// a way cars have driven (its own tyre tracks and worn ground, a little less
// used than the main line), and its ground is shaped as a lane of its own
// (TrailTrack.groundNear), within the same slope limits as the trail.
//
// A way is held by the trail's own samples: at sample i of [from, to] its
// middle lies `off[i - from]` metres to the trail's +side (-dz, dx), the side
// the racing line's offsets use, so `nearestIndex` of a point on it is i.

import { clamp, smoothstep } from '../noise';

/** What a way is like against the main line. */
export type WayKind =
  /** Across the inside of a bend or over a rise: shorter, rough and steeper. */
  | 'cut'
  /** Round something on the line (rocks, whoops, washboard): longer, smooth. */
  | 'bypass'
  /** Round a steep pitch of the line: longer, gentler, smooth. */
  | 'easy'
  /** Beside a stony stretch of the line: longer, smooth (the line is the rough one). */
  | 'detour';

export interface Way {
  kind: WayKind;
  /** Trail samples it spans (it leaves the line at `from`, is back on it at `to`). */
  from: number;
  to: number;
  /** Per sample of [from, to]: where its middle lies, across the trail from the
   *  centreline (m, toward (-dz, dx)), and the point itself. */
  off: Float32Array;
  x: Float32Array;
  z: Float32Array;
  /** Per sample: the height of its lane in the middle before its small relief,
   *  the smoothed land under it, the lane's lean across (m per m, toward the
   *  ground's +s side (dz, -dx)), the land's own lean, how much of the land's
   *  small relief the lane keeps, and how much the lane counts over the
   *  trail's own ground (0 where it runs together with the line). */
  y: Float32Array;
  under: Float32Array;
  lean: Float32Array;
  landLean: Float32Array;
  keep: Float32Array;
  weight: Float32Array;
  /** Rough (bumps and low rocks) or smooth and firm. */
  rough: boolean;
  /** The main line beside it is stony (a detour, or round a bypassed rock
   *  garden, whoops or washboard): bumps, low rocks and a dragging surface. */
  mainRough: boolean;
  /** Its length and the main line's over the same stretch (m). */
  len: number;
  mainLen: number;
  /** Bounding box (x0, z0, x1, z1), for quick tests by position. */
  box: [number, number, number, number];
}

/** Half width of a way's lane, flat across but for its lean (m). */
export const WAY_HALF = 3.2;
/** Farthest a way's middle goes from the racing line (m): its lane and the
 *  bank back to the land stay well inside the ground a trail shapes (42 m). */
export const WAY_OUT = 24;
/** Least the middle of a bend must stand off the straight line between its
 *  ends for a way across it to be worth it (m). */
export const CUT_MIN = 8;
/** How far from the route gates either side a way keeps to the line (m):
 *  past the last gate's mouth, and lined up again well before the next. */
export const WAY_AFTER = 30;
export const WAY_BEFORE = 40;
/** Shortest and longest stretch of trail a way spans (m). */
export const WAY_MIN = 100;
export const WAY_MAX = 330;
/** Length of the swing out to a way round something (m, each end), and of
 *  the rounding where a cut leaves the line and joins it again. */
export const WAY_RAMP = 110;
export const CUT_RAMP = 35;
/** Odds of a way between two route gates where the land allows, by style
 *  (a speed trail keeps its flow: fewer). */
export const WAY_ODDS = { terrain: 0.9, mixed: 0.85, speed: 0.5 } as const;
/** Steepest a way climbs (per m along it), short of the trail's own limit (0.38). */
export const CUT_GRADE = 0.33;
/** Most a way's lane leans across (the trail's corridor: 0.2, limit 0.26). */
export const WAY_TILT = 0.16;
/** Rough going (a cut, the stony line beside a detour): what it takes off
 *  the grip, adds to the rolling drag and to the small bumps of the surface. */
export const ROUGH_GRIP = 0.88;
export const ROUGH_ROLL = 0.04;
/** The stony line beside a detour drags harder still: loose stones, the speed it costs is what the detour wins back. */
export const STONY_ROLL = 0.16;
export const ROUGH_BUMPS = 0.04;
/** Bumps on a rough way the wheels feel (m), and the small relief an easy one keeps. */
export const ROUGH_BUMP = 0.16;
export const SMOOTH_KEEP = 0.15;

/** The swing out and back over [0, 1] along a way: 0 at its ends, 1 between. */
export function wayEnvelope(t: number, ramp: number): number {
  return smoothstep(0, ramp, t) * smoothstep(1, 1 - ramp, t);
}

/** How a way joins the trail's own lane: by its offset from the racing line. */
export function wayBlend(fromLine: number): number {
  return smoothstep(6, 16, Math.abs(fromLine));
}

/** How much a way's lane counts over the trail's ground there: from where
 *  it leaves the line over open ground (its lane is the trail's own there),
 *  past a road's edge where some of the road is left (`open` below 1). */
export function wayWeight(fromLine: number, open: number): number {
  const r = 1 - clamp(open, 0, 1);
  return smoothstep(0.5 + 4 * r, 3 + 5 * r, Math.abs(fromLine));
}

/** The most of the relief b on the plane's a that keeps |a + m b| <= lim. */
export function reliefFit(a: number, b: number, lim: number): number {
  if (Math.abs(a + b) <= lim) return 1;
  if (Math.abs(a) >= lim) return 0;
  return clamp(((a + b > 0 ? lim : -lim) - a) / b, 0, 1);
}

/** Index into a way's per-sample arrays, clamped to it. */
export function wayAt(w: Way, i: number): number {
  return clamp(i - w.from, 0, w.to - w.from);
}

/** Half width of the stony ground about the racing line beside a detour (m). */
export const STONY_HALF = 5;

/** How stony the racing line is at sample i beside a detour (0..1): over the
 *  stretch the detour runs clear of it, easing in and out. */
export function stonyAt(w: Way, i: number): number {
  if (!w.mainRough) return 0;
  return smoothstep(w.from + 15, w.from + 40, i) * (1 - smoothstep(w.to - 40, w.to - 15, i));
}
