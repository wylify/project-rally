// What is paved beside a stone street, and the terrain drawn under it.
//
// The terrain mesh has a 2.5 m grid; pads, forecourts and pavements do not follow it, so a corner of it could
// rise through them as a wedge of grass. `FineGround` draws the cells there finer, and lowers each small triangle
// as far as it would rise through what lies over it. Drawing only: nothing here moves the car.

import type { FabricIndex, FabricRoad, Plot } from './fabric';
import { alley, backLane, drapeQuad, paved } from './lanePieces';
import { capPieces, creekNear, creekRuns, creekWalkY, walkPieces, type StreamHost } from './nipponStream';
import { hasFront, frontY, setbackAt, toLocal } from './townKit';
import { forecourtColumns, forecourtPieces, raiseFront, reach } from './townFront';
import { onNose } from './creekNose';
import { type Joint, jointColumns, jointsOf } from './townJoints';

const CELL = 2.5;
/** How far the ground stays under the paving (m). */
const CLEAR = 0.07;
/** How far past the paving's edges the ground is kept under it (m): `FineGround` looks at points only. */
const EDGE = 0.3;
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

/** The lowest paving drawn over (x, z) by the plots along a stone street and its pavement, or NaN.
 *  `fronts`: with the plots' forecourts (`FineGround` has their very pieces).
 *  `plots`: those that may be near, if known. */
export function pavingAt(road: PavedRoad, x: number, z: number, fronts = true, plots?: Plot[]): number {
  const i = road.nearestIndex(x, z);
  if (i < 0 || !byStone(road, i)) return NaN;
  const out = road.distanceToRoad(x, z) - road.halfAt(i);
  if (out > 16) return NaN;
  let y = Infinity;
  for (const p of plots ?? road.fabricIndex.plotsNear(x, z, 5)) {
    if (!hasFront(p)) continue;
    const { lx, lz } = toLocal(p, x, z);
    if (Math.abs(lz) <= p.d / 2 + EDGE && Math.abs(lx) <= p.w / 2 + EDGE) {
      // (Where a hillside stands against the back of a house it stays: cut down to the floor it leaves a trench behind.)
      const inside = lz > 0.35 - p.d / 2 && Math.abs(lx) < p.w / 2 - 0.35;
      if (inside || p.kind !== 'building' || lz > p.d / 2 - 1.5 || road.heightAt(x, z) < p.y + 0.6) y = Math.min(y, p.y);
      if (lz <= p.d / 2 - EDGE) continue;
    }
    if (!fronts || lz < p.d / 2 - EDGE || Math.abs(lx) > p.w / 2 + 3 || lz > p.d / 2 + setbackAt(p, road, lx) + EDGE) continue;
    // (Drawn in flat pieces: between their corners a little lower than its level here.)
    y = Math.min(y, frontY(p, road, x, z) - 0.1);
  }
  if (road.creekHost) {
    const w = creekWalkY(road.creekHost, x, z);
    if (!Number.isNaN(w) && out > 0.3) y = Math.min(y, w - 0.02);
    else if (Number.isNaN(w) && creekNear(road.creekHost, x, z) && onNose(road, road.creekHost, x, z)) y = Math.min(y, road.heightAt(x, z) + 0.03);
  }
  if (out > 0 && out < PAVEMENT + EDGE) y = Math.min(y, roadLevel(road, i, x, z) + PAVEMENT_UP);
  return y === Infinity ? NaN : y;
}

/**
 * The ground drawn round a stone street. Where paving or a creek lies over the terrain, its 2.5 m cells are
 * drawn as 4 x 4 small ones, each point lowered only as far as what lies over it needs: the ground beside the paving
 * keeps its own height up to a step from the edge. Cells under paving all over stay two triangles, lowered.
 */
export const FINE = 4;
/** Points per small cell's side what lies over it is looked at. */
const SEE = 2;
const HALF = FINE * SEE;
const STEP = CELL / HALF;
/** How far the ground stays under the creek's bed and banks (m): these are steep, and looked at only at points. */
const BED_CLEAR = 0.25;

/** Half the way along each edge that meets in a point of the small cells. */
const EDGES = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]] as const;

type V3 = [number, number, number];

