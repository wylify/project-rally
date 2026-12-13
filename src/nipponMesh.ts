// The Japanese look (WP4): town houses and shophouses, farmhouses, inns, the
// shrine's halls, torii and lanterns, utility poles with their wires and
// transformers, shotengai arcades, pedestrian overpasses and shrine steps.
// Everything is drawn into the town kit's builders (townKitMesh.ts) through
// its hooks, or into a module's own GB for the districts' set pieces
// (nippon.ts). Flat-shaded, merged: no draw calls of its own.

import { drawOld, drawOldProp } from './nipponOldMesh';
import * as THREE from 'three';
import { SURF } from './atlas';
import type { Biome } from './biomes';
import type { Link, Plot, Pole } from './fabric';
import { beam, rope } from './highlandMesh';
import type { P3 } from './highlandMesh';
import { lantern, pagoda, templeHall } from './asianMesh';
import { stream } from './noise';
import { GB, paletteFor } from './structures';
import { STOREY, flightBox, gateClear, layoutPlot, toWorld, townLog, walkedAt } from './townKit';
import { FOOT_RUN, FOOT_W } from './yards';
import type { BuildingPart, PlotLayout, PropPart } from './townKit';
import { DEFAULT_HOOKS } from './townKitMesh';
import { drawFixture } from './nipponFixtures';
import { drawJapanese } from './nipponHouses';
import { gardenTrees } from './nipponTrees';
import type { Kit, TownHooks } from './townKitMesh';

type V3 = [number, number, number];

const STYLE_SALT = 0x2b7d51e3;
const WIN_SALT = 0x61e9a2d7;

const mul = (hex: number, k: number) => new THREE.Color(hex).multiplyScalar(k).getHex();
const mixc = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
const hashOf = (x: number, z: number) => ((Math.round(x * 7) * 73856093) ^ (Math.round(z * 7) * 19349663)) >>> 0;
const pick = <T>(r: () => number, a: T[]): T => a[Math.floor(r() * a.length)];

const SNOW = 0xeef2f6;
const TILES = [0x3e444c, 0x3e444c, 0x3e444c, 0x4a5a5e, 0x5a463c, 0x3a4a6a];
const TIMBER = 0x4a3226;
const PLASTER = 0xece6d8;
const NOREN = [0x1f3a6a, 0x8a1f1f, 0x1f4a34, 0x2a2a30, 0xe8e0d0, 0x6a2a5a];
const CREAM = [0xfaf2dc, 0xf0e4c8, 0xe8dcc0, 0xf6e8d4];
const SIGN = [0xd83a30, 0x2a6ac0, 0x3aa05a, 0xe8902a, 0xe8e0d0];

/** What the biome was dressed for. */
export function seasonOf(b: Biome): 'spring' | 'summer' | 'autumn' | 'winter' {
  return b.season ?? 'spring';
}

// ------------------------------------------------------------------ small shapes

/** A rounded clump of foliage: three rings of a low dome, dark under, light on top. */
export function blob(gb: GB, cx: number, cy: number, cz: number, r: number, hex: number, hex2 = hex, squash = 0.8, seg = 7): void {
  const rings: [number, number][] = [
    [-0.5, 0.5],
    [-0.1, 1],
    [0.4, 0.86],
    [0.82, 0.38],
  ];
  const P = (ri: number, k: number): V3 => {
    const a = (k / seg) * Math.PI * 2 + ri * 0.45;
    return [cx + Math.cos(a) * r * rings[ri][1], cy + rings[ri][0] * r * squash, cz + Math.sin(a) * r * rings[ri][1]];
  };
  gb.surf = SURF.GRAIN;
  for (let ri = 0; ri < rings.length - 1; ri++)
    for (let k = 0; k < seg; k++) {
      const hx = mixc(hex2, hex, 0.45 + (0.55 * ri) / (rings.length - 1));
      gb.quad(P(ri, k + 1), P(ri, k), P(ri + 1, k), P(ri + 1, k + 1), hx, 0.8 + 0.2 * Math.cos((k / seg) * Math.PI * 2 - 0.8));
    }
  const top: V3 = [cx, cy + rings[3][0] * r * squash + 0.1 * r, cz];
  const bot: V3 = [cx, cy + rings[0][0] * r * squash - 0.05 * r, cz];
  for (let k = 0; k < seg; k++) {
    gb.tri(P(3, k + 1), P(3, k), top, hex);
    gb.tri(P(0, k), P(0, k + 1), bot, mixc(hex2, hex, 0.35));
  }
}

/** A red torii facing +z, `w` between the pillars. */
export function torii(gb: GB, x: number, y: number, z: number, rot: number, w: number, h: number): void {
  gb.at(x, y, z, rot);
  gb.surf = SURF.TIMBER;
  const col = 0xd0361e;
  for (const s of [-1, 1]) {
    gb.cylinder((s * w) / 2, 0, 0.3, 0, h, col, 0, col, 8);
    gb.cylinder((s * w) / 2, 0, 0.36, 0, 0.5, 0x1e1a18, 0, 0x1e1a18, 8);
  }
  gb.box(0, h - 1.15, 0, w + 0.5, 0.3, 0.34, col);
  // The top beam, black with its ends turned up.
  gb.box(0, h + 0.22, 0, w + 1.5, 0.34, 0.5, 0x1e1a18);
  for (const s of [-1, 1]) {
    gb.box(s * (w / 2 + 0.85), h + 0.4, 0, 0.5, 0.24, 0.5, 0x1e1a18);
    gb.box(s * (w / 2 + 1.1), h + 0.52, 0, 0.3, 0.2, 0.46, 0x1e1a18);
  }
  gb.box(0, h - 0.3, 0, w + 1.0, 0.24, 0.3, col);
  gb.box(0, h - 0.72, 0, 0.12, 0.8, 0.2, 0x3a2a1a);
}

/** A stone lantern (tōrō) of height ~2: its fire-box glows at night. */
export function stoneLantern(gb: GB, win: GB, x: number, y: number, z: number, night: boolean, s = 1): void {
  const stone = 0x8e8a80;
  gb.surf = SURF.DRYSTONE;
  gb.box(x, y + 0.1 * s, z, 0.7 * s, 0.2 * s, 0.7 * s, stone);
  gb.cylinder(x, z, 0.14 * s, y + 0.2 * s, y + 1.0 * s, mul(stone, 0.95), 0, 0, 6);
  gb.box(x, y + 1.05 * s, z, 0.62 * s, 0.1 * s, 0.62 * s, mul(stone, 1.08));
  gb.box(x, y + 1.35 * s, z, 0.42 * s, 0.5 * s, 0.42 * s, mul(stone, 0.85));
  win.surf = SURF.GLASS;
  win.box(x, y + 1.35 * s, z, 0.3 * s, 0.3 * s, 0.46 * s, night ? 0xffb860 : 0x6a6a60);
  win.box(x, y + 1.35 * s, z, 0.46 * s, 0.3 * s, 0.3 * s, night ? 0xffb860 : 0x6a6a60);
  gb.cylinder(x, z, 0.5 * s, y + 1.6 * s, y + 1.76 * s, mul(stone, 1.05), 0.34 * s, mul(stone, 0.95), 6);
}

/** A stone guardian lion on a plinth, facing +z. */
export function komainu(gb: GB, x: number, y: number, z: number, rot: number, left: boolean): void {
  gb.at(x, y, z, rot);
  const stone = 0x9a968a;
  gb.surf = SURF.DRYSTONE;
  gb.box(0, 0.35, 0, 1.0, 0.7, 1.4, mul(stone, 0.9));
  gb.surf = SURF.STONE;
  gb.box(0, 1.0, -0.15, 0.62, 0.7, 0.9, stone);
  gb.box(0, 1.55, 0.2, 0.5, 0.55, 0.5, mul(stone, 1.05));
  gb.box(0, 1.86, 0.28, 0.56, 0.18, 0.5, mul(stone, 0.9));
  gb.box(0, 1.5, 0.52, 0.34, 0.26, 0.2, mul(stone, 0.85));
  for (const s of [-1, 1]) gb.box(s * 0.22, 0.85, 0.28, 0.14, 0.6, 0.18, mul(stone, 0.95));
  gb.box(left ? 0.2 : -0.2, 1.15, -0.7, 0.3, 0.5, 0.2, mul(stone, 0.88));
}

/** A small stone Jizō with a red bib, `s` scales it. */
export function jizo(gb: GB, x: number, y: number, z: number, s = 1): void {
  gb.surf = SURF.STONE;
  gb.box(x, y + 0.15 * s, z, 0.5 * s, 0.3 * s, 0.4 * s, 0x8a867c);
  gb.box(x, y + 0.55 * s, z, 0.32 * s, 0.5 * s, 0.26 * s, 0x9a968a);
  gb.cylinder(x, z, 0.14 * s, y + 0.8 * s, y + 0.98 * s, 0xa09c90, 0.08 * s, 0xa09c90, 6);
  gb.surf = SURF.PLASTER;
  gb.box(x, y + 0.72 * s, z + 0.14 * s, 0.3 * s, 0.14 * s, 0.04 * s, 0xc8301e);
}

