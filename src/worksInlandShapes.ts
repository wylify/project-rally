// What the inland kinds of works (worksInland.ts) set up that is more than a
// box: which parts of it a car runs into, and how high it leaves the way under
// it. Data only; drawn by siteKitInland.ts, found by the same name (`SiteGood.k`).

import type { SiteGood } from './siteYard';

/** A solid part in the good's own frame: middle, half sizes, from and to which height over its foot. `round`: a post or drum of that radius (`hw`). */
export interface SolidPart {
  x: number;
  z: number;
  hw: number;
  hd: number;
  y0: number;
  y1: number;
  round?: boolean;
  /** Turned against the good. */
  rot?: number;
}

/** Underside of a cooling tower's shell over its foot (m), and how many pairs of legs carry it. */
export const TOWER_FOOT = 8.4;
export const TOWER_LEGS = 14;
/** The openings between legs kept for the way: `seed` holds them as (in, out) leg numbers. */
export const towerGates = (g: Pick<SiteGood, 'seed'>): [number, number] => [g.seed % 100, Math.floor(g.seed / 100) % 100];
/** Radius of the ring its legs stand on. */
export const towerRing = (g: Pick<SiteGood, 'w'>): number => g.w / 2 - 0.9;

/** Radius of a rotary kiln, and where along it its piers stand; `seed % 10`: the one left out for a road to pass under (9: none). */
export const KILN_R = 2.5;
export const kilnPiers = (g: Pick<SiteGood, 'd' | 'seed'>): number[] => {
  const n = Math.max(2, Math.round(g.d / 17));
  return Array.from({ length: n }, (_, k) => k).filter((k) => k !== g.seed % 10 || n < 4).map((k) => ((k + 0.5) / n - 0.5) * g.d);
};

const box = (x: number, z: number, hw: number, hd: number, y1: number, y0 = 0): SolidPart => ({ x, z, hw, hd, y0, y1 });
const post = (x: number, z: number, r: number, y1: number): SolidPart => ({ x, z, hw: r, hd: r, y0: 0, y1, round: true });

/** Goods that are not one solid box. */
const PARTS: Record<string, (g: Pick<SiteGood, 'w' | 'd' | 'h' | 'seed'>) => SolidPart[]> = {
  /** A cooling tower one can drive through: its legs, but for the two openings. */
  opentower: (g) => {
    const R = towerRing(g);
    const [a, b] = towerGates(g);
    return Array.from({ length: TOWER_LEGS }, (_, k) => k).filter((k) => k !== a && k !== b).map((k) => {
      const t = ((k + 0.5) / TOWER_LEGS) * Math.PI * 2;
      const half = R * Math.sin(Math.PI / TOWER_LEGS);
      return { x: Math.sin(t) * R * Math.cos(Math.PI / TOWER_LEGS), z: Math.cos(t) * R * Math.cos(Math.PI / TOWER_LEGS), hw: half, hd: 0.5, y0: 0, y1: TOWER_FOOT, rot: t };
    });
  },
  coolingtower: (g) => [post(0, 0, g.w / 2, g.h)],
  gascone: (g) => [post(0, 0, g.w / 2, g.h)],
  bigsilo: (g) => [post(0, 0, g.w / 2, g.h)],
  watertower: (g) => [post(0, 0, 2.2, g.h)],
  deadstack: (g) => [post(0, 0, g.w / 2, g.h)],
  kiln: (g) => kilnPiers(g).map((z) => box(0, z, 1.5, 1.3, g.h - KILN_R)),
  /** Four legs and nothing between them. */
  preheat: (g) => [-1, 1].flatMap((i) => [-1, 1].map((j) => box(i * (g.w / 2 - 0.7), j * (g.d / 2 - 0.7), 0.7, 0.7, g.h))),
  portal: (g) => [-1, 1].map((i) => box(i * (g.w / 2 - 0.4), 0, 0.4, 0.4, g.h)),
  signals: (g) => [-1, 1].map((i) => box(i * (g.w / 2 - 0.5), 0, 0.5, 0.7, g.h)),
  skybridge: () => [],
  beltbridge: (g) => (g.w > 34 ? [-1, 1].map((i) => box(i * (g.w / 2 - 1), 0, 0.5, 1.3, g.h)) : []),
  /** A roof on posts, open all round; `seed` even: no post in the middle row. */
  polebarn: (g) => barnPosts(g).map(([x, z]) => box(x, z, 0.24, 0.24, g.h)),
  track: () => [],
  pool: () => [],
  /** Standing walls of a roofless hall, whatever is left of them. */
  shellwall: (g) => [box(0, 0, g.w / 2, 0.4, g.h)],
  /** An arch over the way between two pieces of wall. */
  shellarch: (g) => [-1, 1].map((i) => box(i * (g.w / 2 - 1.1), 0, 1.1, 0.55, g.h)),
  spruce: () => [post(0, 0, 0.36, 5)],
  parktree: () => [post(0, 0, 0.3, 4)],
  birchtree: () => [post(0, 0, 0.24, 5)],
  flags: (g) => [-1, 0, 1].map((k) => post(k * g.w * 0.4, 0, 0.14, g.h)),
  turntable: (g) => [post(0, 0, g.w / 2, 1)],
  roundisle: (g) => [post(0, 0, g.w / 2, 0.5)],
  steampipe: (g) => [-1, 1].map((i) => box(i * (g.w / 2 - 0.5), 0, 0.4, 0.4, g.h)),
};

