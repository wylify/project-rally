// The shape of the road: what comes next after the current piece of road.
//
// A road is built from pieces: a straight, then a group of corners (one
// corner, an S-bend, a chicane, esses, a fast corner into a slow one...). Each
// corner is a curvature profile rather than a plain arc: it eases in and out,
// may tighten or open, may have two apexes, and wavers a little so it looks
// laid onto the land rather than drawn with compasses.
//
// The stage is split into sections (fast, flowing, technical, mixed, village)
// whose order and mix the seed picks, so two stages of the same twistiness
// still drive quite differently. Both the fixed stages and the endless road
// use this.

import { clamp, lerp, mulberry32, smoothstep } from './noise';
import { TWIST_LEVELS } from './levels';
import type { Levels, TwistLevel } from './levels';

/** Corner grade: 6 (barely a bend) .. 1 (very sharp), plus square and hairpin.
 *  Rated roads also have acute turns and open ('hpo') and tight ('hpt') hairpins. */
export type Grade = 1 | 2 | 3 | 4 | 5 | 6 | 'sq' | 'hp' | 'ac' | 'hpo' | 'hpt';
export type CornerShape = 'tightens' | 'opens' | 'square' | 'hairpin' | 'acute' | 'double';
/** A hairpin wider or tighter than usual. */
export type Bend = 'open' | 'tight';
const HAIRPINS: Grade[] = ['hp', 'hpo', 'hpt'];
const isHairpin = (g: Grade) => HAIRPINS.includes(g);

export interface PlannedCorner {
  /** Offset from the start of the piece (samples, 1 m apart). */
  at: number;
  length: number;
  /** Turn direction in heading terms (+1: heading increases). */
  dir: 1 | -1;
  /** Severity at the tightest point, 1 .. 6. */
  severity: number;
  /** For a corner that tightens: the severity it starts at. */
  entry?: number;
  shape?: CornerShape;
  /** For a hairpin: open or tight (unset: regular). */
  bend?: Bend;
  long?: boolean;
  /** A crest just before it hides the entry. */
  crest?: boolean;
  /** Followed straight away by the next corner. */
  into?: boolean;
  /** Part of a signature moment: crowds gather here. */
  moment?: boolean;
  /** Extra words for the call, e.g. "FLAT". */
  call?: string;
}

/** Something on a piece's straight: a jump, or a crest of a run of them. */
export interface PlannedEvent {
  at: number;
  kind: 'jump' | 'crest';
  /** Crest height (m). */
  h?: number;
  call?: string;
}

export interface Piece {
  /** Heading change for each 1 m step. */
  curv: number[];
  corners: PlannedCorner[];
  events: PlannedEvent[];
  /** The signature moment this piece is, if any. */
  moment?: MomentKind;
}

/** `yard` and `machi` only come from a `dense` hook (era-2 landscapes):
 *  the road through an industrial district, and through a dense town. */
export type SectionKind = 'fast' | 'flowing' | 'technical' | 'mixed' | 'village' | 'calm' | 'yard' | 'machi';

/**
 * Signature moments: the bits of a stage players remember.
 * - longHairpin: a long straight flat out, then a hairpin at the end of it
 * - flatSweeper: a long fast curve, flat out if you dare
 * - rhythm: a run of matching linked corners that flows if driven well
 * - blindCrest: over a crest straight into a sharp corner
 * - zHairpins: two hairpins one after the other, a Z down the hill
 * - jumpCorner: a jump that lands you right into a corner
 * - rollercoaster: a straight over a run of crests, the car going light
 * - spiral: a long corner that keeps tightening
 */
export type MomentKind = 'longHairpin' | 'flatSweeper' | 'rhythm' | 'blindCrest' | 'zHairpins' | 'jumpCorner' | 'rollercoaster' | 'spiral';

interface Section {
  from: number;
  to: number;
  kind: SectionKind;
}

export interface PlanOptions {
  /** 0 = long straights and fast sweepers, 1 = tight and twisty. */
  twist: number;
  /** 0 = flat, 1 = mountain. */
  elevation: number;
  /** Sample range [a, b] the village street should cover. */
  village?: [number, number] | null;
  /** Length of the stage (samples); unset for an endless road. */
  length?: number;
  /** Where along it the stage proper starts. */
  start?: number;
  /** Twistiness, elevation and hairpin width the road is built to. */
  levels: Levels;
  /** Era-2 landscapes: the section a full part of the road must be (from its
   *  district), or null to pick as usual. Unset: never asked. */
  dense?: (pos: number) => SectionKind | null;
  /** Rated stages only, 0..1: on a try after one that turned more than its level asks, a district's
   *  road gives some of its own turns up (longer straights, fewer squares and hairpins). 0: never. */
  give?: number;
  /** Old-town: an all-town stage's onsen street asks for the road to turn back on itself here once
   *  (a straight up one bank of its hot stream, a hairpin over it, a straight back down the other).
   *  Unset (every other road): never asked, nothing drawn. */
  turnBack?: (pos: number) => boolean;
}

type Weights = Partial<Record<Grade, number>>;
type Group = 'single' | 'sbend' | 'chicane' | 'into' | 'esses';

interface SectionStyle {
  grades: Weights;
  /** Median length of an ordinary straight (m). */
  straight: number;
  /** Chance a straight is a long one (200 - 600 m). */
  long: number;
  groups: Partial<Record<Group, number>>;
}

