// The works of an endless road (endless.ts): which ones, where along it, and
// what they do to the land. Whole works only, each inside one sector and one
// landscape: which is why a sector shorter than a kilometre has none.
//
//   schedule   sector by sector, from the run's seed alone
//   lay        the next one set down where the road has got to, if it fits there
//   settle     its floors and its ground, once the road has gone on beyond it
//   release    what stands on it goes again when it lies well behind
//
// The plans come from a worker (worksJob.ts). The road waits for one where it
// must, so a run is the same however fast they come.

import type { Biome } from './biomes';
import type { Coast } from './coast';
import { SHORE_KEEP } from './coast';
import { clamp, lerp, smoothstep, stream } from './noise';
import { LEAST, SITE_KINDS, fromSite, layOn, mostOf, outside, pickOdds, placeSite, settleSteps, shiftSite, siteAt, wished } from './sites';
import type { SiteOptions, SitePlan } from './sites';
import type { SiteKind } from './siteTypes';
import type { Obstacle } from './stage';
import { WorksCut } from './worksCut';
import { softened } from './worksGround';
import type { SoftLand } from './worksGround';
import { HARBOR, ONCE } from './worksHarborKinds';
import { INLAND, inlandRun, shoreRun } from './worksHarborSite';
import type { ShoreRun } from './worksHarborSite';
import { HarborWater } from './worksHarborWater';
import { after } from './worksInland';
import { WATER_CLEAR } from './relief';
import { WorksPlanner } from './worksJob';
import type { PlannedWorks, WorksJob } from './worksJob';
import { SampleIndex } from './worksProgress';
import { awayFromAll, cliffFor, pitUnder } from './worksTrack';

/** Road kept free of works after a sector's gantry, before the next one's and before the finish (m). */
const AFTER_GATE = 130;
const BEFORE_GATE = 110;
const BEFORE_FINISH = 170;
/** ...and either side of the middle of a change of landscape. */
const BEFORE_EDGE = 370;
/** No works where there is less room than this (m), and the road between two in one sector. */
const ROOM = 480;
const GAP = 220;
/** Room for two in one sector, and for three. */
const TWO = 3000;
const THREE = 5400;
/** Tries at laying one before that place goes without. */
const TRIES = 26;
/** A works is settled once the road is this far beyond it (m). */
export const BEYOND = 700;
/** Road this far behind the car is still asked about by the land and the road's own way (m). */
const FORGET = 8000;
/** ...and what stands on a works goes this far behind it. */
const BEHIND = 700;

/** What the player asks of the works (builder.ts). */
export interface WorksWish {
  /** Share of the road inside works, 0-1. */
  share?: number;
  /** Mostly these kinds. */
  kinds?: readonly SiteKind[];
}

/** The road, as this needs it. */
export interface WorksRoad {
  readonly seed: number;
  readonly wish: WorksWish;
  readonly xs: readonly number[];
  readonly zs: readonly number[];
  readonly coast: Coast | null;
  readonly waterLevel: number | null;
  readonly start: number;
  readonly finishIndex: number;
  readonly sectorLen: number;
  /** How long a change of weather is (samples). */
  readonly blend: number;
  biomeAt(i: number): Biome;
  /** Samples at which the landscape changes, within [a, b). */
  edgesIn(a: number, b: number): number[];
  /** The land with all works so far in it. */
  land(x: number, z: number): number;
  /** Which way the road is wanted to head at (x, z). */
  aim(x: number, z: number): number;
  /** Metres between (x, z) and the line the road keeps to. */
  astray(x: number, z: number): number;
  /** Would road sample `idx` at (x, z) come too near older road, the sea or ground set aside? */
  blocked(x: number, z: number, idx: number): boolean;
  /** Circles set aside: [x, z, r]. */
  readonly keepOut: readonly (readonly [number, number, number])[];
}

/** The next works, and where it may lie. */
interface Due {
  kind: SiteKind;
  /** From here on, and never beyond here. */
  at: number;
  end: number;
  len: number;
  seed: number;
  mirror: boolean;
  hills: boolean;
  tries: number;
}

/** A works on the road. */
export interface LaidWorks {
  s: SitePlan;
  /** Its floors and its ground are there. */
  settled: boolean;
  water: HarborWater | null;
  cut: WorksCut | null;
  /** What stands on it, once it does. */
  solid: Obstacle[] | null;
  spaces: string[];
}

export interface Pose {
  x: number;
  z: number;
  h: number;
}

