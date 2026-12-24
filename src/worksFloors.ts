// The floors of a generated works: which one is under a car, how high, and
// what it is made of. Several may lie above each other; `level` says how high
// whoever asks is (NaN: nobody in particular, the ground).

import type { Biome, Surface } from './biomes';
import { roadSurface } from './features';
import type { FloorKind, SiteArea, SiteSpiral } from './siteTypes';

/** A floor up to this far over the middle of a car still carries it (m). */
export const STEP_UP = 0.7;
const CELL = 8;

/** A winding ramp set down: heights absolute. */
export interface Spiral extends SiteSpiral {
  kind: FloorKind;
  inside: number;
}

/** What lies under a point. */
export interface FloorHit {
  y: number;
  kind: FloorKind;
  inside: number;
  /** Which floor: 0 the ground, 1 and up over it, -1 under it. */
  level: number;
  /** Index into the areas, or -1 on a spiral. */
  area: number;
}

export function inPoly(p: readonly (readonly [number, number])[], x: number, z: number, pad = 0.02): boolean {
  // (Corners anticlockwise from above: the inside lies to one side of every edge.)
  let sign = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(ex, ez);
    if (l < 1e-6) continue;
    const d = (ex * (z - a[1]) - ez * (x - a[0])) / l;
    if (Math.abs(d) <= pad) continue;
    if (sign === 0) sign = Math.sign(d);
    else if (sign !== Math.sign(d)) return false;
  }
  return true;
}

/** Height of a winding ramp at (x, z), its turn nearest to `level`; NaN beside it. */
export function spiralHeight(s: SiteSpiral, x: number, z: number, level: number): number {
  const [dx, dz] = [x - s.x, z - s.z];
  const d = Math.hypot(dx, dz);
  if (Math.abs(d - s.r) > s.half) return NaN;
  const way = Math.sign(s.turn);
  const all = Math.abs(s.turn);
  let a = (Math.atan2(dx, dz) - s.from) * way;
  a -= Math.floor(a / (2 * Math.PI)) * 2 * Math.PI;
  let best = NaN;
  // (A little past either end it runs on level.)
  for (const q of [a - 2 * Math.PI, a, a + 2 * Math.PI, a + 4 * Math.PI, a + 6 * Math.PI]) {
    if (q < -0.12 || q > all + 0.12) continue;
    const y = s.y0 + (s.y1 - s.y0) * Math.max(0, Math.min(1, q / all));
    if (Number.isNaN(level)) best = Number.isNaN(best) ? y : Math.min(best, y);
    else if (y <= level + STEP_UP && !(y <= best)) best = y;
  }
  return best;
}

export class Floors {
  private readonly grid = new Map<number, number[]>();
  readonly hit: FloorHit = { y: 0, kind: 'slab', inside: -1, level: 0, area: -1 };

  constructor(readonly areas: readonly SiteArea[], readonly spirals: readonly Spiral[]) {
    areas.forEach((a, k) => {
      let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const [x, z] of a.poly) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
      for (let i = Math.floor((x0 - 0.1) / CELL); i <= Math.floor((x1 + 0.1) / CELL); i++)
        for (let j = Math.floor((z0 - 0.1) / CELL); j <= Math.floor((z1 + 0.1) / CELL); j++) {
          const q = i * 65536 + j;
          const list = this.grid.get(q);
          if (list) list.push(k);
          else this.grid.set(q, [k]);
        }
    });
  }

  private near(x: number, z: number): readonly number[] {
    return this.grid.get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL)) ?? NONE;
  }

  /** The height of the floor that carries whoever is at height `level` over (x, z), or NaN where there is none. Fills `hit`. */
  at(x: number, z: number, level: number): number {
    let y = NaN;
    const h = this.hit;
    for (const k of this.near(x, z)) {
      const a = this.areas[k];
      const own = a.level ?? 0;
      if (Number.isNaN(level) && own !== 0) continue;
      const v = a.y + a.gx * (x - a.poly[0][0]) + a.gz * (z - a.poly[0][1]);
      if (v > level + STEP_UP || v <= y || !inPoly(a.poly, x, z)) continue;
      y = v;
      h.y = v;
      h.kind = a.kind;
      h.inside = a.inside;
      h.level = own;
      h.area = k;
    }
    if (!Number.isNaN(level))
      for (const s of this.spirals) {
        const v = spiralHeight(s, x, z, level);
        if (Number.isNaN(v) || v <= y) continue;
        y = v;
        h.y = v;
        h.kind = s.kind;
        h.inside = s.inside;
        h.level = Math.max(0, Math.round((v - s.y0) / 5));
        h.area = -1;
      }
    return y;
  }

  /** Every floor over or under (x, z), lowest first. */
  all(x: number, z: number, out: { y: number; area: number }[] = []): { y: number; area: number }[] {
    out.length = 0;
    for (const k of this.near(x, z)) {
      const a = this.areas[k];
      if (inPoly(a.poly, x, z)) out.push({ y: a.y + a.gx * (x - a.poly[0][0]) + a.gz * (z - a.poly[0][1]), area: k });
    }
    for (const s of this.spirals)
      for (let y = s.y0, n = 0; n < 5; n++) {
        const v = spiralHeight(s, x, z, y + 0.1 - STEP_UP + n * 5);
        if (!Number.isNaN(v) && !out.some((o) => Math.abs(o.y - v) < 0.3)) out.push({ y: v, area: -1 });
      }
    return out.sort((p, q) => p.y - q.y);
  }
}
const NONE: readonly number[] = [];

