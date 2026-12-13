// Lanes and alleys of the Japanese towns: the gaps the fabric leaves between
// neighbouring plots become paved alleys that open onto the road, the gap
// between a front row and the row behind becomes a back lane, so the plots
// stand in blocks with lanes round them, not as boxes on grass. The side
// streets of the fabric get houses along them. Drawn into a stretch's own
// builders (nippon.ts Scene): no draw calls of their own.

import { SURF } from './atlas';
import type { Surf } from './atlas';
import type { FabricRoad, Plot, Street } from './fabric';
import { stream } from './noise';
import { drawJapanese, mul } from './nipponHouses';
import type { GB } from './structures';
import type { BuildingPart } from './townKit';
import { hasFront, streetEndAt, streetLevel, toWorld, STREET_END_D, STREET_WALK } from './townKit';
import type { Kit } from './townKitMesh';
import { tarmacQuad } from './townKitMesh';
import { settings } from './settings';

type V3 = [number, number, number];

const LANE_SALT = 0x7b3e91c5;

export interface LaneHost {
  kit: Kit;
  road: FabricRoad;
  /** On a plot or side street (or within m of one). */
  covers(x: number, z: number, m: number): boolean;
  /** A box the car hits (world centre, yaw, half sizes, top). */
  solidBox(cx: number, cz: number, rot: number, hw: number, hd: number, y1: number): void;
  solid(x: number, z: number, r: number, h: number): void;
}

/** A quad of ground (four world corners, in order round it) paved and laid over the land, cut into ~2 m cells. */
function pave(gb: GB, ground: (x: number, z: number) => number, c: [number, number][], lift: number, hex: number, surf: Surf = SURF.CONCRETE): void {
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
    const x = x0 + (x1 - x0) * v;
    const z = z0 + (z1 - z0) * v;
    return [x, ground(x, z) + lift, z];
  };
  gb.at(0, 0, 0, 0);
  gb.surf = surf;
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const p00 = P(i / nu, j / nv);
      const p10 = P((i + 1) / nu, j / nv);
      const p11 = P((i + 1) / nu, (j + 1) / nv);
      const p01 = P(i / nu, (j + 1) / nv);
      gb.quadW(p00, p01, p11, p10, hex);
    }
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

/** (x, z) in plot `p`'s local frame. */
function local(p: Plot, x: number, z: number): { lx: number; lz: number } {
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  const dx = x - p.x;
  const dz = z - p.z;
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}

const town = (p: Plot) => p.density >= 0.42 && p.kind !== 'field';

