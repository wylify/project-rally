// The harbour of Docklands (WP3): a quay along the shore with a wall, a deck,
// bollards, fenders and crane rails; ships moored at it with ropes and a
// gangway; gantry cranes (container berths) and jib cranes (fish quay). Built
// in cells of 120 m of coast, in world space, wherever the road comes within
// sight of the water in a built-up part. Each cell is owned by one stretch so
// nothing is drawn twice.

import { SURF } from './atlas';
import { rope, beam } from './highlandMesh';
import { GB } from './structures';
import type { P3 } from './highlandMesh';
import { stream } from './noise';
import type { StretchCtx, SetRoad } from './setpieces';
import { mul, bar, frustum, lowGraphics } from './industryParts';
import type { Fx, Solid } from './industryParts';
import { hullShape } from './industryTown';
import type { Kit } from './townKitMesh';

const HARBOUR_SALT = 0x4f93d1a7;
export const CELL = 120;

/** What the harbour needs of the coast. */
export interface CoastLike {
  side: 1 | -1;
  shoreX(z: number): number;
}

const SHIP_COL = [0x8a2a22, 0x2a4a6a, 0x3a5a3a, 0x4a4a4e, 0x6a4a2a];
const BOX_COL = [0x8a3a2a, 0x2a5a8a, 0xc0a030, 0x3a6a4a, 0x7a7a7a, 0xa04a1a, 0xd8d4c8];

/** Cell numbers claimed by a stretch, so a cell the road passes twice is dressed once. */
export type CellOwners = Map<number, number>;

export function harbour(k: Kit, fx: Fx, ctx: StretchCtx, road: SetRoad, owners: CellOwners, districtOf: (i: number) => string | null, density: (i: number) => number, solid?: Solid): void {
  const coast = road.coast as unknown as CoastLike | null | undefined;
  if (!coast) return;
  const water = road.waterLevel ?? 0;
  const seen = new Set<number>();
  for (let i = ctx.a; i < ctx.e; i += 24) {
    const z = road.zs[i];
    const gap = (coast.shoreX(z) - road.xs[i]) * coast.side;
    if (gap < 16 || gap > 260 || density(i) < 0.2) continue;
    const cell = Math.floor(z / CELL);
    // (A harbor works has a quay of its own.)
    if ([0, 0.5, 1].some((t) => road.harborAt?.(coast.shoreX((cell + t) * CELL), (cell + t) * CELL, 45))) continue;
    if (seen.has(cell)) continue;
    const owner = owners.get(cell);
    if (owner !== undefined && owner !== ctx.k) continue;
    seen.add(cell);
    owners.set(cell, ctx.k);
    cellQuay(k, fx, ctx, road, coast, water, cell, districtOf(i), solid);
  }
}

