// The HAYATE RS: a modern restomod of a 90s mid-engine coupe. Its shape is too
// particular for the garage's shared loft, so it is sculpted here: feature
// lines from tail to nose, a black canopy sunk between raised rear wings, a
// bridge spoiler, flip-up lamps, a full-width tail light and its own wheels.
//
// Everything lands in the same named parts as the other cars, so it dents,
// loses panels and breaks lamps like them.

import * as THREE from 'three';
import { Mesher, v } from './geom';
import type { UV, V } from './geom';
import type { PartName, Ctx } from './model';
import type { P2 } from './specs';
import { FLOOR, WHEEL_Y, WHEEL_Z, pchip } from './shape';
import { ATLAS_H, ATLAS_W, RECT } from './paint';

const BLACK = 0x0b0c10;
/** Gloss black of the roof and pillars, a shade up so its form still reads. */
const CANOPY = 0x14161d;
const CARBON = 0x1c1e24;
const PAN = 0x4a4e57;
const CHROME = 0xc9ced8;
const RED = 0x9d1512;
const LAMP = 0xeaf2ff;

const NOSE = 2.06;
const TAIL = -2.17;
/** Radius of the wheel openings: tight round the tyre. */
const ARCH = 0.385;
/** Where the canopy starts and ends. */
const CAB0 = -1.55;
const CAB1 = 1.02;
const POP_ANGLE = -0.32;

const clamp = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (t: number) => clamp(t) * clamp(t) * (3 - 2 * clamp(t));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// ------------------------------------------------------------------ the lines

/** Stations the lines are drawn through, tail to nose. */
const Z = [-2.17, -1.9, -1.55, -1.25, -0.9, -0.6, -0.2, 0.3, 0.75, 1.02, 1.27, 1.55, 1.8, 1.95, 2.06];
const curve = (values: number[]) => {
  const keys = Z.map((z, i) => [z, values[i]]);
  return (z: number) => pchip(keys, 1, z);
};

// The shoulder is the widest line; the lower side hangs from it.
const shoulderX = curve([0.86, 0.94, 0.975, 0.985, 0.95, 0.895, 0.862, 0.862, 0.885, 0.925, 0.955, 0.935, 0.892, 0.86, 0.805]);
const shoulderY = curve([0.2, 0.225, 0.24, 0.245, 0.23, 0.21, 0.185, 0.165, 0.16, 0.165, 0.175, 0.12, 0.022, -0.045, -0.11]);
const sillY = curve([-0.27, -0.33, -0.37, -0.37, -0.37, -0.37, -0.37, -0.37, -0.37, -0.37, -0.37, -0.37, -0.37, -0.36, -0.34]);
const rockerY = curve([-0.2, -0.26, -0.29, -0.29, -0.29, -0.29, -0.29, -0.29, -0.29, -0.29, -0.29, -0.29, -0.29, -0.3, -0.3]);
// The door scallop: it opens out from behind the front wheel into the intake.
const scallopLo = curve([-0.12, -0.12, -0.12, -0.12, -0.16, -0.2, -0.2, -0.17, -0.13, -0.13, -0.13, -0.14, -0.19, -0.23, -0.26]);
const scallopHi = curve([0.02, 0.04, 0.05, 0.06, 0.11, 0.15, 0.105, 0.035, -0.03, -0.035, -0.03, -0.045, -0.095, -0.135, -0.17]);
// The top: wing crests, the edge inboard of them, and the deck between.
const crestX = curve([0.775, 0.835, 0.862, 0.86, 0.845, 0.82, 0.815, 0.82, 0.822, 0.822, 0.815, 0.8, 0.775, 0.755, 0.71]);
const crestY = curve([0.47, 0.455, 0.4, 0.372, 0.345, 0.305, 0.275, 0.255, 0.245, 0.245, 0.248, 0.19, 0.085, 0.015, -0.065]);
const innerY = curve([0.47, 0.452, 0.39, 0.355, 0.335, 0.3, 0.273, 0.253, 0.243, 0.235, 0.235, 0.173, 0.075, 0.005, -0.07]);
const midX = curve([0.47, 0.53, 0.55, 0.45, 0.4, 0.37, 0.36, 0.36, 0.36, 0.36, 0.36, 0.35, 0.34, 0.33, 0.31]);
const midY = curve([0.255, 0.265, 0.286, 0.3, 0.3, 0.29, 0.27, 0.25, 0.23, 0.217, 0.187, 0.133, 0.058, -0.003, -0.075]);
const centreY = curve([0.26, 0.27, 0.29, 0.31, 0.31, 0.3, 0.28, 0.26, 0.24, 0.225, 0.182, 0.128, 0.058, -0.003, -0.075]);

/** Height of the wheel opening at z, or -inf away from the wheels. */
function arch(z: number): number {
  for (const wz of WHEEL_Z) {
    const d = z - wz;
    if (Math.abs(d) < ARCH) return WHEEL_Y + Math.sqrt(ARCH * ARCH - d * d);
  }
  return -Infinity;
}

/** How deep the door is pressed in: deepest at the intake mouth, then flush. */
const scallop = (z: number) => (z < -0.587 || z > 0.75 ? 0 : 0.125 * smooth((0.75 - z) / 1.05));
/** The sunken channel down the bonnet, open at its rear end. */
const channel = (z: number) => 0.05 * smooth((z - 1.08) / 0.12) * smooth((1.75 - z) / 0.5);

/**
 * Half a cross-section, from the middle of the floor out, up and back to the
 * centreline. Indices 3 sill, 4 rocker, 5-8 the scallop, 9 shoulder, 10 crest,
 * 11 inner edge, 12 deck, 13 centre.
 */
function ring(z: number): P2[] {
  const x = shoulderX(z);
  const top = shoulderY(z);
  const cut = arch(z);
  const up = (y: number) => Math.min(Math.max(y, cut), top - 0.012);
  const low = up(sillY(z));
  const lo = scallopLo(z);
  const hi = Math.min(scallopHi(z), top - 0.02);
  const step = Math.min(0.05, (hi - lo) * 0.3);
  const d = scallop(z);
  const cx = crestX(z);
  const dip = channel(z);
  return [
    [0, FLOOR],
    [0.56, FLOOR],
    [0.56, low],
    [x - 0.065, low],
    [x - 0.035, up(rockerY(z))],
    [x - 0.012, up(lo)],
    [x - 0.008 - d, up(lo + step)],
    [x - 0.004 - d, up(hi - step * 0.6)],
    [x, up(hi)],
    [x + 0.004, top],
    [cx, crestY(z)],
    [cx - 0.13, innerY(z)],
    [midX(z), midY(z) - dip],
    [0, centreY(z) - dip],
  ];
}

/** Rounds the nose and tail in plan view and rakes the faces back. */
function warp(x: number, y: number, z: number): number {
  const front = smooth((z - 1.65) / 0.41);
  const back = smooth((-1.75 - z) / 0.42);
  const bell = smooth(1 - Math.abs(z + 0.48) / 0.5);
  const lean = bell * (y <= 0.1 ? Math.max(y, -0.25) : Math.max(0, (0.1 * (0.24 - y)) / 0.14));
  return z - 0.5 * lean + front * (0.07 - 0.12 * clamp((Math.abs(x) - 0.42) / 0.34) - 0.3 * Math.max(0, y + 0.15)) - back * (0.05 * (1 - (x / 0.95) ** 2) - 0.22 * Math.max(0, -0.08 - y));
}
/** Where the end faces are split across, as fractions of their half-width. */
const CUTS = [-1, -0.73, -0.55, -0.37, -0.18, 0, 0.18, 0.37, 0.55, 0.73, 1];
/** A point of the bodywork. */
const P = (x: number, y: number, z: number): V => v(x, y, warp(x, y, z));

