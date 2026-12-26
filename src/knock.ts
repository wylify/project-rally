// Small roadside things that fall over when the car hits them: marker poles,
// chevron and start boards, village signs, street lamps, tape posts, beach
// umbrellas, and the start, sector and finish gates (hit by either leg, or the
// beam overhead). They are drawn like the rest of the dressing (mostly instanced);
// a hit hides the standing copy and throws a loose one that tumbles as a small
// rigid box until it lies still on the ground. Spectator tape hangs between
// tape posts: when a post goes, its end of the tape drops to the ground, and
// a car driving through a run snaps it, both loose ends falling.
//
// Cost: a body is only simulated while it moves (it sleeps once still); one
// lying down is just its 1-2 meshes, frustum-culled. To bound the worst case
// (a run spent mowing down marker poles) only MAX_DOWN stay; past that the
// oldest sink into the ground and are dropped.

import { people } from './peopleAside';
import * as THREE from 'three';
import type { Track as Stage } from './stage';
import type { Vehicle } from './vehicle';

export type KnockKind = 'marker' | 'chevron' | 'board' | 'sign' | 'lamp' | 'tapePost' | 'umbrella' | 'gate';
/** A built-in kind, or one added with `registerKnockKind` (trail smoke sticks...). */
export type AnyKnockKind = KnockKind | (string & {});

export interface KindSpec {
  /** Reach around its base the car touches (m). */
  r: number;
  /** Height of its top above the ground (the car can fly over it). */
  h: number;
  /** kg: how much it slows the car (and how hard the knock sounds). */
  mass: number;
  /** How fast it is thrown, as a share of the car's speed: light things fly,
   *  anchored heavy ones snap and topple. */
  fling: number;
  /** A beam between the first two legs: its underside and top above the base. */
  beam?: [number, number];
  /** Comes apart instead of falling over as one piece (trail cairns): told
   *  where it stood and by which car, it draws the pieces itself. Nothing is
   *  left to tumble here. */
  breaks?: (at: { x: number; y: number; z: number; rot: number; s: number; parts: Part[] }, car: Vehicle) => void;
  /** Knock felt (car.impact) when it breaks, if not the default for its mass:
   *  under 2 plays no crash sound (it has a sound of its own). */
  impact?: number;
  /** A restart: the kind clears what its `breaks` drew. */
  reset?: () => void;
  /** Damage: the speed of the dent it leaves, as a share of the car's (0.5). */
  dent?: number;
  /** Snapped at the foot: it goes over ahead and out from the road, pivoting on
   *  a narrow base (a tall pole, whose arms would otherwise prop it up). */
  topple?: boolean;
  /** The share of its speed a car loses at most, struck squarely, half of it at the car's corner (else from the mass). */
  loss?: number;
  /** Struck, it booms like a hollow drum (era-2 traffic cones): 0..1 loudness at full speed. */
  boom?: number;
  /** It may stand on one of several floors over each other: a car on a lower one drives under it. */
  floors?: boolean;
}

/** How far the car's roof stands above its centre (m). */
const ROOF = 0.85;

const KINDS: Record<KnockKind, KindSpec> = {
  marker: { r: 0.1, h: 1.3, mass: 3, fling: 1.1 },
  tapePost: { r: 0.06, h: 1.0, mass: 1, fling: 1.1 },
  umbrella: { r: 0.25, h: 2.2, mass: 5, fling: 0.9 },
  chevron: { r: 0.8, h: 1.7, mass: 15, fling: 0.85 },
  sign: { r: 1.0, h: 2.1, mass: 20, fling: 0.8 },
  board: { r: 1.2, h: 2.5, mass: 30, fling: 0.7 },
  lamp: { r: 0.14, h: 5, mass: 140, fling: 0.35 },
  // A light truss: r and h are each leg's.
  gate: { r: 0.3, h: 5.6, mass: 120, fling: 0.3, beam: [4.45, 5.55] },
};

/** Kinds added from outside this file (trail mode); the built-in ones keep their names. */
const EXTRA = new Map<string, KindSpec>();

/** Adds a kind of knock-down prop. Names of the built-in kinds are refused. */
export function registerKnockKind(name: string, spec: KindSpec): void {
  if (name in KINDS) throw new Error(`knock kind ${name} is built in`);
  EXTRA.set(name, spec);
}

function kindSpec(name: AnyKnockKind): KindSpec {
  const k = KINDS[name as KnockKind] ?? EXTRA.get(name);
  if (!k) throw new Error(`unknown knock kind ${name}`);
  return k;
}

/** One drawn piece of a prop: an instance of an InstancedMesh, or (index -1) a mesh of its own. */
export interface Part {
  mesh: THREE.Mesh;
  index: number;
  /** Its pose within the prop (a plain mesh inside a posed group); identity if left out. */
  local?: THREE.Matrix4;
  /** Index -1 only: the prop is this run of vertices of a merged mesh (at the origin), not all of it. */
  range?: Range;
  /** The run as it was built, kept while it is hidden. */
  kept?: Float32Array;
}

export interface Range {
  start: number;
  count: number;
}

