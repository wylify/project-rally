// Trees of Japan in blossom (WP4): the sakura (round pink crown on a dark,
// forking trunk), the sugi (a tall narrow cedar) and a maple for the broadleaf
// kind of the two Japanese landscapes. Painted as cards for the shared card
// atlas, like the other species (textures.ts), so a tree is a handful of
// triangles and a whole forest is one draw call.
//
// What colour a tree wears follows the season the biome was dressed for:
//   sakura  spring: blossom; summer: deep green; autumn: red-orange; winter: bare
//   maple   spring: fresh green with red tips; summer: green; autumn: red; winter: bare
//   sugi    dark blue-green all year (snow on it in winter)

import * as THREE from 'three';
import type { Biome } from './biomes';
import { mulberry32 } from './noise';
import { makeCanvas, rgb, toTexture } from './textures';
import { broadleafCards } from './textures';

type C3 = [number, number, number];
const hex = (c: number): C3 => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
const shade = (c: C3, k: number, a = 1) => rgb(Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k), a);
const mix = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();

function card(c: HTMLCanvasElement): THREE.Texture {
  const t = toTexture(c, false);
  t.anisotropy = 1;
  return t;
}

/** Sizes of the cards in metres (width, height): the card shader scales a unit cross to these. */
export const NIPPON_DIM = { sakura: [9.6, 8.6] as [number, number], sugi: [3.6, 17] as [number, number] };

type Ctx = CanvasRenderingContext2D;

/** Soft clumps of foliage: a dark core, then lit speckles from the upper left. */
function crown(ctx: Ctx, rnd: () => number, clumps: [number, number, number][], light: C3, dark: C3, accent: C3, topY: number, speck = 260): void {
  for (const [cx, cy, r] of clumps) {
    const g = ctx.createRadialGradient(cx - r * 0.2, cy - r * 0.3, r * 0.1, cx, cy, r);
    g.addColorStop(0, shade(dark, 0.95));
    g.addColorStop(1, shade(dark, 0.62));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.88, r * 0.76, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const [cx, cy, r] of clumps) {
    for (let i = 0; i < speck; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = r * Math.sqrt(rnd());
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr * 0.85;
      const l = 0.78 + ((cy - y) / r) * 0.22 + ((cx - x) / r) * 0.12 + (rnd() - 0.5) * 0.3 + (cy < topY ? 0.08 : 0);
      ctx.fillStyle = shade(rnd() < 0.62 ? light : accent, l);
      ctx.fillRect(x - 1.5, y - 1.5, 2 + rnd() * 2.6, 2 + rnd() * 2.2);
    }
  }
}

/** A sakura: a short dark trunk forking low into wide, arching limbs under a round crown. */
export function sakuraCard(seed: number, col: number, col2: number, trunk: number): THREE.Texture {
  const W = 192;
  const H = 172;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const tr = hex(mix(trunk, 0x2a2024, 0.45));
  ctx.lineCap = 'round';
  // Trunk and the limbs that carry the crown.
  ctx.strokeStyle = shade(tr, 1);
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(W / 2 + 2, H);
  ctx.quadraticCurveTo(W / 2 - 3, H - 40, W / 2, H - 62);
  ctx.stroke();
  ctx.lineWidth = 5;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(W / 2, H - 58);
    ctx.quadraticCurveTo(W / 2 + s * 20, H - 78, W / 2 + s * (44 + rnd() * 14), H - 98 - rnd() * 14);
    ctx.stroke();
  }
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(W / 2, H - 62);
  ctx.lineTo(W / 2 + (rnd() - 0.5) * 18, H - 104);
  ctx.stroke();
  // Bark flecks.
  for (let i = 0; i < 34; i++) {
    ctx.fillStyle = shade(tr, rnd() < 0.5 ? 0.6 : 1.4, 0.8);
    ctx.fillRect(W / 2 - 4 + rnd() * 8, H - 60 + rnd() * 58, 1, 2 + rnd() * 6);
  }
  // A wide, flat-bottomed dome of blossom clumps.
  const clumps: [number, number, number][] = [];
  for (let i = 0; i < 17; i++) {
    const a = rnd() * Math.PI;
    const rad = 0.2 + 0.8 * Math.sqrt(rnd());
    clumps.push([W / 2 + Math.cos(a) * rad * 80 * (rnd() < 0.5 ? 1 : -1), 74 - Math.sin(a) * rad * 52, 17 + rnd() * 14]);
  }
  crown(ctx, rnd, clumps, hex(col), hex(mix(col2, 0x3a1a28, 0.35)), hex(mix(col, 0xffffff, 0.5)), 50, 230);
  return card(c);
}

