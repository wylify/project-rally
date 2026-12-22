// Shared definitions for the set pieces of a road: surface changes, fords,
// tunnels, rock arches, switchbacks and landmarks. stage.ts places them,
// featureMesh.ts and landmarkMesh.ts draw them.

import { BIOMES, TRIAL_BIOMES } from './biomes';
import type { Biome, SpanKind, Surface } from './biomes';
import { clamp, fbm, lerp, mulberry32, smoothstep } from './noise';

/** Surfaces a road can change to along the way. */
export type RoadKind = 'tarmac' | 'gravel' | 'sand' | 'concrete' | 'cobbles';

/** Sealed all over: no ruts, no loose edge, no mud lying in it. */
export const sealed = (k: string): boolean => k === 'tarmac' || k === 'concrete' || k === 'cobbles';

/** A change of surface: from this fraction of the stage on, the road is `kind`. */
export type SurfaceChange = [number, RoadKind];

export const ROAD_LOOK: Record<RoadKind, { color: number; color2: number; texture: 'tarmac' | 'gravel' | 'hardpack' }> = {
  tarmac: { color: 0x5a5a5e, color2: 0x48484c, texture: 'tarmac' },
  gravel: { color: 0x9a7f5c, color2: 0x7d6446, texture: 'gravel' },
  sand: { color: 0xd6ba86, color2: 0xc2a470, texture: 'hardpack' },
  concrete: { color: 0x8e8b83, color2: 0x7b7971, texture: 'tarmac' },
  cobbles: { color: 0x6a5f58, color2: 0x524a46, texture: 'tarmac' },
};

const NOMINAL: Record<RoadKind, Surface> = {
  tarmac: { name: 'tarmac', grip: 1.02, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0.008 },
  gravel: { name: 'gravel', grip: 0.82, rolling: 0.019, slipPeak: 0.18, falloff: 0.84, bumpiness: 0.025 },
  sand: { name: 'sand road', grip: 0.72, rolling: 0.036, slipPeak: 0.2, falloff: 0.86, bumpiness: 0.03 },
  concrete: { name: 'concrete', grip: 0.98, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0.008 },
  cobbles: { name: 'cobbles', grip: 0.9, rolling: 0.016, slipPeak: 0.16, falloff: 0.8, bumpiness: 0.02 },
};

/** The driving surface of `kind`, as wet or slippery as the dressed biome's own road. */
export function roadSurface(kind: RoadKind, dressed: Biome): Surface {
  const base = BIOMES.find((b) => b.id === dressed.id) ?? TRIAL_BIOMES.find((b) => b.id === dressed.id);
  const k = base ? Math.min(1.05, dressed.road.grip / base.road.grip) : 1;
  return { ...NOMINAL[kind], grip: NOMINAL[kind].grip * k };
}

/** What a bridge deck is paved with: never the loose road it carries on from. */
export type DeckKind = 'tarmac' | 'concrete';

const DECK: Record<DeckKind, Surface> = {
  tarmac: NOMINAL.tarmac,
  concrete: { name: 'concrete', grip: 0.98, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0.006 },
};

export const DECK_LOOK: Record<DeckKind, number> = { tarmac: 0x5a5a5e, concrete: 0x918e86 };

/** Loose roads that turn to mud when wet. */
const muddy = (b: Biome) => b.roadKind !== 'tarmac' && b.groundKind !== 'sand';

/** The deck's driving surface in the dressed biome's season and weather. The
 *  last word of the name says what it is (tires.ts, sound/world.ts). */
