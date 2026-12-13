// The hot stream of an onsen street (district `onsenstreet`, see nipponOld.ts):
// a stone-banked channel of steaming water with walks on both banks, ryokan
// beyond them. Pure data, no three.js: the fabric reads it (plots on the
// stream's side stand back behind it, nothing is laid on it), the stage
// carves the ground under it level (`streamFloors`), and the set piece
// (nipponStreetMesh.ts) draws the same points.
//
// Two layouts:
// - along: beside the road on one side (picked per district), the road's edge,
//   a walk, the channel, a far promenade, then the plots. Per road sample, so
//   it streams on endless roads too.
// - hairpin (stages only): where the road climbs one bank, turns back at a
//   hairpin and comes down the other, the stream runs between the two legs and
//   under the road at the apex, up to its source beyond.
//
// No random draws at all: the side comes from a hash of the district's start.

import type { District } from './districts';
import type { FabricRoad } from './fabric';
import type { Floor } from './townGround';

/** Cross-section beyond the road's edge (m): walk, wall, water, wall, far promenade. */
export const S_WALK = 1.6;
export const S_WALL = 0.5;
export const S_WATER = 3.0;
export const S_FAR = 3.2;
/** The channel's centre out from the road's edge. */
export const S_OFF = S_WALK + S_WALL + S_WATER / 2;
/** How much further back the plots on the stream's side stand. */
export const S_SETBACK = S_WALK + 2 * S_WALL + S_WATER + S_FAR;
/** Over the floor (the walks): the water's surface and the coping of the walls. */
export const S_WATER_UP = 0.5;
export const S_COPING_UP = 0.74;
/** The walks stand a kerb over the road. */
export const S_FLOOR_UP = 0.12;

export interface StreamPt {
  x: number;
  z: number;
  /** Level of the walks beside it (the channel's foot). */
  y: number;
  /** The road sample that owns it (which stretch draws it). */
  i: number;
  /** Under the road (the road crosses it here: nothing drawn but the culvert faces). */
  under: boolean;
  /** Room either side of the centre line to the road's edge (hairpin), for the floor. */
  room: number;
}

export interface StreamPlan {
  from: number;
  to: number;
  side: 1 | -1;
  /** Stages: the hairpin layout's points from the source, under the apex, down between the legs. */
  hairpin: { apex: number; pts: StreamPt[]; legs: [number, number][] } | null;
}

type District_ = Pick<District, 'kind' | 'from' | 'to'>;

export interface StreamHost {
  road: FabricRoad;
  districtAt(i: number): District_ | null;
  density(i: number): number;
  /** A stage (the whole road is known): hairpins are looked for. */
  stage: boolean;
}

interface Cache {
  plans: Map<number, StreamPlan>;
  along: Map<number, StreamPt | null>;
}
const caches = new WeakMap<object, Cache>();
function cacheOf(road: object): Cache {
  let c = caches.get(road);
  if (!c) caches.set(road, (c = { plans: new Map(), along: new Map() }));
  return c;
}

const hashSide = (n: number): 1 | -1 => (((Math.imul(n + 0x9e37, 0x85ebca6b) >>> 13) & 1) === 0 ? 1 : -1);

/** The turn of the road (radians, signed) over [i - h, i + h]. */
function turn(road: FabricRoad, i: number, h: number): number {
  const n = road.xs.length;
  const a = Math.max(0, i - h);
  const b = Math.min(n - 1, i + h);
  let t = Math.atan2(road.dxs[b], road.dzs[b]) - Math.atan2(road.dxs[a], road.dzs[a]);
  t = Math.atan2(Math.sin(t), Math.cos(t));
  // (Over a hairpin the heading swings past pi: sum it in steps.)
  let sum = 0;
  for (let k = a; k < b; k += 2) {
    const k2 = Math.min(b, k + 2);
    let d = Math.atan2(road.dxs[k2], road.dzs[k2]) - Math.atan2(road.dxs[k], road.dzs[k]);
    d = Math.atan2(Math.sin(d), Math.cos(d));
    sum += d;
  }
  void t;
  return sum;
}

const sideAt = (road: FabricRoad, i: number, side: number, off: number) => ({ x: road.xs[i] - road.dzs[i] * side * off, z: road.zs[i] + road.dxs[i] * side * off });

/** The stream plan of the onsen-street district sample i is in, or null. */
export function streamPlanAt(h: StreamHost, i: number): StreamPlan | null {
  const d = h.districtAt(i);
  if (!d || d.kind !== 'onsenstreet') return null;
  const c = cacheOf(h.road);
  let p = c.plans.get(d.from);
  if (!p) c.plans.set(d.from, (p = plan(h, d)));
  return p;
}

