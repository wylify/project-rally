// Trail landscapes.
//
// Each one leans on a rally biome (biomes.ts) for its palette, sky, trees,
// weather and grip, and adds what makes a trail there: the mix of trail kinds,
// how often it jumps and bumps, and its smoke colours.
//
// Adding a trail landscape (the same rules as the rally's):
//  1. APPEND it to TRAIL_BIOMES (never insert, never reorder, never remove).
//  2. Give it `era` one above the newest (the first four are era 0).
//  3. Optional `weight`: its share of seeds against the other newer ones.
//  4. Add a menu scene for it, then run
//       deno run -A --unstable-sloppy-imports scripts/trail-era-check.ts
//       deno run -A --unstable-sloppy-imports scripts/trail-fingerprint.ts
//     and check the fingerprint of every older seed and stage is unchanged.
// A trail seed stores the era it was made with, so a newer landscape only
// ever takes seeds made after it, and only its own share of them.

import { pickByEra } from '../biomes';
import { mulberry32 } from '../noise';
import { TRAIL_SALT } from './types';
import type { TrailBiome } from './types';

export const TRAIL_BIOMES: TrailBiome[] = [
  {
    id: 'desert',
    base: 'desert',
    season: 'summer',
    name: 'DESERT',
    twist: 2,
    hills: 2,
    kinds: { dirtRoad: 2, twoTrack: 2, singleLane: 0.5, open: 2.5, wash: 1.5 },
    jumps: { whoops: 2, kickers: 3, bigJumps: 0.55, washboard: 1.2, rocks: 0.2, drops: 0.6 },
    smoke: [0x3a8dde, 0xe83a3a, 0xff8a1a],
  },
  {
    id: 'moor',
    base: 'moor',
    season: 'summer',
    name: 'MOORLAND',
    twist: 3,
    hills: 3,
    kinds: { dirtRoad: 2, twoTrack: 3, singleLane: 1, open: 1.2, wash: 0.6 },
    jumps: { whoops: 1.2, kickers: 2.5, bigJumps: 0.4, washboard: 1.4, rocks: 0.5, drops: 0.3 },
    smoke: [0xf2e23a, 0x8a3ae8, 0xff8a1a],
  },
  {
    id: 'alpine',
    base: 'alpine',
    season: 'summer',
    name: 'ALPINE',
    twist: 4,
    hills: 4,
    kinds: { dirtRoad: 2, twoTrack: 1.5, singleLane: 2.5, open: 0.6, wash: 1 },
    jumps: { whoops: 0.8, kickers: 2, bigJumps: 0.35, washboard: 0.6, rocks: 1.4, drops: 0.8 },
    smoke: [0x3ae86a, 0xe83a9a, 0xff8a1a],
  },
  {
    id: 'jungle',
    base: 'jungle',
    season: 'summer',
    name: 'JUNGLE',
    twist: 4,
    hills: 3,
    kinds: { dirtRoad: 2.5, twoTrack: 2.5, singleLane: 2, open: 0.4, wash: 0.8 },
    jumps: { whoops: 1.5, kickers: 3, bigJumps: 0.4, washboard: 0.3, rocks: 0.4, drops: 0.4 },
    smoke: [0xf2f2f2, 0xe8d23a, 0xff8a1a],
  },
];

/** The newest era of trail landscapes: what new trail seeds are made with. */
export const TRAIL_ERA = Math.max(0, ...TRAIL_BIOMES.map((b) => b.era ?? 0));

/** The original trail landscapes, in their order. */
export const TRAIL_ORIGINAL = TRAIL_BIOMES.filter((b) => !b.era);

/** The originals count as this many in the draw against newer ones. Never change it. */
const TRAIL_ORIGINAL_WEIGHT = 4;

export function trailBiomeById(id: string): TrailBiome {
  return TRAIL_BIOMES.find((b) => b.id === id) ?? TRAIL_BIOMES[0];
}

/** The landscape of trail seed `seed` made in era `era`. */
export function trailBiomeForSeed(seed: number, era: number): TrailBiome {
  const newer = pickByEra(TRAIL_BIOMES, seed >>> 0, era, TRAIL_ORIGINAL_WEIGHT, TRAIL_SALT);
  if (newer) return newer;
  const r = mulberry32((seed ^ TRAIL_SALT ^ 0x9e3779b9) >>> 0)();
  return TRAIL_ORIGINAL[Math.floor(r * TRAIL_ORIGINAL.length)];
}
