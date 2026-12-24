// The edges between two heights of ground in a generated works (siteTypes.ts
// `SiteStep`): retaining walls of concrete, brick, stone or sheet piles with
// railings and flights of stairs, planted banks, and faces of broken rock.

import { stream } from './noise';
import type { SiteSolid } from './siteKitPlan';
import type { WorksPiece } from './siteMarkers';
import { PIC } from './siteArt';
import { areaY } from './siteGround';
import type { Ground } from './siteGround';
import { LOOSE, MORE, layerOf } from './siteGroundArt';
import { insideOf } from './siteLevels';
import { ST } from './siteTiles';
import { shade } from './siteSkin';
import type { LightAt, Skin, V } from './siteSkin';
import type { SiteStep, SiteWorks } from './siteTypes';
import { quayWall } from './siteKitHarborQuay';

/** One straight stretch of an edge. `low`: the side (+1 or -1 along `n`) the ground lies lower on, 0 where nobody can tell. */
export interface Edge {
  a: [number, number];
  b: [number, number];
  L: number;
  /** Along it, and square to it. */
  d: [number, number];
  n: [number, number];
  top: [number, number];
  foot: [number, number];
  low: number;
  kind: SiteStep['kind'];
  seed: number;
  stairs: { u: number; dir: number } | null;
  /** A quay's, down into the water. */
  quay?: boolean;
}

/** A steady random number (0-1) for a spot. */
const hash2 = (x: number, y: number, k: number): number => {
  const q = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453;
  return q - Math.floor(q);
};

/** Room about a flight of stairs that nothing drives through (m). */
const STAIR_W = 1.3;

const cache = new WeakMap<SiteWorks, Edge[]>();

/** All edges of a works, with where their stairs go. */
export function edgesOf(w: SiteWorks): Edge[] {
  const had = cache.get(w);
  if (had) return had;
  const out: Edge[] = [];
  const ground = (x: number, z: number, y: number): number | null => {
    let best: number | null = null;
    for (const a of w.areas) {
      if (!insideOf(a.poly, x, z)) continue;
      const h = areaY(a, x, z);
      if (h < y + 0.6 && (best === null || h > best)) best = h;
    }
    return best;
  };
  const driven = (x: number, z: number, y0: number, y1: number, gap: number) => w.wear.some((q) => (q[0] - x) ** 2 + (q[2] - z) ** 2 < gap * gap && q[1] > y0 - 1.5 && q[1] < y1 + 1.5);
  w.steps.forEach((s, i) => {
    let all = 0;
    for (let k = 1; k < s.pts.length; k++) all += Math.hypot(s.pts[k][0] - s.pts[k - 1][0], s.pts[k][1] - s.pts[k - 1][1]);
    let at = 0;
    for (let k = 1; k < s.pts.length; k++) {
      const [a, b] = [s.pts[k - 1], s.pts[k]];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.05) continue;
      const d: [number, number] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      const n: [number, number] = [d[1], -d[0]];
      const mix = (q: [number, number], t: number) => q[0] + (q[1] - q[0]) * t;
      const [t0, t1] = [at / all, (at + L) / all];
      at += L;
      const [top, foot]: [number, number][] = [[mix(s.top, t0), mix(s.top, t1)], [mix(s.foot, t0), mix(s.foot, t1)]];
      const [mx, mz, mt, mf] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (top[0] + top[1]) / 2, (foot[0] + foot[1]) / 2];
      const side = [1, -1].map((q) => ground(mx + n[0] * 0.9 * q, mz + n[1] * 0.9 * q, mt));
      const mid = (mt + mf) / 2;
      // (A floor at its foot on one side only: that is the low side, whatever lies over it. A tunnel's ground covers both.)
      const footed = [1, -1].map((q) => w.areas.some((o) => insideOf(o.poly, mx + n[0] * 0.9 * q, mz + n[1] * 0.9 * q) && Math.abs(areaY(o, mx + n[0] * 0.9 * q, mz + n[1] * 0.9 * q) - mf) < 0.7));
      const low = s.low ? s.low : footed[0] !== footed[1] && mt - mf > 1 ? (footed[0] ? 1 : -1) : side[0] !== null && side[0] > mid ? -1 : side[1] !== null && side[1] > mid ? 1 : side[0] !== null ? 1 : side[1] !== null ? -1 : 0;
      const e: Edge = { a, b, L, d, n, top, foot, low, kind: s.kind, seed: w.style.seed * 77 + i * 13 + k, stairs: null, ...(s.quay ? { quay: true } : {}) };
      const h = mt - mf;
      const run = (h / 0.18) * 0.28;
      if (s.kind === 'wall' && !s.quay && low && h > 1.1 && h < 6.5 && L > run + 5 && Math.abs(top[0] - top[1]) < 0.05 && Math.abs(foot[0] - foot[1]) < 0.05) {
        const r = stream(e.seed, 0x6d1);
        for (let q = 0; q < 6 && !e.stairs; q++) {
          const u = 2.5 + run / 2 + r() * (L - run - 5);
          const [x, z] = [a[0] + d[0] * u + n[0] * low, a[1] + d[1] * u + n[1] * low];
          const free = Array.from({ length: 5 }, (_, j) => ((j - 2) / 4) * run).every((o) => !driven(x + d[0] * o, z + d[1] * o, mf, mt, 7));
          const clear = ![...w.loose, ...w.machines].some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < (run / 2 + 3) ** 2);
          if (free && clear) e.stairs = { u, dir: r() < 0.5 ? 1 : -1 };
        }
      }
      out.push(e);
    }
  });
  cache.set(w, out);
  return out;
}

