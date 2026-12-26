// A city expressway with both directions, as a plan without meshes
// (docs/megacity-handover/m2.md): one axis down the middle, a carriageway of
// two to four lanes on either side of it, and the way the stage drives over
// it, which may change to the other side at set places and come back beside
// itself. cityDeck.ts draws it from the axis, so every stretch is drawn once
// however often it is driven.
//
// Places along the axis are marks (m from its start). `off` is metres across
// it, + toward side +1 (right for whoever goes with the marks). They drive on
// the left: side -1 goes with the marks, side +1 against them.
//
// The way is laid in 1 m steps like any road and has walls of its own
// (`RoadWalls`), so there is no way over, through or round the barriers.
// Where it runs beside itself each leg has its own nearest-point grid
// (`HighwayDeck`), and the leg whose walls a spot lies between answers for it.

import { deckBank } from './cityRoute';
import { Elevated, PARAPET_IN, UNDER, type Centreline } from './expressway';
import { hull, type Pt, type Shape } from './cityShape';
import type { Screen } from './citySight';
import { clamp, lerp, smoothstep } from './noise';
import { severityOf } from './roadgen';
import type { Sides } from './highwaySides';
import type { PaceNote } from './stage';

export type Dir = -1 | 1;
/** What stands along the outside: three kinds of solid sound barrier, or a low parapet with a view. */
export type Side = 'panel' | 'glass' | 'green' | 'open';

/** One piece of the axis. What is set holds from there on; widths, gap and height ease over. */
export interface AxisStep {
  /** Metres straight on, or... */
  go?: number;
  /** ...degrees to turn (+ right, - left) at radius `r`, easing in and out over `ease` m. */
  turn?: number;
  r?: number;
  ease?: number;
  /** Lanes with the marks, and against them (2 to 4). */
  lanes?: [number, number];
  /** Metres of air between the two decks (0: one barrier). */
  split?: number;
  /** Metres it climbs over this piece. */
  rise?: number;
  /** Outer sides: -1, +1. */
  sides?: [Side, Side];
  /** Under a roof over this piece only. */
  roof?: boolean;
}

/** What the stage does next, place by place (marks). */
export type Drive =
  /** Stays on its carriageway to there. */
  | { to: number }
  /** Slants over to the other carriageway from this mark on, over `over` m, and keeps its direction. */
  | { cross: number; over?: number }
  /** Turns round the end of the barrier at this mark, back on the other carriageway. */
  | { hairpin: number }
  /** Leaves by a ramp at this mark, turns under the deck and comes up onto the other carriageway at the same mark, going back. */
  | { loop: number }
  /** Leaves for good by a ramp that begins at this mark; the route goes on from its end, 120 m on (a `ramp: 'down'` that bends away from the deck). */
  | { leave: number };

/** Vehicles on the move along a carriageway the stage does not use, from one mark to another in that side's direction.
 *  Either end is an exit or merge (`spurs`) at that mark, or lies under a roof: they come and go out of sight. */
export interface Traffic {
  side: Dir;
  from: number;
  to: number;
  /** Lanes, counted from the outer edge inward. */
  lanes: number[];
  /** Vehicles per 100 m of lane. */
  much?: number;
}

/** An exit or a slip road only for looks. `side` as above; it leaves (or joins) in that side's direction of travel. */
export interface Spur {
  at: number;
  side: Dir;
  kind: 'exit' | 'merge';
}

/** Something to jump off: its foot at a mark, `lane` from the barrier outward (0, 1, ...; halves allowed). The other lanes stay free. */
export interface JumpSpec {
  at: number;
  side: Dir;
  lane: number;
  kind: 'transporter' | 'works';
}

/** A board over a carriageway, facing whoever comes `way`. `sign`: which picture (cityDeck.ts `SIGNS`). */
export interface Gantry {
  at: number;
  side: Dir;
  way: Dir;
  sign: number;
}

/** Pictures on the boards (highwayArt.ts draws them). */
export const SIGN = { CROSS_R: 0, CROSS_L: 1, TURN_R: 2, TURN_L: 3, LOOP_R: 4, LOOP_L: 5, JUMP: 6, WORKS: 7, GUIDE: 8, EXIT_L: 12, EXIT_R: 13, ARROW_R: 14, ARROW_L: 15 } as const;

export interface Highway {
  axis: AxisStep[];
  /** Where the stage comes onto it, and which way it goes. */
  from: number;
  way: Dir;
  drive: Drive[];
  spurs?: Spur[];
  jumps?: JumpSpec[];
  gantries?: Gantry[];
  traffic?: Traffic[];
  /** Far off a mountain like Fuji stands at the end of this view (Tokyo, clear days): from a mark on, going `way`,
   *  kept free of tall buildings over so many metres; `aside`: how far beside the road's own direction (rad, + left). */
  mountain?: { at: number; way: Dir; over?: number; aside?: number };
}

export const LANE = 3.5;
/** From the wall's face to the first lane, inside and outside (m). */
export const EDGE = 0.9;
/** Half the thickness of the barrier between the carriageways. */
export const MIDDLE = 0.3;
/** Between the walls of a ramp of one lane, half. */
export const RAMP_HALF = 5;
/** How deep a loop goes, and the lengths of its slant, its slope. */
export const LOOP = { drop: 7.4, slant: 120, slope: 125, gap: 1.4 };
/** Radius of the blunt end of the barrier in a hairpin. */
export const NOSE = 0.9;
/** What the ramps for jumping are like: half width, length, height at the lip (m). */
export const RAMPS: Record<JumpSpec['kind'], { half: number; len: number; h: number }> = {
  transporter: { half: 2.2, len: 16, h: 1.4 },
  works: { half: 2.5, len: 13, h: 1.1 },
};
/** A ramp's sides slope down to half its height over so much (m), and end there: a wheel that strays off tips the car less than an edge would. */
export const FLANK = 0.8;
/** The rail along a ramp's sides: from so far up it, a post every so many metres; and its top over the road. */
export const RAIL = { from: 1.5, every: 0.6 };
export const railTop = (r: { h: number; len: number }, u: number): number => Math.max(0.95, (r.h * u) / r.len + 0.62);
const DENSE = 0.25;
const halfFor = (lanes: number): number => (lanes * LANE) / 2 + EDGE;