/** Road straight on, then a works. */
export interface WorksLay {
  legs: ShoreRun['legs'];
  site: SitePlan;
}

export class EndlessWorks {
  /** All that still shape the land, in order. */
  all: LaidWorks[] = [];
  /** Those the car may still meet. */
  readonly sites: SitePlan[] = [];
  /** What the land remembers of every works there has been: the road may come by again. */
  private readonly softs: SoftLand[] = [];
  private readonly claims: SitePlan['claim'][] = [];
  /** Where the car is, as last heard. */
  private at = 0;
  /** How many have been laid, and how many places went without. */
  laid = 0;
  missed = 0;
  /** Tries that led to nothing (for measuring). */
  tries = 0;
  private readonly planner = new WorksPlanner();
  private next: Due[] = [];
  private sector = 0;
  /** Kinds and spaces of the ones before. */
  private readonly used: SiteKind[] = [];
  private spaces: string[][] = [];
  private readonly hilly: number;
  private job: WorksJob | null = null;
  private settling: Generator<void, void, void> | null = null;

  constructor(private readonly road: WorksRoad) {
    this.hilly = stream(road.seed, 0x4e12)();
  }

  end(): void {
    this.planner.end();
  }

  // ---------------------------------------------------------------- which, and where
  /** The works due next, or null beyond the last one. */
  get due(): Due | null {
    while (!this.next.length && this.road.start + this.sector * this.road.sectorLen < this.road.finishIndex - ROOM) this.plan(this.sector++);
    const d = this.next[0] ?? null;
    // (What does not hang on the place is planned long before the road gets there.)
    if (d && !d.tries && !this.job && !HARBOR.has(d.kind)) this.planner.ask((this.job = this.jobOf(d)));
    return d;
  }

  /** The stretches of sector `k` a works may lie in. */
  private rooms(k: number): { a: number; b: number; biome: string }[] {
    const { start, sectorLen, finishIndex, blend } = this.road;
    const s0 = start + k * sectorLen;
    const last = s0 + sectorLen >= finishIndex;
    const a = s0 + Math.max(AFTER_GATE, k ? blend / 2 + 20 : 0);
    const b = last ? finishIndex - BEFORE_FINISH : s0 + sectorLen - Math.max(BEFORE_GATE, blend / 2 + 20);
    const cuts = this.road.edgesIn(a - BEFORE_EDGE, b + BEFORE_EDGE);
    const out: { a: number; b: number; biome: string }[] = [];
    let from = a;
    for (const e of [...cuts, Infinity]) {
      const to = Math.min(b, e - BEFORE_EDGE);
      if (to - from >= ROOM) out.push({ a: from, b: to, biome: this.road.biomeAt(Math.round((from + to) / 2)).id });
      from = Math.max(from, e + BEFORE_EDGE);
    }
    return out;
  }

  private plan(k: number): void {
    const r = stream(this.road.seed + k * 7919, 0x51e7);
    for (const room of this.rooms(k)) {
      const odds = SITE_KINDS[room.biome];
      if (!odds) continue;
      const w = room.b - room.a;
      const n = w > THREE ? 3 : w > TWO ? 2 : 1;
      const parts = Array.from({ length: n }, () => 0.75 + r() * 0.5);
      const all = parts.reduce((s, v) => s + v, 0);
      const space = w - GAP * (n - 1);
      let from = room.a;
      for (const p of parts) {
        const part = (space * p) / all;
        // (The share is of all the road; the ends of the sector have none.)
        const share = clamp((this.road.wish.share ?? 0.6 + r() * 0.35) * (0.92 + r() * 0.2) * ((w + 260) / w), 0.42, 1);
        let len = clamp(part * share, Math.min(part, ROOM), part);
        const kind = this.kindFor(odds, room.biome, len, r());
        len = Math.min(len, mostOf(kind));
        this.used.push(kind);
        const at = from + (part - len) * r() * 0.7;
        const hills = r() < (this.hilly < 0.22 ? 0 : this.hilly < 0.55 ? 0.55 : 0.9) || (kind === 'sawmill' && this.hilly > 0.12);
        this.next.push({ kind, at: Math.round(at), end: Math.floor(from + part), len: Math.round(len), seed: Math.floor(r() * 2 ** 31), mirror: r() < 0.5, hills, tries: 0 });
        from += part + GAP;
      }
    }
  }

