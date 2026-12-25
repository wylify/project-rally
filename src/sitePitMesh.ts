// What of a quarry (worksPit.ts) is neither land nor goods: the colours of its
// stone, the water in its ponds, the belts from its crusher up to the rim.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { stream } from './noise';
import { retroMaterial } from './retro';
import type { SitePlan } from './sites';
import { pitStone } from './worksPit';
import { ST } from './siteTiles';
import { shade } from './siteSkin';
import type { Skin, V } from './siteSkin';
import type { Obstacle, Stage } from './stage';

/** Terrain cells (stage.ts). */
const CELL = 2.5;

/** How a quarry's ground looks: beds of rock by height, its dust, its rolled ways. */
export interface PitLook {
  beds: THREE.Color[];
  flat: THREE.Color;
  way: THREE.Color;
  water: THREE.Color;
  /** Thickness of a bed (m), and how the beds dip. */
  bed: number;
  dip: [number, number];
}

const looks = new WeakMap<object, PitLook>();

/** The terrain's shader tints all ground by the corner of the ground's texture (retro.ts): what bare stone is to be divided by, so that it keeps its own colour. */
export function groundTint(t: THREE.Texture): THREE.Color {
  const c = t.image as HTMLCanvasElement | undefined;
  const g = c?.getContext?.('2d', { willReadFrequently: true });
  const out = new THREE.Color(0, 0, 0);
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const d = g?.getImageData?.(x * (c!.width - 1), y * (c!.height - 1), 1, 1)?.data;
    if (!d || !d[0]) return new THREE.Color(1, 1, 1);
    out.r += d[0] / 1020;
    out.g += d[1] / 1020;
    out.b += d[2] / 1020;
  }
  // (Only its hue: how bright it makes the ground stays.)
  return out.multiplyScalar(3 / (out.r + out.g + out.b));
}

export function pitLook(s: SitePlan, b: Biome): PitLook {
  const key = s.pit!;
  let l = looks.get(key);
  if (!l) {
    const r = stream(s.seed, 0x57f);
    const q = pitStone(s.seed);
    const c = (hex: number) => new THREE.Color(hex);
    looks.set(key, (l = { beds: q.beds.map(c), flat: c(q.flat), way: c(q.way), water: c(b.water?.ice ? 0xb8ccd4 : q.water), bed: 1.7 + r() * 1.5, dip: [(r() - 0.5) * 0.03, (r() - 0.5) * 0.03] }));
  }
  return l;
}

/** The ponds' water. */
export function addPits(root: THREE.Object3D, stage: Stage): void {
  for (const s of stage.sites) addPonds(root, s, stage.biome);
}

/** ...of one works. */
export function addPonds(root: THREE.Object3D, s: SitePlan, b: Biome): void {
  for (const p of s.pit?.ponds ?? []) {
    const g = new THREE.CircleGeometry(p.r * 1.25, 28).rotateX(-Math.PI / 2);
    const c = pitLook(s, b).water;
    const n = g.getAttribute('position').count;
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    const m = new THREE.Mesh(g, retroMaterial({ water: true, gloss: b.water?.ice ? 0.15 : 0.9 }));
    m.position.set(p.x, s.y + p.y, p.z);
    root.add(m);
  }
}

/** Where a belt's trestles stand: spot, height of the belt there, and the ground's. */
export function beltFeet(s: SitePlan, ground: (x: number, z: number) => number): { x: number; z: number; y: number; foot: number; rot: number }[] {
  const out: { x: number; z: number; y: number; foot: number; rot: number }[] = [];
  for (const { a, b } of s.pit?.belts ?? []) {
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const n = Math.max(2, Math.round(L / 16));
    for (let k = 1; k <= n; k++) {
      const t = k / n - (k === n ? 0.02 : 0);
      const [x, z, y] = [a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t, s.y + a[1] + (b[1] - a[1]) * t];
      // (None on the way: the belt spans it.)
      let near = Infinity;
      for (let i = s.pit!.from; i <= s.pit!.to; i += 2) near = Math.min(near, Math.hypot(s.xs[i] - x, s.zs[i] - z) - s.hw[i]);
      if (near > 2.6) out.push({ x, z, y, foot: ground(x, z), rot: Math.atan2(b[0] - a[0], b[2] - a[2]) });
    }
  }
  return out;
}

export function beltColliders(s: SitePlan, ground: (x: number, z: number) => number): Obstacle[] {
  return beltFeet(s, ground).map((f) => ({ x: f.x, z: f.z, r: 1.7, kind: 'wall', scale: 1, box: { cx: f.x, cz: f.z, ux: Math.cos(f.rot), uz: -Math.sin(f.rot), hw: 1.7, hd: 0.45 }, y0: f.foot - 0.6, y1: f.y - 0.4 }));
}

