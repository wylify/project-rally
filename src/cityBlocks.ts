// The city round a hand-laid route (cityRoute.ts): a grid of streets, and
// blocks of buildings between them that leave the raised road its room. This
// is the plan only, plain boxes without a look: the megacity kit (package C2)
// replaces the boxes and keeps the plan. See docs/megacity-handover/c0-c1.md.

import type { Elevated, RoadWalls } from './expressway';
import type { LaidRoute } from './cityRoute';
import type { CityKit } from './cityKit';
import { clamp, lerp, stream } from './noise';

/** One building's ground, square to the streets. */
export interface CityLot {
  x: number;
  z: number;
  /** Half sizes along world x and z. */
  hx: number;
  hz: number;
  /** Height over `y`. */
  h: number;
  /** Ground floor level: the highest ground along its front. The ground round it goes down to `lo`:
   *  whatever stands here reaches that far down, so nothing floats on a slope. */
  y: number;
  lo: number;
  /** The way its front faces (unit, along an axis). */
  fx: number;
  fz: number;
  /** Fronts the driven road (its front wall stands on the wall line). */
  front: boolean;
  /** Under or right beside the deck: nothing here may be taller than `h`. */
  low: boolean;
  seed: number;
}

export interface CityPier {
  x: number;
  z: number;
  /** Sample of the deck it carries, and how far across from its centre line it stands. */
  i: number;
  off: number;
  r: number;
  top: number;
}

/** A street of the grid: runs along z at x = at (axis 'z'), or along x at z = at. */
export interface CityStreet {
  axis: 'x' | 'z';
  at: number;
  half: number;
}