const STYLES: Record<SectionKind, SectionStyle> = {
  fast: { grades: { 6: 4, 5: 4, 4: 2.2, 3: 0.9, 2: 0.35, 1: 0.12, sq: 0.08, hp: 0.04 }, straight: 85, long: 0.2, groups: { single: 5, sbend: 1.4, into: 1.2, esses: 1.2, chicane: 0.2 } },
  flowing: { grades: { 6: 2, 5: 3, 4: 3.2, 3: 2.2, 2: 0.7, 1: 0.2, sq: 0.1, hp: 0.08 }, straight: 40, long: 0.07, groups: { single: 4, sbend: 2.5, into: 1.5, esses: 1.6, chicane: 0.4 } },
  technical: { grades: { 6: 0.4, 5: 1, 4: 2, 3: 3, 2: 3, 1: 2, sq: 0.6, hp: 0.8 }, straight: 22, long: 0.02, groups: { single: 4, sbend: 2, into: 2.2, esses: 0.6, chicane: 1.3 } },
  mixed: { grades: { 6: 1.6, 5: 1.8, 4: 2, 3: 2, 2: 1.4, 1: 0.7, sq: 0.35, hp: 0.3 }, straight: 55, long: 0.11, groups: { single: 5, sbend: 1.6, into: 1.6, esses: 1, chicane: 0.6 } },
  village: { grades: { sq: 4, 3: 1, 2: 1, 4: 0.5, 5: 0.4 }, straight: 55, long: 0, groups: { single: 1 } },
  // Through an industrial district: square turns between buildings, the odd
  // hairpin round a shed, short straights, a chicane through a gate.
  yard: { grades: { sq: 3.5, hp: 0.6, 2: 1.2, 3: 1, 4: 0.6, 5: 0.3 }, straight: 45, long: 0.04, groups: { single: 3, chicane: 1.2, into: 1.2, sbend: 0.6 } },
  // Through a dense town: junctions at right angles, gentle bends between.
  machi: { grades: { sq: 3, 3: 1.2, 2: 1, 4: 0.8, 5: 0.6 }, straight: 60, long: 0.02, groups: { single: 3, sbend: 0.8, into: 0.8 } },
  // A breather: open, easy road between the hard parts.
  calm: { grades: { 6: 4, 5: 3, 4: 1.2, 3: 0.3 }, straight: 75, long: 0.22, groups: { single: 5, esses: 1.2, sbend: 1 } },
};

/** Tightest radius and turn angle (degrees) of each grade. */
const GRADE: Record<Grade, { r: [number, number]; a: [number, number] }> = {
  6: { r: [150, 320], a: [8, 34] },
  5: { r: [95, 150], a: [12, 60] },
  4: { r: [60, 95], a: [18, 90] },
  3: { r: [38, 60], a: [25, 110] },
  2: { r: [24, 38], a: [35, 125] },
  1: { r: [16, 24], a: [45, 135] },
  sq: { r: [11, 16], a: [82, 98] },
  hp: { r: [10, 15], a: [150, 185] },
  // Rated roads only.
  ac: { r: [9.5, 13], a: [112, 142] },
  hpo: { r: [19, 28], a: [150, 182] },
  hpt: { r: [8, 9.5], a: [155, 172] },
};
/** A regular hairpin on a rated road (kept apart from the open and tight ones). */
const REGULAR_HAIRPIN: { r: [number, number]; a: [number, number] } = { r: [12, 16], a: [158, 182] };

/** Severity (1 .. 6) of a radius, the inverse of GRADE. */
export function severityOf(radius: number): number {
  return radius < 24 ? 1 : radius < 38 ? 2 : radius < 60 ? 3 : radius < 95 ? 4 : radius < 150 ? 5 : 6;
}

const ORDER: Grade[] = [6, 5, 4, 3, 2, 1, 'sq', 'hp'];
type Force = { R?: number; A?: number; shape?: CornerShape; a?: number };

export class RoadPlanner {
  private rng: () => number;
  private secRng: () => number;
  private sections: Section[] = [];
  private twist: number;
  private elevation: number;
  private village: [number, number] | null;
  private dense?: (pos: number) => SectionKind | null;
  private turnBack?: (pos: number) => boolean;
  private turnedBack = -1e9;
  /** The seed's own taste: how much it likes each group and section. */
  private taste: Record<Group | SectionKind, number>;
  /** How irregular the corners of this road are (0.04 .. 0.16). */
  private wobble: number;
  private villageDir: 1 | -1 | 0 = 0;
  /** Intensity cycles along the road: warm-up, build, breather, peak, run home. */
  private arcs: { from: number; len: number; rest: number; peak: number }[] = [];
  private finite: number;
  private start: number;
  /** Signature moments still to come. */
  private moments: { at: number; kind: MomentKind; tries: number }[] = [];
  private momRng: () => number;
  private lastMoment = 0;
  private levels: Levels;
  private level: TwistLevel;
  /** Turning so far against the level's target (1: on target). */
  private pace = 1;
  /** 0..1: how far a district's own road may give way to a rated road that turned too much (see PlanOptions.give). */
  private give = 0;

