// Shared definitions for the set pieces of a road: surface changes, fords,
// tunnels, rock arches, switchbacks and landmarks. stage.ts places them,
// featureMesh.ts and landmarkMesh.ts draw them.

import { BIOMES } from './biomes';
import type { Biome, Surface } from './biomes';
import { clamp, fbm, mulberry32, smoothstep } from './noise';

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

/** How far a tunnel's hill runs on past each mouth, and spreads to either side at most. */
export const HILL_TAIL = 52;
export const HILL_REACH = 180;

/**
 * The hill a tunnel bores through. A tunnel only makes sense under ground that
 * stands high all round it, so its hill spreads wide to both sides and slopes
 * down past both mouths: the road runs into it along a rock cutting.
 */
export interface TunnelHill {
  a: number;
  b: number;
  /** Middle of the bore and the road's direction there. */
  cx: number;
  cz: number;
  dx: number;
  dz: number;
  /** From the middle to each mouth, m. */
  half: number;
  /** Road height at the middle and its grade along the bore. */
  y0: number;
  slope: number;
  /** Highest the hill stands over the road, and how far it spreads, to the [right, left]. */
  peak: [number, number];
  reach: [number, number];
  seed: number;
}

type RoadSamples = { xs: ArrayLike<number>; zs: ArrayLike<number>; ys: ArrayLike<number>; dxs: ArrayLike<number>; dzs: ArrayLike<number> };

/**
 * The hill over the tunnel at samples a..b of a road with `count` samples.
 * It shrinks on a side where another part of the road passes close by, so it
 * never buries the road.
 */
export function makeTunnelHill(road: RoadSamples, a: number, b: number, count: number, seed: number): TunnelHill {
  const m = (a + b) >> 1;
  const cx = road.xs[m];
  const cz = road.zs[m];
  // The bore runs from mouth to mouth (the road is all but straight there).
  let dx = road.xs[b] - road.xs[a];
  let dz = road.zs[b] - road.zs[a];
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;
  const half = len / 2;
  const rng = mulberry32(seed * 977 + m * 131 + 7);
  const reach: [number, number] = [HILL_REACH * (0.7 + rng() * 0.3), HILL_REACH * (0.7 + rng() * 0.3)];
  const tall = TUNNEL_TOP + 9 + rng() * 15;
  // One shoulder usually stands higher: a spur off higher ground.
  const lean = rng();
  const peak: [number, number] = [tall * (0.75 + lean * 0.35), tall * (1.1 - lean * 0.35)];
  const pad = HILL_TAIL + 40;
  for (let j = 0; j < count; j += 2) {
    if (j >= a - pad && j <= b + pad) continue;
    const ex = road.xs[j] - cx;
    const ez = road.zs[j] - cz;
    const u = ex * dx + ez * dz;
    if (Math.abs(u) > half + HILL_TAIL + 25) continue;
    const v = ex * dz - ez * dx;
    const s = v >= 0 ? 1 : 0;
    reach[s] = Math.min(reach[s], Math.max(45, Math.abs(v) - 32));
  }
  // A narrower hill is a lower one, so its slopes stay climbable to the eye.
  for (const s of [0, 1]) peak[s] = TUNNEL_TOP + (peak[s] - TUNNEL_TOP) * Math.min(1, reach[s] / 110);
  return { a, b, cx, cz, dx, dz, half, y0: road.ys[m], slope: (road.ys[b] - road.ys[a]) / Math.max(1, b - a), peak, reach, seed: seed + m };
}

/** Result of `hillAt`: the hill's ground, the road height it stands on, and its hold (0..1). */
export interface HillGround {
  rise: number;
  base: number;
  w: number;
  /** Metres beyond the nearer mouth (0 over the bore). */
  out: number;
}

/** The tunnel hill's ground at (x, z), or false where it leaves the land alone. */
export function hillAt(h: TunnelHill, x: number, z: number, g: HillGround): boolean {
  const ex = x - h.cx;
  const ez = z - h.cz;
  const u = ex * h.dx + ez * h.dz;
  const out = Math.max(0, Math.abs(u) - h.half - 2);
  if (out > HILL_TAIL) return false;
  const v = ex * h.dz - ez * h.dx;
  const s = v >= 0 ? 1 : 0;
  const av = Math.abs(v);
  const reach = h.reach[s];
  if (av > reach) return false;
  // Ends and flanks wander, so the hill is no ruled block.
  const tail = HILL_TAIL * (0.72 + 0.28 * (fbm(v / 34, 1.7, h.seed + 5, 2) * 0.5 + 0.5));
  const w = (1 - smoothstep(0, tail, out)) * (1 - smoothstep(reach * (0.45 + 0.15 * fbm(u / 40, 3.3, h.seed + 9, 2)), reach, av));
  if (w <= 0) return false;
  // Earth over the vault right beside the road, rising to the hill's shoulder.
  const shoulder = smoothstep(12, Math.max(30, Math.min(60, reach * 0.5)), av);
  g.rise = TUNNEL_TOP + (h.peak[s] - TUNNEL_TOP) * shoulder + fbm(x / 38, z / 38, h.seed, 3) * 4 * smoothstep(10, 40, av);
  g.base = h.y0 + h.slope * clamp(u, -h.half, h.half);
  g.w = w;
  g.out = out;
  return true;
}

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
