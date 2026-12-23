// The town kit's meshes (WP3a): draws what fabric.ts lays out, for both
// families, one stretch of road at a time. Plinths and retaining walls under
// every plot, buildings (full detail in the front row, plain blocks behind),
// yards, car parks, gardens, fields and fences, poles, connectors (wires,
// pipes, conveyors, walkways, gantries, overpasses, arcades, steps), side
// streets, and instanced parked cars and street furniture.
//
// Everything of a stretch is merged into three GB meshes (lit, windows,
// metal) and at most four instanced meshes: 7 draw calls a stretch.
//
// Style hooks: `buildTown(ctx, road, hooks)` takes a `Partial<TownHooks>`.
// WP3 (industry) and WP4 (Japan) pass their own `building`, `prop`, `pole`,
// `link`... and keep the rest of the kit. A hook draws into the kit's `GB`
// builders and returns nothing; the data (layouts, colliders) stays in
// townKit.ts so the car hits what is drawn.

import { streetLines } from './roadLines';
import * as THREE from 'three';
import { knockable, LooseList, looseProp, looseWire } from './looseProps';
import { vendingMachine } from './nipponFixtures';
import { leaning } from './cityCars';
import { drawCar, pickCar } from './parkedCars';
import { SURF, surfaceAtlas } from './atlas';
import type { Biome, Family } from './biomes';
import type { End, Fabric, FabricRoad, Link, Plot, Pole, Street } from './fabric';
import { beam, rope } from './highlandMesh';
import type { P3 } from './highlandMesh';
import { fbm, stream } from './noise';
import { Drape, onGround, ROAD_LIFT } from './ground';
import { ROAD_LOOK, type RoadKind } from './features';
import type { DV, HeightSource } from './ground';
import * as T from './textures';
import { JUNCTION_FLARE, STREET_BAND } from './townGround';
import { retroMaterial } from './retro';
import { settings } from './settings';
import type { Built, SetRoad, StretchCtx } from './setpieces';
import { GB, paletteFor } from './structures';
import { frontage } from './townFront';
import {
  carStance,
  GATE_W,
  STOREY,
  crossedByRoad,
  fabricHalf,
  layoutPlot,
  linkSupports,
  lotCars,
  placeSlots,
  streetEnd,
  streetLevel,
  streetEndAt,
  streetMouth,
  toWorld,
  townLog,
  townSurface,
  flightBox,
  BUND_H,
  CLOSE_AT,
  STREET_END_D,
  STREET_WALK,
} from './townKit';
import { kerbRuns, sideStreet } from './streetMesh';
import type { BuildingPart, GateBox, Placed, PlotLayout, PropPart } from './townKit';

const MESH_SALT = 0x6d1c4a35;
const WIN_SALT = 0x71b3e5c9;
const LINK_SALT = 0x2f7a9d13;

type Palette = ReturnType<typeof paletteFor>;

/** What a hook draws into, and what it may want to know. */
export interface Kit {
  /** Lit, opaque things (atlas surfaces). */
  gb: GB;
  /** Window glass: unlit, so lit windows glow at night. */
  win: GB;
  /** Shiny metal: pipes, tanks, sheet roofs. */
  metal: GB;
  b: Biome;
  fam: Family;
  pal: Palette;
  night: boolean;
  road: FabricRoad;
  ground(x: number, z: number): number;
  /** A typical half width of the road here (for keeping posts off it). */
  halfNear: number;
  /** The stretch's roll of numbers (do not rely on its order across kit versions). */
  rng: () => number;
  /** The stretch's plots by id (town-layout-2; not set by every caller). */
  plots?: Map<number, Plot>;
  /** Town-layout-2: side streets, aprons and lanes in the road's own tarmac, draped on the ground. */
  tar?: Drape;
  /** Town-layout-2: the stretch's fabric, and the gates placed so far (`gateClear`). */
  fabric?: Fabric;
  gates?: GateBox[];
  /** Town-layout-2: paint on the tarmac (drawn over it). */
  paint?: GB;
  /** Town-layout-4: what the street being drawn is made of: the road's own surface at its mouth where
   *  the road changes surface (`roadKindAt`), else (null) the landscape's road. */
  surface?: RoadKind | null;
  /** The drapes of those other surfaces. */
  tars?: Map<RoadKind, Drape>;
  /** What the car can knock over, drawn into the merged meshes (looseProps.ts). */
  loose?: LooseList;
}

/** The road's tarmac look (as stageMesh/endlessMesh draw it) for the town's streets, by landscape. */
const tarMats = new Map<string, THREE.Material>();
function tarmacMaterial(b: Biome): THREE.Material {
  // (Town-layout-4: the landscape's own road, whatever it is made of.)
  const kind = b.roadKind;
  const sheen = Math.max((b.wet ?? 0) * 0.5, b.ice ? 0.12 : 0, 0.05);
  const key = `${b.seed}:${kind}:${Math.round(sheen * 40)}`;
  let m = tarMats.get(key);
  if (!m) {
    // (A few landscapes at a time: a new stage brings its own.)
    if (tarMats.size > 6) tarMats.delete(tarMats.keys().next().value!);
    m = onGround(retroMaterial({ map: T.roadTexture(b.seed + 1, kind), texGain: 1.65, roadEdge: true, reflect: sheen, spec: sheen * 1.4 + 0.1, gloss: 40 }), 3);
    tarMats.set(key, m);
  }
  return m;
}

/** A changed surface's look, as stageMesh.ts `kindMat` makes it. */
function kindMaterial(b: Biome, kind: RoadKind): THREE.Material {
  const key = `${b.seed}:k:${kind}:${Math.round((b.wet ?? 0) * 40)}`;
  let m = tarMats.get(key);
  if (!m) {
    if (tarMats.size > 6) tarMats.delete(tarMats.keys().next().value!);
    const paved = kind === 'tarmac';
    const wet = (b.wet ?? 0) * (paved ? 0.5 : 0.3);
    m = onGround(retroMaterial({ map: T.roadTexture(b.seed + 3, ROAD_LOOK[kind].texture), texGain: 1.65, roadEdge: true, reflect: Math.max(wet, paved ? 0.05 : 0.0001), spec: wet * 1.4 + (paved ? 0.12 : 0.0001), gloss: 40 }), 3);
    tarMats.set(key, m);
  }
  return m;
}

/** V1: paints the pictures of a stage's road surfaces before the start (a tenth of a second each, else on first sight). */
export function readySurfaces(b: Biome, kinds: Iterable<RoadKind>): void {
  tarmacMaterial(b);
  for (const kind of new Set(kinds)) kindMaterial(b, kind);
}

/** The road's colour at (x, z), as the road ribbon paints a paved stretch of it. */
function tarmacColour(b: Biome, x: number, z: number, out: THREE.Color): THREE.Color {
  const n = fbm(x / 12, z / 12, b.seed + 11, 2) * 0.5 + 0.5;
  out.setHex(b.roadColor).lerp(TMP_C.setHex(b.roadColor2), n);
  if ((b.leaves ?? 0) > 0) out.lerp(TMP_C.setHex(b.season === 'autumn' ? 0xa0582a : 0xd8c8a0), (b.leaves ?? 0) * 0.45 * smooth(0.05, 0.5, fbm(x / 5, z / 5, b.seed + 17, 2)) * 0.6);
  return out;
}
const TMP_C = new THREE.Color();
const TMP_D = new THREE.Color();
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The drape a street is laid into, and a vertex of it (`uu` across -1..1, `vv` metres along). */
function tarmacPen(k: Kit): { tar: Drape; dv: (x: number, z: number, uu: number, vv: number) => DV } | null {
  if (!k.tar) return null;
  const kind = k.surface ?? null;
  let tar = k.tar;
  if (kind) {
    k.tars ??= new Map();
    let t = k.tars.get(kind);
    if (!t) k.tars.set(kind, (t = new Drape(k.road as unknown as HeightSource, ROAD_LIFT + 0.01, [3, 2], 0.018)));
    tar = t;
  }
  const dv = (x: number, z: number, uu: number, vv: number): DV => {
    if (kind) {
      // As the road ribbon paints a changed surface.
      const n = fbm(x / 12, z / 12, k.b.seed + 11, 2) * 0.5 + 0.5;
      const dim = k.b.road.grip < 0.75 ? 0.82 : 1;
      TMP_D.setHex(ROAD_LOOK[kind].color).lerp(TMP_C.setHex(ROAD_LOOK[kind].color2), n).multiplyScalar(dim);
    } else tarmacColour(k.b, x, z, TMP_D);
    return { x, z, a: [TMP_D.r, TMP_D.g, TMP_D.b, 0.5 + 0.28 * Math.max(-1, Math.min(1, uu)), vv / 18] };
  };
  return { tar, dv };
}

/** V1: one triangle of tarmac on the ground, facing up. */
export function tarmacTri(k: Kit, a: { x: number; z: number; u: number; v: number }, b: typeof a, c: typeof a): void {
  const pen = tarmacPen(k);
  if (!pen) return;
  const [A, B, C] = [a, b, c].map((p) => pen.dv(p.x, p.z, p.u, p.v));
  if ((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) >= 0) pen.tar.tri(A, B, C);
  else pen.tar.tri(A, C, B);
}

/**
 * A quad of tarmac lying on the ground: corners a, b along one edge (across it), c, d
 * opposite them (a to c is along it). `u`: the two edges across, -1..1; `v`: metres along.
 */
export function tarmacQuad(k: Kit, a: V3, b: V3, c: V3, d: V3, u: [number, number], v: [number, number]): void {
  const pen = tarmacPen(k);
  if (!pen) return;
  const tar = pen.tar;
  const dv = (p: V3, uu: number, vv: number): DV => pen.dv(p[0], p[2], uu, vv);
  const A = dv(a, u[0], v[0]);
  const Bv = dv(b, u[1], v[0]);
  const C = dv(c, u[0], v[1]);
  const D = dv(d, u[1], v[1]);
  // Facing up, whichever way round the corners came.
  const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) >= 0;
  if (up) {
    tar.tri(A, Bv, C);
    tar.tri(Bv, D, C);
  } else {
    tar.tri(Bv, A, D);
    tar.tri(A, C, D);
  }
}