  constructor(seed: number, opts: PlanOptions) {
    this.rng = mulberry32(seed ^ 0x2c1b3c6d);
    this.secRng = mulberry32(seed ^ 0x297a2d39);
    const t = mulberry32(seed ^ 0x51ed270b);
    this.levels = opts.levels;
    this.level = TWIST_LEVELS[this.levels.twist];
    this.twist = clamp(this.level.twist, 0, 1);
    this.elevation = opts.elevation;
    this.village = opts.village ?? null;
    this.dense = opts.dense;
    this.turnBack = opts.turnBack;
    this.give = clamp(opts.give ?? 0, 0, 1);
    const like = () => 0.35 + t() * 1.6;
    this.taste = { single: 1, sbend: like(), chicane: like(), into: like(), esses: like(), fast: like(), flowing: like(), technical: like(), mixed: like(), village: 1, calm: 1, yard: 1, machi: 1 };
    this.wobble = 0.04 + t() * 0.12;
    this.finite = opts.length ?? Infinity;
    this.start = opts.start ?? 0;
    this.momRng = mulberry32(seed ^ 0x7b3d1a55);
    if (Number.isFinite(this.finite)) {
      // One to three moments, most likely one around the stage's peak.
      const r = this.momRng;
      const len = this.finite - this.start;
      const n = clamp(Math.round(len / 1600 + r() * 1.4), 1, 3);
      const at: number[] = [];
      if (r() < 0.8) at.push(this.start + len * (0.66 + r() * 0.16));
      for (let k = 0; k < 30 && at.length < n; k++) {
        const p = this.start + len * (0.12 + r() * 0.76);
        if (at.every((q) => Math.abs(q - p) > 500)) at.push(p);
      }
      for (const p of at.sort((a, b) => a - b)) this.moments.push({ at: Math.round(p), kind: this.pickMoment(), tries: 0 });
      // The twistiest rated stages always get at least one hairpin moment.
      if (this.levels.twist >= 4 && !this.moments.some((m) => m.kind === 'zHairpins' || m.kind === 'longHairpin')) this.moments[0].kind = this.momRng() < 0.5 ? 'zHairpins' : 'longHairpin';
    }
  }

  /** How intense the road should be at `pos` (0 calm .. 1 flat out and frantic). */
  intensity(pos: number): number {
    const r = this.secRng;
    let arc = this.arcs[this.arcs.length - 1];
    while (!arc || arc.from + arc.len <= pos) {
      const from = arc ? arc.from + arc.len : 0;
      const len = Number.isFinite(this.finite) ? this.finite + 1 : 3000 + r() * 2500;
      // Where the breather and the peak fall, somewhat different every time.
      arc = { from, len, rest: 0.42 + r() * 0.18, peak: 0.7 + r() * 0.14 };
      this.arcs.push(arc);
    }
    const f = (pos - arc.from - (arc === this.arcs[0] ? this.start : 0)) / arc.len;
    const bump = (c: number, w: number) => Math.exp(-(((f - c) / w) ** 2));
    let i = lerp(0.35, 0.75, smoothstep(0.08, arc.rest, f)); // warm up, then building
    i = lerp(i, 0.12, bump(arc.rest, 0.06)); // the breather
    i = Math.max(i, 0.95 * bump(arc.peak, 0.09)); // the peak
    i = lerp(i, 0.6, smoothstep(arc.peak + 0.1, 0.98, f)); // the run home
    return clamp(i, 0, 1);
  }

  /** Where the next breather is due at or after `pos`. */
  private restAfter(pos: number): number {
    this.intensity(pos);
    for (const a of this.arcs) {
      const r = a.from + (a === this.arcs[0] ? this.start : 0) + a.rest * a.len;
      if (r >= pos) return r;
    }
    return Infinity;
  }

  /** The stretches given over to a breather: [from, to] samples (sections laid out so far). */
  calmRanges(): [number, number][] {
    return this.sections.filter((s) => s.kind === 'calm').map((s) => [s.from, s.to]);
  }

  private pickMoment(): MomentKind {
    const e = Math.min(1.4, this.elevation);
    const t = this.twist;
    return pickWeighted(this.momRng, {
      longHairpin: 1.2,
      flatSweeper: 0.6 + (1 - t) * 1.2,
      rhythm: 1.4,
      blindCrest: 0.5 + e * 1.2,
      zHairpins: (e > 0.45 ? 0.4 + e * 0.8 : 0.05) * this.level.zed,
      jumpCorner: 1,
      rollercoaster: 0.5 + e * 0.8,
      spiral: 0.6 + t * 0.6,
    } as Record<MomentKind, number>);
  }

  /** Which section sample `pos` falls in (sections are laid out on demand). */
  sectionAt(pos: number): SectionKind {
    const v = this.village;
    if (v && pos >= v[0] - 70 && pos <= v[1]) return 'village';
    // A district decides the road through it (and draws no number doing so).
    const d = this.dense?.(pos);
    if (d) return d;
    let last = this.sections[this.sections.length - 1];
    while (!last || last.to <= pos) {
      const from = last ? last.to : 0;
      // The calmest point of the stretch ahead decides whether it is a breather.
      const kind = this.pickSection(last?.kind, Math.min(...[60, 160, 260, 360].map((d) => this.intensity(from + d))));
      // Short sections make a stage of contrasts, long ones a stage with one feel.
      let len = Math.round((kind === 'calm' ? 220 : 300) + this.secRng() * (kind === 'calm' ? 250 : 650));
      // A section ends just short of the breather, so one can begin there.
      const rest = this.restAfter(from);
      if (kind !== 'calm' && from < rest - 300 && from + len > rest - 100) len = rest - 100 - from;
      last = { from, to: from + len, kind };
      this.sections.push(last);
    }
    for (let k = this.sections.length - 1; k >= 0; k--) if (this.sections[k].from <= pos) return this.sections[k].kind;
    return this.sections[0].kind;
  }

