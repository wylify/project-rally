// The inside of a building of a generated works (`SiteBuilding.floors`): every
// floor with its slab, ceiling, columns, railings and stair shaft, the ramps
// winding through them, the basement under it; and its light, reckoned floor
// by floor, so that no lamp shines through a slab and sun that comes in at the
// roof falls on through every hole as far as it goes.
// Where things are: siteLevels.ts (floors) and siteStoreyPlan.ts (what stands on them).

import { ROAD_LIFT } from './ground';
import { stream } from './noise';
import { ST } from './siteArt';
import type { Beam, Patch } from './siteBeams';
import { FILM, Ground, areaY, convexParts } from './siteGround';
import { MORE, layerOf } from './siteGroundArt';
import { deckY, lanesOf } from './siteKitPlan';
import type { SitePlan } from './siteKitPlan';
import { rail } from './siteInside';
import type { Pen } from './siteInside';
import { SLAB, floorPieces, gridded, kindAt, levelsOf, openingsIn, rectOf, rims, spiralAt, through } from './siteLevels';
import { TH } from './siteShell';
import { shade } from './siteSkin';
import type { V } from './siteSkin';
import { drumOf, openingRails, spiralWalls } from './siteStoreyPlan';
import type { FloorKind, SiteArea, SiteBuilding } from './siteTypes';
import { typeOf } from './siteTypeSpecs';
import { areaOf, onWall, within, without } from './sunPatches';
import type { Piece } from './sunPatches';

type P2 = [number, number];

/** Heights and pieces of floor to draw: a floor of the building, or ground of the works that lies in it. */
export interface Inlay {
  poly: P2[];
  y: (x: number, z: number) => number;
  layer: number;
  films: SiteArea['films'];
  hex: number;
  /** It lies on a gallery or landing, which draws its own floor: only its spots count. */
  deck: boolean;
}

/** The areas of a works that lie in this building, in its own frame. */
export function inlaysOf(b: SiteBuilding, areas: SiteArea[]): Inlay[] {
  const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
  const into = ([x, z]: P2): P2 => [(x - b.x) * c - (z - b.z) * s, (x - b.x) * s + (z - b.z) * c];
  // (Ramps are drawn as decks of the building.)
  const deck = (y: number) => b.decks.some((d) => d.y0 === d.y1 && Math.abs(d.y0 - y) < 0.3);
  return areas.filter((a) => a.inside === b.id && Math.abs(a.gx) + Math.abs(a.gz) < 1e-6).flatMap((a) =>
    convexParts(a.poly.map(into)).map((poly, i) => ({
      poly,
      y: (x: number, z: number) => areaY(a, b.x + x * c + z * s, b.z - x * s + z * c) - b.y,
      layer: layerOf(a.kind),
      films: i ? [] : a.films.map((f) => ({ ...f, x: into([f.x, f.z])[0], z: into([f.x, f.z])[1] })),
      hex: 0xffffff,
      deck: deck(a.y - b.y),
    })));
}

/** What a storey's floor shows: the kind it was given, or in some buildings boards and tiles instead of bare slab. */
function layerFor(p: SitePlan, kind: FloorKind, y: number): number {
  const plain = kind === 'slab' || kind === 'polished';
  if (plain && p.style.boards && y > 0.5) return MORE.WOOD;
  if (plain && p.style.tiled && y > -0.5) return MORE.TILES;
  return layerOf(kind);
}

const FILMS = { oil: [FILM.OIL, 0x15130f], water: [FILM.WATER, 0x2c3134], dust: [FILM.DUST, 0xb8ad98] } as const;

