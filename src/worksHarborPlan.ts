// A harbor works from its brief (worksPlan.ts `planWorks`): some tries at
// worksHarbor.ts, the best of them, and where its water lies.

import { stream } from './noise';
import type { Layout, WorksBrief } from './worksPlan';
import { FRONTS, HARBOR_SPACES } from './worksHarborSpaces';
import { layHarbor } from './worksHarbor';
import type { HarborTools } from './worksHarbor';
import { HARBOR_KINDS, ONCE } from './worksHarborKinds';
import { GUESTS_HARBOR, LONG } from './worksParts';
import { OVER_WATER } from './worksHarborLiner';
import { Lay } from './worksLay';
import type { WorksKind } from './worksLay';
import { sampleWay } from './worksRoute';
import type { SiteKind } from './siteTypes';

/** From how near to how far off the way in the quay's edge may lie (m). */
export const harborDepth = (kind: SiteKind): [number, number] | null => FRONTS[kind]?.W ?? null;

/** Undefined: no works by the water. Null: none found. */
export function planHarbor(k: WorksKind, b: WorksBrief, known: ReadonlySet<string>, tools: HarborTools): Layout | null | undefined {
  const front = FRONTS[b.kind];
  if (!front) return undefined;
  // (Which of its great ones: from the seed alone, the same for every try.)
  const plan = front.greatOf ? { ...front, great: front.greatOf(stream(b.seed, 0x5f1), b.len) } : front;
  const r = stream(b.seed, 0x5ea);
  // (In another order each time.)
  const guests = (GUESTS_HARBOR[b.kind] ?? []).map((q) => ({ k: HARBOR_KINDS[q]!, plan: FRONTS[q]! }));
  if (r() < 0.5) guests.reverse();
  let best: Layout | null = null;
  let found = 0;
  for (let i = 0; i < 40 && found < (b.len < LONG ? 4 : 9); i++) {
    const L = new Lay(stream(Math.floor(r() * 2 ** 31), 0x3a4b), k);
    L.s = b.mirror ? -1 : 1;
    const shore = b.shore ?? L.n(plan.W[0], plan.W[1]);
    if (!layHarbor(L, k, plan, HARBOR_SPACES, b.len, shore, known, tools, guests)) continue;
    found++;
    const way = sampleWay(L.pts);
    const names = L.used.filter((u) => u !== 'gate' && u[0] !== '~');
    let score = (new Set(names).size / names.length) * 3 + Math.min(names.length, 6) * 0.4 + (L.jumps.length ? 0.6 : 0);
    score -= (Math.abs(way.xs.length - b.len) / b.len) * 5 + r() * 0.8;
    // (A long one goes out and round and back, not down the quay from end to end.)
    if (b.len >= LONG) score -= Math.max(0, (L.quay!.hd * 2) / way.xs.length - 0.5) * 9;
    // (Never the same thing twice running, if there is another.)
    if (names.some((n, i) => n === names[i + 1])) score -= 12;
    score -= names.filter((n) => known.has(n)).length * 0.5;
    if (!best || score > best.score) best = { L, way, levels: names.includes(plan.great) && !ONCE.has(b.kind) ? 'under' : 'up', score, harbor: { quay: L.quay!, side: -L.s as 1 | -1, wets: L.wets, docks: L.docks, leaps: (OVER_WATER.get(L) ?? []).map((i) => way.at[i]) } };
  }
  return best;
}
