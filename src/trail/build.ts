// The TRAIL BUILDER's choices (TrailBuild, types.ts): how they change a
// trail, and how they are written into share codes, ids and settings.
//
//  - STYLE: terrain, speed or mixed (style.ts), or CHANGING: the style turns
//    over every SECTION km (terrain, speed, mixed, terrain...) from the one
//    the seed rolls. A changing trail's land, relief and twist are the
//    landscape's own (as mixed); each section's jumps, whoops, rocks and
//    drops, its gates and the boulders, bushes and trees by its line follow
//    that section's style. (Rally's builder changes the landscape every so
//    many km the same way: LANDSCAPE CHANGES.)
//  - GATES fewer / more, GATE WIDTH tight / wide, ROAD less / more (more:
//    dirt road and two-track, less: open ground and washes), JUMPS fewer /
//    more (kickers, big jumps and whoops, and how close together), HILLS
//    gentle / steep (climb per km, steepest grade, small rolls and bumps).
//  - TIME OF DAY, WEATHER, SEASON and WEATHER CHANGES, as the rally's.
//
// Everything absent is AUTO / NORMAL, and builds exactly what the seed gives
// without it: the code below never touches a number unless a choice is made.
//
// Options code (after the share code, "TRAIL-4101-DESERT-6-S2G2J2"): a
// letter and a number per choice, in this order:
//   S style 1 terrain 2 speed 3 mixed · X style changes every n km ·
//   G gates · A gate width · R road · J jumps · H hills (0 less, 2 more:
//   A0 tight, A2 wide, H0 gentle, H2 steep) · T time · W weather · N season
//   (index into TIMES, WEATHERS, SEASONS) · V1 weather changes.
// The letters that change the route (S X G A R J H) also go into the trail's
// id, so its records and ghost are its own; the conditions do not (as a
// rally stage's record is the same whatever the weather).

import type { Season } from '../biomes';
import { clamp } from '../noise';
import { SEASONS, SEASON_LABEL } from '../seasons';
import { TIMES, TIME_LABEL, WEATHERS, WEATHER_LABEL } from '../weather';
import { trailStyleOf } from './style';
import type { StyleLook } from './style';
import type { JumpMix, KindMix, TrailBiome, TrailBuild, TrailSpec, TrailStep, TrailStyle } from './types';

/** The styles a changing trail turns through, in order. */
export const SECTION_ORDER: TrailStyle[] = ['terrain', 'speed', 'mixed'];
/** Section lengths the builder offers (km). */
export const SECTION_KMS = [1, 2, 3, 5];

const STYLE_CODE: TrailStyle[] = ['terrain', 'speed', 'mixed'];
type StepKey = 'gates' | 'width' | 'road' | 'jumps' | 'hills';
const STEP_CODE: [string, StepKey][] = [
  ['G', 'gates'],
  ['A', 'width'],
  ['R', 'road'],
  ['J', 'jumps'],
  ['H', 'hills'],
];

/** A spec's choices that change its route ("S2G2"), '' with none. */
function shapeCode(style: TrailStyle | undefined, b: TrailBuild | undefined): string {
  let s = '';
  if (b?.sectionKm) s += `X${b.sectionKm}`;
  else if (style) s += `S${STYLE_CODE.indexOf(style) + 1}`;
  for (const [c, k] of STEP_CODE) if (b?.[k]) s += `${c}${b[k]! + 1}`;
  return s;
}

/** Every choice of a spec, as its options code ('' with none). */
export function trailOptsCode(spec: Pick<TrailSpec, 'style' | 'build'>): string {
  const b = spec.build;
  let s = shapeCode(spec.style, b);
  if (b?.time) s += `T${TIMES.indexOf(b.time)}`;
  if (b?.weather) s += `W${WEATHERS.indexOf(b.weather)}`;
  if (b?.season) s += `N${SEASONS.indexOf(b.season)}`;
  if (b?.changing) s += 'V1';
  return s;
}

