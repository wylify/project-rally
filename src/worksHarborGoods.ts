// What of the harbor's large goods (siteKitHarbor.ts) stands on the ground and
// stops a car: pieces in the good's own frame, heights over its foot. A good not
// named here is as solid as its box.

export interface SolidPart {
  u: number;
  v: number;
  hw: number;
  hd: number;
  y0: number;
  y1: number;
}
// Large ships (worksHarborLiner.ts, siteKitHarborLiner.ts).
/** Height of the lowest car deck over the quay (m). */
export const LOW = 1.45;
/** Half the casing between the two lanes; from a lane's middle to the ship's side. */
export const CASE = 4.4;
export const LANE = 7;
/** Room under a ship's upper works where the way goes through beneath them. */
export const UNDER = 5.7;
/** From the lowest deck to the open one of a cargo ship with deep holds, and of an old one being scrapped: the drawing knows them by it. */
export const DEEP = 7.4;
export const WRECK = 6.4;
/** How far the stern reaches out behind the decks: with the way in through it, and closed. */
export const AFT = 4.4;
export const STERN = 7.8;
/** How high the planks lie over what is leapt across. */
export const ROOFS = 1.52;
/** Ramps that throw a car up, as `EASE` in worksLay.ts: from one deck over the edge of the next, and one set up on a deck. */
export const LEAP: [number, number][] = [[0, 0], [0.1, 0.035], [0.22, 0.14], [1, 1]];
export const KICK: [number, number][] = [[0, 0], [0.3, 0.16], [1, 1]];
/** Share of the height at `t` of the way up such a slope. */
export function profile(how: readonly [number, number][], t: number): number {
  let i = 0;
  while (i < how.length - 2 && t > how[i + 1][0]) i++;
  const [a, b] = [how[i], how[i + 1]];
  return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
}

type Sized = { k: string; w: number; h: number; d: number };

/** Legs at the four corners of w by d, tied along z near the ground: two long feet. */
const feet = (g: Sized, hw: number): SolidPart[] => [-1, 1].map((s) => ({ u: (s * g.w) / 2, v: 0, hw, hd: g.d / 2, y0: 0, y1: g.h }));

/** Where the booths of a check-in `w` m wide stand. */
export const boothsOf = (w: number): number[] => {
  const k = Math.round((w / 2 - 4.95) / 8);
  return Array.from({ length: 2 * (k + 1) }, (_, i) => (i - k - 0.5) * 8);
};

const PARTS: Record<string, (g: Sized) => SolidPart[]> = {
  sts: (g) => feet(g, 0.95),
  // (All its gaps but the middle one have their boom down.)
  booths: (g) => {
    const at = boothsOf(g.w);
    return [...at.map((u) => ({ u, v: 0, hw: 0.8, hd: 2, y0: 0, y1: g.h })), ...at.slice(1).flatMap((u, i) => (u - at[i] < 9 && u * at[i] > 0 ? [{ u: (u + at[i]) / 2, v: 0.6, hw: 3.1, hd: 0.12, y0: 0, y1: 1.1 }] : []))];
  },
  gangway: (g) => [{ u: g.w * 0.1, v: 0, hw: 0.8, hd: 1.4, y0: 0, y1: g.h }],
  luff: (g) => [{ u: 0, v: 0, hw: g.w / 2, hd: g.d / 2, y0: 0, y1: g.h * 0.4 }],
  // (As far as the ship is full; its bow is over the car's head.)
  hull: (g) => [
    { u: 0, v: -5, hw: g.w / 2, hd: g.d / 2 - 5, y0: 0, y1: g.h },
    { u: 0, v: g.d / 2 - 6, hw: g.w * 0.36, hd: 4, y0: 0, y1: g.h },
  ],
  // The upper works of a ship: on its sides and its casing, the way through beneath.
  // (No wider than the rails that run on past it: nobody catches a corner.)
  shiptower: (g) => [-1, 0, 1].map((q) => ({ u: q * (g.w / 2 - 0.3), v: 0, hw: q ? 0.3 : CASE - 0.18, hd: g.d / 2, y0: 0, y1: UNDER + g.h })),
};

export const harborSolids = (g: Sized): SolidPart[] | null => PARTS[g.k]?.(g) ?? null;

/** Lying low, but seen from afar all the same. */
export const FAR_GOODS = new Set(['track', 'pool', 'boxes', 'barge', 'craneway', 'dockgate', 'ferry', 'ferryin', 'dinghy', 'shipdeck', 'shiphead', 'shipramp', 'shiprise', 'shiptop', 'holddeck', 'cargotop', 'shipleap', 'kicker', 'liftwell', 'overcars', 'overcargo', 'offramp', 'shipside', 'shipopen', 'shiptrim', 'shipname', 'shipdoor', 'shipstern', 'shipbow', 'hatch', 'shipwind', 'openhatch', 'bulkhead', 'coaming', 'hatchlid', 'lostdeck', 'wreckside', 'wreckstern', 'wreckhouse', 'wreckbow', 'hullblock']);

/** Pools of light under it at night: u, v, how wide (m), how bright. */
export function floodOf(g: Sized): [number, number, number, number][] {
  if (g.k === 'sts') return [[0, 0, 22, 1], [g.w / 2 + 1, 0, 14, 0.7]];
  if (g.k === 'booths') return boothsOf(g.w).filter((_, i) => i % 2 === 0).map((u) => [u + 4, 0, 12, 0.8]);
  if (g.k === 'hull') return [[-g.w / 2 - 5, 0, 15, 0.8], [g.w / 2 + 5, 0, 15, 0.8], [0, g.d / 2 + 6, 15, 0.9]];
  return [];
}
