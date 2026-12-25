// Low-poly man-made things along the road: houses, barns, silos, a church,
// fences, dry-stone walls, guard rails, bridges and puddles. All are flat-
// shaded vertex-coloured triangles merged into a few big meshes; colours come
// from the biome's house style and the season (snow on roofs in winter, lit
// windows at night).

import * as THREE from 'three';
import { railTrim } from './railTrim';
import type { Biome, HouseStyle } from './biomes';
import { eastAsian } from './biomes';
import { bridgeHeight, bridgePoint } from './stage';
import type { Bridge, Building, Puddle, Rail, Stage } from './stage';
import { mulberry32 } from './noise';
import { SURF, SURF_SIZE } from './atlas';
import type { Surf } from './atlas';
import type { Drape, DV } from './ground';
import { asianHouse, stall, templeHall } from './asianMesh';

type V3 = [number, number, number];

/**
 * Collects flat-shaded, vertex-coloured triangles. Each triangle also takes
 * the current `surf` (a cell of the surface atlas) and UVs in repeats of it,
 * projected onto its own plane: walls run across and up, roofs along the
 * ridge and up the slope, flat tops on the ground plan.
 */
export class GB {
  pos: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  cell: number[] = [];
  surf: Surf = SURF.GRAIN;
  /** Faces laid while set are reflective: headlights pick them out (retro.ts). */
  glow = false;
  private c = new THREE.Color();
  /** Runs of corners with normals of their own (`softW`): from which number in `pos`, and the normals. */
  private own: [number, number[]][] = [];
  // Current local→world transform (yaw + offset).
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private ca = 1;
  private sa = 0;

  at(x: number, y: number, z: number, rot: number): this {
    this.ox = x;
    this.oy = y;
    this.oz = z;
    this.ca = Math.cos(rot);
    this.sa = Math.sin(rot);
    return this;
  }

  private w(p: V3): V3 {
    return [this.ox + p[0] * this.ca + p[2] * this.sa, this.oy + p[1], this.oz - p[0] * this.sa + p[2] * this.ca];
  }

  /** A point of the current frame, in the world. */
  world(p: V3): V3 {
    return this.w(p);
  }

