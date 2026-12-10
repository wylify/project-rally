// Trail rocks the Baja Bug climbs over (WP7 phys6).
//
// A trail rock low enough for the bug's big wheels (0.51 m radius) and high
// ground clearance (about 0.5 m under the belly) is not a wall: its wheels
// ride up it, the body tilts, and the car loses a lot of speed (vehicle.ts,
// `Obstacle.climb`). Hit fast, the suspension takes a knock; a rock taller
// than the belly clearance scrapes or beaches the underbody. Bigger boulders
// stay solid.
//
// The dome the car feels follows the drawn rock (rockGeometry in stageMesh.ts:
// a squashed icosahedron of radius 1.3, flattened to 0.65, raised 0.35, set
// 0.3 into the ground, then scaled): its top is about 1.2 x scale - 0.3 above
// the ground and its sides reach about 1.3 x scale out. The physics dome is a
// parabola a little wider than that (1.4 x scale), so it matches the rock's
// shoulders without the near-vertical skirt the mesh has where it meets the
// ground.

import type { Obstacle } from '../stage';

/** Tallest rock (m above the ground) the bug climbs; taller ones are solid. */
export const CLIMB_TOP = 0.8;

/** Height (m) of a trail rock's top above the ground, from its scale. */
export const rockTop = (scale: number): number => 1.2 * scale - 0.3;

/** Marks a trail rock low enough to climb (Obstacle.climb). Others are left as they are. */
export function markClimbable(o: Obstacle): void {
  if (o.kind !== 'rock' || o.h !== undefined || o.y1 !== undefined) return;
  const top = rockTop(o.scale);
  if (top > 0.05 && top <= CLIMB_TOP) o.climb = { top, reach: 1.4 * o.scale };
}
