// People get out of the car's way. They never move faster than a sprint, never
// jump and never vanish: they set off early enough instead.
// Onsen guests each have a refuge worked out for them: in through the front of
// the house behind them (the car can't get into a house), or across the creek.
// A guest with neither is never placed. When the car could reach them within a
// few seconds, they go there. Spectators step aside on the open ground, off the
// line the car is taking. Looks only: no colliders, no damage, nothing of the
// car or the stage changes. Groups (one person, or a pair under one umbrella)
// move as one; only those near the car are worked on; nothing is allocated per
// frame. Drawing is the owner's (`draw`): see peopleDraw.ts.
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
  /** Velocity (m/s): they get going and pull up smoothly. */
  vx: number;
  vz: number;
  /** A guest's refuge (offset from home); `stays`: the car can't get at them at all. */
  safe: { x: number; z: number; stays: boolean } | null;
  retry: number;
  phase: number;
  /** The turn that has them facing the road (a pair then stands side by side along it). */
  face: number;
  /** Stroll: unit direction, or null when there is no room to. */
  sx: number;
  sz: number;
  strollRoom: number;
  listed: boolean;
  cell: number;
  /** Road sample beside home (-1 until asked). */
  index: number;
}

const CELL = 24;
/** Groups within this of the car are looked after (m). */
const NEAR = 150;
/** Seconds of the car's path spectators watch, and how far ahead a guest takes cover. */
const LOOK = 2.6;
const COVER = 2.8;
const BODY = 0.3;
const WALK = 0.9;
const STROLL = 0.35;
const STROLL_REACH = 1.6;
/** Flat out (m/s), and how quickly they get there (m/s²). */
const RUN = 4.4;
const ACCEL = 16;
/** How fast a group turns (rad/s). */
const TURN = 2;
/** How deep in a doorway is out of reach (m), and the furthest anyone runs for one. */
const DEEP = 0.55;
const FAR = 7;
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
  private head = 0;
  private yawRate = 0;
  private carIndex = -1;

  /** False: a guest with nowhere to get out of the way to (not placed, not drawn). */
  add(spec: GroupSpec, world?: PeopleWorld): boolean {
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
      vx: 0,
      vz: 0,
      safe: null,
      face: 0,
      phase: (h - Math.floor(h)) * Math.PI * 2,
      sx: Math.sin(spec.yaw),
      sz: Math.cos(spec.yaw),
      strollRoom: -1,
      listed: false,
      index: -1,
      cell: key(Math.floor(cx / CELL), Math.floor(cz / CELL)),
    };
    if (g.guest && world) {
      g.safe = this.refuge(world, g);
      if (!g.safe) {
        g.draw(0, 0, -50, 0);
        return false;
      }
    }
    let cell = this.grid.get(g.cell);
    if (!cell) this.grid.set(g.cell, (cell = []));
    cell.push(g);
    let own = this.byOwner.get(spec.owner);
    if (!own) this.byOwner.set(spec.owner, (own = []));
    own.push(g);
    return true;
  }

  /** Where a guest can always get to that no car can: null if there is no such place. */
  private refuge(w: PeopleWorld, g: Group): { x: number; z: number; stays: boolean } | null {
    const i = w.nearestIndex(g.cx, g.cz);
    if (i < 0) return { x: 0, z: 0, stays: true };
    let ax = g.cx - w.xs[i];
    let az = g.cz - w.zs[i];
    const l = Math.hypot(ax, az) || 1;
    ax /= l;
    az /= l;
    g.face = Math.atan2(-ax, -az) - g.yaw;
    const host = w.creekHost;
    if (g.deck) {
      // On a footbridge: over to the far side of the water.
      const sign = g.deck.ax * ax + g.deck.az * az >= 0 ? 1 : -1;
      const t = sign * (g.deck.span + 0.9);
      return { x: g.deck.ax * t, z: g.deck.az * t, stays: false };
    }
    // The creek between them and the road: a car ends up in the water first.
    if (host && creekRuns(host).length) for (let d = w.halfAt(i); d < l; d += 0.4) if (inChannel(host, w.xs[i] + ax * d, w.zs[i] + az * d)) return { x: 0, z: 0, stays: true };
    // Else in at a house front: every one of them well inside its walls.
    let best: { x: number; z: number; stays: boolean } | null = null;
    let bd = FAR;
    for (const o of w.obstaclesNear(g.cx + ax * 2, g.cz + az * 2, [])) {
      const b = o.box;
      if (!b || o.kind !== 'house' || b.hw < 1.2 || b.hd < 1.2) continue;
      // (The box's own axes: u = (ux, uz), v = (-uz, ux).)
      let u0 = Infinity;
      let u1 = -Infinity;
      let v0 = Infinity;
      let v1 = -Infinity;
      for (let m = 0; m < g.rx.length; m++) {
        const x = this.mx(g, m, 0, g.face) - b.cx;
        const z = this.mz(g, m, 0, g.face) - b.cz;
        const u = x * b.ux + z * b.uz;
        const v = z * b.ux - x * b.uz;
        u0 = Math.min(u0, u);
        u1 = Math.max(u1, u);
        v0 = Math.min(v0, v);
        v1 = Math.max(v1, v);
      }
      const iu = b.hw - DEEP;
      const iv = b.hd - DEEP;
      if (u1 - u0 > 2 * iu || v1 - v0 > 2 * iv) continue;
      const du = u0 < -iu ? -iu - u0 : u1 > iu ? iu - u1 : 0;
      const dv = v0 < -iv ? -iv - v0 : v1 > iv ? iv - v1 : 0;
      const ox = du * b.ux - dv * b.uz;
      const oz = du * b.uz + dv * b.ux;
      const d = Math.hypot(ox, oz);
      // (Away from the road, not across it.)
      if (d >= bd || ox * ax + oz * az < -0.2) continue;
      bd = d;
      best = { x: ox, z: oz, stays: false };
    }
    return best;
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
    for (const list of this.grid.values()) for (const g of list) {
      if (g.ox || g.oz || g.turn) this.home(g);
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
    for (const list of this.grid.values()) for (const g of list) for (let m = 0; m < g.rx.length; m++) f(this.mx(g, m, g.ox, g.turn), this.mz(g, m, g.oz, g.turn));
  }

  private mx(g: Group, m: number, ox: number, turn: number): number {
    return g.cx + ox + g.rx[m] * Math.cos(turn) + g.rz[m] * Math.sin(turn);
  }

  private mz(g: Group, m: number, oz: number, turn: number): number {
    return g.cz + oz - g.rx[m] * Math.sin(turn) + g.rz[m] * Math.cos(turn);
  }

  private home(g: Group): void {
    g.ox = g.oz = g.turn = g.tx = g.tz = g.calm = g.vx = g.vz = 0;
    g.fleeing = false;
    g.draw(0, 0, 0, 0);
  }

  /** Would the car, going on as it goes (straight, or round as it is turning), come within `margin` of (x, z)? */
  private threat(c: CarState, x: number, z: number, margin: number): boolean {
    const speed = Math.hypot(c.vx, c.vz);
    const dx = speed > 1 ? c.vx / speed : c.fx;
    const dz = speed > 1 ? c.vz / speed : c.fz;
    const rx = x - c.x;
    const rz = z - c.z;
    const along = rx * dx + rz * dz;
    const lat = rx * dz - rz * dx;
    const reach = c.halfL + (speed > 1 ? speed * LOOK + 4 : 1);
    // Right beside a moving car, whichever way it points.
    if (speed > 0.5 && rx * rx + rz * rz < (c.halfL + 0.6 + margin) ** 2) return true;
    // (Less sure of its line the further off it is.)
    const half = c.halfW + margin + Math.min(1.4, Math.max(0, along) * 0.03);
    if (along > -c.halfL - 1.2 && along < reach && Math.abs(lat) < half) return true;
    const w = this.yawRate;
    if (speed < 5 || Math.abs(w) < 0.08) return false;
    // Along the circle it is on: centre to the side it turns to.
    const R = speed / w;
    const ex = rx - dz * R;
    const ez = rz + dx * R;
    const off = Math.abs(Math.hypot(ex, ez) - Math.abs(R));
    let a = Math.atan2(ex * dx + ez * dz, (ex * -dz + ez * dx) * Math.sign(R));
    if (a < 0) a += Math.PI * 2;
    return off < c.halfW + margin && Math.abs(R) * a < Math.min(reach, Math.abs(R) * 2);
  }

  private margin(g: Group): number {
    return BODY + (g.guest ? 2.4 : 2.1);
  }

  private threatened(c: CarState, g: Group, ox: number, oz: number, turn: number, extra: number, m = this.margin(g) + extra): boolean {
    for (let k = 0; k < g.rx.length; k++) if (this.threat(c, this.mx(g, k, ox, turn), this.mz(g, k, oz, turn), m)) return true;
    return false;
  }

  /**
   * Could the car be at a guest within a few seconds? Anywhere near the road
   * ahead of it along the way, or anywhere round about where it is pointing:
   * it may be steered at them at any moment.
   */
  private coming(w: PeopleWorld, c: CarState, g: Group, extra: number): boolean {
    const speed = Math.hypot(c.vx, c.vz);
    const rx = g.cx - c.x;
    const rz = g.cz - c.z;
    const d = Math.hypot(rx, rz);
    if (d < 7 + extra) return true;
    const reach = 10 + speed * COVER + extra;
    if (d > reach || speed < 0.5) return false;
    const dx = c.vx / speed;
    const dz = c.vz / speed;
    const along = rx * dx + rz * dz;
    if (along > -3 && Math.abs(rx * dz - rz * dx) < 6 + Math.max(0, along) * 0.35 + extra) return true;
    // Round the bend: ahead by the road.
    const i = this.carIndex;
    if (i < 0) return false;
    const tx = w.xs[i + 1] - w.xs[i];
    const tz = w.zs[i + 1] - w.zs[i];
    const ahead = (g.index - i) * (tx * dx + tz * dz >= 0 ? 1 : -1);
    return ahead > -4 && ahead < reach;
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
    // Which side of the car's line they are on: nobody runs across in front of it.
    const speed = Math.hypot(c.vx, c.vz);
    const lx = speed > 1 ? c.vx / speed : c.fx;
    const lz = speed > 1 ? c.vz / speed : c.fz;
    const lat = (g.cx + g.ox - c.x) * lz - (g.cz + g.oz - c.z) * lx;
    // As much room as there is: plenty if it can be had, else just clear of the car.
    for (const margin of [this.margin(g) + 0.4, BODY + 0.9, BODY + 0.3]) {
      for (const [out, side] of TRIES) {
        // (Never toward the road.)
        if (out < 0 && !g.guest) continue;
        let ox = ax * out - az * side;
        let oz = az * out + ax * side;
        if (g.deck) {
          const t = Math.max(-g.deck.span - 1.5, Math.min(g.deck.span + 1.5, out + side));
          ox = g.deck.ax * t;
          oz = g.deck.az * t;
        }
        const to = (g.cx + ox - c.x) * lz - (g.cz + oz - c.z) * lx;
        if (to * lat < 0 && Math.abs(lat) > 0.3) continue;
        if (this.threatened(c, g, ox, oz, turn, 0, margin) || !this.room(w, g, ox, oz, turn)) continue;
        g.tx = ox;
        g.tz = oz;
        return true;
      }
    }
    // Nowhere with all that room: straight off the car's line, as far as there is ground.
    const side = lat >= 0 ? 1 : -1;
    const from = w.distanceToRoad(g.cx + g.ox, g.cz + g.oz);
    // Their own side first and away from the road; failing that, any way out.
    for (let pass = 0; pass < 2; pass++)
      for (let n = 0; n < 2; n++) {
        const s = n ? -side : side;
        if (!pass && s !== side && Math.abs(lat) > 0.5) continue;
        for (let r = 4; r >= 1; r -= 0.5) {
          const ox = g.ox + lz * s * r;
          const oz = g.oz - lx * s * r;
          // (Nor further and further from home.)
          if (ox * ox + oz * oz > 64 || (!pass && w.distanceToRoad(g.cx + ox, g.cz + oz) < from - 0.3) || !this.room(w, g, ox, oz, turn)) continue;
          g.tx = ox;
          g.tz = oz;
          return true;
        }
      }
    // Still nothing: whichever step, any way, is clear of where the car is heading.
    for (let r = 1; r <= 4; r += 1)
      for (let k = 0; k < 16; k++) {
        const ox = g.ox + Math.sin((k * Math.PI) / 8) * r;
        const oz = g.oz + Math.cos((k * Math.PI) / 8) * r;
        if (ox * ox + oz * oz > 81 || this.threatened(c, g, ox, oz, turn, 0, BODY + 0.15) || !this.room(w, g, ox, oz, turn)) continue;
        g.tx = ox;
        g.tz = oz;
        return true;
      }
    return false;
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
    // How fast it is turning, for where it will be.
    const head = speed > 1 ? Math.atan2(c.vx, c.vz) : Math.atan2(c.fx, c.fz);
    const swing = Math.atan2(Math.sin(head - this.head), Math.cos(head - this.head)) / Math.max(dt, 1e-3);
    this.head = head;
    this.yawRate += (Math.max(-2, Math.min(2, swing)) - this.yawRate) * Math.min(1, dt * 8);
    const near = w.nearestIndex(c.x, c.z);
    this.carIndex = near >= 0 ? Math.min(near, w.xs.length - 2) : -1;
    // A warp or reset: no path between the last spot and this one.
    const jumped = !(Math.hypot(c.x - this.px, c.z - this.pz) < speed * dt * 2 + 4);
    if (jumped) this.yawRate = 0;
    const ci = Math.floor(c.x / CELL);
    const cj = Math.floor(c.z / CELL);
    const R = Math.ceil(NEAR / CELL);
    for (let i = ci - R; i <= ci + R; i++)
      for (let j = cj - R; j <= cj + R; j++) {
        const list = this.grid.get(key(i, j));
        if (list)
          for (const g of list) {
            if (g.listed) continue;
            if (g.index < 0) g.index = w.nearestIndex(g.cx, g.cz);
            const away = g.ox !== 0 || g.oz !== 0 || g.turn !== 0;
            if (away || g.stroll || (g.safe ? !g.safe.stays && this.coming(w, c, g, 0) : this.threatened(c, g, 0, 0, 0, 0))) this.list(g);
          }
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
    const far = Math.abs(g.cx - c.x) > NEAR + 60 || Math.abs(g.cz - c.z) > NEAR + 60;
    if (far) {
      // Long out of sight: left where they are until the car is back.
      g.fleeing = false;
      g.vx = g.vz = 0;
      return false;
    }
    g.retry -= dt;
    const safe = g.safe && !g.safe.stays ? g.safe : null;
    const danger = safe ? this.coming(w, c, g, g.fleeing ? 3 : 0) : !g.safe && this.threatened(c, g, g.ox, g.oz, g.turn, g.fleeing ? 0.2 : 0);
    if (danger) {
      g.calm = 0;
      if (safe) {
        g.fleeing = true;
        g.tx = safe.x;
        g.tz = safe.z;
      } else if ((!g.fleeing || this.threatened(c, g, g.tx, g.tz, g.turn, 0, BODY + 0.35)) && g.retry <= 0) {
        g.retry = 0.15;
        if (!g.fleeing) {
          g.tx = g.ox;
          g.tz = g.oz;
        }
        g.fleeing = true;
        this.plan(w, c, g);
      }
    }
    let gx = 0;
    let gz = 0;
    let pace = WALK;
    let strolling = false;
    if (g.fleeing) {
      // Home again once the car has gone by for a moment.
      if (!danger && (safe || !this.threatened(c, g, 0, 0, 0, 0.6))) g.calm += dt;
      if (g.calm > 1.2) g.fleeing = false;
      gx = g.tx;
      gz = g.tz;
      pace = RUN;
    } else if (g.stroll && !g.deck) {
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
      }
    }
    const dx = gx - g.ox;
    const dz = gz - g.oz;
    const d = Math.hypot(dx, dz);
    // Speed for what is left, so they pull up rather than stop dead; and no quicker change than legs manage.
    const want = d > 1e-3 ? Math.min(pace, Math.sqrt(2 * ACCEL * 0.6 * d), d / Math.max(dt, 1e-3)) : 0;
    let ax = (d > 1e-3 ? (dx / d) * want : 0) - g.vx;
    let az = (d > 1e-3 ? (dz / d) * want : 0) - g.vz;
    const al = Math.hypot(ax, az);
    const most = ACCEL * dt;
    if (al > most) {
      ax *= most / al;
      az *= most / al;
    }
    g.vx += ax;
    g.vz += az;
    g.ox += g.vx * dt;
    g.oz += g.vz * dt;
    const speed = Math.hypot(g.vx, g.vz);
    const moving = speed > 0.05;
    let turn = 0;
    if (g.fleeing) turn = g.rx.length > 1 || g.safe ? g.face : moving ? Math.atan2(g.vx, g.vz) - g.yaw : Math.atan2(c.x - g.cx - g.ox, c.z - g.cz - g.oz) - g.yaw;
    else if (strolling) turn = Math.cos(this.time * (STROLL / g.strollRoom) + g.phase) < 0 ? Math.PI : 0;
    else if (moving) turn = Math.atan2(g.vx, g.vz) - g.yaw;
    const diff = Math.atan2(Math.sin(turn - g.turn), Math.cos(turn - g.turn));
    g.turn += Math.max(-TURN * dt, Math.min(TURN * dt, diff));
    // (A warp or a reset: nobody saw them anywhere else.)
    if (jumped && g.fleeing) {
      g.ox = g.tx;
      g.oz = g.tz;
      g.turn = turn;
      g.vx = g.vz = 0;
    }
    const home = !g.fleeing && !moving && Math.abs(g.ox) < 0.03 && Math.abs(g.oz) < 0.03 && Math.abs(diff) < 0.05;
    if (home && !strolling) {
      this.home(g);
      return false;
    }
    const y = g.ground(g.cx + g.ox, g.cz + g.oz) - g.y0;
    const bob = moving ? Math.abs(Math.sin(this.time * (speed > 2 ? 14 : 7) + g.phase)) * (speed > 2 ? 0.08 : 0.025) : 0;
    g.draw(g.ox, g.oz, y + bob, g.turn);
    return true;
  }
}

export const people = new PeopleAside();
