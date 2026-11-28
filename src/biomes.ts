// Biomes are pure data: palette, fog, surface grip and scenery density.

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
}

export const BIOMES: Biome[] = [
  {
    id: 'forest',
    name: 'Forest Gravel',
    seed: 1337,
    road: { name: 'gravel', grip: 0.82, rolling: 0.018, slipPeak: 0.18, falloff: 0.84, bumpiness: 0.025 },
    verge: { name: 'grass', grip: 0.62, rolling: 0.06, slipPeak: 0.2, falloff: 0.78, bumpiness: 0.06 },
    skyTop: 0x3a6fb0,
    skyHorizon: 0xc9d8e0,
    fog: 0xb4c6c8,
    fogNear: 60,
    fogFar: 330,
    sun: 0xfff1d8,
    ambient: 0x6a7a8a,
    roadColor: 0x9a7f5c,
    roadColor2: 0x7d6446,
    groundColor: 0x4f7a32,
    groundColor2: 0x3c5e27,
    rockColor: 0x7a7468,
    treeColor: 0x2f5a2a,
    treeColor2: 0x22451f,
    trunkColor: 0x5a3e28,
    treeDensity: 1.4,
    hilliness: 28,
    treeShape: 'pine',
    snowCaps: false,
  },
  {
    id: 'alpine',
    name: 'Alpine Snow',
    seed: 4242,
    road: { name: 'packed snow', grip: 0.55, rolling: 0.02, slipPeak: 0.2, falloff: 0.88, bumpiness: 0.02 },
    verge: { name: 'deep snow', grip: 0.4, rolling: 0.11, slipPeak: 0.24, falloff: 0.82, bumpiness: 0.05 },
    skyTop: 0x6d8fb8,
    skyHorizon: 0xe6ecf2,
    fog: 0xd8e0e8,
    fogNear: 40,
    fogFar: 260,
    sun: 0xffffff,
    ambient: 0x8a96a8,
    roadColor: 0xd6dbe2,
    roadColor2: 0xb4bcc8,
    groundColor: 0xf2f5f8,
    groundColor2: 0xdde4ec,
    rockColor: 0x6e6a70,
    treeColor: 0x2a4a3a,
    treeColor2: 0x1f3a2e,
    trunkColor: 0x4a3426,
    treeDensity: 1.0,
    hilliness: 40,
    treeShape: 'pine',
    snowCaps: true,
  },
  {
    id: 'desert',
    name: 'Desert Canyon',
    seed: 9001,
    road: { name: 'hardpack', grip: 0.9, rolling: 0.015, slipPeak: 0.16, falloff: 0.82, bumpiness: 0.02 },
    verge: { name: 'sand', grip: 0.55, rolling: 0.09, slipPeak: 0.22, falloff: 0.8, bumpiness: 0.04 },
    skyTop: 0x2f78c8,
    skyHorizon: 0xf0d8b0,
    fog: 0xe8cfa6,
    fogNear: 80,
    fogFar: 380,
    sun: 0xfff0d0,
    ambient: 0x8a7462,
    roadColor: 0xc89a64,
    roadColor2: 0xa87c4c,
    groundColor: 0xd8a868,
    groundColor2: 0xc08a50,
    rockColor: 0x9a5a3a,
    treeColor: 0x6a7a3a,
    treeColor2: 0x55652e,
    trunkColor: 0x6a5038,
    treeDensity: 0.35,
    hilliness: 34,
    treeShape: 'round',
    snowCaps: false,
  },
];
