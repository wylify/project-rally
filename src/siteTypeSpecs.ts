// What tells one type of factory building from another (siteTypes.ts
// `BuildingType`): the shape it wants, how its walls and windows are done, what
// stands on, against and beside it so that it is known by its outline, and
// what is set up in it, floor by floor. Seeds vary all of it.
// Drawn by siteTypeItems.ts; the goods of plain halls are in siteInside.ts.

import { free, pick } from './siteKitPlan';
import type { Item, Rng, SitePlan, Style } from './siteKitPlan';
import { ST } from './siteTiles';
import type { BuildingLook, BuildingType, SiteBuilding, SiteRoof } from './siteTypes';

/** Name, width along its row, depth, height (0: up to the ceiling), how likely, gap to the next of its kind. */
export type Kind = [k: string, w: number, d: number, h: number, weight: number, gap?: number];

export interface Program {
  /** Machines in rows, stores along the walls, odd things in between. */
  rows: Kind[];
  wall: Kind[];
  odd: Kind[];
  /** Way between rows (m), and the share of places left empty. */
  aisle?: number;
  sparse?: number;
  over?: 'overpipe' | 'lineshaft' | 'tray';
  flat?: ['puddle' | 'weeds'];
}

/** What a type is like to build: for whoever sets buildings down. Sizes are ranges; `floors`: storeys it carries well. */
export interface TypeShape {
  looks: BuildingLook[];
  roofs: SiteRoof[];
  w: [number, number];
  d: [number, number];
  h: [number, number];
  floors: [number, number];
}

/** (What only looks like a building to the car has no shape here: siteKitHarborShell.ts.) */
export type KitType = Exclude<BuildingType, 'ferry' | 'boxhall'>;
export const TYPE_SHAPES: Record<KitType, TypeShape> = {
  steelworks: { looks: ['steel', 'brick'], roofs: ['monitor'], w: [24, 34], d: [50, 90], h: [12, 17], floors: [1, 1] },
  foundry: { looks: ['brick'], roofs: ['gable', 'monitor', 'saw'], w: [18, 28], d: [34, 60], h: [8, 11], floors: [1, 2] },
  turbine: { looks: ['brick', 'concrete'], roofs: ['flat', 'gable'], w: [20, 28], d: [40, 70], h: [13, 18], floors: [1, 2] },
  boiler: { looks: ['concrete', 'steel', 'brick'], roofs: ['flat'], w: [22, 30], d: [26, 40], h: [22, 30], floors: [1, 4] },
  kiln: { looks: ['concrete', 'steel'], roofs: ['gable', 'flat'], w: [18, 26], d: [36, 60], h: [10, 14], floors: [1, 2] },
  silos: { looks: ['concrete'], roofs: ['flat'], w: [16, 24], d: [22, 40], h: [12, 18], floors: [1, 3] },
  mill: { looks: ['brick'], roofs: ['flat', 'gable', 'saw'], w: [18, 28], d: [40, 70], h: [15, 25], floors: [3, 5] },
  glass: { looks: ['brick', 'ruin'], roofs: ['gable', 'monitor'], w: [22, 32], d: [32, 50], h: [9, 12], floors: [1, 2] },
  sawmill: { looks: ['steel'], roofs: ['gable'], w: [18, 26], d: [34, 60], h: [7, 9], floors: [1, 2] },
  warehouse: { looks: ['modern', 'steel', 'concrete'], roofs: ['flat', 'gable', 'saw'], w: [34, 60], d: [40, 80], h: [9, 12], floors: [1, 2] },
  crusher: { looks: ['steel', 'concrete'], roofs: ['gable', 'flat'], w: [14, 22], d: [18, 30], h: [15, 22], floors: [2, 4] },
  brickworks: { looks: ['brick'], roofs: ['gable'], w: [18, 28], d: [40, 70], h: [7, 9], floors: [1, 2] },
  scrap: { looks: ['steel', 'concrete'], roofs: ['gable', 'saw'], w: [22, 34], d: [30, 60], h: [9, 12], floors: [1, 1] },
  modern: { looks: ['modern'], roofs: ['flat'], w: [28, 46], d: [36, 70], h: [8, 11], floors: [1, 2] },
  ruin: { looks: ['ruin'], roofs: ['gable', 'saw', 'flat'], w: [18, 30], d: [30, 60], h: [8, 16], floors: [1, 3] },
  quaystore: { looks: ['brick'], roofs: ['gable'], w: [16, 34], d: [30, 60], h: [12, 20], floors: [2, 4] },
  fishhall: { looks: ['concrete', 'brick'], roofs: ['saw', 'gable'], w: [18, 28], d: [36, 70], h: [6.5, 8], floors: [1, 1] },
  grain: { looks: ['concrete', 'brick'], roofs: ['flat'], w: [16, 26], d: [26, 44], h: [18, 26], floors: [2, 4] },
  boatshed: { looks: ['steel', 'brick'], roofs: ['gable'], w: [16, 24], d: [28, 50], h: [8, 11], floors: [1, 1] },
};

