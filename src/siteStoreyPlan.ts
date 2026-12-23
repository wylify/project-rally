// What stands on the floors of a building of a generated works, as plain data:
// columns under every floor, stair shafts, machines in rows as they would be
// set up, pipes under the ceilings, lamps, and the railings round every
// opening. siteTypeSpecs.ts says what a type of building holds; drawn by
// siteStoreys.ts.

import { HEAD, insideOf, levelAt, levelsOf, overHole, rims, spiralAt } from './siteLevels';
import type { Level } from './siteLevels';
import { atDoor, deckY, free, inLanes, lanesOf, onDeck, rectPoints, roofPoint, takenAt } from './siteKitPlan';
import type { Item, Rng, SitePlan } from './siteKitPlan';
import { programFor } from './siteTypeSpecs';
import type { Kind } from './siteTypeSpecs';
import type { SiteBuilding } from './siteTypes';

/** Whether something from y0 to y1 at (x, z) is in or right beside a winding ramp or the air over it. */
export function nearSpiral(b: SiteBuilding, x: number, z: number, y0: number, y1: number, gap: number): boolean {
  for (const s of b.spirals ?? []) {
    const d = Math.hypot(x - s.x, z - s.z);
    const [lo, hi] = [Math.min(s.y0, s.y1), Math.max(s.y0, s.y1)];
    if (d > s.r + s.half + gap || y1 < lo - 0.3 || y0 > hi + HEAD) continue;
    // Within the ring's eye: only its drum stands there.
    if (d < s.r - s.half - gap) {
      if (d < drumOf(s.r, s.half) + gap && y0 < hi) return true;
      continue;
    }
    const a = Math.atan2(x - s.x, z - s.z);
    const full = Math.PI * 2;
    for (let k = -4; k <= 4; k++) {
      const t = (a + k * full - s.from) / (s.turn || 1);
      if (t < -0.12 || t > 1.12) continue;
      const y = s.y0 + (s.y1 - s.y0) * Math.max(0, Math.min(1, t));
      if (y1 > y - 0.5 && y0 < y + HEAD) return true;
    }
  }
  return false;
}

/** Radius of the drum in a winding ramp's eye; 0 where there is no room for one. */
export const drumOf = (r: number, half: number): number => (r - half > 1 ? Math.min(1.5, (r - half) * 0.55) : 0);

type Box = [x: number, z: number, rot: number, hw: number, hd: number, y0: number, y1: number];

/** The low walls along both sides of winding ramps, and the drums in their eyes: boxes in the building's frame. */
export function spiralSides(b: SiteBuilding): Box[] {
  const out: Box[] = [];
  for (const s of b.spirals ?? []) {
    for (const w of spiralWalls(b, s)) out.push([w.x, w.z, w.a, 0.1, w.len / 2, w.y - 0.3, w.y + 0.9]);
    const R = drumOf(s.r, s.half);
    if (R) out.push([s.x, s.z, 0, R * 0.9, R * 0.9, Math.min(s.y0, s.y1), Math.max(s.y0, s.y1)]);
  }
  return out;
}

/** Pieces of the low walls along a winding ramp: middle, heading along it, length, height of the ramp there; `sd` -1 inside, 1 outside. */
export function spiralWalls(b: SiteBuilding, s: NonNullable<SiteBuilding['spirals']>[number]): { x: number; y: number; z: number; a: number; len: number; sd: number; t0: number; t1: number }[] {
  const L = Math.abs(s.turn) * s.r;
  const n = Math.max(2, Math.ceil(Math.abs(s.turn) / 0.27));
  const out: ReturnType<typeof spiralWalls> = [];
  for (let k = 0; k < n; k++)
    for (const sd of [-1, 1]) {
      const p = spiralAt(s, (k + 0.5) / n, sd * (s.half + 0.1));
      const end = Math.min((k + 0.5) / n, 1 - (k + 0.5) / n) * L;
      if (end < 3.5 && inLanes(b, p.x, p.z, p.y + 0.1, p.y + 0.8, -0.2)) continue;
      out.push({ x: p.x, y: p.y, z: p.z, a: p.a + Math.PI / 2, len: ((s.r + sd * (s.half + 0.1)) * Math.abs(s.turn)) / n, sd, t0: k / n, t1: (k + 1) / n });
    }
  return out;
}

const railCache = new WeakMap<SiteBuilding, { a: [number, number, number]; b: [number, number, number] }[]>();