/** The axis by the metre: place, heading, height over the plain deck, and what is on either side. */
export class Axis {
  readonly n: number;
  readonly xs: Float64Array;
  readonly zs: Float64Array;
  readonly heads: Float64Array;
  readonly rise: Float64Array;
  readonly bank: Float64Array;
  /** Half the air between the decks, or half the barrier. */
  readonly gap: Float64Array;
  /** Half of each carriageway from wall to wall, sides -1 and +1. */
  readonly half: [Float64Array, Float64Array];
  readonly lanes: [Uint8Array, Uint8Array];
  readonly sides: [Side[], Side[]];
  readonly roof: Uint8Array;
  readonly turns: { a: number; b: number; dir: Dir; r: number }[] = [];

  constructor(steps: AxisStep[]) {
    const curv: number[] = [];
    const slope: number[] = [];
    const want = { gap: [] as number[], a: [] as number[], b: [] as number[] };
    const sides: [Side[], Side[]] = [[], []];
    const roof: number[] = [];
    let lanes: [number, number] = [3, 3];
    let split = 0;
    let side: [Side, Side] = ['panel', 'panel'];
    for (const s of steps) {
      const from = curv.length;
      lanes = s.lanes ?? lanes;
      split = s.split ?? split;
      side = s.sides ?? side;
      if (s.turn) {
        const angle = (Math.abs(s.turn) * Math.PI) / 180;
        const R = s.r ?? 200;
        const ease = Math.min(s.ease ?? 50, angle * R);
        const n = Math.max(2, Math.round(angle * R + ease));
        const shape = Array.from({ length: n }, (_, k) => clamp((k + 0.5) / ease, 0, 1) * clamp((n - k - 0.5) / ease, 0, 1));
        const sum = shape.reduce((p, c) => p + c, 0);
        for (const c of shape) curv.push((-Math.sign(s.turn) * angle * c) / sum);
        this.turns.push({ a: from, b: from + n, dir: s.turn > 0 ? 1 : -1, r: R });
      } else for (let k = 0; k < (s.go ?? 0); k++) curv.push(0);
      const n = curv.length - from;
      for (let k = 0; k < n; k++) {
        want.gap.push(split ? split / 2 : MIDDLE);
        want.a.push(lanes[0]);
        want.b.push(lanes[1]);
        sides[0].push(side[0]);
        sides[1].push(side[1]);
        roof.push(s.roof ? 1 : 0);
        slope.push((s.rise ?? 0) / n);
      }
    }
    const n = (this.n = curv.length);
    this.xs = new Float64Array(n);
    this.zs = new Float64Array(n);
    this.heads = new Float64Array(n);
    let [x, z, h] = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      this.xs[i] = x;
      this.zs[i] = z;
      this.heads[i] = h + curv[i] / 2;
      h += curv[i];
      x += Math.sin(h);
      z += Math.cos(h);
    }
    const eased = (list: number[], reach: number): Float64Array => {
      const sum = new Float64Array(n + 1);
      for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + list[i];
      // (Twice a running mean: no kink at either end.)
      const mean = (at: (i: number) => number) => Float64Array.from({ length: n }, (_, i) => at(i));
      const one = mean((i) => { const [a, b] = [Math.max(0, i - reach), Math.min(n, i + reach + 1)]; return (sum[b] - sum[a]) / (b - a); });
      const s2 = new Float64Array(n + 1);
      for (let i = 0; i < n; i++) s2[i + 1] = s2[i] + one[i];
      return mean((i) => { const [a, b] = [Math.max(0, i - reach), Math.min(n, i + reach + 1)]; return (s2[b] - s2[a]) / (b - a); });
    };
    this.gap = eased(want.gap, 45);
    this.half = [eased(want.a, 28).map(halfFor), eased(want.b, 28).map(halfFor)];
    this.lanes = [Uint8Array.from(want.a), Uint8Array.from(want.b)];
    this.sides = sides;
    this.roof = Uint8Array.from(roof);
    const g = eased(slope, 24);
    this.rise = new Float64Array(n);
    for (let i = 1; i < n; i++) this.rise[i] = this.rise[i - 1] + g[i];
    this.bank = Float64Array.from({ length: n }, (_, i) => deckBank(this.heads, i, 0.075));
  }

  private lerp(list: ArrayLike<number>, s: number): number {
    s = clamp(s, 0, this.n - 1);
    const i = Math.min(this.n - 2, Math.floor(s));
    return lerp(list[i], list[i + 1], s - i);
  }
  gapAt = (s: number) => this.lerp(this.gap, s);
  halfAt = (s: number, side: Dir) => this.lerp(this.half[side < 0 ? 0 : 1], s);
  bankAt = (s: number) => this.lerp(this.bank, s);
  riseAt = (s: number) => this.lerp(this.rise, s);
  /** Middle of a carriageway, and its outer wall: metres across (signed). */
  middle = (s: number, side: Dir) => side * (this.gapAt(s) + this.halfAt(s, side));
  outer = (s: number, side: Dir) => side * (this.gapAt(s) + 2 * this.halfAt(s, side));
  /** Height of a carriageway's surface over the plain deck. */
  yAt = (s: number, side: Dir, off: number) => this.riseAt(s) - this.bankAt(s) * (off - this.middle(s, side));
  place(s: number, off: number): { x: number; z: number } {
    const q = clamp(s, 0, this.n - 1);
    const h = this.lerp(this.heads, q);
    // (Past either end it runs on straight.)
    return { x: this.lerp(this.xs, q) + Math.sin(h) * (s - q) - Math.cos(h) * off, z: this.lerp(this.zs, q) + Math.cos(h) * (s - q) + Math.sin(h) * off };
  }
}

