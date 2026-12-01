// Biomes are pure data: palette, fog, surface grip and scenery density.
// Seasons (seasons.ts) and time of day / weather (weather.ts) dress a copy.

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type HouseStyle = 'nordic' | 'chalet' | 'adobe' | 'farm' | 'med' | 'stone';
export type Barrier = 'none' | 'fence' | 'wall' | 'armco' | 'mixed';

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
  species: { pine?: number; leafy?: number; birch?: number; cactus?: number; shrub?: number; palm?: number };
  /** Background forest density (0..1) and patchiness. */
  forest: number;
  grass: number; // tuft density multiplier
  mountains: number; // height of the far ranges in metres
  mesas: boolean;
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
  ice?: { surface: Surface; amount: number } | null; // icy patches on the road
  headlights?: number; // 0..1 headlight strength
}

export const BIOMES: Biome[] = [
  {
    id: 'forest',
    name: 'Forest Gravel',
    seed: 1337,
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
    fieldColor: 0x7a9a3c,
    fieldColor2: 0x5e7e2e,
  },
  {
    id: 'alpine',
    name: 'Alpine Snow',
    seed: 4242,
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
    fieldColor: 0x7a9a4c,
    fieldColor2: 0x6a8a40,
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
    fieldColor: 0xb09a5a,
    fieldColor2: 0x9a8448,
  },
  {
    id: 'farmland',
    name: 'Farmland Lanes',
    seed: 2718,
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
  },
  {
    id: 'coast',
    name: 'Coastal Tarmac',
    seed: 6060,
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
    fieldColor: 0x7a8a3c,
    fieldColor2: 0x5e6e34,
    shore: { cliffs: 0.75 },
    sandColor: 0xcbb488,
  },
  {
    id: 'moor',
    name: 'Highland Moor',
    seed: 8128,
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
    fieldColor: 0x6a8a3c,
    fieldColor2: 0x5a7a34,
  },
  {
    id: 'lakes',
    name: 'Lakeland Jumps',
    seed: 1919,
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
    fieldColor: 0x7a9a3c,
    fieldColor2: 0x5e7e2e,
    shore: { cliffs: 0.08 },
    sandColor: 0xeee0bc,
    tropical: true,
  },
];