/** A vending machine, `n` of a drink's colours, glowing at night. */
export function vending(gb: GB, win: GB, x: number, y: number, z: number, rot: number, hex: number, night: boolean): void {
  gb.at(x, y, z, rot);
  win.at(x, y, z, rot);
  gb.surf = SURF.METAL;
  gb.box(0, 0.92, 0, 0.95, 1.84, 0.78, hex);
  win.surf = SURF.GLASS;
  win.box(0, 1.28, 0.4, 0.74, 0.88, 0.04, night ? 0xfff0b0 : 0xd8e4ea);
  gb.box(0, 0.38, 0.4, 0.74, 0.18, 0.04, 0x30343a);
}

/** A red-and-white lattice mast on a roof (or the ground), with a light on top. */
export function radioMast(gb: GB, win: GB, x: number, y: number, z: number, h: number, night: boolean): void {
  gb.at(x, y, z, 0);
  gb.surf = SURF.STEEL;
  const seg = 5;
  for (let i = 0; i < seg; i++) {
    const t0 = i / seg;
    const t1 = (i + 1) / seg;
    const w0 = 0.9 * (1 - t0 * 0.7);
    const w1 = 0.9 * (1 - t1 * 0.7);
    const col = i % 2 ? 0xe8e8e4 : 0xd0301e;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const a: P3 = { x: x + (sx * w0) / 2, y: y + t0 * h, z: z + (sz * w0) / 2 };
        const b: P3 = { x: x + (sx * w1) / 2, y: y + t1 * h, z: z + (sz * w1) / 2 };
        beam(gb, a, b, 0.09, col);
      }
    // Cross braces.
    beam(gb, { x: x - w0 / 2, y: y + t0 * h, z: z + w0 / 2 }, { x: x + w1 / 2, y: y + t1 * h, z: z + w1 / 2 }, 0.05, 0x8a8e92);
    beam(gb, { x: x + w0 / 2, y: y + t0 * h, z: z - w0 / 2 }, { x: x - w1 / 2, y: y + t1 * h, z: z - w1 / 2 }, 0.05, 0x8a8e92);
  }
  win.at(x, y, z, 0);
  win.surf = SURF.GLASS;
  win.box(0, h + 0.15, 0, 0.24, 0.24, 0.24, night ? 0xff3020 : 0x9a2a20);
}

// ------------------------------------------------------------------ windows

function lit(night: boolean, r: () => number): number {
  return night ? (r() < 0.62 ? 0xffd27a : 0x3a3a40) : 0x2a343e;
}

/** A lattice window on a facade (local z face): glass, a dark frame and bars. */
function latticeWindow(k: Kit, a: number, y: number, z: number, sgn: number, ww: number, wh: number, glass: number): void {
  const { gb, win } = k;
  win.surf = SURF.GLASS;
  win.box(a, y, sgn * (z + 0.03), ww, wh, 0.04, glass);
  gb.surf = SURF.TIMBER;
  gb.box(a, y + wh / 2, sgn * (z + 0.06), ww + 0.2, 0.1, 0.06, TIMBER);
  gb.box(a, y - wh / 2, sgn * (z + 0.06), ww + 0.3, 0.1, 0.1, TIMBER);
  gb.box(a, y, sgn * (z + 0.06), 0.07, wh, 0.05, TIMBER);
  gb.box(a - ww / 2, y, sgn * (z + 0.06), 0.08, wh, 0.05, TIMBER);
  gb.box(a + ww / 2, y, sgn * (z + 0.06), 0.08, wh, 0.05, TIMBER);
}

// ------------------------------------------------------------------ roofs

function roofOf(k: Kit, bp: BuildingPart, roofCol: number, pitchRise: number, over: number, curl: number): void {
  const { gb } = k;
  const { w, d, h } = bp;
  const winter = k.b.groundKind === 'snow';
  gb.surf = winter ? SURF.SNOW : SURF.TILES;
  const col = winter ? SNOW : roofCol;
  if (bp.roof === 'hip') gb.flaredRoof(w / 2, d / 2, h + 0.05, pitchRise, over, curl, col, winter ? SNOW : mul(col, 0.7));
  else {
    // A gable with its barge boards and ridge-end ornaments (onigawara).
    gb.roof(w, d, h, Math.min(0.62, pitchRise / (Math.min(w, d) / 2)), over, col, PLASTER, { roof: winter ? SURF.SNOW : SURF.TILES, gable: SURF.PLASTER, fascia: TIMBER, ridge: winter ? SNOW : mul(col, 0.7) });
    const alongZ = d > w;
    const L = (alongZ ? d : w) / 2 + over;
    const rh = (Math.min(w, d) / 2) * Math.min(0.62, pitchRise / (Math.min(w, d) / 2));
    gb.surf = SURF.TILES;
    for (const s of [-1, 1]) {
      if (alongZ) gb.box(0, h + rh + 0.3, s * L, 0.34, 0.5, 0.34, mul(col, 0.65));
      else gb.box(s * L, h + rh + 0.3, 0, 0.34, 0.5, 0.34, mul(col, 0.65));
    }
  }
}

// ------------------------------------------------------------------ buildings

type Kind = 'shop' | 'house' | 'farm' | 'inn' | 'shrine';

function kindOf(p: Plot, bp: BuildingPart): Kind {
  if (p.district === 'shrine' && p.kind === 'compound') return 'shrine';
  if (p.district === 'onsen') return 'inn';
  if (p.district === 'terraces' || (p.density < 0.3 && p.district !== 'machi')) return 'farm';
  const storeys = Math.round(bp.h / STOREY);
  if (p.density >= 0.5 && storeys >= 2) return 'shop';
  if (p.row === 0 && p.density >= 0.62 && bp.w >= 6) return 'shop';
  return 'house';
}

/** A town house, shop, farmhouse, inn or shrine building of the plot. */
function building(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  const { gb, win, pal, night, b } = k;
  const r = stream(bp.seed, STYLE_SALT);
  const rw = stream(bp.seed, WIN_SALT);
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  const { w, d, h } = bp;
  const winter = b.groundKind === 'snow';
  const kind = kindOf(p, bp);
  const roofCol = pick(r, TILES);
  const storeys = Math.max(1, Math.round(h / STOREY));
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  win.at(c.x, p.y + 0.03, c.z, p.rot);
  let seen = drawnPlots.get(k);
  if (!seen) drawnPlots.set(k, (seen = new Map()));
  seen.set(p.id, p);
  // The Japanese layouts' own types (nipponLayout.ts, nipponHouses.ts).
  if (bp.jp && (drawOld(k, p, bp, full) || drawJapanese(k, bp, full))) return;

  if (kind === 'shrine') {
    const lay = layoutPlot(p, 'japan');
    const idx = lay.buildings.findIndex((q) => q.seed === bp.seed);
    if (idx === 0 && w > 8 && d > 6) {
      // The main hall on its platform, columns, lattice doors and two tiers of roof.
      const hw = Math.max(6, w - 2.6);
      const hd = Math.max(5, d - 2.6);
      templeHall(gb, win, hw, hd, 3.6, b, night, winter ? SNOW : 0x30403c);
      return;
    }
    if (idx === 1 && p.seed % 3 === 0 && Math.min(w, d) > 7.5) {
      pagoda(gb, win, Math.min(w, d) - 4.2, 5, b, bp.seed, night);
      return;
    }
    // A small subsidiary shrine, a storehouse or an office.
    smallHall(k, w, d, h, r, roofCol);
    return;
  }
  if (kind === 'shop') shophouse(k, p, bp, full, r, rw, roofCol, storeys);
  else if (kind === 'inn') inn(k, bp, full, r, rw, storeys);
  else if (kind === 'farm') farmhouse(k, bp, full, r, rw);
  else house(k, bp, full, r, rw, roofCol, storeys);
  void pal;
}

function plainBack(k: Kit, bp: BuildingPart, r: () => number, rw: () => number, roofCol: number, wall: number): void {
  // A block behind the street: the same walls and roof, lit windows at night.
  const { gb, win, night } = k;
  const { w, d, h } = bp;
  gb.surf = SURF.PLASTER;
  gb.box(0, h / 2, 0, w, h, d, wall);
  gb.surf = SURF.STONE;
  gb.box(0, 0.25, 0, w + 0.1, 0.5, d + 0.1, 0x7a7a74);
  roofOf(k, bp, roofCol, Math.min(w, d) * 0.3, 0.55, 0.3);
  if (night) {
    win.surf = SURF.GLASS;
    const n = 2 + Math.floor(rw() * 3);
    for (let i = 0; i < n; i++) {
      const a = (rw() - 0.5) * (w - 2);
      const y = 1.8 + Math.floor(rw() * Math.max(1, Math.round(h / STOREY))) * STOREY;
      if (y + 0.6 > h) continue;
      win.box(a, y, d / 2 + 0.03, 1.1, 1.0, 0.04, 0xffd27a);
    }
  }
  void r;
}

