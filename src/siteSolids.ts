// What of a site the car can hit besides its walls (expressway.ts `RoadWalls`):
// the fence round it, and its buildings, hollow where the road runs through.

import type { Obstacle, ObstacleBox } from './stage';
import { toWorldAt } from './sites';
import { siteSolids } from './siteKitPlan';
import { machineSolids } from './siteMachines';
import type { Post } from './worksSpans';
import type { SiteBuilding, SiteDoor, SiteMarker } from './siteTypes';
import type { Lifted } from './worksGround';
import { harborSolids } from './worksHarborGoods';
import { partsOf } from './worksInlandShapes';
import { ridgeStops, stopsAt } from './siteMounds';

/** Goods of the yard that are round heaps or drums. */
const ROUND = new Set(['heap', 'sand', 'holder']);
/** The radius of a round thing as a part of half its size; 0: it is a box. */
export const roundness = (k: string): number => (k === 'heap' || k === 'sand' ? 0.85 : ROUND.has(k) || k === 'stack' || k === 'tank' || k === 'mast' ? 1 : 0);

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
    let y = -(b.basement ?? 0);
    for (const d of doors.filter((q) => Math.abs(mid - q.at) < q.w / 2).sort((p, q) => p.y - q.y) as SiteDoor[]) {
      if (d.y > y + 0.02) out.push([a, e, y, d.y]);
      y = Math.max(y, d.y + d.h);
    }
    if (b.h > y + 0.02) out.push([a, e, y, b.h]);
  }
  return out;
}

/** Height and half thickness of a line of markers that stops a car (m). */
const LINE: Partial<Record<SiteMarker['kind'], [number, number]>> = { concrete: [0.86, 0.26], rail: [0.95, 0.09], tires: [0.9, 0.34], board: [1.5, 0.08], plastic: [0.8, 0.22], berm: [0.95, 0.55], chain: [0.85, 0.12], kerb: [0.62, 0.24] };
/** How far under its foot a thing on the ground still stops a car: ground is never quite even (m). */
const ROOTS = 0.5;
/** ...and a house, which may stand at the edge of its terrace, the bank going down beside it. */
const FOOTING = 1.8;

/** The posts under decks in the open. */
export const postColliders = (posts: readonly Post[]): Obstacle[] =>
  posts.map((p) => ({ x: p.x, z: p.z, r: 0.42, kind: 'wall', scale: 1, box: { cx: p.x, cz: p.z, ux: p.n[0], uz: p.n[1], hw: 0.3, hd: 0.3 }, y0: p.y0 - ROOTS, y1: p.y1 - 0.6 }));

