// How a factory building of the kit is put together, as plain data (no
// drawing): its style, walls with their openings and windows, the roof's
// profile, columns, what stands inside and out, lamps, and what a car can hit.
// The same plan serves the drawing (siteShell.ts, siteInside.ts), the
// colliders (`siteSolids`) and the check script.
//
// Frame: the building's own; x along its front, +z out of the front, y over
// its ground floor. `SiteDoor.at` runs along +x on front and back and along
// +z on the two sides.

import { varyWindows } from './siteWindows';
import { stream } from './noise';
import { HEAD, isWorks, levelAt, levelsOf, overHole } from './siteLevels';
import { basementWalls, nearSpiral, openingRails, spiralSides, storeyPlan } from './siteStoreyPlan';
import { ST } from './siteTiles';
import { crown, dress } from './siteTypeSpecs';
import type { BuildingLook, SiteBuilding, SiteDeck, SiteDoor, SiteLane } from './siteTypes';

const SALT = 0x51c3a90b;

export type P2 = [number, number];
export type Rng = () => number;
export const pick = <T>(a: readonly T[], q: number): T => a[Math.min(a.length - 1, Math.floor(q * a.length))];

// ------------------------------------------------------------------ style

export interface Style {
  look: BuildingLook;
  wall: number;
  /** A second wall colour: bands, infill. */
  wall2: number;
  trim: number;
  roof: number;
  steel: number;
  accent: number;
  door: number;
  wallTile: number;
  roofTile: number;
  /** Windows of the lower and of the top row. */
  win: number;
  win2: number;
  gable: 'plain' | 'stepped' | 'arched' | 'shoulder';
  /** Height of the solid foot under sheet walls (0: none). */
  plinth: number;
  piers: boolean;
  bay: number;
  /** Where the roof lets light in. */
  glass: 'ridge' | 'strip' | 'bays' | 'none';
  /** Height kept free of windows under the eave, for lettering. */
  band: number;
  /** Which lettering, or -1. */
  name: number;
  /** Colour of the lower part of the walls inside. */
  dado: number;
  /** Steel-framed windows from near the floor to near the eave, not only the upper part. */
  tall?: boolean;
  /** How much of a bay a steel-framed window takes (left out: nearly all). */
  narrow?: number;
  /** Which rows of windows there are: none, only a strip under the eave, or open sides over a low wall. */
  lights?: 'none' | 'high' | 'open';
  /** What the structure is of, where not the look's own. */
  frame?: 'timber' | 'iron' | 'concrete' | 'steel';
  /** What the floors of storeys are laid with, and its own walls inside. */
  boards?: boolean;
  tiled?: boolean;
}

const BRICKS = [0xb0573e, 0x9a4c38, 0xa8664a, 0xc08a5c, 0x8a4438, 0xcaa06a, 0x7c4a40, 0xb87858];
const SHEETS = [0x7d95a4, 0x6f8f78, 0xb8924e, 0x9c5a44, 0xcabfa0, 0x9aa4a8, 0x5f7f98, 0xa87848, 0x86967e];
const RUSTY = [0x9a5a38, 0x86604a, 0x8a7a68];
const CONCRETES = [0xb8b2a4, 0xa8a69e, 0xc4bca8, 0x9c9a90];
const WHITES = [0xe8eaea, 0xdfe4e6, 0xf0eee6, 0x5a6268, 0xd4dcd8];
const ACCENTS = [0x1f8a8a, 0xe07a28, 0x7aa83a, 0x2a6ab0, 0xc83a34, 0xe8b82a];
const DADO = [0x5f7f6c, 0x5a7488, 0x8a7a50, 0x7a4e40, 0x6a7468];

function styleOf(b: SiteBuilding, r: Rng): Style {
  const care = b.care;
  const s: Style = {
    look: b.look, wall: 0, wall2: 0, trim: 0xc8bca0, roof: 0x8a8f92, steel: pick([0x56656e, 0x5c6a5c, 0x6e4a3a, 0x4e5458, 0x7a6a42], r()), accent: pick(ACCENTS, r()), door: pick([0x4a6a5a, 0x7a4434, 0x4e6478, 0x8a6a3a], r()),
    wallTile: ST.BRICK, roofTile: ST.SEAM, win: ST.ARCH, win2: ST.SEGM, gable: 'plain', plinth: 0, piers: true, bay: 4.6, glass: pick(['ridge', 'strip', 'bays'] as const, r()), band: 0, name: -1, dado: pick(DADO, r()),
  };
  const brick = b.look === 'brick' || (b.look === 'ruin' && r() < 0.7);
  if (brick) {
    s.wall = pick(BRICKS, r());
    s.wall2 = pick([0x6a3c34, 0xcab088, 0x8a5a48], r());
    s.trim = pick([0xcfc4a8, 0xe0dccc, 0x6a4038, 0xb8ac90], r());
    s.gable = pick(['stepped', 'arched', 'shoulder', 'plain', 'stepped'] as const, r());
    s.roofTile = r() < 0.6 ? ST.SLATE : ST.SEAM;
    s.roof = s.roofTile === ST.SLATE ? pick([0x6a7078, 0x8c5a48, 0x7a6a60], r()) : pick([0x8a8f92, 0x6e9484, 0x9a6448], r());
    s.win = r() < 0.65 ? ST.ARCH : ST.SEGM;
    s.win2 = ST.SEGM;
    s.bay = 4.4 + r() * 0.8;
    s.band = r() < 0.6 ? 1.7 : 0;
  } else if (b.look === 'steel') {
    s.wallTile = ST.SHEET;
    s.wall = pick(care < 0.45 && r() < 0.6 ? RUSTY : SHEETS, r());
    s.wall2 = r() < 0.5 ? pick(SHEETS, r()) : s.wall;
    s.trim = shadeHex(s.steel, 1.15);
    s.roof = pick([0x868c90, 0x9a6a50, 0x74808a, 0x8a8a7a], r());
    s.win = ST.WORKS;
    s.win2 = ST.WORKS;
    s.plinth = pick([1.3, 2.4, 0.9], r());
    s.bay = 5.4 + r() * 1.2;
    s.band = r() < 0.7 ? 1.9 : 0;
  } else if (b.look === 'modern') {
    s.wallTile = ST.PANEL;
    s.wall = pick(WHITES, r());
    s.wall2 = r() < 0.5 ? 0x4e565c : pick(WHITES, r());
    s.trim = 0x3c4246;
    s.roof = 0xb4b8b8;
    s.win = ST.RIBBON;
    s.win2 = ST.RIBBON;
    s.plinth = 0.5;
    s.piers = false;
    s.steel = 0xd8dcdc;
    s.bay = 6;
    s.band = 1.8;
    s.glass = 'bays';
    s.dado = 0xc8ccca;
  } else {
    s.wallTile = ST.CONC;
    s.wall = pick(CONCRETES, r());
    s.wall2 = r() < 0.5 ? pick([0xa8664a, 0x9a5a44], r()) : pick(CONCRETES, r());
    s.trim = shadeHex(s.wall, 1.1);
    s.roof = 0x7c7e7c;
    s.win = ST.WORKS;
    s.win2 = ST.WORKS;
    s.bay = 5 + r();
    s.band = r() < 0.5 ? 1.8 : 0;
  }
  if (b.look === 'ruin') {
    s.win = brick ? s.win : ST.WORKS;
    s.band = 0;
    s.glass = 'strip';
  }
  return s;
}

function shadeHex(hex: number, k: number): number {
  const f = (q: number) => Math.min(255, Math.round(((hex >> q) & 255) * k));
  return (f(16) << 16) | (f(8) << 8) | f(0);
}

// ------------------------------------------------------------------ the plan

/** One strip of the roof's profile, from (s0, y0) to (s1, y1) across the building. `face`: upright (lantern and saw-tooth glass). */
export interface RoofSeg {
  s0: number;
  y0: number;
  s1: number;
  y1: number;
  glass: boolean;
  face: boolean;
}