/** Railings round the openings of all floors; none where the way comes up through one, nor where the car is meant to drop. */
export function openingRails(b: SiteBuilding): { a: [number, number, number]; b: [number, number, number] }[] {
  let out = railCache.get(b);
  if (out) return out;
  railCache.set(b, (out = []));
  for (const [i, l] of levelsOf(b).entries())
    for (const e of rims(b, i)) {
      if (e.o.drop) continue;
      const [x, z] = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
      const [px, pz] = [x + e.into[0] * 0.25, z + e.into[1] * 0.25];
      // Where a ramp's surface is close under the floor, that is where it arrives.
      if (b.decks.some((d) => onDeck(d, px, pz, 0.15) && Math.abs(deckY(d, pz) - l.y) < 0.45)) continue;
      if (e.o.why === 'spiral' && (b.spirals ?? []).some((s) => [0, 1].some((t) => Math.abs((t ? s.y1 : s.y0) - l.y) < 0.3 && Math.hypot(spiralAt(s, t).x - px, spiralAt(s, t).z - pz) < s.half + 0.2))) continue;
      const off = 0.12;
      const [a, c] = [e.a, e.b].map((p) => [p[0] - e.into[0] * off, l.y, p[1] - e.into[1] * off] as [number, number, number]);
      if ([0.1, 0.5, 0.9].some((t) => inLanes(b, a[0] + (c[0] - a[0]) * t, a[2] + (c[2] - a[2]) * t, l.y + 0.1, l.y + 1, 0.12))) continue;
      const last = out[out.length - 1];
      if (last && Math.hypot(last.b[0] - a[0], last.b[2] - a[2]) < 0.05 && last.b[1] === a[1] && Math.abs((last.b[0] - last.a[0]) * (c[2] - a[2]) - (last.b[2] - last.a[2]) * (c[0] - a[0])) < 0.01 * Math.hypot(last.b[0] - last.a[0], last.b[2] - last.a[2])) last.b = c;
      else out.push({ a, b: c });
    }
  return out;
}

/** The walls round a basement, with the doors in them left out. */
export function basementWalls(b: SiteBuilding): Box[] {
  if (!b.basement) return [];
  const out: Box[] = [];
  for (const side of [0, 1, 2, 3]) {
    const L = side % 2 ? b.d : b.w;
    const off = ((side % 2 ? b.w : b.d) / 2 - 0.2) * (side < 2 ? 1 : -1);
    let runs: [number, number][] = [[-L / 2, L / 2]];
    for (const d of b.doors) if (d.side === side && d.y < -0.5) runs = runs.flatMap(([a, c]) => [[a, Math.min(c, d.at - d.w / 2)], [Math.max(a, d.at + d.w / 2), c]] as [number, number][]).filter(([a, c]) => c - a > 0.05);
    for (const [a, c] of runs) out.push(side % 2 ? [off, (a + c) / 2, 0, 0.2, (c - a) / 2, -b.basement, 0] : [(a + c) / 2, off, 0, (c - a) / 2, 0.2, -b.basement, 0]);
  }
  return out;
}

// ------------------------------------------------------------------ the plan

export function storeyPlan(p: SitePlan, r: Rng): void {
  const { b, style } = p;
  const levels = levelsOf(b);
  p.hung = [];
  p.shafts = [];
  if (levels.length > 1) shaft(p, r, levels);
  columnsOf(p, levels);
  const last = levels[levels.length - 1];
  // The way's highest spot in the hall under the roof decides whether a crane has room.
  const high = Math.max(last.y, ...lanesOf(b).flatMap((l) => l.pts.map((q) => q.y)), ...b.decks.map((d) => Math.max(d.y0, d.y1)));
  const rail = b.h - 1.5;
  if (!b.crane && b.look !== 'modern' && b.look !== 'ruin' && b.roof !== 'saw' && !p.valleys.length && p.P > 11 && p.P < 32 && rail - 1.3 > high + HEAD && style.frame !== 'timber') p.crane = rail;
  if (p.crane) p.craneAt = p.ts[0] + p.T * (0.2 + 0.6 * r());
  levels.forEach((l, i) => fill(p, r, l, i, levels));
  galleries(p, r);
  lamps(p, levels);
}

