// People get out of the car's way: spectators behind their tape and the guests
// strolling an onsen street see it coming, hurry off its path (toward the
// houses) and walk back once it has gone. Looks only: no colliders, no damage,
// nothing of the car or the stage changes. Groups (one person, or a pair under
// one umbrella) move as one; only those near the car are worked on; nothing is
// allocated per frame. Drawing is the owner's (`draw`): see peopleDraw.ts.
// No three.js in here: scripts/people-sim.ts drives cars through it.

import type { Obstacle } from './stage';
import { creekRuns, inChannel, type StreamHost } from './nipponStream';

export interface PeopleWorld {
  distanceToRoad(x: number, z: number): number;
  nearestIndex(x: number, z: number): number;
  halfAt(i: number): number;
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
  obstaclesNear(x: number, z: number, out: Obstacle[]): Obstacle[];
  heightAt(x: number, z: number): number;
  waterLevel: number | null;
  creekHost?: StreamHost | null;
}

export interface CarState {
  x: number;
  z: number;
  /** World velocity on the ground plane. */
  vx: number;
  vz: number;
  /** Unit heading. */
  fx: number;
  fz: number;
  halfW: number;
  halfL: number;
}

export interface GroupSpec {
  /** Who made it (forgotten with it). */
  owner: object;
  /** Home spot of each member. */
  members: { x: number; z: number }[];
  /** Ground under a spot, as the owner draws it. */
  ground(x: number, z: number): number;
  /** Which way they face at home (atan2(x, z)). */
  yaw: number;
  /** Onsen guests: give a passing car far more room, and some stroll. */
  guest?: boolean;
  stroll?: boolean;
  /** On a footbridge: may only move along this unit axis, `span` m each way over the water. */
  deck?: { ax: number; az: number; span: number };
  /** Draw the group moved by (dx, dz), raised by dy, turned by `turn` about its centre. */
  draw(dx: number, dz: number, dy: number, turn: number): void;
}

interface Group extends GroupSpec {
  cx: number;
  cz: number;
  /** Members about the centre, at home. */
  rx: number[];
  rz: number[];
  y0: number;
  /** Where the group is (offset from home), its turn and where it is heading. */
  ox: number;
  oz: number;
  turn: number;
  tx: number;
  tz: number;
  fleeing: boolean;
  calm: number;
  retry: number;
  speed: number;
  phase: number;
  /** The turn that has them facing the road (a pair then stands side by side along it). */
  face: number;
  /** Stroll: unit direction, or null when there is no room to. */
  sx: number;
  sz: number;
  strollRoom: number;
  listed: boolean;
  cell: number;
}

const CELL = 24;
/** Groups within this of the car are looked after (m). */
const NEAR = 110;
/** Seconds of the car's path they watch. */
const LOOK = 1.8;
const BODY = 0.3;
const WALK = 0.9;
const STROLL = 0.35;
const STROLL_REACH = 1.6;
const RUN = 3;
const RUN_MAX = 7.5;
const key = (cx: number, cz: number) => (cx + 2048) * 4096 + cz + 2048;

/** Offsets tried, as (away from the road, along it) metres. */
const TRIES: [number, number][] = [];
for (const out of [0.25, 0.5, 0.8, 1.3, 2, 2.8, 3.8, 5]) for (const side of [0, 1, -1, 2.2, -2.2]) TRIES.push([out, side]);
for (const side of [1, -1, 2, -2, 3.2, -3.2, 4.5, -4.5, 6, -6]) TRIES.push([0, side]);
for (const out of [-0.8, -1.6]) for (const side of [2, -2, 4, -4]) TRIES.push([out, side]);
TRIES.sort((a, b) => Math.hypot(a[0], a[1]) + (a[0] < 0 ? 4 : 0) - (Math.hypot(b[0], b[1]) + (b[0] < 0 ? 4 : 0)));

export class PeopleAside {
  private grid = new Map<number, Group[]>();
  private byOwner = new Map<object, Group[]>();
  /** Away from home, strolling or otherwise being worked on. */
  private live: Group[] = [];
  private obs: Obstacle[] = [];
  private time = 0;
  private px = NaN;
  private pz = NaN;
  private world: PeopleWorld | null = null;
  /** For the simulation: how often someone had to be moved at once, and dropped from sight. */
  snaps = 0;
  hidden = 0;

