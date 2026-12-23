// Where on its way through a works a car is. The way passes over, under and
// close beside itself there, and a car may leave it past the markers and come
// back on it further along, so "the nearest sample" alone does not do.

/** The samples of one works by place. */
export class SampleIndex {
  private readonly grid = new Map<number, number[]>();
  private readonly out = { i: -1, d: Infinity };

  constructor(private readonly xs: readonly number[], private readonly zs: readonly number[], readonly from: number) {
    xs.forEach((x, i) => {
      const q = Math.floor(x / 8) * 65536 + Math.floor(zs[i] / 8);
      const l = this.grid.get(q);
      if (l) l.push(i);
      else this.grid.set(q, [i]);
    });
  }

  /** The stage's sample nearest (x, z), by preference at height `level` (NaN: any), and how far away it lies on the map. The result is reused. */
  near(x: number, z: number, level: number, ys: ArrayLike<number>): { i: number; d: number } {
    const [cx, cz] = [Math.floor(x / 8), Math.floor(z / 8)];
    let best = Infinity;
    let at = -1;
    let flat = Infinity;
    for (let ring = 0; ring < 90; ring++) {
      if (((ring - 1) * 8) ** 2 > best) break;
      for (let a = -ring; a <= ring; a++)
        for (let b = -ring; b <= ring; b += Math.abs(a) === ring ? 1 : 2 * ring || 1)
          for (const i of this.grid.get((cx + a) * 65536 + cz + b) ?? NONE) {
            const d = (this.xs[i] - x) ** 2 + (this.zs[i] - z) ** 2;
            const dy = Number.isNaN(level) ? 0 : Math.max(0, Math.abs(ys[this.from + i] - level) - 1.2) * 5;
            const c = d + dy * dy;
            if (c < best) [best, at, flat] = [c, i, d];
          }
    }
    this.out.i = at < 0 ? -1 : at + this.from;
    this.out.d = Math.sqrt(flat);
    return this.out;
  }
}
const NONE: number[] = [];

/** The road as progress needs it (stage.ts). */
interface Road {
  sites?: readonly { a: number; b: number; samples?: SampleIndex }[];
  xs: ArrayLike<number>;
  ys: ArrayLike<number>;
  zs: ArrayLike<number>;
  dxs: ArrayLike<number>;
  dzs: ArrayLike<number>;
  length: number;
}
interface Mover {
  p: { x: number; y: number; z: number };
  v: { x: number; z: number };
}

/** This far off the way it is not followed any more by itself, and this near another stretch counts as being on that (m). */
const OFF = 14;
const ON = 6;
/** ...once driven for this long (s). */
const HOLD = 0.3;

/**
 * Follows a car along a stage with works. From sample to sample on the way; a
 * car that has left it past the markers and drives on another stretch, that
 * stretch's way round, counts as being there, with the sectors in between.
 */
export class WayFollower {
  private there = 0;
  private at = -1;
  /** How far the car is from the way where it is counted (m). */
  off = 0;

  /** Is sample i in a works, or just before or after one? */
  static near(r: Road, i: number, pad = 60): boolean {
    return !!r.sites?.some((s) => i >= s.a - pad && i <= s.b + pad);
  }

  /** The sample the car is at, coming from `i`. */
  step(r: Road, car: Mover, i: number, dt: number): number {
    const cost = (k: number) => {
      const dy = Math.max(0, Math.abs(r.ys[k] - car.p.y) - 1.8) * 4;
      return (r.xs[k] - car.p.x) ** 2 + (r.zs[k] - car.p.z) ** 2 + dy * dy;
    };
    let best = Infinity;
    let on = i;
    // (Nearest by going there, not by jumping: a leg close beside this one is another place.)
    for (const way of [1, -1])
      for (let k = i, n = 0; n < 90 && k >= 0 && k < r.length; k += way, n++) {
        const c = cost(k) + n * 0.4;
        if (c < best) [best, on] = [c, k];
      }
    this.off = Math.hypot(r.xs[on] - car.p.x, r.zs[on] - car.p.z);
    if (this.off < OFF) {
      this.there = 0;
      this.at = -1;
      return on;
    }
    // Off it: somewhere else on it?
    let far = -1;
    let d = ON;
    for (const s of r.sites ?? []) {
      if (!s.samples || Math.abs(r.xs[s.a] - car.p.x) + Math.abs(r.zs[s.a] - car.p.z) > 3000) continue;
      const q = s.samples.near(car.p.x, car.p.z, car.p.y, r.ys);
      if (q.i >= 0 && q.d < d && Math.abs(r.ys[q.i] - car.p.y) < 1.8) [far, d] = [q.i, q.d];
    }
    const v = Math.hypot(car.v.x, car.v.z);
    if (far < 0 || v < 2 || car.v.x * r.dxs[far] + car.v.z * r.dzs[far] < v * 0.4 || (this.at >= 0 && Math.abs(far - this.at) > 40)) {
      this.there = 0;
      this.at = far;
      // (Lost altogether: stay where it was last.)
      return this.off < 60 ? on : i;
    }
    this.at = far;
    this.there += dt;
    if (this.there < HOLD) return this.off < 60 ? on : i;
    this.there = 0;
    this.off = d;
    return far;
  }
}