function shaft(p: SitePlan, r: Rng, levels: Level[]): void {
  const { b } = p;
  const [w, d] = [5.4, 2.9];
  const y0 = levels[0].y;
  const y1 = Math.min(b.h, levels[levels.length - 1].y + 2.9);
  const spots: [number, number, number][] = [];
  const [hw, hd] = [b.w / 2 - 0.42, b.d / 2 - 0.42];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) spots.push([sx * (hw - w / 2), sz * (hd - d / 2), 0], [sx * (hw - d / 2), sz * (hd - w / 2), 1]);
  for (let k = 1; k < 5; k++) spots.push([-hw + d / 2, -hd + w / 2 + ((2 * hd - w) * k) / 5, 1], [hw - d / 2, -hd + w / 2 + ((2 * hd - w) * k) / 5, 1]);
  const from = Math.floor(r() * 8);
  for (let k = 0; k < spots.length; k++) {
    const [x, z, turned] = spots[k < 8 ? (k + from) % 8 : k];
    const [sw, sd] = turned ? [d, w] : [w, d];
    let ok = true;
    for (const [px, pz] of rectPoints(x, z, sw, sd, 0)) {
      if (inLanes(b, px, pz, y0, y1, 0.7) || takenAt(b, px, pz, y0, y1, 0.3) || atDoor(b, px, pz, y0, y1, 6, 0, 0.8) || nearSpiral(b, px, pz, y0, y1, 0.5) || levels.some((_, i) => overHole(b, i, px, pz, 0.7)) || b.decks.some((q) => onDeck(q, px, pz, 0.7))) ok = false;
      if (!ok) break;
    }
    if (!ok) continue;
    p.shafts!.push({ x, z, w: sw, d: sd, y0, y1, rot: turned ? (x > 0 ? -Math.PI / 2 : Math.PI / 2) : z > 0 ? Math.PI : 0 });
    return;
  }
}

function columnsOf(p: SitePlan, levels: Level[]): void {
  const { b, style, P, ts } = p;
  const kind = style.frame ?? (style.look === 'steel' || style.look === 'modern' ? 'steel' : style.look === 'brick' ? 'iron' : 'concrete');
  const t = kind === 'iron' ? 0.34 : kind === 'steel' ? 0.42 : kind === 'timber' ? 0.38 : 0.6;
  levels.forEach((l, i) => {
    const under = l.top < Infinity;
    const rows: number[] = [];
    const inset = 0.42 + t / 2;
    if (under) {
      const n = Math.max(2, Math.round(P / (kind === 'iron' || kind === 'timber' ? 5.6 : 7.4)));
      for (let k = 0; k <= n; k++) rows.push(k === 0 ? -P / 2 + inset : k === n ? P / 2 - inset : -P / 2 + (P * k) / n);
    } else rows.push(-P / 2 + inset, ...p.valleys.filter(() => true), P / 2 - inset);
    for (let k = 1; k < ts.length - 1; k++)
      for (const s of rows) {
        const valley = !under && Math.abs(s) < P / 2 - 1;
        if (valley && b.roof === 'saw' && k % 2) continue;
        const [x, , z] = roofPoint(p, s, 0, ts[k]);
        const h = under ? l.top : valley ? b.h - 0.5 : b.h;
        if (inLanes(b, x, z, l.y, h, t * 0.75 + 0.15) || atDoor(b, x, z, l.y, h, 5, 0, 0.3) || takenAt(b, x, z, l.y, h, t / 2 + 0.05)) continue;
        if (overHole(b, i, x, z, t) || (under && overHole(b, i + 1, x, z, t)) || nearSpiral(b, x, z, l.y, h, t)) continue;
        if (b.decks.some((d) => onDeck(d, x, z, t) && Math.max(d.y0, d.y1) > l.y + 0.3 && Math.min(d.y0, d.y1) < h - 0.3)) continue;
        if (p.shafts!.some((q) => Math.abs(x - q.x) < q.w / 2 + t && Math.abs(z - q.z) < q.d / 2 + t && h > q.y0 && l.y < q.y1)) continue;
        p.columns.push({ x, z, h, t, ...(l.y ? { y: l.y } : {}) });
      }
  });
}

/** How many of a kind stand together before a gap: some ten metres of them, big pieces one or two. */
const groupOf = (k: Kind, r: Rng): number => (k[0] === 'ladle' ? 1 : Math.max(1, Math.round((8 + r() * 12) / (k[1] + (k[5] ?? 1.1)))));

