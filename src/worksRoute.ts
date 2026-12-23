// The driven line of a generated works (worksPlan.ts): way points with a
// radius at each become straights and arcs, sampled every metre, with the
// turns the co-driver calls and the time a good driver takes.

/** A point the way goes by. */
export interface WayPt {
  x: number;
  z: number;
  /** Height over the ground of the pad it is on (a guess for picking the floor). */
  up: number;
  /** Half the width of the marked way. */
  hw: number;
  /** Radius it is rounded with, where the way turns here. */
  r: number;
  /** The space it belongs to. */
  space: number;
}

/** A turn: + right, - left (degrees). */
export interface Turn {
  from: number;
  len: number;
  deg: number;
  r: number;
}

export interface Way {
  xs: number[];
  zs: number[];
  heads: number[];
  hw: number[];
  up: number[];
  /** Which space each sample is in. */
  space: number[];
  turns: Turn[];
  /** The sample nearest each way point. */
  at: number[];
  /** The way point each sample comes to next. */
  next: number[];
}

/** The way's straights, how far it turns at each point (0 at both ends) and how far before and after that the arc begins. */
function corners(pts: readonly WayPt[]): { seg: { len: number; h: number }[]; bend: number[]; tan: number[] } {
  const n = pts.length;
  const seg: { len: number; h: number }[] = [];
  for (let i = 0; i + 1 < n; i++) {
    const [dx, dz] = [pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z];
    seg.push({ len: Math.hypot(dx, dz), h: Math.atan2(dx, dz) });
  }
  // Tangent lengths, cut back where two arcs would run into each other.
  const bend = pts.map((_, i) => {
    if (i === 0 || i === n - 1) return 0;
    const d = seg[i].h - seg[i - 1].h;
    return Math.atan2(Math.sin(d), Math.cos(d));
  });
  const tan = bend.map((d, i) => (Math.abs(d) < 0.002 ? 0 : pts[i].r * Math.tan(Math.min(1.45, Math.abs(d) / 2))));
  for (let pass = 0; pass < 3; pass++)
    for (let i = 0; i + 1 < n; i++) {
      const sum = tan[i] + tan[i + 1];
      if (sum <= seg[i].len) continue;
      const k = seg[i].len / sum;
      tan[i] *= k;
      tan[i + 1] *= k;
    }
  return { seg, bend, tan };
}

/** The tightest corner of any size on `pts` (its radius, m), once arcs make room for each other. */
export function tightest(pts: readonly WayPt[]): number {
  const { bend, tan } = corners(pts);
  let r = Infinity;
  bend.forEach((d, i) => {
    if (Math.abs(d) > 0.12) r = Math.min(r, tan[i] / Math.tan(Math.min(1.45, Math.abs(d) / 2)));
  });
  return r;
}

/** Rounds the corners of `pts` and samples the line every metre. */
export function sampleWay(pts: readonly WayPt[]): Way {
  const n = pts.length;
  const { seg, bend, tan } = corners(pts);
  type Piece = { len: number; x: number; z: number; h: number; k: number };
  const pieces: Piece[] = [];
  const where: number[] = [0];
  const turns: Turn[] = [];
  let s = 0;
  for (let i = 0; i + 1 < n; i++) {
    const { h, len } = seg[i];
    const go = len - tan[i] - tan[i + 1];
    if (go > 1e-4) pieces.push({ len: go, x: pts[i].x + Math.sin(h) * tan[i], z: pts[i].z + Math.cos(h) * tan[i], h, k: 0 });
    s += Math.max(0, go);
    const j = i + 1;
    if (tan[j] > 0) {
      const r = tan[j] / Math.tan(Math.min(1.45, Math.abs(bend[j]) / 2));
      const arc = Math.abs(bend[j]) * r;
      pieces.push({ len: arc, x: pts[j].x - Math.sin(h) * tan[j], z: pts[j].z - Math.cos(h) * tan[j], h, k: Math.sign(bend[j]) / r });
      // (A turn to the right lowers the heading.)
      const deg = (-bend[j] * 180) / Math.PI;
      const last = turns[turns.length - 1];
      if (last && Math.sign(last.deg) === Math.sign(deg) && s - (last.from + last.len) < 2.5 && Math.abs(Math.log(last.r / r)) < 0.35) {
        last.len = s + arc - last.from;
        last.deg += deg;
      } else if (Math.abs(deg) > 4) turns.push({ from: s, len: arc, deg, r });
      where.push(s + arc / 2);
      s += arc;
    } else where.push(s);
  }
  const N = Math.max(2, Math.round(s) + 1);
  const step = s / (N - 1);
  const out: Way = { xs: [], zs: [], heads: [], hw: [], up: [], space: [], turns: [], next: [], at: where.map((v) => Math.min(N - 1, Math.round(v / step))) };
  let q = 0;
  let base = 0;
  let w = 0;
  for (let i = 0; i < N; i++) {
    const at = Math.min(i * step, s - 1e-6);
    while (q < pieces.length - 1 && at > base + pieces[q].len) base += pieces[q++].len;
    const p = pieces[q];
    const m = at - base;
    let h = p.h;
    if (p.k) {
      h = p.h + p.k * m;
      out.xs.push(p.x + (Math.cos(p.h) - Math.cos(h)) / p.k);
      out.zs.push(p.z + (Math.sin(h) - Math.sin(p.h)) / p.k);
    } else {
      out.xs.push(p.x + Math.sin(h) * m);
      out.zs.push(p.z + Math.cos(h) * m);
    }
    out.heads.push(h);
    while (w < n - 2 && where[w + 1] <= at) w++;
    const t = Math.max(0, Math.min(1, (at - where[w]) / (where[w + 1] - where[w] || 1)));
    out.hw.push(pts[w].hw + (pts[w + 1].hw - pts[w].hw) * t);
    out.up.push(pts[w].up + (pts[w + 1].up - pts[w].up) * t);
    out.space.push(pts[w + 1].space);
    out.next.push(w + 1);
  }
  // Headings run on without jumps of a full turn.
  for (let i = 1; i < N; i++) {
    const d = out.heads[i] - out.heads[i - 1];
    out.heads[i] = out.heads[i - 1] + Math.atan2(Math.sin(d), Math.cos(d));
  }
  out.turns = turns.map((t) => ({ ...t, from: Math.round(t.from / step), len: Math.max(2, Math.round(t.len / step)) }));
  return out;
}

/** Seconds from the first sample to each: as fast as grip, engine and brakes allow a good driver. */
export function wayTime(w: Pick<Way, 'xs' | 'heads'>, grip: (i: number) => number, v0 = 22): { t: Float64Array; v: Float64Array } {
  const n = w.xs.length;
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const [a, b] = [Math.max(0, i - 4), Math.min(n - 1, i + 4)];
    const k = Math.abs(w.heads[b] - w.heads[a]) / Math.max(1, b - a);
    v[i] = Math.min(42, Math.sqrt((grip(i) * 0.86 * 9.81) / Math.max(1e-4, k)));
  }
  v[0] = Math.min(v[0], v0);
  // (About 5 m/s2 away from a corner, less at speed.)
  for (let i = 1; i < n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * Math.max(1.6, 5.4 - v[i - 1] * 0.1) * Math.min(1, grip(i))));
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * 6.5 * grip(i)));
  const t = new Float64Array(n);
  for (let i = 1; i < n; i++) t[i] = t[i - 1] + 2 / (v[i] + v[i - 1]);
  return { t, v };
}
