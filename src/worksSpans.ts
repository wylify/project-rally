// What carries the floors of a generated works that lie in the open air above
// others (bridges, ramps, landings), and the passages under its ground: data
// only, for drawing (siteSpans.ts), for what the car hits (stage.ts) and for
// where it stays dry (hallCover.ts).

import { insideOf } from './siteLevels';
import type { SiteArea, SiteBuilding, SiteWorks } from './siteTypes';

type P2 = [number, number];

/** Thickness of an open deck, girder included (m). */
export const SPAN = 0.62;

export interface Girder {
  a: P2;
  b: P2;
  /** Heights of the floor at both ends. */
  ya: number;
  yb: number;
  /** Way out, away from the deck. */
  n: P2;
  /** The way leads over this edge: a lip to jump off. */
  lip: boolean;
}

export interface Post {
  x: number;
  z: number;
  y0: number;
  y1: number;
  /** Way in under the deck. */
  n: P2;
}

export interface Tunnel {
  area: SiteArea;
  /** Floor and ceiling. */
  y0: number;
  y1: number;
  /** Middle, heading along it, half its width and length. */
  x: number;
  z: number;
  rot: number;
  hw: number;
  hl: number;
}

export interface Spans {
  decks: SiteArea[];
  girders: Girder[];
  posts: Post[];
  tunnels: Tunnel[];
}

const at = (a: SiteArea, x: number, z: number): number => a.y + a.gx * (x - a.poly[0][0]) + a.gz * (z - a.poly[0][1]);
const middle = (a: SiteArea): P2 => [a.poly.reduce((s, p) => s + p[0], 0) / a.poly.length, a.poly.reduce((s, p) => s + p[1], 0) / a.poly.length];
const cache = new WeakMap<SiteWorks['areas'], Spans>();

/** `land`: the ground beside the works, for posts that stand out there. (Asked once; whoever comes later gets the same.) */
export function spansOf(w: SiteWorks, buildings: readonly SiteBuilding[], land?: (x: number, z: number) => number): Spans {
  const had = cache.get(w.areas);
  if (had) return had;
  for (const _ of spansSteps(w, buildings, land));
  return cache.get(w.areas)!;
}

