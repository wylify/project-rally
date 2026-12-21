// The look of the old quarters (nipponOld.ts): the buildings and props of
// the old merchant streets, the samurai houses, the festival and the onsen
// street. Drawn in the part's own frame (gb.at set by the caller: origin at
// the footprint's centre on the pad, +z the street face) into the town kit's
// merged builders, so they add no draw calls. Glowing things (paper, lattice
// light, stall bulbs) go into `win`, the unlit builder, so they shine at night.

import { SURF } from './atlas';
import { stream } from './noise';
import type { Plot } from './fabric';
import { gable, hisashi, koshi, mixc, mul, SNOW, walls } from './nipponHouses';
import { gasLamp } from './nipponFixtures';
import { blob } from './nipponMesh';
import { toWorld } from './townKit';
import { lanternsAt } from './nipponOld';
import { settings } from './settings';
import type { GB } from './structures';
import type { BuildingPart, PropPart } from './townKit';
import type { Kit } from './townKitMesh';

const OLD_LOOK = 0x5e1b03a7;
const ST = 3.0;

const pick = <T>(r: () => number, a: T[]): T => a[Math.floor(r() * a.length)];
const rich = () => settings.graphics === 'high';

const DARK = [0x3a2a20, 0x33241c, 0x42302a, 0x2c221c];
const BENGARA = [0x7a2a1e, 0x6a241a, 0x8a3424];
const TILE = [0x3a3e44, 0x34383e, 0x404650, 0x2e3238];
const NOREN = [0x1f3a6a, 0x8a1f1f, 0x22303e, 0xe8e0d0, 0x5a2a4a, 0x2a4a34];
const YUKATA = [0x2a3a6a, 0xe8e4dc, 0xc83a4a, 0x3a5a8a, 0xe88aa0, 0x5a3a6a, 0xd8a040, 0x2a5a4a, 0xf0d0d8, 0x1e2430];

function winterOf(k: Kit): boolean {
  return k.b.groundKind === 'snow';
}
function tile(k: Kit, r: () => number): number {
  return winterOf(k) ? SNOW : pick(r, TILE);
}
function tileSurf(k: Kit): typeof SURF.TILES | typeof SURF.SNOW {
  return winterOf(k) ? SURF.SNOW : SURF.TILES;
}
/** A paper or lattice glow: warm at night, pale paper by day. */
function glow(k: Kit, r: () => number, on = 0.75): number {
  return k.night ? (r() < on ? pick(r, [0xffc870, 0xffd890, 0xffb860]) : 0x3a2a20) : pick(r, [0x2a2c2e, 0x30302e]);
}

// ------------------------------------------------------------------ parts

/** A paper lantern hung at (x, y, z): red with a black band or white, glowing at night. */
export function chochin(k: Pick<Kit, 'gb' | 'win' | 'night'>, x: number, y: number, z: number, red: boolean, s = 1): void {
  const { gb, win, night } = k;
  win.surf = SURF.GLASS;
  const hex = night ? (red ? 0xff6a3a : 0xffe2a8) : red ? 0xc8302a : 0xf0e8d8;
  win.cylinder(x, z, 0.24 * s, y - 0.3 * s, y + 0.3 * s, hex, 0, hex, 6);
  gb.surf = SURF.GRAIN;
  gb.box(x, y + 0.34 * s, z, 0.3 * s, 0.08 * s, 0.3 * s, 0x1e1a18);
  gb.box(x, y - 0.34 * s, z, 0.3 * s, 0.08 * s, 0.3 * s, 0x1e1a18);
}

/** Inuyarai: a curved bamboo screen along the foot of a wall (local x from -w/2 to w/2 at z). */
function inuyarai(gb: GB, w: number, z: number): void {
  gb.surf = SURF.TIMBER;
  const c = 0x5a4a2e;
  gb.quad([-w / 2, 0.02, z + 0.55], [w / 2, 0.02, z + 0.55], [w / 2, 0.95, z + 0.04], [-w / 2, 0.95, z + 0.04], c);
  for (let x = -w / 2 + 0.25; x < w / 2; x += 0.5) gb.box(x, 0.5, z + 0.3, 0.04, 0.95, 0.5, mul(c, 0.7));
}

/** Mushiko-mado: a plaster panel pierced by thick vertical slits (the low upper floor of a machiya). */
function mushiko(k: Kit, x: number, y: number, zf: number, w: number, h: number, light: number, plaster: number): void {
  const { gb, win } = k;
  win.surf = SURF.GLASS;
  win.box(x, y, zf + 0.02, w, h, 0.03, light);
  gb.surf = SURF.PLASTER;
  const n = Math.max(3, Math.round(w / 0.22));
  for (let i = 0; i <= n; i++) gb.box(x - w / 2 + (i * w) / n, y, zf + 0.06, 0.1, h, 0.06, plaster);
  gb.box(x, y + h / 2 + 0.06, zf + 0.06, w + 0.2, 0.12, 0.08, plaster);
  gb.box(x, y - h / 2 - 0.06, zf + 0.06, w + 0.2, 0.12, 0.08, plaster);
}