interface Body {
  group: THREE.Group;
  v: THREE.Vector3;
  w: THREE.Vector3;
  /** Half extents of its box, local. */
  half: THREE.Vector3;
  /** Inverse inertia per unit mass about its local axes. */
  invI: THREE.Vector3;
  still: number;
  /** Seconds it has been moving (a jittery one is put to sleep). */
  age: number;
  asleep: boolean;
  /** Wide and open (a gate): it also touches the ground between its corners. */
  wide: boolean;
  /** Seconds left while sinking out of sight, or -1. */
  sink: number;
}

interface Item {
  name: AnyKnockKind;
  kind: KindSpec;
  knocked: boolean;
  x: number;
  y: number;
  z: number;
  rot: number;
  s: number;
  parts: Part[];
  /** Where the car can touch it: world x, z pairs (just its base unless it has legs). */
  legs: number[];
  owner: THREE.Object3D;
  key: number;
  body: Body | null;
}

/** A run of tape between two posts, drawn as part of a merged mesh. */
interface Tape {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  segs: number;
  /** First vertex of this run in `attr`. */
  start: number;
  attr: THREE.BufferAttribute;
  ground: (x: number, z: number) => number;
  owner: THREE.Object3D;
  /** Height of each end above the ground, and how fast it is falling (-1: still standing). */
  hA: number;
  hB: number;
  vA: number;
  vB: number;
  /** Snapped: the segment that broke (-1: whole), and its loose ends' height and fall speed. */
  cutK: number;
  hCut: number;
  vCut: number;
  /** Grid cell of its middle. */
  key: number;
}

/** An overhead wire drawn in a merged mesh: it goes slack down to a pole that falls. */
interface Wire {
  owner: THREE.Object3D;
  attr: THREE.BufferAttribute;
  range: Range;
  orig: Float32Array;
  /** Its ends, and how far each has to fall (0: standing), has fallen, and how fast. */
  ends: { x: number; y: number; z: number; fall: number; d: number; v: number }[];
  ground: (x: number, z: number) => number;
  /** Ground height under each vertex, found when it first falls. */
  floor: Float32Array | null;
  keys: string[];
}

const TAPE_H = 0.9;
const TAPE_W = 0.08;
const TAPE_LOW = 0.09;
const MAX_DOWN = 60;
const CELL = 16;
const postKey = (x: number, z: number) => `${Math.round(x * 100)},${Math.round(z * 100)}`;
const cellKey = (ix: number, iz: number) => (ix + 5e5) * 1e6 + iz + 5e5;
const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

const m4 = new THREE.Matrix4();
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const vc = new THREE.Vector3();
const vd = new THREE.Vector3();
const ve = new THREE.Vector3();
const box = new THREE.Box3();
const pbox = new THREE.Box3();

export class Knockables {
  /** The loudest boom struck since the game last took it (main.ts plays it and clears it). */
  boom = 0;
  private grid = new Map<number, Item[]>();
  private byOwner = new Map<THREE.Object3D, Item[]>();
  private moving: Item[] = [];
  /** Knocked over, oldest first. */
  private down: Item[] = [];
  /** Bodies dropped past the cap, sinking away. */
  private sinking: Body[] = [];
  /** Tape runs by the post at either end. */
  private tapeAt = new Map<string, Tape[]>();
  private tapesOf = new Map<THREE.Object3D, Tape[]>();
  private tapeGrid = new Map<number, Tape[]>();
  private tapeFalling: Tape[] = [];
  private tapeDown = new Set<Tape>();
  /** Wires by the pole at either end. */
  private wireAt = new Map<string, Wire[]>();
  private wiresOf = new Map<THREE.Object3D, Wire[]>();
  private wireFalling = new Set<Wire>();
  private wireDown = new Set<Wire>();

  /** A run of vertices of `mesh` that is a wire between `a` and `b`; an end with `pole` set falls with it. */
  wire(owner: THREE.Object3D, mesh: THREE.Mesh, range: Range, a: { x: number; y: number; z: number; pole?: number }, b: { x: number; y: number; z: number; pole?: number }, ground: (x: number, z: number) => number): void {
    const attr = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const keys = [a, b].filter((e) => e.pole !== undefined).map((e) => postKey(e.x, e.z));
    const end = (e: { x: number; y: number; z: number }) => ({ x: e.x, y: e.y, z: e.z, fall: 0, d: 0, v: 0 });
    const w: Wire = { owner, attr, range, orig: (attr.array as Float32Array).slice(range.start * 3, (range.start + range.count) * 3), ends: [end(a), end(b)], ground, floor: null, keys };
    for (const k of keys) {
      let list = this.wireAt.get(k);
      if (!list) this.wireAt.set(k, (list = []));
      list.push(w);
    }
    let own = this.wiresOf.get(owner);
    if (!own) this.wiresOf.set(owner, (own = []));
    own.push(w);
  }

  /** The pole at (x, z) went: its end of each wire drops. */
  private dropWires(x: number, z: number): void {
    const key = postKey(x, z);
    for (const w of this.wireAt.get(key) ?? []) {
      for (const e of w.ends) if (postKey(e.x, e.z) === key) e.fall = Math.max(0.01, e.y - w.ground(e.x, e.z) - 0.2);
      if (!w.floor) {
        w.floor = new Float32Array(w.range.count);
        for (let i = 0; i < w.range.count; i++) w.floor[i] = w.ground(w.orig[i * 3], w.orig[i * 3 + 2]) + 0.05;
      }
      this.wireFalling.add(w);
      this.wireDown.add(w);
    }
  }

