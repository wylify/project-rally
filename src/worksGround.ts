// How a generated works lies on the land: which height each of its terraces
// gets, everything on them lifted to it, and the ground shaped round them.

import { clamp, smoothstep } from './noise';
import { outside, toLocal, toWorldAt } from './sites';
import type { SiteProp, SiteRect } from './sites';
import type { SiteGood } from './siteYard';
import type { SiteArea, SiteBuilding, SiteLoose, SiteMachine, SiteMarker, SiteSpiral, SiteStep, FloorKind } from './siteTypes';
import { eased } from './worksLay';
import type { Floor, On, Pad } from './worksLay';
import type { PitField } from './worksPit';

/** Everything of a works, heights still over the ground of the pad `p` it stands on. */
export interface Parts {
  pads: Pad[];
  floors: Floor[];
  buildings: On<SiteBuilding>[];
  props: On<SiteProp>[];
  goods: On<SiteGood>[];
  markers: On<SiteMarker>[];
  steps: On<SiteStep>[];
  loose: On<SiteLoose>[];
  machines: On<SiteMachine>[];
  spirals: On<SiteSpiral & { kind: FloorKind; inside: number }>[];
  /** Fences, each end on its pad. */
  fence: { x0: number; z0: number; x1: number; z1: number; p: number }[];
  /** Where two pads touch: a step comes here if their heights differ. */
  seams: { x0: number; z0: number; x1: number; z1: number; p: number; q: number }[];
  terraces: number;
  ties: [number, number][];
  digs: { from: number; to: number; dy: number }[];
  /** The driven line: height over the pad, and which pad, per sample. */
  up: number[];
  on: number[];
}

/** Steepest a sloping lane between two terraces gets, on average. */
const GRADE = 0.085;
/** ...and on a hill. */
export const HILL_GRADE = 0.105;
/** How far a terrace lies from the land at most, where it can be helped (m). */
const DIG = 5;

/** The height of each terrace on land `h(x, z)`. */
export function terraceHeights(s: Pick<Parts, 'pads' | 'terraces' | 'ties' | 'digs'>, land: (x: number, z: number) => number, lowest = -Infinity, steep = GRADE): number[] {
  const n = s.terraces;
  // Terraces tied to each other move as one, each a fixed way over the first.
  const root = Array.from({ length: n }, (_, i) => i);
  const over = new Array<number>(n).fill(0);
  const find = (i: number): number => {
    if (root[i] === i) return i;
    const r = find(root[i]);
    over[i] += over[root[i]];
    root[i] = r;
    return r;
  };
  const join = (a: number, b: number, dy: number) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra === rb) return;
    // h(b) = h(a) + dy
    over[rb] = over[a] + dy - over[b];
    root[rb] = ra;
  };
  for (const d of s.digs) join(d.from, d.to, d.dy);
  for (const [a, b] of s.ties) join(a, b, 0);
  const want = new Array<number>(n).fill(0);
  const size = new Array<number>(n).fill(0);
  const least = new Array<number>(n).fill(Infinity);
  const most = new Array<number>(n).fill(-Infinity);
  for (const p of s.pads) {
    if (p.a !== p.b) continue;
    const g = find(p.a);
    let sum = 0;
    for (const u of [-0.8, 0, 0.8]) for (const v of [-0.8, 0, 0.8]) {
      const q = toWorldAt(p, u * p.hw, v * p.hd);
      const y = land(q.x, q.z);
      sum += y;
      least[g] = Math.min(least[g], y - over[p.a]);
      most[g] = Math.max(most[g], y - over[p.a]);
    }
    // (A pit is measured from its rim.)
    const area = p.hw * p.hd * (s.digs.length && Math.abs(over[p.a]) > 1 ? 0.12 : 1);
    want[g] += (sum / 9 - over[p.a]) * area;
    size[g] += area;
  }
  const h = want.map((w, i) => (size[i] ? w / size[i] : 0));
  const links = s.pads.filter((p) => p.a !== p.b).map((p) => ({ a: find(p.a), b: find(p.b), oa: over[p.a], ob: over[p.b], most: steep * p.hd * 2 })).filter((l) => l.a !== l.b);
  // (A terrace with no ground of its own goes by its neighbour.)
  for (const l of links) {
    if (!size[l.a]) h[l.a] = h[l.b] + l.ob - l.oa;
    if (!size[l.b]) h[l.b] = h[l.a] + l.oa - l.ob;
  }
  for (let pass = 0; pass < 200; pass++) {
    let worst = 0;
    // Nowhere dug in or built up by more than has to be: between its highest and its lowest ground.
    if (!s.digs.length && pass < 120)
      for (let g = 0; g < n; g++) {
        if (!size[g]) continue;
        const [lo, hi] = [most[g] - DIG, least[g] + DIG];
        const to = lo > hi ? (lo + hi) / 2 : clamp(h[g], lo, hi);
        worst = Math.max(worst, Math.abs(to - h[g]));
        h[g] = to;
      }
    for (const l of links) {
      const d = h[l.b] + l.ob - (h[l.a] + l.oa);
      const e = Math.abs(d) - l.most;
      if (e <= 0) continue;
      worst = Math.max(worst, e);
      const k = (size[l.b] || 1) / ((size[l.a] || 1) + (size[l.b] || 1));
      h[l.a] += Math.sign(d) * e * k;
      h[l.b] -= Math.sign(d) * e * (1 - k);
    }
    if (worst < 0.01) break;
  }
  const out = Array.from({ length: n }, (_, i) => h[find(i)] + over[i]);
  // By the sea all of it stays dry.
  const low = Math.min(...out);
  return low < lowest ? out.map((v) => Math.max(v, lowest)) : out;
}