  private pickSection(prev: SectionKind | undefined, intensity: number): SectionKind {
    const t = this.twist;
    const e = Math.min(1.6, this.elevation);
    // Not scripted: the arc only leans on the odds.
    const I = clamp(intensity + (this.secRng() - 0.5) * 0.3, 0, 1);
    const w: Record<Exclude<SectionKind, 'village' | 'yard' | 'machi'>, number> = {
      fast: (Math.pow(1 - t, 1.5) * 2 + 0.12) * this.taste.fast * lerp(0.7, 1.2, I),
      flowing: (1 - Math.abs(t - 0.45) + 0.25) * this.taste.flowing * lerp(1.2, 0.7, I),
      technical: (Math.pow(t, 1.3) * 2 + e * 0.35 + 0.08) * this.taste.technical * lerp(0.35, 1.8, I),
      mixed: 0.7 * this.taste.mixed,
      calm: I < 0.3 ? 3 * (0.3 - I) * 10 : 0.02,
    };
    for (const k of ['fast', 'flowing', 'technical', 'mixed'] as const) w[k] *= this.level.sections[k];
    // The same feel twice running is allowed, but less likely.
    if (prev && prev !== 'village' && prev !== 'yard' && prev !== 'machi') w[prev] *= 0.35;
    return pickWeighted(this.secRng, w);
  }

  /**
   * The next piece of road: a straight then a group of corners.
   * @param pos sample index the piece starts at
   * @param dir preferred turn direction of the first corner (+1 / -1)
   * @param opts maxAngle: no corner turns further (radians); simple: one plain corner (the road is boxed in);
   *   turning: how much the road has turned so far, degrees per km (rated roads steer toward their level)
   */
  next(pos: number, dir: 1 | -1, opts: { maxAngle?: number; simple?: boolean; noLong?: boolean; turning?: number } = {}): Piece {
    const rng = this.rng;
    this.pace = opts.turning === undefined ? 1 : clamp(opts.turning / this.level.target, 0.4, 2.2);
    const kind = this.sectionAt(pos);
    const style = STYLES[kind];
    const curv: number[] = [];
    const corners: PlannedCorner[] = [];
    const v = this.village;
    // Approaching the village: arrive by a slow corner at its edge.
    const beforeVillage = !!v && pos < v[0] - 70 && pos > v[0] - 220;
    const events: PlannedEvent[] = [];

    // ---- a signature moment, when one is due
    if (!Number.isFinite(this.finite) && !this.moments.length) {
      // Endless: the next one somewhere 1.2 - 2.6 km on, nearer the intense parts.
      const at = Math.max(pos, this.lastMoment) + 1200 + Math.round(this.momRng() * 1400);
      this.moments.push({ at, kind: this.pickMoment(), tries: 0 });
    }
    const m = this.moments[0];
    // (Not in a district: its own moments come with WP1 / WP2.)
    if (m && pos >= m.at && kind !== 'village' && kind !== 'yard' && kind !== 'machi' && kind !== 'calm' && !beforeVillage && !opts.simple) {
      // By the sea the road follows the shore: only moments that keep to it.
      if (opts.maxAngle !== undefined && m.kind !== 'rollercoaster' && m.kind !== 'flatSweeper') m.kind = this.momRng() < 0.5 ? 'rollercoaster' : 'flatSweeper';
      // Tried a few times where the road has room; given up if it never does.
      if (m.tries++ >= 4) this.moments.shift();
      else {
        const piece = this.moment(m.kind, dir, opts.maxAngle);
        piece.moment = m.kind;
        return piece;
      }
    } else if (m && v && m.at > v[0] - 300 && m.at < v[1] + 100) m.at = v[1] + 150;

    // ---- old-town: the onsen street's hairpin over its stream (its own draws, only where asked)
    if (this.turnBack && pos > this.turnedBack + 600 && !beforeVillage && !opts.simple && opts.maxAngle === undefined && this.turnBack(pos)) {
      this.turnedBack = pos;
      this.straight(curv, Math.round(58 + rng() * 20));
      this.corner(curv, corners, 'hp', dir, undefined, false, { R: 13.5 + rng() * 1.5, A: Math.PI });
      this.straight(curv, Math.round(58 + rng() * 20));
      if (kind === 'village' || kind === 'yard' || kind === 'machi') this.villageDir = dir;
      return { curv, corners, events };
    }

    // ---- the straight
    let straight: number;
    if (kind === 'village') straight = 50 + rng() * 60;
    else if (beforeVillage) straight = Math.max(0, v![0] - 45 - pos - rng() * 20);
    else {
      const t = this.twist;
      // Between a district's buildings the road stays short, whatever the level asks.
      const own = kind === 'yard' || kind === 'machi';
      const longP = opts.noLong || own ? 0 : style.long * lerp(1.6, 0.4, t) * this.level.long * clamp(this.pace ** 2.5, 0.15, 3.5);
      if (rng() < longP) straight = Math.min(560, (180 + rng() * lerp(450, 200, t)) * clamp(this.pace, 0.5, 1.3));
      else {
        // Most are short, now and then one runs on: a long-tailed draw.
        // A road turning more than its level asks for gets longer straights, and the reverse.
        let level = own ? clamp(this.pace ** 2, 0.6, 1.4 + this.give * 1.4) : this.level.straight * clamp(this.pace ** 2, 0.3, 3);
        // Along a shore, or boxed in, a rated road can't ask for longer straights: they would never fit.
        if (opts.noLong) level = Math.min(1, level);
        if (opts.simple) level = Math.min(0.4, level);
        const m = style.straight * lerp(1.35, 0.7, t) * level;
        straight = Math.min(own ? 110 + this.give * 70 : 260, m * (-Math.log(1 - rng() * 0.985) / Math.LN2));
        if (rng() < 0.12) straight = rng() * 6; // corner straight after corner
      }
    }
    straight = Math.round(straight);
    this.straight(curv, straight);

    // ---- the corners
    if (beforeVillage) {
      const g: Grade = rng() < 0.55 ? (rng() < 0.3 ? 'ac' : 'sq') : rng() < 0.5 ? 2 : 3;
      this.corner(curv, corners, g, dir, opts.maxAngle, true);
      return { curv, corners, events };
    }
    // Through a village the road jogs one way then back (never doubling back
    // on itself); through a district's blocks the same, a staircase of turns.
    if (kind === 'village' || kind === 'yard' || kind === 'machi') {
      if (this.villageDir) dir = -this.villageDir as 1 | -1;
      this.villageDir = dir;
    }
    const groups = opts.simple ? { single: 1 } : style.groups;
    const gw: Partial<Record<Group, number>> = {};
    const I = kind === 'village' ? 0.5 : this.intensity(pos);
    // Linked corners and traps come thicker as it gets intense.
    const busy: Record<Group, number> = { single: lerp(1.3, 0.8, I), sbend: 1, chicane: lerp(0.5, 1.5, I), into: lerp(0.6, 1.5, I), esses: lerp(1.2, 0.9, I) };
    for (const [k, w] of Object.entries(groups) as [Group, number][]) gw[k] = w * this.taste[k] * busy[k];
    const group = pickWeighted(rng, gw);
    const grades = this.gradeWeights(style.grades, kind);
    const pick = (w: Weights = grades) => pickWeighted(rng, w) as Grade;
    switch (group) {
      case 'single':
        this.corner(curv, corners, pick(), dir, opts.maxAngle);
        break;
      case 'sbend': {
        // Left then right (or back), the second like the first give or take a grade.
        const a = pick(onlyGrades(grades, [6, 5, 4, 3, 2]));
        this.corner(curv, corners, a, dir, opts.maxAngle);
        this.link(curv, corners, rng() * 14);
        this.corner(curv, corners, near(a, rng), -dir as 1 | -1, opts.maxAngle);
        break;
      }
      case 'chicane': {
        // Quick flicks, two or three of them.
        const n = rng() < 0.3 ? 3 : 2;
        let d = dir;
        for (let k = 0; k < n; k++) {
          if (k) this.link(curv, corners, rng() * 8);
          this.corner(curv, corners, rng() < 0.5 ? 2 : 3, d, Math.min(opts.maxAngle ?? 9, (35 + rng() * 30) * (Math.PI / 180)));
          d = -d as 1 | -1;
        }
        break;
      }
      case 'into': {
        // A fast one into a slow one (or the other way round): the trap.
        const fast = pick(onlyGrades(grades, [6, 5, 4]));
        const slow = pick(onlyGrades(grades, [3, 2, 1, 'sq', 'ac', ...HAIRPINS.filter((g) => (grades[g] ?? 0) > 0)]));
        const [a, b] = rng() < 0.75 ? [fast, slow] : [slow, fast];
        this.corner(curv, corners, a, dir, opts.maxAngle);
        this.link(curv, corners, rng() * 20);
        this.corner(curv, corners, b, rng() < 0.6 ? (-dir as 1 | -1) : dir, opts.maxAngle);
        break;
      }
      case 'esses': {
        // A run of small linked bends.
        const n = 3 + Math.floor(rng() * 3);
        let d = dir;
        for (let k = 0; k < n; k++) {
          if (k) this.link(curv, corners, 4 + rng() * 22);
          this.corner(curv, corners, rng() < 0.55 ? 5 : rng() < 0.6 ? 6 : 4, d, Math.min(opts.maxAngle ?? 9, (14 + rng() * 26) * (Math.PI / 180)));
          d = -d as 1 | -1;
        }
        break;
      }
    }
    return { curv, corners, events };
  }