/** Where the posts of an open barn stand. */
export function barnPosts(g: Pick<SiteGood, 'w' | 'd'>): [number, number][] {
  const n = Math.max(1, Math.round(g.d / 11));
  return Array.from({ length: n + 1 }, (_, k) => k).flatMap((k) => [-1, 1].map((s): [number, number] => [s * (g.w / 2 - 1), (k / n - 0.5) * (g.d - 2)]));
}

/** Its solid parts, or null: a thing like any other, one box. */
export const partsOf = (g: Pick<SiteGood, 'k' | 'w' | 'd' | 'h' | 'seed'>): SolidPart[] | null => PARTS[g.k]?.(g) ?? null;

/** What passes over the way: half its size across and along, and its underside over its foot. Null: nothing does. */
export function overOf(g: Pick<SiteGood, 'k' | 'w' | 'd' | 'h' | 'y'>): { hw: number; hd: number; y: number } | null {
  switch (g.k) {
    case 'kiln': return { hw: KILN_R, hd: g.d / 2, y: g.h - KILN_R - 0.5 };
    case 'preheat': return { hw: g.w / 2, hd: g.d / 2, y: 7 };
    case 'portal': return { hw: g.w / 2, hd: 0.8, y: g.h - 1.6 };
    case 'signals': return { hw: g.w / 2, hd: 0.8, y: g.h - 1.9 };
    case 'skybridge': return { hw: g.w / 2, hd: g.d / 2, y: 0 };
    case 'beltbridge': return { hw: g.w / 2, hd: g.d / 2, y: g.h - 0.4 };
    case 'polebarn': return { hw: g.w / 2, hd: g.d / 2, y: g.h - 0.5 };
    case 'shellarch': return { hw: g.w / 2 - 2.2, hd: 0.6, y: 5.6 };
    case 'steampipe': return { hw: g.w / 2, hd: 0.7, y: g.h - 1 };
    default: return null;
  }
}

/** Roofs that keep rain, snow and sun off. */
export const ROOFED = new Set(['polebarn']);

/** Long things: what they take of the ground is not one circle. */
const LONG = new Set(['coalridge', 'ashridge', 'clinkerridge', 'barkridge', 'logwall', 'plankstack', 'runner', 'shaftfurnace', 'crag', 'switchbay', 'hedge', 'lograft']);

/** The ground a thing takes, as circles in the frame it lies in. */
export function circlesOf(g: SiteGood): { x: number; z: number; r: number }[] {
  const at = (x: number, z: number, r: number) => ({ x: g.x + x * Math.cos(g.rot) + z * Math.sin(g.rot), z: g.z - x * Math.sin(g.rot) + z * Math.cos(g.rot), r });
  if (g.k === 'pool') {
    // (Water: nothing is set down in it.)
    const [a, b] = [Math.max(1, Math.ceil(g.w / 6)), Math.max(1, Math.ceil(g.d / 6))];
    return Array.from({ length: a * b }, (_, i) => at((((i % a) + 0.5) / a - 0.5) * g.w, ((Math.floor(i / a) + 0.5) / b - 0.5) * g.d, 3.6));
  }
  const parts = partsOf(g);
  if (parts) return parts.map((q) => at(q.x, q.z, q.round ? q.hw : Math.hypot(q.hw, q.hd)));
  if (!LONG.has(g.k)) return [{ x: g.x, z: g.z, r: Math.hypot(g.w, g.d) / 2 }];
  const [a, b] = [Math.max(g.w, g.d), Math.min(g.w, g.d)];
  const n = Math.max(1, Math.ceil(a / Math.max(3, b)));
  return Array.from({ length: n }, (_, k) => ((k + 0.5) / n - 0.5) * a).map((t) => (g.w > g.d ? at(t, 0, b * 0.62) : at(0, t, b * 0.62)));
}
