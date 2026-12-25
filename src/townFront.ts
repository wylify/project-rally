// Town-layout-2 (playtest #5, #7, #13): the fronts of the town plots. Every
// front-row plot in town gets a paved forecourt from the road's kerb to its
// front, running on across the gaps to its neighbours, so the houses, lots and
// alleys open onto the street instead of standing behind a strip of grass.
// A pad that stands higher than its street gets steps the width of its front
// (or up to its gate), a car park or yard a drive-in ramp. Drawn into the
// stretch's merged builders: no draw calls of its own; nothing here is solid.
//
// The heights come from townKit.ts (`frontY`, `accessOf`), which the parked
// things share, so they stand on the same surface.

import { SURF } from './atlas';
import type { FabricRoad, Plot } from './fabric';
import { edgeBefore, jointColumns, jointsOf } from './townJoints';
import type { GB } from './structures';
import type { PlotLayout } from './townKit';
import { accessOf, boxesMeet, flightBox, frontY, hasFront, setbackAt, toLocal, toWorld, townLog } from './townKit';
import { footbridgeFeet } from './townGround';
import { inShell, type YardPlan } from './yards';
import type { Kit } from './townKitMesh';

type V3 = [number, number, number];

const mul = (hex: number, k: number): number => {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * k));
  const b = Math.min(255, Math.round((hex & 255) * k));
  return (r << 16) | (g << 8) | b;
};

/** How far a plot's forecourt runs on past its ends (half the gap to a neighbour in line with it). */
export function reach(p: Plot, fronts: Plot[]): [number, number] {
  let left = 0;
  let right = 0;
  for (const q of fronts) {
    if (q === p || q.side !== p.side) continue;
    const { lx, lz } = toLocal(p, q.x, q.z);
    // Its front about in line with this one's.
    if (Math.abs(lz + q.d / 2 - p.d / 2) > 4) continue;
    const gap = Math.abs(lx) - p.w / 2 - q.w / 2;
    if (gap < -0.5 || gap > 16) continue;
    const half = Math.max(0, gap / 2) + 0.05;
    if (lx > 0) right = right ? Math.min(right, half) : half;
    else left = left ? Math.min(left, half) : half;
  }
  return [left, right];
}

/** The forecourts, steps and ramps of one stretch's plots. */
export function* frontage(k: Kit, plots: Plot[], lays: Map<number, PlotLayout>): Generator<void, void, void> {
  const fronts = plots.filter(hasFront);
  for (const p of fronts) {
    const [l, r] = p.reach ?? reach(p, fronts);
    forecourt(k, p, -p.w / 2 - l, p.w / 2 + r);
    const lay = lays.get(p.id);
    if (lay) for (const a of accessOf(p, lay)) access(k, p, a.lx, a.w, a.kind);
    yield;
    for (const j of jointsOf(p)) if (j.a === p) {
      joint(k, jointColumns(j, k.road));
      yield;
    }
  }
}

/** Columns of points across a forecourt, each from the kerb to the plot's front, and `set`, the depth there.
 *  `edge`: S7: where it is carried on to the road's edge, if it stops short of it. */
type Columns = { set: number; pts: V3[]; edge?: V3 | null }[];

export function forecourtColumns(p: Plot, road: FabricRoad, x0: number, x1: number): Columns {
  const n = Math.max(1, Math.ceil((x1 - x0) / 2));
  const cols: Columns = [];
  for (let c = 0; c <= n; c++) {
    const lx = x0 + ((x1 - x0) * c) / n;
    // (An endless road forgets what lies far behind: no road, no forecourt.)
    const back = setbackAt(p, road, lx);
    const set = back < 60 ? back : 0;
    const nu = Math.max(1, Math.ceil(set / 2));
    const pts: V3[] = [];
    // The kerb band first (0.3 m), then the rest in ~2 m cells.
    const us = set > 0.6 ? [0, Math.min(0.45, 0.3 / set), ...Array.from({ length: nu }, (_, j) => (j + 1) / nu).filter((u) => u > 0.3 / set + 0.02)] : [0, 1];
    for (const u of us) {
      const q = toWorld(p.x, p.z, p.rot, lx, p.d / 2 + set * (1 - u));
      pts.push([q.x, frontY(p, road, q.x, q.z), q.z]);
    }
    cols.push({ set, pts, edge: set > 0.25 ? edgeBefore(p, road, lx, set) : null });
  }
  return cols;
}

