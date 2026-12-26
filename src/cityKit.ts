// The megacity kit's plan: what stands on the lots cityBlocks.ts laid out, and
// what stands round them. Plain data without meshes, so scripts can check it:
// buildings (`parts`), signs, closures of side streets, parked vehicles, lamps,
// poles, small things the car can knock over, crossings. cityHouses.ts and
// cityProps.ts draw it.
//
// Rules kept here: a front stays on the wall line, nothing on a `low` lot is
// taller than the lot allows, signs over the road leave SIGN_CLEAR m free, and
// nothing solid stands between the walls the car drives in. Rolls come from
// the kit's own stream, never the plan's.

import { ART, type City } from './cityArt';
import type { CityLot, CityPlan, CityStreet, District } from './cityBlocks';
import { FRONT, Places, area, box, centre, clip, edges, gap, inset, off, type Pt, type Shape } from './cityShape';
import { SITES, onSite } from './cityOld';
import { scrambleHouses, sightTo, wallsOf } from './cityLandmarks';
import { look, type Screen } from './citySight';
import { onStreet, toStreet } from './cityStreets';
import type { DeckLayer, RoadWalls } from './expressway';
import { clamp, lerp, stream } from './noise';

const KIT_SALT = 0xc2a7;

/** Free height under anything that hangs over the road, and over the pavement (m). */
export const SIGN_CLEAR = 5.2;
export const WALK_CLEAR = 2.5;
/** Awnings, blade signs and lamps reach at most this far out from the wall line, above WALK_CLEAR. */
export const AWNING = 1.15;
/** Ground floor height. */
export const GROUND = 4;

/** tonglau, slab: Hong Kong homes, old and low / long and tall. pencil, mansion: Tokyo's narrow bar and
 *  shop buildings / homes with balconies. terrace: a retaining wall with trees on it. low: sheds under the deck.
 *  old: a wooden house of the old quarters, garden: an earthen wall with trees behind it (cityOld.ts).
 *  villa: a white house over its garden wall. woods: forest, held back by a low stone wall along the road. */
export type Kind = 'tonglau' | 'slab' | 'pencil' | 'mansion' | 'office' | 'tower' | 'terrace' | 'low' | 'old' | 'garden' | 'villa' | 'woods';

type Mix = [Kind, number][];
/** What stands along the streets of each district. For a new mix, change its line. */
const MIX: Record<District, Mix> = {
  avenue: [['office', 0.42], ['tower', 0.2], ['mansion', 0.16], ['pencil', 0.22]],
  neon: [['pencil', 0.64], ['mansion', 0.12], ['office', 0.14], ['tower', 0.1]],
  lanes: [['pencil', 0.74], ['mansion', 0.26]],
  old: [['old', 0.86], ['garden', 0.14]],
  tram: [['tonglau', 0.4], ['slab', 0.22], ['office', 0.26], ['tower', 0.12]],
  market: [['tonglau', 0.78], ['slab', 0.22]],
  canyon: [['slab', 0.6], ['tonglau', 0.28], ['office', 0.12]],
  terraces: [['tonglau', 0.42], ['terrace', 0.24], ['slab', 0.2], ['villa', 0.14]],
  upper: [['woods', 0.58], ['villa', 0.24], ['terrace', 0.18]],
};
/** What rises behind them, seen over low roofs and down the gaps. */
const BEHIND: Record<City, Mix> = {
  tokyo: [['office', 0.4], ['mansion', 0.2], ['tower', 0.4]],
  hongkong: [['slab', 0.62], ['tower', 0.38]],
};
const BIG = new Set<Kind>(['tower', 'office', 'slab', 'mansion']);
const choose = (m: Mix, q: number): Kind => {
  let t = q * m.reduce((a, [, w]) => a + w, 0);
  for (const [k, w] of m) if ((t -= w) <= 0) return k;
  return m[0][0];
};

export interface Face {
  /** Its middle, the way it looks, and half its length. */
  x: number;
  z: number;
  nx: number;
  nz: number;
  half: number;
  /** Noted FRONT: on the street the house belongs to. */
  t: number;
  /** What it looks at: the driven road (it stands on the wall line), a side street, or a neighbour. */
  role: 'road' | 'street' | 'blind';
  /** The driven road or the deck comes this near to it (m). */
  near: number;
  /** Can it be seen from the road, and from what height (in the world) up? */
  seen: boolean;
  under: number;
}

export interface CityPart {
  /** Its walls on the map (cityShape.ts). */
  pts: Shape;
  /** The box inside it, square to its front: middle, the way the front looks, half width and half depth. */
  x: number;
  z: number;
  fx: number;
  fz: number;
  hx: number;
  hz: number;
  /** Ground floor level, and the lowest ground it reaches down to. */
  y: number;
  lo: number;
  /** Top of its walls over `y` (roof parts may stand up to 6 m higher, but not on `low`). */
  h: number;
  kind: Kind;
  seed: number;
  front: boolean;
  low: boolean;
  district: District;
  /** 0: full street level; 1: plain floors and painted shops; 2: a flat box far off. */
  lod: 0 | 1 | 2;
  /** One for each side of `pts`, in order. */
  faces: Face[];
  /** Its roof can be seen. */
  roof: boolean;
  /** The whole ground it stands on, where that is more than its walls (old, villa). */
  yard: Shape | null;
}

export interface CitySign {
  /** Its middle, the way out from its wall, and how far out it reaches [from, to] (m). */
  x: number;
  z: number;
  nx: number;
  nz: number;
  out: [number, number];
  /** Where it is fixed to the wall. */
  wx: number;
  wz: number;
  y0: number;
  y1: number;
  art: 'blade' | 'flat';
  k: number;
  /** Hangs over the road itself (not just the pavement): nearest road sample. */
  over: boolean;
  i: number;
}

export type VehicleModel = 'cab' | 'minibus' | 'van' | 'lightVan' | 'pickup';
export interface CityVehicle {
  x: number;
  z: number;
  y: number;
  rot: number;
  /** Rise of the ground per metre along world x and z. */
  gx: number;
  gz: number;
  model: VehicleModel;
  seed: number;
}

export interface Closure {
  side: -1 | 1;
  a: number;
  b: number;
  /** 'mouth': a side street joins here; 'gap': the wall line runs a little in front of the houses. */
  at: 'mouth' | 'gap' | 'corner';
  look: number;
  /** Its middle, the way out, and half the street's width (mouths). */
  x: number;
  z: number;
  nx: number;
  nz: number;
  half: number;
  district: District;
}

export type SmallKind = 'cone' | 'crates' | 'aboard' | 'plant' | 'bags' | 'stools';
export const SMALL: SmallKind[] = ['cone', 'crates', 'aboard', 'plant', 'bags', 'stools'];
export interface SmallThing {
  kind: SmallKind;
  x: number;
  y: number;
  z: number;
  rot: number;
}

