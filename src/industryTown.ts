// The industrial hooks of the town kit (WP3): what each plot of Rust Yards and
// Docklands looks like. Brick terraces for the workers' estates, sheds with
// saw-tooth roofs, roller doors and loading bays for the warehouses, big
// halls (and the blast furnace) for the steelworks, round tanks for the tank
// farm, a forecourt for the gas station, scrap heaps and magnet cranes,
// wagons on sidings, ships on blocks; rust, broken windows and graffiti
// everywhere; sodium lamps and rack pipes. Each hook keeps the footprint the
// kit's colliders use (townKit.ts `layoutPlot`).

import { SURF } from './atlas';
import type { Link, Plot, Pole } from './fabric';
import { rope } from './highlandMesh';
import type { P3 } from './highlandMesh';
import { stream } from './noise';
import { SHEET, BRICK_RED, RUST, SAFETY, PAINT, beam, bar, frustum, mul, weather } from './industryParts';
import type { Fx } from './industryParts';
import { GB } from './structures';
import { toWorld, linkSupports, STOREY } from './townKit';
import type { BuildingPart, PlotLayout, PropPart } from './townKit';
import { DEFAULT_HOOKS, tube } from './townKitMesh';
import type { Kit, TownHooks } from './townKitMesh';

const TOWN_SALT = 0x7d2b91c3;

/** The stretch being drawn: its smoke and its glow go here. Set by `Industry.build` around `buildTown`. */
let fx: Fx | null = null;
export function drawInto(f: Fx | null): void {
  fx = f;
}

const rnd = (r: () => number, a: number, b: number) => a + r() * (b - a);
const pick = <T>(r: () => number, a: T[]): T => a[Math.floor(r() * a.length)];

// ------------------------------------------------------------------ windows

/** One window in the local frame of a block: glass, a frame, and broken, boarded or lit by chance. */
function pane(k: Kit, r: () => number, x: number, y: number, ww: number, hh: number, z: number, face: 1 | -1, brokenOdds: number, sill: number): void {
  const { gb, win, night } = k;
  const zz = (o: number) => face * (z + o);
  const quad = (g: GB, ew: number, eh: number, o: number, hex: number) => g.quad([x - ew / 2, y - eh / 2, zz(o)], [x + ew / 2, y - eh / 2, zz(o)], [x + ew / 2, y + eh / 2, zz(o)], [x - ew / 2, y + eh / 2, zz(o)], hex);
  gb.surf = SURF.GRAIN;
  quad(gb, ww + 0.22, hh + 0.22, 0.015, sill);
  const roll = r();
  if (roll < brokenOdds * 0.35) {
    // Boarded up.
    gb.surf = SURF.BOARDS;
    quad(gb, ww, hh, 0.03, 0x5a4a38);
    gb.surf = SURF.GRAIN;
    bar(gb, x - ww / 2, y - hh * 0.2, x + ww / 2, y + hh * 0.2, zz(0.045), 0.1, 0x3a2e24);
    return;
  }
  win.surf = SURF.GLASS;
  const lit = night ? (r() < 0.55 ? 0xffd27a : 0x2a2c32) : 0x28323e;
  quad(win, ww, hh, 0.03, lit);
  if (roll < brokenOdds) {
    // Glass out: a dark hole with a few shards left in the frame.
    gb.surf = SURF.GRAIN;
    const hx = (r() - 0.5) * ww * 0.4;
    gb.tri([x + hx - ww * 0.3, y - hh * 0.3, zz(0.05)], [x + hx + ww * 0.4, y - hh * 0.1, zz(0.05)], [x + hx, y + hh * 0.4, zz(0.05)], 0x0e0e10);
    gb.tri([x - ww * 0.5, y + hh * 0.5, zz(0.05)], [x - ww * 0.15, y + hh * 0.5, zz(0.05)], [x - ww * 0.5, y + hh * 0.1, zz(0.05)], 0x1a1c20);
  }
}

// ------------------------------------------------------------------ workers' houses

function terrace(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  const { gb, win, night } = k;
  const r = stream(bp.seed, TOWN_SALT);
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  win.at(c.x, p.y + 0.03, c.z, p.rot);
  const { w, d, h } = bp;
  // A street of terraces is one brick, a touch lighter or darker from house to house.
  const brick = mul(BRICK_RED[(p.i >> 6) % BRICK_RED.length], 0.9 + stream(bp.seed, TOWN_SALT)() * 0.2);
  gb.surf = SURF.BRICK;
  gb.box(0, h / 2, 0, w, h, d, brick);
  gb.surf = SURF.CONCRETE;
  gb.box(0, 0.3, 0, w + 0.1, 0.6, d + 0.1, 0x6a6862);
  // A slate roof with its ridge along the street.
  const over = 0.3;
  const rise = (d / 2 + over) * 0.5;
  const yr = h + rise;
  gb.surf = SURF.SLATE;
  const slate = pick(r, [0x4a4e58, 0x54505a, 0x44484e]);
  gb.quad([-w / 2 - 0.1, h - 0.1, d / 2 + over], [w / 2 + 0.1, h - 0.1, d / 2 + over], [w / 2 + 0.1, yr, 0], [-w / 2 - 0.1, yr, 0], slate);
  gb.quad([w / 2 + 0.1, h - 0.1, -d / 2 - over], [-w / 2 - 0.1, h - 0.1, -d / 2 - over], [-w / 2 - 0.1, yr, 0], [w / 2 + 0.1, yr, 0], slate, 0.82);
  gb.surf = SURF.BRICK;
  gb.tri([-w / 2, h, d / 2], [-w / 2, h, -d / 2], [-w / 2, h + (d / 2) * 0.5, 0], mul(brick, 0.9));
  gb.tri([w / 2, h, -d / 2], [w / 2, h, d / 2], [w / 2, h + (d / 2) * 0.5, 0], mul(brick, 0.9));
  // Chimney stacks on the party walls, with pots.
  for (const sx of [-1, 1]) {
    if (r() < 0.25) continue;
    const sy = h + (d / 2) * 0.5 * 0.4;
    gb.surf = SURF.BRICK;
    gb.box(sx * (w / 2 - 0.45), sy + 0.9, 0, 0.8, 1.8 + rise * 0.5, 0.7, mul(brick, 0.85));
    gb.surf = SURF.TILES;
    for (const dz of [-0.18, 0.18]) gb.cylinder(sx * (w / 2 - 0.45), dz, 0.13, sy + 1.8 + rise * 0.5, sy + 2.3 + rise * 0.5, 0xb0602a, 0, 0, 6);
    if (full && fx && fx.smoke.length < 5 && r() < 0.15 && !k.night) fx.smoke.push({ x: c.x + (Math.cos(p.rot) * sx * (w / 2 - 0.45)), y: p.y + sy + 2.5 + rise * 0.5, z: c.z - Math.sin(p.rot) * sx * (w / 2 - 0.45), r: 0.3, kind: 'smoke' });
  }
  if (!full) {
    if (night) {
      win.surf = SURF.GLASS;
      for (let i = 0; i < 2; i++) win.quad([-1 + i * 2.2, 1.4, d / 2 + 0.03], [-0.2 + i * 2.2, 1.4, d / 2 + 0.03], [-0.2 + i * 2.2, 2.5, d / 2 + 0.03], [-1 + i * 2.2, 2.5, d / 2 + 0.03], r() < 0.6 ? 0xffd27a : 0x2a2c32);
    }
    return;
  }
  const trim = 0xb8b4a8;
  const storeys = Math.max(1, Math.round(h / STOREY));
  const doorX = (r() < 0.5 ? -1 : 1) * w * 0.28;
  // Door, step and fanlight.
  gb.surf = SURF.BOARDS;
  gb.box(doorX, 1.1, d / 2 + 0.05, 1.05, 2.2, 0.1, pick(r, [0x2a4a6a, 0x6a2a2a, 0x2a5a3a, 0x3a3a3e]));
  gb.surf = SURF.CONCRETE;
  gb.box(doorX, 0.12, d / 2 + 0.45, 1.5, 0.24, 0.8, 0x9a968c);
  gb.box(doorX, 2.4, d / 2 + 0.1, 1.5, 0.18, 0.22, trim);
  const wx = -doorX;
  const bay = r() < 0.3 && d / 2 + 0.6 > 0;
  for (let s = 0; s < storeys; s++) {
    const y = s * STOREY + (s === 0 ? 1.6 : 1.7);
    if (y + 0.8 > h) break;
    for (const x of s === 0 ? [wx] : [doorX, wx]) {
      if (s === 0 && bay) {
        gb.surf = SURF.BRICK;
        gb.box(x, 1.4, d / 2 + 0.35, 2.0, 2.2, 0.7, mul(brick, 1.05));
        win.surf = SURF.GLASS;
        win.quad([x - 0.8, 0.8, d / 2 + 0.72], [x + 0.8, 0.8, d / 2 + 0.72], [x + 0.8, 2.1, d / 2 + 0.72], [x - 0.8, 2.1, d / 2 + 0.72], night ? 0xffd27a : 0x28323e);
      } else pane(k, r, x, y, 1.0, s === 0 ? 1.3 : 1.2, d / 2, 1, 0.12, trim);
      gb.surf = SURF.CONCRETE;
      gb.box(x, y + 0.85, d / 2 + 0.06, 1.4, 0.16, 0.2, trim);
    }
  }
  // Back windows and a lit one at night.
  for (let s = 0; s < storeys; s++) for (const x of [-w * 0.25, w * 0.25]) pane(k, r, x, s * STOREY + 1.7, 0.9, 1.2, d / 2, -1, 0.15, trim);
  // A corner shop now and then: shop window, awning and a lit sign.
  if (p.row === 0 && r() < 0.1 && w >= 7.5) {
    gb.surf = SURF.METAL;
    gb.box(0, 2.9, d / 2 + 0.6, w - 0.6, 0.12, 1.3, pick(r, [0x2a6a8a, 0x8a2a2a, 0x3a6a4a]));
    win.surf = SURF.GLASS;
    win.quad([-w / 2 + 0.7, 0.7, d / 2 + 0.06], [w / 2 - 0.7, 0.7, d / 2 + 0.06], [w / 2 - 0.7, 2.5, d / 2 + 0.06], [-w / 2 + 0.7, 2.5, d / 2 + 0.06], night ? 0xffe0a0 : 0x4a5c68);
    win.box(0, 3.6, d / 2 + 0.1, w * 0.6, 0.55, 0.1, night ? 0xffa030 : 0xd8c070);
  }
  // Washing on a line between two posts in the front yard.
  if (r() < 0.22 && p.row === 0) {
    const z = d / 2 + 1.6;
    gb.surf = SURF.STEEL;
    for (const sx of [-1, 1]) gb.box(sx * (w / 2 - 0.5), 0.9, z, 0.07, 1.8, 0.07, 0x5a5c60);
    rope(gb, { x: -w / 2 + 0.5, y: 1.75, z }, { x: w / 2 - 0.5, y: 1.75, z }, 0.15, 0.03, 0xd8d4c8, 4);
    gb.surf = SURF.PLASTER;
    for (let i = 0; i < 4; i++) {
      const x = -w / 2 + 1.1 + i * ((w - 2.2) / 3);
      gb.quad([x - 0.3, 1.0, z], [x + 0.3, 1.0, z], [x + 0.3, 1.7, z], [x - 0.3, 1.7, z], PAINT[Math.floor(r() * PAINT.length)]);
    }
  }
  // Some soot and damp on the brick.
  weather(gb, r, w, h, d / 2 + 0.03, 0, 0.12, 0.5);
}

