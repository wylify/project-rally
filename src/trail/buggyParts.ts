// The Baja Bug's fixed geometry: a rounded beetle shell on a chopped,
// fibreglass-style nose, flared fenders over exposed tyres, a bare flat-four at
// the back, and the bars, lamps and spare around them. Everything is in body
// space (+x left, +y up, +z forward, origin at the centre of mass) and is
// collected per part name, so damage can bend and drop the pieces one by one.
// The moving suspension is in buggy.ts.
//
// Colours are palette slots (liveries.ts), never hex values.

import * as THREE from 'three';
import { Mesher, v } from '../cars/geom';
import type { UV, V } from '../cars/geom';
import type { PartName } from '../cars/model';
import type { PaneRanges, VertexRange } from './buggyGlass';
import { Slot, slotU } from './liveries';

/**
 * Where the wheels sit, for restLength 0.62 and wheelRadius 0.51. The physics
 * preset should use the same mounts; the model itself follows whatever
 * `WheelState.wheelPos` says.
 */
export const BUGGY_LAYOUT = {
  /** Suspension mounts: ±x, y, front and rear z. */
  mountX: 0.95,
  mountY: 0.14,
  frontZ: 1.42,
  rearZ: -1.38,
  wheelRadius: 0.51,
  restLength: 0.62,
  /** Mount to wheel centre, standing still (about 0.14 m of compression). */
  restDrop: 0.48,
  /** The ground under a buggy standing level with its origin at 0. */
  groundY: 0.14 - 0.48 - 0.51,
  zMin: -2.1,
  zMax: 2.25,
} as const;

/** Round headlamps set into the noses of the front fenders: ±x, y, z of the lens face. */
export const HEAD = { x: 0.78, y: 0.17, z: 1.99, r: 0.15 } as const;
/** Lamps on the front of the roof rack: x positions on the left (+x) side, mirrored for the right. */
export const BAR = { xs: [0.12, 0.36], y: 1.185, z: 0.49, r: 0.082 } as const;
/** Round tail lamps on the rear fenders: ±x, y, z of the lens face. */
export const TAIL = { x: 0.82, y: 0.15, z: -1.93, r: 0.06 } as const;
/** Tip of the right-hand exhaust stinger (flames and pops come out here). */
export const STINGER = { x: 0.4, y: 0.34, z: -2.13 } as const;

/** A Mesher whose colours are palette slots: the slot goes into the UV. */
export class PaintMesher extends Mesher {
  constructor() {
    super([0, 0]);
  }

  /** Vertices so far (the next one's index). */
  get vertices(): number {
    return this.uv.length / 2;
  }

  private mark(from: number, slot: number): void {
    const u = slotU(slot as Slot);
    for (let i = from; i < this.uv.length; i += 2) {
      this.uv[i] = u;
      this.uv[i + 1] = 0.125;
    }
  }

  override tri(p: [V, V, V], uv: [UV, UV, UV] | null, inside: V, slot = 0): void {
    const from = this.uv.length;
    super.tri(p, uv, inside, 0xffffff);
    this.mark(from, slot);
  }

  override add(geo: THREE.BufferGeometry, slot: number): void {
    const from = this.uv.length;
    super.add(geo, 0xffffff);
    this.mark(from, slot);
  }

  /**
   * Wraps the vertices from uv index `from` round a wheel (axle along x): v
   * counts tread blocks, so a patterned slot draws the tread.
   */
  wrap(from: number, blocks: number, mid: number): void {
    for (let i = from; i < this.uv.length; i += 2) {
      const k = (i / 2) * 3;
      let a = Math.atan2(this.pos[k + 2], this.pos[k + 1]);
      while (a - mid > Math.PI) a -= Math.PI * 2;
      while (mid - a > Math.PI) a += Math.PI * 2;
      this.uv[i + 1] = (a / (Math.PI * 2)) * blocks;
    }
  }

  /** A quad seen from both sides, with its own colour on the side towards `inside`. */
  sheet(p: [V, V, V, V], inside: V, front: Slot, back: Slot): void {
    const mid = p[0].clone().add(p[1]).add(p[2]).add(p[3]).multiplyScalar(0.25);
    this.quad(p, null, inside, front);
    this.quad(p, null, mid.multiplyScalar(2).sub(inside), back);
  }
}

export type Get = (name: PartName) => PaintMesher;
/** Where the see-through side windows are collected (their own material). */
export type GetGlass = (name: 'glassL' | 'glassR') => Mesher;

type P3 = [number, number, number];

/** A run of tube through several points, on the given side of the car. */
function run(m: Mesher, slot: Slot, r: number, seg: number, s: number, pts: P3[]): void {
  for (let i = 0; i < pts.length - 1; i++) m.tube(v(pts[i][0] * s, pts[i][1], pts[i][2]), v(pts[i + 1][0] * s, pts[i + 1][1], pts[i + 1][2]), r, slot, seg);
}

/** A straight cross-member from x to -x. */
function cross(m: Mesher, slot: Slot, r: number, seg: number, x: number, y: number, z: number): void {
  m.tube(v(x, y, z), v(-x, y, z), r, slot, seg);
}

/** A flat disc facing along z (`dir` 1 forwards, -1 backwards). */
const disc = (r: number, n: number, x: number, y: number, z: number, dir: number) => {
  const g = new THREE.CircleGeometry(r, n);
  if (dir < 0) g.rotateY(Math.PI);
  return g.translate(x, y, z);
};

/** A round can lying along z, `r0` at the front. */
const can = (r0: number, r1: number, len: number, n: number, x: number, y: number, z: number, open = false) =>
  new THREE.CylinderGeometry(r0, r1, len, n, 1, open).rotateX(Math.PI / 2).translate(x, y, z);

// ---------------------------------------------------------------- the beetle shell

/**
 * One cross-section of the cabin and tail: z, bottom, belt line, roof edge,
 * crown, how far the side bellies out, and the foot and head of a side window.
 */
interface Station {
  z: number;
  yb: number;
  wb: number;
  yl: number;
  wl: number;
  ys: number;
  ws: number;
  yt: number;
  b: number;
  w0: number;
  w1: number;
}

const st = (z: number, yb: number, wb: number, yl: number, wl: number, ys: number, ws: number, yt: number, b: number, w0 = yl, w1 = w0): Station => ({ z, yb, wb, yl, wl, ys, ws, yt, b, w0, w1 });

/**
 * From the windscreen's foot back to where the engine lid is chopped off: an
 * upright screen, a long low-crowned roof and one sweep down the tail. The side
 * windows sit high, the front one with a raked leading edge, the rear one
 * rounding off in a D far back.
 */