// ------------------------------------------------------------------ walls

const REDS = [0xa04a38, 0xb0573e, 0x8a4438, 0xb8664a];
const YELLOWS = [0xcaa06a, 0xc8a878, 0xb88c5c];

/** Walls, windows and colours of a type. Leaves a building without a type as it is. */
export function dress(s: Style, b: SiteBuilding, r: Rng): void {
  const brick = s.wallTile === ST.BRICK;
  const works = () => ((s.win = s.win2 = ST.WORKS), 0);
  switch (b.type) {
    case 'steelworks':
      s.glass = 'ridge';
      if (!brick) [s.plinth, s.wall] = [2.4, pick([0x9a4a3c, 0x6f7f88, 0x7d5a48, 0x5f6f66], r())];
      break;
    case 'foundry':
      if (brick) [s.wall, s.bay, s.gable, s.win, s.win2] = [pick([0x8a4438, 0x7c4a40, 0x9a4c38], r()), 4.8, pick(['shoulder', 'plain', 'arched'] as const, r()), ST.ARCH, ST.SEGM];
      s.roof = 0x5e6266;
      s.dado = 0x4a4a48;
      break;
    case 'turbine':
      // Tall windows between piers, a palace for machines.
      works();
      [s.tall, s.narrow, s.bay, s.piers, s.band] = [true, 0.5 + r() * 0.12, 5.2 + r(), true, 1.8];
      if (brick) [s.wall, s.trim, s.gable] = [pick([...YELLOWS, 0xa8563e], r()), 0xe0dccc, 'stepped'];
      s.dado = pick([0x5f8f86, 0x7a8a5a, 0x4f7088], r());
      s.tiled = r() < 0.5;
      break;
    case 'boiler':
      works();
      [s.narrow, s.tall, s.bay, s.band] = [0.26, true, 5.6, 2.2];
      s.dado = 0x5a5e62;
      break;
    case 'kiln':
      works();
      [s.wall, s.wall2, s.roof] = [pick([0xcac4b4, 0xbdb7a8, 0xc9bda2], r()), 0xb0a894, 0xb4b0a4];
      s.lights = 'high';
      s.frame = 'concrete';
      break;
    case 'silos':
      [s.wall, s.lights, s.frame] = [pick([0xc4c0b4, 0xb4b0a6], r()), 'high', 'concrete'];
      works();
      break;
    case 'mill':
      // Row over row of windows, a band at each floor, iron columns and boards inside.
      [s.bay, s.frame, s.boards, s.gable] = [3.7 + r() * 0.6, 'iron', true, 'stepped'];
      if (brick) [s.wall, s.trim] = [pick([...REDS, ...YELLOWS], r()), pick([0xe0dccc, 0xcfc4a8], r())];
      s.win = s.win2 = r() < 0.6 ? ST.SEGM : ST.ARCH;
      s.dado = pick([0x5f7f6c, 0x6a7a88, 0x8a6a4a], r());
      s.band = 1.2;
      break;
    case 'glass':
      [s.wall, s.win, s.win2, s.gable, s.dado] = [pick(brick ? [0xa8664a, 0x9a5a44, 0xb87858] : [s.wall], r()), ST.ARCH, ST.ARCH, 'arched', 0x6a4a3c];
      break;
    case 'sawmill':
      [s.wallTile, s.wall, s.wall2] = [ST.WOOD, pick([0x8a6a4c, 0x9a7a58, 0x7a6a5c, 0x8a4c3a], r()), 0];
      [s.lights, s.frame, s.plinth, s.boards, s.piers, s.bay] = ['open', 'timber', 0, true, true, 4.6];
      s.wall2 = s.wall;
      [s.roof, s.trim, s.dado, s.glass] = [pick([0x8a4a3a, 0x7a7e80, 0x5f7a68], r()), 0x5e4a38, s.wall, 'none'];
      break;
    case 'warehouse':
      s.lights = r() < 0.6 ? 'high' : 'none';
      s.piers = s.look !== 'modern';
      s.bay = 6.5;
      s.glass = 'bays';
      s.wall2 = pick([0x2f6fa0, 0xc0502e, 0x3f8a5a, 0xd8a030], r());
      break;
    case 'crusher':
      works();
      [s.narrow, s.wall, s.roof, s.lights] = [0.4, pick([0x9aa09a, 0xa8906a, 0x8a7a68], r()), 0x8a8a80, r() < 0.5 ? 'high' : undefined];
      s.dado = 0x7a7264;
      break;
    case 'brickworks':
      if (brick) [s.wall, s.gable, s.win, s.win2, s.bay] = [pick([0xb8603e, 0xc0704a, 0xa8523a], r()), 'plain', ST.ARCH, ST.ARCH, 3.9];
      s.roofTile = ST.SLATE;
      s.roof = 0x9a5a48;
      s.frame = 'timber';
      break;
    case 'scrap':
      if (!brick) s.wall = pick([0x9a5a38, 0x86604a, 0x7a6a5a, 0x5f7f78], r());
      s.wall2 = pick([0x8a7a68, 0x6a5a4c, s.wall], r());
      [s.plinth, s.lights, s.wall2] = [2.4, r() < 0.4 ? 'high' : undefined, s.wall2];
      break;
    case 'modern':
      break;
    case 'ruin':
      break;
    case 'quaystore':
      [s.bay, s.frame, s.boards, s.gable, s.win, s.win2] = [4.2, 'timber', true, pick(['stepped', 'shoulder', 'arched'] as const, r()), ST.SEGM, ST.SEGM];
      s.wall = pick([0x9a4c38, 0xa8563e, 0x7c4238, 0xb89060], r());
      s.band = 0;
      break;
    case 'fishhall':
      [s.wall, s.trim, s.tiled, s.dado, s.bay] = [pick(brick ? [0xd8d0c0, 0xb86a4c] : [0xdcdcd0, 0xcfe0e0, 0xe0d8c4], r()), pick([0x3f7fa0, 0x3f8a7a, 0xb84a3a], r()), true, 0xb8ccd0, 4.4];
      if (!brick) works();
      s.wall2 = s.trim;
      break;
    case 'grain':
      [s.wall, s.bay, s.lights, s.frame] = [brick ? pick(REDS, r()) : pick([0xd0c8b4, 0xc0bcb0], r()), 4.4, brick ? undefined : 'high', 'concrete'];
      break;
    case 'boatshed':
      [s.wallTile, s.wall] = [brick ? ST.BRICK : ST.WOOD, brick ? s.wall : pick([0xa8443a, 0x4f7f96, 0xd8d4c8, 0x5a7a62], r())];
      s.wall2 = s.wall;
      [s.trim, s.plinth, s.frame, s.piers, s.dado, s.band] = [0xe8e4d8, 0.6, 'timber', false, s.wall, 0];
      s.roof = pick([0x3e4448, 0x7a4438, 0x5a6a60], r());
      break;
    default:
  }
  if (b.dim) [s.glass, s.lights] = ['none', 'high'];
}