const heightAt = (e: Edge, u: number): number => (e.top[0] + ((e.top[1] - e.top[0]) * u) / e.L) - (e.foot[0] + ((e.foot[1] - e.foot[0]) * u) / e.L);

/** Railings along the tops of walls, field by field: a car that breaks through takes them along. */
export function edgeRailings(w: SiteWorks): WorksPiece[] {
  const out: WorksPiece[] = [];
  const hard = w.markers.filter((m) => m.kind !== 'board');
  for (const e of edgesOf(w)) {
    if (e.kind !== 'wall' || e.quay) continue;
    const n = Math.max(1, Math.round(e.L / 2.4));
    const step = e.L / n;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) * step;
      if (heightAt(e, u) < 1) continue;
      const [x, z] = [e.a[0] + e.d[0] * u - e.n[0] * e.low * 0.12, e.a[1] + e.d[1] * u - e.n[1] * e.low * 0.12];
      const y = e.top[0] + ((e.top[1] - e.top[0]) * u) / e.L;
      if (e.stairs && Math.abs(stairTop(e) - u) < 1.6) continue;
      // None where the way leads over the edge, and none beside a barrier that stands there already.
      if (w.wear.some((q) => (q[0] - x) ** 2 + (q[2] - z) ** 2 < 3.4 ** 2 && Math.abs(q[1] - y) < 3)) continue;
      if (hard.some((m) => m.pts.some((p, k) => k > 0 && Math.abs(p[1] - y) < 1 && segment(m.pts[k - 1], p, x, z) < 1.3))) continue;
      out.push({ k: 'railing', x, y, z, rot: Math.atan2(-e.d[1], e.d[0]), w: step, h: 1.1, d: 0.1, hex: w.style.seed % 2 ? 0xd8aa28 : 0x8a9294, seed: Math.round((e.top[1] - e.top[0]) * (step / e.L) * 1000), knock: 'worksPlastic' });
    }
  }
  return out;
}

function segment(a: readonly number[], b: readonly number[], x: number, z: number): number {
  const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[2] - dz * t);
}

/** Where along the wall the flight ends up. */
const stairTop = (e: Edge): number => e.stairs!.u + (e.stairs!.dir * ((heightAt(e, e.stairs!.u) / 0.18) * 0.28)) / 2;