/** One spot of the way before it is put into 1 m steps. */
interface Spot {
  s: number;
  off: number;
  x: number;
  z: number;
  y: number;
  bank: number;
  left: number;
  right: number;
  /** On a ramp of its own, off the deck. */
  ramp: number;
}

/** The way over an expressway, by the metre, and what it leaves for others to draw. */
export interface LaidHighway {
  axis: Axis;
  spec: Highway;
  /** Per step: change of heading into it (as `layRoute` adds them up). */
  curv: number[];
  lift: number[];
  bank: number[];
  left: number[];
  right: number[];
  /** The mark, and metres across, at each step; and whether it is on a loop's ramp there. */
  marks: number[];
  offs: number[];
  ramp: number[];
  notes: PaceNote[];
  /** Steps in the middle of a turn back: the legs either side are looked up apart. */
  folds: number[];
  /** The barrier in the middle is left out between these marks. */
  openMiddle: [number, number][];
  /** The outer walls are left out between these marks. */
  openSide: { side: Dir; a: number; b: number; why: 'loop' | 'leave' | 'spur' }[];
  /** Barriers put up across lanes, to keep to the way: lines of points in the axis' own frame [mark, off]. */
  closures: [number, number][][];
  /** Hairpins: mark, way it was come from, radius of the outer line. */
  hairpins: { at: number; way: Dir; r: number }[];
  loops: { at: number; way: Dir; side: Dir; r: number }[];
  /** The ramp the way leaves by: mark, way, side. */
  leaves: { at: number; way: Dir; side: Dir }[];
  /** Boards over the road: the stage's own (well before every change of direction and jump), and those asked for. */
  boards: Gantry[];
  /** Where the axis' mark 0 lies in the world: filled in by `layRoute`. */
  at: { x: number; z: number; turn: number };
}

