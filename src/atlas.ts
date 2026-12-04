// Surfaces for man-made things: one 4×4 atlas of seamless tiles (render,
// boards, stone, brick, roof tiles, slate, corrugated metal...). Geometry
// built with GB picks a cell per triangle and gets UVs in metres, so walls,
// roofs and fences carry real-looking material while the biome palette still
// sets their colour through vertex tint. Tiles are near-neutral grey with the
// same mean brightness, so a surface swap never changes how light a wall is.

import * as THREE from 'three';
import { mulberry32 } from './noise';
import { hash, makeCanvas, normalizeMean, paint, pfbm, pnoise, rgb, smoothstep, worley, wrapped, halfTextures, sized } from './textures';

export const SURF = {
  GRAIN: 0,
  PLASTER: 1,
  BOARDS: 2,
  CLAPBOARD: 3,
  STONE: 4,
  BRICK: 5,
  TILES: 6,
  SLATE: 7,
  METAL: 8,
  SNOW: 9,
  CONCRETE: 10,
  STEEL: 11,
  GLASS: 12,
  DRYSTONE: 13,
  TIMBER: 14,
  SHINGLE: 15,
} as const;
export type Surf = (typeof SURF)[keyof typeof SURF];

/** Metres covered by one repeat of each surface. */
export const SURF_SIZE: number[] = [3, 3, 2, 2, 2.4, 1.6, 2, 2, 2.4, 4, 3, 1.6, 1.2, 1.8, 1.6, 1.6];

/** Atlas layout, shared with the shader (see ATLAS in retro.ts). */
export const ATLAS_CELLS = 4;
const CELL = 256;
const PAD = 16;
const T = CELL - PAD * 2; // painted tile size

type Ctx = CanvasRenderingContext2D;
const MEAN = 0.625;
const grey = (c: HTMLCanvasElement, warm = 0) => normalizeMean(c, [MEAN * (1 + warm), MEAN, MEAN * (1 - warm)]);

/** Multiplies a seamless grain into a finished tile: mottling plus per-pixel grit. */
function grit(c: HTMLCanvasElement, seed: number, mottle: number, fine: number, base = 4): void {
  const ctx = c.getContext('2d')!;
  const img = ctx.getImageData(0, 0, T, T);
  const d = img.data;
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      const u = x / T;
      const v = y / T;
      const k = 1 + (pfbm(u, v, base, seed, 4) - 0.5) * mottle + (hash(x, y, seed) - 0.5) * fine;
      const i = (y * T + x) * 4;
      d[i] *= k;
      d[i + 1] *= k;
      d[i + 2] *= k;
    }
  ctx.putImageData(img, 0, 0);
}

/** Dirty water streaks running down from the top of the tile. */
function streaks(ctx: Ctx, rnd: () => number, count: number, dark: number, alpha: number): void {
  for (let i = 0; i < count; i++) {
    const x = rnd() * T;
    const y = rnd() * T;
    const len = 20 + rnd() * 90;
    const w = 1 + rnd() * 4;
    const g = ctx.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, rgb(dark, dark * 0.96, dark * 0.9, alpha));
    g.addColorStop(1, rgb(dark, dark * 0.96, dark * 0.9, 0));
    ctx.fillStyle = g;
    wrapped(T, T, x, y, (px, py) => ctx.fillRect(px, py, w, len));
  }
}

/** Rows of courses that tile: `n` heights summing to T, jittered. */
function courses(rnd: () => number, n: number, jitter: number): number[] {
  const raw = Array.from({ length: n }, () => 1 + (rnd() - 0.5) * jitter);
  const s = raw.reduce((a, b) => a + b, 0);
  return raw.map((r) => (r / s) * T);
}

// ------------------------------------------------------------------ tiles

function grain(seed: number): HTMLCanvasElement {
  const rnd = mulberry32(seed);
  const [c, ctx] = paint(T, T, (u, v, x, y) => {
    const l = 0.6 + (pfbm(u, v, 3, seed, 5) - 0.5) * 0.24 + (pfbm(u, v, 24, seed + 1, 3) - 0.5) * 0.12 + (hash(x, y, seed) - 0.5) * 0.1;
    return [l, l, l];
  });
  streaks(ctx, rnd, 30, 0.3, 0.18);
  grey(c, 0.02);
  return c;
}