// ------------------------------------------------------------------ sheds and halls

/** A saw-tooth roof: glazed faces on the north side of every tooth, sheet on the slope. */
function sawRoof(k: Kit, w: number, d: number, h: number, wall: number, roof: number): void {
  const { gb, win, night } = k;
  const n = Math.max(2, Math.round(w / 7));
  const tw = w / n;
  const rise = Math.min(3.0, tw * 0.42);
  for (let t = 0; t < n; t++) {
    const x0 = -w / 2 + t * tw;
    const x1 = x0 + tw;
    gb.surf = SURF.METAL;
    gb.quad([x0, h, -d / 2], [x0, h, d / 2], [x1, h + rise, d / 2], [x1, h + rise, -d / 2], roof);
    win.surf = SURF.GLASS;
    win.quad([x1 + 0.02, h + rise, d / 2], [x1 + 0.02, h + rise, -d / 2], [x1 + 0.02, h + 0.05, -d / 2], [x1 + 0.02, h + 0.05, d / 2], night ? 0x5a4c36 : 0x34424e);
    gb.surf = SURF.METAL;
    gb.tri([x0, h, d / 2], [x1, h, d / 2], [x1, h + rise, d / 2], wall, 0.95);
    gb.tri([x1, h, -d / 2], [x0, h, -d / 2], [x1, h + rise, -d / 2], wall, 0.9);
    // A gutter in the valley between the teeth.
    gb.surf = SURF.STEEL;
    gb.box(x0, h + 0.05, 0, 0.3, 0.14, d, 0x4a4c50);
  }
}

