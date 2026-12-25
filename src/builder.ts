// The stage builder: a seed plus the things the player chose about the stage.
//
// Every choice is AUTO (the seed decides) or a value. The choices are kept as
// a short code of letters and numbers ("L65J4V1"), so a built stage is
// `<seed>+<code>`: as easy to share as a seed, and the same every time. The
// stage's id is `seed:<seed>+<code>`, so its records are kept apart from the
// seed's own stage.
//
// GENERATE looks through many seeds for one that already rolls most of the
// choices, then only the rest are forced: the stage stays as much "the seed's
// own" as it can, and its code stays short.

import { BIOMES, ERA } from './biomes';
import type { PaceShape, Season } from './biomes';
import type { RoadKind } from './features';
import { SITE_KINDS } from './sites';
import type { SiteKind } from './siteTypes';
import { clamp, mulberry32, stream } from './noise';
import { SEASONS, SEASON_LABEL } from './seasons';
import type { TrackSpec } from './stage';
// (A cycle: tracks.ts builds custom stages with buildSpec. Only called later.)
import { specFromSeed as fromSeed } from './tracks';

/** Shortest and longest stage the builder makes, in km. */
export const MIN_KM = 1;
export const MAX_KM = 12;

export interface Option {
  /** Stored in the code (whole numbers only). */
  v: number;
  label: string;
}

export interface Param {
  /** One capital letter in the code. */
  code: string;
  label: string;
  group: string;
  /** Short explanation shown under the builder's summary when selected. */
  hint: string;
  options: Option[];
  /** Puts the choice into the spec (the spec is a copy, change it freely). */
  apply: (s: TrackSpec, v: number) => void;
  /** What the built stage has, for AUTO rows ("AUTO · 3.4 KM"). */
  show: (s: TrackSpec) => string;
  /** The landscapes it is for (left out: all), and of its values those one landscape has. */
  lands?: readonly string[];
  has?: (land: string, v: number) => boolean;
}

/** A build: param code letter → chosen value. Missing = AUTO. */
export type Build = Record<string, number>;

const yesNo = (s: boolean) => (s ? 'YES' : 'NO');
const onOff: Option[] = [{ v: 0, label: 'NO' }, { v: 1, label: 'YES' }];
const counts = (n: number): Option[] => Array.from({ length: n + 1 }, (_, i) => ({ v: i, label: i ? String(i) : 'NONE' }));
const lengths: Option[] = Array.from({ length: (MAX_KM - MIN_KM) * 2 + 1 }, (_, i) => {
  const km = MIN_KM + i / 2;
  return { v: Math.round(km * 10), label: `${km.toFixed(1)} KM` };
});
const levelOf = (x: number, cuts: number[]) => cuts.filter((c) => x >= c).length;

/** Climb per km for the climb choices (m). */
const CLIMB: Record<number, number> = { 0: 0, 1: 30, 2: -30, 3: 70, 4: -70 };
const WIDTHS: Record<number, [number, number]> = { 1: [2.7, 3.1], 2: [3.15, 3.7], 3: [3.7, 4.3] };
const SURFACES: Record<number, RoadKind[] | null> = { 0: null, 1: ['gravel'], 2: ['tarmac'], 3: ['sand'], 4: ['gravel', 'tarmac', 'gravel'], 5: ['tarmac', 'gravel', 'tarmac'] };

/** The onsen valley's letter (H for hot spring). */
const ONSEN_CODE = 'H';
const ONSEN_SALT = 0x3f84d5b5;
/** The landscapes that can have one. */
const ONSEN_LANDS = ['sakura', 'touge'];

/** How much of the road runs through works, and which kinds go together under one name. */
const WORKS_CODE = 'N';
const KINDS_CODE = 'T';
const WORKS_SALT = 0x2b7c91e3;
const WORKS_SHARE: Record<number, number> = { 1: 0.5, 2: 0.72, 3: 0.92 };
const WORKS_KINDS: { v: number; label: string; kinds: SiteKind[] }[] = [
  { v: 1, label: 'QUARRIES', kinds: ['quarry'] },
  { v: 2, label: 'HEAVY INDUSTRY', kinds: ['steelworks', 'foundry', 'power', 'cement'] },
  { v: 3, label: 'FACTORIES & MILLS', kinds: ['brickworks', 'mill', 'sawmill', 'modern'] },
  { v: 4, label: 'YARDS & RUINS', kinds: ['warehouse', 'scrapyard', 'railyard', 'ruin'] },
  { v: 5, label: 'CONTAINER TERMINALS', kinds: ['terminal'] },
  { v: 6, label: 'DRY DOCKS', kinds: ['drydock'] },
  { v: 7, label: 'FERRIES', kinds: ['ship'] },
  { v: 8, label: 'OLD BRICK QUAYS', kinds: ['brickquay'] },
];
const WORKS_LANDS = Object.keys(SITE_KINDS);
/** (Inland the land's own four groups, by the sea what stands on a quay, and the inland ones built there too.) */
const kindsThere = (land: string, v: number): SiteKind[] => {
  const kinds = WORKS_KINDS.find((o) => o.v === v)?.kinds ?? [];
  return kinds.filter((k) => SITE_KINDS[land]?.some(([q]) => q === k));
};
const groupThere = (land: string, v: number): boolean => kindsThere(land, v).length > 0 && (land !== 'docks' || v > 4);

