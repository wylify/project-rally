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

  // Gearbox, its guard, and the propshaft back to the rear differential.
  const boxZ = sumpBack - 0.2;
  m.prism([[sumpBack + 0.02, FLOOR], [sumpBack - 0.04, FLOOR - 0.065], [boxZ - 0.18, FLOOR - 0.045], [boxZ - 0.24, FLOOR]], -0.14, 0.14, ALLOY_DARK);
  for (let k = 0; k < 4; k++) m.box(0.29, 0.012, 0.018, 0, FLOOR - 0.062 + k * 0.004, sumpBack - 0.09 - k * 0.07, STEEL);
  const shaftA = boxZ - 0.22;
  const shaftB = rear + 0.15;
  m.tube(v(0, FLOOR - 0.025, shaftA), v(0, FLOOR - 0.025, shaftB), 0.032, STEEL, 8);
  for (const z of [shaftA - 0.04, (shaftA + shaftB) / 2, shaftB + 0.04]) drum(m, 0.05, 0.05, 0, FLOOR - 0.025, z, BLACK);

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

  // Fuel tank in front of the rear axle, under its own guard.
  m.box(0.52, 0.065, 0.42, 0.14, FLOOR - 0.025, rear + 0.52, ALLOY);
  for (const x of [0.0, 0.14, 0.28]) m.box(0.025, 0.012, 0.36, x, FLOOR - 0.062, rear + 0.52, ALLOY_DARK);
  for (const x of [-0.09, 0.37]) for (const z of [rear + 0.34, rear + 0.7]) bolt(m, x, FLOOR - 0.062, z);

  // Rear skid plate sweeping up under the back bumper.
  plate(m, [[rear - 0.27, FLOOR - 0.012], [rear - 0.4, FLOOR - 0.03], [tail + 0.1, FLOOR + 0.025]], 0.27, 0.016, ALLOY);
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
  rect(0, (sumpBack + boxZ - 0.24) / 2, 0.28, sumpBack - boxZ + 0.24, ALLOY_DARK);
  line(0, boxZ - 0.22, 0, rear + 0.15, 0.064, STEEL);
  for (const wz of spec.rearDrive ? [rear] : WHEEL_Z) oval(0, wz, 0.15, 0.14, wz === rear ? STEEL : ALLOY_DARK);
  // Steering rack.
  line(-0.5, front + 0.13, 0.5, front + 0.13, 0.044, ALLOY);
  // Exhaust and silencer.
  g.lineCap = 'round';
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

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}