  /** Triangle in world space. */
  triW(a: V3, b: V3, c: V3, hex: number, k = 1): void {
    this.c.setHex(hex).multiplyScalar(k);
    // Face normal, then a horizontal tangent and the up-slope direction.
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;
    const hl = Math.hypot(nx, nz);
    let tx = 1, tz = 0;
    let bx = 0, by = 0, bz = 1;
    if (hl > 0.05) {
      tx = nz / hl;
      tz = -nx / hl;
      // b = n × t (t has no y component).
      bx = ny * tz;
      by = nz * tx - nx * tz;
      bz = -ny * tx;
      if (by < 0) (bx = -bx), (by = -by), (bz = -bz);
    }
    const inv = 1 / SURF_SIZE[this.surf];
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(this.c.r, this.c.g, this.c.b);
      this.uv.push((p[0] * tx + p[2] * tz) * inv, (p[0] * bx + p[1] * by + p[2] * bz) * inv);
      this.cell.push(this.glow ? this.surf + 16 : this.surf);
    }
  }

  /**
   * A bent sheet over a grid of world points (rows of equally many, facing up), its shading blended from face to
   * face, each point with a colour [r, g, b] of its own.
   */
  softW(P: V3[][], C: V3[][]): void {
    const [R, L] = [P.length - 1, P[0].length - 1];
    const N: V3[][] = P.map((row) => row.map((): V3 => [0, 0, 0]));
    let up = 0;
    for (let j = 0; j < R; j++)
      for (let i = 0; i < L; i++) {
        const [a, b, c, d] = [P[j][i], P[j][i + 1], P[j + 1][i + 1], P[j + 1][i]];
        const [ux, uy, uz, vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2], d[0] - b[0], d[1] - b[1], d[2] - b[2]];
        const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        up += n[1];
        for (const q of [N[j][i], N[j][i + 1], N[j + 1][i + 1], N[j + 1][i]]) (q[0] += n[0]), (q[1] += n[1]), (q[2] += n[2]);
      }
    const f = up < 0 ? -1 : 1;
    const nor: number[] = [];
    const from = this.pos.length;
    const inv = 1 / SURF_SIZE[this.surf];
    const put = (j: number, i: number) => {
      const [p, n, c] = [P[j][i], N[j][i], C[j][i]];
      const l = f / (Math.hypot(n[0], n[1], n[2]) || 1);
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(c[0], c[1], c[2]);
      this.uv.push(p[0] * inv, (p[2] + p[1] * 0.4) * inv);
      this.cell.push(this.glow ? this.surf + 16 : this.surf);
      nor.push(n[0] * l, n[1] * l, n[2] * l);
    };
    for (let j = 0; j < R; j++)
      for (let i = 0; i < L; i++)
        for (const [b, a] of f > 0 ? [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]] : [[0, 0], [1, 1], [0, 1], [0, 0], [1, 0], [1, 1]]) put(j + b, i + a);
    this.own.push([from, nor]);
  }

  tri(a: V3, b: V3, c: V3, hex: number, k = 1): void {
    this.triW(this.w(a), this.w(b), this.w(c), hex, k);
  }

  quad(a: V3, b: V3, c: V3, d: V3, hex: number, k = 1): void {
    this.tri(a, b, c, hex, k);
    this.tri(a, c, d, hex, k);
  }

  quadW(a: V3, b: V3, c: V3, d: V3, hex: number, k = 1): void {
    this.triW(a, b, c, hex, k);
    this.triW(a, c, d, hex, k);
  }

  /** V2: a triangle of the same paving. */
  paveTri(a: V3, b: V3, c: V3, hex: number): void {
    const n0 = this.uv.length;
    if ((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) >= 0) this.triW(a, b, c, hex);
    else this.triW(a, c, b, hex);
    const inv = 1 / SURF_SIZE[this.surf];
    for (let u = n0, p = this.pos.length - ((this.uv.length - n0) / 2) * 3; u < this.uv.length; u += 2, p += 3) (this.uv[u] = this.pos[p] * inv), (this.uv[u + 1] = this.pos[p + 2] * inv);
  }

  /** A paved quad in the world, facing up whichever way round its corners came, its texture laid by
   *  the map (x, z) whatever its slope: neighbours on a hill or a camber join without a break. */
  paveW(a: V3, b: V3, c: V3, d: V3, hex: number, k = 1): void {
    const n0 = this.uv.length;
    if ((b[2] - a[2]) * (c[0] - b[0]) - (b[0] - a[0]) * (c[2] - b[2]) > 0) this.quadW(a, b, c, d, hex, k);
    else this.quadW(d, c, b, a, hex, k);
    const inv = 1 / SURF_SIZE[this.surf];
    for (let u = n0, p = this.pos.length - ((this.uv.length - n0) / 2) * 3; u < this.uv.length; u += 2, p += 3) {
      this.uv[u] = this.pos[p] * inv;
      this.uv[u + 1] = this.pos[p + 2] * inv;
    }
  }

  /** Axis-aligned (in local space) box from its centre and size. */
  box(cx: number, cy: number, cz: number, w: number, h: number, d: number, hex: number, top = hex): void {
    const x0 = cx - w / 2,
      x1 = cx + w / 2,
      y0 = cy - h / 2,
      y1 = cy + h / 2,
      z0 = cz - d / 2,
      z1 = cz + d / 2;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], hex); // front
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], hex, 0.92); // back
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], hex, 0.96); // left
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], hex, 0.96); // right
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top); // top
  }

  /**
   * Gable roof over a w×d footprint at height h; the ridge runs along the
   * longer side. `opt` gives the roof and gable surfaces, and optional
   * fascia boards along the eaves and a ridge cap.
   */
  roof(w: number, d: number, h: number, pitch: number, over: number, hex: number, gable: number, opt?: { roof: Surf; gable: Surf; fascia?: number; ridge?: number }): void {
    const keep = this.surf;
    if (opt) this.surf = opt.roof;
    const alongZ = d > w;
    const L = (alongZ ? d : w) / 2 + over;
    const S = (alongZ ? w : d) / 2;
    const So = S + over;
    const rh = S * pitch;
    // Build with the ridge along local x, then swap axes if needed.
    const P = (a: number, y: number, b: number): V3 => (alongZ ? [b, y, a] : [a, y, b]);
    const fl = P(-L, h - over * pitch, So);
    const fr = P(L, h - over * pitch, So);
    const bl = P(-L, h - over * pitch, -So);
    const br = P(L, h - over * pitch, -So);
    const rl = P(-L, h + rh, 0);
    const rr = P(L, h + rh, 0);
    this.quad(fl, fr, rr, rl, hex);
    this.quad(br, bl, rl, rr, hex, 0.86);
    const g = (alongZ ? d : w) / 2;
    if (opt) this.surf = opt.gable;
    for (const sgn of [-1, 1]) this.tri(P(sgn * g, h, S), P(sgn * g, h, -S), P(sgn * g, h + rh, 0), gable, 0.95);
    if (opt?.fascia !== undefined) {
      // Boards along both eaves and up the verges of each gable.
      this.surf = SURF.TIMBER;
      const ey = h - over * pitch - 0.07;
      for (const sgn of [-1, 1]) {
        if (alongZ) this.box(sgn * (So + 0.02), ey, 0, 0.06, 0.22, 2 * L, opt.fascia);
        else this.box(0, ey, sgn * (So + 0.02), 2 * L, 0.22, 0.06, opt.fascia);
        for (const side of [-1, 1]) {
          const a0 = P(sgn * (L + 0.02), ey + 0.06, side * So);
          const a1 = P(sgn * (L + 0.02), h + rh + 0.06, 0);
          const lo = (q: V3): V3 => [q[0], q[1] - 0.24, q[2]];
          this.quad(a0, a1, lo(a1), lo(a0), opt.fascia, 0.9);
          this.quad(a1, a0, lo(a0), lo(a1), opt.fascia, 0.9);
        }
      }
    }
    if (opt?.ridge !== undefined) {
      this.surf = opt.roof;
      if (alongZ) this.box(0, h + rh + 0.02, 0, 0.26, 0.14, 2 * L, opt.ridge);
      else this.box(0, h + rh + 0.02, 0, 2 * L, 0.14, 0.26, opt.ridge);
    }
    this.surf = keep;
  }

  /**
   * Hipped roof with curved, upturned eaves (East Asian), over a footprint
   * hx × hz (half sizes) with its eaves at height y. The slope is flat at the
   * eaves and steepens to the ridge; the corners curl up by `curl`.
   */
  flaredRoof(hx: number, hz: number, y: number, rise: number, over: number, curl: number, hex: number, ridge = hex): void {
    const alongZ = hz > hx;
    const A = (alongZ ? hz : hx) + over;
    const B = (alongZ ? hx : hz) + over;
    const P = (a: number, yy: number, b: number): V3 => (alongZ ? [-b, yy, a] : [a, yy, b]);
    const ring = (t: number): V3[] => {
      const a = A - t * B;
      const b = B * (1 - t);
      const yy = y + rise * Math.pow(t, 1.6);
      const lift = curl * Math.pow(1 - t, 1.5);
      const pts: V3[] = [];
      // Round the eaves (counter-clockwise from above), four steps a side.
      const side = (x0: number, z0: number, x1: number, z1: number) => {
        for (let k = 0; k < 4; k++) {
          const u = k / 4;
          const e = (u * 2 - 1) ** 2;
          pts.push(P(x0 + (x1 - x0) * u, yy + lift * e, z0 + (z1 - z0) * u));
        }
      };
      side(-a, b, a, b);
      side(a, b, a, -b);
      side(a, -b, -a, -b);
      side(-a, -b, -a, b);
      return pts;
    };
    const rings = [0, 0.28, 0.6, 1].map(ring);
    for (let r = 0; r < rings.length - 1; r++) {
      const lo = rings[r];
      const hi = rings[r + 1];
      for (let k = 0; k < 16; k++) {
        const n = (k + 1) % 16;
        const face = Math.floor(k / 4);
        this.quad(lo[k], lo[n], hi[n], hi[k], hex, face % 2 ? 0.86 : 1);
      }
    }
    // The ridge, its ends turned up.
    const L = A - B;
    const top = y + rise;
    if (L > 0.3) {
      if (alongZ) this.box(0, top + 0.1, 0, 0.3, 0.26, 2 * L + 0.4, ridge);
      else this.box(0, top + 0.1, 0, 2 * L + 0.4, 0.26, 0.3, ridge);
      for (const s of [-1, 1]) {
        const e = P(s * (L + 0.15), top + 0.35, 0);
        this.box(e[0], e[1], e[2], 0.34, 0.6, 0.34, ridge);
      }
    }
  }

  /** Upright cylinder with an optional cone top. */
  cylinder(cx: number, cz: number, r: number, y0: number, y1: number, hex: number, cone = 0, coneHex = hex, seg = 10): void {
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2;
      const a1 = ((k + 1) / seg) * Math.PI * 2;
      const p0: V3 = [cx + Math.cos(a0) * r, y0, cz + Math.sin(a0) * r];
      const p1: V3 = [cx + Math.cos(a1) * r, y0, cz + Math.sin(a1) * r];
      const shade = 0.85 + 0.15 * Math.cos(a0 - 0.8);
      this.quad(p0, p1, [p1[0], y1, p1[2]], [p0[0], y1, p0[2]], hex, shade);
      if (cone > 0) this.tri([p0[0], y1, p0[2]], [p1[0], y1, p1[2]], [cx, y1 + cone, cz], coneHex, shade);
    }
  }

  geometry(): THREE.BufferGeometry | null {
    const it = this.geometrySteps();
    for (;;) {
      const r = it.next();
      if (r.done) return r.value;
    }
  }

  /** `geometry` in small steps: a street's buildings are a hundred thousand corners. */
  *geometrySteps(): Generator<void, THREE.BufferGeometry | null, void> {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    const PART = 36000;
    for (const [name, list, size] of [['position', this.pos, 3], ['color', this.col, 3], ['uv', this.uv, 2], ['aCell', this.cell, 1]] as const) {
      const out = new Float32Array(list.length);
      for (let i = 0; i < list.length; ) {
        for (const e = Math.min(list.length, i + PART); i < e; i++) out[i] = list[i];
        yield;
      }
      g.setAttribute(name, new THREE.BufferAttribute(out, size));
    }
    // (Each triangle has corners of its own: their normals are its own.)
    const p = g.attributes.position.array;
    const nor = new Float32Array(p.length);
    for (let i = 0; i < p.length; ) {
      for (const e = Math.min(p.length, i + PART); i < e; i += 9) {
        const [ax, ay, az] = [p[i + 6] - p[i + 3], p[i + 7] - p[i + 4], p[i + 8] - p[i + 5]];
        const [bx, by, bz] = [p[i] - p[i + 3], p[i + 1] - p[i + 4], p[i + 2] - p[i + 5]];
        const [x, y, z] = [Math.fround(ay * bz - az * by), Math.fround(az * bx - ax * bz), Math.fround(ax * by - ay * bx)];
        const l = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
        for (let c = i; c < i + 9; c += 3) (nor[c] = x * l), (nor[c + 1] = y * l), (nor[c + 2] = z * l);
      }
      yield;
    }
    for (const [at, n] of this.own) nor.set(n, at);
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.computeBoundingSphere();
    return g;
  }
}

