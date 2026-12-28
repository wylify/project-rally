// What shows when a car flies or lands on its roof: skid plates, driveline,
// exhaust, fuel tank guard and the suspension arms that follow the wheels.
//
// The floor pan is at FLOOR, so everything here hangs just below it. Colours run
// light: these faces only ever catch the ground's bounce light.

import * as THREE from 'three';
import type { Mesher } from './geom';
import { v } from './geom';
import type { Extents } from './shape';
import { FLOOR, WHEEL_Z } from './shape';
import type { CarSpec } from './specs';
import { PIPE_X, PIPE_Y } from './hayate';

const ALLOY = 0xe2e6ee;
const ALLOY_DARK = 0xaab0ba;
const STEEL = 0x848a94;
const BLACK = 0x101013;
const PIPE = 0xc8b8a4;
const BOLT = 0xe4e7ec;

/** Inner pivot of a suspension arm, and the reach from there to the hub. */
export const ARM_X = 0.2;
export const ARM_Y = FLOOR - 0.055;
export const ARM_REACH = 0.46;
const ARM_RISE = 0.065;

/** A flat plate in the (z, y) side view, `t` thick, spanning x = ±half. */
function plate(m: Mesher, line: [number, number][], half: number, t: number, hex: number): void {
  for (let i = 0; i < line.length - 1; i++) {
    const [za, ya] = line[i];
    const [zb, yb] = line[i + 1];
    m.prism([[za, ya], [zb, yb], [zb, yb + t], [za, ya + t]], -half, half, hex);
  }
}

const bolt = (m: Mesher, x: number, y: number, z: number) => m.add(new THREE.CylinderGeometry(0.018, 0.018, 0.012, 6).translate(x, y, z), BOLT);

/** A drum lying along the car. */
const drum = (m: Mesher, r: number, len: number, x: number, y: number, z: number, hex: number, flat = 1) =>
  m.add(new THREE.CylinderGeometry(r, r, len, 12).rotateX(Math.PI / 2).scale(1, flat, 1).translate(x, y, z), hex);

