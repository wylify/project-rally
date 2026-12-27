// The outside of a kit building and the inner faces of its walls and roof
// (siteKitPlan.ts says where everything goes). Walls are cut around their
// openings and have a thickness; roofs are the plan's profile laid from wall
// to wall, so they cannot float. Three levels of detail: 0 near, 1 a street
// away, 2 far.

import { fillHex } from './siteWindows';
import { CELL, inLane, lanesOf, roofPoint, roofY } from './siteKitPlan';
import type { P2, SitePlan, WallPlan } from './siteKitPlan';
import { LETTERS, PIC, ST, letterRect, markRect } from './siteArt';
import { Skin, shade } from './siteSkin';
import type { LightAt, V } from './siteSkin';
import { stream } from './noise';

export interface SiteEnv {
  night: boolean;
  /** No sun to throw beams (cloud, fog, rain, snowfall). */
  dull: boolean;
  /** Towards the sun. */
  sunDir: V;
  sun: V;
  ambient: V;
  ground: V;
  snow: boolean;
  wet: boolean;
  bare: boolean;
  leaf: number;
  leaf2: number;
  /** Lower graphics settings. */
  low: boolean;
}

/** Thickness of the walls. */
export const TH = 0.4;
const ROOF_T = 0.16;
const SNOW = 0xf2f6fa;

type P4 = [number, number, number, number];

export interface WallFrame {
  /** Point at `u` along, `y` up, `o` out of the wall's outer face. */
  at(u: number, y: number, o: number): V;
  n: V;
  /** Along the wall (towards +u). */
  r: V;
}

export function wallFrame(w: number, d: number, side: number): WallFrame {
  switch (side) {
    case 0: return { at: (u, y, o) => [u, y, d / 2 + o], n: [0, 0, 1], r: [1, 0, 0] };
    case 1: return { at: (u, y, o) => [w / 2 + o, y, u], n: [1, 0, 0], r: [0, 0, 1] };
    case 2: return { at: (u, y, o) => [u, y, -d / 2 - o], n: [0, 0, -1], r: [1, 0, 0] };
    default: return { at: (u, y, o) => [-w / 2 - o, y, u], n: [-1, 0, 0], r: [0, 0, 1] };
  }
}

const neg = (v: V): V => [-v[0], -v[1], -v[2]];
const evalAt = (line: P2[], u: number, mid: number): number => {
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    if (b[0] - a[0] > 1e-6 && mid >= a[0] && mid <= b[0]) return a[1] + ((b[1] - a[1]) * (u - a[0])) / (b[0] - a[0]);
  }
  return line[line.length - 1][1];
};

interface Hole {
  u0: number;
  u1: number;
  y0: number;
  y1: number;
}

/** A wall's face between two edge lines with rectangles left out, laid by the metre. `dark`: how much darker its foot is. */
export function wallFace(sk: Skin, f: WallFrame, o: number, outward: boolean, u0: number, u1: number, low: P2[], top: P2[], holes: Hole[], dark = 0): void {
  const us = new Set([u0, u1]);
  for (const l of [low, top]) for (const [u] of l) if (u > u0 && u < u1) us.add(u);
  for (const h of holes) for (const u of [h.u0, h.u1]) if (u > u0 && u < u1) us.add(u);
  const s = [...us].sort((a, b) => a - b);
  const n = outward ? f.n : neg(f.n);
  for (let i = 0; i + 1 < s.length; i++) {
    const [a, b] = [s[i], s[i + 1]];
    if (b - a < 1e-4) continue;
    const m = (a + b) / 2;
    const [ta, tb] = [evalAt(top, a, m), evalAt(top, b, m)];
    let [la, lb] = [evalAt(low, a, m), evalAt(low, b, m)];
    const cut = holes.filter((h) => h.u0 < m && h.u1 > m).sort((p, q) => p.y0 - q.y0);
    const put = (ya: number, yb: number, za: number, zb: number) => {
      [za, zb] = [Math.max(za, ya), Math.max(zb, yb)];
      if (za - ya < 0.01 && zb - yb < 0.01) return;
      const k = (y: number) => 1 - dark * Math.max(0, 1 - y / 7);
      sk.poly([f.at(a, ya, o), f.at(b, yb, o), f.at(b, zb, o), f.at(a, za, o)], n, undefined, dark ? [k(ya), k(yb), k(zb), k(za)] : undefined);
    };
    for (const h of cut) {
      if (h.y0 > Math.max(la, lb) + 0.01) put(la, lb, Math.min(h.y0, ta), Math.min(h.y0, tb));
      [la, lb] = [Math.max(la, h.y1), Math.max(lb, h.y1)];
    }
    put(la, lb, ta, tb);
  }
}

const flatLine = (l: number, y: number): P2[] => [[-l / 2, y], [l / 2, y]];
/** The line the wall's inner face goes up to. */
const innerTop = (w: WallPlan): P2[] => (w.top.length > w.roof.length + 3 && w.roof.length === 2 ? w.top : w.roof);

