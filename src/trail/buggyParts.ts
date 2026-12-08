// The trail buggy's fixed geometry: the tube frame and cage, the body-coloured
// skins, the cockpit, the breakable pieces and the wheels. Everything is in
// body space (+x left, +y up, +z forward, origin at the centre of mass) and is
// collected per part name, so damage can bend and drop the pieces one by one.
// The moving suspension is in buggy.ts.

import * as THREE from 'three';
import { Mesher, v } from '../cars/geom';
import type { V } from '../cars/geom';
import type { PartName } from '../cars/model';
import type { BuggyColors } from './types';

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

/** Materials that are not part of the livery. */
export const RUBBER = 0x1d1b19;
export const STEEL = 0x8d9098;
export const CHROME = 0xc9ccd4;
const MOTOR = 0x34363d;
const SEAT = 0x17171b;
const BELT = 0xb92a20;
const GLASS = 0xcfdde8;
const TAIL_LENS = 0x7a1410;

/** Light bar lamps: x positions on the left (+x) side, mirrored for the right. */
export const BAR = { xs: [0.085, 0.25, 0.415], y: 1.015, z: 0.3, r: 0.068 } as const;
/** Tail lamps: ±x, y, z of the lens face. */
export const TAIL = { x: 0.47, y: 0.07, z: -1.975, w: 0.14, h: 0.08 } as const;

export type Get = (name: PartName) => Mesher;

const darker = (hex: number, k: number) => new THREE.Color(hex).multiplyScalar(k).getHex();

/** A run of tube through several points, on the given side of the car. */
function run(m: Mesher, hex: number, r: number, seg: number, s: number, pts: [number, number, number][]): void {
  for (let i = 0; i < pts.length - 1; i++) m.tube(v(pts[i][0] * s, pts[i][1], pts[i][2]), v(pts[i + 1][0] * s, pts[i + 1][1], pts[i + 1][2]), r, hex, seg);
}

/** A straight cross-member from x to -x. */
function cross(m: Mesher, hex: number, r: number, seg: number, x: number, y: number, z: number): void {
  m.tube(v(x, y, z), v(-x, y, z), r, hex, seg);
}

/** Chassis rails, roll cage, shock towers, floor and engine deck. */
function frame(m: Mesher, c: BuggyColors, seg: number): void {
  const R = 0.036;
  const r = 0.028;
  for (const s of [1, -1]) {
    // Lower rails, nose to tail.
    run(m, c.frame, R, seg, s, [[0.27, -0.16, 1.92], [0.34, -0.3, 1.1], [0.6, -0.3, 0.72], [0.6, -0.3, -0.6], [0.42, -0.24, -0.85], [0.4, -0.08, -1.9]]);
    // Upper rails of the nose.
    run(m, c.frame, r, seg, s, [[0.27, -0.04, 1.92], [0.33, 0.1, 1.3], [0.56, 0.17, 0.72]]);
    run(m, c.frame, r, seg, s, [[0.27, -0.16, 1.92], [0.27, -0.04, 1.92]]);
    // A-pillar, roof rail, main hoop leg.
    run(m, c.frame, R, seg, s, [[0.6, -0.3, 0.72], [0.62, 0.2, 0.7], [0.53, 0.88, 0.24], [0.53, 0.91, -0.58], [0.62, 0.18, -0.64], [0.6, -0.3, -0.6]]);
    // Door bars, crossed.
    run(m, c.frame, r, seg, s, [[0.63, 0.2, 0.7], [0.63, 0.15, -0.64]]);
    run(m, c.frame, r, seg, s, [[0.61, -0.3, 0.68], [0.63, 0.17, -0.62]]);
    // Rear stays down to the tail, deck edge and the posts under it.
    run(m, c.frame, R, seg, s, [[0.53, 0.91, -0.58], [0.56, 0.18, -1.72], [0.5, 0.14, -1.92], [0.4, -0.08, -1.9]]);
    run(m, c.frame, r, seg, s, [[0.62, 0.18, -0.64], [0.56, 0.18, -1.72]]);
    run(m, c.frame, r, seg, s, [[0.4, -0.12, -1.55], [0.56, 0.18, -1.72]]);
    // Shock towers.
    run(m, c.frame, r, seg, s, [[0.34, -0.3, 1.12], [0.4, 0.46, 1.38], [0.56, 0.17, 0.72]]);
    run(m, c.frame, r, seg, s, [[0.55, 0.52, -1.1], [0.42, -0.2, -1.0]]);
    run(m, c.frame, r, seg, s, [[0.55, 0.52, -1.1], [0.62, 0.18, -0.64]]);
  }
  cross(m, c.frame, R, seg, 0.53, 0.88, 0.24);
  cross(m, c.frame, R, seg, 0.53, 0.91, -0.58);
  cross(m, c.frame, r, seg, 0.62, 0.2, 0.7);
  cross(m, c.frame, r, seg, 0.62, 0.18, -0.64);
  cross(m, c.frame, r, seg, 0.4, 0.46, 1.38);
  cross(m, c.frame, r, seg, 0.55, 0.52, -1.1);
  cross(m, c.frame, r, seg, 0.27, -0.04, 1.92);
  cross(m, c.frame, r, seg, 0.27, -0.16, 1.92);
  cross(m, c.frame, r, seg, 0.4, -0.08, -1.9);
  cross(m, c.frame, r, seg, 0.5, 0.14, -1.92);
  // A diagonal across the main hoop.
  m.tube(v(0.53, 0.91, -0.58), v(-0.62, 0.18, -0.64), r, c.frame, seg);
}