/** A shopfront house: shop below, plaster above, noren and a sign over the door. */
function shophouse(k: Kit, p: Plot, bp: BuildingPart, full: boolean, r: () => number, rw: () => number, roofCol: number, storeys: number): void {
  const { gb, win, night, b } = k;
  const { w, d, h } = bp;
  const wood = r() < 0.28;
  const wall = wood ? mixc(0x9a7250, 0x7a5638, r()) : pick(r, CREAM);
  const winter = b.groundKind === 'snow';
  if (!full) return plainBack(k, bp, r, rw, roofCol, wall);
  // The konbini: one in a dozen shop plots on the street, flat roofed, bright.
  const konbini = p.row === 0 && storeys <= 2 && w >= 8.5 && hashOf(p.x, p.z) % 11 === 0;
  if (konbini) return convenience(k, bp, r);

  gb.surf = SURF.STONE;
  gb.box(0, 0.25, 0, w + 0.1, 0.5, d + 0.1, 0x7a7a74);
  gb.surf = wood ? SURF.BOARDS : SURF.PLASTER;
  gb.box(0, h / 2, 0, w, h, d, wall);
  // Timber frame: posts every ~2.4 m on the front, a beam at each floor.
  gb.surf = SURF.TIMBER;
  const nb = Math.max(2, Math.round(w / 2.4));
  for (let i = 0; i <= nb; i++) gb.box(-w / 2 + (i * w) / nb, h / 2, d / 2 + 0.05, 0.14, h, 0.08, TIMBER);
  for (let s = 1; s <= storeys; s++) gb.box(0, s * STOREY - 0.05, d / 2 + 0.06, w + 0.1, 0.22, 0.1, TIMBER);

  // Ground floor: a glazed shop front under a tile eave, with noren in the doorway.
  const bay = w / nb;
  const doorBay = Math.floor(r() * nb);
  const shopGlow = night ? 0xffcf80 : 0x3a4854;
  for (let i = 0; i < nb; i++) {
    const a = -w / 2 + (i + 0.5) * bay;
    win.surf = SURF.GLASS;
    win.box(a, 1.45, d / 2 + 0.04, bay - 0.35, 1.9, 0.04, i === doorBay ? (night ? 0xffe6a0 : 0x2a323a) : shopGlow);
  }
  const da = -w / 2 + (doorBay + 0.5) * bay;
  // Noren: strips of cloth hanging from a rod at the door, a sign board above.
  const nc = pick(r, NOREN);
  gb.surf = SURF.PLASTER;
  const strips = 3;
  for (let s = 0; s < strips; s++) gb.box(da - ((strips - 1) / 2 - s) * (bay * 0.32), 2.05, d / 2 + 0.14, bay * 0.3, 0.9, 0.03, nc);
  gb.surf = SURF.TIMBER;
  gb.box(da, 2.55, d / 2 + 0.14, bay * 1.1, 0.06, 0.06, TIMBER);
  const signCol = pick(r, SIGN);
  gb.box(w * (r() - 0.5) * 0.3, STOREY - 0.55, d / 2 + 0.16, Math.min(w - 0.8, 4.2), 0.55, 0.1, 0x2a1e18);
  win.surf = SURF.GLASS;
  win.box(w * 0.0, STOREY - 0.55, d / 2 + 0.23, Math.min(w - 1.2, 3.6), 0.34, 0.03, night ? mixc(signCol, 0xffffff, 0.35) : mul(signCol, 0.7));
  // A tile eave over the shop front (hisashi), sloping out and down.
  gb.surf = winter ? SURF.SNOW : SURF.TILES;
  const ec = winter ? SNOW : mul(roofCol, 0.95);
  gb.quad([-w / 2 - 0.15, STOREY + 0.2, d / 2], [w / 2 + 0.15, STOREY + 0.2, d / 2], [w / 2 + 0.15, STOREY - 0.15, d / 2 + 1.0], [-w / 2 - 0.15, STOREY - 0.15, d / 2 + 1.0], ec, 1);
  gb.quad([-w / 2 - 0.15, STOREY - 0.17, d / 2 + 1.0], [w / 2 + 0.15, STOREY - 0.17, d / 2 + 1.0], [w / 2 + 0.15, STOREY - 0.12, d / 2 + 0.96], [-w / 2 - 0.15, STOREY - 0.12, d / 2 + 0.96], mul(ec, 0.6), 1);

  // Upper floors: lattice windows, now and then a railed balcony with a futon over it.
  for (let s = 1; s < storeys; s++) {
    const y = s * STOREY + 1.7;
    const n = Math.max(1, Math.floor(w / 2.7));
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * (w / n);
      latticeWindow(k, a, y, d / 2, 1, 1.2, 1.15, lit(night, rw));
    }
    if (s === 1 && r() < 0.35) {
      gb.surf = SURF.METAL;
      gb.box(0, y - 0.7, d / 2 + 0.45, w * 0.8, 0.08, 0.8, 0x6a6e72);
      gb.box(0, y - 0.15, d / 2 + 0.82, w * 0.8, 0.07, 0.05, 0x6a6e72);
      gb.surf = SURF.PLASTER;
      if (r() < 0.6) gb.box((r() - 0.5) * w * 0.4, y - 0.2, d / 2 + 0.78, 1.5, 0.6, 0.08, pick(r, [0xe8d0d8, 0xc0d8e8, 0xe8e0b8]));
    }
  }
  // Air-conditioner boxes, a hanging vertical sign (kanban), side windows.
  gb.surf = SURF.METAL;
  if (r() < 0.8) gb.box((r() - 0.5) * (w - 2), STOREY + 0.6, d / 2 + 0.3, 0.9, 0.5, 0.4, 0xe0e2e0);
  if (r() < 0.5) {
    const sx = (r() < 0.5 ? -1 : 1) * (w / 2 - 0.4);
    gb.surf = SURF.GRAIN;
    gb.box(sx, STOREY * 1.0 + 1.1, d / 2 + 0.55, 0.12, 1.8, 0.9, 0x2a1e18);
    win.surf = SURF.GLASS;
    win.box(sx + 0.07, STOREY + 1.1, d / 2 + 0.55, 0.03, 1.5, 0.7, night ? 0xff8a50 : mul(signCol, 0.75));
  }
  if (d > 6)
    for (const sx of [-1, 1])
      for (let s = 0; s < storeys; s++) if (r() < 0.6) {
        const y = s * STOREY + (s ? 1.7 : 1.9);
        win.surf = SURF.GLASS;
        win.box(sx * (w / 2 + 0.03), y, (r() - 0.5) * (d - 3), 0.04, 1.0, 1.2, lit(night, rw));
      }
  // Roof: tiled hip or gable with up-turned ends; a tank or a mast on a few.
  roofOf(k, bp, roofCol, Math.min(w, d) * 0.3, 0.55, 0.35);
  if (!winter && storeys >= 2 && r() < 0.35) {
    gb.surf = SURF.METAL;
    gb.cylinder((r() - 0.5) * (w - 3), (r() - 0.5) * (d - 3), 0.55, h + 0.4, h + 1.4, 0x8a9094, 0, 0, 8);
  }
  if (storeys >= 3 && p.density > 0.78 && hashOf(p.x, p.z) % 9 === 0) radioMast(gb, win, (r() - 0.5) * (w - 2), p.y + 0.03 + h + 0.4, 0, 11, night);
}

/** A convenience store: a low white box with a banded sign, glazed front and a lit interior. */
function convenience(k: Kit, bp: BuildingPart, r: () => number): void {
  const { gb, win, night } = k;
  const { w, d } = bp;
  const h = Math.min(bp.h, 4.4);
  const bands = pick(r, [[0x1e6ac0, 0x3aa05a, 0xe8e8e0], [0xe8702a, 0x3aa05a, 0xe8e8e0], [0xd83a30, 0x1e6ac0, 0xe8e8e0]]);
  gb.surf = SURF.CONCRETE;
  gb.box(0, h / 2, 0, w, h, d, 0xe4e2dc);
  // The sign band across the top, then the stripes below it.
  gb.surf = SURF.METAL;
  gb.box(0, h - 0.5, d / 2 + 0.06, w + 0.1, 0.9, 0.12, bands[0]);
  gb.box(0, h - 1.15, d / 2 + 0.06, w + 0.1, 0.22, 0.1, bands[1]);
  gb.box(0, h - 1.4, d / 2 + 0.06, w + 0.1, 0.18, 0.1, bands[2]);
  win.surf = SURF.GLASS;
  win.box(0, h - 0.5, d / 2 + 0.13, w * 0.6, 0.4, 0.03, night ? 0xfffbe8 : 0xf4f4f0);
  win.box(0, 1.35, d / 2 + 0.05, w - 1.2, 1.9, 0.04, night ? 0xfff2c0 : 0x384450);
  gb.surf = SURF.STEEL;
  for (let i = 0; i <= 4; i++) gb.box(-w / 2 + 0.6 + (i * (w - 1.2)) / 4, 1.35, d / 2 + 0.07, 0.1, 2.0, 0.08, 0x8a8e92);
  gb.surf = SURF.CONCRETE;
  gb.box(0, h + 0.15, 0, w + 0.3, 0.3, d + 0.3, 0xcfcdc6);
  gb.surf = SURF.METAL;
  gb.box(w * 0.2, h + 0.7, -d * 0.1, 1.4, 0.8, 1.2, 0xc8cccc);
  // A rack of newspapers and a bin by the door.
  gb.box(-w / 2 + 0.8, 0.6, d / 2 + 0.4, 0.9, 1.2, 0.5, 0x3a4a6a);
}

