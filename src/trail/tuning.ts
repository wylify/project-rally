// Live tuning of the trail Baja Bug (the T panel while a trail run is on).
//
// A tuning override is a value the player set in the panel, kept in this
// browser (localStorage) until RESET TO DEFAULTS. It is never part of a record
// or a ghost: a run driven with overrides is not banked (main.ts, finishTrail),
// and the HUD shows TUNED while any are set.
//
// The defaults are the bug's own (BUGGY_PARAMS, BUGGY_GEOMETRY): with no
// overrides the car is exactly what makeBuggy() makes, so the benches and the
// fingerprint never see this module.

import { classify } from '../tires';
import type { Surface } from '../biomes';
import type { Vehicle, VehicleGeometry, VehicleParams } from '../vehicle';
import { BUGGY_GEOMETRY, buggyParams } from './vehicle';

/** Knobs that are not a VehicleParams field: layout and ground. */
export type ExtraKey = 'rearWeight' | 'comUp' | 'inertia' | 'grip.loose' | 'grip.sand' | 'grip.mud' | 'grip.grass' | 'grip.snow';
export type TuneKey = keyof VehicleParams | ExtraKey;

export interface TuneKnob {
  key: TuneKey;
  label: string;
  min: number;
  max: number;
  step: number;
}
export interface TuneGroup {
  name: string;
  /** One line on what the group does (shown as the folder's first row). */
  about: string;
  knobs: TuneKnob[];
}

const k = (key: TuneKey, label: string, min: number, max: number, step: number): TuneKnob => ({ key, label, min, max, step });

/** Wheelbase of the bug (m): the front axle is at +1.42, the rear at -1.38. */
const FRONT_Z = BUGGY_GEOMETRY.frontZ;
const WHEELBASE = BUGGY_GEOMETRY.frontZ - BUGGY_GEOMETRY.rearZ;
/** Share of the weight on the rear wheels as built (%): the centre of mass over the middle. */
const REAR_WEIGHT = (FRONT_Z / WHEELBASE) * 100;