/** A door with a noren split in three, at local x. */
function door(k: Kit, x: number, zf: number, w: number, noren: number, long = false): void {
  const { gb, win, night } = k;
  win.surf = SURF.GLASS;
  win.box(x, 1.05, zf + 0.03, w, 2.1, 0.04, night ? 0xffc070 : 0x2a2420);
  gb.surf = SURF.PLASTER;
  const len = long ? 1.4 : 0.75;
  for (let i = 0; i < 3; i++) gb.box(x + (i - 1) * (w / 3), 2.12 - len / 2, zf + 0.14, w / 3 - 0.05, len, 0.02, noren);
  gb.surf = SURF.TIMBER;
  gb.box(x, 2.18, zf + 0.14, w + 0.2, 0.05, 0.05, 0x2a1e18);
}

/** Namako-kabe: black tiles in a white diamond grid on a wall face (local x across, from y0 to y1, at zf). */
function namako(gb: GB, w: number, y0: number, y1: number, zf: number): void {
  gb.surf = SURF.TILES;
  gb.box(0, (y0 + y1) / 2, zf + 0.02, w, y1 - y0, 0.04, 0x2a2e34);
  gb.surf = SURF.PLASTER;
  const s = 0.42;
  for (let a = -w / 2 + s / 2; a < w / 2; a += s)
    for (let y = y0 + s / 2; y < y1; y += s) {
      // A small raised diamond of plaster at each joint.
      gb.quad([a - 0.07, y, zf + 0.05], [a, y - 0.07, zf + 0.05], [a + 0.07, y, zf + 0.05], [a, y + 0.07, zf + 0.05], 0xeeece4);
    }
}

// ------------------------------------------------------------------ buildings

/** Kyo-machiya: dark timber, lattice (koshi) across the ground floor, a tiled eave, mushiko or lattice above. */
function koshiya(k: Kit, p: Plot, bp: BuildingPart, full: boolean, r: () => number, ochaya: boolean): void {
  const { gb, night } = k;
  const { w, d, h } = bp;
  const zf = d / 2;
  const wood = ochaya ? pick(r, BENGARA) : pick(r, DARK);
  const plaster = ochaya ? 0xd8b890 : r() < 0.6 ? 0xe8dcc4 : 0xb89a70;
  const roof = tile(k, r);
  walls(gb, w, d, h, ochaya ? pick(r, DARK) : wood, SURF.BOARDS, 0.3);
  // The upper floor's face.
  gb.surf = SURF.PLASTER;
  gb.box(0, (ST + h) / 2, zf + 0.02, w - 0.08, h - ST, 0.04, plaster);
  const lit = lanternsAt(p.district, p.i);
  if (full) {
    const dw = Math.min(1.5, w * 0.32);
    const ds = r() < 0.5 ? -1 : 1;
    const dx = ds * (w / 2 - dw / 2 - 0.3);
    const lw = w - dw - 0.9;
    if (lw > 0.8) koshi(k, dx - ds * (dw / 2 + 0.25 + lw / 2), 1.25, zf, lw, 1.9, glow(k, r, ochaya ? 0.95 : 0.7), ochaya ? wood : 0x2a1e16);
    door(k, dx, zf, dw, pick(r, NOREN), ochaya);
    hisashi(gb, w + 0.1, ST - 0.15, zf, 0.85, roof, tileSurf(k));
    // Upper floor: mushiko slits, or a lattice window with a bamboo blind.
    const uh = h - ST;
    if (uh > 1.1) {
      if (!ochaya && r() < 0.55) mushiko(k, 0, ST + uh * 0.5, zf, Math.min(w - 1.2, 3.4), Math.min(0.85, uh - 0.6), glow(k, r, 0.5), plaster);
      else {
        koshi(k, 0, ST + uh * 0.5, zf + 0.02, Math.min(w - 1.0, 3.6), Math.min(1.0, uh - 0.5), glow(k, r, 0.8), wood);
        if (ochaya) {
          // A sudare blind half down over it.
          gb.surf = SURF.TIMBER;
          gb.box(0, ST + uh * 0.5 + 0.2, zf + 0.16, Math.min(w - 0.9, 3.7), 0.6, 0.02, 0xc8b078);
        }
      }
    }
    if (rich()) inuyarai(gb, lw > 0.8 ? lw : w - 1, zf);
    // The lantern at the door: the house's name on it, lit after dark (lantern blocks only).
    if (lit && (ochaya || r() < 0.45)) chochin(k, dx + ds * (dw / 2 + 0.35), 2.45, zf + 0.45, ochaya || r() < 0.4, ochaya ? 1.25 : 1);
  }
  gable(gb, w, d, h, Math.min(1.6, d * 0.16), 0.75, 0.06, true, roof, tileSurf(k), plaster, SURF.PLASTER);
  void night;
}