const CAB: Station[] = [
  st(0.7, -0.28, 0.6, 0.42, 0.665, 0.47, 0.6, 0.54, 0.03),
  st(0.6, -0.285, 0.61, 0.45, 0.68, 0.7, 0.58, 0.742, 0.05, 0.5, 0.505),
  st(0.52, -0.29, 0.62, 0.46, 0.69, 0.89, 0.565, 0.955, 0.065, 0.5, 0.66),
  st(0.36, -0.29, 0.625, 0.46, 0.7, 0.926, 0.565, 1.005, 0.08, 0.5, 0.89),
  st(0.05, -0.29, 0.63, 0.46, 0.71, 0.946, 0.57, 1.042, 0.095, 0.505, 0.915),
  st(-0.26, -0.29, 0.63, 0.46, 0.715, 0.952, 0.575, 1.052, 0.1, 0.505, 0.92),
  st(-0.34, -0.29, 0.63, 0.46, 0.715, 0.952, 0.575, 1.052, 0.1, 0.51, 0.92),
  st(-0.66, -0.29, 0.63, 0.47, 0.71, 0.936, 0.57, 1.04, 0.09, 0.515, 0.91),
  st(-0.92, -0.28, 0.625, 0.47, 0.7, 0.886, 0.56, 0.995, 0.065, 0.52, 0.845),
  st(-1.08, -0.23, 0.615, 0.47, 0.695, 0.836, 0.55, 0.945, 0.045, 0.535, 0.755),
  st(-1.17, -0.2, 0.61, 0.47, 0.69, 0.8, 0.545, 0.908, 0.035, 0.595, 0.64),
  st(-1.32, -0.1, 0.6, 0.46, 0.675, 0.71, 0.53, 0.822, 0.02),
  st(-1.47, 0.04, 0.58, 0.45, 0.655, 0.615, 0.505, 0.715, 0.01),
  st(-1.61, 0.19, 0.55, 0.42, 0.62, 0.53, 0.47, 0.612, 0),
  st(-1.74, 0.29, 0.5, 0.39, 0.56, 0.455, 0.42, 0.505, 0),
  st(-1.83, 0.3, 0.41, 0.34, 0.46, 0.37, 0.34, 0.38, 0),
];

/** The stretches of the loft that are window: [first, last] station of each. */
const WINDOWS: [number, number][] = [[1, 5], [6, 10]];

/**
 * The nose, from the same section as the cabin's front so the two meet without
 * a step, reaching well forward between the fenders.
 */
const NOSE: Station[] = [
  CAB[0],
  st(1.1, -0.24, 0.5, 0.34, 0.635, 0.45, 0.53, 0.57, 0.015),
  st(1.5, -0.22, 0.47, 0.3, 0.6, 0.41, 0.49, 0.545, 0),
  st(1.86, -0.2, 0.46, 0.23, 0.56, 0.33, 0.44, 0.465, 0),
  st(2.06, -0.15, 0.42, 0.14, 0.49, 0.23, 0.37, 0.345, 0),
  st(2.15, -0.09, 0.32, 0.07, 0.37, 0.13, 0.27, 0.21, 0),
];

/** Half width of the stripe down the middle. */
const STRIPE = 0.12;

/** Left half of a section, bottom to crown. Points 4 and 5 are the window's foot and head. */
const half = (s: Station): P3[] => {
  // A point at height `y` on the slope from the belt line up to the roof edge.
  const slope = (y: number): P3 => {
    const t = THREE.MathUtils.clamp((y - s.yl) / Math.max(1e-3, s.ys - s.yl), 0, 1);
    return [THREE.MathUtils.lerp(s.wl - 0.012, s.ws, t), y, s.z];
  };
  return [
    [s.wb, s.yb, s.z],
    [s.wl + s.b * 0.65, s.yb + (s.yl - s.yb) * 0.22, s.z],
    [s.wl + s.b, s.yb + (s.yl - s.yb) * 0.56, s.z],
    [s.wl - 0.012, s.yl, s.z],
    slope(s.w0),
    slope(s.w1),
    [s.ws, s.ys, s.z],
    [s.ws * 0.66, s.ys + (s.yt - s.ys) * 0.72, s.z],
    [STRIPE, s.yt, s.z],
  ];
};

/** The section at any `z`, between the two stations around it. */
function section(z: number, list: Station[] = CAB): Station {
  const at = (k: keyof Station) => along(list, z, (s) => s.z, (s) => s[k]);
  return st(z, at('yb'), at('wb'), at('yl'), at('wl'), at('ys'), at('ws'), at('yt'), at('b'), at('w0'), at('w1'));
}

/** Height of the roof (or tail, or windscreen) above the point (x, z). */
function topY(x: number, z: number): number {
  const h = half(section(z));
  const ax = Math.abs(x);
  for (let k = 7; k >= 3; k--) {
    const [x0, y0] = h[k + 1];
    const [x1, y1] = h[k];
    if (ax <= x1) return y0 + (y1 - y0) * THREE.MathUtils.clamp((ax - x0) / (x1 - x0), 0, 1);
  }
  return h[6][1];
}

/** Half width of the body's side at height `y`. */
function sideX(z: number, y: number, list: Station[] = CAB): number {
  const h = half(section(z, list));
  let k = 0;
  while (k < 2 && h[k + 1][1] < y) k++;
  const t = THREE.MathUtils.clamp((y - h[k][1]) / (h[k + 1][1] - h[k][1]), 0, 1);
  return h[k][0] + (h[k + 1][0] - h[k][0]) * t;
}

/** What band `k` (0 sill .. 7 roof, 8 stripe) between section i and i+1 is made of. */
function band(i: number, k: number): Slot | null {
  // The side windows, with the B-pillar between them.
  if (k === 4 && WINDOWS.some(([a, b]) => i >= a && i < b)) return null;
  // Dark sills.
  if (k === 0) return Slot.Liner;
  if (k === 8) return Slot.Stripe;
  return Slot.Body;
}

/**
 * A window laid just proud of the shell: `cols` are [x, z of the lower edge,
 * z of the upper edge] from one side to the other, with a chrome seal round it.
 * Returns the vertices of the window itself, for the breakable glass over it.
 */
