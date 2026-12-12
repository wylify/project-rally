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
import { SetPieces } from './setpieces';
import type { Built, SetRoad, StretchCtx } from './setpieces';
import { surfaceAtlas } from './atlas';
import { retroMaterial } from './retro';
import { buildTown } from './townKitMesh';
import type { Kit, TownHooks } from './townKitMesh';
import { canyon, coneMesh, hall, padCones, platform, quay, railCrossing, spillMesh } from './industryMesh';
import { flicker, glowMaterial, newFx, shaftMaterial } from './industryParts';
import type { Fx, Solid } from './industryParts';
import { drawInto, industryHooks } from './industryTown';
import { districtLandmarks } from './industryDistricts';
import type { CellOwners } from './industryHarbour';
import { smokeFor, tickSmoke, skyline } from './industrySky';
import type { Smoke } from './industrySky';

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
  smoke?: Smoke;
  /** Cranes' turning parts (WP5). */
  turning?: Turning[];
  /** Sample range the stretch covers. */
  a: number;
  e: number;
}

export class Industry extends SetPieces<IndustryBuilt> {
  private time = 0;
  /** Which stretch dresses each 120 m cell of the quay. */
  private readonly cells: CellOwners = new Map();
  /** Stretches whose landmark colliders are already laid (a rebuilt stretch must not add them twice). */
  private readonly solidDone = new Set<number>();

  constructor(road: SetRoad, b: Biome, seed: number) {
    super(road, b, seed, 'industrial', SALT);
    this.start();
  }

  /** The style: pieces of the town kit this family replaces (townKitMesh.ts, TownHooks). */
  protected readonly hooks: Partial<TownHooks> = industryHooks();

  protected build(ctx: StretchCtx): IndustryBuilt | null {
    const fx: Fx = newFx();
    const road = this.road;
    const yards = road.yards;
    let seed = 0;
    const fresh = !this.solidDone.has(ctx.k);
    this.solidDone.add(ctx.k);
    const addObs = (road as unknown as { addObstacle?: (o: unknown) => void }).addObstacle;
    const solid: Solid = (x, z, r, h) => {
      if (!fresh || typeof addObs !== 'function') return;
      addObs.call(road, { x, z, r, kind: 'wall', scale: 1, y1: road.heightAt(x, z) + h, owner: -1e9 });
    };
    drawInto(fx);
    let built: Built | null;
    try {
      built = buildTown(ctx, road, this.hooks, (k: Kit) => {
        seed = ctx.k;
        if (yards) {
          for (const h of yards.halls) if (h.b >= ctx.a && h.a <= ctx.e) hall(k, fx, h, ctx.a, ctx.e);
          for (const rc of yards.rails) if (rc.i >= ctx.a && rc.i < ctx.e) railCrossing(k, rc, ctx.a, ctx.e);
          for (const y of yards.raised) if (y.b >= ctx.a && y.a <= ctx.e) platform(k, y, ctx.a, ctx.e);
          for (const c of yards.canyons) if (c.b >= ctx.a && c.a <= ctx.e) canyon(k, c, ctx.a, ctx.e, (x, z) => road.heightAt(x, z));
          for (const q of yards.quays) if (q.b >= ctx.a && q.a <= ctx.e) quay(k, q, ctx.a, ctx.e, (x, z) => road.heightAt(x, z));
        }
        districtLandmarks(k, fx, ctx, road, (i) => this.district(i), (i) => this.density(i), this.cells, solid);
        skyline(k, fx, ctx, road, (i) => this.density(i));
      });
    } finally {
      drawInto(null);
    }
    void seed;
    if (!built) return null;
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
    add(fx.shafts.geometry(), shaftMaterial());
    if (yards) coneMesh(g, padCones(yards.pads, ctx.a, ctx.e, (x, z) => road.heightAt(x, z)));
    if (yards) spillMesh(g, yards.spills, ctx.a, ctx.e, (x, z) => road.heightAt(x, z));
    s.smoke = smokeFor(g, fx.smoke, ctx.biome) ?? undefined;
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
    if (s.smoke && index >= s.a - 700 && index <= s.e + 700) tickSmoke(s.smoke, this.time, dt, camera);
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
