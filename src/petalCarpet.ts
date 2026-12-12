// The petals that have already fallen (petals.ts owns this): low banks of them
// along the verges under the sakura, a mat beneath each trunk, and a scatter on
// the road, thicker towards its edges. Draped on the ground in pieces of
// `CHUNK` road samples, built one a frame ahead of the car and dropped behind
// it: one draw call a piece, a few thousand triangles in all. Visual only.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { retroMaterial } from './retro';
import { makeCanvas, rgb, toTexture } from './textures';
import type { SetRoad } from './setpieces';
import type { Crown } from './petals';
import { mulberry32 } from './noise';

const CHUNK = 24;
/** Pieces kept, from the one the car is in. */
const BEHIND = 2;
const AHEAD = 8;
const SALT = 0x2b1d5e47;

/** A tile of petals lying on petals, pale enough for the vertex colours to tint. */
function grain(): THREE.Texture {
  const N = 128;
  const [c, ctx] = makeCanvas(N, N);
  const r = mulberry32(SALT);
  ctx.fillStyle = rgb(0.72, 0.64, 0.67);
  ctx.fillRect(0, 0, N, N);
  for (let i = 0; i < 1100; i++) {
    const x = r() * N;
    const y = r() * N;
    const k = r();
    // Shadowed gaps first, then more and paler petals over them.
    const v = i < 250 ? 0.5 + k * 0.15 : 0.74 + k * 0.3;
    const a = r() * Math.PI;
    ctx.fillStyle = rgb(Math.min(1, v), Math.min(1, v * (0.9 + r() * 0.1)), Math.min(1, v * (0.93 + r() * 0.07)));
    for (const ox of [-N, 0, N])
      for (const oy of [-N, 0, N]) {
        ctx.beginPath();
        ctx.ellipse(x + ox, y + oy, 3.6, 2.2, a, 0, Math.PI * 2);
        ctx.fill();
      }
  }
  return toTexture(c, true);
}

type Gather = (x: number, z: number, r: number, out: Crown[]) => void;

interface Piece {
  mesh: THREE.Mesh | null;
  /** Sakura it was built from: more of them planted since means build it again. */
  trees: number;
}

export class PetalCarpet {
  readonly root = new THREE.Group();
  private road: SetRoad | null = null;
  private gather: Gather | null = null;
  private pieces = new Map<number, Piece>();
  private mat: THREE.ShaderMaterial | null = null;
  private detail = 1;
  private recheck = 0;
  private found: Crown[] = [];

  /** 0: none (ULTRA LOW), 1: all of it. */
  setDetail(d: number): void {
    if (d === this.detail) return;
    this.detail = d;
    this.clear();
  }

  attach(road: SetRoad, gather: Gather): void {
    this.clear();
    this.road = road;
    this.gather = gather;
  }

  detach(): void {
    this.clear();
    this.road = null;
    this.gather = null;
  }

  dispose(): void {
    this.detach();
    (this.mat?.uniforms.uMap.value as THREE.Texture | undefined)?.dispose();
    this.mat?.dispose();
    this.mat = null;
  }

  private clear(): void {
    for (const p of this.pieces.values()) this.drop(p);
    this.pieces.clear();
  }

  private drop(p: Piece): void {
    if (!p.mesh) return;
    this.root.remove(p.mesh);
    p.mesh.geometry.dispose();
  }

  /** `index`: where the camera is on the road; `spring`: petals lie in this land now. */
  update(index: number, spring: boolean, b: Biome): void {
    const road = this.road;
    if (!road || this.detail === 0) return;
    const here = Math.floor(index / CHUNK);
    for (const [k, p] of this.pieces)
      if (k < here - BEHIND || k > here + AHEAD) {
        this.drop(p);
        this.pieces.delete(k);
      }
    if (!spring) return;
    // The nearest piece not built; else now and then one that has gained trees.
    for (let k = Math.max(0, here - 1); k <= here + AHEAD && k * CHUNK < road.length - 1; k++) {
      if (this.pieces.has(k)) continue;
      this.build(k, b);
      return;
    }
    if (++this.recheck % 20) return;
    const k = here + ((this.recheck / 20) % (AHEAD + 1));
    const p = this.pieces.get(k);
    if (p && this.treesOf(k).length > p.trees) this.build(k, b);
  }