/** The pieces a style can replace. The defaults are the generic kit. */
export interface TownHooks {
  /** Plinth / retaining wall and the plot's surface. */
  pad(k: Kit, p: Plot, lay: PlotLayout): void;
  /** One building of a plot: `full` in the front row (windows, doors), a plain block behind. */
  building(k: Kit, p: Plot, b: BuildingPart, full: boolean): void;
  prop(k: Kit, p: Plot, q: PropPart): void;
  fence(k: Kit, p: Plot, lay: PlotLayout): void;
  pole(k: Kit, pole: Pole): void;
  /** A line's last pole's stay wire, drawn apart so it can go slack. */
  stay?(k: Kit, pole: Pole): void;
  /** A connector; the kit's own drawers are in `LINKS`. */
  link(k: Kit, l: Link): void;
  street(k: Kit, s: Street): void;
}

export const mul = (hex: number, k: number) => new THREE.Color(hex).multiplyScalar(k).getHex();
export const hashOf = (x: number, z: number) => ((Math.round(x * 7) * 73856093) ^ (Math.round(z * 7) * 19349663)) >>> 0;

// ------------------------------------------------------------------ small shapes

export type V3 = [number, number, number];

/** An oriented box between two base-centre points: `w` wide (level, across), `h` tall. */
export function obox(gb: GB, a: P3, b: P3, w: number, h: number, hex: number, top = hex): void {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l = Math.hypot(dx, dz) || 1;
  const sx = (-dz / l) * (w / 2);
  const sz = (dx / l) * (w / 2);
  const P = (p: P3, s: number, up: number): V3 => [p.x + sx * s, p.y + up, p.z + sz * s];
  gb.quadW(P(a, -1, h), P(b, -1, h), P(b, 1, h), P(a, 1, h), top);
  gb.quadW(P(a, -1, 0), P(a, 1, 0), P(b, 1, 0), P(b, -1, 0), hex, 0.6);
  gb.quadW(P(a, 1, 0), P(b, 1, 0), P(b, 1, h), P(a, 1, h), hex, 0.92);
  gb.quadW(P(b, -1, 0), P(a, -1, 0), P(a, -1, h), P(b, -1, h), hex, 0.88);
}

/** A hexagonal tube between two points. */
export function tube(gb: GB, a: P3, b: P3, r: number, hex: number, seg = 6): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const l = Math.hypot(dx, dy, dz) || 1;
  // A vector across the tube: (axis × up), or x when it stands upright.
  let ux = -dz;
  const uy = 0;
  let uz = dx;
  let ul = Math.hypot(ux, uz);
  if (ul < 1e-3) {
    ux = 1;
    uz = 0;
    ul = 1;
  }
  ux /= ul;
  uz /= ul;
  // Second across vector: axis × u.
  const vx = (dy / l) * uz - (dz / l) * uy;
  const vy = (dz / l) * ux - (dx / l) * uz;
  const vz = (dx / l) * uy - (dy / l) * ux;
  const ring = (p: P3, k: number): V3 => {
    const t = (k / seg) * Math.PI * 2;
    const c = Math.cos(t) * r;
    const s = Math.sin(t) * r;
    return [p.x + ux * c + vx * s, p.y + uy * c + vy * s, p.z + uz * c + vz * s];
  };
  for (let k = 0; k < seg; k++) gb.quadW(ring(a, k), ring(a, k + 1), ring(b, k + 1), ring(b, k), hex, 0.82 + 0.18 * Math.cos(((k + 0.5) / seg) * Math.PI * 2 - 0.8));
}

/** A post from `y0` up to `y1`. */
export function post(gb: GB, x: number, z: number, y0: number, y1: number, w: number, hex: number): void {
  gb.at(x, 0, z, 0);
  gb.box(0, (y0 + y1) / 2, 0, w, y1 - y0, w, hex);
}

const pt = (e: End): P3 => ({ x: e.x, y: e.y, z: e.z });

// ------------------------------------------------------------------ pads

const SOIL = 0x7a6c54;

function topOf(k: Kit, p: Plot): { surf: number; hex: number } {
  const jp = k.fam === 'japan';
  switch (p.kind) {
    case 'building':
      return { surf: SURF.CONCRETE, hex: jp ? 0x8e8a7c : 0x8a8884 };
    case 'compound':
    case 'yard':
      return { surf: SURF.GRAIN, hex: jp ? 0x9a9078 : 0x84796a };
    case 'parking':
      return { surf: SURF.CONCRETE, hex: 0x46474c };
    case 'garden':
      return { surf: SURF.GRAIN, hex: mul(k.b.grassColor, 0.95) };
    case 'field':
      return { surf: SURF.GRAIN, hex: mul(k.b.fieldColor, 0.9) };
    default:
      return { surf: SURF.GRAIN, hex: SOIL };
  }
}

function pad(k: Kit, p: Plot, lay: PlotLayout): void {
  const { gb } = k;
  const jp = k.fam === 'japan';
  const down = p.drop + 0.7;
  const stone = jp ? 0x8a867c : 0x9a9892;
  gb.at(p.x, p.y, p.z, p.rot);
  gb.surf = jp ? SURF.DRYSTONE : SURF.CONCRETE;
  gb.box(0, -down / 2, 0, p.w, down, p.d, stone, stone);
  const t = topOf(k, p);
  gb.surf = t.surf as typeof SURF.GRAIN;
  const hw = p.w / 2;
  const hd = p.d / 2;
  gb.quad([-hw, 0.03, hd], [hw, 0.03, hd], [hw, 0.03, -hd], [-hw, 0.03, -hd], t.hex);
  // Kerb round a low pad; a coping and buttresses on a retaining wall.
  gb.surf = jp ? SURF.DRYSTONE : SURF.CONCRETE;
  const rim = lay.wall ? 0.28 : 0.14;
  const rw = lay.wall ? 0.5 : 0.28;
  const rimHex = mul(stone, 1.12);
  if (p.gateAt === undefined) gb.box(0, rim / 2, hd - rw / 2 + 0.05, p.w + 0.1, rim, rw, rimHex);
  gb.box(0, rim / 2, -hd + rw / 2 - 0.05, p.w + 0.1, rim, rw, rimHex);
  gb.box(hw - rw / 2 + 0.05, rim / 2, 0, rw, rim, p.d - 2 * rw, rimHex);
  gb.box(-hw + rw / 2 - 0.05, rim / 2, 0, rw, rim, p.d - 2 * rw, rimHex);
  if (lay.wall && !jp) {
    // Concrete buttresses down the road face.
    for (let x = -hw + 2.5; x < hw - 1; x += 6) gb.box(x, -down / 2 + 0.1, hd + 0.18, 0.6, down, 0.36, mul(stone, 0.92));
  }
  // (A konbini's lot paints its own bays: nipponMesh.ts.)
  if (p.kind === 'parking' && !lay.buildings.some((q) => q.jp === 'konbini')) {
    gb.surf = SURF.CONCRETE;
    const bays = Math.floor((p.w - 2) / 2.7);
    const rows = p.d >= 12 ? [p.d / 2 - 3.2, -p.d / 2 + 3.2] : [0];
    for (const lz of rows) for (let b = 0; b <= bays; b++) gb.box((b - bays / 2) * 2.7, 0.05, lz, 0.1, 0.02, 4.8, 0xd8d8d0);
  }
  if (p.kind === 'field') {
    // A bund round it and furrows across it.
    gb.surf = SURF.GRAIN;
    const bund = mul(k.b.groundColor, 0.8);
    gb.box(0, 0.18, hd - 0.25, p.w, 0.36, 0.5, bund);
    gb.box(0, 0.18, -hd + 0.25, p.w, 0.36, 0.5, bund);
    gb.box(hw - 0.25, 0.18, 0, 0.5, 0.36, p.d, bund);
    gb.box(-hw + 0.25, 0.18, 0, 0.5, 0.36, p.d, bund);
    const n = Math.max(3, Math.floor(p.w / 1.6));
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * (p.w - 1.2);
      gb.quad([x - 0.38, 0.12, hd - 0.6], [x + 0.38, 0.12, hd - 0.6], [x + 0.38, 0.12, -hd + 0.6], [x - 0.38, 0.12, -hd + 0.6], i % 2 ? k.b.fieldColor : k.b.fieldColor2);
    }
  }
}

// ------------------------------------------------------------------ buildings

function pickWall(k: Kit, bp: BuildingPart): { wall: number; surf: number; sheet: boolean } {
  const r = stream(bp.seed, MESH_SALT);
  const pal = k.pal;
  // Big industrial sheds are often clad in sheet metal.
  if (k.fam === 'industrial' && bp.w > 20 && r() < 0.45) return { wall: [0x7a8288, 0x8a8e8a, 0x6a7a84, 0x9a8a6a][Math.floor(r() * 4)], surf: SURF.METAL, sheet: true };
  return { wall: pal.walls[Math.floor(r() * pal.walls.length)], surf: pal.wallSurf, sheet: false };
}

function hipRoof(gb: GB, w: number, d: number, h: number, pitch: number, over: number, hex: number): void {
  const ow = w / 2 + over;
  const od = d / 2 + over;
  const rh = (Math.min(w, d) / 2 + over) * pitch;
  const ye = h - over * pitch * 0.35;
  const ry = h + rh;
  const L = Math.abs(w - d) / 2;
  const E00: V3 = [-ow, ye, -od];
  const E10: V3 = [ow, ye, -od];
  const E11: V3 = [ow, ye, od];
  const E01: V3 = [-ow, ye, od];
  if (w >= d) {
    const R0: V3 = [-L, ry, 0];
    const R1: V3 = [L, ry, 0];
    gb.quad(E01, E11, R1, R0, hex);
    gb.quad(E10, E00, R0, R1, hex, 0.84);
    gb.tri(E00, E01, R0, hex, 0.92);
    gb.tri(E11, E10, R1, hex, 0.92);
  } else {
    const R0: V3 = [0, ry, -L];
    const R1: V3 = [0, ry, L];
    gb.quad(E00, E01, R1, R0, hex, 0.92);
    gb.quad(E11, E10, R0, R1, hex, 0.86);
    gb.tri(E01, E11, R1, hex);
    gb.tri(E10, E00, R0, hex, 0.84);
  }
}