  /** Another kind than the last few, as the landscape and the player like them. */
  private kindFor(odds: readonly [SiteKind, number][], biome: string, len: number, q: number): SiteKind {
    const u = this.used.slice(-6);
    const wish = this.road.wish.kinds;
    if (wish) {
      const k = wished(odds.filter(([q]) => !HARBOR.has(q) || this.road.coast), wish, u, len, q);
      if (k) return k;
    }
    return pickOdds(
      odds.map(([k, w]) => {
        if ((LEAST[k] ?? 0) > len || (HARBOR.has(k) && !this.road.coast)) return [k, 0] as const;
        if (k === u.at(-1) || (ONCE.has(k) && u.includes(k))) return [k, 0] as const;
        return [k, (w * (biome === 'ironworks' ? after(u.at(-1), k) : 1)) / (1 + 4 * u.filter((v) => v === k).length)] as const;
      }),
      q,
    );
  }

  private jobOf(d: Due, shore?: number, len = d.len): WorksJob {
    const t = d.tries;
    const inland = this.road.biomeAt(d.at).id === 'ironworks';
    // (Turned over; then others; then shorter ones.)
    const short = t >= 9 ? 0.6 : t >= 6 ? 0.8 : 1;
    const o: SiteOptions = { seed: d.seed + (t >> 1) * 104729, len: Math.max(Math.round(len * short), Math.min(len, LEAST[d.kind] ?? 260)), mirror: shore === undefined ? d.mirror !== (t % 2 === 1) : this.road.coast!.side === 1, others: this.spaces, hills: shore === undefined && d.hills, ...(inland ? { inland } : {}), ...(shore === undefined ? {} : { shore }) };
    return { kind: d.kind, o };
  }

  // ---------------------------------------------------------------- setting one down
  /** Is the road to wait for a plan? */
  get waiting(): boolean {
    return !!this.wanted && this.planner.waiting(this.wanted);
  }
  private wanted: WorksJob | null = null;

  /** The works due, from `pose` at sample `start` on: how it lies there; null: not here (try again further on); 'wait': it is still being planned. */
  lay(pose: Pose, start: number, now: boolean): WorksLay | 'wait' | null {
    const d = this.due!;
    const { coast } = this.road;
    const room = d.end - start;
    let legs: ShoreRun['legs'] = [];
    let shore: number | undefined;
    if (HARBOR.has(d.kind)) {
      const len = Math.min(d.len, room) * (d.tries >= 4 ? 0.8 : 1);
      const run = shoreRun(coast!, d.kind, pose.x, pose.z, pose.h, len * 0.62, stream(d.seed, 0x54e + d.tries)());
      if (!run) return this.fail(d, start);
      [legs, shore] = [run.legs, run.shore];
      // (Not at the foot of a mountain: the road would have to drop to the quay like a slide.)
      const way = run.legs.reduce((q, l) => q + l.len, 0);
      for (const j of [30, 150, 270, 390, 510]) {
        const i = this.road.xs.length - j;
        if (i > 0 && this.road.land(this.road.xs[i], this.road.zs[i]) > 28 + 0.08 * (j + way)) return this.fail(d, start);
      }
    } else if (coast) {
      const near = INLAND - coast.inland(pose.x, pose.z);
      if (near > 0) legs = inlandRun(coast, pose.h, near, d.tries);
    }
    const lead = legs.reduce((a, l) => a + l.len, 0);
    if (room - lead < Math.max(320, (LEAST[d.kind] ?? 0) * 0.9)) return this.fail(d, start);
    // (Asked for beforehand as long as it was planned; only where the road got there late is it another.)
    const j = shore === undefined && this.job && !lead && room >= d.len ? this.job : this.jobOf(d, shore, Math.min(d.len, room - lead - 20));
    const got = this.planner.take(j, now);
    if (got === undefined) {
      this.wanted = j;
      return 'wait';
    }
    this.wanted = null;
    this.job = null;
    if (!got || got.site.xs.length > room - lead || (got.site.past.open.length && d.tries < 8)) return this.fail(d, start);
    const at = this.walk(pose, legs, start);
    if (!at) return this.fail(d, start);
    const s = placeSite(got.site, start + lead, at.x, at.z, at.h);
    if (!this.fits(s, !!s.harbor, start)) return this.fail(d, start);
    this.take(s, got);
    return { legs, site: s };
  }

