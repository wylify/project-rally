// Trees of Japan in blossom (WP4, reworked after playtest): the sakura, the
// sugi (a tall cedar with drooping boughs) and a maple (flat layered pads of
// leaves) for the broadleaf kind of the two Japanese landscapes.
//
// Sugi and maple are cards for the shared card atlas like the other species.
// A sakura is more than a cross of cards: its picture is a *sheet* (a strip of
// cherry bark and four clumps of blossom), and it has a shape of its own
// (`sakuraShape`): a dark, leaning, forking trunk, limbs, and clumps hung on
// them, so branches and sky show between the blossom. It is drawn by the same
// card material in the same texture, so it costs a draw call per cell for each
// of the two shapes and no new material. Beside the road the shape that reaches
// over it is used (`roadSide`), so two rows make a tunnel.
//
// What colour a tree wears follows the season the biome was dressed for:
//   sakura  spring: blossom; summer: deep green; autumn: red-orange; winter: bare
//   maple   spring: fresh green with red tips; summer: green; autumn: red; winter: bare
//   sugi    dark blue-green all year (duller, snow along its boughs in winter)
//   bamboo, bushes  their plain cards; in winter dull, bowed and snow-laden (`snowBamboo`, `snowBushes`)

import { noteCrown } from './canopy';
import * as THREE from 'three';
import type { Biome } from './biomes';
import { mulberry32 } from './noise';
import { makeCanvas, rgb, toTexture } from './textures';
import { broadleafCards } from './textures';

type C3 = [number, number, number];
const hex = (c: number): C3 => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
const shade = (c: C3, k: number, a = 1) => rgb(Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k), a);
const mix = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();

/** A card picture as a texture; its mips hold on to their alpha, so blossom and
 *  needles don't thin away to bare branches in the distance. */
function card(c: HTMLCanvasElement, boost = 1.14): THREE.Texture {
  const t = toTexture(c, false);
  t.anisotropy = 1;
  const base = t.image as HTMLCanvasElement;
  const mips: HTMLCanvasElement[] = [base];
  let prev = base;
  let w = base.width;
  let h = base.height;
  while (w > 1 || h > 1) {
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
    const [m, ctx] = makeCanvas(w, h);
    ctx.drawImage(prev, 0, 0, w, h);
    // The boosted copy is what is shown; the next level is made from the honest one.
    prev = m;
    const [b, bx] = makeCanvas(w, h);
    const k = Math.pow(boost, mips.length);
    bx.drawImage(m, 0, 0);
    // (Drawing a picture over itself raises its alpha without touching its colour.)
    for (let a = 1; a < k; a += 0.5) bx.drawImage(m, 0, 0);
    mips.push(b);
  }
  t.mipmaps = mips;
  t.generateMipmaps = false;
  return t;
}

/** Sizes of the cards in metres (width, height): the card shader scales a unit shape to these. */
export const NIPPON_DIM = { sakura: [9.6, 8.6] as [number, number], sugi: [3.6, 17] as [number, number], willow: [6.6, 7] as [number, number] };

type Ctx = CanvasRenderingContext2D;

// ---------------------------------------------------------------------- sakura sheet

const SHEET = 256;
/** The bark strip, in sheet pixels. */
const BARK = { x: 0, w: 48 };
/** The four clumps of blossom: top-left corner and size, in sheet pixels. */
const CLUMPS: [number, number][] = [
  [56, 6],
  [156, 6],
  [56, 110],
  [156, 110],
];
const CLUMP = 94;

/** Cherry bark: near black with a purple cast, long furrows and the short pale cross-marks a cherry has. */
function barkStrip(ctx: Ctx, rnd: () => number, trunk: number, snow: boolean): void {
  const tr = hex(mix(trunk, 0x2c1e22, 0.55));
  ctx.fillStyle = shade(tr, 1);
  ctx.fillRect(BARK.x, 0, BARK.w, SHEET);
  for (let i = 0; i < 150; i++) {
    ctx.fillStyle = shade(tr, rnd() < 0.5 ? 0.55 : 1.75, 0.9);
    ctx.fillRect(BARK.x + rnd() * BARK.w, rnd() * SHEET, 1 + rnd() * 3, 8 + rnd() * 30);
  }
  for (let i = 0; i < 110; i++) {
    ctx.fillStyle = shade(hex(0xa8928c), 0.6 + rnd() * 0.5, 0.75);
    ctx.fillRect(BARK.x + rnd() * BARK.w, rnd() * SHEET, 4 + rnd() * 9, 1.6);
  }
  if (snow) {
    ctx.fillStyle = rgb(0.9, 0.92, 0.96, 0.55);
    for (let i = 0; i < 26; i++) ctx.fillRect(BARK.x + rnd() * BARK.w, rnd() * SHEET, 3 + rnd() * 6, 2 + rnd() * 3);
  }
}

/** Twigs fanning out from low in the middle of a clump. */
function twigs(ctx: Ctx, rnd: () => number, cx: number, cy: number, col: C3, n: number, snow: boolean): void {
  ctx.lineCap = 'round';
  const fork = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
    const ex = x + Math.cos(a) * len;
    const ey = y + Math.sin(a) * len * 0.8;
    ctx.strokeStyle = shade(col, 0.8 + rnd() * 0.5);
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo((x + ex) / 2 + (rnd() - 0.5) * 7, (y + ey) / 2 + (rnd() - 0.5) * 7, ex, ey);
    ctx.stroke();
    if (snow && Math.abs(Math.sin(a)) < 0.7 && rnd() < 0.5) {
      ctx.strokeStyle = rgb(0.92, 0.94, 0.97, 0.9);
      ctx.lineWidth = w * 0.6;
      ctx.beginPath();
      ctx.moveTo(x, y - w * 0.5);
      ctx.lineTo(ex, ey - w * 0.5);
      ctx.stroke();
    }
    if (depth > 0) for (const s of [-1, 1]) fork(ex, ey, a + s * (0.35 + rnd() * 0.5), len * 0.68, Math.max(1.4, w * 0.62), depth - 1);
  };
  for (let i = 0; i < n; i++) fork(cx, cy + 6, -Math.PI * (i / (n - 1)) * 1.5 + Math.PI * 0.25 + (rnd() - 0.5) * 0.3, 14 + rnd() * 8, 3.2, 1);
}

/** One clump of blossom (or leaves): many small bunches, light above and deep
 *  below, with holes where the twigs and the sky show. */