/** The choices in an options code, or null if it is not one. */
export function parseOptsCode(code: string): { style?: TrailStyle; build: TrailBuild } | null {
  const text = code.toUpperCase();
  if (!/^([A-Z]\d+)*$/.test(text)) return null;
  const build: TrailBuild = {};
  let style: TrailStyle | undefined;
  for (const m of text.matchAll(/([A-Z])(\d+)/g)) {
    const v = Number(m[2]);
    const step = STEP_CODE.find(([c]) => c === m[1]);
    if (step) {
      if (v === 0 || v === 2) build[step[1]] = (v - 1) as TrailStep;
      else if (v !== 1) return null;
    } else if (m[1] === 'S') {
      if (!STYLE_CODE[v - 1]) return null;
      style = STYLE_CODE[v - 1];
    } else if (m[1] === 'X') {
      if (v < 1 || v > 20) return null;
      build.sectionKm = v;
    } else if (m[1] === 'T') {
      if (!TIMES[v]) return null;
      build.time = TIMES[v];
    } else if (m[1] === 'W') {
      if (!WEATHERS[v]) return null;
      build.weather = WEATHERS[v];
    } else if (m[1] === 'N') {
      if (!SEASONS[v]) return null;
      build.season = SEASONS[v] as Season;
    } else if (m[1] === 'V') build.changing = v === 1 || undefined;
    else return null;
  }
  if (build.sectionKm) style = undefined;
  if (!build.changing) delete build.changing;
  return { style, build };
}

/** `spec` with these choices made (nothing chosen: `spec` itself, unchanged).
 *  The route's choices go into its id (records and ghosts are per id). */
export function withTrailBuild(spec: TrailSpec, style: TrailStyle | undefined, build: TrailBuild): TrailSpec {
  const b: TrailBuild = {};
  for (const [k, v] of Object.entries(build) as [keyof TrailBuild, unknown][]) if (v !== undefined && v !== 0 && v !== false) (b as Record<string, unknown>)[k] = v;
  if (b.sectionKm) style = undefined;
  if (!style && !Object.keys(b).length) return spec;
  const out: TrailSpec = { ...spec };
  delete out.style;
  delete out.build;
  if (style) out.style = style;
  if (Object.keys(b).length) out.build = b;
  const shape = shapeCode(style, b);
  if (shape) out.id = `${spec.id}~${shape}`;
  return out;
}

// ---------------------------------------------------------------- what they change

/** Gates: spacing multiplier (fewer: farther apart). */
const GATE_GAP: Record<TrailStep, number> = { [-1]: 1.3, 1: 0.72 };
/** Gate width: multiplier, and on the narrowest a gate may get. */
const GATE_WIDTH: Record<TrailStep, number> = { [-1]: 0.78, 1: 1.35 };
const GATE_FLOOR: Record<TrailStep, number> = { [-1]: 0.85, 1: 1 };
/** Road: multipliers on the trail kinds' shares. */
const ROAD_MIX: Record<TrailStep, Required<KindMix>> = {
  [-1]: { dirtRoad: 0.3, twoTrack: 0.5, singleLane: 0.7, open: 1.5, wash: 1.3 },
  1: { dirtRoad: 5, twoTrack: 2.2, singleLane: 1, open: 0.55, wash: 0.8 },
};
/** Jumps: multiplier on kickers, big jumps and whoops, and on how far apart. */
const JUMP_RATE: Record<TrailStep, number> = { [-1]: 0.35, 1: 2.2 };
const JUMP_APART: Record<TrailStep, number> = { [-1]: 1.6, 1: 0.65 };
/** Hills. Over open ground the trail is the land itself, so steeper land
 *  is steeper sideways too, and past a terrain trail's relief the buggy rolls
 *  on the side slopes or stalls on the pitches (trail-bench builder). So
 *  STEEP lifts the land toward a terrain trail's (never lowering it), and
 *  never past STEEP_MAX metres of climb per km, the alpine terrain trails'
 *  (it adds nothing there); GENTLE lowers it to under a speed trail's (never
 *  raising it). Climb per km and added to the steepest grade, from the
 *  landscape's own; the small rolls and gullies. */
const STEEP = { climb: 1.4, grade: 0.05, micro: 1.35, gully: 1.6 };
const STEEP_MAX = 160;
const GENTLE = { climb: 0.55, grade: -0.06, micro: 0.5, gully: 0.35 };

/** The landscape as the choices meet it: its trail kinds, relief and jumps.
 *  (After the style, styledBiome.) */
