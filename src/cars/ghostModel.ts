// The ghost car: one bare-bones shape for every rally car (the trail bug brings
// its own, trail/ghost.ts). It is pale and very
// see-through, so it is a single mesh (one draw call) with no texture, no
// inside, no underside and wheels that do not turn.

import * as THREE from 'three';
import { retroMaterial } from '../retro';
import { Mesher, v } from './geom';
import type { V } from './geom';
import { WHEEL_R, WHEEL_X, WHEEL_Y, WHEEL_Z } from './shape';

const PALE = 0x8fe0ff;
const LIGHT = 0xffffff;

/** Body side view, tail to nose: z, lower edge, upper edge, half-width. */
const HULL = [
  [-2.0, -0.2, 0.27, 0.76],
  [-1.25, -0.2, 0.31, 0.86],
  [0, -0.28, 0.29, 0.82],
  [1.27, -0.2, 0.19, 0.86],
  [2.0, -0.2, 0.05, 0.72],
];

/** Cabin: z, height, half-width. The first and last sit on the body. */
const CABIN = [
  [-1.45, 0.3, 0.74],
  [-0.9, 0.76, 0.6],
  [0.15, 0.76, 0.6],
  [0.85, 0.24, 0.74],
];

/** Sides and top between two cross-sections; there is never a bottom. */
function span(m: Mesher, a: number[], b: number[], inside: V, side: number, top: number): void {
  const [za, la, ua, wa, ta] = a;
  const [zb, lb, ub, wb, tb] = b;
  for (const s of [1, -1]) m.quad([v(wa * s, la, za), v(ta * s, ua, za), v(wb * s, lb, zb), v(tb * s, ub, zb)], null, inside, side);
  m.quad([v(-ta, ua, za), v(ta, ua, za), v(-tb, ub, zb), v(tb, ub, zb)], null, inside, top);
}

function ghostGeometry(): THREE.BufferGeometry {
  const m = new Mesher([0, 0]);

  const hull = HULL.map(([z, low, up, w]) => [z, low, up, w, w]);
  for (let i = 0; i < hull.length - 1; i++) span(m, hull[i], hull[i + 1], v(0, 0, (hull[i][0] + hull[i + 1][0]) / 2), PALE, PALE);
  for (const [z, low, up, w] of [hull[0], hull[hull.length - 1]]) m.quad([v(-w, low, z), v(-w, up, z), v(w, low, z), v(w, up, z)], null, v(0, 0, 0), PALE);

  // Cabin: light side windows, windscreen and rear window under a pale roof.
  const belt = 0.24;
  const cabin = CABIN.map(([z, y, w]) => [z, belt, y, 0.74, w]);
  for (let i = 0; i < cabin.length - 1; i++) span(m, cabin[i], cabin[i + 1], v(0, belt, (cabin[i][0] + cabin[i + 1][0]) / 2), LIGHT, i === 1 ? PALE : LIGHT);

  // Wheels: eight-sided drums with only their outer face.
  for (const z of WHEEL_Z)
    for (const s of [1, -1]) {
      const x = WHEEL_X * s;
      m.add(new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.22, 8, 1, true).rotateZ(Math.PI / 2).translate(x, WHEEL_Y, z), PALE);
      m.add(new THREE.CircleGeometry(WHEEL_R, 8).rotateY((Math.PI / 2) * s).translate(x + 0.11 * s, WHEEL_Y, z), LIGHT);
    }

  const { geo, pivot } = m.build(0.75);
  return geo.translate(pivot.x, pivot.y, pivot.z);
}

export class GhostModel {
  private material = retroMaterial({ opacity: 0.4 });
  readonly root: THREE.Mesh;

  constructor(geometry: THREE.BufferGeometry = ghostGeometry()) {
    this.root = new THREE.Mesh(geometry, this.material);
    // Drawn after the car's shadow, like the car itself.
    this.root.renderOrder = 2;
    this.root.visible = false;
  }

  place(p: THREE.Vector3, q: THREE.Quaternion): void {
    this.root.position.copy(p);
    this.root.quaternion.copy(q);
  }

  set opacity(a: number) {
    this.material.uniforms.uOpacity.value = a;
  }
}