function plan(h: StreamHost, d: District_): StreamPlan {
  const out: StreamPlan = { from: d.from, to: d.to, side: hashSide(d.from), hairpin: null };
  if (h.stage) out.hairpin = hairpin(h, d);
  if (out.hairpin) {
    // The along stream keeps to the hairpin's inside too, where it meets it.
    const t = turn(h.road, out.hairpin.apex, 20);
    out.side = t < 0 ? -1 : 1;
  }
  return out;
}

/** Is sample i on (or near) one of the hairpin's legs? (The along stream keeps away from them.) */
function nearLegs(p: StreamPlan, i: number): boolean {
  if (!p.hairpin) return false;
  return p.hairpin.legs.some(([a, b]) => i >= a - 30 && i <= b + 30);
}

/** All-town stages: the road planner turns back once in an onsen street (roadgen.ts `turnBack`),
 *  well inside it, so its stream can run between the two legs. */
export function streamTurnBack(f: { districts: District_[] }, pos: number): boolean {
  for (const d of f.districts) if (d.kind === 'onsenstreet' && pos >= d.from + 90 && pos < d.to - 260) return true;
  return false;
}

// ------------------------------------------------------------------ along the road

/** The along stream's point at road sample i (even samples only), or null where it can't run. */
export function alongPt(h: StreamHost, i: number): StreamPt | null {
  i = Math.round(i / 2) * 2;
  const c = cacheOf(h.road);
  if (c.along.has(i)) return c.along.get(i)!;
  const pt = alongCalc(h, i);
  c.along.set(i, pt);
  return pt;
}

function alongCalc(h: StreamHost, i: number): StreamPt | null {
  const road = h.road;
  const n = road.xs.length;
  if (i < 30 || i > n - 30) return null;
  const p = streamPlanAt(h, i);
  if (!p || h.density(i) < 0.6 || nearLegs(p, i)) return null;
  // Not too close to the district's ends: it starts and ends inside the quarter.
  if (i < p.from + 12 || i > p.to - 12) return null;
  const e = road.halfAt(i);
  const y0 = road.ys[i];
  // The whole cross-section clear of any other leg of the road and of water, and near the road's level.
  for (const off of [0.8, S_WALK + S_WALL, S_OFF, S_OFF + S_WATER / 2 + S_WALL, S_SETBACK]) {
    const q = sideAt(road, i, p.side, e + off);
    if (road.distanceToRoad(q.x, q.z) < e + off - 0.9) return null;
    if (road.waterLevel !== null && road.heightAt(q.x, q.z) < road.waterLevel + 0.6) return null;
    const g = road.heightAt(q.x, q.z);
    if (off <= S_OFF + 2 && (g > y0 + (h.stage ? 1.4 : 0.35) || g < y0 - 1.6)) return null;
  }
  // A tight bend toward the stream would fold the channel on itself.
  if (Math.abs(turn(road, i, 6)) > 0.9) return null;
  const q = sideAt(road, i, p.side, e + S_OFF);
  return { x: q.x, z: q.z, y: y0 + S_FLOOR_UP, i, under: false, room: S_OFF };
}

/** Runs of along points over samples [a, e): consecutive even samples that have one. */
export function alongRuns(h: StreamHost, a: number, e: number): StreamPt[][] {
  const runs: StreamPt[][] = [];
  let cur: StreamPt[] | null = null;
  for (let i = Math.ceil(a / 2) * 2; i < e; i += 2) {
    const pt = alongPt(h, i);
    if (!pt) {
      cur = null;
      continue;
    }
    if (!cur) runs.push((cur = []));
    cur.push(pt);
  }
  return runs;
}

/** Does the along run go on past sample i (to i + 2 * dir)? */
export function alongGoesOn(h: StreamHost, i: number, dir: number): boolean {
  return alongPt(h, i + 2 * dir) !== null;
}

/** Extra setback for a plot facing sample i on `side` (fabric.ts). */
export function streamSetback(h: StreamHost, i: number, side: number): number {
  const p = streamPlanAt(h, i);
  if (!p || p.side !== side) return 0;
  // Where the along stream runs, or within reach of it, the plots stand behind its far promenade.
  for (const k of [0, -6, 6, -12, 12]) if (alongPt(h, i + k)) return S_SETBACK;
  return 0;
}

// ------------------------------------------------------------------ the hairpin

/**
 * The best hairpin of the district: the road turns back on itself over ~40 m,
 * the legs then run side by side 17-46 m apart, at about the same level, for
 * 24 m or more. The stream runs down the middle between them and passes
 * under the apex to a source on the far side.
 */