/** The ground of pad `p` at (x, z), given the terraces' heights. */
export function padY(p: Pad, H: readonly number[], x: number, z: number): number {
  if (p.a === p.b) return H[p.a];
  const t = toLocal(p, x, z).z / (2 * p.hd) + 0.5;
  return H[p.a] + (H[p.b] - H[p.a]) * eased(t);
}

/** All of a works at its real height. */
export interface Lifted {
  areas: SiteArea[];
  spirals: (SiteSpiral & { kind: FloorKind; inside: number })[];
  buildings: SiteBuilding[];
  props: SiteProp[];
  goods: SiteGood[];
  markers: SiteMarker[];
  steps: SiteStep[];
  loose: SiteLoose[];
  machines: SiteMachine[];
  fence: { x0: number; z0: number; x1: number; z1: number; y0: number; y1: number }[];
}

export function lift(s: Parts, H: readonly number[]): Lifted {
  const at = (p: number, x: number, z: number) => padY(s.pads[p], H, x, z);
  const up = <T extends { x: number; y: number; z: number; p: number }>(o: T): T => ({ ...o, y: o.y + at(o.p, o.x, o.z) });
  const areas = s.floors.map((f): SiteArea => {
    const p = s.pads[f.p];
    const a = { id: f.id, poly: f.poly, y: f.y, gx: f.gx, gz: f.gz, kind: f.kind, films: f.films, inside: f.inside, level: f.level };
    const [q0, q1] = [f.poly[0], f.poly[1]];
    a.y += padY(p, H, q0[0], q0[1]);
    if (p.a !== p.b) {
      const l = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]);
      const g = (padY(p, H, q1[0], q1[1]) - padY(p, H, q0[0], q0[1])) / l;
      a.gx += (g * (q1[0] - q0[0])) / l;
      a.gz += (g * (q1[1] - q0[1])) / l;
    }
    return a;
  });
  const steps = s.steps.map((t): SiteStep => {
    const [a, b] = [t.pts[0], t.pts[t.pts.length - 1]];
    const [y0, y1] = [at(t.p, a[0], a[1]), at(t.p, b[0], b[1])];
    return { pts: t.pts, kind: t.kind, ...(t.low ? { low: t.low } : {}), ...(t.quay ? { quay: t.quay } : {}), top: [t.top[0] + y0, t.top[1] + y1], foot: [t.foot[0] + y0, t.foot[1] + y1] };
  });
  // Between two terraces: the higher one's edge.
  for (const m of s.seams) {
    const [a0, a1] = [at(m.p, m.x0, m.z0), at(m.p, m.x1, m.z1)];
    const [b0, b1] = [at(m.q, m.x0, m.z0), at(m.q, m.x1, m.z1)];
    if (Math.max(Math.abs(a0 - b0), Math.abs(a1 - b1)) < 0.1) continue;
    steps.push({ pts: [[m.x0, m.z0], [m.x1, m.z1]], top: [Math.max(a0, b0), Math.max(a1, b1)], foot: [Math.min(a0, b0), Math.min(a1, b1)], kind: s.digs.length ? 'rock' : 'wall' });
  }
  return {
    areas,
    steps,
    spirals: s.spirals.map((q) => {
      const y = at(q.p, q.x, q.z);
      return { ...q, y0: q.y0 + y, y1: q.y1 + y };
    }),
    buildings: s.buildings.map(up),
    props: s.props.map(up),
    goods: s.goods.map(up),
    loose: s.loose.map(up),
    machines: s.machines.map((o) => ({ ...up(o), to: o.to && [o.to[0], o.to[1] + at(o.p, o.to[0], o.to[2]), o.to[2]] })),
    markers: s.markers.map((m) => ({ kind: m.kind, solid: m.solid, pts: m.pts.map(([x, y, z]): [number, number, number] => [x, y + at(m.p, x, z), z]) })),
    fence: s.fence.map((f) => ({ x0: f.x0, z0: f.z0, x1: f.x1, z1: f.z1, y0: at(f.p, f.x0, f.z0), y1: at(f.p, f.x1, f.z1) })),
  };
}

