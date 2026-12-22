// The city round a hand-laid route (cityRoute.ts): a grid of streets, and
// blocks of buildings between them that leave the raised road its room. This
// is the plan only, plain boxes without a look: the megacity kit (package C2)
// replaces the boxes and keeps the plan. See docs/megacity-handover/c0-c1.md.

import type { Elevated, RoadWalls } from './expressway';
import type { LaidRoute } from './cityRoute';
import { clamp, stream } from './noise';

/** One building's ground, square to the streets. */
export interface CityLot {
  x: number;
  z: number;
  /** Half sizes along world x and z. */
  hx: number;
  hz: number;
  h: number;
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
  y: number;
  /** World box the city fills. */
  box: [number, number, number, number];
  streets: CityStreet[];
  lots: CityLot[];
  piers: CityPier[];
  lamps: { x: number; z: number; rot: number }[];
  cars: { x: number; z: number; rot: number; seed: number }[];
  /** Barrier runs along the wall line where no building stands on it: side and samples. */
  barriers: { side: -1 | 1; a: number; b: number }[];
  /** Pavement width (m), building line to road edge. */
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

export function planCity(road: CityHost, laid: LaidRoute, deck: Elevated | null, walls: RoadWalls, walk: number, y: number, seed: number): CityPlan {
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
  const streets: CityStreet[] = [...X.map((at) => ({ axis: 'z' as const, at, half: HALF })), ...Z.map((at) => ({ axis: 'x' as const, at, half: HALF }))];

  // How near the deck comes to a rectangle (from its outer face), and the lowest it is there.
  const deckOver = (x: number, z: number, hx: number, hz: number): { gap: number; low: number } => {
    let gap = Infinity;
    let low = Infinity;
    if (deck)
      for (let i = deck.a; i <= deck.b; i += 2) {
        const dx = Math.max(0, Math.abs(road.xs[i] - x) - hx);
        const dz = Math.max(0, Math.abs(road.zs[i] - z) - hz);
        const g = Math.hypot(dx, dz) - road.hw[i] - 0.8;
        gap = Math.min(gap, g);
        if (g < DECK_CLEAR) low = Math.min(low, road.ys[i] - y);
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
    if (gap < -0.1) return;
    const front = gap < 0.6;
    if (over.gap < DECK_CLEAR) {
      // Beside a ramp there is no room under it; further along something low fits.
      if (over.low < LOW + 3 || roll < 0.45) return;
      lots.push({ x, z, hx: hx - 0.3, hz: hz - 0.3, h: 3 + tall * (LOW - 3), fx, fz, front, low: true, seed: s });
      return;
    }
    // Taller along the expressway and away from the streets driven on.
    const h = over.gap < 40 ? 22 + tall * 42 : front ? 11 + tall * 24 : 16 + tall * tall * 80;
    lots.push({ x, z, hx, hz, h: Math.round(h / 3.2) * 3.2 + 1, fx, fz, front, low: false, seed: s });
  };
  const inset = HALF + walk;
  for (let a = 0; a + 1 < X.length; a++)
    for (let c = 0; c + 1 < Z.length; c++) {
      const bx0 = X[a] + inset;
      const bx1 = X[a + 1] - inset;
      const bz0 = Z[c] + inset;
      const bz1 = Z[c + 1] - inset;
      const w = bx1 - bx0;
      const d = bz1 - bz0;
      if (w < 8 || d < 8) continue;
      // Two rows back to back, each facing its street; lots 14 to 24 m wide.
      const alongX = w >= d;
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
          if (alongX) put(bx0 + u, bz0 + v, hu, hv, 0, f);
          else put(bx0 + v, bz0 + u, hv, hu, f, 0);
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
    while (next < deck.b && road.ys[next] - y < 5) next++;
    for (let i = next; i < deck.b && road.ys[i] - y >= 5; ) {
      let done = -1;
      for (const d of [0, 3, -3, 6, -6, 9, -9, 12, -12]) {
        const k = i + d;
        if (k <= next - 1 || k >= deck.b || road.ys[k] - y < 4.8) continue;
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
    for (let k = Math.max(deck.a, i - 5); k <= Math.min(deck.b, i + 5); k++) low = Math.min(low, road.ys[k] - y);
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
  return { y, box, streets, lots: clear, piers, lamps, cars, barriers, walk };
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

/** Is (x, z) inside the city's levelled ground, 0 (well outside) .. 1? */
export function cityShare(box: CityPlan['box'], x: number, z: number, fade = 260): number {
  const out = Math.hypot(Math.max(0, box[0] - x, x - box[1]), Math.max(0, box[2] - z, z - box[3]));
  return 1 - clamp(out / fade, 0, 1);
}