export function drawWalls(p: SitePlan, sk: Skin, dec: Skin, env: SiteEnv, lod: number, light: LightAt): void {
  const { b, style } = p;
  for (const w of p.walls) {
    const f = wallFrame(b.w, b.d, w.side);
    const L = w.len;
    const holes: Hole[] = [...w.holes, ...w.cells];
    const low = flatLine(L, Math.min(-0.8, ...w.holes.map((h) => h.y0 - 0.5)));
    // ---- outer face, with a second colour in the band and a solid foot
    const flat = style.wall2 !== style.wall && w.band && style.look === 'steel';
    sk.light = null;
    sk.set(style.wallTile, style.wall);
    if (flat) {
      wallFace(sk, f, 0, true, -L / 2, L / 2, low, flatLine(L, w.band![0]), holes, 0.22);
      wallFace(sk, f, 0, true, -L / 2, L / 2, flatLine(L, w.band![1]), w.top, holes);
      sk.hex = style.wall2;
      wallFace(sk, f, 0, true, -L / 2, L / 2, flatLine(L, w.band![0]), flatLine(L, w.band![1]), holes);
    } else wallFace(sk, f, 0, true, -L / 2, L / 2, low, w.top, holes, style.look === 'modern' ? 0.08 : 0.24);
    // ---- windows
    for (const c of w.cells) {
      const o = lod < 2 ? -c.recess : 0;
      const q: V[] = [f.at(c.u0, c.y0, o), f.at(c.u1, c.y0, o), f.at(c.u1, c.y1, o), f.at(c.u0, c.y1, o)];
      // Whole numbers name a window, so each has a light of its own.
      const [i, j] = [Math.round((c.u0 + 200) * 3), Math.round(c.y0 * 5) + w.side * 31];
      const uv: P2[] = [[i, j], [i + c.nu, j], [i + c.nu, j + c.nv], [i, j + c.nv]];
      const pane = () => (c.fill === undefined ? sk.set(c.tile, c.tile === ST.WORKS || c.tile === ST.CURTAIN ? (c.hex ?? 0xffffff) : style.wall) : sk.set(c.fill, fillHex(c, style.wall)));
      const on = c.fill === undefined ? uv : undefined;
      pane();
      sk.light = null;
      sk.poly(q, f.n, on);
      if (c.recess && lod < 1) {
        sk.set(ST.STEEL, shade(style.trim, 0.8));
        for (const [u, n] of [[c.u0, f.r], [c.u1, neg(f.r)]] as [number, V][]) sk.poly([f.at(u, c.y0, o), f.at(u, c.y0, 0), f.at(u, c.y1, 0), f.at(u, c.y1, o)], n);
        sk.poly([f.at(c.u0, c.y0, o), f.at(c.u1, c.y0, o), f.at(c.u1, c.y0, 0), f.at(c.u0, c.y0, 0)], [0, 1, 0]);
        sk.poly([f.at(c.u0, c.y1, o), f.at(c.u1, c.y1, o), f.at(c.u1, c.y1, 0), f.at(c.u0, c.y1, 0)], [0, -1, 0]);
      }
      if (lod < 2 && light) {
        pane();
        sk.light = light;
        const old = sk.cut;
        sk.cut = 9;
        sk.poly([f.at(c.u0, c.y0, -TH), f.at(c.u1, c.y0, -TH), f.at(c.u1, c.y1, -TH), f.at(c.u0, c.y1, -TH)], neg(f.n), on);
        sk.cut = old;
      }
    }
    sk.light = null;
    // ---- the back of a gable standing over the roof, and the top of the wall
    sk.set(style.wallTile, style.wall);
    if (w.top !== w.roof) {
      if (innerTop(w) === w.roof) wallFace(sk, f, -TH, false, -L / 2, L / 2, w.roof, w.top, []);
      for (let i = 0; i + 1 < w.top.length; i++) {
        const [a, c] = [w.top[i], w.top[i + 1]];
        if (Math.hypot(a[0] - c[0], a[1] - c[1]) < 0.01) continue;
        const up = Math.abs(c[0] - a[0]) > 0.01;
        const nn: V = up ? [0, 1, 0] : c[1] > a[1] ? neg(f.r) : f.r;
        sk.set(style.wallTile, up && env.snow ? SNOW : style.wall);
        sk.poly([f.at(a[0], a[1], 0), f.at(c[0], c[1], 0), f.at(c[0], c[1], -TH), f.at(a[0], a[1], -TH)], nn);
      }
    }
    // ---- inside
    if (lod < 2 && light) {
      sk.light = light;
      const inner = innerTop(w);
      const wallIn = style.look === 'steel' ? ST.SHEET : style.wallTile;
      const [x0, x1] = [-L / 2 + (w.side % 2 ? TH : 0), L / 2 - (w.side % 2 ? TH : 0)];
      const split = style.look === 'ruin' ? 0 : 1.9;
      if (split) {
        sk.set(style.look === 'steel' ? ST.BRICK : wallIn, style.dado);
        wallFace(sk, f, -TH, false, x0, x1, flatLine(L, 0), flatLine(L, split), holes);
      }
      sk.set(wallIn, style.look === 'modern' ? 0xe4e6e4 : style.look === 'brick' ? shade(mixHex(style.wall, 0xd8d0bc, 0.55), 1) : style.wall);
      wallFace(sk, f, -TH, false, x0, x1, flatLine(L, split), inner, holes);
      // The sides of the openings.
      for (const h of w.holes) {
        sk.set(style.look === 'steel' ? ST.STEEL : style.wallTile, style.look === 'steel' ? style.trim : style.wall);
        const y0 = Math.max(h.y0, -0.05);
        for (const [u, n] of [[h.u0, f.r], [h.u1, neg(f.r)]] as [number, V][]) sk.poly([f.at(u, y0, -TH), f.at(u, y0, 0), f.at(u, h.y1, 0), f.at(u, h.y1, -TH)], n);
        sk.poly([f.at(h.u0, h.y1, -TH), f.at(h.u1, h.y1, -TH), f.at(h.u1, h.y1, 0), f.at(h.u0, h.y1, 0)], [0, -1, 0]);
        if (y0 > 0.02) sk.poly([f.at(h.u0, y0, -TH), f.at(h.u1, y0, -TH), f.at(h.u1, y0, 0), f.at(h.u0, y0, 0)], [0, 1, 0]);
      }
      sk.light = null;
    }
    doors(p, w, f, sk, dec, env, lod, light);
    if (lod < 2) trim(p, w, f, sk, env, lod);
    if (lod < 2) painted(p, w, f, sk, dec, env, lod);
  }
}

function mixHex(a: number, b: number, t: number): number {
  const f = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (f(16) << 16) | (f(8) << 8) | f(0);
}

