// Seasons dress a biome before time of day and weather do: colours of the
// ground, leaves, crops and road, how wet the ground is, whether snow covers
// everything (and gets pushed into banks beside the road), and the grip.
// The biome data in biomes.ts is the summer look (alpine: winter).

import type { Biome, Season, Surface } from './biomes';

export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const SEASON_LABEL: Record<Season, string> = { spring: 'SPRING', summer: 'SUMMER', autumn: 'AUTUMN', winter: 'WINTER' };
/** Temperature offset from the biome's base (°C). */
export const SEASON_TEMP: Record<Season, number> = { spring: -4, summer: 4, autumn: -3, winter: -13 };

/** The season the biome data describes. */
export function nativeSeason(b: Biome): Season {
  if (b.blossom) return 'spring';
  return b.groundKind === 'snow' ? 'winter' : 'summer';
}

function mix(a: number, b: number, t: number): number {
  const ch = (h: number, s: number) => (h >> s) & 255;
  const m = (s: number) => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * t) << s;
  return m(16) | m(8) | m(0);
}

const SNOW_ROAD: Surface = { name: 'packed snow', grip: 0.56, rolling: 0.02, slipPeak: 0.2, falloff: 0.88, bumpiness: 0.02 };
const DEEP_SNOW: Surface = { name: 'deep snow', grip: 0.4, rolling: 0.11, slipPeak: 0.24, falloff: 0.82, bumpiness: 0.05 };
const GRAVEL: Surface = { name: 'gravel', grip: 0.8, rolling: 0.019, slipPeak: 0.18, falloff: 0.84, bumpiness: 0.026 };
const MEADOW: Surface = { name: 'grass', grip: 0.6, rolling: 0.065, slipPeak: 0.2, falloff: 0.78, bumpiness: 0.06 };

const grip = (s: Surface, k: number, name?: string): Surface => ({ ...s, grip: s.grip * k, name: name ?? s.name });