/** Floors, ramps and what lies on them. `near` false: only the floors, in big pieces. */
export function drawFloors(q: Pen, g: Ground, inlays: Inlay[], near: boolean): void {
  const { p, light } = q;
  const { b, style } = p;
  g.light = light;
  const r = stream(b.seed, 0x7c31);
  const room = rectOf(0, 0, b.w - TH * 2 + 0.02, b.d - TH * 2 + 0.02);
  const step = near ? 2.5 : 6;
  levelsOf(b).forEach((l, i) => {
    const pieces = floorPieces(b, i).map((o) => within(o, room)).filter((o) => o.length);
    const mine = inlays.filter((a) => {
      if (a.deck) return false;
      const [x, z] = a.poly.reduce((s, o) => [s[0] + o[0] / a.poly.length, s[1] + o[1] / a.poly.length], [0, 0]);
      return Math.abs(a.y(x, z) - l.y) < 0.6;
    });
    const rest = mine.reduce((list, a) => without(list, a.poly), pieces);
    const layer = layerFor(p, l.kind, l.y);
    // (Pale floors take the warm lamps of the night less brightly, or they would burn out.)
    const tint = shade([0xffffff, 0xf2ece2, 0xe8eaec, 0xeee4d8][(b.seed + i) & 3], q.env.night && PALE.has(l.kind) ? 0.74 : 1);
    for (const o of gridded(rest, step)) g.floor(o.map(([x, z]) => [x, l.y + ROAD_LIFT, z] as V), layer, tint, undefined, b.w > b.d);
    for (const a of mine) for (const o of gridded(pieces.map((e) => within(e, a.poly)).filter((e) => e.length), step)) g.floor(o.map(([x, z]) => [x, a.y(x, z) + ROAD_LIFT, z] as V), a.layer, tint, undefined, b.w > b.d);
    // Through the walls, where one drives in and out.
    for (const d of b.doors) {
      if (!d.road || Math.abs(d.y - l.y) > 0.3) continue;
      const wall = (d.side % 2 ? b.w : b.d) / 2 - TH / 2 + 0.02;
      const at = (d.side < 2 ? 1 : -1) * wall;
      const sill = d.side % 2 ? rectOf(at, d.at, TH + 0.06, d.w) : rectOf(d.at, at, d.w, TH + 0.06);
      g.floor(sill.map(([x, z]) => [x, d.y + ROAD_LIFT - 0.004, z] as V), layerOf('plate'), 0xb8b4ac);
    }
    if (!near) return;
    // ---- what lies on it: given spots, shade at the foot of walls, machines and columns, old spills
    const flat = () => l.y;
    for (const a of mine) for (const f of a.films) g.patch(FILMS[f.kind][0], f.x, f.z, f.r * 2, f.r * 1.7, f.x, a.y, 0.3 + f.k * 0.7, FILMS[f.kind][1], pieces);
    const dark = 0x0c0b0a;
    for (const side of [0, 1, 2, 3]) {
      const L = side % 2 ? b.d : b.w;
      const off = ((side % 2 ? b.w : b.d) / 2 - TH - 0.5) * (side < 2 ? 1 : -1);
      const rot = [Math.PI, -Math.PI / 2, 0, Math.PI / 2][side];
      const n = Math.max(1, Math.round(L / 9));
      for (let k = 0; k < n; k++) {
        const u = ((k + 0.5) / n - 0.5) * L;
        const [x, z] = side % 2 ? [off, u] : [u, off];
        if (b.doors.some((d) => d.side === side && Math.abs(d.y - l.y) < 0.5 && Math.abs(d.at - u) < d.w / 2 + L / n / 2)) continue;
        g.patch(FILM.GRIME, x, z, L / n, 1.1, rot, flat, 0.55, 0x1a1612, pieces);
      }
    }
    const paint = style.look === 'modern' || b.care > 0.55 ? 0xd8b030 : b.care > 0.3 ? 0xb8a068 : 0;
    for (const o of p.inside) {
      if (Math.abs(o.y - l.y) > 0.1) continue;
      if (o.k === 'puddle') {
        g.patch(FILM.WATER, o.x, o.z, o.w, o.d, o.rot, flat, 0.75, 0x2a3034, pieces);
        continue;
      }
      if (!o.solid) continue;
      g.patch(FILM.SHADE, o.x, o.z, o.w + 0.9, o.d + 0.9, o.rot, flat, 0.62, dark, pieces);
      if (SPILL.has(o.k) && o.seed % 3 === 0) g.patch(FILM.OIL, o.x + Math.sin(o.rot) * (o.d / 2 + 0.6), o.z + Math.cos(o.rot) * (o.d / 2 + 0.6), 2.2, 1.4, o.seed, flat, 0.55, 0x15130f, pieces);
      if (DUSTY.has(o.k)) g.patch(FILM.DUST, o.x, o.z, o.w + 3.4, o.d + 3.4, o.rot, flat, 0.5, DUSTY.get(o.k)!, pieces, 0.012);
      // Yellow lines on both sides of machines.
      if (paint && l.y > -0.5 && o.w > 2 && SPILL.has(o.k)) for (const sd of [-1, 1]) {
        const u = sd * (o.d / 2 + 0.42);
        g.patch(FILM.PAINT, o.x + Math.sin(o.rot) * u, o.z + Math.cos(o.rot) * u, o.w + 1.1, 0.12, o.rot, flat, 0.85, paint, pieces, 0.016);
      }
    }
    for (const c of p.columns) if (Math.abs((c.y ?? 0) - l.y) < 0.1) g.patch(FILM.SHADE, c.x, c.z, c.t + 0.9, c.t + 0.9, 0, flat, 0.55, dark, pieces);
    for (const s of p.shafts ?? []) g.patch(FILM.SHADE, s.x, s.z, s.w + 1, s.d + 1, 0, flat, 0.6, dark, pieces);
    for (let k = 0; k < Math.min(8, (b.w * b.d) / 160); k++) {
      const s = 1.4 + r() * 2.4;
      g.patch(r() < 0.6 ? FILM.OIL : FILM.DUST, (r() - 0.5) * (b.w - 3), (r() - 0.5) * (b.d - 3), s, s * (0.6 + r() * 0.6), r() * 3, flat, 0.25 + r() * 0.3, r() < 0.5 ? 0x1c1814 : 0x3a2e22, pieces);
    }
    // Where the floor gives way under the car on purpose, stripes say so all round.
    for (const e of rims(b, i)) {
      if (!e.o.drop) continue;
      const [x, z] = [(e.a[0] + e.b[0]) / 2 - e.into[0] * 0.3, (e.a[1] + e.b[1]) / 2 - e.into[1] * 0.3];
      const L = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
      const rot = Math.atan2(e.into[0], e.into[1]);
      for (const [o, hex] of [[-0.25, 0xe0b020], [0.25, 0x18181a]]) g.patch(FILM.PAINT, x + Math.cos(rot) * o * L, z - Math.sin(rot) * o * L, L / 2 + 0.02, 0.5, rot, flat, 1, hex, pieces, 0.017);
    }
  });
  // ---- galleries and ramps
  const plate: FloorKind = style.look === 'steel' || style.look === 'brick' ? 'plate' : 'slab';
  for (const d of b.decks) {
    const layer = layerOf(d.y0 === d.y1 ? (kindAt(b, d.y0) ?? plate) : plate === 'slab' ? 'slab' : 'plate');
    const cut = d.y0 === d.y1 ? (b.holes ?? []).filter((h) => Math.abs(h.y - d.y0) < 0.3).reduce((list, h) => without(list, rectOf(h.x, h.z, h.w, h.d)), [rectOf(d.x, d.z, d.w, d.d)]) : [rectOf(d.x, d.z, d.w, d.d)];
    for (const o of gridded(cut, step)) g.floor(o.map(([x, z]) => [x, deckY(d, z) + ROAD_LIFT, z] as V), layer, 0xf4f0ea, undefined, d.w > d.d);
  }
  if (near) for (const a of inlays) if (a.deck) for (const f of a.films) g.patch(FILMS[f.kind][0], f.x, f.z, f.r * 2, f.r * 1.7, f.x, a.y, 0.3 + f.k * 0.7, FILMS[f.kind][1], [a.poly]);
  const winding = layerOf(b.floors?.[0]?.kind === 'plate' ? 'plate' : 'slab');
  for (const s of b.spirals ?? []) {
    const n = segments(s, near);
    for (let k = 0; k < n; k++)
      for (const [o0, o1] of near ? [[-1, 0], [0, 1]] : [[-1, 1]]) {
        const at = (t: number, o: number): V => {
          const e = spiralAt(s, t, o * s.half);
          return [e.x, e.y + ROAD_LIFT, e.z];
        };
        const [a, c] = [k / n, (k + 1) / n];
        // (Two triangles: a winding ramp's pieces are not flat.)
        const [p0, p1, p2, p3] = [at(a, o0), at(a, o1), at(c, o1), at(c, o0)];
        g.floor([p0, p1, p2], winding, 0xf0ece4);
        g.floor([p0, p2, p3], winding, 0xf0ece4);
      }
  }
  g.light = null;
}
const SPILL = new Set(['mill', 'loom', 'spinner', 'pump', 'press', 'lathe', 'framesaw', 'jaw', 'sieve', 'turbine', 'cnc', 'robot', 'conveyor', 'htank', 'forklift', 'boilerwall']);
const DUSTY = new Map([['kilntube', 0xc8c0ac], ['sackpile', 0xd0c8b4], ['bin', 0xcabfa0], ['mould', 0x8a7048], ['framesaw', 0xd0a868], ['planks', 0xc8a468], ['jaw', 0xa8a294], ['sieve', 0xa8a294], ['bricks', 0xa86048], ['kilnarch', 0x9a5844], ['clayheap', 0xa0603e]]);
const segments = (s: { turn: number }, near: boolean) => Math.max(4, Math.ceil(Math.abs(s.turn) / (near ? 0.18 : 0.4)));

