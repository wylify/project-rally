// Camera views: three chase distances and a bonnet camera.
//
// The chase views follow the car with no positional lag (so speed and climbs
// cannot drag the camera down or away), rise when the ground would hide the
// road ahead, pitch towards that road while keeping the car in the lower part
// of the screen, and adjust the lens to the shape of the screen.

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
}

const RIGS: Record<'far' | 'chase' | 'close', ChaseRig> = {
  far: { dist: 9.2, height: 3.9, heightFast: 1.3 },
  chase: { dist: 6.4, height: 2.9, heightFast: 1.1 },
  close: { dist: 4.7, height: 2.3, heightFast: 0.8 },
};

/** Framing limits on screen (NDC: -1 bottom edge, 0 centre). */
const TAIL_LOW = -0.86; // the rear bumper never sits lower than this
const CAR_HIGH = -0.15; // nor the middle of the car higher than this
/** The rear bumper relative to the centre of mass (metres). */
const TAIL_BACK = 2.1;
const TAIL_DOWN = 0.3;
/** Where the road ahead should sit, if the car's limits allow it. */
const ROAD_AT = 0.12;
/** Most the camera rises to see over a brow or bank (metres). */
const MAX_LIFT = 4;
/** Screens narrower than this widen the vertical FOV to keep the road's sides. */
const REF_ASPECT = 4 / 3;
const MAX_FOV = 88;

// Camera mount relative to the centre of mass (car local: +x left, +z forward).
const BONNET_EYE = new THREE.Vector3(0, 0.64, 1.2);

export class ChaseCamera {
  camera: THREE.PerspectiveCamera;
  mode: CamMode = 'chase';
  private yaw = 0;
  private height = 0; // followed car height
  private vy = 0; // smoothed climb rate, fed forward so climbs cause no lag
  private rise = 0; // camera height above `height`
  private pitch = 0;
  private speedF = 0; // smoothed speed factor 0..1
  private ahead = new THREE.Vector3();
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
        this.vy = car.v.y;
      }
      let dy = targetYaw - this.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yaw += dy * (1 - Math.exp(-dt * 4.5));
      // Height: soft against bumps, but carried along by the climb rate.
      this.vy = lerp(this.vy, car.v.y, 1 - Math.exp(-dt * 5));
      this.height += this.vy * dt;
      this.height = clamp(lerp(this.height, cp.y, 1 - Math.exp(-dt * 4)), cp.y - 0.6, cp.y + 0.6);

      const rig = RIGS[this.mode as 'far' | 'chase' | 'close'];
      const sy = Math.sin(this.yaw);
      const cy = Math.cos(this.yaw);
      // Tall screens: stand further back so the car does not fill the width.
      const narrow = 1 + 0.35 * clamp(1 - cam.aspect, 0, 0.6);
      const dist = (rig.dist + 0.6 * sf) * narrow;
      const x = cp.x - sy * dist;
      const z = cp.z - cy * dist;
      const base = (rig.height + rig.heightFast * sf) * narrow;

      // Rise if a brow, bank or the slope itself would hide the road ahead.
      let lift = 0;
      const eye = this.height + base;
      for (const d of [10, 20, 24 + 20 * sf]) {
        const t = this.roadAhead(stage, cp, sy, cy, d);
        for (let f = 0.2; f < 0.9; f += 0.11) {
          const g = stage.heightAt(lerp(x, t.x, f), lerp(z, t.z, f)) + 0.35;
          lift = Math.max(lift, (g - lerp(eye, t.y + 0.2, f)) / (1 - f));
        }
      }
      const rise = base + Math.min(lift, MAX_LIFT);
      // Up quickly (the view is about to be blocked), down gently.
      if (!this.initialised) this.rise = rise;
      this.rise = lerp(this.rise, rise, 1 - Math.exp(-dt * (rise > this.rise ? 5 : 1.8)));

      const ground = stage.heightAt(x, z) + 0.8;
      // Under a tunnel roof the camera ducks.
      const ceiling = Math.min(
        stage.ceilingAt?.(x, z) ?? Infinity,
        stage.ceilingAt?.(cp.x, cp.z) ?? Infinity,
      );
      // A raised camera also backs off, so it never looks steeply down on the car.
      const back = dist + 0.6 * Math.max(0, this.rise - base);
      const px = cp.x - sy * back;
      const pz = cp.z - cy * back;
      const floor = Math.max(ground, stage.heightAt(px, pz) + 0.8);
      cam.position.set(px, Math.min(Math.max(this.height + this.rise, floor), ceiling), pz);

      // Pitch: towards the road ahead, within what keeps the car well framed.
      const tanV = Math.tan(THREE.MathUtils.degToRad(this.fov(car, cam.aspect)) / 2);
      const t = this.roadAhead(stage, cp, sy, cy, 14 + 18 * sf);
      const along = Math.max(4, (t.x - px) * sy + (t.z - pz) * cy);
      const toRoad = Math.atan2(t.y + 0.3 - cam.position.y, along);
      const toCar = Math.atan2(cp.y + 0.2 - cam.position.y, back);
      // The tail hangs lower still when the car points uphill.
      const toTail = Math.atan2(cp.y - TAIL_DOWN - TAIL_BACK * fwd.y - cam.position.y, back - TAIL_BACK);
      const want = toRoad - Math.atan(ROAD_AT * tanV);
      // Keeping the whole car on screen (max) wins over the rest.
      const max = toTail - Math.atan(TAIL_LOW * tanV);
      const min = Math.min(max, toCar - Math.atan(CAR_HIGH * tanV));
      const pitch = clamp(want, min, max);
      if (!this.initialised) this.pitch = pitch;
      this.pitch = lerp(this.pitch, pitch, 1 - Math.exp(-dt * 6));
      // Hard limits: jumps and landings must not throw the car off screen.
      this.pitch = clamp(this.pitch, min - 0.05, max);
      const cp2 = Math.cos(this.pitch);
      this.look.set(px + sy * cp2, cam.position.y + Math.sin(this.pitch), pz + cy * cp2);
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

    const fov = this.fov(car, cam.aspect);
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  /** Vertical FOV: wider with speed (it sells velocity), and on narrow screens. */
  private fov(car: Vehicle, aspect: number): number {
    const speed = smoothstep(4, 42, car.speed);
    const base = this.inside ? 68 + speed * 14 : 60 + speed * 16;
    if (aspect >= REF_ASPECT) return base;
    const t = Math.tan(THREE.MathUtils.degToRad(base) / 2) * (REF_ASPECT / aspect);
    return Math.min(MAX_FOV, THREE.MathUtils.radToDeg(Math.atan(t)) * 2);
  }

  /** The road `d` metres on from the car, the way the camera faces. Well away
   *  from any road: the ground straight ahead. */
  private roadAhead(stage: Stage, from: THREE.Vector3, sy: number, cy: number, d: number): THREE.Vector3 {
    const i = stage.nearestIndex(from.x, from.z);
    if (i >= 0 && stage.distanceToRoad(from.x, from.z) < 20) {
      const dir = stage.dxs[i] * sy + stage.dzs[i] * cy >= 0 ? 1 : -1;
      // Indices are 1 m apart.
      const j = Math.round(clamp(i + dir * d, 0, stage.xs.length - 1));
      if (stage.ys[j] !== undefined) return this.ahead.set(stage.xs[j], stage.ys[j], stage.zs[j]);
    }
    const x = from.x + sy * d;
    const z = from.z + cy * d;
    return this.ahead.set(x, stage.heightAt(x, z), z);
  }
}
