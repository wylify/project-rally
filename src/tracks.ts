// The stage list, stages generated from a seed, and championships.
//
// A stage is a TrackSpec: biome + season + seed + a few shape numbers
// (twistiness, elevation, climb, width) + what sits along it (village, farms,
// bridges, jumps, puddles, ditches, barriers). `specFromSeed` turns any number
// into a complete, repeatable spec, so every seed is a different stage.
//
// A championship is a list of stages with fixed conditions. The player's
// times add up; rival drivers get times from a reference pace computed from
// each stage's corners, grip and hills.

import { BIOMES, ORIGINAL, TRIAL_BIOMES, newerBiome } from './biomes';
import { TRIALS } from './channel';
import { EXPRESSWAY_TEST } from './cityRoute';
import { HARBOR_TEST, PEAK_TEST, QUARTER_TEST, TOKYO_TEST } from './cityTrials';
import { familySpec, stageFullness } from './districts';
import { buildSpec, decodeBuild } from './builder';
import type { Biome, PaceShape, Season } from './biomes';
import type { RoadKind } from './features';
import { HAIRPIN_LABEL, HILL_LEVELS, TWIST_LEVELS, decodeLevels, encodeLevels, hillLabel, twistLabel } from './levels';
import type { HairpinStyle, Level, Levels } from './levels';
import { clamp, mulberry32, stream } from './noise';
import { SEASONS, SEASON_LABEL } from './seasons';
import { ROAD_HALF } from './stage';
import type { SiteKind } from './siteTypes';
import type { Stage, TrackSpec } from './stage';
import type { TimeOfDay, Weather } from './weather';

export function biomeById(id: string): Biome {
  return BIOMES.find((b) => b.id === id) ?? TRIAL_BIOMES.find((b) => b.id === id) ?? BIOMES[0];
}

const base = (o: Partial<TrackSpec> & Pick<TrackSpec, 'id' | 'name' | 'biome' | 'season' | 'seed'>): TrackSpec => ({
  length: 3200,
  twist: 0.5,
  elevation: 0.5,
  climb: 0,
  width: [3.2, 3.8],
  town: -1,
  farms: 0.2,
  bridges: 0,
  jumps: 0,
  puddles: 0.6,
  ditch: 0.6,
  ...o,
});

/** One of the original three stages (now on rated roads like the rest). */
function classic(id: string): TrackSpec {
  const b = biomeById(id);
  return base({ id, name: b.name, biome: id, season: b.groundKind === 'snow' ? 'winter' : 'summer', seed: b.seed, length: 2505, width: [3.3, 4.1], farms: id === 'forest' ? 0.25 : 0, puddles: 0.5, ditch: 0.4 });
}

