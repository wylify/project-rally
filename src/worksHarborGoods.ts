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
type Sized = { k: string; w: number; h: number; d: number };

/** Legs at the four corners of w by d, tied along z near the ground: two long feet. */
const feet = (g: Sized, hw: number): SolidPart[] => [-1, 1].map((s) => ({ u: (s * g.w) / 2, v: 0, hw, hd: g.d / 2, y0: 0, y1: g.h }));

const PARTS: Record<string, (g: Sized) => SolidPart[]> = {
  sts: (g) => feet(g, 0.95),
  luff: (g) => [{ u: 0, v: 0, hw: g.w / 2, hd: g.d / 2, y0: 0, y1: g.h * 0.4 }],
  // (As far as the ship is full; its bow is over the car's head.)
  hull: (g) => [
    { u: 0, v: -5, hw: g.w / 2, hd: g.d / 2 - 5, y0: 0, y1: g.h },
    { u: 0, v: g.d / 2 - 6, hw: g.w * 0.36, hd: 4, y0: 0, y1: g.h },
  ],
};

export const harborSolids = (g: Sized): SolidPart[] | null => PARTS[g.k]?.(g) ?? null;

/** Lying low, but seen from afar all the same. */
export const FAR_GOODS = new Set(['boxes', 'barge', 'craneway', 'dockgate', 'ferry', 'ferryin', 'dinghy']);
