// The ground of an industrial site: concrete slabs with joints, cracks and
// stains over the levelled land, broken away in crumbs toward the fence and in
// holes here and there, with skid marks, oil, worn paint, drains and puddles
// on it. At night, pools of lamplight. The land underneath turns from meadow
// to dirt and gravel well before the fence (stageMesh.ts), so nothing ends on
// a line.

import * as THREE from 'three';
import { onGround } from './ground';
import { fbm, smoothstep, stream } from './noise';
import { retroMaterial } from './retro';
import { LAMP_LAYERS, lampMaterial } from './siteBeams';
import type { SiteEnv } from './siteKit';
import { OPEN, fromSite, toLocal, toWorldAt } from './sites';
import type { SitePlan } from './sites';
import type { Stage } from './stage';
import { without } from './sunPatches';
import type { P2 } from './siteKitPlan';
import { hash, makeCanvas, paint, pfbm, sized, wrapped } from './textures';

/** Metres the paving picture covers, and the size of its cells. */
const TILE = 16;
const CELL = 4;
/** Height of the paving over the site's level. */
export const PAVE = 0.015;

let paving: { t: THREE.Texture; key: string } | null = null;
let marks: { t: THREE.Texture; key: string } | null = null;

const keep = (c: HTMLCanvasElement, wrap: boolean): THREE.Texture => {
  const t = new THREE.CanvasTexture(sized(c));
  t.wrapS = t.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace;
  t.userData.keep = true;
  return t;
};

/** Four by four slabs of 4 m, each poured on its own day. */
function pavingTexture(half: string): THREE.Texture {
  if (paving?.key === half) return paving.t;
  paving?.t.dispose();
  const S = 512;
  const [c, g] = paint(S, S, (u, v, x, y) => {
    const [i, j] = [Math.floor(u * 4), Math.floor(v * 4)];
    const slab = 0.9 + hash(i, j, 41) * 0.2;
    const big = pfbm(u, v, 4, 11, 4);
    const fine = hash(x, y, 5);
    const damp = smoothstep(0.52, 0.72, pfbm(u, v, 3, 77, 4));
    let k = 118 * slab * (0.84 + big * 0.34) * (0.93 + fine * 0.14) * (1 - damp * 0.24);
    // Joints between slabs, filled with dirt; every slab a touch darker at its rim.
    const [fx, fy] = [Math.min(u * 4 - i, 1 - (u * 4 - i)), Math.min(v * 4 - j, 1 - (v * 4 - j))];
    const rim = Math.min(fx, fy);
    if (rim < 0.008 + hash(x >> 2, y >> 2, 9) * 0.006) k *= 0.42;
    else k *= 0.9 + 0.1 * Math.min(1, rim * 9);
    return [k * 1.02, k, k * (0.94 - damp * 0.05)];
  });
  const r = stream(5, 0x9a7);
  // Cracks wander across, a few slabs are patched with tar.
  g.lineCap = 'round';
  for (let q = 0; q < 15; q++) {
    let [x, y, a] = [r() * S, r() * S, r() * 6.28];
    const n = 14 + Math.floor(r() * 26);
    for (let k = 0; k < n; k++) {
      const [x1, y1] = [x + Math.cos(a) * 9, y + Math.sin(a) * 9];
      g.strokeStyle = `rgba(38,34,30,${0.55 + r() * 0.3})`;
      g.lineWidth = 0.8 + r() * 1.5;
      wrapped(S, S, x, y, (px, py) => {
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + x1 - x, py + y1 - y);
        g.stroke();
      });
      [x, y] = [(x1 + S) % S, (y1 + S) % S];
      a += (r() - 0.5) * 1.1;
    }
  }
  for (let q = 0; q < 3; q++) {
    const [i, j] = [Math.floor(r() * 4), Math.floor(r() * 4)];
    const [w, h] = [30 + r() * 80, 18 + r() * 40];
    g.fillStyle = `rgba(44,44,46,${0.14 + r() * 0.16})`;
    g.fillRect(i * 128 + 8 + r() * (112 - w), j * 128 + 8 + r() * (112 - h), w, h);
  }
  // Stones, weeds in the joints.
  for (let q = 0; q < 260; q++) {
    const joint = Math.floor(r() * 4) * 128 + (r() - 0.5) * 5;
    const [x, y] = r() < 0.5 ? [joint, r() * S] : [r() * S, joint];
    g.fillStyle = r() < 0.55 ? `rgba(86,98,54,${0.35 + r() * 0.4})` : 'rgba(180,172,156,0.6)';
    wrapped(S, S, x, y, (px, py) => g.fillRect(px, py, 2 + r() * 4, 2 + r() * 3));
  }
  paving = { t: keep(c, true), key: half };
  return paving.t;
}