export function builtBiome(tb: TrailBiome, b: TrailBuild | undefined, own: TrailBiome = tb): TrailBiome {
  if (!b || !(b.road || b.hills || b.jumps)) return tb;
  const out = { ...tb };
  if (b.road) {
    const m = ROAD_MIX[b.road];
    const kinds: KindMix = {};
    for (const [k, v] of Object.entries(tb.kinds) as [keyof KindMix, number][]) kinds[k] = v * m[k];
    out.kinds = kinds;
  }
  if (b.hills) {
    const h = b.hills > 0 ? STEEP : GENTLE;
    const pick = b.hills > 0 ? Math.max : Math.min;
    const climb = b.hills > 0 ? Math.min(own.relief.climb * h.climb, STEEP_MAX) : own.relief.climb * h.climb;
    out.relief = { climb: pick(tb.relief.climb, climb), grade: clamp(pick(tb.relief.grade, own.relief.grade + h.grade), 0.12, 0.36) };
  }
  if (b.jumps) out.jumps = builtJumps(tb.jumps, b);
  return out;
}

/** A jump mix as the choices meet it. */
export function builtJumps(j: JumpMix, b: TrailBuild | undefined): JumpMix {
  if (!b?.jumps) return j;
  const k = JUMP_RATE[b.jumps];
  return { ...j, whoops: j.whoops * k, kickers: j.kickers * k, bigJumps: j.bigJumps * k };
}

/** A style's look as the choices meet it (gate spacing and width, jumps apart, small relief). */
export function builtLook(look: StyleLook, b: TrailBuild | undefined): StyleLook {
  if (!b || !(b.gates || b.width || b.jumps || b.hills)) return look;
  const out = { ...look };
  if (b.gates) out.gateGap = look.gateGap * GATE_GAP[b.gates];
  if (b.width) out.gateHalf = look.gateHalf * GATE_WIDTH[b.width];
  if (b.jumps) out.apart = look.apart * JUMP_APART[b.jumps];
  if (b.hills) {
    const h = b.hills > 0 ? STEEP : GENTLE;
    const pick = b.hills > 0 ? Math.max : Math.min;
    out.micro = pick(look.micro, h.micro);
    out.gully = pick(look.gully, h.gully);
  }
  return out;
}

/** Multiplier on the narrowest gate (tight gates: a little under the usual floor). */
export function gateFloorScale(b: TrailBuild | undefined): number {
  return b?.width ? GATE_FLOOR[b.width] : 1;
}

/** Multiplier on the farthest two gates may stand apart (more gates: nearer). */
export function gateMaxScale(b: TrailBuild | undefined): number {
  return b?.gates ? Math.min(1, GATE_GAP[b.gates]) : 1;
}

/** A changing trail's first section: the style an unstyled trail of its seed rolls. */
function firstSection(seed: number): number {
  return SECTION_ORDER.indexOf(trailStyleOf({ seed }));
}

/** The style of section `k` (0 first) of a changing trail. */
export function sectionStyle(seed: number, k: number): TrailStyle {
  return SECTION_ORDER[(firstSection(seed) + k) % SECTION_ORDER.length];
}

// ---------------------------------------------------------------- menu text

export const STEP_LABEL: Record<StepKey, [string, string, string]> = {
  gates: ['FEWER', 'NORMAL', 'MORE'],
  width: ['TIGHT', 'NORMAL', 'WIDE'],
  road: ['LESS', 'NORMAL', 'MORE'],
  jumps: ['FEWER', 'NORMAL', 'MORE'],
  hills: ['GENTLE', 'NORMAL', 'STEEP'],
};

/** "TERRAIN → SPEED → MIXED, EVERY 2 KM" for a changing trail. */
export function sectionsText(seed: number, km: number): string {
  const f = firstSection(seed);
  return `${[0, 1, 2].map((k) => SECTION_ORDER[(f + k) % 3].toUpperCase()).join(' → ')} · EVERY ${km} KM`;
}

/** Short words for the choices made ("MORE JUMPS · TIGHT GATES · NIGHT"), '' with none. */
export function buildText(b: TrailBuild | undefined): string {
  if (!b) return '';
  const w: string[] = [];
  if (b.gates) w.push(`${STEP_LABEL.gates[b.gates + 1]} GATES`);
  if (b.width) w.push(`${STEP_LABEL.width[b.width + 1]} GATES`);
  if (b.road) w.push(`${STEP_LABEL.road[b.road + 1]} ROAD`);
  if (b.jumps) w.push(`${STEP_LABEL.jumps[b.jumps + 1]} JUMPS`);
  if (b.hills) w.push(b.hills < 0 ? 'GENTLE GROUND' : 'STEEP GROUND');
  if (b.time) w.push(TIME_LABEL[b.time]);
  if (b.weather) w.push(WEATHER_LABEL[b.weather]);
  if (b.season) w.push(SEASON_LABEL[b.season]);
  if (b.changing) w.push('WEATHER CHANGES');
  return w.join(' · ');
}