function hairpin(h: StreamHost, d: District_): StreamPlan['hairpin'] {
  const road = h.road;
  const n = road.xs.length;
  let best: StreamPlan['hairpin'] = null;
  let bestLen = 0;
  // Each run of samples where the road turns back over 44 m; its apex is where it turns most.
  let run: { i: number; t: number } | null = null;
  const tryApex = (i: number, t: number) => {
    const got = between(h, i, t < 0 ? -1 : 1);
    if (got && got.len > bestLen) {
      best = got.plan;
      bestLen = got.len;
    }
  };
  for (let i = Math.max(d.from + 30, 40); i < Math.min(d.to - 30, n - 140); i += 2) {
    const t = turn(road, i, 22);
    if (Math.abs(t) >= 2.6) {
      if (!run || Math.abs(t) > Math.abs(run.t)) run = { i, t: run && Math.abs(run.t) > Math.abs(t) ? run.t : t };
      continue;
    }
    if (run) tryApex(run.i, run.t);
    run = null;
  }
  if (run) tryApex(run.i, run.t);
  return best;
}

function between(h: StreamHost, apex: number, side: number): { plan: NonNullable<StreamPlan['hairpin']>; len: number } | null {
  const road = h.road;
  const n = road.xs.length;
  const mids: StreamPt[] = [];
  let started = false;
  let lastJ = apex;
  let aEnd = apex;
  let bEnd = apex;
  for (let k = 4; k <= 110; k += 2) {
    const a = apex - k;
    if (a < 30) break;
    // The nearest sample on the other leg (searched forward from the last one).
    let j = -1;
    let dj = Infinity;
    for (let q = lastJ; q < Math.min(n - 30, apex + 160); q++) {
      const dd = (road.xs[q] - road.xs[a]) ** 2 + (road.zs[q] - road.zs[a]) ** 2;
      if (dd < dj) {
        dj = dd;
        j = q;
      }
    }
    if (j < 0) break;
    const gap = Math.sqrt(dj);
    const ok = gap >= 17 && gap <= 46 && Math.abs(road.ys[a] - road.ys[j]) < 2.4 && h.density(a) >= 0.55 && h.density(j) >= 0.55;
    if (!ok) {
      if (started) break;
      if (k > 40) return null;
      continue;
    }
    lastJ = j;
    const mx = (road.xs[a] + road.xs[j]) / 2;
    const mz = (road.zs[a] + road.zs[j]) / 2;
    // Nothing else of the road (a third leg) in between, the ground there near the legs' level.
    const room = gap / 2 - (road.halfAt(a) + road.halfAt(j)) / 2;
    if (road.distanceToRoad(mx, mz) < gap / 2 - 1.5 || room < S_WALK + S_WALL + S_WATER / 2 + 0.4) {
      if (started) break;
      continue;
    }
    const y = Math.max(road.ys[a], road.ys[j]) + S_FLOOR_UP;
    const g = road.heightAt(mx, mz);
    if (g > y + 1.6 || g < y - 2.5 || (road.waterLevel !== null && g < road.waterLevel + 0.6)) {
      if (started) break;
      continue;
    }
    started = true;
    mids.push({ x: mx, z: mz, y, i: a, under: false, room });
    aEnd = a;
    bEnd = j;
  }
  if (mids.length < 12) return null;
  // From the first midpoint toward the apex, under the road, and up to the source beyond it.
  const m0 = mids[0];
  const ax = road.xs[apex];
  const az = road.zs[apex];
  const L0 = Math.hypot(ax - m0.x, az - m0.z) || 1;
  const ux = (ax - m0.x) / L0;
  const uz = (az - m0.z) / L0;
  const head: StreamPt[] = [];
  const ya = road.ys[apex] + S_FLOOR_UP;
  let past = 0;
  for (let s = 2; s < L0 + 40; s += 2) {
    const x = m0.x + ux * s;
    const z = m0.z + uz * s;
    const ni = road.nearestIndex(x, z);
    const dr = road.distanceToRoad(x, z) - road.halfAt(ni < 0 ? apex : ni);
    const under = dr < S_WALK + S_WALL + S_WATER / 2 - 0.2;
    if (s > L0 && !under) {
      past += 2;
      const g = road.heightAt(x, z);
      if (Math.abs(g - ya) > 1.8 || (road.waterLevel !== null && g < road.waterLevel + 0.6) || past > 22) break;
      // Only the apex's own stretch of road may be near.
      if (ni >= 0 && Math.abs(ni - apex) > 30) break;
    }
    head.push({ x, z, y: s < L0 * 0.5 ? m0.y : ya, i: apex, under, room: 4 });
  }
  // The source needs a little room beyond the road; else the stream comes out from under it.
  while (head.length && !head[head.length - 1].under && past < 8) {
    head.pop();
    past -= 2;
  }
  void side;
  const pts = head.reverse().concat(mids);
  return { plan: { apex, pts, legs: [[aEnd, apex], [apex, bEnd]] }, len: mids.length * 2 };
}