/** The pieces a forecourt is paved with (stonePaving.ts keeps the ground under the same ones). */
export function forecourtPieces(cols: Columns, each: (a: V3, b: V3, c: V3, d: V3, kerb: boolean, col: number) => void): void {
  for (let c = 0; c + 1 < cols.length; c++) {
    const A = cols[c];
    const B = cols[c + 1];
    if (A.set < 0.25 || B.set < 0.25) continue;
    // (A strip on to the road's edge, a finger's breadth of it left out.)
    let strip = false;
    if (A.edge || B.edge) {
      const [a, b] = [A.edge ?? A.pts[0], B.edge ?? B.pts[0]];
      if (Math.max(Math.hypot(a[0] - A.pts[0][0], a[2] - A.pts[0][2]), Math.hypot(b[0] - B.pts[0][0], b[2] - B.pts[0][2])) > 0.08) {
        strip = true;
        // (The kerb goes with it, out to the road.)
        const in_ = (e: V3, p: V3): V3 => {
          const t = Math.min(0.5, 0.3 / Math.max(0.01, Math.hypot(e[0] - p[0], e[2] - p[2])));
          return [e[0] + (p[0] - e[0]) * t, e[1] + (p[1] - e[1]) * t, e[2] + (p[2] - e[2]) * t];
        };
        const [m, n] = [in_(a, A.pts[0]), in_(b, B.pts[0])];
        each(a, b, n, m, true, c);
        each(m, n, B.pts[0], A.pts[0], false, c);
      }
    }
    const m = Math.min(A.pts.length, B.pts.length);
    // (Columns of the same plot have the same number of rows unless the setback changes a lot; pair them by row.)
    for (let j = 0; j < m - 1; j++) {
      const a0 = A.pts[Math.round((j * (A.pts.length - 1)) / (m - 1))];
      const a1 = A.pts[Math.round(((j + 1) * (A.pts.length - 1)) / (m - 1))];
      const b0 = B.pts[Math.round((j * (B.pts.length - 1)) / (m - 1))];
      const b1 = B.pts[Math.round(((j + 1) * (B.pts.length - 1)) / (m - 1))];
      each(a0, b0, b1, a1, j === 0 && !strip, c);
    }
  }
}

/** Industry's forecourts, raised where the ground between the corners of a piece is higher. */
export function raiseFront(cols: Columns, ground: (x: number, z: number) => number): void {
  forecourtPieces(cols, (a, b, c, d) => {
    let up = 0;
    for (const [q, r, s] of [[a, b, c], [a, c, d]])
      for (const [u, v] of [[0.5, 0.5], [0.5, 0], [0, 0.5], [0.33, 0.33], [0.2, 0.6], [0.6, 0.2], [0.2, 0.2]]) {
        const at = (e: number) => q[e] * (1 - u - v) + r[e] * u + s[e] * v;
        up = Math.max(up, ground(at(0), at(2)) + 0.04 - at(1));
      }
    if (up > 0) for (const p of [a, b, c, d]) p[1] += Math.min(up, 0.3);
  });
}

/** S7: the paving between two neighbours, down to the road before it and up to the lane behind it. */
function joint(k: Kit, cols: Columns): void {
  if (!cols.length) return;
  const { gb, road } = k;
  const jp = k.fam === 'japan';
  const paving = jp ? 0x9a968c : 0x8e8c88;
  const kerb = mul(paving, 1.16);
  gb.at(0, 0, 0, 0);
  gb.surf = SURF.CONCRETE;
  if (!jp) raiseFront(cols, (x, z) => road.heightAt(x, z) - 0.02);
  forecourtPieces(cols, (a, b, c, d, first) => gb.quadW(a, b, c, d, first ? kerb : paving));
  const down = (p: V3, d: number): V3 => [p[0], road.heightAt(p[0], p[2]) + d, p[2]];
  for (let c = 0; c + 1 < cols.length; c++) {
    if (cols[c].set < 0.25 || cols[c + 1].set < 0.25) continue;
    const [a, b] = [cols[c].pts[0], cols[c + 1].pts[0]];
    gb.quadW(down(a, -0.05), down(b, -0.05), b, a, mul(kerb, 0.9), 0.85);
    const [e, f] = [cols[c].pts.at(-1)!, cols[c + 1].pts.at(-1)!];
    if (jp) gb.quadW(e, f, down(f, 0.1), down(e, 0.1), mul(paving, 0.85), 0.85);
  }
}

