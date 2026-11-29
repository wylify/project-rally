// Endless / procedural rally: a road that is generated, finalised and carved
// into the ground a little ahead of the car, and forgotten again behind it.
//
// The ground is a sparse grid of square tiles (2.5 m cells, 160 m per tile)
// created only near the road. The centreline is global (index = metres from
// the start) so pace notes, progress and splits work as on a fixed stage.
// The run is split into sectors; each sector has its own time of day and
// weather, blended smoothly across the sector boundaries. The biome stays.
//
// Rendering lives in endlessMesh.ts; this file is pure data and physics.

import type { Biome, Surface } from './biomes';
import { clamp, fbm, lerp, mulberry32, smoothstep, valueNoise } from './noise';
import { Coast, SEA_LEVEL, SHORE_KEEP, reliefFor } from './coast';
import { FORD_HALF, FORD_REACH, FORD_WATER, HILL_REACH, HILL_TAIL, SURF_WATER, TUNNEL_CUT, TUNNEL_VAULT, TUNNEL_WALL, hillAt, legHeight, makeTunnelHill } from './features';
import type { HillGround, TunnelHill } from './features';
import type { Ford, Landmark, Span, Switchbacks } from './features';
import { forestAtFor, iceAtFor, terrainRawFor } from './stage';
import { easeFromStart, easeToGantry, forestEdgeAt, roadHalfAt, scatterRoadside } from './scenery';
import type { Obstacle, PaceNote, Prop, Rail, SurfaceSample, Track } from './stage';
import { TIMES, applyConditions, conditionsFor } from './weather';
import type { Conditions, TimeOfDay, Weather } from './weather';

export const CELL = 2.5;
export const TILE = 64; // cells per tile side
export const TILE_M = TILE * CELL;
const TV = TILE + 1; // vertices per tile side
const STAMP_RADIUS = 42;
const HILL: HillGround = { rise: 0, base: 0, w: 0, out: 0 };
/** Terrain tiles exist this far from the road. */
const NEAR_R = 170;
/** Content is placed in pieces of this many centreline samples. */
export const PIECE = 250;
const START = 25;
/** Set pieces are chosen one stretch of road this long at a time. */
const SLOT = 500;
/** How far back the generator may tear up road to get out of a dead end. Road
 *  this close to the furthest point reached is not final yet. */
const LOOKBACK = 2000;
/** Mountains rise beyond this distance from the guide line the road follows. */
export const CORRIDOR = 700;

export type Species = 'pine' | 'leafy' | 'birch' | 'cactus' | 'shrub' | 'palm';

export interface EObstacle extends Obstacle {
  owner: number;
  sp?: Species;
  bright?: number;
}

export interface EndlessConfig {
  /** Undressed biome; its seed is replaced by the run seed. */
  biome: Biome;
  seed: number;
  time: TimeOfDay | 'random';
  weather: Weather | 'random';
  /** Total length in km; 0 = forever. */
  lengthKm: number;
  sectorKm: number;
  /** Ultra hilly route. */
  ultra?: boolean;
  /** Time of day and weather evolve from sector to sector. */
  changing: boolean;
}

export class Tile {
  readonly key: number;
  readonly ti: number;
  readonly tj: number;
  readonly x0: number;
  readonly z0: number;
  readonly raw = new Float32Array(TV * TV);
  readonly height = new Float32Array(TV * TV);
  readonly dist = new Float32Array(TV * TV).fill(1e9); // stamp distance
  readonly pdist = new Float32Array(TV * TV).fill(1e9); // true perpendicular distance
  readonly nearest = new Int32Array(TV * TV).fill(-1);
  heightsDirty = true;
  /** Bumped whenever something the tile's mesh depends on changes. */
  version = 0;
  /** Range of centreline samples that came within NEAR_R of the tile. */
  reachMin = Infinity;
  reachMax = -1;
  populated = false;
  trees: EObstacle[] = [];
  scrub: { x: number; z: number; s: number; r: number }[] = [];

  constructor(key: number, ti: number, tj: number, land: (x: number, z: number) => number) {
    this.key = key;
    this.ti = ti;
    this.tj = tj;
    this.x0 = ti * TILE_M;
    this.z0 = tj * TILE_M;
    for (let j = 0; j < TV; j++)
      for (let i = 0; i < TV; i++) {
        const h = land(this.x0 + i * CELL, this.z0 + j * CELL);
        this.raw[j * TV + i] = h;
        this.height[j * TV + i] = h;
      }
  }
}

export interface Piece {
  index: number;
  a: number; // first sample
  b: number; // last sample (inclusive, shared with the next piece)
  props: Prop[];
  tapes: [number, number, number, number][];
  obstacles: EObstacle[];
  /** Guard rails (along switchbacks). */
  rails: Rail[];
  landmarks: Landmark[];
  version: number;
}

const tileKey = (ti: number, tj: number) => (ti + 32768) * 65536 + (tj + 32768);
const obsKey = (i: number, j: number) => (i + 500000) * 1000000 + (j + 500000);

/** Next sector's conditions: time moves on now and then, weather wanders. */
function evolve(c: Conditions, b: Biome, rnd: () => number, sectorKm: number): Conditions {
  let time = c.time;
  if (rnd() < Math.min(0.8, 0.2 + sectorKm * 0.18)) time = TIMES[(TIMES.indexOf(time) + 1) % TIMES.length];
  const P: Record<Weather, [Weather, number][]> = {
    clear: [['clear', 0.5], ['cloudy', 0.35], ['fog', 0.15]],
    cloudy: [['clear', 0.3], ['cloudy', 0.3], ['precip', 0.3], ['fog', 0.1]],
    fog: [['fog', 0.35], ['cloudy', 0.4], ['clear', 0.25]],
    precip: [['precip', 0.45], ['cloudy', 0.45], ['fog', 0.1]],
  };
  let weather = c.weather;
  if (rnd() < Math.min(0.85, 0.35 + sectorKm * 0.2)) {
    let r = rnd();
    for (const [w, p] of P[c.weather]) {
      if ((r -= p) <= 0) {
        weather = w;
        break;
      }
    }
  }
  return conditionsFor(b, time, weather);
}

export class EndlessTrack implements Track {
  readonly base: Biome; // undressed, with the run seed
  readonly cfg: EndlessConfig;
  /** The sea beside the road (coastal and beach biomes). */
  readonly coast: Coast | null;
  /** Dressed for the first sector (what HUD / generic code reads). */
  biome: Biome;
  xs: number[] = [];
  zs: number[] = [];
  ys: number[] = [];
  dxs: number[] = [];
  dzs: number[] = [];
  notes: PaceNote[] = [];
  startIndex = START;
  finishIndex: number;
  checkpoints: number[] = [];
  // ---- set pieces
  fords: Ford[] = [];
  tunnels: Span[] = [];
  /** The hill over each tunnel. */
  private hills: TunnelHill[] = [];
  /** Road samples with a rock arch over them. */
  arches: number[] = [];
  switchbacks: Switchbacks[] = [];
  /** Ground level each switchback slope starts from (same order). */
  private switchBases: number[] = [];
  /** Calls for set pieces, kept apart from the corner notes the generator rewinds. */
  private featureNotes: PaceNote[] = [];
  /** Stretches of road [0, slots) have their set pieces chosen. */
  private slots = 0;
  /** Where the next switchbacks may start. */
  private nextSwitch = Infinity;
  private switchRng: () => number;
  waterLevel: number | null = null;
  readonly sectorLen: number;
  /** Width of the condition blend around each sector boundary (samples). */
  readonly blend: number;

  // ---- generator state
  private heads: number[] = [];
  private raw: number[] = [];
  private gx = 0;
  private gz = 0;
  private gh = 0;
  private lastDir = 1;
  private fails = 0;
  /** Accepted segments, so a dead end can be backed out of. */
  private segments: { n: number; x: number; z: number; h: number; dir: number; notes: number }[] = [];
  /** Furthest the road has ever got, and how often it has backed up since passing it. */
  private highWater = 0;
  private stuck = 0;
  private rng: () => number;
  private hash = new Map<number, number[]>();
  private maxSamples: number;
  /** Samples [0, final) have final road heights. */
  final = 0;
  private prov: number[] = []; // provisional heights beyond `final`
  /** Samples [0, stamped) are carved into the ground. */
  stamped = 0;
  private reached = 0;
  /** Pieces [0, pieces.length) have their content placed. */
  pieces: (Piece | null)[] = [];

  // ---- ground
  readonly tiles = new Map<number, Tile>();
  private lastTile: Tile | null = null;
  private obsGrid = new Map<number, EObstacle[]>();
  private conds: Conditions[] = [];
  private dressed: Biome[] = [];
  private condRng: () => number;
  private surfCache = new Map<number, { road: Surface; verge: Surface; ice: number }>();

