// S7: where the paving of a town's fronts did not meet. Every forecourt is laid square to its own plot, so round
// a bend two neighbours part like a fan, and the lane between their houses stops at the house line: a wedge of bare
// ground lay between the road, the forecourts and the lane, its tip deep in the paving. And a forecourt that does not
// stand square to the road stopped short of its edge. Here the space between two neighbours is paved from the road's
// edge to the line between their front corners, a little under what it runs on beneath, and a forecourt is carried
// on to the edge. Planned with the fabric (kerbRuns.ts `planFronts`, `planKerbs`), drawn by townFront.ts, the ground
// kept under it by stonePaving.ts. Pure geometry, no random draws, nothing that moves the car.

import type { Fabric, FabricRoad, Plot, Street } from './fabric';
import { besideRoad, onStreet } from './sideStreets';
import { frontY, hasFront, setbackAt, toLocal, toWorld } from './townKit';

type V3 = [number, number, number];

/** Two neighbours along the road (`b` the further one). */
export interface Joint {
  a: Plot;
  b: Plot;
  /** The side streets and other plots that may lie in between. */
  streets: Street[];
  others: Plot[];
}

/** Widest gap between two fronts that is paved (m): a little more than the widest lane. */
const WIDEST = 16;
/** The most a forecourt is carried on to the road's edge (m). */
const MOST = 3.5;

const joints = new WeakMap<Plot, Joint[]>();
/** The joints a plot has a part in. */
export const jointsOf = (p: Plot): readonly Joint[] => joints.get(p) ?? [];

type Creeks = { creekFront?(x: number, z: number): number };

/** How far (x, z), before a plot at sample i, is from the road's edge (or from the back of a creek's far walk before it). */
function toEdge(road: FabricRoad, i: number, side: number, x: number, z: number, creek: number): number {
  return besideRoad(road, i, side, x, z, 30).a - creek;
}

/** How far on from (x, z), heading (nx, nz), the road's edge is met; NaN: not within `most`. */
function onward(road: FabricRoad, i: number, side: number, x: number, z: number, nx: number, nz: number, creek: number, most: number): number {
  let d = 0;
  for (let k = 0; k < 8; k++) {
    const a = toEdge(road, i, side, x + nx * d, z + nz * d, creek);
    if (a < 0.02) return d;
    d += a;
    if (d > most) return NaN;
  }
  return d;
}

/** Where a forecourt's paving is carried on to at local x, from `set` out: a point on the road's edge, or null where it is there. */
export function edgeBefore(p: Plot, road: FabricRoad, lx: number, set: number): V3 | null {
  const f = toWorld(p.x, p.z, p.rot, lx, p.d / 2);
  const q = toWorld(p.x, p.z, p.rot, lx, p.d / 2 + set);
  const creek = (road as Creeks).creekFront?.(f.x, f.z) ?? 0;
  const [nx, nz] = [Math.sin(p.rot), Math.cos(p.rot)];
  const d = onward(road, p.i, p.side, q.x, q.z, nx, nz, creek, MOST);
  if (!(d > 0.02)) return null;
  const [x, z] = [q.x + nx * d, q.z + nz * d];
  return [x, road.heightAt(x, z) + 0.05, z];
}

/** Plans the joints of a fabric. `stop(i, side)`: nothing is paved here (a hall, a crossing, a works, a bridge...). */
export function planJoints(f: Fabric, road: FabricRoad, stop: (i: number, side: number) => boolean): Joint[] {
  const out: Joint[] = [];
  for (const side of [-1, 1]) {
    const row = f.plots.filter((p) => p.side === side && hasFront(p) && !p.lane).sort((p, q) => p.i - q.i);
    for (let k = 1; k < row.length; k++) {
      const [a, b] = [row[k - 1], row[k]];
      const { lx, lz } = toLocal(a, b.x, b.z);
      const gap = Math.abs(lx) - a.w / 2 - b.w / 2;
      if (gap > WIDEST || Math.abs(lz) > 9 || Math.cos(a.rot - b.rot) < 0.3 || b.i - a.i > (a.w + b.w) / 2 + 2 * WIDEST) continue;
      let clear = true;
      for (let i = Math.floor(a.i + a.w / 2); i <= b.i - b.w / 2; i++) if (stop(i, side)) clear = false;
      if (!clear) continue;
      const mid = (a.i + b.i) / 2;
      const j: Joint = {
        a,
        b,
        streets: f.streets.filter((s) => s.mouth && !s.run?.drop && Math.abs(s.i - mid) < 60),
        others: f.plots.filter((p) => p !== a && p !== b && (Math.hypot(p.x - a.x, p.z - a.z) < 45 || Math.hypot(p.x - b.x, p.z - b.z) < 45)),
      };
      out.push(j);
      for (const p of [a, b]) (joints.get(p) ?? joints.set(p, []).get(p)!).push(j);
    }
  }
  return out;
}

/** Which end of `p` looks at `q`: the sign of local x. */
const toward = (p: Plot, q: Plot) => Math.sign(toLocal(p, q.x, q.z).lx) || 1;

/** Does a plot's own forecourt pave (x, z)? */
function own(p: Plot, road: FabricRoad, way: number, x: number, z: number): boolean {
  const { lx, lz } = toLocal(p, x, z);
  const r = p.reach?.[way > 0 ? 1 : 0] ?? 0;
  return lx * way < p.w / 2 + r && lz > p.d / 2 - 0.05 && lz < p.d / 2 + setbackAt(p, road, lx) + 0.05;
}

