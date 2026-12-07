// What stands along the roads of the cloud lands (highland.ts places it):
// marker poles, wayside shrines, strings of prayer flags, viewpoints, a big
// mountain lodge, a cable car, waterfalls, a rope footbridge, terraced tea
// rows, a radio mast and an observatory on the heights, landslide scree,
// warning signs, and the animals and birds. Flat-shaded, vertex-coloured
// triangles (structures.ts' GB), merged per stretch of road; the waterfalls
// and drifting cloud have their own small shaders.

import * as THREE from 'three';
import { retroCommon, retroUniforms } from './retro';
import { GB } from './structures';

export interface P3 {
  x: number;
  y: number;
  z: number;
}

const WHITE = 0xe8e6e0;
const DARK = 0x26262a;
const ORANGE = 0xff7a1a;
const WOOD = 0x6a4a30;
const WOOD_DARK = 0x4a3422;
const STONE = 0x8a8680;
const ROPE = 0x8a7454;
const STEEL = 0x6a6e74;

/** A square beam of width `w` between two world points. */
export function beam(gb: GB, a: P3, b: P3, w: number, hex: number): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const l = Math.hypot(dx, dy, dz) || 1;
  // A side vector across the beam (level unless the beam stands upright), and the one over it.
  let sx = -dz / l;
  let sy = 0;
  let sz = dx / l;
  const sl = Math.hypot(sx, sz);
  if (sl < 0.05) {
    sx = 1;
    sz = 0;
  } else {
    sx /= sl;
    sz /= sl;
  }
  const ux = sy * (dz / l) - sz * (dy / l);
  const uy = sz * (dx / l) - sx * (dz / l);
  const uz = sx * (dy / l) - sy * (dx / l);
  const h = w / 2;
  const c = (p: P3, i: number, j: number): [number, number, number] => [p.x + (sx * i + ux * j) * h, p.y + (sy * i + uy * j) * h, p.z + (sz * i + uz * j) * h];
  const corners: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (let k = 0; k < 4; k++) {
    const [i0, j0] = corners[k];
    const [i1, j1] = corners[(k + 1) % 4];
    gb.quadW(c(a, i0, j0), c(a, i1, j1), c(b, i1, j1), c(b, i0, j0), hex, 0.88 + 0.12 * (k % 2));
  }
}

/** A rope or cable hanging between two points, sagging `sag` m in the middle (n pieces). */
export function rope(gb: GB, a: P3, b: P3, sag: number, w: number, hex: number, n = 8): P3[] {
  const pts: P3[] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), z: a.z + (b.z - a.z) * t });
  }
  for (let k = 0; k < n; k++) beam(gb, pts[k], pts[k + 1], w, hex);
  return pts;
}

/** A white roadside marker post with an orange reflector, so the road's edge shows in the cloud. */
export function markerPole(gb: GB, x: number, y: number, z: number, rot: number): void {
  gb.at(x, y, z, rot);
  gb.box(0, 0.55, 0, 0.12, 1.1, 0.12, WHITE);
  gb.box(0, 0.86, 0, 0.13, 0.16, 0.13, ORANGE);
  gb.box(0, 1.12, 0, 0.13, 0.06, 0.13, DARK);
}

/** A little wayside shrine: a whitewashed niche on a stone plinth, a candle and flowers. */
export function shrine(gb: GB, x: number, y: number, z: number, rot: number, seed: number): void {
  gb.at(x, y, z, rot);
  gb.box(0, 0.3, 0, 1.3, 0.7, 1.0, STONE);
  gb.box(0, 1.1, 0, 0.95, 0.95, 0.75, WHITE);
  gb.box(0, 1.05, 0.36, 0.55, 0.6, 0.04, 0x30343c);
  // A pitched roof of red tile.
  gb.quad([-0.6, 1.55, 0.5], [0.6, 1.55, 0.5], [0.6, 1.95, 0], [-0.6, 1.95, 0], 0xa8402a);
  gb.quad([0.6, 1.55, -0.5], [-0.6, 1.55, -0.5], [-0.6, 1.95, 0], [0.6, 1.95, 0], 0xa8402a, 0.85);
  gb.tri([-0.48, 1.58, 0.38], [-0.48, 1.58, -0.38], [-0.48, 1.9, 0], WHITE);
  gb.tri([0.48, 1.58, -0.38], [0.48, 1.58, 0.38], [0.48, 1.9, 0], WHITE);
  gb.box(0, 0.98, 0.3, 0.06, 0.16, 0.06, 0xfff0b0);
  const cols = [0xe83a5a, 0xf2c21a, 0xf4f0f4, 0xe8702a];
  for (let k = 0; k < 4; k++) gb.box(-0.45 + k * 0.3, 0.72, 0.42, 0.14, 0.1, 0.14, cols[(seed + k) % cols.length]);
}