// ------------------------------------------------------------------ what is set up inside

const CAB: Kind = ['cabinet', 3, 0.8, 2.2, 1];
const DRUMS: Kind = ['drums', 2.4, 1.6, 1.8, 1];
const CRATES: Kind = ['crates', 2.6, 1.8, 2.2, 1];
const PALLETS: Kind = ['pallets', 3.2, 1.4, 1.6, 1];
const PIPES: Kind = ['pipes', 5, 1.2, 3, 1];
const BENCH: Kind = ['bench', 3, 0.9, 1.9, 1];
const OFFICE: Kind = ['office', 4.4, 3, 2.9, 0.5];
const TANK: Kind = ['htank', 4.6, 2, 2.4, 1];
const PUMP: Kind = ['pump', 2.8, 1.4, 1.6, 1];

const MAIN: Record<KitType, Program> = {
  steelworks: { rows: [['mill', 5, 2.4, 2.8, 2, 0.4], ['billets', 5.4, 2.2, 1.3, 1.4], ['ladle', 3, 3, 3.6, 0.5, 2.6], ['coils', 4.6, 2, 2, 1, 0.5]], wall: [['furnace', 5.2, 3.4, 5, 2, 1.2], CAB, PIPES, ['plates', 3.6, 2, 1, 1]], odd: [['ladle', 3, 3, 3.6, 1], ['coils', 4.6, 2, 2, 1], DRUMS], aisle: 3 },
  foundry: { rows: [['mould', 2, 1.5, 0.9, 3, 0.5], ['mould', 2, 1.5, 0.9, 2, 0.9], ['sandheap', 5, 3, 1.8, 0.5, 1]], wall: [['cupola', 3.4, 3, 0, 1.4, 2], BENCH, ['shelf', 4, 1, 2.6, 1], ['ladle', 3, 3, 3.6, 0.8]], odd: [['ladle', 3, 3, 3.6, 1], ['mould', 2, 1.5, 0.9, 2]], aisle: 1.6 },
  turbine: { rows: [['turbine', 12, 4.2, 4.2, 3, 4], ['turbine', 9, 3.6, 3.6, 1, 3]], wall: [['cabinet', 3, 0.8, 2.2, 3, 0.05], TANK, PUMP, BENCH], odd: [OFFICE], aisle: 5, sparse: 0.03 },
  boiler: { rows: [['boilerwall', 7, 6, 0, 3, 1.8]], wall: [PUMP, CAB, PIPES, ['coalheap', 4.4, 2.4, 1.6, 1]], odd: [PUMP, DRUMS], aisle: 4 },
  kiln: { rows: [['kilntube', 15, 4, 5.6, 3, 0]], wall: [['hopper', 3.6, 3.2, 5.4, 1.4, 0.6], TANK, CAB, ['sackpile', 3, 1.8, 1.6, 1]], odd: [['sackpile', 3, 1.8, 1.6, 2], ['hopper', 3.6, 3.2, 5.4, 1]], aisle: 4.5 },
  silos: { rows: [['bin', 4.8, 4.8, 0, 3, 0.4]], wall: [['elevator', 1.8, 1.4, 0, 1], ['sackpile', 3, 1.8, 1.6, 2], CAB], odd: [['sackpile', 3, 1.8, 1.6, 1]], aisle: 1.8 },
  mill: { rows: [['loom', 2.4, 1.7, 1.6, 3, 0.6], ['spinner', 9, 1.3, 1.7, 2, 0.8]], wall: [['rolls', 3, 1.4, 1.5, 2], BENCH, CRATES, ['basket', 1.3, 1.1, 1, 1, 0.3]], odd: [['basket', 1.3, 1.1, 1, 2]], aisle: 1.5, over: 'lineshaft' },
  glass: { rows: [['glassfurnace', 6.4, 6.4, 0, 2, 4], ['lehr', 8, 1.8, 1.7, 1.4, 0.4], ['glassrack', 3, 1.2, 2, 1.4, 0.6]], wall: [BENCH, ['glassrack', 3, 1.2, 2, 2], CRATES, ['sandheap', 4, 2.4, 1.5, 0.7]], odd: [['glassrack', 3, 1.2, 2, 1]], aisle: 2.6 },
  sawmill: { rows: [['framesaw', 4.4, 2.6, 3.4, 1.2, 3], ['planks', 4.4, 1.5, 1.7, 3, 0.4], ['logs', 6, 2.4, 1.9, 2, 0.6]], wall: [['planks', 4.4, 1.5, 1.7, 3], BENCH], odd: [['planks', 4.4, 1.5, 1.7, 1], ['dustheap', 3, 2.2, 1, 1]], aisle: 2 },
  warehouse: { rows: [['highrack', 8.4, 1.4, 0, 4, 0], ['highrack', 8.4, 1.4, 0, 2, 2.6], ['conveyor', 6, 1.4, 1.6, 0.6, 0]], wall: [['pallets', 3.2, 1.4, 1.6, 3], CAB, OFFICE], odd: [PALLETS, ['forklift', 2.4, 1.2, 2.1, 1.4]], aisle: 3 },
  crusher: { rows: [['jaw', 5, 4, 5, 2, 2], ['sieve', 5.4, 2.6, 3.6, 2, 1.4]], wall: [PUMP, CAB, ['gravelheap', 4.4, 2.6, 1.7, 2]], odd: [['gravelheap', 4.4, 2.6, 1.7, 1]], aisle: 2.6 },
  brickworks: { rows: [['kilnarch', 4.6, 4.6, 3.6, 2, 0], ['bricks', 2.4, 1.2, 1.4, 4, 0.5]], wall: [['bricks', 2.4, 1.2, 1.4, 4], ['press', 2.2, 1.8, 3.4, 1], ['clayheap', 4.4, 2.6, 1.6, 0.8]], odd: [['barrow', 1.8, 0.8, 0.9, 2], ['bricks', 2.4, 1.2, 1.4, 1]], aisle: 1.8 },
  scrap: { rows: [['heap', 6.4, 5, 2.8, 2, 0.2], ['cubes', 3.2, 2.2, 2.4, 2, 0.3], ['heap', 5.6, 3.4, 2.2, 2, 0.6]], wall: [['tub', 2.8, 2.2, 1.9, 2], ['container', 6.1, 2.4, 2.6, 1], ['press', 2.2, 1.8, 3.4, 1], DRUMS], odd: [['heap', 5.6, 3.4, 2.4, 2], ['tub', 2.8, 2.2, 1.9, 1]], aisle: 2.2, sparse: 0.2, flat: ['puddle'] },
  modern: { rows: [['conveyor', 6, 1.4, 1.6, 2, 0], ['robot', 3.4, 3, 3, 2, 1], ['cnc', 4, 2.2, 2.4, 2, 1]], wall: [['racks', 6, 1.3, 4.6, 2, 0], CAB, PALLETS], odd: [['forklift', 2.4, 1.2, 2.1, 1], OFFICE], aisle: 2.8 },
  ruin: { rows: [['rubble', 4.4, 3, 1.2, 2, 3], ['press', 2.2, 1.8, 3.4, 1, 4]], wall: [['rubble', 4.4, 3, 1.2, 2, 2], ['birch', 1.6, 1.6, 6, 2, 2], ['tub', 2.8, 2.2, 1.9, 1], DRUMS], odd: [['slab', 4, 2.4, 1.4, 1], ['birch', 1.6, 1.6, 6, 2], ['rubble', 4.4, 3, 1.2, 1]], sparse: 0.45, aisle: 4, flat: ['weeds'] },
  quaystore: { rows: [['sackpile', 3, 1.8, 1.6, 3, 0.4], ['casks', 3.4, 1.8, 1.9, 2, 0.4], ['bales', 2.8, 2, 2, 2, 0.4], CRATES], wall: [CRATES, ['casks', 3.4, 1.8, 1.9, 1], ['shelf', 4, 1, 2.6, 1]], odd: [['barrow', 1.8, 0.8, 0.9, 1]], aisle: 1.9 },
  fishhall: { rows: [['fishtable', 4, 1.4, 1.1, 3, 0.5], ['fishbox', 2.2, 1.3, 1.5, 3, 0.4]], wall: [['fishbox', 2.2, 1.3, 1.5, 3], ['icebin', 3, 1.8, 1.6, 1], BENCH], odd: [['fishbox', 2.2, 1.3, 1.5, 2], ['barrow', 1.8, 0.8, 0.9, 1]], aisle: 1.8, flat: ['puddle'] },
  grain: { rows: [['bin', 4.6, 4.6, 0, 3, 0.3], ['sackpile', 3, 1.8, 1.6, 1.4, 0.5]], wall: [['elevator', 1.8, 1.4, 0, 2], ['sackpile', 3, 1.8, 1.6, 2]], odd: [['sackpile', 3, 1.8, 1.6, 1]], aisle: 2 },
  boatshed: { rows: [['boat', 9.5, 3.4, 4, 3, 1.6], ['boat', 6.4, 2.4, 3, 2, 1.2]], wall: [BENCH, ['planks', 4.4, 1.5, 1.7, 2], DRUMS, ['shelf', 4, 1, 2.6, 1]], odd: [['trestle', 2, 1, 0.9, 2], DRUMS], aisle: 2.4 },
};

