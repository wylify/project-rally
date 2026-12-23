// A stand-in look for what a generated works is made of besides its buildings:
// floors, spirals, steps between terraces, markers, loose things, machines.
// One call, `drawWorks`; the factory kit replaces it (docs/industry-handover/g1.md).
//
// What stands still goes into the patches of siteScene.ts. What a car knocks
// over (cones, tape, boards, barrels...) is handed to knock.ts. Machines move
// in `update`.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROAD_LIFT } from './ground';
import { knock, registerKnockKind } from './knock';
import type { KindSpec, Part } from './knock';
import { clamp, stream, valueNoise } from './noise';
import { retroMaterial } from './retro';
import type { SmokeSource } from './industryParts';
import { DECK_THICK } from './sites';
import type { SitePlan } from './sites';
import type { SiteEnv } from './siteKit';
import { ST } from './siteTiles';
import { shade } from './siteSkin';
import type { Skin, V } from './siteSkin';
import type { FloorKind, SiteLoose, SiteMarker } from './siteTypes';
import { instanced } from './stageMesh';
import type { Inst } from './stageMesh';

/** Where to draw at (x, z): what always shows, and what only shows near by. */
export interface Ground {
  sk: Skin;
  fine: Skin;
}

/** Tile and colour of each floor. */
const LOOK: Record<FloorKind, [number, number]> = {
  slab: [ST.CONC, 0x9a968c],
  polished: [ST.CONC, 0xb4b6b2],
  broken: [ST.CONC, 0x858074],
  gravel: [ST.RUBBLE, 0x9a8c74],
  cinder: [ST.RUBBLE, 0x5e5654],
  dirt: [ST.RUBBLE, 0x86694a],
  sand: [ST.RUBBLE, 0xcdb27e],
  coal: [ST.RUBBLE, 0x3a3838],
  plate: [ST.STEEL, 0x7c8488],
  grating: [ST.STEEL, 0x5c6266],
  cobbles: [ST.BRICK, 0x7c7068],
  tarmac: [ST.CONC, 0x5c5c5e],
};
/** Floors are laid in cells of this size, so that wear and light can change across them (m). */
const CELL = 4;
/** The kit's own floor lies at 0.03 in its halls: these just over it. */
const OVER = 0.014;

const LIGHT: Record<string, KindSpec> = {
  cone: { r: 0.18, h: 0.75, mass: 2, fling: 1.1, floors: true, boom: 0.4 },
  plastic: { r: 0.55, h: 0.85, mass: 14, fling: 0.9, floors: true, boom: 0.8 },
  worksBoard: { r: 0.8, h: 1.6, mass: 14, fling: 0.85, floors: true },
  worksPost: { r: 0.06, h: 1, mass: 1, fling: 1.1, floors: true },
  barrel: { r: 0.3, h: 0.9, mass: 14, fling: 0.95, floors: true, boom: 1 },
  pallets: { r: 0.55, h: 0.9, mass: 22, fling: 0.8, floors: true },
  boxes: { r: 0.4, h: 0.8, mass: 6, fling: 1.05, floors: true },
  crates: { r: 0.5, h: 1, mass: 20, fling: 0.85, floors: true },
  sacks: { r: 0.45, h: 0.5, mass: 24, fling: 0.6, floors: true },
  partition: { r: 1.1, h: 2.4, mass: 18, fling: 0.7, floors: true },
};
for (const [k, v] of Object.entries(LIGHT)) registerKnockKind(k, v);

/** The machines of one works, moving. */
export class WorksMotion {
  constructor(private readonly parts: { m: THREE.Object3D; a: THREE.Vector3; b: THREE.Vector3; pace: number; phase: number }[]) {}

  update(t: number): void {
    for (const p of this.parts) {
      // There, a rest, and back.
      const q = (t * p.pace + p.phase) % 2;
      const k = clamp((q < 1 ? q : 2 - q) * 1.3 - 0.15, 0, 1);
      p.m.position.lerpVectors(p.a, p.b, k * k * (3 - 2 * k));
    }
  }
}

