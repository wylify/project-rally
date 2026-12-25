// The land cut open over sunken lanes, tunnels and basements of the works: exactly
// along their outline, not cell by cell. The heightfield itself stays whole there (a car
// down in a lane stands on the works' floor, stage.ts); only its picture has the hole.

import type { SiteArea } from './siteTypes';
import type { FineMesh } from './stonePaving';
import { nearest } from './worksGround';

/** Terrain cells (stage.ts). */
const CELL = 2.5;
type P2 = [number, number];

/** What is left of one terrain cell: convex pieces in shares (u, v) of it. */
export interface CutCell {
  pieces: P2[][];
}

/** The part of convex `p` where side(q) >= 0. */
function clip(p: readonly P2[], side: (q: P2) => number): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < p.length; i++) {
    const [a, b] = [p[i], p[(i + 1) % p.length]];
    const [s, t] = [side(a), side(b)];
    if (s >= 0) out.push(a);
    if ((s > 0 && t < 0) || (s < 0 && t > 0)) {
      const k = s / (s - t);
      out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
    }
  }
  return out;
}

const size = (p: readonly P2[]): number => Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0)) / 2;

/** Convex `p` without what lies in convex `hole` (its corners in the same frame), as convex pieces. */
export function without(p: readonly P2[], hole: readonly P2[]): P2[][] {
  const turn = Math.sign(hole.reduce((s, a, i) => s + a[0] * hole[(i + 1) % hole.length][1] - hole[(i + 1) % hole.length][0] * a[1], 0)) || 1;
  const out: P2[][] = [];
  let rest = p.slice();
  for (let i = 0; i < hole.length && rest.length > 2; i++) {
    const [a, b] = [hole[i], hole[(i + 1) % hole.length]];
    const inside = (q: P2) => ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) * turn;
    const off = clip(rest, (q) => -inside(q));
    if (off.length > 2 && size(off) > 1e-5) out.push(off);
    rest = clip(rest, inside);
  }
  return rest.length > 2 && size(rest) > 1e-5 ? out : [p.slice()];
}

/** All the holes of a stage's works. */
export class WorksCut {
  private readonly grid = new Map<number, SiteArea[]>();

  constructor(areas: readonly SiteArea[]) {
    for (const a of areas) {
      if ((a.level ?? 0) >= 0) continue;
      const xs = a.poly.map((q) => q[0]);
      const zs = a.poly.map((q) => q[1]);
      for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.floor(Math.max(...xs) / CELL); i++)
        for (let j = Math.floor(Math.min(...zs) / CELL); j <= Math.floor(Math.max(...zs) / CELL); j++) {
          const q = i * 65536 + j;
          const l = this.grid.get(q);
          if (l) l.push(a);
          else this.grid.set(q, [a]);
        }
    }
  }

  get none(): boolean {
    return !this.grid.size;
  }

  /** For whoever is at height `level` down in a lane and reaches into its wall at (x, z): the floor just beside that spot, NaN where there is none. */
  beside(x: number, z: number, level: number): number {
    let best = NaN;
    let d = 1.3;
    for (const i of [Math.floor((x - 1.3) / CELL), Math.floor((x + 1.3) / CELL)])
      for (const j of [Math.floor((z - 1.3) / CELL), Math.floor((z + 1.3) / CELL)])
        for (const a of this.grid.get(i * 65536 + j) ?? []) {
          const q = nearest(a.poly, x, z);
          const y = a.y + a.gx * (q.x - a.poly[0][0]) + a.gz * (q.z - a.poly[0][1]);
          if (q.d < d && y < level + 0.7) [best, d] = [y, q.d];
        }
    return best;
  }

  /** What is left of the cell with its corner at (i, j) cells from the world's middle; null: all of it. */
  cell(i: number, j: number): CutCell | null {
    // (The stage's grid may lie between whole cells: `at` below asks with its own corner.)
    return this.at(i * CELL, j * CELL);
  }

  at(x: number, z: number): CutCell | null {
    const near = new Set<SiteArea>();
    for (const i of [Math.floor(x / CELL), Math.floor(x / CELL) + 1]) for (const j of [Math.floor(z / CELL), Math.floor(z / CELL) + 1]) for (const a of this.grid.get(i * 65536 + j) ?? []) near.add(a);
    if (!near.size) return null;
    let pieces: P2[][] = [[[0, 0], [1, 0], [0, 1]], [[1, 0], [1, 1], [0, 1]]];
    const whole = pieces;
    for (const a of near) {
      const hole = a.poly.map(([px, pz]): P2 => [(px - x) / CELL, (pz - z) / CELL]);
      pieces = pieces.flatMap((p) => without(p, hole));
    }
    // (No slivers a finger wide between two holes that meet.)
    if (pieces !== whole) pieces = pieces.filter((p) => size(p) > 2e-3);
    const left = pieces.reduce((s, p) => s + size(p), 0);
    return left > 0.99999 ? null : { pieces: left < 1e-4 ? [] : pieces === whole ? whole : pieces };
  }
}

/** Draws what is left of a cell at (x, z): `at` gives its corner vertices in the grid's own arrays (-, +x, +z, both). */
export function addCut(out: FineMesh, c: CutCell, x: number, z: number, at: [number, number, number, number], g: { height: ArrayLike<number>; nor: ArrayLike<number>; col: ArrayLike<number>; mix: ArrayLike<number>; kind?: ArrayLike<number> | null }): void {
  const [A, B, C, D] = at;
  const mix = (arr: ArrayLike<number>, w: number, k: number, u: number, v: number): number => {
    const [a, b, e, d] = [arr[A * w + k], arr[B * w + k], arr[C * w + k], arr[D * w + k]];
    return u + v <= 1 ? a + (b - a) * u + (e - a) * v : d + (e - d) * (1 - u) + (b - d) * (1 - v);
  };
  for (const p of c.pieces) {
    const v0 = out.pos.length / 3;
    for (const [u, v] of p) {
      out.pos.push(x + u * CELL, mix(g.height, 1, 0, u, v), z + v * CELL);
      for (let k = 0; k < 3; k++) out.nor.push(mix(g.nor, 3, k, u, v));
      for (let k = 0; k < 3; k++) out.col.push(mix(g.col, 3, k, u, v));
      for (let k = 0; k < 2; k++) out.mix.push(mix(g.mix, 2, k, u, v));
      if (g.kind) for (let k = 0; k < 2; k++) out.kind.push(mix(g.kind, 2, k, u, v));
    }
    // (Seen from above, as the terrain's own triangles.)
    let turn = 0;
    p.forEach((a, i) => (turn += a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1]));
    for (let i = 1; i + 1 < p.length; i++) out.idx.push(v0, ...(turn > 0 ? [v0 + i + 1, v0 + i] : [v0 + i, v0 + i + 1]));
  }
}
