// Camera views: three chase distances and a bonnet camera.
//
// The chase views follow the car with no positional lag (so speed and climbs
// cannot drag the camera down or away), rise when the ground would hide the
// road ahead, pitch towards that road while keeping the car in the lower part
// of the screen, and adjust the lens to the shape of the screen.
//
// Going up and down is on critically damped springs, so it starts and ends
// without a jolt. Under gates, decks, tunnels and tree canopies the camera
// starts down ahead of time, stays down a moment (so it doesn't bob between
// close ones) and comes back up more gently than it went.

import * as THREE from 'three';
import type { Vehicle } from './vehicle';
import type { Obstacle, SplitMark, Track as Stage } from './stage';
import { clamp, lerp, smoothstep } from './noise';
import { TUNNEL_VAULT } from './features';
import type { Fabric, Link } from './fabric';
import { FOOT_CLEAR, HALL_ROOF, SHED_ROOF, TORII_BEAM, type YardPlan } from './yards';
import { canopyAt, hasCanopy } from './canopy';

export type CamMode = 'far' | 'chase' | 'close' | 'bonnet';
export const CAM_MODES: CamMode[] = ['chase', 'far', 'close', 'bonnet'];
export const CAM_LABEL: Record<CamMode, string> = {
  far: 'FAR',
  chase: 'CHASE',
  close: 'CLOSE',
  bonnet: 'HOOD',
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
/** Clearance kept under a tunnel roof (metres). */
const ROOF_GAP = 0.95;
/** Clearance kept under a gate, a beam or a deck over the road (metres). */
const BEAM_GAP = 0.35;
/** The same on an industrial site, whose ramps are short: just enough to see over their tops. */
const SITE_LIFT = 1.2;
/** Before something over the road it does not climb first, from this long before (s, and m)... */
const CALM_TIME = 2.8;
const CALM_MIN = 14;
/** Spring rates (1/s) of the camera's height: over a brow, up (there and on sites: gently) and down... */
const LIFT_UP = 8;
const LIFT_SOFT = 3.5;
const LIFT_DOWN = 2.8;
/** ...ducking under something and coming back up... */
const DUCK_DOWN = 6;
const DUCK_UP = 2.4;
/** ...and into and out of the rules for tunnels and walled gates. */
const WALL_RATE = 4;
/** Round a bend indoors it goes at most this many times its distance along the road. */
const MOST_ROUND = 1.35;
/** How long it stays down (or between walls) after the reason has gone (s). */
const HOLD = 0.8;
/** On the works: the room it wants beside it and round the way to the car before it leaves its place
 *  behind the car for the line of the way (m), and how fast it goes there and back (1/s). */
const PLACE_GAP = 1;
/** With the car this near a wall (m) it starts to follow the way, and does in full. */
const HUG_FROM = 2.8;
const HUG_FULL = 1.7;
const PLACE_OUT = 6;
const PLACE_BACK = 2.6;
/** How far ahead it starts down: this many seconds of road, plus a bit (m). */
const LEAD_TIME = 1.5;
const LEAD_MIN = 16;
/** Under a tree canopy: down by this much (m) and closer by this share. */
const CANOPY_DROP = 1.0;
const CANOPY_CLOSER = 0.14;
/** Buildings between the car and the camera (era 2's narrow streets): it comes in
 *  ahead of them, WALL_SOFT (m) clear, and never nearer than WALL_HARD. */
const WALL_SOFT = 1.1;
const WALL_HARD = 0.35;
/** From the solid sides of a road that has them (expressway.ts). */
const WALL_GAP = 0.4;
const TUCK_IN = 9;
const TUCK_OUT = 2.6;
/** Pulled right in, it stands this much higher (m), so the car stays in view. */
const TUCK_RISE = 1.3;
/** A lamp post or pole between it and a slow car: it swings aside, by at most this much (m). */
const ASIDE_MAX = 3.2;
const ASIDE_RATE = 4;
/** Beyond a portal the roof limit rises this much per metre, for this far. */
const ROOF_SLOPE = 0.45;
const ROOF_RAMP = 30;

/** A value on a critically damped spring: no jumps, no overshoot. */
class Spring {
  x = 0;
  private v = 0;
  snap(x: number): void {
    this.x = x;
    this.v = 0;
  }
  /** Towards `goal`, at `up` rising and `down` falling (1/s). */
  to(goal: number, dt: number, up: number, down = up): number {
    const w = goal > this.x ? up : down;
    const y = this.x - goal;
    const k = (this.v + w * y) * dt;
    const e = Math.exp(-w * dt);
    this.v = (this.v - w * k) * e;
    this.x = goal + (y + k) * e;
    return this.x;
  }
}

/** A target that rises at once and falls only after HOLD seconds without it. */
class Held {
  x = 0;
  private t = 0;
  snap(x: number): void {
    this.x = x;
    this.t = HOLD;
  }
  to(v: number, dt: number): number {
    if (v >= this.x - 0.05) {
      this.x = v;
      this.t = HOLD;
    } else if ((this.t -= dt) <= 0) this.x = v;
    return this.x;
  }
}

/** How far along the way (0..1) from (x0, z0) to (x1, z1) a building's footprint, grown by `margin`, starts. */
function boxEnters(b: NonNullable<Obstacle['box']>, x0: number, z0: number, x1: number, z1: number, margin: number): number {
  const ax = x0 - b.cx;
  const az = z0 - b.cz;
  const dx = x1 - x0;
  const dz = z1 - z0;
  const u0 = ax * b.ux + az * b.uz;
  const v0 = -ax * b.uz + az * b.ux;
  const du = dx * b.ux + dz * b.uz;
  const dv = -dx * b.uz + dz * b.ux;
  // (A car right beside a wall is inside the margin already: less of it then.)
  const m = Math.min(margin, Math.max(Math.abs(u0) - b.hw, Math.abs(v0) - b.hd, 0) * 0.8);
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 2; k++) {
    const p = k ? v0 : u0;
    const d = k ? dv : du;
    const h = (k ? b.hd : b.hw) + m;
    if (Math.abs(d) < 1e-6) {
      if (Math.abs(p) >= h) return 1;
      continue;
    }
    const t0 = (-h - p) / d;
    const t1 = (h - p) / d;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
  }
  return lo < hi ? lo : 1;
}

