// A trail: the endless road (endless.ts) made into an off-road route.
//
// TrailTrack is an EndlessTrack, so it streams, times and calls like one. On
// top it:
//  - sets the width and clarity of the trail from its layout (segments.ts):
//    dirt road, two-track, single lane, open ground, sandy wash, and necks;
//  - gives the trail its own grip, blended from the road toward the ground as
//    the trail fades out;
//  - shapes whoops, kickers, big jumps and drops into the road's profile
//    (so the ground, the mesh and the wheels all have them), and lays
//    washboard and rock gardens on as small bumps the wheels feel;
//  - places smoke-stick gates over open ground and warning gates before big
//    jumps, and the co-driver's calls for all of it;
//  - leaves out what a trail has no use for: tunnels, fords, arches,
//    aqueducts, hilltop towns, ski runs, switchback ladders and guard rails.
//
// Features and gates are decided a stretch at a time, in order, and only once
// the road under them (and 100 m past) can no longer move, so the same seed
// always gives the same trail however the road was streamed.

import { biomeById } from '../tracks';
import { applySeason } from '../seasons';
import type { Surface } from '../biomes';
import { EndlessTrack, START } from '../endless';
import type { EndlessConfig, Piece, EObstacle } from '../endless';
import { clamp, lerp, mulberry32, smoothstep, valueNoise } from '../noise';
import { easeFromStart, easeToGantry, forestEdgeAt } from '../scenery';
import type { PaceNote, SurfaceSample } from '../stage';
import type { TimeOfDay, Weather } from '../weather';
import { trailBiomeById } from './biomes';
import { SLOT, TrailLayout } from './segments';
import { TRAIL_SEED_SALT } from './types';
import type { Gate, TrailBiome, TrailFeature, TrailFeatureKind, TrailKind, TrailSample, TrailSpec } from './types';

/** How a trail run is set up beyond its spec. */
export interface TrailRunOptions {
  time: TimeOfDay | 'random';
  weather: Weather | 'random';
  sectorKm: number;
  /** Time of day and weather move on from sector to sector. */
  changing: boolean;
}

interface TrailEndlessConfig extends EndlessConfig {
  trail: { spec: TrailSpec; biome: TrailBiome; layout: TrailLayout };
}

/** The seed the road itself is built from (trail seed N is unrelated to rally seed N). */
export function roadSeed(spec: TrailSpec): number {
  return ((spec.seed ^ TRAIL_SEED_SALT) >>> 0) % 2147483647;
}

/** The levels a trail is built to: the landscape's, moved by up to one by the seed. */
function trailLevels(tb: TrailBiome, seed: number): { twist: number; hills: number } {
  const r = mulberry32((seed ^ 0x7f4a7c15) >>> 0);
  const nudge = () => {
    const x = r();
    return x < 0.3 ? -1 : x > 0.75 ? 1 : 0;
  };
  // Never the top hill level: its grades and drops are too much for a narrow trail.
  return { twist: clamp(tb.twist + nudge(), 1, 5), hills: clamp(tb.hills + nudge(), 1, 4) };
}

function trailConfig(spec: TrailSpec, o: TrailRunOptions): TrailEndlessConfig {
  const tb = trailBiomeById(spec.biome);
  const seed = roadSeed(spec);
  const lv = trailLevels(tb, seed);
  return {
    biome: applySeason(biomeById(tb.base), tb.season),
    seed,
    time: o.time,
    weather: o.weather,
    lengthKm: spec.lengthKm,
    sectorKm: o.sectorKm,
    levels: { twist: lv.twist, hills: lv.hills, hairpins: 'mixed' },
    changing: o.changing,
    biomeKm: 0,
    trail: { spec, biome: tb, layout: new TrailLayout(tb, seed) },
  };
}

/** A surface part way from `a` (t = 0) to `b` (t = 1). */
function mix(a: Surface, b: Surface, t: number): Surface {
  return {
    name: t < 0.5 ? a.name : b.name,
    grip: lerp(a.grip, b.grip, t),
    rolling: lerp(a.rolling, b.rolling, t),
    slipPeak: lerp(a.slipPeak, b.slipPeak, t),
    falloff: lerp(a.falloff, b.falloff, t),
    bumpiness: lerp(a.bumpiness, b.bumpiness, t),
  };
}