function pane(m: PaintMesher, low: boolean, cols: [number, number, number][]): VertexRange {
  const at = (x: number, z: number, lift = 0.012): V => v(x, topY(x, z) + lift, z + (z > 0 ? lift : -lift));
  const from = m.pos.length / 3;
  for (let i = 0; i < cols.length - 1; i++) {
    const [x0, a0, b0] = cols[i];
    const [x1, a1, b1] = cols[i + 1];
    m.quad([at(x0, a0), at(x1, a1), at(x0, b0), at(x1, b1)], null, v(0, 0, -0.2), Slot.Glass);
  }
  const range: VertexRange = [from, m.pos.length / 3];
  if (low) return range;
  const rim = [...cols.map(([x, a]) => at(x, a, 0.016)), ...cols.map(([x, , b]) => at(x, b, 0.016)).reverse()];
  rim.forEach((p, i) => m.tube(p, rim[(i + 1) % rim.length], 0.015, Slot.Chrome, 3));
  return range;
}

/** A point lying on the slope of the cabin's side at (z, y), on side `s`. */
function onSide(z: number, y: number, s: number): V {
  const c = section(z);
  const t = (y - c.yl) / Math.max(1e-3, c.ys - c.yl);
  return v((THREE.MathUtils.lerp(c.wl - 0.012, c.ws, t) + 0.006) * s, y, z);
}

/** A flat band of trim just outside a window's outline, given as (z, y) corners. */
function trim(m: PaintMesher, s: number, outline: [number, number][]): void {
  const pts = outline.filter((p, i) => {
    const q = outline[(i + 1) % outline.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.012;
  });
  const n = pts.length;
  // Which way round the outline goes decides which side is out.
  const turn = Math.sign(pts.reduce((sum, [z, y], i) => sum + z * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * y, 0));
  const out = (i: number): [number, number] => {
    const normal = (a: [number, number], b: [number, number]): [number, number] => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [((b[1] - a[1]) / len) * turn, ((a[0] - b[0]) / len) * turn];
    };
    const p = pts[i];
    const a = normal(pts[(i + n - 1) % n], p);
    const b = normal(p, pts[(i + 1) % n]);
    // A mitred corner, kept short where the outline turns sharply.
    const k = 0.026 / Math.max(0.6, 1 + a[0] * b[0] + a[1] * b[1]);
    return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k];
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [p, q, po, qo] = [pts[i], pts[j], out(i), out(j)];
    m.quad([onSide(p[0], p[1], s), onSide(po[0], po[1], s), onSide(q[0], q[1], s), onSide(qo[0], qo[1], s)], null, v(0, 0.5, p[0]), Slot.Chrome);
  }
}

/** The cabin and tail as a loft, with smoked side windows and a dark lining behind them. */
function shell(m: PaintMesher, glass: GetGlass, low: boolean): PaneRanges {
  for (let i = 0; i < CAB.length - 1; i++) {
    const a = half(CAB[i]);
    const b = half(CAB[i + 1]);
    const inside = v(0, -0.1, (CAB[i].z + CAB[i + 1].z) / 2);
    const strip = (p: P3, q: P3, r: P3, s: P3, k: number) => {
      const slot = band(i, k);
      const quad: [V, V, V, V] = [v(...p), v(...q), v(...r), v(...s)];
      if (slot === null) {
        const uv = quad.map((c): UV => [c.z * 0.55, c.y * 0.9]) as [UV, UV, UV, UV];
        glass(p[0] > 0 ? 'glassL' : 'glassR').quad(quad, uv, inside);
        return;
      }
      // Lined where it can be seen into (the same corners, so dents move both).
      if (CAB[i].z > -1.2 && k >= (low ? 5 : 4)) m.sheet(quad, inside, slot, Slot.Liner);
      else m.quad(quad, null, inside, slot);
    };
    const flip = (p: P3): P3 => [-p[0], p[1], p[2]];
    for (let k = 0; k < a.length - 1; k++) {
      strip(a[k], a[k + 1], b[k], b[k + 1], k);
      strip(flip(a[k]), flip(a[k + 1]), flip(b[k]), flip(b[k + 1]), k);
    }
    strip(a[8], flip(a[8]), b[8], flip(b[8]), 8);
    // A floor under the tail, over the engine.
    if (CAB[i].z < -0.9) m.quad([v(...a[0]), v(...flip(a[0])), v(...b[0]), v(...flip(b[0]))], null, v(0, 2, CAB[i].z), Slot.Motor);
  }
  // Close both ends.
  for (const [s, slot, dir] of [[CAB[0], Slot.Liner, -1], [CAB[CAB.length - 1], Slot.Body, -1]] as const) {
    const h = half(s);
    const ring = [...h.map((p) => v(...p)), ...h.map((p) => v(-p[0], p[1], p[2])).reverse()];
    const from = v(0, (s.yb + s.yt) / 2, s.z - 0.3 * dir);
    for (let k = 1; k < ring.length - 1; k++) m.tri([ring[0], ring[k], ring[k + 1]], null, from, slot);
  }
  // The windscreen: nearly upright, one piece, with rounded corners.
  const t = (k: number) => THREE.MathUtils.lerp(0.7, 0.52, k);
  const screen: [number, number, number][] = [[0.52, 0.2, 0.76], [0.47, 0.11, 0.87], [0.37, 0.09, 0.9], [0.12, 0.07, 0.92]].map(([x, a, b]) => [x, t(a), t(b)]);
  const windscreen = pane(m, low, [...screen, ...[...screen].reverse().map(([x, a, b]): [number, number, number] => [-x, a, b])]);
  // The little oval rear window.
  const rear: [number, number, number][] = [[0.38, -1.47, -1.25], [0.31, -1.54, -1.18], [0.13, -1.57, -1.15]];
  const rearGlass = pane(m, low, [...rear, ...[...rear].reverse().map(([x, a, b]): [number, number, number] => [-x, a, b])]);
  const panes = { windscreen, rearGlass };
  if (low) return panes;
  // White trim round the side windows and across the quarter light.
  for (const side of [1, -1]) {
    for (const [a, b] of WINDOWS) {
      const stations = CAB.slice(a, b + 1);
      trim(m, side, [...stations.map((s): [number, number] => [s.z, s.w0]), ...[...stations].reverse().map((s): [number, number] => [s.z, s.w1])]);
    }
    const bar = CAB[3];
    const flat = (z: number, y: number): V => onSide(z, y, side);
    m.quad([flat(bar.z, bar.w0), flat(bar.z - 0.022, bar.w0), flat(bar.z, bar.w1), flat(bar.z - 0.022, bar.w1)], null, v(0, 0.5, bar.z), Slot.Chrome);
    m.box(0.02, 0.028, 0.12, (sideX(-0.18, 0.38) + 0.012) * side, 0.38, -0.18, Slot.Chrome);
    // The door's shut lines.
    for (const z of [0.64, -0.3]) run(m, Slot.BodyDark, 0.011, 3, side, [-0.2, -0.03, 0.2, 0.47].map((y): P3 => [sideX(z, y) + 0.004, y, z]));
  }
  // Louvres in the engine lid.
  for (let k = 0; k < 3; k++) {
    const z = -1.62 - k * 0.048;
    for (const x of [-0.23, 0.23]) m.box(0.24, 0.016, 0.026, x, topY(x, z) + 0.006, z, Slot.Ink, -0.72);
  }
  return panes;
}