export function deckSurface(kind: DeckKind, b: Biome): Surface {
  // Winter snow lies over the deck as it does over the road.
  if (b.roadKind === 'snow') return { ...b.road, bumpiness: 0.012 };
  const as = (word: string, k: number): Surface => ({ ...DECK[kind], name: word ? `${word} ${kind}` : kind, grip: DECK[kind].grip * k });
  const cold = b.season === 'winter' && b.groundKind === 'snow' ? 0.84 : 1;
  const damp = (b.damp ?? 0) > 0.3 || (b.wet ?? 0) >= 0.2;
  if (b.precip === 'snow') return as('slushy', 0.72 * cold);
  if (b.precip === 'rain') return muddy(b) ? as('muddy', 0.76 * cold) : as('wet', 0.8 * cold);
  if (cold < 1) return as('cold', cold);
  if (b.season === 'autumn' && (b.leaves ?? 0) > 0.5) return muddy(b) ? as('muddy', 0.88) : as('leafy', 0.91);
  if (damp) return muddy(b) ? as('muddy', 0.9) : as('damp', 0.93);
  // Dry: sand or dust carried on from the land around.
  if (b.groundKind === 'sand') return as('sandy', 0.93);
  return as(muddy(b) ? 'dusty' : '', muddy(b) ? 0.96 : 1);
}

/** Water to drive through: named like a puddle, so it sounds and splashes like
 *  one. Its pull on the wheels comes mostly from wading (see `wadeDrag`), which
 *  grows with depth and speed; rolling here is just the wet bed underneath. */
export const FORD_WATER: Surface = { name: 'puddle', grip: 0.68, rolling: 0.035, slipPeak: 0.19, falloff: 0.85, bumpiness: 0.02 };
export const SURF_WATER: Surface = { name: 'puddle', grip: 0.55, rolling: 0.17, slipPeak: 0.21, falloff: 0.85, bumpiness: 0.025 };

export interface Ford {
  /** Road sample in the middle of the water. */
  i: number;
  cx: number;
  cz: number;
  dx: number;
  dz: number;
  /** Water level and stream bed height where the creek crosses the road. */
  level: number;
  floor: number;
  /** The creek either side of the road, a point every CREEK_STEP m along it
   *  (index CREEK_N is on the road, lower indices to its left): where it runs,
   *  its bed, its water level and the half width of the water (0 = none). */
  px: Float32Array;
  pz: Float32Array;
  bed: Float32Array;
  lvl: Float32Array;
  half: Float32Array;
  /** How fully the bed is dug at each point: 1 along the creek, fading to 0
   *  at its ends, where the channel runs out into the land. */
  wet: Float32Array;
  /** Within this many metres of the road it is the pool over the road. */
  pool: number;
  /** Half width of the road through it. */
  hw: number;
  /** How far the pool runs along the road behind and ahead of the middle
   *  (to where the road climbs out of it, or where it would spill over). */
  back: number;
  ahead: number;
  /** Bounds of everything it digs. */
  box: [number, number, number, number];
}

/** Half the length of road a ford's pool can cover (the road's dip decides how
 *  much it does: the water is drawn only where the ground lies under it). */
export const FORD_HALF = 20;
/** How far a ford's creek can run either side of the road. */
export const FORD_REACH = 120;
export const CREEK_STEP = 2;
export const CREEK_N = FORD_REACH / CREEK_STEP;
/** A creek ends this far from any other part of the road: the ground within
 *  20 m of a road is that road's, and the creek's bed and banks need room
 *  beyond it. */
export const CREEK_CLEAR = 28;
/** How deep the water stands over the road at the bottom of a ford's dip:
 *  over the tyres' sidewalls, well short of the hubs. */
export const FORD_DEPTH = 0.13;

/**
 * Deceleration (m/s²) of a wheel's share of the car wading `depth` m of water
 * at `speed` m/s: the water piles up against the tyre, so it grows with depth
 * and with the square of speed. Crawling through barely notices; hitting it at
 * 100 km/h is a hard shove (and a lurch toward whichever side is deeper).
 */
export function wadeDrag(depth: number, speed: number): number {
  return Math.min(8, 0.065 * Math.min(depth, 0.5) * speed * speed);
}

/** Half width of the stream bed dug beside the road. */
const POOL_HALF = 3.5;
/** Water over the road's dip reaches this far past the road's edge; the ground
 *  beyond it is banked up to hold it in. */
export const POOL_EDGE = 3.5;
/** Raised banks stand this far above the water they hold. */
const LIP = 0.14;
/** Raised banks are flat this far out before sloping down: wider than a
 *  diagonal of the terrain grid, so the grid cannot sag under the water's edge. */
const BANK_TOP = 3.8;