/** Footprint of each feature (m) and the trail kinds it turns up on. */
const FEATURE: Record<Exclude<TrailFeatureKind, 'neck'>, { kinds: TrailKind[] }> = {
  bigJump: { kinds: ['dirtRoad', 'wash', 'open'] },
  drop: { kinds: ['open', 'wash', 'dirtRoad'] },
  kicker: { kinds: ['dirtRoad', 'twoTrack', 'wash', 'open'] },
  whoops: { kinds: ['twoTrack', 'wash', 'open', 'dirtRoad'] },
  washboard: { kinds: ['dirtRoad', 'wash'] },
  rocks: { kinds: ['singleLane', 'twoTrack', 'open'] },
};

/** Big jump: run-up ramp and landing slope (m). */
const BIG_RAMP = 24;
const BIG_LAND = 90;
/** Kicker: ramp and fall-away (m). */
const KICK_RAMP = 14;
const KICK_FALL = 26;
/** Drop: the step and the slow climb back (m). */
const DROP_STEP = 6;
const DROP_BACK = 150;
/** Fewest metres between two big jumps. */
const BIG_APART = 1200;
/** Half widths (m) up to which the road may run as a full shelf, and from which as none. */
const SHELF_HALF = [4.5, 7];
/** A shrub's soft reach and height per unit of scale (its card is 2.6 x 1.7 m). */
const SHRUB = { reach: 1, h: 1.7 };
/** Metres of gentle run-out beside the trail (EndlessTrack.runout). */
const RUNOUT = 6;
/** Room kept clear around the start, sector and finish gantries (m). */
const GANTRY_CLEAR = 70;

/** What the co-driver says for each feature. */
const CALL: Record<TrailFeatureKind, { kind: NonNullable<PaceNote['kind']>; text: string }> = {
  bigJump: { kind: 'jump', text: 'BIG JUMP! KEEP STRAIGHT' },
  kicker: { kind: 'jump', text: 'JUMP' },
  whoops: { kind: 'crest', text: 'WHOOPS' },
  drop: { kind: 'crest', text: 'DROP, CAREFUL' },
  washboard: { kind: 'narrows', text: 'WASHBOARD' },
  rocks: { kind: 'narrows', text: 'ROCKS, CAREFUL' },
  neck: { kind: 'narrows', text: 'NARROW GAP' },
};

const KIND_INDEX: Record<TrailKind, number> = { dirtRoad: 0, twoTrack: 1, singleLane: 2, open: 3, wash: 4 };

/** Called when the trail turns into this kind. */
const INTO: Partial<Record<TrailKind, string>> = {
  open: 'OPEN GROUND, FOLLOW THE SMOKE',
  wash: 'INTO THE WASH',
  singleLane: 'SINGLE TRACK',
  twoTrack: 'TWO-TRACK',
  dirtRoad: 'BACK ON THE ROAD',
};

export class TrailTrack extends EndlessTrack {
  /** Whoops, jumps, drops, washboard, rocks and necks, in order along the route. */
  readonly features: TrailFeature[] = [];
  /** Smoke-stick gates, in order along the route. */
  readonly gates: Gate[] = [];
  /** Stretches whose features and gates are decided. */
  private decided = 0;
  private lastBig = -Infinity;
  private bySlot = new Map<number, TrailFeature[]>();
  private halfs: number[] = [];
  /** Trail grip by the road/verge pair it is made from, then kind x clarity step. */
  private surfs = new WeakMap<object, Surface[]>();

  constructor(spec: TrailSpec, o: TrailRunOptions) {
    super(trailConfig(spec, o));
  }

  private get trail(): TrailEndlessConfig['trail'] {
    return (this.cfg as TrailEndlessConfig).trail;
  }

  get spec(): TrailSpec {
    return this.trail.spec;
  }

  get trailBiome(): TrailBiome {
    return this.trail.biome;
  }

  get layout(): TrailLayout {
    return this.trail.layout;
  }