/** A copy of `b` for the season. */
export function applySeason(b: Biome, s: Season): Biome {
  const o: Biome = { ...b, species: { ...b.species }, water: b.water ? { ...b.water } : null, season: s, bareTrees: false, leaves: 0, snowbanks: 0, damp: 0 };
  if (b.groundKind === 'snow') return alpine(o, s);
  if (b.groundKind === 'sand') return desert(o, s);
  if (b.tropical) return tropical(o, s);
  switch (s) {
    case 'spring':
      o.groundColor = mix(b.groundColor, 0x5c9a36, 0.4);
      o.groundColor2 = mix(b.groundColor2, 0x4a8030, 0.35);
      o.groundColor3 = mix(b.groundColor3, 0x7aa83e, 0.45);
      o.grassColor = mix(b.grassColor, 0x6aaa3a, 0.45);
      o.leafColor = 0x74a83c;
      o.leafColor2 = 0x5a8e30;
      o.birchLeaf = 0x9ac44a;
      o.flowers = true;
      o.grass = b.grass * 1.1;
      o.fieldColor = 0x6aa23a; // young crops
      o.fieldColor2 = 0x7a5a3a; // fresh soil between the rows
      o.damp = 0.55;
      o.road = grip(b.road, 0.95, b.road.name === 'tarmac' ? 'tarmac' : 'soft gravel');
      o.verge = grip(b.verge, 0.9, 'soft grass');
      o.roadColor = mix(b.roadColor, 0x6e5a44, 0.18);
      o.fogFar = b.fogFar * 0.92;
      o.cloudiness = Math.min(1, b.cloudiness + 0.12);
      break;
    case 'summer':
      o.groundColor = mix(b.groundColor, 0x8a9a48, 0.12);
      o.groundColor3 = mix(b.groundColor3, 0xb0a050, 0.3);
      o.grassColor = mix(b.grassColor, 0xa0a050, 0.18);
      o.fieldColor = 0xd0ae4c; // ripe wheat
      o.fieldColor2 = 0xb8963c;
      o.road = grip(b.road, b.roadKind === 'tarmac' ? 1 : 1.02);
      o.leaves = 0.15; // dust
      break;
    case 'autumn':
      o.groundColor = mix(b.groundColor, 0x726a34, 0.6);
      o.groundColor2 = mix(b.groundColor2, 0x5a4e2c, 0.6);
      o.groundColor3 = mix(b.groundColor3, 0xa87a36, 0.65);
      o.grassColor = mix(b.grassColor, 0xa48e48, 0.6);
      o.leafColor = 0xd0681e;
      o.leafColor2 = 0xa83c1a;
      o.birchLeaf = 0xe0b82a;
      o.treeColor = mix(b.treeColor, 0x2a3e24, 0.3);
      o.flowers = false;
      o.fieldColor = 0x6a4a30; // ploughed
      o.fieldColor2 = 0xa08a52; // stubble
      o.damp = 0.65;
      o.leaves = 0.8;
      o.road = grip(b.road, 0.92, b.roadKind === 'tarmac' ? 'leafy tarmac' : 'muddy gravel');
      o.verge = grip(b.verge, 0.82, 'mud');
      o.verge = { ...o.verge, rolling: b.verge.rolling * 1.35 };
      o.roadColor = mix(b.roadColor, 0x6a5038, 0.22);
      o.roadColor2 = mix(b.roadColor2, 0x5a4230, 0.22);
      o.fogFar = b.fogFar * 0.8;
      o.cloudiness = Math.min(1, b.cloudiness + 0.22);
      o.sun = mix(b.sun, 0xffd8a8, 0.35);
      o.fog = mix(b.fog, 0xc4bcae, 0.4);
      break;
    case 'winter': {
      const snowy = 0xdee4ec;
      o.groundKind = 'snow';
      o.groundColor = mix(b.groundColor, snowy, 0.85);
      o.groundColor2 = mix(b.groundColor2, 0xccd4de, 0.82);
      o.groundColor3 = mix(b.groundColor3, 0xe4e8ee, 0.8);
      o.grassColor = 0x9a8a62; // dry stalks poking out
      o.grass = b.grass * 0.35;
      o.bareTrees = true; // the leaf colours are unused: see bareCard
      o.snowCaps = true;
      o.flowers = false;
      o.fieldColor = 0xe2e8ee;
      o.fieldColor2 = 0xb8b4a4;
      o.skyHorizon = mix(b.skyHorizon, 0xe0e6ee, 0.5);
      o.fog = mix(b.fog, 0xd4dce6, 0.55);
      o.fogFar = b.fogFar * 0.85;
      o.groundAmb = 0x9aa4b4;
      o.sun = mix(b.sun, 0xe6e4dc, 0.5);
      o.cloudiness = Math.min(1, b.cloudiness + 0.15);
      o.snowLine = -10000; // everything is white (finite: it feeds a smoothstep)
      o.rockColor = mix(b.rockColor, 0x8a8890, 0.3);
      if (o.water) o.water.ice = true, (o.water.color = 0x9ab4c8);
      if (b.roadKind === 'tarmac') {
        // Cleared tarmac with snow at the edges: cold and icy in places.
        o.road = grip(b.road, 0.82, 'cold tarmac');
        o.roadColor = mix(b.roadColor, 0x8a8e96, 0.25);
        o.roadColor2 = mix(b.roadColor2, 0x7a7e86, 0.25);
        o.snowbanks = 0.4;
      } else {
        o.roadKind = 'snow';
        o.road = { ...SNOW_ROAD };
        o.roadColor = mix(b.roadColor, 0xc6ccd6, 0.8);
        o.roadColor2 = mix(b.roadColor2, 0xa8b0be, 0.8);
        o.snowbanks = 1;
      }
      o.verge = { ...DEEP_SNOW };
      o.species = { ...b.species };
      break;
    }
  }
  if (b.family) family(o, b, s);
  return o;
}

/** Era-2 landscapes: blossom in spring, red maples in autumn, and their own
 *  road names kept (the plain season code above only knows 'tarmac'). */