function clump(ctx: Ctx, rnd: () => number, x0: number, y0: number, light: C3, mid: C3, deep: C3, twig: C3, dense: number): void {
  const cx = x0 + CLUMP / 2;
  const cy = y0 + CLUMP / 2;
  const R = CLUMP / 2 - 5;
  twigs(ctx, rnd, cx, cy, twig, 6, false);
  const bunches: [number, number, number][] = [];
  const n = Math.round(30 * dense);
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2;
    const rr = Math.pow(rnd(), 0.55) * (R - 7);
    bunches.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.84, 6 + rnd() * 5]);
  }
  // Far and low ones first, so the lit tops lie over them.
  bunches.sort((a, b) => b[1] - a[1]);
  for (const [bx, by, br] of bunches) {
    const h = (cy - by) / R; // -1 at the bottom, +1 at the top
    const blossoms = Math.round(br * 2.4);
    for (let pass = 0; pass < 2; pass++)
      for (let k = 0; k < (pass ? blossoms : blossoms * 0.6); k++) {
        const a = rnd() * Math.PI * 2;
        const rr = br * Math.sqrt(rnd());
        const x = bx + Math.cos(a) * rr;
        const y = by + Math.sin(a) * rr * 0.8 + (pass ? 0 : 3.5);
        const up = (by - y) / br + h * 0.6 + (rnd() - 0.5) * 0.9;
        const col = !pass ? deep : up > 0.45 ? light : up > -0.45 ? mid : deep;
        ctx.fillStyle = shade(col, 0.92 + rnd() * 0.16);
        const s = 2.6 + rnd() * 1.8;
        ctx.fillRect(x - s / 2, y - s / 4, s, s / 2);
        ctx.fillRect(x - s / 4, y - s / 2, s / 2, s);
      }
  }
  // Single blossoms loose at the edge, which breaks the outline up.
  for (let i = 0; i < 40 * dense; i++) {
    const a = rnd() * Math.PI * 2;
    const rr = R * (0.82 + rnd() * 0.22);
    ctx.fillStyle = shade(rnd() < 0.5 ? light : mid, 1);
    ctx.fillRect(cx + Math.cos(a) * rr - 1.5, cy + Math.sin(a) * rr * 0.84 - 1.5, 3, 3);
  }
}

/** The sheet of one sakura: `kind` 'bare' leaves only the twigs on the clumps. */
function sakuraSheet(seed: number, light: number, col: number, deep: number, trunk: number, kind: 'bloom' | 'bare', snow: boolean): THREE.Texture {
  const [c, ctx] = makeCanvas(SHEET, SHEET);
  const rnd = mulberry32(seed);
  barkStrip(ctx, rnd, trunk, snow);
  const tw = hex(mix(trunk, 0x1c1418, 0.55));
  for (const [x, y] of CLUMPS) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, CLUMP, CLUMP);
    ctx.clip();
    if (kind === 'bare') twigs(ctx, rnd, x + CLUMP / 2, y + CLUMP / 2, hex(mix(trunk, 0x5a4a4c, 0.6)), 7, snow);
    else clump(ctx, rnd, x, y, hex(light), hex(col), hex(deep), tw, 1);
    ctx.restore();
  }
  return card(c, kind === 'bare' ? 1.1 : 1.12);
}

// ---------------------------------------------------------------------- sakura shape

type V = [number, number, number];
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V): V => mul(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));

/** A limb: points along it and its thickness at each. */
interface Limb {
  p: V[];
  r: number[];
  sides: number;
}

interface Plan {
  limbs: Limb[];
  /** Clumps: centre, radius. */
  clumps: [V, number][];
  /** Middle of the crown, which the clumps' normals point away from. */
  heart: V;
}

/** A tree at scale 1, in metres, the road (if any) towards +x. */
const PLANS: Record<'field' | 'arch', Plan> = {
  field: {
    limbs: [
      // A squat, kinked trunk: flared at the foot, knuckled where it forks.
      { p: [[0, 0, 0], [0.05, 0.35, 0.02], [0.45, 1.0, 0.12], [0.2, 1.6, -0.12], [0.6, 2.3, 0.05]], r: [0.68, 0.45, 0.34, 0.36, 0.28], sides: 6 },
      { p: [[0.5, 2.1, 0], [1.5, 2.9, 0.4], [2.2, 4.0, 0.3], [3.7, 4.3, 0.9]], r: [0.22, 0.17, 0.11, 0.04], sides: 4 },
      { p: [[0.55, 2.3, 0], [-0.5, 3.0, -0.3], [-1.8, 4.3, -0.4], [-2.6, 4.2, -1.1], [-3.8, 4.5, -1.2]], r: [0.22, 0.16, 0.12, 0.08, 0.03], sides: 4 },
      { p: [[0.5, 2.2, 0.05], [0.6, 3.6, 0.9], [-0.2, 4.6, 1.6], [-0.5, 5.3, 2.9]], r: [0.19, 0.14, 0.09, 0.03], sides: 4 },
      { p: [[0.6, 2.3, 0], [0.5, 3.7, -0.6], [1.2, 4.8, -1.2], [0.7, 6.2, -1.7]], r: [0.19, 0.14, 0.09, 0.03], sides: 4 },
    ],
    clumps: [
      [[3.4, 4.4, 0.9], 1.6],
      [[-3.3, 4.5, -1.1], 1.65],
      [[-0.5, 5.4, 2.7], 1.65],
      [[0.8, 6.4, -1.6], 1.6],
      [[1.9, 5.3, 0.6], 1.75],
      [[-1.6, 5.6, 0.3], 1.85],
      [[0.2, 6.7, 0.5], 1.7],
      [[2.0, 4.3, -1.9], 1.5],
      [[-2.1, 4.0, 1.6], 1.5],
      [[2.3, 3.8, 2.0], 1.35],
      [[-1.3, 6.4, -0.9], 1.45],
      [[-0.9, 4.2, -2.4], 1.45],
      [[-3.0, 3.1, 0.4], 1.05],
      [[3.2, 3.2, -0.6], 1.0],
    ],
    heart: [0.3, 4.4, 0],
  },
  arch: {
    limbs: [
      { p: [[0, 0, 0], [0.02, 0.35, 0.02], [0.45, 1.05, 0.14], [0.35, 1.7, -0.14], [0.95, 2.5, 0.02]], r: [0.72, 0.48, 0.37, 0.39, 0.3], sides: 6 },
      // The long limb out over the road, elbowed on the way.
      { p: [[0.9, 2.35, 0], [2.0, 3.6, 0.35], [2.9, 4.8, 0], [4.4, 5.0, 0.45], [5.4, 5.8, 0.2], [6.8, 5.7, 0.6]], r: [0.25, 0.19, 0.15, 0.11, 0.07, 0.03], sides: 4 },
      { p: [[0.85, 2.4, 0], [1.3, 3.9, -0.8], [2.6, 4.9, -1.2], [3.4, 6.3, -2.1], [4.9, 6.9, -2.3]], r: [0.22, 0.16, 0.11, 0.07, 0.03], sides: 4 },
      { p: [[0.9, 2.5, 0], [0.3, 3.9, 0.7], [1.0, 5.0, 1.4], [0.6, 6.2, 2.5]], r: [0.2, 0.14, 0.09, 0.03], sides: 4 },
      { p: [[0.8, 2.2, 0], [-0.3, 3.0, -0.4], [-1.3, 4.3, -0.3], [-2.5, 4.4, -0.8]], r: [0.18, 0.13, 0.08, 0.03], sides: 4 },
      { p: [[2.9, 4.8, 0], [3.3, 4.6, 1.3], [4.6, 5.0, 2.5]], r: [0.1, 0.07, 0.02], sides: 3 },
    ],
    clumps: [
      [[6.6, 5.9, 0.6], 1.65],
      [[5.0, 6.0, 0.2], 1.8],
      [[4.8, 6.9, -2.2], 1.65],
      [[4.5, 5.0, 2.5], 1.5],
      [[3.0, 5.5, 1.2], 1.7],
      [[3.0, 6.3, -0.9], 1.85],
      [[1.0, 6.1, 2.2], 1.7],
      [[1.1, 6.7, 0], 1.85],
      [[-1.0, 5.4, 0.8], 1.75],
      [[-2.4, 4.3, -0.7], 1.65],
      [[0.2, 5.7, -2.0], 1.65],
      [[2.4, 4.6, -2.3], 1.4],
      [[6.2, 5.0, -1.0], 1.35],
      // Hanging low on the side away from the road.
      [[-2.0, 3.0, 1.2], 1.15],
      [[-0.6, 3.7, -2.0], 1.2],
    ],
    heart: [2.0, 4.7, 0],
  },
};