function forecourt(k: Kit, p: Plot, x0: number, x1: number): void {
  const { gb, road } = k;
  const jp = k.fam === 'japan';
  const paving = jp ? 0x9a968c : 0x8e8c88;
  const kerb = mul(paving, 1.16);
  const G = (x: number, z: number) => road.heightAt(x, z);
  const cols = forecourtColumns(p, road, x0, x1);
  const n = cols.length - 1;
  // (V1: raised where the ground between its corners would come up through it.)
  if (!jp) raiseFront(cols, G);
  gb.at(0, 0, 0, 0);
  gb.surf = SURF.CONCRETE;
  forecourtPieces(cols, (a, b, c, d, first) => gb.quadW(a, b, c, d, first ? kerb : paving));
  for (let c = 0; c < n; c++) {
    const A = cols[c];
    const B = cols[c + 1];
    if (A.set < 0.25 || B.set < 0.25) continue;
    // The kerb's face down to the road.
    const a = A.pts[0];
    const b = B.pts[0];
    gb.quadW([a[0], G(a[0], a[2]) - 0.05, a[2]], [b[0], G(b[0], b[2]) - 0.05, b[2]], b, a, mul(kerb, 0.9), 0.85);
  }
  // Its ends: a face down to the ground where it stands over it.
  for (const c of [0, n]) {
    const col = cols[c];
    if (col.set < 0.25) continue;
    for (let j = 0; j < col.pts.length - 1; j++) {
      const a = col.pts[j];
      const b = col.pts[j + 1];
      const ga = G(a[0], a[2]) - 0.25;
      const gbb = G(b[0], b[2]) - 0.25;
      if (a[1] - ga < 0.32 && b[1] - gbb < 0.32) continue;
      gb.quadW(a, b, [b[0], gbb, b[2]], [a[0], ga, a[2]], mul(paving, 0.8), 0.8);
    }
  }
  // Where the pad stands lower than the forecourt's inner edge: a face down to it.
  for (let c = 0; c < n; c++) {
    const a = cols[c].pts[cols[c].pts.length - 1];
    const b = cols[c + 1].pts[cols[c + 1].pts.length - 1];
    if (cols[c].set < 0.25 || a[1] < p.y + 0.12) continue;
    gb.quadW(a, b, [b[0], p.y, b[2]], [a[0], p.y, a[2]], mul(paving, 0.8), 0.8);
  }
}