/** A string of small prayer flags between two posts (`a`, `b`: the tops of the posts). */
export function flagLine(gb: GB, a: P3, b: P3, groundA: number, groundB: number, seed: number): void {
  beam(gb, { x: a.x, y: groundA - 0.3, z: a.z }, a, 0.14, WOOD);
  beam(gb, { x: b.x, y: groundB - 0.3, z: b.z }, b, 0.14, WOOD);
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const n = Math.max(4, Math.round(len / 0.8));
  const pts = rope(gb, a, b, Math.min(2.2, len * 0.06), 0.03, 0x5a5048, n);
  const cols = [0x2a5ad0, 0xf4f2ee, 0xd83a2a, 0x2a9a4a, 0xf2c21a];
  const ux = (b.x - a.x) / (len || 1);
  const uz = (b.z - a.z) / (len || 1);
  for (let k = 1; k < pts.length - 1; k++) {
    const p = pts[k];
    const c = cols[(k + seed) % cols.length];
    const w = 0.17;
    const q0: [number, number, number] = [p.x - ux * w, p.y, p.z - uz * w];
    const q1: [number, number, number] = [p.x + ux * w, p.y, p.z + uz * w];
    const q2: [number, number, number] = [p.x + ux * w, p.y - 0.42, p.z + uz * w];
    const q3: [number, number, number] = [p.x - ux * w, p.y - 0.42, p.z - uz * w];
    gb.quadW(q0, q1, q2, q3, c);
    gb.quadW(q1, q0, q3, q2, c, 0.85);
  }
}

/** A lay-by over the drop: gravel, a rail along the edge, a bench, a viewing telescope and a sign. */
export function viewpoint(gb: GB, at: (lx: number, lz: number) => P3, ground: (lx: number, lz: number) => number): void {
  // The gravel, draped over the ground on a 6 × 3 grid (local x along the road, z out to the edge).
  const W = 14;
  const D = 6;
  const lift = 0.07;
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 3; j++) {
      const p = (u: number, v: number): [number, number, number] => {
        const q = at(-W / 2 + (u / 6) * W, (v / 3) * D);
        return [q.x, ground(-W / 2 + (u / 6) * W, (v / 3) * D) + lift, q.z];
      };
      gb.quadW(p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), 0x9a8e78, 0.94 + 0.06 * ((i + j) % 2));
    }
  // The rail along the far edge.
  for (let k = 0; k <= 7; k++) {
    const lx = -W / 2 + (k / 7) * W;
    const p = at(lx, D);
    const y = ground(lx, D);
    beam(gb, { x: p.x, y: y - 0.2, z: p.z }, { x: p.x, y: y + 1.05, z: p.z }, 0.12, WOOD);
    if (k < 7) {
      const lx2 = -W / 2 + ((k + 1) / 7) * W;
      const q = at(lx2, D);
      const y2 = ground(lx2, D);
      beam(gb, { x: p.x, y: y + 1.0, z: p.z }, { x: q.x, y: y2 + 1.0, z: q.z }, 0.09, WOOD);
      beam(gb, { x: p.x, y: y + 0.55, z: p.z }, { x: q.x, y: y2 + 0.55, z: q.z }, 0.07, WOOD);
    }
  }
  // A bench facing the view.
  const bp = at(-3, D - 1.6);
  const by = ground(-3, D - 1.6);
  const back = at(-3, D - 2.0);
  const rot = Math.atan2(bp.x - back.x, bp.z - back.z);
  gb.at(bp.x, by, bp.z, rot);
  gb.box(0, 0.45, 0, 1.8, 0.08, 0.45, WOOD);
  gb.box(0, 0.75, -0.22, 1.8, 0.4, 0.06, WOOD);
  for (const x of [-0.75, 0.75]) gb.box(x, 0.22, 0, 0.08, 0.45, 0.4, WOOD_DARK);
  // A coin telescope on its post.
  const tp = at(3, D - 1.2);
  gb.at(tp.x, ground(3, D - 1.2), tp.z, rot);
  gb.box(0, 0.6, 0, 0.12, 1.2, 0.12, STEEL);
  gb.box(0, 1.3, 0.1, 0.24, 0.26, 0.55, 0x3a6a8a);
  gb.box(0, 1.34, 0.42, 0.16, 0.16, 0.12, DARK);
  // The sign: a board on two legs at the road end of the lay-by.
  const sp = at(-W / 2 + 0.5, 0.8);
  gb.at(sp.x, ground(-W / 2 + 0.5, 0.8), sp.z, rot + Math.PI / 2);
  for (const x of [-0.5, 0.5]) gb.box(x, 0.8, 0, 0.08, 1.6, 0.08, WOOD_DARK);
  gb.box(0, 1.55, 0, 1.4, 0.7, 0.06, 0x2a5a3a);
  gb.box(0, 1.55, 0.04, 0.5, 0.18, 0.02, WHITE);
}