// ---------------------------------------------------------------- the nose

/** Bands of one side of the loft between two sections, and the strip over the crown. */
function skin(m: PaintMesher, a: Station, b: Station, from: number, lift: number, stripe: boolean): void {
  const inside = v(0, -0.3, (a.z + b.z) / 2);
  const pa = half(a);
  const pb = half(b);
  const at = (p: P3, s: number): V => v(p[0] * s, p[1] + lift, p[2]);
  for (const s of [1, -1])
    for (let k = from; k < pa.length - 1; k++) m.quad([at(pa[k], s), at(pa[k + 1], s), at(pb[k], s), at(pb[k + 1], s)], null, inside, k === 0 ? Slot.Liner : Slot.Body);
  m.quad([at(pa[8], 1), at(pa[8], -1), at(pb[8], 1), at(pb[8], -1)], null, inside, stripe ? Slot.Stripe : Slot.Body);
}

/** The rounded nose under the lid. */
function nose(m: PaintMesher, low: boolean): void {
  for (let i = 0; i < NOSE.length - 1; i++) skin(m, NOSE[i], NOSE[i + 1], 0, 0, i < 3);
  const h = half(NOSE[NOSE.length - 1]);
  const end = [...h.map((p) => v(...p)), ...h.map((p) => v(-p[0], p[1], p[2])).reverse()];
  for (let k = 1; k < end.length - 1; k++) m.tri([end[0], end[k], end[k + 1]], null, v(0, 0, 1.5), Slot.Body);
  // Amber blinkers: the headlamps are out in the fenders.
  for (const s of [1, -1]) m.box(0.08, 0.045, 0.025, 0.23 * s, -0.01, 2.15, Slot.Amber);
  // Brackets the front coilovers hang from.
  for (const s of [1, -1]) run(m, Slot.Cage, 0.034, low ? 3 : 6, s, [[0.36, 0.13, 1.32], [0.5, 0.22, 1.36], [0.36, 0.13, 1.46]]);
}

/** The lid over the nose: it pops loose in a front hit. */
function lid(m: PaintMesher): void {
  for (let i = 0; i < 3; i++) skin(m, NOSE[i], NOSE[i + 1], 6, 0.008, true);
}

// ---------------------------------------------------------------- fenders

/** Height of the middle of a fender's arch: the standing wheel's centre. */
const ARCH_Y = -0.34;

/** A value of the station (or nose cut) list at `z`, between the two around it. */
function along<T>(list: T[], z: number, zOf: (t: T) => number, value: (t: T) => number): number {
  const sorted = [...list].sort((a, b) => zOf(a) - zOf(b));
  let i = 0;
  while (i < sorted.length - 2 && zOf(sorted[i + 1]) < z) i++;
  const a = sorted[i];
  const b = sorted[i + 1];
  const t = THREE.MathUtils.clamp((z - zOf(a)) / (zOf(b) - zOf(a)), 0, 1);
  return THREE.MathUtils.lerp(value(a), value(b), t);
}

/** Where a fender's inner flange meets the body beside the point (y, z): [x, y, z]. */
function anchor(front: boolean, y: number, z: number): P3 {
  if (front) {
    const az = THREE.MathUtils.clamp(z, 0.7, 2.07);
    const s = section(az, NOSE);
    const ay = THREE.MathUtils.clamp(y, s.yb + 0.02, s.yl);
    return [sideX(az, ay, NOSE) - 0.02, ay, az];
  }
  const az = THREE.MathUtils.clamp(z, -1.5, -0.6);
  const cab = (value: (s: Station) => number) => along(CAB, az, (s) => s.z, value);
  return [cab((s) => s.wl) - 0.06, THREE.MathUtils.clamp(y, cab((s) => s.yb) + 0.02, cab((s) => s.yl)), az];
}

/**
 * The body inside a wheel arch, painted dark: a skin lying just proud of the
 * panels from the wheel's centre height up to under the fender.
 */
function wheelArch(m: PaintMesher, s: number, front: boolean, low: boolean): void {
  const zc = front ? BUGGY_LAYOUT.frontZ : BUGGY_LAYOUT.rearZ;
  const list = front ? NOSE : CAB;
  const n = low ? 4 : 8;
  const at = (i: number, r: number): V => {
    const a = (i / n) * Math.PI;
    const z = zc + Math.cos(a) * r;
    const y = ARCH_Y + Math.sin(a) * r;
    return v((sideX(z, y, list) + 0.042) * s, y, z);
  };
  const rings = low ? [0, 0.58] : [0, 0.2, 0.4, 0.59];
  for (let k = 0; k < rings.length - 1; k++)
    for (let i = 0; i < n; i++) m.quad([at(i, rings[k]), at(i, rings[k + 1]), at(i + 1, rings[k]), at(i + 1, rings[k + 1])], null, v(0, ARCH_Y, zc), Slot.Ink);
}

/**
 * A fender over the wheel at `zc`, from angle `a0` to `a1` (0 = straight ahead,
 * 90 = on top), on side `s`. Its inner flange runs into the body, so the two
 * read as one piece; a chrome-edged lip finishes the outside.
 */
function fender(m: PaintMesher, s: number, front: boolean, a0: number, a1: number, low: boolean): void {
  const n = low ? 4 : 11;
  const zc = front ? BUGGY_LAYOUT.frontZ : BUGGY_LAYOUT.rearZ;
  // [x, radius] across the fender: shoulder by the body, crown, outer roll, lip.
  const cut: [number, number][] = [[0.66, 0.61], [0.82, 0.665], [0.94, 0.65], [0.99, 0.605]];
  const point = (i: number, x: number, r: number): P3 => {
    const a = THREE.MathUtils.degToRad(a0 + ((a1 - a0) * i) / n);
    return [x, ARCH_Y + Math.sin(a) * r, zc + Math.cos(a) * r];
  };
  const ring = (i: number): V[] => {
    const first = point(i, cut[0][0], cut[0][1]);
    return [anchor(front, first[1] - 0.04, first[2]), ...cut.map(([x, r]) => point(i, x, r))].map((p) => v(p[0] * s, p[1], p[2]));
  };
  const mid = v(0.82 * s, ARCH_Y, zc);
  for (let i = 0; i < n; i++) {
    const a = ring(i);
    const b = ring(i + 1);
    for (let k = 0; k < a.length - 1; k++) m.sheet([a[k], a[k + 1], b[k], b[k + 1]], mid, k === 3 ? Slot.Accent : Slot.Body, Slot.Ink);
  }
  wheelArch(m, s, front, low);
}

