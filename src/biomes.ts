// Biomes are pure data: palette, fog, surface grip and scenery density.
// Seasons (seasons.ts) and time of day / weather (weather.ts) dress a copy.
//
// Adding a biome: append it to BIOMES (never insert: the stage builder stores
// landscapes by their place in the list) with `era` one above the newest, so
// every seed made before it keeps its stage (see `newerBiome`).

import { mulberry32 } from './noise';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type HouseStyle = 'nordic' | 'chalet' | 'adobe' | 'farm' | 'med' | 'stone' | 'tuscan' | 'tropic' | 'asian' | 'brick' | 'japan';
/** Landscape families that share one set-piece module (era 2 on). */
export type Family = 'industrial' | 'japan' | 'megacity';
/** How the fullness of a stage is laid out along it (districts.ts). */
/** `town`: (Sakura Valley, rare) nearly all of it old town and onsen streets, little nature. */
export type PaceShape = 'compact' | 'core' | 'pearls' | 'crescendo' | 'outskirts' | 'town' | 'onsen';
/** Themed parts of a full landscape (districts.ts). */
export type DistrictKind =
  | 'steelworks' | 'railyard' | 'warehouses' | 'tankfarm' | 'scrapyard' | 'gasstation' | 'estate'
  | 'quay' | 'containers' | 'fishmarket' | 'drydock'
  | 'cedar' | 'avenue' | 'terraces' | 'machi' | 'shrine' | 'lake' | 'passtop' | 'onsen' | 'castle'
  // Old-town quarters (nipponOld.ts): machiya and kura lanes, quiet or in festival, and the onsen street round its hot stream.
  | 'oldtown' | 'matsuri' | 'onsenstreet';
/** Kinds of covered span over the road besides tunnels (built from WP1 on). */
export type SpanKind = 'hall' | 'torii' | 'shed';
export type Barrier = 'none' | 'fence' | 'wall' | 'armco' | 'mixed';

import type { MudLand } from './mud';

export interface Surface {
  name: string;
  grip: number; // peak friction coefficient
  rolling: number; // rolling resistance coefficient (fraction of load)
  slipPeak: number; // slip angle (rad) where lateral grip peaks
  falloff: number; // fraction of grip kept when sliding hard
  bumpiness: number; // small random vertical noise on the surface
}

export interface Biome {
  id: string;
  name: string;
  seed: number;
  road: Surface;
  verge: Surface;
  skyTop: number;
  skyHorizon: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  sun: number;
  ambient: number;
  roadColor: number;
  roadColor2: number;
  groundColor: number;
  groundColor2: number;
  rockColor: number;
  treeColor: number;
  treeColor2: number;
  trunkColor: number;
  treeDensity: number; // trees per 10m of road, each side
  hilliness: number; // terrain amplitude in metres
  swell?: number; // rated roads only: the long hills over it (relief.ts)
  treeShape: 'pine' | 'round';
  snowCaps: boolean;
  // ---- look
  groundColor3: number; // large-scale meadow / dry patches
  groundAmb: number; // light bounced up from the ground
  sunDir: [number, number, number];
  cloudiness: number; // 0..1 sky cover
  cloudColor: number;
  groundKind: 'grass' | 'snow' | 'sand';
  roadKind: 'gravel' | 'snow' | 'hardpack' | 'tarmac';
  grassColor: number;
  flowers: boolean;
  /** Mix of roadside species (weights). */
  species: { pine?: number; leafy?: number; birch?: number; cactus?: number; shrub?: number; palm?: number; cypress?: number; jungle?: number; bamboo?: number; sakura?: number; sugi?: number };
  /** Background forest density (0..1) and patchiness. */
  forest: number;
  grass: number; // tuft density multiplier
  mountains: number; // height of the far ranges in metres
  mesas: boolean;
  /** Tower karst: limestone pillars standing up out of the land. */
  karst?: boolean;
  /** How many islands lie off its coast (0..1). */
  isles?: number;
  snowLine: number; // terrain above this height turns white (Infinity = never)
  water: { color: number; ice: boolean; level: number } | null;
  // ---- climate, foliage and buildings
  /** Typical daytime temperature in a mild season (°C). */
  baseTemp: number;
  leafColor: number;
  leafColor2: number;
  birchLeaf: number;
  /** Flower colours in the grass (heather, poppies...). */
  flowerColors?: number[];
  /** Look of the houses, farms and villages. */
  houseStyle: HouseStyle;
  /** Barrier most used along this kind of road. */
  barrier: Barrier;
  /** Crop colour of the fields (set per season). */
  fieldColor: number;
  fieldColor2: number;
  /** Always beside the sea, also in endless mode (how much of it is cliff). */
  shore?: { cliffs: number };
  /** Sand colour of its beaches. */
  sandColor?: number;
  /** No snow: winter is only cooler and greyer. */
  tropical?: boolean;
  /** How much likelier (>1) or rarer (<1) each kind of weather is here than
   *  the season alone suggests, for randomly rolled conditions. */
  climate?: { cloudy?: number; fog?: number; precip?: number };
  // ---- how seeded stages and endless runs use it
  /** The release of landscapes it came with (unset: the original ones). */
  era?: number;
  /** How likely a new seed rolls it, against one original landscape (default 1). */
  weight?: number;
  /** Share of farms along a seeded stage (default 0.2), and how likely one
   *  has a hilltop town (default 0) and an aqueduct (default 0) in view. */
  farms?: number;
  hilltop?: number;
  aqueduct?: number;
  /** Rock arches can stand over its roads. */
  arches?: boolean;
  /** Elevation of a seeded stage when it is never flat: the least it has, how
   *  much more it may roll, and the cap on ultra hills. */
  hills?: { min: number; span: number; ultraMax: number };
  /** Jumps on a seeded stage: at least `min`, plus up to `span` more. */
  jumps?: { min: number; span: number };
  /** Share of rocks among the roadside trees, among those further back, and
   *  along endless roads (default: as by the road). */
  rocks?: { roadside: number; distant: number; endless?: number };
  /** Biomes an endless run can move on into from this one. */
  neighbours?: string[];
  /** Loose and dusty in the dry heat (less grip over 30 °C). */
  dusty?: boolean;
  /** Seeded stages climb further (multiplies the rolled net climb). */
  climbs?: number;
  /** How often a seeded stage changes surface along the way (default 0.16). */
  mixed?: number;
  /** A sea of cloud lies over the land (cloud.ts): where its top stands
   *  among the road's heights (-1 = at their lowest, 0 = their middle, +1 =
   *  their highest), how thick it is (m), where trees give out above its top
   *  (m; unset: they don't), and where the peaks turn white above it (m). */
  cloud?: { at: number; depth: number; treeLine?: number; snowAbove?: number };
  /** About this share of the road runs as a shelf: cut into the mountainside,
   *  the land climbing on one side and falling away on the other (relief.ts). */
  shelf?: number;
  /** How far steep ground high up turns to pale grey-beige rock (0..1; unset: fully). */
  highRock?: number;
  /** Pools of mud on and beside its roads (mud.ts); unset: none. */
  mud?: MudLand;
  // ---- full landscapes (era 2 on; docs/new-biomes-plan.md). All unset on older ones.
  /** The family whose set pieces dress it (industry.ts, nippon.ts). */
  family?: Family;
  /** Still being tried out: only in TRIAL_BIOMES, never in BIOMES. */
  trial?: boolean;
  /** Weights of the pace shapes a seeded stage may take (districts.ts). */
  pace?: Partial<Record<PaceShape, number>>;
  /** Weights of the districts its full parts are made of. */
  districts?: Partial<Record<DistrictKind, number>>;
  /** Covered spans per km of full road, by kind. */
  spans?: Partial<Record<SpanKind, number>>;
  /** Share of square corners and hairpins in full parts that open into a drift pad. */
  pads?: number;
  /** Rail crossings per km of full road. */
  rails?: number;
  /** Towns: length range (m) of a dense street, and rows of plots at the core. */
  city?: { length: [number, number]; rows: number };
  /** A sight that stands on the horizon all stage long. */
  vista?: 'fuji' | 'industry';
  /** Blossom trees: in spring their leaves are this colour, and petals fall. */
  blossom?: { color: number; color2: number };
  // ---- set by seasons.ts
  season?: Season;
  /** Leaves / dust / mud on the road (0..1), from the season. */
  leaves?: number;
  /** Broadleaf trees stand leafless (winter). */
  bareTrees?: boolean;
  /** Snow banks pushed up beside the road (winter). */
  snowbanks?: number;
  /** How wet the ground is from the season alone (puddles, mud). */
  damp?: number;
  // ---- set per run by weather.ts (time of day / weather)
  shadow?: number; // baked shadow strength (1 = sunny)
  night?: boolean;
  wet?: number; // 0..1 wet surfaces (darker, reflective road)
  precip?: 'rain' | 'snow' | null;
  /** How far lamps and windows are lit: 0 by day, 0.35 golden hour, 0.7 sunset, 1 night (weather.ts). */
  evening?: number;
  airTemp?: number; // °C, for the steam (plume.ts)
  ice?: { surface: Surface; amount: number } | null; // icy patches on the road
  headlights?: number; // 0..1 headlight strength
}