export function drawWorks(root: THREE.Object3D, s: SitePlan, env: SiteEnv, at: (x: number, z: number) => Ground, lit: (x: number, z: number, ...sk: Skin[]) => boolean, smoke: SmokeSource[]): WorksMotion {
  floors(s, env, at, lit);
  steps(s, env, at);
  solids(s, env, at, lit);
  breakables(root, s);
  return machines(root, s, smoke);
}

// ---------------------------------------------------------------- floors
type P2 = [number, number];

/** A convex outline cut to x (or z) between two values. */
function band(p: P2[], k: 0 | 1, lo: number, hi: number): P2[] {
  for (const [v, sg] of [[lo, 1], [hi, -1]] as const) {
    const out: P2[] = [];
    for (let i = 0; i < p.length; i++) {
      const [a, b] = [p[i], p[(i + 1) % p.length]];
      const [da, db] = [(a[k] - v) * sg, (b[k] - v) * sg];
      if (da >= 0) out.push(a);
      if (da * db < 0) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    p = out;
  }
  return p;
}

/** Without corners that are none, starting at its sharpest; null if nothing is left. */
function clean(p: P2[]): P2[] | null {
  const q = p.filter((a, i) => Math.hypot(a[0] - p[(i + 1) % p.length][0], a[1] - p[(i + 1) % p.length][1]) > 0.015);
  if (q.length < 3) return null;
  let best = 0;
  let at = 0;
  q.forEach((a, i) => {
    const [b, c] = [q[(i + 1) % q.length], q[(i + q.length - 1) % q.length]];
    const x = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    if (x > best) [best, at] = [x, i];
  });
  return best < 0.004 ? null : [...q.slice(at), ...q.slice(0, at)];
}

const holds = (p: P2[], x: number, z: number): boolean => {
  let sign = 0;
  for (let i = 0; i < p.length; i++) {
    const [a, c] = [p[i], p[(i + 1) % p.length]];
    const k = (c[0] - a[0]) * (z - a[1]) - (c[1] - a[1]) * (x - a[0]);
    if (Math.abs(k) < 1e-6) continue;
    if (sign && Math.sign(k) !== sign) return false;
    sign = Math.sign(k);
  }
  return true;
};

/** Across the way (m from its middle) and how dark the tires have made the floor there. */
const RUTS: [number, number][] = [[-2.5, 0], [-1.45, 0.12], [-1.05, 0.38], [-0.6, 0.38], [-0.25, 0.12], [0.25, 0.12], [0.6, 0.38], [1.05, 0.38], [1.45, 0.12], [2.5, 0]];

/** Two tracks worn into the floors where everyone drives: they show the way over open ground. */
function tracks(s: SitePlan, env: SiteEnv, at: (x: number, z: number) => Ground, tone: (x: number, y: number, z: number) => number, lit: (x: number, z: number, ...sk: Skin[]) => boolean): void {
  const way = s.works.wear;
  const under = (w: (typeof way)[number]) => s.works.areas.find((f) => Math.abs(f.y + f.gx * (w[0] - f.poly[0][0]) + f.gz * (w[2] - f.poly[0][1]) - w[1]) < 0.6 && holds(f.poly, w[0], w[2]));
  const on = way.map(under);
  const row = (i: number) => {
    const [a, b] = [way[Math.max(0, i - 1)], way[Math.min(way.length - 1, i + 1)]];
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const [cx, cz] = [(b[2] - a[2]) / l, -(b[0] - a[0]) / l];
    return RUTS.map(([u]) => [way[i][0] + cx * u, way[i][2] + cz * u]);
  };
  for (let i = 0; i + 1 < way.length; i++) {
    const f = on[i];
    if (!f || on[i + 1] !== f || Math.hypot(way[i + 1][0] - way[i][0], way[i + 1][2] - way[i][2]) > 9) continue;
    const [p, q] = [row(i), row(i + 1)];
    const { sk } = at(way[i][0], way[i][2]);
    const [tile, hex] = LOOK[f.kind];
    const old = sk.cut;
    sk.cut = 99;
    sk.at();
    if (f.inside >= 0) lit((way[i][0] + way[i + 1][0]) / 2, (way[i][2] + way[i + 1][2]) / 2, sk);
    sk.set(tile, env.snow && f.inside < 0 ? 0xc9d0d8 : hex);
    for (let k = 0; k + 1 < RUTS.length; k++) {
      const four: [P2, number][] = [[p[k] as P2, RUTS[k][1]], [p[k + 1] as P2, RUTS[k + 1][1]], [q[k + 1] as P2, RUTS[k + 1][1]], [q[k] as P2, RUTS[k][1]]];
      if (four.some(([[x, z]]) => !holds(f.poly, x, z))) continue;
      const pts = four.map(([[x, z]]): V => [x, f.y + f.gx * (x - f.poly[0][0]) + f.gz * (z - f.poly[0][1]) + ROAD_LIFT + 0.01 + (f.inside >= 0 ? OVER : 0), z]);
      sk.poly(pts, [0, 1, 0], undefined, pts.map((v, j) => tone(v[0], v[1], v[2]) * (1 - four[j][1])));
    }
    sk.cut = old;
    sk.light = null;
  }
}

function floors(s: SitePlan, env: SiteEnv, at: (x: number, z: number) => Ground, lit: (x: number, z: number, ...sk: Skin[]) => boolean): void {
  const wear = new Map<number, number[]>();
  const key = (x: number, z: number) => Math.floor(x / 6) * 65536 + Math.floor(z / 6);
  s.works.wear.forEach((w, i) => {
    const k = key(w[0], w[2]);
    const l = wear.get(k);
    if (l) l.push(i);
    else wear.set(k, [i]);
  });
  /** How much lighter or darker the floor is there: trodden, driven, stained. */
  const tone = (x: number, y: number, z: number): number => {
    let k = 0.88 + valueNoise(x * 0.11, z * 0.11, s.seed & 1023) * 0.2 + valueNoise(x * 0.6, z * 0.6, 5) * 0.1;
    let on = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++)
      for (const i of wear.get(key(x + a * 6, z + b * 6)) ?? []) {
        const w = s.works.wear[i];
        if (Math.abs(w[1] - y) > 1.5) continue;
        on = Math.max(on, clamp(1.3 - Math.hypot(w[0] - x, w[2] - z) / 3.4, 0, 1) * w[3]);
      }
    return k * (1 - 0.3 * on);
  };
  for (const f of s.works.areas) {
    const [tile, hex] = LOOK[f.kind];
    const high = (f.level ?? 0) > 0;
    const y = (x: number, z: number) => f.y + f.gx * (x - f.poly[0][0]) + f.gz * (z - f.poly[0][1]) + ROAD_LIFT + (f.inside >= 0 ? OVER : 0);
    const white = env.snow && f.inside < 0;
    const color = white ? shade(0xe6ecf2, tile === ST.RUBBLE ? 0.94 : 1) : hex;
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of f.poly) [x0, x1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(z0, z), Math.max(z1, z)];
    for (let i = Math.floor(x0 / CELL); i * CELL < x1; i++) {
      const col = band(f.poly, 0, i * CELL, (i + 1) * CELL);
      if (col.length < 3) continue;
      for (let j = Math.floor(z0 / CELL); j * CELL < z1; j++) {
        const q = clean(band(col, 1, j * CELL, (j + 1) * CELL));
        if (!q) continue;
        const { sk } = at((i + 0.5) * CELL, (j + 0.5) * CELL);
        if (f.inside >= 0) lit(q.reduce((a, p) => a + p[0], 0) / q.length, q.reduce((a, p) => a + p[1], 0) / q.length, sk);
        const old = sk.cut;
        sk.cut = 99;
        sk.at();
        const pts = q.map(([x, z]): V => [x, y(x, z), z]);
        sk.set(tile, color).poly(pts, [0, 1, 0], undefined, pts.map((p) => tone(p[0], p[1], p[2])));
        if (high) sk.set(ST.STEEL, 0x5a5e60).poly(pts.map((p): V => [p[0], p[1] - DECK_THICK, p[2]]), [0, -1, 0]);
        sk.cut = old;
        sk.light = null;
      }
    }
    if (high)
      f.poly.forEach((a, i) => {
        const b = f.poly[(i + 1) % f.poly.length];
        const [ya, yb] = [y(a[0], a[1]), y(b[0], b[1])];
        const { sk } = at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        if (f.inside >= 0) lit((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, sk);
        const mid = f.poly.reduce((m, p) => [m[0] + p[0] / f.poly.length, m[1] + p[1] / f.poly.length], [0, 0]);
        let n: V = [b[1] - a[1], 0, a[0] - b[0]];
        if (n[0] * (a[0] - mid[0]) + n[2] * (a[1] - mid[1]) < 0) n = [-n[0], 0, -n[2]];
        sk.at();
        sk.set(ST.STEEL, s.style!.steel).poly([[a[0], ya, a[1]], [b[0], yb, b[1]], [b[0], yb - DECK_THICK, b[1]], [a[0], ya - DECK_THICK, a[1]]], n);
        sk.light = null;
      });
    // Oil, water and dust: spots just over it.
    for (const q of f.films) {
      const { sk } = at(q.x, q.z);
      if (f.inside >= 0) lit(q.x, q.z, sk);
      const c = q.kind === 'oil' ? 0x4a4540 : q.kind === 'water' ? 0x3c4852 : 0x8e8168;
      const r = stream(Math.round(q.x * 31 + q.z * 17), 3);
      sk.at();
      sk.set(q.kind === 'dust' ? ST.RUBBLE : ST.STEEL, c).poly(Array.from({ length: 11 }, (_, i): V => {
        const a = (i / 11) * 6.2832;
        const R = q.r * (0.78 + r() * 0.24);
        const [x, z] = [q.x + Math.sin(a) * R, q.z + Math.cos(a) * R];
        return [x, y(x, z) + 0.012, z];
      }), [0, 1, 0]);
      sk.light = null;
    }
  }
  tracks(s, env, at, tone, lit);
  for (const w of s.works.spirals ?? []) {
    const [tile, hex] = LOOK[w.kind];
    const n = Math.ceil(Math.abs(w.turn) / 0.17);
    const p = (i: number, r: number, dy = 0): V => {
      const a = w.from + (w.turn * i) / n;
      return [w.x + Math.sin(a) * r, w.y0 + ((w.y1 - w.y0) * i) / n + ROAD_LIFT + OVER + dy, w.z + Math.cos(a) * r];
    };
    const [a, b] = [w.r - w.half, w.r + w.half];
    for (let i = 0; i < n; i++) {
      const { sk } = at(w.x, w.z);
      if (w.inside >= 0) lit(p(i, w.r)[0], p(i, w.r)[2], sk);
      sk.at();
      sk.set(tile, hex).poly([p(i, a), p(i, b), p(i + 1, b), p(i + 1, a)], [0, 1, 0], undefined, i % 2 ? [0.95, 0.95, 0.95, 0.95] : [1, 1, 1, 1]);
      sk.set(ST.STEEL, 0x5a5e60).poly([p(i, a, -DECK_THICK), p(i, b, -DECK_THICK), p(i + 1, b, -DECK_THICK), p(i + 1, a, -DECK_THICK)], [0, -1, 0]);
      for (const [r, sg] of [[a, -1], [b, 1]] as const) {
        const q = p(i, r);
        sk.set(ST.STEEL, s.style!.steel).poly([q, p(i + 1, r), p(i + 1, r, -DECK_THICK), p(i, r, -DECK_THICK)], [(q[0] - w.x) * sg, 0, (q[2] - w.z) * sg]);
      }
      sk.light = null;
    }
    // (What carries it.)
    const { sk } = at(w.x, w.z);
    sk.at();
    sk.set(ST.CONC, 0x8c887e).tube([w.x, w.y0 - 0.3, w.z], [w.x, w.y1 + 1, w.z], Math.max(0.5, (w.r - w.half) * 0.45), undefined, 12);
  }
}