/**
 * A headlamp set into the nose of a front fender: the fender swells into a
 * round housing that fades back into its crown.
 */
function headlamp(m: PaintMesher, s: number, low: boolean): void {
  const n = low ? 6 : 12;
  const { y, z, r } = HEAD;
  const x = HEAD.x * s;
  // [z, centre y, radius] from the lens back into the fender.
  const rings: [number, number, number][] = [[z - 0.01, y, r + 0.018], [z - 0.08, y, r + 0.02], [z - 0.22, y + 0.005, r - 0.045], [z - 0.34, y + 0.01, 0.02]];
  const at = ([rz, cy, rr]: [number, number, number], i: number): V => {
    const a = (i / n) * Math.PI * 2;
    return v(x + Math.cos(a) * rr, cy + Math.sin(a) * rr, rz);
  };
  for (let k = 0; k < rings.length - 1; k++) {
    const inside = v(x, rings[k][1], (rings[k][0] + rings[k + 1][0]) / 2);
    for (let i = 0; i < n; i++) m.quad([at(rings[k], i), at(rings[k], i + 1), at(rings[k + 1], i), at(rings[k + 1], i + 1)], null, inside, Slot.Body);
  }
  m.add(new THREE.RingGeometry(r - 0.004, r + 0.018, n).translate(x, y, z - 0.01), Slot.Chrome);
  if (!low) m.add(new THREE.RingGeometry(r - 0.026, r - 0.004, n).translate(x, y, z - 0.012), Slot.Steel);
  m.add(disc(r - 0.004, n, x, y, z - 0.014, 1), Slot.Lens);
}

/** One front fender with its headlamp: they come off in a side or corner hit. */
function frontFender(m: PaintMesher, s: number, low: boolean): void {
  fender(m, s, true, 28, 165, low);
  headlamp(m, s, low);
}

/** The running board that joins a front fender to the rear one. */
function runningBoard(m: PaintMesher, s: number, low: boolean): void {
  m.box(0.34, 0.045, 1.54, 0.76 * s, -0.215, 0.02, Slot.Cage);
  if (!low) m.box(0.035, 0.06, 1.54, 0.935 * s, -0.212, 0.02, Slot.Chrome);
}

// ---------------------------------------------------------------- the rest

/** Front bull bar with a skid plate under the nose. */
function bullBar(m: PaintMesher, seg: number): void {
  for (const s of [1, -1]) {
    run(m, Slot.Cage, 0.04, seg, s, [[0.3, -0.18, 2.02], [0.34, -0.17, 2.23], [0.43, 0.03, 2.22], [0.4, 0.14, 2.06], [0.34, 0.15, 1.86]]);
    run(m, Slot.Cage, 0.03, seg, s, [[0.43, 0.03, 2.22], [0.56, -0.06, 2.02], [0.4, -0.18, 1.94]]);
  }
  cross(m, Slot.Cage, 0.04, seg, 0.34, -0.17, 2.23);
  cross(m, Slot.Cage, 0.03, seg, 0.4, -0.05, 2.23);
  m.sheet([v(0.3, -0.34, 1.65), v(-0.3, -0.34, 1.65), v(0.34, -0.17, 2.22), v(-0.34, -0.17, 2.22)], v(0, 1, 1.9), Slot.Chrome, Slot.Steel);
}

/** The cage round the engine: it comes off in a hard rear hit. */
function rearCage(m: PaintMesher, seg: number): void {
  for (const s of [1, -1]) {
    run(m, Slot.Cage, 0.04, seg, s, [[0.55, -0.2, -1.2], [0.56, -0.18, -2.06], [0.57, 0.16, -2.08], [0.56, 0.3, -1.76]]);
    run(m, Slot.Cage, 0.028, seg, s, [[0.56, -0.18, -2.06], [0.55, 0.24, -1.62]]);
  }
  cross(m, Slot.Cage, 0.04, seg, 0.56, -0.18, -2.06);
  cross(m, Slot.Cage, 0.034, seg, 0.57, 0.16, -2.08);
}

/** The bare air-cooled flat four, its gearbox and exhaust stingers, and the floor. */
function underside(m: PaintMesher, low: boolean): void {
  const n = low ? 6 : 10;
  // Back to where the tail's floor starts, and out to the sills.
  m.box(1.24, 0.04, 1.73, 0, -0.3, -0.075, Slot.CageLight);
  // A belly pan under the nose, following its bottom edge.
  for (let i = 0; i < NOSE.length - 1; i++) {
    const a = NOSE[i];
    const b = NOSE[i + 1];
    m.quad([v(a.wb, a.yb, a.z), v(-a.wb, a.yb, a.z), v(b.wb, b.yb, b.z), v(-b.wb, b.yb, b.z)], null, v(0, 1, (a.z + b.z) / 2), Slot.CageLight);
  }
  // The front axle's two tubes, bare across the nose.
  cross(m, Slot.CageLight, 0.055, low ? 4 : 7, 0.4, -0.23, 1.45);
  cross(m, Slot.CageLight, 0.05, low ? 4 : 7, 0.4, 0.0, 1.5);
  // Gearbox, crankcase, a cylinder bank each side.
  m.box(0.3, 0.2, 0.36, 0, -0.14, -1.38, Slot.Motor);
  m.box(0.34, 0.24, 0.36, 0, -0.09, -1.73, Slot.MotorLight);
  for (const s of [1, -1]) {
    m.box(0.2, 0.15, 0.3, 0.27 * s, -0.12, -1.74, Slot.Motor);
    m.box(0.07, 0.17, 0.32, 0.4 * s, -0.12, -1.74, Slot.Chrome);
    if (!low) for (let k = 0; k < 3; k++) m.box(0.19, 0.19, 0.026, 0.26 * s, -0.12, -1.64 - k * 0.1, Slot.Steel);
    // Carburettor and its round air filter.
    if (!low) m.tube(v(0.24 * s, -0.04, -1.74), v(0.26 * s, 0.09, -1.74), 0.035, Slot.Steel, 5);
    m.add(new THREE.CylinderGeometry(0.085, 0.085, 0.07, n).translate(0.26 * s, 0.12, -1.74), Slot.Chrome);
    // Headers into the stingers: up, back and flared.
    run(m, Slot.Steel, 0.038, low ? 3 : 6, s, [[0.3, -0.18, -1.72], [0.4, -0.16, -1.96], [STINGER.x, 0.02, -2.09]]);
    run(m, Slot.Chrome, 0.05, n, s, [[STINGER.x, 0.02, -2.09], [STINGER.x, STINGER.y - 0.06, STINGER.z + 0.01]]);
    m.tube(v(STINGER.x * s, STINGER.y - 0.06, STINGER.z + 0.01), v(STINGER.x * s, STINGER.y, STINGER.z), 0.068, Slot.Chrome, n);
    m.add(new THREE.CircleGeometry(0.062, n).rotateX(-Math.PI / 2).translate(STINGER.x * s, STINGER.y - 0.005, STINGER.z), Slot.Ink);
  }
  // The fan housing standing over it all, with its pulley and belt.
  m.add(can(0.2, 0.2, 0.15, n + 2, 0, 0.07, -1.72), Slot.Stripe);
  m.add(disc(0.13, n, 0, 0.07, -1.797, -1), Slot.Motor);
  m.add(can(0.07, 0.07, 0.05, n, 0, 0.07, -1.815), Slot.Chrome);
  m.add(can(0.085, 0.085, 0.04, n, 0, -0.12, -1.93), Slot.Chrome);
  if (!low) for (const s of [1, -1]) m.tube(v(0.068 * s, 0.07, -1.83), v(0.083 * s, -0.12, -1.93), 0.012, Slot.Ink, 3);
}

