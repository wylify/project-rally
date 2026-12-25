// S7: the ground left between a creek's end, the road's pavement and whatever else is paved there. Where these met
// at a sharp angle (in the nose of a hairpin above all) it ran out into tips and slits, deep between the stones.
// Here everything a disc of `ROUND` metres does not fit into is paved: what stays open ends in a round nose, with a
// line of edging stones round it. Worked out on a small grid round each end, once, from the plan; no random draws.

import type { Plot } from './fabric';
import { creekCovers, creekRuns, type CreekRun, type StreamHost } from './nipponStream';
import type { PavedRoad } from './stonePaving';
import { forecourtColumns, forecourtPieces } from './townFront';
import { hasFront, toLocal } from './townKit';
import { jointColumns, jointsOf } from './townJoints';

type V3 = [number, number, number];

/** Radius of the open ground's corners (m). */
const ROUND = 1.1;
/** The grid, and how far round an end it is looked at (m). */
const STEP = 0.4;
const REACH = 13;
const N = Math.round((2 * REACH) / STEP) + 1;
/** Width of the edging stones. */
const EDGING = 0.2;

export interface NosePiece {
  p: [V3, V3, V3];
  edging: boolean;
}

export interface Nose {
  x0: number;
  z0: number;
  /** Per grid cell: paved here? */
  on: Uint8Array;
  pieces: NosePiece[];
  /** Its outer edge, piece by piece. */
  rim: [V3, V3][];
}

const noses = new WeakMap<CreekRun, { key: number; ends: [Nose | null, Nose | null] }>();

/** Is (x, z) paved (1), under a house (2), or open ground (0)? */
function what(road: PavedRoad, plots: Plot[], x: number, z: number): 0 | 1 | 2 {
  const i = road.nearestIndex(x, z);
  if (i < 0) return 0;
  if (road.distanceToRoad(x, z) - road.halfAt(i) < (road.pavedAt?.(i) ? 1.65 : 0)) return 1;
  if (road.creekHost && creekCovers(road.creekHost, x, z, 0)) return 1;
  for (const p of plots) {
    const { lx, lz } = toLocal(p, x, z);
    if (Math.abs(lx) <= p.w / 2 && Math.abs(lz) <= p.d / 2) return 2;
  }
  return 0;
}

