// Raycast vehicle: one rigid body, four spring/damper wheels, a slip-angle
// tyre model with a friction circle, AWD drivetrain with auto gearbox,
// handbrake, and a few hidden assists. Everything tunable lives in `params`.
//
// Car local axes: +z forward, +y up, -x right.

import * as THREE from 'three';
import type { RoadWalls } from './expressway';
import type { Track as Stage, Obstacle, ObstacleBox } from './stage';
import { Surface } from './biomes';
import { noEffects } from './damage';
import type { DriveEffects, Hit } from './damage';
import { clamp, lerp, smoothstep } from './noise';
import { tireSurface } from './tires';
import { ROAD_LIFT } from './ground';
import { wadeDrag } from './features';
import { MUD_SINK, mudDrag } from './mud';
import type { TireId } from './tires';
import { DEFAULT_HANDBRAKE, HANDBRAKES } from './handbrake';
import type { Handbrake } from './handbrake';

export interface DriveInput {
  steer: number; // -1 left .. 1 right
  throttle: number; // 0..1
  brake: number; // 0..1
  handbrake: number; // 0..1
  hold?: boolean; // start line: brakes on, engine can rev
}

export const defaultParams = {
  mass: 1250,
  springK: 34000,
  damper: 3600,
  reboundRatio: 1.9, // rebound (extension) damping relative to bump: stops springs flinging the car up
  airGravity: 1.45, // gravity multiplier while all four wheels are off the ground
  restLength: 0.36,
  wheelRadius: 0.33,
  antiRoll: 9000,
  rollover: 1, // 0 = can't roll; 1 = reckless sideways slides can trip the car over
  springGuard: 1, // 1 = springs fade as the car tips over and never fling a corner out (SPRING_OUT); 0 = the old rally springs (launched a car lying on its side)
  bodyDamping: 12, // extra roll/pitch damping (1/s): settles body rocking without hardening bumps
  gripScale: 1.4,
  loadSensitivity: 0.1,
  rollCentre: 0.55, // 0 = forces at contact patch, 1 = at centre of mass
  peakTorque: 290,
  redline: 7600,
  finalDrive: 4.6,
  frontDrive: 0.42, // AWD torque split to the front
  brakeForce: 10000, // per-wheel maximum (tyre grip usually limits first)
  brakeAssist: 0.5, // arcade: extra braking deceleration in g, beyond tyre grip
  brakeBias: 0.6,
  handbrakeGrip: 0.7, // rear lateral grip multiplier while handbraking
  maxSteer: 0.68, // rad
  highSpeedSteer: 0.3, // fraction of maxSteer left at 40 m/s
  steerRate: 3.8, // rad/s at low speed (halves toward high speed)
  countersteer: 0.37, // assist: blend steering toward the direction of travel
  yawAssist: 0.45, // assist: car rotates as much as the steering asks, not more
  turnAssist: 0.45, // arcade: extra cornering in g beyond tyre grip, follows the steering
  frontBite: 0.8, // 0..1: how much front grip is kept past the peak (1 = no understeer from too much lock)
  powerUndersteer: 0.6, // 0..1: how much drive force eats into front cornering grip (1 = full friction circle)
  maxDriftAngle: 1.0, // rad: beyond this a soft limiter straightens the car
  rearGrip: 1.08, // rear lateral grip multiplier (>1 = more stable)
  drag: 0.42,
  downforce: 0.6,
  // Oversteer assist: handbrake/brake kicks the rear out; while sliding, steering bends the path.
  driftAssist: 1, // 0 = pure tyre physics, 1 = full assist
  driftAngle: 0.52, // rad: slide angle with the steering held fully into the corner (~30°)
  driftCarve: 1.25, // how strongly steering bends the car's path while sliding
  // Long-travel suspension (trail buggy); the defaults are the rally cars' fixed values.
  bumpStop: 0.04, // m of travel at the top of the stroke where the bump stop works
  bumpStopK: 250000, // N/m of bump-stop compression while compressing
  bumpStopRebound: 90000, // N/m while extending (less: absorbs more than it gives back)
  bumpStopProg: 0, // 0 = linear; >0 stiffens toward full travel: k * (1 + prog * depth / bumpStop)
  airPitch: 0, // rad/s² of pitch from throttle (nose up) and brake (nose down) while airborne
  airPitchRate: 1, // rad/s: the pitch speed air pitch builds up to, at most
  landingSpeed: 5, // m/s: landing on the bump stops faster than this counts as a knock (damage)
  landingSoak: 0, // m/s of such a landing the suspension soaks up: the knock counts as that much slower
  // Trail tuning knobs (T panel); neutral here, so rally is untouched.
  mudDrag: 1, // how much deep mud holds the car back (bigger, higher wheels: less)
  driveGrip: 1, // multiplier on the grip for drive and braking (along the tyre)
  sideGrip: 1, // multiplier on the cornering grip (across the tyre)
  airNose: 0, // rad/s² the nose drifts up (+) or down (-) by itself while airborne
  airRoll: 0, // rad/s² of roll from the steering while airborne (0 = none)
  // Wheels with weight (trail buggy, WP7 phys6). 0 = a massless wheel that is
  // always where the ground is (the rally cars); > 0 = kg per wheel: the wheel
  // sits on a tyre spring and moves on its own, so it soaks up bumps, lags
  // into dips and can skip off a crest.
  wheelMass: 0,
  tyreK: 150000, // N/m: the tyre's own spring (with wheelMass)
  tyreDamp: 700, // N·s/m: the tyre's damping (with wheelMass)
  heaveDamping: 0, // 1/s: settles the body bobbing up and down against the lie of the land (0 = off)
};
export type VehicleParams = typeof defaultParams;

const GEARS = [-3.6, 0, 3.4, 2.25, 1.65, 1.3, 1.06, 0.88]; // index 0 = reverse, 1 = neutral
const IDLE = 950;
/** Spring guard (params.springGuard): fastest a spring pushes its corner out (m/s). */
const SPRING_OUT = 3;
/** Gearbox: below these road-speed revs it changes down. */
const SHIFT_DOWN = 3600;
/** Revs a shift must leave between the new gear and the other shift point. */
const SHIFT_GAP = 300;
/** A fresh gear is held this long (s) before a change down... */
const SHIFT_HOLD_UP = 1;
const SHIFT_HOLD_DOWN = 0;
/** ...unless the engine labours below this. */
const SHIFT_LUG = 2200;

export interface WheelState {
  local: THREE.Vector3; // mount point (relative to centre of mass)
  front: boolean;
  left: boolean;
  compression: number;
  prevCompression: number;
  contact: boolean;
  load: number;
  tyreLoad: number; // low-passed load the tyre actually uses
  fx: number; // debug: last longitudinal force
  fy: number; // debug: last lateral force
  slide: number; // 0..1 how much the tyre is sliding (for sound/marks/particles)
  spin: number; // visual rotation angle
  spinRate: number;
  steer: number;
  surface: Surface | null;
  onRoad: boolean;
  /** Depth of water the tyre stands in (fords). */
  depth: number;
  /** Depth of mud the tyre stands in (mud.ts). */
  mud: number;
  contactPoint: THREE.Vector3;
  wheelPos: THREE.Vector3; // world centre of the wheel (visual)
  /** Wheels with weight (params.wheelMass): the wheel's travel (as compression)
   *  and its speed, and the ground's compression last step. */
  hub: number;
  hubV: number;
  groundComp: number;
  /** Force the tyre presses on the ground (wheelMass), N. */
  tyreForce: number;
  /** Height of a climbable rock under the tyre (m above the ground), last step. */
  rock: number;
  /** This rock contact has knocked the suspension already. */
  rockKnocked: boolean;
}

const tmp = {
  a: new THREE.Vector3(),
  b: new THREE.Vector3(),
  c: new THREE.Vector3(),
  d: new THREE.Vector3(),
  e: new THREE.Vector3(),
  f: new THREE.Vector3(),
  g: new THREE.Vector3(),
  h: new THREE.Vector3(),
  w: new THREE.Vector3(),
  n: { x: 0, y: 1, z: 0 },
  m3: new THREE.Matrix3(),
  rot: new THREE.Matrix3(),
  q: new THREE.Quaternion(),
  obs: [] as Obstacle[],
  boxes: [] as ObstacleBox[],
};

/** Where a car's wheels and body are, from its centre of mass (car local: +x left, +y up, +z forward). */
export interface VehicleGeometry {
  /** Wheel mounts: half track, height, front and rear axle. */
  wheelX: number;
  wheelY: number;
  frontZ: number;
  rearZ: number;
  /** Body box: half width and half length of the footprint, underside below and top above the centre. */
  halfW: number;
  halfL: number;
  under: number;
  top: number;
  /** Width, height and length the inertia is worked out from. */
  inertia: [number, number, number];
  /** Height of the centre above the road when the car is put back on it. */
  resetLift: number;
  /** Body box moved forward (m) from the centre of mass; absent = centred. */
  boxZ?: number;
}

/** The rally cars (all of them share it). */
export const RALLY_GEOMETRY: VehicleGeometry = { wheelX: 0.79, wheelY: 0.02, frontZ: 1.27, rearZ: -1.25, halfW: 0.88, halfL: 2.05, under: 0.3, top: 0.75, inertia: [1.75, 1.3, 4.0], resetLift: 0.75 };
/** Rock meshes bulge past their placement radius. */
const ROCK_REACH = 1.2;

/** Most the car is pushed out sideways by obstacles in one step (m). */
const MAX_PUSH = 0.3;
/** How deep the underbody may come down onto an obstacle's top and still land on it (m). */
const LAND_DEPTH = 0.3;
/** An obstacle's top this little above the underbody is ridden up onto (m). */
const STEP_UP = 0.12;
/** Restitution of a crash: the body crumples, so hardly any bounce. */
const CRASH_BOUNCE = 0.15;
/** Share of a rigid body's yaw (and roll / pitch) that a crash impulse gives
 *  the car: the body crumples and the tyres hold it, so it isn't flung round. */
const CRASH_YAW = 0.45;
const CRASH_ROLL = 0.65;

/** Friction of the body sliding along an obstacle (impulse ratio). */
function crashFriction(kind: Hit['kind']): number {
  switch (kind) {
    case 'wall':
    case 'house':
      return 0.2; // armco, stone, render: the panels skate along
    case 'hedge':
    case 'bale':
      return 0.5; // it gives and drags
    default:
      return 0.35;
  }
}

/** Bushes (Obstacle.soft): share of the speed lost per metre driven through a
 *  scale-1 bush, and how much of the speed its first touch knocks with. */
const BRUSH_DRAG = 0.015; // playtest: 0.045 slowed the bug far too much
const BRUSH_KNOCK = 0.25;

/** Climbable rocks (Obstacle.climb, trail). Share of a quarter of the car's
 *  speed lost for each wheel radius the rim is lifted, at speed: the hit of
 *  the face. (A wheel up a 0.5 m rock costs the car about a fifth.) */
const ROCK_SCRUB = 1.6;
/** Share of its weight that rolls a wheel down a rock's far side (the face
 *  coming up holds it back in full). */