  // ---------------------------------------------------------------- width, clarity, line

  /** Gantries at the start, the sector boundaries and the finish: 0..1, how near. */
  private gantryNear(i: number): number {
    let g = smoothstep(55, 12, i - START);
    const k = Math.max(0, Math.round((i - START) / this.sectorLen));
    if (k > 0) g = Math.max(g, smoothstep(55, 12, Math.abs(i - (START + k * this.sectorLen))));
    if (Number.isFinite(this.finishIndex)) g = Math.max(g, smoothstep(55, 12, Math.abs(i - this.finishIndex)));
    return g;
  }

  override halfAt(i: number): number {
    if (i < 0) i = 0;
    const cache = (this.halfs ??= []);
    let w = cache[i];
    if (w === undefined) {
      w = this.layout.halfAt(i);
      const k = Math.max(0, Math.round((i - START) / this.sectorLen));
      if (k > 0) w = easeToGantry(w, i, START + k * this.sectorLen);
      w = easeToGantry(w, i, this.finishIndex);
      w = easeFromStart(w, i, START);
      cache[i] = w;
    }
    return w;
  }

  /** How clearly the trail reads at sample i: 0 invisible .. 1 a clear road. */
  clarityAt(i: number): number {
    return lerp(this.layout.clarityAt(Math.max(0, i)), 1, this.gantryNear(i));
  }

  kindAt(i: number): TrailKind {
    return this.layout.kindAt(i);
  }

  /** Sideways offset of the line earlier cars wore at sample i, along
   *  (-dz, dx) of the road (the ribbon's +side): toward each corner's inside. */
  lineAt(i: number): number {
    const n = this.heads.length;
    if (n < 3) return 0;
    let sum = 0;
    let wsum = 0;
    // Curvature over ±25 m, weighted toward i.
    for (let d = -25; d <= 25; d += 5) {
      const a = clamp(i + d - 6, 0, n - 1);
      const b = clamp(i + d + 6, 0, n - 1);
      let dh = this.heads[b] - this.heads[a];
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      const w = 1 - Math.abs(d) / 30;
      sum += (dh / Math.max(1, b - a)) * w;
      wsum += w;
    }
    const k = sum / wsum; // rad per metre, + turning toward +heading
    const hw = this.halfAt(i);
    // A growing heading turns toward -side, so the inside of the corner is -side.
    return clamp(-k * 220, -1, 1) * hw * 0.55;
  }

  sampleAt(i: number): TrailSample {
    return { kind: this.kindAt(i), half: this.halfAt(i), clarity: this.clarityAt(i), line: this.lineAt(i) };
  }

  // ---------------------------------------------------------------- grip

  protected override drySurfaceAt(x: number, z: number): SurfaceSample {
    const s = super.drySurfaceAt(x, z);
    if (!s.onRoad || s.depth || s.surface.name === 'tarmac') return s;
    const i = this.lastIdx;
    if (i < START + 30) return s;
    const kind = this.kindAt(i);
    const c = Math.round(this.clarityAt(i) * 8);
    const both = this.surfacesAt(i); // cached: the same object for the same blend
    let list = this.surfs.get(both);
    if (!list) this.surfs.set(both, (list = []));
    const key = KIND_INDEX[kind] * 9 + c;
    let surf = list[key];
    if (!surf) {
      // Away from a clear road the ground is part way to the verge: firm
      // enough to drive hard, looser than the road.
      const ground = mix(both.verge, both.road, 0.55);
      surf = list[key] = kind === 'wash' ? mix(both.verge, both.road, 0.35) : mix(ground, both.road, c / 8);
    }
    return { ...s, surface: surf };
  }

  // ---------------------------------------------------------------- small bumps