/** Alleys between neighbouring plots and back lanes between rows. */
export function lanes(h: LaneHost, plots: Plot[]): void {
  const { kit, road } = h;
  const gb = kit.gb;
  const g = kit.ground;
  const rich = settings.graphics === 'high';
  const bySide = new Map<string, Plot[]>();
  for (const p of plots) {
    if (!town(p)) continue;
    const key = `${p.side}:${p.row}`;
    (bySide.get(key) ?? bySide.set(key, []).get(key)!).push(p);
  }
  const stone = (p: Plot) => p.district === 'onsen' || p.district === 'shrine' || p.district === 'castle' || p.district === 'oldtown' || p.district === 'matsuri' || p.district === 'onsenstreet';
  const behind = (p: Plot) => plots.find((q) => q.side === p.side && q.row === p.row + 1 && q.i === p.i);
  for (const list of bySide.values()) {
    list.sort((a, b) => a.i - b.i);
    for (let k = 1; k < list.length; k++) {
      const A = list[k - 1];
      const B = list[k];
      const rel = local(A, B.x, B.z);
      const sg = Math.sign(rel.lx) || 1;
      const gap = Math.abs(rel.lx) - A.w / 2 - B.w / 2;
      if (gap < 1.1 || gap > 14 || Math.abs(rel.lz) > 6) continue;
      const r = stream((A.seed ^ B.seed) >>> 0, LANE_SALT);
      // From the road's edge (front row) or the back lane (rows behind), to the back lane behind.
      const fA = toWorld(A.x, A.z, A.rot, sg * (A.w / 2), A.d / 2);
      // (Town-layout-2: in front of the plots the forecourts pave it, townFront.ts.)
      const mouth = A.row === 0 ? Math.max(0, road.distanceToRoad(fA.x, fA.z) - road.halfAt(A.i) - 0.1) : 0;
      const toRoad = hasFront(A) && hasFront(B) ? 0 : mouth;
      const bA = behind(A);
      const back = bA ? Math.max(0, -local(A, bA.x, bA.z).lz - A.d / 2 - bA.d / 2) : 1.5;
      const ext = (q: Plot, lx: number, lz: number) => {
        const w = toWorld(q.x, q.z, q.rot, lx, lz);
        return [w.x, w.z] as [number, number];
      };
      const corners: [number, number][] = [
        ext(A, sg * (A.w / 2), A.d / 2 + toRoad),
        ext(A, sg * (A.w / 2), -A.d / 2 - back),
        ext(B, -sg * (B.w / 2), -B.d / 2 - back),
        ext(B, -sg * (B.w / 2), B.d / 2 + toRoad),
      ];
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
    if (!town(A)) continue;
    const B = behind(A);
    if (!B || !town(B)) continue;
    const gap = -local(A, B.x, B.z).lz - A.d / 2 - B.d / 2;
    if (gap < 1.5 || gap > 10) continue;
    const c = (lx: number, lz: number): [number, number] => {
      const w = toWorld(A.x, A.z, A.rot, lx, lz);
      return [w.x, w.z];
    };
    const hw = A.w / 2;
    const back: [number, number][] = [c(-hw, -A.d / 2), c(-hw, -A.d / 2 - gap), c(hw, -A.d / 2 - gap), c(hw, -A.d / 2)];
    if (stone(A) || !kit.tar) pave(gb, g, [c(-hw, -A.d / 2), c(hw, -A.d / 2), c(hw, -A.d / 2 - gap), c(-hw, -A.d / 2 - gap)], 0.12, stone(A) ? 0x8e8a82 : 0x606064, stone(A) ? SURF.STONE : SURF.CONCRETE);
    else paveTar(kit, back);
    // A drain along it, and a block wall here and there on the back of the plot.
    if (rich) {
      gb.at(0, 0, 0, 0);
      pave(gb, g, [c(-hw, -A.d / 2 - 0.05), c(hw, -A.d / 2 - 0.05), c(hw, -A.d / 2 - 0.45), c(-hw, -A.d / 2 - 0.45)], 0.15, 0x7a7a76);
    }
  }
}

// ------------------------------------------------------------------ houses along the side streets

const STREET_UNITS: { jp: BuildingPart['jp']; w: [number, number]; d: [number, number]; h: [number, number]; weight: number }[] = [
  { jp: 'machiya', w: [3.8, 5.6], d: [5.2, 6.4], h: [5.6, 6.0], weight: 4 },
  { jp: 'shop', w: [4, 6], d: [5, 6.4], h: [3.2, 6.4], weight: 2 },
  { jp: 'modern', w: [5.8, 7.4], d: [5.6, 6.4], h: [6.2, 6.6], weight: 1.5 },
  { jp: 'garage', w: [3, 4], d: [5, 6], h: [2.6, 2.8], weight: 1 },
];

/** Houses down both sides of each side street, their fronts to it, where the ground is free. */
export function streetHouses(h: LaneHost, streets: Street[]): void {
  const { kit, road } = h;
  const g = kit.ground;
  for (const s of streets) {
    const dx = s.x1 - s.x0;
    const dz = s.z1 - s.z0;
    const full = Math.hypot(dx, dz);
    // Town-layout-2: as far as it is planned to run (townGround.ts); not at all if it was dropped.
    const len = streetEndAt(s);
    if (s.run?.drop || len < 14) continue;
    const ux = dx / full;
    const uz = dz / full;
    const r = stream(((Math.round(s.x0) * 73856093) ^ (Math.round(s.z0) * 19349663)) >>> 0, LANE_SALT);
    for (const side of [-1, 1]) {
      const nx = -uz * side;
      const nz = ux * side;
      // Fronts toward the street: local +z points back across to it.
      const rot = Math.atan2(-nx, -nz);
      let t = 7 + r() * 2;
      let lastH = -1;
      while (t < len - 3) {
        const total = STREET_UNITS.reduce((a, u) => a + u.weight, 0);
        let x = r() * total;
        const u = STREET_UNITS.find((q) => (x -= q.weight) <= 0) ?? STREET_UNITS[0];
        const w = u.w[0] + r() * (u.w[1] - u.w[0]);
        const d = u.d[0] + r() * (u.d[1] - u.d[0]);
        let hh = u.h[0] + r() * (u.h[1] - u.h[0]);
        if (Math.abs(hh - lastH) < 0.3) hh += 0.4;
        if (t + w > len - STREET_END_D - 0.3) break;
        const off = s.half + 1.6 + d / 2;
        const cx = s.x0 + ux * (t + w / 2) + nx * off;
        const cz = s.z0 + uz * (t + w / 2) + nz * off;
        // Every corner on free, dry land, clear of the road and the plots.
        let ok = true;
        let gmin = Infinity;
        let gmax = -Infinity;
        for (const a of [-0.5, 0, 0.5])
          for (const b of [-0.5, 0.5]) {
            const q = toWorld(cx, cz, rot, a * w, b * d);
            if (road.distanceToRoad(q.x, q.z) < road.halfAt(s.i) + 3 || h.covers(q.x, q.z, 0.6) || (road.waterLevel !== null && g(q.x, q.z) < road.waterLevel + 0.5)) ok = false;
            const y = g(q.x, q.z);
            gmin = Math.min(gmin, y);
            gmax = Math.max(gmax, y);
          }
        if (!ok || gmax - gmin > 2.5) {
          t += 3;
          continue;
        }
        // (Town-layout-2: at the street's level, not up on the highest ground; the slope behind runs into it.)
        // (At the street's own level and a step up from its pavement: cut into the land or on a base over it.)
        const sy = streetLevel(s, road, t + w / 2);
        const y = sy + 0.3;
        const foot = Math.min(gmin, y) - 0.5;
        kit.gb.at(cx, foot, cz, rot);
        kit.gb.surf = SURF.DRYSTONE;
        kit.gb.box(0, (y - foot) / 2, 0, w + 0.1, y - foot, d + 0.1, mul(0x8a867c, 0.95));
        const bp: BuildingPart = { lx: 0, lz: 0, w: w - 0.05, d, h: hh, roof: 'gable', seed: Math.floor(r() * 1e9), jp: u.jp };
        kit.gb.at(cx, y + 0.03, cz, rot);
        kit.win.at(cx, y + 0.03, cz, rot);
        drawJapanese(kit, bp, true);
        h.solidBox(cx, cz, rot, w / 2, d / 2, y + hh + 1.5);
        lastH = hh;
        t += w + (r() < 0.25 ? 1.2 : 0);
      }
    }
    endHouse(h, s, len, ux, uz);
  }
}

/** Town-layout-2 (#11): a house across the end of a side street, its front down the street. */
function endHouse(h: LaneHost, s: Street, len: number, ux: number, uz: number): void {
  const { kit, road } = h;
  const g = kit.ground;
  const te = len - STREET_END_D / 2;
  const cx = s.x0 + ux * te;
  const cz = s.z0 + uz * te;
  const rot = Math.atan2(-ux, -uz);
  const y = streetLevel(s, road, te) - 0.03;
  const w = 2 * (s.half + STREET_WALK) + 1.2;
  const d = STREET_END_D - 0.4;
  let gmin = y;
  for (const a of [-0.5, 0.5])
    for (const b of [-0.5, 0.5]) {
      const q = toWorld(cx, cz, rot, a * w, b * d);
      gmin = Math.min(gmin, g(q.x, q.z));
    }
  const r = stream(((Math.round(s.x1) * 73856093) ^ (Math.round(s.z1) * 19349663)) >>> 0, LANE_SALT ^ 0x51ed);
  kit.gb.at(cx, gmin - 0.5, cz, rot);
  kit.gb.surf = SURF.DRYSTONE;
  kit.gb.box(0, (y - gmin + 0.5) / 2, 0, w + 0.1, y - gmin + 0.5, d + 0.1, mul(0x8a867c, 0.95));
  const jp: BuildingPart['jp'] = r() < 0.5 ? 'shop' : r() < 0.5 ? 'machiya' : 'modern';
  const bp: BuildingPart = { lx: 0, lz: 0, w, d, h: 5.6 + r() * 1.0, roof: 'gable', seed: Math.floor(r() * 1e9), jp };
  kit.gb.at(cx, y + 0.03, cz, rot);
  kit.win.at(cx, y + 0.03, cz, rot);
  drawJapanese(kit, bp, true);
}