/** A kura storehouse on the street: white plaster, namako base, heavy shuttered windows, black tiles. */
function okura(k: Kit, bp: BuildingPart, full: boolean, r: () => number): void {
  const { gb, win, night } = k;
  const { w, d, h } = bp;
  const zf = d / 2;
  const white = r() < 0.8 ? 0xf2f0ea : 0xe8e0cc;
  walls(gb, w, d, h, white, SURF.PLASTER, 0.4);
  if (full || rich()) namako(gb, w, 0.4, 1.9, zf);
  else {
    gb.surf = SURF.TILES;
    gb.box(0, 1.15, 0, w + 0.06, 1.5, d + 0.06, 0x2a2e34);
  }
  // A string course between the floors, two small windows with thick shutters, an iron-studded door now and then.
  gb.surf = SURF.PLASTER;
  gb.box(0, ST + 0.2, zf + 0.06, w + 0.1, 0.14, 0.12, white);
  const n = w > 5 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 0 : (i - 0.5) * (w * 0.5);
    gb.surf = SURF.PLASTER;
    gb.box(x, h - 1.3, zf + 0.12, 1.0, 0.95, 0.22, white);
    win.surf = SURF.GLASS;
    win.box(x, h - 1.3, zf + 0.24, 0.62, 0.6, 0.02, night && r() < 0.3 ? 0xffc870 : 0x1e1e22);
    gb.surf = SURF.METAL;
    for (const s of [-1, 1]) gb.box(x + s * 0.32, h - 1.3, zf + 0.26, 0.03, 0.66, 0.03, 0x1e1e22);
  }
  if (full && r() < 0.5) {
    gb.surf = SURF.BOARDS;
    gb.box(0, 1.1, zf + 0.06, 1.3, 2.0, 0.1, 0x2a2420);
    gb.surf = SURF.TILES;
    gb.box(0, 2.35, zf + 0.35, 1.9, 0.12, 0.6, tile(k, r));
  }
  const ridgeX = r() < 0.6;
  gable(gb, w, d, h, Math.min(w, d) * 0.28, 0.55, 0.35, ridgeX, tile(k, r), tileSurf(k), white, SURF.PLASTER);
}

/** A sake brewery front: wide, dark boards below and white above, a cedar ball over the door, long noren. */
function sakaya(k: Kit, p: Plot, bp: BuildingPart, full: boolean, r: () => number): void {
  const { gb } = k;
  const { w, d, h } = bp;
  const zf = d / 2;
  const wood = pick(r, DARK);
  const roof = tile(k, r);
  walls(gb, w, d, h, wood, SURF.BOARDS, 0.4);
  gb.surf = SURF.PLASTER;
  gb.box(0, (ST + h) / 2, zf + 0.02, w - 0.08, h - ST, 0.04, 0xf0ece2);
  if (full) {
    koshi(k, -w / 4 - 0.3, 1.3, zf, w / 2 - 1.4, 1.8, glow(k, r, 0.8), 0x2a1e16);
    door(k, w / 4, zf, Math.min(2.4, w / 2 - 0.6), r() < 0.7 ? 0x1f3a6a : 0x6a2a1e, true);
    hisashi(gb, w + 0.1, ST - 0.15, zf, 1.0, roof, tileSurf(k));
    mushiko(k, 0, ST + (h - ST) / 2, zf, w - 2, Math.min(0.8, h - ST - 0.5), glow(k, r, 0.4), 0xf0ece2);
    // The sugidama: a ball of cedar sprigs, green when the new sake is in, brown later.
    const ball = r() < 0.5 ? 0x4a6a2a : 0x8a6a3a;
    gb.surf = SURF.GRAIN;
    gb.box(w / 4, ST + 0.55, zf + 1.05, 0.04, 0.35, 0.04, 0x2a1e18);
    gb.cylinder(w / 4, zf + 1.05, 0.42, ST - 0.25, ST + 0.38, ball, 0, ball, 8);
    gb.cylinder(w / 4, zf + 1.05, 0.3, ST - 0.4, ST - 0.25, mul(ball, 0.85), 0, ball, 8);
    if (lanternsAt(p.district, p.i)) chochin(k, w / 4 - 1.5, 2.4, zf + 0.5, false, 1.2);
  }
  gable(gb, w, d, h, Math.min(1.8, d * 0.16), 0.8, 0.06, true, roof, tileSurf(k), 0xf0ece2, SURF.PLASTER);
}

/** A samurai house: one storey of white plaster and dark posts, shoji, a veranda, a heavy hip roof. */
function buke(k: Kit, bp: BuildingPart, r: () => number): void {
  const { gb, win } = k;
  const { w, d, h } = bp;
  const zf = d / 2;
  gb.surf = SURF.STONE;
  gb.box(0, 0.25, 0, w + 0.3, 0.5, d + 0.3, 0x8a867c);
  walls(gb, w, d, h, 0xeeeae0, SURF.PLASTER, 0.5);
  gb.surf = SURF.TIMBER;
  for (let x = -w / 2; x <= w / 2 + 0.01; x += w / Math.max(3, Math.round(w / 1.8))) gb.box(x, h / 2 + 0.25, zf + 0.04, 0.14, h - 0.5, 0.1, 0x3a2a20);
  // Shoji along the front behind the veranda, lit warm at night.
  const n = Math.max(2, Math.round(w / 1.8) - 1);
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * (w / (n + 1));
    win.surf = SURF.GLASS;
    win.box(x, 1.6, zf + 0.06, (w / (n + 1)) * 0.8, 1.7, 0.03, k.night ? (r() < 0.6 ? 0xffe2b0 : 0x3a3428) : 0xe8e4d8);
  }
  gb.surf = SURF.BOARDS;
  gb.box(0, 0.62, zf + 0.6, w, 0.1, 1.1, 0x6a4a30);
  gb.surf = tileSurf(k);
  gb.flaredRoof(w / 2, d / 2, h, Math.min(w, d) * 0.42, 1.1, 0.25, tile(k, r), mul(tile(k, r), 0.7));
}

