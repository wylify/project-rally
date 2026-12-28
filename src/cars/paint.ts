// Paints a car's skin into one texture: liveries, panel gaps, lamps, grilles,
// numbers, crew names and sponsor stickers. Every region is a planar view in
// car metres, so the painter and the mesh builder share the same mapping.

import * as THREE from 'three';
import { halfTextures } from '../textures';
import type { CarSpec, P2 } from './specs';
import { ARCH_R, WHEEL_Y, WHEEL_Z, cabinRange, roofLine, section } from './shape';
import type { Extents } from './shape';
import { hayateGaps } from './hayate';

export const ATLAS_W = 256;
export const ATLAS_H = 384;
/** Texels painted per atlas unit (768 × 1152: crisp, but still grainy up close).
 *  Half on ULTRA LOW (384 × 576, a quarter of the memory). */
const SCALE = 3;
const scale = () => (halfTextures() ? SCALE / 2 : SCALE);

/** Vertical extents (car y, metres) of the views. */
const SIDE_Y = { min: -0.45, max: 1.0 };
const END_Y = { min: -0.4, max: 0.65 };
/** Half-width (car x) covered by the top and end views. */
const HALF = 1.05;

export const RECT = {
  sideL: { x: 0, y: 0, w: 256, h: 88 },
  sideR: { x: 0, y: 88, w: 256, h: 88 },
  top: { x: 0, y: 176, w: 256, h: 128 },
  front: { x: 0, y: 304, w: 128, h: 52 },
  rear: { x: 128, y: 304, w: 128, h: 52 },
  screen: { x: 0, y: 358, w: 128, h: 10 },
  plate: { x: 132, y: 358, w: 52, h: 12 },
  flap: { x: 188, y: 358, w: 30, h: 24 },
  plateRear: { x: 132, y: 371, w: 52, h: 12 },
  white: { x: 236, y: 364, w: 8, h: 8 },
};

export type Region = 'sideL' | 'sideR' | 'top' | 'front' | 'rear';
export type ToPx = (a: number, b: number) => [number, number];

/** Car metres → atlas pixels for each view. Arguments are (z,y), (z,x) or (x,y). */
export function mapping(ext: Extents): Record<Region, ToPx> {
  const len = ext.zMax - ext.zMin;
  const sideY = (r: { y: number; h: number }, y: number) => r.y + ((SIDE_Y.max - y) / (SIDE_Y.max - SIDE_Y.min)) * r.h;
  const endY = (r: { y: number; h: number }, y: number) => r.y + ((END_Y.max - y) / (END_Y.max - END_Y.min)) * r.h;
  const clampZ = (z: number) => Math.min(ext.zMax, Math.max(ext.zMin, z));
  return {
    // Left side is seen with the nose to the left of the screen, right side the other way.
    sideL: (z, y) => [((ext.zMax - clampZ(z)) / len) * RECT.sideL.w, sideY(RECT.sideL, y)],
    sideR: (z, y) => [((clampZ(z) - ext.zMin) / len) * RECT.sideR.w, sideY(RECT.sideR, y)],
    top: (z, x) => [((clampZ(z) - ext.zMin) / len) * RECT.top.w, RECT.top.y + ((HALF - x) / (2 * HALF)) * RECT.top.h],
    front: (x, y) => [RECT.front.x + ((x + HALF) / (2 * HALF)) * RECT.front.w, endY(RECT.front, y)],
    rear: (x, y) => [RECT.rear.x + ((HALF - x) / (2 * HALF)) * RECT.rear.w, endY(RECT.rear, y)],
  };
}

const css = (hex: number) => '#' + hex.toString(16).padStart(6, '0');
const FONT = '"Arial Black", Impact, Arial, sans-serif';
const DARK = '#121216';
const GOLD = 0xc9a24a;
/** Where the side stripes and the nose's meet. */
const NOSE_LINE = -0.06;
const PAPER = '#f4f2ea';
const isLight = (hex: number) => new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }).l > 0.55;

type Ctx = CanvasRenderingContext2D;
type Box = { x: number; y: number; w: number; h: number };

