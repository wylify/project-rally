// A whole generated works drawn from its plain data (siteTypes.ts `SiteWorks`
// and its buildings), and what the car can hit in it.
//
//   new WorksMesh(works, buildings, env, { knock })   the picture; add `group` to the scene
//     .ready(ms)     builds what is missing, nearest to `from` first; true once all is there
//     .update(cam)   once a frame: goes on building a little, picks detail, moves the machines
//   worksSolids(works, buildings)                      everything that stops the car
//   worksLoose(works)                                  everything that flies when hit, piece by piece
//
// What is not a building goes into patches of 56 m: floors and the plain
// shapes of what stands there show far, all the rest near by.

import * as THREE from 'three';
import { smokeFor } from './industrySky';
import type { knock as Knock } from './knock';
import { retroMaterial, retroUniforms } from './retro';
import { drawEdges, edgeRailings, edgeSolids, edgesOf } from './siteEdges';
import { beamMaterials } from './siteBeams';
import { Ground, areaY, drawAreas, drawWear, groundMaterials } from './siteGround';
import { SiteMesh, siteMaterials, siteSolids } from './siteKit';
import type { SiteEnv } from './siteKit';
import type { SiteSolid } from './siteKitPlan';
import { insideOf, isWorks } from './siteLevels';
import { drawMachine, machineSolids, puffMeshes } from './siteMachines';
import type { Mover, Puff } from './siteMachines';
import { drawFar, drawPiece, loosePieces, markerPieces, markerSolids } from './siteMarkers';
import type { TapeRun, WorksPiece } from './siteMarkers';
import { Skin } from './siteSkin';
import type { LightAt, V } from './siteSkin';
import { drawSpans, tunnelLight } from './siteSpans';
import type { SiteBuilding, SiteWorks } from './siteTypes';
import { inTunnel, spansOf } from './worksSpans';
import { isShell, shellMesh } from './siteKitHarborShell';
import type { Spans } from './worksSpans';

/** Side of a patch (m), how far its near part shows, and its plain part. */
const PATCH = 56;
const NEAR = 95;
const FAR = 420;

/** Everything that stops the car: buildings (walls left out, as in `siteSolids`), barriers, walls between terraces, machines. */
export function worksSolids(w: SiteWorks, buildings: SiteBuilding[] = []): SiteSolid[] {
  return [...buildings.flatMap(siteSolids), ...w.markers.flatMap(markerSolids), ...edgeSolids(w), ...w.machines.flatMap((m) => machineSolids(m, m.kind === 'crane' && !roofed(m, buildings) ? floorAt(w, m.x, m.y, m.z) : undefined))];
}

/** Whether a spot lies in a building one can be in. */
const roofed = (m: { x: number; z: number }, buildings: SiteBuilding[]): SiteBuilding | undefined =>
  buildings.find((b) => {
    const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
    const [dx, dz] = [m.x - b.x, m.z - b.z];
    return (b.lane || isWorks(b)) && Math.abs(dx * c - dz * s) < b.w / 2 - 0.1 && Math.abs(dx * s + dz * c) < b.d / 2 - 0.1;
  });

/** The highest ground under a spot. */
function floorAt(w: SiteWorks, x: number, y: number, z: number): number {
  let best = -Infinity;
  for (const a of w.areas) if (insideOf(a.poly, x, z)) {
    const h = areaY(a, x, z);
    if (h < y && h > best) best = h;
  }
  return best > -Infinity ? best : y - 7;
}

/** Everything that flies when hit, and the tape between its posts. */
export function worksLoose(w: SiteWorks): { pieces: WorksPiece[]; tapes: TapeRun[] } {
  const all = w.markers.map((m, i) => markerPieces(m, w.style, i));
  return { pieces: [...all.flatMap((m) => m.pieces.filter((p) => p.knock)), ...w.loose.flatMap(loosePieces), ...edgeRailings(w)], tapes: all.flatMap((m) => m.tapes) };
}