/** Everything fixed to the body. */
export function buildUnderside(m: Mesher, spec: CarSpec, ext: Extents): void {
  if (spec.coach) {
    midEngineUnderside(m, ext);
    return;
  }
  const [front, rear] = WHEEL_Z;
  const nose = ext.zMax;
  const tail = ext.zMin;

  // Sump guard: an alloy sheet kicked up at the nose, slotted and bolted.
  const sumpY = FLOOR - 0.05;
  const sumpBack = front - 0.52;
  plate(m, [[nose - 0.12, FLOOR + 0.02], [nose - 0.34, sumpY], [sumpBack + 0.14, sumpY], [sumpBack, FLOOR - 0.012]], 0.45, 0.018, ALLOY);
  const slotZ = (nose - 0.34 + front) / 2;
  for (const x of [-0.27, -0.09, 0.09, 0.27]) m.box(0.055, 0.006, 0.22, x, sumpY - 0.002, slotZ, BLACK);
  for (const x of [-0.35, 0.35]) m.box(0.03, 0.016, nose - 0.34 - sumpBack - 0.2, x, sumpY - 0.006, (nose - 0.34 + sumpBack + 0.14) / 2, ALLOY_DARK);
  for (const x of [-0.41, -0.18, 0.18, 0.41]) for (const z of [nose - 0.37, sumpBack + 0.18]) bolt(m, x, sumpY - 0.005, z);
  // A stripe of team colour across the leading lip.
  m.box(0.72, 0.007, 0.07, 0, sumpY - 0.003, nose - 0.4, spec.colors.second);

  const rearEngined = spec.engine === 'rear';
  const boxZ = sumpBack - 0.2;
  if (rearEngined) rearDriveline(m, ext);
  else {
  // Gearbox, its guard, and the propshaft back to the rear differential.
  m.prism([[sumpBack + 0.02, FLOOR], [sumpBack - 0.04, FLOOR - 0.065], [boxZ - 0.18, FLOOR - 0.045], [boxZ - 0.24, FLOOR]], -0.14, 0.14, ALLOY_DARK);
  for (let k = 0; k < 4; k++) m.box(0.29, 0.012, 0.018, 0, FLOOR - 0.062 + k * 0.004, sumpBack - 0.09 - k * 0.07, STEEL);
  const shaftA = boxZ - 0.22;
  const shaftB = rear + 0.15;
  m.tube(v(0, FLOOR - 0.025, shaftA), v(0, FLOOR - 0.025, shaftB), 0.032, STEEL, 8);
  for (const z of [shaftA - 0.04, (shaftA + shaftB) / 2, shaftB + 0.04]) drum(m, 0.05, 0.05, 0, FLOOR - 0.025, z, BLACK);
  }

  // Differentials, finned and drained.
  for (const wz of spec.rearDrive ? [rear] : WHEEL_Z) {
    const y = FLOOR - 0.035;
    m.ball(0.15, 0.065, 0.14, 0, y, wz, wz === rear ? STEEL : ALLOY_DARK, 12);
    for (const x of [-0.06, 0, 0.06]) m.box(0.012, 0.025, 0.18, x, y - 0.05, wz, ALLOY_DARK);
    bolt(m, 0.1, y - 0.047, wz);
  }

  // Steering rack across the front axle.
  m.tube(v(-0.5, FLOOR - 0.025, front + 0.13), v(0.5, FLOOR - 0.025, front + 0.13), 0.022, ALLOY, 8);
  for (const x of [-0.34, 0.34]) drum(m, 0.036, 0.08, x, FLOOR - 0.025, front + 0.13, BLACK);

  // Subframes and the tunnel's crossmembers.
  for (const wz of WHEEL_Z) for (const d of [-0.22, 0.22]) m.box(0.62, 0.035, 0.055, 0, FLOOR - 0.012, wz + d, BLACK);
  for (const z of [boxZ - 0.3, -0.3]) m.box(0.9, 0.022, 0.06, 0, FLOOR - 0.008, z, STEEL);

  // Floor rails and the ribs pressed into the pan between the axles.
  for (const s of [1, -1]) {
    m.box(0.065, 0.045, front - rear - 0.5, 0.5 * s, FLOOR - 0.015, (front + rear) / 2, BLACK);
    for (let k = 0; k < 3; k++) m.box(0.022, 0.012, 1.05, (0.17 + k * 0.075) * s, FLOOR - 0.004, -0.02, 0x34363d);
    // Jacking points.
    for (const z of [0.6, -0.55]) m.box(0.09, 0.02, 0.11, 0.5 * s, FLOOR - 0.045, z, 0xe0a41c);
  }
  // Brake and fuel lines clipped along one side.
  for (const [x, hex] of [[0.4, 0xc8ccd4], [0.44, 0xb0722c]]) m.tube(v(x, FLOOR - 0.012, front - 0.25), v(x, FLOOR - 0.012, rear + 0.25), 0.007, hex, 4);

  // The rear-engined car has its exhaust, tank and tail guard elsewhere.
  if (rearEngined) return;

  // Fuel tank in front of the rear axle, under its own guard.
  m.box(0.52, 0.065, 0.42, 0.14, FLOOR - 0.025, rear + 0.52, ALLOY);
  for (const x of [0.0, 0.14, 0.28]) m.box(0.025, 0.012, 0.36, x, FLOOR - 0.062, rear + 0.52, ALLOY_DARK);
  for (const x of [-0.09, 0.37]) for (const z of [rear + 0.34, rear + 0.7]) bolt(m, x, FLOOR - 0.062, z);

  // Exhaust: down from the engine, through a silencer, up to the tailpipe.
  const pipeY = FLOOR - 0.035;
  const run: [number, number, number][] = [
    [-0.12, FLOOR + 0.01, sumpBack + 0.1],
    [-0.27, pipeY, sumpBack - 0.18],
    [-0.31, pipeY, -0.1],
    [-0.4, pipeY, -0.42],
    [-0.4, pipeY, rear - 0.3],
    [-0.4, -0.31, tail + 0.12],
  ];
  for (let i = 0; i < run.length - 1; i++) m.tube(v(...run[i]), v(...run[i + 1]), 0.038, PIPE, 8);
  for (const p of run.slice(1, -1)) m.ball(0.039, 0.039, 0.039, p[0], p[1], p[2], PIPE, 8);
  drum(m, 0.095, 0.34, -0.39, FLOOR - 0.035, -0.62, ALLOY_DARK, 0.62);
  for (const z of [-0.5, -0.74]) drum(m, 0.1, 0.025, -0.39, FLOOR - 0.035, z, BLACK, 0.64);

  // Rear skid plate sweeping up under the back bumper.
  plate(m, [[rear - 0.27, FLOOR - 0.012], [rear - 0.4, FLOOR - 0.03], [tail + 0.1, FLOOR + 0.025]], 0.27, 0.016, ALLOY);
}

