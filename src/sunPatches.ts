// Where light that falls through an opening of a hall lands: its outline laid
// on the floor, the decks and the walls it reaches, cut off at every edge and
// left out wherever there is nothing to land on (doors, broken walls, window
// panes, the gap past a deck's edge, the shadow of a deck above).

import type { P2, SitePlan, WallPlan } from './siteKitPlan';
import { add, cross, dot } from './siteSkin';
import type { V } from './siteSkin';

/** A piece of a patch: its corners, and where each lies in the opening's own frame (-1 to 1 both ways). */
export interface Piece {
  pts: V[];
  at: P2[];
  n: V;
}

const EPS = 1e-6;

/** The part of a convex outline on one side of a line: where a*x + b*y <= c. */
export function cutLine(poly: P2[], a: number, b: number, c: number): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const [p, q] = [poly[i], poly[(i + 1) % poly.length]];
    const [e, f] = [a * p[0] + b * p[1] - c, a * q[0] + b * q[1] - c];
    if (e <= EPS) out.push(p);
    if ((e < -EPS && f > EPS) || (e > EPS && f < -EPS)) {
      const t = e / (e - f);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out.length > 2 ? out : [];
}

export const areaOf = (p: P2[]): number => {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    s += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return s / 2;
};

const rect = (x0: number, x1: number, y0: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** Each edge of a convex outline as a line with its inside where a*x + b*y <= c. */
function edges(clip: P2[]): [number, number, number][] {
  const turn = areaOf(clip) >= 0 ? 1 : -1;
  return clip.map((p, i) => {
    const q = clip[(i + 1) % clip.length];
    const [a, b] = [(q[1] - p[1]) * turn, -(q[0] - p[0]) * turn];
    return [a, b, a * p[0] + b * p[1]];
  });
}

export const within = (poly: P2[], clip: P2[]): P2[] => edges(clip).reduce((p, [a, b, c]) => (p.length ? cutLine(p, a, b, c) : p), poly);

/** What is left of outlines when a convex one is taken out of them. */
export function without(list: P2[][], clip: P2[]): P2[][] {
  if (Math.abs(areaOf(clip)) < EPS) return list;
  const lines = edges(clip);
  const out: P2[][] = [];
  for (const poly of list) {
    if (!within(poly, clip).length) {
      out.push(poly);
      continue;
    }
    let rest = poly;
    for (const [a, b, c] of lines) {
      if (!rest.length) break;
      const off = cutLine(rest, -a, -b, -c);
      if (off.length) out.push(off);
      rest = cutLine(rest, a, b, c);
    }
  }
  return out.filter((p) => Math.abs(areaOf(p)) > 1e-3);
}

/** Outlines kept under a line of points from end to end ([u, y], as a wall's top edge). */
function under(list: P2[][], line: P2[]): P2[][] {
  const out: P2[][] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const [p, q] = [line[i], line[i + 1]];
    const w = q[0] - p[0];
    if (w < EPS) continue;
    const m = (q[1] - p[1]) / w;
    for (const poly of list) {
      let r = cutLine(poly, -1, 0, -p[0]);
      if (r.length) r = cutLine(r, 1, 0, q[0]);
      if (r.length) r = cutLine(r, -m, 1, p[1] - m * p[0]);
      if (r.length) out.push(r);
    }
  }
  return out;
}

/** The parts of a wall that are there for light to land on. `list` in its own [u, y]. */
export function onWall(w: WallPlan, list: P2[][]): P2[][] {
  let left = under(under(list, w.roof), w.top);
  for (const h of [...w.holes, ...w.cells]) left = without(left, rect(h.u0, h.u1, h.y0, h.y1));
  return left;
}

/**
 * Lays light on everything it reaches in a building. `flow`: the way it
 * travels. `frame` finds where a spot lies in the opening. `y`: the opening's
 * height; what is above it throws no shadow. `hw`, `hd`: half the room.
 */
export function land(p: SitePlan, corners: V[], flow: V, y: number, hw: number, hd: number, frame: (q: V) => P2): Piece[] {
  const out: Piece[] = [];
  const { decks } = p.b;
  /** Lays the corners on the plane `n`·q = c, taken along the two axes i and j. */
  const lay = (pts: V[], n: V, c: number, i: number, j: number): P2[] => pts.map((q) => {
    const r = add(q, flow, (c - dot(q, n)) / dot(flow, n));
    return [r[i], r[j]];
  });
  const put = (list: P2[][], n: V, lift: number, to: (q: P2) => V) => {
    for (const poly of list) {
      const pts = poly.map(to);
      out.push({ pts: pts.map((q) => add(q, n, lift)), at: pts.map(frame), n });
    }
  };
  /** The shadows on a plane of the decks between it and the opening. */
  const shaded = (list: P2[][], n: V, c: number, i: number, j: number, over: number): P2[][] => {
    for (const d of decks) {
      const top = Math.max(d.y0, d.y1);
      if (top < over + 0.3 || top > y) continue;
      const [x, z] = [d.w / 2, d.d / 2];
      list = without(list, lay([[d.x - x, d.y0, d.z - z], [d.x + x, d.y0, d.z - z], [d.x + x, d.y1, d.z + z], [d.x - x, d.y1, d.z + z]], n, c, i, j));
    }
    return list;
  };
  const up: V = [0, 1, 0];
  const room = rect(-hw, hw, -hd, hd);
  const level = (h: number, area: P2[]) => {
    const poly = within(within(lay(corners, up, h, 0, 2), room), area);
    if (poly.length) put(shaded([poly], up, h, 0, 2, h), up, 0.05, ([x, z]) => [x, h, z]);
  };
  level(0, room);
  for (const d of decks) if (d.y0 === d.y1 && d.y0 > 0.3 && d.y0 < y - 0.5) level(d.y0, rect(d.x - d.w / 2, d.x + d.w / 2, d.z - d.d / 2, d.z + d.d / 2));
  for (const w of p.walls) {
    const end = w.side % 2 === 0;
    const s = w.side < 2 ? 1 : -1;
    const n: V = end ? [0, 0, -s] : [-s, 0, 0];
    if (dot(flow, n) > -0.02) continue;
    const c = -(end ? hd : hw);
    const poly = within(lay(corners, n, c, end ? 0 : 2, 1), rect(end ? -hw : -hd, end ? hw : hd, 0, 99));
    if (poly.length) put(onWall(w, shaded([poly], n, c, end ? 0 : 2, 1, 0)), n, 0.08, ([u, q]) => (end ? [u, q, s * hd] : [s * hw, q, u]));
  }
  return out;
}

/** Finds where a spot lies in an opening (middle `o`, half sides `u` and `v`) that light comes through along `flow`. */
export function frameOf(o: V, u: V, v: V, flow: V): (q: V) => P2 {
  const vd = cross(v, flow);
  const det = dot(u, vd);
  return (q) => {
    const r: V = [q[0] - o[0], q[1] - o[1], q[2] - o[2]];
    return [dot(r, vd) / det, dot(u, cross(r, flow)) / det];
  };
}