export function layHighway(spec: Highway): LaidHighway {
  const ax = new Axis(spec.axis);
  const spots: Spot[] = [];
  const events: { spot: number; note: Omit<PaceNote, 'index'>; before?: number }[] = [];
  const foldSpots: number[] = [];
  const out: Pick<LaidHighway, 'openMiddle' | 'openSide' | 'closures' | 'hairpins' | 'loops' | 'leaves' | 'boards'> = { leaves: [], openMiddle: [], openSide: [], closures: [], hairpins: [], loops: [], boards: [...(spec.gantries ?? [])] };
  let way = spec.way;
  let side = -way as Dir;
  let s = spec.from;
  // The hairpins still to come and just past: the way swings out before them and after.
  const swing = (at: number) => Math.max(9.5, Math.abs(ax.middle(at, 1)) + 1.6);
  const turnsAt = spec.drive.flatMap((d) => ('hairpin' in d ? [d.hairpin] : []));
  const lane = (q: number, c: Dir): number => {
    let o = Math.abs(ax.middle(q, c));
    for (const h of turnsAt) o = lerp(o, swing(h), 1 - smoothstep(4, 62, Math.abs(q - h)));
    return c * o;
  };
  /** A spot on the deck, free between two lines across the axis. */
  const put = (q: number, off: number, lo: number, hi: number, c: Dir): void => {
    const [r, l] = way > 0 ? [hi - off, off - lo] : [off - lo, hi - off];
    spots.push({ s: q, off, ...ax.place(q, off), y: ax.yAt(q, c, off), bank: ax.bankAt(q) * way, left: l, right: r, ramp: 0 });
  };
  const ride = (to: number): void => {
    for (; (to - s) * way > 1e-6; s += way * DENSE) {
      const [i, o] = [side * ax.gapAt(s), ax.outer(s, side)];
      put(s, lane(s, side), Math.min(i, o), Math.max(i, o), side);
    }
    s = to;
  };
  const call = (extra: string, length: number, kind: PaceNote['kind'] = 'ramp', dir: Dir = 1, before = 20) => events.push({ spot: spots.length, before, note: { dir, severity: 0, length, kind, extra } });

  /** Two boards over the lanes before a place where the way changes. */
  const warn = (at: number, right: number, left: number, dir: number) => {
    for (const before of [210, 45]) if ((at - s) * way > before + 30) out.boards.push({ at: at - way * before, side, way, sign: dir > 0 ? right : left });
  };
  for (const d of spec.drive) {
    if ('cross' in d) warn(d.cross, SIGN.CROSS_R, SIGN.CROSS_L, -side * way);
    if ('hairpin' in d) warn(d.hairpin, SIGN.TURN_R, SIGN.TURN_L, -side * way);
    if ('loop' in d) warn(d.loop, SIGN.LOOP_R, SIGN.LOOP_L, side * way);
    if ('leave' in d) warn(d.leave, SIGN.EXIT_R, SIGN.EXIT_L, side * way);
    if ('to' in d) ride(d.to);
    else if ('cross' in d) {
      ride(d.cross);
      const L = d.over ?? 150;
      const c = side;
      // (Going over to the axis' + side is to the right for whoever goes with the marks.)
      call(`CROSS OVER ${-c * way > 0 ? 'RIGHT' : 'LEFT'}, FLAT`, L, 'ramp', (-c * way) as Dir);
      const lines: [[number, number][], [number, number][]] = [[], []];
      let [open, shut] = [NaN, NaN];
      for (let t = 0; t < L; t += DENSE) {
        const q = d.cross + way * t;
        const f = t / L;
        const e = f - Math.sin(2 * Math.PI * f) / (2 * Math.PI);
        const off = lerp(ax.middle(q, c), ax.middle(q, -c as Dir), e);
        const w = lerp(ax.halfAt(q, c), ax.halfAt(q, -c as Dir), e) + 0.8 * Math.sin(Math.PI * f);
        const lo = Math.max(off - w, ax.outer(q, -1));
        const hi = Math.min(off + w, ax.outer(q, 1));
        put(q, off, lo, hi, off < 0 ? -1 : 1);
        const g = ax.gapAt(q);
        if (lo < g && hi > -g) [open, shut] = [Number.isNaN(open) ? q : open, q];
        for (const [k, v, edge] of [[0, lo, ax.outer(q, -1)], [1, hi, ax.outer(q, 1)]] as const)
          if (Math.abs(v - edge) > 0.12 && Math.abs(Math.abs(v) - g) > 0.05 + (Math.abs(v) < g ? 9 : 0)) lines[k].push([q, v]);
      }
      out.openMiddle.push([Math.min(open, shut), Math.max(open, shut)]);
      for (const l of lines) if (l.length > 8) out.closures.push(l.filter((_, k) => k % 8 === 0 || k === l.length - 1));
      s = d.cross + way * L;
      side = -side as Dir;
    } else if ('hairpin' in d) {
      ride(d.hairpin);
      const at = d.hairpin;
      const R = swing(at);
      const T = Math.min(Math.abs(ax.outer(at, 1)), Math.abs(ax.outer(at, -1)));
      const dir = (-side * way) as Dir;
      events.push({ spot: spots.length, note: { dir, severity: 1, length: Math.round(Math.PI * R), shape: 'hairpin', bend: 'open', extra: 'ROUND THE BARRIER' } });
      const n = Math.round((Math.PI * R) / DENSE);
      const arc: [number, number][] = [];
      for (let k = 0; k < n; k++) {
        const a = (Math.PI * k) / n;
        const [q, off] = [at + way * R * Math.sin(a), side * R * Math.cos(a)];
        const [inn, o] = [R - NOSE, T - R];
        if (k === n >> 1) foldSpots.push(spots.length);
        spots.push({ s: q, off, ...ax.place(q, off), y: ax.riseAt(q), bank: 0, left: dir > 0 ? o : inn, right: dir > 0 ? inn : o, ramp: 0 });
      }
      for (let k = 0; k <= 24; k++) arc.push([at + way * T * Math.sin((Math.PI * k) / 24), side * T * Math.cos((Math.PI * k) / 24)]);
      out.closures.push(arc);
      out.openMiddle.push(way > 0 ? [at, at + T + 6] : [at - T - 6, at]);
      out.hairpins.push({ at, way, r: T });
      side = -side as Dir;
      way = -way as Dir;
    } else {
      const off = 'leave' in d;
      const at = off ? d.leave : d.loop;
      ride(at);
      const { drop, slant, slope, gap } = LOOP;
      const c = side;
      const go = way;
      const wide = Math.max(...[0, slant / 2, slant, slant + slope].map((t) => Math.max(Math.abs(ax.outer(at + go * t, 1)), Math.abs(ax.outer(at + go * t, -1)))));
      const E = wide + gap + RAMP_HALF;
      call(`EXIT ${c * way > 0 ? 'RIGHT' : 'LEFT'}${off ? '' : ', LOOP UNDER THE ROAD'}`, slant, 'ramp', (c * way) as Dir);
      if (off) out.leaves.push({ at, way: go, side: c });
      else out.loops.push({ at, way: go, side: c, r: E });
      const legs = (back: boolean) => {
        const k0 = back ? (-c as Dir) : c;
        const total = off ? slant : slant + slope;
        const line: [number, number][] = [];
        let [open, shut] = [NaN, NaN];
        for (let t = 0; t < total; t += DENSE) {
          const u = back ? total - t : t; // how far along from the mark
          const q = at + go * u;
          const f = clamp(u / slant, 0, 1);
          const e = f - Math.sin(2 * Math.PI * f) / (2 * Math.PI);
          const mid = ax.middle(q, k0);
          const o = lerp(Math.abs(mid), E, e);
          const w = lerp(ax.halfAt(q, k0), RAMP_HALF, e);
          const edge = Math.abs(ax.outer(q, k0));
          const down = off ? 0 : drop * smoothstep(slant * 0.97, slant + slope, u);
          const [near, far] = [o - w, o + w];
          const y = ax.yAt(q, k0, k0 * Math.min(o, edge)) - down;
          const [r, l] = (way > 0) === k0 > 0 ? [w, w] : [w, w];
          spots.push({ s: q, off: k0 * o, ...ax.place(q, k0 * o), y, bank: ax.bankAt(q) * way * (1 - e), left: l, right: r, ramp: near > edge ? 1 : 0 });
          if (far > edge + 0.1 && near < edge) [open, shut] = [Number.isNaN(open) ? q : open, q];
          if (near > ax.gapAt(q) + 0.12 && near < edge) line.push([q, k0 * near]);
        }
        out.openSide.push({ side: k0, a: Math.min(open, shut), b: Math.max(open, shut), why: off ? 'leave' : 'loop' });
        out.closures.push(line.filter((_, k) => k % 8 === 0 || k === line.length - 1));
      };
      legs(false);
      if (off) break;
      const n = Math.round((Math.PI * E) / DENSE);
      const q0 = at + go * (slant + slope);
      const dir = (-c * way) as Dir;
      const n0 = spots.length;
      events.push({ spot: n0, note: { dir, severity: severityOf(E), length: Math.round(Math.PI * E), shape: 'hairpin', extra: 'UNDER THE ROAD' } });
      for (let k = 0; k < n; k++) {
        const a = (Math.PI * k) / n;
        const [q, off] = [q0 + go * E * Math.sin(a), c * E * Math.cos(a)];
        if (k === n >> 1) foldSpots.push(spots.length);
        const lean = 0.06 * smoothstep(0, 14, k * DENSE) * smoothstep(0, 14, (n - k) * DENSE);
        // (Turning right, dir +1, the right side is the lower one: y = ys - bank * off.)
        spots.push({ s: q, off, ...ax.place(q, off), y: ax.riseAt(q0) - drop, bank: dir * lean, left: RAMP_HALF, right: RAMP_HALF, ramp: 1 });
      }
      way = -way as Dir;
      side = -c as Dir;
      legs(true);
      s = at;
    }
  }
  for (const j of spec.spurs ?? []) {
    const go = -j.side * (j.kind === 'exit' ? 1 : -1);
    const [a, b] = [j.at + go * 10, j.at + go * SPUR.taper].sort((p, q) => p - q);
    out.openSide.push({ side: j.side, a, b, why: 'spur' });
    // (A board for whoever comes that way, left-hand traffic: the exit is on the left.)
    if (j.kind === 'exit') out.boards.push({ at: j.at - go * 70, side: j.side, way: go as Dir, sign: SIGN.EXIT_L });
  }

  // Into steps of exactly 1 m, so that the road comes out where it was laid.
  const L: LaidHighway = { axis: ax, spec, curv: [], lift: [], bank: [], left: [], right: [], marks: [], offs: [], ramp: [], notes: [], folds: [], ...out, at: { x: 0, z: 0, turn: 0 } };
  const stepOf = new Int32Array(spots.length);
  let [x, z] = [spots[0].x, spots[0].z];
  let k = 0;
  let head = Math.atan2(spots[1].x - x, spots[1].z - z);
  const keep = (p: Spot, q: Spot, t: number) => {
    L.lift.push(lerp(p.y, q.y, t));
    L.bank.push(lerp(p.bank, q.bank, t));
    L.left.push(lerp(p.left, q.left, t));
    L.right.push(lerp(p.right, q.right, t));
    L.marks.push(lerp(p.s, q.s, t));
    L.offs.push(lerp(p.off, q.off, t));
    L.ramp.push(p.ramp);
  };
  keep(spots[0], spots[0], 0);
  for (;;) {
    while (k + 1 < spots.length && Math.hypot(spots[k + 1].x - x, spots[k + 1].z - z) < 1) stepOf[k++] = L.lift.length - 1;
    if (k + 1 >= spots.length) break;
    // The point 1 m off on the piece from k to k + 1.
    const [p, q] = [spots[k], spots[k + 1]];
    let [lo, hi] = [0, 1];
    for (let m = 0; m < 40; m++) {
      const t = (lo + hi) / 2;
      if (Math.hypot(lerp(p.x, q.x, t) - x, lerp(p.z, q.z, t) - z) < 1) lo = t;
      else hi = t;
    }
    const [nx, nz] = [lerp(p.x, q.x, hi), lerp(p.z, q.z, hi)];
    const h = Math.atan2(nx - x, nz - z);
    const turn = h - head;
    L.curv.push(Math.atan2(Math.sin(turn), Math.cos(turn)));
    head = h;
    [x, z] = [nx, nz];
    keep(p, q, hi);
  }
  L.curv.push(0);
  stepOf.fill(L.lift.length - 1, k);
  L.folds = foldSpots.map((f) => stepOf[f]);
  for (const e of events) L.notes.push({ ...e.note, index: Math.max(2, stepOf[Math.min(e.spot, stepOf.length - 1)] - (e.before ?? 0)) });
  // The bends of the axis, each way they are driven.
  const N = L.marks.length;
  const taken = L.notes.map((q) => [q.index, q.index + q.length]);
  for (const t of ax.turns) {
    if (t.r > 420) continue;
    let from = -1;
    for (let i = 0; i <= N; i++) {
      const inside = i < N && !L.ramp[i] && L.marks[i] >= t.a && L.marks[i] <= t.b;
      if (inside && from < 0) from = i;
      if (!inside && from >= 0) {
        const w = L.marks[Math.min(N - 1, from + 5)] > L.marks[from] ? 1 : -1;
        const len = i - from;
        if (len > 25 && !taken.some(([a, b]) => from > a - 10 && from < b - 10)) L.notes.push({ index: from, dir: (t.dir * w) as Dir, severity: severityOf(t.r - (t.dir * w > 0 ? 0 : 0)), length: len, ...(len > 170 ? { long: true } : {}) });
        from = -1;
      }
    }
  }
  for (const j of spec.jumps ?? []) {
    const i = stepAt(L, j.at, j.side);
    if (i < 0) continue;
    const free = (j.lane + 0.5) * LANE < ax.halfAt(j.at, j.side) ? 'OUTSIDE' : 'INSIDE';
    // (For whoever drives there: inside lies to the right with the marks on side -1.)
    const right = (free === 'OUTSIDE') === (j.side * wayAt(L, i) > 0);
    L.boards.push({ at: j.at - wayAt(L, i) * 130, side: j.side, way: wayAt(L, i), sign: j.kind === 'works' ? SIGN.WORKS : SIGN.JUMP });
    L.notes.push({ index: i, dir: 1, severity: 0, length: 40, kind: 'jump', extra: `${j.kind === 'transporter' ? 'TRANSPORTER' : 'ROADWORKS'} JUMP, KEEP ${right ? 'RIGHT' : 'LEFT'} TO PASS` });
  }
  L.notes.sort((p, q) => p.index - q.index);
  return L;
}