/** Panel colour of the flat floor, and the heat tint on stainless pipes. */
const PANEL = 0x3b3f49;
const BLUED = 0x8f86c4;

/**
 * The underside of a mid-engined road car: a flat panelled floor, the engine
 * and gearbox ahead of the rear axle, and a mirrored stainless exhaust that
 * ends in two pipes a side. Everything is laid out symmetrically.
 */
function midEngineUnderside(m: Mesher, ext: Extents): void {
  const [front, rear] = WHEEL_Z;
  const nose = ext.zMax;
  const tail = ext.zMin;
  const flush = FLOOR - 0.012;

  // Front tray: an alloy guard tapering back from the splitter, with two ducts.
  plate(m, [[nose - 0.14, FLOOR + 0.02], [nose - 0.36, FLOOR - 0.04], [front + 0.3, FLOOR - 0.04]], 0.46, 0.014, ALLOY_DARK);
  for (const s of [1, -1]) {
    m.prism([[nose - 0.46, FLOOR - 0.04], [nose - 0.62, FLOOR - 0.046], [front + 0.36, FLOOR - 0.046], [front + 0.36, FLOOR - 0.04]], 0.14 * s, 0.3 * s, BLACK);
    for (const z of [nose - 0.4, front + 0.34]) bolt(m, 0.4 * s, FLOOR - 0.046, z);
  }

  // Flat floor: two panels each side of a ribbed spine, with their fixings.
  const cabin = front - 0.42;
  const bay = rear + 0.78;
  for (const s of [1, -1]) {
    m.box(0.4, 0.012, cabin - bay, 0.31 * s, flush, (cabin + bay) / 2, PANEL);
    for (const x of [0.135, 0.485]) for (let k = 0; k <= 4; k++) bolt(m, x * s, flush - 0.008, bay + 0.06 + (k * (cabin - bay - 0.12)) / 4);
    for (const x of [0.24, 0.33, 0.42]) m.box(0.022, 0.012, (cabin - bay) * 0.72, x * s, flush - 0.008, (cabin + bay) / 2, 0x5a5f6b);
    // Carbon edge along the sill, and the jacking points.
    m.box(0.07, 0.035, front - rear - 0.62, 0.55 * s, flush, (front + rear) / 2, BLACK);
    for (const z of [0.6, -0.55]) m.box(0.08, 0.02, 0.1, 0.55 * s, FLOOR - 0.035, z, 0xe0a41c);
  }
  m.box(0.16, 0.03, cabin - bay, 0, FLOOR - 0.016, (cabin + bay) / 2, ALLOY_DARK);
  for (let k = 0; k < 7; k++) m.box(0.11, 0.008, 0.03, 0, FLOOR - 0.035, bay + 0.1 + (k * (cabin - bay - 0.2)) / 6, BLACK);

  // Steering rack and subframes.
  m.tube(v(-0.5, FLOOR - 0.025, front + 0.13), v(0.5, FLOOR - 0.025, front + 0.13), 0.022, ALLOY, 8);
  for (const wz of WHEEL_Z) for (const d of [-0.22, 0.22]) m.box(0.62, 0.035, 0.055, 0, FLOOR - 0.012, wz + d, BLACK);

  // Engine sump, finned, then the gearbox back to the differential.
  m.box(0.34, 0.075, 0.34, 0, FLOOR - 0.035, rear + 0.56, ALLOY);
  for (let k = 0; k < 6; k++) m.box(0.3, 0.014, 0.022, 0, FLOOR - 0.078, rear + 0.43 + k * 0.052, ALLOY_DARK);
  m.prism([[rear + 0.39, FLOOR], [rear + 0.36, FLOOR - 0.07], [rear + 0.06, FLOOR - 0.05], [rear + 0.06, FLOOR]], -0.12, 0.12, ALLOY_DARK);
  m.ball(0.16, 0.065, 0.14, 0, FLOOR - 0.035, rear, STEEL, 16);
  for (const x of [-0.06, 0, 0.06]) m.box(0.012, 0.025, 0.18, x, FLOOR - 0.085, rear, ALLOY_DARK);

  quadExhaust(m, tail);
}