function work(road: PavedRoad, run: CreekRun, dir: -1 | 1): Nose | null {
  const k = dir < 0 ? 0 : run.pts.length - 1;
  const q = run.pts[k];
  const x0 = q.x - REACH;
  const z0 = q.z - REACH;
  const plots = road.fabricIndex.plotsNear(q.x, q.z, REACH + 16);
  const kind = new Uint8Array(N * N);
  for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) kind[b * N + a] = what(road, plots, x0 + a * STEP, z0 + b * STEP);
  // The forecourts and what joins them, as they are drawn.
  const piece = (p: V3, q: V3, r: V3) => {
    const [ux, uz, vx, vz] = [q[0] - p[0], q[2] - p[2], r[0] - p[0], r[2] - p[2]];
    const det = ux * vz - uz * vx;
    if (Math.abs(det) < 1e-4) return;
    for (let b = Math.max(0, Math.ceil((Math.min(p[2], q[2], r[2]) - z0) / STEP)); b < N && z0 + b * STEP <= Math.max(p[2], q[2], r[2]); b++)
      for (let a = Math.max(0, Math.ceil((Math.min(p[0], q[0], r[0]) - x0) / STEP)); a < N && x0 + a * STEP <= Math.max(p[0], q[0], r[0]); a++) {
        const [px, pz] = [x0 + a * STEP - p[0], z0 + b * STEP - p[2]];
        const [s, t] = [(px * vz - pz * vx) / det, (ux * pz - uz * px) / det];
        if (s >= 0 && t >= 0 && s + t <= 1 && kind[b * N + a] === 0) kind[b * N + a] = 1;
      }
  };
  const quad = (a: V3, b: V3, c: V3, d: V3) => (piece(a, b, c), piece(a, c, d));
  const done = new Set<unknown>();
  for (const p of plots) {
    if (!hasFront(p)) continue;
    const [l, r] = p.reach ?? [0, 0];
    forecourtPieces(forecourtColumns(p, road, -p.w / 2 - l, p.w / 2 + r), quad);
    for (const j of jointsOf(p)) if (!done.has(j)) (done.add(j), forecourtPieces(jointColumns(j, road), quad));
  }
  // Where a disc's middle may lie: as far from all paving as its radius (less what the grid does not see).
  const least = (ROUND - STEP * 0.7) / STEP;
  const w = Math.ceil(least);
  const free = new Uint8Array(N * N);
  for (let b = 0; b < N; b++)
    for (let a = 0; a < N; a++) {
      if (kind[b * N + a] === 1) continue;
      let ok = true;
      for (let v = -w; v <= w && ok; v++)
        for (let u = -w; u <= w; u++) {
          const [c, d] = [a + u, b + v];
          if (u * u + v * v < least * least && c >= 0 && d >= 0 && c < N && d < N && kind[d * N + c] === 1) {
            ok = false;
            break;
          }
        }
      if (ok) free[b * N + a] = 1;
    }
  // How far each point is from the nearest such middle.
  const m = Math.ceil(ROUND / STEP) + 2;
  const far = new Float32Array(N * N);
  for (let b = 0; b < N; b++)
    for (let a = 0; a < N; a++) {
      let d2 = m * m;
      for (let v = Math.max(-m, -b); v <= Math.min(m, N - 1 - b); v++) for (let u = Math.max(-m, -a); u <= Math.min(m, N - 1 - a); u++) if (free[(b + v) * N + a + u]) d2 = Math.min(d2, u * u + v * v);
      far[b * N + a] = Math.sqrt(d2) * STEP - ROUND;
    }
  const out: Nose = { x0, z0, on: new Uint8Array(N * N), pieces: [], rim: [] };
  type P = { x: number; z: number; f: number };
  const cut = (l: P[], g: (p: P) => number): P[] => {
    const r: P[] = [];
    for (let i = 0; i < l.length; i++) {
      const [p, n] = [l[i], l[(i + 1) % l.length]];
      const [s, t] = [g(p), g(n)];
      if (s >= 0) r.push(p);
      if ((s > 0 && t < 0) || (s < 0 && t > 0)) { const e = s / (s - t); r.push({ x: p.x + (n.x - p.x) * e, z: p.z + (n.z - p.z) * e, f: p.f + (n.f - p.f) * e }); }
    }
    return r;
  };
  const lay = (p: P): V3 => [p.x, road.heightAt(p.x, p.z) + 0.035, p.z];
  for (let b = 1; b + 2 < N; b++)
    for (let a = 1; a + 2 < N; a++) {
      const at = [b * N + a, b * N + a + 1, (b + 1) * N + a + 1, (b + 1) * N + a];
      // (Only round open ground: under what is paved already it is not needed.)
      if (!at.some((c) => kind[c] === 0 && far[c] > 0)) continue;
      out.on[at[0]] = 1;
      const P4 = at.map((c): P => ({ x: x0 + (c % N) * STEP, z: z0 + Math.floor(c / N) * STEP, f: far[c] }));
      for (const tri of [[P4[0], P4[3], P4[1]], [P4[1], P4[3], P4[2]]]) {
        const all = cut(tri, (p) => p.f);
        for (const [part, edging] of [[cut(all, (p) => EDGING - p.f), true], [cut(all, (p) => p.f - EDGING), false]] as const)
          for (let i = 1; i + 1 < part.length; i++) out.pieces.push({ p: [lay(part[0]), lay(part[i]), lay(part[i + 1])], edging });
        for (let i = 0; i < all.length; i++) {
          const [p, n] = [all[i], all[(i + 1) % all.length]];
          if (Math.abs(p.f) < 1e-5 && Math.abs(n.f) < 1e-5) out.rim.push([lay(p), lay(n)]);
        }
      }
    }
  return out.pieces.length ? out : null;
}

/** What is paved beside the end `dir` of a run, or null. */
export function noseAt(road: PavedRoad, run: CreekRun, dir: -1 | 1): Nose | null {
  // (More may have been laid since, on an endless road.)
  const key = (road.fabricIndex as unknown as { plots?: Plot[] }).plots?.length ?? 0;
  let c = noses.get(run);
  if (!c || c.key !== key) noses.set(run, (c = { key, ends: [work(road, run, -1), work(road, run, 1)] }));
  return c.ends[dir < 0 ? 0 : 1];
}

/** Is (x, z) on one of those? */
export function onNose(road: PavedRoad, h: StreamHost, x: number, z: number): boolean {
  for (const run of creekRuns(h))
    for (const dir of [-1, 1] as const) {
      const q = run.pts[dir < 0 ? 0 : run.pts.length - 1];
      if (Math.abs(q.x - x) > REACH || Math.abs(q.z - z) > REACH) continue;
      const n = noseAt(road, run, dir);
      if (n?.on[Math.floor((z - n.z0) / STEP) * N + Math.floor((x - n.x0) / STEP)]) return true;
    }
  return false;
}