/** Slabs from below and at their edges, ramps, columns, railings, shafts, the basement's walls. */
export function drawStoreys(q: Pen, near: boolean): void {
  const { p, sk, light } = q;
  const { b, style } = p;
  const levels = levelsOf(b);
  sk.light = light;
  const kind = style.frame ?? (style.look === 'steel' || style.look === 'modern' ? 'steel' : style.look === 'brick' ? 'iron' : 'concrete');
  const wood = style.boards;
  const under: [number, number] = wood ? [ST.WOOD, 0xa88c68] : style.look === 'brick' ? [ST.BRICK, 0xc8b8a0] : [ST.CONC, 0xb4b0a6];
  const beamHex: [number, number] = kind === 'timber' ? [ST.WOOD, 0x7a5c40] : kind === 'concrete' ? [ST.CONC, 0xa8a498] : [ST.STEEL, style.steel];
  levels.forEach((l, i) => {
    if (!i) return;
    const y = l.y - SLAB;
    sk.set(...under);
    const old = sk.cut;
    sk.cut = near ? 4 : 9;
    for (const o of gridded(floorPieces(b, i), near ? 5 : 14)) sk.poly(o.map(([x, z]) => [x, y, z] as V), [0, -1, 0]);
    sk.cut = old;
    // The slab's edge round every opening.
    for (const e of rims(b, i)) {
      sk.set(ST.CONC, e.o.drop ? 0xc8b070 : 0xa09c90);
      sk.poly([[e.a[0], y, e.a[1]], [e.b[0], y, e.b[1]], [e.b[0], l.y + ROAD_LIFT, e.b[1]], [e.a[0], l.y + ROAD_LIFT, e.a[1]]], [e.into[0], 0, e.into[1]]);
    }
    if (!near) return;
    // Beams under it on the column lines, cut where there is no floor over them; shallow, for the air over the way.
    const across = p.across === 'x';
    for (let k = 1; k < p.ts.length - 1; k++)
      for (const o of floorPieces(b, i)) {
        const t = p.ts[k];
        const c = within(o, across ? rectOf(0, t, b.w - 0.9, 0.3) : rectOf(t, 0, 0.3, b.d - 0.9));
        if (!c.length) continue;
        const us = c.map((v) => v[across ? 0 : 1]);
        const [u0, u1] = [Math.min(...us), Math.max(...us)];
        if (u1 - u0 < 0.8) continue;
        sk.set(...beamHex);
        sk.beam(across ? [u0, y - 0.06, t] : [t, y - 0.06, u0], across ? [u1, y - 0.06, t] : [t, y - 0.06, u1], 0.28, 0.16);
      }
  });
  // ---- columns
  for (const c of p.columns) {
    const y0 = c.y ?? 0;
    const m = (y0 + c.h) / 2;
    const H = c.h - y0;
    if (!near) {
      sk.set(...beamHex).box(c.x, m, c.z, c.t * 0.8, H, c.t * 0.8, 12);
      continue;
    }
    const band = () => sk.set(ST.STEEL, 0xe0b428).box(c.x, y0 + 1, c.z, c.t + 0.04, 0.7, c.t + 0.04, 12);
    if (kind === 'iron') {
      // Cast iron: a slim shaft with a base and a spreading head.
      sk.set(ST.STEEL, shade(style.steel, 0.95)).tube([c.x, y0, c.z], [c.x, c.h, c.z], 0.15, 0.12, 8);
      sk.tube([c.x, y0, c.z], [c.x, y0 + 0.3, c.z], 0.27, 0.18, 8);
      if (H < 9) sk.tube([c.x, c.h - 0.5, c.z], [c.x, c.h, c.z], 0.13, 0.36, 8);
    } else if (kind === 'timber') {
      sk.set(ST.WOOD, 0x7a5c40).box(c.x, m, c.z, 0.34, H, 0.34, 12);
      for (const s of [-1, 1]) sk.beam([c.x + s * 0.1, c.h - 1.1, c.z], [c.x + s * 0.95, c.h - 0.08, c.z], 0.2);
      sk.set(ST.CONC, 0x8a8880).box(c.x, y0 + 0.15, c.z, 0.56, 0.3, 0.56);
    } else if (kind === 'concrete') {
      const round = typeOf(b) === 'silos' || typeOf(b) === 'grain' || (b.seed & 1) === 1;
      sk.set(ST.CONC, 0xb0aca0);
      if (round) {
        sk.tube([c.x, y0, c.z], [c.x, c.h, c.z], c.t * 0.5, c.t * 0.5, 10);
        if (H < 9) sk.tube([c.x, c.h - 0.8, c.z], [c.x, c.h, c.z], c.t * 0.5, c.t * 1.25, 10);
      } else sk.box(c.x, m, c.z, c.t, H, c.t, 12);
      if (H > 3 && !round) band();
    } else {
      sk.set(ST.STEEL, style.steel).box(c.x, m, c.z, c.t * 0.35, H, c.t * 0.9, 12);
      for (const s of [-1, 1]) sk.box(c.x, m, c.z + s * c.t * 0.42, c.t, H, 0.07, 12);
      sk.set(ST.CONC, 0x8a8880).box(c.x, y0 + 0.14, c.z, c.t + 0.3, 0.28, c.t + 0.3);
      band();
    }
  }
  // ---- winding ramps
  for (const s of b.spirals ?? []) {
    const n = segments(s, near);
    for (let k = 0; k < n; k++) {
      const at = (t: number, o: number, y: number): V => {
        const e = spiralAt(s, t, o);
        return [e.x, e.y + y, e.z];
      };
      const [a, c, h] = [k / n, (k + 1) / n, s.half + 0.2];
      sk.set(ST.CONC, 0xa8a498).poly([at(a, -h, -0.36), at(a, h, -0.36), at(c, h, -0.36), at(c, -h, -0.36)], [0, -1, 0]);
      for (const sd of [-1, 1]) {
        const e = spiralAt(s, (a + c) / 2);
        sk.poly([at(a, sd * h, -0.36), at(c, sd * h, -0.36), at(c, sd * h, ROAD_LIFT), at(a, sd * h, ROAD_LIFT)], [Math.sin(e.a) * sd, 0, Math.cos(e.a) * sd]);
      }
    }
    for (const w of spiralWalls(b, s)) {
      const P = (t: number, o: number, y: number): V => {
        const e = spiralAt(s, t, w.sd * (s.half + o));
        return [e.x, e.y + y, e.z];
      };
      const e = spiralAt(s, (w.t0 + w.t1) / 2);
      const N: V = [Math.sin(e.a) * w.sd, 0, Math.cos(e.a) * w.sd];
      sk.set(ST.CONC, 0xbab6aa).poly([P(w.t0, 0, 0), P(w.t1, 0, 0), P(w.t1, 0, 0.8), P(w.t0, 0, 0.8)], [-N[0], 0, -N[2]]);
      sk.poly([P(w.t0, 0.2, 0), P(w.t1, 0.2, 0), P(w.t1, 0.2, 0.8), P(w.t0, 0.2, 0.8)], N);
      // Its top in red and white, so that the bend reads ahead of the car.
      sk.set(ST.STEEL, Math.round(w.t0 / (w.t1 - w.t0)) % 2 ? 0xc83a30 : 0xe8e4dc).poly([P(w.t0, 0, 0.8), P(w.t1, 0, 0.8), P(w.t1, 0.2, 0.8), P(w.t0, 0.2, 0.8)], [0, 1, 0]);
      if (near) for (const [t, d] of [[w.t0, -1], [w.t1, 1]]) if (!spiralWalls(b, s).some((o) => o !== w && o.sd === w.sd && Math.abs((d < 0 ? o.t1 : o.t0) - t) < 1e-6)) sk.set(ST.STEEL, 0xd8b030).poly([P(t, 0, 0), P(t, 0.2, 0), P(t, 0.2, 0.8), P(t, 0, 0.8)], [Math.cos(spiralAt(s, t).a) * d * Math.sign(s.turn), 0, -Math.sin(spiralAt(s, t).a) * d * Math.sign(s.turn)]);
    }
    const R = drumOf(s.r, s.half);
    const [lo, hi] = [Math.min(s.y0, s.y1), Math.max(s.y0, s.y1)];
    if (R) {
      sk.set(ST.CONC, 0xb0aca0).tube([s.x, lo - 0.05, s.z], [s.x, hi - 0.1, s.z], R, R, 14, 1);
      if (near) for (let k = 0; k < n; k += Math.max(2, Math.round(1.1 / (Math.abs(s.turn) / n)))) {
        // Arms that carry the ramp.
        const e = spiralAt(s, (k + 0.5) / n, -s.half);
        sk.beam([s.x + Math.sin(e.a) * R * 0.9, e.y - 0.55, s.z + Math.cos(e.a) * R * 0.9], [e.x + Math.sin(e.a) * s.half * 1.6, e.y - 0.5, e.z + Math.cos(e.a) * s.half * 1.6], 0.4, 0.36);
      }
    }
  }
  // ---- stair shafts: closed, with a lit door on every floor
  for (const s of p.shafts ?? []) {
    const [w, d] = s.rot === 0 || Math.abs(s.rot - Math.PI) < 0.1 ? [s.w, s.d] : [s.d, s.w];
    sk.at(s.x, 0, s.z, s.rot);
    sk.set(style.look === 'brick' ? ST.BRICK : ST.CONC, style.look === 'brick' ? shade(style.wall, 1.1) : 0xb8b4a8).box(0, (s.y0 + s.y1) / 2, 0, w, s.y1 - s.y0, d, 8);
    levels.forEach((l) => {
      if (l.y > s.y1 - 2) return;
      sk.set(ST.STEEL, 0x3e6a56).box(-w * 0.18, l.y + 1.05, d / 2 + 0.03, 1.1, 2.1, 0.06, 0);
      sk.set(ST.STEEL, 0xd8d4c4).box(w * 0.22, l.y + 1.7, d / 2 + 0.02, 0.7, 0.7, 0.04, 0);
      sk.glow = [0.5, 1.5, 0.8];
      sk.set(ST.PANEL, 0x70e0a0).box(-w * 0.18, l.y + 2.4, d / 2 + 0.05, 0.8, 0.26, 0.1, 0);
      sk.glow = null;
    });
    sk.at();
  }
  if (near) for (const e of openingRails(b)) rail(sk, e.a, e.b);
  // ---- the basement
  if (b.basement) basement(q, b.basement, near);
  sk.light = null;
}