// ---------------------------------------------------------------- edges of terraces
function steps(s: SitePlan, env: SiteEnv, at: (x: number, z: number) => Ground): void {
  for (const t of s.works.steps) {
    const [a, b] = [t.pts[0], t.pts[t.pts.length - 1]];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(L / 4));
    const [nx, nz] = [(b[1] - a[1]) / (L || 1), (a[0] - b[0]) / (L || 1)];
    const rock = t.kind === 'rock';
    const r = stream(s.seed, Math.round(a[0] * 13 + a[1] * 7));
    const jag = Array.from({ length: n + 1 }, () => (rock ? r() * 0.5 : 0));
    for (let i = 0; i < n; i++) {
      const p = (k: number, f: number, o = 0): V => {
        const q = k / n;
        return [a[0] + (b[0] - a[0]) * q + nx * o, (f ? t.top : t.foot)[0] + ((f ? t.top : t.foot)[1] - (f ? t.top : t.foot)[0]) * q, a[1] + (b[1] - a[1]) * q + nz * o];
      };
      const { sk } = at((p(i, 0)[0] + p(i + 1, 0)[0]) / 2, (p(i, 0)[2] + p(i + 1, 0)[2]) / 2);
      sk.at();
      const hex = rock ? shade(0x8a7a66, 0.85 + r() * 0.25) : shade(0x9a968a, 0.88 + (i % 3) * 0.06);
      const low = (v: V): V => [v[0], v[1] - 0.6, v[2]];
      // (Seen from either side: the lower ground may lie on the one or the other.)
      for (const sd of [-1, 1]) {
        const [q0, q1, q2, q3] = [low(p(i, 0, sd * (0.14 + jag[i]))), low(p(i + 1, 0, sd * (0.14 + jag[i + 1]))), p(i + 1, 1, sd * 0.14), p(i, 1, sd * 0.14)];
        sk.set(rock ? ST.RUBBLE : ST.CONC, hex).poly([q0, q1, q2, q3], [nx * sd, 0, nz * sd]);
      }
      const e = (k: number, o: number): V => {
        const v = p(k, 1, o);
        return [v[0], v[1] + 0.05, v[2]];
      };
      sk.set(rock ? ST.RUBBLE : ST.CONC, env.snow ? 0xf0f4f8 : shade(hex, 1.12)).poly([e(i, -0.2), e(i + 1, -0.2), e(i + 1, 0.2), e(i, 0.2)], [0, 1, 0]);
    }
  }
}

