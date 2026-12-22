// Roads laid out by hand (or later by a city planner) instead of by the road
// planner: a list of straights and turns, some of them up on an elevated deck.
// Used by the megacity landscapes (docs/megacity-plan.md): streets on level
// ground with square corners, ramps, and an expressway above it all.

import { severityOf } from './roadgen';
import type { PaceNote } from './stage';
import { clamp, lerp, smoothstep } from './noise';

/** One piece of the route. `hw`: the road's half width from here on (it eases over). */
export type RouteStep = {
  /** Metres straight on, or... */
  go?: number;
  /** ...degrees to turn (+ right, - left) at radius `r`, easing in and out over `ease` m. */
  turn?: number;
  r?: number;
  ease?: number;
  hw?: number;
  /** Pavement from here on, road's edge to building line (m; the route's own if never set; it eases over too). */
  walk?: number;
  /** Metres the street climbs (- falls) over this piece, eased at both ends. The city's ground follows. */
  rise?: number;
  /** The road climbs onto the deck over this piece, or comes down from it. All between is deck. */
  ramp?: 'up' | 'down';
  /** The finish line stands at the end of this piece. */
  finish?: boolean;
};

export interface CityRoute {
  steps: RouteStep[];
  /** Height of the deck's road above the streets (m). */
  deck: number;
  /** Pavement between the road's edge and the building line, street parts (m). */
  walk: number;
}

/** What laying a route gives: the centreline, 1 m apart, and what is where along it. */
export interface LaidRoute {
  xs: number[];
  zs: number[];
  heads: number[];
  hw: Float32Array;
  /** Pavement width per sample, and the street's height over the start's. */
  walk: Float32Array;
  rise: Float32Array;
  /** Uses pavements or slopes of its own: the blocks are fitted to the road (cityBlocks.ts). */
  shaped: boolean;
  notes: PaceNote[];
  finish: number;
  /** The structure: foot of the ramp up, its top, start of the ramp down, its foot. Null without one. */
  deck: { a: number; upTo: number; downFrom: number; b: number } | null;
  /** Straight street parts [from, to], for the plots along them. */
  straights: [number, number][];
  /** Square corners: first and last sample. */
  corners: { a: number; b: number; dir: -1 | 1 }[];
}

/** Half width over which the road eases from one width to the next (m either side of the change). */
const WIDTH_EASE = 22;
/** Metres over which one slope eases into the next (either side of the change). */
const SLOPE_EASE = 18;

export function layRoute(route: CityRoute): LaidRoute {
  const curv: number[] = [];
  const want: number[] = [];
  const wantWalk: number[] = [];
  const slope: number[] = [];
  const notes: PaceNote[] = [];
  const straights: [number, number][] = [];
  const corners: LaidRoute['corners'] = [];
  let hw = 4;
  let walk = route.walk;
  let finish = -1;
  let a = -1;
  let upTo = -1;
  let downFrom = -1;
  let b = -1;
  for (const s of route.steps) {
    const from = curv.length;
    if (s.hw) hw = s.hw;
    if (s.walk) walk = s.walk;
    if (s.turn) {
      const angle = (Math.abs(s.turn) * Math.PI) / 180;
      const R = s.r ?? 12;
      const ease = Math.min(s.ease ?? 4, angle * R);
      // The easing's own turning counts half: the arc between is shorter for it.
      const n = Math.max(2, Math.round(angle * R + ease));
      const shape: number[] = [];
      for (let k = 0; k < n; k++) shape.push(clamp((k + 0.5) / ease, 0, 1) * clamp((n - k - 0.5) / ease, 0, 1));
      const sum = shape.reduce((p, c) => p + c, 0);
      // (A turn to the right lowers the heading.)
      for (const c of shape) curv.push((-Math.sign(s.turn) * angle * c) / sum);
      const dir = (s.turn > 0 ? 1 : -1) as -1 | 1;
      const square = R < 24 && Math.abs(s.turn) >= 75;
      notes.push({ index: from, dir, severity: square ? 1 : severityOf(R), length: n, ...(square ? { shape: 'square' as const } : {}), ...(n > 170 ? { long: true } : {}) });
      if (R < 24) corners.push({ a: from, b: from + n - 1, dir });
    } else for (let k = 0; k < (s.go ?? 0); k++) curv.push(0);
    const to = curv.length;
    while (want.length < to) {
      want.push(hw);
      wantWalk.push(walk);
      slope.push((s.rise ?? 0) / (to - from));
    }
    if (s.ramp === 'up') [a, upTo] = [from, to];
    if (s.ramp === 'down') [downFrom, b] = [from, to];
    if (!s.turn && !s.ramp && (a < 0 || b >= 0)) straights.push([from, to - 1]);
    if (s.finish) finish = to;
  }
  const n = curv.length;
  const xs: number[] = [];
  const zs: number[] = [];
  const heads: number[] = [];
  let x = 0;
  let z = 0;
  let h = 0;
  for (let i = 0; i < n; i++) {
    xs.push(x);
    zs.push(z);
    heads.push(h);
    h += curv[i];
    x += Math.sin(h);
    z += Math.cos(h);
  }
  // Widths ease over: never a step in the road's edge.
  const eased = (list: number[], reach: number, step: number): Float32Array => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let k = 0;
      for (let d = -reach; d <= reach; d += step) {
        const f = 1 - Math.abs(d) / (reach + 1);
        sum += list[clamp(i + d, 0, n - 1)] * f;
        k += f;
      }
      out[i] = sum / k;
    }
    return out;
  };
  const w = eased(want, WIDTH_EASE, 2);
  // Heights: the slopes ease over, then add up (so crests and dips are round).
  const rise = new Float32Array(n);
  if (slope.some((v) => v)) {
    const g = eased(slope, SLOPE_EASE, 1);
    for (let i = 1, h2 = 0; i < n; i++) rise[i] = h2 += g[i];
  }
  const shaped = route.steps.some((s) => s.walk || s.rise);
  const deck = a >= 0 && b > 0 ? { a, upTo, downFrom, b } : null;
  if (deck) {
    notes.push({ index: a - 30, dir: 1, severity: 0, length: upTo - a, kind: 'ramp', extra: 'RAMP UP, EXPRESSWAY' });
    notes.push({ index: downFrom - 40, dir: 1, severity: 0, length: b - downFrom, kind: 'ramp', extra: 'RAMP DOWN, INTO STREETS' });
  }
  notes.sort((p, q) => p.index - q.index);
  return { xs, zs, heads, hw: w, walk: eased(wantWalk, WIDTH_EASE, 2), rise, shaped, notes, finish: finish < 0 ? n - 60 : finish, deck, straights, corners };
}