/** A samurai gatehouse (nagaya-mon): plaster over namako, heavy double doors in the middle, a tiled roof. */
function yamon(k: Kit, bp: BuildingPart, r: () => number): void {
  const { gb } = k;
  const { w, d, h } = bp;
  const zf = d / 2;
  walls(gb, w, d, h, 0xf0ece2, SURF.PLASTER, 0.4);
  if (rich()) namako(gb, w, 0.4, 1.6, zf);
  gb.surf = SURF.BOARDS;
  gb.box(0, 1.35, zf + 0.08, 2.6, 2.7, 0.14, 0x2e2420);
  gb.surf = SURF.METAL;
  for (const s of [-1, 1]) for (let y = 0.5; y < 2.6; y += 0.5) gb.box(s * 0.65, y, zf + 0.17, 0.08, 0.08, 0.03, 0x8a7a5a);
  gb.surf = SURF.TIMBER;
  gb.box(0, 2.8, zf + 0.12, 3.2, 0.24, 0.24, 0x2a1e18);
  for (const s of [-1, 1]) gb.box(s * 1.4, 1.4, zf + 0.12, 0.26, 2.8, 0.26, 0x2a1e18);
  // Barred lookout windows either side.
  for (const s of [-1, 1]) {
    if (w < 6) break;
    gb.surf = SURF.TIMBER;
    for (let i = 0; i < 6; i++) gb.box(s * (w / 2 - 1.4) - 0.5 + i * 0.2, 2.3, zf + 0.08, 0.06, 0.7, 0.06, 0x2a1e18);
  }
  gable(gb, w, d, h, d * 0.38, 0.7, 0.5, true, tile(k, r), tileSurf(k), 0xf0ece2, SURF.PLASTER);
}

/**
 * A ryokan of the onsen street (Ginzan): three or four timber storeys, each
 * floor standing a little further out over the street, a wooden balcony rail
 * across every upper floor, white plaster bands, shoji aglow, gas lamps and
 * a curved porch at the door, a tall name board down one corner.
 */
function yado(k: Kit, bp: BuildingPart, full: boolean, r: () => number): void {
  const { gb, win, night } = k;
  const { w, d, h } = bp;
  const floors = Math.max(3, Math.round(h / ST));
  const fh = h / floors;
  const zf = d / 2;
  const wood = pick(r, [0x6a4a34, 0x5a3e2a, 0x7a5a40, 0x4a3628]);
  const roof = winterOf(k) ? SNOW : pick(r, [0x3e444c, 0x4a3a34, 0x2e3a44]);
  const jut = r() < 0.6 ? 0.35 : 0;
  gb.surf = SURF.STONE;
  gb.box(0, 0.25, 0, w + 0.1, 0.5, d + 0.1, 0x8a867c);
  for (let f = 0; f < floors; f++) {
    const y0 = f * fh;
    const out = f * jut;
    // Each floor its own box, jutting out over the one below.
    gb.surf = SURF.BOARDS;
    gb.box(0, y0 + fh / 2, out / 2, w, fh, d + out, wood);
    const face = zf + out;
    gb.surf = SURF.PLASTER;
    gb.box(0, y0 + fh - 0.35, face + 0.02, w, 0.45, 0.04, 0xece6d4);
    if (!full && f === 0) continue;
    const n = Math.max(2, Math.floor(w / 2.1));
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * (w / n);
      if (f === 0 && Math.abs(x) < 1.4) continue;
      koshi(k, x, y0 + fh * 0.48, face, Math.min(1.7, w / n - 0.35), fh * 0.48, night ? (r() < 0.8 ? 0xffd890 : 0x4a3a2a) : 0xd8d4bc, 0x2a1e18);
    }
    if (full && f >= 1) {
      // The balcony: boards on brackets, a rail with close balusters.
      gb.surf = SURF.BOARDS;
      gb.box(0, y0 + 0.08, face + 0.5, w - 0.2, 0.1, 1.0, mul(wood, 1.1));
      gb.surf = SURF.TIMBER;
      gb.box(0, y0 + 0.9, face + 0.97, w - 0.2, 0.08, 0.08, 0x2a1e18);
      const m = rich() ? Math.max(4, Math.round(w / 0.35)) : Math.max(3, Math.round(w / 0.9));
      for (let i = 0; i <= m; i++) gb.box(-w / 2 + 0.1 + (i * (w - 0.2)) / m, y0 + 0.5, face + 0.97, 0.04, 0.8, 0.04, 0x2a1e18);
    }
    if (f < floors - 1) hisashi(gb, w + 0.2, y0 + fh - 0.05, face, full ? 0.7 : 0.4, roof, tileSurf(k));
  }
  if (full) {
    gb.surf = SURF.BOARDS;
    door(k, 0, zf, 2.2, pick(r, NOREN), true);
    gb.surf = tileSurf(k);
    gb.flaredRoof(1.6, 0.8, 2.7, 0.65, 0.35, 0.5, roof, mul(roof, 0.8));
    for (const s of [-1, 1]) chochin(k, s * 1.55, 2.2, zf + 0.6, false, 1.1);
    const sx = (r() < 0.5 ? -1 : 1) * (w / 2 - 0.4);
    gb.surf = SURF.GRAIN;
    gb.box(sx, fh + 1.3, zf + jut + 0.3, 0.7, 2.8, 0.12, 0x2a1e18);
    win.surf = SURF.GLASS;
    win.box(sx, fh + 1.3, zf + jut + 0.38, 0.5, 2.5, 0.03, night ? 0xfff0d0 : 0xe8e0d0);
  }
}