  add(spec: GroupSpec): void {
    const n = spec.members.length;
    const cx = spec.members.reduce((s, m) => s + m.x, 0) / n;
    const cz = spec.members.reduce((s, m) => s + m.z, 0) / n;
    const h = Math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453;
    const g: Group = {
      ...spec,
      cx,
      cz,
      rx: spec.members.map((m) => m.x - cx),
      rz: spec.members.map((m) => m.z - cz),
      y0: spec.ground(cx, cz),
      ox: 0,
      oz: 0,
      turn: 0,
      tx: 0,
      tz: 0,
      fleeing: false,
      calm: 0,
      retry: 0,
      speed: RUN,
      face: 0,
      phase: (h - Math.floor(h)) * Math.PI * 2,
      sx: Math.sin(spec.yaw),
      sz: Math.cos(spec.yaw),
      strollRoom: -1,
      listed: false,
      cell: key(Math.floor(cx / CELL), Math.floor(cz / CELL)),
    };
    let cell = this.grid.get(g.cell);
    if (!cell) this.grid.set(g.cell, (cell = []));
    cell.push(g);
    let own = this.byOwner.get(spec.owner);
    if (!own) this.byOwner.set(spec.owner, (own = []));
    own.push(g);
  }

  forget(owner: object): void {
    const own = this.byOwner.get(owner);
    if (!own) return;
    this.byOwner.delete(owner);
    for (const g of own) {
      const cell = this.grid.get(g.cell);
      if (!cell) continue;
      const i = cell.indexOf(g);
      if (i >= 0) cell.splice(i, 1);
      if (!cell.length) this.grid.delete(g.cell);
    }
    this.live = this.live.filter((g) => g.owner !== owner);
  }

  clear(): void {
    this.grid.clear();
    this.byOwner.clear();
    this.live.length = 0;
    this.px = NaN;
    this.world = null;
  }

  /** Everyone back home at once (restart). */
  reset(): void {
    for (const g of this.live) {
      this.home(g);
      g.listed = false;
    }
    this.live.length = 0;
    this.px = NaN;
  }

  /** The onsen guest nearest (x, z) within `range`, for the sound of their sandals (null: none). */
  nearestGuest(x: number, z: number, range: number): { x: number; z: number; d: number; hurrying: boolean } | null {
    const R = Math.ceil(range / CELL);
    const ci = Math.floor(x / CELL);
    const cj = Math.floor(z / CELL);
    let best: Group | null = null;
    let d2 = range * range;
    for (let i = ci - R; i <= ci + R; i++)
      for (let j = cj - R; j <= cj + R; j++) {
        const list = this.grid.get(key(i, j));
        if (list)
          for (const g of list) {
            if (!g.guest) continue;
            const d = (g.cx + g.ox - x) ** 2 + (g.cz + g.oz - z) ** 2;
            if (d < d2) {
              d2 = d;
              best = g;
            }
          }
      }
    return best ? { x: best.cx + best.ox, z: best.cz + best.oz, d: Math.sqrt(d2), hurrying: best.fleeing } : null;
  }

  /** Every member's spot right now (for the simulation). */
  each(f: (x: number, z: number) => void): void {
    for (const list of this.grid.values()) for (const g of list) if (g.calm >= 0) for (let m = 0; m < g.rx.length; m++) f(this.mx(g, m, g.ox, g.turn), this.mz(g, m, g.oz, g.turn));
  }

  private mx(g: Group, m: number, ox: number, turn: number): number {
    return g.cx + ox + g.rx[m] * Math.cos(turn) + g.rz[m] * Math.sin(turn);
  }

  private mz(g: Group, m: number, oz: number, turn: number): number {
    return g.cz + oz - g.rx[m] * Math.sin(turn) + g.rz[m] * Math.cos(turn);
  }

  private home(g: Group): void {
    g.ox = g.oz = g.turn = g.tx = g.tz = g.calm = 0;
    g.fleeing = false;
    g.draw(0, 0, 0, 0);
  }

  /** Would the car, going on as it goes, come within `margin` of (x, z)? */
  private threat(c: CarState, x: number, z: number, margin: number): boolean {
    const speed = Math.hypot(c.vx, c.vz);
    const dx = speed > 1 ? c.vx / speed : c.fx;
    const dz = speed > 1 ? c.vz / speed : c.fz;
    const rx = x - c.x;
    const rz = z - c.z;
    const along = rx * dx + rz * dz;
    const lat = Math.abs(rx * dz - rz * dx);
    const reach = c.halfL + (speed > 1 ? speed * LOOK + 3 : 0.8);
    if (along < -c.halfL - 1.2 || along > reach) return false;
    // (Less sure of its line the further off it is.)
    return lat < c.halfW + margin + Math.min(1.6, Math.max(0, along) * 0.03);
  }

