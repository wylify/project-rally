// Under the roofs of the industrial lands: where rain and snow do not fall,
// and how much darker the car is in there than outdoors.

import type * as THREE from 'three';
import type { DryBox, Precip } from './precip';
import { mudUniforms } from './retro';
import { envOf } from './siteKit';
import type { SiteEnv } from './siteKit';
import type { SiteScene } from './siteScene';
import type { V } from './siteSkin';
import { toLocal } from './sites';
import type { Stage } from './stage';
import { HALL_ROOF, HALL_WALL } from './yards';

/** Light on the car in the plain halls over the road (industryHall.ts), against outdoors. */
const PLAIN_HALL = 0.6;

export class HallCover {
  private readonly boxes: DryBox[] = [];
  private readonly env: SiteEnv;

  constructor(private readonly stage: Stage, private readonly scene: SiteScene | null) {
    this.env = envOf(stage.biome);
    for (const s of stage.sites)
      for (const b of s.buildings) if (b.lane || b.look !== 'ruin') this.boxes.push({ x: b.x, z: b.z, rot: b.rot, hw: b.w / 2 - 0.1, hd: b.d / 2 - 0.1, top: b.y + b.h });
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

  /** Fits the light on the car to where it is, over a few tenths of a second. */
  light(car: { x: number; y: number; z: number }, dt: number): void {
    let to: V = [1, 1, 1];
    const hall = this.scene?.halls.find(({ b }) => {
      if (!b.lane) return false;
      const q = toLocal(b, car.x, car.z);
      return Math.abs(q.x) < b.w / 2 && Math.abs(q.z) < b.d / 2;
    });
    if (hall) {
      const p: V = [car.x, car.y + 0.8, car.z];
      const [a, b, c] = [hall.lightAt(p, [0, 1, 0]), hall.lightAt(p, [1, 0, 0]), hall.lightAt(p, [-1, 0, 0])];
      const e = this.env;
      const k = [0, 1, 2].map((q) => (a[q] * 0.5 + (b[q] + c[q]) * 0.25) / (e.ambient[q] + e.sun[q] * 0.55));
      // Mostly how bright it is, a little of the colour: the car keeps its paint.
      const mean = (k[0] + k[1] + k[2]) / 3;
      const least = e.night ? 0.95 : 0.45;
      to = k.map((q) => Math.min(1.5, Math.max(least, mean + (q - mean) * 0.3))) as V;
    } else if (this.stage.yards?.halls.length) {
      const i = this.stage.nearestIndex(car.x, car.z);
      if (this.stage.yards.halls.some((h) => i >= h.a && i <= h.b)) to = [PLAIN_HALL, PLAIN_HALL, PLAIN_HALL];
    }
    const u = mudUniforms.uIndoor.value;
    const k = 1 - Math.exp(-dt * 7);
    u.set(u.x + (to[0] - u.x) * k, u.y + (to[1] - u.y) * k, u.z + (to[2] - u.z) * k);
  }

  dispose(): void {
    mudUniforms.uIndoor.value.set(1, 1, 1);
  }
}
