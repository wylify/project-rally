// Ground triangle layout. Two jobs, both visual only (physics keeps sampling the
// full 2.5 m height grid):
//
//  - Draping: road, verge and puddle triangles are cut along the ground grid so
//    every piece lies flat on one ground triangle. Nothing can poke through.
//  - Adaptive ground: away from the road, blocks of cells merge into bigger
//    triangles wherever that changes neither the shape nor the shading much.

import * as THREE from 'three';

/** Ground grid spacing; the grid lines sit at multiples of this in the world. */
const CELL = 2.5;

export interface HeightSource {
  /** Height of what is being draped, where the ground has more than one level. */
  level?: number;
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: { x: number; y: number; z: number }): void;
}

/** A vertex to drape: position on the ground plane plus any attributes. */
export interface DV {
  x: number;
  z: number;
  /** Free attributes, interpolated across the cut pieces. */
  a: number[];
}

// The three families of grid lines, as linear functions that are whole numbers
// on a line: cell columns, cell rows and the cell diagonals.
const FAMILIES: ((v: DV) => number)[] = [(v) => v.x / CELL, (v) => v.z / CELL, (v) => (v.x + v.z) / CELL];
const EPS = 1e-5;

function lerpDV(p: DV, q: DV, t: number): DV {
  return { x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t, a: p.a.map((v, i) => v + (q.a[i] - v) * t) };
}

/** Splits a convex polygon along every grid line of one family. */
function cut(poly: DV[], f: (v: DV) => number, out: DV[][]): void {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of poly) {
    const s = f(v);
    if (s < lo) lo = s;
    if (s > hi) hi = s;
  }
  let rest = poly;
  for (let line = Math.floor(lo + EPS) + 1; line < hi - EPS; line++) {
    const below: DV[] = [];
    const above: DV[] = [];
    for (let i = 0; i < rest.length; i++) {
      const p = rest[i];
      const q = rest[(i + 1) % rest.length];
      const sp = f(p) - line;
      const sq = f(q) - line;
      if (sp <= EPS) below.push(p);
      if (sp >= -EPS) above.push(p);
      if ((sp < -EPS && sq > EPS) || (sp > EPS && sq < -EPS)) {
        const m = lerpDV(p, q, sp / (sp - sq));
        below.push(m);
        above.push(m);
      }
    }
    if (below.length >= 3) out.push(below);
    rest = above;
  }
  if (rest.length >= 3) out.push(rest);
}

/** Collects draped triangles; `emit` appends a vertex's own attributes. */
export class Drape {
  pos: number[] = [];
  nor: number[] = [];
  attr: number[][] = [];
  idx: number[] = [];
  private corners = new Map<number, { x: number; y: number; z: number }>();

  constructor(
    private src: HeightSource,
    /** Height over the ground (road markings raise it for a moment). */
    public lift: number,
    /** Sizes of the attribute arrays packed into DV.a, in order. */
    private sizes: number[],
    /** Ground may bend this far from a flat triangle before it gets cut (keep below `lift`). */
    private bend = 0,
  ) {
    this.attr = sizes.map(() => []);
  }

  private vertex(v: DV, y: number): number {
    const i = this.pos.length / 3;
    this.pos.push(v.x, y, v.z);
    this.shadingNormal(v.x, v.z);
    let o = 0;
    this.sizes.forEach((s, k) => {
      for (let c = 0; c < s; c++) this.attr[k].push(v.a[o++]);
    });
    return i;
  }

  /**
   * Pushes the normal the ground is lit with here: blended from the corners of
   * its grid triangle, so draped pieces shade exactly like the ground below.
   */
  private shadingNormal(x: number, z: number): void {
    const i = Math.floor(x / CELL);
    const j = Math.floor(z / CELL);
    let tx = x / CELL - i;
    let tz = z / CELL - j;
    let a = this.corner(i, j);
    let b = this.corner(i + 1, j);
    let c = this.corner(i, j + 1);
    if (tx + tz > 1) {
      [a, b, c] = [this.corner(i + 1, j + 1), c, b];
      tx = 1 - tx;
      tz = 1 - tz;
    }
    this.nor.push(a.x + (b.x - a.x) * tx + (c.x - a.x) * tz, a.y + (b.y - a.y) * tx + (c.y - a.y) * tz, a.z + (b.z - a.z) * tx + (c.z - a.z) * tz);
  }