/** The fixed stages in the STAGES menu. */
export const TRACKS: TrackSpec[] = [
  classic('forest'),
  classic('alpine'),
  classic('desert'),
  base({ id: 'farm-spring', name: 'Meadow Lanes', biome: 'farmland', season: 'spring', seed: 31013, twist: 0.45, elevation: 0.3, width: [2.85, 3.6], town: 0.55, farms: 0.85, bridges: 1, jumps: 1, puddles: 1, ditch: 0.85, length: 3200 }),
  // 'coast-sea' replaces 'coast-summer', which had no sea: a new id starts new records.
  base({ id: 'coast-sea', name: 'Cliffside Tarmac', biome: 'coast', season: 'summer', seed: 52021, twist: 0.72, elevation: 0.75, climb: 45, width: [3.0, 3.8], town: 0.3, farms: 0.12, bridges: 1, puddles: 0.3, ditch: 0.3, barrier: 'armco', coast: { side: 1, cliffs: 0.75 }, tunnels: 1, arches: 2, hilltop: true, length: 3400 }),
  base({ id: 'forest-autumn', name: 'Autumn Woods', biome: 'forest', season: 'autumn', seed: 70711, twist: 0.58, elevation: 0.55, width: [2.8, 3.7], farms: 0.25, bridges: 2, jumps: 1, puddles: 1, ditch: 1, viaducts: 1, length: 3300 }),
  base({ id: 'lakes-summer', name: 'Thousand Crests', biome: 'lakes', season: 'summer', seed: 11235, twist: 0.25, elevation: 0.45, width: [3.5, 4.2], town: 0.7, farms: 0.3, bridges: 1, jumps: 5, ditch: 0.5, length: 3600 }),
  base({ id: 'lakes-winter', name: 'Frozen Lakes', biome: 'lakes', season: 'winter', seed: 27182, twist: 0.35, elevation: 0.4, width: [3.3, 4.0], town: 0.4, farms: 0.3, bridges: 1, jumps: 3, ditch: 0.4, length: 3500 }),
  base({ id: 'moor-autumn', name: 'Moorland Hillclimb', biome: 'moor', season: 'autumn', seed: 16180, twist: 0.55, elevation: 0.8, climb: 170, width: [2.7, 3.3], farms: 0.3, bridges: 1, jumps: 1, ditch: 0.7, barrier: 'wall', viaducts: 1, length: 3200 }),
  base({ id: 'alpine-summer', name: 'Alpine Pass', biome: 'alpine', season: 'summer', seed: 14142, twist: 0.82, elevation: 1, climb: 200, width: [3.0, 3.7], town: 0.15, farms: 0.1, puddles: 0.4, ditch: 0.4, barrier: 'armco', viaducts: 1, hilltop: true, length: 3000 }),
  base({ id: 'desert-spring', name: 'Canyon Bloom', biome: 'desert', season: 'spring', seed: 17320, twist: 0.3, elevation: 0.6, climb: -90, width: [3.4, 4.3], town: 0.6, farms: 0.05, bridges: 1, jumps: 3, ditch: 0.2, length: 3400 }),
  base({ id: 'farm-winter', name: 'Snowy Farmland', biome: 'farmland', season: 'winter', seed: 22360, twist: 0.5, elevation: 0.3, width: [3.1, 3.7], town: 0.5, farms: 0.9, bridges: 1, jumps: 1, ditch: 0.6, length: 3000 }),
  base({ id: 'beach-summer', name: 'Sandy Shores', biome: 'beach', season: 'summer', seed: 33550, twist: 0.38, elevation: 0.25, width: [3.2, 4.1], town: 0.6, farms: 0.05, jumps: 2, puddles: 0.3, ditch: 0.2, coast: { side: -1, cliffs: 0.1 }, fords: 1, surfaces: [[0, 'tarmac'], [0.27, 'sand'], [0.7, 'gravel']], length: 3300 }),
  base({ id: 'forest-ultra', name: 'Rollercoaster Ridge', biome: 'forest', season: 'summer', seed: 46368, twist: 0.4, elevation: 1.45, width: [3.1, 3.8], farms: 0.1, jumps: 2, puddles: 0.5, ditch: 0.4, fords: 2, surfaces: [[0, 'gravel'], [0.4, 'tarmac'], [0.66, 'gravel']], length: 3300 }),
  base({ id: 'alpine-ultra', name: 'Summit Stairs', biome: 'alpine', season: 'autumn', seed: 75025, twist: 0.78, elevation: 1.6, climb: 40, width: [3.0, 3.7], farms: 0, puddles: 0.4, ditch: 0.3, barrier: 'armco', switchbacks: 0.45, tunnels: 1, arches: 1, length: 3000 }),
  base({ id: 'tuscany-summer', name: 'Cypress Ridge', biome: 'tuscany', season: 'summer', seed: 40961, twist: 0.5, elevation: 0.6, climb: 60, width: [3.0, 3.7], town: 0.62, farms: 0.85, bridges: 1, jumps: 1, puddles: 0.2, ditch: 0.3, aqueducts: 1, hilltop: true, surfaces: [[0, 'gravel'], [0.55, 'tarmac'], [0.75, 'gravel']], length: 3600 }),
  base({ id: 'tuscany-autumn', name: 'Vineyard Valley', biome: 'tuscany', season: 'autumn', seed: 83621, twist: 0.62, elevation: 0.75, width: [2.8, 3.5], town: 0.35, farms: 0.8, viaducts: 1, puddles: 0.7, ditch: 0.5, aqueducts: 1, hilltop: true, length: 3300 }),
  base({ id: 'jungle-summer', name: 'Rainforest Rush', biome: 'jungle', season: 'summer', seed: 51479, twist: 0.66, elevation: 0.7, width: [2.7, 3.4], town: 0.5, farms: 0.1, bridges: 2, river: 0.7, jumps: 1, puddles: 1, ditch: 0.8, fords: 2, length: 3400 }),
  base({ id: 'karst-spring', name: 'Limestone Towers', biome: 'karst', season: 'spring', seed: 62207, twist: 0.45, elevation: 0.35, width: [3.0, 3.8], town: 0.45, farms: 0.5, bridges: 2, jumps: 2, puddles: 0.8, ditch: 0.6, fords: 1, hilltop: false, length: 3500 }),
  base({ id: 'islands-summer', name: 'Turquoise Coast', biome: 'islands', season: 'summer', seed: 70001, twist: 0.6, elevation: 0.55, climb: 30, width: [3.0, 3.8], town: 0.5, farms: 0.1, bridges: 1, jumps: 1, puddles: 0.3, ditch: 0.3, coast: { side: 1, cliffs: 0.35 }, hilltop: true, length: 3500 }),
  base({ id: 'shore-summit', name: 'Shore to Summit', biome: 'coast', season: 'summer', seed: 26591, twist: 0.6, elevation: 1.25, climb: 330, width: [3.0, 3.7], farms: 0.1, puddles: 0.2, ditch: 0.3, barrier: 'armco', coast: { side: -1, cliffs: 0.12, until: 0.2 }, switchbacks: 0.55, summit: true, surfaces: [[0, 'tarmac'], [0.2, 'gravel']], length: 4200 }),
  base({ id: 'summit-shore', name: 'Summit to Shore', biome: 'islands', season: 'spring', seed: 44207, twist: 0.6, elevation: 1.2, climb: -320, width: [3.0, 3.7], farms: 0.1, puddles: 0.3, ditch: 0.3, barrier: 'armco', coast: { side: 1, cliffs: 0.12, until: 0.2 }, switchbacks: 0.55, summit: true, reverse: true, surfaces: [[0, 'gravel'], [0.8, 'tarmac']], length: 4200 }),
  base({ id: 'forest-crossover', name: 'Crossover Woods', biome: 'forest', season: 'summer', seed: 60331, twist: 0.5, elevation: 0.6, width: [3.0, 3.7], farms: 0.2, bridges: 1, jumps: 1, puddles: 0.7, ditch: 0.8, crossings: 1, length: 3600 }),
  base({ id: 'ski-winter', name: 'Ski Station', biome: 'alpine', season: 'winter', seed: 31981, twist: 0.6, elevation: 0.9, climb: 110, width: [3.0, 3.7], town: 0.25, farms: 0.1, puddles: 0.3, ditch: 0.3, barrier: 'armco', ski: 1, hilltop: true, tunnels: 1, length: 3300 }),
  base({ id: 'asia-spring', name: 'Pagoda Hills', biome: 'asia', season: 'spring', seed: 81234, twist: 0.6, elevation: 0.95, climb: 80, width: [2.9, 3.6], town: 0.5, farms: 0.45, bridges: 2, jumps: 1, puddles: 0.8, ditch: 0.7, hilltop: true, length: 3500 }),
  base({ id: 'asia-autumn', name: 'Bamboo Valley', biome: 'asia', season: 'autumn', seed: 90817, twist: 0.7, elevation: 1.2, width: [2.8, 3.5], town: 0.35, farms: 0.3, bridges: 1, puddles: 0.9, ditch: 0.8, viaducts: 1, fords: 1, length: 3400 }),
  base({ id: 'harbour-autumn', name: 'Harbor Run', biome: 'coast', season: 'autumn', seed: 98765, twist: 0.55, elevation: 0.4, width: [3.1, 3.9], town: 0.45, farms: 0.25, bridges: 1, jumps: 1, puddles: 0.8, ditch: 0.5, coast: { side: -1, cliffs: 0.25 }, arches: 1, surfaces: [[0, 'tarmac'], [0.62, 'gravel']], length: 3200 }),
  base({ id: 'cloudforest-summer', name: 'Misty Ascent', biome: 'cloudforest', season: 'summer', seed: 12917, twist: 0.65, elevation: 1.3, climb: 150, width: [2.8, 3.5], town: 0.2, farms: 0.3, bridges: 1, puddles: 1, ditch: 0.8, fords: 1, switchbacks: 0.3, length: 3600 }),
  base({ id: 'skyridge-summer', name: 'Above the Clouds', biome: 'skyridge', season: 'summer', seed: 40503, twist: 0.72, elevation: 1.5, climb: 210, width: [3.0, 3.6], farms: 0, puddles: 0.3, ditch: 0.3, barrier: 'wall', switchbacks: 0.5, surfaces: [[0, 'tarmac'], [0.35, 'gravel']], length: 3800 }),
  base({ id: 'cloudline-spring', name: 'Through the Veil', biome: 'cloudline', season: 'spring', seed: 27449, twist: 0.55, elevation: 1.35, climb: -140, width: [2.9, 3.6], town: 0.25, farms: 0.35, bridges: 1, jumps: 1, puddles: 0.8, ditch: 0.6, surfaces: [[0.5, 'tarmac']], length: 3500 }),
  // Era 2 (0.28 industrial, 0.29 Japan): picked from seeds by scripts/era2-pick.ts, written by scripts/era2-fixed.ts.
  base({ id: 'ironworks-slag', name: 'Slag Sprint', biome: 'ironworks', season: 'autumn', seed: 1370, length: 2700, twist: 0.389, elevation: 0.114, climb: 0, width: [2.737, 3.34], town: -1, farms: 0.023, bridges: 2, jumps: 0, puddles: 0.626, ditch: 0.89, pace: 'core', sites: 0.7, works: ['steelworks'], time: 'golden', weather: 'cloudy' }),
  base({ id: 'ironworks-quarry', name: 'Deep Quarry', biome: 'ironworks', season: 'summer', seed: 1592, length: 4300, twist: 0.992, elevation: 0.344, climb: 0, width: [3.629, 3.831], town: -1, farms: 0.026, bridges: 0, jumps: 0, puddles: 0.89, ditch: 0.569, pace: 'pearls', sites: 0.74, works: ['quarry', 'cement'], time: 'noon', weather: 'clear' }),
  base({ id: 'ironworks-power', name: 'Powerhouse Night', biome: 'ironworks', season: 'winter', seed: 1333, length: 4700, twist: 0.45, elevation: 0.432, climb: 0, width: [3.094, 3.589], town: -1, farms: 0.026, bridges: 0, jumps: 1, puddles: 0.359, ditch: 0.41, pace: 'crescendo', sites: 0.72, works: ['railyard', 'power', 'mill'], time: 'night', weather: 'clear' }),
  base({ id: 'docks-drydock', name: 'Dry Dock Dash', biome: 'docks', season: 'spring', seed: 1185, length: 2700, twist: 0.629, elevation: 0.131, climb: 15, width: [3.411, 3.799], town: -1, farms: 0.01, bridges: 0, jumps: 1, puddles: 0.88, ditch: 0.703, coast: {side:1, cliffs:0.08}, pace: 'crescendo', sites: 0.66, works: ['drydock'], time: 'morning', weather: 'fog' }),
  base({ id: 'docks-containers', name: 'Container Alley', biome: 'docks', season: 'autumn', seed: 1074, length: 4300, twist: 0.862, elevation: 0.061, climb: 0, width: [2.999, 3.465], town: -1, farms: 0.008, bridges: 0, jumps: 0, puddles: 0.695, ditch: 0.488, coast: {side:-1, cliffs:0.08}, pace: 'core', sites: 0.68, works: ['terminal', 'brickquay'], time: 'night', weather: 'precip' }),
  base({ id: 'docks-ferry', name: 'The Last Ferry', biome: 'docks', season: 'summer', seed: 1444, length: 6400, twist: 0.554, elevation: 0.234, climb: 0, width: [3.571, 3.928], town: -1, farms: 0.013, bridges: 0, jumps: 2, puddles: 0.343, ditch: 0.466, coast: {side:-1, cliffs:0.08}, tunnels: 1, pace: 'outskirts', sites: 0.76, works: ['terminal', 'brickworks', 'drydock', 'ship'], time: 'sunset', weather: 'clear' }),
  base({ id: 'touge-momiji', name: 'Momiji Sprint', biome: 'touge', season: 'autumn', seed: 2007966, length: 2493, twist: 0.571, elevation: 1.254, climb: 0, width: [3.327, 3.493], town: -1, farms: 0.134, bridges: 0, jumps: 0, puddles: 0.783, ditch: 0.831, pace: 'compact' }),
  base({ id: 'touge-shrine', name: 'Shrine Gate Pass', biome: 'touge', season: 'spring', seed: 2000936, length: 3949, twist: 0.798, elevation: 1.097, climb: 0, width: [3.702, 3.994], town: -1, farms: 0.078, bridges: 0, jumps: 2, puddles: 0.873, ditch: 0.926, fords: 2, switchbacks: 0.307, ladder: true, pace: 'core' }),
  base({ id: 'touge-snow', name: 'Snow Country Touge', biome: 'touge', season: 'winter', seed: 2016735, length: 4268, twist: 0.84, elevation: 0.799, climb: 0, width: [2.744, 3.145], town: -1, farms: 0.131, bridges: 0, jumps: 1, puddles: 0.989, ditch: 0.313, switchbacks: 0.351, ladder: true, pace: 'pearls' }),
  base({ id: 'sakura-hanami', name: 'Hanami Dash', biome: 'sakura', season: 'spring', seed: 3036052, length: 2597, twist: 0.098, elevation: 0.659, climb: 0, width: [2.796, 3.383], town: -1, farms: 0.428, bridges: 0, jumps: 0, puddles: 0.955, ditch: 0.206, pace: 'compact' }),
  base({ id: 'sakura-lanes', name: 'Lantern Lanes', biome: 'sakura', season: 'autumn', seed: 3015628, length: 3745, twist: 0.887, elevation: 0.444, climb: 0, width: [3.439, 4.03], town: -1, farms: 0.541, bridges: 0, jumps: 0, puddles: 0.747, ditch: 0.046, viaducts: 1, hilltop: true, pace: 'core' }),
  base({ id: 'sakura-paddies', name: 'Paddy Terraces', biome: 'sakura', season: 'summer', seed: 3010152, length: 4106, twist: 0.045, elevation: 0.769, climb: 0, width: [3.331, 3.997], town: -1, farms: 0.446, bridges: 1, jumps: 1, puddles: 0.402, ditch: 0.678, viaducts: 1, hilltop: true, pace: 'crescendo' }),
  base({ id: 'sakura-oldtown', name: 'Yukemuri Old Town', biome: 'sakura', season: 'spring', seed: 167, length: 2802, twist: 0.138, elevation: 0.753, climb: 0, width: [2.781, 3.388], town: -1, farms: 0.242, bridges: 2, jumps: 1, puddles: 0.793, ditch: 0.476, pace: 'town' }),
  base({ id: 'sakura-yukiakari', name: 'Yukiakari Onsen', biome: 'sakura', season: 'winter', seed: 59, length: 2870, twist: 0.841, elevation: 0.593, climb: 75, width: [3.428, 3.911], town: -1, farms: 0.221, bridges: 0, jumps: 0, puddles: 0.502, ditch: 0.35, pace: 'onsen', time: 'night', weather: 'clear' }),
  base({ id: 'touge-kohaku', name: 'Kohaku Valley', biome: 'touge', season: 'autumn', seed: 3042, length: 3272, twist: 0.341, elevation: 0.813, climb: 68, width: [3.472, 3.845], town: -1, farms: 0.144, bridges: 0, jumps: 1, puddles: 0.681, ditch: 0.886, pace: 'onsen', time: 'sunset', weather: 'clear' }),
];