/** The panel, group by group. */
export const TUNE_GROUPS: TuneGroup[] = [
  {
    name: 'Engine & brakes',
    about: 'pull up hills and top speed',
    knobs: [
      k('peakTorque', 'engine torque (Nm)', 200, 800, 5),
      k('redline', 'redline (rpm)', 5000, 9000, 100),
      k('finalDrive', 'final drive (higher = shorter gears)', 4, 10, 0.05),
      k('brakeForce', 'brake force (per wheel)', 3000, 16000, 100),
      k('brakeBias', 'brake bias (front share)', 0.3, 0.8, 0.01),
      k('brakeAssist', 'brake assist (g)', 0, 1.2, 0.01),
      k('drag', 'air drag', 0.1, 1, 0.01),
    ],
  },
  {
    name: 'Grip',
    about: 'how hard the tires hold, per ground',
    knobs: [
      k('gripScale', 'overall tire grip', 0.8, 2.2, 0.01),
      k('driveGrip', 'drive & brake grip (along)', 0.6, 1.8, 0.01),
      k('sideGrip', 'cornering grip (across)', 0.6, 1.8, 0.01),
      k('grip.loose', 'on dirt / gravel / hardpack ×', 0.5, 1.8, 0.01),
      k('grip.sand', 'on sand ×', 0.5, 1.8, 0.01),
      k('grip.mud', 'on mud / peat ×', 0.5, 1.8, 0.01),
      k('grip.grass', 'on grass / undergrowth ×', 0.5, 1.8, 0.01),
      k('grip.snow', 'on snow ×', 0.5, 1.8, 0.01),
      k('rearGrip', 'rear cornering grip ×', 0.7, 1.4, 0.01),
      k('frontBite', 'front bite (less push wide)', 0, 1, 0.01),
      k('loadSensitivity', 'grip lost under load', 0, 0.3, 0.01),
      k('handbrakeGrip', 'handbrake rear grip', 0.1, 1, 0.01),
    ],
  },
  {
    name: 'Assists & steering',
    about: 'arcade helpers and how quick the steering is',
    knobs: [
      k('turnAssist', 'turn assist (g)', 0, 1.2, 0.01),
      k('driftAssist', 'drift assist (0 = off)', 0, 1.5, 0.01),
      k('driftAngle', 'drift: max slide angle (rad)', 0.1, 0.8, 0.01),
      k('driftCarve', 'drift: turn while sliding', 0, 1.6, 0.01),
      k('yawAssist', 'stability assist', 0, 1.5, 0.01),
      k('countersteer', 'countersteer assist', 0, 1.5, 0.01),
      k('maxSteer', 'steering lock (rad)', 0.3, 0.9, 0.01),
      k('highSpeedSteer', 'lock left at speed', 0.15, 1, 0.01),
      k('steerRate', 'steering speed', 1, 8, 0.1),
    ],
  },
  {
    name: 'Drive split',
    about: 'which wheels push',
    knobs: [
      k('frontDrive', 'front share of the drive (0 = rear only)', 0, 1, 0.01),
      k('powerUndersteer', 'power eats front cornering grip', 0, 1, 0.01),
    ],
  },
  {
    name: 'Weight & balance',
    about: 'where the weight sits (a VW engine hangs out the back)',
    knobs: [
      k('mass', 'mass (kg)', 900, 2200, 10),
      k('rearWeight', 'weight on the rear wheels (%)', 35, 70, 0.5),
      k('comUp', 'center of mass raised (m)', -0.3, 0.3, 0.01),
      k('inertia', 'pitch & yaw inertia ×', 0.6, 1.6, 0.01),
    ],
  },
  {
    name: 'Suspension',
    about: 'springs, dampers and landings',
    knobs: [
      k('springK', 'spring rate (N/m)', 8000, 50000, 250),
      k('damper', 'damping, bump', 800, 8000, 50),
      k('reboundRatio', 'damping, rebound ×', 1, 3, 0.05),
      k('restLength', 'travel / ride height (m)', 0.35, 0.8, 0.01),
      k('antiRoll', 'anti-roll', 0, 20000, 250),
      k('bodyDamping', 'body rocking damping', 0, 30, 0.5),
      k('bumpStop', 'bump stop length (m)', 0.02, 0.25, 0.005),
      k('bumpStopK', 'bump stop stiffness', 40000, 300000, 1000),
      k('bumpStopRebound', 'bump stop rebound', 10000, 150000, 1000),
      k('bumpStopProg', 'bump stop progression', 0, 8, 0.1),
      k('landingSpeed', 'landing knock from (m/s)', 4, 20, 0.5),
      k('landingSoak', 'landing soaked up (m/s)', 0, 12, 0.5),
    ],
  },
  {
    name: 'Air',
    about: 'control and attitude in jumps',
    knobs: [
      k('airPitch', 'throttle/brake pitch in the air', 0, 3, 0.05),
      k('airPitchRate', 'fastest air pitch/roll (rad/s)', 0.2, 3, 0.05),
      k('airNose', 'nose drift in the air (+ up, - down)', -1.5, 1.5, 0.05),
      k('airRoll', 'steering rolls in the air', 0, 3, 0.05),
      k('airGravity', 'air gravity (higher = shorter jumps)', 1, 1.6, 0.01),
    ],
  },
  {
    name: 'Stability',
    about: 'rollovers and wild springs',
    knobs: [
      k('rollover', 'rollover trip (0 = cannot roll)', 0, 2, 0.05),
      k('rollCentre', 'roll center (higher = less lean)', 0, 1, 0.01),
      k('springGuard', 'spring guard (1 = springs never fling)', 0, 1, 0.05),
    ],
  },
];

/** The defaults of the extra knobs (all neutral). */
const EXTRA_DEFAULTS: Record<ExtraKey, number> = {
  rearWeight: Math.round(REAR_WEIGHT * 10) / 10,
  comUp: 0,
  inertia: 1,
  'grip.loose': 1,
  'grip.sand': 1,
  'grip.mud': 1,
  'grip.grass': 1,
  'grip.snow': 1,
};

/**
 * Rear-engine starting point (one click in the panel; NOT the default):
 * weight back over the rear wheels, drive mostly to the rear, a touch more
 * pitch inertia and a nose that lifts a little in the air.
 */
export const REAR_ENGINE_PRESET: Partial<Record<TuneKey, number>> = {
  rearWeight: 60,
  frontDrive: 0.2,
  inertia: 1.1,
  airNose: 0.2,
};

/** Every knob's default (the bug as makeBuggy() builds it). */
export function tuneDefaults(): Record<TuneKey, number> {
  return { ...buggyParams(), ...EXTRA_DEFAULTS };
}

const STORE = 'rally.trailTuning';
const PARAM_KEYS = new Set<string>(Object.keys(buggyParams()));
const isParam = (key: TuneKey): key is keyof VehicleParams => PARAM_KEYS.has(key);

/** The tuning state the panel binds to: one number per knob. */
export class TrailTuning {
  readonly defaults = tuneDefaults();
  /** The panel's values (defaults unless overridden). */
  readonly values: Record<TuneKey, number> = { ...this.defaults };
  private gripCache = new Map<string, number>();

  constructor() {
    this.load();
  }

  /** Keys set away from their defaults. */
  changed(): TuneKey[] {
    return (Object.keys(this.values) as TuneKey[]).filter((key) => this.values[key] !== this.defaults[key]);
  }