function cellQuay(k: Kit, fx: Fx, ctx: StretchCtx, road: SetRoad, coast: CoastLike, water: number, cell: number, district: string | null, solid?: Solid): void {
  const r = stream(cell * 7919 + 31, HARBOUR_SALT);
  const sd = coast.side;
  const z0 = cell * CELL;
  const z1 = z0 + CELL;
  const edge = (z: number) => coast.shoreX(z) - sd * 1.2;
  // Ships and cranes follow the line through the two ends of the cell; the wall follows the shore.
  const phi = Math.atan2(edge(z1) - edge(z0), CELL);
  const rot = -sd * (Math.PI / 2) + phi;
  const reach = (z: number) => (edge(z) + (edge((z0 + z1) / 2) - edge(z))) ;
  void reach;
  const yq = water + 1.35;
  const wide = district === 'containers' || r() < 0.3;
  const W = wide ? 14 : 8;
  // Plots on the deck: leave it.
  for (let z = z0; z <= z1; z += 15) for (const o of [2, W / 2, W - 1]) if (inPlot(ctx, edge(z) - sd * o, z)) return;
  const { gb, win } = k;
  gb.at(0, 0, 0, 0);
  const G = (x: number, zz: number) => road.heightAt(x, zz);
  // ---- wall and deck, in steps of 8 m along the shore
  const step = 8;
  for (let z = z0; z < z1; z += step) {
    const e0 = edge(z);
    const e1 = edge(z + step);
    const bot0 = Math.min(water - 1.5, G(e0 + sd * 2, z) - 0.4);
    const bot1 = Math.min(water - 1.5, G(e1 + sd * 2, z + step) - 0.4);
    gb.surf = SURF.CONCRETE;
    // The wall face, seen from the sea (sea at +x for sd = 1).
    gb.quadW([e0, bot0, z], [e1, bot1, z + step], [e1, yq, z + step], [e0, yq, z], mul(0x8a8a86, 0.9));
    // The deck and its skirt on the land side.
    gb.quadW([e0, yq, z], [e1, yq, z + step], [e1 - sd * W, yq, z + step], [e0 - sd * W, yq, z], 0x8c8a84);
    const lo0 = Math.min(yq - 0.05, G(e0 - sd * W, z) - 0.2);
    const lo1 = Math.min(yq - 0.05, G(e1 - sd * W, z + step) - 0.2);
    if (yq - lo0 > 0.2 || yq - lo1 > 0.2) gb.quadW([e0 - sd * W, lo0, z], [e1 - sd * W, lo1, z + step], [e1 - sd * W, yq, z + step], [e0 - sd * W, yq, z], 0x7a7870);
    // A band of safety paint along the edge.
    gb.surf = SURF.CONCRETE;
    gb.quadW([e0 - sd * 0.1, yq + 0.01, z], [e1 - sd * 0.1, yq + 0.01, z + step], [e1 - sd * 0.5, yq + 0.01, z + step], [e0 - sd * 0.5, yq + 0.01, z], (z / step) % 2 ? 0xe8c020 : 0x2a2a28);
    // Crane rails on the wider deck.
    if (wide) {
      gb.surf = SURF.STEEL;
      for (const o of [1.8, 11.4]) gb.quadW([e0 - sd * (o - 0.1), yq + 0.07, z], [e1 - sd * (o - 0.1), yq + 0.07, z + step], [e1 - sd * (o + 0.1), yq + 0.07, z + step], [e0 - sd * (o + 0.1), yq + 0.07, z], 0x4a4a4e);
    }
  }
  // ---- bollards and fender posts
  gb.surf = SURF.STEEL;
  const bol: P3[] = [];
  for (let z = z0 + 6; z < z1; z += 14) {
    const x = edge(z) - sd * 1.1;
    gb.cylinder(x, z, 0.28, yq, yq + 0.55, 0x2a2a2e, 0, 0, 8);
    gb.cylinder(x, z, 0.38, yq + 0.45, yq + 0.62, 0x3a3a3e, 0, 0, 8);
    bol.push({ x, y: yq + 0.6, z });
  }
  gb.surf = SURF.TIMBER;
  for (let z = z0 + 3; z < z1; z += 6) gb.box(edge(z) + sd * 0.35, (yq + water - 1) / 2, z, 0.35, yq - water + 1, 0.35, 0x5a4a38);

  const kind = district;
  // ---- a ship alongside (not at every berth)
  const shipAt = r() < 0.72;
  const zc = (z0 + z1) / 2;
  const cx = edge(zc);
  if (shipAt) {
    const L = 58 + r() * 56;
    const B = Math.max(10, L * 0.16);
    // Deep enough along the hull? Slide out from the quay until it is.
    // The shore wanders: start out beyond its farthest point along the hull.
    const fs = [-0.45, -0.25, 0, 0.25, 0.45];
    let off = B / 2 + 1.6;
    let ok = false;
    for (let t = 0; t < 4 && !ok; t++, off += 8) {
      const base = Math.max(...fs.map((f) => (edge(zc + f * L) - cx) * sd));
      ok = fs.every((f) => [-0.6, 0.6].every((o) => G(edge(zc + f * L) + sd * (base + off + o * B / 2), zc + f * L) < water - 1.2));
      if (ok) off += Math.max(0, base);
    }
    if (ok) ship(k, r, cx + sd * off, zc, L, B, water, sd, bol, yq, kind !== 'fishmarket' && r() < 0.8, rot);
  }
  // ---- a crane on the quay
  if (wide && r() < 0.8) gantry(k, r, zc + (r() - 0.5) * 30, yq, sd, edge, water, rot, solid);
  else if (r() < 0.45) jib(k, fx, r, edge(zc + 20) - sd * 5, zc + 20, yq, rot, solid);
  void fx;
  void win;
}

