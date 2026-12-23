// Where the pipe bridges, conveyors, walkways and gantries of the industrial towns end (package V1). The
// fabric hangs them on a point somewhere over the plot; here each end is taken to the wall it is meant for
// and into it. Where the wall is too low for a bridge that has to clear the road, it gets a housing on the
// roof (pipes turn down into it); where there is no wall at all, between tanks or at a furnace, it comes
// down to the ground. A bridge with nowhere to go, or with a leg in a side street, is not built.
// Once a fabric, before anything reads its links. No random draws.

import type { End, Fabric, FabricRoad, Link, Plot } from './fabric';
import { onStreet } from './sideStreets';
import { fabricHalf, layoutPlot, linkSupports, toLocal, toWorld } from './townKit';
import type { BuildingPart } from './townKit';
import { furnacePlot } from './industryPlots';

/** Height of each kind over the point it hangs from. */
export const LINK_TOP: Partial<Record<Link['kind'], number>> = { pipe: 1.3, conveyor: 1.35, walkway: 2.75, gantry: 1.85 };
/** How far an end reaches into its wall, and a housing on the roof stands in from it. */
const IN = 0.45;
const ROOF_IN = 1.9;

/** Height of a building's walls as they are drawn (industryTown.ts). NaN: it has none. */
export function wallTop(p: Plot, b: BuildingPart): number {
  if (p.district === 'tankfarm' || furnacePlot(p, b)) return NaN;
  if (p.district === 'gasstation' && b.w < 20) return Math.min(b.h, 4.2);
  if (p.district === 'fishmarket' && b.w >= 14) return Math.max(6, Math.min(b.h, 7.5));
  return b.h;
}

/** Where the way from (x, z) to building `b` meets its wall, `deep` m further in. */
function meet(p: Plot, b: BuildingPart, x: number, z: number, deep: number): { x: number; z: number; far: number } | null {
  const o = toLocal(p, x, z);
  const [dx, dz] = [b.lx - o.lx, b.lz - o.lz];
  const len = Math.hypot(dx, dz);
  // The last of the two pairs of walls it passes.
  const t = Math.max(dx ? 1 - b.w / 2 / Math.abs(dx) : -1, dz ? 1 - b.d / 2 / Math.abs(dz) : -1);
  if (t <= 0 || len < 1) return null;
  const u = Math.min(1, t + deep / len);
  return { ...toWorld(p.x, p.z, p.rot, o.lx + dx * u, o.lz + dz * u), far: t * len };
}

export function settleLinks(f: Fabric, road: FabricRoad): void {
  const plots = new Map(f.plots.map((p) => [p.id, p]));
  const half = fabricHalf(f, road);
  const settle = (l: Link, e: End, from: { x: number; z: number }): boolean => {
    const p = plots.get(e.plot!);
    if (!p) return false;
    const top = LINK_TOP[l.kind]!;
    let best: { b: BuildingPart; far: number; wall: number } | null = null;
    for (const b of layoutPlot(p, 'industrial').buildings) {
      const q = meet(p, b, from.x, from.z, 0);
      const wall = p.y + wallTop(p, b);
      // The nearest, but rather one that is high enough.
      if (q && (!best || q.far + (wall < e.y + top ? 12 : 0) < best.far + (best.wall < e.y + top ? 12 : 0))) best = { b, far: q.far, wall };
    }
    if (!best) return false;
    const { b, wall } = best;
    const ground = Number.isNaN(wall);
    if (!ground && e.y + top > wall - 0.2 && l.over === undefined) e.y = Math.max(p.y + 2.4, wall - 0.2 - top);
    const low = ground || e.y + top > wall - 0.15;
    const q = meet(p, b, from.x, from.z, low ? ROOF_IN : IN)!;
    [e.x, e.z] = [q.x, q.z];
    if (low) e.cap = ground ? p.y : wall - 0.6;
    return true;
  };
  f.links = f.links.filter((l) => {
    if (!(l.kind in LINK_TOP) || l.a.plot === undefined || l.b.plot === undefined) return true;
    // (Both from where they hung before, then once more along the line between the walls.)
    if (!settle(l, l.a, { x: l.b.x, z: l.b.z }) || !settle(l, l.b, { x: l.a.x, z: l.a.z })) return false;
    if (Math.hypot(l.b.x - l.a.x, l.b.z - l.a.z) < 1.6) return false;
    return !linkSupports(l, road, half).some((s) => f.streets.some((st) => st.mouth && onStreet(st, road, s.x, s.z, 0.4)));
  });
}
