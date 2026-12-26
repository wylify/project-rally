// A road on two levels: the elevated part of a stage, and the solid walls
// along a road that must not be left (docs/megacity-handover/c0-c1.md).
//
// The stage's ground knows one height and one nearest road sample per spot.
// The raised samples (from the foot of the ramp up to the foot of the ramp
// down) therefore live in a layer of their own: they are not stamped into the
// ground, and this file answers for them. Which layer a question is about is
// told by `stage.level`, the height of whoever asks (NaN: the ground).
//
// The walls are not obstacles but a limit to how far off the centre line the
// body may reach, known for every sample and side: no posts to catch on, no
// joints to slip through and no top to climb over.

import type * as THREE from 'three';
import type { Shape } from './cityShape';
import type { Screen } from './citySight';
import { clamp, lerp } from './noise';

/** Width of the driving surface beyond the lane edge up to the parapet's face (m). */
export const PARAPET_IN = 0.35;
/** The deck's height answers this far beyond the lane edge (under the parapet too). */
const PAD = 1.5;
/** Whoever is this far under the deck is on the ground below it. */
export const UNDER = 3.5;
const CELL = 2.5;
/** Limits beyond this are no walls at all. */
const OPEN_FROM = 1000;
/** The deck's own grid reaches this far from its centre line. */
const REACH = 45;

export interface Centreline {
  xs: ArrayLike<number>;
  ys: ArrayLike<number>;
  zs: ArrayLike<number>;
  dxs: ArrayLike<number>;
  dzs: ArrayLike<number>;
  hw: ArrayLike<number>;
  bank: ArrayLike<number>;
}

/** What a road up off the ground answers: one raised stretch (`Elevated`) or several (`Decks`). */
export interface DeckLayer {
  /** The raised stretches, in order along the road. */
  readonly parts: readonly Elevated[];
  /** What `at` or `nearer` found last. */
  readonly hit: { i: number; d: number; perp: number; y: number; out: number };
  on(i: number): boolean;
  heightAt(x: number, z: number, pad?: number): number;
  nearer(x: number, z: number, level: number, gd: number, groundY: number): boolean;
}

export class Elevated implements DeckLayer {
  readonly parts: readonly Elevated[] = [this];
  private ox = Infinity;
  private oz = Infinity;
  private nx = 0;
  private nz = 0;
  private grid: Int32Array;
  /** What `at` found last: nearest sample, distance, offset across (+ as `bank`), height. */
  readonly hit = { i: -1, d: 1e9, perp: 0, y: 0, out: 0 };

  constructor(
    private line: Centreline,
    /** Foot of the ramp up, and of the ramp down. */
    readonly a: number,
    readonly b: number,
    readonly upTo: number,
    readonly downFrom: number,
    /** Leaves the finding to its parts (highway.ts). */
    whole = false,
  ) {
    this.grid = new Int32Array(0);
    if (whole) return;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (let i = a; i <= b; i++) {
      this.ox = Math.min(this.ox, line.xs[i]);
      this.oz = Math.min(this.oz, line.zs[i]);
      x1 = Math.max(x1, line.xs[i]);
      z1 = Math.max(z1, line.zs[i]);
    }
    this.ox -= REACH;
    this.oz -= REACH;
    this.nx = Math.ceil((x1 + REACH - this.ox) / CELL) + 1;
    this.nz = Math.ceil((z1 + REACH - this.oz) / CELL) + 1;
    this.grid = new Int32Array(this.nx * this.nz).fill(-1);
    const best = new Float32Array(this.grid.length).fill(REACH * REACH);
    const R = Math.ceil(REACH / CELL);
    for (let i = a; i <= b; i++) {
      const ci = Math.round((line.xs[i] - this.ox) / CELL);
      const cj = Math.round((line.zs[i] - this.oz) / CELL);
      for (let j = Math.max(0, cj - R); j <= Math.min(this.nz - 1, cj + R); j++)
        for (let k = Math.max(0, ci - R); k <= Math.min(this.nx - 1, ci + R); k++) {
          const d = (this.ox + k * CELL - line.xs[i]) ** 2 + (this.oz + j * CELL - line.zs[i]) ** 2;
          const g = j * this.nx + k;
          if (d < best[g]) {
            best[g] = d;
            this.grid[g] = i;
          }
        }
    }
  }

  /** Is sample i carried by the structure (its feet belong to the street)? */
  on(i: number): boolean {
    return i > this.a && i < this.b;
  }