function floorAndEngine(m: Mesher, c: BuggyColors, low: boolean): void {
  const pan = darker(c.frame, 1.7);
  // Cockpit floor and firewall.
  m.box(1.18, 0.04, 1.34, 0, -0.31, 0.06, pan);
  m.box(1.14, 0.5, 0.035, 0, -0.06, -0.64, pan);
  // Flat deck over the engine.
  m.box(1.06, 0.035, 1.12, 0, 0.17, -1.2, pan);
  // Engine and gearbox below it.
  m.box(0.62, 0.3, 0.56, 0, -0.04, -1.05, MOTOR);
  m.box(0.36, 0.2, 0.34, 0, -0.13, -1.5, STEEL);
  if (!low) {
    for (const x of [-0.2, 0.2]) m.box(0.16, 0.1, 0.44, x, 0.14, -0.95, STEEL);
    // Louvres in the deck, ahead of the spare.
    for (let i = 0; i < 4; i++) m.box(0.8, 0.018, 0.035, 0, 0.196, -0.72 - i * 0.075, c.frame);
    // Radiator in front of the cockpit.
    m.box(0.5, 0.22, 0.07, 0, 0.0, 1.72, MOTOR);
  }
  // Exhaust: out from the engine to the tail.
  m.tube(v(-0.25, -0.05, -1.25), v(-0.42, 0.05, -1.6), 0.048, STEEL);
  m.tube(v(-0.42, 0.05, -1.6), v(-0.42, 0.05, -2.02), 0.062, STEEL, low ? 6 : 9);
}

function cockpit(m: Mesher, c: BuggyColors, low: boolean): void {
  const z = -0.2;
  for (const s of [1, -1]) {
    const x = 0.3 * s;
    const helmet = s > 0 ? c.accent : c.body;
    m.ball(0.125, 0.13, 0.135, x, 0.54, z, helmet, low ? 6 : 10);
    m.box(0.42, 0.6, 0.12, x, 0.1, z - 0.2, SEAT, -0.14);
    if (low) continue;
    m.box(0.4, 0.1, 0.42, x, -0.2, z + 0.02, SEAT);
    m.ball(0.17, 0.2, 0.12, x, 0.2, z - 0.05, darker(c.frame, 2.2));
    m.box(0.17, 0.05, 0.04, x, 0.535, z + 0.12, 0x101016);
    for (const dx of [-0.07, 0.07]) m.box(0.045, 0.24, 0.02, x + dx, 0.22, z + 0.058, BELT);
    m.tube(v(x + 0.1 * s, 0.26, z), v(x + 0.04 * s, 0.14, z + 0.4), 0.036, darker(c.frame, 2.2), 5);
  }
  // Dash and, on the left, the steering wheel.
  m.box(1.1, 0.12, 0.2, 0, 0.14, 0.55, SEAT);
  if (!low) m.add(new THREE.TorusGeometry(0.15, 0.022, 4, 10).rotateX(-0.4).translate(0.3, 0.15, 0.32), SEAT);
}

