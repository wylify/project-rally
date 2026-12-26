// What makes a hill city (cityHill.ts) more than its streets: the forest on the
// mountain, lookouts, footbridges, people behind the barriers, a wide tram strip
// kept clear; and before it the harbor with ships, a landmark tower at the
// water, and the far shore. `dressHill` plans it, `addHill` draws the far things.

import * as THREE from 'three';
import { SURF, surfaceAtlas } from './atlas';
import { TILE, artSheet, facadeAtlas } from './cityArt';
import type { CityPlan } from './cityBlocks';
import { FAR_SHORE, TRAM, type Hill } from './cityHill';
import { Sheet } from './cityHouses';
import { signBox } from './cityKit';
import { Places, off } from './cityShape';
import { toStreet } from './cityStreets';
import { bright } from './cityTram';
import { skylineSheet } from './highwayArt';
import { clamp, lerp, mulberry32, smoothstep, stream } from './noise';
import { glowCard, glowMesh, pool } from './onsenGlow';
import { retroMaterial } from './retro';
import type { Stage } from './stage';
import { GB } from './structures';

type V3 = [number, number, number];
const SALT = 0xc4d1;
/** Free height under a footbridge: over the highest of the driving cameras. */
export const BRIDGE_CLEAR = 7.4;

export interface Footbridge {
  /** Road sample, and its two ends on the building lines. */
  i: number;
  a: [number, number];
  b: [number, number];
  /** Top of its floor. */
  y: number;
}
export interface HillDress {
  bridges: Footbridge[];
  trees: { x: number; z: number; s: number; sp: string }[];
  people: { x: number; z: number; rot: number; seed: number }[];
}

type Road = Pick<Stage, 'xs' | 'ys' | 'zs' | 'dxs' | 'dzs' | 'hw' | 'length' | 'startIndex' | 'finishIndex' | 'checkpoints'>;

