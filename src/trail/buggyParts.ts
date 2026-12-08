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
 * Where the wheels sit, for restLength 0.62 and wheelRadius 0.46. The physics
 * preset should use the same mounts; the model itself follows whatever
 * `WheelState.wheelPos` says.
 */
export const BUGGY_LAYOUT = {
  /** Suspension mounts: ±x, y, front and rear z. */
  mountX: 0.88,
  mountY: 0.14,
  frontZ: 1.42,
  rearZ: -1.38,
  wheelRadius: 0.46,
  restLength: 0.62,
  /** Mount to wheel centre, standing still (about 0.14 m of compression). */
  restDrop: 0.48,
  /** The ground under a buggy standing level with its origin at 0. */
  groundY: 0.14 - 0.48 - 0.46,
  zMin: -2.1,
  zMax: 2.1,
} as const;

/** Round headlamps standing on the front fenders: ±x, y, z of the lens face. */
export const HEAD = { x: 0.83, y: 0.34, z: 2.015, r: 0.095 } as const;
/** Lamps on the roof bar: x positions on the left (+x) side, mirrored for the right. */
export const BAR = { xs: [0.12, 0.36], y: 1.12, z: 0.32, r: 0.088 } as const;
/** Round tail lamps on the rear fenders: ±x, y, z of the lens face. */
export const TAIL = { x: 0.85, y: 0.17, z: -2.045, r: 0.06 } as const;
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
      this.uv[i + 1] = 0.5;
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

/** One cross-section of the cabin and tail: z, bottom, belt line, roof edge, crown. */
interface Station {
  z: number;
  yb: number;
  wb: number;
  yl: number;
  wl: number;
  ys: number;
  ws: number;
  yt: number;
}

const st = (z: number, yb: number, wb: number, yl: number, wl: number, ys: number, ws: number, yt: number): Station => ({ z, yb, wb, yl, wl, ys, ws, yt });

/** From the windscreen's foot back to where the engine lid is chopped off. */
const CAB: Station[] = [
  st(0.76, -0.28, 0.6, 0.33, 0.65, 0.39, 0.58, 0.45),
  st(0.42, -0.29, 0.62, 0.34, 0.69, 0.85, 0.53, 0.97),
  st(0.14, -0.29, 0.62, 0.35, 0.69, 0.92, 0.55, 1.055),
  st(-0.12, -0.29, 0.62, 0.35, 0.69, 0.94, 0.555, 1.08),
  st(-0.2, -0.29, 0.62, 0.35, 0.69, 0.935, 0.555, 1.08),
  st(-0.56, -0.29, 0.62, 0.36, 0.69, 0.88, 0.54, 1.03),
  st(-0.82, -0.28, 0.61, 0.37, 0.69, 0.76, 0.52, 0.915),
  st(-1.1, -0.13, 0.6, 0.34, 0.67, 0.52, 0.5, 0.65),
  st(-1.34, -0.02, 0.57, 0.28, 0.63, 0.38, 0.45, 0.48),
  st(-1.52, 0.04, 0.52, 0.21, 0.56, 0.28, 0.38, 0.35),
  st(-1.64, 0.08, 0.45, 0.15, 0.48, 0.19, 0.31, 0.235),
];

/** Half width of the stripe down the middle. */
const STRIPE = 0.12;

/** Left half of a section, bottom to crown. */
const half = (s: Station): P3[] => [
  [s.wb, s.yb, s.z],
  [s.wl, s.yb + (s.yl - s.yb) * 0.55, s.z],
  [s.wl - 0.015, s.yl, s.z],
  [s.ws, s.ys, s.z],
  [s.ws * 0.66, s.ys + (s.yt - s.ys) * 0.72, s.z],
  [STRIPE, s.yt, s.z],
];