function basement(q: Pen, deep: number, near: boolean): void {
  const { p, sk } = q;
  const { b, style } = p;
  const brick = style.look === 'brick' || style.look === 'ruin';
  const [t, dry, damp] = brick ? [ST.BRICK, 0x9a7a68, 0x5a5648] : [ST.CONC, 0xa8a498, 0x68685c];
  for (const side of [0, 1, 2, 3]) {
    const L = (side % 2 ? b.d : b.w) - TH * 2;
    const half = (side % 2 ? b.w : b.d) / 2 - TH;
    const n: V = ([[0, 0, -1], [-1, 0, 0], [0, 0, 1], [1, 0, 0]] as V[])[side];
    const at = (u: number, y: number, o = 0): V => (side === 0 ? [u, y, half - o] : side === 2 ? [u, y, -half + o] : side === 1 ? [half - o, y, u] : [-half + o, y, u]);
    // Wet halfway up, with a ragged line that follows the seasons.
    const m = Math.max(1, Math.round(L / 4));
    const r = stream(b.seed + side, 0x51d7);
    const wet = Array.from({ length: m + 1 }, () => -deep + 0.7 + r() * 1.1);
    for (let k = 0; k < m; k++) {
      const [u0, u1] = [(k / m - 0.5) * L, ((k + 1) / m - 0.5) * L];
      const door = b.doors.find((d) => d.side === side && d.y < -0.5 && d.at + d.w / 2 > u0 && d.at - d.w / 2 < u1);
      const runs: [number, number, number][] = door ? [[u0, Math.max(u0, door.at - door.w / 2), -deep], [Math.max(u0, door.at - door.w / 2), Math.min(u1, door.at + door.w / 2), door.y + door.h], [Math.min(u1, door.at + door.w / 2), u1, -deep]] : [[u0, u1, -deep]];
      for (const [a, c, y] of runs) {
        if (c - a < 0.02) continue;
        const f = (u: number) => Math.max(y, wet[k] + ((wet[k + 1] - wet[k]) * (u - u0)) / (u1 - u0));
        if (y === -deep) sk.set(t, damp).poly([at(a, y), at(c, y), at(c, f(c)), at(a, f(a))], n);
        sk.set(t, dry).poly([at(a, f(a)), at(c, f(c)), at(c, 0.02), at(a, 0.02)], n);
      }
      if (near && k && !door && k % 2 === 0) sk.set(t, shade(dry, 0.86)).box(...at(u0, -deep / 2, 0.16), side % 2 ? 0.36 : 0.7, deep, side % 2 ? 0.7 : 0.36, 12);
    }
  }
}

