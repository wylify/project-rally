// The frame every era-2 set-piece module (industry.ts, nippon.ts) is built
// on: the road is cut into stretches, each built from its own seed a little
// ahead of the car and dropped behind it, on stage and endless roads alike.
// A module only says what one stretch holds (`build`) and what moves each
// frame (`tick`). Modelled on highland.ts, which predates it.
//
// The contract a module gets (docs/new-biomes-plan.md, WP0):
//   - the road (`SetRoad`): samples xs/ys/zs, headings, half widths, the
//     landscape at each sample, heights of the ground, water;
//   - its fullness (districts.ts): density 0..1 and the district at a sample;
//   - covered spans over the road (halls, torii, sheds) once WP1/WP2 lay them;
//   - a stream of random numbers per stretch that depends on nothing else.
// What it returns: a group of meshes per stretch (merged GB geometry), and
// later colliders and knock-downs (WP0b).

import * as THREE from 'three';
import type { Biome, Family } from './biomes';
import type { District, Fullness } from './districts';
import { densityAt, districtAt } from './districts';
import type { CoveredSpan } from './features';
import type { Fabric } from './fabric';
import { HALL_ROOF, HALL_WALL, TORII_BEAM, TRACK_GAP, yardColliders, type YardPlan } from './yards';
import { clamp, stream } from './noise';
import type { Track } from './stage';

/** A road as a set-piece module sees it: the Track, and what Stage and EndlessTrack add. */
export type SetRoad = Track & {
  /** Within a harbor works or its water? */
  harborAt?(x: number, z: number, pad?: number): boolean;
  halfAt?(i: number): number;
  biomeAt?(i: number): Biome;
  /** Stage: the whole stage's fullness. */
  fullness?: Fullness | null;
  /** Endless: the fullness around a sample, built block by block. */
  fullnessAt?(i: number): Fullness | null;
  spans?: CoveredSpan[];
  /** Era 2 road features: halls, drift pads (with their cones), rail crossings, raised yards. */
  yards?: YardPlan | null;
  /** Stage: the whole stage's fabric (fabric.ts). */
  fabric?: Fabric | null;
  /** Endless: the fabric of each stretch of STRETCH m, by stretch number. */
  fabrics?: Map<number, Fabric>;
  /** Endless: has the fabric of stretch k been laid (or will none ever be)? */
  fabricReady?(k: number): boolean;
};

const EMPTY: Fabric = { plots: [], streets: [], poles: [], links: [], slots: [] };

const DEBUG = typeof location !== 'undefined' && new URLSearchParams(location.search).get('debug') === 'districts';
const DEBUG_POST = new THREE.BoxGeometry(0.4, 1, 0.4);
const DEBUG_MAT = new THREE.MeshBasicMaterial();

/** Length of road (m) each stretch covers. Endless roads lay their fabric in
 *  stretches of the same length and numbering (FABRIC_STRETCH in endless.ts). */
export const STRETCH = 250;

/** One built stretch of a module. */
export interface Built {
  group: THREE.Group;
}

/** What a module is given to build one stretch [a, e) of road. */
export interface StretchCtx {
  k: number;
  a: number;
  e: number;
  /** Landscape at the stretch's middle. */
  biome: Biome;
  rng: () => number;
  /** The plots facing samples [a, e), the streets, poles, slots and links
   *  belonging to them (each thing is in exactly one stretch). */
  fabric: Fabric;
}

/** Time a frame spends on the stretch being built (ms), and how many stretches ahead it must stand whatever it takes. */
const STRETCH_MS = 2.5;
const NEAR_STRETCHES = 3;

export abstract class SetPieces<S extends Built = Built> {
  readonly root = new THREE.Group();
  private stretches = new Map<number, S | null>();
  /** What has been placed, and where (for checks and debugging). */
  readonly placed: { kind: string; x: number; z: number }[] = [];