// ------------------------------------------------------------------ palettes

interface Palette {
  walls: number[];
  roof: number;
  trim: number;
  wood: number;
  pitch: number;
  over: number;
  flat?: boolean;
  barn: number;
  fence: number;
  stone: number;
  wallSurf: Surf;
  roofSurf: Surf;
  /** Window shutters, if the style has them. */
  shutter?: number;
}

const PALETTES: Record<HouseStyle, Palette> = {
  nordic: { walls: [0x8a2a22, 0x8a2a22, 0xd8c070, 0xe8e4d8], roof: 0x3a3a3c, trim: 0xf0ece4, wood: 0x6a4a34, pitch: 0.7, over: 0.4, barn: 0x8a2a22, fence: 0x8a8274, stone: 0x8a867e, wallSurf: SURF.CLAPBOARD, roofSurf: SURF.TILES },
  chalet: { walls: [0xe0d8c8, 0xd8ccb8], roof: 0x4a4a4e, trim: 0x6a4a30, wood: 0x6a4a30, pitch: 0.55, over: 0.9, barn: 0x5a4030, fence: 0x6a4a30, stone: 0x8a8680, wallSurf: SURF.PLASTER, roofSurf: SURF.SHINGLE, shutter: 0x4a6a3a },
  adobe: { walls: [0xc89a6a, 0xd8b080, 0xb88a5e], roof: 0xa8805a, trim: 0x6a4a30, wood: 0x7a5a3a, pitch: 0, over: 0, flat: true, barn: 0xb08a60, fence: 0x8a6a4a, stone: 0xb0906a, wallSurf: SURF.PLASTER, roofSurf: SURF.CONCRETE },
  farm: { walls: [0xe8e0d0, 0xe0d4b8, 0xa8503a], roof: 0x9a3a2a, trim: 0xf2eee6, wood: 0x6a4a34, pitch: 0.75, over: 0.35, barn: 0x8a3226, fence: 0xe6e2d8, stone: 0x9a9284, wallSurf: SURF.PLASTER, roofSurf: SURF.TILES },
  med: { walls: [0xf2eee6, 0xe8d8b0, 0xf0e0c8], roof: 0xc0602a, trim: 0x5a7a9a, wood: 0x7a5a3a, pitch: 0.32, over: 0.3, barn: 0xd8c8a8, fence: 0x8a6a4a, stone: 0xc8bca4, wallSurf: SURF.PLASTER, roofSurf: SURF.TILES, shutter: 0x4a7a8a },
  stone: { walls: [0x8a8680, 0x7a7670, 0x9a948a], roof: 0x3e4248, trim: 0xe8e4dc, wood: 0x4a3a2a, pitch: 0.75, over: 0.25, barn: 0x7a7670, fence: 0x5a4a3a, stone: 0x86827a, wallSurf: SURF.STONE, roofSurf: SURF.SLATE },
  tuscan: { walls: [0xd8a868, 0xe0c08a, 0xc8865a, 0xe2d2b2], roof: 0xb05a32, trim: 0xe8dcc4, wood: 0x6a4a30, pitch: 0.3, over: 0.35, barn: 0xc89868, fence: 0x8a7a5a, stone: 0xb8a888, wallSurf: SURF.PLASTER, roofSurf: SURF.TILES, shutter: 0x4a6a4a },
  asian: { walls: [0xece6d8, 0xe2dccc, 0xd8ccb4, 0x8a3a2a], roof: 0x4a5056, trim: 0x5a2e22, wood: 0x7a2a20, pitch: 0.5, over: 0.7, barn: 0x7a5a3e, fence: 0x6a4a30, stone: 0x8a8a82, wallSurf: SURF.PLASTER, roofSurf: SURF.TILES },
  // Era 2: red-brick terraces and sheds (industry), and Japanese town houses.
  brick: { walls: [0x8a4232, 0x7a3a2c, 0x9a5a44, 0x8a8478], roof: 0x3e4044, trim: 0xd8d2c4, wood: 0x4a3e34, pitch: 0.55, over: 0.2, barn: 0x6a6a6e, fence: 0x5a5c60, stone: 0x7a7670, wallSurf: SURF.BRICK, roofSurf: SURF.SLATE },
  japan: { walls: [0xeee8dc, 0xe4dccc, 0xc8b89a, 0x6a4a34], roof: 0x3e444c, trim: 0x4a3226, wood: 0x6a4a34, pitch: 0.45, over: 0.6, barn: 0x6a5a48, fence: 0x5a4a3a, stone: 0x8a8a84, wallSurf: SURF.PLASTER, roofSurf: SURF.TILES },
  tropic: { walls: [0x8a6a48, 0x6a8a7a, 0xc8b088, 0x9a5a3a], roof: 0x8a4e32, trim: 0xe8e2d4, wood: 0x5a3e28, pitch: 0.45, over: 0.8, barn: 0x7a5a3a, fence: 0x6a4a30, stone: 0x8a8070, wallSurf: SURF.BOARDS, roofSurf: SURF.METAL, shutter: 0x3a6a5a },
};