function shed(k: Kit, p: Plot, bp: BuildingPart, full: boolean, hall = false): void {
  const { gb, win, night } = k;
  const r = stream(bp.seed, TOWN_SALT);
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  win.at(c.x, p.y + 0.03, c.z, p.rot);
  const { w, d } = bp;
  const h = hall ? Math.max(bp.h, 8.5) : bp.h;
  const clad = pick(r, SHEET);
  const brick = BRICK_RED[Math.floor(r() * BRICK_RED.length)];
  const brickBase = r() < 0.5;
  // Walls: brick or concrete up to the first metres, sheet above.
  gb.surf = brickBase ? SURF.BRICK : SURF.CONCRETE;
  gb.box(0, 0.7, 0, w, 1.4, d, brickBase ? brick : 0x8a8a86);
  gb.surf = SURF.METAL;
  gb.box(0, 1.4 + (h - 1.4) / 2, 0, w, h - 1.4, d, clad);
  gb.surf = SURF.CONCRETE;
  gb.box(0, 0.3, 0, w + 0.12, 0.6, d + 0.12, 0x6a6862);
  // Roof.
  const roofCol = mul(clad, 0.85);
  const kind = bp.roof === 'saw' || hall || w > 24 ? (hall ? 'hall' : bp.roof === 'saw' ? 'saw' : 'gable') : bp.roof;
  if (kind === 'saw') sawRoof(k, w, d, h, clad, roofCol);
  else if (kind === 'hall') {
    // A hall: a low gable and a monitor along the ridge with a band of clerestory glass.
    const rise = Math.min(3.4, w * 0.12);
    const mx = w * 0.18;
    gb.surf = SURF.METAL;
    gb.quad([-w / 2 - 0.2, h, -d / 2 - 0.2], [-w / 2 - 0.2, h, d / 2 + 0.2], [-mx, h + rise, d / 2 + 0.2], [-mx, h + rise, -d / 2 - 0.2], roofCol);
    gb.quad([w / 2 + 0.2, h, d / 2 + 0.2], [w / 2 + 0.2, h, -d / 2 - 0.2], [mx, h + rise, -d / 2 - 0.2], [mx, h + rise, d / 2 + 0.2], roofCol, 0.9);
    gb.quad([-mx, h + rise, d / 2 + 0.2], [mx, h + rise, d / 2 + 0.2], [mx, h + rise + 0.2, -d / 2 - 0.2], [-mx, h + rise + 0.2, -d / 2 - 0.2], mul(roofCol, 1.1));
    gb.tri([-w / 2, h, d / 2 + 0.01], [w / 2, h, d / 2 + 0.01], [0, h + rise, d / 2 + 0.01], clad, 0.95);
    gb.tri([w / 2, h, -d / 2 - 0.01], [-w / 2, h, -d / 2 - 0.01], [0, h + rise, -d / 2 - 0.01], clad, 0.9);
    win.surf = SURF.GLASS;
    win.quad([-mx - 0.1, h + rise, d / 2], [mx + 0.1, h + rise, d / 2], [mx + 0.1, h + rise + 0.9, d / 2], [-mx - 0.1, h + rise + 0.9, d / 2], night ? 0x6a5a40 : 0x34424e);
  } else if (kind === 'gable') {
    gb.surf = SURF.METAL;
    gb.roof(w, d, h, 0.2, 0.3, roofCol, clad);
  } else {
    gb.surf = SURF.CONCRETE;
    gb.box(0, h + 0.25, 0, w + 0.14, 0.5, d + 0.14, mul(clad, 0.9), 0x6a6c6e);
    if (full) {
      gb.surf = SURF.METAL;
      for (let i = 0; i < 2 + Math.floor(r() * 2); i++) gb.box((r() - 0.5) * (w - 4), h + 1.0, (r() - 0.5) * (d - 4), 1.4, 1.0, 1.4, 0x8a8e92);
      // A water tank on legs.
      if (r() < 0.25) {
        const tx = (r() - 0.5) * (w - 6);
        const tz = (r() - 0.5) * (d - 6);
        gb.surf = SURF.STEEL;
        for (const [ax, az] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) gb.box(tx + ax * 0.8, h + 1.2, tz + az * 0.8, 0.1, 2.4, 0.1, 0x4a4c50);
        gb.surf = SURF.METAL;
        gb.cylinder(tx, tz, 1.2, h + 2.4, h + 4, mul(RUST[0], 1.2), 0.5, 0x6a6e72, 8);
      }
    }
  }
  if (!full) {
    if (night) {
      win.surf = SURF.GLASS;
      for (let i = 0; i < 3; i++) win.quad([(r() - 0.5) * (w - 4) - 1, h - 2.2, d / 2 + 0.03], [(r() - 0.5) * 0 + 0, h - 2.2, d / 2 + 0.03], [0, h - 1.4, d / 2 + 0.03], [(r() - 0.5) * (w - 4) - 1, h - 1.4, d / 2 + 0.03], 0xffd27a);
    }
    return;
  }
  // ---- the front (+z): roller doors on a loading dock, windows high up, rust and paint
  const gap = p.d / 2 - (bp.lz + d / 2);
  const dock = Math.min(2.4, Math.max(0, gap - 0.4));
  const nd = Math.max(1, Math.min(6, Math.floor((w - 3) / 6.5)));
  const dockH = dock > 1.2 && p.row === 0 ? 1.15 : 0;
  if (dockH) {
    gb.surf = SURF.CONCRETE;
    gb.box(0, dockH / 2, d / 2 + dock / 2, w - 0.6, dockH, dock, 0x8e8c86, 0x9a988e);
    gb.surf = SURF.GRAIN;
    gb.box(0, dockH + 0.02, d / 2 + dock - 0.15, w - 0.6, 0.04, 0.3, 0x2a2a28);
    // Yellow edge stripes and rubber bumpers on the dock face.
    gb.surf = SURF.CONCRETE;
    for (let s = -w / 2 + 1; s < w / 2 - 1; s += 1.6) gb.box(s, dockH + 0.03, d / 2 + dock - 0.3, 0.8, 0.02, 0.16, SAFETY);
    gb.surf = SURF.GRAIN;
    for (let i = 0; i < nd; i++) gb.box(((i + 0.5) / nd - 0.5) * (w - 2), dockH * 0.55, d / 2 + dock + 0.08, 0.5, 0.6, 0.2, 0x1c1c1e);
  }
  for (let i = 0; i < nd; i++) {
    const x = ((i + 0.5) / nd - 0.5) * (w - 2);
    const dw = 3.9;
    const dh = hall ? 5.2 : 4.0;
    const open = r() < 0.22;
    const y0 = dockH;
    gb.surf = SURF.CONCRETE;
    gb.box(x, y0 + dh / 2 + 0.2, d / 2 + 0.04, dw + 0.5, dh + 0.4, 0.12, 0x9a968c);
    gb.surf = SURF.METAL;
    // The shutter: ribbed, rolled up part of the way on some.
    const drop = open ? dh * (0.35 + r() * 0.3) : dh;
    gb.box(x, y0 + dh - drop / 2, d / 2 + 0.1, dw, drop, 0.1, mul(pick(r, [0x6a7076, 0x7a5a42, 0x5a6a70, 0x8a8474]), 1));
    for (let g = 0; g < Math.floor(drop / 0.4); g++) gb.box(x, y0 + dh - 0.2 - g * 0.4, d / 2 + 0.17, dw - 0.1, 0.05, 0.04, 0x2e2e32);
    if (open) {
      gb.surf = SURF.GRAIN;
      gb.box(x, y0 + (dh - drop) / 2, d / 2 + 0.07, dw - 0.1, dh - drop, 0.04, 0x0a0a0c);
      if (night) win.box(x, y0 + (dh - drop) / 2 + 0.3, d / 2 + 0.09, dw - 0.6, Math.max(0.2, dh - drop - 0.8), 0.03, 0xd8a050);
    }
  }
  // A band of windows above the doors, many broken.
  const wn = Math.max(2, Math.floor((w - 2) / 3.4));
  for (let i = 0; i < wn; i++) {
    const x = ((i + 0.5) / wn - 0.5) * (w - 2);
    pane(k, r, x, h - 1.3, 2.2, 0.9, d / 2, 1, 0.3, 0x4a4c50);
  }
  for (const sx of [-1, 1]) for (let i = 0; i < Math.floor(d / 6); i++) pane(k, r, (i + 0.5 - Math.floor(d / 6) / 2) * 6, h - 1.3, 2.2, 0.9, w / 2, sx as 1 | -1, 0.3, 0x4a4c50);
  weather(gb, r, w, h, d / 2 + 0.03, dockH + 0.2, 0.55, 0.85);
  // Sheet ribs on the long wall.
  gb.surf = SURF.STEEL;
  for (let x = -w / 2 + 2.4; x < w / 2 - 1; x += 2.4) gb.box(x, 1.4 + (h - 1.4 - 0.4) / 2, d / 2 + 0.05, 0.09, h - 1.8, 0.07, mul(clad, 0.8));
  // A sign board over the doors on some.
  if (r() < 0.45) {
    gb.surf = SURF.METAL;
    gb.box(0, h - 0.35, d / 2 + 0.12, Math.min(w * 0.4, 10), 0.8, 0.1, pick(r, [0x2a4a7a, 0x8a2a22, 0xd0b030, 0x2a6a4a]));
  }
}

// ------------------------------------------------------------------ steelworks: halls, furnace, chimneys

function chimney(k: Kit, x: number, z: number, y: number, rb: number, ht: number, r: () => number, src: { x: number; y: number; z: number } | null): void {
  const { gb } = k;
  const brick = r() < 0.55;
  const hex = brick ? 0x8a4a3a : 0x9a9892;
  gb.surf = brick ? SURF.BRICK : SURF.CONCRETE;
  const r1 = rb * 0.62;
  frustum(gb, x, z, rb, r1, y, y + ht, hex, 10);
  // A cap, and bands near the top (red and white on the tall ones).
  gb.surf = SURF.CONCRETE;
  frustum(gb, x, z, r1 + 0.2, r1 + 0.2, y + ht - 0.5, y + ht, 0x5a5a5c, 10);
  if (ht > 32) {
    for (const [a, b] of [[0.78, 0.86], [0.92, 1.0]]) frustum(gb, x, z, rb - (rb - r1) * b + 0.03, rb - (rb - r1) * a + 0.03, y + ht * a, y + ht * b, 0xc8302a, 10);
  }
  // Iron hoops and a lightning rod.
  gb.surf = SURF.STEEL;
  for (let t = 0.2; t < 0.75; t += 0.18) frustum(gb, x, z, rb - (rb - r1) * t + 0.08, rb - (rb - r1) * t + 0.08, y + ht * t, y + ht * t + 0.1, 0x3a3a3e, 10);
  if (src && fx) fx.smoke.push({ x: src.x, y: src.y + ht + 0.4, z: src.z, r: r1, kind: 'smoke' });
  if (k.night && ht > 32) k.win.box(x, y + ht + 0.6, z, 0.4, 0.4, 0.4, 0xff2a1a);
}