/** Plans the rest once streets and houses stand; takes away what is in its way. `front`: the building lines. */
export function dressHill(road: Road, plan: CityPlan, front: [Float32Array, Float32Array], seed: number): HillDress {
  const kit = plan.kit!;
  const hill = plan.hill!;
  const r = stream(seed, SALT);
  const line = (i: number, s: number, o = 0): [number, number] => {
    const w = (front[s < 0 ? 0 : 1][i] + o) * s;
    return [road.xs[i] - road.dzs[i] * w, road.zs[i] + road.dxs[i] * w];
  };
  const solid = new Places<number>();
  for (const p of kit.parts) if (p.kind !== 'woods') solid.add(p.yard ?? p.pts, p.y + p.h);

  // ---- the strip and its streets belong to the trams
  const T = plan.trams;
  if (T) {
    const near = (x: number, z: number, d: number) => T.paths.some((p) => p.x.some((_, k) => k % 2 === 0 && Math.abs(p.x[k] - x) < d && Math.abs(p.z[k] - z) < d));
    kit.vehicles = kit.vehicles.filter((v) => !near(v.x, v.z, v.model === 'minibus' ? 4.4 : 3.6));
    kit.small = kit.small.filter((v) => !near(v.x, v.z, 1.8));
    kit.trees = kit.trees.filter((v) => !near(v.x, v.z, 2.6));
    kit.lamps = kit.lamps.filter((v) => v.wall || !near(v.x, v.z, 2.2));
    const ways = kit.closures.map((c) => c.side === 1 && [T.a, T.b].some((m) => m > c.a - 12 && m < c.b + 12));
    kit.closures = kit.closures.filter((_, k) => !ways[k]);
    plan.barriers = plan.barriers.filter((_, k) => !ways[k]);
    const [za, zb] = hill.wish.tram;
    // (What hangs over the tracks hangs over no road.)
    for (const s of kit.signs) if (s.i > za && s.i < zb && s.over && signBox(s).every((c) => Math.hypot(c.x - road.xs[s.i], c.z - road.zs[s.i]) > road.hw[s.i] + 0.8)) s.over = false;
    kit.zebras = kit.zebras.filter((i) => i < za - 4 || i > zb + 4);
    // Trees where the strip opens out, before the tracks begin.
    for (const [a, b] of [[za + 40, T.a - 16], [T.b + 16, zb - 40]])
      for (let i = a; i < b; i += 9) {
        const w = road.hw[i] + 0.5 * (TRAM.rail + front[1][i] - road.hw[i]);
        const [x, z] = [road.xs[i] - road.dzs[i] * w, road.zs[i] + road.dxs[i] * w];
        if (front[1][i] - road.hw[i] > 7) kit.trees.push({ x, y: plan.ground(x, z), z, s: 0.85 + r() * 0.35 });
      }
  }

  // ---- footbridges from house to house
  const bridges: Footbridge[] = [];
  const high = (x: number, z: number) => Math.max(0, ...solid.at(x, z).filter((e) => off(e.p, x, z) < 0.1).map((e) => e.v));
  const gantry = (i: number) => [road.startIndex, road.finishIndex, ...road.checkpoints].some((c) => Math.abs(c - i) < 14);
  let last = -999;
  for (let i = 70; i < road.length - 60 && bridges.length < 5; i += 2) {
    const D = plan.districts[i];
    if ((D !== 'tram' && D !== 'market' && D !== 'canyon') || i - last < (D === 'tram' ? 330 : 230) || gantry(i)) continue;
    if (T?.stops.some((s) => Math.abs(s - i) < 16)) continue;
    const y = Math.max(road.ys[i], road.ys[i - 2], road.ys[i + 2]) + BRIDGE_CLEAR + 0.45;
    if (![-2, 0, 2].every((d) => [-1, 1].every((s) => high(...line(i + d, s, 0.6)) > y + 3.6))) continue;
    const [a, b] = [line(i, -1, 0.25), line(i, 1, 0.25)];
    bridges.push({ i, a, b, y });
    last = i;
    // Signs make room, and lamps and wires.
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [dx, dz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const by = (x: number, z: number) => {
      const t = clamp((x - a[0]) * dx + (z - a[1]) * dz, 0, l);
      return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
    };
    kit.signs = kit.signs.filter((s) => !signBox(s).some((c) => by(c.x, c.z) < 2.6) || s.y1 < y - 1 || s.y0 > y + 4);
    kit.lamps = kit.lamps.filter((q) => by(q.x, q.z) > 4);
  }

  // ---- more to knock over in the market
  for (let i = 60; i < road.length - 60; i += 4)
    for (const s of [-1, 1] as const) {
      const [q, k, t] = [r(), r(), r()];
      if (plan.districts[i] !== 'market' || q > 0.62 || gantry(i) || i < road.startIndex + 8) continue;
      const w = front[s < 0 ? 0 : 1][i] - 0.45;
      if (w - road.hw[i] < 0.75) continue;
      const [x, z] = [road.xs[i] - road.dzs[i] * w * s, road.zs[i] + road.dxs[i] * w * s];
      if (kit.small.some((o) => Math.hypot(o.x - x, o.z - z) < 1.7) || kit.lamps.some((o) => !o.wall && Math.hypot(o.x - x, o.z - z) < 0.9)) continue;
      kit.small.push({ kind: k < 0.4 ? 'crates' : k < 0.6 ? 'stools' : k < 0.8 ? 'bags' : 'plant', x, y: plan.ground(x, z), z, rot: Math.atan2(road.dzs[i] * s, -road.dxs[i] * s) + (t - 0.5) * 0.8 });
    }

  // ---- people behind the barriers
  const people: HillDress['people'] = [];
  for (const c of kit.closures) {
    if (c.at !== 'mouth' || c.district === 'upper') continue;
    const n = 2 + Math.floor(r() * 5);
    for (let k = 0; k < n; k++) {
      const [u, o] = [(r() - 0.5) * 2 * Math.max(0.6, c.half - 0.5), 1.5 + r() * 2.2];
      const [x, z] = [c.x + c.nx * o + c.nz * u, c.z + c.nz * o - c.nx * u];
      if (kit.vehicles.some((v) => Math.hypot(v.x - x, v.z - z) < 3) || solid.at(x, z).some((e) => off(e.p, x, z) < 0.5) || people.some((p) => Math.hypot(p.x - x, p.z - z) < 0.7)) continue;
      people.push({ x, z, rot: Math.atan2(-c.nx, -c.nz) + (r() - 0.5) * 0.7, seed: Math.floor(r() * 1e6) });
    }
  }
  // ...and along the rail of the last lookout.
  const byRoad = (x: number, z: number) => {
    for (let i = 0; i < road.length; i++) if ((road.xs[i] - x) ** 2 + (road.zs[i] - z) ** 2 < (road.hw[i] + 2.1) ** 2) return true;
    return false;
  };
  for (const s of plan.sites) {
    if (s.kind !== 'view') continue;
    const n = s.i > road.finishIndex - 160 ? 14 : 3;
    for (let k = 0; k < n; k++) {
      const [u, o] = [(r() - 0.5) * 1.8 * s.half, s.deep - 1.4 - r() * 2.4];
      if (byRoad(s.x + s.fx * o + s.fz * u, s.z + s.fz * o - s.fx * u)) continue;
      people.push({ x: s.x + s.fx * o + s.fz * u, z: s.z + s.fz * o - s.fx * u, rot: Math.atan2(s.fx, s.fz) + (r() - 0.5), seed: Math.floor(r() * 1e6) });
    }
  }

  // ---- the forest
  const trees: HillDress['trees'] = [];
  const cells = new Map<number, number[]>();
  const key = (x: number, z: number) => (Math.floor(x / 24) + 5000) * 10000 + Math.floor(z / 24) + 5000;
  for (let i = 0; i < road.length; i += 2) {
    const k = key(road.xs[i], road.zs[i]);
    cells.get(k)?.push(i) ?? cells.set(k, [i]);
  }
  const nearest = (x: number, z: number): [number, number] => {
    let [d, at] = [1e9, -1];
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++)
        for (const i of cells.get(key(x + a * 24, z + b * 24)) ?? []) {
          const q = (road.xs[i] - x) ** 2 + (road.zs[i] - z) ** 2;
          if (q < d) [d, at] = [q, i];
        }
    return [Math.sqrt(d), at];
  };
  const e = road.length - 1;
  const views = [...plan.sites.filter((v) => v.kind === 'view'), { x: road.xs[e], z: road.zs[e], y: road.ys[e], fx: -road.dxs[e], fz: -road.dzs[e], half: 26, deep: 8 }];
  /** How high what stands there may reach: up to the fence beside the road, further off under the look down. */
  const open = (x: number, z: number) => {
    let most = Infinity;
    for (const v of views) if (inView(v, x, z)) most = Math.min(most, v.y - 0.3 - 0.19 * Math.hypot(x - v.x, z - v.z));
    if (most === Infinity) return most;
    const [d, i] = nearest(x, z);
    return i < 0 ? most : road.ys[i] + 0.9 - 0.19 * Math.max(0, d - 8);
  };
  const blocks = (x: number, z: number, top: number) => top > open(x, z);
  kit.forest = kit.forest.filter((t) => !blocks(t.x, t.z, plan.ground(t.x, t.z) + t.s * 8.6));
  kit.trees = kit.trees.filter((t) => !blocks(t.x, t.z, t.y + t.s * 5.5));
  const [x0, x1, z0, z1] = plan.box;
  const has = new Places<number>(12);
  for (const t of kit.forest) has.add([{ x: t.x, z: t.z, t: 0 }], 0);
  const grow = (step: number, from: number, to: number, size: number, bushes = false) => {
    for (let gx = x0; gx < x1; gx += step)
      for (let gz = z0; gz < z1; gz += step) {
        const [q0, q1, q2, q3] = [r(), r(), r(), r()];
        const [x, z] = [gx + q0 * step, gz + q1 * step];
        if (hill.out(x, z) > -60) continue;
        const [d, i] = nearest(x, z);
        if (d < from || d >= to) continue;
        const g = plan.green(x, z);
        if (bushes ? g < 0.06 : q2 > smoothstep(0.12, 0.5, g)) continue;
        const side = i < 0 ? 1 : (x - road.xs[i]) * -road.dzs[i] + (z - road.zs[i]) * road.dxs[i] < 0 ? 0 : 1;
        if (i >= 0 && d < front[side][i] + 2.4) continue;
        const y = plan.ground(x, z);
        const s = size * (0.8 + q3 * 0.55);
        // (Lookouts look out: whatever stands before one keeps its top under the road.)
        const low = blocks(x, z, y + s * 8.6);
        if (bushes && !low) continue;
        if (solid.at(x, z).some((e) => off(e.p, x, z) < 2.4) || plan.streets.some((t) => Math.abs(t.pts[0][0] - x) + Math.abs(t.pts[0][1] - z) < 260 && toStreet(t, x, z).d < t.half + 1.6)) continue;
        if (has.at(x, z).some((e) => Math.hypot(e.p[0].x - x, e.p[0].z - z) < step * 0.5)) continue;
        has.add([{ x, z, t: 0 }], 0);
        const k = (q3 * 37) % 1;
        trees.push(low ? { x, z, s: clamp((open(x, z) - y) / 8.6, 0.15, 0.22 + q3 * 0.2), sp: 'leafy' } : { x, z, s, sp: k < 0.8 ? 'leafy' : k < 0.88 ? 'bamboo' : k < 0.94 ? 'palm' : 'cypress' });
      }
  };
  grow(6.2, 0, 48, 0.95);
  grow(2.9, 0, 30, 1, true);
  grow(10, 48, 120, 1.15);
  grow(17, 120, 1e9, 1.6);
  return { bridges, trees, people };
}