/** A big mountain lodge: a stone ground floor, a timber storey over it with a
 *  balcony, a steep roof and a chimney; `drop` is how far the ground falls
 *  away under its lowest corner (the stone runs down to it). */
export function lodge(gb: GB, x: number, y: number, z: number, rot: number, drop: number, night: boolean): void {
  gb.at(x, y, z, rot);
  const W = 15;
  const D = 10;
  gb.box(0, (2.6 - drop) / 2, 0, W, 2.6 + drop, D, 0x7e7a72);
  gb.box(0, 4.6, 0, W - 0.2, 4, D - 0.2, 0x8a5a36);
  // The roof: steep, overhanging, with stone-grey shingles.
  const r = 0x4a4a4e;
  const e = 6.6;
  const ridge = 11.2;
  const ov = 1.2;
  gb.quad([-W / 2 - ov, e, D / 2 + ov], [W / 2 + ov, e, D / 2 + ov], [W / 2 + ov, ridge, 0], [-W / 2 - ov, ridge, 0], r);
  gb.quad([W / 2 + ov, e, -D / 2 - ov], [-W / 2 - ov, e, -D / 2 - ov], [-W / 2 - ov, ridge, 0], [W / 2 + ov, ridge, 0], r, 0.82);
  gb.tri([-W / 2 + 0.1, e, D / 2], [-W / 2 + 0.1, e, -D / 2], [-W / 2 + 0.1, ridge - 0.4, 0], 0x7a4e2e);
  gb.tri([W / 2 - 0.1, e, -D / 2], [W / 2 - 0.1, e, D / 2], [W / 2 - 0.1, ridge - 0.4, 0], 0x7a4e2e);
  gb.box(4.5, 10.5, -1.5, 1.1, 3.2, 1.1, 0x6e6a64);
  // Windows, lit at night, and the door.
  const win = night ? 0xffd890 : 0x2a3440;
  for (let k = -2; k <= 2; k++) {
    gb.box(k * 2.8, 4.9, D / 2 - 0.02, 1.2, 1.5, 0.08, win);
    gb.box(k * 2.8, 1.5, D / 2 + 0.02, 1.0, 1.1, 0.08, k === 0 ? WOOD_DARK : win);
  }
  gb.box(0, 1.2, D / 2 + 0.04, 1.3, 2.3, 0.08, WOOD_DARK);
  // The balcony along the front.
  gb.box(0, 2.85, D / 2 + 0.8, W - 1, 0.18, 1.6, WOOD);
  gb.box(0, 3.45, D / 2 + 1.55, W - 1, 0.1, 0.1, WOOD);
  for (let k = 0; k <= 12; k++) gb.box(-W / 2 + 0.5 + k * ((W - 1) / 12), 3.15, D / 2 + 1.55, 0.08, 0.6, 0.08, WOOD_DARK);
  // A pile of logs by the wall.
  for (let k = 0; k < 3; k++) gb.box(-W / 2 - 0.6, 0.3 + k * 0.4, -2 + k * 0.2, 0.9, 0.36, 3, 0x7a5a3a);
}