/** Numbers at whole points of a plane, in tiles of 64 x 64: many times quicker to look up than a map with a key per point. */
class Field {
  private tiles = new Map<number, Float64Array>();
  private key = NaN;
  private tile: Float64Array | null = null;
  /** How many points are set. */
  size = 0;

  clear(): void {
    this.tiles.clear();
    this.key = NaN;
    this.tile = null;
    this.size = 0;
  }

  private find(a: number, b: number): Float64Array | null {
    const key = ((a >> 6) + 16384) * 32768 + (b >> 6) + 16384;
    if (key !== this.key) {
      this.key = key;
      this.tile = this.tiles.get(key) ?? null;
    }
    return this.tile;
  }

  /** The number at (a, b), or Infinity: none set. */
  get(a: number, b: number): number {
    const t = this.find(a, b);
    return t ? t[(a & 63) * 64 + (b & 63)] : Infinity;
  }

  set(a: number, b: number, v: number): void {
    let t = this.find(a, b);
    if (!t) this.tiles.set(this.key, (t = this.tile = new Float64Array(4096).fill(Infinity)));
    const k = (a & 63) * 64 + (b & 63);
    if (t[k] === Infinity) this.size++;
    t[k] = v;
  }
}

/** How a cell is drawn: the heights of its (FINE + 1) x (FINE + 1) points (row by row along z), or of its four corners. */
export interface FineCell {
  ys: Float32Array;
  whole: boolean;
}

export class FineGround {
  /** Per half-step point: how far what lies there is under the terrain, with its clearance (-Infinity: nothing there). */
  private overs = new Field();
  private bases = new Field();
  private beds = new Field();
  private wets = new Field();
  /** The lowest of those pieces over each half-step point, and the plots and creek ends whose pieces are in. */
  private fronts = new Field();
  private laid = new Set<number | Plot | Joint>();
  /** The plots whose pads may lie over the cell in hand. */
  private pads: Plot[] = [];

  /** `grid`: a grid point's height as drawn (NaN: none there). `creek`: the creeks' level (NaN: none there).
   *  `drawnWith`: the plots drawn in one go with this one (lanes run between these). `industry`: a plot of an industrial town. */
  constructor(private road: PavedRoad, private grid: (x: number, z: number) => number, private creek: (x: number, z: number) => number, private drawnWith: (p: Plot) => Plot[], private industry: (p: Plot) => boolean = () => false) {}

  /** More has been laid: look again. */
  forget(): void {
    this.overs.clear();
    this.bases.clear();
    this.beds.clear();
    this.wets.clear();
    this.fronts.clear();
    this.laid.clear();
  }

