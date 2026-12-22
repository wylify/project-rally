// What an industrial road is paved with, by what lies beside it: concrete in
// the works, cobbles on the old quays, gravel through the scrap and freight
// yards, tarmac past houses. A site brings its own (sites.ts). It changes on a
// straight, never in the middle of a corner.

import type { RoadKind, SurfaceChange } from './features';
import type { Biome, DistrictKind } from './biomes';
import { densityAt, districtAt } from './districts';
import type { Fullness } from './districts';
import type { SitePlan } from './sites';

const BESIDE: Partial<Record<DistrictKind, RoadKind>> = {
  steelworks: 'concrete',
  warehouses: 'concrete',
  containers: 'concrete',
  drydock: 'concrete',
  quay: 'cobbles',
  fishmarket: 'cobbles',
  railyard: 'gravel',
  scrapyard: 'gravel',
  tankfarm: 'tarmac',
  gasstation: 'tarmac',
  estate: 'tarmac',
};

interface PavedRoad {
  readonly length: number;
  fullness: Fullness | null;
  sites: SitePlan[];
  siteOf(i: number): SitePlan | null;
  curvature(i: number, r?: number): number;
}

/** A shorter stretch than this is not worth its two joints (m). */
const SHORTEST = 70;

/** The road's paving, as changes along it. `chosen`: the player's own mix from the stage builder, if any. */
export function placeSurfaces(r: PavedRoad, b: Biome, chosen: SurfaceChange[] | undefined, start: number, finish: number): { from: number; kind: RoadKind }[] {
  const n = r.length;
  const land: RoadKind = b.id === 'docks' ? 'concrete' : 'tarmac';
  const want = (i: number): RoadKind => {
    if (chosen?.length) {
      let k = chosen[0][1];
      for (const [at, kind] of chosen) if ((i - start) / (finish - start) >= at) k = kind;
      return k;
    }
    const f = r.fullness;
    const d = districtAt(f, i);
    return (d && densityAt(f, i) > 0.3 && BESIDE[d.kind]) || land;
  };
  const runs: { a: number; b: number; kind: RoadKind; site: boolean }[] = [];
  for (let i = 0; i < n; i++) {
    const s = r.siteOf(i);
    const kind = s ? s.surf[i - s.a] : want(i);
    const last = runs[runs.length - 1];
    if (last && last.kind === kind && last.site === !!s) last.b = i;
    else runs.push({ a: i, b: i, kind, site: !!s });
  }
  // Short stretches between go the way of what is before them (or after, at the start).
  for (let k = runs.length - 1; k >= 0; k--) {
    const q = runs[k];
    if (q.site || q.b - q.a >= SHORTEST) continue;
    const by = runs[k - 1] ?? runs[k + 1];
    if (by) q.kind = by.kind;
  }
  const out: { from: number; kind: RoadKind }[] = [];
  let free = 0;
  for (const q of runs) {
    const last = out[out.length - 1];
    if (last?.kind === q.kind) continue;
    let from = q.a;
    // On to the next straight, within the stretch.
    if (!q.site && from > 0) while (from < q.b - 20 && r.curvature(from) > 0.008) from++;
    from = Math.max(from, free);
    out.push({ from, kind: q.kind });
    free = from + 1;
  }
  return out;
}
