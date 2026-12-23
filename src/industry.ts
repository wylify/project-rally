// Set pieces of the industrial lands (Rust Yards, Docklands): the hall shells
// the road drives through, rails and crossing signs, loading platforms,
// drift-pad cones, brick terraces and sheds, the works' districts, quays and
// ships, a skyline of chimneys and cranes, sodium lamps at night, smoke and
// steam. WP3. The plots come from fabric.ts (WP0b) through the town kit
// (WP3a); this module is the family's style on top of it.
// See docs/biome-handover/wp3-industry.md.

import * as THREE from 'three';
import { knock } from './knock';
import type { Biome } from './biomes';
import type { RoadKind } from './features';
import { SetPieces } from './setpieces';
import type { Built, SetRoad, StretchCtx } from './setpieces';
import { surfaceAtlas } from './atlas';
import { retroMaterial } from './retro';
import { addSkins } from './siteKit';
import { beamMeshes } from './siteBeams';
import { kitPen } from './industryKit';
import { roadHall } from './industryHall';
import type { HallLight } from './industryHall';
import { readySurfaces, townSteps } from './townKitMesh';
import type { Kit, TownHooks } from './townKitMesh';
import type { FeatRoad } from './industryMesh';
import { canyon, coneMesh, padCones, platform, quay, railCrossing, spillMesh } from './industryMesh';
import { flicker, glowMaterial, newFx } from './industryParts';
import type { Fx, Solid } from './industryParts';
import { Skin } from './siteSkin';
import { drawInto, industryHooks } from './industryTown';
import { districtLandmarks } from './industryDistricts';
import type { CellOwners } from './industryHarbour';
import { roadClear, skyline, smokeFor } from './industrySky';
import type { Landmark } from './industrySky';

/** Salt of this module's stretch seeds. Never change it once shipped. */
const SALT = 0x1d0f4e7a;

interface Turning {
  mesh: THREE.Mesh;
  rot: number;
  amp: number;
  rate: number;
  phase: number;
  x: number;
  z: number;
}

let swingMat: THREE.Material | null = null;

interface IndustryBuilt extends Built {
  /** Cranes' turning parts (WP5). */
  turning?: Turning[];
  /** Sample range the stretch covers. */
  a: number;
  e: number;
  /** Endless roads: the skyline's things, each hidden should the road come to it later. */
  sky?: { at: Landmark; group: THREE.Object3D }[];
  /** Up to which sample of the road they are checked. */
  seen?: number;
  /** Shafts, patches and shade of halls: only drawn from near. */
  light?: { mesh: THREE.Mesh; x: number; z: number; r: number }[];
}

export class Industry extends SetPieces<IndustryBuilt> {
  private time = 0;
  /** Which stretch dresses each 120 m cell of the quay. */
  private readonly cells: CellOwners = new Map();
  /** Stretches whose landmark colliders are already laid (a rebuilt stretch must not add them twice). */
  private readonly solidDone = new Set<number>();

  constructor(road: SetRoad, b: Biome, seed: number) {
    super(road, b, seed, 'industrial', SALT);
    const paving = (road as { paving?: { kind: RoadKind }[] }).paving;
    if (road.fabric?.kerbs?.length) readySurfaces(road.biome, (paving ?? []).map((p) => p.kind));
    this.start();
  }

  /** The style: pieces of the town kit this family replaces (townKitMesh.ts, TownHooks). */
  protected readonly hooks: Partial<TownHooks> = industryHooks();

  /** What the skyline is made of so far. */
  private readonly stand = new Map<number, Landmark[]>();

  protected build(ctx: StretchCtx): IndustryBuilt | null {
    const it = this.steps(ctx);
    for (;;) {
      const r = it.next();
      if (r.done) return r.value;
    }
  }