export const BIOMES: Biome[] = [
  {
    id: 'forest',
    name: 'Forest Gravel',
    seed: 1337,
    mud: { amount: 2.5, color: 0x5a4630, depth: 0.22, dark: 0.84 },
    road: { name: 'gravel', grip: 0.82, rolling: 0.018, slipPeak: 0.18, falloff: 0.84, bumpiness: 0.025 },
    verge: { name: 'grass', grip: 0.62, rolling: 0.06, slipPeak: 0.2, falloff: 0.78, bumpiness: 0.06 },
    skyTop: 0x3c72b8,
    skyHorizon: 0xc6d6de,
    fog: 0xb6c6cc,
    fogNear: 30,
    fogFar: 1100,
    sun: 0xffe6c4,
    ambient: 0x6c80a0,
    roadColor: 0x9a7f5c,
    roadColor2: 0x7d6446,
    groundColor: 0x4f7a32,
    groundColor2: 0x3c5e27,
    rockColor: 0x7a7468,
    treeColor: 0x2f5a2a,
    treeColor2: 0x22451f,
    trunkColor: 0x5a3e28,
    treeDensity: 1.4,
    hilliness: 38,
    treeShape: 'pine',
    snowCaps: false,
    groundColor3: 0x7d8a3c,
    groundAmb: 0x4c4a32,
    sunDir: [0.55, 0.52, 0.35],
    cloudiness: 0.42,
    cloudColor: 0xf4f0ea,
    groundKind: 'grass',
    roadKind: 'gravel',
    grassColor: 0x5a8a34,
    flowers: true,
    species: { pine: 0.6, leafy: 0.25, birch: 0.15 },
    forest: 1,
    grass: 1,
    mountains: 280,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x22404a, ice: false, level: 0.1 },
    baseTemp: 13,
    leafColor: 0x4f7a2e,
    leafColor2: 0x3a6224,
    birchLeaf: 0x7a9a3a,
    houseStyle: 'nordic',
    barrier: 'fence',
    shelf: 0.1,
    fieldColor: 0x7a9a3c,
    fieldColor2: 0x5e7e2e,
    farms: 0.3,
    hilltop: 0.25,
    neighbours: ['alpine', 'farmland', 'lakes', 'moor'],
  },
  {
    id: 'alpine',
    name: 'Alpine Snow',
    seed: 4242,
    mud: { amount: 1, color: 0x544636, depth: 0.16, dark: 0.82 },
    road: { name: 'packed snow', grip: 0.55, rolling: 0.02, slipPeak: 0.2, falloff: 0.88, bumpiness: 0.02 },
    verge: { name: 'deep snow', grip: 0.4, rolling: 0.11, slipPeak: 0.24, falloff: 0.82, bumpiness: 0.05 },
    skyTop: 0x4c78b0,
    skyHorizon: 0xdbe4ee,
    fog: 0xd0dae4,
    fogNear: 25,
    fogFar: 950,
    sun: 0xdedad2,
    ambient: 0x5e6c88,
    roadColor: 0xc6ccd6,
    roadColor2: 0xa8b0be,
    groundColor: 0xccd4de,
    groundColor2: 0xbcc6d2,
    rockColor: 0x6e6a70,
    treeColor: 0x2a4a3a,
    treeColor2: 0x1f3a2e,
    trunkColor: 0x4a3426,
    treeDensity: 1.0,
    hilliness: 40,
    treeShape: 'pine',
    snowCaps: true,
    groundColor3: 0xd6dde6,
    groundAmb: 0x9aa4b4,
    sunDir: [0.3, 0.62, -0.5],
    cloudiness: 0.55,
    cloudColor: 0xf6f8fc,
    groundKind: 'snow',
    roadKind: 'snow',
    grassColor: 0x8a7a5a,
    flowers: false,
    species: { pine: 1 },
    forest: 0.8,
    grass: 0.35,
    mountains: 560,
    mesas: false,
    snowLine: 60,
    water: { color: 0x8aa8c0, ice: true, level: 0.03 },
    baseTemp: 10,
    climate: { cloudy: 1.2, precip: 1.2 },
    leafColor: 0x4a6a34,
    leafColor2: 0x3a5628,
    birchLeaf: 0x6a8a3a,
    houseStyle: 'chalet',
    barrier: 'armco',
    shelf: 0.45,
    fieldColor: 0x7a9a4c,
    fieldColor2: 0x6a8a40,
    farms: 0.15,
    hilltop: 0.5,
    arches: true,
    neighbours: ['forest', 'moor', 'lakes'],
  },
  {
    id: 'desert',
    name: 'Desert Canyon',
    seed: 9001,
    road: { name: 'hardpack', grip: 0.9, rolling: 0.015, slipPeak: 0.16, falloff: 0.82, bumpiness: 0.02 },
    verge: { name: 'sand', grip: 0.55, rolling: 0.09, slipPeak: 0.22, falloff: 0.8, bumpiness: 0.04 },
    skyTop: 0x2a6cc0,
    skyHorizon: 0xead6b4,
    fog: 0xe2cca8,
    fogNear: 40,
    fogFar: 1300,
    sun: 0xeedcc4,
    ambient: 0x627290,
    roadColor: 0xb89070,
    roadColor2: 0x9a7452,
    groundColor: 0xc09468,
    groundColor2: 0xa87e54,
    rockColor: 0x9a5a3a,
    treeColor: 0x6a7a3a,
    treeColor2: 0x55652e,
    trunkColor: 0x6a5038,
    treeDensity: 0.35,
    hilliness: 34,
    treeShape: 'round',
    snowCaps: false,
    groundColor3: 0xb48c62,
    groundAmb: 0x8a6448,
    sunDir: [-0.45, 0.7, 0.35],
    cloudiness: 0.18,
    cloudColor: 0xfaf2e6,
    groundKind: 'sand',
    roadKind: 'hardpack',
    grassColor: 0xa89650,
    flowers: false,
    species: { cactus: 0.35, shrub: 0.65 },
    forest: 0,
    grass: 0.55,
    mountains: 240,
    mesas: true,
    snowLine: Infinity,
    water: null,
    baseTemp: 27,
    climate: { cloudy: 0.5, fog: 0.2, precip: 0.25 }, // dry: mostly sun
    leafColor: 0x6a7a3a,
    leafColor2: 0x55652e,
    birchLeaf: 0x7a8a42,
    houseStyle: 'adobe',
    barrier: 'none',
    highRock: 0,
    shelf: 0.25,
    fieldColor: 0xb09a5a,
    fieldColor2: 0x9a8448,
    farms: 0.05,
    hilltop: 0.35,
    aqueduct: 0.18,
    arches: true,
    rocks: { roadside: 0.55, distant: 0.5 },
    dusty: true,
    neighbours: ['tuscany', 'farmland'],
  },
  {
    id: 'farmland',
    name: 'Farmland Lanes',
    seed: 2718,
    mud: { amount: 3, color: 0x6a5236, depth: 0.24, dark: 0.86 },
    road: { name: 'gravel', grip: 0.84, rolling: 0.018, slipPeak: 0.18, falloff: 0.84, bumpiness: 0.022 },
    verge: { name: 'grass', grip: 0.64, rolling: 0.06, slipPeak: 0.2, falloff: 0.78, bumpiness: 0.05 },
    skyTop: 0x4a7cc4,
    skyHorizon: 0xcadae2,
    fog: 0xbccad0,
    fogNear: 40,
    fogFar: 1250,
    sun: 0xfff0d0,
    ambient: 0x6e82a2,
    roadColor: 0xa48a66,
    roadColor2: 0x88704e,
    groundColor: 0x5e8a38,
    groundColor2: 0x4a7030,
    rockColor: 0x8a8478,
    treeColor: 0x34622c,
    treeColor2: 0x284e22,
    trunkColor: 0x5a3e28,
    treeDensity: 0.7,
    hilliness: 26,
    treeShape: 'round',
    snowCaps: false,
    groundColor3: 0x8a9a44,
    groundAmb: 0x50503a,
    sunDir: [0.5, 0.6, 0.4],
    cloudiness: 0.38,
    cloudColor: 0xf6f2ec,
    groundKind: 'grass',
    roadKind: 'gravel',
    grassColor: 0x62923a,
    flowers: true,
    species: { leafy: 0.65, birch: 0.2, pine: 0.15 },
    forest: 0.35,
    grass: 1.1,
    mountains: 160,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x2a4a50, ice: false, level: 0.06 },
    baseTemp: 15,
    leafColor: 0x58842e,
    leafColor2: 0x426a26,
    birchLeaf: 0x7e9e3c,
    houseStyle: 'farm',
    barrier: 'fence',
    fieldColor: 0x8aaa40,
    fieldColor2: 0x6e8e34,
    farms: 0.85,
    hilltop: 0.4,
    aqueduct: 0.15,
    neighbours: ['forest', 'tuscany', 'lakes', 'moor'],
  },
  {
    id: 'coast',
    name: 'Coastal Tarmac',
    seed: 6060,
    mud: { amount: 0.7, color: 0x76664c, depth: 0.16, dark: 0.9 },
    road: { name: 'tarmac', grip: 1.04, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0.008 },
    verge: { name: 'dry scrub', grip: 0.6, rolling: 0.07, slipPeak: 0.2, falloff: 0.78, bumpiness: 0.05 },
    skyTop: 0x2c6ec8,
    skyHorizon: 0xd8e4ec,
    fog: 0xcad8e0,
    fogNear: 50,
    fogFar: 1400,
    sun: 0xfff0dc,
    ambient: 0x6a7c9c,
    roadColor: 0x5a5a5e,
    roadColor2: 0x48484c,
    groundColor: 0x8a8a50,
    groundColor2: 0x6e7440,
    rockColor: 0xb0a490,
    treeColor: 0x3a5a2e,
    treeColor2: 0x2c4824,
    trunkColor: 0x5a4a38,
    treeDensity: 0.6,
    hilliness: 46,
    treeShape: 'round',
    snowCaps: false,
    groundColor3: 0xa09a5c,
    groundAmb: 0x6a5e44,
    sunDir: [-0.4, 0.66, 0.4],
    cloudiness: 0.22,
    cloudColor: 0xfaf6ee,
    groundKind: 'grass',
    roadKind: 'tarmac',
    grassColor: 0x9a9a52,
    flowers: true,
    flowerColors: [0xe83a2a, 0xf2e8f0, 0xf2d040],
    species: { leafy: 0.45, pine: 0.35, shrub: 0.2 },
    forest: 0.25,
    grass: 0.75,
    mountains: 380,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x1e5a7a, ice: false, level: 0.22 },
    baseTemp: 21,
    climate: { fog: 1.3 },
    leafColor: 0x6a7a44,
    leafColor2: 0x52623a,
    birchLeaf: 0x7a8a48,
    houseStyle: 'med',
    barrier: 'armco',
    shelf: 0.15,
    fieldColor: 0x7a8a3c,
    fieldColor2: 0x5e6e34,
    farms: 0.2,
    hilltop: 0.5,
    aqueduct: 0.2,
    arches: true,
    shore: { cliffs: 0.75 },
    sandColor: 0xcbb488,
    isles: 0.35,
  },
  {
    id: 'moor',
    name: 'Highland Moor',
    seed: 8128,
    mud: { amount: 3, color: 0x4a3a28, depth: 0.26, dark: 0.82 },
    road: { name: 'gravel', grip: 0.8, rolling: 0.02, slipPeak: 0.18, falloff: 0.84, bumpiness: 0.03 },
    verge: { name: 'peat', grip: 0.55, rolling: 0.08, slipPeak: 0.2, falloff: 0.78, bumpiness: 0.06 },
    skyTop: 0x4c6c9c,
    skyHorizon: 0xc4ccd4,
    fog: 0xaab4bc,
    fogNear: 25,
    fogFar: 900,
    sun: 0xf0e4d0,
    ambient: 0x66789a,
    roadColor: 0x8a7e6a,
    roadColor2: 0x6e6452,
    groundColor: 0x6a7040,
    groundColor2: 0x52583a,
    rockColor: 0x6e6c68,
    treeColor: 0x2e4a2a,
    treeColor2: 0x223a20,
    trunkColor: 0x4a3828,
    treeDensity: 0.25,
    hilliness: 52,
    treeShape: 'pine',
    snowCaps: false,
    groundColor3: 0x7a5a5e,
    groundAmb: 0x4a4436,
    sunDir: [0.35, 0.5, -0.55],
    cloudiness: 0.6,
    cloudColor: 0xe8eaee,
    groundKind: 'grass',
    roadKind: 'gravel',
    grassColor: 0x7a7a44,
    flowers: true,
    flowerColors: [0x9a4a9a, 0xb06ab0, 0x7a3a7a],
    species: { pine: 0.5, birch: 0.2, shrub: 0.3 },
    forest: 0.15,
    grass: 1.2,
    mountains: 420,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x2a3a44, ice: false, level: 0.08 },
    baseTemp: 10,
    climate: { fog: 1.8, precip: 1.3 }, // mist and drizzle
    leafColor: 0x4a6a30,
    leafColor2: 0x3a5628,
    birchLeaf: 0x6a8a3a,
    houseStyle: 'stone',
    barrier: 'wall',
    shelf: 0.2,
    fieldColor: 0x6a8a3c,
    fieldColor2: 0x5a7a34,
    farms: 0.3,
    hilltop: 0.4,
    aqueduct: 0.1,
    arches: true,
    // (Endless roads have always had fewer moor rocks than stages.)
    rocks: { roadside: 0.4, distant: 0.35, endless: 0.12 },
    neighbours: ['forest', 'alpine', 'farmland', 'lakes'],
  },
  {
    id: 'lakes',
    name: 'Lakeland Jumps',
    seed: 1919,
    mud: { amount: 2.5, color: 0x564632, depth: 0.22, dark: 0.84 },
    road: { name: 'gravel', grip: 0.86, rolling: 0.017, slipPeak: 0.18, falloff: 0.85, bumpiness: 0.02 },
    verge: { name: 'grass', grip: 0.62, rolling: 0.06, slipPeak: 0.2, falloff: 0.78, bumpiness: 0.06 },
    skyTop: 0x3a74c0,
    skyHorizon: 0xd0dce6,
    fog: 0xbccad4,
    fogNear: 35,
    fogFar: 1150,
    sun: 0xfff0d8,
    ambient: 0x6a80a4,
    roadColor: 0xa88e6a,
    roadColor2: 0x8a7050,
    groundColor: 0x557e34,
    groundColor2: 0x42662a,
    rockColor: 0x7e7a74,
    treeColor: 0x2c562a,
    treeColor2: 0x20421e,
    trunkColor: 0x5a3e28,
    treeDensity: 1.3,
    hilliness: 30,
    treeShape: 'pine',
    snowCaps: false,
    groundColor3: 0x7a8a3e,
    groundAmb: 0x4c4a34,
    sunDir: [0.45, 0.55, 0.5],
    cloudiness: 0.4,
    cloudColor: 0xf4f2ee,
    groundKind: 'grass',
    roadKind: 'gravel',
    grassColor: 0x5a8a36,
    flowers: true,
    species: { pine: 0.5, birch: 0.4, leafy: 0.1 },
    forest: 0.9,
    grass: 0.9,
    mountains: 140,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x1e3a4e, ice: false, level: 0.2 },
    baseTemp: 12,
    climate: { fog: 1.4 },
    leafColor: 0x4f7a2e,
    leafColor2: 0x3a6224,
    birchLeaf: 0x86a640,
    houseStyle: 'nordic',
    barrier: 'none',
    fieldColor: 0x7a9a3c,
    fieldColor2: 0x5e7e2e,
    farms: 0.3,
    hilltop: 0.2,
    jumps: { min: 2, span: 4 },
    neighbours: ['forest', 'farmland', 'moor', 'alpine'],
  },
  {
    id: 'beach',
    name: 'Palm Beach',
    seed: 3131,
    road: { name: 'sandy hardpack', grip: 0.86, rolling: 0.018, slipPeak: 0.17, falloff: 0.84, bumpiness: 0.018 },
    verge: { name: 'soft sand', grip: 0.52, rolling: 0.1, slipPeak: 0.23, falloff: 0.8, bumpiness: 0.04 },
    skyTop: 0x1e78d0,
    skyHorizon: 0xd4ecf2,
    fog: 0xc8e0e6,
    fogNear: 60,
    fogFar: 1450,
    sun: 0xfff2d8,
    ambient: 0x6c86a8,
    roadColor: 0xc0a47a,
    roadColor2: 0xa68a62,
    groundColor: 0x6e9a42,
    groundColor2: 0x8a9a4c,
    rockColor: 0xa89880,
    treeColor: 0x2f6a34,
    treeColor2: 0x255628,
    trunkColor: 0x7a6248,
    treeDensity: 0.6,
    hilliness: 20,
    treeShape: 'round',
    snowCaps: false,
    groundColor3: 0xb8a866,
    groundAmb: 0x7a6c4c,
    sunDir: [-0.35, 0.72, 0.38],
    cloudiness: 0.24,
    cloudColor: 0xfcf8f0,
    groundKind: 'grass',
    roadKind: 'hardpack',
    grassColor: 0x8aa04a,
    flowers: true,
    flowerColors: [0xf04a6a, 0xf2a020, 0xf8f0f4],
    species: { palm: 0.6, shrub: 0.25, leafy: 0.15 },
    forest: 0.22,
    grass: 0.7,
    mountains: 220,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x14848e, ice: false, level: 0.22 },
    baseTemp: 26,
    climate: { fog: 0.4, precip: 0.7 },
    leafColor: 0x4a8a34,
    leafColor2: 0x367028,
    birchLeaf: 0x7a9a3a,
    houseStyle: 'med',
    barrier: 'none',
    highRock: 0.5,
    fieldColor: 0x7a9a3c,
    fieldColor2: 0x5e7e2e,
    farms: 0.05,
    hilltop: 0.2,
    shore: { cliffs: 0.08 },
    sandColor: 0xeee0bc,
    tropical: true,
    isles: 0.4,
  },
  // ---- added later: seeded stages roll these apart, so older seeds keep their biome.
  {
    id: 'tuscany',
    name: 'Tuscan Hills',
    seed: 5150,
    mud: { amount: 1, color: 0x8a6a48, depth: 0.16, dark: 0.9 },
    road: { name: 'white gravel', grip: 0.83, rolling: 0.018, slipPeak: 0.18, falloff: 0.84, bumpiness: 0.022 },
    verge: { name: 'dry grass', grip: 0.6, rolling: 0.06, slipPeak: 0.2, falloff: 0.78, bumpiness: 0.05 },
    skyTop: 0x3a78c8,
    skyHorizon: 0xe4dcc6,
    fog: 0xd8d0bc,
    fogNear: 50,
    fogFar: 1500,
    sun: 0xfff0d0,
    ambient: 0x70809e,
    roadColor: 0xd8ccb0,
    roadColor2: 0xbcae90,
    groundColor: 0x8a9a48,
    groundColor2: 0x76863c,
    rockColor: 0xb8a888,
    treeColor: 0x2e4a2a,
    treeColor2: 0x24402a,
    trunkColor: 0x5a4632,
    treeDensity: 0.55,
    hilliness: 36,
    treeShape: 'round',
    snowCaps: false,
    groundColor3: 0xc4aa5e,
    groundAmb: 0x6a6040,
    sunDir: [-0.5, 0.6, 0.45],
    cloudiness: 0.22,
    cloudColor: 0xfaf6ee,
    groundKind: 'grass',
    roadKind: 'gravel',
    grassColor: 0xa4a04e,
    flowers: true,
    flowerColors: [0xe83a2a, 0xf2e8f0, 0x9a6ad0],
    species: { cypress: 0.45, leafy: 0.4, shrub: 0.15 },
    forest: 0.16,
    grass: 0.9,
    mountains: 300,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x3a6a6a, ice: false, level: 0.05 },
    baseTemp: 22,
    climate: { fog: 0.8, precip: 0.6 },
    // Olive trees: silvery grey-green.
    leafColor: 0x8a9a6a,
    leafColor2: 0x6e7e56,
    birchLeaf: 0x9aa86a,
    houseStyle: 'tuscan',
    barrier: 'wall',
    shelf: 0.06,
    fieldColor: 0xc8a850,
    fieldColor2: 0xa88a3c,
    farms: 0.8,
    hilltop: 0.9,
    aqueduct: 0.75,
    neighbours: ['farmland', 'desert'],
  },
  {
    id: 'jungle',
    name: 'Rainforest Mud',
    seed: 6464,
    mud: { amount: 4, color: 0x48301f, depth: 0.28, dark: 0.74 },
    road: { name: 'red mud', grip: 0.74, rolling: 0.024, slipPeak: 0.19, falloff: 0.85, bumpiness: 0.03 },
    verge: { name: 'undergrowth', grip: 0.55, rolling: 0.09, slipPeak: 0.22, falloff: 0.8, bumpiness: 0.07 },
    skyTop: 0x3a6aa0,
    skyHorizon: 0xc8d4cc,
    fog: 0xa8b8ac,
    fogNear: 20,
    fogFar: 850,
    sun: 0xfff0d8,
    ambient: 0x5a7a7a,
    roadColor: 0xa65c38,
    roadColor2: 0x80462a,
    groundColor: 0x3e6a2a,
    groundColor2: 0x2e5622,
    rockColor: 0x6a6a5a,
    treeColor: 0x2a5a2a,
    treeColor2: 0x1e4a22,
    trunkColor: 0x6a5a48,
    treeDensity: 2.2,
    hilliness: 42,
    treeShape: 'round',
    snowCaps: false,
    groundColor3: 0x4a7a2e,
    groundAmb: 0x3a5030,
    sunDir: [0.3, 0.75, 0.3],
    cloudiness: 0.55,
    cloudColor: 0xf0f0ec,
    groundKind: 'grass',
    roadKind: 'gravel',
    grassColor: 0x4a8a2e,
    flowers: true,
    flowerColors: [0xe8304a, 0xf2a020, 0xc040c0],
    species: { jungle: 0.5, palm: 0.2, leafy: 0.2, shrub: 0.1 },
    forest: 1,
    grass: 1.3,
    mountains: 420,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x4a5a3a, ice: false, level: 0.08 },
    baseTemp: 28,
    climate: { cloudy: 1.4, fog: 1.6, precip: 1.8 },
    leafColor: 0x3a7a2a,
    leafColor2: 0x2a6222,
    birchLeaf: 0x5a9a3a,
    houseStyle: 'tropic',
    barrier: 'none',
    shelf: 0.15,
    fieldColor: 0x6aa03a,
    fieldColor2: 0x4a8030,
    farms: 0.1,
    hilltop: 0.1,
    neighbours: ['karst', 'asia'],
    tropical: true,
  },
  {
    id: 'karst',
    name: 'Karst Towers',
    seed: 7373,
    mud: { amount: 1.5, color: 0x7e5640, depth: 0.2, dark: 0.88 },
    road: { name: 'gravel', grip: 0.82, rolling: 0.019, slipPeak: 0.18, falloff: 0.84, bumpiness: 0.024 },
    verge: { name: 'grass', grip: 0.6, rolling: 0.065, slipPeak: 0.2, falloff: 0.78, bumpiness: 0.06 },
    skyTop: 0x5a86b8,
    skyHorizon: 0xd6dee0,
    fog: 0xbcc8c8,
    fogNear: 30,
    fogFar: 1300,
    sun: 0xfff2dc,
    ambient: 0x6a80a0,
    roadColor: 0xb8ac94,
    roadColor2: 0x9a8e76,
    groundColor: 0x5a8a38,
    groundColor2: 0x4a7a30,
    rockColor: 0xa8a69a,
    treeColor: 0x2f5a2f,
    treeColor2: 0x234a24,
    trunkColor: 0x5a4a38,
    treeDensity: 0.9,
    hilliness: 20,
    treeShape: 'round',
    snowCaps: false,
    groundColor3: 0x8aaa48,
    groundAmb: 0x4a5a3a,
    sunDir: [0.4, 0.6, -0.4],
    cloudiness: 0.5,
    cloudColor: 0xf2f2f0,
    groundKind: 'grass',
    roadKind: 'gravel',
    grassColor: 0x6a9a3a,
    flowers: true,
    flowerColors: [0xf2e8f0, 0xe85a8a, 0xf2c21a],
    species: { leafy: 0.45, jungle: 0.2, palm: 0.15, shrub: 0.2 },
    forest: 0.4,
    grass: 1.1,
    mountains: 220,
    mesas: false,
    karst: true,
    snowLine: Infinity,
    water: { color: 0x3a6a66, ice: false, level: 0.15 },
    baseTemp: 20,
    climate: { fog: 1.8, precip: 1.3 },
    leafColor: 0x4a8a34,
    leafColor2: 0x3a7028,
    birchLeaf: 0x7aa83a,
    houseStyle: 'tropic',
    barrier: 'none',
    highRock: 0.4,
    shelf: 0.12,
    fieldColor: 0x7ab83a,
    fieldColor2: 0x5a9a30,
    farms: 0.5,
    hilltop: 0.2,
    neighbours: ['jungle', 'asia'],
    tropical: true,
  },
  {
    id: 'islands',
    name: 'Island Hopping',
    seed: 8484,
    road: { name: 'coral hardpack', grip: 0.88, rolling: 0.017, slipPeak: 0.17, falloff: 0.84, bumpiness: 0.018 },
    verge: { name: 'sandy grass', grip: 0.56, rolling: 0.08, slipPeak: 0.22, falloff: 0.8, bumpiness: 0.04 },
    skyTop: 0x1a80d8,
    skyHorizon: 0xd0ecf4,
    fog: 0xc4e2ea,
    fogNear: 60,
    fogFar: 1700,
    sun: 0xfff2d8,
    ambient: 0x6a88aa,
    roadColor: 0xdccca4,
    roadColor2: 0xc0b088,
    groundColor: 0x5a9a3c,
    groundColor2: 0x4a8a34,
    rockColor: 0x9a8a78,
    treeColor: 0x2a7030,
    treeColor2: 0x20602a,
    trunkColor: 0x7a6248,
    treeDensity: 0.9,
    hilliness: 38,
    treeShape: 'round',
    snowCaps: false,
    groundColor3: 0x9ab85a,
    groundAmb: 0x6a6c4c,
    sunDir: [-0.3, 0.74, 0.4],
    cloudiness: 0.28,
    cloudColor: 0xfcf8f0,
    groundKind: 'grass',
    roadKind: 'hardpack',
    grassColor: 0x7aa84a,
    flowers: true,
    flowerColors: [0xf04a6a, 0xf2a020, 0xf8f0f4],
    species: { palm: 0.45, jungle: 0.3, shrub: 0.25 },
    forest: 0.5,
    grass: 0.8,
    mountains: 300,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x0e8aa0, ice: false, level: 0.22 },
    baseTemp: 27,
    climate: { fog: 0.4, precip: 0.9 },
    leafColor: 0x4a8a34,
    leafColor2: 0x367028,
    birchLeaf: 0x7a9a3a,
    houseStyle: 'med',
    barrier: 'none',
    fieldColor: 0x7a9a3c,
    fieldColor2: 0x5e7e2e,
    farms: 0.1,
    hilltop: 0.4,
    shore: { cliffs: 0.35 },
    sandColor: 0xf2e8cc,
    tropical: true,
    isles: 1,
  },
  {
    id: 'asia',
    name: 'Bamboo Hills',
    seed: 9292,
    mud: { amount: 2.5, color: 0x645038, depth: 0.22, dark: 0.84 },
    road: { name: 'clay gravel', grip: 0.8, rolling: 0.02, slipPeak: 0.18, falloff: 0.84, bumpiness: 0.026 },
    verge: { name: 'wet grass', grip: 0.58, rolling: 0.07, slipPeak: 0.21, falloff: 0.79, bumpiness: 0.06 },
    skyTop: 0x4a7cb4,
    skyHorizon: 0xd2ded6,
    fog: 0xb2c4ba,
    fogNear: 25,
    fogFar: 1150,
    sun: 0xfff2dc,
    ambient: 0x62809a,
    roadColor: 0xb08a62,
    roadColor2: 0x8e6c4a,
    groundColor: 0x4a8a2c,
    groundColor2: 0x3a7a26,
    rockColor: 0x8a8a7e,
    treeColor: 0x2a6230,
    treeColor2: 0x1e5226,
    trunkColor: 0x5a4a38,
    treeDensity: 1.5,
    // Steep green hills, row behind row.
    hilliness: 60,
    treeShape: 'round',
    snowCaps: false,
    groundColor3: 0x6aaa34,
    groundAmb: 0x445a34,
    sunDir: [0.42, 0.6, -0.42],
    cloudiness: 0.5,
    cloudColor: 0xf2f2ee,
    groundKind: 'grass',
    roadKind: 'gravel',
    grassColor: 0x5a9a2e,
    flowers: true,
    flowerColors: [0xf2a0c0, 0xf8f4f0, 0xe83a3a],
    species: { bamboo: 0.5, leafy: 0.38, shrub: 0.12 },
    forest: 0.85,
    grass: 1.2,
    mountains: 520,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x3a6a5e, ice: false, level: 0.12 },
    baseTemp: 17,
    climate: { fog: 1.7, precip: 1.3 },
    leafColor: 0x3e8a2c,
    leafColor2: 0x2e7024,
    birchLeaf: 0x6aa83a,
    houseStyle: 'asian',
    barrier: 'none',
    shelf: 0.3,
    // Rice paddies and tea: bright greens.
    fieldColor: 0x8ac83a,
    fieldColor2: 0x6aaa2e,
    farms: 0.45,
    hilltop: 0.5,
    // Bamboo Hills are never flat.
    hills: { min: 0.55, span: 0.6, ultraMax: 1.35 },
    neighbours: ['karst', 'jungle'],
  },
  // ---- era 1: the cloud lands, high roads in and over a sea of cloud.
  {
    id: 'cloudforest',
    name: 'Cloud Forest',
    seed: 1717,
    era: 1,
    mud: { amount: 3.5, color: 0x4e3624, depth: 0.26, dark: 0.8 },
    road: { name: 'wet clay', grip: 0.76, rolling: 0.023, slipPeak: 0.19, falloff: 0.85, bumpiness: 0.026 },
    verge: { name: 'moss', grip: 0.52, rolling: 0.09, slipPeak: 0.22, falloff: 0.8, bumpiness: 0.06 },
    skyTop: 0x3a72b8,
    skyHorizon: 0xd2dee0,
    fog: 0xc2ccc8,
    fogNear: 40,
    fogFar: 1500,
    sun: 0xfff0dc,
    ambient: 0x62809a,
    roadColor: 0x9a6040,
    roadColor2: 0x7a4a30,
    groundColor: 0x3a6a2e,
    groundColor2: 0x2e5a28,
    rockColor: 0x5e6658,
    treeColor: 0x2a5a30,
    treeColor2: 0x1e4a26,
    trunkColor: 0x5a5444,
    treeDensity: 1.8,
    hilliness: 48,
    treeShape: 'round',
    snowCaps: false,
    groundColor3: 0x4e7a34,
    groundAmb: 0x3a5434,
    sunDir: [0.35, 0.7, -0.4],
    cloudiness: 0.45,
    cloudColor: 0xf6f6f2,
    groundKind: 'grass',
    roadKind: 'gravel',
    grassColor: 0x4a8a34,
    flowers: true,
    flowerColors: [0xe8304a, 0xf2a020, 0xb040c0, 0xf4f0f4],
    // Tree ferns stand in for palms; mossy broadleaves and the tangle of the forest.
    species: { jungle: 0.45, leafy: 0.3, palm: 0.15, shrub: 0.1 },
    forest: 1,
    grass: 1.3,
    mountains: 380,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x3a5a4a, ice: false, level: 0.06 },
    baseTemp: 16,
    climate: { cloudy: 1.3, fog: 1.4, precip: 1.5 },
    leafColor: 0x3a7a30,
    leafColor2: 0x2a6226,
    birchLeaf: 0x5a9a3a,
    houseStyle: 'tropic',
    barrier: 'none',
    fieldColor: 0x5a9a34,
    fieldColor2: 0x467e2c,
    tropical: true,
    farms: 0.15,
    hilltop: 0.1,
    hills: { min: 0.6, span: 0.9, ultraMax: 1.6 },
    climbs: 2,
    mixed: 0.35,
    cloud: { at: 0.35, depth: 75 },
    shelf: 0.3,
    neighbours: ['jungle', 'asia', 'skyridge', 'cloudline'],
  },
  {
    id: 'skyridge',
    name: 'Sky Ridges',
    seed: 2929,
    era: 1,
    mud: { amount: 0.6, color: 0x5a4a38, depth: 0.16, dark: 0.84 },
    road: { name: 'gravel', grip: 0.8, rolling: 0.02, slipPeak: 0.18, falloff: 0.84, bumpiness: 0.028 },
    verge: { name: 'scree', grip: 0.56, rolling: 0.08, slipPeak: 0.21, falloff: 0.8, bumpiness: 0.07 },
    // Thin air: a deep blue overhead.
    skyTop: 0x1a4ea8,
    skyHorizon: 0xc8d8ea,
    fog: 0xc4d0dc,
    fogNear: 60,
    fogFar: 1800,
    sun: 0xfff4e4,
    ambient: 0x6680a8,
    roadColor: 0x8e8474,
    roadColor2: 0x726a5c,
    groundColor: 0x8a8450,
    groundColor2: 0x76703e,
    rockColor: 0x7a7670,
    treeColor: 0x3a5230,
    treeColor2: 0x2e4428,
    trunkColor: 0x6a4a34,
    treeDensity: 0.18,
    hilliness: 54,
    treeShape: 'round',
    snowCaps: true,
    groundColor3: 0xa49a5a,
    groundAmb: 0x6a6450,
    sunDir: [-0.4, 0.66, 0.42],
    cloudiness: 0.3,
    cloudColor: 0xfafaf8,
    groundKind: 'grass',
    roadKind: 'gravel',
    grassColor: 0xa09a54,
    flowers: true,
    flowerColors: [0xf2e8f0, 0xf2c21a, 0x8a5ad0],
    species: { shrub: 0.7, pine: 0.3 },
    forest: 0.04,
    grass: 1.5,
    mountains: 460,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x2a4a5a, ice: false, level: 0.04 },
    baseTemp: 9,
    climate: { cloudy: 0.9, fog: 1.1, precip: 0.8 },
    leafColor: 0x5a7a3a,
    leafColor2: 0x4a6a30,
    birchLeaf: 0x7a9a42,
    houseStyle: 'stone',
    barrier: 'wall',
    fieldColor: 0x9aa04a,
    fieldColor2: 0x828a3e,
    tropical: true,
    farms: 0.05,
    hilltop: 0.2,
    arches: true,
    rocks: { roadside: 0.5, distant: 0.45 },
    hills: { min: 0.6, span: 0.9, ultraMax: 1.6 },
    climbs: 2.4,
    mixed: 0.2,
    cloud: { at: -0.35, depth: 55, snowAbove: 240 },
    shelf: 0.65,
    neighbours: ['alpine', 'moor', 'cloudforest', 'cloudline'],
  },
  {
    id: 'cloudline',
    name: 'Cloud Line',
    seed: 3838,
    era: 1,
    mud: { amount: 2.5, color: 0x5a4a38, depth: 0.22, dark: 0.86 },
    road: { name: 'gravel', grip: 0.79, rolling: 0.021, slipPeak: 0.18, falloff: 0.84, bumpiness: 0.026 },
    verge: { name: 'wet grass', grip: 0.55, rolling: 0.075, slipPeak: 0.21, falloff: 0.79, bumpiness: 0.06 },
    skyTop: 0x2a62b4,
    skyHorizon: 0xcedce6,
    fog: 0xc0ccd0,
    fogNear: 50,
    fogFar: 1700,
    sun: 0xfff2e0,
    ambient: 0x6480a2,
    roadColor: 0x9a7c5c,
    roadColor2: 0x7c6246,
    groundColor: 0x4e7a34,
    groundColor2: 0x3e6a2c,
    rockColor: 0x6e7068,
    treeColor: 0x2a5a30,
    treeColor2: 0x1e4a26,
    trunkColor: 0x5a5040,
    treeDensity: 1.3,
    hilliness: 52,
    treeShape: 'round',
    snowCaps: true,
    groundColor3: 0x8a8a4a,
    groundAmb: 0x4a5a3c,
    sunDir: [0.45, 0.62, 0.4],
    cloudiness: 0.38,
    cloudColor: 0xf8f8f4,
    groundKind: 'grass',
    roadKind: 'gravel',
    grassColor: 0x6a923e,
    flowers: true,
    flowerColors: [0xe8304a, 0xf2c21a, 0xf4f0f4],
    species: { jungle: 0.3, leafy: 0.3, shrub: 0.25, palm: 0.15 },
    forest: 0.8,
    grass: 1.3,
    mountains: 420,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x2e5050, ice: false, level: 0.05 },
    baseTemp: 13,
    climate: { cloudy: 1.1, fog: 1.3, precip: 1.2 },
    leafColor: 0x3e7a30,
    leafColor2: 0x2e6226,
    birchLeaf: 0x6a9a3a,
    houseStyle: 'stone',
    barrier: 'none',
    fieldColor: 0x6a9a3a,
    fieldColor2: 0x568030,
    tropical: true,
    farms: 0.1,
    hilltop: 0.15,
    rocks: { roadside: 0.25, distant: 0.2 },
    hills: { min: 0.6, span: 0.9, ultraMax: 1.6 },
    climbs: 2.2,
    mixed: 0.3,
    cloud: { at: 0, depth: 65, treeLine: 25, snowAbove: 300 },
    shelf: 0.5,
    neighbours: ['cloudforest', 'skyridge', 'asia'],
  },
  // ---- era 2: full landscapes, packed with buildings joined to each other
  // (docs/new-biomes-plan.md). Industry first, then Japan in blossom.
  {
    id: 'ironworks',
    name: 'Rust Yards',
    seed: 4747,
    era: 2,
    family: 'industrial',
    mud: { amount: 1.2, color: 0x4a4038, depth: 0.16, dark: 0.82 },
    road: { name: 'cracked tarmac', grip: 0.96, rolling: 0.014, slipPeak: 0.15, falloff: 0.79, bumpiness: 0.014 },
    verge: { name: 'cinders', grip: 0.6, rolling: 0.06, slipPeak: 0.19, falloff: 0.8, bumpiness: 0.05 },
    // Hazy, smoky, the sun a pale disc.
    skyTop: 0x5a7494,
    skyHorizon: 0xc8c4b8,
    fog: 0xaeaaa0,
    fogNear: 30,
    fogFar: 1100,
    sun: 0xffe8cc,
    ambient: 0x6a7080,
    roadColor: 0x56565a,
    roadColor2: 0x46464a,
    groundColor: 0x6a6a4a,
    groundColor2: 0x5a5840,
    rockColor: 0x6a6460,
    treeColor: 0x4a6232,
    treeColor2: 0x3a522a,
    trunkColor: 0x6a6258,
    treeDensity: 0.6,
    hilliness: 22,
    treeShape: 'round',
    snowCaps: false,
    groundColor3: 0x7e7652,
    groundAmb: 0x5a5448,
    sunDir: [0.38, 0.6, -0.45],
    cloudiness: 0.6,
    cloudColor: 0xdcdad4,
    groundKind: 'grass',
    roadKind: 'tarmac',
    grassColor: 0x7a8048,
    flowers: true,
    flowerColors: [0xc040a0, 0xf2e8d0, 0xf2c21a],
    // Birch saplings and buddleia pushing through the concrete.
    species: { birch: 0.5, shrub: 0.3, leafy: 0.2 },
    forest: 0.3,
    grass: 0.9,
    mountains: 160,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x3a4440, ice: false, level: 0.05 },
    baseTemp: 12,
    climate: { cloudy: 1.4, fog: 1.3, precip: 1.2 },
    leafColor: 0x5a7a34,
    leafColor2: 0x4a662c,
    birchLeaf: 0x8aa040,
    houseStyle: 'brick',
    barrier: 'mixed',
    fieldColor: 0x7a8a44,
    fieldColor2: 0x6a6a3a,
    farms: 0.05,
    hilltop: 0,
    hills: { min: 0.1, span: 0.5, ultraMax: 1 },
    mixed: 0.45,
    pace: { compact: 1.2, core: 1, pearls: 1, crescendo: 0.8, outskirts: 0.6 },
    districts: { steelworks: 1.2, railyard: 1, warehouses: 1.2, tankfarm: 0.6, scrapyard: 0.6, gasstation: 0.5, estate: 0.8 },
    spans: { hall: 0.8 },
    pads: 0.35,
    rails: 0.6,
    city: { length: [300, 700], rows: 3 },
    vista: 'industry',
    neighbours: ['farmland', 'moor'],
  },
  {
    id: 'docks',
    name: 'Docklands',
    seed: 5858,
    era: 2,
    family: 'industrial',
    mud: { amount: 0.8, color: 0x4a4438, depth: 0.14, dark: 0.84 },
    road: { name: 'concrete', grip: 0.98, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0.01 },
    verge: { name: 'rough ground', grip: 0.62, rolling: 0.06, slipPeak: 0.19, falloff: 0.8, bumpiness: 0.05 },
    skyTop: 0x3a6aa8,
    skyHorizon: 0xd0d8dc,
    fog: 0xbcc6cc,
    fogNear: 40,
    fogFar: 1300,
    sun: 0xfff0dc,
    ambient: 0x6a7c94,
    roadColor: 0x86847e,
    roadColor2: 0x74726c,
    groundColor: 0x6e7050,
    groundColor2: 0x5e6046,
    rockColor: 0x7a7670,
    treeColor: 0x4a6232,
    treeColor2: 0x3a522a,
    trunkColor: 0x6a6258,
    treeDensity: 0.35,
    hilliness: 10,
    treeShape: 'round',
    snowCaps: false,
    groundColor3: 0x8a8660,
    groundAmb: 0x5e5a50,
    sunDir: [-0.42, 0.62, 0.42],
    cloudiness: 0.5,
    cloudColor: 0xeceae4,
    groundKind: 'grass',
    roadKind: 'tarmac',
    grassColor: 0x80884e,
    flowers: false,
    species: { shrub: 0.5, birch: 0.3, leafy: 0.2 },
    forest: 0.12,
    grass: 0.7,
    mountains: 120,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x2a4a54, ice: false, level: 0.08 },
    baseTemp: 13,
    climate: { cloudy: 1.3, fog: 1.5, precip: 1.2 },
    leafColor: 0x5a7a34,
    leafColor2: 0x4a662c,
    birchLeaf: 0x8aa040,
    houseStyle: 'brick',
    barrier: 'mixed',
    fieldColor: 0x7a8a44,
    fieldColor2: 0x6a6a3a,
    shore: { cliffs: 0 },
    sandColor: 0x8a8070,
    farms: 0.02,
    hilltop: 0,
    hills: { min: 0, span: 0.35, ultraMax: 0.6 },
    mixed: 0.35,
    pace: { compact: 1, core: 1.2, pearls: 1, crescendo: 1, outskirts: 0.4 },
    districts: { quay: 1.4, containers: 1.4, fishmarket: 0.7, drydock: 0.6, warehouses: 1, gasstation: 0.4, railyard: 0.5 },
    spans: { hall: 0.5 },
    pads: 0.4,
    rails: 0.4,
    city: { length: [300, 700], rows: 3 },
    vista: 'industry',
    // On the sea: like the other shore lands, its runs stay by the water.
  },
  {
    id: 'touge',
    name: 'Sakura Pass',
    seed: 6969,
    era: 2,
    family: 'japan',
    mud: { amount: 0.6, color: 0x5a4632, depth: 0.14, dark: 0.86 },
    road: { name: 'tarmac', grip: 1.03, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0.008 },
    verge: { name: 'concrete gutter', grip: 0.62, rolling: 0.05, slipPeak: 0.18, falloff: 0.8, bumpiness: 0.07 },
    skyTop: 0x3a74c0,
    skyHorizon: 0xdee4ea,
    fog: 0xc8d0d8,
    fogNear: 50,
    fogFar: 1700,
    sun: 0xfff2e4,
    ambient: 0x6a80a4,
    roadColor: 0x505056,
    roadColor2: 0x424248,
    groundColor: 0x46783a,
    groundColor2: 0x386630,
    rockColor: 0x7a7a74,
    treeColor: 0x2a5230,
    treeColor2: 0x204626,
    trunkColor: 0x4a3a30,
    treeDensity: 1.4,
    hilliness: 58,
    treeShape: 'round',
    snowCaps: true,
    groundColor3: 0x5e8a40,
    groundAmb: 0x4a5a44,
    sunDir: [0.4, 0.62, -0.42],
    cloudiness: 0.35,
    cloudColor: 0xf6f4f2,
    groundKind: 'grass',
    roadKind: 'tarmac',
    grassColor: 0x5a8e3a,
    flowers: true,
    flowerColors: [0xf4c0d0, 0xf8f4f0, 0xe8d040],
    species: { sugi: 0.32, leafy: 0.28, sakura: 0.18, bamboo: 0.1, shrub: 0.12 },
    forest: 0.85,
    grass: 1.1,
    mountains: 480,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x2e5a62, ice: false, level: 0.08 },
    baseTemp: 15,
    climate: { fog: 1.2, precip: 1.1 },
    leafColor: 0x3e7a30,
    leafColor2: 0x2e6226,
    birchLeaf: 0x6a9a3a,
    houseStyle: 'japan',
    barrier: 'armco',
    fieldColor: 0x8ac83a,
    fieldColor2: 0x6aaa2e,
    farms: 0.15,
    hilltop: 0.2,
    hills: { min: 0.7, span: 0.7, ultraMax: 1.6 },
    climbs: 2,
    mixed: 0.08,
    shelf: 0.5,
    pace: { compact: 0.6, core: 0.8, pearls: 1.2, crescendo: 1, outskirts: 1.2 },
    districts: { cedar: 1.2, avenue: 1, passtop: 1.4, onsen: 0.7, shrine: 0.8, machi: 0.6, lake: 0.5 },
    spans: { torii: 0.15, shed: 0.8 },
    pads: 0,
    rails: 0.1,
    city: { length: [300, 500], rows: 2 },
    vista: 'fuji',
    blossom: { color: 0xf4b8cc, color2: 0xe89ab4 },
    neighbours: ['sakura', 'asia', 'alpine'],
  },
  {
    id: 'sakura',
    name: 'Sakura Valley',
    seed: 7171,
    era: 2,
    family: 'japan',
    mud: { amount: 2, color: 0x5e4a34, depth: 0.2, dark: 0.84 },
    // Japan seals its back roads: tarmac all through, a touch patchier than the pass.
    road: { name: 'tarmac', grip: 1.02, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0.01 },
    verge: { name: 'grass', grip: 0.6, rolling: 0.065, slipPeak: 0.2, falloff: 0.78, bumpiness: 0.06 },
    skyTop: 0x4a7cc0,
    skyHorizon: 0xe0e4e6,
    fog: 0xccd4d4,
    fogNear: 40,
    fogFar: 1500,
    sun: 0xfff2e2,
    ambient: 0x6a82a0,
    roadColor: 0x55555a,
    roadColor2: 0x47474c,
    groundColor: 0x4e8a34,
    groundColor2: 0x3e7a2c,
    rockColor: 0x86867e,
    treeColor: 0x2e5e30,
    treeColor2: 0x224e26,
    trunkColor: 0x4a3a30,
    treeDensity: 1.1,
    hilliness: 34,
    treeShape: 'round',
    snowCaps: true,
    groundColor3: 0x6aa23a,
    groundAmb: 0x4a5e3e,
    sunDir: [-0.38, 0.64, 0.44],
    cloudiness: 0.4,
    cloudColor: 0xf6f4f2,
    groundKind: 'grass',
    roadKind: 'tarmac',
    grassColor: 0x62a03a,
    flowers: true,
    flowerColors: [0xf4c0d0, 0xf8f4f0, 0xe8d040, 0x8a6ad0],
    species: { leafy: 0.34, sakura: 0.24, sugi: 0.2, bamboo: 0.12, shrub: 0.1 },
    forest: 0.6,
    grass: 1.2,
    mountains: 420,
    mesas: false,
    snowLine: Infinity,
    water: { color: 0x3a6a6a, ice: false, level: 0.14 },
    baseTemp: 16,
    climate: { fog: 1.3, precip: 1.2 },
    leafColor: 0x3e8a2c,
    leafColor2: 0x2e7024,
    birchLeaf: 0x6aa83a,
    houseStyle: 'japan',
    barrier: 'mixed',
    // Rice paddies and tea.
    fieldColor: 0x8ac83a,
    fieldColor2: 0x6aaa2e,
    farms: 0.5,
    hilltop: 0.45,
    hills: { min: 0.25, span: 0.7, ultraMax: 1.3 },
    mixed: 0.3,
    pace: { compact: 0.7, core: 1.2, pearls: 1.2, crescendo: 1, outskirts: 0.8 },
    districts: { machi: 1.4, avenue: 1.2, terraces: 1.2, shrine: 1, lake: 0.8, castle: 0.6, onsen: 0.5, cedar: 0.6 },
    spans: { torii: 0.2 },
    pads: 0,
    rails: 0.5,
    city: { length: [400, 800], rows: 3 },
    vista: 'fuji',
    blossom: { color: 0xf6c4d4, color2: 0xeaa2bc },
    neighbours: ['touge', 'asia', 'farmland'],
  },
];