function cockpit(m: PaintMesher, low: boolean): void {
  const z = -0.06;
  for (const s of [1, -1]) {
    const x = 0.3 * s;
    // Big helmets: they are what shows through the windows.
    const helmet = s > 0 ? Slot.Plate : Slot.Stripe;
    m.ball(0.15, 0.155, 0.16, x, 0.62, z, helmet, low ? 6 : 9);
    m.box(0.2, 0.06, 0.05, x, 0.625, z + 0.14, Slot.Ink);
    m.box(0.4, 0.66, 0.12, x, 0.14, z - 0.22, Slot.Seat, -0.12);
    m.box(0.3, 0.32, 0.2, x, 0.33, z - 0.04, Slot.Suit);
    if (low) continue;
    for (const dx of [-0.07, 0.07]) m.box(0.045, 0.26, 0.02, x + dx, 0.34, z + 0.068, Slot.Belt);
    m.tube(v(x + 0.11 * s, 0.43, z), v(x + 0.05 * s, 0.3, z + 0.36), 0.04, Slot.Suit, 5);
  }
  m.box(1.14, 0.12, 0.2, 0, 0.27, 0.56, Slot.Seat);
  if (!low) m.add(new THREE.TorusGeometry(0.15, 0.024, 4, 10).rotateX(-0.4).translate(0.3, 0.32, 0.31), Slot.Seat);
  // The roll hoop behind the crew.
  for (const s of [1, -1]) run(m, Slot.Chrome, 0.035, low ? 3 : 6, s, [[0.55, -0.28, -0.58], [0.46, 0.84, -0.58], [0, 0.94, -0.58]]);
}

/** Seven-segment strokes of a digit: a b c d e f g. */
const SEGMENTS = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
const STROKE: Record<string, [number, number, boolean]> = { a: [0, 1, true], b: [1, 0.5, false], c: [1, -0.5, false], d: [0, -1, true], e: [-1, -0.5, false], f: [-1, 0.5, false], g: [0, 0, true] };

/**
 * Where a digit can stand on a plate: alone in the middle, as the tens, as the
 * units, and a lone 1 (its two strokes in the middle).
 */
export const enum Cell {
  Alone,
  Tens,
  Units,
  One,
}

/** Whether a stroke of a cell is inked for a racing number (0-99). */
export function inked(number: number, cell: Cell, stroke: string): boolean {
  if (number < 10) return number === 1 ? cell === Cell.One : cell === Cell.Alone && SEGMENTS[number].includes(stroke);
  if (cell === Cell.Tens) return SEGMENTS[Math.floor(number / 10)].includes(stroke);
  return cell === Cell.Units && SEGMENTS[number % 10].includes(stroke);
}

/**
 * A plate's number as tiles that never overlap: every stroke of every cell,
 * cut along each other's edges, `u` towards the reader's right and `v` up, in
 * metres for digits `size` half high. Each tile lists the strokes over it, so
 * any number is the same tiles in ink or in the plate's colour (no overlaps,
 * so nothing flickers, and the shape never changes).
 */
function numberTiles(size: number): { u0: number; u1: number; v0: number; v1: number; strokes: [Cell, string][] }[] {
  const w = size * 0.55;
  const t = size * 0.34;
  const gap = w * 2 + t * 1.8;
  const bars: { cell: Cell; k: string; u0: number; u1: number; v0: number; v1: number }[] = [];
  [0, -gap / 2, gap / 2, -w].forEach((at, cell) => {
    for (const k of cell === Cell.One ? 'bc' : 'abcdefg') {
      const [x, y, flat] = STROKE[k];
      const bw = (flat ? w * 2 + t : t) / 2;
      const bh = (flat ? t : size + t * 0.4) / 2;
      bars.push({ cell, k, u0: at + x * w - bw, u1: at + x * w + bw, v0: y * size - bh, v1: y * size + bh });
    }
  });
  const cuts = (a: number[]) => [...new Set(a.map((x) => Math.round(x * 1e5) / 1e5))].sort((p, q) => p - q);
  const us = cuts(bars.flatMap((b) => [b.u0, b.u1]));
  const vs = cuts(bars.flatMap((b) => [b.v0, b.v1]));
  const tiles: ReturnType<typeof numberTiles> = [];
  for (let j = 0; j < vs.length - 1; j++) {
    const v = (vs[j] + vs[j + 1]) / 2;
    let last: (typeof tiles)[number] | null = null;
    let key = '';
    for (let i = 0; i < us.length - 1; i++) {
      const u = (us[i] + us[i + 1]) / 2;
      const over = bars.filter((b) => u > b.u0 && u < b.u1 && v > b.v0 && v < b.v1);
      const k = over.map((b) => b.cell + b.k).join();
      // Neighbours under the same strokes are always the same colour: one tile.
      if (over.length && last && k === key && last.u1 === us[i]) last.u1 = us[i + 1];
      else if (over.length) tiles.push((last = { u0: us[i], u1: us[i + 1], v0: vs[j], v1: vs[j + 1], strokes: over.map((b) => [b.cell, b.k]) }));
      else last = null;
      key = k;
    }
  }
  return tiles;
}

/** The racing number's tiles in a part's geometry (vertex ranges), for `BuggyModel.setNumber`. */
export interface NumberTiles {
  part: PartName;
  tiles: { from: number; to: number; strokes: [Cell, string][] }[];
}