export interface CityPlan {
  /** Street level at the start. The city slopes: ask `ground`. */
  y: number;
  /** Street level at (x, z): what the car drives on, never the deck. */
  ground: (x: number, z: number) => number;
  /** The whole city lies level. */
  flat: boolean;
  /** Does the car drive along this street anywhere between two points of it (or up on the deck's ramps)? */
  driven: (s: CityStreet, from: number, to: number) => boolean;
  /** World box the city fills. */
  box: [number, number, number, number];
  streets: CityStreet[];
  lots: CityLot[];
  piers: CityPier[];
  lamps: { x: number; z: number; rot: number }[];
  cars: { x: number; z: number; rot: number; seed: number }[];
  /** Barrier runs along the wall line where no building stands on it: side and samples. */
  barriers: { side: -1 | 1; a: number; b: number }[];
  /** What stands there (cityKit.ts). */
  kit: CityKit | null;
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

/** Half width of the grid's streets, and the least gap between two of them. */
const HALF = 4.3;
const BLOCK = 62;
/** Buildings keep this far from the deck's outer face. */
const DECK_CLEAR = 3.5;
/** Room kept free under the deck's slab for what stands below it. */
const LOW = 4.2;
const PIER_EVERY = 30;
/** The city goes on this far past the road (m). */
const CITY_REACH = 230;

export function planCity(road: CityHost, laid: LaidRoute, deck: Elevated | null, walls: RoadWalls, walk: number, y: number, ground: CityPlan['ground'], seed: number): CityPlan {
  const rng = stream(seed, 0xc171);
  const box = cityBox(road.xs, road.zs);

  // Streets: the driven ones carry on through the city, more between them.
  const own: { x: number[]; z: number[] } = { x: [], z: [] };
  const line = (axis: 'x' | 'z', at: number) => {
    if (!own[axis].some((v) => Math.abs(v - at) < 3)) own[axis].push(at);
  };
  for (const [a, b] of laid.straights) {
    const m = (a + b) >> 1;
    if (Math.abs(road.dzs[m]) > 0.999) line('z', road.xs[m]);
    else if (Math.abs(road.dxs[m]) > 0.999) line('x', road.zs[m]);
  }
  const fill = (list: number[], lo: number, hi: number): number[] => {
    const at = [...list].sort((p, q) => p - q);
    const out: number[] = [...at];
    const ends = [lo, ...at, hi];
    for (let k = 0; k + 1 < ends.length; k++) {
      const gap = ends[k + 1] - ends[k];
      const n = Math.max(1, Math.round(gap / BLOCK));
      for (let j = 1; j < n; j++) out.push(ends[k] + (gap * j) / n);
    }
    return out.sort((p, q) => p - q);
  };
  const X = fill(own.z, box[0], box[1]);
  const Z = fill(own.x, box[2], box[3]);
  // Where the road has widths of its own the blocks are fitted to it: this far out from a street's
  // middle the driven road's wall line reaches, at most, between two points along it (0: not driven there).
  const shaped = laid.shaped;
  const edgeAlong = (axis: 'x' | 'z', at: number, p0: number, p1: number): number => {
    let out = 0;
    const [across, along, dir] = axis === 'z' ? [road.xs, road.zs, road.dzs] : [road.zs, road.xs, road.dxs];
    for (let i = 0; i < road.length; i++) if (Math.abs(across[i] - at) < 0.4 && Math.abs(dir[i]) > 0.99 && along[i] >= p0 && along[i] <= p1 && !deck?.on(i)) out = Math.max(out, walls.left[i], walls.right[i]);
    return out;
  };
  const wide = stream(seed, 0xc172);
  const halves = (axis: 'x' | 'z', list: number[]): number[] =>
    list.map((at) => {
      if (!shaped) return HALF;
      const roll = 3 + wide() * 1.5;
      let hw = 0;
      for (const [a, b] of laid.straights) {
        const m = (a + b) >> 1;
        if (Math.abs((axis === 'z' ? road.xs : road.zs)[m] - at) < 0.4 && Math.abs((axis === 'z' ? road.dzs : road.dxs)[m]) > 0.99) hw = Math.max(hw, road.hw[m]);
      }
      return hw || roll;
    });
  const HX = halves('z', X);
  const HZ = halves('x', Z);
  const streets: CityStreet[] = [...X.map((at, k) => ({ axis: 'z' as const, at, half: HX[k] })), ...Z.map((at, k) => ({ axis: 'x' as const, at, half: HZ[k] }))];

  // How near the deck comes to a rectangle (from its outer face), and the lowest it is there.
  const deckOver = (x: number, z: number, hx: number, hz: number): { gap: number; low: number } => {
    let gap = Infinity;
    let low = Infinity;
    const all = deck?.over(x, z, hx, hz, DECK_CLEAR);
    if (all) return all;
    if (deck)
      for (let i = deck.a; i <= deck.b; i += 2) {
        const dx = Math.max(0, Math.abs(road.xs[i] - x) - hx);
        const dz = Math.max(0, Math.abs(road.zs[i] - z) - hz);
        const g = Math.hypot(dx, dz) - road.hw[i] - 0.8;
        gap = Math.min(gap, g);
        if (g < DECK_CLEAR) low = Math.min(low, road.ys[i] - ground(x, z));
      }
    return { gap, low };
  };
  // The driven streets: how far a rectangle stays off the wall line (samples not on the deck).
  const streetGap = (x: number, z: number, hx: number, hz: number): number => {
    let gap = Infinity;
    for (let i = 0; i < road.length; i += 2) {
      if (deck?.on(i)) continue;
      const dx = Math.max(0, Math.abs(road.xs[i] - x) - hx);
      const dz = Math.max(0, Math.abs(road.zs[i] - z) - hz);
      gap = Math.min(gap, Math.hypot(dx, dz) - Math.min(walls.left[i], walls.right[i]));
    }
    return gap;
  };

  const lots: CityLot[] = [];
  const level = (l: Pick<CityLot, 'x' | 'z' | 'hx' | 'hz' | 'fx' | 'fz'>): { y: number; lo: number } => {
    let hi = -Infinity;
    let lo = Infinity;
    for (let u = -1; u <= 1.001; u += 0.25)
      for (let v = -1; v <= 1.001; v += 0.25) {
        const h = ground(l.x + u * l.hx, l.z + v * l.hz);
        lo = Math.min(lo, h);
        if ((l.fx ? u * l.fx : v * l.fz) > 0.99) hi = Math.max(hi, h);
      }
    return { y: hi, lo };
  };
  const add = (l: Omit<CityLot, 'y' | 'lo'>) => lots.push({ ...l, ...level(l) });
  const put = (x: number, z: number, hx: number, hz: number, fx: number, fz: number): void => {
    const s = Math.floor(rng() * 1e6);
    const roll = rng();
    const tall = rng();
    if (hx < 3 || hz < 3) return;
    const over = deckOver(x, z, hx, hz);
    let gap = streetGap(x, z, hx, hz);
    if (gap < -0.02 && gap > -3) {
      // The street is wider here: the front stands back.
      x += (fx * gap) / 2;
      z += (fz * gap) / 2;
      hx += (Math.abs(fx) * gap) / 2;
      hz += (Math.abs(fz) * gap) / 2;
      gap = streetGap(x, z, hx, hz);
    }
    if (shaped && gap < -0.02) {
      // The road cuts this corner of the block: the largest part of the ground clear of it.
      const [x0, x1, z0, z1] = [x - hx, x + hx, z - hz, z + hz];
      const [ox, oz, wx, wz] = [x, z, hx, hz];
      let best = 0;
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          for (let cx = 0; cx < 2 * wx - 6; cx += 0.5)
            for (let cz = 0; cz < 2 * wz - 6; cz += 0.5) {
              const area = (x1 - x0 - cx) * (z1 - z0 - cz);
              if (area <= best) break;
              const r = [ox + (sx * cx) / 2, oz + (sz * cz) / 2, (x1 - x0 - cx) / 2, (z1 - z0 - cz) / 2];
              const g = streetGap(r[0], r[1], r[2], r[3]);
              if (g < -0.02) continue;
              best = area;
              [x, z, hx, hz] = r;
              gap = g;
              break;
            }
      if (hx < 3 || hz < 3) return;
    }
    if (gap < -0.1) return;
    // (Behind an expressway's solid barriers nobody sees what is down there: highwaySides.ts sets what rises over them.)
    if (gap > 60 && deck?.screened(x, z)) return;
    const front = gap < 0.6;
    if (over.gap < DECK_CLEAR) {
      // Beside a ramp there is no room under it; further along something low fits.
      if (over.low < LOW + 3 || roll < 0.45) return;
      add({ x, z, hx: hx - 0.3, hz: hz - 0.3, h: 3 + tall * (LOW - 3), fx, fz, front, low: true, seed: s });
      return;
    }
    // Taller along the expressway and away from the streets driven on.
    const h = over.gap < 40 ? 22 + tall * 42 : front ? 11 + tall * 24 : 16 + tall * tall * 80;
    add({ x, z, hx, hz, h: Math.round(h / 3.2) * 3.2 + 1, fx, fz, front, low: false, seed: s });
  };
  const inset = HALF + walk;
  for (let a = 0; a + 1 < X.length; a++)
    for (let c = 0; c + 1 < Z.length; c++) {
      const E = shaped
        ? [edgeAlong('z', X[a], Z[c], Z[c + 1]), edgeAlong('z', X[a + 1], Z[c], Z[c + 1]), edgeAlong('x', Z[c], X[a], X[a + 1]), edgeAlong('x', Z[c + 1], X[a], X[a + 1])]
        : [0, 0, 0, 0];
      const bx0 = X[a] + (E[0] || (shaped ? HX[a] + walk : inset));
      const bx1 = X[a + 1] - (E[1] || (shaped ? HX[a + 1] + walk : inset));
      const bz0 = Z[c] + (E[2] || (shaped ? HZ[c] + walk : inset));
      const bz1 = Z[c + 1] - (E[3] || (shaped ? HZ[c + 1] + walk : inset));
      const w = bx1 - bx0;
      const d = bz1 - bz0;
      if (w < 8 || d < 8) continue;
      // Two rows back to back, each facing its street; lots 14 to 24 m wide.
      // (The rows look at the driven road where there is one.)
      const own = E[2] + E[3] - E[0] - E[1];
      const alongX = own ? own > 0 : w >= d;
      const long = alongX ? w : d;
      const deep = alongX ? d : w;
      const rows = deep > 26 ? 2 : 1;
      for (let r = 0; r < rows; r++) {
        const n = Math.max(1, Math.round(long / (15 + rng() * 9)));
        for (let k = 0; k < n; k++) {
          const u = (long * (k + 0.5)) / n;
          const hu = long / n / 2 - (n > 1 ? 0.35 : 0);
          const hv = deep / rows / 2 - (rows > 1 ? 0.6 : 0);
          const v = rows === 1 ? deep / 2 : r === 0 ? hv : deep - hv;
          const f = r === 0 ? -1 : 1;
          const l = alongX ? { x: bx0 + u, z: bz0 + v, hx: hu, hz: hv } : { x: bx0 + v, z: bz0 + u, hx: hv, hz: hu };
          if (shaped) {
            // Where the road is narrower along this one house, its walls come forward to it.
            const e = [
              E[0] && l.x - l.hx < bx0 + 0.01 ? X[a] + (edgeAlong('z', X[a], l.z - l.hz, l.z + l.hz) || E[0]) : l.x - l.hx,
              E[1] && l.x + l.hx > bx1 - 0.01 ? X[a + 1] - (edgeAlong('z', X[a + 1], l.z - l.hz, l.z + l.hz) || E[1]) : l.x + l.hx,
              E[2] && l.z - l.hz < bz0 + 0.01 ? Z[c] + (edgeAlong('x', Z[c], l.x - l.hx, l.x + l.hx) || E[2]) : l.z - l.hz,
              E[3] && l.z + l.hz > bz1 - 0.01 ? Z[c + 1] - (edgeAlong('x', Z[c + 1], l.x - l.hx, l.x + l.hx) || E[3]) : l.z + l.hz,
            ];
            [l.x, l.z, l.hx, l.hz] = [(e[0] + e[1]) / 2, (e[2] + e[3]) / 2, (e[1] - e[0]) / 2, (e[3] - e[2]) / 2];
          }
          put(l.x, l.z, l.hx, l.hz, alongX ? 0 : f, alongX ? f : 0);
        }
      }
    }

  // ---- piers: under the middle, else on two legs astride the street, else a little further on.
  const inStreet = (x: number, z: number, r: number): boolean =>
    streets.some((s) => Math.abs((s.axis === 'z' ? x : z) - s.at) < s.half + r + 0.2) || streetGapAt(x, z) < r + 0.3;
  const streetGapAt = (x: number, z: number): number => {
    let gap = Infinity;
    for (let i = 0; i < road.length; i += 2) if (!deck?.on(i)) gap = Math.min(gap, Math.hypot(road.xs[i] - x, road.zs[i] - z) - Math.min(walls.left[i], walls.right[i]));
    return gap;
  };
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
  const clear = lots.filter((l) => !l.low || !piers.some((p) => Math.abs(p.x - l.x) < l.hx + p.r + 0.3 && Math.abs(p.z - l.z) < l.hz + p.r + 0.3));

  // ---- barriers: wherever the wall line has no building on it.
  const barriers: CityPlan['barriers'] = [];
  for (const side of [-1, 1] as const) {
    const edge = side < 0 ? walls.left : walls.right;
    let from = -1;
    for (let i = walls.from; i <= walls.to + 1; i++) {
      let open = false;
      if (i <= walls.to && !deck?.on(i)) {
        const x = road.xs[i] - road.dzs[i] * side * (edge[i] + 0.4);
        const z = road.zs[i] + road.dxs[i] * side * (edge[i] + 0.4);
        open = !clear.some((l) => l.front && Math.abs(x - l.x) <= l.hx + 0.6 && Math.abs(z - l.z) <= l.hz + 0.6);
      }
      if (open && from < 0) from = i;
      if (!open && from >= 0) {
        barriers.push({ side, a: Math.max(walls.from, from - 1), b: Math.min(walls.to, i) });
        from = -1;
      }
    }
  }

  // ---- lamps and parked cars along the grid (not on the driven streets, nor in a pier).
  const lamps: CityPlan['lamps'] = [];
  const cars: CityPlan['cars'] = [];
  const near = (x: number, z: number) => {
    // Only where it can be seen from the raised road.
    if (!deck) return false;
    return deck.at(x, z) && deck.hit.d < 42;
  };
  // Room under the deck for something this high (none beside a ramp's foot: the ramp is solid there).
  const clearOver = (x: number, z: number, r: number, h: number) => {
    if (!deck || !deck.at(x, z)) return true;
    const i = deck.hit.i;
    if (deck.hit.d > road.hw[i] + 1 + r) return true;
    let low = Infinity;
    for (let k = Math.max(deck.a, i - 5); k <= Math.min(deck.b, i + 5); k++) low = Math.min(low, road.ys[k] - ground(x, z));
    return low > Math.max(h + 2.2, 5.6);
  };
  const crossing = (s: CityStreet, t: number) => (s.axis === 'z' ? Z : X).some((v) => Math.abs(v - t) < HALF + 5);
  for (const s of streets) {
    const [lo, hi] = s.axis === 'z' ? [box[2], box[3]] : [box[0], box[1]];
    for (let t = lo + 8; t < hi; t += 7) {
      const roll = rng();
      const which = rng() < 0.5 ? -1 : 1;
      const cs = Math.floor(rng() * 1e6);
      if (crossing(s, t)) continue;
      const p = (off: number) => (s.axis === 'z' ? { x: s.at + off, z: t } : { x: t, z: s.at + off });
      const lampHere = Math.round((t - lo - 8) / 7) % 4 === 0;
      const q = p(which * (s.half + 0.7));
      const c = p(which * (s.half - 1.1));
      if (lampHere && clearOver(q.x, q.z, 1.4, 5.3) && near(q.x, q.z) && streetGapAt(q.x, q.z) > 1 && !piers.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < o.r + 0.6)) lamps.push({ ...q, rot: s.axis === 'z' ? (which > 0 ? -Math.PI / 2 : Math.PI / 2) : which > 0 ? Math.PI : 0 });
      else if (roll < 0.42 && clearOver(c.x, c.z, 2.3, 1.5) && near(c.x, c.z) && streetGapAt(c.x, c.z) > 3 && !piers.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < o.r + 2.6)) cars.push({ ...c, rot: (s.axis === 'z' ? 0 : Math.PI / 2) + (which > 0 ? Math.PI : 0), seed: cs });
    }
  }
  const driven = (s: CityStreet, from: number, to: number): boolean => {
    const [across, along] = s.axis === 'z' ? [road.xs, road.zs] : [road.zs, road.xs];
    for (let i = 0; i < road.length; i++) if (Math.abs(across[i] - s.at) < 3 && along[i] > from && along[i] < to) return true;
    return false;
  };
  return { y, ground, flat: !laid.rise.some((v) => v), driven, box, streets, lots: clear, piers, lamps, cars, barriers, kit: null, walk };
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
  const line = (axis: 'x' | 'z') => plan.streets.filter((s) => s.axis === axis).map((s) => s.at);
  const [X, Z] = [line('z'), line('x')];
  const [x0, x1, z0, z1] = [Math.min(...X) + 3, Math.max(...X) - 3, Math.min(...Z) + 3, Math.max(...Z) - 3];
  return (x, z, y) => (x > x0 && x < x1 && z > z0 && z < z1 ? y - SUNK : y);
}