/** How far along the way (0..1) from the car to a camera at (x, z), `y` high, something solid is in the view of the car. */
function sight(list: readonly Obstacle[], cp: THREE.Vector3, x: number, z: number, y: number, margin: number): number {
  const eye = cp.y + 0.5;
  let t = 1;
  for (const o of list) {
    if ((o.y0 ?? -Infinity) > y + 0.3) continue;
    const e = boxEnters(o.box ?? { cx: o.x, cz: o.z, ux: 1, uz: 0, hw: o.r, hd: o.r }, cp.x, cp.z, x, z, margin);
    // (The view rises from the car to the camera: it is lowest where it gets there.)
    if (e < t && (o.y1 ?? Infinity) > lerp(eye, y, e)) t = e;
  }
  return t;
}

/** The smaller of the two, rounded off where they cross. */
function softMin(a: number, b: number, k = 0.3): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Something over the road the camera passes under: samples [a, b], its underside
 *  `h` over the road, and whether it has walls or posts beside the road. */
interface Overhead {
  a: number;
  b: number;
  h: number;
  walled: boolean;
}

/** What of a road says where its gates, roofs and footbridges are. */
interface OverheadRoad {
  yards?: YardPlan | null;
  /** A stage's fabric, or an endless road's by stretch. */
  fabric?: Fabric | null;
  fabrics?: Map<number, Fabric>;
  startIndex?: number;
  finishIndex?: number;
  checkpoints?: number[];
  splitMarks?: SplitMark[];
  city?: { kit: { signs: { i: number; y0: number; over: boolean }[] } | null } | null;
  express?: { roofs?: readonly Overhead[] } | null;
}

/** The fabric's connectors over the road, by fabric (the footbridges come from the yards). */
const linkCache = new WeakMap<Fabric, Overhead[]>();
function linkOverheads(f: Fabric, stage: Stage): Overhead[] {
  let out = linkCache.get(f);
  if (out) return out;
  out = [];
  for (const l of f.links as Link[]) {
    if (l.over === undefined || l.kind === 'wires' || l.kind === 'overpass') continue;
    const i = stage.nearestIndex((l.a.x + l.b.x) / 2, (l.a.z + l.b.z) / 2);
    if (i < 0) continue;
    // An arcade covers the road for its width; the rest are one beam across.
    const w = l.kind === 'arcade' ? 4 : 1;
    out.push({ a: i - w, b: i + w, h: l.over - stage.ys[i] - (l.kind === 'arcade' ? 0.35 : 0.1), walled: l.kind === 'arcade' });
  }
  linkCache.set(f, out);
  return out;
}

/** Everything over the road within samples [lo, hi] (and the ramps either side of it). */
function overheadsNear(stage: Stage, lo: number, hi: number, out: Overhead[]): Overhead[] {
  out.length = 0;
  const road = stage as unknown as OverheadRoad;
  const add = (o: Overhead) => {
    if (o.b >= lo - ROOF_RAMP && o.a <= hi + ROOF_RAMP) out.push(o);
  };
  const y = road.yards;
  if (y) {
    for (const t of y.torii) add({ a: t.a, b: t.b, h: TORII_BEAM - 1.5, walled: true });
    for (const t of y.sheds) add({ a: t.a, b: t.b, h: SHED_ROOF - 0.5, walled: true });
    for (const t of y.halls) add({ a: t.a, b: t.b, h: HALL_ROOF - 0.6, walled: true });
    for (const f of y.footbridges) add({ a: f.i - 2, b: f.i + 2, h: FOOT_CLEAR, walled: false });
  }
  if (road.fabric) for (const o of linkOverheads(road.fabric, stage)) add(o);
  if (road.fabrics) for (const f of road.fabrics.values()) for (const o of linkOverheads(f, stage)) add(o);
  // A megacity's signs hung over the road (cityKit.ts).
  for (const s of road.city?.kit?.signs ?? []) if (s.over && s.y0 - stage.ys[s.i] < 7) add({ a: s.i, b: s.i, h: s.y0 - stage.ys[s.i] - 0.1, walled: false });
  // An expressway's roofs and boards (highway.ts).
  for (const o of road.express?.roofs ?? []) add(o);
  // Industrial sites: halls, door lintels, bridges and decks over the road (sites.ts).
  for (const s of stage.sites ?? []) if (s.b >= lo - ROOF_RAMP && s.a <= hi + ROOF_RAMP) for (const o of s.roofs) add(o);
  // The start, split and finish gantries (stageMesh.ts).
  const gantry = (i: number | undefined) => {
    if (i !== undefined && Number.isFinite(i)) add({ a: i, b: i, h: 4.4, walled: false });
  };
  gantry(road.startIndex);
  gantry(road.finishIndex);
  for (const [k, i] of (road.checkpoints ?? []).entries()) if (road.splitMarks?.[k] !== 'boards') gantry(i);
  return out;
}