/** Floors over the machines: lighter work and stores. */
const UPPER: Partial<Record<KitType, Program>> = {
  mill: { rows: [['spinner', 9, 1.3, 1.7, 3, 0.8], ['loom', 2.4, 1.7, 1.6, 1.6, 0.6], ['rolls', 3, 1.4, 1.5, 0.8, 0.6]], wall: MAIN.mill.wall, odd: MAIN.mill.odd, aisle: 1.5, over: 'lineshaft' },
  quaystore: MAIN.quaystore,
  warehouse: { rows: [['bales', 2.8, 2, 2, 1, 0.4], ['pallets', 3.2, 1.4, 1.6, 3, 0.3]], wall: [OFFICE, PALLETS, CAB], odd: [PALLETS], aisle: 2.4, over: 'tray' },
  crusher: { rows: [['sieve', 5.4, 2.6, 3.6, 2, 1.2]], wall: [CAB, PUMP], odd: [DRUMS], aisle: 2.6, over: 'overpipe' },
  boiler: { rows: [['htank', 4.6, 2, 2.4, 2, 1.4], ['pump', 2.8, 1.4, 1.6, 2, 1]], wall: [CAB, PIPES], odd: [DRUMS], aisle: 2.4, over: 'overpipe' },
  modern: { rows: [['cnc', 4, 2.2, 2.4, 1, 1], ['bench', 3, 0.9, 1.9, 2, 0.4]], wall: [CAB, OFFICE], odd: [PALLETS], aisle: 2.2, over: 'tray' },
  ruin: { ...MAIN.ruin, rows: [['rubble', 3, 2, 0.9, 1, 4]], odd: [DRUMS, ['rubble', 3, 2, 0.9, 1]] },
  grain: { rows: [['sackpile', 3, 1.8, 1.6, 3, 0.5]], wall: [['elevator', 1.8, 1.4, 0, 1], CRATES], odd: [['barrow', 1.8, 0.8, 0.9, 1]], aisle: 2.2 },
};
const STORE: Program = { rows: [['pallets', 3.2, 1.4, 1.6, 1, 0.5], CRATES, ['shelf', 4, 1, 2.6, 2, 0.1]], wall: [BENCH, CAB, OFFICE, DRUMS, ['shelf', 4, 1, 2.6, 1]], odd: [CRATES, DRUMS], aisle: 2.4, sparse: 0.2, over: 'overpipe' };