  /** The pieces of forecourts, lanes and creek ends that may lie over this cell, as they are drawn. */
  private *lay(x: number, z: number): Generator<void, void, void> {
    const quad = (a: V3, b: V3, c: V3, d: V3) => {
      this.piece(a, b, c);
      this.piece(a, c, d);
      // (Bent ones are split either way, whichever way round they are drawn.)
      if (Math.abs(a[1] + c[1] - b[1] - d[1]) < 0.02) return;
      this.piece(a, b, d);
      this.piece(b, c, d);
    };
    if (this.road.creekHost)
      for (const run of creekRuns(this.road.creekHost)) {
        // The walks along it, piece by piece.
        for (let k = 0; k + 1 < run.pts.length; k++) {
          const q = run.pts[k];
          if ((q.x - x) ** 2 + (q.z - z) ** 2 > 14 * 14) continue;
          const id = 1e6 * (run.id + 1) + k;
          if (this.laid.has(id)) continue;
          this.laid.add(id);
          for (const side of [1, -1] as const) walkPieces(this.road as unknown as StreamHost['road'], run, k, side, quad);
        }
        for (const dir of [-1, 1] as const) {
          const k = dir < 0 ? 0 : run.pts.length - 1;
          const q = run.pts[k];
          const id = -1 - (run.id * 2 + (dir < 0 ? 0 : 1));
          if ((q.x - x) ** 2 + (q.z - z) ** 2 > 18 * 18 || this.laid.has(id)) continue;
          this.laid.add(id);
          capPieces(this.road as unknown as StreamHost['road'], run, k, dir, quad);
          yield;
        }
      }
    const near = this.road.fabricIndex.plotsNear(x, z, 13);
    for (const p of near) for (const j of jointsOf(p)) {
      if (this.laid.has(j)) continue;
      this.laid.add(j);
      const cols = jointColumns(j, this.road);
      if (this.industry(p)) raiseFront(cols, (gx, gz) => this.road.heightAt(gx, gz) - 0.02);
      forecourtPieces(cols, quad);
      yield;
    }
    for (const p of near) {
      if (this.laid.has(p)) continue;
      this.laid.add(p);
      const with_ = this.drawnWith(p);
      if (hasFront(p)) {
        const [l, r] = p.reach ?? reach(p, with_.filter(hasFront));
        const cols = forecourtColumns(p, this.road, -p.w / 2 - l, p.w / 2 + r);
        if (this.industry(p)) raiseFront(cols, (gx, gz) => this.road.heightAt(gx, gz));
        forecourtPieces(cols, quad);
        yield;
      }
      if (this.industry(p)) continue;
      if (!paved(p)) continue;
      const ground = (gx: number, gz: number) => this.road.heightAt(gx, gz);
      // (Its neighbours either way along the row, among those its lanes are drawn with.)
      const row = with_.filter((q) => q.side === p.side && q.row === p.row && paved(q)).sort((u, v) => u.i - v.i);
      const at = row.indexOf(p);
      for (const k of [at, at + 1]) {
        const l = at >= 0 && k > 0 && k < row.length ? alley(with_, this.road, row[k - 1], row[k]) : null;
        if (!l) continue;
        drapeQuad(l.corners, ground, 0.07, quad);
        yield;
      }
      const b = backLane(with_, p);
      if (b) drapeQuad(b.corners, ground, 0.07, quad);
      yield;
    }
  }

  /** One flat piece: its height at the points it covers, and `EDGE` round it (where the nearest of it lies). */
  private piece(a: V3, b: V3, c: V3): void {
    const ux = b[0] - a[0];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vz = c[2] - a[2];
    const det = ux * vz - uz * vx;
    if (Math.abs(det) < 1e-4) return;
    const x1 = Math.max(a[0], b[0], c[0]) + EDGE;
    const z1 = Math.max(a[2], b[2], c[2]) + EDGE;
    const j0 = Math.ceil((Math.min(a[2], b[2], c[2]) - EDGE) / STEP);
    for (let i = Math.ceil((Math.min(a[0], b[0], c[0]) - EDGE) / STEP); i * STEP <= x1; i++)
      for (let j = j0; j * STEP <= z1; j++) {
        const x = i * STEP;
        const z = j * STEP;
        const px = x - a[0];
        const pz = z - a[2];
        const s = (px * vz - pz * vx) / det;
        const t = (ux * pz - uz * px) / det;
        let y: number;
        if (s >= 0 && t >= 0 && s + t <= 1) y = a[1] + s * (b[1] - a[1]) + t * (c[1] - a[1]);
        else {
          // The nearest point of its three edges.
          let [d2, h, nx, nz] = [Infinity, 0, 0, 0];
          for (let e = 0; e < 3; e++) {
            const p = e === 0 ? a : e === 1 ? b : c;
            const q = e === 0 ? b : e === 1 ? c : a;
            const ex = q[0] - p[0];
            const ez = q[2] - p[2];
            const f = Math.max(0, Math.min(1, ((x - p[0]) * ex + (z - p[2]) * ez) / (ex * ex + ez * ez || 1)));
            const qx = p[0] + ex * f;
            const qz = p[2] + ez * f;
            const d = (qx - x) ** 2 + (qz - z) ** 2;
            if (e && !(d < d2)) continue;
            d2 = d;
            h = p[1] + (q[1] - p[1]) * f;
            nx = qx;
            nz = qz;
          }
          if (d2 > EDGE * EDGE) continue;
          // (Where the land rises from the edge, no lower under it than at the edge.)
          y = h + Math.max(0, this.base(i, j) - this.base(nx / STEP, nz / STEP));
        }
        if (y < this.fronts.get(i, j)) this.fronts.set(i, j, y);
      }
  }