  /** Any override set. */
  get active(): boolean {
    return this.changed().length > 0;
  }

  /** Puts every override (and the default of every other knob) on `car`, which is the bug. */
  apply(car: Vehicle): void {
    for (const key of Object.keys(this.values) as TuneKey[]) if (isParam(key)) (car.params as Record<string, number>)[key] = this.values[key];
    this.applyLayout(car);
  }

  /** One knob changed in the panel: onto `car` at once, and kept. */
  set(car: Vehicle, key: TuneKey): void {
    if (isParam(key)) (car.params as Record<string, number>)[key] = this.values[key];
    else this.applyLayout(car);
    if (key === 'mass') car.updateInertia();
    this.save();
  }

  /** Back to the defaults (overrides dropped). */
  reset(car: Vehicle | null): void {
    Object.assign(this.values, this.defaults);
    if (car) this.apply(car);
    this.save();
  }

  /** Sets the preset's knobs (others are kept). */
  preset(car: Vehicle | null, p: Partial<Record<TuneKey, number>>): void {
    Object.assign(this.values, p);
    if (car) this.apply(car);
    this.save();
  }

  /** The overrides as a short line to paste: `TRAIL TUNING {"frontDrive":0.2,...}`. */
  copyText(): string {
    const o: Record<string, number> = {};
    for (const key of this.changed()) o[key] = this.values[key];
    return `TRAIL TUNING ${JSON.stringify(o)}`;
  }

  /**
   * Where the drawn body sits from the physics centre (car local, m): the
   * model is built around the bug's own centre, so a moved centre of mass
   * must not move the body against its wheels.
   */
  readonly bodyOffset = { y: 0, z: 0 };

  /** Geometry, inertia and ground grip from the layout and grip knobs. */
  private applyLayout(car: Vehicle): void {
    const v = this.values;
    const d = this.defaults;
    // Centre of mass back by `back` and up by `up` (old body frame).
    const back = v.rearWeight === d.rearWeight ? 0 : (v.rearWeight / 100) * WHEELBASE - FRONT_Z;
    const up = v.comUp;
    const G = BUGGY_GEOMETRY;
    const g: VehicleGeometry =
      back === 0 && up === 0 && v.inertia === 1
        ? G
        : {
            ...G,
            frontZ: G.frontZ + back,
            rearZ: G.rearZ + back,
            wheelY: G.wheelY - up,
            under: G.under + up,
            top: G.top - up,
            boxZ: back,
            // (Pitch and yaw inertia go with the length squared: about × the knob.)
            inertia: [G.inertia[0], G.inertia[1], G.inertia[2] * Math.sqrt(v.inertia)],
            resetLift: G.resetLift + up,
          };
    car.setGeometry(g);
    this.bodyOffset.y = -up;
    this.bodyOffset.z = back;
    this.gripCache.clear();
    const ground = (['grip.loose', 'grip.sand', 'grip.mud', 'grip.grass', 'grip.snow'] as const).some((key) => v[key] !== 1);
    car.surfaceGrip = ground ? (s) => this.groundGrip(s) : null;
  }

  /** The grip knob for the ground `s` (by its name, cached). */
  private groundGrip(s: Surface): number {
    let m = this.gripCache.get(s.name);
    if (m === undefined) {
      m = this.values[`grip.${groundClass(s)}`];
      this.gripCache.set(s.name, m);
    }
    return m;
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(STORE);
      if (!raw) return;
      const o = JSON.parse(raw)?.overrides as Record<string, unknown> | undefined;
      if (!o) return;
      for (const [key, val] of Object.entries(o)) if (key in this.values && typeof val === 'number' && Number.isFinite(val)) this.values[key as TuneKey] = val;
    } catch {
      // No storage (private window, a bench): no overrides.
    }
  }

  save(): void {
    try {
      const o: Record<string, number> = {};
      for (const key of this.changed()) o[key] = this.values[key];
      if (Object.keys(o).length) localStorage.setItem(STORE, JSON.stringify({ note: 'trail tuning override (T panel), not a record', overrides: o }));
      else localStorage.removeItem(STORE);
    } catch {
      // Not kept; still applied.
    }
  }
}

/** Which ground grip knob a surface falls under. */
export function groundClass(s: Surface): 'loose' | 'sand' | 'mud' | 'grass' | 'snow' {
  const n = s.name;
  if (/grass|undergrowth|moss|heather|fern/.test(n)) return 'grass';
  const { cls } = classify(s);
  if (cls === 'sand' || cls === 'mud') return cls;
  if (cls === 'snow' || cls === 'ice') return 'snow';
  return 'loose';
}