/** Lamps: tin shades under roofs, flat ones under ceilings, caged bulbs in basements, floodlights on poles in ruins. */
export function drawHung(q: Pen): void {
  const { p, sk, env, light } = q;
  const levels = levelsOf(p.b);
  for (const l of p.hung ?? []) {
    const { x, y, z } = l;
    const on = lampOn(p, env, l.level);
    sk.light = light;
    sk.set(ST.STEEL, 0x3a4044);
    if (l.pole) {
      sk.beam([x, l.top, z], [x, y + 0.2, z], 0.09);
      for (const a of [0, 2.1, 4.2]) sk.beam([x, l.top + 0.7, z], [x + Math.cos(a) * 0.55, l.top, z + Math.sin(a) * 0.55], 0.05);
    } else if (Number.isNaN(l.top)) sk.beam([x, y + 0.28, z], [x, roofY(p, x, z), z], 0.04);
    const cellar = levels[l.level].y < -0.5;
    if (cellar) {
      sk.set(ST.STEEL, 0x8a7a3a).tube([x, y + 0.32, z], [x, y + 0.06, z], 0.12, 0.2, 8);
      sk.glow = on ? [2.4, 1.9, 1.15] : null;
      sk.set(ST.PANEL, 0xfff0d0).tube([x, y + 0.06, z], [x, y - 0.12, z], 0.15, 0.08, 8, 1);
    } else if (!Number.isNaN(l.top) && !l.pole) {
      // Flat under a ceiling: a trough with tubes.
      sk.set(ST.STEEL, 0x6a7a74).box(x, y + 0.18, z, 1.5, 0.2, 0.36, 0);
      sk.glow = on ? [2, 1.8, 1.4] : null;
      sk.set(ST.PANEL, 0xfff0d0).box(x, y + 0.05, z, 1.4, 0.07, 0.26, 4);
    } else {
      sk.set(ST.STEEL, 0x4a6a5e).tube([x, y - 0.05, z], [x, y + 0.3, z], 0.46, 0.1, 8);
      sk.glow = on ? [2.6, 2.2, 1.6] : null;
      sk.set(ST.PANEL, 0xfff0d0).disc([x, y - 0.03, z], [0, -1, 0], [1, 0, 0], 0.4, 8);
    }
    sk.glow = null;
  }
  sk.light = null;
}