function blastFurnace(k: Kit, p: Plot, bp: BuildingPart, r: () => number): void {
  const { gb, win } = k;
  const { w, d } = bp;
  const R = Math.min(5.2, Math.min(w, d) * 0.19);
  const cx = -w * 0.12;
  const cz = -d * 0.18;
  const y0 = bp.h;
  const furn = 0x5a4a42;
  gb.surf = SURF.STEEL;
  // Hearth, bosh, stack: the shell steps in as it rises.
  frustum(gb, cx, cz, R * 0.95, R * 0.95, y0, y0 + 7, mul(furn, 1.1), 14);
  frustum(gb, cx, cz, R * 0.95, R * 1.05, y0 + 7, y0 + 11, furn, 14);
  frustum(gb, cx, cz, R * 1.05, R * 0.72, y0 + 11, y0 + 28, mul(furn, 0.9), 14);
  frustum(gb, cx, cz, R * 0.72, R * 0.5, y0 + 28, y0 + 33, 0x4a403a, 14, 0x3a3430);
  // Cooling bands and a bustle pipe round the foot.
  for (let y = y0 + 3; y < y0 + 27; y += 3.5) frustum(gb, cx, cz, R * 1.06 + 0.1, R * 1.06 + 0.1, y, y + 0.22, 0x8a5a38, 14);
  frustum(gb, cx, cz, R * 1.35, R * 1.35, y0 + 8.5, y0 + 10.0, 0x7a6a58, 14);
  // Hot-blast stoves: three slim domed towers beside it.
  const nx = cx + R * 2.6;
  for (let s = 0; s < 3; s++) {
    const sx = nx + s * 4.6;
    if (sx + 2.2 > w / 2 - 0.5) break;
    frustum(gb, sx, cz + 2, 2.1, 2.1, y0, y0 + 19, 0x6a625a, 12, 0x5a524a);
    gb.surf = SURF.STEEL;
    gb.box(sx, y0 + 12, cz + 4.4, 0.7, 24, 0.7, 0x4a4a4e);
  }
  // Downcomer pipes from the top and the skip incline up the side.
  const top: P3 = { x: cx, y: p.y + y0 + 33, z: cz };
  void top;
  gb.surf = SURF.STEEL;
  const toW = (lx: number, y: number, lz: number): P3 => {
    const q = toWorld(p.x, p.z, p.rot, bp.lx + lx, bp.lz + lz);
    return { x: q.x, y: p.y + 0.03 + y, z: q.z };
  };
  for (const s of [-1, 1]) beam(gb, toW(cx + s * 0.8, y0 + 31, cz), toW(cx + s * 4.5, y0 + 25, cz + 5), 0.5, 0x5a5048);
  for (const s of [-1, 1]) beam(gb, toW(cx + s * 0.5, y0 + 1, cz + R + 9), toW(cx + s * 0.5, y0 + 30, cz + R * 0.6), 0.14, 0x4a4c50);
  // The tap hole glows.
  win.surf = SURF.GLASS;
  win.at(toW(cx, 0, cz + R).x, p.y + 0.03, toW(cx, 0, cz + R).z, p.rot);
  win.box(0, y0 + 1.6, 0.1, 1.4, 1.2, 0.2, 0xff7a20);
  if (fx) {
    fx.glow.at(toW(cx, 0, cz + R).x, p.y + 0.03, toW(cx, 0, cz + R).z, p.rot);
    fx.glow.box(0, y0 + 1.6, 0.35, 0.8, 0.7, 0.1, 0xffa840);
    const q = toW(cx, 0, cz);
    fx.smoke.push({ x: q.x, y: q.y + y0 + 34, z: q.z, r: R * 0.45, kind: 'smoke' });
  }
}

function steelHall(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  shed(k, p, bp, full, bp.w > 24 && bp.d > 16);
  const r = stream(bp.seed, TOWN_SALT + 1);
  const { gb } = k;
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  const { w, d } = bp;
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  if (w >= 22 && d >= 18 && r() < 0.4) blastFurnace(k, p, bp, r);
  else if (r() < 0.5) {
    const hx = (r() < 0.5 ? -1 : 1) * (w / 2 - 2);
    const q = toWorld(p.x, p.z, p.rot, bp.lx + hx, bp.lz - d * 0.3);
    chimney(k, hx, -d * 0.3, bp.h, 1.7, rnd(r, 28, 52), r, { x: q.x, y: p.y + 0.03 + bp.h, z: q.z });
  }
  // A pipe gallery along the back wall, and an overhead-crane runway stub out of the gable.
  if (full) {
    gb.surf = SURF.STEEL;
    gb.at(c.x, p.y + 0.03, c.z, p.rot);
    for (const sx of [-1, 1]) gb.box(sx * (w / 2 + 0.3), bp.h - 1.0, 0, 0.5, 0.5, d + 3.2, 0x6a5a4a);
  }
}

// ------------------------------------------------------------------ tank farm

function tankFarm(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  const { gb } = k;
  const r = stream(bp.seed, TOWN_SALT + 2);
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  const { w, d } = bp;
  // A bund wall round the plot, and one or two tanks inside it.
  gb.surf = SURF.CONCRETE;
  const bh = 1.1;
  gb.box(0, bh / 2, d / 2 - 0.25, w, bh, 0.5, 0x8a8a84, 0x9a9a94);
  gb.box(0, bh / 2, -d / 2 + 0.25, w, bh, 0.5, 0x8a8a84, 0x9a9a94);
  gb.box(w / 2 - 0.25, bh / 2, 0, 0.5, bh, d - 1, 0x8a8a84, 0x9a9a94);
  gb.box(-w / 2 + 0.25, bh / 2, 0, 0.5, bh, d - 1, 0x8a8a84, 0x9a9a94);
  gb.surf = SURF.GRAIN;
  gb.box(0, 0.04, 0, w - 1, 0.08, d - 1, 0x4a463e);
  const D = Math.min(Math.min(w, d) - 3, 20);
  if (D < 5) return;
  const two = w > D * 2.1 + 3;
  const tanks = two ? [-w * 0.25, w * 0.25] : [0];
  const tankH = rnd(r, 8, 14);
  const hex = pick(r, [0xc8c8c4, 0xb8bcc0, 0xd8d4c8, 0x9aa4a8, 0xb4402a]);
  for (const tx of tanks) {
    const R = Math.min(D, two ? w * 0.4 : D) / 2;
    gb.surf = SURF.METAL;
    frustum(gb, tx, 0, R, R, 0.1, tankH, hex, 18);
    gb.surf = SURF.STEEL;
    // Horizontal weld seams and a wind girder at the top.
    for (let y = 2.4; y < tankH; y += 2.4) frustum(gb, tx, 0, R + 0.03, R + 0.03, y, y + 0.1, mul(hex, 0.7), 18);
    frustum(gb, tx, 0, R + 0.5, R + 0.5, tankH - 0.7, tankH - 0.5, 0x6a6e72, 18);
    // The roof: a shallow cone with a vent.
    gb.surf = SURF.METAL;
    frustum(gb, tx, 0, R + 0.1, 0.4, tankH, tankH + R * 0.12, mul(hex, 0.8), 18, mul(hex, 0.75));
    gb.cylinder(tx + R * 0.25, 0, 0.35, tankH + R * 0.1, tankH + 1.1, 0x6a6e72, 0.3, 0x5a5e62, 6);
    // A spiral stair up the side, a pipe and a valve at the foot.
    if (full) {
      gb.surf = SURF.STEEL;
      const steps = 22;
      for (let s = 0; s < steps; s++) {
        const a = -1.0 + (s / steps) * 3.6;
        const y = 0.3 + (s / steps) * (tankH - 0.6);
        gb.box(tx + Math.cos(a + 1.5) * (R + 0.45), y, Math.sin(a + 1.5) * (R + 0.45), 0.9, 0.1, 0.5, 0x7a7e82);
      }
      gb.cylinder(tx - R * 0.6, d / 2 - 0.9, 0.2, 0.2, 1.3, 0x3a5a8a, 0, 0, 8);
      gb.box(tx, 0.8, R + 0.6, 0.35, 0.35, 2.5, 0x8a8a8e);
    }
  }
  // Steam from a vent now and then.
  if (fx && full && r() < 0.18 && fx.smoke.length < 5) fx.smoke.push({ x: c.x, y: p.y + tankH + 3, z: c.z, r: 0.5, kind: 'steam' });
  // The flare stack on one in several: a slim tower and a lit flame.
  if (r() < 0.16 && w > 18) {
    const fxp = w / 2 - 2;
    gb.surf = SURF.STEEL;
    frustum(gb, fxp, -d / 2 + 2, 0.5, 0.3, 0, 42, 0x8a8a8e, 8);
    for (let y = 4; y < 42; y += 5) frustum(gb, fxp, -d / 2 + 2, 0.55, 0.55, y, y + 0.1, 0x4a4c50, 8);
    if (fx) {
      const q = toWorld(c.x, c.z, p.rot, fxp, -d / 2 + 2);
      fx.glow.at(q.x, p.y + 42, q.z, 0);
      fx.glow.surf = SURF.GRAIN;
      fx.glow.cylinder(0, 0, 0.45, 0.3, 1.2, 0xff8a20, 2.6, 0xffd060, 6);
      fx.smoke.push({ x: q.x, y: p.y + 45, z: q.z, r: 0.5, kind: 'flare' });
      if (k.night) k.win.box(q.x, p.y + 42.6, q.z, 1.0, 1.0, 1.0, 0xff9a30);
    }
  }
}

// ------------------------------------------------------------------ gas station and the fish market