/** A two-storey town house: plaster and timber, a tiled hip roof with turned-up eaves. */
function house(k: Kit, bp: BuildingPart, full: boolean, r: () => number, rw: () => number, roofCol: number, storeys: number): void {
  const { gb, win, night, b } = k;
  const { w, d, h } = bp;
  const wood = r() < 0.3;
  const wall = wood ? mixc(0x9a7250, 0x6a4a34, r()) : pick(r, CREAM);
  if (!full) return plainBack(k, bp, r, rw, roofCol, wall);
  gb.surf = SURF.STONE;
  gb.box(0, 0.25, 0, w + 0.1, 0.5, d + 0.1, 0x7a7a74);
  gb.surf = wood ? SURF.BOARDS : SURF.PLASTER;
  gb.box(0, h / 2, 0, w, h, d, wall);
  gb.surf = SURF.TIMBER;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box((sx * w) / 2, h / 2, (sz * d) / 2, 0.2, h, 0.2, TIMBER);
  for (let s = 1; s <= storeys; s++) gb.box(0, s * STOREY - 0.05, d / 2 + 0.05, w + 0.1, 0.2, 0.1, TIMBER);
  // Door, a porch roof, windows with lattice, a gutter.
  const dx = Math.max(-w / 2 + 1.2, Math.min(w / 2 - 1.2, (r() - 0.5) * (w - 3)));
  gb.surf = SURF.BOARDS;
  gb.box(dx, 1.05, d / 2 + 0.06, 1.1, 2.1, 0.1, pick(r, [0x5a3a28, 0x3a4a5a, 0x6a2a20]));
  gb.surf = b.groundKind === 'snow' ? SURF.SNOW : SURF.TILES;
  gb.box(dx, 2.35, d / 2 + 0.45, 1.8, 0.1, 0.9, b.groundKind === 'snow' ? SNOW : mul(roofCol, 1.1));
  const n = Math.max(1, Math.floor(w / 2.8));
  for (let s = 0; s < storeys; s++)
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * (w / n);
      if (s === 0 && Math.abs(a - dx) < 1.4) continue;
      latticeWindow(k, a, s * STOREY + 1.75, d / 2, 1, 1.15, 1.1, lit(night, rw));
    }
  if (d > 6)
    for (const sx of [-1, 1]) if (r() < 0.7) {
      win.surf = SURF.GLASS;
      win.box(sx * (w / 2 + 0.03), 1.8, (r() - 0.5) * (d - 3), 0.04, 1.0, 1.2, lit(night, rw));
    }
  // A hedge-high stone-and-plaster base, an AC unit, a washing pole on the balcony.
  gb.surf = SURF.METAL;
  if (r() < 0.6) gb.box((r() - 0.5) * (w - 2), STOREY * Math.max(1, storeys - 1) + 0.6, d / 2 + 0.3, 0.9, 0.5, 0.4, 0xe0e2e0);
  roofOf(k, bp, roofCol, Math.min(w, d) * 0.3, 0.6, 0.4);
  // A chimney-like stack for the bath boiler on some.
  if (r() < 0.25) {
    gb.surf = SURF.METAL;
    gb.cylinder(w * 0.3, -d * 0.2, 0.18, 0.5, h + 1.2, 0x8a9094, 0, 0, 6);
  }
}

/** A farmhouse: low and wide under a thick roof, a verandah with paper doors, a storehouse alongside. */
function farmhouse(k: Kit, bp: BuildingPart, full: boolean, r: () => number, rw: () => number): void {
  const { gb, win, night, b } = k;
  const { w, d } = bp;
  const h = Math.min(bp.h, 4.6);
  const thatch = r() < 0.4;
  const winter = b.groundKind === 'snow';
  const wall = pick(r, [0xe4dccc, 0xd8ccb4, 0xc8b89a]);
  const roofCol = thatch ? 0x8a7a4c : pick(r, TILES);
  const b2: BuildingPart = { ...bp, h, roof: 'gable' };
  gb.surf = SURF.STONE;
  gb.box(0, 0.3, 0, w + 0.1, 0.6, d + 0.1, 0x7a7a74);
  gb.surf = SURF.PLASTER;
  gb.box(0, h / 2, 0, w, h, d, wall);
  gb.surf = SURF.TIMBER;
  for (let i = 0; i <= Math.round(w / 2.2); i++) gb.box(-w / 2 + (i * w) / Math.round(w / 2.2), h / 2, d / 2 + 0.05, 0.18, h, 0.1, TIMBER);
  gb.box(0, h - 0.1, d / 2 + 0.06, w + 0.1, 0.22, 0.1, TIMBER);
  if (full) {
    // Verandah (engawa) with sliding paper doors.
    gb.surf = SURF.BOARDS;
    gb.box(0, 0.65, d / 2 + 0.75, w - 0.6, 0.14, 1.5, 0x8a6a48);
    win.surf = SURF.GLASS;
    const bays = Math.max(2, Math.round(w / 2));
    for (let i = 0; i < bays; i++) win.box(-w / 2 + (i + 0.5) * (w / bays), 1.85, d / 2 + 0.04, w / bays - 0.2, 2.0, 0.04, night ? (rw() < 0.6 ? 0xffd890 : 0x40382c) : 0xe0dcc8);
  }
  gb.surf = winter ? SURF.SNOW : thatch ? SURF.GRAIN : SURF.TILES;
  const col = winter ? SNOW : roofCol;
  // A big hip-and-gable roof: a hip with a high ridge for thatch, a wide-eaved gable for tile.
  if (thatch) gb.flaredRoof(w / 2, d / 2, h + 0.05, Math.min(w, d) * 0.55, 0.95, 0.05, col, mul(col, 0.8));
  else gb.flaredRoof(w / 2, d / 2, h + 0.05, Math.min(w, d) * 0.36, 0.9, 0.3, col, mul(col, 0.7));
  void b2;
  if (full && r() < 0.5) {
    // The family's storehouse (kura): a small white block with a dark tile roof, at one end.
    const s = r() < 0.5 ? -1 : 1;
    gb.surf = SURF.PLASTER;
    gb.box(s * (w / 2 - 1.4), h + 0.9, -d * 0.1, 2.4, 1.8, 2.6, 0xf0ece4);
    gb.surf = winter ? SURF.SNOW : SURF.TILES;
    gb.flaredRoof(1.2, 1.3, h + 1.8, 0.9, 0.4, 0.2, winter ? SNOW : 0x2e3236);
  }
}

/** A wooden inn: dark boards, a white band, a railed balcony, wide eaves, lanterns at the door, steam from the bath house. */
function inn(k: Kit, bp: BuildingPart, full: boolean, r: () => number, rw: () => number, storeys: number): void {
  const { gb, night, b } = k;
  const { w, d, h } = bp;
  const winter = b.groundKind === 'snow';
  const wall = 0x8a6244;
  const roofCol = pick(r, [0x3e444c, 0x4a3a34]);
  gb.surf = SURF.STONE;
  gb.box(0, 0.3, 0, w + 0.1, 0.6, d + 0.1, 0x7a7a74);
  gb.surf = SURF.BOARDS;
  gb.box(0, h / 2, 0, w, h, d, wall);
  if (!full) {
    roofOf(k, bp, roofCol, Math.min(w, d) * 0.3, 0.8, 0.4);
    return;
  }
  gb.surf = SURF.PLASTER;
  for (let s = 0; s < storeys; s++) gb.box(0, s * STOREY + 2.7, d / 2 + 0.03, w + 0.02, 0.9, 0.04, 0xe8e0cc);
  // Windows with paper screens, the second floor with a balcony and railing.
  const n = Math.max(2, Math.floor(w / 2.4));
  for (let s = 0; s < storeys; s++)
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * (w / n);
      if (s === 0 && Math.abs(a) < 1.6) continue;
      latticeWindow(k, a, s * STOREY + 1.6, d / 2, 1, 1.2, 1.2, night ? 0xffd890 : 0xd8d4bc);
    }
  if (storeys >= 2) {
    gb.surf = SURF.BOARDS;
    gb.box(0, STOREY + 0.1, d / 2 + 0.65, w - 0.4, 0.14, 1.3, 0x8a6a48);
    gb.surf = SURF.TIMBER;
    gb.box(0, STOREY + 1.0, d / 2 + 1.25, w - 0.4, 0.08, 0.08, 0x3a2a20);
    for (let i = 0; i <= n; i++) gb.box(-w / 2 + 0.2 + (i * (w - 0.4)) / n, STOREY + 0.6, d / 2 + 1.25, 0.07, 0.9, 0.07, 0x3a2a20);
  }
  // The entrance: a gabled porch (karahafu) with noren and two lanterns.
  gb.surf = SURF.BOARDS;
  gb.box(0, 1.05, d / 2 + 0.06, 1.8, 2.1, 0.1, 0x2a1e18);
  gb.surf = winter ? SURF.SNOW : SURF.TILES;
  gb.flaredRoof(1.5, 0.9, 2.5, 0.6, 0.4, 0.3, winter ? SNOW : 0x2e3236);
  gb.surf = SURF.PLASTER;
  for (let i = 0; i < 3; i++) gb.box((i - 1) * 0.55, 1.7, d / 2 + 0.2, 0.5, 0.8, 0.03, 0x1f3a6a);
  lantern(gb, -1.8, 2.0, d / 2 + 0.5, night);
  lantern(gb, 1.8, 2.0, d / 2 + 0.5, night);
  // A big hip roof with wide eaves, and the chimney of the bath house.
  roofOf(k, bp, roofCol, Math.min(w, d) * 0.33, 0.95, 0.5);
  gb.surf = SURF.BRICK;
  gb.box(w * 0.3, h + 2.2, -d * 0.25, 0.7, 3.4, 0.7, 0x7a6a5e);
  void rw;
}

