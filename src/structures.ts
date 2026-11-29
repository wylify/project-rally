// Low-poly man-made things along the road: houses, barns, silos, a church,
// fences, dry-stone walls, guard rails, bridges and puddles. All are flat-
// shaded vertex-coloured triangles merged into a few big meshes; colours come
// from the biome's house style and the season (snow on roofs in winter, lit
// windows at night).

import * as THREE from 'three';
import type { Biome, HouseStyle } from './biomes';
import { bridgeHeight, bridgePoint } from './stage';
import type { Bridge, Building, Puddle, Rail, Stage } from './stage';
import { mulberry32 } from './noise';
import type { Drape, DV } from './ground';

type V3 = [number, number, number];

/** Collects flat-shaded, vertex-coloured triangles. */
export class GB {
  pos: number[] = [];
  col: number[] = [];
  private c = new THREE.Color();
  // Current local→world transform (yaw + offset).
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private ca = 1;
  private sa = 0;

  at(x: number, y: number, z: number, rot: number): this {
    this.ox = x;
    this.oy = y;
    this.oz = z;
    this.ca = Math.cos(rot);
    this.sa = Math.sin(rot);
    return this;
  }

  private w(p: V3): V3 {
    return [this.ox + p[0] * this.ca + p[2] * this.sa, this.oy + p[1], this.oz - p[0] * this.sa + p[2] * this.ca];
  }

  /** Triangle in world space. */
  triW(a: V3, b: V3, c: V3, hex: number, k = 1): void {
    this.c.setHex(hex).multiplyScalar(k);
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
  }

  tri(a: V3, b: V3, c: V3, hex: number, k = 1): void {
    this.triW(this.w(a), this.w(b), this.w(c), hex, k);
  }

  quad(a: V3, b: V3, c: V3, d: V3, hex: number, k = 1): void {
    this.tri(a, b, c, hex, k);
    this.tri(a, c, d, hex, k);
  }

  quadW(a: V3, b: V3, c: V3, d: V3, hex: number, k = 1): void {
    this.triW(a, b, c, hex, k);
    this.triW(a, c, d, hex, k);
  }

