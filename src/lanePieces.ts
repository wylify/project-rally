// Where the alleys between town plots and the back lanes behind them are paved: shared by what draws them
// (nipponLanes.ts) and what keeps the drawn ground under them (stonePaving.ts). Pure geometry.
import type { FabricRoad, Plot } from './fabric';
import { hasFront, toLocal, toWorld } from './townKit';

type V3 = [number, number, number];
export type Corners = [number, number][];

/** A plot whose lanes are paved. */
export const paved = (p: Plot): boolean => p.density >= 0.42 && p.kind !== 'field';

export const laneBehind = (plots: Plot[], p: Plot): Plot | undefined => plots.find((q) => q.side === p.side && q.row === p.row + 1 && q.i === p.i);

/** The alley between neighbours A and B (next to each other in a row), or null. `mouth`: how far it runs out to the road's edge. */
export function alley(plots: Plot[], road: FabricRoad, A: Plot, B: Plot): { corners: Corners; gap: number; mouth: number } | null {
  const rel = toLocal(A, B.x, B.z);
  const sg = Math.sign(rel.lx) || 1;
  const gap = Math.abs(rel.lx) - A.w / 2 - B.w / 2;
  if (gap < 1.1 || gap > 14 || Math.abs(rel.lz) > 6) return null;
  // From the road's edge (front row) or the back lane (rows behind), to the back lane behind.
  const fA = toWorld(A.x, A.z, A.rot, sg * (A.w / 2), A.d / 2);
  // (Town-layout-2: in front of the plots the forecourts pave it, townFront.ts.)
  const mouth = A.row === 0 ? Math.max(0, road.distanceToRoad(fA.x, fA.z) - road.halfAt(A.i) - 0.1) : 0;
  const toRoad = hasFront(A) && hasFront(B) ? 0 : mouth;
  const bA = laneBehind(plots, A);
  const back = bA ? Math.max(0, -toLocal(A, bA.x, bA.z).lz - A.d / 2 - bA.d / 2) : 1.5;
  const ext = (q: Plot, lx: number, lz: number) => {
    const w = toWorld(q.x, q.z, q.rot, lx, lz);
    return [w.x, w.z] as [number, number];
  };
  return { corners: [ext(A, sg * (A.w / 2), A.d / 2 + toRoad), ext(A, sg * (A.w / 2), -A.d / 2 - back), ext(B, -sg * (B.w / 2), -B.d / 2 - back), ext(B, -sg * (B.w / 2), B.d / 2 + toRoad)], gap, mouth };
}

/** The back lane between A and the plot behind it (depth `gap`), or null. */
export function backLane(plots: Plot[], A: Plot): { corners: Corners; gap: number } | null {
  const B = laneBehind(plots, A);
  if (!B || !paved(B)) return null;
  const gap = -toLocal(A, B.x, B.z).lz - A.d / 2 - B.d / 2;
  if (gap < 1.5 || gap > 10) return null;
  const c = (lx: number, lz: number): [number, number] => {
    const w = toWorld(A.x, A.z, A.rot, lx, lz);
    return [w.x, w.z];
  };
  const hw = A.w / 2;
  return { corners: [c(-hw, -A.d / 2), c(hw, -A.d / 2), c(hw, -A.d / 2 - gap), c(-hw, -A.d / 2 - gap)], gap };
}

/** A quad of ground (four world corners, in order round it) laid over the land, cut into ~2 m cells, finer where the land bends more than those can follow. */
export function drapeQuad(c: Corners, ground: (x: number, z: number) => number, lift: number, each: (a: V3, b: V3, c: V3, d: V3) => void): void {
  const [a, b, cc, d] = c;
  const lenU = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(cc[0] - d[0], cc[1] - d[1]));
  const lenV = Math.max(Math.hypot(d[0] - a[0], d[1] - a[1]), Math.hypot(cc[0] - b[0], cc[1] - b[1]));
  let nu = Math.max(1, Math.ceil(lenU / 2));
  let nv = Math.max(1, Math.ceil(lenV / 2));
  const P = (u: number, v: number): V3 => {
    const x0 = a[0] + (b[0] - a[0]) * u;
    const z0 = a[1] + (b[1] - a[1]) * u;
    const x1 = d[0] + (cc[0] - d[0]) * u;
    const z1 = d[1] + (cc[1] - d[1]) * u;
    const x = x0 + (x1 - x0) * v;
    const z = z0 + (z1 - z0) * v;
    return [x, ground(x, z) + lift, z];
  };
  for (let cut = 0; cut < 2; cut++) {
    // How far the cells' flat halves leave the land, at the middles of their edges.
    let off = 0;
    for (let i = 0; i <= nu; i++)
      for (let j = 0; j <= nv; j++) {
        const y = P(i / nu, j / nv)[1];
        for (const [du, dv] of [[1, 0], [0, 1], [1, 1]]) {
          if (i + du > nu || j + dv > nv) continue;
          off = Math.max(off, Math.abs(P((i + du / 2) / nu, (j + dv / 2) / nv)[1] - (y + P((i + du) / nu, (j + dv) / nv)[1]) / 2));
        }
      }
    if (off < 0.12) break;
    nu *= 2;
    nv *= 2;
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) each(P(i / nu, j / nv), P(i / nu, (j + 1) / nv), P((i + 1) / nu, (j + 1) / nv), P((i + 1) / nu, j / nv));
}