/** A shrine's small hall, office or storehouse: plaster or red walls, one low tiered roof. */
function smallHall(k: Kit, w: number, d: number, h: number, r: () => number, roofCol: number): void {
  const { gb, win, night, b } = k;
  const winter = b.groundKind === 'snow';
  const hh = Math.min(h, 3.8);
  const red = r() < 0.5;
  gb.surf = SURF.STONE;
  gb.box(0, 0.4, 0, w - 0.4, 0.8, d - 0.4, 0x8a867c);
  gb.surf = red ? SURF.BOARDS : SURF.PLASTER;
  gb.box(0, 0.8 + hh / 2, 0, w - 1.2, hh, d - 1.2, red ? 0x8a2a20 : 0xe8e0cc);
  win.surf = SURF.GLASS;
  win.box(0, 0.8 + hh * 0.5, (d - 1.2) / 2 + 0.03, (w - 1.2) * 0.5, hh * 0.5, 0.04, night ? 0xffc070 : 0x2a2420);
  gb.surf = winter ? SURF.SNOW : SURF.TILES;
  gb.flaredRoof((w - 1.2) / 2, (d - 1.2) / 2, 0.8 + hh, Math.min(w, d) * 0.28, 0.9, 0.5, winter ? SNOW : roofCol);
}

// ------------------------------------------------------------------ props

function prop(k: Kit, p: Plot, q: PropPart): void {
  const { gb, win, b, night } = k;
  const r = stream(q.seed, STYLE_SALT);
  const c = toWorld(p.x, p.z, p.rot, q.lx, q.lz);
  const season = seasonOf(b);
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  win.at(c.x, p.y + 0.03, c.z, p.rot);
  if (lotMarks(k, q)) return;
  if (drawFixture(k, p, q) || drawOldProp(k, p, q)) return;
  if (p.district === 'shrine' && (q.kind === 'wood' || q.kind === 'crate' || q.kind === 'pile')) {
    // The yard of a shrine is kept clear: stone lanterns stand where stacks would.
    stoneLantern(gb, win, 0, 0, 0, night, 1);
    return;
  }
  if (q.kind === 'tree') {
    // A garden tree (sakura, maple or a clipped pine), drawn from the tree cards with the stretch's other trees.
    const kind = Math.floor(r() * 4);
    gardenTrees.push({ x: c.x, y: p.y, z: c.z, h: q.h, kind: kind === 3 ? 'matsu' : kind === 2 ? 'maple' : 'sakura' });
    // (A few are persimmons, hung with fruit in autumn.)
    if (kind === 2 && season === 'autumn' && b.bareTrees !== true) {
      const s = q.h / 5;
      for (let i = 0; i < 6; i++) blob(gb, (r() - 0.5) * 2.4 * s, q.h * (0.4 + r() * 0.3), (r() - 0.5) * 2 * s, 0.14, 0xf08a1e, 0xd06a14, 1, 5);
    }
    return;
  }
  if (q.kind === 'shrub') {
    // Clipped azalea, pink in spring.
    const leaf = b.leafColor;
    const flower = season === 'spring' ? 0xe0509a : season === 'autumn' ? 0xa84a24 : mul(leaf, 1.1);
    blob(gb, 0, q.h * 0.42, 0, q.w * 0.62, flower, mul(leaf, 0.7), 0.7);
    return;
  }
  if (q.kind === 'wood') {
    // Firewood stacked under an eave, ends toward the road.
    gb.surf = SURF.TIMBER;
    for (let s = 0; s < 3; s++) gb.box(0, 0.25 + s * 0.38, 0, q.w - s * 0.4, 0.36, q.d * 0.8, mul(0x8a6a44, 0.8 + r() * 0.3));
    gb.surf = SURF.METAL;
    gb.box(0, 1.35, 0, q.w + 0.2, 0.06, q.d * 0.9, 0x4a6a8a);
    for (const sx of [-1, 1]) gb.box(sx * (q.w / 2), 0.7, 0, 0.1, 1.3, 0.1, 0x6a5a4a);
    return;
  }
  DEFAULT_HOOKS.prop(k, p, q);
}

/** Town-layout-4: a konbini's car park: bays painted on the lot with wheel stops, and bollards. */
function lotMarks(k: Kit, q: PropPart): boolean {
  const { gb } = k;
  if (q.kind === 'bays') {
    const n = Math.round(q.w / 2.5);
    gb.surf = SURF.CONCRETE;
    for (let i = 0; i <= n; i++) gb.box(-q.w / 2 + i * 2.5, 0.015, 0, 0.12, 0.02, q.d, 0xe8e8e0);
    gb.box(0, 0.015, -q.d / 2, q.w, 0.02, 0.12, 0xe8e8e0);
    for (let i = 0; i < n; i++) gb.box(-q.w / 2 + (i + 0.5) * 2.5, 0.06, -q.d / 2 + 0.8, 1.5, 0.12, 0.18, 0xb8b4aa);
    return true;
  }
  if (q.kind === 'bollard') {
    gb.surf = SURF.STEEL;
    gb.box(0, q.h / 2, 0, 0.16, q.h, 0.16, 0xd8c020);
    gb.box(0, q.h - 0.12, 0, 0.18, 0.08, 0.18, 0x2a2a2a);
    return true;
  }
  return false;
}

// ------------------------------------------------------------------ fences and gates

function fence(k: Kit, p: Plot, lay: PlotLayout): void {
  if (lay.fence === 'none') return;
  const { gb, win, night } = k;
  // (The kit's shrine compound; a temple of nipponLayout.ts has typed buildings and a roofed gate.)
  const shrine = p.district === 'shrine' && p.kind === 'compound' && !lay.buildings.some((q) => q.jp);
  const fz = p.d / 2 - 0.3;
  const c = toWorld(p.x, p.z, p.rot, 0, fz);
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  win.at(c.x, p.y + 0.03, c.z, p.rot);
  const h = lay.fenceH;
  const wallLen = (x0: number, x1: number) => {
    const len = x1 - x0;
    if (len < 0.4) return;
    const mid = (x0 + x1) / 2;
    if (lay.fence === 'wall' && !shrine && h >= 1.2) {
      // A plastered earthen wall with a small tile cap.
      gb.surf = SURF.PLASTER;
      gb.box(mid, h / 2, 0, len, h, 0.3, 0xe8e0cc);
      gb.surf = SURF.DRYSTONE;
      gb.box(mid, 0.2, 0, len, 0.4, 0.34, 0x8a867c);
      gb.surf = k.b.groundKind === 'snow' ? SURF.SNOW : SURF.TILES;
      gb.box(mid, h + 0.1, 0, len + 0.1, 0.18, 0.5, k.b.groundKind === 'snow' ? SNOW : 0x3e444c);
    } else if (shrine) {
      // The shrine's low fence: red rails between stone-topped posts.
      gb.surf = SURF.TIMBER;
      gb.box(mid, 0.9, 0, len, 0.12, 0.1, 0xc8321e);
      gb.box(mid, 0.45, 0, len, 0.1, 0.1, 0xc8321e);
      const n = Math.max(1, Math.round(len / 2.2));
      for (let i = 0; i <= n; i++) gb.box(x0 + (i / n) * len, 0.55, 0, 0.14, 1.1, 0.14, 0xc8321e);
    } else {
      gb.surf = SURF.DRYSTONE;
      gb.box(mid, h / 2, 0, len, h, 0.35, 0x8a867c);
      gb.box(mid, h + 0.05, 0, len + 0.1, 0.1, 0.45, 0xa09c90);
    }
  };
  if (lay.fence === 'hedge') {
    DEFAULT_HOOKS.fence(k, p, lay);
    return;
  }
  if (lay.gate === null) wallLen(-p.w / 2, p.w / 2);
  else {
    wallLen(-p.w / 2, lay.gate - 2.1);
    wallLen(lay.gate + 2.1, p.w / 2);
    if (shrine) {
      // The way in: two torii one behind the other, a pair of stone lanterns and guardian lions.
      // (Town-layout-2: each only where nothing else stands in its pillars or under its beams.)
      const y0 = p.y + 0.03;
      const g0 = toWorld(p.x, p.z, p.rot, lay.gate, p.d / 2 - 0.3);
      if (gateFree(k, g0.x, g0.z, p.rot, 4.2 / 2 + 0.5, 0.5)) torii(gb, g0.x, y0, g0.z, p.rot, 4.2, 4.6);
      if (p.d > 17) {
        const g1 = toWorld(p.x, p.z, p.rot, lay.gate, p.d / 2 - 7.3);
        if (gateFree(k, g1.x, g1.z, p.rot, 3.6 / 2 + 0.5, 0.5)) torii(gb, g1.x, y0, g1.z, p.rot, 3.6, 4.0);
      }
      for (const s of [-1, 1]) {
        const lq = toWorld(p.x, p.z, p.rot, lay.gate + s * 2.0, p.d / 2 - 3.9);
        komainu(gb, lq.x, y0, lq.z, p.rot, s < 0);
      }
      gb.at(c.x, y0, c.z, p.rot);
      for (const s of [-1, 1]) stoneLantern(gb, win, lay.gate + s * 3.4, 0, -1.6, night, 1.1);
    } else if (gateFree(k, toWorld(p.x, p.z, p.rot, lay.gate, fz).x, toWorld(p.x, p.z, p.rot, lay.gate, fz).z, p.rot, 2.85, 0.85)) {
      // A wooden gate with a small tiled roof (kabukimon).
      gb.surf = SURF.TIMBER;
      for (const s of [-1, 1]) gb.box(lay.gate + s * 2.1, 1.3, 0, 0.3, 2.6, 0.3, 0x4a3226);
      gb.box(lay.gate, 2.6, 0, 4.6, 0.25, 0.34, 0x4a3226);
      gb.surf = k.b.groundKind === 'snow' ? SURF.SNOW : SURF.TILES;
      gb.flaredRoof(2.3, 0.8, 2.75, 0.55, 0.2, 0.25, k.b.groundKind === 'snow' ? SNOW : 0x3e444c);
      gb.at(c.x, p.y + 0.03, c.z, p.rot);
    }
  }
}