/** Height of the top surface at (x, z). */
function topY(x: number, z: number): number {
  const R = ring(z);
  const a = Math.abs(x);
  for (let k = 10; k < 13; k++) if (a >= R[k + 1][0]) return mix(R[k + 1][1], R[k][1], clamp((a - R[k + 1][0]) / Math.max(1e-4, R[k][0] - R[k + 1][0])));
  return R[13][1];
}
/** Half-width of the flank at (z, y). */
function sideX(z: number, y: number): number {
  const R = ring(z);
  for (let k = 3; k < 10; k++) if (y <= R[k + 1][1]) return mix(R[k][0], R[k + 1][0], clamp((y - R[k][1]) / Math.max(1e-4, R[k + 1][1] - R[k][1])));
  return R[10][0];
}

function stations(extra: number[], from: number, to: number, fine: number): number[] {
  const sorted = [...new Set([...Z, ...extra])].filter((z) => z >= from && z <= to).sort((a, b) => a - b);
  const out = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const a = out[out.length - 1];
    const b = sorted[i];
    if (b - a < 0.02 && i < sorted.length - 1) continue;
    const n = Math.ceil((b - a) / fine);
    for (let k = 1; k <= n; k++) out.push(a + ((b - a) * k) / n);
  }
  return out;
}

/**
 * A point that swells the panel between shoulder and crest, so the wings are
 * round in section. It dies away at nose and tail, where the end faces join.
 */
function swell(R: P2[], z: number): P2 {
  const k = smooth((z - TAIL) / 0.4) * smooth((NOSE - z) / 0.4);
  return [mix(R[9][0], R[10][0], 0.45) + 0.026 * k, mix(R[9][1], R[10][1], 0.45) + 0.013 * k];
}

// ------------------------------------------------------------------ canopy

const CZ = [CAB0, -1.2, -0.9, -0.5, -0.1, 0.3, 0.7, CAB1];
const ccurve = (values: number[]) => {
  const keys = CZ.map((z, i) => [z, values[i]]);
  return (z: number) => pchip(keys, 1, z);
};
const baseX = ccurve([0.5, 0.56, 0.645, 0.745, 0.795, 0.815, 0.795, 0.72]);
const baseY = ccurve([0.287, 0.34, 0.335, 0.29, 0.266, 0.25, 0.243, 0.232]);
const edgeX = ccurve([0.42, 0.43, 0.455, 0.5, 0.525, 0.535, 0.6, 0.675]);
const edgeY = ccurve([0.288, 0.425, 0.515, 0.6, 0.618, 0.575, 0.42, 0.233]);
const peakY = ccurve([0.292, 0.46, 0.56, 0.648, 0.668, 0.622, 0.465, 0.226]);

/** A point up the side of the glasshouse, t from belt to roof edge. */
function cabSide(z: number, t: number, s: number, proud = 0): V {
  return v((mix(baseX(z), edgeX(z), t) + Math.sin(t * Math.PI) * 0.028 + proud) * s, mix(baseY(z), edgeY(z), t), z);
}
/** A point across the top of it, u from -1 (right) to 1 (left). */
function cabTop(z: number, u: number, proud = 0): V {
  return v(edgeX(z) * u, mix(peakY(z), edgeY(z), u * u) + proud, z);
}

// ------------------------------------------------------------------ panel gaps

/** The headlamp lid: inner and outer edge, hinge and front edge. */
const LID = [0.47, 0.685, 1.56, 1.85] as const;
const [LX0, LX1, LZ0, LZ1] = LID;

/**
 * The shut lines, for the painter, as they land on the finished body: along the
 * flanks in (z, y), and across the top in (z, x).
 */
export function hayateGaps(): { side: P2[][]; top: P2[][] } {
  const along = (pts: P2[], at: (a: number, b: number) => P2): P2[] =>
    pts.slice(1).flatMap(([a1, b1], i) => Array.from({ length: 9 }, (_, k) => at(mix(pts[i][0], a1, k / 8), mix(pts[i][1], b1, k / 8))));
  const flank = (pts: P2[]) => along(pts, (z, y) => [warp(sideX(z, y), y, z), y]);
  const top = (pts: P2[]) => along(pts, (z, x) => [warp(x, topY(x, z), z), x]);
  const cap = Array.from({ length: 13 }, (_, i): P2 => [-0.92 + Math.cos((i / 12) * Math.PI * 2) * 0.058, 0.235 + Math.sin((i / 12) * Math.PI * 2) * 0.058]);
  const lid: P2[] = [[LZ0, LX0], [LZ0, LX1], [LZ1, LX1 - 0.02], [LZ1, LX0 + 0.015], [LZ0, LX0]];
  const mirror = (pts: P2[]) => pts.map(([z, x]): P2 => [z, -x]);
  // The bonnet's sides run into the lids and its nose edge leaves from their
  // front corners, so no line crosses a lamp.
  const lead: P2[] = [[1.04, 0.66], [LZ0, LX1]];
  const tail: P2[] = [[LZ1, LX1 - 0.02], [2.02, 0.73]];
  return {
    side: [
      // Door, the rear wing's edge above the intake, handle and fuel cap.
      flank([[0.8, 0.228], [0.74, 0.05], [0.71, -0.14], [0.66, -0.27], [-0.34, -0.27], [-0.5, -0.215]]),
      flank([[-0.56, 0.285], [-0.59, 0.175]]),
      flank([[-0.24, 0.215], [-0.42, 0.22]]),
      flank(cap),
    ],
    top: [
      top(lid),
      top(mirror(lid)),
      top(lead),
      top(mirror(lead)),
      top(tail),
      top(mirror(tail)),
      top([[LZ1, LX0 + 0.015], [LZ1 + 0.03, 0.2], [LZ1 + 0.03, -0.2], [LZ1, -LX0 - 0.015]]),
    ],
  };
}

// ------------------------------------------------------------------ helpers

const uvPx = (x: number, y: number): UV => [x / ATLAS_W, 1 - y / ATLAS_H];
type Box = { x: number; y: number; w: number; h: number };
const rectUv = (r: Box, u: number, t: number): UV => uvPx(r.x + u * r.w, r.y + t * r.h);

export interface Kit {
  c: Ctx;
  glass: (name: PartName) => Mesher;
  painted: (c: Ctx, m: Mesher, p: [V, V, V, V], inside: V) => void;
}

export interface Built {
  /** Flip-up lamp pods and the line each swings about. */
  pops: { name: PartName; hinge: V }[];
  popAngle: number;
  /** Glowing faces: headlamps (with the pods open), tail lamps under braking and running. */
  head: THREE.BufferGeometry[];
  tailBright: THREE.BufferGeometry[];
  tailDim: THREE.BufferGeometry[];
  /** The middle of the tail pipes (for the light their fire throws) and each mouth. */
  exhaust: V;
  pipes: V[];
}

