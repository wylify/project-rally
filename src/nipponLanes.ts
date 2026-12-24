// Lanes and alleys of the Japanese towns: the gaps the fabric leaves between
// neighbouring plots become paved alleys that open onto the road, the gap
// between a front row and the row behind becomes a back lane, so the plots
// stand in blocks with lanes round them, not as boxes on grass. (The houses
// along the side streets: nipponEnds.ts.) Drawn into a stretch's own
// builders (nippon.ts Scene): no draw calls of their own.

import { alley, backLane, drapeQuad, paved } from './lanePieces';
import { SURF } from './atlas';
import type { Surf } from './atlas';
import type { FabricRoad, Plot } from './fabric';
import { stream } from './noise';
import type { GB } from './structures';
import { toWorld } from './townKit';
import type { Kit } from './townKitMesh';
import { tarmacQuad } from './townKitMesh';
import { settings } from './settings';

type V3 = [number, number, number];

const LANE_SALT = 0x7b3e91c5;

export interface LaneHost {
  kit: Kit;
  road: FabricRoad;
}

/** A quad of ground (four world corners, in order round it) paved and laid over the land, cut into ~2 m cells. */
function pave(gb: GB, ground: (x: number, z: number) => number, c: [number, number][], lift: number, hex: number, surf: Surf = SURF.CONCRETE): void {
  gb.at(0, 0, 0, 0);
  gb.surf = surf;
  drapeQuad(c, ground, lift, (p, q, r, t) => gb.quadW(p, q, r, t, hex));
}

/** Town-layout-2: the same quad in the road's own tarmac, draped on the ground (a u..v grid of ~2 m cells). */
function paveTar(kit: Kit, c: [number, number][]): void {
  const [a, b, cc, d] = c;
  const lenU = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(cc[0] - d[0], cc[1] - d[1]));
  const lenV = Math.max(Math.hypot(d[0] - a[0], d[1] - a[1]), Math.hypot(cc[0] - b[0], cc[1] - b[1]));
  const nu = Math.max(1, Math.ceil(lenU / 2));
  const nv = Math.max(1, Math.ceil(lenV / 2));
  const P = (u: number, v: number): V3 => {
    const x0 = a[0] + (b[0] - a[0]) * u;
    const z0 = a[1] + (b[1] - a[1]) * u;
    const x1 = d[0] + (cc[0] - d[0]) * u;
    const z1 = d[1] + (cc[1] - d[1]) * u;
    return [x0 + (x1 - x0) * v, 0, z0 + (z1 - z0) * v];
  };
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) tarmacQuad(kit, P(i / nu, j / nv), P(i / nu, (j + 1) / nv), P((i + 1) / nu, j / nv), P((i + 1) / nu, (j + 1) / nv), [(j / nv) * 2 - 1, ((j + 1) / nv) * 2 - 1], [(i / nu) * lenU, ((i + 1) / nu) * lenU]);
}

/** Alleys between neighbouring plots and back lanes between rows. */
export function* lanes(h: LaneHost, plots: Plot[]): Generator<void, void, void> {
  const { kit, road } = h;
  const gb = kit.gb;
  const g = kit.ground;
  const rich = settings.graphics === 'high';
  const bySide = new Map<string, Plot[]>();
  for (const p of plots) {
    if (!paved(p)) continue;
    const key = `${p.side}:${p.row}`;
    (bySide.get(key) ?? bySide.set(key, []).get(key)!).push(p);
  }
  const stone = (p: Plot) => p.district === 'onsen' || p.district === 'shrine' || p.district === 'castle' || p.district === 'oldtown' || p.district === 'matsuri' || p.district === 'onsenstreet';
    for (const list of bySide.values()) {
    list.sort((a, b) => a.i - b.i);
    for (let k = 1; k < list.length; k++) {
      const A = list[k - 1];
      const B = list[k];
      const lane = alley(plots, road, A, B);
      if (!lane) continue;
      yield;
      const { corners, gap, mouth } = lane;
      const r = stream((A.seed ^ B.seed) >>> 0, LANE_SALT);
      if (stone(A) || !kit.tar) pave(gb, g, corners, 0.1, stone(A) ? 0x8a867e : 0x5c5c60, stone(A) ? SURF.STONE : SURF.CONCRETE);
      else paveTar(kit, corners);
      if (!stone(A) && gap > 2.2) {
        // White edge lines down both sides of an asphalt lane.
        for (const t of [0.12, 0.88]) {
          const m = (u: [number, number], v: [number, number]): [number, number] => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
          const e0 = m(corners[0], corners[3]);
          const e1 = m(corners[1], corners[2]);
          const nx = (corners[3][0] - corners[0][0]) / (gap || 1);
          const nz = (corners[3][1] - corners[0][1]) / (gap || 1);
          pave(gb, g, [e0, e1, [e1[0] + nx * 0.12, e1[1] + nz * 0.12], [e0[0] + nx * 0.12, e0[1] + nz * 0.12]], kit.tar ? 0.07 : 0.13, 0xe8e8e0);
        }
      }
      // A manhole in the lane.
      if (rich && r() < 0.6) {
        const t = 0.3 + r() * 0.4;
        const mx = (corners[0][0] + corners[3][0]) / 2 + ((corners[1][0] + corners[2][0]) / 2 - (corners[0][0] + corners[3][0]) / 2) * t;
        const mz = (corners[0][1] + corners[3][1]) / 2 + ((corners[1][1] + corners[2][1]) / 2 - (corners[0][1] + corners[3][1]) / 2) * t;
        gb.at(mx, g(mx, mz) + (kit.tar && !stone(A) ? 0.05 : 0.12), mz, A.rot);
        gb.surf = SURF.STEEL;
        gb.cylinder(0, 0, 0.32, 0, 0.03, 0x4a4a4c, 0, 0, 10);
        gb.box(0, 0.035, 0, 0.42, 0.01, 0.05, 0x3a3a3c);
        gb.box(0, 0.035, 0, 0.05, 0.01, 0.42, 0x3a3a3c);
      }
      // (Corner mirrors once stood at these mouths: their draws are still taken. nippon.ts places the few there are.)
      if (A.row === 0 && mouth > 0.6 && r() < 0.5) r();
    }
  }
  // The back lane between a front row and the row behind it.
  for (const A of plots) {
    if (!paved(A)) continue;
    const lane = backLane(plots, A);
    if (!lane) continue;
    yield;
    const { corners, gap } = lane;
    const c = (lx: number, lz: number): [number, number] => {
      const w = toWorld(A.x, A.z, A.rot, lx, lz);
      return [w.x, w.z];
    };
    const hw = A.w / 2;
    const back: [number, number][] = [c(-hw, -A.d / 2), c(-hw, -A.d / 2 - gap), c(hw, -A.d / 2 - gap), c(hw, -A.d / 2)];
    if (stone(A) || !kit.tar) pave(gb, g, corners, 0.12, stone(A) ? 0x8e8a82 : 0x606064, stone(A) ? SURF.STONE : SURF.CONCRETE);
    else paveTar(kit, back);
    // A drain along it, and a block wall here and there on the back of the plot.
    if (rich) {
      gb.at(0, 0, 0, 0);
      pave(gb, g, [c(-hw, -A.d / 2 - 0.05), c(hw, -A.d / 2 - 0.05), c(hw, -A.d / 2 - 0.45), c(-hw, -A.d / 2 - 0.45)], 0.15, 0x7a7a76);
    }
  }
}