export interface WorksOptions {
  /** The knock-down system (knock.ts): with it cones, tape and loose things fly. Left out, they only stand there. */
  knock?: typeof Knock;
  /** Where the car comes from: built first. */
  from?: { x: number; z: number };
  /** Draw the chimneys' smoke as well (default). Else take it from `smoke`. */
  smoke?: boolean;
  /** Height of the ground beside the works. */
  land?: (x: number, z: number) => number;
  /** What there is to build is worked out by `planned`, not at once. */
  bits?: boolean;
}

interface Patch {
  x: number;
  z: number;
  near: THREE.Group;
  far: THREE.Group;
  plain: THREE.Group;
  movers: { o: THREE.Object3D; m: Mover }[];
  triangles: number;
}

/** Tape of its own, that shivers in the wind. */
let tapeMat: THREE.ShaderMaterial | null = null;

export class WorksMesh {
  readonly group = new THREE.Group();
  readonly halls: SiteMesh[] = [];
  readonly smoke: SiteMesh['smoke'] = [];
  /** Longest single piece of building work so far (ms), and all of it. */
  slowest = 0;
  /** The pieces that took over 8 ms, with their names (for measuring). */
  readonly slow: [string, number][] = [];
  spent = 0;
  private readonly todo: { d: number; name: string; run: () => void }[] = [];
  private readonly patches: Patch[] = [];
  private readonly byId = new Map<number, SiteBuilding>();
  private readonly made = new Map<number, SiteMesh>();
  readonly spans: Spans;
  private readonly under: ((p: V, n: V) => V) | null;
  private sorted = false;

  constructor(readonly works: SiteWorks, readonly buildings: SiteBuilding[], private readonly env: SiteEnv, private readonly o: WorksOptions = {}) {
    for (const b of buildings) this.byId.set(b.id, b);
    this.spans = spansOf(works, buildings, o.land);
    this.under = tunnelLight(this.spans, env);
    const first = works.wear[0];
    const at = o.from ?? (first ? { x: first[0], z: first[2] } : { x: 0, z: 0 });
    for (const b of buildings) this.todo.push({ d: Math.hypot(b.x - at.x, b.z - at.z) - Math.max(b.w, b.d) / 2, name: `building ${b.id}`, run: () => void this.hall(b) });
    this.at = at;
    if (!o.bits) for (const _ of this.plan(at));
    if (o.smoke !== false) this.todo.push({ d: 1e9, name: 'smoke', run: () => smokeFor(this.group, this.smoke) });
  }

  private readonly at: { x: number; z: number };

  /** With `bits`: works out what there is to build, a little at a time. */
  planned(): Generator<void, void, void> {
    return this.plan(this.at);
  }

  /** Something else to be built at (x, z) when its turn comes: what belongs to the works but not to the kit. */
  later(name: string, x: number, z: number, run: () => void, more = 0): void {
    this.todo.push({ d: Math.hypot(x - this.at.x, z - this.at.z) + more, name, run });
    this.sorted = false;
  }

  /** Builds for about `ms` milliseconds. True once there is nothing left to do. */
  ready(ms = Infinity): boolean {
    const t0 = performance.now();
    let t = t0;
    if (!this.sorted) this.todo.sort((p, q) => p.d - q.d);
    this.sorted = true;
    while (this.todo.length) {
      const job = this.todo.shift()!;
      job.run();
      const q = performance.now();
      if (q - t > 8) this.slow.push([job.name, Math.round(q - t)]);
      this.slowest = Math.max(this.slowest, q - t);
      t = q;
      if (t - t0 > ms) break;
    }
    this.spent += t - t0;
    return !this.todo.length;
  }

