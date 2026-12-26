// The streets of a megacity round its hand-laid route, and the building ground
// between them. No grid: side streets leave the driven road at angles of their
// own, bend, fork off where the road turns away, end at other streets or at a
// house. Lots are cut to fit: square to their own street, wedges in sharp corners,
// one rounded house inside a tight bend.
//
// Everything is a convex shape (cityShape.ts) in one register, `Places`. A new
// lot is cut back by whatever is there already, so nothing can overlap and no
// street can be built over. The walls the car meets are then taken from the fronts
// as they came out, so what stops the car is what is drawn.
// How to use it: docs/megacity-handover/m1.md.

import type { City } from './cityArt';
import type { Elevated, RoadWalls } from './expressway';
import { clamp, lerp, stream } from './noise';
import { FRONT, Places, area, box, carve, centre, clip, edges, gap, hull, off, type Pt, type Shape } from './cityShape';

const NET_SALT = 0xc3a1;
const LOT_SALT = 0xc3a2;
const FILL_SALT = 0xc3a3;

/** Tokyo: avenue (offices), neon (shops and bars), lanes (back lanes), old (stone lanes, wooden houses).
 *  Hong Kong: tram (main road), market, canyon (tall slabs), terraces (steep streets), upper (the green slope). */
export type District = 'avenue' | 'neon' | 'lanes' | 'old' | 'tram' | 'market' | 'canyon' | 'terraces' | 'upper';

interface Rule {
  /** Metres between side streets on one side; their half width; how far off square they leave (degrees, at most). */
  every: [number, number];
  half: [number, number];
  skew: number;
  /** Width and depth of the lots along the driven road. */
  wide: [number, number];
  deep: [number, number];
  /** Share of fronts that stand back round a small square, and of corners that are cut off. */
  square: number;
  cut: number;
}
export const RULES: Record<District, Rule> = {
  avenue: { every: [62, 96], half: [3, 4.4], skew: 16, wide: [16, 26], deep: [17, 23], square: 0.1, cut: 0.55 },
  neon: { every: [44, 74], half: [2.2, 3.4], skew: 28, wide: [13, 21], deep: [13, 18], square: 0.07, cut: 0.45 },
  lanes: { every: [32, 54], half: [1.7, 2.5], skew: 36, wide: [9, 15], deep: [10, 14], square: 0.06, cut: 0.25 },
  old: { every: [46, 72], half: [1.5, 2.1], skew: 30, wide: [5, 7.6], deep: [10, 12.5], square: 0.05, cut: 0 },
  tram: { every: [56, 88], half: [2.8, 4], skew: 14, wide: [13, 22], deep: [15, 21], square: 0.06, cut: 0.5 },
  market: { every: [40, 62], half: [1.9, 2.8], skew: 20, wide: [11, 18], deep: [12, 16], square: 0.05, cut: 0.3 },
  canyon: { every: [46, 72], half: [2.2, 3.2], skew: 24, wide: [14, 24], deep: [14, 19], square: 0.05, cut: 0.3 },
  terraces: { every: [44, 70], half: [1.7, 2.6], skew: 34, wide: [11, 19], deep: [12, 16], square: 0.08, cut: 0.15 },
  upper: { every: [90, 150], half: [1.6, 2.2], skew: 40, wide: [16, 26], deep: [14, 20], square: 0, cut: 0 },
};

/** The district a road has where its route names none: from its half width. */
export function usualDistrict(city: City, hw: number): District {
  return city === 'tokyo' ? (hw >= 4.8 ? 'avenue' : hw >= 2.9 ? 'neon' : 'lanes') : hw >= 4.8 ? 'tram' : hw < 2.9 ? 'market' : 'canyon';
}

/** One building's ground: any convex shape. */
export interface CityLot {
  /** Its shape; the edge noted FRONT is the front. Up on the map, left to right seen from outside. */
  pts: Shape;
  /** Middle, the way the front looks, and the box that fits inside, square to the front: half its width and depth. */
  x: number;
  z: number;
  fx: number;
  fz: number;
  hx: number;
  hz: number;
  /** Height over `y`. */
  h: number;
  /** Ground floor level: the highest ground along its front. The ground round it goes down to `lo`:
   *  whatever stands here reaches that far down, so nothing floats on a slope. */
  y: number;
  lo: number;
  /** Fronts the driven road (its front wall stands on the wall line). */
  front: boolean;
  /** Under or right beside the deck: nothing here may be taller than `h`. */
  low: boolean;
  seed: number;
  district: District;
  /** The road sample it belongs to. */
  i: number;
  /** Stands behind a side street or another row. */
  back: boolean;
}

/** Where a side street meets the driven road: sample, side, how far along the street, and which way along it leads off. */
export interface Mouth {
  i: number;
  side: -1 | 1;
  d: number;
  way: 1 | -1;
}

/** A side street: a line with corners, drawn with a kink at each. */
export interface CityStreet {
  pts: Pt[];
  /** Length up to each point. */
  at: number[];
  half: number;
  walk: number;
  mouths: Mouth[];
  /** Stretches that are flights of steps: [from, to] along it. */
  stairs: [number, number][];
  district: District;
}

/** Ground kept for something of its own (a temple, a landmark): a box whose front lies on the wall line. */
export interface CitySite {
  kind: string;
  x: number;
  z: number;
  /** The way it looks (to the road), half its width, half its depth. */
  fx: number;
  fz: number;
  half: number;
  deep: number;
  y: number;
  /** Road sample its middle stands at, and the side. */
  i: number;
  side: -1 | 1;
  seed: number;
}

/** A small square: the fronts stand back behind the wall line. */
export interface CitySquare {
  pts: Shape;
  i: number;
  side: -1 | 1;
}

/** Asks for ground beside the route: `at` metres from the first sample, `wide` along the road, `deep` from it. */
export interface SiteWish {
  kind: string;
  at: number;
  side: -1 | 1;
  wide: number;
  deep: number;
}

export interface NetRoad {
  xs: number[];
  zs: number[];
  ys: number[];
  dxs: number[];
  dzs: number[];
  hw: Float32Array;
  length: number;
}

