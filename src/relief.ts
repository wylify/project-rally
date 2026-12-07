// How rated roads rise and fall. The hills come from long swells in the land
// that the road can follow, not from stretching the biome's own bumps; the
// road keeps to a drivable grade, and the ground beside it stays open, so it
// reads as a road on a hillside rather than one at the bottom of a trench.

import type { Level } from './levels';
import { clamp, fbm, lerp, mulberry32, smoothstep } from './noise';

export interface Relief {
  /** How much of the biome's own roughness is kept (share of its hilliness, capped). */
  grain: number;
  /** Steepest the road runs, in metres per metre. */
  maxGrade: number;
  /** How far the distant mountains stand, as a multiple of the biome's. */
  mountains: number;
  /** How steeply the hillside beside the road may rise (metres per metre). */
  wall: number;
  /** Stages: height of the mountainsides and depth of the valleys that stand
   *  back from the road. */
  massif: number;
}

export const RELIEF: Record<Level, Relief> = {
  1: { grain: 0.2, maxGrade: 0.045, mountains: 0.85, wall: 0.55, massif: 0 },
  2: { grain: 0.36, maxGrade: 0.072, mountains: 1, wall: 0.55, massif: 0 },
  3: { grain: 0.58, maxGrade: 0.132, mountains: 1.45, wall: 0.7, massif: 22 },
  4: { grain: 0.8, maxGrade: 0.192, mountains: 2.25, wall: 0.95, massif: 48 },
  5: { grain: 1.05, maxGrade: 0.25, mountains: 3.2, wall: 1.25, massif: 78 },
};

/** The roughest landscape a rated road is laid over, before its grain. */
const GRAIN_CAP = 44;
/** Largest swell the land is given: on stages, whose land can be fitted to the
 *  road afterwards, and on endless runs, where it can't. */
export const STAGE_SWELL = 190;
export const ENDLESS_SWELL = 120;
/** How much steeper than the road's limit the brow of a crest may drop. */
const CREST_GRADE = 0.065;

/** A biome's landscape for a rated road of hill level `l` (its swell still to be fitted). */
export function ratedLand<B extends { hilliness: number; mountains: number }>(biome: B, l: Level): { hilliness: number; mountains: number; swell: number } {
  const r = RELIEF[l];
  return { hilliness: Math.min(biome.hilliness, GRAIN_CAP) * r.grain, mountains: biome.mountains * r.mountains, swell: 0 };
}

/** The long hills of rated roads, per metre of swell: big climbs and descents
 *  some hundreds of metres long, with a shorter rhythm over them. */
export function swellAt(seed: number, x: number, z: number): number {
  return fbm(x / 640, z / 640, seed + 601, 2) * 2.7 + fbm(x / 205, z / 205, seed + 602, 2) * 0.55;
}

/**
 * The swell that makes a road over the land climb and fall `target` metres per
 * km; `climbAt` builds the profile with a given swell and measures it.
 */
export function fitSwell(climbAt: (swell: number) => number, target: number, most: number): number {
  let a = 14;
  let best = a;
  let miss = Infinity;
  for (let pass = 0; pass < 10; pass++) {
    const got = climbAt(a);
    const off = Math.abs(Math.log((got + 1) / (target + 1)));
    // Near the grade limit bigger hills add little but cuttings: of two as good,
    // the smaller swell.
    const score = off + a * 0.0005;
    if (score < miss) {
      miss = score;
      best = a;
    }
    if (off < 0.06) break;
    const next = clamp(a * clamp(((target + 1) / (got + 1)) ** 1.35, 0.35, 2.4), 0, most);
    if (next === a) break;
    a = next;
  }
  return best;
}

export function boxBlur(src: ArrayLike<number>, r: number): number[] {
  const n = src.length;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let c = 0;
    for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) {
      sum += src[k];
      c++;
    }
    out[i] = sum / c;
  }
  return out;
}

/**
 * Holds a profile (samples 1 m apart) to a steepest grade, taking as much out
 * of the hilltops as it fills into the hollows: the mean of holding it back
 * from the start and from the end.
 */
export function limitGrade(ys: number[], grade: number): number[] {
  const n = ys.length;
  const a = ys.slice();
  const b = ys.slice();
  for (let i = 1; i < n; i++) a[i] = clamp(a[i], a[i - 1] - grade, a[i - 1] + grade);
  for (let i = n - 2; i >= 0; i--) b[i] = clamp(b[i], b[i + 1] - grade, b[i + 1] + grade);
  return a.map((v, i) => (v + b[i]) / 2);
}