// ---------------------------------------------------------------- what stops a car
function solids(s: SitePlan, env: SiteEnv, at: (x: number, z: number) => Ground, lit: (x: number, z: number, ...sk: Skin[]) => boolean): void {
  let run = 0;
  for (const m of s.works.markers) {
    if (!m.solid) continue;
    for (let i = 0; i + 1 < m.pts.length; i++) {
      const [a, b] = [m.pts[i], m.pts[i + 1]];
      const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (L < 0.1) continue;
      const step = m.kind === 'concrete' ? 3 : m.kind === 'tires' ? 0.72 : 2;
      const n = Math.max(1, Math.round(L / step));
      const p = (k: number, y = 0): V => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n + y, a[2] + ((b[2] - a[2]) * k) / n];
      for (let k = 0; k < n; k++) {
        run++;
        const [q, e] = [p(k), p(k + 1)];
        const { sk } = at(q[0], q[2]);
        lit((q[0] + e[0]) / 2, (q[2] + e[2]) / 2, sk);
        sk.at();
        if (m.kind === 'concrete') {
          const hex = run % 2 ? 0xd8d2c4 : 0xc8503c;
          sk.set(ST.CONC, hex).beam(p(k + 0.01, 0.2), p(k + 0.99, 0.2), 0.52, 0.42);
          sk.beam(p(k + 0.01, 0.62), p(k + 0.99, 0.62), 0.22, 0.46);
          if (env.snow) sk.set(ST.CONC, 0xf4f8fa).beam(p(k, 0.88), p(k + 1, 0.88), 0.24, 0.06);
        } else if (m.kind === 'tires') {
          for (const y of [0, 0.3, 0.6]) sk.set(ST.STEEL, (run + Math.round(y * 10)) % 7 === 0 ? 0xd8d4cc : 0x26262a).tube(p(k + 0.5, y), p(k + 0.5, y + 0.28), 0.36, 0.36, 8, 1);
        } else {
          sk.set(ST.STEEL, s.style!.paint);
          sk.beam(p(k, 1.0), p(k + 1, 1.0), 0.09);
          sk.beam(p(k, 0.55), p(k + 1, 0.55), 0.05, 0.3);
          sk.set(ST.STEEL, shade(s.style!.paint, 0.8)).beam(p(k, -0.1), p(k, 1.02), 0.1);
          if (k === n - 1) sk.beam(p(n, -0.1), p(n, 1.02), 0.1);
        }
        sk.light = null;
      }
    }
  }
}

