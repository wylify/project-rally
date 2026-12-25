// What a road with works on it needs, whether it is a whole stage (stage.ts) or
// an endless road that grows while one drives (endlessWorks.ts): the rock face
// behind a works, the camera's room beside its way, all that is solid on it,
// and what a wheel meets there.

import type { Obstacle, SurfaceSample } from './stage';
import { FORD_WATER } from './features';
import { clamp, lerp, smoothstep } from './noise';
import { beltColliders } from './sitePitMesh';
import { postColliders, siteColliders } from './siteSolids';
import { OPEN } from './sites';
import type { SitePlan } from './sites';
import type { FloorSurfaces } from './worksFloors';
import type { Cliff } from './worksGround';
import { spansOf, spansSteps } from './worksSpans';
import { sitePlan, siteSolids } from './siteKitPlan';

/** Room beside the way through a works that the camera cares about (m), and over how far it narrows and widens. */
const SITE_ROOM = 13;
const ROOM_EASE = 7;

/** A rock face behind works `s`, or null where nothing is free for one. `near`: rock behind most works, and close. `taken`: is some
 *  road or other works where `own` is true? `inland`: metres from the sea. */
export function cliffFor(s: SitePlan, r: () => number, near: boolean, taken: (own: (x: number, z: number) => boolean) => boolean, inland: ((x: number, z: number) => number) | null): Cliff | null {
  const c = s.claim;
  let best: Cliff | null = null;
  let most = 0;
  for (let t = 0; t < 12; t++) {
    const a = r() * Math.PI * 2;
    const [ux, uz, h, half, gap] = [Math.sin(a), Math.cos(a), 15 + r() * 17, 85 + r() * 80, near ? 6 + r() * 9 : 12 + r() * 14];
    // How far the works reaches that way, in lanes across it.
    const D = 10;
    const n = Math.ceil(half / D);
    const reach = Array.from({ length: 2 * n + 1 }, (_, q) => {
      let d = -Infinity;
      for (const e of s.rects) {
        const [dx, dz] = [e.x - c.x, e.z - c.z];
        const [co, si] = [Math.cos(e.rot), Math.sin(e.rot)];
        const wide = Math.abs(co * uz + si * ux) * e.hw + Math.abs(si * uz - co * ux) * e.hd;
        if (Math.abs(dx * uz - dz * ux - (q - n) * D) > wide + 14) continue;
        d = Math.max(d, dx * ux + dz * uz + Math.abs(co * ux - si * uz) * e.hw + Math.abs(si * ux + co * uz) * e.hd);
      }
      return d;
    });
    const solid = reach.filter((d) => d > -Infinity);
    if (solid.length < n) continue;
    const mean = solid.reduce((p, v) => p + v, 0) / solid.length;
    const line = reach.map((d) => Math.max(d, mean - 25));
    // (Evened out, never nearer than the works.)
    const even = line.map((_, q) => Math.max(...line.slice(Math.max(0, q - 2), q + 3)));
    const foot = (across: number) => {
      const f = clamp(across / D + n, 0, 2 * n - 0.01);
      const q = Math.floor(f);
      return lerp(even[q], even[q + 1], smoothstep(0, 1, f - q)) + gap + Math.sin(across / 19 + a) * 5;
    };
    const own = (x: number, z: number) => {
      const [dx, dz] = [x - c.x, z - c.z];
      const across = dx * uz - dz * ux;
      return Math.abs(across) < half + 12 && dx * ux + dz * uz > foot(across) - 14 && dx * ux + dz * uz < foot(across) + 200;
    };
    if (taken(own) || (inland && inland(c.x + ux * (mean + 90), c.z + uz * (mean + 90)) < 90)) continue;
    // (Uphill rather than down; and high.)
    const up = s.relief ? s.relief.at(c.x + ux * mean, c.z + uz * mean) : 0;
    const score = h + up * 2 + solid.length;
    if (!best || score > most) [best, most] = [{ ux, uz, h, half, foot }, score];
  }
  return best;
}

/** The camera's room beside the way through `s`, by sample from its first: `side` narrows and widens gently, by the narrowest spot near by. */
export function easeRoom(side: ArrayLike<number>): number[] {
  const n = side.length;
  const own = Array.from({ length: n }, (_, i) => Math.min(side[i], SITE_ROOM));
  const least = own.map((_, i) => Math.min(...own.slice(Math.max(0, i - ROOM_EASE), i + ROOM_EASE + 1)));
  return own.map((_, i) => {
    if (side[i] >= OPEN) return side[i];
    let [sum, k] = [0, 0];
    for (let d = -ROOM_EASE; d <= ROOM_EASE; d++) {
      const w = ROOM_EASE + 1 - Math.abs(d);
      sum += (least[i + d] ?? least[i]) * w;
      k += w;
    }
    return sum / k;
  });
}

/** All that stands on `s` (settled) and stops a car. */
export function siteObstacles(s: SitePlan, ground: (x: number, z: number) => number): Obstacle[] {
  return [...siteColliders(s.lifted!), ...(s.pit ? beltColliders(s, ground) : []), ...postColliders(spansOf(s.works, s.buildings, ground).posts)];
}