/** `far`: the field tree seen from the road's distance: trunk, two limbs, fewer and larger clumps. */
export type SakuraKind = keyof typeof PLANS | 'far';

const shapes = new Map<string, THREE.BufferGeometry>();

/** Beyond this from the road's middle a sakura is drawn as the `far` shape (m). */
const FAR_FROM = 24;

/**
 * The sakura's shape, in the unit space of the cards (x, z by the card's width,
 * y by its height), its UVs on the sheet. `low` (the lower graphics settings)
 * takes fewer, larger clumps and thinner limbs. About 190 triangles (arch, field),
 * 130 on low, 60 far.
 */
export function sakuraShape(kind: SakuraKind, low: boolean): THREE.BufferGeometry {
  const key = kind + (low ? ':low' : '');
  let g = shapes.get(key);
  if (g) return g;
  const plan = PLANS[kind === 'far' ? 'field' : kind];
  const far = kind === 'far';
  const [W, H] = NIPPON_DIM.sakura;
  const rnd = mulberry32(kind === 'arch' ? 0x5a4b : 0x1c9d);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  // Canvas y runs down, texture v up.
  const vert = (p: V, n: V, px: number, py: number, k: number) => {
    pos.push(p[0] / W, p[1] / H, p[2] / W);
    nor.push(n[0], n[1], n[2]);
    uv.push(px / SHEET, 1 - py / SHEET);
    col.push(k, k, k);
  };
  // Trunk and limbs: tubes with the bark running along them.
  for (const [n, limb] of (far ? plan.limbs.slice(0, 3) : plan.limbs).entries()) {
    // The trunk is the thick one; the limbs make do with three sides.
    const sides = far || low ? 3 : limb.sides > 4 ? 5 : 3;
    let run = rnd() * 60;
    // Far off the clumps hide all but the trunk and the first limb.
    if (far && n > 1) continue;
    // Far off, every other knuckle of a limb is enough.
    const keep = limb.p.map((_, k) => k).filter((k) => !far || k % 2 === 0 || k === limb.p.length - 1);
    const points = keep.map((k) => limb.p[k]);
    const radii = keep.map((k) => limb.r[k]);
    for (let s = 0; s + 1 < points.length; s++) {
      const a = points[s];
      const b = points[s + 1];
      const len = Math.hypot(...sub(b, a));
      const span = Math.min(150, len * 45);
      if (run + span > SHEET - 4) run = 4;
      const dirA = unit(s ? sub(b, points[s - 1]) : sub(b, a));
      const dirB = unit(s + 2 < points.length ? sub(points[s + 2], a) : sub(b, a));
      const ring = (c: V, d: V, r: number): [V, V][] => {
        const u = unit(cross(d, Math.abs(d[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0]));
        const w = cross(u, d);
        return Array.from({ length: sides + 1 }, (_, k) => {
          const t = (k / sides) * Math.PI * 2;
          const n = add(mul(u, Math.cos(t)), mul(w, Math.sin(t)));
          return [add(c, mul(n, r)), n] as [V, V];
        });
      };
      const ra = ring(a, dirA, radii[s]);
      const rb = ring(b, dirB, radii[s + 1]);
      const at = pos.length / 3;
      for (let k = 0; k <= sides; k++) {
        const px = BARK.x + 3 + (k / sides) * (BARK.w - 6);
        vert(ra[k][0], ra[k][1], px, run, 1);
        vert(rb[k][0], rb[k][1], px, run + span, 1);
      }
      for (let k = 0; k < sides; k++) {
        const o = at + k * 2;
        idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
      }
      run += span;
    }
  }
  // Clumps: an upright card and a lying one, each turned its own way.
  const clumps = far ? plan.clumps.slice(0, 8) : low ? plan.clumps.slice(0, 10) : plan.clumps;
  const grow = far ? 1.32 : low ? 1.18 : 1;
  clumps.forEach(([c, r], i) => {
    const out = sub(c, plan.heart);
    const n = unit([out[0], Math.max(-0.15, out[1]) + 1.1, out[2]]);
    // Lower clumps and those inside the crown are in the shade of the others.
    const tone = Math.max(0.7, Math.min(1.14, 0.62 + (c[1] / H) * 0.6 + (Math.hypot(out[0], out[2]) / 14) * 0.5 + (rnd() - 0.5) * 0.14));
    const yaw = rnd() * Math.PI;
    const tilt = 0.25 + rnd() * 0.25;
    const faces: [V, V, number][] = [
      [[Math.cos(yaw), 0, Math.sin(yaw)], [0, 1, 0], 1],
      [[Math.cos(yaw + 1.9), Math.sin(tilt) * 0.5, Math.sin(yaw + 1.9)], unit([Math.sin(yaw + 1.9), tilt * (rnd() < 0.5 ? -2 : 2), -Math.cos(yaw + 1.9)]), 0.95],
    ];
    faces.forEach(([ax, ay, size], f) => {
      const [x0, y0] = CLUMPS[(i + f * 2 + (kind === 'arch' ? 1 : 0)) % CLUMPS.length];
      const at = pos.length / 3;
      const s = r * size * grow;
      const flip = rnd() < 0.5;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const p = add(c, add(mul(ax, sx * s), mul(ay, sy * s * (f ? 1 : 0.82))));
        vert(p, n, x0 + 1 + (sx * (flip ? -1 : 1) + 1) * 0.5 * (CLUMP - 2), y0 + 1 + (1 - sy) * 0.5 * (CLUMP - 2), f ? tone * 0.94 : tone);
      }
      idx.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
    });
  });
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  shapes.set(key, g);
  return g;
}