/** A lattice tower of the cable car: four legs tapering to a cross-arm at `top`. */
export function cableTower(gb: GB, x: number, ground: number, z: number, top: number, rot: number): void {
  const ca = Math.cos(rot);
  const sa = Math.sin(rot);
  const w = (lx: number, y: number, lz: number): P3 => ({ x: x + lx * ca + lz * sa, y, z: z - lx * sa + lz * ca });
  const foot = 2.2;
  const head = 0.7;
  for (const [i, j] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ])
    beam(gb, w(i * foot, ground - 0.5, j * foot), w(i * head, top, j * head), 0.22, STEEL);
  // Braces every few metres.
  for (let y = ground + 3; y < top - 1; y += 4) {
    const t = (y - ground) / (top - ground);
    const s = foot + (head - foot) * t;
    beam(gb, w(-s, y, -s), w(s, y, s), 0.1, STEEL);
    beam(gb, w(s, y, -s), w(-s, y, s), 0.1, STEEL);
  }
  // The cross-arm carrying both cables, and the sheaves.
  beam(gb, w(-3.4, top, 0), w(3.4, top, 0), 0.4, 0x5a5e64);
  for (const lx of [-3, 3]) beam(gb, w(lx, top + 0.1, -0.8), w(lx, top + 0.1, 0.8), 0.3, 0x3a3e44);
}

/** A cable car station: a concrete hall open on the cable's side, with a roof. */
export function cableStation(gb: GB, x: number, y: number, z: number, rot: number, drop: number): void {
  gb.at(x, y, z, rot);
  gb.box(0, (-drop + 1) / 2, 0, 11, 1 + drop, 9, 0x8e8c86);
  gb.box(0, 4, -3.5, 11, 6, 2, 0xb8b4aa);
  for (const lx of [-5.2, 5.2]) gb.box(lx, 4, 0.5, 0.6, 6, 6, 0xb8b4aa);
  gb.box(0, 7.3, 0, 12.4, 0.6, 10.4, 0x5a5e64);
  gb.box(0, 4.2, 2, 8, 0.9, 0.9, 0x3a3e44);
  gb.box(0, 5.5, -2.6, 4, 0.8, 0.1, 0xd83a2a);
}

/** One cabin of the cable car (local origin at the cable; it hangs below). */
export function cabinGeometry(hex: number): THREE.BufferGeometry {
  const gb = new GB();
  gb.at(0, 0, 0, 0);
  gb.box(0, -0.9, 0, 0.12, 1.8, 0.12, DARK);
  gb.box(0, -0.1, 0, 0.5, 0.3, 0.9, DARK);
  gb.box(0, -2.9, 0, 2.2, 2.2, 2.4, hex);
  gb.box(0, -2.6, 0, 2.24, 0.9, 2.1, 0x3a4a5a);
  gb.box(0, -1.75, 0, 2.3, 0.12, 2.5, WHITE);
  return gb.geometry()!;
}

/** A rope footbridge between two banks: sagging deck planks, hand ropes and end posts. */
export function footbridge(gb: GB, a: P3, b: P3): void {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const ux = (b.x - a.x) / len;
  const uz = (b.z - a.z) / len;
  const sx = -uz;
  const sz = ux;
  const half = 0.7;
  const sag = len * 0.08;
  const n = Math.max(6, Math.round(len / 1.2));
  const at = (t: number, side: number, up: number): P3 => ({ x: a.x + (b.x - a.x) * t + sx * side, y: a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t) + up, z: a.z + (b.z - a.z) * t + sz * side });
  for (let k = 0; k < n; k++) {
    const t0 = (k + 0.1) / n;
    const t1 = (k + 0.9) / n;
    const p = (t: number, s: number): [number, number, number] => {
      const q = at(t, s, 0);
      return [q.x, q.y, q.z];
    };
    gb.quadW(p(t0, -half), p(t0, half), p(t1, half), p(t1, -half), 0x8a6a46, 0.9 + 0.1 * (k % 2));
    gb.quadW(p(t0, half), p(t0, -half), p(t1, -half), p(t1, half), 0x5a4430);
  }
  for (const side of [-half, half]) {
    for (let k = 0; k < n; k++) beam(gb, at(k / n, side, 1.0), at((k + 1) / n, side, 1.0), 0.05, ROPE);
    for (let k = 1; k < n; k++) beam(gb, at(k / n, side, 0), at(k / n, side, 1.0), 0.03, ROPE);
    for (const t of [0, 1]) {
      const g = at(t, side * 1.4, 0);
      beam(gb, { x: g.x, y: g.y - 1.2, z: g.z }, { x: g.x, y: g.y + 1.4, z: g.z }, 0.22, WOOD_DARK);
    }
  }
}

