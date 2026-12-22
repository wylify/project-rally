// The ground round the old quarters, and the onsen valley.
//
// A paved street is level and its rows are closed, so the land beside it may not run off at any slope:
// `Valley` keeps it near the street's level, flat for the front row, then in an easy slope for the rows behind,
// and leaves it to itself further out. On an onsen valley stage (pace `onsen`) wooded hills stand on both sides
// besides, clear of every part of the road.
//
// Worked out on a coarse grid from the finished road, then laid over the land (stage.ts `terrainRaw`).

import { fbm, lerp, smoothstep } from './noise';

const G = 10;
/** How far from the road it reaches (m), and how far one part of the road speaks for the land's level. */
const REACH = 300;
const SIGMA = 38;
const STEP = 5;
export const VALLEY_STEP = STEP;
/** The front row's ground ends about here, the rows behind it about there (m from the centre line). */
const FRONT = 24;
const BACK = 52;

/** How high an onsen valley's sides stand over its street (m). */
export const VALLEY_HILLS = 46;

/** How far the land may leave the street's level `d` m from the road (m). */
export function leeway(d: number): number {
  if (d < FRONT) return 0.3 + 0.035 * d;
  if (d < BACK) return 1.14 + 0.16 * (d - FRONT);
  return 5.6 + 0.16 * (d - BACK) + 0.012 * (d - BACK) ** 2;
}

interface Node {
  /** The street's level, how much this land is a quarter's (0..1), and the distance to the road. */
  y: number;
  k: number;
  d: number;
}

export interface ValleyRoad {
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
  ys: ArrayLike<number>;
}

export class Valley {
  protected nodes = new Map<number, Node>();

  /** `K`: how much each sample is a paved street. `hills`: how high the valley's sides stand (0: none). */
  constructor(road: ValleyRoad, K: ArrayLike<number>, protected hills: number, protected seed: number) {
    const sums = new Map<number, [number, number, number, number]>();
    const n = road.xs.length;
    // Only where a quarter is in reach.
    const near: number[] = [];
    let last = -Infinity;
    for (let i = 0; i < n; i++) if (K[i] > 0) last = i;
    if (last < 0) return;
    const want = new Set<number>();
    const R = Math.ceil(REACH / G);
    for (let i = 0; i < n; i += STEP) {
      near.push(i);
      if (K[i] <= 0) continue;
      const ci = Math.round(road.xs[i] / G);
      const cj = Math.round(road.zs[i] / G);
      for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) if (a * a + b * b <= R * R) want.add(this.key(ci + a, cj + b));
    }
    for (const i of near) {
      const x = road.xs[i];
      const z = road.zs[i];
      const ci = Math.round(x / G);
      const cj = Math.round(z / G);
      for (let b = -R; b <= R; b++)
        for (let a = -R; a <= R; a++) {
          const key = this.key(ci + a, cj + b);
          if (!want.has(key)) continue;
          const d2 = ((ci + a) * G - x) ** 2 + ((cj + b) * G - z) ** 2;
          const w = Math.exp(-d2 / (SIGMA * SIGMA)) + 1e-30;
          let s = sums.get(key);
          if (!s) sums.set(key, (s = [0, 0, 0, Infinity]));
          s[0] += w * road.ys[i];
          s[1] += w * K[i];
          s[2] += w;
          if (d2 < s[3]) s[3] = d2;
        }
    }
    for (const [key, [y, k, w, d2]] of sums) this.nodes.set(key, { y: y / w, k: k / w, d: Math.sqrt(d2) });
  }

  protected key(i: number, j: number): number {
    return (i + 50000) * 100000 + (j + 50000);
  }

  /** Grid point (i, j), if it is in reach. */
  protected node(i: number, j: number): Node | undefined {
    return this.nodes.get(this.key(i, j));
  }

  /** What the grid says at (x, z), or null out of its reach. */
  protected at(x: number, z: number): Node | null {
    const i = Math.floor(x / G);
    const j = Math.floor(z / G);
    const a = this.node(i, j);
    const b = this.node(i + 1, j);
    const c = this.node(i, j + 1);
    const e = this.node(i + 1, j + 1);
    if (!a || !b || !c || !e) return null;
    const tx = x / G - i;
    const tz = z / G - j;
    const mix = (f: (n: Node) => number) => lerp(lerp(f(a), f(b), tx), lerp(f(c), f(e), tx), tz);
    return { y: mix((n) => n.y), k: mix((n) => n.k), d: mix((n) => n.d) };
  }

  /** The land at (x, z), `h` without the valley. */
  lay(x: number, z: number, h: number): number {
    const n = this.at(x, z);
    if (!n || n.k <= 0.001) return h;
    const k = n.k * smoothstep(REACH - 12, REACH - 130, n.d);
    if (k <= 0) return h;
    const m = this.leeway(n.d, h < n.y);
    const own = m * Math.tanh((h - n.y) / m);
    return lerp(h, n.y + own + this.rise(x, z, n.d), k);
  }

  /** How far the land may leave the street's level `d` m from the road (m); `below`: downwards. */
  protected leeway(d: number, _below: boolean): number {
    return leeway(d);
  }

  /** How high the valley's side stands at (x, z), `d` m from the road. */
  private rise(x: number, z: number, d: number): number {
    if (!this.hills || d <= FRONT) return 0;
    const top = this.hills * (0.85 + 0.55 * fbm(x / 130, z / 130, this.seed + 4021, 3));
    // Easy steps for the rows behind, then the hill.
    return 0.09 * Math.min(d - FRONT, BACK - FRONT) + top * smoothstep(BACK - 8, 175, d);
  }

  /** How much (x, z) is on the valley's wooded sides (0..1). */
  wooded(x: number, z: number): number {
    if (!this.hills) return 0;
    const n = this.at(x, z);
    return n ? n.k * smoothstep(BACK - 6, BACK + 22, n.d) * smoothstep(REACH, REACH - 60, n.d) : 0;
  }
}