/** How far up the structure sample i is, 0 at street level .. 1 on the deck: an S curve with no kink at foot or top. */
export function rampShare(d: NonNullable<LaidRoute['deck']>, i: number): number {
  return i <= d.upTo ? smoothstep(d.a, d.upTo, i) : 1 - smoothstep(d.downFrom, d.b, i);
}

/** The expressway's lean through its curves: up to `most` (rise per metre across), by how hard the
 *  curve is, eased so that the lean comes with the curve. */
export function deckBank(heads: ArrayLike<number>, i: number, most = 0.065): number {
  const n = heads.length;
  let k = 0;
  let sum = 0;
  for (let d = -24; d <= 24; d += 4) {
    const p = clamp(i + d - 4, 0, n - 1);
    const q = clamp(i + d + 4, 0, n - 1);
    const f = 1 - Math.abs(d) / 28;
    k += ((heads[q] - heads[p]) / Math.max(1, q - p)) * f;
    sum += f;
  }
  k /= sum;
  // (Full lean from a 200 m radius down; the inside is the lower side.)
  return -Math.sign(k) * lerp(0, most, clamp(Math.abs(k) * 200, 0, 1));
}

/** The city stages being tried out. */
export const EXPRESSWAY_TEST: CityRoute = {
  deck: 10,
  walk: 2.6,
  steps: [
    { go: 245, hw: 4.3 },
    { turn: 90, r: 11 },
    { go: 80 },
    { turn: -90, r: 11 },
    { go: 245 },
    { turn: -90, r: 11 },
    { go: 35 },
    { go: 35, hw: 5 },
    { go: 170, ramp: 'up', hw: 5.6 },
    { go: 30, hw: 6 },
    { turn: -60, r: 170, ease: 50 },
    { turn: 20, r: 260, ease: 40 },
    { turn: -140, r: 128, ease: 45 },
    { go: 405 },
    { go: 170, ramp: 'down', hw: 5.6 },
    { go: 50, hw: 4.6 },
    { turn: 90, r: 11 },
    { go: 75, hw: 4.3 },
    { turn: -90, r: 11 },
    { go: 110, finish: true },
    { go: 110 },
  ],
};

/** Harbor Heights: a main road, market lanes barely wider than a bus, then a climb of 24 m through the streets. */
export const HARBOR_TEST: CityRoute = {
  deck: 0,
  walk: 2.6,
  steps: [
    { go: 110, hw: 6.2, walk: 3 },
    { go: 60, hw: 4.3, walk: 2.4 },
    { turn: 90, r: 11 },
    { go: 150, hw: 2.4, walk: 1.5 },
    { turn: -90, r: 11 },
    { go: 90, hw: 2.25, walk: 1.4 },
    { turn: 90, r: 11 },
    { go: 200, hw: 4, walk: 2.2, rise: 13 },
    { turn: -90, r: 11, rise: 0.4 },
    { go: 120, hw: 3.4, walk: 1.8, rise: 8.5 },
    { turn: -90, r: 11 },
    { go: 130, rise: 6.5, hw: 4.6 },
    { turn: 90, r: 11 },
    { go: 140, hw: 5.6, walk: 2.6, rise: -2.4, finish: true },
    { go: 100 },
  ],
};