function shop(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  const { gb, win, night } = k;
  const r = stream(bp.seed, TOWN_SALT + 3);
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  win.at(c.x, p.y + 0.03, c.z, p.rot);
  const { w, d } = bp;
  const h = Math.min(bp.h, 4.2);
  const brand = pick(r, [0xd0302a, 0x2a6ab0, 0x2a8a4a, 0xe0a020]);
  gb.surf = SURF.PLASTER;
  gb.box(0, h / 2, 0, w, h, d, 0xd8d6cc);
  gb.surf = SURF.CONCRETE;
  gb.box(0, h + 0.2, 0, w + 0.3, 0.4, d + 0.3, 0x8a8a8c, 0x6a6c6e);
  gb.box(0, h - 0.5, d / 2 + 0.06, w + 0.1, 0.9, 0.06, brand);
  if (!full) return;
  win.surf = SURF.GLASS;
  win.quad([-w / 2 + 0.6, 0.4, d / 2 + 0.05], [w / 2 - 0.6, 0.4, d / 2 + 0.05], [w / 2 - 0.6, h - 1.2, d / 2 + 0.05], [-w / 2 + 0.6, h - 1.2, d / 2 + 0.05], night ? 0xfff0c0 : 0x3a4c58);
  // A lit board on the roof and a canopy over the door.
  win.box(0, h + 1.0, d / 2 - 0.5, Math.min(5, w * 0.6), 1.0, 0.2, night ? 0xfff0c0 : brand);
  gb.surf = SURF.METAL;
  gb.box(0, 2.9, d / 2 + 0.9, w * 0.5, 0.15, 1.8, 0x8a8e92);
  weather(gb, r, w, h, d / 2 + 0.03, 0, 0.15, 0.3);
}

function fishHall(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  const { gb, win, night } = k;
  const r = stream(bp.seed, TOWN_SALT + 4);
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  win.at(c.x, p.y + 0.03, c.z, p.rot);
  const { w, d } = bp;
  const h = Math.max(5, Math.min(bp.h, 7));
  // Solid at the back and ends (the footprint is a collider), an open arcade at the front.
  gb.surf = SURF.BRICK;
  gb.box(0, h / 2, 0, w, h, d, 0x6a7a84);
  gb.surf = SURF.CONCRETE;
  gb.box(0, 0.3, 0, w + 0.1, 0.6, d + 0.1, 0x6a6862);
  gb.surf = SURF.METAL;
  gb.roof(w, d, h, 0.18, 0.5, 0x6a7a74, 0x6a7a84);
  if (!full) return;
  // The front: arches over dark openings, with stalls and boxes of ice in front.
  const n = Math.max(2, Math.floor(w / 5));
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n - 0.5) * (w - 1);
    gb.surf = SURF.GRAIN;
    gb.box(x, 2.2, d / 2 + 0.04, 3.2, 4.0, 0.08, 0x14161a);
    win.surf = SURF.GLASS;
    if (night) win.box(x, 3.6, d / 2 + 0.1, 2.6, 0.12, 0.1, 0xfff0c8);
    gb.surf = SURF.CONCRETE;
    gb.box(x, 4.3, d / 2 + 0.1, 3.8, 0.35, 0.2, 0x9a968c);
    // Stall: a table with crates and a striped awning.
    gb.surf = SURF.TIMBER;
    gb.box(x, 0.45, d / 2 + 1.0, 2.6, 0.9, 0.9, 0x8a6a44);
    gb.surf = SURF.METAL;
    gb.box(x - 0.6, 1.0, d / 2 + 1.0, 0.8, 0.3, 0.5, 0xe8f0f4);
    gb.box(x + 0.6, 1.0, d / 2 + 1.0, 0.8, 0.3, 0.5, pick(r, [0x3a7ab0, 0xe8f0f4]));
    gb.surf = SURF.PLASTER;
    gb.box(x, 2.7, d / 2 + 1.0, 2.8, 0.1, 1.3, i % 2 ? 0xe8e8e0 : 0x2a6a9a);
  }
  // A fish sign: a lit blue panel with a pale fish shape.
  win.surf = SURF.GLASS;
  win.box(0, h + 0.6, d / 2 - 0.1, Math.min(8, w * 0.5), 1.1, 0.2, night ? 0x60c0ff : 0x3a6a9a);
  win.quad([-1.2, h + 0.3, d / 2 + 0.05], [1.0, h + 0.3, d / 2 + 0.05], [1.5, h + 0.6, d / 2 + 0.05], [1.0, h + 0.9, d / 2 + 0.05], 0xe8f0f4);
  win.quad([-1.2, h + 0.3, d / 2 + 0.05], [1.0, h + 0.9, d / 2 + 0.05], [-1.0, h + 0.6, d / 2 + 0.05], [-1.2, h + 0.9, d / 2 + 0.05], 0xe8f0f4);
  weather(gb, r, w, h, d / 2 + 0.03, 0, 0.3, 0.4);
}

// ------------------------------------------------------------------ the building hook

function building(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  const dist = p.district;
  const small = bp.w < 14;
  switch (dist) {
    case 'estate':
      return terrace(k, p, bp, full);
    case 'tankfarm':
      return tankFarm(k, p, bp, full);
    case 'steelworks':
      return small ? shed(k, p, bp, full) : steelHall(k, p, bp, full);
    case 'gasstation':
      return small || bp.w < 20 ? shop(k, p, bp, full) : shed(k, p, bp, full);
    case 'fishmarket':
      return small ? shed(k, p, bp, full) : fishHall(k, p, bp, full);
    case 'warehouses':
    case 'containers':
    case 'quay':
    case 'drydock':
    case 'railyard':
    case 'scrapyard':
      return small ? workshop(k, p, bp, full) : shed(k, p, bp, full);
  }
  // The fringe and everything else: houses for the workers when small, sheds when big.
  if (bp.w < 13 && bp.h > 4) return terrace(k, p, bp, full);
  if (bp.w >= 16) return shed(k, p, bp, full);
  workshop(k, p, bp, full);
}

/** A small workshop or a hut: the kit's own building, then rust and paint over its front. */
function workshop(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  DEFAULT_HOOKS.building(k, p, bp, full);
  if (!full) return;
  const r = stream(bp.seed, TOWN_SALT + 5);
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  k.gb.at(c.x, p.y + 0.03, c.z, p.rot);
  weather(k.gb, r, bp.w, bp.h, bp.d / 2 + 0.12, 0, 0.35, 0.6);
}

// ------------------------------------------------------------------ props

/** A long cylinder lying along local x (a tank wagon, a pipe). */
function hcyl(gb: GB, len: number, r: number, y: number, z: number, hex: number, seg = 10): void {
  for (let s = 0; s < seg; s++) {
    const a0 = (s / seg) * Math.PI * 2;
    const a1 = ((s + 1) / seg) * Math.PI * 2;
    const shade = 0.78 + 0.22 * Math.sin(a0 + 1.0);
    gb.quad([-len / 2, y + Math.sin(a0) * r, z + Math.cos(a0) * r], [len / 2, y + Math.sin(a0) * r, z + Math.cos(a0) * r], [len / 2, y + Math.sin(a1) * r, z + Math.cos(a1) * r], [-len / 2, y + Math.sin(a1) * r, z + Math.cos(a1) * r], hex, shade);
  }
}

function weeds(k: Kit, r: () => number, w: number, d: number, n: number, birch: number): void {
  const { gb } = k;
  gb.surf = SURF.GRAIN;
  for (let i = 0; i < n; i++) {
    const x = (r() - 0.5) * w;
    const z = (r() - 0.5) * d;
    const hh = 0.3 + r() * 0.5;
    const g = [0x5a7a30, 0x6a8a38, 0x7a8a40, 0x8a8a48][Math.floor(r() * 4)];
    gb.tri([x - 0.25, 0, z], [x + 0.25, 0, z], [x + (r() - 0.5) * 0.3, hh, z + (r() - 0.5) * 0.3], g);
    gb.tri([x, 0, z - 0.25], [x, 0, z + 0.25], [x + (r() - 0.5) * 0.3, hh, z], mul(g, 0.9));
  }
  // Birch saplings pushing up through the concrete: pale stem, a few leaf tufts.
  for (let i = 0; i < birch; i++) {
    const x = (r() - 0.5) * (w - 1);
    const z = (r() - 0.5) * (d - 1);
    const hh = 2 + r() * 2.2;
    gb.surf = SURF.PLASTER;
    gb.box(x, hh / 2, z, 0.07, hh, 0.07, 0xe0dcd2);
    gb.surf = SURF.GRAIN;
    gb.cylinder(x, z, 0.5 + r() * 0.3, hh * 0.55, hh * 0.9, 0x8aa040, hh * 0.25, 0x9ab050, 5);
  }
}