  private corner(i: number, j: number): number {
    let y = this.bases.get(i, j);
    if (y === Infinity) {
      y = this.grid(i * CELL, j * CELL);
      // (On an endless road the land there may only be made later.)
      if (!Number.isNaN(y)) this.bases.set(i, j, y);
    }
    return y;
  }

  /** The terrain at half-step point (a, b), on its own triangles. */
  private base(a: number, b: number): number {
    const i = Math.floor(a / HALF);
    const j = Math.floor(b / HALF);
    const u = a / HALF - i;
    const v = b / HALF - j;
    // (On a line of the grid only what lies on it is asked: beyond may be no land yet.)
    const B = u ? this.corner(i + 1, j) : 0;
    const C = v ? this.corner(i, j + 1) : 0;
    if (u + v <= 1) {
      const A = this.corner(i, j);
      return A + (u ? (B - A) * u : 0) + (v ? (C - A) * v : 0);
    }
    const D = this.corner(i + 1, j + 1);
    return D + (C - D) * (1 - u) + (B - D) * (1 - v);
  }

  private bed(a: number, b: number): number {
    let y = this.beds.get(a, b);
    if (y === Infinity) this.beds.set(a, b, (y = this.creek(a * STEP, b * STEP)));
    return y;
  }

  /** May a creek lie within a half step of this point? (Asked per grid cell.) */
  private wet(a: number, b: number): boolean {
    const h = this.road.creekHost;
    if (!h) return false;
    const i = Math.floor(a / HALF);
    const j = Math.floor(b / HALF);
    let w = this.wets.get(i, j);
    if (w === Infinity) {
      const [x0, z0, x1, z1] = [i * CELL - STEP, j * CELL - STEP, (i + 1) * CELL + STEP, (j + 1) * CELL + STEP];
      this.wets.set(i, j, (w = creekNear(h, x0, z0) || creekNear(h, x1, z0) || creekNear(h, x0, z1) || creekNear(h, x1, z1) ? 1 : 0));
    }
    return w > 0;
  }