/** Stages being tried out: listed under TEST in development and dev-channel builds only, and
 *  known to nothing else (they are in no list anything rolls from, and keep no records). */
export const TRIAL_TRACKS: TrackSpec[] = [
  base({ id: 'trial-tokyo', name: 'Tokyo Test', biome: 'neonward', season: 'summer', seed: 5210, length: 5200, width: [2.3, 7.6], farms: 0, puddles: 0, ditch: 0, elevation: 0.2, route: TOKYO_TEST }),
  base({ id: 'trial-expressway', name: 'Expressway Test', biome: 'neonward', season: 'summer', seed: 3501, length: 5900, width: [4, 7.6], farms: 0, puddles: 0, ditch: 0, elevation: 0.2, route: EXPRESSWAY_TEST }),
  base({ id: 'trial-harbor', name: 'Harbor Streets Test', biome: 'harborheights', season: 'autumn', seed: 8522, length: 1390, width: [2.3, 6.2], farms: 0, puddles: 0, ditch: 0, elevation: 0.2, route: HARBOR_TEST }),
  base({ id: 'trial-quarter', name: 'Old Quarter Test', biome: 'neonward', season: 'autumn', seed: 4127, length: 1480, width: [2.3, 5.6], farms: 0, puddles: 0, ditch: 0, elevation: 0.2, route: QUARTER_TEST }),
  base({ id: 'trial-peak', name: 'Hong Kong Test', biome: 'harborheights', season: 'summer', seed: 6140, length: 3700, width: [2.3, 5.8], farms: 0, puddles: 0, ditch: 0, elevation: 0.8, route: PEAK_TEST }),
  base({ id: 'trial-ferry', name: 'Great Ferry Test', biome: 'docks', season: 'summer', seed: 3062, length: 2600, twist: 0.4, elevation: 0.3, width: [3.4, 3.9], town: -1, farms: 0, puddles: 0.3, ditch: 0.3, coast: { side: 1, cliffs: 0.08 }, sites: 0.6, works: ['ship'], pace: 'core' }),
];