  private corner(i: number, j: number): { x: number; y: number; z: number } {
    const key = i * 1000003 + j;
    let n = this.corners.get(key);
    if (!n) {
      this.corners.set(key, (n = { x: 0, y: 1, z: 0 }));
      this.src.normalAt(i * CELL, j * CELL, n);
    }
    return n;
  }

  /** Height of what is draped next, where the road passes over itself (NaN: the top). */
  level = NaN;

  /** Adds a triangle lying on the ground. Winding is kept. */
  tri(a: DV, b: DV, c: DV): void {
    const was = this.src.level;
    this.src.level = this.level;
    this.triAt(a, b, c);
    this.src.level = was;
  }

  private triAt(a: DV, b: DV, c: DV): void {
    let polys: DV[][] = [[a, b, c]];
    for (const f of FAMILIES) {
      const next: DV[][] = [];
      for (const p of polys) cut(p, f, next);
      polys = next;
    }
    if (this.bend > 0 && polys.length > 1 && this.isFlat(a, b, c, polys)) {
      this.flat(a, b, c, this.lift);
      return;
    }
    for (const p of polys) {
      const first = this.pos.length / 3;
      for (const v of p) this.vertex(v, this.src.heightAt(v.x, v.z) + this.lift);
      for (let k = 1; k < p.length - 1; k++) this.idx.push(first, first + k, first + k + 1);
    }
  }

  /**
   * Does the ground under triangle abc stay within `bend` of its plane? The
   * ground is linear on each cut piece, so the piece corners are enough.
   */
  private isFlat(a: DV, b: DV, c: DV, polys: DV[][]): boolean {
    const det = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
    if (Math.abs(det) < EPS) return false;
    const ya = this.src.heightAt(a.x, a.z);
    const yb = this.src.heightAt(b.x, b.z) - ya;
    const yc = this.src.heightAt(c.x, c.z) - ya;
    for (const p of polys)
      for (const v of p) {
        const u = ((v.x - a.x) * (c.z - a.z) - (c.x - a.x) * (v.z - a.z)) / det;
        const w = ((b.x - a.x) * (v.z - a.z) - (v.x - a.x) * (b.z - a.z)) / det;
        if (Math.abs(ya + yb * u + yc * w - this.src.heightAt(v.x, v.z)) > this.bend) return false;
      }
    return true;
  }

  /** Adds a triangle as it is, `lift` above the ground at its corners (bridge decks). */
  flat(a: DV, b: DV, c: DV, lift: number): void {
    const was = this.src.level;
    this.src.level = this.level;
    for (const v of [a, b, c]) this.idx.push(this.vertex(v, this.src.heightAt(v.x, v.z) + lift));
    this.src.level = was;
  }

