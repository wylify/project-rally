// How full a road is along its length, in the era-2 landscapes (industry,
// Japan): a pace shape for the stage, a density curve from open nature (0)
// to a packed core (1), and the themed districts that stand on its peaks.
// See docs/new-biomes-plan.md §1A.
//
// Pure data. Every roll here comes from its own stream (noise.ts `stream`),
// and nothing here runs for a landscape without a `family`, so no older road
// changes. WP0 only computes it; the road planner, the fabric of plots and the
// set pieces read it from WP0b on.

import type { Biome, DistrictKind, PaceShape, Season } from './biomes';
import type { SectionKind } from './roadgen';
import { clamp, fbm, smoothstep, stream } from './noise';

// Salts of the streams below. Never change them once shipped.
const PACE_SALT = 0x2b7e1516;
const CURVE_SALT = 0x28aed2a6;
const DISTRICT_SALT = 0x3c4fcf09;
const SEASON_SALT = 0x5a827999;
const ENDLESS_SALT = 0x6ed9eba1;
/** Old-town: which machi and onsen districts become old quarters (`quarters`), and the rare all-town pace. */
const QUARTER_SALT = 0x4a7d1e93;
const TOWN_PACE_SALT = 0x5f03d746;
/** The lands that may roll the all-town pace, and how often (a share of their seeds). */
const TOWN_PACE: Partial<Record<string, number>> = { sakura: 0.08 };
/** The onsen valley: the lands that may roll it, and how often. A stream of its own, before every other roll
 *  (its salt chosen so that no older fixed stage's seed rolls it: scripts/era2-fixed.ts). */
const VALLEY_SALT = 0x2e50c595;
const VALLEY_PACE: Partial<Record<string, number>> = { sakura: 0.08, touge: 0.08 };
/** Its street is an onsen street; a longer one passes a temple ground or a festival square halfway. */
const VALLEY_MIDDLE: Partial<Record<DistrictKind, number>> = { matsuri: 1, shrine: 0.8, oldtown: 0.7 };
/** The districts of an all-town stage: old quarters and onsen streets, a little modern town and temples. */
const TOWN_DISTRICTS: Partial<Record<DistrictKind, number>> = { oldtown: 1.3, matsuri: 0.9, onsenstreet: 1.2, machi: 0.35, shrine: 0.45 };

/** Density at or above this is a district's own ground; below it the fringe. */
export const CORE = 0.65;

/** A district: a themed stretch of road [from, to) (samples). */
export interface District {
  kind: DistrictKind;
  from: number;
  to: number;
}

export interface Fullness {
  shape: PaceShape;
  /** First sample the curve covers. */
  from: number;
  /** Density 0..1 at each sample from `from` on. */
  density: Float32Array;
  districts: District[];
  /** Endless roads: the onsen valley's town in this block [first, last sample). */
  valley?: [number, number];
}

/** Density at sample i (0 outside the curve). */
export function densityAt(f: Fullness | null | undefined, i: number): number {
  if (!f) return 0;
  const k = Math.round(i) - f.from;
  return k >= 0 && k < f.density.length ? f.density[k] : 0;
}

/** The district sample i is in, if any. */
export function districtAt(f: Fullness | null | undefined, i: number): District | null {
  if (!f) return null;
  for (const d of f.districts) if (i >= d.from && i < d.to) return d;
  return null;
}

function weighted<K extends string>(rng: () => number, w: Partial<Record<K, number>>, not?: K): K | null {
  const keys = (Object.keys(w) as K[]).filter((k) => (w[k] ?? 0) > 0 && k !== not);
  const total = keys.reduce((a, k) => a + (w[k] ?? 0), 0);
  if (!keys.length) return null;
  let x = rng() * total;
  for (const k of keys) if ((x -= w[k] ?? 0) <= 0) return k;
  return keys[keys.length - 1];
}

/** The kind of road through each district (roadgen.ts sections). */
const ROAD: Record<DistrictKind, SectionKind> = {
  steelworks: 'yard', warehouses: 'yard', scrapyard: 'yard', gasstation: 'yard', containers: 'yard', drydock: 'yard', fishmarket: 'yard',
  railyard: 'fast', quay: 'fast',
  tankfarm: 'flowing', avenue: 'flowing', lake: 'flowing', terraces: 'flowing',
  estate: 'machi', machi: 'machi', onsen: 'machi', castle: 'machi', shrine: 'machi',
  oldtown: 'machi', matsuri: 'machi',
  // The onsen street of an all-town stage climbs its valley: square turns and now and then a hairpin, so the
  // road can go up one bank of the hot stream and come back down the other (nipponStream.ts).
  onsenstreet: 'yard',
  passtop: 'technical', cedar: 'technical',
};