/** Where the four tail pipes end, side by side in pairs. */
export const PIPE_X = [-0.625, -0.495, 0.495, 0.625];
export const PIPE_Y = -0.172;
const pipeMouth = (x: number) => v(x, PIPE_Y, warp(x, PIPE_Y, TAIL) - 0.075);

/** A trapezoid on the nose (dir 1) or tail (-1), following its curve. */
interface Patch {
  x0: number;
  x1: number;
  /** Bottom and top at x0, then at x1. */
  y: [number, number, number, number];
}
function patch(m: Mesher, dir: number, q: Patch, proud: number, hex: number): void {
  const z = dir > 0 ? NOSE : TAIL;
  const n = Math.max(1, Math.ceil(Math.abs(q.x1 - q.x0) / 0.04));
  const at = (i: number, top: boolean): V => {
    const t = i / n;
    const x = mix(q.x0, q.x1, t);
    const y = top ? mix(q.y[1], q.y[3], t) : mix(q.y[0], q.y[2], t);
    return v(x, y, warp(x, y, z) + proud * dir);
  };
  for (let i = 0; i < n; i++) {
    const p: [V, V, V, V] = [at(i, false), at(i, true), at(i + 1, false), at(i + 1, true)];
    m.quad(p, null, v(p[0].x, p[0].y, p[0].z - dir), hex);
  }
}
const both = (q: Patch): Patch[] => [q, { x0: -q.x1, x1: -q.x0, y: [q.y[2], q.y[3], q.y[0], q.y[1]] }];
const bar = (x0: number, x1: number, y0: number, y1: number): Patch => ({ x0, x1, y: [y0, y1, y0, y1] });

/** A thin dark line laid along the flank, through (z, y) points. */
function sideLine(m: Mesher, pts: P2[], s: number, width = 0.011, hex = BLACK): void {
  for (let i = 0; i < pts.length - 1; i++) {
    const [z0, y0] = pts[i];
    const [z1, y1] = pts[i + 1];
    const len = Math.hypot(z1 - z0, y1 - y0) || 1;
    const [nz, ny] = [(-(y1 - y0) / len) * width, ((z1 - z0) / len) * width];
    const n = Math.ceil(len / 0.07);
    for (let k = 0; k < n; k++) {
      const at = (t: number, side: number): V => {
        const z = mix(z0, z1, t) + nz * side * 0.5;
        const y = mix(y0, y1, t) + ny * side * 0.5;
        return P((sideX(z, y) + 0.006) * s, y, z);
      };
      m.quad([at(k / n, -1), at(k / n, 1), at((k + 1) / n, -1), at((k + 1) / n, 1)], null, v(0, y0, mix(z0, z1, k / n)), hex);
    }
  }
}

/** The same across the top, through (z, x) points. */
function topLine(m: Mesher, pts: P2[], width = 0.011, hex = BLACK, proud = 0.013): void {
  for (let i = 0; i < pts.length - 1; i++) {
    const [z0, x0] = pts[i];
    const [z1, x1] = pts[i + 1];
    const len = Math.hypot(z1 - z0, x1 - x0) || 1;
    const [nz, nx] = [(-(x1 - x0) / len) * width, ((z1 - z0) / len) * width];
    const n = Math.ceil(len / 0.07);
    for (let k = 0; k < n; k++) {
      const at = (t: number, side: number): V => {
        const z = mix(z0, z1, t) + nz * side * 0.5;
        const x = mix(x0, x1, t) + nx * side * 0.5;
        return P(x, topY(x, z) + proud, z);
      };
      const p: [V, V, V, V] = [at(k / n, -1), at(k / n, 1), at((k + 1) / n, -1), at((k + 1) / n, 1)];
      m.quad(p, null, v(p[0].x, -2, p[0].z), hex);
    }
  }
}

function geometry(m: Mesher): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ body