// ------------------------------------------------------------------ trial landscapes

/** What the two cities share (docs/megacity-plan.md): sealed ground, no woods, no far mountains to speak of. */
const CITY = {
  family: 'megacity',
  trial: true,
  road: { name: 'tarmac', grip: 1, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0.008 },
  verge: { name: 'paving', grip: 0.92, rolling: 0.014, slipPeak: 0.14, falloff: 0.8, bumpiness: 0.01 },
  skyTop: 0x3a6cb0,
  skyHorizon: 0xc4ccd4,
  fogNear: 40,
  sun: 0xffeedc,
  ambient: 0x6a7a98,
  roadColor2: 0x3c3d42,
  rockColor: 0x74747a,
  treeColor: 0x3a5a36,
  treeColor2: 0x2c4a2a,
  trunkColor: 0x4a3a30,
  treeDensity: 0,
  treeShape: 'round',
  snowCaps: false,
  sunDir: [0.42, 0.6, 0.4],
  cloudiness: 0.45,
  cloudColor: 0xf2f2f4,
  groundKind: 'grass',
  roadKind: 'tarmac',
  grassColor: 0x5a7a40,
  flowers: false,
  species: {},
  forest: 0,
  grass: 0,
  mesas: false,
  snowLine: Infinity,
  water: null,
  leafColor: 0x4a7a34,
  leafColor2: 0x3a6428,
  birchLeaf: 0x6a9a3a,
  houseStyle: 'japan',
  barrier: 'none',
  fieldColor: 0x7a9a3c,
  fieldColor2: 0x5e7e2e,
  farms: 0,
  climbs: 0,
  mixed: 0,
} satisfies Partial<Biome>;

