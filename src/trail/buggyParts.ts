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
import { Slot, slotU } from './liveries';

/**
 * Where the wheels sit, for restLength 0.62 and wheelRadius 0.51. The physics
 * preset should use the same mounts; the model itself follows whatever
 * `WheelState.wheelPos` says.
 */
export const BUGGY_LAYOUT = {
  /** Suspension mounts: ±x, y, front and rear z. */
  mountX: 0.88,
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
  zMax: 2.1,
} as const;

/** Round headlamps set into the noses of the front fenders: ±x, y, z of the lens face. */
export const HEAD = { x: 0.81, y: 0.235, z: 2.01, r: 0.11 } as const;
/** Lamps on the front of the roof rack: x positions on the left (+x) side, mirrored for the right. */
export const BAR = { xs: [0.12, 0.36], y: 1.2, z: 0.45, r: 0.082 } as const;
/** Round tail lamps on the rear fenders: ±x, y, z of the lens face. */
export const TAIL = { x: 0.86, y: 0.15, z: -1.93, r: 0.06 } as const;
/** Tip of the right-hand exhaust stinger (flames and pops come out here). */
export const STINGER = { x: 0.4, y: 0.34, z: -2.13 } as const;

/** A Mesher whose colours are palette slots: the slot goes into the UV. */
export class PaintMesher extends Mesher {
  constructor() {
    super([0, 0]);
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

/** One cross-section of the cabin and tail: z, bottom, belt line, roof edge, crown, and how far the side bellies out. */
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
}

const st = (z: number, yb: number, wb: number, yl: number, wl: number, ys: number, ws: number, yt: number, b: number): Station => ({ z, yb, wb, yl, wl, ys, ws, yt, b });

/**
 * From the windscreen's foot back to where the engine lid is chopped off: one
 * long arc over the roof and down the tail, with the doors bellied out.
 */
const CAB: Station[] = [
  st(0.7, -0.28, 0.6, 0.37, 0.67, 0.45, 0.6, 0.54, 0.03),
  st(0.46, -0.29, 0.62, 0.38, 0.7, 0.9, 0.56, 1.02, 0.075),
  st(0.22, -0.29, 0.63, 0.38, 0.715, 0.965, 0.57, 1.11, 0.095),
  st(-0.12, -0.29, 0.63, 0.385, 0.725, 0.985, 0.58, 1.155, 0.1),
  st(-0.2, -0.29, 0.63, 0.385, 0.725, 0.98, 0.58, 1.152, 0.1),
  st(-0.5, -0.29, 0.63, 0.39, 0.715, 0.915, 0.56, 1.1, 0.08),
  st(-0.72, -0.29, 0.62, 0.395, 0.705, 0.805, 0.54, 1.0, 0.045),
  st(-0.96, -0.21, 0.61, 0.395, 0.69, 0.655, 0.52, 0.835, 0.015),
  st(-1.18, -0.09, 0.59, 0.36, 0.665, 0.51, 0.49, 0.65, 0),
  st(-1.4, 0.01, 0.55, 0.29, 0.62, 0.375, 0.43, 0.46, 0),
  st(-1.56, 0.06, 0.5, 0.21, 0.545, 0.27, 0.36, 0.32, 0),
  st(-1.66, 0.09, 0.44, 0.15, 0.46, 0.19, 0.3, 0.225, 0),
];

/** Half width of the stripe down the middle. */
const STRIPE = 0.12;

/** Left half of a section, bottom to crown. */
const half = (s: Station): P3[] => [
  [s.wb, s.yb, s.z],
  [s.wl + s.b * 0.65, s.yb + (s.yl - s.yb) * 0.22, s.z],
  [s.wl + s.b, s.yb + (s.yl - s.yb) * 0.56, s.z],
  [s.wl - 0.015, s.yl, s.z],
  [s.ws, s.ys, s.z],
  [s.ws * 0.66, s.ys + (s.yt - s.ys) * 0.72, s.z],
  [STRIPE, s.yt, s.z],
];

/** The section at any `z`, between the two stations around it. */
function section(z: number): Station {
  const at = (k: keyof Station) => along(CAB, z, (s) => s.z, (s) => s[k]);
  return st(z, at('yb'), at('wb'), at('yl'), at('wl'), at('ys'), at('ws'), at('yt'), at('b'));
}

/** Height of the roof (or tail, or windscreen) above the point (x, z). */
function topY(x: number, z: number): number {
  const h = half(section(z));
  const ax = Math.abs(x);
  for (let k = 5; k >= 3; k--) {
    const [x0, y0] = h[k + 1];
    const [x1, y1] = h[k];
    if (ax <= x1) return y0 + (y1 - y0) * THREE.MathUtils.clamp((ax - x0) / (x1 - x0), 0, 1);
  }
  return h[4][1];
}

/** Half width of the body's side at height `y`. */
function sideX(z: number, y: number): number {
  const h = half(section(z));
  let k = 0;
  while (k < 2 && h[k + 1][1] < y) k++;
  const t = THREE.MathUtils.clamp((y - h[k][1]) / (h[k + 1][1] - h[k][1]), 0, 1);
  return h[k][0] + (h[k + 1][0] - h[k][0]) * t;
}

/** What band `k` (0 sill .. 5 roof, 6 stripe) between section i and i+1 is made of. */
function band(i: number, k: number): Slot | null {
  // Open side windows: two a side, with the B-pillar between them.
  if (k === 3 && (i === 1 || i === 2 || i === 4 || i === 5)) return null;
  // Sills in a darker shade.
  if (k === 0) return Slot.BodyDark;
  if (k === 6) return Slot.Stripe;
  return Slot.Body;
}

/**
 * A window laid just proud of the shell: `cols` are [x, z of the lower edge,
 * z of the upper edge] from one side to the other, with a chrome seal round it.
 */
function pane(m: PaintMesher, low: boolean, cols: [number, number, number][]): void {
  const at = (x: number, z: number, lift = 0.012): V => v(x, topY(x, z) + lift, z + (z > 0 ? lift : -lift));
  for (let i = 0; i < cols.length - 1; i++) {
    const [x0, a0, b0] = cols[i];
    const [x1, a1, b1] = cols[i + 1];
    m.quad([at(x0, a0), at(x1, a1), at(x0, b0), at(x1, b1)], null, v(0, 0, -0.2), Slot.Glass);
  }
  if (low) return;
  const rim = [...cols.map(([x, a]) => at(x, a, 0.016)), ...cols.map(([x, , b]) => at(x, b, 0.016)).reverse()];
  rim.forEach((p, i) => m.tube(p, rim[(i + 1) % rim.length], 0.015, Slot.Chrome, 3));
}

/** The cabin and tail as a loft, with a dark lining so the open windows look into a cab. */
function shell(m: PaintMesher, low: boolean): void {
  for (let i = 0; i < CAB.length - 1; i++) {
    const a = half(CAB[i]);
    const b = half(CAB[i + 1]);
    const inside = v(0, -0.1, (CAB[i].z + CAB[i + 1].z) / 2);
    const strip = (p: P3, q: P3, r: P3, s: P3, k: number) => {
      const slot = band(i, k);
      if (slot === null) return;
      const quad: [V, V, V, V] = [v(...p), v(...q), v(...r), v(...s)];
      // Lined where it can be seen into (the same corners, so dents move both).
      if (i < 6 && k >= 1) m.sheet(quad, inside, slot, Slot.Liner);
      else m.quad(quad, null, inside, slot);
    };
    const flip = (p: P3): P3 => [-p[0], p[1], p[2]];
    for (let k = 0; k < a.length - 1; k++) {
      strip(a[k], a[k + 1], b[k], b[k + 1], k);
      strip(flip(a[k]), flip(a[k + 1]), flip(b[k]), flip(b[k + 1]), k);
    }
    strip(a[6], flip(a[6]), b[6], flip(b[6]), 6);
  }
  // Close both ends.
  for (const [s, slot, dir] of [[CAB[0], Slot.BodyDark, 1], [CAB[CAB.length - 1], Slot.Motor, -1]] as const) {
    const h = half(s);
    const ring = [...h.map((p) => v(...p)), ...h.map((p) => v(-p[0], p[1], p[2])).reverse()];
    const from = v(0, (s.yb + s.yt) / 2, s.z - 0.3 * dir);
    for (let k = 1; k < ring.length - 1; k++) m.tri([ring[0], ring[k], ring[k + 1]], null, from, slot);
  }
  // The windscreen: nearly upright, one piece, with rounded corners.
  const t = (k: number) => THREE.MathUtils.lerp(0.7, 0.46, k);
  const screen: [number, number, number][] = [[0.52, 0.2, 0.76], [0.47, 0.11, 0.87], [0.37, 0.09, 0.9], [0.12, 0.07, 0.92]].map(([x, a, b]) => [x, t(a), t(b)]);
  pane(m, low, [...screen, ...[...screen].reverse().map(([x, a, b]): [number, number, number] => [-x, a, b])]);
  // The little oval rear window.
  const rear: [number, number, number][] = [[0.34, -0.96, -0.86], [0.27, -1.04, -0.79], [0.12, -1.07, -0.76]];
  pane(m, low, [...rear, ...[...rear].reverse().map(([x, a, b]): [number, number, number] => [-x, a, b])]);
  if (low) return;
  // A glint across the windscreen.
  const g = (x: number, k: number): V => v(x, topY(x, t(k)) + 0.018, t(k) + 0.018);
  m.quad([g(0.33, 0.2), g(0.24, 0.2), g(0.19, 0.8), g(0.1, 0.8)], null, v(0, 0, -0.2), Slot.GlassShine);
  // Chrome: the belt line and the frames of the side windows.
  const line = (s: number, pts: P3[], r = 0.014) => run(m, Slot.Chrome, r, 3, s, pts);
  const edge = (i: number, k: number, out = 0.006): P3 => {
    const p = half(CAB[i])[k];
    return [p[0] + out, p[1], p[2]];
  };
  for (const side of [1, -1]) {
    line(side, [0, 1, 3, 5, 6, 7].map((i) => edge(i, 3)), 0.016);
    for (const run3 of [[1, 2, 3], [4, 5, 6]]) {
      line(side, [edge(run3[0], 3), ...run3.map((i) => edge(i, 4)), edge(run3[2], 3)]);
    }
    // Door handle.
    m.box(0.02, 0.025, 0.11, (sideX(-0.08, 0.27) + 0.012) * side, 0.27, -0.08, Slot.Chrome);
  }
  // Louvres in the engine lid.
  for (let k = 0; k < 3; k++) {
    const z = -1.2 - k * 0.07;
    for (const x of [-0.23, 0.23]) m.box(0.24, 0.016, 0.026, x, topY(x, z) + 0.006, z, Slot.Ink, -0.7);
  }
}

// ---------------------------------------------------------------- the nose

/** z, bottom y, half width low, shoulder y, half width at the top, top y. */
const NOSE: [number, number, number, number, number, number][] = [
  [0.7, -0.28, 0.58, 0.35, 0.46, 0.52],
  [1.04, -0.22, 0.46, 0.35, 0.36, 0.505],
  [1.4, -0.22, 0.42, 0.3, 0.32, 0.445],
  [1.7, -0.2, 0.43, 0.22, 0.31, 0.335],
  [1.9, -0.15, 0.44, 0.09, 0.3, 0.175],
];

const noseRing = ([z, yb, w, ys, wt, yt]: (typeof NOSE)[number]): V[] => [v(w, yb, z), v(w, ys, z), v(wt, yt - 0.015, z), v(STRIPE, yt + 0.012, z), v(-STRIPE, yt + 0.012, z), v(-wt, yt - 0.015, z), v(-w, ys, z), v(-w, yb, z)];

/** The nose under the lid: the front third is the fibreglass clip, in the accent colour. */
function nose(m: PaintMesher, low: boolean): void {
  for (let i = 0; i < NOSE.length - 1; i++) {
    const a = noseRing(NOSE[i]);
    const b = noseRing(NOSE[i + 1]);
    const inside = v(0, -0.3, (NOSE[i][0] + NOSE[i + 1][0]) / 2);
    for (let k = 0; k < a.length - 1; k++) m.quad([a[k], a[k + 1], b[k], b[k + 1]], null, inside, i >= 2 ? Slot.Accent : k === 3 ? Slot.Stripe : Slot.Body);
  }
  const end = noseRing(NOSE[NOSE.length - 1]);
  const back = v(0, 0, 1.5);
  for (let k = 1; k < end.length - 1; k++) m.tri([end[0], end[k], end[k + 1]], null, back, Slot.Accent);
  // Amber blinkers: the headlamps are out in the fenders.
  for (const s of [1, -1]) m.box(0.09, 0.05, 0.025, 0.3 * s, 0.0, 1.9, Slot.Amber);
  // Brackets the front coilovers hang from.
  for (const s of [1, -1]) run(m, Slot.Cage, 0.034, low ? 3 : 6, s, [[0.36, 0.13, 1.32], [0.5, 0.22, 1.36], [0.36, 0.13, 1.46]]);
}

/** The rounded lid over the nose: it pops loose in a front hit. */
function lid(m: PaintMesher): void {
  const lift = v(0, 0.016, 0);
  for (let i = 0; i < 3; i++) {
    const a = noseRing(NOSE[i]).map((p) => p.add(lift));
    const b = noseRing(NOSE[i + 1]).map((p) => p.add(lift));
    const inside = v(0, -0.3, (NOSE[i][0] + NOSE[i + 1][0]) / 2);
    for (let k = 2; k < 5; k++) m.quad([a[k], a[k + 1], b[k], b[k + 1]], null, inside, k === 3 ? Slot.Stripe : Slot.Body);
  }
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
    const az = THREE.MathUtils.clamp(z, 0.7, 1.89);
    const nose = (k: number) => along(NOSE, az, (n) => n[0], (n) => n[k]);
    return [nose(2) - 0.02, Math.min(y, nose(3)), az];
  }
  const az = THREE.MathUtils.clamp(z, -1.5, -0.6);
  const cab = (value: (s: Station) => number) => along(CAB, az, (s) => s.z, value);
  return [cab((s) => s.wl) - 0.06, THREE.MathUtils.clamp(y, cab((s) => s.yb) + 0.02, cab((s) => s.yl)), az];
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
  const cut: [number, number][] = [[0.68, 0.6], [0.87, 0.665], [1.02, 0.645], [1.085, 0.575]];
  const point = (i: number, x: number, r: number): P3 => {
    const a = THREE.MathUtils.degToRad(a0 + ((a1 - a0) * i) / n);
    return [x, ARCH_Y + Math.sin(a) * r, zc + Math.cos(a) * r];
  };
  const ring = (i: number): V[] => {
    const first = point(i, cut[0][0], cut[0][1]);
    return [anchor(front, first[1] - 0.04, first[2]), ...cut.map(([x, r]) => point(i, x, r))].map((p) => v(p[0] * s, p[1], p[2]));
  };
  const mid = v(0.87 * s, ARCH_Y, zc);
  for (let i = 0; i < n; i++) {
    const a = ring(i);
    const b = ring(i + 1);
    for (let k = 0; k < a.length - 1; k++) m.sheet([a[k], a[k + 1], b[k], b[k + 1]], mid, k === 3 ? Slot.AccentDark : Slot.Accent, Slot.Ink);
  }
  // The dark wheel well behind the tyre.
  const x = (front ? 0.47 : 0.7) * s;
  const hubAt = v(x, ARCH_Y - 0.02, zc);
  const rim = (i: number): V => {
    const a = THREE.MathUtils.degToRad(a0 + ((a1 - a0) * i) / (low ? 4 : 7));
    return v(x, ARCH_Y + Math.sin(a) * 0.62, zc + Math.cos(a) * 0.62);
  };
  for (let i = 0; i < (low ? 4 : 7); i++) m.tri([hubAt, rim(i), rim(i + 1)], null, v(0, ARCH_Y, zc), Slot.Ink);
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
  const rings: [number, number, number][] = [[z - 0.01, y, r + 0.024], [z - 0.14, y + 0.012, r + 0.034], [z - 0.34, y + 0.025, r], [z - 0.56, y + 0.02, 0.03]];
  const at = ([rz, cy, rr]: [number, number, number], i: number): V => {
    const a = (i / n) * Math.PI * 2;
    return v(x + Math.cos(a) * rr, cy + Math.sin(a) * rr, rz);
  };
  for (let k = 0; k < rings.length - 1; k++) {
    const inside = v(x, rings[k][1], (rings[k][0] + rings[k + 1][0]) / 2);
    for (let i = 0; i < n; i++) m.quad([at(rings[k], i), at(rings[k], i + 1), at(rings[k + 1], i), at(rings[k + 1], i + 1)], null, inside, Slot.Accent);
  }
  m.add(new THREE.RingGeometry(r - 0.004, r + 0.024, n).translate(x, y, z - 0.01), Slot.Chrome);
  if (!low) m.add(new THREE.RingGeometry(r - 0.022, r - 0.004, n).translate(x, y, z - 0.012), Slot.Steel);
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
    run(m, Slot.Cage, 0.04, seg, s, [[0.3, -0.18, 1.86], [0.34, -0.17, 2.09], [0.43, 0.04, 2.08], [0.38, 0.17, 1.9], [0.3, 0.18, 1.72]]);
    run(m, Slot.Cage, 0.03, seg, s, [[0.43, 0.04, 2.08], [0.56, -0.06, 1.88], [0.4, -0.18, 1.8]]);
  }
  cross(m, Slot.Cage, 0.04, seg, 0.34, -0.17, 2.09);
  cross(m, Slot.Cage, 0.03, seg, 0.4, -0.04, 2.09);
  m.sheet([v(0.3, -0.34, 1.55), v(-0.3, -0.34, 1.55), v(0.34, -0.17, 2.08), v(-0.34, -0.17, 2.08)], v(0, 1, 1.8), Slot.Chrome, Slot.Steel);
}