function inPlot(ctx: StretchCtx, x: number, z: number): boolean {
  for (const p of ctx.fabric.plots) {
    const c = Math.cos(p.rot);
    const s = Math.sin(p.rot);
    const dx = x - p.x;
    const dz = z - p.z;
    if (Math.abs(dx * c - dz * s) < p.w / 2 + 3 && Math.abs(dx * s + dz * c) < p.d / 2 + 3) return true;
  }
  return false;
}

// ------------------------------------------------------------------ ships

function ship(k: Kit, r: () => number, cx: number, cz: number, L: number, B: number, water: number, sd: number, bollards: P3[], yq: number, boxes: boolean, rot: number): void {
  const { gb, win, night } = k;
  const bow = r() < 0.5 ? 1 : -1;
  const hull = SHIP_COL[Math.floor(r() * SHIP_COL.length)];
  const H = 9 + r() * 3;
  const y0 = water - 4.6;
  // Local x: along the ship (the bow at +x), local z: across.
  const a = bow < 0 ? rot + Math.PI : rot;
  gb.at(cx, 0, cz, a);
  win.at(cx, 0, cz, a);
  gb.surf = SURF.METAL;
  hullShape(gb, L, B, H, y0, 4.6, mul(0x8a2a22, 1), hull, 0x6a6e70);
  const deck = y0 + H;
  // Superstructure aft: bridge block, wings, funnel, mast.
  const ax = -L * 0.33;
  gb.surf = SURF.METAL;
  gb.box(ax, deck + 4.5, 0, L * 0.13, 9, B * 0.78, 0xe0ded6);
  gb.box(ax, deck + 9.8, 0, L * 0.1, 2.0, B * 0.88, 0xd0cec6);
  gb.surf = SURF.GRAIN;
  win.surf = SURF.GLASS;
  const lit = night ? 0xffd27a : 0x28323e;
  for (let s = 0; s < 3; s++) for (const sg of [-1, 1]) for (let q = 0; q < 4; q++) win.box(ax - L * 0.055 + 0.8 + q * ((L * 0.11) / 4), deck + 2.2 + s * 2.6, sg * (B * 0.39 + 0.03), 1.0, 0.9, 0.04, night && r() < 0.4 ? 0x2a2c32 : lit);
  for (let q = 0; q < 6; q++) win.box(ax - L * 0.04 + q * ((L * 0.08) / 5), deck + 9.9, B * 0.44 + 0.03, 1.2, 0.9, 0.04, lit);
  gb.surf = SURF.METAL;
  gb.cylinder(ax - L * 0.07, 0, 1.6, deck + 9, deck + 15, [0xb03a2a, 0x2a3a5a, 0xc8c8c4][Math.floor(r() * 3)], 0, 0, 10);
  gb.box(ax - L * 0.07, deck + 15.3, 0, 3.6, 0.5, 3.6, 0x2a2a2e);
  gb.surf = SURF.STEEL;
  gb.box(ax, deck + 14.5, 0, 0.2, 5, 0.2, 0x4a4a4e);
  // Deck cargo: container stacks forward of the bridge, or a pair of deck cranes.
  if (boxes) {
    const bays = Math.floor((L * (lowGraphics() ? 0.3 : 0.55)) / 12.4);
    const rows = Math.max(2, Math.floor((B - 2) / 2.6));
    for (let bi = 0; bi < bays; bi++)
      for (let ri = 0; ri < rows; ri++) {
        const tall = 1 + Math.floor(r() * 3);
        const col = BOX_COL[Math.floor(r() * BOX_COL.length)];
        for (let u = 0; u < tall; u++) {
          gb.surf = SURF.METAL;
          gb.box(-L * 0.18 + bi * 12.4 + 6, deck + 1.3 + u * 2.6, (ri - (rows - 1) / 2) * 2.62, 12.1, 2.55, 2.5, u ? BOX_COL[Math.floor(r() * BOX_COL.length)] : col);
        }
      }
  } else {
    gb.surf = SURF.STEEL;
    for (const x of [-L * 0.05, L * 0.2]) {
      gb.box(x, deck + 4, 0, 1.2, 8, 1.2, 0xd8d4c8);
      gb.box(x + 5, deck + 8.4, 0, 12, 0.5, 0.5, 0xd8d4c8);
    }
    gb.surf = SURF.METAL;
    gb.box(L * 0.05, deck + 0.8, 0, L * 0.34, 1.6, B * 0.7, 0x6a5a4a);
  }
  // Mooring ropes from the deck's edge to the nearest bollards, and a gangway.
  gb.at(0, 0, 0, 0);
  // The deck edge on the quay side (landward is -sd in x).
  const to = (lx: number): { x: number; z: number } => ({ x: cx + lx * Math.cos(a) - sd * (B / 2), z: cz - lx * Math.sin(a) });
  gb.surf = SURF.STEEL;
  for (const lx of [-L * 0.45, -L * 0.38, L * 0.38, L * 0.45]) {
    const a = to(lx);
    let best: P3 | null = null;
    for (const b of bollards) if (!best || Math.hypot(b.x - a.x, b.z - a.z) < Math.hypot(best.x - a.x, best.z - a.z)) best = b;
    if (best && Math.hypot(best.x - a.x, best.z - a.z) < 50) rope(gb, { x: a.x, y: deck + 0.9, z: a.z }, best, 0.8, 0.07, 0x2a2a2a, 5);
  }
  const g0 = to(-L * 0.12);
  const gy = deck;
  let q: P3 | null = null;
  for (const b of bollards) if (!q || Math.hypot(b.x - g0.x, b.z - g0.z) < Math.hypot(q.x - g0.x, q.z - g0.z)) q = b;
  if (q && Math.hypot(q.x - g0.x, q.z - g0.z) < 30) {
    beam(gb, { x: g0.x, y: gy + 0.4, z: g0.z }, { x: q.x - sd * 1.5, y: yq + 0.2, z: q.z }, 0.9, 0xc8c4b8);
  }
}