/** Terraced tea (or coffee) bushes, rows along the slope's contours: `spots` are the bushes. */
export function terraceRows(gb: GB, spots: P3[], seed: number): void {
  let k = seed;
  for (const p of spots) {
    k = (k * 1103515245 + 12345) & 0x7fffffff;
    const g = 0x3a7a2e + ((k >> 8) % 3) * 0x060a02;
    gb.at(p.x, p.y, p.z, (k % 628) / 100);
    gb.box(0, 0.45, 0, 1.3, 0.9, 1.1, g, 0x5a9a38);
  }
}

/** A tall lattice radio mast with red lights and a hut at its foot. */
export function mast(gb: GB, x: number, y: number, z: number, h: number): void {
  const legs = [0, 2.094, 4.189].map((a) => ({ c: Math.cos(a), s: Math.sin(a) }));
  const at = (l: { c: number; s: number }, t: number): P3 => {
    const r = 1.6 * (1 - t) + 0.35 * t;
    return { x: x + l.c * r, y: y + t * h, z: z + l.s * r };
  };
  for (const l of legs) beam(gb, at(l, 0), at(l, 1), 0.16, 0xd8d6d0);
  for (let t = 0.06; t < 1; t += 0.08)
    for (let k = 0; k < 3; k++) beam(gb, at(legs[k], t), at(legs[(k + 1) % 3], t + 0.04), 0.07, t % 0.16 < 0.08 ? 0xd83a2a : 0xe8e6e0);
  gb.at(x, y + h, z, 0);
  gb.box(0, 0.4, 0, 0.5, 0.8, 0.5, 0xff3020);
  gb.at(x + 4, y, z, 0.3);
  gb.box(0, 1.2, 0, 3, 2.4, 2.4, 0x9a968e);
  gb.box(0, 2.5, 0, 3.4, 0.2, 2.8, 0x4a4c50);
}

/** A white-domed observatory with its slit and a low building beside it. */
export function observatory(gb: GB, x: number, y: number, z: number, rot: number): void {
  gb.at(x, y, z, rot);
  gb.cylinder(0, 0, 5, -1.5, 6, 0xe6e4de, 0, 0xe6e4de, 16);
  // The dome: rings narrowing to the top.
  const rings = 5;
  for (let k = 0; k < rings; k++) {
    const a0 = (k / rings) * (Math.PI / 2);
    const a1 = ((k + 1) / rings) * (Math.PI / 2);
    const r0 = 5.2 * Math.cos(a0);
    const r1 = 5.2 * Math.cos(a1);
    const y0 = 6 + 5.2 * Math.sin(a0);
    const y1 = 6 + 5.2 * Math.sin(a1);
    for (let s = 0; s < 16; s++) {
      const b0 = (s / 16) * Math.PI * 2;
      const b1 = ((s + 1) / 16) * Math.PI * 2;
      const slit = s === 4;
      const hex = slit ? 0x2a2e34 : 0xf2f2ee;
      gb.quad([Math.cos(b0) * r0, y0, Math.sin(b0) * r0], [Math.cos(b1) * r0, y0, Math.sin(b1) * r0], [Math.cos(b1) * r1, y1, Math.sin(b1) * r1], [Math.cos(b0) * r1, y1, Math.sin(b0) * r1], hex, 0.86 + 0.14 * Math.cos(b0 - 0.8));
    }
  }
  gb.box(9, 1.2, 0, 7, 4, 5, 0xd8d4ca);
  gb.box(9, 3.3, 0, 7.4, 0.25, 5.4, 0x5a5e64);
}