function body(k: Kit): void {
  const { c } = k;
  const extra = [-1.75, CAB0, -0.605, -0.587, -0.36, 1.08, 1.14, 1.2, 1.72, CAB1];
  for (const wz of WHEEL_Z) for (let i = 0; i <= 16; i++) extra.push(wz + Math.cos((i / 16) * Math.PI) * ARCH * 0.999);
  const zs = stations(extra, TAIL, NOSE, 0.07);
  const rings = zs.map(ring);
  /** The removable bumper quads, front and rear, to build what lies behind them. */
  const skins: Record<'bumperF' | 'bumperR', [V, V, V, V][]> = { bumperF: [], bumperR: [] };

  for (let i = 0; i < zs.length - 1; i++) {
    const za = zs[i];
    const zb = zs[i + 1];
    const zm = (za + zb) / 2;
    const cabin = zm > CAB0 && zm < CAB1;
    const inside = v(0, -0.05, zm);
    for (const s of [1, -1]) {
      const quad = (a0: P2, a1: P2, b0: P2, b1: P2): [V, V, V, V] => [P(a0[0] * s, a0[1], za), P(a1[0] * s, a1[1], za), P(b0[0] * s, b0[1], zb), P(b1[0] * s, b1[1], zb)];
      const A = rings[i];
      const B = rings[i + 1];
      for (let j = 0; j < A.length - 1; j++) {
        if (cabin && j >= 10) continue;
        const p = quad(A[j], A[j + 1], B[j], B[j + 1]);
        const from = j >= 10 ? v(0, -2, zm) : inside;
        if (j < 4) {
          c.get('shell').quad(p, null, j === 2 ? v(0, 2, zm) : inside, j === 0 ? PAN : j === 3 ? CARBON : BLACK);
          continue;
        }
        const y = (A[j][1] + B[j][1]) / 2;
        const mouth = (zm > -0.605 && zm < -0.587 && j >= 4 && j <= 8) || (zm > -0.587 && zm < -0.36 && j >= 5 && j <= 7);
        let part: PartName = 'shell';
        if (j < 9 && zm > 1.72 && y < -0.06) part = 'bumperF';
        else if (j < 9 && zm < -1.75 && y < 0.04) part = 'bumperR';
        else if (j >= 11 && zm > CAB1 && zm < 1.93) part = 'bonnet';
        if (mouth) c.get(part).quad(p, null, from, BLACK);
        else if (j === 9) {
          const a = swell(A, za);
          const b = swell(B, zb);
          k.painted(c, c.get(part), quad(A[j], a, B[j], b), from);
          k.painted(c, c.get(part), quad(a, A[j + 1], b, B[j + 1]), from);
        } else k.painted(c, c.get(part), p, from);
        // What shows once that panel is gone.
        if (part === 'bumperF' || part === 'bumperR') skins[part].push(p);
        else if (part === 'bonnet') c.get('innerB').quad(p.map((q) => v(q.x, q.y - 0.1, q.z)) as [V, V, V, V], null, v(0, -2, zm), 0x222329);
      }
      if (!cabin) continue;
      // Between the crest and the glass: the sill of the windows, and behind
      // them the inner face of the raised rear wings.
      const strip = (z: number, R: P2[]): P2[] => [R[10], [Math.max(R[11][0], baseX(z) + 0.012), Math.max(R[11][1], baseY(z))], [baseX(z), baseY(z)]];
      const near = strip(za, rings[i]);
      const far = strip(zb, rings[i + 1]);
      for (let j = 0; j < 2; j++) k.painted(c, c.get('shell'), quad(near[j], near[j + 1], far[j], far[j + 1]), v(0, -2, zm));
      // Floor of the cabin side.
      c.get('shell').quad(quad(near[2], [0.56, FLOOR], far[2], [0.56, FLOOR]), null, v(2 * s, 0, zm), BLACK);
    }
  }

  // Nose and tail faces.
  for (const dir of [1, -1]) {
    const z = dir > 0 ? NOSE : TAIL;
    const R = ring(z);
    const part = (y: number): PartName => (dir > 0 ? (y < -0.06 ? 'bumperF' : 'shell') : y < 0.04 ? 'bumperR' : 'shell');
    const face = (name: PartName, a: P2, b: P2, d: P2, e: P2) => {
      const p: [V, V, V, V] = [P(a[0], a[1], z), P(b[0], b[1], z), P(d[0], d[1], z), P(e[0], e[1], z)];
      const region = dir > 0 ? 'front' : 'rear';
      const uv = p.map((q) => uvPx(...c.to[region](q.x, q.y))) as [UV, UV, UV, UV];
      const inside = v(0, p[0].y, z - dir);
      c.get(name).quad(p, uv, inside);
      if (name === 'bumperF' || name === 'bumperR') skins[name].push(p);
    };
    // The outline of the top: crests, inner edges and deck.
    const tops: P2[] = [R[10], R[11], R[12], [R[12][0] * 0.5, (R[12][1] + R[13][1]) / 2], R[13]];
    const outline: P2[] = [...tops, ...tops.slice(0, -1).reverse().map(([x, y]): P2 => [-x, y])];
    const crest = R[10][0];
    const height = (x: number) => {
      const k = Math.max(1, outline.findIndex(([ox]) => ox <= x + 1e-6));
      const [[x0, y0], [x1, y1]] = [outline[k - 1], outline[k]];
      return mix(y0, y1, clamp((x0 - x) / Math.max(1e-4, x0 - x1)));
    };
    // One set of splits from sill to top, so no two neighbours can part.
    const cuts = [...new Set([...CUTS, ...outline.map(([x]) => x / crest)])].sort((a, b) => a - b);
    for (let n = 0; n < cuts.length - 1; n++) {
      const [u0, u1] = [cuts[n], cuts[n + 1]];
      // Level strips up to the shoulder, then up to the outline.
      for (let j = 3; j < 9; j++) face(part((R[j][1] + R[j + 1][1]) / 2), [R[j][0] * u0, R[j][1]], [R[j + 1][0] * u0, R[j + 1][1]], [R[j][0] * u1, R[j][1]], [R[j + 1][0] * u1, R[j + 1][1]]);
      face('shell', [R[9][0] * u0, R[9][1]], [crest * u0, height(crest * u0)], [R[9][0] * u1, R[9][1]], [crest * u1, height(crest * u1)]);
    }
    // The strip down to the floor, split like the panel above it and meeting
    // the floor's straight edge, so no sliver opens between them.
    const under = (u: number) => P(0, FLOOR, z).lerp(P(0.56 * Math.sign(u), FLOOR, z), Math.abs(u));
    for (let n = 0; n < cuts.length - 1; n++) {
      const [u0, u1] = [cuts[n], cuts[n + 1]];
      c.get('shell').quad([P(R[3][0] * u0, R[3][1], z), under(u0), P(R[3][0] * u1, R[3][1], z), under(u1)], null, v(0, 0, z - dir), BLACK);
    }
  }

  backing(c.get('innerF'), skins.bumperF, 1);
  backing(c.get('innerR'), skins.bumperR, -1);
  // Crash bars, and a little machinery under the bonnet.
  c.get('innerF').box(1.15, 0.08, 0.06, 0, -0.2, NOSE - 0.12, 0x5a5d64);
  rearStructure(c.get('innerR'));
  c.get('innerB').box(0.46, 0.05, 0.34, 0, 0.07, 1.4, 0x70747e);
  c.get('innerB').tube(v(-0.45, 0.1, 1.2), v(0.45, 0.1, 1.2), 0.018, 0xd8dce4, 6);

  // Lips round the wheel openings.
  for (const wz of WHEEL_Z)
    for (const s of [1, -1]) {
      const N = 18;
      for (let i = 0; i < N; i++) {
        const pt = (n: number, r: number, out: number): V => {
          const a = 0.03 + (n / N) * (Math.PI - 0.06);
          const z = wz + Math.cos(a) * r;
          return v((shoulderX(z) + out) * s, WHEEL_Y + Math.sin(a) * r, z);
        };
        const centre = v(0, WHEEL_Y, wz);
        k.painted(c, c.get('shell'), [pt(i, ARCH, 0.012), pt(i, ARCH + 0.035, -0.008), pt(i + 1, ARCH, 0.012), pt(i + 1, ARCH + 0.035, -0.008)], centre);
        c.get('shell').quad([pt(i, ARCH - 0.012, -0.1), pt(i, ARCH, 0.012), pt(i + 1, ARCH - 0.012, -0.1), pt(i + 1, ARCH, 0.012)], null, v(0.8 * s, 2, wz), BLACK);
      }
    }
}

/**
 * The panel behind a bumper: its own shape set back, with walls round the edge
 * of the hole so that nothing can be seen through into the body.
 */
function backing(m: Mesher, quads: [V, V, V, V][], dir: number): void {
  const back = (q: V) => v(q.x * 0.9, q.y, q.z - 0.07 * dir);
  const id = (q: V) => `${q.x.toFixed(3)},${q.y.toFixed(3)},${q.z.toFixed(3)}`;
  /** Edges by their two ends; those of one quad only are the rim. */
  const edges = new Map<string, { a: V; b: V; n: number }>();
  for (const p of quads) {
    m.quad(p.map(back) as [V, V, V, V], null, v(0, p[0].y, p[0].z - dir), 0x17181d);
    for (const [a, b] of [[p[0], p[1]], [p[1], p[3]], [p[3], p[2]], [p[2], p[0]]]) {
      if (id(a) === id(b)) continue;
      const key = [id(a), id(b)].sort().join('|');
      const seen = edges.get(key);
      if (seen) seen.n++;
      else edges.set(key, { a, b, n: 1 });
    }
  }
  for (const { a, b, n } of edges.values()) {
    if (n > 1) continue;
    const wall: [V, V, V, V] = [a, back(a), b, back(b)];
    const mid = a.clone().add(b).multiplyScalar(0.5);
    // Seen from either side.
    m.quad(wall, null, v(mid.x * 2, mid.y * 2, mid.z), BLACK);
    m.quad(wall, null, v(0, 0, mid.z), BLACK);
  }
}

