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
  /** One to every deck, from the lowest up: none is lit by the lamps of another. */
  private readonly light: ((p: V, n: V) => V)[] = [];

  /** (No sun falls in through a roof.) */
  readonly shafts: readonly never[] = [];

  constructor(readonly b: SiteBuilding, env: SiteEnv) {
    // (The highest of several lies in the open.)
    const decks = b.type === 'ferry' && b.floors!.length > 1 ? b.floors!.slice(0, -1) : null;
    if (decks) decks.forEach((f, i) => this.light.push(this.deck(b, env, f.y, b.floors![i + 1].y - 0.5, i === 0, b.w / 2 - 7)));
    else this.light.push(this.deck(b, env, b.floors?.[0].y ?? 0, b.h - 0.5, true, b.w * 0.25));
  }

  /** The light on a deck at `y0` under lamps at height `top`, `u` m off the middle. */
  private deck(b: SiteBuilding, env: SiteEnv, y0: number, top: number, open: boolean, u: number): (p: V, n: V) => V {
    const L: Lamp[] = [];
    const sky = skyIn(env);
    // Daylight by both ends, where it is open from side to side.
    if (open) for (const s of [-1, 1]) {
      const area = Math.min(b.w - 1.2, 12) * (top - y0 - 0.5) * 0.5;
      L.push({ p: [0, y0 + 3, (s * b.d) / 2], d: [0, 0, -s], c: [sky[0] * area, sky[1] * area, sky[2] * area], r2: area + 3 });
    }
    if (b.type === 'ferry') {
      const n = Math.max(1, Math.round(b.d / LAMPS));
      const k = (env.night ? 0.95 : env.dull ? 0.6 : 0.55) * (b.floors!.length > 1 ? 1.3 : 1);
      for (let i = 0; i < n; i++) for (const s of [-1, 1]) L.push({ p: [s * u, top, ((i + 0.5) / n - 0.5) * b.d], d: [0, -1, 0], c: [40 * k, 38 * k, 31 * k], r2: 7 });
    }
    // Open hatches and holes cut into her sides: daylight, from above or from outside, a lamp to every ten metres.
    for (const h of b.holes ?? []) {
      const beside = Math.abs(h.x) > b.w / 2 - 1.5;
      if (beside ? Math.abs(h.y - y0) > 1 : h.y < y0 + 1 || h.y > top + 2) continue;
      const n = Math.max(1, Math.round(h.d / 10));
      const area = beside ? (h.d / n) * 3 * 0.5 : ((h.w * h.d) / n) * 0.62;
      for (let i = 0; i < n; i++) L.push({ p: [h.x, beside ? y0 + 2.6 : top + 0.4, h.z + ((i + 0.5) / n - 0.5) * h.d], d: beside ? [-Math.sign(h.x), 0, 0] : [0, -1, 0], c: [sky[0] * area, sky[1] * area, sky[2] * area], r2: area * 0.5 + 3 });
    }
    return lightOf(env, L, b.type === 'ferry' ? 1 : 1.25);
  }

  lightAt(p: V, n: V): V {
    const { b } = this;
    const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
    const [dx, dz] = [p[0] - b.x, p[2] - b.z];
    const y = p[1] - b.y;
    let k = 0;
    while (k + 1 < this.light.length && y > b.floors![k + 1].y - 0.3) k++;
    return this.light[k]([dx * c - dz * s, p[1] - b.y, dx * s + dz * c], [n[0] * c - n[2] * s, n[1], n[0] * s + n[2] * c]);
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