const ROCK_DOWNHILL = 0.6;
/** A wheel hitting a rock: its vertical speed, times this, knocks the suspension. */
const ROCK_KNOCK = 0.9;
/** Points on the rim (share of its radius, ahead and behind the axle) a wheel
 *  feels a rock with, and how far below the axle the rim is there (/ radius). */
const RIM_U = Array.from({ length: 15 }, (_, k) => -1 + k / 7);
const RIM_DROP = RIM_U.map((u) => 1 - Math.sqrt(1 - u * u));
/** Under the body: points (share of the half width and half length) that
 *  can come down on a rock as well as the corners. */
const BELLY = [-0.5, 0.5].flatMap((x) => [-0.6, 0, 0.6].map((z) => [x, z]));

/** Wheels with weight hop only while the car is this upright (its up's y). */
const WHEEL_HOP_UP = 0.55;
/** How quickly (1/s) the land the heave is damped against follows the ground:
 *  hills and jumps, not whoops. */
const HEAVE_LAND = 4;

/** Deepest the body-vs-ground spring counts a contact point as buried (m). */
const BODY_MAX_DEPTH = 0.3;

const ESCAPE_STEPS = [0.08, 0.16, 0.3, 0.5, 0.75, 1.1, 1.6, 2.3, 3.2];
const ESCAPE_DIRS = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);

/**
 * Shortest level distance (below `limit`) from a point buried in the ground
 * to where the ground is lower than it, with that direction in `dir`;
 * Infinity if there is none that close.
 */
function horizontalEscape(stage: Stage, x: number, y: number, z: number, limit: number, dir: THREE.Vector3): number {
  for (const r of ESCAPE_STEPS) {
    if (r >= limit) break;
    let best = Infinity;
    for (const [dx, dz] of ESCAPE_DIRS) {
      const clear = y - stage.heightAt(x + dx * r, z + dz * r);
      if (clear > 0 && -clear < best) {
        best = -clear;
        dir.set(dx, 0, dz);
      }
    }
    if (best < Infinity) return r;
  }
  return Infinity;
}

/** Ground normal at (x, z) from height differences `e` metres apart. */
function groundNormal(stage: Stage, x: number, z: number, e: number, out: THREE.Vector3): THREE.Vector3 {
  const nx = stage.heightAt(x - e, z) - stage.heightAt(x + e, z);
  const nz = stage.heightAt(x, z - e) - stage.heightAt(x, z + e);
  return out.set(nx, 2 * e, nz).normalize();
}

/** How high an obstacle stands above the ground at its centre. */
function obstacleTop(o: Obstacle): number {
  if (o.h !== undefined) return o.h;
  switch (o.kind) {
    case 'tree':
      return 8 * o.scale;
    case 'rock':
      return 1.5 * o.scale - 0.3;
    case 'house':
      return 8;
    case 'post':
      return 6;
    case 'person':
      return 1.8;
    case 'bale':
      return 1.4;
    case 'hedge':
      return 1.8;
    default:
      return 1.3;
  }
}

/** How much of the car's weight the handbrake can hold at a standstill (times the surface's grip). */
const PARK_GRIP = 0.6;

export class Vehicle {
  params: VehicleParams = { ...defaultParams };
  /** Fitted tyres: every surface the wheels touch goes through them. */
  tire: TireId = 'allround';
  /** What the handbrake does (T panel); not one of the params, so no car's setup changes it. */
  handbrake: Handbrake = HANDBRAKES[DEFAULT_HANDBRAKE];
  /** How long it has been pulled (s). */
  private handbrakeT = 0;
  p = new THREE.Vector3();
  v = new THREE.Vector3();
  q = new THREE.Quaternion();
  w = new THREE.Vector3();
  force = new THREE.Vector3();
  torque = new THREE.Vector3();
  invInertiaLocal = new THREE.Vector3();
  wheels: WheelState[] = [];

  // Drivetrain
  gear = 2;
  rpm = IDLE;
  shiftTimer = 0;
  /** Time in the current gear, and which way the last change went (+1 up, -1 down). */
  private gearTime = 0;
  private lastShift = 0;
  stopTimer = 0; // time spent stopped with the brake held (engages reverse)
  // Drift assist state
  drifting = false;
  driftDir = 0; // +1 drifting through a right-hander, -1 left
  private prevSlip = 0;
  // Smoothed signals so the assists don't react to every gravel bump.
  private slipF = 0;
  private slipRateF = 0;
  private desiredYawF = 0;
  /** 0..1 blend between grip driving (yaw assist) and sliding (oversteer assist). */
  driftW = 0;
  steerAngle = 0;
  throttleOut = 0;

  // Derived each step (body frame)
  forward = new THREE.Vector3();
  up = new THREE.Vector3();
  right = new THREE.Vector3();
  speed = 0;
  forwardSpeed = 0;
  slipAngle = 0;
  airborne = false;
  impact = 0; // magnitude of last collision impulse (decays)
  /** Strength and loudness (0..1) of a light prop knocked over, until it is heard. */
  softImpact = 0;
  softVolume = 1;
  bodyScrape = 0;
  /** Wheels standing on the ground after the last step (wheelsDown). */
  private standing = 4;

  private readonly bodyPoints: THREE.Vector3[] = [];
  /** Knocks since the last time someone read (and emptied) this. */
  hits: Hit[] = [];
  /** Handicap from crash damage; neutral on a healthy car. */
  effects: DriveEffects = noEffects();

  /** Wheel and body layout (rally cars, or the trail buggy). */
  geometry: VehicleGeometry = RALLY_GEOMETRY;
  /** Trail tuning: grip multiplier for the ground under a tyre; null (rally) = none. */
  surfaceGrip: ((s: Surface) => number) | null = null;

  constructor(geometry: VehicleGeometry = RALLY_GEOMETRY) {
    const mk = (front: boolean, left: boolean): WheelState => ({
      local: new THREE.Vector3(),
      front,
      left,
      compression: 0,
      prevCompression: 0,
      contact: false,
      load: 0,
      tyreLoad: 0,
      fx: 0,
      fy: 0,
      slide: 0,
      spin: 0,
      spinRate: 0,
      steer: 0,
      surface: null,
      onRoad: true,
      depth: 0,
      mud: 0,
      contactPoint: new THREE.Vector3(),
      wheelPos: new THREE.Vector3(),
      hub: 0.1,
      hubV: 0,
      groundComp: NaN,
      tyreForce: 0,
      rock: 0,
      rockKnocked: false,
    });
    // +x is left
    this.wheels = [mk(true, true), mk(true, false), mk(false, true), mk(false, false)];
    for (let k = 0; k < 8; k++) this.bodyPoints.push(new THREE.Vector3());
    this.setGeometry(geometry);
  }

  /** Puts the wheels and body where `g` says (and works out the inertia again). */
  setGeometry(g: VehicleGeometry): void {
    this.geometry = g;
    for (const wh of this.wheels) wh.local.set(wh.left ? g.wheelX : -g.wheelX, g.wheelY, wh.front ? g.frontZ : g.rearZ);
    let k = 0;
    for (const sx of [-g.halfW, g.halfW])
      for (const sy of [-g.under, g.top])
        for (const sz of [-g.halfL, g.halfL]) this.bodyPoints[k++].set(sx, sy, g.boxZ ? sz + g.boxZ : sz);
    this.updateInertia();
  }

  updateInertia(): void {
    const m = this.params.mass;
    const [w, h, l] = this.geometry.inertia;
    // Slightly inflated yaw/pitch inertia makes the car feel planted.
    const ix = (m / 12) * (h * h + l * l) * 1.1;
    const iy = (m / 12) * (w * w + l * l) * 0.95;
    const iz = (m / 12) * (w * w + h * h) * 1.3;
    this.invInertiaLocal.set(1 / ix, 1 / iy, 1 / iz);
  }

  reset(stage: Stage, index: number): void {
    const i = clamp(index, 0, stage.length - 2);
    const x = stage.xs[i];
    const z = stage.zs[i];
    const yaw = Math.atan2(stage.dxs[i], stage.dzs[i]);
    // On this stretch of road, not on a bridge over it (or under one).
    if (stage.ys[i] !== undefined) stage.level = stage.ys[i] + 0.5;
    this.wallAt.i = stage.walls ? i : -1;
    this.wallAt.x = x;
    this.wallAt.z = z;
    this.p.set(x, stage.heightAt(x, z) + this.geometry.resetLift, z);
    this.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.v.set(0, 0, 0);
    this.w.set(0, 0, 0);
    this.gear = 2;
    this.rpm = IDLE;
    this.gearTime = this.lastShift = 0;
    this.steerAngle = 0;
    this.slipF = this.slipRateF = this.prevSlip = this.desiredYawF = this.driftW = 0;
    this.drifting = false;
    this.handbrakeT = 0;
    for (const wh of this.wheels) {
      wh.compression = wh.prevCompression = 0.1;
      wh.spinRate = 0;
      wh.hub = 0.1;
      wh.hubV = wh.tyreForce = wh.rock = 0;
      wh.groundComp = NaN;
      wh.rockKnocked = false;
    }
    this.prevV.set(0, 0, 0);
    this.landY = NaN;
    this.climbs.length = 0;
  }

  /** Inverse inertia in world space applied to a vector. */
  private applyInvInertia(vIn: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    // out = R * Iinv * R^T * v
    out.copy(vIn).applyQuaternion(tmp.q.copy(this.q).invert());
    out.multiply(this.invInertiaLocal);
    return out.applyQuaternion(this.q);
  }

  private addForceAt(f: THREE.Vector3, point: THREE.Vector3): void {
    this.force.add(f);
    tmp.g.subVectors(point, this.p).cross(f);
    this.torque.add(tmp.g);
  }

  private pointVelocity(point: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    out.subVectors(point, this.p);
    out.crossVectors(this.w, out);
    return out.add(this.v);
  }