/** Rock spilled down a slope and over the road's edge (landslide scree). */
export function scree(gb: GB, rocks: { x: number; y: number; z: number; s: number; rot: number }[], hex: number): void {
  for (const r of rocks) {
    gb.at(r.x, r.y, r.z, r.rot);
    gb.box(0, r.s * 0.3, 0, r.s, r.s * 0.7, r.s * 0.8, hex, hex + 0x0a0a0a);
  }
}

/** A red-edged warning triangle on a post (falling rocks, landslide). */
export function warningSign(gb: GB, x: number, y: number, z: number, rot: number): void {
  gb.at(x, y, z, rot);
  gb.box(0, 1.05, 0, 0.08, 2.1, 0.08, STEEL);
  gb.tri([-0.55, 1.9, 0.05], [0.55, 1.9, 0.05], [0, 2.85, 0.05], 0xd02a1e);
  gb.tri([-0.4, 1.99, 0.07], [0.4, 1.99, 0.07], [0, 2.68, 0.07], WHITE);
  // Falling rocks: a few dark lumps.
  gb.box(0.08, 2.12, 0.09, 0.12, 0.1, 0.02, DARK);
  gb.box(-0.08, 2.3, 0.09, 0.09, 0.09, 0.02, DARK);
  gb.box(0.02, 2.46, 0.09, 0.07, 0.07, 0.02, DARK);
  gb.tri([0.55, 1.9, -0.05], [-0.55, 1.9, -0.05], [0, 2.85, -0.05], 0x9a9a9a);
}

// ------------------------------------------------------------------ animals

/** A llama-like pack animal: long neck, banana ears. */
export function llamaGeometry(hex: number): THREE.BufferGeometry {
  const gb = new GB();
  gb.at(0, 0, 0, 0);
  gb.box(0, 1.05, 0, 0.55, 0.6, 1.2, hex);
  gb.box(0, 1.65, 0.55, 0.26, 0.9, 0.28, hex);
  gb.box(0, 2.08, 0.72, 0.24, 0.26, 0.42, hex);
  for (const x of [-0.08, 0.08]) gb.box(x, 2.3, 0.62, 0.06, 0.2, 0.06, hex);
  gb.box(0, 2.06, 0.94, 0.14, 0.12, 0.06, DARK);
  for (const x of [-0.18, 0.18]) for (const z of [-0.45, 0.45]) gb.box(x, 0.4, z, 0.12, 0.8, 0.12, hex);
  gb.box(0, 1.15, -0.62, 0.12, 0.22, 0.1, hex);
  return gb.geometry()!;
}

/** A mountain goat: stocky, beard and backswept horns. */
export function goatGeometry(hex: number): THREE.BufferGeometry {
  const gb = new GB();
  gb.at(0, 0, 0, 0);
  gb.box(0, 0.62, 0, 0.4, 0.42, 0.85, hex);
  gb.box(0, 0.9, 0.48, 0.22, 0.26, 0.3, hex);
  gb.box(0, 0.7, 0.6, 0.06, 0.16, 0.06, DARK);
  for (const x of [-0.07, 0.07]) gb.box(x, 1.12, 0.4, 0.05, 0.26, 0.05, 0x3a342c);
  for (const x of [-0.13, 0.13]) for (const z of [-0.3, 0.3]) gb.box(x, 0.22, z, 0.09, 0.44, 0.09, hex);
  return gb.geometry()!;
}