  /** The sakura that belong to piece `k`: those whose nearest road sample is in it. */
  private treesOf(k: number): Crown[] {
    const road = this.road!;
    const from = k * CHUNK;
    const to = Math.min(road.length, from + CHUNK);
    const mid = Math.min(road.length - 1, from + CHUNK / 2);
    const all = this.found;
    all.length = 0;
    this.gather!(road.xs[mid], road.zs[mid], CHUNK / 2 + 22, all);
    const lo = Math.max(0, from - 30);
    const hi = Math.min(road.length, to + 30);
    return all.filter((c) => {
      let best = lo;
      let d = Infinity;
      for (let i = lo; i < hi; i += 2) {
        const e = (road.xs[i] - c.x) ** 2 + (road.zs[i] - c.z) ** 2;
        if (e < d) {
          d = e;
          best = i;
        }
      }
      return best >= from && best < to && d < 24 * 24;
    });
  }

  private build(k: number, b: Biome): void {
    const road = this.road!;
    const old = this.pieces.get(k);
    if (old) this.drop(old);
    const trees = this.treesOf(k);
    const piece: Piece = { mesh: null, trees: trees.length };
    this.pieces.set(k, piece);
    if (!trees.length) return;

    // The same petals in the same places every time the piece is built.
    const r = mulberry32((SALT ^ Math.imul(k + 1, 0x9e3779b1) ^ (b.seed ?? 0)) >>> 0);
    const pink = new THREE.Color(b.blossom?.color ?? 0xf4b8cc);
    const pink2 = new THREE.Color(b.blossom?.color2 ?? 0xe89ab4);
    // Held down: lying flat in the sun, the blossom's own colours burn out to white.
    const tones = [pink.clone().lerp(pink2, 0.5), pink, pink2, pink2.clone().lerp(new THREE.Color(0xb04a74), 0.45)].map((c) => c.clone().multiply(new THREE.Color(0.92, 0.84, 0.88)));
    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const nor: number[] = [];
    const idx: number[] = [];
    const vert = (x: number, y: number, z: number, c: THREE.Color, v: number, nx = 0, nz = 0) => {
      pos.push(x, y, z);
      col.push(c.r * v, c.g * v, c.b * v);
      nor.push(nx, 1, nz);
      // Laid over the world: a tile is a metre and a half.
      uv.push(x * 0.68, z * 0.68);
      return pos.length / 3 - 1;
    };
    const ground = (x: number, z: number) => road.heightAt(x, z);
    const water = road.waterLevel;
    const halfAt = (i: number) => (road.halfAt ? road.halfAt(i) : 3.5);

    /** A petal (or a few together) lying flat. */
    const fleck = (x: number, z: number, size: number, lift: number) => {
      const y = ground(x, z);
      if (water !== null && y < water + 0.1) return;
      const a = r() * Math.PI * 2;
      const c = Math.cos(a) * size;
      const s = Math.sin(a) * size;
      const t = tones[(r() * tones.length) | 0];
      const v = 0.92 + r() * 0.2;
      const at = vert(x + c, y + lift, z + s, t, v);
      vert(x - s * 0.62, y + lift, z + c * 0.62, t, v);
      vert(x - c, y + lift, z - s, t, v);
      vert(x + s * 0.62, y + lift, z - c * 0.62, t, v);
      idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
    };

    /** A low bank: ragged, `len` along (ux, uz), `wid` across, `tall` in the middle. */
    const bank = (cx: number, cz: number, ux: number, uz: number, len: number, wid: number, tall: number) => {
      const SEG = 14;
      const y0 = ground(cx, cz);
      if (water !== null && y0 < water + 0.2) return;
      const top = vert(cx, y0 + tall, cz, tones[1], 1);
      // Two rings round the crest: mottled and uneven, so it reads as a heap of
      // small things and not as a sheet.
      const inner: number[] = [];
      const shoulder: number[] = [];
      const rim: number[] = [];
      for (let s = 0; s < SEG; s++) {
        const a = (s / SEG) * Math.PI * 2;
        const ragged = 0.55 + r() * 0.85;
        const lx = Math.cos(a) * len * ragged;
        const lz = Math.sin(a) * wid * ragged;
        const at = (q: number, h: number, t: THREE.Color, v: number) => {
          const x = cx + ux * lx * q - uz * lz * q;
          const z = cz + uz * lx * q + ux * lz * q;
          return vert(x, ground(x, z) + h, z, t, v, (x - cx) * 0.3 + (r() - 0.5) * 0.5, (z - cz) * 0.3 + (r() - 0.5) * 0.5);
        };
        inner.push(at(0.3 + r() * 0.15, tall * (0.55 + r() * 0.8), tones[(r() * 3) | 0], 0.85 + r() * 0.3));
        shoulder.push(at(0.66, tall * (0.35 + r() * 0.6), tones[(r() * 4) | 0], 0.85 + r() * 0.3));
        rim.push(at(1, 0.03, tones[1 + ((r() * 3) | 0)], 0.8 + r() * 0.2));
      }
      for (let s = 0; s < SEG; s++) {
        const n = (s + 1) % SEG;
        idx.push(top, inner[n], inner[s]);
        idx.push(inner[s], inner[n], shoulder[n], inner[s], shoulder[n], shoulder[s]);
        idx.push(shoulder[s], shoulder[n], rim[n], shoulder[s], rim[n], rim[s]);
      }
      // Loose ones over it and about it.
      const loose = Math.round(70 * this.detail);
      for (let i = 0; i < loose; i++) {
        const a = r() * Math.PI * 2;
        const q = 0.6 + r() * 1.1;
        const lx = Math.cos(a) * len * q;
        const lz = Math.sin(a) * wid * q;
        const h = q < 1 ? tall * (1 - q * q) + 0.05 : 0.05;
        fleck(cx + ux * lx - uz * lz, cz + uz * lx + ux * lz, 0.06 + r() * 0.08, h * (q < 1 ? 1.15 : 1));
      }
    };

    const from = k * CHUNK;
    const to = Math.min(road.length, from + CHUNK);
    // Per road sample, which side has sakura close by.
    const beside = new Uint8Array(CHUNK);
    for (const c of trees) {
      let best = from;
      let d = Infinity;
      for (let i = from; i < to; i++) {
        const e = (road.xs[i] - c.x) ** 2 + (road.zs[i] - c.z) ** 2;
        if (e < d) {
          d = e;
          best = i;
        }
      }
      const dx = road.dxs[best];
      const dz = road.dzs[best];
      const side = (c.x - road.xs[best]) * -dz + (c.z - road.zs[best]) * dx >= 0 ? 1 : -1;
      const off = Math.sqrt(d);
      // Under the trunk.
      bank(c.x + (r() - 0.5) * 1.6, c.z + (r() - 0.5) * 1.6, dx, dz, 1.6 + r() * 1.2, 1.2 + r() * 0.8, 0.1 + r() * 0.1);
      if (off > halfAt(best) + 7 || Math.abs(ground(c.x, c.z) - road.ys[best]) > 1.8) continue;
      for (let i = best - 6; i <= best + 6; i++) if (i >= from && i < to) beside[i - from] |= side > 0 ? 1 : 2;
      // Swept into a bank along the road's edge.
      for (let n = 0; n < 2; n++) {
        const i = Math.max(0, Math.min(road.length - 1, best + (n ? 3 : -2) + Math.round((r() - 0.5) * 2)));
        const wid = 0.55 + r() * 0.5;
        const o = (halfAt(i) + wid * 0.85 + r() * 0.5) * side;
        const x = road.xs[i] - road.dzs[i] * o;
        const z = road.zs[i] + road.dxs[i] * o;
        bank(x, z, road.dxs[i], road.dzs[i], 1.3 + r() * 1.2, wid, 0.15 + r() * 0.18);
      }
    }
    // On the road: thick at the edges, thinning to the crown of it.
    for (let i = from; i < to; i++) {
      const has = beside[i - from];
      if (!has) continue;
      const hw = halfAt(i);
      const n = Math.round((has === 3 ? 26 : 15) * this.detail);
      for (let m = 0; m < n; m++) {
        let side = r() < 0.5 ? -1 : 1;
        if (has === 1 && r() < 0.6) side = 1;
        if (has === 2 && r() < 0.6) side = -1;
        const o = side * (hw + 0.5) * (1 - Math.pow(r(), 1.8));
        const along = r();
        const x = road.xs[i] + road.dxs[i] * along - road.dzs[i] * o;
        const z = road.zs[i] + road.dzs[i] * along + road.dxs[i] * o;
        fleck(x, z, 0.055 + r() * 0.075, 0.045);
      }
    }
    if (!idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    if (!this.mat) {
      this.mat = retroMaterial({ map: grain(), texGain: 1.05, foliage: true, side: THREE.DoubleSide });
      this.mat.polygonOffset = true;
      this.mat.polygonOffsetFactor = -2;
      this.mat.polygonOffsetUnits = -4;
    }
    piece.mesh = new THREE.Mesh(g, this.mat);
    this.root.add(piece.mesh);
  }
}