/** The nose skin: a loft that narrows quickly so the front wheels can steer. */
function nose(m: Mesher, c: BuggyColors): void {
  // z, top y, half width at the top, bottom edge y, half width at the bottom.
  const cuts: [number, number, number, number, number][] = [
    [0.74, 0.27, 0.5, 0.0, 0.59],
    [1.02, 0.23, 0.33, 0.02, 0.43],
    [1.55, 0.14, 0.28, -0.04, 0.36],
    [1.99, 0.02, 0.25, -0.14, 0.31],
  ];
  const ring = ([z, top, wt, bot, wb]: (typeof cuts)[number]): V[] => [v(wb, bot, z), v(wt, top, z), v(wt * 0.34, top + 0.025, z), v(-wt * 0.34, top + 0.025, z), v(-wt, top, z), v(-wb, bot, z)];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = ring(cuts[i]);
    const b = ring(cuts[i + 1]);
    const inside = v(0, -0.4, (cuts[i][0] + cuts[i + 1][0]) / 2);
    // The middle strip is the racing stripe.
    for (let k = 0; k < a.length - 1; k++) m.quad([a[k], a[k + 1], b[k], b[k + 1]], null, inside, k === 2 ? c.accent : c.body);
  }
  const end = ring(cuts[cuts.length - 1]);
  const mid = v(0, -0.08, cuts[cuts.length - 1][0] - 0.3);
  for (let k = 1; k < end.length - 1; k++) m.tri([end[0], end[k], end[k + 1]], null, mid, darker(c.body, 0.8));
  // Grille slot and two small marker lamps.
  m.box(0.3, 0.05, 0.015, 0, -0.07, 2.0, c.frame);
  for (const x of [-0.19, 0.19]) m.box(0.07, 0.045, 0.02, x, -0.045, 2.0, GLASS);
}

/** Bash bar with a skid plate under the nose. */
function bumper(m: Mesher, c: BuggyColors, seg: number): void {
  for (const s of [1, -1]) {
    run(m, c.frame, 0.038, seg, s, [[0.27, -0.16, 1.92], [0.36, -0.14, 2.07], [0.42, 0.02, 2.06], [0.33, 0.1, 1.97], [0.27, -0.04, 1.92]]);
  }
  cross(m, c.frame, 0.038, seg, 0.36, -0.14, 2.07);
  cross(m, c.frame, 0.03, seg, 0.42, 0.02, 2.06);
  m.quad([v(0.28, -0.33, 1.6), v(-0.28, -0.33, 1.6), v(0.34, -0.15, 2.07), v(-0.34, -0.15, 2.07)], null, v(0, 1, 1.8), c.accent);
  m.quad([v(0.28, -0.318, 1.6), v(-0.28, -0.318, 1.6), v(0.34, -0.138, 2.07), v(-0.34, -0.138, 2.07)], null, v(0, -1, 1.8), STEEL);
}

/** One side pod: a body-coloured box between the wheels. */
function pod(m: Mesher, c: BuggyColors, s: number): void {
  const x0 = 0.64;
  const x1 = 0.86;
  // (z, y) outline, chamfered at both ends so the wheels have room.
  m.prism([[0.84, -0.28], [0.66, 0.03], [-0.62, 0.03], [-0.84, -0.12], [-0.84, -0.31], [0.78, -0.34]], x0 * s, x1 * s, c.body);
  m.box(0.012, 0.06, 1.18, (x1 + 0.006) * s, -0.1, -0.03, c.accent);
  // Step plate underneath.
  m.box(0.2, 0.025, 1.36, 0.75 * s, -0.345, -0.02, STEEL);
}

/** Seven-segment strokes of a digit: a b c d e f g. */
const SEGMENTS = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];