function sawRoof(gb: GB, win: GB, w: number, d: number, h: number, wall: number, roof: number, night: boolean): void {
  const n = Math.max(2, Math.round(w / 6));
  const tw = w / n;
  const rise = Math.min(2.6, tw * 0.4);
  for (let t = 0; t < n; t++) {
    const x0 = -w / 2 + t * tw;
    const x1 = x0 + tw;
    gb.quad([x0, h, -d / 2], [x0, h, d / 2], [x1, h + rise, d / 2], [x1, h + rise, -d / 2], roof);
    // The glazed face of the tooth.
    win.quad([x1 + 0.02, h + rise, d / 2], [x1 + 0.02, h + rise, -d / 2], [x1 + 0.02, h + 0.05, -d / 2], [x1 + 0.02, h + 0.05, d / 2], night ? 0x6a5a40 : 0x34424e);
    gb.tri([x0, h, d / 2], [x1, h, d / 2], [x1, h + rise, d / 2], wall, 0.95);
    gb.tri([x1, h, -d / 2], [x0, h, -d / 2], [x1, h + rise, -d / 2], wall, 0.9);
  }
}

/** Windows on one face of a block ('z': the front and back, 'x': the ends). */
function faceWindows(k: Kit, face: 'z' | 'x', sgn: number, half: number, span: number, h: number, rw: () => number, doorAt: number | null, sill: number): void {
  const { gb, win, night, fam } = k;
  const jp = fam === 'japan';
  const gap = jp ? 2.5 : 3.1;
  const ww = jp ? 1.1 : 1.3;
  const wh = jp ? 1.15 : 1.6;
  const n = Math.max(1, Math.floor((span - 1) / gap));
  const storeys = Math.max(1, Math.round(h / STOREY));
  const lit = () => (night ? (rw() < 0.65 ? 0xffd27a : 0x3a3a40) : 0x28323e);
  const put = (a: number, y: number, ew: number, eh: number, off: number, g: GB, hex: number) => {
    if (face === 'z') g.quad([a - ew / 2, y - eh / 2, sgn * (half + off)], [a + ew / 2, y - eh / 2, sgn * (half + off)], [a + ew / 2, y + eh / 2, sgn * (half + off)], [a - ew / 2, y + eh / 2, sgn * (half + off)], hex);
    else g.quad([sgn * (half + off), y - eh / 2, a - ew / 2], [sgn * (half + off), y - eh / 2, a + ew / 2], [sgn * (half + off), y + eh / 2, a + ew / 2], [sgn * (half + off), y + eh / 2, a - ew / 2], hex);
  };
  gb.surf = SURF.GRAIN;
  win.surf = SURF.GLASS;
  for (let s = 0; s < storeys; s++) {
    const y = s * STOREY + (s === 0 ? 1.9 : 1.8);
    if (y + wh / 2 > h - 0.2) break;
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * (span / n);
      if (s === 0 && doorAt !== null && Math.abs(a - doorAt) < 1.5) continue;
      put(a, y, ww + 0.22, wh + 0.22, 0.015, gb, sill);
      put(a, y, ww, wh, 0.03, win, lit());
    }
  }
}

function building(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  const { gb, win, pal, fam, night } = k;
  const jp = fam === 'japan';
  const r = stream(bp.seed, MESH_SALT);
  const rw = stream(bp.seed, WIN_SALT);
  const { wall, surf, sheet } = pickWall(k, bp);
  const winter = k.b.groundKind === 'snow';
  const roofCol = winter ? 0xeef2f6 : sheet ? mul(wall, 0.85) : pal.roof;
  const roofSurf = winter ? SURF.SNOW : sheet ? SURF.METAL : pal.roofSurf;
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  const { w, d, h } = bp;
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  win.at(c.x, p.y + 0.03, c.z, p.rot);
  // Walls on a darker base course.
  gb.surf = surf as typeof SURF.GRAIN;
  gb.box(0, h / 2, 0, w, h, d, wall);
  gb.surf = SURF.CONCRETE;
  gb.box(0, 0.3, 0, w + 0.12, 0.6, d + 0.12, mul(pal.stone, 0.8));
  // Roof.
  const pitch = bw(bp) ? 0.24 : pal.pitch;
  gb.surf = roofSurf as typeof SURF.GRAIN;
  const trim = pal.trim;
  switch (bp.roof) {
    case 'flat':
      gb.surf = SURF.CONCRETE;
      gb.box(0, h + 0.25, 0, w + 0.14, 0.5, d + 0.14, mul(wall, 0.9), mul(0x6a6c6e, 1));
      if (full) {
        // Roof furniture: vents and a unit or two.
        gb.surf = SURF.METAL;
        const nv = 1 + Math.floor(r() * 3);
        for (let i = 0; i < nv; i++) gb.box((r() - 0.5) * (w - 3), h + 0.9, (r() - 0.5) * (d - 3), 1.2 + r(), 0.8, 1.2 + r() * 0.6, 0x8a8e92);
      }
      break;
    case 'saw':
      sawRoof(gb, win, w, d, h, wall, roofCol, night);
      break;
    case 'hip':
      hipRoof(gb, w, d, h, jp ? 0.42 : pitch, jp ? 0.75 : 0.4, roofCol);
      if (full && jp) {
        // Ridge cap.
        gb.surf = SURF.TILES;
        const L = Math.abs(w - d) / 2;
        const rh = (Math.min(w, d) / 2 + 0.75) * 0.42;
        if (w >= d) gb.box(0, h + rh + 0.08, 0, 2 * L + 0.4, 0.2, 0.3, mul(roofCol, 0.8));
        else gb.box(0, h + rh + 0.08, 0, 0.3, 0.2, 2 * L + 0.4, mul(roofCol, 0.8));
      }
      break;
    default:
      gb.roof(w, d, h, pitch, pal.over, roofCol, wall, full ? { roof: roofSurf, gable: surf as typeof SURF.GRAIN, fascia: trim, ridge: mul(roofCol, 0.8) } : undefined);
  }
  if (!full) {
    // A few windows lit in the dark are all a back row needs.
    if (night) {
      win.surf = SURF.GLASS;
      const nlit = 2 + Math.floor(rw() * 3);
      for (let i = 0; i < nlit; i++) {
        const a = (rw() - 0.5) * (w - 2);
        const y = 1.8 + Math.floor(rw() * Math.max(1, Math.round(h / STOREY))) * STOREY;
        if (y + 0.6 > h) continue;
        win.quad([a - 0.55, y - 0.6, d / 2 + 0.03], [a + 0.55, y - 0.6, d / 2 + 0.03], [a + 0.55, y + 0.6, d / 2 + 0.03], [a - 0.55, y + 0.6, d / 2 + 0.03], 0xffd27a);
      }
    }
    return;
  }
  // ---- full detail: windows, door, cornice, pilasters
  gb.surf = SURF.CONCRETE;
  const tall = h > 5.2 && w > 16 && Math.round(h / STOREY) <= 2 && !jp;
  gb.box(0, h - 0.12, 0, w + 0.2, 0.28, d + 0.2, mul(trim, 0.9));
  const doorX = Math.max(-w / 2 + 1.6, Math.min(w / 2 - 1.6, (r() - 0.5) * (w - 4)));
  if (tall) {
    // A hall: a high band of windows and a big roller door.
    win.surf = SURF.GLASS;
    const n = Math.max(2, Math.floor(w / 4));
    for (let s = -1; s <= 1; s += 2)
      for (let i = 0; i < n; i++) {
        const a = (i - (n - 1) / 2) * (w / n);
        const y = h - 1.2;
        win.quad([a - 1.4, y - 0.5, s * (d / 2 + 0.03)], [a + 1.4, y - 0.5, s * (d / 2 + 0.03)], [a + 1.4, y + 0.5, s * (d / 2 + 0.03)], [a - 1.4, y + 0.5, s * (d / 2 + 0.03)], night ? (rw() < 0.5 ? 0xffd27a : 0x3a3a40) : 0x28323e);
      }
    gb.surf = SURF.METAL;
    gb.box(doorX, 1.9, d / 2 + 0.06, 3.8, 3.8, 0.12, 0x5a6066);
    gb.box(doorX, 4.0, d / 2 + 0.1, 4.2, 0.2, 0.2, trim);
  } else {
    faceWindows(k, 'z', 1, d / 2, w, h, rw, doorX, trim);
    faceWindows(k, 'z', -1, d / 2, w, h, rw, null, trim);
    gb.surf = SURF.BOARDS;
    gb.box(doorX, 1.05, d / 2 + 0.06, 1.3, 2.1, 0.1, pal.wood);
    gb.surf = SURF.CONCRETE;
    gb.box(doorX, 0.1, d / 2 + 0.4, 1.9, 0.2, 0.8, mul(pal.stone, 1.1));
    if (jp && Math.round(h / STOREY) >= 2 && r() < 0.6) {
      // An awning over the shop door.
      gb.surf = SURF.METAL;
      gb.box(doorX, 2.7, d / 2 + 0.55, Math.min(w - 1, 3.6), 0.1, 1.1, [0x2a6a8a, 0x8a2a2a, 0x3a6a4a, 0xd8d0b8][Math.floor(r() * 4)]);
    }
  }
  if (d > 6) {
    faceWindows(k, 'x', 1, w / 2, d, h, rw, null, trim);
    faceWindows(k, 'x', -1, w / 2, d, h, rw, null, trim);
  }
  // Pilasters on a long industrial front, a gutter and downpipes on the others.
  if (!jp && w > 12) {
    gb.surf = SURF.BRICK;
    for (let x = -w / 2 + 3; x < w / 2 - 1; x += 5) gb.box(x, h / 2, d / 2 + 0.1, 0.5, h, 0.22, mul(wall, 0.88));
  }
  gb.surf = SURF.STEEL;
  for (const sx of [-1, 1]) gb.box(sx * (w / 2 - 0.15), h / 2, d / 2 + 0.1, 0.1, h, 0.1, 0x4a4c50);
  // Chimney on a pitched roof.
  if (bp.roof === 'gable' && !tall && r() < 0.5) {
    gb.surf = SURF.BRICK;
    gb.box(w * 0.28, h + 1.2 + Math.min(w, d) * pitch * 0.3, -d * 0.12, 0.7, 2.2, 0.7, 0x8a4a3a);
  }
}

