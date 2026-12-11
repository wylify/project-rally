// Era 2, industrial road features (WP1): halls the road runs through, drift
// pads at the square corners of the yards, rail crossings and raised yards
// with a ramp up and down. Rules only: stages and endless roads apply them to
// their own arrays (widths, notes, heights); set-piece modules draw them.
// Everything is rolled on its own stream, and only for landscapes with a family.

import type { Biome, DistrictKind } from './biomes';
import { districtAt, densityAt, CORE, type Fullness } from './districts';
import type { CoveredSpan } from './features';
import { clamp, smoothstep, stream } from './noise';
import { evenStretch, evenTunnel } from './relief';
import type { PaceNote } from './stage';

export const YARD_SALT = 0x4b3d9e21;

/** Height of a hall's roof trusses over the road (m). */
export const HALL_ROOF = 7.5;
/** A hall's walls stand this far out from the road's edge (m): room for pillars. */
export const HALL_WALL = 2.6;
/** Road half width through a hall (m). */
export const HALL_HALF = 4.2;

/** A corner whose road widens into an apron: the line through it is open. */
export interface DriftPad {
  /** Apex sample and the samples the widening runs over. */
  i: number;
  a: number;
  b: number;
  /** Half width at the apex (m). */
  half: number;
  /** Side of the inside of the corner (as `sideOf`). */
  inside: 1 | -1;
  /** Cones on the inside (knock-downs: the set-piece module registers and places them). */
  cones: { x: number; z: number }[];
}

/** Railway lines across the road. */
export interface RailCrossing {
  i: number;
  /** Where the middle track crosses the road's centre line, and the rails' direction. */
  x: number;
  z: number;
  ux: number;
  uz: number;
  tracks: number;
  /** Angle from square across the road (rad). */
  skew: number;
}

/** A yard raised above the land: the road ramps up onto it and down again. */
export interface RaisedYard {
  a: number;
  b: number;
  /** Rise over the road before it (m). */
  h: number;
  /** Ramp length at each end (samples). */
  ramp: number;
}

export interface YardPlan {
  halls: CoveredSpan[];
  pads: DriftPad[];
  rails: RailCrossing[];
  raised: RaisedYard[];
}

/** Track centres apart (m) and the rails of a track either side of its centre. */
export const TRACK_GAP = 4.5;
const GAUGE_HALF = 0.72;

const HALL_DISTRICTS: DistrictKind[] = ['steelworks', 'warehouses', 'scrapyard', 'fishmarket', 'drydock'];
const PAD_DISTRICTS: DistrictKind[] = ['warehouses', 'steelworks', 'gasstation', 'containers', 'quay', 'scrapyard', 'drydock', 'fishmarket'];
const RAISED_DISTRICTS: DistrictKind[] = ['warehouses', 'containers', 'steelworks', 'scrapyard', 'quay'];

/** What the rules need of a road (Stage and EndlessTrack both have it). */
export interface YardRoad {
  xs: number[];
  zs: number[];
  dxs: number[];
  dzs: number[];
  halfAt(i: number): number;
  distanceToRoad(x: number, z: number): number;
}

/** Nothing else of the road within `off` of samples [a, b] on either side (another leg, a hairpin's). */
function roomBeside(r: YardRoad, a: number, b: number, off: (j: number) => number): boolean {
  for (let j = a; j <= b; j += 4)
    for (const side of [-1, 1]) {
      const o = off(j);
      if (r.distanceToRoad(r.xs[j] - r.dzs[j] * side * o, r.zs[j] + r.dxs[j] * side * o) < o - 0.6) return false;
    }
  return true;
}

const turnBetween = (r: YardRoad, a: number, b: number): number => r.dxs[a] * r.dzs[b] - r.dzs[a] * r.dxs[b];

/** Is the road within `lim` of straight (cross product per 12 samples) over [a, b]? */
function straight(r: YardRoad, a: number, b: number, lim: number): boolean {
  for (let i = a; i + 6 <= b; i += 3) if (Math.abs(turnBetween(r, i - 6 < 0 ? 0 : i - 6, i + 6)) > lim) return false;
  return true;
}

/**
 * Picks the yard features over samples [lo, hi). `notes` are the corner calls
 * there, `free(a, b)` says the samples are not already taken (tunnels, bridges,
 * jumps, villages...), `km` the full road (density at least CORE) in the range,
 * in km, for the per-km rates. Rolls only `stream(seed, YARD_SALT)`.
 */