/** What band `k` (0 sill .. 4 roof, 5 stripe) between section i and i+1 is made of. */
function band(i: number, k: number): Slot | null {
  // Open side windows: two a side, with the B-pillar between them.
  if (k === 2 && (i === 1 || i === 2 || i === 4)) return null;
  // Windscreen.
  if (i === 0 && k >= 3) return Slot.Glass;
  // The little rear window.
  if (i === 6 && k >= 4) return Slot.Glass;
  // Sills in a darker shade.
  if (k === 0) return Slot.BodyDark;
  if (k === 5) return Slot.Stripe;
  return Slot.Body;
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
    strip(a[5], flip(a[5]), b[5], flip(b[5]), 5);
  }
  // Close both ends.
  for (const [s, slot, dir] of [[CAB[0], Slot.BodyDark, 1], [CAB[CAB.length - 1], Slot.Motor, -1]] as const) {
    const h = half(s);
    const ring = [...h.map((p) => v(...p)), ...h.map((p) => v(-p[0], p[1], p[2])).reverse()];
    const from = v(0, (s.yb + s.yt) / 2, s.z - 0.3 * dir);
    for (let k = 1; k < ring.length - 1; k++) m.tri([ring[0], ring[k], ring[k + 1]], null, from, slot);
  }
  // A glint across the windscreen, and the louvres under the rear window.
  if (low) return;
  // Chrome: the belt line, the frames of the side windows and the windscreen.
  const line = (s: number, pts: P3[], r = 0.014) => run(m, Slot.Chrome, r, 3, s, pts);
  const edge = (i: number, k: number, out = 0.006): P3 => {
    const p = half(CAB[i])[k];
    return [p[0] + out, p[1], p[2]];
  };
  for (const side of [1, -1]) {
    line(side, [0, 1, 3, 5, 6, 7].map((i) => edge(i, 2)), 0.016);
    for (const [a, b] of [[1, 3], [4, 5]]) {
      const top = a === 1 ? [edge(1, 3), edge(2, 3), edge(3, 3)] : [edge(a, 3), edge(b, 3)];
      line(side, [edge(a, 2), ...top, edge(b, 2)]);
    }
    line(side, [edge(0, 3, 0), edge(1, 4, 0)]);
    // Door handle.
    m.box(0.02, 0.025, 0.11, 0.695 * side, 0.27, -0.06, Slot.Chrome);
  }
  const rail = half(CAB[1])[4];
  cross(m, Slot.Chrome, 0.014, 3, rail[0], rail[1] + 0.005, rail[2] + 0.005);
  const w = (x: number, t: number): V => v(x, 0.45 + (0.97 - 0.45) * t + 0.012, 0.76 + (0.42 - 0.76) * t + 0.01);
  m.quad([w(0.3, 0.2), w(0.2, 0.2), w(0.1, 0.82), w(0.0, 0.82)], null, v(0, 0, 0), Slot.GlassShine);
  for (let k = 0; k < 3; k++)
    for (const x of [-0.24, 0.24]) m.box(0.26, 0.016, 0.026, x, 0.628 - k * 0.057, -1.148 - k * 0.075, Slot.Ink, -0.64);
}

// ---------------------------------------------------------------- the nose

/** z, bottom y, half width low, shoulder y, half width at the top, top y. */
const NOSE: [number, number, number, number, number, number][] = [
  [0.76, -0.28, 0.57, 0.26, 0.45, 0.43],
  [1.04, -0.22, 0.45, 0.25, 0.34, 0.4],
  [1.44, -0.22, 0.4, 0.2, 0.3, 0.335],
  [1.72, -0.2, 0.41, 0.15, 0.29, 0.255],
  [1.9, -0.15, 0.42, 0.07, 0.31, 0.14],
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
  // A slim grille slot and amber blinkers: the headlamps are out on the fenders.
  m.box(0.34, 0.075, 0.012, 0, -0.035, 1.901, Slot.Chrome);
  for (const dy of [-0.017, 0.017]) m.box(0.3, 0.017, 0.012, 0, -0.035 + dy, 1.906, Slot.Ink);
  for (const s of [1, -1]) m.box(0.08, 0.05, 0.025, 0.31 * s, 0.01, 1.9, Slot.Amber);
  // Brackets the front coilovers hang from.
  for (const s of [1, -1]) run(m, Slot.Cage, 0.034, low ? 4 : 6, s, [[0.36, 0.17, 1.32], [0.52, 0.27, 1.36], [0.36, 0.17, 1.46]]);
}

