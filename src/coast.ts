// A coastline for coastal and beach roads, shared by stages and endless. The
// sea lies to one side (+x or -x) of the way the road travels; the shore
// wanders in and out, and is a sandy beach in places and a cliff in others.
// Everything is a function of position, so the road generator, the heightfield
// and the far landscape all agree on where the water is.

import { fbm, lerp, smoothstep } from './noise';

export const SEA_LEVEL = 0;
/** The road's centre line stays at least this far inland. */
export const SHORE_KEEP = 22;

export interface CoastSpec {
  /** Which way the sea lies: +x (1, the driver's left) or -x (-1). */
  side: 1 | -1;
  /** 0 = all beaches, 1 = mostly cliffs. */
  cliffs: number;
}

export class Coast {
  constructor(
    private seed: number,
    readonly side: 1 | -1,
    readonly cliffs: number,
    /** The line the coast follows (endless roads meander). */
    private guide: (z: number) => number = () => 0,
  ) {}

  /** A low, sheltered stretch around this z where a harbour village sits. */
  cove: { z: number; half: number } | null = null;

  private coveAt(z: number): number {
    return this.cove ? smoothstep(this.cove.half + 220, this.cove.half, Math.abs(z - this.cove.z)) : 0;
  }

  /** Where rivers run out: the sea reaches in to meet each one, in an inlet
   *  `depth` deep that narrows inland from `half` either side of z. */
  mouths: { z: number; half: number; depth: number }[] = [];

  /** How far the river mouths push the shore inland, abreast of z. */
  private inletAt(z: number): number {
    let d = 0;
    for (const m of this.mouths) {
      const u = Math.abs(z - m.z) / m.half;
      if (u >= 1) continue;
      // A funnel: wide and shallow at the coast, a narrow channel inland.
      d = Math.max(d, m.depth * (1 - u) ** 1.6);
    }
    return d;
  }

  /** x of the shoreline abreast of z. */
  shoreX(z: number): number {
    const x = this.guide(z) + this.side * (80 + 55 * fbm(z / 260, 1.3, this.seed + 701, 2) + 24 * fbm(z / 80, 8.1, this.seed + 702, 2));
    return this.mouths.length ? x - this.side * this.inletAt(z) : x;
  }

  /** Metres inland of the shoreline (negative = out at sea). */
  inland(x: number, z: number): number {
    return (this.shoreX(z) - x) * this.side;
  }

  /** The x the road is steered toward. */
  roadX(z: number): number {
    return this.shoreX(z) - this.side * 62;
  }

  /** 0 = beach, 1 = cliff. */
  cliffAt(z: number): number {
    return smoothstep(-0.2, 0.2, fbm(z / 330, 2.7, this.seed + 703, 2) + (this.cliffs - 0.5) * 1.1) * (1 - this.coveAt(z));
  }

  /** 0..1: how sandy the ground is here (beaches and the sea bed). */
  sandAt(x: number, z: number): number {
    const d = this.inland(x, z);
    if (d < -1) return 1;
    return (1 - this.cliffAt(z)) * smoothstep(44, 30, d);
  }

  /**
   * Ground height, given the biome's rolling terrain `rel` there. `climb` is
   * the stage's height gain: cliffs rise with it, beaches stay at the sea.
   */
  height(x: number, z: number, rel: number, hilliness: number, climb = 0): number {
    const d = this.inland(x, z);
    const c = this.cliffAt(z);
    const up = Math.max(0, d);
    const lift = rel + hilliness * 0.3;
    let inland = 4 + (lift > 0 ? lift : lift * 0.08) + smoothstep(60, 420, up) * hilliness * 0.5;
    // In the cove the land lies flat and low down to the water.
    const flat = this.coveAt(z) * smoothstep(300, 140, up);
    inland = lerp(inland, 3.4, flat);
    climb *= 1 - flat;
    const bed = Math.max(-7, Math.min(0, d) * 0.07);
    const beach = d < 0 ? bed : lerp(d * 0.05, inland + climb * smoothstep(40, 220, d), smoothstep(24, 100, d));
    const top = 6 + this.cliffs * 12 + Math.max(0, rel) * 0.45 + climb;
    const plateau = lerp(top, Math.max(inland + climb, top * 0.7), smoothstep(20, 170, up));
    // Broken rock face: the edge is not a ruled line.
    const crag = fbm(x / 11, z / 11, this.seed + 704, 2) * 3;
    const cliff = lerp(Math.min(-1.2, bed - 1.5), plateau, smoothstep(-3, 4, d + crag));
    return SEA_LEVEL + lerp(beach, cliff, c);
  }
}

/** Extra large-scale relief of ultra-hilly roads: big ridges and deep valleys. */
export function reliefFor(seed: number, hilliness: number, x: number, z: number): number {
  return (fbm(x / 390, z / 390, seed + 501, 3) + fbm(x / 160, z / 160, seed + 502, 2) * 0.3) * (26 + hilliness * 0.5);
}

/** 0 for ordinary hills, up to 1 as `elevation` goes beyond 1 (to 1.6). */
export function ultraOf(elevation: number): number {
  return Math.max(0, Math.min(1, (elevation - 1) / 0.6));
}