/** Half width of the channel dug for water `half` wide: never narrower than
 *  the terrain grid (2.5 m) can draw, or the water would sit on the ground. */
export function channelHalf(half: number): number {
  return Math.max(half + 0.5, 2.6);
}

/**
 * The creek through a ford. Water runs downhill: from a spring on the higher
 * side down its valley into the pool on the road, and on down the lower side
 * along the low ground, its bed a little below the land (never a ruled trench
 * across a hillside). Where it would have to run uphill it stops.
 * `ground` is the land, `roadY` the road's height in the dip, `hw` its half
 * width; `nearRoad` says whether a point is close to some other part of the road;
 * `road(k)` is the road's height k samples (metres) on from the middle, if known.
 * Also returns how far it runs either side, and how deep it had to cut.
 */
export function makeCreek(
  at: { i: number; cx: number; cz: number; dx: number; dz: number },
  roadY: number,
  hw: number,
  ground: (x: number, z: number) => number,
  nearRoad?: (x: number, z: number) => boolean,
  road?: (k: number) => number,
): { ford: Ford; up: number; down: number; cut: number } {
  const N = CREEK_N;
  const M = 2 * N + 1;
  // The pool fills the road's dip up to where it would spill: on a road that
  // runs on downhill past the dip, no higher than the dip's lip on that side.
  const floor = roadY - 0.04;
  let level = roadY + FORD_DEPTH;
  const reach = [FORD_HALF, FORD_HALF];
  if (road)
    for (const dir of [-1, 1]) {
      let peak = -Infinity;
      let at = FORD_HALF;
      for (let k = 0; k <= FORD_HALF; k++) {
        const y = road(dir * k);
        if (y > peak) {
          peak = y;
          at = k;
        }
        if (y >= roadY + FORD_DEPTH) break;
      }
      level = Math.min(level, peak - 0.02);
      reach[dir < 0 ? 0 : 1] = Math.min(FORD_HALF, at + 1.5);
    }
  level = Math.max(level, floor + 0.1);
  const f: Ford = {
    ...at,
    level,
    floor,
    back: reach[0],
    ahead: reach[1],
    px: new Float32Array(M),
    pz: new Float32Array(M),
    bed: new Float32Array(M),
    lvl: new Float32Array(M),
    half: new Float32Array(M),
    wet: new Float32Array(M),
    pool: hw + 6,
    hw,
    box: [Infinity, Infinity, -Infinity, -Infinity],
  };
  const rng = mulberry32(at.i * 7919 + 13);
  /** The ground as it will be: the road's embankment blends into the land. */
  const G = (x: number, z: number, a: number) => lerp(roadY, ground(x, z), smoothstep(hw + 2.2, 38, a));
  // Which way the land falls across the road.
  const nx = at.dz;
  const nz = -at.dx;
  let lo = 0;
  let hi = 0;
  for (let s = 30; s <= 90; s += 15) {
    lo += ground(at.cx - nx * s, at.cz - nz * s);
    hi += ground(at.cx + nx * s, at.cz + nz * s);
  }
  const down = hi < lo ? 1 : -1;
  const width = 0.9 + rng() * 0.8;
  const len = [0, 0];
  let cut = 0;
  f.px[N] = at.cx;
  f.pz[N] = at.cz;
  f.bed[N] = f.floor;
  f.lvl[N] = f.level;
  f.half[N] = POOL_HALF;
  for (const side of [down, -down]) {
    const downstream = side === down;
    let x = at.cx;
    let z = at.cz;
    let ux = nx * side;
    let uz = nz * side;
    let prev = f.floor;
    let ended = false;
    let a = 0;
    for (let k = 1; k <= N; k++) {
      const idx = N + side * k;
      if (!ended) {
        // Straight off the road, then along the low ground: of a few ways
        // ahead, the one where the land lies lowest (the valley floor).
        if (a > f.pool + 4) {
          let best = Infinity;
          let bx = ux;
          let bz = uz;
          for (const turn of [-0.5, -0.25, 0, 0.25, 0.5]) {
            const c = Math.cos(turn);
            const sn = Math.sin(turn);
            const tx = ux * c - uz * sn;
            const tz = ux * sn + uz * c;
            // Keep heading away from the road.
            if (tx * nx * side + tz * nz * side < 0.25) continue;
            const g = ground(x + tx * 7, z + tz * 7) + Math.abs(turn) * 0.35;
            if (g < best) {
              best = g;
              bx = tx;
              bz = tz;
            }
          }
          // Not too sharply: a creek bends, it does not zigzag.
          ux = ux * 0.6 + bx * 0.4;
          uz = uz * 0.6 + bz * 0.4;
          const l = Math.hypot(ux, uz) || 1;
          ux /= l;
          uz /= l;
        }
        x += ux * CREEK_STEP;
        z += uz * CREEK_STEP;
        a += CREEK_STEP;
        if (a > f.pool + 10 && nearRoad?.(x, z)) ended = true;
      }
      f.px[idx] = x;
      f.pz[idx] = z;
      if (ended) {
        f.bed[idx] = prev;
        f.lvl[idx] = prev;
        continue;
      }
      if (a <= f.pool) {
        f.bed[idx] = f.floor;
        f.lvl[idx] = f.level;
        f.half[idx] = POOL_HALF;
        continue;
      }
      // The channel sits this far below the land; shallower right by the road.
      const depth = 0.04 + 0.46 * smoothstep(f.pool, f.pool + 12, a) + 0.3 * smoothstep(f.pool, f.pool + 30, a);
      const want = G(x, z, a) - depth;
      let bed: number;
      if (downstream) {
        // Always a little lower; through a rise it has to cut.
        bed = Math.min(prev - 0.01 * CREEK_STEP, want);
        if (want - bed > 1.8) ended = true;
        else cut = Math.max(cut, want - bed);
      } else {
        // Never lower than below it; a dip in the land ends it at a spring.
        if (want < prev - 0.3) ended = true;
        bed = Math.max(prev, Math.min(want, prev + 0.45 * CREEK_STEP));
      }
      if (ended) {
        f.bed[idx] = prev;
        f.lvl[idx] = prev;
        continue;
      }
      prev = bed;
      len[downstream ? 0 : 1] = a;
      f.bed[idx] = bed;
      // Spreads out into the pool by the road, a brook further off.
      f.half[idx] = lerp(POOL_HALF, width * (1 + (downstream ? a * 0.003 : 0)), smoothstep(f.pool, f.pool + 12, a));
      // Out of the pool without a step: from its level down (or up) to the brook's.
      const own = bed + lerp(0.24, 0.15, smoothstep(f.pool, f.pool + 30, a));
      f.lvl[idx] = Math.max(bed + 0.1, lerp(f.level, own, smoothstep(f.pool, f.pool + 14, a)));
    }
  }
  // The water peters out toward both ends.
  for (const side of [down, -down]) {
    const L = len[side === down ? 0 : 1];
    for (let k = 1; k <= N; k++) {
      const a = k * CREEK_STEP;
      const idx = N + side * k;
      if (a > L) f.half[idx] = 0;
      else if (a > f.pool) f.half[idx] *= 0.35 + 0.65 * smoothstep(L, L - 22, a);
      // The channel runs out into the land over the last stretch.
      f.wet[idx] = a > L ? 0 : smoothstep(L, L - 14, a);
    }
  }
  f.wet[N] = 1;
  // The water level never climbs downstream (a lip of land would hold it back).
  for (let k = 1; k <= N; k++) {
    const idx = N + down * k;
    if (f.half[idx] <= 0) break;
    f.lvl[idx] = Math.min(f.lvl[idx], f.lvl[idx - down]);
  }
  for (let k = 0; k < M; k++) {
    if (f.half[k] <= 0 && k !== N) continue;
    f.box[0] = Math.min(f.box[0], f.px[k] - 16);
    f.box[1] = Math.min(f.box[1], f.pz[k] - 16);
    f.box[2] = Math.max(f.box[2], f.px[k] + 16);
    f.box[3] = Math.max(f.box[3], f.pz[k] + 16);
  }
  return { ford: f, up: len[1], down: len[0], cut };
}