function prop(k: Kit, p: Plot, q: PropPart): void {
  const { gb, metal, win, night } = k;
  const r = stream(q.seed, TOWN_SALT + 6);
  const c = toWorld(p.x, p.z, p.rot, q.lx, q.lz);
  const dist = p.district;
  const at = () => {
    gb.at(c.x, p.y + 0.03, c.z, p.rot);
    metal.at(c.x, p.y + 0.03, c.z, p.rot);
    win.at(c.x, p.y + 0.03, c.z, p.rot);
  };
  switch (q.kind) {
    case 'pile': {
      at();
      if (dist === 'steelworks') {
        // A slag heap: dark and crusted, with a red-hot seam showing at night.
        gb.surf = SURF.GRAIN;
        for (let i = 0; i < 4; i++) gb.cylinder((r() - 0.5) * q.w * 0.4, (r() - 0.5) * q.d * 0.4, q.w * (0.3 + r() * 0.14), 0, 0.3, mul(0x3a3634, 0.8 + r() * 0.5), q.h * (0.5 + r() * 0.6), mul(0x2e2a28, 0.8 + r() * 0.4), 7);
        if (fx) {
          fx.glow.at(c.x, p.y + 0.03, c.z, p.rot);
          fx.glow.surf = SURF.GRAIN;
          for (let i = 0; i < 2; i++) fx.glow.quad([-0.8 + i, q.h * 0.55, q.d * 0.1], [0.8 + i, q.h * 0.6, q.d * 0.1], [0.5 + i, q.h * 0.3, q.d * 0.3], [-0.4 + i, q.h * 0.3, q.d * 0.3], 0xff6a1a);
        }
        break;
      }
      if (dist === 'scrapyard') {
        // A heap of scrap: bent plates, cut beams, a car or two.
        gb.surf = SURF.METAL;
        const n = 10 + Math.floor(q.w * 1.2);
        for (let i = 0; i < n; i++) {
          const x = (r() - 0.5) * q.w * 0.8;
          const z = (r() - 0.5) * q.d * 0.8;
          const hh = (1 - Math.max(Math.abs(x) / (q.w * 0.5), Math.abs(z) / (q.d * 0.5))) * q.h;
          const col = r() < 0.5 ? mul(RUST[Math.floor(r() * RUST.length)], 0.8 + r() * 0.5) : pick(r, [0x7a8288, 0x5a5e62, 0x6a4a3a, 0xa09a8a]);
          gb.at(c.x + x * Math.cos(p.rot) + z * Math.sin(p.rot), p.y + 0.03, c.z - x * Math.sin(p.rot) + z * Math.cos(p.rot), p.rot + r() * 3);
          gb.box(0, Math.max(0.3, hh) * 0.6, 0, 0.8 + r() * 1.8, 0.3 + r() * 0.9, 0.5 + r() * 1.4, col);
        }
        // Wrecked cars on top: coloured boxes with the glass gone.
        for (let i = 0; i < 2; i++) {
          const x = (r() - 0.5) * q.w * 0.4;
          const z = (r() - 0.5) * q.d * 0.4;
          gb.at(c.x + x * Math.cos(p.rot) + z * Math.sin(p.rot), p.y + 0.03 + q.h * 0.35, c.z - x * Math.sin(p.rot) + z * Math.cos(p.rot), p.rot + r() * 3);
          const body = pick(r, [0x8a2a22, 0x2a4a7a, 0xa8a8a0, 0x4a4a4e, 0xb09030]);
          gb.box(0, 0.5, 0, 1.8, 0.7, 4.2, body);
          gb.box(0, 1.1, -0.2, 1.6, 0.5, 2.2, mul(body, 0.9));
          gb.surf = SURF.GRAIN;
          gb.box(0, 1.15, -0.2, 1.62, 0.3, 2.0, 0x0e0e10);
          gb.surf = SURF.METAL;
        }
        break;
      }
      DEFAULT_HOOKS.prop(k, p, q);
      weeds(k, r, q.w, q.d, 6, 0);
      break;
    }
    case 'container': {
      if (dist === 'scrapyard') {
        // Crushed cubes, stacked: a pressed car is a rusty bale with a bit of colour in it.
        at();
        gb.surf = SURF.METAL;
        const stack = Math.max(1, Math.round(q.h / 1.3));
        for (let s = 0; s < stack; s++)
          for (let i = 0; i < Math.max(1, Math.floor(q.w / 1.4)); i++) {
            const col = r() < 0.5 ? mul(RUST[Math.floor(r() * RUST.length)], 0.7 + r() * 0.5) : mul(pick(r, [0x8a2a22, 0x2a4a7a, 0x7a8288, 0x6a6a3a]), 0.7);
            gb.box(-q.w / 2 + 0.7 + i * 1.4, 0.65 + s * 1.3, (r() - 0.5) * 0.2, 1.3, 1.3, Math.min(1.6, q.d), col);
          }
        break;
      }
      DEFAULT_HOOKS.prop(k, p, q);
      if (dist === 'containers' || dist === 'quay') {
        // Door ends: dark lock bars on the short faces.
        at();
        gb.surf = SURF.STEEL;
        const units = Math.max(1, Math.round(q.h / 2.6));
        const long = q.w >= q.d;
        for (let u = 0; u < units; u++) for (const sx of [-0.12, 0.12]) {
          if (long) gb.box(q.w / 2 + 0.03, 1.3 + u * 2.6, sx * q.d, 0.04, 2.3, 0.06, 0x3a3c40);
          else gb.box(sx * q.w, 1.3 + u * 2.6, q.d / 2 + 0.03, 0.06, 2.3, 0.04, 0x3a3c40);
        }
      }
      break;
    }
    case 'tank': {
      // A silo or process vessel: taller, with a cone top, a ladder in a cage and a pipe.
      at();
      const R = q.w / 2;
      const hex = pick(r, [0xb4b8bc, 0xc8c4b8, 0x9aa4a8, 0xa87a50]);
      metal.surf = SURF.METAL;
      metal.cylinder(0, 0, R, 0, q.h, hex, R * 0.5, mul(hex, 0.85), 12);
      gb.surf = SURF.STEEL;
      for (let y = 1.6; y < q.h; y += 1.8) gb.cylinder(0, 0, R + 0.04, y, y + 0.1, mul(hex, 0.7), 0, 0, 12);
      gb.box(R + 0.1, q.h / 2, 0, 0.1, q.h, 0.5, 0x4a4c50);
      for (let y = 1; y < q.h; y += 0.4) gb.box(R + 0.1, y, 0, 0.06, 0.04, 0.46, 0x4a4c50);
      gb.surf = SURF.GRAIN;
      if (dist === 'steelworks' && fx && fx.smoke.length < 5 && r() < 0.25) fx.smoke.push({ x: c.x, y: p.y + q.h + R * 0.5 + 0.4, z: c.z, r: 0.35, kind: 'steam' });
      break;
    }
    case 'pump': {
      at();
      const long = q.w;
      // The island, the pumps on it, and the canopy over all with pillars at its four corners.
      gb.surf = SURF.CONCRETE;
      gb.box(0, 0.15, 0, long, 0.3, q.d, 0x8a8a86);
      gb.surf = SURF.METAL;
      const brand = pick(r, [0xd0302a, 0x2a6ab0, 0x2a8a4a, 0xe0a020]);
      for (const sx of [-1.6, 1.6]) {
        gb.box(sx, 1.2, 0, 0.55, 1.8, 0.45, 0xe8e8e0);
        gb.box(sx, 1.95, 0, 0.58, 0.35, 0.48, brand);
        win.surf = SURF.GLASS;
        win.box(sx, 1.4, 0.24, 0.35, 0.3, 0.03, night ? 0xb0ffd0 : 0x6a8a7a);
      }
      const cw = long + 3.2;
      const cd = q.d + 4.4;
      const ch = 5.0;
      gb.surf = SURF.STEEL;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box(sx * (cw / 2 - 0.5), ch / 2, sz * (cd / 2 - 0.5), 0.4, ch, 0.4, 0xd8d6d0);
      gb.surf = SURF.METAL;
      gb.box(0, ch + 0.25, 0, cw, 0.5, cd, 0xe8e6e0, 0xc8c6c0);
      gb.box(0, ch + 0.3, cd / 2 + 0.03, cw, 0.6, 0.08, brand);
      gb.box(0, ch + 0.3, -cd / 2 - 0.03, cw, 0.6, 0.08, brand);
      // Underside lit at night.
      win.surf = SURF.GLASS;
      win.box(0, ch - 0.02, 0, cw - 0.6, 0.04, cd - 0.6, night ? 0xfff4d0 : 0xb8b8b0);
      break;
    }
    case 'sign': {
      at();
      // A tall pole sign: two steel legs and a lit panel on top.
      gb.surf = SURF.STEEL;
      gb.box(0, q.h / 2, 0, 0.45, q.h, 0.45, 0x5a5c60);
      const brand = pick(r, [0xd0302a, 0x2a6ab0, 0x2a8a4a, 0xe0a020]);
      win.surf = SURF.GLASS;
      win.box(0, q.h - 0.9, 0, 3.4, 2.0, 0.35, night ? mul(brand, 1.5) : mul(brand, 1.0));
      win.box(0, q.h - 0.9, 0.2, 2.6, 1.2, 0.05, night ? 0xfff6d0 : 0xe8e0c8);
      win.box(0, q.h - 2.4, 0, 2.4, 0.8, 0.3, night ? 0xffe090 : 0x90805a);
      break;
    }
    case 'crane': {
      // A magnet crane: lattice mast, cab, a long jib, a counterweight and the magnet on its cable.
      at();
      gb.surf = SURF.STEEL;
      const H = q.h;
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) gb.box(sx * 0.9, H / 2, sz * 0.9, 0.2, H, 0.2, 0xd0a020);
      for (let y = 0; y < H - 1; y += 2) for (const sg of [-1, 1]) bar(gb, -0.9, y, 0.9, y + 2, sg * 0.9, 0.1, 0xb08a1c);
      // The cab and jib turn on the mast (a `Swing` of its own, in the crane's frame about its axis).
      const sw = new GB();
      sw.at(0, 0, 0, 0);
      sw.surf = SURF.METAL;
      sw.box(0, H + 1.0, 0, 2.6, 2.0, 2.6, 0xd0a020);
      sw.surf = SURF.GLASS;
      sw.box(0, H + 1.2, 1.32, 1.5, 0.9, 0.05, night ? 0xffd27a : 0x28323e);
      sw.surf = SURF.STEEL;
      const jl = 14;
      sw.box(jl / 2 + 1, H + 2.0, 0, jl, 0.35, 0.5, 0xc09a1c);
      sw.box(jl / 2 + 1, H + 2.7, 0, jl, 0.12, 0.12, 0xb08a1c);
      for (let x = 1; x < jl; x += 2) bar(sw, x, H + 2.0, x + 2, H + 2.7, 0, 0.09, 0xb08a1c);
      sw.box(-3, H + 1.8, 0, 3.6, 1.2, 1.4, 0x6a6e72);
      // The magnet hangs on its cable over the heap.
      sw.box(jl - 1, H - 3.5, 0, 0.05, 11, 0.05, 0x2a2a2e);
      sw.cylinder(jl - 1, 0, 1.15, H - 9.2, H - 8.6, 0x3a3c40, 0, 0, 10);
      sw.cylinder(jl - 1, 0, 0.8, H - 8.6, H - 8.1, 0x6a6e72, 0.3, 0x5a5e62, 8);
      if (fx) fx.swing.push({ x: c.x, y: p.y + 0.03, z: c.z, rot: p.rot, amp: 0.5 + r() * 0.5, period: 50 + r() * 40, phase: r() * 6.28, gb: sw });
      break;
    }
    case 'wagon': {
      at();
      const L = q.w;
      // A siding under it: two rails and sleepers along the length, plus a stub of track either end.
      gb.surf = SURF.TIMBER;
      for (let x = -L / 2 - 1.5; x < L / 2 + 1.5; x += 0.8) gb.box(x, 0.06, 0, 0.24, 0.12, 2.4, 0x4a3a2c);
      gb.surf = SURF.STEEL;
      for (const z of [-0.72, 0.72]) gb.box(0, 0.2, z, L + 3, 0.12, 0.1, 0x7a6a5a);
      // Bogies, then the body by type.
      gb.surf = SURF.METAL;
      for (const x of [-L / 2 + 1.6, L / 2 - 1.6]) {
        gb.box(x, 0.65, 0, 2.4, 0.3, 2.3, 0x2a2a2e);
        for (const sx of [-0.9, 0.9]) gb.box(x + sx, 0.45, 0, 0.8, 0.8, 2.5, 0x1a1a1c);
      }
      const t = Math.floor(r() * 4);
      const col = pick(r, [0x6a3a2a, 0x3a4a5a, 0x4a4a3a, 0x7a2a22, 0x5a5a5e, 0x3a5a3a]);
      if (t === 0) {
        // Tanker.
        hcyl(gb, L - 0.8, 1.2, 2.3, 0, pick(r, [0x2a2a2e, 0xc8c8c4, 0x6a3a2a]), 12);
        gb.box(0, 3.65, 0, 1.2, 0.3, 0.6, 0x4a4c50);
      } else if (t === 1) {
        // Open hopper with a load.
        gb.box(0, 1.9, 0, L - 0.4, 2.2, 2.8, col);
        gb.surf = SURF.GRAIN;
        gb.box(0, 3.1, 0, L - 1.2, 0.2, 2.2, 0x3a3030);
      } else {
        // Boxcar with a sliding door and ribs.
        gb.box(0, 2.35, 0, L - 0.4, 3.4, 2.9, col);
        gb.box(0, 4.1, 0, L - 0.4, 0.15, 3.1, mul(col, 0.8));
        gb.surf = SURF.STEEL;
        gb.box(0, 2.0, 1.48, 2.2, 2.6, 0.1, mul(col, 1.3));
        for (let x = -L / 2 + 1; x < L / 2 - 0.5; x += 1.4) gb.box(x, 2.35, 1.46, 0.08, 3.3, 0.06, mul(col, 0.7));
      }
      break;
    }
    case 'hull': {
      at();
      hullShape(gb, q.w, q.d, q.h, 0, 0.8, 0x8a2a22, 0x1e2a3a, 0xc8c8c4);
      // Keel blocks and scaffolding along the side.
      gb.surf = SURF.TIMBER;
      for (let x = -q.w / 2 + 3; x < q.w / 2 - 2; x += 5) gb.box(x, 0.4, 0, 0.8, 0.8, 1.2, 0x7a5a38);
      gb.surf = SURF.STEEL;
      for (let x = -q.w / 3; x < q.w / 3; x += 4) {
        gb.box(x, 4, q.d / 2 + 1.2, 0.12, 8, 0.12, 0x6a6e72);
        gb.box(x, 3.5, q.d / 2 + 0.7, 4, 0.1, 1.1, 0x8a6a44);
      }
      break;
    }
    case 'rubble': {
      DEFAULT_HOOKS.prop(k, p, q);
      at();
      weeds(k, r, q.w + 2, q.d + 2, 8, r() < 0.5 ? 1 : 0);
      break;
    }
    default:
      DEFAULT_HOOKS.prop(k, p, q);
  }
}

