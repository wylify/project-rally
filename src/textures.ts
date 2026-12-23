// Procedural textures painted on canvases at load time: tiling ground
// surfaces, the gravel road, alpha-cut foliage cards and a few props.
// Bilinear filtered with mipmaps, like late-90s console hardware.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { clamp, mulberry32 } from './noise';

type Ctx = CanvasRenderingContext2D;

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

let halfSize = false;

/** ULTRA LOW keeps textures at half size: a quarter of the memory. Applies to textures made from now on. */
export function setHalfTextures(on: boolean): void {
  halfSize = on;
}

export function halfTextures(): boolean {
  return halfSize;
}

/** The canvas a texture is made from: scaled to half when textures are kept
 *  small. Small ones (signs, banners) stay, to remain readable. */
export function sized(c: HTMLCanvasElement): HTMLCanvasElement {
  if (!halfSize || Math.min(c.width, c.height) < 64) return c;
  const [m, ctx] = makeCanvas(c.width >> 1, c.height >> 1);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c, 0, 0, m.width, m.height);
  return m;
}

/** `exact` keeps the canvas as it is (it was put together from sized ones). */
export function toTexture(c: HTMLCanvasElement, repeat = true, exact = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(exact ? c : sized(c));
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Integer hash in [0,1). */
export function hash(i: number, j: number, seed: number): number {
  let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 2246822519);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Periodic value noise in [0,1] (tiles every `period` cells, or `py` along y). */
export function pnoise(x: number, y: number, period: number, seed: number, py = period): number {
  const h = (i: number, j: number) => hash(((i % period) + period) % period, ((j % py) + py) % py, seed);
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

export function pfbm(u: number, v: number, base: number, seed: number, oct = 4): number {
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

/** Ridged fBm: sharp creases where the noise crosses its midpoint. */
export function ridged(u: number, v: number, base: number, seed: number, oct = 4): number {
  let s = 0;
  let a = 0.5;
  let p = base;
  for (let i = 0; i < oct; i++) {
    s += (1 - Math.abs(pnoise(u * p, v * p, p, seed + i * 17) * 2 - 1)) * a;
    a *= 0.5;
    p *= 2;
  }
  return s / (1 - Math.pow(0.5, oct));
}

/**
 * Periodic cellular noise over an n×n grid: distance to the nearest and the
 * second-nearest feature point (in cells), and a random id for the nearest cell.
 */
export function worley(u: number, v: number, n: number, seed: number, out: number[] = [0, 0, 0]): number[] {
  const x = u * n;
  const y = v * n;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let f1 = 9;
  let f2 = 9;
  let id = 0;
  for (let dj = -1; dj <= 1; dj++)
    for (let di = -1; di <= 1; di++) {
      const ci = xi + di;
      const cj = yi + dj;
      const wi = ((ci % n) + n) % n;
      const wj = ((cj % n) + n) % n;
      const px = ci + 0.1 + hash(wi, wj, seed) * 0.8;
      const py = cj + 0.1 + hash(wi, wj, seed + 1) * 0.8;
      const d = Math.hypot(px - x, py - y);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        id = hash(wi, wj, seed + 2);
      } else if (d < f2) f2 = d;
    }
  out[0] = f1;
  out[1] = f2;
  out[2] = id;
  return out;
}

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Fills a size×size image from a per-pixel function returning rgb 0..1. */
export function paint(size: number, h: number, f: (u: number, v: number, x: number, y: number) => [number, number, number]): [HTMLCanvasElement, Ctx] {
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

/**
 * Scales each channel so the image averages `target`: a texture can be as
 * rough as it likes without changing how bright the surface looks overall.
 */
export function normalizeMean(c: HTMLCanvasElement, target: [number, number, number]): void {
  const ctx = c.getContext('2d')!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const s = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    s[0] += d[i];
    s[1] += d[i + 1];
    s[2] += d[i + 2];
  }
  const n = d.length / 4;
  const k = s.map((v, ch) => (target[ch] * 255) / Math.max(1, v / n));
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.min(255, d[i] * k[0]);
    d[i + 1] = Math.min(255, d[i + 1] * k[1]);
    d[i + 2] = Math.min(255, d[i + 2] * k[2]);
  }
  ctx.putImageData(img, 0, 0);
}

/** Draws `fn` at (x,y) and its wrapped copies so strokes tile seamlessly. */
export function wrapped(w: number, h: number, x: number, y: number, fn: (x: number, y: number) => void): void {
  for (const dx of [-w, 0, w])
    for (const dy of [-h, 0, h]) {
      const px = x + dx;
      const py = y + dy;
      if (px > -40 && px < w + 40 && py > -40 && py < h + 40) fn(px, py);
    }
}

export const rgb = (r: number, g: number, b: number, a = 1) =>
  `rgba(${Math.round(clamp(r, 0, 1) * 255)},${Math.round(clamp(g, 0, 1) * 255)},${Math.round(clamp(b, 0, 1) * 255)},${a})`;

/** A short stroke from (x,y) at angle `a`, drawn wrapped. */
function stroke(ctx: Ctx, w: number, h: number, x: number, y: number, a: number, len: number, bend = 0): void {
  wrapped(w, h, x, y, (px, py) => {
    ctx.beginPath();
    ctx.moveTo(px, py);
    const ex = px + Math.cos(a) * len;
    const ey = py + Math.sin(a) * len;
    if (bend) ctx.quadraticCurveTo((px + ex) / 2 + Math.cos(a + Math.PI / 2) * bend, (py + ey) / 2 + Math.sin(a + Math.PI / 2) * bend, ex, ey);
    else ctx.lineTo(ex, ey);
    ctx.stroke();
  });
}

/** A meandering crack: a jagged polyline that thins out, with the odd branch. */
function crack(ctx: Ctx, w: number, h: number, rnd: () => number, x: number, y: number, dir: number, steps: number, step: number, colour: string, width: number): void {
  let a = dir;
  for (let k = 0; k < steps; k++) {
    a += (rnd() - 0.5) * 1.1;
    const nx = x + Math.cos(a) * step * (0.5 + rnd());
    const ny = y + Math.sin(a) * step * (0.5 + rnd());
    const x0 = x;
    const y0 = y;
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(0.6, width * (1 - k / steps));
    wrapped(w, h, x0, y0, (px, py) => {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + nx - x0, py + ny - y0);
      ctx.stroke();
    });
    if (rnd() < 0.12 && steps - k > 3) crack(ctx, w, h, rnd, nx, ny, a + (rnd() < 0.5 ? -1 : 1) * (0.6 + rnd() * 0.6), Math.floor((steps - k) * 0.5), step * 0.8, colour, width * 0.6);
    x = nx;
    y = ny;
  }
}