/** Is this one of the stages being tried out (no records, no ghosts kept)? */
export function isTrial(spec: Pick<TrackSpec, 'id'>): boolean {
  return spec.id.startsWith('trial-');
}

/** What each fixed stage is built to: twistiness, elevation and hairpin width
 *  (unset: mixed). */
export const STAGE_LEVELS: Record<string, [Level, Level, HairpinStyle?]> = {
  forest: [4, 2],
  alpine: [4, 2],
  desert: [3, 2],
  'farm-spring': [3, 2],
  'coast-sea': [4, 3],
  'forest-autumn': [4, 3],
  'lakes-summer': [1, 2, 'open'],
  'lakes-winter': [2, 2, 'open'],
  'moor-autumn': [4, 4, 'regular'],
  'alpine-summer': [5, 4, 'tight'],
  'desert-spring': [1, 3, 'open'],
  'farm-winter': [2, 1],
  'beach-summer': [3, 1, 'open'],
  'forest-ultra': [2, 5],
  'alpine-ultra': [5, 5, 'tight'],
  'tuscany-summer': [3, 3],
  'tuscany-autumn': [4, 3],
  'jungle-summer': [5, 3, 'tight'],
  'karst-spring': [3, 2],
  'islands-summer': [4, 3],
  'shore-summit': [4, 5],
  'summit-shore': [5, 5],
  'forest-crossover': [3, 3],
  'ski-winter': [2, 4, 'open'],
  'asia-spring': [4, 4],
  'asia-autumn': [5, 4],
  'harbour-autumn': [3, 2],
  'cloudforest-summer': [4, 5],
  'skyridge-summer': [5, 5, 'tight'],
  'cloudline-spring': [4, 5],
  'ironworks-slag': [2, 1],
  'ironworks-quarry': [5, 2],
  'ironworks-power': [3, 2],
  'docks-drydock': [4, 1],
  'docks-containers': [5, 1],
  'docks-ferry': [3, 2],
  'touge-momiji': [3, 5],
  'touge-shrine': [4, 4],
  'touge-snow': [5, 3],
  'sakura-hanami': [1, 3],
  'sakura-lanes': [5, 2],
  'sakura-paddies': [1, 3],
  'sakura-oldtown': [1, 3],
  'sakura-yukiakari': [5, 3],
  'touge-kohaku': [2, 3],
  'trial-tokyo': [3, 1],
  'trial-expressway': [2, 1],
  'trial-harbor': [2, 1],
  'trial-ferry': [2, 2],
};