  /** Axis-aligned (in local space) box from its centre and size. */
  box(cx: number, cy: number, cz: number, w: number, h: number, d: number, hex: number, top = hex): void {
    const x0 = cx - w / 2,
      x1 = cx + w / 2,
      y0 = cy - h / 2,
      y1 = cy + h / 2,
      z0 = cz - d / 2,
      z1 = cz + d / 2;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], hex); // front
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], hex, 0.92); // back
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], hex, 0.96); // left
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], hex, 0.96); // right
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top); // top
  }

  /** Gable roof over a w×d footprint at height h; the ridge runs along the longer side. */
  roof(w: number, d: number, h: number, pitch: number, over: number, hex: number, gable: number): void {
    const alongZ = d > w;
    const L = (alongZ ? d : w) / 2 + over;
    const S = (alongZ ? w : d) / 2;
    const So = S + over;
    const rh = S * pitch;
    // Build with the ridge along local x, then swap axes if needed.
    const P = (a: number, y: number, b: number): V3 => (alongZ ? [b, y, a] : [a, y, b]);
    const fl = P(-L, h - over * pitch, So);
    const fr = P(L, h - over * pitch, So);
    const bl = P(-L, h - over * pitch, -So);
    const br = P(L, h - over * pitch, -So);
    const rl = P(-L, h + rh, 0);
    const rr = P(L, h + rh, 0);
    this.quad(fl, fr, rr, rl, hex);
    this.quad(br, bl, rl, rr, hex, 0.86);
    const g = (alongZ ? d : w) / 2;
    for (const sgn of [-1, 1]) this.tri(P(sgn * g, h, S), P(sgn * g, h, -S), P(sgn * g, h + rh, 0), gable, 0.95);
  }

  /** Upright cylinder with an optional cone top. */
  cylinder(cx: number, cz: number, r: number, y0: number, y1: number, hex: number, cone = 0, coneHex = hex, seg = 10): void {
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2;
      const a1 = ((k + 1) / seg) * Math.PI * 2;
      const p0: V3 = [cx + Math.cos(a0) * r, y0, cz + Math.sin(a0) * r];
      const p1: V3 = [cx + Math.cos(a1) * r, y0, cz + Math.sin(a1) * r];
      const shade = 0.85 + 0.15 * Math.cos(a0 - 0.8);
      this.quad(p0, p1, [p1[0], y1, p1[2]], [p0[0], y1, p0[2]], hex, shade);
      if (cone > 0) this.tri([p0[0], y1, p0[2]], [p1[0], y1, p1[2]], [cx, y1 + cone, cz], coneHex, shade);
    }
  }

  geometry(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((this.pos.length / 3) * 2), 2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

// ------------------------------------------------------------------ palettes

interface Palette {
  walls: number[];
  roof: number;
  trim: number;
  wood: number;
  pitch: number;
  over: number;
  flat?: boolean;
  barn: number;
  fence: number;
  stone: number;
}

const PALETTES: Record<HouseStyle, Palette> = {
  nordic: { walls: [0x8a2a22, 0x8a2a22, 0xd8c070, 0xe8e4d8], roof: 0x3a3a3c, trim: 0xf0ece4, wood: 0x6a4a34, pitch: 0.7, over: 0.4, barn: 0x8a2a22, fence: 0x8a8274, stone: 0x8a867e },
  chalet: { walls: [0xe0d8c8, 0xd8ccb8], roof: 0x4a4a4e, trim: 0x6a4a30, wood: 0x6a4a30, pitch: 0.55, over: 0.9, barn: 0x5a4030, fence: 0x6a4a30, stone: 0x8a8680 },
  adobe: { walls: [0xc89a6a, 0xd8b080, 0xb88a5e], roof: 0xa8805a, trim: 0x6a4a30, wood: 0x7a5a3a, pitch: 0, over: 0, flat: true, barn: 0xb08a60, fence: 0x8a6a4a, stone: 0xb0906a },
  farm: { walls: [0xe8e0d0, 0xe0d4b8, 0xa8503a], roof: 0x9a3a2a, trim: 0xf2eee6, wood: 0x6a4a34, pitch: 0.75, over: 0.35, barn: 0x8a3226, fence: 0xe6e2d8, stone: 0x9a9284 },
  med: { walls: [0xf2eee6, 0xe8d8b0, 0xf0e0c8], roof: 0xc0602a, trim: 0x5a7a9a, wood: 0x7a5a3a, pitch: 0.32, over: 0.3, barn: 0xd8c8a8, fence: 0x8a6a4a, stone: 0xc8bca4 },
  stone: { walls: [0x8a8680, 0x7a7670, 0x9a948a], roof: 0x3e4248, trim: 0xe8e4dc, wood: 0x4a3a2a, pitch: 0.75, over: 0.25, barn: 0x7a7670, fence: 0x5a4a3a, stone: 0x86827a },
};

export function paletteFor(b: Biome): Palette {
  return PALETTES[b.houseStyle];
}

const SNOW = 0xeef2f6;

// ------------------------------------------------------------------ buildings

/** Adds one building to `gb` (walls, roof) and its windows to `win`. */
export function addBuilding(gb: GB, win: GB, bd: Building, b: Biome, y: number, night: boolean): void {
  const pal = paletteFor(b);
  const r = mulberry32(bd.seed);
  const winter = b.groundKind === 'snow';
  const roofCol = winter ? SNOW : pal.roof;
  const glass = night ? (r() < 0.7 ? 0xffd27a : 0x3a3a40) : 0x28323e;
  const { w, d, h } = bd;
  gb.at(bd.x, y, bd.z, bd.rot);
  win.at(bd.x, y, bd.z, bd.rot);
  const windows = (count: number, rows: number[], z: number) => {
    for (const wy of rows)
      for (let k = 0; k < count; k++) {
        const wx = (k - (count - 1) / 2) * (w / count);
        win.box(wx, wy, z, 0.85, 1.0, 0.08, glass);
      }
  };
  switch (bd.kind) {
    case 'silo': {
      const metal = b.houseStyle === 'adobe' ? 0xc8b088 : 0xb8bcc0;
      gb.cylinder(0, 0, w / 2, -1, h, metal, w * 0.35, winter ? SNOW : 0x9aa0a6);
      gb.cylinder(0, 0, w / 2 + 0.05, h * 0.3, h * 0.33, 0x8a9096, 0);
      return;
    }
    case 'church': {
      const wall = b.houseStyle === 'nordic' ? 0xf0ece4 : b.houseStyle === 'adobe' ? 0xd8b888 : pal.walls[0];
      gb.box(0, h / 2 - 0.75, 0, w, h + 1.5, d, wall);
      gb.roof(w, d, h, 0.9, 0.3, roofCol, wall);
      // Tower at the road end, with a spire.
      const th = h + 8;
      const tz = d / 2 - 1.8;
      gb.box(0, th / 2 - 0.75, tz, 3.4, th + 1.5, 3.4, wall);
      const s = 1.9;
      const apex: [number, number, number] = [0, th + 6.5, tz];
      const sp = b.houseStyle === 'med' || b.houseStyle === 'adobe' ? 0xc0602a : winter ? 0xd8dee6 : 0x3a4a44;
      gb.tri([-s, th, tz + s], [s, th, tz + s], apex, sp);
      gb.tri([s, th, tz + s], [s, th, tz - s], apex, sp, 0.9);
      gb.tri([s, th, tz - s], [-s, th, tz - s], apex, sp, 0.8);
      gb.tri([-s, th, tz - s], [-s, th, tz + s], apex, sp, 0.9);
      win.box(0, th - 2.2, tz + 1.73, 1.0, 1.4, 0.08, night ? 0xffe0a0 : 0x2a2a2e);
      for (let k = -2; k <= 2; k++) {
        win.box(w / 2 + 0.03, 3.2, k * 2.4 - 1, 0.08, 2.2, 0.8, glass);
        win.box(-w / 2 - 0.03, 3.2, k * 2.4 - 1, 0.08, 2.2, 0.8, glass);
      }
      gb.box(0, 1.2, d / 2 + 0.05, 1.6, 2.4, 0.12, pal.wood);
      return;
    }
    case 'barn': {
      const wall = pal.barn;
      gb.box(0, h / 2 - 0.75, 0, w, h + 1.5, d, wall);
      gb.roof(w, d, h, 0.6, 0.4, winter ? SNOW : b.houseStyle === 'farm' ? 0x6a6e72 : pal.roof, wall);
      // Big doors on both gable ends with a white frame.
      for (const sgn of [-1, 1]) {
        gb.box(0, 1.9, (sgn * d) / 2 + sgn * 0.04, 3.8, 3.8, 0.1, 0x3a2a20);
        gb.box(0, 3.9, (sgn * d) / 2 + sgn * 0.06, 4.2, 0.2, 0.1, pal.trim);
      }
      return;
    }
    case 'shed': {
      gb.box(0, h / 2 - 0.5, 0, w, h + 1, d, pal.wood);
      gb.roof(w, d, h, 0.3, 0.2, winter ? SNOW : 0x5a5a5a, pal.wood);
      return;
    }
    default: {
      const wall = pal.walls[Math.floor(r() * pal.walls.length)];
      gb.box(0, h / 2 - 0.75, 0, w, h + 1.5, d, wall);
      if (b.houseStyle === 'chalet') gb.box(0, h * 0.78, 0, w + 0.06, h * 0.44, d + 0.06, pal.wood); // timber upper floor
      if (b.houseStyle === 'nordic')
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box((sx * w) / 2, h / 2, (sz * d) / 2, 0.18, h, 0.18, pal.trim); // white corner boards
      if (pal.flat) {
        gb.box(0, h + 0.2, 0, w + 0.15, 0.4, d + 0.15, wall);
        gb.box(0, h + 0.05, 0, w - 0.3, 0.1, d - 0.3, winter ? SNOW : pal.roof);
      } else gb.roof(w, d, h, pal.pitch, pal.over, roofCol, wall);
      // Chimney.
      if (!pal.flat && r() < 0.7) gb.box(w * 0.25, h + d * pal.pitch * 0.4 + 0.8, -d * 0.12, 0.6, 1.8, 0.6, b.houseStyle === 'stone' ? 0x6a6660 : 0x8a4a3a);
      const count = Math.max(1, Math.floor(w / 2.4));
      const rows = h > 4.6 ? [1.5, h - 1.3] : [1.5];
      windows(count, rows, d / 2 + 0.04);
      windows(count, rows, -d / 2 - 0.04);
      gb.box(-w / 2 + 1.4, 1.05, d / 2 + 0.06, 1.0, 2.1, 0.1, pal.wood); // door
    }
  }
}

/** Ground height to stand a building on: between the lowest and highest corner. */
export function footY(st: Stage, bd: Building): number {
  const c = Math.cos(bd.rot);
  const s = Math.sin(bd.rot);
  let lo = Infinity;
  let hi = -Infinity;
  for (const [lx, lz] of [
    [-bd.w / 2, -bd.d / 2],
    [bd.w / 2, -bd.d / 2],
    [-bd.w / 2, bd.d / 2],
    [bd.w / 2, bd.d / 2],
    [0, 0],
  ]) {
    const y = st.groundAt(bd.x + lx * c + lz * s, bd.z - lx * s + lz * c);
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  return lo + (hi - lo) * 0.45;
}

// ------------------------------------------------------------------ barriers

/** Fence, wall, guard rail or bridge parapet following the ground. */
export function addRail(gb: GB, metal: GB, rail: Rail, st: Stage, b: Biome, seed: number): void {
  const pal = paletteFor(b);
  const winter = b.groundKind === 'snow';
  const r = mulberry32(seed);
  // Bridge parapets stand on the deck edge, not down in the ravine.
  const pts = rail.pts.map((p) => {
    const deck = rail.kind === 'parapet' ? st.deckAt(p.x, p.z, 0.6) : NaN;
    return { x: p.x, z: p.z, y: Number.isNaN(deck) ? st.heightAt(p.x, p.z) : deck };
  });
  if (pts.length < 2) return;
  gb.at(0, 0, 0, 0);
  metal.at(0, 0, 0, 0);
  const kind = rail.kind === 'parapet' ? (b.barrier === 'armco' ? 'armco' : b.houseStyle === 'stone' || b.houseStyle === 'med' ? 'wall' : 'wood') : rail.kind;
  // Side normal of each segment.
  const seg = (k: number) => {
    const a = pts[k];
    const c = pts[k + 1];
    const len = Math.hypot(c.x - a.x, c.z - a.z) || 1;
    return { nx: -(c.z - a.z) / len, nz: (c.x - a.x) / len, len };
  };
  const post = (g: GB, x: number, y: number, z: number, h: number, wdt: number, hex: number) => g.box(x, y + h / 2 - 0.3, z, wdt, h + 0.3, wdt, hex);
  const band = (g: GB, y0: number, y1: number, hex: number, k = 1) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const c = pts[i + 1];
      g.quadW([a.x, a.y + y0, a.z], [c.x, c.y + y0, c.z], [c.x, c.y + y1, c.z], [a.x, a.y + y1, a.z], hex, k);
    }
  };
  switch (kind) {
    case 'armco': {
      let acc = 0;
      for (let i = 0; i < pts.length; i++) {
        if (i === 0 || acc >= 2) {
          post(gb, pts[i].x, pts[i].y, pts[i].z, 0.75, 0.12, 0x4a4a4e);
          acc = 0;
        }
        if (i < pts.length - 1) acc += seg(i).len;
      }
      band(metal, 0.42, 0.78, 0xc4c8cc);
      band(metal, 0.5, 0.7, 0xa8acb0, 0.9);
      if (winter) band(gb, 0.78, 0.82, SNOW);
      break;
    }
    case 'wall': {
      // Dry-stone: two faces and a lumpy top, stone colour varying block by block.
      const stone = pal.stone;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const c = pts[i + 1];
        const { nx, nz } = seg(i);
        const t = 0.32;
        const ha = 0.85 + ((i * 7919) % 5) * 0.06;
        const hc = 0.85 + (((i + 1) * 7919) % 5) * 0.06;
        const k = 0.82 + r() * 0.3;
        const A0: V3 = [a.x + nx * t, a.y - 0.3, a.z + nz * t];
        const C0: V3 = [c.x + nx * t, c.y - 0.3, c.z + nz * t];
        const A1: V3 = [a.x + nx * t * 0.7, a.y + ha, a.z + nz * t * 0.7];
        const C1: V3 = [c.x + nx * t * 0.7, c.y + hc, c.z + nz * t * 0.7];
        const B0: V3 = [a.x - nx * t, a.y - 0.3, a.z - nz * t];
        const D0: V3 = [c.x - nx * t, c.y - 0.3, c.z - nz * t];
        const B1: V3 = [a.x - nx * t * 0.7, a.y + ha, a.z - nz * t * 0.7];
        const D1: V3 = [c.x - nx * t * 0.7, c.y + hc, c.z - nz * t * 0.7];
        gb.quadW(A0, C0, C1, A1, stone, k);
        gb.quadW(D0, B0, B1, D1, stone, k * 0.92);
        gb.quadW(A1, C1, D1, B1, winter ? SNOW : stone, winter ? 1 : k * 1.08);
      }
      break;
    }
    case 'hedge':
      break; // drawn as bushes by stageMesh
    default: {
      // Post-and-rail fence (or a wooden bridge rail).
      const wood = kind === 'wood' ? pal.wood : pal.fence;
      let acc = 0;
      for (let i = 0; i < pts.length; i++) {
        if (i === 0 || acc >= 2.4 || i === pts.length - 1) {
          post(gb, pts[i].x, pts[i].y, pts[i].z, 1.05, 0.13, wood);
          acc = 0;
        }
        if (i < pts.length - 1) acc += seg(i).len;
      }
      band(gb, 0.42, 0.52, wood, 0.95);
      band(gb, 0.82, 0.94, wood);
      if (winter) band(gb, 0.94, 0.97, SNOW);
    }
  }
}