function plaster(seed: number): HTMLCanvasElement {
  const rnd = mulberry32(seed);
  const [c, ctx] = paint(T, T, (u, v, x, y) => {
    // Lumpy hand-thrown render, patchy where it was repainted or got damp.
    const bump = pfbm(u, v, 32, seed + 2, 3);
    const patch = pfbm(u, v, 3, seed, 4);
    const damp = smoothstep(0.58, 0.72, pfbm(u, v, 4, seed + 5, 4));
    const l = 0.66 + (bump - 0.5) * 0.22 + (patch - 0.5) * 0.07 + (hash(x, y, seed) - 0.5) * 0.1 - damp * 0.04;
    return [l, l * 0.99, l * 0.96];
  });
  // Spalled patches where the render came away.
  for (let i = 0; i < 2; i++) {
    const x = rnd() * T;
    const y = rnd() * T;
    const r = 4 + rnd() * 7;
    wrapped(T, T, x, y, (px, py) => {
      ctx.fillStyle = rgb(0.5, 0.46, 0.42, 0.6);
      ctx.beginPath();
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2;
        const rr = r * (0.6 + rnd() * 0.5);
        ctx[k ? 'lineTo' : 'moveTo'](px + Math.cos(a) * rr, py + Math.sin(a) * rr * 0.7);
      }
      ctx.closePath();
      ctx.fill();
    });
  }
  // Hairline cracks.
  ctx.strokeStyle = rgb(0.36, 0.34, 0.32, 0.3);
  ctx.lineWidth = 0.6;
  for (let i = 0; i < 4; i++) {
    let x = rnd() * T;
    let y = rnd() * T;
    let a = Math.PI / 2 + (rnd() - 0.5) * 1.2;
    for (let k = 0; k < 8; k++) {
      a += (rnd() - 0.5) * 0.7;
      const nx = x + Math.cos(a) * (4 + rnd() * 6);
      const ny = y + Math.sin(a) * (4 + rnd() * 6);
      const x0 = x;
      const y0 = y;
      wrapped(T, T, x0, y0, (px, py) => {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + nx - x0, py + ny - y0);
        ctx.stroke();
      });
      x = nx;
      y = ny;
    }
  }
  streaks(ctx, rnd, 40, 0.35, 0.16);
  grey(c, 0.02);
  return c;
}