  /** Once a frame. `ms`: how long it may go on building. */
  update(camera: { x: number; y: number; z: number }, ms = 3): void {
    const until = performance.now() + ms;
    if (this.todo.length) this.ready(ms);
    // (One after the other, the nearest first: together the parts of several halls would cost a frame.)
    for (const h of this.halls) h.gone = h.distance(camera);
    this.halls.sort((p, q) => p.gone - q.gone);
    for (const h of this.halls) {
      const t = performance.now();
      h.update(camera, t < until);
      const took = performance.now() - t;
      if (took > 8) this.slow.push([`detail of ${h.b.id}`, Math.round(took)]);
    }
    const t = retroUniforms.uTime.value;
    const k = this.env.low ? 0.7 : 1;
    for (const p of this.patches) {
      const d = Math.max(0, Math.hypot(camera.x - p.x, camera.z - p.z) - PATCH * 0.7);
      p.near.visible = d < NEAR * k;
      p.plain.visible = !p.near.visible && d < FAR * k;
      p.far.visible = d < 700;
      if (p.near.visible) for (const { o, m } of p.movers) {
        o.position.set(0, 0, 0);
        o.rotation.set(0, m.at.rot, 0);
        m.pose(o, t);
        // (`pose` gives a shift in the machine's own frame.)
        const [c, s] = [Math.cos(m.at.rot), Math.sin(m.at.rot)];
        const [x, z] = [o.position.x, o.position.z];
        o.position.set(m.at.x + x * c + z * s, m.at.y + o.position.y, m.at.z - x * s + z * c);
      }
    }
  }

  /** Goes on for `ms` with the finer levels of its buildings, nearest to `camera` first. True once all within `reach` are there. */
  prepare(camera: { x: number; z: number }, reach: number, ms: number): boolean {
    const until = performance.now() + ms;
    for (const lod of [1, 0])
      for (const h of this.halls) {
        if ((lod === 0 && !h.b.lane) || h.distance(camera) > reach) continue;
        while (h.prepareStep(lod)) if (performance.now() > until) return false;
      }
    return true;
  }

  get triangles(): number {
    return this.patches.reduce((s, p) => s + p.triangles, 0);
  }

  dispose(): void {
    this.todo.length = 0;
    for (const p of this.patches) this.o.knock?.forget(p.near);
    for (const h of this.halls) h.dispose();
    this.group.traverse((q) => q instanceof THREE.Mesh && q.geometry.dispose());
    this.group.removeFromParent();
  }

  private hall(b: SiteBuilding): SiteMesh {
    const had = this.made.get(b.id);
    if (had) return had;
    const m = isShell(b) ? shellMesh(b, this.env) : new SiteMesh(b, this.env, this.works.areas);
    this.made.set(b.id, m);
    this.halls.push(m);
    this.smoke.push(...m.smoke);
    this.group.add(m.group);
    return m;
  }

  /** The light at a spot in the works: of the building it lies in, or none (the open sky). */
  lightAt(x: number, y: number, z: number): LightAt {
    if (this.under && this.spans.tunnels.some((t) => inTunnel(t, x, y, z, 0.3))) return this.under;
    const b = roofed({ x, z }, this.buildings);
    // (The open deck of a ship lies on its roof.)
    if (b && y < b.y + b.h + (b.type === 'ferry' && b.floors!.length > 1 ? 0 : 0.5)) {
      const h = this.hall(b);
      return (p, n) => h.lightAt(p, n);
    }
    return null;
  }