/** The parts set down with the works' own frame at `f`. */
export function moveParts(s: Parts, f: { x: number; z: number; rot: number }): Parts {
  const pt = (x: number, z: number) => toWorldAt(f, x, z);
  const go = <T extends { x: number; z: number; rot: number }>(o: T): T => ({ ...o, ...pt(o.x, o.z), rot: o.rot + f.rot });
  const xz = ([x, z]: [number, number]): [number, number] => {
    const p = pt(x, z);
    return [p.x, p.z];
  };
  const ends = <T extends { x0: number; z0: number; x1: number; z1: number }>(o: T): T => {
    const [a, b] = [pt(o.x0, o.z0), pt(o.x1, o.z1)];
    return { ...o, x0: a.x, z0: a.z, x1: b.x, z1: b.z };
  };
  const [c, n] = [Math.cos(f.rot), Math.sin(f.rot)];
  return {
    ...s,
    pads: s.pads.map(go),
    floors: s.floors.map((o) => ({ ...o, poly: o.poly.map(xz), gx: o.gx * c + o.gz * n, gz: -o.gx * n + o.gz * c, films: o.films.map((q) => ({ ...q, ...pt(q.x, q.z) })) })),
    buildings: s.buildings.map(go),
    props: s.props.map(go),
    goods: s.goods.map(go),
    loose: s.loose.map(go),
    machines: s.machines.map((o) => {
      const t = o.to && pt(o.to[0], o.to[2]);
      return { ...go(o), to: t && [t.x, o.to![1], t.z] };
    }),
    markers: s.markers.map((o) => ({ ...o, pts: o.pts.map(([x, y, z]) => { const p = pt(x, z); return [p.x, y, p.z]; }) })),
    steps: s.steps.map((o) => ({ ...o, pts: o.pts.map(xz) })),
    spirals: s.spirals.map((o) => ({ ...o, ...pt(o.x, o.z), from: o.from + f.rot })),
    fence: s.fence.map(ends),
    seams: s.seams.map(ends),
  };
}