export function planYards(r: YardRoad, b: Biome, full: (i: number) => Fullness | null, notes: PaceNote[], lo: number, hi: number, seed: number, free: (a: number, b: number) => boolean): YardPlan {
  const plan: YardPlan = { halls: [], pads: [], rails: [], raised: [] };
  if (!b.family || hi - lo < 200) return plan;
  const rng = stream(seed, YARD_SALT);
  const kindAt = (i: number): DistrictKind | null => districtAt(full(i), i)?.kind ?? null;
  const taken: [number, number][] = [];
  const open = (a: number, e: number) => a >= lo && e < hi && free(a, e) && taken.every(([x, y]) => e < x || a > y);
  let fullKm = 0;
  for (let i = lo; i < hi; i += 10) if (densityAt(full(i), i) >= CORE) fullKm += 0.01;
  const roll = (perKm: number, km: number) => {
    const want = perKm * km;
    return Math.floor(want) + (rng() < want - Math.floor(want) ? 1 : 0);
  };
  const corners = notes.filter((n) => !n.kind && n.index >= lo && n.index < hi);
  const tight = (n: PaceNote) => n.shape === 'square' || n.shape === 'hairpin' || n.shape === 'acute' || n.severity <= 2;

  // Halls: a straight inside a hall district, best one that ends at a tight corner.
  if (b.family === 'industrial') {
    const want = roll(b.spans?.hall ?? 0, fullKm);
    const cands: { a: number; b: number; score: number }[] = [];
    for (let i = lo + 30; i < hi - 70; i += 5) {
      const k = kindAt(i);
      if (!k || !HALL_DISTRICTS.includes(k)) continue;
      // The longest straight from here, up to 110 m.
      let e = i + 40;
      if (!straight(r, i, e, 0.03)) continue;
      while (e < i + 110 && e + 5 < hi && straight(r, e - 6, e + 5, 0.03) && kindAt(e + 5) === k) e += 5;
      const exit = corners.find((n) => n.index > e - 4 && n.index < e + 30);
      cands.push({ a: i, b: e, score: (e - i) / 110 + (exit && tight(exit) ? 1 : 0) + rng() * 0.6 });
    }
    cands.sort((p, q) => q.score - p.score);
    for (const c of cands) {
      if (plan.halls.length >= want) break;
      if (!open(c.a - 30, c.b + 30) || !roomBeside(r, c.a - 4, c.b + 4, () => HALL_HALF + HALL_WALL + 3)) continue;
      plan.halls.push({ a: c.a, b: c.b, kind: 'hall' });
      taken.push([c.a - 60, c.b + 60]);
    }
  }

  // Drift pads: a share (`pads`) of the tight corners in yard districts.
  {
    const cands = corners.filter((n) => tight(n) && !n.long && PAD_DISTRICTS.includes(kindAt(n.index + (n.length >> 1)) as DistrictKind));
    const want = Math.max(cands.length && b.pads ? 1 : 0, roll(b.pads ?? 0, cands.length));
    for (let k = cands.length - 1; k > 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      [cands[k], cands[j]] = [cands[j], cands[k]];
    }
    for (const n of cands) {
      if (plan.pads.length >= want) break;
      const i = n.index + (n.length >> 1);
      const a = n.index - 14;
      const e = n.index + n.length + 14;
      if (!open(a - 10, e + 10)) continue;
      const half = 8 + rng() * 3.5;
      if (!roomBeside(r, a, e, (j) => r.halfAt(j) + (half - r.halfAt(j)) * padShape(j, a, i, e) + 2)) continue;
      const turn = turnBetween(r, Math.max(0, i - 10), i + 10);
      const inside: 1 | -1 = turn > 0 ? 1 : -1;
      const cones: { x: number; z: number }[] = [];
      // Three to five cones round the inside of the apex, a little in from the apron's edge.
      const nc = 3 + Math.floor(rng() * 3);
      for (let c = 0; c < nc; c++) {
        const j = Math.round(i + (c - (nc - 1) / 2) * 5);
        const off = r.halfAt(j) + (half - r.halfAt(j)) * 0.55 * padShape(j, a, i, e);
        cones.push({ x: r.xs[j] - r.dzs[j] * inside * off, z: r.zs[j] + r.dxs[j] * inside * off });
      }
      plan.pads.push({ i, a, b: e, half, inside, cones });
      taken.push([a - 20, e + 20]);
    }
  }

  // Rail crossings: busiest in the rail yards, a few anywhere the road is near straight.
  {
    let railKm = 0;
    for (let i = lo; i < hi; i += 10) railKm += kindAt(i) === 'railyard' ? 0.03 : densityAt(full(i), i) >= 0.18 ? 0.006 : 0.002;
    const want = roll(b.rails ?? 0, railKm);
    for (let tries = 0; tries < 80 && plan.rails.length < want; tries++) {
      const i = Math.round(lo + 60 + rng() * (hi - lo - 120));
      const yard = kindAt(i) === 'railyard';
      const tracks = yard ? 2 + Math.floor(rng() * 3) : 1 + (rng() < 0.3 ? 1 : 0);
      const across = (tracks * TRACK_GAP) / 2 + 6;
      if (!open(i - across - 30, i + across + 30) || !straight(r, i - across - 12, i + across + 12, 0.02)) continue;
      const skew = (rng() * 2 - 1) * (yard ? 0.5 : 0.35);
      // Rails square across the road turned by the skew.
      const nx = -r.dzs[i];
      const nz = r.dxs[i];
      const ux = nx * Math.cos(skew) - nz * Math.sin(skew);
      const uz = nx * Math.sin(skew) + nz * Math.cos(skew);
      plan.rails.push({ i, x: r.xs[i], z: r.zs[i], ux, uz, tracks, skew });
      taken.push([i - across - 30, i + across + 30]);
    }
  }

  // Raised yards: a straight stretch lifted onto a loading platform.
  if (b.family === 'industrial') {
    const want = roll(0.5, fullKm);
    for (let tries = 0; tries < 200 && plan.raised.length < want; tries++) {
      const i = Math.round(lo + 80 + rng() * (hi - lo - 260));
      const k = kindAt(i);
      if (!k || !RAISED_DISTRICTS.includes(k)) continue;
      const ramp = 18 + Math.floor(rng() * 8);
      const len = 50 + Math.floor(rng() * 50);
      const a = i;
      const e = i + len;
      if (!open(a - 30, e + 30) || !straight(r, a - 10, a + ramp + 6, 0.04) || !straight(r, e - ramp - 6, e + 10, 0.04)) continue;
      plan.raised.push({ a, b: e, h: 1.2 + rng() * 1.0, ramp });
      taken.push([a - 30, e + 30]);
    }
  }
  return plan;
}