/** The hairpin points of the plan owning road samples [a, e) (by their owning sample). */
export function hairpinPts(p: StreamPlan): StreamPt[] {
  return p.hairpin?.pts ?? [];
}

// ------------------------------------------------------------------ what the fabric and the ground read

/** Is (x, z) on a stream's channel, its walks or its far promenade (fabric.ts `blocked`)? */
export function streamBlocks(h: StreamHost, x: number, z: number): boolean {
  const road = h.road;
  const ni = road.nearestIndex(x, z);
  if (ni < 0) return false;
  for (const i of [ni, ni - 12, ni + 12, ni - 30, ni + 30]) {
    const p = streamPlanAt(h, i);
    if (!p) continue;
    if (p.hairpin) {
      for (const q of p.hairpin.pts) if ((q.x - x) ** 2 + (q.z - z) ** 2 < (S_WATER / 2 + S_WALL + 2.5) ** 2) return true;
    }
    const pt = alongPt(h, ni);
    if (pt && (pt.x - x) ** 2 + (pt.z - z) ** 2 < (S_WATER / 2 + S_WALL + S_FAR + 0.6) ** 2) return true;
    for (const k of [-2, 2]) {
      const q = alongPt(h, ni + k);
      if (q && (q.x - x) ** 2 + (q.z - z) ** 2 < (S_WATER / 2 + S_WALL + S_FAR + 0.6) ** 2) return true;
    }
    return false;
  }
  return false;
}

/** Floors (townGround.ts) that set the ground of the stream's banks level with the walks. Stages. */
export function streamFloors(h: StreamHost, from: number, to: number): Floor[] {
  const road = h.road;
  const out: Floor[] = [];
  const seen = new Set<number>();
  for (let i = from; i < to; i += 2) {
    const p = streamPlanAt(h, i);
    if (!p || seen.has(p.from)) continue;
    seen.add(p.from);
    // The along stream: a floor for each 20 samples of it.
    for (let a = Math.max(p.from, from); a < Math.min(p.to, to); a += 20) {
      const pts: StreamPt[] = [];
      for (let k = a; k < a + 20; k += 2) {
        const q = alongPt(h, k);
        if (q) pts.push(q);
      }
      if (!pts.length) continue;
      const box = boxAround(pts, S_SETBACK + 2);
      const side = p.side;
      out.push({
        ...box,
        at(x: number, z: number): number {
          const ni = road.nearestIndex(x, z);
          if (ni < a - 3 || ni > a + 22) return NaN;
          const q = alongPt(h, ni) ?? alongPt(h, ni + 1) ?? alongPt(h, ni - 1);
          if (!q) return NaN;
          const e = road.halfAt(ni);
          const lat = (x - road.xs[ni]) * -road.dzs[ni] * side + (z - road.zs[ni]) * road.dxs[ni] * side;
          if (lat < e + 0.6 || lat > e + S_SETBACK + 0.5) return NaN;
          return q.y;
        },
      });
    }
    // The hairpin: the ground between the legs round the channel, at the nearest leg's level.
    if (p.hairpin) {
      const pts = p.hairpin.pts;
      for (let s = 0; s < pts.length; s += 10) {
        const part = pts.slice(Math.max(0, s - 1), s + 11);
        const box = boxAround(part, 12);
        out.push({
          ...box,
          at(x: number, z: number): number {
            let best: StreamPt | null = null;
            let bd = Infinity;
            for (const q of part) {
              const dd = (q.x - x) ** 2 + (q.z - z) ** 2;
              if (dd < bd) {
                bd = dd;
                best = q;
              }
            }
            if (!best || best.under) return NaN;
            const ni = road.nearestIndex(x, z);
            if (ni < 0 || road.distanceToRoad(x, z) < road.halfAt(ni) + 0.6) return NaN;
            if (Math.sqrt(bd) > Math.max(best.room, S_WATER / 2 + S_WALL + 1.5) + 1) return NaN;
            return Math.min(best.y, road.ys[ni] + S_FLOOR_UP + 0.4);
          },
        });
      }
    }
  }
  return out;
}

function boxAround(pts: { x: number; z: number }[], pad: number): Pick<Floor, 'x0' | 'z0' | 'x1' | 'z1'> {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    z0 = Math.min(z0, p.z);
    x1 = Math.max(x1, p.x);
    z1 = Math.max(z1, p.z);
  }
  return { x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad };
}