// ---------------------------------------------------------------- the land round it
/** Terrain cells (stage.ts). */
const CELL = 2.5;
/** How far round its yards the land eases to them where a quarry shapes it (m). */
const PIT_SIDE = 14;
/** The furthest corner of a terrain triangle from a point in it, and a little. */
const NEAR = CELL * 1.42;

/** The land under and round one works. */
export class WorksLand {
  private readonly rims: number[];
  readonly reach: number;
  readonly mid: { x: number; z: number; r: number };
  /** Ground floors by cell. */
  private readonly grid = new Map<number, number[]>();

  constructor(private readonly pads: readonly Pad[], private readonly H: readonly number[], private readonly areas: readonly SiteArea[], land: (x: number, z: number) => number, private readonly pit: { field: PitField; y: number } | null = null) {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    this.rims = pads.map((p) => {
      const r = Math.hypot(p.hw, p.hd);
      [x0, x1, z0, z1] = [Math.min(x0, p.x - r), Math.max(x1, p.x + r), Math.min(z0, p.z - r), Math.max(z1, p.z + r)];
      if (pit) return PIT_SIDE;
      let most = 0;
      for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) {
        const q = toWorldAt(p, u * p.hw, v * p.hd);
        most = Math.max(most, Math.abs(land(q.x, q.z) - padY(p, H, q.x, q.z)));
      }
      return clamp(most * 3, 18, 90);
    });
    this.reach = Math.max(...this.rims);
    if (pit) {
      const f = pit.field;
      [x0, x1, z0, z1] = [Math.min(x0, f.x0), Math.max(x1, f.x0 + f.nx * CELL), Math.min(z0, f.z0), Math.max(z1, f.z0 + f.nz * CELL)];
    }
    this.mid = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 + this.reach };
    areas.forEach((a, k) => {
      if (a.level) return;
      const xs = a.poly.map((q) => q[0]);
      const zs = a.poly.map((q) => q[1]);
      for (let i = Math.floor((Math.min(...xs) - NEAR) / 10); i <= Math.floor((Math.max(...xs) + NEAR) / 10); i++)
        for (let j = Math.floor((Math.min(...zs) - NEAR) / 10); j <= Math.floor((Math.max(...zs) + NEAR) / 10); j++) {
          const q = i * 65536 + j;
          const list = this.grid.get(q);
          if (list) list.push(k);
          else this.grid.set(q, [k]);
        }
    });
  }

  /** The land `h` at (x, z) brought to the terraces' heights. */
  ground(x: number, z: number, h: number): number {
    if ((x - this.mid.x) ** 2 + (z - this.mid.z) ** 2 > this.mid.r ** 2) return h;
    if (this.pit) {
      const y = this.pit.field.at(x, z);
      if (y === y) h = this.pit.y + y;
    }
    let sum = 0;
    let k = 0;
    let most = 0;
    for (let i = 0; i < this.pads.length; i++) {
      const p = this.pads[i];
      const reach = p.hw + p.hd + this.rims[i];
      if ((x - p.x) ** 2 + (z - p.z) ** 2 > reach * reach) continue;
      const d = outside(p, x, z);
      const w = 1 - smoothstep(0, this.rims[i], d);
      if (w <= 0) continue;
      const y = padY(p, this.H, x, z);
      if (d < 0.01) return y;
      const f = w / Math.max(0.0004, 1 - w);
      sum += y * f;
      k += f;
      most = Math.max(most, w);
    }
    return k ? h + (sum / k - h) * most : h;
  }

  /** The highest a corner of the terrain at (x, z) may be to stay under the works' floors on the ground; Infinity away from them. */
  under(x: number, z: number): number {
    let y = Infinity;
    for (const k of this.grid.get(Math.floor(x / 10) * 65536 + Math.floor(z / 10)) ?? []) {
      const a = this.areas[k];
      const q = nearest(a.poly, x, z);
      if (q.d > NEAR) continue;
      const v = a.y + a.gx * (q.x - a.poly[0][0]) + a.gz * (q.z - a.poly[0][1]) - (q.d < 0.01 ? 0.35 : 0.16);
      if (v < y) y = v;
    }
    return y;
  }
}