/** The same bit by bit, for a road that is being driven: what it is worked out from is remembered. */
export function* siteObstacleSteps(s: SitePlan, ground: (x: number, z: number) => number): Generator<void, Obstacle[], void> {
  yield* spansSteps(s.works, s.buildings, ground);
  for (const b of s.lifted!.buildings) {
    sitePlan(b);
    yield;
    siteSolids(b);
    yield;
  }
  return siteObstacles(s, ground);
}

/** The floor of a works under (x, z) for one at height `level`, and which works (its `floors.hit` tells the rest); null outside them. */
export function floorUnder(sites: readonly SitePlan[], x: number, z: number, level: number): SitePlan | null {
  for (const s of sites) {
    if (!s.floors || Math.abs(x - s.claim.x) + Math.abs(z - s.claim.z) > (s.claim.hw + s.claim.hd) * 1.5 + 4) continue;
    if (!Number.isNaN(s.floors.at(x, z, level))) return s;
  }
  return null;
}

/** The quarry whose pit (dug or thrown up) lies at (x, z), if any. */
export function pitUnder(sites: readonly SitePlan[], x: number, z: number, least = 0.4): SitePlan | null {
  for (const s of sites) if (s.field?.has(x, z) && s.field.dugAt(x, z) > least) return s;
  return null;
}

/** What the floor found by `floorUnder` is made of. */
export function floorSurface(s: SitePlan, kinds: FloorSurfaces, x: number, z: number, dist: number): SurfaceSample {
  const { kind, inside, area } = s.floors!.hit;
  let film: 'oil' | 'water' | 'dust' | null = null;
  if (area >= 0) for (const f of s.works.areas[area].films) if ((f.x - x) ** 2 + (f.z - z) ** 2 < f.r * f.r) film = f.kind;
  return { surface: kinds.of(kind, inside >= 0, film), onRoad: true, dist };
}

/** The ground of a quarry at (x, z), `y` high and `dist` from its way, which is `half` wide either side. */
export function pitSurface(p: SitePlan, kinds: FloorSurfaces, x: number, z: number, y: number, dist: number, half: number): SurfaceSample {
  for (const q of p.pit!.ponds) if (y - p.y < q.y - 0.06 && Math.hypot(q.x - x, q.z - z) < q.r * 1.3) return { surface: FORD_WATER, onRoad: false, dist, depth: q.y - (y - p.y) };
  // (The way is rolled hard, the benches beside it are loose.)
  return { surface: kinds.of(dist < half + 0.6 ? 'gravel' : 'dirt', false, null), onRoad: true, dist };
}

/** 0-1: how far a spot is from all of `pts` but at most 120 m: there a quarry or a harbor may shape the land beyond its own. */
export function awayFromAll(pts: Iterable<readonly [number, number]>): (x: number, z: number) => number {
  const [C, R] = [10, 120];
  const near = new Map<number, number>();
  for (const [x, z] of pts) {
    const [cx, cz] = [Math.round(x / C), Math.round(z / C)];
    for (let a = -R / C; a <= R / C; a++)
      for (let b = -R / C; b <= R / C; b++) {
        const d = Math.hypot((cx + a) * C - x, (cz + b) * C - z);
        const k = (cx + a) * 65536 + cz + b;
        if (d < (near.get(k) ?? R)) near.set(k, d);
      }
  }
  return (x, z) => {
    const [fx, fz] = [x / C, z / C];
    const [i, j] = [Math.floor(fx), Math.floor(fz)];
    const at = (a: number, b: number) => near.get((i + a) * 65536 + j + b) ?? R;
    const d = lerp(lerp(at(0, 0), at(1, 0), fx - i), lerp(at(0, 1), at(1, 1), fx - i), fz - j);
    return smoothstep(24, R - 6, d);
  };
}

/** The cells of a quarry that lie below the water at height `water`: [x0, x1, z], one CELL deep, by rows. The water is not drawn over them. */
export function dryPitRows(s: SitePlan, water: number, ground: (x: number, z: number) => number, CELL = 2.5): [number, number, number][] {
  const out: [number, number, number][] = [];
  const f = s.field;
  if (!f) return out;
  const low = (i: number, j: number) => ground(f.x0 + i * CELL, f.z0 + j * CELL) < water + 0.1;
  const dug = (i: number, j: number) => f.dug[j * f.nx + i] > 0.05;
  const any = (t: typeof low, i: number, j: number) => t(i, j) || t(i + 1, j) || t(i, j + 1) || t(i + 1, j + 1);
  for (let j = 0; j + 1 < f.nz; j++) {
    let from = -1;
    for (let i = 0; i < f.nx; i++) {
      const open = i + 1 < f.nx && any(dug, i, j) && any(low, i, j);
      if (open && from < 0) from = i;
      if (!open && from >= 0) {
        out.push([f.x0 + from * CELL, f.x0 + i * CELL, f.z0 + j * CELL]);
        from = -1;
      }
    }
  }
  return out;
}
