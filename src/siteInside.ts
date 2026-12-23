// What stands in and around a kit building: columns, trusses, crane, decks and
// railings, machines, stores, scrap, rubble, lamps; and outside annexes,
// loading docks, stairs, ducts, tanks and trees. Positions come from
// siteKitPlan.ts; everything here only draws.

import { stream } from './noise';
import { PIC, ST } from './siteArt';
import { atDoor, CELL, deckPosts, deckRails, inLanes, laneRows, lanesOf, roofPoint, roofY } from './siteKitPlan';
import type { Item, SitePlan } from './siteKitPlan';
import type { SiteBuilding } from './siteTypes';
import { HEAD, isWorks, levelsOf } from './siteLevels';
import { chimney } from './siteLandmarks';
import { Skin, shade } from './siteSkin';
import type { LightAt, V } from './siteSkin';
import type { SiteEnv } from './siteShell';

export const HOT: V = [3.4, 1.75, 0.55];
const WARM: V = [2.6, 2.2, 1.6];
const PAINTS = [0x4f7a68, 0x5f7486, 0x8a7a4a, 0x8a4c3c, 0x6e6a5e];
const pick = <T>(a: readonly T[], q: number): T => a[Math.floor(q * a.length) % a.length];

export interface Pen {
  p: SitePlan;
  sk: Skin;
  dec: Skin;
  env: SiteEnv;
  light: LightAt;
  smoke: { x: number; y: number; z: number; r: number; kind: 'smoke' | 'steam' | 'flare' }[];
}

// ------------------------------------------------------------------ structure

/** `from`, `to`: only the trusses of these frames (great halls are built bit by bit); the first part has all the rest. */
export function drawStructure(q: Pen, from = 0, to = Infinity): void {
  const { p, sk, light } = q;
  const { b, style, P, ts, prof } = p;
  sk.light = light;
  const R = (s: number, y: number, t: number) => roofPoint(p, s, y, t);
  const wood = style.frame ? style.frame === 'timber' : style.look === 'brick' && b.roof === 'gable' && P < 18;
  const [st, sh] = wood ? [ST.WOOD, 0x8a6a4a] : [ST.STEEL, style.steel];
  // (Buildings with floors have theirs from siteStoreys.ts.)
  for (const c of isWorks(b) || from ? [] : p.columns) {
    if (wood || style.look === 'steel' || style.look === 'modern') {
      // An H of steel, or a cast-iron look for brick halls: a post with plates.
      sk.set(ST.STEEL, sh);
      sk.box(c.x, c.h / 2, c.z, c.t * 0.35, c.h, c.t * 0.9, 12);
      for (const sd of [-1, 1]) sk.box(c.x, c.h / 2, c.z + sd * c.t * 0.42, c.t, c.h, 0.07, 12);
    } else {
      sk.set(style.look === 'brick' || style.look === 'ruin' ? ST.STEEL : ST.CONC, style.look === 'concrete' ? 0xa8a69c : sh);
      sk.box(c.x, c.h / 2, c.z, c.t, c.h, c.t, 12);
    }
    sk.set(ST.CONC, 0x8a8880);
    sk.box(c.x, 0.14, c.z, c.t + 0.3, 0.28, c.t + 0.3);
    if (c.h > 3) {
      // A yellow band at bumper height.
      sk.set(ST.STEEL, 0xe0b428);
      sk.box(c.x, 1.0, c.z, c.t + 0.03, 1.0, c.t + 0.05, 12);
    }
  }
  const free = (s: number, y0: number, y1: number, t: number) => {
    const [x, , z] = R(s, 0, t);
    return !inLanes(b, x, z, y0, y1, 0.1);
  };
  /** A bar in the plane of a truss, left out where the road needs the room. */
  const bar = (s0: number, y0: number, s1: number, y1: number, t: number, th: number, hh = th) => {
    const n = Math.max(2, Math.ceil(Math.abs(s1 - s0) / 1.5));
    for (let i = 0; i <= n; i++) {
      const y = y0 + ((y1 - y0) * i) / n;
      if (!free(s0 + ((s1 - s0) * i) / n, y - hh / 2, y + hh / 2, t)) return;
    }
    sk.beam(R(s0, y0, t), R(s1, y1, t), th, hh);
  };
  const inner = P / 2 - 0.4;
  const clip = (s: number) => Math.max(-inner, Math.min(inner, s));
  for (let i = from; i < Math.min(to, ts.length); i++) {
    const t = Math.max(-p.T / 2 + 0.5, Math.min(p.T / 2 - 0.5, ts[i]));
    const gone = (s: number) => prof.some((g, j) => Math.min(g.s0, g.s1) < s + 1e-3 && Math.max(g.s0, g.s1) > s - 1e-3 && p.cells[j][Math.min(i, ts.length - 2)] === CELL.GONE && p.cells[j][Math.max(0, i - 1)] === CELL.GONE);
    sk.set(st, sh);
    if (b.roof === 'flat') {
      bar(-inner, b.h - 0.32, inner, b.h - 0.32, t, 0.3, 0.6);
      continue;
    }
    if (b.roof === 'saw') {
      // Rafters under each slope, a deep beam in every valley.
      for (const g of prof) if (!g.face && !gone((g.s0 + g.s1) / 2)) bar(clip(g.s0), g.y0 - 0.16, clip(g.s1), g.y1 - 0.16, t, 0.2);
      for (const g of prof) if (g.face) bar(clip(g.s0 + 0.1), g.y0, clip(g.s0 + 0.1), g.y1 - 0.1, t, 0.14);
      for (const g of prof) if (!g.face) bar(clip(g.s0 + 0.2), b.h - 0.15, clip(g.s1 - 0.1), b.h - 0.15, t, 0.12);
      continue;
    }
    const edges = [-P / 2, ...p.valleys, P / 2];
    for (let k = 0; k + 1 < edges.length; k++) {
      const [a, c] = [clip(edges[k]), clip(edges[k + 1])];
      const m = (edges[k] + edges[k + 1]) / 2;
      const w = c - a;
      const top = (s: number) => {
        // The lantern sits on the truss, which runs on below it.
        const e = Math.min(1, (w / 2 - Math.abs(s - m)) / (w / 2));
        const g = prof.find((v) => !v.face && Math.min(v.s0, v.s1) >= edges[k] - 1e-3 && v.y1 !== v.y0)!;
        return b.roof === 'monitor' ? b.h + ((g.y1 - g.y0) / Math.abs(g.s1 - g.s0)) * (w / 2) * e - 0.16 : roofY(p, s) - 0.16;
      };
      for (const sd of [-1, 1]) {
        const half = sd < 0 ? a : c;
        if (gone(m + sd * w * 0.3) && i > 0 && i < ts.length - 1 && b.seed % 3 !== 0 && i % 2) continue;
        bar(half, top(half) - 0.02, m, top(m), t, 0.2, 0.26);
      }
      const tie = b.h - 0.12;
      bar(a, tie, c, tie, t, 0.18, 0.22);
      const N = Math.max(2, Math.round(w / 5));
      for (let n = 0; n <= N; n++) {
        const s = a + (w * n) / N;
        if (n && n < N && top(s) - tie > 0.5) bar(s, tie, s, top(s), t, 0.1);
        if (n < N) {
          const s2 = a + (w * (n + 1)) / N;
          if (s2 <= m + 0.01 ? top(s2) - tie > 0.5 : top(s) - tie > 0.5) s2 <= m + 0.01 ? bar(s, tie, s2, top(s2), t, 0.09) : bar(s, top(s), s2, tie, t, 0.09);
        }
      }
    }
  }
  // Purlins from truss to truss; over a torn roof they are what is left.
  sk.set(st, shade(sh, 0.85));
  if (b.roof !== 'flat')
    prof.forEach((g, j) => {
      if (g.face) return;
      const n = Math.max(1, Math.round(Math.hypot(g.s1 - g.s0, g.y1 - g.y0) / 2.4));
      for (let k = 0; k < n; k++) {
        const f = (k + 0.5) / n;
        const [s, y] = [g.s0 + (g.s1 - g.s0) * f, g.y0 + (g.y1 - g.y0) * f - 0.07];
        if (Math.abs(s) > inner) continue;
        for (let i = from; i + 1 < ts.length && i < to; i++) {
          const gone = p.cells[j][i] === CELL.GONE;
          if (gone && (j * 5 + i * 3 + k + b.seed) % 3) continue;
          if (free(s, y - 0.1, y + 0.1, (ts[i] + ts[i + 1]) / 2)) sk.beam(R(s, y, Math.max(-p.T / 2 + 0.3, ts[i])), R(s, y, Math.min(p.T / 2 - 0.3, ts[i + 1])), 0.12);
        }
      }
    });
  if (p.crane && !from) crane(q);
}