  constructor(
    protected road: SetRoad,
    protected b: Biome,
    protected seed: number,
    /** The family this module dresses; stretches of any other land stay empty. */
    protected family: Family,
    /** Salt of the module's own stretch seeds. Never change it once shipped. */
    private salt: number,
  ) {}

  /** Call at the end of the subclass constructor: the first stretches now, so
   *  their shaders compile with the rest of the world. */
  protected start(): void {
    this.manage(this.road.startIndex, Infinity);
  }

  /** Builds what one stretch holds, or null for nothing. */
  protected abstract build(ctx: StretchCtx): S | null;

  /** `build` in small steps, for a module whose stretches take too long for one frame. */
  // deno-lint-ignore require-yield
  protected *steps(ctx: StretchCtx): Generator<void, S | null, void> {
    return this.build(ctx);
  }

  /** Per-frame motion of a built stretch (cranes, trains, petals...). */
  protected tick(_s: S, _dt: number, _index: number, _camera: THREE.Vector3): void {}

  /** Frees what a stretch made beyond its group's own geometry. */
  protected release(_s: S): void {}

  /** Every stretch built now (what a module's other parts, petals or birds, look through). */
  protected forEachBuilt(fn: (s: S) => void): void {
    for (const s of this.stretches.values()) if (s) fn(s);
  }

  protected mark(kind: string, x: number, z: number): void {
    if (this.placed.length < 4000) this.placed.push({ kind, x, z });
  }

  // ---------------------------------------------------------------- the road

  protected biomeAt(i: number): Biome {
    return this.road.biomeAt ? this.road.biomeAt(clamp(i, 0, this.road.length - 1)) : this.road.biome;
  }

  protected half(i: number): number {
    return this.road.halfAt ? this.road.halfAt(clamp(i, 0, this.road.length - 1)) : 3.7;
  }

  /** The point `off` m to one side (+1 right, -1 left) of road sample i. */
  protected side(i: number, side: number, off: number): { x: number; z: number } {
    const r = this.road;
    return { x: r.xs[i] - r.dzs[i] * side * off, z: r.zs[i] + r.dxs[i] * side * off };
  }

  protected fullness(i: number): Fullness | null {
    return this.road.fullnessAt ? this.road.fullnessAt(i) : (this.road.fullness ?? null);
  }

  /** How full the road is at sample i (0: open nature .. 1: packed core). */
  protected density(i: number): number {
    return densityAt(this.fullness(i), i);
  }

  protected district(i: number): District | null {
    return districtAt(this.fullness(i), i);
  }

  // ---------------------------------------------------------------- streaming

  /** The stretch being built, a little each frame. */
  private job: { k: number; it: Generator<void, S | null, void> } | null = null;

  /** Works on the stretch in hand for `ms` (at least one step); returns whether none is left. */
  private work(ms: number): boolean {
    const until = performance.now() + ms;
    while (this.job) {
      const { k, it } = this.job;
      const r = it.next();
      if (r.done) {
        this.job = null;
        this.stretches.set(k, r.value);
        if (r.value) this.root.add(r.value.group);
      }
      if (performance.now() > until) break;
    }
    return !this.job;
  }

  /** `ms`: how long to work on stretches still far ahead; the near ones are built at once. */
  private manage(index: number, ms = STRETCH_MS): void {
    const mid = Math.floor(index / STRETCH);
    if (this.job && (this.job.k < mid + NEAR_STRETCHES || this.job.k > mid + 6)) this.work(Infinity);
    for (const [k, s] of this.stretches)
      if (k < mid - 1 || k > mid + 6) {
        if (s) this.drop(s);
        this.stretches.delete(k);
      }
    if (this.job && !this.work(ms)) return;
    for (let k = mid - 1; k <= mid + 5; k++) {
      if (k < 0 || this.stretches.has(k)) continue;
      // Endless roads: wait until the road through it is laid, and its fabric.
      if ((k + 1) * STRETCH + 120 > this.road.length && this.road.length < this.road.finishIndex) continue;
      if (this.road.fabricReady && !this.road.fabricReady(k)) continue;
      this.job = { k, it: this.make(k) };
      if (!this.work(k < mid + NEAR_STRETCHES ? Infinity : ms)) return;
    }
  }

