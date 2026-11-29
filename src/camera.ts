// Camera views: three chase distances (higher and looking further ahead as
// speed rises, so the road stays visible over the car) and a bonnet camera.

import * as THREE from 'three';
import type { Vehicle } from './vehicle';
import type { Track as Stage } from './stage';
import { clamp, lerp, smoothstep } from './noise';

export type CamMode = 'far' | 'chase' | 'close' | 'bonnet';
export const CAM_MODES: CamMode[] = ['chase', 'far', 'close', 'bonnet'];
export const CAM_LABEL: Record<CamMode, string> = {
  far: 'FAR',
  chase: 'CHASE',
  close: 'CLOSE',
  bonnet: 'BONNET',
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

// Camera mount relative to the centre of mass (car local: +x left, +z forward).
const BONNET_EYE = new THREE.Vector3(0, 0.64, 1.2);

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
  // Bonnet camera mount: light positional sway on a spring.
  private vPrev = new THREE.Vector3();
  private accS = new THREE.Vector3(); // smoothed acceleration (world)
  private mountOff = new THREE.Vector3(); // current offset (car local)
  private mountVel = new THREE.Vector3();
  private hr = new THREE.Vector3();
  private fw = new THREE.Vector3();
  private vTime = 0;
  /** Bonnet camera sway amount (0 = rigid, 1 = strong). Position only. */
  bonnetSway = 0.25;
  /** How much the bonnet camera keeps the horizon level (0 = follows car roll). */
  horizonLevel = 0.15;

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
    return this.mode === 'bonnet';
  }

  snap(): void {
    this.initialised = false;
  }

  /** `pose` is the interpolated pose the car is drawn at. Every view follows it
   *  (not the raw physics state), so with uneven physics steps per frame
   *  (90/120 Hz displays) the camera and car never drift apart and snap back. */
  update(
    dt: number,
    car: Vehicle,
    stage: Stage,
    roughness: number,
    pose: { p: THREE.Vector3; q: THREE.Quaternion } = car,
  ): void {
    this.t += dt;
    const fwd = this.fw.set(0, 0, 1).applyQuaternion(pose.q);
    const carYaw = Math.atan2(fwd.x, fwd.z);
    const cp = pose.p;
    this.speedF = lerp(this.speedF, smoothstep(6, 42, car.speed), 1 - Math.exp(-dt * 1.5));
    const sf = this.speedF;
    const cam = this.camera;

    if (this.inside) {
      // Bonnet: always looks exactly along the car's heading and pitch.
      const pf = this.tmp.set(0, 0, 1).applyQuaternion(pose.q);
      const pu = this.pu.set(0, 1, 0).applyQuaternion(pose.q);
      if (!this.initialised) {
        this.upS.copy(pu);
        this.vPrev.copy(car.v);
        this.vTime = 0;
        this.accS.set(0, 0, 0);
        this.mountOff.set(0, 0, 0);
        this.mountVel.set(0, 0, 0);
      }

      // Light positional sway from the car's acceleration (direction unaffected).
      // Velocity only changes on physics steps; measure acceleration over the
      // time since it last changed so frames with 0 or 2 steps don't spike it.
      this.vTime += dt;
      if (!car.v.equals(this.vPrev)) {
        const a = this.hr.subVectors(car.v, this.vPrev).divideScalar(Math.max(this.vTime, 1e-3));
        this.vPrev.copy(car.v);
        this.vTime = 0;
        this.accS.lerp(a, 1 - Math.exp(-dt * 8));
      }
      const sw = this.bonnetSway;
      // Car local: +x left, +y up, +z forward. Max 2 cm at full sway.
      const tx = clamp(this.accS.dot(car.right) * 0.011 * sw, -0.02, 0.02);
      const ty = clamp(-this.accS.dot(car.up) * 0.006 * sw, -0.02, 0.02);
      const tz = clamp(-this.accS.dot(car.forward) * 0.009 * sw, -0.02, 0.02);
      const k = 220;
      const c = 30; // close to critically damped: no wobble after a jolt
      this.mountVel.x += ((tx - this.mountOff.x) * k - this.mountVel.x * c) * dt;
      this.mountVel.y += ((ty - this.mountOff.y) * k - this.mountVel.y * c) * dt;
      this.mountVel.z += ((tz - this.mountOff.z) * k - this.mountVel.z * c) * dt;
      this.mountOff.addScaledVector(this.mountVel, dt);
      cam.position.copy(this.hr.copy(BONNET_EYE).add(this.mountOff)).applyQuaternion(pose.q).add(pose.p);

      // Roll: mostly follows the car, keeping the horizon only slightly level.
      const level = this.horizonLevel;
      const blendedUp = this.hr.set(0, 1, 0).multiplyScalar(level).addScaledVector(pu, 1 - level).normalize();
      this.upS.lerp(blendedUp, 1 - Math.exp(-dt * 20)).normalize();
      cam.up.copy(this.upS);
      this.look.copy(cam.position).addScaledVector(pf, 20).addScaledVector(pu, -0.6);
      cam.lookAt(this.look);
      cam.up.set(0, 1, 0);
      this.yaw = carYaw;
      this.height = cp.y;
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
        this.height = cp.y;
      }
      let dy = targetYaw - this.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yaw += dy * (1 - Math.exp(-dt * 4.5));
      this.height = lerp(this.height, cp.y, 1 - Math.exp(-dt * 2.6));

      const rig = RIGS[this.mode as 'far' | 'chase' | 'close'];
      const sy = Math.sin(this.yaw);
      const cy = Math.cos(this.yaw);
      const h = rig.height + rig.heightFast * sf;
      const desired = this.tmp.set(cp.x - sy * rig.dist, this.height + h, cp.z - cy * rig.dist);
      const ground = stage.heightAt(desired.x, desired.z) + 0.8;
      if (desired.y < ground) desired.y = ground;
      // Under a tunnel roof the camera ducks.
      const ceiling = Math.min(stage.ceilingAt?.(desired.x, desired.z) ?? Infinity, stage.ceilingAt?.(cp.x, cp.z) ?? Infinity);
      if (desired.y > ceiling) desired.y = ceiling;
      if (!this.initialised) this.pos.copy(desired);
      // Horizontal follow is tight; vertical is soft so bumps don't shake the view.
      const kx = 1 - Math.exp(-dt * 9);
      const ky = 1 - Math.exp(-dt * 4);
      this.pos.x += (desired.x - this.pos.x) * kx;
      this.pos.z += (desired.z - this.pos.z) * kx;
      this.pos.y += (desired.y - this.pos.y) * ky;
      if (this.pos.y < ground) this.pos.y = ground;
      const over = stage.ceilingAt?.(this.pos.x, this.pos.z) ?? Infinity;
      if (this.pos.y > over) this.pos.y = over;
      cam.position.copy(this.pos);
      // Aim at the road ahead (not the car), further ahead at speed.
      const ahead = rig.ahead + rig.aheadFast * sf;
      this.look.set(cp.x + sy * ahead, this.height + 0.35, cp.z + cy * ahead);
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
    const near = 0.3;
    if (Math.abs(cam.fov - fov) > 0.05 || cam.near !== near) {
      cam.fov = fov;
      cam.near = near;
      cam.updateProjectionMatrix();
    }
  }
}
