// The land of the Hong Kong stages: a waterfront avenue on level ground, the
// harbor beyond it, and a mountain that climbs from the city's back streets on
// past the highest road. Lies over the street level cityBlocks.ts works out.
// Also what the avenue needs beside the road for its trams (cityTram.ts).

import type { Biome } from './biomes';
import type { LaidRoute } from './cityRoute';
import type { SiteWish } from './cityStreets';
import { clamp, lerp, smoothstep } from './noise';

/** Asked for on a route: `CityRoute.hill`. */
export interface HillWish {
  /** The avenue along the water: from the first sample to this one (m). The harbor lies to its left. */
  avenue: number;
  /** From the avenue's middle to the quay (m). */
  shore: number;
  /** Tram tracks beside the road, on its right, from .. to (m). */
  tram: [number, number];
}

/** The water lies this far under the avenue, its bed further down. */
const QUAY = 2.4;
const BED = 12;
/** The far shore begins this far out (m). */
export const FAR_SHORE = 430;
const BIN = 20;
/** Step of the slope's own grid (m), and how steep the mountain falls under the high road. */
const SLOPE = 6;
const STEEP = 0.66;
const key = (x: number, z: number) => (Math.floor(x / 60) + 5000) * 10000 + Math.floor(z / 60) + 5000;

/** Across the avenue from the road's right edge out (m): the railing the car meets, the near track, the island between
 *  the tracks, the far one, its railing, and the house fronts. */
export const TRAM = { rail: 0.9, near: 2.6, island: [4, 5.8], far: 7.2, fence: 8.8, front: 12.2 } as const;
/** Metres over which the strip opens out at either end, and over which the railing comes to the road. */
const OPEN = 66;
const CLOSE = 34;

export class Hill {
  /** Height of the water. */
  readonly sea: number;
  /** The avenue's far end along z. */
  private end: number;
  /** Where the landmark stands (cityPeak.ts): at the water, off the avenue's middle bend. */
  readonly mark: [number, number];
  private z0: number;
  private aveX: Float32Array;
  private topX: Float32Array;
  /** How far the mountain is grown at each step along z (0 where no road climbs). */
  private grown: Float32Array;
  /** Where nothing but slope lies between the avenue and the highest road (0..1 along z). */
  private bare: Float32Array;
  /** The high road's samples by place: x, z, height, and how wide the shelf beside it is. */
  private high = new Map<number, [number, number, number, number][]>();
  private box: [number, number, number, number];
  private slope: Float32Array;
  /** The eye at the road's end: place, height, way it looks. */
  private eye: [number, number, number, number, number];