/** The work of `spansOf` bit by bit (a works with many decks takes up to a fifth of a second); it knows the answer afterwards. */
export function* spansSteps(w: SiteWorks, buildings: readonly SiteBuilding[], land?: (x: number, z: number) => number): Generator<void, void, void> {
  if (cache.has(w.areas)) return;
  const out: Spans = { decks: [], girders: [], posts: [], tunnels: [] };
  const boxes = w.areas.map((a) => {
    const [xs, zs] = [a.poly.map((p) => p[0]), a.poly.map((p) => p[1])];
    return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  });
  const over = (x: number, z: number, f: (a: SiteArea, y: number) => boolean): boolean => w.areas.some((a, i) => x > boxes[i][0] - 0.2 && x < boxes[i][1] + 0.2 && z > boxes[i][2] - 0.2 && z < boxes[i][3] + 0.2 && insideOf(a.poly, x, z, 0.02) && f(a, at(a, x, z)));
  const inHouse = (b: SiteBuilding, x: number, z: number, gap = 0): boolean => {
    const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
    const [dx, dz] = [x - b.x, z - b.z];
    return Math.abs(dx * c - dz * s) < b.w / 2 + gap && Math.abs(dx * s + dz * c) < b.d / 2 + gap;
  };
  const walled = (x: number, z: number) => w.steps.some((t) => t.pts.some((q, i) => i > 0 && segment(t.pts[i - 1], q, x, z) < 0.3));
  for (const a of w.areas) {
    if (a.inside >= 0) continue;
    const [mx, mz] = middle(a);
    const my = at(a, mx, mz);
    if ((a.level ?? 0) < 0) {
      let top = Infinity;
      over(mx, mz, (_, y) => (y > my + 2.5 && y < top && (top = y), false));
      if (top === Infinity) continue;
      const [p, q, r] = a.poly;
      const [l0, l1] = [Math.hypot(q[0] - p[0], q[1] - p[1]), Math.hypot(r[0] - q[0], r[1] - q[1])];
      const [e, f] = l0 > l1 ? [p, q] : [q, r];
      out.tunnels.push({ area: a, y0: my, y1: top - 0.28, x: mx, z: mz, rot: Math.atan2(f[0] - e[0], f[1] - e[1]), hw: Math.min(l0, l1) / 2, hl: Math.max(l0, l1) / 2 });
      continue;
    }
    if (!a.level) continue;
    // (The roof of a building carries what lies on it.)
    if (buildings.some((b) => inHouse(b, mx, mz) && Math.abs(b.y + b.h - my) < 0.7)) continue;
    out.decks.push(a);
    const turn = a.poly.reduce((s, p, i) => s + p[0] * a.poly[(i + 1) % a.poly.length][1] - a.poly[(i + 1) % a.poly.length][0] * p[1], 0) > 0 ? 1 : -1;
    for (const [i, p] of a.poly.entries()) {
      const q = a.poly[(i + 1) % a.poly.length];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L < 0.2) continue;
      yield;
      const n: P2 = [((q[1] - p[1]) / L) * turn, (-(q[0] - p[0]) / L) * turn];
      const parts = Math.max(1, Math.round(L / 3));
      let run: Girder | null = null;
      for (let k = 0; k < parts; k++) {
        const [t0, t1] = [k / parts, (k + 1) / parts];
        const [x, z] = [p[0] + ((q[0] - p[0]) * (t0 + t1)) / 2, p[1] + ((q[1] - p[1]) * (t0 + t1)) / 2];
        const y = at(a, x, z);
        // Nothing where the floor goes on, at the ground, or where a wall closes it off.
        const on = over(x + n[0] * 0.3, z + n[1] * 0.3, (_, h) => Math.abs(h - y) < 0.25);
        const lip = w.wear.some((c, j) => {
          const d = w.wear[j + 1];
          if (!d || Math.abs(c[1] - y) > 1 || Math.hypot(c[0] - x, c[2] - z) > 7) return false;
          const [s0, s1] = [(c[0] - x) * n[0] + (c[2] - z) * n[1], (d[0] - x) * n[0] + (d[2] - z) * n[1]];
          return s0 <= 0 && s1 > 0 && d[1] < c[1] - 0.2 && Math.abs((c[0] - x) * n[1] - (c[2] - z) * n[0]) < 5;
        });
        if (on || (!lip && (walled(x, z) || !over(x, z, (_, h) => h > y - 30 && h < y - 0.3) && y - (land?.(x, z) ?? -1e9) < 0.3))) {
          run = null;
          continue;
        }
        const e: P2 = [p[0] + (q[0] - p[0]) * t1, p[1] + (q[1] - p[1]) * t1];
        if (run && run.lip === lip) [run.b, run.yb] = [e, at(a, ...e)];
        else {
          const s: P2 = [p[0] + (q[0] - p[0]) * t0, p[1] + (q[1] - p[1]) * t0];
          out.girders.push((run = { a: s, b: e, ya: at(a, ...s), yb: at(a, ...e), n, lip }));
        }
      }
    }
  }
  // Posts under the girders, some eight metres apart, wherever nothing drives.
  for (const g of out.girders) {
    yield;
    const L = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]);
    const n = Math.max(1, Math.ceil(L / 2));
    for (let k = 0; k <= n; k++) {
      const u = Math.min(L - 0.4, Math.max(0.4, (L * k) / n)) / L;
      const [x, z] = [g.a[0] + (g.b[0] - g.a[0]) * u - g.n[0] * 0.3, g.a[1] + (g.b[1] - g.a[1]) * u - g.n[1] * 0.3];
      const y = g.ya + (g.yb - g.ya) * u;
      let foot = -Infinity;
      over(x, z, (_, h) => (h < y - 1 && h > foot && (foot = h), false));
      if (foot === -Infinity) foot = land?.(x, z) ?? -Infinity;
      if (foot === -Infinity || y - foot < 1.7 || y - foot > 16) continue;
      if (out.posts.some((o) => Math.hypot(o.x - x, o.z - z) < 6.6 && Math.abs(o.y1 - y) < 3 && o.n[0] * -g.n[0] + o.n[1] * -g.n[1] > 0.5) || out.posts.some((o) => Math.hypot(o.x - x, o.z - z) < 1.5)) continue;
      if (w.wear.some((q) => (q[0] - x) ** 2 + (q[2] - z) ** 2 < 6 ** 2 && q[1] > foot - 1.5 && q[1] < y - 1.6)) continue;
      if (buildings.some((b) => inHouse(b, x, z, 0.4) && b.y + b.h > foot + 0.3)) continue;
      if (w.loose.some((q) => Math.hypot(q.x - x, q.z - z) < 1.6 && Math.abs(q.y - foot) < 2)) continue;
      out.posts.push({ x, z, y0: foot, y1: y - SPAN, n: [-g.n[0], -g.n[1]] });
    }
  }
  cache.set(w.areas, out);
}

export function segment(a: readonly number[], b: readonly number[], x: number, z: number): number {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}

/** Is this spot in the tunnel? */
export function inTunnel(t: Tunnel, x: number, y: number, z: number, gap = 0): boolean {
  if (y < t.y0 - 0.6 || y > t.y1 + 0.35) return false;
  const [c, s] = [Math.cos(t.rot), Math.sin(t.rot)];
  const [dx, dz] = [x - t.x, z - t.z];
  return Math.abs(dx * c - dz * s) < t.hw + gap && Math.abs(dx * s + dz * c) < t.hl + gap;
}