  override physicsHeightAt(x: number, z: number, bumpiness: number): number {
    let h = super.physicsHeightAt(x, z, bumpiness);
    const i = this.nearestIndex(x, z);
    if (i < 0) return h;
    // (A feature is listed under every stretch it reaches.)
    const near = this.bySlot.get(Math.floor(i / SLOT));
    if (!near) return h;
    for (const f of near) {
      if (i < f.from - 2 || i > f.to + 2) continue;
      if (f.kind === 'washboard') {
        const along = i + (x - this.xs[i]) * this.dxs[i] + (z - this.zs[i]) * this.dzs[i];
        const env = smoothstep(f.from, f.from + 12, along) * (1 - smoothstep(f.to - 12, f.to, along));
        const across = 1 - smoothstep(this.halfAt(i) - 0.5, this.halfAt(i) + 1.5, this.distanceToRoad(x, z));
        h += f.size * Math.sin((along * 2 * Math.PI) / (f.spacing ?? 0.8)) * env * across;
      } else if (f.kind === 'rocks') {
        const env = smoothstep(f.from - 2, f.from + 6, i) * (1 - smoothstep(f.to - 6, f.to + 2, i));
        const n = valueNoise(x * 0.85, z * 0.85, this.base.seed + 211);
        h += f.size * smoothstep(0.15, 0.75, n) * env;
      }
    }
    return h;
  }

  // ---------------------------------------------------------------- features and gates

  private nearGantry(a: number, b: number): boolean {
    if (a < START + GANTRY_CLEAR + 200) return true;
    if (Number.isFinite(this.finishIndex) && b > this.finishIndex - GANTRY_CLEAR - 60) return true;
    const k0 = Math.floor((a - START - GANTRY_CLEAR) / this.sectorLen);
    const k1 = Math.floor((b - START + GANTRY_CLEAR) / this.sectorLen);
    return k1 > k0;
  }