export interface CityLamp {
  x: number;
  y: number;
  z: number;
  /** The way its arm reaches (unit), how far, and how high. */
  dx: number;
  dz: number;
  arm: number;
  h: number;
  /** Fixed to a wall instead of a post. */
  wall: boolean;
}

/** A lit billboard standing just off a facade. */
export interface CityScreen {
  /** Its middle on the wall, the way it looks, half its width, bottom and top. */
  x: number;
  z: number;
  nx: number;
  nz: number;
  half: number;
  y0: number;
  y1: number;
  k: number;
}

export interface CityKit {
  city: City;
  parts: CityPart[];
  signs: CitySign[];
  /** Tokyo after dark: more and larger signs, and screens on the facades. Not put up by day. */
  evening: { signs: CitySign[]; screens: CityScreen[] };
  /** Video walls that run day and night (a scramble's). */
  screens: CityScreen[];
  closures: Closure[];
  vehicles: CityVehicle[];
  small: SmallThing[];
  lamps: CityLamp[];
  /** Runs of utility poles with wires from each to the next. */
  poles: { x: number; y: number; z: number; h: number; dx: number; dz: number; next: number }[];
  /** Trees standing in the paving, on open corners. */
  trees: { x: number; y: number; z: number; s: number }[];
  /** Trees of the woods, drawn as every forest is (stage.ts puts them among the trees). */
  forest: { x: number; z: number; s: number }[];
  /** Zebra crossings: road samples. */
  zebras: number[];
}

/** The road as the kit sees it. */
export interface KitRoad {
  xs: number[];
  ys: number[];
  zs: number[];
  dxs: number[];
  dzs: number[];
  hw: Float32Array;
  length: number;
  startIndex: number;
  finishIndex: number;
  checkpoints: number[];
  express: DeckLayer | null;
  walls: RoadWalls | null;
}

/** How far a house's verandahs reach out over the pavement (0: none). */
export function verandah(p: Pick<CityPart, 'kind' | 'seed' | 'hx' | 'hz'>): number {
  return p.kind === 'tonglau' && p.seed % 100 < 38 && Math.min(p.hx, p.hz) > 2.4 ? 0.85 : 0;
}

/** How far the camera keeps from the walls: clear of awnings and blade signs along the streets, near the parapet up on the deck. */
export function cameraClear(road: Pick<KitRoad, 'length' | 'express'>): Float32Array {
  const out = new Float32Array(road.length);
  for (let i = 0; i < out.length; i++) {
    let off = 1e9;
    for (const E of road.express?.parts ?? []) off = Math.min(off, Math.max(E.a - i, i - E.b, 0));
    out[i] = 0.4 + (AWNING + 0.5 - 0.4) * Math.min(1, off / 20);
  }
  return out;
}

/** Kinds with shops, and signs over them. */
const SHOPS = new Set<Kind>(['tonglau', 'slab', 'pencil', 'mansion', 'office', 'tower']);

/** A sign's box on the map. */
export const signBox = (s: Pick<CitySign, 'x' | 'z' | 'nx' | 'nz' | 'out'>): Shape => box(s.x, s.z, s.nx, s.nz, 0.13, (s.out[1] - s.out[0]) / 2);

/** How far across a shape reaches at `o` along (fx, fz) from (x, z): from, to (to the right seen from outside). */
function across(p: Shape, x: number, z: number, fx: number, fz: number, o: number): [number, number] | null {
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    const [a, b] = [p[i], p[(i + 1) % p.length]];
    const [da, db] = [(a.x - x) * fx + (a.z - z) * fz - o, (b.x - x) * fx + (b.z - z) * fz - o];
    if ((da > 0 && db > 0) || (da < 0 && db < 0) || da === db) continue;
    const t = da / (da - db);
    const u = (lerp(a.x, b.x, t) - x) * fz - (lerp(a.z, b.z, t) - z) * fx;
    [lo, hi] = [Math.min(lo, u), Math.max(hi, u)];
  }
  return hi > lo ? [lo, hi] : null;
}