export const PARAMS: Param[] = [
  // ---- where
  {
    code: 'B', label: 'LANDSCAPE', group: 'WHERE', hint: 'the land the stage runs through',
    options: BIOMES.map((b, i) => ({ v: i, label: b.name.toUpperCase() })),
    apply: () => {}, // picked when the seed is rolled (see buildSpec)
    show: (s) => (BIOMES.find((b) => b.id === s.biome)?.name ?? s.biome).toUpperCase(),
  },
  {
    code: 'S', label: 'SEASON', group: 'WHERE', hint: 'leaves, snow and the color of the land',
    options: SEASONS.map((x, i) => ({ v: i, label: SEASON_LABEL[x] })),
    apply: () => {},
    show: (s) => SEASON_LABEL[s.season],
  },
  // ---- route
  {
    code: 'L', label: 'LENGTH', group: 'ROUTE', hint: `${MIN_KM}–${MAX_KM} km · long stages take a moment longer to build`,
    options: lengths,
    apply: (s, v) => {
      const m = clamp(v * 100, MIN_KM * 1000, MAX_KM * 1000);
      // Climbs and descents are per km: keep the same gradient on a longer road.
      s.climb = Math.round((s.climb * m) / s.length);
      s.length = m;
      if (m < 2800) delete s.crossings;
    },
    show: (s) => `${(s.length / 1000).toFixed(1)} KM`,
  },
  {
    code: 'C', label: 'CLIMB', group: 'ROUTE', hint: 'height gained or lost from start to finish',
    options: [{ v: 0, label: 'LEVEL' }, { v: 1, label: 'UPHILL' }, { v: 2, label: 'DOWNHILL' }, { v: 3, label: 'STEEP UPHILL' }, { v: 4, label: 'STEEP DOWNHILL' }],
    apply: (s, v) => {
      s.climb = Math.round((CLIMB[v] * s.length) / 1000);
      if (v === 0) delete s.reverse;
    },
    show: (s) => `${s.climb > 0 ? '+' : ''}${s.climb} M`,
  },
  {
    code: 'W', label: 'ROAD WIDTH', group: 'ROUTE', hint: 'narrow lanes or wide roads',
    options: [{ v: 1, label: 'NARROW' }, { v: 2, label: 'MEDIUM' }, { v: 3, label: 'WIDE' }],
    apply: (s, v) => (s.width = [...WIDTHS[v]] as [number, number]),
    show: (s) => `${['NARROW', 'MEDIUM', 'WIDE'][levelOf((s.width[0] + s.width[1]) / 2, [3.15, 3.7])]} · ${(s.width[0] * 2).toFixed(1)}–${(s.width[1] * 2).toFixed(1)} M`,
  },
  {
    code: 'M', label: 'WIDTH CHANGES', group: 'ROUTE', hint: 'how much the width changes along the road: HIGH has wide open sections and tight narrow squeezes',
    options: [{ v: 0, label: 'NONE' }, { v: 1, label: 'LOW' }, { v: 2, label: 'MEDIUM' }, { v: 3, label: 'HIGH' }],
    apply: (s, v) => {
      const mid = (s.width[0] + s.width[1]) / 2;
      const spread = [0.05, 0.2, 0.45, 0.85][v];
      s.width = [Math.max(2.4, mid - spread), Math.min(5, mid + spread)];
    },
    show: (s) => ['NONE', 'LOW', 'MEDIUM', 'HIGH'][levelOf(s.width[1] - s.width[0], [0.25, 0.65, 1.3])],
  },
  {
    code: 'U', label: 'SURFACE', group: 'ROUTE', hint: 'what the road is made of (snow covers everything alike)',
    options: [{ v: 0, label: "THE LAND'S OWN" }, { v: 1, label: 'GRAVEL' }, { v: 2, label: 'TARMAC' }, { v: 3, label: 'SAND' }, { v: 4, label: 'GRAVEL · TARMAC · GRAVEL' }, { v: 5, label: 'TARMAC · GRAVEL · TARMAC' }],
    apply: (s, v) => {
      const kinds = SURFACES[v];
      if (!kinds) delete s.surfaces;
      else s.surfaces = kinds.map((k, i) => [i === 0 ? 0 : i === 1 ? 0.34 : 0.68, k]);
    },
    show: (s) => (s.surfaces ? [...new Set(s.surfaces.map(([, k]) => k.toUpperCase()))].join(' · ') : "THE LAND'S OWN"),
  },
  // ---- along the road
  {
    code: 'V', label: 'VILLAGE', group: 'ALONG THE ROAD', hint: 'a village the road runs through',
    options: onOff,
    apply: (s, v) => (s.town = v ? (s.town >= 0 ? s.town : 0.5) : -1),
    show: (s) => yesNo(s.town >= 0),
  },
  {
    code: 'F', label: 'FARMLAND', group: 'ALONG THE ROAD', hint: 'fields, fences and farmsteads',
    options: [{ v: 0, label: 'NONE' }, { v: 1, label: 'A LITTLE' }, { v: 2, label: 'SOME' }, { v: 3, label: 'LOTS' }],
    apply: (s, v) => (s.farms = [0, 0.25, 0.55, 0.9][v]),
    show: (s) => ['NONE', 'A LITTLE', 'SOME', 'LOTS'][levelOf(s.farms, [0.05, 0.4, 0.75])],
  },
  {
    code: 'R', label: 'BRIDGES', group: 'ALONG THE ROAD', hint: 'rivers to cross',
    options: counts(4),
    apply: (s, v) => (s.bridges = v),
    show: (s) => (s.bridges ? String(s.bridges) : 'NONE'),
  },
  {
    code: 'J', label: 'JUMPS', group: 'ALONG THE ROAD', hint: 'crests that throw the car in the air',
    options: counts(8),
    apply: (s, v) => (s.jumps = v),
    show: (s) => (s.jumps ? String(s.jumps) : 'NONE'),
  },
  {
    code: 'P', label: 'PUDDLES', group: 'ALONG THE ROAD', hint: 'mud pools, and standing water when the ground is wet',
    options: [{ v: 0, label: 'NONE' }, { v: 1, label: 'SOME' }, { v: 2, label: 'LOTS' }],
    apply: (s, v) => (s.puddles = [0, 0.5, 1][v]),
    show: (s) => ['NONE', 'SOME', 'LOTS'][levelOf(s.puddles, [0.05, 0.75])],
  },
  {
    code: 'D', label: 'DITCHES', group: 'ALONG THE ROAD', hint: 'how deep the roadside ditches are',
    options: [{ v: 0, label: 'SHALLOW' }, { v: 1, label: 'MEDIUM' }, { v: 2, label: 'DEEP' }],
    apply: (s, v) => (s.ditch = [0.1, 0.5, 0.95][v]),
    show: (s) => ['SHALLOW', 'MEDIUM', 'DEEP'][levelOf(s.ditch, [0.33, 0.7])],
  },
  // ---- set pieces
  {
    code: 'G', label: 'SET PIECE ODDS', group: 'SET PIECES', hint: 'how often splashes, tunnels, arches, viaducts, crossovers and sights in the distance turn up (the rows below still decide each one)',
    options: [{ v: 1, label: 'MORE' }, { v: 2, label: 'LOTS' }],
    apply: (s, v) => {
      const p = v === 2 ? 0.8 : 0.45;
      const r = mulberry32(s.seed ^ 0x3243f6a8);
      const b = BIOMES.find((x) => x.id === s.biome);
      const snowy = !!b && (b.groundKind === 'snow' || (s.season === 'winter' && !b.tropical && b.groundKind !== 'sand'));
      // Every roll is made either way, so the others stay put when one is missing.
      const roll = [r(), r(), r(), r(), r(), r(), r(), r(), r()];
      if (roll[0] < p && !s.fords) s.fords = roll[8] < 0.4 ? 2 : 1;
      if (roll[1] < p * 0.8) s.tunnels = 1;
      if (roll[2] < p * 0.7 && !s.arches) s.arches = 1;
      if (roll[3] < p) s.viaducts = 1;
      if (roll[4] < p * 0.8 && s.length >= 2800 && !s.coast?.until && s.pace !== 'onsen') s.crossings = 1;
      if (roll[5] < p * 0.6) s.aqueducts = 1;
      if (roll[6] < p) s.hilltop = true;
      if (roll[7] < p && snowy && s.pace !== 'onsen' && s.elevation > 0.3) s.ski = 1;
    },
    show: () => 'NORMAL',
  },
  {
    code: 'O', label: 'WATER SPLASHES', group: 'SET PIECES', hint: 'streams that run across the road',
    options: [{ v: 0, label: 'NONE' }, { v: 1, label: '1' }, { v: 2, label: '2' }],
    apply: (s, v) => (v ? (s.fords = v) : delete s.fords),
    show: (s) => (s.fords ? String(s.fords) : 'NONE'),
  },
  {
    code: 'K', label: 'TUNNEL', group: 'SET PIECES', hint: 'through a hill (where the land is high enough)',
    options: onOff,
    apply: (s, v) => (v ? (s.tunnels = 1) : delete s.tunnels),
    show: (s) => yesNo(!!s.tunnels),
  },
  {
    code: 'A', label: 'ROCK ARCHES', group: 'SET PIECES', hint: 'natural arches over the road',
    options: [{ v: 0, label: 'NONE' }, { v: 1, label: '1' }, { v: 2, label: '2' }],
    apply: (s, v) => (v ? (s.arches = v) : delete s.arches),
    show: (s) => (s.arches ? String(s.arches) : 'NONE'),
  },
  {
    code: 'Y', label: 'VIADUCT', group: 'SET PIECES', hint: 'a long bridge over a broad valley',
    options: onOff,
    apply: (s, v) => (v ? (s.viaducts = 1) : delete s.viaducts),
    show: (s) => yesNo(!!s.viaducts),
  },
  {
    code: 'X', label: 'CROSSOVER', group: 'SET PIECES', hint: 'the road loops back over itself on a bridge (2.8 km or longer)',
    options: onOff,
    apply: (s, v) => (v && s.length >= 2800 && !s.coast?.until && s.pace !== 'onsen' ? (s.crossings = 1) : delete s.crossings),
    show: (s) => yesNo(!!s.crossings),
  },
  {
    code: 'Q', label: 'AQUEDUCT', group: 'IN THE DISTANCE', hint: 'a Roman aqueduct across a valley',
    options: onOff,
    apply: (s, v) => (v ? (s.aqueducts = 1) : delete s.aqueducts),
    show: (s) => yesNo(!!s.aqueducts),
  },
  {
    code: 'Z', label: 'HILLTOP TOWN', group: 'IN THE DISTANCE', hint: 'a walled town on a hill in view',
    options: onOff,
    apply: (s, v) => (v ? (s.hilltop = true) : delete s.hilltop),
    show: (s) => yesNo(!!s.hilltop),
  },
  {
    code: 'I', label: 'SKI RUN', group: 'IN THE DISTANCE', hint: 'a ski run and chairlift crossing the road (snowy, hilly stages)',
    options: onOff,
    apply: (s, v) => (v ? (s.ski = 1) : delete s.ski),
    show: (s) => yesNo(!!s.ski),
  },
  // ---- Japan. (New choices go last: the order of the others in a code stays as it is.)
  {
    code: ONSEN_CODE, label: 'ONSEN VALLEY', group: 'JAPAN', hint: 'a hot spring town in a wooded valley: narrow stone streets with a stream down the middle (Japanese landscapes)',
    options: onOff,
    apply: () => {}, // the seed is rolled with it (see buildSpec)
    show: (s) => yesNo(s.pace === 'onsen'),
  },
  // ---- industry
  {
    code: WORKS_CODE, label: 'WORKS', group: 'INDUSTRY', hint: 'how much of the road runs through quarries, factories and docks (industrial landscapes)',
    options: [{ v: 1, label: 'ABOUT HALF THE ROAD' }, { v: 2, label: 'MOST OF THE ROAD' }, { v: 3, label: 'NEARLY ALL THE ROAD' }],
    apply: (s, v) => {
      if (!SITE_KINDS[s.biome]) return;
      s.sites = WORKS_SHARE[v];
      s.worksWish ??= {};
    },
    show: (s) => (s.sites ? ['ABOUT HALF', 'MOST', 'NEARLY ALL'][levelOf(s.sites, [0.62, 0.84])] : 'NONE'),
    lands: WORKS_LANDS,
  },
  {
    code: KINDS_CODE, label: 'KIND OF WORKS', group: 'INDUSTRY', hint: 'mostly this kind, wherever there is room for it (industrial landscapes)',
    options: WORKS_KINDS.map(({ v, label }) => ({ v, label })),
    apply: (s, v) => {
      if (!groupThere(s.biome, v)) return;
      s.sites ??= WORKS_SHARE[2];
      s.worksWish = { kinds: kindsThere(s.biome, v) };
    },
    show: () => 'MIXED',
    lands: WORKS_LANDS,
    has: groupThere,
  },
];

