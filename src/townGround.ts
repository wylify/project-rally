// Town-layout-2 (alpha4 playtest): the ground the car drives on in town is the
// ground that is drawn. A side street gets one planned surface (`planStreets`):
// level with the road at its mouth, then following the land at no more than
// about 1 in 8, cut into the slope or built up on a fill between retaining
// walls. Where that would take walls of more than ~3 m the street ends there;
// a street left too short to be worth it is dropped. The terrain under the
// streets, their junction aprons, the town forecourts and the drive-in lots is
// then set to those surfaces (`townFloors`, `carveGrid`), so the physics height
// queries (`heightAt`) and the draped meshes agree exactly.
//
// Pure data and numbers: no random draws, nothing drawn. Only era-2 lands have
// a fabric, so older landscapes never come here.

import type { Fabric, FabricRoad, Plot, Street, StreetRun } from './fabric';
import { accessOf, boxesMeet, drivable, flightBox, frontY, hasFront, layoutPlot, setbackAt, streetMouth, toLocal, toWorld, CLOSE_AT, STREET_WALK } from './townKit';
import type { GateBox } from './townKit';
import { FOOT_OFF, FOOT_RUN, FOOT_W } from './yards';
import type { Family } from './biomes';
import { kerbFloors } from './kerbRuns';
import { onStreet, streetBoxes, streetGround } from './sideStreets';
import { HALL_WALL, SHED_REACH, type YardPlan } from './yards';

/** Steepest a side street climbs or falls (rise over run). */
export const STREET_GRADE = 0.12;
/** Highest retaining wall a street is cut or built up between. */
const WALL_MAX = 3;
/** Shortest street worth building past its mouth (closure, some houses, the end building). */
const MIN_RUN = 18;
/** The junction apron's flare and depth (m). */
export const JUNCTION_FLARE = 3;
/** How far past the pavement the street's level ground reaches (its retaining walls stand there):
 *  a grid cell's diagonal, so no ground triangle under the street has a corner off its level. */
export const STREET_BAND = 3.6;
/** The same margin round a forecourt (m). */
const CELL_REACH = 3.6;

/** Plans every side street's surface (call once, right after the fabric is laid, before any carving). */
export function planStreets(f: Fabric, road: FabricRoad): void {
  for (const s of f.streets) if (!s.run) s.run = planStreet(s, road);
}

function planStreet(s: Street, road: FabricRoad): StreetRun {
  const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1;
  const ux = (s.x1 - s.x0) / len;
  const uz = (s.z1 - s.z0) / len;
  const at = (t: number, off: number) => ({ x: s.x0 + ux * t - uz * off, z: s.z0 + uz * t + ux * off });
  const G = (t: number, off: number) => {
    const q = at(t, off);
    return road.heightAt(q.x, q.z);
  };
  const mouth = streetMouth(s, road);
  const m0 = at(mouth, 0);
  const ni = road.nearestIndex(m0.x, m0.z);
  // The road's own surface where the street leaves it (not the verge's ditch).
  const y0 = ni >= 0 ? road.ys[ni] : road.heightAt(m0.x, m0.z);
  const P = s.half + STREET_WALK;
  const side = P + STREET_BAND + 1.5;
  const n = Math.floor(len);
  const lv: number[] = [];
  let end = len;
  let y = y0;
  for (let t = 0; t <= n; t++) {
    if (t <= mouth) {
      lv.push(y0);
      continue;
    }
    // The land under it (across its width), and how far the level may move in a metre.
    const g = (G(t, -s.half) + G(t, 0) + G(t, s.half)) / 3;
    y = Math.min(y + STREET_GRADE, Math.max(y - STREET_GRADE, g));
    lv.push(y);
    if (t < mouth + CLOSE_AT + 2) continue;
    const wall = Math.max(Math.abs(g - y), Math.abs(G(t, -side) - y), Math.abs(G(t, side) - y));
    if (wall > WALL_MAX) {
      end = t - 1;
      break;
    }
  }
  const drop = end - mouth < MIN_RUN;
  return { mouth, end: Math.min(end, len), lv, drop };
}