/** The step of the way that passes a mark on that side (not on a ramp), or -1. */
export function stepAt(L: LaidHighway, mark: number, side: Dir): number {
  let best = 1.5;
  let at = -1;
  for (let i = 0; i < L.marks.length; i++) {
    if (L.ramp[i] || L.offs[i] * side < 0) continue;
    const d = Math.abs(L.marks[i] - mark);
    if (d < best) [best, at] = [d, i];
  }
  return at;
}
/** Does the way go with the marks (1) or against them there? */
export const wayAt = (L: LaidHighway, i: number): Dir => (L.marks[Math.min(L.marks.length - 1, i + 3)] >= L.marks[Math.max(0, i - 3)] ? 1 : -1);

/** Exits for looks: metres they take to widen, half width, and how they curve away and down. */
export const SPUR = { taper: 56, half: 2.7, turn: 1.05, r: 62, len: 118, drop: 6.5 };

/** Middle line of an exit for looks in the world, every 4 m: place, direction (unit), height over the plain deck, half width. */
export function spurLine(L: LaidHighway, j: Spur): { x: number; z: number; dx: number; dz: number; y: number; half: number }[] {
  const { axis: ax } = L;
  const go = -j.side * (j.kind === 'exit' ? 1 : -1);
  const out: ReturnType<typeof spurLine> = [];
  let [x, z, h] = [0, 0, 0];
  for (let t = 0; t <= SPUR.taper + SPUR.len; t += 4) {
    const q = j.at + go * t;
    if (t <= SPUR.taper) {
      const half = Math.max(0.05, SPUR.half * smoothstep(0, SPUR.taper - 8, t));
      const p = toWorld(L, ax.place(q, ax.outer(q, j.side) + j.side * (half + 0.15)));
      const e = toWorld(L, ax.place(q + go, ax.outer(q + go, j.side) + j.side * (half + 0.15)));
      h = Math.atan2(e.x - p.x, e.z - p.z);
      [x, z] = [p.x, p.z];
      out.push({ x, z, dx: Math.sin(h), dz: Math.cos(h), y: ax.yAt(q, j.side, ax.outer(q, j.side)), half });
    } else {
      // (Off to its own side: + side is a turn to the right going with the marks, so the heading falls.)
      const u = t - SPUR.taper;
      if (u * (1 / SPUR.r) < SPUR.turn) h += (-j.side * go * 4) / SPUR.r;
      x += Math.sin(h) * 4;
      z += Math.cos(h) * 4;
      out.push({ x, z, dx: Math.sin(h), dz: Math.cos(h), y: ax.yAt(j.at + go * SPUR.taper, j.side, ax.outer(j.at + go * SPUR.taper, j.side)) - SPUR.drop * smoothstep(0, SPUR.len, u), half: SPUR.half });
    }
  }
  return out;
}