// ---------------------------------------------------------------------- the road a tree stands by

/** What `roadSide` needs of a stage or an endless track. */
export interface TreeRoad {
  xs: ArrayLike<number>;
  ys: ArrayLike<number>;
  zs: ArrayLike<number>;
  nearestIndex(x: number, z: number): number;
  halfAt(i: number): number;
}

let treeRoad: TreeRoad | null = null;

/** The road now being dressed. */
export function setTreeRoad(road: TreeRoad | null): void {
  treeRoad = road;
}

/** How the road sees a sakura at (x, y, z): the shape to draw it with, and for
 *  one close enough to reach over (and not far above or below) the yaw that
 *  turns it that way. With no road, a field tree. */
export function roadSide(x: number, y: number, z: number): { kind: SakuraKind; yaw: number | null } {
  const r = treeRoad;
  const i = r ? r.nearestIndex(x, z) : -1;
  if (!r || i < 0) return { kind: r ? 'far' : 'field', yaw: null };
  const dx = r.xs[i] - x;
  const dz = r.zs[i] - z;
  const d = Math.hypot(dx, dz);
  if (d <= r.halfAt(i) + 7 && Math.abs(r.ys[i] - y) <= 1.6) {
    noteCrown(r, x, y, z, Math.atan2(-dz, dx)); // the camera ducks under it (canopy.ts)
    return { kind: 'arch', yaw: Math.atan2(-dz, dx) };
  }
  return { kind: d > FAR_FROM ? 'far' : 'field', yaw: null };
}

// ---------------------------------------------------------------------- sugi

/** A sugi: a tall, narrow cone of drooping boughs on a straight, red-barked trunk. */
export function sugiCard(seed: number, col: number, col2: number, trunk: number, snow: boolean): THREE.Texture {
  const W = 96;
  const H = 448;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const a = hex(col);
  const b = hex(col2);
  const tr = hex(mix(trunk, 0x8a4a30, 0.55));
  const base = H * 0.76; // the foliage starts here and runs to the point
  const mid = W / 2;
  // Trunk: flared at the foot, long furrows of shredding bark.
  ctx.fillStyle = shade(tr, 0.82);
  ctx.beginPath();
  ctx.moveTo(mid - 9, H);
  ctx.lineTo(mid - 5, H - 26);
  ctx.lineTo(mid - 3, H * 0.2);
  ctx.lineTo(mid + 3, H * 0.2);
  ctx.lineTo(mid + 5, H - 26);
  ctx.lineTo(mid + 9, H);
  ctx.fill();
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = shade(tr, rnd() < 0.5 ? 0.55 : 1.35, 0.85);
    ctx.fillRect(mid - 5 + rnd() * 9, base - 40 + rnd() * (H - base + 30), 1, 4 + rnd() * 16);
  }
  // A few dead stubs below the crown.
  ctx.fillStyle = shade(tr, 0.6);
  for (let i = 0; i < 5; i++) ctx.fillRect(mid + (rnd() < 0.5 ? -11 : 4), base + 8 + rnd() * 56, 7, 2);
  // Half width of the cone at height y: widest low, a spike at the top.
  const half = (y: number) => {
    const u = (base - y) / (base - 6);
    if (u < 0 || u > 1) return 0;
    return (W / 2 - 3) * Math.pow(1 - u, 0.72) * (0.5 + 0.5 * Math.min(1, (1 - u) * 3.5));
  };
  // A dark, narrow heart.
  ctx.fillStyle = shade(b, 0.38);
  for (let y = 8; y < base - 30; y++) ctx.fillRect(mid - half(y) * 0.34, y, half(y) * 0.68, 1);
  // Boughs from the lowest up: each sags outwards from the trunk, dark beneath
  // and lit along its back, with a gap before the next.
  for (let y = base - 8, k = 0; y > 12; y -= 9 + rnd() * 5, k++) {
    for (const side of [-1, 1]) {
      const reach = half(y) * (0.7 + rnd() * 0.45);
      if (reach < 3) continue;
      const droop = 6 + reach * 0.3 + rnd() * 5;
      const lift = side < 0 ? 0.14 : -0.06; // light from the upper left
      const n = Math.round(reach * 3.2);
      for (let i = 0; i < n; i++) {
        const u = rnd();
        const x = mid + side * u * reach;
        const sag = u * u * droop;
        const depth = rnd();
        const yy = y - 4 + sag + depth * (7 - u * 3);
        const light = (0.95 - depth * 0.55 + lift + u * 0.22 + (rnd() - 0.5) * 0.2);
        ctx.fillStyle = shade(rnd() < 0.5 ? a : b, light);
        ctx.fillRect(x - 1.2, yy - 1.2, 2.2 + rnd() * 2, 2 + rnd() * 3.5);
      }
      // Snow lying along the bough's back, thickest toward its tip.
      if (snow)
        for (let u = 0.12; u < 1; u += 1.6 / reach) {
          if (rnd() < 0.24) continue;
          const l = 0.84 + rnd() * 0.14;
          ctx.fillStyle = rgb(l * 0.95, l * 0.98, l);
          ctx.fillRect(mid + side * u * reach - 1.2, y - 6.5 + u * u * droop, 2.6, 1.6 + u * 1.8 + rnd());
        }
    }
  }
  // The leading shoot.
  ctx.fillStyle = shade(a, 0.9);
  ctx.fillRect(mid - 1.5, 2, 3, 16);
  if (snow) {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = rgb(0.92, 0.94, 0.97, 0.88);
    for (let i = 0; i < 240; i++) {
      const y = 8 + rnd() * (base - 20);
      ctx.fillRect(mid + (rnd() * 2 - 1) * half(y) - 2, y, 3 + rnd() * 5, 1.8);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  return card(c);
}

// ---------------------------------------------------------------------- maple

/** A Japanese maple: a slender forking trunk under flat, layered pads of star-shaped leaves. */
export function mapleCard(seed: number, col: number, col2: number, tip: number, trunk: number): THREE.Texture {
  const W = 192;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const tr = hex(mix(trunk, 0x2a2024, 0.4));
  const mid = W / 2;
  // Pads: centre, half width, half height. Wide low ones, small ones on top.
  const pads: [number, number, number, number][] = [
    [mid - 46, 140, 40, 17],
    [mid + 44, 126, 44, 18],
    [mid - 6, 106, 50, 20],
    [mid - 50, 90, 36, 16],
    [mid + 46, 78, 38, 17],
    [mid - 14, 62, 46, 19],
    [mid + 16, 34, 36, 17],
    [mid + 26, 164, 30, 12],
  ].map(([x, y, rx, ry]) => [x + (rnd() - 0.5) * 16, y + (rnd() - 0.5) * 12, rx * (0.85 + rnd() * 0.25), ry] as [number, number, number, number]);
  // Trunks and boughs: a stem that leans, splits, and reaches for each pad.
  ctx.lineCap = 'round';
  const stem = (x0: number, y0: number, x1: number, y1: number, w: number) => {
    ctx.strokeStyle = shade(tr, 0.85 + rnd() * 0.35);
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x0 + (x1 - x0) * 0.2 + (rnd() - 0.5) * 16, (y0 + y1) / 2, x1, y1);
    ctx.stroke();
  };
  stem(mid + 4, H, mid - 8, 186, 13);
  stem(mid - 8, 190, mid - 20, 130, 8);
  stem(mid - 6, 196, mid + 18, 134, 7);
  for (const [x, y] of pads) stem(x < mid ? mid - 18 : mid + 14, y > 110 ? 172 : 128, x, y + 6, 3.4);
  const light = hex(tip);
  const body = hex(col);
  const deep = hex(col2);
  // A leaf: a little five-pointed star.
  const leaf = (x: number, y: number, r: number) => {
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const t = (k / 10) * Math.PI * 2;
      const rr = k % 2 ? r * 0.45 : r;
      ctx[k ? 'lineTo' : 'moveTo'](x + Math.cos(t) * rr, y + Math.sin(t) * rr * 0.8);
    }
    ctx.fill();
  };
  for (const [px, py, rx, ry] of pads) {
    const n = Math.round((rx * ry) / 4.2);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd());
      const x = px + Math.cos(a) * rr * rx;
      const y = py + Math.sin(a) * rr * ry;
      const up = (py - y) / ry + (rnd() - 0.5) * 0.8;
      ctx.fillStyle = shade(up > 0.4 ? (rnd() < 0.45 ? light : body) : up > -0.35 ? body : deep, (up > -0.35 ? 1 : 0.8) + (rnd() - 0.5) * 0.18);
      leaf(x, y, 3.6 + rnd() * 2.6);
    }
  }
  return card(c);
}