/**
 * Landscapes being tried out. They stand apart from BIOMES on purpose: nothing
 * that rolls, counts or numbers landscapes (seeds, ERA, endless runs, builder
 * codes, the scripts' rotations) can meet one. Only a trial stage names one
 * (TRIAL_TRACKS in tracks.ts). On release an entry moves to the end of BIOMES
 * with the next `era`, and loses `trial`.
 */
export const TRIAL_BIOMES: Biome[] = [
  {
    ...CITY,
    id: 'neonward',
    name: 'Neon Ward',
    seed: 3501,
    fog: 0xb4bcc6,
    fogFar: 1300,
    roadColor: 0x4a4b51,
    groundColor: 0x5e6066,
    groundColor2: 0x54565c,
    groundColor3: 0x66666a,
    groundAmb: 0x4a4a50,
    hilliness: 5,
    mountains: 60,
    baseTemp: 16,
    climate: { precip: 1.4 },
  },
  {
    ...CITY,
    id: 'harborheights',
    name: 'Harbor Heights',
    seed: 8522,
    fog: 0xb8c4c8,
    fogFar: 1150,
    roadColor: 0x4e4d4e,
    groundColor: 0x646260,
    groundColor2: 0x585654,
    groundColor3: 0x6c6862,
    groundAmb: 0x4c4a46,
    hilliness: 5,
    mountains: 260,
    baseTemp: 23,
    tropical: true,
    // (Shown only where a stage has a harbor: cityHill.ts.)
    water: { color: 0x24505a, ice: false, level: 0 },
    climate: { precip: 1.6, fog: 1.3 },
  },
];