/** A box lying on the wall from u0 to u1 and y0 to y1, standing `o` out. */
function onWall(sk: Skin, f: WallFrame, u0: number, u1: number, y0: number, y1: number, o0: number, o1: number, bottom = false): void {
  if (u1 - u0 < 0.02 || y1 - y0 < 0.02) return;
  const P = (u: number, y: number, o: number) => f.at(u, y, o);
  sk.poly([P(u0, y0, o1), P(u1, y0, o1), P(u1, y1, o1), P(u0, y1, o1)], f.n);
  sk.poly([P(u0, y0, o0), P(u0, y0, o1), P(u0, y1, o1), P(u0, y1, o0)], neg(f.r));
  sk.poly([P(u1, y0, o0), P(u1, y0, o1), P(u1, y1, o1), P(u1, y1, o0)], f.r);
  sk.poly([P(u0, y1, o0), P(u1, y1, o0), P(u1, y1, o1), P(u0, y1, o1)], [0, 1, 0]);
  if (bottom) sk.poly([P(u0, y0, o0), P(u1, y0, o0), P(u1, y0, o1), P(u0, y0, o1)], [0, -1, 0]);
}

/** The stretches of a wall between u0 and u1 not taken by openings that reach into [y0, y1]. */
function clearRuns(w: WallPlan, y0: number, y1: number, gap: number): P2[] {
  let runs: P2[] = [[-w.len / 2, w.len / 2]];
  for (const h of w.holes) {
    if (h.y0 >= y1 || h.y1 <= y0) continue;
    runs = runs.flatMap(([a, b]) => [[a, Math.min(b, h.u0 - gap)], [Math.max(a, h.u1 + gap), b]] as P2[]).filter(([a, b]) => b - a > 0.05);
  }
  return runs;
}

function doors(p: SitePlan, w: WallPlan, f: WallFrame, sk: Skin, dec: Skin, env: SiteEnv, lod: number, light: LightAt): void {
  const { b, style } = p;
  const r = stream(b.seed + w.side * 71, 0x3d21);
  for (const h of w.holes) {
    const d = h.door;
    if (!d) {
      if (lod === 2) {
        sk.set(ST.STEEL, 0x1c1e20);
        sk.poly([f.at(h.u0, h.y0, 0), f.at(h.u1, h.y0, 0), f.at(h.u1, h.y1, 0), f.at(h.u0, h.y1, 0)], f.n);
      } else if (b.look === 'ruin' && r() < 0.3) {
        // Boarded up, badly.
        sk.set(ST.WOOD, 0x9a8468);
        for (let y = h.y0 + 0.3; y < h.y1 - 0.3; y += 0.62) onWall(sk, f, h.u0 - 0.1, h.u1 + 0.1, y + (r() - 0.5) * 0.12, y + 0.34, 0, 0.05, true);
      }
      continue;
    }
    if (lod === 2) {
      sk.set(ST.SHUTTER, d.road ? 0x24282a : style.door);
      sk.poly([f.at(h.u0, h.y0, 0), f.at(h.u1, h.y0, 0), f.at(h.u1, h.y1, 0), f.at(h.u0, h.y1, 0)], f.n);
      continue;
    }
    const glassy = style.look === 'modern' && !d.road && d.w < 5;
    if (!d.road) {
      sk.set(glassy ? ST.CURTAIN : ST.SHUTTER, glassy ? 0xffffff : style.door);
      sk.poly([f.at(h.u0, h.y0, -0.2), f.at(h.u1, h.y0, -0.2), f.at(h.u1, h.y1, -0.2), f.at(h.u0, h.y1, -0.2)], f.n);
      sk.light = light;
      sk.poly([f.at(h.u0, h.y0, -0.24), f.at(h.u1, h.y0, -0.24), f.at(h.u1, h.y1, -0.24), f.at(h.u0, h.y1, -0.24)], neg(f.n));
      sk.light = null;
    }
    // A frame round it: stone, steel or concrete.
    const [t, o] = d.road ? [0.42, 0.16] : [0.24, 0.08];
    const steel = style.look === 'steel' || style.look === 'modern';
    sk.set(steel ? ST.STEEL : ST.CONC, steel ? style.steel : style.trim);
    onWall(sk, f, h.u0 - t, h.u0, h.y0 - (h.y0 > 0.1 ? 0 : 0.5), h.y1 + t, -0.05, o);
    onWall(sk, f, h.u1, h.u1 + t, h.y0 - (h.y0 > 0.1 ? 0 : 0.5), h.y1 + t, -0.05, o);
    onWall(sk, f, h.u0 - 0.001, h.u1 + 0.001, h.y1, h.y1 + t, -0.05, o, true);
    // A lamp on a bent arm over every door, lit at night.
    if (lod === 0 && style.look !== 'ruin' && (d.road || d.w > 2.5)) {
      const [u, y] = [d.at, h.y1 + t + 0.75];
      sk.set(ST.STEEL, 0x3a4044);
      sk.beam(f.at(u, y - 0.35, 0), f.at(u, y, 0.55), 0.06);
      sk.set(ST.STEEL, 0x4a6a5e);
      sk.tube(f.at(u, y - 0.16, 0.6), f.at(u, y + 0.08, 0.6), 0.3, 0.08, 7);
      sk.glow = env.night ? [2.4, 1.8, 1.05] : null;
      sk.set(ST.PANEL, 0xfff0d0);
      sk.disc(f.at(u, y - 0.15, 0.6), [0, -1, 0], [1, 0, 0], 0.27, 7);
      sk.glow = null;
    }
    if (d.road) {
      // Hazard stripes up both sides, so that the way in reads from afar.
      for (const [a, c] of [[h.u0 - t, h.u0], [h.u1, h.u1 + t]]) {
        const s = PIC.STRIPES;
        const y1 = h.y0 + Math.min(2.4, d.h * 0.45);
        dec.set(0, 0xffffff);
        dec.poly([f.at(a, h.y0, o + 0.02), f.at(c, h.y0, o + 0.02), f.at(c, y1, o + 0.02), f.at(a, y1, o + 0.02)], f.n, [[s[0], s[1]], [s[0], s[3]], [s[2], s[3]], [s[2], s[1]]]);
      }
      // The leaves of a sliding door, pushed aside on their rail.
      if (style.look !== 'modern') {
        const lw = d.w / 2 + 0.1;
        for (const sd of [-1, 1]) {
          const a = sd < 0 ? h.u0 - t - lw : h.u1 + t;
          const c = a + lw;
          if (a < -w.len / 2 - 0.05 || c > w.len / 2 + 0.05 || w.holes.some((q) => q !== h && q.u0 < c + 0.2 && q.u1 > a - 0.2 && q.y0 < h.y1)) continue;
          const wood = style.look === 'brick' || style.look === 'ruin';
          sk.set(wood ? ST.WOOD : ST.SHEET, style.door);
          onWall(sk, f, a, c, h.y0 + 0.1, h.y1 + 0.1, 0.24, 0.38, true);
          if (lod < 1) {
            sk.set(ST.STEEL, shade(style.door, 0.6));
            for (const y of [h.y0 + 0.5, (h.y0 + h.y1) / 2, h.y1 - 0.4]) onWall(sk, f, a, c, y, y + 0.2, 0.38, 0.43, true);
            dec.set(0, 0xffffff);
            const m = Math.min(1.9, lw * 0.7);
            dec.picture(f.at((a + c) / 2 - (m / 2) * dirSign(f), h.y0 + d.h * 0.52, 0.45), scaleV(rightOf(f), m), [0, m, 0], f.n, markRect(Math.floor(r() * 6)));
          }
        }
        sk.set(ST.STEEL, 0x4a4e52);
        onWall(sk, f, Math.max(-w.len / 2, h.u0 - t - lw), Math.min(w.len / 2, h.u1 + t + lw), h.y1 + 0.16, h.y1 + 0.34, 0.16, 0.44, true);
      }
    }
    // A lamp over it.
    if (lod < 1) {
      const m = (h.u0 + h.u1) / 2;
      const y = h.y1 + 0.75;
      if (y < evalAt(w.top, m, m) - 0.4) {
        sk.set(ST.STEEL, 0x3c4044);
        onWall(sk, f, m - 0.3, m + 0.3, y, y + 0.16, 0, 0.75, true);
        sk.set(ST.PANEL, 0xffe8b8);
        if (env.night) sk.glow = [2.2, 2, 1.6];
        sk.poly([f.at(m - 0.24, y - 0.02, 0.15), f.at(m + 0.24, y - 0.02, 0.15), f.at(m + 0.24, y - 0.02, 0.7), f.at(m - 0.24, y - 0.02, 0.7)], [0, -1, 0]);
        sk.glow = null;
      }
    }
  }
}