type Rect = [number, number, number, number];
/** What lies on the paving: rectangles of a 512 sheet as [u0, v0, u1, v1]. */
const cut = (x: number, y: number, w: number, h: number): Rect => [(x + 1) / 512, 1 - (y + h - 1) / 512, (x + w - 1) / 512, 1 - (y + 1) / 512];
const MARK = {
  ARC: cut(0, 0, 256, 256),
  LINES: cut(256, 0, 256, 64),
  OIL: cut(256, 64, 128, 128),
  DRAIN: cut(384, 64, 64, 64),
  COVER: cut(448, 64, 64, 64),
  STAIN: cut(384, 128, 128, 128),
  PAINT: cut(0, 256, 256, 32),
  HATCH: cut(0, 288, 256, 96),
  ARROW: cut(256, 256, 128, 128),
  PUDDLE: cut(256, 384, 256, 128),
  CRUMBS: cut(0, 384, 256, 128),
  RING: cut(384, 256, 128, 128),
};

/** Cut-outs with grain: what is faint is drawn as scattered specks, which stay crisp in big pixels. */
function markTexture(half: string): THREE.Texture {
  if (marks?.key === half) return marks.t;
  marks?.t.dispose();
  const S = 512;
  const [c, g] = makeCanvas(S, S);
  const img = g.createImageData(S, S);
  const D = img.data;
  const dot = (x: number, y: number, hex: number, a: number) => {
    if (hash(x, y, 3) * 0.75 + hash(x >> 1, y >> 1, 8) * 0.25 > a) return;
    const i = (y * S + x) * 4;
    const k = 0.85 + hash(x, y, 6) * 0.3;
    D[i] = ((hex >> 16) & 255) * k;
    D[i + 1] = ((hex >> 8) & 255) * k;
    D[i + 2] = (hex & 255) * k;
    D[i + 3] = 255;
  };
  const area = (x0: number, y0: number, w: number, h: number, f: (u: number, v: number, x: number, y: number) => [number, number]) => {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const [hex, a] = f((x + 0.5) / w, (y + 0.5) / h, x, y);
        if (a > 0) dot(x0 + x, y0 + y, hex, a);
      }
  };
  const n = (u: number, v: number, s: number) => pfbm(u, v, 5, s, 4);
  const TAR = 0x1e1d1e;
  // A pair of tire tracks round a quarter circle, and straight ones.
  area(0, 0, 256, 256, (u, v) => {
    const d = Math.hypot(u, 1 - v);
    const t = Math.atan2(1 - v, u) / 1.571;
    const fade = smoothstep(0, 0.25, t) * smoothstep(1, 0.7, t);
    const track = Math.max(smoothstep(0.028, 0.012, Math.abs(d - 0.74)), smoothstep(0.028, 0.012, Math.abs(d - 0.93)) * 0.8);
    return [TAR, track * fade * (0.35 + n(u, v, 4) * 0.7)];
  });
  area(256, 0, 256, 64, (u, v) => [TAR, Math.max(smoothstep(0.12, 0.05, Math.abs(v - 0.2)), smoothstep(0.12, 0.05, Math.abs(v - 0.8))) * smoothstep(0, 0.2, u) * smoothstep(1, 0.5, u) * (0.35 + n(u, v, 9) * 0.7)]);
  const blot = (u: number, v: number, s: number) => smoothstep(0.5, 0.2, Math.hypot(u - 0.5, v - 0.5) + (n(u, v, s) - 0.5) * 0.34);
  area(256, 64, 128, 128, (u, v) => [0x241f1c, blot(u, v, 12) * 0.95]);
  area(384, 128, 128, 128, (u, v) => [0x7a4a32, blot(u, v, 15) * 0.6]);
  area(384, 64, 64, 64, (u, v) => (u < 0.08 || v < 0.08 || u > 0.92 || v > 0.92 ? [0x6a6c6a, 1] : [Math.floor(v * 7) % 2 ? 0x141414 : 0x55595a, 1]));
  area(448, 64, 64, 64, (u, v) => {
    const d = Math.hypot(u - 0.5, v - 0.5);
    return d > 0.48 ? [0, 0] : [d > 0.41 ? 0x3a3c3c : (Math.floor(u * 9) + Math.floor(v * 9)) % 2 ? 0x55585a : 0x6a6e6e, 1];
  });
  area(0, 256, 256, 32, (u, v) => [0xd8c878, Math.abs(v - 0.5) < 0.38 ? 0.25 + n(u, v, 21) * 0.95 : 0]);
  area(0, 288, 256, 96, (u, v) => {
    const edge = u < 0.03 || u > 0.97 || v < 0.08 || v > 0.92;
    return [0xe0bc48, edge || (u * 8 + v * 3) % 1 < 0.42 ? 0.2 + n(u, v, 23) * 0.9 : 0];
  });
  area(256, 256, 128, 128, (u, v) => {
    const head = v < 0.45 && Math.abs(u - 0.5) < v * 0.8;
    return [0xe4e0d2, head || (v >= 0.42 && v < 0.96 && Math.abs(u - 0.5) < 0.11) ? 0.25 + n(u, v, 25) * 0.9 : 0];
  });
  area(384, 256, 128, 128, (u, v) => {
    const d = Math.hypot(u - 0.5, v - 0.5);
    return [0x3a3430, Math.max(smoothstep(0.05, 0.02, Math.abs(d - 0.42)) * 0.8, smoothstep(0.4, 0, d) * 0.3)];
  });
  // Standing water: the sky lies in it.
  area(256, 384, 256, 128, (u, v, x, y) => {
    const d = Math.hypot((u - 0.5) * 1.02, (v - 0.5) * 1.04) + (n(u, v, 31) - 0.5) * 0.3;
    if (d > 0.42) return [0x4a463e, smoothstep(0.52, 0.42, d) * 0.7];
    return [(x + y) % 23 < 2 ? 0xb8c4cc : 0x8494a0, 1];
  });
  area(0, 384, 256, 128, (u, v, x, y) => {
    const k = hash(x >> 2, y >> 2, 51);
    const m = blot(u, v, 33);
    return k < m * 0.5 ? [k < 0.12 ? 0xb0a890 : 0x6e675a, 1] : [0, 0];
  });
  g.putImageData(img, 0, 0);
  marks = { t: keep(c, false), key: half };
  return marks.t;
}