// ------------------------------------------------------------------ helpers

/** East Asian buildings: temples, pagodas, markets and their kind of house. */
export function eastAsian(b: { houseStyle: HouseStyle }): boolean {
  return b.houseStyle === 'asian' || b.houseStyle === 'japan';
}

// ------------------------------------------------------------------ eras

/** The newest era of landscapes: what new seeds are rolled with. */
export const ERA = Math.max(0, ...BIOMES.map((b) => b.era ?? 0));

/** The original landscapes, in their order: the ones every seed's own roll picks from. */
export const ORIGINAL = BIOMES.filter((b) => !b.era);

/** The original landscapes count as this many in the draw against newer ones
 *  (the inland ones: beaches have their own roll among them). Never change it. */
const ORIGINAL_WEIGHT = 12;

/** Salt of the rally landscapes' draw. Never change it. */
const RALLY_SALT = 0x6a09e667;

/** A stable number in (0, 1] for a seed and a name. */
function draw(seed: number, name: string, salt: number): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return 1 - mulberry32((seed ^ h ^ salt) >>> 0)();
}

/** Anything that can enter an era draw: a rally biome, a trail biome... */
export interface EraEntrant {
  id: string;
  /** 0 / unset: one of the originals. */
  era?: number;
  /** Share of seeds against the other newer entrants (default 1). */
  weight?: number;
}