  private *make(k: number): Generator<void, S | null, void> {
    const r = this.road;
    const a = Math.max(r.startIndex - 60, k * STRETCH);
    const e = Math.min(r.finishIndex + 60, (k + 1) * STRETCH, r.length - 1);
    if (e - a < 40) return null;
    const biome = this.biomeAt((a + e) >> 1);
    if (biome.family !== this.family) return null;
    const fabric = this.fabricOf(k, a, e);
    const s = yield* this.steps({ k, a, e, biome, rng: stream((this.seed * 2654435761) ^ (k * 40503 + 17), this.salt), fabric });
    if (!DEBUG) return s;
    const out = s ?? ({ group: new THREE.Group() } as S);
    out.group.add(this.debugPosts(a, e));
    out.group.add(debugFabric(fabric));
    if (this.road.yards) out.group.add(this.debugYards(a, e));
    return out;
  }

  /** The fabric of stretch k: by its own number on an endless road, cut out
   *  of the stage's by the sample each thing faces. */
  private fabricOf(k: number, a: number, e: number): Fabric {
    const r = this.road;
    if (r.fabrics) return r.fabrics.get(k) ?? EMPTY;
    const f = r.fabric;
    if (!f) return EMPTY;
    // Stage stretches are clipped to its ends: the first and last take what lies beyond.
    const lo = k === Math.floor(Math.max(0, r.startIndex - 60) / STRETCH) ? -Infinity : a;
    const hi = (k + 1) * STRETCH >= r.finishIndex + 60 ? Infinity : e;
    const inside = (i: number) => i >= lo && i < hi;
    const plots = f.plots.filter((p) => inside(p.i));
    const ids = new Set(plots.map((p) => p.id));
    const poles = f.poles.filter((p) => inside(p.i));
    const poleIds = new Set(poles.map((p) => f.poles.indexOf(p)));
    const mine = (end: { plot?: number; pole?: number }) => (end.plot !== undefined ? ids.has(end.plot) : end.pole !== undefined && poleIds.has(end.pole));
    return { plots, streets: f.streets.filter((st) => inside(st.i)), poles, links: f.links.filter((l) => (l.i !== undefined ? inside(l.i) : mine(l.a))), slots: f.slots.filter((sl) => ids.has(sl.plot)), kerbs: f.kerbs?.filter((q) => inside(Math.floor(q.a))) };
  }

  /** ?debug=districts: a post every 25 m by the road, green in open nature,
   *  yellow in the fringe, red in a district's core, white over a covered span. */
  private debugPosts(a: number, e: number): THREE.Object3D {
    const r = this.road;
    const idx: number[] = [];
    for (let i = Math.ceil(a / 25) * 25; i < e; i += 25) idx.push(i);
    const mesh = new THREE.InstancedMesh(DEBUG_POST, DEBUG_MAT, Math.max(1, idx.length));
    mesh.userData.shared = true;
    mesh.count = idx.length;
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    idx.forEach((i, n) => {
      const p = this.side(i, 1, this.half(i) + 1.2);
      const d = this.density(i);
      const h = 1 + d * 5;
      m.makeScale(1, h, 1).setPosition(p.x, r.heightAt(p.x, p.z) + h / 2, p.z);
      mesh.setMatrixAt(n, m);
      const spanned = r.spans?.some((t) => i >= t.a && i <= t.b);
      mesh.setColorAt(n, spanned ? c.set(0xffffff) : c.setHSL(0.33 * (1 - d), 0.85, 0.5));
    });
    return mesh;
  }

