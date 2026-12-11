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
    kinds: { dirtRoad: 0.12, twoTrack: 0.4, singleLane: 0.5, open: 4.4, wash: 1.6 },
    relief: { climb: 80, grade: 0.25 },
    jumps: { whoops: 0.9, kickers: 3, bigJumps: 0.7, washboard: 1.2, rocks: 0.2, drops: 0.6 },
    smoke: [0x3a8dde, 0xe83a3a, 0xff8a1a],
    finishSmoke: 0xe4e6ea,
  },
  {
    id: 'moor',
    base: 'moor',
    season: 'summer',
    name: 'MOORLAND',
    twist: 3,
    hills: 3,
    kinds: { dirtRoad: 0.1, twoTrack: 0.85, singleLane: 1.15, open: 3.9, wash: 0.4 },
    relief: { climb: 100, grade: 0.27 },
    jumps: { whoops: 0.6, kickers: 2.5, bigJumps: 0.9, washboard: 1.4, rocks: 0.5, drops: 0.4 },
    smoke: [0xf2e23a, 0x8a3ae8, 0xff8a1a],
    finishSmoke: 0xe4e6ea,
    // Peat bogs in the hollows.
    mud: { amount: 4.5, color: 0x4a3a28, depth: 0.28, dark: 0.8 },
  },
  {
    id: 'alpine',
    base: 'alpine',
    season: 'summer',
    name: 'ALPINE',
    twist: 4,
    hills: 4,
    kinds: { dirtRoad: 0.1, twoTrack: 0.3, singleLane: 1.9, open: 3.6, wash: 0.5 },
    relief: { climb: 135, grade: 0.3 },
    jumps: { whoops: 0.4, kickers: 2, bigJumps: 0.9, washboard: 0.6, rocks: 1.4, drops: 0.8 },
    smoke: [0x3ae86a, 0xe83a9a, 0xff8a1a],
    finishSmoke: 0xe4e6ea,
    // A little meltwater mud, in the hollows only.
    mud: { amount: 1.6, color: 0x544636, depth: 0.2, dark: 0.82 },
  },
  {
    id: 'jungle',
    base: 'jungle',
    season: 'summer',
    name: 'JUNGLE',
    twist: 4,
    hills: 3,
    kinds: { dirtRoad: 0.12, twoTrack: 0.75, singleLane: 2, open: 2.7, wash: 0.6 },
    relief: { climb: 105, grade: 0.28 },
    jumps: { whoops: 0.6, kickers: 3, bigJumps: 0.9, washboard: 0.3, rocks: 0.4, drops: 0.4 },
    smoke: [0xf2f2f2, 0xe8d23a, 0xff8a1a],
    finishSmoke: 0x9a3ae8,
    // The muddiest: red-brown pools on and off the line.
    mud: { amount: 7, color: 0x48301f, depth: 0.32, dark: 0.74 },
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
