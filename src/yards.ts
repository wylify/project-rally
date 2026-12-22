// Era 2 road features. Industrial (WP1): halls the road runs through, drift
// pads at the square corners of the yards, rail crossings and raised yards
// with a ramp up and down. Japan (WP2): torii runs, rock sheds on the pass,
// concrete gutters on the inside of mountain corners, raised dyke roads
// between the paddies (and rail crossings too). Rules only: stages and endless roads apply them to
// their own arrays (widths, notes, heights); set-piece modules draw them.
// Everything is rolled on its own stream, and only for landscapes with a family.

import type { Biome, DistrictKind, Surface } from './biomes';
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

/** A concrete gutter along the inside of a corner (samples [a, b], on `side` as `sideOf`). */
export interface Gutter {
  a: number;
  b: number;
  side: 1 | -1;
}

export interface YardPlan {
  halls: CoveredSpan[];
  pads: DriftPad[];
  rails: RailCrossing[];
  raised: RaisedYard[];
  /** Rows of torii gates over the road (shrine approaches). */
  torii: CoveredSpan[];
  /** Rock sheds: a roof, a wall on the hill side, columns open to the valley (`side`). */
  sheds: CoveredSpan[];
  gutters: Gutter[];
  /** Pedestrian overpasses in the towns (Japan): the deck crosses the road at sample `i`. */
  footbridges: Footbridge[];
  /** Narrow roads raised between the paddies. */
  dykes: { a: number; b: number }[];
  /** Oil and diesel spilt on the inside of industrial corners: slippery under a wheel. */
  spills: Spill[];
  /** Docklands: straights walled in by stacked containers. */
  canyons: { a: number; b: number }[];
  /** Docklands: flat-out runs along the harbour (the sea on `side`), bollards where the water comes right up to the road. */
  quays: { a: number; b: number; side: 1 | -1; bollards: number[] }[];
}

export interface Footbridge {
  i: number;
}

export interface Spill {
  /** The corner's middle sample, and the spill's centre and radius (m). */
  i: number;
  x: number;
  z: number;
  r: number;
}

export function emptyYards(): YardPlan {
  return { halls: [], pads: [], rails: [], raised: [], torii: [], sheds: [], footbridges: [], gutters: [], dykes: [], spills: [], canyons: [], quays: [] };
}

export function yardsEmpty(p: YardPlan): boolean {
  return !p.halls.length && !p.pads.length && !p.rails.length && !p.raised.length && !p.torii.length && !p.sheds.length && !p.footbridges.length && !p.gutters.length && !p.dykes.length && !p.spills.length && !p.canyons.length && !p.quays.length;
}

/** Torii: the gates' posts stand this far out from the road's edge, their beam this high (m).
 *  (High enough that the lower tie beam, 1.3 m under it, clears the camera.) */
export const TORII_POST = 0.9;
export const TORII_BEAM = 5.8;
/** A run's length (m): a few gates at a shrine approach, not a tunnel of them. */
const TORII_MIN = 15;
const TORII_MAX = 25;
/** Rock sheds only where the land on the wall side stands this high over the road, within SHED_REACH of its middle (m). */
export const SHED_RISE = 4.5;
export const SHED_REACH = 15;
/** Footbridges: the deck's floor and underside over the road, the stairs' centre line out from the road's
 *  edge, and how far along the road a flight runs (m). The stairs run forward on side +1, back on side -1. */
export const FOOT_DECK = 5.4;
export const FOOT_CLEAR = 5.05;
export const FOOT_OFF = 1.5;
export const FOOT_W = 1.5;
export const FOOT_RUN = 10;
/** The districts that are towns (footbridges stand only here). */
const TOWN_DISTRICTS: DistrictKind[] = ['machi', 'onsen', 'castle'];
/** Gates apart along a run (m). */
export const TORII_STEP = 5;
/** Rock sheds: roof over the road, the hill wall and the valley columns out from its edge (m). */
export const SHED_ROOF = 6;
export const SHED_WALL = 1.2;
export const SHED_HALF = 3.6;
/** Gutters: width (m), just outside the road's edge; its two concrete lips, their height and width (m),
 *  stand over the shoulder with the channel floor at the shoulder between them (as nipponRoad draws it). */