/** The roof of a ryokan, drawn after `yado`, reaching out over its jutting top floor. */
function yadoRoof(k: Kit, bp: BuildingPart, r: () => number): void {
  const { gb } = k;
  const roof = winterOf(k) ? SNOW : pick(r, [0x3e444c, 0x4a3a34, 0x2e3a44]);
  gb.surf = tileSurf(k);
  gb.flaredRoof(bp.w / 2, bp.d / 2 + 0.6, bp.h + 0.05, Math.min(bp.w, bp.d) * 0.3, 0.9, 0.5, roof, mul(roof, 0.7));
}

/** Draws a building of the old quarters. Returns false for a type it does not know. */
export function drawOld(k: Kit, p: Plot, bp: BuildingPart, full: boolean): boolean {
  const r = stream(bp.seed, OLD_LOOK);
  switch (bp.jp) {
    case 'koshiya':
      koshiya(k, p, bp, full, r, false);
      return true;
    case 'ochaya':
      koshiya(k, p, bp, full, r, true);
      return true;
    case 'okura':
      okura(k, bp, full, r);
      return true;
    case 'sakaya':
      sakaya(k, p, bp, full, r);
      return true;
    case 'buke':
      buke(k, bp, r);
      return true;
    case 'yamon':
      yamon(k, bp, r);
      return true;
    case 'yado':
      yado(k, bp, full, r);
      yadoRoof(k, bp, r);
      return true;
    default:
      return false;
  }
}

// ------------------------------------------------------------------ props

/** A person standing (the matsuri crowd), at local (x, z) facing yaw, into gb. */
export function person(gb: GB, x: number, z: number, yaw: number, r: () => number, s = 1): void {
  const c = Math.cos(yaw);
  const sn = Math.sin(yaw);
  const P = (lx: number, lz: number): [number, number] => [x + lx * c + lz * sn, z - lx * sn + lz * c];
  const cloth = pick(r, YUKATA);
  const sash = pick(r, [0xc83a2a, 0xe8c040, 0x2a2a30, 0xe88aa0]);
  gb.surf = SURF.PLASTER;
  // Legs and robe hem, torso, sash, head and hair; children now and then.
  const k = r() < 0.15 ? 0.62 : s * (0.92 + r() * 0.14);
  const [lx, lz] = P(0, 0);
  gb.box(lx, 0.45 * k, lz, 0.4 * k, 0.9 * k, 0.28 * k, mul(cloth, 0.85));
  gb.box(lx, 1.15 * k, lz, 0.46 * k, 0.55 * k, 0.3 * k, cloth);
  gb.box(lx, 0.92 * k, lz, 0.48 * k, 0.12 * k, 0.32 * k, sash);
  gb.box(lx, 1.58 * k, lz, 0.24 * k, 0.26 * k, 0.24 * k, 0xd8a888);
  gb.box(lx, 1.72 * k, lz, 0.26 * k, 0.08 * k, 0.26 * k, 0x1e1a18);
}

function yatai(k: Kit, q: PropPart, r: () => number): void {
  const { gb, win, night } = k;
  const { w, d } = q;
  const a = pick(r, [0xc8302a, 0x2a4a8a, 0xe8c040, 0x2a7a4a, 0xe86a2a]);
  const b = pick(r, [0xf0ece2, 0xe8e0d0]);
  // The counter and its goods, four posts, a striped awning sloping out to the street.
  gb.surf = SURF.BOARDS;
  gb.box(0, 0.45, -0.1, w - 0.1, 0.9, d * 0.6, 0x8a6a48);
  gb.surf = SURF.PLASTER;
  for (let i = 0; i < 4; i++) gb.box(-w / 2 + 0.4 + i * ((w - 0.8) / 3), 0.98, -0.1, 0.4, 0.14, 0.4, pick(r, [0xe8c040, 0xd84a3a, 0xf0e8d8, 0x8a5a3a, 0x6aa04a]));
  gb.surf = SURF.TIMBER;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box((sx * (w - 0.1)) / 2, 1.2, (sz * d) / 2, 0.07, 2.4, 0.07, 0x5a4a3a);
  gb.surf = SURF.PLASTER;
  const n = Math.max(3, Math.round(w / 0.45));
  for (let i = 0; i < n; i++) {
    const x0 = -w / 2 - 0.1 + (i * (w + 0.2)) / n;
    const x1 = -w / 2 - 0.1 + ((i + 1) * (w + 0.2)) / n;
    gb.quad([x0, 2.25, d / 2 + 0.45], [x1, 2.25, d / 2 + 0.45], [x1, 2.6, -d / 2], [x0, 2.6, -d / 2], i % 2 ? a : b);
  }
  gb.box(0, 2.15, d / 2 + 0.45, w + 0.2, 0.22, 0.03, a);
  // A row of bulbs (or paper lanterns) under the front of the awning, glowing.
  win.surf = SURF.GLASS;
  for (let x = -w / 2 + 0.3; x < w / 2; x += 0.6) win.box(x, 2.05, d / 2 + 0.3, 0.12, 0.14, 0.12, night ? 0xfff0b0 : 0xe8e4d0);
  if (rich()) {
    // The sign over the stall and a person behind the counter.
    win.box(0, 2.45, d / 2 + 0.38, Math.min(w - 0.6, 1.6), 0.24, 0.03, night ? mixc(a, 0xffffff, 0.4) : a);
    person(gb, 0, -d / 2 + 0.3, Math.PI, r);
  }
}

