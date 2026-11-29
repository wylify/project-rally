// Procedural textures painted on canvases at load time: tiling ground
// surfaces, the gravel road, alpha-cut foliage cards and a few props.
// Bilinear filtered with mipmaps, like late-90s console hardware.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { clamp, mulberry32 } from './noise';

type Ctx = CanvasRenderingContext2D;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function toTexture(c: HTMLCanvasElement, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Periodic value noise in [0,1] (tiles every `period` cells). */
function pnoise(x: number, y: number, period: number, seed: number): number {
  const h = (i: number, j: number) => {
    i = ((i % period) + period) % period;
    j = ((j % period) + period) % period;
    let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 2246822519);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let xf = x - xi;
  let yf = y - yi;
  xf = xf * xf * (3 - 2 * xf);
  yf = yf * yf * (3 - 2 * yf);
  const a = h(xi, yi);
  const b = h(xi + 1, yi);
  const c = h(xi, yi + 1);
  const d = h(xi + 1, yi + 1);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}

function pfbm(u: number, v: number, base: number, seed: number, oct = 4): number {
  let s = 0;
  let a = 0.5;
  let p = base;
  for (let i = 0; i < oct; i++) {
    s += pnoise(u * p, v * p, p, seed + i * 31) * a;
    a *= 0.5;
    p *= 2;
  }
  return s / (1 - Math.pow(0.5, oct));
}

/** Fills a size×size image from a per-pixel function returning rgb 0..1. */
function paint(size: number, h: number, f: (u: number, v: number, x: number, y: number) => [number, number, number]): [HTMLCanvasElement, Ctx] {
  const [c, ctx] = makeCanvas(size, h);
  const img = ctx.createImageData(size, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < size; x++) {
      const [r, g, b] = f(x / size, y / h, x, y);
      const i = (y * size + x) * 4;
      img.data[i] = Math.max(0, Math.min(255, r * 255));
      img.data[i + 1] = Math.max(0, Math.min(255, g * 255));
      img.data[i + 2] = Math.max(0, Math.min(255, b * 255));
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return [c, ctx];
}

/** Draws `fn` at (x,y) and its wrapped copies so strokes tile seamlessly. */
function wrapped(w: number, h: number, x: number, y: number, fn: (x: number, y: number) => void): void {
  for (const dx of [-w, 0, w])
    for (const dy of [-h, 0, h]) {
      const px = x + dx;
      const py = y + dy;
      if (px > -24 && px < w + 24 && py > -24 && py < h + 24) fn(px, py);
    }
}

const rgb = (r: number, g: number, b: number, a = 1) =>
  `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;

export type GroundKind = 'grass' | 'snow' | 'sand';

/** Main ground texture. Near-neutral so the biome colour comes from vertex tint. */
export function groundTexture(kind: GroundKind, seed: number): THREE.Texture {
  const S = 256;
  const rnd = mulberry32(seed);
  if (kind === 'grass') {
    const [c, ctx] = paint(S, S, (u, v) => {
      const n = pfbm(u, v, 4, seed);
      const m = pfbm(u, v, 16, seed + 5);
      const l = 0.5 + (n - 0.5) * 0.25 + (m - 0.5) * 0.18;
      const dry = pfbm(u, v, 3, seed + 9);
      return [l * (0.95 + dry * 0.12), l, l * (0.82 - dry * 0.05)];
    });
    for (let i = 0; i < 2600; i++) {
      const x = rnd() * S;
      const y = rnd() * S;
      const len = 2 + rnd() * 5;
      const a = -Math.PI / 2 + (rnd() - 0.5) * 1.6;
      const l = 0.38 + rnd() * 0.38;
      ctx.strokeStyle = rgb(l * 0.92, l, l * 0.7, 0.8);
      ctx.lineWidth = 1;
      wrapped(S, S, x, y, (px, py) => {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
        ctx.stroke();
      });
    }
    // A few pale specks (flowers / seed heads)
    for (let i = 0; i < 120; i++) {
      ctx.fillStyle = rgb(0.85, 0.85, 0.7, 0.8);
      const x = rnd() * S;
      const y = rnd() * S;
      wrapped(S, S, x, y, (px, py) => ctx.fillRect(px, py, 1, 1));
    }
    return toTexture(c);
  }
  if (kind === 'snow') {
    const [c, ctx] = paint(S, S, (u, v) => {
      const n = pfbm(u, v, 4, seed);
      const rip = Math.sin((u * 6 + pfbm(u, v, 2, seed + 3) * 2.5) * Math.PI * 2) * 0.5 + 0.5;
      const l = 0.6 + (n - 0.5) * 0.08 + rip * 0.03;
      return [l * 0.98, l, l * 1.03];
    });
    for (let i = 0; i < 500; i++) {
      ctx.fillStyle = rgb(0.72, 0.74, 0.76);
      const x = rnd() * S;
      const y = rnd() * S;
      wrapped(S, S, x, y, (px, py) => ctx.fillRect(px, py, 1, 1));
    }
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = rgb(0.5, 0.52, 0.56, 0.5);
      const x = rnd() * S;
      const y = rnd() * S;
      wrapped(S, S, x, y, (px, py) => ctx.fillRect(px, py, 1 + Math.floor(rnd() * 2), 1));
    }
    return toTexture(c);
  }
  // sand
  const [c, ctx] = paint(S, S, (u, v) => {
    const n = pfbm(u, v, 4, seed);
    const w = pfbm(u, v, 2, seed + 7);
    const rip = Math.sin((v * 10 + u * 2 + w * 3) * Math.PI * 2);
    const l = 0.6 + (n - 0.5) * 0.16 + rip * 0.035;
    return [l * 1.02, l, l * 0.94];
  });
  for (let i = 0; i < 1400; i++) {
    const l = 0.4 + rnd() * 0.35;
    ctx.fillStyle = rgb(l, l * 0.95, l * 0.88, 0.7);
    const x = rnd() * S;
    const y = rnd() * S;
    wrapped(S, S, x, y, (px, py) => ctx.fillRect(px, py, 1, 1));
  }
  return toTexture(c);
}

/** Loose dirt / pebbles used along the verge. */
export function dirtTexture(seed: number): THREE.Texture {
  const S = 128;
  const rnd = mulberry32(seed);
  const [c, ctx] = paint(S, S, (u, v) => {
    const n = pfbm(u, v, 4, seed);
    const m = pfbm(u, v, 16, seed + 1);
    const l = 0.55 + (n - 0.5) * 0.25 + (m - 0.5) * 0.2;
    return [l * 1.04, l, l * 0.9];
  });
  pebbles(ctx, S, S, rnd, 420, 0.6, 2.2);
  return toTexture(c);
}

function pebbles(ctx: Ctx, w: number, h: number, rnd: () => number, count: number, size: number, sizeVar: number, region?: (x: number) => number, contrast = 1): void {
  for (let i = 0; i < count; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    if (region && rnd() > region(x / w)) continue;
    const r = size + rnd() * sizeVar;
    const l = 0.6 + (rnd() * 0.4 - 0.15) * contrast;
    wrapped(w, h, x, y, (px, py) => {
      ctx.fillStyle = rgb(0.18, 0.16, 0.14, 0.5);
      ctx.beginPath();
      ctx.ellipse(px + 0.7, py + 0.8, r, r * 0.75, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgb(l, l * 0.97, l * 0.92);
      ctx.beginPath();
      ctx.ellipse(px, py, r, r * 0.75, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgb(Math.min(1, l + 0.2), Math.min(1, l + 0.18), Math.min(1, l + 0.14), 0.7);
      ctx.fillRect(px - r * 0.5, py - r * 0.5, Math.max(1, r * 0.6), Math.max(1, r * 0.4));
    });
  }
}

/** Layered rock for steep slopes, sampled with a side projection. */
export function rockTexture(seed: number): THREE.Texture {
  const S = 256;
  const rnd = mulberry32(seed);
  const [c, ctx] = paint(S, S, (u, v) => {
    const n = pfbm(u, v, 4, seed);
    const strata = Math.sin((v * 9 + n * 1.6) * Math.PI * 2) * 0.5 + 0.5;
    const fine = pfbm(u, v, 32, seed + 3);
    const l = 0.46 + strata * 0.12 + (n - 0.5) * 0.22 + (fine - 0.5) * 0.14;
    return [l * 1.02, l, l * 0.96];
  });
  // Cracks
  ctx.lineWidth = 1;
  for (let i = 0; i < 60; i++) {
    let x = rnd() * S;
    let y = rnd() * S;
    ctx.strokeStyle = rgb(0.2, 0.19, 0.18, 0.7);
    for (let k = 0; k < 12; k++) {
      const nx = x + (rnd() - 0.5) * 10;
      const ny = y + rnd() * 8;
      const x0 = x;
      const y0 = y;
      wrapped(S, S, x0, y0, (px, py) => {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + nx - x0, py + ny - y0);
        ctx.stroke();
      });
      x = nx;
      y = ny;
    }
  }
  // Lichen / light patches
  for (let i = 0; i < 200; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const l = 0.65 + rnd() * 0.15;
    ctx.fillStyle = rgb(l, l, l * 0.9, 0.35);
    wrapped(S, S, x, y, (px, py) => ctx.fillRect(px, py, 2 + rnd() * 3, 1 + rnd() * 2));
  }
  return toTexture(c);
}

/** Gravel/dirt road: u runs across (0..1), v along. Worn tyre lines and loose stones. */
export function roadTexture(seed: number, kind: 'gravel' | 'snow' | 'hardpack' | 'tarmac'): THREE.Texture {
  if (kind === 'tarmac') return tarmacTexture(seed);
  const W = 128;
  const H = 256;
  const rnd = mulberry32(seed);
  const ruts = (u: number) => Math.exp(-(((u - 0.3) / 0.075) ** 2)) + Math.exp(-(((u - 0.7) / 0.075) ** 2));
  const [c, ctx] = paint(W, H, (u, v) => {
    const n = pfbm(u, v * 2, 4, seed);
    const m = pfbm(u * 2, v * 4, 8, seed + 2);
    const fine = pfbm(u * 4, v * 8, 16, seed + 3);
    // Washboard corrugations across the road and damp, darker patches.
    const wash = Math.sin(v * Math.PI * 2 * 22 + n * 3) * 0.035 * (1 - ruts(u) * 0.5);
    const damp = Math.max(0, pfbm(u, v, 3, seed + 4) - 0.58) * 0.5;
    let l = 0.58 + (n - 0.5) * 0.3 + (m - 0.5) * 0.2 + (fine - 0.5) * 0.16 + wash - damp;
    const r = ruts(u);
    if (kind === 'snow') {
      l = 0.6 + (n - 0.5) * 0.06 - r * 0.07;
      // Compacted tyre tracks are slightly darker and bluer.
      return [l * 0.97, l, l * 1.04];
    }
    l -= r * 0.12;
    // Edges fade toward loose material.
    const edge = Math.min(u, 1 - u);
    l += (1 - Math.min(1, edge / 0.08)) * 0.05;
    return [l * 1.03, l, l * 0.92];
  });
  // Stones: dense on the crown and edges, sparse in the tyre lines.
  const count = kind === 'snow' ? 250 : kind === 'hardpack' ? 500 : 1100;
  // Potholes: dark hollows with a lighter, broken rim.
  if (kind !== 'snow')
    for (let i = 0; i < (kind === 'gravel' ? 10 : 6); i++) {
      const x = W * (0.15 + rnd() * 0.7);
      const y = rnd() * H;
      const r = 3 + rnd() * 5;
      wrapped(W, H, x, y, (px, py) => {
        ctx.fillStyle = rgb(0.72, 0.68, 0.6, 0.6);
        ctx.beginPath();
        ctx.ellipse(px - 0.8, py - 1, r * 1.15, r * 0.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgb(0.26, 0.23, 0.2, 0.85);
        ctx.beginPath();
        ctx.ellipse(px, py, r, r * 0.68, 0, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  pebbles(ctx, W, H, rnd, Math.round(count * 1.3), 0.5, kind === 'gravel' ? 1.4 : 0.9, (u) => 1 - ruts(u) * 0.7, 1.1);
  if (kind === 'snow') {
    // Tread imprints in the tracks.
    ctx.fillStyle = rgb(0.5, 0.52, 0.58, 0.45);
    for (let y = 0; y < H; y += 4)
      for (const uc of [0.3, 0.7]) {
        ctx.fillRect(uc * W - 4 + (y % 8 ? 1 : 0), y, 3, 1);
        ctx.fillRect(uc * W + 1 - (y % 8 ? 1 : 0), y + 2, 3, 1);
      }
  }
  return toTexture(c);
}

/** Old country tarmac: aggregate, patched repairs, cracks, worn centre line. */
function tarmacTexture(seed: number): THREE.Texture {
  const W = 128;
  const H = 256;
  const rnd = mulberry32(seed);
  const lines = (u: number) => Math.exp(-(((u - 0.3) / 0.09) ** 2)) + Math.exp(-(((u - 0.7) / 0.09) ** 2));
  const [c, ctx] = paint(W, H, (u, v) => {
    const n = pfbm(u, v * 2, 4, seed);
    const fine = pfbm(u * 4, v * 8, 32, seed + 3);
    // Polished, darker wheel lines; lighter, dusty crown and edges.
    let l = 0.52 + (n - 0.5) * 0.12 + (fine - 0.5) * 0.14 - lines(u) * 0.05;
    const edge = Math.min(u, 1 - u);
    l += (1 - Math.min(1, edge / 0.07)) * 0.06;
    return [l, l, l * 1.02];
  });
  // Repair patches.
  for (let i = 0; i < 7; i++) {
    const x = W * (0.05 + rnd() * 0.6);
    const y = rnd() * H;
    const w = 12 + rnd() * 40;
    const h = 10 + rnd() * 40;
    const l = rnd() < 0.5 ? 0.38 + rnd() * 0.06 : 0.6 + rnd() * 0.06;
    ctx.fillStyle = rgb(l, l, l * 1.02, 0.6);
    wrapped(W, H, x, y, (px, py) => ctx.fillRect(px, py, w, h));
  }
  // Cracks.
  ctx.strokeStyle = rgb(0.22, 0.22, 0.23, 0.7);
  for (let i = 0; i < 14; i++) {
    let x = rnd() * W;
    let y = rnd() * H;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 6; k++) {
      x += (rnd() - 0.5) * 14;
      y += (rnd() - 0.3) * 12;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  pebbles(ctx, W, H, rnd, 900, 0.35, 0.5, undefined, 0.6);
  // Faded, broken centre line.
  for (let y = 0; y < H; y += 32) {
    const a = 0.35 + rnd() * 0.35;
    ctx.fillStyle = rgb(0.92, 0.9, 0.82, a);
    ctx.fillRect(W / 2 - 1.5, y, 3, 16);
  }
  return toTexture(c);
}

// ------------------------------------------------------------------ foliage cards

function hex(c: number): [number, number, number] {
  return [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
}

function shade(c: [number, number, number], k: number, a = 1): string {
  return rgb(Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k), a);
}

function cardTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = toTexture(c, false);
  t.anisotropy = 1;
  return t;
}

/** Conifer silhouette with drooping tiers. Trunk at the bottom centre. */
export function pineCard(seed: number, col: number, col2: number, trunk: number, snow: boolean): THREE.Texture {
  const W = 128;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const a = hex(col);
  const b = hex(col2);
  const tr = hex(trunk);
  ctx.fillStyle = shade(tr, 1);
  ctx.fillRect(W / 2 - 4, 150, 8, H - 150);
  ctx.fillStyle = shade(tr, 0.7);
  ctx.fillRect(W / 2 + 1, 150, 3, H - 150);
  const top = 8;
  const bottom = 222;
  const tiers = 7;
  for (let k = 0; k < tiers; k++) {
    // Tier k from the top
    const t0 = k / tiers;
    const y0 = top + Math.pow(t0, 0.95) * (bottom - top) - 6;
    const y1 = top + Math.pow((k + 1) / tiers, 0.95) * (bottom - top) + 10;
    const hw = 8 + ((k + 1) / tiers) * 52;
    // Solid core so the tree reads as dense foliage (and survives mipmapping).
    ctx.fillStyle = shade(b, 0.55);
    ctx.beginPath();
    ctx.moveTo(W / 2, y0);
    ctx.lineTo(W / 2 + hw * 0.8, y1 - 4);
    ctx.lineTo(W / 2 - hw * 0.8, y1 - 4);
    ctx.closePath();
    ctx.fill();
    const n = 300 + k * 60;
    for (let i = 0; i < n; i++) {
      const s = rnd();
      const side = rnd() < 0.5 ? -1 : 1;
      const dx = side * hw * Math.sqrt(rnd()) * (0.4 + 0.6 * s);
      const yy = y0 + (y1 - y0) * (Math.abs(dx) / hw) * (0.6 + rnd() * 0.5) + rnd() * 6;
      const light = 0.75 + (side < 0 ? 0.25 : 0) + (1 - Math.abs(dx) / hw) * 0.15 - (yy - y0) / (y1 - y0) * 0.35 + (rnd() - 0.5) * 0.3;
      const base = rnd() < 0.5 ? a : b;
      ctx.strokeStyle = shade(base, light);
      ctx.lineWidth = 1 + rnd() * 1.5;
      ctx.beginPath();
      const x = W / 2 + dx;
      ctx.moveTo(x, yy);
      ctx.lineTo(x + side * (2 + rnd() * 4), yy + 2 + rnd() * 3);
      ctx.stroke();
      if (snow && yy < y0 + (y1 - y0) * 0.5 && rnd() < 0.18) {
        ctx.fillStyle = rgb(0.92, 0.94, 0.97);
        ctx.fillRect(x - 2, yy - 1, 4 + rnd() * 3, 2);
      }
    }
  }
  return cardTexture(c);
}

/** Broadleaf tree: clustered leafy blobs on a trunk with a couple of branches. */
export function leafyCard(seed: number, col: number, col2: number, trunk: number, birch: boolean): THREE.Texture {
  const W = 128;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const a = hex(col);
  const b = hex(col2);
  const tr = birch ? hex(0xd8d4c8) : hex(trunk);
  ctx.fillStyle = shade(tr, 1);
  ctx.fillRect(W / 2 - 4, 110, 8, H - 110);
  if (birch) {
    ctx.fillStyle = rgb(0.15, 0.15, 0.15);
    for (let y = 115; y < H; y += 6 + rnd() * 8) ctx.fillRect(W / 2 - 4 + rnd() * 3, y, 3 + rnd() * 3, 1.5);
  }
  ctx.strokeStyle = shade(tr, 0.85);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(W / 2, 150);
  ctx.lineTo(W / 2 - 26, 100);
  ctx.moveTo(W / 2, 135);
  ctx.lineTo(W / 2 + 24, 90);
  ctx.stroke();
  const clusters: [number, number, number][] = [];
  for (let i = 0; i < 9; i++) clusters.push([W / 2 + (rnd() - 0.5) * 70, 40 + rnd() * 100, 16 + rnd() * 16]);
  ctx.fillStyle = shade(b, 0.5);
  for (const [cx, cy, r] of clusters) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.85, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const [cx, cy, r] of clusters) {
    for (let i = 0; i < 280; i++) {
      const ang = rnd() * Math.PI * 2;
      const rr = r * Math.sqrt(rnd());
      const x = cx + Math.cos(ang) * rr;
      const y = cy + Math.sin(ang) * rr * 0.85;
      const light = 0.7 + (cy - y) / r * 0.2 + (cx - x) / r * 0.12 + (rnd() - 0.5) * 0.35 + (cy < 80 ? 0.1 : 0);
      ctx.fillStyle = shade(rnd() < 0.55 ? a : b, light);
      ctx.fillRect(x - 1.5, y - 1.5, 2 + rnd() * 2.5, 2 + rnd() * 2);
    }
  }
  return cardTexture(c);
}

function mixHex(a: number, b: number, t: number): number {
  return new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
}

/** Texture variants for the broadleaf species: in leaf, or bare in winter. */
export function broadleafCards(b: Biome, birch: boolean): THREE.Texture[] {
  if (b.bareTrees) return (birch ? [5, 15] : [3, 4]).map((k) => bareCard(b.seed + k, b.trunkColor, birch));
  if (birch) return [leafyCard(b.seed + 5, b.birchLeaf, b.leafColor2, b.trunkColor, true)];
  return [leafyCard(b.seed + 3, b.leafColor, b.leafColor2, b.trunkColor, false), leafyCard(b.seed + 4, b.leafColor2, b.leafColor, b.trunkColor, false)];
}

/** Leafless broadleaf: trunk, forking limbs and fine twigs, a little snow. */
function bareCard(seed: number, trunk: number, birch: boolean): THREE.Texture {
  const W = 256;
  const H = 512;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  // Winter bark reads grey-dark against snow; warm browns look like dead leaves.
  const bark = birch ? hex(0xd8d4c8) : hex(mixHex(trunk, 0x3e3c3e, 0.65));
  const twig = birch ? hex(0x48444a) : bark;
  const snow: [number, number, number, number, number][] = [];
  ctx.lineCap = 'round';
  // One limb from (x, y) heading `ang` (0 = straight up), then its forks.
  const limb = (x: number, y: number, ang: number, len: number, wid: number, depth: number) => {
    const bend = (rnd() - 0.5) * 0.35;
    const mx = x + Math.sin(ang + bend) * len * 0.5;
    const my = y - Math.cos(ang + bend) * len * 0.5;
    const ex = clamp(x + Math.sin(ang) * len, 6, W - 6);
    const ey = Math.max(6, y - Math.cos(ang) * len);
    ctx.strokeStyle = shade(wid > 3.5 ? bark : twig, 0.75 + rnd() * 0.3);
    ctx.lineWidth = wid;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();
    if (wid > 2.5 && Math.abs(ang) > 0.5 && rnd() < 0.5) snow.push([x, y - wid / 2, mx, my - wid / 2, wid * 0.4]);
    if (depth <= 0) return;
    // The limb carries on, with side branches forking off it.
    limb(ex, ey, ang * 0.75 + (rnd() - 0.5) * 0.5, len * (0.68 + rnd() * 0.14), wid * 0.7, depth - 1);
    for (const at of [0.55, 1]) {
      if (at < 1 && rnd() < 0.55) continue;
      const side = rnd() < 0.5 ? -1 : 1;
      const px = at < 1 ? mx : ex;
      const py = at < 1 ? my : ey;
      limb(px, py, ang + side * (0.5 + rnd() * 0.55), len * (0.55 + rnd() * 0.2), wid * 0.55, depth - 1);
    }
  };
  // Trunk, tapering up through the crown.
  const lean = (rnd() - 0.5) * 10;
  ctx.fillStyle = shade(bark, 0.95);
  const base = birch ? 7 : 11;
  ctx.beginPath();
  ctx.moveTo(W / 2 - base, H);
  ctx.lineTo(W / 2 + base, H);
  ctx.lineTo(W / 2 + lean + 3, 190);
  ctx.lineTo(W / 2 + lean - 3, 190);
  ctx.closePath();
  ctx.fill();
  if (birch) {
    ctx.fillStyle = rgb(0.15, 0.15, 0.15);
    for (let y = 230; y < H; y += 10 + rnd() * 18) ctx.fillRect(W / 2 - base + rnd() * base, y, 4 + rnd() * 7, 2.5);
  }
  // Limbs up the trunk, lowest first, and the leader at the top.
  const limbs = birch ? 8 : 6;
  for (let k = 0; k < limbs; k++) {
    const t = k / limbs;
    const y = (birch ? 370 : 380) - t * 180 + (rnd() - 0.5) * 18;
    const side = k % 2 ? 1 : -1;
    const ang = side * (birch ? 0.5 + rnd() * 0.35 : 0.75 + rnd() * 0.45 - t * 0.35);
    limb(W / 2 + lean * (1 - t), y, ang, (birch ? 46 : 62) * (1 - t * 0.25), (birch ? 4 : 6.5) * (1 - t * 0.4), 3);
  }
  limb(W / 2 + lean, 192, (rnd() - 0.5) * 0.3, 58, birch ? 4.5 : 6, 3);
  // Snow lying along the flatter limbs.
  ctx.strokeStyle = rgb(0.93, 0.95, 0.98);
  for (const [x0, y0, x1, y1, w] of snow) {
    ctx.lineWidth = Math.max(1.2, w);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  return thinCardTexture(c);
}

/** Like cardTexture, but for thin shapes: each mip level boosts its alpha so
 *  twigs don't drop below the alpha cut and vanish in the distance. */
function thinCardTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = cardTexture(c);
  const mips: HTMLCanvasElement[] = [c];
  let prev = c;
  while (prev.width > 1 || prev.height > 1) {
    const [m, ctx] = makeCanvas(Math.max(1, prev.width >> 1), Math.max(1, prev.height >> 1));
    ctx.drawImage(prev, 0, 0, m.width, m.height);
    const out = makeCanvas(m.width, m.height);
    const img = ctx.getImageData(0, 0, m.width, m.height);
    const boost = 1 + mips.length * 0.12;
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = Math.min(255, img.data[i] * boost);
    out[1].putImageData(img, 0, 0);
    mips.push(out[0]);
    prev = m; // downscale from the unboosted level, so the boost doesn't compound
  }
  t.mipmaps = mips;
  t.generateMipmaps = false;
  return t;
}

/** Saguaro-style cactus. */
export function cactusCard(seed: number): THREE.Texture {
  const W = 128;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const g = hex(0x5d7a3a);
  const limb = (x: number, y0: number, y1: number, w: number) => {
    for (let i = -w; i <= w; i++) {
      const k = 1 - Math.abs(i) / (w + 1);
      ctx.fillStyle = shade(g, 0.6 + k * 0.6 + (i < 0 ? 0.1 : -0.05) + (Math.abs(i) % 3 === 0 ? -0.12 : 0));
      ctx.fillRect(x + i, y0 + (1 - k) * 4, 1, y1 - y0);
    }
  };
  limb(64, 20, 256, 11);
  // Arms: horizontal stub then up
  const armL = 90 + rnd() * 50;
  ctx.fillStyle = shade(g, 0.85);
  ctx.fillRect(30, armL, 30, 14);
  limb(32, armL - 60, armL + 12, 8);
  const armR = 70 + rnd() * 40;
  ctx.fillRect(70, armR, 28, 14);
  limb(96, armR - 45, armR + 12, 8);
  // Spines, drawn only where the plant already is.
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = rgb(0.9, 0.88, 0.75, 0.8);
  for (let i = 0; i < 260; i++) ctx.fillRect(20 + rnd() * 90, 20 + rnd() * 230, 1, 1);
  ctx.globalCompositeOperation = 'source-over';
  return cardTexture(c);
}

/** Low scrub bush. */
export function shrubCard(seed: number, col: number, dry: boolean): THREE.Texture {
  const W = 128;
  const H = 128;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const a = hex(col);
  ctx.strokeStyle = rgb(0.35, 0.27, 0.2);
  for (let i = 0; i < 14; i++) {
    ctx.lineWidth = 1 + rnd();
    ctx.beginPath();
    ctx.moveTo(W / 2 + (rnd() - 0.5) * 10, H);
    ctx.lineTo(W / 2 + (rnd() - 0.5) * 90, H - 30 - rnd() * 60);
    ctx.stroke();
  }
  for (let i = 0; i < 900; i++) {
    const ang = Math.PI + rnd() * Math.PI;
    const rr = Math.sqrt(rnd());
    const x = W / 2 + Math.cos(ang) * rr * 58;
    const y = H - 6 + Math.sin(ang) * rr * 70;
    const light = 0.65 + (H - y) / H * 0.4 + (rnd() - 0.5) * 0.4;
    ctx.fillStyle = shade(dry && rnd() < 0.4 ? hex(0x8a7a56) : a, light);
    ctx.fillRect(x, y, 2 + rnd() * 2, 2);
  }
  return cardTexture(c);
}

/** A palm: leaning ringed trunk and a crown of drooping, feathered fronds. */
export function palmCard(seed: number, leaf: number, trunk: number): THREE.Texture {
  const W = 256;
  const H = 352;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const t = hex(trunk);
  const g = hex(leaf);
  const lean = (rnd() - 0.5) * 50;
  const top = { x: W / 2 + lean, y: 96 };
  // Trunk, in short rings that taper toward the crown.
  for (let k = 0; k <= 40; k++) {
    const u = k / 40;
    const x = W / 2 + lean * u * u;
    const y = H - (H - top.y) * u;
    const w = 17 - u * 8;
    ctx.fillStyle = shade(t, 0.75 + (k % 2) * 0.3 + rnd() * 0.15);
    ctx.fillRect(x - w / 2, y - 8, w, 8);
  }
  ctx.lineCap = 'round';
  const fronds = 11;
  for (let f = 0; f < fronds; f++) {
    const a = -Math.PI * 1.15 + (f / (fronds - 1)) * Math.PI * 1.3 + (rnd() - 0.5) * 0.25;
    const len = 78 + rnd() * 38;
    const droop = 34 + rnd() * 50;
    const tone = 0.7 + rnd() * 0.55;
    const at = (u: number) => ({ x: top.x + Math.cos(a) * len * u, y: top.y + Math.sin(a) * len * u * 0.8 + droop * u * u });
    for (let k = 1; k <= 22; k++) {
      const u = k / 22;
      const q = at(u);
      const prev = at(u - 1 / 22);
      const dx = q.x - prev.x;
      const dy = q.y - prev.y;
      const l = Math.hypot(dx, dy) || 1;
      const leaflet = 26 * (1 - u * 0.65);
      ctx.strokeStyle = shade(g, tone * (0.85 + rnd() * 0.3));
      ctx.lineWidth = 3.4;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(q.x, q.y);
        ctx.lineTo(q.x + (dx / l) * leaflet * 0.6 - (dy / l) * side * leaflet * 0.7, q.y + (dy / l) * leaflet * 0.6 + (dx / l) * side * leaflet * 0.7 + leaflet * 0.25);
        ctx.stroke();
      }
      ctx.strokeStyle = shade(g, tone * 0.75);
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
    }
  }
  // Coconuts under the crown.
  ctx.fillStyle = shade(t, 0.7);
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(top.x + (rnd() - 0.5) * 16, top.y + 4 + rnd() * 10, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  return thinCardTexture(c);
}

/** Grass tuft card: a fan of blades, optionally with flowers. */
export function tuftCard(seed: number, col: number, flowers: boolean, flowerColors?: number[], snow = false): THREE.Texture {
  if (snow) return dryStalkCard(seed, col);
  const W = 64;
  const H = 64;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const a = hex(col);
  for (let i = 0; i < 70; i++) {
    const x0 = W / 2 + (rnd() - 0.5) * 30;
    const lean = (rnd() - 0.5) * 34;
    const h = 24 + rnd() * 38;
    const light = 0.55 + rnd() * 0.5;
    ctx.strokeStyle = shade(a, light);
    ctx.lineWidth = 1 + rnd() * 1.2;
    ctx.beginPath();
    ctx.moveTo(x0, H);
    ctx.quadraticCurveTo(x0 + lean * 0.3, H - h * 0.6, x0 + lean, H - h);
    ctx.stroke();
  }
  if (flowers) {
    const fc = flowerColors ?? [0xf2e8f0, 0xf2d040, 0xc060c0, 0xe85050];
    for (let i = 0; i < (flowerColors ? 11 : 7); i++) {
      ctx.fillStyle = shade(hex(fc[Math.floor(rnd() * fc.length)]), 1);
      ctx.fillRect(10 + rnd() * 44, 8 + rnd() * 30, 3, 3);
    }
  }
  return cardTexture(c);
}

/** Winter grass: a few separate dry stalks poking out of the snow. */
function dryStalkCard(seed: number, col: number): THREE.Texture {
  const W = 128;
  const H = 128;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const a = hex(col);
  ctx.lineCap = 'round';
  for (let i = 0; i < 13; i++) {
    // Spread along the card so the stalks don't merge into a solid foot.
    const x0 = 22 + (i / 12) * 84 + (rnd() - 0.5) * 8;
    const lean = (rnd() - 0.5) * 36;
    const h = 36 + rnd() * 80;
    ctx.strokeStyle = shade(a, 0.85 + rnd() * 0.45);
    ctx.lineWidth = 1.4 + rnd() * 0.9;
    ctx.beginPath();
    ctx.moveTo(x0, H);
    ctx.quadraticCurveTo(x0 + lean * 0.2, H - h * 0.65, x0 + lean, H - h);
    ctx.stroke();
  }
  return cardTexture(c);
}

// ------------------------------------------------------------------ props

export function strawTexture(seed: number): THREE.Texture {
  const rnd = mulberry32(seed);
  const [c, ctx] = paint(64, 64, (u, v) => {
    const n = pfbm(u, v, 8, seed);
    const l = 0.62 + (n - 0.5) * 0.2;
    return [l * 1.1, l, l * 0.6];
  });
  for (let i = 0; i < 300; i++) {
    const l = 0.5 + rnd() * 0.5;
    ctx.strokeStyle = rgb(l * 1.1, l, l * 0.55, 0.8);
    const x = rnd() * 64;
    const y = rnd() * 64;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 8, y + (rnd() - 0.5) * 3);
    ctx.stroke();
  }
  return toTexture(c);
}

/** Chevron board pointing right (for right-handers). */
export function chevronTexture(): THREE.Texture {
  const [c, ctx] = makeCanvas(128, 64);
  ctx.fillStyle = '#f4f2ea';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#c8202a';
  for (let k = 0; k < 3; k++) {
    const x = 14 + k * 38;
    ctx.beginPath();
    ctx.moveTo(x, 6);
    ctx.lineTo(x + 18, 6);
    ctx.lineTo(x + 38, 32);
    ctx.lineTo(x + 18, 58);
    ctx.lineTo(x, 58);
    ctx.lineTo(x + 20, 32);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, 125, 61);
  return toTexture(c, false);
}

/** Banner text texture (gantries and roadside boards). */
export function bannerTexture(label: string, bg: string, fg = '#fff', w = 256, h = 32): THREE.Texture {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(0, 0, w, h * 0.45);
  ctx.fillStyle = fg;
  ctx.font = `bold ${Math.round(h * 0.72)}px Impact, "Arial Black", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w / 2, h / 2 + 1);
  return toTexture(c, false);
}
