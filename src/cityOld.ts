// The old quarter's islands in a megacity (district 'old'): the wooden houses, walls
// and temple of the Japan towns, stood on the city's own lots. This is only the
// hinge: what they look like is nipponOldMesh.ts, nipponHouses.ts, nipponFixtures.ts.
// Nothing of a temple or shrine is ever something the car can knock over.

import { SURF } from './atlas';
import type { Biome } from './biomes';
import type { CityPart } from './cityKit';
import { box, edges, type Shape } from './cityShape';
import { drawMastFoot, drawScramble, mast } from './cityLandmarks';
import type { CitySite } from './cityStreets';
import type { Plot } from './fabric';
import { stream } from './noise';
import { drawFixture } from './nipponFixtures';
import { drawJapanese } from './nipponHouses';
import { stoneLantern } from './nipponMesh';
import { drawOld, drawOldProp } from './nipponOldMesh';
import type { Stage } from './stage';
import { paletteFor, type GB } from './structures';
import type { BuildingPart, PropPart } from './townKit';
import type { Kit } from './townKitMesh';

/** The Japan towns' tools, aimed at a chunk of the city. */
export function oldKit(gb: GB, win: GB, stage: Stage, b: Biome, night: boolean): Kit {
  return { gb, win, metal: gb, b, fam: 'japan', pal: paletteFor(b), night, road: stage as unknown as Kit['road'], ground: (x, z) => stage.city!.ground(x, z), halfNear: 3, rng: stream(1, 1) };
}

/** A plot as far as the houses ask for one. */
const plotOf = (x: number, y: number, z: number, rot: number, i: number): Plot => ({ x, y, z, rot, i, district: 'oldtown' }) as unknown as Plot;
const prop = (kind: string, w: number, d: number, h: number, seed = 1): PropPart => ({ kind, lx: 0, lz: 0, w, d, h, seed, solid: true }) as PropPart;

const STEP = 0.16;

/** A house of the old quarter on its stone step, bits of wall closing what is left of its front. */
export function drawOldHouse(k: Kit, p: CityPart, i: number): void {
  const { gb, win } = k;
  const rot = Math.atan2(p.fx, p.fz);
  if (p.yard && p.lod < 2) step(gb, p.yard, p.y, p.lo);
  const q = (p.seed % 1000) / 1000;
  const w = p.hx * 2;
  const jp = w > 7 && q < 0.4 ? 'sakaya' : q < 0.52 ? 'koshiya' : q < 0.7 ? 'okura' : q < 0.88 ? 'ochaya' : 'machiya';
  const bp: BuildingPart = { lx: 0, lz: 0, w, d: p.hz * 2, h: p.h, roof: 'gable', seed: p.seed, jp };
  const full = p.lod === 0;
  gb.at(p.x, p.y + STEP, p.z, rot);
  win.at(p.x, p.y + STEP, p.z, rot);
  const from = gb.pos.length;
  if (!drawOld(k, plotOf(p.x, p.y, p.z, rot, i), bp, full)) drawJapanese(k, bp, full);
  bothGables(gb, from, p.x, p.z);
  if (!p.yard || p.lod === 2) return;
  for (const e of edges(p.yard)) {
    if (e.t !== 1) continue;
    const u0 = (p.x - e.x) * e.nz - (p.z - e.z) * e.nx;
    for (const [a, b] of [[-e.half, u0 - p.hx], [u0 + p.hx, e.half]]) {
      if (b - a < 0.3) continue;
      const u = (a + b) / 2;
      gb.at(e.x + e.nz * u - e.nx * 0.85, p.y, e.z - e.nx * u - e.nz * 0.85, Math.atan2(e.nx, e.nz));
      drawOldProp(k, plotOf(p.x, p.y, p.z, rot, i), prop('bukewall', b - a, 0.5, 2.1));
    }
  }
}

/** `gable` in nipponHouses.ts turns the triangle under one end of its roof inwards, where it does not show: in the
 *  towns the next house hides that end, here a street may run past it. So it gets its outside here. */
function bothGables(gb: GB, from: number, x: number, z: number): void {
  const { pos, col, cell } = gb;
  for (let k = from, end = pos.length; k < end; k += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = pos.slice(k, k + 9);
    // A level foot over 2 m wide, its tip upright over the middle.
    if (Math.abs(ay - by) > 1e-4 || cy < ay + 0.3 || Math.hypot(bx - ax, bz - az) < 2 || Math.hypot((ax + bx) / 2 - cx, (az + bz) / 2 - cz) > 0.02) continue;
    const [nx, nz] = [-(bz - az), bx - ax];
    if ((cx - x) * nx + (cz - z) * nz > -0.1) continue; // (looks outward as it is)
    const c = col.slice(k, k + 3);
    gb.surf = (cell[k / 3] % 16) as typeof gb.surf;
    const at = col.length;
    gb.triW([bx, by, bz], [ax, ay, az], [cx, cy, cz], 0xffffff);
    for (let v = 0; v < 9; v++) col[at + v] = c[v % 3];
  }
}

/** The stone step a house stands on: it reaches to the wall line, under the eaves. */
function step(gb: GB, yard: Shape, y: number, lo: number): void {
  gb.surf = SURF.STONE;
  for (const e of edges(yard)) {
    if (e.t !== 1) continue;
    const at = (u: number, o: number, h: number): [number, number, number] => [e.x + e.nz * u + e.nx * o, h, e.z - e.nx * u + e.nz * o];
    const h = e.half;
    gb.quadW(at(-h, 0, lo - 0.3), at(h, 0, lo - 0.3), at(h, 0, y + STEP), at(-h, 0, y + STEP), 0x7e7a70);
    gb.paveW(at(-h, 0, y + STEP), at(h, 0, y + STEP), at(h, -1.2, y + STEP), at(-h, -1.2, y + STEP), 0x98948a);
  }
}