/** What of them the car hits. */
export function edgeSolids(w: SiteWorks): SiteSolid[] {
  const out: SiteSolid[] = [];
  for (const e of edgesOf(w)) {
    if (e.kind === 'bank') continue;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(e.top[1] - e.top[0]), Math.abs(e.foot[1] - e.foot[0])) / 0.5));
    for (let i = 0; i < n; i++) {
      const u = ((i + 0.5) * e.L) / n;
      const h = heightAt(e, u);
      if (h < 0.25) continue;
      const y = e.top[0] + ((e.top[1] - e.top[0]) * u) / e.L;
      out.push({ x: e.a[0] + e.d[0] * u, z: e.a[1] + e.d[1] * u, rot: Math.atan2(e.d[0], e.d[1]), hw: 0.2, hd: e.L / n / 2, y0: y - h, y1: y - 0.05, kind: 'wall' });
    }
    if (e.stairs) {
      const h = heightAt(e, e.stairs.u);
      const run = (h / 0.18) * 0.28;
      out.push({ x: e.a[0] + e.d[0] * e.stairs.u + e.n[0] * e.low * (0.2 + STAIR_W / 2), z: e.a[1] + e.d[1] * e.stairs.u + e.n[1] * e.low * (0.2 + STAIR_W / 2), rot: Math.atan2(e.d[0], e.d[1]), hw: STAIR_W / 2, hd: run / 2, y0: e.foot[0], y1: e.top[0], kind: 'wall' });
    }
  }
  return out;
}