  private stepWires(dt: number): void {
    for (const w of this.wireFalling) {
      let busy = false;
      for (const e of w.ends) {
        if (e.d >= e.fall) continue;
        e.v += 9.81 * dt;
        e.d = Math.min(e.fall, e.d + e.v * dt);
        busy = true;
      }
      writeWire(w);
      if (!busy) this.wireFalling.delete(w);
    }
  }

  /** Registers a prop standing at (x, y, z), turned `rot`, scaled `s`; `legs` are
   *  local (x, z) points the car hits instead of its base. `owner` must sit at the origin. */
  add(owner: THREE.Object3D, kind: AnyKnockKind, at: { x: number; y: number; z: number; rot: number; s: number }, parts: Part[], legs?: { x: number; z: number }[]): void {
    const ix = Math.floor(at.x / CELL);
    const iz = Math.floor(at.z / CELL);
    const c = Math.cos(at.rot);
    const sn = Math.sin(at.rot);
    const world = (legs ?? [{ x: 0, z: 0 }]).flatMap((l) => [at.x + (l.x * c + l.z * sn) * at.s, at.z + (-l.x * sn + l.z * c) * at.s]);
    const it: Item = { name: kind, kind: kindSpec(kind), knocked: false, x: at.x, y: at.y, z: at.z, rot: at.rot, s: at.s, parts, legs: world, owner, key: cellKey(ix, iz), body: null };
    let cell = this.grid.get(it.key);
    if (!cell) this.grid.set(it.key, (cell = []));
    cell.push(it);
    let own = this.byOwner.get(owner);
    if (!own) this.byOwner.set(owner, (own = []));
    own.push(it);
  }

  /** Drops everything drawn by `owner` (it is being thrown away). */
  forget(owner: THREE.Object3D): void {
    people.forget(owner);
    const own = this.byOwner.get(owner);
    if (!own) return;
    this.byOwner.delete(owner);
    for (const it of own) {
      const cell = this.grid.get(it.key);
      if (cell) {
        const i = cell.indexOf(it);
        if (i >= 0) cell.splice(i, 1);
        if (!cell.length) this.grid.delete(it.key);
      }
    }
    const gone = new Set(own);
    this.moving = this.moving.filter((it) => !gone.has(it));
    this.down = this.down.filter((it) => !gone.has(it));
    this.sinking = this.sinking.filter((b) => b.group.parent && b.group.parent !== owner);
    for (const w of this.wiresOf.get(owner) ?? []) {
      this.wireFalling.delete(w);
      this.wireDown.delete(w);
      for (const k of w.keys) {
        const rest = (this.wireAt.get(k) ?? []).filter((x) => x.owner !== owner);
        if (rest.length) this.wireAt.set(k, rest);
        else this.wireAt.delete(k);
      }
    }
    this.wiresOf.delete(owner);
    const tapes = this.tapesOf.get(owner);
    if (tapes) {
      this.tapesOf.delete(owner);
      const dead = new Set(tapes);
      for (const t of tapes) {
        this.tapeDown.delete(t);
        const cell = this.tapeGrid.get(t.key);
        if (cell) {
          const rest = cell.filter((x) => !dead.has(x));
          if (rest.length) this.tapeGrid.set(t.key, rest);
          else this.tapeGrid.delete(t.key);
        }
        for (const k of [postKey(t.ax, t.az), postKey(t.bx, t.bz)]) {
          const list = this.tapeAt.get(k);
          if (!list) continue;
          const rest = list.filter((x) => !dead.has(x));
          if (rest.length) this.tapeAt.set(k, rest);
          else this.tapeAt.delete(k);
        }
      }
      this.tapeFalling = this.tapeFalling.filter((t) => !dead.has(t));
    }
  }

  /** Forgets everything (the world is unloaded; its meshes go with it). */
  clear(): void {
    people.clear();
    this.grid.clear();
    this.byOwner.clear();
    this.moving.length = 0;
    this.down.length = 0;
    this.sinking.length = 0;
    this.tapeAt.clear();
    this.tapesOf.clear();
    this.tapeGrid.clear();
    this.tapeFalling.length = 0;
    this.tapeDown.clear();
    this.wireAt.clear();
    this.wiresOf.clear();
    this.wireFalling.clear();
    this.wireDown.clear();
  }

  /** Stands everything back up (a restart). */
  reset(): void {
    people.reset();
    for (const w of this.wireDown) {
      for (const e of w.ends) e.fall = e.d = e.v = 0;
      writeWire(w);
    }
    this.wireDown.clear();
    this.wireFalling.clear();
    for (const it of this.down) {
      if (it.body) dropBody(it.body);
      it.body = null;
      it.knocked = false;
      this.show(it, true);
    }
    for (const b of this.sinking) dropBody(b);
    this.down.length = 0;
    this.moving.length = 0;
    this.sinking.length = 0;
    for (const t of this.tapeDown) {
      t.hA = t.hB = TAPE_H;
      t.vA = t.vB = -1;
      t.cutK = -1;
      t.hCut = TAPE_H;
      t.vCut = -1;
      writeTape(t);
    }
    this.tapeDown.clear();
    this.tapeFalling.length = 0;
    for (const k of EXTRA.values()) k.reset?.();
  }

