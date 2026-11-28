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
  /** Interior shown only in the driver view. */
  cockpit = new THREE.Group();
  private exterior!: THREE.Mesh;
  private wheelPivot = new THREE.Group();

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
    this.exterior = new THREE.Mesh(geo, mat);
    this.body.add(this.exterior);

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
    if (opacity >= 1) this.buildCockpit(livery);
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

  private buildCockpit(livery: CarLivery): void {
    // Coordinates relative to the centre of mass; the driver's eye is at
    // (0.36, 0.4, -0.15), +x is left, +z is forward.
    const parts: THREE.BufferGeometry[] = [];
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: number, rx = 0, rz = 0) =>
      parts.push(colorGeo(new THREE.BoxGeometry(w, h, d).rotateX(rx).rotateZ(rz).translate(x, y, z), c));
    // The outer shell is hidden in this view, so the interior brings its own bonnet.
    box(1.62, 0.06, 1.1, 0, 0.27, 1.45, livery.body); // bonnet
    box(1.5, 0.065, 1.05, 0, 0.275, 1.45, livery.accent); // bonnet stripe
    box(1.62, 0.12, 0.06, 0, 0.22, 2.0, 0x111111); // front edge
    box(1.56, 0.16, 0.45, 0, 0.23, 0.52, 0x1c1c22); // dashboard (top at 0.31)
    box(0.46, 0.09, 0.14, 0.36, 0.34, 0.36, 0x26262e); // instrument hood
    box(0.05, 0.62, 1.75, 0.84, 0.0, -0.05, 0x34343c); // left door card + kick panel
    box(0.05, 0.62, 1.75, -0.84, 0.0, -0.05, 0x34343c); // right door card + kick panel
    box(1.68, 0.04, 1.9, 0, -0.28, -0.05, 0x22222a); // floor
    box(1.68, 0.5, 0.05, 0, -0.06, 0.78, 0x1a1a20); // firewall / footwell front
    box(0.5, 0.55, 0.12, 0.36, -0.05, -0.62, 0x2c2c34); // driver seat back (seen when looking around)
    box(0.06, 0.06, 1.3, 0.83, 0.32, -0.2, livery.body); // left window sill
    box(0.06, 0.06, 1.3, -0.83, 0.32, -0.2, livery.body); // right window sill
    box(0.07, 0.62, 0.07, 0.7, 0.5, 0.42, livery.body, -0.62, 0.1); // left A-pillar
    box(0.07, 0.62, 0.07, -0.7, 0.5, 0.42, livery.body, -0.62, -0.1); // right A-pillar
    box(1.5, 0.07, 0.14, 0, 0.75, 0.16, 0x2a2a30); // roof front edge
    box(0.05, 0.05, 0.9, 0.0, 0.73, -0.3, 0x3a3a40); // roll-cage bar
    box(0.62, 0.05, 0.05, 0.0, 0.02, 0.1, 0x3a3a40); // gear lever base
    box(0.04, 0.16, 0.04, -0.02, 0.1, 0.05, 0x111111); // gear lever
    const mat = retroMaterial();
    this.cockpit.add(new THREE.Mesh(mergeGeometries(parts)!, mat));
    // Rev counter dial (unlit so it reads as lit gauges).
    const dial = colorGeo(new THREE.CircleGeometry(0.06, 8).rotateY(Math.PI).rotateX(-0.3).translate(0.36, 0.33, 0.29), 0xe8e2c8);
    this.cockpit.add(new THREE.Mesh(dial, retroMaterial({ unlit: true })));
    // Steering wheel: rim, spokes and hub, turning around its column.
    const rim = colorGeo(new THREE.TorusGeometry(0.15, 0.02, 4, 12), 0x141414);
    const spokes = colorGeo(new THREE.BoxGeometry(0.27, 0.025, 0.02), 0x2a2a2a);
    const spoke2 = colorGeo(new THREE.BoxGeometry(0.025, 0.13, 0.02).translate(0, -0.07, 0), 0x2a2a2a);
    const hub = colorGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.03, 6).rotateX(Math.PI / 2), livery.stripe);
    // Top marker so the wheel's rotation reads clearly.
    const marker = colorGeo(new THREE.BoxGeometry(0.03, 0.03, 0.03).translate(0, 0.15, 0), livery.stripe);
    this.wheelPivot.add(new THREE.Mesh(mergeGeometries([rim, spokes, spoke2, hub, marker])!, mat));
    this.wheelPivot.position.set(0.36, 0.2, 0.32);
    this.wheelPivot.rotation.x = -0.35; // column tilt
    this.cockpit.add(this.wheelPivot);
    this.cockpit.visible = false;
    this.body.add(this.cockpit);
  }

  /** Driver view: show the interior instead of the outer shell. */
  setInterior(on: boolean): void {
    this.cockpit.visible = on;
    this.exterior.visible = !on;
    this.lights.visible = !on;
  }

  /** Turns the cockpit steering wheel (steer angle in road-wheel radians). */
  setSteer(angle: number): void {
    // ~8:1 steering ratio. Seen from the seat (+z forward, +x left), a positive
    // z rotation moves the top of the rim right: clockwise, i.e. a right turn.
    this.wheelPivot.rotation.z = angle * 8;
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
