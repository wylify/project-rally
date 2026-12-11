// The lie of a trail along its length: which kind of trail each stretch is,
// how wide it runs and how clearly it reads. Everything here depends only on
// the distance along the route (and the seed), never on where the road went,
// so it can be asked for any sample at any time and always answers the same.
//
// The route is cut into SLOT-long stretches. Each takes a kind, drawn by the
// landscape's mix; open ground often runs on for several stretches. Every
// look of the trail (width, clarity, how open it is, how it follows the land)
// eases from one stretch's kind into the next over a long join, 200-400 m and
// different at every join (round 3: a road peters out, or picks up, slowly).
// Joins can overlap, so a short stretch between two others may never show
// its own kind in full. Clarity wanders a little within a stretch (not on
// open ground, which stays invisible). Some stretches pinch to a neck.
//
// A visible road is the exception (playtest A1): most of a trail is open
// ground or a faint track, and the land, the trees and the smoke gates show
// the way. On open ground the "trail" is only the line earlier cars took: no
// band is levelled or coloured for it (track.ts, view.ts).

import { clamp, fbm, lerp, mulberry32, smoothstep } from '../noise';
import type { TrailBiome, TrailKind } from './types';

/** Length of a stretch (m, = samples). */
export const SLOT = 200;
/** Half the length of the ease between two stretches' kinds (m), drawn per
 *  join (never more than SLOT: a sample feels at most two joins). */
const BLEND: [number, number] = [100, 200];
/** Stretches at the start that are always dirt road (the start gantry, the run-up). */
const START_SLOTS = 1;
/** Odds that a stretch carries on as the one before (open ground: more). */
const CARRY = 0.25;
const CARRY_OPEN = 0.45;

export interface KindLook {
  /** Range of half widths (m). On open ground: only the strip earlier cars
   *  wore, which nothing marks; the whole land around is driven. */
  half: [number, number];
  /** How clearly it reads: 0 invisible .. 1 a clear road. */
  clarity: number;
  /** How closely the trail's rise and fall follows the land under it:
   *  0 a graded road (the rally profile), 1 the land itself (track.ts). */
  follow: number;
  /** How much it is open ground: no levelled band, plants over the line,
   *  no cleared corridor, several sets of tracks (track.ts, view.ts). */
  open: number;
}

export const KIND_LOOK: Record<TrailKind, KindLook> = {
  dirtRoad: { half: [3, 4.2], clarity: 0.95, follow: 0.3, open: 0 },
  twoTrack: { half: [1.6, 2.4], clarity: 0.5, follow: 0.75, open: 0 },
  singleLane: { half: [1.3, 1.7], clarity: 0.32, follow: 1, open: 0 },
  open: { half: [2.2, 3], clarity: 0, follow: 1, open: 1 },
  wash: { half: [6, 10], clarity: 0.18, follow: 0.85, open: 0.28 },
};

const KINDS: TrailKind[] = ['dirtRoad', 'twoTrack', 'singleLane', 'open', 'wash'];

/** A sudden narrow gap inside a stretch (sample at its middle). */
export interface Neck {
  at: number;
  half: number;
}

/** Half width at a neck's middle (m): just wider than the buggy (2.1 m). */
const NECK_HALF = 1.45;

export class TrailLayout {
  private kinds: TrailKind[] = [];
  private necks: (Neck | null)[] = [];
  private blends: number[] = [];
  private rng: () => number;

  constructor(
    readonly biome: TrailBiome,
    private seed: number,
  ) {
    this.rng = mulberry32((seed ^ 0x2f6b1c3d) >>> 0);
  }

  /** Kind of stretch `k` (drawn in order, so the same every time). */
  slotKind(k: number): TrailKind {
    if (k < 0) k = 0;
    while (this.kinds.length <= k) this.drawSlot(this.kinds.length);
    return this.kinds[k];
  }

