// What the checks of the factory kit share: triangles of a skin, and pieces that touch nothing.
import { doorAt, headOf, inLane, lanesOf } from '../src/siteKitPlan';
import type { Ground } from '../src/siteGround';
import type { Skin } from '../src/siteSkin';
import type { SiteBuilding } from '../src/siteTypes';

export type Tri = [number, number, number, number, number, number, number, number, number];

export function triangles(s: Skin | Ground): Tri[] {
  const [p, f] = [s.corners, s.faces];
  const out: Tri[] = [];
  for (let i = 0; i < f.length; i += 3) out.push([0, 1, 2].flatMap((k) => [p[f[i + k] * 3], p[f[i + k] * 3 + 1], p[f[i + k] * 3 + 2]]) as Tri);
  return out;
}

/** Points on a triangle no more than `step` apart. */
export function* points(t: Tri, step: number): Generator<[number, number, number]> {
  const l = Math.max(Math.hypot(t[3] - t[0], t[4] - t[1], t[5] - t[2]), Math.hypot(t[6] - t[0], t[7] - t[1], t[8] - t[2]), Math.hypot(t[6] - t[3], t[7] - t[4], t[8] - t[5]));
  const n = Math.max(1, Math.ceil(l / step));
  for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) {
    const [a, b] = [i / n, j / n];
    yield [0, 1, 2].map((k) => t[k] + (t[3 + k] - t[k]) * a + (t[6 + k] - t[k]) * b) as [number, number, number];
  }
}

/**
 * Pieces that touch nothing: triangles are joined where their surfaces come
 * within a few centimetres of each other (a 0.3 m grid of points on them, with
 * its neighbours), and every group must reach the ground.
 */
export function floating(tris: Tri[], ground = 0.25, basement = 0): string[] {
  const parent = tris.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const C = 0.3;
  const grid = new Map<number, number>();
  const key = (x: number, y: number, z: number) => (x + 2000) * 4096 * 4096 + (y + 500) * 4096 + z + 2000;
  const cells: [number, number, number, number][] = [];
  tris.forEach((t, i) => {
    for (const [x, y, z] of points(t, C * 0.9)) {
      const [a, b, c] = [Math.floor(x / C), Math.floor(y / C), Math.floor(z / C)];
      const k = key(a, b, c);
      const o = grid.get(k);
      if (o === undefined) {
        grid.set(k, i);
        cells.push([a, b, c, i]);
      } else parent[find(i)] = find(o);
    }
  });
  for (const [a, b, c, i] of cells) for (const [da, db, dc] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1], [1, -1, 0], [1, 0, -1], [0, 1, -1]]) {
    const o = grid.get(key(a + da, b + db, c + dc));
    if (o !== undefined) parent[find(i)] = find(o);
  }
  const low = new Map<number, { y: number; n: number; at: Tri }>();
  tris.forEach((t, i) => {
    const r = find(i);
    const y = Math.min(t[1], t[4], t[7]);
    const g = low.get(r);
    if (!g) low.set(r, { y, n: 1, at: t });
    else {
      g.n++;
      if (y < g.y) [g.y, g.at] = [y, t];
    }
  });
  return [...low.values()].filter((g) => g.y > ground || (basement > 0 && g.y < -1.3 && g.y > ground - basement)).map((g) => `${g.n} triangles float ${g.y.toFixed(2)} m up near ${g.at.slice(0, 3).map((v) => v.toFixed(1)).join(', ')}`);
}

/** Whether a point is in the clear space of the building's lane or of a road door. */
export function blocked(b: SiteBuilding, x: number, y: number, z: number): string | null {
  // (The road, its floor and ramps lie at the bottom of the lane.)
  /** Heights of the road here, of every way through. */
  const floors: number[] = [];
  for (const l of lanesOf(b))
    for (let i = 0; i + 1 < l.pts.length; i++) {
      const [p, q] = [l.pts[i], l.pts[i + 1]];
      const [dx, dz] = [q.x - p.x, q.z - p.z];
      const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz)));
      if (Math.hypot(x - p.x - dx * t, z - p.z - dz * t) < p.half + 0.5) floors.push(p.y + (q.y - p.y) * t);
    }
  for (const l of lanesOf(b)) {
    if (!inLane({ ...l, top: l.top - 0.02 }, x, z, y, y, -0.02, headOf(b) - 0.3)) continue;
    // Where a ramp begins its foot is a wedge: 35 cm is what a deck's edge may show.
    if (!floors.some((f) => Math.abs(y - f) <= 0.35)) return `lane (y ${l.pts[0].y.toFixed(1)})`;
  }
  for (const d of b.doors) {
    if (!d.road) continue;
    const p = doorAt(b, d);
    const off = (x - p.x) * p.nx + (z - p.z) * p.nz;
    const side = Math.abs((x - p.x) * p.nz - (z - p.z) * p.nx);
    if (Math.abs(off) < 6 && side < d.w / 2 - 0.03 && y > d.y + 0.35 && y < d.y + d.h - 0.03 && !(off < -0.5 && b.lane)) return `road door ${d.side}`;
  }
  return null;
}
