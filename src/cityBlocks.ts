// The city round a hand-laid route (cityRoute.ts), as plain data without a look:
// streets, building ground, piers of the raised road, closures, street level.
// cityStreets.ts lays the streets and cuts the lots; cityKit.ts says what
// stands on them. See docs/megacity-handover/m1.md.

import type { City } from './cityArt';
import type { CityKit } from './cityKit';
import type { LaidRoute } from './cityRoute';
import { Places, off } from './cityShape';
import { fitWalls, layStreets, onStreet, toStreet, usualDistrict, type CityLot, type CitySite, type CitySquare, type CityStreet, type District, type SiteWish } from './cityStreets';
import type { Elevated, RoadWalls } from './expressway';
import type { Hill } from './cityHill';
import { type HillDress, inView } from './cityPeak';
import type { TramPlan } from './cityTram';
import { clamp, lerp, stream } from './noise';

export type { CityLot, CitySite, CitySquare, CityStreet, District, SiteWish };

export interface CityPier {
  x: number;
  z: number;
  /** Sample of the deck it carries, and how far across from its centre line it stands. */
  i: number;
  off: number;
  r: number;
  top: number;
}

export interface CityPlan {
  city: City;
  /** Street level at the start. The city slopes: ask `ground`. */
  y: number;
  /** Street level at (x, z): what the car drives on, never the deck. */
  ground: (x: number, z: number) => number;
  /** The whole city lies level. */
  flat: boolean;
  /** Beside an expressway of both directions: a sheet of roofs lies under everything (highwayMesh.ts), and no land. */
  floor: boolean;
  /** Is this near enough to the driven streets and ramps to be laid out in full? Null: all of the box is. */
  reach: ((x: number, z: number) => boolean) | null;
  /** World box the city fills. */
  box: [number, number, number, number];
  /** Side streets (the driven road is not among them). */
  streets: CityStreet[];
  lots: CityLot[];
  /** Ground of landmarks, and small squares where the fronts stand back. */
  sites: CitySite[];
  squares: CitySquare[];
  piers: CityPier[];
  lamps: { x: number; z: number; rot: number }[];
  cars: { x: number; z: number; rot: number; seed: number }[];
  /** Barrier runs along the wall line where no building stands on it: side and samples. */
  barriers: { side: -1 | 1; a: number; b: number }[];
  /** The district at each road sample. */
  districts: District[];
  /** The road sample nearest a place. */
  sampleAt: (x: number, z: number) => number;
  /** How green the city is at a place, 0 (stone) .. 1 (forest): grows with the height over its lowest street. Hong Kong only. */
  green: (x: number, z: number) => number;
  /** Is ground shown at (x, z)? Set by citySight.ts: where nobody can see it none is laid. */
  shown: ((x: number, z: number) => boolean) | null;
  /** What stands there (cityKit.ts). */
  kit: CityKit | null;
  /** Building line left and right, where that is not the wall the car meets (trams run between). */
  front?: [Float32Array, Float32Array] | null;
  /** Mountain and harbor (cityHill.ts), and the trams (cityTram.ts). */
  hill?: Hill | null;
  trams?: TramPlan | null;
  /** Forest, footbridges, people of a hill city (cityPeak.ts). */
  dress?: HillDress | null;
  /** Usual pavement width (m), building line to road edge. */
  walk: number;
}

interface CityHost {
  xs: number[];
  zs: number[];
  ys: number[];
  dxs: number[];
  dzs: number[];
  hw: Float32Array;
  length: number;
  finishIndex: number;
  startIndex: number;
}

const PIER_EVERY = 30;
/** The city goes on this far past the road (m). */
const CITY_REACH = 230;
/** Metres over the lowest street at which green begins, and at which all is green. */
const GREEN: [number, number] = [9, 52];