export function paletteFor(b: Biome): Palette {
  return PALETTES[b.houseStyle];
}

const SNOW = 0xeef2f6;
const IRON = 0x4a4c50;

// ------------------------------------------------------------------ buildings

/** Places boxes on one wall of a building: face 'z' or 'x', side ±1. */
function wallKit(gb: GB, win: GB, face: 'z' | 'x', sgn: number, wall: number) {
  /** A box centred `along` the wall at height y, standing `off` proud of it. */
  const put = (g: GB, a: number, y: number, off: number, sw: number, sh: number, sd: number, hex: number) =>
    face === 'z' ? g.box(a, y, sgn * (wall + off), sw, sh, sd, hex) : g.box(sgn * (wall + off), y, a, sd, sh, sw, hex);
  return {
    put,
    /** Frame, glass (in `win`), glazing bars, a sill and maybe shutters. */
    window(a: number, y: number, ww: number, wh: number, glass: number, frame: number, sill: number, shutter?: number, bars = true) {
      gb.surf = SURF.GRAIN;
      put(gb, a, y, 0.02, ww + 0.2, wh + 0.2, 0.06, frame);
      win.surf = SURF.GLASS;
      put(win, a, y, 0.045, ww, wh, 0.04, glass);
      if (bars) {
        put(gb, a, y, 0.07, 0.05, wh, 0.02, frame);
        put(gb, a, y + wh * 0.15, 0.07, ww, 0.05, 0.02, frame);
      }
      gb.surf = SURF.CONCRETE;
      put(gb, a, y - wh / 2 - 0.13, 0.09, ww + 0.34, 0.08, 0.22, sill);
      if (shutter !== undefined) {
        gb.surf = SURF.BOARDS;
        for (const s of [-1, 1]) put(gb, a + s * (ww / 2 + 0.12 + ww * 0.25), y, 0.04, ww * 0.5, wh + 0.12, 0.05, shutter);
      }
    },
    /** Framed plank door with a handle, a step and a little canopy. */
    door(a: number, wood: number, frame: number, step: number, canopy?: number, dw = 1.0, dh = 2.1) {
      gb.surf = SURF.GRAIN;
      put(gb, a, dh / 2 + 0.05, 0.02, dw + 0.26, dh + 0.2, 0.06, frame);
      gb.surf = SURF.BOARDS;
      put(gb, a, dh / 2, 0.055, dw, dh, 0.04, wood);
      gb.surf = SURF.STEEL;
      put(gb, a + dw * 0.35, dh * 0.47, 0.09, 0.06, 0.06, 0.05, 0x2a2a2c);
      gb.surf = SURF.CONCRETE;
      put(gb, a, -0.12, 0.35, dw + 0.5, 0.3, 0.62, step);
      if (canopy !== undefined) {
        gb.surf = SURF.BOARDS;
        put(gb, a, dh + 0.42, 0.42, dw + 0.7, 0.08, 0.84, canopy);
        for (const s of [-1, 1]) put(gb, a + s * (dw / 2 + 0.2), dh + 0.26, 0.2, 0.08, 0.3, 0.4, canopy);
      }
    },
  };
}

/** A strip from (ax, ay) to (bx, by) on the plane z = `z` (local space). */
function strip(gb: GB, ax: number, ay: number, bx: number, by: number, z: number, wdt: number, hex: number): void {
  const l = Math.hypot(bx - ax, by - ay) || 1;
  const nx = (-(by - ay) / l) * (wdt / 2);
  const ny = ((bx - ax) / l) * (wdt / 2);
  gb.quad([ax + nx, ay + ny, z], [ax - nx, ay - ny, z], [bx - nx, by - ny, z], [bx + nx, by + ny, z], hex);
}

/** Adds one building to `gb` (walls, roof) and its windows to `win`. */
/**
 * A building at ground height `y`. `drop`: how far below `y` the ground falls
 * away under it; the foundation reaches down that far so no corner hangs in the air.
 */