  step(dt: number, input: DriveInput, stage: Stage): void {
    // Where the road passes over itself, the car is on the level it is at.
    stage.level = this.p.y;
    // On a road with two levels the car stays on its own, however high it jumps or low it lies.
    const on = this.wallAt.i;
    if (stage.decks && on >= 0) stage.level = stage.decks.on(on) ? Math.max(this.p.y, stage.ys[on] - 1) : Math.min(this.p.y, stage.ys[on] + 2);
    const P = this.params;
    const m = P.mass;
    this.force.set(0, -9.81 * m, 0);
    this.torque.set(0, 0, 0);

    this.forward.set(0, 0, 1).applyQuaternion(this.q);
    this.up.set(0, 1, 0).applyQuaternion(this.q);
    this.right.set(-1, 0, 0).applyQuaternion(this.q);
    this.speed = this.v.length();
    this.forwardSpeed = this.v.dot(this.forward);
    const latSpeed = this.v.dot(this.right);
    this.slipAngle = this.speed > 2 ? Math.atan2(latSpeed, Math.abs(this.forwardSpeed)) : 0;
    this.slipF += (this.slipAngle - this.slipF) * (1 - Math.exp(-dt * 25));

    // ------------------------------------------------------------ gearbox
    let throttle = input.throttle;
    let brake = input.brake;
    const hand = this.handbrake;
    const pulled = input.handbrake > 0.1;
    this.handbrakeT = pulled ? this.handbrakeT + dt : 0;
    /** 0..1: how far the pull has built up. */
    const pull01 = !pulled ? 0 : hand.build > 0 ? Math.min(1, this.handbrakeT / hand.build) : 1;
    if (input.hold) {
      this.gear = 2;
      brake = 1;
    } else if (this.gear === 0) {
      // Reverse: brake pedal drives backwards, throttle brakes.
      const t = throttle;
      throttle = brake;
      brake = t;
      if (input.throttle > 0.1 && this.forwardSpeed > -0.8) this.gear = 2;
    } else {
      // Brake to a stop first; holding the brake while stopped engages reverse.
      // Both limits are tight so the switch feels instant: the last crawl counts
      // as stopped, and the timer only rides out a passing blip.
      const stopped = Math.abs(this.forwardSpeed) < 1;
      this.stopTimer = input.brake > 0.1 && input.throttle < 0.1 && stopped ? this.stopTimer + dt : 0;
      if (this.stopTimer > 0.05) {
        this.gear = 0;
        this.stopTimer = 0;
      }
    }

    const driven = this.wheels;
    let wheelOmega = 0;
    for (const wh of driven) wheelOmega += wh.spinRate;
    wheelOmega /= driven.length;
    const ratio = GEARS[this.gear] * P.finalDrive;
    // Locked wheels shouldn't drop the revs (the clutch would slip); spinning ones raise them.
    const groundOmega = Math.abs(this.forwardSpeed) / P.wheelRadius;
    const engineOmega = Math.max(Math.abs(wheelOmega), groundOmega) * Math.abs(ratio);
    let targetRpm = (engineOmega * 60) / (2 * Math.PI);
    // Clutch slip at launch: revs rise with throttle when the wheels are slow.
    const launchRpm = IDLE + throttle * 3800;
    if (targetRpm < launchRpm && Math.abs(this.forwardSpeed) < 9 && this.gear !== 1) {
      targetRpm = lerp(launchRpm, targetRpm, smoothstep(0, 9, Math.abs(this.forwardSpeed)));
    }
    targetRpm = Math.max(IDLE, targetRpm);
    this.rpm = lerp(this.rpm, targetRpm, 1 - Math.exp(-dt * 25));

    // The gearbox shifts on road speed, as an automatic reads its output
    // shaft: wheelspin flares the revs but must not trigger an upshift (in the
    // higher gear the car is too slow for it, drops back, spins again: the
    // box hunts and every shift cuts the drive). Each shift must also leave
    // the revs clear of the other shift point, and a fresh gear is held a
    // moment unless the engine really labours.
    this.gearTime += dt;
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    else if (this.gear >= 2) {
      const roadRpm = (groundOmega * Math.abs(ratio) * 60) / (2 * Math.PI);
      const up = P.redline - 800;
      const upper = this.gear < GEARS.length - 1 ? GEARS[this.gear + 1] / GEARS[this.gear] : 0;
      const lower = this.gear > 2 ? GEARS[this.gear - 1] / GEARS[this.gear] : 0;
      const settled = this.gearTime > (this.lastShift > 0 ? SHIFT_HOLD_UP : SHIFT_HOLD_DOWN);
      if (upper && roadRpm > up && roadRpm * upper > SHIFT_DOWN + SHIFT_GAP) {
        this.shift(1, 0.16);
      } else if (lower && roadRpm < SHIFT_DOWN && roadRpm * lower < up - SHIFT_GAP && (settled || roadRpm < SHIFT_LUG)) {
        this.shift(-1, 0.12);
      }
    }
    const x = clamp(this.rpm / P.redline, 0, 1.1);
    const torqueCurve = x < 0.66 ? lerp(0.62, 1, x / 0.66) : lerp(1, 0.78, (x - 0.66) / 0.34);
    const limiter = this.rpm > P.redline ? 0 : 1;
    const engaged = this.shiftTimer > 0 || this.gear === 1 || input.hold ? 0 : 1;
    this.throttleOut = throttle;
    let driveTotal = (P.peakTorque * this.effects.power * torqueCurve * ratio * 0.86 * throttle * limiter * engaged) / P.wheelRadius;
    if (pulled && hand.cut > 0) driveTotal *= 1 - hand.cut;

    // ------------------------------------------------------------ steering
    const spd = Math.abs(this.forwardSpeed);
    const maxSteer = P.maxSteer * lerp(1, P.highSpeedSteer, smoothstep(0, 40, spd));
    const target = input.steer * maxSteer;
    const rate =
      (Math.sign(target - this.steerAngle) !== Math.sign(this.steerAngle) ? 1.6 : 1) *
      P.steerRate *
      lerp(1, 0.5, smoothstep(8, 35, spd));
    this.steerAngle += clamp(target - this.steerAngle, -rate * dt, rate * dt);
    let assist = 0;
    if (this.forwardSpeed > 3) assist = clamp(this.slipF, -0.6, 0.6) * P.countersteer;
    // Bent tracking pulls the car, less so at speed where small angles do more.
    const pull = this.effects.steerBias / (1 + spd / 30);
    const wheelAngle = clamp(this.steerAngle + assist + pull, -P.maxSteer, P.maxSteer);

    // ------------------------------------------------------------ wheels
    const mountW = tmp.a;
    const down = tmp.b.copy(this.up).negate();
    const rayLen = P.restLength + P.wheelRadius;
    const staticLoad = (m * 9.81) / 4;
    this.airborne = true;
    // Wheels with weight (trail buggy): the body's own acceleration along its
    // up, last step (the wheels move against it).
    const massW = P.wheelMass > 0;
    const accUp = massW ? clamp(tmp.h.subVectors(this.v, this.prevV).dot(this.up) / dt, -60, 60) : 0;
    if (massW) this.prevV.copy(this.v);
    // Climbable rocks (trail): the heading they are rolled over along.
    const climbing = this.climbs.length > 0;
    const hfl = Math.hypot(this.forward.x, this.forward.z) || 1;
    const hx = this.forward.x / hfl;
    const hz = this.forward.z / hfl;

    const suspF: number[] = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const wh = this.wheels[i];
      mountW.copy(wh.local).applyQuaternion(this.q).add(this.p);
      wh.steer = wh.front ? wheelAngle : 0;
      // Ray vs heightfield: a few fixed-point iterations along the ray.
      const surf = stage.surfaceAt(mountW.x, mountW.z);
      wh.surface = tireSurface(surf.surface, this.tire);
      wh.onRoad = surf.onRoad;
      // On the road the tyre rolls on its surface, laid a little above the ground.
      wh.depth = Math.max(0, (surf.depth ?? 0) - (surf.onRoad ? ROAD_LIFT : 0));
      wh.mud = surf.mud ?? 0;
      // (The tyre sinks into the soft stuff.)
      const sinkIn = wh.mud > 0 ? wh.mud * MUD_SINK + (surf.onRoad ? ROAD_LIFT * Math.min(1, wh.mud / 0.05) : 0) : 0;
      let t = rayLen;
      let onRock = 0;
      for (let it = 0; it < 4; it++) {
        const px = mountW.x + down.x * t;
        const pz = mountW.z + down.z * t;
        // The road is drawn a little above the ground it is laid on: roll on what is drawn.
        let gh = stage.physicsHeightAt(px, pz, surf.surface.bumpiness) + (surf.onRoad ? ROAD_LIFT : 0) - sinkIn;
        // Up a rock: the wheel rides on it (the line its rim rolls along).
        if (climbing) {
          const rk = this.rockUnderWheel(px, pz, hx, hz, P.wheelRadius);
          onRock = Math.max(0, rk - gh);
          if (rk > gh) gh = rk;
        }
        // distance along ray where y hits gh, assuming locally flat
        t = (mountW.y - gh) / Math.max(0.2, -down.y);
      }
      // Ground above the wheel's own mount is a wall the car ran into, not
      // something to stand on: the body meets it. (Its springs, maxed out
      // against the face, would hoist the car up and over.)
      if (t < 0) t = Infinity;
      let comp = rayLen - t;
      wh.prevCompression = wh.compression;
      if (climbing || wh.rock > 0) {
        const tc = Math.min(t, rayLen);
        this.rockRide(i, onRock, mountW.x + down.x * tc, mountW.z + down.z * tc, hx, hz, stage, dt);
      }
      if (massW) comp = this.wheelHop(wh, i, comp, accUp, dt, suspF);
      // Slamming onto the bump stops can bend things.
      const sink = -this.v.dot(this.up);
      if (comp > P.restLength - 0.04 && wh.prevCompression <= P.restLength - 0.04 && sink > P.landingSpeed) this.hit(wh.local, 0, 1, 0, sink - P.landingSoak, 'landing');
      if (massW) {
        // The wheel is where its own travel puts it; drawn on the ground while it touches.
        wh.compression = comp;
        wh.contact = wh.tyreForce > 0;
        if (wh.contact) {
          this.airborne = false;
          wh.contactPoint.copy(down).multiplyScalar(t).add(mountW);
        }
        const vis = clamp(Math.min(P.restLength - comp, t - P.wheelRadius), 0.02, P.restLength);
        wh.wheelPos.copy(down).multiplyScalar(vis).add(mountW);
        continue;
      }
      if (comp > 0) {
        wh.contact = true;
        this.airborne = false;
        wh.compression = Math.min(comp, P.restLength + 0.05);
        wh.contactPoint.copy(down).multiplyScalar(t).add(mountW);
      } else {
        wh.contact = false;
        wh.compression = 0;
      }
      const vis = Math.min(Math.max(t, P.wheelRadius + 0.02), rayLen) - P.wheelRadius;
      wh.wheelPos.copy(down).multiplyScalar(vis).add(mountW);
    }

    // Suspension forces with anti-roll bars (wheels with weight: wheelHop did them).
    for (let i = 0; i < 4; i++) {
      const wh = this.wheels[i];
      if (!wh.contact || massW) continue;
      const vel = (wh.compression - wh.prevCompression) / dt;
      // Digressive damper: soft on sharp bumps, firm on body motion.
      const knee = 0.2;
      const dv = Math.abs(vel) < knee ? vel : Math.sign(vel) * (knee + (Math.abs(vel) - knee) * 0.3);
      // Extending (vel < 0) is damped harder, so a compressed spring can't
      // throw the car into the air off every crest and landing.
      let f = P.springK * wh.compression + P.damper * dv * (dv < 0 ? P.reboundRatio : 1);
      const other = this.wheels[i ^ 1];
      f += P.antiRoll * (wh.compression - (other.contact ? other.compression : 0));
      // Bump stop.
      // Bump stop: absorbs more than it gives back, so landings don't bounce.
      if (wh.compression > P.restLength - P.bumpStop) {
        const depth = wh.compression - (P.restLength - P.bumpStop);
        let k = vel < 0 ? P.bumpStopRebound : P.bumpStopK;
        if (P.bumpStopProg > 0) k *= 1 + (P.bumpStopProg * depth) / P.bumpStop;
        f += depth * k;
      }
      suspF[i] = Math.max(0, f);
    }