export function planCity(road: CityHost, laid: LaidRoute, deck: Elevated | null, walls: RoadWalls, walk: number, y: number, ground: CityPlan['ground'], seed: number, city: City = 'tokyo', wishes: SiteWish[] = [], hill: Hill | null = null): CityPlan {
  const districts: District[] = [];
  for (let i = 0; i < road.length; i++) districts.push(laid.districts[i] ?? usualDistrict(city, road.hw[i]));
  const net = layStreets({ road, deck, walls, walk, districts, wishes, ground, seed });
  // (No street runs on past a lookout at the road's end.)
  const q = road.length - 1;
  const streets = hill ? net.streets.filter((s) => Math.hypot(s.pts[0][0] - road.xs[q], s.pts[0][1] - road.zs[q]) > 12) : net.streets;
  // (Nothing stands in the harbor.)
  // (Nor before a lookout, or where the road ends high over the harbor.)
  const open = hill ? [...net.sites.filter((v) => v.kind === 'view'), { x: road.xs[q], z: road.zs[q], y: road.ys[q], fx: -road.dxs[q], fz: -road.dzs[q], half: 26, deep: 6 }] : [];
  const shut = (x: number, z: number) => open.some((v) => Math.hypot(x - v.x, z - v.z) < 170 && inView(v, x, z) && ground(x, z) + 9 > v.y);
  const lots = hill ? net.lots.filter((l) => !l.pts.some((c) => shut(c.x, c.z)) && l.pts.every((c) => hill.out(c.x, c.z) < -7 && Math.hypot(c.x - hill.mark[0], c.z - hill.mark[1]) > 52)) : net.lots;
  let lowest = Infinity;
  for (let i = 0; i < road.length; i += 5) if (!deck?.on(i)) lowest = Math.min(lowest, road.ys[i]);
  const green = city === 'tokyo' ? () => 0 : (x: number, z: number) => clamp((ground(x, z) - lowest - GREEN[0]) / (GREEN[1] - GREEN[0]), 0, 1);
  // Samples in 30 m squares; further off than two of them, by looking through every tenth.
  const by = new Map<number, number[]>();
  const key = (x: number, z: number) => (Math.floor(x / 30) + 5000) * 10000 + Math.floor(z / 30) + 5000;
  for (let i = 0; i < road.length; i += 3) by.set(key(road.xs[i], road.zs[i]), [...(by.get(key(road.xs[i], road.zs[i])) ?? []), i]);
  const sampleAt = (x: number, z: number): number => {
    let [best, at] = [Infinity, 0];
    const test = (i: number) => {
      const d = (road.xs[i] - x) ** 2 + (road.zs[i] - z) ** 2;
      if (d < best) [best, at] = [d, i];
    };
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const i of by.get(key(x + a * 30, z + b * 30)) ?? []) test(i);
    if (best > 3600) for (let i = 0; i < road.length; i += 10) test(i);
    return at;
  };
  const flat = !laid.rise.some((v) => v);
  // Where an expressway runs on alone, highwaySides.ts builds: this city keeps to the streets and ramps.
  let reach: CityPlan['reach'] = null;
  if (laid.highway) {
    const cells = new Set<number>();
    const at = (x: number, z: number) => (Math.floor(x / 20) + 5000) * 10000 + Math.floor(z / 20) + 5000;
    const R = 12;
    for (let i = 0; i < road.length; i += 8)
      if (!deck?.ownLegs(i)) for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) if (a * a + b * b <= R * R) cells.add(at(road.xs[i] + a * 20, road.zs[i] + b * 20));
    reach = (x, z) => cells.has(at(x, z));
  }
  if (!flat) for (const s of streets) s.stairs = stairRuns(s, ground, streets, road, walls);

  // ---- piers: under the middle, else on two legs astride the street, else a little further on.
  const wallGap = (x: number, z: number): number => {
    let gap = Infinity;
    for (let i = 0; i < road.length; i += 2) if (!deck?.on(i)) gap = Math.min(gap, Math.hypot(road.xs[i] - x, road.zs[i] - z) - Math.max(walls.left[i], walls.right[i]));
    return gap;
  };
  const inStreet = (x: number, z: number, r: number): boolean => streets.some((s) => toStreet(s, x, z).d < s.half + r + 0.2) || wallGap(x, z) < r + 0.3;
  const piers: CityPier[] = [];
  if (deck) {
    const at = (i: number, off: number) => ({ x: road.xs[i] - road.dzs[i] * off, z: road.zs[i] + road.dxs[i] * off });
    const free = (i: number, offs: number[], r: number) => offs.every((o) => !inStreet(at(i, o).x, at(i, o).z, r));
    let next = deck.a;
    const up = (i: number) => road.ys[i] - ground(road.xs[i], road.zs[i]);
    while (next < deck.b && up(next) < 5) next++;
    for (let i = next; i < deck.b && up(i) >= 5; ) {
      let done = -1;
      for (const d of [0, 3, -3, 6, -6, 9, -9, 12, -12]) {
        const k = i + d;
        if (k <= next - 1 || k >= deck.b || up(k) < 4.8 || deck.ownLegs(k)) continue;
        const legs = road.hw[k] - 0.3;
        // (Astride a street met at an angle, a leg may have to stand a little outside the deck.)
        const set = free(k, [0], 1.3) ? [0] : [[0, 0], [0, 2.5], [2.5, 0], [2.5, 2.5], [0, 5], [5, 0]].map(([l, r]) => [-legs - l, legs + r]).find((s) => free(k, s, 0.7));
        if (!set) continue;
        for (const o of set) {
          const p = at(k, o);
          // (`bank` rises toward the other side: see Stage.bank.)
          piers.push({ x: p.x, z: p.z, i: k, off: o, r: o ? 0.7 : 1.3, top: road.ys[k] - 1.5 });
        }
        done = k;
        break;
      }
      i = (done < 0 ? i : done) + PIER_EVERY;
    }
  }
  // Nothing low stands where a pier does.
  const clear = lots.filter((l) => !l.low || !piers.some((p) => off(l.pts, p.x, p.z) < p.r + 0.3));

  // ---- barriers: wherever the wall line has no building on it.
  const covered = fitWalls(road, (i) => !!deck?.on(i), walls, clear);
  const barriers: CityPlan['barriers'] = [];
  for (const side of [-1, 1] as const) {
    const on = covered[side < 0 ? 0 : 1];
    let from = -1;
    for (let i = walls.from; i <= walls.to + 1; i++) {
      const open = i <= walls.to && !deck?.on(i) && !on[i];
      if (open && from < 0) from = i;
      if (!open && from >= 0) {
        barriers.push({ side, a: Math.max(walls.from, from - 1), b: Math.min(walls.to, i) });
        from = -1;
      }
    }
  }

  // ---- lamps and parked cars along the side streets (where the raised road looks down on them).
  const rng = stream(seed, 0xc171);
  const lamps: CityPlan['lamps'] = [];
  const cars: CityPlan['cars'] = [];
  const near = (x: number, z: number) => !!deck && deck.at(x, z) && deck.hit.d < 42;
  // Room under the deck for something this high (none beside a ramp's foot: the ramp is solid there).
  const clearOver = (x: number, z: number, r: number, h: number) => {
    if (!deck || !deck.at(x, z)) return true;
    const i = deck.hit.i;
    if (deck.hit.d > road.hw[i] + 1 + r) return true;
    let low = Infinity;
    for (let k = Math.max(deck.a, i - 5); k <= Math.min(deck.b, i + 5); k++) low = Math.min(low, road.ys[k] - ground(x, z));
    return low > Math.max(h + 2.2, 5.6);
  };
  const crowded = (s: CityStreet, x: number, z: number) => streets.some((o) => o !== s && toStreet(o, x, z).d < o.half + o.walk + 3);
  for (const s of streets)
    for (let t = 8, k = 0; t < s.at[s.at.length - 1] - 3; t += 7, k++) {
      const roll = rng();
      const which = rng() < 0.5 ? -1 : 1;
      const cs = Math.floor(rng() * 1e6);
      const q = onStreet(s, t, which * (s.half + 0.7));
      if (!near(q.x, q.z)) continue;
      const c = onStreet(s, t, which * (s.half - 1.1));
      const way = Math.atan2(q.dx, q.dz);
      if (crowded(s, q.x, q.z)) continue;
      if (k % 4 === 0 && clearOver(q.x, q.z, 1.4, 5.3) && wallGap(q.x, q.z) > 1 && !piers.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < o.r + 0.6)) lamps.push({ x: q.x, z: q.z, rot: way + (which * Math.PI) / 2 });
      else if (roll < 0.42 && s.half > 2.3 && clearOver(c.x, c.z, 2.3, 1.5) && wallGap(c.x, c.z) > 3 && !piers.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < o.r + 2.6)) cars.push({ x: c.x, z: c.z, rot: way + (which > 0 ? Math.PI : 0), seed: cs });
    }
  return { city, y, ground, flat, floor: !!laid.highway && flat, reach, box: cityBox(road.xs, road.zs), streets, lots: clear, sites: net.sites, squares: net.squares, piers, lamps, cars, barriers, districts, sampleAt, green, shown: null, kit: null, walk, front: null, hill, trams: null };
}