/** Everything of a works at its real height that a car runs into. `inner`: also what the kit puts into its buildings. */
export function siteColliders(s: Lifted, inner = true): Obstacle[] {
  const out: Obstacle[] = [];
  const boxed = (o: { x: number; z: number; rot: number }, hw: number, hd: number, y0: number, y1: number) => {
    // (Laid along its longer side.)
    const e = hw > hd ? toWorldAt(o, hw, 0) : toWorldAt(o, 0, hd);
    const f = hw > hd ? toWorldAt(o, -hw, 0) : toWorldAt(o, 0, -hd);
    wall(out, f.x, f.z, e.x, e.z, Math.min(hw, hd), y0, y1);
  };
  /** A tipped pile: round, or a row of circles along its longer side; no wider than it stands bumper-high. */
  const pile = (o: { x: number; z: number; rot: number; w: number; d: number; h: number }, y0: number, y1: number) => {
    const k = 0.9 * stopsAt(o.h * 0.94);
    const [a, b] = [Math.max(o.w, o.d) / 2, Math.min(o.w, o.d) / 2];
    if (k * b < 0.2) return;
    for (const t of a > b * 1.25 ? [-1, 0, 1] : [0]) {
      const m = t * (a - b) * k;
      out.push({ ...(o.w > o.d ? toWorldAt(o, m, 0) : toWorldAt(o, 0, m)), r: (t || a > b * 1.25 ? b : (a + b) / 2) * k, kind: 'house', scale: 1, y0, y1 });
    }
  };
  for (const p of s.props) {
    if (p.kind === 'pipe') continue; // overhead
    const [y0, y1] = [p.y - (p.kind === 'bridge' ? 0 : ROOTS), p.y + p.h];
    if (p.kind === 'heap') pile(p, y0, y1);
    else if ( p.kind === 'stack' || p.kind === 'tank' || p.kind === 'mast') out.push({ x: p.x, z: p.z, r: Math.max(p.w, p.d) / 2, kind: 'house', scale: 1, y0, y1 });
    else boxed(p, p.w / 2, p.d / 2, y0, y1);
  }
  for (const g of s.goods) {
    if (!g.solid) continue;
    const [y0, y1] = [g.y - ROOTS, g.y + g.h];
    const own = harborSolids(g);
    if (own) {
      for (const q of own) boxed({ ...toWorldAt(g, q.u, q.v), rot: g.rot }, q.hw, q.hd, y0 + q.y0, g.y + q.y1);
      continue;
    }
    if (g.k.endsWith('ridge') && g.k !== 'beltbridge' && g.k !== 'skybridge') {
      for (const [z, hd, hw] of ridgeStops(g.w, g.h, g.d)) boxed({ ...toWorldAt(g, 0, z), rot: g.rot }, hw, hd, y0, y1);
      continue;
    }
    const parts = partsOf(g);
    if (parts) {
      // (More than one box: legs, posts, piers.)
      for (const q of parts) {
        const c = toWorldAt(g, q.x, q.z);
        if (q.round) out.push({ ...c, r: q.hw, kind: 'house', scale: 1, y0: g.y + q.y0 - ROOTS, y1: g.y + q.y1 });
        else boxed({ ...c, rot: g.rot + (q.rot ?? 0) }, q.hw, q.hd, g.y + q.y0 - ROOTS, g.y + q.y1);
      }
      continue;
    }
    if (g.k === 'heap' || g.k === 'sand') pile(g, y0, y1);
    else if (ROUND.has(g.k)) out.push({ x: g.x, z: g.z, r: Math.max(g.w, g.d) / 2, kind: 'house', scale: 1, y0, y1 });
    else if (g.k === 'gantry') {
      // Only its two pairs of legs stand on the ground.
      for (const u of [-1, 1]) boxed({ ...toWorldAt(g, (u * g.w) / 2, 0), rot: g.rot }, 0.6, g.d / 2, y0, y1);
    } else boxed(g, g.k === 'birch' ? 0.2 : g.w / 2, g.k === 'birch' ? 0.2 : g.d / 2, y0, y1);
  }
  for (const m of s.markers) {
    const k = LINE[m.kind];
    if (!m.solid || !k) continue;
    for (let i = 0; i + 1 < m.pts.length; i++) {
      const [a, b] = [m.pts[i], m.pts[i + 1]];
      // (On a ramp in short pieces, each at its own height.)
      const n = Math.max(1, Math.ceil(Math.abs(a[1] - b[1]) / 0.5));
      for (let q = 0; q < n; q++) {
        const [t, u] = [q / n, (q + 1) / n];
        const at = (f: number, j: 0 | 1 | 2) => a[j] + (b[j] - a[j]) * f;
        const [y, z] = [at(t, 1), at(u, 1)];
        wall(out, at(t, 0), at(t, 2), at(u, 0), at(u, 2), k[1], Math.min(y, z) - 0.3, Math.max(y, z) + k[0]);
      }
    }
  }
  for (const t of s.steps) {
    if (t.kind === 'bank') continue;
    const [a, b] = [t.pts[0], t.pts[t.pts.length - 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // (Never higher than the ground it holds, so whoever is up there drives over it.)
    const n = Math.max(1, Math.ceil(len / 4));
    for (let q = 0; q < n; q++) {
      const at = (f: number, l: readonly number[]) => l[0] + (l[1] - l[0]) * f;
      const [f, g] = [q / n, (q + 1) / n];
      const top = Math.min(at(f, t.top), at(g, t.top)) - 0.12;
      const foot = Math.min(at(f, t.foot), at(g, t.foot));
      if (top - foot < 0.35) continue;
      wall(out, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g, 0.12, foot - ROOTS, top);
    }
  }
  if (inner)
    // Machines at work. (Their cranes hang from the halls.)
    for (const m of s.machines) if (m.kind !== 'crane') for (const q of machineSolids(m)) boxed(q, q.hw, q.hd, q.y0, q.y1);
  if (inner)
    // Machines, columns and stores in the buildings, and what leans on them.
    for (const b of s.buildings)
      for (const q of siteSolids(b)) {
        // (Inside a building that is one solid box to the car nothing can be hit. The rails of its ramps are the works' own.)
        if ((!b.lane && (q.kind === 'column' || q.kind === 'machine')) || q.kind === 'rail') continue;
        // (Posts end well under the slope they carry: their heads are not to stop who drives up it.)
        const y1 = q.kind === 'post' ? q.y1 - 1 : q.y1;
        if (y1 > q.y0) boxed(q, q.hw, q.hd, q.y0 > b.y + 0.1 ? q.y0 : q.y0 - ROOTS, y1);
      }
  for (const f of s.fence) {
    const n = Math.max(1, Math.ceil(Math.abs(f.y1 - f.y0) / 1.2));
    for (let q = 0; q < n; q++) {
      const at = (a: number, b: number, t: number) => a + (b - a) * t;
      const [t, u] = [q / n, (q + 1) / n];
      const [y, z] = [at(f.y0, f.y1, t), at(f.y0, f.y1, u)];
      wall(out, at(f.x0, f.x1, t), at(f.z0, f.z1, t), at(f.x0, f.x1, u), at(f.z0, f.z1, u), 0.2, Math.min(y, z) - ROOTS, Math.max(y, z) + FENCE_H);
    }
  }
  for (const b of s.buildings) {
    if (!b.lane || (b.type !== 'ferry' && b.doors.every((d) => !d.road || d.y < -0.5))) {
      // Solid. (Over a basement, only what stands above it. A ship may be driven into over her open deck, by no door.)
      const ux = Math.cos(b.rot);
      const uz = -Math.sin(b.rot);
      const box: ObstacleBox = { cx: b.x, cz: b.z, ux, uz, hw: b.w / 2, hd: b.d / 2 };
      const nx = Math.max(1, Math.round(b.w / 9));
      const nz = Math.max(1, Math.round(b.d / 9));
      const dug = s.areas.some((a) => (a.level ?? 0) < 0 && a.poly.some((q, k) => {
        const e = a.poly[(k + 1) % a.poly.length];
        const steps = Math.ceil(Math.hypot(e[0] - q[0], e[1] - q[1]) / 3) || 1;
        for (let t = 0; t < steps; t++) {
          const [dx, dz] = [q[0] + ((e[0] - q[0]) * t) / steps - b.x, q[1] + ((e[1] - q[1]) * t) / steps - b.z];
          if (Math.abs(dx * ux + dz * uz) < b.w / 2 + 3 && Math.abs(-dx * uz + dz * ux) < b.d / 2 + 3) return true;
        }
        return false;
      }));
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < nz; j++) {
          const p = toWorldAt(b, ((i + 0.5) / nx - 0.5) * b.w, ((j + 0.5) / nz - 0.5) * b.d);
          // (The box is the whole house: dug anywhere under it, its foot stays up.)
          out.push({ ...p, r: Math.min(b.w / nx, b.d / nz) / 2, kind: 'house', scale: 1, box, y0: b.y - (b.basement ? 0.2 : dug ? ROOTS : FOOTING), y1: b.y + b.h });
        }
      continue;
    }
    for (const side of [0, 1, 2, 3] as const)
      for (const [a, e, y0, y1] of wallPieces(b, side)) {
        const off = ((side % 2 ? b.w : b.d) / 2 - WALL_T / 2) * (side < 2 ? 1 : -1);
        const p = side % 2 ? toWorldAt(b, off, a) : toWorldAt(b, a, off);
        const q = side % 2 ? toWorldAt(b, off, e) : toWorldAt(b, e, off);
        // (A sill a car crosses is a little lower to the car.)
        wall(out, p.x, p.z, q.x, q.z, WALL_T / 2, b.y + (y0 > 0.1 ? y0 : y0 - ROOTS), b.y + (y1 < b.h - 0.1 ? y1 - 0.15 : y1));
      }
  }
  return out;
}
