// Chase camera with lag, speed-based FOV and a little shake.

import * as THREE from 'three';
import type { Vehicle } from './vehicle';
import type { Stage } from './stage';
import { clamp, lerp, smoothstep } from './noise';

export type CamMode = 'chase' | 'far' | 'bonnet';
const MODES: CamMode[] = ['chase', 'far', 'bonnet'];

export class ChaseCamera {
  camera: THREE.PerspectiveCamera;
  mode: CamMode = 'chase';
  private yaw = 0;
  private height = 0;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private shake = 0;
  private t = 0;
  private initialised = false;
  private travelBlend = 0.45;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.3, 1200);
  }

  cycle(): void {
    this.mode = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length];
  }

  snap(): void {
    this.initialised = false;
  }

  update(dt: number, car: Vehicle, stage: Stage, roughness: number): void {
    this.t += dt;
    const fwd = car.forward;
    const carYaw = Math.atan2(fwd.x, fwd.z);
    // Look partly along the velocity so slides show the car's angle.
    let targetYaw = carYaw;
    if (car.speed > 4 && car.forwardSpeed > 0) {
      const velYaw = Math.atan2(car.v.x, car.v.z);
      let dv = velYaw - carYaw;
      dv = Math.atan2(Math.sin(dv), Math.cos(dv));
      // Look further along the direction of travel while sliding, so the
      // screen moves the way you steer.
      this.travelBlend = lerp(this.travelBlend, car.drifting ? 0.75 : 0.45, 1 - Math.exp(-dt * 4));
      targetYaw = carYaw + dv * this.travelBlend;
    }
    if (!this.initialised) {
      this.yaw = targetYaw;
      this.height = car.p.y;
    }
    let dy = targetYaw - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * (1 - Math.exp(-dt * (this.mode === 'bonnet' ? 14 : 4.5)));
    this.height = lerp(this.height, car.p.y, 1 - Math.exp(-dt * 2.6));

    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    const cam = this.camera;
    if (this.mode === 'bonnet') {
      const up = car.up;
      cam.position.copy(car.p).addScaledVector(up, 0.55).addScaledVector(fwd, 0.4);
      cam.up.copy(up);
      this.look.copy(cam.position).addScaledVector(fwd, 10);
      cam.lookAt(this.look);
      cam.up.set(0, 1, 0);
    } else {
      const far = this.mode === 'far';
      const dist = far ? 8.5 : 5.9;
      const h = far ? 3.0 : 1.8;
      const desired = new THREE.Vector3(car.p.x - sy * dist, this.height + h, car.p.z - cy * dist);
      const ground = stage.heightAt(desired.x, desired.z) + 0.8;
      if (desired.y < ground) desired.y = ground;
      if (!this.initialised) this.pos.copy(desired);
      // Horizontal follow is tight; vertical is soft so bumps don't shake the view.
      const kx = 1 - Math.exp(-dt * 9);
      const ky = 1 - Math.exp(-dt * 4);
      this.pos.x += (desired.x - this.pos.x) * kx;
      this.pos.z += (desired.z - this.pos.z) * kx;
      this.pos.y += (desired.y - this.pos.y) * ky;
      if (this.pos.y < ground) this.pos.y = ground;
      cam.position.copy(this.pos);
      this.look.set(car.p.x + sy * 4, this.height + (far ? 1.0 : 0.8), car.p.z + cy * 4);
      cam.lookAt(this.look);
    }
    this.initialised = true;

    // Shake from impacts and rough surfaces.
    this.shake = Math.max(this.shake * Math.exp(-dt * 5), clamp(car.impact / 12, 0, 1));
    const rough = roughness * smoothstep(5, 30, car.speed) * 0.12 + this.shake;
    if (rough > 0.001) {
      cam.rotateX(Math.sin(this.t * 37) * 0.006 * rough);
      cam.rotateZ(Math.sin(this.t * 29 + 1) * 0.005 * rough);
    }

    // Wider FOV with speed sells velocity.
    const fov = 58 + smoothstep(4, 42, car.speed) * 20;
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }
}