/** The planned level of a street `t` m along it (no lift). */
export function runLevel(r: StreetRun, t: number): number {
  const lv = r.lv;
  const k = Math.max(0, Math.min(lv.length - 1, t));
  const i = Math.min(lv.length - 2, Math.floor(k));
  if (i < 0) return lv[0];
  return lv[i] + (lv[i + 1] - lv[i]) * (k - i);
}

// ------------------------------------------------------------------ floors

/** A piece of town ground with a set surface: a box to look in, and the height at (x, z) (NaN: not on it). */
export interface Floor {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  at(x: number, z: number): number;
}

function boxOf(pts: { x: number; z: number }[], pad: number): Pick<Floor, 'x0' | 'z0' | 'x1' | 'z1'> {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    z0 = Math.min(z0, p.z);
    x1 = Math.max(x1, p.x);
    z1 = Math.max(z1, p.z);
  }
  return { x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad };
}

/** The street and its junction apron, as a floor. */
function streetFloor(s: Street, road: FabricRoad): Floor | null {
  const r = s.run;
  if (!r || r.drop) return null;
  if (s.mouth) return plannedFloor(s, road, false);
  const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1;
  const ux = (s.x1 - s.x0) / len;
  const uz = (s.z1 - s.z0) / len;
  const B = s.half + STREET_WALK + STREET_BAND;
  const F = JUNCTION_FLARE;
  const reach = B + F + 1;
  const corners = [
    { x: s.x0 - uz * reach, z: s.z0 + ux * reach },
    { x: s.x0 + uz * reach, z: s.z0 - ux * reach },
    { x: s.x0 + ux * r.end - uz * reach, z: s.z0 + uz * r.end + ux * reach },
    { x: s.x0 + ux * r.end + uz * reach, z: s.z0 + uz * r.end - ux * reach },
  ];
  return {
    ...boxOf(corners, 1),
    at(x: number, z: number): number {
      const ex = x - s.x0;
      const ez = z - s.z0;
      const t = ex * ux + ez * uz;
      const off = Math.abs(-ex * uz + ez * ux);
      if (t < r.mouth - F || t > r.end + 0.5) return NaN;
      // The apron flares out round both corners where the street meets the road.
      const flare = t < r.mouth + F ? Math.min(F, r.mouth + F - t) : 0;
      if (off > B + flare) return NaN;
      const y = runLevel(r, t);
      if (t >= r.mouth + F) return y;
      // Blend from the road's own surface at its edge into the street.
      const ni = road.nearestIndex(x, z);
      const ry = ni >= 0 ? road.ys[ni] : y;
      const k = Math.max(0, Math.min(1, (t - r.mouth) / F));
      return ry + (y - ry) * k * k * (3 - 2 * k);
    },
  };
}

/** V1: an industrial side street's ground as it is planned (sideStreets.ts), or the banks beside it. */
function plannedFloor(s: Street, road: FabricRoad, bank: boolean): Floor {
  return { ...boxOf(streetBoxes(s).flatMap((q) => [-1, 1].flatMap((a) => [-1, 1].map((b) => toWorld(q.x, q.z, q.rot, a * q.hw, b * q.hd)))), 18), at: streetGround(s, road, bank) };
}

/** A plot the car may drive onto (car park, yard, open lot), its ramp and forecourt: as a floor. */
function lotFloor(p: Plot, road: FabricRoad, fam: Family): Floor | null {
  if (!drivable(p)) return null;
  const lay = layoutPlot(p, fam);
  const acc = accessOf(p, lay);
  const ramp = acc.find((a) => a.kind === 'ramp');
  const set = setbackAt(p, road, ramp?.lx ?? 0);
  const corners = [toWorld(p.x, p.z, p.rot, -p.w / 2, -p.d / 2), toWorld(p.x, p.z, p.rot, p.w / 2, -p.d / 2), toWorld(p.x, p.z, p.rot, -p.w / 2, p.d / 2 + set), toWorld(p.x, p.z, p.rot, p.w / 2, p.d / 2 + set)];
  // The ramp's foot and run, as townFront.ts draws it.
  let base = NaN;
  let run = 0;
  if (ramp) {
    const f = toWorld(p.x, p.z, p.rot, ramp.lx, p.d / 2 + 0.02);
    base = frontY(p, road, f.x, f.z);
    run = Math.min(Math.max(0.5, set - 0.7), Math.max(1.4, (p.y + 0.03 - base) * 5));
  }
  const top = p.y;
  return {
    ...boxOf(corners, 1),
    at(x: number, z: number): number {
      const { lx, lz } = toLocal(p, x, z);
      if (Math.abs(lx) > p.w / 2 || lz < -p.d / 2) return NaN;
      if (lz <= p.d / 2) return top - 0.02;
      if (!ramp || Math.abs(lx - ramp.lx) > ramp.w / 2 || lz > p.d / 2 + run) return NaN;
      const k = (lz - p.d / 2) / run;
      return top + (base - top) * k - 0.02;
    },
  };
}