/** The point of the creek nearest (x, z): its bed, level and half width there,
 *  how far off its centre line (x, z) is, and how far along from the road. */
interface CreekHit {
  bed: number;
  lvl: number;
  half: number;
  wet: number;
  off: number;
  a: number;
}
const HIT: CreekHit = { bed: 0, lvl: 0, half: 0, wet: 0, off: 0, a: 0 };

function creekHit(f: Ford, x: number, z: number): CreekHit | null {
  if (x < f.box[0] || z < f.box[1] || x > f.box[2] || z > f.box[3]) return null;
  let best = Infinity;
  let bk = -1;
  let bt = 0;
  for (let k = 0; k < 2 * CREEK_N; k++) {
    if (f.half[k] <= 0 && f.half[k + 1] <= 0) continue;
    const ax = f.px[k];
    const az = f.pz[k];
    const ex = f.px[k + 1] - ax;
    const ez = f.pz[k + 1] - az;
    const l2 = ex * ex + ez * ez || 1;
    const t = clamp(((x - ax) * ex + (z - az) * ez) / l2, 0, 1);
    const d = (ax + ex * t - x) ** 2 + (az + ez * t - z) ** 2;
    if (d < best) {
      best = d;
      bk = k;
      bt = t;
    }
  }
  if (bk < 0) return null;
  const h0 = f.half[bk];
  const h1 = f.half[bk + 1];
  HIT.bed = lerp(f.bed[bk], f.bed[bk + 1], bt);
  HIT.lvl = lerp(f.lvl[bk], f.lvl[bk + 1], bt);
  HIT.half = h0 > 0 && h1 > 0 ? lerp(h0, h1, bt) : 0;
  HIT.wet = lerp(f.wet[bk], f.wet[bk + 1], bt);
  HIT.off = Math.sqrt(best);
  HIT.a = Math.abs(bk + bt - CREEK_N) * CREEK_STEP;
  return HIT;
}