    let along = 0; // the tyres' force along the way the car goes (only kept for the handbrake)
    const down2 = 0.5 * P.downforce * this.effects.downforce * this.speed * this.speed;
    let standing = 0;
    for (let i = 0; i < 4; i++) {
      const wh = this.wheels[i];
      if (!wh.contact) {
        // A wheel with weight still hangs on its spring while it is off the ground.
        if (massW && suspF[i] > 0) {
          mountW.copy(wh.local).applyQuaternion(this.q).add(this.p);
          this.addForceAt(tmp.d.copy(this.up).multiplyScalar(suspF[i]), mountW);
        }
        wh.load = 0;
        wh.tyreLoad = 0;
        wh.slide *= 0.9;
        wh.spinRate *= 0.995;
        wh.spin += wh.spinRate * dt;
        continue;
      }
      stage.normalAt(wh.contactPoint.x, wh.contactPoint.z, tmp.n);
      const n = tmp.c.set(tmp.n.x, tmp.n.y, tmp.n.z);
      // Spring guard: a car tipped far over stands on its body, not on wheels
      // whose rays lie along the ground (they would shove it sideways); and a
      // spring never pushes its corner out of the ground faster than
      // SPRING_OUT. Met by a steep face, a wheel is pressed past full travel
      // at once, and a stiff bump stop would give back far more than the hit
      // put in: a landing on a tilt or a roll would fling the car.
      const guard = P.springGuard;
      mountW.copy(wh.local).applyQuaternion(this.q).add(this.p);
      // (Wheels with weight: the tyre grips with what it presses on the ground.)
      let tyreF = massW ? wh.tyreForce : 0;
      if (guard > 0) {
        const tip = lerp(1, smoothstep(0.35, 0.7, this.up.dot(n)), guard);
        suspF[i] *= tip;
        tyreF *= tip;
        const out = this.pointVelocity(mountW, tmp.w).dot(this.up);
        suspF[i] = Math.min(suspF[i], Math.max(0, ((SPRING_OUT - out) * m) / 4 / dt) / guard);
      }
      wh.load = suspF[i];
      // (Read only: wheelsDown().)
      if ((massW ? tyreF : suspF[i]) > 0.15 * staticLoad && this.up.dot(n) > 0.5) standing++;
      // Tyre carcass flex filters high-frequency load spikes.
      wh.tyreLoad += ((massW ? tyreF : suspF[i]) - wh.tyreLoad) * (1 - Math.exp(-dt * 35));
      const N = wh.tyreLoad;

      // Suspension force along body up, at the mount.
      this.addForceAt(tmp.d.copy(this.up).multiplyScalar(suspF[i]), mountW);

      // Tyre frame on the ground plane.
      const fw = tmp.d.set(-Math.sin(wh.steer), 0, Math.cos(wh.steer)).applyQuaternion(this.q);
      fw.addScaledVector(n, -fw.dot(n)).normalize();
      const rt = tmp.e.crossVectors(fw, n).normalize();
      const vc = this.pointVelocity(wh.contactPoint, tmp.f);
      const vLong = vc.dot(fw);
      const vLat = vc.dot(rt);
      // Wading: the water held back against the tyre, whichever way it moves.
      if (wh.depth > 0) {
        const sp = Math.hypot(vc.x, vc.z);
        if (sp > 0.3) this.addForceAt(tmp.w.set(-vc.x / sp, 0, -vc.z / sp).multiplyScalar(wadeDrag(wh.depth, sp) * (m / 4)), wh.contactPoint);
      }
      // Mud: thicker than water, sucking at the tyre. (Held at the hub, so it
      // slows the car rather than pitching it onto its nose.)
      if (wh.mud > 0 && wh.contact) {
        const sp = Math.hypot(vc.x, vc.z);
        if (sp > 0.05) {
          const drag = Math.min(mudDrag(wh.mud, sp) * P.mudDrag * (m / 4), (sp * m) / 4 / dt);
          this.addForceAt(tmp.w.set(-vc.x / sp, 0, -vc.z / sp).multiplyScalar(drag), tmp.h.copy(wh.contactPoint).addScaledVector(this.up, P.wheelRadius));
        }
      }
      // Up a rock: its face holds the wheel back (and its far side lets it
      // roll down, less), and every bit the rim is lifted at speed costs speed.
      if (wh.rock > 0) {
        const s = this.rockSlope[i];
        const back = N * s * (s < 0 ? ROCK_DOWNHILL : 1);
        const scrub = Math.min((m / 4) * ROCK_SCRUB * this.rockRise[i] * Math.abs(vLong) / P.wheelRadius, (Math.abs(vLong) * m * 0.5) / dt);
        this.force.x -= hx * back + Math.sign(vLong) * fw.x * scrub;
        this.force.z -= hz * back + Math.sign(vLong) * fw.z * scrub;
      }

      const s = wh.surface!;
      const loadRatio = N / staticLoad;
      const mu = (this.surfaceGrip ? s.grip * this.surfaceGrip(s) : s.grip) * P.gripScale * this.effects.grip[i] * (1 - P.loadSensitivity * (loadRatio - 1));
      const cap = Math.max(0, mu * N);

      // Longitudinal demand.
      const share = wh.front ? P.frontDrive * 0.5 : (1 - P.frontDrive) * 0.5;
      let fx = driveTotal * share;
      const massShare = m / 4;
      const handbrake = !wh.front && input.handbrake > 0.1;
      const bForce = brake * P.brakeForce * (wh.front ? P.brakeBias : 1 - P.brakeBias) * 2;
      let locked = false;
      if (handbrake) {
        // Locked rear wheels: sliding friction opposing motion.
        fx = -clamp(vLong * massShare * 2, -cap * 0.8, cap * 0.8);
        locked = Math.abs(vLong) > 0.5;
      } else if (bForce > 0) {
        // ABS-like: the foot brake never locks the wheels, so steering still works.
        fx -= clamp(vLong * massShare * 4, -bForce, bForce);
      }
      fx -= s.rolling * N * clamp(vLong, -1, 1);
      if (throttle < 0.05 && brake < 0.05 && !handbrake && this.speed < 0.6) fx -= vLong * massShare * 2;

      // Lateral: slip-angle curve, peak at slipPeak, falls toward `falloff`.
      const alpha = Math.atan2(vLat, Math.max(Math.abs(vLong), 3));
      const xn = Math.abs(alpha) / s.slipPeak;
      // Turning the front wheels past the peak shouldn't make the car push wide.
      const falloff = wh.front ? lerp(s.falloff, 1, P.frontBite) : s.falloff;
      const g = xn < 1 ? xn * (2 - xn) : falloff + (1 - falloff) * Math.exp(-(xn - 1) * 0.9);
      let fy = -Math.sign(alpha) * g * cap;
      // Low-speed: don't overshoot the lateral velocity in one step.
      fy = clamp(fy, -Math.abs(vLat) * massShare / dt, Math.abs(vLat) * massShare / dt);

      // Friction circle: longitudinal wins; excess = wheelspin/lock.
      let spinning = false;
      const capX = P.driveGrip === 1 ? cap : cap * P.driveGrip;
      if (Math.abs(fx) > capX) {
        const braking = bForce > 0 && Math.sign(fx) !== Math.sign(vLong);
        spinning = !locked && !braking;
        fx = Math.sign(fx) * capX * (braking ? 1 : 0.92);
      }
      // Driven front wheels keep some cornering grip under power.
      // (More drive grip: the same share of the tyre is used, not more of it.)
      const fxLat = (wh.front && bForce <= 0 ? fx * P.powerUndersteer : fx) / (P.driveGrip === 1 ? 1 : P.driveGrip);
      const latCap = Math.sqrt(Math.max(0, cap * cap - fxLat * fxLat));
      let latMul = wh.front ? 1 : P.rearGrip;
      if (locked) latMul = handbrake ? P.handbrakeGrip : 0.45;
      else if (spinning) latMul = 0.6;
      if (P.sideGrip !== 1) latMul *= P.sideGrip;
      fy = clamp(fy, -latCap * latMul, latCap * latMul);
      // Tripping: a tyre sliding sideways much faster than any drift digs in
      // (mostly off the road) and its force acts lower, so a reckless
      // sideways slide into the verge can roll the car. Normal slides are untouched.
      const trip = clamp(smoothstep(10, 18, Math.abs(vLat)) * (wh.onRoad ? 0.3 : 1) * P.rollover, 0, 1);
      fy *= 1 + 1.3 * trip;

      wh.fx = fx;
      wh.fy = fy;
      // Apply at a point raised toward the centre of mass (reduces roll-overs).
      const lift = tmp.g.subVectors(this.p, wh.contactPoint).dot(this.up) * P.rollCentre * (1 - trip) - 0.2 * trip;
      const app = tmp.g.copy(wh.contactPoint).addScaledVector(this.up, lift);
      const F = tmp.a.copy(fw).multiplyScalar(fx).addScaledVector(rt, fy);
      // addForceAt uses tmp.g internally, so copy the application point first.
      const appX = app.x,
        appY = app.y,
        appZ = app.z;
      this.force.add(F);
      if (pulled) along += F.x * this.v.x + F.z * this.v.z;
      const rx = appX - this.p.x,
        ry = appY - this.p.y,
        rz = appZ - this.p.z;
      this.torque.x += ry * F.z - rz * F.y;
      this.torque.y += rz * F.x - rx * F.z;
      this.torque.z += rx * F.y - ry * F.x;

      // Visual wheel spin / sliding amount.
      const rolling = vLong / P.wheelRadius;
      if (locked) wh.spinRate = lerp(wh.spinRate, 0, 0.5);
      else if (spinning && throttle > 0.1) wh.spinRate = lerp(wh.spinRate, rolling + Math.sign(fx) * 25, 0.2);
      else wh.spinRate = rolling;
      wh.spin += wh.spinRate * dt;
      const latSlide = smoothstep(0.6, 2.2, xn);
      wh.slide = Math.max(latSlide, locked ? 1 : 0, spinning ? 0.8 : 0) * smoothstep(1, 5, this.speed + (spinning ? 5 : 0));
    }
    this.standing = standing;

    // ------------------------------------------------------------ body vs ground
    this.bodyScrape = 0;
    const bp = tmp.a;
    const vb = tmp.d;
    for (const lp of this.bodyPoints) {
      bp.copy(lp).applyQuaternion(this.q).add(this.p);
      const gh = stage.heightAt(bp.x, bp.z);
      const pen = gh - bp.y;
      if (pen <= 0) continue;
      // Ground normal, sampled wider the deeper the point is buried: a nose
      // driven into a cliff or a bridge deck's edge then feels the face it
      // hit, not the flat top beyond it (which would launch the car upward).
      const n = groundNormal(stage, bp.x, bp.z, 0.6 + Math.min(pen, 3), tmp.c);
      this.pointVelocity(bp, vb);
      // Depth below the local ground plane (on a steep face the height
      // difference is many times the real depth).
      const depth = pen * n.y;
      // A face too steep to drive up (a cutting, a cliff, the side of a deck)
      // is a wall: when the point is closer to open air sideways than
      // upwards, it is pushed back level. Pushed up the face instead, the
      // car's speed would turn into a leap up and over it.
      // It is met like a solid obstacle (pushed out, impact impulse) so a
      // fast car can't sink past the edge before a soft spring stops it.
      const side = horizontalEscape(stage, bp.x, bp.y, bp.z, depth, tmp.g);
      if (side < depth) {
        const h = Math.hypot(n.x, n.z);
        // The face's own direction where the slope gives one, else the way out found.
        if (h > 0.05 && (n.x * tmp.g.x + n.z * tmp.g.z) / h > 0.5) n.set(n.x / h, 0, n.z / h);
        else n.copy(tmp.g);
        this.contact(bp, n, side, 'ground');
        continue;
      }
      const vn = vb.dot(n);
      if (vn < -5) {
        const nl = tmp.f.copy(n).applyQuaternion(tmp.q.copy(this.q).invert());
        this.hit(lp, nl.x, nl.y, nl.z, -vn, 'ground');
      }
      // The spring counts only so much depth, and stops pushing once the
      // point already moves out: a deep dig into a bank or a step then eases
      // the car out instead of firing it back.
      const spring = Math.min(depth, BODY_MAX_DEPTH) * 120000 * (1 - smoothstep(1, 3, vn));
      const fn = Math.max(0, spring - vn * 9000);
      const vt = tmp.e.copy(vb).addScaledVector(n, -vn);
      const vtl = vt.length();
      const ff = tmp.f.copy(n).multiplyScalar(fn);
      if (vtl > 0.01) ff.addScaledVector(vt, (-Math.min(fn * 0.5, vtl * m * 2) / vtl));
      this.addForceAt(ff, bp);
      this.bodyScrape = Math.max(this.bodyScrape, vtl);
    }
    if (climbing) this.rockBody(m);