/** Draws the edges that `only` picks (by their middle). `near`: with buttresses, stairs, plants. */
export function drawEdges(sk: Skin, dec: Skin, ground: Ground, w: SiteWorks, near: boolean, only: (x: number, z: number) => boolean, light: LightAt = null): void {
  // One way of building walls to a works, or two that alternate.
  const way = w.style.seed % 4;
  for (const e of edgesOf(w)) {
    if (!only((e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2)) continue;
    const P = (u: number, y: number, o = 0): V => [e.a[0] + e.d[0] * u + e.n[0] * o, y, e.a[1] + e.d[1] * u + e.n[1] * o];
    const T = (u: number) => e.top[0] + ((e.top[1] - e.top[0]) * u) / e.L;
    const F = (u: number) => T(u) - heightAt(e, u);
    const r = stream(e.seed, 0x91c);
    sk.light = dec.light = light;
    if (e.kind === 'bank') bank(sk, dec, ground, e, P, T, F, r, near, heapOf(w, e));
    else if (e.kind === 'rock') rock(sk, e, T, F, near, w.style.stone);
    else if (e.quay) quayWall(sk, dec, e, P, r, near);
    else wall(sk, dec, e, way, P, T, F, r, near);
  }
  sk.light = dec.light = null;
}

/** What a bank is thrown up of: the loose stuff that lies on it, else it is grown over. */
function heapOf(w: SiteWorks, e: Edge): number {
  const [x, z, y] = [(e.a[0] + e.b[0]) / 2 - e.n[0] * e.low * 0.4, (e.a[1] + e.b[1]) / 2 - e.n[1] * e.low * 0.4, (e.top[0] + e.top[1]) / 2];
  const a = w.areas.find((q) => insideOf(q.poly, x, z) && Math.abs(areaY(q, x, z) - y) < 0.4);
  return a && LOOSE[layerOf(a.kind)] ? layerOf(a.kind) : MORE.GRASS;
}

type At = (u: number, y: number, o?: number) => V;
type Run = (u: number) => number;

function wall(sk: Skin, dec: Skin, e: Edge, way: number, P: At, T: Run, F: Run, r: () => number, near: boolean): void {
  const [tile, hex] = ([[ST.CONC, 0xa8a498], [ST.BRICK, 0xa06a54], [ST.CONC, 0x8c8a80], [ST.SHEET, 0x8a6048]] as const)[way];
  const n = Math.max(1, Math.round(e.L / 4));
  const half = 0.2;
  for (let i = 0; i < n; i++) {
    const [u, v] = [(i * e.L) / n, ((i + 1) * e.L) / n];
    if (Math.max(heightAt(e, u), heightAt(e, v)) < 0.06) continue;
    const tone = shade(hex, 0.9 + r() * 0.16);
    for (const s of e.low ? [e.low] : [1, -1]) {
      const N: V = [e.n[0] * s, 0, e.n[1] * s];
      // Damp and dark at the foot.
      const m = (q: number) => Math.min(T(q), F(q) + 0.5);
      sk.set(tile, shade(tone, 0.72)).poly([P(u, F(u) - 0.4, half * s), P(v, F(v) - 0.4, half * s), P(v, m(v), half * s), P(u, m(u), half * s)], N);
      sk.set(tile, tone).poly([P(u, m(u), half * s), P(v, m(v), half * s), P(v, T(v), half * s), P(u, T(u), half * s)], N);
    }
    // Its coping, level with the ground above it.
    sk.set(way === 3 ? ST.STEEL : ST.CONC, way === 3 ? 0x6e5444 : 0xbab6a8);
    const c = 0.3;
    sk.poly([P(u, T(u) + 0.045, -c), P(v, T(v) + 0.045, -c), P(v, T(v) + 0.045, c), P(u, T(u) + 0.045, c)], [0, 1, 0]);
    for (const s of [1, -1]) sk.poly([P(u, T(u) - 0.14, c * s), P(v, T(v) - 0.14, c * s), P(v, T(v) + 0.045, c * s), P(u, T(u) + 0.045, c * s)], [e.n[0] * s, 0, e.n[1] * s]);
    if (!near || !e.low) continue;
    const h = heightAt(e, u);
    if (i && h > 1 && way !== 3) sk.set(tile, shade(hex, 0.84)).beam(P(u, F(u) - 0.3, e.low * 0.26), P(u, T(u) - 0.14, e.low * 0.26), 0.5, 0.22);
    // Drain holes that weep, and moss under them.
    if (h > 1.4 && r() < 0.5) {
      const q = (u + v) / 2;
      sk.set(ST.STEEL, 0x2a2826).beam(P(q, F(q) + 0.8, e.low * 0.2), P(q, F(q) + 0.8, e.low * 0.27), 0.16);
      dec.set(0, 0x2a2620).picture(P(q - 0.35, F(q) - 0.05, e.low * 0.215), [e.d[0] * 0.7, 0, e.d[1] * 0.7], [0, 0.85, 0], [e.n[0] * e.low, 0, e.n[1] * e.low], PIC.SOOT);
    }
    if (r() < 0.3) dec.set(0, 0xffffff).picture(P(u + 0.4, F(u) - 0.05, e.low * 0.5), [e.d[0] * 2.2, 0, e.d[1] * 2.2], [0, 0.9, 0], [e.n[0] * e.low, 0, e.n[1] * e.low], PIC.WEEDS);
  }
  if (!e.stairs) return;
  // ---- a flight of concrete steps along its foot
  const { u, dir } = e.stairs;
  const h = heightAt(e, u);
  const run = (h / 0.18) * 0.28;
  const [o0, o1] = [half * e.low, (half + STAIR_W) * e.low];
  const count = near ? Math.max(3, Math.round(h / 0.18)) : 1;
  const [y0, u0] = [F(u), u - (dir * run) / 2];
  const N: V = [e.n[0] * e.low, 0, e.n[1] * e.low];
  sk.set(ST.CONC, 0xb4b0a4);
  if (!near) {
    sk.poly([P(u0, y0, o0), P(u0, y0, o1), P(u0 + dir * run, y0 + h, o1), P(u0 + dir * run, y0 + h, o0)], [-e.d[0] * dir, 1, -e.d[1] * dir]);
  } else
    for (let k = 0; k < count; k++) {
      const [a, b, y, q] = [u0 + (dir * run * k) / count, u0 + (dir * run * (k + 1)) / count, y0 + (h * k) / count, y0 + (h * (k + 1)) / count];
      sk.set(ST.CONC, 0xa09c90).poly([P(a, y, o0), P(a, y, o1), P(a, q, o1), P(a, q, o0)], [-e.d[0] * dir, 0, -e.d[1] * dir]);
      sk.set(ST.CONC, 0xc0bcb0).poly([P(a, q, o0), P(b, q, o0), P(b, q, o1), P(a, q, o1)], [0, 1, 0]);
    }
  sk.set(ST.CONC, 0x9a968a).poly([P(u0, y0 - 0.2, o1), P(u0 + dir * run, y0 - 0.2, o1), P(u0 + dir * run, y0 + h, o1), P(u0, y0 + 0.1, o1)], N);
  sk.poly([P(u0 + dir * run, y0 - 0.2, o0), P(u0 + dir * run, y0 - 0.2, o1), P(u0 + dir * run, y0 + h, o1), P(u0 + dir * run, y0 + h, o0)], [e.d[0] * dir, 0, e.d[1] * dir]);
  if (!near) return;
  sk.set(ST.STEEL, 0xd8aa28);
  for (const up of [1, 0.55]) sk.beam(P(u0, y0 + up, o1), P(u0 + dir * run, y0 + h + up, o1), 0.06);
  for (let k = 0; k <= 4; k++) sk.beam(P(u0 + (dir * run * k) / 4, y0 + (h * k) / 4, o1), P(u0 + (dir * run * k) / 4, y0 + (h * k) / 4 + 1, o1), 0.06);
}

function bank(sk: Skin, dec: Skin, ground: Ground, e: Edge, P: At, T: Run, F: Run, r: () => number, near: boolean, layer: number): void {
  const n = Math.max(1, Math.round(e.L / 3));
  const s = e.low || 1;
  const N: V = [e.n[0] * s, 0, e.n[1] * s];
  for (let i = 0; i < n; i++) {
    const [u, v] = [(i * e.L) / n, ((i + 1) * e.L) / n];
    const [h, k] = [heightAt(e, u), heightAt(e, v)];
    if (Math.max(h, k) < 0.05) continue;
    // Steeper at the top, running out at the foot; the grass stops where goods are thrown down.
    const out = (q: number) => Math.min(q * 1.25, 3.4) * s;
    const [m0, m1] = [T(u) - h * 0.6, T(v) - k * 0.6];
    const hex = shade(0xffffff, 0.94 + ((e.seed + i) % 3) * 0.03);
    ground.floor([P(u, T(u) + 0.03, 0), P(v, T(v) + 0.03, 0), P(v, m1, out(k) * 0.42), P(u, m0, out(h) * 0.42)], layer, hex);
    ground.floor([P(u, m0, out(h) * 0.42), P(v, m1, out(k) * 0.42), P(v, F(v) - 0.05, out(k)), P(u, F(u) - 0.05, out(h))], layer, shade(hex, 0.92));
    if (!near) continue;
    for (let q = 0; q < 2; q++) if (r() * (layer === MORE.GRASS ? 1 : 2.2) < 0.75 && r() < 0.75) {
      const [t, o] = [u + r() * (v - u), 0.2 + r() * 0.6];
      const y = T(t) - heightAt(e, t) * Math.min(1, o * 1.15);
      dec.set(0, 0xffffff).picture(P(t - 0.8, y - 0.1, out(heightAt(e, t)) * o), [e.d[0] * 1.6, 0, e.d[1] * 1.6], [N[0] * -0.15, 0.7 + r() * 0.3, N[2] * -0.15], N, PIC.WEEDS);
    }
    if (r() < 0.25) sk.set(ST.RUBBLE, 0x98928a).box(...P((u + v) / 2, (T(u) + F(u)) / 2, out(h) * 0.5), 0.7, 0.5, 0.6);
  }
}

function rock(sk: Skin, e: Edge, T: Run, F: Run, near: boolean, stone = 0xa89c88): void {
  const step = near ? 2 : 6;
  const n = Math.max(1, Math.round(e.L / step));
  const deep = Math.max(heightAt(e, 0), heightAt(e, e.L));
  // (Hardly a step: the floors themselves show it.)
  if (deep < 0.45) return;
  const m = Math.max(1, Math.min(6, Math.round(deep / (near ? 1.4 : 3.5))));
  for (const s of e.low ? [e.low] : [1, -1]) {
    // Broken in ledges: every corner stands out a little of its own (the same for the stretch next to it).
    const at = (i: number, j: number): V => {
      const u = (i * e.L) / n;
      const y = T(u) - ((heightAt(e, u) + 0.4) * j) / m;
      const [x, z] = [e.a[0] + e.d[0] * u, e.a[1] + e.d[1] * u];
      const q = hash2(Math.round(x * 4) + j * 131, Math.round(z * 4), 0x39);
      const o = (j === 0 ? 0.02 : 0.1 + q * 0.75) * s;
      return [x + e.n[0] * o, j === 0 ? y + 0.03 : Math.min(y + (q - 0.5) * 0.4, T(u)), z + e.n[1] * o];
    };
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++) {
        const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
        const tone = 0.82 + hash2(i + e.seed, j, 0x51) * 0.3;
        sk.set(ST.RUBBLE, shade(stone, j % 2 ? tone * 0.89 : tone));
        const N: V = [e.n[0] * s, 0.35, e.n[1] * s];
        if ((i + j) % 2) sk.poly([a, b, c], N), sk.poly([a, c, d], N);
        else sk.poly([a, b, d], N), sk.poly([b, c, d], N);
      }
  }
}