  /** Fills `hit` for the deck (or ramp) at or beside (x, z); false when it is far away. */
  at(x: number, z: number): boolean {
    const gi = Math.round((x - this.ox) / CELL);
    const gj = Math.round((z - this.oz) / CELL);
    if (!(gi >= 0 && gj >= 0 && gi < this.nx && gj < this.nz)) return false;
    let i = this.grid[gj * this.nx + gi];
    if (i < 0) return false;
    const r = this.line;
    // The grid's sample is right to a metre or two: walk to the nearest.
    let d = (r.xs[i] - x) ** 2 + (r.zs[i] - z) ** 2;
    for (const s of [1, -1]) {
      while (i + s >= this.a && i + s <= this.b) {
        const e = (r.xs[i + s] - x) ** 2 + (r.zs[i + s] - z) ** 2;
        if (e >= d) break;
        d = e;
        i += s;
      }
    }
    // Between two samples: the share of the way is the same along every line
    // across the road, so the surface has no seams in a curve.
    const along = (k: number) => (x - r.xs[k]) * r.dxs[k] + (z - r.zs[k]) * r.dzs[k];
    const own = along(i);
    const j = clamp(i + (own >= 0 ? 1 : -1), this.a, this.b);
    let t = 0;
    const h = this.hit;
    h.out = 0;
    if (j !== i) {
      const other = along(j);
      t = clamp(own / (own - other || 1), 0, 1);
    } else h.out = Math.abs(own);
    const side = (k: number) => (x - r.xs[k]) * r.dzs[k] - (z - r.zs[k]) * r.dxs[k];
    h.i = i;
    h.perp = lerp(side(i), side(j), t);
    h.d = Math.hypot(h.perp, h.out);
    h.y = lerp(r.ys[i], r.ys[j], t) + lerp(r.bank[i], r.bank[j], t) * h.perp;
    return true;
  }

  // ---- for the city's planner; an expressway of both directions knows more (highway.ts `HighwayDeck`).
  /** Is the ground beside sample i out of sight of the road, behind solid barriers on both sides? */
  hidden(_i: number): boolean {
    return false;
  }
  /** Is all of the road that comes near (x, z) hidden: is there no need for a street or a house there? */
  screened(_x: number, _z: number): boolean {
    return false;
  }
  /** How near anything raised comes to a rectangle (from its outer face), and the lowest it is over the street
   *  within `clear` m of it; null: only this stretch's own samples count. */
  over(_x: number, _z: number, _hx: number, _hz: number, _clear: number): { gap: number; low: number } | null {
    return null;
  }
  /** Its ground on the map, where it is more than the driven road's own strip (null). */
  footprint(_pad: number): Shape[] | null {
    return null;
  }
  /** Walls up on it that hide the city from whoever drives there. */
  screens(_high: number): Screen[] {
    return [];
  }
  /** Does whoever draws it set its legs there as well? */
  ownLegs(_i: number): boolean {
    return false;
  }
  /** Height of a roof over the road at (x, z), for whoever is at `level`. */
  ceilingAt(_x: number, _z: number, _level: number): number {
    return Infinity;
  }

  /** Height of the deck's surface at (x, z), or NaN beside it. */
  heightAt(x: number, z: number, pad = PAD): number {
    if (!this.at(x, z)) return NaN;
    const h = this.hit;
    return h.out > 0.01 || Math.abs(h.perp) > this.line.hw[h.i] + pad ? NaN : h.y;
  }

  /** Of the deck and the ground's nearest road sample (`gi`, `gd` away), which one a question
   *  asked at height `level` is about. True: the deck (see `hit`). */
  nearer(x: number, z: number, level: number, gd: number, groundY: number): boolean {
    if (!this.at(x, z)) return false;
    const h = this.hit;
    if (!Number.isFinite(level)) return h.d < gd;
    return h.d + 3 * Math.abs(level - h.y) < gd + 3 * Math.abs(level - groundY);
  }
}

/** Several raised stretches of one road, each its own `Elevated`. */
export class Decks implements DeckLayer {
  private last: Elevated;

  constructor(readonly parts: readonly Elevated[]) {
    this.last = parts[0];
  }

  get hit(): Elevated['hit'] {
    return this.last.hit;
  }

  on(i: number): boolean {
    for (const p of this.parts) if (p.on(i)) return true;
    return false;
  }

  /** The highest of them over (x, z), or NaN. */
  heightAt(x: number, z: number, pad?: number): number {
    let y = NaN;
    for (const p of this.parts) {
      const h = p.heightAt(x, z, pad);
      if (!Number.isNaN(h) && !(h <= y)) y = h;
    }
    return y;
  }

  nearer(x: number, z: number, level: number, gd: number, groundY: number): boolean {
    let best: Elevated | null = null;
    let cost = Number.isFinite(level) ? gd + 3 * Math.abs(level - groundY) : gd;
    for (const p of this.parts) {
      if (!p.at(x, z)) continue;
      const c = Number.isFinite(level) ? p.hit.d + 3 * Math.abs(level - p.hit.y) : p.hit.d;
      if (c >= cost) continue;
      cost = c;
      best = p;
    }
    if (best) this.last = best;
    return !!best;
  }
}