/** What the rear bumper hides: a crash bar, the silencer and the runs to the four pipes. */
function rearStructure(m: Mesher): void {
  const steel = 0x6b6f78;
  m.box(1.2, 0.055, 0.06, 0, -0.035, TAIL + 0.04, steel);
  for (const x of [-0.42, 0.42]) m.box(0.07, 0.07, 0.14, x, -0.035, TAIL + 0.1, 0x3a3d45);
  // Silencer, with a strap either side of the middle.
  m.box(0.74, 0.13, 0.12, 0, PIPE_Y, TAIL + 0.07, 0x8d919b);
  for (const x of [-0.2, 0.2]) m.box(0.035, 0.14, 0.13, x, PIPE_Y, TAIL + 0.07, 0x3a3d45);
  for (const x of PIPE_X) {
    m.tube(v(x, PIPE_Y, warp(x, PIPE_Y, TAIL) + 0.005), v(x, PIPE_Y, TAIL + 0.13), 0.043, 0x9aa0ab, 10);
    m.box(0.3, 0.07, 0.07, Math.sign(x) * 0.47, PIPE_Y, TAIL + 0.14, 0x7a7e88);
  }
  // Gearbox between the rails.
  m.box(0.34, 0.2, 0.1, 0, -0.01, TAIL + 0.13, 0x4a4e57);
}

function canopy(k: Kit): void {
  const { c, glass } = k;
  const zs = stations([...CZ, -1.45, -1.08, -0.6, -0.46, -0.44, 0.22, 0.82, 0.96], CAB0, CAB1, 0.085);
  const shell = c.get('shell');
  const glassUv = (a: number, b: number): UV => [a * 0.55, b * 0.9];
  const rows = [0, 0.1, 0.35, 0.65, 0.9, 1];
  const us = [-1, -0.87, -0.6, -0.3, 0, 0.3, 0.6, 0.87, 1];
  for (let i = 0; i < zs.length - 1; i++) {
    const za = zs[i];
    const zb = zs[i + 1];
    const zm = (za + zb) / 2;
    const inside = v(0, 0.1, zm);
    for (const s of [1, -1])
      for (let j = 0; j < rows.length - 1; j++) {
        const p: [V, V, V, V] = [cabSide(za, rows[j], s), cabSide(za, rows[j + 1], s), cabSide(zb, rows[j], s), cabSide(zb, rows[j + 1], s)];
        // Door window, black post, then the small quarter window.
        const open = (zm > -0.44 && zm < 0.82) || (zm > -1.08 && zm < -0.6);
        if (open && j > 0 && j < rows.length - 2) glass(s > 0 ? 'glassL' : 'glassR').quad(p, p.map((q) => glassUv(q.z * s, q.y)) as [UV, UV, UV, UV], inside, 0xffffff);
        else shell.quad(p, null, inside, CANOPY);
      }
    const screen = zm > 0.22 && zm < 0.96;
    const back = zm > -1.45 && zm < -0.46;
    for (let j = 0; j < us.length - 1; j++) {
      const p: [V, V, V, V] = [cabTop(za, us[j]), cabTop(za, us[j + 1]), cabTop(zb, us[j]), cabTop(zb, us[j + 1])];
      const edge = j === 0 || j === us.length - 2;
      if ((screen || back) && !edge) glass(screen ? 'windscreen' : 'rearGlass').quad(p, p.map((q) => glassUv(q.x, q.z)) as [UV, UV, UV, UV], v(0, -0.6, zm), 0xffffff);
      else shell.quad(p, null, v(0, -0.6, zm), CANOPY);
    }
  }

  // A highlight along the roof rails, so the black has a shape.
  const trim = c.get('trim');
  for (const s of [1, -1])
    for (let i = 0; i < zs.length - 1; i++) trim.quad([cabTop(zs[i], 0.9 * s, 0.004), cabTop(zs[i], 0.96 * s, 0.004), cabTop(zs[i + 1], 0.9 * s, 0.004), cabTop(zs[i + 1], 0.96 * s, 0.004)], null, v(0, -1, zs[i]), 0x343a48);

  // The racing number, small and white on the quarter window.
  for (const s of [1, -1]) {
    const [z0, z1] = [-1.02, -0.66];
    // Read from outside, the text runs towards the tail on the right side.
    const [a, b] = s > 0 ? [0.25, 0] : [0, 0.25];
    // In strips, so that it follows the swell of the glass.
    for (let n = 0; n < 5; n++) {
      const [t0, t1] = [0.14 + n * 0.116, 0.14 + (n + 1) * 0.116];
      const [v0, v1] = [1 - n / 5, 1 - (n + 1) / 5];
      const p: [V, V, V, V] = [cabSide(z0, t0, s, 0.01), cabSide(z0, t1, s, 0.01), cabSide(z1, t0, s, 0.01), cabSide(z1, t1, s, 0.01)];
      trim.quad(p, [rectUv(RECT.screen, a, v0), rectUv(RECT.screen, a, v1), rectUv(RECT.screen, b, v0), rectUv(RECT.screen, b, v1)], v(0, 0, -0.84));
    }
  }

  // Wipers lying at the foot of the screen.
  for (const [u0, u1] of [[0.05, 0.62], [-0.68, -0.08]]) trim.tube(cabTop(0.93, u0, 0.016), cabTop(0.82, u1, 0.016), 0.008, BLACK, 4);
}

// ------------------------------------------------------------------ spoiler

function spoiler(k: Kit): void {
  const { c } = k;
  const m = c.get('wing');
  const N = 24;
  /** The middle of a shoulder's flat top, which gives the blade its height. */
  const ridge = (z: number) => crestX(z) - 0.065;
  /** [z from the tail, proud of the shoulder] round the section: leading edge, crown, trailing edge, its foot, underside. */
  const section: P2[] = [[0.27, 0.004], [0.13, 0.012], [-0.004, 0.012], [-0.012, -0.034], [0.11, -0.036]];
  const at = (i: number, j: number): V => {
    const u = -1 + (2 * i) / N;
    const [dz, lift] = section[j % 5];
    // The same z right across, so both edges are straight lines.
    const z = TAIL + dz;
    const on = Math.max(TAIL, z);
    // Its ends reach the shoulders' outer edge and lie flush with their tops.
    const flush = lift > 0 ? mix(lift, 0.002, smooth((Math.abs(u) - 0.7) / 0.3)) : lift;
    return P(u * (crestX(on) + 0.002), topY(ridge(on), on) + flush, z);
  };
  const paint = (q: [V, V, V, V], inside: V) => m.quad(q, q.map((w) => uvPx(...c.to.top(w.z, w.x))) as [UV, UV, UV, UV], inside);
  for (let i = 0; i < N; i++)
    for (let j = 0; j < 5; j++) {
      const q: [V, V, V, V] = [at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1)];
      const inside = v((q[0].x + q[2].x) / 2, (q[0].y + q[1].y) / 2 - (j < 2 ? 0.1 : 0), TAIL + 0.12);
      if (j < 2) paint(q, inside);
      else k.painted(c, m, q, j === 4 ? v(q[0].x, q[0].y + 1, q[0].z) : inside);
    }
  for (const i of [0, N]) {
    const end = [0, 1, 2, 3, 4].map((j) => at(i, j));
    const mid = end.reduce((a, q) => a.add(q), v(0, 0, 0)).divideScalar(5);
    for (let j = 0; j < 5; j++) m.tri([end[j], end[(j + 1) % 5], mid], null, v(0, mid.y, mid.z), c.spec.colors.body);
  }
}

// ------------------------------------------------------------------ details

