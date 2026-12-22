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
import type { CityLot, CityPlan, CityStreet } from './cityBlocks';
import type { Elevated, RoadWalls } from './expressway';
import { clamp, stream } from './noise';

const KIT_SALT = 0xc2a7;

/** Free height under anything that hangs over the road, and over the pavement (m). */
export const SIGN_CLEAR = 5.2;
export const WALK_CLEAR = 2.5;
/** Awnings, blade signs and lamps reach at most this far out from the wall line, above WALK_CLEAR. */
export const AWNING = 1.15;
/** Ground floor height. */
export const GROUND = 4;

/** tonglau, slab: Hong Kong homes, old and low / long and tall. pencil, mansion: Tokyo's narrow bar and
 *  shop buildings / homes with balconies. terrace: a retaining wall with trees on it. low: sheds under the deck. */
export type Kind = 'tonglau' | 'slab' | 'pencil' | 'mansion' | 'office' | 'tower' | 'terrace' | 'low';

export interface Face {
  /** The way it looks, and half its length. */
  nx: number;
  nz: number;
  half: number;
  /** What it looks at: the driven road (it stands on the wall line), a side street, or a neighbour. */
  role: 'road' | 'street' | 'blind';
  /** The driven road or the deck comes this near to it (m). */
  near: number;
}

export interface CityPart {
  x: number;
  z: number;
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
  /** 0: full street level; 1: plain floors and painted shops; 2: a flat box far off. */
  lod: 0 | 1 | 2;
  /** +z, +x, -z, -x. */
  faces: Face[];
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
  closures: Closure[];
  vehicles: CityVehicle[];
  small: SmallThing[];
  lamps: CityLamp[];
  /** Runs of utility poles with wires from each to the next. */
  poles: { x: number; y: number; z: number; h: number; dx: number; dz: number; next: number }[];
  /** Trees standing in the paving, on open corners. */
  trees: { x: number; y: number; z: number; s: number }[];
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
  express: Elevated | null;
  walls: RoadWalls | null;
}

/** How far a house's verandahs reach out over the pavement (0: none). */
export function verandah(p: Pick<CityPart, 'kind' | 'seed' | 'hx' | 'hz'>): number {
  return p.kind === 'tonglau' && p.seed % 100 < 38 && Math.min(p.hx, p.hz) > 2.4 ? 0.85 : 0;
}

const NORMALS: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/** How far the camera keeps from the walls: clear of awnings and blade signs along the streets, near the parapet up on the deck. */
export function cameraClear(road: Pick<KitRoad, 'length' | 'express'>): Float32Array {
  const E = road.express;
  const out = new Float32Array(road.length);
  for (let i = 0; i < out.length; i++) {
    const off = E ? Math.max(E.a - i, i - E.b, 0) : 1e9;
    out[i] = 0.4 + (AWNING + 0.5 - 0.4) * Math.min(1, off / 20);
  }
  return out;
}

