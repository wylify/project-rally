// Low-poly, original boxy rally hatchback built from primitives.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { colorGeo } from './stageMesh';
import { retroMaterial } from './retro';
import type { Vehicle } from './vehicle';

export interface CarLivery {
  body: number;
  stripe: number;
  accent: number;
}

export const LIVERIES: CarLivery[] = [
  { body: 0xf2efe6, stripe: 0xc8202a, accent: 0x1f3c8a },
  { body: 0x1f3c8a, stripe: 0xf2c21a, accent: 0xf2efe6 },
  { body: 0x2e8a4a, stripe: 0xf2efe6, accent: 0x111111 },
];

export class CarMesh {
  body = new THREE.Group();
  wheels: THREE.Group[] = [];
  root = new THREE.Group();
  private spinQ = new THREE.Quaternion();
  private steerQ = new THREE.Quaternion();
  private axisX = new THREE.Vector3(1, 0, 0);
  private axisY = new THREE.Vector3(0, 1, 0);
  private lights: THREE.Mesh;

  constructor(livery: CarLivery, opacity = 1) {
    const mat = retroMaterial({ opacity });
    const y0 = -0.36; // body bottom relative to centre of mass
    const parts: THREE.BufferGeometry[] = [];
    const box = (w: number, h: number, l: number, x: number, y: number, z: number, c: number) =>
      parts.push(colorGeo(new THREE.BoxGeometry(w, h, l).translate(x, y0 + y, z), c));

    box(1.72, 0.5, 3.95, 0, 0.4, 0, livery.body); // lower body
    box(1.76, 0.18, 3.98, 0, 0.18, 0, 0x222226); // sill / bumpers
    box(1.74, 0.12, 1.4, 0, 0.62, 0.2, livery.stripe); // side stripe band
    // Cabin as a tapered box (trapezoid profile).
    const cabin = new THREE.BoxGeometry(1.5, 0.52, 2.05);
    const pos = cabin.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > 0) {
        pos.setX(i, pos.getX(i) * 0.86);
        pos.setZ(i, pos.getZ(i) * 0.8 - 0.12);
      }
    }
    cabin.computeVertexNormals();
    parts.push(colorGeo(cabin.translate(0, y0 + 0.9, -0.3), livery.body));
    // Glass: slightly inset darker shell.
    const glass = new THREE.BoxGeometry(1.52, 0.36, 1.9);
    const gp = glass.getAttribute('position');
    for (let i = 0; i < gp.count; i++) {
      if (gp.getY(i) > 0) {
        gp.setX(i, gp.getX(i) * 0.86);
        gp.setZ(i, gp.getZ(i) * 0.8 - 0.1);
      }
    }
    glass.computeVertexNormals();
    parts.push(colorGeo(glass.translate(0, y0 + 0.9, -0.28), 0x1a2430));
    box(1.5, 0.06, 1.05, 0, 0.66, 1.4, livery.accent); // bonnet stripe
    box(1.5, 0.08, 0.35, 0, 1.12, -1.65, livery.accent); // roof spoiler
    box(0.08, 0.2, 0.2, 0.6, 1.0, -1.65, 0x222226);
    box(0.08, 0.2, 0.2, -0.6, 1.0, -1.65, 0x222226);
    box(0.5, 0.06, 0.5, 0, 1.17, -0.55, 0xffffff); // roof number panel
    box(1.6, 0.14, 0.06, 0, 0.32, 1.99, 0x111111); // grille
    box(1.74, 0.16, 0.06, 0, 0.56, -1.99, 0x8a1a1a); // rear lights bar
    // Mud flaps
    box(0.4, 0.3, 0.04, 0.6, 0.12, -1.55, 0x111111);
    box(0.4, 0.3, 0.04, -0.6, 0.12, -1.55, 0x111111);
    const geo = mergeGeometries(parts)!;
    this.body.add(new THREE.Mesh(geo, mat));

    // Headlights + spot lamps (unlit so they glow).
    const lampMat = retroMaterial({ unlit: true, opacity });
    const lampGeo = mergeGeometries([
      colorGeo(new THREE.BoxGeometry(0.34, 0.14, 0.05).translate(0.58, y0 + 0.52, 1.99), 0xfff6d0),
      colorGeo(new THREE.BoxGeometry(0.34, 0.14, 0.05).translate(-0.58, y0 + 0.52, 1.99), 0xfff6d0),
      colorGeo(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 6).rotateX(Math.PI / 2).translate(0.32, y0 + 0.36, 2.04), 0xfff6d0),
      colorGeo(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 6).rotateX(Math.PI / 2).translate(-0.32, y0 + 0.36, 2.04), 0xfff6d0),
    ])!;
    this.lights = new THREE.Mesh(lampGeo, lampMat);
    this.body.add(this.lights);
    this.root.add(this.body);

    // Wheels: dark tyre with a lighter hub.
    const tyre = colorGeo(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 8).rotateZ(Math.PI / 2), 0x1b1b1b);
    const hub = colorGeo(new THREE.CylinderGeometry(0.2, 0.2, 0.25, 6).rotateZ(Math.PI / 2), 0xb8b8c0);
    const spoke = colorGeo(new THREE.BoxGeometry(0.26, 0.36, 0.06), 0x707078);
    const wheelGeo = mergeGeometries([tyre, hub, spoke])!;
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(wheelGeo, mat));
      this.wheels.push(g);
      this.root.add(g);
    }
  }

  update(car: { p: THREE.Vector3; q: THREE.Quaternion }, wheels?: Vehicle['wheels']): void {
    this.body.position.copy(car.p);
    this.body.quaternion.copy(car.q);
    if (!wheels) return;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const g = this.wheels[i];
      g.position.copy(w.wheelPos);
      this.steerQ.setFromAxisAngle(this.axisY, -w.steer);
      this.spinQ.setFromAxisAngle(this.axisX, w.spin);
      g.quaternion.copy(car.q).multiply(this.steerQ).multiply(this.spinQ);
    }
  }

  /** For ghosts: place wheels at fixed offsets under the body. */
  updateRigid(p: THREE.Vector3, q: THREE.Quaternion, spin: number): void {
    this.body.position.copy(p);
    this.body.quaternion.copy(q);
    const offs = [
      [0.79, -0.25, 1.27],
      [-0.79, -0.25, 1.27],
      [0.79, -0.25, -1.25],
      [-0.79, -0.25, -1.25],
    ];
    for (let i = 0; i < 4; i++) {
      const g = this.wheels[i];
      g.position.set(offs[i][0], offs[i][1], offs[i][2]).applyQuaternion(q).add(p);
      this.spinQ.setFromAxisAngle(this.axisX, spin);
      g.quaternion.copy(q).multiply(this.spinQ);
    }
  }

  set lightsOn(v: boolean) {
    this.lights.visible = v;
  }
}