function family(o: Biome, b: Biome, s: Season): void {
  // A city's ground is paved: no season greens or browns it (snow still lies on it).
  if (b.family === 'megacity' && s !== 'winter') {
    for (const k of ['groundColor', 'groundColor2', 'groundColor3', 'roadColor', 'roadColor2'] as const) o[k] = b[k];
    o.verge = b.verge;
    o.flowers = false;
    o.leaves = s === 'autumn' ? 0.15 : 0;
    o.damp = 0;
  }
  // (Its streets are cleared: no banks along them, the paving would show through.)
  if (b.family === 'megacity') o.snowbanks = 0;
  if (s === 'spring' && b.roadKind === 'tarmac') o.road = grip(b.road, 0.95);
  if (b.blossom && s === 'spring') {
    o.leafColor = b.blossom.color;
    o.leafColor2 = b.blossom.color2;
    o.leaves = 0.35; // petals on the road
  }
  if (b.blossom && s === 'autumn') {
    o.leafColor = 0xc8321e;
    o.leafColor2 = 0xa82418;
  }
  if (b.blossom && s === 'winter') lightSnow(o, b);
}

/** Winter in the blossom lands (WP7): a light dusting, not the white world of
 *  the alpine winter. `groundKind` stays 'snow' (roofs, shrines, sugi tips and
 *  the Fuji snow line key on it), but the ground is brown and grey with white
 *  patches (the third ground colour is the patch colour), the sakura and maples
 *  are bare, and the verge and the gravel are only frosty. */
function lightSnow(o: Biome, b: Biome): void {
  o.groundColor = mix(b.groundColor, 0x84694a, 0.88);
  o.groundColor2 = mix(b.groundColor2, 0x6e5e48, 0.85);
  o.groundColor3 = 0xe6eaee;
  o.grassColor = 0x8c7c58;
  o.grass = b.grass * 0.7;
  // Hedges, clipped bushes and potted plants: evergreens, dark and dull.
  o.leafColor = 0x3e4c3a;
  o.leafColor2 = 0x4c5442;
  o.treeColor = mix(b.treeColor, 0x36463c, 0.75);
  o.treeColor2 = mix(b.treeColor2, 0x2c3a34, 0.75);
  o.fieldColor = 0x8a7c5e; // stubble in the paddies
  o.fieldColor2 = 0x6c604a;
  o.snowLine = b.id === 'touge' ? 85 : 400; // a white cap on the high ground of the pass only
  o.groundAmb = 0x9a948a;
  o.rockColor = mix(b.rockColor, 0x7c7a80, 0.4);
  o.fog = mix(b.fog, 0xd6d6d2, 0.45);
  o.fogFar = b.fogFar * 0.9;
  o.leaves = 0;
  if (o.water) o.water.ice = false, (o.water.color = 0x6a8290);
  o.verge = grip(b.verge, 0.82, b.verge.name === 'grass' ? 'frosty grass' : b.verge.name);
  if (b.roadKind === 'tarmac') {
    o.road = grip(b.road, 0.88, 'cold tarmac');
    o.snowbanks = 0.2;
  } else {
    // Gravel with a skin of frost; no packed snow.
    o.roadKind = b.roadKind;
    o.road = grip(b.road, 0.86, 'frosty gravel');
    o.roadColor = mix(b.roadColor, 0x9a9aa0, 0.2);
    o.roadColor2 = mix(b.roadColor2, 0x80808a, 0.2);
    o.snowbanks = 0.2;
  }
}

/** An onsen valley in winter lies under deep snow, unlike the rest of the blossom lands: the look only (its
 *  roads and verges drive as `lightSnow` left them, and the town's street is cleared: nipponStreet.ts). */
export function snowedIn(b: Biome): Biome {
  if (b.groundKind !== 'snow') return b;
  return {
    ...b,
    groundColor: 0xd8e0ea,
    groundColor2: 0xc6d0dc,
    groundColor3: 0xeaeff5,
    fieldColor: 0xe2e8ee,
    fieldColor2: 0xccd2d8,
    grassColor: 0x9a8a62, // dry stalks poking out
    grass: b.grass * 0.35,
    groundAmb: 0x9aa4b4,
    snowLine: -10000,
    snowCaps: true,
  };
}

