// What an industrial or harbor site is made of, as plain data. The road side
// (sites.ts: where sites lie, how the road runs through them, what the car
// hits) writes it; the look side (siteKit.ts) draws it. Neither needs the
// other's code. World metres; `rot` turns local +z toward the building's front.
// Plan: docs/industry-rework-plan.md.

export type SiteKind =
  | 'steelworks' | 'brickworks' | 'scrapyard' | 'modern' | 'ruin' | 'railyard'
  | 'foundry' | 'power' | 'cement' | 'mill' | 'sawmill' | 'warehouse' | 'quarry'
  | 'terminal' | 'drydock' | 'brickquay' | 'ship' | 'fishhall' | 'silos' | 'boatyard';

export type BuildingLook = 'brick' | 'steel' | 'concrete' | 'modern' | 'ruin';
export type SiteRoof = 'gable' | 'monitor' | 'saw' | 'flat';

/** What a building is for: gives it its silhouette and what stands in it (siteTypeSpecs.ts). `look` still says what its walls are made of. */
export type BuildingType =
  | 'steelworks' | 'foundry' | 'turbine' | 'boiler' | 'kiln' | 'silos' | 'mill' | 'glass' | 'sawmill' | 'warehouse' | 'crusher'
  | 'brickworks' | 'scrap' | 'modern' | 'ruin' | 'quaystore' | 'fishhall' | 'grain' | 'boatshed' | 'ferry' | 'boxhall';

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
  /** What it is for. Left out: a plain hall of its `look`, as in v1. */
  type?: BuildingType;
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
  /** A travelling crane of the works' own (`SiteMachine`) runs under its roof: the kit hangs none. */
  crane?: boolean;
  /** What the works itself has put in it (its frame, heights over its ground floor): the kit's own things keep off. */
  taken?: { x: number; z: number; rot: number; hw: number; hd: number; y0: number; y1: number }[];
  /** Fires that light it from inside: x, y, z in its own frame, and how strong. */
  fires?: [number, number, number, number][];
  /** Cars drive over its flat roof: a floor of the works lies on it, and nothing of its own stands up there. */
  roofFloor?: boolean;
  /** Nothing leans on it or stands around it: only the building itself. */
  plain?: boolean;
  /** A floor below the ground floor, this far down (m). Openings in the ground floor are `holes` at y 0. */
  basement?: number;
  /** Dark inside: no glass in its roof, a strip of windows under the eaves at most. */
  dim?: boolean;
  /** Openings in a deck, an upper storey's floor or the ground floor at height `y`: the car may drop through where `drop`. */
  holes?: { x: number; z: number; w: number; d: number; y: number; drop: boolean }[];
  /** Winding ramps: middle, radius of the centre line, half width, heights, where they start (rad, 0 = +z) and how far they turn (+ left). */
  spirals?: SiteSpiral[];
  /**
   * Its floors, lowest first (a basement's at -`basement`). Given at all: the kit draws every floor itself, with no road
   * laid over it. One over the ground at a height where no level deck lies is a whole storey from wall to wall; where a
   * deck lies, it says what the deck is made of. Storeys want 4.8 m or more from floor to floor. Ramps and spirals open
   * the floors they pass through by themselves (`openingsOf` in siteLevels.ts); `holes` are for all other openings.
   */
  floors?: { y: number; kind: FloorKind }[];
  seed: number;
}

export interface SiteSpiral {
  x: number;
  z: number;
  r: number;
  half: number;
  y0: number;
  y1: number;
  from: number;
  turn: number;
}

// ---------------------------------------------------------------- generated works (plan v2)
// A works has no road drawn through it: its ground is one floor per area, the
// way is shown by what stands along it, and worn faintly into the floor.
// All in world metres once a site is set down, in its own frame before.

export type FloorKind =
  | 'slab' | 'polished' | 'broken' | 'gravel' | 'cinder' | 'dirt' | 'sand' | 'coal' | 'plate' | 'grating' | 'cobbles' | 'tarmac' | 'grass';

/** A piece of ground of one kind, level or evenly sloping: height at (x, z) is y + gx (x - x0) + gz (z - z0), (x0, z0) its first corner. */
export interface SiteArea {
  id: number;
  /** Corners, anticlockwise from above. Areas of one height share edges and do not overlap. */
  poly: [number, number][];
  y: number;
  gx: number;
  gz: number;
  kind: FloorKind;
  /** What lies on it here and there: round spots, `k` 0-1 how much. */
  films: { kind: 'oil' | 'water' | 'dust'; x: number; z: number; r: number; k: number }[];
  /** In a building (its id) or in the open (-1): dry in rain, lit from inside. */
  inside: number;
  /** Which floor: 0 or left out the ground, 1 and up over it, -1 under it. (G1) */
  level?: number;
}

/** The edge between two heights of ground: from one level down to the other. */
export interface SiteStep {
  pts: [number, number][];
  /** Heights over and under it, at the first and the last point. */
  top: [number, number];
  foot: [number, number];
  kind: 'wall' | 'bank' | 'rock';
  /** The side the ground lies lower on, +1 to the right going from its first point; left out: found out from the floors. */
  low?: 1 | -1;
  /** The edge of a quay, its foot in the water: fenders and ladders, no railing. */
  quay?: true;
}

/** What closes off or lines the way. `solid`: stops the car; the others tear or fly. */
export interface SiteMarker {
  kind: 'tape' | 'cones' | 'plastic' | 'concrete' | 'rail' | 'tires' | 'board' | 'berm' | 'chain' | 'kerb';
  pts: [number, number, number][];
  solid: boolean;
}

/** Things that fly or break when hit. `n`: how many stand together. */
export interface SiteLoose {
  kind: 'pallets' | 'barrels' | 'boxes' | 'partition' | 'crates' | 'sacks';
  x: number;
  y: number;
  z: number;
  rot: number;
  n: number;
  seed: number;
}

/** Something at work beside or above the way, never in it: moves between its two ends, or stays (`to` null). */
export interface SiteMachine {
  kind: 'crane' | 'grab' | 'conveyor' | 'sparks' | 'steam' | 'pour' | 'press' | 'fan';
  x: number;
  y: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  h: number;
  to: [number, number, number] | null;
  seed: number;
}

/** What the generator hands over for one works, besides its buildings, props and tracks. */
export interface SiteWorks {
  areas: SiteArea[];
  steps: SiteStep[];
  markers: SiteMarker[];
  loose: SiteLoose[];
  machines: SiteMachine[];
  /** The driven line, for faint wear: x, y, z and how strongly (0-1). */
  wear: [number, number, number, number][];
  /** Which kinds of marker, colours and age this works uses; the colour of a quarry's stone. */
  style: { markers: SiteMarker['kind'][]; care: number; seed: number; stone?: number; wash?: [number, number, number] };
  /** Winding ramps, heights absolute: the same as on their building, with what they are made of. (G1) */
  spirals?: (SiteSpiral & { kind: FloorKind; inside: number })[];
}