export const GUTTER_W = 0.6;
export const GUTTER_LIP = 0.09;
export const GUTTER_LIP_W = 0.12;
/** Dykes: the road's half width, and its rise over the paddies (m). */
export const DYKE_HALF = 2.8;
export const DYKE_RISE = 0.7;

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
  /** The land (before the road is laid into it) at (x, z). */
  landAt(x: number, z: number): number;
  /** How far (x, z) is inland from the shore (m; negative out at sea, Infinity with no sea). */
  inlandAt(x: number, z: number): number;
  /** Hand-made sites it runs through (sites.ts): its halls and docks are theirs then. */
  sites?: readonly unknown[];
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
  const plan = emptyYards();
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
  if (b.family === 'industrial' && !r.sites?.length) {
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
  // (Not in the industrial lands: their tracks belong to sites, level and leading somewhere.)
  if (b.family !== 'industrial') {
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
  if (b.family === 'industrial' && !r.sites?.length) {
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
  if (b.family === 'japan') planJapan(plan, r, b, kindAt, corners, lo, hi, rng, roll, open, taken);
  // Oil spills (their own stream: the rolls above stay as they were).
  if (b.family === 'industrial') {
    const sr = stream(seed, SPILL_SALT);
    for (const n of corners) {
      if (!kindAt(n.index) || n.severity > 4 || sr() > SPILL_ODDS) continue;
      const mid = n.index + (n.length >> 1);
      if (mid >= hi) continue;
      const side = turnBetween(r, Math.max(0, mid - 10), mid + 10) > 0 ? 1 : -1;
      const off = side * r.halfAt(mid) * (0.15 + sr() * 0.55);
      plan.spills.push({ i: mid, x: r.xs[mid] - r.dzs[mid] * off, z: r.zs[mid] + r.dxs[mid] * off, r: 1.4 + sr() * 1.6 });
    }
  }
  if (b.id === 'docks') planDocks(plan, r, kindAt, corners, lo, hi, seed, open, taken);
  return plan;
}

/** Container canyons: the containers stand this far out from the road's edge, stacked this high (m). */
export const CANYON_GAP = 1.2;
export const CANYON_H = 5.2;
/** Quays: bollards this far out on the water's side, every so many metres. */
export const BOLLARD_OFF = 1.1;
export const BOLLARD_STEP = 12;

/** Docklands moments (their own stream): a container canyon, and a quay sprint ending at a square corner. */
function planDocks(plan: YardPlan, r: YardRoad, kindAt: (i: number) => DistrictKind | null, corners: PaceNote[], lo: number, hi: number, seed: number, open: (a: number, e: number) => boolean, taken: [number, number][]): void {
  const dr = stream(seed, DOCKS_SALT);
  // The longest straight from i, in district k, up to `most` m.
  // (Only as far as the road is free: a checkpoint or a pad further on cuts it short.)
  const run = (i: number, k: DistrictKind, min: number, most: number, lim: number) => {
    let e = i + min;
    if (e >= hi || !straight(r, i, e, lim) || !open(i - 25, e + 25)) return -1;
    while (e < i + most && e + 5 < hi && straight(r, e - 6, e + 5, lim) && kindAt(e + 5) === k && open(i - 25, e + 30)) e += 5;
    return e;
  };
  const pick = (k: DistrictKind, min: number, most: number, lim: number, exitBonus: number) => {
    const out: { a: number; b: number; score: number }[] = [];
    for (let i = lo + 40; i < hi - min - 40; i += 5) {
      if (kindAt(i) !== k) continue;
      const e = run(i, k, min, most, lim);
      if (e < 0) continue;
      const exit = corners.find((n) => n.index > e - 4 && n.index < e + 40);
      out.push({ a: i, b: e, score: (e - i) / most + (exit && (exit.shape === 'square' || exit.severity <= 2) ? exitBonus : 0) + dr() * 0.5 });
    }
    return out.sort((p, q) => q.score - p.score);
  };
  for (const c of pick('containers', 60, 150, 0.04, 0.3)) {
    if (!open(c.a - 25, c.b + 25) || !roomBeside(r, c.a, c.b, () => CANYON_GAP + 3)) continue;
    plan.canyons.push({ a: c.a, b: c.b });
    taken.push([c.a - 60, c.b + 60]);
    break;
  }
  for (const c of pick('quay', 80, 320, 0.08, 1)) {
    if (!open(c.a - 25, c.b + 25)) continue;
    // Only along the water: the sea within reach of the bollards' side all the way.
    const shore = (i: number, s: number) => {
      const o = r.halfAt(i) + 12;
      return r.inlandAt(r.xs[i] - r.dzs[i] * s * o, r.zs[i] + r.dxs[i] * s * o);
    };
    const mid = (c.a + c.b) >> 1;
    const side: 1 | -1 = shore(mid, 1) < shore(mid, -1) ? 1 : -1;
    if (![c.a, mid, c.b].every((i) => shore(i, side) < QUAY_SEA)) continue;
    const bollards: number[] = [];
    for (let i = c.a; i <= c.b; i += BOLLARD_STEP) if (shore(i, side) < BOLLARD_SEA) bollards.push(i);
    plan.quays.push({ a: c.a, b: c.b, side, bollards });
    taken.push([c.a - 40, c.b + 40]);
    break;
  }
}
const DOCKS_SALT = 0x6d0c5a11;
/** A quay sprint keeps the sea (and the harbour drawn along it) this close, 12 m past the road's edge, all along (m); bollards stand where it is closer than BOLLARD_SEA. */
const QUAY_SEA = 130;
const BOLLARD_SEA = 14;

/** Spills: their own random stream, and the share of district corners that get one. */
const SPILL_SALT = 0x0e15a11d;
const SPILL_ODDS = 0.22;

/** Whether (x, z) is on a spill. */
export function onSpill(spills: Spill[], x: number, z: number): boolean {
  for (const p of spills) if ((x - p.x) ** 2 + (z - p.z) ** 2 < p.r * p.r) return true;
  return false;
}

/** The road's surface with oil on it: about half the grip, and it lets go sooner. */
export function oilSurface(road: Surface): Surface {
  return { ...road, name: 'oil', grip: road.grip * 0.5, falloff: road.falloff * 0.85 };
}

function planJapan(plan: YardPlan, r: YardRoad, b: Biome, kindAt: (i: number) => DistrictKind | null, corners: PaceNote[], lo: number, hi: number, rng: () => number, roll: (perKm: number, km: number) => number, open: (a: number, e: number) => boolean, taken: [number, number][]): void {
  const km = (hi - lo) / 1000;
  // Torii runs: now and then, a short straight of gates at a shrine approach.
  {
    const cands: { a: number; b: number }[] = [];
    for (let i = lo + 30; i < hi - 60; i += 5) {
      if (kindAt(i) !== 'shrine') continue;
      let e = i + TORII_MIN;
      if (!straight(r, i, e, 0.03)) continue;
      while (e < i + TORII_MAX && e + 5 < hi && straight(r, e - 6, e + 5, 0.03)) e += 5;
      cands.push({ a: i, b: e });
    }
    // One at most in a stretch: rarely more than one on a stage.
    const want = Math.min(1, roll(b.spans?.torii ?? 0, km));
    for (let k = cands.length - 1; k > 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      [cands[k], cands[j]] = [cands[j], cands[k]];
    }
    for (const c of cands) {
      if (plan.torii.length >= want) break;
      if (!open(c.a - 20, c.b + 20) || !roomBeside(r, c.a, c.b, (j) => r.halfAt(j) + TORII_POST + 2)) continue;
      plan.torii.push({ a: c.a, b: c.b, kind: 'torii' });
      taken.push([c.a - 40, c.b + 40]);
    }
  }
  // (Rock sheds and footbridges need the finished ground: pickStructures.)
  // Paddy dykes: a straight-ish stretch through the terraces, narrow and raised.
  {
    let terraceKm = 0;
    for (let i = lo; i < hi; i += 10) if (kindAt(i) === 'terraces') terraceKm += 0.01;
    const want = Math.max(terraceKm > 0.2 ? 1 : 0, roll(1.5, terraceKm));
    // The straightest runs of 60-160 m through the terraces, longest first.
    const cands: { a: number; b: number; score: number }[] = [];
    for (let i = lo + 30; i < hi - 90; i += 10) {
      if (kindAt(i) !== 'terraces' || !straight(r, i, i + 60, 0.1)) continue;
      let e = i + 60;
      while (e < i + 160 && e + 10 < hi && kindAt(e + 10) === 'terraces' && straight(r, e - 6, e + 10, 0.1)) e += 10;
      cands.push({ a: i, b: e, score: e - i + rng() * 30 });
    }
    cands.sort((p, q) => q.score - p.score);
    for (const c of cands) {
      if (plan.dykes.length >= want) break;
      if (!open(c.a - 30, c.b + 30)) continue;
      plan.dykes.push({ a: c.a, b: c.b });
      taken.push([c.a - 30, c.b + 30]);
    }
  }
  // Gutters: on the inside of the corners of the pass and the cedar woods
  // (the mountain roads), and outside the districts on the pass.
  {
    for (const n of corners) {
      const mid = n.index + (n.length >> 1);
      const k = kindAt(mid);
      if (n.severity > 4 || !(k ? k === 'passtop' || k === 'cedar' : b.id === 'touge')) continue;
      if (rng() > 0.7) continue;
      const a = n.index - 6;
      const e = n.index + n.length + 6;
      if (!open(a, e)) continue;
      const turn = turnBetween(r, Math.max(0, mid - 10), mid + 10);
      plan.gutters.push({ a, b: e, side: turn > 0 ? 1 : -1 });
    }
  }
}

/** Sheds and footbridges have their own streams: they are chosen late, once the ground is made. */
const SHED_SALT = 0x5ed0c11f;
const FOOT_SALT = 0x0f007b1d;

/**
 * Rock sheds and footbridges (Japan), chosen once the road's heights and the ground beside it
 * are final: `ground(i, side, off)` is the height `off` m from the road at sample i on `side`
 * (as `sideOf`), `ys` the road's. `open(a, e)` says whether samples [a, e] are free for one.
 *  - A rock shed only where the land rises SHED_RISE over the road within SHED_REACH on one
 *    side all along it (its wall goes there) and not on the other (its columns look out there).
 *  - A footbridge in a town, on a straight, where both stairs land on level verge.
 */
export function pickStructures(r: YardRoad, b: Biome, ys: ArrayLike<number>, kindAt: (i: number) => DistrictKind | null, ground: (i: number, side: number, off: number) => number, lo: number, hi: number, seed: number, open: (a: number, e: number) => boolean): { sheds: CoveredSpan[]; footbridges: Footbridge[] } {
  const sheds: CoveredSpan[] = [];
  const footbridges: Footbridge[] = [];
  if (b.family !== 'japan') return { sheds, footbridges };
  const sr = stream(seed, SHED_SALT);
  const rate = b.spans?.shed ?? 0;
  if (rate > 0) {
    // Which side (±1) is a hill at sample i, or 0: neither, or both.
    const seen = new Map<number, number>();
    const hillAtSide = (i: number): number => {
      let v = seen.get(i);
      if (v !== undefined) return v;
      const half = Math.max(r.halfAt(i), SHED_HALF);
      const up = (s: number) => [half + SHED_WALL + 2, half + 6, 12, SHED_REACH].some((o) => ground(i, s, Math.min(o, SHED_REACH)) - ys[i] >= SHED_RISE);
      const low = (s: number) => ground(i, s, half + 5) - ys[i] < 2;
      v = up(1) && low(-1) ? 1 : up(-1) && low(1) ? -1 : 0;
      seen.set(i, v);
      return v;
    };
    const cands: { a: number; b: number; hill: number; score: number }[] = [];
    for (let i = lo + 20; i < hi - 50; i += 4) {
      const hill = hillAtSide(i);
      const k = kindAt(i);
      if (!hill || (k && TOWN_DISTRICTS.includes(k))) continue;
      let e = i;
      while (e < i + 60 && e + 3 < hi && hillAtSide(e + 3) === hill) e += 3;
      if (e - i < 24 || !straight(r, i, e, 0.12)) continue;
      cands.push({ a: i, b: e, hill, score: e - i + sr() * 20 });
    }
    cands.sort((p, q) => q.score - p.score);
    const km = (hi - lo) / 1000;
    const want = Math.floor(rate * km) + (sr() < (rate * km) % 1 ? 1 : 0);
    for (const c of cands) {
      if (sheds.length >= want) break;
      if (sheds.some((h) => c.a < h.b + 90 && c.b > h.a - 90)) continue;
      if (!open(c.a - 10, c.b + 10) || !roomBeside(r, c.a, c.b, () => SHED_HALF + SHED_WALL + 2)) continue;
      // Every metre of it against the hill, not only where the scan looked.
      let all = true;
      for (let j = c.a; all && j <= c.b; j++) all = hillAtSide(j) === c.hill;
      if (all) sheds.push({ a: c.a, b: c.b, kind: 'shed', side: c.hill > 0 ? -1 : 1 });
    }
  }
  // Footbridges: one in each town the road passes through, a second in a long one.
  const fr = stream(seed, FOOT_SALT);
  const lands = (i: number): boolean => {
    for (const s of [-1, 1])
      for (let k = 0; k <= FOOT_RUN; k += 2) {
        const j = i + s * k;
        if (Math.abs(ground(j, s, r.halfAt(j) + FOOT_OFF) - ys[j]) > 0.6) return false;
      }
    return true;
  };
  const isTown = (i: number) => {
    const k = kindAt(i);
    return !!k && TOWN_DISTRICTS.includes(k);
  };
  for (let i = lo; i < hi; i++) {
    if (!isTown(i)) continue;
    let e = i;
    while (e + 1 < hi && isTown(e + 1)) e++;
    const cands: number[] = [];
    for (let j = i + 20; j <= e - 20; j += 4) {
      if (!straight(r, j - FOOT_RUN - 3, j + FOOT_RUN + 3, 0.03) || !open(j - FOOT_RUN - 6, j + FOOT_RUN + 6)) continue;
      if (sheds.some((h) => j > h.a - 40 && j < h.b + 40)) continue;
      if (lands(j) && roomBeside(r, j - FOOT_RUN, j + FOOT_RUN, (q) => r.halfAt(q) + FOOT_OFF + 1.5)) cands.push(j);
    }
    const want = e - i > 450 ? 2 : e - i > 120 ? 1 : 0;
    for (let n = 0; n < want && cands.length; n++) {
      const j = cands[Math.floor(fr() * cands.length)];
      footbridges.push({ i: j });
      for (let q = cands.length - 1; q >= 0; q--) if (Math.abs(cands[q] - j) < 220) cands.splice(q, 1);
    }
    i = e;
  }
  return { sheds, footbridges };
}

/** In a footbridge's footprint (its stairs on the verges)? Plots, scenery and street things keep off. */
export function inFootbridge(list: Footbridge[], near: number, dist: number, half: number): boolean {
  return dist < half + FOOT_OFF + FOOT_W && list.some((f) => Math.abs(near - f.i) <= FOOT_RUN + 3);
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
  for (const d of plan.dykes) if (j > d.a - 20 && j < d.b + 20 && base > DYKE_HALF) w = Math.min(w, base - (base - DYKE_HALF) * smoothstep(d.a - 20, d.a, j) * smoothstep(d.b + 20, d.b, j));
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
  for (const t of plan.torii) out.push({ index: t.a - 14, dir: 1, severity: 0, length: t.b - t.a, kind: 'torii' });
  for (const h of plan.sheds) out.push({ index: h.a - 14, dir: 1, severity: 0, length: h.b - h.a, kind: 'shed' });
  for (const c of plan.canyons) out.push({ index: c.a - 20, dir: 1, severity: 0, length: c.b - c.a, kind: 'canyon' });
  for (const q of plan.quays) {
    // "QUAY, FLAT OUT", and the corner it ends at.
    const exit = notes.find((n) => !n.kind && n.index > q.b - 10 && n.index < q.b + 40);
    const turn = exit ? `${exit.dir < 0 ? 'LEFT' : 'RIGHT'} ${exit.shape === 'square' ? 'SQUARE' : exit.shape === 'hairpin' ? 'HAIRPIN' : String(exit.severity)}` : '';
    out.push({ index: q.a - 20, dir: 1, severity: 0, length: q.b - q.a, kind: 'quay', extra: turn ? `QUAY, FLAT OUT, INTO ${turn}` : undefined });
  }
  return out;
}

/** The corners with oil on their inside are called "… OIL ON ROAD" (if nothing else is added). */
export function markSpills(plan: YardPlan, notes: PaceNote[]): void {
  for (const p of plan.spills) for (const n of notes) if (!n.kind && !n.extra && p.i >= n.index && p.i <= n.index + n.length) n.extra = 'OIL ON ROAD';
}

/**
 * "THROUGH GATE": the road passes under a gantry, conveyor or footbridge joining the
 * buildings either side (fabric links with `over`; pipes and arcades are too many to
 * call). One call at most every GATE_GAP m; none where `taken` (another call is there).
 */
export function gateCalls(links: { kind: string; over?: number; a: { x: number; z: number }; b: { x: number; z: number } }[], nearest: (x: number, z: number) => number, taken: (i: number) => boolean): PaceNote[] {
  const at = links.filter((l) => l.over !== undefined && (l.kind === 'gantry' || l.kind === 'conveyor' || l.kind === 'overpass')).map((l) => nearest((l.a.x + l.b.x) / 2, (l.a.z + l.b.z) / 2)).filter((i) => i >= 0).sort((p, q) => p - q);
  const out: PaceNote[] = [];
  let last = -Infinity;
  for (const i of at) {
    if (i - last < GATE_GAP || taken(i)) continue;
    last = i;
    out.push({ index: i - 30, dir: 1, severity: 0, length: 6, kind: 'gate' });
  }
  return out;
}

const GATE_GAP = 250;

/** The corners with a gutter on their inside are called "DON'T CUT" (if nothing else is added). */
export function markGutters(plan: YardPlan, notes: PaceNote[]): void {
  for (const g of plan.gutters) for (const n of notes) if (!n.kind && !n.extra && n.index === g.a + 6) n.extra = "DON'T CUT";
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
  for (const t of plan.torii) if (ok(t.a - 30, t.b + 30)) evenStretch(ys, t.a - from, t.b - from, 20);
  for (const d of plan.dykes) {
    if (!ok(d.a - 30, d.b + 30)) continue;
    evenStretch(ys, d.a - from, d.b - from, 25);
    for (let k = d.a - 20; k <= d.b + 20; k++) ys[k - from] += DYKE_RISE * smoothstep(d.a - 20, d.a, k) * smoothstep(d.b + 20, d.b, k);
  }
}

/** Calls that the plan's features make wrong: crests and jumps in halls, on pads, at rails. */
export function yardClear(plan: YardPlan, i: number): boolean {
  const on = (s: { a: number; b: number }, before: number, after: number) => i > s.a - before && i < s.b + after;
  return plan.halls.some((h) => on(h, 40, 20)) || plan.pads.some((p) => on(p, 20, 10)) || plan.rails.some((r) => Math.abs(i - r.i) < 30) || plan.raised.some((y) => on(y, 20, 20)) || plan.torii.some((t) => on(t, 30, 10)) || plan.sheds.some((h) => on(h, 40, 20)) || plan.dykes.some((d) => on(d, 25, 25));
}

/** Height of a roof over the road at a point `dist` from it by sample `near`, above the road (Infinity: none). */
export function roofOver(plan: YardPlan, near: number, dist: number, half: number): number {
  if (plan.halls.some((h) => near >= h.a - 2 && near <= h.b + 2 && dist < half + HALL_WALL + 0.2)) return HALL_ROOF;
  if (plan.sheds.some((h) => near >= h.a - 2 && near <= h.b + 2 && dist < half + SHED_WALL + 0.2)) return SHED_ROOF;
  if (plan.footbridges.some((f) => Math.abs(near - f.i) <= 1 && dist < half + FOOT_OFF - FOOT_W / 2)) return FOOT_CLEAR;
  return Infinity;
}

/** Inside a hall's or a rock shed's shell, or among a torii run's posts (plots keep off)? */
export function inShell(plan: YardPlan, near: number, dist: number, half: number): boolean {
  const on = (s: { a: number; b: number }) => near >= s.a - 2 && near <= s.b + 2;
  if (plan.canyons.some((c) => on(c) && dist < half + CANYON_GAP + 3.2)) return true;
  if (plan.quays.some((q) => on(q) && dist < half + BOLLARD_OFF + 1)) return true;
  if (inFootbridge(plan.footbridges, near, dist, half)) return true;
  return plan.halls.some((h) => on(h) && dist < half + HALL_WALL + 1.2) || plan.sheds.some((h) => on(h) && dist < half + SHED_WALL + 2) || plan.torii.some((t) => on(t) && dist < half + TORII_POST + 2.5);
}

/** What the car can hit of samples [a, b): hall walls, the hill wall and valley
 *  columns of the rock sheds, the torii posts. `side(i, s, off)` as `sideOf`. */
export function yardColliders(plan: YardPlan, r: { xs: ArrayLike<number>; zs: ArrayLike<number>; dxs: ArrayLike<number>; dzs: ArrayLike<number>; halfAt(i: number): number }, a: number, b: number): { x: number; z: number; r: number; h: number; tx?: number; tz?: number }[] {
  const out: { x: number; z: number; r: number; h: number; tx?: number; tz?: number }[] = [];
  const at = (i: number, s: number, off: number) => ({ x: r.xs[i] - r.dzs[i] * s * off, z: r.zs[i] + r.dxs[i] * s * off });
  for (const h of plan.halls)
    for (let i = Math.max(a, h.a); i <= Math.min(b - 1, h.b); i++) for (const s of [-1, 1]) out.push({ ...at(i, s, r.halfAt(i) + HALL_WALL + 0.4), r: 0.5, h: HALL_ROOF, tx: r.dxs[i], tz: r.dzs[i] });
  for (const h of plan.sheds) {
    const open = h.side ?? 1;
    for (let i = Math.max(a, h.a); i <= Math.min(b - 1, h.b); i++) {
      out.push({ ...at(i, -open, r.halfAt(i) + SHED_WALL + 0.4), r: 0.5, h: SHED_ROOF, tx: r.dxs[i], tz: r.dzs[i] });
      if ((i - h.a) % 5 === 0) out.push({ ...at(i, open, r.halfAt(i) + SHED_WALL), r: 0.35, h: SHED_ROOF });
    }
  }
  for (const f of plan.footbridges)
    for (const s of [-1, 1])
      for (let k = 0; k <= FOOT_RUN - 2; k += 1.25) {
        const i = Math.round(f.i + s * k);
        if (i >= a && i < b) out.push({ ...at(i, s, r.halfAt(i) + FOOT_OFF), r: 0.7, h: FOOT_DECK * (1 - k / FOOT_RUN) });
      }
  for (const t of plan.torii)
    for (let i = t.a; i <= t.b; i += TORII_STEP) if (i >= a && i < b) for (const s of [-1, 1]) out.push({ ...at(i, s, r.halfAt(i) + TORII_POST), r: 0.3, h: TORII_BEAM });
  for (const c of plan.canyons)
    for (let i = Math.max(a, c.a); i <= Math.min(b - 1, c.b); i++) for (const s of [-1, 1]) out.push({ ...at(i, s, r.halfAt(i) + CANYON_GAP + 0.5), r: 0.5, h: CANYON_H, tx: r.dxs[i], tz: r.dzs[i] });
  for (const q of plan.quays)
    for (const i of q.bollards) if (i >= a && i < b) out.push({ ...at(i, q.side, r.halfAt(i) + BOLLARD_OFF), r: 0.25, h: 0.8 });
  return out;
}

/** How far a wheel at `off` m across the road (signed as `sideOf`) by sample `near` drops into a gutter (m, ≤ 0). */
export function gutterDip(plan: YardPlan, near: number, off: number, half: number): number {
  for (const g of plan.gutters) {
    if (near < g.a || near > g.b || Math.sign(off) !== g.side) continue;
    const e = Math.abs(off) - half;
    if (e <= 0 || e >= GUTTER_W) return 0;
    // Two lips with the channel between: a wheel cutting the corner hits a kerb, drops in, and hits another.
    const R = 0.03;
    const W = GUTTER_W;
    const w = GUTTER_LIP_W;
    const up = smoothstep(0, R, e) * (1 - smoothstep(w, w + R, e)) + smoothstep(W - w - R, W - w, e) * (1 - smoothstep(W - R, W, e));
    return GUTTER_LIP * up * smoothstep(g.a, g.a + 4, near) * smoothstep(g.b, g.b - 4, near);
  }
  return 0;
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