  /** Builds the tape lines between posts as one mesh under `owner`, each run able to drop. */
  tapeMesh(owner: THREE.Object3D, runs: [number, number, number, number][], ground: (x: number, z: number) => number, mat: THREE.Material): void {
    if (!runs.length) return;
    const segs = runs.map(([ax, az, bx, bz]) => Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 0.6)));
    const verts = segs.reduce((a, n) => a + n * 6, 0);
    const attr = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    const col = new Float32Array(verts * 3);
    const red = new THREE.Color(0xd8202a);
    const wht = new THREE.Color(0xf2f2f2);
    let flip = 0;
    let start = 0;
    let own = this.tapesOf.get(owner);
    if (!own) this.tapesOf.set(owner, (own = []));
    runs.forEach(([ax, az, bx, bz], i) => {
      const key = cellKey(Math.floor((ax + bx) / 2 / CELL), Math.floor((az + bz) / 2 / CELL));
      const t: Tape = { ax, az, bx, bz, segs: segs[i], start, attr, ground, owner, hA: TAPE_H, hB: TAPE_H, vA: -1, vB: -1, cutK: -1, hCut: TAPE_H, vCut: -1, key };
      let cell = this.tapeGrid.get(key);
      if (!cell) this.tapeGrid.set(key, (cell = []));
      cell.push(t);
      writeTape(t);
      for (let k = 0; k < t.segs; k++) {
        const c = flip++ % 2 ? red : wht;
        for (let v = 0; v < 6; v++) col.set([c.r, c.g, c.b], (start + k * 6 + v) * 3);
      }
      start += t.segs * 6;
      own.push(t);
      for (const key of [postKey(ax, az), postKey(bx, bz)]) {
        let list = this.tapeAt.get(key);
        if (!list) this.tapeAt.set(key, (list = []));
        list.push(t);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', attr);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(verts * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(verts * 2), 2));
    owner.add(new THREE.Mesh(geo, mat));
  }

  /** One physics step: knocks over whatever the car touches, then moves what is falling. */
  update(dt: number, car: Vehicle, stage: Stage): void {
    this.hitTest(car);
    for (let i = this.moving.length - 1; i >= 0; i--) {
      const it = this.moving[i];
      const b = it.body!;
      this.stepBody(b, dt, stage);
      // Far behind (endless runs keep going): just let it lie.
      const far = (b.group.position.x - car.p.x) ** 2 + (b.group.position.z - car.p.z) ** 2 > 300 * 300;
      if (b.asleep || far) this.moving.splice(i, 1);
    }
    for (let i = this.sinking.length - 1; i >= 0; i--) {
      const b = this.sinking[i];
      b.sink -= dt;
      b.group.position.y -= dt * 0.5;
      if (b.sink <= 0) {
        dropBody(b);
        this.sinking.splice(i, 1);
      }
    }
    this.stepWires(dt);
    for (let i = this.tapeFalling.length - 1; i >= 0; i--) {
      const t = this.tapeFalling[i];
      let busy = false;
      if (t.vA >= 0 && t.hA > TAPE_LOW) {
        t.vA += 9.81 * dt;
        t.hA = Math.max(TAPE_LOW, t.hA - t.vA * dt);
        busy = true;
      }
      if (t.vB >= 0 && t.hB > TAPE_LOW) {
        t.vB += 9.81 * dt;
        t.hB = Math.max(TAPE_LOW, t.hB - t.vB * dt);
        busy = true;
      }
      if (t.vCut >= 0 && t.hCut > TAPE_LOW) {
        t.vCut += 9.81 * dt;
        t.hCut = Math.max(TAPE_LOW, t.hCut - t.vCut * dt);
        busy = true;
      }
      writeTape(t);
      if (!busy) this.tapeFalling.splice(i, 1);
    }
  }

  // ---------------------------------------------------------------- hits
  private hitTest(car: Vehicle): void {
    const sp = Math.hypot(car.v.x, car.v.z);
    if (sp < 1) return;
    // The body's footprint, as the car's obstacle test sees it.
    const { halfW, halfL } = car.geometry;
    const f = va.set(0, 0, 1).applyQuaternion(car.q);
    const flat = Math.hypot(f.x, f.z);
    if (flat < 0.05) return;
    const fx = f.x / flat;
    const fz = f.z / flat;
    const hz = halfW + (halfL - halfW) * Math.min(1, flat);
    const bottom = car.p.y - 0.3 - 0.6 * (1 - Math.abs(car.up.y));
    const cx = Math.floor(car.p.x / CELL);
    const cz = Math.floor(car.p.z / CELL);
    for (let ix = cx - 1; ix <= cx + 1; ix++)
      for (let iz = cz - 1; iz <= cz + 1; iz++) {
        const cell = this.grid.get(cellKey(ix, iz));
        for (const it of cell ?? []) {
          if (it.knocked || bottom > it.y + it.kind.h * it.s) continue;
          // (A town's things can stand up on a pad, well over the road the car is on.)
          if ((it.kind.floors || it.parts[0]?.range) && car.p.y + ROOF < it.y) continue;
          const r = it.kind.r * it.s;
          for (let k = 0; k < it.legs.length; k += 2) {
            const dx = it.legs[k] - car.p.x;
            const dz = it.legs[k + 1] - car.p.z;
            const a = dx * fx + dz * fz;
            const b = dx * fz - dz * fx;
            if (Math.abs(a) > hz + r || Math.abs(b) > halfW + r) continue;
            this.knock(it, car, sp, b, fx, fz, it.legs[k], it.legs[k + 1], it.y + 0.45);
            break;
          }
          if (!it.knocked && it.kind.beam) this.beamTest(it, car, sp, fx, fz, hz, bottom);
        }
        const tapes = this.tapeGrid.get(cellKey(ix, iz));
        if (tapes) for (const t of tapes) if (t.cutK < 0) this.tapeTest(t, car, fx, fz, hz, bottom);
      }
  }

  /** Brings a gate down if the car flies into the beam across its top. */
  private beamTest(it: Item, car: Vehicle, sp: number, fx: number, fz: number, hz: number, bottom: number): void {
    const [low, high] = it.kind.beam!;
    if (bottom > it.y + high * it.s || car.p.y + ROOF < it.y + low * it.s) return;
    const [ax, az, bx, bz] = it.legs;
    const s = crossing(ax, az, bx, bz, car, fx, fz, hz);
    if (s === null) return;
    const hitX = ax + (bx - ax) * s;
    const hitZ = az + (bz - az) * s;
    const across = (hitX - car.p.x) * fz - (hitZ - car.p.z) * fx;
    this.knock(it, car, sp, across, fx, fz, hitX, hitZ, it.y + ((low + high) / 2) * it.s);
  }

  /** Snaps a tape run where it crosses the car's footprint, if the car is below it. */
  private tapeTest(t: Tape, car: Vehicle, fx: number, fz: number, hz: number, bottom: number): void {
    const s = crossing(t.ax, t.az, t.bx, t.bz, car, fx, fz, hz);
    if (s === null) return;
    const y = t.ground(t.ax + (t.bx - t.ax) * s, t.az + (t.bz - t.az) * s) + tapeHeight(t, s);
    // Flying over it, or it is already on the ground.
    if (bottom > y || y - t.ground(t.ax + (t.bx - t.ax) * s, t.az + (t.bz - t.az) * s) < 0.3) return;
    t.cutK = Math.min(t.segs - 1, Math.floor(s * t.segs));
    t.hCut = tapeHeight(t, s);
    t.vCut = 0;
    if (!this.tapeFalling.includes(t)) this.tapeFalling.push(t);
    this.tapeDown.add(t);
  }

  /** Knocks `it` over, struck at (hx, hz). */
  private knock(it: Item, car: Vehicle, sp: number, across: number, fx: number, fz: number, hx: number, hz: number, hy: number): void {
    if (it.kind.breaks) {
      this.shatter(it, car);
      return;
    }
    const m = it.kind.mass;
    const M = car.params.mass;
    const share = it.kind.fling;
    if (it.kind.boom) this.boom = Math.max(this.boom, it.kind.boom * Math.min(1, 0.3 + sp / 20));
    const b = this.makeBody(it);
    // Thrown ahead of the car (light things faster than it), a little up and
    // out to the side it was on.
    const side = Math.sign(across) || 1;
    b.v.set(car.v.x, 0, car.v.z).multiplyScalar(share * (0.9 + Math.random() * 0.3));
    b.v.x += fz * side * sp * 0.12 * share;
    b.v.z += -fx * side * sp * 0.12 * share;
    b.v.y = (0.8 + sp * 0.12) * share;
    // The spin that follows from where the blow lands.
    const com = b.group.position;
    const r = va.set(hx, hy, hz).sub(com);
    const j = vb.copy(b.v);
    this.invInertia(b, vc.crossVectors(r, j), b.w);
    b.w.multiplyScalar(0.8).add(vd.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(2));
    clampLen(b.w, 18);
    if (it.kind.topple) {
      const dx = fx + fz * side;
      const dz = fz - fx * side;
      const l = Math.hypot(dx, dz) || 1;
      b.w.set(dz / l, 0, -dx / l).multiplyScalar(1.1 + sp * 0.02);
      b.half.x = Math.min(b.half.x, 0.2);
      b.half.z = Math.min(b.half.z, 0.2);
    }
    // The car loses the momentum it gave away.
    const { halfW } = car.geometry;
    const loss = it.kind.loss !== undefined ? it.kind.loss * (1 - 0.5 * Math.min(1, Math.abs(across) / halfW)) : Math.min(0.5, (m / (M + m)) * 1.3);
    car.v.x -= car.v.x * loss;
    car.v.z -= car.v.z * loss;
    // A thud: light for a pole, a real knock for a lamp post (which also dents).
    const sev = m < 5 ? 2.6 : m < 50 ? 3.6 : Math.min(12, 3 + sp * 0.45);
    car.impact = Math.max(car.impact, sev);
    // Light things sound much quieter than something solid.
    if (m < 50 && sev > car.softImpact) {
      car.softImpact = sev;
      car.softVolume = m <= 5 ? 0.3 : 0.55;
    }
    if (m >= 50 && sp > 4 && car.hits.length < 32) {
      const inv = qa.copy(car.q).invert();
      const at = vb.set(hx, hy, hz).sub(car.p).applyQuaternion(inv);
      const push = vc.set(-car.v.x, 0, -car.v.z).normalize().applyQuaternion(inv);
      car.hits.push({ x: at.x, y: at.y, z: at.z, nx: push.x, ny: push.y, nz: push.z, speed: sp * (it.kind.dent ?? 0.5), kind: 'post' });
    }
    this.show(it, false);
    it.knocked = true;
    this.moving.push(it);
    this.down.push(it);
    if (it.name === 'tapePost') this.dropTape(it.x, it.z);
    if (it.parts[0]?.range) this.dropWires(it.x, it.z);
    this.trim();
  }

  /** A prop that breaks up: the car feels it and the prop draws its own pieces. */
  private shatter(it: Item, car: Vehicle): void {
    it.kind.breaks!(it, car);
    const m = it.kind.mass;
    const loss = Math.min(0.5, (m / (car.params.mass + m)) * 1.3);
    car.v.x -= car.v.x * loss;
    car.v.z -= car.v.z * loss;
    car.impact = Math.max(car.impact, it.kind.impact ?? (m < 5 ? 2.6 : 3.6));
    this.show(it, false);
    it.knocked = true;
    // (Listed as down, so a restart stands it up again.)
    this.down.push(it);
  }

  /** Lets go of the tape tied to the post at (x, z). */
  private dropTape(x: number, z: number): void {
    const list = this.tapeAt.get(postKey(x, z));
    if (!list) return;
    for (const t of list) {
      const atA = Math.abs(t.ax - x) + Math.abs(t.az - z) < 0.02;
      if (atA ? t.vA >= 0 : t.vB >= 0) continue;
      if (atA) t.vA = 0;
      else t.vB = 0;
      if (!this.tapeFalling.includes(t)) this.tapeFalling.push(t);
      this.tapeDown.add(t);
    }
  }

  /** Past the cap, the oldest lying thing sinks away (its standing copy stays hidden). */
  private trim(): void {
    let lying = 0;
    for (const it of this.down) if (it.body) lying++;
    for (const it of this.down) {
      if (lying <= MAX_DOWN) break;
      const b = it.body;
      if (!b || !b.asleep) continue;
      it.body = null;
      b.sink = 1.2;
      this.sinking.push(b);
      lying--;
    }
  }

  /** Hides or shows the standing copy. */
  private show(it: Item, on: boolean): void {
    for (const p of it.parts) {
      if (p.range) {
        const attr = p.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        const a = p.range.start * 3;
        const b = a + p.range.count * 3;
        if (on) {
          if (p.kept) arr.set(p.kept, a);
        } else {
          // Collapsed to a point: it draws nothing.
          p.kept ??= arr.slice(a, b);
          for (let i = a; i < b; i += 3) {
            arr[i] = p.kept[0];
            arr[i + 1] = p.kept[1];
            arr[i + 2] = p.kept[2];
          }
        }
        attr.addUpdateRange(a, b - a);
        attr.needsUpdate = true;
        continue;
      }
      if (p.index < 0) {
        p.mesh.visible = on;
        continue;
      }
      const im = p.mesh as THREE.InstancedMesh;
      if (on) {
        qa.setFromAxisAngle(UP, it.rot);
        im.setMatrixAt(p.index, m4.compose(va.set(it.x, it.y, it.z), qa, vb.setScalar(it.s)));
      } else im.setMatrixAt(p.index, ZERO);
      im.instanceMatrix.needsUpdate = true;
    }
  }

  /** A loose copy, posed where the standing one was, centred on its box. */
  private makeBody(it: Item): Body {
    box.makeEmpty();
    const geos = it.parts.map((p) => (p.range ? cut(p, it) : p.mesh.geometry));
    for (const [i, p] of it.parts.entries()) {
      const g = geos[i];
      if (!g.boundingBox) g.computeBoundingBox();
      pbox.copy(g.boundingBox!);
      if (p.local) pbox.applyMatrix4(p.local);
      box.union(pbox);
    }
    box.min.multiplyScalar(it.s);
    box.max.multiplyScalar(it.s);
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const group = new THREE.Group();
    for (const [i, p] of it.parts.entries()) {
      const mesh = new THREE.Mesh(geos[i], p.mesh.material);
      mesh.userData.cut = !!p.range;
      // Back off the box centre, scale, then its own pose in the prop.
      mesh.matrixAutoUpdate = false;
      mesh.matrix.makeTranslation(-c.x, -c.y, -c.z).multiply(m4.makeScale(it.s, it.s, it.s));
      if (p.local) mesh.matrix.multiply(p.local);
      group.add(mesh);
    }
    group.quaternion.setFromAxisAngle(UP, it.rot);
    group.position.copy(c).applyQuaternion(group.quaternion).add(va.set(it.x, it.y, it.z));
    it.owner.add(group);
    // Thin things get a fatter box for their inertia, so they don't spin like tops.
    const X = Math.max(size.x, 0.3);
    const Y = Math.max(size.y, 0.3);
    const Z = Math.max(size.z, 0.3);
    const invI = new THREE.Vector3(12 / (Y * Y + Z * Z), 12 / (X * X + Z * Z), 12 / (X * X + Y * Y));
    const b: Body = { group, v: new THREE.Vector3(), w: new THREE.Vector3(), half: size.multiplyScalar(0.5), invI, still: 0, age: 0, asleep: false, wide: it.name === 'gate', sink: -1 };
    it.body = b;
    return b;
  }

  /** World inverse inertia (per unit mass) applied to `x`. */
  private invInertia(b: Body, x: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    qb.copy(b.group.quaternion).invert();
    out.copy(x).applyQuaternion(qb).multiply(b.invI).applyQuaternion(b.group.quaternion);
    return out;
  }

  // ---------------------------------------------------------------- tumbling
  private stepBody(b: Body, dt: number, stage: Stage): void {
    const g = b.group;
    b.v.y -= 9.81 * dt;
    const px = g.position.x;
    const pz = g.position.z;
    g.position.addScaledVector(b.v, dt);
    // A gate is wider than a bridge deck: its parapets keep it from going over.
    if (b.wide && stage.deckAt) {
      const was = stage.deckAt(px, pz, 0);
      if (g.position.y > was - 0.5 && Number.isNaN(stage.deckAt(g.position.x, g.position.z, 0))) {
        g.position.x = px;
        g.position.z = pz;
        b.v.x = b.v.z = 0;
      }
    }
    qa.set(b.w.x * dt * 0.5, b.w.y * dt * 0.5, b.w.z * dt * 0.5, 0).multiply(g.quaternion);
    g.quaternion.set(g.quaternion.x + qa.x, g.quaternion.y + qa.y, g.quaternion.z + qa.z, g.quaternion.w + qa.w).normalize();
    // Ground contacts at the box's corners.
    let deepest = 0;
    let touching = false;
    // On a bridge deck, or fallen off it: ask for the surface at its own height.
    const was = stage.level;
    stage.level = g.position.y;
    // A gate's ends can hang past a bridge deck, so it needs points between them.
    const across = b.wide ? 5 : 2;
    for (let k = 0; k < across * 4; k++) {
      const x = ((k >> 2) / (across - 1)) * 2 - 1;
      const r = va.set(x * b.half.x, k & 2 ? b.half.y : -b.half.y, k & 1 ? b.half.z : -b.half.z).applyQuaternion(g.quaternion);
      const px = g.position.x + r.x;
      const pz = g.position.z + r.z;
      const pen = stage.heightAt(px, pz) - (g.position.y + r.y);
      // (Far below the surface: it went down beside a ledge, not through it.)
      if (pen <= 0 || (b.wide && pen > 1.5)) continue;
      touching = true;
      deepest = Math.max(deepest, pen);
      // Velocity of that corner.
      const vp = vb.crossVectors(b.w, r).add(b.v);
      if (vp.y >= 0) continue;
      // Normal impulse (unit mass), a little bounce.
      const rn = vc.crossVectors(r, UP);
      const kn = 1 + this.invInertia(b, rn, vd).cross(r).y;
      const jn = (-(1 + 0.2) * vp.y) / kn;
      b.v.y += jn;
      this.invInertia(b, vc.crossVectors(r, ve.set(0, jn, 0)), vd);
      b.w.add(vd);
      // Friction against the ground, up to mu times the normal impulse.
      vp.crossVectors(b.w, r).add(b.v);
      vp.y = 0;
      const vt = vp.length();
      if (vt > 1e-4) {
        const t = vp.multiplyScalar(1 / vt);
        const rt = vc.crossVectors(r, t);
        const kt = 1 + this.invInertia(b, rt, vd).cross(r).dot(t);
        const jt = Math.min(vt / kt, 0.6 * jn);
        b.v.addScaledVector(t, -jt);
        this.invInertia(b, vc.crossVectors(r, t).multiplyScalar(-jt), vd);
        b.w.add(vd);
      }
    }
    stage.level = was;
    if (touching) {
      g.position.y += deepest * 0.8;
      // Scraping along: bleed off what is left.
      const k = Math.exp(-dt * 1.5);
      b.v.x *= k;
      b.v.z *= k;
      b.w.multiplyScalar(Math.exp(-dt * 1.2));
    }
    clampLen(b.w, 25);
    if (touching && b.v.lengthSq() < 0.04 && b.w.lengthSq() < 0.1) b.still += dt;
    else b.still = 0;
    b.age += dt;
    if (b.still > 0.5 || b.age > 10) b.asleep = true;
  }
}

/** A copy of a run of a merged mesh, in the prop's own frame (from its standing shape). */
function cut(p: Part, it: { x: number; y: number; z: number; rot: number }): THREE.BufferGeometry {
  const src = p.mesh.geometry;
  const { start, count } = p.range!;
  const g = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) {
    const a = attr as THREE.BufferAttribute;
    const data = name === 'position' && p.kept ? p.kept.slice() : (a.array as Float32Array).slice(start * a.itemSize, (start + count) * a.itemSize);
    g.setAttribute(name, new THREE.BufferAttribute(data, a.itemSize));
  }
  qa.setFromAxisAngle(UP, -it.rot);
  g.translate(-it.x, -it.y, -it.z);
  g.applyQuaternion(qa);
  return g;
}

