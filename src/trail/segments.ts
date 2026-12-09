// The lie of a trail along its length: which kind of trail each stretch is,
// how wide it runs and how clearly it reads. Everything here depends only on
// the distance along the route (and the seed), never on where the road went,
// so it can be asked for any sample at any time and always answers the same.
//
// The route is cut into SLOT-long stretches. Each takes a kind, drawn by the
// landscape's mix; open ground often runs on for several stretches. Width and
// clarity ease from one stretch's kind into the next over BLEND metres either
// side of the join, and wander a little within a stretch (not on open ground,
// which stays invisible). Some stretches pinch to a neck.
//
// A visible road is the exception (playtest A1): most of a trail is open
// ground or a faint track, and the land, the trees and the smoke gates show
// the way. On open ground the "trail" is only the line earlier cars took: no
// band is levelled or coloured for it (track.ts, view.ts).

import { clamp, fbm, lerp, mulberry32, smoothstep } from '../noise';
import type { TrailBiome, TrailKind } from './types';

/** Length of a stretch (m, = samples). */
export const SLOT = 200;
/** Half the length of the ease between two stretches' kinds (m). */
const BLEND = 40;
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
}

export const KIND_LOOK: Record<TrailKind, KindLook> = {
  dirtRoad: { half: [3, 4.2], clarity: 0.95, follow: 0.3 },
  twoTrack: { half: [1.6, 2.4], clarity: 0.5, follow: 0.75 },
  singleLane: { half: [1.3, 1.7], clarity: 0.32, follow: 1 },
  open: { half: [2.2, 3], clarity: 0, follow: 1 },
  wash: { half: [6, 10], clarity: 0.18, follow: 0.85 },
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

  /** Blend of stretch k-1 into stretch k at sample i (0: all k-1, 1: all k), and k. */
  private join(i: number): { k: number; t: number } {
    const k = Math.floor(Math.max(0, i) / SLOT);
    const into = i - k * SLOT; // metres into stretch k
    // Near the start of stretch k: ease from k-1. Near its end: ease into k+1.
    if (into < BLEND && k > 0) return { k, t: smoothstep(-BLEND, BLEND, into) };
    if (into > SLOT - BLEND) return { k: k + 1, t: smoothstep(-BLEND, BLEND, into - SLOT) };
    return { k, t: 1 };
  }

  /** Half width at sample i (before the gantries' easing). */
  halfAt(i: number): number {
    const { k, t } = this.join(i);
    const now = this.ownHalf(this.slotKind(k), i);
    let h = t >= 1 ? now : lerp(this.ownHalf(this.slotKind(k - 1), i), now, t);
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

  /** A kind's value at sample i, eased between stretches. */
  private eased(i: number, key: 'clarity' | 'follow'): number {
    const { k, t } = this.join(i);
    const now = KIND_LOOK[this.slotKind(k)][key];
    return t >= 1 ? now : lerp(KIND_LOOK[this.slotKind(k - 1)][key], now, t);
  }
}