/** Whether a block is a wide, low-pitched industrial shed. */
function bw(bp: BuildingPart): boolean {
  return bp.w > 20;
}

// ------------------------------------------------------------------ props

const CONTAINER = [0x8a3a2a, 0x2a5a8a, 0xc0a030, 0x3a6a4a, 0x7a7a7a, 0xa04a1a];

function prop(k: Kit, p: Plot, q: PropPart): void {
  const { gb, metal } = k;
  const r = stream(q.seed, MESH_SALT);
  const c = toWorld(p.x, p.z, p.rot, q.lx, q.lz);
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  metal.at(c.x, p.y + 0.03, c.z, p.rot);
  switch (q.kind) {
    case 'container': {
      const hex = CONTAINER[Math.floor(r() * CONTAINER.length)];
      const units = Math.max(1, Math.round(q.h / 2.6));
      metal.surf = SURF.METAL;
      for (let u = 0; u < units; u++) {
        const col = u === 0 ? hex : CONTAINER[Math.floor(r() * CONTAINER.length)];
        metal.box(0, 1.3 + u * 2.6, 0, q.w, 2.6, q.d, col);
        // Corrugation ribs on the long sides.
        gb.surf = SURF.STEEL;
        const long = q.w >= q.d;
        for (let i = -2; i <= 2; i++) {
          if (long) gb.box(i * (q.w / 5), 1.3 + u * 2.6, q.d / 2 + 0.03, 0.08, 2.4, 0.04, mul(col, 0.75));
          else gb.box(q.w / 2 + 0.03, 1.3 + u * 2.6, i * (q.d / 5), 0.04, 2.4, 0.08, mul(col, 0.75));
        }
      }
      break;
    }
    case 'crate': {
      gb.surf = SURF.TIMBER;
      const stack = Math.max(1, Math.round(q.h / 1.1));
      for (let s = 0; s < stack; s++) gb.box((r() - 0.5) * 0.2, 0.55 + s * 1.1, (r() - 0.5) * 0.2, q.w - s * 0.2, 1.1, q.d - s * 0.2, mul(0x8a6a44, 0.85 + r() * 0.3));
      break;
    }
    case 'pallet':
      gb.surf = SURF.TIMBER;
      gb.box(0, 0.08, 0, q.w, 0.16, q.d, 0x9a7a54);
      gb.box(0, 0.5, 0, q.w - 0.2, 0.7, q.d - 0.2, mul(0xc0b090, 0.8 + r() * 0.3));
      break;
    case 'wood':
      gb.surf = SURF.TIMBER;
      for (let s = 0; s < 3; s++) gb.box(0, 0.25 + s * 0.4, 0, q.w - s * 0.3, 0.4, q.d, mul(0x8a6a44, 0.8 + r() * 0.3));
      break;
    case 'barrel':
      metal.surf = SURF.METAL;
      for (const [bx, bz] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) metal.cylinder(bx, bz, 0.3, 0, 0.95, [0x3a5a8a, 0xa03a2a, 0x4a6a4a][Math.floor(r() * 3)], 0, 0, 8);
      break;
    case 'tank':
      metal.surf = SURF.METAL;
      metal.cylinder(0, 0, q.w / 2, 0, q.h, 0xb4b8bc, q.w * 0.18, 0x9aa0a6, 12);
      gb.surf = SURF.STEEL;
      for (let ry = 1.5; ry < q.h; ry += 1.8) gb.cylinder(0, 0, q.w / 2 + 0.05, ry, ry + 0.12, 0x8a9096, 0, 0x8a9096, 12);
      break;
    case 'pile': {
      // A heap: a few overlapping cones, earth or scrap.
      gb.surf = SURF.GRAIN;
      const hex = k.fam === 'japan' ? 0x8a7a5e : [0x6a5a4a, 0x7a4a2a, 0x5a5a5e][Math.floor(r() * 3)];
      for (let i = 0; i < 3; i++) gb.cylinder((r() - 0.5) * q.w * 0.35, (r() - 0.5) * q.d * 0.35, q.w * (0.28 + r() * 0.12), 0, 0.2, mul(hex, 0.8 + r() * 0.4), q.h * (0.55 + r() * 0.45), mul(hex, 0.7 + r() * 0.5), 7);
      break;
    }
    case 'shrub': {
      gb.surf = SURF.GRAIN;
      const leaf = k.b.leafColor;
      gb.cylinder(0, 0, q.w / 2, 0, q.h * 0.55, mul(leaf, 0.85), q.h * 0.55, leaf, 7);
      break;
    }
    case 'tree': {
      gb.surf = SURF.TIMBER;
      gb.box(0, q.h * 0.25, 0, 0.35, q.h * 0.5, 0.35, 0x5a4634);
      gb.surf = SURF.GRAIN;
      gb.cylinder(0, 0, 1.9, q.h * 0.38, q.h * 0.62, mul(k.b.leafColor, 0.9), q.h * 0.42, k.b.leafColor2 ?? k.b.leafColor, 8);
      break;
    }
    default:
      gb.surf = SURF.CONCRETE;
      for (let i = 0; i < 3; i++) gb.box((r() - 0.5) * q.w, 0.2 + r() * 0.15, (r() - 0.5) * q.d, 0.6 + r() * 0.8, 0.4 + r() * 0.4, 0.5 + r() * 0.7, mul(0x8a8680, 0.7 + r() * 0.5));
  }
}

// ------------------------------------------------------------------ fences

function fence(k: Kit, p: Plot, lay: PlotLayout): void {
  if (lay.fence === 'none') return;
  const { gb, pal } = k;
  const jp = k.fam === 'japan';
  const fz = p.d / 2 - 0.3;
  const h = lay.fenceH;
  const c = toWorld(p.x, p.z, p.rot, 0, fz);
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  const run = (x0: number, x1: number) => {
    const len = x1 - x0;
    if (len < 0.4) return;
    const mid = (x0 + x1) / 2;
    switch (lay.fence) {
      case 'wall':
        gb.surf = jp ? SURF.DRYSTONE : SURF.CONCRETE;
        gb.box(mid, h / 2, 0, len, h, 0.28, jp ? 0x8a867c : 0x9a9892);
        gb.box(mid, h + 0.05, 0, len + 0.1, 0.1, 0.4, 0xb0aca2);
        break;
      case 'hedge':
        gb.surf = SURF.GRAIN;
        gb.box(mid, h / 2, 0, len, h, 0.7, mul(k.b.leafColor, 0.7));
        break;
      default: {
        // Posts, a top rail and a mid rail, and wire between.
        gb.surf = SURF.STEEL;
        const n = Math.max(1, Math.round(len / 3));
        for (let i = 0; i <= n; i++) gb.box(x0 + (i / n) * len, h / 2, 0, 0.1, h, 0.1, 0x5a5c60);
        gb.box(mid, h - 0.05, 0, len, 0.06, 0.06, 0x6a6c70);
        gb.box(mid, h * 0.5, 0, len, 0.04, 0.04, 0x7a7c80);
        gb.box(mid, 0.2, 0, len, 0.04, 0.04, 0x7a7c80);
        void pal;
      }
    }
  };
  if (lay.gate === null) run(-p.w / 2, p.w / 2);
  else {
    run(-p.w / 2, lay.gate - GATE_W / 2);
    run(lay.gate + GATE_W / 2, p.w / 2);
    // Gate posts and a sliding leaf folded back against the fence.
    gb.surf = jp ? SURF.TIMBER : SURF.STEEL;
    for (const s of [-1, 1]) gb.box(lay.gate + (s * GATE_W) / 2, (h + 0.4) / 2, 0, 0.26, h + 0.4, 0.26, jp ? 0x6a4a34 : 0x4a4c50);
    // (V1: beside the opening, not across half of it.)
    if (!jp) gb.box(lay.gate - GATE_W / 2 - 1.2, h / 2, -0.2, 2.2, h - 0.2, 0.06, 0x6a7078);
  }
}

// ------------------------------------------------------------------ poles

function pole(k: Kit, pl: Pole): void {
  const { gb, win, road, night } = k;
  const jp = k.fam === 'japan';
  // Which way the road lies from the pole.
  const rx = road.dzs[pl.i] * pl.side;
  const rz = -road.dxs[pl.i] * pl.side;
  const yaw = Math.atan2(rx, rz);
  gb.at(pl.x, pl.y, pl.z, yaw);
  win.at(pl.x, pl.y, pl.z, yaw);
  if (jp) {
    gb.surf = SURF.CONCRETE;
    gb.cylinder(0, 0, 0.15, -0.3, 8.4, 0x8a8880, 0, 0, 6);
    gb.surf = SURF.TIMBER;
    gb.box(0, 7.55, 0, 1.9, 0.12, 0.12, 0x5a4634);
    gb.box(0, 6.8, 0, 1.4, 0.1, 0.1, 0x5a4634);
    gb.surf = SURF.METAL;
    if (hashOf(pl.x, pl.z) % 3 === 0) gb.cylinder(0.45, 0, 0.3, 5.7, 6.5, 0x7a8086, 0, 0, 8);
  } else {
    gb.surf = SURF.STEEL;
    gb.cylinder(0, 0, 0.1, -0.3, 6.8, 0x4a4c50, 0, 0, 6);
    gb.box(0, 6.8, 0.8, 0.1, 0.1, 1.6, 0x4a4c50);
    gb.box(0, 6.7, 1.55, 0.35, 0.14, 0.7, 0x5a5c60);
    win.surf = SURF.GLASS;
    win.box(0, 6.6, 1.55, 0.3, 0.08, 0.55, night ? 0xffe2a0 : 0x8a8c90);
  }
}