function path(ctx: Ctx, to: ToPx, pts: P2[]): void {
  ctx.beginPath();
  pts.forEach(([a, b], i) => {
    const [x, y] = to(a, b);
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
}

/** When set, livery shapes get a thin keyline round them, like cut vinyl. */
let keyline: string | null = null;

function poly(ctx: Ctx, to: ToPx, pts: P2[], fill: string | CanvasGradient): void {
  path(ctx, to, pts);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (keyline) {
    ctx.strokeStyle = keyline;
    ctx.lineWidth = 0.45;
    ctx.stroke();
  }
}

function line(ctx: Ctx, to: ToPx, pts: P2[], colour: string, width = 0.5, close = false): void {
  path(ctx, to, pts);
  if (close) ctx.closePath();
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.stroke();
}

function rect(ctx: Ctx, to: ToPx, a0: number, b0: number, a1: number, b1: number, colour: string): void {
  poly(ctx, to, [[a0, b0], [a1, b0], [a1, b1], [a0, b1]], colour);
}

function dot(ctx: Ctx, x: number, y: number, r: number, colour: string | CanvasGradient): void {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Upright text centred on a car-space point, squeezed to `maxPx` wide. */
function text(ctx: Ctx, to: ToPx, a: number, b: number, str: string, size: number, colour: string, maxPx: number, italic = false): void {
  const [x, y] = to(a, b);
  label(ctx, x, y, str, size, colour, maxPx, 0, italic);
}

/** Text in atlas coordinates, optionally turned. */
function label(ctx: Ctx, x: number, y: number, str: string, size: number, colour: string, max: number, angle = 0, italic = true): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = colour;
  ctx.font = `${italic ? 'italic ' : ''}900 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(str, 0, 0.3, max);
  ctx.restore();
}

function clipped(ctx: Ctx, r: Box, draw: () => void): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  draw();
  ctx.restore();
}

// ------------------------------------------------------------------ liveries

const samples = (z0: number, z1: number, f: (z: number) => number, n = 24): P2[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const z = z0 + ((z1 - z0) * i) / n;
    return [z, f(z)];
  });

/** A band between two curves along the flank. */
const band = (ctx: Ctx, to: ToPx, z0: number, z1: number, lo: (z: number) => number, hi: (z: number) => number, colour: number) =>
  poly(ctx, to, [...samples(z0, z1, lo), ...samples(z0, z1, hi).reverse()], css(colour));

function sideLivery(ctx: Ctx, to: ToPx, s: CarSpec, ext: Extents): void {
  const { second, third } = s.colors;
  const { zMin: z0, zMax: z1 } = ext;
  switch (s.livery) {
    case 'heritage': {
      // Dark flanks under a gold and red line: level above both wheel arches,
      // down to the nose ahead of the front one, up over the rear wing.
      const ease = (t: number) => {
        const k = Math.min(1, Math.max(0, t));
        return k * k * (3 - 2 * k);
      };
      const at = (z: number) => {
        const level = Math.min(0.265, section(s, z).belt - 0.088);
        const nose = ease((z - 1.7) / 0.28);
        const rear = ease((-0.85 - z) / (-0.95 - z0));
        const y = level + (NOSE_LINE - level) * nose;
        return y + ((s.stripeTail ?? y) - y) * rear;
      };
      band(ctx, to, z0, z1, () => -0.5, at, third);
      band(ctx, to, z0, z1, at, (z) => at(z) + 0.045, GOLD);
      band(ctx, to, z0, z1, (z) => at(z) + 0.056, (z) => at(z) + 0.083, second);
      break;
    }
    case 'ribbons': {
      // Three ribbons that run low along the doors and climb over the rear arch.
      const climb = (z: number) => (z > -0.3 ? 0 : Math.pow(-0.3 - z, 1.6) * 0.34);
      for (const [off, w, c] of [[-0.2, 0.075, second], [-0.105, 0.04, 0x1b2350], [-0.045, 0.06, third]])
        band(ctx, to, z0, z1, (z) => off + climb(z), (z) => off + w + climb(z), c);
      break;
    }
    case 'shards':
      poly(ctx, to, [[z0, -0.45], [z0, 0.3], [-1.35, 0.08], [-0.95, 0.33], [-0.8, 0.0], [-0.2, 0.06], [-0.62, -0.14], [0.45, -0.45]], css(second));
      poly(ctx, to, [[z0, -0.45], [z0, -0.02], [-1.3, -0.16], [-0.9, 0.04], [-0.8, -0.2], [-0.1, -0.45]], css(third));
      poly(ctx, to, [[z1, -0.45], [z1, -0.05], [1.65, -0.18], [1.45, -0.06], [1.2, -0.45]], css(second));
      break;
    case 'swoosh': {
      // A broad swoosh rising to the tail with a thin companion.
      const base = (z: number) => -0.2 + Math.pow((z1 - z) / (z1 - z0), 1.7) * 0.46;
      band(ctx, to, z0, 1.75, base, (z) => base(z) + 0.02 + (1.75 - z) * 0.045, second);
      band(ctx, to, z0, 1.2, (z) => base(z) - 0.075, (z) => base(z) - 0.035, third);
      break;
    }
    case 'wave': {
      const w = (z: number) => -0.07 + Math.sin(z * 1.45 + 0.9) * 0.085 - z * 0.05;
      band(ctx, to, z0, z1, () => -0.5, w, second);
      band(ctx, to, z0, z1, (z) => w(z) + 0.025, (z) => w(z) + 0.07, third);
      band(ctx, to, z0, -0.9, (z) => w(z) + 0.1, (z) => w(z) + 0.1 + (-0.9 - z) * 0.3, second);
      break;
    }
    case 'slash':
      for (const [a, w, c] of [[-0.25, 0.5, second], [-0.85, 0.2, third], [-1.15, 0.08, second]])
        poly(ctx, to, [[a, -0.45], [a - w, -0.45], [a - w - 0.65, 0.95], [a - 0.65, 0.95]], css(c));
      band(ctx, to, z0, z1, () => -0.5, (z) => -0.2 + (z > 0 ? 0 : -z * 0.03), second);
      break;
    case 'twinStripe':
      rect(ctx, to, z0, 0.015, z1, 0.095, css(second));
      rect(ctx, to, z0, -0.065, z1, 0.015, css(third));
      break;
    case 'arrow':
      poly(ctx, to, [[1.85, -0.13], [0.2, 0.1], [z0, 0.2], [z0, 0.04]], css(third));
      poly(ctx, to, [[1.5, -0.17], [0.15, 0.03], [z0, 0.02], [z0, -0.09]], css(second));
      poly(ctx, to, [[1.0, -0.21], [0.1, -0.08], [z0, -0.12], [z0, -0.22]], css(0x1c2148));
      break;
    case 'split':
      poly(ctx, to, [[0.3, 0.4], [-0.25, -0.45], [z0, -0.45], [z0, 0.05], [-0.9, 0.05], [-1.3, 0.4]], css(second));
      poly(ctx, to, [[0.46, 0.4], [-0.09, -0.45], [-0.25, -0.45], [0.3, 0.4]], css(third));
      poly(ctx, to, [[0.56, 0.4], [0.01, -0.45], [-0.04, -0.45], [0.51, 0.4]], css(second));
      for (let k = 0; k < 4; k++) rect(ctx, to, z0, -0.03 - k * 0.055, -1.0 - k * 0.12, -0.055 - k * 0.055, css(s.colors.body));
      break;
  }
}

function topLivery(ctx: Ctx, to: ToPx, s: CarSpec, ext: Extents): void {
  const { second, third } = s.colors;
  const { zMin: z0, zMax: z1 } = ext;
  const both = (pts: P2[], colour: number) => {
    poly(ctx, to, pts, css(colour));
    poly(ctx, to, pts.map(([z, x]) => [z, -x] as P2), css(colour));
  };
  switch (s.livery) {
    case 'heritage':
      for (const side of [1, -1])
        for (const [x, w, c] of [[0.05, 0.035, second], [0.098, 0.022, GOLD], [0.133, 0.075, third]])
          poly(ctx, to, [[z1, x * side], [z1, (x + w) * side], [0.9, (x + w + 0.03) * side], [0.9, (x + 0.03) * side]], css(c));
      break;
    case 'ribbons':
      for (const [x, w, c] of [[0.34, 0.1, second], [0.47, 0.05, 0x1b2350], [0.55, 0.08, third]]) {
        poly(ctx, to, [[z1, x], [z1, x + w], [0.95, x + w + 0.14], [0.95, x + 0.14]], css(c));
        poly(ctx, to, [[z1, -x], [z1, -x - w], [0.95, -x - w - 0.14], [0.95, -x - 0.14]], css(c));
      }
      break;
    case 'shards':
      poly(ctx, to, [[z1, 0.9], [z1, 0.2], [1.6, 0.42], [1.5, 0.16], [0.95, 0.7], [0.95, 0.9]], css(second));
      poly(ctx, to, [[z1, -0.9], [z1, -0.45], [1.5, -0.62], [1.25, -0.4], [0.95, -0.9]], css(third));
      rect(ctx, to, z0, -0.95, -1.5, 0.95, css(second));
      break;
    case 'swoosh':
      both([[z1, 0.34], [z1, 0.6], [0.95, 0.72], [0.95, 0.66]], second);
      both([[z1, 0.24], [z1, 0.29], [0.95, 0.63], [0.95, 0.6]], third);
      break;
    case 'wave':
      poly(ctx, to, [[z1, -0.9], [z1, 0.1], [1.5, -0.22], [0.95, -0.72], [0.95, -0.9]], css(second));
      poly(ctx, to, [[z1, 0.1], [z1, 0.26], [1.45, -0.12], [0.95, -0.62], [0.95, -0.72], [1.5, -0.22]], css(third));
      break;
    case 'slash':
      poly(ctx, to, [[z1, 0.95], [z1, 0.25], [0.9, -0.95], [0.9, -0.4]], css(second));
      poly(ctx, to, [[z1, 0.18], [z1, 0.04], [1.05, -0.9], [0.95, -0.9]], css(third));
      break;
    case 'twinStripe':
      for (const x of [0.22, -0.22]) {
        rect(ctx, to, z0, x - 0.085, z1, x + 0.085, css(second));
        rect(ctx, to, z0, x - 0.025, z1, x + 0.025, css(third));
      }
      break;
    case 'arrow':
      poly(ctx, to, [[z1, 0], [0.95, 0.6], [0.95, 0.36], [1.65, 0], [0.95, -0.36], [0.95, -0.6]], css(third));
      poly(ctx, to, [[1.65, 0], [0.95, 0.36], [0.95, 0.16], [1.35, 0], [0.95, -0.16], [0.95, -0.36]], css(second));
      both([[z0, 0.34], [-1.0, 0.46], [-1.0, 0.62], [z0, 0.56]], second);
      break;
    case 'split':
      rect(ctx, to, z0, -0.95, -1.45, 0.95, css(second));
      both([[z1, 0.3], [z1, 0.48], [0.95, 0.66], [0.95, 0.56]], second);
      break;
  }
}

// ------------------------------------------------------------------ views

function paintSide(ctx: Ctx, to: ToPx, s: CarSpec, ext: Extents, r: Box): void {
  const { body, roof, third, flap } = s.colors;
  const g = s.cabin;
  rect(ctx, to, ext.zMin, SIDE_Y.min, ext.zMax, SIDE_Y.max, css(body));
  // Roof and pillars above the belt.
  if (roof !== body) rect(ctx, to, ext.zMin, 0.72, ext.zMax, SIDE_Y.max, css(roof));
  keyline = 'rgba(8,8,12,0.4)';
  sideLivery(ctx, to, s, ext);
  keyline = null;

  // Baked light: a shoulder highlight, a darker lower body and a sill shadow.
  const [, yTop] = to(0, 0.39);
  const [, yBot] = to(0, -0.33);
  const shade = ctx.createLinearGradient(0, yTop, 0, yBot);
  shade.addColorStop(0, 'rgba(255,255,255,0.02)');
  shade.addColorStop(0.12, 'rgba(255,255,255,0.18)');
  shade.addColorStop(0.24, 'rgba(255,255,255,0)');
  shade.addColorStop(0.62, 'rgba(0,0,0,0.05)');
  shade.addColorStop(0.68, 'rgba(255,255,255,0.05)');
  shade.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = shade;
  ctx.fillRect(r.x, yTop, r.w, yBot - yTop);

  // Arches: shadow line round the lip, rivets on the box-flared cars.
  for (const wz of WHEEL_Z) {
    const at = (i: number, rad: number): P2 => [wz + Math.cos((i / 20) * Math.PI) * rad, WHEEL_Y + Math.sin((i / 20) * Math.PI) * rad];
    const arc = (rad: number) => Array.from({ length: 21 }, (_, i) => at(i, rad));
    line(ctx, to, arc(ARCH_R + 0.06), 'rgba(0,0,0,0.42)', 0.7);
    line(ctx, to, arc(ARCH_R + 0.08), 'rgba(255,255,255,0.18)', 0.5);
    if (s.boxFlares) for (let i = 2; i < 20; i += 4) dot(ctx, ...to(...at(i, ARCH_R + 0.055)), 0.7, '#30343c');
  }

  // This livery keeps its flanks clear of vents and of stickers over the arches.
  const clean = s.livery === 'heritage';
  if (s.deckLouvres && !clean) {
    poly(ctx, to, [[-0.56, 0.36], [-1.2, 0.36], [-1.02, 0.58], [-0.56, 0.62]], DARK);
    for (let k = 0; k < 6; k++) line(ctx, to, [[-0.6, 0.39 + k * 0.038], [-1.14 + k * 0.028, 0.39 + k * 0.038]], '#6a6c74', 0.8);
  }

  // Panel gaps: door, wings, bumpers.
  const [doorBack, doorFront] = g.windows[g.windows.length - 1];
  const hingeZ = Math.min(doorFront - 0.06, 0.8);
  const rearZ = doorBack - 0.02;
  const belt = section(s, 0.2).belt;
  const gap = (pts: P2[]) => {
    line(ctx, to, pts, 'rgba(0,0,0,0.6)', 0.6);
    line(ctx, to, pts.map(([z, y]) => [z - 0.012, y] as P2), 'rgba(255,255,255,0.22)', 0.35);
  };
  gap([[hingeZ, belt], [hingeZ + 0.035, 0.02], [hingeZ - 0.04, -0.25], [rearZ, -0.25], [rearZ - 0.02, belt]]);
  if (g.windows.length > 2) gap([[rearZ - 0.02, -0.25], [-0.82, -0.22], [-0.9, 0.0], [g.windows[1][0], belt]]);
  gap([[ext.zMax - 0.5, section(s, ext.zMax - 0.5).belt - 0.05], [hingeZ + 0.05, belt - 0.03]]);
  gap([[ext.zMax - 0.44, s.bumperF], [ext.zMax - 0.36, -0.27]]);
  gap([[ext.zMin + 0.46, s.bumperR], [ext.zMin + 0.4, -0.27]]);
  gap([[ext.zMax, s.bumperF], [ext.zMax - 0.44, s.bumperF]]);
  gap([[ext.zMin, s.bumperR], [ext.zMin + 0.46, s.bumperR]]);
  // Side repeater.
  rect(ctx, to, 0.8, 0.15, 0.88, 0.185, '#f09a1c');

  // Door number panel with the event header.
  const nz = (hingeZ + rearZ) / 2 + 0.02;
  rect(ctx, to, nz - 0.33, 0.23, nz + 0.33, -0.13, DARK);
  rect(ctx, to, nz - 0.315, 0.218, nz + 0.315, -0.118, PAPER);
  rect(ctx, to, nz - 0.315, 0.218, nz + 0.315, 0.152, css(isLight(third) ? 0xc8242a : third));
  text(ctx, to, nz, 0.186, 'PROJECT RALLY', 4.6, '#ffffff', 34, true);
  text(ctx, to, nz, 0.015, String(s.number), 18, DARK, 32);

  // Crew names above the rear side window.
  const nameZ = doorBack - 0.34;
  const nameY = Math.min(roofLine(s, nameZ) - 0.028, 0.8);
  if (nameY > section(s, nameZ).belt + 0.12) {
    rect(ctx, to, nameZ - 0.24, nameY - 0.03, nameZ + 0.24, nameY + 0.028, PAPER);
    text(ctx, to, nameZ, nameY, `${s.driver} · ${s.codriver}`, 2.9, DARK, 26);
  }

  // Sponsor stickers: rear quarter, front wing, door bottom and sill.
  const sticker = (z: number, y: number, w: number, h: number, str: string, bg: string, fg: string) => {
    rect(ctx, to, z - w / 2, y - h / 2, z + w / 2, y + h / 2, bg);
    text(ctx, to, z, y, str, h * 52, fg, w * 54, true);
  };
  if (!clean) sticker(1.29, 0.29, 0.38, 0.072, s.sponsor2, DARK, PAPER);
  sticker(nz, -0.2, 0.62, 0.065, s.sponsor, css(flap), isLight(flap) ? DARK : PAPER);
  sticker(0.72, 0.21, 0.2, 0.06, 'KITE', '#e8c21a', DARK);
  sticker(0.72, 0.145, 0.2, 0.055, 'LUMA', '#c8242a', PAPER);
  if (!clean) sticker(-1.0, 0.185, 0.14, 0.06, 'RR', PAPER, '#c8242a');
  rect(ctx, to, -0.84, -0.45, 0.84, -0.27, DARK);
  text(ctx, to, 0, -0.29, `${s.sponsor2}  ·  ${s.sponsor}`, 3.4, '#c8c8c4', 70);

  // Large title lettering, as big as the door allows.
  if (clean) {
    text(ctx, to, -0.51, 0.11, s.sponsor, 9, PAPER, 25, true);
    sticker(-0.51, -0.04, 0.36, 0.062, s.sponsor2, DARK, PAPER);
  } else {
    text(ctx, to, -1.27, 0.25, s.sponsor, 8.5, isLight(body) ? DARK : PAPER, 34, true);
    text(ctx, to, 1.3, -0.08, s.sponsor2, 4.5, isLight(body) ? DARK : PAPER, 24, true);
  }

  // Lamps wrapping round the corners.
  const wrap = (pts: P2[], at: (d: number) => number, lens: string) => {
    if (!pts.length) return;
    const p = pts.map(([d, y]) => [at(d), y] as P2);
    poly(ctx, to, p, lens);
    line(ctx, to, p, DARK, 0.7, true);
  };
  wrap(s.face.headSide, (d) => ext.zMax - d, '#c6d6e2');
  wrap(s.face.tailSide, (d) => ext.zMin + d, '#a81a16');
}

function paintTop(ctx: Ctx, to: ToPx, s: CarSpec, ext: Extents): void {
  const { body, roof, second } = s.colors;
  const g = s.cabin;
  const [cab0, cab1] = cabinRange(s);
  rect(ctx, to, ext.zMin, -HALF, ext.zMax, HALF, css(body));
  keyline = 'rgba(8,8,12,0.4)';
  topLivery(ctx, to, s, ext);
  keyline = null;

  // Roof panel and number (read from behind, like a helicopter shot).
  const r0 = g.backlight[1];
  const r1 = g.screen[0];
  rect(ctx, to, r0, -g.roofHalfW - 0.03, r1, g.roofHalfW + 0.03, css(roof));
  const mid = (r0 + r1) / 2 - 0.05;
  rect(ctx, to, mid - 0.24, -0.28, mid + 0.24, 0.28, PAPER);
  label(ctx, ...to(mid, 0), String(s.number), 20, DARK, 30, Math.PI / 2, false);
  label(ctx, ...to(r0 + 0.09, 0), s.sponsor, 6, isLight(roof) ? DARK : PAPER, 44, Math.PI / 2);

  // Roof titles either side of the number.
  for (const x of [0.43, -0.43]) label(ctx, ...to(mid, x), s.sponsor2, 4.6, isLight(roof) ? DARK : PAPER, 34, x > 0 ? 0 : Math.PI);

  // Bonnet and boot shut lines.
  const gap = (pts: P2[]) => {
    line(ctx, to, pts, 'rgba(0,0,0,0.55)', 0.6);
    line(ctx, to, pts.map(([z, x]) => [z - 0.012, x] as P2), 'rgba(255,255,255,0.2)', 0.35);
  };
  const hoodF = ext.zMax - 0.14;
  gap([[cab1 + 0.04, 0.66], [hoodF - 0.25, 0.62], [hoodF, 0.46], [hoodF, -0.46], [hoodF - 0.25, -0.62], [cab1 + 0.04, -0.66], [cab1 + 0.04, 0.66]]);
  if (cab0 - ext.zMin > 0.4) gap([[cab0 - 0.06, 0.62], [ext.zMin + 0.1, 0.6], [ext.zMin + 0.1, -0.6], [cab0 - 0.06, -0.62], [cab0 - 0.06, 0.62]]);
  // Creases running down the bonnet.
  for (const x of [0.5, -0.5]) {
    line(ctx, to, [[cab1 + 0.06, x * 1.05], [hoodF, x * 0.8]], 'rgba(255,255,255,0.28)', 0.8);
    line(ctx, to, [[cab1 + 0.06, x * 1.09], [hoodF, x * 0.84]], 'rgba(0,0,0,0.2)', 0.8);
  }

  if (s.livery === 'heritage') return eventPlate(ctx, to, s, cab1);
  // Bonnet sticker, readable from the front of the car.
  const darkPatch = isLight(second);
  const [sx, sy] = to(cab1 + (ext.zMax - cab1) * 0.7, 0);
  ctx.fillStyle = darkPatch ? DARK : PAPER;
  ctx.beginPath();
  ctx.ellipse(sx, sy, 10, 36, 0, 0, Math.PI * 2);
  ctx.fill();
  label(ctx, sx, sy, s.sponsor, 13, darkPatch ? PAPER : DARK, 60, -Math.PI / 2);
  eventPlate(ctx, to, s, cab1);
}

/** Event plate on the bonnet's trailing edge. */
function eventPlate(ctx: Ctx, to: ToPx, s: CarSpec, cab1: number): void {
  const [ex, ey] = to(cab1 + 0.17, 0);
  ctx.fillStyle = PAPER;
  ctx.fillRect(ex - 4.5, ey - 13, 9, 26);
  label(ctx, ex, ey, `RALLY ${s.number}`, 5, '#c8242a', 23, -Math.PI / 2, false);
}

function lamp(ctx: Ctx, to: ToPx, pts: P2[], side: number, fill: [string, string]): void {
  const p = pts.map(([x, y]) => [x * side, y] as P2);
  const ys = p.map((q) => q[1]);
  const [, y0] = to(0, Math.max(...ys));
  const [, y1] = to(0, Math.min(...ys));
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, fill[0]);
  g.addColorStop(1, fill[1]);
  line(ctx, to, p, DARK, 1.8, true);
  poly(ctx, to, p, g);
  line(ctx, to, p, 'rgba(255,255,255,0.45)', 0.35, true);
}

/** Dark opening with a mesh pattern. */
function opening(ctx: Ctx, to: ToPx, pts: P2[]): void {
  poly(ctx, to, pts, '#0b0b0d');
  ctx.save();
  path(ctx, to, pts);
  ctx.closePath();
  ctx.clip();
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  for (let y = y0 + 0.02; y < y1; y += 0.028) line(ctx, to, [[x0, y], [x1, y]], '#33343a', 0.4);
  for (let x = x0 + 0.03; x < x1; x += 0.045) line(ctx, to, [[x, y0], [x, y1]], '#2a2b30', 0.35);
  ctx.restore();
  line(ctx, to, pts, 'rgba(0,0,0,0.8)', 0.9, true);
}

function paintFront(ctx: Ctx, to: ToPx, s: CarSpec): void {
  const { body, second } = s.colors;
  const f = s.face;
  rect(ctx, to, -HALF, END_Y.min, HALF, END_Y.max, css(body));
  if (s.livery === 'wave' || s.livery === 'slash') rect(ctx, to, -HALF, -0.4, HALF, s.bumperF - 0.02, css(second));
  if (s.livery === 'twinStripe') for (const x of [0.22, -0.22]) rect(ctx, to, x - 0.085, s.bumperF, x + 0.085, 0.4, css(second));
  if (s.livery === 'heritage') {
    // The same lines as the flanks, at the height they reach the nose.
    const y = NOSE_LINE;
    rect(ctx, to, -HALF, -0.4, HALF, y, css(s.colors.third));
    rect(ctx, to, -HALF, y, HALF, y + 0.045, css(GOLD));
    rect(ctx, to, -HALF, y + 0.056, HALF, y + 0.083, css(second));
  }
  // Bumper shading and shut line.
  const [, y0] = to(0, s.bumperF);
  const [, y1] = to(0, -0.32);
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, 'rgba(255,255,255,0.16)');
  g.addColorStop(0.3, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.34)');
  ctx.fillStyle = g;
  ctx.fillRect(RECT.front.x, y0, RECT.front.w, y1 - y0);
  line(ctx, to, [[-HALF, s.bumperF], [HALF, s.bumperF]], 'rgba(0,0,0,0.55)', 0.6);
  rect(ctx, to, -HALF, -0.4, HALF, -0.285, DARK);

  f.grille.forEach((pts) => opening(ctx, to, pts));
  // The classic's chrome-framed grille with horizontal bars.
  if (s.id === 'montara') {
    line(ctx, to, f.grille[0], '#c8cad0', 1.2, true);
    for (const y of [0.05, 0.095, 0.14, 0.185]) line(ctx, to, [[-0.21, y], [0.21, y]], '#b9bcc2', 0.6);
  }

  for (const side of [1, -1]) {
    for (const h of f.head) lamp(ctx, to, h, side, ['#e8f0f6', '#7f96aa']);
    for (const [x, y, rad] of f.bowls) {
      const [cx, cy] = to(x * side, y);
      const [ex] = to(x * side + rad, y);
      const pr = Math.abs(ex - cx);
      const bowl = ctx.createRadialGradient(cx - pr * 0.3, cy - pr * 0.3, 0, cx, cy, pr);
      bowl.addColorStop(0, '#ffffff');
      bowl.addColorStop(0.45, '#aec2d2');
      bowl.addColorStop(1, '#46586a');
      dot(ctx, cx, cy, pr, bowl);
      dot(ctx, cx - pr * 0.3, cy - pr * 0.3, pr * 0.22, '#ffffff');
    }
    // Indicator at the outer corner.
    const ox = Math.max(...f.head.flat().map((p) => p[0]));
    const oy = Math.min(...f.head.flat().map((p) => p[1]));
    if (f.head.length && ox < 0.72) rect(ctx, to, (ox + 0.012) * side, oy + 0.02, (ox + 0.065) * side, oy + 0.06, '#f09a1c');
    for (const [x, y, rad] of f.fogs) dot(ctx, ...to(x * side, y), (rad / (2 * HALF)) * RECT.front.w * 1.35, '#0d0d10');
  }
  // Badge on the nose and bumper stickers.
  const by = Math.max(...f.head.flat().map((p) => p[1])) - 0.04;
  if (f.head.length && s.id !== 'montara' && s.id !== 'furia') {
    dot(ctx, ...to(0, by), 2.1, '#d8dade');
    dot(ctx, ...to(0, by), 1.2, css(second));
  }
  for (const side of [1, -1]) {
    rect(ctx, to, 0.34 * side - 0.08, s.plateF - 0.04, 0.34 * side + 0.08, s.plateF + 0.01, side > 0 ? PAPER : '#e8c21a');
    text(ctx, to, 0.34 * side, s.plateF - 0.015, side > 0 ? s.sponsor : s.sponsor2.split(' ')[0], 2.6, DARK, 9, true);
  }
}

/** Under a wraparound lamp strip the tail only needs its colours and name. */
function paintTailBand(ctx: Ctx, to: ToPx, s: CarSpec): void {
  const { y0 } = s.tailBand!;
  const at = s.stripeTail ?? 0.4;
  // Dark tail, edged along the spoiler by the flanks' two lines.
  rect(ctx, to, -HALF, END_Y.min, HALF, END_Y.max, css(s.colors.body));
  rect(ctx, to, -HALF, END_Y.min, HALF, at, css(s.colors.third));
  rect(ctx, to, -HALF, at, HALF, at + 0.045, css(GOLD));
  rect(ctx, to, -HALF, at + 0.056, HALF, at + 0.083, css(s.colors.second));
  text(ctx, to, 0, y0 - 0.07, s.name, 5, PAPER, 56, true);
  rect(ctx, to, -HALF, -0.4, HALF, -0.235, '#1c1c20');
}

function paintRear(ctx: Ctx, to: ToPx, s: CarSpec): void {
  if (s.tailBand) return paintTailBand(ctx, to, s);
  const { body, roof } = s.colors;
  rect(ctx, to, -HALF, END_Y.min, HALF, END_Y.max, css(body));
  if (roof !== body) rect(ctx, to, -HALF, 0.68, HALF, END_Y.max, css(roof));
  // Bumper, with a dark valance under it.
  if (s.colors.rearBumper !== undefined) rect(ctx, to, -HALF, -0.4, HALF, s.bumperR, css(s.colors.rearBumper));
  rect(ctx, to, -HALF, -0.4, HALF, -0.235, '#1c1c20');
  line(ctx, to, [[-HALF, s.bumperR], [HALF, s.bumperR]], 'rgba(0,0,0,0.6)', 0.7);
  line(ctx, to, [[-HALF, s.bumperR - 0.015], [HALF, s.bumperR - 0.015]], 'rgba(255,255,255,0.2)', 0.4);

  const tail = s.face.tail;
  const xs = tail.map((p) => p[0]);
  const ys = tail.map((p) => p[1]);
  const tx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const ty = Math.max(...ys);
  const by = Math.min(...ys);
  const tall = ty - by > Math.max(...xs) - Math.min(...xs);
  for (const side of [1, -1]) {
    lamp(ctx, to, tail, side, ['#e0362a', '#7a0f0c']);
    // Indicator and reversing lens segments.
    ctx.save();
    path(ctx, to, tail.map(([x, y]) => [x * side, y] as P2));
    ctx.closePath();
    ctx.clip();
    if (tall) {
      rect(ctx, to, 0, by + (ty - by) * 0.36, HALF * side, by + (ty - by) * 0.56, '#e8961c');
      rect(ctx, to, 0, by + (ty - by) * 0.2, HALF * side, by + (ty - by) * 0.34, '#e8e8e4');
    } else {
      rect(ctx, to, (tx - 0.05) * side, by, (tx + 0.05) * side, ty, '#e8961c');
      rect(ctx, to, (tx - 0.13) * side, by, (tx - 0.06) * side, ty, '#e8e8e4');
    }
    for (let y = by; y < ty; y += 0.025) line(ctx, to, [[0, y], [HALF * side, y]], 'rgba(0,0,0,0.22)', 0.3);
    ctx.restore();
  }
  // A big emblem on the boot lid or hatch: a ring with the title across it.
  const ink = isLight(body) ? css(s.colors.second) : css(s.colors.second === s.colors.body ? s.colors.third : s.colors.second);
  const ey = tall ? Math.max(0.2, s.plateR + 0.15) : Math.min(0.2, by + 0.07);
  const [cx, cy] = to(0, ey);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 15, 5.4, -0.12, 0.5, Math.PI * 1.8);
  ctx.stroke();
  text(ctx, to, 0.03, ey, s.sponsor, 7, isLight(body) ? DARK : PAPER, 34, true);
  text(ctx, to, 0, s.plateR > 0 ? s.plateR - 0.085 : s.plateR + 0.09, s.name, 3, isLight(body) ? DARK : PAPER, 30, true);
  // Stickers on the bumper corners.
  for (const x of [0.52, -0.52]) {
    const y = Math.min(s.bumperR - 0.075, -0.07);
    rect(ctx, to, x - 0.17, y - 0.035, x + 0.17, y + 0.035, x > 0 ? PAPER : '#e8c21a');
    text(ctx, to, x, y, x > 0 ? s.sponsor2 : s.sponsor, 3.4, DARK, 19, true);
  }
}

/** One colour all over, for a car that wears no livery: only its baked light,
 *  its badge (on the flap patch) and its number (on the sun strip's). */
function paintMono(ctx: Ctx, to: Record<Region, ToPx>, s: CarSpec): void {
  for (const r of [RECT.sideL, RECT.sideR, RECT.top, RECT.front, RECT.rear]) {
    ctx.fillStyle = css(s.colors.body);
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  for (const side of ['sideL', 'sideR'] as const) {
    const r = RECT[side];
    clipped(ctx, r, () => {
      const [, yTop] = to[side](0, 0.4);
      const [, yBot] = to[side](0, -0.37);
      const shade = ctx.createLinearGradient(0, yTop, 0, yBot);
      // No highlight painted in: it would stop short where the top view takes over.
      shade.addColorStop(0, 'rgba(0,0,0,0)');
      shade.addColorStop(0.6, 'rgba(0,0,0,0.04)');
      shade.addColorStop(1, 'rgba(0,0,0,0.4)');
      ctx.fillStyle = shade;
      ctx.fillRect(r.x, yTop, r.w, yBot - yTop);
    });
  }
  const gaps = hayateGaps();
  const gap = (map: ToPx, pts: P2[]) => {
    line(ctx, map, pts, 'rgba(0,0,0,0.62)', 0.75);
    line(ctx, map, pts.map(([a, b]) => [a - 0.014, b] as P2), 'rgba(255,255,255,0.2)', 0.4);
  };
  for (const side of ['sideL', 'sideR'] as const) clipped(ctx, RECT[side], () => gaps.side.forEach((pts, i) => (i < 3 || side === 'sideL') && gap(to[side], pts)));
  clipped(ctx, RECT.top, () => gaps.top.forEach((pts) => gap(to.top, pts)));
}

/** The badge and number patches of a car without stickers. */
function paintMonoExtras(ctx: Ctx, s: CarSpec): void {
  const f = RECT.flap;
  ctx.fillStyle = DARK;
  ctx.fillRect(f.x, f.y, f.w, f.h);
  label(ctx, f.x + f.w / 2, f.y + f.h / 2, s.name.split(' ')[0], 17, '#e6e9f0', f.w - 3, 0, false);
  const sc = RECT.screen;
  ctx.fillStyle = css(s.colors.roof);
  ctx.fillRect(sc.x, sc.y, sc.w, sc.h);
  label(ctx, sc.x + sc.w / 8, sc.y + sc.h / 2, String(s.number), 9, PAPER, sc.w / 4 - 3, 0, true);
}

function paintExtras(ctx: Ctx, s: CarSpec): void {
  const { third, second, body, flap } = s.colors;
  // Sun strip.
  const sc = RECT.screen;
  const strip = third === body ? second : third;
  ctx.fillStyle = css(strip);
  ctx.fillRect(sc.x, sc.y, sc.w, sc.h);
  label(ctx, sc.x + sc.w / 2, sc.y + sc.h / 2, s.sponsor2, 7.5, isLight(strip) ? DARK : PAPER, 90);
  // Number plate.
  const p = RECT.plate;
  ctx.fillStyle = DARK;
  ctx.fillRect(p.x, p.y, p.w, p.h);
  ctx.fillStyle = PAPER;
  ctx.fillRect(p.x + 1, p.y + 1, p.w - 2, p.h - 2);
  ctx.fillStyle = '#1d3f9e';
  ctx.fillRect(p.x + 1, p.y + 1, 6, p.h - 2);
  label(ctx, p.x + p.w / 2 + 3, p.y + p.h / 2, `RR ${100 + s.number}`, 8, DARK, p.w - 12, 0, false);
  const q = RECT.plateRear;
  ctx.fillStyle = DARK;
  ctx.fillRect(q.x, q.y, q.w, q.h);
  ctx.fillStyle = '#f0bc14';
  ctx.fillRect(q.x + 1, q.y + 1, q.w - 2, q.h - 2);
  label(ctx, q.x + q.w / 2, q.y + q.h / 2, `RR ${100 + s.number}`, 8.5, DARK, q.w - 8, 0, false);
  // Mud flap.
  const f = RECT.flap;
  ctx.fillStyle = css(flap);
  ctx.fillRect(f.x, f.y, f.w, f.h);
  label(ctx, f.x + f.w / 2, f.y + f.h * 0.62, s.sponsor, 7, isLight(flap) ? DARK : PAPER, f.w - 4);
  // Plain white block: untextured faces point here and use vertex colour.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(RECT.white.x, RECT.white.y, RECT.white.w, RECT.white.h);
}

function toTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Mud, dust and wear: what a stage does to a car. Colours of wet and dry dirt. */
const mud = (a: number) => `rgba(84,66,46,${a.toFixed(3)})`;
const dust = (a: number) => `rgba(156,136,106,${a.toFixed(3)})`;

function weather(ctx: Ctx, s: CarSpec, ext: Extents, to: Record<Region, ToPx>): void {
  let n = s.number * 7919 + 1;
  const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647;
  const len = ext.zMax - ext.zMin;
  const blob = (x: number, y: number, w: number, h: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, (rnd() - 0.5) * 0.6, 0, Math.PI * 2);
    ctx.fill();
  };
  const speckle = (r: Box, count: number, colour: string, size: number) => {
    ctx.fillStyle = colour;
    for (let i = 0; i < count; i++) ctx.fillRect(r.x + rnd() * r.w, r.y + rnd() * r.h, size * (0.4 + rnd()), size * (0.4 + rnd()) * 0.6);
  };
  const vgrad = (r: Box, y0: number, y1: number, stops: [number, string][]) => {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    for (const [t, c] of stops) g.addColorStop(t, c);
    ctx.fillStyle = g;
    ctx.fillRect(r.x, Math.min(y0, y1), r.w, Math.abs(y1 - y0));
  };
  const scratches = (r: Box, count: number, horizontal: boolean) => {
    for (let i = 0; i < count; i++) {
      const x = r.x + rnd() * r.w;
      const y = r.y + rnd() * r.h;
      const l = 2 + rnd() * 12;
      const a = (horizontal ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.5;
      ctx.strokeStyle = rnd() < 0.7 ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 0.25 + rnd() * 0.25;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    }
  };
  // Paint grain (orange peel and flake) over every view.
  for (const r of [RECT.sideL, RECT.sideR, RECT.top, RECT.front, RECT.rear])
    clipped(ctx, r, () => {
      speckle(r, (r.w * r.h) / 8, 'rgba(0,0,0,0.07)', 0.7);
      speckle(r, (r.w * r.h) / 12, 'rgba(255,255,255,0.05)', 0.6);
    });

  for (const side of ['sideL', 'sideR'] as const) {
    const r = RECT[side];
    const T = to[side];
    clipped(ctx, r, () => {
      // A film of road dust low down, wet mud along the sills, more of it
      // towards the back.
      vgrad(r, T(0, 0.2)[1], T(0, -0.45)[1], [[0, dust(0)], [0.45, dust(0.16)], [0.8, mud(0.32)], [1, mud(0.62)]]);
      const [xa] = T(ext.zMin, 0);
      const [xb] = T(0.2, 0);
      const gh = ctx.createLinearGradient(xa, 0, xb, 0);
      gh.addColorStop(0, dust(0.28));
      gh.addColorStop(1, dust(0));
      ctx.fillStyle = gh;
      const [, yy0] = T(0, 0.5);
      const [, yy1] = T(0, -0.45);
      ctx.fillRect(Math.min(xa, xb), yy0, Math.abs(xb - xa), yy1 - yy0);
      for (const wz of WHEEL_Z) {
        // Spray thrown back off the tyre: dense and low near the wheel,
        // thinning out and rising behind it, streaked along the car.
        for (let i = 0; i < 1500; i++) {
          const t = Math.pow(rnd(), 1.5);
          const z = wz - ARCH_R * 0.55 - t * 1.35;
          if (z < ext.zMin) continue;
          const y = -0.46 + Math.pow(rnd(), 1.4) * (0.1 + 0.52 * (1 - t));
          const [x, py] = T(z, y);
          const sz = 0.2 + rnd() * 0.85 * (1 - t * 0.7);
          ctx.fillStyle = rnd() < 0.75 ? mud(0.2 + 0.55 * (1 - t) * rnd()) : dust(0.35);
          ctx.fillRect(x - sz, py, sz * (1.5 + rnd() * 2), sz);
        }
        // Caked round the arch lip, heaviest on its trailing side.
        for (let i = 0; i < 320; i++) {
          const a = Math.PI * rnd();
          if (Math.cos(a) > -0.2 && rnd() < 0.85) continue;
          const rad = ARCH_R + 0.01 + Math.pow(rnd(), 2.5) * 0.12;
          const [x, py] = T(wz + Math.cos(a) * rad, WHEEL_Y + Math.sin(a) * rad);
          blob(x, py, 0.3 + rnd() * 1.1, 0.25 + rnd() * 0.7, mud(0.3 + rnd() * 0.45));
        }
      }
      // Clods stuck along the sill.
      for (let i = 0; i < 90; i++) {
        const [x, py] = T(ext.zMin + rnd() * len, -0.43 + rnd() * 0.08);
        blob(x, py, 0.5 + rnd() * 1.6, 0.4 + rnd() * 0.9, mud(0.45 + rnd() * 0.4));
      }
      // Stone chips on the leading edges, scratches along the doors.
      for (let i = 0; i < 30; i++) {
        const [x, py] = T(ext.zMax - Math.pow(rnd(), 2) * 1.2, -0.4 + rnd() * 0.6);
        blob(x, py, 0.2 + rnd() * 0.2, 0.15 + rnd() * 0.15, rnd() < 0.5 ? 'rgba(206,206,200,0.5)' : 'rgba(40,40,44,0.6)');
      }
      const [x0, y0] = T(ext.zMax - 0.3, 0.32);
      const [x1, y1] = T(ext.zMin + 0.3, -0.3);
      scratches({ x: Math.min(x0, x1), y: y0, w: Math.abs(x1 - x0), h: y1 - y0 }, 22, true);
    });
  }

  // Front: chips and bugs over the nose, grime under the bumper.
  clipped(ctx, RECT.front, () => {
    const r = RECT.front;
    const T = to.front;
    vgrad(r, T(0, 0.0)[1], T(0, -0.4)[1], [[0, dust(0)], [0.6, dust(0.22)], [1, mud(0.45)]]);
    for (let i = 0; i < 70; i++) {
      const [x, y] = T((rnd() - 0.5) * 1.9, -0.35 + Math.pow(rnd(), 1.5) * 0.7);
      blob(x, y, 0.2 + rnd() * 0.2, 0.15 + rnd() * 0.15, rnd() < 0.5 ? 'rgba(210,210,204,0.5)' : 'rgba(70,62,40,0.6)');
    }
  });
  // Top: dust settling on the flat panels, worst behind the cabin; chips on
  // the bonnet nose.
  clipped(ctx, RECT.top, () => {
    const r = RECT.top;
    const T = to.top;
    const [xa] = T(ext.zMin, 0);
    const [xb] = T(ext.zMax, 0);
    const g = ctx.createLinearGradient(xa, 0, xb, 0);
    g.addColorStop(0, dust(0.32));
    g.addColorStop(0.45, dust(0.1));
    g.addColorStop(0.75, dust(0.05));
    g.addColorStop(1, dust(0.18));
    ctx.fillStyle = g;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    for (let i = 0; i < 600; i++) {
      const [x, y] = T(ext.zMin + rnd() * len, (rnd() - 0.5) * 2.1);
      blob(x, y, 0.3 + rnd() * 1.4, 0.2 + rnd() * 0.6, dust(0.05 + rnd() * 0.12));
    }
    for (let i = 0; i < 45; i++) {
      const [x, y] = T(ext.zMax - Math.pow(rnd(), 2.2) * 0.5, (rnd() - 0.5) * 1.7);
      blob(x, y, 0.15 + rnd() * 0.2, 0.15 + rnd() * 0.15, 'rgba(210,210,204,0.5)');
    }
    // Grime washed along the edges of the bonnet and boot.
    vgrad(r, r.y, r.y + 10, [[0, dust(0.3)], [1, dust(0)]]);
    vgrad(r, r.y + r.h, r.y + r.h - 10, [[0, dust(0.3)], [1, dust(0)]]);
  });
  // Rear: the dust cloud the car drags behind it settles on the tail.
  clipped(ctx, RECT.rear, () => {
    const r = RECT.rear;
    const T = to.rear;
    vgrad(r, T(0, 0.55)[1], T(0, -0.4)[1], [[0, dust(0.12)], [0.5, dust(0.3)], [0.8, mud(0.4)], [1, mud(0.65)]]);
    for (let i = 0; i < 900; i++) {
      const [x, y] = T((rnd() - 0.5) * 2.1, -0.4 + Math.pow(rnd(), 1.6) * 0.9);
      blob(x, y, 0.2 + rnd() * 0.8, 0.2 + rnd() * 0.5, rnd() < 0.6 ? mud(0.2 + rnd() * 0.4) : dust(0.3));
    }
    scratches(r, 10, true);
  });
}

export function carTexture(spec: CarSpec, ext: Extents): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const k = scale();
  canvas.width = ATLAS_W * k;
  canvas.height = ATLAS_H * k;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(k, k);
  const to = mapping(ext);
  const mono = spec.livery === 'mono';
  if (mono) paintMono(ctx, to, spec);
  else {
    clipped(ctx, RECT.sideL, () => paintSide(ctx, to.sideL, spec, ext, RECT.sideL));
    clipped(ctx, RECT.sideR, () => paintSide(ctx, to.sideR, spec, ext, RECT.sideR));
    clipped(ctx, RECT.top, () => paintTop(ctx, to.top, spec, ext));
    clipped(ctx, RECT.front, () => paintFront(ctx, to.front, spec));
    clipped(ctx, RECT.rear, () => paintRear(ctx, to.rear, spec));
  }
  paintExtras(ctx, spec);
  if (mono) paintMonoExtras(ctx, spec);
  // A show finish takes only a light film of the road.
  ctx.globalAlpha = mono ? 0.16 : 1;
  weather(ctx, spec, ext, to);
  ctx.globalAlpha = 1;
  return toTexture(canvas);
}

/** Dark glass with a mottled sky reflection painted in; tiles across every window. */
export function glassTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1c2937';
  ctx.fillRect(0, 0, 128, 128);
  for (const [x, w, a] of [[6, 30, 0.2], [46, 8, 0.16], [84, 16, 0.12]]) {
    ctx.fillStyle = `rgba(150,184,212,${a})`;
    for (const off of [-128, 0, 128]) {
      ctx.beginPath();
      ctx.moveTo(off + x + 64, 0);
      ctx.lineTo(off + x + 64 + w, 0);
      ctx.lineTo(off + x + w, 128);
      ctx.lineTo(off + x, 128);
      ctx.fill();
    }
  }
  let n = 4711;
  const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = rnd() > 0.45 ? 'rgba(160,190,214,0.13)' : 'rgba(4,8,12,0.2)';
    ctx.fillRect(rnd() * 128, rnd() * 128, 1 + rnd() * 3, 1 + rnd() * 2);
  }
  const t = toTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