function mirrors(k: Kit): void {
  const { c } = k;
  for (const s of [1, -1]) {
    const m = c.get(s > 0 ? 'mirrorL' : 'mirrorR');
    const [z, y] = [0.63, 0.345];
    const body = c.spec.colors.body;
    // A swept blade stalk in body colour carrying a black pod.
    m.tube(v(0.75 * s, 0.255, z + 0.1), v(0.95 * s, y - 0.02, z), 0.022, body, 6);
    m.prism([[z + 0.1, y - 0.005], [z + 0.04, y + 0.055], [z - 0.06, y + 0.055], [z - 0.085, y + 0.01], [z + 0.03, y - 0.01]], 0.9 * s, 1.08 * s, CANOPY);
    m.prism([[z + 0.1, y - 0.005], [z + 0.03, y - 0.01], [z - 0.085, y + 0.01], [z - 0.07, y - 0.045], [z + 0.04, y - 0.045]], 0.91 * s, 1.065 * s, body);
    m.box(0.14, 0.07, 0.008, 0.99 * s, y + 0.008, z - 0.089, 0x7e98b4);
  }
}

function flanks(k: Kit): void {
  const { c } = k;
  const m = c.get('trim');
  for (const s of [1, -1]) {
    // The slot behind the front wheel.
    sideLine(m, [[0.86, 0.09], [0.84, -0.08], [0.79, -0.27]], s, 0.028);
    // Mesh in the intake.
    for (const y of [-0.1, -0.04, 0.02, 0.08]) {
      const x = sideX(-0.62, y);
      const end = (x0: number, z: number, dy: number) => P(x0 * s, y + dy, z);
      m.quad([end(x - 0.11, -0.583, -0.004), end(x - 0.11, -0.583, 0.004), end(x - 0.012, -0.599, -0.004), end(x - 0.012, -0.599, 0.004)], null, v(0, y, -2), 0x34363f);
    }
    // Carbon blade along the sill, between the wheels.
    const x = shoulderX(0.1) - 0.045;
    m.prism([[0.86, -0.4], [0.86, -0.335], [-0.84, -0.33], [-0.84, -0.4]], (x - 0.08) * s, (x + 0.045) * s, CARBON);
    m.prism([[-0.66, -0.335], [-0.86, -0.2], [-0.86, -0.335]], (x + 0.02) * s, (x + 0.055) * s, CARBON);
  }
  // Fuel cap on the left rear wing.
  // The vent in the bonnet: a dark mouth with two blades across it.
  topLine(m, [[1.185, -0.24], [1.185, 0], [1.185, 0.24]], 0.11);
  for (const z of [1.165, 1.21]) topLine(m, [[z, -0.22], [z, 0], [z, 0.22]], 0.012, 0x3a3d47, 0.018);
  // The slatted deck over the engine.
  for (let i = 0; i < 6; i++) {
    const z = -1.95 + i * 0.068;
    topLine(m, [[z, -0.42 + i * 0.006], [z, 0], [z, 0.42 - i * 0.006]], 0.032);
  }
}

/**
 * A lid cut from each front wing with two twin-projector units under its front
 * edge, all one solid wedge: its sides and face reach down to the bodywork when
 * open, so nothing shows through behind the lamps.
 */
function popUps(k: Kit, glow: Mesher[]): Built['pops'] {
  const { c } = k;
  const [x0, x1, z0, z1] = LID;
  const NX = 4;
  const NZ = 7;
  const pops: Built['pops'] = [];
  for (const s of [1, -1]) {
    const name: PartName = s > 0 ? 'popL' : 'popR';
    const m = c.get(name);
    const wide = (i: number, t: number) => mix(mix(x0, x0 + 0.015, t), mix(x1, x1 - 0.02, t), i / NX);
    const at = (i: number, j: number, proud: number): V => {
      const z = mix(z0, z1, j / NZ);
      const x = wide(i, j / NZ);
      return P(x * s, topY(x, z) + proud, z);
    };
    const hinge = P(((x0 + x1) / 2) * s, topY((x0 + x1) / 2, z0) + 0.012, z0);
    const turn = (q: V, a: number) => q.clone().sub(hinge).applyAxisAngle(v(1, 0, 0), a).add(hinge);
    /** Where a point of the closed pod ends up open, and the way back. */
    const open = (q: V) => turn(q, POP_ANGLE);
    const shut = (q: V) => turn(q, -POP_ANGLE);
    for (let i = 0; i < NX; i++)
      for (let j = 0; j < NZ; j++) {
        const p: [V, V, V, V] = [at(i, j, 0.012), at(i + 1, j, 0.012), at(i, j + 1, 0.012), at(i + 1, j + 1, 0.012)];
        const under = v(p[0].x, -2, p[0].z);
        m.quad(p, p.map((q) => uvPx(...c.to.top(q.z, q.x))) as [UV, UV, UV, UV], under);
        m.quad(p.map((q) => v(q.x, q.y - 0.008, q.z)) as [V, V, V, V], null, v(p[0].x, 3, p[0].z), BLACK);
        c.get('trim').quad([at(i, j, 0.004), at(i + 1, j, 0.004), at(i, j + 1, 0.004), at(i + 1, j + 1, 0.004)], null, under, BLACK);
      }
    // The face, drawn as it stands when open: from the lid's edge down to the wing.
    const lip = [0, NX].map((i) => open(at(i, NZ, 0.004)));
    const zf = mix(z0, z1, (lip[0].z - hinge.z) / (at(0, NZ, 0).z - hinge.z));
    const foot = (i: number, t: number) => {
      const x = wide(i, t);
      const z = mix(z0, zf, t);
      return P(x * s, topY(x, z) - 0.004, z);
    };
    const base = [foot(0, 1), foot(NX, 1)];
    /** A point of the face: u across, d down from the lid, `proud` out of it. */
    const face = (u: number, d: number, proud: number): V => {
      const top = lip[0].clone().lerp(lip[1], u);
      const low = base[0].clone().lerp(base[1], u);
      return top.lerp(low, d).add(v(0, 0, proud));
    };
    const plate = (mesh: Mesher, u0: number, u1: number, d0: number, d1: number, proud: number, hex: number, pod = true) => {
      const q = [face(u0, d0, proud), face(u0, d1, proud), face(u1, d0, proud), face(u1, d1, proud)].map((p) => (pod ? shut(p) : p)) as [V, V, V, V];
      mesh.quad(q, null, v(q[0].x, q[0].y, q[0].z - 1), hex);
    };
    plate(m, 0, 1, 0, 1, 0, BLACK);
    for (const u of [0.05, 0.525]) {
      plate(m, u, u + 0.425, 0.08, 0.64, 0.004, CHROME);
      plate(m, u + 0.025, u + 0.4, 0.13, 0.59, 0.007, 0x1a1d24);
      for (const lens of [u + 0.055, u + 0.23]) {
        plate(m, lens, lens + 0.14, 0.2, 0.52, 0.01, 0x8ba4c4);
        plate(m, lens + 0.03, lens + 0.11, 0.26, 0.46, 0.013, LAMP);
        plate(glow[s > 0 ? 0 : 1], lens, lens + 0.14, 0.2, 0.52, 0.02, 0xfff6d8, false);
      }
    }
    // Cooling ribs under the lamps.
    for (let n = 0; n < 9; n++) plate(m, 0.07 + n * 0.1, 0.11 + n * 0.1, 0.72, 0.92, 0.004, 0x34363f);
    // Triangular cheeks, lid edge to wing.
    for (const i of [0, NX])
      for (let j = 0; j < NZ; j++) {
        const [a, b] = [j / NZ, (j + 1) / NZ];
        const q: [V, V, V, V] = [at(i, j, 0.004), shut(foot(i, a)), at(i, j + 1, 0.004), shut(foot(i, b))];
        m.quad(q, null, v(((x0 + x1) / 2) * s, q[0].y, q[0].z), BLACK);
      }
    pops.push({ name, hinge });
  }
  return pops;
}