/** One pipe swept smoothly through its corners. */
function swept(m: Mesher, pts: [number, number, number][], r: number, hex: number): void {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => v(...p)), false, 'catmullrom', 0.35);
  const at = curve.getPoints((pts.length - 1) * 6);
  for (let i = 0; i < at.length - 1; i++) {
    m.tube(at[i], at[i + 1], r, hex, 12);
    if (i) m.ball(r, r, r, at[i].x, at[i].y, at[i].z, hex, 12);
  }
}

/** A raised ring round a pipe that runs along the car. */
const collar = (m: Mesher, r: number, len: number, x: number, y: number, z: number, hex: number) => drum(m, r, len, x, y, z, hex);

/** Headers, a collector and one big pipe a bank, a silencer across the tail and four pipes out of it. */
function quadExhaust(m: Mesher, tail: number): void {
  const rear = WHEEL_Z[1];
  const low = FLOOR - 0.045;
  const box = tail + 0.33;
  for (const s of [1, -1]) {
    // Three headers from the bank into a collector.
    for (const z of [rear + 0.68, rear + 0.56, rear + 0.44]) swept(m, [[0.17 * s, FLOOR - 0.04, z], [0.25 * s, low, z - 0.04], [0.3 * s, low, rear + 0.28]], 0.022, PIPE);
    collar(m, 0.056, 0.09, 0.3 * s, low, rear + 0.25, STEEL);
    swept(m, [[0.3 * s, low, rear + 0.24], [0.3 * s, low, rear - 0.2], [0.28 * s, low, box]], 0.044, ALLOY);
    // Heat tint behind the collector, and two clamps.
    collar(m, 0.047, 0.11, 0.3 * s, low, rear + 0.14, BLUED);
    for (const z of [rear - 0.02, rear - 0.34]) collar(m, 0.054, 0.032, 0.298 * s, low, z, BLACK);
  }
  // Crossover between the two sides.
  swept(m, [[-0.3, low, rear - 0.13], [0, low - 0.012, rear - 0.2], [0.3, low, rear - 0.13]], 0.026, ALLOY_DARK);
  // Silencer: polished drum, domed ends, two straps.
  m.add(new THREE.CylinderGeometry(0.085, 0.085, 0.84, 20).rotateZ(Math.PI / 2).translate(0, low, box), ALLOY);
  for (const x of [-0.42, 0.42]) m.ball(0.04, 0.085, 0.085, x, low, box, ALLOY_DARK, 20);
  for (const x of [-0.17, 0.17]) m.add(new THREE.CylinderGeometry(0.092, 0.092, 0.035, 20).rotateZ(Math.PI / 2).translate(x, low, box), BLACK);
  // Two pipes a side sweep out of it, side by side, up into their tips.
  for (const x of PIPE_X) {
    const inner = Math.abs(x) < 0.55;
    const out = Math.sign(x) * (inner ? 0.34 : 0.4);
    swept(m, [[out, low, box - 0.04], [(out + x) / 2, low, tail + 0.21], [x, low + 0.05, tail + 0.14], [x, PIPE_Y, tail + 0.07]], 0.034, ALLOY);
    const tint = v((out + x) / 2, low, tail + 0.21);
    m.ball(0.036, 0.036, 0.036, tint.x, tint.y, tint.z, BLUED, 12);
  }
}