export const CELL = { SHEET: 0, GLASS: 1, HOLE: 2, GONE: 3 } as const;

export interface WinCell {
  u0: number;
  u1: number;
  y0: number;
  y1: number;
  tile: number;
  /** Tiles across and up. */
  nu: number;
  nv: number;
  /** Set back into the wall (m). */
  recess: number;
  /** The colour of its panes (left out: clear). */
  hex?: number;
  /** Boarded up, bricked in or sheeted over: with which surface. */
  fill?: number;
}

export interface WallPlan {
  side: 0 | 1 | 2 | 3;
  len: number;
  /** Where the roof meets it: [u, y] from end to end. */
  roof: P2[];
  /** The top edge of what stands above the roof (stepped gables, broken walls); two points at one u make a step. */
  top: P2[];
  /** Rectangles with nothing in them: doors and broken-out openings. */
  holes: { u0: number; u1: number; y0: number; y1: number; door: SiteDoor | null }[];
  cells: WinCell[];
  /** Pier lines. */
  bays: number[];
  /** Rows of wall that a plinth, band or second colour covers: [y0, y1]. */
  band: P2 | null;
}

export type ItemKind = string;
export interface Item {
  k: ItemKind;
  x: number;
  y: number;
  z: number;
  rot: number;
  /** Its box, turned by `rot`. */
  w: number;
  h: number;
  d: number;
  seed: number;
  /** A car runs into it. */
  solid: boolean;
}

export interface Column {
  x: number;
  z: number;
  /** Its foot, where that is not the ground floor. */
  y?: number;
  /** Underside of what it carries. */
  h: number;
  t: number;
}

export interface SitePlan {
  b: SiteBuilding;
  style: Style;
  /** The axis the roof's profile runs across. */
  across: 'x' | 'z';
  /** The building's size across and along the roof. */
  P: number;
  T: number;
  prof: RoofSeg[];
  /** Truss lines along the roof, from -T/2 to T/2. */
  ts: number[];
  /** State of each roof panel, [strip][bay]. */
  cells: number[][];
  /** Valleys between several roofs side by side (positions across). */
  valleys: number[];
  walls: WallPlan[];
  columns: Column[];
  inside: Item[];
  outside: Item[];
  lamps: [number, number, number][];
  /** Of a building with floors (`floors`): its lamps with what they hang from, or on poles; and its stair shafts. */
  hung?: { x: number; y: number; z: number; top: number; level: number; pole: boolean }[];
  shafts?: { x: number; z: number; w: number; d: number; y0: number; y1: number; rot: number }[];
  /** Height of the crane rails, or 0. */
  crane: number;
  craneAt: number;
}

/** Local position of a point `s` across and `t` along the roof. */
export const roofPoint = (p: Pick<SitePlan, 'across'>, s: number, y: number, t: number): [number, number, number] => (p.across === 'x' ? [s, y, t] : [t, y, s]);

export function roofY(p: Pick<SitePlan, 'prof'>, s: number): number {
  let y = 0;
  for (const g of p.prof) if (s >= Math.min(g.s0, g.s1) - 1e-6 && s <= Math.max(g.s0, g.s1) + 1e-6) y = Math.max(y, g.s1 === g.s0 ? Math.max(g.y0, g.y1) : g.y0 + ((g.y1 - g.y0) * (s - g.s0)) / (g.s1 - g.s0));
  return y;
}

function segDist(x: number, z: number, a: { x: number; z: number }, b: { x: number; z: number }): [number, number] {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return [Math.hypot(x - a.x - dx * t, z - a.z - dz * t), t];
}

/** Whether something from y0 to y1 at (x, z) is in the way of a lane (`gap`: air left beside it). */
export function inLane(lane: SiteLane | null, x: number, z: number, y0: number, y1: number, gap = 0.4, head = Infinity): boolean {
  if (!lane) return false;
  for (let i = 0; i + 1 < lane.pts.length || (i === 0 && lane.pts.length === 1); i++) {
    const a = lane.pts[i];
    const b = lane.pts[i + 1] ?? a;
    // (Most of them are nowhere near: told by their box first.)
    const m = Math.max(a.half, b.half) + gap;
    if (x < Math.min(a.x, b.x) - m || x > Math.max(a.x, b.x) + m || z < Math.min(a.z, b.z) - m || z > Math.max(a.z, b.z) + m || y1 <= Math.min(a.y, b.y) - 0.05 || y0 >= Math.max(a.y, b.y) + head) continue;
    const [d, t] = segDist(x, z, a, b);
    if (d > a.half + (b.half - a.half) * t + gap) continue;
    const y = a.y + (b.y - a.y) * t;
    if (y1 > y - 0.05 && y0 < Math.min(lane.top, y + head)) return true;
  }
  return false;
}

/** All the road's ways through a building. */
export const lanesOf = (b: SiteBuilding): SiteLane[] => b.lanes ?? (b.lane ? [b.lane] : []);

/** `inLane` for every way through a building. */
export const inLanes = (b: SiteBuilding, x: number, z: number, y0: number, y1: number, gap = 0.4): boolean => lanesOf(b).some((l) => inLane(l, x, z, y0, y1, gap, headOf(b)));

/** Whether something of the works' own stands at (x, z) between two heights. */
export const takenAt = (b: SiteBuilding, x: number, z: number, y0: number, y1: number, gap: number): boolean =>
  !!b.taken?.some((t) => {
    if (t.y0 >= y1 || t.y1 <= y0) return false;
    const [c, s, dx, dz] = [Math.cos(t.rot), Math.sin(t.rot), x - t.x, z - t.z];
    return Math.abs(dx * c - dz * s) < t.hw + gap && Math.abs(dx * s + dz * c) < t.hd + gap;
  });

/** The air a way needs: all up to the lane's top, but in a building with floors only what fits under the next one. */
export const headOf = (b: SiteBuilding): number => (isWorks(b) ? HEAD : Infinity);

/** Points of a turned rectangle, no more than about a metre apart: enough to test it against lanes. */
export function* rectPoints(x: number, z: number, w: number, d: number, rot: number): Generator<P2> {
  const [c, s] = [Math.cos(rot), Math.sin(rot)];
  const [nu, nv] = [Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(d))];
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      const [a, b] = [(i / nu - 0.5) * w, (j / nv - 0.5) * d];
      yield [x + a * c + b * s, z - a * s + b * c];
    }
}

export const deckY = (k: SiteDeck, z: number) => k.y0 + ((k.y1 - k.y0) * (z - (k.z - k.d / 2))) / (k.d || 1);
export const onDeck = (k: SiteDeck, x: number, z: number, gap = 0) => Math.abs(x - k.x) < k.w / 2 + gap && Math.abs(z - k.z) < k.d / 2 + gap;

/** A door's position and the direction out of it. */
export function doorAt(b: SiteBuilding, d: SiteDoor): { x: number; z: number; nx: number; nz: number } {
  if (d.side === 0) return { x: d.at, z: b.d / 2, nx: 0, nz: 1 };
  if (d.side === 2) return { x: d.at, z: -b.d / 2, nx: 0, nz: -1 };
  return d.side === 1 ? { x: b.w / 2, z: d.at, nx: 1, nz: 0 } : { x: -b.w / 2, z: d.at, nx: -1, nz: 0 };
}

/** Whether (x, z) lies in the clear ground before or behind a road door. */
export function atDoor(b: SiteBuilding, x: number, z: number, y0: number, y1: number, inside: number, outside: number, gap = 0.6): boolean {
  for (const d of b.doors) {
    const p = doorAt(b, d);
    const off = (x - p.x) * p.nx + (z - p.z) * p.nz;
    const side = Math.abs((x - p.x) * p.nz - (z - p.z) * p.nx);
    if (side > d.w / 2 + gap || y1 < d.y - 0.05 || y0 > d.y + d.h) continue;
    if (off > (d.road ? -inside : -2.5) && off < (d.road ? outside : 2.5)) return true;
  }
  return false;
}

