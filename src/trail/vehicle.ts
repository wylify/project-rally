// The trail buggy's chassis: where its wheels and body are, and how it is
// sprung, driven and helped. It is the same raycast vehicle as the rally cars
// (vehicle.ts) with a different layout and setup.
//
// The layout matches the Baja Bug model (BUGGY_LAYOUT in buggyParts.ts):
// suspension mounts at ±0.95 m, 0.14 m up, axles at +1.42 / -1.38 m,
// 0.51 m wheels on 0.62 m of travel.
//
// Tuned with scripts/trail-bench.ts: it rides whoops at speed, lands its big
// jumps nose-level with the throttle held, can be pitched in the air, crawls
// a rock garden, and drives the fixed trail stages on autopilot.

import { Vehicle, defaultParams } from '../vehicle';
import type { VehicleGeometry, VehicleParams } from '../vehicle';

export const BUGGY_GEOMETRY: VehicleGeometry = {
  wheelX: 0.95,
  wheelY: 0.14,
  frontZ: 1.42,
  rearZ: -1.38,
  halfW: 1.0,
  halfL: 2.2,
  under: 0.3,
  // (The roof lamps and rack reach y 1.27: a roll onto the roof lands on them.)
  top: 1.3,
  inertia: [2.0, 1.45, 4.2],
  resetLift: 1.0,
};

/** Everything the buggy sets differently from the rally defaults. */
export const BUGGY_PARAMS: Partial<VehicleParams> = {
  mass: 1500,
  restLength: 0.62,
  wheelRadius: 0.51,
  springK: 20000,
  damper: 2800,
  reboundRatio: 1.7,
  antiRoll: 6000,
  bumpStop: 0.1,
  bumpStopK: 120000,
  bumpStopRebound: 40000,
  bumpStopProg: 3,
  airGravity: 1.12,
  airPitch: 1,
  airPitchRate: 1,
  // Long travel takes big landings: only a hard slam onto the bump stops
  // knocks it, and then as if a little slower (WP7 C5; a rally car: 5 and 0).
  landingSpeed: 12,
  landingSoak: 6,
  // Springs fade as the bug tips over and never fling a corner out: a steep
  // face, a landing on a tilt or a roll can't catapult it (WP7 C3/C4).
  springGuard: 1,
  // Big wheels: a shorter final drive keeps the pull, a bigger motor the pace.
  peakTorque: 420,
  redline: 6800,
  finalDrive: 6.87,
  frontDrive: 0.35,
  // Long travel soaks up the ground; the helpers do less than on a rally car.
  turnAssist: 0.32,
  yawAssist: 0.38,
  countersteer: 0.3,
  driftAssist: 0.75,
  drag: 0.5,
  downforce: 0.2,
};

/** The full parameter set of the buggy. */
export function buggyParams(): VehicleParams {
  return { ...defaultParams, ...BUGGY_PARAMS };
}

/** Makes `car` the buggy (layout and setup). */
export function makeBuggy(car: Vehicle): Vehicle {
  Object.assign(car.params, buggyParams());
  car.setGeometry(BUGGY_GEOMETRY);
  return car;
}

/** Makes `car` a rally car again (layout and default setup; the car's own tuning goes on top). */
export function makeRallyCar(car: Vehicle, geometry: VehicleGeometry): Vehicle {
  Object.assign(car.params, defaultParams);
  car.surfaceGrip = null;
  car.setGeometry(geometry);
  return car;
}