/** The choices about works, for an endless road (endlessWorks.ts); its landscapes may change, so all kinds asked for count. */
export function worksWishOf(b: Build): { share?: number; kinds?: SiteKind[] } | undefined {
  const [n, t] = [b[WORKS_CODE], b[KINDS_CODE]];
  if (n === undefined && t === undefined) return undefined;
  return { ...(n === undefined ? {} : { share: WORKS_SHARE[n] }), ...(t === undefined ? {} : { kinds: WORKS_KINDS.find((o) => o.v === t)!.kinds }) };
}

/** The same choices as a code ("N2T1"), and back. */
export const worksCode = (b: Build): string => [WORKS_CODE, KINDS_CODE].filter((c) => b[c] !== undefined).map((c) => `${c}${b[c]}`).join('');

const byCode = new Map(PARAMS.map((p) => [p.code, p]));
/** The order choices are written in a code (and applied in). */
const ORDER = PARAMS.map((p) => p.code);

export function paramByCode(code: string): Param | undefined {
  return byCode.get(code);
}

/** Not a choice in the builder: the era of landscapes the seed rolls from
 *  (see newerBiome). Written last, and only when above 0, so codes without it
 *  (all made before newer landscapes) keep meaning the stage they always did. */
export const ERA_CODE = 'E';