/** Height of the roof over a spot. */
export function roofY(p: SitePlan, x: number, z: number): number {
  const s = p.across === 'x' ? x : z;
  let y = p.b.h;
  for (const g of p.prof) if (!g.face && s >= Math.min(g.s0, g.s1) - 1e-6 && s <= Math.max(g.s0, g.s1) + 1e-6) y = g.y0 + ((g.y1 - g.y0) * (s - g.s0)) / (g.s1 - g.s0 || 1);
  return y + 0.05;
}

/** Whether a floor's lamps burn: at night and in dull weather, and all day where a floor lies over it. */
export function lampOn(p: SitePlan, env: { night: boolean; dull: boolean }, level: number): boolean {
  const l = levelsOf(p.b)[level];
  return env.night || env.dull || l.top < Infinity;
}

/** The floor whose light reaches a point: the underside of a slab belongs to the floor below it. */
export const roomAt = (b: SiteBuilding, y: number): number => {
  const l = levelsOf(b);
  let k = 0;
  while (k + 1 < l.length && l[k + 1].y <= y + 0.02) k++;
  return k;
};

// ------------------------------------------------------------------ sun and lamplight on many floors

/**
 * Lays light on everything it reaches in a building with floors. `corners`:
 * the opening it comes in by; `flow`: the way it travels, downward. What falls
 * into an opening goes on to the floor below it. Returns how far its middle
 * gets, in lengths of `flow`, and which way what it meets there faces.
 */