  protected override *steps(ctx: StretchCtx): Generator<void, IndustryBuilt | null, void> {
    const pen = kitPen(ctx.biome);
    const halls: HallLight = { beams: [], patches: [], shade: [] };
    const fx: Fx = newFx();
    const road = this.road;
    const yards = road.yards;
    const fresh = !this.solidDone.has(ctx.k);
    this.solidDone.add(ctx.k);
    const addObs = (road as unknown as { addObstacle?: (o: unknown) => void }).addObstacle;
    const solid: Solid = (x, z, r, h) => {
      if (!fresh || typeof addObs !== 'function') return;
      addObs.call(road, { x, z, r, kind: 'wall', scale: 1, y1: road.heightAt(x, z) + h, owner: -1e9 });
    };
    // Endless roads go on being laid: what stands far off now may be in the way later.
    const open = road.fabrics !== undefined;
    const sky: { at: Landmark; group: THREE.Object3D }[] = [];
    const far = new Skin();
    const town = townSteps(ctx, road, this.hooks, function* (this: Industry, k: Kit): Generator<void, void, void> {
        if (yards) {
          for (const h of yards.halls) if (h.b >= ctx.a && h.a <= ctx.e) {
            yield* roadHall(pen, road as unknown as FeatRoad, h, ctx.a, ctx.e, halls);
            yield;
          }
          for (const rc of yards.rails) if (rc.i >= ctx.a && rc.i < ctx.e) railCrossing(k, rc, ctx.a, ctx.e);
          for (const y of yards.raised) if (y.b >= ctx.a && y.a <= ctx.e) platform(k, y, ctx.a, ctx.e);
          yield;
          for (const c of yards.canyons) if (c.b >= ctx.a && c.a <= ctx.e) canyon(k, c, ctx.a, ctx.e, (x, z) => road.heightAt(x, z));
          yield;
          for (const q of yards.quays) if (q.b >= ctx.a && q.a <= ctx.e) quay(k, q, ctx.a, ctx.e, (x, z) => road.heightAt(x, z));
          yield;
        }
        yield* districtLandmarks(k, fx, ctx, road, (i) => this.district(i), (i) => this.density(i), this.cells, solid);
        const mine: Landmark[] = [];
        // (Only stretches before this one, so that a stretch built again comes out the same.)
        const all = [...this.stand].flatMap(([n, l]) => (n < ctx.k ? l : []));
        yield* skyline(pen.env, ctx, road, (i) => this.density(i), all, open ? null : far, open, solid, (at, sk, smoke, lights) => {
          mine.push(at);
          for (const [x, y, z] of lights) k.win.at(x, y, z, 0), k.win.box(0, 0, 0, 1.4, 1.4, 1.4, 0xff2a1a);
          if (!open) return void fx.smoke.push(...smoke);
          const g = new THREE.Group();
          addSkins(g, pen.env, sk, new Skin());
          smokeFor(g, smoke);
          sky.push({ at, group: g });
        });
        this.stand.set(ctx.k, mine);
      }.bind(this));
    let built: Built | null = null;
    for (;;) {
      // (The hooks draw into this stretch only while it is being worked on.)
      drawInto(fx, pen);
      let r: IteratorResult<void, Built | null>;
      try {
        r = town.next();
      } finally {
        drawInto(null);
      }
      if (r.done) {
        built = r.value;
        break;
      }
      yield;
    }
    if (!built) return null;
    yield;
    const s = built as IndustryBuilt;
    s.a = ctx.a;
    s.e = ctx.e;
    const g = s.group;
    // Glow, light shafts, cones and smoke are meshes of their own (a few draw calls a stretch).
    const add = (geo: THREE.BufferGeometry | null, mat: THREE.Material) => {
      if (!geo) return;
      const m = new THREE.Mesh(geo, mat);
      g.add(m);
    };
    add(fx.glow.geometry(), glowMaterial());
    yield;
    addSkins(g, pen.env, pen.sk, pen.dec);
    yield;
    addSkins(g, pen.env, far, new Skin());
    yield;
    s.light = [...halls.shade, ...beamMeshes(halls.beams, halls.patches)].map((mesh) => {
      g.add(mesh);
      const c = mesh.geometry.boundingSphere!;
      return { mesh, x: c.center.x, z: c.center.z, r: c.radius };
    });
    for (const q of sky) g.add(q.group);
    if (open && sky.length) [s.sky, s.seen] = [sky, road.length];
    if (yards) coneMesh(g, padCones(yards.pads, ctx.a, ctx.e, (x, z) => road.heightAt(x, z)));
    if (yards) spillMesh(g, yards.spills, ctx.a, ctx.e, (x, z) => road.heightAt(x, z));
    smokeFor(g, fx.smoke);
    if (fx.swing.length) {
      swingMat ??= retroMaterial({ side: THREE.DoubleSide, atlas: surfaceAtlas() });
      s.turning = [];
      for (const w of fx.swing) {
        const geo = w.gb.geometry();
        if (!geo) continue;
        const mesh = new THREE.Mesh(geo, swingMat);
        mesh.position.set(w.x, w.y, w.z);
        mesh.rotation.y = w.rot;
        g.add(mesh);
        s.turning.push({ mesh, rot: w.rot, amp: w.amp, rate: (Math.PI * 2) / w.period, phase: w.phase, x: w.x, z: w.z });
      }
    }
    return s;
  }

  protected tick(s: IndustryBuilt, dt: number, index: number, camera: THREE.Vector3): void {
    if (s.sky && this.road.length > s.seen!) {
      for (const q of s.sky) if (q.group.visible) q.group.visible = roadClear(this.road, q.at.x, q.at.z, q.at.R + 60, s.seen, this.road.length);
      s.seen = this.road.length;
    }
    for (const l of s.light ?? []) l.mesh.visible = Math.hypot(l.x - camera.x, l.z - camera.z) < l.r + 150;
    if (s.turning)
      for (const w of s.turning) {
        // Cranes turn slowly on their masts, only while anyone could see them.
        if ((w.x - camera.x) ** 2 + (w.z - camera.z) ** 2 < 420 * 420) w.mesh.rotation.y = w.rot + Math.sin(this.time * w.rate + w.phase) * w.amp;
      }
  }

  update(dt: number, index: number, camera: THREE.Vector3): void {
    this.time += dt;
    flicker(this.time);
    super.update(dt, index, camera);
  }

  protected release(s: IndustryBuilt): void {
    knock.forget(s.group);
  }
}
