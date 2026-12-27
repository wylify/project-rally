// Under the roofs of the industrial lands: where rain and snow do not fall,
// and what light there is on the car in there (carLook.ts).

import type * as THREE from 'three';
import type { DryBox, Precip } from './precip';
import type { PassLamp } from './passLights';
import type { SitePlan } from './sites';
import { lightProbe } from './siteKit';
import type { SiteScene } from './siteScene';
import type { V } from './siteSkin';
import type { Stage } from './stage';
import { outOf, roadShafts } from './sunShafts';
import type { Shaft } from './sunShafts';
import { ROOFED } from './worksInlandShapes';
import { spansOf } from './worksSpans';
import { HALL_ROOF, HALL_WALL } from './yards';

/** The road, as this needs it. */
export type CoveredRoad = Pick<Stage, 'biome' | 'xs' | 'zs' | 'ys' | 'dxs' | 'dzs' | 'hw' | 'nearestIndex'> & { sites?: SitePlan[]; yards?: Stage['yards'] };

export class HallCover {
  private readonly boxes: DryBox[] = [];
  private readonly own = new Map<SitePlan, DryBox[]>();

  constructor(private readonly stage: CoveredRoad, private readonly scene: Pick<SiteScene, 'lightAt' | 'shaftsNear'> | null) {
    for (const s of stage.sites ?? []) this.add(s);
    this.halls();
  }

  /** The works there are now: new ones are added, those that are gone taken away. */
  keep(sites: readonly SitePlan[]): void {
    for (const s of sites) if (!this.own.has(s)) this.add(s);
    for (const [s, boxes] of this.own) if (!sites.includes(s)) {
      this.own.delete(s);
      for (const b of boxes) this.boxes.splice(this.boxes.indexOf(b), 1);
    }
  }

  private add(s: SitePlan): void {
    const from = this.boxes.length;
    {
      for (const b of s.buildings) if (b.lane || b.look !== 'ruin') this.boxes.push({ x: b.x, z: b.z, rot: b.rot, hw: b.w / 2 - 0.1, hd: b.d / 2 - 0.1, top: b.y + b.h });
      for (const g of s.goods ?? []) if (ROOFED.has(g.k) || g.k === 'shiptower') this.boxes.push({ x: g.x, z: g.z, rot: g.rot, hw: g.w / 2, hd: g.d / 2, top: g.y + g.h });
      // Passages under ground.
      for (const t of spansOf(s.works, s.buildings).tunnels) this.boxes.push({ x: t.x, z: t.z, rot: t.rot, hw: t.hw, hd: t.hl, top: t.y1 + 0.2 });
    }
    this.own.set(s, this.boxes.slice(from));
  }

  private halls(): void {
    const { stage } = this;
    // The halls of the road follow it: a box to every 16 m, over a metre into the next.
    for (const h of stage.yards?.halls ?? [])
      for (let i = h.a; i < h.b; i += 16) {
        const e = Math.min(h.b, i + 16);
        const m = (i + e) >> 1;
        this.boxes.push({ x: stage.xs[m], z: stage.zs[m], rot: Math.atan2(stage.dxs[m], stage.dzs[m]), hw: stage.hw[m] + HALL_WALL, hd: (e - i) / 2 + (i > h.a && e < h.b ? 0.8 : 0), top: stage.ys[m] + HALL_ROOF + 4 });
      }
  }

  /** Keeps the weather out of the halls near the camera; true if the camera is in one of them. */
  dry(p: Precip, cam: THREE.Vector3): boolean {
    return p.setDry(this.boxes, cam.x, cam.y, cam.z);
  }

  /** The light at a spot under a roof or under ground, or null in the open. */
  indoors(x: number, y: number, z: number): Indoors | null {
    const lit = this.scene?.lightAt(x, y, z);
    if (!lit) return null;
    const p: V = [x, y, z];
    const heard: NonNullable<(typeof lightProbe)['out']> = [];
    // The first is asked along the world's x: how the building is turned shows in the normal it passes on.
    lightProbe.out = heard;
    const left = lit(p, [1, 0, 0]);
    lightProbe.out = null;
    const lamps: PassLamp[] = [];
    for (const { q, n, A, near } of heard)
      for (const o of near) {
        const [dx, dy, dz] = [A[o] - q[0], A[o + 1] - q[1], A[o + 2] - q[2]];
        // (Shining away from the spot, it is not seen from there.)
        if ((A[o + 3] || A[o + 4] || A[o + 5]) && dx * A[o + 3] + dy * A[o + 4] + dz * A[o + 5] > 0) continue;
        lamps.push({ x: x + dx * n[0] + dz * n[2], y: y + dy, z: z - dx * n[2] + dz * n[0], c: [A[o + 6], A[o + 7], A[o + 8]], soft: A[o + 9] });
      }
    return { box: [left, lit(p, [-1, 0, 0]), lit(p, [0, 1, 0]), lit(p, [0, -1, 0]), lit(p, [0, 0, 1]), lit(p, [0, 0, -1])], lamps };
  }

  /** The sun's shafts near a spot on `road`, the nearest first. */
  shafts(road: object, x: number, y: number, z: number, most: number): Shaft[] {
    const all = this.found;
    all.length = 0;
    this.scene?.shaftsNear(x, z, all);
    all.push(...roadShafts(road));
    const near = all.map((s) => ({ s, d: outOf(s, x, y, z) })).filter((q) => q.d < 5);
    return near.sort((a, b) => a.d - b.d).slice(0, most).map((q) => q.s);
  }
  private readonly found: Shaft[] = [];

  /** In one of the plain halls over the road (industryHall.ts), which have no light worked out? */
  plainHall(x: number, z: number): boolean {
    if (!this.stage.yards?.halls.length) return false;
    const i = this.stage.nearestIndex(x, z);
    return this.stage.yards.halls.some((h) => i >= h.a && i <= h.b);
  }

  /** Under a roof that keeps the rain off (x, z)? */
  roofed(x: number, y: number, z: number): boolean {
    for (const b of this.boxes) {
      const [dx, dz] = [x - b.x, z - b.z];
      if (Math.abs(dx) + Math.abs(dz) > (b.hw + b.hd) * 1.5 || y > b.top) continue;
      const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
      if (Math.abs(dx * c - dz * s) < b.hw && Math.abs(dx * s + dz * c) < b.hd) return true;
    }
    return false;
  }
}

/** Light indoors: on a face looking left, right, up, down, ahead and back in the world, and the lamps and openings near by. */
export interface Indoors {
  box: V[];
  lamps: PassLamp[];
}