  /** ?debug=districts: hall walls (orange, roof high), rails across the road
   *  (steel), cones on the drift pads (yellow), raised yards (cyan posts). */
  private debugYards(a: number, e: number): THREE.Object3D {
    const r = this.road;
    const y = r.yards!;
    const boxes: { x: number; y: number; z: number; rot: number; w: number; h: number; d: number; c: number }[] = [];
    for (const h of y.halls)
      for (let i = Math.max(a, h.a); i <= Math.min(e - 1, h.b); i += 2)
        for (const sd of [-1, 1]) {
          const p = this.side(i, sd, this.half(i) + HALL_WALL + 0.4);
          boxes.push({ x: p.x, y: r.ys[i], z: p.z, rot: Math.atan2(r.dxs[i], r.dzs[i]), w: 0.4, h: HALL_ROOF, d: 2, c: 0xff8a20 });
        }
    for (const rc of y.rails) {
      if (rc.i < a || rc.i >= e) continue;
      for (let t = 0; t < rc.tracks; t++)
        for (const g of [-0.72, 0.72]) {
          const o = (t - (rc.tracks - 1) / 2) * TRACK_GAP + g;
          boxes.push({ x: rc.x - rc.uz * o, y: r.ys[rc.i] + 0.05, z: rc.z + rc.ux * o, rot: Math.atan2(rc.ux, rc.uz), w: 0.12, h: 0.15, d: 60, c: 0x9aa4b0 });
        }
    }
    // Torii posts (red), rock-shed columns and wall (grey), gutters (blue), dyke edges (green).
    for (const c of yardColliders(y, { xs: r.xs, zs: r.zs, dxs: r.dxs, dzs: r.dzs, halfAt: (i) => this.half(i) }, a, e)) if (c.h !== HALL_ROOF) boxes.push({ x: c.x, y: r.heightAt(c.x, c.z), z: c.z, rot: 0, w: c.r * 2, h: c.h, d: c.r * 2, c: c.h === TORII_BEAM ? 0xe03020 : 0x909090 });
    for (const g of y.gutters)
      for (let i = Math.max(a, g.a); i <= Math.min(e - 1, g.b); i += 2) {
        const p = this.side(i, g.side, this.half(i) + 0.3);
        boxes.push({ x: p.x, y: r.ys[i] - 0.2, z: p.z, rot: Math.atan2(r.dxs[i], r.dzs[i]), w: 0.6, h: 0.25, d: 2, c: 0x3060ff });
      }
    for (const d of y.dykes)
      for (let i = Math.max(a, d.a); i <= Math.min(e - 1, d.b); i += 6)
        for (const sd of [-1, 1]) {
          const p = this.side(i, sd, this.half(i) + 0.8);
          boxes.push({ x: p.x, y: r.ys[i] - 0.8, z: p.z, rot: 0, w: 0.3, h: 1, d: 0.3, c: 0x30c050 });
        }
    for (const p of y.pads) if (p.i >= a && p.i < e) for (const c of p.cones) boxes.push({ x: c.x, y: r.heightAt(c.x, c.z), z: c.z, rot: 0, w: 0.4, h: 0.7, d: 0.4, c: 0xffd020 });
    for (const yd of y.raised)
      for (const i of [yd.a, yd.a + yd.ramp, yd.b - yd.ramp, yd.b])
        if (i >= a && i < e) {
          const p = this.side(i, -1, this.half(i) + 1.2);
          boxes.push({ x: p.x, y: r.ys[i], z: p.z, rot: 0, w: 0.3, h: 4, d: 0.3, c: 0x30e0f0 });
        }
    const mesh = new THREE.InstancedMesh(UNIT_BOX, DEBUG_MAT, Math.max(1, boxes.length));
    mesh.userData.shared = true;
    mesh.count = boxes.length;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    boxes.forEach((b, n) => {
      m.compose(new THREE.Vector3(b.x, b.y, b.z), q.setFromAxisAngle(up, b.rot), new THREE.Vector3(b.w, b.h, b.d));
      mesh.setMatrixAt(n, m);
      mesh.setColorAt(n, c.set(b.c));
    });
    return mesh;
  }