/** The levels a spec gets when none are chosen: from the table for a fixed
 *  stage, else read off what its seed rolled. */
export function defaultLevels(spec: TrackSpec): Levels {
  const fixed = STAGE_LEVELS[spec.id.split('~')[0]];
  if (fixed) return { twist: fixed[0], hills: fixed[1], hairpins: fixed[2] ?? 'mixed' };
  const e = spec.elevation;
  const hills: Level = e < 0.22 ? 1 : e < 0.52 ? 2 : e < 0.84 ? 3 : e <= 1.1 ? 4 : 5;
  return { twist: clamp(1 + Math.floor(spec.twist * 5), 1, 5) as Level, hills, hairpins: 'mixed' };
}

/**
 * The rated version of a stage: its road is built to twistiness and elevation
 * levels (any of them may be chosen; 0 or 'mixed' leaves the stage's own).
 * The levels are part of its id ("forest~42m"), so each road keeps its own records.
 */
export function withLevels(spec: TrackSpec, choice: { twist?: number; hills?: number; hairpins?: HairpinStyle } = {}): TrackSpec {
  if (spec.levels) return spec;
  // (A road laid by hand is what it is, whatever the menu asks for.)
  if (spec.route) choice = {};
  const own = defaultLevels(spec);
  const levels: Levels = {
    twist: (choice.twist || own.twist) as Level,
    hills: (choice.hills || own.hills) as Level,
    hairpins: choice.hairpins && choice.hairpins !== 'mixed' ? choice.hairpins : own.hairpins,
  };
  // Era-2 stages the land makes twisty, rated so (their districts and ladders keep their own turns):
  // a ladder of hairpins is never FLOWING, and a compact stage, built up nearly all the way, is never FAST.
  if (!choice.twist && spec.ladder && levels.twist === 2) levels.twist = 3;
  if (!choice.twist && spec.pace === 'compact' && levels.twist === 1) levels.twist = 2;
  const hill = HILL_LEVELS[levels.hills];
  // The net climb can't be more than the elevation level allows for.
  const most = Math.round((hill.target * 0.65 * spec.length) / 1000);
  const out: TrackSpec = { ...spec, id: `${spec.id}~${encodeLevels(levels)}`, levels, twist: TWIST_LEVELS[levels.twist].twist, elevation: hill.elevation, climb: clamp(spec.climb, -most, most) };
  // Ladders of hairpins belong on steep, twisty stages.
  if (!spec.summit && (levels.hills < (spec.ladder ? 3 : 4) || levels.twist < (spec.ladder ? 2 : 3))) delete out.switchbacks;
  if (levels.hills === 1) delete out.ski;
  return out;
}

/** Things in view of a seeded stage (rolled on their own: they leave the road as it was). */
function vistas(seed: number, b: Biome, season: Season, elevation: number): Partial<TrackSpec> {
  const r = mulberry32(seed ^ 0x165667b1);
  const out: Partial<TrackSpec> = {};
  if (r() < (b.aqueduct ?? 0)) out.aqueducts = 1;
  if (r() < (b.hilltop ?? 0)) out.hilltop = true;
  const snowy = b.groundKind === 'snow' || (season === 'winter' && !b.tropical && b.groundKind !== 'sand');
  if (snowy && elevation > 0.45 && r() < 0.4) out.ski = 1;
  return out;
}

/** Set pieces of a seeded stage, rolled apart so other seeds are unaffected. */
function setPieces(seed: number, b: Biome, elevation: number, coastal: boolean): Partial<TrackSpec> {
  const r = mulberry32(seed ^ 0x7f4a7c15);
  const out: Partial<TrackSpec> = {};
  if (r() < 0.14 && b.id !== 'desert') out.fords = r() < 0.3 ? 2 : 1;
  if (r() < 0.12 && (elevation > 0.5 || coastal)) out.tunnels = 1;
  if (r() < 0.14 && b.arches) out.arches = 1 + Math.floor(r() * 2);
  if (r() < (b.mixed ?? 0.16)) {
    const kinds: RoadKind[] = b.roadKind === 'tarmac' ? ['tarmac', 'gravel'] : coastal ? ['tarmac', 'sand'] : ['gravel', 'tarmac'];
    const a = 0.25 + r() * 0.2;
    out.surfaces = [[0, kinds[0]], [a, kinds[1]], [a + 0.25 + r() * 0.15, kinds[0]]];
  }
  if (r() < 0.6 && elevation > 1.15 && !coastal) out.switchbacks = 0.3 + r() * 0.3;
  // Rolled on their own, so stages without one stay as they were.
  if (mulberry32(seed ^ 0x2545f491)() < 0.3) out.viaducts = 1;
  return out;
}

/** A complete stage from any seed. `force` picks the landscape and season
 *  instead of the seed (the stage builder); every roll is still made, so the
 *  rest of the stage stays as close to the seed's own as the land allows.
 *  `era`: the landscapes the seed may roll (0: the original ones, as seeds
 *  always have; newer ones take over a share of seeds, see `newerBiome`). */