const BASE: Program = { rows: [['htank', 4.6, 2, 2.4, 2, 1.4], ['pump', 2.8, 1.4, 1.6, 2, 1.2]], wall: [PUMP, ['cabinet', 3, 0.8, 2.2, 1], PIPES, DRUMS], odd: [DRUMS, CRATES], aisle: 3.4, sparse: 0.25, over: 'overpipe', flat: ['puddle'] };

/** The types that stand for a look where a building names none. */
const OF_LOOK: Record<BuildingLook, KitType> = { steel: 'steelworks', brick: 'foundry', concrete: 'kiln', modern: 'modern', ruin: 'ruin' };
export const typeOf = (b: SiteBuilding): KitType => (b.type && b.type !== 'ferry' && b.type !== 'boxhall' ? b.type : OF_LOOK[b.look]);

export function programFor(b: SiteBuilding, where: 'base' | 'main' | 'upper' | 'top'): Program {
  const t = typeOf(b);
  // A ruined mill has fallen looms in it, not running ones: ruins of any type hold what ruins hold, and a little of the type.
  if (b.look === 'ruin' && where !== 'base') return where === 'main' ? { ...MAIN.ruin, rows: [...MAIN.ruin.rows, ...(t === 'ruin' ? [] : MAIN[t].rows.filter((k) => !HOT_KINDS.has(k[0])))] } : UPPER.ruin!;
  if (where === 'base') return b.look === 'ruin' || b.care < 0.35 ? { ...BASE, rows: [['rubble', 3, 2, 0.9, 1, 3], ['htank', 4.6, 2, 2.4, 1, 3]], sparse: 0.5 } : BASE;
  return where === 'main' ? MAIN[t] : (UPPER[t] ?? STORE);
}
const HOT_KINDS = new Set(['mill', 'furnace', 'ladle', 'billets', 'glassfurnace', 'boilerwall']);

