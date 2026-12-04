// Twistiness and elevation levels: what each level asks of the road generator,
// and how a built road is rated against the same scales.
//
// A road with `Levels` uses the rated generator; one without is built exactly
// as before levels existed, which is how PREVIOUS ROADS stays reversible.

export type Level = 1 | 2 | 3 | 4 | 5;

/** How tight the hairpins are: a mix that suits the level, or all one width. */
export type HairpinStyle = 'mixed' | 'open' | 'regular' | 'tight';

export interface Levels {
  twist: Level;
  hills: Level;
  hairpins: HairpinStyle;
}

export interface TwistLevel {
  name: string;
  blurb: string;
  /** Rated this level up to this much turning (degrees per km). */
  upTo: number;
  /** What the generator aims for (degrees per km). */
  target: number;
  /** The generator's underlying twist, 0..1. */
  twist: number;
  /** Multipliers on straight lengths, and on the chance of a long one. */
  straight: number;
  long: number;
  /** Multiplier on how far ordinary corners turn. */
  angle: number;
  /** How much each kind of section is favoured. */
  sections: { fast: number; flowing: number; technical: number; mixed: number };
  /** Hairpins: share multiplier and a floor in every section. */
  hairpin: number;
  floor: number;
  /** Mix of open, regular and tight hairpins when the style is 'mixed'. */
  mix: [number, number, number];
  /** Acute turns: share multiplier. */
  acute: number;
  /** Hairpin-pair moments: odds multiplier. */
  zed: number;
}

export const TWIST_LEVELS: Record<Level, TwistLevel> = {
  1: { name: 'FAST', blurb: 'long straights and sweepers, a rare open hairpin', upTo: 260, target: 205, twist: 0.08, straight: 1.6, long: 1.7, angle: 0.8, sections: { fast: 2.6, flowing: 1, technical: 0.12, mixed: 0.5 }, hairpin: 0.25, floor: 0.01, mix: [0.85, 0.15, 0], acute: 0.2, zed: 0.1 },
  2: { name: 'FLOWING', blurb: 'quick, linked bends with room between them', upTo: 350, target: 305, twist: 0.3, straight: 1.2, long: 1.2, angle: 0.92, sections: { fast: 1.3, flowing: 1.8, technical: 0.4, mixed: 0.9 }, hairpin: 0.6, floor: 0.03, mix: [0.6, 0.35, 0.05], acute: 0.5, zed: 0.4 },
  3: { name: 'MIXED', blurb: 'a bit of everything', upTo: 450, target: 400, twist: 0.5, straight: 1, long: 1, angle: 1, sections: { fast: 1, flowing: 1, technical: 1, mixed: 1.2 }, hairpin: 1.1, floor: 0.12, mix: [0.35, 0.45, 0.2], acute: 1, zed: 1 },
  4: { name: 'TWISTY', blurb: 'short straights, slow corners, hairpins and acute turns', upTo: 570, target: 505, twist: 0.74, straight: 0.75, long: 0.55, angle: 1.1, sections: { fast: 0.5, flowing: 1, technical: 1.9, mixed: 1 }, hairpin: 1.8, floor: 0.32, mix: [0.25, 0.45, 0.3], acute: 1.4, zed: 1.6 },
  5: { name: 'SERPENTINE', blurb: 'never straight for long: hairpin after acute after chicane', upTo: Infinity, target: 650, twist: 0.95, straight: 0.55, long: 0.2, angle: 1.2, sections: { fast: 0.18, flowing: 0.7, technical: 3, mixed: 0.8 }, hairpin: 2.6, floor: 0.75, mix: [0.2, 0.4, 0.4], acute: 1.9, zed: 2.2 },
};

export interface HillLevel {
  name: string;
  blurb: string;
  /** Rated this level up to this much climbing plus falling (metres per km). */
  upTo: number;
  target: number;
  /** The generator's underlying elevation, 0..1. */
  elevation: number;
}