/** `screens`: what else hides the city from the road (sound barriers). */
export function planKit(road: KitRoad, plan: CityPlan, seed: number, screens: Screen[] = []): CityKit {
  const r = stream(seed, KIT_SALT);
  const W = road.walls!;
  const wallOf = (side: number) => (side < 0 ? W.left : W.right);
  const deck = road.express;
  const { city } = plan;
  const hk = city === 'hongkong';
  const g = plan.ground;
  const on = (i: number) => !!deck?.on(i);

  // Samples by place, for "how near is the road": 20 m cells.
  const cells = new Map<number, number[]>();
  const key = (x: number, z: number) => (Math.floor(x / 20) + 5000) * 10000 + Math.floor(z / 20) + 5000;
  for (let i = 0; i < road.length; i += 2) {
    const k = key(road.xs[i], road.zs[i]);
    const c = cells.get(k);
    if (c) c.push(i);
    else cells.set(k, [i]);
  }
  /** Nearest sample to a point within about 40 m, `what`: the street, the deck, or both. */
  const nearest = (x: number, z: number, what: 'street' | 'any'): { i: number; d: number } => {
    let best = 1e9;
    let at = -1;
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++)
        for (const i of cells.get(key(x + a * 20, z + b * 20)) ?? []) {
          if (what === 'street' && on(i)) continue;
          const d = (road.xs[i] - x) ** 2 + (road.zs[i] - z) ** 2;
          if (d < best) [best, at] = [d, i];
        }
    // (Every other sample is on the map: the one between may be nearer.)
    if (at > 0) for (const i of [at - 1, at + 1]) {
      if (i >= road.length || (what === 'street' && on(i))) continue;
      const d = (road.xs[i] - x) ** 2 + (road.zs[i] - z) ** 2;
      if (d < best) [best, at] = [d, i];
    }
    return { i: at, d: Math.sqrt(best) };
  };
  /** Metres from (x, z) out to the driven street's wall line (negative: between the walls). */
  const offWall = (x: number, z: number): number => {
    const n = nearest(x, z, 'street');
    if (n.i < 0) return 1e9;
    return n.d - wallOf((x - road.xs[n.i]) * -road.dzs[n.i] + (z - road.zs[n.i]) * road.dxs[n.i])[n.i];
  };

  /** Metres to the road's middle, however far. */
  const nearFar = (x: number, z: number) => {
    const i = plan.sampleAt(x, z);
    return Math.hypot(road.xs[i] - x, road.zs[i] - z);
  };

  // ---------------------------------------------------------------- buildings
  let parts: CityPart[] = [];
  const forest: CityKit['forest'] = [];
  const level = (p: Shape, fx: number, fz: number) => {
    let [hi, lo, any, back] = [-Infinity, Infinity, -Infinity, -Infinity];
    const c = centre(p);
    for (const e of edges(p))
      for (let u = -1; u <= 1.001; u += 0.25) {
        const [x, z] = [e.x + e.nz * u * e.half, e.z - e.nx * u * e.half];
        const h = g(x, z);
        lo = Math.min(lo, h, g((x + c[0]) / 2, (z + c[1]) / 2));
        any = Math.max(any, h);
        if (e.t === FRONT) hi = Math.max(hi, h);
        if (e.nx * fx + e.nz * fz < -0.8) back = Math.max(back, h);
      }
    return { y: Number.isFinite(hi) ? hi : any, lo, back: Number.isFinite(back) ? back : any };
  };
  const inBox = (p: Shape, l: CityLot): Pick<CityPart, 'x' | 'z' | 'hx' | 'hz'> => {
    // (Good enough for what stands on roofs: the middle, and as far as it is from any side.)
    const [x, z] = centre(p);
    let [hx, hz] = [Infinity, Infinity];
    for (const e of edges(p)) {
      const d = Math.abs((e.x - x) * e.nx + (e.z - z) * e.nz);
      const c = Math.abs(e.nx * l.fx + e.nz * l.fz);
      if (c > 0.7) hz = Math.min(hz, d);
      else hx = Math.min(hx, d);
    }
    return { x, z, hx: Number.isFinite(hx) ? hx : 1, hz: Number.isFinite(hz) ? hz : 1 };
  };
  const add = (l: CityLot, p: Shape, kind: Kind, h: number, s: number, yard: Shape | null = null) => {
    if (p.length < 3 || area(p) < 5) return;
    const lv = level(yard ?? p, l.fx, l.fz);
    parts.push({ pts: p, ...inBox(p, l), fx: l.fx, fz: l.fz, y: lv.y, lo: lv.lo, h, kind, seed: s, front: l.front, low: l.low, district: l.district, lod: 2, roof: false, yard, faces: edges(p).map((e) => ({ ...e, role: 'blind', near: 1e9, seen: false, under: Infinity })) });
  };
  /** The largest box behind a lot's front, `in` m back from it and at most `deep` deep. */
  const boxIn = (l: CityLot, back: number, deep: number, wide = 99): Shape | null => {
    const f = edges(l.pts).filter((e) => e.t === FRONT);
    if (f.length !== 1) return null;
    for (const d of [deep, deep * 0.8, deep * 0.6]) {
      const [a, b] = [across(l.pts, f[0].x, f[0].z, l.fx, l.fz, -back), across(l.pts, f[0].x, f[0].z, l.fx, l.fz, -back - d)];
      if (!a || !b) continue;
      const [u0, u1] = [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
      if (u1 - u0 < 3.6) continue;
      const half = Math.min(wide, u1 - u0 - 0.06) / 2;
      const [u, o] = [(u0 + u1) / 2, -back - d / 2];
      return box(f[0].x + l.fx * o + l.fz * u, f[0].z + l.fz * o - l.fx * u, l.fx, l.fz, half, d / 2);
    }
    return null;
  };
  let last: Kind | null = null;
  for (const l of plan.lots) {
    const roll = r();
    const roll2 = r();
    const roll3 = r();
    const s = Math.floor(r() * 1e9);
    if (l.low) {
      add(l, l.pts, 'low', Math.min(l.h, 4.2), s);
      continue;
    }
    const lv = level(l.pts, l.fx, l.fz);
    const by = nearest(l.x, l.z, 'any').d;
    const green = plan.green(l.x, l.z);
    let kind: Kind;
    // The hill takes over with height: walls, gardens, woods, and gaps between the houses.
    if (hk && l.district !== 'market' && roll3 < green * (l.back ? 1.35 : 0.8)) kind = l.back ? 'woods' : choose(MIX.upper, roll);
    else if (l.district === 'upper') kind = l.back || by > 40 ? 'woods' : choose(MIX.upper, roll);
    else if (l.front && hk && lv.back - lv.y > 2.4 && roll < 0.4 && last !== 'terrace') kind = 'terrace';
    else if (l.district === 'old') kind = l.back && by > 46 ? choose(BEHIND.tokyo, roll) : l.back && by > 34 ? (roll < 0.6 ? 'mansion' : 'pencil') : l.back ? 'old' : choose(MIX.old, roll);
    else if (l.back) kind = by < 45 && roll3 < 0.5 ? (hk ? 'slab' : 'mansion') : choose(BEHIND[city], roll);
    else {
      kind = choose(MIX[l.district], roll);
      // (Never the same big building twice in a row.)
      if (kind === last && BIG.has(kind)) kind = hk ? 'tonglau' : 'pencil';
    }
    // (Woods hide what is behind them: a few rows are enough.)
    if (kind === 'woods' && by > 40 && !plan.streets.some((t) => toStreet(t, l.x, l.z).d < 26) && nearFar(l.x, l.z) > 78) continue;
    last = kind;
    const near = l.front || by < 45;
    const small = l.district === 'lanes' || l.district === 'old' ? 0.55 : 1;
    const cap = plan.hill ? plan.hill.cap(l.x, l.z) - lv.y : Infinity;
    const tall = (k: Kind, q: number): number => {
      const h = free(k, q);
      const floor = k === 'tonglau' || k === 'mansion' ? 3 : k === 'slab' ? 2.9 : k === 'pencil' ? 3.3 : k === 'office' ? 3.7 : 3.8;
      return h <= cap ? h : GROUND + floor * Math.max(3, Math.floor((cap - GROUND) / floor));
    };
    const free = (k: Kind, q: number): number => {
      switch (k) {
        case 'tonglau': return GROUND + 3 * (4 + Math.floor(q * 4.99));
        case 'pencil': return GROUND + 3.3 * (2 + Math.floor(q * 7.99 * small));
        case 'slab': return GROUND + 2.9 * (11 + Math.floor(q * (near ? 12 : 26)));
        case 'mansion': return GROUND + 3 * (small < 1 ? 4 + Math.floor(q * 4.99) : 7 + Math.floor(q * 7.99));
        case 'office': return GROUND + 3.7 * (6 + Math.floor(q * (near ? 7 : 14)));
        default: return GROUND + 3.8 * (near ? 15 + Math.floor(q * 14) : 16 + Math.floor(q * q * (hk ? 34 : 26)));
      }
    };
    if (kind === 'terrace') {
      add(l, l.pts, 'terrace', clamp(lv.back - lv.y + 0.4, 2.6 + roll2 * 1.6, 9), s);
      continue;
    }
    if (kind === 'woods') {
      const h = l.back ? 0.05 : 1.1 + roll2 * 1.8;
      add(l, l.pts, 'woods', h, s);
      const n = Math.max(2, Math.round(area(l.pts) / (l.back ? 55 : 34)));
      const room = inset(l.pts, l.back ? 0.5 : 2.2);
      if (room.length)
        for (let k = 0, had = 0; k < n * 4 && had < n; k++) {
          const [x, z] = [l.x + (r() - 0.5) * 34, l.z + (r() - 0.5) * 34];
          if (off(room, x, z) > 0 || forest.some((t) => Math.abs(t.x - x) + Math.abs(t.z - z) < 3.4)) continue;
          forest.push({ x, z, s: 0.9 + r() * 0.6 });
          had++;
        }
      continue;
    }
    if (kind === 'villa') {
      const b = boxIn(l, 3.6 + roll2 * 2, 9, 13);
      if (b) add(l, b, 'villa', 3.1 * (2 + Math.floor(roll2 * 2.4)), s, l.pts);
      else add(l, l.pts, 'terrace', 2.8, s);
      continue;
    }
    if (kind === 'old' || kind === 'garden') {
      // (Its eaves reach out over the stone step before it.)
      const b = kind === 'old' ? boxIn(l, l.back ? 0.1 : 0.62, l.back ? 8 : 10.4 - roll2 * 2, 9) : null;
      if (b) add(l, b, 'old', l.back ? 5 + roll2 : 5.3 + roll2 * 0.9, s, l.pts);
      else add(l, l.pts, 'garden', 2.2, s);
      continue;
    }
    const f = edges(l.pts).filter((e) => e.t === FRONT);
    if ((kind === 'tonglau' || kind === 'pencil') && by < 60 && f.length === 1) {
      // Several narrow houses, wall to wall, each its own width, height and front.
      const want = kind === 'pencil' ? 5.4 + roll2 * 2.6 : 6.6 + roll2 * 3;
      const deep = Math.max(3, ...l.pts.map((c) => (f[0].x - c.x) * l.fx + (f[0].z - c.z) * l.fz));
      const [A, B] = [across(l.pts, f[0].x, f[0].z, l.fx, l.fz, -0.4), across(l.pts, f[0].x, f[0].z, l.fx, l.fz, -deep * 0.9)];
      const n = A && B ? Math.max(1, Math.round((A[1] - A[0]) / want)) : 1;
      if (n === 1) add(l, l.pts, kind, tall(kind, roll2), s);
      else {
        const cuts = [0];
        for (let k = 0; k < n; k++) cuts.push(cuts[k] + 0.8 + r() * 0.4);
        const P = (e: [number, number], t: number, o: number): Pt => {
          const u = lerp(e[0], e[1], t);
          return [f[0].x + l.fx * o + l.fz * u, f[0].z + l.fz * o - l.fx * u];
        };
        let was = -1;
        for (let k = 0; k < n; k++) {
          let p = l.pts;
          for (const [c, m] of [[k, -1], [k + 1, 1]] as const) {
            if (c === 0 || c === n) continue;
            const [a, b] = [P(A!, cuts[c] / cuts[n], -0.4), P(B!, cuts[c] / cuts[n], -deep * 0.9)];
            const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
            // The side to the right of the line back into the lot, or to its left.
            let [nx, nz] = [(b[1] - a[1]) / d, -(b[0] - a[0]) / d];
            if ((nx * l.fz - nz * l.fx) * m < 0) [nx, nz] = [-nx, -nz];
            p = clip(p, a[0], a[1], nx, nz);
            if (!p.length) break;
          }
          let h = tall(kind, r());
          if (Math.abs(h - was) < 1) h += kind === 'pencil' ? 3.3 : 3;
          was = h;
          add(l, p, kind, h, Math.floor(r() * 1e9));
        }
      }
    } else add(l, l.pts, kind, tall(kind, roll2), s);
  }

  const sight = sightTo(road, plan.sites, on);
  if (sight)
    for (const p of parts) {
      const most = sight(p.x, p.z, Math.hypot(p.hx, p.hz)) - 5 - p.y;
      if (most >= p.h || p.h < 12) continue;
      p.h = Math.max(GROUND + 6, GROUND + 3.3 * Math.floor((most - GROUND) / 3.3));
      if (p.kind === 'tower' || p.kind === 'office') p.kind = 'pencil';
    }
  const heroes = new Set<CityPart>();
  for (const s of plan.sites)
    for (const q of scrambleHouses(s)) {
      add({ x: s.x, z: s.z, fx: s.fx, fz: s.fz, front: false, low: false, district: 'neon' } as CityLot, q.pts, 'office', q.h, s.seed + heroes.size);
      heroes.add(parts[parts.length - 1]);
    }

  // What nobody can see from the road is not there.
  // (High on the mountain one looks far down over the city: now and then an eye there sees that far.)
  const hill = plan.hill;
  const shows = look(road, parts, on, plan.box, screens, hill ? (i) => (road.ys[i] - hill.y > 40 && (i - 4) % 32 === 0 ? 1000 : 340) : undefined);
  plan.shown = plan.reach ? (x, z) => plan.reach!(x, z) && shows(x, z) : shows;
  parts = parts.filter((p) => p.faces.some((f) => f.seen));
  for (const p of parts) for (const f of p.faces) if (!f.seen) f.under = Infinity;
  const solid = new Places<CityPart>();
  for (const p of parts) solid.add(p.pts, p);
  plan.lots = plan.lots.filter((l) => {
    const c = solid.near(l.pts);
    let h = 0;
    for (const { p, v } of c) if (gap(l.pts, p) < -0.3) h = Math.max(h, v.y + v.h - l.y);
    l.h = h;
    return h > 0;
  });
  for (let k = forest.length - 1; k >= 0; k--) if (!solid.at(forest[k].x, forest[k].z).some((e) => e.v.kind === 'woods' && off(e.p, forest[k].x, forest[k].z) < 0)) forest.splice(k, 1);

  const byStreet = (x: number, z: number) => plan.streets.some((s) => toStreet(s, x, z).d < s.half + s.walk + 1.6) || plan.squares.some((q) => off(q.pts, x, z) < 0.5) || plan.sites.some((s) => s.kind === 'scramble' && off(box(s.x, s.z, s.fx, s.fz, s.half, s.deep), x, z) < 0.5);
  for (const p of parts) {
    for (const f of p.faces) {
      if (!f.seen) continue;
      let [touch, open] = [0, 0];
      const n = Math.max(3, Math.round(f.half / 2.5));
      for (let k = 0; k < n; k++) {
        const u = (((k + 0.5) / n) * 2 - 1) * f.half;
        const [x, z] = [f.x + f.nz * u, f.z - f.nx * u];
        const a = nearest(x + f.nx * 4, z + f.nz * 4, 'any');
        if (a.i >= 0) f.near = Math.min(f.near, a.d + 4);
        // (Faces away from the road stand within reach of it too: it must lie before the face.)
        const c = nearest(x + f.nx * 5, z + f.nz * 5, 'street');
        if (c.i >= 0 && (road.xs[c.i] - x) * f.nx + (road.zs[c.i] - z) * f.nz > 0 && offWall(x, z) < 1.7) touch++;
        if (byStreet(x + f.nx, z + f.nz)) open++;
      }
      f.role = touch * 2 > n ? 'road' : open * 2 > n ? 'street' : 'blind';
    }
    const seen = p.faces.filter((f) => f.seen);
    const near = Math.min(...seen.map((f) => f.near));
    p.lod = heroes.has(p) || seen.some((f) => f.role === 'road' || (f.near < 17 && f.under < p.y + 12)) ? 0 : near < 44 ? 1 : 2;
  }

  // ---------------------------------------------------------------- signs
  const signs: CitySign[] = [];
  let recent: number[] = [];
  /** The next sign's picture: none seen in the last few. */
  const pickArt = (n: number): number => {
    let k = Math.floor(r() * n);
    while (recent.includes(k)) k = (k + 5) % n;
    recent = [k, ...recent].slice(0, 6);
    return k;
  };
  const clash = (i: number, y0: number, y1: number) => signs.some((o) => o.over && Math.abs(o.i - i) < 2.6 && o.y1 > y0 - 0.3 && o.y0 < y1 + 0.3);
  for (const p of parts) {
    if (p.lod || !SHOPS.has(p.kind)) continue;
    for (const f of p.faces) {
      if (!f.seen || f.half < 1.2) continue;
      // Along the streets driven on, and where the deck passes close by.
      const byDeck = f.role !== 'road' && f.near < 17 && !!deck;
      if (f.role === 'blind' && !byDeck) continue;
      if (f.role === 'street' && !byDeck && r() < 0.5) continue;
      const wall = (u: number) => ({ x: f.x + f.nz * u, z: f.z - f.nx * u });
      const top = p.y + p.h;
      const put = (u: number, y0: number, w: number, h: number, from: number, kind: CitySign['art'], over: boolean, i: number) => {
        const q = wall(u);
        const mid = from + w / 2;
        // (Not into a house next door, a pillar or the deck.)
        const b = box(q.x + f.nx * mid, q.z + f.nz * mid, f.nx, f.nz, 0.18, w / 2 + 0.2);
        if (solid.hits(b, 0.03).some(({ v: o }) => o !== p && y0 < o.y + o.h && y0 + h > o.lo)) return;
        if (plan.piers.some((o) => off(b, o.x, o.z) < o.r * 1.2 && y0 < o.top)) return;
        // (Nor through one that hangs out from round the corner.)
        if (signs.some((o) => o.nx * f.nx + o.nz * f.nz < 0.97 && Math.hypot(o.x - b[0].x, o.z - b[0].z) < 9 && o.y0 < y0 + h + 0.2 && o.y1 > y0 - 0.2 && gap(b, signBox(o)) < 0.15)) return;
        signs.push({ x: q.x + f.nx * mid, z: q.z + f.nz * mid, nx: f.nx, nz: f.nz, out: [from, from + w], wx: q.x, wz: q.z, y0, y1: y0 + h, art: kind, k: pickArt(kind === 'blade' ? ART.blades : ART.flats), over, i });
      };
      if (hk && f.role === 'road' && p.kind !== 'tower') {
        // Hung out over the road on steel arms, one above another.
        for (let u = -f.half + 1 + r() * 2; u < f.half - 1; u += 4.5 + r() * 4) {
          const q = wall(u);
          const n = nearest(q.x + f.nx * 3, q.z + f.nz * 3, 'street');
          const roll = r();
          const size = r();
          const flat = r() < 0.36;
          if (n.i < W.from + 4 || n.i > W.to - 4 || roll < 0.18) continue;
          // (Clear of the gantries.)
          if ([road.startIndex, road.finishIndex, ...road.checkpoints].some((c) => Math.abs(c - n.i) < 5)) continue;
          const room = Math.min(W.left[n.i], W.right[n.i]) * 1.15 - verandah(p);
          const w = flat ? Math.min(3.6 + size * 1.6, room - 0.5) : Math.min(1 + size * 0.75, room - 0.5);
          const h = flat ? w / 4 : w * 4;
          let base = -Infinity;
          for (let o = 0; o <= w + 0.7 + verandah(p); o += 0.7) base = Math.max(base, g(q.x + f.nx * o, q.z + f.nz * o), road.ys[n.i]);
          let y0 = base + SIGN_CLEAR + 0.15 + (r() < 0.35 ? 3 + r() * 5 : r() * 1.2);
          if (clash(n.i, y0, y0 + h)) y0 += 4.4;
          if (y0 + h > top - 0.4 || clash(n.i, y0, y0 + h)) continue;
          put(u, y0, w, h, verandah(p) + 0.45, flat ? 'flat' : 'blade', true, n.i);
        }
      } else if (p.kind === 'pencil' || (p.kind === 'tonglau' && r() < 0.6) || (!hk && r() < (p.kind === 'tower' ? 0.35 : 0.7))) {
        // A stack up one edge of the front, a board to every floor.
        const u = (r() < 0.5 ? -1 : 1) * (f.half - 0.35);
        const i = nearest(p.x, p.z, 'any').i;
        const from = GROUND + 0.2 + p.y;
        const floors = Math.floor((top - from) / 3.3);
        const n = Math.min(floors, 2 + Math.floor(r() * 6));
        const first = byDeck ? Math.max(0, Math.min(floors - n, 2)) : 0;
        for (let k = first; k < first + n; k++) put(u, from + k * 3.3, 0.78, 3.12, 0.16, 'blade', false, i);
      }
    }
  }

  // ---------------------------------------------------------------- closures, and what waits behind them
  const closures: Closure[] = [];
  const vehicles: CityVehicle[] = [];
  const carBox = (v: Pick<CityVehicle, 'x' | 'z' | 'rot' | 'model'>, pad = 0): Shape => box(v.x, v.z, Math.sin(v.rot), Math.cos(v.rot), 0.95 + pad, (v.model === 'minibus' ? 3.2 : 2.3) + pad);
  const park = (x: number, z: number, rot: number, model: VehicleModel, s: number): boolean => {
    const gx = (g(x + 1.5, z) - g(x - 1.5, z)) / 3;
    const gz = (g(x, z + 1.5) - g(x, z - 1.5)) / 3;
    const reach = model === 'minibus' ? 3.6 : 2.6;
    if (Math.hypot(gx, gz) > 0.11 || offWall(x, z) < reach + 0.3 || !plan.shown!(x, z)) return false;
    const b = carBox({ x, z, rot, model }, 0.15);
    if (vehicles.some((v) => Math.hypot(v.x - x, v.z - z) < 9 && gap(b, carBox(v)) < 0.3) || plan.piers.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 2.8)) return false;
    if (solid.hits(b).length) return false;
    vehicles.push({ x, z, y: g(x, z), rot, gx, gz, model, seed: s });
    return true;
  };
  const mix = (q: number): VehicleModel => (q < 0.42 ? 'cab' : q < 0.62 ? 'van' : q < 0.8 ? 'lightVan' : q < 0.9 ? 'pickup' : 'minibus');
  for (const b of plan.barriers) {
    const look = Math.floor(r() * 3);
    const m = (b.a + b.b) >> 1;
    const edge = wallOf(b.side)[m];
    const nx = -road.dzs[m] * b.side;
    const nz = road.dxs[m] * b.side;
    const [x, z] = [road.xs[m] + nx * edge, road.zs[m] + nz * edge];
    let s: CityStreet | null = null;
    let mouth: CityStreet['mouths'][number] | null = null;
    for (const t of plan.streets) for (const q of t.mouths) if (q.side === b.side && q.i > b.a - 12 && q.i < b.b + 12) {
      const p = onStreet(t, q.d);
      if (Math.hypot(p.x - x, p.z - z) < t.half + t.walk + 2 && (!mouth || Math.abs(q.i - m) < Math.abs(mouth.i - m))) [s, mouth] = [t, q];
    }
    const straight = Math.abs(road.dxs[b.a] - road.dxs[b.b]) + Math.abs(road.dzs[b.a] - road.dzs[b.b]) < 0.1;
    const at = s && b.b - b.a > 3 ? 'mouth' : straight ? 'gap' : 'corner';
    closures.push({ side: b.side, a: b.a, b: b.b, at, look, x, z, nx, nz, half: s?.half ?? (b.b - b.a) / 2, district: plan.districts[m] });
    if (!s || !mouth) continue;
    // Down the closed street: something parked across it, then vehicles along its kerbs.
    const [st, mo] = [s, mouth];
    const L = st.at[st.at.length - 1];
    const P = (d: number, o: number) => onStreet(st, mo.d + mo.way * d, o);
    const room = mo.way > 0 ? L - mo.d : mo.d;
    const stairAt = (d: number) => st.stairs.some(([a, e]) => mo.d + mo.way * d > a - 3 && mo.d + mo.way * d < e + 3);
    if (plan.districts[m] === 'old' || plan.districts[m] === 'upper') continue;
    const [q0, q1, q2, q3] = [r(), r(), r(), r()];
    if (at === 'mouth' && !stairAt(5) && q0 < 0.6 && st.half > 2.4) {
      const p = P(5.2 + q1 * 1.5, (q2 - 0.5) * 0.6);
      const model = q3 < 0.45 ? 'cab' : q3 < 0.78 || st.half < 3.4 ? 'van' : 'minibus';
      park(p.x, p.z, Math.atan2(p.dx, p.dz) + Math.PI / 2 + (q2 - 0.5) * 0.5, model, Math.floor(q1 * 1e6));
    }
    for (let d = 14; d < Math.min(62, room - 4); d += 6.2 + r() * 5)
      for (const side of [-1, 1]) {
        const q = r();
        const sd = Math.floor(r() * 1e6);
        if (q < 0.42 || stairAt(d) || st.half < 2.1) continue;
        const v = P(d, side * (st.half - 1.05));
        // (Not in a crossing.)
        if (plan.streets.some((t) => t !== st && toStreet(t, v.x, v.z).d < t.half + 3.5)) continue;
        park(v.x, v.z, Math.atan2(v.dx, v.dz) + (side > 0 ? Math.PI : 0), mix((q - 0.42) / 0.58), sd);
      }
  }
  // Under and beside the deck: where the plan put them.
  for (const c of plan.cars) park(c.x, c.z, c.rot, mix((c.seed % 1000) / 1000) === 'minibus' ? 'cab' : mix((c.seed % 1000) / 1000), c.seed);

  // ---------------------------------------------------------------- lamps, poles, small things, crossings
  const lamps: CityLamp[] = [];
  const poles: CityKit['poles'] = [];
  const small: SmallThing[] = [];
  const zebras: number[] = [];
  const edgeAt = (i: number, side: number, inside: number) => ({ x: road.xs[i] - road.dzs[i] * side * (wallOf(side)[i] - inside), z: road.zs[i] + road.dxs[i] * side * (wallOf(side)[i] - inside) });
  const gantry = (i: number, pad: number) => [road.startIndex, road.finishIndex, ...road.checkpoints].some((c) => Math.abs(c - i) < pad);
  const bend = (i: number, pad: number) => Math.abs(road.dxs[clamp(i - pad, 0, road.length - 1)] - road.dxs[clamp(i + pad, 0, road.length - 1)]) + Math.abs(road.dzs[clamp(i - pad, 0, road.length - 1)] - road.dzs[clamp(i + pad, 0, road.length - 1)]) > 0.02;
  const shut = (i: number, side: number, pad: number) => closures.some((c) => c.side === side && i > c.a - pad && i < c.b + pad);
  /** The building whose front stands at (x, z), and how far from its nearer edge. */
  const fronts = parts.flatMap((p) => p.faces.filter((f) => f.role === 'road').map((f) => ({ p, f })));
  const frontAt = (x: number, z: number): { p: CityPart; edge: number } | null => {
    for (const { p, f } of fronts) {
      const out = (x - f.x) * f.nx + (z - f.z) * f.nz;
      const u = f.half - Math.abs((x - f.x) * f.nz - (z - f.z) * f.nx);
      if (Math.abs(out) < 0.7 && u > -0.05) return { p, edge: u };
    }
    return null;
  };
  const signAt = (x: number, z: number, y: number, r: number) => signs.some((s) => Math.abs((s.wx - x) * s.nz - (s.wz - z) * s.nx) < r && Math.hypot(s.wx - x, s.wz - z) < 4 && s.y0 < y + 0.5 && s.y1 + 1.6 > y);
  /** A sign comes down to a post here. */
  const signOver = (x: number, z: number) => signs.some((s) => Math.abs((s.wx - x) * s.nz - (s.wz - z) * s.nx) < 0.55 && Math.hypot(s.wx - x, s.wz - z) < 5 && s.y0 - g(x, z) < 9);
  /** The deck passes over here, or close by. */
  const underDeck = (x: number, z: number) => {
    const n = deck ? nearest(x, z, 'any') : null;
    return !!n && plan.piers.some((p) => Math.hypot(p.x - x, p.z - z) < 45) && [...Array(9)].some((_, k) => {
      const [a, b] = [x + ((k % 3) - 1) * 8, z + (Math.floor(k / 3) - 1) * 8];
      const m = nearest(a, b, 'any');
      return m.i >= 0 && on(m.i) && Math.hypot(road.xs[m.i] - x, road.zs[m.i] - z) < road.hw[m.i] + 1.9;
    });
  };
  let turn = 1;
  let pole = -1;
  const byRamp = (i: number) => !!deck?.parts.some((e) => i > e.a - 24 && i < e.b + 24);
  const free = (i: number) => i > 6 && i < road.length - 6 && !on(i) && !byRamp(i) && !bend(i, 4) && !gantry(i, 3);
  for (let i = 12; i < road.length - 10; i++) {
    if (on(i) || byRamp(i)) {
      pole = -1;
      continue;
    }
    const narrow = road.hw[i] < 3.1;
    if (i % 26 === 0) {
      const side = (turn = -turn);
      // On a wall bracket where a house stands, clear of its verandahs and signs; else on a post in the wall line.
      for (const d of [0, 2, -2, 4, -4, 6, -6, 8, -8]) {
        const j = i + d;
        if (!free(j)) continue;
        const q = edgeAt(j, side, 0);
        const y = g(q.x, q.z);
        const old = plan.districts[j] === 'old';
        const h = old ? 4.1 : narrow ? 5.5 : 7.2;
        const house = old ? null : frontAt(q.x, q.z);
        if (house && (house.p.h < h + 1.5 || verandah(house.p) || signAt(q.x, q.z, y + h, 0.7))) continue;
        const post = house ? q : edgeAt(j, side, -0.2);
        if (!house && signOver(post.x, post.z)) continue;
        lamps.push({ x: post.x, y, z: post.z, dx: road.dzs[j] * side, dz: -road.dxs[j] * side, arm: old ? 0.7 : narrow ? 1.1 : 2.3, h, wall: !!house });
        break;
      }
    }
    if (!hk && i % 25 === 9 && road.hw[i] < 5.4 && plan.districts[i] !== 'old') {
      // Poles stand between two houses, out of the way of doors and awnings.
      let found = false;
      for (const d of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7]) {
        const j = i + d;
        if (!free(j)) continue;
        const q = edgeAt(j, 1, 0.2);
        const house = frontAt(q.x, q.z);
        if ((house && house.edge > 0.5) || signOver(q.x, q.z) || underDeck(q.x, q.z)) continue;
        poles.push({ x: q.x, y: g(q.x, q.z), z: q.z, h: 8.6, dx: road.dxs[j], dz: road.dzs[j], next: -1 });
        if (pole >= 0 && ![0.25, 0.5, 0.75].some((t) => underDeck(poles[pole].x + (q.x - poles[pole].x) * t, poles[pole].z + (q.z - poles[pole].z) * t))) poles[pole].next = poles.length - 1;
        pole = poles.length - 1;
        found = true;
        break;
      }
      if (!found) pole = -1;
    } else if (!hk && bend(i, 4)) pole = -1;
    if (i % 5 === 0)
      for (const side of [-1, 1]) {
        const q = r();
        const what = r();
        const turnR = r();
        const walk = wallOf(side)[i] - road.hw[i];
        if (q > (narrow ? 0.5 : 0.34) || walk < 1.25 || bend(i, 3) || gantry(i, 4) || i < road.startIndex + 8) continue;
        const D = plan.districts[i];
        if (D === 'upper' || (D === 'old' && q > 0.16)) continue;
        const kind: SmallKind = D === 'old' ? 'plant' : shut(i, side, 0) ? 'cone' : hk ? (what < 0.36 ? 'crates' : what < 0.52 ? 'bags' : what < 0.7 ? 'stools' : what < 0.86 ? 'plant' : 'aboard') : what < 0.38 ? 'aboard' : what < 0.62 ? 'plant' : what < 0.8 ? 'crates' : what < 0.9 ? 'bags' : 'cone';
        const p = edgeAt(i, side, 0.42);
        if (poles.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 0.9)) continue;
        small.push({ kind, x: p.x, y: g(p.x, p.z), z: p.z, rot: Math.atan2(road.dzs[i] * side, -road.dxs[i] * side) + (kind === 'aboard' ? Math.PI / 2 : 0) + (turnR - 0.5) * 0.5 });
      }
  }
  for (const s of plan.sites) if (s.kind === 'scramble' && !zebras.includes(s.i)) zebras.push(s.i);
  for (const c of closures) {
    if (c.at !== 'mouth' || c.b >= W.to - 4 || c.a < road.startIndex + 24) continue;
    const i = c.a - 5;
    if (i > 12 && !on(i) && !bend(i, 5) && !gantry(i, 6) && !zebras.some((z) => Math.abs(z - i) < 34) && road.hw[i] > 3) zebras.push(i);
  }
  // ---------------------------------------------------------------- small squares: a few trees, or a car park
  const trees: CityKit['trees'] = [];
  for (const q of plan.squares) {
    const n = edges(q.pts);
    const f = { nx: -road.dzs[q.i] * q.side, nz: road.dxs[q.i] * q.side };
    const [cx, cz] = centre(q.pts);
    const cars = r() < 0.35 && plan.districts[q.i] !== 'old';
    for (let u = -14; u <= 14; u += cars ? 2.9 : 5.5)
      for (let o = -6; o <= 6; o += cars ? 12 : 4.6) {
        const [w, m] = [r(), Math.floor(r() * 1e6)];
        const [x, z] = [cx + f.nx * (cars ? 0 : o) + f.nz * u, cz + f.nz * (cars ? 0 : o) - f.nx * u];
        if (w < 0.25 || off(q.pts, x, z) > (cars ? -2.6 : -1.7) || !n.length || (cars && o > -6)) continue;
        const m0 = nearest(x, z, 'any');
        if (m0.i >= 0 && Math.hypot(road.xs[m0.i] - x, road.zs[m0.i] - z) < Math.max(W.left[m0.i], W.right[m0.i]) + 0.9) continue;
        if (cars) park(x, z, Math.atan2(f.nx, f.nz), w > 0.93 ? 'cab' : w > 0.6 ? 'lightVan' : 'van', m);
        else if (!solid.near(box(x, z, 1, 0, 0.1, 0.1), 3).size || ![...solid.near(box(x, z, 1, 0, 0.1, 0.1), 3)].some((e) => off(e.p, x, z) < 1.9)) trees.push({ x, y: g(x, z), z, s: 0.85 + w * 0.4 });
      }
  }
  for (const s of plan.sites) for (const p of SITES[s.kind]?.(s) ?? []) if (p.what === 'tree') trees.push({ ...((q) => ({ x: q.x, z: q.z }))(onSite(s, p)), y: s.y, s: 1.05 });
  // In the gardens and round the villas.
  for (const p of parts) {
    if (p.kind !== 'garden' && p.kind !== 'villa') continue;
    const room = inset(p.yard ?? p.pts, 1.8);
    if (!room.length) continue;
    const n = p.kind === 'garden' ? Math.round(area(room) / 14) : 5;
    for (let k = 0, had = 0; k < n * 5 && had < n; k++) {
      const [x, z] = [p.x + (r() - 0.5) * 26, p.z + (r() - 0.5) * 26];
      if (off(room, x, z) > 0 || (p.yard && off(p.pts, x, z) < 1.9) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.5)) continue;
      trees.push({ x, y: p.kind === 'villa' ? p.y : g(x, z), z, s: 0.7 + r() * 0.45 });
      had++;
    }
  }
  const walls = wallsOf(plan.sites);
  const evening = hk ? { signs: [], screens: [] } : eveningSigns(walls, parts, solid, signs, plan, lamps, poles, seed);
  return { city, parts, signs, evening, screens: walls, closures, vehicles, small, lamps, poles, trees, forest, zebras };
}