  private fail(d: Due, start: number): null {
    this.wanted = null;
    this.job = null;
    d.tries++;
    this.tries++;
    // (Two ways round at each place, then a little further on.)
    if (d.tries % 2 === 0) d.at = start + 35;
    if (HARBOR.has(d.kind) && d.tries === 7) d.kind = 'warehouse';
    // (One that will not fit is another by and by.)
    else if (d.tries >= 6 && d.tries % 4 === 2) {
      const biome = this.road.biomeAt(d.at).id;
      const k = this.kindFor(SITE_KINDS[biome]?.filter(([q]) => !HARBOR.has(q) && q !== d.kind) ?? [[d.kind, 1]], biome, Math.min(d.len, d.end - d.at), stream(d.seed, 0x6b1 + d.tries)());
      d.len = Math.min(d.len, mostOf(k));
      this.used[this.used.lastIndexOf(d.kind)] = d.kind = k;
    }
    if (d.tries >= TRIES || d.end - d.at < 340) {
      this.next.shift();
      this.missed++;
    }
    return null;
  }

  /** Where `legs` lead; null: something is in the way. */
  private walk(p: Pose, legs: ShoreRun['legs'], start: number): Pose | null {
    let { x, z, h } = p;
    let n = start;
    for (const l of legs)
      for (let i = 0; i < l.len; i++, n++) {
        if (i % 3 === 0 && this.road.blocked(x, z, n)) return null;
        h += l.turn / l.len;
        x += Math.sin(h);
        z += Math.cos(h);
      }
    return { x, z, h };
  }

  /** Is there room for it, and a way on beyond it? */
  private fits(s: SitePlan, atSea: boolean, start: number): boolean {
    const { coast, xs, zs } = this.road;
    for (const q of s.rects) {
      const reach = Math.hypot(q.hw, q.hd);
      for (const e of this.all) if (start <= e.s.b + FORGET && fromSite(e.s, q.x, q.z, reach + 45) < reach + 45) return false;
      for (const [x, z, r] of this.road.keepOut) if (outside(q, x, z) < r) return false;
      if (coast && !atSea)
        for (const a of [-1, 0, 1]) for (const e of [-1, 0, 1]) {
          const [c, n] = [Math.cos(q.rot), Math.sin(q.rot)];
          if (coast.inland(q.x + a * q.hw * c + e * q.hd * n, q.z - a * q.hw * n + e * q.hd * c) < SHORE_KEEP + 3) return false;
        }
    }
    // (Not further and further from where the run is meant to go.)
    if (this.road.astray(s.claim.x, s.claim.z) > Math.max(700, this.road.astray(xs[start - 1], zs[start - 1]) + 220)) return false;
    for (let k = Math.max(0, start - FORGET); k < start; k += 3) if (crowds(s, xs[k], zs[k], k)) return false;
    const m = s.xs.length - 1;
    const h = s.heads[m];
    const free = (x: number, z: number, d: number) => !this.road.blocked(x, z, s.b + 900 + d) && !crowds(s, x, z, s.b + d);
    let [x, z] = [s.xs[m], s.zs[m]];
    for (let d = 10; d <= 90; d += 10) if (!free(x + Math.sin(h) * d, z + Math.cos(h) * d, d)) return false;
    [x, z] = [x + Math.sin(h) * 90, z + Math.cos(h) * 90];
    const aim = this.road.aim(x, z);
    return [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7, 2.2, -2.2].some((e) => {
      const g = h + e;
      if (Math.abs(Math.atan2(Math.sin(g - aim), Math.cos(g - aim))) > 1.2) return false;
      for (let d = 15; d <= 520; d += 15) if (!free(x + Math.sin(g) * d, z + Math.cos(g) * d, 90 + d)) return false;
      return true;
    });
  }

  /** It is part of the road from now on. */
  private take(s: SitePlan, plan: PlannedWorks): void {
    const { coast, waterLevel } = this.road;
    // (As high over the water as the road itself keeps.)
    const lowest = waterLevel === null ? -Infinity : waterLevel + (coast ? 3.2 : WATER_CLEAR + 0.3);
    layOn(s, (x, z) => this.road.land(x, z), lowest, plan.relief);
    s.samples = new SampleIndex(s.xs, s.zs, s.a);
    // No more climb from the last one, or the start, than the road takes well.
    const p = this.all.at(-1);
    const from = p && p.s.b > s.a - 1500 ? { i: p.s.b, y: p.s.yOut } : s.a < this.road.start + 400 ? { i: this.road.start, y: this.road.land(this.road.xs[this.road.start], this.road.zs[this.road.start]) } : null;
    if (from && !s.harbor) {
      const d = s.yIn - from.y;
      const over = Math.abs(d) - 0.055 * Math.max(20, s.a - from.i - 20);
      if (over > 0) shiftSite(s, Math.max(-Math.sign(d) * over, lowest - Math.min(...s.H)));
    }
    this.next.shift();
    this.laid++;
    this.spaces = [...this.spaces, plan.spaces].slice(-3);
    this.all.push({ s, settled: false, water: null, cut: null, solid: null, spaces: plan.spaces });
    this.sites.push(s);
    this.softs.push(s.soft!);
    this.claims.push(s.claim);
  }