/** Takes a loose copy out of the scene (and frees what was cut for it). */
function dropBody(b: Body): void {
  b.group.removeFromParent();
  for (const m of b.group.children as THREE.Mesh[]) if (m.userData.cut) m.geometry.dispose();
}

/** Rewrites a wire's vertices: each end's fall, fading along the span, never under the ground. */
function writeWire(w: Wire): void {
  const arr = w.attr.array as Float32Array;
  const [a, b] = w.ends;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz || 1;
  for (let i = 0; i < w.range.count; i++) {
    const x = w.orig[i * 3];
    const y = w.orig[i * 3 + 1];
    const z = w.orig[i * 3 + 2];
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / len2));
    const d = a.d * (1 - t) ** 1.5 + b.d * t ** 1.5;
    arr[(w.range.start + i) * 3 + 1] = d > 0 ? Math.max(y - d, Math.min(y, w.floor![i])) : y;
  }
  w.attr.addUpdateRange(w.range.start * 3, w.range.count * 3);
  w.attr.needsUpdate = true;
}

/** Where along a line (0 at its first end, 1 at its second) it crosses the car's
 *  footprint, or null if it misses. */
function crossing(x0: number, z0: number, x1: number, z1: number, car: Vehicle, fx: number, fz: number, hz: number): number | null {
  const { halfW } = car.geometry;
  // Ends in the footprint's axes (a along the nose, b across).
  const ax = x0 - car.p.x;
  const az = z0 - car.p.z;
  const a0 = ax * fx + az * fz;
  const b0 = ax * fz - az * fx;
  const da = (x1 - x0) * fx + (z1 - z0) * fz;
  const db = (x1 - x0) * fz - (z1 - z0) * fx;
  // Clip the run's parameter to the rectangle (Liang-Barsky).
  let s0 = 0;
  let s1 = 1;
  for (const [p, q] of [
    [-da, a0 + hz],
    [da, hz - a0],
    [-db, b0 + halfW],
    [db, halfW - b0],
  ]) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) s0 = Math.max(s0, r);
    else s1 = Math.min(s1, r);
    if (s0 > s1) return null;
  }
  return (s0 + s1) / 2;
}