  constructor(
    laid: Pick<LaidRoute, 'xs' | 'zs' | 'rise'>,
    readonly wish: HillWish,
    readonly y: number,
    sites: SiteWish[] = [],
  ) {
    this.sea = y - QUAY;
    const e = laid.xs.length - 1;
    const [ex, ez] = [laid.xs[e] - laid.xs[e - 4], laid.zs[e] - laid.zs[e - 4]];
    this.eye = [laid.xs[e], laid.zs[e], y + laid.rise[e] + 2, ex / Math.hypot(ex, ez), ez / Math.hypot(ex, ez)];
    this.end = laid.zs[wish.avenue];
    const z0 = (this.z0 = Math.min(...laid.zs) - 400);
    const n = Math.ceil((Math.max(...laid.zs) + 400 - z0) / BIN) + 1;
    const ave = new Float32Array(n).fill(NaN);
    const top = new Float32Array(n).fill(NaN);
    for (let i = 0; i < laid.xs.length; i++) {
      const k = Math.round((laid.zs[i] - z0) / BIN);
      if (i < wish.avenue) ave[k] = Number.isNaN(ave[k]) ? laid.xs[i] : Math.max(ave[k], laid.xs[i]);
      if (laid.rise[i] > 24) top[k] = Number.isNaN(top[k]) ? laid.xs[i] : Math.min(top[k], laid.xs[i]);
    }
    const has = Float32Array.from(top, (v) => (Number.isNaN(v) ? 0 : 1));
    this.aveX = smooth(filled(ave), 4);
    this.topX = smooth(filled(top), 3);
    this.grown = smooth(has, 6);
    const z = laid.zs[Math.round(wish.avenue * 0.6)];
    this.mark = [this.shoreX(z) - 34, z];

    const free = new Float32Array(n).fill(0);
    for (let k = 0; k < n; k++) free[k] = has[k];
    for (let i = wish.avenue; i < laid.xs.length; i++) {
      const k = Math.round((laid.zs[i] - z0) / BIN);
      if (laid.rise[i] < 84) {
        for (let d = -5; d <= 5; d++) if (free[k + d] !== undefined) free[k + d] = 0;
        continue;
      }
      if (i % 3) continue;
      const c = key(laid.xs[i], laid.zs[i]);
      this.high.set(c, [...(this.high.get(c) ?? []), [laid.xs[i], laid.zs[i], laid.rise[i], sites.some((s) => s.kind === 'view' && Math.abs(s.at - i) < s.wide / 2 + 4) ? 6 : 12]]);
    }
    this.bare = smooth(free, 4);
    // The slope under the high road, once for every SLOPE metres.
    this.box = [Math.min(...laid.xs) - 260, Math.max(...laid.xs) + 260, Math.min(...laid.zs) - 260, Math.max(...laid.zs) + 260];
    const [w, d] = this.grid();
    this.slope = new Float32Array(w * d);
    for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) this.slope[j * w + i] = this.drop(this.box[0] + i * SLOPE, this.box[2] + j * SLOPE);
  }

  private grid(): [number, number] {
    return [Math.ceil((this.box[1] - this.box[0]) / SLOPE) + 2, Math.ceil((this.box[3] - this.box[2]) / SLOPE) + 2];
  }

  /** How high over the avenue the ground lies below the high road: a shelf beside it, then steeply down to the city's back streets. */
  private drop(x: number, z: number): number {
    const inland = Math.max(0, this.read(this.aveX, z) - x - 30);
    const floor = inland * 0.08;
    if (this.read(this.bare, z) < 0.01 || !inland) return floor;
    let most = floor;
    for (let a = -5; a <= 5; a++)
      for (let b = -5; b <= 5; b++)
        for (const [px, pz, r, shelf] of this.high.get(key(x + a * 60, z + b * 60)) ?? []) most = Math.max(most, r - STEEP * Math.max(0, Math.hypot(px - x, pz - z) - shelf));
    return most;
  }

  /** How high a house may reach there so that the harbor shows from the road's end (over a widening bay in the city). */
  cap(x: number, z: number): number {
    const [ex, ez, ey, dx, dz] = this.eye;
    const o = (x - ex) * dx + (z - ez) * dz;
    const u = Math.abs((x - ex) * dz - (z - ez) * dx);
    if (o < 0) return Infinity;
    const far = this.shoreX(ez) - ex + 70;
    return ey - (ey - this.sea) * (o / far) + 1.6 * Math.max(0, u - 20 - o * 0.42);
  }

  private read(l: Float32Array, z: number): number {
    const u = clamp((z - this.z0) / BIN, 0, l.length - 1.001);
    const k = Math.floor(u);
    return lerp(l[k], l[k + 1], u - k);
  }

  /** The quay's line. */
  shoreX(z: number): number {
    return this.read(this.aveX, z) + this.wish.shore + Math.sin(z / 170) * 6;
  }
  /** Metres out from the quay over the water (negative: on land). */
  out(x: number, z: number): number {
    return x - this.shoreX(z);
  }

  /** The city's own street level there, with the harbor cut out and the mountain set on. */
  over(base: number, x: number, z: number): number {
    const s = this.out(x, z);
    if (s > 3) return this.y - BED;
    // Level from the avenue to the water.
    const a = x - this.read(this.aveX, z);
    let h = lerp(base, this.y, smoothstep(12, 60, a));
    // ...and for the first blocks behind it, so that trams can turn into them.
    if (a < 0) h = lerp(h, this.y, (1 - smoothstep(62, 140, -a)) * (1 - smoothstep(this.end - 110, this.end - 35, z)));
    if (s > 0) return lerp(this.y, this.y - BED, s / 3);
    const open = this.read(this.bare, z) * smoothstep(40, 130, -a) * smoothstep(-10, 4, x - this.read(this.topX, z));
    if (open > 0) {
      const [w, d] = this.grid();
      const u = clamp((x - this.box[0]) / SLOPE, 0, w - 1.001);
      const v = clamp((z - this.box[2]) / SLOPE, 0, d - 1.001);
      const g = Math.floor(v) * w + Math.floor(u);
      const f = u - Math.floor(u);
      const S = this.slope;
      h = lerp(h, this.y + lerp(lerp(S[g], S[g + 1], f), lerp(S[g + w], S[g + w + 1], f), v - Math.floor(v)), open);
    }
    const e = this.read(this.topX, z) - x - 12;
    // Steep at once above the highest road, then rounding off.
    if (e > 0) h += this.read(this.grown, z) * 110 * (1 - Math.exp((-e * 0.5) / 110));
    return h;
  }

  /** Is it forest there (0..1)? Down in the city not, up the mountain and far around it is. */
  wooded(x: number, z: number, at: number, share: number): number {
    if (this.out(x, z) > 0) return this.out(x, z) > FAR_SHORE ? 0.7 : 0;
    return Math.max(1 - share, smoothstep(12, 34, at - this.y));
  }

  /** The land past the city: `h` what it would be. */
  beyond(h: number, x: number, z: number): number {
    const s = this.out(x, z);
    if (s < 0) return h;
    const hills = 70 + 60 * Math.sin(z / 310 + 1) + 38 * Math.sin(z / 137) + 20 * Math.sin(x / 90);
    return this.y - BED + smoothstep(FAR_SHORE + 60, FAR_SHORE + 560, s) * (BED + Math.max(20, hills));
  }
}