/** What of the steepest grade a road on this surface keeps: a car cannot get up
 *  as steep a pitch on snow. */
export const gradeEase = (roadKind: string | undefined) => (roadKind === 'snow' ? 0.82 : 1);

/** A rated road's profile from the land under it. */
export function ratedProfile(raw: number[], l: Level, ease = 1): number[] {
  const smooth = boxBlur(boxBlur(boxBlur(raw, 16), 16), 10);
  return boxBlur(boxBlur(boxBlur(limitGrade(smooth, RELIEF[l].maxGrade * ease), 14), 14), 9);
}

/**
 * Levels the road up to sample `from`, easing into its own grade by `to`: the
 * slope is only ever taken away, so joining the start never makes it steeper.
 */
export function levelStart(ys: number[], from: number, to: number): void {
  let was = ys[to];
  for (let i = to - 1; i >= 0; i--) {
    const rise = was - ys[i];
    was = ys[i];
    ys[i] = ys[i + 1] - rise * smoothstep(from, to, i);
  }
}

/** What a coast road's land takes as its height: the swell must show inland, not
 *  be flattened away with the low ground. */
export function coastRise(b: { hilliness: number; swell?: number }): number {
  // (Without a swell this is simply the biome's hilliness.)
  return b.hilliness + (b.swell ?? 0) * 2.7;
}

/** The shapes a road takes over the land, and how each is called. */
const FEATURES = {
  // A big brow: up to it, and the road is gone beyond.
  brow: { bumps: [[0, 2.8, 38, 27]], call: undefined },
  // Three humps in a row, taken light.
  rollers: { bumps: [[-52, 1.5, 26, 26], [0, 1.9, 26, 26], [52, 1.5, 26, 26]], call: 'CRESTS' },
  // A hollow that squashes the car into the road and throws it out again.
  dip: { bumps: [[0, -2.5, 36, 32]], call: 'DIP' },
  // Over the top and straight down into a compression.
  plunge: { bumps: [[-27, 1.8, 32, 27], [30, -2.1, 30, 34]], call: 'CREST INTO DIP' },
};
type Feature = keyof typeof FEATURES;

/** Size and spacing (metres) of those shapes at each hill level. */
const RHYTHM: Record<Level, { size: number; every: number } | null> = {
  1: null,
  2: { size: 0.45, every: 520 },
  3: { size: 0.9, every: 330 },
  4: { size: 1.38, every: 232 },
  5: { size: 1.8, every: 182 },
};

export interface RoadFeature {
  /** Road sample at its middle. */
  at: number;
  call?: string;
}

/**
 * Crests, rollers and compressions along a rated road, on top of its climbs.
 * Each stretch of road (counted from the very start, so a road built in pieces
 * gets the same ones) holds one, where `clear` allows. `ys[0]` is sample
 * `offset`. Returns those that were placed.
 */
export function rhythm(ys: number[], l: Level, seed: number, clear: (from: number, to: number) => boolean, offset = 0): RoadFeature[] {
  const r = RHYTHM[l];
  const placed: RoadFeature[] = [];
  if (!r) return placed;
  for (let k = Math.max(0, Math.floor(offset / r.every) - 1); k * r.every < offset + ys.length; k++) {
    const rng = mulberry32((seed ^ Math.imul(k + 1, 0x2c1b3c6d)) >>> 0);
    const pick = rng();
    const kind: Feature = pick < 0.34 ? 'brow' : pick < 0.6 ? 'rollers' : pick < 0.76 ? 'dip' : 'plunge';
    const f = FEATURES[kind];
    const size = r.size * (0.75 + rng() * 0.5);
    const from = Math.min(...f.bumps.map(([c, , up]) => c - up));
    const to = Math.max(...f.bumps.map(([c, , , down]) => c + down));
    for (let tries = 0; tries < 5; tries++) {
      // (Kept inside its own stretch, so neighbours never pile up.)
      const at = Math.round(k * r.every - from + rng() * Math.max(0, r.every - (to - from)));
      if (!clear(at + from, at + to)) continue;
      for (const [c, h, up, down] of f.bumps) {
        for (let s = -up; s <= down; s++) {
          const i = at + c + s - offset;
          if (i < 0 || i >= ys.length) continue;
          ys[i] += h * size * 0.5 * (1 + Math.cos((Math.PI * s) / (s < 0 ? up : down)));
        }
      }
      placed.push({ at, call: f.call });
      break;
    }
  }
  return placed;
}

