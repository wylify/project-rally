// Trail stages: the fixed ones, and one from any seed.
//
// A trail stage is a TrailSpec (types.ts): landscape, seed, length and the
// era of trail landscapes it was made with. TrailTrack (track.ts) builds the
// route from it, the same every time. The six fixed stages are frozen once
// released (scripts/trail-fingerprint.ts), so their records stay valid:
// never change their seed, landscape or length, and never change anything
// that builds them differently without giving them new ids. (Not frozen yet:
// round 4 gave each a style, which rebuilds them.) A seeded or endless trail
// takes the style its seed rolls (style.ts).

import { mulberry32 } from '../noise';
import { TRAIL_ERA, trailBiomeById, trailBiomeForSeed } from './biomes';
import { STYLE_NAME, trailStyleOf } from './style';
import { TRAIL_SEED_SALT } from './types';
import type { TrailSpec, TrailStyle } from './types';

/** The ready-made trail stages. */
export const TRAIL_STAGES: TrailSpec[] = [
  { id: 'trail-dune-run', name: 'Dune Run', biome: 'desert', seed: 4101, lengthKm: 6, era: 0, style: 'speed' },
  { id: 'trail-dry-wash', name: 'Dry Wash', biome: 'desert', seed: 4217, lengthKm: 9, era: 0, style: 'speed' },
  { id: 'trail-heather-tracks', name: 'Heather Tracks', biome: 'moor', seed: 5303, lengthKm: 7, era: 0, style: 'mixed' },
  { id: 'trail-high-pasture', name: 'High Pasture', biome: 'alpine', seed: 6421, lengthKm: 7, era: 0, style: 'terrain' },
  { id: 'trail-rock-garden', name: 'Rock Garden', biome: 'alpine', seed: 6577, lengthKm: 5, era: 0, style: 'terrain' },
  { id: 'trail-mud-and-vines', name: 'Mud and Vines', biome: 'jungle', seed: 7703, lengthKm: 8, era: 0, style: 'mixed' },
];

/** "SPEED", "TERRAIN" or "MIXED": what a trail is about, for the stage lists
 *  (its own style, or the one its seed rolls: style.ts). */
export function trailStyleName(spec: TrailSpec): string {
  return STYLE_NAME[trailStyleOf(spec)];
}

/** A trail stage from any seed (the same seed and era always give the same stage). */
export function trailSpecFromSeed(seed: number, era = TRAIL_ERA, force: { biome?: string; lengthKm?: number; style?: TrailStyle } = {}): TrailSpec {
  seed = seed >>> 0;
  const tb = force.biome ? trailBiomeById(force.biome) : trailBiomeForSeed(seed, era);
  const r = mulberry32((seed ^ TRAIL_SEED_SALT ^ 0x1f83d9ab) >>> 0);
  const lengthKm = force.lengthKm ?? 5 + Math.floor(r() * 8);
  const spec: TrailSpec = { id: `trail-seed:${seed}${era ? `+E${era}` : ''}`, name: `${tb.name} TRAIL ${seed}`, biome: tb.id, seed, lengthKm, era };
  // (A forced style is for tools: the id does not carry it.)
  if (force.style) spec.style = force.style;
  return spec;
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