/** An earthen wall round a garden (its trees are among the city's). */
export function drawGarden(k: Kit, p: CityPart, i: number): void {
  for (const f of p.faces) {
    if (!f.seen || f.half < 0.3) continue;
    k.gb.at(f.x - f.nx * 0.55, p.y, f.z - f.nz * 0.55, Math.atan2(f.nx, f.nz));
    // (A flank meeting the front at a sharp corner must not come out before it.)
    drawOldProp(k, plotOf(p.x, p.y, p.z, 0, i), prop('bukewall', f.t === 1 || f.half < 1 ? f.half * 2 : f.half * 2 - 1.3, 0.5, p.h));
  }
}

// ------------------------------------------------------------------ landmarks

/** A piece of a landmark in its own frame: +z looks at the road, +x to the right seen from there. */
export interface SitePiece {
  what: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  /** Quarter turns. */
  turn?: number;
}

/** A temple: gate in a white wall, a paved way between stone lanterns to the hall, a pagoda beside it.
 *  (No bell house: nipponHouses.ts draws its posts at the map's origin, see docs/megacity-handover/m1.md.) */
function temple(s: CitySite): SitePiece[] {
  const [W, D] = [s.half, s.deep];
  const out: SitePiece[] = [];
  const gate = 7;
  const gz = D - 3;
  out.push({ what: 'gate', x: 0, z: gz, w: gate, d: 4.2, h: 9 });
  for (const m of [-1, 1]) {
    out.push({ what: 'dobei', x: m * (W + gate / 2 + 0.2) * 0.5, z: gz, w: W - gate / 2 - 0.2, d: 0.5, h: 2.2 });
    out.push({ what: 'dobei', x: m * (W - 0.4), z: (gz - D) / 2 + 0.2, w: gz + D - 0.6, d: 0.5, h: 2.2, turn: 1 });
  }
  out.push({ what: 'dobei', x: 0, z: 0.4 - D, w: W * 2 - 0.6, d: 0.5, h: 2.2 });
  const side = s.seed % 2 ? 1 : -1;
  const hw = Math.min(15, W * 2 - 16);
  const hz = 7.5 - D;
  out.push({ what: 'hall', x: -side * Math.max(0, W - hw / 2 - 11.5), z: hz, w: hw, d: 11, h: 8 });
  out.push({ what: 'pagoda', x: side * (W - 6.4), z: Math.max(hz + 3, 7 - D), w: 8.6, d: 8.6, h: 22 });
  out.push({ what: 'path', x: 0, z: (gz + hz + 6.5) / 2, w: 3.2, d: gz - hz - 9, h: 0.06 });
  for (let z = gz - 5; z > hz + 9; z -= 4) for (const m of [-1, 1]) out.push({ what: 'lantern', x: m * 2.7, z, w: 0.7, d: 0.7, h: 1.9 });
  for (const [x, z] of [[side * (W - 3.4), gz - 5], [side * (W - 7.5), gz - 7.5], [-side * (W - 3.2), hz + 9]]) out.push({ what: 'tree', x, z, w: 1, d: 1, h: 6 });
  return out;
}

/** What stands on each kind of landmark ground. A new landmark is a line here and a case in `drawSite`. */
export const SITES: Record<string, (s: CitySite) => SitePiece[]> = { temple, mast };

/** A piece's middle in the world and the way it looks. */
export function onSite(s: CitySite, p: SitePiece): { x: number; z: number; fx: number; fz: number } {
  const [fx, fz] = p.turn ? [s.fz, -s.fx] : [s.fx, s.fz];
  return { x: s.x + s.fx * p.z + s.fz * p.x, z: s.z + s.fz * p.z - s.fx * p.x, fx, fz };
}
export const pieceShape = (s: CitySite, p: SitePiece): Shape => {
  const q = onSite(s, p);
  return box(q.x, q.z, q.fx, q.fz, p.w / 2, p.d / 2);
};

export function drawSite(k: Kit, s: CitySite): void {
  const { gb, win } = k;
  if (s.kind === 'scramble') return drawScramble(gb, win, s);
  // Raked gravel.
  const at = (u: number, o: number): [number, number, number] => [s.x + s.fz * u + s.fx * o, s.y + 0.05, s.z - s.fx * u + s.fz * o];
  gb.surf = SURF.GRAIN;
  gb.paveW(at(-s.half, s.deep), at(s.half, s.deep), at(s.half, -s.deep), at(-s.half, -s.deep), 0xb8b2a2);
  for (const p of (SITES[s.kind] ?? (() => []))(s)) {
    const q = onSite(s, p);
    const rot = Math.atan2(q.fx, q.fz);
    gb.at(q.x, s.y + 0.06, q.z, rot);
    win.at(q.x, s.y + 0.06, q.z, rot);
    const plot = plotOf(q.x, s.y, q.z, rot, s.i);
    if (p.what === 'lantern') stoneLantern(gb, win, 0, 0, 0, k.night, 0.95);
    else if (p.what === 'mastfoot') drawMastFoot(gb, win, s, k.night);
    else if (p.what === 'dobei' || p.what === 'path') drawFixture(k, plot, prop(p.what, p.w, p.d, p.h));
    else if (p.what !== 'tree') drawJapanese(k, { lx: 0, lz: 0, w: p.w, d: p.d, h: p.h, roof: 'hip', seed: s.seed, jp: p.what as BuildingPart['jp'] }, true);
  }
}