/** One wing of a big soaring bird (hinged at the body: flapped by turning it). */
export function soarWing(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  // A long, broad wing with splayed tips, dark with a pale band.
  const p = [0, 0, 0.45, 2.6, 0, 0.2, 2.6, 0, -0.35, 0, 0, 0.45, 2.6, 0, -0.35, 0, 0, -0.4, 2.6, 0, 0.2, 3.2, 0, -0.05, 2.6, 0, -0.35];
  const d = [0.12, 0.12, 0.13];
  const w = [0.78, 0.78, 0.76];
  const c = [...d, ...d, ...w, ...d, ...w, ...d, ...d, ...d, ...d];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((p.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

export function soarBody(): THREE.BufferGeometry {
  const gb = new GB();
  gb.at(0, 0, 0, 0);
  gb.box(0, 0, 0, 0.36, 0.3, 1.1, 0x1e1e22);
  gb.box(0, 0.04, 0.5, 0.26, 0.2, 0.2, 0xe8e6e0);
  gb.box(0, 0.02, 0.68, 0.14, 0.14, 0.2, 0x9a6a5a);
  gb.box(0, -0.02, -0.7, 0.5, 0.04, 0.4, 0x1e1e22);
  return gb.geometry()!;
}

// ------------------------------------------------------------------ water and cloud

/**
 * A stream draped over the ground: uv.x across it, uv.y its travel time down
 * (so streaks race down the falls and dawdle where it runs); aFlow is its
 * steepness, its foam and how near the spring it is.
 */
export function waterfallMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...retroUniforms },
    vertexShader: /* glsl */ `
      attribute vec3 aFlow;
      varying vec2 vUv;
      varying vec3 vFlow;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vFlow = aFlow;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader:
      retroCommon +
      /* glsl */ `
      uniform float uTime;
      uniform vec3 uAmbient;
      varying vec2 vUv;
      varying vec3 vFlow;
      varying vec3 vWorld;
      float h(float x) { return fract(sin(x * 91.7) * 43758.5); }
      void main() {
        float steep = vFlow.x;
        float foam = vFlow.y;
        // Strands across the water, each running at its own pace.
        float col = floor(vUv.x * 9.0);
        float run = fract(vUv.y * (0.9 + h(col) * 0.5) - uTime * (0.9 + h(col + 5.0) * 0.4) + h(col + 3.0));
        float streak = smoothstep(0.45, 0.9, run) * (0.55 + 0.45 * h(col + 7.0));
        float churn = smoothstep(0.3, 0.9, fract(vUv.y * 2.3 - uTime * 1.7 + h(col + 11.0) * 3.0));
        float white = clamp(max(foam * (0.6 + 0.4 * churn), steep * (0.5 + 0.25 * churn) + streak * (0.35 + 0.65 * steep)), 0.0, 1.0);
        vec3 clear = vec3(0.34, 0.5, 0.54);
        vec3 water = mix(clear, vec3(0.97, 0.99, 1.0), white);
        vec3 c = water * (uSunColor * 0.7 + uAmbient * 0.7);
        vec3 V = vWorld - cameraPosition;
        float dist = length(V);
        c = mix(c, fogColorFor(V / max(dist, 0.01)), fogAmount(dist, vWorld.y));
        c = cloudOver(c, vWorld, dist);
        // Ragged banks, a trickle at the spring.
        float bank = 0.12 + 0.1 * h(floor(vUv.y * 6.0) + col * 0.1);
        float edge = smoothstep(0.0, bank, vUv.x) * smoothstep(1.0, 1.0 - bank, vUv.x);
        float a = mix(0.5, 0.92, white) * edge * (1.0 - vFlow.z * 0.8);
        gl_FragColor = vec4(c, a);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -8,
  });
}

/** Wisps of cloud: soft billboards, as bright as the cloud they come from. */
export function wispMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...retroUniforms },
    vertexShader: /* glsl */ `
      attribute vec4 aWisp; // x, y, z: centre; w: alpha
      attribute float aSize;
      varying vec2 vUv;
      varying float vA;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vA = aWisp.w;
        // Face the camera: spread the quad along the view's right and up.
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 w = aWisp.xyz + (right * position.x * 1.8 + up * position.y * 0.8) * aSize;
        vWorld = w;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader:
      retroCommon +
      /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vA;
      varying vec3 vWorld;
      void main() {
        vec2 d = vUv - 0.5;
        float r = dot(d, d) * 4.0;
        if (r > 1.0) discard;
        float above = smoothstep(uCloudTop - 10.0, uCloudTop + 10.0, cameraPosition.y);
        vec3 c = mix(uCloudShade, uCloudLit, above * 0.6 + 0.2);
        float near = smoothstep(2.0, 9.0, length(vWorld - cameraPosition));
        gl_FragColor = vec4(c, vA * pow(1.0 - r, 1.6) * near * 0.55);
      }`,
    transparent: true,
    depthWrite: false,
  });
}