    // ------------------------------------------------------------ body control
    // Damp roll and pitch rates directly (like a sway-damper / "skyhook"):
    // the digressive wheel dampers stay soft over single-wheel bumps, but the
    // body no longer keeps rocking after a turn-in or a bump.
    {
      let contacts = 0;
      for (const wh of this.wheels) if (wh.contact) contacts++;
      if (contacts >= 3 && P.bodyDamping > 0) {
        const rollRate = this.w.dot(this.forward);
        const pitchRate = this.w.dot(this.right);
        const k = P.bodyDamping * (contacts / 4);
        // Once the car is already well over, let it go (don't hold it up).
        const tilt = Math.acos(clamp(this.up.y, -1, 1));
        this.torque.addScaledVector(this.forward, (-rollRate * k * (1 - smoothstep(0.3, 0.6, tilt))) / this.invInertiaLocal.z);
        this.torque.addScaledVector(this.right, (-pitchRate * k) / this.invInertiaLocal.x);
      }
      // Heave (trail buggy): the body's bobbing against the land, which is the
      // ground under it smoothed over a few metres, is damped like roll and
      // pitch, so a run of whoops doesn't set it wallowing.
      if (P.heaveDamping > 0) {
        const g = stage.heightAt(this.p.x, this.p.z);
        const prev = Number.isFinite(this.landY) ? this.landY : g;
        this.landY = prev + (g - prev) * (1 - Math.exp(-dt * HEAVE_LAND));
        const rise = (this.landY - prev) / dt;
        this.force.y -= P.heaveDamping * m * (this.v.y - rise) * (contacts / 4);
      } else this.landY = NaN;
    }

    // ------------------------------------------------------------ aero
    this.force.addScaledVector(this.v, -P.drag * this.effects.drag * this.speed);
    this.force.addScaledVector(this.up, -down2);

    // ------------------------------------------------------------ drift assist
    let grounded = 0;
    for (const wh of this.wheels) if (wh.contact) grounded++;
    this.driftAssist(dt, input, throttle, brake, grounded, pull01);

    // ------------------------------------------------------------ assists
    const gripW = 1 - this.driftW;
    if (grounded >= 2 && this.forwardSpeed > 3 && gripW > 0.001) {
      // Yaw-rate tracking: compare actual rotation with what the steering asks
      // for (bicycle model, limited by available grip) and nudge toward it.
      const yawRate = this.w.dot(this.up);
      const L = 2.52;
      const muG = this.wheels[0].surface ? this.wheels[0].surface.grip * P.gripScale * 9.81 : 8;
      const maxRate = (muG * 1.25 + P.turnAssist * 9.81) / Math.max(this.forwardSpeed, 1);
      const desired = clamp((-this.forwardSpeed * Math.tan(wheelAngle)) / L, -maxRate, maxRate);
      // Let the target build up like tyre forces do, instead of snapping to the steering.
      this.desiredYawF += (desired - this.desiredYawF) * (1 - Math.exp(-dt * 9));
      const hb = input.handbrake > 0.1 ? 0.1 : 1;
      const iy = 1 / this.invInertiaLocal.y;
      let tq = -(yawRate - this.desiredYawF) * iy * 7 * P.yawAssist * hb * gripW;
      // Soft drift-angle limiter.
      const over = Math.abs(this.slipAngle) - P.maxDriftAngle;
      // slip > 0 means travelling to the right of the nose: yaw right (negative) to catch it.
      if (over > 0) tq -= Math.sign(this.slipAngle) * over * iy * 12;
      this.torque.addScaledVector(this.up, tq);
      this.turnAssist(spd, gripW * hb);
    } else this.desiredYawF = this.w.dot(this.up);
    if (pulled && (hand.drag > 0 || hand.carry > 0) && grounded >= 2 && this.speed > 0.5) {
      // The lever's own braking, along the direction of travel. In a turn or a
      // slide it lets go, and part of the speed the sideways tyres scrub off
      // is given back, less the longer it is held: a short pull through a
      // hairpin keeps the car moving, a long one stops it.
      const turning = Math.max(smoothstep(0.2, 0.7, Math.abs(input.steer)), smoothstep(0.08, 0.35, Math.abs(this.slipF)));
      const drag = hand.drag * pull01 * (1 - hand.slideFree * turning) * this.surfaceGripRatio() * 9.81 * m * Math.min(1, this.speed / 3);
      const carry = hand.carry * turning * (1 - smoothstep(0.7, 1.8, this.handbrakeT)) * smoothstep(2, 6, this.speed);
      const k = (drag + (Math.min(0, along) / this.speed) * carry) / this.speed;
      this.force.x -= this.v.x * k;
      this.force.z -= this.v.z * k;
    }
    if (grounded >= 2 && brake > 0.05 && this.speed > 0.5) {
      // Arcade brake assist: extra deceleration along the direction of travel,
      // scaled by the grip under the tyres (so rain, snow and ice still count).
      const gripK = this.surfaceGripRatio();
      const k = (brake * P.brakeAssist * gripK * 9.81 * m * Math.min(1, this.speed / 3)) / this.speed;
      this.force.x -= this.v.x * k;
      this.force.z -= this.v.z * k;
    }

    if (pulled && throttle < 0.05 && grounded >= 2 && this.speed < 3) {
      // Parked: the locked wheels hold the car still, on a slope too. Cancels
      // the speed and the pull along the car's floor, as far as the grip goes.
      const blend = 1 - smoothstep(2, 3, this.speed);
      const u = this.up;
      const hold = tmp.a.copy(this.v).multiplyScalar(m / dt).add(this.force);
      hold.addScaledVector(u, -hold.dot(u));
      const most = PARK_GRIP * this.surfaceGripRatio() * 9.81 * m;
      this.force.addScaledVector(hold, -blend * Math.min(1, most / Math.max(hold.length(), 1e-6)));
      this.w.addScaledVector(u, -this.w.dot(u) * blend * (1 - Math.exp(-dt * 20)));
    }

    // ------------------------------------------------------------ integrate
    this.v.addScaledVector(this.force, dt / m);
    this.applyInvInertia(this.torque, tmp.b);
    this.w.addScaledVector(tmp.b, dt);
    this.w.multiplyScalar(1 - 0.4 * dt);
    if (this.airborne) {
      // Heavier in the air: shorter, flatter hops off crests.
      this.v.y -= 9.81 * (P.airGravity - 1) * dt;
      // A touch of air stability so jumps land nose-first.
      this.w.multiplyScalar(1 - 1.2 * dt);
      // Throttle lifts the nose, brake drops it (trail buggy; 0 on rally cars).
      if (P.airPitch > 0) {
        const want = throttle - brake;
        const rate = this.w.dot(this.right);
        if (want * rate < P.airPitchRate * Math.abs(want)) this.w.addScaledVector(this.right, want * P.airPitch * dt);
      }
      // Trail tuning (0 on every car by default): the nose's own drift in the
      // air, and steering that rolls the body.
      if (P.airNose !== 0) this.w.addScaledVector(this.right, P.airNose * dt);
      if (P.airRoll > 0) {
        const want = input.steer;
        const rate = this.w.dot(this.forward);
        if (want * rate < P.airPitchRate * Math.abs(want)) this.w.addScaledVector(this.forward, want * P.airRoll * dt);
      }
    }
    this.p.addScaledVector(this.v, dt);
    const wq = tmp.q.set(this.w.x, this.w.y, this.w.z, 0).multiply(this.q);
    this.q.x += 0.5 * wq.x * dt;
    this.q.y += 0.5 * wq.y * dt;
    this.q.z += 0.5 * wq.z * dt;
    this.q.w += 0.5 * wq.w * dt;
    this.q.normalize();