/** Sets machines up on one floor: rows of a kind along the building, stores along the walls, pipes under the ceiling, then a few odd things. */
function fill(p: SitePlan, r: Rng, l: Level, i: number, levels: Level[]): void {
  const { b } = p;
  const room = Math.min(l.top, p.crane && l.top === Infinity ? p.crane - 1 : b.h) - l.y - 0.3;
  const prog = programFor(b, l.y < -0.5 ? 'base' : i === levels.length - 1 && levels.length > 1 && l.y > 1 ? 'top' : l.y > 1 ? 'upper' : 'main');
  const mine: Item[] = p.inside;
  // A floor no way runs on is only glimpsed through openings and windows: a third of the things do.
  const seen = lanesOf(b).some((q) => q.pts.some((e) => e.y > l.y - 0.5 && e.y < Math.min(l.top, l.y + 3)));
  const sparse = seen ? prog.sparse ?? 0.08 : 0.62;
  const put = (k: Kind, x: number, z: number, rot: number, solid = true, y = l.y): boolean => {
    const h = k[3] || Math.min(room, 13);
    if (h > room + 0.01) return false;
    const it: Item = { k: k[0], x, y, z, rot, w: k[1], h, d: k[2], solid, seed: Math.floor(r() * 1e9) };
    if (!free(p, it, mine, true)) return false;
    mine.push(it);
    return true;
  };
  const roll = (kinds: Kind[]): Kind => {
    let q = r() * kinds.reduce((s, k) => s + k[4], 0);
    for (const k of kinds) if ((q -= k[4]) <= 0) return k;
    return kinds[0];
  };
  const fits = (kinds: Kind[]) => kinds.filter((k) => k[3] <= room);
  const longX = b.w > b.d;
  const [A, C] = longX ? [b.w, b.d] : [b.d, b.w];
  // ---- the machines the building was put up for, in rows
  const rows = fits(prog.rows);
  if (rows.length) {
    let c = -C / 2 + 0.8 + (prog.wall.length ? 2.2 : 0.4);
    let kind = roll(rows);
    let row = 0;
    const end = C / 2 - 0.8 - (prog.wall.length ? 2.2 : 0.4);
    while (c < end - 1) {
      if (row && r() < 0.45) kind = roll(rows);
      const depth = kind[2];
      if (c + depth > end + 0.6) {
        const slim = rows.filter((k) => c + k[2] <= end + 0.6);
        if (!slim.length) break;
        kind = slim[Math.floor(r() * slim.length)];
      }
      const face = row % 2 ? Math.PI : 0;
      // In groups with a way across between them; the next group may be something else as deep.
      const deep = rows.filter((k) => k[2] <= depth + 0.6 && k[2] > depth * 0.45);
      let now = kind;
      let left = groupOf(now, r);
      for (let a = -A / 2 + 1.6 + r() * 1.5; a + now[1] < A / 2 - 1.4; ) {
        const q = c + kind[2] / 2;
        const u = a + now[1] / 2;
        if (r() >= sparse) longX ? put(now, u, q, face) : put(now, q, u, face + Math.PI / 2);
        a += now[1] + (now[5] ?? 1.1);
        if (--left <= 0) {
          a += 1.6 + r() * 2.4;
          if (deep.length && r() < 0.6) now = roll(deep);
          left = groupOf(now, r);
        }
      }
      c += kind[2] + (prog.aisle ?? 2.2);
      row++;
    }
  }
  // ---- along the walls, the same thing a few times over
  const wall = fits(prog.wall);
  if (wall.length)
    for (const side of [0, 1, 2, 3] as const) {
      const L = side % 2 ? b.d : b.w;
      const half = (side % 2 ? b.w : b.d) / 2;
      const rot = [Math.PI, -Math.PI / 2, 0, Math.PI / 2][side];
      let k = roll(wall);
      let left = 1 + Math.floor(r() * 3);
      for (let u = -L / 2 + 1; u < L / 2 - 1; ) {
        if (left-- <= 0) [k, left] = [roll(wall), Math.floor(r() * 3)];
        const off = half - 1.0 - k[2] / 2;
        const at = u + k[1] / 2;
        const ok = r() < (seen ? 0.85 : 0.4) && (side === 0 ? put(k, at, off, rot) : side === 2 ? put(k, at, -off, rot) : side === 1 ? put(k, off, at, rot) : put(k, -off, at, rot));
        u += ok ? k[1] + (k[5] ?? 0.5) + (left === 0 ? 1 + r() * 2 : 0) : 1.4;
      }
    }
  // ---- odd things
  const odd = fits(prog.odd);
  if (odd.length) for (let k = 0; k < Math.min(18, (b.w * b.d) / 75); k++) put(roll(odd), (r() - 0.5) * (b.w - 4), (r() - 0.5) * (b.d - 4), Math.floor(r() * 4) * (Math.PI / 2));
  if (prog.flat)
    for (let k = 0; k < Math.min(prog.flat[0] === 'weeds' ? 40 : 12, (b.w * b.d) / (prog.flat[0] === 'weeds' ? 22 : 60)); k++) {
      const s = 1.8 + r() * 2.4;
      put(prog.flat[0] === 'weeds' ? ['weeds', 1.6, 0.7, 0.8, 1] : ['puddle', s, s * 0.8, 0.02, 1], (r() - 0.5) * (b.w - 3), (r() - 0.5) * (b.d - 3), prog.flat[0] === 'weeds' ? r() * 3 : 0, false);
    }
  // ---- pipes, ducts and shafts under the ceiling, in lengths of four metres so that only those in the way are left out
  if (prog.over && seen && l.top < Infinity) {
    const lines = Math.max(1, Math.round(C / (prog.over === 'lineshaft' ? 5.6 : 9)));
    for (let q = 0; q < lines; q++) {
      const s = -C / 2 + (C * (q + 0.5)) / lines + (prog.over === 'lineshaft' ? 0 : 1.3);
      const n = Math.floor((A - 1.2) / 4);
      const seed = Math.floor(r() * 1e9);
      for (let k = 0; k < n; k++) {
        const a = (k - (n - 1) / 2) * 4;
        const [x, z] = longX ? [a, s] : [s, a];
        const it: Item = { k: prog.over, x, y: l.top - 0.52, z, rot: longX ? 0 : Math.PI / 2, w: 4, h: 0.52, d: 0.7, solid: false, seed };
        if ([-1.9, 0, 1.9].some((o) => overHole(b, i + 1, longX ? x + o : x, longX ? z : z + o, 0.3))) continue;
        if (free(p, it, mine, true)) mine.push(it);
      }
    }
  }
}

