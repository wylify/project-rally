// Draws the buildings and signs of the megacity kit (cityKit.ts plans them).
// Four builders share the work, so a stretch of city is about four draw calls:
// `walls` (facade tiles), `art` (shop fronts, signs), `gb` (solid details in the
// surface atlas) and the light cards of onsenGlow.ts.
//
// Three levels: 0 has shops with depth, balconies, cages, air conditioners and
// roof clutter; 1 has the same facades flat, with painted shop fronts; 2 is a
// textured block with its crown.

import * as THREE from 'three';
import { SURF, type Surf } from './atlas';
import { ART, BOARD, PLAIN_SIZE, WHITE, SHOP_SIGNS, SHUT, TILE, bladeRect, boardRect, flatRect, shopRect, signLight, type City, type Rect, type Tile } from './cityArt';
import { inset as drawnIn, edges, type Shape } from './cityShape';
import { GROUND, SCREEN_OUT, WALK_CLEAR, type CityPart, type CityScreen, type CitySign, type Face, verandah } from './cityKit';
import { stream } from './noise';
import { glowCard, pool, streak } from './onsenGlow';
import type { GB } from './structures';

type V3 = [number, number, number];

/** Where a face stands: (u along it to the right seen from outside, y, out from it). */
export interface Frame {
  x: number;
  z: number;
  nx: number;
  nz: number;
}
export const at = (f: Frame, u: number, y: number, o: number): V3 => [f.x + f.nx * o + f.nz * u, y, f.z + f.nz * o - f.nx * u];

/** Quads sharing corners; colour, texture place, and a tile if the texture is an atlas. */
export class Sheet {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  cell: number[] = [];
  idx: number[] = [];
  private c = new THREE.Color();

  quad(p: [V3, V3, V3, V3], n: V3, uv: Rect, hex: number, k0 = 1, k1 = k0, cell = 0): void {
    const o = this.pos.length / 3;
    const c = this.c.setHex(hex);
    p.forEach((q, i) => {
      const k = i < 2 ? k0 : k1;
      this.pos.push(q[0], q[1], q[2]);
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(c.r * k, c.g * k, c.b * k);
      this.uv.push(i === 1 || i === 2 ? uv[2] : uv[0], i < 2 ? uv[1] : uv[3]);
      this.cell.push(cell);
    });
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }

  /** A level piece with its corners in order, its texture laid by the map, `size` m a tile. */
  fan(p: V3[], size: number, hex: number, cell: number): void {
    const o = this.pos.length / 3;
    const c = this.c.setHex(hex);
    for (const q of p) {
      this.pos.push(q[0], q[1], q[2]);
      this.nor.push(0, 1, 0);
      this.col.push(c.r, c.g, c.b);
      this.uv.push(q[0] / size, -q[2] / size);
      this.cell.push(cell);
    }
    for (let i = 1; i + 1 < p.length; i++) this.idx.push(o, o + i, o + i + 1);
  }