/** The paved forecourt in front of a town plot, as a floor (heights as townFront.ts draws them). */
function frontFloor(p: Plot, road: FabricRoad): Floor | null {
  if (!hasFront(p)) return null;
  const set = Math.max(setbackAt(p, road, -p.w / 2), setbackAt(p, road, 0), setbackAt(p, road, p.w / 2));
  if (set < 0.6) return null;
  const corners = [toWorld(p.x, p.z, p.rot, -p.w / 2, p.d / 2), toWorld(p.x, p.z, p.rot, p.w / 2, p.d / 2), toWorld(p.x, p.z, p.rot, -p.w / 2, p.d / 2 + set), toWorld(p.x, p.z, p.rot, p.w / 2, p.d / 2 + set)];
  return {
    ...boxOf(corners, CELL_REACH + 1),
    at(x: number, z: number): number {
      const { lx, lz } = toLocal(p, x, z);
      // Out past its ends and in under the pad's front by a cell, so every ground triangle under it is set.
      if (Math.abs(lx) > p.w / 2 + CELL_REACH || lz < p.d / 2 - CELL_REACH) return NaN;
      const cx = Math.max(-p.w / 2, Math.min(p.w / 2, lx));
      const set = setbackAt(p, road, cx);
      if (lz > p.d / 2 + set) return NaN;
      if (lz < p.d / 2) {
        // Under the pad's front edge: no higher than the pad (it covers it).
        const f = toWorld(p.x, p.z, p.rot, cx, p.d / 2 + 0.02);
        return Math.min(frontY(p, road, f.x, f.z), p.y) - 0.04;
      }
      const q = toWorld(p.x, p.z, p.rot, cx, lz);
      return frontY(p, road, q.x, q.z) - 0.04;
    },
  };
}

/** Round 5: land that rises behind a plot comes no higher than its pad, out to a cell past its edges (it came up through the paving). */
function padFloor(p: Plot, f: Fabric, road: FabricRoad): Floor {
  const [hw, hd] = [p.w / 2 + CELL_REACH, p.d / 2 + CELL_REACH];
  const box = boxOf([-1, 1].flatMap((a) => [-1, 1].map((b) => toWorld(p.x, p.z, p.rot, a * hw, b * hd))), 0);
  const top = p.y - 0.04;
  // (A higher neighbour stands on its own land: that stays.)
  const over = f.plots.filter((q) => q !== p && q.y > p.y && Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(q.w, q.d) / 2 + Math.hypot(hw, hd));
  return {
    ...box,
    at(x: number, z: number): number {
      const { lx, lz } = toLocal(p, x, z);
      if (Math.abs(lx) > hw || Math.abs(lz) > hd || !(road.heightAt(x, z) > top)) return NaN;
      if (Math.abs(lx) > p.w / 2 || Math.abs(lz) > p.d / 2)
        for (const q of over) {
          const l = toLocal(q, x, z);
          if (Math.abs(l.lx) <= q.w / 2 && Math.abs(l.lz) <= q.d / 2) return NaN;
        }
      return top;
    },
  };
}

