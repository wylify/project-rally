// The buildings of the Japanese towns (BuildingPart.jp, nipponLayout.ts):
// narrow machiya, small shops, modern houses, small apartment blocks,
// garages and sheds, storehouses, gassho and tiled farmhouses, ryokan, the
// onsen bathhouse, and a temple's gate, hall and bell house. All are drawn in
// the part's own frame (gb.at set by the caller: origin at the footprint's
// centre on the pad, +z the street face) into the town kit's merged builders,
// so they add no draw calls.
//
// The parts (walls, windows, roofs, balconies, shutters, signs) are small
// functions on purpose: a later, bigger city can reuse them.

import * as THREE from 'three';
import { SURF } from './atlas';
import type { Surf } from './atlas';
import { lantern, pagoda, templeHall } from './asianMesh';
import { beam } from './highlandMesh';
import { stream } from './noise';
import type { GB } from './structures';
import type { BuildingPart } from './townKit';
import type { Kit } from './townKitMesh';

type V3 = [number, number, number];

const HOUSE_SALT = 0x1d4f6a93;
const ST = 3.2;

export const mul = (hex: number, k: number) => new THREE.Color(hex).multiplyScalar(k).getHex();
export const mixc = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
const pick = <T>(r: () => number, a: T[]): T => a[Math.floor(r() * a.length)];

export const SNOW = 0xeef2f6;
const TILE = [0x3e444c, 0x3e444c, 0x353a40, 0x4a5258, 0x5a463c, 0x3a4a6a, 0x46403a];
const METAL_ROOF = [0x4a5a6a, 0x7a3a2a, 0x3a5a4a, 0x55585c, 0x2a4a7a, 0x6a6058, 0x8a4a30];
const DARK_WOOD = [0x4a3226, 0x3e2a20, 0x5a3c2a, 0x2e2420];
const PLASTER = [0xf0eadc, 0xe8e0cc, 0xf4efe4, 0xe0d6c0];
const OCHRE = [0xc8a070, 0xb88a5a, 0xd0b080];
const SIDING = [0xd8d4c8, 0xc8ccd0, 0xe4dccc, 0xb8c0c4, 0xbcc8d0, 0xd8c8a8, 0xa89070, 0xe8e4dc, 0x9aa4a8, 0xd0c0b0];
const NOREN = [0x1f3a6a, 0x8a1f1f, 0x1f4a34, 0x2a2a30, 0xe8e0d0, 0x6a2a5a];
const SIGN = [0xd83a30, 0x2a6ac0, 0x3aa05a, 0xe8902a, 0xe8e0d0, 0xf0d030, 0x8a2a6a];
const AWNING = [0x2a6a3a, 0xa82a22, 0x2a4a8a, 0xd8a030, 0x6a3a2a, 0x3a3a3a];
const CLOTH = [0xe8d0d8, 0xc0d8e8, 0xe8e0b8, 0xffffff, 0x9ab8d8, 0xe8a8a0, 0x8ab88a, 0xf0f0f0];
const TIMBER = 0x3a2a20;

function winter(k: Kit): boolean {
  return k.b.groundKind === 'snow';
}

function lit(night: boolean, r: () => number, on = 0.6): number {
  return night ? (r() < on ? pick(r, [0xffd27a, 0xffe0a0, 0xfff0d0, 0xd8e8ff]) : 0x2a2a30) : pick(r, [0x2a343e, 0x34404a, 0x3a4650]);
}

// ------------------------------------------------------------------ parts

/** A wall box with a stone foot. */
export function walls(gb: GB, w: number, d: number, h: number, hex: number, surf: Surf, foot = 0.45): void {
  gb.surf = SURF.STONE;
  gb.box(0, foot / 2, 0, w + 0.08, foot, d + 0.08, 0x6e6c66);
  gb.surf = surf;
  gb.box(0, (h + foot) / 2, 0, w, h - foot, d, hex);
}

/** A plain window on the street face (z = zf): glass and an aluminium or timber frame. */
export function window(k: Kit, x: number, y: number, zf: number, w: number, h: number, glass: number, frame = 0x8a8e90, sill = true): void {
  const { gb, win } = k;
  win.surf = SURF.GLASS;
  win.box(x, y, zf + 0.04, w, h, 0.04, glass);
  gb.surf = SURF.STEEL;
  gb.box(x, y + h / 2 + 0.03, zf + 0.06, w + 0.1, 0.06, 0.06, frame);
  gb.box(x, y, zf + 0.065, 0.05, h, 0.04, frame);
  if (sill) gb.box(x, y - h / 2 - 0.04, zf + 0.08, w + 0.14, 0.07, 0.12, frame);
}

/** Vertical timber slats (koshi) over a lit or dark opening: the face of a machiya. */
export function koshi(k: Kit, x: number, y: number, zf: number, w: number, h: number, glow: number, slat = TIMBER): void {
  const { gb, win } = k;
  win.surf = SURF.GLASS;
  win.box(x, y, zf + 0.04, w, h, 0.04, glow);
  gb.surf = SURF.TIMBER;
  const n = Math.max(3, Math.round(w / 0.16));
  for (let i = 0; i <= n; i++) gb.box(x - w / 2 + (i * w) / n, y, zf + 0.1, 0.05, h, 0.06, slat);
  gb.box(x, y + h / 2 + 0.05, zf + 0.1, w + 0.12, 0.1, 0.1, slat);
  gb.box(x, y - h / 2 - 0.05, zf + 0.1, w + 0.12, 0.1, 0.1, slat);
}

/** A sloping tiled or metal eave (hisashi) across the street face at height y. */
export function hisashi(gb: GB, w: number, y: number, zf: number, out: number, hex: number, surf: Surf): void {
  gb.surf = surf;
  gb.quad([-w / 2, y + 0.3, zf], [w / 2, y + 0.3, zf], [w / 2, y, zf + out], [-w / 2, y, zf + out], hex);
  gb.box(0, y - 0.04, zf + out - 0.03, w, 0.1, 0.08, mul(hex, 0.6));
}

/** A rolling shutter (half up or down) in a shop or garage front. */
export function shutter(k: Kit, x: number, zf: number, w: number, h: number, open: number, glow: number): void {
  const { gb, win } = k;
  const down = h * (1 - open);
  win.surf = SURF.GLASS;
  if (open > 0.05) win.box(x, (h - down) / 2, zf + 0.03, w, h - down, 0.04, glow);
  gb.surf = SURF.METAL;
  if (down > 0.05) {
    gb.box(x, h - down / 2, zf + 0.06, w, down, 0.06, 0xb0b4b4);
    for (let y = h - 0.15; y > h - down; y -= 0.3) gb.box(x, y, zf + 0.1, w, 0.03, 0.02, 0x8a8e8e);
  }
  gb.box(x, h + 0.18, zf + 0.12, w + 0.2, 0.36, 0.24, 0x9a9e9e);
}