  geometry(tiled: boolean): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (tiled) g.setAttribute('aCell', new THREE.Float32BufferAttribute(this.cell, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** Rise of the ground per metre along world x and z. */
export function slopeAt(g: (x: number, z: number) => number, x: number, z: number): [number, number] {
  return [(g(x + 2, z) - g(x - 2, z)) / 4, (g(x, z + 2) - g(x, z - 2)) / 4];
}

export interface Sink {
  city: City;
  walls: Sheet;
  art: Sheet;
  gb: GB;
  ground: (x: number, z: number) => number;
  /** How wet the ground is, 0..1. */
  wet: number;
  /** Tokyo after dark: everything that shines throws its colour on walls and ground, and more of it does. */
  neon: boolean;
  /** Snow lies on the roofs. */
  snow?: boolean;
  /** Graphics: 0 HIGH, 1 LOW (signs without frames), 2 ULTRA LOW (and less light round them). */
  level?: number;
}

const WALLS: Record<string, number[]> = {
  tonglau: [0xe2d6b4, 0xaec4b2, 0xe0b4a6, 0xb8c6d2, 0xdcc67c, 0xc6beb0, 0xd4a07c, 0xd8dcd4, 0x9cb4a8],
  slab: [0xe6dccb, 0xccd8d6, 0xe6c8b8, 0xc0ccb8, 0xd8cca4, 0xc8c2cc, 0xdadad4],
  pencil: [0xc4c0b8, 0x94604a, 0xdedace, 0x626a76, 0xb08664, 0x70807a, 0xccba9e, 0x484a50, 0x7c4238, 0xe6e4de],
  mansion: [0xdcd4c4, 0xb8906f, 0xe8e4da, 0xaca79f, 0xa87058, 0xcabfa8],
  office: [0xbcbec0, 0xcfc8ba, 0x949ba2, 0x7a7670, 0xd8d4ca, 0xa89684],
  villa: [0xf0ece0, 0xe8e0cc, 0xdce4e0, 0xe6d2c0],
  tower: [0xa4bac6, 0x94b0ae, 0x8496ac, 0xbcc4c8, 0xa09a7c, 0x7c98a8, 0xb8a894],
};
const ACCENT = [0xb8342a, 0xe0a828, 0x2a6a9a, 0x2c7a56, 0xe07830, 0x7a3a6a, 0xd8d4c8];
const CLOTH = [0xe8e6e0, 0xc04a3a, 0x3a6aa0, 0xe0b84a, 0x7aa88a, 0xd89ab0, 0x4a4a58];
const STEEL = 0x5a6064;

const pick = <T>(a: readonly T[], q: number): T => a[Math.floor(q * a.length) % a.length];

/** A wall lying on the face from u0 to u1: `nu` x `nv` tiles, or by the metre. */
function wall(k: Sink, f: Frame, u0: number, u1: number, y0: number, y1: number, o: number, tile: Tile, hex: number, reps: [number, number, number, number] | null, k0 = 1, k1 = k0): void {
  if (u1 - u0 < 0.02 || y1 - y0 < 0.02) return;
  const uv: Rect = reps ? [reps[0], reps[1], reps[0] + reps[2], reps[1] + reps[3]] : [u0 / PLAIN_SIZE, y0 / PLAIN_SIZE, u1 / PLAIN_SIZE, y1 / PLAIN_SIZE];
  k.walls.quad([at(f, u0, y0, o), at(f, u1, y0, o), at(f, u1, y1, o), at(f, u0, y1, o)], [f.nx, 0, f.nz], uv, hex, k0, k1, tile);
}
function picture(k: Sink, f: Frame, u0: number, u1: number, y0: number, y1: number, o: number, r: Rect, hex = 0xffffff): void {
  k.art.quad([at(f, u0, y0, o), at(f, u1, y0, o), at(f, u1, y1, o), at(f, u0, y1, o)], [f.nx, 0, f.nz], r, hex);
}
/** A patch of plain light: a tube, a slot window. */
function bright(k: Sink, f: Frame, u0: number, u1: number, y0: number, y1: number, o: number, hex: number): void {
  picture(k, f, u0, u1, y0, y1, o, [WHITE[0], WHITE[1], WHITE[0], WHITE[1]], hex);
}
/** A box on the face: middle u, bottom y, how far out it begins and ends. */
function solid(k: Sink, f: Frame, u: number, w: number, y0: number, y1: number, o0: number, o1: number, hex: number, surf: Surf = SURF.PLASTER): void {
  k.gb.at(f.x, 0, f.z, Math.atan2(f.nx, f.nz));
  k.gb.surf = surf;
  k.gb.box(u, (y0 + y1) / 2, (o0 + o1) / 2, w, y1 - y0, o1 - o0, hex);
}
/** An upright drum at the builder's pose, with a lid (a cone if `cone` is over 0). */
export function drum(g: GB, x: number, z: number, r: number, y0: number, y1: number, hex: number, seg = 8, cone = 0, lid = hex): void {
  for (let i = 0; i < seg; i++) {
    const [a, b] = [(i / seg) * Math.PI * 2, ((i + 1) / seg) * Math.PI * 2];
    const [ax, az, bx, bz] = [x + Math.cos(a) * r, z + Math.sin(a) * r, x + Math.cos(b) * r, z + Math.sin(b) * r];
    g.quad([bx, y0, bz], [ax, y0, az], [ax, y1, az], [bx, y1, bz], hex, 0.88 + 0.12 * Math.cos(a - 0.8));
    g.tri([bx, y1, bz], [ax, y1, az], [x, y1 + cone, z], lid);
  }
}
/** Only what is seen of a ledge or parapet from the street: front, top, underside. */
function band(k: Sink, f: Frame, u0: number, u1: number, y0: number, y1: number, o0: number, o1: number, hex: number, surf: Surf = SURF.PLASTER): void {
  const g = k.gb;
  g.surf = surf;
  g.quadW(at(f, u0, y0, o1), at(f, u1, y0, o1), at(f, u1, y1, o1), at(f, u0, y1, o1), hex);
  g.quadW(at(f, u0, y1, o1), at(f, u1, y1, o1), at(f, u1, y1, o0), at(f, u0, y1, o0), hex, 0.8);
  g.quadW(at(f, u0, y0, o0), at(f, u1, y0, o0), at(f, u1, y0, o1), at(f, u0, y0, o1), hex, 0.7);
  for (const [u, s] of [[u0, -1], [u1, 1]] as const) {
    const q: [V3, V3, V3, V3] = [at(f, u, y0, o1), at(f, u, y0, o0), at(f, u, y1, o0), at(f, u, y1, o1)];
    if (s < 0) q.reverse();
    g.quadW(...q, hex, 0.9);
  }
}

/** A flat lid over a shape, seen from above. */
const lid = (s: Sheet, p: Shape, y: number, size: number, hex: number, tile: Tile): void => s.fan(p.map((c): V3 => [c.x, y, c.z]), size, hex, tile);

/** Blocks a building is made of: inset from the lot, from, to (over its ground floor level). */
function tiers(p: CityPart, q: number): [number, number, number][] {
  if (p.kind !== 'tower' && !(p.kind === 'office' && p.h > 42)) return [[0, 0, p.h]];
  const m = Math.min(p.hx, p.hz);
  const cut = (s: number) => GROUND + 3.8 * Math.round(((p.h - GROUND) * s) / 3.8);
  if (m < 6 || q < 0.3) return [[0, 0, p.h]];
  if (q < 0.6) return [[0, 0, cut(0.82)], [m * 0.2, cut(0.82), p.h]];
  if (q < 0.8) return [[0, 0, cut(0.6)], [m * 0.14, cut(0.6), cut(0.86)], [m * 0.36, cut(0.86), p.h]];
  return [[0, 0, GROUND + 3.8 * 3], [m * 0.16, GROUND + 3.8 * 3, p.h]];
}

export function drawPart(k: Sink, p: CityPart): void {
  const r = stream(p.seed, 0x77);
  if (p.kind === 'terrace' || p.kind === 'woods') return terrace(k, p, r);
  if (p.kind === 'low') return low(k, p, r);
  const hex = pick(WALLS[p.kind], r());
  const style = r();
  const shape = r();
  const glassy = p.kind === 'tower' || p.kind === 'office';
  const S = p.kind === 'villa' ? 3.1 : p.kind === 'tonglau' || p.kind === 'mansion' ? 3 : p.kind === 'slab' ? 2.9 : p.kind === 'pencil' ? 3.3 : p.kind === 'office' ? 3.7 : 3.8;
  const T: Tile[] =
    p.kind === 'tonglau' ? (style < 0.5 ? [TILE.STEEL, TILE.CAGE] : style < 0.8 ? [TILE.STEEL] : [TILE.CAGE, TILE.STEEL, TILE.STEEL])
    : p.kind === 'slab' ? (style < 0.35 ? [TILE.STEEL, TILE.STEEL, TILE.BATH] : style < 0.7 ? [TILE.SLIDE, TILE.BATH] : [TILE.STEEL, TILE.CAGE, TILE.BATH, TILE.CAGE])
    : p.kind === 'pencil' ? (style < 0.3 ? [TILE.RIBBON] : style < 0.55 ? [TILE.PUNCH] : style < 0.75 ? [TILE.GLASS2] : [TILE.SLIDE])
    : p.kind === 'mansion' ? [TILE.BALCONY]
    : p.kind === 'villa' ? [style < 0.5 ? TILE.SLIDE : TILE.PUNCH]
    : p.kind === 'office' ? [style < 0.4 ? TILE.RIBBON : style < 0.7 ? TILE.PUNCH : TILE.FINS]
    : [style < 0.42 ? TILE.GLASS : style < 0.8 ? TILE.GLASS2 : TILE.FINS];
  const bay = glassy ? 3.4 : p.kind === 'pencil' ? 2.6 : 3;
  const hue = Math.floor(r() * 400);
  const plain: Tile = p.kind === 'tonglau' || p.kind === 'slab' ? TILE.STAINED : p.kind === 'pencil' || p.kind === 'mansion' || p.kind === 'villa' ? (style < 0.5 ? TILE.TILES : TILE.PLASTER) : TILE.CONCRETE;
  const blocks = tiers(p, shape);
  const near = p.lod < 2;
  const lip = near ? 0.9 : 0;
  if (p.kind === 'villa') villaWall(k, p, hex);

  blocks.forEach(([inset, b0, b1], n) => {
    const pts = inset ? drawnIn(p.pts, inset) : p.pts;
    if (pts.length < 3) return;
    const q = { x: p.x, z: p.z, hx: Math.max(0.5, p.hx - inset), hz: Math.max(0.5, p.hz - inset) };
    const roofY = p.y + b1;
    const last = n === blocks.length - 1;
    // (Sides drawn in keep what is known of the side below them.)
    const faces: Face[] = inset ? edges(pts).map((e) => ({ ...(p.faces.find((f) => f.nx * e.nx + f.nz * e.nz > 0.999) ?? p.faces[0]), ...e })) : p.faces;
    faces.forEach((face, i) => {
      // What nobody sees has no wall; what rises behind something begins where it shows.
      if (!face.seen) return;
      const f: Frame = face;
      const half = face.half;
      const low = n ? p.y + b0 : p.y + GROUND;
      const all = Math.round((roofY - low) / S);
      const skip = Math.max(0, Math.min(all - 1, Math.floor((face.under - low) / S)));
      const open = face.role !== 'blind';
      const from = low + skip * S;
      if (!n && !skip) {
        // The ground storey and what the slope shows under it.
        if (open && p.lod === 0 && half > 1.1 && p.kind !== 'villa') shops(k, p, f, half, hex, plain, r);
        else {
          wall(k, f, -half, half, p.lo - 0.4, from, 0, plain, hex, null, 0.62, 0.86);
          if (p.lod === 1 && half > 1.6 && p.kind !== 'villa' && (open || face.near < 30)) flatShops(k, p, f, half, r);
        }
      }
      const storeys = all - skip;
      if (storeys < 1) return;
      // Old houses and narrow ones have bare flanks; everything else has windows all round.
      const bare = half < 0.9 || (face.role === 'blind' && (p.kind === 'pencil' || p.kind === 'tonglau' || (p.kind === 'mansion' && !face.t)));
      if (bare) {
        wall(k, f, -half, half, from, roofY, 0, plain, hex, null, 0.82, 0.95);
        if (near && half > 3) {
          const u = (r() - 0.5) * half;
          wall(k, f, u - 1.3, u + 1.3, from, from + storeys * S, 0.02, TILE.BATH, hex, [hue, 7 + skip, 1, storeys], 0.9);
          // A bare flank the road or the deck looks at carries an advertisement.
          const w = Math.min(half * 1.7, 11);
          const board = face.near < 60 && w > 5 && roofY - from > w * 0.5 + 6 && r() < 0.55;
          if (board) {
            const y = roofY - 1.2 - w / 2;
            picture(k, f, -w / 2, w / 2, y, y + w / 2, 0.035, boardRect(Math.floor(r() * 4)), 0xe0ded8);
            if (k.neon) halo(f, 0, y + w / 4, w * 0.8, w * 0.5, 0.05, 0xffe0b0, 0.2);
          }
          if (k.neon && face.near < 60) flankLights(k, p, f, half, from, board ? roofY - 1.6 - w / 2 : roofY, S, u, hue);
        }
        return;
      }
      const cols = Math.max(1, Math.round((half * 2) / bay));
      const w = (half * 2) / cols;
      const rich = p.lod === 0 && face.near < 46 && !n;
      if (p.kind === 'mansion' && open && p.lod < 2 && half > 1.6) {
        // Balconies all along: the wall stands back, parapets on the building's line.
        const back = -1.15;
        wall(k, f, -half, half, from, from + storeys * S, back, TILE.BALCONY, hex, [hue + i * 50, 3 + skip, cols, storeys], 0.92);
        const par = style < 0.5 ? hex : 0xe4e0d8;
        for (let s = 0; s <= storeys; s++) band(k, f, -half, half, from + s * S - 0.14, s === storeys ? from + s * S + 0.1 : from + s * S + 1.02, back, 0, s === storeys ? hex : par, SURF.PLASTER);
        for (let c = 0; c <= cols; c += 2) {
          const u = Math.min(half - 0.09, Math.max(-half + 0.09, -half + c * w));
          solid(k, f, u, 0.18, from, from + storeys * S, back, 0.03, hex);
        }
        if (rich) balconyLife(k, f, half, from, S, Math.min(storeys, k.level ? 3 : 7), cols, w, r);
      } else if (T.length === 1) wall(k, f, -half, half, from, roofY, 0, T[0], hex, [hue + i * 50, 3 + skip, cols, storeys], 0.9, 1);
      else if (p.lod === 2 || (!open && p.lod === 1)) {
        // Far off: a few broad stripes of the same windows.
        const runs = Math.min(3, Math.max(1, Math.round(cols / 4)));
        for (let c = 0; c < runs; c++) wall(k, f, -half + (half * 2 * c) / runs, -half + (half * 2 * (c + 1)) / runs, from, roofY, 0, T[c % T.length], hex, [hue + i * 50 + c * 9, 3 + skip, Math.max(1, Math.round(cols / runs)), storeys], 0.9, 1);
      } else for (let c = 0; c < cols; c++) wall(k, f, -half + c * w, -half + (c + 1) * w, from, roofY, 0, T[(c + (p.seed % 3)) % T.length], c % 4 === 3 && p.kind === 'slab' ? pick(ACCENT, (p.seed % 71) / 71) : hex, [hue + i * 50 + c, 3 + skip, 1, storeys], 0.9, 1);
      if (rich && open && !skip && half > 1.4) fronts(k, p, f, half, from, S, storeys, cols, w, hex, style, r);
      if (p.lod === 0 && last && open) band(k, f, -half - 0.12, half + 0.12, roofY - 0.28, roofY + 0.06, 0, 0.2, hex, SURF.PLASTER);
    });
    if (!p.roof) {
      // Only its outline shows: the lift house on top, no roof.
      if (last && near) roof(k, p, q, roofY - lip, hex, plain, r);
      return;
    }
    // Its roof, sunk behind the walls' top.
    const y = roofY - (last ? lip : 0);
    lid(k.walls, pts, y, 4, k.snow ? 0xf4f6fa : 0x8c8a88, k.snow ? TILE.PLASTER : TILE.ROOF);
    if (last && lip)
      for (const face of faces) {
        // The parapet's inner side, seen from the deck and from above.
        const f: Frame = { ...face, nx: -face.nx, nz: -face.nz };
        wall(k, f, -face.half, face.half, y, roofY, 0.02, plain, hex, null, 0.8);
      }
    if (last) roof(k, p, q, y, hex, plain, r);
  });
}

// ------------------------------------------------------------------ street level

/** Shop fronts set back in their openings, each on its own bit of the slope. */
function shops(k: Sink, p: CityPart, f: Frame, half: number, hex: number, plain: Tile, r: () => number): void {
  const top = p.y + GROUND;
  const n = Math.max(1, Math.round((half * 2) / 4.5));
  const w = (half * 2) / n;
  const small = p.kind === 'tonglau' || p.kind === 'pencil';
  const hall = r() < (small ? 0.3 : 0.8) ? Math.floor(r() * n) : -1;
  const grand = p.kind === 'tower' || p.kind === 'office';
  const first = Math.floor(r() * 8);
  for (let i = 0; i < n; i++) {
    const [u0, u1] = [-half + i * w, -half + (i + 1) * w];
    let fl = -Infinity;
    let lo = Infinity;
    for (const u of [u0, (u0 + u1) / 2, u1])
      for (const o of [0.1, 0.9]) {
        const q = at(f, u, 0, o);
        const h = k.ground(q[0], q[2]);
        fl = Math.max(fl, h);
        lo = Math.min(lo, h);
      }
    fl += 0.1;
    const roll = r();
    const roll2 = r();
    const roll3 = r();
    // (Never the same shop twice running.)
    const face = (first + i * 3 + (r() < 0.3 ? 1 : 0)) % 8;
    if (fl > p.y + 0.95 || w < 2.4) {
      // The slope has risen past the shop floor: a plain wall.
      wall(k, f, u0, u1, p.lo - 0.4, top, 0, plain, hex, null, 0.7, 0.9);
      continue;
    }
    const D = 0.36;
    const H = 2.72;
    const m = 0.2;
    const lift = Math.min(top - 0.3, fl + H);
    // Opening: picture at the back, reveals, a step, the wall over it.
    const kind = i === hall ? 9 : grand && roll < 0.18 ? 9 : roll2 < (k.neon ? 0.04 : 0.17) ? SHUT[0] : k.city === 'tokyo' ? (roll2 < 0.25 && !(k.neon && roll2 < 0.17) ? 6 : face) : face === 6 ? 1 : face;
    const shut = SHUT.includes(kind as 8);
    picture(k, f, u0 + m, u1 - m, fl, lift, -D, shopRect(kind), shut ? 0x7c8088 : 0xffffff);
    solid(k, f, (u0 + u1) / 2, u1 - u0, lo - 0.6, fl, -D, 0.03, 0x8e8a84, SURF.CONCRETE);
    const g = k.gb;
    g.surf = SURF.PLASTER;
    const dark = kind === 6 ? 0x3a2a30 : hex;
    g.quadW(at(f, u0 + m, fl, 0), at(f, u0 + m, fl, -D), at(f, u0 + m, lift, -D), at(f, u0 + m, lift, 0), dark, 0.7);
    g.quadW(at(f, u1 - m, fl, -D), at(f, u1 - m, fl, 0), at(f, u1 - m, lift, 0), at(f, u1 - m, lift, -D), dark, 0.7);
    g.quadW(at(f, u0 + m, lift, -D), at(f, u1 - m, lift, -D), at(f, u1 - m, lift, 0), at(f, u0 + m, lift, 0), dark, 0.6);
    wall(k, f, u0, u0 + m, fl, lift, 0, plain, hex, null, 0.72, 0.9);
    wall(k, f, u1 - m, u1, fl, lift, 0, plain, hex, null, 0.72, 0.9);
    wall(k, f, u0, u1, lift, top, 0, plain, hex, null, 0.9);
    const mid = (u0 + u1) / 2;
    // The name board over it.
    if (kind !== 9 && top - lift > 0.75) {
      const h = Math.min(1.12, top - lift - 0.1, (w - 0.3) / 4);
      const sw = h * 4;
      const s = pick(SHOP_SIGNS[k.city][kind], roll3);
      solid(k, f, mid, sw + 0.08, lift + 0.06, lift + 0.1 + h, 0, 0.14, 0x3a3c40, SURF.STEEL);
      picture(k, f, mid - sw / 2, mid + sw / 2, lift + 0.08, lift + 0.08 + h, 0.15, flatRect(s), shut ? 0x8c9098 : 0xffffff);
      if (!shut) signGlow(k, f, mid, lift, signLight(k.city, 'flat', s), 0.3);
      if (!shut && k.neon) neonShop(k, f, mid, w, lift + 0.6, signLight('tokyo', 'flat', s));
    }
    // An awning, high enough to walk under.
    if (kind !== 9 && kind !== 6 && roll < 0.5) {
      const hexA = pick(ACCENT, roll3 * 0.99);
      const [ya, yb] = [lift + 0.04, Math.max(fl + WALK_CLEAR + 0.02, lift - 0.2)];
      const st = 6;
      g.surf = SURF.GRAIN;
      for (let j = 0; j < st; j++) {
        const [a, b] = [u0 + 0.15 + ((w - 0.3) * j) / st, u0 + 0.15 + ((w - 0.3) * (j + 1)) / st];
        const c = j % 2 ? 0xc8c4b8 : hexA;
        g.quadW(at(f, a, yb, 1), at(f, b, yb, 1), at(f, b, ya, 0.02), at(f, a, ya, 0.02), c);
        g.quadW(at(f, b, yb, 1), at(f, a, yb, 1), at(f, a, ya, 0.02), at(f, b, ya, 0.02), c, 0.65);
      }
    }
    if (!shut) {
      // Light falling out over the pavement.
      const reach = kind === 6 ? 1.3 : 2.4;
      const a = kind === 6 ? 0.16 : 0.34;
      const y = (u: number, o: number): V3 => {
        const q = at(f, u, 0, o);
        return [q[0], k.ground(q[0], q[2]) + 0.05, q[2]];
      };
      glowCard([y(mid - w * 0.62, reach), y(mid + w * 0.62, reach), y(mid + w * 0.62, -reach * 0.55), y(mid - w * 0.62, -reach * 0.55)], kind === 6 ? 0xff9050 : 0xffd8a0, a);
    }
  }
}

/** Seen from further off: the same shops painted on the wall. */
function flatShops(k: Sink, p: CityPart, f: Frame, half: number, r: () => number): void {
  const n = Math.max(1, Math.round((half * 2) / 4.6));
  const w = (half * 2) / n;
  for (let i = 0; i < n; i++) {
    const u = -half + (i + 0.5) * w;
    const q = at(f, u, 0, 0.4);
    const fl = k.ground(q[0], q[2]) + 0.05;
    const roll = r();
    const q2 = r();
    if (fl > p.y + 1 || roll < 0.2) continue;
    const kind = Math.floor(((roll - 0.2) / 0.8) * 10);
    picture(k, f, u - w / 2 + 0.2, u + w / 2 - 0.2, fl, fl + 2.7, 0.03, shopRect(kind), kind === 8 ? 0x7c8088 : 0xffffff);
    if (kind !== 9) picture(k, f, u - 1.9, u + 1.9, fl + 2.78, fl + 3.73, 0.06, flatRect(pick(SHOP_SIGNS[k.city][kind], q2)));
  }
}

/** A lit shop's colour on the front over it, and out across the pavement onto the road. */
function neonShop(k: Sink, f: Frame, u: number, w: number, y: number, hex: number): void {
  const c = vivid(hex);
  halo(f, u, y + 0.5, w * 0.75, 2.6, 0.06, c, 0.3);
  spill(k, f, u, w * 0.95, 7.5, c, 0.3);
}
/** Coloured light on the ground before a wall, reaching `out` m. */
function spill(k: Sink, f: Frame, u: number, half: number, out: number, hex: number, a: number): void {
  const p = (du: number, o: number): V3 => {
    const q = at(f, u + du, 0, o);
    return [q[0], k.ground(q[0], q[2]) + 0.05, q[2]];
  };
  glowCard([p(-half, out), p(half, out), p(half, -out * 0.35), p(-half, -out * 0.35)], hex, a);
}
const tone = new THREE.Color();
const hsl = { h: 0, s: 0, l: 0 };
/** A sign's light with its colour brought out: a white board stays nearly white, a yellow one glows amber. */
function vivid(hex: number): number {
  tone.setHex(hex).getHSL(hsl);
  return tone.setHSL(hsl.h, hsl.s < 0.2 ? hsl.s : Math.max(0.85, hsl.s), hsl.s < 0.2 ? 0.75 : 0.5).getHex();
}

/** A bare flank after dark: a stair's lamps up one edge, more windows, a lit sign painted down the wall. `u0`: middle of its window column. */
function flankLights(k: Sink, p: CityPart, f: Frame, half: number, from: number, top: number, S: number, u0: number, hue: number): void {
  const r = stream(p.seed, 0x91);
  const storeys = Math.floor((top - from) / S + 0.1);
  if (storeys < 1) return;
  const side = u0 > 0 ? -1 : 1;
  // The wider side of the window column is free from here to the edge.
  const [a, b] = side < 0 ? [-half + 0.4, u0 - 1.5] : [u0 + 1.5, half - 0.4];
  const room = b - a;
  const what = r();
  const n = Math.floor(room / 2.7);
  if (n > 0 && what < 0.6) {
    const w = Math.min(n, 2) * 2.6;
    const m = (a + b) / 2;
    wall(k, f, m - w / 2, m + w / 2, from, from + storeys * S, 0.025, TILE.SLIDE, 0xc8c4bc, [hue + 31, 3, Math.min(n, 2), storeys], 0.9);
  } else if (room > 2 && top - from > 9) {
    const h = Math.min(top - from - 1.6, 9);
    const w = h / 4;
    const m = (a + b) / 2;
    const s = Math.floor(r() * ART.blades);
    const y = top - 0.8 - h;
    picture(k, f, m - w / 2, m + w / 2, y, y + h, 0.035, bladeRect(s));
    halo(f, m, y + h / 2, w * 1.5, h * 0.7, 0.06, vivid(signLight('tokyo', 'blade', s)), 0.3);
  }
  if (r() < 0.65) {
    // The escape stair's landing lamps, one to a storey.
    const u = -side * (half - 0.7);
    const c = r() < 0.5 ? 0xffd9a0 : 0xbfe8dc;
    if (Math.abs(u - u0) > 1.8)
      for (let i = 0; i < storeys; i++) {
        bright(k, f, u - 0.22, u + 0.22, from + i * S + 1.7, from + i * S + 2.3, 0.05, c);
        halo(f, u, from + i * S + 1.6, 1.3, 1.6, 0.06, c, 0.3);
      }
  }
}

function signGlow(k: Sink, f: Frame, u: number, y: number, hex: number, a: number): void {
  if (k.wet < 0.2) return;
  // (Tokyo's boards are mirrored out on the road too.)
  if (k.neon) {
    const m = at(f, u, y, 3.4);
    streak(m[0], k.ground(m[0], m[2]) + 0.05, m[2], 0.9, 12, vivid(hex), 0.5 * k.wet, slopeAt(k.ground, m[0], m[2]));
  }
  const q = at(f, u, y, 0.7);
  streak(q[0], k.ground(q[0], q[2]) + 0.05, q[2], 0.8, 7, hex, a * k.wet, slopeAt(k.ground, q[0], q[2]));
}

// ------------------------------------------------------------------ what hangs on the fronts

function aircon(k: Sink, f: Frame, u: number, y: number): void {
  solid(k, f, u, 0.74, y, y + 0.5, 0.06, 0.42, 0xc8c6be, SURF.PLASTER);
  k.gb.surf = SURF.METAL;
  k.gb.quad([u - 0.3, y + 0.06, 0.425], [u + 0.14, y + 0.06, 0.425], [u + 0.14, y + 0.44, 0.425], [u - 0.3, y + 0.44, 0.425], 0x5c5e60);
}

function laundry(k: Sink, f: Frame, u: number, y: number, r: () => number, w = 1.9): void {
  const g = k.gb;
  g.at(f.x, 0, f.z, Math.atan2(f.nx, f.nz));
  g.surf = SURF.GRAIN;
  g.box(u, y, 0.62, w, 0.04, 0.04, 0xb0a888);
  for (const s of [-1, 1]) g.box(u + s * w * 0.4, y - 0.03, 0.32, 0.03, 0.03, 0.62, 0x8a8a86);
  for (let x = u - w / 2 + 0.1; x < u + w / 2 - 0.3; ) {
    const a = 0.28 + r() * 0.26;
    const h = 0.4 + r() * 0.5;
    const c = pick(CLOTH, r());
    g.quad([x, y - h, 0.62], [x + a, y - h, 0.62], [x + a, y, 0.62], [x, y, 0.62], c);
    g.quad([x + a, y - h, 0.615], [x, y - h, 0.615], [x, y, 0.615], [x + a, y, 0.615], c, 0.85);
    x += a + 0.05 + r() * 0.12;
  }
}

function balconyLife(k: Sink, f: Frame, half: number, from: number, S: number, storeys: number, cols: number, w: number, r: () => number): void {
  for (let s = 0; s < storeys; s++)
    for (let c = 0; c < cols; c++) {
      const u = -half + (c + 0.5) * w;
      const q = r();
      if (q < 0.16) {
        // Bedding aired over the parapet.
        band(k, f, u - 0.5, u + 0.4, from + s * S + 0.35, from + s * S + 1.08, -0.1, 0.07, pick(CLOTH, r()), SURF.GRAIN);
      } else if (q < 0.4) solid(k, f, u + 0.7, 0.74, from + s * S, from + s * S + 0.55, -1.1, -0.75, 0xc8c6be);
    }
}

function fronts(k: Sink, p: CityPart, f: Frame, half: number, from: number, S: number, storeys: number, cols: number, w: number, hex: number, style: number, r: () => number): void {
  const g = k.gb;
  // On a steep street the pavement climbs past the lower floors: nothing sticks out down there.
  let high = -Infinity;
  for (let u = -1; u <= 1.01; u += 0.25) for (const o of [0.2, 1]) {
    const q = at(f, u * half, 0, o);
    high = Math.max(high, k.ground(q[0], q[2]));
  }
  const s0 = Math.max(0, Math.ceil((high + WALK_CLEAR + 0.2 - from) / S));
  // Details up to about 24 m (on LOW 11 m); plain floors over that.
  const seen = Math.min(storeys, Math.floor((k.level ? 11 : 24) / S));
  if (p.kind === 'tonglau' || p.kind === 'slab') {
    const deep = verandah(p);
    if (deep) {
      const [a, b] = [-half + 0.95, half - 0.95];
      const par = pick([hex, 0xe8e4da, 0x7aa090, 0xb8c8c4], r());
      for (let s = s0; s < storeys; s++) {
        band(k, f, a, b, from + s * S - 0.12, from + s * S + (s ? 1 : 0.95), 0, deep, par);
        // Some are glassed in.
        if (r() < 0.45) {
          const y = from + s * S + 0.98;
          wall(k, f, a + 0.05, b - 0.05, y, y + S - 1.12, deep - 0.06, TILE.SLIDE, 0xd8d8d0, [p.seed % 90 + s * 7, s, Math.max(1, Math.round((b - a) / 1.6)), 1]);
          band(k, f, a, b, y + S - 1.2, y + S - 1.05, 0, deep, 0xc8c8c0);
        } else if (r() < 0.5) laundry(k, f, (a + b) / 2, from + s * S + S - 0.35, r, Math.min(2.4, b - a - 0.4));
      }
      band(k, f, a, b, from + storeys * S - 0.3, from + storeys * S - 0.12, 0, deep, par);
      return;
    }
    for (let s = s0; s < seen; s++)
      for (let c = 0; c < cols; c++) {
        const u = -half + (c + 0.5) * w;
        const y = from + s * S;
        const q = r();
        if (q < 0.3) aircon(k, f, u + (q < 0.15 ? 0.75 : -0.75), y + 0.15);
        else if (q < 0.42) laundry(k, f, u, y + 0.62, r);
        else if (q < 0.56) {
          // A steel cage standing out over the sill.
          g.surf = SURF.METAL;
          const [a, b] = [u - 1.05, u + 1.05];
          wall(k, f, a, b, y + 0.55, y + 2.45, 0.5, TILE.CAGE, 0xd0d4d0, [p.seed % 60 + c, s, 1, 1]);
          g.quadW(at(f, a, y + 2.45, 0.5), at(f, b, y + 2.45, 0.5), at(f, b, y + 2.52, 0), at(f, a, y + 2.52, 0), 0x8a9490);
          g.quadW(at(f, a, y + 0.55, 0), at(f, b, y + 0.55, 0), at(f, b, y + 0.55, 0.5), at(f, a, y + 0.55, 0.5), 0x6a706c, 0.7);
          g.quadW(at(f, a, y + 0.55, 0), at(f, a, y + 0.55, 0.5), at(f, a, y + 2.45, 0.5), at(f, a, y + 2.45, 0), 0x7a827e);
          g.quadW(at(f, b, y + 0.55, 0.5), at(f, b, y + 0.55, 0), at(f, b, y + 2.45, 0), at(f, b, y + 2.45, 0.5), 0x7a827e);
        } else if (q < 0.66) band(k, f, u - 1.1, u + 1.1, y + 2.4, y + 2.48, 0, 0.55, pick([0x5a8a7a, 0x8a9a9a, 0xb0a48a], r()), SURF.METAL);
      }
    // Waste pipes down the wall.
    for (let c = 1; c < cols; c += k.level ? 4 : 2) solid(k, f, -half + c * w, 0.13, (s0 ? from + s0 * S : from - 0.6), from + storeys * S - 0.4, 0, 0.14, 0x8c8f88, SURF.METAL);
  } else if (p.kind === 'pencil') {
    if (style < 0.55 && half > 2) solid(k, f, -half + 0.14, 0.28, from, from + storeys * S, 0, 0.12, pick(ACCENT, r()));
    // Bars and clubs up the stairs: a name board between floors.
    for (let s = s0; s < (k.level ? Math.min(storeys, seen + 1) : storeys); s++) {
      const q = r();
      const u = (r() - 0.5) * half * 0.5;
      if (q < 0.34 && s < 7) {
        const sw = Math.min(half * 1.25, 3.4);
        const y = from + s * S - 0.32;
        const kk = Math.floor(r() * ART.flats);
        solid(k, f, u, sw + 0.06, y, y + sw / 4 + 0.04, 0, 0.1, 0x2e3034, SURF.STEEL);
        picture(k, f, u - sw / 2, u + sw / 2, y + 0.02, y + 0.02 + sw / 4, 0.11, flatRect(kk));
      } else if (q < 0.5) aircon(k, f, u, from + s * S + 0.05);
      else if (q < 0.62) band(k, f, -half + 0.35, half - 0.75, from + s * S - 0.1, from + s * S + 0.95, 0, 0.6, hex);
    }
  } else if (p.kind === 'office') {
    for (let c = 0; c <= cols; c += 2) solid(k, f, Math.max(-half + 0.2, Math.min(half - 0.2, -half + c * w)), 0.4, from - 0.2, from + storeys * S, 0, 0.18, hex, SURF.CONCRETE);
    if (!s0) band(k, f, -half, half, from - 0.35, from, 0, 0.35, 0xc8c8c4, SURF.CONCRETE);
  } else {
    if (!s0) band(k, f, -half * 0.6, half * 0.6, from - 0.5, from - 0.28, 0, 1.1, 0x9aa0a4, SURF.STEEL);
    band(k, f, -half, half, from - 0.12, from + 0.1, 0, 0.2, 0xa8aeb2, SURF.STEEL);
  }
}

// ------------------------------------------------------------------ roofs

function roof(k: Sink, p: CityPart, q: { x: number; z: number; hx: number; hz: number }, y: number, hex: number, plain: Tile, r: () => number): void {
  // (All in the house's own frame: x along its front, z out to the street.)
  const P = (x: number, z: number): [number, number] => [q.x + p.fz * x + p.fx * z, q.z - p.fx * x + p.fz * z];
  const rot = Math.atan2(p.fx, p.fz);
  const box = (x: number, z: number, hx: number, hz: number, h: number, tile: Tile, c: number, y0 = y) => {
    for (const [nx, nz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const [ox, oz] = P(x + nx * hx, z + nz * hz);
      const f = { x: ox, z: oz, nx: p.fz * nx + p.fx * nz, nz: -p.fx * nx + p.fz * nz };
      const half = nx ? hz : hx;
      wall(k, f, -half, half, y0, y0 + h, 0, tile, c, null, 0.85);
    }
    k.walls.fan([P(x - hx, z + hz), P(x + hx, z + hz), P(x + hx, z - hz), P(x - hx, z - hz)].map(([a, b]): V3 => [a, y0 + h, b]), 4, 0x9a9894, TILE.ROOF);
  };
  const a = r();
  const [ux, uz] = [(r() - 0.5) * q.hx * 0.8, (r() - 0.5) * q.hz * 0.8];
  // Lift house or stair head.
  if (p.lod < 2 || a < 0.7) box(ux, uz, Math.min(2.4, q.hx * 0.45), Math.min(2, q.hz * 0.4), p.kind === 'tower' ? 4.5 : 2.9, plain, hex);
  if (p.kind === 'tower' && a > 0.75) {
    const [mx, mz] = P(-ux * 0.5, -uz * 0.5);
    k.gb.at(mx, 0, mz, rot);
    k.gb.surf = SURF.STEEL;
    k.gb.box(0, y + 7, 0, 0.35, 14, 0.35, 0xb8bcc0);
  }
  if (p.lod === 2) return;
  const g = k.gb;
  g.at(q.x, y, q.z, rot);
  const n = p.lod ? 1 : 3;
  for (let i = 0; i < n; i++) {
    const x = (r() - 0.5) * q.hx * 1.5;
    const z = (r() - 0.5) * q.hz * 1.5;
    const t = r();
    if (Math.abs(x - ux) < 3 && Math.abs(z - uz) < 2.6) continue;
    if (t < 0.4) {
      // A water tank on its legs.
      g.surf = SURF.STEEL;
      for (const s of [-0.5, 0.5]) g.box(x + s, 0.4, z, 0.1, 0.8, 1, STEEL);
      g.surf = SURF.PLASTER;
      const c = k.city === 'tokyo' ? 0xe0dcc8 : 0xa8b4b0;
      drum(g, x, z, 0.85, 0.8, 2.5, c, 8, 0.25);
    } else if (t < 0.75) {
      g.surf = SURF.METAL;
      g.box(x, 0.5, z, 1.5, 1, 0.9, 0xb4b6b4);
    } else {
      // Aerials.
      g.surf = SURF.STEEL;
      g.box(x, 1.7, z, 0.06, 3.4, 0.06, STEEL);
      for (const h of [2.4, 2.8, 3.2]) g.box(x, h, z, 1.3 - (h - 2.4) * 0.8, 0.04, 0.04, STEEL);
    }
  }
  if (k.city === 'hongkong' && p.kind === 'tonglau' && r() < 0.5) {
    // A hut of sheet metal somebody lives in.
    box(-ux * 0.8, -uz * 0.8, Math.min(2.2, q.hx * 0.5), Math.min(2.6, q.hz * 0.4), 2.3, TILE.SHEET, pick([0x7a9a9a, 0xa87a5a, 0x8a9a7a], r()));
  }
  // A billboard toward the road.
  const face = p.faces.filter((f) => f.seen && f.near < 46 && f.half > 3.4).sort((s, t) => s.near - t.near)[0];
  if (face && p.kind !== 'tower' && r() < (k.neon ? 0.8 : k.city === 'tokyo' ? 0.5 : 0.28) && p.h < 46) {
    const f: Frame = face;
    const w = Math.min(face.half * 1.7, 10);
    const h = w / 2;
    const y0 = p.y + p.h + 0.5;
    solid(k, f, 0, w + 0.3, y0 - 0.15, y0 + h + 0.15, -0.7, -0.45, 0x4a4e52, SURF.STEEL);
    for (const u of [-w * 0.35, 0, w * 0.35]) solid(k, f, u, 0.14, y - 0.1, y0, -0.66, -0.5, STEEL, SURF.STEEL);
    const b = Math.floor(r() * 4);
    picture(k, f, -w / 2, w / 2, y0, y0 + h, -0.43, boardRect(b));
    // Its back is a frame of struts.
    for (const u of [-w * 0.35, w * 0.35]) solid(k, f, u, 0.1, y, y0 + h * 0.6, -1.6, -1.5, STEEL, SURF.STEEL);
    halo(f, 0, y0 + h / 2, w * 0.75, h * 0.8, -0.3, 0xffe8c0, k.neon ? 0.2 : 0.1);
    if (k.neon) tubes(k, f, 0, w / 2 + 0.12, y0 - 0.12, y0 + h + 0.12, -0.42, pick(TUBES, (p.seed % 97) / 97));
  }
}

const TUBES = [0xff4a8a, 0x4ad8ff, 0xffa030, 0x6aff9a];
/** A neon tube round a board. */
function tubes(k: Sink, f: Frame, u: number, half: number, y0: number, y1: number, o: number, hex: number): void {
  const t = 0.16;
  bright(k, f, u - half, u + half, y1 - t, y1, o, hex);
  bright(k, f, u - half, u + half, y0, y0 + t, o, hex);
  bright(k, f, u - half, u - half + t, y0, y1, o, hex);
  bright(k, f, u + half - t, u + half, y0, y1, o, hex);
}

/** A lit screen in its frame on a facade. */
export function drawScreen(k: Sink, s: CityScreen): void {
  const f: Frame = { x: s.x, z: s.z, nx: s.nx, nz: s.nz };
  const o1 = SCREEN_OUT;
  solid(k, f, 0, s.half * 2 + 0.3, s.y0 - 0.15, s.y1 + 0.15, 0, o1, 0x24262c, SURF.STEEL);
  picture(k, f, -s.half, s.half, s.y0, s.y1, o1 + 0.02, boardRect(s.k));
  const c = [0x4ab0f0, 0xff7a50, 0xffc840, 0x5a78e0][s.k % 4];
  tubes(k, f, 0, s.half + 0.14, s.y0 - 0.14, s.y1 + 0.14, o1 + 0.03, TUBES[(s.k + 1) % 4]);
  halo(f, 0, (s.y0 + s.y1) / 2, s.half * 1.6, s.half * 1.1, o1 + 0.05, c, 0.22);
  spill(k, f, 0, s.half * 1.3, 11, c, 0.3);
}

/** Soft light round something bright on a wall. */
function halo(f: Frame, u: number, y: number, a: number, b: number, o: number, hex: number, k: number): void {
  pool([at(f, u - a, y - b, o), at(f, u + a, y - b, o), at(f, u + a, y + b, o), at(f, u - a, y + b, o)], hex, k);
}

// ------------------------------------------------------------------ other lots

/** Under the deck and its ramps: sheds, lock-ups, a bicycle store. Nothing over the lot's height. */
function low(k: Sink, p: CityPart, r: () => number): void {
  const hex = pick([0x9aa4a0, 0xb0a48e, 0x8a94a4, 0xa88a72], r());
  const top = p.y + p.h;
  for (const face of p.faces) {
    if (!face.seen) continue;
    const f: Frame = face;
    wall(k, f, -face.half, face.half, p.lo - 0.4, top, 0, TILE.SHEET, hex, null, 0.7, 0.95);
    const n = Math.floor((face.half * 2) / 4.6);
    for (let i = 0; i < n && p.h > 3.3; i++) {
      const u = -face.half + ((i + 0.5) * face.half * 2) / n;
      const q = at(f, u, 0, 0.3);
      const y = k.ground(q[0], q[2]) + 0.05;
      const t = r();
      if (y + 2.7 > top - 0.1 || t < 0.25) continue;
      picture(k, f, u - 1.9, u + 1.9, y, y + 2.6, 0.03, t < 0.75 ? shopRect(SHUT[0]) : t < 0.88 ? boardRect(BOARD.POSTERS) : shopRect(7), t < 0.75 ? 0xa0a4a8 : 0xffffff);
    }
  }
  lid(k.walls, p.pts, top, 2, 0x8a8e90, TILE.SHEET);
}

/** A stone wall holding up the hill, a railing on it and trees behind. The woods have a low one, without a rail. */
function terrace(k: Sink, p: CityPart, r: () => number): void {
  const top = p.y + p.h;
  const g = k.gb;
  const woods = p.kind === 'woods';
  for (const face of p.faces) {
    if (!face.seen || p.h < 0.4) continue;
    const f: Frame = face;
    const h = face.half;
    g.surf = SURF.STONE;
    // (In courses along the slope: the woods' wall climbs with the street.)
    const n = woods ? Math.max(1, Math.round(h / 2)) : 1;
    for (let i = 0; i < n; i++) {
      const [u0, u1] = [-h + (2 * h * i) / n, -h + (2 * h * (i + 1)) / n];
      g.quadW(at(f, u0, p.lo - 0.4, 0), at(f, u1, p.lo - 0.4, 0), at(f, u1, top, 0), at(f, u0, top, 0), woods ? 0x8a8478 : 0x9c958a, woods ? 0.92 + 0.12 * r() : 1);
    }
    band(k, f, -h, h, top - 0.1, top + 0.16, -0.4, woods ? 0.02 : 0.05, woods ? 0x9a9488 : 0xb4b0a6, SURF.CONCRETE);
    if (woods) continue;
    if (h > 0.6) {
      for (let u = -h + 0.2; u <= h - 0.15; u += 1.9) solid(k, f, u, 0.06, top + 0.1, top + 1.1, -0.2, -0.14, 0x4a6a5a, SURF.STEEL);
      for (const y of [0.6, 1.06]) solid(k, f, 0, h * 2 - 0.2, top + y, top + y + 0.05, -0.2, -0.14, 0x4a6a5a, SURF.STEEL);
    }
    // Weep holes with their stains, and buttresses.
    if (face.role === 'road') for (let u = -h + 2; u < h - 1; u += 4.2 + r()) solid(k, f, u, 0.5, p.lo - 0.4, top - 0.5, 0, 0.07, 0x8e887e, SURF.STONE);
    if (face.role === 'road' && p.h > 2.4 && h > 2.4) roots(k, f, (r() - 0.5) * (h - 2) * 1.4, p.y + 0.1, top, r);
  }
  lid(k.walls, p.pts, p.h < 0.4 ? top + 0.02 : top, 2, woods ? 0x5a6e3e : 0x6a7a4c, TILE.ROOF);
}

/** A wall tree's roots: over the coping and down the stones, forking, thinner and thinner. */
function roots(k: Sink, f: Frame, u: number, lo: number, top: number, r: () => number): void {
  const g = k.gb;
  g.surf = SURF.TIMBER;
  const strand = (u0: number, y0: number, w0: number, way: number, forks: number): void => {
    let [a, y, w] = [u0, y0, w0];
    const n = 3 + Math.floor(r() * 2);
    for (let i = 0; i < n && y > lo + 0.1; i++) {
      const [b, z, v] = [a + way * (0.25 + r() * 0.5) + (r() - 0.5) * 0.3, Math.max(lo, y - (0.5 + r() * 0.8)), w * 0.74];
      const hex = [0x6a5a48, 0x5c4e3e, 0x76664f][i % 3];
      g.quadW(at(f, b - v, z, 0.03), at(f, b + v, z, 0.03), at(f, a + w, y, 0.06), at(f, a - w, y, 0.06), hex);
      if (forks && i === 0) strand(b, z, v * 0.7, way > 0 ? -0.6 : 0.6, forks - 1);
      [a, y, w] = [b, z, v];
    }
  };
  for (let i = 0; i < 5; i++) strand(u + (i - 2) * 0.22, top + 0.17, 0.14, (i - 2) * 0.55, i % 2);
  // Where they come from: the foot of the tree.
  solid(k, f, u, 1.1, top + 0.1, top + 0.4, -0.7, 0.02, 0x5c4e3e, SURF.TIMBER);
}

/** The garden wall of a villa along its street, a hedge over it. */
function villaWall(k: Sink, p: CityPart, hex: number): void {
  if (!p.yard) return;
  lid(k.walls, p.yard, p.y + 0.05, 2, 0x6a7a4c, TILE.ROOF);
  for (const e of edges(p.yard)) {
    const f: Frame = e;
    const h = e.half;
    const g = k.gb;
    g.surf = SURF.STONE;
    g.quadW(at(f, -h, p.lo - 0.4, 0), at(f, h, p.lo - 0.4, 0), at(f, h, p.y + 0.9, 0), at(f, -h, p.y + 0.9, 0), 0x9c958a);
    band(k, f, -h, h, p.y + 0.9, p.y + 1.5, -0.3, 0, hex, SURF.PLASTER);
    band(k, f, -h + 0.1, h - 0.1, p.y + 1.5, p.y + 2.05, -0.75, -0.08, 0x4a6a34, SURF.GRAIN);
  }
}

// ------------------------------------------------------------------ signs

/** A sign standing out from its wall on steel arms: two lit faces, its glow, its light on wet ground. */
export function drawSign(k: Sink, s: CitySign, roadY: number | null): void {
  const f: Frame = { x: s.wx, z: s.wz, nx: s.nx, nz: s.nz };
  const g = k.gb;
  const hex = signLight(k.city, s.art, s.k);
  const T = s.over ? 0.13 : 0.09;
  const [o0, o1] = s.out;
  const rect = s.art === 'blade' ? bladeRect(s.k) : flatRect(s.k);
  const level = k.level ?? 0;
  if (!level) solid(k, f, 0, T * 2, s.y0, s.y1, o0, o1, 0x2c2e34, SURF.STEEL);
  for (const m of [1, -1]) {
    // Seen from either end of the street; reading left to right both ways.
    const u = m * (level ? 0.012 : T + 0.012);
    const [a, b] = m > 0 ? [o1, o0] : [o0, o1];
    k.art.quad([at(f, u, s.y0, a), at(f, u, s.y0, b), at(f, u, s.y1, b), at(f, u, s.y1, a)], [f.nz * m, 0, -f.nx * m], rect, 0xffffff);
  }
  if (s.over) {
    // Arms from the wall, and a stay up to it.
    for (const y of [s.y1 + 0.06, s.y0 - 0.1]) solid(k, f, 0, 0.09, y, y + 0.09, 0, o1, STEEL, SURF.STEEL);
    g.surf = SURF.STEEL;
    for (const m of [1, -1]) {
      const q: [V3, V3, V3, V3] = [at(f, 0, s.y1 + 0.12, o1 - 0.1), at(f, 0, s.y1 + 1.5, 0), at(f, 0, s.y1 + 1.57, 0), at(f, 0, s.y1 + 0.19, o1 - 0.1)];
      if (m < 0) q.reverse();
      g.quadW(...q, STEEL);
    }
  } else if (!level) for (const y of [s.y0 + 0.3, s.y1 - 0.4]) solid(k, f, 0, 0.07, y, y + 0.07, 0, o0 + 0.02, STEEL, SURF.STEEL);
  const mid = (o0 + o1) / 2;
  const [a, b] = [(o1 - o0) * 0.5 + 0.8, (s.y1 - s.y0) * 0.5 + 0.8];
  const y = (s.y0 + s.y1) / 2;
  if (s.over) pool([at(f, 0, y - b, mid - a), at(f, 0, y - b, mid + a), at(f, 0, y + b, mid + a), at(f, 0, y + b, mid - a)], hex, 0.16);
  if (k.wet > 0.15 && (s.over || s.y0 - k.ground(s.wx, s.wz) < 5)) {
    const q = at(f, 0, 0, Math.max(0.8, mid));
    streak(q[0], (roadY ?? k.ground(q[0], q[2])) + 0.05, q[2], s.over ? 0.75 : 0.5, s.over ? 12 : 8, hex, (s.over ? 0.6 : 0.4) * k.wet, slopeAt(k.ground, q[0], q[2]));
  }
  if (k.neon) {
    // Its colour round it, on the wall behind it, and on the ground under the lowest of a stack.
    const c = vivid(hex);
    pool([at(f, 0, y - b, mid - a), at(f, 0, y - b, mid + a), at(f, 0, y + b, mid + a), at(f, 0, y + b, mid - a)], c, 0.26);
    if (level < 2) halo(f, 0, y, 1.9, b + 0.5, 0.06, c, 0.34);
    const up = s.y0 - k.ground(s.wx, s.wz);
    if (up < 6) spill(k, f, 0, 3.6, 9, c, 0.34);
    if (k.wet > 0.15 && up < 12) {
      const q = at(f, 0, 0, up < 6 ? 3.8 : 5);
      streak(q[0], k.ground(q[0], q[2]) + 0.05, q[2], up < 6 ? 0.8 : 1.1, 15, c, 0.75 * k.wet, slopeAt(k.ground, q[0], q[2]));
    }
  }
  // A blush of its colour on the wall behind.
  if (s.over && s.nx === f.nx) halo(f, 0, y, 1.6, b + 0.4, 0.05, hex, 0.12);
}