/** Pictures read left to right as seen from outside: which way that is along the wall. */
const rightOf = (f: WallFrame): V => [f.n[2], 0, -f.n[0]];
const dirSign = (f: WallFrame): number => (f.n[2] - f.n[0] > 0 ? 1 : -1);
const scaleV = (v: V, k: number): V => [v[0] * k, v[1] * k, v[2] * k];

function trim(p: SitePlan, w: WallPlan, f: WallFrame, sk: Skin, env: SiteEnv, lod: number): void {
  const { b, style } = p;
  const L = w.len;
  const end = w.roof.length > 2;
  const brick = style.wallTile === ST.BRICK;
  const ruin = b.look === 'ruin';
  sk.light = null;
  // ---- the foot
  const foot = style.plinth || (brick ? 0.7 : 0.4);
  sk.set(style.look === 'steel' && style.plinth > 1.2 ? ST.BRICK : ST.CONC, style.look === 'steel' && style.plinth > 1.2 ? 0x9a5a46 : style.look === 'modern' ? 0x6a7074 : brick ? shade(style.wall2, 0.95) : 0x8e8c86);
  for (const [a, c] of clearRuns(w, 0, foot, 0.45)) onWall(sk, f, a - (a === -L / 2 ? 0.08 : 0), c + (c === L / 2 ? 0.08 : 0), -0.8, foot, 0, 0.08);
  if (lod > 0) return;
  // ---- piers, ribs or frame posts
  const [pw, po] = style.piers ? (brick ? [0.62, 0.2] : style.look === 'steel' ? [0.24, 0.16] : [0.56, 0.2]) : [0, 0];
  if (pw)
    w.bays.forEach((u, i) => {
      const m = Math.max(-L / 2 + pw / 2 - 0.06, Math.min(L / 2 - pw / 2 + 0.06, u));
      const top = Math.min(evalAt(w.top, m, Math.max(-L / 2 + 0.01, Math.min(L / 2 - 0.01, m))), b.h) - (brick ? 0.5 : 0.05);
      let y0 = 0;
      for (const h of w.holes) if (h.u0 - 0.5 < m + pw / 2 && h.u1 + 0.5 > m - pw / 2) y0 = Math.max(y0, h.y1 + 0.5);
      for (const h of w.holes) if (h.door?.road && Math.abs(m - h.door.at) < h.door.w + 0.8) y0 = Math.max(y0, h.y1 + 0.5);
      if (w.cells.some((c) => c.u0 < m + pw / 2 - 0.12 && c.u1 > m - pw / 2 + 0.12 && c.tile !== ST.RIBBON) || top - y0 < 1) return;
      sk.set(brick ? ST.BRICK : style.look === 'steel' ? ST.STEEL : ST.CONC, brick ? shade(style.wall, 0.94) : style.look === 'steel' ? style.trim : style.trim);
      onWall(sk, f, m - pw / 2, m + pw / 2, y0 - (y0 ? 0 : 0.8), top, 0, po, y0 > 0);
      if (brick && !ruin) {
        sk.set(ST.CONC, env.snow ? SNOW : style.trim);
        onWall(sk, f, m - pw / 2 - 0.08, m + pw / 2 + 0.08, top, top + 0.16, 0, po + 0.08, true);
      }
      void i;
    });
  // ---- window sills
  if (style.win !== ST.RIBBON) {
    sk.set(ST.CONC, env.snow ? SNOW : style.look === 'steel' ? style.steel : style.trim);
    for (const c of w.cells) onWall(sk, f, c.u0 + 0.12, c.u1 - 0.12, c.y0 - 0.02, c.y0 + 0.12, 0, 0.12, true);
  }
  // ---- cornice under the eaves, and a string course on end walls
  if (brick && !ruin) {
    for (const [a, c] of clearRuns(w, b.h - 0.6, b.h, 0)) {
      sk.set(ST.BRICK, shade(style.wall, 0.86));
      onWall(sk, f, a, c, b.h - 0.42, b.h - 0.14, 0, 0.16, true);
      sk.set(ST.CONC, style.trim);
      onWall(sk, f, a - 0.05, c + 0.05, b.h - 0.14, b.h + (end ? 0.06 : 0), 0, 0.28, true);
      if (!env.low) {
        sk.set(ST.BRICK, style.wall);
        for (let u = a + 0.3; u < c - 0.3; u += 0.72) if (!w.holes.some((h) => h.y1 > b.h - 0.72 && h.u0 < u + 0.4 && h.u1 > u - 0.1)) onWall(sk, f, u, u + 0.32, b.h - 0.68, b.h - 0.42, 0, 0.14, true);
      }
    }
  }
  if (style.look === 'steel' || style.look === 'concrete') {
    sk.set(ST.STEEL, style.look === 'steel' ? style.trim : shade(style.wall2, 0.9));
    for (const y of w.band ? w.band : []) for (const [a, c] of clearRuns(w, y - 0.1, y + 0.1, 0)) onWall(sk, f, a, c, y - 0.08, y + 0.08, 0, 0.14, true);
  }
  if (style.look === 'modern') {
    // A stripe in the house colour under the parapet.
    sk.set(ST.PANEL, style.accent);
    for (const [a, c] of clearRuns(w, b.h - 0.5, b.h + 0.1, 0)) onWall(sk, f, a - 0.04, c + 0.04, b.h - 0.35, b.h + 0.15, 0, 0.09, true);
  }
  // ---- coping
  if (w.top !== w.roof && !ruin) {
    sk.set(ST.CONC, env.snow ? SNOW : style.look === 'modern' ? 0x4a5054 : style.trim);
    for (let i = 0; i + 1 < w.top.length; i++) {
      const [a, c] = [w.top[i], w.top[i + 1]];
      if (c[0] - a[0] < 0.05) continue;
      const t = 0.18;
      const [x0, x1] = [a[0] - 0.05, c[0] + 0.05];
      const s = (c[1] - a[1]) / (c[0] - a[0]);
      const [y0, y1] = [a[1] - 0.05 * s, c[1] + 0.05 * s];
      const P = (u: number, y: number, o: number) => f.at(u, y, o);
      for (const [o, n] of [[0.1, f.n], [-TH - 0.1, neg(f.n)]] as [number, V][]) sk.poly([P(x0, y0, o), P(x1, y1, o), P(x1, y1 + t, o), P(x0, y0 + t, o)], n);
      sk.poly([P(x0, y0 + t, 0.1), P(x1, y1 + t, 0.1), P(x1, y1 + t, -TH - 0.1), P(x0, y0 + t, -TH - 0.1)], [0, 1, 0]);
      sk.poly([P(x0, y0, 0.1), P(x0, y0 + t, 0.1), P(x0, y0 + t, -TH - 0.1), P(x0, y0, -TH - 0.1)], neg(f.r));
      sk.poly([P(x1, y1, 0.1), P(x1, y1 + t, 0.1), P(x1, y1 + t, -TH - 0.1), P(x1, y1, -TH - 0.1)], f.r);
    }
  }
  // ---- a round window or a date stone in the gable
  if (end && b.roof !== 'saw' && b.roof !== 'flat') {
    const spans = p.valleys.length + 1;
    for (let q = 0; q < spans; q++) {
      const u = -L / 2 + (L * (q + 0.5)) / spans;
      const rise = roofY(p, u) - b.h;
      if (rise < 2.1 || w.holes.some((h) => h.y1 > b.h - 0.2 && Math.abs((h.u0 + h.u1) / 2 - u) < 3)) continue;
      const R = Math.min(1.15, rise * 0.26);
      const y = b.h + rise * 0.42;
      sk.set(ST.CONC, style.trim);
      sk.tube(f.at(u, y, -0.02), f.at(u, y, 0.14), R + 0.24, R + 0.2, 14, 1);
      sk.set(ST.GLAZE, 0xffffff);
      const e = f.r;
      const pts: V[] = Array.from({ length: 14 }, (_, i) => {
        const a = (i / 14) * Math.PI * 2;
        const c = f.at(u, y + Math.sin(a) * R, 0.16);
        return [c[0] + e[0] * Math.cos(a) * R, c[1], c[2] + e[2] * Math.cos(a) * R];
      });
      sk.poly(pts, f.n);
    }
  }
  // ---- downpipes
  if (!end && b.roof !== 'flat' && !ruin) {
    sk.set(ST.STEEL, shade(style.steel, 0.9));
    w.bays.forEach((u, i) => {
      if (i % 3 !== 1) return;
      const m = u + pw / 2 + 0.12;
      if (w.holes.some((h) => h.u0 - 0.9 < m && h.u1 + 0.9 > m) || w.holes.some((h) => h.door?.road && Math.abs(m - h.door.at) < h.door.w + 0.8)) return;
      sk.tube(f.at(m, -0.2, 0.12), f.at(m, b.h - 0.1, 0.12), 0.08, 0.08, 5);
    });
  }
}