/** How far a pad's widening has reached at sample j (0 at its ends, 1 at the apex). */
export function padShape(j: number, a: number, i: number, b: number): number {
  return j <= i ? smoothstep(a, a + (i - a) * 0.6, j) : smoothstep(b, b - (b - i) * 0.6, j);
}

/** Half width at sample j with the plan's halls and pads (`base` without them). */
export function yardHalf(plan: YardPlan, j: number, base: number): number {
  let w = base;
  for (const h of plan.halls) if (j > h.a - 25 && j < h.b + 25) w = Math.max(w, base + (HALL_HALF - base) * smoothstep(h.a - 25, h.a - 5, j) * smoothstep(h.b + 25, h.b + 5, j));
  for (const p of plan.pads) if (j > p.a && j < p.b) w = Math.max(w, base + (p.half - base) * padShape(j, p.a, p.i, p.b));
  return w;
}

/** The calls the plan adds (index: where each is called from, as tunnels). */
export function yardNotes(plan: YardPlan, notes: PaceNote[]): PaceNote[] {
  const out: PaceNote[] = [];
  for (const h of plan.halls) {
    // "INTO HALL", and the corner at the exit if there is one right there.
    const exit = notes.find((n) => !n.kind && n.index > h.b - 4 && n.index < h.b + 30);
    const side = exit ? (exit.dir < 0 ? 'LEFT' : 'RIGHT') : '';
    const turn = exit ? (exit.shape === 'square' ? `${side} SQUARE` : exit.shape === 'hairpin' ? `${side} HAIRPIN` : '') : '';
    out.push({ index: h.a - 14, dir: 1, severity: 0, length: h.b - h.a, kind: 'hall', extra: turn ? `INTO HALL, ${turn} AT EXIT` : undefined });
  }
  for (const r of plan.rails) out.push({ index: r.i - 20, dir: 1, severity: 0, length: 10, kind: 'rails', extra: r.tracks > 1 ? `OVER RAILS, ${r.tracks} TRACKS` : undefined });
  for (const y of plan.raised) {
    out.push({ index: y.a - 12, dir: 1, severity: 0, length: y.ramp, kind: 'ramp', extra: 'RAMP UP' });
    out.push({ index: y.b - y.ramp - 8, dir: 1, severity: 0, length: y.ramp, kind: 'ramp', extra: 'RAMP DOWN' });
  }
  return out;
}