// ------------------------------------------------------------------ paddies

function pad(k: Kit, p: Plot, lay: PlotLayout): void {
  if (p.kind !== 'field') return DEFAULT_HOOKS.pad(k, p, lay);
  const { gb, win, b } = k;
  const down = p.drop + 0.7;
  const stone = 0x8a867c;
  const hw = p.w / 2;
  const hd = p.d / 2;
  const season = seasonOf(b);
  gb.at(p.x, p.y, p.z, p.rot);
  win.at(p.x, p.y, p.z, p.rot);
  gb.surf = SURF.DRYSTONE;
  gb.box(0, -down / 2, 0, p.w, down, p.d, stone, stone);
  // The bund round it, grassy on top.
  gb.surf = SURF.GRAIN;
  const bund = mixc(b.groundColor, 0x5a4a30, 0.35);
  const grass = b.grassColor;
  const by = 0.34;
  gb.box(0, by / 2, hd - 0.3, p.w, by, 0.6, bund, grass);
  gb.box(0, by / 2, -hd + 0.3, p.w, by, 0.6, bund, grass);
  gb.box(hw - 0.3, by / 2, 0, 0.6, by, p.d - 1.2, bund, grass);
  gb.box(-hw + 0.3, by / 2, 0, 0.6, by, p.d - 1.2, bund, grass);
  const x0 = -hw + 0.6;
  const x1 = hw - 0.6;
  const z0 = -hd + 0.6;
  const z1 = hd - 0.6;
  if (season === 'spring') {
    // Flooded: a mirror of the sky; seedlings in rows, a drift of petals on the water.
    const sky = mixc(b.skyHorizon, b.skyTop, 0.35);
    win.surf = SURF.GLASS;
    win.quad([x0, 0.16, z1], [x1, 0.16, z1], [x1, 0.16, z0], [x0, 0.16, z0], b.night ? mul(sky, 0.5) : mixc(sky, 0xffffff, 0.12));
    const rows = Math.max(3, Math.floor(p.w / 1.3));
    gb.surf = SURF.GRAIN;
    for (let i = 0; i < rows; i++) {
      const x = x0 + ((i + 0.5) / rows) * (x1 - x0);
      for (let j = 0; j < 3; j++) {
        const za = z0 + 0.4 + (j * (z1 - z0)) / 3;
        gb.quad([x - 0.05, 0.19, za + (z1 - z0) / 3 - 0.9], [x + 0.05, 0.19, za + (z1 - z0) / 3 - 0.9], [x + 0.05, 0.19, za], [x - 0.05, 0.19, za], 0x4a8a2c);
      }
    }
    const r = stream(p.seed, STYLE_SALT);
    if (b.blossom)
      for (let i = 0; i < 6; i++) {
        const px = x0 + r() * (x1 - x0);
        const pz = z0 + r() * (z1 - z0);
        win.quad([px - 0.4, 0.17, pz + 0.3], [px + 0.4, 0.17, pz + 0.3], [px + 0.4, 0.17, pz - 0.3], [px - 0.4, 0.17, pz - 0.3], b.blossom.color);
      }
  } else {
    const col = season === 'summer' ? [0x62b03a, 0x7acc48] : season === 'autumn' ? [0xd8b24a, 0xe8c85a] : [0x6a5a44, 0x8a7a5a];
    const rows = Math.max(3, Math.floor(p.w / 0.9));
    gb.surf = SURF.GRAIN;
    gb.quad([x0, 0.14, z1], [x1, 0.14, z1], [x1, 0.14, z0], [x0, 0.14, z0], season === 'winter' ? 0xdfe5ea : season === 'summer' ? 0x5a8a38 : 0x8a7438);
    if (season !== 'winter')
      for (let i = 0; i < rows; i++) {
        const x = x0 + ((i + 0.5) / rows) * (x1 - x0);
        const top = season === 'summer' ? 0.7 : 0.9;
        gb.quad([x - 0.3, 0.14, z1], [x + 0.3, 0.14, z1], [x + 0.2, top, z1 - 0.1], [x - 0.2, top, z1 - 0.1], col[i % 2]);
        gb.quad([x - 0.3, 0.14, z0], [x + 0.3, 0.14, z0], [x + 0.2, top, z0 + 0.1], [x - 0.2, top, z0 + 0.1], col[i % 2], 0.9);
        gb.quad([x, 0.14, z1], [x, 0.14, z0], [x, top, z0], [x, top, z1], col[(i + 1) % 2], 0.95);
      }
  }
}

// ------------------------------------------------------------------ poles

/** A concrete utility pole: crossarms with insulators, pole transformers, a signboard, a street lamp on some. */
function pole(k: Kit, pl: Pole): void {
  const { gb, win, road, night } = k;
  const rx = road.dzs[pl.i] * pl.side;
  const rz = -road.dxs[pl.i] * pl.side;
  const yaw = Math.atan2(rx, rz);
  const hsh = hashOf(pl.x, pl.z);
  gb.at(pl.x, pl.y, pl.z, yaw);
  win.at(pl.x, pl.y, pl.z, yaw);
  gb.surf = SURF.CONCRETE;
  gb.cylinder(0, 0, 0.17, -0.3, 6.0, 0x9a988e, 0, 0, 8);
  gb.cylinder(0, 0, 0.13, 6.0, 8.5, 0x8e8c84, 0.12, 0x8e8c84, 8);
  gb.surf = SURF.STEEL;
  // Two crossarms for the power lines, a third lower one for the telephone cables: across
  // the line (local z, toward the road), so the strands (wires()) sit on them.
  gb.box(0, 7.5, 0, 0.12, 0.1, 2.1, 0x5a5c58);
  gb.box(0, 6.8, 0, 0.12, 0.1, 1.7, 0x5a5c58);
  gb.box(0, 6.1, 0, 0.1, 0.08, 1.2, 0x5a5c58);
  gb.surf = SURF.CONCRETE;
  for (const [y, z] of [[7.62, -0.9], [7.62, 0], [7.62, 0.9], [6.92, -0.7], [6.92, 0.7]]) gb.cylinder(0, z, 0.07, y, y + 0.22, 0xd8d8d0, 0.07, 0xd8d8d0, 5);
  // Transformers: one to three grey cans on the pole, on about a third of them.
  if (hsh % 3 === 0) {
    gb.surf = SURF.METAL;
    const n = 1 + (hsh % 7 === 0 ? 2 : 0);
    for (let i = 0; i < n; i++) gb.cylinder(0.42, (i - (n - 1) / 2) * 0.5, 0.26, 5.4, 6.4, 0x7a8086, 0.1, 0x7a8086, 8);
    gb.box(0.2, 6.4, 0, 0.1, 0.1, 1.0, 0x5a5c58);
    gb.box(-0.4, 5.0, 0, 0.3, 0.5, 0.22, 0x6a7a6a);
  }
  // A cable bundle with a spare coil, a yellow signboard, and now and then a lamp reaching over the road.
  gb.surf = SURF.METAL;
  if (hsh % 4 === 1) gb.cylinder(-0.3, 0, 0.28, 5.4, 5.62, 0x1e1e20, 0, 0, 8);
  gb.surf = SURF.PLASTER;
  gb.box(0.2, 3.3, 0.19, 0.4, 0.5, 0.04, 0xe8c030);
  if (hsh % 5 === 2) {
    gb.surf = SURF.STEEL;
    beam(gb, { x: 0, y: 6.4, z: 0.1 }, { x: 0, y: 7.0, z: 1.6 }, 0.06, 0x7a7c78);
    gb.box(0, 6.95, 1.7, 0.3, 0.1, 0.5, 0x6a6c68);
    win.surf = SURF.GLASS;
    win.box(0, 6.88, 1.72, 0.26, 0.04, 0.42, night ? 0xffe8b0 : 0x9a9c98);
  }
}

/** The line's last pole: a stay wire down to an anchor beyond it, a yellow guard on its foot. */
function stay(k: Kit, pl: Pole): void {
  const { gb, road } = k;
  if (!pl.stay) return;
  gb.at(0, 0, 0, 0);
  let reach = 3.6;
  // (Pulled in where the road bends round onto the anchor.)
  while (reach > 0.8 && road.distanceToRoad(pl.x + pl.stay.x * reach, pl.z + pl.stay.z * reach) < road.halfAt(pl.i) + 0.5) reach -= 0.7;
  const at = { x: pl.x + pl.stay.x * reach, z: pl.z + pl.stay.z * reach };
  const foot = { x: at.x, y: road.heightAt(at.x, at.z), z: at.z };
  const head = { x: pl.x, y: pl.y + 7.4, z: pl.z };
  gb.surf = SURF.STEEL;
  beam(gb, foot, head, 0.05, 0x2a2a2e);
  const t = 1.5 / Math.max(head.y - foot.y, 1.6);
  beam(gb, foot, { x: foot.x + (head.x - foot.x) * t, y: foot.y + (head.y - foot.y) * t, z: foot.z + (head.z - foot.z) * t }, 0.16, 0xe8c020);
}