/** From the axis' own frame into the world. */
export function toWorld(L: LaidHighway, p: { x: number; z: number }): { x: number; z: number } {
  const { x, z, turn } = L.at;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return { x: x + p.x * c + p.z * s, z: z - p.x * s + p.z * c };
}
/** The heading of the axis at a mark, in the world. */
export const headAt = (L: LaidHighway, s: number): number => L.axis.heads[clamp(Math.round(s), 0, L.axis.n - 1)] + L.at.turn;

/** A ramp to jump off, on the stage's own road: from step `i`, `q` metres across (+ to side +1). */
export interface JumpRamp {
  kind: JumpSpec['kind'];
  i: number;
  q: number;
  half: number;
  len: number;
  h: number;
}

type LevelRoad = Centreline & { level: number; walls: { left: ArrayLike<number>; right: ArrayLike<number> } | null };

/** The raised road of a stage with an expressway in it: answers like any raised stretch, also where the way runs beside itself. */
export class HighwayDeck extends Elevated {
  override readonly parts: readonly Elevated[];
  readonly ramps: JumpRamp[] = [];
  /** Roofs over the way, for the camera and the rain: steps, and height over the road (m). */
  readonly roofs: { a: number; b: number; h: number; walled: boolean }[] = [];
  /** Everything raised: middle lines with half widths, every few metres, by cell. */
  private cells = new Map<number, number[]>();
  private spots: number[] = [];

  /** What stands beside it (highwaySides.ts). */
  sides: Sides | null = null;

  constructor(
    private way: LevelRoad,
    a: number,
    b: number,
    upTo: number,
    downFrom: number,
    readonly laid: LaidHighway,
    /** The stage's step at which the expressway begins. */
    readonly first: number,
    /** Height of the plain deck in the world, and of the street under it. */
    readonly deckY: number,
    readonly streetY: number,
  ) {
    super(way, a, b, upTo, downFrom, true);
    const cuts = [a, ...laid.folds.map((f) => f + first), b];
    this.parts = cuts.slice(1).map((e, k) => new Elevated(way, Math.max(a, cuts[k] - (k ? 6 : 0)), Math.min(b, e + (k + 2 < cuts.length ? 6 : 0)), upTo, downFrom));
    const end = first + laid.marks.length - 1;
    for (const j of laid.spec.jumps ?? []) {
      const i = stepAt(laid, j.at, j.side);
      if (i < 0) continue;
      const w = wayAt(laid, i);
      const off = j.side * (laid.axis.gapAt(j.at) + EDGE + (j.lane + 0.5) * LANE);
      this.ramps.push({ kind: j.kind, i: i + first, q: (off - laid.offs[i]) * w, ...RAMPS[j.kind] });
    }
    // Roofs: the covered pieces, the deck itself over a loop, the boards.
    for (let i = first, from = -1; i <= end + 1; i++) {
      const m = Math.round(laid.marks[i - first] ?? -1);
      const under = i <= end && !laid.ramp[i - first] && laid.axis.roof[clamp(m, 0, laid.axis.n - 1)] === 1;
      if (under && from < 0) from = i;
      if (!under && from >= 0) this.roofs.push({ a: from, b: i - 1, h: ROOF - 0.35, walled: true }), (from = -1);
    }
    for (const l of laid.loops)
      for (let i = first, from = -1; i <= end + 1; i++) {
        const k = i - first;
        const under = i <= end && laid.ramp[k] === 1 && Math.abs(laid.marks[k] - l.at) < LOOP.slant + LOOP.slope + 60 && Math.abs(laid.offs[k]) < Math.abs(laid.axis.outer(laid.marks[k], 1)) + 2;
        if (under && from < 0) from = i;
        if (!under && from >= 0) this.roofs.push({ a: from, b: i - 1, h: LOOP.drop - 1.6, walled: true }), (from = -1);
      }
    for (const g of laid.boards) {
      const i = stepAt(laid, g.at, g.side);
      if (i >= 0) this.roofs.push({ a: i + first, b: i + first, h: SIGN_LOW, walled: false });
    }
    this.lay();
  }