// Camera mount relative to the centre of mass (car local: +x left, +z forward).
const BONNET_EYE = new THREE.Vector3(0, 0.64, 1.2);
/** Nearest thing drawn (m). The bonnet eye sits so close over the car that
 *  the chase views' distance would slice the scoop or a popped bonnet open on
 *  a wide lens. */
const NEAR = 0.3;
const BONNET_NEAR = 0.12;

/** Who the camera is set up for: a rally car, or the taller trail buggy
 *  (a little higher and further back, and a bonnet eye that clears the spare). */
export type CamPreset = 'rally' | 'trail';
const PRESETS: Record<CamPreset, { dist: number; height: number; eye: THREE.Vector3 }> = {
  rally: { dist: 1, height: 1, eye: BONNET_EYE },
  trail: { dist: 1.14, height: 1.22, eye: new THREE.Vector3(0, 1.0, 0.8) },
};

export class ChaseCamera {
  camera: THREE.PerspectiveCamera;
  mode: CamMode = 'chase';
  private yaw = 0;
  private preset = PRESETS.rally;
  private height = 0; // followed car height
  private vy = 0; // smoothed climb rate, fed forward so climbs cause no lag
  private rise = 0; // camera height above `height`
  private liftS = new Spring(); // the height over brows and banks
  private duckS = new Spring(); // 0..1: kept under `roomS` (gates and roofs)
  private duckH = new Held();
  private roomS = new Spring(); // the most the camera may rise there
  private canopyS = new Spring(); // 0..1: under a canopy (lower and closer)
  private canopyH = new Held();
  private pitch = 0;
  private speedF = 0; // smoothed speed factor 0..1
  private ahead = new THREE.Vector3();
  /** The car's place along the road (fractional sample index), -1 off it. */
  private roadS = -1;
  /** Which way along the road the camera faces (+1 / -1). */
  private roadDir = 1;
  /** 0..1: how much the tunnel rules apply (eased in and out at the portals). */
  private tunnelS = new Spring();
  private tunnelH = new Held();
  /** Gates, roofs and footbridges near the camera this frame. */
  private over: Overhead[] = [];
  /** 0..1: how much the camera keeps between posts and walls (eased like the tunnel rules). */
  private gateS = new Spring();
  private gateH = new Held();
  /** 0..1: how far from its place behind the car to the line of the way it has to go on the works. */
  private placeS = new Spring();
  private placeH = new Held();
  /** 0..1: how far a building behind the car pulls the camera in. */
  private tuckS = new Spring();
  private near: Obstacle[] = [];
  private near2: Obstacle[] = [];
  /** How far it stands aside of a post in the way (m, to its right). */
  private asideS = new Spring();
  private asideLo = new Float64Array(8);
  private asideHi = new Float64Array(8);
  private look = new THREE.Vector3();
  private upS = new THREE.Vector3(0, 1, 0);
  private tmp = new THREE.Vector3();
  private pu = new THREE.Vector3();
  private kept = { x: 0, z: 0 };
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
  /** Look-around request from the player, -1..1 (x: right, y: up). */
  lookIn = { x: 0, y: 0 };
  /** Camera stick in orbit mode, -1..1: how fast the camera moves round. */
  orbitIn = { x: 0, y: 0 };
  /** Player's camera speed setting. */
  lookSpeed = 1;
  private orbitYaw = 0;
  private orbitPitch = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  /** Bonnet camera sway amount (0 = rigid, 1 = strong). Position only. */
  bonnetSway = 0.25;
  /** How much the bonnet camera keeps the horizon level (0 = follows car roll). */
  horizonLevel = 0.15;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, NEAR, 1200);
  }

  cycle(): CamMode {
    this.mode = CAM_MODES[(CAM_MODES.indexOf(this.mode) + 1) % CAM_MODES.length];
    this.initialised = false;
    return this.mode;
  }

  setPreset(p: CamPreset): void {
    this.preset = PRESETS[p];
    this.initialised = false;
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
      cam.position.copy(this.hr.copy(this.preset.eye).add(this.mountOff)).applyQuaternion(pose.q).add(pose.p);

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
      const sCar = this.trackRoad(stage, cp, sy, cy);
      const dir = this.roadDir;
      const snap = !this.initialised;
      // Tall screens: stand further back so the car does not fill the width.
      const narrow = 1 + 0.35 * clamp(1 - cam.aspect, 0, 0.6);
      const far = (rig.dist + 0.6 * sf) * narrow * this.preset.dist;
      const base = (rig.height + rig.heightFast * sf) * narrow * this.preset.height;

      // A tree canopy from the camera to a little way ahead: lower and closer.
      const lead = Math.max(car.speed * LEAD_TIME + 4, LEAD_MIN);
      const canopy = this.canopyH;
      const under = sCar >= 0 && hasCanopy(stage) ? this.canopyAhead(stage, sCar, far, lead) : 0;
      if (snap) canopy.snap(under);
      canopy.to(under, dt);
      if (snap) this.canopyS.snap(canopy.x);
      const leaves = this.canopyS.to(canopy.x, dt, DUCK_DOWN * 0.7, DUCK_UP * 0.7);
      const dist = far * (1 - CANOPY_CLOSER * leaves);
      const x = cp.x - sy * dist;
      const z = cp.z - cy * dist;

      // Tunnel near (from just behind the camera to a little ahead of the car):
      // ease the tunnel rules in, so nothing switches from one frame to the next.
      const tunnelNear = sCar >= 0 && this.tunnelBetween(stage, sCar - dir * (dist + 6), sCar + dir * 30) ? 1 : 0;
      if (snap) this.tunnelH.snap(tunnelNear);
      this.tunnelH.to(tunnelNear, dt);
      if (snap) this.tunnelS.snap(this.tunnelH.x);
      const k = clamp(this.tunnelS.to(this.tunnelH.x, dt, WALL_RATE), 0, 1);

      // Gates, sheds, halls and footbridges: what is over the road from a
      // little behind the camera to well ahead of the car.
      const calm = car.speed * CALM_TIME + CALM_MIN;
      if (sCar >= 0) overheadsNear(stage, Math.min(sCar - dir * (dist + 8), sCar + dir * calm), Math.max(sCar - dir * (dist + 8), sCar + dir * calm), this.over);
      else this.over.length = 0;
      const walledNear = this.over.some((o) => o.walled && this.between(o, sCar - dir * (dist + 4), sCar + dir * 12)) ? 1 : 0;
      if (snap) this.gateH.snap(walledNear);
      this.gateH.to(walledNear, dt);
      if (snap) this.gateS.snap(this.gateH.x);
      const gateK = clamp(this.gateS.to(this.gateH.x, dt, WALL_RATE), 0, 1);

      // Rise if a brow, bank or the slope itself would hide the road ahead.
      // (Not in tunnels: the walls hide the road and the roof is the limit.)
      let lift = 0;
      if (k < 0.999) {
        const eye = this.height + base;
        for (const d of [10, 20, 24 + 20 * sf]) {
          const t = this.roadAhead(stage, cp, sy, cy, d);
          for (let f = 0.2; f < 0.9; f += 0.11) {
            const g = stage.heightAt(lerp(x, t.x, f), lerp(z, t.z, f)) + 0.35;
            lift = Math.max(lift, (g - lerp(eye, t.y + 0.2, f)) / (1 - f));
          }
        }
      }
      // (Nor just before a gate or a roof it has to go under, only to come down again.)
      const site = sCar >= 0 && (stage.sites ?? []).some((s) => sCar > s.a - 20 && sCar < s.b + 20);
      const most = Math.min(site ? SITE_LIFT : MAX_LIFT, sCar >= 0 ? this.headroom(sCar, dist, calm, base) : MAX_LIFT);
      const wantRise = base + Math.min(lift, most) * (1 - k);
      if (snap) this.liftS.snap(wantRise);
      const lifted = this.liftS.to(wantRise, dt, most < MAX_LIFT ? LIFT_SOFT : LIFT_UP, LIFT_DOWN);

      // Under a canopy it rides lower (and closer, above).
      const open = lifted - CANOPY_DROP * this.preset.height * leaves;

      // Come down ahead of time for whatever the car is about to go under, so
      // the camera settles below it gently instead of being pushed down by it.
      // It is kept under the structure's height (never taken further down).
      const duck = sCar >= 0 ? this.duckFor(stage, sCar, dist + 0.6 * Math.max(0, this.rise - base), lead, open) : null;
      if (snap) this.duckH.snap(duck?.w ?? 0);
      this.duckH.to(duck?.w ?? 0, dt);
      if (snap) {
        this.duckS.snap(this.duckH.x);
        this.roomS.snap(duck?.room ?? wantRise);
      }
      // (From nothing, the room starts where it is needed: it has no effect yet.)
      if (duck && this.duckS.x < 0.02) this.roomS.snap(duck.room);
      else if (duck) this.roomS.to(duck.room, dt, DUCK_DOWN);
      const ducked = clamp(this.duckS.to(this.duckH.x, dt, DUCK_DOWN, DUCK_UP), 0, 1);
      this.rise = Math.max(open - ducked * Math.max(0, open - this.roomS.x), 0.5);

      // A raised camera also backs off, so it never looks steeply down on the car.
      const back = dist + 0.6 * Math.max(0, this.rise - base);
      let px = cp.x - sy * back;
      let pz = cp.z - cy * back;
      let sCam = -1;
      let floor = stage.heightAt(px, pz) + 0.8;
      let roof = Infinity;
      if (sCar >= 0) {
        // In a tunnel the camera follows the road behind the car (keeping the
        // car's offset from the centre line), not a straight line that would
        // cut through the walls on a bend.
        sCam = this.clampS(stage, sCar - dir * back);
        let w = Math.max(k, gateK);
        const works = site && !!stage.walls?.sites;
        if (w > 0.0005) {
          const n0 = Math.floor(sCar);
          const n1 = Math.min(n0 + 1, stage.xs.length - 1);
          const at = this.roadPoint(stage, sCar, this.hr);
          let off = (cp.x - at.x) * lerp(stage.dzs[n0], stage.dzs[n1], sCar - n0) - (cp.z - at.z) * lerp(stage.dxs[n0], stage.dxs[n1], sCar - n0);
          // Round a bend the way along the road is longer than the way across: further along it, to stay as far off.
          for (let q = 0; q < 2; q++) sCam = this.clampS(stage, sCar - dir * Math.min(back * MOST_ROUND, (Math.abs(sCar - sCam) * back) / Math.max(1, this.offRoad(stage, sCam, off, cp))));
          const r = this.roadPoint(stage, sCam, this.hr);
          // Between posts and walls it stays over the road, even if the car is wide.
          const i = Math.floor(sCam);
          const j = Math.min(i + 1, stage.xs.length - 1);
          const f = sCam - i;
          const lim = Math.max(0, lerp(stage.halfAt(i), stage.halfAt(j), f) - 0.4);
          // (On the works only with the car close to a wall: else what stands there says how far it may go.)
          let hug = 1;
          if (works) {
            // (Also by what it is about to pass: a door, a column.)
            const c = stage.walls!.seen(n0, cp.x, cp.z);
            const [q, at] = [c.q, c.i];
            const [l, r] = stage.walls!.view ?? [stage.walls!.left, stage.walls!.right];
            let room = Infinity;
            for (let d = -4; d <= 6 + car.speed * 0.45; d += 2) {
              const i = clamp(at + dir * d, 0, l.length - 1);
              room = Math.min(room, r[i] - q, l[i] + q);
            }
            hug = smoothstep(HUG_FROM, HUG_FULL, room);
          }
          off = lerp(off, clamp(off, -lim, lim), gateK * (works && !snap ? clamp(this.placeS.x, 0, 1) : hug));
          const [rx, rz] = [r.x + lerp(stage.dzs[i], stage.dzs[j], f) * off, r.z - lerp(stage.dxs[i], stage.dxs[j], f) * off];
          floor = lerp(floor, r.y + 0.8, w);
          if (works) {
            const goal = Math.max(hug, hug < 1 ? this.placeFor(stage, cp, px, pz, rx, rz, sCam, this.height + this.rise) : 0);
            if (snap) this.placeH.snap(goal);
            this.placeH.to(goal, dt);
            if (snap) this.placeS.snap(this.placeH.x);
            w = Math.max(k, gateK * clamp(this.placeS.to(this.placeH.x, dt, PLACE_OUT, PLACE_BACK), 0, 1));
          }
          px = lerp(px, rx, w);
          pz = lerp(pz, rz, w);
        }
        roof = this.roofOver(stage, sCam, sCar, cp.y + 0.45);
      }
      // A road with solid sides keeps the camera between them.
      if (stage.walls && sCam >= 0) {
        const at = this.kept;
        at.x = px;
        at.z = pz;
        stage.walls.keep(at, Math.round(sCam), WALL_GAP);
        px = at.x;
        pz = at.z;
      }
      // Never inside a building: in towards the car instead, and a little up.
      let tucked = 0;
      if (stage.biome.family) {
        const top = this.height + this.rise;
        // (At speed the posts are beside the road and gone at once: no swinging then.)
        const slow = 1 - smoothstep(6, 11, car.speed);
        const aside = slow > 0 ? slow * this.asideFor(stage, cp, px, pz) : 0;
        if (snap) this.asideS.snap(aside);
        const s = this.asideS.to(aside, dt, ASIDE_RATE);
        if (Math.abs(s) > 0.001) {
          const ex = px - cp.x;
          const ez = pz - cp.z;
          const l = Math.hypot(ex, ez) || 1;
          px += (ez / l) * s;
          pz -= (ex / l) * s;
        }
        const soft = 1 - this.clearWay(stage, cp, px, pz, top, WALL_SOFT);
        const hard = 1 - this.clearWay(stage, cp, px, pz, top, WALL_HARD);
        if (snap) this.tuckS.snap(soft);
        tucked = clamp(this.tuckS.to(soft, dt, TUCK_IN, TUCK_OUT), 0, 1);
        if (hard > tucked) this.tuckS.snap((tucked = hard));
        if (tucked > 0.001) {
          px = lerp(px, cp.x, tucked);
          pz = lerp(pz, cp.z, tucked);
        }
      }
      // (The roof limit is the backstop: the camera is already down by now.)
      const y = Math.max(this.height + this.rise + TUCK_RISE * tucked, floor);
      cam.position.set(px, Number.isFinite(roof) ? softMin(y, Math.max(roof, this.height + 0.5)) : y, pz);

      // Facing: along the chase direction, from wherever the camera stands.
      let lx = cp.x + sy * 6 - px;
      let lz = cp.z + cy * 6 - pz;
      const ll = Math.hypot(lx, lz) || 1;
      lx /= ll;
      lz /= ll;
      const carAlong = Math.max(TAIL_BACK + 1, (cp.x - px) * lx + (cp.z - pz) * lz);

      // Pitch: towards the road ahead, within what keeps the car well framed.
      const tanV = Math.tan(THREE.MathUtils.degToRad(this.fov(car, cam.aspect)) / 2);
      const t = this.roadAhead(stage, cp, sy, cy, 14 + 18 * sf);
      const along = Math.max(4, (t.x - px) * lx + (t.z - pz) * lz);
      const toRoad = Math.atan2(t.y + 0.3 - cam.position.y, along);
      const toCar = Math.atan2(cp.y + 0.2 - cam.position.y, carAlong);
      // The tail hangs lower still when the car points uphill.
      const toTail = Math.atan2(cp.y - TAIL_DOWN - TAIL_BACK * fwd.y - cam.position.y, carAlong - TAIL_BACK);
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
      this.look.set(px + lx * cp2, cam.position.y + Math.sin(this.pitch), pz + lz * cp2);
      cam.lookAt(this.look);
    }
    this.initialised = true;
    this.applyLook(dt, cp, stage);

    // Shake from impacts and rough surfaces.
    this.shake = Math.max(this.shake * Math.exp(-dt * 5), clamp(car.impact / 12, 0, 1));
    const rough = roughness * smoothstep(5, 30, car.speed) * (this.inside ? 0.2 : 0.12) + this.shake;
    if (rough > 0.001) {
      cam.rotateX(Math.sin(this.t * 37) * 0.006 * rough);
      cam.rotateZ(Math.sin(this.t * 29 + 1) * 0.005 * rough);
    }

    const fov = this.fov(car, cam.aspect);
    const near = this.inside ? BONNET_NEAR : NEAR;
    if (Math.abs(cam.fov - fov) > 0.05 || cam.near !== near) {
      cam.fov = fov;
      cam.near = near;
      cam.updateProjectionMatrix();
    }
  }

  /** How far aside the camera at (x, z) has to go so that no post stands before the car (m, 0 when none does). */
  private asideFor(stage: Stage, cp: THREE.Vector3, x: number, z: number): number {
    const D = Math.hypot(x - cp.x, z - cp.z);
    if (D < 2) return 0;
    const ux = (x - cp.x) / D;
    const uz = (z - cp.z) / D;
    const lo = this.asideLo;
    const hi = this.asideHi;
    let n = 0;
    for (const o of stage.obstaclesNear(cp.x + ux * D * 0.6, cp.z + uz * D * 0.6, this.near)) {
      // Thin and taller than the car: lamp posts, poles, gate posts.
      if (n >= lo.length || o.box || o.kind !== 'wall' || o.r > 0.45 || (o.y1 === undefined ? (o.h ?? 0) < 2 : o.y1 < cp.y + 1.3)) continue;
      const a = (o.x - cp.x) * ux + (o.z - cp.z) * uz;
      if (a < 1.2 || a > D + 0.6) continue;
      const d = (o.x - cp.x) * uz - (o.z - cp.z) * ux;
      const gap = o.r + 0.3 + Math.max(0, 1 - a / D) + 0.5 * smoothstep(0.6, 0.9, a / D);
      // (It turns about the car: a post near the car takes a longer swing.)
      lo[n] = ((d - gap) * D) / a;
      hi[n++] = ((d + gap) * D) / a;
    }
    let best = 0;
    let cost = Infinity;
    const now = this.asideS.x;
    for (let k = -1; k < 2 * n; k++) {
      const s = k < 0 ? 0 : k % 2 ? hi[k >> 1] : lo[k >> 1];
      if (Math.abs(s) > ASIDE_MAX) continue;
      let ok = true;
      for (let j = 0; ok && j < n; j++) ok = s <= lo[j] + 1e-6 || s >= hi[j] - 1e-6;
      // (Staying on the side it is on already, unless the other one is much nearer.)
      const c = Math.abs(s) + 0.8 * Math.abs(s - now);
      if (ok && c < cost) {
        cost = c;
        best = s;
      }
    }
    return best;
  }

  /** How much of the way from the car to (x, z) at height y is clear of buildings (0..1). */
  private clearWay(stage: Stage, cp: THREE.Vector3, x: number, z: number, y: number, margin: number): number {
    let t = 1;
    for (let k = 0; k < 2; k++)
      for (const o of k ? stage.obstaclesNear(x, z, this.near) : stage.obstaclesNear(cp.x, cp.z, this.near)) {
        if (!o.box || o.kind !== 'house') continue;
        if (o.y1 !== undefined ? o.y1 < y - 0.3 : o.h !== undefined && o.h < 2) continue;
        // (One that stands on the ground over a basement is not in the way down there.)
        if (o.y0 !== undefined && o.y0 > cp.y + 1.2) continue;
        t = Math.min(t, boxEnters(o.box, cp.x, cp.z, x, z, margin));
      }
    return t;
  }

  /** How far (0..1) it has to go from its place behind the car (x, z) toward its spot on the line of the
   *  way (rx, rz) to be clear of the walls: as little as does. */
  private placeFor(stage: Stage, cp: THREE.Vector3, x: number, z: number, rx: number, rz: number, sCam: number, y: number): number {
    const back = Math.hypot(x - cp.x, z - cp.z);
    // What stands near the car, the camera and the way between them.
    const near = this.near2;
    near.length = 0;
    for (const t of [0, 0.5, 1]) for (const o of stage.obstaclesNear(lerp(cp.x, x, t), lerp(cp.z, z, t), this.near)) if (!o.soft && !o.knock && !near.includes(o)) near.push(o);
    let best = 0;
    let least = Infinity;
    for (let n = 0; n <= 8; n++) {
      const [px, pz] = [lerp(x, rx, n / 8), lerp(z, rz, n / 8)];
      const w = stage.walls!.seen(Math.round(sCam), px, pz);
      const over = Math.max(0, w.q - w.right + PLACE_GAP, -w.q - w.left + PLACE_GAP);
      const bad = over + (1 - sight(near, cp, px, pz, y, PLACE_GAP)) * back;
      if (bad < least - 0.15) [least, best] = [bad, n / 8];
      if (bad < 0.01) break;
    }
    return best;
  }

  /** Puts an orbited camera back behind the car, the short way round. */
  recentre(): void {
    this.lookYaw -= this.orbitYaw;
    this.lookYaw = Math.atan2(Math.sin(this.lookYaw), Math.cos(this.lookYaw));
    this.lookPitch -= this.orbitPitch;
    this.orbitYaw = this.orbitPitch = 0;
  }

  /** Moves the view by the player's look-around input: the chase views orbit
   *  the car (full stick looks behind; up looks up from lower down, down looks
   *  down from higher up), the bonnet view turns the head. */
  private applyLook(dt: number, cp: THREE.Vector3, stage: Stage): void {
    const side = this.inside ? 1.75 : Math.PI;
    const up = this.inside ? 0.5 : 0.28; // most it tilts upwards
    const down = this.inside ? 0.5 : 0.75; // and downwards
    this.orbitYaw -= this.orbitIn.x * 2.4 * this.lookSpeed * dt;
    this.orbitPitch = clamp(this.orbitPitch + this.orbitIn.y * 0.9 * this.lookSpeed * dt, -down, up);
    const wantYaw = this.orbitYaw - this.lookIn.x * side;
    const wantPitch = clamp(this.orbitPitch + this.lookIn.y * (this.lookIn.y > 0 ? up : down), -down, up);
    const k = 1 - Math.exp(-dt * 9 * this.lookSpeed);
    this.lookYaw = lerp(this.lookYaw, wantYaw, k);
    this.lookPitch = lerp(this.lookPitch, wantPitch, k);
    if (Math.abs(this.lookYaw) < 1e-4 && Math.abs(this.lookPitch) < 1e-4) return;
    const cam = this.camera;
    const axis = this.hr.set(0, 1, 0);
    if (this.inside) {
      cam.rotateOnWorldAxis(axis, this.lookYaw);
      cam.rotateX(this.lookPitch);
      return;
    }
    const off = this.tmp.subVectors(cam.position, cp).applyAxisAngle(axis, this.lookYaw);
    cam.rotateOnWorldAxis(axis, this.lookYaw);
    // Swing over or under the car, about the camera's own sideways axis.
    const right = this.pu.set(1, 0, 0).applyQuaternion(cam.quaternion).setY(0).normalize();
    off.applyAxisAngle(right, this.lookPitch);
    cam.rotateOnWorldAxis(right, this.lookPitch);
    cam.position.copy(cp).add(off);
    if (stage.walls && this.roadS >= 0) stage.walls.keep(cam.position, Math.round(this.roadS), WALL_GAP);
    const floor = stage.heightAt(cam.position.x, cam.position.z) + 0.8;
    const roof = (stage.ceilingAt?.(cam.position.x, cam.position.z) ?? Infinity) - 0.5;
    let top = roof;
    // Swung round under a gate or a deck, it stays below that too.
    if (this.over.length) {
      const i = stage.nearestIndex(cam.position.x, cam.position.z);
      if (i >= 0 && stage.distanceToRoad(cam.position.x, cam.position.z) < stage.halfAt(i) + 1.5)
        for (const o of this.over) if (i >= o.a - 1 && i <= o.b + 1) top = Math.min(top, stage.ys[i] + o.h - BEAM_GAP);
    }
    cam.position.y = Math.min(Math.max(cam.position.y, floor), Math.max(top, floor));
  }

  /** What is over the road for a camera `back` m behind the car that would
   *  rise `want`: how much it applies (w, 0..1: in full well before the car
   *  gets there, until the camera is out from under it) and the most the camera
   *  may rise under it. Null with nothing near that is lower than `want`. */
  private duckFor(stage: Stage, sCar: number, back: number, lead: number, want: number): { w: number; room: number } | null {
    const dir = this.roadDir;
    const roadCar = this.roadPoint(stage, sCar, this.hr).y;
    const above = this.height - roadCar; // followed height over the road under the car
    let w = 0;
    let low = Infinity;
    let most = 0;
    const under = (a: number, b: number, h: number) => {
      const ahead = ((dir > 0 ? a : b) - sCar) * dir;
      const past = (sCar - (dir > 0 ? b : a)) * dir - back; // the camera beyond it
      if (ahead >= lead || past >= 4) return;
      const at = this.clampS(stage, clamp(sCar - dir * back, a, b));
      const yAt = this.roadPoint(stage, at, this.hr).y;
      // The car stands this much higher when the camera is under it (a slope).
      const climb = this.roadPoint(stage, this.clampS(stage, at + dir * back), this.hr).y - yAt;
      // (Up a works' ramp out of a tunnel, the view of the car itself passes lower under its mouth.)
      const dip = stage.sites?.length ? clamp(climb * 0.4, 0, 0.4) : 0;
      const room = Math.max(h - BEAM_GAP - 0.2 - climb - dip - above, 0.5);
      const near = smoothstep(lead, lead * 0.35, ahead) * smoothstep(4, 0, past);
      const need = (want - room) * near;
      if (need <= most) return;
      most = need;
      w = near;
      low = room;
    };
    for (const o of this.over) under(o.a, o.b, o.h);
    for (const t of stage.tunnels ?? []) under(t.a - 2, t.b + 2, TUNNEL_VAULT - ROOF_GAP + BEAM_GAP);
    return w > 0 ? { w, room: low } : null;
  }

  /** How far the car is from the spot `off` beside the road's middle at `s`. */
  private offRoad(stage: Stage, s: number, off: number, cp: THREE.Vector3): number {
    const r = this.roadPoint(stage, s, this.hr);
    const i = Math.floor(s);
    const j = Math.min(i + 1, stage.xs.length - 1);
    return Math.hypot(r.x + lerp(stage.dzs[i], stage.dzs[j], s - i) * off - cp.x, r.z - lerp(stage.dxs[i], stage.dxs[j], s - i) * off - cp.z);
  }

  /** How far above `base` the camera may climb for the view, with what it goes under next (tunnels have their own rule). */
  private headroom(sCar: number, back: number, calm: number, base: number): number {
    const dir = this.roadDir;
    let most = MAX_LIFT;
    for (const o of this.over) {
      const ahead = ((dir > 0 ? o.a : o.b) - sCar) * dir;
      const past = (sCar - (dir > 0 ? o.b : o.a)) * dir - back;
      const near = smoothstep(calm, calm * 0.75, ahead) * smoothstep(8, 2, past);
      if (near > 0) most = Math.min(most, lerp(MAX_LIFT, clamp(o.h - BEAM_GAP - 0.4 - base, 0, MAX_LIFT), near));
    }
    return most;
  }

  /** The canopy (0..1) over the stretch from the camera to `lead` m ahead. */
  private canopyAhead(stage: Stage, sCar: number, back: number, lead: number): number {
    const dir = this.roadDir;
    let out = 0;
    for (let d = -back - 2; d < lead; d += 2) {
      const s = sCar + dir * d;
      if (s < 0 || s > stage.xs.length - 1) continue;
      const w = smoothstep(lead, lead * 0.4, d);
      if (w <= out) continue;
      const i = Math.floor(s);
      const c = lerp(canopyAt(stage, i), canopyAt(stage, Math.min(i + 1, stage.xs.length - 1)), s - i);
      out = Math.max(out, c * w);
    }
    return out;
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
    if (this.roadS >= 0) return this.roadPoint(stage, this.clampS(stage, this.roadS + this.roadDir * d), this.ahead);
    const x = from.x + sy * d;
    const z = from.z + cy * d;
    return this.ahead.set(x, stage.heightAt(x, z), z);
  }

  /** Follows the car along the road from where it was last frame (so it never
   *  jumps between grid cells or to another stretch of road), as a fractional
   *  sample index. -1 when the car is well away from the road. */
  private trackRoad(stage: Stage, p: THREE.Vector3, sy: number, cy: number): number {
    const n = stage.xs.length;
    const d2 = (j: number) => (stage.xs[j] - p.x) ** 2 + (stage.zs[j] - p.z) ** 2;
    let i = this.initialised && this.roadS >= 0 ? Math.round(this.roadS) : -1;
    if (i < 0 || i >= n || d2(i) > 30 * 30) i = stage.nearestIndex(p.x, p.z);
    if (i < 0 || i >= n || stage.xs[i] === undefined) return (this.roadS = -1);
    for (let step = 0; step < 60; step++) {
      const here = d2(i);
      if (i + 1 < n && stage.xs[i + 1] !== undefined && d2(i + 1) < here) i++;
      else if (i > 0 && stage.xs[i - 1] !== undefined && d2(i - 1) < here) i--;
      else break;
    }
    if (d2(i) > 25 * 25) return (this.roadS = -1);
    // How far past a sample it is, by that sample's own direction; between two of them it is where that comes to
    // nothing. (By one sample's direction alone, a car off the middle of a bend would jump at every sample.)
    const along = (j: number) => (p.x - stage.xs[j]) * stage.dxs[j] + (p.z - stage.zs[j]) * stage.dzs[j];
    const a = along(i);
    const j = a >= 0 ? i + 1 : i - 1;
    const b = j >= 0 && j < n && stage.xs[j] !== undefined ? along(j) : 0;
    const f = b * a < 0 ? a / (a - b) : Math.abs(a);
    this.roadDir = stage.dxs[i] * sy + stage.dzs[i] * cy >= 0 ? 1 : -1;
    return (this.roadS = this.clampS(stage, i + (a >= 0 ? f : -f)));
  }

  private clampS(stage: Stage, s: number): number {
    return clamp(s, 0, stage.xs.length - 1.001);
  }

  /** Centre line point at fractional sample `s`. */
  private roadPoint(stage: Stage, s: number, out: THREE.Vector3): THREE.Vector3 {
    const i = Math.floor(s);
    const f = s - i;
    const j = Math.min(i + 1, stage.xs.length - 1);
    return out.set(lerp(stage.xs[i], stage.xs[j], f), lerp(stage.ys[i], stage.ys[j], f), lerp(stage.zs[i], stage.zs[j], f));
  }

  private between(o: Overhead, s0: number, s1: number): boolean {
    return o.b + 2 >= Math.min(s0, s1) && o.a - 2 <= Math.max(s0, s1);
  }

  private tunnelBetween(stage: Stage, s0: number, s1: number): boolean {
    const lo = Math.min(s0, s1);
    const hi = Math.max(s0, s1);
    for (const t of stage.tunnels ?? []) if (t.b + 2 >= lo && t.a - 2 <= hi) return true;
    return false;
  }

  /** Highest the camera at road position `sCam` may be so that neither it nor
   *  its line of sight to the car (aimed at height `carY`) goes through a
   *  tunnel roof, a gate or a deck over the road. Infinity with no roof in the way. Varies smoothly as the
   *  car moves: a roof that starts right at the car allows any height. */
  private roofOver(stage: Stage, sCam: number, sCar: number, carY: number): number {
    const tunnels = stage.tunnels ?? [];
    const over = this.over;
    if (!tunnels.length && !over.length) return Infinity;
    // Past each portal the limit slopes away (over the hill face) rather
    // than ending, so the camera never jumps as it comes out.
    const roofAt = (s: number): number => {
      let r = Infinity;
      for (const t of tunnels) {
        const a = t.a - 2;
        const b = t.b + 2;
        const out = s < a ? a - s : s > b ? s - b : 0;
        if (out > ROOF_RAMP) continue;
        const at = this.clampS(stage, clamp(s, a, b));
        r = Math.min(r, this.roadPoint(stage, at, this.hr).y + TUNNEL_VAULT - ROOF_GAP + out * ROOF_SLOPE);
      }
      for (const o of over) {
        const out = s < o.a ? o.a - s : s > o.b ? s - o.b : 0;
        if (out > ROOF_RAMP) continue;
        const at = this.clampS(stage, clamp(s, o.a, o.b));
        r = Math.min(r, this.roadPoint(stage, at, this.hr).y + o.h - BEAM_GAP + out * ROOF_SLOPE);
      }
      return r;
    };
    let best = roofAt(sCam);
    const span = sCar - sCam;
    if (Math.abs(span) < 0.5) return best;
    const sgn = Math.sign(span);
    for (let j = sgn > 0 ? Math.floor(sCam) + 1 : Math.ceil(sCam) - 1; (j - sCar) * sgn < 0; j += sgn) {
      const r = roofAt(j);
      if (!Number.isFinite(r)) continue;
      const f = (j - sCam) / span;
      best = Math.min(best, (r - carY * f) / (1 - f));
    }
    return best;
  }
}