/** The road planner's `dense` hook for a fullness: the section the district
 *  at a sample asks for, or null outside the districts. `at` finds the
 *  fullness around a sample (a stage has one; an endless road one per block). */
export function denseHook(at: (pos: number) => Fullness | null): (pos: number) => SectionKind | null {
  return (pos) => {
    const f = at(pos);
    const d = districtAt(f, pos);
    // (Old-town: an onsen street turned from an onsen keeps the onsen's road, so no road of an older
    // seed changes; only all-town stages plan theirs to climb its valley with hairpins.)
    if (d?.kind === 'onsenstreet' && f?.shape !== 'town' && f?.shape !== 'onsen') return 'machi';
    return d ? ROAD[d.kind] : null;
  };
}

// ------------------------------------------------------------------ seeded stages

/** The pace shape a seed gives a stage in this landscape. */
export function rollPace(seed: number, b: Biome): PaceShape {
  // (Old-town: a roll of its own first, so every other seed keeps its shape.)
  const v = VALLEY_PACE[b.id];
  if (v && stream(seed, VALLEY_SALT)() < v) return 'onsen';
  const t = TOWN_PACE[b.id];
  if (t && stream(seed, TOWN_PACE_SALT)() < t) return 'town';
  return weighted(stream(seed, PACE_SALT), b.pace ?? { pearls: 1 }) ?? 'pearls';
}

/** Driven length (m) of a seeded stage of this shape. */
const LENGTH: Record<PaceShape, [number, number]> = {
  compact: [2000, 3000],
  core: [3000, 4000],
  pearls: [3400, 4400],
  crescendo: [3000, 4200],
  outskirts: [3600, 4600],
  town: [2600, 3600],
  onsen: [2600, 3400],
};

/** What an era-2 landscape adds to a seeded stage: its pace shape, the length
 *  that comes with it, and a season (blossom lands: spring twice as likely). */
export function familySpec(seed: number, b: Biome, forceSeason?: Season, forcePace?: PaceShape): { pace: PaceShape; length: number; season?: Season } {
  const pace = forcePace ?? rollPace(seed, b);
  const r = stream(seed, PACE_SALT ^ 0x1f);
  const [lo, hi] = LENGTH[pace];
  const out: { pace: PaceShape; length: number; season?: Season } = { pace, length: Math.round(lo + r() * (hi - lo)) };
  if (!forceSeason && b.blossom) {
    const x = stream(seed, SEASON_SALT)() * 5;
    out.season = x < 2 ? 'spring' : x < 3 ? 'summer' : x < 4 ? 'autumn' : 'winter';
  }
  return out;
}

/** A soft plateau: 1 over [a, b], easing to 0 over `edge` samples outside it. */
function plateau(x: number, a: number, b: number, edge: number): number {
  return smoothstep(a - edge, a, x) * (1 - smoothstep(b, b + edge, x));
}

