// Is the ground beside the road fit to put something (or someone) on? Used by
// the era-2 landscapes only: spectators, signs, mirrors and the other small
// things keep off steep slopes, cliffs and the ground below a drop.

export interface GroundRoad {
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
  ys: ArrayLike<number>;
  heightAt(x: number, z: number): number;
}

export interface GroundRule {
  /** Steepest ground around the spot (rise over run). */
  slope: number;
  /** How far under the road it may stand (m). */
  below: number;
  /** How far over the road it may stand (m). */
  above: number;
  /** How far round the spot the ground is looked at (m). */
  reach?: number;
}

/** People: flat or gentle, at road level or a bank above it. */
export const CROWD_GROUND: GroundRule = { slope: 0.5, below: 0.6, above: 4, reach: 1.2 };
/** Spectators further below the road than this (m) see nothing of it: there are none. */
export const LOST_BELOW = 8;
/** Signs, shrines, shelters and the like. */
export const THING_GROUND: GroundRule = { slope: 0.35, below: 1, above: 2 };

/** Is the ground at (x, z), beside road sample i, fit by `rule`? */
export function evenGround(road: GroundRoad, x: number, z: number, i: number, rule: GroundRule): boolean {
  const h = road.heightAt(x, z);
  const y = road.ys[i];
  if (h < y - rule.below || h > y + rule.above) return false;
  const r = rule.reach ?? 1;
  const max = rule.slope * r;
  for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) if (Math.abs(road.heightAt(x + dx, z + dz) - h) > max) return false;
  // No drop or ditch between the road and the spot.
  const floor = Math.min(y, h) - 0.7;
  for (const t of [0.35, 0.55, 0.75]) if (road.heightAt(road.xs[i] + (x - road.xs[i]) * t, road.zs[i] + (z - road.zs[i]) * t) < floor) return false;
  return true;
}

/** The tape in front of a crowd may run a little rougher than where they stand. */
export const TAPE_GROUND: GroundRule = { slope: 0.7, below: 1.2, above: 4.5, reach: 1 };
/** Chevrons and start boards: at the road's own edge, not hung over a drop. */
export const SIGN_GROUND: GroundRule = { slope: 0.6, below: 1, above: 2.5, reach: 0.8 };

/**
 * Where a group of `count`-ish spectators at sample i can stand: the asked side
 * and the usual 5.5 m back from the edge, else closer, else across the road.
 * Null where neither verge has room on fit ground.
 */
export function crowdStand(road: GroundRoad, i: number, side: number, hw: number, span: number): { side: number; off: number } | null {
  const n = road.xs.length;
  let best: { side: number; off: number } | null = null;
  let most = 0.25;
  for (const [s, off] of [[side, 5.5], [side, 3.2], [-side, 5.5], [-side, 3.2]]) {
    let good = 0;
    let all = 0;
    for (let k = -span; k <= span; k += 4) {
      const j = Math.max(1, Math.min(n - 2, Math.round(i + k)));
      const dx = road.xs[j + 1] - road.xs[j - 1];
      const dz = road.zs[j + 1] - road.zs[j - 1];
      const l = Math.hypot(dx, dz) || 1;
      for (const back of [1.6, 3.8]) {
        const o = hw + off + back;
        all++;
        if (evenGround(road, road.xs[j] - (dz / l) * s * o, road.zs[j] + (dx / l) * s * o, j, CROWD_GROUND)) good++;
      }
    }
    const share = all ? good / all : 0;
    if (share >= 0.5) return { side: s, off };
    if (share > most) {
      most = share;
      best = { side: s, off };
    }
  }
  return best;
}

/** Is (x, z) within `margin` of a rectangular obstacle (a building or a parked car)? */
export function inObstacleBox(o: { box?: { cx: number; cz: number; ux: number; uz: number; hw: number; hd: number } }, x: number, z: number, margin: number): boolean {
  const b = o.box;
  if (!b) return false;
  const dx = x - b.cx;
  const dz = z - b.cz;
  return Math.abs(dx * b.ux + dz * b.uz) < b.hw + margin && Math.abs(dx * -b.uz + dz * b.ux) < b.hd + margin;
}