// ------------------------------------------------------------------ cranes

/** A container gantry crane straddling the quay: portal legs on two rails, a long boom out over the water. */
export function gantry(k: Kit, r: () => number, cz: number, yq: number, sd: number, edge: (z: number) => number, water: number, rot: number, solid?: Solid): void {
  const { gb, win, night } = k;
  const col = [0x2a6aa0, 0xd8d4c8, 0xd0702a, 0xb8a020][Math.floor(r() * 4)];
  const e = edge(cz);
  gb.at(e, yq, cz, rot);
  const H = 34;
  const gx = 7;
  const z0 = 1.8;
  const z1 = 11.8;
  gb.surf = SURF.STEEL;
  for (const x of [-gx, gx]) for (const z of [z0, z1]) {
    gb.box(x, H / 2, z, 1.5, H, 1.5, col);
    gb.box(x, 0.4, z, 2.4, 0.8, 2.4, 0x3a3a3e);
    const w = wp(e, yq, cz, rot, x, 0, z);
    solid?.(w.x, w.z, 1.2, 34);
  }
  // Portal beams, boom and back-reach, sill beams.
  for (const z of [z0, z1]) gb.box(0, H, z, gx * 2 + 1.5, 2.2, 1.6, col);
  for (const x of [-gx, gx]) gb.box(x, H, (z0 + z1) / 2, 1.6, 2.2, z1 - z0, col);
  for (const x of [-gx, gx]) bar(gb, x, 0.5, x, H - 1, z0 - 0.8, 0.0, col);
  for (const x of [-gx - 0.8, gx + 0.8]) for (const z of [z0, z1]) bar(gb, x, 0, x, H, z, 0.0, col);
  // Bracing between the legs (local x–y plane on both z rails).
  for (const z of [z0 - 0.8, z1 + 0.8]) {
    bar(gb, -gx, 2, gx, H - 2, z, 0.35, mul(col, 0.8));
    bar(gb, gx, 2, -gx, H - 2, z, 0.35, mul(col, 0.8));
  }
  gb.surf = SURF.METAL;
  // The boom: seaward (-z) 46 m, with a tie rod from a mast over the portal; the back-reach lands inland.
  gb.box(0, H + 1.4, z0 - 21, 3.4, 2.2, 46, col);
  gb.box(0, H + 1.4, z1 + 6, 3.0, 2.0, 12, mul(col, 0.9));
  gb.surf = SURF.STEEL;
  beam(gb, wp(e, yq, cz, rot, 0, H + 14, z0 + 2), wp(e, yq, cz, rot, 0, H + 2.4, z0 - 40), 0.18, 0x4a4a4e);
  beam(gb, wp(e, yq, cz, rot, 0, H + 14, z0 + 2), wp(e, yq, cz, rot, 0, H + 2.4, z1 + 11), 0.18, 0x4a4a4e);
  gb.at(e, yq, cz, rot);
  gb.box(0, H + 7.5, z0 + 2, 1.2, 14, 1.2, col);
  gb.surf = SURF.METAL;
  gb.box(0, H + 3.6, z1 - 1, 6, 4, 6, mul(col, 1.1));
  win.at(e, yq, cz, rot);
  win.surf = SURF.GLASS;
  win.box(0, H + 3.8, z1 - 4.05, 4, 1.4, 0.05, night ? 0xffd27a : 0x28323e);
  // Trolley, spreader and perhaps a box on its cables.
  const tz = z0 - 8 - r() * 24;
  gb.box(0, H - 0.2, tz, 3.4, 1.0, 3.0, 0x4a4a4e);
  gb.surf = SURF.STEEL;
  const drop = 12 + r() * 14;
  for (const x of [-1.2, 1.2]) for (const z of [-0.8, 0.8]) gb.box(x, H - 0.7 - drop / 2, tz + z, 0.04, drop, 0.04, 0x2a2a2e);
  gb.box(0, H - 0.7 - drop, tz, 6.2, 0.35, 2.5, 0x3a3a3e);
  if (r() < 0.7) gb.box(0, H - 2.2 - drop, tz, 12.1, 2.5, 2.4, BOX_COL[Math.floor(r() * BOX_COL.length)]);
  void water;
  if (night) {
    win.box(0, H + 2.6, z0 - 42, 0.6, 0.6, 0.6, 0xff2a1a);
    for (const x of [-gx, gx]) win.box(x, H + 0.4, z1, 0.5, 0.5, 0.5, 0xffe0a0);
  }
}