  /** The road accepted `piece` at `pos`: a moment in it is done. */
  placed(piece: Piece, pos: number): void {
    if (piece.moment && this.moments[0]?.kind === piece.moment) {
      this.moments.shift();
      this.lastMoment = pos;
    }
  }

  /** A signature moment as one piece. */
  private moment(kind: MomentKind, dir: 1 | -1, maxAngle?: number): Piece {
    const rng = this.rng;
    const curv: number[] = [];
    const corners: PlannedCorner[] = [];
    const events: PlannedEvent[] = [];
    const mark = () => {
      for (const c of corners) c.moment = true;
    };
    switch (kind) {
      case 'longHairpin': {
        this.straight(curv, Math.round(260 + rng() * 180));
        this.corner(curv, corners, rng() < 0.65 ? this.hairpinGrade() : rng() < 0.65 ? 'ac' : 'sq', dir);
        break;
      }
      case 'flatSweeper': {
        this.straight(curv, Math.round(40 + rng() * 60));
        this.corner(curv, corners, 6, dir, maxAngle !== undefined ? Math.max(0.5, maxAngle) : undefined, true, { R: 260 + rng() * 160, A: (45 + rng() * 35) * (Math.PI / 180) });
        corners[0].call = 'FLAT';
        break;
      }
      case 'rhythm': {
        // Matching corners, matching gaps: drive one right and the rest follow.
        this.straight(curv, Math.round(30 + rng() * 40));
        const g: Grade = rng() < 0.55 ? 4 : rng() < 0.6 ? 5 : 3;
        const n = 4 + Math.floor(rng() * 3);
        const gap = 6 + rng() * 16;
        const spec = GRADE[g];
        const R = lerp(spec.r[0], spec.r[1], 0.3 + rng() * 0.4);
        const A = lerp(spec.a[0], spec.a[1], 0.25 + rng() * 0.25) * (Math.PI / 180);
        let d = dir;
        for (let k = 0; k < n; k++) {
          if (k) this.link(curv, corners, gap);
          this.corner(curv, corners, g, d, undefined, true, { R: R * (0.92 + rng() * 0.16), A: A * (0.9 + rng() * 0.2) });
          d = -d as 1 | -1;
        }
        break;
      }
      case 'blindCrest': {
        this.straight(curv, Math.round(90 + rng() * 70));
        this.corner(curv, corners, rng() < 0.5 ? 2 : rng() < 0.6 ? 1 : rng() < 0.5 ? 'ac' : 'sq', dir, undefined, true);
        corners[0].crest = true;
        break;
      }
      case 'zHairpins': {
        this.straight(curv, Math.round(40 + rng() * 40));
        const g = this.hairpinGrade();
        this.corner(curv, corners, g, dir);
        this.link(curv, corners, 35 + rng() * 20);
        corners[0].into = false;
        this.corner(curv, corners, g, -dir as 1 | -1);
        break;
      }
      case 'jumpCorner': {
        // Over the lip, land, and turn: the jump 35-45 m before the turn-in.
        const len = Math.round(120 + rng() * 60);
        this.straight(curv, len);
        events.push({ at: len - 35 - Math.round(rng() * 10), kind: 'jump' });
        this.corner(curv, corners, rng() < 0.6 ? 3 : 4, dir, undefined, true);
        break;
      }
      case 'rollercoaster': {
        const n = 3 + Math.floor(rng() * 2);
        const gap = 65 + Math.round(rng() * 25);
        const len = 60 + n * gap + 40;
        this.straight(curv, len);
        for (let k = 0; k < n; k++) events.push({ at: 60 + k * gap, kind: 'crest', h: 1.3 + rng() * 0.9, call: k === 0 ? 'CRESTS, KEEP IT STRAIGHT' : undefined });
        this.corner(curv, corners, rng() < 0.5 ? 4 : 5, dir, maxAngle);
        break;
      }
      case 'spiral': {
        this.straight(curv, Math.round(50 + rng() * 60));
        this.corner(curv, corners, rng() < 0.5 ? 1 : 2, dir, undefined, false, { A: (150 + rng() * 45) * (Math.PI / 180), shape: 'tightens', a: 0.3 + rng() * 0.1 });
        break;
      }
    }
    mark();
    return { curv, corners, events };
  }