function noseDetails(k: Kit, glow: Mesher[]): void {
  const { c } = k;
  const fit = c.get('fitF');
  // Squared-off openings: a wide rectangle in the middle, one at each corner.
  patch(fit, 1, bar(-0.385, 0.385, -0.327, -0.155), 0.006, CARBON);
  patch(fit, 1, bar(-0.36, 0.36, -0.312, -0.17), 0.012, BLACK);
  for (const y of [-0.275, -0.235]) patch(fit, 1, bar(-0.36, 0.36, y, y + 0.008), 0.016, 0x34363f);
  for (const q of both({ x0: 0.45, x1: 0.755, y: [-0.327, -0.155, -0.327, -0.165] })) patch(fit, 1, q, 0.006, CARBON);
  for (const q of both({ x0: 0.475, x1: 0.73, y: [-0.312, -0.17, -0.312, -0.178] })) patch(fit, 1, q, 0.012, BLACK);
  for (const q of both(bar(0.475, 0.73, -0.248, -0.234))) patch(fit, 1, q, 0.016, 0x34363f);
  // Three light bars a side.
  for (let n = 0; n < 3; n++) {
    const x = 0.462 + n * 0.082;
    for (const [i, q] of both(bar(x, x + 0.068, -0.147, -0.11)).entries()) {
      patch(fit, 1, q, 0.016, LAMP);
      patch(glow[i], 1, q, 0.022, 0xfff6d8);
    }
  }
  // Badge.
  const z = (x: number, y: number) => warp(x, y, NOSE) + 0.012;
  const p: [V, V, V, V] = [v(-0.085, -0.1, z(-0.085, -0.1)), v(-0.085, -0.072, z(-0.085, -0.072)), v(0.085, -0.1, z(0.085, -0.1)), v(0.085, -0.072, z(0.085, -0.072))];
  fit.quad(p, [rectUv(RECT.flap, 0, 1), rectUv(RECT.flap, 0, 0), rectUv(RECT.flap, 1, 1), rectUv(RECT.flap, 1, 0)], v(0, -0.09, 1));
  // Splitter.
  for (let n = 0; n < 14; n++) {
    const [a, b] = [-0.78 + n * (1.56 / 14), -0.78 + (n + 1) * (1.56 / 14)];
    const at = (x: number, y: number, out: number) => v(x, y, warp(x, -0.32, NOSE) + out);
    fit.quad([at(a, -0.335, 0.055), at(a, -0.335, -0.16), at(b, -0.335, 0.055), at(b, -0.335, -0.16)], null, v((a + b) / 2, -1, NOSE), CARBON);
    fit.quad([at(a, -0.365, 0.05), at(a, -0.335, 0.055), at(b, -0.365, 0.05), at(b, -0.335, 0.055)], null, v((a + b) / 2, -0.35, NOSE - 1), CARBON);
  }
  for (const s of [1, -1]) fit.prism([[NOSE - 0.02, -0.34], [NOSE - 0.2, -0.24], [NOSE - 0.24, -0.34]], 0.77 * s, 0.79 * s, CARBON);
}

function tailDetails(k: Kit, bright: Mesher[], dim: Mesher[]): void {
  const { c } = k;
  const fit = c.get('fitR');
  const lens = c.get('lensR');
  /** The inner and outer edge of a rear shoulder at height y. */
  const shoulder = (y: number): P2 => [mix(0.475, 0.645, clamp((y - 0.25) / 0.21)), mix(0.842, 0.774, clamp((y - 0.2) / 0.27))];
  /** A band up one shoulder, its ends following that taper. */
  const band = (m: Mesher, s: number, y0: number, y1: number, inset: number, proud: number, hex: number) => {
    const [a, b] = [shoulder(y0), shoulder(y1)];
    const n = 7;
    const at = (i: number, y: number, e: P2): V => {
      const x = mix(e[0] + inset, e[1] - inset, i / n) * s;
      return v(x, y, warp(x, y, TAIL) - proud);
    };
    for (let i = 0; i < n; i++) {
      const p: [V, V, V, V] = [at(i, y0, a), at(i, y1, b), at(i + 1, y0, a), at(i + 1, y1, b)];
      m.quad(p, null, v(p[0].x, p[0].y, p[0].z + 1), hex);
    }
  };
  // The black panel: a slim band across, rising into each shoulder.
  patch(lens, -1, bar(-0.84, 0.84, 0.168, 0.234), 0.008, BLACK);
  for (const s of [1, -1]) band(lens, s, 0.23, 0.45, 0.004, 0.009, BLACK);
  // One bar right across the car, with louvres narrowing up the shoulders.
  for (const [side, q] of both(bar(0.004, 0.82, 0.188, 0.216)).entries()) {
    patch(lens, -1, q, 0.016, RED);
    patch(bright[side], -1, q, 0.022, 0xff4330);
    patch(dim[side], -1, q, 0.022, 0xd8201a);
  }
  for (const [side, s] of [1, -1].entries())
    for (let n = 0; n < 4; n++) {
      const y = 0.246 + n * 0.05;
      band(lens, s, y, y + 0.028, 0.018, 0.016, RED);
      band(bright[side], s, y, y + 0.028, 0.018, 0.022, 0xff4330);
      band(dim[side], s, y, y + 0.028, 0.018, 0.022, 0xd8201a);
    }
  // Badge in the middle of the bar.
  const at = (x: number, y: number) => v(x, y, warp(x, y, TAIL) - 0.028);
  const p: [V, V, V, V] = [at(0.095, 0.176), at(0.095, 0.228), at(-0.095, 0.176), at(-0.095, 0.228)];
  lens.quad(p, [rectUv(RECT.flap, 0, 1), rectUv(RECT.flap, 0, 0), rectUv(RECT.flap, 1, 1), rectUv(RECT.flap, 1, 0)], v(0, 0.2, 0));

  // Plate in a black surround.
  patch(fit, -1, bar(-0.3, 0.3, -0.07, 0.072), 0.008, BLACK);
  const zp = (x: number, y: number) => v(x, y, warp(x, y, TAIL) - 0.016);
  const plate: [V, V, V, V] = [zp(0.23, 0.052), zp(0.23, -0.05), zp(-0.23, 0.052), zp(-0.23, -0.05)];
  fit.quad(plate, [rectUv(RECT.plateRear, 0, 0), rectUv(RECT.plateRear, 0, 1), rectUv(RECT.plateRear, 1, 0), rectUv(RECT.plateRear, 1, 1)], v(0, 0, 0));
  // Diffuser with its fins, and reflectors above it.
  patch(fit, -1, { x0: -0.8, x1: -0.34, y: [-0.27, -0.12, -0.27, -0.085] }, 0.008, CARBON);
  patch(fit, -1, bar(-0.34, 0.34, -0.27, -0.085), 0.008, CARBON);
  patch(fit, -1, { x0: 0.34, x1: 0.8, y: [-0.27, -0.085, -0.27, -0.12] }, 0.008, CARBON);
  for (const x of [-0.3, -0.1, 0.1, 0.3]) fit.prism([[TAIL - 0.06, -0.34], [TAIL - 0.04, -0.25], [TAIL + 0.3, -0.34], [TAIL + 0.3, -0.39]], x - 0.012, x + 0.012, BLACK);
  // A vent cut into each corner.
  for (const q of both({ x0: 0.74, x1: 0.84, y: [-0.09, 0.075, -0.07, 0.055] })) patch(fit, -1, q, 0.01, BLACK);
  // Two pairs of round exhausts. They belong to the engine, not the bumper.
  const pipes = c.get('trim');
  const SIDES = 14;
  for (const x of PIPE_X) {
    const y = PIPE_Y;
    const ring = (r: number, depth: number): V[] =>
      Array.from({ length: SIDES }, (_, n) => {
        const a = (n / SIDES) * Math.PI * 2;
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        return v(px, py, warp(px, py, TAIL) - depth);
      });
    const [root, rim, lip, bore] = [ring(0.059, 0.008), ring(0.056, 0.062), ring(0.043, 0.062), ring(0.038, 0.018)];
    const z = warp(x, y, TAIL);
    for (let n = 0; n < SIDES; n++) {
      const o = (n + 1) % SIDES;
      pipes.quad([root[n], rim[n], root[o], rim[o]], null, v(x, y, z - 0.04), 0x8b919d);
      pipes.quad([rim[n], lip[n], rim[o], lip[o]], null, v(x, y, z), CHROME);
      pipes.quad([lip[n], bore[n], lip[o], bore[o]], null, v(x + (lip[n].x - x) * 3, y + (lip[n].y - y) * 3, z - 0.04), 0x2a2d35);
      pipes.tri([bore[n], bore[o], v(x, y, z - 0.02)], null, v(x, y, z), 0x050506);
    }
  }
}

