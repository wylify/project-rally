// Camera views: three chase distances (higher and looking further ahead as
// speed rises, so the road stays visible over the car), bonnet and driver.

import * as THREE from 'three';
import type { Vehicle } from './vehicle';
import type { Stage } from './stage';
import { clamp, lerp, smoothstep } from './noise';

export type CamMode = 'far' | 'chase' | 'close' | 'bonnet' | 'driver';
export const CAM_MODES: CamMode[] = ['chase', 'far', 'close', 'bonnet', 'driver'];
export const CAM_LABEL: Record<CamMode, string> = {
  far: 'FAR',
  chase: 'CHASE',
  close: 'CLOSE',
  bonnet: 'BONNET',
  driver: 'DRIVER',
};

interface ChaseRig {
  dist: number; // metres behind the car
  height: number; // metres above the car at low speed
  heightFast: number; // extra height at high speed
  ahead: number; // look-at distance ahead of the car at low speed
  aheadFast: number; // extra look-ahead at high speed
}

const RIGS: Record<'far' | 'chase' | 'close', ChaseRig> = {
  far: { dist: 9.2, height: 3.4, heightFast: 1.1, ahead: 8, aheadFast: 16 },
  chase: { dist: 6.4, height: 2.5, heightFast: 0.9, ahead: 6, aheadFast: 13 },
  close: { dist: 4.7, height: 1.8, heightFast: 0.55, ahead: 5, aheadFast: 10 },
};

// Seat position relative to the centre of mass (car local: +x left, +z forward).
const DRIVER_EYE = new THREE.Vector3(0.36, 0.47, -0.18);
const BONNET_EYE = new THREE.Vector3(0, 0.5, 1.25);

export class ChaseCamera {
  camera: THREE.PerspectiveCamera;
  mode: CamMode = 'chase';
  private yaw = 0;
  private height = 0;
  private speedF = 0; // smoothed speed factor 0..1
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private upS = new THREE.Vector3(0, 1, 0);
  private tmp = new THREE.Vector3();
  private pu = new THREE.Vector3();
  private shake = 0;
  private t = 0;
  private initialised = false;
  private travelBlend = 0.45;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.3, 1200);
  }

  cycle(): CamMode {
    this.mode = CAM_MODES[(CAM_MODES.indexOf(this.mode) + 1) % CAM_MODES.length];
    this.initialised = false;
    return this.mode;
  }

  setMode(m: CamMode): void {
    if (CAM_MODES.includes(m)) this.mode = m;
    this.initialised = false;
  }

  get inside(): boolean {
    return this.mode === 'driver' || this.mode === 'bonnet';
  }

  snap(): void {
    this.initialised = false;
  }

  /** `pose` is the interpolated pose the car is drawn at (used by inside views). */
  update(
    dt: number,
    car: Vehicle,
    stage: Stage,
    roughness: number,
    pose: { p: THREE.Vector3; q: THREE.Quaternion } = car,
  ): void {
    this.t += dt;
    const fwd = car.forward;
    const carYaw = Math.atan2(fwd.x, fwd.z);
    this.speedF = lerp(this.speedF, smoothstep(6, 42, car.speed), 1 - Math.exp(-dt * 1.5));
    const sf = this.speedF;
    const cam = this.camera;

    if (this.inside) {
      // Mounted in the car: follow its rotation, smoothing roll/pitch a little.
      const eye = this.mode === 'driver' ? DRIVER_EYE : BONNET_EYE;
      cam.position.copy(eye).applyQuaternion(pose.q).add(pose.p);
      const pf = this.tmp.set(0, 0, 1).applyQuaternion(pose.q);
      const pu = this.pu.set(0, 1, 0).applyQuaternion(pose.q);
      if (!this.initialised) this.upS.copy(pu);
      this.upS.lerp(pu, 1 - Math.exp(-dt * 10)).normalize();
      cam.up.copy(this.upS);
      // Aim slightly down the road so the bonnet and road fill the lower view.
      this.look.copy(cam.position).addScaledVector(pf, 20).addScaledVector(this.upS, this.mode === 'driver' ? -0.9 : -0.6);
      cam.lookAt(this.look);
      cam.up.set(0, 1, 0);
      this.yaw = carYaw;
      this.height = car.p.y;
    } else {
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
      this.yaw += dy * (1 - Math.exp(-dt * 4.5));
      this.height = lerp(this.height, car.p.y, 1 - Math.exp(-dt * 2.6));

      const rig = RIGS[this.mode as 'far' | 'chase' | 'close'];
      const sy = Math.sin(this.yaw);
      const cy = Math.cos(this.yaw);
      const h = rig.height + rig.heightFast * sf;
      const desired = this.tmp.set(car.p.x - sy * rig.dist, this.height + h, car.p.z - cy * rig.dist);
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
      // Aim at the road ahead (not the car), further ahead at speed.
      const ahead = rig.ahead + rig.aheadFast * sf;
      this.look.set(car.p.x + sy * ahead, this.height + 0.35, car.p.z + cy * ahead);
      cam.lookAt(this.look);
    }
    this.initialised = true;

    // Shake from impacts and rough surfaces.
    this.shake = Math.max(this.shake * Math.exp(-dt * 5), clamp(car.impact / 12, 0, 1));
    const rough = roughness * smoothstep(5, 30, car.speed) * (this.inside ? 0.2 : 0.12) + this.shake;
    if (rough > 0.001) {
      cam.rotateX(Math.sin(this.t * 37) * 0.006 * rough);
      cam.rotateZ(Math.sin(this.t * 29 + 1) * 0.005 * rough);
    }

    // Wider FOV with speed sells velocity; inside views start wider.
    const fov = (this.inside ? 68 : 58) + smoothstep(4, 42, car.speed) * (this.inside ? 14 : 20);
    const near = this.mode === 'driver' ? 0.08 : 0.3;
    if (Math.abs(cam.fov - fov) > 0.05 || cam.near !== near) {
      cam.fov = fov;
      cam.near = near;
      cam.updateProjectionMatrix();
    }
  }
}