/** Every set surface of a fabric (streets first: they win where they meet a forecourt). */
export function townFloors(f: Fabric, road: FabricRoad, fam: Family): Floor[] {
  const out: Floor[] = [];
  for (const s of f.streets) {
    const fl = streetFloor(s, road);
    if (fl) out.push(fl);
  }
  for (const p of f.plots) {
    const fl = lotFloor(p, road, fam);
    if (fl) out.push(fl);
  }
  for (const p of f.plots) {
    if (drivable(p)) continue;
    const fl = frontFloor(p, road);
    if (fl) out.push(fl);
  }
  out.push(...kerbFloors(f, road));
  for (const s of f.streets) if (s.mouth) out.push(plannedFloor(s, road, true));
  if (fam === 'industrial') for (const p of f.plots) if (p.kind !== 'field') out.push(padFloor(p, f, road));
  return out;
}

/** The set surface at (x, z), or NaN. `clear`: the road and its verge, never touched. */
export function floorAt(floors: Floor[], x: number, z: number): number {
  for (const fl of floors) {
    if (x < fl.x0 || x > fl.x1 || z < fl.z0 || z > fl.z1) continue;
    const y = fl.at(x, z);
    if (!Number.isNaN(y)) return y;
  }
  return NaN;
}

/** Keeps the road's own ribbon and its first half metre of verge as they are. */
export const FLOOR_KEEP = 0.6;

/**
 * The grid points (global indices: x = i * cell, z = j * cell) the floors set,
 * with their heights, skipping points `keep` holds (the road and its verge).
 * Every height is read from the ground as it was before any of them is set
 * (the forecourts lean on it); where floors overlap, the first wins (streets).
 */
export function floorSets(floors: Floor[], cell: number, keep: (x: number, z: number) => boolean): Map<number, number> {
  const out = new Map<number, number>();
  for (const fl of floors) {
    const i0 = Math.floor(fl.x0 / cell);
    const i1 = Math.ceil(fl.x1 / cell);
    const j0 = Math.floor(fl.z0 / cell);
    const j1 = Math.ceil(fl.z1 / cell);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const key = gridKey(i, j);
        if (out.has(key)) continue;
        const x = i * cell;
        const z = j * cell;
        if (keep(x, z)) continue;
        const y = fl.at(x, z);
        if (!Number.isNaN(y)) out.set(key, y);
      }
  }
  return out;
}

/** Key of global grid point (i, j). */
export function gridKey(i: number, j: number): number {
  return (i + (1 << 20)) * 2097152 + (j + (1 << 20));
}


/** On the hill a rock shed leans against (its wall side, within its reach): the town leaves that ground alone. */
export function byShed(y: YardPlan | null | undefined, road: FabricRoad, x: number, z: number): boolean {
  if (!y || (!y.sheds.length && !y.halls.length)) return false;
  const i = road.nearestIndex(x, z);
  if (i < 0) return false;
  // (A hall's floor: a grid point set just outside its wall still tilts the ground inside.)
  for (const h of y.halls) if (i >= h.a - 4 && i <= h.b + 4 && road.distanceToRoad(x, z) < road.halfAt(i) + HALL_WALL + 4) return true;
  for (const h of y.sheds) {
    if (i < h.a - 4 || i > h.b + 4) continue;
    const wall = -(h.side ?? 1);
    const lat = (x - road.xs[i]) * -road.dzs[i] + (z - road.zs[i]) * road.dxs[i];
    if (Math.sign(lat) === wall && Math.abs(lat) < SHED_REACH + 4) return true;
  }
  return false;
}

// ------------------------------------------------------------------ room kept clear (town-layout-4)

/**
 * The town's ground near the road that nothing else may stand on: each front plot's flight or ramp
 * down to the kerb, its gate, the flights between plots (and the torii at their feet), and the
 * stairs of the footbridges `fb` (road samples). The fabric index keeps them, so guard rails,
 * bales, chevrons and scenery keep off; the poles are moved off them (`clearPoles`).
 */