const MASSIF_CELL = 14;
/** Metres from the road at which the mountainsides stand full height. */
const MASSIF_FAR = 125;

/**
 * The big country of a rated road: mountainsides and valleys that stand back
 * from it, growing with the distance, so they tower and drop away without the
 * road having to climb them. The road is told to it sample by sample (`add`),
 * which on endless runs happens as the road is settled.
 */
export class Massif {
  /** Distance to the road on a coarse grid, where nearer than MASSIF_FAR. */
  private near = new Map<number, number>();
  readonly amp: number;
  private seed: number;

  constructor(l: Level, seed: number) {
    this.amp = RELIEF[l].massif;
    this.seed = seed;
  }

  /** The road passes (x, z); the land is left alone for a further `clear`
   *  metres (round the start and finish). `moved` hears of each grid point
   *  that the road has come nearer to. */
  add(x: number, z: number, clear = 0, moved?: (x: number, z: number) => void): void {
    const G = MASSIF_CELL;
    const R = Math.ceil((MASSIF_FAR + clear) / G);
    const ci = Math.round(x / G);
    const cj = Math.round(z / G);
    for (let j = cj - R; j <= cj + R; j++)
      for (let i = ci - R; i <= ci + R; i++) {
        const d = Math.max(0, Math.hypot(i * G - x, j * G - z) - clear);
        const k = (i + 50000) * 100000 + (j + 50000);
        if (d >= (this.near.get(k) ?? MASSIF_FAR) - 0.5) continue;
        this.near.set(k, d);
        moved?.(i * G, j * G);
      }
  }

  private at(i: number, j: number): number {
    return this.near.get((i + 50000) * 100000 + (j + 50000)) ?? MASSIF_FAR;
  }

  /** The mountains and valleys themselves, wherever the road may be. */
  shape(x: number, z: number): number {
    const n = fbm(x / 250, z / 250, this.seed + 821, 3) * 2;
    return n * this.amp * (n > 0 ? 1.25 : 1);
  }

  /** How much of them stands at (x, z): none by the road, all well back from it. */
  share(x: number, z: number): number {
    const i = Math.floor(x / MASSIF_CELL);
    const j = Math.floor(z / MASSIF_CELL);
    const tx = x / MASSIF_CELL - i;
    const tz = z / MASSIF_CELL - j;
    const d = lerp(lerp(this.at(i, j), this.at(i + 1, j), tx), lerp(this.at(i, j + 1), this.at(i + 1, j + 1), tx), tz);
    return smoothstep(26, MASSIF_FAR, d);
  }

  height(x: number, z: number): number {
    const k = this.share(x, z);
    return k > 0 ? this.shape(x, z) * k : 0;
  }
}

/** Metres beyond the usual that the land by a start or finish is left alone. */
export const END_CLEAR = 190;

/** The last word on a finished road: nowhere steeper than a jump's kicker on
 *  the steepest pitch, whatever has been laid on top of one another. */
export function capGrade(ys: number[], l: Level, ease = 1): number[] {
  return limitGrade(ys, (RELIEF[l].maxGrade + 0.1) * ease);
}

/**
 * Makes samples a..b of a rated road one even slope (a bridge deck, a tunnel).
 * Rated roads climb too steeply to be blended toward that line, which runs far
 * off them: only the change of slope at each end is rounded away, over `ease`.
 */
export function evenStretch(ys: number[], a: number, b: number, ease: number): void {
  const ya = ys[a];
  const slope = (ys[b] - ya) / (b - a);
  const bend0 = (ya - ys[Math.max(0, a - 4)]) / 4 - slope;
  const bend1 = slope - (ys[Math.min(ys.length - 1, b + 4)] - ys[b]) / 4;
  for (let k = Math.max(0, a - ease); k <= Math.min(ys.length - 1, b + ease); k++) {
    if (k >= a && k <= b) {
      ys[k] = ya + slope * (k - a);
      continue;
    }
    const d = k < a ? a - k : k - b;
    ys[k] += (k < a ? bend0 : bend1) * d * (1 - d / ease) ** 3;
  }
}

/** The road is one even slope this far beyond a tunnel's mouths, and rounds
 *  into it over this much more. */
export const TUNNEL_EVEN = 12;
export const TUNNEL_EASE = 60;