const plans = new WeakMap<SiteBuilding, SitePlan>();

/** The plan of a building (worked out once). */
export function sitePlan(b: SiteBuilding): SitePlan {
  let p = plans.get(b);
  if (!p) plans.set(b, (p = make(b)));
  return p;
}

function make(b: SiteBuilding): SitePlan {
  const r = stream(b.seed | 0, SALT);
  const style = styleOf(b, r);
  dress(style, b, stream(b.seed | 0, SALT ^ 0x3b1d));
  const saw = b.roof === 'saw';
  // Ridges run along the building; the teeth of a saw roof stand across it.
  const longX = b.w > b.d;
  const across: 'x' | 'z' = longX !== saw ? 'z' : 'x';
  const P = across === 'x' ? b.w : b.d;
  const T = across === 'x' ? b.d : b.w;
  const p: SitePlan = { b, style, across, P, T, prof: [], ts: [], cells: [], valleys: [], walls: [], columns: [], inside: [], outside: [], lamps: [], crane: 0, craneAt: 0 };
  profile(p, r);
  const n = Math.max(1, Math.round(T / (style.look === 'steel' ? 6 : 5.4)));
  for (let i = 0; i <= n; i++) p.ts.push(-T / 2 + (T * i) / n);
  roofCells(p, r);
  walls(p, r);
  if (isWorks(b)) storeyPlan(p, stream(b.seed | 0, SALT ^ 0x77a1));
  else {
    columns(p);
    insideItems(p, stream(b.seed | 0, SALT ^ 0x77a1));
  }
  if (b.type && !b.plain) crown(p, stream(b.seed | 0, SALT ^ 0x15e7));
  outsideItems(p, stream(b.seed | 0, SALT ^ 0x2c95));
  return p;
}

function profile(p: SitePlan, r: Rng): void {
  const { b, style, P } = p;
  const h = b.h;
  const add = (s0: number, y0: number, s1: number, y1: number, glass = false, face = false) => p.prof.push({ s0, y0, s1, y1, glass, face });
  if (b.roof === 'flat') {
    const n = Math.max(1, Math.round(P / 9));
    for (let i = 0; i < n; i++) {
      const [a, c] = [-P / 2 + (P * i) / n, -P / 2 + (P * (i + 1)) / n];
      const m = Math.min(1.5, (c - a) * 0.2);
      add(a, h, (a + c) / 2 - m, h);
      add((a + c) / 2 - m, h, (a + c) / 2 + m, h, !b.roofFloor);
      add((a + c) / 2 + m, h, c, h);
    }
    return;
  }
  if (b.roof === 'saw') {
    const n = Math.max(2, Math.round(P / 7.4));
    const w = P / n;
    const rise = Math.min(3.4, w * 0.42);
    for (let i = 0; i < n; i++) {
      const s = -P / 2 + i * w;
      add(s, h, s, h + rise, true, true);
      add(s, h + rise, s + w, h);
      if (i) p.valleys.push(s);
    }
    return;
  }
  const spans = P > 27 ? Math.round(P / 19) : 1;
  const w = P / spans;
  const pitch = style.look === 'brick' || (style.look === 'ruin' && style.wallTile === ST.BRICK) ? 0.5 + r() * 0.18 : 0.24 + r() * 0.14;
  for (let q = 0; q < spans; q++) {
    const a = -P / 2 + q * w;
    const m = a + w / 2;
    if (q) p.valleys.push(a);
    const at = (f: number) => h + (w / 2) * Math.min(pitch, 9 / w) * f;
    if (b.roof === 'monitor') {
      const lw = Math.max(1.6, w * 0.16);
      const f = 1 - (lw * 2) / w;
      const lift = 1.3 + w * 0.03;
      add(a, h, m - lw, at(f));
      add(m - lw, at(f), m - lw, at(f) + lift, true, true);
      add(m - lw, at(f) + lift, m, at(1) + lift);
      add(m, at(1) + lift, m + lw, at(f) + lift);
      add(m + lw, at(f) + lift, m + lw, at(f), true, true);
      add(m + lw, at(f), a + w, h);
      continue;
    }
    const cut = style.glass === 'ridge' ? [0.72, 1] : style.glass === 'strip' ? [0.36, 0.66] : style.glass === 'bays' ? [0.3, 0.72] : [1, 1];
    for (const sd of [0, 1]) {
      const S = (f: number) => (sd ? a + w - (w / 2) * f : a + (w / 2) * f);
      const parts = [[0, cut[0], 0], [cut[0], cut[1], 1], [cut[1], 1, 0]].filter(([x, y]) => y - x > 0.01);
      if (sd) parts.reverse();
      for (const [f0, f1, g] of parts) sd ? add(S(f1), at(f1), S(f0), at(f0), !!g) : add(S(f0), at(f0), S(f1), at(f1), !!g);
    }
  }
}

function roofCells(p: SitePlan, r: Rng): void {
  const { b, style, prof, ts } = p;
  const n = ts.length - 1;
  const worn = 1 - b.care;
  const alternate = style.glass === 'bays' || b.roof === 'flat';
  const phase = Math.floor(r() * 2);
  for (const g of prof) {
    const row: number[] = [];
    for (let i = 0; i < n; i++) {
      const glass = g.glass && (g.face || !alternate || (i + phase) % 2 === 0);
      // Old roofs lose a sheet here and there; the structure under them stays.
      const lost = b.look === 'ruin' ? 0.12 + 0.5 * worn : Math.max(0, worn - 0.35) * 0.3;
      const q = r();
      row.push(g.face ? (q < lost * 0.6 ? CELL.HOLE : CELL.GLASS) : q < lost ? CELL.HOLE : glass ? CELL.GLASS : CELL.SHEET);
    }
    p.cells.push(row);
  }
  if (b.look !== 'ruin' || n < 4) return;
  // Part of a ruin's roof has come down altogether, from one eave to the middle.
  const m = Math.max(2, Math.round(n * (0.22 + 0.4 * worn)));
  const from = Math.floor(r() * (n - m + 1));
  const right = r() < 0.5;
  const s = p.valleys.length ? (right ? p.valleys[p.valleys.length - 1] : p.valleys[0]) : 0;
  prof.forEach((g, j) => {
    const mid = (g.s0 + g.s1) / 2;
    if (right ? mid >= s - 1e-6 : mid <= s + 1e-6) for (let i = from; i < from + m; i++) p.cells[j][i] = CELL.GONE;
  });
  collapse.set(p, { from, to: from + m, right });
}
const collapse = new WeakMap<SitePlan, { from: number; to: number; right: boolean }>();

const cutsDoor = (b: SiteBuilding, side: number, u0: number, u1: number, y0: number, y1: number, gap = 0.45) =>
  b.doors.some((d) => d.side === side && Math.abs(d.at - (u0 + u1) / 2) < d.w / 2 + (u1 - u0) / 2 + gap && y0 < d.y + d.h + gap && y1 > d.y - gap);