export function landFloors(p: SitePlan, corners: V[], flow: V, from: number, hw: number, hd: number, frame: (q: V) => P2, only?: number): Piece[] {
  const { b } = p;
  const levels = levelsOf(b);
  const out: Piece[] = [];
  const room = rectOf(0, 0, hw * 2, hd * 2);
  const put = (list: P2[][], n: V, lift: number, to: (q: P2) => V) => {
    for (const poly of list) {
      if (Math.abs(areaOf(poly)) < 4e-3) continue;
      const pts = poly.map(to);
      out.push({ pts: pts.map((q) => [q[0] + n[0] * lift, q[1] + n[1] * lift, q[2] + n[2] * lift] as V), at: pts.map(frame), n });
    }
  };
  // An outline at height y carried on to height h. (Its corners lie in one level plane.)
  const carry = (poly: P2[], y: number, h: number): P2[] => poly.map(([x, z]) => [x + (flow[0] * (h - y)) / flow[1], z + (flow[2] * (h - y)) / flow[1]]);
  /** Everything as seen on the level plane y = 0: the light's outline there never changes on its way down. */
  let list: P2[][] = [corners.map((c) => [c[0] - (flow[0] * c[1]) / flow[1], c[2] - (flow[2] * c[1]) / flow[1]] as P2)];
  const lowY = Math.min(...corners.map((c) => c[1]));
  for (let i = roomAt(b, from); i >= 0 && list.length; i--) {
    const l = levels[i];
    const top = Math.min(l.top, from);
    // ---- decks in this storey take their share
    const decks = b.decks.filter((d) => Math.min(d.y0, d.y1) >= l.y - 0.2 && Math.max(d.y0, d.y1) < top && Math.max(d.y0, d.y1) > l.y + 0.3 && Math.max(d.y0, d.y1) < lowY - 0.3).sort((q, r) => Math.max(r.y0, r.y1) - Math.max(q.y0, q.y1));
    const shadeOf = (d: (typeof decks)[number]): P2[] => ([[d.x - d.w / 2, d.y0, d.z - d.d / 2], [d.x + d.w / 2, d.y0, d.z - d.d / 2], [d.x + d.w / 2, d.y1, d.z + d.d / 2], [d.x - d.w / 2, d.y1, d.z + d.d / 2]] as V[]).map((c) => [c[0] - (flow[0] * c[1]) / flow[1], c[2] - (flow[2] * c[1]) / flow[1]] as P2);
    // ---- walls: what leaves the room on its way through this storey
    if (only === undefined)
      for (const w of p.walls) {
        const end = w.side % 2 === 0;
        const s = w.side < 2 ? 1 : -1;
        const n: V = end ? [0, 0, -s] : [-s, 0, 0];
        const f = end ? flow[2] : flow[0];
        if (f * s < 0.02) continue;
        const c = (end ? hd : hw) * s;
        // A spot (u, y) on the wall seen on the plane y = 0, and back.
        const back = ([x, z]: P2): P2 | null => {
          const y = ((c - (end ? z : x)) * flow[1]) / f;
          return [(end ? x : z) + ((end ? flow[0] : flow[2]) * y) / flow[1], y];
        };
        const hit: P2[][] = [];
        for (const poly of list) {
          const m = poly.map(back) as P2[];
          const q = within(m, [[-(end ? hw : hd), Math.max(l.y, 0)], [end ? hw : hd, Math.max(l.y, 0)], [end ? hw : hd, top], [-(end ? hw : hd), top]]);
          if (q.length) hit.push(q);
        }
        let lit = hit;
        for (const d of decks) lit = without(lit, (shadeOf(d) as P2[]).map(back) as P2[]);
        put(onWall(w, lit), n, 0.08, ([u, q]) => (end ? [u, q, s * hd] : [s * hw, q, u]));
      }
    let here = list;
    for (const d of decks) {
      const area = shadeOf(d);
      if (d.y0 === d.y1) {
        const on = here.map((o) => within(carry(o, 0, d.y0), rectOf(d.x, d.z, d.w, d.d))).filter((o) => o.length).map((o) => within(o, room)).filter((o) => o.length);
        const cut = (b.holes ?? []).filter((h) => Math.abs(h.y - d.y0) < 0.3).reduce((a, h) => without(a, rectOf(h.x, h.z, h.w, h.d)), on);
        put(cut, [0, 1, 0], 0.05, ([x, z]) => [x, d.y0, z]);
      }
      here = without(here, area);
    }
    // ---- the floor
    const at = here.map((o) => within(carry(o, 0, l.y), room)).filter((o) => o.length);
    const { on, down } = through(at, openingsIn(b, i));
    // Ramps and spirals coming up into this storey lie in the way too: their own light is what is baked into them.
    put(on, [0, 1, 0], 0.05, ([x, z]) => [x, l.y, z]);
    if (only !== undefined) break;
    list = down.map((o) => carry(o, l.y, 0));
  }
  return out;
}