/** An outdoor AC unit on a bracket. */
export function acUnit(gb: GB, x: number, y: number, zf: number): void {
  gb.surf = SURF.METAL;
  gb.box(x, y, zf + 0.22, 0.8, 0.55, 0.32, 0xe4e6e2);
  gb.box(x + 0.12, y, zf + 0.39, 0.42, 0.42, 0.02, 0x6a6e70);
  gb.box(x, y - 0.32, zf + 0.2, 0.86, 0.05, 0.4, 0x8a8e8e);
}

/** A balcony slab with a railing (metal or opaque panel), and washing hung out on some. */
export function balcony(k: Kit, x: number, y: number, zf: number, w: number, deep: number, panel: number | null, r: () => number, laundry: boolean): void {
  const { gb } = k;
  gb.surf = SURF.CONCRETE;
  gb.box(x, y, zf + deep / 2, w, 0.16, deep, 0xc8c6c0);
  if (panel !== null) {
    gb.surf = SURF.CONCRETE;
    gb.box(x, y + 0.6, zf + deep - 0.04, w, 1.0, 0.08, panel);
    for (const s of [-1, 1]) gb.box(x + (s * w) / 2, y + 0.6, zf + deep / 2, 0.08, 1.0, deep, panel);
  } else {
    gb.surf = SURF.STEEL;
    gb.box(x, y + 1.05, zf + deep - 0.03, w, 0.06, 0.06, 0x7a7e80);
    const n = Math.max(2, Math.round(w / 0.5));
    for (let i = 0; i <= n; i++) gb.box(x - w / 2 + (i * w) / n, y + 0.55, zf + deep - 0.03, 0.03, 1.0, 0.03, 0x7a7e80);
  }
  if (laundry) {
    // A pole across the balcony, futons and shirts on it.
    gb.surf = SURF.STEEL;
    gb.box(x, y + 1.75, zf + deep * 0.55, w - 0.2, 0.04, 0.04, 0xb0b4b4);
    gb.surf = SURF.PLASTER;
    let a = x - w / 2 + 0.3;
    while (a < x + w / 2 - 0.5) {
      const cw = 0.35 + r() * 0.5;
      const ch = 0.45 + r() * 0.5;
      if (r() < 0.75) gb.box(a + cw / 2, y + 1.73 - ch / 2, zf + deep * 0.55, cw, ch, 0.03, pick(r, CLOTH));
      a += cw + 0.1;
    }
    if (panel !== null && r() < 0.4) gb.box(x + (r() - 0.5) * (w - 1.6), y + 1.1, zf + deep + 0.02, 1.4, 0.5, 0.12, pick(r, [0xe8e0c8, 0xd0e0f0, 0xf0d0d8]));
  }
}

/** A shop sign board across the face, its panel lit at night. */
export function signBoard(k: Kit, x: number, y: number, zf: number, w: number, h: number, hex: number): void {
  const { gb, win, night } = k;
  gb.surf = SURF.METAL;
  gb.box(x, y, zf + 0.08, w, h, 0.12, 0x2a2a2e);
  win.surf = SURF.GLASS;
  win.box(x, y, zf + 0.16, w - 0.16, h - 0.14, 0.03, night ? mixc(hex, 0xffffff, 0.3) : mul(hex, 0.85));
}

/** A canvas awning sloping out over a shop front. */
export function awning(gb: GB, x: number, y: number, zf: number, w: number, out: number, hex: number): void {
  gb.surf = SURF.PLASTER;
  gb.quad([x - w / 2, y + 0.5, zf + 0.02], [x + w / 2, y + 0.5, zf + 0.02], [x + w / 2, y, zf + out], [x - w / 2, y, zf + out], hex);
  gb.box(x, y - 0.12, zf + out, w, 0.25, 0.03, mul(hex, 0.85));
}

/**
 * A gable roof over w×d at eave height h: the ridge along x (parallel to the
 * street) or along z (the gable to the street). Sides overhang by `side`
 * (small for terraced houses, so neighbours' eaves never lie in one plane).
 */
export function gable(gb: GB, w: number, d: number, h: number, rise: number, over: number, side: number, ridgeX: boolean, hex: number, surf: Surf, gableHex: number, gableSurf: Surf): void {
  const S = (ridgeX ? d : w) / 2;
  const L = (ridgeX ? w : d) / 2;
  const P = (a: number, y: number, b: number): V3 => (ridgeX ? [a, y, b] : [b, y, a]);
  const slope = rise / S;
  const ye = h - over * slope;
  const Lo = L + side;
  gb.surf = surf;
  // (The winding of the slopes is the same whichever way the ridge runs: the quads face up either way.)
  const q = (a: V3, b: V3, c: V3, e: V3, kk: number) => (ridgeX ? gb.quad(a, b, c, e, hex, kk) : gb.quad(e, c, b, a, hex, kk));
  q(P(-Lo, ye, S + over), P(Lo, ye, S + over), P(Lo, h + rise, 0), P(-Lo, h + rise, 0), 1);
  q(P(Lo, ye, -S - over), P(-Lo, ye, -S - over), P(-Lo, h + rise, 0), P(Lo, h + rise, 0), 0.86);
  // Thickness at the eaves and the verges.
  gb.surf = SURF.TIMBER;
  for (const s of [-1, 1]) {
    const e = P(0, ye - 0.08, s * (S + over));
    gb.box(e[0], e[1], e[2], ridgeX ? 2 * Lo : 0.1, 0.16, ridgeX ? 0.1 : 2 * Lo, mul(hex, 0.55));
  }
  gb.surf = gableSurf;
  for (const s of [-1, 1]) gb.tri(P(s * L, h, S), P(s * L, h, -S), P(s * L, h + rise, 0), gableHex, 0.95);
  // Verge boards.
  gb.surf = SURF.TIMBER;
  for (const s of [-1, 1])
    for (const t of [-1, 1]) {
      const a = P(s * (Lo + 0.02), ye, t * (S + over));
      const b = P(s * (Lo + 0.02), h + rise, 0);
      gb.quad(a, b, [b[0], b[1] - 0.2, b[2]], [a[0], a[1] - 0.2, a[2]], mul(hex, 0.6), 0.9);
    }
  // The ridge cap.
  gb.surf = surf;
  const top = P(0, h + rise + 0.06, 0);
  gb.box(top[0], top[1], top[2], ridgeX ? 2 * Lo : 0.3, 0.16, ridgeX ? 0.3 : 2 * Lo, mul(hex, 0.75));
}