const TMP = { i: 0, q: 0, nx: 0, nz: 0, left: 0, right: 0 };

/** The solid sides of a road: how far from its centre line anything may reach, per sample. */
export class RoadWalls {
  constructor(
    private road: Pick<Centreline, 'xs' | 'zs' | 'dxs' | 'dzs'>,
    /** Metres from the centre line to the wall's face, on side -1 (left) and +1 (right, see `sideOf`). */
    public left: Float32Array,
    public right: Float32Array,
    /** The road is closed off across at these samples. */
    readonly from: number,
    readonly to: number,
  ) {}

  /** How far the camera at least stays from the walls, by sample: more where awnings,
   *  balconies and signs stand out over them (cityKit.ts). */
  clear: Float32Array | null = null;
  /** Only some stretches have sides, there only to keep the camera clear of what stands beside the way, and a car can get outside them (sites.ts). */
  sites = false;
  /** The sides as the camera has them, left and right, where they differ (sites.ts). */
  view: [Float32Array, Float32Array] | null = null;

  /** No solid sides at sample i (between the sites of an industrial stage). */
  open(i: number): boolean {
    return this.left[i] > OPEN_FROM;
  }

  /** The sample nearest (x, z), walking from sample `i` (never onto another stretch passing over or under). */
  track(i: number, x: number, z: number): number {
    const r = this.road;
    const n = r.xs.length;
    i = clamp(i, 0, n - 1);
    let d = (r.xs[i] - x) ** 2 + (r.zs[i] - z) ** 2;
    for (const s of [1, -1]) {
      while (i + s >= 0 && i + s < n) {
        const e = (r.xs[i + s] - x) ** 2 + (r.zs[i + s] - z) ** 2;
        if (e >= d) break;
        d = e;
        i += s;
      }
    }
    return i;
  }

  /** Where (x, z) is across the road near sample `i`: offset `q` (+ toward side +1), the unit
   *  vector that way, and the walls' distance either side. The result is reused. */
  across(i: number, x: number, z: number): typeof TMP {
    const r = this.road;
    i = this.track(i, x, z);
    const along = (x - r.xs[i]) * r.dxs[i] + (z - r.zs[i]) * r.dzs[i];
    const j = clamp(i + (along >= 0 ? 1 : -1), 0, r.xs.length - 1);
    const t = clamp(Math.abs(along), 0, 1);
    let nx = -lerp(r.dzs[i], r.dzs[j], t);
    let nz = lerp(r.dxs[i], r.dxs[j], t);
    const l = Math.hypot(nx, nz) || 1;
    nx /= l;
    nz /= l;
    TMP.i = i;
    TMP.nx = nx;
    TMP.nz = nz;
    TMP.q = (x - lerp(r.xs[i], r.xs[j], t)) * nx + (z - lerp(r.zs[i], r.zs[j], t)) * nz;
    TMP.left = lerp(this.left[i], this.left[j], t);
    TMP.right = lerp(this.right[i], this.right[j], t);
    return TMP;
  }

  /** As `across`, with the sides the camera has. */
  seen(i: number, x: number, z: number): typeof TMP {
    const w = this.across(i, x, z);
    if (this.view) [w.left, w.right] = [this.view[0][w.i], this.view[1][w.i]];
    return w;
  }

  /** Metres past sample `to`'s closure (+) or before `from`'s (-), else 0. */
  past(x: number, z: number, i: number): { over: number; dx: number; dz: number } | null {
    const r = this.road;
    for (const [k, s] of [[this.from, -1], [this.to, 1]] as const) {
      if (Math.abs(i - k) > 12) continue;
      const over = ((x - r.xs[k]) * r.dxs[k] + (z - r.zs[k]) * r.dzs[k]) * s;
      if (over > 0) return { over, dx: -r.dxs[k] * s, dz: -r.dzs[k] * s };
    }
    return null;
  }

  /** Brings a point (the camera) back inside the walls, `gap` m from them. */
  keep(p: THREE.Vector3 | { x: number; z: number }, near: number, gap: number): void {
    const w = this.seen(near, p.x, p.z);
    if (this.sites && (w.q > w.right + 2.5 || -w.q > w.left + 2.5)) return;
    if (this.clear) gap = Math.min(Math.max(gap, this.clear[w.i]), Math.min(w.left, w.right) * 0.5);
    const off = clamp(w.q, -(w.left - gap), w.right - gap) - w.q;
    p.x += w.nx * off;
    p.z += w.nz * off;
  }
}