function dashi(k: Kit, q: PropPart, r: () => number): void {
  const { gb, win, night } = k;
  const { w, d, h } = q;
  const lac = 0x2a1a16;
  const red = 0xb0281e;
  const gold = 0xc8a040;
  // Four great wheels, the chassis, a tier hung with red drapes and gold trim, posts, a curved roof, lanterns.
  gb.surf = SURF.BOARDS;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box((sx * w) / 2, 0.6, (sz * d) / 2.8, 0.22, 1.2, 1.2, 0x4a3426);
  gb.box(0, 1.25, 0, w, 0.3, d, lac);
  gb.surf = SURF.PLASTER;
  gb.box(0, 2.1, 0, w - 0.2, 1.4, d - 0.3, red);
  gb.box(0, 2.85, 0, w, 0.12, d, gold);
  gb.surf = SURF.TIMBER;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box((sx * (w - 0.4)) / 2, 3.9, (sz * (d - 0.6)) / 2, 0.16, 2.0, 0.16, lac);
  gb.surf = SURF.PLASTER;
  gb.box(0, 3.4, 0, w - 0.7, 1.0, d - 0.9, 0xe8dcc0);
  gb.surf = SURF.TILES;
  gb.flaredRoof(w / 2, d / 2, 4.9, 0.9, 0.4, 0.35, winterOf(k) ? SNOW : lac, gold);
  gb.surf = SURF.GRAIN;
  gb.box(0, h - 0.6, 0, 0.12, 1.4, 0.12, gold);
  // Lanterns round the roof's edge and up the mast.
  win.surf = SURF.GLASS;
  for (const sx of [-1, 1])
    for (let z = -d / 2 + 0.3; z <= d / 2 - 0.2; z += 0.75) win.cylinder((sx * (w + 0.3)) / 2, z, 0.16, 4.3, 4.7, night ? 0xff7040 : 0xd8402a, 0, 0, 6);
  for (let y = 5.6; y < h - 0.4; y += 0.5) win.cylinder(0.25, 0, 0.13, y, y + 0.32, night ? 0xffe0a0 : 0xf0e8d8, 0, 0, 6);
  // Rope to pull it, the pullers by it.
  gb.surf = SURF.TIMBER;
  gb.box(0, 0.9, d / 2 + 1.6, 0.05, 0.05, 3.2, 0xe8e0c8);
  if (rich()) for (let i = 0; i < 4; i++) person(gb, (i % 2 ? 0.5 : -0.5), d / 2 + 0.9 + i * 0.6, 0, r);
}

/** A square limb between two points of the frame (the posed builder places it). */
function beam(gb: GB, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, w: number, hex: number): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const l = Math.hypot(dx, dy, dz) || 1;
  let sx = -dz;
  let sz = dx;
  const sl = Math.hypot(sx, sz);
  if (sl < 0.05 * l) {
    sx = 1;
    sz = 0;
  } else {
    sx /= sl;
    sz /= sl;
  }
  // The other side vector: the beam's direction crossed with s.
  const ux = (dy * sz) / l;
  const uy = (dz * sx - dx * sz) / l;
  const uz = (-dy * sx) / l;
  const h = w / 2;
  const c = (p: { x: number; y: number; z: number }, i: number, j: number): [number, number, number] => [p.x + (sx * i + ux * j) * h, p.y + uy * j * h, p.z + (sz * i + uz * j) * h];
  const q: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let k = 0; k < 4; k++) {
    const [i0, j0] = q[k];
    const [i1, j1] = q[(k + 1) % 4];
    gb.quad(c(a, i0, j0), c(a, i1, j1), c(b, i1, j1), c(b, i0, j0), hex, 0.88 + 0.12 * (k % 2));
  }
}

/**
 * A weeping willow `h` tall at the frame's origin (by the canals and the hot stream): a leaning,
 * forked trunk, a rounded crown, and fine strands of every length hanging from it. `over(x, z)`
 * (in the frame): is that spot over the road? Strands there stop above car height. Its rolls come
 * from a stream of its own, so the caller's `r` loses no draw.
 */