/** A lean-to (single slope) roof: high at the back, low at the street. */
export function monoPitch(gb: GB, w: number, d: number, h: number, rise: number, over: number, hex: number, wall: number, wallSurf: Surf): void {
  gb.surf = SURF.METAL;
  gb.quad([-w / 2 - over, h, d / 2 + over], [w / 2 + over, h, d / 2 + over], [w / 2 + over, h + rise, -d / 2 - over], [-w / 2 - over, h + rise, -d / 2 - over], hex);
  gb.surf = wallSurf;
  for (const s of [-1, 1]) gb.tri([(s * w) / 2, h, d / 2], [(s * w) / 2, h, -d / 2], [(s * w) / 2, h + rise * (1 - over / (d + 2 * over)), -d / 2], wall, 0.95);
  gb.box(0, h + rise / 2, -d / 2, w, rise, 0.05, wall);
}

/** A flat roof with a parapet, a water tank or vents. */
export function flatRoof(gb: GB, w: number, d: number, h: number, hex: number, r: () => number, tank: boolean): void {
  gb.surf = SURF.CONCRETE;
  gb.box(0, h + 0.08, 0, w, 0.16, d, mul(hex, 0.8));
  for (const s of [-1, 1]) {
    gb.box(0, h + 0.4, (s * d) / 2 - s * 0.08, w, 0.6, 0.16, hex);
    gb.box((s * w) / 2 - s * 0.08, h + 0.4, 0, 0.16, 0.6, d, hex);
  }
  if (tank) {
    gb.surf = SURF.METAL;
    const x = (r() - 0.5) * (w - 3);
    gb.cylinder(x, -d * 0.2, 0.7, h + 0.7, h + 2.0, 0x9aa4a8, 0, 0, 8);
    gb.surf = SURF.STEEL;
    gb.box(x, h + 0.4, -d * 0.2, 1.6, 0.6, 1.6, 0x6a6e70);
  }
}

function tileRoofCol(k: Kit, r: () => number): number {
  return winter(k) ? SNOW : pick(r, TILE);
}

function roofSurf(k: Kit, base: Surf): Surf {
  return winter(k) ? SURF.SNOW : base;
}

// ------------------------------------------------------------------ building types

/** A machiya: narrow, deep, dark timber with lattice below, a low upper storey, tile roof along the street. */
function machiya(k: Kit, bp: BuildingPart, full: boolean, r: () => number): void {
  const { gb, night } = k;
  const { w, d, h } = bp;
  const scheme = r();
  const wood = pick(r, DARK_WOOD);
  const upper = scheme < 0.4 ? wood : scheme < 0.75 ? pick(r, PLASTER) : pick(r, OCHRE);
  const roof = tileRoofCol(k, r);
  const zf = d / 2;
  walls(gb, w, d, h, wood, SURF.BOARDS);
  // The upper storey's face: plaster or boards above the eave line.
  const split = ST - 0.1;
  gb.surf = upper === wood ? SURF.BOARDS : SURF.PLASTER;
  gb.box(0, (split + h) / 2, zf + 0.03, w - 0.1, h - split, 0.04, upper);
  if (full) {
    // Ground floor: koshi lattice over the rooms, a door with noren.
    const door = Math.min(1.6, w * 0.35);
    const ds = r() < 0.5 ? -1 : 1;
    const dx = ds * (w / 2 - door / 2 - 0.25);
    const lw = w - door - 0.8;
    if (lw > 0.8) koshi(k, dx - ds * (door / 2 + 0.2 + lw / 2), 1.3, zf, lw, 1.7, night ? (r() < 0.7 ? 0xffc870 : 0x30302c) : 0x24282c);
    gb.surf = SURF.BOARDS;
    gb.box(dx, 1.05, zf + 0.04, door, 2.1, 0.06, 0x2a1e18);
    if (r() < 0.7) {
      gb.surf = SURF.PLASTER;
      const nc = pick(r, NOREN);
      for (let i = 0; i < 3; i++) gb.box(dx + (i - 1) * (door / 3), 1.85, zf + 0.12, door / 3 - 0.04, 0.7, 0.02, nc);
    }
    // The eave between the floors, then the upper windows: mushiko slats or a railed window.
    hisashi(gb, w + 0.1, split, zf, 0.8, roof, roofSurf(k, SURF.TILES));
    const wy = split + (h - split) * 0.5;
    const n = Math.max(1, Math.floor(w / 2.4));
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * (w / n);
      if (h - split > 1.6) koshi(k, x, wy, zf + 0.02, Math.min(1.5, w / n - 0.5), Math.min(1.0, h - split - 0.6), lit(night, r, 0.5));
      else {
        gb.surf = SURF.TIMBER;
        for (let s = 0; s < 4; s++) gb.box(x, wy - 0.25 + s * 0.17, zf + 0.06, Math.min(1.4, w / n - 0.5), 0.07, 0.05, TIMBER);
      }
    }
    if (r() < 0.3) acUnit(gb, (r() - 0.5) * (w - 1.2), split + 0.6, zf);
    // A hanging lantern or a sign board over the door.
    if (r() < 0.35) lantern(gb, dx, 2.4, zf + 0.5, night, pick(r, [0xe8e0d0, 0xc83a2a]));
  } else plainFace(k, bp, r, 2);
  gable(gb, w, d, h, Math.min(1.9, d * 0.18), 0.7, 0.08, true, roof, roofSurf(k, SURF.TILES), upper, SURF.PLASTER);
}

/** The cheap face of a block behind the street: a few windows, lit at night. */
function plainFace(k: Kit, bp: BuildingPart, r: () => number, storeys: number): void {
  const { win, night } = k;
  const { w, d, h } = bp;
  win.surf = SURF.GLASS;
  const n = Math.max(1, Math.floor(w / 3));
  for (let s = 0; s < storeys; s++) {
    const y = s * ST + 1.6;
    if (y + 0.6 > h) break;
    for (let i = 0; i < n; i++) if (r() < 0.7) win.box((i - (n - 1) / 2) * (w / n), y, d / 2 + 0.04, 1.1, 1.0, 0.04, lit(night, r, 0.5));
  }
}