export function planKit(road: KitRoad, plan: CityPlan, city: City, stairs: (s: CityStreet) => [number, number][], seed: number): CityKit {
  const r = stream(seed, KIT_SALT);
  const W = road.walls!;
  const deck = road.express;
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
    return { i: at, d: Math.sqrt(best) };
  };
  /** Metres from (x, z) out to the driven street's wall line (negative: between the walls). */
  const offWall = (x: number, z: number): number => {
    const n = nearest(x, z, 'street');
    return n.i < 0 ? 1e9 : n.d - W.left[n.i];
  };

  // ---------------------------------------------------------------- buildings
  const parts: CityPart[] = [];
  const faceOf = (p: Pick<CityPart, 'x' | 'z' | 'hx' | 'hz'>, k: number): Face => {
    const [nx, nz] = NORMALS[k];
    const half = nx ? p.hz : p.hx;
    const D = nx ? p.hx : p.hz;
    let near = 1e9;
    let touch = 0;
    let open = 0;
    const n = Math.max(3, Math.round(half / 2.5));
    for (let s = 0; s < n; s++) {
      const u = ((s + 0.5) / n) * 2 - 1;
      const x = p.x + nx * D + nz * u * half;
      const z = p.z + nz * D - nx * u * half;
      const a = nearest(x + nx * 4, z + nz * 4, 'any');
      if (a.i >= 0) near = Math.min(near, a.d + 4);
      // (Faces away from the road stand within reach of it too: it must lie before the face.)
      const s0 = nearest(x + nx * 5, z + nz * 5, 'street');
      if (s0.i >= 0 && (road.xs[s0.i] - x) * nx + (road.zs[s0.i] - z) * nz > 0 && offWall(x, z) < 1.7) touch++;
      if (plan.streets.some((t) => (t.axis === 'z' ? nx : nz) && Math.sign(t.at - (nx ? x : z)) === (nx || nz) && Math.abs(t.at - (nx ? x : z)) < t.half + plan.walk + 3.5)) open++;
    }
    return { nx, nz, half, near, role: touch * 2 > n ? 'road' : open * 2 > n ? 'street' : 'blind' };
  };
  const lodOf = (faces: Face[]): 0 | 1 | 2 => {
    const near = Math.min(...faces.map((f) => f.near));
    return faces.some((f) => f.role === 'road' || f.near < 17) ? 0 : near < 44 ? 1 : 2;
  };
  const level = (p: Pick<CityPart, 'x' | 'z' | 'hx' | 'hz'>, fx: number, fz: number) => {
    let hi = -Infinity;
    let lo = Infinity;
    let back = -Infinity;
    for (let u = -1; u <= 1.001; u += 0.25)
      for (let v = -1; v <= 1.001; v += 0.25) {
        const h = g(p.x + u * p.hx, p.z + v * p.hz);
        lo = Math.min(lo, h);
        const f = fx ? u * fx : v * fz;
        if (f > 0.99) hi = Math.max(hi, h);
        if (f < -0.99) back = Math.max(back, h);
      }
    return { y: hi, lo, back };
  };
  const add = (l: CityLot, p: Pick<CityPart, 'x' | 'z' | 'hx' | 'hz'>, kind: Kind, h: number, s: number, lv = level(p, l.fx, l.fz)) => {
    const faces = NORMALS.map((_, k) => faceOf(p, k));
    parts.push({ ...p, y: lv.y, lo: lv.lo, h, kind, seed: s, front: l.front, low: l.low, lod: lodOf(faces), faces });
  };
  let last: Kind | null = null;
  for (const l of plan.lots) {
    const roll = r();
    const roll2 = r();
    const s = Math.floor(r() * 1e9);
    if (l.low) {
      add(l, l, 'low', Math.min(l.h, 4.2), s);
      continue;
    }
    const wide = (l.fx ? l.hz : l.hx) * 2;
    const lv = level(l, l.fx, l.fz);
    if (l.front && hk && lv.back - lv.y > 2.4 && roll < 0.4 && last !== 'terrace') {
      add(l, l, 'terrace', clamp(lv.back - lv.y + 0.4, 2.8, 9), s, lv);
      last = 'terrace';
      continue;
    }
    const by = nearest(l.x, l.z, 'any').d;
    let kind: Kind;
    if (l.front || by < 45) {
      kind = hk ? (roll < 0.52 ? 'tonglau' : roll < 0.8 ? 'slab' : roll < 0.92 ? 'office' : 'tower') : roll < 0.52 ? 'pencil' : roll < 0.7 ? 'mansion' : roll < 0.91 ? 'office' : 'tower';
      // (Never the same big building twice in a row.)
      if (kind === last && (kind === 'tower' || kind === 'office' || kind === 'slab' || kind === 'mansion')) kind = hk ? 'tonglau' : 'pencil';
    } else kind = hk ? (roll < 0.62 ? 'slab' : 'tower') : roll < 0.4 ? 'office' : roll < 0.6 ? 'mansion' : 'tower';
    last = kind;
    const tall = (k: Kind, q: number): number => {
      switch (k) {
        case 'tonglau': return GROUND + 3 * (4 + Math.floor(q * 4.99));
        case 'pencil': return GROUND + 3.3 * (3 + Math.floor(q * 6.99));
        case 'slab': return GROUND + 2.9 * (11 + Math.floor(q * (l.front ? 12 : 26)));
        case 'mansion': return GROUND + 3 * (7 + Math.floor(q * 7.99));
        case 'office': return GROUND + 3.7 * (6 + Math.floor(q * (l.front ? 7 : 14)));
        default: return GROUND + 3.8 * (l.front ? 15 + Math.floor(q * 14) : 16 + Math.floor(q * q * (hk ? 34 : 26)));
      }
    };
    if ((kind === 'tonglau' || kind === 'pencil') && by < 60) {
      // Several narrow houses, wall to wall, each its own width, height and front.
      const want = kind === 'pencil' ? 5.4 + roll2 * 2.6 : 6.6 + roll2 * 3;
      const n = Math.max(1, Math.round(wide / want));
      const cuts = [0];
      for (let k = 0; k < n; k++) cuts.push(cuts[k] + 0.8 + r() * 0.4);
      const all = cuts[n];
      let was = -1;
      for (let k = 0; k < n; k++) {
        const [a, b] = [(cuts[k] / all - 0.5) * wide, (cuts[k + 1] / all - 0.5) * wide];
        const m = (a + b) / 2;
        const half = (b - a) / 2 - (n > 1 ? 0.04 : 0);
        const p = l.fx ? { x: l.x, z: l.z + m, hx: l.hx, hz: half } : { x: l.x + m, z: l.z, hx: half, hz: l.hz };
        let h = tall(kind, r());
        if (Math.abs(h - was) < 1) h += kind === 'pencil' ? 3.3 : 3;
        was = h;
        add(l, p, kind, h, Math.floor(r() * 1e9));
      }
    } else add(l, l, kind, tall(kind, roll2), s, lv);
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
    if (p.lod || p.low || p.kind === 'terrace') continue;
    for (const f of p.faces) {
      // Along the streets driven on, and where the deck passes close by.
      const byDeck = f.role !== 'road' && f.near < 17 && !!deck;
      if (f.role === 'blind' && !byDeck) continue;
      if (f.role === 'street' && !byDeck && r() < 0.5) continue;
      const D = f.nx ? p.hx : p.hz;
      const wall = (u: number) => ({ x: p.x + f.nx * D + f.nz * u, z: p.z + f.nz * D - f.nx * u });
      const top = p.y + p.h;
      const put = (u: number, y0: number, w: number, h: number, from: number, kind: CitySign['art'], over: boolean, i: number) => {
        const q = wall(u);
        const mid = from + w / 2;
        // (Not into a house next door, a pillar or the deck.)
        const [cx, cz, rx, rz] = [q.x + f.nx * mid, q.z + f.nz * mid, Math.abs(f.nx) * (w / 2 + 0.25) + 0.2, Math.abs(f.nz) * (w / 2 + 0.25) + 0.2];
        if (parts.some((o) => o !== p && Math.abs(o.x - cx) < o.hx + rx - 0.1 && Math.abs(o.z - cz) < o.hz + rz - 0.1 && y0 < o.y + o.h && y0 + h > o.lo)) return;
        if (plan.piers.some((o) => Math.abs(o.x - cx) < o.r * 1.2 + rx && Math.abs(o.z - cz) < o.r * 1.2 + rz && y0 < o.top)) return;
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
          const room = W.left[n.i] * 1.15 - verandah(p);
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
  const park = (x: number, z: number, rot: number, model: VehicleModel, s: number): boolean => {
    const gx = (g(x + 1.5, z) - g(x - 1.5, z)) / 3;
    const gz = (g(x, z + 1.5) - g(x, z - 1.5)) / 3;
    const reach = model === 'minibus' ? 3.6 : 2.6;
    if (Math.hypot(gx, gz) > 0.11 || offWall(x, z) < reach + 0.3) return false;
    if (vehicles.some((v) => Math.hypot(v.x - x, v.z - z) < 5.4) || plan.piers.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 2.8)) return false;
    vehicles.push({ x, z, y: g(x, z), rot, gx, gz, model, seed: s });
    return true;
  };
  const runs = new Map(plan.streets.map((s) => [s, stairs(s)]));
  const mix = (q: number): VehicleModel => (q < 0.42 ? 'cab' : q < 0.62 ? 'van' : q < 0.8 ? 'lightVan' : q < 0.9 ? 'pickup' : 'minibus');
  for (const b of plan.barriers) {
    const roll = Math.floor(r() * 3);
    const m = (b.a + b.b) >> 1;
    const edge = W.left[m];
    const nx = -road.dzs[m] * b.side;
    const nz = road.dxs[m] * b.side;
    const [x, z] = [road.xs[m] + nx * edge, road.zs[m] + nz * edge];
    const s = plan.streets.find((t) => Math.abs((t.axis === 'z' ? nx : nz)) < 0.3 && Math.abs((t.axis === 'z' ? x : z) - t.at) < t.half);
    const straight = Math.abs(road.dxs[b.a] - road.dxs[b.b]) + Math.abs(road.dzs[b.a] - road.dzs[b.b]) < 0.1;
    const at = s && b.b - b.a > 5 ? 'mouth' : straight ? 'gap' : 'corner';
    const c: Closure = { side: b.side, a: b.a, b: b.b, at, look: roll, x, z, nx, nz, half: s?.half ?? (b.b - b.a) / 2 };
    closures.push(c);
    if (!s) continue;
    // Down the closed street: something parked across it, then vehicles along its kerbs.
    const dir = Math.sign(s.axis === 'z' ? nz : nx) || 1;
    const t0 = s.axis === 'z' ? z : x;
    const P = (d: number, off: number): [number, number] => (s.axis === 'z' ? [s.at + off, t0 + dir * d] : [t0 + dir * d, s.at + off]);
    const alongRot = s.axis === 'z' ? 0 : Math.PI / 2;
    const stairAt = (d: number) => runs.get(s)!.some(([a, e]) => t0 + dir * d > a - 3 && t0 + dir * d < e + 3);
    if (at === 'mouth' && !stairAt(5) && r() < 0.6) park(...P(5.2 + r() * 1.5, (r() - 0.5) * 1.2), alongRot + Math.PI / 2 + (r() - 0.5) * 0.5, r() < 0.45 ? 'cab' : r() < 0.6 ? 'van' : 'minibus', Math.floor(r() * 1e6));
    for (let d = 14; d < 62; d += 6.2 + r() * 5)
      for (const side of [-1, 1]) {
        const q = r();
        const sd = Math.floor(r() * 1e6);
        if (q < 0.42 || stairAt(d)) continue;
        const [vx, vz] = P(d, side * (s.half - 1.05));
        // (Not in a crossing.)
        if (plan.streets.some((t) => t.axis !== s.axis && Math.abs((t.axis === 'z' ? vx : vz) - t.at) < t.half + 3.5)) continue;
        park(vx, vz, alongRot + (side > 0 ? Math.PI : 0), mix((q - 0.42) / 0.58), sd);
      }
  }
  // Under and beside the deck: where the plan put them.
  for (const c of plan.cars) park(c.x, c.z, c.rot, mix((c.seed % 1000) / 1000) === 'minibus' ? 'cab' : mix((c.seed % 1000) / 1000), c.seed);

  // ---------------------------------------------------------------- lamps, poles, small things, crossings
  const lamps: CityLamp[] = [];
  const poles: CityKit['poles'] = [];
  const small: SmallThing[] = [];
  const zebras: number[] = [];
  const edgeAt = (i: number, side: number, inside: number) => ({ x: road.xs[i] - road.dzs[i] * side * (W.left[i] - inside), z: road.zs[i] + road.dxs[i] * side * (W.left[i] - inside) });
  const gantry = (i: number, pad: number) => [road.startIndex, road.finishIndex, ...road.checkpoints].some((c) => Math.abs(c - i) < pad);
  const bend = (i: number, pad: number) => Math.abs(road.dxs[clamp(i - pad, 0, road.length - 1)] - road.dxs[clamp(i + pad, 0, road.length - 1)]) + Math.abs(road.dzs[clamp(i - pad, 0, road.length - 1)] - road.dzs[clamp(i + pad, 0, road.length - 1)]) > 0.02;
  const shut = (i: number, side: number, pad: number) => closures.some((c) => c.side === side && i > c.a - pad && i < c.b + pad);
  /** The building whose front stands at (x, z), and how far from its nearer edge. */
  const fronts = parts.flatMap((p) => p.faces.filter((f) => f.role === 'road').map((f) => ({ p, f })));
  const frontAt = (x: number, z: number): { p: CityPart; edge: number } | null => {
    for (const { p, f } of fronts) {
      const D = f.nx ? p.hx : p.hz;
      const out = (x - p.x) * f.nx + (z - p.z) * f.nz - D;
      const u = f.half - Math.abs((x - p.x) * f.nz - (z - p.z) * f.nx);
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
      return m.i >= 0 && on(m.i) && Math.hypot(road.xs[m.i] - x, road.zs[m.i] - z) < W.left[m.i] + 1.5;
    });
  };
  let turn = 1;
  let pole = -1;
  const free = (i: number) => i > 6 && i < road.length - 6 && !on(i) && !(deck && i > deck.a - 24 && i < deck.b + 24) && !bend(i, 4) && !gantry(i, 3);
  for (let i = 12; i < road.length - 10; i++) {
    if (on(i) || (deck && i > deck.a - 24 && i < deck.b + 24)) {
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
        const h = narrow ? 5.5 : 7.2;
        const house = frontAt(q.x, q.z);
        if (house && (house.p.h < h + 1.5 || verandah(house.p) || signAt(q.x, q.z, y + h, 0.7))) continue;
        const post = house ? q : edgeAt(j, side, -0.2);
        if (!house && signOver(post.x, post.z)) continue;
        lamps.push({ x: post.x, y, z: post.z, dx: road.dzs[j] * side, dz: -road.dxs[j] * side, arm: narrow ? 1.1 : 2.3, h, wall: !!house });
        break;
      }
    }
    if (!hk && i % 25 === 9 && road.hw[i] < 5.4) {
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
        const walk = W.left[i] - road.hw[i];
        if (q > (narrow ? 0.5 : 0.34) || walk < 1.25 || bend(i, 3) || gantry(i, 4) || i < road.startIndex + 8) continue;
        const kind: SmallKind = shut(i, side, 0) ? 'cone' : hk ? (what < 0.36 ? 'crates' : what < 0.52 ? 'bags' : what < 0.7 ? 'stools' : what < 0.86 ? 'plant' : 'aboard') : what < 0.38 ? 'aboard' : what < 0.62 ? 'plant' : what < 0.8 ? 'crates' : what < 0.9 ? 'bags' : 'cone';
        const p = edgeAt(i, side, 0.42);
        if (poles.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 0.9)) continue;
        small.push({ kind, x: p.x, y: g(p.x, p.z), z: p.z, rot: Math.atan2(road.dzs[i] * side, -road.dxs[i] * side) + (kind === 'aboard' ? Math.PI / 2 : 0) + (turnR - 0.5) * 0.5 });
      }
  }
  for (const c of closures) {
    if (c.at !== 'mouth' || c.b >= W.to - 4 || c.a < road.startIndex + 24) continue;
    const i = c.a - 5;
    if (i > 12 && !on(i) && !bend(i, 5) && !gantry(i, 6) && !zebras.some((z) => Math.abs(z - i) < 34) && road.hw[i] > 3) zebras.push(i);
  }
  // ---------------------------------------------------------------- open corners: a car park or a few trees
  const trees: CityKit['trees'] = [];
  const lines = (axis: 'x' | 'z') => plan.streets.filter((s) => s.axis === axis).sort((p, q) => p.at - q.at);
  const [X, Z] = [lines('z'), lines('x')];
  for (let a = 0; a + 1 < X.length; a++)
    for (let b = 0; b + 1 < Z.length; b++) {
      const [x0, x1, z0, z1] = [X[a].at + X[a].half, X[a + 1].at - X[a + 1].half, Z[b].at + Z[b].half, Z[b + 1].at - Z[b + 1].half];
      if (nearest((x0 + x1) / 2, (z0 + z1) / 2, 'any').d > 38) continue;
      const lots = plan.lots.filter((l) => l.x > x0 - 5 && l.x < x1 + 5 && l.z > z0 - 5 && l.z < z1 + 5);
      const cars = r() < 0.5;
      const rowTurn = r() < 0.5 ? 0 : Math.PI;
      for (let x = x0 + 4.5; x < x1 - 4; x += cars ? 3 : 6.5)
        for (let z = z0 + 5; z < z1 - 4.5; z += cars ? 7.5 : 6.5) {
          const [q, m] = [r(), Math.floor(r() * 1e6)];
          const room = cars ? 3 : 2.6;
          if (q < 0.25 || offWall(x, z) < room + 1.5) continue;
          if (lots.some((l) => Math.abs(l.x - x) < l.hx + (cars ? 1.6 : room) && Math.abs(l.z - z) < l.hz + room)) continue;
          if (plan.piers.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + room + 0.5) || plan.lamps.some((p) => Math.hypot(p.x - x, p.z - z) < room)) continue;
          // Under the deck only cars, and only where it is well up.
          const d = nearest(x, z, 'any');
          const by = d.i >= 0 && on(d.i) && d.d < W.left[d.i] + 4;
          if (by && (!cars || road.ys[d.i] - g(x, z) < 4.5)) continue;
          if (deck && d.i >= 0 && !on(d.i) && underDeck(x, z)) continue;
          if (!cars) trees.push({ x, y: g(x, z), z, s: 0.85 + q * 0.4 });
          else if (!vehicles.some((v) => Math.hypot(v.x - x, v.z - z) < 2.9)) {
            const [gx, gz] = [(g(x + 1.5, z) - g(x - 1.5, z)) / 3, (g(x, z + 1.5) - g(x, z - 1.5)) / 3];
            if (Math.hypot(gx, gz) < 0.11) vehicles.push({ x, z, y: g(x, z), rot: rowTurn, gx, gz, model: q > 0.93 ? 'cab' : q > 0.6 ? 'lightVan' : q > 0.45 ? 'pickup' : 'van', seed: m });
          }
        }
    }
  const evening = hk ? { signs: [], screens: [] } : eveningSigns(parts, signs, plan, lamps, poles, seed);
  return { city, parts, signs, evening, closures, vehicles, small, lamps, poles, trees, zebras };
}