function galleries(p: SitePlan, r: Rng): void {
  const { b } = p;
  for (const k of b.decks) {
    if (k.y0 !== k.y1 || k.y0 < 1 || k.w < 2.5) continue;
    for (let i = 0; i < 3; i++) {
      const [x, z] = [k.x + (r() - 0.5) * (k.w - 1.8), k.z + (r() - 0.5) * (k.d - 1.8)];
      const it: Item = { k: r() < 0.5 ? 'drums' : 'crates', x, y: k.y0, z, rot: 0, w: 1.2, h: 1.1, d: 1.2, solid: true, seed: Math.floor(r() * 1e9) };
      if (nearSpiral(b, x, z, it.y, it.y + 1.2, 1) || (b.holes ?? []).some((h) => Math.abs(h.y - k.y0) < 0.3 && insideOf([[h.x - h.w / 2, h.z - h.d / 2], [h.x + h.w / 2, h.z - h.d / 2], [h.x + h.w / 2, h.z + h.d / 2], [h.x - h.w / 2, h.z + h.d / 2]], x, z, 1))) continue;
      if (!inLanes(b, x, z, it.y, it.y + 2, 1.2) && !atDoor(b, x, z, it.y, it.y + 2, 6, 0) && !p.inside.some((o) => Math.hypot(o.x - x, o.z - z) < 1.8 && Math.abs(o.y - it.y) < 1) && !b.decks.some((q) => q !== k && onDeck(q, x, z, 0.7) && Math.max(q.y0, q.y1) > k.y0 - 0.2)) p.inside.push(it);
    }
  }
}