  private drop(s: S): void {
    this.root.remove(s.group);
    s.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !m.userData.shared) m.geometry.dispose();
    });
    this.release(s);
  }

  /** Moves everything along. */
  update(dt: number, index: number, camera: THREE.Vector3): void {
    this.manage(index);
    for (const s of this.stretches.values()) if (s) this.tick(s, dt, index, camera);
  }

  dispose(): void {
    this.work(Infinity);
    for (const s of this.stretches.values()) if (s) this.drop(s);
    this.stretches.clear();
  }
}

const PLOT_COLOR: Record<string, number> = { building: 0x8a9ab0, compound: 0x9a70b0, yard: 0xc0a070, parking: 0x505058, garden: 0x50a050, field: 0xb0c050, empty: 0x806040 };
const LINK_COLOR: Record<string, number> = { pipe: 0xe0a020, conveyor: 0xe06020, walkway: 0x40c0e0, gantry: 0xff3030, wires: 0x202020, arcade: 0xe040a0, overpass: 0x30e080, steps: 0xffffff };
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);

/** ?debug=districts: the fabric as boxes: plots (coloured by kind, as tall as
 *  their storeys) on dark plinths down to the lowest ground under them, side
 *  streets, poles, and links as lines. */
function debugFabric(f: Fabric): THREE.Object3D {
  const g = new THREE.Group();
  const boxes: { x: number; z: number; y0: number; y1: number; rot: number; w: number; d: number; c: number }[] = [];
  for (const p of f.plots) {
    if (p.drop > 0.3) boxes.push({ x: p.x, z: p.z, y0: p.y - p.drop, y1: p.y, rot: p.rot, w: p.w, d: p.d, c: 0x303030 });
    const h = p.storeys ? p.storeys * 3.2 : 0.25;
    boxes.push({ x: p.x, z: p.z, y0: p.y, y1: p.y + h, rot: p.rot, w: p.w * 0.92, d: p.d * 0.92, c: PLOT_COLOR[p.kind] });
  }
  for (const s of f.streets) {
    const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
    boxes.push({ x: (s.x0 + s.x1) / 2, z: (s.z0 + s.z1) / 2, y0: s.y - 0.1, y1: s.y + 0.1, rot: Math.atan2(s.x1 - s.x0, s.z1 - s.z0), w: s.half * 2, d: len, c: 0x404040 });
  }
  for (const p of f.poles) boxes.push({ x: p.x, z: p.z, y0: p.y, y1: p.y + 8, rot: 0, w: 0.25, d: 0.25, c: 0x6a5030 });
  const mesh = new THREE.InstancedMesh(UNIT_BOX, DEBUG_MAT, Math.max(1, boxes.length));
  mesh.userData.shared = true;
  mesh.count = boxes.length;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  boxes.forEach((b, n) => {
    m.compose(new THREE.Vector3(b.x, b.y0, b.z), q.setFromAxisAngle(up, b.rot), new THREE.Vector3(b.w, Math.max(0.05, b.y1 - b.y0), b.d));
    mesh.setMatrixAt(n, m);
    mesh.setColorAt(n, c.set(b.c));
  });
  g.add(mesh);
  if (f.links.length) {
    const pos: number[] = [];
    const col: number[] = [];
    for (const l of f.links) {
      pos.push(l.a.x, l.a.y, l.a.z, l.b.x, l.b.y, l.b.z);
      c.set(LINK_COLOR[l.kind]);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true })));
  }
  return g;
}

/** Does a road (or a run that may pass into other lands) touch this family? */
export function mayMeet(b: Biome, family: Family, changing: boolean): boolean {
  return b.family === family || changing;
}