/** Steeper than this a side street is a flight of steps. */
export const STAIR_GRADE = 0.13;

/** Runs of a street as steps or tarmac: [from, to] along it. */
export function stairRuns(plan: CityPlan, s: CityStreet): [number, number][] {
  if (plan.flat) return [];
  const [lo, hi] = s.axis === 'z' ? [plan.box[2], plan.box[3]] : [plan.box[0], plan.box[1]];
  const at = (t: number) => (s.axis === 'z' ? plan.ground(s.at, t) : plan.ground(t, s.at));
  const cross = plan.streets.filter((o) => o.axis !== s.axis).sort((a, b) => a.at - b.at);
  const out: [number, number][] = [];
  // Block by block: from pavement to pavement of the streets it joins.
  for (let k = 0; k + 1 < cross.length; k++) {
    const a = Math.max(lo, cross[k].at + cross[k].half + plan.walk + 0.5);
    const b = Math.min(hi, cross[k + 1].at - cross[k + 1].half - plan.walk - 0.5);
    if (b - a < 12 || plan.driven(s, a, b)) continue;
    let steep = 0;
    for (let t = a; t + 6 <= b; t += 3) steep = Math.max(steep, Math.abs(at(t + 6) - at(t)) / 6);
    if (steep > STAIR_GRADE) out.push([a, b]);
  }
  return out;
}