/** The point of a convex outline nearest (x, z), and how far (0 inside). */
export function nearest(p: readonly (readonly [number, number])[], x: number, z: number): { x: number; z: number; d: number } {
  let best = { x, z, d: Infinity };
  let sign = 0;
  let inside = true;
  for (let i = 0; i < p.length; i++) {
    const [a, b] = [p[i], p[(i + 1) % p.length]];
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const l2 = ex * ex + ez * ez;
    if (l2 < 1e-9) continue;
    const c = Math.sign(ex * (z - a[1]) - ez * (x - a[0]));
    if (c && sign && c !== sign) inside = false;
    if (c) sign = c;
    const t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / l2, 0, 1);
    const [qx, qz] = [a[0] + ex * t, a[1] + ez * t];
    const d = Math.hypot(x - qx, z - qz);
    if (d < best.d) best = { x: qx, z: qz, d };
  }
  return inside ? { x, z, d: 0 } : best;
}

export type { SiteRect };

/** How much of the land's ups and downs stay under a works, either way of its even slope (m), and how steep that slope is at most. */
const ROUGH = 2.2;
const LEAN = 0.028;
/** What that slope comes to at most from the middle of a works to its corner (m). */
const RISE = 3.4;

/** The numbers a `Relief` is made of (`reliefOn`). */
export interface ReliefPlan {
  form: 'slope' | 'valley' | 'ridge' | 'hollow' | 'hill';
  /** Which way it falls, seen from the works' own frame. */
  a: number;
  off: number;
  wave: number;
  g: number;
  /** Highest terrace over the lowest (m). */
  range: number;
}

/** How a hilly works lies: on the side of a hill, across a valley or a ridge, in a hollow or on a hill of its own; and the rock face it may stand under. */
export interface Relief extends ReliefPlan {
  /** Height over the middle's, at a place on the map. */
  at(x: number, z: number): number;
}
/** No terrace of a hilly works is cut in or built up by more (m). */
const CUT = 4.4;

/**
 * The hills that suit a works' terraces: many are held against them, and one of
 * the best is taken. So what climbs climbs a hill, and what goes down and up
 * again crosses a valley. Null: laid out too level for any.
 */
export function reliefFor(s: Pick<Parts, 'pads' | 'terraces' | 'ties' | 'digs'>, claim: SiteRect, r: () => number): Relief | null {
  const p = reliefPlan(s, claim, r);
  return p && { ...p, at: reliefOn(claim, p) };
}

/** The hills of `p` round a works with this claim: height over the middle's, at a place on the map. */
export function reliefOn(claim: SiteRect, p: Omit<ReliefPlan, 'range'>): (x: number, z: number) => number {
  const { form, off, wave, g } = p;
  const [ux, uz] = [Math.sin(p.a), Math.cos(p.a)];
  // (The land goes on beyond the works for a while, then runs out.)
  const [mx, mz] = [claim.hw + 30, claim.hd + 30];
  return (x, z) => {
    const q = toLocal(claim, x, z);
    const [lx, lz] = [clamp(q.x, -mx, mx), clamp(q.z, -mz, mz)];
    const along = lx * ux + lz * uz;
    const across = lx * uz - lz * ux;
    // (Never quite even: spurs and dips across the slope.)
    const rough = Math.sin(across / 47 + wave) * Math.min(1.5, g * 16) + Math.sin(along / 38 + wave * 2) * Math.min(0.8, g * 8);
    const round = (v: number) => Math.sqrt(v * v + 400) - 20;
    if (form === 'slope') return along * g + rough;
    if (form === 'valley') return round(along - off) * g + rough;
    if (form === 'ridge') return -round(along - off) * g + rough;
    return round(Math.hypot(along - off, across * 0.8)) * (form === 'hollow' ? g : -g) + rough;
  };
}

