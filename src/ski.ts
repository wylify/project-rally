// A ski run down a slope that falls across the road: traced up the fall line
// from the crossing and on down below it, with a chairlift beside it, snow
// fences along its edges, snow cannons and a piste basher parked at the top.
// Shared by the fixed stages and the endless road.

import { clamp } from './noise';
import type { SkiRun } from './stage';

export interface SkiHost {
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
  dxs: ArrayLike<number>;
  dzs: ArrayLike<number>;
  /** The land before the road was cut into it. */
  terrain(x: number, z: number): number;
  /** Some other stretch of road, or the edge of the world: the run ends. */
  stop(x: number, z: number): boolean;
  /** Metres beyond the edge of the nearest road (large when far from one). */
  clearance(x: number, z: number): number;
}

/** A run crossing the road at sample i, or null if the slope won't do. */
export function planSki(h: SkiHost, i: number, rng: () => number, strict: boolean): SkiRun | null {
  const t = h.terrain;
  const sx = -h.dzs[i];
  const sz = h.dxs[i];
  const fall = t(h.xs[i] + sx * 110, h.zs[i] + sz * 110) - t(h.xs[i] - sx * 110, h.zs[i] - sz * 110);
  if (Math.abs(fall) < (strict ? 10 : 6)) return null;
  // Uphill is to this side of the road.
  const up = fall > 0 ? 1 : -1;
  // Trace the run up the fall line from the road, then down from it.
  const trace = (sgn: number, max: number): { x: number; z: number }[] => {
    const pts: { x: number; z: number }[] = [];
    let x = h.xs[i];
    let z = h.zs[i];
    const ox = sx * up * sgn;
    const oz = sz * up * sgn;
    let ux = ox;
    let uz = oz;
    let y = t(x, z);
    let flat = 0;
    for (let d = 0; d < max; d += 6) {
      if (d > 20) {
        const e = 4;
        const gx = t(x + e, z) - t(x - e, z);
        const gz = t(x, z + e) - t(x, z - e);
        const gl = Math.hypot(gx, gz) || 1;
        let nx = ux * 0.8 + (gx / gl) * sgn * 0.2;
        let nz = uz * 0.8 + (gz / gl) * sgn * 0.2;
        const nl = Math.hypot(nx, nz);
        nx /= nl;
        nz /= nl;
        // A run goes down the mountain, it does not wind round it.
        if (nx * ox + nz * oz > 0.6) {
          ux = nx;
          uz = nz;
        }
      }
      x += ux * 6;
      z += uz * 6;
      const ny = t(x, z);
      flat = (ny - y) * sgn < 0.25 ? flat + 1 : 0;
      y = ny;
      if (d > 60 && flat >= 3) break;
      if (d > 30 && (h.stop(x, z) || (d > 40 && h.clearance(x, z) < 14))) break;
      pts.push({ x, z });
    }
    return pts;
  };
  const upPts = trace(1, 330);
  const downPts = trace(-1, 130);
  if (upPts.length < (strict ? 28 : 20) || downPts.length < 6) return null;
  const pts = [...upPts.reverse(), { x: h.xs[i], z: h.zs[i] }, ...downPts];
  const half = 14 + rng() * 6;
  // The lift: beside the run, from below its foot to near its top.
  const top = pts[2];
  const foot = pts[pts.length - 2];
  const ax = foot.x - top.x;
  const az = foot.z - top.z;
  const al = Math.hypot(ax, az);
  const lr = rng() < 0.5 ? -1 : 1;
  const ox = (-az / al) * (half + 16) * lr;
  const oz = (ax / al) * (half + 16) * lr;
  const lift = { x0: foot.x + ox, z0: foot.z + oz, x1: top.x + ox, z1: top.z + oz, pylons: [] as { x: number; z: number }[] };
  const L = Math.hypot(lift.x1 - lift.x0, lift.z1 - lift.z0);
  for (let d = 40; d < L - 25; d += 48) {
    let at = d;
    // Never on a road: slide it along until clear.
    for (let k = 0; k < 6; k++) {
      const x = lift.x0 + ((lift.x1 - lift.x0) * at) / L;
      const z = lift.z0 + ((lift.z1 - lift.z0) * at) / L;
      if (h.clearance(x, z) > 4) break;
      at += 6;
    }
    const x = lift.x0 + ((lift.x1 - lift.x0) * at) / L;
    const z = lift.z0 + ((lift.z1 - lift.z0) * at) / L;
    if (h.clearance(x, z) > 4) lift.pylons.push({ x, z });
  }
  const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of [...pts, { x: lift.x0, z: lift.z0 }, { x: lift.x1, z: lift.z1 }]) {
    box[0] = Math.min(box[0], p.x - half - 14);
    box[1] = Math.min(box[1], p.z - half - 14);
    box[2] = Math.max(box[2], p.x + half + 14);
    box[3] = Math.max(box[3], p.z + half + 14);
  }
  const run: SkiRun = { pts, half, lift, cross: i, box, nets: [], fences: [], cannons: [], groomer: null };
  // Along the edges: brown slatted snow fences in runs with gaps, and snow
  // cannons on poles down the side away from the lift. Not near the road.
  const edge = (k: number, side: number, off: number) => {
    const p = pts[k];
    const q = pts[Math.min(pts.length - 1, k + 1)];
    const r = pts[Math.max(0, k - 1)];
    const dx = q.x - r.x;
    const dz = q.z - r.z;
    const l = Math.hypot(dx, dz) || 1;
    return { x: p.x - (dz / l) * side * off, z: p.z + (dx / l) * side * off, rot: Math.atan2(dx, dz) };
  };
  for (const side of [-1, 1]) {
    let line: { x: number; z: number }[] = [];
    for (let k = 0; k < pts.length; k++) {
      const p = edge(k, side, half + 3.2);
      const gap = k % 9 >= 6;
      if (gap || h.clearance(p.x, p.z) < 25) {
        if (line.length > 1) run.fences.push(line);
        line = [];
        continue;
      }
      line.push(p);
    }
    if (line.length > 1) run.fences.push(line);
  }
  for (let k = 2; k < pts.length - 1; k += 5) {
    const p = edge(k, -lr, half + 1.5);
    if (h.clearance(p.x, p.z) < 30) continue;
    // Facing across the run, a little downhill.
    run.cannons.push({ x: p.x, z: p.z, rot: p.rot + (Math.PI / 2) * lr });
  }
  const g = edge(1, -lr, half + 7);
  if (h.clearance(g.x, g.z) > 20) run.groomer = { x: g.x, z: g.z, rot: g.rot + Math.PI };
  return run;
}

/** Distance from (x, z) to the run's centre line (Infinity when far off). */
export function pisteDistOf(s: SkiRun, x: number, z: number): number {
  if (x < s.box[0] || z < s.box[1] || x > s.box[2] || z > s.box[3]) return Infinity;
  let best = Infinity;
  for (let k = 0; k < s.pts.length - 1; k++) {
    const a = s.pts[k];
    const b = s.pts[k + 1];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const f = clamp(((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1), 0, 1);
    best = Math.min(best, (a.x + ex * f - x) ** 2 + (a.z + ez * f - z) ** 2);
  }
  return Math.sqrt(best);
}