  private over(a: number, b: number): number {
    let o = this.overs.get(a, b);
    if (o === Infinity) {
      const x = a * STEP;
      const z = b * STEP;
      let p = pavingAt(this.road, x, z, false, this.pads) - CLEAR;
      const f = this.fronts.get(a, b);
      if (f !== Infinity && !(p <= f - CLEAR)) p = f - CLEAR;
      // (The banks fall steeply: as low as the lowest of the bed a half step round it.)
      let c = NaN;
      if (this.wet(a, b)) for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const v = this.bed(a + i, b + j) - BED_CLEAR;
          if (!(v >= c)) c = Number.isNaN(v) ? c : v;
        }
      const y = Number.isNaN(p) ? c : Number.isNaN(c) ? p : Math.min(p, c);
      o = Number.isNaN(y) ? -Infinity : this.base(a, b) - y;
      if (Number.isNaN(o)) return -Infinity;
      this.overs.set(a, b, o);
    }
    return o;
  }

  /** May this cell reach under a plot's forecourt, or the first metres of the lane beside it? */
  private underFront(x: number, z: number): boolean {
    return this.road.fabricIndex.plotsNear(x, z, 16).some((p) => {
      if (!hasFront(p)) return false;
      const { lx, lz } = toLocal(p, x, z);
      // (Its paving runs on past its ends, at most half way to a neighbour 16 m off.)
      return Math.abs(lx) < p.w / 2 + 10 && lz > p.d / 2 - (Math.abs(lx) > p.w / 2 - 1 ? 7 : 2.1) && lz < p.d / 2 + setbackAt(p, this.road, lx) + 3.8;
    });
  }

  /** How cell (i, j) of the grid is drawn, or null: as its four corners stand. */
  cell(i: number, j: number): FineCell | null {
    const it = this.cellSteps(i, j);
    for (;;) {
      const r = it.next();
      if (r.done) return r.value;
    }
  }

  /** `cell` in small steps: laying the pieces round it may take some milliseconds. */
  *cellSteps(i: number, j: number): Generator<void, FineCell | null, void> {
    const mx = (i + 0.5) * CELL;
    const mz = (j + 0.5) * CELL;
    const ni = this.road.nearestIndex(mx, mz);
    // (A hairpin's creek lies further from the road.)
    const creek = !!this.road.creekHost && creekNear(this.road.creekHost, mx, mz);
    const stone = creek || (ni >= 0 && byStone(this.road, ni) && this.road.distanceToRoad(mx, mz) <= this.road.halfAt(ni) + 20);
    // (Elsewhere in town: only under the fronts, which are laid flat from corner to corner over ground that is not.)
    if (!stone && !this.underFront(mx, mz)) return null;
    if (this.overs.size > 300000) this.forget();
    yield* this.lay(mx, mz);
    this.pads = this.road.fabricIndex.plotsNear(mx, mz, 4).filter(hasFront);
    const at = (a: number, b: number) => this.over(i * HALF + a, j * HALF + b);
    // Under paving all over, and a little beyond (what lies over a point reaches EDGE past the paving itself)?
    let all = true;
    let most = 0;
    for (let b = -SEE; b <= HALF + SEE && all; b++)
      for (let a = -SEE; a <= HALF + SEE; a++) {
        const o = at(a, b);
        if (o === -Infinity) {
          all = false;
          break;
        }
        if (a >= 0 && b >= 0 && a <= HALF && b <= HALF && o > most) most = o;
      }
    if (all) return { ys: new Float32Array([this.corner(i, j) - most, this.corner(i + 1, j) - most, this.corner(i, j + 1) - most, this.corner(i + 1, j + 1) - most]), whole: true };
    const N = FINE + 1;
    const ys = new Float32Array(N * N);
    let any = false;
    for (let q = 0; q < N; q++)
      for (let p = 0; p < N; p++) {
        // Each point as low as it needs itself; then as the middles of the six edges that meet in it need
        // (diagonals from (p, q + 1) to (p + 1, q)). Both ends of an edge see the same, whichever cell they are drawn in.
        const x = p * SEE;
        const z = q * SEE;
        const own = Math.max(0, at(x, z));
        let more = 0;
        for (const [da, db] of EDGES) {
          const m = at(x + da, z + db);
          if (m <= 0) continue;
          more = Math.max(more, m - (own + Math.max(0, at(x + 2 * da, z + 2 * db))) / 2);
        }
        const d = own + more;
        if (d > 0) any = true;
        ys[q * N + p] = this.base(i * HALF + x, j * HALF + z) - d;
      }
    return any ? { ys, whole: false } : null;
  }
}

/** What the cells drawn finer add to a terrain mesh: vertices (numbered from `first`) and triangles. */
export class FineMesh {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  mix: number[] = [];
  kind: number[] = [];
  idx: number[] = [];

  /** A cell at (x, z): `at` gives its corner vertices in the grid's own arrays (-, +x, +z, both). */
  add(c: FineCell, x: number, z: number, at: [number, number, number, number], g: { nor: ArrayLike<number>; col: ArrayLike<number>; mix: ArrayLike<number>; kind?: ArrayLike<number> | null }): void {
    const n = c.whole ? 1 : FINE;
    const v0 = this.pos.length / 3;
    const [A, B, C, D] = at;
    const put = (out: number[], arr: ArrayLike<number>, w: number, u: number, v: number) => {
      for (let k = 0; k < w; k++) {
        const a = arr[A * w + k];
        const b = arr[B * w + k];
        const e = arr[C * w + k];
        const d = arr[D * w + k];
        out.push(u + v <= 1 ? a + (b - a) * u + (e - a) * v : d + (e - d) * (1 - u) + (b - d) * (1 - v));
      }
    };
    for (let q = 0; q <= n; q++)
      for (let p = 0; p <= n; p++) {
        const u = p / n;
        const v = q / n;
        this.pos.push(x + u * CELL, c.ys[q * (n + 1) + p], z + v * CELL);
        put(this.nor, g.nor, 3, u, v);
        put(this.col, g.col, 3, u, v);
        put(this.mix, g.mix, 2, u, v);
        if (g.kind) put(this.kind, g.kind, 2, u, v);
      }
    for (let q = 0; q < n; q++)
      for (let p = 0; p < n; p++) {
        const a = v0 + q * (n + 1) + p;
        this.idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
      }
  }
}