export type GroundKind = 'grass' | 'snow' | 'sand';

/** Main ground texture. Near-neutral so the biome colour comes from vertex tint. */
export function groundTexture(kind: GroundKind, seed: number): THREE.Texture {
  if (kind === 'snow') return snowGround(seed);
  if (kind === 'sand') return sandGround(seed);
  return grassGround(seed);
}

function grassGround(seed: number): THREE.Texture {
  const S = 512;
  const rnd = mulberry32(seed);
  const [c, ctx] = paint(S, S, (u, v, x, y) => {
    const n = pfbm(u, v, 4, seed, 5);
    const m = pfbm(u, v, 16, seed + 5, 3);
    const clump = pfbm(u, v, 32, seed + 17, 2);
    const dry = pfbm(u, v, 3, seed + 9, 3);
    // Bare, trampled soil showing through in places.
    const soil = smoothstep(0.63, 0.8, pfbm(u, v, 5, seed + 13, 4)) * 0.85;
    const gr = hash(x, y, seed) - 0.5;
    const l = 0.5 + (n - 0.5) * 0.38 + (m - 0.5) * 0.2 + (clump - 0.5) * 0.26 + gr * 0.12;
    const s = 0.42 + (m - 0.5) * 0.3 + gr * 0.22;
    return [mix(l * (0.93 + dry * 0.18), s * 1.2, soil), mix(l, s * 0.9, soil), mix(l * (0.78 - dry * 0.1), s * 0.68, soil)];
  });
  ctx.lineCap = 'round';
  // Blades: shadowed gaps first, then lit blades over them.
  for (let pass = 0; pass < 2; pass++)
    for (let i = 0; i < 6500; i++) {
      const l = pass ? 0.48 + rnd() * 0.42 : 0.16 + rnd() * 0.16;
      ctx.strokeStyle = rgb(l * 0.9, l, l * 0.62, pass ? 0.75 : 0.55);
      ctx.lineWidth = pass ? 0.8 + rnd() * 0.8 : 1.2 + rnd();
      stroke(ctx, S, S, rnd() * S, rnd() * S, -Math.PI / 2 + (rnd() - 0.5) * 1.5, 2 + rnd() * 7, (rnd() - 0.5) * 2);
    }
  // Dead grass and leaf litter in all directions.
  for (let i = 0; i < 1400; i++) {
    const l = 0.55 + rnd() * 0.3;
    ctx.strokeStyle = rgb(l * 1.16, l * 0.98, l * 0.66, 0.65);
    ctx.lineWidth = 0.7 + rnd() * 0.6;
    stroke(ctx, S, S, rnd() * S, rnd() * S, rnd() * Math.PI * 2, 2 + rnd() * 4);
  }
  pebbles(ctx, S, S, rnd, 140, 0.8, 2, undefined, 0.8);
  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = rnd() < 0.6 ? rgb(0.9, 0.9, 0.78, 0.85) : rgb(0.95, 0.86, 0.45, 0.85);
    wrapped(S, S, rnd() * S, rnd() * S, (px, py) => ctx.fillRect(px, py, 1.5, 1.5));
  }
  normalizeMean(c, [0.517, 0.516, 0.401]);
  return toTexture(c);
}

function snowGround(seed: number): THREE.Texture {
  const S = 512;
  const rnd = mulberry32(seed);
  const [c, ctx] = paint(S, S, (u, v, x, y) => {
    const n = pfbm(u, v, 4, seed, 5);
    const warp = pfbm(u, v, 2, seed + 3, 3);
    // Wind-carved ridges (sastrugi) with a lit and a shaded face.
    const ph = (u * 7 + v * 2 + warp * 3.2) * Math.PI * 2;
    const ridge = Math.sin(ph);
    const face = Math.cos(ph) * smoothstep(0.3, 0.7, pfbm(u, v, 3, seed + 6, 3));
    const crust = pfbm(u, v, 32, seed + 8, 2);
    const hollow = smoothstep(0.52, 0.32, n);
    const gr = hash(x, y, seed) - 0.5;
    const l = 0.6 + (n - 0.5) * 0.12 + ridge * 0.012 + face * 0.03 + (crust - 0.5) * 0.06 + gr * 0.05;
    return [l * (0.98 - hollow * 0.03), l, l * (1.02 + hollow * 0.04)];
  });
  // Glints, wind streaks, then grit and the odd twig.
  for (let i = 0; i < 1800; i++) {
    ctx.fillStyle = rgb(1, 1, 1, 0.6 + rnd() * 0.4);
    wrapped(S, S, rnd() * S, rnd() * S, (px, py) => ctx.fillRect(px, py, 1, 1));
  }
  ctx.lineWidth = 1;
  for (let i = 0; i < 400; i++) {
    ctx.strokeStyle = rgb(0.75, 0.78, 0.84, 0.35);
    stroke(ctx, S, S, rnd() * S, rnd() * S, 0.25 + (rnd() - 0.5) * 0.3, 6 + rnd() * 14);
  }
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = rgb(0.38, 0.36, 0.34, 0.45 + rnd() * 0.3);
    wrapped(S, S, rnd() * S, rnd() * S, (px, py) => ctx.fillRect(px, py, 1 + Math.floor(rnd() * 2), 1));
  }
  for (let i = 0; i < 30; i++) {
    ctx.strokeStyle = rgb(0.3, 0.26, 0.22, 0.6);
    ctx.lineWidth = 0.8;
    stroke(ctx, S, S, rnd() * S, rnd() * S, rnd() * Math.PI * 2, 4 + rnd() * 8, (rnd() - 0.5) * 3);
  }
  normalizeMean(c, [0.605, 0.618, 0.636]);
  return toTexture(c);
}