/** Columns of points across a joint, as townFront.ts `forecourtColumns` has them (`set` 0: not paved there); none where nothing is bare. */
export function jointColumns(j: Joint, road: FabricRoad & Creeks): { set: number; pts: V3[] }[] {
  const { a, b } = j;
  const [wa, wb] = [toward(a, b), toward(b, a)];
  const A = toWorld(a.x, a.z, a.rot, (wa * a.w) / 2, a.d / 2);
  const B = toWorld(b.x, b.z, b.rot, (wb * b.w) / 2, b.d / 2);
  const wide = Math.hypot(B.x - A.x, B.z - A.z);
  if (wide < 0.05 || wide > WIDEST + 4) return [];
  // (Crossed over, as inside a bend: their forecourts lie over each other already.)
  const along = (B.x - A.x) * Math.cos(a.rot) - (B.z - A.z) * Math.sin(a.rot);
  if (along * wa <= 0) return [];
  const mid = Math.round((a.i + b.i) / 2);
  const inside = (x: number, z: number) => j.others.some((p) => { const q = toLocal(p, x, z); return Math.abs(q.lx) < p.w / 2 + 0.1 && Math.abs(q.lz) < p.d / 2 + 0.1; });
  const cols: { set: number; pts: V3[] }[] = [];
  let bare = 0;
  const n = Math.max(2, Math.ceil(wide / 1.2));
  for (let c = 0; c <= n; c++) {
    const u = c / n;
    const x = A.x + (B.x - A.x) * u;
    const z = A.z + (B.z - A.z) * u;
    let nx = Math.sin(a.rot) * (1 - u) + Math.sin(b.rot) * u;
    let nz = Math.cos(a.rot) * (1 - u) + Math.cos(b.rot) * u;
    const l = Math.hypot(nx, nz) || 1;
    [nx, nz] = [nx / l, nz / l];
    const creek = road.creekFront?.(x, z) ?? 0;
    let set = onward(road, mid, a.side, x, z, nx, nz, creek, 14);
    if (!(set >= 0.25)) {
      cols.push({ set: 0, pts: [[x, 0, z], [x, 0, z]] });
      continue;
    }
    const at = (d: number) => ({ x: x + nx * d, z: z + nz * d });
    let shut = false;
    for (let d = 0.3; d < set; d += 1) {
      const q = at(d);
      if (inside(q.x, q.z)) shut = true;
    }
    // (Where a side street's mouth runs along before it: only to under its pavement.)
    if (j.streets.length)
      for (let d = 0; d < set; d += 0.3) {
        const q = at(d);
        if (j.streets.some((s) => onStreet(s, road, q.x, q.z, -0.3))) {
          set = d;
          break;
        }
      }
    if (set < 0.25) shut = true;
    // The road's edge first (0.3 m of kerb), then in pieces of 1.5 m.
    const rows = Math.max(1, Math.ceil(set / 1.5));
    const vs = set > 0.6 ? [0, Math.min(0.45, 0.3 / set), ...Array.from({ length: rows }, (_, k) => (k + 1) / rows).filter((v) => v > 0.3 / set + 0.02)] : [0, 1];
    const e = at(set);
    const w = Math.max(0, Math.min(1, (u - 0.3) / 0.4));
    const kerb = frontY(a, road, e.x, e.z) * (1 - w) + frontY(b, road, e.x, e.z) * w - 0.03;
    const back = road.heightAt(x, z);
    const pts = vs.map((v): V3 => {
      const q = at(set * (1 - v));
      if (!own(a, road, wa, q.x, q.z) && !own(b, road, wb, q.x, q.z)) bare++;
      return [q.x, Math.max(road.heightAt(q.x, q.z) + 0.015, kerb + (back - kerb) * v), q.z];
    });
    cols.push({ set: shut ? 0 : set, pts });
  }
  return bare ? cols : [];
}

/** The flat outline of a joint, piece by piece (its columns' far ends), kept once it has been drawn from the finished ground. */
const outlines = new WeakMap<Joint, { x0: number; z0: number; x1: number; z1: number; quads: number[][] }>();
function outline(j: Joint, road: FabricRoad & Creeks) {
  let o = outlines.get(j);
  if (o) return o;
  o = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity, quads: [] };
  const cols = jointColumns(j, road);
  for (let c = 0; c + 1 < cols.length; c++) {
    const [A, B] = [cols[c], cols[c + 1]];
    if (A.set < 0.25 || B.set < 0.25) continue;
    const q = [A.pts[0], B.pts[0], B.pts[B.pts.length - 1], A.pts[A.pts.length - 1]].flatMap((p) => [p[0], p[2]]);
    for (let k = 0; k < 8; k += 2) (o.x0 = Math.min(o.x0, q[k])), (o.x1 = Math.max(o.x1, q[k])), (o.z0 = Math.min(o.z0, q[k + 1])), (o.z1 = Math.max(o.z1, q[k + 1]));
    o.quads.push(q);
  }
  outlines.set(j, o);
  return o;
}

/** Is (x, z) on the paving of one of a plot's joints (or within `past` of it)? */
export function onJoint(p: Plot, road: FabricRoad & Creeks, x: number, z: number, past = 0): boolean {
  for (const j of jointsOf(p)) {
    const o = outline(j, road);
    if (x < o.x0 - past || x > o.x1 + past || z < o.z0 - past || z > o.z1 + past) continue;
    for (const q of o.quads) {
      // On the inner side of all four edges, whichever way round it runs.
      let [lo, hi] = [Infinity, -Infinity];
      for (let k = 0; k < 8; k += 2) {
        const [ax, az, bx, bz] = [q[k], q[k + 1], q[(k + 2) % 8], q[(k + 3) % 8]];
        const l = Math.hypot(bx - ax, bz - az);
        if (l < 0.02) continue;
        const d = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / l;
        lo = Math.min(lo, d);
        hi = Math.max(hi, d);
      }
      if (lo > -past - 0.02 || hi < past + 0.02) return true;
    }
  }
  return false;
}