/** Across the road from the middle of the ford, and how far along the road
 *  past the end of its pool (negative: beside the pool). */
function fordLocal(f: Ford, x: number, z: number): [number, number] {
  const ex = x - f.cx;
  const ez = z - f.cz;
  const u = ex * f.dx + ez * f.dz;
  return [Math.abs(ex * f.dz - ez * f.dx), u < 0 ? -u - f.back : u - f.ahead];
}

/**
 * The ground `h` at (x, z) with the ford's stream bed dug into it, and banked
 * up wherever the land beside the water lies lower than it, so the water is
 * always held in by ground (never a sheet standing in the air). The road
 * itself keeps its own dip.
 */
export function creekGround(f: Ford, x: number, z: number, h: number): number {
  const [across, along] = fordLocal(f, x, z);
  const offRoad = smoothstep(f.hw, f.hw + 2.5, across);
  if (offRoad <= 0) return h;
  let out = h;
  let inBed = false;
  const w = creekHit(f, x, z);
  if (w && w.half > 0.05) {
    const C = channelHalf(w.half);
    const bank = 2.5 + w.half * 0.5;
    if (w.off < C + bank + 6) {
      const rim = w.lvl + LIP;
      let y: number;
      if (w.off <= C) {
        // A flat-bottomed bed (wide enough for the grid to hold) rising to the rim.
        y = w.bed + (rim - w.bed) * (w.off / C) ** 3 + fbm(x / 4, z / 4, f.i, 2) * 0.06 * (1 - w.off / C);
        inBed = w.off < C * 0.95;
      } else if (h >= rim) y = lerp(rim, h, smoothstep(C, C + bank, w.off));
      // Lower land: a levee, flat a little way then sloping down to it.
      else y = Math.max(h, rim - 0.3 * Math.max(0, w.off - C - BANK_TOP));
      out = lerp(h, y, offRoad * w.wet);
    }
  }
  // Banks around the pool over the road, where the land beside it is lower.
  if (!inBed && along < 8) {
    const past = Math.max(across - f.hw - POOL_EDGE + 1, along);
    if (past > 0) out = Math.max(out, lerp(out, f.level + LIP - 0.3 * Math.max(0, past - BANK_TOP), offRoad));
  }
  return out;
}

/** The water level over (x, z) if it is in the ford's pool or creek
 *  (whatever the ground there), else NaN. */