/** Lettering, numbers, ivy, rust and what people leave on walls. */
function painted(p: SitePlan, w: WallPlan, f: WallFrame, sk: Skin, dec: Skin, env: SiteEnv, lod: number): void {
  const { b, style } = p;
  const r = stream(b.seed * 3 + w.side * 17, 0x91b5);
  const L = w.len;
  const right = rightOf(f);
  const sg = dirSign(f);
  const put = (u: number, y: number, a: number, h: number, rect: readonly [number, number, number, number], hex: number, o = 0.03) => {
    dec.set(0, hex);
    dec.picture(f.at(u - (a / 2) * sg, y, o), scaleV(right, a), [0, h, 0], f.n, rect as [number, number, number, number]);
  };
  const hits = (u: number, y: number, a: number, h: number) => w.holes.some((q) => q.u0 < u + a / 2 && q.u1 > u - a / 2 && q.y0 < y + h && q.y1 > y);
  let name: P2 = [0, 0];
  // The works' name, where a band was kept free for it.
  const main = w.side === (b.w >= b.d ? 0 : 1);
  if (w.band && (main || (w.side < 2 && r() < 0.5))) {
    const h = Math.min(1.7, w.band[1] - w.band[0]) * 0.86;
    const a = Math.min(h * 8, L * 0.8);
    const y = (w.band[0] + w.band[1]) / 2 - a / 16;
    const u = (r() - 0.5) * (L - a) * 0.5;
    if (a > 5 && !hits(u, y - 0.2, a + 0.9, a / 8 + 0.5)) {
      // On a board of its own, clear of the piers.
      const m = a / 2 + 0.35;
      const board = style.look === 'modern' ? style.wall : [0x3e5a50, 0x6e3a30, 0x3c4a5c, 0x7a6236, 0x4a4540][b.seed % 5];
      const o = style.look === 'modern' ? 0.06 : 0.27;
      sk.light = null;
      if (style.look !== 'modern') {
        sk.set(style.look === 'steel' ? ST.STEEL : ST.WOOD, board);
        onWall(sk, f, u - m, u + m, y - 0.12, y + a / 8 + 0.12, 0, o, true);
      }
      put(u, y, a, a / 8, letterRect(b.seed % LETTERS), style.look === 'modern' ? (lum(style.wall) > 0.5 ? shade(style.accent, 0.62) : 0xffffff) : 0xf4e8c8, o + 0.03);
      name = [u - m, u + m];
    }
  }
  const old = 1 - b.care;
  const brick = style.wallTile === ST.BRICK;
  if (b.look === 'ruin' || (brick && old > 0.45)) {
    const n = Math.round((L / 5) * (b.look === 'ruin' ? 1.1 : 0.4));
    for (let i = 0; i < n; i++) {
      const s = 3.4 + r() * Math.min(4.6, b.h * 0.6);
      const u = (r() - 0.5) * (L - s);
      const top = evalAt(w.top, u, Math.max(-L / 2 + 0.01, u));
      if (hits(u, -0.2, s, s)) continue;
      put(u, -0.3, s, Math.min(s, top + 0.4), r() < 0.5 ? PIC.IVY : PIC.IVY2, 0xffffff, 0.06 + 0.05 * r() + (style.piers && lod < 1 ? 0.16 : 0));
    }
  }
  if (lod > 0) return;
  /** Somewhere between two piers, for something `a` wide lying flat on the wall. */
  const between = (a: number) => {
    const i = Math.floor(r() * (w.bays.length - 1));
    const [u0, u1] = [w.bays[i] + 0.4 + a / 2, w.bays[i + 1] - 0.4 - a / 2];
    return u1 > u0 ? u0 + (u1 - u0) * r() : (u0 + u1) / 2;
  };
  // Rust from the eaves of sheet walls, soot over old brick.
  if (style.look !== 'modern' && w.roof.length === 2)
    for (let i = 0; i < Math.round((L / 8) * (0.2 + old)); i++) {
      const a = 2 + r() * 3;
      const u = (r() - 0.5) * (L - a);
      const h = 1.6 + r() * 1.6;
      const top = evalAt(w.top, u, u) - (brick ? 0.45 : 0.02);
      if (!hits(u, top - h, a, h) && (u + a / 2 < name[0] || u - a / 2 > name[1])) put(u, top - h, a, h, style.look === 'steel' ? PIC.RUST : PIC.SOOT, style.look === 'steel' ? 0xffffff : shade(style.wall, 0.6), 0.02);
    }
  if (style.look !== 'modern' && r() < 0.25 + old * 0.8)
    for (let i = 0; i < 1 + old * 2; i++) {
      const a = 2.4 + r() * 1.4;
      const u = between(a);
      const y = 0.75 + r() * 0.4;
      if (!hits(u, y, a, a / 2) && !w.cells.some((c) => c.y0 < y + a * 0.4 && c.u0 < u + a / 2 && c.u1 > u - a / 2)) put(u, y, a, a / 2, PIC.TAG, [0xffffff, 0xffb0a0, 0xa0c8ff, 0xc0ffb0][Math.floor(r() * 4)], 0.1);
    }
  for (let i = 0; i < 3; i++) {
    const u = between(1.4);
    const [rect, a, h] = ([[PIC.NOTICE, 1.3, 0.65], [PIC.DANGER, 0.9, 0.9], [PIC.POSTER, 1.2, 1.6]] as const)[i];
    if (r() < 0.5 && !(style.look === 'modern' && i === 2) && !hits(u, 1.4, a + 0.4, h) && !w.cells.some((c) => c.y0 < 1.4 + h && c.u0 < u + a / 2 && c.u1 > u - a / 2)) put(u, 1.35, a, h, rect, 0xffffff, 0.1);
  }
  void env;
}