export function addBuilding(gb: GB, win: GB, bd: Building, b: Biome, y: number, night: boolean, drop = 0): void {
  const pal = paletteFor(b);
  const r = mulberry32(bd.seed);
  const winter = b.groundKind === 'snow';
  const roofCol = winter ? SNOW : pal.roof;
  const roofSurf = winter ? SURF.SNOW : pal.roofSurf;
  const lit = () => (night ? (r() < 0.7 ? 0xffd27a : 0x3a3a40) : 0x28323e);
  const plinth = new THREE.Color(pal.stone).multiplyScalar(0.8).getHex();
  const { w, d, h } = bd;
  gb.at(bd.x, y, bd.z, bd.rot);
  win.at(bd.x, y, bd.z, bd.rot);
  const below = Math.max(1.4, drop + 0.5);
  const foundation = (fw: number, fd: number, top = 0.45) => {
    gb.surf = b.houseStyle === 'adobe' || b.houseStyle === 'med' || b.houseStyle === 'tuscan' ? SURF.CONCRETE : SURF.STONE;
    gb.box(0, (top - below) / 2, 0, fw + 0.14, top + below, fd + 0.14, plinth);
  };
  const downpipes = (hh: number) => {
    gb.surf = SURF.STEEL;
    for (const sx of [-1, 1]) gb.box(sx * (w / 2 - 0.12), hh / 2 - 0.2, d / 2 + 0.09, 0.09, hh + 0.4, 0.09, IRON);
  };
  if (bd.kind === 'stall') return stall(gb, w, d, bd.seed, night, winter);
  if (eastAsian(b)) {
    if (bd.kind === 'house') return asianHouse(gb, win, w, d, h, bd.seed, b, night);
    if (bd.kind === 'church') return templeHall(gb, win, w, d, h, b, night);
  }
  switch (bd.kind) {
    case 'silo': {
      const metal = b.houseStyle === 'adobe' ? 0xc8b088 : 0xb8bcc0;
      const R = w / 2;
      gb.surf = SURF.CONCRETE;
      gb.cylinder(0, 0, R + 0.35, -1.2, 0.5, 0x9a968e, 0, 0x9a968e, 16);
      gb.surf = SURF.METAL;
      gb.cylinder(0, 0, R, 0.5, h, metal, 0, metal, 16);
      gb.surf = winter ? SURF.SNOW : SURF.METAL;
      gb.cylinder(0, 0, R * 0.98, h, h + 0.01, winter ? SNOW : 0x9aa0a6, w * 0.35, winter ? SNOW : 0x9aa0a6, 16);
      // Stiffening rings.
      gb.surf = SURF.STEEL;
      for (let ry = 2.5; ry < h - 0.5; ry += 2.6) gb.cylinder(0, 0, R + 0.05, ry, ry + 0.16, 0x8a9096, 0, 0x8a9096, 16);
      // Caged ladder up the side facing the road.
      for (const s of [-0.22, 0.22]) gb.box(s, h / 2 + 0.6, R + 0.18, 0.05, h - 0.8, 0.05, IRON);
      for (let ry = 1.2; ry < h; ry += 0.4) gb.box(0, ry, R + 0.18, 0.44, 0.04, 0.04, IRON);
      for (let ry = 3; ry < h; ry += 1.4) {
        gb.box(0, ry, R + 0.62, 0.8, 0.05, 0.05, IRON);
        for (const s of [-0.4, 0.4]) gb.box(s, ry, R + 0.4, 0.05, 0.05, 0.45, IRON);
      }
      for (const s of [-0.4, 0, 0.4]) gb.box(s, (h + 3) / 2, R + 0.62, 0.04, h - 3, 0.04, IRON);
      return;
    }
    case 'church': {
      const wall = b.houseStyle === 'nordic' ? 0xf0ece4 : b.houseStyle === 'adobe' ? 0xd8b888 : pal.walls[0];
      const wallSurf = b.houseStyle === 'stone' ? SURF.STONE : SURF.PLASTER;
      const quoin = new THREE.Color(wall).multiplyScalar(0.86).getHex();
      foundation(w, d);
      gb.surf = wallSurf;
      gb.box(0, h / 2 - 0.75, 0, w, h + 1.5, d, wall);
      gb.surf = roofSurf;
      gb.roof(w, d, h, 0.9, 0.3, roofCol, wall, { roof: roofSurf, gable: wallSurf, fascia: pal.trim, ridge: winter ? SNOW : 0x2a2a2c });
      // Buttresses between the windows.
      gb.surf = wallSurf;
      for (let k = -2; k <= 3; k++)
        for (const sx of [-1, 1]) {
          gb.box(sx * (w / 2 + 0.25), 1.4, k * 2.4 - 2.2, 0.5, 3.6, 0.6, quoin);
          gb.box(sx * (w / 2 + 0.15), 3.4, k * 2.4 - 2.2, 0.3, 0.8, 0.5, quoin);
        }
      // Corner quoins.
      gb.surf = SURF.STONE;
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          for (let qy = 0.2; qy < h - 0.2; qy += 0.6) {
            const big = Math.round(qy / 0.6) % 2 === 0;
            gb.box(sx * (w / 2 - (big ? 0.2 : 0.14)), qy, sz * (d / 2 - (big ? 0.14 : 0.2)), big ? 0.44 : 0.32, 0.56, big ? 0.32 : 0.44, quoin);
          }
      // Tower at the road end, with a belfry, a clock and a spire.
      const th = h + 8;
      const tz = d / 2 - 1.8;
      gb.surf = wallSurf;
      gb.box(0, th / 2 - 0.75, tz, 3.4, th + 1.5, 3.4, wall);
      gb.surf = SURF.STONE;
      gb.box(0, th - 3.6, tz, 3.6, 0.25, 3.6, quoin);
      gb.box(0, th + 0.1, tz, 3.7, 0.25, 3.7, quoin);
      for (const [fx, fz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const ox = fx * 1.71;
        const oz = tz + fz * 1.71;
        // Louvred opening.
        gb.surf = SURF.GRAIN;
        if (fx === 0) gb.box(ox, th - 1.8, oz, 1.1, 2.2, 0.06, 0x1a1a1c);
        else gb.box(ox, th - 1.8, oz, 0.06, 2.2, 1.1, 0x1a1a1c);
        gb.surf = SURF.BOARDS;
        for (let ly = th - 2.7; ly < th - 0.8; ly += 0.36) {
          if (fx === 0) gb.box(ox, ly, oz + fz * 0.05, 1.1, 0.08, 0.1, pal.wood);
          else gb.box(ox + fx * 0.05, ly, oz, 0.1, 0.08, 1.1, pal.wood);
        }
      }
      // Clock face.
      gb.surf = SURF.GRAIN;
      gb.box(0, th - 4.6, tz + 1.73, 1.2, 1.2, 0.06, 0xeeeae0);
      gb.box(0, th - 4.6, tz + 1.77, 1.3, 0.06, 0.02, 0x2a2a2c);
      gb.box(0.08, th - 4.4, tz + 1.78, 0.06, 0.45, 0.02, 0x1a1a1c);
      gb.box(0.18, th - 4.6, tz + 1.78, 0.36, 0.06, 0.02, 0x1a1a1c);
      win.surf = SURF.GLASS;
      win.box(0, th - 6.4, tz + 1.73, 0.8, 1.2, 0.08, night ? 0xffe0a0 : 0x2a2a2e);
      const s = 1.9;
      const apex: [number, number, number] = [0, th + 6.5, tz];
      const warm = b.houseStyle === 'med' || b.houseStyle === 'adobe' || b.houseStyle === 'tuscan';
      const sp = warm ? 0xc0602a : winter ? 0xd8dee6 : 0x3a4a44;
      gb.surf = winter ? SURF.SNOW : warm ? SURF.TILES : SURF.SLATE;
      gb.tri([-s, th + 0.2, tz + s], [s, th + 0.2, tz + s], apex, sp);
      gb.tri([s, th + 0.2, tz + s], [s, th + 0.2, tz - s], apex, sp, 0.9);
      gb.tri([s, th + 0.2, tz - s], [-s, th + 0.2, tz - s], apex, sp, 0.8);
      gb.tri([-s, th + 0.2, tz - s], [-s, th + 0.2, tz + s], apex, sp, 0.9);
      gb.surf = SURF.STEEL;
      gb.box(0, th + 7.1, tz, 0.08, 1.3, 0.08, 0x3a3a3c);
      gb.box(0, th + 7.3, tz, 0.6, 0.08, 0.08, 0x3a3a3c);
      // Tall windows down both sides.
      for (const sx of [-1, 1]) {
        const k = wallKit(gb, win, 'x', sx, w / 2);
        for (let i = -2; i <= 2; i++) k.window(i * 2.4 - 1, 3.2, 0.8, 2.2, lit(), quoin, quoin, undefined, false);
      }
      const front = wallKit(gb, win, 'z', 1, d / 2);
      front.door(0, pal.wood, quoin, plinth, undefined, 1.6, 2.6);
      return;
    }
    case 'barn': {
      const wall = pal.barn;
      foundation(w, d, 0.7);
      gb.surf = SURF.BOARDS;
      gb.box(0, h / 2 - 0.75, 0, w, h + 1.5, d, wall);
      const metalRoof = b.houseStyle === 'farm' || b.houseStyle === 'nordic' || b.houseStyle === 'tropic';
      const rs = winter ? SURF.SNOW : metalRoof ? SURF.METAL : pal.roofSurf;
      gb.roof(w, d, h, 0.6, 0.4, winter ? SNOW : metalRoof ? 0x6a6e72 : pal.roof, wall, { roof: rs, gable: SURF.BOARDS, fascia: pal.trim, ridge: winter ? SNOW : 0x4a4c50 });
      // Big braced doors on both gable ends, a loft door over them.
      for (const sgn of [-1, 1]) {
        const z = (sgn * d) / 2;
        gb.surf = SURF.BOARDS;
        gb.box(0, 1.9, z + sgn * 0.04, 3.8, 3.8, 0.1, 0x3a2a20);
        gb.surf = SURF.GRAIN;
        gb.box(0, 3.9, z + sgn * 0.06, 4.2, 0.2, 0.1, pal.trim);
        for (const sx of [-1, 0, 1]) gb.box(sx * 1.95, 1.9, z + sgn * 0.06, 0.18, 3.8, 0.1, pal.trim);
        for (const sx of [-1, 1]) strip(gb, sx * 1.9, 0.1, sx * 0.05, 3.75, z + sgn * 0.1, 0.16, pal.trim);
        for (const sx of [-1, 1]) strip(gb, sx * 0.05, 0.1, sx * 1.9, 3.75, z + sgn * 0.1, 0.16, pal.trim);
        if (h > 5) {
          gb.surf = SURF.BOARDS;
          gb.box(0, h - 0.6, z + sgn * 0.04, 1.4, 1.4, 0.1, 0x3a2a20);
          gb.surf = SURF.GRAIN;
          gb.box(0, h - 0.6, z + sgn * 0.03, 1.65, 1.65, 0.06, pal.trim);
          gb.box(0, h + 0.4, z + sgn * 0.4, 0.16, 0.16, 0.9, pal.wood); // hay hoist beam
        }
      }
      // Small square windows down the sides.
      for (const sx of [-1, 1]) {
        const k = wallKit(gb, win, 'x', sx, w / 2);
        for (let z = -d / 2 + 2; z < d / 2 - 1.5; z += 3) k.window(z, 2.2, 0.6, 0.6, lit(), pal.trim, pal.trim, undefined, false);
      }
      // Ventilator on the ridge.
      const along = d > w;
      const rh = (along ? w : d) / 2 * 0.6;
      gb.surf = SURF.BOARDS;
      gb.box(0, h + rh + 0.35, 0, 1.0, 0.8, 1.0, wall);
      gb.surf = rs;
      gb.box(0, h + rh + 0.8, 0, 1.4, 0.12, 1.4, winter ? SNOW : 0x5a5e62);
      return;
    }
    case 'shed': {
      foundation(w, d, 0.2);
      gb.surf = SURF.BOARDS;
      gb.box(0, h / 2 - 0.5, 0, w, h + 1, d, pal.wood);
      gb.roof(w, d, h, 0.3, 0.2, winter ? SNOW : 0x5a5a5a, pal.wood, { roof: winter ? SURF.SNOW : SURF.METAL, gable: SURF.BOARDS });
      const k = wallKit(gb, win, 'z', 1, d / 2);
      k.door(-w / 4, new THREE.Color(pal.wood).multiplyScalar(0.8).getHex(), pal.wood, plinth, undefined, 0.9, 1.9);
      if (w > 2.4) k.window(w / 4, 1.5, 0.5, 0.5, lit(), pal.wood, pal.wood, undefined, false);
      return;
    }
    default: {
      const wall = pal.walls[Math.floor(r() * pal.walls.length)];
      const brick = b.houseStyle === 'farm' && wall === 0xa8503a;
      const wallSurf = brick ? SURF.BRICK : pal.wallSurf;
      foundation(w, d);
      gb.surf = wallSurf;
      gb.box(0, h / 2 - 0.75, 0, w, h + 1.5, d, wall);
      if (b.houseStyle === 'chalet') {
        // Timber upper floor with a balcony along the front.
        gb.surf = SURF.BOARDS;
        gb.box(0, h * 0.78, 0, w + 0.06, h * 0.44, d + 0.06, pal.wood);
        const by = h * 0.56;
        gb.box(0, by, d / 2 + 0.55, w * 0.85, 0.16, 1.1, pal.wood);
        gb.box(0, by + 1.0, d / 2 + 1.06, w * 0.85, 0.12, 0.1, pal.wood);
        for (let x = -w * 0.42; x <= w * 0.42; x += 0.22) gb.box(x, by + 0.52, d / 2 + 1.06, 0.1, 0.9, 0.05, pal.wood);
        for (const sx of [-1, 1]) gb.box((sx * w * 0.85) / 2, by / 2, d / 2 + 1.0, 0.16, by + 0.4, 0.16, pal.wood);
      }
      if (b.houseStyle === 'nordic') {
        gb.surf = SURF.BOARDS;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box((sx * w) / 2, h / 2, (sz * d) / 2, 0.2, h, 0.2, pal.trim); // white corner boards
      }
      if (b.houseStyle === 'stone') {
        gb.surf = SURF.STONE;
        const q = new THREE.Color(wall).multiplyScalar(1.12).getHex();
        for (const sx of [-1, 1])
          for (const sz of [-1, 1])
            for (let qy = 0.25; qy < h - 0.2; qy += 0.5) {
              const big = Math.round(qy / 0.5) % 2 === 0;
              gb.box(sx * (w / 2 - (big ? 0.17 : 0.12)), qy, sz * (d / 2 - (big ? 0.12 : 0.17)), big ? 0.38 : 0.28, 0.46, big ? 0.28 : 0.38, q);
            }
      }
      if (pal.flat) {
        // Parapet, roof beams poking through the walls and rain spouts.
        gb.surf = wallSurf;
        gb.box(0, h + 0.25, 0, w + 0.1, 0.5, d + 0.1, wall);
        gb.surf = winter ? SURF.SNOW : pal.roofSurf;
        gb.box(0, h + 0.08, 0, w - 0.3, 0.1, d - 0.3, winter ? SNOW : pal.roof);
        gb.surf = SURF.TIMBER;
        for (let x = -w / 2 + 0.6; x < w / 2 - 0.3; x += 0.9)
          for (const sz of [-1, 1]) gb.box(x, h - 0.35, sz * (d / 2 + 0.2), 0.2, 0.2, 0.5, pal.wood);
        for (const sz of [-1, 1]) gb.box(w * 0.3, h + 0.15, sz * (d / 2 + 0.4), 0.18, 0.14, 0.8, pal.wood);
      } else {
        gb.roof(w, d, h, pal.pitch, pal.over, roofCol, b.houseStyle === 'chalet' ? pal.wood : wall, {
          roof: roofSurf,
          gable: b.houseStyle === 'chalet' ? SURF.BOARDS : wallSurf,
          fascia: b.houseStyle === 'chalet' ? pal.wood : pal.trim,
          ridge: winter ? SNOW : new THREE.Color(pal.roof).multiplyScalar(0.8).getHex(),
        });
        downpipes(h);
      }
      // Chimney with a cap and pots.
      if (!pal.flat && b.houseStyle !== 'tropic' && r() < 0.7) {
        const cy = h + d * pal.pitch * 0.4 + 0.8;
        const chim = b.houseStyle === 'stone' ? 0x6a6660 : 0x8a4a3a;
        gb.surf = b.houseStyle === 'stone' ? SURF.STONE : SURF.BRICK;
        gb.box(w * 0.25, cy, -d * 0.12, 0.6, 1.8, 0.6, chim);
        gb.surf = winter ? SURF.SNOW : SURF.CONCRETE;
        gb.box(w * 0.25, cy + 0.95, -d * 0.12, 0.74, 0.12, 0.74, winter ? SNOW : 0x7a7670);
        gb.surf = SURF.GRAIN;
        gb.cylinder(w * 0.25, -d * 0.12, 0.1, cy + 1.0, cy + 1.3, 0x9a5a3a, 0, 0x9a5a3a, 6);
      }
      // Windows front and back (two rows on a tall house), on the gable ends
      // too, and a door at the front.
      const count = Math.max(1, Math.floor(w / 2.4));
      const rows = h > 4.6 ? [1.5, h - 1.3] : [1.5];
      const doorX = -w / 2 + 1.4;
      const frame = b.houseStyle === 'chalet' || b.houseStyle === 'adobe' ? pal.wood : pal.trim;
      const sill = b.houseStyle === 'stone' || b.houseStyle === 'farm' ? new THREE.Color(pal.stone).multiplyScalar(1.15).getHex() : frame;
      for (const sgn of [1, -1]) {
        const k = wallKit(gb, win, 'z', sgn, d / 2 + (b.houseStyle === 'chalet' ? 0.03 : 0));
        for (const wy of rows)
          for (let i = 0; i < count; i++) {
            const wx = (i - (count - 1) / 2) * (w / count);
            if (sgn > 0 && wy === rows[0] && Math.abs(wx - doorX) < 1.1) continue;
            k.window(wx, wy, 0.85, 1.0, lit(), frame, sill, pal.shutter);
          }
      }
      if (d > 4.5)
        for (const sx of [-1, 1]) {
          const k = wallKit(gb, win, 'x', sx, w / 2 + (b.houseStyle === 'nordic' ? 0.03 : 0));
          k.window(0, rows[rows.length - 1], 0.7, 0.9, lit(), frame, sill, pal.shutter);
        }
      wallKit(gb, win, 'z', 1, d / 2).door(doorX, pal.wood, frame, plinth, pal.flat ? undefined : pal.wood);
    }
  }
}

/** Ground height to stand a building on: between the lowest and highest corner. */
/** Ground height for a building's floor, and how far the ground falls below it. */
export function footing(st: Stage, bd: Building): { y: number; drop: number } {
  const { lo, hi } = st.footprintRange(bd.x, bd.z, bd.w, bd.d, bd.rot);
  const y = lo + (hi - lo) * 0.45;
  return { y, drop: y - lo };
}

/** Lowest ground within `r` of (x, z), so a round base never hangs over a slope. */
export function seatY(groundAt: (x: number, z: number) => number, x: number, z: number, r: number): number {
  let y = groundAt(x, z);
  for (let k = 0; k < 8; k++) y = Math.min(y, groundAt(x + Math.cos(k * 0.785) * r, z + Math.sin(k * 0.785) * r));
  return y;
}

export function footY(st: Stage, bd: Building): number {
  const c = Math.cos(bd.rot);
  const s = Math.sin(bd.rot);
  let lo = Infinity;
  let hi = -Infinity;
  for (const [lx, lz] of [
    [-bd.w / 2, -bd.d / 2],
    [bd.w / 2, -bd.d / 2],
    [-bd.w / 2, bd.d / 2],
    [bd.w / 2, bd.d / 2],
    [0, 0],
  ]) {
    const y = st.groundAt(bd.x + lx * c + lz * s, bd.z - lx * s + lz * c);
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  return lo + (hi - lo) * 0.45;
}

// ------------------------------------------------------------------ barriers

/** Fence, wall, guard rail or bridge parapet following the ground. */
export function addRail(gb: GB, metal: GB, rail: Rail, st: Stage, b: Biome, seed: number): void {
  const pal = paletteFor(b);
  const winter = b.groundKind === 'snow';
  const r = mulberry32(seed);
  // Bridge parapets stand on the deck edge, not down in the ravine.
  const pts = rail.pts.map((p) => {
    const deck = rail.kind === 'parapet' ? st.deckAt(p.x, p.z, 0.6) : NaN;
    return { x: p.x, z: p.z, y: Number.isNaN(deck) ? st.heightAt(p.x, p.z) : deck };
  });
  if (pts.length < 2) return;
  gb.at(0, 0, 0, 0);
  metal.at(0, 0, 0, 0);
  const kind = rail.kind === 'parapet' ? (b.barrier === 'armco' ? 'armco' : b.houseStyle === 'stone' || b.houseStyle === 'med' || b.houseStyle === 'tuscan' ? 'wall' : 'wood') : rail.kind;
  // Side normal of each segment.
  const seg = (k: number) => {
    const a = pts[k];
    const c = pts[k + 1];
    const len = Math.hypot(c.x - a.x, c.z - a.z) || 1;
    return { nx: -(c.z - a.z) / len, nz: (c.x - a.x) / len, len };
  };
  const post = (g: GB, x: number, y: number, z: number, h: number, wdt: number, hex: number) => g.box(x, y + h / 2 - 0.3, z, wdt, h + 0.3, wdt, hex);
  const band = (g: GB, y0: number, y1: number, hex: number, k = 1) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const c = pts[i + 1];
      g.quadW([a.x, a.y + y0, a.z], [c.x, c.y + y0, c.z], [c.x, c.y + y1, c.z], [a.x, a.y + y1, a.z], hex, k);
    }
  };
  switch (kind) {
    case 'armco': {
      gb.surf = SURF.STEEL;
      metal.surf = SURF.STEEL;
      let acc = 0;
      for (let i = 0; i < pts.length; i++) {
        if (i === 0 || acc >= 2) {
          post(gb, pts[i].x, pts[i].y, pts[i].z, 0.75, 0.12, 0x4a4a4e);
          acc = 0;
        }
        if (i < pts.length - 1) acc += seg(i).len;
      }
      band(metal, 0.42, 0.78, 0xc4c8cc);
      band(metal, 0.5, 0.7, 0xa8acb0, 0.9);
      gb.surf = SURF.SNOW;
      if (winter) band(gb, 0.78, 0.82, SNOW);
      break;
    }
    case 'wall': {
      gb.surf = SURF.DRYSTONE;
      // Dry-stone: two faces and a lumpy top, stone colour varying block by block.
      const stone = pal.stone;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const c = pts[i + 1];
        const { nx, nz } = seg(i);
        const t = 0.32;
        const ha = 0.85 + ((i * 7919) % 5) * 0.06;
        const hc = 0.85 + (((i + 1) * 7919) % 5) * 0.06;
        const k = 0.82 + r() * 0.3;
        const A0: V3 = [a.x + nx * t, a.y - 0.3, a.z + nz * t];
        const C0: V3 = [c.x + nx * t, c.y - 0.3, c.z + nz * t];
        const A1: V3 = [a.x + nx * t * 0.7, a.y + ha, a.z + nz * t * 0.7];
        const C1: V3 = [c.x + nx * t * 0.7, c.y + hc, c.z + nz * t * 0.7];
        const B0: V3 = [a.x - nx * t, a.y - 0.3, a.z - nz * t];
        const D0: V3 = [c.x - nx * t, c.y - 0.3, c.z - nz * t];
        const B1: V3 = [a.x - nx * t * 0.7, a.y + ha, a.z - nz * t * 0.7];
        const D1: V3 = [c.x - nx * t * 0.7, c.y + hc, c.z - nz * t * 0.7];
        gb.quadW(A0, C0, C1, A1, stone, k);
        gb.quadW(D0, B0, B1, D1, stone, k * 0.92);
        // Close the two open ends of the run.
        if (i === 0) gb.quadW(B0, A0, A1, B1, stone, k * 0.96);
        if (i === pts.length - 2) gb.quadW(C0, D0, D1, C1, stone, k * 0.96);
        if (winter) gb.surf = SURF.SNOW;
        gb.quadW(A1, C1, D1, B1, winter ? SNOW : stone, winter ? 1 : k * 1.08);
        gb.surf = SURF.DRYSTONE;
      }
      break;
    }
    case 'hedge':
      break; // drawn as bushes by stageMesh
    default: {
      // Post-and-rail fence (or a wooden bridge rail).
      const wood = kind === 'wood' ? pal.wood : pal.fence;
      gb.surf = SURF.TIMBER;
      let acc = 0;
      for (let i = 0; i < pts.length; i++) {
        if (i === 0 || acc >= 2.4 || i === pts.length - 1) {
          post(gb, pts[i].x, pts[i].y, pts[i].z, 1.05, 0.13, wood);
          acc = 0;
        }
        if (i < pts.length - 1) acc += seg(i).len;
      }
      band(gb, 0.42, 0.52, wood, 0.95);
      band(gb, 0.82, 0.94, wood);
      gb.surf = SURF.SNOW;
      if (winter) band(gb, 0.94, 0.97, SNOW);
    }
  }
  if (kind !== 'hedge') railTrim(gb, rail, kind, pts, st, b);
}