const EVENING_SALT = 0xc2b1;
/** A screen's face stands this far off the wall (m). */
export const SCREEN_OUT = 0.36;

/**
 * What Tokyo lights up after dark, on top of its daytime signs: a second stack up the other edge of a front,
 * large upright signs high over the pavement, screens on the broad facades. Own stream, own list: the day stays
 * as it was.
 */
function eveningSigns(walls: CityScreen[], parts: CityPart[], solid: Places<CityPart>, day: CitySign[], plan: CityPlan, lamps: CityLamp[], poles: CityKit['poles'], seed: number): CityKit['evening'] {
  const r = stream(seed, EVENING_SALT);
  const signs: CitySign[] = [];
  const screens: CityScreen[] = [];
  let recent: number[] = [];
  const pickArt = (): number => {
    let k = Math.floor(r() * ART.blades);
    while (recent.includes(k)) k = (k + 5) % ART.blades;
    recent = [k, ...recent].slice(0, 6);
    return k;
  };
  /** Is a box round (x, z), reaching rx and rz, from y0 to y1, in anything's way? */
  const taken = (own: CityPart, x: number, z: number, rx: number, rz: number, y0: number, y1: number, b: Shape): boolean => {
    const hit = (ox: number, oz: number, ax: number, az: number, a: number, b: number) => Math.abs(ox - x) < ax + rx && Math.abs(oz - z) < az + rz && y0 < b && y1 > a;
    if (solid.hits(b, 0.03).some(({ v: o }) => o !== own && y0 < o.y + o.h + 0.1 && y1 > o.lo)) return true;
    if (plan.piers.some((o) => hit(o.x, o.z, o.r * 1.2, o.r * 1.2, -1e9, o.top + 0.3))) return true;
    for (const s of day) if (hit(s.x, s.z, Math.abs(s.nx) * (s.out[1] - s.out[0]) * 0.5 + 0.3, Math.abs(s.nz) * (s.out[1] - s.out[0]) * 0.5 + 0.3, s.y0 - 0.15, s.y1 + 0.15)) return true;
    for (const s of signs) if (hit(s.x, s.z, Math.abs(s.nx) * (s.out[1] - s.out[0]) * 0.5 + 0.3, Math.abs(s.nz) * (s.out[1] - s.out[0]) * 0.5 + 0.3, s.y0 - 0.1, s.y1 + 0.1)) return true;
    for (const s of [...walls, ...screens]) if (hit(s.x + s.nx * 0.3, s.z + s.nz * 0.3, Math.abs(s.nz) * s.half + 0.35, Math.abs(s.nx) * s.half + 0.35, s.y0 - 0.3, s.y1 + 0.3)) return true;
    if (lamps.some((l) => hit(l.x + l.dx * l.arm * 0.5, l.z + l.dz * l.arm * 0.5, Math.abs(l.dx) * l.arm * 0.5 + 0.7, Math.abs(l.dz) * l.arm * 0.5 + 0.7, l.y - 1, l.y + l.h + 0.6))) return true;
    // Poles, and the wires from each to the next.
    return poles.some((p) => {
      if (hit(p.x, p.z, 0.7, 0.7, p.y - 1, p.y + p.h + 0.4)) return true;
      const q = p.next >= 0 ? poles[p.next] : null;
      if (!q || y0 > p.y + p.h + 0.4) return false;
      for (let t = 0; t <= 1; t += 0.04) if (Math.abs(p.x + (q.x - p.x) * t - x) < rx + 0.85 && Math.abs(p.z + (q.z - p.z) * t - z) < rz + 0.85) return true;
      return false;
    });
  };
  for (const p of parts) {
    if (p.lod || !SHOPS.has(p.kind)) continue;
    for (const f of p.faces) {
      if (f.role === 'blind' || !f.seen) continue;
      const road = f.role === 'road';
      const rolls = [r(), r(), r(), r(), r(), r()];
      if (!road && f.near > 40) continue;
      const wall = (u: number) => ({ x: f.x + f.nz * u, z: f.z - f.nx * u });
      const top = p.y + p.h - 0.4;
      /** One upright sign at `u`, or false if something is there. */
      const blade = (u: number, y0: number, w: number, from: number): boolean => {
        const h = w * 4;
        if (y0 + h > top) return false;
        const q = wall(u);
        const mid = from + w / 2;
        const [x, z] = [q.x + f.nx * mid, q.z + f.nz * mid];
        if (taken(p, x, z, Math.abs(f.nx) * (w / 2) + 0.15, Math.abs(f.nz) * (w / 2) + 0.15, y0, y0 + h, box(x, z, f.nx, f.nz, 0.15, w / 2 + 0.1))) return false;
        signs.push({ x, z, nx: f.nx, nz: f.nz, out: [from, from + w], wx: q.x, wz: q.z, y0, y1: y0 + h, art: 'blade', k: pickArt(), over: false, i: -1 });
        return true;
      };
      // A screen on a broad facade, two storeys or more up.
      if ((p.kind === 'office' || p.kind === 'tower' || p.kind === 'mansion') && f.half > 3.2 && rolls[0] < 0.6) {
        const half = Math.min(f.half - 0.9, 5.5);
        const S = p.kind === 'mansion' ? 3 : 3.75;
        const y0 = p.y + GROUND + S * (1 + Math.floor(rolls[1] * 2)) + 0.4;
        const q = wall(0);
        if (y0 + half < top && !taken(p, q.x + f.nx * 0.3, q.z + f.nz * 0.3, Math.abs(f.nz) * half + 0.2, Math.abs(f.nx) * half + 0.2, y0, y0 + half, box(q.x + f.nx * 0.3, q.z + f.nz * 0.3, f.nx, f.nz, half + 0.1, 0.25))) screens.push({ x: q.x, z: q.z, nx: f.nx, nz: f.nz, half, y0, y1: y0 + half, k: Math.floor(rolls[2] * 4) });
      }
      // One large sign high over the pavement.
      if (f.half > 2.2 && rolls[3] < (road ? 0.6 : 0.3)) {
        const w = 1.35 + rolls[4] * 0.45;
        for (const u of [f.half - 1.1, 1.1 - f.half, 0]) if (blade(u, p.y + 9.4 + Math.floor(rolls[5] * 3) * 1.4, w, 0.2)) break;
      }
      // A stack up whichever edge is free, a board to every floor and a bit.
      if (rolls[4] < (road ? 0.85 : 0.4)) {
        const n = 1 + Math.floor(rolls[1] * 4);
        for (const u of [f.half - 0.4, 0.4 - f.half]) {
          let any = false;
          for (let k = 0; k < n; k++) any = blade(u, p.y + GROUND + 0.3 + k * 4.05, 0.96, 0.14) || any;
          if (any) break;
        }
      }
    }
  }
  return { signs, screens };
}