function walls(p: SitePlan, r: Rng): void {
  const { b, style, across, P } = p;
  const fall = collapse.get(p);
  for (const side of [0, 1, 2, 3] as const) {
    const length = side % 2 ? b.d : b.w;
    // End walls follow the roof's profile; the others carry its eaves.
    const end = (side % 2 === 0) === (across === 'x');
    const roof: P2[] = [];
    if (end) {
      for (const g of p.prof) {
        const last = roof[roof.length - 1];
        if (!last || last[0] !== g.s0 || last[1] !== g.y0) roof.push([g.s0, g.y0]);
        roof.push([g.s1, g.y1]);
      }
    } else roof.push([-length / 2, b.h], [length / 2, b.h]);
    const w: WallPlan = { side, len: length, roof, top: end ? gableTop(p, roof, r) : b.roof === 'flat' ? [[-length / 2, b.h + parapet(b)], [length / 2, b.h + parapet(b)]] : roof, holes: [], cells: [], bays: [], band: null };
    if (fall && !end && (side === 0 || side === 1) === fall.right) {
      // The wall under the fallen part of the roof is broken down, ragged, but never below knee height.
      const [u0, u1] = [p.ts[fall.from], p.ts[fall.to]];
      const top: P2[] = [[-length / 2, b.h], [u0, b.h]];
      const m = Math.max(3, Math.round((u1 - u0) / 1.3));
      for (let i = 1; i < m; i++) {
        const t = i / m;
        const deep = Math.sin(t * Math.PI);
        const y = Math.max(1.1, b.h * (1 - 0.72 * Math.min(1, deep * 1.7)) + (r() - 0.5) * 1.5);
        const u = u0 + (u1 - u0) * t;
        // Over a door the wall still stands, a pillar's width on either side.
        const next = u + (u1 - u0) / m;
        const keep = b.doors.some((d) => d.side === side && d.at + d.w / 2 + 1 > u && d.at - d.w / 2 - 1 < next);
        top.push([u, top[top.length - 1][1]], [u, keep ? b.h : Math.min(b.h, y)]);
      }
      top.push([u1, top[top.length - 1][1]], [u1, b.h], [length / 2, b.h]);
      w.top = top;
    }
    for (const d of b.doors) if (d.side === side) w.holes.push({ u0: d.at - d.w / 2, u1: d.at + d.w / 2, y0: d.y, y1: d.y + d.h, door: d });
    const n = Math.max(1, Math.round((length - 0.6) / style.bay));
    for (let i = 0; i <= n; i++) w.bays.push(-length / 2 + (length * i) / n);
    windows(p, w, r);
    varyWindows(p, w);
    void P;
    p.walls.push(w);
  }
}

/** How far the walls stand over a flat roof (m). */
const parapet = (b: SiteBuilding): number => (b.roofFloor ? 0.05 : 0.8);

/** The top edge of an end wall: with the roof, or standing over it as a brick gable. */
function gableTop(p: SitePlan, roof: P2[], r: Rng): P2[] {
  const { b, style } = p;
  if (b.roof === 'flat') return [[roof[0][0], b.h + parapet(b)], [roof[roof.length - 1][0], b.h + parapet(b)]];
  if (style.wallTile !== ST.BRICK) return roof;
  const over = 0.45;
  if (b.roof === 'saw' || b.roof === 'monitor' || style.gable === 'plain') return b.look === 'ruin' ? roof : roof.map(([u, y]) => [u, y + over] as P2);
  const out: P2[] = [];
  const spans = p.valleys.length + 1;
  const w = p.P / spans;
  const y = (u: number) => roofY(p, u);
  for (let q = 0; q < spans; q++) {
    const a = -p.P / 2 + q * w;
    const m = a + w / 2;
    if (style.gable === 'stepped') {
      const n = Math.max(3, Math.round(w / 2 / 1.7));
      const side: P2[] = [];
      for (let i = 0; i < n; i++) {
        // Each step stands clear of the roof at its inner edge.
        const [u0, u1] = [a + ((w / 2) * i) / n, a + ((w / 2) * (i + 1)) / n];
        side.push([u0, y(u1) + 0.5], [u1, y(u1) + 0.5]);
      }
      out.push(...side, ...side.map(([u, h]) => [2 * m - u, h] as P2).reverse());
    } else if (style.gable === 'arched') {
      // Straight shoulders, then a round head over the ridge.
      const f = 0.42;
      const u1 = a + (w / 2) * (1 - f);
      out.push([a, b.h + 0.9], [a + w * 0.07, b.h + 0.9], [a + w * 0.07, y(a + w * 0.07) + over], [u1, y(u1) + over]);
      const R = (w / 2) * f;
      const base = y(u1) + over + 0.6;
      const rise = Math.max(R * 0.5, y(m) + 0.7 - base);
      out.push([u1, base]);
      for (let i = 1; i < 10; i++) {
        const t = Math.PI * (1 - i / 10);
        out.push([m + Math.cos(t) * R, base + Math.sin(t) * rise]);
      }
      const back = a + w;
      out.push([2 * m - u1, base], [2 * m - u1, y(u1) + over], [back - w * 0.07, y(a + w * 0.07) + over], [back - w * 0.07, b.h + 0.9], [back, b.h + 0.9]);
    } else {
      // Shouldered: a stub at each eave, coping along the slope, a block on the ridge.
      const [c, k] = [Math.min(1.3, w * 0.1), Math.min(1.1, w * 0.08)];
      out.push([a, y(a + c) + 0.8], [a + c, y(a + c) + 0.8], [a + c, y(a + c) + over], [m - k, y(m - k) + over], [m - k, y(m) + 1.2], [m + k, y(m) + 1.2], [m + k, y(m - k) + over], [a + w - c, y(a + c) + over], [a + w - c, y(a + c) + 0.8], [a + w, y(a + c) + 0.8]);
    }
  }
  return out;
}

const topAt = (top: P2[], u0: number, u1: number): number => {
  let y = Infinity;
  for (let i = 0; i + 1 < top.length; i++) {
    const [a, b] = [top[i], top[i + 1]];
    if (b[0] <= u0 + 1e-6 || a[0] >= u1 - 1e-6 || b[0] - a[0] < 1e-6) continue;
    const f = (u: number) => a[1] + ((b[1] - a[1]) * (u - a[0])) / (b[0] - a[0]);
    y = Math.min(y, f(Math.max(u0, a[0])), f(Math.min(u1, b[0])));
  }
  return y;
};

