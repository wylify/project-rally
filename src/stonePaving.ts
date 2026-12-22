// What is paved beside a stone street, and the terrain drawn under it.
//
// The terrain mesh has a 2.5 m grid; pads, forecourts and pavements do not follow it, so a corner of it could
// rise through them as a wedge of grass. `PavedGround` finds, per triangle of the grid, how far it would rise
// through the paving over it, and lowers its corners by that much. Drawing only: nothing here moves the car.

import type { FabricIndex, FabricRoad } from './fabric';
import { creekWalkY, type StreamHost } from './nipponStream';
import { hasFront, frontY, setbackAt, toLocal } from './townKit';

const CELL = 2.5;
/** Points per cell side the paving is looked at. */
const N = 4;
/** How far the ground stays under the paving (m). */
const CLEAR = 0.07;
/** The pavement beside a stone street where no forecourt or creek walk meets it: its width, and its level over the road (m). */
export const PAVEMENT = 1.7;
export const PAVEMENT_UP = 0.06;

export interface PavedRoad extends FabricRoad {
  pavedAt?: (i: number) => boolean;
  fabricIndex: FabricIndex;
  creekHost?: StreamHost | null;
}

/** The road's level at (x, z), near sample i. */
export function roadLevel(road: PavedRoad, i: number, x: number, z: number): number {
  // (The grid's nearest sample is only near: the nearest of its neighbours.)
  const d2 = (k: number) => (x - road.xs[k]) ** 2 + (z - road.zs[k]) ** 2;
  for (let k = Math.max(0, i - 4), e = Math.min(road.xs.length - 1, i + 4); k <= e; k++) if (d2(k) < d2(i)) i = k;
  const along = (x - road.xs[i]) * road.dxs[i] + (z - road.zs[i]) * road.dzs[i];
  const j = Math.max(0, Math.min(road.xs.length - 1, i + (along >= 0 ? 1 : -1)));
  return road.ys[i] + (road.ys[j] - road.ys[i]) * Math.min(1, Math.abs(along));
}

/** Is sample i on a stone street, or within a few metres of its end? */
export function byStone(road: { pavedAt?: (i: number) => boolean }, i: number): boolean {
  const on = road.pavedAt;
  return !!on && (on(i) || on(Math.max(0, i - 6)) || on(i + 6));
}

/** The lowest paving drawn over (x, z) by the plots along a stone street and its pavement, or NaN. */
export function pavingAt(road: PavedRoad, x: number, z: number): number {
  const i = road.nearestIndex(x, z);
  if (i < 0 || !byStone(road, i)) return NaN;
  const out = road.distanceToRoad(x, z) - road.halfAt(i);
  if (out > 16) return NaN;
  let y = Infinity;
  for (const p of road.fabricIndex.frontsNear(x, z, 5)) {
    if (!hasFront(p)) continue;
    const { lx, lz } = toLocal(p, x, z);
    if (Math.abs(lz) <= p.d / 2) {
      if (Math.abs(lx) <= p.w / 2) y = Math.min(y, p.y);
      continue;
    }
    if (lz < 0 || Math.abs(lx) > p.w / 2 + 3 || lz > p.d / 2 + setbackAt(p, road, lx)) continue;
    // (Drawn in flat pieces: between their corners a little lower than its level here.)
    y = Math.min(y, frontY(p, road, x, z) - 0.1);
  }
  if (road.creekHost) {
    const w = creekWalkY(road.creekHost, x, z);
    if (!Number.isNaN(w) && out > 0.3) y = Math.min(y, w + 0.03);
  }
  if (out > 0 && out < PAVEMENT + 0.2) y = Math.min(y, roadLevel(road, i, x, z) + PAVEMENT_UP);
  return y === Infinity ? NaN : y;
}

export class PavedGround {
  private drops = new Map<number, [number, number]>();
  private tops = new Map<number, number>();

  /** `grid`: a grid point's height as drawn so far (NaN: none). */
  constructor(private road: PavedRoad, private grid: (x: number, z: number) => number) {}

  /** More has been laid: look again. */
  forget(): void {
    this.drops.clear();
    this.tops.clear();
  }

  private top(a: number, b: number): number {
    const key = (a + (1 << 22)) * 16777216 + (b + (1 << 22));
    let y = this.tops.get(key);
    if (y === undefined) this.tops.set(key, (y = pavingAt(this.road, (a * CELL) / N, (b * CELL) / N)));
    return y;
  }

  /** How far each of a cell's two triangles rises through the paving. */
  private cell(i: number, j: number): [number, number] {
    const key = (i + (1 << 20)) * 2097152 + (j + (1 << 20));
    let d = this.drops.get(key);
    if (d) return d;
    d = [0, 0];
    let any = false;
    let A = 0;
    let B = 0;
    let C = 0;
    let D = 0;
    for (let a = 0; a <= N; a++)
      for (let b = 0; b <= N; b++) {
        const y = this.top(i * N + a, j * N + b);
        if (Number.isNaN(y)) continue;
        if (!any) {
          any = true;
          A = this.grid(i * CELL, j * CELL);
          B = this.grid((i + 1) * CELL, j * CELL);
          C = this.grid(i * CELL, (j + 1) * CELL);
          D = this.grid((i + 1) * CELL, (j + 1) * CELL);
        }
        const u = a / N;
        const v = b / N;
        if (u + v <= 1) {
          const over = A + (B - A) * u + (C - A) * v - y + CLEAR;
          if (over > d[0]) d[0] = over;
        }
        if (u + v >= 1) {
          const over = D + (C - D) * (1 - u) + (B - D) * (1 - v) - y + CLEAR;
          if (over > d[1]) d[1] = over;
        }
      }
    this.drops.set(key, d);
    return d;
  }

  /** How far the grid point (x, z) is drawn lower. */
  drop(x: number, z: number): number {
    const i = Math.round(x / CELL);
    const j = Math.round(z / CELL);
    // (Its six triangles: the diagonals run from (i, j + 1) to (i + 1, j).)
    return Math.max(this.cell(i, j)[0], ...this.cell(i - 1, j), ...this.cell(i, j - 1), this.cell(i - 1, j - 1)[1]);
  }
}