/** A small shop: a glazed or shuttered front under a sign and an awning, rooms above. */
function shop(k: Kit, bp: BuildingPart, full: boolean, r: () => number): void {
  const { gb, night } = k;
  const { w, d, h } = bp;
  const storeys = Math.max(1, Math.round(h / ST));
  const modernLook = r() < 0.55;
  const wall = modernLook ? pick(r, SIDING) : pick(r, [...PLASTER, ...DARK_WOOD]);
  const surf = modernLook ? SURF.CONCRETE : DARK_WOOD.includes(wall) ? SURF.BOARDS : SURF.PLASTER;
  const zf = d / 2;
  walls(gb, w, d, h, wall, surf, 0.3);
  if (full) {
    const glow = night ? pick(r, [0xfff0c0, 0xffd890, 0xe8f0ff]) : 0x34404a;
    if (r() < 0.25) shutter(k, 0, zf, w - 0.6, 2.5, r() < 0.5 ? 0.0 : 0.45, glow);
    else {
      k.win.surf = SURF.GLASS;
      k.win.box(0, 1.3, zf + 0.04, w - 0.6, 2.2, 0.04, glow);
      gb.surf = SURF.STEEL;
      const n = Math.max(2, Math.round(w / 1.6));
      for (let i = 0; i <= n; i++) gb.box(-w / 2 + 0.3 + (i * (w - 0.6)) / n, 1.3, zf + 0.07, 0.07, 2.2, 0.06, 0x7a7e80);
      gb.box(0, 0.12, zf + 0.06, w - 0.5, 0.24, 0.1, 0x5a5e60);
    }
    const sc = pick(r, SIGN);
    if (r() < 0.6) awning(gb, 0, 2.55, zf, w - 0.2, 1.0, pick(r, AWNING));
    signBoard(k, 0, 3.05, zf, w - 0.3, 0.7, sc);
    // Rooms above: aluminium windows, a balcony on some, a projecting sign.
    for (let s = 1; s < storeys; s++) {
      const y = s * ST + 1.5;
      const n = Math.max(1, Math.floor(w / 2.6));
      for (let i = 0; i < n; i++) window(k, (i - (n - 1) / 2) * (w / n), y, zf, 1.3, 1.1, lit(night, r));
      if (s === storeys - 1 && r() < 0.4) balcony(k, 0, s * ST + 0.2, zf, w - 0.6, 0.8, null, r, r() < 0.6);
    }
    if (storeys >= 2 && r() < 0.5) {
      const sx = (r() < 0.5 ? -1 : 1) * (w / 2 - 0.3);
      gb.surf = SURF.METAL;
      gb.box(sx, ST + 1.4, zf + 0.5, 0.14, 2.0, 0.8, 0x2a2a2e);
      k.win.surf = SURF.GLASS;
      for (const s of [-1, 1]) k.win.box(sx + s * 0.08, ST + 1.4, zf + 0.5, 0.03, 1.8, 0.7, night ? mixc(pick(r, SIGN), 0xffffff, 0.3) : pick(r, SIGN));
    }
    if (r() < 0.5) acUnit(gb, (r() - 0.5) * (w - 1.2), ST + 0.5, zf);
  } else plainFace(k, bp, r, storeys);
  if (r() < 0.22 || storeys >= 3) flatRoof(gb, w, d, h, mul(wall, 0.9), r, storeys >= 2 && r() < 0.4);
  else if (r() < 0.55) gable(gb, w, d, h, Math.min(1.6, d * 0.16), 0.5, 0.1, true, tileRoofCol(k, r), roofSurf(k, SURF.TILES), wall, surf);
  else gable(gb, w, d, h, Math.min(1.2, d * 0.12), 0.4, 0.1, true, winter(k) ? SNOW : pick(r, METAL_ROOF), roofSurf(k, SURF.METAL), wall, surf);
}

/** A convenience store: a low white box with a banded sign and a glazed, lit front. */
function konbini(k: Kit, bp: BuildingPart, r: () => number): void {
  const { gb, win, night } = k;
  const { w, d, h } = bp;
  const bands = pick(r, [[0x1e6ac0, 0x3aa05a, 0xe8e8e0], [0xe8702a, 0x3aa05a, 0xe8e8e0], [0xd83a30, 0x1e6ac0, 0xe8e8e0]]);
  walls(gb, w, d, h, 0xe4e2dc, SURF.CONCRETE, 0.25);
  gb.surf = SURF.METAL;
  gb.box(0, h - 0.5, d / 2 + 0.07, w + 0.1, 0.9, 0.12, bands[0]);
  gb.box(0, h - 1.15, d / 2 + 0.07, w + 0.1, 0.22, 0.1, bands[1]);
  gb.box(0, h - 1.4, d / 2 + 0.07, w + 0.1, 0.18, 0.1, bands[2]);
  win.surf = SURF.GLASS;
  win.box(0, h - 0.5, d / 2 + 0.14, w * 0.6, 0.4, 0.03, night ? 0xfffbe8 : 0xf4f4f0);
  win.box(0, 1.35, d / 2 + 0.04, w - 1.2, 2.0, 0.04, night ? 0xfff2c0 : 0x384450);
  gb.surf = SURF.STEEL;
  for (let i = 0; i <= 5; i++) gb.box(-w / 2 + 0.6 + (i * (w - 1.2)) / 5, 1.35, d / 2 + 0.07, 0.1, 2.1, 0.08, 0x8a8e92);
  flatRoof(gb, w, d, h, 0xcfcdc6, r, false);
  gb.surf = SURF.METAL;
  gb.box(w * 0.2, h + 0.7, -d * 0.1, 1.4, 0.8, 1.2, 0xc8cccc);
  gb.box(-w * 0.25, h + 0.55, -d * 0.2, 1.0, 0.6, 0.9, 0xc8cccc);
}

/** A modern detached house: pale siding, aluminium windows, a balcony with washing, a metal roof. */
function modern(k: Kit, bp: BuildingPart, full: boolean, r: () => number): void {
  const { gb, night } = k;
  const { w, d, h } = bp;
  const wall = pick(r, SIDING);
  const zf = d / 2;
  walls(gb, w, d, h, wall, r() < 0.5 ? SURF.CLAPBOARD : SURF.CONCRETE, 0.4);
  // A band of a second colour on some.
  if (r() < 0.4) {
    gb.surf = SURF.CLAPBOARD;
    const bx = (r() < 0.5 ? -1 : 1) * w * 0.3;
    gb.box(bx, h / 2 + 0.2, zf + 0.03, w * 0.36, h - 0.4, 0.04, pick(r, SIDING));
  }
  if (full) {
    const dx = (r() < 0.5 ? -1 : 1) * (w / 2 - 1.0);
    gb.surf = SURF.BOARDS;
    gb.box(dx, 1.05, zf + 0.05, 0.95, 2.1, 0.08, pick(r, [0x6a4a34, 0x3a3e42, 0x8a6a4a, 0xc8c4b8]));
    gb.surf = SURF.CONCRETE;
    gb.box(dx, 2.4, zf + 0.5, 1.6, 0.1, 1.0, 0xd8d8d4);
    window(k, -dx * 0.6, 1.5, zf, Math.min(2.2, w * 0.3), 1.3, lit(night, r));
    const n = Math.max(1, Math.floor(w / 2.8));
    for (let i = 0; i < n; i++) window(k, (i - (n - 1) / 2) * (w / n), ST + 1.5, zf, 1.4, 1.1, lit(night, r));
    if (r() < 0.65) balcony(k, (r() - 0.5) * (w * 0.3), ST + 0.2, zf, Math.min(w - 1, 4.2), 0.9, r() < 0.5 ? mul(wall, 0.92) : null, r, r() < 0.7);
    if (r() < 0.7) acUnit(gb, -dx * 0.9, 0.5, zf);
    if (r() < 0.4) acUnit(gb, dx * 0.4, ST + 0.5, zf);
  } else plainFace(k, bp, r, 2);
  const roof = winter(k) ? SNOW : r() < 0.6 ? pick(r, METAL_ROOF) : pick(r, TILE);
  if (bp.roof === 'hip') {
    gb.surf = roofSurf(k, SURF.METAL);
    gb.flaredRoof(w / 2, d / 2, h + 0.03, Math.min(w, d) * 0.22, 0.5, 0.02, roof, mul(roof, 0.8));
  } else gable(gb, w, d, h, Math.min(w, d) * 0.2, 0.5, 0.35, r() < 0.6, roof, roofSurf(k, SURF.METAL), wall, SURF.CLAPBOARD);
}