export function specFromSeed(seed: number, force: { biome?: string; season?: Season; pace?: PaceShape } = {}, era = 0): TrackSpec {
  seed = seed >>> 0;
  const r = mulberry32(seed ^ 0x5bd1e995);
  // Beaches and ultra hills are rolled separately, so that most seeds keep
  // building the stage they did before these existed.
  const extra = mulberry32(seed ^ 0x9e3779b9);
  const beachRoll = extra() < 0.1;
  const forced = force.biome ? BIOMES.find((x) => x.id === force.biome) : newerBiome(seed, era);
  const beach = forced ? forced.id === 'beach' : beachRoll;
  const ultraRoll = extra();
  const ultra = ultraRoll < 0.13 ? 1.15 + extra() * 0.45 : 0;
  const side: 1 | -1 = extra() < 0.5 ? 1 : -1;
  const cliffShare = extra();
  // Every original landscape but the beach (rolled above) equally likely.
  const LAND = ORIGINAL.filter((x) => x.id !== 'beach');
  // (A beach seed never rolls a landscape: the same rolls follow either way.)
  const rolled = beachRoll ? biomeById('beach') : LAND[Math.floor(r() * LAND.length)];
  const b = forced ?? rolled;
  const rolledSeason: Season = SEASONS[Math.floor(r() * SEASONS.length)];
  const season: Season = force.season ?? rolledSeason;
  const twist = r();
  const hills = Math.pow(r(), 0.8);
  let climb = r() < 0.4 ? Math.round((r() < 0.6 ? 1 : -1) * (50 + r() * 160) * hills) : 0;
  if (climb && b.climbs) climb = Math.round(climb * b.climbs);
  let elevation = !b.shore && ultra ? ultra : beach ? hills * 0.5 : hills;
  // Some lands are never flat.
  if (b.hills) elevation = ultra ? Math.min(ultra, b.hills.ultraMax) : b.hills.min + hills * b.hills.span;
  // Coast roads climb onto the cliffs, never below the sea; beaches stay low.
  if (b.shore) climb = beach ? 0 : Math.round(Math.max(0, climb) * 0.35);
  const coast: TrackSpec['coast'] = b.shore ? { side, cliffs: beach ? cliffShare * 0.25 : b.shore.cliffs < 0.5 ? 0.2 + cliffShare * 0.3 : 0.55 + cliffShare * 0.4 } : undefined;
  const w = 2.95 + r() * 0.9;
  const width: [number, number] = [Math.max(2.65, w - r() * 0.45), Math.min(4.3, w + r() * 0.4)];
  const town = r() < 0.5 ? 0.15 + r() * 0.7 : -1;
  const farms = (b.farms ?? 0.2) * (0.4 + r() * 0.8);
  const bridges = Math.floor(r() * 2.6);
  const jumps = (b.jumps?.min ?? 0) + Math.floor(r() * (b.jumps?.span ?? 2.5));
  const spec: TrackSpec = {
    id: `seed:${seed}`,
    name: `${b.name} #${seed}`,
    biome: b.id,
    season,
    seed,
    length: Math.round(2400 + r() * 1800),
    twist,
    elevation,
    climb,
    width,
    town,
    farms,
    bridges,
    jumps,
    puddles: 0.3 + r() * 0.7,
    ditch: r(),
    coast,
    ...setPieces(seed, b, elevation, !!coast),
    ...vistas(seed, b, season, elevation),
  };
  // Now and then a coast road leaves the sea and climbs all the way to a
  // summit, or comes down from one to the shore.
  const climbRoll = mulberry32(seed ^ 0x61c88647);
  if (coast && !beach && !b.family && climbRoll() < 0.18) {
    spec.coast = { ...coast, cliffs: 0.12, until: 0.15 + climbRoll() * 0.1 };
    spec.elevation = 1.15 + climbRoll() * 0.2;
    const down = climbRoll() < 0.5;
    spec.climb = (down ? -1 : 1) * (260 + Math.round(climbRoll() * 120));
    if (down) spec.reverse = true;
    spec.switchbacks = 0.5 + climbRoll() * 0.15;
    spec.summit = true;
    spec.length = Math.max(spec.length, 3800);
    delete spec.surfaces;
  }
  // A loop that brings the road back over itself on a bridge.
  if (!spec.coast?.until && spec.length > 2700 && mulberry32(seed ^ 0x3c6ef372)() < 0.25) spec.crossings = 1;
  // Era-2 landscapes: a pace shape, its length, and their own season odds.
  if (b.family) {
    const f = familySpec(seed, b, force.season, force.pace);
    spec.pace = f.pace;
    spec.length = f.length;
    // Its districts are its towns: no separate village street.
    spec.town = -1;
    // Japan's roads are sealed all the way: no gravel sections (rolled above, then dropped).
    if (b.family === 'japan') delete spec.surfaces;
    // Works and docks: paved by what lies beside the road (industrySurfaces.ts), and most of
    // the way through hand-made sites (sites.ts), which leave no room for loops and ladders.
    if (b.family === 'industrial') {
      delete spec.surfaces;
      delete spec.crossings;
      spec.sites = Math.round((0.5 + stream(seed, 0x517e6)() * 0.4) * 1000) / 1000;
      if (spec.coast) {
        // No stream comes down into a harbor above its sea.
        delete spec.fords;
        delete spec.viaducts;
        spec.bridges = 0;
      }
    }
    if (f.season) spec.season = f.season;
    // (No ski run down through an onsen valley's town, and the road does not cross over itself in it.)
    if (f.pace === 'onsen') {
      delete spec.ski;
      delete spec.crossings;
    }
    // A harbour: quays and low ground at the water, no cliffs.
    if (spec.coast) spec.coast = { ...spec.coast, cliffs: Math.min(spec.coast.cliffs, 0.08) };
    // Touge: a ladder of hairpins up to the pass top, where there is one.
    // (An onsen valley has its own hairpins, in the town.)
    const top = f.pace === 'onsen' ? undefined : stageFullness(b, seed, f.pace, 80, 80 + f.length)?.districts.find((d) => d.kind === 'passtop' && d.to - d.from >= 300);
    // (It climbs up to the pass top, and the layout wants room after it.)
    // Without one, a touge still climbs a ladder somewhere in its middle.
    const at = top ? Math.min(top.from - 80 - 250, f.length - 1050) : b.id === 'touge' && f.pace !== 'onsen' && f.length >= 2600 ? Math.round(f.length * (0.25 + stream(seed, 0x7a11e5)() * 0.2)) : -1;
    if (at >= 150) {
      spec.switchbacks = at / f.length;
      spec.ladder = true;
    } else delete spec.switchbacks;
  }
  return spec;
}

