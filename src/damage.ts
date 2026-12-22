// Crash damage as plain data: where the car has been hit, what is broken, and
// the (mild) effect on driving. The car model reads this to bend and drop its
// panels; the vehicle reads `effects()`.
//
// Positions are car local: +x left, +y up, +z forward.

import type { EnginePlace } from './cars/specs';
import type { Obstacle } from './stage';

export type DamageMode = 'full' | 'visual' | 'off';

/** One knock, as the physics saw it. */
export interface Hit {
  x: number;
  y: number;
  z: number;
  /** Direction the car was pushed in (car local, unit length). */
  nx: number;
  ny: number;
  nz: number;
  /** Closing speed, m/s. */
  speed: number;
  kind: Obstacle['kind'] | 'ground' | 'landing';
}

/** A dent left in the bodywork. */
export interface Dent {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  depth: number;
  radius: number;
}

/** How the car drives when damaged. All neutral on a healthy car. */
export interface DriveEffects {
  power: number; // engine torque multiplier
  steerBias: number; // rad of wheel angle, + pulls right
  grip: [number, number, number, number]; // FL FR RL RR
  downforce: number;
  drag: number;
}

export const noEffects = (): DriveEffects => ({ power: 1, steerBias: 0, grip: [1, 1, 1, 1], downforce: 1, drag: 1 });

/** 0 sound, 1 loose or cracked, 2 gone or smashed. */
export type PartState = 0 | 1 | 2;

export type Breakable =
  | 'bumperF'
  | 'bumperR'
  | 'bonnet'
  | 'wing'
  | 'mirrorL'
  | 'mirrorR'
  | 'flaps'
  | 'windscreen'
  | 'rearGlass'
  | 'glassL'
  | 'glassR';

/** How hard each kind of thing hits back. Spectators never damage anything. */
const HARDNESS: Record<Hit['kind'], number> = {
  tree: 1,
  rock: 1,
  wall: 0.9,
  house: 1,
  post: 0.6,
  bale: 0.3,
  hedge: 0.3,
  person: 0,
  ground: 0.45,
  landing: 0.5,
};

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const COOLDOWN = 0.18;
/** How much of a knock to the nose, the tail or the flanks beside it reaches the engine. */
const ENGINE_REACH: Record<EnginePlace, { front: number; rear: number; side: number }> = {
  front: { front: 0.7, rear: 0, side: 0 },
  mid: { front: 0.12, rear: 0.35, side: 0.55 },
  rear: { front: 0.12, rear: 0.7, side: 0.35 },
};

export class Damage {
  front = 0;
  rear = 0;
  left = 0;
  right = 0;
  roof = 0;
  engine = 0;
  /** Where the car being driven carries it. */
  engineAt: EnginePlace = 'front';
  /** -1 pulls left .. 1 pulls right. */
  steering = 0;
  susp: [number, number, number, number] = [0, 0, 0, 0];
  headL = false;
  headR = false;
  tailL = false;
  tailR = false;
  dents: Dent[] = [];
  /** Bumped on every change, so views know when to redraw. */
  version = 0;
  private mirrorL = false;
  private mirrorR = false;
  private cooldown = 0;

  reset(): void {
    this.front = this.rear = this.left = this.right = this.roof = this.engine = this.steering = 0;
    this.susp = [0, 0, 0, 0];
    this.headL = this.headR = this.tailL = this.tailR = this.mirrorL = this.mirrorR = false;
    this.dents = [];
    this.cooldown = 0;
    this.version++;
  }

  tick(dt: number): void {
    if (this.cooldown > 0) this.cooldown -= dt;
  }