export function creekLevel(f: Ford, x: number, z: number): number {
  const [across, along] = fordLocal(f, x, z);
  // The road's own dip, edge to edge.
  if (across <= f.hw + POOL_EDGE && along < 0) return f.level;
  const w = creekHit(f, x, z);
  if (!w || w.half <= 0.05 || w.off > channelHalf(w.half)) return NaN;
  return w.lvl;
}

/** Is (x, z) within `r` of the ford's water (its pool or its creek)? */
export function nearFord(f: Ford, x: number, z: number, r: number): boolean {
  const [across, along] = fordLocal(f, x, z);
  if (across <= f.hw + POOL_EDGE + r && along < r) return true;
  const w = creekHit(f, x, z);
  return !!w && w.half > 0.05 && w.off < channelHalf(w.half) + r;
}

/** How deep the ford's water stands over (x, z) with the ground at `h` (0: dry). */
export function creekDepth(f: Ford, x: number, z: number, h: number): number {
  const l = creekLevel(f, x, z);
  return l - 0.02 > h ? l - h : 0;
}

/** Is (x, z), with the ground at `h`, under the ford's water? */
export function inCreek(f: Ford, x: number, z: number, h: number): boolean {
  const l = creekLevel(f, x, z);
  return h < l - 0.02;
}

/** Unit vector along the creek at point k (pointing away from index 0). */
export function creekDir(f: Ford, k: number): { x: number; z: number } {
  const a = clamp(k - 1, 0, 2 * CREEK_N);
  const b = clamp(k + 1, 0, 2 * CREEK_N);
  const x = f.px[b] - f.px[a];
  const z = f.pz[b] - f.pz[a];
  const l = Math.hypot(x, z) || 1;
  return { x: x / l, z: z / l };
}

/** Spots along the creek's banks where trees and bushes grow. */
export function creekBanks(f: Ford, rng: () => number, put: (x: number, z: number, tree: boolean) => void): void {
  for (let k = 0; k <= 2 * CREEK_N; k++) {
    const a = Math.abs(k - CREEK_N) * CREEK_STEP;
    if (a < f.pool + 8 || f.half[k] <= 0.05 || rng() > 0.55) continue;
    const u = creekDir(f, k);
    const off = (rng() < 0.5 ? -1 : 1) * (f.half[k] + 1.8 + rng() * rng() * 7);
    put(f.px[k] - u.z * off, f.pz[k] + u.x * off, rng() < 0.45);
  }
}

export interface Span {
  a: number;
  b: number;
}

/** A covered span over the road that is not a tunnel through a hill: a
 *  factory hall, a row of torii, a rock shed open to the valley (era 2). */
export interface CoveredSpan extends Span {
  kind: SpanKind;
  /** Side the open face looks out to (rock sheds), +1 right / -1 left. */
  side?: 1 | -1;
}

/** Tunnel walls stand this far outside the road's edge. */
export const TUNNEL_WALL = 1.6;
/** Ground over a tunnel, above the road, and the highest point of the vault. */
export const TUNNEL_TOP = 9.5;
export const TUNNEL_VAULT = 5.6;
/** Ground beside a tunnel stays at road level out to here (beyond the edge). */
export const TUNNEL_CUT = 4.2;

/** How far a tunnel's hill runs on past each mouth, and spreads to either side at most. */
export const HILL_TAIL = 52;
export const HILL_REACH = 180;

/**
 * The hill a tunnel bores through. A tunnel only makes sense under ground that
 * stands high all round it, so its hill spreads wide to both sides and slopes
 * down past both mouths: the road runs into it along a rock cutting.
 */
export interface TunnelHill {
  a: number;
  b: number;
  /** Middle of the bore and the road's direction there. */
  cx: number;
  cz: number;
  dx: number;
  dz: number;
  /** From the middle to each mouth, m. */
  half: number;
  /** Road height at the middle and its grade along the bore. */
  y0: number;
  slope: number;
  /** Highest the hill stands over the road, and how far it spreads, to the [right, left]. */
  peak: [number, number];
  reach: [number, number];
  seed: number;
  /** How far it runs on past each end (default HILL_TAIL) and how high it stands right beside the road (default TUNNEL_TOP). */
  tail?: number;
  top?: number;
}

