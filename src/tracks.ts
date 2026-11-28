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

import { BIOMES } from './biomes';
import type { Biome, Season } from './biomes';
import { mulberry32 } from './noise';
import { SEASONS, SEASON_LABEL } from './seasons';
import { ROAD_HALF, legacySpec } from './stage';
import type { Stage, TrackSpec } from './stage';
import type { TimeOfDay, Weather } from './weather';

export function biomeById(id: string): Biome {
  return BIOMES.find((b) => b.id === id) ?? BIOMES[0];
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

/** The fixed stages in the STAGES menu. */
export const TRACKS: TrackSpec[] = [
  legacySpec(biomeById('forest')),
  legacySpec(biomeById('alpine')),
  legacySpec(biomeById('desert')),
  base({ id: 'farm-spring', name: 'Meadow Lanes', biome: 'farmland', season: 'spring', seed: 31013, twist: 0.45, elevation: 0.3, width: [2.85, 3.6], town: 0.55, farms: 0.85, bridges: 1, jumps: 1, puddles: 1, ditch: 0.85, length: 3200 }),
  base({ id: 'coast-summer', name: 'Cliffside Tarmac', biome: 'coast', season: 'summer', seed: 52021, twist: 0.72, elevation: 0.85, climb: 120, width: [3.0, 3.8], town: 0.3, farms: 0.12, bridges: 1, puddles: 0.3, ditch: 0.3, barrier: 'armco', length: 3400 }),
  base({ id: 'forest-autumn', name: 'Autumn Woods', biome: 'forest', season: 'autumn', seed: 70711, twist: 0.58, elevation: 0.55, width: [2.8, 3.7], farms: 0.25, bridges: 2, jumps: 1, puddles: 1, ditch: 1, length: 3300 }),
  base({ id: 'lakes-summer', name: 'Thousand Crests', biome: 'lakes', season: 'summer', seed: 11235, twist: 0.25, elevation: 0.45, width: [3.5, 4.2], town: 0.7, farms: 0.3, bridges: 1, jumps: 5, ditch: 0.5, length: 3600 }),
  base({ id: 'lakes-winter', name: 'Frozen Lakes', biome: 'lakes', season: 'winter', seed: 27182, twist: 0.35, elevation: 0.4, width: [3.3, 4.0], town: 0.4, farms: 0.3, bridges: 1, jumps: 3, ditch: 0.4, length: 3500 }),
  base({ id: 'moor-autumn', name: 'Moorland Hillclimb', biome: 'moor', season: 'autumn', seed: 16180, twist: 0.55, elevation: 0.8, climb: 170, width: [2.7, 3.3], farms: 0.3, bridges: 1, jumps: 1, ditch: 0.7, barrier: 'wall', length: 3200 }),
  base({ id: 'alpine-summer', name: 'Alpine Pass', biome: 'alpine', season: 'summer', seed: 14142, twist: 0.82, elevation: 1, climb: 200, width: [3.0, 3.7], town: 0.15, farms: 0.1, puddles: 0.4, ditch: 0.4, barrier: 'armco', length: 3000 }),
  base({ id: 'desert-spring', name: 'Canyon Bloom', biome: 'desert', season: 'spring', seed: 17320, twist: 0.3, elevation: 0.6, climb: -90, width: [3.4, 4.3], town: 0.6, farms: 0.05, bridges: 1, jumps: 3, ditch: 0.2, length: 3400 }),
  base({ id: 'farm-winter', name: 'Snowy Farmland', biome: 'farmland', season: 'winter', seed: 22360, twist: 0.5, elevation: 0.3, width: [3.1, 3.7], town: 0.5, farms: 0.9, bridges: 1, jumps: 1, ditch: 0.6, length: 3000 }),
];

const FARMS: Record<string, number> = { farmland: 0.85, forest: 0.3, lakes: 0.3, moor: 0.3, coast: 0.2, alpine: 0.15, desert: 0.05 };
const ADJ_TWIST = ['FLOWING', 'FAST', 'MIXED', 'TWISTY', 'VERY TWISTY'];
const ADJ_HILLS = ['FLAT', 'ROLLING', 'HILLY', 'MOUNTAIN'];

/** A complete stage from any seed. */
export function specFromSeed(seed: number): TrackSpec {
  seed = seed >>> 0;
  const r = mulberry32(seed ^ 0x5bd1e995);
  const b = BIOMES[Math.floor(r() * BIOMES.length)];
  const season: Season = SEASONS[Math.floor(r() * SEASONS.length)];
  const twist = r();
  const elevation = Math.pow(r(), 0.8);
  const climb = r() < 0.4 ? Math.round((r() < 0.6 ? 1 : -1) * (50 + r() * 160) * elevation) : 0;
  const w = 2.95 + r() * 0.9;
  const width: [number, number] = [Math.max(2.65, w - r() * 0.45), Math.min(4.3, w + r() * 0.4)];
  const town = r() < 0.5 ? 0.15 + r() * 0.7 : -1;
  const farms = (FARMS[b.id] ?? 0.2) * (0.4 + r() * 0.8);
  const bridges = Math.floor(r() * 2.6);
  const jumps = b.id === 'lakes' ? 2 + Math.floor(r() * 4) : Math.floor(r() * 2.5);
  return {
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
  };
}

/** One line describing a spec, e.g. "SPRING · 3.2 KM · TWISTY · HILLY · NARROW". */
export function describeSpec(s: TrackSpec): string {
  if (s.legacy) return `${SEASON_LABEL[s.season]} · CLASSIC`;
  const parts = [SEASON_LABEL[s.season], `${(s.length / 1000).toFixed(1)} KM`, ADJ_TWIST[Math.min(4, Math.floor(s.twist * 5))], ADJ_HILLS[Math.min(3, Math.floor(s.elevation * 4))]];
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
      { spec: 'coast-summer', time: 'golden', weather: 'clear', title: 'SUMMER' },
      { spec: 'forest-autumn', time: 'noon', weather: 'fog', title: 'AUTUMN' },
      { spec: 'lakes-winter', time: 'night', weather: 'clear', title: 'WINTER' },
      { spec: 'moor-autumn', time: 'golden', weather: 'clear', title: 'FINALE' },
    ],
  },
];