/** Height of a tape run above the ground at `s` (0 at end A, 1 at end B). */
function tapeHeight(t: Tape, s: number): number {
  if (t.cutK < 0) {
    // Slack goes out of it as it comes down.
    const sag = (0.48 * Math.min(t.hA, t.hB)) / TAPE_H;
    return t.hA * (1 - s) + t.hB * s - sag * s * (1 - s);
  }
  // Snapped: each half hangs from its post to the loose end.
  const sL = t.cutK / t.segs;
  const sR = (t.cutK + 1) / t.segs;
  if (s <= sL) return sL > 0 ? t.hA + (t.hCut - t.hA) * (s / sL) : t.hCut;
  if (s >= sR) return sR < 1 ? t.hCut + (t.hB - t.hCut) * ((s - sR) / (1 - sR)) : t.hCut;
  return t.hCut;
}

/** Rewrites a tape run's vertices from the heights of its ends (and loose ends). */
function writeTape(t: Tape): void {
  const arr = t.attr.array as Float32Array;
  const ga = t.ground(t.ax, t.az);
  const gb = t.ground(t.bx, t.bz);
  // Once low it follows the ground.
  const low = Math.min(t.hA, t.hB, t.hCut) < TAPE_H || t.cutK >= 0;
  const y = (s: number, x: number, z: number) => {
    const v = ga * (1 - s) + gb * s + tapeHeight(t, s);
    return low ? Math.max(v, t.ground(x, z) + TAPE_LOW) : v;
  };
  let o = t.start * 3;
  const put = (x: number, yy: number, z: number) => {
    arr[o++] = x;
    arr[o++] = yy;
    arr[o++] = z;
  };
  for (let k = 0; k < t.segs; k++) {
    const s0 = k / t.segs;
    const s1 = (k + 1) / t.segs;
    const xa = t.ax + (t.bx - t.ax) * s0;
    const za = t.az + (t.bz - t.az) * s0;
    const xb = t.ax + (t.bx - t.ax) * s1;
    const zb = t.az + (t.bz - t.az) * s1;
    if (k === t.cutK) {
      // The gap: a collapsed segment draws nothing.
      for (let v = 0; v < 6; v++) put(xa, ga, za);
      continue;
    }
    const ya = y(s0, xa, za);
    const yb = y(s1, xb, zb);
    put(xa, ya, za);
    put(xb, yb, zb);
    put(xa, ya - TAPE_W, za);
    put(xb, yb, zb);
    put(xb, yb - TAPE_W, zb);
    put(xa, ya - TAPE_W, za);
  }
  t.attr.addUpdateRange(t.start * 3, t.segs * 18);
  t.attr.needsUpdate = true;
}

function clampLen(v: THREE.Vector3, max: number): void {
  const l = v.length();
  if (l > max) v.multiplyScalar(max / l);
}

/** The one set of knockable props in the world. */
export const knock = new Knockables();