export function encodeBuild(b: Build): string {
  const era = b[ERA_CODE] ? `${ERA_CODE}${b[ERA_CODE]}` : '';
  return ORDER.filter((c) => b[c] !== undefined).map((c) => `${c}${b[c]}`).join('') + era;
}

/** The choices of a build, without its era. */
export function choicesOf(b: Build): Build {
  const { [ERA_CODE]: _, ...rest } = b;
  return rest;
}

/** A build that rolls its seed with the newest landscapes. */
export function withEra(b: Build): Build {
  return ERA ? { ...choicesOf(b), [ERA_CODE]: ERA } : choicesOf(b);
}

/** Reads a code; letters it doesn't know and values out of range are left out. */
export function decodeBuild(code: string): Build {
  const out: Build = {};
  for (const [, c, n] of code.toUpperCase().matchAll(/([A-Z])(\d+)/g)) {
    const p = byCode.get(c);
    const v = Number(n);
    if (p && p.options.some((o) => o.v === v)) out[c] = v;
    else if (c === ERA_CODE && v >= 1 && v <= ERA) out[c] = v;
  }
  return out;
}

/** The stage of a seed with a build's choices made. */
export function buildSpec(seed: number, b: Build): TrackSpec {
  const force: { biome?: string; season?: Season; pace?: PaceShape } = {};
  if (b.B !== undefined) force.biome = BIOMES[b.B]?.id;
  if (b[ONSEN_CODE] !== undefined) {
    // An onsen valley without a landscape chosen: the seed's own if it can have one, else one that can.
    const land = force.biome ?? fromSeed(seed, {}, b[ERA_CODE] ?? 0).biome;
    if (b[ONSEN_CODE] === 1) {
      if (!force.biome && !ONSEN_LANDS.includes(land)) force.biome = ONSEN_LANDS[seed % ONSEN_LANDS.length];
      if (ONSEN_LANDS.includes(force.biome ?? land)) force.pace = 'onsen';
    } else if (ONSEN_LANDS.includes(land) && fromSeed(seed, { biome: force.biome }, b[ERA_CODE] ?? 0).pace === 'onsen') force.pace = 'pearls';
  }
  if (b.S !== undefined) force.season = SEASONS[b.S];
  const s = fromSeed(seed, force, b[ERA_CODE] ?? 0);
  for (const c of ORDER) if (b[c] !== undefined && c !== 'B' && c !== 'S' && c !== ONSEN_CODE) byCode.get(c)!.apply(s, b[c]);
  const code = encodeBuild(b);
  if (code) s.id = `seed:${s.seed}+${code}`;
  if (encodeBuild(choicesOf(b))) s.name = `${s.name} · custom`;
  return s;
}