  /** Section grade weights bent toward the stage's overall twistiness. */
  private gradeWeights(base: Weights, kind: SectionKind): Weights {
    if (kind === 'village') return base;
    const t = this.twist;
    const out: Weights = {};
    // A district's road keeps its own turns (its buildings make them), whatever the stage's twist.
    const own = kind === 'yard' || kind === 'machi';
    for (const g of ORDER) {
      const w = base[g] ?? 0;
      // Slow corners (tight grades) gain with twist, fast ones lose.
      const slow = g === 'sq' || g === 'hp' ? 1 : (6 - (g as number)) / 5;
      out[g] = own ? w * (this.give > 0 && (g === 'sq' || g === 'hp') ? clamp(this.pace ** (-1.5 * this.give), 0.35, 1) : 1) : w * lerp(1.8, 0.4, t * (1 - slow) + (1 - t) * slow) * (g === 'hp' ? 0.4 + Math.min(1.4, this.elevation) * 0.7 : 1);
    }
    const l = this.level;
    // Hairpins split by width, and acute turns beside the squares.
    let total = 0;
    for (const v of Object.values(out) as number[]) total += v;
    const hp = (base.hp ?? 0) * l.hairpin + (total * l.floor) / 6;
    const mix = this.hairpinMix();
    const sum = mix[0] + mix[1] + mix[2];
    out.hpo = (hp * mix[0]) / sum;
    out.hp = (hp * mix[1]) / sum;
    out.hpt = (hp * mix[2]) / sum;
    out.ac = (((base.sq ?? 0) + (base.hp ?? 0)) * 0.6 + (total * l.floor) / 10) * l.acute;
    // Behind its level's turning: fewer barely-there bends. Ahead of it: more.
    for (const g of [6, 5] as const) out[g] = (out[g] ?? 0) * clamp(this.pace ** 1.5, 0.5, 2);
    return out;
  }

  /** Shares of open, regular and tight hairpins on this rated road. */
  private hairpinMix(): [number, number, number] {
    const style = this.levels.hairpins;
    return style === 'open' ? [1, 0, 0] : style === 'regular' ? [0, 1, 0] : style === 'tight' ? [0, 0, 1] : this.level.mix;
  }

  private hairpinGrade(): Grade {
    const [o, r, t] = this.hairpinMix();
    const x = this.rng() * (o + r + t);
    return x < o ? 'hpo' : x < o + r ? 'hp' : 'hpt';
  }