// ---------------------------------------------------------------------- garden pine

/** A garden pine (matsu): a kinked, leaning trunk under a few flat clouds of needles. */
export function matsuCard(seed: number, trunk: number, snow: boolean): THREE.Texture {
  const W = 192;
  const H = 192;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const tr = hex(mix(trunk, 0x3a2a24, 0.5));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const stem = (pts: [number, number][], w: number) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      ctx.strokeStyle = shade(tr, 0.8 + rnd() * 0.4);
      ctx.lineWidth = w * (1 - (0.45 * i) / pts.length);
      ctx.beginPath();
      ctx.moveTo(...pts[i]);
      ctx.lineTo(...pts[i + 1]);
      ctx.stroke();
    }
  };
  stem([[98, H], [92, 160], [108, 128], [90, 96], [100, 66], [94, 40]], 13);
  stem([[104, 134], [136, 122], [152, 106]], 6);
  stem([[94, 104], [62, 92], [44, 76]], 5.5);
  stem([[96, 76], [128, 70], [140, 60]], 4.5);
  // Clouds: centre, half width, half height (flat underneath).
  const pads: [number, number, number, number][] = [
    [152, 100, 34, 17],
    [42, 70, 36, 18],
    [140, 54, 32, 16],
    [68, 122, 27, 13],
    [96, 30, 42, 21],
  ];
  const light = hex(0x5a8a3c);
  const body = hex(0x35662e);
  const deep = hex(0x1c3e24);
  for (const [px, py, rx, ry] of pads) {
    const n = Math.round(rx * ry * 0.75);
    for (let i = 0; i < n; i++) {
      // A dome on a flat base.
      const u = rnd() * 2 - 1;
      const top = Math.sqrt(1 - u * u);
      const v = rnd();
      const x = px + u * rx + (rnd() - 0.5) * 3;
      const y = py + ry * 0.35 - v * top * ry * 1.25 + (rnd() - 0.5) * 3;
      const col = v > 0.68 ? light : v > 0.25 ? body : deep;
      ctx.fillStyle = snow && v > 0.72 ? rgb(0.91, 0.93, 0.97) : shade(col, 0.85 + rnd() * 0.3);
      ctx.fillRect(x - 3, y - 1, 6, 2.4);
      ctx.fillRect(x - 1, y - 2.5, 2.2, 4.5);
    }
  }
  return card(c);
}

// ---------------------------------------------------------------------- willow

/** The willow's sheet: the bark strip (snow at its foot), four curtains of hanging strands, four leafy sprays. */
const WILLOW_SNOW = 238;
const STRAND = { x: 52, w: 50, h: 198 };
const SPRAY = { y: 202, h: 52 };