/**
 * A hull lofted from stations along x (the bow at +x): flat bottom, flared
 * sides, a pointed bow and a blunt stern, bottom paint under the waterline.
 * `y0` is the keel. Draws into `gb` in its local frame (centred on the origin).
 */
export function hullShape(gb: GB, L: number, B: number, H: number, y0: number, waterline: number, bottom: number, topside: number, deck: number): void {
  const N = 12;
  const half = (t: number) => {
    // 0 stern .. 1 bow: full amidships, pinched at the bow, a flat transom aft.
    if (t > 0.72) {
      const u = (t - 0.72) / 0.28;
      return (B / 2) * Math.max(0.04, 1 - u * u);
    }
    return (B / 2) * (0.9 + 0.1 * Math.min(1, t / 0.15));
  };
  const rise = (t: number) => (t > 0.85 ? (t - 0.85) * 1.5 : 0);
  gb.surf = SURF.METAL;
  for (let s = 0; s < N; s++) {
    const t0 = s / N;
    const t1 = (s + 1) / N;
    const x0 = (t0 - 0.5) * L;
    const x1 = (t1 - 0.5) * L;
    const w0 = half(t0);
    const w1 = half(t1);
    const top0 = y0 + H + rise(t0);
    const top1 = y0 + H + rise(t1);
    const wl = y0 + waterline;
    for (const sd of [-1, 1]) {
      // Side: bottom paint to the waterline, then the black topside.
      gb.quad([x0, y0 + 0.5, sd * w0 * 0.7], [x1, y0 + 0.5, sd * w1 * 0.7], [x1, wl, sd * w1], [x0, wl, sd * w0], bottom, sd > 0 ? 0.95 : 0.8);
      gb.quad([x0, wl, sd * w0], [x1, wl, sd * w1], [x1, top1, sd * w1], [x0, top0, sd * w0], topside, sd > 0 ? 1 : 0.85);
    }
    gb.quad([x0, y0 + 0.5, -w0 * 0.7], [x1, y0 + 0.5, -w1 * 0.7], [x1, y0 + 0.5, w1 * 0.7], [x0, y0 + 0.5, w0 * 0.7], bottom, 0.5);
    // Deck.
    gb.surf = SURF.CONCRETE;
    gb.quad([x0, top0, -w0], [x1, top1, -w1], [x1, top1, w1], [x0, top0, w0], deck);
    gb.surf = SURF.METAL;
  }
  // Stern plate.
  const w = half(0);
  gb.quad([-L / 2, y0 + 0.5, -w * 0.7], [-L / 2, y0 + 0.5, w * 0.7], [-L / 2, y0 + H, w], [-L / 2, y0 + H, -w], mul(topside, 0.9));
}