/** `reliefFor`, as plain numbers. */
export function reliefPlan(s: Pick<Parts, 'pads' | 'terraces' | 'ties' | 'digs'>, claim: SiteRect, r: () => number): ReliefPlan | null {
  if (s.terraces < 2) return null;
  const reach = Math.hypot(claim.hw, claim.hd);
  const found: { it: ReliefPlan; score: number }[] = [];
  for (let t = 0; t < 26; t++) {
    const a = r() * Math.PI * 2;
    const form = (['slope', 'slope', 'valley', 'ridge', 'hollow', 'hill'] as const)[Math.floor(r() * 6)];
    const off = (r() - 0.5) * reach * 0.7;
    const wave = r() * 6.3;
    for (const g of [0.13, 0.105, 0.085, 0.068, 0.05, 0.036]) {
      const at = reliefOn(claim, { form, a, off, wave, g });
      const H = terraceHeights(s, at, -Infinity, HILL_GRADE);
      let most = 0;
      for (const p of s.pads) {
        for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) {
          const q = toWorldAt(p, u * p.hw, v * p.hd);
          most = Math.max(most, Math.abs(at(q.x, q.z) - padY(p, H, q.x, q.z)));
        }
        if (most > CUT) break;
      }
      if (most > CUT) continue;
      const range = Math.max(...H) - Math.min(...H);
      found.push({ it: { form, a, off, wave, g, range }, score: range * (form === 'slope' ? 0.8 : 1) - most * 0.4 + r() * 3 });
      break;
    }
  }
  found.sort((p, q) => q.score - p.score);
  return found[0]?.it ?? null;
}

/** A rock face behind a works: which way it lies from the middle, how high, and how far off its foot is there (m) across that way. */
export interface Cliff {
  ux: number;
  uz: number;
  h: number;
  half: number;
  foot: (across: number) => number;
}

/** The land round one works made gentle: hills stay about it, not under it. */
export class SoftLand {
  private readonly y: number;
  private readonly gx: number;
  private readonly gz: number;
  private readonly keep: number;
  private readonly reach: number;
  /** Moved up or down as a whole with its works (m). */
  shift = 0;
  cliff: Cliff | null = null;
  private readonly lowest: number;

  constructor(private readonly claim: SiteRect, private readonly rects: readonly SiteRect[], land: (x: number, z: number) => number, lowest: number, private readonly relief: Relief | null = null, private readonly quay: number | null = null) {
    this.lowest = lowest;
    const pts: [number, number, number][] = [];
    for (let u = -1; u <= 1; u += 0.2) for (let v = -1; v <= 1; v += 0.2) {
      const p = toWorldAt(claim, u * claim.hw, v * claim.hd);
      pts.push([p.x - claim.x, p.z - claim.z, land(p.x, p.z)]);
    }
    const mean = pts.reduce((a, p) => a + p[2], 0) / pts.length;
    // The plane through them that fits best (they lie evenly about the middle).
    let [xx, zz, xz, xh, zh] = [0, 0, 0, 0, 0];
    for (const [x, z, h] of pts) [xx, zz, xz, xh, zh] = [xx + x * x, zz + z * z, xz + x * z, xh + x * (h - mean), zh + z * (h - mean)];
    const det = xx * zz - xz * xz || 1;
    let [gx, gz] = [(xh * zz - zh * xz) / det, (zh * xx - xh * xz) / det];
    const g = Math.hypot(gx, gz);
    // (Across a large one less, or its far ends lie deep in the slope.)
    const lean = Math.min(LEAN, RISE / Math.hypot(claim.hw, claim.hd));
    if (g > lean) [gx, gz] = [(gx * lean) / g, (gz * lean) / g];
    this.y = Math.max(mean, lowest);
    [this.gx, this.gz] = [gx, gz];
    if (relief) this.gx = this.gz = 0;
    let most = 0;
    for (const [x, z, h] of pts) most = Math.max(most, Math.abs(h - this.level(x + claim.x, z + claim.z)));
    this.keep = Math.min(1, ROUGH / Math.max(0.1, most));
    this.reach = quay !== null ? 170 : clamp(most * (relief ? 9 : 6), relief ? 130 : 60, 340);
  }

