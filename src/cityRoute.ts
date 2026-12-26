// Roads laid out by hand (or later by a city planner) instead of by the road
// planner: a list of straights and turns, some of them up on an elevated deck.
// Used by the megacity landscapes (docs/megacity-plan.md): streets on level
// ground with square corners, ramps, and an expressway above it all.

import { layHighway, wayHalf, type Highway, type LaidHighway } from './highway';
import { severityOf } from './roadgen';
import type { PaceNote } from './stage';
import type { HillWish } from './cityHill';
import type { District, SiteWish } from './cityStreets';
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
  /** An expressway of both directions, driven as it says (highway.ts). Up on the deck: after a ramp up, or from the start. */
  highway?: Highway;
  /** The finish line stands at the end of this piece. */
  finish?: boolean;
  /** Ground kept for a landmark beside this piece: `at` metres into it. */
  site?: SiteWish | SiteWish[];
  /** The district from here on (cityStreets.ts; else it follows from the road's width). */
  district?: District;
};

export interface CityRoute {
  steps: RouteStep[];
  /** Height of the deck's road above the streets (m). */
  deck: number;
  /** Pavement between the road's edge and the building line, street parts (m). */
  walk: number;
  /** Ground kept beside the road for landmarks (cityStreets.ts). */
  sites?: SiteWish[];
  /** A mountain over the city and a harbor before it, trams along the avenue (cityHill.ts). */
  hill?: HillWish;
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
  /** The district named for each sample, if any. */
  districts: (District | undefined)[];
  finish: number;
  sites: SiteWish[];
  /** The structure: foot of the ramp up, its top, start of the ramp down, its foot. Null without one. */
  deck: { a: number; upTo: number; downFrom: number; b: number } | null;
  /** The expressway, and the sample its way begins at. */
  highway: { laid: LaidHighway; first: number } | null;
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
  const districts: LaidRoute['districts'] = [];
  let district: District | undefined;
  const sites: SiteWish[] = [...(route.sites ?? [])];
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
  let highway: LaidRoute['highway'] = null;
  for (const s of route.steps) {
    const from = curv.length;
    if (s.highway) {
      const laid = layHighway(s.highway);
      highway = { laid, first: from };
      for (const c of laid.curv) curv.push(c);
      for (const q of laid.notes) notes.push({ ...q, index: q.index + from });
      if (a < 0) a = upTo = from;
      downFrom = b = curv.length - 1;
      hw = 5.6;
    }
    for (const w of s.site ? [s.site].flat() : []) sites.push({ ...w, at: from + w.at });
    if (s.hw) hw = s.hw;
    if (s.walk) walk = s.walk;
    if (s.district) district = s.district;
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
      const round = R < 24 && Math.abs(s.turn) >= 140;
      const square = R < 24 && Math.abs(s.turn) >= 75 && !round;
      notes.push({ index: from, dir, severity: square ? 1 : severityOf(R), length: n, ...(square ? { shape: 'square' as const } : round ? { shape: 'hairpin' as const } : {}), ...(n > 170 ? { long: true } : {}) });
      if (R < 24) corners.push({ a: from, b: from + n - 1, dir });
    } else for (let k = 0; k < (s.go ?? 0); k++) curv.push(0);
    const to = curv.length;
    while (want.length < to) {
      want.push(hw);
      wantWalk.push(walk);
      districts.push(district);
      slope.push((s.rise ?? 0) / (to - from));
    }
    if (s.ramp === 'up') [a, upTo] = [from, to];
    if (s.ramp === 'down') [downFrom, b] = [from, to];
    if (!s.turn && !s.ramp && !s.highway && (a < 0 || (b >= 0 && b < from))) straights.push([from, to - 1]);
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
  if (highway) {
    // Its axis lies where the way comes onto it.
    const { laid, first } = highway;
    const p = laid.axis.place(laid.marks[0], laid.offs[0]);
    const own = laid.axis.heads[Math.round(laid.marks[0])] + (laid.spec.way < 0 ? Math.PI : 0);
    laid.at.turn = heads[first] - own;
    const [c, q] = [Math.cos(laid.at.turn), Math.sin(laid.at.turn)];
    laid.at.x = xs[first] - (p.x * c + p.z * q);
    laid.at.z = zs[first] - (-p.x * q + p.z * c);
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
  if (highway) {
    // A ramp meets it as wide as the lanes it leads to.
    const { laid, first } = highway;
    const last = first + laid.marks.length - 1;
    const join = 60;
    for (let k = 1; k <= join; k++) {
      const f = 0.5 + 0.5 * Math.cos((Math.PI * k) / join);
      if (first - k >= 0) w[first - k] += (wayHalf(laid.left[0], laid.right[0]) - w[first - k]) * f;
      if (last + k < n) w[last + k] += (wayHalf(laid.left[last - first], laid.right[last - first]) - w[last + k]) * f;
    }
  }
  // Heights: the slopes ease over, then add up (so crests and dips are round).
  const rise = new Float32Array(n);
  if (slope.some((v) => v)) {
    const g = eased(slope, SLOPE_EASE, 1);
    for (let i = 1, h2 = 0; i < n; i++) rise[i] = h2 += g[i];
  }
  const shaped = route.steps.some((s) => s.walk || s.rise);
  const deck = a >= 0 && b > 0 ? { a, upTo, downFrom, b } : null;
  if (deck && upTo > a) {
    notes.push({ index: a - 30, dir: 1, severity: 0, length: upTo - a, kind: 'ramp', extra: 'RAMP UP, EXPRESSWAY' });
  }
  if (deck && b > downFrom) {
    notes.push({ index: downFrom - 40, dir: 1, severity: 0, length: b - downFrom, kind: 'ramp', extra: 'RAMP DOWN, INTO STREETS' });
  }
  notes.sort((p, q) => p.index - q.index);
  return { xs, zs, heads, hw: w, walk: eased(wantWalk, WIDTH_EASE, 2), rise, shaped, notes, districts, sites, finish: finish < 0 ? n - 60 : finish, deck, highway, straights, corners };
}

/** How far up the structure sample i is, 0 at street level .. 1 on the deck: an S curve with no kink at foot or top. */
export function rampShare(d: NonNullable<LaidRoute['deck']>, i: number): number {
  if (i >= d.upTo && i <= d.downFrom) return 1;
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

/**
 * Expressway only (docs/megacity-handover/m2.md). Up with the marks from 1500 on the left side, through the tunnel and
 * along the open stretch with the mountain, down the loop at 3290 and back on the other side to 1000, over the
 * middle to the left side again, round the hairpin at 215 and up the right side to the finish.
 * (The city's other test routes: cityTrials.ts.)
 */
export const EXPRESSWAY_TEST: CityRoute = {
  deck: 10,
  walk: 2.6,
  steps: [
    {
      highway: {
        axis: [
          { turn: 50, r: 130, ease: 50, lanes: [3, 3], sides: ['panel', 'green'] }, // 0
          { go: 260 }, // 163
          { turn: -70, r: 190, ease: 60, lanes: [3, 2], sides: ['green', 'panel'] }, // 423
          { go: 330, lanes: [3, 3] }, // 715
          { turn: 95, r: 150, ease: 60, sides: ['glass', 'panel'], rise: 2.5 }, // 1045
          { go: 400, lanes: [3, 4], sides: ['panel', 'glass'], rise: -2.5 }, // 1354
          { turn: -60, r: 240, ease: 70, roof: true, lanes: [3, 3] }, // 1754
          { go: 540, lanes: [4, 3], sides: ['open', 'panel'], rise: 3 }, // 2075
          { turn: 110, r: 135, ease: 60, lanes: [3, 3], split: 9 }, // 2615
          { turn: -45, r: 200, ease: 50, lanes: [2, 3], sides: ['glass', 'green'], rise: -3 }, // 2934
          { go: 400, lanes: [3, 3], split: 0, sides: ['panel', 'panel'] }, // 3141
          { turn: 40, r: 160, ease: 50 }, // 3541
        ],
        from: 1500,
        way: 1,
        drive: [{ to: 3240 }, { loop: 3240 }, { to: 1010 }, { cross: 1010, over: 160 }, { to: 215 }, { hairpin: 215 }, { to: 840 }],
        spurs: [
          { at: 1590, side: -1, kind: 'exit' },
          { at: 1480, side: 1, kind: 'exit' },
          { at: 2560, side: 1, kind: 'merge' },
          { at: 3010, side: -1, kind: 'exit' },
          { at: 640, side: -1, kind: 'merge' },
          { at: 420, side: 1, kind: 'exit' },
        ],
        jumps: [
          { at: 2230, side: -1, lane: 0.3, kind: 'transporter' },
          { at: 1640, side: 1, lane: 2.9, kind: 'works' },
        ],
        gantries: [
          { at: 2440, side: -1, way: 1, sign: 9 },
          { at: 2360, side: 1, way: -1, sign: 10 },
          { at: 1240, side: 1, way: -1, sign: 8 },
          { at: 560, side: 1, way: 1, sign: 11 },
        ],
        mountain: { at: 2075, way: 1, over: 480, aside: 0.05 },
      },
    },
  ],
};