/** Does a lookout look out over (x, z)? */
export function inView(v: { x: number; z: number; fx: number; fz: number; half: number; deep: number }, x: number, z: number): boolean {
  const [dx, dz] = [x - v.x, z - v.z];
  const o = -(dx * v.fx + dz * v.fz);
  const u = Math.abs(dx * v.fz - dz * v.fx);
  return o > -v.deep && o < 420 && u < v.half + Math.max(0, o) * 0.55;
}

// ------------------------------------------------------------------ drawn

/** Footbridge, harbor, ships, landmark, far shore. `lit`: 0 by day .. 1 at night. */
export function addHill(root: THREE.Object3D, stage: Stage, lit: number): void {
  const plan = stage.city;
  const hill = plan?.hill;
  if (!plan || !hill) return;
  const night = lit > 0.3;
  const gb = new GB();
  const win = new GB();
  const put = (g: THREE.BufferGeometry | null, m: THREE.Material) => {
    if (g) root.add(new THREE.Mesh(g, m));
  };
  const solidMat = retroMaterial({ atlas: surfaceAtlas(), street: true });
  const shineMat = retroMaterial({ map: artSheet('hongkong'), texGain: 1, self: { value: night ? 0.9 : 0.1 } });
  const flush = () => {
    put(gb.geometry(), solidMat);
    const art = new Sheet();
    bright(art, win);
    put(art.geometry(false), shineMat);
    for (const l of [gb, win]) l.pos.length = l.col.length = l.uv.length = l.cell.length = 0;
  };
  for (const b of plan.dress?.bridges ?? []) {
    footbridge(gb, win, b, stage, night);
    flush();
    const cards = glowMesh(stage.biome);
    if (cards) root.add(cards);
  }

  const facade = new Sheet();
  quay(gb, stage, hill);
  tower(gb, win, facade, hill, night);
  flush();
  ships(gb, win, hill, stage, night);
  flush();
  const { map, glow } = facadeAtlas();
  put(facade.geometry(true), retroMaterial({ atlas: map, city: glow, texGain: 1.6 }));

  // The light of the city in the haze over the water, behind its towers seen from the peak.
  if (night) {
    const [, , a, b] = plan.box;
    for (let z = a; z < b; z += 260)
      for (const [s, h, hex, k] of [[60, 210, 0xff9a62, 0.5], [FAR_SHORE + 30, 170, 0xb478ff, 0.6]] as const) {
        const x = hill.shoreX(z) + s;
        pool([[x, hill.sea - h * 0.75, z - 300], [x, hill.sea - h * 0.75, z + 300], [x, hill.sea + h, z + 300], [x, hill.sea + h, z - 300]], hex, k * lit);
      }
    const haze = glowMesh(stage.biome);
    if (haze) root.add(haze);
  }

  // The far shore: two rows of city before its hills, and more of this one up and down the coast.
  const far = new Sheet();
  const r = mulberry32(stage.spec.seed ^ 0x5a11);
  const [, , z0, z1] = plan.box;
  const card = (x: number, y: number, z: number, w: number, h: number, k: number, shade: number, nx: number) => {
    const v = 1 - (k + 1) / 4;
    far.quad([[x, y, z - (w / 2) * nx], [x, y, z + (w / 2) * nx], [x, y + h, z + (w / 2) * nx], [x, y + h, z - (w / 2) * nx]], [nx, 0, 0], [0.004, v + 0.004, 0.996, v + 0.246], 0xffffff, shade);
  };
  for (const [row, s] of [[0, FAR_SHORE + 40], [1, FAR_SHORE + 170]] as const)
    for (let z = z0 - 700; z < z1 + 700; z += 250) card(hill.shoreX(z) + s, hill.sea - 1, z + row * 110, 262, 84 + r() * 50 + row * 40, Math.floor(r() * 4), row ? 0.82 : 1, -1);
  for (const m of [-1, 1])
    for (let k = 0; k < 4; k++) {
      const z = m < 0 ? z0 - 120 - k * 190 : z1 + 120 + k * 190;
      const x = hill.shoreX(z) - 90 - r() * 60;
      const [w, h, v] = [230, 90 + r() * 60, 1 - (Math.floor(r() * 4) + 1) / 4];
      far.quad([[x - (w / 2) * m, hill.y - 2, z], [x + (w / 2) * m, hill.y - 2, z], [x + (w / 2) * m, hill.y + h, z], [x - (w / 2) * m, hill.y + h, z]], [0, 0, -m], [0.004, v + 0.004, 0.996, v + 0.246], 0xffffff);
    }
  put(far.geometry(false), retroMaterial({ map: skylineSheet(night), texGain: 1, alphaTest: true, self: { value: night ? 1.3 : 0.15 }, side: THREE.DoubleSide }));
}