function crane(q: Pen): void {
  const { p, sk, dec } = q;
  const { b, P, T } = p;
  const y = p.crane;
  const R = (s: number, h: number, t: number) => roofPoint(p, s, h, t);
  const s1 = P / 2 - 1.05;
  sk.set(ST.STEEL, shade(p.style.steel, 0.9));
  for (const sd of [-1, 1]) {
    sk.beam(R(sd * s1, y - 0.75, -T / 2 + 0.45), R(sd * s1, y - 0.75, T / 2 - 0.45), 0.3, 0.6);
    // Brackets that carry the rail beam from the columns.
    for (let i = 1; i < p.ts.length - 1; i++) {
      const [x, , z] = R(sd * (P / 2 - 0.8), 0, p.ts[i]);
      if (inLanes(b, x, z, y - 1.4, y - 0.9, 0.5) || atDoor(b, x, z, y - 1.4, y - 0.9, 3, 0)) continue;
      sk.beam(R(sd * (P / 2 - 0.42), y - 1.15, p.ts[i]), R(sd * (s1 - 0.1), y - 1.15, p.ts[i]), 0.24, 0.3);
    }
    sk.set(ST.STEEL, 0x8a8e92);
    sk.beam(R(sd * s1, y - 0.41, -T / 2 + 0.45), R(sd * s1, y - 0.41, T / 2 - 0.45), 0.1);
    sk.set(ST.STEEL, shade(p.style.steel, 0.9));
  }
  const t = p.craneAt;
  sk.set(ST.STEEL, 0xe0a826);
  for (const o of [-0.8, 0.8]) sk.beam(R(-s1, y - 0.1, t + o), R(s1, y - 0.1, t + o), 0.34, 0.56);
  for (const sd of [-1, 1]) sk.beam(R(sd * s1, y - 0.24, t - 1.5), R(sd * s1, y - 0.24, t + 1.5), 0.4, 0.34);
  const S = PIC.STRIPES;
  dec.light = sk.light;
  dec.set(0, 0xffffff);
  const m = p.across === 'x' ? ([1, 0, 0] as V) : ([0, 0, 1] as V);
  for (const o of [-0.98, 0.98]) {
    const n: V = p.across === 'x' ? [0, 0, Math.sign(o)] : [Math.sign(o), 0, 0];
    dec.poly([R(-2, y - 0.34, t + o), R(2, y - 0.34, t + o), R(2, y + 0.14, t + o), R(-2, y + 0.14, t + o)], n, [[S[0], S[1]], [S[2], S[1]], [S[2], S[3]], [S[0], S[3]]]);
  }
  void m;
  // The trolley off to one side, with a grab or a hook if there is air for it.
  const r = stream(b.seed, 0x5c1);
  const s = (r() < 0.5 ? -1 : 1) * P * (0.16 + 0.14 * r());
  sk.set(ST.STEEL, 0x5a6066);
  const [cx, , cz] = R(s, 0, t);
  sk.box(cx, y + 0.42, cz, 1.9, 0.6, 1.9, 0);
  const [x, z] = [cx, cz];
  const base = isWorks(b) ? levelsOf(b)[levelsOf(b).length - 1].y : 0;
  let low = isWorks(b) ? Math.max(base + HEAD + 0.4, y - 4) : Math.max(2.6, y * 0.42);
  const deck = Math.max(0, ...b.decks.map((k) => (Math.abs(x - k.x) < k.w / 2 + 1.5 && Math.abs(z - k.z) < k.d / 2 + 1.5 ? Math.max(k.y0, k.y1) + 2.6 : 0)));
  low = Math.max(low, deck);
  for (const i of p.inside) if (Math.hypot(i.x - x, i.z - z) < Math.hypot(i.w, i.d) / 2 + 1.4) low = Math.max(low, i.y + i.h + 0.5);
  if (low > y - 2 || inLanes(b, x, z, low - 0.2, y, 1.6)) return;
  sk.set(ST.STEEL, 0x2e3236);
  for (const [a, c] of [[-0.4, -0.3], [0.4, 0.3]]) sk.beam([x + a, y + 0.1, z + c], [x + a * 0.5, low + 1.7, z + c * 0.5], 0.05);
  if (p.style.look === 'steel' && r() < 0.75) {
    // A grab: a head and curved claws.
    sk.set(ST.STEEL, 0x7a5a3a);
    sk.box(x, low + 1.55, z, 0.8, 0.5, 0.8, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * 6.283;
      const C = (rad: number, h: number): V => [x + Math.cos(a) * rad, low + h, z + Math.sin(a) * rad];
      sk.beam(C(0.35, 1.4), C(1.05, 0.9), 0.2);
      sk.beam(C(1.05, 0.9), C(0.8, 0.2), 0.18);
      sk.beam(C(0.8, 0.2), C(0.25, -0.05), 0.12);
    }
  } else {
    sk.set(ST.STEEL, 0xd0a030);
    sk.box(x, low + 1.35, z, 0.5, 0.8, 0.4, 0);
    sk.set(ST.STEEL, 0x3a3e42);
    sk.beam([x, low + 1, z], [x, low + 0.5, z], 0.14);
    sk.beam([x, low + 0.5, z], [x + 0.3, low + 0.4, z], 0.12);
  }
}

/** How far past its driving width a road's broken edge reaches, and which share of its whole width the slab lies over (m). */
export const RIBBON = 0.9;
const COVERED = 0.15;

/** Where the slab along a road through a hall begins, from the road's middle; null where it has none (on ramps and decks, out of the doors). */
export function aisleEdge(b: SiteBuilding, x: number, y: number, z: number, road: number | undefined): number | null {
  if (road === undefined || y > 0.1 || Math.abs(x) > b.w / 2 + 0.02 || Math.abs(z) > b.d / 2 + 0.02) return null;
  return (road + RIBBON) * (1 - 2 * COVERED);
}

/**
 * The road is laid by the stage and ends in crumbs, which under a roof look
 * wrong and glitter in the lamplight. A clean slab with a painted line lies
 * over its edges in halls, so that a marked aisle leads through.
 */
export function drawAisle(q: Pen): void {
  const { p, sk, light } = q;
  const { b } = p;
  if (isWorks(b)) return;
  sk.light = light;
  const r = stream(b.seed, 0x3a77);
  const paint = b.care > 0.4 ? [0xd8b040, 0xe0dccc, 0xd8b040][b.seed % 3] : 0xb09a58;
  for (const l of lanesOf(b)) {
    const rows = laneRows(l.pts, 1.6);
    for (let i = 0; i + 1 < rows.length; i++) {
      const [m, n] = [rows[i], rows[i + 1]];
      // A leg that starts out of doors is cut at the wall.
      const at = (t: number) => ({ x: m.x + (n.x - m.x) * t, y: m.y + (n.y - m.y) * t, z: m.z + (n.z - m.z) * t, nx: m.nx + (n.nx - m.nx) * t, nz: m.nz + (n.nz - m.nz) * t, road: m.road === undefined || n.road === undefined ? undefined : m.road + (n.road - m.road) * t });
      const on = (t: number) => {
        const e = at(t);
        return aisleEdge(b, e.x, e.y, e.z, e.road) !== null;
      };
      let [t0, t1] = [0, 1];
      if (!on(0) && !on(1)) continue;
      for (let k = 0; k < 7 && !(on(0) && on(1)); k++) {
        const t = (t0 + t1) / 2;
        if (on(0) === on(t)) t0 = t;
        else t1 = t;
      }
      const [u, v] = on(0) && on(1) ? [at(0), at(1)] : on(0) ? [at(0), at(t0)] : [at(t1), at(1)];
      const inner = (e: typeof u) => aisleEdge(b, e.x, e.y, e.z, e.road)!;
      const P = (e: typeof u, o: number, y: number): V => [e.x + e.nx * o, e.y + y, e.z + e.nz * o];
      for (const sd of [-1, 1]) {
        const [a, c] = [inner(u), inner(v)];
        // (Past the last of the crumbs, which wander by a quarter of a metre.)
        const wide = 0.52;
        sk.set(ST.CONC, shade(0x9a968a, 0.94 + (i % 2) * 0.05));
        sk.poly([P(u, sd * a, AISLE), P(v, sd * c, AISLE), P(v, sd * c * (1 + wide), AISLE), P(u, sd * a * (1 + wide), AISLE)], [0, 1, 0]);
        // Its edge toward the road, and the line on it, worn away here and there.
        sk.set(ST.CONC, 0x6a675e).poly([P(u, sd * a, 0), P(v, sd * c, 0), P(v, sd * c, AISLE), P(u, sd * a, AISLE)], [-sd * u.nx, 0, -sd * u.nz]);
        if (r() < 0.72 + b.care * 0.28) sk.set(ST.PANEL, shade(paint, 0.85 + r() * 0.2)).poly([P(u, sd * (a + 0.12), AISLE + 0.006), P(v, sd * (c + 0.12), AISLE + 0.006), P(v, sd * (c + 0.28), AISLE + 0.006), P(u, sd * (a + 0.28), AISLE + 0.006)], [0, 1, 0]);
      }
    }
  }
}
const AISLE = 0.062;

