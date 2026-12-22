// The road through the old quarters' stone streets (nipponStream.ts `pavedAt`):
// level across, smooth along, unbroken, and of a width that changes slowly
// between about 3 and 7.5 m. Both kinds of road (stage.ts, endless.ts) shape
// their paved runs here. Pure functions of the road's line, the seed and where
// the paving lies; no random draws. Nothing here runs on a road without paving.

import { clamp, fbm, lerp, smoothstep } from './noise';
import { boxBlur } from './relief';

export interface StoneLine {
  dxs: ArrayLike<number>;
  dzs: ArrayLike<number>;
}

/** How far before and after the paving the road eases into its street shape (m). */
export const STONE_EASE = 30;
/** Full width of a stone street, at its narrowest and widest (m). */
export const STONE_WIDTH: readonly [number, number] = [3, 7.5];
/** A street steeper than this is made to climb more slowly. */
export const STONE_GRADE = 0.09;

const WIDE_TURN = 3.2;
const WIDE_HAIRPIN = 3.65;
const WIDE_SQUARE = 3.1;
const PINCH = 1.52;
/** One pinch and one small square at most in every so many metres. */
const PINCH_EVERY = 170;
const SQUARE_EVERY = 210;

/** How much of a street samples [a, b) are: 1 on the paving, easing to 0 over `ease` m off it. */
export function stoneWeights(paved: (i: number) => boolean, a: number, b: number, ease = STONE_EASE): Float32Array | null {
  const n = b - a;
  const near = new Float32Array(n).fill(1e9);
  let any = false;
  let last = -1e9;
  for (let i = a - ease - 1; i < b; i++) {
    if (paved(i)) {
      last = i;
      any = true;
    }
    if (i >= a) near[i - a] = i - last;
  }
  last = 1e9;
  for (let i = b + ease + 1; i >= a; i--) {
    if (paved(i)) {
      last = i;
      any = true;
    }
    if (i < b) near[i - a] = Math.min(near[i - a], last - i);
  }
  if (!any) return null;
  return near.map((d) => 1 - smoothstep(0, ease, d));
}

const h32 = (n: number): number => {
  let x = Math.imul(n ^ 0x2c1b3c6d, 0x9e3779b1);
  x ^= x >>> 15;
  x = Math.imul(x, 0x85ebca6b);
  return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
};

/** The road's turn (radians, signed) over [i - h, i + h]. */
function turnOf(r: StoneLine, i: number, h: number): number {
  const n = r.dxs.length;
  const a = clamp(i - h, 0, n - 1);
  const b = clamp(i + h, 0, n - 1);
  let sum = 0;
  for (let k = a; k < b; k += 2) {
    const e = Math.min(b, k + 2);
    sum += Math.atan2(r.dzs[k] * r.dxs[e] - r.dxs[k] * r.dzs[e], r.dxs[k] * r.dxs[e] + r.dzs[k] * r.dzs[e]);
  }
  return sum;
}

export interface StoneWidths {
  /** Half width per sample of [a, b), as if all of it were street. */
  half: Float32Array;
  /** Samples of the pinches in it (their middles). */
  pinches: number[];
}

/**
 * Half widths over [a, b): slow changes, wide round square turns (their side streets open there),
 * hairpins, small squares and `wide` places (bridges), and now and then a short pinch near 3 m on a
 * straight, in the slow part after a square turn, with clear sight. `keep(i)`: no pinch near here (gates,
 * bridges, rails). Reads the line up to 260 m either side.
 */
export function stoneWidths(r: StoneLine, a: number, b: number, seed: number, paved: (i: number) => boolean, keep: (i: number) => boolean, wide: (i: number) => number = () => 0): StoneWidths {
  const R = 40;
  const lo = a - R;
  const n = b - a + 2 * R;
  const len = r.dxs.length;
  // (The turn at every fourth sample is enough.)
  const T = new Map<number, number>();
  const turn = (i: number): number => {
    const k = Math.round(i / 4) * 4;
    let v = T.get(k);
    if (v === undefined) T.set(k, (v = Math.abs(turnOf(r, k, 12))));
    return v;
  };
  const pinchAt = (cell: number): number => {
    const c0 = cell * PINCH_EVERY;
    if (h32(cell * 31 + seed) > 0.9) return -1;
    let best = -1;
    let score = Infinity;
    for (let i = c0 + 10; i < c0 + PINCH_EVERY - 30; i += 4) {
      if (i < 60 || i > len - 140 || keep(i)) continue;
      let ok = true;
      for (let k = i - 40; ok && k <= i + 40; k += 10) ok = paved(k);
      for (let k = i - 28; ok && k <= i + 44; k += 4) ok = turn(k) < 0.16;
      if (!ok || Math.abs(turnOf(r, i + 8, 40)) > 0.3) continue;
      // The next bend: a slow one is braked for well before; a fast one must not follow.
      for (let k = i + 44; k <= i + 84; k += 4) {
        const t = turn(k);
        if (t < 0.22) continue;
        let most = t;
        for (let q = k; q < k + 24; q += 4) most = Math.max(most, turn(q));
        ok = most > 0.9;
        break;
      }
      if (!ok) continue;
      // The slow turn behind it, that the car is still picking up speed from.
      let back = -1;
      for (let k = i - 28; k >= i - 220; k -= 4) if (turn(k) > 0.5) {
        back = i - k;
        break;
      }
      if (back < 0) continue;
      if (back < score) {
        score = back;
        best = i;
      }
    }
    return best;
  };
  const pinches: number[] = [];
  for (let c = Math.floor((lo - 40) / PINCH_EVERY); c <= Math.floor((b + R + 40) / PINCH_EVERY); c++) {
    const p = c < 0 ? -1 : pinchAt(c);
    if (p >= 0) pinches.push(p);
  }
  const raw = new Array<number>(n);
  for (let k = 0; k < n; k++) {
    const i = lo + k;
    let w = clamp(2.38 + 0.75 * fbm(i / 85, 2.7, seed + 67, 2), 1.95, 2.85);
    let t = 0;
    for (let d = -12; d <= 12; d += 4) t = Math.max(t, turn(i + d));
    w = lerp(w, Math.max(w, WIDE_TURN), smoothstep(0.55, 1.15, t));
    if (t > 1) w = lerp(w, WIDE_HAIRPIN, smoothstep(1.9, 2.5, Math.abs(turnOf(r, i, 24))));
    // A small square, now and then.
    const cell = Math.floor(i / SQUARE_EVERY);
    if (h32(cell * 17 + seed + 5) < 0.55) {
      const c = (cell + 0.25 + 0.5 * h32(cell * 13 + seed)) * SQUARE_EVERY;
      w = lerp(w, Math.max(w, WIDE_SQUARE), smoothstep(22, 9, Math.abs(i - c)));
    }
    w = Math.max(w, wide(i));
    for (const p of pinches) w = lerp(w, PINCH, smoothstep(26, 9, Math.abs(i - p)));
    raw[k] = w;
  }
  const soft = boxBlur(boxBlur(raw, 5), 5);
  const half = new Float32Array(b - a);
  for (let i = 0; i < b - a; i++) half[i] = clamp(soft[i + R], STONE_WIDTH[0] / 2, STONE_WIDTH[1] / 2);
  return { half, pinches: pinches.filter((p) => p >= a && p < b) };
}