function boards(seed: number, horizontal: boolean): HTMLCanvasElement {
  const n = horizontal ? 10 : 8;
  const rnd = mulberry32(seed);
  const knots: [number, number][] = Array.from({ length: 10 }, () => [rnd(), rnd()]);
  const [c, ctx] = paint(T, T, (u, v, x, y) => {
    // a: across the boards, b: along them.
    const a = horizontal ? v : u;
    const b = horizontal ? u : v;
    const k = a * n;
    const bi = Math.floor(k);
    const f = k - bi;
    const tone = (hash(bi, 7, seed) - 0.5) * 0.22;
    const fibres = pnoise((horizontal ? b * 4 : a * 96) + (horizontal ? 0 : 0), horizontal ? a * 120 : b * 4, horizontal ? 4 : 96, seed + bi, horizontal ? 120 : 4);
    const grainK = horizontal ? pnoise(b * 6, a * 120, 6, seed + 3, 120) : pnoise(a * 120, b * 6, 120, seed + 3, 6);
    let l = 0.6 + tone + (fibres - 0.5) * 0.14 + (grainK - 0.5) * 0.16 + (hash(x, y, seed) - 0.5) * 0.08;
    l += (pfbm(u, v, 4, seed + 9, 3) - 0.5) * 0.16; // weathering
    if (horizontal) {
      // Lap shadow under each board, highlight on its lower lip.
      l -= smoothstep(0.25, 0.0, f) * 0.22;
      l += smoothstep(0.12, 0.2, f) * smoothstep(0.32, 0.2, f) * 0.06;
    } else {
      // Dark gaps between boards, a lit edge on one side.
      if (f < 0.05) l *= 0.45;
      else if (f < 0.1) l += 0.06;
      else if (f > 0.94) l -= 0.08;
    }
    return [l, l * 0.98, l * 0.94];
  });
  // Knots and nail heads.
  for (const [ku, kv] of knots) {
    const x = (horizontal ? kv : ku) * T;
    const y = (horizontal ? ku : kv) * T;
    wrapped(T, T, x, y, (px, py) => {
      ctx.fillStyle = rgb(0.3, 0.27, 0.24, 0.7);
      ctx.beginPath();
      ctx.ellipse(px, py, horizontal ? 3 : 1.8, horizontal ? 1.8 : 3, 0, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  for (let i = 0; i < n; i++)
    for (const at of [0.25, 0.75]) {
      const a = ((i + 0.5) / n) * T;
      const b = at * T;
      ctx.fillStyle = rgb(0.25, 0.22, 0.2, 0.8);
      ctx.fillRect(horizontal ? b : a - 0.8, horizontal ? a - 0.8 : b, 1.6, 1.6);
    }
  streaks(ctx, rnd, 20, 0.3, 0.14);
  grey(c, 0.03);
  return c;
}

function stone(seed: number): HTMLCanvasElement {
  const rnd = mulberry32(seed);
  const [c, ctx] = makeCanvas(T, T);
  ctx.fillStyle = rgb(0.72, 0.7, 0.66);
  ctx.fillRect(0, 0, T, T);
  // Coursed rubble: rows of different height, stones of different width.
  let y = 0;
  for (const h of courses(rnd, 7, 0.6)) {
    const widths = courses(rnd, 4 + Math.floor(rnd() * 3), 0.9);
    let x = rnd() * T;
    for (const w of widths) {
      const l = 0.38 + rnd() * 0.32;
      const warm = (rnd() - 0.5) * 0.08;
      const y0 = y;
      const x0 = x;
      wrapped(T, T, x0, y0, (px, py) => {
        ctx.fillStyle = rgb(l * (1 + warm), l, l * (1 - warm));
        ctx.beginPath();
        ctx.roundRect(px + 1.5 + rnd(), py + 1.5 + rnd(), w - 3 - rnd() * 2, h - 3 - rnd() * 2, 3 + rnd() * 3);
        ctx.fill();
        // Lit top edge, shaded bottom.
        ctx.fillStyle = rgb(1, 1, 1, 0.1);
        ctx.fillRect(px + 3, py + 2, w - 6, 2);
        ctx.fillStyle = rgb(0, 0, 0, 0.18);
        ctx.fillRect(px + 3, py + h - 4, w - 6, 2);
      });
      x += w;
    }
    y += h;
  }
  grit(c, seed + 1, 0.3, 0.18, 8);
  streaks(ctx, rnd, 25, 0.3, 0.12);
  grey(c, 0.02);
  return c;
}

function brick(seed: number): HTMLCanvasElement {
  const rnd = mulberry32(seed);
  const [c, ctx] = makeCanvas(T, T);
  ctx.fillStyle = rgb(0.82, 0.8, 0.76);
  ctx.fillRect(0, 0, T, T);
  const rows = 24;
  const across = 7;
  const h = T / rows;
  const w = T / across;
  for (let r = 0; r < rows; r++)
    for (let k = 0; k < across; k++) {
      const x = k * w + (r % 2 ? w / 2 : 0);
      const l = 0.48 + (rnd() - 0.5) * 0.16 - (rnd() < 0.08 ? 0.12 : 0);
      wrapped(T, T, x, r * h, (px, py) => {
        ctx.fillStyle = rgb(l, l, l);
        ctx.fillRect(px + 1, py + 1, w - 1.8, h - 1.6);
      });
    }
  grit(c, seed + 1, 0.25, 0.2, 6);
  streaks(ctx, rnd, 20, 0.25, 0.12);
  grey(c);
  return c;
}

function roofTiles(seed: number): HTMLCanvasElement {
  const rows = 8;
  const across = 8;
  const rnd = mulberry32(seed);
  const [c] = paint(T, T, (u, v, x, y) => {
    // Rows overlap downhill (image top is the ridge side).
    const rv = v * rows;
    const ri = Math.floor(rv);
    const fv = rv - ri;
    const ru = u * across + (ri % 2) * 0.5;
    const ti = Math.floor(ru);
    const fu = ru - ti;
    // Curved pantile: lit crown, dark trough.
    const curve = Math.cos(fu * Math.PI * 2) * 0.5 + 0.5;
    const tone = (hash(ti, ri, seed) - 0.5) * 0.2;
    let l = 0.52 + curve * 0.15 + tone * 0.8 + (hash(x, y, seed) - 0.5) * 0.08;
    // Shadow cast by the row above onto the top of this one, lit lower lip.
    l -= smoothstep(0.3, 0.0, fv) * 0.25;
    l += smoothstep(0.85, 1.0, fv) * 0.06;
    // Lichen and moss blotches.
    const moss = smoothstep(0.62, 0.75, pfbm(u, v, 6, seed + 4, 4));
    l = l * (1 - moss * 0.25) + moss * 0.1;
    return [l * (1 + moss * 0.02), l * (1 + moss * 0.06), l * (1 - moss * 0.1)];
  });
  void rnd;
  grit(c, seed + 1, 0.2, 0.06, 4);
  grey(c);
  return c;
}

function slate(seed: number, shingle: boolean): HTMLCanvasElement {
  const rows = shingle ? 12 : 10;
  const [c] = paint(T, T, (u, v, x, y) => {
    const rv = v * rows;
    const ri = Math.floor(rv);
    const fv = rv - ri;
    const across = shingle ? 10 : 7;
    // Uneven widths: warp the column coordinate per row.
    const ru = u * across + hash(ri, 3, seed) * 3 + (pnoise(u * across, ri, across, seed + 5, rows) - 0.5) * 0.6;
    const ti = Math.floor(ru);
    const fu = ru - ti;
    const tone = (hash(ti, ri, seed) - 0.5) * (shingle ? 0.26 : 0.18);
    let l = 0.55 + tone + (hash(x, y, seed) - 0.5) * 0.08;
    if (shingle) l += (pnoise(u * 160, v * 6, 160, seed + 9, 6) - 0.5) * 0.18; // wood grain
    else l += (pfbm(u, v, 16, seed + 9, 3) - 0.5) * 0.12;
    if (fu < 0.05) l *= 0.5; // gap
    l -= smoothstep(0.22, 0.0, fv) * 0.24; // the course above overhangs
    // A chipped corner here and there.
    if (fv > 0.85 && fu > 0.8 && hash(ti, ri, seed + 7) < 0.25) l *= 0.6;
    return [l, l, l * (shingle ? 0.94 : 1.03)];
  });
  grit(c, seed + 1, 0.22, 0.05, 4);
  grey(c, shingle ? 0.03 : -0.01);
  return c;
}

function metal(seed: number): HTMLCanvasElement {
  const rnd = mulberry32(seed);
  const ribs = 14;
  const [c, ctx] = paint(T, T, (u, v, x, y) => {
    const s = Math.sin(u * ribs * Math.PI * 2);
    let l = 0.6 + s * 0.12 + Math.max(0, s) * 0.06 + (pfbm(u, v, 4, seed, 4) - 0.5) * 0.12 + (hash(x, y, seed) - 0.5) * 0.05;
    // Sheet joints.
    const fv = (v * 2) % 1;
    if (fv < 0.02) l -= 0.18;
    // Patchy weathering and a little rust where the galvanising has gone.
    l *= 1 + (pfbm(u, v, 8, seed + 7, 4) - 0.5) * 0.2;
    const rust = smoothstep(0.66, 0.82, pfbm(u, v, 6, seed + 3, 5)) * 0.7;
    l = l * (1 - rust * 0.25);
    return [l * (1 + rust * 0.14), l * (1 - rust * 0.02), l * (1 - rust * 0.2)];
  });
  // Rust runs below the fixings, and dents.
  for (let i = 0; i < 26; i++) {
    const x = Math.floor(rnd() * ribs) * (T / ribs) + T / ribs / 2;
    const y = (rnd() < 0.5 ? 0.02 : 0.52) * T;
    const len = 10 + rnd() * 60;
    const g = ctx.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, rgb(0.45, 0.28, 0.16, 0.5));
    g.addColorStop(1, rgb(0.45, 0.28, 0.16, 0));
    ctx.fillStyle = g;
    wrapped(T, T, x, y, (px, py) => ctx.fillRect(px - 1.5, py, 3, len));
    ctx.fillStyle = rgb(0.2, 0.2, 0.2, 0.8);
    wrapped(T, T, x, y, (px, py) => ctx.fillRect(px - 1, py - 1, 2, 2));
  }
  for (let i = 0; i < 5; i++) {
    const x = rnd() * T;
    const y = rnd() * T;
    const r = 5 + rnd() * 10;
    wrapped(T, T, x, y, (px, py) => {
      const g = ctx.createRadialGradient(px - r * 0.3, py - r * 0.3, 0, px, py, r);
      g.addColorStop(0, 'rgba(255,255,255,0.1)');
      g.addColorStop(0.6, 'rgba(0,0,0,0.12)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
  grey(c);
  return c;
}

function snow(seed: number): HTMLCanvasElement {
  const rnd = mulberry32(seed);
  const [c, ctx] = paint(T, T, (u, v, x, y) => {
    const l = 0.62 + (pfbm(u, v, 4, seed, 5) - 0.5) * 0.08 + (hash(x, y, seed) - 0.5) * 0.04;
    return [l * 0.99, l, l * 1.02];
  });
  for (let i = 0; i < 300; i++) {
    ctx.fillStyle = rgb(1, 1, 1, 0.7);
    ctx.fillRect(rnd() * T, rnd() * T, 1, 1);
  }
  grey(c, -0.01);
  return c;
}

function concrete(seed: number): HTMLCanvasElement {
  const rnd = mulberry32(seed);
  const [c, ctx] = paint(T, T, (u, v, x, y) => {
    let l = 0.62 + (pfbm(u, v, 3, seed, 5) - 0.5) * 0.18 + (pfbm(u, v, 32, seed + 1, 2) - 0.5) * 0.1 + (hash(x, y, seed) - 0.5) * 0.1;
    // Shuttering board marks.
    const fv = (v * 6) % 1;
    if (fv < 0.012) l -= 0.1;
    l += (hash(Math.floor(v * 6), 1, seed) - 0.5) * 0.06;
    // Pores.
    if (hash(x, y, seed + 5) > 0.992) l -= 0.25;
    return [l, l, l * 1.01];
  });
  streaks(ctx, rnd, 45, 0.28, 0.16);
  // Pale efflorescence under the joints.
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = rgb(0.9, 0.9, 0.88, 0.12);
    ctx.fillRect(rnd() * T, Math.floor(rnd() * 6) * (T / 6), 4 + rnd() * 20, 3 + rnd() * 12);
  }
  grey(c);
  return c;
}

function steel(seed: number): HTMLCanvasElement {
  const rnd = mulberry32(seed);
  const [c, ctx] = paint(T, T, (u, v, x, y) => {
    // Brushed along the rail, grimier toward the bottom.
    let l = 0.64 + (pnoise(u * 3, v * 160, 3, seed, 160) - 0.5) * 0.12 + (pfbm(u, v, 4, seed + 1, 4) - 0.5) * 0.14 + (hash(x, y, seed) - 0.5) * 0.05;
    l -= v * 0.08;
    const rust = smoothstep(0.66, 0.8, pfbm(u, v, 6, seed + 3, 5));
    l *= 1 - rust * 0.3;
    return [l * (1 + rust * 0.2), l * (1 - rust * 0.02), l * (1 - rust * 0.25)];
  });
  // Scratches and scrapes from cars that didn't make it.
  for (let i = 0; i < 60; i++) {
    const l = rnd() < 0.6 ? 0.9 : 0.25;
    ctx.strokeStyle = rgb(l, l, l, 0.35);
    ctx.lineWidth = 0.6 + rnd() * 0.8;
    const x = rnd() * T;
    const y = rnd() * T;
    const len = 6 + rnd() * 40;
    const a = (rnd() - 0.5) * 0.3;
    wrapped(T, T, x, y, (px, py) => {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      ctx.stroke();
    });
  }
  grey(c);
  return c;
}

function glass(seed: number): HTMLCanvasElement {
  const rnd = mulberry32(seed);
  const [c, ctx] = paint(T, T, (u, v, x, y) => {
    // Soft reflections of sky and trees, and dust.
    const refl = Math.sin((u * 2 + v) * Math.PI * 2) * 0.5 + 0.5;
    const l = 0.6 + refl * 0.08 + (pfbm(u, v, 3, seed, 4) - 0.5) * 0.12 + (hash(x, y, seed) - 0.5) * 0.04;
    return [l * 0.97, l, l * 1.04];
  });
  for (let i = 0; i < 30; i++) {
    ctx.fillStyle = rgb(0.85, 0.85, 0.8, 0.08);
    ctx.fillRect(rnd() * T, rnd() * T, 4 + rnd() * 20, 2 + rnd() * 8);
  }
  grey(c);
  return c;
}

function drystone(seed: number): HTMLCanvasElement {
  const cell = [0, 0, 0];
  const [c] = paint(T, T, (u, v, x, y) => {
    // Squashed so the stones lie flat, in their courses, and warped so no
    // two are the same shape.
    const wu = u + (pfbm(u, v, 4, seed + 11, 3) - 0.5) * 0.08;
    const wv = v + (pfbm(u, v, 4, seed + 13, 3) - 0.5) * 0.05;
    worley(wu, wv * 2, 6, seed, cell);
    const gap = smoothstep(0.14, 0.03, cell[1] - cell[0]);
    const round = 1 - cell[0] * 0.5; // domed: brighter in the middle
    const tone = (cell[2] - 0.5) * 0.38;
    let l = 0.5 + tone + round * 0.16 + (pfbm(u, v, 16, seed + 2, 3) - 0.5) * 0.14 + (hash(x, y, seed) - 0.5) * 0.08;
    l = l * (1 - gap * 0.75);
    const lichen = smoothstep(0.66, 0.78, pfbm(u, v, 8, seed + 6, 3)) * (1 - gap);
    l = l * (1 - lichen * 0.2) + lichen * 0.18;
    return [l * (1 + lichen * 0.04), l * (1 + lichen * 0.05), l * (1 - lichen * 0.14)];
  });
  grey(c, 0.01);
  return c;
}

function timber(seed: number): HTMLCanvasElement {
  const rnd = mulberry32(seed);
  const [c, ctx] = paint(T, T, (u, v, x, y) => {
    // Rough-sawn, silvered heavy timber, grain along u.
    const pl = Math.floor(v * 5);
    const fv = v * 5 - pl;
    let l = 0.6 + (hash(pl, 2, seed) - 0.5) * 0.16 + (pnoise(u * 4, v * 140, 4, seed + pl, 140) - 0.5) * 0.24 + (pfbm(u, v, 4, seed + 1, 4) - 0.5) * 0.14 + (hash(x, y, seed) - 0.5) * 0.08;
    if (fv < 0.04) l *= 0.4;
    return [l * 1.02, l, l * 0.96];
  });
  // Checks (cracks along the grain).
  ctx.strokeStyle = rgb(0.2, 0.18, 0.16, 0.7);
  for (let i = 0; i < 24; i++) {
    const x = rnd() * T;
    const y = rnd() * T;
    const len = 10 + rnd() * 50;
    ctx.lineWidth = 0.8 + rnd() * 0.8;
    wrapped(T, T, x, y, (px, py) => {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.quadraticCurveTo(px + len / 2, py + (rnd() - 0.5) * 3, px + len, py + (rnd() - 0.5) * 2);
      ctx.stroke();
    });
  }
  grey(c, 0.02);
  return c;
}

// ------------------------------------------------------------------ atlas

let atlas: THREE.Texture | null = null;
let atlasHalf = false;

/** The shared surface atlas (built once, kept for the session). */
export function surfaceAtlas(): THREE.Texture {
  if (atlas && atlasHalf === halfTextures()) return atlas;
  atlas?.dispose();
  atlasHalf = halfTextures();
  const tiles: HTMLCanvasElement[] = [
    grain(11),
    plaster(12),
    boards(13, false),
    boards(14, true),
    stone(15),
    brick(16),
    roofTiles(17),
    slate(18, false),
    metal(19),
    snow(20),
    concrete(21),
    steel(22),
    glass(23),
    drystone(24),
    timber(25),
    slate(26, true),
  ];
  const N = ATLAS_CELLS;
  const [c, ctx] = makeCanvas(N * CELL, N * CELL);
  tiles.forEach((t, k) => {
    // Cell k sits at column k % N, row floor(k / N) counted from the bottom
    // (texture v runs up), with its tile repeated into the padding.
    const cx = (k % N) * CELL + PAD;
    const cy = (N - 1 - Math.floor(k / N)) * CELL + PAD;
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - PAD, cy - PAD, CELL, CELL);
    ctx.clip();
    for (const dx of [-T, 0, T]) for (const dy of [-T, 0, T]) ctx.drawImage(t, cx + dx, cy + dy);
    ctx.restore();
  });
  const t = new THREE.CanvasTexture(sized(c));
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.colorSpace = THREE.NoColorSpace;
  // Shared by every stage: never disposed.
  t.userData.keep = true;
  atlas = t;
  return t;
}

/** Fraction of a cell taken by its padding and by its tile (for the shader). */
export const ATLAS_INSET = PAD / CELL;
export const ATLAS_SPAN = T / CELL;