export function townKeeps(f: Fabric, road: FabricRoad, fam: Family, fb: { i: number }[] = []): GateBox[] {
  const out: GateBox[] = [];
  for (const p of f.plots) {
    if (p.kind === 'field') continue;
    const lay = layoutPlot(p, fam);
    if (hasFront(p))
      for (const a of accessOf(p, lay)) {
        const set = Math.max(0.5, Math.min(setbackAt(p, road, a.lx - a.w / 2), setbackAt(p, road, a.lx), setbackAt(p, road, a.lx + a.w / 2)) - 0.4);
        const c = toWorld(p.x, p.z, p.rot, a.lx, p.d / 2 + set / 2);
        out.push({ x: c.x, z: c.z, rot: p.rot, hw: a.w / 2 + 0.4, hd: set / 2 + 0.1 });
      }
    if (lay.gate !== null && lay.fence !== 'none' && lay.fence !== 'hedge') {
      const c = toWorld(p.x, p.z, p.rot, lay.gate, p.d / 2 - 0.3);
      out.push({ x: c.x, z: c.z, rot: p.rot, hw: 2.9, hd: 0.9 });
    }
  }
  // The footbridges' stairs first: a flight between plots that would cross them is not built.
  const feet = footbridgeFeet(fb, road);
  out.push(...feet);
  for (let k = f.links.length - 1; k >= 0; k--) {
    const l = f.links[k];
    if (l.kind !== 'steps') continue;
    const b = flightBox(l.a, l.b, 1.1);
    const kept = { ...b, hd: b.hd + 1.2 };
    if (feet.some((q) => boxesMeet(q, kept))) f.links.splice(k, 1);
    else out.push(kept);
  }
  return out;
}

/** The ground a footbridge's two flights of stairs stand on (`fb`: road samples). */
export function footbridgeFeet(fb: { i: number }[], road: FabricRoad): GateBox[] {
  const feet: GateBox[] = [];
  for (const q of fb)
    for (const s of [-1, 1]) {
      const at = (i: number) => {
        const j = Math.max(0, Math.min(road.xs.length - 1, Math.round(i)));
        const off = road.halfAt(j) + FOOT_OFF;
        return { x: road.xs[j] - road.dzs[j] * s * off, z: road.zs[j] + road.dxs[j] * s * off };
      };
      feet.push(flightBox(at(q.i - s * 1.5), at(q.i + s * (FOOT_RUN + 1.5)), FOOT_W / 2 + 0.4));
    }
  return feet;
}

/** Moves a pole standing on kept ground along the road to the nearest clear spot (up to 14 m), and the
 *  wires' ends with it. A pole with nowhere to go stays (town-audit counts it). */
export function clearPoles(f: Fabric, road: FabricRoad, keeps: GateBox[]): void {
  // (V2: nor in the mouth of a Japanese side street, which is fitted after the poles are set.)
  const fitted = f.streets.filter((s) => s.homes);
  const hit = (x: number, z: number) => fitted.some((s) => Math.hypot(s.x0 - x, s.z0 - z) < 60 && onStreet(s, road, x, z, 0.35)) || keeps.some((k) => (k.x - x) ** 2 + (k.z - z) ** 2 < (k.hw + k.hd + 1) ** 2 && boxesMeet(k, { x, z, rot: 0, hw: 0.35, hd: 0.35 }));
  const move = (k: number, x: number, z: number) => {
    const pole = f.poles[k];
    const y = road.heightAt(x, z);
    const dy = y - pole.y;
    pole.x = x;
    pole.z = z;
    pole.y = y;
    for (const l of f.links)
      for (const e of [l.a, l.b])
        if (e.pole === k) {
          e.x = x;
          e.z = z;
          e.y += dy;
        }
  };
  f.poles.forEach((pole, k) => {
    // (On the ground as carved, not as it was when the pole was set out.)
    move(k, pole.x, pole.z);
    if (!hit(pole.x, pole.z)) return;
    const tx = road.dxs[pole.i];
    const tz = road.dzs[pole.i];
    for (let d = 0.5; d <= (fitted.length ? 30 : 14); d += 0.5)
      for (const sgn of [1, -1]) {
        const x = pole.x + tx * d * sgn;
        const z = pole.z + tz * d * sgn;
        const ni = road.nearestIndex(x, z);
        if (ni < 0 || road.distanceToRoad(x, z) < road.halfAt(ni) + 0.6 || hit(x, z)) continue;
        move(k, x, z);
        return;
      }
  });
}