export function willow(k: Pick<Kit, 'gb' | 'b'>, h: number, r: () => number, over?: (x: number, z: number) => boolean): void {
  const { gb } = k;
  const season = k.b.season;
  const bare = season === 'winter' || k.b.bareTrees === true;
  const snow = bare && (season === 'winter' || k.b.groundKind === 'snow');
  const leaf = season === 'autumn' ? 0xe0c456 : season === 'spring' ? 0x94b868 : 0x6a9a4e;
  const own = stream(Math.floor(r() * 1e9), OLD_LOOK ^ 0x77);
  const hi = rich();
  const bark = 0x4a3c30;
  // The trunk leans one way and splits low into two limbs, a twig or two off each.
  const lean = (own() - 0.5) * 1.1;
  const dir = own() * Math.PI * 2;
  const lx = Math.cos(dir);
  const lz = Math.sin(dir);
  const at = (t: number, off: number): { x: number; y: number; z: number } => ({ x: lx * (lean * t + off), y: h * t, z: lz * (lean * t + off) });
  gb.surf = SURF.TIMBER;
  const fork = at(0.32, 0);
  beam(gb, { x: 0, y: -0.2, z: 0 }, fork, 0.5, bark);
  const limbs: { x: number; y: number; z: number }[] = [];
  for (const s of [-1, 1]) {
    const mid = at(0.55, s * 0.6);
    const tip = at(0.8 + own() * 0.08, s * (1.3 + own() * 0.5));
    beam(gb, fork, mid, 0.3, bark);
    beam(gb, mid, tip, 0.2, bark);
    limbs.push(mid, tip);
    if (hi) beam(gb, mid, at(0.72, s * 1.9), 0.1, bark);
  }
  const crownC = at(0.74, 0);
  const R = 0.36 * h;
  if (snow) {
    // A little snow along the upper side of the limbs.
    gb.surf = SURF.PLASTER;
    for (const q of limbs) gb.box(q.x, q.y + 0.1, q.z, 0.34, 0.07, 0.34, 0xf0f2f4);
  }
  if (!bare) {
    // The crown: a few rounded clumps of leaf, the strands hang from their rim.
    const n = hi ? 7 : 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + own() * 0.5;
      const d = i === 0 ? 0 : R * (0.5 + own() * 0.25);
      blob(gb, crownC.x + Math.cos(a) * d, crownC.y + (i === 0 ? 0.3 * R : -0.05 * R + own() * 0.2 * R), crownC.z + Math.sin(a) * d, R * (i === 0 ? 0.7 : 0.55), mul(leaf, 0.95 + own() * 0.2), mul(leaf, 0.92), 1.05, 6);
    }
  }
  // Strands: thin ribbons that bend out and back, long and short, calm greens (bare: thin twigs).
  gb.surf = SURF.GRAIN;
  const strands = hi ? 52 : 22;
  for (let i = 0; i < strands; i++) {
    const a = (i / strands) * Math.PI * 2 + own() * 0.6;
    const rim = R * (0.6 + own() * 0.6);
    const x = crownC.x + Math.cos(a) * rim;
    const z = crownC.z + Math.sin(a) * rim;
    const top = crownC.y - R * 0.35 - own() * R * 0.2 + (1 - rim / R) * R * 0.3;
    let len = (bare ? 0.4 : 0.22) * h + own() * 0.36 * h;
    // Over the road they hang no lower than above a car.
    const floor = over?.(x, z) ? 2.9 : 0.35;
    len = Math.min(len, top - floor);
    if (len < 0.4) continue;
    const wd = bare ? 0.025 : 0.11 + own() * 0.07;
    const tx = -Math.sin(a) * wd;
    const tz = Math.cos(a) * wd;
    const out = 0.12 + own() * 0.12;
    const ox = Math.cos(a) * out;
    const oz = Math.sin(a) * out;
    const col = mul(bare ? 0x5a4a38 : leaf, 0.85 + own() * 0.3);
    const tipCol = bare ? col : mixc(col, 0xa8b060, 0.3);
    const m = len * 0.5;
    gb.quad([x - tx, top, z - tz], [x + tx, top, z + tz], [x + ox + tx * 0.8, top - m, z + oz + tz * 0.8], [x + ox - tx * 0.8, top - m, z + oz - tz * 0.8], col);
    gb.tri([x + ox - tx * 0.8, top - m, z + oz - tz * 0.8], [x + ox + tx * 0.8, top - m, z + oz + tz * 0.8], [x + ox * 0.4, top - len, z + oz * 0.4], tipCol);
  }
}