/** How full the road is, in a few words (era-2 stages). */
const PACE_LABEL: Record<NonNullable<TrackSpec['pace']>, string> = { compact: 'PACKED', core: 'CITY CORE', pearls: 'STRING OF TOWNS', crescendo: 'BUILDS UP', outskirts: 'OUTSKIRTS', town: 'OLD TOWN', onsen: 'ONSEN VALLEY' };

/** The works a ready-made stage runs through. */
const WORKS_LABEL: Record<SiteKind, string> = { steelworks: 'STEELWORKS', brickworks: 'BRICKWORKS', scrapyard: 'SCRAPYARD', warehouse: 'WAREHOUSES', quarry: 'QUARRY', power: 'POWER STATION', foundry: 'FOUNDRY', cement: 'CEMENT WORKS', mill: 'COTTON MILL', sawmill: 'SAWMILL', modern: 'FACTORY', ruin: 'RUINS', railyard: 'RAIL YARD', terminal: 'CONTAINER TERMINAL', brickquay: 'BRICK QUAY', drydock: 'DRY DOCK', ship: 'FERRY', fishhall: 'FISH HALLS', silos: 'GRAIN SILOS', boatyard: 'BOATYARD' };

/** One line describing a spec, e.g. "SPRING · 3.2 KM · T4 TWISTY · E3 HILLY · NARROW". */
export function describeSpec(s: TrackSpec): string {
  const parts = [SEASON_LABEL[s.season], `${(s.length / 1000).toFixed(1)} KM`];
  const l = s.levels ?? defaultLevels(s);
  parts.push(twistLabel(l.twist), hillLabel(l.hills));
  if (l.hairpins !== 'mixed') parts.push(`${HAIRPIN_LABEL[l.hairpins].split(' ')[0]} HAIRPINS`);
  if (s.coast?.until !== undefined) parts.push(s.reverse ? 'SUMMIT TO SHORE' : 'SHORE TO SUMMIT');
  else if (s.coast) parts.push(s.biome === 'docks' ? 'HARBOR' : s.coast.cliffs < 0.4 ? 'BEACH' : 'COASTAL');
  if (s.switchbacks !== undefined) parts.push(s.ladder ? 'TOUGE LADDER' : 'SWITCHBACKS');
  // (Where hand-made works take most of the road, they are what it is like.)
  if (s.works) parts.push(...s.works.map((k) => WORKS_LABEL[k]));
  else if (s.sites) parts.push('THROUGH WORKS');
  else if (s.pace) parts.push(PACE_LABEL[s.pace]);
  if (s.crossings) parts.push('CROSSOVER');
  if (s.surfaces) parts.push('MIXED SURFACE');
  if (s.fords) parts.push('FORDS');
  if (s.tunnels) parts.push('TUNNEL');
  if (s.aqueducts) parts.push('AQUEDUCT');
  if (s.ski) parts.push('SKI RUN');
  if (s.climb > 40) parts.push('UPHILL');
  else if (s.climb < -40) parts.push('DOWNHILL');
  const avg = (s.width[0] + s.width[1]) / 2;
  if (avg < 3.15) parts.push('NARROW');
  else if (avg > ROAD_HALF + 0.15) parts.push('WIDE');
  if (s.jumps >= 3) parts.push('JUMPS');
  if (s.town >= 0) parts.push('VILLAGE');
  return parts.join(' · ');
}

// ------------------------------------------------------------------ championship

export interface ChampStage {
  spec: string; // TrackSpec id
  time: TimeOfDay;
  weather: Weather;
  title: string; // e.g. "ROUND 1 · SPRING"
}

export interface Championship {
  id: string;
  name: string;
  blurb: string;
  stages: ChampStage[];
}