/** Number boards on the doors, reading the right way from each side. */
function boards(m: Mesher, c: BuggyColors, number: string): void {
  for (const s of [1, -1]) {
    const x = 0.672 * s;
    const cz = -0.18;
    const cy = 0.36;
    m.box(0.02, 0.34, 0.56, x, cy, cz, c.accent);
    for (const dy of [-0.2, 0.2]) m.box(0.024, 0.035, 0.56, x, cy + dy, cz, c.body);
    // Seen from the left (+x) the reader's left is +z; from the right, -z.
    [...number].forEach((d, i) => {
      const zc = cz + s * (0.11 - i * 0.22);
      for (const k of SEGMENTS[Number(d)]) {
        const flat = k === 'a' || k === 'd' || k === 'g';
        const dy = { a: 0.1, b: 0.05, c: -0.05, d: -0.1, e: -0.05, f: 0.05, g: 0 }[k]!;
        const u = flat ? 0 : k === 'b' || k === 'c' ? 0.055 : -0.055;
        m.box(0.008, flat ? 0.032 : 0.1, flat ? 0.14 : 0.032, x + 0.013 * s, cy + dy, zc - s * u, c.frame);
      }
    });
  }
}

/** The roof panel, bowed a little, on top of the cage. */
function roof(m: Mesher, c: BuggyColors): void {
  m.prism([[0.27, 0.92], [0.2, 0.955], [-0.2, 0.975], [-0.6, 0.955], [-0.6, 0.925], [0.25, 0.9]], -0.55, 0.55, c.body);
  m.box(0.24, 0.012, 0.64, 0, 0.976, -0.2, c.accent);
}

/** A bar of six lamps across the front of the roof. */
function lightBar(m: Mesher, c: BuggyColors, low: boolean): void {
  const sides = low ? 6 : 10;
  const { y, z, r } = BAR;
  cross(m, c.frame, 0.022, low ? 4 : 6, 0.53, y - 0.075, z - 0.04);
  for (const s of [1, -1]) run(m, c.frame, 0.022, low ? 4 : 6, s, [[0.5, y - 0.075, z - 0.04], [0.53, 0.88, 0.24]]);
  for (const s of [1, -1])
    for (const bx of BAR.xs) {
      const x = bx * s;
      m.add(new THREE.CylinderGeometry(r, r * 0.75, 0.09, sides, 1, true).rotateX(Math.PI / 2).translate(x, y, z), c.frame);
      m.add(new THREE.CircleGeometry(r * 0.75, sides).rotateY(Math.PI).translate(x, y, z - 0.045), c.frame);
      m.add(new THREE.CircleGeometry(r - 0.008, sides).translate(x, y, z + 0.042), GLASS);
    }
}

/** The spare, lying flat on the engine deck under a strap. */
function spare(m: Mesher, c: BuggyColors, wheel: Mesher): void {
  const turn = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
  const p = new THREE.Vector3();
  for (let i = 0; i < wheel.pos.length; i += 3) {
    p.set(wheel.pos[i], wheel.pos[i + 1], wheel.pos[i + 2]).applyMatrix4(turn);
    m.pos.push(p.x, p.y + 0.37, p.z - 1.55);
    m.col.push(wheel.col[i], wheel.col[i + 1], wheel.col[i + 2]);
    m.uv.push(0, 0);
  }
  m.box(0.08, 0.025, 0.96, 0, 0.56, -1.55, c.body);
}

function tailLamps(m: Mesher): void {
  const { x, y, z, w, h } = TAIL;
  for (const s of [1, -1]) {
    m.box(w + 0.03, h + 0.03, 0.05, x * s, y, z + 0.034, MOTOR);
    m.box(w, h, 0.02, x * s, y, z + 0.01, TAIL_LENS);
  }
}