/** Number plates on the doors and the roof, the snorkel, the whip, mirrors and side steps. */
function trimmings(m: PaintMesher, low: boolean, number: NumberTiles): void {
  const seg = low ? 3 : 6;
  // Tiles start in the plate's colour; the model inks its number.
  const tile = (tl: ReturnType<typeof numberTiles>[number], at: (u: number, v: number) => V, inside: V) => {
    const from = m.vertices;
    m.quad([at(tl.u0, tl.v0), at(tl.u0, tl.v1), at(tl.u1, tl.v0), at(tl.u1, tl.v1)], null, inside, Slot.Plate);
    number.tiles.push({ from, to: m.vertices, strokes: tl.strokes });
  };
  for (const s of [1, -1]) {
    const y = 0.065;
    const z = -0.1;
    // The plate is bent round the belly of the door.
    const on = (py: number, pz: number, lift: number): V => v((sideX(pz, py) + lift) * s, py, pz);
    for (const [y0, y1, slot] of [[-0.09, 0.13, Slot.Plate], [0.13, 0.22, Slot.Plate], [-0.115, -0.09, Slot.Stripe], [0.22, 0.245, Slot.Stripe]] as const)
      for (const [z0, z1] of [[z - 0.24, z], [z, z + 0.24]]) m.quad([on(y0, z0, 0.014), on(y1, z0, 0.014), on(y0, z1, 0.014), on(y1, z1, 0.014)], null, v(0, y, z), slot);
    // Seen from the left (+x) the reader's right is -z. The number lies flat
    // on the plate, following its bend.
    for (const tl of numberTiles(0.1)) tile(tl, (u, up) => on(y + up, z - u * s, 0.021), v(0, y, z));
    // Round mirrors on stalks.
    if (!low) {
      run(m, Slot.Cage, 0.016, 4, s, [[0.68, 0.38, 0.6], [0.82, 0.49, 0.62]]);
      m.ball(0.075, 0.065, 0.055, 0.84 * s, 0.51, 0.62, Slot.Chrome, 8);
    }
    // Coilover mounts, standing off the tail.
    run(m, Slot.Cage, 0.036, seg, s, [[0.56, 0.19, -0.98], [0.62, 0.24, -1.14], [0.54, 0.17, -1.28]]);
  }
  // The number on the roof, under the rack, for the chase camera (up is towards the nose).
  const nz = -0.45;
  const ny = topY(0, nz) + 0.006;
  if (low) m.add(new THREE.PlaneGeometry(0.56, 0.34).rotateX(-Math.PI / 2).translate(0, ny, nz), Slot.Plate);
  else m.box(0.56, 0.012, 0.34, 0, ny, nz, Slot.Plate);
  for (const tl of numberTiles(0.12)) tile(tl, (u, up) => v(-u, ny + 0.01, nz + up), v(0, ny - 1, nz));
  // Snorkel up the right rear pillar, with its mushroom cap.
  run(m, Slot.Cage, 0.058, seg + 1, -1, [[0.58, 0.42, -1.62], [0.68, 0.58, -1.52], [0.6, 0.86, -1.34]]);
  m.add(new THREE.CylinderGeometry(0.11, 0.09, 0.09, low ? 6 : 10).translate(-0.6, 0.91, -1.33), Slot.Chrome);
  m.add(new THREE.SphereGeometry(0.11, low ? 6 : 10, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).translate(-0.6, 0.955, -1.33), Slot.Stripe);
  // A whip aerial with a pennant.
  m.tube(v(0.62, 0.42, -1.45), v(0.66, 1.72, -1.68), 0.009, Slot.Cage, 3);
  const flag: [V, V, V] = [v(0.66, 1.72, -1.68), v(0.656, 1.56, -1.652), v(0.66, 1.64, -1.98)];
  m.tri(flag, null, v(-1, 1.58, -1.6), Slot.Stripe);
  m.tri(flag, null, v(2, 1.58, -1.6), Slot.Stripe);
}

/** The roof rack's floor and the top of its basket rail. */
const RACK_Y = 1.1;
const RIM_Y = 1.245;

/**
 * A basket rack: black rails with rounded loops round the sides and back, a
 * floor of wooden slats, and four feet down to the roof gutters.
 */
function roofRack(m: PaintMesher, low: boolean): void {
  const x = 0.54;
  const front = 0.42;
  const back = -1.06;
  const slat = low ? 3 : 4;
  for (const s of [1, -1]) {
    run(m, Slot.Cage, 0.024, slat, s, [[x, RACK_Y, front], [x, RACK_Y, back]]);
    for (const z of [0.26, -0.96]) {
      const gutter = section(z);
      run(m, Slot.Cage, 0.022, 3, s, [[x, RACK_Y, z], [gutter.ws + 0.012, gutter.ys, z]]);
      if (!low) m.box(0.06, 0.07, 0.1, (gutter.ws + 0.012) * s, gutter.ys, z, Slot.Cage);
    }
  }
  for (const z of [front, back]) cross(m, Slot.Cage, 0.022, slat, x, RACK_Y, z);
  // Wooden slats (ULTRA LOW: three flat ones).
  for (const z of low ? [0.16, -0.32, -0.8] : [0.27, 0.036, -0.198, -0.432, -0.666, -0.9]) {
    if (low) m.add(new THREE.PlaneGeometry(x * 2, 0.1).rotateX(-Math.PI / 2).translate(0, RACK_Y + 0.012, z), Slot.Wood);
    else m.box(x * 2, 0.022, 0.085, 0, RACK_Y + 0.008, z, Slot.Wood);
  }
  if (low) {
    for (const s of [1, -1]) run(m, Slot.Cage, 0.024, 3, s, [[x, RACK_Y, front], [x, RIM_Y, front - 0.06], [x, RIM_Y, back], [x, RACK_Y, back]]);
    return;
  }
  // One loop between two points, standing on the floor: its corners cut round.
  const loop = (a: P3, b: P3) => {
    const at = (t: number, y: number): V => v(a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t);
    const lo = RACK_Y + 0.015;
    const c = 0.17;
    const pts = [at(c, lo), at(0.02, lo + 0.05), at(0.02, RIM_Y - 0.05), at(c, RIM_Y), at(1 - c, RIM_Y), at(0.98, RIM_Y - 0.05), at(0.98, lo + 0.05), at(1 - c, lo)];
    for (let i = 0; i < pts.length - 1; i++) m.tube(pts[i], pts[i + 1], 0.019, Slot.Cage, 3);
  };
  const step = (front - back) / 4;
  for (let i = 0; i < 4; i++) for (const s of [1, -1]) loop([x * s, 0, front - i * step], [x * s, 0, front - (i + 1) * step]);
  for (const s of [1, -1]) loop([x * s, 0, back], [0, 0, back]);
}