/** A small apartment block: balconies with washing on the street side, an outside stair at one end. */
function apart(k: Kit, bp: BuildingPart, full: boolean, r: () => number): void {
  const { gb, night } = k;
  const { w, d, h } = bp;
  const storeys = Math.max(2, Math.round(h / ST));
  const wall = pick(r, [0xe8e4dc, 0xd8d0c0, 0xc8c8c4, 0xd8c8b0, 0xb8b0a8, 0xe0d8d0]);
  const zf = d / 2;
  walls(gb, w, d, h, wall, SURF.CONCRETE, 0.4);
  const units = Math.max(2, Math.round(w / 3.4));
  const uw = w / units;
  const panel = r() < 0.5 ? mul(wall, 0.9) : null;
  for (let s = 0; s < storeys; s++) {
    const y = s * ST;
    for (let i = 0; i < units; i++) {
      const x = -w / 2 + (i + 0.5) * uw;
      if (full || s > 0) window(k, x, y + 1.35, zf, uw * 0.62, 2.0, lit(night, r, 0.5), 0x9a9e9e, false);
      if (full && s > 0) balcony(k, x, y + 0.1, zf, uw - 0.15, 1.0, panel, r, r() < 0.6);
      if (full && r() < 0.6) acUnit(gb, x + uw * 0.33, y + (s ? 0.55 : 0.45), zf + (s ? 1.0 : 0));
    }
    if (full && s > 0) {
      // Partitions between the balconies.
      gb.surf = SURF.CONCRETE;
      for (let i = 1; i < units; i++) gb.box(-w / 2 + i * uw, y + 1.1, zf + 0.5, 0.08, 2.0, 1.0, mul(wall, 0.95));
    }
  }
  flatRoof(gb, w, d, h, mul(wall, 0.92), r, r() < 0.5);
  if (full && r() < 0.6) signBoard(k, 0, 1.0 + 0.2, zf + 0.02, Math.min(2.4, w * 0.3), 0.36, 0xe8e0d0);
}

/** A garage or a shed: corrugated walls or boards, a roll-up door, a lean-to metal roof. */
function garage(k: Kit, bp: BuildingPart, full: boolean, r: () => number): void {
  const { gb, night } = k;
  const { w, d, h } = bp;
  const metal = r() < 0.6;
  const wall = metal ? pick(r, [0x9aa0a4, 0x8a9a8a, 0xb0a890, 0x7a8a9a, 0xa87a5a]) : pick(r, DARK_WOOD);
  const surf = metal ? SURF.METAL : SURF.BOARDS;
  walls(gb, w, d, h, wall, surf, 0.2);
  const open = r();
  if (full || bp.lz > 0) shutter(k, 0, d / 2, Math.min(w - 0.5, 2.8), 2.2, open < 0.3 ? 0.9 : open < 0.5 ? 0.4 : 0, night ? 0xffd890 : 0x1e2024);
  monoPitch(gb, w, d, h, Math.min(0.8, d * 0.12), 0.25, winter(k) ? SNOW : pick(r, METAL_ROOF), wall, surf);
}

/** A storehouse (kura): white plaster over a black-and-white tiled base, a small shuttered window, a heavy tile roof. */
function kura(k: Kit, bp: BuildingPart, r: () => number): void {
  const { gb } = k;
  const { w, d, h } = bp;
  walls(gb, w, d, h, 0xf2efe8, SURF.PLASTER, 0.5);
  // Namako-kabe: a dark base with a white lattice.
  gb.surf = SURF.TILES;
  gb.box(0, 0.95, 0, w + 0.06, 1.0, d + 0.06, 0x3a3e44);
  gb.surf = SURF.PLASTER;
  for (let a = -w / 2 + 0.35; a < w / 2; a += 0.5) gb.box(a, 0.95, d / 2 + 0.04, 0.05, 0.95, 0.02, 0xe8e8e4);
  for (let y = 0.6; y < 1.4; y += 0.33) gb.box(0, y, d / 2 + 0.04, w, 0.05, 0.02, 0xe8e8e4);
  // The window high up, its thick shutters.
  gb.surf = SURF.PLASTER;
  gb.box(0, h - 1.2, d / 2 + 0.12, 0.9, 0.9, 0.2, 0xdedad0);
  gb.box(0, h - 1.2, d / 2 + 0.2, 0.6, 0.6, 0.06, 0x2a2a2e);
  gable(gb, w, d, h, Math.min(w, d) * 0.3, 0.5, 0.4, w >= d, tileRoofCol(k, r), roofSurf(k, SURF.TILES), 0xf2efe8, SURF.PLASTER);
}