/** `leaf` null: bare, only the fine hanging twigs. */
export function willowSheet(seed: number, leaf: { light: number; mid: number; deep: number } | null, trunk: number, snow: boolean): THREE.Texture {
  const [c, ctx] = makeCanvas(SHEET, SHEET);
  const rnd = mulberry32(seed);
  barkStrip(ctx, rnd, mix(trunk, 0x5a4c3c, 0.6), snow);
  ctx.fillStyle = rgb(0.93, 0.95, 0.98);
  ctx.fillRect(BARK.x, WILLOW_SNOW, BARK.w, SHEET - WILLOW_SNOW);
  const twig = hex(leaf ? 0x6a6838 : mix(trunk, 0x4a4038, 0.75));
  const cols = leaf ? [hex(leaf.light), hex(leaf.mid), hex(leaf.mid), hex(leaf.deep)] : [];
  ctx.lineCap = 'round';
  for (let k = 0; k < 4; k++) {
    const x0 = STRAND.x + k * STRAND.w;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 0, STRAND.w - 1, STRAND.h);
    ctx.clip();
    // Strands of every length, each from the very top of the card, where the branch is.
    const n = leaf ? 8 : 4;
    for (let i = 0; i < n; i++) {
      const sx = x0 + 4 + ((i + 0.2 + rnd() * 0.6) * (STRAND.w - 9)) / n;
      const len = STRAND.h * (leaf ? 0.45 + 0.53 * rnd() : 0.25 + 0.7 * rnd());
      const bend = (rnd() - 0.5) * 7;
      const X = (y: number) => sx + bend * Math.sin((y / STRAND.h) * 3) + (rnd() - 0.5) * 0.4;
      ctx.strokeStyle = shade(twig, 0.8 + rnd() * 0.5);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      for (let y = 6; y <= len; y += 6) ctx.lineTo(X(y), y);
      ctx.stroke();
      if (!leaf) {
        // Side twigs off it, a touch of rime.
        for (let y = 14 + rnd() * 14; y < len - 8; y += 14 + rnd() * 16) {
          const d = rnd() < 0.5 ? -1 : 1;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(X(y), y);
          ctx.lineTo(X(y) + d * 3.5, y + 13);
          ctx.stroke();
        }
        continue;
      }
      // Narrow leaves by turns left and right, hanging; lighter toward the tip.
      for (let y = 2, j = 0; y < len; y += 3.4 + rnd() * 1.6, j++) {
        const d = j % 2 ? 1 : -1;
        const t = y / len;
        ctx.strokeStyle = shade(cols[Math.min(3, Math.floor(rnd() * 3 + (1 - t) * 1.3))], 0.88 + rnd() * 0.24);
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.moveTo(X(y), y);
        ctx.lineTo(X(y) + d * (2.4 + rnd() * 1.8) * (1.1 - t * 0.4), y + 6 + rnd() * 3);
        ctx.stroke();
      }
    }
    ctx.restore();
    // A spray: shoots fanning up from the middle of its foot and bowing over.
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, SPRAY.y, STRAND.w - 1, SPRAY.h);
    ctx.clip();
    for (let i = 0; i < (leaf ? 9 : 6); i++) {
      const a = (i / (leaf ? 8 : 5) - 0.5) * 2;
      const bx = x0 + STRAND.w / 2;
      const by = SPRAY.y + SPRAY.h - 1;
      const at = (t: number): [number, number] => [bx + a * 23 * Math.sqrt(t), by - 74 * t * (1 - 0.18 * Math.abs(a)) + 46 * t * t * (0.75 + Math.abs(a) * 0.5)];
      ctx.strokeStyle = shade(twig, 0.8 + rnd() * 0.4);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      for (let t = 0.1; t <= 1; t += 0.1) ctx.lineTo(...at(t));
      ctx.stroke();
      if (leaf)
        for (let t = 0.12; t <= 1; t += 0.06) {
          const [x, y] = at(t);
          for (const d of [-1, 1]) {
            ctx.strokeStyle = shade(cols[Math.floor(rnd() * 3.4)], 0.9 + rnd() * 0.25);
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + d * (3 + rnd() * 2), y + 3 + rnd() * 4);
            ctx.stroke();
          }
        }
    }
    ctx.restore();
  }
  return card(c, leaf ? 1.16 : 1.1);
}

/** Lowest a strand may hang on the side toward the road (+x), at scale 1 (m): over a car's roof. */
const WILLOW_CLEAR = 3.4;

/**
 * A weeping willow at scale 1 (7 m): a leaning trunk that forks low, branches that arch up, out and
 * over, and curtains of strands whose top edge IS the branch, so nothing hangs in the air. `road`: the
 * strands on the +x side stay above a car. About 470 triangles (250 on low); `snow` lays some along the branches.
 */