/** Draws a prop of the old quarters. Returns false for a kind it does not know. */
export function drawOldProp(k: Kit, p: Plot, q: PropPart): boolean {
  const { gb, win, night } = k;
  const r = stream(q.seed, OLD_LOOK ^ 0x51);
  switch (q.kind as string) {
    case 'andon': {
      // A floor lantern: a wooden frame round a paper box, aglow.
      gb.surf = SURF.TIMBER;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box(sx * 0.16, 0.5, sz * 0.16, 0.04, 1.0, 0.04, 0x2a1e18);
      gb.box(0, 1.02, 0, 0.4, 0.05, 0.4, 0x2a1e18);
      win.surf = SURF.GLASS;
      win.box(0, 0.65, 0, 0.3, 0.55, 0.3, night ? 0xffd890 : 0xf0e8d8);
      return true;
    }
    case 'bench': {
      // A tea house bench in red felt under a red parasol.
      gb.surf = SURF.PLASTER;
      gb.box(0, 0.42, 0, q.w, 0.08, 0.55, 0xc8302a);
      gb.surf = SURF.TIMBER;
      for (const s of [-1, 1]) gb.box(s * (q.w / 2 - 0.1), 0.2, 0, 0.08, 0.4, 0.45, 0x3a2a20);
      gb.box(q.w / 2 - 0.3, 1.1, -0.1, 0.05, 2.2, 0.05, 0x3a2a20);
      gb.surf = SURF.PLASTER;
      gb.cylinder(q.w / 2 - 0.3, -0.1, 1.2, 2.0, 2.02, 0xc8302a, 0.45, 0xc8302a, 10);
      return true;
    }
    case 'willow':
      willow(k, q.h, r, (lx, lz) => {
        const c = toWorld(p.x, p.z, p.rot, q.lx, q.lz);
        const w = toWorld(c.x, c.z, p.rot, lx, lz);
        const ni = k.road.nearestIndex(w.x, w.z);
        return ni >= 0 && k.road.distanceToRoad(w.x, w.z) < k.road.halfAt(ni) + 0.8;
      });
      return true;
    case 'bukewall': {
      const along = q.w >= q.d;
      const L = along ? q.w : q.d;
      const T = along ? q.d : q.w;
      const bx = (w: number, h: number, y: number, hex: number) => (along ? gb.box(0, y, 0, L, h, w, hex) : gb.box(0, y, 0, w, h, L, hex));
      gb.surf = SURF.STONE;
      bx(T + 0.1, 0.6, 0.3, 0x8a867c);
      gb.surf = SURF.PLASTER;
      bx(T - 0.1, q.h - 0.95, 0.6 + (q.h - 0.95) / 2, 0xc8ac80);
      gb.surf = SURF.TIMBER;
      bx(T - 0.06, 0.12, q.h - 0.38, 0x3a2a20);
      gb.surf = SURF.TILES;
      bx(T + 0.5, 0.22, q.h - 0.18, winterOf(k) ? SNOW : 0x3a3e44);
      return true;
    }
    case 'yatai':
      yatai(k, q, r);
      return true;
    case 'nobori': {
      const hex = pick(r, [0xc8302a, 0x1f3a6a, 0xf0ece2, 0xe8c040, 0x2a6a3a]);
      gb.surf = SURF.TIMBER;
      gb.box(0, q.h / 2, 0, 0.07, q.h, 0.07, 0x6a5a3a);
      gb.box(0.33, q.h - 0.15, 0, 0.66, 0.05, 0.05, 0x6a5a3a);
      gb.surf = SURF.PLASTER;
      gb.quad([0.03, q.h - 0.18, 0.02], [0.66, q.h - 0.18, 0.02], [0.66, q.h - 3.8, 0.02], [0.03, q.h - 3.8, 0.02], hex);
      gb.quad([0.66, q.h - 0.18, -0.02], [0.03, q.h - 0.18, -0.02], [0.03, q.h - 3.8, -0.02], [0.66, q.h - 3.8, -0.02], hex, 0.9);
      gb.quad([0.12, q.h - 0.6, 0.03], [0.56, q.h - 0.6, 0.03], [0.56, q.h - 2.9, 0.03], [0.12, q.h - 2.9, 0.03], mixc(hex, hex === 0xf0ece2 ? 0x1e1a18 : 0xffffff, 0.7));
      return true;
    }
    case 'crowd': {
      const n = rich() ? 3 + Math.floor(r() * 3) : 2;
      for (let i = 0; i < n; i++) person(gb, (r() - 0.5) * (q.w - 0.4), (r() - 0.5) * (q.d - 0.3), (r() - 0.5) * 2.4 + (r() < 0.3 ? Math.PI : 0), r);
      return true;
    }
    case 'dashi':
      dashi(k, q, r);
      return true;
    case 'gaslamp':
      gasLamp(k);
      return true;
    case 'barrels': {
      if (!rich()) return true;
      gb.surf = SURF.PLASTER;
      const n = Math.max(2, Math.floor(q.w / 0.6));
      for (let i = 0; i < n; i++) {
        const x = -q.w / 2 + 0.3 + i * 0.6;
        gb.cylinder(x, 0, 0.28, 0, 0.55, 0xe8dcc0, 0, 0xe8dcc0, 8);
        gb.box(x, 0.3, 0.27, 0.3, 0.24, 0.02, pick(r, [0xc8302a, 0x1f3a6a, 0x2a2a30]));
      }
      for (let i = 0; i < n - 1; i++) gb.cylinder(-q.w / 2 + 0.6 + i * 0.6, 0, 0.28, 0.56, 1.1, 0xe8dcc0, 0, 0xe8dcc0, 8);
      return true;
    }
    default:
      return false;
  }
}