/** A gassho house: a steep thatched A-frame over low walls, the gable to the road with rows of small windows. */
function gassho(k: Kit, bp: BuildingPart, full: boolean, r: () => number): void {
  const { gb, win, night } = k;
  const { w, d, h } = bp;
  const wood = pick(r, [0x6a4a30, 0x5a3e28, 0x7a5638]);
  walls(gb, w, d, h, wood, SURF.BOARDS, 0.5);
  const rise = (w / 2) * 1.75;
  const thatch = winter(k) ? SNOW : pick(r, [0x8a7a4c, 0x7a6a40, 0x9a8858]);
  const over = 0.9;
  // The two thatch slopes (ridge along z: the gables face the road and the back), thick at the eaves.
  const L = d / 2 + 0.9;
  const ye = h - over * 1.75;
  gb.surf = winter(k) ? SURF.SNOW : SURF.SHINGLE;
  gb.quad([-w / 2 - over, ye, L], [0, h + rise, L], [0, h + rise, -L], [-w / 2 - over, ye, -L], thatch);
  gb.quad([w / 2 + over, ye, -L], [0, h + rise, -L], [0, h + rise, L], [w / 2 + over, ye, L], thatch, 0.88);
  gb.surf = SURF.SHINGLE;
  const edge = mul(winter(k) ? 0x8a7a4c : thatch, 0.75);
  for (const s of [-1, 1]) {
    gb.quad([s * (w / 2 + over), ye, L], [s * (w / 2 + over), ye - 0.5, L], [s * (w / 2 + over), ye - 0.5, -L], [s * (w / 2 + over), ye, -L], edge);
    // The thick cut edge of the thatch along each verge.
    for (const t of [-1, 1]) gb.quad([s * (w / 2 + over), ye, t * L], [0, h + rise, t * L], [0, h + rise - 0.5, t * L], [s * (w / 2 + over), ye - 0.5, t * L], edge, 0.9);
  }
  // The gable faces: boards with tiers of small windows.
  for (const t of [-1, 1]) {
    gb.surf = SURF.BOARDS;
    gb.tri([-w / 2, h, (t * d) / 2], [w / 2, h, (t * d) / 2], [0, h + rise - 0.4, (t * d) / 2], wood, t > 0 ? 1 : 0.9);
    if (!full && t > 0) continue;
    for (let tier = 0; tier < 3; tier++) {
      const y = h + 0.9 + tier * (rise / 3.4);
      const half = (w / 2) * (1 - (y - h) / rise) - 0.6;
      const n = Math.max(1, Math.floor((2 * half) / 1.2));
      for (let i = 0; i < n; i++) {
        win.surf = SURF.GLASS;
        win.box((i - (n - 1) / 2) * 1.2, y, t * (d / 2 + 0.04), 0.8, 0.7, 0.04, night && r() < 0.5 ? 0xffd890 : 0xd8d0b8);
      }
    }
  }
  if (full) {
    gb.surf = SURF.TIMBER;
    gb.box(0, h - 0.15, d / 2 + 0.06, w + 0.1, 0.2, 0.1, TIMBER);
    const bays = Math.max(2, Math.round(w / 1.8));
    for (let i = 0; i < bays; i++) {
      win.surf = SURF.GLASS;
      win.box(-w / 2 + (i + 0.5) * (w / bays), 1.3, d / 2 + 0.04, w / bays - 0.25, 1.5, 0.04, night ? (r() < 0.6 ? 0xffd890 : 0x40382c) : 0xe0dcc8);
    }
  }
}

/** A tiled farmhouse: low and wide, a verandah with paper doors, a big hipped roof. */
function farm(k: Kit, bp: BuildingPart, full: boolean, r: () => number): void {
  const { gb, win, night } = k;
  const { w, d, h } = bp;
  const wall = pick(r, [0xe4dccc, 0xd8ccb4, 0xc8b89a]);
  walls(gb, w, d, h, wall, SURF.PLASTER, 0.6);
  gb.surf = SURF.TIMBER;
  const nb = Math.round(w / 2.2);
  for (let i = 0; i <= nb; i++) gb.box(-w / 2 + (i * w) / nb, h / 2, d / 2 + 0.05, 0.18, h, 0.1, TIMBER);
  gb.box(0, h - 0.1, d / 2 + 0.06, w + 0.1, 0.22, 0.1, TIMBER);
  if (full) {
    gb.surf = SURF.BOARDS;
    gb.box(0, 0.65, d / 2 + 0.75, w - 0.6, 0.14, 1.5, 0x8a6a48);
    win.surf = SURF.GLASS;
    const bays = Math.max(2, Math.round(w / 2));
    for (let i = 0; i < bays; i++) win.box(-w / 2 + (i + 0.5) * (w / bays), 1.85, d / 2 + 0.04, w / bays - 0.2, 2.0, 0.04, night ? (r() < 0.6 ? 0xffd890 : 0x40382c) : 0xe0dcc8);
  }
  const roof = tileRoofCol(k, r);
  gb.surf = roofSurf(k, SURF.TILES);
  // Hip-and-gable (irimoya): a hip with a small gable at the top of each end.
  gb.flaredRoof(w / 2, d / 2, h + 0.05, Math.min(w, d) * 0.36, 0.9, 0.3, roof, mul(roof, 0.7));
}