type RoadSamples = { xs: ArrayLike<number>; zs: ArrayLike<number>; ys: ArrayLike<number>; dxs: ArrayLike<number>; dzs: ArrayLike<number> };

/**
 * The hill over the tunnel at samples a..b of a road with `count` samples.
 * It shrinks on a side where another part of the road passes close by, so it
 * never buries the road.
 */
export function makeTunnelHill(road: RoadSamples, a: number, b: number, count: number, seed: number): TunnelHill {
  const m = (a + b) >> 1;
  const cx = road.xs[m];
  const cz = road.zs[m];
  // The bore runs from mouth to mouth (the road is all but straight there).
  let dx = road.xs[b] - road.xs[a];
  let dz = road.zs[b] - road.zs[a];
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;
  const half = len / 2;
  const rng = mulberry32(seed * 977 + m * 131 + 7);
  const reach: [number, number] = [HILL_REACH * (0.7 + rng() * 0.3), HILL_REACH * (0.7 + rng() * 0.3)];
  const tall = TUNNEL_TOP + 9 + rng() * 15;
  // One shoulder usually stands higher: a spur off higher ground.
  const lean = rng();
  const peak: [number, number] = [tall * (0.75 + lean * 0.35), tall * (1.1 - lean * 0.35)];
  const pad = HILL_TAIL + 40;
  for (let j = 0; j < count; j += 2) {
    if (j >= a - pad && j <= b + pad) continue;
    const ex = road.xs[j] - cx;
    const ez = road.zs[j] - cz;
    const u = ex * dx + ez * dz;
    if (Math.abs(u) > half + HILL_TAIL + 25) continue;
    const v = ex * dz - ez * dx;
    const s = v >= 0 ? 1 : 0;
    reach[s] = Math.min(reach[s], Math.max(45, Math.abs(v) - 32));
  }
  // A narrower hill is a lower one, so its slopes stay climbable to the eye.
  for (const s of [0, 1]) peak[s] = TUNNEL_TOP + (peak[s] - TUNNEL_TOP) * Math.min(1, reach[s] / 110);
  return { a, b, cx, cz, dx, dz, half, y0: road.ys[m], slope: (road.ys[b] - road.ys[a]) / Math.max(1, b - a), peak, reach, seed: seed + m };
}

/** Height of a rock arch's opening over the road. */
export const ARCH_TOP = 7.4;

/**
 * The rock fin a natural arch is the last of: a narrow ridge across the road at
 * sample i, as high as the arch right beside it and higher further out, so the
 * road runs through a gap in it under the arch.
 */
export function makeArchRidge(road: RoadSamples, i: number, count: number, seed: number): TunnelHill {
  const h = makeTunnelHill(road, i - 2, i + 2, count, seed + 4111);
  const rng = mulberry32(seed * 613 + i * 37 + 3);
  h.tail = 8 + rng() * 5;
  h.top = ARCH_TOP + 1;
  for (const s of [0, 1]) {
    h.reach[s] = Math.min(h.reach[s], 34 + rng() * 26);
    h.peak[s] = h.top + 3 + rng() * 9 * Math.min(1, h.reach[s] / 50);
  }
  return h;
}

/** Result of `hillAt`: the hill's ground, the road height it stands on, and its hold (0..1). */
export interface HillGround {
  rise: number;
  base: number;
  w: number;
  /** Metres beyond the nearer mouth (0 over the bore). */
  out: number;
}