// ------------------------------------------------------------------ connectors

const PIPE = [0x8a8a8e, 0xb08a30, 0x6a8a9a, 0xa04a30];

/** Posts (steel or concrete) from the ground to the underside of a link. */
function supports(k: Kit, l: Link, w: number, hex: number): void {
  for (const s of linkSupports(l, k.road, k.halfNear)) {
    const g = k.ground(s.x, s.z);
    post(k.gb, s.x, s.z, g - 0.4, s.y, w, hex);
    // A crosshead under the load.
    const dx = l.b.x - l.a.x;
    const dz = l.b.z - l.a.z;
    const yaw = Math.atan2(dx, dz);
    k.gb.at(s.x, s.y - 0.15, s.z, yaw);
    k.gb.box(0, 0, 0, w * 3.4, 0.3, w * 1.6, hex);
  }
}

const LINKS: Record<Link['kind'], (k: Kit, l: Link) => void> = {
  wires(k, l) {
    const a = pt(l.a);
    const b = pt(l.b);
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    let sag = Math.min(1.2, Math.max(0.1, len * 0.025));
    if (l.over !== undefined) sag = Math.max(0, Math.min(sag, Math.min(a.y, b.y) - l.over - 0.1));
    k.gb.surf = SURF.STEEL;
    rope(k.gb, a, b, sag, 0.09, 0x18181a, Math.min(10, Math.max(3, Math.ceil(len / 4))));
  },
  pipe(k, l) {
    const r = stream(hashOf(l.a.x, l.a.z), LINK_SALT);
    const hex = PIPE[Math.floor(r() * PIPE.length)];
    const a = pt(l.a);
    const b = pt(l.b);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const ln = Math.hypot(dx, dz) || 1;
    const n = l.over !== undefined ? 3 : 2;
    k.metal.surf = SURF.METAL;
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * 0.75;
      const off = { x: (-dz / ln) * o, z: (dx / ln) * o };
      tube(k.metal, { x: a.x + off.x, y: a.y + (i === 1 ? 0.5 : 0) + 0.2, z: a.z + off.z }, { x: b.x + off.x, y: b.y + (i === 1 ? 0.5 : 0) + 0.2, z: b.z + off.z }, i === 1 ? 0.22 : 0.3, i === 0 ? hex : PIPE[(Math.floor(r() * 4) + i) % 4]);
    }
    supports(k, l, 0.22, 0x5a5c60);
  },
  conveyor(k, l) {
    const a = pt(l.a);
    const b = pt(l.b);
    k.metal.surf = SURF.METAL;
    obox(k.metal, a, b, 1.6, 1.2, 0x7a8890, 0x8a9498);
    k.gb.surf = SURF.STEEL;
    // Trusses under it, and a rail along each side.
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const ln = Math.hypot(dx, dz) || 1;
    for (const s of [-1, 1]) beam(k.gb, { x: a.x + (-dz / ln) * s * 0.85, y: a.y + 1.3, z: a.z + (dx / ln) * s * 0.85 }, { x: b.x + (-dz / ln) * s * 0.85, y: b.y + 1.3, z: b.z + (dx / ln) * s * 0.85 }, 0.08, 0x4a4c50);
    supports(k, l, 0.3, 0x5a5c60);
  },
  walkway(k, l) {
    const a = pt(l.a);
    const b = pt(l.b);
    const h = 2.7;
    k.gb.surf = SURF.CONCRETE;
    obox(k.gb, a, b, 2.4, h, 0x8a8e92, 0x6a6e72);
    // A band of glass down both sides.
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const ln = Math.hypot(dx, dz) || 1;
    k.win.surf = SURF.GLASS;
    const gl = k.night ? 0xffd27a : 0x28323e;
    for (const s of [-1, 1]) {
      const ox = (-dz / ln) * s * 1.21;
      const oz = (dx / ln) * s * 1.21;
      const f = 0.12;
      k.win.quadW([a.x + dx * f + ox, a.y + 0.9, a.z + dz * f + oz], [b.x - dx * f + ox, b.y + 0.9, b.z - dz * f + oz], [b.x - dx * f + ox, b.y + 2.1, b.z - dz * f + oz], [a.x + dx * f + ox, a.y + 2.1, a.z + dz * f + oz], gl);
    }
    supports(k, l, 0.35, 0x6a6e72);
  },
  gantry(k, l) {
    const a = pt(l.a);
    const b = pt(l.b);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const ln = Math.hypot(dx, dz) || 1;
    const nx = -dz / ln;
    const nz = dx / ln;
    k.gb.surf = SURF.STEEL;
    obox(k.gb, a, b, 2.2, 0.25, 0x5a5e62);
    // Two trusses: chords above and below, diagonals between.
    const steps = Math.max(2, Math.round(ln / 2.4));
    for (const s of [-1, 1]) {
      const q = (t: number, up: number): P3 => ({ x: a.x + dx * t + nx * s * 1.05, y: a.y + (b.y - a.y) * t + up, z: a.z + dz * t + nz * s * 1.05 });
      beam(k.gb, q(0, 1.7), q(1, 1.7), 0.14, 0x6a6e72);
      beam(k.gb, q(0, 0.1), q(1, 0.1), 0.14, 0x6a6e72);
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps;
        const t1 = (i + 1) / steps;
        if (i % 2 === 0) beam(k.gb, q(t0, 0.1), q(t1, 1.7), 0.09, 0x7a7e82);
        else beam(k.gb, q(t0, 1.7), q(t1, 0.1), 0.09, 0x7a7e82);
      }
    }
    // The belt it carries, under a cover.
    k.metal.surf = SURF.METAL;
    obox(k.metal, { x: a.x, y: a.y + 0.25, z: a.z }, { x: b.x, y: b.y + 0.25, z: b.z }, 1.1, 0.8, 0x8a9498, 0x9aa4a8);
    supports(k, l, 0.4, 0x5a5e62);
  },
  overpass(k, l) {
    const a = pt(l.a);
    const b = pt(l.b);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const ln = Math.hypot(dx, dz) || 1;
    const nx = -dz / ln;
    const nz = dx / ln;
    k.gb.surf = SURF.STEEL;
    obox(k.gb, a, b, 1.9, 0.35, 0x6a6e72, 0x7a7e82);
    // Railings: posts, a top rail and a mid rail, both sides.
    const n = Math.max(2, Math.round(ln / 1.6));
    for (const s of [-1, 1]) {
      const q = (t: number, up: number): P3 => ({ x: a.x + dx * t + nx * s * 0.92, y: a.y + (b.y - a.y) * t + up, z: a.z + dz * t + nz * s * 0.92 });
      beam(k.gb, q(0, 1.1), q(1, 1.1), 0.07, 0x8a8e92);
      beam(k.gb, q(0, 0.6), q(1, 0.6), 0.05, 0x8a8e92);
      for (let i = 0; i <= n; i++) beam(k.gb, q(i / n, 0.3), q(i / n, 1.1), 0.06, 0x8a8e92);
    }
    supports(k, l, 0.4, 0x7a7e82);
  },
  arcade(k, l) {
    // A covered shopping street over the road: a pitched roof of ribs and panels, wide along the road.
    const a = pt(l.a);
    const b = pt(l.b);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const ln = Math.hypot(dx, dz) || 1;
    const ax = dx / ln;
    const az = dz / ln;
    // Along the road: across the link.
    const nx = -az;
    const nz = ax;
    const W = 7;
    const H = 1.7;
    const ribs = Math.max(3, Math.round(W / 2.3));
    k.gb.surf = SURF.STEEL;
    const Pn = (t: number, s: number, up: number): V3 => [a.x + dx * t + nx * s, a.y + (b.y - a.y) * t + up, a.z + dz * t + nz * s];
    // Floor of the structure: two side girders under the eaves.
    for (const s of [-1, 1]) obox(k.gb, { x: a.x + nx * s * (W / 2), y: a.y, z: a.z + nz * s * (W / 2) }, { x: b.x + nx * s * (W / 2), y: b.y, z: b.z + nz * s * (W / 2) }, 0.4, 0.5, 0x7a7e82);
    // Roof panels (a shallow gable along the link), ribs every 2.3 m.
    k.win.surf = SURF.GLASS;
    const panel = k.night ? 0xb0a070 : 0x9ab0c0;
    for (let t = 0; t < 2; t++) {
      const s0 = t === 0 ? -W / 2 : 0;
      const s1 = t === 0 ? 0 : W / 2;
      const y0 = t === 0 ? 0.5 : 0.5 + H;
      const y1 = t === 0 ? 0.5 + H : 0.5;
      k.win.quadW(Pn(0, s0, y0), Pn(1, s0, y0), Pn(1, s1, y1), Pn(0, s1, y1), panel);
    }
    for (let i = 0; i <= ribs; i++) {
      const s = -W / 2 + (i / ribs) * W;
      const up = 0.5 + H * (1 - Math.abs(s) / (W / 2));
      beam(k.gb, { x: a.x + nx * s, y: a.y + (b.y - a.y) * 0 + up, z: a.z + nz * s }, { x: b.x + nx * s, y: b.y + up, z: b.z + nz * s }, 0.09, 0x6a6e72);
    }
    const along = Math.max(2, Math.round(ln / 2.6));
    for (let i = 0; i <= along; i++) beam(k.gb, { x: a.x + dx * (i / along) - nx * W / 2, y: a.y + (b.y - a.y) * (i / along) + 0.5, z: a.z + dz * (i / along) - nz * W / 2 }, { x: a.x + dx * (i / along), y: a.y + (b.y - a.y) * (i / along) + 0.5 + H, z: a.z + dz * (i / along) }, 0.07, 0x6a6e72);
    for (let i = 0; i <= along; i++) beam(k.gb, { x: a.x + dx * (i / along), y: a.y + (b.y - a.y) * (i / along) + 0.5 + H, z: a.z + dz * (i / along) }, { x: a.x + dx * (i / along) + nx * W / 2, y: a.y + (b.y - a.y) * (i / along) + 0.5, z: a.z + dz * (i / along) + nz * W / 2 }, 0.07, 0x6a6e72);
    // Paper lanterns hanging from the ribs.
    k.win.surf = SURF.GLASS;
    const lit = k.night ? 0xff9a50 : 0xd8402a;
    for (let i = 1; i < along; i += 2) {
      const t = i / along;
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      const py = a.y + (b.y - a.y) * t + 0.5 + H;
      k.win.box(px, py - 0.5, pz, 0.35, 0.5, 0.35, lit);
    }
    supports(k, l, 0.4, 0x7a7e82);
  },
  steps(k, l) {
    // A flight between two levels, on its own stringers.
    // (Town-layout-4: an end on a paddy lands on its bund.)
    const onBund = (e: End): P3 => ({ ...pt(e), y: e.y + (e.plot !== undefined && k.plots?.get(e.plot)?.kind === 'field' ? BUND_H : 0) });
    let a = onBund(l.a);
    let b = onBund(l.b);
    if (a.y > b.y) [a, b] = [b, a];
    const dy = b.y - a.y;
    if (dy < 0.4) return;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const ln = Math.hypot(dx, dz) || 1;
    const nx = (-dz / ln) * 0.85;
    const nz = (dx / ln) * 0.85;
    const n = Math.max(3, Math.ceil(dy / 0.19));
    const jp = k.fam === 'japan';
    const hex = jp ? 0x8a867c : 0x9a9892;
    k.gb.surf = jp ? SURF.DRYSTONE : SURF.CONCRETE;
    // (Town-layout-4: the sides go down to what is under them, the lower pad or the ground, so the
    // flight never stands on its stringers in the air.)
    const plots = k.plots ? [...k.plots.values()] : [];
    const under = (t: number, s: number) => {
      const x = a.x + dx * t + nx * s;
      const z = a.z + dz * t + nz * s;
      return Math.min(a.y, townSurface(plots, k.road, x, z)) - 0.15;
    };
    const sides: { x: number; z: number; y: number }[] = [];
    for (let i = 0; i < n; i++) {
      const t0 = i / n;
      const t1 = (i + 1) / n;
      const y1 = a.y + dy * t1;
      const P = (t: number, s: number, y: number): V3 => [a.x + dx * t + nx * s, y, a.z + dz * t + nz * s];
      k.gb.quadW(P(t0, -1, y1), P(t0, 1, y1), P(t1, 1, y1), P(t1, -1, y1), hex);
      k.gb.quadW(P(t0, -1, a.y + dy * t0), P(t0, 1, a.y + dy * t0), P(t0, 1, y1), P(t0, -1, y1), hex, 0.82);
      for (const s of [-1, 1]) {
        const b0 = Math.min(y1 - 0.3, under(t0, s));
        const b1 = Math.min(y1 - 0.3, under(t1, s));
        k.gb.quadW(P(t0, s, b0), P(t1, s, b1), P(t1, s, y1), P(t0, s, y1), hex, 0.9);
        if (townLog.on) sides.push({ x: a.x + dx * t0 + nx * s, z: a.z + dz * t0 + nz * s, y: b0 }, { x: a.x + dx * t1 + nx * s, z: a.z + dz * t1 + nz * s, y: b1 });
      }
    }
    if (townLog.on) {
      const lo = a.y > b.y ? l.b : l.a;
      const hi = a.y > b.y ? l.a : l.b;
      townLog.flights.push({
        kind: 'link',
        foot: { x: a.x, z: a.z, ax: nx, az: nz, y: a.y, bottom: a.y - 0.15 },
        top: { x: b.x, z: b.z, ax: nx, az: nz, y: b.y, bottom: b.y - 0.3 },
        sides,
        footPlot: lo.plot,
        topPlot: hi.plot,
      });
      townLog.things.push({ kind: 'flight', box: flightBox(a, b, 0.9), plots: [lo.plot ?? -1, hi.plot ?? -1] });
    }
    // Handrails.
    k.gb.surf = SURF.STEEL;
    for (const s of [-1, 1]) beam(k.gb, { x: a.x + nx * s * 1.05, y: a.y + 0.95, z: a.z + nz * s * 1.05 }, { x: b.x + nx * s * 1.05, y: b.y + 0.95, z: b.z + nz * s * 1.05 }, 0.06, 0x6a6e72);
  },
};