  /**
   * Takes the knocks from one physics step and applies the hardest. Returns its
   * strength 0..1, or 0 if nothing was damaged.
   */
  apply(hits: Hit[]): number {
    if (!hits.length || this.cooldown > 0) return 0;
    let best: Hit | null = null;
    let amount = 0;
    for (const h of hits) {
      // Below a brisk walking pace nothing bends; the ground needs a real slam.
      const from = h.kind === 'ground' || h.kind === 'landing' ? 5 : 3;
      const a = clamp01((h.speed - from) / 18) * HARDNESS[h.kind];
      if (a > amount) {
        amount = a;
        best = h;
      }
    }
    if (!best || amount < 0.03) return 0;
    this.cooldown = COOLDOWN;
    this.version++;
    const h = best;

    if (h.kind === 'landing') {
      // Bottoming out bends suspension, not panels.
      const i = (h.z > 0 ? 0 : 2) + (h.x > 0 ? 0 : 1);
      this.susp[i] = clamp01(this.susp[i] + amount * 0.5);
      return amount;
    }

    const add = amount * 0.9;
    const onRoof = h.y > 0.55 || (h.kind === 'ground' && h.ny < -0.5);
    if (onRoof) this.roof = clamp01(this.roof + add);
    else if (h.kind === 'ground') {
      // A nose or tail first landing scrapes that end.
      if (h.z > 0) this.front = clamp01(this.front + add * 0.5);
      else this.rear = clamp01(this.rear + add * 0.5);
    } else if (h.z > 1.1 && h.nz < -0.4) {
      this.front = clamp01(this.front + add);
      this.engine = clamp01(this.engine + amount * ENGINE_REACH[this.engineAt].front);
      if (amount > 0.1) {
        if (h.x > -0.25) this.headL = true;
        if (h.x < 0.25) this.headR = true;
      }
      if (amount > 0.4 && h.x > 0.4) this.mirrorL = true;
      if (amount > 0.4 && h.x < -0.4) this.mirrorR = true;
    } else if (h.z < -1.1 && h.nz > 0.4) {
      this.rear = clamp01(this.rear + add);
      this.engine = clamp01(this.engine + amount * ENGINE_REACH[this.engineAt].rear);
      if (amount > 0.12) {
        if (h.x > -0.25) this.tailL = true;
        if (h.x < 0.25) this.tailR = true;
      }
    } else if (h.x > 0) {
      this.left = clamp01(this.left + add);
      if (amount > 0.1 && h.z > -0.3) this.mirrorL = true;
    } else {
      this.right = clamp01(this.right + add);
      if (amount > 0.1 && h.z > -0.3) this.mirrorR = true;
    }

    // A side-on knock into the engine bay: behind the seats for a mid engine,
    // out by the tail for a rear one.
    const inBay = this.engineAt === 'mid' ? h.z < 0 && h.z > -1.4 : h.z < -1.1 && h.nz <= 0.4;
    if (inBay && Math.abs(h.nx) > 0.5 && !onRoof && h.kind !== 'ground') this.engine = clamp01(this.engine + amount * ENGINE_REACH[this.engineAt].side);

    // A knock near a wheel bends its suspension; near the front it also knocks
    // the tracking out, so the car pulls towards the side that was hit.
    if (!onRoof && Math.abs(h.x) > 0.3 && Math.abs(Math.abs(h.z) - 1.26) < 0.8) {
      const i = (h.z > 0 ? 0 : 2) + (h.x > 0 ? 0 : 1);
      this.susp[i] = clamp01(this.susp[i] + amount * 0.6);
      if (h.z > 0) this.steering = Math.max(-1, Math.min(1, this.steering + (h.x > 0 ? -1 : 1) * amount * 0.8));
    }

    if (h.kind !== 'ground' || onRoof) this.addDent(h, amount);
    return amount;
  }

  private addDent(h: Hit, amount: number): void {
    const x = Math.max(-0.92, Math.min(0.92, h.x));
    const y = onRoofY(h);
    const z = Math.max(-2.1, Math.min(2.1, h.z));
    const depth = 0.05 + amount * 0.24;
    const radius = 0.45 + amount * 0.5;
    // Hitting the same spot again deepens the dent rather than adding one.
    const near = this.dents.find((d) => Math.hypot(d.x - x, d.y - y, d.z - z) < 0.3 && d.dx * h.nx + d.dy * h.ny + d.dz * h.nz > 0.7);
    if (near) {
      near.depth = Math.min(0.34, near.depth + depth * 0.6);
      near.radius = Math.max(near.radius, radius);
      return;
    }
    this.dents.push({ x, y, z, dx: h.nx, dy: h.ny, dz: h.nz, depth: Math.min(0.32, depth), radius });
    if (this.dents.length > 24) this.dents.shift();
  }

  part(p: Breakable): PartState {
    const state = (v: number, loose: number, gone: number): PartState => (v >= gone ? 2 : v >= loose ? 1 : 0);
    switch (p) {
      case 'bumperF':
        return state(this.front, 0.32, 0.7);
      case 'bumperR':
        return state(this.rear, 0.32, 0.7);
      case 'bonnet':
        return state(this.front, 0.5, 2);
      case 'wing':
        return state(Math.max(this.rear, this.roof * 0.7), 0.4, 0.75);
      case 'mirrorL':
        return this.mirrorL ? 2 : 0;
      case 'mirrorR':
        return this.mirrorR ? 2 : 0;
      case 'flaps':
        return state(this.rear, 2, 0.55);
      case 'windscreen':
        return state(Math.max(this.front * 0.75, this.roof), 0.35, 0.85);
      case 'rearGlass':
        return state(Math.max(this.rear, this.roof), 0.35, 0.7);
      case 'glassL':
        return state(Math.max(this.left, this.roof), 0.28, 0.6);
      case 'glassR':
        return state(Math.max(this.right, this.roof), 0.28, 0.6);
    }
  }

  /** Overall condition, 0 (fresh) .. 1 (wreck), for the results screen. */
  get total(): number {
    return clamp01((this.front + this.rear + this.left + this.right + this.roof) / 3);
  }

  get any(): boolean {
    return this.total > 0 || this.susp.some((s) => s > 0);
  }

  effects(out: DriveEffects): DriveEffects {
    // Deliberately gentle: a battered car is a handicap, never undriveable.
    out.power = 1 - 0.2 * clamp01((this.engine - 0.2) / 0.8);
    out.steerBias = 0.017 * this.steering;
    for (let i = 0; i < 4; i++) out.grip[i] = 1 - 0.08 * this.susp[i];
    const wing = this.part('wing');
    if (wing === 2) {
      out.grip[2] *= 0.97;
      out.grip[3] *= 0.97;
    }
    out.downforce = wing === 2 ? 0.35 : 1;
    out.drag = 1 + (this.part('bonnet') ? 0.05 : 0) + (this.part('bumperF') === 1 ? 0.03 : 0);
    return out;
  }
}

/** Roof knocks dent the roof; everything else stays at bumper-to-belt height. */
function onRoofY(h: Hit): number {
  return h.y > 0.55 || h.ny < -0.5 ? 0.8 : Math.max(-0.2, Math.min(0.3, h.y));
}