  private drawSlot(k: number): void {
    const r = this.rng;
    let kind: TrailKind = 'dirtRoad';
    if (k >= START_SLOTS) {
      const prev = this.kinds[k - 1];
      // A stretch often carries on as the one before (open ground most).
      if (r() < (prev === 'open' ? CARRY_OPEN : CARRY)) kind = prev;
      else {
        const mix = this.biome.kinds;
        const allowed = KINDS;
        const total = allowed.reduce((s, x) => s + (mix[x] ?? 0), 0);
        let pick = r() * total;
        kind = allowed[allowed.length - 1];
        for (const x of allowed) {
          if ((pick -= mix[x] ?? 0) <= 0) {
            kind = x;
            break;
          }
        }
      }
    }
    this.kinds.push(kind);
    // A neck in some road and two-track stretches.
    const neck = r();
    const where = r();
    this.necks.push(k >= START_SLOTS && (kind === 'dirtRoad' || kind === 'twoTrack') && neck < 0.2 ? { at: k * SLOT + 60 + Math.floor(where * 80), half: NECK_HALF } : null);
  }

  kindAt(i: number): TrailKind {
    return this.slotKind(Math.floor(Math.max(0, i) / SLOT));
  }

  neckOf(k: number): Neck | null {
    this.slotKind(k);
    return this.necks[k] ?? null;
  }

  /** The kind's own half width at sample i (no easing between stretches). */
  private ownHalf(kind: TrailKind, i: number): number {
    const [lo, hi] = KIND_LOOK[kind].half;
    const t = clamp(0.5 + fbm(i / 90, 3.1, this.seed + 61, 2) * 0.9, 0, 1);
    return lerp(lo, hi, t);
  }

  /** Half length of the ease at the join into stretch k (m). */
  private blendOf(k: number): number {
    let b = this.blends[k];
    if (b === undefined) {
      const r = mulberry32((Math.imul(this.seed, 0x9e3779b1) ^ Math.imul(k + 1, 0x85ebca6b) ^ 0x51ed27) >>> 0)();
      b = this.blends[k] = lerp(BLEND[0], BLEND[1], r);
    }
    return b;
  }

  /** How much of stretch k-1, k and k+1 makes up sample i (k = i's stretch);
   *  the three add up to 1. */
  weightsAt(i: number): { k: number; w: [number, number, number] } {
    i = Math.max(0, i);
    const k = Math.floor(i / SLOT);
    // (How far each join into k and into k+1 has gone at i.)
    const into = k > 0 ? smoothstep(-1, 1, (i - k * SLOT) / this.blendOf(k)) : 1;
    const next = smoothstep(-1, 1, (i - (k + 1) * SLOT) / this.blendOf(k + 1));
    return { k, w: [1 - into, into - next, next] };
  }

  /** Half width at sample i (before the gantries' easing). */
  halfAt(i: number): number {
    const { k, w } = this.weightsAt(i);
    let h = 0;
    for (let q = 0; q < 3; q++) if (w[q] > 0) h += w[q] * this.ownHalf(this.slotKind(k - 1 + q), i);
    for (const n of [this.neckOf(k - 1), this.neckOf(k)]) {
      if (!n) continue;
      const d = Math.abs(i - n.at);
      if (d < 22) h = Math.min(h, lerp(h, n.half, 1 - smoothstep(5, 22, d)));
    }
    return h;
  }

  /** How clearly the trail reads at sample i (before the gantries' easing). */
  clarityAt(i: number): number {
    const c = this.eased(i, 'clarity');
    // It fades in and out a little within a stretch (open ground stays at 0).
    return c <= 0 ? 0 : clamp(c + fbm(i / 70, 7.7, this.seed + 67, 2) * 0.12 * smoothstep(0, 0.3, c), 0, 1);
  }

  /** How closely the trail follows the land at sample i (KindLook.follow). */
  followAt(i: number): number {
    return this.eased(i, 'follow');
  }

  /** How much sample i is open ground (KindLook.open). */
  openAt(i: number): number {
    return this.eased(i, 'open');
  }

  /** A kind's value at sample i, eased between stretches. */
  private eased(i: number, key: 'clarity' | 'follow' | 'open'): number {
    const { k, w } = this.weightsAt(i);
    let v = 0;
    for (let q = 0; q < 3; q++) if (w[q] > 0) v += w[q] * KIND_LOOK[this.slotKind(k - 1 + q)][key];
    return v;
  }
}