  /** (A stage that begins or ends up here has no foot there.) */
  override on(i: number): boolean {
    return i >= this.a && i <= this.b && (super.on(i) || (i === this.a && this.upTo <= this.a) || (i === this.b && this.downFrom >= this.b));
  }

  /** The road it carries. */
  get road(): LevelRoad {
    return this.way;
  }

  /** How far (x, z) is outside the walls of the road at what part `p` found last (0: between them). */
  private outside(p: Elevated): number {
    const w = this.way.walls;
    const h = p.hit;
    // (`perp` is + toward side -1.)
    const over = w ? Math.max(0, h.perp - w.left[h.i], -h.perp - w.right[h.i]) : Math.max(0, Math.abs(h.perp) - this.way.hw[h.i]);
    return Math.hypot(over, h.out);
  }
  private take(p: Elevated): void {
    Object.assign(this.hit, p.hit);
  }

  /** The leg a spot is on or nearest to, at a height (NaN: any). */
  private pick(x: number, z: number, level: number): Elevated | null {
    let best: Elevated | null = null;
    let cost = Infinity;
    for (const p of this.parts) {
      if (!p.at(x, z)) continue;
      // (Between its walls counts most: in the air over a banked bend the other direction may well be the nearer in height.)
      const c = 4 * this.outside(p) + p.hit.d * 0.001 + (Number.isFinite(level) ? 3 * Math.max(0, Math.abs(level - p.hit.y) - 3.5) : 0);
      if (c < cost) [cost, best] = [c, p];
    }
    return best;
  }

  override at(x: number, z: number): boolean {
    const p = this.pick(x, z, NaN);
    if (p) this.take(p);
    return !!p;
  }

  override heightAt(x: number, z: number, pad = 1.5): number {
    const level = this.way.level;
    let y = NaN;
    let off = 0;
    for (const p of this.parts) {
      if (!p.at(x, z) || p.hit.out > 0.01) continue;
      const out = this.outside(p);
      if (out > pad) continue;
      const h = p.hit.y + this.rampAt(p.hit.i, x, z);
      // (What is far over whoever asks is a roof to them, not a floor; of two side by side the one whose lanes it is counts.)
      const [low, was] = [h - UNDER < level || Number.isNaN(level), y - UNDER < level || Number.isNaN(level)];
      if (Number.isNaN(y) || (low && !was) || (low === was && (Math.abs(h - y) < 2 ? out < off : low ? h > y : h < y))) [y, off] = [h, out];
    }
    return y;
  }

  /** The low rails along the ramps' sides, post by post (the car slides along them as along any barrier): who clips a
   *  ramp from the lane beside it is turned aside, who drifts on it stays on. */
  rails(): { x: number; z: number; y: number; tx: number; tz: number }[] {
    const w = this.way;
    return this.ramps.flatMap((r) => {
      const out: { x: number; z: number; y: number; tx: number; tz: number }[] = [];
      for (const s of [-1, 1])
        for (let u = RAIL.from; u <= r.len + 0.01; u += RAIL.every) {
          const i = r.i + Math.min(r.len, Math.floor(u));
          const q = r.q + s * (r.half + FLANK - 0.1);
          const [tx, tz] = [w.dxs[r.i], w.dzs[r.i]];
          out.push({ x: w.xs[r.i] + tx * u - tz * q, z: w.zs[r.i] + tz * u + tx * q, y: w.ys[i] - w.bank[i] * q + railTop(r, u), tx, tz });
        }
      return out;
    });
  }

  /** What a ramp adds to the road's height there. (Its sides and front are faces too steep to drive: the car meets them as walls.) */
  rampAt(i: number, x: number, z: number): number {
    for (const r of this.ramps) {
      if (i < r.i - 2 || i > r.i + r.len + 2) continue;
      const w = this.way;
      const u = (x - w.xs[r.i]) * w.dxs[r.i] + (z - w.zs[r.i]) * w.dzs[r.i];
      const q = -(x - w.xs[r.i]) * w.dzs[r.i] + (z - w.zs[r.i]) * w.dxs[r.i] - r.q;
      if (u < 0 || u > r.len || Math.abs(q) > r.half + FLANK) continue;
      return ((r.h * u) / r.len) * (1 - 0.5 * clamp((Math.abs(q) - r.half) / FLANK, 0, 1));
    }
    return 0;
  }

  override nearer(x: number, z: number, level: number, gd: number, groundY: number): boolean {
    const p = this.pick(x, z, level);
    if (!p) return false;
    this.take(p);
    const h = this.hit;
    if (!Number.isFinite(level)) return h.d < gd;
    return h.d + 3 * Math.abs(level - h.y) < gd + 3 * Math.abs(level - groundY);
  }

  override ceilingAt(x: number, z: number, level: number): number {
    if (!this.roofs.length) return Infinity;
    const p = this.pick(x, z, level);
    if (!p || this.outside(p) > 1.5) return Infinity;
    for (const r of this.roofs) if (r.walled && p.hit.i >= r.a && p.hit.i <= r.b) return p.hit.y + r.h;
    return Infinity;
  }

  // ------------------------------------------------------------------ for whoever plans the city round it

  /** The mark at the stage's step i, or NaN off the expressway. */
  mark(i: number): number {
    return this.laid.marks[i - this.first] ?? NaN;
  }

  override ownLegs(i: number): boolean {
    return !Number.isNaN(this.mark(i));
  }

  override hidden(i: number): boolean {
    const k = i - this.first;
    if (k < 0 || k >= this.laid.marks.length || this.laid.ramp[k]) return false;
    return this.solidAt(this.laid.marks[k]);
  }

