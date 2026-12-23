// The floors of a building of a generated works (`SiteBuilding.floors`) as
// plain geometry: which storeys it has, what is cut out of each floor by
// ramps, spirals and holes, and what is left of it as convex pieces. Drawing,
// light, colliders and checks all use these; physics can as well, so that a
// car never drives on air or into a floor that is not there.
//
// Frame: the building's own (see siteKitPlan.ts).

import { areaOf, cutLine, within, without } from './sunPatches';
import type { FloorKind, SiteBuilding, SiteDeck, SiteSpiral } from './siteTypes';

type P2 = [number, number];

/** Thickness of a storey's floor. */
export const SLAB = 0.4;
/** Air kept over a way inside such a building, up to the floor above it. */
export const HEAD = 3.9;

export interface Level {
  y: number;
  /** Underside of the floor above, or Infinity under the roof. */
  top: number;
  kind: FloorKind;
}

/** A building of a generated works: the kit draws its floors. */
export const isWorks = (b: SiteBuilding): boolean => !!b.floors;

const deckAt = (b: SiteBuilding, y: number): SiteDeck | undefined => b.decks.find((d) => d.y0 === d.y1 && Math.abs(d.y0 - y) < 0.3);

const cache = new WeakMap<SiteBuilding, { levels: Level[]; open: Opening[][]; pieces: P2[][][] }>();

/** Its whole floors from the lowest up. A building without `floors` has one, the ground. */
export function levelsOf(b: SiteBuilding): Level[] {
  return all(b).levels;
}

export interface Opening {
  /** Which floor it is in, and the height of that floor. */
  level: number;
  y: number;
  /** Convex outline, anticlockwise in (x, z). */
  pts: P2[];
  why: 'hole' | 'ramp' | 'spiral';
  drop: boolean;
}

/** Everything cut out of the floors. A ramp's openings end where its surface meets the floor. */
export const openingsOf = (b: SiteBuilding): Opening[] => all(b).open.flat();
export const openingsIn = (b: SiteBuilding, level: number): Opening[] => all(b).open[level] ?? [];

/** What is left of floor `level`: convex outlines in (x, z), wall to wall. */
export const floorPieces = (b: SiteBuilding, level: number): P2[][] => all(b).pieces[level] ?? [];

/** What a floor or deck at height `y` is made of. */
export function kindAt(b: SiteBuilding, y: number): FloorKind | null {
  let best: { y: number; kind: FloorKind } | null = null;
  for (const f of b.floors ?? []) if (Math.abs(f.y - y) < 0.3 && (!best || Math.abs(f.y - y) < Math.abs(best.y - y))) best = f;
  return best?.kind ?? null;
}

/** A spot on a spiral's middle line, `t` 0 at its start to 1, `o` out from it. */
export function spiralAt(s: SiteSpiral, t: number, o = 0): { x: number; y: number; z: number; a: number } {
  const a = s.from + s.turn * t;
  return { x: s.x + Math.sin(a) * (s.r + o), y: s.y0 + (s.y1 - s.y0) * t, z: s.z + Math.cos(a) * (s.r + o), a };
}

export const rectOf = (x: number, z: number, w: number, d: number): P2[] => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];

export function insideOf(pts: P2[], x: number, z: number, gap = 0): boolean {
  const s = Math.sign(areaOf(pts)) || 1;
  return pts.every(([x0, z0], i) => {
    const [x1, z1] = pts[(i + 1) % pts.length];
    return s * ((x1 - x0) * (z - z0) - (z1 - z0) * (x - x0)) >= -gap * Math.hypot(x1 - x0, z1 - z0);
  });
}

/** Whether (x, z) is over an opening of the floor at `level`. */
export const overHole = (b: SiteBuilding, level: number, x: number, z: number, gap = 0): boolean => openingsIn(b, level).some((o) => insideOf(o.pts, x, z, gap));

/** The storey a height belongs to: the highest floor not over it (`y` a little over a floor counts as on it). */
export function levelAt(b: SiteBuilding, y: number): number {
  const l = levelsOf(b);
  let k = 0;
  while (k + 1 < l.length && l[k + 1].y <= y + 0.12) k++;
  return k;
}

function all(b: SiteBuilding) {
  let c = cache.get(b);
  if (!c) cache.set(b, (c = make(b)));
  return c;
}