  /** A straight that wanders very slightly when long, so it does not look ruled. */
  private straight(curv: number[], len: number): void {
    if (len <= 0) return;
    if (len < 120) {
      for (let s = 0; s < len; s++) curv.push(0);
      return;
    }
    const rng = this.rng;
    const amp = (0.25 + rng() * 0.6) / 1000;
    const p1 = rng() * 6.28;
    const p2 = rng() * 6.28;
    const l1 = 140 + rng() * 160;
    const l2 = 60 + rng() * 60;
    for (let s = 0; s < len; s++) {
      const env = smoothstep(0, 40, s) * smoothstep(len, len - 40, s);
      curv.push(env * amp * (Math.sin((s / l1) * 6.28 + p1) + 0.4 * Math.sin((s / l2) * 6.28 + p2)));
    }
  }

  /** A short gap between linked corners; the corner before calls "into". */
  private link(curv: number[], corners: PlannedCorner[], len: number): void {
    const last = corners[corners.length - 1];
    if (last && len < 22) last.into = true;
    for (let s = 0; s < Math.round(len); s++) curv.push(0);
  }

  /** Appends one corner of grade `g` turning `dir`. */
  private corner(curv: number[], corners: PlannedCorner[], g: Grade, dir: 1 | -1, maxAngle?: number, entering = false, force?: Force): void {
    const rng = this.rng;
    // Where a rated road may not turn far, no stub of a hairpin: the sharpest corner that fits.
    if (maxAngle !== undefined) {
      if (isHairpin(g) && maxAngle < 2.5) g = 'ac';
      if (g === 'ac' && maxAngle < 1.9) g = maxAngle > 1.4 ? 'sq' : 2;
    }
    const spec = g === 'hp' ? REGULAR_HAIRPIN : GRADE[g];
    const R = force?.R ?? lerp(spec.r[0], spec.r[1], rng());
    let A = force?.A ?? lerp(spec.a[0], spec.a[1], Math.pow(rng(), 1.15)) * (Math.PI / 180);
    if (typeof g === 'number' && !force) A = Math.min((170 * Math.PI) / 180, A * this.level.angle * clamp(this.pace ** -0.6, 0.65, 1.45));
    if (maxAngle !== undefined) A = Math.min(A, maxAngle);
    let shape: CornerShape | undefined;
    let a = 1; // relative curvature at the far end the corner tightens from
    if (g === 'sq') shape = 'square';
    else if (g === 'ac') shape = 'acute';
    else if (isHairpin(g)) shape = 'hairpin';
    else if (force?.shape) {
      shape = force.shape;
      a = force.a ?? 0.5;
    } else if (!entering) {
      const r = rng();
      const gn = g as number;
      if (A > 0.6 && gn <= 5 && r < 0.22) {
        shape = 'tightens';
        a = 0.35 + rng() * 0.3;
      } else if (A > 0.6 && gn <= 5 && r < 0.4) {
        shape = 'opens';
        a = 0.35 + rng() * 0.3;
      } else if (A > 1.0 && gn >= 3 && r < 0.5) shape = 'double';
    }
    // Ease in and out: fast corners over a long transition, tight ones abruptly.
    const ramp = shape === 'square' ? 0.07 : shape === 'acute' ? 0.08 : shape === 'hairpin' ? 0.1 : lerp(0.14, 0.32, smoothstep(30, 200, R));
    const dip = 0.3 + rng() * 0.25;
    const f = (u: number): number => {
      let v = smoothstep(0, ramp, u) * (1 - smoothstep(1 - ramp, 1, u));
      if (shape === 'tightens') v *= lerp(a, 1, smoothstep(0.05, 0.8, u));
      else if (shape === 'opens') v *= lerp(1, a, smoothstep(0.2, 0.95, u));
      else if (shape === 'double') v *= 1 - dip * Math.exp(-(((u - 0.5) / 0.13) ** 2));
      return v;
    };
    let mean = 0;
    for (let k = 0; k < 64; k++) mean += f((k + 0.5) / 64);
    mean /= 64;
    const kmax = 1 / R;
    const L = Math.max(4, Math.round(A / (kmax * mean)));
    // Irregular: the curvature wavers a little along the corner.
    const wob = shape === 'square' || shape === 'hairpin' || shape === 'acute' ? this.wobble * 0.4 : this.wobble;
    const p1 = rng() * 6.28;
    const p2 = rng() * 6.28;
    const l1 = 10 + rng() * 25;
    const out: number[] = [];
    let sum = 0;
    for (let s = 0; s < L; s++) {
      const u = (s + 0.5) / L;
      const k = kmax * f(u) * (1 + wob * (Math.sin((s / l1) * 6.28 + p1) + 0.5 * Math.sin((s / (l1 * 0.37)) * 6.28 + p2)));
      out.push(Math.max(0, k));
      sum += Math.max(0, k);
    }
    // Exactly the turn asked for.
    const fix = sum > 0 ? A / sum : 0;
    const at = curv.length;
    let tight = 0;
    for (const k of out) {
      curv.push(dir * k * fix);
      tight = Math.max(tight, k * fix);
    }
    const sev = isHairpin(g) || g === 'ac' ? 1 : g === 'sq' ? 2 : severityOf(1 / tight);
    const pc: PlannedCorner = { at, length: L, dir, severity: sev, shape };
    if (g === 'hpo') pc.bend = 'open';
    else if (g === 'hpt') pc.bend = 'tight';
    if (shape === 'tightens') {
      const e = severityOf(1 / (tight * a));
      if (e > sev) pc.entry = e;
      else pc.shape = undefined;
    }
    if (shape === 'opens' && sev >= 5) pc.shape = undefined;
    if (shape === 'double') pc.shape = undefined; // called as one corner; drives as two apexes
    if (A > 2 && !isHairpin(g) && g !== 'ac') pc.long = true;
    else if (A > 1.75 && sev >= 3) pc.long = true;
    // A crest right before a corner: blind entry, on hilly roads mostly.
    if (sev >= 2 && sev <= 5 && rng() < 0.06 + Math.min(1.2, this.elevation) * 0.14) pc.crest = true;
    corners.push(pc);
  }
}

