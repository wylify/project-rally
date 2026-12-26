// The mesh builder of the factory kit (siteKit.ts): faces in a building's own
// frame (or any frame set with `at`), laid with the tiles of siteArt.ts by the
// metre or by the window, never stretched. Indoors every corner carries the
// light worked out for it, and big faces are cut up so that light can fall off
// across them.

import * as THREE from 'three';
import { ST, ST_SIZE } from './siteTiles';
import type { Rect } from './siteArt';

export type V = [number, number, number];
/** The light at a point with a normal, both in the frame the skin is built in. Null: outdoors, lit by the sun like anything else. */
export type LightAt = ((p: V, n: V) => V) | null;

export const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V): V => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** A colour made lighter or darker. */
export function shade(hex: number, k: number): number {
  const f = (s: number) => Math.min(255, Math.round(((hex >> s) & 255) * k));
  return (f(16) << 16) | (f(8) << 8) | f(0);
}

const tmp = new THREE.Color();

export class Skin {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private uv: number[] = [];
  private cell: number[] = [];
  private lit: number[] = [];
  private idx: number[] = [];
  /** What the next faces are made of. */
  tile: number = ST.STEEL;
  hex = 0xffffff;
  light: LightAt = null;
  /** Widest a lit face may be before it is cut up (m). */
  cut = 3.2;
  /** Glows by itself, whatever the light. */
  glow: V | null = null;
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private c = 1;
  private s = 0;

  get triangles(): number {
    return this.idx.length / 3;
  }

  set(tile: number, hex: number): this {
    this.tile = tile;
    this.hex = hex;
    return this;
  }

  /** The frame of what follows: at (x, y, z), turned by `rot`, as `toWorld` in yards.ts. */
  at(x = 0, y = 0, z = 0, rot = 0): this {
    const [bx, by, bz, br] = this.home;
    const [c, s] = [Math.cos(br), Math.sin(br)];
    [this.ox, this.oy, this.oz, this.c, this.s] = [bx + x * c + z * s, by + y, bz - x * s + z * c, Math.cos(br + rot), Math.sin(br + rot)];
    return this;
  }

  private home: [number, number, number, number] = [0, 0, 0, 0];

  /** The frame `at` counts from: where a whole building stands, when several share a skin. */
  base(x = 0, y = 0, z = 0, rot = 0): this {
    this.home = [x, y, z, rot];
    return this.at();
  }

  private P(p: V): V {
    return [this.ox + p[0] * this.c + p[2] * this.s, this.oy + p[1], this.oz - p[0] * this.s + p[2] * this.c];
  }

  /**
   * A flat convex face facing `n` (its corners may run either way round).
   * `uv`: picture coordinates of each corner; without them the tile is laid by
   * the metre, level along the face.
   */
  poly(pts: V[], n: V, uv?: [number, number][], k?: number[]): void {
    const real = norm(cross(sub(pts[1], pts[0]), sub(pts[pts.length > 3 ? 3 : 2], pts[0])));
    const flip = dot(real, n) < 0;
    const N = flip ? ([-real[0], -real[1], -real[2]] as V) : real;
    if (!uv) {
      const t: V = Math.abs(N[1]) > 0.98 ? [1, 0, 0] : norm([N[2], 0, -N[0]]);
      const b = cross(N, t);
      const z = ST_SIZE[this.tile] ?? 3;
      uv = pts.map((p) => [dot(p, t) / z, dot(p, b) / z]);
    }
    if (this.light && pts.length === 4) {
      const nu = Math.max(1, Math.ceil(Math.max(len(sub(pts[1], pts[0])), len(sub(pts[2], pts[3]))) / this.cut));
      const nv = Math.max(1, Math.ceil(Math.max(len(sub(pts[3], pts[0])), len(sub(pts[2], pts[1]))) / this.cut));
      if (nu * nv > 1) {
        const o = this.pos.length / 3;
        for (let j = 0; j <= nv; j++)
          for (let i = 0; i <= nu; i++) {
            const [a, b] = [i / nu, j / nv];
            const q = (f: (m: number) => number) => (f(0) * (1 - a) + f(1) * a) * (1 - b) + (f(3) * (1 - a) + f(2) * a) * b;
            this.vert([q((m) => pts[m][0]), q((m) => pts[m][1]), q((m) => pts[m][2])], N, q((m) => uv![m][0]), q((m) => uv![m][1]), k ? q((m) => k[m]) : 1);
          }
        for (let j = 0; j < nv; j++)
          for (let i = 0; i < nu; i++) {
            const p = o + j * (nu + 1) + i;
            const w = nu + 1;
            if (flip) this.idx.push(p, p + w + 1, p + 1, p, p + w, p + w + 1);
            else this.idx.push(p, p + 1, p + w + 1, p, p + w + 1, p + w);
          }
        return;
      }
    }
    const o = this.pos.length / 3;
    pts.forEach((p, i) => this.vert(p, N, uv![i][0], uv![i][1], k ? k[i] : 1));
    for (let i = 1; i < pts.length - 1; i++) flip ? this.idx.push(o, o + i + 1, o + i) : this.idx.push(o, o + i, o + i + 1);
  }