export function specById(id: string): TrackSpec {
  if (id.startsWith('seed:')) return specFromSeed(Number(id.slice(5)));
  return TRACKS.find((t) => t.id === id) ?? TRACKS[0];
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
  const mu = st.biome.road.grip;
  const vmax = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const k = st.curvature(i, 5);
    const lat = mu * g * 1.15;
    vmax[i] = Math.min(47, k > 1e-4 ? Math.sqrt(lat / k) : 47);
    // Narrow bits and jumps are taken a little slower.
    if (st.hw[i] < 3) vmax[i] *= 0.95;
  }
  for (const j of st.jumpAt) for (let i = j - 20; i < j + 10; i++) if (i >= 0 && i < n) vmax[i] = Math.min(vmax[i], 31);
  const a = st.startIndex;
  const b = st.finishIndex;
  const v = new Float64Array(n);
  v[a] = 0.5;
  for (let i = a; i < b; i++) {
    const slope = st.ys[i + 1] - st.ys[i];
    const acc = Math.max(0.5, 4.6 * (1 - v[i] / 52)) * Math.min(1, mu / 0.7) - g * slope;
    v[i + 1] = Math.min(vmax[i + 1], Math.sqrt(Math.max(0.25, v[i] * v[i] + 2 * acc)));
  }
  for (let i = b - 1; i >= a; i--) {
    const slope = st.ys[i + 1] - st.ys[i];
    const brk = Math.max(1.5, mu * g * 0.85 + g * slope);
    v[i] = Math.min(v[i], Math.sqrt(v[i + 1] * v[i + 1] + 2 * brk));
  }
  let t = 0;
  for (let i = a; i < b; i++) t += 2 / (v[i] + v[i + 1]);
  return t;
}