/** The air over the harbor: one sees across it, and by night the city glows in the haze. `b` is a stage's own copy. */
export function hillAir(b: Biome): void {
  // (Mist closes in as anywhere. Rain does too, but by night the city still glows through it.)
  if (b.fogFar < 420) {
    if (!b.night || !b.precip) return;
    b.fogFar *= 1.8;
    b.fog = blend(b.fog, 0x4a3550, 0.6);
    b.skyHorizon = blend(b.skyHorizon, 0x4a3550, 0.6);
    return;
  }
  b.fogNear *= 1.5;
  b.fogFar *= b.night ? 2.5 : 1.5;
  const [glow, k] = b.night ? [0x3a2c46, 1] : b.evening ? [0xb07878, b.evening * 0.4] : [0, 0];
  b.fog = blend(b.fog, glow, 0.5 * k);
  b.skyHorizon = blend(b.skyHorizon, glow, 0.75 * k);
}
const blend = (a: number, b: number, k: number): number => [16, 8, 0].reduce((s, d) => s | (Math.round(lerp((a >> d) & 255, (b >> d) & 255, k)) << d), 0);

/** How far the tram strip is open at sample i (0..1), and how near the railing has come. */
export function tramShare(w: HillWish, i: number): { open: number; rail: number } {
  const [a, b] = w.tram;
  const d = Math.min(i - a, b - i);
  return { open: clamp(d / OPEN, 0, 1), rail: smoothstep(0, CLOSE, d) };
}

function filled(l: Float32Array): Float32Array {
  const known = [...l.keys()].filter((k) => !Number.isNaN(l[k]));
  return l.map((v, k) => {
    if (!Number.isNaN(v)) return v;
    const b = known.find((q) => q > k);
    const a = known.filter((q) => q < k).pop();
    if (a === undefined) return b === undefined ? 0 : l[b];
    if (b === undefined) return l[a];
    return lerp(l[a], l[b], (k - a) / (b - a));
  });
}
function smooth(l: Float32Array, r: number): Float32Array {
  let q = l;
  for (let pass = 0; pass < 2; pass++) {
    const p = q;
    q = p.map((_, k) => {
      let s = 0;
      for (let d = -r; d <= r; d++) s += p[clamp(k + d, 0, p.length - 1)];
      return s / (r * 2 + 1);
    });
  }
  return q;
}