export function streetLine(pts: Pt[]): number[] {
  const at = [0];
  for (let k = 1; k < pts.length; k++) at.push(at[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  return at;
}
/** The point `d` along a street, `o` to the right of it; and the way it runs there. */
export function onStreet(s: CityStreet, d: number, o = 0): { x: number; z: number; dx: number; dz: number } {
  let k = 1;
  while (k < s.pts.length - 1 && s.at[k] < d) k++;
  const [a, b] = [s.pts[k - 1], s.pts[k]];
  const l = s.at[k] - s.at[k - 1] || 1;
  const [dx, dz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  const t = d - s.at[k - 1];
  return { x: a[0] + dx * t - dz * o, z: a[1] + dz * t + dx * o, dx, dz };
}
/** Metres from a point to a street's middle line. */
export function toStreet(s: CityStreet, x: number, z: number): { d: number; along: number } {
  let [d, along] = [Infinity, 0];
  for (let k = 1; k < s.pts.length; k++) {
    const [a, b] = [s.pts[k - 1], s.pts[k]];
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1);
    const q = Math.hypot(a[0] + ex * t - x, a[1] + ez * t - z);
    if (q < d) [d, along] = [q, s.at[k - 1] + t * (s.at[k] - s.at[k - 1])];
  }
  return { d, along };
}

export interface Net {
  streets: CityStreet[];
  lots: CityLot[];
  sites: CitySite[];
  squares: CitySquare[];
  /** Everything built on or kept free, by place. */
  taken: Places<string>;
}

export interface NetInput {
  road: NetRoad;
  deck: Elevated | null;
  walls: RoadWalls;
  walk: number;
  districts: District[];
  wishes: SiteWish[];
  ground: (x: number, z: number) => number;
  seed: number;
}

/** Buildings keep this far from the deck's outer face. */
export const DECK_CLEAR = 3.5;
/** Room kept free under the deck's slab for what stands below it. */
export const LOW = 4.2;
/** Metres of street before a ramp's foot without houses. */
const RAMP_AIR = 3;
/** The wall moves at most so far in or out per metre of road. */
const MOST_STEP = 0.22;
/** Fill lots are looked for this far from the road. */
const FILL_REACH = 225;

export function layStreets(input: NetInput): Net {
  const { road, deck, walls, districts, ground, seed } = input;
  const n = road.length;
  const on = (i: number) => !!deck?.on(i);
  const side = (s: -1 | 1) => (s < 0 ? walls.left : walls.right);
  const wallAt = (t: number, s: -1 | 1, out = 0): Pt => {
    const i = clamp(Math.floor(t), 0, n - 2);
    const f = t - i;
    const p = (k: number): Pt => {
      const o = s * (side(s)[k] + out);
      return [road.xs[k] - road.dzs[k] * o, road.zs[k] + road.dxs[k] * o];
    };
    const [a, b] = [p(i), p(i + 1)];
    return [lerp(a[0], b[0], f), lerp(a[1], b[1], f)];
  };
  // The road's turn per metre, over some metres.
  const heads = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const h = Math.atan2(road.dxs[i], road.dzs[i]);
    heads[i] = i ? heads[i - 1] + Math.atan2(Math.sin(h - heads[i - 1]), Math.cos(h - heads[i - 1])) : h;
  }
  const turn = (i: number, r = 6) => {
    const [a, b] = [clamp(i - r, 0, n - 1), clamp(i + r, 0, n - 1)];
    return (heads[b] - heads[a]) / (b - a);
  };

  const taken = new Places<string>();
  const whole = new Places<number>();
  // ---- the driven road from wall to wall, and the room the raised road needs
  const parts: [number, number][] = [];
  for (let i = 0; i < n; i++) if (!on(i)) (parts.length && parts[parts.length - 1][1] === i - 1 ? (parts[parts.length - 1][1] = i) : parts.push([i, i]));
  // (An expressway of both directions takes more room than the way driven over it.)
  const more = deck?.footprint(0.8 + DECK_CLEAR) ?? null;
  for (const p of more ?? []) taken.add(p, 'deck');
  /** Up on the expressway itself: what stands round it is highwaySides.ts's. The city follows the streets and ramps. */
  const high = (i: number) => !!deck?.ownLegs(i);
  const STEP = 3;
  for (let i = 0; i + 1 < n; i += STEP) {
    const j = Math.min(n - 1, i + STEP);
    const up = on(i) || on(j);
    const strip = (pad: number): Shape => {
      const w = (k: number, s: -1 | 1) => (up ? road.hw[k] : side(s)[k]) + pad;
      const p = (k: number, s: -1 | 1): Pt => [road.xs[k] - road.dzs[k] * s * w(k, s), road.zs[k] + road.dxs[k] * s * w(k, s)];
      return hull([p(i, -1), p(i, 1), p(j, -1), p(j, 1)]);
    };
    if (up) more || taken.add(strip(0.8 + DECK_CLEAR), 'deck');
    else {
      // (A front may cut the wall line's curve by a hand's breadth; the wall moves to it. Everything else keeps off.)
      taken.add(strip(-0.4), 'own');
      whole.add(strip(0.05), i);
    }
  }

  // Road samples by place.
  const cells = new Map<number, number[]>();
  const key = (x: number, z: number) => (Math.floor(x / 20) + 5000) * 10000 + Math.floor(z / 20) + 5000;
  for (let i = 0; i < n; i += 2) {
    const k = key(road.xs[i], road.zs[i]);
    const c = cells.get(k);
    if (c) c.push(i);
    else cells.set(k, [i]);
  }
  const nearest = (x: number, z: number, reach: number, skip: (i: number) => boolean): { i: number; d: number } => {
    let [best, at] = [Infinity, -1];
    const R = Math.ceil(reach / 20);
    for (let a = -R; a <= R; a++)
      for (let b = -R; b <= R; b++)
        for (const i of cells.get(key(x + a * 20, z + b * 20)) ?? []) {
          if (skip(i)) continue;
          const d = (road.xs[i] - x) ** 2 + (road.zs[i] - z) ** 2;
          if (d < best) [best, at] = [d, i];
        }
    return { i: at, d: Math.sqrt(best) };
  };
  /** Metres out from the driven street's wall line. */
  const offWall = (x: number, z: number) => {
    const m = nearest(x, z, 40, on);
    // (The wall on its own side: a tram strip makes one side much wider.)
    return m.i < 0 ? 1e3 : m.d - ((x - road.xs[m.i]) * -road.dzs[m.i] + (z - road.zs[m.i]) * road.dxs[m.i] < 0 ? walls.left : walls.right)[m.i];
  };
  /** Room under the deck at (x, z), or Infinity beside it. */
  const headroom = (x: number, z: number, pad: number): number => {
    let low = Infinity;
    const all = deck?.over(x, z, 0, 0, pad);
    if (all) return all.low;
    if (deck)
      for (const e of deck.parts) if (e.at(x, z) && e.hit.d < road.hw[e.hit.i] + pad) low = Math.min(low, road.ys[e.hit.i] - ground(x, z));
    return low;
  };

  // ---------------------------------------------------------------- ground kept for landmarks
  const sites: CitySite[] = [];
  const own = stream(seed, NET_SALT);
  for (const w of input.wishes) {
    const i = clamp(Math.round(w.at), 8, n - 9);
    const [x, z] = wallAt(i, w.side);
    const [fx, fz] = [road.dzs[i] * w.side, -road.dxs[i] * w.side];
    const site: CitySite = { kind: w.kind, x: x - (fx * w.deep) / 2, z: z - (fz * w.deep) / 2, fx, fz, half: w.wide / 2, deep: w.deep / 2, y: ground(x, z), i, side: w.side, seed: Math.floor(own() * 1e9) };
    sites.push(site);
    // (Its front lies on the wall line: the shape starts just behind it.)
    taken.add(box(site.x - fx * 0.2, site.z - fz * 0.2, fx, fz, site.half, site.deep - 0.2), 'site');
  }

  // ---------------------------------------------------------------- streets
  const streets: CityStreet[] = [];
  const mouths: Record<number, number[]> = { [-1]: [], 1: [] };
  for (const s of sites) for (let k = -s.half - 6; k <= s.half + 6; k += 6) mouths[s.side].push(s.i + k);
  const nearMouth = (i: number, s: -1 | 1, pad: number) => mouths[s].some((m) => Math.abs(m - i) < pad);
  const grade = (a: Pt, b: Pt) => Math.abs(ground(a[0], a[1]) - ground(b[0], b[1])) / (Math.hypot(a[0] - b[0], a[1] - b[1]) || 1);
  const byRamp = (i: number, pad: number) => !!deck?.parts.some((e) => i > e.a - pad && i < e.b + pad);

  /** Lays a street from (x, z): as far as there is room, to another street or the road at a wide angle. Null: too short. */
  const lay = (from: Pt, a0: number, long: number, half: number, walk: number, district: District, origin: { i: number; side: -1 | 1; d: number } | null, r: () => number, through = 0.5, start = origin?.d ?? 0): CityStreet | null => {
    const pts: Pt[] = [from];
    let [x, z] = from;
    let a = a0;
    let len = 0;
    let bend = 24 + r() * 26;
    const w = half + walk;
    let end: Mouth | null = null;
    const S = 3;
    while (len < long) {
      const [dx, dz] = [Math.sin(a), Math.cos(a)];
      const [nx, nz] = [x + dx * S, z + dz * S];
      const out = len + S - start;
      if (out > 4) {
        if (grade([x, z], [nx, nz]) > 0.42) break;
        // Not into a ramp or too low a deck.
        if (headroom(nx, nz, w + 3) < 6.4) break;
        // Behind an expressway's barriers nobody sees a street, and past them highwaySides.ts builds.
        if (deck?.screened(nx, nz) && nearest(nx, nz, 70, high).i < 0) break;
        // Another stretch of the road?
        const m = offWall(nx, nz);
        const free = Math.min(w + 9, out * 0.42);
        if (m < free) {
          // Straight on into it, if that is a proper junction.
          let t = 0;
          let hit = -1;
          for (; t < 30 && hit < 0; t += 1) {
            const k = nearest(nx + dx * t, nz + dz * t, 40, on);
            if (k.i >= 0 && k.d < 1.5) hit = k.i;
          }
          const ok = hit > 24 && hit < n - 24 && Math.abs(hit - (origin?.i ?? -999)) > 70 && Math.abs(dx * road.dxs[hit] + dz * road.dzs[hit]) < 0.72 && Math.abs(turn(hit, 14)) < 0.012 && !byRamp(hit, 34) && r() < through;
          const s = (Math.sign(-dx * -road.dzs[Math.max(0, hit)] - dz * road.dxs[Math.max(0, hit)]) || 1) as -1 | 1;
          if (ok && !nearMouth(hit, s, 24)) {
            const e: Pt = [nx + dx * t, nz + dz * t];
            pts.push(e);
            const total = streetLine(pts);
            end = { i: hit, side: s, d: total[total.length - 1] - side(s)[hit] / Math.max(0.5, Math.abs(dx * road.dzs[hit] - dz * road.dxs[hit])), way: -1 };
            len = 1e9;
            break;
          }
          break;
        }
        // Another street: up to it, if it comes at a wide angle; else stop short.
        let stop = false;
        for (const o of streets) {
          const q = toStreet(o, nx, nz);
          const least = w + o.half + o.walk;
          // (Those it moves away from are its own beginning.)
          if (q.d > least + 9 || (q.d > toStreet(o, x, z).d - 1 && (q.d > least + 2 || out < 20))) continue;
          const c = onStreet(o, q.along);
          const cross = Math.abs(c.dx * dz - c.dz * dx);
          if (cross > 0.7) {
            // (Its middle line, straight ahead.)
            const t = ((c.x - nx) * -c.dz + (c.z - nz) * c.dx) / (dx * -c.dz + dz * c.dx || 1);
            const e: Pt = [nx + dx * t, nz + dz * t];
            if (t > 0 && t < 40 && toStreet(o, e[0], e[1]).d < 1 && offWall(e[0], e[1]) > w + 6) {
              pts.push(e);
              len = 1e9;
            }
          }
          stop = true;
          break;
        }
        if (stop) break;
        if (taken.near(box(nx, nz, dx, dz, w, 2)).size && [...taken.near(box(nx, nz, dx, dz, w, 2))].some((e) => e.v === 'site' && gap(e.p, box(nx, nz, dx, dz, w, 2)) < 6)) break;
      }
      [x, z] = [nx, nz];
      len += S;
      if (out > bend && long - len > 14) {
        // A kink: the far end is out of sight.
        pts.push([x, z]);
        a += ((r() < 0.5 ? -1 : 1) * (9 + r() * 17) * Math.PI) / 180;
        bend = out + 28 + r() * 30;
      }
    }
    if (len < 1e9) {
      const last = pts[pts.length - 1];
      // (Stopped by something ahead: a house must fit in at the end.)
      if (Math.hypot(x - last[0], z - last[1]) > 6) pts.push([x, z]);
      if (len - start < 17 || pts.length < 2) return null;
    }
    const s: CityStreet = { pts, at: streetLine(pts), half, walk, mouths: [], stairs: [], district };
    if (origin) s.mouths.push({ i: origin.i, side: origin.side, d: origin.d, way: 1 });
    if (end) {
      s.mouths.push(end);
      mouths[end.side].push(end.i);
    }
    streets.push(s);
    return s;
  };

  const span = (r: () => number, v: [number, number]) => lerp(v[0], v[1], r());
  const RAD = Math.PI / 180;
  /** A street off the driven road at sample i, `skew` radians off square. */
  const branch = (i: number, s: -1 | 1, skew: number, long: number, half: number, r: () => number): CityStreet | null => {
    const out = Math.atan2(-road.dzs[i] * s, road.dxs[i] * s) + skew;
    const d = side(s)[i] / Math.max(0.35, Math.cos(skew));
    const st = lay([road.xs[i], road.zs[i]], out, long + d, half, half > 2.6 ? 1.8 : 1.1, districts[i], { i, side: s, d }, r);
    if (st) mouths[s].push(i);
    return st;
  };
  // Where the road turns off, the street it leaves goes on: a corner if it turns sharply, else a fork.
  const bends: { a: number; b: number; dir: number; by: number }[] = [];
  for (let i = 0; i < n; i++) {
    if (on(i) || Math.abs(turn(i, 1)) < 1 / 75) continue;
    let b = i;
    while (b + 1 < n && !on(b + 1) && Math.abs(turn(b + 1, 1)) >= 1 / 75) b++;
    const by = heads[b] - heads[i];
    if (Math.abs(by) > 20 * RAD) bends.push({ a: i, b, dir: by < 0 ? 1 : -1, by: Math.abs(by) });
    i = b;
  }
  for (const c of bends) {
    const r = own;
    const [q1, q2, q3] = [r(), r(), r()];
    const outer = (c.dir > 0 ? -1 : 1) as -1 | 1;
    const D = districts[c.a];
    if (byRamp(c.a, 30) || byRamp(c.b, 30) || c.a < 24 || c.b > n - 24 || D === 'upper') continue;
    const half = Math.min(road.hw[Math.max(0, c.a - 6)], span(r, RULES[D].half) * 1.15);
    // (It leaves the wall line further on, the wider the bend.)
    const along = (from: number, a: number, ok: boolean) => {
      if (!ok) return;
      const [dx, dz] = [Math.sin(a), Math.cos(a)];
      const [x, z] = [road.xs[from], road.zs[from]];
      let d = 4;
      while (d < 60 && offWall(x + dx * d, z + dz * d) < 0.4) d += 0.5;
      const m = nearest(x + dx * d, z + dz * d, 40, on).i;
      if (d >= 60 || nearMouth(m, outer, 20)) return;
      const st = lay([x, z], a, d + 46 + q3 * 60, half, half > 2.6 ? 1.8 : 1.1, D, { i: m, side: outer, d }, r);
      if (st) mouths[outer].push(m);
    };
    along(c.a, heads[c.a], c.by > 24 * RAD && q1 < 0.85);
    along(c.b, heads[c.b] + Math.PI, c.by > 60 * RAD && q2 < 0.55);
  }
  // On beyond both ends of the driven road, bending out of sight.
  for (const [i, a] of [[0, heads[0] + Math.PI], [n - 1, heads[n - 1]]]) if (!on(i)) lay([road.xs[i], road.zs[i]], a, 100, road.hw[i], 2, districts[i], null, own, 0, walls.left[i] + 2);
  // Along the road, side by side.
  for (const [pa, pb] of parts)
    for (const s of [-1, 1] as const) {
      const r = own;
      for (let i = pa + 14 + Math.floor(r() * 26); i < pb - 14; ) {
        const R = RULES[districts[i]];
        const skew = (r() * 2 - 1) * R.skew * RAD;
        const [q, half, long] = [r(), span(r, R.half), r()];
        // The angle seen from the wall line, not from the middle of a bend.
        if (Math.abs(turn(i, 10)) < 1 / 45 && !nearMouth(i, s, 26) && !byRamp(i, 34) && i > 20 && i < n - 20) {
          const st = branch(i, s, skew, q < 0.32 ? 20 + long * 14 : 48 + long * 66, half, r);
          if (st) {
            // Straight over, now and then: a real crossing.
            const o = -s as -1 | 1;
            if (r() < 0.3 && !nearMouth(i, o, 26)) branch(i, o, skew, 40 + r() * 50, half, r);
            i += Math.round(span(r, R.every));
            continue;
          }
        }
        i += 9;
      }
    }
  // Under the deck they cross from side to side.
  if (deck)
    for (const e of deck.parts)
      for (let i = e.a + 60; i < e.b - 40; i += 52 + Math.floor(own() * 36)) {
        const skew = (own() * 2 - 1) * 26 * RAD;
        if (high(i)) continue;
        const half = 2.6 + own() * 1.9;
        for (const s of [-1, 1] as const) lay([road.xs[i], road.zs[i]], Math.atan2(-road.dzs[i] * s, road.dxs[i] * s) + skew, 80 + own() * 60, half, 1.8, 'neon', null, own);
      }
  // And across the longer ones, further in.
  for (const s of [...streets]) {
    const L = s.at[s.at.length - 1];
    const d0 = s.mouths[0]?.d ?? 0;
    const d = d0 + 34 + own() * 22;
    const [q, k] = [own(), own()];
    if (L < d + 12 || q > 0.6) continue;
    const p = onStreet(s, d);
    if (offWall(p.x, p.z) < 30) continue;
    const a = Math.atan2(p.dx, p.dz) + (90 + (k - 0.5) * 34) * RAD;
    const half = 1.7 + own() * 1.2;
    const D = s.district;
    for (const w of q < 0.3 ? [0, Math.PI] : [k < 0.5 ? 0 : Math.PI]) lay([p.x, p.z], a + w, 26 + own() * 40, half, 1.1, D, null, own, 0.25);
  }
  const KEEP = 0.02;
  const lane = (s: CityStreet) => {
    const w = s.half + s.walk;
    for (let k = 1; k < s.pts.length; k++) {
      const [a, b] = [s.pts[k - 1], s.pts[k]];
      const l = s.at[k] - s.at[k - 1];
      const [dx, dz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      // (Round a kink the two pieces overlap as far as the outer corner.)
      const more = (m: number): number => {
        const [p, q] = [s.pts[m - 1], s.pts[m + 1]];
        if (!p || !q) return 0;
        const [u, v] = [Math.atan2(s.pts[m][0] - p[0], s.pts[m][1] - p[1]), Math.atan2(q[0] - s.pts[m][0], q[1] - s.pts[m][1])];
        return w * Math.tan(Math.abs(Math.atan2(Math.sin(v - u), Math.cos(v - u))) / 2);
      };
      const [e0, e1] = [more(k - 1), more(k)];
      const m = (l + e1 - e0) / 2;
      taken.add(box(a[0] + dx * m, a[1] + dz * m, dx, dz, w - KEEP, (l + e0 + e1) / 2), 'street');
    }
  };
  streets.forEach(lane);

  // ---------------------------------------------------------------- lots
  const r = stream(seed, LOT_SALT);
  const lots: CityLot[] = [];
  const squares: CitySquare[] = [];
  const level = (p: Shape): { y: number; lo: number } => {
    let [hi, lo, any] = [-Infinity, Infinity, -Infinity];
    const c = centre(p);
    for (const e of edges(p))
      for (let u = -1; u <= 1.001; u += 0.5) {
        const [x, z] = [e.x + e.nz * u * e.half, e.z - e.nx * u * e.half];
        for (const f of [0, 0.5]) {
          const h = ground(lerp(x, c[0], f), lerp(z, c[1], f));
          lo = Math.min(lo, h);
          any = Math.max(any, h);
          if (e.t === FRONT && !f) hi = Math.max(hi, h);
        }
      }
    return { y: Number.isFinite(hi) ? hi : any, lo };
  };
  /** The box inside a shape, square to (fx, fz). */
  const within = (p: Shape, fx: number, fz: number): { x: number; z: number; hx: number; hz: number } => {
    const [cx, cz] = centre(p);
    // Grown from the middle, a side at a time.
    const lim = [0.5, 0.5, 0.5, 0.5];
    const inside = () => {
      const [l, rr, f, b] = lim;
      return [[-l, f], [rr, f], [-l, -b], [rr, -b]].every(([u, o]) => off(p, cx + fx * o + fz * u, cz + fz * o - fx * u) < 0.02);
    };
    if (!inside()) return { x: cx, z: cz, hx: 0.4, hz: 0.4 };
    for (const step of [2, 0.5, 0.15]) {
      const open = [true, true, true, true];
      while (open.some(Boolean))
        for (let k = 0; k < 4; k++) {
          if (!open[k]) continue;
          lim[k] += step;
          if (lim[k] < 40 && inside()) continue;
          lim[k] -= step;
          open[k] = false;
        }
    }
    const [u, o] = [(lim[1] - lim[0]) / 2, (lim[2] - lim[3]) / 2];
    return { x: cx + fx * o + fz * u, z: cz + fz * o - fx * u, hx: (lim[0] + lim[1]) / 2, hz: (lim[2] + lim[3]) / 2 };
  };
  /** `front`: the stretch of the driven road (samples) it fronts, if it does. */
  const put = (p: Shape, fx: number, fz: number, district: District, i: number, front: [number, number] | null, back: boolean): CityLot | null => {
    const s = Math.floor(r() * 1e6);
    const [roll, tall] = [r(), r()];
    const full = area(p);
    let q = p;
    let low = false;
    let h = 24;
    const cutBy = (skipDeck: boolean): Shape => {
      let c = p;
      for (let k = 0; k < 24; k++) {
        const hit: { p: Shape }[] = taken.hits(c).filter((e) => !skipDeck || e.v !== 'deck');
        hit.push(...whole.hits(c).filter((e) => !front || e.v + 3 < front[0] || e.v > front[1]));
        if (!hit.length) return c;
        c = carve(c, hit[0].p, 0.01);
        if (c.length < 3 || area(c) < 12) return [];
      }
      return [];
    };
    q = cutBy(false);
    if (q.length < 3 || (area(q) < full * 0.55 && deck)) {
      const u = deck ? cutBy(true) : [];
      let room = Infinity;
      if (u.length) for (const e of edges(u)) for (const f of [0, 0.5, 1]) room = Math.min(room, headroom(lerp(e.x, centre(u)[0], f), lerp(e.z, centre(u)[1], f), 2 + DECK_CLEAR));
      if (u.length && room >= LOW + 3 && room < 1e3 && roll > 0.45) [q, low, h] = [u, true, 3 + tall * (LOW - 3)];
    }
    if (q.length < 3 || area(q) < (district === 'old' ? 18 : back ? 90 : 24)) return null;
    // (Too thin to be a house.)
    const b = within(q, fx, fz);
    if (Math.min(b.hx, b.hz) < 1.4) return null;
    const lot: CityLot = { pts: q, ...b, fx, fz, h, ...level(q), front: !!front && q.some((c) => c.t === FRONT), low, seed: s, district, i, back };
    lots.push(lot);
    taken.add(q, 'lot');
    return lot;
  };
  /** The ground behind a front from P0 to P1 (left to right seen from the street), its sides running back along d0 and d1. */
  const plot = (P0: Pt, P1: Pt, d0: Pt, d1: Pt, deep: number): Shape => {
    const l = Math.hypot(P1[0] - P0[0], P1[1] - P0[1]) || 1;
    const [ux, uz] = [(P1[0] - P0[0]) / l, (P1[1] - P0[1]) / l];
    const [nx, nz] = [-uz, ux];
    const m: Pt = [(P0[0] + P1[0]) / 2, (P0[1] + P1[1]) / 2];
    let p = box(m[0] - (nx * deep) / 2, m[1] - (nz * deep) / 2, nx, nz, l / 2 + deep * 1.6, deep / 2);
    // (A side running back along d has its outside to the left of d for P0, to the right for P1.)
    const out = (P: Pt, d: Pt, s: number) => {
      let [ox, oz] = [-d[1], d[0]];
      if ((ox * ux + oz * uz) * s < 0) [ox, oz] = [-ox, -oz];
      if (p.length) p = clip(p, P[0], P[1], ox, oz);
    };
    out(P0, d0, -1);
    out(P1, d1, 1);
    return p;
  };
  /** Cuts the corner at one end of a lot's front off. */
  const cutCorner = (p: Shape, P: Pt, wide: number): Shape => {
    const k = p.findIndex((c) => Math.hypot(c.x - P[0], c.z - P[1]) < 0.05);
    if (k < 0) return p;
    const [a, b, c] = [p[(k + p.length - 1) % p.length], p[k], p[(k + 1) % p.length]];
    const u = [a.x - b.x, a.z - b.z];
    const v = [c.x - b.x, c.z - b.z];
    const [lu, lv] = [Math.hypot(u[0], u[1]), Math.hypot(v[0], v[1])];
    let [bx, bz] = [u[0] / lu + v[0] / lv, u[1] / lu + v[1] / lv];
    const lb = Math.hypot(bx, bz) || 1;
    [bx, bz] = [bx / lb, bz / lb];
    const cos = (bx * v[0] + bz * v[1]) / lv;
    // So deep in that the cut is `wide`, but not more than half of either side.
    const deep = Math.min((wide / 2 / Math.sqrt(Math.max(0.02, 1 - cos * cos))) * cos, Math.min(lu, lv) * 0.5 * cos);
    return clip(p, b.x + bx * deep, b.z + bz * deep, -bx, -bz);
  };

  for (const [pa, pb] of parts)
    for (const s of [-1, 1] as const) {
      // What of the wall line is open: where a street comes out, a site, and past the closed ends.
      // (A ramp's foot gets some air, and no awnings where the pavement runs out.)
      let lo = Math.max(pa + (pa > 0 ? RAMP_AIR : 0), walls.from);
      let hi = Math.min(pb - (pb < n - 1 ? RAMP_AIR : 0), walls.to);
      const tightAt = (i: number) => side(s)[i] - road.hw[i] < 1.3;
      if (pa > 0) while (lo < hi && tightAt(lo)) lo++;
      if (pb < n - 1) while (lo < hi && tightAt(hi)) hi--;
      const free = (t: number): boolean => {
        const [x, z] = wallAt(t, s, 0.12);
        return !taken.at(x, z).some((e) => (e.v === 'street' || e.v === 'site') && off(e.p, x, z) < 0);
      };
      const fronts: [number, number][] = [];
      for (let t = lo; t < hi; t += 0.5) {
        if (!free(t)) continue;
        const a = t;
        while (t < hi && free(t)) t += 0.5;
        // To the centimetre: where the street's own building line meets the wall line.
        const edge = (inside: number, outside: number) => {
          for (let k = 0; k < 9; k++) {
            const m = (inside + outside) / 2;
            if (free(m)) inside = m;
            else outside = m;
          }
          return inside;
        };
        fronts.push([a > lo ? edge(a, a - 0.5) : a, t < hi ? edge(t - 0.5, Math.min(hi, t)) : hi]);
      }
      for (const [f0, f1] of fronts) {
        if (f1 - f0 < 2) continue;
        // Seen from the road, side +1 runs the other way round than side -1: P0 is the left end from outside.
        const back = (t: number): Pt => {
          const [a, b] = [wallAt(Math.max(f0, t - 0.8), s), wallAt(Math.min(f1, t + 0.8), s)];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          return [(-(b[1] - a[1]) / l) * s, ((b[0] - a[0]) / l) * s];
        };
        /** At a street's mouth the side of the house runs along that street. */
        const ending = (t: number, way: number): Pt | null => {
          const [x, z] = wallAt(t + way * 0.2, s, 0.3);
          for (const st of streets) {
            const q = toStreet(st, x, z);
            if (q.d > st.half + st.walk + 0.1) continue;
            const c = onStreet(st, q.along);
            const b = back(t);
            const k = Math.sign(c.dx * b[0] + c.dz * b[1]) || 1;
            return [c.dx * k, c.dz * k];
          }
          return null;
        };
        const E0 = ending(f0, -1);
        const E1 = ending(f1, 1);
        let t = f0;
        let d0 = E0 ?? back(f0);
        let set = 0; // metres left of a small square, and how far back its fronts stand
        let deepSet = 0;
        while (t < f1 - 1.2) {
          const i = Math.round(clamp(t + 6, f0, f1));
          // (District edges blend: a lot may take after its neighbour half a block on. Old quarters begin where they begin.)
          const jump = Math.round((r() - 0.5) * 44);
          const j = clamp(i + jump, Math.ceil(pa), Math.floor(pb));
          const D = districts[i] === 'old' || districts[j] === 'old' ? districts[i] : districts[j];
          const R = RULES[D];
          let want = span(r, R.wide);
          let deep = span(r, R.deep);
          const cutRoll = r();
          const squareRoll = r();
          // Inside a tight bend one house takes the whole corner.
          const inner = (k: number) => turn(Math.round(k), 3) * -s > 1 / 34;
          let tight = -1;
          for (let k = t; k < Math.min(f1, t + want + 4); k += 1) if (inner(k)) {
            tight = k;
            break;
          }
          if (tight >= 0) {
            let e = tight;
            while (e < f1 && inner(e)) e += 1;
            const by = Math.abs(heads[Math.min(n - 1, Math.round(e))] - heads[Math.round(tight)]);
            const arm = D === 'old' ? 4 : 7;
            const [k0, k1] = [Math.max(t, tight - arm), Math.min(f1, e + arm)];
            if (by > 24 * RAD && k0 - t > (D === 'old' ? 4 : 6)) want = Math.min(want, k0 - t);
            else if (by > 24 * RAD) {
              const ring: Pt[] = [];
              const seen: number[] = [];
              // From end to end in facets a shop wide or more, or by what it turns.
              let len = 0;
              for (let k = t; k < k1; k += 0.5) {
                const [a, b] = [wallAt(k, s), wallAt(Math.min(k1, k + 0.5), s)];
                len += Math.hypot(b[0] - a[0], b[1] - a[1]);
              }
              const facets = Math.max(2, Math.min(9, Math.round(len / 3.1)));
              let sum = 0;
              for (let k = t; k <= k1 + 1e-6; k += 0.25) {
                const [a, b] = [wallAt(k, s), wallAt(Math.min(k1, k + 0.25), s)];
                if (sum >= (seen.length * len) / facets - 1e-6) seen.push(k);
                sum += Math.hypot(b[0] - a[0], b[1] - a[1]);
              }
              if (k1 - seen[seen.length - 1] < 0.8) seen.pop();
              seen.push(k1);
              for (const k of seen) ring.push(wallAt(k, s));
              const b0 = E0 && t <= f0 + 0.01 ? d0 : back(t);
              const b1 = E1 && k1 >= f1 - 0.01 ? E1 : back(k1);
              // How far its sides may run before they meet.
              const [A, B] = [ring[0], ring[ring.length - 1]];
              const det = b0[0] * -b1[1] + b1[0] * b0[1];
              let run = deep;
              if (Math.abs(det) > 1e-3) {
                const meet = ((B[0] - A[0]) * -b1[1] + b1[0] * (B[1] - A[1])) / det;
                const meet2 = (b0[0] * (B[1] - A[1]) - b0[1] * (B[0] - A[0])) / det;
                if (meet > 0 && meet2 > 0) run = Math.min(run, Math.min(meet, meet2) * 0.96);
              }
              const p = hull([...ring, [A[0] + b0[0] * run, A[1] + b0[1] * run], [B[0] + b1[0] * run, B[1] + b1[1] * run]]);
              // All its facets are fronts.
              for (const c of p) if (ring.slice(0, -1).some((q, k) => Math.hypot(...(s > 0 ? [ring[k + 1][0] - c.x, ring[k + 1][1] - c.z] : [q[0] - c.x, q[1] - c.z]) as Pt) < 0.02)) c.t = FRONT;
              const m = back((t + k1) / 2);
              if (p.length > 2) put(p, -m[0], -m[1], D, Math.round((t + k1) / 2), [t, k1], false);
              t = k1;
              d0 = b1;
              continue;
            }
          }
          if (set <= 0 && squareRoll < R.square && f1 - t > 34 && Math.abs(turn(i, 12)) < 1 / 90) {
            set = 16 + r() * 10;
            deepSet = 8 + r() * 5;
          }
          // Not further than the wall line turns, or a flat front would leave it.
          const rest = f1 - t;
          if (rest - want < R.wide[0] * 0.75) want = rest > R.wide[1] * 1.35 ? rest / 2 : rest;
          let e = t;
          const h0 = back(t + 0.2);
          while (e < Math.min(f1, t + want)) {
            const b = back(Math.min(f1, e + 0.5));
            const by = Math.abs(b[0] * h0[1] - b[1] * h0[0]);
            if (e - t > 3.2 && (by > 0.14 || by * (e + 0.5 - t) > 1.6)) break; // (0.2 m from the line in its middle)
            e = Math.min(f1, e + 0.5);
          }
          if (f1 - e < 2.2) e = f1;
          const d1 = e >= f1 && E1 ? E1 : back(e);
          const [A, B] = [wallAt(t, s, set > 0 ? deepSet : 0), wallAt(e, s, set > 0 ? deepSet : 0)];
          const [P0, P1, q0, q1] = s > 0 ? [B, A, d1, d0] : [A, B, d0, d1];
          if (D === 'old') deep = Math.min(deep, 12.5);
          let p = plot(P0, P1, q0, q1, deep);
          if (p.length > 2 && set <= 0) {
            const angle = (P: Pt, d: Pt, w: number) => ((P1[0] - P0[0]) * d[0] + (P1[1] - P0[1]) * d[1]) * w / (Math.hypot(P1[0] - P0[0], P1[1] - P0[1]) || 1);
            for (const [ok, P, d, w] of [[t <= f0 && !!E0, s > 0 ? P1 : P0, d0, s > 0 ? -1 : 1], [e >= f1 && !!E1, s > 0 ? P0 : P1, d1, s > 0 ? 1 : -1]] as const) {
              if (!ok) continue;
              const c = angle(P, d, w);
              if (c > 0.35) p = cutCorner(p, P, 3.4);
              else if (cutRoll < R.cut && e - t > 9) p = cutCorner(p, P, 2.8);
            }
          }
          const f: Pt = [-(P1[1] - P0[1]), P1[0] - P0[0]];
          const l = Math.hypot(f[0], f[1]) || 1;
          if (p.length > 2) put(p, f[0] / l, f[1] / l, D, i, set <= 0 ? [t, e] : null, false);
          if (set > 0) {
            const sq = hull([wallAt(t, s), wallAt(e, s), A, B]);
            if (sq.length > 2) {
              squares.push({ pts: sq, i, side: s });
              taken.add(inset2(sq), 'square');
            }
            set -= e - t;
          }
          t = e;
          d0 = d1;
        }
      }
    }

  // Along the side streets, from the corner house on; and one across each blind end.
  for (const s of streets) {
    const L = s.at[s.at.length - 1];
    const D = s.district;
    const R = RULES[D];
    const w = s.half + s.walk;
    const near = (d: number) => {
      const p = onStreet(s, d);
      return nearest(p.x, p.z, 60, () => false);
    };
    if (D !== 'upper')
      for (const o of [-1, 1])
        for (let d = 0; d < L - 3; ) {
          const p = onStreet(s, d, o * (w + 0.6));
          if (taken.at(p.x, p.z).some((e) => off(e.p, p.x, p.z) < 0.3)) {
            d += 1;
            continue;
          }
          const wide = Math.min(span(r, R.wide) * 0.9, L - d + 2);
          const [a, b] = [onStreet(s, d + 0.02, o * w), onStreet(s, d + wide - 0.02, o * w)];
          const n0: Pt = [-a.dz * o, a.dx * o];
          const n1: Pt = [-b.dz * o, b.dx * o];
          // (On the right of a street its fronts run the other way.)
          const [P0, P1, d0, d1] = o > 0 ? ([[b.x, b.z], [a.x, a.z], n1, n0] as const) : ([[a.x, a.z], [b.x, b.z], n0, n1] as const);
          const q = plot([...P0], [...P1], [...d0], [...d1], span(r, R.deep) * 0.85);
          const f: Pt = [-(P1[1] - P0[1]), P1[0] - P0[0]];
          const l = Math.hypot(f[0], f[1]) || 1;
          if (q.length > 2) put(q, f[0] / l, f[1] / l, D, Math.max(0, near(d).i), null, false);
          d += wide;
        }
    for (const [d, sign] of [[0, -1], [L, 1]] as const) {
      const e = onStreet(s, d);
      if (s.mouths.some((m) => Math.abs(m.d - d) < 25 && (m.way > 0) === (sign < 0))) continue;
      const wide = w + 4;
      const deep = span(r, R.deep) / 2;
      const p = box(e.x + e.dx * sign * (deep + 0.05), e.z + e.dz * sign * (deep + 0.05), -e.dx * sign, -e.dz * sign, wide, deep);
      if (taken.at(e.x + e.dx * sign, e.z + e.dz * sign).some((t) => t.v !== 'lot' && off(t.p, e.x + e.dx * sign, e.z + e.dz * sign) < 0)) continue;
      put(p, -e.dx * sign, -e.dz * sign, D, Math.max(0, near(d).i), null, false);
    }
  }

  // Behind all that, whatever fits: seen over low roofs, down gaps and from the deck, or taken out again (citySight.ts).
  const fr = stream(seed, FILL_SALT);
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < n; i++) [x0, x1, z0, z1] = [Math.min(x0, road.xs[i]), Math.max(x1, road.xs[i]), Math.min(z0, road.zs[i]), Math.max(z1, road.zs[i])];
  const GRID = 25;
  for (let x = x0 - FILL_REACH; x < x1 + FILL_REACH; x += GRID)
    for (let z = z0 - FILL_REACH; z < z1 + FILL_REACH; z += GRID) {
      const [q0, q1, q2, q3] = [fr(), fr(), fr(), fr()];
      const [cx, cz] = [x + (q0 - 0.5) * 9, z + (q1 - 0.5) * 9];
      const m = nearest(cx, cz, FILL_REACH, high);
      if (m.i < 0 || m.d > FILL_REACH) continue;
      const [fx, fz] = [(road.xs[m.i] - cx) / m.d, (road.zs[m.i] - cz) / m.d];
      const old = districts[m.i] === 'old' && !on(m.i) && m.d < 44;
      put(box(cx, cz, fx, fz, old ? 4 + q2 * 2 : 8.5 + q2 * 4, old ? 5 : 8 + q3 * 4), fx, fz, districts[m.i], m.i, null, true);
    }

  return { streets, lots, sites, squares, taken };
}

/** Moves the walls onto the fronts as they came out; per side (left, right) and sample: does a front stand there? */
export function fitWalls(road: NetRoad, on: (i: number) => boolean, walls: RoadWalls, lots: CityLot[]): [Uint8Array, Uint8Array] {
  const n = road.length;
  const near = new Places<CityLot>();
  for (const l of lots) if (l.front) near.add(l.pts, l);
  const covered: [Uint8Array, Uint8Array] = [new Uint8Array(n), new Uint8Array(n)];
  for (const s of [-1, 1] as const) {
    const W = s < 0 ? walls.left : walls.right;
    const c = covered[s < 0 ? 0 : 1];
    const had = W.slice();
    for (let i = walls.from; i <= walls.to; i++) {
      if (on(i)) continue;
      const [ox, oz] = [-road.dzs[i] * s, road.dxs[i] * s];
      for (const { v: l } of near.at(road.xs[i] + ox * (had[i] + 0.3), road.zs[i] + oz * (had[i] + 0.3)))
        for (const e of edges(l.pts)) {
          const k = ox * e.nx + oz * e.nz;
          // (Where a front was cut back at its end, that cut is a front too.)
          if (k > (e.t === FRONT ? -0.3 : -0.9)) continue;
          const d = ((e.x - road.xs[i]) * e.nx + (e.z - road.zs[i]) * e.nz) / k;
          const u = (road.xs[i] + ox * d - e.x) * e.nz - (road.zs[i] + oz * d - e.z) * e.nx;
          if (Math.abs(u) > e.half + 0.02 || Math.abs(d - had[i]) > 0.6) continue;
          W[i] = c[i] ? Math.min(W[i], d) : d;
          c[i] = 1;
        }
    }
    // No step in the wall for a car to catch on.
    for (let i = walls.from + 1; i <= walls.to; i++) W[i] = Math.min(W[i], W[i - 1] + MOST_STEP);
    for (let i = walls.to - 1; i >= walls.from; i--) W[i] = Math.min(W[i], W[i + 1] + MOST_STEP);
  }
  return covered;
}

/** A square's shape a little smaller, so that the houses round it are not cut. */
function inset2(p: Shape): Shape {
  const [x, z] = centre(p);
  return p.map((c) => ({ ...c, x: lerp(c.x, x, 0.04), z: lerp(c.z, z, 0.04) }));
}