function make(b: SiteBuilding) {
  const ys: { y: number; kind: FloorKind }[] = [];
  const named = [...(b.floors ?? [])].sort((p, q) => p.y - q.y);
  if (b.floors && b.basement) ys.push({ y: -b.basement, kind: named.find((f) => f.y < -0.5)?.kind ?? 'slab' });
  ys.push({ y: 0, kind: named.find((f) => Math.abs(f.y) < 0.3)?.kind ?? 'slab' });
  for (const f of named) if (f.y > 1 && f.y < b.h - 2 && !deckAt(b, f.y) && f.y - ys[ys.length - 1].y > 2) ys.push(f);
  const levels: Level[] = ys.map((f, i) => ({ ...f, top: i + 1 < ys.length ? ys[i + 1].y - SLAB : Infinity }));
  const open: Opening[][] = levels.map(() => []);
  if (b.floors)
    levels.forEach((l, i) => {
      const put = (pts: P2[], why: Opening['why'], drop = false) => open[i].push({ level: i, y: l.y, pts, why, drop });
      for (const h of b.holes ?? []) if (Math.abs(h.y - l.y) < 0.3) put(rectOf(h.x, h.z, h.w, h.d), 'hole', h.drop);
      if (i === 0) return;
      // The surface may come this close under the floor before the floor has to give way.
      // (A little earlier than that: ways are looked at as straight pieces, which cut a bend short.)
      const low = l.y - HEAD - SLAB - 0.3;
      for (const d of b.decks) {
        const [a, c] = [Math.min(d.y0, d.y1), Math.max(d.y0, d.y1)];
        if (c <= low || a >= l.y - 0.05 || (d.y0 === d.y1 && Math.abs(d.y0 - l.y) < 0.3)) continue;
        const z = (y: number) => d.z - d.d / 2 + (d.d * (y - d.y0)) / (d.y1 - d.y0);
        const ends = d.y0 === d.y1 ? [d.z - d.d / 2, d.z + d.d / 2] : [z(Math.max(a, low)), z(Math.min(c, l.y))].sort((p, q) => p - q);
        if (ends[1] - ends[0] > 0.02) put(rectOf(d.x, (ends[0] + ends[1]) / 2, d.w + 0.2, ends[1] - ends[0]), 'ramp');
      }
      for (const s of b.spirals ?? []) {
        const t = (y: number) => (y - s.y0) / (s.y1 - s.y0 || 1);
        const [t0, t1] = [Math.max(0, Math.min(t(low), t(l.y))), Math.min(1, Math.max(t(low), t(l.y)))];
        if (t1 - t0 < 1e-3) continue;
        const n = Math.max(1, Math.ceil((Math.abs(s.turn) * (t1 - t0)) / 0.27));
        const step = (Math.abs(s.turn) * (t1 - t0)) / n;
        for (let k = 0; k < n; k++) {
          const at = (u: number, o: number): P2 => {
            const p = spiralAt(s, t0 + ((t1 - t0) * u) / n, o);
            return [p.x, p.z];
          };
          // (Outer corners stand out so far that the chord between them clears the ramp's edge.)
          const out = (s.r + s.half + 0.12) / Math.cos(step / 2) - s.r;
          put([at(k, -s.half - 0.12), at(k, out), at(k + 1, out), at(k + 1, -s.half - 0.12)], 'spiral');
        }
      }
    });
  const room = rectOf(0, 0, b.w, b.d);
  const pieces = levels.map((_, i) => open[i].reduce((list, o) => without(list, o.pts), [room]).filter((p) => Math.abs(areaOf(p)) > 0.01));
  return { levels, open, pieces };
}

/** Outlines cut along a grid of `step` metres, so that light can change across them. */
export function gridded(list: P2[][], step: number): P2[][] {
  const out: P2[][] = [];
  for (const poly of list) {
    const xs = poly.map((p) => p[0]);
    const zs = poly.map((p) => p[1]);
    const [i0, i1, j0, j1] = [Math.floor(Math.min(...xs) / step + 1e-6), Math.ceil(Math.max(...xs) / step - 1e-6), Math.floor(Math.min(...zs) / step + 1e-6), Math.ceil(Math.max(...zs) / step - 1e-6)];
    for (let i = i0; i < i1; i++) {
      const row = cutLine(cutLine(poly, -1, 0, -i * step), 1, 0, (i + 1) * step);
      if (!row.length) continue;
      for (let j = j0; j < j1; j++) {
        const c = cutLine(cutLine(row, 0, -1, -j * step), 0, 1, (j + 1) * step);
        if (c.length && Math.abs(areaOf(c)) > 1e-4) out.push(c);
      }
    }
  }
  return out;
}

/** Splits light falling on a floor: what lies on it, and what falls through each opening. */
export function through(list: P2[][], open: Opening[]): { on: P2[][]; down: P2[][] } {
  const down: P2[][] = [];
  let on = list;
  for (const o of open) {
    for (const p of on) {
      const q = within(p, o.pts);
      if (q.length) down.push(q);
    }
    on = without(on, o.pts);
  }
  return { on, down };
}

/** Straight edges round the openings of a floor that border what is left of it, for railings: ends and which way is over the hole. */
export function rims(b: SiteBuilding, level: number): { a: P2; b: P2; into: P2; o: Opening }[] {
  const out: { a: P2; b: P2; into: P2; o: Opening }[] = [];
  const list = openingsIn(b, level);
  for (const o of list) {
    const s = Math.sign(areaOf(o.pts)) || 1;
    o.pts.forEach((p, i) => {
      const q = o.pts[(i + 1) % o.pts.length];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L < 0.05) return;
      const into: P2 = [(-(q[1] - p[1]) / L) * s, ((q[0] - p[0]) / L) * s];
      // In short lengths: a neighbouring opening may take part of it.
      const n = Math.max(1, Math.ceil(L / 1.5));
      for (let k = 0; k < n; k++) {
        const at = (t: number): P2 => [p[0] + ((q[0] - p[0]) * t) / n, p[1] + ((q[1] - p[1]) * t) / n];
        const [a, c, m] = [at(k), at(k + 1), at(k + 0.5)];
        const [x, z] = [m[0] - into[0] * 0.1, m[1] - into[1] * 0.1];
        if (Math.abs(x) > b.w / 2 - 0.4 || Math.abs(z) > b.d / 2 - 0.4 || list.some((r) => r !== o && insideOf(r.pts, x, z))) continue;
        out.push({ a, b: c, into, o });
      }
    });
  }
  return out;
}
