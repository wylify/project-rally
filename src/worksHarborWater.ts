// The sea in front of a harbor works (worksHarbor.ts): a basin along its quay,
// carved into whatever land lies there, and on out to the open sea where no
// road or other works is in the way. And its dry docks: below the sea, but dry.
//
//   HarborPlace   what the layout says of its water, moved into the world
//   HarborWater   asked by the stage: how low the ground is (`ground`), what stays
//                 dry (`dry`, `rows`), what the sea's own dressing keeps off (`has`)

import { clamp, fbm, smoothstep } from './noise';
import { outside, toLocal, toWorldAt } from './sites';
import type { SiteRect } from './sites';

/** Terrain cells (stage.ts). */
const CELL = 2.5;
/** Depth of the basin (m), and how far it runs on under the quay before the ground climbs there. */
const BED = -6.5;
const UNDER = 5;
const BANK = 0.85;
/** How far beyond its own water a works may open the land to the sea (m). */
const ON = 230;
/** The ground made behind it where the sea was: how high, and how far inland (m). */
const LAND = 2.6;
const FILL = 300;

export interface HarborPlace {
  /** The front: its middle on the quay's edge, local +x out over the water, hd half its length along z. */
  quay: SiteRect;
  /** 1: the water lies at the quay's +x. */
  side: 1 | -1;
  /** Water of its own: along the quay, and basins and canals cut into it. */
  wets: SiteRect[];
  /** Docks pumped dry. */
  docks: SiteRect[];
  /** Lips of leaps over water (m along the works' way): whoever falls short begins again well before them (stage.ts `runUp`). */
  leaps?: number[];
}

export function moveHarbor(h: HarborPlace, f: { x: number; z: number; rot: number }): HarborPlace {
  const go = (r: SiteRect): SiteRect => ({ ...r, ...toWorldAt(f, r.x, r.z), rot: r.rot + f.rot });
  return { ...h, quay: go(h.quay), wets: h.wets.map(go), docks: h.docks.map(go) };
}

export class HarborWater {
  readonly mid: { x: number; z: number; r: number };
  private readonly c: number;
  private readonly s: number;
  /** Landward of this (m from the quay) none of its water has a bank. */
  private readonly least: number = 0;

  /** `free` 0-1: how far a spot is from every road and works but this one. */
  constructor(readonly place: HarborPlace, private readonly free: (x: number, z: number) => number, private readonly seed: number) {
    let r = 0;
    const q = place.quay;
    [this.c, this.s] = [Math.cos(q.rot), Math.sin(q.rot)];
    for (const w of place.wets) {
      const p = toLocal(q, w.x, w.z);
      const turned = Math.abs(Math.sin(w.rot - q.rot)) > 0.5;
      this.least = Math.min(this.least, p.x * place.side - (turned ? w.hd : w.hw) - 70);
    }
    for (const w of place.wets) r = Math.max(r, Math.hypot(w.x - q.x, w.z - q.z) + w.hw + w.hd);
    this.mid = { x: q.x, z: q.z, r: r + ON };
  }

  /** The ground `h` at (x, z), lower where the works has its water. */
  ground(x: number, z: number, h: number): number {
    if ((x - this.mid.x) ** 2 + (z - this.mid.z) ** 2 > this.mid.r ** 2) return h;
    const q = this.place.quay;
    const [dx, dz] = [x - q.x, z - q.z];
    const out = (dx * this.c - dz * this.s) * this.place.side;
    const beside = Math.abs(dx * this.s + dz * this.c);
    if ((out < this.least && h >= LAND) || out < -FILL || beside > q.hd + 90) return h;
    // Between it and the old shore no water is left standing.
    if (out < 0 && h < LAND && !this.dry(x, z, 2)) h += (LAND - h) * smoothstep(q.hd + 90, q.hd + 10, beside) * smoothstep(-FILL, -FILL + 60, out);
    if (h <= BED) return h;
    let d = 60;
    for (const w of this.place.wets) {
      if ((x - w.x) ** 2 + (z - w.z) ** 2 > (w.hw + w.hd + d) ** 2) continue;
      d = Math.min(d, outside(w, x, z));
      if (d <= UNDER) return BED;
    }
    const y = BED + BANK * (d - UNDER);
    if (y < h) h = y;
    // On out to the sea, a little narrower with every metre; its shores are not ruled lines.
    if (out < 20) return h;
    const edge = q.hd + fbm(x / 60, z / 60, this.seed, 2) * 26 - out * 0.12 - beside;
    const k = smoothstep(-10, 16, edge) * smoothstep(ON + 60, ON - 10, out) * smoothstep(0.02, 0.25, this.free(x, z));
    return k > 0 ? Math.min(h, h + (BED - h) * k) : h;
  }

  /** Below the sea and dry. */
  dry(x: number, z: number, pad = 0.4): boolean {
    return this.place.docks.some((d) => outside(d, x, z) < pad);
  }

  /** Rows of terrain cells under which a dock lies: [x0, x1, z]. */
  rows(ox: number, oz: number): [number, number, number][] {
    const out: [number, number, number][] = [];
    for (const d of this.place.docks) {
      const [c, s] = [Math.abs(Math.cos(d.rot)), Math.abs(Math.sin(d.rot))];
      const [ex, ez] = [d.hw * c + d.hd * s, d.hw * s + d.hd * c];
      for (let j = Math.floor((d.z - ez - oz) / CELL); j <= Math.floor((d.z + ez - oz) / CELL); j++) {
        // (Every cell the dock reaches into: what is open beyond its walls lies under the quay.)
        let [from, to] = [Infinity, -Infinity];
        for (let i = Math.floor((d.x - ex - ox) / CELL); i <= Math.floor((d.x + ex - ox) / CELL); i++) {
          if (outside(d, ox + (i + 0.5) * CELL, oz + (j + 0.5) * CELL) > CELL * 0.71) continue;
          from = Math.min(from, i);
          to = Math.max(to, i + 1);
        }
        if (to > from) out.push([ox + from * CELL, ox + to * CELL, oz + j * CELL]);
      }
    }
    return out;
  }

  /** Within the works' own waters or on its ground (grown by `pad` m): nothing of the open shore belongs there. */
  has(x: number, z: number, pad = 0): boolean {
    const p = toLocal(this.place.quay, x, z);
    const out = p.x * this.place.side;
    return Math.abs(p.z) < this.place.quay.hd + pad && out > -FILL && out < clamp(ON, 0, 400) + pad;
  }
}