  constructor(cfg: EndlessConfig) {
    this.cfg = cfg;
    const hills = cfg.ultra ? 1.8 : 1;
    this.base = { ...cfg.biome, seed: cfg.seed % 1000003, hilliness: cfg.biome.hilliness * hills, mountains: cfg.biome.mountains * (cfg.ultra ? 1.3 : 1) };
    const shore = this.base.shore;
    this.coast = shore ? new Coast(this.base.seed, cfg.seed % 2 ? 1 : -1, shore.cliffs, (z) => this.guideX(z)) : null;
    this.rng = mulberry32(cfg.seed);
    this.condRng = mulberry32(cfg.seed ^ 0x5bd1e995);
    // Switchbacks: on ultra hilly runs, and in the mountains anyway.
    this.switchRng = mulberry32(cfg.seed ^ 0x6c8e9cf5);
    if (!this.coast && (cfg.ultra || this.base.id === 'alpine' || this.base.id === 'moor')) this.nextSwitch = 1500 + Math.floor(this.switchRng() * 1200);
    this.sectorLen = Math.round(cfg.sectorKm * 1000);
    this.blend = clamp(this.sectorLen * 0.35, 120, 450);
    const total = cfg.lengthKm > 0 ? Math.round(cfg.lengthKm * 1000) : Infinity;
    this.finishIndex = START + total;
    this.maxSamples = Number.isFinite(total) ? this.finishIndex + 420 : Infinity;
    if (Number.isFinite(total)) for (let k = 1; START + k * this.sectorLen < this.finishIndex - 50; k++) this.checkpoints.push(START + k * this.sectorLen);
    // First sector's conditions from the menu choices.
    const r = mulberry32(cfg.seed ^ 0x2545f491);
    const time = cfg.time === 'random' ? TIMES[Math.floor(r() * TIMES.length)] : cfg.time;
    const rw = r();
    const weather: Weather = cfg.weather === 'random' ? (rw < 0.4 ? 'clear' : rw < 0.65 ? 'cloudy' : rw < 0.8 ? 'fog' : 'precip') : cfg.weather;
    this.conds.push(conditionsFor(this.base, time, weather));
    this.dressed.push(applyConditions(this.base, this.conds[0]));
    this.biome = this.dressed[0];
    this.computeWater();
    // Run-up straight.
    for (let i = 0; i < 80; i++) this.pushSample();
  }

  get length(): number {
    return this.xs.length;
  }

  /** Has the whole (finite) road been generated? */
  get complete(): boolean {
    return this.xs.length >= this.maxSamples;
  }

  // ---------------------------------------------------------------- width
  private widths: number[] = [];
  /** Road half width at sample `i` (depends on the index only). */
  halfAt(i: number): number {
    if (i < 0) i = 0;
    let w = this.widths[i];
    if (w === undefined) {
      w = roadHalfAt(i, this.base.seed, 3.15, 4.05);
      // Gantries stand at the start, each sector boundary and the finish.
      const k = Math.max(0, Math.round((i - START) / this.sectorLen));
      if (k > 0) w = easeToGantry(w, i, START + k * this.sectorLen);
      w = easeToGantry(w, i, this.finishIndex);
      w = easeFromStart(w, i, START);
      this.widths[i] = w;
    }
    return w;
  }

  // ---------------------------------------------------------------- sectors & conditions
  sectorOf(i: number): number {
    return Math.max(0, Math.floor((i - START) / this.sectorLen));
  }

  get sectorCount(): number {
    return Number.isFinite(this.finishIndex) ? Math.ceil((this.finishIndex - START) / this.sectorLen) : Infinity;
  }

  condFor(k: number): Conditions {
    while (this.conds.length <= k) {
      const prev = this.conds[this.conds.length - 1];
      const next = this.cfg.changing ? evolve(prev, this.base, this.condRng, this.cfg.sectorKm) : prev;
      this.conds.push(next);
      this.dressed.push(applyConditions(this.base, next));
    }
    return this.conds[k];
  }

  dressedFor(k: number): Biome {
    this.condFor(k);
    return this.dressed[k];
  }

  /** Conditions at sample `i` as a blend of two sectors: (k0, k1, t). */
  mixAt(i: number, out: { k0: number; k1: number; t: number }, widen = 1): { k0: number; k1: number; t: number } {
    const k = this.sectorOf(i);
    const half = (this.blend * widen) / 2;
    const b0 = START + k * this.sectorLen;
    const b1 = b0 + this.sectorLen;
    const last = this.sectorCount - 1;
    if (k > 0 && i < b0 + half) {
      out.k0 = k - 1;
      out.k1 = k;
      out.t = smoothstep(b0 - half, b0 + half, i);
    } else if (k < last && i > b1 - half) {
      out.k0 = k;
      out.k1 = k + 1;
      out.t = smoothstep(b1 - half, b1 + half, i);
    } else {
      out.k0 = out.k1 = Math.min(k, last);
      out.t = 0;
    }
    return out;
  }

  private tmpMix = { k0: 0, k1: 0, t: 0 };
  /** Road / verge surfaces and ice amount at sample `i` (cached, 8 blend steps). */
  surfacesAt(i: number): { road: Surface; verge: Surface; ice: number } {
    const m = this.mixAt(i, this.tmpMix);
    const step = Math.round(m.t * 8);
    const key = m.k0 * 100 + step;
    let s = this.surfCache.get(key);
    if (!s) {
      const a = this.dressedFor(m.k0);
      const b = this.dressedFor(m.k1);
      const t = step / 8;
      const mixS = (x: Surface, y: Surface): Surface => ({
        name: t < 0.5 ? x.name : y.name,
        grip: lerp(x.grip, y.grip, t),
        rolling: lerp(x.rolling, y.rolling, t),
        slipPeak: lerp(x.slipPeak, y.slipPeak, t),
        falloff: lerp(x.falloff, y.falloff, t),
        bumpiness: lerp(x.bumpiness, y.bumpiness, t),
      });
      s = { road: mixS(a.road, b.road), verge: mixS(a.verge, b.verge), ice: lerp(a.ice?.amount ?? 0, b.ice?.amount ?? 0, t) };
      this.surfCache.set(key, s);
    }
    return s;
  }

  iceSurface(): Surface | null {
    for (const d of this.dressed) if (d.ice) return d.ice.surface;
    return null;
  }

  // ---------------------------------------------------------------- land
  /** The ground before the road is cut into it. */
  land(x: number, z: number): number {
    const b = this.base;
    let h = terrainRawFor(b, x, z);
    if (this.cfg.ultra) h += 0.6 * reliefFor(b.seed, b.hilliness, x, z);
    for (let k = 0; k < this.switchbacks.length; k++) {
      const sw = this.switchbacks[k];
      const ex = x - sw.x;
      const ez = z - sw.z;
      if (Math.abs(ex) > 900 || Math.abs(ez) > 900) continue;
      // An even slope under the hairpins, falling away again gently beyond.
      const along = ex * sw.ux + ez * sw.uz;
      const across = Math.abs(ex * sw.uz - ez * sw.ux);
      h = lerp(h, this.switchBases[k], smoothstep(210, 100, Math.hypot(ex, ez)));
      h += sw.rise * smoothstep(-sw.depth / 2 - 10, sw.depth / 2 + 10, along) * smoothstep(sw.depth / 2 + 640, sw.depth / 2 + 90, along) * smoothstep(340, 170, across);
    }
    return this.coast ? this.coast.height(x, z, h, b.hilliness) : h;
  }

  // ---------------------------------------------------------------- water
  private computeWater(): void {
    if (this.coast) {
      this.waterLevel = SEA_LEVEL;
      return;
    }
    const w = this.base.water;
    if (!w) return;
    const hs: number[] = [];
    for (let j = 0; j < 40; j++) for (let i = 0; i < 40; i++) hs.push(this.land((i - 20) * 150, (j - 8) * 150));
    hs.sort((a, b) => a - b);
    this.waterLevel = hs[Math.floor(hs.length * w.level)];
  }

  // ---------------------------------------------------------------- centreline generation
  /** Gentle meandering line the road is steered along, so it keeps going
   *  somewhere and far-off mountains can be placed without knowing the road. */
  guideX(z: number): number {
    const g = 1500 * fbm(z / 6500, 3.7, this.base.seed + 500, 2);
    // A coast road starts at x = 0 with the shore beside it.
    return this.base.shore ? g - 1500 * fbm(0, 3.7, this.base.seed + 500, 2) : g;
  }

  private hkey(x: number, z: number): number {
    return (Math.floor(x / 50) + 100000) * 200000 + (Math.floor(z / 50) + 100000);
  }

  private pushSample(): void {
    const idx = this.xs.length;
    this.xs.push(this.gx);
    this.zs.push(this.gz);
    this.heads.push(this.gh);
    this.dxs.push(Math.sin(this.gh));
    this.dzs.push(Math.cos(this.gh));
    this.raw.push(this.land(this.gx, this.gz));
    const k = this.hkey(this.gx, this.gz);
    let l = this.hash.get(k);
    if (!l) this.hash.set(k, (l = []));
    l.push(idx);
    this.gx += Math.sin(this.gh);
    this.gz += Math.cos(this.gh);
  }

  private popTo(n: number): void {
    while (this.xs.length > n) {
      const idx = this.xs.length - 1;
      this.hash.get(this.hkey(this.xs[idx], this.zs[idx]))?.pop();
      this.xs.pop();
      this.zs.pop();
      this.heads.pop();
      this.dxs.pop();
      this.dzs.pop();
      this.raw.pop();
    }
  }