let markMat: THREE.ShaderMaterial | null = null;

/** Builds up a flat mesh on the ground. */
class Flat {
  pos: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  extra: number[] = [];
  idx: number[] = [];

  get n(): number {
    return this.pos.length / 3;
  }

  put(x: number, y: number, z: number, u: number, v: number, c: THREE.Color, k = 1, e = 0): number {
    this.pos.push(x, y, z);
    this.uv.push(u, v);
    this.col.push(c.r * k, c.g * k, c.b * k);
    this.extra.push(e);
    return this.n - 1;
  }

  mesh(mat: THREE.Material, edge: boolean): THREE.Mesh | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (edge) g.setAttribute('aEdge', new THREE.Float32BufferAttribute(this.extra, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return new THREE.Mesh(g, mat);
  }
}

/** How much of the land at (x, z) is dirt and gravel for a site near by: 1 on it, fading raggedly outside its fence. */
export function siteDirt(stage: Pick<Stage, 'siteOn'>, x: number, z: number): number {
  const s = stage.siteOn(x, z, 15);
  if (!s) return 0;
  // (A quarry's ground has its own look: only round its yards.)
  if (s.pit) return smoothstep(9, -3, fromSite({ claim: s.claim, rects: s.rects.slice(0, s.parts.pads.length) }, x, z, 20) + fbm(x / 9, z / 9, 77, 3) * 9);
  const p = toLocal(s.claim, x, z);
  const d = Math.max(Math.abs(p.x) - s.claim.hw, Math.abs(p.z) - s.claim.hd);
  return smoothstep(9, -3, d + fbm(x / 9, z / 9, 77, 3) * 9);
}

/** The paving and what lies on it, added to `root`. */
export function addPaving(root: THREE.Object3D, stage: Stage, s: SitePlan, env: SiteEnv, light: (x: number, z: number) => boolean): void {
  const half = String(env.low);
  const r = stream(s.seed, 0x6b21);
  const c = s.claim;
  const W = stage.walls!;
  const care = s.style?.care ?? 0.5;
  const base = new THREE.Color(env.snow ? 0xd0d8e0 : [0xb8b2a4, 0xaeaca4, 0xb8aa98, 0xa8a49c][Math.floor(r() * 4)]);
  const rust = new THREE.Color(0x8a5a42);
  const at = (u: number, v: number) => toWorldAt(c, u, v);
  // Distance to the road's limit, near its samples; where it runs in a cutting the paving stays off.
  const grid = new Map<number, number[]>();
  const key = (x: number, z: number) => Math.floor(x / 16) * 4096 + Math.floor(z / 16);
  for (let i = s.a; i <= s.b; i += 2) {
    const k = key(stage.xs[i], stage.zs[i]);
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  }
  const lim = (i: number) => Math.max(W.left[i] < OPEN * 0.5 ? W.left[i] : stage.hw[i] + 1, W.right[i] < OPEN * 0.5 ? W.right[i] : stage.hw[i] + 1);
  const road = (x: number, z: number): { away: number; cut: boolean } => {
    let away = 30;
    let sunk = false;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const i of grid.get(key(x + a * 16, z + b * 16)) ?? []) {
          const d = Math.hypot(stage.xs[i] - x, stage.zs[i] - z) - lim(i);
          away = Math.min(away, d);
          if (d < 0.7 && s.rise[i - s.a] < -0.04) sunk = true;
        }
    return { away, cut: sunk };
  };
  const closed = s.buildings.filter((b) => !(b.look === 'ruin' && !b.lane));
  const under = (x: number, z: number) => closed.some((b) => {
    const p = toLocal(b, x, z);
    return Math.abs(p.x) < b.w / 2 - 0.15 && Math.abs(p.z) < b.d / 2 - 0.15;
  });
  const hot = (s.goods ?? []).filter((g) => g.k === 'slabpile' || g.k === 'heap' || g.k === 'beams');
  const flat = new Flat();
  const [nx, nz] = [Math.round((c.hw * 2) / CELL), Math.round((c.hd * 2) / CELL)];
  const [dx, dz] = [(c.hw * 2) / nx, (c.hd * 2) / nz];
  const seen: { cut: boolean; under: boolean }[] = [];
  const tint = new THREE.Color();
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const [u, v] = [-c.hw + i * dx, -c.hd + j * dz];
      const p = at(u, v);
      const q = road(p.x, p.z);
      seen.push({ cut: q.cut, under: under(p.x, p.z) });
      const inset = Math.min(c.hw - Math.abs(u), c.hd - Math.abs(v));
      const big = fbm(p.x / 17, p.z / 17, 19, 3);
      let e = Math.max(0, Math.min(1.1, 1.1 - (inset + big * 7) / 8));
      // Holes, more of them where nobody cares.
      e = Math.max(e, smoothstep(0.16, 0.42, fbm(p.x / 13, p.z / 13, 23, 3)) * (0.7 - 0.45 * care));
      // Snow lies where nobody drives.
      if (env.snow) e = Math.max(e, smoothstep(2, 9, q.away + big * 8) * 0.62);
      e *= smoothstep(0.2, 3.5, q.away);
      // By the road too it crumbles away at the very border.
      e = Math.max(e, smoothstep(5.5, 0.5, inset + big * 5) * 0.95);
      // Dirt trodden and rusted in: by the piles, and in broad patches.
      let red = 0;
      for (const g of hot) red = Math.max(red, smoothstep(9, 2, Math.hypot(g.x - p.x, g.z - p.z)));
      tint.copy(base).lerp(rust, env.snow ? red * 0.15 : red * 0.32);
      flat.put(p.x, s.y + PAVE, p.z, u / TILE, v / TILE, tint, 0.86 + big * 0.34 + fbm(p.x / 5, p.z / 5, 29, 2) * 0.12, e);
    }
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const q = [j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i];
      if (q.some((k) => seen[k].cut) || q.every((k) => seen[k].under)) continue;
      if (q.some((k) => seen[k].under) || [0, 1, 2, 3, 4].some((k) => {
        const p = at(-c.hw + (i + 0.5 + (k % 2 ? 0.25 : -0.25) * (k < 4 ? 1 : 0)) * dx, -c.hd + (j + 0.5 + (k < 2 ? 0.25 : -0.25) * (k < 4 ? 1 : 0)) * dz);
        return under(p.x, p.z);
      })) {
        // By a wall in small pieces, so that none of it lies on the floor indoors.
        const N = 7;
        const mix = (u: number, v: number): number => {
          const w = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v];
          const p = at(-c.hw + (i + u) * dx, -c.hd + (j + v) * dz);
          const sum = (a: number[], n: number, k: number) => w.reduce((t, f, e) => t + f * a[q[e] * n + k], 0);
          return flat.put(p.x, s.y + PAVE, p.z, (-c.hw + (i + u) * dx) / TILE, (-c.hd + (j + v) * dz) / TILE, tint.setRGB(sum(flat.col, 3, 0), sum(flat.col, 3, 1), sum(flat.col, 3, 2)), 1, sum(flat.extra, 1, 0));
        };
        for (let a = 0; a < N; a++)
          for (let b = 0; b < N; b++) {
            const p = at(-c.hw + (i + (a + 0.5) / N) * dx, -c.hd + (j + (b + 0.5) / N) * dz);
            if (under(p.x, p.z)) continue;
            const e = [mix(a / N, b / N), mix((a + 1) / N, b / N), mix((a + 1) / N, (b + 1) / N), mix(a / N, (b + 1) / N)];
            flat.idx.push(e[0], e[2], e[1], e[0], e[3], e[2]);
          }
        continue;
      }
      const m = [0, 2].map((k) => (flat.pos[q[0] * 3 + k] + flat.pos[q[2] * 3 + k]) / 2);
      if (road(m[0], m[1]).cut) continue;
      flat.idx.push(q[0], q[2], q[1], q[0], q[3], q[2]);
    }
  // Beside a sunken lane the paving is laid along it, up to its wall and over the bank behind.
  for (const e of s.edges) {
    if (e.kind !== 'retaining') continue;
    const l = e.side > 0 ? W.right : W.left;
    let before = -1;
    for (let i = e.a; i <= e.b; i += 2) {
      if (l[i] > OPEN * 0.5) continue;
      const row = [0.35, 3.4, 7].map((o) => {
        const p = stage.sideOf(i, e.side, l[i] + o);
        const q = toLocal(c, p.x, p.z);
        return flat.put(p.x, s.y + PAVE + 0.012, p.z, q.x / TILE, q.z / TILE, base, 0.9 + fbm(p.x / 17, p.z / 17, 19, 3) * 0.3);
      });
      if (before >= 0 && Math.min(s.rise[i - s.a], s.rise[Math.max(0, i - 2 - s.a)]) < -0.03)
        for (let k = 0; k < 2; k++) {
          const [a, b, d, f] = [before + k, before + k + 1, row[k + 1], row[k]];
          if (e.side > 0) flat.idx.push(a, b, d, a, d, f);
          else flat.idx.push(a, d, b, a, f, d);
        }
      before = row[0];
    }
  }
  // In the lane itself, a gutter of concrete from the road to the wall.
  for (const side of [-1, 1] as const) {
    let before = -1;
    for (let i = s.a; i <= s.b; i++) {
      const l = (side > 0 ? W.right : W.left)[i];
      if (s.rise[i - s.a] > -0.03 || l > OPEN * 0.5) {
        before = -1;
        continue;
      }
      const row = [stage.hw[i] - 0.5, l + 0.05].map((o, k) => {
        const p = stage.sideOf(i, side, o);
        return flat.put(p.x, stage.ys[i] + 0.028, p.z, (k ? l : stage.hw[i]) / TILE, i / TILE, base, k ? 0.62 : 0.8);
      });
      if (before >= 0) flat.idx.push(before, before + 1, row[1], before, row[1], row[0]);
      before = row[0];
    }
  }
  const mat = onGround(retroMaterial({ map: pavingTexture(half), yard: true, texGain: 1.12, side: THREE.DoubleSide, ...(env.wet ? { reflect: 0.32, spec: 0.3, gloss: 30 } : {}) }), 1);
  const m = flat.mesh(mat, true);
  if (m) root.add(m);

  // ------------------------------------------------------------ marks
  const mark = new Flat();
  const white = new THREE.Color(0xffffff);
  const lay = (x: number, z: number, rot: number, w: number, d: number, R: Rect, k = 1, y = 0.012) => {
    // Never on the road's own surface (it lies higher), in a cutting or indoors.
    if (light(x, z)) return;
    const o = { x, z, rot };
    const [a, b, e, f] = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([u, v], n) => {
      const p = toWorldAt(o, u / 2, v / 2);
      return mark.put(p.x, s.y + PAVE + y, p.z, n === 0 || n === 3 ? R[0] : R[2], n < 2 ? R[1] : R[3], white, k);
    });
    mark.idx.push(a, e, b, a, f, e);
  };
  /** Somewhere in the yard at least `off` m from the road's limit, or beside it. */
  const spot = (from: number, to: number): { x: number; z: number; rot: number } | null => {
    for (let k = 0; k < 12; k++) {
      const i = s.a + 10 + Math.floor(r() * (s.b - s.a - 20));
      const side = r() < 0.5 ? 1 : -1;
      const l = (side > 0 ? W.right : W.left)[i];
      if (l > OPEN * 0.5 || Math.abs(s.rise[i - s.a]) > 0.05) continue;
      const p = stage.sideOf(i, side, l + from + r() * (to - from));
      const q = road(p.x, p.z);
      const e = toLocal(c, p.x, p.z);
      if (q.away < from - 0.3 || q.cut || Math.abs(e.x) > c.hw - 8 || Math.abs(e.z) > c.hd - 8 || light(p.x, p.z)) continue;
      return { ...p, rot: s.heads[i - s.a] };
    }
    return null;
  };
  const many = (n: number, from: number, to: number, f: (p: { x: number; z: number; rot: number }) => void) => {
    for (let k = 0; k < n; k++) {
      const p = spot(from, to);
      if (p) f(p);
    }
  };
  if (!env.snow) {
    many(26, 9, 26, (p) => {
      const w = 11 + r() * 9;
      lay(p.x, p.z, r() * 6.28, w, w, MARK.ARC, 1);
    });
    many(24, 4, 20, (p) => lay(p.x, p.z, p.rot + 1.571 + (r() - 0.5) * 0.7, 9 + r() * 6, 2.2, MARK.LINES));
  }
  many(26, 2, 18, (p) => lay(p.x, p.z, r() * 6.28, 1.6 + r() * 3, 1.6 + r() * 3, r() < 0.65 ? MARK.OIL : MARK.STAIN));
  many(14, 2, 12, (p) => lay(p.x, p.z, c.rot, 0.9, 0.9, r() < 0.5 ? MARK.DRAIN : MARK.COVER));
  many(26, 1.5, 20, (p) => lay(p.x, p.z, r() * 6.28, 4 + r() * 4, 2 + r() * 2, MARK.CRUMBS));
  many(env.wet ? 60 : env.snow ? 0 : 12, 1.6, 22, (p) => lay(p.x, p.z, r() * 6.28, 3 + r() * 6, 1.8 + r() * 3, MARK.PUDDLE, env.night ? 0.8 : 1, 0.016));
  if (!env.snow)
    for (const q of s.lots ?? []) {
      if (r() < 0.25) continue;
      // Worn lines round what is set out there.
      const line = (u: number, v: number, L: number, turn: number) => {
        const n = Math.max(1, Math.round(L / 6));
        for (let k = 0; k < n; k++) {
          const o = ((k + 0.5) / n - 0.5) * L;
          const p = toWorldAt(q, turn ? u : u + o, turn ? v + o : v);
          lay(p.x, p.z, q.rot + turn, L / n, 0.22, MARK.PAINT);
        }
      };
      for (const sd of [-1, 1]) {
        line(0, (sd * q.d) / 2, q.w, 0);
        line((sd * q.w) / 2, 0, q.d, Math.PI / 2);
      }
      if (q.k === 'lorries' || q.k === 'cars') {
        const [n, step] = q.k === 'cars' ? [10, 2.9] : [5, 4.5];
        for (let k = 1; k < n; k++) line((k - n / 2) * step, 0, q.d - 2, Math.PI / 2);
      }
    }
  // Hatched ground before the doors.
  if (!env.snow)
    for (const b of s.buildings)
      for (const d of b.doors) {
        if (d.road || d.y > 0.5) continue;
        const off = ((d.side % 2 ? b.w : b.d) / 2 + 2) * (d.side < 2 ? 1 : -1);
        const p = toWorldAt(b, d.side % 2 ? off : d.at, d.side % 2 ? d.at : off);
        if (road(p.x, p.z).away > 2.4) lay(p.x, p.z, b.rot + (d.side % 2 ? Math.PI / 2 : 0), d.w + 0.6, 2.6, MARK.HATCH);
      }
  if (!markMat) {
    markMat = onGround(retroMaterial({ map: markTexture(half), alphaTest: true, texGain: 1.2, side: THREE.DoubleSide }), 2);
  }
  markMat.uniforms.uMap.value = markTexture(half);
  const n = mark.mesh(markMat, false);
  if (n) root.add(n);
  mat.uniforms.uMap.value = pavingTexture(half);
}