export const CHAMPIONSHIPS: Championship[] = [
  {
    id: 'four-seasons',
    name: 'Four Seasons Rally',
    blurb: 'five stages through the year · lowest total time wins',
    stages: [
      { spec: 'farm-spring', time: 'morning', weather: 'cloudy', title: 'SPRING' },
      { spec: 'coast-sea', time: 'golden', weather: 'clear', title: 'SUMMER' },
      { spec: 'forest-autumn', time: 'noon', weather: 'fog', title: 'AUTUMN' },
      { spec: 'lakes-winter', time: 'night', weather: 'clear', title: 'WINTER' },
      { spec: 'moor-autumn', time: 'golden', weather: 'clear', title: 'FINALE' },
    ],
  },
  {
    id: 'med-cup',
    name: 'Mediterranean Cup',
    blurb: 'four rounds from the vineyards to the summit · lowest total time wins',
    stages: [
      { spec: 'tuscany-summer', time: 'morning', weather: 'clear', title: 'HILLS' },
      { spec: 'islands-summer', time: 'noon', weather: 'clear', title: 'ISLANDS' },
      { spec: 'tuscany-autumn', time: 'golden', weather: 'cloudy', title: 'VINEYARDS' },
      { spec: 'shore-summit', time: 'sunset', weather: 'clear', title: 'SUMMIT' },
    ],
  },
  {
    id: 'jade-cup',
    name: 'Jade Mountain Cup',
    blurb: 'four rounds through bamboo, pagodas and limestone towers · lowest total time wins',
    stages: [
      { spec: 'asia-spring', time: 'morning', weather: 'fog', title: 'PAGODAS' },
      { spec: 'karst-spring', time: 'noon', weather: 'cloudy', title: 'TOWERS' },
      { spec: 'jungle-summer', time: 'golden', weather: 'clear', title: 'RAINFOREST' },
      { spec: 'asia-autumn', time: 'sunset', weather: 'clear', title: 'BAMBOO' },
    ],
  },
  {
    id: 'coast-trophy',
    name: 'Coast Trophy',
    blurb: 'three rounds by the sea · lowest total time wins',
    stages: [
      { spec: 'beach-summer', time: 'noon', weather: 'clear', title: 'BEACH' },
      { spec: 'harbour-autumn', time: 'morning', weather: 'cloudy', title: 'HARBOR' },
      { spec: 'coast-sea', time: 'sunset', weather: 'clear', title: 'CLIFFS' },
    ],
  },
  {
    id: 'iron-harbor-cup',
    name: 'Iron & Harbor Cup',
    blurb: 'six rounds through steelworks, quarries and docks to the last ferry · lowest total time wins',
    stages: [
      { spec: 'ironworks-slag', time: 'golden', weather: 'cloudy', title: 'STEELWORKS' },
      { spec: 'ironworks-power', time: 'night', weather: 'clear', title: 'POWER STATION' },
      { spec: 'ironworks-quarry', time: 'noon', weather: 'clear', title: 'QUARRY' },
      { spec: 'docks-drydock', time: 'morning', weather: 'fog', title: 'DRY DOCK' },
      { spec: 'docks-containers', time: 'night', weather: 'precip', title: 'CONTAINERS' },
      { spec: 'docks-ferry', time: 'sunset', weather: 'clear', title: 'THE FERRY' },
    ],
  },
  {
    id: 'sakura-cup',
    name: 'Sakura Cup',
    blurb: 'five rounds through shrines, paddies and mountain passes in every season · lowest total time wins',
    stages: [
      { spec: 'sakura-hanami', time: 'morning', weather: 'clear', title: 'HANAMI' },
      { spec: 'touge-shrine', time: 'noon', weather: 'cloudy', title: 'SHRINE GATE' },
      { spec: 'sakura-paddies', time: 'golden', weather: 'clear', title: 'PADDIES' },
      { spec: 'touge-momiji', time: 'sunset', weather: 'clear', title: 'MOMIJI' },
      { spec: 'touge-snow', time: 'night', weather: 'clear', title: 'SNOW COUNTRY' },
    ],
  },
];

/** A stage by id; a "~34t" ending asks for its rated road with those levels. */
export function specById(id: string): TrackSpec {
  const [base, code] = id.split('~');
  const [seed, build] = base.slice(5).split('+');
  const spec = base.startsWith('seed:') ? (build ? buildSpec(Number(seed), decodeBuild(build)) : specFromSeed(Number(seed))) : (TRACKS.find((t) => t.id === base) ?? (TRIALS ? TRIAL_TRACKS.find((t) => t.id === base) : undefined) ?? TRACKS[0]);
  return code ? withLevels(spec, decodeLevels(code)) : spec;
}

/** Fictional rivals: pace relative to the reference driver. */
export const RIVALS: { name: string; pace: number }[] = [
  { name: 'A. LINDQVIST', pace: 1.07 },
  { name: 'P. MOREAU', pace: 1.1 },
  { name: 'J. KOWALCZYK', pace: 1.13 },
  { name: 'T. HAKALA', pace: 1.16 },
  { name: 'R. BIANCARDI', pace: 1.2 },
  { name: 'S. MACAULAY', pace: 1.25 },
  { name: 'H. BERGMANN', pace: 1.31 },
];

/** A rival's time on a stage: reference pace with a little stage-to-stage form. */
export function rivalTime(ref: number, rival: number, champ: string, stage: number): number {
  const r = mulberry32((rival + 1) * 7919 + stage * 104729 + champ.length * 31);
  const form = 1 + (r() - 0.5) * 0.05;
  return ref * RIVALS[rival].pace * form;
}

/** Time a quick, clean driver would set: a speed profile from corner radii,
 *  grip and slopes (accelerating out of corners, braking into them). */
export function referenceTime(st: Stage): number {
  const n = st.length;
  const g = 9.81;
  const muAt = (i: number) => st.roadSurfaceAt(i).grip;
  const vmax = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const k = st.curvature(i, 5);
    const lat = muAt(i) * g * 1.15;
    vmax[i] = Math.min(47, k > 1e-4 ? Math.sqrt(lat / k) : 47);
    // Narrow bits and jumps are taken a little slower.
    if (st.hw[i] < 3) vmax[i] *= 0.95;
    // (A stone street's pinch: 3 m between walls.)
    if (st.hw[i] < 2 && st.pavedAt?.(i)) vmax[i] = Math.min(vmax[i], 30);
  }
  for (const j of st.jumpAt) for (let i = j - 20; i < j + 10; i++) if (i >= 0 && i < n) vmax[i] = Math.min(vmax[i], 31);
  for (const f of st.fords) for (let i = f.i - 12; i < f.i + 12; i++) if (i >= 0 && i < n) vmax[i] = Math.min(vmax[i], 22);
  const a = st.startIndex;
  const b = st.finishIndex;
  const v = new Float64Array(n);
  v[a] = 0.5;
  for (let i = a; i < b; i++) {
    const slope = st.ys[i + 1] - st.ys[i];
    const acc = Math.max(0.5, 4.6 * (1 - v[i] / 52)) * Math.min(1, muAt(i) / 0.7) - g * slope;
    v[i + 1] = Math.min(vmax[i + 1], Math.sqrt(Math.max(0.25, v[i] * v[i] + 2 * acc)));
  }
  for (let i = b - 1; i >= a; i--) {
    const slope = st.ys[i + 1] - st.ys[i];
    const brk = Math.max(1.5, muAt(i) * g * 0.85 + g * slope);
    v[i] = Math.min(v[i], Math.sqrt(v[i + 1] * v[i + 1] + 2 * brk));
  }
  let t = 0;
  for (let i = a; i < b; i++) t += 2 / (v[i] + v[i + 1]);
  return t;
}