/** A sugi: a tall, narrow cone of dark, drooping foliage on a long clean trunk. */
export function sugiCard(seed: number, col: number, col2: number, trunk: number, snow: boolean): THREE.Texture {
  const W = 72;
  const H = 360;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const a = hex(col);
  const b = hex(col2);
  const tr = hex(mix(trunk, 0x8a4a30, 0.4));
  const base = H * 0.78; // the foliage starts here and runs to the point
  ctx.fillStyle = shade(tr, 0.9);
  ctx.fillRect(W / 2 - 3, base - 20, 6, H - base + 20);
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = shade(tr, rnd() < 0.5 ? 0.6 : 1.3, 0.8);
    ctx.fillRect(W / 2 - 3 + rnd() * 5, base + rnd() * (H - base), 1, 3 + rnd() * 8);
  }
  // Half width of the cone at height y: widest low, a spike at the top.
  const half = (y: number) => {
    const u = (base - y) / (base - 6);
    if (u < 0 || u > 1) return 0;
    return (W / 2 - 4) * Math.pow(1 - u, 0.8) * (0.55 + 0.45 * Math.min(1, (1 - u) * 3.5));
  };
  for (let y = 4; y < base; y++) {
    const w = half(y);
    if (w <= 0) continue;
    ctx.fillStyle = shade(b, 0.4);
    ctx.fillRect(W / 2 - w, y, w * 2, 1);
  }
  // Drooping tufts in whorls, lit from the upper left.
  for (let i = 0; i < 1900; i++) {
    const y = 4 + rnd() * (base - 4);
    const w = half(y);
    if (w <= 0) continue;
    const x = W / 2 + (rnd() * 2 - 1) * w;
    const whorl = 0.8 + 0.2 * Math.sin(y * 0.33);
    const light = (0.62 + ((W / 2 - x) / (w + 1)) * 0.2 + (rnd() - 0.5) * 0.3) * whorl;
    ctx.fillStyle = shade(rnd() < 0.5 ? a : b, light);
    ctx.fillRect(x - 1, y - 1, 2 + rnd() * 1.6, 2 + rnd() * 4);
  }
  if (snow) {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = rgb(0.92, 0.94, 0.97, 0.85);
    for (let i = 0; i < 160; i++) ctx.fillRect(W / 2 + (rnd() - 0.5) * 34, 12 + rnd() * (base - 20), 4, 1.5);
    ctx.globalCompositeOperation = 'source-over';
  }
  return card(c);
}

/** A maple: layered, lobed clumps in a rounded crown. */
export function mapleCard(seed: number, col: number, col2: number, tip: number, trunk: number): THREE.Texture {
  const W = 160;
  const H = 208;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const tr = hex(trunk);
  ctx.fillStyle = shade(tr, 0.95);
  ctx.fillRect(W / 2 - 4, 112, 8, H - 112);
  ctx.strokeStyle = shade(tr, 0.85);
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(W / 2, 140);
  ctx.lineTo(W / 2 - 32, 96);
  ctx.moveTo(W / 2, 128);
  ctx.lineTo(W / 2 + 30, 88);
  ctx.stroke();
  const clumps: [number, number, number][] = [];
  // Tiers: wider below, a rounded top.
  for (let t = 0; t < 4; t++) {
    const y = 128 - t * 28;
    const reach = 54 - t * 11;
    for (let k = 0; k < 4 - (t > 2 ? 2 : 0); k++) clumps.push([W / 2 + (rnd() * 2 - 1) * reach, y + (rnd() - 0.5) * 10, 15 + rnd() * 9]);
  }
  crown(ctx, rnd, clumps, hex(col), hex(col2), hex(tip), 60, 240);
  // A few tiny star-shaped leaf marks on the rim.
  ctx.fillStyle = shade(hex(tip), 1.05);
  for (let i = 0; i < 26; i++) {
    const [cx, cy, r] = clumps[Math.floor(rnd() * clumps.length)];
    const ang = rnd() * Math.PI * 2;
    const x = cx + Math.cos(ang) * r * 0.9;
    const y = cy + Math.sin(ang) * r * 0.75;
    ctx.fillRect(x - 2, y - 1, 5, 2);
    ctx.fillRect(x - 1, y - 2, 2, 5);
  }
  return card(c);
}

/** Cards for the sakura in the season the biome is dressed for. */
export function sakuraCards(b: Biome): THREE.Texture[] {
  if (b.bareTrees) return broadleafCards(b, false);
  const s = b.season ?? 'spring';
  if (s === 'autumn') return [sakuraCard(b.seed + 21, 0xc8501e, 0x8a2a14, b.trunkColor), sakuraCard(b.seed + 22, 0xd8802a, 0x9a3a1a, b.trunkColor)];
  if (s === 'summer') return [sakuraCard(b.seed + 21, 0x3e8a2c, 0x2a6a22, b.trunkColor), sakuraCard(b.seed + 22, 0x4a9a34, 0x2e7024, b.trunkColor)];
  const p = b.blossom ?? { color: 0xf4b8cc, color2: 0xe89ab4 };
  return [sakuraCard(b.seed + 21, p.color, p.color2, b.trunkColor), sakuraCard(b.seed + 22, mix(p.color, 0xffffff, 0.3), p.color2, b.trunkColor), sakuraCard(b.seed + 23, p.color2, mix(p.color2, 0xb04a70, 0.4), b.trunkColor)];
}

/** Cards for the sugi (a little blue-green, snow on it in winter). */
export function sugiCards(b: Biome): THREE.Texture[] {
  const snow = b.groundKind === 'snow';
  return [sugiCard(b.seed + 24, 0x2e5a3a, 0x1e4630, b.trunkColor, snow), sugiCard(b.seed + 25, 0x3a6a42, 0x244e34, b.trunkColor, snow)];
}

/** Cards for the Japanese maple that stands in for the broadleaf kind. */
export function mapleCards(b: Biome): THREE.Texture[] {
  if (b.bareTrees) return broadleafCards(b, false);
  const s = b.season ?? 'spring';
  if (s === 'autumn') return [mapleCard(b.seed + 26, 0xd0361c, 0x8a1c14, 0xf0a030, b.trunkColor), mapleCard(b.seed + 27, 0xe0701e, 0xa02a14, 0xf8c040, b.trunkColor)];
  if (s === 'summer') return [mapleCard(b.seed + 26, 0x3e8a2c, 0x246a20, 0x7ab83a, b.trunkColor), mapleCard(b.seed + 27, 0x4a9a34, 0x2c7424, 0x8ac840, b.trunkColor)];
  return [mapleCard(b.seed + 26, 0x7ab83a, 0x4a8a2c, 0xc8503a, b.trunkColor), mapleCard(b.seed + 27, 0x8ac848, 0x56962e, 0xd86a3a, b.trunkColor)];
}
