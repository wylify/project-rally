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
import { clamp, stream } from './noise';
import type { Track } from './stage';

/** A road as a set-piece module sees it: the Track, and what Stage and EndlessTrack add. */
export type SetRoad = Track & {
  halfAt?(i: number): number;
  biomeAt?(i: number): Biome;
  /** Stage: the whole stage's fullness. */
  fullness?: Fullness | null;
  /** Endless: the fullness around a sample, built block by block. */
  fullnessAt?(i: number): Fullness | null;
  spans?: CoveredSpan[];
};

const DEBUG = typeof location !== 'undefined' && new URLSearchParams(location.search).get('debug') === 'districts';
const DEBUG_POST = new THREE.BoxGeometry(0.4, 1, 0.4);
const DEBUG_MAT = new THREE.MeshBasicMaterial();

/** Length of road (m) each stretch covers. */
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
}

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
    this.manage(this.road.startIndex);
  }

  /** Builds what one stretch holds, or null for nothing. */
  protected abstract build(ctx: StretchCtx): S | null;

  /** Per-frame motion of a built stretch (cranes, trains, petals...). */
  protected tick(_s: S, _dt: number, _index: number, _camera: THREE.Vector3): void {}

  /** Frees what a stretch made beyond its group's own geometry. */
  protected release(_s: S): void {}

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

  private manage(index: number): void {
    const mid = Math.floor(index / STRETCH);
    for (const [k, s] of this.stretches)
      if (k < mid - 1 || k > mid + 6) {
        if (s) this.drop(s);
        this.stretches.delete(k);
      }
    for (let k = mid - 1; k <= mid + 5; k++) {
      if (k < 0 || this.stretches.has(k)) continue;
      // Endless roads: wait until the road through it is laid.
      if ((k + 1) * STRETCH + 120 > this.road.length && this.road.length < this.road.finishIndex) continue;
      const s = this.make(k);
      this.stretches.set(k, s);
      if (s) this.root.add(s.group);
    }
  }

  private make(k: number): S | null {
    const r = this.road;
    const a = Math.max(r.startIndex - 60, k * STRETCH);
    const e = Math.min(r.finishIndex + 60, (k + 1) * STRETCH, r.length - 1);
    if (e - a < 40) return null;
    const biome = this.biomeAt((a + e) >> 1);
    if (biome.family !== this.family) return null;
    const s = this.build({ k, a, e, biome, rng: stream((this.seed * 2654435761) ^ (k * 40503 + 17), this.salt) });
    if (!DEBUG) return s;
    const out = s ?? ({ group: new THREE.Group() } as S);
    out.group.add(this.debugPosts(a, e));
    return out;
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
    for (const s of this.stretches.values()) if (s) this.drop(s);
    this.stretches.clear();
  }
}

/** Does a road (or a run that may pass into other lands) touch this family? */
export function mayMeet(b: Biome, family: Family, changing: boolean): boolean {
  return b.family === family || changing;
}