/** Four round lamps on a bar at the front of the rack. */
function lightBar(m: PaintMesher, low: boolean): void {
  const sides = low ? 6 : 10;
  const { y, z, r } = BAR;
  cross(m, Slot.Cage, 0.025, low ? 3 : 6, 0.48, y - 0.085, z - 0.05);
  for (const s of [1, -1]) run(m, Slot.Cage, 0.025, low ? 3 : 6, s, [[0.46, y - 0.085, z - 0.05], [0.54, RACK_Y, 0.42]]);
  for (const s of [1, -1])
    for (const bx of BAR.xs) {
      const x = bx * s;
      m.add(can(r, r * 0.7, 0.11, sides, x, y, z, true), Slot.Cage);
      m.add(disc(r * 0.7, sides, x, y, z - 0.055, -1), Slot.Stripe);
      m.add(disc(r - 0.01, sides, x, y, z + 0.05, 1), Slot.Lens);
    }
}

function tailLamps(m: PaintMesher, low: boolean): void {
  const { x, y, z, r } = TAIL;
  const n = low ? 6 : 10;
  for (const s of [1, -1]) {
    m.add(can(r + 0.018, r + 0.018, 0.07, n, x * s, y, z + 0.042), Slot.Chrome);
    m.add(disc(r, n, x * s, y, z + 0.005, -1), Slot.TailLens);
  }
}

/** Collects every static part. Returns where the screens are in the shell, and the racing number's tiles. */
export function buildBuggyBody(get: Get, glass: GetGlass, low: boolean): { panes: PaneRanges; number: NumberTiles } {
  const seg = low ? 3 : 6;
  const body = get('shell');
  const panes = shell(body, glass, low);
  nose(body, low);
  for (const s of [1, -1]) {
    fender(body, s, false, 15, 152, low);
    runningBoard(body, s, low);
  }
  underside(get('under'), low);
  cockpit(get('interior'), low);
  lid(get('bonnet'));
  bullBar(get('bumperF'), seg);
  rearCage(get('bumperR'), seg);
  frontFender(get('mirrorL'), 1, low);
  frontFender(get('mirrorR'), -1, low);
  // ULTRA LOW: one draw call fewer (neither of these ever comes off).
  const trim = get(low ? 'shell' : 'trim');
  const number: NumberTiles = { part: low ? 'shell' : 'trim', tiles: [] };
  trimmings(trim, low, number);
  roofRack(trim, low);
  lightBar(get('wing'), low);
  tailLamps(get('lensR'), low);
  return { panes, number };
}

/** Tread blocks round a tyre. */
const BLOCKS = 14;

/**
 * A big round tyre on a fat steel wheel, axle along x, outer face towards +x.
 * The crown is the physics wheel radius. The tread is painted, not modelled.
 */
export function buggyWheel(low: boolean): PaintMesher {
  const m = new PaintMesher();
  const R = BUGGY_LAYOUT.wheelRadius;
  const SEG = low ? 10 : 20;
  // [radius, offset along the axle]: a fat, rounded section.
  const prof: [number, number][] = low
    ? [[0.285, -0.155], [0.43, -0.19], [R, -0.115], [R, 0.115], [0.43, 0.19], [0.285, 0.155]]
    : [[0.285, -0.155], [0.385, -0.19], [0.455, -0.18], [R - 0.012, -0.12], [R, 0], [R - 0.012, 0.12], [0.455, 0.18], [0.385, 0.19], [0.285, 0.155]];
  // Which strips carry the tread, staggered from one to the next.
  const first = low ? 1 : 2;
  const tread = [Slot.Tread, Slot.TreadAlt, Slot.TreadAlt, Slot.Tread];
  const at = (i: number, k: number): V => {
    const a = (i / SEG) * Math.PI * 2;
    return v(prof[k][1], Math.cos(a) * prof[k][0], Math.sin(a) * prof[k][0]);
  };
  for (let i = 0; i < SEG; i++)
    for (let k = 0; k < prof.length - 1; k++) {
      const dr = prof[k + 1][0] - prof[k][0];
      const dx = prof[k + 1][1] - prof[k][1];
      const len = Math.hypot(dr, dx);
      const a = ((i + 0.5) / SEG) * Math.PI * 2;
      // A point just inside this band, so every face looks out of the tyre.
      const ir = (prof[k][0] + prof[k + 1][0]) / 2 - (dx / len) * 0.05;
      const ix = (prof[k][1] + prof[k + 1][1]) / 2 + (dr / len) * 0.05;
      const slot = tread[k - first] ?? Slot.Rubber;
      const from = m.uv.length;
      m.quad([at(i, k), at(i, k + 1), at(i + 1, k), at(i + 1, k + 1)], null, v(ix, Math.cos(a) * ir, Math.sin(a) * ir), slot);
      if (slot !== Slot.Rubber) m.wrap(from, BLOCKS, a > Math.PI ? a - Math.PI * 2 : a);
    }
  const face = (g: THREE.BufferGeometry, x: number) => g.rotateY(Math.PI / 2).translate(x, 0, 0);
  const n = SEG;
  // Inner cap, then the dished wheel with its lip.
  m.add(new THREE.CircleGeometry(0.285, low ? 8 : 12).rotateY(-Math.PI / 2).translate(-0.155, 0, 0), Slot.Rubber);
  m.add(face(new THREE.CircleGeometry(0.248, n), 0.12), Slot.Wheel);
  m.add(face(new THREE.RingGeometry(0.26, 0.287, n), 0.157), Slot.Chrome);
  for (let i = 0; i < n; i++) {
    const p = (k: number, x: number, r: number): V => v(x, Math.cos((k / n) * Math.PI * 2) * r, Math.sin((k / n) * Math.PI * 2) * r);
    const a = ((i + 0.5) / n) * Math.PI * 2;
    m.quad([p(i, 0.157, 0.26), p(i, 0.12, 0.248), p(i + 1, 0.157, 0.26), p(i + 1, 0.12, 0.248)], null, v(0.135, Math.cos(a), Math.sin(a)), Slot.WheelDark);
  }
  // Five small vents and a smooth domed hubcap.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    m.add(face(new THREE.CircleGeometry(0.036, low ? 4 : 6), 0.123).translate(0, Math.cos(a) * 0.178, Math.sin(a) * 0.178), Slot.Ink);
  }
  m.add(new THREE.CylinderGeometry(0.058, 0.11, 0.055, low ? 6 : 12).rotateZ(-Math.PI / 2).translate(0.147, 0, 0), Slot.Chrome);
  return m;
}