/** Side of a block of grid points, and what is kept for each: weighted level and share, the weight, the distance squared. */
const B = 32;
const F = 4;
/** How far along the road beyond its hills a valley looks at it (m). */
export const VALLEY_LOOK = 700;

/**
 * The valleys of an endless road: the same grid, told of the road bit by bit as it settles, in order, so it
 * comes out the same however it is reached. `K` of a sample is known from the seed alone (districts.ts
 * `valleyShare`): it rises and falls over a few hundred metres, so the hills do.
 */
export class RoadValley extends Valley {
  private blocks = new Map<number, Float64Array>();
  private lastKey = NaN;
  private last: Float64Array | undefined;

  constructor(hills: number, seed: number) {
    super({ xs: [], zs: [], ys: [] }, [], hills, seed);
  }

  /** (An endless road runs through steeper land than an onsen stage: it may not fall away where the hills belong.) */
  protected override leeway(d: number, below: boolean): number {
    const m = leeway(d);
    return below && d > BACK ? Math.min(m, 5.6 + 0.09 * (d - BACK)) : m;
  }

  private block(bi: number, bj: number): Float64Array | undefined {
    const key = this.key(bi, bj);
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.last = this.blocks.get(key);
    }
    return this.last;
  }

  protected override node(i: number, j: number): Node | undefined {
    const bi = Math.floor(i / B);
    const bj = Math.floor(j / B);
    const b = this.block(bi, bj);
    if (!b) return undefined;
    const o = ((j - bj * B) * B + (i - bi * B)) * F;
    const w = b[o + 2];
    return w > 0 ? { y: b[o] / w, k: b[o + 1] / w, d: Math.sqrt(b[o + 3]) } : undefined;
  }

  /** One more settled sample of the road (every `VALLEY_STEP`th), `k` of a valley. `moved`: the land round there has changed. */
  add(x: number, z: number, y: number, k: number, moved: (x: number, z: number) => void): void {
    const R = Math.ceil(REACH / G);
    const ci = Math.round(x / G);
    const cj = Math.round(z / G);
    for (let bj = Math.floor((cj - R) / B); bj <= Math.floor((cj + R) / B); bj++)
      for (let bi = Math.floor((ci - R) / B); bi <= Math.floor((ci + R) / B); bi++) {
        let b = this.block(bi, bj);
        if (!b) {
          b = new Float64Array(B * B * F);
          for (let o = 3; o < b.length; o += F) b[o] = Infinity;
          this.blocks.set(this.key(bi, bj), b);
          this.last = b;
        }
        for (let j = Math.max(cj - R, bj * B); j <= Math.min(cj + R, bj * B + B - 1); j++)
          for (let i = Math.max(ci - R, bi * B); i <= Math.min(ci + R, bi * B + B - 1); i++) {
            if ((i - ci) ** 2 + (j - cj) ** 2 > R * R) continue;
            const d2 = (i * G - x) ** 2 + (j * G - z) ** 2;
            const w = Math.exp(-d2 / (SIGMA * SIGMA)) + 1e-30;
            const o = ((j - bj * B) * B + (i - bi * B)) * F;
            const w0 = b[o + 2];
            const k0 = b[o + 1];
            const nearer = d2 < b[o + 3];
            b[o] += w * y;
            b[o + 1] += w * k;
            b[o + 2] += w;
            if (nearer) b[o + 3] = d2;
            // (A look at every fourth point each way is enough to tell the tiles.)
            if (!(i & 3) && !(j & 3) && (k > 0 || k0 > 0) && (nearer || w > 1e-3 * w0)) moved(i * G, j * G);
          }
      }
  }

  /** Forgets what lies further than `far` m from (x, z). */
  drop(x: number, z: number, far: number): void {
    for (const key of this.blocks.keys()) {
      const bi = Math.floor(key / 100000) - 50000;
      const bj = (key % 100000) - 50000;
      if (Math.hypot((bi + 0.5) * B * G - x, (bj + 0.5) * B * G - z) > far) this.blocks.delete(key);
    }
    this.lastKey = NaN;
  }

  /** How much of a valley (x, z) is (0..1), its hills' outer slopes fading (the depth of its snow). */
  share(x: number, z: number): number {
    const n = this.at(x, z);
    return n ? n.k * smoothstep(REACH - 12, REACH - 130, n.d) : 0;
  }
}
