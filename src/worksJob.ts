// One works laid out for an endless road, away from the game's own thread
// (worksWorker.ts) or, where there is none, on it. Nothing here knows where on
// the map it will lie: the same job always gives the same works.

import { stream } from './noise';
import { planSite } from './sites';
import type { SiteOptions, SitePlan } from './sites';
import type { SiteKind } from './siteTypes';
import { reliefPlan } from './worksGround';
import type { ReliefPlan } from './worksGround';

export interface WorksJob {
  kind: SiteKind;
  o: SiteOptions;
}

export interface PlannedWorks {
  site: SitePlan;
  /** The hills it lies on, if it is a hilly one. */
  relief: ReliefPlan | null;
  /** The spaces it is made of (the next ones shall have others). */
  spaces: string[];
}

export function planJob(j: WorksJob): PlannedWorks | null {
  const site = planSite(j.kind, j.o);
  if (!site) return null;
  const spaces = (site.variant.split('spaces: ')[1] ?? '').replace(/\([^)]*\)/g, '').split(' ').filter((q) => q && q[0] !== '~');
  return { site, relief: site.hills ? reliefPlan(site.parts, site.claim, stream(site.seed, 0x4e11)) : null, spaces };
}

/** Has works planned while the game goes on. */
export class WorksPlanner {
  private worker: Worker | null = null;
  private readonly got = new Map<string, PlannedWorks | null>();
  private readonly asked = new Set<string>();

  constructor() {
    if (typeof Worker === 'undefined' || typeof document === 'undefined') return;
    try {
      this.worker = new Worker(new URL('./worksWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<{ key: string; plan: PlannedWorks | null }>) => {
        if (this.asked.delete(e.data.key)) this.got.set(e.data.key, e.data.plan);
      };
      // (Then they are planned here, a longer frame at a time.)
      this.worker.onerror = () => this.end();
    } catch {
      this.worker = null;
    }
  }

  /** Has it planned some time soon. */
  ask(j: WorksJob): void {
    const key = keyOf(j);
    if (!this.worker || this.asked.has(key) || this.got.has(key)) return;
    this.asked.add(key);
    this.worker.postMessage({ key, job: j });
  }

  /** The works, null if none can be made, undefined while it is still being planned. `now`: do not wait for it. */
  take(j: WorksJob, now: boolean): PlannedWorks | null | undefined {
    const key = keyOf(j);
    let p = this.got.get(key);
    if (p === undefined) {
      if (this.worker && !now) {
        this.ask(j);
        return undefined;
      }
      this.asked.delete(key);
      p = planJob(j);
    }
    // (Each is wanted once; so is any that was asked for and never fetched.)
    this.got.clear();
    return p;
  }

  /** Is `j` still being planned? */
  waiting(j: WorksJob): boolean {
    return this.asked.has(keyOf(j));
  }

  end(): void {
    this.worker?.terminate();
    this.worker = null;
    this.asked.clear();
  }
}

const keyOf = (j: WorksJob): string => `${j.kind} ${j.o.seed} ${j.o.len} ${j.o.mirror ? 1 : 0} ${j.o.hills ? 1 : 0} ${j.o.shore ?? ''} ${j.o.inland ? 1 : 0}`;