// ------------------------------------------------------------------ decks

export function drawDecks(q: Pen, near: boolean): void {
  const { p, sk, light } = q;
  const { b } = p;
  if (!b.decks.length) return;
  const concrete = p.style.look === 'concrete' || p.style.look === 'ruin' || p.style.look === 'modern';
  sk.light = light;
  for (const k of b.decks) {
    const [x0, x1, z0, z1] = [k.x - k.w / 2, k.x + k.w / 2, k.z - k.d / 2, k.z + k.d / 2];
    const t = 0.36;
    const c = (x: number, z: number, o: number): V => [x, (z === z0 ? k.y0 : k.y1) - o, z];
    sk.set(concrete ? ST.CONC : ST.STEEL, concrete ? 0x9a988e : 0x747a7c);
    const n: V = [0, 1, 0];
    // The road is laid 3 cm over it; in a building with floors, its floor.
    if (!isWorks(b)) sk.poly([c(x0, z0, 0), c(x1, z0, 0), c(x1, z1, 0), c(x0, z1, 0)], n);
    if (Math.min(k.y0, k.y1) > 0.4 || Math.abs(k.y1 - k.y0) > 0.5) sk.poly([c(x0, z0, t), c(x1, z0, t), c(x1, z1, t), c(x0, z1, t)], [0, -1, 0]);
    sk.set(ST.STEEL, concrete ? 0x8a8880 : p.style.steel);
    sk.poly([c(x0, z0, t), c(x0, z1, t), c(x0, z1, 0), c(x0, z0, 0)], [-1, 0, 0]);
    sk.poly([c(x1, z0, t), c(x1, z1, t), c(x1, z1, 0), c(x1, z0, 0)], [1, 0, 0]);
    sk.poly([c(x0, z1, t), c(x1, z1, t), c(x1, z1, 0), c(x0, z1, 0)], [0, 0, 1]);
    sk.poly([c(x0, z0, t), c(x1, z0, t), c(x1, z0, 0), c(x0, z0, 0)], [0, 0, -1]);
    if (!near) continue;
    // Beams under it.
    const m = Math.max(1, Math.round(k.d / 3.2));
    for (let i = 0; i <= m; i++) {
      const z = z0 + 0.2 + ((k.d - 0.4) * i) / m;
      const y = k.y0 + ((k.y1 - k.y0) * (z - z0)) / k.d - t - 0.12;
      if (y > 0.6 && ![x0, k.x, x1].some((x) => inLanes(b, x, z, y - 0.12, y + 0.1, 0))) sk.beam([x0 + 0.05, y, z], [x1 - 0.05, y, z], 0.16, 0.24);
    }
  }
  if (!near && !isWorks(b)) return;
  for (const c of deckPosts(p)) {
    sk.set(concrete ? ST.CONC : ST.STEEL, concrete ? 0x98968c : p.style.steel);
    const y = c.y ?? 0;
    sk.box(c.x, (y + c.h) / 2, c.z, c.t, c.h - y, c.t, 12);
    if (!near) continue;
    sk.set(ST.STEEL, 0xe0b428);
    sk.box(c.x, y + 0.7, c.z, c.t + 0.04, 0.9, c.t + 0.04, 12);
  }
  if (!near) return;
  for (const e of deckRails(b)) rail(sk, e.a, e.b);
}

/** Posts, two bars and a yellow toe board from a to b. */
export function rail(sk: Skin, a: V, b: V): void {
  const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const n = Math.max(1, Math.round(L / 2));
  const at = (i: number, h: number): V => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n + h, a[2] + ((b[2] - a[2]) * i) / n];
  sk.set(ST.STEEL, 0xd8aa28);
  for (let i = 0; i <= n; i++) sk.beam(at(i, 0), at(i, 1.1), 0.08);
  for (const h of [1.08, 0.58]) sk.beam(at(0, h), at(n, h), 0.07);
  sk.set(ST.STEEL, 0x5a5e62);
  sk.beam(at(0, 0.14), at(n, 0.14), 0.04, 0.24);
}

// ------------------------------------------------------------------ lamps

export function drawLamps(q: Pen): void {
  const { p, sk, env, light } = q;
  for (const [x, y, z] of p.lamps) {
    sk.light = light;
    sk.set(ST.STEEL, 0x3a4044);
    const top = roofY(p, p.across === 'x' ? x : z);
    if (p.b.look === 'ruin') {
      // On a pole of its own: there may be no roof to hang it from.
      sk.beam([x, 0, z], [x, y + 0.28, z], 0.09);
      sk.box(x, 0.1, z, 0.9, 0.2, 0.9);
    } else sk.beam([x, y + 0.28, z], [x, top + 0.05, z], 0.04);
    sk.set(ST.STEEL, 0x4a6a5e);
    sk.tube([x, y - 0.05, z], [x, y + 0.3, z], 0.46, 0.1, 8);
    if (env.night || env.dull) sk.glow = env.night ? WARM : [1.5, 1.38, 1.4];
    sk.set(ST.PANEL, 0xfff0d0);
    sk.disc([x, y - 0.03, z], [0, -1, 0], [1, 0, 0], 0.4, 8);
    sk.glow = null;
  }
}

// ------------------------------------------------------------------ things on the floor

export type Draw = (q: Pen, i: Item, r: () => number) => void;

const box = (sk: Skin, t: number, hex: number, x: number, y: number, z: number, w: number, h: number, d: number, skip = 8) => sk.set(t, hex).box(x, y, z, w, h, d, skip);

/** A heap: a dome of flat faces, rough all over. */
export function heap(sk: Skin, w: number, h: number, d: number, r: () => number, tile: number, hex: number): void {
  const big = Math.max(w, d) > 7;
  const n = big ? 15 : 9;
  const rows = big ? [[1, 0], [0.87, 0.27], [0.7, 0.53], [0.5, 0.76], [0.27, 0.92], [0, 1]] : [[1, 0], [0.78, 0.42], [0.45, 0.8], [0, 1]];
  const R = rows.length - 1;
  const pts = rows.map(([k, y]) => Array.from({ length: n }, (_, i): V => {
    const a = (i / n) * 6.2832;
    const j = k ? 0.84 + r() * 0.16 : 0;
    return [Math.cos(a) * k * j * (w / 2), y * h * (0.85 + 0.15 * r()) * (k ? 1 : 0.98), Math.sin(a) * k * j * (d / 2)];
  }));
  for (let j = 0; j < R; j++)
    for (let i = 0; i < n; i++) {
      const [a, b, c, e] = [pts[j][i], pts[j][(i + 1) % n], pts[j + 1][(i + 1) % n], j === R - 1 ? pts[R][0] : pts[j + 1][i]];
      const m: V = [a[0] + b[0], h * 0.7, a[2] + b[2]];
      sk.set(tile, shade(hex, 0.8 + r() * 0.35));
      if (j === R - 1) sk.poly([a, b, e], m);
      else {
        sk.poly([a, b, c], m);
        sk.poly([a, c, e], m);
      }
    }
}