function sandGround(seed: number): THREE.Texture {
  const S = 512;
  const rnd = mulberry32(seed);
  const [c, ctx] = paint(S, S, (u, v, x, y) => {
    const n = pfbm(u, v, 4, seed, 5);
    const w = pfbm(u, v, 2, seed + 7, 3);
    // Ripples: a gentle windward slope and a steep, shaded lee.
    const ph = (v * 14 + u * 3 + w * 4) * Math.PI * 2;
    const lit = Math.cos(ph) * 0.5 + Math.max(0, Math.sin(ph)) * 0.35;
    const strength = smoothstep(0.25, 0.65, pfbm(u, v, 3, seed + 11, 3));
    const damp = smoothstep(0.6, 0.75, pfbm(u, v, 3, seed + 4, 4));
    const gr = hash(x, y, seed) - 0.5;
    const gr2 = hash(x >> 1, y >> 1, seed + 1) - 0.5;
    const l = (0.6 + (n - 0.5) * 0.2 + lit * 0.07 * strength + gr * 0.14 + gr2 * 0.08) * (1 - damp * 0.12);
    return [l * 1.02, l, l * (0.94 - damp * 0.03)];
  });
  for (let i = 0; i < 5000; i++) {
    const l = rnd() < 0.5 ? 0.3 + rnd() * 0.2 : 0.75 + rnd() * 0.25;
    ctx.fillStyle = rgb(l, l * 0.95, l * 0.86, 0.6);
    wrapped(S, S, rnd() * S, rnd() * S, (px, py) => ctx.fillRect(px, py, 1, 1));
  }
  pebbles(ctx, S, S, rnd, 160, 0.6, 1.6, undefined, 1.2);
  // Dry twigs and grass blown across.
  for (let i = 0; i < 50; i++) {
    const l = 0.45 + rnd() * 0.2;
    ctx.strokeStyle = rgb(l * 1.1, l * 0.95, l * 0.75, 0.7);
    ctx.lineWidth = 0.8;
    stroke(ctx, S, S, rnd() * S, rnd() * S, rnd() * Math.PI * 2, 4 + rnd() * 8, (rnd() - 0.5) * 3);
  }
  normalizeMean(c, [0.615, 0.602, 0.566]);
  return toTexture(c);
}

/** Loose dirt / pebbles used along the verge: cracked, clodded earth. */
export function dirtTexture(seed: number): THREE.Texture {
  const S = 256;
  const rnd = mulberry32(seed);
  const cell = [0, 0, 0];
  const [c, ctx] = paint(S, S, (u, v, x, y) => {
    const n = pfbm(u, v, 4, seed, 5);
    const m = pfbm(u, v, 16, seed + 1, 3);
    worley(u, v, 10, seed + 3, cell);
    const dryMask = smoothstep(0.55, 0.7, pfbm(u, v, 3, seed + 6, 3)) * smoothstep(0.3, 0.6, pfbm(u, v, 12, seed + 8, 3));
    const crackK = smoothstep(0.035, 0.0, cell[1] - cell[0]) * dryMask * 0.45;
    const gr = hash(x, y, seed) - 0.5;
    const l = 0.55 + (n - 0.5) * 0.3 + (m - 0.5) * 0.2 + (cell[2] - 0.5) * 0.1 * dryMask + cell[0] * -0.06 * dryMask + gr * 0.16 - crackK * 0.3;
    return [l * 1.05, l, l * 0.88];
  });
  pebbles(ctx, S, S, rnd, 520, 0.6, 2.4, undefined, 1.1);
  ctx.lineCap = 'round';
  for (let i = 0; i < 40; i++) {
    ctx.strokeStyle = rgb(0.25, 0.2, 0.16, 0.7);
    ctx.lineWidth = 0.8 + rnd() * 0.8;
    stroke(ctx, S, S, rnd() * S, rnd() * S, rnd() * Math.PI * 2, 5 + rnd() * 10, (rnd() - 0.5) * 6);
  }
  normalizeMean(c, [0.581, 0.56, 0.509]);
  return toTexture(c);
}

/** Pebbles and stones: irregular polygons with a shadow, a body and a lit facet. */
function pebbles(ctx: Ctx, w: number, h: number, rnd: () => number, count: number, size: number, sizeVar: number, region?: (x: number) => number, contrast = 1): void {
  for (let i = 0; i < count; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    if (region && rnd() > region(x / w)) continue;
    const r = size + Math.pow(rnd(), 1.6) * sizeVar;
    const l = 0.6 + (rnd() * 0.42 - 0.17) * contrast;
    // Stones aren't all the same colour: some warm, some cold grey.
    const hue = (rnd() - 0.5) * 0.14;
    const sides = 5 + Math.floor(rnd() * 3);
    const rot = rnd() * Math.PI;
    const radii = Array.from({ length: sides }, () => 0.7 + rnd() * 0.45);
    const shape = (px: number, py: number, k: number) => {
      ctx.beginPath();
      for (let s = 0; s < sides; s++) {
        const a = rot + (s / sides) * Math.PI * 2;
        const rr = r * radii[s] * k;
        const qx = px + Math.cos(a) * rr;
        const qy = py + Math.sin(a) * rr * 0.8;
        if (s) ctx.lineTo(qx, qy);
        else ctx.moveTo(qx, qy);
      }
      ctx.closePath();
      ctx.fill();
    };
    wrapped(w, h, x, y, (px, py) => {
      ctx.fillStyle = rgb(0.14, 0.12, 0.1, 0.55);
      shape(px + r * 0.3 + 0.4, py + r * 0.35 + 0.5, 1.08);
      ctx.fillStyle = rgb(l * (1 + hue), l * 0.97, l * (0.92 - hue));
      shape(px, py, 1);
      if (r > 1.1) {
        ctx.fillStyle = rgb(Math.min(1, l + 0.2), Math.min(1, l + 0.18), Math.min(1, l + 0.14), 0.65);
        shape(px - r * 0.25, py - r * 0.25, 0.45);
      }
    });
  }
}