  // ---------------------------------------------------------------- its ground
  /** The one to be settled now the road has got to `length` (`complete`: all of it). */
  toSettle(length: number, complete: boolean): LaidWorks | null {
    const w = this.all.find((q) => !q.settled);
    return w && (complete || length >= w.s.b + BEYOND) ? w : null;
  }

  /** Settles `w` a little at a time; true once it is done. */
  settle(w: LaidWorks): boolean {
    this.settling ??= this.settleSteps(w);
    if (!this.settling.next().done) return false;
    this.settling = null;
    w.settled = true;
    return true;
  }

  private *settleSteps(w: LaidWorks): Generator<void, void, void> {
    const { s } = w;
    const { xs, zs, coast } = this.road;
    const from = Math.max(0, s.a - FORGET);
    const others = this.all.filter((e) => e !== w);
    const land = (x: number, z: number) => this.road.land(x, z);
    const r = stream(s.seed, 0x4e14);
    const near = this.road.biomeAt(s.a).id === 'ironworks' && s.kind !== 'railyard' && s.kind !== 'modern';
    if (!s.pit && !s.harbor && s.soft && this.hilly >= 0.22 && r() < (near ? 0.92 : s.hills ? 0.62 : 0.4))
      s.soft.cliff = cliffFor(s, r, near, (own) => {
        for (let i = from; i < xs.length; i += 5) if ((i < s.a || i > s.b) && own(xs[i], zs[i])) return true;
        return others.some((e) => e.s.rects.some((q) => own(q.x, q.z)));
      }, coast ? (x, z) => coast.inland(x, z) : null);
    yield;
    let free: ((x: number, z: number) => number) | undefined;
    if (s.pit || s.harbor) {
      const c = s.claim;
      const far = c.hw + c.hd + 500;
      const pts: [number, number][] = [];
      for (let i = from; i < xs.length; i += 9) if ((i < s.a || i > s.b) && Math.abs(xs[i] - c.x) + Math.abs(zs[i] - c.z) < far) pts.push([xs[i], zs[i]]);
      for (const e of others) for (const q of e.s.rects) if (Math.abs(q.x - c.x) + Math.abs(q.z - c.z) < far) pts.push([q.x, q.z]);
      free = awayFromAll(pts);
      yield;
    }
    yield* settleSteps(s, land, s.pit ? free : undefined);
    if (s.harbor) w.water = s.water = new HarborWater(s.harbor, free!, s.seed);
    const cut = new WorksCut(s.works.areas);
    w.cut = cut.none ? null : cut;
  }

  /** Takes away what lies behind sample `at`: what is seen of the works, and long after that the rest. */
  release(at: number, gone: (w: LaidWorks) => void): void {
    this.at = at;
    for (const w of this.all) {
      if (w.s.b > at - BEHIND) break;
      const k = this.sites.indexOf(w.s);
      if (k < 0) continue;
      this.sites.splice(k, 1);
      gone(w);
      w.solid = null;
    }
    while (this.all.length > 1 && this.all[0].s.b < at - FORGET) this.all.shift();
  }

  // ---------------------------------------------------------------- asked by the road
  /** The works sample `i` belongs to (grown by `pad` samples). */
  of(i: number, pad = 0): SitePlan | null {
    for (let k = this.all.length - 1; k >= 0; k--) {
      const { s } = this.all[k];
      if (i > s.b + pad) return null;
      if (i >= s.a - pad) return s;
    }
    return null;
  }

  /** Is any works between samples a and b? */
  between(a: number, b: number): boolean {
    return this.all.some(({ s }) => s.a < b && s.b > a);
  }

  /** The works whose ground holds (x, z). */
  on(x: number, z: number, pad = 0): SitePlan | null {
    return this.all.length ? siteAt(this.sites, x, z, pad) : null;
  }