/** The density curve over [from, to) for a pace shape. */
function curve(shape: PaceShape, seed: number, from: number, to: number, town?: [number, number]): Float32Array {
  const n = Math.max(1, to - from);
  const r = stream(seed, CURVE_SALT);
  const out = new Float32Array(n);
  const bumps: { a: number; b: number; edge: number; h: number }[] = [];
  let base = 0.05;
  let ramp: [number, number] | null = null;
  switch (shape) {
    case 'compact': {
      base = 0.78;
      // A breather or two where it thins to the fringe.
      const dips = 1 + Math.floor(r() * 2);
      for (let k = 0; k < dips; k++) {
        const c = (0.25 + 0.5 * r()) * n;
        const w = 80 + r() * 120;
        bumps.push({ a: c - w / 2, b: c + w / 2, edge: 60, h: -(0.3 + r() * 0.15) });
      }
      break;
    }
    case 'core': {
      const w = (0.4 + r() * 0.2) * n;
      const c = (0.42 + r() * 0.16) * n;
      bumps.push({ a: c - w / 2, b: c + w / 2, edge: 260 + r() * 140, h: 0.95 });
      break;
    }
    case 'pearls': {
      const k = 3 + Math.floor(r() * 2);
      for (let j = 0; j < k; j++) {
        const c = ((j + 0.5 + (r() - 0.5) * 0.5) / k) * n;
        const w = 220 + r() * 360;
        bumps.push({ a: c - w / 2, b: c + w / 2, edge: 120 + r() * 80, h: 0.85 + r() * 0.15 });
      }
      break;
    }
    case 'crescendo':
      ramp = [(0.15 + r() * 0.15) * n, (0.72 + r() * 0.12) * n];
      break;
    case 'town': {
      // Built up end to end; a square or a temple ground now and then where it thins a little.
      base = 0.9;
      const dips = Math.floor(r() * 3);
      for (let k = 0; k < dips; k++) {
        const c = (0.2 + 0.6 * r()) * n;
        const w = 40 + r() * 60;
        bumps.push({ a: c - w / 2, b: c + w / 2, edge: 40, h: -(0.1 + r() * 0.08) });
      }
      break;
    }
    case 'onsen': {
      // Up a wooded valley, the long street of the hot spring town, and out through the woods again.
      base = 0.06;
      const a = (0.16 + r() * 0.07) * n;
      const e = (0.82 + r() * 0.06) * n;
      bumps.push({ a: town?.[0] ?? a, b: town?.[1] ?? e, edge: 90, h: 0.93 });
      break;
    }
    case 'outskirts': {
      base = 0.22;
      for (let j = 0; j < 2; j++) {
        const c = (0.2 + j * 0.45 + r() * 0.2) * n;
        const w = 180 + r() * 170;
        bumps.push({ a: c - w / 2, b: c + w / 2, edge: 100, h: 0.75 });
      }
      break;
    }
  }
  const nseed = Math.floor(r() * 1e6);
  for (let i = 0; i < n; i++) {
    let d = base;
    if (ramp) d = 0.05 + 0.95 * smoothstep(ramp[0], ramp[1], i);
    for (const p of bumps) d += p.h * plateau(i, p.a, p.b, p.edge);
    // A little life in it, so no two stages of a shape match.
    d += fbm(i / 140, 0.5, nseed, 2) * 0.08;
    out[i] = clamp(d, 0, 1);
  }
  return out;
}

/** The districts on the peaks of a curve: one per run over CORE, long runs split. */
function districts(b: Biome, seed: number, from: number, density: Float32Array, shape?: PaceShape): District[] {
  const town = shape === 'town';
  const w = town ? TOWN_DISTRICTS : b.districts;
  if (!w) return [];
  const r = stream(seed, DISTRICT_SALT);
  const out: District[] = [];
  let last: DistrictKind | undefined;
  let i = 0;
  while (i < density.length) {
    if (density[i] < CORE) {
      i++;
      continue;
    }
    let j = i;
    while (j < density.length && density[j] >= CORE) j++;
    if (shape === 'onsen') {
      if (j - i >= 60) out.push(...valleyTown(r, from + i, from + j));
      i = j;
      continue;
    }
    if (j - i >= 60) {
      // A run over ~1.2 km holds two or three districts.
      const parts = Math.max(1, Math.min(town ? 5 : 3, Math.round((j - i) / (town ? 650 : 700))));
      for (let k = 0; k < parts; k++) {
        const kind = weighted(r, w, last);
        if (!kind) break;
        last = kind;
        out.push({ kind, from: from + i + Math.round(((j - i) * k) / parts), to: from + i + Math.round(((j - i) * (k + 1)) / parts) });
      }
    }
    i = j;
  }
  return town || shape === 'onsen' ? out : quarters(b, seed, out);
}

/** The town of an onsen valley over [a, e): its street, with another quarter between two lengths of a long one. */
function valleyTown(r: () => number, a: number, e: number): District[] {
  const mid = weighted(r, VALLEY_MIDDLE);
  const at = 0.42 + r() * 0.16;
  const len = 170 + r() * 90;
  if (e - a < 900 || !mid) return [{ kind: 'onsenstreet', from: a, to: e }];
  const p = Math.round(a + (e - a) * at - len / 2);
  const q = Math.round(p + len);
  return [{ kind: 'onsenstreet', from: a, to: p }, { kind: mid, from: p, to: q }, { kind: 'onsenstreet', from: q, to: e }];
}