/** Layered, fractured rock for steep slopes, sampled with a side projection. */
export function rockTexture(seed: number): THREE.Texture {
  const S = 512;
  const rnd = mulberry32(seed);
  const cell = [0, 0, 0];
  const [c, ctx] = paint(S, S, (u, v, x, y) => {
    const n = pfbm(u, v, 4, seed, 5);
    const strata = Math.sin((v * 9 + n * 1.8) * Math.PI * 2) * 0.5 + 0.5;
    const fine = pfbm(u, v, 48, seed + 3, 3);
    const rid = ridged(u, v, 6, seed + 21, 4);
    // Fractured blocks: each its own tone, lit from one side, darker at the joints.
    // Warped so the blocks are irregular slabs, not paving.
    const wu = u + (pfbm(u, v, 3, seed + 41, 3) - 0.5) * 0.22;
    const wv = v + (pfbm(u, v, 3, seed + 43, 3) - 0.5) * 0.22;
    worley(wu, wv, 5, seed + 5, cell);
    const joint = smoothstep(0.05, 0.0, cell[1] - cell[0]) * smoothstep(0.35, 0.55, pfbm(u, v, 4, seed + 45, 3));
    const facet = (cell[2] - 0.5) * 0.14 - cell[0] * 0.08;
    // Rain streaks running down the face.
    const stain = smoothstep(0.6, 0.9, pnoise(u * 48, v * 3, 48, seed + 31, 3)) * 0.08;
    const gr = hash(x, y, seed) - 0.5;
    const l = 0.5 + strata * 0.12 + (n - 0.5) * 0.26 + (fine - 0.5) * 0.16 + (rid - 0.5) * 0.16 + facet - joint * 0.22 - stain + gr * 0.09;
    const warm = (hash(Math.floor(cell[2] * 997), 0, seed) - 0.5) * 0.08;
    return [l * (1.02 + warm), l, l * (0.96 - warm)];
  });
  // Cracks running mostly down the face.
  for (let i = 0; i < 70; i++) crack(ctx, S, S, rnd, rnd() * S, rnd() * S, Math.PI / 2 + (rnd() - 0.5) * 1.2, 10 + Math.floor(rnd() * 10), 8, rgb(0.14, 0.13, 0.12, 0.75), 1.6);
  // Lichen and pale weathered patches, in clusters.
  for (let k = 0; k < 40; k++) {
    const cx = rnd() * S;
    const cy = rnd() * S;
    const yellow = rnd() < 0.4;
    for (let i = 0; i < 14; i++) {
      const l = 0.68 + rnd() * 0.2;
      ctx.fillStyle = yellow ? rgb(l * 1.02, l * 1.0, l * 0.7, 0.4) : rgb(l, l, l * 0.92, 0.38);
      wrapped(S, S, cx + (rnd() - 0.5) * 22, cy + (rnd() - 0.5) * 16, (px, py) => {
        ctx.beginPath();
        ctx.arc(px, py, 1 + rnd() * 3, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }
  normalizeMean(c, [0.521, 0.511, 0.49]);
  return toTexture(c);
}

const ROAD_MEAN: Record<'gravel' | 'snow' | 'hardpack' | 'tarmac', [number, number, number]> = {
  gravel: [0.555, 0.538, 0.497],
  hardpack: [0.552, 0.536, 0.494],
  snow: [0.566, 0.583, 0.605],
  tarmac: [0.517, 0.516, 0.524],
};

/** Gravel/dirt road: u runs across (0..1), v along. Worn tyre lines and loose stones. */
export function roadTexture(seed: number, kind: 'gravel' | 'snow' | 'hardpack' | 'tarmac'): THREE.Texture {
  if (kind === 'tarmac') return tarmacTexture(seed);
  const W = 256;
  const H = 512;
  const rnd = mulberry32(seed);
  const ruts = (u: number) => Math.exp(-(((u - 0.3) / 0.075) ** 2)) + Math.exp(-(((u - 0.7) / 0.075) ** 2));
  const cell = [0, 0, 0];
  const [c, ctx] = paint(W, H, (u, v, x, y) => {
    const n = pfbm(u, v * 2, 4, seed, 5);
    const m = pfbm(u * 2, v * 4, 8, seed + 2);
    const fine = pfbm(u * 4, v * 8, 16, seed + 3);
    const r = ruts(u);
    const gr = hash(x, y, seed) - 0.5;
    const gr2 = hash(x >> 1, y >> 1, seed + 1) - 0.5;
    if (kind === 'snow') {
      // Packed snow, polished to a glaze in the tyre tracks with grit showing through.
      const l = 0.6 + (n - 0.5) * 0.08 + (fine - 0.5) * 0.05 - r * 0.08 + gr * 0.05 * (1 - r * 0.5);
      return [l * (0.97 - r * 0.02), l, l * (1.04 + r * 0.04)];
    }
    // Washboard corrugations across the road and damp, darker patches.
    const wash = Math.sin(v * Math.PI * 2 * 22 + n * 3) * 0.035 * (1 - r * 0.5);
    const damp = Math.max(0, pfbm(u, v, 3, seed + 4) - 0.58) * 0.5;
    // Loose aggregate everywhere, packed smoother in the tyre lines.
    const agg = (gr * 0.2 + gr2 * 0.14) * (1 - r * 0.55);
    let l = 0.58 + (n - 0.5) * 0.3 + (m - 0.5) * 0.2 + (fine - 0.5) * 0.16 + wash - damp + agg;
    l -= r * 0.13;
    // Faint tread pattern pressed into the ruts.
    const off = Math.abs(u - (u < 0.5 ? 0.3 : 0.7)) * W;
    if (Math.sin(y * 0.9 + off * 0.7) > 0.55) l -= r * 0.035;
    if (kind === 'hardpack') {
      // Dry, sun-baked crust that crazes into plates.
      worley(u, v * 2, 12, seed + 7, cell);
      l -= smoothstep(0.06, 0.0, cell[1] - cell[0]) * 0.18 * (1 - r * 0.6) * smoothstep(0.4, 0.55, n);
    }
    // Edges fade toward loose material.
    const edge = Math.min(u, 1 - u);
    l += (1 - Math.min(1, edge / 0.08)) * 0.06;
    const warm = (pfbm(u, v, 6, seed + 9, 2) - 0.5) * 0.08;
    return [l * (1.03 + warm), l, l * (0.92 - warm)];
  });
  // Potholes: dark hollows with a lighter, broken rim and stones in the bottom.
  if (kind !== 'snow')
    for (let i = 0; i < (kind === 'gravel' ? 7 : 4); i++) {
      const x = W * (0.15 + rnd() * 0.7);
      const y = rnd() * H;
      const r = 8 + rnd() * 12;
      wrapped(W, H, x, y, (px, py) => {
        ctx.fillStyle = rgb(0.74, 0.7, 0.62, 0.35);
        ctx.beginPath();
        ctx.ellipse(px - 1.5, py - 2, r * 1.12, r * 0.78, 0, 0, Math.PI * 2);
        ctx.fill();
        const g = ctx.createRadialGradient(px + r * 0.15, py + r * 0.15, 0, px, py, r);
        g.addColorStop(0, rgb(0.24, 0.21, 0.18, 0.75));
        g.addColorStop(0.7, rgb(0.32, 0.28, 0.24, 0.6));
        g.addColorStop(1, rgb(0.4, 0.36, 0.3, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(px, py, r, r * 0.68, 0, 0, Math.PI * 2);
        ctx.fill();
      });
      pebbles(ctx, W, H, rnd, 6, 0.8, 1.6, undefined, 0.6);
    }
  // Stones: dense on the crown and edges (loose berms), sparse in the tyre lines.
  const count = kind === 'snow' ? 700 : kind === 'hardpack' ? 1800 : 4200;
  pebbles(ctx, W, H, rnd, count, 0.5, kind === 'gravel' ? 1.5 : 1.0, (u) => 1 - ruts(u) * 0.8, 1.15);
  // A few bigger rocks thrown up onto the crown and the edges.
  if (kind === 'gravel') pebbles(ctx, W, H, rnd, 60, 1.6, 1.6, (u) => Math.max(0, 1 - ruts(u) * 1.5), 1);
  if (kind === 'snow') {
    // Tread imprints in the tracks, and scattered grit.
    ctx.fillStyle = rgb(0.48, 0.5, 0.56, 0.45);
    for (let y = 0; y < H; y += 6)
      for (const uc of [0.3, 0.7]) {
        ctx.fillRect(uc * W - 8 + (y % 12 ? 2 : 0), y, 6, 2);
        ctx.fillRect(uc * W + 2 - (y % 12 ? 2 : 0), y + 3, 6, 2);
      }
    for (let i = 0; i < 900; i++) {
      const x = W * (0.2 + rnd() * 0.6);
      ctx.fillStyle = rgb(0.3, 0.28, 0.26, 0.4 + rnd() * 0.3);
      wrapped(W, H, x, rnd() * H, (px, py) => ctx.fillRect(px, py, 1, 1));
    }
  }
  normalizeMean(c, ROAD_MEAN[kind]);
  return toTexture(c);
}

/** Old country tarmac: aggregate, patched repairs, cracks, worn centre line. */
function tarmacTexture(seed: number): THREE.Texture {
  const W = 256;
  const H = 512;
  const rnd = mulberry32(seed);
  const lines = (u: number) => Math.exp(-(((u - 0.3) / 0.09) ** 2)) + Math.exp(-(((u - 0.7) / 0.09) ** 2));
  const cell = [0, 0, 0];
  const [c, ctx] = paint(W, H, (u, v, x, y) => {
    const n = pfbm(u, v * 2, 4, seed, 5);
    const fine = pfbm(u * 4, v * 8, 32, seed + 3);
    const ln = lines(u);
    // Aggregate: grey chips in black binder, worn smooth in the wheel lines.
    const a = hash(x, y, seed);
    const a2 = hash(x >> 1, y >> 1, seed + 1);
    let agg = (a - 0.5) * 0.16 + (a2 - 0.5) * 0.16;
    if (a2 > 0.97) agg += 0.18;
    if (a2 < 0.03) agg -= 0.12;
    agg *= 1 - ln * 0.5;
    let l = 0.52 + (n - 0.5) * 0.14 + (fine - 0.5) * 0.12 - ln * 0.06 + agg;
    // Crazed, crocodile-skin cracking in old patches.
    const old = smoothstep(0.6, 0.7, pfbm(u, v * 2, 3, seed + 8, 3));
    if (old > 0) {
      worley(u, v * 2, 26, seed + 4, cell);
      l -= smoothstep(0.08, 0.0, cell[1] - cell[0]) * 0.22 * old;
    }
    // Crumbling, gravelly edges.
    const edge = Math.min(u, 1 - u) + (pfbm(u, v * 2, 8, seed + 6, 3) - 0.5) * 0.05;
    const rag = 1 - smoothstep(0.02, 0.075, edge);
    l += rag * (0.07 + (a - 0.5) * 0.25);
    return [l * (1 + rag * 0.04), l, l * (1.02 - rag * 0.05)];
  });
  // Repair patches: newer, darker tar or old pale ones, with a sealed seam.
  for (let i = 0; i < 9; i++) {
    const x = W * (0.05 + rnd() * 0.6);
    const y = rnd() * H;
    const w = 24 + rnd() * 80;
    const h = 20 + rnd() * 80;
    const l = rnd() < 0.5 ? 0.36 + rnd() * 0.06 : 0.6 + rnd() * 0.06;
    ctx.fillStyle = rgb(l, l, l * 1.02, 0.35);
    wrapped(W, H, x, y, (px, py) => ctx.fillRect(px, py, w, h));
    ctx.strokeStyle = rgb(0.18, 0.18, 0.19, 0.4);
    ctx.lineWidth = 1.5;
    wrapped(W, H, x, y, (px, py) => ctx.strokeRect(px, py, w, h));
  }
  // Cracks, and long glossy tar snakes where they were sealed.
  for (let i = 0; i < 22; i++) crack(ctx, W, H, rnd, rnd() * W, rnd() * H, Math.PI / 2 + (rnd() - 0.5) * 2, 8 + Math.floor(rnd() * 8), 12, rgb(0.2, 0.2, 0.21, 0.75), 1.6);
  for (let i = 0; i < 8; i++) crack(ctx, W, H, rnd, rnd() * W, rnd() * H, Math.PI / 2 + (rnd() - 0.5) * 0.6, 14, 16, rgb(0.1, 0.1, 0.11, 0.65), 3.2);
  // Oil drips down the middle of each lane.
  for (let i = 0; i < 16; i++) {
    const x = W * (rnd() < 0.5 ? 0.5 : rnd() < 0.5 ? 0.15 : 0.85) + (rnd() - 0.5) * 14;
    const y = rnd() * H;
    const r = 3 + rnd() * 8;
    wrapped(W, H, x, y, (px, py) => {
      const g = ctx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, 'rgba(10,10,12,0.4)');
      g.addColorStop(1, 'rgba(10,10,12,0)');
      ctx.fillStyle = g;
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
  pebbles(ctx, W, H, rnd, 500, 0.5, 0.9, (u) => 0.25 + (1 - Math.min(1, Math.min(u, 1 - u) / 0.06)) * 0.75, 0.7);
  // Faded, broken centre line with the aggregate showing through.
  for (let y = 0; y < H; y += 64) {
    const a = 0.4 + rnd() * 0.35;
    ctx.fillStyle = rgb(0.92, 0.9, 0.82, a);
    ctx.fillRect(W / 2 - 3, y, 6, 32);
  }
  for (let i = 0; i < 1600; i++) {
    const l = 0.3 + rnd() * 0.2;
    ctx.fillStyle = rgb(l, l, l, 0.6);
    ctx.fillRect(W / 2 - 3 + rnd() * 6, rnd() * H, 1, 1);
  }
  normalizeMean(c, ROAD_MEAN.tarmac);
  return toTexture(c);
}

// ------------------------------------------------------------------ foliage cards

function hex(c: number): [number, number, number] {
  return [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
}

function shade(c: [number, number, number], k: number, a = 1): string {
  return rgb(Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k), a);
}

/** Furrowed bark down a trunk rectangle: dark fissures, lit ridges. */
function bark(ctx: Ctx, rnd: () => number, x: number, y: number, w: number, h: number, col: [number, number, number]): void {
  for (let i = 0; i < h / 3; i++) {
    const bx = x + rnd() * w;
    const by = y + rnd() * h;
    ctx.fillStyle = rnd() < 0.6 ? shade(col, 0.5, 0.8) : shade(col, 1.3, 0.7);
    ctx.fillRect(bx, by, 1, 3 + rnd() * 9);
  }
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
  bark(ctx, rnd, W / 2 - 4, 150, 8, H - 150, tr);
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
  if (!birch) bark(ctx, rnd, W / 2 - 4, 110, 8, H - 110, tr);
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
  for (let i = 0; i < 12; i++) clusters.push([W / 2 + (rnd() - 0.5) * 72, 36 + rnd() * 104, 13 + rnd() * 15]);
  // Shadowed core, darkest low and inside the crown.
  for (const [cx, cy, r] of clusters) {
    const g = ctx.createRadialGradient(cx - r * 0.2, cy - r * 0.3, r * 0.1, cx, cy, r);
    g.addColorStop(0, shade(b, 0.62));
    g.addColorStop(1, shade(b, 0.36));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.85, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const [cx, cy, r] of clusters) {
    for (let i = 0; i < 300; i++) {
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
export function thinCardTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = cardTexture(c);
  const base = t.image as HTMLCanvasElement;
  const mips: HTMLCanvasElement[] = [base];
  let prev = base;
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
  const S = 128;
  const rnd = mulberry32(seed);
  const [c, ctx] = paint(S, S, (u, v, x, y) => {
    const n = pfbm(u, v, 8, seed);
    const l = 0.6 + (n - 0.5) * 0.24 + (hash(x, y, seed) - 0.5) * 0.1;
    return [l * 1.1, l, l * 0.6];
  });
  // Stalks, mostly lying one way, a few darker damp ones.
  for (let i = 0; i < 1400; i++) {
    const l = rnd() < 0.15 ? 0.3 + rnd() * 0.15 : 0.5 + rnd() * 0.5;
    ctx.strokeStyle = rgb(l * 1.1, l, l * 0.55, 0.8);
    ctx.lineWidth = 0.6 + rnd() * 0.8;
    stroke(ctx, S, S, rnd() * S, rnd() * S, (rnd() - 0.5) * 0.7, 4 + rnd() * 12, (rnd() - 0.5) * 2);
  }
  normalizeMean(c, [0.698, 0.636, 0.376]);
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
  grime(ctx, 128, 64, 31);
  return toTexture(c, false);
}

/** Road dirt and wear on a painted sign: splashes low down, rust spots, chips. */
function grime(ctx: Ctx, w: number, h: number, seed: number, rust = true): void {
  const rnd = mulberry32(seed);
  const g = ctx.createLinearGradient(0, h * 0.5, 0, h);
  g.addColorStop(0, 'rgba(110,92,68,0)');
  g.addColorStop(1, 'rgba(110,92,68,0.35)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < (w * h) / 40; i++) {
    const low = Math.pow(rnd(), 0.6);
    ctx.fillStyle = rnd() < 0.7 ? `rgba(96,78,56,${0.15 + rnd() * 0.3})` : `rgba(255,255,255,${0.1 + rnd() * 0.15})`;
    ctx.fillRect(rnd() * w, low * h, 0.6 + rnd() * 1.4, 0.6 + rnd());
  }
  for (let i = 0; i < (rust ? 6 : 0); i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = 1 + rnd() * 2.5;
    ctx.fillStyle = 'rgba(120,64,30,0.55)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(120,64,30,0.25)';
    ctx.fillRect(x - 0.5, y, 1, 3 + rnd() * 8);
  }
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
  grime(ctx, w, h, label.length * 13 + w, false);
  return toTexture(c, false);
}

/** A split's board: the word over a big number. */
export function splitTexture(label: string, bg: string): THREE.Texture {
  const [word, no] = label.split(' ');
  const [c, ctx] = makeCanvas(64, 64);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = ctx.fillStyle = '#fff';
  ctx.lineWidth = 3;
  ctx.strokeRect(2.5, 2.5, 59, 59);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 17px Impact, "Arial Black", sans-serif';
  ctx.fillText(word, 32, 13);
  ctx.font = 'bold 44px Impact, "Arial Black", sans-serif';
  ctx.fillText(no, 32, 41);
  grime(ctx, 64, 64, 71, false);
  return toTexture(c, false);
}

/** Italian cypress: a tall, dark, narrow flame of tight foliage on a short trunk. */
export function cypressCard(seed: number, col: number, col2: number, trunk: number, snow: boolean): THREE.Texture {
  const W = 64;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const a = hex(col);
  const b = hex(col2);
  ctx.fillStyle = shade(hex(trunk), 0.8);
  ctx.fillRect(W / 2 - 2, H - 18, 4, 18);
  // Half width of the column at height y: swelling a third of the way up, to a point.
  const half = (y: number) => {
    const u = (H - 12 - y) / (H - 16);
    if (u < 0 || u > 1) return 0;
    return (W / 2 - 6) * Math.pow(Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.5), 0.6) * Math.pow(1 - u, 0.55) * 1.35;
  };
  for (let y = 4; y < H - 12; y += 1) {
    const w = half(y);
    if (w <= 0) continue;
    ctx.fillStyle = shade(b, 0.42);
    ctx.fillRect(W / 2 - w, y, w * 2, 1);
  }
  // Scaly tufts, lit from the upper left.
  for (let i = 0; i < 2600; i++) {
    const y = 4 + rnd() * (H - 18);
    const w = half(y);
    if (w <= 0) continue;
    const x = W / 2 + (rnd() * 2 - 1) * w;
    const light = 0.6 + ((W / 2 - x) / (w + 1)) * 0.18 + (rnd() - 0.5) * 0.35;
    ctx.fillStyle = shade(rnd() < 0.5 ? a : b, light);
    ctx.fillRect(x - 1, y - 1, 2 + rnd() * 1.5, 2 + rnd() * 2);
  }
  if (snow) {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = rgb(0.92, 0.94, 0.97, 0.85);
    for (let i = 0; i < 160; i++) ctx.fillRect(W / 2 + (rnd() - 0.6) * 20, 10 + rnd() * (H - 40), 3, 1.5);
    ctx.globalCompositeOperation = 'source-over';
  }
  return cardTexture(c);
}

/** Rainforest giant for weak devices: the 3D tree's look painted on a card.
 *  Solid, lit clumps with a scalloped rim and no thin strands, so nothing
 *  shimmers or pops as the mips and angles change. */
export function jungleCard(seed: number, col: number, col2: number, trunk: number): THREE.Texture {
  const W = 256;
  const H = 384;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const a = hex(col);
  const b = hex(col2);
  const t = hex(mixHex(trunk, 0xb8b0a0, 0.35));
  const lean = (rnd() - 0.5) * 14;
  const cx0 = W / 2;
  const trunkTop = 150;
  const xAt = (y: number) => cx0 + lean * Math.pow(1 - (y - trunkTop) / (H - trunkTop), 2) * -1;
  // Trunk: a lit-left, shaded-right cylinder, widening into buttress sails.
  const trunkPath = () => {
    ctx.beginPath();
    ctx.moveTo(xAt(H) - 34, H);
    ctx.bezierCurveTo(xAt(H) - 14, H - 14, xAt(H - 60) - 8, H - 50, xAt(H - 90) - 6, H - 100);
    ctx.lineTo(xAt(trunkTop) - 5, trunkTop);
    ctx.lineTo(xAt(trunkTop) + 5, trunkTop);
    ctx.lineTo(xAt(H - 90) + 6, H - 100);
    ctx.bezierCurveTo(xAt(H - 60) + 8, H - 50, xAt(H) + 14, H - 14, xAt(H) + 34, H);
    ctx.closePath();
  };
  trunkPath();
  const grad = ctx.createLinearGradient(cx0 - 30, 0, cx0 + 30, 0);
  grad.addColorStop(0, shade(t, 0.9));
  grad.addColorStop(0.55, shade(t, 0.74));
  grad.addColorStop(1, shade(t, 0.5));
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.save();
  trunkPath();
  ctx.clip();
  bark(ctx, rnd, cx0 - 40, trunkTop, 80, H - trunkTop, t);
  // Earth and moss at the foot.
  const foot = ctx.createLinearGradient(0, H - 90, 0, H);
  foot.addColorStop(0, 'rgba(74,90,42,0)');
  foot.addColorStop(0.5, 'rgba(74,90,42,0.3)');
  foot.addColorStop(1, 'rgba(70,58,34,0.6)');
  ctx.fillStyle = foot;
  ctx.fillRect(0, H - 90, W, 90);
  ctx.restore();
  // Limbs out under the crown.
  ctx.strokeStyle = shade(t, 0.62);
  ctx.lineCap = 'round';
  ctx.lineWidth = 6;
  ctx.beginPath();
  for (const sd of [-1, 1]) {
    ctx.moveTo(xAt(trunkTop), trunkTop + 8);
    ctx.quadraticCurveTo(xAt(trunkTop) + sd * 30, trunkTop - 8, xAt(trunkTop) + sd * (62 + rnd() * 20), 100 + rnd() * 10);
  }
  ctx.stroke();
  // Crown: a flat umbrella of clumps, drawn back to front, each lit from above.
  const clumps: [number, number, number][] = [];
  const mid = xAt(trunkTop);
  for (let k = 0; k < 12; k++) {
    const u = k / 11;
    const x = mid + (u - 0.5) * 200 + (rnd() - 0.5) * 20;
    const y = 84 + Math.abs(u - 0.5) * 40 + (rnd() - 0.5) * 20;
    clumps.push([x, y, 40 + rnd() * 14 - Math.abs(u - 0.5) * 18]);
  }
  for (let k = 0; k < 6; k++) clumps.push([mid + (rnd() - 0.5) * 130, 38 + rnd() * 20, 34 + rnd() * 12]);
  for (let k = 0; k < 3; k++) clumps.push([mid + (rnd() - 0.5) * 70, 70 + rnd() * 14, 36 + rnd() * 8]);
  clumps.sort((p, q) => q[1] - p[1]);
  for (const [x, y, r] of clumps) {
    const tint = rnd() < 0.5 ? a : b;
    // Scalloped body: many overlapping lobes keep the rim leafy, never smooth or thin.
    const lobes = 11;
    const g = ctx.createLinearGradient(0, y - r * 0.6, 0, y + r * 0.6);
    g.addColorStop(0, shade(tint, 1.05));
    g.addColorStop(0.5, shade(tint, 0.68));
    g.addColorStop(1, shade(tint, 0.3));
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let q = 0; q < lobes; q++) {
      const ang = (q / lobes) * Math.PI * 2;
      const rr = r * (0.82 + rnd() * 0.22);
      ctx.moveTo(x + Math.cos(ang) * rr * 0.75 + rr * 0.34, y + Math.sin(ang) * rr * 0.45);
      ctx.arc(x + Math.cos(ang) * rr * 0.75, y + Math.sin(ang) * rr * 0.45, rr * 0.34, 0, Math.PI * 2);
    }
    ctx.moveTo(x + r * 0.7, y);
    ctx.ellipse(x, y, r * 0.78, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Leaf speckle across the lit upper half.
    ctx.save();
    ctx.clip();
    for (let q = 0; q < 110; q++) {
      const ang = rnd() * Math.PI * 2;
      const rr = r * 0.85 * Math.sqrt(rnd());
      const px = x + Math.cos(ang) * rr;
      const py = y + Math.sin(ang) * rr * 0.55;
      const lit = 0.55 + ((y - py) / r) * 0.7 + (rnd() - 0.5) * 0.35;
      ctx.fillStyle = shade(rnd() < 0.5 ? a : b, lit);
      ctx.fillRect(px - 1.5, py - 1, 3 + rnd() * 2, 2 + rnd());
    }
    ctx.restore();
  }
  return cardTexture(c);
}

/** A clump of bamboo: slender jointed canes fanning up out of one root,
 *  arching over at the top under sprays of narrow leaves. */
export function bambooCard(seed: number, col: number, col2: number): THREE.Texture {
  const W = 256;
  const H = 448;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const a = hex(col);
  const b = hex(col2);
  const cane = hex(0x8aa040);
  const canes: { pts: [number, number][]; w: number }[] = [];
  const n = 13 + Math.floor(rnd() * 5);
  for (let k = 0; k < n; k++) {
    // Fanned out from one root into a vase: the outer canes lean and arch most.
    const spread = (k / (n - 1)) * 2 - 1 + (rnd() - 0.5) * 0.25;
    const x0 = W / 2 + spread * 14;
    const top = 14 + Math.abs(spread) * 90 + rnd() * 50;
    const pts: [number, number][] = [];
    for (let t = 0; t <= 1.0001; t += 1 / 26) {
      const y = H - t * (H - top);
      const x = x0 + spread * Math.pow(t, 1.7) * W * 0.36;
      // Tips nod over.
      pts.push([x + spread * Math.pow(t, 6) * 14, y + Math.pow(t, 5) * 30 * Math.abs(spread)]);
    }
    canes.push({ pts, w: 3 + rnd() * 2.2 });
  }
  // Canes, the back ones darker; a dark joint every so often.
  canes.forEach((cn, k) => {
    const dark = 0.6 + ((k * 7) % n / n) * 0.4;
    for (let i = 0; i < cn.pts.length - 1; i++) {
      const [x0, y0] = cn.pts[i];
      const [x1, y1] = cn.pts[i + 1];
      const w = cn.w * (1 - (i / cn.pts.length) * 0.65);
      ctx.strokeStyle = shade(cane, dark * (0.92 + ((i * 7) % 3) * 0.05));
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      if (i % 2 === 1) {
        ctx.fillStyle = shade(cane, dark * 0.5);
        ctx.fillRect(x1 - w / 2 - 0.5, y1 - 1, w + 1, 2);
      }
    }
  });
  // Feathery sprays of narrow leaves off the upper half, hanging down and out.
  for (const cn of canes) {
    for (let i = Math.floor(cn.pts.length * 0.45); i < cn.pts.length; i++) {
      const [x, y] = cn.pts[i];
      const sprays = 1 + Math.floor(rnd() * 2.2);
      for (let s = 0; s < sprays; s++) {
        const side = rnd() < 0.5 ? -1 : 1;
        const fan = 3 + Math.floor(rnd() * 3);
        const light = 0.66 + (1 - y / H) * 0.4 + (rnd() - 0.5) * 0.3;
        ctx.fillStyle = shade(rnd() < 0.5 ? a : b, light);
        for (let f = 0; f < fan; f++) {
          const len = 8 + rnd() * 6;
          // Pointing out and drooping: from level to 60° down.
          const ang = side > 0 ? 0.15 + f * 0.25 + rnd() * 0.2 : Math.PI - 0.15 - f * 0.25 - rnd() * 0.2;
          ctx.save();
          ctx.translate(x + side * 1.5, y);
          ctx.rotate(ang);
          ctx.beginPath();
          ctx.ellipse(len / 2, 0, len / 2, 1.2 + rnd() * 0.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }
  }
  return thinCardTexture(c);
}

/** Groomed snow: fine corduroy ridges down the run, one groomer's pass wide. */
let corduroyTex: THREE.Texture | null = null;
export function corduroyTexture(): THREE.Texture {
  if (corduroyTex) return corduroyTex;
  const W = 64;
  const H = 32;
  const [c, ctx] = makeCanvas(W, H);
  const img = ctx.createImageData(W, H);
  const rnd = mulberry32(4242);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      // Ridges every 2 px; a darker seam where two passes meet; a little sparkle.
      let v = x % 4 < 2 ? 1 : 0.9;
      if (x < 2 || x > W - 3) v *= 0.84;
      v *= 0.97 + rnd() * 0.05;
      const k = (y * W + x) * 4;
      img.data[k] = Math.min(255, 236 * v);
      img.data[k + 1] = Math.min(255, 242 * v);
      img.data[k + 2] = Math.min(255, 252 * v);
      img.data[k + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return (corduroyTex = toTexture(c, true));
}

/** Tree cards packed into one texture: `rects[k]` is [u0, v0, du, dv] of texture k. */
export interface CardAtlas {
  tex: THREE.Texture;
  rects: [number, number, number, number][];
}

/**
 * Packs card textures into one, so every tree can be drawn with one material.
 * Places snap to a 64 px grid, so each mip level is the cards' own mips laid
 * side by side (keeping the thin cards' alpha-boosted mips); past 64 px the
 * whole sheet shrinks.
 */
export function packCards(texs: THREE.Texture[]): CardAtlas {
  const U = 64;
  const items = texs.map((t, k) => {
    const c = t.image as HTMLCanvasElement;
    return { k, c, w: c.width, h: c.height, sw: Math.ceil(c.width / U) * U, sh: Math.ceil(c.height / U) * U, x: 0, y: 0, mips: (t.mipmaps ?? []) as HTMLCanvasElement[] };
  });
  // Shelf packing, tallest first.
  const order = [...items].sort((a, b) => b.sh - a.sh || b.sw - a.sw);
  let W = 512;
  const area = items.reduce((s, it) => s + it.sw * it.sh, 0);
  while (W * W < area * 1.3 && W < 4096) W *= 2;
  let H = 0;
  for (;;) {
    let x = 0;
    let y = 0;
    let shelf = 0;
    for (const it of order) {
      if (x + it.sw > W) {
        x = 0;
        y += shelf;
        shelf = 0;
      }
      it.x = x;
      it.y = y;
      x += it.sw;
      shelf = Math.max(shelf, it.sh);
    }
    H = y + shelf;
    if (H <= W || W >= 4096) break;
    W *= 2;
  }
  let AH = 64;
  while (AH < H) AH *= 2;
  const levels: HTMLCanvasElement[] = [];
  const [c0, x0] = makeCanvas(W, AH);
  for (const it of items) x0.drawImage(it.c, it.x, it.y);
  levels.push(c0);
  // Each card's own mips at each level, down to the grid size.
  let prevs = items.map((it) => it.c);
  for (let L = 1; (W >> L) >= 1 || (AH >> L) >= 1; L++) {
    const lw = Math.max(1, W >> L);
    const lh = Math.max(1, AH >> L);
    const [c, ctx] = makeCanvas(lw, lh);
    if (L <= 6) {
      prevs = items.map((it, i) => {
        const own = it.mips[L];
        if (own) return own;
        const [m, mctx] = makeCanvas(Math.max(1, it.w >> L), Math.max(1, it.h >> L));
        mctx.drawImage(prevs[i], 0, 0, m.width, m.height);
        return m;
      });
      items.forEach((it, i) => ctx.drawImage(prevs[i], it.x >> L, it.y >> L));
    } else ctx.drawImage(levels[L - 1], 0, 0, lw, lh);
    levels.push(c);
    if (lw === 1 && lh === 1) break;
  }
  const tex = toTexture(c0, false, true);
  tex.anisotropy = 1;
  tex.mipmaps = levels;
  tex.generateMipmaps = false;
  // Half a texel in from each edge; v is flipped (the image is uploaded upside down).
  const rects = items.map((it) => [(it.x + 0.5) / W, 1 - (it.y + it.h - 0.5) / AH, (it.w - 1) / W, (it.h - 1) / AH] as [number, number, number, number]);
  return { tex, rects };
}