  /** The road keeps within `tol` radians of its heading at `at` over [a, b]. */
  private straight(a: number, b: number, at: number, tol: number): boolean {
    const h0 = this.heads[at];
    for (let i = Math.max(0, a); i <= Math.min(b, this.heads.length - 1); i += 2) {
      const d = this.heads[i] - h0;
      if (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) > tol) return false;
    }
    return true;
  }

  /** A corner of `severity` or tighter over [a, b]. */
  private cornerIn(a: number, b: number, severity = 4): boolean {
    return this.notesIn(a, b).some((n) => !n.kind && n.severity <= severity);
  }

  private clearOf(a: number, b: number, gap: number): boolean {
    for (let k = this.features.length - 1; k >= 0; k--) {
      const f = this.features[k];
      // (Sorted by start; none is longer than 400 m.)
      if (f.from < a - 400) break;
      if (f.from - gap < b && f.to + gap > a) return false;
    }
    return true;
  }

  private add(f: TrailFeature): void {
    this.features.push(f);
    const k = Math.floor(f.from / SLOT);
    for (let s = k; s <= Math.floor(f.to / SLOT); s++) {
      const list = this.bySlot.get(s);
      if (list) list.push(f);
      else this.bySlot.set(s, [f]);
    }
    const c = CALL[f.kind];
    this.addCall({ index: f.from, dir: 1, severity: 0, length: Math.max(10, f.to - f.from), kind: c.kind, extra: c.text });
  }

  private addGate(g: Gate): void {
    let k = this.gates.length;
    while (k > 0 && this.gates[k - 1].index > g.index) k--;
    this.gates.splice(k, 0, g);
  }

  /** Decides the features and gates of stretch k (road under it settled). */
  private decideSlot(k: number): void {
    const a = k * SLOT;
    const b = a + SLOT;
    const kind = this.layout.slotKind(k);
    const prev = this.layout.slotKind(k - 1);
    const rng = mulberry32((this.base.seed * 7919 + k * 104729) >>> 0);
    const mix = this.trailBiome.jumps;

    // The call into a new kind of trail.
    if (k >= 2 && kind !== prev && INTO[kind]) this.addCall({ index: a - 30, dir: 1, severity: 0, length: 20, kind: 'narrows', extra: INTO[kind] });
    // A neck the layout put here.
    const neck = this.layout.neckOf(k);
    if (neck) this.add({ kind: 'neck', from: neck.at - 18, to: neck.at + 18, size: neck.half });

    // Count of each feature in this stretch: its rate per km, a random share.
    const count = (perKm: number) => Math.floor((perKm * SLOT) / 1000 + rng());
    // Jumps want a straight run, which a twisty trail has few of: they scan
    // the whole stretch (from a random point, 10 m steps) for one; the rest
    // try a few random spots.
    const tryPlace = (fk: Exclude<TrailFeatureKind, 'neck'>, n: number, make: (from: number) => TrailFeature | null) => {
      if (!FEATURE[fk].kinds.includes(kind)) return;
      const scan = fk === 'bigJump' || fk === 'kicker';
      const tries = scan ? (SLOT - 30) / 10 : 4;
      for (let m = 0; m < n; m++) {
        const start = rng() * (SLOT - 30);
        for (let t = 0; t < tries; t++) {
          const from = Math.floor(a + 15 + (scan ? (start + t * 10) % (SLOT - 30) : t === 0 ? start : rng() * (SLOT - 30)));
          const f = make(from);
          if (!f) continue;
          if (f.to > b + 100 || this.nearGantry(f.from, f.to) || !this.clearOf(f.from, f.to, 25)) continue;
          this.add(f);
          if (f.kind === 'bigJump') {
            this.lastBig = f.from + BIG_RAMP;
            // A warning gate before the run-up.
            this.addGate({ index: f.from - 45, half: this.halfAt(f.from - 45) + 0.6, warn: true });
          }
          break;
        }
      }
    };

    tryPlace('bigJump', count(mix.bigJumps), (from) => {
      const lip = from + BIG_RAMP;
      const to = lip + BIG_LAND;
      if (lip - this.lastBig < BIG_APART || lip > b - 20) return null;
      if (this.halfAt(lip) < 2.6 || !this.straight(from - 30, lip + 70, lip, 0.24) || this.cornerIn(from - 40, lip + 60, 3)) return null;
      return { kind: 'bigJump', from, to, size: 2 + rng() * 1.2 };
    });
    tryPlace('drop', count(mix.drops), (from) => {
      if (!this.straight(from - 20, from + 30, from, 0.15) || this.cornerIn(from - 30, from + 30)) return null;
      return { kind: 'drop', from, to: from + DROP_STEP + DROP_BACK, size: 1 + rng() };
    });
    tryPlace('kicker', count(mix.kickers), (from) => {
      const to = from + KICK_RAMP + KICK_FALL;
      if (!this.straight(from - 15, to, from + KICK_RAMP, 0.3) || this.cornerIn(from - 15, to + 10, 3)) return null;
      return { kind: 'kicker', from, to, size: 0.6 + rng() * 0.7 };
    });
    tryPlace('whoops', count(mix.whoops), (from) => {
      const n = 6 + Math.floor(rng() * 9);
      const spacing = 6 + rng() * 4;
      const to = Math.round(from + n * spacing);
      if (this.cornerIn(from, to, 2) && rng() < 0.6) return null;
      return { kind: 'whoops', from, to, size: (0.3 + rng() * 0.4) * (kind === 'singleLane' ? 0.6 : 1), spacing };
    });
    tryPlace('washboard', count(mix.washboard), (from) => ({ kind: 'washboard', from, to: from + 80 + Math.floor(rng() * 80), size: 0.035 + rng() * 0.02, spacing: 0.8 }));
    tryPlace('rocks', count(mix.rocks), (from) => ({ kind: 'rocks', from, to: from + 30 + Math.floor(rng() * 40), size: 0.25 + rng() * 0.2 }));

    // Smoke-stick gates over open ground, 80 to 200 m apart.
    if (kind === 'open') {
      const last = this.gates.filter((g) => !g.warn).pop();
      let at = Math.max(a + 20 + Math.floor(rng() * 40), last ? last.index + 80 : 0);
      while (at < b - 10) {
        if (!this.nearGantry(at, at)) this.addGate({ index: at, half: this.halfAt(at) + 0.6, warn: false });
        at += 80 + Math.floor(rng() * 120);
      }
    }
    this.features.sort((p, q) => p.from - q.from);
  }

  /** Decides every stretch whose road (and 100 m past it) is settled. */
  private decideSettled(): void {
    const stable = this.stableTo;
    while ((this.decided + 1) * SLOT + 100 <= stable || (this.complete && this.decided * SLOT < this.xs.length)) {
      this.decideSlot(this.decided);
      this.decided++;
    }
  }

  /** Feature offset to the road height at sample i. */
  private shapeAt(f: TrailFeature, i: number): number {
    const s = i - f.from;
    switch (f.kind) {
      case 'whoops': {
        const sp = f.spacing ?? 8;
        const len = f.to - f.from;
        if (s < 0 || s > len) return 0;
        const env = smoothstep(0, sp, s) * (1 - smoothstep(len - sp, len, s));
        return f.size * 0.5 * (1 - Math.cos((s * 2 * Math.PI) / sp)) * env;
      }
      case 'kicker':
        if (s < 0) return 0;
        return s <= KICK_RAMP ? f.size * (s / KICK_RAMP) ** 2 : f.size * (1 - smoothstep(0, KICK_FALL, s - KICK_RAMP));
      case 'bigJump':
        if (s < 0) return 0;
        return s <= BIG_RAMP ? f.size * (s / BIG_RAMP) ** 2 : f.size * (1 - smoothstep(0, BIG_LAND, s - BIG_RAMP));
      case 'drop':
        if (s < 0) return 0;
        return s < DROP_STEP ? -f.size * smoothstep(0, DROP_STEP, s) : -f.size * (1 - smoothstep(DROP_STEP, DROP_STEP + DROP_BACK, s));
      default:
        return 0;
    }
  }

  protected override shapeProfile(ys: number[], w0: number): void {
    this.decideSettled();
    const w1 = w0 + ys.length;
    for (const f of this.features) {
      if (f.to < w0 || f.from > w1) continue;
      if (f.kind === 'washboard' || f.kind === 'rocks' || f.kind === 'neck') continue;
      for (let i = Math.max(w0, f.from); i < Math.min(w1, f.to + 1); i++) ys[i - w0] += this.shapeAt(f, i);
    }
  }

  /** Gates from sample a to b. */
  gatesIn(a: number, b: number): Gate[] {
    return this.gates.filter((g) => g.index >= a && g.index < b);
  }

  // ---------------------------------------------------------------- scenery

  protected override treeClear(x: number, z: number, d: number): boolean {
    const i = this.nearestIndex(x, z);
    if (i < 0) return d < forestEdgeAt(this.base.seed, x, z);
    const hw = this.halfAt(i);
    const kind = this.kindAt(i);
    // 0..1: where the woods stand back or crowd in.
    const n = (forestEdgeAt(this.base.seed, x, z) - 10.5) / 14;
    if (kind === 'singleLane') return d < hw + 1.4 + n * 4;
    if (kind === 'twoTrack') return d < hw + 2.5 + n * 7;
    return d < Math.max(forestEdgeAt(this.base.seed, x, z), hw + 4);
  }

  // No tunnels, fords, arches, aqueducts, hilltop towns, ski runs, switchback
  // ladders or guard rails on a trail.
  protected override dressSlot(_k: number): void {}
  protected override dressVistas(_k: number): void {}
  protected override buildSwitchbacks(): boolean {
    return false;
  }
  protected override placeSetPieces(_piece: Piece, _add: (o: Omit<EObstacle, 'owner'>) => void): void {}
  // Nor chevrons, straw bales, spectators, tape or start boards.
  /** Bushes are soft: the buggy pushes through them (Obstacle.soft). */
  override addObstacle(o: EObstacle): void {
    if (o.kind === 'tree' && o.sp === 'shrub') o.soft = SHRUB;
    super.addObstacle(o);
  }

  /** Off the trail the land runs out gently: no ditch, and no bank right at
   *  the edge to trip a car that leaves the trail. */
  protected override runout(_i: number): number {
    return RUNOUT;
  }

  protected override get rallyDressing(): boolean {
    return false;
  }

  /** A shelf only where the trail is narrow: cut 20 m wide into the land, a
   *  wash or open ground would stand between a cliff and a drop. */
  protected override shelfGate(i: number): number {
    const k = super.shelfGate(i);
    return k && k * smoothstep(SHELF_HALF[1], SHELF_HALF[0], this.halfAt(i));
  }
}