/** Evens the road through the tunnel between mouths `a` and `b`, with long,
 *  soft bends into it from outside. */
export function evenTunnel(ys: number[], a: number, b: number): void {
  const p = a - TUNNEL_EVEN;
  const q = b + TUNNEL_EVEN;
  evenStretch(ys, p, q, TUNNEL_EASE);
  const from = Math.max(0, p - TUNNEL_EASE - 20);
  const round = boxBlur(boxBlur(ys.slice(from, q + TUNNEL_EASE + 21), 10), 10);
  for (let k = Math.max(0, p - TUNNEL_EASE); k <= Math.min(ys.length - 1, q + TUNNEL_EASE); k++) {
    ys[k] = lerp(ys[k], round[k - from], smoothstep(TUNNEL_EASE, TUNNEL_EASE - 25, Math.max(p - k, k - q, 0)));
  }
}

/** The least a rated road stands above a lake (m). */
export const WATER_CLEAR = 0.9;

/**
 * How much to raise each sample of `ys` so that none is below `floor`: spread
 * smoothly to either side, so the road runs out onto a low causeway instead of
 * hitting a kink at the water's edge.
 */
export function liftAbove(ys: number[], floor: number): number[] | null {
  if (!ys.some((y) => y < floor)) return null;
  const R = 24;
  const need = ys.map((y) => Math.max(0, floor - y));
  const wide = need.map((_, i) => {
    let m = 0;
    for (let k = Math.max(0, i - R); k <= Math.min(need.length - 1, i + R); k++) m = Math.max(m, need[k]);
    return m;
  });
  // (Averaged over no wider than it was spread, so every sample still gets its due.)
  return boxBlur(wide, R);
}

/** Crests added on a steep pitch must not turn into steps. */
export function softenCrests(ys: number[], l: Level, ease = 1): number[] {
  return boxBlur(limitGrade(ys, (RELIEF[l].maxGrade + CREST_GRADE) * ease), 2);
}

/**
 * Shapes how the ground beside a rated road may rise: `t` (the ground `d`
 * metres from the road, which is at `ry` there) is held back so that along most
 * of it one side or the other stays low for the view while the mountainside
 * climbs on the other, changing over every few hundred metres. On the higher
 * levels there are also short rock cuttings, walled on both sides. `side` is +1
 * or -1, `i` the road sample, `reach` the distance at which the land is left as
 * it is. `shelf` (0..1) makes the side that climbs a steep cut face.
 */
export function openVerge(t: number, ry: number, d: number, hw: number, l: Level, seed: number, i: number, side: number, reach: number, shelf = 0): number {
  const wall = RELIEF[l].wall;
  const lean = smoothstep(-0.16, 0.16, fbm(i / 230, 3.1, seed + 811, 2));
  // (Squared, so that where they change over, both sides are still fairly low.)
  let slope = lerp(0.07, wall, (side > 0 ? lean : 1 - lean) ** 2);
  if (l >= 4) slope = lerp(slope, wall, smoothstep(l === 5 ? 0.24 : 0.32, l === 5 ? 0.34 : 0.42, fbm(i / 95, 7.7, seed + 813, 2)));
  // A shelf's cut face: steep rock right from the verge.
  if (shelf > 0) slope = lerp(slope, 2.2, shelf);
  const top = ry + 0.4 + Math.max(0, d - (hw + 2.5)) * slope;
  if (t <= top) return t;
  return top + (t - top) * lerp(0.1, 1, smoothstep(23, reach - 1, d));
}

// ---------------------------------------------------------------- shelf roads
/** Grid (m) of a shelf's land, how far from the road it reaches (m) and how
 *  far along the road each sample's say carries (m). */
const SHELF_G = 8;
const SHELF_R = 150;
const SHELF_SIGMA = 60;
/** Road samples between those that shape a shelf. */
export const SHELF_STEP = 6;
/** Metres out from the road's centre by which the land has fallen (or risen) in full. */
const SHELF_FULL = 24;
/** Metres either side of the road at which the land's lean across it is read. */
const SHELF_LEAN = 60;

/**
 * How much of a landscape's road at sample i may run as a shelf (0..1), from
 * its share (`share` of the road, about) and the seed; what the road passes
 * there (towns, bridges, hairpins) is for the caller to rule out.
 */
export function shelfShare(share: number, seed: number, i: number): number {
  const th = (0.5 - share) * 0.86;
  return smoothstep(th - 0.04, th + 0.04, fbm(i / 260, 4.4, seed + 907, 2));
}