// ------------------------------------------------------------------ side streets

function street(k: Kit, s: Street): void {
  if (s.run?.drop) return;
  k.surface = (k.road as { roadKindAt?(i: number): RoadKind | null }).roadKindAt?.(s.i) ?? null;
  try {
    streetOn(k, s);
  } finally {
    k.surface = null;
  }
}

function streetOn(k: Kit, s: Street): void {
  const { gb, road } = k;
  const jp = k.fam === 'japan';
  const dx = s.x1 - s.x0;
  const dz = s.z1 - s.z0;
  const len = streetEndAt(s);
  const L = Math.hypot(dx, dz) || 1;
  const ux = dx / L;
  const uz = dz / L;
  const nx = -uz;
  const nz = ux;
  const walk = jp ? 0x9a968c : 0x8e8c88;
  const W = s.half;
  const P = W + STREET_WALK;
  const B = P + 0.6;
  const Bw = P + STREET_BAND;
  // Town-layout-2: its planned level (townGround.ts); the ground under it is set to that level.
  const mouth = streetMouth(s, road);
  const end = len - STREET_END_D + 0.5;
  const lvl = (t: number) => streetLevel(s, road, t, mouth) - 0.03;
  const at = (t: number, off: number, lift = 0): V3 => [s.x0 + ux * t + nx * off, lvl(t) + 0.04 + lift, s.z0 + uz * t + nz * off];
  const G = (x: number, z: number) => road.heightAt(x, z);
  // The carriageway: the road's own tarmac, draped on the ground (from the road's edge, with the apron).
  // Old-town: off a stone street its first metres are the same stone, to a straight granite band.
  const stoneIn = (road as { pavedAt?(i: number): boolean }).pavedAt?.(s.i) ? Math.min(STONE_IN, Math.max(0, end - mouth - JUNCTION_FLARE - 4)) : 0;
  const t0s = mouth + JUNCTION_FLARE + stoneIn;
  const ts: number[] = [];
  for (let t = t0s; t < end; t += 2) ts.push(t);
  ts.push(end);
  for (let i = 0; i + 1 < ts.length; i++) {
    const t0 = ts[i];
    const t1 = ts[i + 1];
    const offs = [-W, -W / 2, 0, W / 2, W];
    for (let c = 0; c + 1 < offs.length; c++) tarmacQuad(k, at(t0, offs[c]), at(t0, offs[c + 1]), at(t1, offs[c]), at(t1, offs[c + 1]), [offs[c] / W, offs[c + 1] / W], [t0, t1]);
  }
  if (stoneIn > 0) {
    const offs = [-W, -W / 2, 0, W / 2, W];
    const tt = [mouth + JUNCTION_FLARE, mouth + JUNCTION_FLARE + stoneIn / 2, t0s - 0.5, t0s];
    for (let i = 0; i + 1 < tt.length; i++)
      for (let c = 0; c + 1 < offs.length; c++) stoneQuad(k, at(tt[i], offs[c], STONE_UP), at(tt[i], offs[c + 1], STONE_UP), at(tt[i + 1], offs[c + 1], STONE_UP), at(tt[i + 1], offs[c], STONE_UP), i === tt.length - 2 ? STONE_BAND : STONE_PAVE);
  }
  gb.at(0, 0, 0, 0);
  gb.surf = SURF.CONCRETE;
  // (Pavements all along, the stone part included.)
  const ks: number[] = [];
  for (let t = mouth + JUNCTION_FLARE; t < end; t += 2) ks.push(t);
  ks.push(end);
  for (let i = 0; i + 1 < ks.length; i++) {
    const t0 = ks[i];
    const t1 = ks[i + 1];
    for (const sgn of [-1, 1]) {
      // Kerb and pavement (a kerb's height over the street), out to the street's retaining walls.
      const h = 0.14;
      gb.quadW(at(t0, sgn * W, h), at(t1, sgn * W, h), at(t1, sgn * B, h), at(t0, sgn * B, h), walk);
      gb.quadW(at(t0, sgn * W, h), at(t1, sgn * W, h), at(t1, sgn * W, -0.06), at(t0, sgn * W, -0.06), mul(walk, 1.15), 0.9);
      // The land beyond the level ground: a wall up to it (cut) or down to it (fill), with a parapet over a drop.
      const a = at(t0, sgn * Bw, 0.02);
      const b = at(t1, sgn * Bw, 0.02);
      const oa = at(t0, sgn * (Bw + 3));
      const ob = at(t1, sgn * (Bw + 3));
      const ga = G(oa[0], oa[2]);
      const gbb = G(ob[0], ob[2]);
      gb.surf = jp ? SURF.DRYSTONE : SURF.CONCRETE;
      const stone = jp ? 0x8a867c : 0x9a9892;
      if (ga > a[1] + 0.25 || gbb > b[1] + 0.25) {
        // Cut: the face toward the street, up to the land above.
        gb.quadW([a[0], Math.max(ga, a[1]) + 0.15, a[2]], [b[0], Math.max(gbb, b[1]) + 0.15, b[2]], b, a, stone, 0.85);
        gb.quadW(a, b, [b[0], Math.max(gbb, b[1]) + 0.15, b[2]], [a[0], Math.max(ga, a[1]) + 0.15, a[2]], stone, 0.85);
      }
      if (ga < a[1] - 0.3 || gbb < b[1] - 0.3) {
        // Fill: the wall down to the land below, and a low parapet along its top.
        gb.quadW(a, b, [b[0], Math.min(gbb, b[1]) - 0.3, b[2]], [a[0], Math.min(ga, a[1]) - 0.3, a[2]], stone, 0.85);
        gb.quadW([a[0], Math.min(ga, a[1]) - 0.3, a[2]], [b[0], Math.min(gbb, b[1]) - 0.3, b[2]], b, a, stone, 0.85);
        if (a[1] - ga > 0.9 || b[1] - gbb > 0.9) {
          const pa = at(t0, sgn * (Bw - 0.3), 0.02);
          const pb = at(t1, sgn * (Bw - 0.3), 0.02);
          const top = 0.75;
          gb.quadW([pa[0], pa[1] + top, pa[2]], [pb[0], pb[1] + top, pb[2]], pb, pa, mul(stone, 1.05), 0.9);
          gb.quadW(pa, pb, [pb[0], pb[1] + top, pb[2]], [pa[0], pa[1] + top, pa[2]], mul(stone, 1.05), 0.9);
          gb.quadW([pa[0], pa[1] + top, pa[2]], [pb[0], pb[1] + top, pb[2]], [b[0], b[1] + top, b[2]], [a[0], a[1] + top, a[2]], mul(stone, 1.15), 0.9);
        }
      }
      gb.surf = SURF.CONCRETE;
    }
  }
  const run = end - t0s;
  // Lines on paved streets only, as on the road (and from where the stone stops).
  if ((k.surface ?? k.b.roadKind) === 'tarmac') streetLines(k.paint ?? gb, (t, off) => at(t0s + t * run, off, 0.01), run, W, jp);
  // The junction: an apron from the road's edge, flared round both corners.
  junction(k, s, mouth, at, stoneIn > 0);
  // The rally's closure a few metres in: barrier boards on trestles, cones, tape.
  closure(k, at(mouth + CLOSE_AT, 0), ux, uz, W);
  // The end: a building across it (Japan: nipponLanes.ts puts a house there).
  if (jp) return;
  const kind = streetEnd(s, k.fam);
  const te = len - STREET_END_D / 2;
  const e = at(te, 0);
  const yaw = Math.atan2(ux, uz);
  const hs = hashOf(s.x1, s.z1);
  const span = P * 2 + 2;
  const brick = [0x7a3a2c, 0x8a5a3c, 0x6a6a6e, 0x9a8a6a][hs % 4];
  gb.at(e[0], e[1] - 0.03, e[2], yaw);
  const h = 5 + (hs % 3);
  gb.surf = kind === 'shed' && hs % 2 ? SURF.METAL : SURF.BRICK;
  gb.box(0, h / 2 - 0.4, 0, span, h + 0.8, STREET_END_D - 1, brick);
  gb.surf = SURF.METAL;
  gb.roof(span, STREET_END_D - 1, h + 0.4, 0.3, 0.3, 0x5a5e64, brick);
  if (kind === 'shed') {
    // A roller door onto the street, a small door beside it.
    gb.surf = SURF.STEEL;
    gb.box(0, 1.9, -(STREET_END_D - 1) / 2 - 0.05, 4.2, 3.8, 0.08, 0x8a9096);
    gb.box(P - 0.4, 1.05, -(STREET_END_D - 1) / 2 - 0.05, 1, 2.1, 0.08, 0x4a5a6a);
  } else {
    // The works gate in a wall across the street, the shed behind it.
    gb.surf = SURF.BRICK;
    gb.box(0, 1.3, -STREET_END_D / 2 + 0.3, span, 2.6, 0.4, mul(brick, 0.9));
    gb.surf = SURF.STEEL;
    gb.box(0, 1.2, -STREET_END_D / 2 + 0.05, 4.6, 2.4, 0.12, 0x5a6068);
    for (const sgn of [-1, 1]) gb.box(sgn * 2.5, 1.4, -STREET_END_D / 2 + 0.05, 0.3, 2.8, 0.3, 0x4a4c50);
  }
}