/** A ryokan: dark boards, a white band and an eave at every floor, balconies with rails, paper windows aglow. */
function ryokan(k: Kit, bp: BuildingPart, full: boolean, r: () => number): void {
  const { gb, win, night } = k;
  const { w, d, h } = bp;
  const storeys = Math.max(1, Math.round(h / ST));
  const wall = pick(r, [0x6a4a34, 0x5a3e2a, 0x7a5a40, 0x4a3628]);
  const roof = winter(k) ? SNOW : pick(r, [0x3e444c, 0x4a3a34, 0x2e3a44]);
  const zf = d / 2;
  walls(gb, w, d, h, wall, SURF.BOARDS, 0.6);
  const n = Math.max(2, Math.floor(w / 2.2));
  for (let s = 0; s < storeys; s++) {
    const y = s * ST;
    gb.surf = SURF.PLASTER;
    gb.box(0, y + 2.75, zf + 0.03, w + 0.02, 0.5, 0.04, 0xe8e0cc);
    if (!full && s === 0) continue;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * (w / n);
      if (s === 0 && Math.abs(x) < 1.6) continue;
      koshi(k, x, y + 1.55, zf, Math.min(1.7, w / n - 0.4), 1.4, night ? (r() < 0.75 ? 0xffd890 : 0x4a3a2a) : 0xd8d4bc, 0x2a1e18);
    }
    if (full && s >= 1) {
      // A railed balcony on every upper floor, the eave of the floor above over it.
      gb.surf = SURF.BOARDS;
      gb.box(0, y + 0.1, zf + 0.6, w - 0.3, 0.12, 1.2, 0x6a4a34);
      gb.surf = SURF.TIMBER;
      gb.box(0, y + 0.95, zf + 1.15, w - 0.3, 0.08, 0.08, 0x2a1e18);
      const m = Math.max(3, Math.round(w / 0.6));
      for (let i = 0; i <= m; i++) gb.box(-w / 2 + 0.15 + (i * (w - 0.3)) / m, y + 0.55, zf + 1.15, 0.05, 0.8, 0.05, 0x2a1e18);
    }
    if (s < storeys - 1) hisashi(gb, w + 0.3, y + ST - 0.15, zf + (s >= 1 ? 0 : 0), full ? 1.3 : 0.6, roof, roofSurf(k, SURF.TILES));
  }
  if (full) {
    // The entrance: a curved-gable porch (karahafu), noren, a pair of lanterns and a hanging name board.
    gb.surf = SURF.BOARDS;
    gb.box(0, 1.05, zf + 0.05, 1.9, 2.1, 0.08, 0x2a1e18);
    gb.surf = SURF.PLASTER;
    const nc = pick(r, NOREN);
    for (let i = 0; i < 3; i++) gb.box((i - 1) * 0.6, 1.75, zf + 0.12, 0.56, 0.8, 0.02, nc);
    gb.surf = roofSurf(k, SURF.TILES);
    gb.flaredRoof(1.6, 0.9, 2.6, 0.7, 0.35, 0.45, roof, mul(roof, 0.8));
    for (const s of [-1, 1]) lantern(gb, s * 1.5, 2.1, zf + 0.55, night);
    // A tall name board down the corner, lit at night.
    const sx = (r() < 0.5 ? -1 : 1) * (w / 2 - 0.35);
    gb.surf = SURF.GRAIN;
    gb.box(sx, ST + 0.8, zf + 0.25, 0.7, 2.6, 0.12, 0x2a1e18);
    win.surf = SURF.GLASS;
    win.box(sx, ST + 0.8, zf + 0.33, 0.5, 2.3, 0.03, night ? 0xfff0d0 : 0xe8e0d0);
  }
  gb.surf = roofSurf(k, SURF.TILES);
  gb.flaredRoof(w / 2, d / 2, h + 0.05, Math.min(w, d) * 0.3, 0.9, 0.45, roof, mul(roof, 0.7));
  if (storeys >= 3 && r() < 0.5) {
    // A little look-out room on the roof.
    gb.surf = SURF.BOARDS;
    gb.box(0, h + Math.min(w, d) * 0.3 + 0.9, 0, 2.6, 1.8, 2.6, wall);
    win.surf = SURF.GLASS;
    win.box(0, h + Math.min(w, d) * 0.3 + 1.0, 1.33, 1.8, 0.9, 0.04, night ? 0xffd890 : 0xd8d4bc);
    gb.surf = roofSurf(k, SURF.TILES);
    gb.flaredRoof(1.3, 1.3, h + Math.min(w, d) * 0.3 + 1.8, 0.9, 0.5, 0.4, roof, mul(roof, 0.7));
  }
}

/**
 * The bathhouse: three wooden storeys, each a little smaller under its own
 * curved eaves, glowing shoji all round, a red-railed gallery, a cupola on top
 * with a red glass lantern, and a curved-gable porch to the street.
 */
function bathhouse(k: Kit, bp: BuildingPart, r: () => number): void {
  const { gb, win, night } = k;
  const { w, d } = bp;
  const roof = winter(k) ? SNOW : 0x4a5a52;
  const wood = 0x8a6448;
  const glow = night ? 0xffe0a0 : 0xe8e4d4;
  let y = 0.6;
  gb.surf = SURF.STONE;
  gb.box(0, 0.3, 0, w + 0.2, 0.6, d + 0.2, 0x8a867c);
  const tiers = [
    { s: 1, h: 3.4 },
    { s: 0.82, h: 3.0 },
    { s: 0.62, h: 2.7 },
  ];
  let base = y;
  let ridge = y;
  for (const [t, tier] of tiers.entries()) {
    const tw = w * tier.s;
    const td = d * tier.s;
    // The walls reach down into the roof below, so no gap shows under them.
    gb.surf = SURF.BOARDS;
    gb.box(0, (base + y + tier.h) / 2, 0, tw, y + tier.h - base, td, wood);
    // Shoji windows round all four sides.
    const nx = Math.max(2, Math.round(tw / 1.5));
    const nz = Math.max(2, Math.round(td / 1.5));
    win.surf = SURF.GLASS;
    for (let i = 0; i < nx; i++)
      for (const s of [-1, 1]) {
        const x = -tw / 2 + (i + 0.5) * (tw / nx);
        if (t === 0 && s > 0 && Math.abs(x) < 2.2) continue;
        win.box(x, y + tier.h * 0.55, s * (td / 2 + 0.04), tw / nx - 0.3, tier.h * 0.5, 0.04, glow);
      }
    for (let i = 0; i < nz; i++) for (const s of [-1, 1]) win.box(s * (tw / 2 + 0.04), y + tier.h * 0.55, -td / 2 + (i + 0.5) * (td / nz), 0.04, tier.h * 0.5, td / nz - 0.3, glow);
    gb.surf = SURF.TIMBER;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box((sx * tw) / 2, y + tier.h / 2, (sz * td) / 2, 0.24, tier.h, 0.24, 0x3a2a20);
    if (t === 1) {
      // A gallery with a red rail round the second storey.
      for (const s of [-1, 1]) {
        gb.box(0, y + 0.95, s * (td / 2 + 0.7), tw + 1.4, 0.1, 0.1, 0xb8281e);
        gb.box(s * (tw / 2 + 0.7), y + 0.95, 0, 0.1, 0.1, td + 1.4, 0xb8281e);
      }
    }
    y += tier.h;
    const rise = Math.min(tw, td) * (t === 2 ? 0.3 : 0.16);
    gb.surf = roofSurf(k, SURF.TILES);
    gb.flaredRoof(tw / 2, td / 2, y, rise, t === 2 ? 1.0 : 1.3, 0.55, roof, mul(roof, 0.8));
    base = y;
    ridge = y + rise;
    // The next storey stands where this roof has risen a little.
    y += rise * 0.35;
  }
  // The cupola (shinrokaku) with its red glass and a white heron on top.
  const cy = ridge - 0.3;
  gb.surf = SURF.PLASTER;
  gb.box(0, cy + 3.0, 0, 0.3, 0.5, 0.6, 0xf4f4f0);
  // The porch: a curved gable over the doors, a name board, noren.
  const zf = d / 2;
  gb.surf = SURF.TIMBER;
  for (const s of [-1, 1]) gb.box(s * 1.9, 1.9, zf + 1.4, 0.3, 2.6, 0.3, 0x3a2a20);
  gb.surf = roofSurf(k, SURF.TILES);
  gb.flaredRoof(2.4, 1.3, 3.3, 1.1, 0.4, 0.7, roof, mul(roof, 0.8));
  gb.surf = SURF.GRAIN;
  gb.box(0, 3.0, zf + 2.45, 2.6, 0.7, 0.1, 0x2a1e18);
  win.surf = SURF.GLASS;
  win.box(0, 3.0, zf + 2.52, 2.2, 0.5, 0.03, night ? 0xffe8a0 : 0xd8c070);
  gb.surf = SURF.PLASTER;
  for (let i = 0; i < 3; i++) gb.box((i - 1) * 0.8, 1.9, zf + 0.16, 0.74, 1.0, 0.02, i === 1 ? 0xe8e0d0 : 0x8a1f1f);
  for (const s of [-1, 1]) lantern(gb, s * 2.6, 2.4, zf + 0.6, night);
  void r;
}