  private margin(g: Group): number {
    // Guests clear the way for a car going by; a crowd only for one that comes at them.
    return BODY + (g.guest ? 2.4 : 0.9);
  }

  private threatened(c: CarState, g: Group, ox: number, oz: number, turn: number, extra: number, m = this.margin(g) + extra): boolean {
    for (let k = 0; k < g.rx.length; k++) if (this.threat(c, this.mx(g, k, ox, turn), this.mz(g, k, oz, turn), m)) return true;
    return false;
  }

  /** Is any member inside the car's outline, where it is now or was a frame ago? */
  private inCar(c: CarState, g: Group, ox: number, oz: number, turn: number, pad: number): boolean {
    for (let k = 0; k < g.rx.length; k++) {
      const x = this.mx(g, k, ox, turn);
      const z = this.mz(g, k, oz, turn);
      for (let s = 0; s <= 1; s++) {
        const rx = x - (s ? this.px : c.x);
        const rz = z - (s ? this.pz : c.z);
        if (Math.abs(rx * c.fx + rz * c.fz) < c.halfL + pad && Math.abs(rx * c.fz - rz * c.fx) < c.halfW + pad) return true;
      }
    }
    return false;
  }

  /** Nothing solid, wet or steep at (x, z) for someone whose home is at height y0. */
  private free(w: PeopleWorld, x: number, z: number, y0: number, ground: Group['ground'], onDeck: boolean): boolean {
    if (!onDeck) {
      const i = w.nearestIndex(x, z);
      if (i >= 0 && w.distanceToRoad(x, z) < w.halfAt(i) + 0.45) return false;
      const host = w.creekHost;
      if (host && creekRuns(host).length && inChannel(host, x, z, BODY)) return false;
      if (w.waterLevel !== null && w.heightAt(x, z) < w.waterLevel + 0.3) return false;
      if (Math.abs(ground(x, z) - y0) > 0.9) return false;
    }
    for (const o of w.obstaclesNear(x, z, this.obs)) {
      if (o.kind === 'person' || o.soft) continue;
      const b = o.box;
      if (b) {
        const rx = x - b.cx;
        const rz = z - b.cz;
        if (Math.abs(rx * b.ux + rz * b.uz) < b.hw + 0.2 && Math.abs(rz * b.ux - rx * b.uz) < b.hd + 0.2) return false;
      } else if ((o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + 0.2) ** 2) return false;
    }
    return true;
  }