// ------------------------------------------------------------------ bridges

/** A bridge deck on piers. `ground` gives the terrain height under it. */
export function addBridge(gb: GB, br: Bridge, b: Biome, ground: (x: number, z: number) => number): void {
  const pal = paletteFor(b);
  // Timber for the short and middling bridges in wooden country; long ones are concrete.
  const woodDeck = br.over === undefined && br.half < 40 && (b.houseStyle === 'nordic' || b.houseStyle === 'farm' || b.houseStyle === 'chalet');
  const deckCol = woodDeck ? 0x6a5440 : 0x8a8884;
  gb.at(0, 0, 0, 0);
  gb.surf = woodDeck ? SURF.TIMBER : SURF.CONCRETE;
  // Follows the road. The top sits just under the road surface, and the slab
  // ends where the ground comes up to meet it.
  const P = (t: number, side: number, dy: number): V3 => {
    const at = bridgePoint(br, t, side);
    return [at.x, bridgeHeight(br, t) + dy, at.z];
  };
  const L = br.half + 1;
  const W = br.deck + 0.45;
  // Long spans need a deeper girder.
  const G = br.half > 100 ? -1.8 : br.half > 26 ? -1.25 : -0.8;
  const n = Math.ceil((2 * L) / 3);
  for (let k = 0; k < n; k++) {
    const a = -L + (2 * L * k) / n;
    const c = -L + (2 * L * (k + 1)) / n;
    // Deck slab: top, sides and underside.
    gb.quadW(P(a, -W, 0.005), P(c, -W, 0.005), P(c, W, 0.005), P(a, W, 0.005), deckCol);
    gb.quadW(P(a, W, 0.005), P(c, W, 0.005), P(c, W, G), P(a, W, G), deckCol, 0.8);
    gb.quadW(P(c, -W, 0.005), P(a, -W, 0.005), P(a, -W, G), P(c, -W, G), deckCol, 0.8);
    gb.quadW(P(a, -W, G), P(c, -W, G), P(c, W, G), P(a, W, G), deckCol, 0.6);
  }
  // Piers down to the river bed, evenly spaced: a long bridge gets a row of them.
  const pier = woodDeck ? 0x5a4636 : pal.stone;
  gb.surf = woodDeck ? SURF.TIMBER : SURF.STONE;
  // A short bridge leaps its gap in one span; an overpass has a pier either side of the road below.
  const spans = br.half < 8 ? 1 : Math.max(2, Math.round((2 * br.half) / (woodDeck ? 10 : br.half > 100 ? 24 : 15)));
  const at = br.piers ?? Array.from({ length: spans - 1 }, (_, s) => -br.half + (2 * br.half * (s + 1)) / spans);
  for (const t of at) {
    const [px, top, pz] = P(t, 0, G);
    const foot = Math.min(...[-1.2, 0, 1.2].map((o) => ground(px + br.dz * o * 1.4, pz - br.dx * o * 1.4))) - 1.2;
    // Where the bank comes up close under the deck, no pier is needed.
    if (top - foot < 2.6) continue;
    const h = top - foot;
    gb.at(px, foot, pz, Math.atan2(br.dx, br.dz));
    if (woodDeck)
      for (const o of [-1.8, -0.6, 0.6, 1.8]) gb.box(o, h / 2, 0, 0.35, h, 0.35, pier);
    else {
      gb.box(0, h / 2, 0, br.deck * 2 - 0.4, h, 1.4, pier);
      // A cap under the girder.
      gb.box(0, h - 0.3, 0, br.deck * 2 + 0.3, 0.6, 1.9, pier);
    }
    gb.at(0, 0, 0, 0);
  }
}

// ------------------------------------------------------------------ puddles

/** A puddle as a small fan of triangles draped on the road. */
export function addPuddle(drape: Drape, p: Puddle, hex: number): void {
  const seg = 10;
  const s = Math.sin(p.rot);
  const c = Math.cos(p.rot);
  const col = new THREE.Color(hex).toArray();
  const pt = (k: number): DV => {
    const a = (k / seg) * Math.PI * 2;
    const wob = 1 + Math.sin(a * 3 + p.r * 7) * 0.12;
    const la = Math.cos(a) * p.r * 1.6 * wob; // along the road
    const lc = Math.sin(a) * p.r * wob;
    return { x: p.x + s * la + c * lc, z: p.z + c * la - s * lc, a: col };
  };
  const ctr: DV = { x: p.x, z: p.z, a: col };
  for (let k = 0; k < seg; k++) drape.tri(ctr, pt(k + 1), pt(k));
}