  /**
   * A bent sheet over a grid of points (rows of equally many), each with its own colour. `soft` blends the shading
   * all over; else each point keeps half of the way its own patch faces. `map`: which way the tile lies, from above
   * or ('xy') from the front.
   */
  blanket(P: V[][], hexes: number[][], soft = true, map: 'xz' | 'xy' = 'xz'): void {
    const [R, C] = [P.length - 1, P[0].length - 1];
    // (First and last column the same points: it goes all round, and so does its shading.)
    const round = len(sub(P[0][0], P[0][C])) < 1e-6 && len(sub(P[R >> 1][0], P[R >> 1][C])) < 1e-6;
    const face: V[][] = [];
    let turned = 0;
    for (let j = 0; j < R; j++) {
      face.push([]);
      for (let i = 0; i < C; i++) {
        const n = cross(sub(P[j + 1][i + 1], P[j][i]), sub(P[j + 1][i], P[j][i + 1]));
        face[j].push(n);
        turned += map === 'xz' ? n[1] : n[2];
      }
    }
    const f = turned < 0 ? -1 : 1;
    const z = ST_SIZE[this.tile] ?? 3;
    const hex = this.hex;
    const at = (j: number, i: number): V => (j < 0 || j >= R ? [0, 0, 0] : round ? face[j][(i + C) % C] : i < 0 || i >= C ? [0, 0, 0] : face[j][i]);
    const point = (j: number, i: number, own: V | null) => {
      let n = norm(add(add(at(j, i), at(j - 1, i)), add(at(j, i - 1), at(j - 1, i - 1))));
      if (own) n = norm(add(n, norm(own)));
      const p = P[j][i];
      this.hex = hexes[j][i];
      this.vert(p, [n[0] * f, n[1] * f, n[2] * f], p[0] / z, (map === 'xz' ? p[2] + p[1] * 0.35 : p[1] - p[2] * 0.5) / z, 1);
    };
    const quad = (a: number, b: number, c: number, e: number) => (f > 0 ? this.idx.push(a, b, c, b, e, c) : this.idx.push(a, c, b, b, c, e));
    const o = this.pos.length / 3;
    if (soft) {
      for (let j = 0; j <= R; j++) for (let i = 0; i <= C; i++) point(j, i, null);
      for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) quad(o + j * (C + 1) + i, o + j * (C + 1) + i + 1, o + (j + 1) * (C + 1) + i, o + (j + 1) * (C + 1) + i + 1);
    } else
      for (let j = 0; j < R; j++)
        for (let i = 0; i < C; i++) {
          const q = this.pos.length / 3;
          for (const [b, a] of [[0, 0], [0, 1], [1, 0], [1, 1]]) point(j + b, i + a, face[j][i]);
          quad(q, q + 1, q + 2, q + 3);
        }
    this.hex = hex;
  }

  private vert(p: V, n: V, u: number, v: number, k: number): void {
    const w = this.P(p);
    const m: V = [n[0] * this.c + n[2] * this.s, n[1], -n[0] * this.s + n[2] * this.c];
    this.pos.push(w[0], w[1], w[2]);
    this.nor.push(m[0], m[1], m[2]);
    const c = tmp.setHex(this.hex);
    this.col.push(c.r * k, c.g * k, c.b * k);
    this.uv.push(u, v);
    this.cell.push(this.tile);
    const l = this.glow ?? (this.light ? this.light(w, m) : null);
    if (l) this.lit.push(l[0], l[1], l[2]);
    else this.lit.push(-1, 0, 0);
  }

  /** A face with a picture of the cut-out sheet (or `nu` x `nv` tiles) from its lower left corner `a`. */
  picture(a: V, right: V, up: V, n: V, r: Rect): void {
    this.poly([a, add(a, right), add(add(a, right), up), add(a, up)], n, [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]);
  }

  /** A box about (x, y, z). `skip`: faces left out, bit 1 +x, 2 -x, 4 top, 8 bottom, 16 +z, 32 -z. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, skip = 8): void {
    const [a, b, c] = [w / 2, h / 2, d / 2];
    const f = (bit: number, n: V, p: V[]) => {
      if (!(skip & bit)) this.poly(p.map((q) => [x + q[0] * a, y + q[1] * b, z + q[2] * c]), n);
    };
    f(1, [1, 0, 0], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]]);
    f(2, [-1, 0, 0], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]);
    f(4, [0, 1, 0], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]);
    f(8, [0, -1, 0], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]);
    f(16, [0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]);
    f(32, [0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]);
  }

  /** A square bar from a to b, `t` thick (`h` high, if that differs). */
  beam(a: V, b: V, t: number, h = t): void {
    const d = norm(sub(b, a));
    const s = Math.abs(d[1]) > 0.95 ? ([1, 0, 0] as V) : norm(cross([0, 1, 0], d));
    const u = cross(d, s);
    const c = (p: V, i: number, j: number): V => add(add(p, s, (i * t) / 2), u, (j * h) / 2);
    for (const [i, j, k, l, n] of [[1, -1, 1, 1, s], [-1, 1, -1, -1, [-s[0], -s[1], -s[2]]], [1, 1, -1, 1, u], [-1, -1, 1, -1, [-u[0], -u[1], -u[2]]]] as [number, number, number, number, V][])
      this.poly([c(a, i, j), c(b, i, j), c(b, k, l), c(a, k, l)], n);
  }

  /** A round pipe, cone or column from a to b. `caps`: 1 at b, 2 at a. */
  tube(a: V, b: V, r0: number, r1 = r0, seg = 8, caps = 0): void {
    const d = norm(sub(b, a));
    const s = Math.abs(d[1]) > 0.95 ? ([1, 0, 0] as V) : norm(cross([0, 1, 0], d));
    const u = cross(d, s);
    const L = len(sub(b, a));
    const z = ST_SIZE[this.tile] ?? 3;
    // Whole repeats around, so the tile closes on itself.
    const around = Math.max(1, Math.round((Math.PI * 2 * Math.max(r0, r1)) / z));
    const o = this.pos.length / 3;
    const v0 = a[1] / z;
    const rows = this.light ? Math.max(1, Math.ceil(L / (this.cut * 1.5))) : 1;
    const slope = (r0 - r1) / (L || 1);
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= seg; i++) {
        const an = (i / seg) * Math.PI * 2;
        const n = norm(add(add([0, 0, 0], s, Math.cos(an)), u, Math.sin(an)));
        const r = r0 + (r1 - r0) * (j / rows);
        this.vert(add(add(a, d, (L * j) / rows), n, r), norm(add(n, d, slope)), (i / seg) * around, v0 + (L * j) / rows / z, 1);
      }
    // (s, u, d) is right-handed, so going round and then along faces outward.
    const w = seg + 1;
    for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) this.idx.push(o + j * w + i, o + j * w + i + 1, o + (j + 1) * w + i + 1, o + j * w + i, o + (j + 1) * w + i + 1, o + (j + 1) * w + i);
    for (const [on, p, r, n] of [[caps & 1, b, r1, d], [caps & 2, a, r0, [-d[0], -d[1], -d[2]]]] as [number, V, number, V][])
      if (on) this.disc(p, n, s, r, seg);
  }

  /** A round plate at p facing n. */
  disc(p: V, n: V, s: V, r: number, seg = 8): void {
    const u = cross(n, s);
    this.poly(Array.from({ length: seg }, (_, i) => add(add(p, s, Math.cos((i / seg) * 6.2832) * r), u, Math.sin((i / seg) * 6.2832) * r)), n);
  }

  /** Something round about an upright axis: `prof` is [radius, height] from the foot up; `inside` also draws its inner face. */
  turned(x: number, z: number, prof: [number, number][], seg = 14, inside = false, a0 = 0, a1 = Math.PI * 2): void {
    const size = ST_SIZE[this.tile] ?? 3;
    const most = Math.max(...prof.map((p) => p[0]));
    const around = Math.max(1, Math.round(((a1 - a0) * most) / size));
    for (const sd of inside ? [1, -1] : [1]) {
      const o = this.pos.length / 3;
      let v = 0;
      prof.forEach(([r, y], j) => {
        const [p, q] = [prof[Math.max(0, j - 1)], prof[Math.min(prof.length - 1, j + 1)]];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        if (j) v += Math.hypot(r - prof[j - 1][0], y - prof[j - 1][1]) / size;
        for (let i = 0; i <= seg; i++) {
          const an = a0 + (i / seg) * (a1 - a0);
          const [c, s] = [Math.cos(an), Math.sin(an)];
          const n: V = [(c * (q[1] - p[1])) / l, (-(q[0] - p[0])) / l, (s * (q[1] - p[1])) / l];
          this.vert([x + c * r, y, z + s * r], sd > 0 ? n : [-n[0], -n[1], -n[2]], (i / seg) * around, v, 1);
        }
      });
      const w = seg + 1;
      for (let j = 0; j < prof.length - 1; j++)
        for (let i = 0; i < seg; i++) {
          const p = o + j * w + i;
          if (sd > 0) this.idx.push(p, p + w + 1, p + 1, p, p + w, p + w + 1);
          else this.idx.push(p, p + 1, p + w + 1, p, p + w + 1, p + w);
        }
    }
  }

  geometry(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    const f = (name: string, a: number[], n: number) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
    f('position', this.pos, 3);
    f('normal', this.nor, 3);
    f('color', this.col, 3);
    f('uv', this.uv, 2);
    f('aCell', this.cell, 1);
    f('aLight', this.lit, 3);
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }

  /** Corner positions so far (for the check script). */
  get corners(): readonly number[] {
    return this.pos;
  }

  /** The triangles' corner numbers so far (for the check script). */
  get faces(): readonly number[] {
    return this.idx;
  }
}