  /** Solid sound barriers (or a roof) on both sides at a mark? */
  solidAt(s: number): boolean {
    const m = clamp(Math.round(s), 0, this.laid.axis.n - 1);
    if (this.laid.axis.roof[m]) return true;
    if (this.laid.axis.sides[0][m] === 'open' || this.laid.axis.sides[1][m] === 'open') return false;
    if (this.laid.leaves.some((l) => (m - l.at) * l.way > -20 && (m - l.at) * l.way < LOOP.slant + 90)) return false;
    return !this.laid.loops.some((l) => (m - l.at) * l.way > -20 && (m - l.at) * l.way < LOOP.slant + LOOP.slope + l.r + 60);
  }

  private lay(): void {
    const L = this.laid;
    const ax = L.axis;
    const add = (x: number, z: number, half: number, y: number, solid: boolean) => {
      const k = this.spots.length;
      this.spots.push(x, z, half, y, solid ? 1 : 0);
      const c = (Math.floor(x / 32) + 4096) * 8192 + Math.floor(z / 32) + 4096;
      const l = this.cells.get(c);
      if (l) l.push(k);
      else this.cells.set(c, [k]);
    };
    for (let s = 0; s < ax.n; s += 4)
      for (const side of [-1, 1] as const) {
        const p = toWorld(L, ax.place(s, ax.middle(s, side)));
        add(p.x, p.z, ax.halfAt(s, side) + 0.6, this.deckY + ax.yAt(s, side, ax.middle(s, side)), this.solidAt(s));
      }
    for (let i = this.a; i <= this.b; i += 3) {
      const k = i - this.first;
      if (k >= 0 && k < L.ramp.length && !L.ramp[k]) continue;
      add(this.way.xs[i], this.way.zs[i], this.way.hw[i] + 1, this.way.ys[i], false);
    }
    for (const j of L.spec.spurs ?? []) for (const p of spurLine(L, j)) add(p.x, p.z, p.half + 0.6, this.deckY + p.y, true);
  }

  private near(x: number, z: number, reach: number, f: (x: number, z: number, half: number, y: number, solid: boolean) => void): void {
    const R = Math.ceil(reach / 32);
    const [cx, cz] = [Math.floor(x / 32) + 4096, Math.floor(z / 32) + 4096];
    const S = this.spots;
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (const k of this.cells.get((cx + i) * 8192 + cz + j) ?? []) f(S[k], S[k + 1], S[k + 2], S[k + 3], S[k + 4] > 0);
  }

  override over(x: number, z: number, hx: number, hz: number, clear: number): { gap: number; low: number } {
    let [gap, low] = [Infinity, Infinity];
    this.near(x, z, Math.hypot(hx, hz) + 64, (px, pz, half, y) => {
      const g = Math.hypot(Math.max(0, Math.abs(px - x) - hx), Math.max(0, Math.abs(pz - z) - hz)) - half;
      gap = Math.min(gap, g);
      if (g < clear) low = Math.min(low, y - this.streetY);
    });
    return { gap, low };
  }

  /** Its ground on the map: all lanes of both directions, ramps and exits, `pad` m more on every side. */
  override footprint(pad: number): Shape[] {
    const out: Shape[] = [];
    const L = this.laid;
    const ax = L.axis;
    const strip = (a: Pt[], b: Pt[]) => out.push(hull([...a, ...b]));
    const cross = (s: number): Pt[] => ([-1, 1] as const).map((k) => ((p) => [p.x, p.z] as Pt)(toWorld(L, ax.place(s, ax.outer(s, k) + k * pad))));
    for (let s = 0; s < ax.n - 1; s += 8) strip(cross(s), cross(Math.min(ax.n - 1, s + 8)));
    const w = this.way;
    const own = (i: number): Pt[] => [-1, 1].map((k) => [w.xs[i] - w.dzs[i] * k * (w.hw[i] + pad), w.zs[i] + w.dxs[i] * k * (w.hw[i] + pad)]);
    for (let i = this.a; i < this.b; i += 4) {
      const k = i - this.first;
      if (k < 0 || k >= L.ramp.length || L.ramp[k]) strip(own(i), own(Math.min(this.b, i + 4)));
    }
    for (const j of L.spec.spurs ?? []) {
      const pts = spurLine(L, j).map((p) => [-1, 1].map((k) => [p.x - p.dz * k * (p.half + pad), p.z + p.dx * k * (p.half + pad)] as Pt));
      for (let k = 0; k + 1 < pts.length; k++) strip(pts[k], pts[k + 1]);
    }
    return out;
  }

  /** What its sound barriers hide from whoever drives on it (citySight.ts): their pieces on the map with their tops. */
  override screens(high: number): Screen[] {
    const out: Screen[] = [];
    const L = this.laid;
    const ax = L.axis;
    for (const side of [-1, 1] as const)
      for (let s = 0; s + 12 < ax.n; s += 12) {
        const m = s + 6;
        if (!ax.roof[m] && (ax.sides[side < 0 ? 0 : 1][m] === 'open' || L.openSide.some((o) => o.side === side && s + 12 > o.a && s < o.b))) continue;
        const [p, q] = [s, s + 12].map((t) => toWorld(L, ax.place(t, ax.outer(t, side))));
        const y = this.deckY + ax.yAt(m, side, ax.outer(m, side));
        out.push({ x0: p.x, z0: p.z, x1: q.x, z1: q.z, top: y + high, base: y - 1 });
      }
    return out;
  }

  override screened(x: number, z: number, reach = 320): boolean {
    let [shut, open] = [Infinity, Infinity];
    this.near(x, z, reach, (px, pz, half, _y, solid) => {
      const d = Math.hypot(px - x, pz - z) - half;
      if (solid) shut = Math.min(shut, d);
      else open = Math.min(open, d);
    });
    return shut < reach && open > 75;
  }
}

/** Clear height under the roofs, and under the boards over the road (m). */
export const ROOF = 6;
export const SIGN_LOW = 5.6;
/** (A car fits between the walls with this much over the lane's edge: see `RoadWalls`.) */
export const wayHalf = (left: number, right: number): number => Math.max(left, right) - PARAPET_IN;