function windows(p: SitePlan, w: WallPlan, r: Rng): void {
  const { b, style } = p;
  const storeys = Math.max(1, b.storeys);
  const eave = b.h - (style.look === 'modern' ? 0.6 : 0.35);
  const rows: { y0: number; y1: number; tile: number }[] = [];
  const foot = style.look === 'brick' || style.look === 'ruin' ? 0.9 : Math.max(style.plinth + 0.1, 1);
  const high = eave - style.band - foot;
  const levels = isWorks(b) ? levelsOf(b).filter((l) => l.y > -0.5) : [];
  if (style.lights === 'open') rows.push({ y0: 1.25, y1: eave - 0.5, tile: -1 });
  else if (style.lights === 'high') rows.push({ y0: eave - style.band - 1.9, y1: eave - style.band - 0.1, tile: ST.WORKS });
  else if (style.lights === 'none') void 0;
  else if (levels.length > 1)
    // One row to a floor, whatever `storeys` says: no window may be cut by a floor.
    levels.forEach((l, i) => {
      const last = i === levels.length - 1;
      const top = last ? eave - style.band : l.top - 0.35;
      rows.push({ y0: l.y + (i ? 0.9 : foot), y1: Math.min(top, l.y + 5.6), tile: last ? style.win2 : style.win });
    });
  else if (storeys > 1) {
    const sh = (eave - style.band) / storeys;
    for (let i = 0; i < storeys; i++) rows.push({ y0: Math.max(i * sh, i ? 0 : 0.5), y1: (i + 1) * sh, tile: i === storeys - 1 ? style.win2 : style.win });
  } else if (style.tall) rows.push({ y0: foot + 0.3, y1: eave - style.band - 0.2, tile: style.win });
  else if (high > 1.6) {
    const tall = style.win === ST.ARCH ? style.bay * 1.25 : style.win === ST.WORKS ? 3.6 : style.bay;
    if (high > tall + 3.4) {
      // A tall hall: big windows below, a second row high up.
      rows.push({ y0: foot, y1: foot + tall, tile: style.win });
      const y = eave - style.band;
      rows.push({ y0: Math.max(foot + tall + 0.4, y - Math.min(3.8, tall)), y1: y, tile: style.win2 });
    } else rows.push({ y0: Math.max(foot, eave - style.band - tall), y1: eave - style.band, tile: style.win });
  }
  const blankSide = style.look === 'modern' && w.side !== 0 && r() < 0.6;
  const infill = r();
  for (let i = 0; i + 1 < w.bays.length; i++) {
    const [a, c] = [w.bays[i], w.bays[i + 1]];
    const blank = r() < (style.look === 'steel' ? 0.12 : 0.08) || blankSide;
    for (const row of rows) {
      const glassy = style.win === ST.WORKS || style.win === ST.RIBBON;
      const m = style.win === ST.RIBBON ? 0 : glassy ? 0.35 : 0.15;
      let [u0, u1, y0, y1] = [a + m, c - m, row.y0, row.y1];
      if (row.tile < 0) {
        if (!cutsDoor(b, w.side, u0, u1, y0, y1) && !blank) w.holes.push({ u0: u0 + 0.1, u1: u1 - 0.1, y0, y1: Math.min(y1, topAt(w.roof, u0, u1) - 0.4), door: null });
        continue;
      }
      if (style.narrow && row.tile === ST.WORKS) {
        const k = ((c - a) * (1 - style.narrow)) / 2;
        [u0, u1] = [a + k, c - k];
      }
      if (row.tile === ST.WORKS && !style.tall) y0 = Math.max(y0, y1 - 4.4);
      // A tile is one window: keep its shape within a fifth or so of what was painted.
      const wide = u1 - u0;
      const want = row.tile === ST.WORKS ? y1 - y0 : row.tile === ST.RIBBON ? Math.min(y1 - y0, 4.5) : Math.min(y1 - y0, wide * 1.3);
      if (row.tile !== ST.WORKS) y0 = y1 - want;
      if (y1 - y0 < 1.2 || blank) continue;
      if (row.tile === ST.SEGM && want < wide * 0.72) {
        const k = (wide * (1 - want / (wide * 0.72))) / 2;
        u0 += k;
        u1 -= k;
      }
      if (cutsDoor(b, w.side, u0, u1, y0, y1) || y1 > topAt(w.top, u0, u1) - 0.15 || y1 > topAt(w.roof, u0, u1) + 0.01) continue;
      // Ruins have holes where windows were.
      if (b.look === 'ruin' && r() < 0.42) {
        const k = row.tile === ST.WORKS ? 0 : (u1 - u0) * 0.27;
        w.holes.push({ u0: u0 + k, u1: u1 - k, y0: y0 + (y1 - y0) * 0.14, y1: y1 - (y1 - y0) * 0.16, door: null });
        continue;
      }
      const [nu, nv] = row.tile === ST.WORKS ? [style.narrow ? Math.max(1, Math.round((u1 - u0) / 0.8)) / 5 : Math.max(1, Math.round((u1 - u0) / 4)), Math.max(0.6, Math.round((y1 - y0) / 0.8) / 5)] : [1, 1];
      w.cells.push({ u0, u1, y0, y1, tile: row.tile, nu, nv, recess: row.tile === ST.WORKS ? (style.look === 'concrete' ? 0.28 : 0.14) : 0 });
    }
  }
  void infill;
  if (style.band && b.h > 5) w.band = [eave - style.band + 0.1, eave - 0.05];
}

function columns(p: SitePlan): void {
  const { b, style, P, ts } = p;
  const modern = style.look === 'modern';
  const t = modern ? 0.32 : 0.42;
  const add = (s: number, i: number, h: number) => {
    const [x, , z] = roofPoint(p, s, 0, ts[i]);
    if (inLanes(b, x, z, 0, h, t * 0.75) || atDoor(b, x, z, 0, h, 3, 0)) return;
    if (b.decks.some((k) => k.y0 !== k.y1 && onDeck(k, x, z, t))) return;
    p.columns.push({ x, z, h, t });
  };
  const inset = 0.42 + t / 2;
  for (let i = 1; i < ts.length - 1; i++) {
    if (b.roof === 'saw') {
      // Valley beams run across the building; columns under them, one row or two.
      const rows = P && p.T > 16 ? Math.max(2, Math.round(p.T / 9)) : 0;
      void rows;
    }
    add(-P / 2 + inset, i, b.h);
    add(P / 2 - inset, i, b.h);
    for (const v of p.valleys) if (b.roof !== 'saw' || i % 2 === 0) add(v, i, b.h - 0.5);
  }
  // Where the lane passes through, a big hall's crane runs above it, or not at all.
  const top = Math.max(0, ...lanesOf(b).flatMap((l) => l.top));
  const deck = b.decks.length ? Math.max(...b.decks.map((d) => Math.max(d.y0, d.y1))) + 2.4 : 0;
  const y = b.h - 1.5;
  if ((style.look === 'steel' || b.working) && style.look !== 'modern' && b.roof !== 'saw' && p.valleys.length === 0 && P > 11 && P < 30 && b.h > 6.5 && y - 0.9 > Math.max(top, deck)) p.crane = y;
}

// ------------------------------------------------------------------ what stands inside

/** Kinds of machines and stores by look: name, width along the wall, depth, height, how likely. */
type Kind = [ItemKind, number, number, number, number];
const WORKING: Kind[] = [['furnace', 5.2, 3.4, 5, 2], ['ladle', 3, 3, 3.6, 2], ['mill', 5, 2.4, 2.8, 2], ['coils', 4.6, 2, 2, 2], ['cabinet', 3, 0.8, 2.2, 1], ['plates', 3.6, 2, 1, 1], ['pipes', 5.4, 1.4, 3, 1]];
const IDLE: Kind[] = [['coils', 4.6, 2, 2, 1], ['tub', 2.8, 2.2, 1.9, 2], ['heap', 5.6, 3.4, 2.4, 3], ['cabinet', 3, 0.8, 2.2, 1], ['drums', 2.4, 1.6, 1.8, 1], ['container', 6.1, 2.4, 2.6, 1], ['press', 2.2, 1.8, 3.4, 1]];
const BRICKY: Kind[] = [['lathe', 3.4, 1.4, 1.8, 3], ['press', 2.2, 1.8, 3.4, 2], ['boiler', 5.6, 2.6, 3.2, 1.4], ['flywheel', 4.4, 3.4, 3.8, 1.4], ['crates', 2.6, 1.8, 2.2, 2], ['drums', 2.4, 1.6, 1.8, 1], ['cabinet', 2.4, 0.7, 2.1, 1], ['pipes', 5, 1.2, 3, 1]];
const CONC: Kind[] = [['hopper', 3.6, 3.2, 5.4, 2], ['crates', 2.6, 1.8, 2.2, 2], ['pallets', 3.2, 1.4, 1.6, 2], ['drums', 2.4, 1.6, 1.8, 1], ['boiler', 5.6, 2.6, 3.2, 1], ['tub', 2.8, 2.2, 1.9, 1], ['pipes', 5.4, 1.4, 3, 1]];
const MODERN: Kind[] = [['racks', 6, 1.3, 4.6, 3], ['robot', 3.4, 3, 3, 2], ['conveyor', 6, 1.4, 1.6, 2], ['pallets', 3.2, 1.4, 1.6, 2], ['cabinet', 3, 0.8, 2.2, 1]];
const RUINED: Kind[] = [['rubble', 4.4, 3, 1.2, 3], ['birch', 1.6, 1.6, 6, 3], ['slab', 4, 2.4, 1.4, 2], ['drums', 2.4, 1.6, 1.8, 1], ['press', 2.2, 1.8, 3.4, 1], ['tub', 2.8, 2.2, 1.9, 0.7], ['boiler', 5.6, 2.6, 3.2, 0.7]];

function roll(kinds: Kind[], r: Rng): Kind {
  let q = r() * kinds.reduce((s, k) => s + k[4], 0);
  for (const k of kinds) if ((q -= k[4]) <= 0) return k;
  return kinds[0];
}