/** A copy of a spec with one choice made in it. */
function withChoice(s: TrackSpec, c: string, v: number): TrackSpec {
  const out = structuredClone(s);
  byCode.get(c)!.apply(out, v);
  return out;
}

const sameStage = (a: TrackSpec, b: TrackSpec) => JSON.stringify({ ...a, id: '', name: '' }) === JSON.stringify({ ...b, id: '', name: '' });

/** The build with only the choices that change this seed's stage: what is
 *  left after the seed's own rolls already gave the rest. */
export function trimBuild(seed: number, b: Build): Build {
  const full = buildSpec(seed, b);
  const out: Build = { ...b };
  for (const c of [...ORDER, ERA_CODE]) {
    if (out[c] === undefined) continue;
    const without = { ...out };
    delete without[c];
    if (sameStage(buildSpec(seed, without), full)) delete out[c];
  }
  return out;
}

/**
 * A seed whose own stage is closest to the build: of `tries` random seeds,
 * the one that leaves the fewest choices to force (landscape and season
 * count most, being what the seed decides first).
 */
export function findSeed(b: Build, tries = 2500, rand: () => number = Math.random): number {
  const wanted = ORDER.filter((c) => b[c] !== undefined);
  if (!wanted.length) return Math.floor(rand() * 1e6);
  const era = b[ERA_CODE] ?? 0;
  const weight = (c: string) => (c === 'B' || c === 'S' || c === ONSEN_CODE ? 4 : 1);
  let best = 0;
  let bestScore = -1;
  for (let k = 0; k < tries; k++) {
    const seed = Math.floor(rand() * 1e6);
    const own = fromSeed(seed, {}, era);
    let score = 0;
    // Does the seed's own stage already have it? (Making the choice changes nothing.)
    for (const c of wanted) {
      if (c === 'B' ? own.biome === BIOMES[b.B]?.id : c === 'S' ? own.season === SEASONS[b.S] : c === ONSEN_CODE ? (own.pace === 'onsen') === (b[c] === 1) : sameStage(withChoice(own, c, b[c]), own)) score += weight(c);
    }
    if (score > bestScore) {
      bestScore = score;
      best = seed;
      if (score === wanted.reduce((a, c) => a + weight(c), 0)) break;
    }
  }
  return best;
}