/**
 * Heights of the plan's features in a road profile `ys` (sample k of the plan
 * is `ys[k - from]`): halls level and even, pads flat, a low hump over the
 * rails' bed, raised yards lifted with a ramp at each end.
 */
export function shapeYards(plan: YardPlan, ys: number[], from = 0): void {
  const n = ys.length;
  const ok = (a: number, b: number) => a - from >= 30 && b - from < n - 30;
  for (const h of plan.halls) if (ok(h.a - 60, h.b + 60)) evenTunnel(ys, h.a - from, h.b - from);
  for (const p of plan.pads) if (ok(p.a - 20, p.b + 20)) evenStretch(ys, p.a - from, p.b - from, 20);
  for (const r of plan.rails) {
    const across = (r.tracks * TRACK_GAP) / 2 + 6;
    if (!ok(r.i - across - 20, r.i + across + 20)) continue;
    const a = Math.round(r.i - across);
    const b = Math.round(r.i + across);
    evenStretch(ys, a - from, b - from, 15);
    for (let k = a - 8; k <= b + 8; k++) ys[k - from] += 0.25 * smoothstep(a - 8, a, k) * smoothstep(b + 8, b, k);
  }
  for (const y of plan.raised) {
    if (!ok(y.a - 20, y.b + 20)) continue;
    evenStretch(ys, y.a - from, y.b - from, 20);
    for (let k = y.a; k <= y.b; k++) ys[k - from] += y.h * smoothstep(y.a, y.a + y.ramp, k) * smoothstep(y.b, y.b - y.ramp, k);
  }
}

/** Calls that the plan's features make wrong: crests and jumps in halls, on pads, at rails. */
export function yardClear(plan: YardPlan, i: number): boolean {
  return plan.halls.some((h) => i > h.a - 40 && i < h.b + 20) || plan.pads.some((p) => i > p.a - 20 && i < p.b + 10) || plan.rails.some((r) => Math.abs(i - r.i) < 30) || plan.raised.some((y) => i > y.a - 20 && i < y.b + 20);
}

/** Small bumps of the rails under a wheel at (x, z) (m, added to the ground). */
export function railBump(rails: RailCrossing[], x: number, z: number): number {
  let h = 0;
  for (const r of rails) {
    const vx = x - r.x;
    const vz = z - r.z;
    if (Math.abs(vx) > 40 || Math.abs(vz) > 40) continue;
    // Across the rails (along the road, more or less), and along them.
    const d = vx * -r.uz + vz * r.ux;
    const along = vx * r.ux + vz * r.uz;
    if (Math.abs(along) > 14) continue;
    const span = (r.tracks * TRACK_GAP) / 2;
    if (Math.abs(d) > span + 1) continue;
    for (let t = 0; t < r.tracks; t++) {
      const c = (t - (r.tracks - 1) / 2) * TRACK_GAP;
      for (const g of [-GAUGE_HALF, GAUGE_HALF]) {
        const q = Math.abs(d - c - g);
        if (q < 0.3) h += 0.045 * (0.5 + 0.5 * Math.cos((Math.PI * q) / 0.3));
      }
      // A slight dip in the ballast between the rails.
      const m = Math.abs(d - c);
      if (m < GAUGE_HALF - 0.2) h -= 0.02 * clamp(1 - m / (GAUGE_HALF - 0.2), 0, 1);
    }
  }
  return h;
}

/** Is (x, z) inside a hall's shell (walls included)? `near` = the road sample nearest, `dist` its distance. */
export function inHall(plan: YardPlan, near: number, dist: number, half: number): boolean {
  return plan.halls.some((h) => near >= h.a - 2 && near <= h.b + 2 && dist < half + HALL_WALL + 1.2);
}

/** Within `w` m of the rails, out to `reach` m either side of the road? */
export function onRails(rails: RailCrossing[], x: number, z: number, w: number, reach = 90): boolean {
  for (const r of rails) {
    const vx = x - r.x;
    const vz = z - r.z;
    const along = vx * r.ux + vz * r.uz;
    if (Math.abs(along) > reach) continue;
    const d = vx * -r.uz + vz * r.ux;
    if (Math.abs(d) < (r.tracks * TRACK_GAP) / 2 + w) return true;
  }
  return false;
}