/** The cage round the engine: it comes off in a hard rear hit. */
function rearCage(m: PaintMesher, seg: number): void {
  for (const s of [1, -1]) {
    run(m, Slot.Cage, 0.04, seg, s, [[0.55, -0.2, -1.2], [0.56, -0.18, -2.06], [0.57, 0.16, -2.08], [0.55, 0.36, -1.7], [0.54, 0.45, -1.32]]);
    run(m, Slot.Cage, 0.028, seg, s, [[0.56, -0.18, -2.06], [0.55, 0.28, -1.5]]);
  }
  cross(m, Slot.Cage, 0.04, seg, 0.56, -0.18, -2.06);
  cross(m, Slot.Cage, 0.034, seg, 0.57, 0.16, -2.08);
}

/** The bare air-cooled flat four, its gearbox and exhaust stingers, and the floor. */
function underside(m: PaintMesher, low: boolean): void {
  const n = low ? 6 : 10;
  m.box(1.16, 0.04, 1.5, 0, -0.3, 0.04, Slot.CageLight);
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
  const z = -0.18;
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
  if (!low) m.add(new THREE.TorusGeometry(0.15, 0.024, 4, 10).rotateX(-0.4).translate(0.3, 0.3, 0.33), Slot.Seat);
  // The roll hoop behind the crew.
  for (const s of [1, -1]) run(m, Slot.Chrome, 0.035, low ? 3 : 6, s, [[0.55, -0.28, -0.52], [0.46, 0.84, -0.52], [0, 0.94, -0.52]]);
}