/** Where a rear engine's crankcase sits along the car, behind the rear axle. */
const BOXER_Z = WHEEL_Z[1] - 0.42;

/**
 * A flat six hung out behind the rear axle, its gearbox ahead of it, the shaft
 * forward to the front differential. (The fuel tank sits in the nose, above
 * the sump guard, so it never shows.)
 */
function rearDriveline(m: Mesher, ext: Extents): void {
  const [front, rear] = WHEEL_Z;
  const tail = ext.zMin;
  const z = BOXER_Z;

  // Gearbox between the seats and the axle, ribbed, and the shaft to the front.
  m.prism([[rear + 0.55, FLOOR], [rear + 0.4, FLOOR - 0.06], [rear - 0.14, FLOOR - 0.075], [rear - 0.14, FLOOR]], -0.14, 0.14, ALLOY_DARK);
  for (let k = 0; k < 4; k++) m.box(0.29, 0.012, 0.018, 0, FLOOR - 0.072 + k * 0.003, rear + 0.14 + k * 0.08, STEEL);
  m.tube(v(0, FLOOR - 0.025, front - 0.12), v(0, FLOOR - 0.025, rear + 0.52), 0.032, STEEL, 8);
  for (const at of [front - 0.14, rear + 0.54]) drum(m, 0.05, 0.05, 0, FLOOR - 0.025, at, BLACK);

  // Crankcase, then three finned barrels and a ribbed rocker cover each side.
  m.box(0.26, 0.1, 0.48, 0, FLOOR - 0.045, z, ALLOY);
  m.box(0.03, 0.012, 0.48, 0, FLOOR - 0.1, z, STEEL);
  for (const s of [1, -1]) {
    for (const dz of [-0.16, 0, 0.16]) {
      const barrel = (x: number, r: number, len: number, hex: number) => m.add(new THREE.CylinderGeometry(r, r, len, 10).rotateZ(Math.PI / 2).translate(x * s, FLOOR - 0.045, z + dz), hex);
      barrel(0.215, 0.05, 0.17, STEEL);
      for (let k = 0; k < 3; k++) barrel(0.165 + k * 0.05, 0.068, 0.014, ALLOY_DARK);
    }
    m.box(0.1, 0.095, 0.5, 0.35 * s, FLOOR - 0.045, z, ALLOY);
    for (const dz of [-0.16, 0, 0.16]) m.box(0.07, 0.012, 0.022, 0.35 * s, FLOOR - 0.098, z + dz, BLACK);
    for (const dz of [-0.23, 0.23]) bolt(m, 0.35 * s, FLOOR - 0.097, z + dz);
    // Headers from each head back into the silencer.
    for (const dz of [-0.16, 0, 0.16]) m.tube(v(0.33 * s, FLOOR - 0.09, z + dz), v((0.33 - (dz + 0.16) * 0.25) * s, FLOOR - 0.075, tail + 0.24), 0.022, PIPE, 6);
  }
  // Oil drain, and the pulley and belt on the back of the case.
  bolt(m, 0, FLOOR - 0.11, z);
  m.add(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 12).rotateX(Math.PI / 2).translate(0, FLOOR - 0.045, z - 0.26), BLACK);

  // Silencer across the tail, out to the tailpipe on the right.
  m.add(new THREE.CylinderGeometry(0.075, 0.075, 0.74, 12).rotateZ(Math.PI / 2).translate(0, FLOOR - 0.03, tail + 0.24), ALLOY_DARK);
  for (const x of [-0.24, 0.24]) m.add(new THREE.CylinderGeometry(0.08, 0.08, 0.025, 12).rotateZ(Math.PI / 2).translate(x, FLOOR - 0.03, tail + 0.24), BLACK);
  m.tube(v(-0.36, FLOOR - 0.03, tail + 0.24), v(-0.4, -0.31, tail + 0.12), 0.038, PIPE, 8);

  // Two bars under the engine in place of a full plate, so it shows.
  for (const x of [-0.29, 0.29]) m.tube(v(x, FLOOR - 0.125, rear - 0.14), v(x, FLOOR - 0.11, tail + 0.36), 0.018, BLACK, 6);
  m.tube(v(-0.29, FLOOR - 0.11, tail + 0.36), v(0.29, FLOOR - 0.11, tail + 0.36), 0.018, BLACK, 6);
}