/** The lid over the nose with the spare strapped on: it pops loose in a front hit. */
function lid(m: PaintMesher, spare: Mesher): void {
  const lift = v(0, 0.016, 0);
  for (let i = 0; i < 3; i++) {
    const a = noseRing(NOSE[i]).map((p) => p.add(lift));
    const b = noseRing(NOSE[i + 1]).map((p) => p.add(lift));
    const inside = v(0, -0.3, (NOSE[i][0] + NOSE[i + 1][0]) / 2);
    for (let k = 2; k < 5; k++) m.quad([a[k], a[k + 1], b[k], b[k + 1]], null, inside, k === 3 ? Slot.Stripe : Slot.Body);
  }
  // The spare, lying on the lid, its face up and tipped with the slope.
  const turn = new THREE.Matrix4()
    .makeTranslation(0, 0.455, 1.32)
    .multiply(new THREE.Matrix4().makeRotationX(0.17))
    .multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2))
    .multiply(new THREE.Matrix4().makeScale(0.7, 0.7, 0.7));
  const p = new THREE.Vector3();
  for (let i = 0; i < spare.pos.length; i += 3) {
    p.set(spare.pos[i], spare.pos[i + 1], spare.pos[i + 2]).applyMatrix4(turn);
    m.pos.push(p.x, p.y, p.z);
    m.col.push(1, 1, 1);
  }
  m.uv.push(...spare.uv);
  // A strap over it.
  m.box(0.05, 0.016, 0.56, 0, 0.58, 1.31, Slot.Stripe, 0.17);
}

// ---------------------------------------------------------------- fenders

/** Height of the middle of a fender's arch (a little above the standing wheel). */
const ARCH_Y = -0.33;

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
    const az = THREE.MathUtils.clamp(z, 0.76, 1.89);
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
  const n = low ? 4 : 9;
  const zc = front ? BUGGY_LAYOUT.frontZ : BUGGY_LAYOUT.rearZ;
  // [x, radius] across the fender: shoulder by the body, crown, outer roll, lip.
  const cut: [number, number][] = [[0.66, 0.745], [0.84, 0.79], [1.0, 0.765], [1.06, 0.7]];
  const point = (i: number, x: number, r: number): P3 => {
    const a = THREE.MathUtils.degToRad(a0 + ((a1 - a0) * i) / n);
    return [x, ARCH_Y + Math.sin(a) * r, zc + Math.cos(a) * r];
  };
  const ring = (i: number): V[] => {
    const first = point(i, cut[0][0], cut[0][1]);
    return [anchor(front, first[1] - 0.04, first[2]), ...cut.map(([x, r]) => point(i, x, r))].map((p) => v(p[0] * s, p[1], p[2]));
  };
  const mid = v(0.84 * s, ARCH_Y, zc);
  for (let i = 0; i < n; i++) {
    const a = ring(i);
    const b = ring(i + 1);
    for (let k = 0; k < a.length - 1; k++) m.sheet([a[k], a[k + 1], b[k], b[k + 1]], mid, k === 3 ? Slot.AccentDark : Slot.Accent, Slot.Cage);
  }
}

/** A headlamp in a bullet-shaped pod on top of a front fender. */
function headlamp(m: PaintMesher, s: number, low: boolean): void {
  const n = low ? 6 : 10;
  const { y, z, r } = HEAD;
  const x = HEAD.x * s;
  m.add(can(r + 0.022, r + 0.022, 0.07, n, x, y, z - 0.045, true), Slot.Accent);
  m.add(can(r + 0.022, 0.045, 0.16, n, x, y, z - 0.16, low), Slot.Accent);
  m.add(new THREE.RingGeometry(r - 0.004, r + 0.022, n).translate(x, y, z - 0.01), Slot.Chrome);
  m.add(disc(r, n, x, y, z - 0.014, 1), Slot.Lens);
}