/** World point of a local (x, y, z) of a frame set with `gb.at(e, yq, cz, rot)`. */
function wp(e: number, yq: number, cz: number, rot: number, lx: number, ly: number, lz: number): P3 {
  return { x: e + lx * Math.cos(rot) + lz * Math.sin(rot), y: yq + ly, z: cz - lx * Math.sin(rot) + lz * Math.cos(rot) };
}

/** A jib crane on a low portal: tower, a house, a raked jib with a hook. */
function jib(k: Kit, fx: Fx, r: () => number, x: number, z: number, yq: number, rot: number, solid?: Solid): void {
  const { gb, night } = k;
  const col = [0xd0a020, 0x4a7a9a, 0xb03a2a][Math.floor(r() * 3)];
  gb.at(x, yq, z, rot);
  gb.surf = SURF.STEEL;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box(sx * 3, 2.6, sz * 3, 0.8, 5.2, 0.8, 0x6a6e72);
  gb.box(0, 5.4, 0, 7.4, 0.8, 7.4, 0x6a6e72);
  gb.surf = SURF.METAL;
  gb.box(0, 12, 0, 2.6, 14, 2.6, col);
  solid?.(x, z, 1.6, 20);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const w = wp(x, yq, z, rot, sx * 3, 0, sz * 3);
    solid?.(w.x, w.z, 0.7, 6);
  }
  // The house, jib and hook turn on the tower (WP5: a `Swing`, drawn about the tower's axis).
  const sw = new GB();
  sw.at(0, 0, 0, 0);
  sw.surf = SURF.METAL;
  sw.box(0, 20, 0, 4.2, 3.4, 4.8, col);
  sw.surf = SURF.GLASS;
  sw.box(0, 20.4, -2.45, 2.4, 1.6, 0.05, night ? 0xffd27a : 0x28323e);
  const P = (lx: number, ly: number, lz: number): P3 => ({ x: lx, y: ly, z: lz });
  sw.surf = SURF.STEEL;
  beam(sw, P(0, 21, 0), P(0, 31, -22), 0.5, mul(col, 0.9));
  beam(sw, P(0, 21, 0), P(0, 24, 7), 0.5, 0x4a4a4e);
  sw.box(0, 22.5, 6.5, 3, 2.6, 3, 0x5a5a5e);
  const hook = P(0, 31, -22);
  beam(sw, hook, { x: hook.x, y: hook.y - 14, z: hook.z }, 0.05, 0x2a2a2e);
  sw.box(hook.x, hook.y - 14.4, hook.z, 0.5, 0.8, 0.5, 0x3a3a3e);
  fx.swing.push({ x, y: yq, z, rot, amp: 0.45 + r() * 0.5, period: 55 + r() * 40, phase: r() * 6.28, gb: sw });
  void frustum;
}