export const HILL_LEVELS: Record<Level, HillLevel> = {
  1: { name: 'FLAT', blurb: 'barely rises', upTo: 23, target: 15, elevation: 0.12 },
  2: { name: 'ROLLING', blurb: 'gentle rises and dips', upTo: 48, target: 35, elevation: 0.38 },
  3: { name: 'HILLY', blurb: 'real climbs and descents, crests that matter', upTo: 84, target: 69, elevation: 0.62 },
  4: { name: 'MOUNTAIN', blurb: 'steep climbs, fast drops, jumps and big views', upTo: 126, target: 108, elevation: 0.82 },
  5: { name: 'EXTREME', blurb: 'walls of road: high passes, huge jumps, plunging descents', upTo: Infinity, target: 150, elevation: 1 },
};

export const LEVELS: Level[] = [1, 2, 3, 4, 5];

export const HAIRPIN_STYLES: HairpinStyle[] = ['mixed', 'open', 'regular', 'tight'];
export const HAIRPIN_LABEL: Record<HairpinStyle, string> = { mixed: 'MIXED', open: 'OPEN (WIDE)', regular: 'REGULAR', tight: 'TIGHT' };

export const twistLabel = (l: Level) => `T${l} ${TWIST_LEVELS[l].name}`;
export const hillLabel = (l: Level) => `E${l} ${HILL_LEVELS[l].name}`;

const levelFor = (value: number, table: Record<Level, { upTo: number }>): Level => LEVELS.find((l) => value < table[l].upTo) ?? 5;
export const twistLevelFor = (degPerKm: number) => levelFor(degPerKm, TWIST_LEVELS);
export const hillLevelFor = (metresPerKm: number) => levelFor(metresPerKm, HILL_LEVELS);

/** "T2 (260–350°/km)" style range of a level. */
export function rangeLabel(table: Record<Level, { upTo: number }>, l: Level, unit: string): string {
  const u = unit === '°' ? unit : ` ${unit}`;
  if (l === 1) return `under ${table[1].upTo}${u}`;
  const from = table[(l - 1) as Level].upTo;
  return l === 5 ? `${from}+${u}` : `${from}–${table[l].upTo}${u}`;
}

/** Total turning of a road between samples a and b (1 m apart), in degrees per km. */
export function turningPerKm(dxs: ArrayLike<number>, dzs: ArrayLike<number>, a: number, b: number): number {
  let turn = 0;
  for (let i = a; i < b - 5; i += 5) {
    const j = i + 5;
    turn += Math.abs(Math.atan2(dxs[i] * dzs[j] - dzs[i] * dxs[j], dxs[i] * dxs[j] + dzs[i] * dzs[j]));
  }
  return (turn * (180 / Math.PI) * 1000) / Math.max(1, b - a);
}

/** Climbing plus falling between samples a and b, in metres per km. */
export function climbingPerKm(ys: ArrayLike<number>, a: number, b: number): number {
  let sum = 0;
  for (let i = a; i < b - 10; i += 10) sum += Math.abs(ys[i + 10] - ys[i]);
  return (sum * 1000) / Math.max(1, b - a);
}

export interface Rating {
  twist: Level;
  hills: Level;
  /** Degrees of turning per km. */
  turning: number;
  /** Metres of climbing plus falling per km. */
  climbing: number;
}

/** Rates a built road from start to finish. */
export function rateRoad(road: { dxs: ArrayLike<number>; dzs: ArrayLike<number>; ys: ArrayLike<number>; startIndex: number; finishIndex: number }): Rating {
  const turning = turningPerKm(road.dxs, road.dzs, road.startIndex, road.finishIndex);
  const climbing = climbingPerKm(road.ys, road.startIndex, road.finishIndex);
  return { twist: twistLevelFor(turning), hills: hillLevelFor(climbing), turning, climbing };
}

/** Compact form, e.g. "34t": twist 3, hills 4, tight hairpins. 0 means "not chosen". */
export function encodeLevels(l: { twist: number; hills: number; hairpins: HairpinStyle }): string {
  return `${l.twist}${l.hills}${l.hairpins[0]}`;
}

export function decodeLevels(s: string): { twist: number; hills: number; hairpins: HairpinStyle } {
  const level = (c: string) => Math.min(5, Math.max(0, Number(c) || 0));
  return { twist: level(s[0]), hills: level(s[1]), hairpins: HAIRPIN_STYLES.find((h) => h[0] === s[2]) ?? 'mixed' };
}