/** The world box the city round a road fills. */
export function cityBox(xs: ArrayLike<number>, zs: ArrayLike<number>): CityPlan['box'] {
  const box: CityPlan['box'] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < xs.length; i++) {
    box[0] = Math.min(box[0], xs[i] - CITY_REACH);
    box[1] = Math.max(box[1], xs[i] + CITY_REACH);
    box[2] = Math.min(box[2], zs[i] - CITY_REACH);
    box[3] = Math.max(box[3], zs[i] + CITY_REACH);
  }
  return box;
}

/** Cells the street level is worked out on (m), and the steepest the land runs on past the road. */
const LEVEL_CELL = 6;
const LEAN_MOST = 0.1;

/**
 * Street level over the whole city from the driven road's own heights: the
 * even slope that fits the road best, and what the road does besides, each
 * spot taking most from the samples nearest to it. So it is the road's height
 * at the road, level across it, and slopes evenly between two streets.
 * On a level route it is `y` everywhere.
 */
export function cityLevel(box: CityPlan['box'], laid: Pick<LaidRoute, 'xs' | 'zs' | 'heads' | 'rise'>, y: number): (x: number, z: number) => number {
  if (!laid.rise.some((v) => v)) return () => y;
  // The street runs on level past both ends, as the ground laid under the road does.
  const xs = [...laid.xs];
  const zs = [...laid.zs];
  const rise = [...laid.rise];
  for (const [i, s] of [[0, -1], [xs.length - 1, 1]])
    for (let d = 3; d < 66; d += 3)
      for (let k = 0; k < 3; k++) {
        xs.push(xs[i] + Math.sin(laid.heads[i]) * s * (d + k));
        zs.push(zs[i] + Math.cos(laid.heads[i]) * s * (d + k));
        rise.push(rise[i]);
      }
  const n = xs.length;
  let [mx, mz, mr] = [0, 0, 0];
  for (let i = 0; i < n; i++) [mx, mz, mr] = [mx + xs[i] / n, mz + zs[i] / n, mr + rise[i] / n];
  let [xx, xz, zz, xr, zr] = [1, 0, 1, 0, 0];
  for (let i = 0; i < n; i++) {
    const [a, b, r] = [xs[i] - mx, zs[i] - mz, rise[i] - mr];
    [xx, xz, zz, xr, zr] = [xx + a * a, xz + a * b, zz + b * b, xr + a * r, zr + b * r];
  }
  const det = xx * zz - xz * xz || 1;
  let gx = (xr * zz - zr * xz) / det;
  let gz = (zr * xx - xr * xz) / det;
  const k = Math.min(1, LEAN_MOST / (Math.hypot(gx, gz) || 1));
  gx *= k;
  gz *= k;
  const rest: number[] = [];
  for (let i = 0; i < n; i++) rest.push(rise[i] - (gx * (xs[i] - mx) + gz * (zs[i] - mz)));
  const nx = Math.ceil((box[1] - box[0]) / LEVEL_CELL) + 2;
  const nz = Math.ceil((box[3] - box[2]) / LEVEL_CELL) + 2;
  const grid = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = box[0] + i * LEVEL_CELL;
      const z = box[2] + j * LEVEL_CELL;
      let sum = 0;
      let all = 0;
      for (let s = 0; s < n; s += 3) {
        const d = (xs[s] - x) ** 2 + (zs[s] - z) ** 2 + 4;
        const w = 1 / (d * Math.sqrt(d));
        sum += rest[s] * w;
        all += w;
      }
      grid[j * nx + i] = y + gx * (x - mx) + gz * (z - mz) + sum / all;
    }
  return (x, z) => {
    const u = clamp((x - box[0]) / LEVEL_CELL, 0, nx - 1.001);
    const v = clamp((z - box[2]) / LEVEL_CELL, 0, nz - 1.001);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const g = j * nx + i;
    return lerp(lerp(grid[g], grid[g + 1], u - i), lerp(grid[g + nx], grid[g + nx + 1], u - i), v - j);
  };
}

