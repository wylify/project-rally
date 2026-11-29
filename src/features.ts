// Shared definitions for the set pieces of a road: surface changes, fords,
// tunnels, rock arches, switchbacks and landmarks. stage.ts places them,
// featureMesh.ts and landmarkMesh.ts draw them.

import { BIOMES } from './biomes';
import type { Biome, Surface } from './biomes';

/** Surfaces a road can change to along the way. */
export type RoadKind = 'tarmac' | 'gravel' | 'sand';

/** A change of surface: from this fraction of the stage on, the road is `kind`. */
export type SurfaceChange = [number, RoadKind];

export const ROAD_LOOK: Record<RoadKind, { color: number; color2: number; texture: 'tarmac' | 'gravel' | 'hardpack' }> = {
  tarmac: { color: 0x5a5a5e, color2: 0x48484c, texture: 'tarmac' },
  gravel: { color: 0x9a7f5c, color2: 0x7d6446, texture: 'gravel' },
  sand: { color: 0xd6ba86, color2: 0xc2a470, texture: 'hardpack' },
};

const NOMINAL: Record<RoadKind, Surface> = {
  tarmac: { name: 'tarmac', grip: 1.02, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0.008 },
  gravel: { name: 'gravel', grip: 0.82, rolling: 0.019, slipPeak: 0.18, falloff: 0.84, bumpiness: 0.025 },
  sand: { name: 'sand road', grip: 0.72, rolling: 0.036, slipPeak: 0.2, falloff: 0.86, bumpiness: 0.03 },
};

/** The driving surface of `kind`, as wet or slippery as the dressed biome's own road. */
export function roadSurface(kind: RoadKind, dressed: Biome): Surface {
  const base = BIOMES.find((b) => b.id === dressed.id);
  const k = base ? Math.min(1.05, dressed.road.grip / base.road.grip) : 1;
  return { ...NOMINAL[kind], grip: NOMINAL[kind].grip * k };
}

/** Water to drive through: named like a puddle, so it sounds and splashes like one. */
export const FORD_WATER: Surface = { name: 'puddle', grip: 0.68, rolling: 0.11, slipPeak: 0.19, falloff: 0.85, bumpiness: 0.02 };
export const SURF_WATER: Surface = { name: 'puddle', grip: 0.55, rolling: 0.17, slipPeak: 0.21, falloff: 0.85, bumpiness: 0.025 };

export interface Ford {
  /** Road sample in the middle of the water. */
  i: number;
  cx: number;
  cz: number;
  dx: number;
  dz: number;
  /** Water level and stream bed height. */
  level: number;
  floor: number;
}

/** Half the length of road a ford's stream bed can cover. */
export const FORD_HALF = 14;
/** How far either side of the road its stream runs. */
export const FORD_REACH = 48;

export interface Span {
  a: number;
  b: number;
}

/** Tunnel walls stand this far outside the road's edge. */
export const TUNNEL_WALL = 1.6;
/** Ground over a tunnel, above the road, and the highest point of the vault. */
export const TUNNEL_TOP = 9.5;
export const TUNNEL_VAULT = 5.6;
/** Ground beside a tunnel stays at road level out to here (beyond the edge). */
export const TUNNEL_CUT = 4.2;

/** A stretch of switchbacks climbing one slope. */
export interface Switchbacks {
  a: number;
  b: number;
  /** Sample ranges of the separate legs (split in the middle of the hairpins). */
  legs: Span[];
  /** Centre of the slope, and the unit vector pointing uphill. */
  x: number;
  z: number;
  ux: number;
  uz: number;
  /** Height gained from the first hairpin to the last. */
  rise: number;
  /** Distance uphill that the slope covers. */
  depth: number;
}

export interface Landmark {
  kind: 'windmill' | 'ruin' | 'pier' | 'harbour';
  x: number;
  z: number;
  /** Yaw of the landmark's +z (a pier points out to sea). */
  rot: number;
  seed: number;
}

/**
 * Road height to blend toward between two switchback legs: each keeps its own
 * level shelf and the bank between them slopes evenly from one to the other,
 * instead of stepping where the nearest leg changes.
 */
export function legHeight(road: { xs: ArrayLike<number>; zs: ArrayLike<number>; ys: ArrayLike<number>; halfAt(i: number): number }, legs: Span[], x: number, z: number, fallback: number): number {
  let d1 = Infinity;
  let d2 = Infinity;
  let i1 = -1;
  let i2 = -1;
  for (const leg of legs) {
    let best = Infinity;
    let at = -1;
    for (let k = leg.a; k <= leg.b; k++) {
      const d = (road.xs[k] - x) ** 2 + (road.zs[k] - z) ** 2;
      if (d < best) {
        best = d;
        at = k;
      }
    }
    if (best < d1) {
      d2 = d1;
      i2 = i1;
      d1 = best;
      i1 = at;
    } else if (best < d2) {
      d2 = best;
      i2 = at;
    }
  }
  if (i1 < 0 || i2 < 0 || d1 > 40 * 40) return fallback;
  const a = Math.max(0, Math.sqrt(d1) - road.halfAt(i1) - 2.2);
  const b = Math.max(0, Math.sqrt(d2) - road.halfAt(i2) - 2.2);
  return a + b < 0.01 ? (road.ys[i1] + road.ys[i2]) / 2 : (road.ys[i1] * b + road.ys[i2] * a) / (a + b);
}

/** What the set-piece meshes need of a road: a stage or the streamed endless one. */
export interface RoadLike {
  readonly biome: Biome;
  xs: number[];
  zs: number[];
  ys: number[];
  dxs: number[];
  dzs: number[];
  halfAt(i: number): number;
  /** Terrain height. */
  groundAt(x: number, z: number): number;
}