/** Collects every static part. `wheel` is the geometry the spare is made from. */
export function buildBuggyBody(get: Get, c: BuggyColors, low: boolean, wheel: Mesher): void {
  const seg = low ? 4 : 6;
  frame(get('shell'), c, seg);
  floorAndEngine(get('under'), c, low);
  cockpit(get('interior'), c, low);
  nose(get('bonnet'), c);
  bumper(get('bumperF'), c, seg);
  pod(get('mirrorL'), c, 1);
  pod(get('mirrorR'), c, -1);
  // ULTRA LOW: fewer draw calls (neither of these ever comes off).
  const trim = get(low ? 'shell' : 'trim');
  roof(trim, c);
  boards(trim, c, '27');
  // A rear bar across the tail.
  cross(trim, c.frame, 0.03, seg, 0.52, -0.04, -1.98);
  for (const s of [1, -1]) run(trim, c.frame, 0.026, seg, s, [[0.4, -0.08, -1.9], [0.52, -0.04, -1.98], [0.5, 0.14, -1.92]]);
  lightBar(get('wing'), c, low);
  spare(get('bumperR'), c, wheel);
  tailLamps(get('lensR'));
}

/**
 * A big knobbly tyre on a beadlock rim, axle along x, outer face towards +x.
 * The outside of the knobs is the physics wheel radius.
 */
export function buggyWheel(c: BuggyColors, low: boolean): Mesher {
  const m = new Mesher([0, 0]);
  const R = BUGGY_LAYOUT.wheelRadius;
  const SEG = low ? 10 : 16;
  const tread = low ? R : R - 0.035;
  // [radius, offset along the axle]
  const prof: [number, number][] = [[0.27, -0.15], [0.37, -0.175], [tread, -0.14], [tread, 0.14], [0.37, 0.175], [0.27, 0.15]];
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
      const hex = low && k === 2 && i % 2 ? 0x37322c : RUBBER;
      m.quad([at(i, k), at(i, k + 1), at(i + 1, k), at(i + 1, k + 1)], null, v(ix, Math.cos(a) * ir, Math.sin(a) * ir), hex);
    }
  // Two staggered rows of knobs, wrapping onto the shoulders.
  if (!low)
    for (let i = 0; i < SEG; i++)
      for (const [side, off] of [[1, 0], [-1, 0.5]]) {
        const a = ((i + off) / SEG) * Math.PI * 2;
        m.add(new THREE.BoxGeometry(0.155, 0.055, 0.095).translate(0.093 * side, R - 0.0275, 0).rotateX(a), i % 2 ? 0x2e2a26 : 0x3a352f);
      }
  const face = (g: THREE.BufferGeometry, x: number) => g.rotateY(Math.PI / 2).translate(x, 0, 0);
  const n = low ? 8 : 16;
  // Inner cap, dished face and brake disc.
  m.add(new THREE.CircleGeometry(0.27, n).rotateY(-Math.PI / 2).translate(-0.15, 0, 0), RUBBER);
  m.add(face(new THREE.CircleGeometry(0.27, n), 0.06), 0x141416);
  m.add(face(new THREE.CircleGeometry(0.17, n), 0.07), 0x6e6f75);
  // Beadlock ring, from the tyre bead in to the rim.
  m.add(face(new THREE.RingGeometry(0.225, 0.275, n), 0.162), c.accent);
  m.add(face(new THREE.RingGeometry(0.19, 0.225, n), 0.155), c.frame);
  for (let i = 0; i < n; i++) {
    const p = (k: number, x: number, r: number): V => v(x, Math.cos((k / n) * Math.PI * 2) * r, Math.sin((k / n) * Math.PI * 2) * r);
    const a = ((i + 0.5) / n) * Math.PI * 2;
    m.quad([p(i, 0.155, 0.19), p(i, 0.06, 0.2), p(i + 1, 0.155, 0.19), p(i + 1, 0.06, 0.2)], null, v(0.1, Math.cos(a), Math.sin(a)), darker(c.frame, 1.6));
  }
  // Six thick spokes and the hub.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const pt = (r: number, half: number): [number, number] => [Math.cos(a) * r - Math.sin(a) * half, Math.sin(a) * r + Math.cos(a) * half];
    m.prism([pt(0.05, -0.034), pt(0.2, -0.026), pt(0.2, 0.026), pt(0.05, 0.034)], 0.09, 0.135, darker(c.frame, 1.6), STEEL);
  }
  m.add(new THREE.CylinderGeometry(0.065, 0.085, 0.09, low ? 6 : 10).rotateZ(-Math.PI / 2).translate(0.12, 0, 0), c.body);
  return m;
}