/** The tunnel hill's ground at (x, z), or false where it leaves the land alone. */
export function hillAt(h: TunnelHill, x: number, z: number, g: HillGround): boolean {
  const ex = x - h.cx;
  const ez = z - h.cz;
  const u = ex * h.dx + ez * h.dz;
  const out = Math.max(0, Math.abs(u) - h.half - 2);
  const tail0 = h.tail ?? HILL_TAIL;
  if (out > tail0) return false;
  const v = ex * h.dz - ez * h.dx;
  const s = v >= 0 ? 1 : 0;
  const av = Math.abs(v);
  const reach = h.reach[s];
  if (av > reach) return false;
  // Ends and flanks wander, so the hill is no ruled block.
  const tail = tail0 * (0.72 + 0.28 * (fbm(v / 34, 1.7, h.seed + 5, 2) * 0.5 + 0.5));
  const w = (1 - smoothstep(0, tail, out)) * (1 - smoothstep(reach * (0.45 + 0.15 * fbm(u / 40, 3.3, h.seed + 9, 2)), reach, av));
  if (w <= 0) return false;
  // Earth over the vault right beside the road, rising to the hill's shoulder.
  const top = h.top ?? TUNNEL_TOP;
  const shoulder = smoothstep(12, Math.max(30, Math.min(60, reach * 0.5)), av);
  g.rise = top + (h.peak[s] - top) * shoulder + fbm(x / 38, z / 38, h.seed, 3) * 4 * smoothstep(10, 40, av);
  g.base = h.y0 + h.slope * clamp(u, -h.half, h.half);
  g.w = w;
  g.out = out;
  return true;
}

/** A stretch of switchbacks climbing one slope. */
export interface Switchbacks {
  a: number;
  b: number;
  /** Sample ranges of the separate legs (split in the middle of the hairpins). */
  legs: Span[];
  /** Centre of the slope, and the unit vector pointing uphill. */
  x: number;
  z: number;
  ux: number;
  uz: number;
  /** Height gained from the first hairpin to the last. */
  rise: number;
  /** Distance uphill that the slope covers. */
  depth: number;
}

export interface Landmark {
  kind: 'windmill' | 'ruin' | 'pier' | 'harbour' | 'pillar' | 'summit' | 'pagoda' | 'temple' | 'market';
  x: number;
  z: number;
  /** Yaw of the landmark's +z (a pier points out to sea). */
  rot: number;
  seed: number;
  /** Radius, for those that come in sizes (karst pillars). */
  size?: number;
  /** Height, likewise. */
  height?: number;
}

/** Radius kept clear of trees and growth round a landmark. */
export function landmarkClear(m: Landmark): number {
  switch (m.kind) {
    case 'harbour':
      return 26;
    case 'ruin':
      return 13;
    case 'pillar':
      return (m.size ?? 20) + 3;
    case 'pagoda':
      return 10;
    case 'temple':
      return 24;
    case 'market':
      return 11;
    default:
      return 6;
  }
}

/**
 * Road height to blend toward between two switchback legs: each keeps its own
 * level shelf and the bank between them slopes evenly from one to the other,
 * instead of stepping where the nearest leg changes.
 */
export function legHeight(road: { xs: ArrayLike<number>; zs: ArrayLike<number>; ys: ArrayLike<number>; halfAt(i: number): number }, legs: Span[], x: number, z: number, fallback: number): number {
  let d1 = Infinity;
  let d2 = Infinity;
  let i1 = -1;
  let i2 = -1;
  for (const leg of legs) {
    let best = Infinity;
    let at = -1;
    for (let k = leg.a; k <= leg.b; k++) {
      const d = (road.xs[k] - x) ** 2 + (road.zs[k] - z) ** 2;
      if (d < best) {
        best = d;
        at = k;
      }
    }
    if (best < d1) {
      d2 = d1;
      i2 = i1;
      d1 = best;
      i1 = at;
    } else if (best < d2) {
      d2 = best;
      i2 = at;
    }
  }
  if (i1 < 0 || i2 < 0 || d1 > 40 * 40) return fallback;
  const a = Math.max(0, Math.sqrt(d1) - road.halfAt(i1) - 2.2);
  const b = Math.max(0, Math.sqrt(d2) - road.halfAt(i2) - 2.2);
  return a + b < 0.01 ? (road.ys[i1] + road.ys[i2]) / 2 : (road.ys[i1] * b + road.ys[i2] * a) / (a + b);
}

/** What the set-piece meshes need of a road: a stage or the streamed endless one. */
export interface RoadLike {
  readonly biome: Biome;
  xs: number[];
  zs: number[];
  ys: number[];
  dxs: number[];
  dzs: number[];
  halfAt(i: number): number;
  /** Terrain height. */
  groundAt(x: number, z: number): number;
}