/**
 * The newer entrant (era 1..`era`) of `list` that takes this seed over, if any.
 *
 * The originals (era 0) run as one entrant of weight `originalWeight`, each
 * newer one on its own, in a weighted draw where every entrant scores the seed
 * by its own name. A new entrant only takes the seeds it scores best on, so
 * every other seed keeps what it had, and a seed that an entrant of era `e`
 * takes is the same with any `era` >= `e`. Each family of lists (rally, trail)
 * has its own `salt`, so their draws are unrelated.
 */
export function pickByEra<T extends EraEntrant>(list: readonly T[], seed: number, era: number, originalWeight: number, salt: number): T | undefined {
  if (era <= 0) return undefined;
  let best: T | undefined;
  let bestScore = -Math.log(draw(seed, 'original', salt)) / originalWeight;
  for (const b of list) {
    if (!b.era || b.era > era) continue;
    const score = -Math.log(draw(seed, b.id, salt)) / (b.weight ?? 1);
    if (score < bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best;
}

/** The newer rally landscape (era 1..`era`) that takes this seed over, if any (see `pickByEra`). */
export function newerBiome(seed: number, era: number): Biome | undefined {
  return pickByEra(BIOMES, seed, era, ORIGINAL_WEIGHT, RALLY_SALT);
}
