// Trail stages: the fixed ones, and one from any seed.
//
// A trail stage is a TrailSpec (types.ts): landscape, seed, length and the
// era of trail landscapes it was made with. TrailTrack (track.ts) builds the
// route from it, the same every time. The six fixed stages are frozen once
// released (scripts/trail-fingerprint.ts), so their records stay valid:
// never change their seed, landscape or length, and never change anything
// that builds them differently without giving them new ids.

import { mulberry32 } from '../noise';
import { TRAIL_ERA, trailBiomeById, trailBiomeForSeed } from './biomes';
import { TRAIL_SEED_SALT } from './types';
import type { TrailSpec } from './types';

/** The ready-made trail stages. */
export const TRAIL_STAGES: TrailSpec[] = [
  { id: 'trail-dune-run', name: 'Dune Run', biome: 'desert', seed: 4101, lengthKm: 6, era: 0 },
  { id: 'trail-dry-wash', name: 'Dry Wash', biome: 'desert', seed: 4217, lengthKm: 9, era: 0 },
  { id: 'trail-heather-tracks', name: 'Heather Tracks', biome: 'moor', seed: 5303, lengthKm: 7, era: 0 },
  { id: 'trail-high-pasture', name: 'High Pasture', biome: 'alpine', seed: 6421, lengthKm: 7, era: 0 },
  { id: 'trail-rock-garden', name: 'Rock Garden', biome: 'alpine', seed: 6577, lengthKm: 5, era: 0 },
  { id: 'trail-mud-and-vines', name: 'Mud and Vines', biome: 'jungle', seed: 7703, lengthKm: 8, era: 0 },
];

/** A trail stage from any seed (the same seed and era always give the same stage). */
export function trailSpecFromSeed(seed: number, era = TRAIL_ERA, force: { biome?: string; lengthKm?: number } = {}): TrailSpec {
  seed = seed >>> 0;
  const tb = force.biome ? trailBiomeById(force.biome) : trailBiomeForSeed(seed, era);
  const r = mulberry32((seed ^ TRAIL_SEED_SALT ^ 0x1f83d9ab) >>> 0);
  const lengthKm = force.lengthKm ?? 5 + Math.floor(r() * 8);
  return { id: `trail-seed:${seed}${era ? `+E${era}` : ''}`, name: `${tb.name} TRAIL ${seed}`, biome: tb.id, seed, lengthKm, era };
}

/** An endless trail run (lengthKm 0: forever) in a chosen landscape. */
export function trailEndlessSpec(biome: string, seed: number, lengthKm: number): TrailSpec {
  const tb = trailBiomeById(biome);
  return { id: `trail-endless:${tb.id}:${lengthKm}`, name: `${tb.name} ENDLESS`, biome: tb.id, seed: seed >>> 0, lengthKm, era: TRAIL_ERA };
}

export function trailSpecById(id: string): TrailSpec | undefined {
  const fixed = TRAIL_STAGES.find((s) => s.id === id);
  if (fixed) return fixed;
  const m = /^trail-seed:(\d+)(?:\+E(\d+))?$/.exec(id);
  return m ? trailSpecFromSeed(Number(m[1]), Number(m[2] ?? 0)) : undefined;
}