/**
 * One corner's moving gear: wishbone, driveshaft and strut. The origin is the
 * inner pivot and the arm reaches out along `side` (+1 left, -1 right).
 */
export function buildArm(m: Mesher, spec: CarSpec, side: number, driven: boolean): void {
  const tip = v(ARM_REACH * side, ARM_RISE, 0);
  const wish = 0x6a707c;
  for (const z of [-0.2, 0.17]) {
    m.tube(v(0, 0, z), tip, 0.024, wish);
    drum(m, 0.032, 0.07, 0, 0, z, BLACK);
  }
  m.tube(v(0.2 * side, ARM_RISE * 0.44, -0.113), v(0.2 * side, ARM_RISE * 0.44, 0.096), 0.016, wish);
  // Driveshaft with its rubber boots.
  const a = v(-0.07 * side, 0.045, 0.025);
  const b = v(ARM_REACH * side, ARM_RISE + 0.065, 0.025);
  if (driven) {
    m.tube(a, b, 0.019, ALLOY);
    for (const t of [0.2, 0.86]) {
      const p = a.clone().lerp(b, t);
      m.ball(0.045, 0.037, 0.037, p.x, p.y, p.z, BLACK, 8);
    }
  }
  // Strut: damper body, coil and top, leaning up into the arch.
  const foot = v(0.37 * side, ARM_RISE * 0.8, -0.075);
  const head = v(0.32 * side, 0.43, -0.075);
  m.tube(foot, head, 0.022, ALLOY);
  for (let k = 0; k < 6; k++) {
    const p = foot.clone().lerp(head, 0.3 + k * 0.11);
    m.add(new THREE.TorusGeometry(0.045, 0.011, 5, 10).rotateX(Math.PI / 2 - 0.12).translate(p.x, p.y, p.z), spec.colors.second);
  }
  // Ball joint at the hub.
  m.ball(0.042, 0.042, 0.042, tip.x, tip.y, tip.z, STEEL, 8);
}

// ------------------------------------------------------------------ flat (ULTRA LOW)

/** Half-width of the flat underside panel, and how far it sits below the floor. */
const FLAT_HALF = 0.58;
const FLAT_DROP = 0.025;
/** Pixels per metre of the painted underside. */
const FLAT_PX = 40;

/**
 * ULTRA LOW: the whole underside as one flat panel just under the floor, a
 * grid (so crash dents still bend it) mapped 0..1 onto `flatUndersideTexture`.
 */
export function buildFlatUnderside(m: Mesher, ext: Extents): void {
  const nose = ext.zMax - 0.1;
  const tail = ext.zMin + 0.1;
  const y = FLOOR - FLAT_DROP;
  const NX = 2;
  const NZ = 8;
  for (let j = 0; j < NZ; j++)
    for (let i = 0; i < NX; i++) {
      const u0 = i / NX;
      const u1 = (i + 1) / NX;
      const t0 = j / NZ;
      const t1 = (j + 1) / NZ;
      const x = (u: number) => -FLAT_HALF + u * FLAT_HALF * 2;
      const z = (t: number) => tail + t * (nose - tail);
      m.quad(
        [v(x(u0), y, z(t0)), v(x(u1), y, z(t0)), v(x(u0), y, z(t1)), v(x(u1), y, z(t1))],
        [[u0, t0], [u1, t0], [u0, t1], [u1, t1]],
        v((x(u0) + x(u1)) / 2, y + 1, (z(t0) + z(t1)) / 2),
      );
    }
}