const EVENING_SALT = 0xc2b1;
/** A screen's face stands this far off the wall (m). */
export const SCREEN_OUT = 0.36;

/**
 * What Tokyo lights up after dark, on top of its daytime signs: a second stack up the other edge of a front,
 * large upright signs high over the pavement, screens on the broad facades. Own stream, own list: the day stays
 * as it was.
 */
function eveningSigns(parts: CityPart[], day: CitySign[], plan: CityPlan, lamps: CityLamp[], poles: CityKit['poles'], seed: number): CityKit['evening'] {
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
  const taken = (own: CityPart, x: number, z: number, rx: number, rz: number, y0: number, y1: number): boolean => {
    const hit = (ox: number, oz: number, ax: number, az: number, a: number, b: number) => Math.abs(ox - x) < ax + rx && Math.abs(oz - z) < az + rz && y0 < b && y1 > a;
    if (parts.some((o) => o !== own && hit(o.x, o.z, o.hx, o.hz, o.lo, o.y + o.h + 0.1))) return true;
    if (plan.piers.some((o) => hit(o.x, o.z, o.r * 1.2, o.r * 1.2, -1e9, o.top + 0.3))) return true;
    for (const s of day) if (hit(s.x, s.z, Math.abs(s.nx) * (s.out[1] - s.out[0]) * 0.5 + 0.3, Math.abs(s.nz) * (s.out[1] - s.out[0]) * 0.5 + 0.3, s.y0 - 0.15, s.y1 + 0.15)) return true;
    for (const s of signs) if (hit(s.x, s.z, Math.abs(s.nx) * (s.out[1] - s.out[0]) * 0.5 + 0.3, Math.abs(s.nz) * (s.out[1] - s.out[0]) * 0.5 + 0.3, s.y0 - 0.1, s.y1 + 0.1)) return true;
    for (const s of screens) if (hit(s.x + s.nx * 0.3, s.z + s.nz * 0.3, Math.abs(s.nz) * s.half + 0.35, Math.abs(s.nx) * s.half + 0.35, s.y0 - 0.3, s.y1 + 0.3)) return true;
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
    if (p.lod || p.low || p.kind === 'terrace') continue;
    for (const f of p.faces) {
      if (f.role === 'blind') continue;
      const road = f.role === 'road';
      const rolls = [r(), r(), r(), r(), r(), r()];
      if (!road && f.near > 40) continue;
      const D = f.nx ? p.hx : p.hz;
      const wall = (u: number) => ({ x: p.x + f.nx * D + f.nz * u, z: p.z + f.nz * D - f.nx * u });
      const top = p.y + p.h - 0.4;
      /** One upright sign at `u`, or false if something is there. */
      const blade = (u: number, y0: number, w: number, from: number): boolean => {
        const h = w * 4;
        if (y0 + h > top) return false;
        const q = wall(u);
        const mid = from + w / 2;
        const [x, z] = [q.x + f.nx * mid, q.z + f.nz * mid];
        if (taken(p, x, z, Math.abs(f.nx) * (w / 2) + 0.15, Math.abs(f.nz) * (w / 2) + 0.15, y0, y0 + h)) return false;
        signs.push({ x, z, nx: f.nx, nz: f.nz, out: [from, from + w], wx: q.x, wz: q.z, y0, y1: y0 + h, art: 'blade', k: pickArt(), over: false, i: -1 });
        return true;
      };
      // A screen on a broad facade, two storeys or more up.
      if ((p.kind === 'office' || p.kind === 'tower' || p.kind === 'mansion') && f.half > 3.2 && rolls[0] < 0.6) {
        const half = Math.min(f.half - 0.9, 5.5);
        const S = p.kind === 'mansion' ? 3 : 3.75;
        const y0 = p.y + GROUND + S * (1 + Math.floor(rolls[1] * 2)) + 0.4;
        const q = wall(0);
        if (y0 + half < top && !taken(p, q.x + f.nx * 0.3, q.z + f.nz * 0.3, Math.abs(f.nz) * half + 0.2, Math.abs(f.nx) * half + 0.2, y0, y0 + half)) screens.push({ x: q.x, z: q.z, nx: f.nx, nz: f.nz, half, y0, y1: y0 + half, k: Math.floor(rolls[2] * 4) });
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