// ---------------------------------------------------------------- what gives way
const paint = (g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry => {
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return g;
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
const drum = (r0: number, r1: number, h: number, y: number, hex: number, seg = 10) => paint(new THREE.CylinderGeometry(r1, r0, h, seg).translate(0, y, 0), hex);

/** One of each thing, standing at its foot. */
const SHAPES: Record<string, () => THREE.BufferGeometry[]> = {
  cone: () => [box(0.42, 0.05, 0.42, 0, 0.025, 0, 0x202022), drum(0.17, 0.1, 0.32, 0.2, 0xf0601c, 9), drum(0.1, 0.075, 0.14, 0.43, 0xf4f0e8, 9), drum(0.075, 0.03, 0.25, 0.62, 0xf0601c, 9)],
  plastic: () => [box(1.2, 0.5, 0.42, 0, 0.25, 0, 0xe4482c), box(1.2, 0.36, 0.24, 0, 0.66, 0, 0xe4482c), box(0.5, 0.2, 0.26, 0, 0.66, 0, 0xf4f0e8)],
  worksBoard: () => [0.36, 0.86, 1.36].flatMap((y, i) => [0, 1, 2, 3].map((k) => box(0.5, 0.3, 0.05, -0.75 + k * 0.5, y, 0, (k + i) % 2 ? 0xf4f0e8 : 0xd42c24))).concat([box(0.08, 1.55, 0.08, -0.8, 0.77, -0.07, 0x4a4e50), box(0.08, 1.55, 0.08, 0.8, 0.77, -0.07, 0x4a4e50)]),
  worksPost: () => [box(0.05, 1, 0.05, 0, 0.5, 0, 0x7a7c7e), box(0.3, 0.05, 0.3, 0, 0.025, 0, 0x303234)],
  barrel: () => [drum(0.3, 0.3, 0.9, 0.45, 0x3a6ea0), drum(0.315, 0.315, 0.06, 0.3, 0x2c547c), drum(0.315, 0.315, 0.06, 0.6, 0x2c547c)],
  pallets: () => [0, 1, 2, 3, 4].flatMap((k) => [box(1.2, 0.04, 1, 0, 0.16 + k * 0.16, 0, k % 2 ? 0xb89468 : 0xa88458), box(1.15, 0.1, 0.12, 0, 0.07 + k * 0.16, 0.4, 0x8a6a46), box(1.15, 0.1, 0.12, 0, 0.07 + k * 0.16, -0.4, 0x8a6a46)]),
  boxes: () => [box(0.8, 0.5, 0.6, 0, 0.25, 0, 0xb88c58), box(0.55, 0.4, 0.5, 0.06, 0.7, 0.02, 0xc89c68), box(0.12, 0.01, 0.6, 0, 0.505, 0, 0xe0d0a8)],
  crates: () => [box(1, 1, 1, 0, 0.5, 0, 0xa07c50), box(1.04, 0.12, 1.04, 0, 0.08, 0, 0x7e5e3a), box(1.04, 0.12, 1.04, 0, 0.92, 0, 0x7e5e3a)],
  sacks: () => [box(0.9, 0.2, 0.55, 0, 0.1, 0, 0xc8bca0), box(0.55, 0.2, 0.9, 0, 0.3, 0, 0xb8ac90), box(0.8, 0.18, 0.5, 0, 0.48, 0, 0xc8bca0)],
  partition: () => [box(2.2, 2.3, 0.05, 0, 1.2, 0, 0xc4bca8), box(0.08, 2.4, 0.1, -1.1, 1.2, 0, 0x8a6a46), box(0.08, 2.4, 0.1, 1.1, 1.2, 0, 0x8a6a46), box(2.2, 0.08, 0.1, 0, 2.36, 0, 0x8a6a46)],
};
const LOOSE: Record<SiteLoose['kind'], string> = { pallets: 'pallets', barrels: 'barrel', boxes: 'boxes', partition: 'partition', crates: 'crates', sacks: 'sacks' };

/** Where the things of a loose heap or a soft line stand. (Data only: for checks as well.) */
export function standing(s: SitePlan): Map<string, Inst[]> {
  const lists = new Map<string, Inst[]>();
  const put = (k: string, x: number, y: number, z: number, rot: number) => {
    const l = lists.get(k);
    const it = { x, y: y + ROAD_LIFT + OVER, z, rot, s: 1 };
    if (l) l.push(it);
    else lists.set(k, [it]);
  };
  for (const o of s.works.loose) {
    const r = stream(o.seed, 0x15);
    const w = o.kind === 'partition' ? 2.3 : o.kind === 'barrels' ? 0.68 : 1.25;
    for (let k = 0; k < o.n; k++) {
      // (Things in a loose row; walls exactly in line.)
      const u = (k - (o.n - 1) / 2) * w;
      const v = o.kind === 'partition' ? 0 : (r() - 0.5) * 0.4;
      put(LOOSE[o.kind], o.x + u * Math.cos(o.rot) + v * Math.sin(o.rot), o.y, o.z - u * Math.sin(o.rot) + v * Math.cos(o.rot), o.rot + (o.kind === 'partition' ? 0 : (r() - 0.5) * 0.7));
    }
  }
  const GAP: Partial<Record<SiteMarker['kind'], [string, number]>> = { cones: ['cone', 2.6], plastic: ['plastic', 1.7], board: ['worksBoard', 2.2], tape: ['worksPost', 3] };
  for (const m of s.works.markers) {
    const g = GAP[m.kind];
    if (m.solid || !g) continue;
    const seen: [number, number][] = [];
    for (let i = 0; i + 1 < m.pts.length; i++) {
      const [a, b] = [m.pts[i], m.pts[i + 1]];
      const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const n = Math.max(1, Math.round(L / g[1]));
      const rot = Math.atan2(b[0] - a[0], b[2] - a[2]) - Math.PI / 2;
      const ends = m.kind === 'board' || m.kind === 'plastic' ? 0 : 1;
      for (let k = 0; k < n + ends; k++) {
        const t = (k + (ends ? 0 : 0.5)) / n;
        const [x, z] = [a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t];
        if (seen.some(([u, v]) => Math.hypot(u - x, v - z) < 0.5)) continue;
        seen.push([x, z]);
        put(g[0], x, a[1] + (b[1] - a[1]) * t, z, rot);
      }
    }
  }
  return lists;
}

function breakables(root: THREE.Object3D, s: SitePlan): void {
  const lists = standing(s);
  for (const [kind, list] of lists) {
    const refs = instanced(root, mergeGeometries(SHAPES[kind]())!, retroMaterial(), list, 120) as Part[];
    list.forEach((it, i) => knock.add(root, kind, it, [refs[i]]));
  }
  // Tape from post to post, each run at its own height.
  const runs: [number, number, number, number][] = [];
  const tapes = s.works.markers.filter((m) => m.kind === 'tape' && !m.solid);
  for (const m of tapes)
    for (let i = 0; i + 1 < m.pts.length; i++) {
      const [a, b] = [m.pts[i], m.pts[i + 1]];
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 3));
      for (let k = 0; k < n; k++) runs.push([a[0] + ((b[0] - a[0]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n, a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[2] + ((b[2] - a[2]) * (k + 1)) / n]);
    }
  if (!runs.length) return;
  // (The floor nearest to the height a run hangs at: tape is only strung over the ground.)
  knock.tapeMesh(root, runs, (x, z) => {
    const y = s.floors!.at(x, z, NaN);
    return Number.isNaN(y) ? s.y : y;
  }, retroMaterial({ side: THREE.DoubleSide }));
}

// ---------------------------------------------------------------- machines
function machines(root: THREE.Object3D, s: SitePlan, smoke: SmokeSource[]): WorksMotion {
  const moving: ConstructorParameters<typeof WorksMotion>[0] = [];
  const mat = retroMaterial();
  for (const m of s.works.machines) {
    if (m.kind === 'steam' || m.kind === 'sparks' || m.kind === 'pour') smoke.push({ x: m.x, y: m.y + (m.kind === 'steam' ? 0.4 : m.h), z: m.z, r: 0.35, kind: 'steam' });
    if (m.kind === 'steam') continue;
    const y = s.style!.paint;
    const g = mergeGeometries(
      m.kind === 'crane'
        ? [box(m.w, 0.7, 0.4, 0, 0.3, -0.8, y), box(m.w, 0.7, 0.4, 0, 0.3, 0.8, y), box(1.8, 0.7, 2, m.w * 0.15, 0.95, 0, 0x50565a), box(0.08, 2.2, 0.08, m.w * 0.15, -1.1, 0, 0x2a2c2e), box(0.7, 0.4, 0.4, m.w * 0.15, -2.3, 0, 0x2a2c2e)]
        : m.kind === 'grab'
          ? [box(0.5, m.h, 0.5, 0, m.h / 2, 0, y), box(m.w, 0.5, 0.5, m.w / 2, m.h, 0, y), box(1.4, 1.2, 1.4, m.w, m.h - 3, 0, 0x3a3634), box(0.1, 2.4, 0.1, m.w, m.h - 1.2, 0, 0x2a2c2e)]
          : m.kind === 'conveyor'
            ? [box(m.w, 0.3, m.d, 0, m.h, 0, 0x2c2c2e), box(m.w + 0.3, 0.2, m.d, 0, m.h - 0.25, 0, y)]
            : m.kind === 'fan'
              ? [paint(new THREE.CylinderGeometry(m.w / 2, m.w / 2, 0.5, 14).rotateX(Math.PI / 2).translate(0, m.h, 0), 0x50565a)]
              : [box(m.w, m.h, m.d, 0, m.h / 2, 0, 0x5c6a6e), box(m.w * 1.05, 0.3, m.d * 1.05, 0, m.h * 0.8, 0, y), ...(m.kind === 'pour' || m.kind === 'sparks' ? [box(m.w * 0.5, 0.2, m.d * 0.5, 0, m.h + 0.1, 0, 0xffa040)] : [])],
    )!;
    const o = new THREE.Mesh(g, mat);
    o.position.set(m.x, m.y, m.z);
    o.rotation.y = m.rot;
    root.add(o);
    if (m.to) moving.push({ m: o, a: o.position.clone(), b: new THREE.Vector3(m.to[0], m.to[1], m.to[2]), pace: 1.6 / Math.max(6, o.position.distanceTo(new THREE.Vector3(...m.to))), phase: (m.seed % 100) / 50 });
  }
  return new WorksMotion(moving);
}
