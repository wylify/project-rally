// The sea of cloud of the cloud lands (a biome's `cloud`): a layer lying over
// the land at one height, its top where the road's own heights put it, so a
// road climbs out of it into sunshine, dives back in and drops out of its
// grey underside into the valleys. The renderer fogs everything inside it and
// paints its top as a white sea seen from above (retro.ts); the road in it is
// damp (cloudSurface).
//
// A stage's layer is one height for the whole stage. An endless road is
// measured block by block from the road around it, so the layer drifts up and
// down with the land over kilometres.

import type { Biome, Surface } from './biomes';
import { clamp, smoothstep } from './noise';

export interface CloudLayer {
  /** Heights of the underside and the top of the cloud (m). */
  base: number;
  top: number;
}

/** The road's heights over [a, b), sorted (a few hundred of them). */
function sortedHeights(ys: ArrayLike<number>, a: number, b: number): number[] {
  const step = Math.max(1, Math.floor((b - a) / 400));
  const v: number[] = [];
  for (let i = a; i < b; i += step) v.push(ys[i]);
  return v.sort((p, q) => p - q);
}

/**
 * The layer over road samples [a, b) of a road with these heights. Its top
 * stands at a share of the road's heights (`at` 0: half the road above it),
 * so a road that hovers about that height keeps crossing it; its thickness
 * is a part of how far the road rises and falls, so the deepest dips still
 * come out of its underside.
 */
export function layerOver(cloud: NonNullable<Biome['cloud']>, ys: ArrayLike<number>, a: number, b: number): CloudLayer {
  const v = sortedHeights(ys, a, b);
  if (!v.length) return { base: -cloud.depth, top: 0 };
  const q = (f: number) => v[clamp(Math.floor(v.length * f), 0, v.length - 1)];
  const top = q(clamp(0.5 + cloud.at * 0.4, 0.1, 0.9));
  const depth = clamp((q(0.95) - q(0.05)) * 0.3, 25, cloud.depth);
  return { base: top - depth, top };
}

/** Road samples measured per block on an endless road, and how far around it. */
export const CLOUD_BLOCK = 600;
const CLOUD_REACH = 1800;

/** Endless roads: the layer at sample i, eased between the blocks either side. */
export class CloudTrack {
  private blocks = new Map<number, CloudLayer>();

  constructor(
    private cloud: NonNullable<Biome['cloud']>,
    private ys: ArrayLike<number> & { length: number },
  ) {}

  private block(k: number): CloudLayer | null {
    const have = this.blocks.get(k);
    if (have) return have;
    const a = Math.max(0, k * CLOUD_BLOCK - CLOUD_REACH);
    const b = (k + 1) * CLOUD_BLOCK + CLOUD_REACH;
    // Measured once the road around it is laid (blocks far behind the start use what there is).
    if (this.ys.length < b) return null;
    const l = layerOver(this.cloud, this.ys, a, b);
    this.blocks.set(k, l);
    return l;
  }

  at(i: number): CloudLayer | null {
    const f = i / CLOUD_BLOCK - 0.5;
    const k = Math.floor(f);
    const p = this.block(Math.max(0, k));
    const q = this.block(Math.max(0, k + 1)) ?? p;
    if (!p || !q) return p ?? q;
    const t = smoothstep(0, 1, f - k);
    return { base: p.base + (q.base - p.base) * t, top: p.top + (q.top - p.top) * t };
  }
}

/** How deep in the cloud height y is: 0 out of it, 1 well inside (soft at its edges). */
export function cloudDensity(l: CloudLayer, y: number): number {
  const soft = Math.min(12, (l.top - l.base) * 0.25);
  return smoothstep(l.base - soft, l.base + soft, y) * (1 - smoothstep(l.top - soft, l.top + soft, y));
}

/** The road surface in the cloud: damp, as wet as the cloud is thick. Names keep their last word (tires.ts). */
export function cloudSurface(s: Surface, dense: number): Surface {
  if (dense < 0.3 || s.name.startsWith('damp') || s.name.startsWith('wet') || s.name === 'puddle' || s.name === 'mud pool') return s;
  return { ...s, name: `damp ${s.name}`, grip: s.grip * (1 - 0.1 * dense) };
}

/** Over a stretch a landslide left loose: stones and grit, rougher and less grippy. */
export function looseOver<S extends { surface: Surface }>(s: S, loose: [number, number][], i: number): S {
  if (!loose.some(([a, b]) => i >= a && i < b) || s.surface.name.startsWith('loose')) return s;
  const last = s.surface.name.split(' ').pop() ?? 'gravel';
  const base = last === 'tarmac' || last === 'concrete' ? last : 'gravel';
  return { ...s, surface: { ...s.surface, name: `loose ${base}`, grip: s.surface.grip * 0.82, bumpiness: s.surface.bumpiness + 0.03, rolling: s.surface.rolling * 1.3 } };
}