/** How the land leans across the road at (x, z), heading (dx, dz): its height
 *  SHELF_LEAN m out on the shelf's + side less that on the - side. */
export function leanAcross(ground: (x: number, z: number) => number, x: number, z: number, dx: number, dz: number): number {
  return ground(x + dz * SHELF_LEAN, z - dx * SHELF_LEAN) - ground(x - dz * SHELF_LEAN, z + dx * SHELF_LEAN);
}

/** A shelf sample's tilt: how fully it is a shelf (`k`), signed by the side the land rises on. */
export function shelfTilt(k: number, lean: number): number {
  return k * clamp(lean / 7, -1, 1);
}

/** How far a shelf drops (and climbs, on its other side) at a hill level (m). */
export function shelfDrop(l: Level): { up: number; down: number } {
  const down = 12 + 8 * l;
  return { up: down * 0.55, down };
}

/**
 * Shelf roads: a road cut into a mountainside, the land climbing steeply on
 * one side of it and falling away on the other. Each road sample has its say
 * (`add`) on the land around it, by how fully it is a shelf and which way;
 * the land takes the weighted mean of what the road near it says, so it is
 * smooth everywhere, and goes back to its own shape away from the road and
 * where two parts of the road disagree. Right by the road the ground is the
 * road's (the stamp); its cut face and drop are steepened there by the caller.
 */
export class Shelf {
  /** Weighted sum of what the samples say, and of their weights, per grid point. */
  private said = new Map<number, number>();
  private weight = new Map<number, number>();

  constructor(
    readonly up: number,
    readonly down: number,
  ) {}

  /** Road sample at (x, z), heading (dx, dz), tilted `t` (-1..1: + raises the
   *  + side, drops the other). `moved` hears of each grid point it changes. */
  add(x: number, z: number, dx: number, dz: number, t: number, moved?: (x: number, z: number) => void): void {
    const G = SHELF_G;
    const R = Math.ceil(SHELF_R / G);
    const ci = Math.round(x / G);
    const cj = Math.round(z / G);
    const s2 = SHELF_SIGMA * SHELF_SIGMA;
    for (let j = cj - R; j <= cj + R; j++)
      for (let i = ci - R; i <= ci + R; i++) {
        const ex = i * G - x;
        const ez = j * G - z;
        const d2 = ex * ex + ez * ez;
        if (d2 > SHELF_R * SHELF_R) continue;
        const w = Math.exp(-d2 / s2);
        const p = ex * dz - ez * dx;
        const v = t === 0 ? 0 : (p * t > 0 ? this.up : -this.down) * Math.abs(t) * smoothstep(0, SHELF_FULL, Math.abs(p));
        const k = (i + 50000) * 100000 + (j + 50000);
        this.said.set(k, (this.said.get(k) ?? 0) + w * v);
        this.weight.set(k, (this.weight.get(k) ?? 0) + w);
        moved?.(i * G, j * G);
      }
  }

  private at(i: number, j: number): number {
    const k = (i + 50000) * 100000 + (j + 50000);
    const w = this.weight.get(k);
    // (Where little road has a say, the land keeps more of its own shape.)
    return w ? this.said.get(k)! / (w + 1) : 0;
  }

  /** How much the land at (x, z) is raised (or lowered) for the shelves. */
  height(x: number, z: number): number {
    const G = SHELF_G;
    const i = Math.floor(x / G);
    const j = Math.floor(z / G);
    const tx = x / G - i;
    const tz = z / G - j;
    return lerp(lerp(this.at(i, j), this.at(i + 1, j), tx), lerp(this.at(i, j + 1), this.at(i + 1, j + 1), tx), tz);
  }
}

/** Land `h` with a shelf's `s` on it, never sunk under water (`water`: its level, or
 *  null) where it stood above it: a lake must not creep up a shelf's drop. */
export function onShelf(h: number, s: number, water: number | null): number {
  if (s >= 0 || water === null) return h + s;
  return Math.max(h + s, Math.min(h, water + 1.5));
}

/** The stamp's blend from road to land beside a shelf (`k` 0..1): the cut face
 *  and the drop start right at the verge, not tens of metres out. */
export function shelfBlend(w: number, d: number, hw: number, k: number): number {
  return k > 0 ? lerp(w, smoothstep(hw + 1.4, hw + 6.5, d), k) : w;
}