// ------------------------------------------------------------------ pads (stains, weeds, allotments)

function pad(k: Kit, p: Plot, lay: PlotLayout): void {
  DEFAULT_HOOKS.pad(k, p, lay);
  const r = stream(p.seed, TOWN_SALT + 7);
  const { gb } = k;
  gb.at(p.x, p.y, p.z, p.rot);
  if (p.kind === 'yard' || p.kind === 'compound' || p.kind === 'parking') {
    // Oil stains and tufts coming through the cracks.
    gb.surf = SURF.GRAIN;
    for (let i = 0; i < 3; i++) {
      const x = (r() - 0.5) * (p.w - 3);
      const z = (r() - 0.5) * (p.d - 3);
      const s = 0.8 + r() * 1.8;
      gb.quad([x - s, 0.045, z - s * 0.7], [x + s, 0.045, z - s * 0.6], [x + s * 0.8, 0.045, z + s * 0.8], [x - s * 0.9, 0.045, z + s * 0.6], 0x2a2a2c);
    }
    weeds(k, r, p.w - 1, p.d - 1, 5, p.density < 0.45 ? 1 : 0);
    gb.at(p.x, p.y, p.z, p.rot);
  }
  if (p.kind === 'garden' || (p.kind === 'empty' && p.density < 0.5 && r() < 0.5)) {
    // An allotment: raised beds, bean poles, a tin shed.
    gb.surf = SURF.GRAIN;
    const beds = Math.max(2, Math.floor((p.w - 3) / 2.2));
    for (let i = 0; i < beds; i++) {
      const x = ((i + 0.5) / beds - 0.5) * (p.w - 3);
      gb.box(x, 0.12, -p.d * 0.05, 1.2, 0.24, Math.min(7, p.d - 6), mul(k.b.fieldColor, 0.8 + r() * 0.3));
      if (i % 2) for (let z = -2; z <= 2; z += 1) gb.box(x, 0.8, z * 0.9, 0.04, 1.4, 0.04, 0x8a6a44);
    }
    gb.surf = SURF.METAL;
    gb.box(p.w / 2 - 2, 1.0, -p.d / 2 + 2, 2.2, 2.0, 1.8, pick(r, SHEET));
    gb.surf = SURF.CONCRETE;
    gb.box(p.w / 2 - 2, 2.1, -p.d / 2 + 2, 2.4, 0.16, 2.0, 0x6a6e72);
  }
}

// ------------------------------------------------------------------ poles and links

function pole(k: Kit, pl: { x: number; y: number; z: number; i: number; side: 1 | -1 }): void {
  DEFAULT_HOOKS.pole(k, pl as unknown as Pole);
  // The head is a sodium lamp: bigger and orange at night.
  if (!k.night) return;
  const { win, road } = k;
  const rx = road.dzs[pl.i] * pl.side;
  const rz = -road.dxs[pl.i] * pl.side;
  const yaw = Math.atan2(rx, rz);
  win.at(pl.x, pl.y, pl.z, yaw);
  win.surf = SURF.GLASS;
  win.box(0, 6.5, 1.55, 0.55, 0.12, 0.9, 0xffa23a);
  win.box(0, 6.35, 1.55, 0.3, 0.1, 0.5, 0xffd080);
}

/** A pipe rack: bundles of lagged pipes on steel bents, with an expansion loop where they cross. */
function rack(k: Kit, l: Link): void {
  const { gb, metal } = k;
  const a: P3 = { x: l.a.x, y: l.a.y, z: l.a.z };
  const b: P3 = { x: l.b.x, y: l.b.y, z: l.b.z };
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const r = stream(Math.round(a.x * 7) ^ Math.round(a.z * 13), TOWN_SALT + 8);
  const cols = [0x8a8a8e, 0xb08a30, 0x6a8a9a, 0xa04a30, 0xc8c8c4];
  const n = 3 + (l.over !== undefined ? 1 : 0);
  metal.surf = SURF.METAL;
  const loopAt = l.over !== undefined ? 0 : 0.5;
  for (let i = 0; i < n; i++) {
    const o = (i - (n - 1) / 2) * 0.62;
    const lift = (i % 2) * 0.55;
    const P = (t: number, up: number): P3 => ({ x: a.x + dx * t + nx * o, y: a.y + (b.y - a.y) * t + 0.3 + lift + up, z: a.z + dz * t + nz * o });
    const col = cols[(Math.floor(r() * 5) + i) % 5];
    if (len > 18 && r() < 0.5) {
      // An expansion loop: the pipe goes up, across and down again.
      const t0 = 0.4 + loopAt * 0.0;
      tube(metal, P(0, 0), P(t0, 0), 0.22, col);
      tube(metal, P(t0, 0), P(t0, 1.6), 0.22, col);
      tube(metal, P(t0, 1.6), P(t0 + 2.4 / len, 1.6), 0.22, col);
      tube(metal, P(t0 + 2.4 / len, 1.6), P(t0 + 2.4 / len, 0), 0.22, col);
      tube(metal, P(t0 + 2.4 / len, 0), P(1, 0), 0.22, col);
    } else tube(metal, P(0, 0), P(1, 0), 0.22 + (i % 2) * 0.06, col);
    // Lagging bands.
    gb.surf = SURF.STEEL;
    for (let q = 2; q < len - 1; q += 4) {
      const t = q / len;
      gb.box(a.x + dx * t + nx * o, a.y + (b.y - a.y) * t + 0.3 + lift, a.z + dz * t + nz * o, 0.5, 0.5, 0.5, 0x5a5e62);
    }
  }
  // Cross-members on every support, and a steel bent under each.
  gb.surf = SURF.STEEL;
  const half = k.halfNear;
  for (const s of linkSupports(l, k.road, half)) {
    const g = k.ground(s.x, s.z);
    gb.at(s.x, 0, s.z, Math.atan2(dx, dz));
    gb.box(0, (g + s.y) / 2 - 0.1, 0, 0.3, s.y - g + 0.4, 0.3, 0x5a5e62);
    gb.box(0, s.y - 0.1, 0, n * 0.7 + 0.8, 0.22, 0.3, 0x6a6e72);
  }
}

function link(k: Kit, l: Link): void {
  if (l.kind === 'pipe') return rack(k, l);
  DEFAULT_HOOKS.link(k, l);
  if (l.kind === 'gantry' && l.over !== undefined) {
    // Hazard stripes on the underside where it crosses the road, and a lamp.
    const dx = l.b.x - l.a.x;
    const dz = l.b.z - l.a.z;
    const len = Math.hypot(dx, dz) || 1;
    const { gb, win } = k;
    gb.at(0, 0, 0, 0);
    gb.surf = SURF.CONCRETE;
    const my = (t: number) => l.a.y + (l.b.y - l.a.y) * t;
    for (let i = 0; i < 6; i++) {
      const t = 0.3 + i * 0.08;
      gb.quadW([l.a.x + dx * t - dz / len * 1.1, my(t) - 0.03, l.a.z + dz * t + dx / len * 1.1], [l.a.x + dx * t + dz / len * 1.1, my(t) - 0.03, l.a.z + dz * t - dx / len * 1.1], [l.a.x + dx * (t + 0.04) + dz / len * 1.1, my(t + 0.04) - 0.03, l.a.z + dz * (t + 0.04) - dx / len * 1.1], [l.a.x + dx * (t + 0.04) - dz / len * 1.1, my(t + 0.04) - 0.03, l.a.z + dz * (t + 0.04) + dx / len * 1.1], i % 2 ? 0x22221f : SAFETY);
    }
    if (k.night) win.box(l.a.x + dx * 0.5, my(0.5) - 0.2, l.a.z + dz * 0.5, 0.5, 0.2, 0.5, 0xffd080);
  }
}

export function industryHooks(): Partial<TownHooks> {
  return { building, prop, pad, pole: pole as TownHooks['pole'], link };
}