    this.collideObstacles(stage, dt);
    if (stage.walls) this.collideWalls(stage.walls, stage);
    this.impact *= Math.exp(-dt * 6);
  }

  private shift(dir: 1 | -1, cut: number): void {
    this.gear += dir;
    this.shiftTimer = cut;
    this.gearTime = 0;
    this.lastShift = dir;
  }

  private hitPoint = new THREE.Vector3();
  private hitDir = new THREE.Vector3();

  private hit(at: THREE.Vector3, nx: number, ny: number, nz: number, speed: number, kind: Hit['kind']): void {
    if (this.hits.length < 32) this.hits.push({ x: at.x, y: at.y, z: at.z, nx, ny, nz, speed, kind });
  }

  /** Grip under the tyres relative to dry gravel, for the arcade assists. */
  private surfaceGripRatio(): number {
    let sum = 0;
    let n = 0;
    for (const wh of this.wheels)
      if (wh.contact && wh.surface) {
        sum += wh.surface.grip;
        n++;
      }
    return n ? clamp(sum / n / 0.82, 0.3, 1.1) : 1;
  }

  /**
   * Arcade turn assist: while gripping, bend the direction of travel toward
   * the steering, beyond what the tyres alone manage. Never tighter than the
   * front wheels point, and it doesn't add or remove speed.
   */
  private turnAssist(lockSpeed: number, weight: number): void {
    const P = this.params;
    const hs = Math.hypot(this.v.x, this.v.z);
    if (hs < 3) return;
    const lock = P.maxSteer * lerp(1, P.highSpeedSteer, smoothstep(0, 40, lockSpeed));
    const steer = clamp(this.steerAngle / lock, -1, 1);
    const geometric = (hs * hs * Math.tan(Math.abs(this.steerAngle))) / 2.52;
    const a = Math.sign(steer) * Math.min(Math.abs(steer) * P.turnAssist * 9.81 * this.surfaceGripRatio(), geometric) * weight;
    // Right of the direction of travel is (-vz, vx).
    this.force.x += (-this.v.z / hs) * a * P.mass;
    this.force.z += (this.v.x / hs) * a * P.mass;
  }

  /**
   * Oversteer assist. The handbrake, or a brake tap with steering, kicks the
   * rear out. While the rear is sliding, steering controls the car's path:
   * into the corner tightens the line, countersteer opens it and catches
   * the slide. The assist keeps the slide angle moderate and catchable,
   * and throttle keeps the speed up.
   */
  private driftAssist(dt: number, input: DriveInput, throttle: number, brake: number, grounded: number, pull01: number): void {
    const P = this.params;
    const hand = this.handbrake;
    const slip = this.slipF;
    this.slipRateF += ((slip - this.prevSlip) / dt - this.slipRateF) * (1 - Math.exp(-dt * 20));
    this.prevSlip = slip;
    const slipRate = this.slipRateF;
    const spd = this.forwardSpeed;
    const k = P.driftAssist;
    if (k <= 0 || grounded < 2 || spd < 4) {
      this.drifting = false;
      // Hand back to grip driving gradually, not in one step.
      this.driftW = Math.max(0, this.driftW - dt * 4);
      return;
    }
    const steer = input.steer;
    const iy = 1 / this.invInertiaLocal.y;

    // Rotation kick: handbrake or brake flick with steering swings the rear out
    // (toward the steering direction) until the slide reaches the target angle.
    const hb = input.handbrake > 0.1 && Math.abs(steer) > 0.2 && spd > 4.5;
    const flick = brake > 0.4 && Math.abs(steer) > 0.6 && spd > 14;
    if (hb || flick) {
      // A bit less angle at high speed, where big slides just scrub speed.
      const fast = smoothstep(14, 32, spd);
      const want = P.driftAngle * Math.min(1, Math.abs(steer) * 1.3) * (hb ? hand.angle : 0.85) * lerp(1, 0.85, fast);
      const sameWay = Math.sign(-slip) === Math.sign(steer) || Math.abs(slip) < 0.02;
      // Count the slide that is already building, so the kick stops in time
      // instead of overshooting the target angle.
      const growing = Math.max(0, Math.sign(slip) * slipRate);
      const have = sameWay ? Math.abs(slip) + growing * 0.15 : 0;
      if (have < want) {
        const kick = 9 * (1 - have / want) * k * (hb ? hand.swing * (0.5 + 0.5 * pull01) : 0.7);
        // Steering right (+) means yaw right, which is negative about the up axis.
        this.torque.addScaledVector(this.up, -Math.sign(steer) * kick * iy);
      }
      if (hb) {
        // Front tyres biting: bend the path toward the steering right away,
        // fading out as the slide controller below takes over.
        const vx = this.v.x;
        const vz = this.v.z;
        const hs = Math.hypot(vx, vz);
        if (hs > 3) {
          const a = Math.min(P.driftCarve * hs * Math.abs(steer), 5) * k * (1 - this.driftW);
          // Right of the direction of travel is (-vz, vx).
          this.force.x += (-vz / hs) * Math.sign(steer) * a * P.mass;
          this.force.z += (vx / hs) * Math.sign(steer) * a * P.mass;
        }
      }
    }

    // Sliding state (with hysteresis).
    // A tight turn has a slip angle at the centre of mass from geometry alone,
    // so also require the rear axle itself to be sliding.
    const rearSlip = Math.atan2(this.v.dot(this.right) + this.w.dot(this.up) * 1.25, Math.max(spd, 1));
    const rearOut = Math.abs(rearSlip) > (this.drifting ? 0.03 : 0.08) && rearSlip * slip > 0;
    this.drifting = rearOut && Math.abs(slip) > (this.drifting ? 0.06 : 0.11) && spd > 5;
    // Blend the slide controller in and out over ~0.2-0.3 s so the handover
    // between grip and sliding never jolts the body.
    // The handbrake brings the path control in faster, so the car turns
    // instead of sliding straight on while the slide is still building.
    const hbHeld = input.handbrake > 0.1 && Math.abs(steer) > 0.2;
    this.driftW = clamp(this.driftW + (this.drifting ? dt * (hbHeld ? 10 : 5) : -dt * 3.5), 0, 1);
    const w = this.driftW * k;
    if (w <= 0) return;
    if (this.drifting || this.driftDir === 0) this.driftDir = -Math.sign(slip) || this.driftDir; // +1: rear out in a right-hander
    const into = clamp(steer * this.driftDir, -1, 1); // 1 = into the corner, -1 = countersteer

    // Keep the slide angle moderate: steering into the corner holds a little
    // more angle, centred or countersteer lets it settle.
    const targetMag = into > 0 ? lerp(0.07, P.driftAngle, into) + 0.04 * throttle * into : 0;
    const err = slip + this.driftDir * targetMag; // slip - targetSlip, targetSlip = -dir * mag
    const yawAcc = clamp(-(11 * err + 5 * slipRate), -11, 11) * w;
    this.torque.addScaledVector(this.up, yawAcc * iy);

    // Path: steering into the corner bends the direction of travel toward the
    // nose; countersteer stops bending it so the car straightens out.
    const vx = this.v.x;
    const vz = this.v.z;
    const hs = Math.hypot(vx, vz);
    if (hs > 3) {
      const ux = vx / hs;
      const uz = vz / hs;
      const fx = this.forward.x;
      const fz = this.forward.z;
      const d = fx * ux + fz * uz;
      let nx = fx - d * ux;
      let nz = fz - d * uz;
      const nl = Math.hypot(nx, nz);
      if (nl > 1e-3) {
        nx /= nl;
        nz /= nl;
        const surf = this.wheels[2].surface;
        const gripRatio = surf ? clamp(surf.grip / 0.82, 0.55, 1.1) : 1;
        const bend = Math.max(0, 0.2 + 0.8 * into);
        // A little more bite at speed so a fast slide still turns the car.
        const cap = lerp(11, 13.5, smoothstep(15, 30, hs));
        const acc = Math.min(P.driftCarve * hs * bend, cap) * (0.55 + 0.45 * throttle) * gripRatio * w;
        this.force.x += nx * acc * P.mass;
        this.force.z += nz * acc * P.mass;
      }
      const keep = 1.2 * throttle * Math.min(1, Math.abs(slip) / 0.25) * w;
      this.force.x += ux * keep * P.mass;
      this.force.z += uz * keep * P.mass;
    }
  }

  /** The road sample the walls were last asked about, and where the car was then. */
  private wallAt = { i: -1, x: 0, z: 0 };

  /**
   * A road with solid sides (expressway.ts): no corner of the body gets past
   * them, however fast, high or sideways it comes. Each corner meets the wall
   * as a contact like any other; the car's middle is held inside in any case.
   */
  private collideWalls(walls: RoadWalls, stage: Stage): void {
    const m = this.wallAt;
    // Followed along the road, so a stretch passing over or under is never
    // mistaken for this one; looked up afresh after a reset or a jump cut.
    // (Where the road has no sides the car may be anywhere, so there too.)
    if (m.i < 0 || walls.open(m.i) || (this.p.x - m.x) ** 2 + (this.p.z - m.z) ** 2 > 9) m.i = stage.nearestIndex(this.p.x, this.p.z);
    if (m.i < 0) return;
    m.i = walls.track(m.i, this.p.x, this.p.z);
    if (walls.sites) {
      // Come round from outside a site: these are not the walls it is between.
      const w = walls.across(m.i, this.p.x, this.p.z);
      if (w.q > w.right + 3 || -w.q > w.left + 3) {
        m.i = -1;
        return;
      }
    }
    m.x = this.p.x;
    m.z = this.p.z;
    const f = tmp.a.set(0, 0, 1).applyQuaternion(this.q);
    const flat = Math.hypot(f.x, f.z);
    const fx = flat > 0.05 ? f.x / flat : 0;
    const fz = flat > 0.05 ? f.z / flat : 1;
    const G = this.geometry;
    const hz = G.halfW + (G.halfL - G.halfW) * Math.min(1, flat);
    this.pushLeft = MAX_PUSH;
    for (const u of [1, -1])
      for (const v of [1, -1]) {
        const x = this.p.x + fx * hz * u + fz * G.halfW * v;
        const z = this.p.z + fz * hz * u - fx * G.halfW * v;
        const w = walls.across(m.i, x, z);
        const pen = w.q > 0 ? w.q - w.right : -w.q - w.left;
        if (pen > 0) {
          const s = w.q > 0 ? -1 : 1;
          this.contact(tmp.c.set(x, this.p.y, z), tmp.b.set(w.nx * s, 0, w.nz * s), pen, 'wall');
        }
        const end = walls.past(x, z, m.i);
        if (end) this.contact(tmp.c.set(x, this.p.y, z), tmp.b.set(end.dx, 0, end.dz), end.over, 'wall');
      }
    // Whatever happened above, the middle of the car stays well inside.
    const w = walls.across(m.i, this.p.x, this.p.z);
    const over = w.q > 0 ? w.q - w.right + 0.5 : -w.q - w.left + 0.5;
    if (over > 0) {
      const s = w.q > 0 ? 1 : -1;
      this.p.x -= w.nx * s * over;
      this.p.z -= w.nz * s * over;
      const out = (this.v.x * w.nx + this.v.z * w.nz) * s;
      if (out > 0) {
        this.v.x -= w.nx * s * out;
        this.v.z -= w.nz * s * out;
      }
    }
  }

  private collideObstacles(stage: Stage, dt: number): void {
    const list = stage.obstaclesNear(this.p.x, this.p.z, tmp.obs);
    stage.bushesNear?.(this.p.x, this.p.z, list);
    let inBrush: Obstacle | null = null;
    if (!list.length) {
      this.brushed = null;
      this.inBush = 0;
      this.climbs.length = 0;
      return;
    }
    // The body's footprint as a box on the ground plane: the heading flattened,
    // shorter as the nose points up or down (a car on its side keeps its length).
    const f = tmp.a.set(0, 0, 1).applyQuaternion(this.q);
    const flat = Math.hypot(f.x, f.z);
    let fx = 0;
    let fz = 1;
    if (flat > 0.05) {
      fx = f.x / flat;
      fz = f.z / flat;
    } else {
      const rt = tmp.a.set(1, 0, 0).applyQuaternion(this.q);
      const rl = Math.hypot(rt.x, rt.z) || 1;
      fx = -rt.z / rl;
      fz = rt.x / rl;
    }
    const G = this.geometry;
    const hz = G.halfW + (G.halfL - G.halfW) * Math.min(1, flat);
    const hx = G.halfW;
    // Lowest point of the body below its centre (it clears low things when it
    // flies over them). Read afresh for each obstacle: a landing lifts the car.
    const under = G.under + 0.6 * (1 - Math.abs(this.up.y));
    const boxes = tmp.boxes;
    boxes.length = 0;
    // Sideways push-out shared by every obstacle this step: a chain of rail
    // posts under the body must not hand the car from one post to the next.
    this.pushLeft = MAX_PUSH;
    this.climbs.length = 0;
    for (const o of list) {
      const bottom = this.p.y - under;
      // Lamp and umbrella poles fall over instead (knock.ts).
      if (o.kind === 'post' || o.knock) continue;
      // A low trail rock: the wheels and the underbody ride on it (next step).
      if (o.climb) {
        const c = o.climb;
        const near = c.reach + G.halfL + 1;
        if ((o.x - this.p.x) ** 2 + (o.z - this.p.z) ** 2 < near * near) {
          if (c.base === undefined) {
            const R = c.reach;
            c.base = stage.heightAt(o.x, o.z);
            c.gx = (stage.heightAt(o.x + R, o.z) - stage.heightAt(o.x - R, o.z)) / (2 * R);
            c.gz = (stage.heightAt(o.x, o.z + R) - stage.heightAt(o.x, o.z - R)) / (2 * R);
          }
          this.climbs.push(o);
        }
        continue;
      }
      if (o.soft) {
        if (this.brush(o, o.soft, fx, fz, hz, hx, bottom, stage, dt)) inBrush = o;
        continue;
      }
      // Up on a deck the car passes under.
      if (o.y0 !== undefined && this.p.y + 1.2 < o.y0) continue;
      if (o.box) {
        // A building: test its walls once, whichever of its circles came up.
        if (boxes.includes(o.box)) continue;
        boxes.push(o.box);
        const top = o.y1 ?? stage.heightAt(o.box.cx, o.box.cz) + obstacleTop(o);
        if (bottom > top) continue;
        this.collideBox(o.box, fx, fz, hz, hx, o.kind, top - bottom);
        continue;
      }
      const orad = o.kind === 'rock' ? o.r * ROCK_REACH : o.r;
      const dx = o.x - this.p.x;
      const dz = o.z - this.p.z;
      const reach = orad + hz + hx;
      if (dx * dx + dz * dz >= reach * reach) continue;
      const top = o.y1 ?? stage.heightAt(o.x, o.z) + obstacleTop(o);
      if (bottom > top) continue;
      // Obstacle centre in the footprint's axes (a along the nose, b across).
      const a = dx * fx + dz * fz;
      const b = dx * fz - dz * fx;
      const ca = clamp(a, -hz, hz);
      const cb = clamp(b, -hx, hx);
      let nA: number;
      let nB: number;
      let pen: number;
      if (ca === a && cb === b) {
        // Centre inside the footprint: out along the shallower side.
        const pa = hz - Math.abs(a);
        const pb = hx - Math.abs(b);
        if (pa < pb) {
          nA = -Math.sign(a) || -1;
          nB = 0;
          pen = pa + orad;
        } else {
          nA = 0;
          nB = -Math.sign(b) || -1;
          pen = pb + orad;
        }
      } else {
        const ea = ca - a;
        const eb = cb - b;
        const d = Math.hypot(ea, eb);
        if (d >= orad) continue;
        nA = ea / d;
        nB = eb / d;
        pen = orad - d;
      }
      // Come down on top of it (a rail, a rock) from a jump: the underbody
      // lands on it and slides off, instead of being shoved out sideways.
      const cx = this.p.x + ca * fx + cb * fz;
      const cz = this.p.z + ca * fz - cb * fx;
      // The underbody's own height over the spot (the car may be rolled or pitched).
      const floor = this.up.y > 0.4 ? this.p.y - 0.3 / this.up.y - (this.up.x * (cx - this.p.x) + this.up.z * (cz - this.p.z)) / this.up.y : bottom;
      const lift = top - floor;
      // Under a part of the body that is up in the air: it passes beneath.
      if (lift <= 0) continue;
      // Barely higher than the underbody (the next post of a rail it rides
      // along, uphill), it is a step to ride up, never a wall.
      if (lift < STEP_UP || (lift < LAND_DEPTH && lift < pen)) {
        const n = tmp.b.set(0, 1, 0);
        if (o.tx !== undefined && o.tz !== undefined) {
          // A barrier's top is narrow and rounded: the car slides off it, to
          // the side its centre is, it leans and it is sliding across (pushed
          // back against that last, it would trip over).
          const px = -o.tz;
          const pz = o.tx;
          const side = (this.p.x - o.x) * px + (this.p.z - o.z) * pz + this.up.x * px + this.up.z * pz + 0.4 * (this.v.x * px + this.v.z * pz);
          const s = side > 0 ? 0.3 : -0.3;
          n.set(px * s, 1, pz * s).normalize();
        }
        this.contact(tmp.c.set(cx, top, cz), n, lift, o.kind);
        continue;
      }
      // Back to world: normal from the obstacle towards the car.
      const n = tmp.b.set(nA * fx + nB * fz, 0, nA * fz - nB * fx);
      if (o.tx !== undefined && o.tz !== undefined) {
        // A post of a barrier (its end posts have no direction and stay
        // round): push square off the barrier's line, to the side the car is
        // on, so the body skates along it instead of catching on each post.
        const px = -o.tz;
        const pz = o.tx;
        const side = (this.p.x - o.x) * px + (this.p.z - o.z) * pz || n.x * px + n.z * pz;
        const s = side >= 0 ? 1 : -1;
        n.set(px * s, 0, pz * s);
      }
      // Contact on the obstacle's surface, at the body's centre height.
      const cp = tmp.c.set(o.x, this.p.y, o.z).addScaledVector(n, orad);
      this.contact(cp, n, pen, o.kind);
    }
    if (!inBrush) this.brushed = null;
    this.inBush = inBrush ? inBrush.scale : 0;
  }

  /** Size (scale) of the bush the car is pushing through, 0 when in none.
   *  Read by the off-road sound. */
  inBush = 0;
  /** The bush the car is pushing through (one knock per bush). */
  private brushed: Obstacle | null = null;

  /**
   * Pushing through a bush: brush drag takes a share of the speed for each
   * metre driven through it (a full-size bush, ~20% at any speed), and the
   * first touch is a light knock. Returns whether the car is in it.
   */
  private brush(o: Obstacle, soft: { reach: number; h: number }, fx: number, fz: number, hz: number, hx: number, bottom: number, stage: Stage, dt: number): boolean {
    const r = soft.reach * o.scale;
    const dx = o.x - this.p.x;
    const dz = o.z - this.p.z;
    const a = dx * fx + dz * fz;
    const b = dx * fz - dz * fx;
    const ea = Math.max(0, Math.abs(a) - hz);
    const eb = Math.max(0, Math.abs(b) - hx);
    if (ea * ea + eb * eb >= r * r) return false;
    if (bottom > stage.heightAt(o.x, o.z) + soft.h * o.scale) return false;
    const hs = Math.hypot(this.v.x, this.v.z);
    if (hs > 0.1) {
      const k = 1 - Math.exp(-BRUSH_DRAG * o.scale * hs * dt);
      this.v.x -= this.v.x * k;
      this.v.z -= this.v.z * k;
    }
    if (this.brushed !== o) {
      this.brushed = o;
      // Where it meets the body, car local (+x left, +z forward).
      const local = this.hitPoint.set(clamp(-b, -hx, hx), 0, clamp(a, -hz, hz));
      const push = this.hitDir.set(dx * fz - dz * fx, 0, -(dx * fx + dz * fz)).normalize();
      this.hit(local, push.x, 0, push.z, hs * BRUSH_KNOCK, 'hedge');
    }
    return true;
  }

  // ---------------------------------------------------------------- climbable rocks
  /** Climbable rocks near the car (from the last obstacle test). */
  private climbs: Obstacle[] = [];
  /** Per wheel: the rock's slope under it along the heading, and how fast it lifts the rim (m/s). */
  private rockSlope = [0, 0, 0, 0];
  private rockRise = [0, 0, 0, 0];
  /** The ground under the car smoothed (heaveDamping). */
  private landY = NaN;
  /** Body velocity last step (wheels with weight move against its change). */
  private prevV = new THREE.Vector3();

  /** Height of a climbable rock's dome at (x, z), -Infinity off every rock.
   *  (The dome stands on the slope of the ground under it: no step at its
   *  edge on a hillside.) */
  private rockAt(x: number, z: number): number {
    let best = -Infinity;
    for (const o of this.climbs) {
      const c = o.climb!;
      const d2 = ((x - o.x) ** 2 + (z - o.z) ** 2) / (c.reach * c.reach);
      if (d2 < 1) best = Math.max(best, c.base! + c.gx! * (x - o.x) + c.gz! * (z - o.z) + c.top * (1 - d2));
    }
    return best;
  }

  /** Where the axle of a wheel of radius `r` at (x, z), rolling along
   *  (hx, hz), rides on the rocks, less `r`: the line the rim rolls along
   *  (-Infinity off every rock). */
  private rockUnderWheel(x: number, z: number, hx: number, hz: number, r: number): number {
    let best = -Infinity;
    for (const o of this.climbs) {
      const c = o.climb!;
      const near = c.reach + r;
      if ((x - o.x) ** 2 + (z - o.z) ** 2 >= near * near) continue;
      const R2 = c.reach * c.reach;
      for (let k = 0; k < RIM_U.length; k++) {
        const u = RIM_U[k] * r;
        const ox = x + hx * u - o.x;
        const oz = z + hz * u - o.z;
        const d2 = (ox * ox + oz * oz) / R2;
        if (d2 < 1) best = Math.max(best, c.base! + c.gx! * ox + c.gz! * oz + c.top * (1 - d2) - RIM_DROP[k] * r);
      }
    }
    return best;
  }

  /** A wheel on (or coming off) a rock: `h` m above the ground it would
   *  otherwise stand on. Keeps the slope and the lift rate for the tyre
   *  forces, and knocks the suspension once when a wheel is hit hard. */
  private rockRide(i: number, h: number, x: number, z: number, hx: number, hz: number, stage: Stage, dt: number): void {
    const wh = this.wheels[i];
    const prev = wh.rock;
    wh.rock = h;
    if (h <= 0) {
      this.rockSlope[i] = this.rockRise[i] = 0;
      wh.rockKnocked = false;
      return;
    }
    const r = this.params.wheelRadius;
    const e = 0.15;
    const at = (s: number) => {
      const px = x + hx * s;
      const pz = z + hz * s;
      return Math.max(this.rockUnderWheel(px, pz, hx, hz, r), stage.heightAt(px, pz));
    };
    this.rockSlope[i] = clamp((at(e) - at(-e)) / (2 * e), -1.5, 1.5);
    const rise = Math.max(0, (h - prev) / dt);
    this.rockRise[i] = rise;
    if (!wh.rockKnocked && rise * ROCK_KNOCK > 5) {
      wh.rockKnocked = true;
      this.hit(wh.local, 0, 1, 0, rise * ROCK_KNOCK, 'landing');
    }
  }

  /** The body's corners and underside against climbable rocks: it rests on
   *  one it has beached on and scrapes over it, and a hard drop onto one is a
   *  knock (as on the ground). */
  private rockBody(m: number): void {
    const G = this.geometry;
    const bp = tmp.a;
    const vb = tmp.d;
    const n = tmp.c;
    const step = (lp: THREE.Vector3) => {
      bp.copy(lp).applyQuaternion(this.q).add(this.p);
      const top = this.rockAt(bp.x, bp.z);
      const pen = top - bp.y;
      if (!(pen > 0)) return;
      // The dome's own slope there (a nose into its flank is pushed back as well as up).
      const e = 0.2;
      const gx = this.rockAt(bp.x + e, bp.z);
      const gx0 = this.rockAt(bp.x - e, bp.z);
      const gz = this.rockAt(bp.x, bp.z + e);
      const gz0 = this.rockAt(bp.x, bp.z - e);
      const dx = Number.isFinite(gx) && Number.isFinite(gx0) ? (gx - gx0) / (2 * e) : 0;
      const dz = Number.isFinite(gz) && Number.isFinite(gz0) ? (gz - gz0) / (2 * e) : 0;
      n.set(-dx, 1, -dz).normalize();
      this.pointVelocity(bp, vb);
      const vn = vb.dot(n);
      if (vn < -5) {
        const nl = tmp.f.copy(n).applyQuaternion(tmp.q.copy(this.q).invert());
        this.hit(lp, nl.x, nl.y, nl.z, -vn, 'ground');
      }
      const depth = pen * n.y;
      const fn = Math.max(0, Math.min(depth, BODY_MAX_DEPTH) * 120000 * (1 - smoothstep(1, 3, vn)) - vn * 9000);
      const vt = tmp.e.copy(vb).addScaledVector(n, -vn);
      const vtl = vt.length();
      const ff = tmp.f.copy(n).multiplyScalar(fn);
      if (vtl > 0.01) ff.addScaledVector(vt, -Math.min(fn * 0.5, vtl * m * 2) / vtl);
      this.addForceAt(ff, bp);
      this.bodyScrape = Math.max(this.bodyScrape, vtl);
    };
    for (const lp of this.bodyPoints) step(lp);
    const lp = tmp.w;
    for (const [sx, sz] of BELLY) step(lp.set(sx * G.halfW, -G.under, sz * G.halfL + (G.boxZ ?? 0)));
  }

  /**
   * A wheel with weight (params.wheelMass) for one step: it sits between the
   * suspension above and the tyre below, which presses on the ground only
   * where the ground (`g`, as a compression of the suspension) is above the
   * wheel. Sets `suspF[i]` (pushing the body) and `wh.tyreForce` (pressing
   * the ground) as their means over the step; returns the wheel's travel.
   */
  private wheelHop(wh: WheelState, i: number, g: number, accUp: number, dt: number, suspF: number[]): number {
    const P = this.params;
    const top = P.restLength + 0.05;
    const gv = Number.isFinite(g) && Number.isFinite(wh.groundComp) ? (g - wh.groundComp) / dt : 0;
    wh.groundComp = Number.isFinite(g) ? g : NaN;
    const otherHub = this.wheels[i ^ 1].hub;
    // Tipped well over (on its side, in a ditch): no wheel hop, the wheels are
    // stiff legs as without weight. (Rays lying along a bank would squash the
    // tyres flat and the wheels would chatter there, keeping the car astir.)
    if (this.up.y < WHEEL_HOP_UP) {
      const c = clamp(Number.isFinite(g) ? g : 0, 0, top);
      const f = this.springForce(c, (c - wh.hub) / dt, otherHub);
      wh.hub = c;
      wh.hubV = 0;
      wh.tyreForce = Number.isFinite(g) && g > 0 ? Math.max(f, 1) : 0;
      suspF[i] = wh.tyreForce > 0 ? f : 0;
      return c;
    }
    // (In the body's frame the wheel feels gravity and the body's own acceleration.)
    const grav = 9.81 * this.up.y + accUp;
    let c = wh.hub;
    let cv = wh.hubV;
    let fs = 0;
    let ft = 0;
    const S = 4;
    const h = dt / S;
    for (let s = 0; s < S; s++) {
      const sq = g - c;
      const fT = sq > 0 ? Math.max(0, P.tyreK * sq + P.tyreDamp * (gv - cv)) : 0;
      let fS = this.springForce(c, cv, otherHub);
      // Metal on metal: the tyre pushes the body straight up.
      if (c >= top && fT > fS) fS = fT;
      cv += ((fT - fS) / P.wheelMass - grav) * h;
      c += cv * h;
      if (c < 0) {
        c = 0;
        if (cv < 0) cv = 0;
      } else if (c > top) {
        c = top;
        if (cv > 0) cv = 0;
      }
      fs += fS;
      ft += fT;
    }
    wh.hub = c;
    wh.hubV = cv;
    wh.tyreForce = ft / S;
    suspF[i] = fs / S;
    return c;
  }

  /** The suspension's push at travel `c` (moving at `vel`), with the
   *  anti-roll bar to the other wheel of the axle and the bump stop (as the
   *  massless wheels' loop in step()). */
  private springForce(c: number, vel: number, other: number): number {
    const P = this.params;
    const knee = 0.2;
    const dv = Math.abs(vel) < knee ? vel : Math.sign(vel) * (knee + (Math.abs(vel) - knee) * 0.3);
    let f = P.springK * c + P.damper * dv * (dv < 0 ? P.reboundRatio : 1) + P.antiRoll * (c - other);
    if (c > P.restLength - P.bumpStop) {
      const depth = c - (P.restLength - P.bumpStop);
      let k = vel < 0 ? P.bumpStopRebound : P.bumpStopK;
      if (P.bumpStopProg > 0) k *= 1 + (P.bumpStopProg * depth) / P.bumpStop;
      f += depth * k;
    }
    return Math.max(0, f);
  }

  /** Car footprint (heading fx, fz; half extents hz along it, hx across) against a box. */
  private collideBox(bx: ObstacleBox, fx: number, fz: number, hz: number, hx: number, kind: Hit['kind'], lift: number): void {
    // Separating axes: the car's two and the box's two.
    const dx = this.p.x - bx.cx;
    const dz = this.p.z - bx.cz;
    const vx = -bx.uz; // box z axis
    const vz = bx.ux;
    const axes = [fx, fz, fz, -fx, bx.ux, bx.uz, vx, vz];
    let best = Infinity;
    let bi = 0;
    for (let k = 0; k < 4; k++) {
      const lx = axes[k * 2];
      const lz = axes[k * 2 + 1];
      const rc = hz * Math.abs(fx * lx + fz * lz) + hx * Math.abs(fz * lx - fx * lz);
      const rb = bx.hw * Math.abs(bx.ux * lx + bx.uz * lz) + bx.hd * Math.abs(vx * lx + vz * lz);
      const over = rc + rb - Math.abs(dx * lx + dz * lz);
      if (over <= 0) return;
      if (over < best) {
        best = over;
        bi = k;
      }
    }
    // Landed on its top (a pier, a low roof): stand on it.
    if (lift < LAND_DEPTH && lift < best) {
      this.contact(tmp.c.set(this.p.x, this.p.y - 0.3, this.p.z), tmp.b.set(0, 1, 0), lift, kind);
      return;
    }
    let nx = axes[bi * 2];
    let nz = axes[bi * 2 + 1];
    if (dx * nx + dz * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    // Contact: on a box face, the car's corner deepest into it; on a car face,
    // the box's corner poking furthest into the car.
    let cx = 0;
    let cz = 0;
    let ext = bi < 2 ? -Infinity : Infinity;
    for (const sa of [-1, 1])
      for (const sb of [-1, 1]) {
        let px: number;
        let pz: number;
        if (bi < 2) {
          px = bx.cx + bx.ux * bx.hw * sa + vx * bx.hd * sb;
          pz = bx.cz + bx.uz * bx.hw * sa + vz * bx.hd * sb;
        } else {
          px = this.p.x + fx * hz * sa + fz * hx * sb;
          pz = this.p.z + fz * hz * sa - fx * hx * sb;
        }
        const t = px * nx + pz * nz;
        if (bi < 2 ? t > ext : t < ext) {
          ext = t;
          cx = px;
          cz = pz;
        }
      }
    const n = tmp.b.set(nx, 0, nz);
    // The contact point moves with the car as it is pushed out (when it is the car's corner).
    const cp = tmp.c.set(cx + (bi < 2 ? 0 : nx * best), this.p.y, cz + (bi < 2 ? 0 : nz * best));
    this.contact(cp, n, best, kind);
  }

  /** Sideways push-out still allowed this step (see collideObstacles). */
  private pushLeft = MAX_PUSH;
  /** Yaw share of the contact being resolved (see CRASH_YAW). */
  private crashYaw = CRASH_YAW;

  /**
   * Pushes the car out along `n` by `pen` and applies the impact at `cp`.
   *
   * A rigid-body impulse with Coulomb friction: the normal part stops (and
   * slightly bounces) the motion into the surface, the friction part can take
   * away at most `mu` times as much of the sliding speed. So a glancing hit
   * keeps most of the car's speed and it scrapes along the wall, while a
   * head-on one stops it. The body crumples and the tyres hold its heading,
   * so the hit turns the car less than a rigid box would (CRASH_YAW).
   */
  private contact(cp: THREE.Vector3, n: THREE.Vector3, pen: number, kind: Hit['kind']): void {
    const sideways = n.y < 0.7;
    if (sideways) {
      // Out sideways: no further than this step's budget allows.
      pen = Math.min(pen, this.pushLeft);
      this.pushLeft -= pen;
    }
    // Held up from below (landed on a rail or a rock), the car tips but isn't
    // twisted round: only a knock from the side turns it.
    this.crashYaw = sideways ? CRASH_YAW : 0;
    this.p.addScaledVector(n, pen);
    const r = tmp.d.subVectors(cp, this.p);
    const vp = this.pointVelocity(cp, tmp.e);
    const vn = vp.dot(n);
    if (vn >= 0) return;
    if (vn < -2.5) {
      const inv = tmp.q.copy(this.q).invert();
      const local = this.hitPoint.copy(cp).sub(this.p).applyQuaternion(inv);
      const push = this.hitDir.copy(n).applyQuaternion(inv);
      this.hit(local, push.x, push.y, push.z, -vn, kind);
    }
    const m = this.params.mass;
    // Normal impulse. Hardly any bounce: the body crumples.
    const jn = (-(1 + CRASH_BOUNCE) * vn) / (1 / m + this.crashAngular(r, n));
    const J = tmp.h.copy(n).multiplyScalar(jn);
    // Friction impulse against the sliding at the contact, capped by Coulomb.
    const vt = tmp.e.addScaledVector(n, -vn);
    const vtl = vt.length();
    if (vtl > 1e-3) {
      const t = vt.multiplyScalar(1 / vtl);
      const jt = Math.min(vtl / (1 / m + this.crashAngular(r, t)), crashFriction(kind) * jn);
      J.addScaledVector(t, -jt);
    }
    this.v.addScaledVector(J, 1 / m);
    this.w.add(this.crashInvInertia(tmp.f.crossVectors(r, J), tmp.g));
    this.impact = Math.max(this.impact, -vn);
  }

  /** World inverse inertia for crash impulses: turning is resisted harder. */
  private crashInvInertia(vIn: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    this.applyInvInertia(vIn, out);
    const yaw = out.dot(this.up);
    return out.multiplyScalar(CRASH_ROLL).addScaledVector(this.up, (this.crashYaw - CRASH_ROLL) * yaw);
  }

  /** Angular part of the effective inverse mass at `r` along `d`. */
  private crashAngular(r: THREE.Vector3, d: THREE.Vector3): number {
    const rxd = tmp.f.crossVectors(r, d);
    return this.crashInvInertia(rxd, tmp.g).cross(r).dot(d);
  }

  /** Wheels the car stands on: touching the ground under the body (not lying
   *  along it) and carrying real weight. Under two, it's on its side or roof. */
  wheelsDown(): number {
    return this.standing;
  }

  get kmh(): number {
    return Math.abs(this.forwardSpeed) * 3.6;
  }

  get gearLabel(): string {
    return this.gear === 0 ? 'R' : this.gear === 1 ? 'N' : String(this.gear - 1);
  }
}