/** The underside's parts painted top-down (seen from below), for `buildFlatUnderside`. */
export function flatUndersideTexture(spec: CarSpec, ext: Extents): THREE.CanvasTexture {
  const nose = ext.zMax - 0.1;
  const tail = ext.zMin + 0.1;
  const W = Math.round(FLAT_HALF * 2 * FLAT_PX);
  const H = Math.round((nose - tail) * FLAT_PX);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  // Car metres → canvas pixels (the canvas top is the nose: texture v = 1).
  const px = (x: number) => (x + FLAT_HALF) * FLAT_PX;
  const pz = (z: number) => (nose - z) * FLAT_PX;
  const hex = (h: number) => `#${h.toString(16).padStart(6, '0')}`;
  const rect = (x: number, z: number, w: number, d: number, col: number) => {
    g.fillStyle = hex(col);
    g.fillRect(px(x - w / 2), pz(z + d / 2), w * FLAT_PX, d * FLAT_PX);
  };
  const line = (x0: number, z0: number, x1: number, z1: number, w: number, col: number) => {
    g.strokeStyle = hex(col);
    g.lineWidth = w * FLAT_PX;
    g.beginPath();
    g.moveTo(px(x0), pz(z0));
    g.lineTo(px(x1), pz(z1));
    g.stroke();
  };
  const oval = (x: number, z: number, rx: number, rz: number, col: number) => {
    g.fillStyle = hex(col);
    g.beginPath();
    g.ellipse(px(x), pz(z), rx * FLAT_PX, rz * FLAT_PX, 0, 0, Math.PI * 2);
    g.fill();
  };
  const [front, rear] = WHEEL_Z;
  const sumpBack = front - 0.52;
  const boxZ = sumpBack - 0.2;

  // Floor pan, rails and the ribs pressed into it.
  g.fillStyle = '#2a2c32';
  g.fillRect(0, 0, W, H);
  if (spec.coach) {
    rect(0, nose - 0.3, 0.92, nose - front - 0.3, ALLOY_DARK);
    for (const s of [1, -1]) {
      rect(0.31 * s, 0.17, 0.4, 1.3, PANEL);
      rect(0.55 * s, 0, 0.07, front - rear - 0.62, BLACK);
      line(0.3 * s, rear + 0.5, 0.3 * s, tail + 0.33, 0.088, ALLOY);
    }
    rect(0, 0.17, 0.16, 1.3, ALLOY_DARK);
    rect(0, rear + 0.56, 0.34, 0.34, ALLOY);
    oval(0, rear, 0.16, 0.14, STEEL);
    rect(0, tail + 0.33, 0.9, 0.17, ALLOY);
    for (const x of PIPE_X) line(x * 0.7, tail + 0.3, x, tail, 0.068, ALLOY);
    for (const wz of WHEEL_Z) for (const s of [1, -1]) line(0.2 * s, wz, 0.56 * s, wz, 0.05, 0x6a707c);
    return underTexture(c);
  }
  for (const s of [1, -1]) {
    rect(0.5 * s, (front + rear) / 2, 0.065, front - rear - 0.5, BLACK);
    for (let k = 0; k < 3; k++) rect((0.17 + k * 0.075) * s, -0.02, 0.022, 1.05, 0x34363d);
    for (const z of [0.6, -0.55]) rect(0.5 * s, z, 0.09, 0.11, 0xe0a41c);
  }
  // Subframes and crossmembers.
  for (const wz of WHEEL_Z) for (const d of [-0.22, 0.22]) rect(0, wz + d, 0.62, 0.055, BLACK);
  for (const z of [boxZ - 0.3, -0.3]) rect(0, z, 0.9, 0.06, STEEL);
  // Brake and fuel lines.
  for (const [x, col] of [[0.4, 0xc8ccd4], [0.44, 0xb0722c]]) line(x, front - 0.25, x, rear + 0.25, 0.014, col);
  // Sump guard with its slots, bolts and a stripe of team colour.
  rect(0, (nose + sumpBack) / 2, 0.9, nose - sumpBack, ALLOY);
  for (const x of [-0.27, -0.09, 0.09, 0.27]) rect(x, (nose - 0.34 + front) / 2, 0.055, 0.22, BLACK);
  for (const x of [-0.41, -0.18, 0.18, 0.41]) for (const z of [nose - 0.37 + 0.1, sumpBack + 0.18]) oval(x, z, 0.018, 0.018, ALLOY_DARK);
  rect(0, nose - 0.3, 0.72, 0.07, spec.colors.second);
  // Gearbox and propshaft, differentials.
  const rearEngined = spec.engine === 'rear';
  if (rearEngined) {
    rect(0, rear + 0.2, 0.28, 0.69, ALLOY_DARK);
    line(0, front - 0.12, 0, rear + 0.52, 0.064, STEEL);
  } else {
    rect(0, (sumpBack + boxZ - 0.24) / 2, 0.28, sumpBack - boxZ + 0.24, ALLOY_DARK);
    line(0, boxZ - 0.22, 0, rear + 0.15, 0.064, STEEL);
  }
  for (const wz of spec.rearDrive ? [rear] : WHEEL_Z) oval(0, wz, 0.15, 0.14, wz === rear ? STEEL : ALLOY_DARK);
  // Steering rack.
  line(-0.5, front + 0.13, 0.5, front + 0.13, 0.044, ALLOY);
  // Exhaust and silencer.
  g.lineCap = 'round';
  if (rearEngined) {
    // Crankcase, barrels and rocker covers, and the silencer across the tail.
    rect(0, BOXER_Z, 0.26, 0.48, ALLOY);
    for (const s of [1, -1]) {
      for (const dz of [-0.16, 0, 0.16]) {
        rect(0.215 * s, BOXER_Z + dz, 0.17, 0.13, STEEL);
        line(0.33 * s, BOXER_Z + dz, (0.33 - (dz + 0.16) * 0.25) * s, tail + 0.14, 0.044, PIPE);
      }
      rect(0.35 * s, BOXER_Z, 0.1, 0.5, ALLOY);
    }
    rect(0, tail + 0.14, 0.74, 0.15, ALLOY_DARK);
    for (const wz of WHEEL_Z) for (const s of [1, -1]) line(0.2 * s, wz, 0.56 * s, wz, 0.05, 0x6a707c);
    return underTexture(c);
  }
  line(-0.12, sumpBack + 0.1, -0.27, sumpBack - 0.18, 0.076, PIPE);
  line(-0.27, sumpBack - 0.18, -0.31, -0.1, 0.076, PIPE);
  line(-0.31, -0.1, -0.4, -0.42, 0.076, PIPE);
  line(-0.4, -0.42, -0.4, tail, 0.076, PIPE);
  rect(-0.39, -0.62, 0.19, 0.34, ALLOY_DARK);
  // Fuel tank guard and the rear skid plate.
  rect(0.14, rear + 0.52, 0.52, 0.42, ALLOY);
  for (const x of [0.0, 0.14, 0.28]) rect(x, rear + 0.52, 0.025, 0.36, ALLOY_DARK);
  rect(0, (rear - 0.27 + tail) / 2, 0.54, rear - 0.27 - tail, ALLOY);
  // Wheel corners: the arms and struts in shadow.
  for (const wz of WHEEL_Z) for (const s of [1, -1]) line(0.2 * s, wz, 0.56 * s, wz, 0.05, 0x6a707c);
  return underTexture(c);
}

function underTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}
