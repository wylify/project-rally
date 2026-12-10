// What a trail is about (round 4 playtest): some are a terrain challenge,
// others are about speed, bumps and jumps.
//
//  - terrain: slower and technical. More relief and steeper grades, deeper
//    small-scale relief (rolls, gullies), rock gardens, drops, boulders and
//    islands, twistier, tighter gates nearer together, the trees closer in;
//    few whoops or jumps;
//  - speed: fast and flowing over open ground. Gentler relief, smoother
//    ground, fewer boulders, straighter, more whoops, kickers and big jumps,
//    wider gates farther apart;
//  - mixed: the landscape as it is.
//
// A TrailSpec may name its style; else it is rolled from the seed
// (trailStyleOf), so a seed always gives the same trail.

import { clamp, mulberry32 } from '../noise';
import type { JumpMix, TrailBiome, TrailSpec, TrailStyle } from './types';

export interface StyleLook {
  /** Multipliers on the landscape's relief (climb per km) and added to its grade. */
  climb: number;
  grade: number;
  /** Multiplier on the small rolls and bumps, and on the gullies. */
  micro: number;
  gully: number;
  /** Multiplier on boulders beside the line, and on the bushes over it. */
  boulders: number;
  bushes: number;
  /** Added to the twist level (corner tightness and count). */
  twist: number;
  /** Multipliers on each feature's rate per km. */
  jumps: JumpMix;
  /** Multiplier on how far apart whoops sections, and big jumps, must be. */
  apart: number;
  /** Multipliers on the gates' spacing and width. */
  gateGap: number;
  gateHalf: number;
  /** Multiplier on how far trees keep off the line over open ground. */
  treeRoom: number;
}

const ONE: JumpMix = { whoops: 1, kickers: 1, bigJumps: 1, washboard: 1, rocks: 1, drops: 1 };

export const STYLE_LOOK: Record<TrailStyle, StyleLook> = {
  terrain: {
    climb: 1.35,
    grade: 0.05,
    micro: 1.35,
    gully: 1.6,
    boulders: 2,
    bushes: 1.2,
    twist: 1,
    jumps: { whoops: 0.3, kickers: 0.5, bigJumps: 0.35, washboard: 0.8, rocks: 2.4, drops: 1.6 },
    apart: 1.5,
    gateGap: 0.85,
    gateHalf: 0.8,
    treeRoom: 0.75,
  },
  speed: {
    climb: 0.75,
    grade: -0.03,
    micro: 0.6,
    gully: 0.4,
    boulders: 0.35,
    bushes: 0.6,
    twist: -1,
    jumps: { whoops: 3.5, kickers: 1.8, bigJumps: 2.8, washboard: 1.2, rocks: 0.25, drops: 0.6 },
    apart: 0.55,
    gateGap: 1.15,
    gateHalf: 1.2,
    treeRoom: 1.25,
  },
  mixed: { climb: 1, grade: 0, micro: 1, gully: 1, boulders: 1, bushes: 1, twist: 0, jumps: ONE, apart: 1, gateGap: 1, gateHalf: 1, treeRoom: 1 },
};

/** Shown in the stage lists. */
export const STYLE_NAME: Record<TrailStyle, string> = { terrain: 'TERRAIN', speed: 'SPEED', mixed: 'MIXED' };

/** A trail's style: its own, or rolled from its seed (a third each, roughly). */
export function trailStyleOf(spec: Pick<TrailSpec, 'seed' | 'style'>): TrailStyle {
  if (spec.style) return spec.style;
  const r = mulberry32(((spec.seed >>> 0) ^ 0x3a9c51e7) >>> 0)();
  return r < 0.34 ? 'terrain' : r < 0.67 ? 'speed' : 'mixed';
}

/** The landscape as a trail of this style meets it. */
export function styledBiome(tb: TrailBiome, style: TrailStyle): TrailBiome {
  const s = STYLE_LOOK[style];
  if (style === 'mixed') return tb;
  const jumps = { ...tb.jumps };
  for (const k of Object.keys(jumps) as (keyof JumpMix)[]) jumps[k] *= s.jumps[k];
  return {
    ...tb,
    twist: clamp(tb.twist + s.twist, 1, 5),
    relief: { climb: tb.relief.climb * s.climb, grade: clamp(tb.relief.grade + s.grade, 0.15, 0.36) },
    jumps,
  };
}