function lamps(p: SitePlan, levels: Level[]): void {
  const { b } = p;
  levels.forEach((l, i) => {
    if (b.look === 'ruin' && l.y > -0.5) return;
    const under = l.top < Infinity;
    const gap = l.y < -0.5 ? 7.5 : under ? 8.5 : 10.5;
    const [nx, nz] = [Math.max(1, Math.round(b.w / gap)), Math.max(1, Math.round(b.d / gap))];
    for (let a = 0; a < nx; a++)
      for (let c = 0; c < nz; c++) {
        const [x, z] = [-b.w / 2 + (b.w * (a + 0.5)) / nx, -b.d / 2 + (b.d * (c + 0.5)) / nz];
        const [s, t] = p.across === 'x' ? [x, z] : [z, x];
        // (Under a roof they hang over the deck there, if there is one.)
        const deck = Math.max(l.y, ...b.decks.filter((d) => !under && onDeck(d, x, z, 0.4)).map((d) => Math.max(d.y0, d.y1)));
        const y = under ? l.top - 0.32 : Math.min(b.h - 0.9, deck + 8.5);
        if (under ? overHole(b, i + 1, x, z, 0.5) : p.prof.some((g, j) => s >= Math.min(g.s0, g.s1) - 1e-6 && s <= Math.max(g.s0, g.s1) + 1e-6 && !g.face && p.cells[j][Math.max(0, Math.min(p.ts.length - 2, p.ts.findIndex((q) => q > t) - 1))] >= 2)) continue;
        // (With what they hang from: a way may run between lamp and roof.)
        const up = under ? y + 0.4 : b.h;
        if (takenAt(b, x, z, y - 0.3, y + 0.3, 0.5)) continue;
        if (inLanes(b, x, z, y - 0.15, up, 0.5) || nearSpiral(b, x, z, y - 0.2, up, 0.3)) continue;
        if (b.decks.some((d) => onDeck(d, x, z, 0.4) && Math.max(d.y0, d.y1) > y - 2.4 && Math.min(d.y0, d.y1) < y + 0.4)) continue;
        if (p.shafts!.some((q) => Math.abs(x - q.x) < q.w / 2 + 0.5 && Math.abs(z - q.z) < q.d / 2 + 0.5 && y > q.y0 && y < q.y1 + 0.3)) continue;
        if (p.inside.some((o) => o.y < y && o.y + o.h > y - 0.25 && Math.hypot(o.x - x, o.z - z) < Math.hypot(o.w, o.d) / 2)) continue;
        p.hung!.push({ x, y, z, top: under ? l.top : NaN, level: i, pole: false });
      }
  });
  // Nobody lights a ruin, but the rally sets up lamps on poles by its way, left and right in turn;
  // elsewhere too, where ramps or roof glass have left no room for a lamp overhead.
  for (const l of lanesOf(b)) {
    let gone = 5;
    let side = 1;
    for (let i = 0; i + 1 < l.pts.length; i++) {
      const [a, c] = [l.pts[i], l.pts[i + 1]];
      const L = Math.hypot(c.x - a.x, c.z - a.z) || 1;
      for (; gone < L; gone += b.look === 'ruin' && !b.basement ? 12 : 6) {
        const t = gone / L;
        const y0 = a.y + (c.y - a.y) * t;
        const k = levelAt(b, y0);
        // (They stand on the floor, also beside a low deck or the foot of a ramp.)
        const base = levels[k].y;
        if (y0 - base < -0.3 || y0 - base > 2.6) continue;
        const apart = levels[k].y < -0.5 ? 6.5 : b.look === 'ruin' ? 5 : 9.5;
        for (const e of [side, -side]) {
          const o = e * (a.half + (c.half - a.half) * t + 1);
          const [x, z] = [a.x + (c.x - a.x) * t + ((c.z - a.z) / L) * o, a.z + (c.z - a.z) * t - ((c.x - a.x) / L) * o];
          const y = Math.min(y0 + 4.9, levels[k].top - 0.45, b.h - 0.5);
          if (Math.abs(x) > b.w / 2 - 0.9 || Math.abs(z) > b.d / 2 - 0.9 || inLanes(b, x, z, base, y, 0.4) || takenAt(b, x, z, base, y, 0.2) || overHole(b, k, x, z, 0.4) || nearSpiral(b, x, z, base, y, 0.3) || p.hung!.some((q) => Math.hypot(q.x - x, q.z - z) < apart && q.level === k)) continue;
          if (b.decks.some((d) => onDeck(d, x, z, 0.4) && Math.min(d.y0, d.y1) < y + 0.3 && Math.max(d.y0, d.y1) > base - 0.2) || p.inside.some((q) => q.solid && Math.hypot(q.x - x, q.z - z) < Math.min(q.w, q.d) / 2 + 0.4 && Math.abs(q.y - base) < 1)) continue;
          p.hung!.push({ x, y, z, top: base, level: k, pole: true });
          side = -e;
          break;
        }
      }
      gone -= L;
    }
  }
  p.lamps = p.hung!.map((q) => [q.x, q.y, q.z]);
}