// ---------------------------------------------------------------- lamplight
let poolMat: THREE.ShaderMaterial | null = null;

/** Pools of light on the ground: x, y, z, radius, colour (the cube of 1 + c times the night's own light), none of it
 *  inside `walls`. One draw call. */
export function lampPools(list: { x: number; y: number; z: number; r: number; c: [number, number, number] }[], walls: { x: number; z: number; rot: number; w: number; d: number }[]): THREE.Mesh | null {
  if (!list.length) return null;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const SEG = 20;
  const rings = [[0, 1], [0.15, 0.92], [0.3, 0.72], [0.46, 0.48], [0.62, 0.26], [0.81, 0.1], [1, 0]];
  // Buildings are cut out, up to the middle of their walls: their insides have their own light.
  const houses = walls.map((b) => ({ x: b.x, z: b.z, r: Math.hypot(b.w, b.d) / 2, pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]): P2 => {
    const p = toWorldAt(b, u * (b.w / 2 - 0.2), v * (b.d / 2 - 0.2));
    return [p.x, p.z];
  }) }));
  for (const l of list) {
    const near = houses.filter((h) => Math.hypot(h.x - l.x, h.z - l.z) < h.r + l.r);
    const at = (f: number, i: number): P2 => [l.x + Math.cos((i / SEG) * Math.PI * 2) * f * l.r, l.z + Math.sin((i / SEG) * Math.PI * 2) * f * l.r];
    const first = idx.length;
    for (let j = 0; j + 1 < rings.length; j++)
      for (let i = 0; i < SEG; i++) {
        const [[f0, k0], [f1, k1]] = [rings[j], rings[j + 1]];
        const cell = j ? [at(f0, i), at(f0, i + 1), at(f1, i + 1), at(f1, i)] : [at(0, 0), at(f1, i + 1), at(f1, i)];
        for (const poly of near.reduce((q, h) => without(q, h.pts), [cell])) {
          const o = pos.length / 3;
          for (const [x, z] of poly) {
            const t = Math.min(1, Math.max(0, (Math.hypot(x - l.x, z - l.z) / l.r - f0) / (f1 - f0)));
            pos.push(x, l.y, z);
            for (const c of l.c) col.push((1 + c * (k0 + (k1 - k0) * t)) ** 3 - 1);
          }
          for (let q = 1; q + 1 < poly.length; q++) idx.push(o, o + q, o + q + 1);
        }
      }
    // (Laid on several times: a layer can at most double what it lies on.)
    const tris = idx.slice(first);
    for (let n = 1; n < LAMP_LAYERS; n++) idx.push(...tris);
  }
  const count = pos.length / 3;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aRim', new THREE.BufferAttribute(new Float32Array(count).fill(0.5), 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  // Among the solid things, between the ground and what stands on it: laid so far forward to lie on the ground, it would
  // come through a wall it is just behind.
  poolMat ??= lampMaterial().clone();
  poolMat.uniforms = lampMaterial().uniforms;
  poolMat.transparent = false;
  const m = new THREE.Mesh(g, poolMat);
  m.renderOrder = 0.5;
  return m;
}