/** `<seed>` or `<seed>+<code>`, with `~<levels>` after it if levels were chosen. */
export function shareCode(seed: number, b: Build, levels?: string): string {
  const code = encodeBuild(b);
  return `${seed}${code ? `+${code}` : ''}${levels ? `~${levels}` : ''}`;
}

/** Reads what a player typed: a seed, a shared code, or a stage id. Null if it isn't one. */
export function parseShareCode(text: string): { seed: number; build: Build; levels?: string } | null {
  const t = text.trim().replace(/^seed:/i, '').replace(/\s+/g, '');
  const m = /^(\d+)(?:[+-]([A-Za-z0-9]*))?(?:~([0-5]{2}[mortMORT]?))?$/.exec(t);
  if (!m) return null;
  const seed = Number(m[1]) % 2 ** 31;
  return { seed, build: decodeBuild(m[2] ?? ''), levels: m[3]?.toLowerCase() };
}

/** A few random choices, for SURPRISE ME. */
export function randomBuild(seed: number): Build {
  const r = mulberry32(seed ^ 0x1b873593);
  const out: Build = {};
  for (const p of PARAMS) {
    // (Its own roll: the other choices of a surprise stay as they were.)
    if (p.code === ONSEN_CODE) {
      if (out.B !== undefined && ONSEN_LANDS.includes(BIOMES[out.B].id) && stream(seed, ONSEN_SALT)() < 0.3) out[ONSEN_CODE] = 1;
      continue;
    }
    if (p.code === WORKS_CODE || p.code === KINDS_CODE) {
      const land = out.B === undefined ? '' : BIOMES[out.B].id;
      if (!SITE_KINDS[land]) continue;
      const q = stream(seed, WORKS_SALT + (p.code === KINDS_CODE ? 1 : 0));
      const l = p.options.filter((o) => !p.has || p.has(land, o.v));
      if (q() < 0.35) out[p.code] = l[Math.floor(q() * l.length)].v;
      continue;
    }
    if (r() < (p.code === 'L' ? 0.6 : 0.3)) out[p.code] = p.options[Math.floor(r() * p.options.length)].v;
  }
  return out;
}