/** Steps or a ramp from the forecourt up onto the pad, across local x [lx - w/2, lx + w/2]. */
function access(k: Kit, p: Plot, lx: number, w: number, kind: 'steps' | 'ramp'): void {
  const { gb, road } = k;
  const jp = k.fam === 'japan';
  const set = Math.min(setbackAt(p, road, lx - w / 2 + 0.3), setbackAt(p, road, lx), setbackAt(p, road, lx + w / 2 - 0.3));
  const f = toWorld(p.x, p.z, p.rot, lx, p.d / 2 + 0.02);
  const base = frontY(p, road, f.x, f.z);
  const top = p.y + 0.03;
  const rise = top - base;
  if (rise < 0.12) return;
  // Room in front: leave a strip of pavement along the kerb.
  const room = Math.max(0.5, set - 0.7);
  gb.at(p.x, 0, p.z, p.rot);
  if (kind === 'ramp') {
    const run = Math.min(room, Math.max(1.4, rise * 5));
    stone(gb, jp, false);
    const hex = jp ? 0x6a6a6e : 0x5a5c60;
    const z0 = p.d / 2 + run;
    const z1 = p.d / 2;
    const xa = lx - w / 2;
    const xb = lx + w / 2;
    gb.quad([xa, base, z0], [xb, base, z0], [xb, top, z1], [xa, top, z1], hex);
    // Its sides down to the forecourt.
    for (const x of [xa, xb]) gb.quad([x, base - 0.05, z0], [x, top, z1], [x, base - 0.05, z1], [x, base - 0.05, z0], mul(hex, 0.8), 0.85);
    return;
  }
  // (Town-layout-2: the foot lands on the forecourt where the flight reaches it, which falls toward
  // the kerb: the bottom step starts there, and every step goes down to it.)
  let n = Math.max(2, Math.ceil(rise / 0.19));
  let tread = Math.max(0.14, Math.min(0.32, room / n));
  let foot = base;
  for (let it = 0; it < 2; it++) {
    const q = toWorld(p.x, p.z, p.rot, lx, p.d / 2 + n * tread);
    foot = Math.min(base, frontY(p, road, q.x, q.z));
    n = Math.max(2, Math.ceil((top - foot) / 0.19));
    tread = Math.max(0.14, Math.min(0.32, room / n));
  }
  {
    const q = toWorld(p.x, p.z, p.rot, lx, p.d / 2 + n * tread);
    foot = Math.min(base, frontY(p, road, q.x, q.z));
  }
  // (Town-layout-4: a flight that needs more than its forecourt would run out onto the kerb: none.)
  if (n * tread > set - 0.15) return;
  // (Town-layout-4: none where a footbridge's stairs come down in front of it, nor into the shell
  // of a hall or rock shed over the road.)
  const yards = (road as { yards?: YardPlan | null }).yards;
  if (yards) {
    const nr = road as unknown as { nearestIndex(x: number, z: number): number; distanceToRoad(x: number, z: number): number; halfAt(i: number): number };
    for (const u of [-0.5, 0, 0.5]) {
      const q = toWorld(p.x, p.z, p.rot, lx + u * w, p.d / 2 + n * tread);
      const ni = nr.nearestIndex(q.x, q.z);
      if (ni >= 0 && inShell({ ...yards, footbridges: [] }, ni, nr.distanceToRoad(q.x, q.z), nr.halfAt(ni))) return;
    }
  }
  const fbs = yards?.footbridges;
  if (fbs?.length) {
    const box = flightBox(toWorld(p.x, p.z, p.rot, lx, p.d / 2 + n * tread), toWorld(p.x, p.z, p.rot, lx, p.d / 2), w / 2 + 0.3);
    if (footbridgeFeet(fbs.filter((q) => Math.abs(q.i - p.i) < 40), road).some((q) => boxesMeet(q, box))) return;
  }
  const fall = top - foot;
  const hex = jp ? 0x8e8a80 : 0x9a9892;
  // (Town-layout-4: the flight goes down to the lowest ground under it, so no side of it stands in
  // the air where the forecourt falls away sideways.)
  const cheek = w < 5 ? 0.24 : 0;
  const out = n * tread;
  let low = foot;
  for (const u of [-1, -0.5, 0, 0.5, 1])
    for (const v of [0, 0.5, 1]) {
      const q = toWorld(p.x, p.z, p.rot, lx + u * (w / 2 + cheek), p.d / 2 + v * out);
      low = Math.min(low, road.heightAt(q.x, q.z));
    }
  const y0 = low - 0.2;
  gb.at(p.x, 0, p.z, p.rot);
  stone(gb, jp, true);
  for (let j = 1; j <= n; j++) {
    const y1 = foot + (fall * j) / n;
    const o = (n - j + 1) * tread;
    gb.box(lx, (y0 + y1) / 2, p.d / 2 + o / 2 - 0.02, w, y1 - y0, o, mul(hex, j % 2 ? 1 : 0.94), mul(hex, 1.08));
  }
  // Low cheek walls either side of a narrow flight.
  if (cheek) for (const s of [-1, 1]) gb.box(lx + s * (w / 2 + 0.12), (y0 + top + 0.25) / 2, p.d / 2 + out / 2, 0.24, top + 0.25 - y0, out, mul(hex, 0.9));
  if (townLog.on) {
    const W = w / 2 + cheek;
    const c = Math.cos(p.rot);
    const s = -Math.sin(p.rot);
    const fq = toWorld(p.x, p.z, p.rot, lx, p.d / 2 + out);
    const tq = toWorld(p.x, p.z, p.rot, lx, p.d / 2 - 0.1);
    const sides: { x: number; z: number; y: number }[] = [];
    for (const u of [-1, 1]) for (const v of [0, 0.25, 0.5, 0.75, 1]) sides.push({ ...toWorld(p.x, p.z, p.rot, lx + u * W, p.d / 2 + v * out), y: y0 });
    townLog.flights.push({ kind: 'front', foot: { ...fq, ax: c * W, az: s * W, y: foot, bottom: y0 }, top: { ...tq, ax: c * W, az: s * W, y: top, bottom: y0 }, sides, topPlot: p.id });
    townLog.things.push({ kind: 'flight', box: flightBox(fq, toWorld(p.x, p.z, p.rot, lx, p.d / 2), W), plots: [p.id] });
  }
}

function stone(gb: GB, jp: boolean, steps: boolean): void {
  gb.surf = jp && steps ? SURF.STONE : SURF.CONCRETE;
}