/** One front fender with its headlamp: they come off in a side or corner hit. */
function frontFender(m: PaintMesher, s: number, low: boolean): void {
  fender(m, s, true, 38, 168, low);
  headlamp(m, s, low);
}

/** The running board that joins a front fender to the rear one. */
function runningBoard(m: PaintMesher, s: number, low: boolean): void {
  m.box(0.34, 0.045, 1.38, 0.76 * s, -0.225, 0.0, Slot.Cage);
  if (!low) m.box(0.035, 0.06, 1.38, 0.935 * s, -0.222, 0.0, Slot.Chrome);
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
    run(m, Slot.Steel, 0.038, low ? 4 : 6, s, [[0.3, -0.18, -1.72], [0.4, -0.16, -1.96], [STINGER.x, 0.02, -2.09]]);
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
  for (const s of [1, -1]) run(m, Slot.Chrome, 0.035, low ? 4 : 6, s, [[0.55, -0.28, -0.52], [0.46, 0.84, -0.52], [0, 0.94, -0.52]]);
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
  const seg = low ? 4 : 6;
  for (const s of [1, -1]) {
    const x = 0.698 * s;
    const y = 0.07;
    const z = -0.16;
    m.box(0.016, 0.36, 0.5, x, y, z, Slot.Plate);
    if (!low) for (const dy of [-0.2, 0.2]) m.box(0.02, 0.035, 0.5, x, y + dy, z, Slot.Stripe);
    // Seen from the left (+x) the reader's right is -z.
    digits(number, 0.11, (u, up, w, h) => m.box(0.008, h, w, x + 0.011 * s, y + up, z - u * s, Slot.Ink));
    // Round mirrors on stalks.
    if (!low) {
      run(m, Slot.Cage, 0.016, 4, s, [[0.64, 0.36, 0.62], [0.8, 0.47, 0.64]]);
      m.ball(0.075, 0.065, 0.055, 0.82 * s, 0.49, 0.64, Slot.Chrome, 8);
    }
    // Coilover mounts, standing off the tail.
    run(m, Slot.Cage, 0.036, seg, s, [[0.62, 0.26, -0.98], [0.7, 0.33, -1.14], [0.6, 0.22, -1.28]]);
  }
  // The number on the roof, for the chase camera (up is towards the nose).
  m.box(0.56, 0.014, 0.38, 0, 1.083, -0.22, Slot.Plate, -0.05);
  digits(number, 0.12, (u, up, w, h) => m.box(w, 0.008, h, -u, 1.094 + up * 0.05, -0.22 + up, Slot.Ink, -0.05));
  // Snorkel up the right rear pillar, with its mushroom cap.
  run(m, Slot.Cage, 0.058, seg + 1, -1, [[0.5, 0.36, -1.25], [0.64, 0.52, -1.08], [0.63, 0.97, -0.78]]);
  m.add(new THREE.CylinderGeometry(0.11, 0.09, 0.09, low ? 6 : 10).translate(-0.63, 1.02, -0.77), Slot.Chrome);
  m.add(new THREE.SphereGeometry(0.11, low ? 6 : 10, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).translate(-0.63, 1.065, -0.77), Slot.Stripe);
  // A whip aerial with a pennant.
  m.tube(v(0.54, 0.45, -1.32), v(0.58, 1.66, -1.52), 0.009, Slot.Cage, 3);
  const flag: [V, V, V] = [v(0.58, 1.66, -1.52), v(0.576, 1.5, -1.494), v(0.58, 1.58, -1.82)];
  m.tri(flag, null, v(-1, 1.58, -1.6), Slot.Stripe);
  m.tri(flag, null, v(2, 1.58, -1.6), Slot.Stripe);
}

