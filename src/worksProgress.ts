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