  /** Can the whole group walk to offset (ox, oz) and stand there, clear of others? */
  private room(w: PeopleWorld, g: Group, ox: number, oz: number, turn: number): boolean {
    for (let k = 0; k < g.rx.length; k++) {
      const x0 = this.mx(g, k, g.ox, g.turn);
      const z0 = this.mz(g, k, g.oz, g.turn);
      const x1 = this.mx(g, k, ox, turn);
      const z1 = this.mz(g, k, oz, turn);
      const onDeck = !!g.deck && Math.abs(ox * g.deck.ax + oz * g.deck.az) <= g.deck.span;
      if (!this.free(w, x1, z1, g.y0, g.ground, onDeck)) return false;
      // Nothing to walk through on the way (walls, the creek).
      const steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.8);
      for (let s = 1; s < steps; s++) if (!this.free(w, x0 + ((x1 - x0) * s) / steps, z0 + ((z1 - z0) * s) / steps, g.y0, g.ground, onDeck)) return false;
      const ci = Math.floor(x1 / CELL);
      const cj = Math.floor(z1 / CELL);
      for (let i = ci - 1; i <= ci + 1; i++)
        for (let j = cj - 1; j <= cj + 1; j++) {
          const list = this.grid.get(key(i, j));
          if (!list) continue;
          for (const o of list) {
            if (o === g) continue;
            const ax = o.fleeing ? o.tx : o.ox;
            const az = o.fleeing ? o.tz : o.oz;
            if (Math.abs(o.cx + ax - x1) > 2 || Math.abs(o.cz + az - z1) > 2) continue;
            for (let n = 0; n < o.rx.length; n++) if ((this.mx(o, n, ax, o.turn) - x1) ** 2 + (this.mz(o, n, az, o.turn) - z1) ** 2 < 0.2) return false;
          }
        }
    }
    return true;
  }

  /** Picks where to go: off the car's path, away from the road first. Sets tx/tz. */
  private plan(w: PeopleWorld, c: CarState, g: Group): boolean {
    // (Away from the road, and along it.)
    const i = w.nearestIndex(g.cx, g.cz);
    let ax = 0;
    let az = 1;
    if (i >= 0) {
      ax = g.cx - w.xs[i];
      az = g.cz - w.zs[i];
      const l = Math.hypot(ax, az) || 1;
      ax /= l;
      az /= l;
    }
    g.face = Math.atan2(-ax, -az) - g.yaw;
    const turn = g.rx.length > 1 ? g.face : g.turn;
    // As much room as there is: plenty if it can be had, else just clear of the car.
    for (const margin of [this.margin(g) + 0.4, BODY + 0.9, BODY + 0.3]) {
      for (const [out, side] of TRIES) {
        let ox = ax * out - az * side;
        let oz = az * out + ax * side;
        if (g.deck) {
          const t = Math.max(-g.deck.span - 1.5, Math.min(g.deck.span + 1.5, out + side));
          ox = g.deck.ax * t;
          oz = g.deck.az * t;
        }
        if (this.threatened(c, g, ox, oz, turn, 0, margin) || !this.room(w, g, ox, oz, turn)) continue;
        g.tx = ox;
        g.tz = oz;
        return true;
      }
    }
    return false;
  }

  /** The car is all but on them: anywhere clear of it, at once. Gone from sight if there is nowhere. */
  private jump(w: PeopleWorld, c: CarState, g: Group): void {
    this.snaps++;
    // Out of its path if at all possible, not merely out of the car's way for this frame.
    for (const path of [true, false])
      for (let r = 0.4; r <= 9; r += r < 2 ? 0.4 : 0.8)
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          const ox = g.ox + Math.sin(a) * r;
          const oz = g.oz + Math.cos(a) * r;
          if (this.inCar(c, g, ox, oz, g.turn, BODY + 0.05)) continue;
          if (path && this.threatened(c, g, ox, oz, g.turn, 0, BODY + 0.15)) continue;
          let ok = true;
          for (let m = 0; m < g.rx.length && ok; m++) ok = this.free(w, this.mx(g, m, ox, g.turn), this.mz(g, m, oz, g.turn), g.y0, g.ground, !!g.deck);
          if (!ok) continue;
          g.ox = g.tx = ox;
          g.oz = g.tz = oz;
          return;
        }
    g.ox = g.tx = 0;
    g.oz = g.tz = 0;
    // (Below the ground until the car has gone.)
    this.hidden++;
    g.calm = -1;
  }

  private list(g: Group): void {
    if (g.listed) return;
    g.listed = true;
    this.live.push(g);
  }

  update(dt: number, c: CarState, w: PeopleWorld): void {
    if (w !== this.world) {
      this.world = w;
      this.px = NaN;
    }
    this.time += dt;
    const speed = Math.hypot(c.vx, c.vz);
    // A warp or reset: no path between the last spot and this one.
    const jumped = !(Math.hypot(c.x - this.px, c.z - this.pz) < speed * dt * 2 + 4);
    if (jumped) {
      this.px = c.x;
      this.pz = c.z;
    }
    const ci = Math.floor(c.x / CELL);
    const cj = Math.floor(c.z / CELL);
    const R = Math.ceil(NEAR / CELL);
    for (let i = ci - R; i <= ci + R; i++)
      for (let j = cj - R; j <= cj + R; j++) {
        const list = this.grid.get(key(i, j));
        if (list) for (const g of list) if (!g.listed && (g.stroll || this.threatened(c, g, g.ox, g.oz, g.turn, 0) || this.inCar(c, g, 0, 0, 0, BODY))) this.list(g);
      }
    let n = 0;
    for (let k = 0; k < this.live.length; k++) {
      const g = this.live[k];
      if (this.step(dt, c, w, g, jumped)) this.live[n++] = g;
      else g.listed = false;
    }
    this.live.length = n;
    this.px = c.x;
    this.pz = c.z;
  }

  /** Moves one group on; false once it needs no more looking after. */
  private step(dt: number, c: CarState, w: PeopleWorld, g: Group, jumped: boolean): boolean {
    const far = Math.abs(g.cx - c.x) > NEAR + 30 || Math.abs(g.cz - c.z) > NEAR + 30;
    if (far) {
      // Out of sight: simply home again.
      if (g.ox || g.oz || g.turn || g.calm) this.home(g);
      g.fleeing = false;
      return false;
    }
    g.retry -= dt;
    const danger = this.threatened(c, g, g.ox, g.oz, g.turn, g.fleeing ? 0.2 : 0);
    if (danger) {
      g.calm = Math.max(0, g.calm);
      const bad = !g.fleeing || this.threatened(c, g, g.tx, g.tz, g.turn, 0, BODY + 0.35);
      if (bad && g.retry <= 0) {
        g.retry = 0.2;
        if (!g.fleeing) {
          g.tx = g.ox;
          g.tz = g.oz;
        }
        g.fleeing = true;
        this.plan(w, c, g);
      }
      // Fast enough to be off the path before the car is there.
      const t = Math.hypot(g.cx + g.ox - c.x, g.cz + g.oz - c.z) / Math.max(Math.hypot(c.vx, c.vz), 1);
      g.speed = Math.max(RUN, Math.min(RUN_MAX, 3 / Math.max(0.1, t - 0.25)));
    }
    // Home again once neither home nor the way there has been in the way for a moment.
    let gx = 0;
    let gz = 0;
    let pace = WALK;
    let strolling = false;
    if (g.fleeing) {
      if (!danger && !this.threatened(c, g, 0, 0, 0, 0.6)) g.calm += dt;
      else g.calm = Math.min(g.calm, 0);
      if (g.calm > 1.2) g.fleeing = false;
      gx = g.tx;
      gz = g.tz;
      pace = g.speed;
    } else if (g.calm < 0) {
      if (!this.threatened(c, g, 0, 0, 0, 0.6)) g.calm = 0;
    } else if (g.stroll) {
      if (g.strollRoom < 0) {
        g.strollRoom = 0;
        for (const r of [STROLL_REACH, 0.8]) {
          if (this.room(w, g, g.sx * r, g.sz * r, 0) && this.room(w, g, -g.sx * r, -g.sz * r, 0)) {
            g.strollRoom = r;
            break;
          }
        }
      }
      if (g.strollRoom) {
        strolling = true;
        const s = Math.sin(this.time * (STROLL / g.strollRoom) + g.phase) * g.strollRoom;
        gx = g.sx * s;
        gz = g.sz * s;
        pace = WALK;
      }
    }
    const dx = gx - g.ox;
    const dz = gz - g.oz;
    const d = Math.hypot(dx, dz);
    let moving = d > 0.02;
    let turn = 0;
    if (moving) {
      const s = Math.min(d, pace * dt);
      g.ox += (dx / d) * s;
      g.oz += (dz / d) * s;
      // Face where they are going; strollers turn about at each end.
      turn = g.fleeing && g.rx.length > 1 ? g.face : Math.atan2(dx, dz) - g.yaw;
      if (strolling && d < 0.3) turn = Math.cos(this.time * (STROLL / g.strollRoom) + g.phase) < 0 ? Math.PI : 0;
    } else if (g.fleeing) {
      // Turned to watch it go by.
      turn = g.rx.length > 1 ? g.face : Math.atan2(c.x - g.cx - g.ox, c.z - g.cz - g.oz) - g.yaw;
      moving = Math.abs(turn - g.turn) > 0.05;
    }
    const diff = Math.atan2(Math.sin(turn - g.turn), Math.cos(turn - g.turn));
    g.turn += diff * Math.min(1, dt * 8);
    if (jumped && g.fleeing) {
      g.ox = g.tx;
      g.oz = g.tz;
    }
    // Never inside the car, whatever else.
    if (g.calm >= 0 && this.inCar(c, g, g.ox, g.oz, g.turn, BODY - 0.02)) {
      this.jump(w, c, g);
      g.fleeing = true;
    }
    const home = !g.fleeing && !moving && Math.abs(g.ox) < 0.03 && Math.abs(g.oz) < 0.03 && Math.abs(g.turn) < 0.03 && g.calm >= 0;
    if (g.calm < 0) g.draw(0, 0, -50, 0);
    else if (home && !strolling) {
      this.home(g);
      return false;
    } else {
      const y = g.ground(g.cx + g.ox, g.cz + g.oz) - g.y0;
      const bob = moving ? Math.abs(Math.sin(this.time * (pace > 2 ? 14 : 7) + g.phase)) * (pace > 2 ? 0.08 : 0.025) : 0;
      g.draw(g.ox, g.oz, y + bob, g.turn);
    }
    return true;
  }
}

export const people = new PeopleAside();