/** The apron where a side street meets the road: from the road's edge to the street, flared round
 *  both corners, in the road's own tarmac on the ground set to it (townGround.ts). */
function junction(k: Kit, s: Street, mouth: number, at: (t: number, off: number, lift?: number) => V3, stone = false): void {
  const { gb, road } = k;
  const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1;
  const ux = (s.x1 - s.x0) / len;
  const uz = (s.z1 - s.z0) / len;
  const nx = -uz;
  const nz = ux;
  const W = s.half;
  const P = W + STREET_WALK;
  const offs = [-P - JUNCTION_FLARE, -P, -W, -W / 2, 0, W / 2, W, P, P + JUNCTION_FLARE];
  const n = offs.length - 1;
  const R = 4;
  // Rows from the road's edge (r = 0) to the street (r = R); each point pulled onto the road's edge at r = 0.
  const rows: V3[][] = [];
  for (let r = 0; r <= R; r++) {
    const row: V3[] = [];
    const t = mouth + (JUNCTION_FLARE * r) / R;
    for (const o of offs) {
      const w = Math.sign(o) * Math.min(Math.abs(o), W + (P + JUNCTION_FLARE - W) * (1 - r / R));
      let x = s.x0 + ux * t + nx * w;
      let z = s.z0 + uz * t + nz * w;
      const j = road.nearestIndex(x, z);
      if (j >= 0) {
        // Not into the road: start a little inside its edge so the two meet without a gap.
        const d = road.distanceToRoad(x, z) - (road.halfAt(j) - 0.4);
        if (d < 0 || r === 0) {
          const cx = road.xs[j];
          const cz = road.zs[j];
          const l = Math.hypot(x - cx, z - cz) || 1;
          x -= ((x - cx) / l) * d;
          z -= ((z - cz) / l) * d;
        }
      }
      row.push([x, 0, z]);
    }
    rows.push(row);
  }
  for (let r = 0; r < R; r++)
    for (let c = 0; c < n; c++) {
      const u0 = offs[c] / (P + JUNCTION_FLARE);
      const u1 = offs[c + 1] / (P + JUNCTION_FLARE);
      if (stone) {
        // (Old-town: the apron in the street's stone, on the ground under it.)
        const g = (p: V3): V3 => [p[0], road.heightAt(p[0], p[2]) + STONE_UP + 0.03, p[2]];
        stoneQuad(k, g(rows[r][c]), g(rows[r][c + 1]), g(rows[r + 1][c + 1]), g(rows[r + 1][c]), STONE_PAVE);
      } else tarmacQuad(k, rows[r][c], rows[r][c + 1], rows[r + 1][c], rows[r + 1][c + 1], [u0, u1], [mouth + r, mouth + r + 1]);
    }
  void gb;
}

/** Old-town: how far a side street off a stone street stays stone (m), and its look. */
const STONE_IN = 6;
const STONE_UP = 0.012;
const STONE_LIFT = 0.05;
const STONE_PAVE = 0x9e998e;
const STONE_BAND = 0x5e5a54;

/** A level quad of the old quarters' flagstones (the world-laid stone texture), facing up. */
function stoneQuad(k: Kit, a: V3, b: V3, c: V3, d: V3, hex: number): void {
  // (With the road paint: drawn over the road's verge, which is laid over the ground.)
  const gb = k.paint ?? k.gb;
  gb.at(0, 0, 0, 0);
  gb.surf = SURF.STONE;
  // (In pieces of half a metre or so, each corner on the ground: it follows every fold of the grid.)
  const nu = Math.max(1, Math.ceil(Math.max(Math.hypot(b[0] - a[0], b[2] - a[2]), Math.hypot(c[0] - d[0], c[2] - d[2])) / 0.6));
  const nv = Math.max(1, Math.ceil(Math.max(Math.hypot(d[0] - a[0], d[2] - a[2]), Math.hypot(c[0] - b[0], c[2] - b[2])) / 0.6));
  const at = (u: number, v: number): V3 => {
    const w = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v];
    const x = a[0] * w[0] + b[0] * w[1] + c[0] * w[2] + d[0] * w[3];
    const z = a[2] * w[0] + b[2] * w[1] + c[2] * w[2] + d[2] * w[3];
    return [x, k.road.heightAt(x, z) + STONE_LIFT, z];
  };
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) gb.paveW(at(i / nu, j / nv), at((i + 1) / nu, j / nv), at((i + 1) / nu, (j + 1) / nv), at(i / nu, (j + 1) / nv), hex);
}

/** Temporary closure across a side street: two trestles with red and white boards, cones, a tape. */
export function closure(k: Kit, c: V3, ux: number, uz: number, W: number): void {
  const { gb } = k;
  const yaw = Math.atan2(ux, uz);
  const y = c[1] - 0.03;
  const half = W - 0.4;
  // Boards on trestles, in short lengths, each knocked over on its own.
  const n = Math.max(2, Math.round((2 * half) / 1.4));
  const len = (2 * half) / n;
  for (let j = 0; j < n; j++) {
    const at = -half + (j + 0.5) * len;
    const q = toWorld(c[0], c[2], yaw, at, 0);
    knockable(k, 'barrier', q.x, y, q.z, yaw, () => {
      gb.surf = SURF.STEEL;
      for (const sx of [-1, 1]) for (const z of [-0.25, 0.25]) gb.box(sx * (len / 2 - 0.08), 0.5, z, 0.08, 1.0, 0.08, 0x3a3c40);
      for (const h of [0.55, 0.95]) for (let i = 0; i < 2; i++) gb.box(((i - 0.5) * len) / 2, h, 0, len / 2, 0.22, 0.05, (i + j) % 2 ? 0xe8e8e8 : 0xd82a2a);
      // The tape from the outer boards to the pavements.
      for (const sgn of [-1, 1]) if (j === (sgn < 0 ? 0 : n - 1)) gb.box(sgn * (len / 2 + 0.9), 0.95, 0, 1.8, 0.05, 0.02, sgn > 0 ? 0xd82a2a : 0xe8e8e8);
    });
  }
  // Cones in front of it.
  for (const x of [-half * 0.6, 0, half * 0.6]) {
    const q = toWorld(c[0], c[2], yaw, x, -1.2);
    knockable(k, 'barrierCone', q.x, y, q.z, yaw, () => {
      gb.surf = SURF.CONCRETE;
      gb.box(0, 0.02, 0, 0.4, 0.04, 0.4, 0x2a2a2a);
      gb.box(0, 0.3, 0, 0.22, 0.56, 0.22, 0xf06a1a);
      gb.box(0, 0.36, 0, 0.24, 0.1, 0.24, 0xe8e8e8);
    });
  }
}