/** Is (x, z) inside the city's levelled ground, 0 (well outside) .. 1? */
export function cityShare(box: CityPlan['box'], x: number, z: number, fade = 260): number {
  const out = Math.hypot(Math.max(0, box[0] - x, x - box[1]), Math.max(0, box[2] - z, z - box[3]));
  return 1 - clamp(out / fade, 0, 1);
}

/** The drawn land lies this far under the streets and paving that cover it (m). */
const SUNK = 0.7;

/** The drawn land's height at a vertex: lowered under what the city lays over it, so that it never shows through. */
export function landUnder(plan: CityPlan): (x: number, z: number, y: number) => number {
  const [x0, x1, z0, z1] = [plan.box[0] + 3, plan.box[1] - 3, plan.box[2] + 3, plan.box[3] - 3];
  return (x, z, y) => (x > x0 && x < x1 && z > z0 && z < z1 ? y - SUNK : y);
}

/** Steeper than this a side street is a flight of steps. */
export const STAIR_GRADE = 0.13;

/** Runs of a side street that are steps: [from, to] along it, clear of the streets it meets. */
function stairRuns(s: CityStreet, ground: CityPlan['ground'], streets: CityStreet[], road: CityHost, walls: RoadWalls): [number, number][] {
  const L = s.at[s.at.length - 1];
  const open: [number, number][] = [];
  const roads = new Places<number>();
  for (let i = 0; i < road.length; i += 3) roads.add([{ x: road.xs[i], z: road.zs[i], t: 0 }], i);
  const flatAt = (d: number): boolean => {
    const p = onStreet(s, d);
    for (const o of streets) if (o !== s && toStreet(o, p.x, p.z).d < o.half + 1.8) return true;
    for (const e of roads.near([{ x: p.x, z: p.z, t: 0 }], 24)) if (Math.hypot(e.p[0].x - p.x, e.p[0].z - p.z) < Math.max(walls.left[e.v], walls.right[e.v]) + 0.8) return true;
    return false;
  };
  let from = -1;
  for (let d = 0; d <= L + 0.5; d += 0.5) {
    const f = d > L || flatAt(d);
    if (!f && from < 0) from = d;
    if (f && from >= 0) {
      if (d - from > 6) open.push([from, Math.min(L, d - 0.5)]);
      from = -1;
    }
  }
  return open.filter(([a, b]) => {
    let steep = 0;
    for (let t = a; t + 5 <= b; t += 2.5) {
      const [p, q] = [onStreet(s, t), onStreet(s, t + 5)];
      steep = Math.max(steep, Math.abs(ground(q.x, q.z) - ground(p.x, p.z)) / 5);
    }
    return steep > STAIR_GRADE;
  });
}

