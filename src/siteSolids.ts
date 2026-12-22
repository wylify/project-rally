// What of a site the car can hit besides its walls (expressway.ts `RoadWalls`):
// the fence round it, and its buildings, hollow where the road runs through.

import type { Obstacle, ObstacleBox } from './stage';
import { toWorldAt } from './sites';
import type { SitePlan } from './sites';
import { siteSolids } from './siteKitPlan';
import type { SiteBuilding, SiteDoor } from './siteTypes';

/** Goods of the yard that are round heaps or drums. */
const ROUND = new Set(['heap', 'sand', 'holder']);

/** Height of the fence, and thickness of building walls (m). */
export const FENCE_H = 2.4;
export const WALL_T = 0.4;

/** A straight wall from (x0, z0) to (x1, z1) as one box, found from anywhere along it. */
function wall(out: Obstacle[], x0: number, z0: number, x1: number, z1: number, half: number, y0: number, y1: number): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.1) return;
  const ux = (x1 - x0) / len;
  const uz = (z1 - z0) / len;
  const box: ObstacleBox = { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, ux, uz, hw: len / 2, hd: half };
  const n = Math.max(1, Math.ceil(len / 7));
  for (let k = 0; k < n; k++) {
    const t = ((k + 0.5) / n) * len;
    out.push({ x: x0 + ux * t, z: z0 + uz * t, r: Math.max(half, 0.4), kind: 'wall', scale: 1, box, y1, ...(y0 > -Infinity ? { y0 } : {}) });
  }
}

/** The solid pieces of one wall of a building, from its left end to its right, with its doors left out: [from, to, bottom, top] over the floor. */
export function wallPieces(b: SiteBuilding, side: 0 | 1 | 2 | 3): [number, number, number, number][] {
  const half = (side % 2 ? b.d : b.w) / 2;
  const doors = b.doors.filter((d) => d.side === side).sort((p, q) => p.at - q.at);
  const cuts = [-half, half];
  for (const d of doors) cuts.push(Math.max(-half, d.at - d.w / 2), Math.min(half, d.at + d.w / 2));
  cuts.sort((p, q) => p - q);
  const out: [number, number, number, number][] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const [a, e] = [cuts[k], cuts[k + 1]];
    if (e - a < 0.02) continue;
    const mid = (a + e) / 2;
    let y = 0;
    for (const d of doors.filter((q) => Math.abs(mid - q.at) < q.w / 2).sort((p, q) => p.y - q.y) as SiteDoor[]) {
      if (d.y > y + 0.02) out.push([a, e, y, d.y]);
      y = Math.max(y, d.y + d.h);
    }
    if (b.h > y + 0.02) out.push([a, e, y, b.h]);
  }
  return out;
}

export function siteColliders(s: SitePlan): Obstacle[] {
  const out: Obstacle[] = [];
  for (const p of s.props) {
    if (p.y > s.y + 0.5) continue; // overhead
    const y1 = p.y + p.h;
    if (p.kind === 'heap' || p.kind === 'stack' || p.kind === 'tank' || p.kind === 'mast') out.push({ x: p.x, z: p.z, r: (Math.max(p.w, p.d) / 2) * (p.kind === 'heap' ? 0.85 : 1), kind: 'house', scale: 1, y1 });
    else {
      const e = toWorldAt(p, 0, p.d / 2);
      const f = toWorldAt(p, 0, -p.d / 2);
      wall(out, f.x, f.z, e.x, e.z, p.w / 2, -Infinity, y1);
    }
  }
  for (const t of s.tracks)
    for (const [x, z, id] of [[t.x0, t.z0, t.from], [t.x1, t.z1, t.to]]) if (id < 0) out.push({ x, z, r: 1, kind: 'wall', scale: 1, y1: s.y + 1.2 });
  const boxed = (o: { x: number; z: number; rot: number }, hw: number, hd: number, y0: number, y1: number) => {
    // (Laid along its longer side.)
    const e = hw > hd ? toWorldAt(o, hw, 0) : toWorldAt(o, 0, hd);
    const f = hw > hd ? toWorldAt(o, -hw, 0) : toWorldAt(o, 0, -hd);
    wall(out, f.x, f.z, e.x, e.z, Math.min(hw, hd), y0, y1);
  };
  for (const g of s.goods ?? []) {
    if (!g.solid) continue;
    const y0 = g.y > 0.1 ? s.y + g.y : -Infinity;
    const top = s.y + g.y + g.h;
    if (ROUND.has(g.k)) out.push({ x: g.x, z: g.z, r: (Math.max(g.w, g.d) / 2) * (g.k === 'holder' ? 1 : 0.85), kind: 'house', scale: 1, y1: top });
    else if (g.k === 'gantry') {
      // Only its two pairs of legs stand on the ground.
      for (const u of [-1, 1]) boxed({ ...toWorldAt(g, (u * g.w) / 2, 0), rot: g.rot }, 0.6, g.d / 2, y0, top);
    } else boxed(g, g.k === 'birch' ? 0.2 : g.w / 2, g.k === 'birch' ? 0.2 : g.d / 2, y0, top);
  }
  // Machines, columns and stores in the buildings, and what leans on them.
  for (const b of s.buildings)
    for (const q of siteSolids(b)) {
      // (Inside a building that is one solid box to the car nothing can be hit.)
      if (!b.lane && (q.kind === 'column' || q.kind === 'machine')) continue;
      boxed(q, q.hw, q.hd, q.y0 > b.y + 0.1 ? q.y0 : -Infinity, q.y1);
    }
  for (const f of s.fence) wall(out, f.x0, f.z0, f.x1, f.z1, 0.2, -Infinity, s.y + FENCE_H);
  for (const b of s.buildings) {
    if (!b.lane) {
      // Solid.
      const ux = Math.cos(b.rot);
      const uz = -Math.sin(b.rot);
      const box: ObstacleBox = { cx: b.x, cz: b.z, ux, uz, hw: b.w / 2, hd: b.d / 2 };
      const nx = Math.max(1, Math.round(b.w / 9));
      const nz = Math.max(1, Math.round(b.d / 9));
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < nz; j++) {
          const p = toWorldAt(b, ((i + 0.5) / nx - 0.5) * b.w, ((j + 0.5) / nz - 0.5) * b.d);
          out.push({ ...p, r: Math.min(b.w / nx, b.d / nz) / 2, kind: 'house', scale: 1, box, y1: b.y + b.h });
        }
      continue;
    }
    for (const side of [0, 1, 2, 3] as const)
      for (const [a, e, y0, y1] of wallPieces(b, side)) {
        const off = ((side % 2 ? b.w : b.d) / 2 - WALL_T / 2) * (side < 2 ? 1 : -1);
        const p = side % 2 ? toWorldAt(b, off, a) : toWorldAt(b, a, off);
        const q = side % 2 ? toWorldAt(b, off, e) : toWorldAt(b, e, off);
        wall(out, p.x, p.z, q.x, q.z, WALL_T / 2, y0 > 0.1 ? b.y + y0 : -Infinity, b.y + y1);
      }
  }
  return out;
}