// ------------------------------------------------------------------ bridges

export function addBridge(gb: GB, br: Bridge, b: Biome): void {
  const pal = paletteFor(b);
  const woodDeck = b.houseStyle === 'nordic' || b.houseStyle === 'farm' || b.houseStyle === 'chalet';
  const deckCol = woodDeck ? 0x6a5440 : 0x8a8884;
  gb.at(0, 0, 0, 0);
  // Follows the road. The top sits just under the road surface, and the slab
  // ends where the ground comes up to meet it.
  const P = (t: number, side: number, dy: number): V3 => {
    const at = bridgePoint(br, t, side);
    return [at.x, bridgeHeight(br, t) + dy, at.z];
  };
  const L = br.half + 1;
  const W = br.deck + 0.45;
  const n = Math.ceil((2 * L) / 3);
  for (let k = 0; k < n; k++) {
    const a = -L + (2 * L * k) / n;
    const c = -L + (2 * L * (k + 1)) / n;
    // Deck slab: top, sides and underside.
    gb.quadW(P(a, -W, 0.005), P(c, -W, 0.005), P(c, W, 0.005), P(a, W, 0.005), deckCol);
    gb.quadW(P(a, W, 0.005), P(c, W, 0.005), P(c, W, -0.8), P(a, W, -0.8), deckCol, 0.8);
    gb.quadW(P(c, -W, 0.005), P(a, -W, 0.005), P(a, -W, -0.8), P(c, -W, -0.8), deckCol, 0.8);
    gb.quadW(P(a, -W, -0.8), P(c, -W, -0.8), P(c, W, -0.8), P(a, W, -0.8), deckCol, 0.6);
  }
  // Piers down to the stream.
  const pier = woodDeck ? 0x5a4636 : pal.stone;
  for (const t of [-br.half * 0.42, br.half * 0.42]) {
    const [px, top, pz] = P(t, 0, -0.8);
    const h = top - (br.floor - 1.5);
    gb.at(px, br.floor - 1.5, pz, Math.atan2(br.dx, br.dz));
    if (woodDeck)
      for (const s of [-1.8, -0.6, 0.6, 1.8]) gb.box(s, h / 2, 0, 0.35, h, 0.35, pier);
    else gb.box(0, h / 2, 0, br.deck * 2 - 0.4, h, 1.4, pier);
    gb.at(0, 0, 0, 0);
  }
}

// ------------------------------------------------------------------ puddles

/** A puddle as a small fan of triangles draped on the road. */
export function addPuddle(drape: Drape, p: Puddle, hex: number): void {
  const seg = 10;
  const s = Math.sin(p.rot);
  const c = Math.cos(p.rot);
  const col = new THREE.Color(hex).toArray();
  const pt = (k: number): DV => {
    const a = (k / seg) * Math.PI * 2;
    const wob = 1 + Math.sin(a * 3 + p.r * 7) * 0.12;
    const la = Math.cos(a) * p.r * 1.6 * wob; // along the road
    const lc = Math.sin(a) * p.r * wob;
    return { x: p.x + s * la + c * lc, z: p.z + c * la - s * lc, a: col };
  };
  const ctr: DV = { x: p.x, z: p.z, a: col };
  for (let k = 0; k < seg; k++) drape.tri(ctr, pt(k + 1), pt(k));
}