function alpine(o: Biome, s: Season): Biome {
  const b = { ...o };
  if (s === 'winter') {
    o.snowbanks = 1;
    // (Its fields lie under snow like all the rest.)
    o.fieldColor = 0xe2e8ee;
    o.fieldColor2 = 0xccd2d8;
    return o;
  }
  // Snow melts off the valleys: gravel roads through meadows, white peaks.
  o.groundKind = 'grass';
  o.roadKind = 'gravel';
  o.road = { ...GRAVEL };
  o.verge = { ...MEADOW };
  o.roadColor = 0x948068;
  o.roadColor2 = 0x7a6650;
  o.snowCaps = false;
  o.groundAmb = 0x4c4c3a;
  o.fieldColor = 0x8aa84c;
  o.fieldColor2 = 0x6e8e3c;
  if (o.water) o.water.ice = false, (o.water.color = 0x3a6a7a);
  o.fog = 0xc0ccd6;
  o.skyHorizon = 0xd4dee8;
  switch (s) {
    case 'spring':
      o.groundColor = 0x6a8a48;
      o.groundColor2 = 0x5a7a3e;
      o.groundColor3 = 0xb8c4c8; // snow patches
      o.grassColor = 0x7a9a48;
      o.snowLine = 25;
      o.flowers = true;
      o.damp = 0.85;
      o.road = grip(o.road, 0.88, 'slushy gravel');
      o.verge = grip(o.verge, 0.85, 'meltwater mud');
      break;
    case 'summer':
      o.groundColor = 0x5a8a38;
      o.groundColor2 = 0x4a7430;
      o.groundColor3 = 0x8aa444;
      o.grassColor = 0x6a9a3a;
      o.snowLine = 95;
      o.flowers = true;
      o.flowerColors = [0xf2f0f4, 0xf2d040, 0x6a6ae0];
      break;
    case 'autumn':
      o.groundColor = 0x7a7a42;
      o.groundColor2 = 0x62603a;
      o.groundColor3 = 0xa08840;
      o.grassColor = 0x9a8a48;
      o.treeColor = mix(b.treeColor, 0x8a7a2a, 0.25); // larches turning
      o.leafColor = 0xc87a22;
      o.leafColor2 = 0xa04a1c;
      o.birchLeaf = 0xd8b02a;
      o.snowLine = 55;
      o.damp = 0.5;
      o.leaves = 0.4;
      o.road = grip(o.road, 0.94, 'damp gravel');
      o.cloudiness = Math.min(1, b.cloudiness + 0.1);
      break;
  }
  return o;
}

function desert(o: Biome, s: Season): Biome {
  const b = { ...o };
  switch (s) {
    case 'spring':
      // A short bloom after the rains.
      o.flowers = true;
      o.flowerColors = [0xf2c21a, 0xe86a1a, 0xc060c0];
      o.grassColor = mix(b.grassColor, 0x7a9a48, 0.45);
      o.groundColor3 = mix(b.groundColor3, 0x9a9a5a, 0.35);
      o.grass = b.grass * 1.5;
      o.damp = 0.2;
      break;
    case 'summer':
      o.leaves = 0.3; // dust
      break;
    case 'autumn':
      o.grassColor = mix(b.grassColor, 0xb09a5a, 0.3);
      break;
    case 'winter':
      o.groundColor = mix(b.groundColor, 0xa89078, 0.3);
      o.skyHorizon = mix(b.skyHorizon, 0xd8dce0, 0.5);
      o.fog = mix(b.fog, 0xd0ccc4, 0.5);
      o.sun = mix(b.sun, 0xf0ece4, 0.5);
      o.cloudiness = Math.min(1, b.cloudiness + 0.3);
      o.damp = 0.35;
      o.snowLine = 120; // dusting on the far mesas
      break;
  }
  return o;
}

/** Warm all year: winter brings grey skies and rain, not snow. */
function tropical(o: Biome, s: Season): Biome {
  const b = { ...o };
  switch (s) {
    case 'spring':
      o.flowers = true;
      o.grass = b.grass * 1.2;
      o.damp = 0.25;
      break;
    case 'summer':
      o.leaves = 0.25; // blown sand
      break;
    case 'autumn':
      o.groundColor3 = mix(b.groundColor3, 0xa89050, 0.4);
      o.cloudiness = Math.min(1, b.cloudiness + 0.2);
      o.damp = 0.35;
      break;
    case 'winter':
      o.skyHorizon = mix(b.skyHorizon, 0xcfd6da, 0.6);
      o.fog = mix(b.fog, 0xc4ccd0, 0.6);
      o.sun = mix(b.sun, 0xeeeae4, 0.5);
      o.cloudiness = Math.min(1, b.cloudiness + 0.4);
      o.flowers = false;
      o.damp = 0.5;
      break;
  }
  return o;
}