/** A covered bridge between two houses: floor, glass sides, a flat roof, light under it. */
function footbridge(gb: GB, win: GB, b: Footbridge, stage: Stage, night: boolean): void {
  const [ax, az] = b.a;
  const [bx, bz] = b.b;
  const l = Math.hypot(bx - ax, bz - az) + 1.2;
  const rot = Math.atan2(bx - ax, bz - az);
  const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
  gb.at(x, b.y, z, rot);
  win.at(x, b.y, z, rot);
  gb.surf = SURF.CONCRETE;
  gb.box(0, -0.22, 0, 3.4, 0.44, l, 0xb4aea2);
  gb.surf = SURF.METAL;
  gb.box(0, 2.72, 0, 3.8, 0.16, l, 0x4a7a72);
  gb.surf = SURF.STEEL;
  const n = Math.max(2, Math.round(l / 3.2));
  for (const s of [-1, 1]) {
    gb.box(s * 1.62, 0.5, 0, 0.08, 1, l, 0xe0dccf);
    gb.box(s * 1.62, 1.12, 0, 0.1, 0.08, l, 0x4a7a72);
    for (let k = 0; k <= n; k++) gb.box(s * 1.62, 1.35, -l / 2 + (l * k) / n, 0.12, 2.7, 0.12, 0x4a7a72);
  }
  win.surf = SURF.GLASS;
  win.box(0, 2.6, 0, 0.3, 0.06, l * 0.94, night ? 0xfff0d0 : 0xd8d8d0);
  if (!night) return;
  // Its light on the road below.
  const R = 6;
  const [rx, rz] = [stage.xs[b.i], stage.zs[b.i]];
  const c = (u: number, v: number): V3 => [rx + u * R, stage.city!.ground(rx + u * R, rz + v * R) + 0.06, rz + v * R];
  glowCard([c(-1, 1), c(1, 1), c(1, -1), c(-1, -1)], 0xfff0d0, 0.3);
}