/**
 * Smooths the profile `ys` (sample k of it has street weight `K[k]`) through its streets: an even climb of
 * `STONE_GRADE` at most, no crests, dips or kinks. Outside, it makes up the height within its own steepness.
 */
export function levelStone(ys: number[], K: ArrayLike<number>): number[] {
  const n = ys.length;
  const g = new Float32Array(n);
  for (let i = 1; i < n; i++) g[i] = lerp(Math.max(0.14, Math.abs(ys[i] - ys[i - 1]) + 0.002), STONE_GRADE, K[i]);
  const f = ys.slice();
  const e = ys.slice();
  for (let i = 1; i < n; i++) f[i] = clamp(f[i], f[i - 1] - g[i], f[i - 1] + g[i]);
  for (let i = n - 2; i >= 0; i--) e[i] = clamp(e[i], e[i + 1] - g[i + 1], e[i + 1] + g[i + 1]);
  const held = ys.map((_, i) => (f[i] + e[i]) / 2);
  const smooth = boxBlur(boxBlur(held, 32), 32);
  return held.map((y, i) => lerp(y, smooth[i], K[i]));
}

// ------------------------------------------------------------------ the ground under it

export interface StoneRoad extends StoneLine {
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
  ys: ArrayLike<number>;
  halfAt(i: number): number;
}

/** The ground grid's points this far beyond the road's edge can still be a corner of a triangle under it. */
const GRID_REACH = 3.6;

/** How far under the street its own grid points are drawn (m). */
const SINK = 0.25;

const at = { y: 0, out: 0 };
/** The road under (x, z) near sample i0: its height there, and how far beyond its edge the point lies. */
function under(r: StoneRoad, i0: number, x: number, z: number): typeof at {
  const n = r.xs.length;
  let i = i0;
  let best = Infinity;
  for (let k = Math.max(0, i0 - 5); k <= Math.min(n - 1, i0 + 5); k++) {
    const d = (x - r.xs[k]) ** 2 + (z - r.zs[k]) ** 2;
    if (d < best) {
      best = d;
      i = k;
    }
  }
  const ex = x - r.xs[i];
  const ez = z - r.zs[i];
  const along = ex * r.dxs[i] + ez * r.dzs[i];
  const j = clamp(i + (along >= 0 ? 1 : -1), 0, n - 1);
  at.y = lerp(r.ys[i], r.ys[j], Math.min(1, Math.abs(along)));
  at.out = Math.abs(ex * r.dzs[i] - ez * r.dxs[i]) - lerp(r.halfAt(i), r.halfAt(j), Math.min(1, Math.abs(along)));
  return at;
}

/**
 * The ground at (x, z), `h` on the 2.5 m grid, near a stone street's sample i (weight k): on the street itself the
 * road's own level, whatever the grid does beside it (forecourts and walks there stand a step higher).
 */
export function stoneGround(r: StoneRoad, i: number, k: number, x: number, z: number, h: number): number {
  const q = under(r, i, x, z);
  if (q.out > 0.5) return h;
  return lerp(h, q.y, k * (1 - smoothstep(0.1, 0.5, q.out)));
}

/**
 * The drawn terrain's height at a grid point there, so that no triangle rises through the street: well under it on
 * the road (its stone covers that), and beside it no higher than leaves the triangle's edge below the road's.
 */
export function stoneMeshY(r: StoneRoad, i: number, k: number, x: number, z: number, y: number): number {
  const q = under(r, i, x, z);
  if (q.out > GRID_REACH) return y;
  const most = q.out <= 0 ? -SINK : (SINK * q.out) / Math.max(0.05, GRID_REACH - q.out) - 0.03;
  return lerp(y, Math.min(y, q.y + most), k);
}