const lum = (hex: number) => (((hex >> 16) & 255) * 0.3 + ((hex >> 8) & 255) * 0.59 + (hex & 255) * 0.11) / 255;

// ------------------------------------------------------------------ the roof

/** Points of a ragged hole inside a unit square, matched to twelve points on its edge. */
const EDGE: P2[] = [[0, 0], [0.33, 0], [0.67, 0], [1, 0], [1, 0.33], [1, 0.67], [1, 1], [0.67, 1], [0.33, 1], [0, 1], [0, 0.67], [0, 0.33]];
export function holeRing(seed: number): P2[] {
  const r = stream(seed, 0x7e11);
  return EDGE.map(([x, y]) => {
    const k = 0.5 + r() * 0.36;
    return [0.5 + (x - 0.5) * k, 0.5 + (y - 0.5) * k];
  });
}

export function drawRoof(p: SitePlan, sk: Skin, env: SiteEnv, lod: number, light: LightAt): void {
  const { b, style, prof, ts, P, T } = p;
  const flat = b.roof === 'flat';
  const saw = b.roof === 'saw';
  const parapet = p.walls.some((w) => w.roof.length > 2 && w.top !== w.roof);
  const end = parapet || flat ? -TH * 0.5 : 0.42;
  const R = (s: number, y: number, t: number) => roofPoint(p, s, y, t);
  const roofHex = env.snow ? SNOW : style.roof;
  const roofTile = env.snow ? ST.CONC : flat ? ST.CONC : style.roofTile;
  const underHex = style.look === 'modern' ? 0xd8dcdc : style.look === 'brick' ? 0xa08468 : 0x9a9c9a;
  const underTile = style.look === 'brick' || style.look === 'ruin' ? ST.WOOD : ST.SHEET;
  prof.forEach((g, j) => {
    const dir = roofPoint(p, 1, 0, 0);
    const dy = (g.y1 - g.y0) / (g.s1 - g.s0 || 1);
    const l = Math.hypot(1, dy);
    // Upright strips face away from the building's middle (lanterns) or towards -s (saw teeth).
    const out = saw ? -1 : g.y1 > g.y0 ? -1 : 1;
    const n: V = g.face ? [dir[0] * out, 0, dir[2] * out] : [(-dy / l) * dir[0], 1 / l, (-dy / l) * dir[2]];
    // Eaves stick out over the wall.
    const eave = flat ? 0 : style.look === 'modern' ? 0.2 : 0.45;
    const lowEnd = !g.face && Math.abs(g.s0 + P / 2) < 1e-6 ? eave : 0;
    const highEnd = !g.face && Math.abs(g.s1 - P / 2) < 1e-6 ? eave : 0;
    const [s0, y0, s1, y1] = [g.s0 - lowEnd, g.y0 - lowEnd * dy, g.s1 + highEnd, g.y1 + highEnd * dy];
    for (let i = 0; i + 1 < ts.length; i++) {
      const c = p.cells[j][i];
      if (c === CELL.GONE) continue;
      const t0 = ts[i] - (i === 0 ? end : 0);
      const t1 = ts[i + 1] + (i + 2 === ts.length ? end : 0);
      const o = g.face ? 0 : ROOF_T;
      const at = (u: number, v: number, up: number): V => R(s0 + (s1 - s0) * u, y0 + (y1 - y0) * u + up, t0 + (t1 - t0) * v);
      const top: V[] = [at(0, 0, o), at(1, 0, o), at(1, 1, o), at(0, 1, o)];
      sk.light = null;
      const under = lod < 2 && light;
      if (c === CELL.HOLE) {
        const ring = holeRing(b.seed + j * 97 + i * 13);
        const [tt, th] = g.face ? [ST.GLAZE, 0xffffff] : [roofTile, roofHex];
        for (let q = 0; q < 12; q++) {
          const [a, a1, h, h1] = [EDGE[q], EDGE[(q + 1) % 12], ring[q], ring[(q + 1) % 12]];
          const quad = (up: number) => [at(a[0], a[1], up), at(a1[0], a1[1], up), at(h1[0], h1[1], up), at(h[0], h[1], up)];
          sk.light = null;
          sk.set(tt, th);
          sk.poly(quad(o), n);
          if (under) {
            sk.light = light;
            sk.set(g.face ? ST.GLAZE : underTile, g.face ? 0xffffff : underHex);
            sk.poly(quad(0), neg(n));
          }
        }
        continue;
      }
      const glass = c === CELL.GLASS;
      if (flat && glass) {
        // A raised rooflight: a kerb and two panes leaning together.
        const k = 0.35;
        const m = (y: number, u: number, v: number) => at(u, v, y);
        sk.set(ST.CONC, env.snow ? SNOW : 0x9a9c9a);
        const [cx, , cz] = at(0.5, 0.5, 0);
        const [wx, wz] = p.across === 'x' ? [s1 - s0, t1 - t0 - 0.8] : [t1 - t0 - 0.8, s1 - s0];
        sk.box(cx, b.h + k / 2, cz, wx + 0.2, k + 0.3, wz + 0.2, 12);
        const e = 0.4 / (t1 - t0);
        sk.set(ST.GLAZE, 0xffffff);
        for (const [a, z] of [[0, 0.5], [1, 0.5]]) {
          const q = [m(k + 0.16, a, e), m(k + 0.16, a, 1 - e), m(k + 0.95, z, 1 - e), m(k + 0.95, z, e)];
          const side = a ? 1 : -1;
          sk.poly(q, [dir[0] * side * 0.5, 0.86, dir[2] * side * 0.5]);
        }
        for (const v of [e, 1 - e]) sk.poly([m(k + 0.16, 0, v), m(k + 0.16, 1, v), m(k + 0.95, 0.5, v)], p.across === 'x' ? [0, 0, v < 0.5 ? -1 : 1] : [v < 0.5 ? -1 : 1, 0, 0]);
        sk.set(roofTile, roofHex);
        for (const [v0, v1] of [[0, e], [1 - e, 1]]) sk.poly([m(ROOF_T, 0, v0), m(ROOF_T, 1, v0), m(ROOF_T, 1, v1), m(ROOF_T, 0, v1)], [0, 1, 0]);
      } else {
        if (glass) sk.set(ST.GLAZE, 0xffffff);
        else sk.set(roofTile, roofHex);
        sk.poly(top, n);
      }
      if (under) {
        sk.light = light;
        sk.set(glass ? ST.GLAZE : underTile, glass ? 0xffffff : underHex);
        sk.poly([at(0, 0, 0), at(1, 0, 0), at(1, 1, 0), at(0, 1, 0)], neg(n));
        sk.light = null;
      }
      if (g.face || flat || lod > 1) continue;
      // Edges of the sheets: at the eaves and over the end walls.
      sk.set(ST.STEEL, env.snow ? SNOW : style.trim);
      const edge = (a: V, c2: V, nn: V) => sk.poly([a, c2, [c2[0], c2[1] + ROOF_T, c2[2]], [a[0], a[1] + ROOF_T, a[2]]], nn);
      const down = neg(dir);
      if (lowEnd) edge(at(0, 0, 0), at(0, 1, 0), down);
      if (highEnd) edge(at(1, 0, 0), at(1, 1, 0), dir);
      const along = roofPoint(p, 0, 0, 1);
      if (i === 0) edge(at(0, 0, 0), at(1, 0, 0), neg(along));
      if (i + 2 === ts.length) edge(at(0, 1, 0), at(1, 1, 0), along);
    }
  });
  sk.light = null;
  if (lod > 1) return;
  // Ridge caps and gutters, only where the roof still is.
  const run = (s: number, y: number, t: number, seg: (j: number) => boolean) => {
    for (let i = 0; i + 1 < ts.length; i++) {
      if (p.cells.some((c, j) => seg(j) && c[i] === CELL.GONE)) continue;
      sk.beam(R(s, y, ts[i]), R(s, y, ts[i + 1]), t, t * 0.7);
    }
  };
  if (!flat) {
    prof.forEach((g, j) => {
      const next = prof[j + 1];
      if (next && !g.face && !next.face && g.y1 > g.y0 && next.y1 < next.y0) {
        sk.set(ST.STEEL, env.snow ? SNOW : shade(style.roof, 0.8));
        run(g.s1, g.y1 + ROOF_T, 0.36, (q) => q === j || q === j + 1);
      }
    });
    if (!saw && b.look !== 'ruin') {
      sk.set(ST.STEEL, shade(style.steel, 0.9));
      const first = prof[0];
      const last = prof[prof.length - 1];
      run(-P / 2 - 0.52, first.y0 - 0.12, 0.2, (q) => q === 0);
      run(P / 2 + 0.52, last.y1 - 0.12, 0.2, (q) => q === prof.length - 1);
    }
    for (const v of p.valleys) {
      sk.set(ST.STEEL, 0x5a5e62);
      run(v, b.h + 0.2, 0.42, (q) => Math.abs(prof[q].s0 - v) < 1e-6 || Math.abs(prof[q].s1 - v) < 1e-6);
    }
  }
  if (lod > 0 || b.look === 'ruin' || b.roofFloor) return;
  // Ventilators along the ridge, or boxes on a flat roof.
  const r = stream(b.seed, 0x6b31);
  const n = Math.round(T / 9);
  for (let i = 0; i < n; i++) {
    if (r() < 0.4) continue;
    const t = -T / 2 + (T * (i + 0.5)) / n;
    if (flat) {
      const g = prof.filter((q) => !q.glass)[Math.floor(r() * prof.filter((q) => !q.glass).length)];
      const s = (g.s0 + g.s1) / 2;
      if (Math.abs(s) > P / 2 - 1.6 || Math.abs(t) > T / 2 - 1.8) continue;
      const [x, , z] = R(s, 0, t);
      sk.set(ST.PANEL, env.snow ? SNOW : 0xb8bcbc);
      sk.box(x, b.h + 0.75, z, 1.5, 1.3, 1.5);
      sk.set(ST.STEEL, 0x5a6064);
      sk.tube([x, b.h + 1.4, z], [x, b.h + 1.62, z], 0.55, 0.55, 8, 1);
    } else if (!saw && b.roof === 'gable' && style.glass !== 'ridge') {
      const g = prof[Math.floor(r() * prof.length)];
      const peak = prof.find((q, j) => q.y1 > q.y0 && prof[j + 1] && prof[j + 1].y1 < prof[j + 1].y0);
      const s = peak ? peak.s1 : g.s1;
      const [x, y, z] = R(s, roofY(p, s), t);
      sk.set(ST.STEEL, 0x8a9094);
      sk.tube([x, y, z], [x, y + 0.85, z], 0.36, 0.36, 7);
      sk.tube([x, y + 0.8, z], [x, y + 1.15, z], 0.62, 0.16, 8, 2);
    }
  }
}