/** Four round lamps on a bar over the windscreen. */
function lightBar(m: PaintMesher, low: boolean): void {
  const sides = low ? 6 : 10;
  const { y, z, r } = BAR;
  cross(m, Slot.Cage, 0.025, low ? 4 : 6, 0.48, y - 0.085, z - 0.05);
  for (const s of [1, -1]) run(m, Slot.Cage, 0.025, low ? 4 : 6, s, [[0.46, y - 0.085, z - 0.05], [0.5, 0.9, 0.32]]);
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

/** Collects every static part. `spare` is a wheel for the one on the nose. */
export function buildBuggyBody(get: Get, low: boolean, spare: Mesher): void {
  const seg = low ? 4 : 6;
  const body = get('shell');
  shell(body, low);
  nose(body, low);
  for (const s of [1, -1]) {
    fender(body, s, false, 12, 150, low);
    runningBoard(body, s, low);
  }
  underside(get('under'), low);
  cockpit(get('interior'), low);
  lid(get('bonnet'), spare);
  bullBar(get('bumperF'), seg);
  rearCage(get('bumperR'), seg);
  frontFender(get('mirrorL'), 1, low);
  frontFender(get('mirrorR'), -1, low);
  // ULTRA LOW: one draw call fewer (neither of these ever comes off).
  trimmings(get(low ? 'shell' : 'trim'), low, '27');
  lightBar(get('wing'), low);
  tailLamps(get('lensR'), low);
}

/**
 * A big knobbly tyre on a fat steel wheel, axle along x, outer face towards +x.
 * The outside of the knobs is the physics wheel radius.
 */
export function buggyWheel(low: boolean): PaintMesher {
  const m = new PaintMesher();
  const R = BUGGY_LAYOUT.wheelRadius;
  const SEG = low ? 10 : 14;
  const tread = low ? R : R - 0.02;
  // [radius, offset along the axle]
  const prof: [number, number][] = [[0.235, -0.145], [0.38, -0.175], [tread, -0.135], [tread, 0.135], [0.38, 0.175], [0.235, 0.145]];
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
      const slot = low && k === 2 && i % 2 ? Slot.TreadLight : Slot.Rubber;
      m.quad([at(i, k), at(i, k + 1), at(i + 1, k), at(i + 1, k + 1)], null, v(ix, Math.cos(a) * ir, Math.sin(a) * ir), slot);
    }
  // Two staggered rows of low tread blocks.
  if (!low)
    for (let i = 0; i < SEG; i++)
      for (const [side, off] of [[1, 0], [-1, 0.5]]) {
        const a = ((i + off) / SEG) * Math.PI * 2;
        m.add(new THREE.BoxGeometry(0.12, 0.028, 0.13).translate(0.07 * side, R - 0.014, 0).rotateX(a), Slot.Tread);
      }
  const face = (g: THREE.BufferGeometry, x: number) => g.rotateY(Math.PI / 2).translate(x, 0, 0);
  const n = low ? 8 : 14;
  // Inner cap, then the dished wheel with its lip.
  m.add(new THREE.CircleGeometry(0.235, n).rotateY(-Math.PI / 2).translate(-0.145, 0, 0), Slot.Rubber);
  m.add(face(new THREE.CircleGeometry(0.205, n), 0.115), Slot.Wheel);
  m.add(face(new THREE.RingGeometry(0.215, 0.24, n), 0.152), Slot.Chrome);
  for (let i = 0; i < n; i++) {
    const p = (k: number, x: number, r: number): V => v(x, Math.cos((k / n) * Math.PI * 2) * r, Math.sin((k / n) * Math.PI * 2) * r);
    const a = ((i + 0.5) / n) * Math.PI * 2;
    m.quad([p(i, 0.152, 0.215), p(i, 0.115, 0.205), p(i + 1, 0.152, 0.215), p(i + 1, 0.115, 0.205)], null, v(0.13, Math.cos(a), Math.sin(a)), Slot.WheelDark);
  }
  // Five small vents and a smooth domed hubcap.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    m.add(face(new THREE.CircleGeometry(0.024, low ? 4 : 6), 0.118).translate(0, Math.cos(a) * 0.148, Math.sin(a) * 0.148), Slot.Ink);
  }
  m.add(new THREE.CylinderGeometry(0.05, 0.095, 0.05, low ? 6 : 10).rotateZ(-Math.PI / 2).translate(0.14, 0, 0), Slot.Chrome);
  return m;
}