  private conflicts(px: number, pz: number, idx: number): boolean {
    const R = 75;
    const cx = Math.floor(px / 50);
    const cz = Math.floor(pz / 50);
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++) {
        const list = this.hash.get((cx + i + 100000) * 200000 + (cz + j + 100000));
        if (!list) continue;
        for (const k of list) {
          if (k > idx - 160 || k < idx - 8000) continue;
          if (this.switchbacks.some((sw) => idx < sw.b + 220 && k >= sw.a - 120 && k <= sw.b)) continue;
          const dx = this.xs[k] - px;
          const dz = this.zs[k] - pz;
          if (dx * dx + dz * dz < R * R) return true;
        }
      }
    return false;
  }

  /** Too close to itself, or to the sea. */
  private blocked(px: number, pz: number, idx: number): boolean {
    return this.conflicts(px, pz, idx) || (!!this.coast && this.coast.inland(px, pz) < SHORE_KEEP);
  }

  /**
   * A ladder of hairpins from the end of the road: legs run across the heading,
   * each one higher. It is never torn up again, so nothing before it is either.
   */
  private buildSwitchbacks(): boolean {
    const start = this.xs.length;
    const saved = { x: this.gx, z: this.gz, h: this.gh, notes: this.notes.length };
    const h0 = this.gh;
    const side = this.switchRng() < 0.5 ? 1 : -1;
    const R = 18;
    const LEG = 85;
    const turns: number[] = [];
    let ok = true;
    const go = (steps: number, turn: number) => {
      for (let s = 0; s < steps && ok; s++) {
        this.pushSample();
        this.gh += turn / steps;
        if (s % 3 === 0 && this.conflicts(this.gx, this.gz, start)) ok = false;
      }
    };
    const corner = (radius: number, angle: number, severity: number, dir: number) => {
      const length = Math.round(angle * radius);
      this.notes.push({ index: this.xs.length, dir: -dir as -1 | 1, severity, length });
      go(length, angle * dir);
    };
    corner(26, Math.PI / 2, 3, side);
    go(LEG / 2, 0);
    for (let k = 0; k < 4; k++) {
      const mid = this.xs.length + Math.round((Math.PI * R) / 2);
      corner(R, Math.PI, 1, k % 2 ? side : -side);
      turns.push(mid);
      go(k === 3 ? LEG / 2 : LEG, 0);
    }
    corner(26, Math.PI / 2, 3, -side);
    go(110, 0);
    if (!ok) {
      this.popTo(start);
      this.gx = saved.x;
      this.gz = saved.z;
      this.gh = saved.h;
      this.notes.length = saved.notes;
      return false;
    }
    const b = this.xs.length - 1;
    const ux = Math.sin(h0);
    const uz = Math.cos(h0);
    const legs: Span[] = [];
    let from = start;
    for (const t of turns) {
      legs.push({ a: from, b: t });
      from = t + 1;
    }
    legs.push({ a: from, b });
    const depth = (this.xs[b] - this.xs[start]) * ux + (this.zs[b] - this.zs[start]) * uz;
    const cx = this.xs[start] + ux * depth * 0.5;
    const cz = this.zs[start] + uz * depth * 0.5;
    this.switchBases.push(this.land(cx, cz));
    this.switchbacks.push({ a: start, b, legs, x: cx, z: cz, ux, uz, rise: (b - start) * (this.cfg.ultra ? 0.09 : 0.07), depth });
    // The slope is new ground: measure the road on it again.
    for (let i = Math.max(this.final, start - 700); i <= b; i++) this.raw[i] = this.land(this.xs[i], this.zs[i]);
    // One steady climb from bottom to top.
    const y0 = this.raw[start];
    const y1 = this.raw[b];
    for (let i = start; i <= b; i++) this.raw[i] = lerp(y0, y1, (i - start) / (b - start));
    for (const t of this.tiles.values()) {
      if (Math.abs(t.x0 + TILE_M / 2 - cx) > 900 || Math.abs(t.z0 + TILE_M / 2 - cz) > 900) continue;
      for (let j = 0; j < TV; j++) for (let i = 0; i < TV; i++) t.raw[j * TV + i] = this.land(t.x0 + i * CELL, t.z0 + j * CELL);
      t.heightsDirty = true;
      t.version++;
    }
    return true;
  }

  /** Appends one straight + corner (same recipe as the fixed stages). */
  private generateSegment(): void {
    if (this.xs.length >= this.nextSwitch) {
      // Only when heading onward, and with room left before the finish.
      const slope = (this.guideX(this.gz + 50) - this.guideX(this.gz - 50)) / 100;
      const off = this.gh - Math.atan(slope);
      if (this.xs.length + 1000 > this.finishIndex) this.nextSwitch = Infinity;
      else if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 1) {
        if (this.buildSwitchbacks()) {
          this.segments.length = 0;
          this.highWater = Math.max(this.highWater, this.xs.length);
          this.fails = 0;
          this.stuck = 0;
          this.nextSwitch = this.xs.length + 3500 + Math.floor(this.switchRng() * 3000);
          return;
        }
        this.nextSwitch = this.xs.length + 200;
      }
    }
    const rng = this.rng;
    const startLen = this.xs.length;
    const sx = this.gx;
    const sz = this.gz;
    const sh = this.gh;
    const coast = this.coast;
    const straight = (rng() < 0.25 ? 10 + rng() * 30 : 30 + rng() * 140) * (coast ? 0.65 : 1);
    const roll = rng();
    let radius: number;
    let angle: number;
    if (roll < 0.09) {
      radius = 11 + rng() * 6;
      angle = (150 + rng() * 30) * (Math.PI / 180);
    } else if (roll < 0.4) {
      radius = 20 + rng() * 25;
      angle = (40 + rng() * 70) * (Math.PI / 180);
    } else if (roll < 0.75) {
      radius = 45 + rng() * 50;
      angle = (25 + rng() * 60) * (Math.PI / 180);
    } else {
      radius = 100 + rng() * 140;
      angle = (15 + rng() * 35) * (Math.PI / 180);
    }
    // Steer along the guide line: aim at it, turn back when heading off.
    const slope = (this.guideX(this.gz + 50) - this.guideX(this.gz - 50)) / 100;
    const target = Math.atan(slope) + clamp((this.guideX(this.gz) - this.gx) / 400, -0.7, 0.7);
    let drift = this.gh - target;
    if (coast) {
      // Follow the shore, aiming at a point ahead.
      const aim = Math.atan2(coast.roadX(this.gz + 120) - this.gx, 120);
      drift = Math.atan2(Math.sin(this.gh - aim), Math.cos(this.gh - aim));
    }
    let dir: number;
    if (Math.abs(drift) > (coast ? 0.45 : 1.15)) dir = drift > 0 ? -1 : 1;
    else dir = rng() < 0.5 + (this.lastDir === 1 ? -0.15 : 0.15) + clamp(-drift * 0.3, -0.2, 0.2) ? 1 : -1;
    if (this.fails > 0 && this.fails % 2 === 1) dir = -dir;
    if (coast && radius >= 20) angle = Math.min(angle, Math.max(0.25, Math.abs(drift) + 0.6));

    // Boxed in: tear up the last few segments, more each time it happens again.
    if (this.fails >= 40 && this.backtrack()) return;
    const check = this.fails < 120; // nothing left to tear up: accept anything
    let ok = true;
    for (let s = 0; s < straight && ok; s++) {
      this.pushSample();
      if (check && this.blocked(this.gx, this.gz, this.xs.length)) ok = false;
    }
    const cornerStart = this.xs.length;
    const steps = Math.round(angle * radius);
    for (let s = 0; s < steps && ok; s++) {
      // pushSample advances along the current heading; turn before the step.
      const idx = this.xs.length;
      this.xs.push(this.gx);
      this.zs.push(this.gz);
      this.heads.push(this.gh);
      this.dxs.push(Math.sin(this.gh));
      this.dzs.push(Math.cos(this.gh));
      this.raw.push(this.land(this.gx, this.gz));
      const k = this.hkey(this.gx, this.gz);
      let l = this.hash.get(k);
      if (!l) this.hash.set(k, (l = []));
      l.push(idx);
      this.gh += dir / radius;
      this.gx += Math.sin(this.gh);
      this.gz += Math.cos(this.gh);
      if (check && this.blocked(this.gx, this.gz, this.xs.length)) ok = false;
    }
    if (!ok) {
      this.popTo(startLen);
      this.gx = sx;
      this.gz = sz;
      this.gh = sh;
      this.fails++;
      return;
    }
    this.segments.push({ n: startLen, x: sx, z: sz, h: sh, dir: this.lastDir, notes: this.notes.length });
    if (this.xs.length > this.highWater + 300) this.stuck = 0;
    this.highWater = Math.max(this.highWater, this.xs.length);
    this.fails = 0;
    this.lastDir = dir;
    const sev = radius < 18 ? 1 : radius < 30 ? 2 : radius < 45 ? 3 : radius < 70 ? 4 : radius < 110 ? 5 : 6;
    this.notes.push({ index: cornerStart, dir: -dir as -1 | 1, severity: sev, length: steps });
  }

  private backtrack(): boolean {
    const floor = this.highWater - LOOKBACK;
    const depth = 2 + Math.min(this.stuck * 2, 16);
    let to: (typeof this.segments)[number] | undefined;
    for (let k = 0; k < depth; k++) {
      const last = this.segments[this.segments.length - 1];
      if (!last || last.n < floor) break;
      to = this.segments.pop();
    }
    if (!to) return false;
    this.popTo(to.n);
    this.gx = to.x;
    this.gz = to.z;
    this.gh = to.h;
    this.lastDir = to.dir as typeof this.lastDir;
    this.notes.length = to.notes;
    this.stuck++;
    this.fails = 0;
    return true;
  }

  // ---------------------------------------------------------------- road heights
  /** Final road heights for the next chunk. Each chunk is computed over a
   *  window reaching 300 m either side and blended into the provisional
   *  heights the previous window left, so the profile stays smooth. */
  private finalizeChunk(): void {
    const n = this.xs.length;
    const f0 = this.final;
    const f1 = Math.min(this.complete ? n : this.highWater - LOOKBACK - 300, f0 + 400);
    const w0 = Math.max(0, f0 - 300);
    const w1 = Math.min(n, f1 + 300);
    const len = w1 - w0;
    let ys = this.raw.slice(w0, w1);
    const blur = (src: number[], r: number) => {
      const out = new Array<number>(len);
      // Running sum box blur with clamped ends.
      let sum = 0;
      let c = 0;
      let lo = 0;
      let hi = -1;
      for (let i = 0; i < len; i++) {
        const nlo = Math.max(0, i - r);
        const nhi = Math.min(len - 1, i + r);
        while (hi < nhi) {
          hi++;
          sum += src[hi];
          c++;
        }
        while (lo < nlo) {
          sum -= src[lo];
          lo++;
          c--;
        }
        out[i] = sum / c;
      }
      return out;
    };
    const steep = !!this.cfg.ultra;
    ys = steep ? blur(blur(blur(ys, 14), 14), 8) : blur(blur(blur(ys, 22), 22), 12);
    const maxGrade = steep ? 0.17 : 0.09;
    for (let i = 1; i < len; i++) ys[i] = clamp(ys[i], ys[i - 1] - maxGrade, ys[i - 1] + maxGrade);
    for (let i = len - 2; i >= 0; i--) ys[i] = clamp(ys[i], ys[i + 1] - maxGrade, ys[i + 1] + maxGrade);
    if (this.waterLevel !== null) for (let i = 0; i < len; i++) ys[i] = Math.max(ys[i], this.waterLevel + 2.8);
    ys = steep ? blur(blur(blur(ys, 17), 17), 11) : blur(blur(blur(ys, 28), 28), 20);
    // Ultra hilly: short rises and dips on top of the long climbs.
    if (steep) for (let i = 0; i < len; i++) ys[i] += 3 * fbm((i + w0) / 55, 9.3, this.base.seed + 505, 2);
    if (this.coast) for (let i = 0; i < len; i++) ys[i] = Math.max(ys[i], SEA_LEVEL + 2.2);
    if (f0 === 0) {
      const s0 = ys[START];
      for (let i = 0; i < START + 70 && i < len; i++) ys[i] = lerp(s0, ys[i], smoothstep(START, START + 70, i));
    }
    for (let i = f0; i < f1; i++) {
      const v = ys[i - w0];
      const p = this.prov[i - f0];
      this.ys[i] = p === undefined ? v : lerp(p, v, smoothstep(f0, f0 + 200, i));
    }
    this.prov = [];
    for (let i = f1; i < w1; i++) this.prov.push(ys[i - w0]);
    this.final = f1;
  }

  // ---------------------------------------------------------------- set pieces
  /** Heading change per metre around sample i. */
  private bend(i: number): number {
    const a = Math.max(0, i - 8);
    const b = Math.min(this.xs.length - 1, i + 8);
    return Math.abs(Math.atan2(this.dxs[a] * this.dzs[b] - this.dzs[a] * this.dxs[b], this.dxs[a] * this.dxs[b] + this.dzs[a] * this.dzs[b])) / Math.max(1, b - a);
  }

  private addCall(note: PaceNote): void {
    let k = this.featureNotes.length;
    while (k > 0 && this.featureNotes[k - 1].index > note.index) k--;
    this.featureNotes.splice(k, 0, note);
  }

  /** Perhaps a tunnel, a ford or a rock arch somewhere in stretch `k` of the road. */
  private dressSlot(k: number): void {
    if (k === 0) return;
    const rng = mulberry32((this.base.seed + 17) * 131 + k * 9973);
    const id = this.base.id;
    const roll = rng();
    const kind = roll < 0.14 ? 'tunnel' : roll < 0.25 ? 'ford' : roll < 0.38 ? 'arch' : null;
    if (!kind) return;
    if (kind === 'ford' && id === 'desert') return;
    if (kind === 'arch' && !(id === 'desert' || id === 'coast' || id === 'alpine' || id === 'moor')) return;
    if (kind === 'tunnel' && !(this.cfg.ultra || id === 'alpine' || id === 'moor' || id === 'coast' || id === 'forest' || id === 'desert')) return;
    const half = kind === 'tunnel' ? 38 + Math.floor(rng() * 22) : 20;
    const lim = kind === 'tunnel' ? 0.006 : kind === 'ford' ? 0.009 : 0.02;
    const lo = k * SLOT + 130;
    const hi = Math.min((k + 1) * SLOT, this.final) - 130;
    for (let tries = 0; tries < 40 && hi > lo; tries++) {
      const i = lo + Math.floor(rng() * (hi - lo));
      let straight = true;
      for (let j = i - half; j <= i + half && straight; j += 4) straight = this.bend(j) <= lim;
      if (!straight || i > this.finishIndex - 150) continue;
      // Streams cross the road where it is fairly level, not part way up a hill.
      if (kind === 'ford') {
        let level = true;
        for (let j = i - 50; j <= i + 40 && level; j += 5) level = Math.abs(this.ys[j + 10] - this.ys[j]) < 0.9;
        if (!level) continue;
      }
      // Not across a gantry or on the switchbacks.
      const gantry = START + Math.round((i - START) / this.sectorLen) * this.sectorLen;
      if (Math.abs(i - gantry) < half + 40) continue;
      if (this.switchbacks.some((sw) => i > sw.a - 150 && i < sw.b + 150)) continue;
      if (kind === 'tunnel') {
        if (this.coast && this.coast.inland(this.xs[i], this.zs[i]) < 60) continue;
        this.tunnels.push({ a: i - half, b: i + half });
        for (let j = i - half - 20; j <= i + half + 20; j++) this.widths[j] = lerp(this.halfAt(j), 3.7, smoothstep(half + 20, half, Math.abs(j - i)));
        const hill = makeTunnelHill(this, i - half, i + half, this.final, this.base.seed);
        this.hills.push(hill);
        // The hill reaches well beyond the road's own carving.
        const r = half + HILL_TAIL + HILL_REACH + TILE_M;
        for (const t of this.tiles.values())
          if (Math.hypot(t.x0 + TILE_M / 2 - hill.cx, t.z0 + TILE_M / 2 - hill.cz) < r) {
            t.heightsDirty = true;
            t.version++;
          }
        this.addCall({ index: i - half - 14, dir: 1, severity: 0, length: half * 2, kind: 'tunnel' });
      } else if (kind === 'ford') {
        // Level the road through it, then dip it into the stream.
        const a = i - 10;
        const ya = this.ys[a];
        const slope = (this.ys[i + 10] - ya) / 20;
        for (let j = i - 40; j <= i + 40; j++) this.ys[j] = lerp(this.ys[j], ya + slope * (j - a), smoothstep(30, 0, Math.max(a - j, j - i - 10, 0)));
        for (let j = i - 30; j <= i + 30; j++) this.ys[j] -= 0.95 * smoothstep(28, 6, Math.abs(j - i));
        const f: Ford = { i, cx: this.xs[i], cz: this.zs[i], dx: this.dxs[i], dz: this.dzs[i], level: this.ys[i] + 0.3, floor: this.ys[i] - 0.04 };
        this.fords.push(f);
        this.addCall({ index: i - 14, dir: 1, severity: 0, length: 24, kind: 'ford' });
        // Its bed reaches further than the road's own carving.
        for (const t of this.tiles.values())
          if (Math.abs(t.x0 + TILE_M / 2 - f.cx) < TILE_M && Math.abs(t.z0 + TILE_M / 2 - f.cz) < TILE_M) {
            t.heightsDirty = true;
            t.version++;
          }
      } else this.arches.push(i);
      return;
    }
  }

  /** Samples that may be carved: those whose set pieces are settled. */
  private get carvable(): number {
    let to = this.complete && this.final >= this.xs.length ? this.final - 1 : Math.min(this.final - 1, this.slots * SLOT);
    // Switchbacks are carved only once both ends have their heights.
    for (const sw of this.switchbacks) if (sw.a < to && sw.b + 2 > this.final) to = Math.max(0, sw.a - 40);
    return to;
  }

  /** In a tunnel (within `pad` samples of one)? */
  tunnelIdx(i: number, pad = 0): boolean {
    for (const t of this.tunnels) if (i >= t.a - pad && i <= t.b + pad) return true;
    return false;
  }

  /** In or right beside a tunnel's cutting. */
  nearTunnel(x: number, z: number): boolean {
    if (!this.tunnels.length) return false;
    const i = this.nearestIndex(x, z);
    return i >= 0 && this.tunnelIdx(i, 4) && this.distanceToRoad(x, z) < 26;
  }

  ceilingAt(x: number, z: number): number {
    if (!this.tunnels.length) return Infinity;
    const i = this.nearestIndex(x, z);
    if (i < 0 || !this.tunnelIdx(i, 2) || this.distanceToRoad(x, z) > this.halfAt(i) + TUNNEL_WALL + 0.5) return Infinity;
    return this.ys[i] + TUNNEL_VAULT - 0.7;
  }

  /** Under the water of a ford? */
  inFord(x: number, z: number): boolean {
    for (const f of this.fords) {
      const ex = x - f.cx;
      const ez = z - f.cz;
      if (Math.abs(ex) > FORD_REACH + FORD_HALF || Math.abs(ez) > FORD_REACH + FORD_HALF) continue;
      if (Math.abs(ex * f.dx + ez * f.dz) < FORD_HALF && Math.abs(ex * f.dz - ez * f.dx) < FORD_REACH && this.heightAt(x, z) < f.level - 0.02) return true;
    }
    return false;
  }

  /** Ground kept clear of growth: tunnel cuttings, streams and landmarks. */
  clearSpot(x: number, z: number): boolean {
    if (this.nearTunnel(x, z) || (this.fords.length > 0 && this.inFord(x, z))) return true;
    for (const pc of this.pieces) {
      if (!pc) continue;
      for (const m of pc.landmarks) if ((x - m.x) ** 2 + (z - m.z) ** 2 < (m.kind === 'harbour' ? 26 : m.kind === 'ruin' ? 13 : 7) ** 2) return true;
    }
    return false;
  }

  /** Terrain height (no bridges here, so the same as `heightAt`). */
  groundAt(x: number, z: number): number {
    return this.heightAt(x, z);
  }

  /** Nearest any generated part of the road comes to (x, z), up to about 60 m. */
  private roadWithin(x: number, z: number): number {
    let best = 1e9;
    const cx = Math.floor(x / 50);
    const cz = Math.floor(z / 50);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const k of this.hash.get((cx + i + 100000) * 200000 + (cz + j + 100000)) ?? []) best = Math.min(best, (this.xs[k] - x) ** 2 + (this.zs[k] - z) ** 2);
    return Math.sqrt(best);
  }

  // ---------------------------------------------------------------- tiles
  private getTile(ti: number, tj: number, create: boolean): Tile | undefined {
    const k = tileKey(ti, tj);
    let t = this.tiles.get(k);
    if (!t && create) {
      t = new Tile(k, ti, tj, (x, z) => this.land(x, z));
      this.tiles.set(k, t);
    }
    return t;
  }

  /** Tile holding the cell whose lower corner is vertex (gi, gj). */
  private tileForCell(gi: number, gj: number): Tile | undefined {
    const ti = Math.floor(gi / TILE);
    const tj = Math.floor(gj / TILE);
    const lt = this.lastTile;
    if (lt && lt.ti === ti && lt.tj === tj) return lt;
    const t = this.tiles.get(tileKey(ti, tj));
    if (t) this.lastTile = t;
    return t;
  }

  /** Tiles reached by sample i (terrain is wanted around the road). */
  private reach(i: number): void {
    const x = this.xs[i];
    const z = this.zs[i];
    const ti0 = Math.floor((x - NEAR_R) / TILE_M);
    const ti1 = Math.floor((x + NEAR_R) / TILE_M);
    const tj0 = Math.floor((z - NEAR_R) / TILE_M);
    const tj1 = Math.floor((z + NEAR_R) / TILE_M);
    for (let tj = tj0; tj <= tj1; tj++)
      for (let ti = ti0; ti <= ti1; ti++) {
        const t = this.getTile(ti, tj, true)!;
        if (i > t.reachMax) t.reachMax = i;
        if (i < t.reachMin) t.reachMin = i;
      }
  }

  private stamp(i: number): void {
    const px = this.xs[i];
    const pz = this.zs[i];
    const gi0 = Math.ceil((px - STAMP_RADIUS) / CELL);
    const gi1 = Math.floor((px + STAMP_RADIUS) / CELL);
    const gj0 = Math.ceil((pz - STAMP_RADIUS) / CELL);
    const gj1 = Math.floor((pz + STAMP_RADIUS) / CELL);
    const ti0 = Math.ceil(gi0 / TILE) - 1;
    const ti1 = Math.floor(gi1 / TILE);
    const tj0 = Math.ceil(gj0 / TILE) - 1;
    const tj1 = Math.floor(gj1 / TILE);
    const R2 = STAMP_RADIUS * STAMP_RADIUS;
    for (let tj = tj0; tj <= tj1; tj++)
      for (let ti = ti0; ti <= ti1; ti++) {
        const t = this.getTile(ti, tj, true)!;
        const li0 = Math.max(0, gi0 - ti * TILE);
        const li1 = Math.min(TILE, gi1 - ti * TILE);
        const lj0 = Math.max(0, gj0 - tj * TILE);
        const lj1 = Math.min(TILE, gj1 - tj * TILE);
        if (li0 > li1 || lj0 > lj1) continue;
        let touched = false;
        for (let lj = lj0; lj <= lj1; lj++) {
          const wz = t.z0 + lj * CELL - pz;
          for (let li = li0; li <= li1; li++) {
            const wx = t.x0 + li * CELL - px;
            const d2 = wx * wx + wz * wz;
            if (d2 > R2) continue;
            const idx = lj * TV + li;
            const d = Math.sqrt(d2);
            if (d < t.dist[idx]) {
              t.dist[idx] = d;
              t.nearest[idx] = i;
              touched = true;
            }
          }
        }
        if (touched) {
          t.heightsDirty = true;
          t.version++;
        }
      }
  }

  /** Recomputes a tile's ground heights from its stamps (cheap: raw is cached). */
  ensureHeights(t: Tile): void {
    if (!t.heightsDirty) return;
    t.heightsDirty = false;
    const n = this.final;
    for (let j = 0; j < TV; j++)
      for (let i = 0; i < TV; i++) {
        const idx = j * TV + i;
        const nn = t.nearest[idx];
        const x = t.x0 + i * CELL;
        const z = t.z0 + j * CELL;
        if (nn < 0) {
          t.height[idx] = this.carveFords(x, z, this.hills.length ? this.onHills(x, z, t.raw[idx], -1, 1e9) : t.raw[idx], -1, 1e9);
          t.pdist[idx] = 1e9;
          continue;
        }
        const ex = x - this.xs[nn];
        const ez = z - this.zs[nn];
        const along = ex * this.dxs[nn] + ez * this.dzs[nn];
        const perp = Math.abs(ex * this.dzs[nn] - ez * this.dxs[nn]);
        const n2 = clamp(nn + (along >= 0 ? 1 : -1), 0, n - 1);
        let ry = n2 === nn ? this.ys[nn] : lerp(this.ys[nn], this.ys[n2], Math.min(1, Math.abs(along)));
        let flatten = false;
        for (const sw of this.switchbacks)
          if (nn >= sw.a - 25 && nn <= sw.b + 25 && sw.b < n) {
            if (nn >= sw.a + 25 && nn <= sw.b - 25) ry = legHeight(this, sw.legs, x, z, ry);
            flatten = true;
          }
        const d = Math.min(t.dist[idx], perp);
        t.pdist[idx] = d;
        const hw = this.halfAt(nn);
        let w = smoothstep(hw + 2.5, STAMP_RADIUS - 6, d);
        // As on the stages: no embankment out over the shore.
        if (this.coast) w = Math.max(w, smoothstep(26, 10, this.coast.inland(x, z)) * smoothstep(hw + 3, hw + 12, d));
        const tunnel = this.tunnels.length > 0 && this.tunnelIdx(nn, 20);
        const ditch = flatten || tunnel ? 0 : -0.55 * Math.exp(-(((d - (hw + 2.6)) / 1.3) ** 2));
        let h = lerp(ry, t.raw[idx], w) + ditch * (1 - w);
        // Tunnels run under a hill, entered along rock cuttings.
        if (this.hills.length) h = this.onHills(x, z, h, nn, d);
        t.height[idx] = this.carveFords(x, z, h, nn, d);
      }
  }

  /** Ground `h` at (x, z) raised into the hills over the tunnels (nn: nearest road sample, d: distance to it). */
  private onHills(x: number, z: number, h: number, nn: number, d: number): number {
    for (const hl of this.hills) {
      if (!hillAt(hl, x, z, HILL)) continue;
      let k = 1;
      let base = HILL.base;
      if (nn >= 0) {
        const hw = this.halfAt(nn);
        if (nn >= hl.a - HILL_TAIL - 12 && nn <= hl.b + HILL_TAIL + 12) {
          // The tunnel's own road: level through the bore and its cuttings,
          // whose rock walls lean back a little further from the mouths.
          const out = Math.max(0, hl.a - nn, nn - hl.b);
          k = smoothstep(hw + TUNNEL_CUT, hw + TUNNEL_CUT + 1 + out * 0.35, d);
          // Right over the bore the earth meets the vault's crown.
          if (out === 0) base = lerp(this.ys[nn], base, smoothstep(8, 30, d));
        } else k = smoothstep(hw + 2.5, STAMP_RADIUS - 6, d); // some other road: it keeps its embankment
      }
      let w = HILL.w * k;
      if (this.coast) w *= smoothstep(10, 45, this.coast.inland(x, z));
      if (w > 0) h = Math.max(h, lerp(h, base + HILL.rise, w));
    }
    return h;
  }

  /** Digs the stream beds beside the fords out of height `h`. */
  private carveFords(x: number, z: number, h: number, nn: number, d: number): number {
    for (const f of this.fords) {
      const ex = x - f.cx;
      const ez = z - f.cz;
      if (Math.abs(ex) > FORD_REACH + FORD_HALF || Math.abs(ez) > FORD_REACH + FORD_HALF) continue;
      const across = ex * f.dz - ez * f.dx;
      const along = Math.abs(ex * f.dx + ez * f.dz + fbm(across / 17, 0.4, f.i + 3, 2) * 7 * smoothstep(4, 16, Math.abs(across)));
      const perp = Math.abs(across);
      if (nn >= 0 && Math.abs(nn - f.i) > 60 && d < 20) continue;
      const k = smoothstep(11, 5, along) * smoothstep(FORD_REACH, FORD_REACH - 16, perp) * smoothstep(3.5, 7, perp);
      if (k > 0) h = lerp(h, f.floor + fbm(x / 4, z / 4, f.i, 2) * 0.12, k);
    }
    return h;
  }

  tileAt(x: number, z: number): Tile | undefined {
    return this.tileForCell(Math.floor(x / CELL), Math.floor(z / CELL));
  }

  private sample(which: 'height' | 'pdist', x: number, z: number): number {
    const fx = x / CELL;
    const fz = z / CELL;
    const gi = Math.floor(fx);
    const gj = Math.floor(fz);
    const t = this.tileForCell(gi, gj);
    if (!t) return NaN;
    this.ensureHeights(t);
    const arr = t[which];
    const li = gi - t.ti * TILE;
    const lj = gj - t.tj * TILE;
    const tx = fx - gi;
    const tz = fz - gj;
    const k = lj * TV + li;
    const a = arr[k];
    const b = arr[k + 1];
    const c = arr[k + TV];
    const d = arr[k + TV + 1];
    if (tx + tz <= 1) return a + (b - a) * tx + (c - a) * tz;
    return d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
  }

  heightAt(x: number, z: number): number {
    const h = this.sample('height', x, z);
    return Number.isNaN(h) ? this.land(x, z) : h;
  }

  physicsHeightAt(x: number, z: number, bumpiness: number): number {
    return this.heightAt(x, z) + valueNoise(x * 0.35, z * 0.35, 7) * bumpiness * 0.45;
  }

  normalAt(x: number, z: number, out: { x: number; y: number; z: number }): void {
    const e = 0.6;
    const nx = this.heightAt(x - e, z) - this.heightAt(x + e, z);
    const ny = 2 * e;
    const nz = this.heightAt(x, z - e) - this.heightAt(x, z + e);
    const l = Math.hypot(nx, ny, nz);
    out.x = nx / l;
    out.y = ny / l;
    out.z = nz / l;
  }

  distanceToRoad(x: number, z: number): number {
    const d = this.sample('pdist', x, z);
    return Number.isNaN(d) || d > 1e8 ? 1e9 : d;
  }

  nearestIndex(x: number, z: number): number {
    const gi = Math.round(x / CELL);
    const gj = Math.round(z / CELL);
    const t = this.tileForCell(gi, gj);
    if (!t) return -1;
    return t.nearest[(gj - t.tj * TILE) * TV + (gi - t.ti * TILE)];
  }

  surfaceAt(x: number, z: number): SurfaceSample {
    const d = this.distanceToRoad(x, z);
    const idx = this.nearestIndex(x, z);
    const onRoad = d < this.halfAt(idx < 0 ? this.lastIdx : idx) + 0.3;
    const s = this.surfacesAt(idx < 0 ? this.lastIdx : idx);
    if (idx >= 0) this.lastIdx = idx;
    // Wheels in a stream or in the sea.
    if (this.fords.length && this.inFord(x, z)) return { surface: FORD_WATER, onRoad, dist: d };
    if (this.coast && this.heightAt(x, z) < SEA_LEVEL + 0.06) return { surface: SURF_WATER, onRoad, dist: d };
    if (onRoad && s.ice > 0 && iceAtFor(this.base.seed, s.ice, x, z)) {
      const ice = this.iceSurface();
      if (ice) return { surface: ice, onRoad, dist: d };
    }
    return { surface: onRoad ? s.road : s.verge, onRoad, dist: d };
  }
  private lastIdx = 0;

  iceAt(i: number, x: number, z: number): boolean {
    return iceAtFor(this.base.seed, this.surfacesAt(i).ice, x, z);
  }

  forestAt(x: number, z: number): number {
    if (this.coast && this.coast.inland(x, z) < 46) return 0;
    return forestAtFor(this.base, x, z);
  }

  // ---------------------------------------------------------------- obstacles
  addObstacle(o: EObstacle): void {
    const k = obsKey(Math.floor(o.x / 10), Math.floor(o.z / 10));
    let l = this.obsGrid.get(k);
    if (!l) this.obsGrid.set(k, (l = []));
    l.push(o);
    const t = this.tileAt(o.x, o.z);
    if (t) t.version++;
  }

  removeObstacles(list: EObstacle[]): void {
    for (const o of list) {
      const k = obsKey(Math.floor(o.x / 10), Math.floor(o.z / 10));
      const l = this.obsGrid.get(k);
      if (!l) continue;
      const i = l.indexOf(o);
      if (i >= 0) l.splice(i, 1);
      if (!l.length) this.obsGrid.delete(k);
    }
  }

  obstaclesNear(x: number, z: number, out: Obstacle[]): Obstacle[] {
    out.length = 0;
    const ci = Math.floor(x / 10);
    const cj = Math.floor(z / 10);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const l = this.obsGrid.get(obsKey(ci + i, cj + j));
        if (l) for (const o of l) out.push(o);
      }
    return out;
  }

  /** All obstacles with x in [x0, x1] and z in [z0, z1]. */
  obstaclesIn(x0: number, z0: number, x1: number, z1: number, out: EObstacle[]): EObstacle[] {
    out.length = 0;
    for (let cj = Math.floor(z0 / 10); cj <= Math.floor(z1 / 10); cj++)
      for (let ci = Math.floor(x0 / 10); ci <= Math.floor(x1 / 10); ci++) {
        const l = this.obsGrid.get(obsKey(ci, cj));
        if (l) for (const o of l) if (o.x >= x0 && o.x <= x1 && o.z >= z0 && o.z <= z1) out.push(o);
      }
    return out;
  }

  private tmpObs: Obstacle[] = [];
  freeSpot(x: number, z: number, r: number): boolean {
    if (this.waterLevel !== null && this.heightAt(x, z) < this.waterLevel + 0.4) return false;
    if (this.clearSpot(x, z)) return false;
    for (const o of this.obstaclesNear(x, z, this.tmpObs)) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (r + o.r) ** 2) return false;
    return true;
  }

  // ---------------------------------------------------------------- species
  pickSpecies(r: number): Species {
    const sp = this.base.species;
    const list = (Object.keys(sp) as Species[]).filter((k) => (sp[k] ?? 0) > 0);
    const sum = list.reduce((a, k) => a + (sp[k] ?? 0), 0);
    let acc = 0;
    for (const k of list) {
      acc += (sp[k] ?? 0) / sum;
      if (r <= acc) return k;
    }
    return list[list.length - 1];
  }

  // ---------------------------------------------------------------- content placement
  /** Roadside dressing and obstacles for one piece of road. */
  private placePiece(p: number): void {
    const a = p * PIECE;
    const b = Math.min((p + 1) * PIECE, this.final - 1);
    const piece: Piece = { index: p, a, b, props: [], tapes: [], obstacles: [], rails: [], landmarks: [], version: 0 };
    this.pieces[p] = piece;
    const rng = mulberry32(this.base.seed * 13 + p * 7919 + 5);
    const n = this.final;
    const end = Number.isFinite(this.finishIndex) ? this.finishIndex : Infinity;
    const add = (o: Omit<EObstacle, 'owner'>) => {
      const e = { ...o, owner: p } as EObstacle;
      piece.obstacles.push(e);
      this.addObstacle(e);
    };
    const sideOf = (i: number, side: number, off: number) => ({
      x: this.xs[i] - this.dzs[i] * side * off,
      z: this.zs[i] + this.dxs[i] * side * off,
    });
    const headingTo = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(tx - fx, tz - fz);
    const clearOf = (x: number, z: number, min: number) => this.distanceToRoad(x, z) >= min;
    const crowd = (i: number, side: number, count: number) => {
      const span = 9 + count * 0.5;
      const tapeOff = this.halfAt(i) + 5.5;
      let prev: { x: number; z: number } | null = null;
      for (let k = -span; k <= span; k += 3) {
        const j = clamp(Math.round(i + k), 0, n - 1);
        const x = this.xs[j] - this.dzs[j] * side * tapeOff;
        const z = this.zs[j] + this.dxs[j] * side * tapeOff;
        if (this.distanceToRoad(x, z) < tapeOff - 0.8 || this.nearTunnel(x, z) || (this.fords.length && this.inFord(x, z))) {
          prev = null;
          continue;
        }
        piece.props.push({ kind: 'tapePost', x, z, rot: 0, seed: j });
        if (prev) piece.tapes.push([prev.x, prev.z, x, z]);
        prev = { x, z };
      }
      for (let c = 0; c < count; c++) {
        const j = clamp(Math.round(i + (rng() * 2 - 1) * span), 0, n - 1);
        const off = tapeOff + 1.2 + rng() * 4.5;
        const x = this.xs[j] - this.dzs[j] * side * off + (rng() - 0.5);
        const z = this.zs[j] + this.dxs[j] * side * off + (rng() - 0.5);
        if (this.distanceToRoad(x, z) < tapeOff + 0.8) continue;
        if (this.waterLevel !== null && this.heightAt(x, z) < this.waterLevel + 0.3) continue;
        if (this.nearTunnel(x, z) || (this.fords.length && this.inFord(x, z))) continue;
        const rot = Math.atan2(this.xs[j] - x, this.zs[j] - z) + (rng() - 0.5) * 0.8;
        piece.props.push({ kind: 'spectator', x, z, rot, seed: Math.floor(rng() * 1e6) });
        add({ x, z, r: 0.3, kind: 'person', scale: 1 });
      }
    };

    // Corners: chevrons, bales and spectators (by the corner's middle).
    let crowdToggle = p;
    for (const note of this.notesIn(a - 400, b)) {
      const mid = note.index + Math.floor(note.length / 2);
      if (mid < a || mid >= b || mid < START + 60 || mid > end - 30 || mid >= n - 1 || this.tunnelIdx(mid, 16)) continue;
      const outside = -note.dir;
      if (note.severity <= 3) {
        for (const k of [-10, 0, 10]) {
          const i = clamp(mid + k, 0, n - 1);
          const pt = sideOf(i, outside, this.halfAt(i) + 2.4);
          if (!clearOf(pt.x, pt.z, this.halfAt(i) + 1.8)) continue;
          const back = clamp(i - 28, 0, n - 1);
          piece.props.push({ kind: 'chevron', ...pt, rot: headingTo(pt.x, pt.z, this.xs[back], this.zs[back]), dir: note.dir, seed: i });
        }
      }
      if (note.severity <= 2) {
        for (let k = -12; k <= 12; k += 2.4) {
          const i = clamp(Math.round(mid + k), 0, n - 1);
          const pt = sideOf(i, outside, this.halfAt(i) + 1.5);
          if (!clearOf(pt.x, pt.z, this.halfAt(i) + 1.0)) continue;
          piece.props.push({ kind: 'bale', ...pt, rot: Math.atan2(this.dxs[i], this.dzs[i]), seed: i });
          add({ ...pt, r: 0.6, kind: 'bale', scale: 1 });
        }
      }
      // Fewer crowds than on a fixed stage: it goes on for a long way.
      if (note.severity <= 4 && crowdToggle++ % 3 === 0) crowd(mid, note.dir, 10 + Math.floor(rng() * 10));
    }
    // Start area and sector boundaries draw a crowd too.
    const marks = [START, ...this.boundariesIn(a, b)];
    if (Number.isFinite(end) && end >= a && end < b) marks.push(end);
    for (const m of marks) {
      if (m < a || m >= b || m >= n - 30) continue;
      crowd(m + 6, 1, m === START ? 18 : 12);
      crowd(m + 6, -1, m === START ? 18 : 10);
    }
    if (START >= a && START < b)
      for (let i = START + 18; i < START + 70; i += 9)
        for (const side of [-1, 1]) {
          const pt = sideOf(i, side, this.halfAt(i) + 3.2);
          if (!clearOf(pt.x, pt.z, this.halfAt(i) + 2.5)) continue;
          piece.props.push({ kind: 'board', ...pt, rot: Math.atan2(this.xs[i] - pt.x, this.zs[i] - pt.z), seed: i });
        }

    this.placeSetPieces(piece, add);
    this.placeLandmarks(piece, add);

    // Roadside trees and rocks.
    const bm = this.base;
    const spacing = 10 / Math.max(0.05, bm.treeDensity);
    scatterRoadside(rng, bm.seed, spacing, a, b, (s, side, beyond) => {
      const i = clamp(Math.floor(s), 0, n - 1);
      const off = this.halfAt(i) + beyond;
      const x = this.xs[i] - this.dzs[i] * side * off + (rng() - 0.5) * 3;
      const z = this.zs[i] + this.dxs[i] * side * off + (rng() - 0.5) * 3;
      if (this.distanceToRoad(x, z) < this.halfAt(i) + 4) return;
      if (!this.freeSpot(x, z, 1.8)) return;
      const isRock = rng() < (bm.id === 'desert' ? 0.55 : 0.12);
      const scale = 0.6 + rng() * 0.95;
      const h = rng();
      let sp = this.pickSpecies(h);
      // Only palms grow on the sand.
      if (!isRock && this.coast && this.coast.sandAt(x, z) > 0.4) {
        if (!bm.species.palm) return;
        sp = 'palm';
      }
      add({ x, z, r: isRock ? 1.1 * scale : 0.35 * scale, kind: isRock ? 'rock' : 'tree', scale, sp, bright: 0.85 + h * 0.3 });
    });
  }

  /** Tunnel walls, arch feet and switchback guard rails within a piece. */
  private placeSetPieces(piece: Piece, add: (o: Omit<EObstacle, 'owner'>) => void): void {
    const { a, b } = piece;
    const at = (i: number, side: number, off: number) => ({ x: this.xs[i] - this.dzs[i] * side * off, z: this.zs[i] + this.dxs[i] * side * off });
    for (const t of this.tunnels)
      for (let i = Math.max(a, t.a - 2); i <= Math.min(b - 1, t.b + 2); i++) for (const side of [-1, 1]) add({ ...at(i, side, this.halfAt(i) + TUNNEL_WALL + 0.45), r: 0.5, kind: 'wall', scale: 1, h: 9 });
    for (const i of this.arches)
      if (i >= a && i < b)
        for (const side of [-1, 1])
          for (const along of [-1.6, 0, 1.6]) {
            const p = at(i, side, this.halfAt(i) + 3.6);
            add({ x: p.x + this.dxs[i] * along, z: p.z + this.dzs[i] * along, r: 2.4, kind: 'wall', scale: 1, h: 9 });
          }
    for (const sw of this.switchbacks)
      for (const leg of sw.legs) {
        const mid = (leg.a + leg.b) >> 1;
        if (mid >= this.final || Math.abs(this.dxs[mid] * sw.ux + this.dzs[mid] * sw.uz) > 0.35) continue;
        // The downhill side of this leg.
        const side = this.dzs[mid] * sw.ux - this.dxs[mid] * sw.uz > 0 ? 1 : -1;
        const pts: { x: number; z: number }[] = [];
        for (let i = Math.max(a, leg.a + 22); i <= Math.min(b, leg.b - 22); i += 2) {
          const p = at(i, side, this.halfAt(i) + 1.5);
          pts.push(p);
          add({ ...p, r: 0.3, kind: 'wall', scale: 1 });
          add({ ...at(Math.min(b, i + 1), side, this.halfAt(i) + 1.5), r: 0.3, kind: 'wall', scale: 1 });
        }
        if (pts.length > 1) piece.rails.push({ kind: 'armco', pts });
      }
  }

  /** A windmill, a ruined castle, a pier or a little harbour, now and then. */
  private placeLandmarks(piece: Piece, add: (o: Omit<EObstacle, 'owner'>) => void): void {
    const { a, b, index } = piece;
    if (b - a < 100 || a < 200) return;
    const rng = mulberry32(this.base.seed * 23 + index * 4513 + 7);
    const id = this.base.id;
    const coast = this.coast;
    const roll = rng();
    const windy = id === 'farmland' || id === 'moor' || id === 'coast' || id === 'beach' || id === 'lakes';
    const heading = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(tx - fx, tz - fz);
    const keep = (kind: Landmark['kind'], x: number, z: number, rot: number, clear: number) => {
      piece.landmarks.push({ kind, x, z, rot, seed: Math.floor(rng() * 1e6) });
      // Fell whatever the background forest had grown there.
      for (const t of this.tiles.values()) {
        const gone = t.trees.filter((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < clear * clear);
        if (!gone.length) continue;
        this.removeObstacles(gone);
        t.trees = t.trees.filter((o) => !gone.includes(o));
        t.version++;
      }
    };
    if (coast && roll < 0.15) {
      // Something on the shore abreast of this stretch.
      for (let tries = 0; tries < 12; tries++) {
        const i = a + Math.floor(rng() * (b - a));
        const z = this.zs[i];
        const x = coast.shoreX(z) - coast.side;
        if (coast.cliffAt(z) > 0.25 || this.roadWithin(x, z) < 22) continue;
        const harbour = roll < 0.04 && this.ys[i] < 9;
        keep(harbour ? 'harbour' : 'pier', x, z, coast.side > 0 ? Math.PI / 2 : -Math.PI / 2, harbour ? 26 : 6);
        return;
      }
      return;
    }
    const kind: Landmark['kind'] | null = windy && roll < (coast ? 0.27 : 0.15) ? 'windmill' : id !== 'desert' && id !== 'beach' && roll > 0.96 ? 'ruin' : null;
    if (!kind) return;
    const room = kind === 'ruin' ? 9 : 4;
    for (let tries = 0; tries < 16; tries++) {
      const i = a + Math.floor(rng() * (b - a));
      const side = rng() < 0.5 ? -1 : 1;
      const off = (kind === 'ruin' ? 40 : 32) + rng() * 30;
      const x = this.xs[i] - this.dzs[i] * side * off;
      const z = this.zs[i] + this.dxs[i] * side * off;
      if (this.roadWithin(x, z) < off - 8 || (coast && coast.inland(x, z) < 30) || this.nearTunnel(x, z)) continue;
      const y = this.heightAt(x, z);
      if (this.waterLevel !== null && y < this.waterLevel + 1) continue;
      if (Math.abs(this.heightAt(x + room, z) - y) > room * 0.45 || Math.abs(this.heightAt(x, z + room) - y) > room * 0.45) continue;
      keep(kind, x, z, heading(x, z, this.xs[i], this.zs[i]), kind === 'ruin' ? 13 : 7);
      if (kind === 'ruin') for (let k = 0; k < 6.28; k += 0.4) add({ x: x + Math.cos(k) * 9, z: z + Math.sin(k) * 9, r: 1.2, kind: 'house', scale: 1 });
      else add({ x, z, r: 2.4, kind: 'house', scale: 1 });
      return;
    }
  }

  /** Background forest and scrub of a tile (once its surroundings are settled). */
  populateTile(t: Tile, quality: number): void {
    if (t.populated) return;
    t.populated = true;
    this.ensureHeights(t);
    const b = this.base;
    const rng = mulberry32(b.seed * 31 + t.ti * 7349 + t.tj * 1931);
    const nrm = { x: 0, y: 1, z: 0 };
    const dry = (x: number, z: number) => this.waterLevel === null || this.heightAt(x, z) > this.waterLevel + 0.4;
    if (b.forest > 0) {
      const attempts = Math.round(300 * quality);
      for (let k = 0; k < attempts; k++) {
        const x = t.x0 + rng() * TILE_M;
        const z = t.z0 + rng() * TILE_M;
        const f = this.forestAt(x, z);
        const r = rng();
        if (rng() > f * 0.98 + 0.006) continue;
        if (this.distanceToRoad(x, z) < forestEdgeAt(b.seed, x, z)) continue;
        this.normalAt(x, z, nrm);
        if (nrm.y < 0.8 || !dry(x, z) || this.clearSpot(x, z)) continue;
        const sp: Species = b.species.pine ? (r < 0.8 ? 'pine' : this.pickSpecies(rng())) : this.pickSpecies(r);
        const scale = 0.85 + rng() * 0.75;
        const o: EObstacle = { x, z, r: 0.35 * scale, kind: 'tree', scale, sp, bright: 0.75 + rng() * 0.35, owner: -1 - t.key };
        t.trees.push(o);
        this.addObstacle(o);
      }
    }
    // Palms dotted along the back of the beaches.
    const coast = this.coast;
    if (coast && b.species.palm) {
      const attempts = Math.round(14 * quality);
      for (let k = 0; k < attempts; k++) {
        const z = t.z0 + rng() * TILE_M;
        const x = coast.shoreX(z) - coast.side * (13 + rng() * 34);
        const scale = 0.75 + rng() * 0.6;
        if (x < t.x0 || x >= t.x0 + TILE_M || coast.cliffAt(z) > 0.35 || this.distanceToRoad(x, z) < 10 || !dry(x, z)) continue;
        const o: EObstacle = { x, z, r: 0.35 * scale, kind: 'tree', scale, sp: 'palm', bright: 0.85 + rng() * 0.3, owner: -1 - t.key };
        t.trees.push(o);
        this.addObstacle(o);
      }
    }
    if (b.species.shrub || b.species.cactus) {
      const n = Math.round(26 * quality);
      for (let k = 0; k < n; k++) {
        const x = t.x0 + rng() * TILE_M;
        const z = t.z0 + rng() * TILE_M;
        if (this.distanceToRoad(x, z) < this.halfAt(this.nearestIndex(x, z)) + 5 || !dry(x, z) || (coast && coast.sandAt(x, z) > 0.5) || this.clearSpot(x, z)) continue;
        const s = 0.7 + rng() * 0.7;
        const r = rng();
        const sp = this.pickSpecies(r);
        if (sp === 'shrub') t.scrub.push({ x, z, s, r });
        else {
          // Cacti and the odd tree among the scrub: solid, like the forest.
          const o: EObstacle = { x, z, r: 0.35 * s, kind: 'tree', scale: s, sp, bright: 0.8 + r * 0.3, owner: -1 - t.key };
          t.trees.push(o);
          this.addObstacle(o);
        }
      }
    }
  }

  /** Forget the background content of a tile (it is regenerated on demand). */
  unpopulateTile(t: Tile): void {
    if (!t.populated) return;
    this.removeObstacles(t.trees);
    t.trees = [];
    t.scrub = [];
    t.populated = false;
  }

  dropTile(t: Tile): void {
    this.unpopulateTile(t);
    this.tiles.delete(t.key);
    if (this.lastTile === t) this.lastTile = null;
  }

  dropPiece(p: number): void {
    const pc = this.pieces[p];
    if (!pc) return;
    this.removeObstacles(pc.obstacles);
    this.pieces[p] = null;
  }

  /** Pace notes whose corner starts in [a, b). */
  notesIn(a: number, b: number): PaceNote[] {
    const out: PaceNote[] = [];
    for (let k = this.noteAfter(a); k < this.notes.length && this.notes[k].index < b; k++) out.push(this.notes[k]);
    return out;
  }

  /** First note index with `index >= i` (binary search). */
  noteAfter(i: number): number {
    let lo = 0;
    let hi = this.notes.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (this.notes[m].index < i) lo = m + 1;
      else hi = m;
    }
    return lo;
  }

  boundariesIn(a: number, b: number): number[] {
    const out: number[] = [];
    for (let k = Math.max(1, Math.ceil((a - START) / this.sectorLen)); START + k * this.sectorLen < b; k++) {
      const m = START + k * this.sectorLen;
      if (m < this.finishIndex - 50) out.push(m);
    }
    return out;
  }

  // ---------------------------------------------------------------- streaming
  /** Next piece index to place. */
  get placedPieces(): number {
    return this.pieces.length;
  }

  /** Sample index up to which roadside content is placed. */
  get placedTo(): number {
    return this.pieces.length * PIECE;
  }

  /** Generate / finalise / carve / place ahead of `progress` until the time
   *  budget runs out. Returns true when nothing is left to do for now. */
  advance(progress: number, ahead: number, deadline: number): boolean {
    for (;;) {
      if (performance.now() > deadline) return false;
      const want = Math.min(this.maxSamples, progress + ahead + 2600 + LOOKBACK);
      if (this.xs.length < want) {
        this.generateSegment();
        if (this.xs.length > this.maxSamples) this.popTo(this.maxSamples);
        continue;
      }
      const genEnd = this.complete;
      let goal = progress + ahead + 600 + SLOT;
      for (const sw of this.switchbacks) if (sw.a - 100 < goal && sw.b + 100 > goal) goal = sw.b + 100;
      const finalTarget = Math.min(genEnd ? this.xs.length : this.highWater - LOOKBACK - 300, goal);
      if (this.final < finalTarget) {
        this.finalizeChunk();
        // Forever runs: checkpoints at each sector boundary as the road grows.
        if (!Number.isFinite(this.finishIndex)) {
          const last = this.checkpoints.length ? this.checkpoints[this.checkpoints.length - 1] : START;
          for (let m = last + this.sectorLen; m < this.final; m += this.sectorLen) this.checkpoints.push(m);
        }
        continue;
      }
      // Set pieces are chosen once a whole stretch has its heights.
      if ((this.slots + 1) * SLOT <= this.final || (genEnd && this.final >= this.xs.length && this.slots * SLOT < this.final)) {
        this.dressSlot(this.slots);
        this.slots++;
        continue;
      }
      if (this.reached < this.final) {
        const to = Math.min(this.final, this.reached + 200);
        for (let i = this.reached; i < to; i += 6) this.reach(i);
        this.reached = to;
        continue;
      }
      const carvable = this.carvable;
      if (this.stamped < carvable) {
        const to = Math.min(carvable, this.stamped + 80);
        for (let i = this.stamped; i < to; i++) this.stamp(i);
        this.stamped = to;
        continue;
      }
      const p = this.pieces.length;
      const pa = p * PIECE;
      const lastPiece = genEnd && this.stamped >= this.final - 1;
      if (pa < this.final - 2 && pa < progress + ahead && ((p + 1) * PIECE + 200 <= this.stamped || lastPiece)) {
        this.placePiece(p);
        continue;
      }
      return true;
    }
  }

  /** Index of the next pace note at or after `i - 10` (for the HUD). */
  nextNote(i: number): PaceNote | undefined {
    const corner = this.notes[this.noteAfter(i - 10)];
    const call = this.featureNotes.find((n) => n.index >= i - 10);
    return call && (!corner || call.index < corner.index) ? call : corner;
  }
}