/** The quay wall, a rail along it. */
function quay(gb: GB, stage: Stage, hill: Hill): void {
  const [, , z0, z1] = stage.city!.box;
  for (let z = z0 - 260; z < z1 + 260; z += 20) {
    const [a, b] = [hill.shoreX(z), hill.shoreX(z + 20)];
    const y = hill.y + 0.25;
    gb.surf = SURF.CONCRETE;
    gb.quadW([b + 0.4, hill.sea - 1, z + 20], [a + 0.4, hill.sea - 1, z], [a + 0.4, y, z], [b + 0.4, y, z + 20], 0x8a867c);
    gb.quadW([a - 0.4, y - 1.6, z], [b - 0.4, y - 1.6, z + 20], [b - 0.4, y, z + 20], [a - 0.4, y, z], 0x9a968c);
    gb.paveW([a - 0.4, y, z], [b - 0.4, y, z + 20], [b + 0.4, y, z + 20], [a + 0.4, y, z], 0xb0aca0);
  }
}

/** The Beacon, our own: nine eight-sided drums of glass, each turned a little on the one below and narrower, a ring of
 *  light between any two, a mast; at its foot a ferry hall under three sail roofs out over the water. */
function tower(gb: GB, win: GB, f: Sheet, hill: Hill, night: boolean): void {
  const [x, z] = hill.mark;
  const y = hill.y;
  const ring = (R: number, turn: number, h: number): V3[] => Array.from({ length: 8 }, (_, k): V3 => [x + Math.cos((k / 8) * Math.PI * 2 + turn) * R, h, z + Math.sin((k / 8) * Math.PI * 2 + turn) * R]);
  let h = y + 9;
  gb.at(x, y, z, 0);
  gb.surf = SURF.CONCRETE;
  gb.box(0, 4.5, 0, 34, 9, 34, 0xc0b8a8);
  for (let d = 0; d < 9; d++) {
    const R = 15.5 - d * 1.15;
    const tall = 20 - d * 0.5;
    const [a, b] = [ring(R, d * 0.2, h), ring(R * 0.95, d * 0.2 + 0.1, h + tall)];
    for (let k = 0; k < 8; k++) {
      const q = (k + 1) % 8;
      const n: V3 = [Math.cos(((k + 0.5) / 8) * Math.PI * 2 + d * 0.2), 0, Math.sin(((k + 0.5) / 8) * Math.PI * 2 + d * 0.2)];
      f.quad([a[q], a[k], b[k], b[q]], n, [0, 0, 3, Math.round(tall / 3.8)], 0x9ad0c8, 0.95, 1.05, TILE.GLASS2);
      // The ring of light, a little wider.
      const [c, e] = [ring(R * 1.03, d * 0.2 + 0.1, h + tall), ring(R * 1.03, d * 0.2 + 0.1, h + tall + 1.5)];
      win.quadW(c[q], c[k], e[k], e[q], night ? (d % 3 === 1 ? 0xff9a60 : 0xffd890) : 0xe8e4d8);
      gb.surf = SURF.METAL;
      gb.paveW([x, h + tall + 1.5, z], e[q], e[k], [x, h + tall + 1.5, z], 0x8a9a98);
    }
    h += tall + 1.5;
  }
  gb.surf = SURF.STEEL;
  gb.box(0, h - y + 14, 0, 0.9, 28, 0.9, 0xd8dcd8);
  win.at(x, h, z, 0);
  win.box(0, 28.6, 0, 1.6, 1.6, 1.6, night ? 0xff5040 : 0xc04030);
  // The ferry hall.
  for (let k = 0; k < 3; k++) {
    const [cx, cz] = [x + 30, z + (k - 1) * 24];
    const N = 6;
    for (let j = 0; j < N; j++) {
      const arc = (t: number): [number, number] => [Math.cos(Math.PI * t) * 11.5, Math.sin(Math.PI * t) * (13 + (k === 1 ? 4 : 0))];
      const [p, q] = [arc(j / N), arc((j + 1) / N)];
      // (Each shell leans out over the water: its open end is higher.)
      const at = (c: [number, number], u: number): V3 => [cx + u * 17, y + 2 + c[1] * (0.62 + 0.38 * (u + 1) / 2), cz + c[0]];
      gb.surf = SURF.PLASTER;
      for (const w of [0, 1]) {
        const s: [V3, V3, V3, V3] = [at(p, -1), at(p, 1), at(q, 1), at(q, -1)];
        if (w) s.reverse();
        gb.quadW(...s, 0xe8e4da, w ? 0.8 : 1);
      }
      if (j > 0 && j < N - 1) {
        const [b0, b1] = [at(p, 0.7), at(q, 0.7)];
        win.quadW([b1[0], y + 1, b1[2]], [b0[0], y + 1, b0[2]], b0, b1, night ? 0xffe0a8 : 0x9ab0b8);
      }
    }
  }
  gb.at(x + 30, y, z, 0);
  gb.surf = SURF.CONCRETE;
  gb.box(0, -1.2, 0, 36, 3.2, 76, 0xa8a498);
}