// ------------------------------------------------------------------ the floor

export function drawFloor(p: SitePlan, sk: Skin, light: LightAt, lod: number): void {
  const { b, style } = p;
  if (lod > 1 || !light) return;
  const step = lod ? 5 : 2;
  const [w, d] = [b.w - TH * 2, b.d - TH * 2];
  const [nx, nz] = [Math.max(1, Math.round(w / step)), Math.max(1, Math.round(d / step))];
  const onRoad = lanesOf(b).map((l) => ({ ...l, pts: l.pts.map((q) => ({ ...q, half: q.road === undefined ? q.half : q.road - 0.3 })) }));
  sk.light = light;
  const old = sk.cut;
  sk.cut = 99;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const [x0, x1, z0, z1] = [-w / 2 + (w * i) / nx, -w / 2 + (w * (i + 1)) / nx, -d / 2 + (d * j) / nz, -d / 2 + (d * (j + 1)) / nz];
      // The road lies here already.
      if (b.lane && [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].every(([x, z]) => onRoad.some((l) => inLane(l, x, z, 0, 0.1, -0.3)))) continue;
      const patch = (Math.imul(i * 31 + j * 17 + b.seed, 0x9e3779b1) >>> 24) / 255;
      sk.set(style.look === 'ruin' && patch < 0.25 ? ST.RUBBLE : ST.CONC, style.look === 'modern' ? 0xb8bebc : patch < 0.12 ? 0x7e7a72 : 0x908c84);
      sk.poly([[x0, 0.03, z0], [x1, 0.03, z0], [x1, 0.03, z1], [x0, 0.03, z1]], [0, 1, 0]);
    }
  sk.cut = old;
  sk.light = null;
}

export type { P4 };