  private *plan(at: { x: number; z: number }): Generator<void, void, void> {
    const w = this.works;
    const key = (x: number, z: number) => Math.floor(x / PATCH) * 65536 + Math.floor(z / PATCH);
    type Cell = { x: number; z: number; solid: WorksPiece[]; loose: WorksPiece[]; tapes: TapeRun[]; machines: SiteWorks['machines'] };
    const cells = new Map<number, Cell>();
    const cell = (x: number, z: number): Cell => {
      const k = key(x, z);
      let c = cells.get(k);
      if (!c) cells.set(k, (c = { x: (Math.floor(x / PATCH) + 0.5) * PATCH, z: (Math.floor(z / PATCH) + 0.5) * PATCH, solid: [], loose: [], tapes: [], machines: [] }));
      return c;
    };
    // Every patch some ground lies in.
    for (const a of w.areas) {
      if (this.floors(a.inside)) continue;
      const [xs, zs] = [a.poly.map((p) => p[0]), a.poly.map((p) => p[1])];
      for (let i = Math.floor(Math.min(...xs) / PATCH); i <= Math.floor(Math.max(...xs) / PATCH); i++) for (let j = Math.floor(Math.min(...zs) / PATCH); j <= Math.floor(Math.max(...zs) / PATCH); j++) cell((i + 0.5) * PATCH, (j + 0.5) * PATCH);
    }
    yield;
    for (const q of w.wear) cell(q[0], q[2]);
    for (const e of edgesOf(w)) cell((e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2);
    for (const g of this.spans.girders) cell((g.a[0] + g.b[0]) / 2, (g.a[1] + g.b[1]) / 2);
    for (const p of [...this.spans.posts, ...this.spans.tunnels]) cell(p.x, p.z);
    yield;
    for (const [i, m] of w.markers.entries()) {
      if (i % 40 === 39) yield;
      const q = markerPieces(m, w.style, i);
      for (const p of q.pieces) cell(p.x, p.z)[p.knock ? 'loose' : 'solid'].push(p);
      for (const t of q.tapes) cell((t.a[0] + t.b[0]) / 2, (t.a[2] + t.b[2]) / 2).tapes.push(t);
    }
    yield;
    for (const l of w.loose) for (const p of loosePieces(l)) cell(p.x, p.z).loose.push(p);
    for (const p of edgeRailings(w)) cell(p.x, p.z).loose.push(p);
    for (const m of w.machines) cell(m.x, m.z).machines.push(m);
    for (const c of cells.values()) {
      const only = (x: number, z: number) => key(x, z) === key(c.x, c.z);
      const patch: Patch = { x: c.x, z: c.z, near: new THREE.Group(), far: new THREE.Group(), plain: new THREE.Group(), movers: [], triangles: 0 };
      patch.near.visible = patch.plain.visible = false;
      this.patches.push(patch);
      this.group.add(patch.near, patch.far, patch.plain);
      const d = Math.hypot(c.x - at.x, c.z - at.z) - PATCH * 0.7;
      const job = (more: number, name: string, run: () => void) => this.todo.push({ d: d + more, name, run });
      job(0, 'ground', () => this.ground(patch, only));
      job(1, 'wear', () => this.wear(patch, only));
      for (let i = 0; i === 0 || i < c.solid.length; i += 60) job(6, 'solid', () => this.solid(patch, c.solid.slice(i, i + 60), only, i === 0));
      for (let i = 0; i < c.loose.length; i += 40) job(12, 'loose', () => this.loose(patch, c.loose.slice(i, i + 40), i ? [] : c.tapes));
      if (!c.loose.length && c.tapes.length) job(12, 'loose', () => this.loose(patch, [], c.tapes));
      if (c.machines.length) job(18, 'machines', () => this.machines(patch, c.machines));
    }
  }

  /** Whether the building with this id draws its own floors. */
  private floors(id: number): boolean {
    const b = this.byId.get(id);
    // (Under a passage of containers lies the yard's own paving.)
    return !!b && b.type !== 'boxhall' && isWorks(b);
  }

  private ground(p: Patch, only: (x: number, z: number) => boolean): void {
    const w = this.works;
    const g = new Ground();
    // (Ground named as inside something that draws no floors lies here like any other.)
    const open = w.areas.some((a) => a.inside >= 0 && !this.floors(a.inside)) ? { ...w, areas: w.areas.map((a) => (a.inside >= 0 && !this.floors(a.inside) ? { ...a, inside: -1 } : a)) } : w;
    g.wash = w.style.wash ?? null;
    drawAreas(g, open, w.style.seed, { only, lightAt: this.under });
    for (const m of g.meshes(this.env)) (m.renderOrder ? p.near : p.far).add(m);
    p.triangles += g.triangles;
  }

  /** The tracks driven into it. */
  private wear(p: Patch, only: (x: number, z: number) => boolean): void {
    const w = this.works;
    const wear = new Ground();
    const lit = (q: V, n: V): V => {
      const l = this.lightAt(q[0], q[1], q[2]);
      return l ? l(q, n) : [-1, 0, 0];
    };
    const soft = (x: number, y: number, z: number) => w.areas.some((a) => (a.kind === 'dirt' || a.kind === 'gravel' || a.kind === 'cinder' || a.kind === 'sand' || a.kind === 'coal') && Math.abs(areaY(a, x, z) - y) < 0.4 && insideOf(a.poly, x, z));
    drawWear(wear, w.wear, { only, lightAt: lit, loose: soft });
    for (const m of wear.meshes(this.env)) p.near.add(m);
    p.triangles += wear.triangles;
  }

  private skins(into: THREE.Group, sk: Skin, dec: Skin): void {
    const m = siteMaterials(this.env);
    for (const [s, mat] of [[sk, m.skin], [dec, m.decal]] as const) {
      const g = s.geometry();
      if (!g) continue;
      const mesh = new THREE.Mesh(g, mat);
      mesh.renderOrder = 1;
      into.add(mesh);
    }
  }

  /** `first`: with the edges and decks of the patch, not only the pieces of `list`. */
  private solid(p: Patch, list: WorksPiece[], only: (x: number, z: number) => boolean, first: boolean): void {
    const [sk, dec, far] = [new Skin(), new Skin(), new Skin()];
    for (const q of list) {
      sk.light = dec.light = far.light = this.lightAt(q.x, q.y + 0.4, q.z);
      drawPiece(sk, dec, q);
      drawFar(far, q);
    }
    sk.light = dec.light = far.light = null;
    const [slope, slopeFar] = [new Ground(), new Ground()];
    if (!first) {
      this.skins(p.near, sk, dec);
      this.skins(p.plain, far, new Skin());
      p.triangles += sk.triangles + dec.triangles;
      return;
    }
    drawEdges(sk, dec, slope, this.works, true, only, this.under);
    drawEdges(far, new Skin(), slopeFar, this.works, false, only, this.under);
    drawSpans(sk, slope, this.spans, this.works.style.seed, true, only, this.under);
    drawSpans(far, new Ground(), this.spans, this.works.style.seed, false, only, this.under);
    this.skins(p.near, sk, dec);
    this.skins(p.plain, far, new Skin());
    for (const m of slope.meshes(this.env)) p.near.add(m);
    for (const m of slopeFar.meshes(this.env)) p.plain.add(m);
    p.triangles += sk.triangles + dec.triangles + slope.triangles;
  }

  private loose(p: Patch, list: WorksPiece[], tapes: TapeRun[]): void {
    const [sk, dec] = [new Skin(), new Skin()];
    const runs: { start: number; count: number; d0: number; dn: number }[] = [];
    for (const q of list) {
      sk.light = dec.light = this.lightAt(q.x, q.y + 0.4, q.z);
      const [s0, d0] = [sk.triangles * 3, dec.triangles * 3];
      drawPiece(sk, dec, q);
      runs.push({ start: s0, count: sk.triangles * 3 - s0, d0, dn: dec.triangles * 3 - d0 });
    }
    const m = siteMaterials(this.env);
    // Every piece a run of corners of its own, so that it can be taken out when hit.
    const mesh = (s: Skin, mat: THREE.Material): THREE.Mesh | null => {
      const g = s.geometry();
      if (!g) return null;
      const flat = g.toNonIndexed();
      flat.computeBoundingSphere();
      // (Corners are read and moved when a piece is hit: memory.ts must not let go of them.)
      (flat.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
      flat.userData.keep = true;
      const q = new THREE.Mesh(flat, mat);
      q.renderOrder = 1;
      p.near.add(q);
      return q;
    };
    const [a, b] = [mesh(sk, m.skin), mesh(dec, m.decal)];
    p.triangles += sk.triangles + dec.triangles;
    const { knock } = this.o;
    if (knock && a) list.forEach((q, i) => {
      const u = runs[i];
      const parts = [{ mesh: a, index: -1, range: { start: u.start, count: u.count } }];
      if (b && u.dn) parts.push({ mesh: b, index: -1, range: { start: u.d0, count: u.dn } });
      knock.add(p.near, q.knock!, { x: q.x, y: q.y, z: q.z, rot: q.rot, s: 1 }, parts);
    });
    if (!tapes.length) return;
    tapeMat ??= retroMaterial({ side: THREE.DoubleSide, flutter: true });
    // Tape of one height at a time: the ground under it is asked by place alone.
    const byLevel = new Map<number, TapeRun[]>();
    for (const t of tapes) {
      const k = Math.round(t.a[1] / 3);
      byLevel.set(k, [...(byLevel.get(k) ?? []), t]);
    }
    for (const mine of byLevel.values()) {
      const ground = (x: number, z: number): number => {
        let [best, y] = [Infinity, mine[0].a[1]];
        for (const t of mine) {
          const [dx, dz] = [t.b[0] - t.a[0], t.b[2] - t.a[2]];
          const u = Math.max(0, Math.min(1, ((x - t.a[0]) * dx + (z - t.a[2]) * dz) / (dx * dx + dz * dz || 1)));
          const d = Math.hypot(x - t.a[0] - dx * u, z - t.a[2] - dz * u);
          if (d < best) [best, y] = [d, t.a[1] + (t.b[1] - t.a[1]) * u];
        }
        return y;
      };
      if (knock) knock.tapeMesh(p.near, mine.map((t) => [t.a[0], t.a[2], t.b[0], t.b[2]]), ground, tapeMat);
    }
  }

  private machines(p: Patch, list: SiteWorks['machines']): void {
    const sk = new Skin();
    const puffs: Puff[] = [];
    const mats = siteMaterials(this.env);
    for (const m of list) {
      const d = drawMachine(sk, m, this.lightAt(m.x, m.y + 0.5, m.z), !this.env.low, m.kind === 'crane' ? floorAt(this.works, m.x, m.y, m.z) : m.y);
      puffs.push(...d.puffs);
      for (const q of d.movers) {
        const g = q.sk.geometry();
        if (!g) continue;
        const o = new THREE.Mesh(g, mats.skin);
        o.renderOrder = 1;
        p.near.add(o);
        p.movers.push({ o, m: q });
        p.triangles += q.sk.triangles;
      }
    }
    this.skins(p.far, sk, new Skin());
    for (const q of puffMeshes(puffs)) p.near.add(q);
    p.triangles += sk.triangles;
  }
}

/** One hidden triangle of every material a works is drawn with, for making their shaders ahead (memory.ts `warmShaders`). */
export function worksSample(env: SiteEnv): THREE.Group {
  const out = new THREE.Group();
  out.visible = false;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(9, 3));
  g.userData.keep = true;
  tapeMat ??= retroMaterial({ side: THREE.DoubleSide, flutter: true });
  const m = siteMaterials(env);
  for (const q of [m.skin, m.decal, ...groundMaterials(env), ...groundMaterials(env, true), tapeMat, ...beamMaterials()]) out.add(new THREE.Mesh(g, q));
  const p = { p: [0, 0, 0] as V, v: [0, 1, 0] as V, n: 1, r: 0, every: 1, on: 1, phase: 0, lit: 0 };
  out.add(...puffMeshes([{ ...p, kind: 'sparks' }, { ...p, kind: 'steam' }]));
  return out;
}