/** Ferries of our own under way, a lighter, a junk with ribbed sails, a freighter at anchor. */
function ships(gb: GB, win: GB, hill: Hill, stage: Stage, night: boolean): void {
  const r = mulberry32(stage.spec.seed ^ 0x77e1);
  const [, , z0, z1] = stage.city!.box;
  const lamp = night ? 0xffe0a0 : 0xc8d0d0;
  for (let k = 0; k < 9; k++) {
    const z = lerp(z0 + 100, z1 - 100, (k + 0.2 + r() * 0.6) / 9);
    const x = hill.shoreX(z) + 90 + r() * 290;
    const rot = r() * Math.PI * 2;
    const y = hill.sea;
    gb.at(x, y, z, rot);
    win.at(x, y, z, rot);
    const kind = k % 4;
    gb.surf = SURF.METAL;
    win.surf = SURF.GLASS;
    const hull = (w: number, l: number, h: number, hex: number) => {
      gb.box(0, h / 2 - 0.4, 0, w, h, l * 0.8, hex);
      for (const s of [-1, 1]) {
        const [a, b]: V3[] = [[-w / 2, 0, s * l * 0.4], [w / 2, 0, s * l * 0.4]];
        const t: V3 = [0, 0, s * l * 0.52];
        const up = (v: V3): V3 => [v[0], h - 0.4, v[2]];
        for (const [p, q] of s > 0 ? [[b, t], [t, a]] : [[t, b], [a, t]]) gb.quad(p, q, up(q), up(p), hex);
        gb.tri(up(s > 0 ? a : b), up(t), up(s > 0 ? b : a), hex, 0.9);
      }
    };
    if (kind < 2) {
      // Double-ended, two decks, green below and cream above.
      hull(8, 36, 2.6, 0x2f6a56);
      gb.box(0, 3.7, 0, 7.4, 3, 27, 0xece6d2);
      gb.box(0, 6.6, 0, 6.6, 2.6, 21, 0xece6d2);
      gb.box(0, 8.1, 0, 7.4, 0.3, 24, 0x2f6a56);
      gb.box(0, 10, 0, 2, 3.6, 2.6, 0x2a2c30);
      for (const s of [-1, 1]) {
        win.box(s * 3.72, 3.9, 0, 0.05, 1.1, 24, lamp);
        win.box(s * 3.32, 6.8, 0, 0.05, 1, 18, lamp);
      }
    } else if (kind === 2) {
      hull(13, 92, 6, 0x7a3a32);
      gb.box(0, 10.5, -32, 11, 10, 12, 0xe8e4da);
      gb.box(0, 17, -34, 3, 4, 4, 0x3a5a7a);
      for (let c = 0; c < 6; c++) gb.box(0, 7.6, -18 + c * 10, 11.4, 4.6 + (c % 2) * 2.4, 9.4, [0xa04a34, 0x3a6a8a, 0xb08a3a][c % 3]);
      win.box(0, 13.6, -25.9, 9, 1, 0.05, lamp);
      for (const s of [-1, 1]) win.box(s * 5.55, 9.5, -32, 0.05, 0.8, 9, lamp);
    } else {
      hull(6, 24, 2.8, 0x6a4630);
      gb.box(0, 3.6, -7, 4.6, 2.4, 6, 0x7a5236);
      gb.surf = SURF.TIMBER;
      for (const [u, h] of [[-3, 15], [5, 12]]) {
        gb.box(0, h / 2, u, 0.3, h, 0.3, 0x4a3424);
        for (let c = 0; c < 5; c++) {
          const [y0, y1] = [3.5 + (c * (h - 4)) / 5, 3.5 + ((c + 0.94) * (h - 4)) / 5];
          const w = 4.4 - Math.abs(c - 1.5) * 0.5;
          gb.quad([0.2, y0, u - w * 0.4], [0.2, y0, u + w], [0.2, y1, u + w * 0.95], [0.2, y1, u - w * 0.38], 0xa84a30);
          gb.quad([0.1, y0, u + w], [0.1, y0, u - w * 0.4], [0.1, y1, u - w * 0.38], [0.1, y1, u + w * 0.95], 0xa84a30);
        }
      }
      win.box(0, 4.2, -3.9, 1.6, 0.8, 0.06, lamp);
    }
  }
}
