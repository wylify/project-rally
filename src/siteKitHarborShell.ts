// Buildings of a harbor works that are no buildings: the car deck of a ferry, a
// passage of containers. The car hits their walls and doors like any hall's; what
// one sees of them are goods (siteKitHarbor.ts). Here is only the light in them.

import * as THREE from 'three';
import { lightOf, skyIn } from './siteKit';
import type { Lamp, SiteEnv, SiteMesh } from './siteKit';
import type { V } from './siteSkin';
import type { SiteBuilding } from './siteTypes';

export const isShell = (b: SiteBuilding): boolean => b.type === 'ferry' || b.type === 'boxhall';

/** Metres between the lamps under a ferry's deckhead. */
export const LAMPS = 9;

class Shell {
  readonly group = new THREE.Group();
  readonly smoke: SiteMesh['smoke'] = [];
  readonly triangles: number[] = [0, 0, 0];
  gone = 0;
  private readonly light: (p: V, n: V) => V;

  constructor(readonly b: SiteBuilding, env: SiteEnv) {
    const L: Lamp[] = [];
    const sky = skyIn(env);
    const y0 = b.floors?.[0].y ?? 0;
    // Daylight by both ends, where it is open from side to side.
    for (const s of [-1, 1]) {
      const area = Math.min(b.w - 1.2, 12) * (b.h - y0 - 1) * 0.5;
      L.push({ p: [0, y0 + 3, (s * b.d) / 2], d: [0, 0, -s], c: [sky[0] * area, sky[1] * area, sky[2] * area], r2: area + 3 });
    }
    if (b.type === 'ferry') {
      const n = Math.max(1, Math.round(b.d / LAMPS));
      const k = env.night ? 0.95 : env.dull ? 0.6 : 0.55;
      for (let i = 0; i < n; i++) for (const s of [-1, 1]) L.push({ p: [s * b.w * 0.25, b.h - 0.5, ((i + 0.5) / n - 0.5) * b.d], d: [0, -1, 0], c: [40 * k, 38 * k, 31 * k], r2: 7 });
    }
    this.light = lightOf(env, L, b.type === 'ferry' ? 1 : 1.25);
  }

  lightAt(p: V, n: V): V {
    const { b } = this;
    const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
    const [dx, dz] = [p[0] - b.x, p[2] - b.z];
    return this.light([dx * c - dz * s, p[1] - b.y, dx * s + dz * c], [n[0] * c - n[2] * s, n[1], n[0] * s + n[2] * c]);
  }

  distance(q: { x: number; z: number }): number {
    return Math.hypot(q.x - this.b.x, q.z - this.b.z);
  }
  update(): void {}
  prepare(): boolean {
    return false;
  }
  prepareStep(): boolean {
    return false;
  }
  dispose(): void {}
}

/** In place of the kit's mesh (siteWorksMesh.ts): it asks both the same. */
export const shellMesh = (b: SiteBuilding, env: SiteEnv): SiteMesh => new Shell(b, env) as unknown as SiteMesh;