/** Seven-segment strokes of a digit: a b c d e f g. */
const SEGMENTS = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
const STROKE: Record<string, [number, number, boolean]> = { a: [0, 1, true], b: [1, 0.5, false], c: [1, -0.5, false], d: [0, -1, true], e: [-1, -0.5, false], f: [-1, 0.5, false], g: [0, 0, true] };

/**
 * Calls `bar(u, v, w, h)` for each stroke of a number centred on 0, `u` towards
 * the reader's right, `v` up, in units of `size` (the digit's half height).
 */
function digits(number: string, size: number, bar: (u: number, v: number, w: number, h: number) => void): void {
  const w = size * 0.55;
  const t = size * 0.34;
  [...number].forEach((d, i) => {
    const at = (i - (number.length - 1) / 2) * (w * 2 + t * 1.8);
    for (const k of SEGMENTS[Number(d)]) {
      const [x, y, flat] = STROKE[k];
      bar(at + x * w, y * size, flat ? w * 2 + t : t, flat ? t : size + t * 0.4);
    }
  });
}

/** Number plates on the doors and the roof, the snorkel, the whip, mirrors and side steps. */
function trimmings(m: PaintMesher, low: boolean, number: string): void {
  const seg = low ? 3 : 6;
  for (const s of [1, -1]) {
    const y = 0.065;
    const z = -0.16;
    // The plate is bent round the belly of the door.
    const on = (py: number, pz: number, lift: number): V => v((sideX(pz, py) + lift) * s, py, pz);
    for (const [y0, y1, slot] of [[-0.09, 0.07, Slot.Plate], [0.07, 0.22, Slot.Plate], [-0.115, -0.09, Slot.Stripe], [0.22, 0.245, Slot.Stripe]] as const)
      for (const [z0, z1] of [[-0.41, -0.16], [-0.16, 0.09]]) m.quad([on(y0, z0, 0.01), on(y1, z0, 0.01), on(y0, z1, 0.01), on(y1, z1, 0.01)], null, v(0, y, z), slot);
    // Seen from the left (+x) the reader's right is -z.
    // (ULTRA LOW paints the strokes flat.)
    digits(number, 0.1, (u, up, w, h) => {
      const x = (sideX(z - u * s, y + up) + 0.015) * s;
      if (low) m.add(new THREE.PlaneGeometry(w, h).rotateY((s * Math.PI) / 2).translate(x, y + up, z - u * s), Slot.Ink);
      else m.box(0.008, h, w, x, y + up, z - u * s, Slot.Ink);
    });
    // Round mirrors on stalks.
    if (!low) {
      run(m, Slot.Cage, 0.016, 4, s, [[0.68, 0.38, 0.6], [0.82, 0.49, 0.62]]);
      m.ball(0.075, 0.065, 0.055, 0.84 * s, 0.51, 0.62, Slot.Chrome, 8);
    }
    // Coilover mounts, standing off the tail.
    run(m, Slot.Cage, 0.036, seg, s, [[0.56, 0.19, -0.98], [0.62, 0.24, -1.14], [0.54, 0.17, -1.28]]);
  }
  // The number on the roof, for the chase camera (up is towards the nose).
  const nz = -0.46;
  const ny = topY(0, nz) + 0.004;
  m.box(0.52, 0.014, 0.3, 0, ny, nz, Slot.Plate, -0.17);
  digits(number, 0.1, (u, up, w, h) => {
    if (low) m.add(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2 - 0.17).translate(-u, ny + 0.012 + up * 0.17, nz + up), Slot.Ink);
    else m.box(w, 0.008, h, -u, ny + 0.011 + up * 0.17, nz + up, Slot.Ink, -0.17);
  });
  // Snorkel up the right rear pillar, with its mushroom cap.
  run(m, Slot.Cage, 0.058, seg + 1, -1, [[0.5, 0.4, -1.25], [0.66, 0.54, -1.06], [0.63, 0.97, -0.78]]);
  m.add(new THREE.CylinderGeometry(0.11, 0.09, 0.09, low ? 6 : 10).translate(-0.63, 1.02, -0.77), Slot.Chrome);
  m.add(new THREE.SphereGeometry(0.11, low ? 6 : 10, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).translate(-0.63, 1.065, -0.77), Slot.Stripe);
  // A whip aerial with a pennant.
  m.tube(v(0.54, 0.45, -1.32), v(0.58, 1.66, -1.52), 0.009, Slot.Cage, 3);
  const flag: [V, V, V] = [v(0.58, 1.66, -1.52), v(0.576, 1.5, -1.494), v(0.58, 1.58, -1.82)];
  m.tri(flag, null, v(-1, 1.58, -1.6), Slot.Stripe);
  m.tri(flag, null, v(2, 1.58, -1.6), Slot.Stripe);
}