/** How far a ray gets in a building with floors, down the way `S` points up; and which way what it meets faces. */
export function reach(p: SitePlan, o: V, S: V, hw: number, hd: number): { t: number; n: V } {
  const { b } = p;
  const levels = levelsOf(b);
  let best = { t: 1e9, n: [0, 1, 0] as V };
  const at = (t: number): V => [o[0] - S[0] * t, o[1] - S[1] * t, o[2] - S[2] * t];
  for (let i = 0; i < levels.length; i++) {
    const t = (o[1] - levels[i].y) / S[1];
    if (t < 0.3 || t > best.t) continue;
    const [x, , z] = at(t);
    if (openingsIn(b, i).some((q) => within([[x - 0.01, z - 0.01], [x + 0.01, z - 0.01], [x + 0.01, z + 0.01], [x - 0.01, z + 0.01]], q.pts).length)) continue;
    best = { t, n: [0, 1, 0] };
  }
  for (const d of b.decks) {
    if (d.y0 !== d.y1) continue;
    const t = (o[1] - d.y0) / S[1];
    if (t < 0.3 || t > best.t) continue;
    const [x, , z] = at(t);
    if (Math.abs(x - d.x) < d.w / 2 && Math.abs(z - d.z) < d.d / 2) best = { t, n: [0, 1, 0] };
  }
  for (const [k, m, n] of [[0, hw, [Math.sign(S[0]), 0, 0]], [2, hd, [0, 0, Math.sign(S[2])]]] as [number, number, V][]) {
    if (Math.abs(S[k]) < 1e-5) continue;
    const t = (o[k] + Math.sign(S[k]) * m) / S[k];
    if (t > 0 && t < best.t) best = { t, n };
  }
  return best;
}

/** Floors that are bright already: a full pool of light would burn them out. */
const PALE = new Set<FloorKind>(['slab', 'polished']);

/** Cones under the lamps that burn on a building's floors, near its way first, and the light they throw on the floor. */
export function lampCones(p: SitePlan, env: { night: boolean; dull: boolean }, hw: number, hd: number): { beams: Beam[]; patches: Patch[] } {
  const { b } = p;
  const beams: Beam[] = [];
  const patches: Patch[] = [];
  const levels = levelsOf(b);
  const pts = lanesOf(b).flatMap((l) => l.pts);
  const far = (h: { x: number; y: number; z: number }) => Math.min(...pts.map((q) => Math.hypot(q.x - h.x, (q.y - h.y) * 2, q.z - h.z)), 99);
  const list = (p.hung ?? []).filter((h) => lampOn(p, env, h.level)).sort((q, r) => far(q) - far(r)).slice(0, 34);
  for (const h of list) {
    const l = levels[h.level];
    let floor = h.pole ? h.top : l.y;
    for (const d of b.decks) if (Math.abs(h.x - d.x) < d.w / 2 && Math.abs(h.z - d.z) < d.d / 2 && Math.max(d.y0, d.y1) < h.y - 0.5) floor = Math.max(floor, (d.y0 + d.y1) / 2);
    const tall = h.y - floor;
    if (tall < 1.5) continue;
    // Under low ceilings a day lamp is a hint; at night it is what there is.
    const k = env.night ? (l.y < -0.5 ? 0.42 : 0.85) : l.y < -0.5 ? 0.4 : 0.24;
    const R = Math.min(4.6, tall * (tall < 5 ? 0.62 : 0.5));
    beams.push({ c: [h.x, h.y - 0.05, h.z], u: [R, 0, 0], v: [0, 0, R], d: [0, floor - h.y + 0.1, 0], k: -k * (tall < 5 ? 0.6 : 1) });
    const w = R * 1.2;
    const frame = ([a, , c]: V): P2 => [(a - h.x) / w, (c - h.z) / w];
    patches.push({ c: [h.x, floor + 0.05, h.z], u: [w, 0, 0], v: [0, 0, w], n: [0, 1, 0], k: (PALE.has(l.kind) ? 0.17 : 0.36) * k, lamp: true, pieces: landFloors(p, [[h.x - w, h.y, h.z - w], [h.x + w, h.y, h.z - w], [h.x + w, h.y, h.z + w], [h.x - w, h.y, h.z + w]], [0, -1, 0], h.y, hw, hd, frame, h.level) });
  }
  return { beams, patches };
}