export function buildHayate(k: Kit): Built {
  const blank: UV = [(RECT.white.x + 4) / ATLAS_W, 1 - (RECT.white.y + 4) / ATLAS_H];
  const pair = () => [new Mesher(blank), new Mesher(blank)];
  const head = pair();
  const bright = pair();
  const dim = pair();
  body(k);
  canopy(k);
  spoiler(k);
  mirrors(k);
  flanks(k);
  const pops = popUps(k, head);
  noseDetails(k, head);
  tailDetails(k, bright, dim);
  return {
    pops,
    popAngle: POP_ANGLE,
    head: head.map(geometry),
    tailBright: bright.map(geometry),
    tailDim: dim.map(geometry),
    exhaust: v(0, PIPE_Y, TAIL - 0.1),
    pipes: PIPE_X.map(pipeMouth),
  };
}

// ------------------------------------------------------------------ wheels

/** Low-profile tyre on a five-twin-spoke forged rim, facing +x. */
export function hayateWheel(low: boolean, rim: number): THREE.BufferGeometry {
  const m = new Mesher([0, 0]);
  const SEG = low ? 14 : 32;
  const R = 0.262;
  const prof: P2[] = [[R, -0.1], [0.3, -0.118], [0.323, -0.106], [0.33, -0.084], [0.33, 0.084], [0.323, 0.106], [0.3, 0.118], [R, 0.1]];
  const ang = (i: number) => (i / SEG) * Math.PI * 2;
  const at = (i: number, r: number, x: number): V => v(x, Math.cos(ang(i)) * r, Math.sin(ang(i)) * r);
  for (let i = 0; i < SEG; i++)
    for (let j = 0; j < prof.length - 1; j++) {
      const [r0, x0] = prof[j];
      const [r1, x1] = prof[j + 1];
      const hex = j === 3 ? (i % 2 ? 0x17161a : 0x2a282a) : 0x1b1a1d;
      const len = Math.hypot(r1 - r0, x1 - x0);
      const ir = (r0 + r1) / 2 - ((x1 - x0) / len) * 0.05;
      const ix = (x0 + x1) / 2 + ((r1 - r0) / len) * 0.05;
      m.quad([at(i, r0, x0), at(i, r1, x1), at(i + 1, r0, x0), at(i + 1, r1, x1)], null, v(ix, Math.cos(ang(i + 0.5)) * ir, Math.sin(ang(i + 0.5)) * ir), hex);
    }
  const face = (g: THREE.BufferGeometry, x: number) => g.rotateY(Math.PI / 2).translate(x, 0, 0);
  const lit = new THREE.Color(rim).multiplyScalar(1.45).getHex();
  const dark = new THREE.Color(rim).multiplyScalar(0.55).getHex();
  m.add(new THREE.CircleGeometry(R, SEG).rotateY(-Math.PI / 2).translate(-0.095, 0, 0), 0x0c0c0e);
  m.add(face(new THREE.CircleGeometry(R, SEG), -0.01), 0x0e0f12);
  // Drilled disc and a big yellow caliper behind the spokes.
  m.add(face(new THREE.RingGeometry(0.1, 0.19, SEG), 0.025), 0x3c3e44);
  m.add(face(new THREE.RingGeometry(0.125, 0.228, 10, 1, -0.7, 1.4), 0.048), 0xf2c414);
  // Lip and barrel.
  m.add(face(new THREE.RingGeometry(0.244, 0.268, SEG), 0.108), lit);
  for (let i = 0; i < SEG; i++) m.quad([at(i, 0.246, 0.107), at(i, 0.236, 0.02), at(i + 1, 0.246, 0.107), at(i + 1, 0.236, 0.02)], null, v(0.07, Math.cos(ang(i + 0.5)), Math.sin(ang(i + 0.5))), dark);
  // Five spokes, each forking towards the rim.
  const spoke = (a0: number, r0: number, w0: number, a1: number, r1: number, w1: number, hex: number) => {
    const pt = (r: number, a: number, side: number): [number, number] => [Math.cos(a) * r - Math.sin(a) * side, Math.sin(a) * r + Math.cos(a) * side];
    m.prism([pt(r0, a0, -w0), pt(r1, a1, -w1), pt(r1, a1, w1), pt(r0, a0, w0)], 0.066, 0.102, dark, hex);
  };
  for (let n = 0; n < 5; n++) {
    const a = (n / 5) * Math.PI * 2 + Math.PI / 2;
    spoke(a, 0.045, 0.028, a, 0.13, 0.02, lit);
    for (const s of [1, -1]) spoke(a + 0.04 * s, 0.11, 0.011, a + 0.24 * s, 0.25, 0.011, lit);
  }
  m.add(new THREE.CylinderGeometry(0.058, 0.066, 0.045, low ? 8 : 16).rotateZ(-Math.PI / 2).translate(0.092, 0, 0), dark);
  m.add(face(new THREE.CircleGeometry(0.026, low ? 6 : 12), 0.117), CHROME);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
  g.scale(1.2, 1, 1);
  g.computeVertexNormals();
  return g;
}