/** Draws the belts: a covered lattice bridge on trestles, the stone falling from its head. Each piece goes into the skin `at` gives for its place. */
export function drawBelts(at: (x: number, z: number) => Skin, s: SitePlan, ground: (x: number, z: number) => number, paint: number): void {
  for (const { a, b } of s.pit?.belts ?? []) {
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const [ux, uz] = [(b[0] - a[0]) / L, (b[2] - a[2]) / L];
    const n = Math.max(2, Math.round(L / 6));
    const P = (t: number, o: number, y: number): V => [a[0] + (b[0] - a[0]) * t + uz * o, s.y + a[1] + (b[1] - a[1]) * t + y, a[2] + (b[2] - a[2]) * t - ux * o];
    for (let k = 0; k < n; k++) {
      const [t0, t1] = [k / n, (k + 1) / n];
      const m = P((t0 + t1) / 2, 0, 0);
      const sk = at(m[0], m[2]);
      sk.light = null;
      // The belt in its trough, a lid of sheet over it, lattice either side.
      sk.set(ST.STEEL, 0x3a3e40).poly([P(t0, -0.9, 0), P(t0, 0.9, 0), P(t1, 0.9, 0), P(t1, -0.9, 0)], [0, -1, 0]);
      sk.set(ST.SHEET, shade(paint, k % 5 === 3 ? 0.8 : 1));
      for (const o of [-1, 1]) {
        sk.poly([P(t0, o * 0.95, 0), P(t1, o * 0.95, 0), P(t1, o * 0.95, 1.1), P(t0, o * 0.95, 1.1)], [uz * o, 0, -ux * o]);
        sk.poly([P(t0, o * 0.95, 1.1), P(t1, o * 0.95, 1.1), P(t1, 0, 1.6), P(t0, 0, 1.6)], [uz * o, 1, -ux * o]);
        sk.set(ST.STEEL, 0x6e7476).beam(P(t0, o * 0.9, -0.9), P(t1, o * 0.9, -0.9), 0.14);
        sk.beam(P(t0, o * 0.9, -0.9), P((t0 + t1) / 2, o * 0.9, 0), 0.1);
        sk.beam(P((t0 + t1) / 2, o * 0.9, 0), P(t1, o * 0.9, -0.9), 0.1);
        sk.set(ST.SHEET, shade(paint, k % 5 === 3 ? 0.8 : 1));
      }
    }
    // The drum at its head, stone running off it.
    const e = P(1, 0, 0);
    const sk = at(e[0], e[2]);
    sk.set(ST.STEEL, 0x4a4e50).tube(P(1, -1, 0.4), P(1, 1, 0.4), 0.55, 0.55, 9, 3);
    sk.set(ST.RUBBLE, pitStone(s.seed).flat).beam(P(1, 0, 0.2), [e[0] + ux * 1.4, ground(e[0], e[2]) + 4.6, e[2] + uz * 1.4], 0.7);
  }
  for (const f of beltFeet(s, ground)) {
    const sk = at(f.x, f.z);
    const [c, w] = [Math.cos(f.rot), Math.sin(f.rot)];
    const Q = (o: number, y: number): V => [f.x + c * o, y, f.z - w * o];
    sk.set(ST.STEEL, 0x767c7e);
    for (const o of [-1, 1]) sk.beam(Q(o * 1.6, f.foot - 0.5), Q(o * 0.85, f.y - 0.9), 0.26);
    const n = Math.max(1, Math.round((f.y - f.foot) / 4));
    for (let k = 0; k < n; k++) {
      const [y0, y1] = [f.foot + ((f.y - f.foot - 1) * k) / n, f.foot + ((f.y - f.foot - 1) * (k + 1)) / n];
      const [o0, o1] = [1.6 - (0.75 * k) / n, 1.6 - (0.75 * (k + 1)) / n];
      sk.beam(Q(-o0, y0), Q(o1, y1), 0.12);
      sk.beam(Q(o0, y0), Q(-o1, y1), 0.12);
    }
  }
}

/** A sheet of water over [x0, x1] by [z0, z1] at height 0, open where quarries go below it (Stage.dryRows). */
export function waterSheet(x0: number, x1: number, z0: number, z1: number, rows: readonly [number, number, number][]): THREE.BufferGeometry {
  const pos: number[] = [];
  const quad = (a: number, b: number, c: number, d: number) => {
    if (b > a && d > c) pos.push(a, 0, c, a, 0, d, b, 0, c, b, 0, c, a, 0, d, b, 0, d);
  };
  const by = new Map<number, [number, number][]>();
  for (const [a, b, z] of rows) by.set(z, [...(by.get(z) ?? []), [a, b]]);
  let z = z0;
  for (const [at, open] of [...by].sort((a, b) => a[0] - b[0])) {
    if (at < z0 || at + CELL > z1) continue;
    quad(x0, x1, z, at);
    let x = x0;
    for (const [a, b] of open.sort((p, q) => p[0] - q[0])) {
      quad(x, a, at, at + CELL);
      x = Math.max(x, b);
    }
    quad(x, x1, at, at + CELL);
    z = at + CELL;
  }
  quad(x0, x1, z, z1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}