/** How high the roof rack's rails run over the crown of the roof. */
const railY = (z: number) => topY(0, z) + 0.065;

/** A chrome roof rack: curved rails, slats and legs down to the gutters. */
function roofRack(m: PaintMesher, low: boolean): void {
  const zs = [0.38, 0.12, -0.2, -0.5, -0.72];
  const x = 0.52;
  for (const s of [1, -1]) {
    run(m, Slot.Chrome, 0.022, low ? 3 : 5, s, zs.map((z): P3 => [x, railY(z), z]));
    for (const z of [zs[0], zs[2], zs[4]]) {
      const gutter = section(z);
      run(m, Slot.Chrome, 0.018, 3, s, [[x, railY(z), z], [gutter.ws + 0.01, gutter.ys, z]]);
    }
  }
  for (const z of low ? [zs[0], zs[4]] : zs) cross(m, Slot.Chrome, 0.02, low ? 3 : 4, x, railY(z), z);
}

/** The spare strapped flat on the rack. `spare` is a wheel. */
function spareWheel(m: PaintMesher, spare: Mesher): void {
  const z = 0.07;
  const y = railY(z) + 0.11;
  const turn = new THREE.Matrix4()
    .makeTranslation(0, y, z)
    .multiply(new THREE.Matrix4().makeRotationX(-0.08))
    .multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2))
    .multiply(new THREE.Matrix4().makeScale(0.6, 0.6, 0.6));
  const p = new THREE.Vector3();
  for (let i = 0; i < spare.pos.length; i += 3) {
    p.set(spare.pos[i], spare.pos[i + 1], spare.pos[i + 2]).applyMatrix4(turn);
    m.pos.push(p.x, p.y, p.z);
    m.col.push(1, 1, 1);
  }
  m.uv.push(...spare.uv);
  m.box(0.05, 0.016, 0.66, 0, y + 0.115, z, Slot.Stripe, -0.08);
}