// ------------------------------------------------------------------ what it is known by from afar

export function crown(p: SitePlan, r: Rng): void {
  const { b } = p;
  const L = (side: number) => (side % 2 ? b.d : b.w);
  const put = (k: string, x: number, y: number, z: number, rot: number, w: number, h: number, d: number, solid = true) => {
    const it: Item = { k, x, y, z, rot, w, h, d, solid, seed: Math.floor(r() * 1e9) };
    if (!free(p, it, p.outside, false)) return false;
    p.outside.push(it);
    return true;
  };
  const by = (k: string, side: number, u: number, w: number, h: number, d: number, solid = true, y = 0) => {
    const half = (side % 2 ? b.w : b.d) / 2 + d / 2 + 0.03;
    const rot = [0, Math.PI / 2, Math.PI, -Math.PI / 2][side];
    return put(k, side === 0 || side === 2 ? u : side === 1 ? half : -half, y, side === 0 ? half : side === 2 ? -half : u, rot, w, h, d, solid);
  };
  /** Somewhere along any wall, the long ones first. */
  const some = (k: string, w: number, h: number, d: number, tries = 12, solid = true, y = 0): boolean => {
    for (let i = 0; i < tries; i++) {
      const long = b.d >= b.w ? 1 : 0;
      const side = (i % 3 < 2 ? long : 1 - long) + (r() < 0.5 ? 2 : 0);
      if (w < L(side) + 0.5 && by(k, side, (r() - 0.5) * Math.max(0, L(side) - w - 1), w, h, d, solid, y)) return true;
    }
    return false;
  };
  /** A row of `n` of something along one side. */
  const row = (k: string, n: number, w: number, h: number, d: number, gap: number): boolean => {
    for (let i = 0; i < 8; i++) {
      const side = Math.floor(r() * 4);
      const all = n * w + (n - 1) * gap;
      if (all > L(side) - 0.5) continue;
      const u0 = (r() - 0.5) * (L(side) - all) - all / 2 + w / 2;
      let any = 0;
      for (let q = 0; q < n; q++) if (by(k, side, u0 + q * (w + gap), w, h, d)) any++;
      if (any) return true;
    }
    return false;
  };
  /** On the roof at `t` along it (-0.5 to 0.5) and `s` across: stands down into it, so that nothing shows under it. */
  const onRoof = (k: string, s: number, t: number, w: number, h: number, d: number) => {
    const [x, z] = p.across === 'x' ? [s * p.P, t * p.T] : [t * p.T, s * p.P];
    p.outside.push({ k, x, y: b.h - 0.6, z, rot: p.across === 'x' ? 0 : Math.PI / 2, w, h: h + 0.6, d, solid: false, seed: Math.floor(r() * 1e9) });
  };
  const flat = b.roof === 'flat';
  switch (b.type) {
    case 'steelworks': {
      const h = b.h * 1.5 + 8;
      if (!row('stack', 3 + Math.floor(r() * 2), 2.9, h, 2.9, 5)) row('stack', 2, 2.9, h, 2.9, 4);
      some('bigduct', Math.min(26, b.d * 0.5), b.h * 0.7, 3);
      break;
    }
    case 'foundry': {
      const n = 2 + Math.floor(r() * 2);
      const s = (r() < 0.5 ? -1 : 1) * 0.3;
      for (let i = 0; i < n; i++) onRoof('rooftube', s, -0.28 + (0.56 * i) / Math.max(1, n - 1), 1.9, 8 + r() * 1.5, 1.9);
      some('sandbin', 4.4, 7.5, 4);
      break;
    }
    case 'turbine':
      row('transformer', 3, 3.6, 4.4, 3, 1.6);
      some('dome', 6, b.h * 0.7, 6);
      if (flat) for (let i = 0; i < 3; i++) onRoof('roofvent', 0.18 * (i % 2 ? 1 : -1), -0.3 + i * 0.3, 2.4, 1.8, 2.4);
      break;
    case 'boiler': {
      row('stack', 1 + Math.floor(r() * 2), 5.2, b.h * 1.9 + 10, 5.2, 7);
      some('coalbridge', 3.2, b.h * 0.86, Math.min(38, b.h * 1.5), 20);
      onRoof('headhouse', 0, -0.2, Math.min(b.w * 0.6, 14), 5, 8);
      onRoof('roofvent', 0.2, 0.28, 2.6, 2.2, 2.6);
      break;
    }
    case 'kiln':
      if (!some('preheater', 8, b.h * 2.1 + 6, 7, 16)) some('preheater', 6, b.h * 1.8 + 5, 5.4, 16);
      some('kilnout', Math.min(L(1) - 4, 36), 7.4, 4.4, 14);
      row('silo', 2 + Math.floor(r() * 2), 5.4, b.h * 1.25 + 2, 5.4, 0.4);
      break;
    case 'silos':
    case 'grain': {
      const round = b.type === 'silos' ? 5.8 : 6.6;
      const h = b.h * (b.type === 'silos' ? 1.35 : 1.0) + 2;
      const long = b.d >= b.w ? 1 : 0;
      const n = Math.max(3, Math.floor(L(long) / (round + 0.2)) - 1);
      const first = r() < 0.5 ? 0 : 2;
      for (const side of [long + first, long + 2 - first]) {
        let any = 0;
        for (let q = 0; q < n; q++) if (by('silo', side, (q - (n - 1) / 2) * (round + 0.15), round, h, round)) any++;
        if (any > 1) break;
      }
      if (flat) onRoof('headhouse', 0, -0.32 + r() * 0.1, Math.min(b.w * 0.7, 11), b.type === 'grain' ? 9 : 6, 8);
      some('coalbridge', 2.6, b.h * 0.9, Math.min(30, b.h * 1.5), 14);
      break;
    }
    case 'mill': {
      some('stairtower', 5.4, b.h + 6, 5.2, 20);
      some('stack', 4.2, b.h * 1.7 + 8, 4.2);
      if (flat) onRoof('watertank', 0.2, 0.3, 5, 6, 5);
      some('boilerhouse', 9, 5.6, 7);
      break;
    }
    case 'glass':
      // The cone over the furnace, tall and round as a bottle.
      if (!some('cone', 12, 24, 12, 16)) some('cone', 9, 19, 9, 16);
      some('stack', 2.6, b.h * 1.8 + 4, 2.6);
      break;
    case 'sawmill':
      some('sawcyclone', 4, b.h + 7, 4);
      for (let i = 0; i < 4; i++) some('logstack', 9, 3, 4.6, 6);
      some('burner', 6, 10, 6);
      some('planks', 4.4, 1.7, 1.5);
      break;
    case 'warehouse':
      for (let i = 0; i < 2; i++) for (const n of [6, 4, 3]) if (some('dock', n * 4.2 + 0.8, 4.9, 2.6, 6)) break;
      if (flat) for (let i = 0; i < 4; i++) onRoof('roofvent', 0.22 * (i % 2 ? 1 : -1), -0.36 + i * 0.24, 2.6, 1.6, 2.6);
      break;
    case 'crusher':
      some('coalbridge', 3, b.h * 0.86, Math.min(40, b.h * 1.7), 24);
      some('coalbridge', 3, b.h * 0.6, Math.min(30, b.h * 1.3), 20);
      some('dustbag', 4, 9, 3.4);
      break;
    case 'brickworks':
      some('stack', 3.8, 30 + r() * 8, 3.8);
      some('dryshed', Math.min(L(1) * 0.7, 26), 4.4, 6);
      for (let i = 0; i < 3; i++) some('bricks', 2.4, 1.4, 1.2, 4);
      break;
    case 'scrap':
      for (let i = 0; i < 4; i++) some('heap', 6.5, 3.2, 5, 6);
      some('cubes', 6, 3.2, 2.4);
      some('container', 6.1, 2.6, 2.4);
      break;
    case 'modern':
      some('coolers', 7, 4.6, 3);
      if (flat) for (let i = 0; i < 3; i++) onRoof('roofvent', 0.2 * (i % 2 ? 1 : -1), -0.3 + i * 0.3, 3, 1.7, 2.2);
      break;
    case 'quaystore':
      // Loading doors one over the other under a beam with a hoist, on the gables and along the front.
      for (const side of [0, 2, 1, 3]) {
        const n = Math.max(1, Math.round(L(side) / 17));
        for (let q = 0; q < n; q++) by('hoistbay', side, -L(side) / 2 + (L(side) * (q + 0.5)) / n, 3.4, b.h - (side % 2 === 0 ? 0 : 0.5), 1.5, false);
      }
      for (let i = 0; i < 3; i++) some(pick(['casks', 'bales', 'sackpile'], r()), 3, 1.9, 1.8, 4);
      break;
    case 'fishhall':
      some('icetower', 4.6, b.h + 9, 4.6, 16);
      for (let i = 0; i < 5; i++) some('fishbox', 2.2, 1.5, 1.3, 4);
      if (!flat && b.roof === 'gable') for (let i = 0; i < 4; i++) onRoof('roofvent', 0, -0.36 + i * 0.24, 1.8, 4.4, 1.8);
      break;
    case 'boatshed':
      if (!by('slipway', 0, 0, 7, 0.5, 16, false)) by('slipway', 2, 0, 7, 0.5, 16, false);
      for (let i = 0; i < 2; i++) some('boat', 6.4, 3, 2.4, 6);
      some('planks', 4.4, 1.7, 1.5);
      break;
    default:
  }
}