// ------------------------------------------------------------------ connectors

function link(k: Kit, l: Link): void {
  switch (l.kind) {
    case 'wires':
      return wires(k, l);
    case 'arcade':
      DEFAULT_HOOKS.link(k, l);
      return arcadeExtras(k, l);
    case 'overpass':
      return overpass(k, l);
    case 'steps':
      DEFAULT_HOOKS.link(k, l);
      return stepsExtras(k, l);
    default:
      DEFAULT_HOOKS.link(k, l);
  }
}

/** The plots whose houses this stretch has drawn, for the drop lines to find their walls. */
const drawnPlots = new WeakMap<Kit, Map<number, Plot>>();

/** The nearest point on a front wall of a plot's houses, seen from a pole, just under its eaves; null when too far. */
function houseWall(k: Kit, id: number, from: P3): P3 | null {
  const p = drawnPlots.get(k)?.get(id);
  if (!p) return null;
  let best: P3 | null = null;
  let near = 18;
  for (const b of layoutPlot(p, 'japan').buildings) {
    if (b.h < 2.4) continue;
    for (const t of [-0.35, 0, 0.35]) {
      const q = toWorld(p.x, p.z, p.rot, b.lx + t * b.w, b.lz + b.d / 2 - 0.05);
      const d = Math.hypot(q.x - from.x, q.z - from.z);
      if (d < near) {
        near = d;
        best = { x: q.x, y: p.y + Math.min(b.h - 0.5, from.y - p.y - 0.4), z: q.z };
      }
    }
  }
  return best;
}

/** Overhead lines: three strands from arm to arm, a slack spare run beside them, drops to houses as one thin line. */
function wires(k: Kit, l: Link): void {
  const a: P3 = { x: l.a.x, y: l.a.y, z: l.a.z };
  const b: P3 = { x: l.b.x, y: l.b.y, z: l.b.z };
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const pole2pole = l.a.pole !== undefined && l.b.pole !== undefined;
  const base = Math.min(1.4, Math.max(0.12, len * 0.028));
  const clamp = (sag: number, dy = 0) => (l.over !== undefined ? Math.max(0, Math.min(sag, Math.min(a.y, b.y) + dy - l.over - 0.1)) : sag);
  k.gb.surf = SURF.STEEL;
  if (!pole2pole) {
    // A drop from a pole to a house: it must land on a wall, or it isn't strung.
    const wall = l.b.plot !== undefined ? houseWall(k, l.b.plot, a) : null;
    if (wall) rope(k.gb, a, wall, 0.2, 0.05, 0x1a1a1c, 5);
    return;
  }
  // Where each end's crossarms point: across the road, as pole() sets them.
  const arm = (p: P3): [number, number] => {
    const i = Math.max(0, k.road.nearestIndex(p.x, p.z));
    return [-k.road.dzs[i], k.road.dxs[i]];
  };
  const [ax, az] = arm(a);
  const [bx, bz] = arm(b);
  const n = Math.min(10, Math.max(3, Math.ceil(len / 4)));
  // Across the arm: three strands 0.9 m apart (power), a lower pair (telephone) that sag more.
  for (const s of [-1, 0, 1]) {
    const o = s * 0.9;
    rope(k.gb, { x: a.x + ax * o, y: a.y + 0.12, z: a.z + az * o }, { x: b.x + bx * o, y: b.y + 0.12, z: b.z + bz * o }, clamp(base), 0.055, 0x1a1a1c, n);
  }
  for (const s of [-1, 1]) {
    const o = s * 0.6;
    rope(k.gb, { x: a.x + ax * o, y: a.y - 1.4, z: a.z + az * o }, { x: b.x + bx * o, y: b.y - 1.4, z: b.z + bz * o }, clamp(base * 1.35, -1.4), 0.05, 0x2a2a2e, n);
  }
  // The odd stray run: a thick cable bundle slung low between the poles.
  if (hashOf(a.x, a.z) % 3 === 0) rope(k.gb, { x: a.x, y: a.y - 2.1, z: a.z }, { x: b.x, y: b.y - 2.1, z: b.z }, clamp(base * 1.7, -2.1), 0.14, 0x1e1e22, n);
}

/** The shotengai's gate signs at both ends, banners on the ribs. */
function arcadeExtras(k: Kit, l: Link): void {
  const { gb, win, night, b } = k;
  const a: P3 = { x: l.a.x, y: l.a.y, z: l.a.z };
  const e: P3 = { x: l.b.x, y: l.b.y, z: l.b.z };
  const dx = e.x - a.x;
  const dz = e.z - a.z;
  const ln = Math.hypot(dx, dz) || 1;
  const ax = dx / ln;
  const az = dz / ln;
  // Along the road is across the link.
  const nx = -az;
  const nz = ax;
  const W = 7;
  const sign = pick(stream(hashOf(a.x, a.z), STYLE_SALT), SIGN);
  const season = seasonOf(b);
  const banner = season === 'spring' ? 0xf0a8c0 : season === 'autumn' ? 0xd86a2a : 0xe8e0d0;
  const mid = { x: a.x + dx * 0.5, y: a.y + (e.y - a.y) * 0.5 + 0.95, z: a.z + dz * 0.5 };
  for (const s of [-1, 1]) {
    // A name board across each end of the arcade, facing along the road.
    const sx = mid.x + nx * s * (W / 2);
    const sz = mid.z + nz * s * (W / 2);
    gb.at(sx, mid.y, sz, Math.atan2(-az, ax));
    win.at(sx, mid.y, sz, Math.atan2(-az, ax));
    gb.surf = SURF.GRAIN;
    gb.box(0, 0, 0, ln - 1.6, 0.9, 0.3, 0x2a1e18);
    win.surf = SURF.GLASS;
    win.box(0, 0, s * 0.17, ln - 2.4, 0.62, 0.03, night ? mixc(sign, 0xffffff, 0.35) : mul(sign, 0.8));
  }
  // Banners hanging from alternate ribs.
  const along = Math.max(2, Math.round(ln / 2.6));
  gb.at(0, 0, 0, 0);
  gb.surf = SURF.PLASTER;
  for (let i = 1; i < along; i += 2) {
    const t = i / along;
    for (const s of [-1, 1]) {
      const px = a.x + dx * t + nx * s * (W / 2 - 0.5);
      const pz = a.z + dz * t + nz * s * (W / 2 - 0.5);
      const py = a.y + (e.y - a.y) * t + 0.4;
      gb.quadW([px - ax * 0.28, py, pz - az * 0.28], [px + ax * 0.28, py, pz + az * 0.28], [px + ax * 0.28, py - 1.2, pz + az * 0.28], [px - ax * 0.28, py - 1.2, pz - az * 0.28], banner);
    }
  }
}

/** (The red arched bridges used to be footbridges over the road; they belong over water only.
 *  Kept for the caller in nippon.ts.) */
export function redBridges(_on: boolean): void {}

/**
 * A Japanese pedestrian overpass (hodōkyō), placed by yards.ts: a painted steel deck with
 * railings from one verge to the other, on columns, and a flight of stairs at each end that
 * runs along the road down to the verge (forward on the first end, back on the second).
 */