// ------------------------------------------------------------------ small things

const VEND = [0xd83a30, 0x2a6ac0, 0xe8e8e0, 0x3aa05a, 0xe8902a, 0x8a909a];

/** A bin or a crate beside the road (grey to brown by `k`). */
function smallThing(g: GB, kind: 'bin' | 'crate', k: number): void {
  if (kind === 'bin') {
    g.surf = SURF.METAL;
    g.cylinder(0, 0, 0.36, 0, 0.95, mul(0xdddddd, k), 0, 0, 8);
    g.box(0, 1.0, 0, 0.8, 0.08, 0.8, mul(0x5a5e62, k));
  } else {
    g.surf = SURF.TIMBER;
    g.box(0, 0.45, 0, 1.0, 0.9, 1.0, mul(0xc8a070, k));
  }
}

// ------------------------------------------------------------------ materials

const mats = new Map<string, THREE.Material>();
function material(key: string, make: () => THREE.Material): THREE.Material {
  let m = mats.get(key);
  if (!m) mats.set(key, (m = make()));
  return m;
}

// ------------------------------------------------------------------ the stretch

export const DEFAULT_HOOKS: TownHooks = {
  pad,
  building,
  prop,
  fence,
  pole,
  link: (k, l) => LINKS[l.kind](k, l),
  street,
};

/** How much to draw: 1 on high graphics; lower ones drop the 3rd row and halve the small things. */
function tier(): number {
  return settings.graphics === 'high' ? 1 : 0.45;
}

export interface TownStats {
  plots: number;
  dropped: number;
  tris: number;
  draws: number;
}

/**
 * Draws one stretch of the fabric. `hooks` replace the generic pieces
 * (see TownHooks). Returns null where nothing is laid.
 */
export function buildTown(ctx: StretchCtx, roadIn: SetRoad, hooks: Partial<TownHooks> = {}, extra?: (k: Kit) => void): Built | null {
  const it = townSteps(ctx, roadIn, hooks, extra);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/** `buildTown` in small steps (setpieces.ts spreads them over frames). */
export function* townSteps(ctx: StretchCtx, roadIn: SetRoad, hooks: Partial<TownHooks> = {}, extra?: (k: Kit) => void | Generator<void, void, void>): Generator<void, Built | null, void> {
  const f: Fabric = ctx.fabric;
  if (!extra && !f.plots.length && !f.streets.length && !f.poles.length && !f.links.length) return null;
  const road = roadIn as unknown as FabricRoad & { dropFabricPlot?(id: number): void };
  const b = ctx.biome;
  const fam = b.family!;
  const t = tier();
  const H: TownHooks = { ...DEFAULT_HOOKS, ...hooks };
  const k: Kit = { gb: new GB(), win: new GB(), metal: new GB(), b, fam, pal: paletteFor(b), night: !!b.night, road, ground: (x, z) => road.heightAt(x, z), rng: ctx.rng, halfNear: fabricHalf(f, road), plots: new Map(f.plots.map((p) => [p.id, p])), fabric: f, gates: [], loose: new LooseList() };
  if ('normalAt' in road) {
    k.tar = new Drape(road as unknown as HeightSource, ROAD_LIFT + 0.01, [3, 2], 0.018);
    k.paint = new GB();
  }
  const group = new THREE.Group();
  // A style's own pieces (halls, rails, landmarks) go into the same merged meshes.
  const more = extra?.(k);
  if (more) yield* more;
  yield;

  // Plots the road has since come through (endless roads): neither drawn nor solid.
  const dead = new Set<number>();
  if (road.dropFabricPlot)
    for (const p of f.plots)
      if (crossedByRoad(p, road)) {
        dead.add(p.id);
        road.dropFabricPlot(p.id);
      }
  const maxRow = t >= 1 ? 2 : 1;
  const drawn = new Set<number>();
  const plots = f.plots.filter((p) => !dead.has(p.id) && p.row <= maxRow);
  for (const p of plots) drawn.add(p.id);
  const lays = new Map<number, PlotLayout>();
  for (const p of plots) {
    const lay = layoutPlot(p, fam);
    lays.set(p.id, lay);
    H.pad(k, p, lay);
    for (const bp of lay.buildings) {
      yield;
      H.building(k, p, bp, p.row === 0 || !!p.lane);
    }
    // Props and fences only where the eye reaches them: no clutter behind the second row.
    if (p.row <= 1) {
      yield;
      for (const [n, q] of lay.props.entries()) {
        if (n % 8 === 7) yield;
        looseProp(k, p, q, H.prop);
      }
      yield;
      H.fence(k, p, lay);
    }
    yield;
  }
  // Town-layout-2: pavements and forecourts from the kerb to the plots, steps and ramps up to them.
  yield* frontage(k, plots, lays);
  if (f.kerbs) yield* kerbRuns(k, f.kerbs);
  yield;
  const poles = f.poles;
  // The pole falls; its stay wire stays behind and goes slack with the other wires.
  for (const pl of poles) {
    knockable(k, 'utilityPole', pl.x, pl.y, pl.z, 0, () => H.pole(k, pl), true);
    if (pl.stay && H.stay) looseWire(k, { pole: 0, x: pl.x, y: pl.y + 7.4, z: pl.z }, { x: pl.x + pl.stay.x * 3.6, y: pl.y, z: pl.z + pl.stay.z * 3.6 }, () => H.stay!(k, pl));
  }
  yield;
  for (const s of f.streets) {
    // (V1: industry: planned whole, sideStreets.ts.)
    if (s.mouth && !s.run?.drop) {
      k.surface = (k.road as { roadKindAt?(i: number): RoadKind | null }).roadKindAt?.(s.i) ?? null;
      yield* sideStreet(k, s);
      k.surface = null;
    } else H.street(k, s);
    yield;
  }
  yield;
  const gone = (e: End) => e.plot !== undefined && (dead.has(e.plot) || (!drawn.has(e.plot) && f.plots.some((p) => p.id === e.plot)));
  for (const l of f.links) {
    if (gone(l.a) || gone(l.b)) continue;
    if (l.kind !== 'wires') H.link(k, l);
    else looseWire(k, l.a, l.b, () => H.link(k, l));
    if (l.kind !== 'wires') yield;
  }
  yield;

  // Parked cars and street furniture, in the merged meshes (no draw calls of their own).
  const placed: Placed[] = placeSlots({ ...f, plots }, fam, road).filter((s) => !dead.has(s.plot));
  // (V1: leant with the ground they stand on.)
  const car = (x: number, y: number, z: number, yaw: number, lean?: { gx: number; gz: number }) => {
    leaning([k.gb, k.win], x, y, z, yaw, lean?.gx ?? 0, lean?.gz ?? 0, () => drawCar(k.gb, k.win, k.night, pickCar(x, z, fam)));
  };
  yield;
  for (const [i, s] of placed.entries()) {
    if (i % 6 === 5) yield;
    if (s.thing === 'car') car(s.x, s.y, s.z, s.yaw, carStance(k.plots!.get(s.plot), road, s.x, s.y, s.z, s.yaw));
    else if (s.thing === 'vending')
      knockable(k, 'vending', s.x, s.y, s.z, s.yaw, () => vendingMachine(k, 0, 0, VEND[s.tint % VEND.length]));
    // The small loose things are the first to go on the lower graphics settings.
    else if (t >= 1 || i % 2 === 0) knockable(k, s.thing, s.x, s.y, s.z, s.yaw, () => smallThing(k.gb, s.thing as 'bin' | 'crate', 0.7 + (s.tint % 3) * 0.15));
  }
  for (const p of plots) {
    const lot = lotCars(p, lays.get(p.id)!);
    for (const [n, c] of lot.entries()) {
      if (n % 3 === 0) yield;
      car(c.x, p.y + 0.03, c.z, c.yaw);
    }
  }
  yield;
  const atlas = surfaceAtlas();
  const lit = material('lit', () => retroMaterial({ side: THREE.DoubleSide, atlas }));

  let tris = 0;
  const meshes = new Map<GB, THREE.Mesh>();
  const add = function* (g: GB, mat: THREE.Material): Generator<void, void, void> {
    const geometry = yield* g.geometrySteps();
    if (!geometry) return;
    tris += geometry.getAttribute('position').count / 3;
    const mesh = new THREE.Mesh(geometry, mat);
    meshes.set(g, mesh);
    group.add(mesh);
  };
  yield* add(k.gb, lit);
  yield;
  if (k.tar && k.tar.idx.length) {
    tris += k.tar.idx.length / 3;
    group.add(new THREE.Mesh(k.tar.geometry(['color', 'uv']), tarmacMaterial(b)));
  }
  for (const [kind, d] of k.tars ?? []) {
    if (!d.idx.length) continue;
    tris += d.idx.length / 3;
    group.add(new THREE.Mesh(d.geometry(['color', 'uv']), kindMaterial(b, kind)));
  }
  yield;
  if (k.paint) yield* add(k.paint, material('paint', () => onGround(retroMaterial({ side: THREE.DoubleSide, atlas }), 4)));
  yield* add(k.win, material(k.night ? 'win-night' : 'win-day', () => retroMaterial({ unlit: true, side: THREE.DoubleSide, atlas, texGain: k.night ? 1.6 : 1.9 })));
  yield* add(k.metal, material('metal', () => retroMaterial({ side: THREE.DoubleSide, reflect: 0.25, spec: 0.7, gloss: 30, atlas })));
  yield;
  k.loose!.register(group, meshes, k.ground);
  group.userData.town = { plots: plots.length, dropped: dead.size, tris, draws: group.children.length } satisfies TownStats;
  return { group };
}