/** Whether the crown of a tree `h` m tall at (x, z) keeps off road doors and the ways past them. */
export function crownClear(b: SiteBuilding, x: number, z: number, h: number): boolean {
  for (let k = 0; k < 8; k++) {
    const [px, pz] = [x + Math.cos(k * 0.7854) * h * 0.52, z + Math.sin(k * 0.7854) * h * 0.52];
    if (atDoor(b, px, pz, 0, h, 0, 22, 0.3) || (b.clear ?? []).some((l) => inLane(l, px, pz, 0, h, 0.3))) return false;
  }
  return true;
}

/** Whether a turned box stands clear of lanes, doors, decks, columns and what is there already. */
export function free(p: SitePlan, it: Omit<Item, 'seed' | 'k' | 'solid'>, others: Item[], inside: boolean): boolean {
  const { b } = p;
  const [y0, y1] = [it.y, it.y + it.h];
  const works = inside && isWorks(b);
  const level = works ? levelAt(b, y0) : 0;
  for (const [x, z] of rectPoints(it.x, it.z, it.w, it.d, it.rot)) {
    if (inside && (Math.abs(x) > b.w / 2 - 0.45 || Math.abs(z) > b.d / 2 - 0.45)) return false;
    if (!inside && Math.abs(x) < b.w / 2 - 0.02 && Math.abs(z) < b.d / 2 - 0.02) return false;
    // (Outside no floor lies over a way: all of the height the works asks for is kept free, whatever terrace the way is on.)
    if (inLanes(b, x, z, y0, y1, 0.55) || b.clear?.some((l) => inLane(l, x, z, y0, y1, 0.55))) return false;
    if (inside && takenAt(b, x, z, y0, y1, 0.25)) return false;
    if (works && (overHole(b, level, x, z, 0.5) || nearSpiral(b, x, z, y0, y1, 0.5) || p.shafts?.some((q) => y1 > q.y0 && y0 < q.y1 && Math.abs(x - q.x) < q.w / 2 + 0.3 && Math.abs(z - q.z) < q.d / 2 + 0.3))) return false;
    if (atDoor(b, x, z, y0, y1, inside ? 7 : 0, inside ? 0 : 22, 1.2)) return false;
    if (b.decks.some((k) => onDeck(k, x, z, 0.2) && y1 > Math.min(k.y0, k.y1, deckY(k, z)) - 0.45 && y0 < Math.max(k.y0, k.y1) + 1.2)) return false;
  }
  const R = Math.hypot(it.w, it.d) / 2;
  for (const o of others) {
    if (o.y >= y1 || o.y + o.h <= y0) continue;
    if (Math.hypot(o.x - it.x, o.z - it.z) > R + Math.hypot(o.w, o.d) / 2) continue;
    // Both lie square or along walls here: compare them in the other's frame.
    const [c, s] = [Math.cos(o.rot), Math.sin(o.rot)];
    for (const [x, z] of rectPoints(it.x, it.z, it.w, it.d, it.rot)) {
      const [dx, dz] = [x - o.x, z - o.z];
      if (Math.abs(dx * c - dz * s) < o.w / 2 + 0.15 && Math.abs(dx * s + dz * c) < o.d / 2 + 0.15) return false;
    }
  }
  if (inside) for (const c of p.columns) {
    if (works && ((c.y ?? 0) >= y1 || c.h <= y0)) continue;
    const [dx, dz] = [c.x - it.x, c.z - it.z];
    const [cc, s] = [Math.cos(it.rot), Math.sin(it.rot)];
    if (Math.abs(dx * cc - dz * s) < it.w / 2 + c.t / 2 && Math.abs(dx * s + dz * cc) < it.d / 2 + c.t / 2) return false;
  }
  return true;
}

function insideItems(p: SitePlan, r: Rng): void {
  const { b, style } = p;
  const top = Math.min(b.h, p.crane ? p.crane - 1 : b.h) - 0.3;
  const kinds = b.look === 'ruin' ? RUINED : b.look === 'steel' ? (b.working ? WORKING : IDLE) : b.look === 'brick' ? BRICKY : b.look === 'modern' ? MODERN : CONC;
  const put = (k: ItemKind, x: number, y: number, z: number, rot: number, w: number, h: number, d: number, solid = true) => {
    const it: Item = { k, x, y, z, rot, w, h, d, solid, seed: Math.floor(r() * 1e9) };
    if (!free(p, it, p.inside, true)) return false;
    p.inside.push(it);
    return true;
  };
  // Along the walls, with their backs to them; every so often a gap.
  for (const side of [0, 1, 2, 3] as const) {
    const L = side % 2 ? b.d : b.w;
    const half = (side % 2 ? b.w : b.d) / 2;
    const rot = [Math.PI, -Math.PI / 2, 0, Math.PI / 2][side];
    for (let u = -L / 2 + 1; u < L / 2 - 1; ) {
      const k = roll(kinds, r);
      const step = k[1] + 0.5 + r() * 2.2;
      if (k[3] < top && r() < 0.86) {
        const off = half - 1.05 - k[2] / 2;
        const at = u + k[1] / 2;
        const [x, z] = side === 0 ? [at, off] : side === 2 ? [at, -off] : side === 1 ? [off, at] : [-off, at];
        put(k[0], x, 0, z, rot, k[1], k[3], k[2]);
      }
      u += step;
    }
  }
  // And standing free in wide halls.
  const area = b.w * b.d;
  for (let i = 0; i < Math.min(26, area / 55); i++) {
    const k = roll(kinds, r);
    if (k[3] > top) continue;
    put(k[0], (r() - 0.5) * (b.w - 5), 0, (r() - 0.5) * (b.d - 5), Math.floor(r() * 4) * (Math.PI / 2), k[1], k[3], k[2]);
  }
  // Something on the galleries' far edges.
  for (const k of b.decks) {
    if (k.y0 !== k.y1 || k.y0 < 1 || k.w < 2.5) continue;
    for (let i = 0; i < 3; i++) {
      const [x, z] = [k.x + (r() - 0.5) * (k.w - 1.8), k.z + (r() - 0.5) * (k.d - 1.8)];
      const it: Item = { k: r() < 0.5 ? 'drums' : 'crates', x, y: k.y0, z, rot: 0, w: 1.2, h: 1.1, d: 1.2, solid: true, seed: Math.floor(r() * 1e9) };
      if (!inLanes(b, x, z, it.y, it.y + 2, 1.2) && !p.inside.some((o) => Math.hypot(o.x - x, o.z - z) < 1.8 && Math.abs(o.y - it.y) < 1) && !b.decks.some((q) => q !== k && onDeck(q, x, z, 0.7) && Math.max(q.y0, q.y1) > k.y0 - 0.2)) p.inside.push(it);
    }
  }
  // Flat things on the floor, off the lane: they are only seen.
  if (b.look === 'ruin' || (b.care < 0.5 && b.look !== 'modern'))
    for (let i = 0; i < Math.min(14, area / 60); i++) {
      const [w, d] = [2 + r() * 3.4, 1.6 + r() * 2.4];
      put('puddle', (r() - 0.5) * (b.w - 5), 0, (r() - 0.5) * (b.d - 5), r() * 3, w, 0.02, d, false);
    }
  if (b.look === 'ruin')
    for (let i = 0; i < Math.min(40, area / 22); i++) put('weeds', (r() - 0.5) * (b.w - 2.4), 0, (r() - 0.5) * (b.d - 2.4), r() * 3, 1.6, 0.8, 0.7, false);
  // Lamps under the trusses, in rows, over whatever is below.
  if (b.look !== 'ruin') {
    const rows = Math.max(1, Math.round(p.P / 11));
    for (let i = 0; i + 1 < p.ts.length; i += (p.ts.length > 9 ? 2 : 1) + (b.dim ? 2 : 0))
      for (let q = 0; q < rows; q++) {
        const s = -p.P / 2 + (p.P * (q + 0.5)) / rows;
        const y = Math.min(b.h - 0.9, 9.5);
        const [x, , z] = roofPoint(p, s, 0, (p.ts[i] + p.ts[i + 1]) / 2);
        const torn = p.prof.some((g, j) => s >= Math.min(g.s0, g.s1) - 1e-6 && s <= Math.max(g.s0, g.s1) + 1e-6 && !g.face && p.cells[j][i] >= CELL.HOLE);
        if (!torn && !inLanes(b, x, z, y - 0.6, y + 1, 0.6)) p.lamps.push([x, y, z]);
      }
  } else
    // Nobody lights a ruin, but the rally sets up work lamps on poles by its road, left and right in turn.
    for (const l of lanesOf(b)) {
      let gone = 5;
      let side = 1;
      for (let i = 0; i + 1 < l.pts.length; i++) {
        const [a, c] = [l.pts[i], l.pts[i + 1]];
        const L = Math.hypot(c.x - a.x, c.z - a.z) || 1;
        for (; gone < L; gone += 13) {
          const t = gone / L;
          const o = side * (a.half + (c.half - a.half) * t + 1.1);
          const [x, z] = [a.x + (c.x - a.x) * t + ((c.z - a.z) / L) * o, a.z + (c.z - a.z) * t - ((c.x - a.x) / L) * o];
          const y = a.y + (c.y - a.y) * t + 4.9;
          side = -side;
          if (Math.abs(x) < b.w / 2 - 0.8 && Math.abs(z) < b.d / 2 - 0.8 && y < b.h - 0.5 && !inLanes(b, x, z, 0, y, 0.4)) p.lamps.push([x, y, z]);
        }
        gone -= L;
      }
    }
  if (p.crane) {
    // The bridge stands somewhere off the middle; its hook hangs clear of the lane.
    p.craneAt = p.ts[0] + p.T * (0.2 + 0.6 * r());
  }
  void style;
}