function pickWeighted<K extends string | number>(rng: () => number, w: Partial<Record<K, number>>): K {
  let total = 0;
  for (const v of Object.values(w) as number[]) total += v;
  let r = rng() * total;
  for (const [k, v] of Object.entries(w) as [string, number][]) {
    r -= v;
    if (r <= 0) return (isNaN(Number(k)) ? k : Number(k)) as K;
  }
  const keys = Object.keys(w);
  const k = keys[keys.length - 1];
  return (isNaN(Number(k)) ? k : Number(k)) as K;
}

/** Just the grades in `keep` (each with a little floor, so one can always be picked). */
function onlyGrades(w: Weights, keep: Grade[]): Weights {
  const out: Weights = {};
  for (const g of keep) out[g] = (w[g] ?? 0) + 0.05;
  return out;
}

/** A grade one either side of `g` (or the same). */
function near(g: Grade, rng: () => number): Grade {
  if (typeof g !== 'number') return 3;
  return clamp(g + Math.round((rng() - 0.5) * 2.4), 2, 6) as Grade;
}

/**
 * How much the road leans at each sample (rise per metre across, toward the
 * side with positive offset `ex * dz - ez * dx`): fast smooth corners on a
 * made road are banked into the turn, tight corners on steep ground have their
 * inside cut lower, and here and there a gravel corner leans the wrong way
 * where the hillside falls away.
 * @param heads heading per sample; @param surfaces: kind of road per sample
 */
export function bankProfile(heads: ArrayLike<number>, made: (i: number) => boolean, seed: number, from = 0, to = heads.length): Float32Array {
  const n = heads.length;
  const out = new Float32Array(n);
  // Signed curvature, smoothed over ±12 m.
  const k = new Float32Array(n);
  for (let i = Math.max(1, from); i < Math.min(n - 1, to); i++) {
    const a = Math.max(0, i - 12);
    const b = Math.min(n - 1, i + 12);
    const d = heads[b] - heads[a];
    k[i] = Math.atan2(Math.sin(d), Math.cos(d)) / (b - a);
  }
  // Each corner (a run of curvature one way) gets one character.
  let i = Math.max(1, from);
  while (i < Math.min(n - 1, to)) {
    if (Math.abs(k[i]) < 1 / 260) {
      i++;
      continue;
    }
    const s = Math.sign(k[i]);
    let j = i;
    let peak = 0;
    while (j < n - 1 && j < to && Math.sign(k[j]) === s && Math.abs(k[j]) >= 1 / 400) {
      peak = Math.max(peak, Math.abs(k[j]));
      j++;
    }
    const mid = (i + j) >> 1;
    const R = 1 / Math.max(peak, 1e-6);
    let slope = 0;
    // Seeded by where the corner starts, so a road built in pieces agrees with itself.
    const rng = mulberry32((seed ^ Math.imul(i, 2654435761)) >>> 0);
    const r = rng();
    if (made(mid) && R > 45) slope = -s * lerp(0.025, 0.055, smoothstep(45, 160, R)) * (0.6 + r * 0.6); // banked into the turn
    else if (R < 45) slope = -s * (0.015 + r * 0.03); // the inside worn and cut lower
    else if (r < 0.25) slope = s * (0.02 + rng() * 0.025); // off-camber
    else if (r < 0.65) slope = -s * 0.02;
    // Ease in and out over the corner's ends.
    const ease = 18;
    for (let q = Math.max(from, i - ease); q < Math.min(to, j + ease); q++) {
      const w = smoothstep(i - ease, i + 6, q) * (1 - smoothstep(j - 6, j + ease, q));
      if (Math.abs(slope * w) > Math.abs(out[q])) out[q] = slope * w;
    }
    i = j + 1;
  }
  return out;
}

/** A corner as road wear needs it (a pace note will do). */
export interface WornCorner {
  index: number;
  length: number;
  /** -1 left, 1 right (pace-note sense). */
  dir: number;
  severity: number;
  kind?: string;
}

/**
 * How the road is worn at sample `i` by the corners in `near`:
 * brake: 0..1, dark streaks where cars brake hard before a slow corner;
 * cut: signed, the line cars take through a corner, worn on its inside
 * (positive: toward the side with negative ribbon offset).
 */
export function wearAt(near: ArrayLike<WornCorner>, i: number, out: { brake: number; cut: number }): void {
  out.brake = 0;
  out.cut = 0;
  for (let k = 0; k < near.length; k++) {
    const n = near[k];
    if (n.kind || n.severity <= 0) continue;
    const d = n.index - i;
    if (n.severity <= 3 && d > 2 && d < 45) out.brake = Math.max(out.brake, smoothstep(45, 14, d) * smoothstep(2, 8, d) * (n.severity <= 2 ? 1 : 0.55));
    if (n.severity <= 4 && i >= n.index && i <= n.index + n.length) {
      const u = (i - n.index) / Math.max(1, n.length);
      // Heading-sense turn is the opposite of the call's: a right-hander (+1) turns toward -x.
      const c = -n.dir * Math.sin(Math.PI * u) * (n.severity <= 2 ? 1 : 0.6);
      if (Math.abs(c) > Math.abs(out.cut)) out.cut = c;
    }
  }
}