// ---------------------------------------------------------------- what they are made of
const S = (name: string, grip: number, rolling: number, slipPeak: number, falloff: number, bumpiness: number): Surface => ({ name, grip, rolling, slipPeak, falloff, bumpiness });

// (The last word of a name says what tires, dust and sound take it for.)
const OWN: Record<FloorKind, Surface> = {
  slab: S('concrete', 0.98, 0.012, 0.14, 0.78, 0.008),
  polished: S('polished concrete', 0.84, 0.011, 0.12, 0.8, 0.002),
  broken: S('broken concrete', 0.88, 0.02, 0.16, 0.82, 0.05),
  gravel: S('gravel', 0.8, 0.02, 0.18, 0.84, 0.026),
  cinder: S('cinder gravel', 0.74, 0.024, 0.19, 0.86, 0.02),
  dirt: S('dirt gravel', 0.78, 0.022, 0.18, 0.85, 0.03),
  sand: S('sand road', 0.68, 0.04, 0.2, 0.86, 0.03),
  coal: S('coal gravel', 0.66, 0.03, 0.2, 0.86, 0.022),
  plate: S('steel plate', 0.8, 0.01, 0.12, 0.76, 0.012),
  grating: S('steel grating', 0.9, 0.014, 0.14, 0.8, 0.018),
  cobbles: S('cobbles', 0.9, 0.016, 0.16, 0.8, 0.02),
  tarmac: S('tarmac', 1.02, 0.012, 0.14, 0.78, 0.008),
  grass: S('grass', 0.62, 0.045, 0.2, 0.86, 0.04),
};

/** Floors that let the wheels dig in and throw dust. */
export const looseFloor = (k: FloorKind): boolean => k === 'gravel' || k === 'cinder' || k === 'dirt' || k === 'sand' || k === 'coal';

/** The grip and feel of the floors in one weather: `film` the spots of oil, water and dust. */
export class FloorSurfaces {
  private readonly made = new Map<string, Surface>();

  constructor(private readonly b: Biome) {}

  of(kind: FloorKind, dry: boolean, film: 'oil' | 'water' | 'dust' | null): Surface {
    const key = `${kind}${dry ? 1 : 0}${film ?? ''}`;
    let s = this.made.get(key);
    if (!s) {
      const base = OWN[kind];
      // As wet or slippery as the land's own road is today; under a roof it is dry.
      const like = looseFloor(kind) ? 'gravel' : 'concrete';
      const k = dry ? 1 : roadSurface(like, this.b).grip / (like === 'gravel' ? 0.82 : 0.98);
      const steel = kind === 'plate' && !dry && k < 0.97 ? 0.86 : 1;
      s = { ...base, grip: base.grip * k * steel };
      if (film === 'oil') s = { ...s, name: `oily ${base.name}`, grip: s.grip * 0.62, falloff: 0.92 };
      else if (film === 'water') s = { ...s, name: 'puddle', grip: s.grip * 0.8, rolling: 0.045, bumpiness: 0.01 };
      else if (film === 'dust') s = { ...s, name: `dusty ${base.name}`, grip: s.grip * 0.86 };
      this.made.set(key, s);
    }
    return s;
  }
}