// ------------------------------------------------------------------ what stands outside

function outsideItems(p: SitePlan, r: Rng): void {
  const { b, style } = p;
  if (b.plain) return;
  const modern = b.look === 'modern';
  const put = (k: ItemKind, x: number, y: number, z: number, rot: number, w: number, h: number, d: number, solid = true) => {
    const it: Item = { k, x, y, z, rot, w, h, d, solid, seed: Math.floor(r() * 1e9) };
    if (!free(p, it, p.outside, false)) return false;
    p.outside.push(it);
    return true;
  };
  /** Against the wall of `side` at `u`, reaching `d` out; its front faces away from the wall. */
  const by = (k: ItemKind, side: number, u: number, y: number, w: number, h: number, d: number, solid = true) => {
    const half = (side % 2 ? b.w : b.d) / 2 + d / 2 + 0.03;
    const rot = [0, Math.PI / 2, Math.PI, -Math.PI / 2][side];
    const [x, z] = side === 0 ? [u, half] : side === 2 ? [u, -half] : side === 1 ? [half, u] : [-half, u];
    return put(k, x, y, z, rot, w, h, d, solid);
  };
  const L = (side: number) => (side % 2 ? b.d : b.w);
  const spot = (side: number, w: number) => (r() - 0.5) * Math.max(0, L(side) - w - 1.5);
  const tries = (n: number, f: () => boolean) => {
    for (let i = 0; i < n; i++) if (f()) return true;
    return false;
  };
  const ruin = b.look === 'ruin';
  const big = b.w * b.d > 260;
  // The most telling things first, so that they find room.
  if (big && !modern && !b.type && r() < 0.8) {
    const h = b.h * (1.7 + r() * 0.9) + 5;
    const w = Math.min(4.4, 2 + h * 0.07);
    tries(8, () => by('stack', Math.floor(r() * 4), spot(1, w), 0, w, h, w));
  }
  const lean = b.h > 6 && r() < 0.75 && !ruin;
  if (lean) {
    const h = Math.min(4.6, b.h * 0.52);
    tries(8, () => {
      const side = Math.floor(r() * 4);
      const w = Math.min(L(side) * 0.6, 7 + r() * 10);
      return by('annex', side, spot(side, w), 0, w, h, 4 + r() * 1.6);
    });
  }
  if (!ruin && r() < (modern ? 0.95 : 0.6))
    tries(8, () => {
      const side = Math.floor(r() * 4);
      const n = 2 + Math.floor(r() * 3);
      const w = n * 4.2 + 0.8;
      return w < L(side) - 1 && by('dock', side, spot(side, w), 0, w, 4.9, 2.6);
    });
  if (b.h > 6 && !modern && r() < 0.7) tries(8, () => by('stairs', Math.floor(r() * 4), spot(0, 5), 0, 5, Math.min(b.h - 1, 10), 1.5));
  if (!modern && !ruin && r() < 0.8) for (let i = 0; i < 2; i++) tries(5, () => by('duct', Math.floor(r() * 4), spot(0, 2), 0, 1.5, b.h + 1.4, 1.4));
  if (!modern && r() < 0.6) tries(8, () => by('bridge', Math.floor(r() * 4), spot(0, 3), 0, 2.2, Math.max(4.6, Math.min(b.h - 1.4, 7)), 13));
  if ((b.look === 'steel' || b.look === 'concrete') && r() < 0.7) tries(8, () => by(r() < 0.5 ? 'cyclone' : 'tanks', Math.floor(r() * 4), spot(0, 5), 0, 5, Math.min(9, b.h + 1), 3.2));
  if (modern) {
    tries(6, () => by('canopy', r() < 0.7 ? 0 : 1, spot(0, 9), 0, 8, 3.6, 4));
    for (const side of [0, 1, 2, 3])
      for (let u = -L(side) / 2 + 3; u < L(side) / 2 - 2; u += 7 + r() * 2)
        if (r() < 0.75) {
          const half = (side % 2 ? b.w : b.d) / 2 + 6 + r() * 2;
          const [x, z] = side === 0 ? [u, half] : side === 2 ? [u, -half] : side === 1 ? [half, u] : [-half, u];
          const h = 6 + r() * 2;
          // (Its crown is as wide as it is tall: that keeps off doors and roads as well, not only the trunk.)
          if (!crownClear(b, x, z, h)) r();
          else put('tree', x, 0, z, 0, 1.2, h, 1.2);
        }
  }
  if (ruin) {
    for (let i = 0; i < 9; i++) by('birch', Math.floor(r() * 4), (r() - 0.5) * (L(1) - 2), 0, 3.6, 6 + r() * 4, 2.4 + r() * 4);
    for (let i = 0; i < 6; i++) by('rubble', Math.floor(r() * 4), (r() - 0.5) * (L(1) - 5), 0, 4, 1.1, 2.4);
  }
  if (b.care < 0.6) for (let i = 0; i < 16; i++) by('weeds', Math.floor(r() * 4), (r() - 0.5) * (L(0) - 2), 0, 1.8, 0.9, 0.7, false);
  // Barrels, crates and the like by the wall.
  if (!modern) for (let i = 0; i < 4; i++) by(pick(['drums', 'crates', 'pallets', 'tub'], r()), Math.floor(r() * 4), spot(0, 4), 0, 2.4, 1.7, 1.6);
  void style;
}

// ------------------------------------------------------------------ for the road's side

/** Something a car can hit, in world coordinates: a box turned by `rot`, from y0 to y1. */
export interface SiteSolid {
  x: number;
  z: number;
  rot: number;
  /** Half its width and depth. */
  hw: number;
  hd: number;
  y0: number;
  y1: number;
  kind: 'column' | 'machine' | 'outside' | 'post' | 'rail' | 'wall';
}