  /** Geometry with the attributes named in `names` (matching the sizes). */
  geometry(names: string[]): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    names.forEach((name, k) => g.setAttribute(name, new THREE.Float32BufferAttribute(this.attr[k], this.sizes[k])));
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((this.pos.length / 3) * 2), 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** Draws a material in front of the ground it lies on, at any distance. */
export function onGround<M extends THREE.Material>(m: M, layer: number): M {
  m.polygonOffset = true;
  m.polygonOffsetFactor = -layer;
  m.polygonOffsetUnits = -layer * 4;
  return m;
}

/** Triangles between two cross-sections of a strip running along the road. */
export function strip(drape: Drape, prev: DV[], next: DV[]): void {
  for (let c = 0; c < prev.length - 1; c++) {
    drape.tri(prev[c], prev[c + 1], next[c]);
    drape.tri(prev[c + 1], next[c + 1], next[c]);
  }
}

/** How far the road surface is drawn above the ground it lies on (the wheels roll on it). */
export const ROAD_LIFT = 0.03;

/** How dark the lip of earth in the verge is drawn. */
export const LIP = 0.7;
/** How dark the wheel tracks of a loose road are drawn. */
export const RUT = 0.82;

/**
 * One side of the verge at a road sample: road edge, a darker lip of earth in
 * the ditch, then the plain ground. `at` turns an offset from the centreline
 * into a point; `ground` returns the terrain's own [r, g, b, rock, dirt] there.
 */
export function vergeSection(side: number, hw: number, half: number, wobble: number, at: (off: number) => [number, number], ground: (x: number, z: number) => number[], inner: THREE.Color): DV[] {
  const [ix, iz] = at(half - 0.05);
  const [lx, lz] = at(hw + 2.1 + wobble);
  const [ox, oz] = at(hw + 3.6 + wobble * 2);
  const lip = ground(lx, lz);
  // Anything the sampler gives past colour and mix (ground texture weights) carries over.
  const rest = lip.slice(5);
  const row: DV[] = [
    { x: ix, z: iz, a: [inner.r, inner.g, inner.b, 0, 1, ...rest] },
    { x: lx, z: lz, a: [lip[0] * LIP, lip[1] * LIP, lip[2] * LIP, lip[3], Math.max(0.7, lip[4]), ...rest] },
    { x: ox, z: oz, a: ground(ox, oz) },
  ];
  // Columns run from -side to +side so the triangles face up on both sides.
  return side < 0 ? row.reverse() : row;
}

// ------------------------------------------------------------------ adaptive ground

/** Cells along a block side; blocks choose a step of 4, 2 or 1 cells. */
export const BLOCK = 4;

export interface GroundGrid {
  /** Vertices along x and z. */
  nx: number;
  nz: number;
  height: ArrayLike<number>;
  /** Per vertex: rgb, normal and terrain mix weights, as drawn. */
  col: ArrayLike<number>;
  nor: ArrayLike<number>;
  mix: ArrayLike<number>;
  /** Distance to the road (large when far). */
  dist: ArrayLike<number>;
}

/**
 * Step for the block whose first cell is (i0, j0): the coarsest that stays true.
 * `loose` scales the allowed error away from the road (2 on ULTRA LOW).
 */
export function blockStep(g: GroundGrid, i0: number, j0: number, loose = 1): number {
  if (i0 + BLOCK > g.nx - 1 || j0 + BLOCK > g.nz - 1) return 1;
  let d = Infinity;
  for (let j = j0; j <= j0 + BLOCK; j++) for (let i = i0; i <= i0 + BLOCK; i++) d = Math.min(d, g.dist[j * g.nx + i]);
  // The road, its ditches and the first metres beside it stay at full detail.
  if (d < 10) return 1;
  // Allowed error grows with distance from the road.
  const far = Math.min(1, (d - 10) / 35);
  const k = 1 + (loose - 1) * far;
  const hTol = (0.08 + 0.27 * far) * k;
  const cTol = (0.05 + 0.05 * far) * k;
  const nTol = (0.12 + 0.13 * far) * k;
  for (let s = BLOCK; s > 1; s >>= 1) if (fits(g, i0, j0, s, hTol, cTol, nTol)) return s;
  return 1;
}

/** Would triangles of `s` cells stay within tolerance of every grid vertex? */
function fits(g: GroundGrid, i0: number, j0: number, s: number, hTol: number, cTol: number, nTol: number): boolean {
  const nx = g.nx;
  for (let j = 0; j <= BLOCK; j++)
    for (let i = 0; i <= BLOCK; i++) {
      if (i % s === 0 && j % s === 0) continue;
      const ci = Math.min(BLOCK - s, i - (i % s));
      const cj = Math.min(BLOCK - s, j - (j % s));
      let tx = (i - ci) / s;
      let tz = (j - cj) / s;
      let a = (j0 + cj) * nx + i0 + ci;
      let b = a + s;
      let c = a + s * nx;
      // The far half of the cell, measured from its opposite corner. The
      // diagonal is the same as in the full-detail grid.
      if (tx + tz > 1) {
        const d = c + s;
        [a, b, c] = [d, c, b];
        tx = 1 - tx;
        tz = 1 - tz;
      }
      const v = (j0 + j) * nx + i0 + i;
      if (off(g.height, 1, 0, a, b, c, v, tx, tz) > hTol) return false;
      for (let k = 0; k < 3; k++) if (off(g.col, 3, k, a, b, c, v, tx, tz) > cTol || off(g.nor, 3, k, a, b, c, v, tx, tz) > nTol) return false;
      if (off(g.mix, 2, 0, a, b, c, v, tx, tz) > 0.3 || off(g.mix, 2, 1, a, b, c, v, tx, tz) > 0.45) return false;
    }
  return true;
}

/** How far component `k` at vertex `v` is from the triangle a, b, c's value there. */
function off(arr: ArrayLike<number>, n: number, k: number, a: number, b: number, c: number, v: number, tx: number, tz: number): number {
  const at = arr[a * n + k];
  return Math.abs(at + (arr[b * n + k] - at) * tx + (arr[c * n + k] - at) * tz - arr[v * n + k]);
}

/**
 * Indices (into the full vertex grid) for one block drawn at `step`. Where the
 * neighbour across a side is finer, that side keeps the neighbour's vertices so
 * no cracks open. `neighbour` gives the step on the -x, +x, -z and +z sides.
 * `skip`: cells of a full-detail block that something else draws.
 */
export function blockTriangles(out: number[], nx: number, i0: number, j0: number, w: number, h: number, step: number, neighbour: [number, number, number, number], skip?: (i: number, j: number) => boolean): void {
  const at = (i: number, j: number) => j * nx + i;
  const [left, right, top, bottom] = neighbour;
  for (let j = j0; j < j0 + h; j += step)
    for (let i = i0; i < i0 + w; i += step) {
      if (skip && step === 1 && skip(i, j)) continue;
      const sl = i === i0 ? Math.min(step, left) : step;
      const sr = i + step === i0 + w ? Math.min(step, right) : step;
      const st = j === j0 ? Math.min(step, top) : step;
      const sb = j + step === j0 + h ? Math.min(step, bottom) : step;
      if (sl === step && sr === step && st === step && sb === step) {
        const a = at(i, j);
        const b = at(i + step, j);
        const c = at(i, j + step);
        const d = at(i + step, j + step);
        out.push(a, c, b, b, c, d);
        continue;
      }
      // Walk the outline and fan it from the middle.
      const ring: number[] = [];
      for (let k = 0; k < step; k += sl) ring.push(at(i, j + k));
      for (let k = 0; k < step; k += sb) ring.push(at(i + k, j + step));
      for (let k = 0; k < step; k += sr) ring.push(at(i + step, j + step - k));
      for (let k = 0; k < step; k += st) ring.push(at(i + step - k, j));
      const mid = at(i + step / 2, j + step / 2);
      for (let k = 0; k < ring.length; k++) out.push(mid, ring[k], ring[(k + 1) % ring.length]);
    }
}

/** Value of a per-vertex attribute at a point, as the full-detail grid shows it. */
export function sampleGrid(arr: ArrayLike<number>, n: number, k: number, nx: number, fx: number, fz: number): number {
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const tx = fx - i;
  const tz = fz - j;
  const a = arr[(j * nx + i) * n + k];
  const b = arr[(j * nx + i + 1) * n + k];
  const c = arr[((j + 1) * nx + i) * n + k];
  const d = arr[((j + 1) * nx + i + 1) * n + k];
  return tx + tz <= 1 ? a + (b - a) * tx + (c - a) * tz : d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
}