  /** The even ground of it at (x, z). */
  private level(x: number, z: number): number {
    const c = this.claim;
    const y = this.y + this.gx * (x - c.x) + this.gz * (z - c.z);
    return this.relief ? Math.max(this.lowest - this.shift, y + this.relief.at(x, z)) : y;
  }

  /** As `share`, by the ground really built on: which of two works beside each other has the say. */
  near(x: number, z: number): number {
    let d = 60;
    if (outside(this.claim, x, z) >= d) return 0;
    for (const r of this.rects) if ((x - r.x) ** 2 + (z - r.z) ** 2 < (r.hw + r.hd + d) ** 2) d = Math.min(d, outside(r, x, z));
    return 1 - smoothstep(0, 60, d);
  }

  /** How far this has a say at (x, z) (0-1), and what height it wants there given the land's own `h` (`want`). */
  want = 0;
  share(x: number, z: number, h: number): number {
    const c = this.claim;
    if ((x - c.x) ** 2 + (z - c.z) ** 2 > (c.hw + c.hd + this.reach) ** 2) return 0;
    const w = 1 - smoothstep(this.relief ? 30 : 8, this.reach, outside(c, x, z));
    const flat = this.level(x, z);
    // (Never more than that, whatever is done to the land later: fitted to the road, climbs, peaks.)
    const rough = this.relief ? 0.8 : ROUGH;
    this.want = flat + clamp((h - flat) * this.keep, -rough, rough) + this.shift;
    // (Land by a quay lies as low as that; what is lower already is the shore's.)
    if (this.quay !== null) this.want = h < this.quay ? h : this.quay + Math.min(1.2, (h - this.quay) * 0.12);
    const k = this.cliff;
    if (k) {
      const [dx, dz] = [x - c.x, z - c.z];
      const across = dx * k.uz - dz * k.ux;
      const d = dx * k.ux + dz * k.uz - k.foot(across);
      // (Up in two steps, and gently down again behind.)
      if (d > 0 && Math.abs(across) < k.half) this.want += k.h * smoothstep(k.half, k.half * 0.62, Math.abs(across)) * (0.55 * smoothstep(0, k.h * 0.5, d) + 0.45 * smoothstep(k.h * 0.7, k.h * 1.2, d)) * smoothstep(260, 90, d);
    }
    return w;
  }
}

/** The land `h` at (x, z), gentle under and round all of these. */
export function softened(list: readonly (SoftLand | null)[], x: number, z: number, h: number): number {
  let sum = 0;
  let k = 0;
  let most = 0;
  // (Hardly anywhere have two of them a say.)
  let one: SoftLand | null = null;
  let had = 0;
  let n = 0;
  for (const s of list) {
    const w = s ? s.share(x, z, h) : 0;
    if (w > 0) (n++, (one = s), (had = w));
  }
  if (!n) return h;
  if (n === 1) return h + (one!.want - h) * had;
  for (const s of list) {
    const w = s ? s.share(x, z, h) : 0;
    if (w <= 0) continue;
    // (The outlines of neighbours may overlap: the one whose own ground is nearer wins.)
    const g = list.length > 1 ? Math.min(w, s!.near(x, z)) : w;
    const f = g / (1.002 - g) + w * 1e-3;
    sum += s!.want * f;
    k += f;
    most = Math.max(most, w);
  }
  return k ? h + (sum / k - h) * most : h;
}