/** Posts under decks, where nothing drives below them. */
export function deckPosts(p: SitePlan): Column[] {
  const { b } = p;
  const out: Column[] = [];
  for (const k of b.decks) {
    if (Math.max(k.y0, k.y1) < 0.9) continue;
    const [nx, nz] = [Math.max(1, Math.round(k.w / 5.5)), Math.max(1, Math.round(k.d / 5.5))];
    for (let i = 0; i <= nx; i++)
      for (let j = 0; j <= nz; j++) {
        const x = k.x + (i / nx - 0.5) * (k.w - 0.6);
        const z = k.z + (j / nz - 0.5) * (k.d - 0.6);
        const h = deckY(k, z) - 0.3;
        // They stand on the floor next under the deck.
        const y = isWorks(b) ? levelsOf(b)[levelAt(b, h)].y : 0;
        if (h - y < 0.5 || inLanes(b, x, z, y, h, 0.35) || atDoor(b, x, z, y, h, 3, 3)) continue;
        if (isWorks(b) && (overHole(b, levelAt(b, h), x, z, 0.2) || nearSpiral(b, x, z, y, h, 0.2))) continue;
        if (out.some((c) => Math.hypot(c.x - x, c.z - z) < 1.6) || b.decks.some((q) => q !== k && onDeck(q, x, z) && deckY(q, z) < h - 0.4 && deckY(q, z) > y - 0.5)) continue;
        out.push({ x, z, h, t: 0.3, ...(y ? { y } : {}) });
      }
  }
  return out;
}

/** Edges of decks that carry a railing: ends in the building's frame, heights at both. */
export function deckRails(b: SiteBuilding): { a: [number, number, number]; b: [number, number, number] }[] {
  const out: { a: [number, number, number]; b: [number, number, number] }[] = [];
  for (const k of b.decks) {
    const [x0, x1, z0, z1] = [k.x - k.w / 2 + 0.1, k.x + k.w / 2 - 0.1, k.z - k.d / 2 + 0.1, k.z + k.d / 2 - 0.1];
    const [f, h] = [deckY(k, z1), deckY(k, z0)];
    if (k.rails & 1) out.push({ a: [x0, f, z1], b: [x1, f, z1] });
    if (k.rails & 2) out.push({ a: [x1, h, z0], b: [x1, f, z1] });
    if (k.rails & 4) out.push({ a: [x0, h, z0], b: [x1, h, z0] });
    if (k.rails & 8) out.push({ a: [x0, h, z0], b: [x0, f, z1] });
  }
  return out;
}

/** What stands on legs: only these can be hit, [across, along, half width, half depth] about its middle. */
export const POSTS: Record<string, (i: Item) => [number, number, number, number][]> = {
  coalbridge: (i) => trestles(i).map((v) => [0, v, i.w / 2, 0.35]),
  kilnout: (i) => Array.from({ length: Math.max(2, Math.round(i.w / 11)) + 1 }, (_, k, n = Math.max(2, Math.round(i.w / 11))) => [(k / n - 0.5) * (i.w - 4), 0, 0.9, 1.6]),
};

/** Where the trestles of a sloping conveyor stand, along it from its middle: every ten metres, none where it is at the ground. */
export const trestles = (i: Item): number[] => {
  const n = Math.max(1, Math.round(i.d / 10));
  return Array.from({ length: n }, (_, k) => -i.d / 2 + (i.d * (k + 0.6)) / n);
};

/** Everything of the building a car can reach that is not one of its walls or decks. */
export function siteSolids(b: SiteBuilding): SiteSolid[] {
  if (b.type === 'ferry' || b.type === 'boxhall') return [];
  const p = sitePlan(b);
  const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
  const out: SiteSolid[] = [];
  const put = (x: number, z: number, rot: number, hw: number, hd: number, y0: number, y1: number, kind: SiteSolid['kind']) => out.push({ x: b.x + x * c + z * s, z: b.z - x * s + z * c, rot: b.rot + rot, hw, hd, y0: b.y + y0, y1: b.y + y1, kind });
  for (const q of p.columns) put(q.x, q.z, 0, q.t / 2 + 0.05, q.t / 2 + 0.05, q.y ?? 0, q.h, 'column');
  for (const q of deckPosts(p)) put(q.x, q.z, 0, q.t / 2, q.t / 2, q.y ?? 0, q.h, 'post');
  if (isWorks(b)) {
    for (const q of p.shafts ?? []) put(q.x, q.z, 0, q.w / 2, q.d / 2, q.y0, q.y1, 'wall');
    for (const [x, z, rot, hw, hd, y0, y1] of basementWalls(b)) put(x, z, rot, hw, hd, y0, y1, 'wall');
    for (const [x, z, rot, hw, hd, y0, y1] of spiralSides(b)) put(x, z, rot, hw, hd, y0, y1, 'rail');
  }
  for (const q of [...deckRails(b), ...openingRails(b)]) {
    const [dx, dz] = [q.b[0] - q.a[0], q.b[2] - q.a[2]];
    put((q.a[0] + q.b[0]) / 2, (q.a[2] + q.b[2]) / 2, Math.atan2(dx, dz), 0.06, Math.hypot(dx, dz) / 2, Math.min(q.a[1], q.b[1]), Math.max(q.a[1], q.b[1]) + 1.1, 'rail');
  }
  for (const [list, kind] of [[p.inside, 'machine'], [p.outside, 'outside']] as [Item[], SiteSolid['kind']][])
    for (const i of list) {
      if (!i.solid) continue;
      if (POSTS[i.k]) {
        for (const [u, v, hw, hd] of POSTS[i.k](i)) put(i.x + Math.cos(i.rot) * u + Math.sin(i.rot) * v, i.z - Math.sin(i.rot) * u + Math.cos(i.rot) * v, i.rot, hw, hd, i.y, i.y + i.h, kind);
        continue;
      }
      if (i.k === 'bridge') {
        // Only its far post stands on the ground.
        const m = i.d / 2 - 0.9;
        put(i.x + Math.sin(i.rot) * m, i.z + Math.cos(i.rot) * m, i.rot, 0.9, 0.7, 0, i.h, kind);
      } else if (i.k === 'canopy') {
        for (const sd of [-1, 1]) put(i.x + Math.cos(i.rot) * sd * (i.w / 2 - 0.3) + Math.sin(i.rot) * (i.d / 2 - 0.3), i.z - Math.sin(i.rot) * sd * (i.w / 2 - 0.3) + Math.cos(i.rot) * (i.d / 2 - 0.3), i.rot, 0.12, 0.12, 0, i.h, kind);
      } else if (i.k === 'birch' || i.k === 'tree') put(i.x, i.z, i.rot, 0.22, 0.22, i.y, i.y + i.h * 0.8, kind);
      else put(i.x, i.z, i.rot, i.w / 2, i.d / 2, i.y, i.y + i.h, kind);
    }
  return out;
}

/** A lane in rows about `step` metres apart: the spot, sideways there, and how wide it is. */
export function laneRows(pts: SiteLane['pts'], step: number): { x: number; y: number; z: number; nx: number; nz: number; half: number; road?: number }[] {
  const out: ReturnType<typeof laneRows> = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, c] = [pts[i], pts[i + 1]];
    const n = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.z - a.z) / step));
    for (let k = i ? 1 : 0; k <= n; k++) {
      const t = k / n;
      // Sideways at a joint: halfway between the two legs.
      const [f, g] = [pts[Math.max(0, k === 0 ? i - 1 : i)], pts[Math.min(pts.length - 1, k === n ? i + 2 : i + 1)]];
      const l = Math.hypot(g.x - f.x, g.z - f.z) || 1;
      out.push({ x: a.x + (c.x - a.x) * t, y: a.y + (c.y - a.y) * t, z: a.z + (c.z - a.z) * t, nx: (g.z - f.z) / l, nz: -(g.x - f.x) / l, half: a.half + (c.half - a.half) * t, ...(a.road !== undefined ? { road: a.road + ((c.road ?? a.road) - a.road) * t } : {}) });
    }
  }
  return out;
}