/** How each thing of a building is drawn; the yard's goods (siteGoods.ts) use many of them. */
export const DRAW: Record<string, Draw> = {
  furnace({ sk, light }, i, r) {
    const [w, h, d] = [i.w, i.h, i.d];
    box(sk, ST.BRICK, 0x8a5646, 0, h * 0.36, -0.2, w, h * 0.72, d - 0.4);
    box(sk, ST.STEEL, 0x4a4e50, 0, h * 0.75, -0.2, w + 0.1, 0.3, d - 0.3);
    for (const x of [-w / 2, -w / 6, w / 6, w / 2]) box(sk, ST.STEEL, 0x55595c, x * 0.98, h * 0.37, d / 2 - 0.35, 0.22, h * 0.74, 0.2);
    // Two mouths with the fire showing.
    for (const x of [-w / 3, w / 3]) {
      sk.glow = HOT;
      sk.set(ST.RUBBLE, 0xffc070);
      sk.poly([[x - 0.55, 0.7, d / 2 - 0.38], [x + 0.55, 0.7, d / 2 - 0.38], [x + 0.55, 1.9, d / 2 - 0.38], [x - 0.55, 1.9, d / 2 - 0.38]], [0, 0, 1]);
      sk.glow = null;
      box(sk, ST.STEEL, 0x3a3634, x, 2.3 + r() * 0.3, d / 2 - 0.26, 1.4, 0.8, 0.14, 0);
      box(sk, ST.STEEL, 0x5a5450, x, 0.6, d / 2 - 0.2, 1.5, 0.16, 0.5, 0);
    }
    sk.set(ST.STEEL, 0x6a5a50);
    sk.tube([0, h * 0.72, -0.4], [0, h, -0.4], 0.62, 0.5, 9);
    void light;
  },
  ladle({ sk }, i) {
    const k = i.h / 3.6;
    // On a stand, brimful.
    for (const x of [-1.25, 1.25]) {
      box(sk, ST.STEEL, 0x5a5e58, x * k, 0.75 * k, 0, 0.24, 1.5 * k, 1.7 * k);
      box(sk, ST.STEEL, 0x3e4244, x * k, 1.65 * k, 0, 0.4, 0.4, 0.5, 0);
    }
    sk.set(ST.STEEL, 0x6e4c38);
    sk.turned(0, 0, [[0.7 * k, 0.6 * k], [1.02 * k, 0.75 * k], [1.2 * k, 2.95 * k], [1.32 * k, 3.02 * k], [1.32 * k, 3.2 * k]], 12);
    sk.set(ST.STEEL, 0x4a3a30);
    sk.turned(0, 0, [[1.32 * k, 3.2 * k], [1.1 * k, 3.2 * k], [1.08 * k, 2.95 * k]], 12);
    sk.glow = HOT;
    sk.set(ST.RUBBLE, 0xffc878);
    sk.disc([0, 2.98 * k, 0], [0, 1, 0], [1, 0, 0], 1.1 * k, 12);
    sk.glow = null;
  },
  mill({ sk }, i) {
    const [w, h, d] = [i.w, i.h, i.d];
    for (const x of [-w * 0.18, w * 0.18]) {
      box(sk, ST.STEEL, 0x4f7a68, x, h / 2, 0, 0.5, h, d * 0.8);
      sk.set(ST.STEEL, 0x8a9094);
      for (const y of [0.85, 1.45]) sk.tube([x - 0.02, y, 0], [x + (x < 0 ? w * 0.34 : -w * 0.34), y, 0], 0.27, 0.27, 9);
    }
    box(sk, ST.STEEL, 0x3e6456, 0, h - 0.2, 0, w * 0.46, 0.4, d * 0.86, 0);
    box(sk, ST.STEEL, 0x54585a, 0, 0.42, 0, w, 0.5, d * 0.5);
    sk.glow = [2.6, 1.05, 0.3];
    box(sk, ST.STEEL, 0xffb060, 0, 1.15, 0, w * 0.98, 0.14, 0.7, 0);
    sk.glow = null;
  },
  coils({ sk }, i, r) {
    const R = i.h / 2 - 0.12;
    for (let k = 0; k < 2; k++) {
      const x = (k - 0.5) * (R * 2 + 0.25);
      const s = 0.8 + r() * 0.2;
      sk.set(ST.SEAM, shade(pick([0x9aa4aa, 0x8a7a6a, 0xa8aeb0], r()), 1));
      sk.tube([x, R * s, -i.d / 2 + 0.2], [x, R * s, i.d / 2 - 0.2], R * s, R * s, 14);
      for (const sd of [-1, 1]) {
        sk.set(ST.STEEL, 0x7e868a);
        sk.disc([x, R * s, sd * (i.d / 2 - 0.2)], [0, 0, sd], [1, 0, 0], R * s, 14);
        sk.set(ST.STEEL, 0x1e2022);
        sk.disc([x, R * s, sd * (i.d / 2 - 0.19)], [0, 0, sd], [1, 0, 0], R * 0.4, 10);
      }
    }
    box(sk, ST.WOOD, 0x7a6248, 0, 0.06, 0, i.w, 0.12, i.d * 0.7);
  },
  plates({ sk }, i, r) {
    for (let k = 0; k < 5; k++) box(sk, ST.STEEL, shade(0x7a746c, 0.8 + r() * 0.4), (r() - 0.5) * 0.3, 0.12 + k * 0.18, (r() - 0.5) * 0.2, i.w - 0.4, 0.13, i.d - 0.3, 0);
  },
  pipes({ sk }, i, r) {
    // A rack with tubes and bars.
    sk.set(ST.STEEL, 0x4a6a8a);
    for (const x of [-i.w * 0.38, i.w * 0.38]) {
      sk.box(x, i.h / 2, -i.d * 0.36, 0.16, i.h, 0.16);
      for (const y of [0.5, 1.3, 2.1]) sk.box(x, y, 0, 0.12, 0.1, i.d * 0.85, 0);
    }
    for (const y of [0.5, 1.3, 2.1])
      for (let k = 0; k < 4; k++) {
        if (r() < 0.2) continue;
        const R = 0.09 + r() * 0.05;
        const z = -i.d * 0.24 + k * i.d * 0.18;
        sk.set(ST.STEEL, pick([0x8a8e90, 0x8a5a3e, 0xa07848, 0x6a7a84], r()));
        sk.tube([-i.w / 2 + r() * 0.3, y + 0.05 + R, z], [i.w / 2 - r() * 0.3, y + 0.05 + R, z], R, R, 6, 3);
      }
  },
  tub({ sk }, i, r) {
    // A slag tub on its feet.
    const hex = pick([0x7a4a30, 0x5a6a5e, 0x86603c], r());
    const [a, h] = [i.w / 2, i.h];
    sk.set(ST.STEEL, hex);
    const c = (k: number, y: number): V[] => [[-a * k, y, -i.d / 2 * k], [a * k, y, -i.d / 2 * k], [a * k, y, i.d / 2 * k], [-a * k, y, i.d / 2 * k]];
    const [lo, hi] = [c(0.66, 0.3), c(0.98, h * 0.92)];
    for (let k = 0; k < 4; k++) {
      const n: V = [[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]][k] as V;
      sk.poly([lo[k], lo[(k + 1) % 4], hi[(k + 1) % 4], hi[k]], n);
      sk.poly([lo[k], lo[(k + 1) % 4], hi[(k + 1) % 4], hi[k]], [-n[0], -n[1], -n[2]]);
      sk.beam(hi[k], hi[(k + 1) % 4], 0.14);
    }
    for (const x of [-a * 0.5, a * 0.5]) box(sk, ST.STEEL, shade(hex, 0.7), x, 0.16, 0, 0.24, 0.32, i.d * 0.6);
    heap(sk.set(ST.RUBBLE, 0x7a6e64), i.w * 0.84, h * 0.98, i.d * 0.84, r, ST.RUBBLE, 0x80705f);
  },
  heap(q, i, r) {
    const { sk } = q;
    heap(sk, i.w, i.h * 0.86, i.d, r, ST.RUBBLE, pick([0x8a6248, 0x7a6e66, 0x8e7a60], r()));
    // Bits sticking out of it.
    for (let k = 0; k < 16; k++) {
      const a = r() * 6.28;
      const f = 0.25 + r() * 0.55;
      const y = i.h * 0.84 * (1 - f * f) * 0.95;
      const c: V = [Math.cos(a) * f * i.w * 0.42, y, Math.sin(a) * f * i.d * 0.42];
      sk.set(ST.STEEL, pick([0x9a5a38, 0x5f7f98, 0x8a8e90, 0xb08a3a, 0x6e4634, 0x5a7a5a], r()));
      const l = 0.35 + r() * 0.5;
      sk.beam([c[0] - Math.cos(a * 3) * l, c[1] + 0.02, c[2] - Math.sin(a * 3) * l], [c[0] + Math.cos(a * 3) * l, c[1] + 0.12 + r() * 0.3, c[2] + Math.sin(a * 3) * l], 0.07 + r() * 0.1, 0.06 + r() * 0.36);
    }
  },
  cabinet({ sk, dec }, i, r) {
    const hex = pick([0x7e8c88, 0x8a9094, 0x6a8a7c], r());
    box(sk, ST.PANEL, hex, 0, i.h / 2, 0, i.w, i.h, i.d);
    sk.set(ST.STEEL, 0x34383a);
    for (let k = 1; k < 3; k++) sk.box(-i.w / 2 + (i.w * k) / 3, i.h / 2, i.d / 2, 0.05, i.h * 0.94, 0.04);
    sk.glow = [1.2, 1.2, 1.1];
    for (let k = 0; k < 3; k++) box(sk, ST.PANEL, pick([0xff6040, 0x60ff80, 0xffd060], r()), -i.w / 3 + (k * i.w) / 3, i.h * 0.76, i.d / 2 + 0.02, 0.14, 0.1, 0.05, 0);
    sk.glow = null;
    dec.set(0, 0xffffff);
    dec.picture([-0.35, i.h * 0.38, i.d / 2 + 0.04], [0.6, 0, 0], [0, 0.6, 0], [0, 0, 1], PIC.DANGER);
  },
  drums({ sk }, i, r) {
    const n = i.w > 2 ? 5 : 1;
    for (let k = 0; k < n; k++) {
      const [x, y, z] = n === 1 ? [0, 0, 0] : k < 4 ? [(-0.75 + (k % 2) * 0.62) * (k > 1 ? 1 : 1) + (k > 1 ? 0.95 : 0), 0, (k % 2 ? 0.32 : -0.32)] : [-0.42, 0.9, 0];
      sk.set(ST.STEEL, pick([0x3f6a9a, 0xb04a34, 0x8a8a5a, 0x3f7a58, 0xc89a34], r()));
      sk.tube([x, y, z], [x, y + 0.88, z], 0.29, 0.29, 8, 1);
      sk.hex = shade(sk.hex, 0.75);
      for (const h of [0.3, 0.6]) sk.tube([x, y + h - 0.025, z], [x, y + h + 0.025, z], 0.31, 0.31, 8);
    }
  },
  crates({ sk }, i, r) {
    if (i.w < 1.6) {
      box(sk, ST.WOOD, 0xa8865c, 0, 0.5, 0, 1, 1, 1);
      return;
    }
    box(sk, ST.WOOD, 0x9a7a54, -i.w * 0.22, 0.55, 0, 1.2, 1.1, 1.2);
    box(sk, ST.WOOD, 0xa8865c, i.w * 0.26, 0.45, 0.1, 0.95, 0.9, 1);
    if (r() < 0.8) box(sk, ST.WOOD, 0x8a6a48, -i.w * 0.2, 1.52, 0.05, 0.9, 0.85, 0.9);
  },
  pallets({ sk }, i, r) {
    for (const x of [-0.8, 0.8]) {
      const n = 1 + Math.floor(r() * 2);
      for (let k = 0; k < n; k++) {
        box(sk, ST.WOOD, 0xa08058, x, 0.08 + k * 0.78, 0, 1.2, 0.14, 1);
        box(sk, pick([ST.WOOD, ST.PANEL, ST.PANEL], r()), pick([0xc8a878, 0xd8dcd8, 0x7aa0b8, 0xb89058], r()), x, 0.46 + k * 0.78, 0, 1.1, 0.6, 0.94);
      }
    }
  },
  container({ sk, dec }, i, r) {
    const hex = pick([0xa84a34, 0x3f6f94, 0x4f8262, 0xc08a34], r());
    box(sk, ST.SHEET, hex, 0, i.h / 2 + 0.05, 0, i.w, i.h - 0.1, i.d);
    sk.set(ST.STEEL, shade(hex, 0.7));
    for (const x of [-i.w / 2, i.w / 2]) for (const z of [-i.d / 2, i.d / 2]) sk.box(x * 0.99, i.h / 2, z * 0.98, 0.16, i.h, 0.16);
    dec.set(0, 0xffffff);
    dec.picture([-1.6, i.h * 0.55, i.d / 2 + 0.03], [3.2, 0, 0], [0, 0.4, 0], [0, 0, 1], [0, 1 - 639 / 1024, 0.499, 1 - 577 / 1024]);
  },
  lathe({ sk }, i, r) {
    const hex = pick(PAINTS, r());
    for (const x of [-i.w * 0.36, i.w * 0.36]) box(sk, ST.STEEL, shade(hex, 0.8), x, 0.4, 0, 0.6, 0.8, 0.8);
    box(sk, ST.STEEL, hex, 0, 0.88, 0, i.w * 0.94, 0.26, 0.7, 0);
    box(sk, ST.STEEL, hex, -i.w * 0.34, 1.3, 0, 0.9, 0.7, 0.72);
    sk.set(ST.STEEL, 0xa8aeb0);
    sk.tube([-i.w * 0.2, 1.3, 0], [i.w * 0.36, 1.3, 0], 0.12, 0.12, 7);
    sk.tube([-i.w * 0.21, 1.3, 0], [-i.w * 0.15, 1.3, 0], 0.32, 0.32, 9, 3);
    box(sk, ST.STEEL, shade(hex, 1.1), i.w * 0.38, 1.22, 0, 0.4, 0.5, 0.5);
    box(sk, ST.STEEL, 0x4a4e50, 0.1, 1.08, 0.12, 0.4, 0.3, 0.7, 0);
  },
  press({ sk }, i, r) {
    const hex = pick(PAINTS, r());
    const [w, h, d] = [i.w, i.h, i.d];
    box(sk, ST.STEEL, shade(hex, 0.8), 0, 0.45, 0, w, 0.9, d * 0.9);
    for (const x of [-w * 0.4, w * 0.4]) box(sk, ST.STEEL, hex, x, h * 0.5, 0, 0.36, h * 0.9, d * 0.55);
    box(sk, ST.STEEL, hex, 0, h * 0.86, 0, w, h * 0.24, d * 0.7, 0);
    box(sk, ST.STEEL, 0x8a9094, 0, h * 0.6, 0, w * 0.36, h * 0.32, d * 0.34, 0);
    sk.set(ST.STEEL, shade(hex, 0.7));
    sk.tube([w * 0.52, h * 0.82, 0], [w * 0.66, h * 0.82, 0], 0.62, 0.62, 12, 3);
  },
  boiler({ sk }, i) {
    const R = i.d * 0.42;
    const y = R + 0.45;
    sk.set(ST.SEAM, 0x7a4a38);
    sk.tube([-i.w / 2 + 0.2, y, 0], [i.w / 2 - 0.2, y, 0], R, R, 14);
    sk.set(ST.STEEL, 0x3e3a38);
    for (const sd of [-1, 1]) sk.disc([sd * (i.w / 2 - 0.2), y, 0], [sd, 0, 0], [0, 0, 1], R, 14);
    for (const x of [-i.w * 0.3, 0, i.w * 0.3]) sk.tube([x - 0.06, y, 0], [x + 0.06, y, 0], R + 0.04, R + 0.04, 14);
    for (const x of [-i.w * 0.3, i.w * 0.3]) box(sk, ST.BRICK, 0x9a5a46, x, 0.4, 0, 0.7, 0.8, i.d * 0.8);
    sk.set(ST.STEEL, 0x8a6a3a);
    sk.tube([i.w * 0.16, y + R * 0.9, 0], [i.w * 0.16, i.h, 0], 0.2, 0.2, 8, 1);
  },
  flywheel({ sk }, i, r) {
    const R = i.h * 0.44;
    const hex = pick([0x8a3a30, 0x3f6a58, 0x44546a], r());
    sk.set(ST.STEEL, hex);
    for (const [r0, r1] of [[R, R - 0.22]]) {
      sk.tube([-0.16 - i.w * 0.18, i.h * 0.5, 0], [0.16 - i.w * 0.18, i.h * 0.5, 0], r0, r0, 18);
      for (const sd of [-1, 1]) for (let k = 0; k < 18; k++) {
        const [a, b] = [(k / 18) * 6.2832, ((k + 1) / 18) * 6.2832];
        const P = (q: number, e: number): V => [-i.w * 0.18 + sd * 0.16, i.h * 0.5 + Math.sin(q) * e, Math.cos(q) * e];
        sk.poly([P(a, r1), P(b, r1), P(b, r0), P(a, r0)], [sd, 0, 0]);
      }
    }
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * 6.2832;
      sk.beam([-i.w * 0.18, i.h * 0.5, 0], [-i.w * 0.18, i.h * 0.5 + Math.sin(a) * (R - 0.15), Math.cos(a) * (R - 0.15)], 0.12);
    }
    sk.set(ST.STEEL, 0xa8a8a0);
    sk.tube([-i.w * 0.36, i.h * 0.5, 0], [i.w * 0.1, i.h * 0.5, 0], 0.16, 0.16, 8, 3);
    box(sk, ST.BRICK, 0x8e5444, -i.w * 0.34, i.h * 0.23, 0, 0.4, i.h * 0.46, 0.9);
    box(sk, ST.STEEL, shade(hex, 0.9), i.w * 0.24, 0.9, 0, i.w * 0.5, 0.9, 0.9, 0);
    box(sk, ST.BRICK, 0x8e5444, i.w * 0.24, 0.24, 0, i.w * 0.5, 0.48, 1.1);
  },
  hopper({ sk }, i) {
    const [a, h, d] = [i.w / 2, i.h, i.d / 2];
    sk.set(ST.STEEL, 0x7e8488);
    for (const x of [-a + 0.15, a - 0.15]) for (const z of [-d + 0.15, d - 0.15]) sk.box(x, h * 0.3, z, 0.2, h * 0.6, 0.2);
    sk.set(ST.SEAM, 0x9aa0a0);
    sk.box(0, h * 0.76, 0, i.w * 0.96, h * 0.46, i.d * 0.96);
    const c = (k: number, y: number): V[] => [[-a * k, y, -d * k], [a * k, y, -d * k], [a * k, y, d * k], [-a * k, y, d * k]];
    const [lo, hi] = [c(0.2, h * 0.28), c(0.96, h * 0.53)];
    for (let k = 0; k < 4; k++) sk.poly([lo[k], lo[(k + 1) % 4], hi[(k + 1) % 4], hi[k]], [[0, -0.5, -1], [1, -0.5, 0], [0, -0.5, 1], [-1, -0.5, 0]][k] as V);
    sk.set(ST.STEEL, 0x55595c);
    sk.box(0, h * 0.24, 0, 0.9, 0.5, 0.9, 0);
  },
  racks({ sk }, i, r) {
    sk.set(ST.STEEL, 0x2f5f9a);
    const n = Math.max(2, Math.round(i.w / 2.8));
    for (let k = 0; k <= n; k++) for (const z of [-0.5, 0.5]) sk.box((k / n - 0.5) * (i.w - 0.1), i.h / 2, z * (i.d - 0.12), 0.1, i.h, 0.1);
    const rows = Math.round(i.h / 1.5);
    for (let y = 0; y < rows; y++) {
      const h = 0.15 + y * 1.5;
      sk.set(ST.STEEL, 0xe07828);
      if (y) for (const z of [-0.5, 0.5]) sk.box(0, h, z * (i.d - 0.12), i.w, 0.14, 0.06, 0);
      for (let k = 0; k < n * 2; k++) {
        if (r() < 0.18) continue;
        box(sk, r() < 0.6 ? ST.WOOD : ST.PANEL, pick([0xc8a070, 0xb88a5a, 0xd8d8d0, 0x88a8b8], r()), ((k + 0.5) / (n * 2) - 0.5) * (i.w - 0.3), h + 0.5, 0, i.w / (n * 2) - 0.28, 0.75 + r() * 0.25, i.d * 0.8);
      }
    }
  },
  robot({ sk }, i, r) {
    // An arm in a fenced cell.
    sk.set(ST.STEEL, 0xe08a20);
    sk.tube([0, 0, 0], [0, 0.7, 0], 0.5, 0.42, 10, 1);
    const a = (r() - 0.5) * 1.6;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    sk.beam([0, 0.7, 0], [c * 0.5, 1.95, s * 0.5], 0.36);
    sk.beam([c * 0.5, 1.95, s * 0.5], [c * 1.3, 1.75, s * 1.3], 0.28);
    sk.set(ST.STEEL, 0x3a3e42);
    sk.beam([c * 1.3, 1.75, s * 1.3], [c * 1.35, 1.2, s * 1.35], 0.18);
    sk.set(ST.STEEL, 0xe0c030);
    for (const x of [-1, 0, 1]) for (const z of [-1, 1]) sk.box(x * (i.w / 2 - 0.06), 0.9, z * (i.d / 2 - 0.06), 0.08, 1.8, 0.08);
    for (const y of [0.5, 1.1, 1.7]) for (const z of [-1, 1]) sk.box(0, y, z * (i.d / 2 - 0.06), i.w, 0.05, 0.04, 0);
  },
  conveyor({ sk }, i, r) {
    sk.set(ST.STEEL, 0x5a6470);
    for (const x of [-0.4, 0, 0.4]) for (const z of [-0.4, 0.4]) sk.box(x * i.w, 0.4, z * i.d * 0.8, 0.1, 0.8, 0.1);
    for (const z of [-1, 1]) sk.box(0, 0.86, z * i.d * 0.36, i.w, 0.16, 0.08, 0);
    box(sk, ST.STEEL, 0x2c3034, 0, 0.88, 0, i.w, 0.06, i.d * 0.66, 0);
    for (let k = 0; k < 4; k++) box(sk, ST.WOOD, pick([0xc8a070, 0xd8d8d0], r()), (k / 4 - 0.38) * i.w, 1.16, 0, 0.6, 0.5, 0.6);
  },
  rubble({ sk }, i, r) {
    heap(sk, i.w, i.h * 0.8, i.d, r, ST.RUBBLE, 0x9a7a68);
    for (let k = 0; k < 9; k++) {
      const a = r() * 6.28;
      const f = 0.3 + r() * 0.62;
      const c: V = [Math.cos(a) * f * i.w * 0.44, i.h * 0.76 * (1 - f * f), Math.sin(a) * f * i.d * 0.44];
      sk.set(r() < 0.6 ? ST.BRICK : ST.CONC, pick([0xa05a44, 0x9a948a, 0x8a4c3c], r()));
      sk.beam([c[0] - 0.3, c[1], c[2]], [c[0] + 0.25, c[1] + 0.25, c[2] + 0.3 * (r() - 0.5)], 0.3 + r() * 0.3, 0.2);
    }
  },
  slab({ sk }, i, r) {
    // A roof slab that came down on one edge.
    sk.set(ST.CONC, 0x9a988e);
    const [a, d] = [i.w / 2, i.d / 2];
    const y = (x: number) => 0.12 + ((x + a) / i.w) * (i.h - 0.4);
    const c = (x: number, z: number, o: number): V => [x, y(x) + o, z];
    sk.poly([c(-a, -d, 0.22), c(a, -d, 0.22), c(a, d, 0.22), c(-a, d, 0.22)], [0, 1, 0]);
    sk.poly([c(-a, -d, 0), c(a, -d, 0), c(a, d, 0), c(-a, d, 0)], [0, -1, 0]);
    for (const [z, n] of [[-d, -1], [d, 1]]) sk.poly([c(-a, z, 0), c(a, z, 0), c(a, z, 0.22), c(-a, z, 0.22)], [0, 0, n]);
    sk.poly([c(a, -d, 0), c(a, d, 0), c(a, d, 0.22), c(a, -d, 0.22)], [1, 0, 0]);
    sk.set(ST.STEEL, 0x7a4a34);
    for (let k = 0; k < 4; k++) sk.beam([a - 0.1, y(a) + 0.1, -d + 0.4 + k * 0.5], [a + 0.35 * r(), y(a) + 0.1 + r() * 0.3, -d + 0.4 + k * 0.5], 0.05);
    heap(sk, i.w * 0.5, i.h * 0.62, i.d * 0.8, r, ST.RUBBLE, 0x8e8478);
  },
  puddle({ dec, light }, i) {
    dec.light = light;
    dec.set(0, 0xc8d8e4);
    const R = PIC.PUDDLE;
    dec.poly([[-i.w / 2, 0.035, i.d / 2], [i.w / 2, 0.035, i.d / 2], [i.w / 2, 0.035, -i.d / 2], [-i.w / 2, 0.035, -i.d / 2]], [0, 1, 0], [[R[0], R[1]], [R[2], R[1]], [R[2], R[3]], [R[0], R[3]]]);
  },
  weeds({ dec }, i, r) {
    dec.set(0, 0xffffff);
    const h = i.h * (0.7 + r() * 0.6);
    for (const a of [0, 1]) dec.picture(a ? [0, -0.03, -i.w * 0.45] : [-i.w / 2, -0.03, 0], a ? [0, 0, i.w * 0.9] : [i.w, 0, 0], [0, h, 0], a ? [1, 0, 0] : [0, 0, 1], r() < 0.6 ? PIC.WEEDS : PIC.REEDS);
  },
  birch(q, i) {
    cards(q, i.h, i.h * 0.5, q.env.bare ? PIC.BARE : PIC.BIRCH);
  },
  tree(q, i) {
    cards(q, i.h, i.h, PIC.TREE);
  },
  // ---------------------------------------------------------------- outside
  annex({ p, sk, env }, i) {
    // A lean-to with its own small roof against the wall.
    const { style } = p;
    const [w, h, d] = [i.w, i.h, i.d];
    const [t, hex] = style.look === 'steel' ? [ST.BRICK, 0x9a5a46] : [style.wallTile, shade(style.wall, 0.93)];
    const low = h * 0.7;
    const [a, z0, z1] = [w / 2, -d / 2, d / 2];
    sk.set(t, hex);
    sk.poly([[-a, -0.6, z1], [a, -0.6, z1], [a, low, z1], [-a, low, z1]], [0, 0, 1]);
    for (const sd of [-1, 1]) sk.poly([[sd * a, -0.6, z0], [sd * a, -0.6, z1], [sd * a, low, z1], [sd * a, h, z0]], [sd, 0, 0]);
    sk.set(env.snow ? ST.CONC : style.roofTile, env.snow ? 0xf2f6fa : style.roof);
    const s = (h - low) / d;
    const top: V[] = [[-a - 0.25, low - 0.3 * s + 0.12, z1 + 0.3], [a + 0.25, low - 0.3 * s + 0.12, z1 + 0.3], [a + 0.25, h + 0.12, z0], [-a - 0.25, h + 0.12, z0]];
    sk.poly(top, [0, 1, 0.2]);
    sk.poly(top.map((v) => [v[0], v[1] - 0.14, v[2]]), [0, -1, -0.2]);
    sk.set(ST.STEEL, style.trim);
    sk.poly([top[0], top[1], [top[1][0], top[1][1] - 0.14, top[1][2]], [top[0][0], top[0][1] - 0.14, top[0][2]]], [0, 0, 1]);
    for (const e of [[top[0], top[3], -1], [top[1], top[2], 1]] as [V, V, number][]) sk.poly([e[0], e[1], [e[1][0], e[1][1] - 0.14, e[1][2]], [e[0][0], e[0][1] - 0.14, e[0][2]]], [e[2], 0, 0]);
    const n = Math.max(1, Math.round(w / 4));
    for (let k = 0; k < n; k++) {
      const x = -a + (w * (k + 0.5)) / n;
      if (k === Math.floor(n / 2)) {
        box(sk, ST.STEEL, shade(style.door, 0.7), x, 1.12, z1, 1.5, 2.3, 0.12);
        box(sk, ST.SHEET, style.door, x, 1.08, z1 + 0.05, 1.26, 2.1, 0.08);
      } else {
        box(sk, ST.CONC, style.trim, x, 1.72, z1, 2.1, 1.4, 0.1, 0);
        sk.set(ST.WORKS, 0xffffff);
        const u = k * 3 + (i.seed % 50);
        sk.poly([[x - 0.95, 1.12, z1 + 0.07], [x + 0.95, 1.12, z1 + 0.07], [x + 0.95, 2.32, z1 + 0.07], [x - 0.95, 2.32, z1 + 0.07]], [0, 0, 1], [[u, 0], [u + 0.5, 0], [u + 0.5, 0.4], [u, 0.4]]);
      }
    }
  },
  dock({ p, sk, dec, env }, i) {
    // Loading bays: a platform with buffers, shutters behind it, a roof over it on brackets.
    const n = Math.round((i.w - 0.8) / 4.2);
    const [z0, z1] = [-i.d / 2, i.d / 2];
    box(sk, ST.CONC, 0x9c9a92, 0, 0.32, 0, i.w, 1.36, i.d);
    dec.set(0, 0xffffff);
    const S = PIC.STRIPES;
    for (let k = 0; k < n; k++) {
      const x = -i.w / 2 + 0.4 + 4.2 * (k + 0.5);
      box(sk, ST.STEEL, p.style.steel, x, 2.55, z0 + 0.06, 3.3, 3.2, 0.12);
      box(sk, ST.SHUTTER, k % 2 ? p.style.door : p.style.accent, x, 2.48, z0 + 0.1, 2.9, 2.96, 0.1);
      for (const sd of [-1, 1]) box(sk, ST.STEEL, 0x26282a, x + sd * 1.1, 0.72, z1 + 0.06, 0.3, 0.5, 0.14, 0);
      dec.poly([[x - 1.45, 0.72, z1 + 0.02], [x + 1.45, 0.72, z1 + 0.02], [x + 1.45, 0.98, z1 + 0.02], [x - 1.45, 0.98, z1 + 0.02]], [0, 0, 1], [[S[0], S[1]], [S[2], S[1]], [S[2], S[3]], [S[0], S[3]]]);
    }
    const y = i.h - 0.35;
    box(sk, env.snow ? ST.CONC : ST.SHEET, env.snow ? 0xf2f6fa : p.style.accent, 0, y, 0.35, i.w, 0.22, i.d + 0.5, 0);
    sk.set(ST.STEEL, p.style.steel);
    for (let k = 0; k <= n; k++) {
      const x = -i.w / 2 + 0.4 + 4.2 * k;
      sk.beam([x, y - 1.3, z0 + 0.05], [x, y - 0.12, z1], 0.12);
    }
    // A few steps at one end stay inside the platform's width.
    for (let k = 0; k < 4; k++) box(sk, ST.CONC, 0x8a8880, i.w / 2 - 0.5, 0.8 - k * 0.25, z1 + 0.14 + k * 0.28, 0.9, 0.25, 0.28, 0);
  },
  stairs({ p, sk }, i) {
    // A steel stair in zigzag up the wall.
    const n = Math.max(1, Math.floor(i.h / 2.8));
    const [a, d] = [i.w / 2 - 0.7, i.d];
    const H = i.h / n;
    sk.set(ST.STEEL, p.style.steel);
    for (const x of [-i.w / 2 + 0.1, i.w / 2 - 0.1]) for (const z of [-d / 2 + 0.1, d / 2 - 0.1]) sk.box(x, i.h / 2, z, 0.12, i.h, 0.12);
    for (let k = 0; k < n; k++) {
      const sd = k % 2 ? -1 : 1;
      const [y0, y1] = [k * H, (k + 1) * H];
      for (const z of [-0.45, 0.45]) sk.beam([-sd * a, y0 + 0.1, z], [sd * a, y1 - 0.05, z], 0.08, 0.26);
      const m = 9;
      for (let q = 1; q < m; q++) sk.box(-sd * a + (sd * 2 * a * q) / m, y0 + (H * q) / m, 0, 0.3, 0.05, 0.9, 0);
      sk.box(sd * (a + 0.32), y1 - 0.05, 0, 0.8, 0.1, d - 0.1, 0);
      sk.beam([-sd * a, y0 + 1.1, d / 2 - 0.12], [sd * a, y1 + 0.95, d / 2 - 0.12], 0.06);
      sk.beam([sd * (a - 0.1), y1 + 0.95, d / 2 - 0.12], [sd * (a + 0.6), y1 + 0.95, d / 2 - 0.12], 0.06);
    }
  },
  duct({ p, sk, smoke }, i, r) {
    // A round duct up the wall and over the eave, with a hood.
    sk.set(ST.SEAM, pick([0xb0b6b8, 0xc89a3a, 0x9a6a50], r()));
    const R = 0.42 + r() * 0.16;
    const z = -i.d / 2 + R + 0.12;
    box(sk, ST.STEEL, p.style.steel, 0, 0.55, z, 1.2, 1.1, 1);
    sk.set(ST.SEAM, 0xb0b6b8);
    sk.tube([0, 1.1, z], [0, i.h, z], R, R, 9);
    sk.set(ST.STEEL, 0x6a7074);
    for (let y = 2.4; y < i.h - 1; y += 2.6) sk.tube([0, y, z], [0, y + 0.14, z], R + 0.07, R + 0.07, 9);
    sk.tube([0, i.h - 0.1, z], [0, i.h + 0.45, z], R + 0.34, 0.12, 9, 2);
    void smoke;
  },
  bridge({ sk }, i, r) {
    // Pipes from the wall to a lattice post out in the yard.
    const y = i.h - 0.9;
    const [z0, z1] = [-i.d / 2 - 0.3, i.d / 2 - 0.4];
    const hex = pick([0xd8aa28, 0x6a7a84, 0x9a5a40], r());
    sk.set(ST.STEEL, hex);
    for (const x of [-0.85, 0.85]) {
      sk.beam([x, y - 0.55, z0], [x, y - 0.55, z1], 0.12);
      sk.beam([x, y + 0.75, z0], [x, y + 0.75, z1], 0.12);
      const n = Math.round(i.d / 1.6);
      for (let k = 0; k < n; k++) sk.beam([x, k % 2 ? y - 0.55 : y + 0.75, z0 + ((z1 - z0) * k) / n], [x, k % 2 ? y + 0.75 : y - 0.55, z0 + ((z1 - z0) * (k + 1)) / n], 0.07);
    }
    lattice(sk, 0, i.d / 2 - 0.9, 1.7, 1.2, y - 0.6);
    for (const [x, R, c] of [[-0.42, 0.3, 0xb8bec0], [0.32, 0.38, 0xa86a4a], [0.0, 0.14, 0x6a7a84]] as const) {
      sk.set(ST.SEAM, c);
      const h = R < 0.2 ? y + 0.5 : y - 0.5 + R;
      sk.tube([x, h, z0], [x, h, z1 - 0.2], R, R, 8);
      // Down into the ground at the far post.
      sk.tube([x, h + R * 0.4, z1 - 0.25], [x, -0.2, z1 - 0.25], R, R, 8, 2);
    }
  },
  canopy({ p, sk, env }, i) {
    box(sk, env.snow ? ST.CONC : ST.PANEL, env.snow ? 0xf2f6fa : p.style.accent, 0, i.h - 0.16, 0, i.w, 0.32, i.d, 0);
    sk.set(ST.STEEL, 0xd8dcdc);
    for (const x of [-1, 1]) sk.tube([x * (i.w / 2 - 0.3), -0.2, i.d / 2 - 0.3], [x * (i.w / 2 - 0.3), i.h - 0.3, i.d / 2 - 0.3], 0.11, 0.11, 8);
    sk.set(ST.CURTAIN, 0xffffff);
    const u = i.seed % 40;
    const z = -i.d / 2 + 0.04;
    sk.poly([[-i.w / 2 + 0.5, 0, z], [i.w / 2 - 0.5, 0, z], [i.w / 2 - 0.5, i.h - 0.32, z], [-i.w / 2 + 0.5, i.h - 0.32, z]], [0, 0, 1], [[u, 0], [u + 2, 0], [u + 2, 1], [u, 1]]);
  },
  cyclone({ p, sk }, i) {
    sk.set(ST.STEEL, p.style.steel);
    const h = i.h;
    for (const x of [-1.6, 1.6]) for (const z of [-0.9, 0.9]) sk.box(x, h * 0.3, z, 0.18, h * 0.6, 0.18);
    sk.box(0, h * 0.6, 0, 3.5, 0.2, 2.1, 0);
    sk.set(ST.SEAM, 0xa8b0b0);
    for (const x of [-1.05, 1.05]) {
      sk.turned(x, 0, [[0.16, h * 0.28], [0.95, h * 0.58], [0.95, h * 0.88], [0.4, h * 0.93], [0.4, h]], 12);
      sk.tube([x, h * 0.8, -0.2], [x, h * 0.8, -i.d / 2 - 0.1], 0.34, 0.34, 8);
    }
  },
  tanks({ sk }, i, r) {
    for (const x of [-1.25, 1.25]) {
      const h = i.h * (0.72 + r() * 0.28);
      sk.set(ST.SEAM, pick([0xc4c8c4, 0xb0a890, 0x8aa0a8], r()));
      sk.turned(x, 0, [[1.15, 0.15], [1.15, h - 0.5], [0.7, h - 0.1], [0.01, h]], 13);
      sk.set(ST.STEEL, 0x5a6064);
      for (const y of [h * 0.3, h * 0.62]) sk.turned(x, 0, [[1.19, y], [1.19, y + 0.14]], 13);
    }
    sk.set(ST.CONC, 0x8e8c84);
    sk.box(0, 0.05, 0, i.w, 0.3, 2.7);
    sk.set(ST.STEEL, 0xd8aa28);
    sk.beam([-1.25, i.h * 0.7, 1.2], [1.25, i.h * 0.7, 1.2], 0.12);
  },
  stack({ p, sk, smoke }, i) {
    const brick = p.style.wallTile === ST.BRICK || p.style.look === 'concrete';
    chimney(sk, 0, 0, 0, i.h, i.w * (brick ? 0.36 : 0.26), { kind: brick ? 'brick' : 'steel', hex: brick ? shade(p.style.look === 'concrete' ? 0x9a5a48 : p.style.wall, 0.95) : 0x9aa0a2, base: i.w, seg: 12 });
    if (p.b.look !== 'ruin' && (p.b.working || i.seed % 3 === 0)) smoke.push({ x: i.x, y: i.h + 0.2, z: i.z, r: i.w * 0.2, kind: i.seed % 4 === 0 ? 'steam' : 'smoke' });
  },
};