  /** May later road not come here (sample `k`)? */
  crowded(x: number, z: number, k: number): boolean {
    for (const { s, water } of this.all) {
      if (k > s.b + FORGET || Math.abs(x - s.claim.x) + Math.abs(z - s.claim.z) > (s.claim.hw + s.claim.hd) * 1.5 + 420) continue;
      if (crowds(s, x, z, k)) return true;
      if (s.field && pitUnder([s], x, z, 0.02)) return true;
      if (water && Math.abs(k - s.b) > 60 && water.has(x, z, 0) && water.ground(x, z, 9) < 2) return true;
      const c = s.soft?.cliff;
      if (c) {
        const [dx, dz] = [x - s.claim.x, z - s.claim.z];
        const across = dx * c.uz - dz * c.ux;
        const d = dx * c.ux + dz * c.uz - c.foot(across);
        if (Math.abs(across) < c.half + 12 && d > -14 && d < 200) return true;
      }
    }
    return false;
  }

  /** On a works' own ground: no road at all there, however boxed in it is. */
  covers(x: number, z: number, k: number): boolean {
    return this.all.some(({ s }) => k > s.b + 20 && k <= s.b + FORGET && fromSite(s, x, z, 9) < 9);
  }

  /** The land `h` made gentle under and round the works. */
  soft(x: number, z: number, h: number): number {
    return this.softs.length ? softened(this.softs, x, z, h) : h;
  }

  /** How much of the mountains stands here (none over a works). */
  open(x: number, z: number): number {
    let k = 1;
    for (const c of this.claims) if (Math.abs(x - c.x) + Math.abs(z - c.z) < (c.hw + c.hd) * 1.5 + 400) k = Math.min(k, smoothstep(20, 260, outside(c, x, z)));
    return k;
  }

  /** The works whose ground is there: long behind the car it is open land again, and the road may come by. */
  private shaping(): readonly LaidWorks[] {
    return this.all.length && this.all[0].s.b < this.at - 2500 ? this.all.filter((w) => w.s.b >= this.at - 2500) : this.all;
  }

  /** The works' own ground: `h` brought to their terraces, dug out, and lowered before a quay. */
  ground(x: number, z: number, h: number): number {
    for (const { s } of this.shaping()) {
      const y = s.land?.ground(x, z, h) ?? h;
      if (y !== h) {
        h = y;
        break;
      }
    }
    return this.bed(x, z, h);
  }

  /** Does any works shape the ground within r of (x, z)? */
  reaches(x: number, z: number, r: number): boolean {
    return this.shaping().some(({ s, water }) => (s.land && Math.hypot(x - s.land.mid.x, z - s.land.mid.z) < s.land.mid.r + r) || (water && Math.hypot(x - water.mid.x, z - water.mid.z) < water.mid.r + r + 300));
  }

  bed(x: number, z: number, h: number): number {
    for (const w of this.shaping()) if (w.water) h = w.water.ground(x, z, h);
    return h;
  }

  /** Do the floors of a works on the ground reach here? */
  floored(x: number, z: number): boolean {
    return this.all.some(({ s }) => !!s.land && (x - s.land.mid.x) ** 2 + (z - s.land.mid.z) ** 2 < s.land.mid.r ** 2 && s.land.under(x, z) < Infinity);
  }

  /** Ground `h` of a terrain corner put under the floors there. */
  under(x: number, z: number, h: number): number {
    for (const { s } of this.shaping()) {
      if (!s.land || (x - s.land.mid.x) ** 2 + (z - s.land.mid.z) ** 2 > s.land.mid.r ** 2) continue;
      const y = s.land.under(x, z);
      if (y < Infinity) h = y;
    }
    return this.bed(x, z, h);
  }

  /** How much of the road at sample i is a works', easing off 40 m before and after; and half its width. */
  widthAt(i: number, w: number): number {
    const s = this.of(i, 40);
    return s ? lerp(w, s.hw[clamp(i - s.a, 0, s.hw.length - 1)], smoothstep(40, 4, Math.max(s.a - i, i - s.b))) : w;
  }
}

/** Does road sample `k` at (x, z) come too near the ground of `s`? (The road into and out of it leaves it gradually.) */
function crowds(s: SitePlan, x: number, z: number, k: number): boolean {
  const away = k > s.b ? k - s.b : s.a - k;
  const least = clamp((away - 6) * 0.5, 0, 45);
  return least > 0 && fromSite(s, x, z, least) < least;
}