/**
 * Old-town: some of a Japanese land's town districts become old quarters. A machi may be an
 * old town of machiya and kura (quiet, or in festival: `matsuri`), an onsen its stream street.
 * Its own stream, two draws a district, after every other roll: the district plan, its spans
 * and every older land stay as they were. (The road is the same through an old town; an onsen
 * street's is planned as a yard's, `ROAD`.)
 */
function quarters(b: Biome, seed: number, list: District[]): District[] {
  if (b.family !== 'japan') return list;
  const r = stream(seed, QUARTER_SALT);
  for (const d of list) {
    const x = r();
    const y = r();
    if (d.kind === 'machi' && x < 0.45) d.kind = y < 0.4 ? 'matsuri' : 'oldtown';
    else if (d.kind === 'onsen' && x < 0.5) d.kind = 'onsenstreet';
  }
  return list;
}

const ONSEN_LOOK_SALT = 0x2b6e91eb;
/** The three characters of an onsen street: grand ryokan, a willow-lined canal town, a small rocky village. */
export type OnsenLook = 'grand' | 'willow' | 'village';

/** Which of them a district is: a stream of its own from where it lies, so nothing else rolls differently. */
export function onsenLook(d: { from: number; to: number }): OnsenLook {
  const x = stream(Math.imul(d.from + 7, 0x9e3779b1) ^ d.to, ONSEN_LOOK_SALT)();
  return x < 0.4 ? 'grand' : x < 0.72 ? 'willow' : 'village';
}

/** The fullness of a seeded or fixed stage over its driven part [from, to). */
export function stageFullness(b: Biome, seed: number, shape: PaceShape | undefined, from: number, to: number): Fullness | null {
  if (!b.family) return null;
  const s = shape ?? rollPace(seed, b);
  const density = curve(s, seed, from, to);
  return { shape: s, from, density, districts: districts(b, seed, from, density, s) };
}

// ------------------------------------------------------------------ endless roads

/** Endless roads: one pace shape per block of this many metres. */
export const ENDLESS_BLOCK = 4000;

/** Endless roads: which blocks are an onsen valley, about as often as a random stage of these lands is one. */
const ENDLESS_VALLEY_SALT = 0x3c91d7a5;
/** How long the road takes to climb into the hills of an endless valley, and out of them (m). */
const VALLEY_RAMP = 330;

/** The town of an endless valley in the block of seed `bs`: from, to (m into the block). */
function endlessValley(b: Biome, bs: number): [number, number] | null {
  const r = stream(bs, ENDLESS_VALLEY_SALT);
  if (r() >= (VALLEY_PACE[b.id] ?? 0)) return null;
  const a = 960 + r() * 280;
  return [a, a + 1450 + r() * 650];
}

/** How much of an onsen valley sample i of an endless road is (0..1): all of it along the town, its hills rising
 *  and falling before and after. Known from the seed alone. */
export function valleyShare(f: Fullness | null | undefined, i: number): number {
  if (!f?.valley) return 0;
  const [a, e] = f.valley;
  return smoothstep(a - VALLEY_RAMP, a - 10, i) * smoothstep(e + VALLEY_RAMP, e + 10, i);
}

/** The fullness of block k of an endless road (samples [k*BLOCK, (k+1)*BLOCK)).
 *  A pure function of the seed and the block, so it streams. Shapes that run
 *  full at their ends are kept out, so blocks meet in the fringe.
 *  `room`: may a valley lie in the whole of [a, b) (no biome change, no finish there)? */
export function endlessFullness(b: Biome, seed: number, k: number, room: (a: number, b: number) => boolean = () => false): Fullness | null {
  if (!b.family) return null;
  const bs = (seed ^ Math.imul(k + 1, 0x01000193)) >>> 0;
  const { compact: _c, crescendo: _cr, ...open } = b.pace ?? {};
  const from = k * ENDLESS_BLOCK;
  const town = endlessValley(b, bs);
  if (town && room(from, from + ENDLESS_BLOCK)) {
    const density = curve('onsen', bs, from, from + ENDLESS_BLOCK, town);
    const list = districts(b, bs, from, density, 'onsen');
    if (list.length) return { shape: 'onsen', from, density, districts: list, valley: [list[0].from, list[list.length - 1].to] };
  }
  const shape = weighted(stream(bs, ENDLESS_SALT), open) ?? 'pearls';
  const density = curve(shape, bs, from, from + ENDLESS_BLOCK);
  return { shape, from, density, districts: districts(b, bs, from, density, shape) };
}
