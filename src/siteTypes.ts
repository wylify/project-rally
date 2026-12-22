// What an industrial or harbor site is made of, as plain data. The road side
// (sites.ts: where sites lie, how the road runs through them, what the car
// hits) writes it; the look side (siteKit.ts) draws it. Neither needs the
// other's code. World metres; `rot` turns local +z toward the building's front.
// Plan: docs/industry-rework-plan.md.

export type SiteKind =
  | 'steelworks' | 'brickworks' | 'scrapyard' | 'modern' | 'ruin' | 'railyard'
  | 'terminal' | 'drydock' | 'brickquay' | 'ship';

export type BuildingLook = 'brick' | 'steel' | 'concrete' | 'modern' | 'ruin';
export type SiteRoof = 'gable' | 'monitor' | 'saw' | 'flat';

/** An opening in a wall. `side`: 0 front (+z), 1 right (+x), 2 back, 3 left; `at`: along that wall from its middle,
 *  toward the building's +x on sides 0 and 2, toward its +z on sides 1 and 3. */
export interface SiteDoor {
  side: 0 | 1 | 2 | 3;
  at: number;
  w: number;
  h: number;
  /** Height of its sill over the ground floor (a door on the upper level). */
  y: number;
  /** The stage's road goes through here: always open, nothing in or over it below `h`. */
  road: boolean;
}

/** A floor, gallery or ramp inside or between buildings, in the building's own frame. `y0`/`y1`: heights at -z and +z. */
export interface SiteDeck {
  x: number;
  z: number;
  w: number;
  d: number;
  y0: number;
  y1: number;
  /** Edges with a railing: bit 1 front, 2 right, 4 back, 8 left. */
  rails: number;
}

/** A way inside kept free for the road, in the building's own frame: from the road up to `top` over the building's ground floor (also where the road runs on a gallery). */
export interface SiteLane {
  /** `road`: half the width of its surface, where that is less than what is kept free. */
  pts: { x: number; z: number; y: number; half: number; road?: number }[];
  top: number;
}

export interface SiteBuilding {
  id: number;
  x: number;
  z: number;
  /** Ground floor height. */
  y: number;
  rot: number;
  w: number;
  d: number;
  /** Eave height over `y`. */
  h: number;
  look: BuildingLook;
  roof: SiteRoof;
  storeys: number;
  /** 0 a ruin, 1 well kept. Roofs are whole, or have holes with torn edges, but always rest on the walls. */
  care: number;
  /** Lit, warm and busy inside. */
  working: boolean;
  doors: SiteDoor[];
  decks: SiteDeck[];
  /** The road's way through. Null: only seen from outside. */
  lane: SiteLane | null;
  /** All the road's ways through, where it comes through more than once (the first is `lane`). */
  lanes?: SiteLane[];
  /** Other ways the road takes close by, in the building's own frame: annexes, chimneys and trees keep off them.
   *  (Straight ahead of a road door, 22 m are kept clear without being asked.) */
  clear?: SiteLane[];
  /** Fires that light it from inside: x, y, z in its own frame, and how strong. */
  fires?: [number, number, number, number][];
  /** Nothing leans on it or stands around it: only the building itself. */
  plain?: boolean;
  seed: number;
}