export function willowShape(low: boolean, snow: boolean, road: boolean, bare: boolean): THREE.BufferGeometry {
  const key = `willow${low ? ':low' : ''}${snow ? ':snow' : ''}${road ? ':road' : ''}${bare ? ':bare' : ''}`;
  let g = shapes.get(key);
  if (g) return g;
  const [W, H] = NIPPON_DIM.willow;
  const rnd = mulberry32(0x3e71);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const vert = (p: V, n: V, px: number, py: number, k: number) => {
    pos.push(p[0] / W, p[1] / H, p[2] / W);
    nor.push(n[0], n[1], n[2]);
    uv.push(px / SHEET, 1 - py / SHEET);
    col.push(k, k, k);
  };
  const quad = (c: [V, number, number][], n: V, k: [number, number]) => {
    const o = pos.length / 3;
    c.forEach(([p, x, y], i) => vert(p, n, x, y, i < 2 ? k[0] : k[1]));
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  const tube = (p: V[], r: number[], sides: number) => {
    for (let s = 0; s + 1 < p.length; s++) {
      const o = pos.length / 3;
      for (const e of [0, 1]) {
        const d = unit(sub(p[Math.min(p.length - 1, s + e + 1)], p[Math.max(0, s + e - 1)]));
        const u = unit(cross(d, Math.abs(d[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0]));
        const w = cross(u, d);
        for (let k = 0; k <= sides; k++) {
          const t = (k / sides) * Math.PI * 2;
          const n = add(mul(u, Math.cos(t)), mul(w, Math.sin(t)));
          vert(add(p[s + e], mul(n, r[s + e])), n, BARK.x + 3 + (k / sides) * (BARK.w - 6), 10 + ((s * 70) % 140) + e * 70, 1);
        }
      }
      for (let k = 0; k < sides; k++) {
        const a = o + k;
        const b = a + sides + 1;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  };
  tube([[0, -0.2, 0], [0.06, 0.4, 0], [0.3, 1.3, 0.1], [0.12, 2.1, -0.05], [0.2, 2.7, 0]], [0.52, 0.33, 0.25, 0.27, 0.2], low ? 4 : 5);
  const heart: V = [0.2, 3.6, 0];
  let cell = 0;
  const strands = (a: V, b: V, len: number, out: V, sway: number) => {
    const x0 = STRAND.x + (cell++ % 4) * STRAND.w + 1;
    const x1 = x0 + STRAND.w - 3;
    const over = road && Math.max(a[0], b[0]) > 1.3;
    const L = Math.min(len, Math.min(a[1], b[1]) - (over ? WILLOW_CLEAR + rnd() * 0.5 : 0.5));
    if (L < 0.35) return;
    // (The whole picture even on a short curtain: its strands end one by one, never on a line.)
    const y1 = STRAND.h;
    const drop = (p: V): V => [p[0] + out[0] * sway, p[1] - L, p[2] + out[2] * sway];
    const n = unit(add(out, [0, 0.7, 0]));
    const tone = 0.86 + rnd() * 0.24;
    quad([[a, x0, 0], [b, x1, 0], [drop(b), x1, y1], [drop(a), x0, y1]], n, [tone, tone * 1.06]);
  };
  const N = low ? 6 : 9;
  for (let i = 0; i < N; i++) {
    const inner = !low && i % 3 === 2;
    const a = (i / N) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
    const dir: V = [Math.cos(a), 0, Math.sin(a)];
    const side: V = [-dir[2], 0, dir[0]];
    const reach = inner ? 1.5 + rnd() * 0.4 : 2.5 + rnd() * 0.6;
    const top = inner ? 6.4 + rnd() * 0.4 : 5.4 + rnd() * 0.7;
    const curl = (rnd() - 0.5) * 0.7;
    const at = (out: number, y: number, s: number): V => [0.2 + dir[0] * out + side[0] * s, y, dir[2] * out + side[2] * s];
    // Up from the fork, over the top, and down at the tip.
    const P: V[] = [at(0.02, 2.5, 0), at(reach * 0.3, 2.6 + (top - 2.6) * 0.68, curl * 0.4), at(reach * 0.62, top, curl), at(reach * 0.88, top - 0.35, curl * 1.4), at(reach * 1.08, top - 1.15, curl * 1.6)];
    tube(P, bare ? [0.17, 0.13, 0.095, 0.065, 0.03] : [0.13, 0.1, 0.07, 0.045, 0.02], 3);
    if (snow)
      for (let s = 1; s + 1 < P.length; s++) {
        const w = mul(side, 0.14);
        const up: V = [0, 0.13, 0];
        quad([[sub(add(P[s], up), w), 6, 244], [add(add(P[s], up), w), 40, 244], [add(add(P[s + 1], up), w), 40, 252], [sub(add(P[s + 1], up), w), 6, 252]], [0, 1, 0], [1, 1]);
      }
    // Curtains hung along the branch, and across it from its points.
    for (let s = 1; s + 1 < P.length; s++) strands(P[s], P[s + 1], (inner ? 1.9 : 2.6) + rnd() * 1.5, side, (rnd() - 0.5) * 0.4);
    for (let s = 2; s < P.length; s++) {
      if ((low || bare) && s === 3) continue;
      const w = 0.55 + rnd() * 0.2;
      strands(sub(P[s], mul(side, w)), add(P[s], mul(side, w)), (inner ? 1.8 : 2.9) + rnd() * 1.3, dir, 0.12 + rnd() * 0.2);
      // (A short twig carries it across.)
      quad([[sub(P[s], mul(side, w)), 6, 20], [add(P[s], mul(side, w)), 40, 20], [add(add(P[s], mul(side, w)), [0, 0.05, 0]), 40, 24], [add(sub(P[s], mul(side, w)), [0, 0.05, 0]), 6, 24]], dir, [0.9, 0.9]);
    }
    // Sprays over the branch: the round, loose top of the crown.
    for (const s of low || bare ? [2] : [1, 2, 3]) {
      const c = P[s];
      const ax = s % 2 ? unit(add(dir, side)) : side;
      const w = 0.95 + rnd() * 0.35;
      const h = 0.45 + rnd() * 0.3;
      const x0 = STRAND.x + (cell++ % 4) * STRAND.w + 1;
      const n = unit(sub(add(c, [0, 1, 0]), heart));
      const base = add(c, [0, -0.12, 0]);
      const tip = add(base, [dir[0] * 0.45, h, dir[2] * 0.45]);
      quad([[sub(tip, mul(ax, w)), x0, SPRAY.y], [add(tip, mul(ax, w)), x0 + STRAND.w - 3, SPRAY.y], [add(base, mul(ax, w)), x0 + STRAND.w - 3, SPRAY.y + SPRAY.h - 1], [sub(base, mul(ax, w)), x0, SPRAY.y + SPRAY.h - 1]], n, [1.0, 0.92]);
    }
  }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  shapes.set(key, g);
  return g;
}

/** The willow's sheet in the season the biome is dressed for. */
export function willowCard(b: Biome): THREE.Texture {
  const s = b.season ?? 'spring';
  const snow = b.groundKind === 'snow';
  const leaf =
    b.bareTrees || s === 'winter'
      ? null
      : s === 'autumn'
        ? { light: 0xd8c05c, mid: 0xb4963e, deep: 0x76682e }
        : s === 'summer'
          ? { light: 0x86a856, mid: 0x5c843e, deep: 0x365a2c }
          : { light: 0xa2b86c, mid: 0x769850, deep: 0x4a7038 };
  return willowSheet(b.seed + 29, leaf, b.trunkColor, snow);
}

// ---------------------------------------------------------------------- garden trees

/** A small tree of a garden, temple court or farm yard: where the town's drawing
 *  asks for one (nipponMesh.ts, nipponSites.ts), `h` metres tall. */
export interface GardenTree {
  x: number;
  y: number;
  z: number;
  h: number;
  kind: 'sakura' | 'maple' | 'matsu' | 'willow';
  /** A willow: turned so its short side (+x) lies toward the road. */
  yaw?: number;
  /** ... and does reach over it. */
  over?: boolean;
}

/** The stretch being built collects them here; the set piece draws them from its cards (nippon.ts). */
export const gardenTrees: GardenTree[] = [];

// ---------------------------------------------------------------------- per season

/** Sheets for the sakura in the season the biome is dressed for. */
export function sakuraCards(b: Biome): THREE.Texture[] {
  const s = b.season ?? 'spring';
  const snow = b.groundKind === 'snow';
  const sheet = (n: number, light: number, col: number, deep: number, kind: 'bloom' | 'bare' = 'bloom') => sakuraSheet(b.seed + n, light, col, deep, b.trunkColor, kind, snow);
  if (b.bareTrees) return [sheet(21, 0, 0, 0, 'bare'), sheet(22, 0, 0, 0, 'bare')];
  if (s === 'autumn') return [sheet(21, 0xf08a2e, 0xc8501e, 0x7a2412), sheet(22, 0xf4a838, 0xd8702a, 0x8a3018)];
  if (s === 'summer') return [sheet(21, 0x6aae3c, 0x3e8a2c, 0x1e521c), sheet(22, 0x7ab844, 0x4a9a34, 0x24601e)];
  const p = b.blossom ?? { color: 0xf4b8cc, color2: 0xe89ab4 };
  const deep = mix(p.color2, 0x8a3458, 0.55);
  return [
    sheet(21, mix(p.color, 0xffffff, 0.55), p.color, deep),
    sheet(22, mix(p.color, 0xffffff, 0.75), mix(p.color, 0xffffff, 0.3), mix(p.color2, 0x8a3458, 0.3)),
    sheet(23, mix(p.color, 0xffffff, 0.3), p.color2, mix(deep, 0x5a1c3a, 0.3)),
  ];
}

/** Cards for the sugi (a little blue-green, snow on it in winter). */
export function sugiCards(b: Biome): THREE.Texture[] {
  const snow = b.groundKind === 'snow';
  if (snow) return [sugiCard(b.seed + 24, 0x36503e, 0x243c32, b.trunkColor, true), sugiCard(b.seed + 25, 0x405a42, 0x2a4436, b.trunkColor, true)];
  return [sugiCard(b.seed + 24, 0x3a6a3e, 0x244e34, b.trunkColor, false), sugiCard(b.seed + 25, 0x4a7a42, 0x2c5a36, b.trunkColor, false)];
}

/** Winter in the Japanese landscapes: the plain bamboo and bush cards know no season. */
export const japanSnow = (b: Biome): boolean => b.family === 'japan' && b.groundKind === 'snow';

/** A bamboo clump in winter (the size of textures.ts `bambooCard`): dull green, its canes bowed by the snow on their leaves. */
function snowBambooCard(seed: number, col: number, col2: number): THREE.Texture {
  const W = 256;
  const H = 448;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const a = hex(col);
  const d = hex(col2);
  const cane = hex(0x5e6644);
  const n = 12 + Math.floor(rnd() * 4);
  const canes: [number, number][][] = [];
  for (let k = 0; k < n; k++) {
    const spread = (k / (n - 1)) * 2 - 1 + (rnd() - 0.5) * 0.25;
    const top = 24 + Math.abs(spread) * 120 + rnd() * 60;
    const pts: [number, number][] = [];
    for (let i = 0; i <= 26; i++) {
      const t = i / 26;
      pts.push([W / 2 + spread * (14 + Math.pow(t, 1.8) * W * 0.32 + Math.pow(t, 6) * 18), H - t * (H - top) + Math.pow(t, 5) * (14 + 74 * Math.abs(spread))]);
    }
    canes.push(pts);
  }
  canes.forEach((pts, k) => {
    ctx.strokeStyle = shade(cane, 0.6 + (((k * 7) % n) / n) * 0.45);
    for (let i = 0; i + 1 < pts.length; i++) {
      ctx.lineWidth = 4 * (1 - (i / pts.length) * 0.65);
      ctx.beginPath();
      ctx.moveTo(...pts[i]);
      ctx.lineTo(...pts[i + 1]);
      ctx.stroke();
    }
  });
  for (const pts of canes)
    for (let i = 11; i < pts.length; i++) {
      const [x, y] = pts[i];
      for (let s = 0; s < 2; s++) {
        const side = rnd() < 0.5 ? -1 : 1;
        const light = 0.6 + (1 - y / H) * 0.35 + (rnd() - 0.5) * 0.3;
        ctx.fillStyle = shade(rnd() < 0.5 ? a : d, light);
        // Leaves hanging steeply, pressed together.
        for (let f = 0; f < 4; f++) {
          const len = 8 + rnd() * 7;
          ctx.save();
          ctx.translate(x + side * 1.5, y);
          ctx.rotate(side > 0 ? 0.45 + f * 0.25 + rnd() * 0.2 : Math.PI - 0.45 - f * 0.25 - rnd() * 0.2);
          ctx.beginPath();
          ctx.ellipse(len / 2, 0, len / 2, 1.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        // A pad of snow on the spray.
        if (rnd() < 0.62) {
          const l = 0.86 + rnd() * 0.12;
          ctx.fillStyle = rgb(l * 0.95, l * 0.98, l);
          ctx.beginPath();
          ctx.ellipse(x + side * (3 + rnd() * 3), y - 1.5, 5 + rnd() * 3.5, 2 + rnd() * 1.4, side * 0.35, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  return card(c);
}
export function snowBamboo(b: Biome): THREE.Texture[] {
  return [snowBambooCard(b.seed + 16, 0x4a5c3c, 0x34462f), snowBambooCard(b.seed + 17, 0x42543a, 0x2e402e)];
}

/** A bush under snow (the size of textures.ts `shrubCard`): brown twigs, a few dull leaves, a white cap. */
function snowBushCard(seed: number, col: number): THREE.Texture {
  const W = 128;
  const H = 128;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  const a = hex(col);
  ctx.strokeStyle = rgb(0.3, 0.23, 0.18);
  for (let i = 0; i < 26; i++) {
    ctx.lineWidth = 1 + rnd();
    ctx.beginPath();
    ctx.moveTo(W / 2 + (rnd() - 0.5) * 12, H);
    ctx.lineTo(W / 2 + (rnd() - 0.5) * 106, H - 26 - rnd() * 48);
    ctx.stroke();
  }
  for (let i = 0; i < 620; i++) {
    const ang = Math.PI + rnd() * Math.PI;
    const rr = Math.sqrt(rnd());
    const y = H - 6 + Math.sin(ang) * rr * 66;
    ctx.fillStyle = shade(rnd() < 0.45 ? hex(0x6a5a48) : a, 0.6 + ((H - y) / H) * 0.4 + (rnd() - 0.5) * 0.35);
    ctx.fillRect(W / 2 + Math.cos(ang) * rr * 56, y, 2 + rnd() * 2, 2);
  }
  // Snow over the crown: heavy on top, broken lower down.
  for (let i = 0; i < 420; i++) {
    const ang = Math.PI * (1.06 + rnd() * 0.88);
    const rr = 1 - rnd() * rnd() * 0.5;
    const l = 0.84 + rnd() * 0.14;
    ctx.fillStyle = rgb(l * 0.95, l * 0.98, l);
    ctx.fillRect(W / 2 + Math.cos(ang) * rr * 56 - 2, H - 8 + Math.sin(ang) * rr * 68, 3 + rnd() * 4, 2 + rnd() * 1.5);
  }
  return card(c);
}
export function snowBushes(b: Biome): THREE.Texture[] {
  return [snowBushCard(b.seed + 7, 0x46503c), snowBushCard(b.seed + 8, 0x525040)];
}

/** Cards for the Japanese maple that stands in for the broadleaf kind. */
export function mapleCards(b: Biome): THREE.Texture[] {
  if (b.bareTrees) return broadleafCards(b, false);
  const s = b.season ?? 'spring';
  if (s === 'autumn') return [mapleCard(b.seed + 26, 0xd0361c, 0x7a1612, 0xf07a28, b.trunkColor), mapleCard(b.seed + 27, 0xe0701e, 0x9a2414, 0xf8c040, b.trunkColor)];
  if (s === 'summer') return [mapleCard(b.seed + 26, 0x3e8a2c, 0x1e581c, 0x7ab83a, b.trunkColor), mapleCard(b.seed + 27, 0x4a9a34, 0x246420, 0x8ac840, b.trunkColor)];
  return [mapleCard(b.seed + 26, 0x7ab83a, 0x3a7426, 0xc8503a, b.trunkColor), mapleCard(b.seed + 27, 0x8ac848, 0x468226, 0xb8d850, b.trunkColor)];
}