/** Four round lamps on a bar at the front of the rack. */
function lightBar(m: PaintMesher, low: boolean): void {
  const sides = low ? 6 : 10;
  const { y, z, r } = BAR;
  cross(m, Slot.Cage, 0.025, low ? 3 : 6, 0.48, y - 0.085, z - 0.05);
  for (const s of [1, -1]) run(m, Slot.Cage, 0.025, low ? 3 : 6, s, [[0.46, y - 0.085, z - 0.05], [0.52, railY(0.38), 0.38]]);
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

/** Collects every static part. `spare` is a wheel for the one on the roof. */
export function buildBuggyBody(get: Get, low: boolean, spare: Mesher): void {
  const seg = low ? 3 : 6;
  const body = get('shell');
  shell(body, low);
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
  trimmings(trim, low, '27');
  roofRack(trim, low);
  lightBar(get('wing'), low);
  spareWheel(get('wing'), spare);
  tailLamps(get('lensR'), low);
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
    m.add(face(new THREE.CircleGeometry(0.036, low ? 4 : 7), 0.123).translate(0, Math.cos(a) * 0.178, Math.sin(a) * 0.178), Slot.Ink);
  }
  m.add(new THREE.CylinderGeometry(0.058, 0.11, 0.055, low ? 6 : 12).rotateZ(-Math.PI / 2).translate(0.147, 0, 0), Slot.Chrome);
  return m;
}