function overpass(k: Kit, l: Link): void {
  const { gb, win, night } = k;
  const a: P3 = { x: l.a.x, y: l.a.y, z: l.a.z };
  const b: P3 = { x: l.b.x, y: l.b.y, z: l.b.z };
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const ln = Math.hypot(dx, dz) || 1;
  // Across the road (a to b), and along it.
  const ux = dx / ln;
  const uz = dz / ln;
  const tx = -uz;
  const tz = ux;
  const paint = pick(stream(hashOf(a.x, a.z), STYLE_SALT), [0x8fb8a8, 0x9ab4c8, 0xd8d0b8]);
  const trim = mul(paint, 0.72);
  const steel = 0x6a7276;
  const tread = 0x7c8286;
  /** `s` m across from end `e` (towards the road's middle is +), `t` m along the road. */
  const at = (e: P3, into: number, s: number, t: number, y: number): P3 => ({ x: e.x + ux * into * s + tx * t, y, z: e.z + uz * into * s + tz * t });
  const v = (p: P3): V3 => [p.x, p.y, p.z];
  const quad = (p: P3, q: P3, r: P3, s: P3, hex: number) => gb.quadW(v(p), v(q), v(r), v(s), hex);
  const deckY = a.y;
  const HW = 0.9; // half the deck's width, along the road
  const SW = FOOT_W / 2;

  // The girder: floor, underside and a deep painted face either side, out over both landings.
  gb.surf = SURF.METAL;
  const a0 = at(a, 1, -SW, 0, deckY);
  const b0 = at(b, -1, -SW, 0, deckY);
  const side = (p: P3, t: number, y: number): P3 => ({ x: p.x + tx * t, y, z: p.z + tz * t });
  quad(side(a0, -HW, deckY), side(b0, -HW, deckY), side(b0, HW, deckY), side(a0, HW, deckY), tread);
  quad(side(a0, HW, deckY - 0.35), side(b0, HW, deckY - 0.35), side(b0, -HW, deckY - 0.35), side(a0, -HW, deckY - 0.35), trim);
  for (const t of [-HW, HW]) quad(side(a0, t, deckY - 0.35), side(b0, t, deckY - 0.35), side(b0, t, deckY + 0.06), side(a0, t, deckY + 0.06), paint);
  // A name plate over the middle of the road, facing each way.
  const mid = at(a, 1, ln / 2, 0, deckY - 0.17);
  for (const t of [-HW - 0.03, HW + 0.03]) {
    const w = Math.min(2.6, ln * 0.35) / 2;
    const p = (s: number, y: number): V3 => [mid.x + ux * s + tx * t, mid.y + y, mid.z + uz * s + tz * t];
    gb.quadW(p(-w, -0.13), p(w, -0.13), p(w, 0.13), p(-w, 0.13), 0x2a5aa0);
    gb.quadW(p(-w * 0.8, -0.03), p(w * 0.8, -0.03), p(w * 0.8, 0.04), p(-w * 0.8, 0.04), 0xe8eef2);
  }
  /** A railing from p to q: top and knee rails, balusters. */
  const rail = (p: P3, q: P3) => {
    gb.surf = SURF.STEEL;
    const n = Math.max(1, Math.round(Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) / 0.45));
    const up = (r: P3, h: number): P3 => ({ x: r.x, y: r.y + h, z: r.z });
    beam(gb, up(p, 1.05), up(q, 1.05), 0.08, paint);
    beam(gb, up(p, 0.18), up(q, 0.18), 0.05, trim);
    for (let i = 0; i <= n; i++) {
      const r = { x: p.x + ((q.x - p.x) * i) / n, y: p.y + ((q.y - p.y) * i) / n, z: p.z + ((q.z - p.z) * i) / n };
      beam(gb, up(r, 0.06), up(r, 1.05), i % 4 === 0 ? 0.08 : 0.04, i % 4 === 0 ? paint : trim);
    }
  };
  for (const t of [-HW, HW]) rail(side(at(a, 1, SW, 0, deckY), t, deckY), side(at(b, -1, SW, 0, deckY), t, deckY));

  // The two ends: a landing, its stairs, the columns under them.
  for (const [end, into, dir] of [[a, 1, 1], [b, -1, -1]] as [P3, number, number][]) {
    // (Town-layout-4: on a forecourt where one runs under its foot, else the ground.)
    const fp = at(end, into, 0, dir * FOOT_RUN, 0);
    const g = k.plots ? walkedAt([...k.plots.values()], k.road, fp.x, fp.z) : k.ground(fp.x, fp.z);
    const drop = deckY - g;
    const top = HW; // the flight starts where the deck's edge is
    const run = FOOT_RUN - top;
    const P = (s: number, t: number, y: number) => at(end, into, s, dir * t, y);
    // The landing on the deck's end: railed on its outside and its back.
    gb.surf = SURF.METAL;
    quad(P(-SW, -HW, deckY + 0.01), P(SW, -HW, deckY + 0.01), P(SW, top, deckY + 0.01), P(-SW, top, deckY + 0.01), tread);
    rail(P(-SW, -HW, deckY), P(-SW, top, deckY));
    rail(P(-SW, -HW, deckY), P(SW, -HW, deckY));
    // Treads and risers.
    const steps = Math.max(8, Math.round(drop / 0.19));
    gb.surf = SURF.METAL;
    for (let i = 0; i < steps; i++) {
      const t0 = top + (run * i) / steps;
      const t1 = top + (run * (i + 1)) / steps;
      const y0 = deckY - (drop * i) / steps;
      const y1 = deckY - (drop * (i + 1)) / steps;
      quad(P(-SW, t0, y0), P(SW, t0, y0), P(SW, t1, y0), P(-SW, t1, y0), tread);
      quad(P(-SW, t1, y0), P(SW, t1, y0), P(SW, t1, y1), P(-SW, t1, y1), mul(tread, 0.72));
    }
    // (Town-layout-4: a concrete plinth under the foot, down to the lowest ground at its corners.)
    let low = g;
    for (const s of [-SW - 0.1, 0, SW + 0.1]) for (const t of [FOOT_RUN - 0.6, FOOT_RUN + 0.3]) low = Math.min(low, k.ground(P(s, t, 0).x, P(s, t, 0).z));
    {
      const c = P(0, FOOT_RUN - 0.15, 0);
      const yaw = Math.atan2(tx, tz);
      gb.surf = SURF.CONCRETE;
      gb.at(c.x, 0, c.z, yaw);
      gb.box(0, (low - 0.2 + g) / 2, 0, 2 * SW + 0.2, g - (low - 0.2), 0.9, 0x9a968e);
      gb.at(0, 0, 0, 0);
    }
    if (townLog.on) {
      const f = P(0, FOOT_RUN, 0);
      const t = P(0, top, 0);
      const ax = ux * into * SW;
      const az = uz * into * SW;
      townLog.flights.push({ kind: 'footbridge', foot: { x: f.x, z: f.z, ax, az, y: g, bottom: low - 0.2 }, top: { x: t.x, z: t.z, ax, az, y: deckY, bottom: deckY - 0.45 }, sides: [] });
      townLog.things.push({ kind: 'footbridge-foot', box: flightBox(t, P(0, FOOT_RUN + 0.3, 0), SW + 0.1), plots: [] });
    }
    // Stringers closing the sides, and the underside.
    gb.surf = SURF.METAL;
    for (const s of [-SW, SW]) quad(P(s, top, deckY - 0.45), P(s, FOOT_RUN, g - 0.45), P(s, FOOT_RUN, g + 0.12), P(s, top, deckY + 0.12), paint);
    quad(P(-SW, top, deckY - 0.45), P(SW, top, deckY - 0.45), P(SW, FOOT_RUN, g - 0.45), P(-SW, FOOT_RUN, g - 0.45), trim);
    for (const s of [-SW, SW]) rail(P(s, top, deckY), P(s, FOOT_RUN, g));
    // Columns under the landing and halfway down.
    gb.surf = SURF.STEEL;
    for (const t of [0, FOOT_RUN * 0.5]) {
      const y = t ? deckY - (drop * (t - top)) / run : deckY;
      const c = P(0, t, 0);
      const foot = k.ground(c.x, c.z);
      if (y - foot < 1) continue;
      beam(gb, { x: c.x, y: foot - 0.2, z: c.z }, { x: c.x, y: y - 0.35, z: c.z }, t ? 0.22 : 0.4, steel);
      gb.box(c.x, foot + 0.1, c.z, 0.7, 0.2, 0.7, 0x9a968e);
    }
    // A lamp on the landing.
    const lamp = P(-SW + 0.08, -HW + 0.08, deckY);
    beam(gb, lamp, { x: lamp.x, y: deckY + 2.2, z: lamp.z }, 0.08, trim);
    win.surf = SURF.GLASS;
    win.box(lamp.x, deckY + 2.3, lamp.z, 0.22, 0.2, 0.22, night ? 0xffe2a0 : 0xd8dcd8);
  }
}

/** Shrine steps: a pair of stone lanterns at the top, a torii at the foot of a long flight. */
function stepsExtras(k: Kit, l: Link): void {
  const { gb, win, night } = k;
  let a: P3 = { x: l.a.x, y: l.a.y, z: l.a.z };
  let b: P3 = { x: l.b.x, y: l.b.y, z: l.b.z };
  if (a.y > b.y) [a, b] = [b, a];
  const dy = b.y - a.y;
  if (dy < 0.8) return;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const ln = Math.hypot(dx, dz) || 1;
  const nx = -dz / ln;
  const nz = dx / ln;
  gb.at(0, 0, 0, 0);
  for (const s of [-1, 1]) stoneLantern(gb, win, b.x + nx * s * 1.5, b.y, b.z + nz * s * 1.5, night, 0.9);
  // (Town-layout-2: only up to a shrine; the foot stands in the lane, never on a car park or in a house.)
  const lower = l.a.y <= l.b.y ? l.a : l.b;
  const foot = lower.plot !== undefined ? k.plots?.get(lower.plot) : undefined;
  const gx = a.x + (dx / ln) * 0.6;
  const gz = a.z + (dz / ln) * 0.6;
  const rot = Math.atan2(dx, dz) + Math.PI;
  if (dy > 2 && foot?.district === 'shrine' && foot.kind !== 'parking' && gateFree(k, gx, gz, rot, 3.4 / 2 + 0.5, 0.5)) torii(gb, gx, a.y, gz, rot, 3.4, 3.8);
}

/** Town-layout-2 (#4): a gate's footprint (pillars, beam span, roof) clear of everything else of
 *  the town and of the gates already placed; if so it is claimed. */
function gateFree(k: Kit, x: number, z: number, rot: number, hw: number, hd: number): boolean {
  if (!k.fabric) return true;
  const g = { x, z, rot, hw, hd };
  if (!gateClear(g, k.fabric, k.fam, k.road, k.gates ?? [], k.plots?.values())) return false;
  k.gates?.push(g);
  if (townLog.on) townLog.things.push({ kind: 'gate', box: g, plots: [] });
  return true;
}

export const NIPPON_HOOKS: Partial<TownHooks> = { building, prop, fence, pad, pole, stay, link };

export { paletteFor };