/** Two crossed pictures of a tree. */
function cards(q: Pen, h: number, w: number, rect: readonly [number, number, number, number]): void {
  const { dec } = q;
  dec.set(0, 0xffffff);
  for (const a of [0.4, 0.4 + Math.PI / 2]) {
    const [c, s] = [Math.cos(a), Math.sin(a)];
    dec.picture([(-c * w) / 2, -0.12, (-s * w) / 2], [c * w, 0, s * w], [0, h, 0], [-s, 0.3, c], rect as [number, number, number, number]);
  }
}

/** A square lattice post at (x, z). */
export function lattice(sk: Skin, x: number, z: number, w: number, d: number, h: number, y0 = -0.3): void {
  const c = (i: number, y: number): V => [x + (i % 3 ? w / 2 : -w / 2), y, z + (i < 2 ? -d / 2 : d / 2)];
  for (let i = 0; i < 4; i++) sk.beam(c(i, y0), c(i, h), 0.12);
  const n = Math.max(1, Math.round(h / 1.5));
  for (let k = 0; k < n; k++)
    for (let i = 0; i < 4; i++) {
      const [a, b] = k % 2 ? [i, (i + 1) % 4] : [(i + 1) % 4, i];
      sk.beam(c(a, (h * k) / n), c(b, (h * (k + 1)) / n), 0.06);
    }
}

export function drawItems(q: Pen, list: Item[], indoors: boolean): void {
  const { sk, dec } = q;
  for (const i of list) {
    const f = DRAW[i.k];
    if (!f) continue;
    sk.light = dec.light = indoors ? q.light : null;
    sk.at(i.x, i.y, i.z, i.rot);
    dec.at(i.x, i.y, i.z, i.rot);
    f(q, i, stream(i.seed, 0x4d11));
  }
  sk.at();
  dec.at();
  sk.light = dec.light = null;
}