// ------------------------------------------------------------------ temples

/** A sanmon: a two-storey gate of three bays, the middle one open, its upper floor railed, a big hip roof on top. */
function sanmon(k: Kit, bp: BuildingPart, r: () => number): void {
  const { gb, win, night } = k;
  const { w, d } = bp;
  const red = r() < 0.55;
  const col = red ? 0xb8361e : 0x6a4a34;
  const roof = winter(k) ? SNOW : pick(r, [0x3e444c, 0x30403c]);
  gb.surf = SURF.STONE;
  gb.box(0, 0.2, 0, w + 0.4, 0.4, d + 0.4, 0x9a968a);
  // Columns: four across, three deep; side bays closed with lattice, guardians' cages.
  gb.surf = SURF.TIMBER;
  const xs = [-w / 2 + 0.3, -w / 6, w / 6, w / 2 - 0.3];
  for (const x of xs) for (const z of [-d / 2 + 0.3, 0, d / 2 - 0.3]) gb.cylinder(x, z, 0.24, 0.4, 4.0, col, 0, col, 8);
  for (const s of [-1, 1]) {
    gb.surf = SURF.BOARDS;
    gb.box(s * (w / 3), 2.2, 0, w / 3 - 0.5, 3.6, 0.2, mul(col, 0.8));
    win.surf = SURF.GLASS;
    win.box(s * (w / 3), 2.2, d / 2 - 0.25, w / 3 - 0.7, 2.6, 0.04, night ? 0x6a3020 : 0x2a1e18);
  }
  gb.surf = SURF.TIMBER;
  gb.box(0, 4.0, 0, w + 0.3, 0.45, d + 0.3, col);
  // The lower eave, the upper storey with its balcony, then the great roof.
  gb.surf = roofSurf(k, SURF.TILES);
  gb.flaredRoof(w / 2, d / 2, 4.2, 0.6, 1.0, 0.5, roof, mul(roof, 0.8));
  gb.surf = SURF.BOARDS;
  gb.box(0, 5.9, 0, w * 0.8, 2.4, d * 0.7, col);
  win.surf = SURF.GLASS;
  for (const s of [-1, 1]) win.box(0, 5.9, s * (d * 0.35 + 0.04), w * 0.6, 1.4, 0.04, night ? 0xffb060 : 0x3a2420);
  gb.surf = SURF.TIMBER;
  for (const s of [-1, 1]) gb.box(0, 5.2, s * (d * 0.35 + 0.6), w * 0.8 + 1.2, 0.08, 0.08, 0x2a1e18);
  gb.surf = roofSurf(k, SURF.TILES);
  gb.flaredRoof(w * 0.4, d * 0.35, 7.1, Math.min(w, d) * 0.45, 1.6, 0.9, roof, mul(roof, 0.7));
  // A name plaque over the passage.
  gb.surf = SURF.GRAIN;
  gb.box(0, 3.3, d / 2 + 0.05, 1.6, 0.7, 0.1, 0x1e1a18);
  win.surf = SURF.GLASS;
  win.box(0, 3.3, d / 2 + 0.12, 1.3, 0.5, 0.03, 0xd8b04a);
}

/** A bell house (shōrō): four splayed posts on a stone base, a hip roof, the bronze bell and its striking log. */
function belfry(k: Kit, bp: BuildingPart, r: () => number): void {
  const { gb } = k;
  const { w, d } = bp;
  const roof = winter(k) ? SNOW : pick(r, [0x3e444c, 0x30403c]);
  gb.surf = SURF.DRYSTONE;
  gb.box(0, 0.4, 0, w, 0.8, d, 0x8a867c);
  gb.surf = SURF.TIMBER;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) beam(gb, { x: sx * (w / 2 - 0.3), y: 0.8, z: sz * (d / 2 - 0.3) }, { x: sx * (w / 2 - 0.55), y: 3.6, z: sz * (d / 2 - 0.55) }, 0.22, 0x6a2a1e);
  gb.box(0, 3.6, 0, w - 0.8, 0.25, 0.25, 0x6a2a1e);
  gb.surf = SURF.METAL;
  gb.cylinder(0, 0, 0.55, 2.0, 3.45, 0x4a5a4a, 0.15, 0x3a4a3a, 10);
  gb.surf = SURF.TIMBER;
  gb.box(-1.1, 2.4, 0, 1.2, 0.16, 0.16, 0x8a6a48);
  gb.surf = roofSurf(k, SURF.TILES);
  gb.flaredRoof(w / 2 - 0.2, d / 2 - 0.2, 3.75, 1.3, 0.8, 0.5, roof, mul(roof, 0.8));
}

// ------------------------------------------------------------------ entry

/** Draws a building of a Japanese type. Returns false for a type it does not know. */
export function drawJapanese(k: Kit, bp: BuildingPart, full: boolean): boolean {
  const r = stream(bp.seed, HOUSE_SALT);
  switch (bp.jp) {
    case 'machiya':
      machiya(k, bp, full, r);
      return true;
    case 'shop':
      shop(k, bp, full, r);
      return true;
    case 'konbini':
      konbini(k, bp, r);
      return true;
    case 'modern':
      modern(k, bp, full, r);
      return true;
    case 'apart':
      apart(k, bp, full, r);
      return true;
    case 'garage':
      garage(k, bp, full, r);
      return true;
    case 'kura':
      kura(k, bp, r);
      return true;
    case 'gassho':
      gassho(k, bp, full, r);
      return true;
    case 'farm':
      farm(k, bp, full, r);
      return true;
    case 'inn':
      ryokan(k, bp, full, r);
      return true;
    case 'bath':
      bathhouse(k, bp, r);
      return true;
    case 'gate':
      sanmon(k, bp, r);
      return true;
    case 'belfry':
      belfry(k, bp, r);
      return true;
    case 'hall': {
      const roof = winter(k) ? SNOW : pick(r, [0x30403c, 0x3e444c, 0x2e3236]);
      templeHall(k.gb, k.win, bp.w - 2.2, bp.d - 2.6, 4.2, k.b, k.night, roof);
      return true;
    }
    case 'pagoda':
      pagoda(k.gb, k.win, Math.max(2.4, bp.w - 3), 5, k.b, bp.seed, k.night);
      return true;
    default:
      return false;
  }
}
