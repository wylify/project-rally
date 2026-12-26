// Endless / procedural rally: a road that is generated, finalised and carved
// into the ground a little ahead of the car, and forgotten again behind it.
//
// The ground is a sparse grid of square tiles (2.5 m cells, 160 m per tile)
// created only near the road. The centreline is global (index = metres from
// the start) so pace notes, progress and splits work as on a fixed stage.
// The run is split into sectors; each sector has its own time of day and
// weather, blended smoothly across the sector boundaries. Optionally the run
// also passes from one landscape into a neighbouring one every few km (biome
// legs): through a tunnel where the road allows one, else blended gradually.
// The lie of the land (hills, lakes) stays that of the starting biome.
//
// Rendering lives in endlessMesh.ts; this file is pure data and physics.

import { BIOMES, ERA, eastAsian } from './biomes';
import type { Biome, Surface } from './biomes';
import { applySeason, nativeSeason } from './seasons';
import { clamp, fbm, lerp, mulberry32, smoothstep, stream, valueNoise } from './noise';
import { Coast, SEA_LEVEL, SHORE_KEEP } from './coast';
import { CloudTrack, cloudDensity, cloudSurface, looseOver } from './cloud';
import type { CloudLayer } from './cloud';
import { CREEK_CLEAR, FORD_WATER, HILL_REACH, HILL_TAIL, SURF_WATER, TUNNEL_CUT, TUNNEL_VAULT, TUNNEL_WALL, creekBanks, creekDepth, creekGround, hillAt, inCreek, landmarkClear, legHeight, makeCreek, makeTunnelHill, makeArchRidge, roadSurface } from './features';
import type { HillGround, TunnelHill } from './features';
import type { CoveredSpan, Ford, Landmark, Span, Switchbacks } from './features';
import { RoadValley, VALLEY_HILLS, VALLEY_LOOK, VALLEY_STEP } from './valley';
import { ENDLESS_BLOCK, densityAt, denseHook, districtAt, endlessFullness, valleyShare } from './districts';
import { FabricIndex, layFabric } from './fabric';
import { railJoins } from './railTrim';
import { byStreets, inStreet, pavedSide, pavedTown, planFronts, planKerbs, planMouthKerbs } from './kerbRuns';
import { byShed, clearPoles, floorSets, gridKey, planStreets, townFloors, townKeeps, FLOOR_KEEP } from './townGround';
import { CROWD_GROUND, crowdStand, evenGround, inObstacleBox, SIGN_GROUND, TAPE_GROUND, LOST_BELOW } from './roadside';
import { emptyYards, gateCalls, gutterDip, inShell, markGutters, markSpills, onSpill, oilSurface, onRails, pickStructures, planYards, railBump, roofOver, shapeYards, yardClear, yardColliders, yardHalf, yardNotes, yardsEmpty, type YardPlan } from './yards';
import { kitColliders } from './townKit';
import type { Fabric, Plot } from './fabric';
import type { Fullness } from './districts';
import { noGrowth, FLOOR_WIDE, creekCovers, creekFront, creekHeightAt, creekKeeps, creekNear, creekRuns, creekWater, pavedAt, planCreeks, streamBlocks, streamFloors, streamSetback, type StreamHost } from './nipponStream';
import { RAIL_TOP, TOWN_SURFACE, cornerNote, crestsBeforeCorners, cutPiece, eventNotes, forestAtFor, iceAtFor, terrainRawFor, ratedSpacing, unseen, SHRUB_SOFT } from './stage';
import { END_CLEAR, ENDLESS_SWELL, TUNNEL_EASE, TUNNEL_EVEN, WATER_CLEAR, evenTunnel, liftAbove, Massif, RELIEF, SHELF_STEP, Shelf, leanAcross, onShelf, shelfBlend, shelfDrop, shelfShare, shelfTilt, gradeEase, coastRise, fitSwell, levelStart, openVerge, ratedLand, ratedProfile, rhythm, softenCrests, boxBlur, type RoadFeature } from './relief';
import { HILL_LEVELS, TWIST_LEVELS, climbingPerKm } from './levels';
import type { HairpinStyle, Level, Levels } from './levels';
import { RoadPlanner, bankProfile, wearAt, type PlanOptions } from './roadgen';
import { dressService, endsHeight, junctionHeights, onJunctionOf, padWeight } from './ends';
import { pisteDistOf, planSki } from './ski';
import { asianSolids, marketPlan } from './asian';
import { MudField, mudLandOf, mudSurface, mudWetness, placeMud } from './mud';
import type { MudLand, MudRoad, MudSpots } from './mud';
import type { Aqueduct, EndProp, Junction, Pad, SkiRun } from './stage';
import type { Hilltop } from './vistaMesh';
import { isOld } from './nipponOld';
import { FineGround, pavingAt } from './stonePaving';
import { levelStone, stoneGround, stoneMeshY, stoneWeights, stoneWidths } from './stoneStreet';
import { easeFromStart, easeToGantry, forestEdgeAt, roadHalfAt, scatterRoadside } from './scenery';
import type { Obstacle, PaceNote, Prop, Rail, SurfaceSample, Track } from './stage';
import { RoadWalls } from './expressway';
import { EndlessWorks } from './endlessWorks';
import type { LaidWorks, WorksWish } from './endlessWorks';
import { OPEN, outside, overAt } from './sites';
import type { SitePlan } from './sites';
import type { WorksCut } from './worksCut';
import { FloorSurfaces } from './worksFloors';
import { dryPitRows, easeRoom, floorSurface, floorUnder, pitSurface, pitUnder, siteObstacleSteps } from './worksTrack';
import { TIMES, applyConditions, conditionsFor, randomWeather } from './weather';
import type { Conditions, TimeOfDay, Weather } from './weather';

/** Length of road (m) the fabric of an endless road is laid in. */
const FABRIC_STRETCH = 250;

export const CELL = 2.5;
export const TILE = 64; // cells per tile side
export const TILE_M = TILE * CELL;
const TV = TILE + 1; // vertices per tile side
const STAMP_RADIUS = 42;
/** Run-out beside a road that has one (EndlessTrack.runout): its rise per metre,
 *  and the steepest the land beyond it may rise. */
const RUNOUT_SLOPE = 0.25;
const RUNOUT_WALL = 1;

/** Ground `h` at distance `d` from a road of half width `hw` and height `ry`,
 *  kept below a slope that rises gently for `ro` metres past the edge. */
function runoutCap(h: number, ry: number, d: number, hw: number, ro: number): number {
  const e = Math.max(0, d - hw);
  return Math.min(h, ry + 0.05 + Math.min(e, ro) * RUNOUT_SLOPE + Math.max(0, e - ro) * RUNOUT_WALL);
}
const HILL: HillGround = { rise: 0, base: 0, w: 0, out: 0 };
/** Terrain tiles exist this far from the road. */
const NEAR_R = 170;
/** Content is placed in pieces of this many centreline samples. */
export const PIECE = 250;
export const START = 25;
/** With mountainsides beside the road: how far it keeps from any of itself more
 *  than MASSIF_AFTER samples old. */
const MASSIF_APART = 170;
/** How far other parts of the road keep from an onsen valley's. */
const VALLEY_APART = 420;
const MASSIF_AFTER = 1500;
/** Set pieces are chosen one stretch of road this long at a time. */
const SLOT = 500;
/** How far back the generator may tear up road to get out of a dead end. Road
 *  this close to the furthest point reached is not final yet. */
const LOOKBACK = 2000;
/** Runs with works: how far beyond a stretch the road is when what stands beside it is chosen. */
const PACE = 4500;
/** Mountains rise beyond this distance from the guide line the road follows. */
export const CORRIDOR = 700;

export type Species = 'pine' | 'leafy' | 'birch' | 'cactus' | 'shrub' | 'palm' | 'cypress' | 'jungle' | 'bamboo' | 'sakura' | 'sugi';

export interface EObstacle extends Obstacle {
  owner: number;
  sp?: Species;
  bright?: number;
  /** Biome leg whose trees these are (cards are per biome). */
  leg?: number;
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
  /** Twistiness, elevation (0: the run picks) and hairpin width. */
  levels: { twist: number; hills: number; hairpins: HairpinStyle };
  /** Time of day and weather evolve from sector to sector. */
  changing: boolean;
  /** How often the weather changes between sectors (1 = normal, 0 = never; time of day still moves on). */
  weatherRate?: number;
  /** Distance between biome changes in km (0 = the biome stays). */
  biomeKm?: number;
  /** The landscapes it may pass into (see neighboursOf; unset: the original ones). */
  era?: number;
  /** Overrides for the road planner's options (trail mode); unset: as the levels say. */
  plan?: Partial<PlanOptions>;
  /** Industrial landscapes: how much of the road runs through works, and which. */
  works?: WorksWish;
  /** The same as the builder's code, for records and saved routes. */
  worksCode?: string;
}

/** Landscapes a run of era `era` may pass into from biome `id` (inland ones
 *  only: the coastal biomes shape the whole run around the sea). A biome's own
 *  list never changes once released: newer biomes name the older ones they
 *  border, so runs made before them keep their route. */
export function neighboursOf(id: string, era: number): string[] {
  const eraOf = (n: string) => BIOMES.find((b) => b.id === n)?.era ?? 0;
  const out = (BIOMES.find((b) => b.id === id)?.neighbours ?? []).filter((n) => eraOf(n) <= era);
  for (const b of BIOMES) if (b.era && b.era <= era && b.neighbours?.includes(id) && !out.includes(b.id)) out.push(b.id);
  return out;
}

/** Can an endless run starting in this biome move on into others? */
export function biomeCanChange(b: Biome, era = ERA): boolean {
  return !b.shore && neighboursOf(b.id, era).length > 0;
}

/** Shortest distance between biome changes, as a multiple of the sector length and in km. */
export const BIOME_MIN_SECTORS = 2;
export const BIOME_MIN_KM = 3;

/** The distance actually used between biome changes (0 = none). */
export function biomeEvery(b: Biome, biomeKm: number | undefined, sectorKm: number, era = ERA): number {
  if (!biomeKm || !biomeCanChange(b, era)) return 0;
  return Math.max(biomeKm, sectorKm * BIOME_MIN_SECTORS, BIOME_MIN_KM);
}

/** One edge between two biome legs: blend centre and half width (samples). */
interface LegEdge {
  at: number;
  half: number;
  /** A tunnel hides the change. */
  tunnel: boolean;
  /** Placed for good (set pieces of its stretch chosen). */
  settled: boolean;
}

/** Half width of a biome change in the open, in samples (m). */
const LEG_BLEND = 350;
/** A biome change through a tunnel finishes this far past each mouth. */
const LEG_TUNNEL_PAD = 45;

export interface LegMix {
  n0: number;
  n1: number;
  t: number;
}

const mixSurface = (x: Surface, y: Surface, t: number): Surface => ({
  name: t < 0.5 ? x.name : y.name,
  grip: lerp(x.grip, y.grip, t),
  rolling: lerp(x.rolling, y.rolling, t),
  slipPeak: lerp(x.slipPeak, y.slipPeak, t),
  falloff: lerp(x.falloff, y.falloff, t),
  bumpiness: lerp(x.bumpiness, y.bumpiness, t),
});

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
  /** The land under it has changed (a works was set down): measured again when next wanted. */
  rawDirty = false;
  /** Runs with works: the ground with their terraces in it (`sited`), and how much of that is worked out (rows); -1: not needed. */
  rows = -1;
  sited: Float32Array | null = null;
  /** The massif's shape at each vertex, filled in when first wanted. */
  big: Float32Array | null = null;
  /** Bumped whenever something the tile's mesh depends on changes. */
  version = 0;
  /** Range of centreline samples that came within NEAR_R of the tile. */
  reachMin = Infinity;
  reachMax = -1;
  populated = false;
  trees: EObstacle[] = [];
  scrub: { x: number; z: number; s: number; r: number; leg: number; bush?: Obstacle }[] = [];

  constructor(key: number, ti: number, tj: number, land: ((x: number, z: number) => number) | null) {
    this.key = key;
    this.ti = ti;
    this.tj = tj;
    this.x0 = ti * TILE_M;
    this.z0 = tj * TILE_M;
    if (!land) {
      this.rawDirty = true;
      this.rows = 0;
      return;
    }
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
function evolve(c: Conditions, b: Biome, rnd: () => number, sectorKm: number, rate = 1): Conditions {
  let time = c.time;
  if (rnd() < Math.min(0.8, 0.2 + sectorKm * 0.18)) time = TIMES[(TIMES.indexOf(time) + 1) % TIMES.length];
  const P: Record<Weather, [Weather, number][]> = {
    clear: [['clear', 0.5], ['cloudy', 0.35], ['fog', 0.15]],
    cloudy: [['clear', 0.3], ['cloudy', 0.3], ['precip', 0.3], ['fog', 0.1]],
    fog: [['fog', 0.35], ['cloudy', 0.4], ['clear', 0.25]],
    precip: [['precip', 0.45], ['cloudy', 0.45], ['fog', 0.1]],
  };
  let weather = c.weather;
  if (rnd() < Math.min(0.85, 0.35 + sectorKm * 0.2) * rate) {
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

/** A landmark of the piece within `r` of (x, z)? */
function pieceHasNear(piece: Piece, x: number, z: number, r: number): boolean {
  return piece.landmarks.some((m) => (m.x - x) ** 2 + (m.z - z) ** 2 < (r + (m.size ?? 8)) ** 2);
}

/** Chance per 500 m stretch of an aqueduct, and of a hilltop town, by landscape. */
const AQUEDUCT_CHANCE: Record<string, number> = { tuscany: 0.12, coast: 0.04, desert: 0.035, farmland: 0.03, moor: 0.02 };
const HILLTOP_CHANCE: Record<string, number> = { tuscany: 0.16, coast: 0.07, alpine: 0.07, moor: 0.06, farmland: 0.06, forest: 0.04, lakes: 0.03, desert: 0.05, islands: 0.06, karst: 0.03, jungle: 0.02, beach: 0.03, asia: 0.08 };

/** The levels of a run: those chosen, the rest picked from the route's seed. */
export function endlessLevels(cfg: EndlessConfig): Levels {
  const want = cfg.levels;
  const r = mulberry32(cfg.seed ^ 0x4cf5ad43);
  const id = cfg.biome.id;
  const mountain = id === 'alpine' || id === 'moor' || id === 'asia';
  const twist = want.twist || clamp(1 + Math.floor(r() * 4.4) + (mountain ? 1 : 0) - (id === 'lakes' ? 1 : 0), 1, 5);
  const hills = want.hills || (mountain ? 4 : id === 'beach' || id === 'farmland' ? 1 + Math.floor(r() * 2) : 2 + Math.floor(r() * 2));
  return { twist: twist as Level, hills: hills as Level, hairpins: want.hairpins };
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
  /** Pools of mud (mud.ts), placed with each piece. */
  readonly mud = new MudField();
  tunnels: Span[] = [];
  /** Halls, torii rows and rock sheds over the road (era 2; none yet). */
  spans: CoveredSpan[] = [];
  private fullBlocks = new Map<string, Fullness | null>();
  /** Era 2: plots, streets, poles and links beside the road (fabric.ts), one
   *  stretch of FABRIC_STRETCH m at a time, laid once the ground under it is final. */
  private fabricOn = false;
  private fabricK = 0;
  private fabricPrev: Plot[] = [];
  readonly fabrics = new Map<number, Fabric>();
  readonly fabricIndex = new FabricIndex();

  /** Has the fabric of stretch k been laid (or will none ever be)? */
  fabricReady(k: number): boolean {
    return !this.fabricOn || this.fabricK > k;
  }

  /** Is the road's side paved all along here (kerbRuns.ts)? No verge is drawn there. */
  pavedSide(side: number, a: number, b: number): boolean {
    const f = this.fabrics.get(Math.floor(a / FABRIC_STRETCH));
    return !!(f?.kerbs || f?.fronts) && pavedSide(f, side, a, b);
  }

  /** On a side street or its mouth (nothing of the rally's stands there but its closure). */
  inMouth(x: number, z: number, margin = 0.7): boolean {
    const i = this.nearestIndex(x, z);
    const f = i < 0 ? undefined : this.fabrics.get(Math.floor(i / FABRIC_STRETCH));
    return inStreet(f, this, x, z, margin);
  }

  /** Paved ground of a town (nothing grows there). */
  pavedAtPoint(x: number, z: number): boolean {
    const i = this.nearestIndex(x, z);
    const f = i < 0 ? undefined : this.fabrics.get(Math.floor(i / FABRIC_STRETCH));
    return !!f && pavedTown(f, this, this.fabricIndex.plotsNear(x, z, 16), x, z, this.biomeAt(i).family === 'japan' ? 0.35 : 0) || (!!this.pavedAt && !Number.isNaN(pavingAt(this, x, z)));
  }

  private layFabricStretch(k: number): void {
    const a = k * FABRIC_STRETCH;
    const e = Math.min(a + FABRIC_STRETCH, this.final);
    const b = this.biomeAt((a + e) >> 1);
    if (!b.family || (b.family === 'japan' && a >= this.townEnd - 40)) {
      this.fabricPrev = [];
      return;
    }
    // Old-town: an onsen street's hot stream (nipponStream.ts, along the road) keeps plots off its banks.
    const sh: StreamHost = { ...this.stoneSh, stage: false, taken: (x, z, margin) => this.fabricIndex.covers(x, z, margin) };
    let onsenSt = false;
    if (b.family === 'japan') for (let i = a; i <= e && !onsenSt; i += 10) onsenSt = districtAt(this.fullnessAt(i), i)?.kind === 'onsenstreet';
    // (Its creek first, whole runs within these 250 m, from the ground as it is.)
    const before = creekRuns(sh).length;
    if (onsenSt) planCreeks(sh, a, e);
    const f = layFabric(this, b, (i) => this.fullnessAt(i), a, e, this.cfg.seed, {
      blocked: (x, z) => this.clearSpot(x, z, false) || this.yardBlocks(x, z) || (!!this.works && this.onWorksGround(x, z, 6)) || (onsenSt && streamBlocks(sh, x, z)),
      footbridges: this.yards.footbridges,
      prior: this.fabricPrev,
      priorStreets: this.fabrics.get(k - 1)?.streets,
      priorPoles: this.fabrics.get(k - 1)?.poles,
      taken: (q) => this.fabricIndex.hits(q),
      priorPole: this.fabrics.get(k - 1)?.poles.at(-1),
      open: e < this.final,
      firstId: this.fabricIndex.plots.length,
      setback: onsenSt ? (i, side) => streamSetback(sh, i, side) : undefined,
      creek: onsenSt ? (x, z) => creekCovers(sh, x, z, 0.4) : undefined,
    });
    if (!this.fineGround)
      this.fineGround = new FineGround(
        this,
        (px, pz) => {
          // (On the border of the last tile there is, that one's.)
          let h = this.sample('height', px, pz);
          for (const [a, b] of [[1e-4, 0], [0, 1e-4], [1e-4, 1e-4]]) if (Number.isNaN(h)) h = this.sample('height', px - a, pz - b);
          return this.stoneMesh(px, pz, h);
        },
        (x, z) => (this.creekHost && creekNear(sh, x, z) ? creekHeightAt(sh, x, z) : NaN),
        (p) => {
          for (const fab of this.fabrics.values()) if (fab.plots.includes(p)) return fab.plots;
          return [];
        },
        (p) => this.biomeAt(p.i).family === 'industrial',
      );
    if (b.family === 'japan' && !this.pavedAt) {
      this.meshY = (x, z, y) => this.stoneMesh(x, z, y);
      this.pavedAt = (i) => pavedAt(sh, i);
      // An onsen street in winter is warmed and swept: wet and cold, but never icy.
      this.warmAt = (i) => this.biomeAt(i).groundKind === 'snow' && sh.districtAt(i)?.kind === 'onsenstreet' && pavedAt(sh, i);
    }
    // Town-layout-2: the side streets' own levels, and the ground under the streets, lots and
    // forecourts set to the surfaces drawn on it (townGround.ts); the tiles under them redone.
    planStreets(f, this);
    if (b.family === 'industrial')
      planKerbs(f, this, (i, side) => {
        const o = side * (this.halfAt(i) + 0.7);
        const [x, z] = [this.xs[i] - this.dzs[i] * o, this.zs[i] + this.dxs[i] * o];
        return i < a || i > e || this.yardBlocks(x, z) || this.clearSpot(x, z, false);
      });
    else if (f.streets.length)
      planMouthKerbs(f, this, (i, side) => {
        const o = side * (this.halfAt(i) + 0.7);
        const [x, z] = [this.xs[i] - this.dzs[i] * o, this.zs[i] + this.dxs[i] * o];
        return i < a || i > e || this.yardBlocks(x, z) || this.clearSpot(x, z, false) || pavedAt(sh, i) || (onsenSt && creekCovers(sh, x, z, 0.4));
      });
    if (b.family === 'japan')
      planFronts(f, this, (i, side) => {
        const o = side * (this.halfAt(i) + 0.7);
        return this.yardBlocks(this.xs[i] - this.dzs[i] * o, this.zs[i] + this.dxs[i] * o);
      });
    const floors = townFloors(f, this, b.family);
    const dug = creekRuns(sh).slice(before);
    if (dug.length) {
      const wide = streamFloors(sh, a, e, FLOOR_WIDE);
      floors.unshift(...streamFloors(sh, a, e), ...byStreets(f, this, wide));
      floors.push(...wide);
      // The car feels the sunken bed, the tiles are drawn lowered round it (they are redone below).
      this.creekHost = sh;
      this.creekFront ??= (x, z) => creekFront(sh, x, z);
      for (const q of creekKeeps(sh, dug)) this.fabricIndex.keep(q);
    }
    const sets = floorSets(floors, CELL, (x, z) => {
      const i = this.nearestIndex(x, z);
      return (i >= 0 && this.distanceToRoad(x, z) < this.halfAt(i) + FLOOR_KEEP) || byShed(this.yards, this, x, z) || !!this.works?.floored(x, z);
    });
    for (const [key, y] of sets) {
      this.townGround.set(key, y);
      const gi = Math.floor(key / 2097152) - (1 << 20);
      const gj = (key % 2097152) - (1 << 20);
      for (const [di, dj] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
        const t = this.tileForCell(gi + di, gj + dj);
        if (t && !t.heightsDirty) {
          t.heightsDirty = true;
          t.version++;
        }
      }
    }
    // Town-layout-4: the flights, gates and footbridge stairs keep their ground (as stage.ts).
    const keeps = townKeeps(f, this, b.family, this.yards.footbridges.filter((q) => q.i > a - 30 && q.i < e + 30));
    clearPoles(f, this, keeps);
    for (const q of keeps) this.fabricIndex.keep(q);
    this.fabrics.set(k, f);
    this.fabricIndex.add(f);
    this.fineGround?.forget();
    this.fabricPrev = f.plots;
    for (const n of gateCalls(f.links, (x, z) => this.nearestIndex(x, z), (i) => i < START + 60 || this.featureNotes.some((m) => m.index > i - 70 && m.index < i + 20))) this.addCall(n);
    // What the car can hit of it (townKit.ts draws the same layouts). Straight into
    // the grid: no scenery tile is waiting on it.
    for (const c of kitColliders(f, b.family, this)) {
      const o: EObstacle = { ...c.o, sp: undefined, owner: -1e9 };
      const key = obsKey(Math.floor(o.x / 10), Math.floor(o.z / 10));
      let l = this.obsGrid.get(key);
      if (!l) this.obsGrid.set(key, (l = []));
      l.push(o);
      if (c.plot >= 0) {
        let own = this.fabricObs.get(c.plot);
        if (!own) this.fabricObs.set(c.plot, (own = []));
        own.push(o);
      }
    }
  }

  /** Town-layout-2: heights set at grid points (gridKey) under the town's streets, lots and forecourts. */
  private townGround = new Map<number, number>();

  /** The colliders of each plot, so a plot the road came through later can take them away. */
  private fabricObs = new Map<number, EObstacle[]>();

  /** The road has come through plot `id` (its mesh is not drawn): it stops being solid. */
  dropFabricPlot(id: number): void {
    const own = this.fabricObs.get(id);
    if (!own) return;
    this.removeObstacles(own);
    this.fabricObs.delete(id);
  }

  /** How full the road is around sample i (era-2 landscapes; districts.ts).
   *  One pace shape per block of ENDLESS_BLOCK m, from the seed, the block and
   *  the landscape there (legs depend on distance alone), so it streams. */
  fullnessAt(i: number): Fullness | null {
    const b = this.biomeAt(i);
    if (!b.family) return null;
    const k = Math.floor(i / ENDLESS_BLOCK);
    const key = `${k}:${b.id}`;
    if (!this.fullBlocks.has(key)) this.fullBlocks.set(key, endlessFullness(b, this.cfg.seed, k, (p, q) => q < this.finishIndex - 100 && !this.nominalEdgeIn(p - 500, q + 500)));
    if (this.works && !this.clipped.has(key)) this.clipFullness(key);
    return this.fullBlocks.get(key)!;
  }
  /** The hill over each tunnel. */
  protected hills: TunnelHill[] = [];
  /** Road samples with a rock arch over them. */
  arches: number[] = [];
  /** Era 2: halls, drift pads, rail crossings and raised yards (yards.ts), stretch by stretch. */
  yards: YardPlan = emptyYards();
  switchbacks: Switchbacks[] = [];
  /** Ground level each switchback slope starts from (same order). */
  protected switchBases: number[] = [];
  /** Calls for set pieces, kept apart from the corner notes the generator rewinds. */
  protected featureNotes: PaceNote[] = [];
  /** Stretches of road [0, slots) have their set pieces chosen. */
  protected slots = 0;
  /** Where the next switchbacks may start. */
  protected nextSwitch = Infinity;
  protected switchRng: () => number;
  waterLevel: number | null = null;
  // ---- the start area and big things in view
  /** The public road the run starts from, and the service park beside it. */
  junctions: Junction[] = [];
  pads: Pad[] = [];
  /** Tents, vans and signs at the start; boards at the stop control (finite runs). */
  endProps: EndProp[] = [];
  aqueducts: (Aqueduct & { p: number })[] = [];
  hilltops: (Hilltop & { p: number })[] = [];
  skiRuns: (SkiRun & { p: number })[] = [];
  /** Circles later road keeps out of: [x, z, r]. */
  protected keepOut: [number, number, number][] = [];
  protected tarmac: Surface;
  protected gravel: Surface;
  /** Height of whatever the next queries are for (no road passes over another here). */
  level = NaN;
  get signSeed(): number {
    return this.base.seed;
  }
  readonly sectorLen: number;
  /** Width of the condition blend around each sector boundary (samples). */
  readonly blend: number;

  // ---- generator state
  protected heads: number[] = [];
  protected raw: number[] = [];
  protected gx = 0;
  protected gz = 0;
  protected gh = 0;
  protected lastDir = 1;
  protected fails = 0;
  /** Accepted segments, so a dead end can be backed out of. */
  protected segments: { n: number; x: number; z: number; h: number; dir: number; notes: number }[] = [];
  /** Furthest the road has ever got, and how often it has backed up since passing it. */
  protected highWater = 0;
  /** Times it was let out from between works lately. */
  private freed = 0;
  protected stuck = 0;
  protected rng: () => number;
  protected planner: RoadPlanner;
  /** Cross-fall of the road per sample (as on the stages). */
  bank: number[] = [];
  protected hash = new Map<number, number[]>();
  protected maxSamples: number;
  /** Samples [0, final) have final road heights. */
  final = 0;
  /** Samples [0, stamped) are carved into the ground. */
  stamped = 0;
  protected reached = 0;
  /** Pieces [0, pieces.length) have their content placed. */
  pieces: (Piece | null)[] = [];

  // ---- ground
  readonly tiles = new Map<number, Tile>();
  protected lastTile: Tile | null = null;
  protected obsGrid = new Map<number, EObstacle[]>();
  /** The scattered scrub the car pushes through (bushesNear). */
  private bushGrid = new Map<number, Obstacle[]>();
  /** Rally only: the trail's scrub is just drawn. */
  protected softScrub = true;
  protected conds: Conditions[] = [];
  protected dressed: Biome[] = [];
  protected condRng: () => number;
  protected surfCache = new Map<number, { road: Surface; verge: Surface; ice: number }>();
  // ---- biome legs
  /** Samples between biome changes (Infinity = the biome stays). */
  readonly legLen: number;
  /** Undressed biome of each leg (leg 0 is `base`). */
  protected legs: Biome[] = [];
  protected legRng: () => number;
  /** Edges whose place is settled (edge n lies between legs n - 1 and n). */
  protected edges = new Map<number, LegEdge>();
  protected legDressed = new Map<number, { cond: Conditions; dressed: Biome }>();
  /** Where the car is (sample), for things far from the road. */
  focus = START;

  /** The levels the run is built to. */
  readonly levels: Levels;

  constructor(cfg: EndlessConfig) {
    const levels = (this.levels = endlessLevels(cfg));
    this.cfg = cfg;
    this.base = { ...cfg.biome, seed: cfg.seed % 1000003, ...ratedLand(cfg.biome, levels.hills) };
    const shore = this.base.shore;
    this.coast = shore ? new Coast(this.base.seed, cfg.seed % 2 ? 1 : -1, shore.cliffs, (z) => this.guideX(z)) : null;
    if (this.coast) this.coast.isles = this.base.isles ?? 0;
    const every = this.coast ? 0 : biomeEvery(this.base, cfg.biomeKm, cfg.sectorKm, cfg.era ?? 0);
    this.legLen = every > 0 ? Math.round(every * 1000) : Infinity;
    this.legs.push(this.base);
    this.legRng = mulberry32(cfg.seed ^ 0x1b873593);
    this.rng = mulberry32(cfg.seed);
    const plan: PlanOptions = { twist: TWIST_LEVELS[levels.twist].twist, elevation: HILL_LEVELS[levels.hills].elevation, levels };
    // Era-2 runs: districts decide the road through them. Older runs (and
    // trails, which pass no era) never ask, so their roads stay as they were.
    if ((cfg.era ?? 0) >= 2 && (this.base.family || every > 0)) plan.dense = denseHook((pos) => this.fullnessAt(pos));
    this.fabricOn = !!plan.dense;
    this.planner = new RoadPlanner(cfg.seed, cfg.plan ? { ...plan, ...cfg.plan } : plan);
    this.condRng = mulberry32(cfg.seed ^ 0x5bd1e995);
    // Switchbacks: on steep, twisty runs.
    this.switchRng = mulberry32(cfg.seed ^ 0x6c8e9cf5);
    const ladders = levels.hills >= 4 && levels.twist >= 3;
    if (!this.coast && ladders) this.nextSwitch = 1500 + Math.floor(this.switchRng() * 1200);
    this.sectorLen = Math.round(cfg.sectorKm * 1000);
    // (Works begin soon after a sector does, and have one weather: a run that is all works changes it faster.)
    const works = (cfg.era ?? 0) >= 2 && (this.base.family === 'industrial' || every > 0);
    this.blend = clamp(this.sectorLen * 0.35, 120, works && this.base.family === 'industrial' ? 220 : 450);
    const total = cfg.lengthKm > 0 ? Math.round(cfg.lengthKm * 1000) : Infinity;
    this.finishIndex = START + total;
    this.maxSamples = Number.isFinite(total) ? this.finishIndex + 420 : Infinity;
    this.fitRelief(levels);
    const m = new Massif(levels.hills, this.base.seed);
    if (m.amp) this.massif = m;
    // Shelf roads, where this landscape (or one the run may pass into) has them.
    if (!this.coast && ((this.base.shelf ?? 0) > 0 || this.switching)) {
      const drop = shelfDrop(levels.hills);
      this.shelf = new Shelf(drop.up, drop.down);
    }
    if (Number.isFinite(total)) for (let k = 1; START + k * this.sectorLen < this.finishIndex - 50; k++) this.checkpoints.push(START + k * this.sectorLen);
    // First sector's conditions from the menu choices.
    const r = mulberry32(cfg.seed ^ 0x2545f491);
    const time = cfg.time === 'random' ? TIMES[Math.floor(r() * TIMES.length)] : cfg.time;
    const weather: Weather = cfg.weather === 'random' ? randomWeather(this.base, r) : cfg.weather;
    this.conds.push(conditionsFor(this.base, time, weather));
    this.dressed.push(applyConditions(this.base, this.conds[0]));
    this.biome = this.dressed[0];
    this.computeWater();
    const d0 = this.dressed[0];
    this.tarmac = d0.roadKind === 'snow' ? d0.road : TOWN_SURFACE;
    this.gravel = d0.roadKind === 'snow' ? d0.road : roadSurface('gravel', d0);
    if (works) this.works = this.startWorks();
    // Run-up straight.
    for (let i = 0; i < 80; i++) this.pushSample();
  }

  /** The top hill level. */
  protected get wild(): boolean {
    return this.levels.hills === 5;
  }

  /** Mountainsides and valleys standing back from the road. */
  protected massif: Massif | null = null;
  /** Road samples the massif has been told of. */
  protected massifTo = 0;

  /** The mountains at (x, z) over the land the road is laid on. */
  protected massifAt(x: number, z: number, shape?: number): number {
    const m = this.massif;
    if (!m) return 0;
    let k = m.share(x, z) * (this.coast ? smoothstep(60, 220, this.coast.inland(x, z)) : 1);
    if (k > 0 && this.works) k *= this.works.open(x, z);
    return k > 0 ? (shape ?? m.shape(x, z)) * k : 0;
  }

  /** The land as it looks away from the road: `land` with the mountains on it. */
  country(x: number, z: number): number {
    let h = this.land(x, z) + this.massifAt(x, z);
    if (this.shelf) h = onShelf(h, this.shelf.height(x, z), this.waterLevel);
    if (this.valley) h = this.valley.lay(x, z, h);
    return this.works ? this.works.under(x, z, this.works.ground(x, z, h)) : h;
  }

  /** Era 2, Japan: now and then an onsen stretch lies in a valley of its own (valley.ts), raised round the road as
   *  it settles. The road itself knows nothing of its hills. */
  valley: RoadValley | null = null;
  /** Road samples the valleys have been told of, and the land that changed since the far view was last told [x0, z0, x1, z1]. */
  private valleyTo = 0;
  valleyMoved: [number, number, number, number] | null = null;

  /** How much of an onsen valley sample i is (0..1); `near`: the most of it within so many metres along the road. */
  valleyAt(i: number, near = 0): number {
    if (!this.fabricOn || i < 0) return 0;
    let k = valleyShare(this.fullnessAt(i), i);
    for (let d = 160; k < 1 && d < near + 160; d += 160) {
      const e = Math.min(d, near);
      k = Math.max(k, valleyShare(this.fullnessAt(i + e), i + e), i > e ? valleyShare(this.fullnessAt(i - e), i - e) : 0);
    }
    return k;
  }

  /** Lays the valleys round the road whose heights are settled, a little at a time. Returns false once up to date. */
  private settleValley(): boolean {
    if (!this.fabricOn) return false;
    let left = 8;
    const stale = new Set<Tile>();
    const moved = (x: number, z: number) => {
      const b = this.valleyMoved;
      if (!b) this.valleyMoved = [x, z, x, z];
      else [b[0], b[1], b[2], b[3]] = [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)];
      for (const dx of [-20, 20])
        for (const dz of [-20, 20]) {
          const t = this.tiles.get(tileKey(Math.floor((x + dx) / TILE_M), Math.floor((z + dz) / TILE_M)));
          if (t) stale.add(t);
        }
    };
    const from = this.valleyTo;
    while (this.valleyTo < this.final && left > 0) {
      const i = this.valleyTo;
      // (Open road far from any valley: on to the next stretch.)
      if (i % 100 === 0 && !this.valleyAt(i, VALLEY_LOOK + 100)) {
        this.valleyTo = Math.min(this.final, i + 100);
        if (this.valleyTo % 100) this.valleyTo -= this.valleyTo % 100;
        if (this.valleyTo === i) break;
        continue;
      }
      if (!this.valley) this.valley = new RoadValley(VALLEY_HILLS, this.base.seed);
      if (i % 1000 === 0) this.valley.drop(this.xs[i], this.zs[i], 5000);
      this.valley.add(this.xs[i], this.zs[i], this.ys[i], this.valleyAt(i), moved);
      this.valleyTo += VALLEY_STEP;
      left--;
    }
    for (const t of stale) {
      this.unsite(t);
      t.heightsDirty = true;
      t.version++;
    }
    return this.valleyTo > from;
  }

  /** Heights between which the land counts as high ground (estimated once, from the land around the start). */
  protected highBand: [number, number] | null = null;

  /** 0..1: how high up height y is in this country (for its bare rock). */
  altitude(y: number): number {
    if (!this.highBand) {
      const hs: number[] = [];
      for (let j = -20; j <= 20; j++) for (let i = -20; i <= 20; i++) hs.push(this.land(i * 75, j * 75));
      hs.sort((p, q) => p - q);
      const lo = hs[Math.floor(hs.length * 0.15)];
      this.highBand = [lo, Math.max(lo + 1, hs[Math.floor(hs.length * 0.55)])];
    }
    return smoothstep(this.highBand[0], this.highBand[1], y);
  }

  /** Shelf roads: the land tilted across the road (relief.ts), and each settled sample's tilt. */
  protected shelf: Shelf | null = null;
  protected shelfT: number[] = [];

  /** How fully sample i is a shelf (0..1): by its landscape, unless it passes
   *  something that wants level ground. */
  protected shelfGate(i: number): number {
    const share = (this.switching ? this.biomeAt(i) : this.base).shelf ?? 0;
    if (!share || i < START + 150 || this.works?.of(i, 90)) return 0;
    if (this.switchbacks.some((sw) => i > sw.a - 60 && i < sw.b + 60) || this.tunnelIdx(i, 80) || this.fords.some((f) => Math.abs(f.i - i) < 70)) return 0;
    // Hairpins: the land would lean both ways at once.
    const p = Math.max(0, i - 25);
    const q = Math.min(this.xs.length - 1, i + 25);
    if (Math.acos(clamp(this.dxs[p] * this.dxs[q] + this.dzs[p] * this.dzs[q], -1, 1)) > 2.2) return 0;
    return shelfShare(share, this.base.seed, i);
  }

  /** How fully a shelf sample i is, and which way (-1..1). */
  shelfAt(i: number): number {
    return i >= 0 && i < this.shelfT.length ? this.shelfT[i] : 0;
  }

  /** Lays the shelves along the road that can no longer be torn up, as the
   *  massif is (with the same margin before the ground is shown). Returns false
   *  once it is up to date. */
  protected settleShelf(): boolean {
    const sh = this.shelf;
    if (!sh) return false;
    const to = Math.min(this.xs.length - 40, this.complete ? this.xs.length : this.highWater - LOOKBACK);
    const from = this.shelfT.length;
    if (from >= to) return false;
    const stale = new Set<Tile>();
    const moved = (x: number, z: number) => {
      for (const dx of [-8, 8])
        for (const dz of [-8, 8]) {
          const t = this.tiles.get(tileKey(Math.floor((x + dx) / TILE_M), Math.floor((z + dz) / TILE_M)));
          if (t) stale.add(t);
        }
    };
    const ground = (x: number, z: number) => this.land(x, z);
    const end = Math.min(to, from + 300);
    for (let i = from; i < end; i += SHELF_STEP) {
      // Evened along the road: soft ends, and the lean of the land around it.
      let k = 0;
      let lean = 0;
      let n = 0;
      for (let j = i - 30; j <= i + 30; j += SHELF_STEP) {
        const c = clamp(j, 0, this.xs.length - 1);
        k += this.shelfGate(c);
        lean += leanAcross(ground, this.xs[c], this.zs[c], this.dxs[c], this.dzs[c]);
        n++;
      }
      const jump = this.notesIn(i - 50, i + 50).some((nt) => nt.kind === 'jump');
      const t = jump ? 0 : shelfTilt(k / n, lean / n);
      for (let j = i; j < i + SHELF_STEP; j++) this.shelfT.push(t);
      sh.add(this.xs[i], this.zs[i], this.dxs[i], this.dzs[i], t, moved);
    }
    for (const t of stale) {
      this.unsite(t);
      t.heightsDirty = true;
      t.version++;
    }
    return true;
  }

  /** Tells the massif of the road that can no longer be torn up, well ahead of
   *  the ground being shown. Returns false once it is up to date. */
  protected settleMassif(): boolean {
    const m = this.massif;
    if (!m) return false;
    const to = Math.min(this.xs.length, this.complete ? this.xs.length : this.highWater - LOOKBACK);
    if (this.massifTo >= to) return false;
    const stale = new Set<Tile>();
    const moved = (x: number, z: number) => {
      // (A grid point shapes the ground a cell each way of it.)
      for (const dx of [-14, 14])
        for (const dz of [-14, 14]) {
          const t = this.tiles.get(tileKey(Math.floor((x + dx) / TILE_M), Math.floor((z + dz) / TILE_M)));
          if (t) stale.add(t);
        }
    };
    const end = Math.min(to, this.massifTo + 350);
    for (let i = this.massifTo; i < end; i += 7) {
      const nearEnd = i < START + 7 || Math.abs(i - this.finishIndex) < 4;
      m.add(this.xs[i], this.zs[i], nearEnd ? END_CLEAR : 0, moved);
    }
    this.massifTo += Math.ceil((end - this.massifTo) / 7) * 7;
    for (const t of stale) {
      this.unsite(t);
      t.heightsDirty = true;
      t.version++;
    }
    return true;
  }

  /** Rated runs: long hills raised under the road, as big as it takes for it to
   *  climb what the level asks (tried along a winding line like the road's,
   *  following the one it is steered along). */
  protected fitRelief(levels: Levels): void {
    const N = 7000;
    const px = new Float64Array(N);
    const pz = new Float64Array(N);
    let x = this.guideX(0);
    let z = 0;
    for (let s = 0; s < N; s++) {
      const h = 1.2 * Math.sin(s / 71) + 0.7 * Math.sin(s / 29 + 1);
      x += Math.sin(h) + (this.guideX(z) - x) * 0.004;
      z += Math.cos(h);
      px[s] = x;
      pz[s] = z;
    }
    this.base.swell = fitSwell((a) => {
      this.base.swell = a;
      // (The lakes lie where the new land puts them, and the road stays above.)
      this.computeWater();
      const floor = this.waterLevel === null ? -Infinity : this.waterLevel + (this.coast ? 2.2 : 2.8);
      const raw = new Array<number>(N);
      for (let s = 0; s < N; s++) raw[s] = Math.max(floor, this.land(px[s], pz[s]));
      const ys = ratedProfile(raw, levels.hills, gradeEase(this.base.roadKind));
      rhythm(ys, levels.hills, this.base.seed, () => true);
      return climbingPerKm(softenCrests(ys, levels.hills, gradeEase(this.base.roadKind)), 0, N);
    }, HILL_LEVELS[levels.hills].target, ENDLESS_SWELL);
  }

  get length(): number {
    return this.xs.length;
  }

  /** Has the whole (finite) road been generated? */
  get complete(): boolean {
    return this.xs.length >= this.maxSamples;
  }

  // ---------------------------------------------------------------- width
  protected widths: number[] = [];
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
      if (this.works) w = this.works.widthAt(i, w);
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
      const next = this.cfg.changing ? evolve(prev, this.base, this.condRng, this.cfg.sectorKm, this.cfg.weatherRate ?? 1) : prev;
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

  protected tmpMix = { k0: 0, k1: 0, t: 0 };
  protected tmpLeg: LegMix = { n0: 0, n1: 0, t: 0 };
  /** Road / verge surfaces and ice amount at sample `i` (cached, 8 blend steps). */
  surfacesAt(i: number): { road: Surface; verge: Surface; ice: number } {
    const m = this.mixAt(i, this.tmpMix);
    const l = this.legMixAt(i, this.tmpLeg);
    const step = Math.round(m.t * 8);
    const lstep = l.n0 === l.n1 ? 0 : Math.round(l.t * 8);
    const key = ((m.k0 * 9 + step) * 65536 + l.n0) * 9 + lstep;
    let s = this.surfCache.get(key);
    if (!s) {
      const t = step / 8;
      const side = (n: number) => {
        const a = this.dressedAt(m.k0, n);
        const b = this.dressedAt(m.k1, n);
        return { road: mixSurface(a.road, b.road, t), verge: mixSurface(a.verge, b.verge, t), ice: lerp(a.ice?.amount ?? 0, b.ice?.amount ?? 0, t) };
      };
      s = side(l.n0);
      if (lstep > 0) {
        const o = side(l.n1);
        const u = lstep / 8;
        s = { road: mixSurface(s.road, o.road, u), verge: mixSurface(s.verge, o.verge, u), ice: lerp(s.ice, o.ice, u) };
      }
      this.surfCache.set(key, s);
    }
    return s;
  }

  iceSurface(): Surface | null {
    for (const d of this.dressed) if (d.ice) return d.ice.surface;
    for (const e of this.legDressed.values()) if (e.dressed.ice) return e.dressed.ice.surface;
    return null;
  }

  // ---------------------------------------------------------------- biome legs
  /** Does this run pass from one biome into others? */
  get switching(): boolean {
    return Number.isFinite(this.legLen);
  }

  /** Where edge n would be, kept clear of the sector gantries. */
  protected nominalEdge(n: number): number {
    return START + n * this.legLen + (Math.min(this.sectorLen, SLOT) >> 1);
  }

  private nominalEdgeIn(a: number, b: number): boolean {
    if (!this.switching) return false;
    for (let n = Math.max(1, Math.floor((a - START) / this.legLen) - 1); this.nominalEdge(n) < b; n++) if (this.nominalEdge(n) > a) return true;
    return false;
  }

  /** Edge n, between legs n - 1 and n (n >= 1). */
  protected edge(n: number): LegEdge {
    let e = this.edges.get(n);
    if (!e) this.edges.set(n, (e = { at: this.nominalEdge(n), half: LEG_BLEND, tunnel: false, settled: false }));
    return e;
  }

  /** Biome legs at sample `i` as a blend of two: (n0, n1, t). */
  legMixAt(i: number, out: LegMix): LegMix {
    out.n0 = out.n1 = 0;
    out.t = 0;
    if (!this.switching) return out;
    // Settled edges stay within a stretch of road of their nominal place.
    let n = Math.max(0, Math.floor((i - START) / this.legLen));
    if (n > 0 && i < this.edge(n).at) n--;
    const e0 = n > 0 ? this.edge(n) : null;
    const e1 = this.edge(n + 1);
    if (e0 && i < e0.at + e0.half) {
      out.n0 = n - 1;
      out.n1 = n;
      out.t = smoothstep(e0.at - e0.half, e0.at + e0.half, i);
    } else if (i > e1.at - e1.half) {
      out.n0 = n;
      out.n1 = n + 1;
      out.t = smoothstep(e1.at - e1.half, e1.at + e1.half, i);
    } else out.n0 = out.n1 = n;
    return out;
  }

  /** The leg that has the upper hand at sample `i`. */
  legAt(i: number): number {
    const l = this.legMixAt(i, this.tmpLeg);
    return l.t < 0.5 ? l.n0 : l.n1;
  }

  /** A leg picked at random by its share at sample `i` (r in 0..1): scenery thins out and mixes across a change. */
  ditherLeg(i: number, r: number): number {
    const l = this.legMixAt(i, this.tmpLeg);
    return r < l.t ? l.n1 : l.n0;
  }

  /** Undressed biome at sample `i` (the leg with the upper hand). */
  biomeAt(i: number): Biome {
    return this.legBiome(this.legAt(i));
  }

  /** Undressed biome of leg n, chosen among the neighbours of the one before. */
  legBiome(n: number): Biome {
    while (this.legs.length <= n) {
      const prev = this.legs[this.legs.length - 1];
      const before = this.legs.length > 1 ? this.legs[this.legs.length - 2].id : '';
      const all = neighboursOf(prev.id, this.cfg.era ?? 0);
      if (!all.length) all.push(this.base.id);
      // Onward, not straight back where it came from.
      const fresh = all.filter((id) => id !== before);
      const opts = fresh.length ? fresh : all;
      this.legs.push(this.makeLeg(opts[Math.floor(this.legRng() * opts.length)]));
    }
    return this.legs[n];
  }

  protected makeLeg(id: string): Biome {
    const raw = BIOMES.find((b) => b.id === id)!;
    const startRaw = BIOMES.find((b) => b.id === this.base.id) ?? this.base;
    // A chosen season holds for the whole run; else each biome has its usual one.
    const season = this.base.season && this.base.season !== nativeSeason(startRaw) ? this.base.season : nativeSeason(raw);
    const b = applySeason(raw, season);
    // The lie of the land (and its lakes) stays that of the start.
    return { ...b, seed: this.base.seed, hilliness: this.base.hilliness, swell: this.base.swell, mountains: b.mountains * RELIEF[this.levels.hills].mountains, water: b.water ?? (this.base.water ? { ...this.base.water } : null) };
  }

  /** Name of the biome at sample `i`. */
  biomeNameAt(i: number): string {
    return this.biomeAt(i).name;
  }

  /** Biome changes (edge sample, through a tunnel?) whose blend reaches [a, b). */
  legEdgesIn(a: number, b: number): LegEdge[] {
    if (!this.switching) return [];
    const out: LegEdge[] = [];
    for (let n = Math.max(1, Math.floor((a - START) / this.legLen) - 1); this.nominalEdge(n) - 400 < b; n++) {
      const e = this.edge(n);
      if (e.at + e.half > a && e.at - e.half < b) out.push(e);
    }
    return out;
  }

  /** Conditions of sector k in leg n. */
  condAt(k: number, n: number): Conditions {
    return n === 0 ? this.condFor(k) : this.legCond(k, n).cond;
  }

  /** Biome of leg n dressed for sector k's time and weather. */
  dressedAt(k: number, n: number): Biome {
    return n === 0 ? this.dressedFor(k) : this.legCond(k, n).dressed;
  }

  protected legCond(k: number, n: number): { cond: Conditions; dressed: Biome } {
    const key = k * 65536 + n;
    let e = this.legDressed.get(key);
    if (!e) {
      const c = this.condFor(k);
      const b = this.legBiome(n);
      const cond = conditionsFor(b, c.time, c.weather);
      this.legDressed.set(key, (e = { cond, dressed: applyConditions(b, cond) }));
    }
    return e;
  }

  /** Settles edge n in stretch k of the road: through a tunnel near its nominal
   *  place if the road is straight enough there for a bore. */
  protected settleEdge(n: number, k: number): boolean {
    const e = this.edge(n);
    if (e.settled) return false;
    e.settled = true;
    const half = 38;
    const lim = 0.008;
    const lo = Math.max(k * SLOT + 130, e.at - 220);
    const hi = Math.min((k + 1) * SLOT, this.final, e.at + 220) - 130;
    let best = -1;
    let bd = Infinity;
    for (let i = lo; i <= hi; i += 3) {
      if (Math.abs(i - e.at) >= bd || i > this.finishIndex - 150) continue;
      const gantry = START + Math.round((i - START) / this.sectorLen) * this.sectorLen;
      if (Math.abs(i - gantry) < half + 40) continue;
      if (this.switchbacks.some((sw) => i > sw.a - 150 && i < sw.b + 150)) continue;
      if (this.tunnels.some((t) => i > t.a - 150 && i < t.b + 150)) continue;
      if (this.works?.between(i - half - 100, i + half + 100)) continue;
      let straight = true;
      for (let j = i - half; j <= i + half && straight; j += 4) straight = this.bend(j) <= lim;
      if (!straight || !this.boreFits(i, half)) continue;
      best = i;
      bd = Math.abs(i - e.at);
    }
    if (best < 0) return false;
    this.placeTunnel(best, half);
    e.at = best;
    e.half = half + LEG_TUNNEL_PAD;
    e.tunnel = true;
    return true;
  }

  /** A rated road runs through a tunnel at one even slope: is that possible at
   *  sample i, with no jump called there and the road kept out of the water? */
  protected boreFits(i: number, half: number): boolean {
    const a = i - half - TUNNEL_EVEN;
    const b = i + half + TUNNEL_EVEN;
    if (this.notesIn(a - 40, b).some((n) => n.kind === 'jump' || n.kind === 'crest')) return false;
    if (this.waterLevel === null) return true;
    const from = a - TUNNEL_EASE - 20;
    const ys = this.ys.slice(from, b + TUNNEL_EASE + 21);
    evenTunnel(ys, i - half - from, i + half - from);
    return ys.every((y) => y > this.waterLevel! + 0.5);
  }

  protected placeTunnel(i: number, half: number): void {
    const a = i - half - TUNNEL_EVEN;
    const b = i + half + TUNNEL_EVEN;
    evenTunnel(this.ys, i - half, i + half);
    // The crests that were called there are gone.
    this.featureNotes = this.featureNotes.filter((n) => !(n.kind === 'crest' && n.index + 40 > a - 20 && n.index + 40 < b));
    this.tunnels.push({ a: i - half, b: i + half });
    for (let j = i - half - 20; j <= i + half + 20; j++) this.widths[j] = lerp(this.halfAt(j), 3.7, smoothstep(half + 20, half, Math.abs(j - i)));
    this.raiseHill(makeTunnelHill(this, i - half, i + half, this.final, this.base.seed), half);
    this.addCall({ index: i - half - 14, dir: 1, severity: 0, length: half * 2, kind: 'tunnel' });
  }

  // ---------------------------------------------------------------- land
  /** The ground before the road is cut into it. */
  /** The land at (x, z) before the road is laid into it (yards.ts). */
  landAt(x: number, z: number): number {
    return this.land(x, z);
  }

  inlandAt(x: number, z: number): number {
    return this.coast ? this.coast.inland(x, z) : Infinity;
  }

  land(x: number, z: number): number {
    const b = this.base;
    let h = terrainRawFor(b, x, z);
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
    if (this.coast) h = this.coast.height(x, z, h, coastRise(b));
    return this.works ? this.works.soft(x, z, h) : h;
  }

  // ---------------------------------------------------------------- water
  protected computeWater(): void {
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

  protected hkey(x: number, z: number): number {
    return (Math.floor(x / 50) + 100000) * 200000 + (Math.floor(z / 50) + 100000);
  }

  protected pushSample(): void {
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

  protected popTo(n: number): void {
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

  /** Is there an onsen valley among the road `conflicts` looks at from sample idx? */
  private valleyNearRoad(idx: number): boolean {
    for (let k = Math.floor(idx / ENDLESS_BLOCK); k >= 0 && (k + 1) * ENDLESS_BLOCK > idx - 40000; k--) if (this.fullnessAt(k * ENDLESS_BLOCK)?.valley) return true;
    return false;
  }

  protected conflicts(px: number, pz: number, idx: number): boolean {
    const spacing = ratedSpacing(this.levels.hills);
    const R = spacing.apart;
    // Among mountainsides the road may not come back past ground it showed long
    // ago: they were raised there as if no road would.
    const long = this.massif ? MASSIF_APART : R;
    const cx = Math.floor(px / 50);
    const cz = Math.floor(pz / 50);
    // The road keeps out of an onsen valley's hills, before and after (unless it is boxed in).
    const valley = this.fabricOn && this.fails < 40 && this.valleyNearRoad(idx);
    const n = Math.ceil((valley ? VALLEY_APART : long) / 50);
    const here = valley && this.valleyAt(idx) > 0;
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++) {
        const list = this.hash.get((cx + i + 100000) * 200000 + (cz + j + 100000));
        if (!list) continue;
        for (const k of list) {
          // Recent road may be close (a hairpin's legs), but never on top of
          // this: a tight run of corners must not loop back across itself.
          if (k > idx - 45) continue;
          // (Road long gone is forgotten, but not a valley: its hills still stand.)
          if (k < idx - 8000 && !(valley && this.valleyAt(k) > 0)) continue;
          const recent = k > idx - spacing.recent;
          if (this.switchbacks.some((sw) => idx < sw.b + 220 && k >= sw.a - 120 && k <= sw.b)) continue;
          const dx = this.xs[k] - px;
          const dz = this.zs[k] - pz;
          let r = recent ? spacing.beside : k < idx - MASSIF_AFTER ? long : R;
          if (valley && k < idx - VALLEY_LOOK && (here || this.valleyAt(k) > 0)) r = Math.max(r, VALLEY_APART);
          if (dx * dx + dz * dz < r * r) return true;
        }
      }
    return false;
  }

  /** Whether a point is within 16 m of the road other than around sample i. */
  protected otherRoad(i: number): (x: number, z: number) => boolean {
    return (x, z) => {
      const cx = Math.floor(x / 50);
      const cz = Math.floor(z / 50);
      for (let a = -1; a <= 1; a++)
        for (let c = -1; c <= 1; c++)
          for (const k of this.hash.get((cx + a + 100000) * 200000 + (cz + c + 100000)) ?? []) if (Math.abs(k - i) > 70 && (this.xs[k] - x) ** 2 + (this.zs[k] - z) ** 2 < CREEK_CLEAR ** 2) return true;
      return false;
    };
  }

  /** Right on top of older road (a crossing). */
  protected onRoad(px: number, pz: number, idx: number): boolean {
    const cx = Math.floor(px / 50);
    const cz = Math.floor(pz / 50);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const k of this.hash.get((cx + i + 100000) * 200000 + (cz + j + 100000)) ?? []) if (k < idx - 45 && (this.xs[k] - px) ** 2 + (this.zs[k] - pz) ** 2 < 22 * 22) return true;
    return false;
  }

  /** Too close to itself, or to the sea. */
  protected blocked(px: number, pz: number, idx: number): boolean {
    return this.conflicts(px, pz, idx) || (!!this.coast && this.coast.inland(px, pz) < SHORE_KEEP) || this.keptOut(px, pz) || (!!this.works && this.works.crowded(px, pz, idx));
  }

  /** Inside ground set aside for the start area, an aqueduct, a hilltop town or a ski run. */
  protected keptOut(x: number, z: number): boolean {
    for (const [cx, cz, r] of this.keepOut) if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return true;
    return false;
  }

  /**
   * A ladder of hairpins from the end of the road: legs run across the heading,
   * each one higher. It is never torn up again, so nothing before it is either.
   */
  protected buildSwitchbacks(): boolean {
    const start = this.xs.length;
    const saved = { x: this.gx, z: this.gz, h: this.gh, notes: this.notes.length };
    const h0 = this.gh;
    const side = this.switchRng() < 0.5 ? 1 : -1;
    const width = this.levels.hairpins;
    const bend = width === 'tight' ? 'tight' : width === 'open' ? 'open' : undefined;
    const R = bend === 'tight' ? 15 : bend === 'open' ? 24 : 18;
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
    const corner = (radius: number, angle: number, severity: number, dir: number, shape?: 'hairpin') => {
      const length = Math.round(angle * radius);
      this.notes.push({ index: this.xs.length, dir: -dir as -1 | 1, severity, length, shape, ...(shape && bend ? { bend } : {}) });
      go(length, angle * dir);
    };
    corner(26, Math.PI / 2, 3, side);
    go(LEG / 2, 0);
    for (let k = 0; k < 4; k++) {
      const mid = this.xs.length + Math.round((Math.PI * R) / 2);
      corner(R, Math.PI, 1, k % 2 ? side : -side, 'hairpin');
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
    this.switchbacks.push({ a: start, b, legs, x: cx, z: cz, ux, uz, rise: (b - start) * 0.07, depth });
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
  protected generateSegment(): void {
    const due = this.works?.due ?? null;
    if (due && this.xs.length >= due.at) {
      if (this.layWorks()) return;
      if (this.works!.waiting) return;
    }
    // (No hairpins on the way to one.)
    if (due && this.xs.length >= this.nextSwitch && due.at - this.xs.length < 1100) this.nextSwitch = this.xs.length + 300;
    // Runs that change biome have hairpins only in the mountains (or at the top hill level).
    if (this.xs.length >= this.nextSwitch && this.switching && !this.wild && !['alpine', 'moor'].includes(this.biomeAt(this.xs.length).id)) this.nextSwitch = this.xs.length + 300;
    // (Nor in an onsen valley.)
    if (this.xs.length >= this.nextSwitch && this.valleyAt(this.xs.length, 1000)) this.nextSwitch = this.xs.length + 300;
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
    // Steer along the guide line: aim at it, turn back when heading off.
    const slope = (this.guideX(this.gz + 50) - this.guideX(this.gz - 50)) / 100;
    const target = Math.atan(slope) + clamp((this.guideX(this.gz) - this.gx) / 400, -0.7, 0.7);
    let drift = this.gh - target;
    if (coast) {
      // Follow the shore, aiming at a point ahead.
      const aim = Math.atan2(coast.roadX(this.gz + 120) - this.gx, 120);
      drift = Math.atan2(Math.sin(this.gh - aim), Math.cos(this.gh - aim));
    }
    let dir: 1 | -1;
    if (Math.abs(drift) > (coast ? 0.45 : 1.15)) dir = drift > 0 ? -1 : 1;
    else dir = rng() < 0.5 + (this.lastDir === 1 ? -0.15 : 0.15) + clamp(-drift * 0.3, -0.2, 0.2) ? 1 : -1;
    if (this.fails > 0 && this.fails % 2 === 1) dir = -dir as 1 | -1;

    // Boxed in: tear up the last few segments, more each time it happens again.
    // (A rated run that keeps getting nowhere stops tearing up and squeezes through.)
    if (this.fails >= 40 && this.stuck < 24 && this.backtrack()) return;
    // (Shut in by works it cannot squeeze through: all of it back to the last one, a few times over.)
    if (this.works && this.fails >= 420 && this.freed < 8) {
      this.freed++;
      this.stuck = 8;
      if (this.backtrack()) return;
    }
    const piece = this.planner.next(this.xs.length, dir, {
      maxAngle: coast ? Math.max(0.25, Math.abs(drift) + 0.6) : undefined,
      simple: this.fails > 8,
      noLong: !!coast,
      turning: this.turningLately(),
    });
    const next = this.works?.due;
    if (next) cutPiece(piece, next.at - startLen);
    // Nothing left to tear up: accept anything that does not run right across the road.
    const check = this.fails < 120;
    // (With works about it is torn back first, above, before it may run over itself.)
    const hard = this.fails < (this.works ? 900 : 400);
    const bad = (idx: number) => (check ? this.blocked(this.gx, this.gz, idx) : hard && this.onRoad(this.gx, this.gz, idx)) || (!check && this.fails < 900 && !!this.works && this.works.covers(this.gx, this.gz, idx));
    let ok = true;
    for (let s = 0; s < piece.curv.length && ok; s++) {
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
      this.gh += piece.curv[s];
      this.gx += Math.sin(this.gh);
      this.gz += Math.cos(this.gh);
      if (bad(this.xs.length)) ok = false;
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
    if (this.xs.length > this.highWater + 300) this.stuck = this.freed = 0;
    this.highWater = Math.max(this.highWater, this.xs.length);
    this.fails = 0;
    this.lastDir = dir;
    // In order along the road (notes are searched by index).
    this.notes.push(...[...piece.corners.map((c) => cornerNote(startLen, c)), ...eventNotes(startLen, piece.events)].sort((p, q) => p.index - q.index));
    this.planner.placed(piece, startLen);
  }

  /** Degrees per km the road has turned over its last 2.5 km. */
  protected turningLately(): number | undefined {
    const n = this.heads.length;
    if (n < 380) return undefined;
    const from = Math.max(85, n - 2500);
    let sum = 0;
    for (let i = from; i < n; i += 5) sum += Math.abs(this.heads[i] - this.heads[i - 5]);
    // An endless run gets one go at each stretch: at T4 it needs steering a
    // little under the target to stay inside the level.
    return ((sum * (180 / Math.PI) * 1000) / (n - from + 5)) * (this.levels.twist === 4 ? 1.4 : 1);
  }

  /** In one of the breathers (easy open road)? */
  inCalm(i: number): boolean {
    return i >= 0 && this.planner.calmRanges().some(([a, b]) => i >= a + 30 && i <= b - 30);
  }

  /** Brake streaks and the worn line at sample i (see wearAt). */
  wearAt(i: number, out: { brake: number; cut: number }): void {
    wearAt(this.notesIn(i - 400, i + 50), i, out);
  }

  protected backtrack(): boolean {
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
  protected finalizeChunk(): void {
    const n = this.xs.length;
    const f0 = this.final;
    const works = this.works ? this.works.all.find((w) => w.s.b >= f0) ?? null : null;
    if (works && works.s.a <= f0) return this.finalizeWorks(works);
    let f1 = Math.min(this.complete ? n : this.highWater - LOOKBACK - 300, f0 + 400);
    // (A works is a stretch of its own, with room before it to come to its height.)
    if (works && works.s.a <= f0 + 700) f1 = works.s.a;
    const inWorks = (i: number, pad: number) => !!this.works?.of(i, pad);
    if (this.works) this.notes = this.notes.filter((nt) => nt.index < f0 - 300 || nt.index >= f1 + 300 || !((nt.kind === 'jump' || nt.kind === 'crest') && inWorks(nt.index, 60) && !inWorks(nt.index, 0)));
    const w0 = Math.max(0, f0 - 300);
    const w1 = Math.min(n, f1 + 300);
    const len = w1 - w0;
    let ys = this.raw.slice(w0, w1);
    const rated = this.levels.hills;
    // The road keeps above the water before it is smoothed and held to its grade.
    const water = this.waterLevel;
    ys = ratedProfile(water === null ? ys : ys.map((y) => Math.max(y, water + 2.8)), rated, gradeEase(this.base.roadKind));
    // Old quarters: a stone street runs level (stoneStreet.ts); what the plan put there goes.
    const K = this.stoneIn(w0, w1);
    if (K) {
      const on = (i: number) => (K[clamp(i - w0, 0, len - 1)] ?? 0) > 0;
      for (const nt of this.notesIn(w0 - 60, w1)) if (nt.crest && (on(nt.index) || on(nt.index - 20))) nt.crest = false;
      if (this.notesIn(w0 - 60, w1).some((nt) => (nt.kind === 'jump' || nt.kind === 'crest') && on(nt.index + 12))) this.notes = this.notes.filter((nt) => nt.index < w0 - 60 || nt.index >= w1 || !((nt.kind === 'jump' || nt.kind === 'crest') && (on(nt.index + 12) || (nt.kind === 'jump' && on(nt.index + 40)))));
    }
    // Blind crests into the corners the plan marked.
    crestsBeforeCorners(ys, this.notes, HILL_LEVELS[rated].elevation, this.base.seed, (i) => i < START + 60 || inWorks(i, 60), w0);
    const shapes: RoadFeature[] = rhythm(ys, rated, this.base.seed, (p, q) => p > START + 170 && !this.works?.between(p - 50, q + 50) && !(K && [p, (p + q) >> 1, q].some((i) => K[clamp(i - w0, 0, len - 1)] > 0)) && !this.notesIn(p - 120, q + 30).some((n) => n.index + n.length > p - 15 && unseen(n)) && !this.switchbacks.some((sw) => p < sw.b + 40 && q > sw.a - 40), w0);
    ys = softenCrests(ys, rated, gradeEase(this.base.roadKind));
    // Era 2: through a built-up part the road runs flatter, so its plots sit level beside it (as on stages).
    if (this.fabricOn) {
      let smooth: number[] | null = null;
      for (let k = 0; k < len; k++) {
        const i = w0 + k;
        const d = densityAt(this.fullnessAt(i), i);
        if (d <= 0.4) continue;
        const sm = (smooth ??= boxBlur(ys, 45));
        ys[k] = lerp(ys[k], sm[k], (this.biomeAt(i).family === 'industrial' ? 0.8 : 0.45) * smoothstep(0.4, 0.9, d));
      }
    }
    if (K) ys = levelStone(ys, K);
    // Jumps the layout asked for: a kicker steepening to the lip, then the ground falls away.
    for (const nt of this.notesIn(w0 - 60, w1)) {
      if (nt.kind !== 'jump' || !nt.planned || inWorks(nt.index, 60)) continue;
      const j = nt.index + 14 - w0;
      const hgt = 0.75 + (((nt.index * 2654435761) >>> 0) / 4294967296) * 0.5;
      for (let s = -13; s <= 26; s++) {
        const i = j + s;
        if (i < 0 || i >= len) continue;
        ys[i] += s <= 0 ? hgt * ((s + 13) / 13) ** 2 : hgt * (1 - smoothstep(0, 26, s));
      }
    }
    this.shapeProfile(ys, w0);
    const over = this.overOlder(w0, w1, f0);
    this.meetOlder(ys, w0, over);
    if (this.coast) for (let i = 0; i < len; i++) ys[i] = Math.max(ys[i], SEA_LEVEL + 2.2);
    if (f0 === 0) levelStart(ys, START + 10, Math.min(len - 1, START + 150));
    // Where this window disagrees with the road already settled behind it (new
    // switchbacks reshape the land), the road makes the difference up over a
    // long enough run that the join is never a steep pitch.
    const gap = f0 > 0 ? this.ys[f0 - 1] - ys[f0 - 1 - w0] : 0;
    const run = Math.max(200, Math.abs(gap) * 50);
    // Dips, jumps and that join must not take the road under a lake or the sea.
    const joined = ys.map((v, k) => (k + w0 < f0 ? this.ys[k + w0] : v + gap * (1 - smoothstep(f0 - 1, f0 - 1 + run, k + w0))));
    const floor = this.waterLevel === null ? -Infinity : this.waterLevel + (this.coast ? 2 : WATER_CLEAR);
    if (this.works) this.easeToWorks(joined, w0, f0, f1);
    this.meetOlder(joined, w0, over, f0);
    const lift = this.waterLevel !== null ? liftAbove(joined, floor) : null;
    for (let i = f0; i < f1; i++) {
      // (Eased in from the settled road, but never short of what this sample needs.)
      this.ys[i] = joined[i - w0] + (lift ? Math.max(floor - joined[i - w0], lift[i - w0] * (f0 ? smoothstep(f0 - 1, f0 + 40, i) : 1)) : 0);
    }
    this.final = f1;
    // (Beside all of the road there is: gantries, the camera and the car ask about it.)
    if (this.works) this.roomFor(this.xs.length + 2000);
    for (const f of shapes) if (f.at >= f0 && f.at < f1) this.addCall({ index: f.at - 40, dir: 1, severity: 0, length: 20, kind: 'crest', extra: f.call });
    this.computeBank(f0, f1);
    if (K) this.layStone(f0, f1, K.subarray(f0 - w0, f1 - w0));
    if (f0 === 0) this.planStart();
  }

  /** Where the road, boxed in, runs over settled road of its own from long before: its sample and the older one, for each such place. */
  private overOlder(a: number, b: number, f0: number): [number, number][] {
    const out: [number, number][] = [];
    let last = -1e9;
    let near = Infinity;
    for (let i = a; i < b; i++) {
      let k = -1;
      let kd = 14 * 14;
      const cx = Math.floor(this.xs[i] / 50);
      const cz = Math.floor(this.zs[i] / 50);
      for (let p = -1; p <= 1; p++)
        for (let q = -1; q <= 1; q++)
          for (const o of this.hash.get((cx + p + 100000) * 200000 + (cz + q + 100000)) ?? []) {
            // (Older than that is gone when the car comes by.)
            if (o >= f0 || o > i - 120 || o < i - 8000) continue;
            const d = (this.xs[o] - this.xs[i]) ** 2 + (this.zs[o] - this.zs[i]) ** 2;
            if (d < kd) [k, kd] = [o, d];
          }
      if (k < 0 || this.works?.of(i) || this.works?.of(k)) continue;
      // (One place for each run of samples: where the two are closest.)
      if (i > last + 20) near = Infinity;
      if (kd < near) {
        if (near < Infinity) out.pop();
        out.push([i, k]);
        near = kd;
      }
      last = i;
    }
    return out;
  }

  /** Brings the profile to the older road's height where it runs over it, as at a junction; from sample `from` on only. */
  private meetOlder(ys: number[], w0: number, over: [number, number][], from = -1): void {
    for (const [i, k] of over) {
      if (i < from) continue;
      // (Never a steep pitch: what does not fit into the room there is stays.)
      const most = from < 0 ? 9 : Math.max(0.3, (i - from) * 0.06);
      const by = clamp(this.ys[k] - ys[i - w0], -most, most);
      const run = Math.max(120, Math.abs(by) * 32);
      for (let q = Math.max(0, from - w0, Math.ceil(i - w0 - run)); q < Math.min(ys.length, i - w0 + run); q++)
        ys[q] += by * (1 - smoothstep(6, run, Math.abs(q + w0 - i))) * (from < 0 ? 1 : smoothstep(from - 1, Math.max(from + 1, Math.min(from + 150, i)), q + w0));
    }
  }

  /** Street weight of samples [a, b), or null with no stone street in or near them. */
  private stoneIn(a: number, b: number): Float32Array | null {
    if (!this.fabricOn) return null;
    let old = false;
    for (let i = a - 40; !old && i < b + 40; i += 20) old = i >= 0 && isOld(districtAt(this.fullnessAt(i), i)?.kind ?? null);
    return old ? stoneWeights((i) => this.stoneAt(i), a, b) : null;
  }
  private readonly stoneSh = { road: this, districtAt: (i: number) => (i < 0 || i >= this.townEnd ? null : districtAt(this.fullnessAt(i), i)), density: (i: number) => (i < 0 || i >= this.townEnd ? 0 : densityAt(this.fullnessAt(i), i)) };
  /** Nothing of a town is drawn from here on (setpieces.ts: a little past the finish), so no street is paved there. */
  private get townEnd(): number {
    return this.finishIndex + 60;
  }
  private stoneAt(i: number): boolean {
    return i >= 0 && this.biomeAt(i).family === 'japan' && pavedAt(this.stoneSh, i);
  }
  /** Samples whose road is a stone street's: weight (no ditch beside it). */
  private stoneK = new Map<number, number>();

  /** The stone street's own width and level cross-section over the samples just settled [f0, f1). */
  private layStone(f0: number, f1: number, K: Float32Array): void {
    const gate = (i: number) => {
      const k = Math.max(0, Math.round((i - START) / this.sectorLen));
      return Math.abs(i - (START + k * this.sectorLen)) < 90 || Math.abs(i - this.finishIndex) < 90;
    };
    const bored = (i: number) => this.tunnels.some((t) => i > t.a - 60 && i < t.b + 60);
    const w = stoneWidths(this, f0, f1, this.base.seed, (i) => this.stoneAt(i), (i) => gate(i) || bored(i));
    for (let i = f0; i < f1; i++) {
      const k = K[i - f0];
      if (!k) continue;
      this.stoneK.set(i, k);
      this.bank[i] *= 1 - k;
      if (bored(i)) continue;
      let half = w.half[i - f0];
      const g = Math.max(0, Math.round((i - START) / this.sectorLen));
      if (g > 0) half = easeToGantry(half, i, START + g * this.sectorLen);
      half = easeFromStart(easeToGantry(half, i, this.finishIndex), i, START);
      this.widths[i] = lerp(this.halfAt(i), half, k);
    }
    // Where an onsen town's street begins.
    const at = this.stoneSh.districtAt;
    for (let i = f0; i < f1; i++)
      if (K[i - f0] && at(i)?.kind === 'onsenstreet' && at(i - 1)?.kind !== 'onsenstreet') this.addCall({ index: i, dir: 1, severity: 0, length: 40, kind: 'onsen' });
    for (const p of w.pinches) this.addCall({ index: p - 24, dir: 1, severity: 0, length: 30, kind: 'narrows' });
  }

  /** Hook (trail mode): reshapes the road profile `ys` of a window starting at
   *  sample `w0` before it is settled (whoops, kickers, drops). Samples below
   *  `highWater - LOOKBACK` (see `stableTo`) no longer move. Nothing here. */
  protected shapeProfile(_ys: number[], _w0: number): void {}

  /** Samples before this one keep their place and heading for good. */
  protected get stableTo(): number {
    return this.complete ? this.xs.length : this.highWater - LOOKBACK;
  }

  /** Hook (trail mode): no forest tree at (x, z), `d` from the road. */
  protected treeClear(x: number, z: number, d: number): boolean {
    return d < forestEdgeAt(this.base.seed, x, z);
  }

  /** How the road leans through its corners, for samples [f0, f1). */
  protected computeBank(f0: number, f1: number): void {
    const from = Math.max(0, f0 - 300);
    const to = Math.min(this.heads.length, f1 + 300);
    const tarmac = this.base.roadKind === 'tarmac';
    const b = bankProfile(this.heads, this.switching ? (i) => this.biomeAt(i).roadKind === 'tarmac' : () => tarmac, this.base.seed, from, to);
    for (let i = f0; i < f1; i++) {
      let k = i < START + 40 ? 0 : 1;
      for (const sw of this.switchbacks) if (i > sw.a - 30 && i < sw.b + 30) k = 0;
      this.bank[i] = b[i] * k;
    }
  }

  // ---------------------------------------------------------------- start area
  /**
   * The run starts from a public road: a T-junction just behind the start,
   * the service park on a gravel apron beside the public road.
   */
  protected planStart(): void {
    const x = this.xs[0];
    const z = this.zs[0];
    const ux = this.dzs[0];
    const uz = -this.dxs[0];
    const coast = this.coast;
    const run = (sgn: number) => {
      let t = 0;
      for (; t < 200; t += 4) {
        const px = x + ux * sgn * (t + 4);
        const pz = z + uz * sgn * (t + 4);
        if (coast && coast.inland(px, pz) < 14) break;
        if (this.waterLevel !== null && this.land(px, pz) < this.waterLevel + 0.6) break;
        if (this.nearRoadBeyond(px, pz, 18, 70)) break;
      }
      return t;
    };
    const a = run(-1);
    const b = run(1);
    if (a + b >= 30) {
      const len = a + b + 1;
      const ys = junctionHeights(len, a, this.ys[0], (k) => this.land(x + ux * (k - a), z + uz * (k - a)), coast ? SEA_LEVEL + 2.2 : -Infinity);
      this.junctions.push({ x, z, ux, uz, a, b, ys, hw: 3.3, end: 0 });
      for (let t = -a; t <= b; t += 20) this.keepOut.push([x + ux * t, z + uz * t, 40]);
    }
    const j = this.junctions[0];
    if (j) {
      let best: Pad | null = null;
      let bs = Infinity;
      for (const along of [-38, 38, -60, 60, -26, 26])
        for (const back of [-1, 1]) {
          if (along < -j.a + 26 || along > j.b - 26) continue;
          const hd = 13;
          const off = (j.hw + 6 + hd) * back;
          const pad: Pad = { cx: j.x + j.ux * along - this.dxs[0] * off, cz: j.z + j.uz * along - this.dzs[0] * off, ux: j.ux, uz: j.uz, hl: 24, hd, y: j.ys[clamp(Math.round(along) + j.a, 0, j.ys.length - 1)], face: Math.atan2(this.dxs[0] * back, this.dzs[0] * back), kind: 'service' };
          let score = 0;
          let ok = true;
          for (let u = -1; u <= 1 && ok; u += 0.5)
            for (let v = -1; v <= 1 && ok; v += 0.5) {
              const px = pad.cx + pad.ux * pad.hl * u - pad.uz * pad.hd * v;
              const pz = pad.cz + pad.uz * pad.hl * u + pad.ux * pad.hd * v;
              if ((coast && coast.inland(px, pz) < 12) || this.nearRoadBeyond(px, pz, this.halfAt(0) + 4, -1)) ok = false;
              if (this.waterLevel !== null && this.land(px, pz) < this.waterLevel + 0.6) ok = false;
              if (onJunctionOf(this.junctions, px, pz, 4)) ok = false;
              score += Math.abs(this.land(px, pz) - pad.y);
            }
          if (ok && score < bs) {
            bs = score;
            best = pad;
          }
        }
      if (best && bs < 750) {
        this.pads.push(best);
        this.keepOut.push([best.cx, best.cz, 60]);
      }
    }
    const rng = mulberry32(this.base.seed * 41 + 9);
    const put = (kind: EndProp['kind'], px: number, pz: number, rot: number) => this.endProps.push({ kind, x: px, z: pz, rot, seed: Math.floor(rng() * 1e6) });
    const solid = (o: Obstacle) => this.addObstacle({ ...o, sp: undefined, owner: -1e9 });
    const service = this.pads[0];
    if (service) dressService(service, rng, put, solid);
    if (j) {
      // A give-way sign where the stage road meets it, and a signpost across the way.
      const k = Math.round(j.hw + 4);
      const hw = this.halfAt(k) + 1.4;
      put('giveway', this.xs[k] + this.dzs[k] * hw, this.zs[k] - this.dxs[k] * hw, Math.atan2(this.dxs[k], this.dzs[k]));
      put('sign', j.x - this.dxs[0] * (j.hw + 2.5), j.z - this.dzs[0] * (j.hw + 2.5), Math.atan2(this.dxs[0], this.dzs[0]));
    }
    // The ground around the start is shaped anew.
    for (const t of this.tiles.values())
      if (Math.abs(t.x0 + TILE_M / 2 - x) < 260 + TILE_M && Math.abs(t.z0 + TILE_M / 2 - z) < 260 + TILE_M) {
        t.heightsDirty = true;
        t.version++;
      }
  }

  /** Is some road (not samples [0, skipTo]) within r of (x, z)? */
  protected nearRoadBeyond(x: number, z: number, r: number, skipTo: number): boolean {
    const cx = Math.floor(x / 50);
    const cz = Math.floor(z / 50);
    const n = Math.ceil(r / 50);
    for (let a = -n; a <= n; a++)
      for (let c = -n; c <= n; c++)
        for (const k of this.hash.get((cx + a + 100000) * 200000 + (cz + c + 100000)) ?? []) if (k > skipTo && (this.xs[k] - x) ** 2 + (this.zs[k] - z) ** 2 < r * r) return true;
    return false;
  }

  /** Nearest road sample to (x, z) within about 100 m, or -1. */
  protected nearSample(x: number, z: number): { k: number; d: number } {
    let best = Infinity;
    let at = -1;
    const cx = Math.floor(x / 50);
    const cz = Math.floor(z / 50);
    for (let a = -2; a <= 2; a++)
      for (let c = -2; c <= 2; c++)
        for (const k of this.hash.get((cx + a + 100000) * 200000 + (cz + c + 100000)) ?? []) {
          const d = (this.xs[k] - x) ** 2 + (this.zs[k] - z) ** 2;
          if (d < best) {
            best = d;
            at = k;
          }
        }
    return { k: at, d: Math.sqrt(best) };
  }

  // ---------------------------------------------------------------- big things in view
  /** Perhaps a Roman aqueduct, a walled hilltop town or a ski run by stretch `k`. */
  protected dressVistas(k: number): void {
    if (k === 0) return;
    if (this.valleyAt(k * SLOT + (SLOT >> 1), 900) || this.works?.between(k * SLOT - 700, (k + 1) * SLOT + 700)) return;
    const rng = mulberry32((this.base.seed + 29) * 7919 + k * 104729);
    const bm = this.biomeAt(k * SLOT + (SLOT >> 1));
    const id = bm.id;
    const lo = k * SLOT + 60;
    const hi = Math.min((k + 1) * SLOT, this.final) - 60;
    if (hi <= lo || hi > this.finishIndex - 120) return;
    const at = (lo + hi) / 2;
    const since = (list: { p: number }[], gap: number) => list.every((v) => Math.abs(v.p * PIECE - at) > gap);
    const r = rng();
    const aq = AQUEDUCT_CHANCE[id] ?? 0;
    const hill = HILLTOP_CHANCE[id] ?? 0;
    const snowy = bm.groundKind === 'snow' && (bm.hilliness > 0.5 || this.wild);
    if (r < aq) {
      if (since(this.aqueducts, 2500)) this.placeAqueduct(lo, hi, rng);
    } else if (r < aq + hill) {
      if (since(this.hilltops, 3500)) this.placeHilltop(lo, hi, rng);
    } else if (snowy && r < aq + hill + 0.14) {
      if (since(this.skiRuns, 4000)) this.placeSkiRun(lo, hi, rng);
    }
  }

  /** Fells the trees already grown where `gone` says, in tiles near (x, z). */
  protected fell(x: number, z: number, reach: number, gone: (o: EObstacle) => boolean): void {
    for (const t of this.tiles.values()) {
      if (Math.abs(t.x0 + TILE_M / 2 - x) > reach + TILE_M || Math.abs(t.z0 + TILE_M / 2 - z) > reach + TILE_M) continue;
      const out = t.trees.filter(gone);
      if (!out.length) continue;
      this.removeObstacles(out);
      t.trees = t.trees.filter((o) => !out.includes(o));
      t.version++;
    }
  }

  /** A line of arches across a valley near stretch [lo, hi], perhaps over the road. */
  protected placeAqueduct(lo: number, hi: number, rng: () => number): void {
    const S = 15;
    const g = (x: number, z: number) => this.country(x, z);
    let best: (Aqueduct & { p: number }) | null = null;
    let bs = -Infinity;
    for (let tries = 0; tries < 70; tries++) {
      const i = Math.floor(lo + rng() * (hi - lo));
      const off = rng() < 0.4 ? 0 : 25 + rng() * 100;
      const side = rng() < 0.5 ? -1 : 1;
      const px = this.xs[i] - this.dzs[i] * side * off;
      const pz = this.zs[i] + this.dxs[i] * side * off;
      const th = Math.atan2(this.dxs[i], this.dzs[i]) + Math.PI / 2 + (rng() - 0.5) * 1.1;
      const ux = Math.sin(th);
      const uz = Math.cos(th);
      const SP = 4;
      const N = 110;
      const prof: number[] = [];
      for (let k = -N; k <= N; k++) prof.push(g(px + ux * k * SP, pz + uz * k * SP));
      let m = N;
      for (let k = N - 40; k <= N + 40; k++) if (prof[k] < prof[m]) m = k;
      let leftMax = -Infinity;
      let rightMax = -Infinity;
      for (let k = 0; k < m; k++) leftMax = Math.max(leftMax, prof[k]);
      for (let k = m + 1; k < prof.length; k++) rightMax = Math.max(rightMax, prof[k]);
      const top = Math.min(leftMax, rightMax, prof[m] + 42) - 0.5;
      const depth = top - prof[m];
      if (depth < 12) continue;
      let ka = m;
      while (ka > 0 && prof[ka] < top - 1) ka--;
      let kb = m;
      while (kb < prof.length - 1 && prof[kb] < top - 1) kb++;
      const ax = px + ux * (ka - N) * SP;
      const az = pz + uz * (ka - N) * SP;
      const len = (kb - ka) * SP;
      if (len < 90 || len > 420) continue;
      let ok = true;
      let cross = -1;
      for (let t = 6; t < len - 6 && ok; t += 2) {
        const x = ax + ux * t;
        const z = az + uz * t;
        if (g(x, z) > top - 0.5) ok = false;
        if (this.waterLevel !== null && g(x, z) < this.waterLevel + 0.3) ok = false;
        if (this.coast && this.coast.inland(x, z) < 10) ok = false;
        const near = this.nearSample(x, z);
        if (near.k >= 0 && near.d < this.halfAt(near.k) + 3) {
          // Over the road only here, high enough and square enough.
          const k = near.k;
          if (k < lo - 150 || k > hi + 150 || k >= this.final || top - this.ys[k] < 10 || Math.abs(ux * this.dxs[k] + uz * this.dzs[k]) > 0.55 || this.tunnelIdx(k, 20) || this.fords.some((f) => Math.abs(f.i - k) < 60) || (cross >= 0 && Math.abs(t - cross) > 12)) ok = false;
          else if (cross < 0) cross = t;
        }
      }
      if (!ok) continue;
      const phase = cross >= 0 ? (((cross + S / 2) % S) + S) % S : 3 + rng() * (S - 6);
      const piers: number[] = [];
      for (let t = phase; t < len - 2; t += S) if (t > 2) piers.push(t);
      for (const t of piers) {
        const near = this.nearSample(ax + ux * t, az + uz * t);
        if (near.k >= 0 && near.d < this.halfAt(near.k) + 2.5) ok = false;
      }
      if (!ok || piers.length < 5) continue;
      const score = len + depth * 2 + (cross >= 0 ? 160 : 0) - off * 0.4;
      if (score > bs) {
        bs = score;
        best = { ax, az, ux, uz, len, top, piers, seed: Math.floor(rng() * 1e6), p: Math.floor(i / PIECE) };
      }
    }
    if (!best) return;
    const a = best;
    this.aqueducts.push(a);
    for (let t = 0; t <= a.len; t += 15) this.keepOut.push([a.ax + a.ux * t, a.az + a.uz * t, 22]);
    this.fell(a.ax + (a.ux * a.len) / 2, a.az + (a.uz * a.len) / 2, a.len / 2 + 20, (o) => this.underAqueduct(o.x, o.z, 5));
  }

  /** Within `r` of an aqueduct's line. */
  underAqueduct(x: number, z: number, r: number): boolean {
    for (const a of this.aqueducts) {
      const ex = x - a.ax;
      const ez = z - a.az;
      const t = ex * a.ux + ez * a.uz;
      if (t > -r && t < a.len + r && Math.abs(ex * a.uz - ez * a.ux) < r) return true;
    }
    return false;
  }

  /** A walled town on the highest hill standing proud 400-700 m off the road. */
  protected placeHilltop(lo: number, hi: number, rng: () => number): void {
    const g = (x: number, z: number) => this.country(x, z);
    let best = { x: 0, z: 0, y: 0, score: -Infinity, i: 0 };
    for (let i = lo; i < hi; i += 40)
      for (const side of [-1, 1])
        for (let off = 420; off <= 700; off += 70) {
          const x = this.xs[i] - this.dzs[i] * side * off;
          const z = this.zs[i] + this.dxs[i] * side * off;
          // Inside the corridor the road keeps to, where the far land is just the land.
          if (Math.abs(x - this.guideX(z)) > CORRIDOR - 80) continue;
          if (this.nearRoadBeyond(x, z, 400, -1) || (this.coast && this.coast.inland(x, z) < 120)) continue;
          const y = g(x, z);
          if (this.waterLevel !== null && y < this.waterLevel + 5) continue;
          let around = 0;
          for (let k = 0; k < 8; k++) around += g(x + Math.cos(k * 0.785) * 160, z + Math.sin(k * 0.785) * 160);
          const prom = y - around / 8;
          const score = prom * 1.5 - off * 0.02 + rng() * 6;
          if (prom > 10 && score > best.score) best = { x, z, y, score, i };
        }
    if (best.score === -Infinity) return;
    for (let step = 0; step < 12; step++) {
      let moved = false;
      for (let k = 0; k < 8; k++) {
        const x = best.x + Math.cos(k * 0.785) * 15;
        const z = best.z + Math.sin(k * 0.785) * 15;
        const y = g(x, z);
        if (y > best.y) {
          best = { ...best, x, z, y };
          moved = true;
        }
      }
      if (!moved) break;
    }
    const r = 42 + rng() * 22;
    this.hilltops.push({ x: best.x, z: best.z, y: best.y - 3, r, seed: Math.floor(rng() * 1e6), p: Math.floor(best.i / PIECE) });
    // Keep the road (and with it the near ground) well away.
    this.keepOut.push([best.x, best.z, 360]);
  }

  /** A ski run down a slope falling across the road somewhere in [lo, hi]. */
  protected placeSkiRun(lo: number, hi: number, rng: () => number): void {
    for (let tries = 0; tries < 40; tries++) {
      const i = Math.floor(lo + rng() * (hi - lo));
      let straight = true;
      for (let j = i - 25; j <= i + 25 && straight; j += 5) straight = this.bend(j) <= 0.014;
      if (!straight || this.tunnelIdx(i, 60) || this.fords.some((f) => Math.abs(f.i - i) < 80) || this.switchbacks.some((sw) => i > sw.a - 100 && i < sw.b + 100)) continue;
      const gantry = START + Math.round((i - START) / this.sectorLen) * this.sectorLen;
      if (Math.abs(i - gantry) < 80) continue;
      const other = this.otherRoad(i);
      const run = planSki(
        {
          xs: this.xs,
          zs: this.zs,
          dxs: this.dxs,
          dzs: this.dzs,
          terrain: (x, z) => this.country(x, z),
          stop: (x, z) => other(x, z) || (!!this.coast && this.coast.inland(x, z) < 30),
          clearance: (x, z) => {
            const n = this.nearSample(x, z);
            return n.k < 0 ? 1e9 : n.d - this.halfAt(n.k);
          },
        },
        i,
        rng,
        tries < 20,
      );
      if (!run) continue;
      const s = { ...run, p: Math.floor(i / PIECE) };
      // Orange nets along the road edges beside the crossing.
      for (const side of [-1, 1]) {
        let line: { x: number; z: number }[] = [];
        for (let k = i - Math.round(s.half) - 30; k <= i + Math.round(s.half) + 30; k += 3) {
          const off = this.halfAt(k) + 1.8;
          const p = { x: this.xs[k] - this.dzs[k] * side * off, z: this.zs[k] + this.dxs[k] * side * off };
          if (pisteDistOf(s, p.x, p.z) < s.half + 1) {
            if (line.length > 1) s.nets.push(line);
            line = [];
            continue;
          }
          line.push(p);
        }
        if (line.length > 1) s.nets.push(line);
      }
      this.skiRuns.push(s);
      for (const p of s.pts) if (Math.hypot(p.x - this.xs[i], p.z - this.zs[i]) > 45) this.keepOut.push([p.x, p.z, s.half + 30]);
      this.keepOut.push([s.lift.x0, s.lift.z0, 30], [s.lift.x1, s.lift.z1, 30]);
      const cx = (s.box[0] + s.box[2]) / 2;
      const cz = (s.box[1] + s.box[3]) / 2;
      this.fell(cx, cz, Math.max(s.box[2] - s.box[0], s.box[3] - s.box[1]) / 2, (o) => this.pisteDist(o.x, o.z) < s.half + 10);
      this.addCall({ index: i - 40, dir: 1, severity: 0, length: 30, kind: 'ski' });
      return;
    }
  }

  /** Distance to the nearest ski run's centre line. */
  pisteDist(x: number, z: number): number {
    let d = Infinity;
    for (const s of this.skiRuns) d = Math.min(d, pisteDistOf(s, x, z));
    return d;
  }

  /** Metres beyond the edge of the nearest road. */
  clearance(x: number, z: number): number {
    const i = this.nearestIndex(x, z);
    return this.distanceToRoad(x, z) - this.halfAt(i < 0 ? 0 : i);
  }

  // ---------------------------------------------------------------- set pieces
  /** Heading change per metre around sample i. */
  protected bend(i: number): number {
    const a = Math.max(0, i - 8);
    const b = Math.min(this.xs.length - 1, i + 8);
    return Math.abs(Math.atan2(this.dxs[a] * this.dzs[b] - this.dzs[a] * this.dxs[b], this.dxs[a] * this.dxs[b] + this.dzs[a] * this.dzs[b])) / Math.max(1, b - a);
  }

  protected addCall(note: PaceNote): void {
    let k = this.featureNotes.length;
    while (k > 0 && this.featureNotes[k - 1].index > note.index) k--;
    this.featureNotes.splice(k, 0, note);
  }

  /** Adds a hill over the land and redoes the ground of the tiles it reaches. */
  protected raiseHill(hill: TunnelHill, half: number): void {
    this.hills.push(hill);
    // The hill reaches well beyond the road's own carving.
    const r = half + (hill.tail ?? HILL_TAIL) + HILL_REACH + TILE_M;
    for (const t of this.tiles.values())
      if (Math.hypot(t.x0 + TILE_M / 2 - hill.cx, t.z0 + TILE_M / 2 - hill.cz) < r) {
        t.heightsDirty = true;
        t.version++;
      }
  }

  /** Straight, and clear of gantries, switchbacks and the finish. */
  protected setPieceFits(i: number, half: number, lim: number): boolean {
    for (let j = i - half; j <= i + half; j += 4) if (this.bend(j) > lim) return false;
    if (i > this.finishIndex - 150 || this.works?.between(i - half - 120, i + half + 120)) return false;
    const gantry = START + Math.round((i - START) / this.sectorLen) * this.sectorLen;
    if (Math.abs(i - gantry) < half + 40) return false;
    return !this.switchbacks.some((sw) => i > sw.a - 150 && i < sw.b + 150);
  }

  /** How high the land stands on both sides of sample i, the lower side counting most. */
  protected highGround(i: number): number {
    let l = 0;
    let r = 0;
    const hw = this.halfAt(i);
    for (const off of [12, 22, 34]) {
      const o = hw + off;
      l += this.land(this.xs[i] - this.dzs[i] * o, this.zs[i] + this.dxs[i] * o) - this.ys[i];
      r += this.land(this.xs[i] + this.dzs[i] * o, this.zs[i] - this.dxs[i] * o) - this.ys[i];
    }
    return Math.min(l, r) + 0.3 * Math.max(l, r);
  }

  /** Era 2: halls, drift pads, rail crossings and raised yards in stretch `k`
   *  of an era-2 land, once its heights are final and its older set pieces chosen. */
  protected dressYards(k: number): void {
    const lo = k * SLOT + 90;
    const hi = Math.min((k + 1) * SLOT, this.final) - 90;
    if (hi - lo < 200 || hi > this.finishIndex - 150) return;
    const b = this.biomeAt((lo + hi) >> 1);
    if (!b.family || this.biomeAt(lo - 100).id !== b.id || this.biomeAt(hi + 100).id !== b.id) return;
    const free = (a: number, e: number): boolean => {
      if (this.works?.between(a - 90, e + 90)) return false;
      if (this.tunnels.some((t) => t.a < e + 80 && t.b > a - 80) || this.fords.some((f) => f.i > a - 80 && f.i < e + 80) || this.arches.some((i) => i > a - 90 && i < e + 90)) return false;
      if (this.switchbacks.some((sw) => a < sw.b + 150 && e > sw.a - 150)) return false;
      const mid = (a + e) >> 1;
      const gantry = START + Math.round((mid - START) / this.sectorLen) * this.sectorLen;
      if (Math.abs(mid - gantry) < (e - a) / 2 + 40) return false;
      // Not over a jump (crests are levelled out and their calls dropped).
      return !this.notesIn(a - 60, e + 20).some((n) => n.kind === 'jump');
    };
    // (Where there are works, the halls and platforms are theirs.)
    const road = this.works && b.family === 'industrial' ? (Object.create(this, { sites: { value: [this] } }) as this) : this;
    const plan = planYards(road, b, (i) => this.fullnessAt(i), this.notesIn(lo, hi), lo, hi, this.cfg.seed ^ Math.imul(k + 1, 0x2545f491), free);
    if (this.works) {
      plan.gutters = plan.gutters.filter((g) => !this.works!.between(g.a - 20, g.b + 20));
      plan.spills = plan.spills.filter((g) => !this.works!.between(g.i - 20, g.i + 20));
    }
    // A shelf road's land was tilted before these: only gutters there, nothing that reshapes the road.
    if (this.shelf) {
      const onShelf = (s: { a: number; b: number }) => [s.a - 60, (s.a + s.b) >> 1, s.b + 60].some((j) => Math.abs(this.shelfAt(j)) > 0.1);
      for (const k of ['halls', 'pads', 'raised', 'torii', 'sheds', 'dykes', 'quays'] as const) (plan[k] as { a: number; b: number }[]) = plan[k].filter((s) => !onShelf(s));
      plan.rails = plan.rails.filter((r) => !onShelf({ a: r.i - 20, b: r.i + 20 }));
    }
    // Japan's torii stand well apart along an endless road.
    plan.torii = plan.torii.filter((t) => !this.yards.torii.some((u) => t.a - u.b < 1500));
    this.addStructures(b, lo, hi, plan, free, this.cfg.seed ^ Math.imul(k + 1, 0x2545f491));
    if (yardsEmpty(plan)) return;
    for (let j = lo - 40; j < hi + 40; j++) {
      const base = this.halfAt(j);
      const w = yardHalf(plan, j, base);
      if (w !== base) this.widths[j] = w;
    }
    // No lean through them, eased off either side.
    const flat = (j: number) => [...plan.halls, ...plan.pads, ...plan.raised, ...plan.torii, ...plan.sheds, ...plan.dykes, ...plan.quays].some((s) => j > s.a - 25 && j < s.b + 25);
    for (let j = lo - 40; j < hi + 40; j++) if (this.bank[j] && flat(j)) this.bank[j] = 0;
    shapeYards(plan, this.ys);
    this.featureNotes = this.featureNotes.filter((n) => !(n.kind === 'crest' && yardClear(plan, n.index + 40)));
    for (const n of this.notesIn(lo - 60, hi + 60)) if (n.crest && yardClear(plan, n.index)) n.crest = false;
    markGutters(plan, this.notesIn(lo - 10, hi + 40));
    markSpills(plan, this.notesIn(lo - 10, hi + 40));
    for (const n of yardNotes(plan, this.notesIn(lo - 10, hi + 40))) this.addCall(n);
    this.yards.halls.push(...plan.halls);
    this.yards.pads.push(...plan.pads);
    this.yards.rails.push(...plan.rails);
    this.yards.raised.push(...plan.raised);
    this.yards.torii.push(...plan.torii);
    this.yards.sheds.push(...plan.sheds);
    this.yards.gutters.push(...plan.gutters);
    this.yards.dykes.push(...plan.dykes);
    this.yards.spills.push(...plan.spills);
    this.yards.quays.push(...plan.quays);
    this.spans.push(...plan.halls, ...plan.torii, ...plan.sheds);
  }

  /** Japan: this stretch's rock sheds and footbridges, judged by the ground as it will be carved. */
  private addStructures(b: Biome, lo: number, hi: number, plan: YardPlan, free: (a: number, e: number) => boolean, seed: number): void {
    if (b.family !== 'japan') return;
    const clear = (a: number, e: number) => free(a, e) && ![...plan.torii, ...plan.dykes].some((s) => a < s.b + 40 && e > s.a - 40);
    const got = pickStructures(this, b, this.ys, (i) => districtAt(this.fullnessAt(i), i)?.kind ?? null, (i, side, off) => this.groundBeside(i, side, off), lo, hi, seed, clear);
    if (!got.sheds.length && !got.footbridges.length) return;
    this.yards.sheds.push(...got.sheds);
    this.yards.footbridges.push(...got.footbridges);
    this.spans.push(...got.sheds);
    for (const h of got.sheds) for (let j = h.a - 25; j < h.b + 25; j++) if (this.bank[j]) this.bank[j] = 0;
    for (const f of got.footbridges) for (let j = f.i - 25; j < f.i + 25; j++) if (this.bank[j]) this.bank[j] = 0;
    for (const n of yardNotes({ ...emptyYards(), sheds: got.sheds }, this.notesIn(lo - 10, hi + 40))) this.addCall(n);
  }

  /** The ground `off` m beside sample i on `side` once the road is carved into it
   *  (as `ensureHeights` will lay it; its tiles come later). */
  private groundBeside(i: number, side: number, off: number): number {
    const x = this.xs[i] - this.dzs[i] * side * off;
    const z = this.zs[i] + this.dxs[i] * side * off;
    let raw = this.land(x, z) + this.massifAt(x, z);
    if (this.shelf) raw = onShelf(raw, this.shelf.height(x, z), this.waterLevel);
    if (this.valley) raw = this.valley.lay(x, z, raw);
    const hw = this.halfAt(i);
    const sk = Math.abs(this.shelfAt(i));
    const w = shelfBlend(smoothstep(hw + 2.5, STAMP_RADIUS - 6, off), off, hw, sk);
    const h = lerp(this.ys[i], raw, w);
    const ov = this.openVergeAt(i);
    if (ov <= 0) return h;
    const held = openVerge(h, this.ys[i], off, hw, this.levels.hills, this.base.seed, i, side > 0 ? -1 : 1, STAMP_RADIUS, sk);
    return ov === 1 ? held : lerp(h, held, ov);
  }

  /** Hall shells and the railway either side of a crossing keep plots off. */
  private yardBlocks(x: number, z: number): boolean {
    const y = this.yards;
    if (y.rails.length && onRails(y.rails, x, z, 3)) return true;
    if (!y.halls.length && !y.sheds.length && !y.torii.length && !y.footbridges.length) return false;
    const i = this.nearestIndex(x, z);
    return i >= 0 && inShell(y, i, this.distanceToRoad(x, z), this.halfAt(i));
  }

  /** Perhaps a tunnel, a ford or a rock arch somewhere in stretch `k` of the road. */
  protected dressSlot(k: number): void {
    if (k === 0) return;
    // A biome change in this stretch goes through a tunnel if it can.
    if (this.switching) {
      let placed = false;
      for (let n = Math.max(1, Math.floor((k * SLOT - START) / this.legLen)); this.nominalEdge(n) < (k + 1) * SLOT; n++) {
        const at = this.nominalEdge(n);
        if (at >= k * SLOT && !this.edge(n).settled) placed = this.settleEdge(n, k) || placed;
      }
      if (placed) return;
    }
    // Nothing of these in an onsen valley.
    if (this.valleyAt(k * SLOT + (SLOT >> 1), 400)) return;
    const rng = mulberry32((this.base.seed + 17) * 131 + k * 9973);
    const id = this.biomeAt(k * SLOT + (SLOT >> 1)).id;
    const roll = rng();
    const kind = roll < 0.14 ? 'tunnel' : roll < 0.25 ? 'ford' : roll < 0.38 ? 'arch' : null;
    if (!kind) return;
    if (kind === 'ford' && id === 'desert') return;
    if (kind === 'arch' && !(id === 'desert' || id === 'coast' || id === 'alpine' || id === 'moor')) return;
    if (kind === 'tunnel' && !(this.wild || id === 'alpine' || id === 'moor' || id === 'coast' || id === 'forest' || id === 'desert')) return;
    const half = kind === 'tunnel' ? 38 + Math.floor(rng() * 22) : 20;
    const lim = kind === 'tunnel' ? 0.006 : kind === 'ford' ? 0.009 : 0.02;
    const lo = k * SLOT + 130;
    const hi = Math.min((k + 1) * SLOT, this.final) - 130;
    // A ford goes to the best dip in the stretch; the others anywhere that fits.
    const fordAt = kind === 'ford' ? this.bestDip(lo, hi, half, lim) : -1;
    if (kind === 'ford' && fordAt < 0) return;
    // An arch goes where the road crosses the highest ground in the stretch.
    let archAt = -1;
    if (kind === 'arch') {
      if (this.coast && this.coast.inland(this.xs[(lo + hi) >> 1], this.zs[(lo + hi) >> 1]) < 50) return;
      let bestScore = -Infinity;
      for (let tries = 0; tries < 40 && hi > lo; tries++) {
        const i = lo + Math.floor(rng() * (hi - lo));
        if (!this.setPieceFits(i, half, lim)) continue;
        if (this.coast && this.coast.inland(this.xs[i], this.zs[i]) < 50) continue;
        const score = this.highGround(i);
        if (score > bestScore) {
          bestScore = score;
          archAt = i;
        }
      }
      if (archAt < 0) return;
    }
    for (let tries = 0; tries < 40 && hi > lo; tries++) {
      const i = kind === 'ford' ? fordAt : kind === 'arch' ? archAt : lo + Math.floor(rng() * (hi - lo));
      let straight = true;
      for (let j = i - half; j <= i + half && straight; j += 4) straight = this.bend(j) <= lim;
      if (!straight || i > this.finishIndex - 150 || this.works?.between(i - half - 120, i + half + 120)) continue;
      // Not across a gantry or on the switchbacks.
      const gantry = START + Math.round((i - START) / this.sectorLen) * this.sectorLen;
      if (Math.abs(i - gantry) < half + 40) continue;
      if (this.switchbacks.some((sw) => i > sw.a - 150 && i < sw.b + 150)) continue;
      // Nor on a shelf road, whose land was tilted before these were chosen.
      if (this.shelf && [i - half - 60, i, i + half + 60].some((j) => Math.abs(this.shelfAt(j)) > 0.1)) continue;
      if (kind === 'tunnel') {
        if (this.coast && this.coast.inland(this.xs[i], this.zs[i]) < 60) continue;
        if (this.legEdgesIn(i - half - 150, i + half + 150).some((e) => e.tunnel)) continue;
        if (!this.boreFits(i, half)) continue;
        this.placeTunnel(i, half);
      } else if (kind === 'ford') {
        // Level the road through it, then dip it into the stream.
        const a = i - 10;
        const ya = this.ys[a];
        const slope = (this.ys[i + 10] - ya) / 20;
        for (let j = i - 40; j <= i + 40; j++) this.ys[j] = lerp(this.ys[j], ya + slope * (j - a), smoothstep(30, 0, Math.max(a - j, j - i - 10, 0)));
        for (let j = i - 30; j <= i + 30; j++) this.ys[j] -= 0.95 * smoothstep(28, 6, Math.abs(j - i));
        const f: Ford = makeCreek({ i, cx: this.xs[i], cz: this.zs[i], dx: this.dxs[i], dz: this.dzs[i] }, this.ys[i], this.halfAt(i), (x, z) => this.land(x, z), this.otherRoad(i), (k) => this.ys[i + k]).ford;
        this.fords.push(f);
        this.addCall({ index: i - 14, dir: 1, severity: 0, length: 24, kind: 'ford' });
        // Its bed reaches further than the road's own carving.
        for (const t of this.tiles.values())
          if (Math.abs(t.x0 + TILE_M / 2 - f.cx) < TILE_M * 1.5 && Math.abs(t.z0 + TILE_M / 2 - f.cz) < TILE_M * 1.5) {
            t.heightsDirty = true;
            t.version++;
          }
      } else {
        this.arches.push(i);
        this.raiseHill(makeArchRidge(this, i, this.final, this.base.seed), 2);
      }
      return;
    }
  }

  /**
   * Where a creek would cross the road between samples lo and hi, or -1: in a
   * dip on fairly level ground, with land falling away to one side for the
   * water to run off down, and in the woods if there are any.
   */
  protected bestDip(lo: number, hi: number, half: number, lim: number): number {
    let best = -1;
    let bs = -Infinity;
    const land = (x: number, z: number) => this.land(x, z);
    for (let i = lo; i < hi; i += 6) {
      let min = Infinity;
      for (let j = i - 45; j <= i + 45; j += 3) min = Math.min(min, this.ys[j]);
      if (this.ys[i] > min + 1.8 || this.works?.between(i - 170, i + 170)) continue;
      let straight = true;
      for (let j = i - half; j <= i + half && straight; j += 4) straight = this.bend(j) <= lim;
      if (!straight) continue;
      const r = this.halfAt(i) + 22;
      const across = land(this.xs[i] - this.dzs[i] * r, this.zs[i] + this.dxs[i] * r) - land(this.xs[i] + this.dzs[i] * r, this.zs[i] - this.dxs[i] * r);
      if (Math.abs(across) > 7 || Math.abs(this.ys[i] - this.raw[i]) > 3.5) continue;
      const c = makeCreek({ i, cx: this.xs[i], cz: this.zs[i], dx: this.dxs[i], dz: this.dzs[i] }, this.ys[i] - 0.95, this.halfAt(i), land, this.otherRoad(i));
      if (Math.min(c.up, c.down) < 12) continue;
      const score = Math.min(c.up, c.down) + 0.3 * (c.up + c.down) - c.cut * 25 - (this.ys[i] - min) * 20 + (this.switching ? this.forestAt(this.xs[i], this.zs[i], i) : forestAtFor(this.base, this.xs[i], this.zs[i])) * 45;
      if (score > bs) {
        bs = score;
        best = i;
      }
    }
    return best;
  }

  /** Samples that may be carved: those whose set pieces are settled. */
  protected get carvable(): number {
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
    if (this.sites?.length) {
      const s = this.siteOn(x, z);
      if (s) return overAt(s, x, z, this.level);
    }
    if (this.yards.halls.length || this.yards.sheds.length || this.yards.footbridges.length) {
      const i = this.nearestIndex(x, z);
      const roof = i >= 0 ? roofOver(this.yards, i, this.distanceToRoad(x, z), this.halfAt(i)) : Infinity;
      if (roof < Infinity) return this.ys[i] + roof;
    }
    if (!this.tunnels.length) return Infinity;
    const i = this.nearestIndex(x, z);
    if (i < 0 || !this.tunnelIdx(i, 2) || this.distanceToRoad(x, z) > this.halfAt(i) + TUNNEL_WALL + 0.5) return Infinity;
    return this.ys[i] + TUNNEL_VAULT - 0.7;
  }

  /** How deep a ford's water stands over (x, z) (0: none). */
  fordDepth(x: number, z: number): number {
    let h = NaN;
    for (const f of this.fords) {
      if (Math.abs(x - f.cx) > 150 || Math.abs(z - f.cz) > 150) continue;
      if (Number.isNaN(h)) h = this.heightAt(x, z);
      const d = creekDepth(f, x, z, h);
      if (d > 0) return d;
    }
    return 0;
  }

  /** Under the water of a ford? */
  inFord(x: number, z: number): boolean {
    let h = NaN;
    for (const f of this.fords) {
      if (Math.abs(x - f.cx) > 150 || Math.abs(z - f.cz) > 150) continue;
      if (Number.isNaN(h)) h = this.heightAt(x, z);
      if (inCreek(f, x, z, h)) return true;
    }
    return false;
  }

  /** Ground kept clear of growth: tunnel cuttings, streams and landmarks
   *  (and era 2: plots and side streets, unless `fabric` is false). */
  clearSpot(x: number, z: number, fabric = true): boolean {
    if (fabric && this.fabricOn && this.fabricIndex.covers(x, z, 3)) return true;
    if (fabric && noGrowth(this, x, z)) return true;
    if (this.works && this.onWorksGround(x, z, 3)) return true;
    if (this.nearTunnel(x, z) || (this.fords.length > 0 && this.inFord(x, z))) return true;
    if ((this.pads.length && padWeight(this.pads, this.base.seed, x, z) > 0) || (this.junctions.length && onJunctionOf(this.junctions, x, z, 2.5))) return true;
    if (this.skiRuns.length && this.pisteDist(x, z) < 34) {
      for (const s of this.skiRuns) if (pisteDistOf(s, x, z) < s.half + 10) return true;
    }
    if (this.aqueducts.length && this.underAqueduct(x, z, 5)) return true;
    for (const pc of this.pieces) {
      if (!pc) continue;
      for (const m of pc.landmarks) if ((x - m.x) ** 2 + (z - m.z) ** 2 < Math.max(7, landmarkClear(m)) ** 2) return true;
    }
    return false;
  }

  /** Terrain height (no bridges here, so the same as `heightAt`). */
  groundAt(x: number, z: number): number {
    if (this.sites?.length) {
      const h = this.sample('height', x, z);
      return Number.isNaN(h) ? this.country(x, z) : h;
    }
    return this.heightAt(x, z);
  }

  /** Nearest any generated part of the road comes to (x, z), up to about 60 m. */
  protected roadWithin(x: number, z: number): number {
    let best = 1e9;
    const cx = Math.floor(x / 50);
    const cz = Math.floor(z / 50);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const k of this.hash.get((cx + i + 100000) * 200000 + (cz + j + 100000)) ?? []) best = Math.min(best, (this.xs[k] - x) ** 2 + (this.zs[k] - z) ** 2);
    return Math.sqrt(best);
  }

  // ---------------------------------------------------------------- tiles
  protected getTile(ti: number, tj: number, create: boolean): Tile | undefined {
    const k = tileKey(ti, tj);
    let t = this.tiles.get(k);
    if (!t && create) {
      t = new Tile(k, ti, tj, this.works ? null : (x, z) => this.land(x, z));
      this.tiles.set(k, t);
      if (this.works) this.unsited.add(t);
    }
    return t;
  }

  /** Tile holding the cell whose lower corner is vertex (gi, gj). */
  protected tileForCell(gi: number, gj: number): Tile | undefined {
    const ti = Math.floor(gi / TILE);
    const tj = Math.floor(gj / TILE);
    const lt = this.lastTile;
    if (lt && lt.ti === ti && lt.tj === tj) return lt;
    const t = this.tiles.get(tileKey(ti, tj));
    if (t) this.lastTile = t;
    return t;
  }

  /** Tiles reached by sample i (terrain is wanted around the road). */
  protected reach(i: number): void {
    this.reachPoint(this.xs[i], this.zs[i], i);
  }

  /** Tiles reached from (x, z), counted as reached by sample i. */
  protected reachPoint(x: number, z: number, i: number): void {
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

  protected stamp(i: number): void {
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

  /** The land at vertex `idx` of a tile, with all that stands on it but the works. */
  private rawOn(t: Tile, idx: number, x: number, z: number): number {
    let raw = t.raw[idx];
    if (this.massif) {
      if (!t.big) {
        t.big = new Float32Array(TV * TV);
        for (let v = 0; v < TV * TV; v++) t.big[v] = this.massif.shape(t.x0 + (v % TV) * CELL, t.z0 + Math.floor(v / TV) * CELL);
      }
      raw += this.massifAt(x, z, t.big[idx]);
    }
    if (this.shelf) raw = onShelf(raw, this.shelf.height(x, z), this.waterLevel);
    return this.valley ? this.valley.lay(x, z, raw) : raw;
  }

  /** Tiles whose land, or the works' part of it, is still to be worked out. */
  private unsited = new Set<Tile>();

  /** Works out `rows` more rows of the land of a tile, and of the works' ground on it; true if there was something to do. */
  private siteTile(t: Tile, rows: number): boolean {
    if (t.rows < 0) return false;
    if (!t.rows) t.sited = this.works!.reaches(t.x0 + TILE_M / 2, t.z0 + TILE_M / 2, TILE_M * 0.72) ? (t.sited ?? new Float32Array(TV * TV)) : null;
    const end = Math.min(TV, t.rows + rows);
    for (let j = t.rows; j < end; j++)
      for (let i = 0; i < TV; i++) {
        const idx = j * TV + i;
        const [x, z] = [t.x0 + i * CELL, t.z0 + j * CELL];
        if (t.rawDirty) t.raw[idx] = this.land(x, z);
        if (t.sited) t.sited[idx] = this.works!.ground(x, z, this.rawOn(t, idx, x, z));
      }
    t.rows = end;
    if (end === TV) {
      t.rows = -1;
      t.rawDirty = false;
      this.unsited.delete(t);
    }
    return true;
  }

  /** The works' ground on a tile is to be worked out again (`land`: and the land itself). */
  private unsite(t: Tile, land = false): void {
    if (!this.works || (!land && !t.sited)) return;
    if (land) t.rawDirty = true;
    t.rows = 0;
    this.unsited.add(t);
  }

  /** Recomputes a tile's ground heights from its stamps (cheap: raw is cached). */
  ensureHeights(t: Tile): void {
    if (!t.heightsDirty) return;
    t.heightsDirty = false;
    if (this.works) this.siteTile(t, TV);
    const W = t.sited ? this.works : null;
    const n = this.final;
    for (let j = 0; j < TV; j++)
      for (let i = 0; i < TV; i++) {
        const idx = j * TV + i;
        const nn = t.nearest[idx];
        const x = t.x0 + i * CELL;
        const z = t.z0 + j * CELL;
        const raw = W ? t.sited![idx] : this.rawOn(t, idx, x, z);
        if (W) {
          const s = nn < 0 ? null : W.of(nn);
          // (Among its floors the land is only what lies under them.)
          if (s && nn >= s.a + s.gates[0] && nn <= s.a + s.gates[1]) {
            t.height[idx] = W.under(x, z, raw);
            t.pdist[idx] = t.dist[idx];
            continue;
          }
        }
        if (nn < 0) {
          let h0 = raw;
          if (this.junctions.length || this.pads.length) h0 = endsHeight(this.junctions, this.pads, x, z, h0, () => false);
          if (this.hills.length) h0 = this.onHills(x, z, h0, -1, 1e9);
          if (W) h0 = W.under(x, z, h0);
          t.height[idx] = this.carveFords(x, z, h0, -1, 1e9);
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
        const bk = this.bank[nn] ?? 0;
        if (bk !== 0 && !flatten && !(this.tunnels.length > 0 && this.tunnelIdx(nn, 30))) ry += bk * clamp(ex * this.dzs[nn] - ez * this.dxs[nn], -(this.halfAt(nn) + 1.5), this.halfAt(nn) + 1.5);
        const hw = this.halfAt(nn);
        let w = smoothstep(hw + 2.5, STAMP_RADIUS - 6, d);
        const sk = flatten ? 0 : Math.abs(this.shelfAt(nn));
        w = shelfBlend(w, d, hw, sk);
        // As on the stages: no embankment out over the shore.
        if (this.coast) w = Math.max(w, smoothstep(26, 10, this.coast.inland(x, z)) * smoothstep(hw + 3, hw + 12, d));
        const tunnel = this.tunnels.length > 0 && this.tunnelIdx(nn, 20);
        const ro = this.runout(nn);
        const ditch = flatten || tunnel || ro > 0 ? 0 : -0.55 * (this.stoneK.size ? 1 - (this.stoneK.get(nn) ?? 0) : 1) * Math.exp(-(((d - (hw + 2.6)) / 1.3) ** 2));
        let h = lerp(ry, raw, w);
        const ov = this.openVergeAt(nn);
        if (ov > 0) {
          const held = openVerge(h, ry, d, hw, this.levels.hills, this.base.seed, nn, ex * this.dzs[nn] - ez * this.dxs[nn] >= 0 ? 1 : -1, STAMP_RADIUS, sk);
          h = ov === 1 ? held : lerp(h, held, ov);
        }
        h += ditch * (1 - w);
        if (ro > 0) h = runoutCap(h, ry, d, hw, ro);
        // The public road at the start and the service park's apron.
        if (nn < 200 && (this.junctions.length || this.pads.length)) h = endsHeight(this.junctions, this.pads, x, z, h, () => nn > 90 && d < hw + 4);
        // Tunnels run under a hill, entered along rock cuttings.
        h = this.groundNear(h, raw, d, nn, x, z);
        if (this.hills.length) h = this.onHills(x, z, h, nn, d);
        if (W) h = W.under(x, z, h);
        t.height[idx] = this.carveFords(x, z, h, nn, d);
      }
    // Town-layout-2: the town's set surfaces (era-2 fabric only).
    if (this.townGround.size)
      for (let j = 0; j < TV; j++)
        for (let i = 0; i < TV; i++) {
          const y = this.townGround.get(gridKey(Math.round(t.x0 / CELL) + i, Math.round(t.z0 / CELL) + j));
          if (y !== undefined) t.height[j * TV + i] = y;
        }
  }

  /** Ground `h` at (x, z) raised into the hills over the tunnels (nn: nearest road sample, d: distance to it). */
  protected onHills(x: number, z: number, h: number, nn: number, d: number): number {
    for (const hl of this.hills) {
      if (!hillAt(hl, x, z, HILL)) continue;
      let k = 1;
      let base = HILL.base;
      if (nn >= 0) {
        const hw = this.halfAt(nn);
        if (nn >= hl.a - (hl.tail ?? HILL_TAIL) - 12 && nn <= hl.b + (hl.tail ?? HILL_TAIL) + 12) {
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
  protected carveFords(x: number, z: number, h: number, nn: number, d: number): number {
    for (const f of this.fords) {
      if (nn >= 0 && Math.abs(nn - f.i) > 60 && d < 20) continue;
      h = creekGround(f, x, z, h);
    }
    return h;
  }

  tileAt(x: number, z: number): Tile | undefined {
    return this.tileForCell(Math.floor(x / CELL), Math.floor(z / CELL));
  }

  protected sample(which: 'height' | 'pdist', x: number, z: number): number {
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

  /** Old-town (nipponStream.ts): the onsen street's creek, once one is laid; as stage.ts. */
  creekHost: StreamHost | null = null;
  meshY?: (x: number, z: number, y: number) => number;
  pavedAt?: (i: number) => boolean;
  /** Is the road at sample i kept free of ice (a winter onsen street)? */
  warmAt?: (i: number) => boolean;
  creekFront?: (x: number, z: number) => number;

  heightAt(x: number, z: number): number {
    if (this.sites?.length) {
      const f = floorUnder(this.sites, x, z, this.level);
      if (f) return f.floors!.hit.y;
      // (Down in a lane of the works: not the land behind its wall.)
      for (const w of this.works!.all) {
        if (!w.cut || !this.sites.includes(w.s)) continue;
        const y = w.cut.beside(x, z, this.level);
        if (!Number.isNaN(y) && this.sample('height', x, z) > this.level + 0.9) return y;
      }
    }
    if (this.creekHost) {
      const c = creekHeightAt(this.creekHost, x, z);
      if (!Number.isNaN(c)) return c;
    }
    const h = this.sample('height', x, z);
    if (Number.isNaN(h)) return this.country(x, z);
    if (!this.stoneK.size) return h;
    const i = this.nearestIndex(x, z);
    const k = i < 0 ? 0 : (this.stoneK.get(i) ?? 0);
    return k > 0 ? stoneGround(this, i, k, x, z, h) : h;
  }

  /** As on stages: the cells drawn finer under the paving and creeks of a stone street. */
  fineGround: FineGround | null = null;

  private stoneMesh(x: number, z: number, y: number): number {
    const i = this.stoneK.size ? this.nearestIndex(x, z) : -1;
    const k = i < 0 ? 0 : (this.stoneK.get(i) ?? 0);
    return k > 0 ? stoneMeshY(this, i, k, x, z, y) : y;
  }

  physicsHeightAt(x: number, z: number, bumpiness: number): number {
    const h = this.heightAt(x, z) + valueNoise(x * 0.35, z * 0.35, 7) * bumpiness * 0.45;
    const y = this.yards;
    let d = y.rails.length ? railBump(y.rails, x, z) : 0;
    if (y.gutters.length) {
      const i = this.nearestIndex(x, z);
      if (i >= 0) d += gutterDip(y, i, (x - this.xs[i]) * -this.dzs[i] + (z - this.zs[i]) * this.dxs[i], this.halfAt(i));
    }
    return h + d;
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
    if (this.sites?.length) {
      const s = this.wayOf(x, z);
      if (s) return s.samples!.near(x, z, this.level, this.ys).d;
    }
    const d = this.sample('pdist', x, z);
    return Number.isNaN(d) || d > 1e8 ? 1e9 : d;
  }

  nearestIndex(x: number, z: number): number {
    if (this.sites?.length) {
      const s = this.wayOf(x, z);
      if (s) return s.samples!.near(x, z, this.level, this.ys).i;
    }
    return this.gridNearest(x, z);
  }

  private gridNearest(x: number, z: number): number {
    const gi = Math.round(x / CELL);
    const gj = Math.round(z / CELL);
    const t = this.tileForCell(gi, gj);
    if (!t) return -1;
    return t.nearest[(gj - t.tj * TILE) * TV + (gi - t.ti * TILE)];
  }

  surfaceAt(x: number, z: number): SurfaceSample {
    let s = this.drySurfaceAt(x, z);
    const l = this.cloudAt(this.lastIdx);
    if (!l) return s;
    if (s.onRoad && this.loose.length) s = looseOver(s, this.loose, this.lastIdx);
    const dense = cloudDensity(l, this.heightAt(x, z));
    return dense > 0.3 ? { ...s, surface: cloudSurface(s.surface, dense) } : s;
  }

  protected clouds = new Map<string, CloudTrack>();
  /** Stretches of road [from, to) left loose by a landslide (highland.ts). */
  loose: [number, number][] = [];

  /** The sea of cloud over sample i, where the land has one (cloud lands). */
  cloudAt(i: number): CloudLayer | null {
    const b = this.switching ? this.biomeAt(Math.max(0, i)) : this.base;
    if (!b.cloud) return null;
    let t = this.clouds.get(b.id);
    if (!t) this.clouds.set(b.id, (t = new CloudTrack(b.cloud, this.ys)));
    return t.at(Math.max(0, i));
  }

  /** 1 where trees grow at sample i, falling to 0 over the cloud land's tree line. */
  belowTreeLine(x: number, z: number, i: number): number {
    const b = this.switching ? this.biomeAt(Math.max(0, i)) : this.base;
    if (b.cloud?.treeLine === undefined) return 1;
    const l = this.cloudAt(i);
    if (!l) return 1;
    // The road's height stands in for the land's beside it.
    const t = l.top + b.cloud.treeLine + fbm(x / 120, z / 120, this.base.seed + 5, 2) * 40;
    return 1 - smoothstep(t - 25, t + 15, this.ys[clamp(i, 0, this.ys.length - 1)]);
  }

  protected drySurfaceAt(x: number, z: number): SurfaceSample {
    if (this.sites?.length) {
      const s = floorUnder(this.sites, x, z, this.level) ?? pitUnder(this.sites, x, z);
      if (s) {
        const [idx, dist] = [this.nearestIndex(x, z), this.distanceToRoad(x, z)];
        const kinds = this.floorKinds(s);
        if (!Number.isNaN(s.floors!.at(x, z, this.level))) return floorSurface(s, kinds, x, z, dist);
        return pitSurface(s, kinds, x, z, this.heightAt(x, z), dist, this.halfAt(Math.max(0, idx)));
      }
    }
    const d = this.distanceToRoad(x, z);
    const idx = this.nearestIndex(x, z);
    const onRoad = d < this.halfAt(idx < 0 ? this.lastIdx : idx) + 0.3;
    const s = this.surfacesAt(idx < 0 ? this.lastIdx : idx);
    if (idx >= 0) this.lastIdx = idx;
    // Wheels in a stream or in the sea.
    if (this.fords.length) {
      const depth = this.fordDepth(x, z);
      if (depth > 0) return { surface: FORD_WATER, onRoad, dist: d, depth };
    }
    if (this.creekHost) {
      const w = creekWater(this.creekHost, x, z);
      if (w) return { surface: FORD_WATER, onRoad: false, dist: d, depth: w.depth };
    }
    if (this.coast && this.heightAt(x, z) < SEA_LEVEL + 0.06 && !this.dryPit(x, z)) return { surface: SURF_WATER, onRoad, dist: d };
    if (this.mud.count) {
      const m = this.mud.at(x, z);
      if (m > 0) return { surface: mudSurface(onRoad ? s.road : s.verge, m), onRoad, dist: d, mud: m };
    }
    // The public road at the start, and the service park's gravel.
    if (!onRoad && (idx < 0 || idx < START) && (this.junctions.length || this.pads.length)) {
      if (onJunctionOf(this.junctions, x, z, 0.3)) return { surface: this.tarmac, onRoad: true, dist: d };
      if (padWeight(this.pads, this.base.seed, x, z) > 0.5) return { surface: this.gravel, onRoad: true, dist: d };
    }
    if (onRoad && this.yards.spills.length && onSpill(this.yards.spills, x, z)) return { surface: oilSurface(s.road), onRoad, dist: d };
    if (onRoad && s.ice > 0 && iceAtFor(this.base.seed, s.ice, x, z) && !(idx >= 0 && this.warmAt?.(idx))) {
      const ice = this.iceSurface();
      if (ice) return { surface: ice, onRoad, dist: d };
    }
    return { surface: onRoad ? s.road : s.verge, onRoad, dist: d };
  }
  protected lastIdx = 0;

  iceAt(i: number, x: number, z: number): boolean {
    return iceAtFor(this.base.seed, this.surfacesAt(i).ice, x, z) && !this.warmAt?.(i);
  }

  /** How wooded the land is here; `i` is the nearest road sample if known
   *  (-1 for none: far from the road, the biome where the car is counts). */
  forestAt(x: number, z: number, i = -2): number {
    const f = this.ownForestAt(x, z, i);
    // (An onsen valley's sides are wooded all along.)
    const v = this.valley ? this.valley.wooded(x, z) : 0;
    return v > 0 ? Math.max(f, 0.85 * v) : f;
  }

  private ownForestAt(x: number, z: number, i: number): number {
    if (this.coast && this.coast.inland(x, z) < 46) return 0;
    if (!this.switching) {
      const f = forestAtFor(this.base, x, z);
      if (f <= 0 || this.base.cloud?.treeLine === undefined) return f;
      return f * this.belowTreeLine(x, z, i === -2 ? this.nearestIndex(x, z) : i < 0 ? this.focus : i);
    }
    if (i === -2) i = this.nearestIndex(x, z);
    const f = this.blendAt(i < 0 ? this.focus : i, (b) => b.forest);
    // As forestAtFor, with the forest share blended across a biome change.
    return f > 0 ? smoothstep(0.02, 0.2, fbm(x / 210, z / 210, this.base.seed + 77, 3)) * f * this.belowTreeLine(x, z, i < 0 ? this.focus : i) : 0;
  }

  /** A number of the biome, blended across a biome change at sample `i`. */
  blendAt(i: number, get: (b: Biome) => number): number {
    const l = this.legMixAt(i, this.tmpLeg);
    const a = get(this.legBiome(l.n0));
    return l.n0 === l.n1 ? a : lerp(a, get(this.legBiome(l.n1)), l.t);
  }

  // ---------------------------------------------------------------- obstacles
  addObstacle(o: EObstacle): void {
    // Bushes are pushed through, cacti are knocked over (knock.ts).
    if (o.kind === 'tree' && o.sp === 'shrub') o.soft = SHRUB_SOFT;
    if (o.kind === 'tree' && o.sp === 'cactus') o.knock = true;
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

  bushesNear(x: number, z: number, out: Obstacle[]): void {
    const ci = Math.floor(x / 10);
    const cj = Math.floor(z / 10);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const l = this.bushGrid.get(obsKey(ci + i, cj + j));
        if (l) for (const o of l) out.push(o);
      }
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

  protected tmpObs: Obstacle[] = [];
  freeSpot(x: number, z: number, r: number): boolean {
    if (this.waterLevel !== null && this.heightAt(x, z) < this.waterLevel + 0.4) return false;
    if (this.clearSpot(x, z)) return false;
    for (const o of this.obstaclesNear(x, z, this.tmpObs)) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (r + o.r) ** 2) return false;
    return true;
  }

  // ---------------------------------------------------------------- species
  pickSpecies(r: number, b: Biome = this.base): Species {
    const sp = b.species;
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
  protected placePiece(p: number): void {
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
    // (Old-town: nothing on an onsen street's creek or its walks; tested after any draws.)
    // (V1: nor in the mouth of an industrial side street.)
    const onCreek = (x: number, z: number) => this.inMouth(x, z) || (!!this.creekHost && creekCovers(this.creekHost, x, z, 0.4));
    const crowd = (i: number, side: number, count: number) => {
      const span = 9 + count * 0.5;
      let tapeOff = this.halfAt(i) + 5.5;
      // Era 2: only on ground people would stand on (roadside.ts).
      const era2 = !!this.biomeAt(i).family;
      if (era2) {
        const stand = crowdStand(this, i, side, this.halfAt(i), span);
        if (!stand) return;
        side = stand.side;
        tapeOff = this.halfAt(i) + stand.off;
      }
      let prev: { x: number; z: number } | null = null;
      for (let k = -span; k <= span; k += 3) {
        const j = clamp(Math.round(i + k), 0, n - 1);
        const x = this.xs[j] - this.dzs[j] * side * tapeOff;
        const z = this.zs[j] + this.dxs[j] * side * tapeOff;
        if (this.distanceToRoad(x, z) < tapeOff - 0.8 || this.nearTunnel(x, z) || (this.fords.length && this.inFord(x, z)) || (era2 && !evenGround(this, x, z, j, TAPE_GROUND)) || onCreek(x, z)) {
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
        if ((era2 && !evenGround(this, x, z, j, CROWD_GROUND)) || onCreek(x, z)) continue;
        if (era2 && this.obstaclesNear(x, z, this.tmpObs).some((o) => (o.kind === 'house' || o.kind === 'wall') && inObstacleBox(o, x, z, 0.8))) continue;
        const rot = Math.atan2(this.xs[j] - x, this.zs[j] - z) + (rng() - 0.5) * 0.8;
        const seed = Math.floor(rng() * 1e6);
        // (After the draws, so that all others stay where they were.)
        const near = this.nearestIndex(x, z);
        if (this.heightAt(x, z) < this.ys[near < 0 ? j : near] - LOST_BELOW) continue;
        piece.props.push({ kind: 'spectator', x, z, rot, seed });
        add({ x, z, r: 0.3, kind: 'person', scale: 1 });
      }
    };

    // Rally dressing: chevrons, bales and crowds by the corners, crowds at the
    // start and sector boundaries, start boards (none on a trail).
    if (this.rallyDressing) {
      // Corners: chevrons, bales and spectators (by the corner's middle).
      let crowdToggle = p;
      for (const note of this.notesIn(a - 400, b)) {
        if (note.kind) continue;
        const mid = note.index + Math.floor(note.length / 2);
        if (mid < a || mid >= b || mid < START + 60 || mid > end - 30 || mid >= n - 1 || this.tunnelIdx(mid, 16) || this.works?.of(note.index, 4)) continue;
        const outside = -note.dir;
        if (note.severity <= 3) {
          for (const k of [-10, 0, 10]) {
            const i = clamp(mid + k, 0, n - 1);
            const pt = sideOf(i, outside, this.halfAt(i) + 2.4);
            if (!clearOf(pt.x, pt.z, this.halfAt(i) + 1.8) || onCreek(pt.x, pt.z)) continue;
            if (this.biomeAt(i).family && !evenGround(this, pt.x, pt.z, i, SIGN_GROUND)) continue;
            const back = clamp(i - 28, 0, n - 1);
            piece.props.push({ kind: 'chevron', ...pt, rot: headingTo(pt.x, pt.z, this.xs[back], this.zs[back]), dir: note.dir, seed: i });
          }
        }
        if (note.severity <= 2 && this.biomeAt(mid).family === 'industrial') {
          // Tire stacks and concrete blocks, wherever nothing stands already.
          const blocks = stream(this.cfg.seed ^ note.index, 0x7e55)() < 0.45;
          for (let k = -12; k <= 12; k += blocks ? 2.7 : 2.4) {
            const i = clamp(Math.round(mid + k), 0, n - 1);
            const pt = sideOf(i, outside, this.halfAt(i) + 1.5);
            if (!clearOf(pt.x, pt.z, this.halfAt(i) + 1.0) || onCreek(pt.x, pt.z) || !evenGround(this, pt.x, pt.z, i, SIGN_GROUND)) continue;
            if (piece.obstacles.some((o) => (o.box ? inObstacleBox(o, pt.x, pt.z, 0.95) : (o.x - pt.x) ** 2 + (o.z - pt.z) ** 2 < (o.r + 0.9) ** 2))) continue;
            piece.props.push({ kind: blocks ? 'block' : 'tires', ...pt, rot: Math.atan2(this.dxs[i], this.dzs[i]), seed: i });
            add({ ...pt, r: 0.62, kind: 'bale', scale: 1, h: blocks ? 0.95 : 1.15 });
          }
        } else if (note.severity <= 2) {
          for (let k = -12; k <= 12; k += 2.4) {
            const i = clamp(Math.round(mid + k), 0, n - 1);
            const pt = sideOf(i, outside, this.halfAt(i) + 1.5);
            if (!clearOf(pt.x, pt.z, this.halfAt(i) + 1.0) || onCreek(pt.x, pt.z)) continue;
            piece.props.push({ kind: 'bale', ...pt, rot: Math.atan2(this.dxs[i], this.dzs[i]), seed: i });
            add({ ...pt, r: 0.6, kind: 'bale', scale: 1 });
          }
        }
        // Fewer crowds than on a fixed stage: it goes on for a long way.
        if (note.moment || note.shape === 'hairpin' || note.shape === 'acute') {
          crowd(mid, note.dir, 20 + Math.floor(rng() * 12));
          crowd(clamp(mid - 25, 0, n - 1), -note.dir, 8 + Math.floor(rng() * 8));
        } else if (note.severity <= 4 && crowdToggle++ % 3 === 0) crowd(mid, note.dir, 10 + Math.floor(rng() * 10));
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
            if (!clearOf(pt.x, pt.z, this.halfAt(i) + 2.5) || onCreek(pt.x, pt.z)) continue;
            if (this.biomeAt(i).family && !evenGround(this, pt.x, pt.z, i, SIGN_GROUND)) continue;
            piece.props.push({ kind: 'board', ...pt, rot: Math.atan2(this.xs[i] - pt.x, this.zs[i] - pt.z), seed: i });
          }
    }

    this.placeSetPieces(piece, add);
    this.placeLandmarks(piece, add);
    this.placeVistaSolids(piece, add);
    // Finite runs: a stop control on past the finish.
    const stop = Number.isFinite(end) ? end + 130 : -1;
    if (stop >= a && stop < b && stop < n - 20)
      for (const side of [-1, 1]) {
        const p = sideOf(stop, side, this.halfAt(stop) + 1.6);
        this.endProps.push({ kind: 'stop', x: p.x, z: p.z, rot: Math.atan2(-this.dxs[stop], -this.dzs[stop]), seed: stop + side });
        add({ x: p.x, z: p.z, r: 0.12, kind: 'post', scale: 1 });
      }

    // Roadside trees and rocks (in the biome of each spot: they mix across a change).
    const spacing = 10 / Math.max(0.05, this.blendAt((a + b) >> 1, (x) => x.treeDensity));
    scatterRoadside(rng, this.base.seed, spacing, a, b, (s, side, beyond) => {
      const i = clamp(Math.floor(s), 0, n - 1);
      const leg = this.switching ? this.ditherLeg(i, rng()) : 0;
      const bm = this.legBiome(leg);
      const off = this.halfAt(i) + beyond;
      const x = this.xs[i] - this.dzs[i] * side * off + (rng() - 0.5) * 3;
      const z = this.zs[i] + this.dxs[i] * side * off + (rng() - 0.5) * 3;
      if (this.distanceToRoad(x, z) < this.halfAt(i) + 4) return;
      if (!this.freeSpot(x, z, 1.8)) return;
      let isRock = rng() < (bm.rocks?.endless ?? bm.rocks?.roadside ?? 0.12);
      // Over a cloud land's tree line only rocks are left.
      if (!isRock && bm.cloud?.treeLine !== undefined && rng() > this.belowTreeLine(x, z, i)) isRock = true;
      const scale = 0.6 + rng() * 0.95;
      const h = rng();
      let sp = this.pickSpecies(h, bm);
      // Only palms grow on the sand.
      if (!isRock && this.coast && this.coast.sandAt(x, z) > 0.4) {
        if (!bm.species.palm) return;
        sp = 'palm';
      }
      add({ x, z, r: isRock ? 1.1 * scale : 0.35 * scale, kind: isRock ? 'rock' : 'tree', scale, sp, bright: 0.85 + h * 0.3, leg });
    });
    this.placeMudIn(piece);
  }

  // ---------------------------------------------------------------- mud
  /** The mud of the land at sample i as dressed there (hook: trails have their own). */
  protected mudLandAt(i: number): MudLand | null {
    return mudLandOf(this.dressedAt(this.sectorOf(i), this.legAt(i)));
  }

  /** Where across the road pools lie (hook). */
  protected mudSpots(): MudSpots {
    return { road: 0.6, verge: 0.4 };
  }

  /** Sideways offset of the line cars take (hook; the middle of the road). */
  protected mudLine(_i: number): number {
    return 0;
  }

  /** Whether a pool `r` across may lie at (x, z) by sample i (hook: add to it). */
  protected mudAllowed(i: number, x: number, z: number, r: number): boolean {
    if (i < START + 80 || (Number.isFinite(this.finishIndex) && i > this.finishIndex - 60)) return false;
    if (this.tunnelIdx(i, 8) || this.fords.some((f) => Math.abs(f.i - i) < 30) || this.yards.halls.some((h) => i > h.a - 8 && i < h.b + 8)) return false;
    if (this.works && (this.works.of(i, 12) || this.onWorksGround(x, z, r + 4))) return false;
    // (As clearSpot, less what reads the built ground.)
    if ((this.pads.length && padWeight(this.pads, this.base.seed, x, z) > 0) || (this.junctions.length && onJunctionOf(this.junctions, x, z, 4))) return false;
    if (this.skiRuns.some((sr) => pisteDistOf(sr, x, z) < sr.half + 10) || (this.aqueducts.length && this.underAqueduct(x, z, 6))) return false;
    for (let k = Math.max(0, Math.floor(i / PIECE) - 2); k < Math.min(this.pieces.length, Math.floor(i / PIECE) + 2); k++) for (const m of this.pieces[k]?.landmarks ?? []) if ((x - m.x) ** 2 + (z - m.z) ** 2 < (Math.max(7, landmarkClear(m)) + r) ** 2) return false;
    if (this.notesIn(i - 45, i + 20).some((n) => n.kind === 'jump')) return false;
    // (Near the road the ground is the road's height; further out, the land's.)
    const across = Math.abs((x - this.xs[i]) * -this.dzs[i] + (z - this.zs[i]) * this.dxs[i]);
    const h = across > this.halfAt(i) + 6 ? this.country(x, z) : this.ys[i];
    if (this.waterLevel !== null && h < this.waterLevel + 0.5) return false;
    if (this.coast && h < SEA_LEVEL + 0.6) return false;
    // No mud on tarmac (beside it, yes).
    if (this.surfacesAt(i).road.name.endsWith('tarmac') && across < this.halfAt(i) + r * 0.6) return false;
    return true;
  }

  /** Pools of mud over a piece, from a stream of their own (nothing else
   *  moves for them), judged by the land as it lies (`country`) and the road's
   *  own heights: the same however far the road was built when placed. */
  protected placeMudIn(piece: Piece): void {
    const mid = (piece.a + piece.b) >> 1;
    const land = this.mudLandAt(mid);
    if (!land) return;
    const road: MudRoad = {
      xs: this.xs,
      zs: this.zs,
      ys: this.ys,
      dxs: this.dxs,
      dzs: this.dzs,
      halfAt: (i) => this.halfAt(i),
      landAt: (x, z) => this.country(x, z),
    };
    const rng = mulberry32(((this.base.seed ^ 0x6d75640d) + piece.index * 7919) >>> 0);
    placeMud(
      road,
      {
        lo: piece.a,
        hi: piece.b,
        land,
        wet: mudWetness(this.dressedAt(this.sectorOf(mid), this.legAt(mid))),
        spots: this.mudSpots(),
        lineAt: (i) => this.mudLine(i),
        allow: (i, x, z, r) => this.mudAllowed(i, x, z, r),
        owner: piece.index,
      },
      rng,
      this.mud,
    );
  }

  /** Hook (trail mode): last word on the ground `h` at distance `d` from road
   *  sample `nn`, where the land alone would be `raw`, at (x, z). The road's ground, for rally. */
  protected groundNear(h: number, _raw: number, _d: number, _nn: number, _x: number, _z: number): number {
    return h;
  }

  /** Hook (trail mode): how much the ground beside sample i is held low for
   *  the view (relief.ts openVerge), 0..1. 1: always, as on a rally road. */
  protected openVergeAt(_i: number): number {
    return 1;
  }

  /** Metres of gentle run-out beside the road at sample i: no ditch, and the
   *  land rises no steeper than RUNOUT_SLOPE until that far past the edge
   *  (a car leaving a trail meets a slope, not a ditch and a bank). 0: none. */
  protected runout(_i: number): number {
    return 0;
  }

  /** Whether pieces get the rally roadside dressing: chevrons, bales, tape,
   *  spectators and start boards. A trail track says no. */
  protected get rallyDressing(): boolean {
    return true;
  }

  /** Tunnel walls, arch feet, trees along the creeks and switchback guard rails within a piece. */
  protected placeSetPieces(piece: Piece, add: (o: Omit<EObstacle, 'owner'>) => void): void {
    const { a, b } = piece;
    for (const f of this.fords) {
      if (f.i < a || f.i >= b) continue;
      const leg = this.legAt(f.i);
      const bm = this.legBiome(leg);
      if (bm.treeDensity <= 0.3) continue;
      const rng = mulberry32(f.i * 31 + 5);
      creekBanks(f, rng, (x, z) => {
        if (this.roadWithin(x, z) < this.halfAt(f.i) + 5 || !this.freeSpot(x, z, 1.6)) return;
        const s = 0.7 + rng() * 0.8;
        add({ x, z, r: 0.35 * s, kind: 'tree', scale: s, sp: this.pickSpecies(rng(), bm), bright: 0.8 + rng() * 0.3, leg });
      });
    }
    const at = (i: number, side: number, off: number) => ({ x: this.xs[i] - this.dzs[i] * side * off, z: this.zs[i] + this.dxs[i] * side * off });
    for (const t of this.tunnels)
      for (let i = Math.max(a, t.a - 2); i <= Math.min(b - 1, t.b + 2); i++) for (const side of [-1, 1]) add({ ...at(i, side, this.halfAt(i) + TUNNEL_WALL + 0.45), r: 0.5, kind: 'wall', scale: 1, h: 9, tx: this.dxs[i], tz: this.dzs[i] });
    // Hall walls, rock-shed walls and columns, torii posts.
    for (const c of yardColliders(this.yards, this, a, b)) add({ ...c, kind: 'wall', scale: 1 });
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
        const i0 = Math.max(a, leg.a + 22);
        const i1 = Math.min(b, leg.b - 22);
        for (let i = i0; i <= i1; i += 2) {
          const p = at(i, side, this.halfAt(i) + 1.5);
          pts.push(p);
          // Posts along the rail's line; its ends are met nose on, so stay round.
          const dir = (k: number) => (k === leg.a + 22 || k >= leg.b - 22 ? {} : { tx: this.dxs[i], tz: this.dzs[i] });
          add({ ...p, r: 0.3, kind: 'wall', scale: 1, h: RAIL_TOP.armco, ...dir(i) });
          add({ ...at(Math.min(b, i + 1), side, this.halfAt(i) + 1.5), r: 0.3, kind: 'wall', scale: 1, h: RAIL_TOP.armco, ...dir(i + 1) });
        }
        if (pts.length > 1) {
          const rail = { kind: 'armco' as const, pts };
          // Cut where the piece ends: no terminals there.
          railJoins.set(rail, [i0 === a && a > leg.a + 22, i1 === b && b < leg.b - 22]);
          piece.rails.push(rail);
        }
      }
  }

  /** Aqueduct piers, ski lift pylons, snow cannons and the piste basher in a piece. */
  protected placeVistaSolids(piece: Piece, add: (o: Omit<EObstacle, 'owner'>) => void): void {
    const mine = (v: { p: number }) => v.p === piece.index;
    for (const a of this.aqueducts.filter(mine)) {
      const rot = Math.atan2(a.ux, a.uz);
      for (const t of a.piers) {
        const x = a.ax + a.ux * t;
        const z = a.az + a.uz * t;
        add({ x, z, r: 1.6, kind: 'wall', scale: 1, y1: a.top, box: { cx: x, cz: z, ux: Math.cos(rot), uz: -Math.sin(rot), hw: 1.7, hd: 1.4 } });
      }
    }
    for (const s of this.skiRuns.filter(mine)) {
      for (const line of s.nets) for (const p of line) add({ ...p, r: 0.12, kind: 'post', scale: 1 });
      for (const p of s.lift.pylons) add({ x: p.x, z: p.z, r: 0.5, kind: 'post', scale: 1, h: 10 });
      for (const c of s.cannons) add({ x: c.x, z: c.z, r: 0.3, kind: 'post', scale: 1, h: 5 });
      const gr = s.groomer;
      if (gr) add({ x: gr.x, z: gr.z, r: 2, kind: 'house', scale: 1, h: 3, box: { cx: gr.x, cz: gr.z, ux: Math.cos(gr.rot), uz: -Math.sin(gr.rot), hw: 2.2, hd: 3 } });
    }
  }

  /** A windmill, a ruined castle, a pier or a little harbour, now and then. */
  protected placeLandmarks(piece: Piece, add: (o: Omit<EObstacle, 'owner'>) => void): void {
    const { a, b, index } = piece;
    if (b - a < 100 || a < 200) return;
    const rng = mulberry32(this.base.seed * 23 + index * 4513 + 7);
    const bm = this.switching ? this.legBiome(this.ditherLeg((a + b) >> 1, rng())) : this.base;
    const id = bm.id;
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
    // Karst country: limestone towers stand near the road, besides the far ones.
    if (bm.karst) {
      const pr = mulberry32(this.base.seed * 29 + index * 7919 + 3);
      for (let k = 0, tries = 0; k < 2 && tries < 12; tries++) {
        const i = a + Math.floor(pr() * (b - a));
        const side = pr() < 0.5 ? -1 : 1;
        const R = 11 + pr() * 15;
        const off = R + 35 + pr() * 110;
        const x = this.xs[i] - this.dzs[i] * side * off;
        const z = this.zs[i] + this.dxs[i] * side * off;
        if (this.roadWithin(x, z) < R + 28 || pieceHasNear(piece, x, z, R + 30)) continue;
        const H = 35 + pr() * 55 + R;
        piece.landmarks.push({ kind: 'pillar', x, z, rot: pr() * 6.28, seed: Math.floor(pr() * 1e6), size: R, height: H });
        for (let q = 0; q < 6.28; q += 0.5) add({ x: x + Math.cos(q) * R * 0.8, z: z + Math.sin(q) * R * 0.8, r: R * 0.35, kind: 'wall', scale: 1, h: H });
        for (const t of this.tiles.values()) {
          const gone = t.trees.filter((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < (R + 3) ** 2);
          if (!gone.length) continue;
          this.removeObstacles(gone);
          t.trees = t.trees.filter((o) => !gone.includes(o));
          t.version++;
        }
        k++;
      }
    }
    if (eastAsian(bm)) {
      // A pagoda on a rise, a walled temple, or a little market by the road.
      const kind: Landmark['kind'] | null = roll < 0.13 ? 'pagoda' : roll < 0.2 ? 'temple' : roll < 0.3 ? 'market' : null;
      if (!kind) return;
      const room = kind === 'temple' ? 16 : kind === 'pagoda' ? 6 : 8;
      for (let tries = 0; tries < 16; tries++) {
        const i = a + Math.floor(rng() * (b - a));
        const side = rng() < 0.5 ? -1 : 1;
        const off = kind === 'market' ? this.halfAt(i) + 3.4 : kind === 'temple' ? 45 + rng() * 25 : 40 + rng() * 60;
        const x = this.xs[i] - this.dzs[i] * side * off;
        const z = this.zs[i] + this.dxs[i] * side * off;
        if (this.roadWithin(x, z) < off - (kind === 'market' ? 0.6 : 8) || this.nearTunnel(x, z) || pieceHasNear(piece, x, z, 30)) continue;
        // (A stone street has its own stalls, and its creek runs where these would stand.)
        if (kind === 'market' && this.pavedAt?.(i)) continue;
        const y = this.heightAt(x, z);
        if (this.waterLevel !== null && y < this.waterLevel + 1) continue;
        if (Math.abs(this.heightAt(x + room, z) - y) > room * 0.45 || Math.abs(this.heightAt(x, z + room) - y) > room * 0.45) continue;
        const m: Landmark = { kind, x, z, rot: heading(x, z, this.xs[i], this.zs[i]), seed: 0 };
        if (kind === 'market') {
          // On a straight bit, every stall clear of the road.
          const p = marketPlan({ ...m, seed: 2 });
          if (p.stalls.some((st) => this.roadWithin(st.x, st.z) < this.halfAt(i) + 2.4)) continue;
        }
        keep(kind, x, z, m.rot, landmarkClear(m));
        for (const o of asianSolids(piece.landmarks[piece.landmarks.length - 1])) add({ ...o, sp: undefined });
        return;
      }
      return;
    }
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
    const kind: Landmark['kind'] | null = windy && roll < (coast ? 0.27 : 0.15) ? 'windmill' : id !== 'desert' && id !== 'beach' && id !== 'asia' && roll > 0.96 ? 'ruin' : null;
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
    // Across a biome change each spot takes one of the two at random, by its share.
    const sw = this.switching;
    // (Runs that keep their biome draw no extra numbers: their scenery stays as it was.)
    const legOf = (x: number, z: number) => (sw ? this.ditherLeg(Math.max(0, this.nearestIndex(x, z)), rng()) : 0);
    const forested = sw ? true : b.forest > 0;
    if (forested) {
      const attempts = Math.round(300 * quality);
      for (let k = 0; k < attempts; k++) {
        const x = t.x0 + rng() * TILE_M;
        const z = t.z0 + rng() * TILE_M;
        const f = this.forestAt(x, z);
        const r = rng();
        if (rng() > f * 0.98 + 0.006) continue;
        if (this.treeClear(x, z, this.distanceToRoad(x, z))) continue;
        // In a breather the woods stand back and the view opens.
        if (this.inCalm(this.nearestIndex(x, z)) && this.distanceToRoad(x, z) < 55 + rng() * 55) continue;
        this.normalAt(x, z, nrm);
        if (nrm.y < 0.8 || !dry(x, z) || this.clearSpot(x, z)) continue;
        const leg = legOf(x, z);
        const lb = this.legBiome(leg);
        if (lb.forest <= 0) continue;
        const sp: Species = lb.species.pine ? (r < 0.8 ? 'pine' : this.pickSpecies(rng(), lb)) : this.pickSpecies(r, lb);
        const scale = 0.85 + rng() * 0.75;
        const o: EObstacle = { x, z, r: 0.35 * scale, kind: 'tree', scale, sp, bright: 0.75 + rng() * 0.35, owner: -1 - t.key, leg };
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
    if (sw || b.species.shrub || b.species.cactus) {
      const n = Math.round(26 * quality);
      for (let k = 0; k < n; k++) {
        const x = t.x0 + rng() * TILE_M;
        const z = t.z0 + rng() * TILE_M;
        if (this.distanceToRoad(x, z) < this.halfAt(this.nearestIndex(x, z)) + 5 || !dry(x, z) || (coast && coast.sandAt(x, z) > 0.5) || this.clearSpot(x, z)) continue;
        const s = 0.7 + rng() * 0.7;
        const r = rng();
        const leg = legOf(x, z);
        const lb = this.legBiome(leg);
        if (!lb.species.shrub && !lb.species.cactus) continue;
        const sp = this.pickSpecies(r, lb);
        if (sp === 'shrub') {
          const bush: Obstacle | undefined = this.softScrub ? { x, z, r: 0.35 * s, kind: 'tree', scale: s, sp, soft: SHRUB_SOFT } : undefined;
          if (bush) {
            const k = obsKey(Math.floor(x / 10), Math.floor(z / 10));
            let l = this.bushGrid.get(k);
            if (!l) this.bushGrid.set(k, (l = []));
            l.push(bush);
          }
          t.scrub.push({ x, z, s, r, leg, bush });
        }
        else {
          // Cacti and the odd tree among the scrub: solid, like the forest.
          const o: EObstacle = { x, z, r: 0.35 * s, kind: 'tree', scale: s, sp, bright: 0.8 + r * 0.3, owner: -1 - t.key, leg };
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
    for (const { bush } of t.scrub) {
      if (!bush) continue;
      const k = obsKey(Math.floor(bush.x / 10), Math.floor(bush.z / 10));
      const l = this.bushGrid.get(k)?.filter((o) => o !== bush);
      if (l?.length) this.bushGrid.set(k, l);
      else this.bushGrid.delete(k);
    }
    t.trees = [];
    t.scrub = [];
    t.populated = false;
  }

  dropTile(t: Tile): void {
    this.unpopulateTile(t);
    this.tiles.delete(t.key);
    this.unsited.delete(t);
    if (this.lastTile === t) this.lastTile = null;
  }

  dropPiece(p: number): void {
    const pc = this.pieces[p];
    if (!pc) return;
    this.removeObstacles(pc.obstacles);
    this.mud.drop(p);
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
    if (!this.works) return this.build(progress, ahead, deadline);
    // (What is built asks for the ground, at no height in particular: not where the car is.)
    const { level } = this;
    this.level = NaN;
    // (Raw road is not enough: what is ready to drive on may end long before it, at a works.)
    this.hurry = deadline - performance.now() > 400 || this.xs.length < progress + ahead + 1600 || this.final < progress + ahead + 200;
    this.works.release(this.focus, (w) => this.dropWorks(w));
    const done = this.build(progress, ahead, deadline);
    this.level = level;
    return done;
  }

  private build(progress: number, ahead: number, deadline: number): boolean {
    for (;;) {
      if (performance.now() > deadline) return false;
      const W = this.works;
      if (W) {
        const w = W.toSettle(this.xs.length, this.complete);
        if (w) {
          if (W.settle(w)) this.worksSettled(w);
          continue;
        }
      }
      let want = Math.min(this.maxSamples, progress + ahead + 2600 + LOOKBACK);
      // (A works that comes in reach wants the road beyond it.)
      if (W) for (const { s } of W.all) if (s.b + 250 > this.final && s.a < progress + ahead + 1900 + SLOT) want = Math.max(want, Math.min(this.maxSamples, s.b + 250 + 400 + LOOKBACK + 350));
      // (With works, what stands beside a stretch is chosen when the road is just so far beyond it, however fast
      // the car: later road keeps clear of that, and must be the same each time.)
      const dressAt = W && !this.complete ? (this.slots + 1) * SLOT + PACE : Infinity;
      const owed = this.xs.length >= dressAt;
      if (W && !owed && (this.slots + 1) * SLOT <= this.final && dressAt < Infinity) want = Math.max(want, Math.min(this.maxSamples, dressAt));
      if (this.xs.length < want && !owed && !(W?.waiting && !this.hurry)) {
        this.generateSegment();
        if (this.xs.length > this.maxSamples) this.popTo(this.maxSamples);
        continue;
      }
      if (this.settleMassif() || this.settleShelf()) continue;
      const genEnd = this.complete;
      let goal = progress + ahead + 600 + SLOT;
      if (owed) goal = Math.max(goal, (this.slots + 1) * SLOT);
      for (const sw of this.switchbacks) if (sw.a - 100 < goal && sw.b + 100 > goal) goal = sw.b + 100;
      // (All of a works at once, and a little beyond: its ground lies beside the way out as well.)
      if (W) for (const { s } of W.all) if (s.a < progress + ahead + 600 + SLOT + 700 && s.b + 250 > goal) goal = s.b + 250;
      // An onsen valley's hills stand well before they come in sight. (No further than the road made above allows
      // whole chunks for: where a chunk ends must not depend on where the car is.)
      if (this.fabricOn && this.valleyAt(goal, 1200)) goal = Math.max(goal, progress + ahead + 1850);
      let finalTarget = Math.min(genEnd ? this.xs.length : this.highWater - LOOKBACK - 300, goal);
      if (W && this.final < goal) finalTarget = this.worksTarget(finalTarget, goal);
      if (this.final < finalTarget) {
        this.finalizeChunk();
        // Forever runs: checkpoints at each sector boundary as the road grows.
        if (!Number.isFinite(this.finishIndex)) {
          const last = this.checkpoints.length ? this.checkpoints[this.checkpoints.length - 1] : START;
          for (let m = last + this.sectorLen; m < this.final; m += this.sectorLen) this.checkpoints.push(m);
        }
        continue;
      }
      if (this.settleValley()) continue;
      // Set pieces are chosen once a whole stretch has its heights.
      if (((this.slots + 1) * SLOT <= this.final && (owed || dressAt === Infinity)) || (genEnd && this.final >= this.xs.length && this.slots * SLOT < this.final)) {
        this.dressSlot(this.slots);
        if (this.fabricOn) this.dressYards(this.slots);
        this.dressVistas(this.slots);
        this.slots++;
        continue;
      }
      if (this.reached < this.final) {
        const to = Math.min(this.final, this.reached + 200);
        for (let i = this.reached; i < to; i += 6) this.reach(i);
        if (W) this.reachWorks(this.reached, to);
        this.reached = to;
        continue;
      }
      // (The land under the road ahead, some rows at a time.)
      if (this.unsited.size) {
        for (const t of this.unsited) {
          this.siteTile(t, 8);
          break;
        }
        continue;
      }
      const carvable = this.carvable;
      if (this.stamped < carvable) {
        const to = Math.min(carvable, this.stamped + 80);
        for (let i = this.stamped; i < to; i++) this.stamp(i);
        this.stamped = to;
        continue;
      }
      if (W && this.fillWorks()) continue;
      const lastPiece = genEnd && this.stamped >= this.final - 1;
      // Era 2: the fabric of a stretch once the ground under it is final.
      if (this.fabricOn) {
        const fa = this.fabricK * FABRIC_STRETCH;
        if (fa < this.final - 2 && (fa + FABRIC_STRETCH + 150 <= this.stamped || lastPiece)) {
          this.layFabricStretch(this.fabricK++);
          continue;
        }
      }
      const p = this.pieces.length;
      const pa = p * PIECE;
      // (Scenery waits for the fabric beside it, so nothing grows on a plot.)
      const fabricReady = !this.fabricOn || this.fabricK * FABRIC_STRETCH >= Math.min((p + 1) * PIECE + 100, this.final - 2);
      if (fabricReady && pa < this.final - 2 && pa < progress + ahead && ((p + 1) * PIECE + 200 <= this.stamped || lastPiece)) {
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

  // ---------------------------------------------------------------- works
  /** Era 2, industrial: the works along the road (endlessWorks.ts). */
  works: EndlessWorks | null = null;
  /** Those the car may still meet (as a stage's). */
  get sites(): SitePlan[] | undefined {
    return this.works?.sites;
  }
  /** The camera's room beside the way through them. */
  walls: RoadWalls | null = null;
  /** The road is needed now: no waiting for a works to be planned elsewhere. */
  private hurry = true;
  private clipped = new Set<string>();
  /** Land that changed since the far view was last told [x0, z0, x1, z1]. */
  worksMoved: [number, number, number, number] | null = null;

  private startWorks(): EndlessWorks {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const t = this;
    const w = new EndlessWorks({
      seed: this.cfg.seed,
      wish: this.cfg.works ?? {},
      get xs() { return t.xs; },
      get zs() { return t.zs; },
      coast: this.coast,
      get waterLevel() { return t.waterLevel; },
      start: START,
      finishIndex: this.finishIndex,
      sectorLen: this.sectorLen,
      blend: this.blend,
      biomeAt: (i) => this.biomeAt(i),
      edgesIn: (a, b) => {
        const out: number[] = [];
        if (this.switching) for (let n = Math.max(1, Math.floor((a - START) / this.legLen) - 1); this.nominalEdge(n) < b; n++) if (this.nominalEdge(n) > a) out.push(this.nominalEdge(n));
        return out;
      },
      land: (x, z) => this.land(x, z),
      aim: (x, z) => this.aimAt(x, z),
      astray: (x, z) => (this.coast ? 0 : Math.abs(x - this.guideX(z))),
      blocked: (x, z, idx) => this.blocked(x, z, idx),
      get keepOut() { return t.keepOut; },
    });
    this.walls = new RoadWalls(this, new Float32Array(0), new Float32Array(0), -1000, Infinity);
    this.walls.sites = true;
    this.walls.view = [new Float32Array(0), new Float32Array(0)];
    this.roomFor(4000);
    return w;
  }

  /** The way the road is steered at (x, z). */
  private aimAt(x: number, z: number): number {
    if (this.coast) return Math.atan2(this.coast.roadX(z + 120) - x, 120);
    const slope = (this.guideX(z + 50) - this.guideX(z - 50)) / 100;
    return Math.atan(slope) + clamp((this.guideX(z) - x) / 400, -0.7, 0.7);
  }

  /** Sides for `n` samples, open where nothing else is said. */
  private roomFor(n: number): void {
    const W = this.walls!;
    if (W.left.length >= n) return;
    const more = (a: Float32Array) => {
      const b = new Float32Array(Math.max(n, a.length * 2)).fill(OPEN);
      b.set(a);
      return b;
    };
    W.left = more(W.left);
    W.right = more(W.right);
    W.view = [more(W.view![0]), more(W.view![1])];
  }

  /** The works sample i is part of (grown by `pad` samples), if any. */
  siteOf(i: number, pad = 0): SitePlan | null {
    return this.works?.of(i, pad) ?? null;
  }

  /** The works whose ground holds (x, z), if any. */
  siteOn(x: number, z: number, pad = 0): SitePlan | null {
    return this.works?.on(x, z, pad) ?? null;
  }

  /** On a works' ground, its pit or its water (grown by `pad` m). */
  private onWorksGround(x: number, z: number, pad: number): boolean {
    return !!this.works && this.works.sites.length > 0 && (!!this.works.on(x, z, pad) || !!pitUnder(this.works.sites, x, z, 0.1) || this.harborAt(x, z, pad));
  }

  pitAt(x: number, z: number, least = 0.4): SitePlan | null {
    return this.works ? pitUnder(this.works.sites, x, z, least) : null;
  }

  dryPit(x: number, z: number): boolean {
    return !!this.works && this.works.sites.length > 0 && (this.pitAt(x, z, 0.05) !== null || this.works.all.some((w) => w.water?.dry(x, z)));
  }

  harborAt(x: number, z: number, pad = 0): boolean {
    return !!this.works && this.works.all.some((w) => w.water?.has(x, z, pad));
  }

  /** The cells of works `w` that lie below the water's level: [x0, x1, z], one CELL deep, by rows. The water is not drawn over them. */
  dryRowsOf(w: LaidWorks): [number, number, number][] {
    if (this.waterLevel === null) return [];
    return [...(w.water?.rows(0, 0) ?? []), ...dryPitRows(w.s, this.waterLevel, (x, z) => this.groundAt(x, z), CELL)];
  }

  /** Where the land is cut open over what the works have dug (for its picture only). */
  cutsNow(): WorksCut[] {
    return this.works ? this.works.all.flatMap((w) => (w.cut ? [w.cut] : [])) : [];
  }

  /** Does the road's sample i lie on (or fly over) the floors of a works? */
  onWorks(i: number): boolean {
    const s = this.siteOf(i);
    if (!s?.floors) return false;
    if (s.pit && i > s.a + s.pit.from && i < s.a + s.pit.to) return false;
    if (i >= s.a + s.gates[0] && i <= s.a + s.gates[1]) return true;
    return !Number.isNaN(s.floors.at(this.xs[i], this.zs[i], NaN));
  }

  /** The works whose way is the road nearest (x, z). */
  private wayOf(x: number, z: number): SitePlan | null {
    const n = this.gridNearest(x, z);
    if (n >= 0) return this.works!.of(n);
    for (const s of this.works!.sites) if (outside(s.claim, x, z) < 1) return s;
    return null;
  }

  private floorSets = new Map<string, FloorSurfaces>();
  /** What the floors of `s` are like in its weather. */
  private floorKinds(s: SitePlan): FloorSurfaces {
    const mid = (s.a + s.b) >> 1;
    const [k, n] = [Math.min(this.sectorOf(mid), this.sectorCount - 1), this.legAt(mid)];
    const key = `${k}:${n}`;
    let f = this.floorSets.get(key);
    if (!f) this.floorSets.set(key, (f = new FloorSurfaces(this.dressedAt(k, n))));
    return f;
  }

  /** Built up as it is on the works, nothing else is planned there (as on stages). */
  private clipFullness(key: string): void {
    this.clipped.add(key);
    const f = this.fullBlocks.get(key);
    if (!f) return;
    for (const { s } of this.works!.all) {
      if (s.b + 80 < f.from || s.a - 80 >= f.from + f.density.length) continue;
      for (let i = s.a - 80; i <= s.b + 80; i++) if (f.density[i - f.from] !== undefined) f.density[i - f.from] = i < s.a - 8 || i > s.b + 8 ? Math.max(f.density[i - f.from], 0.16) : 0.16;
      f.districts = f.districts.flatMap((d) => (d.to <= s.a - 8 || d.from >= s.b + 8 ? [d] : [{ ...d, to: s.a - 8 }, { ...d, from: s.b + 8 }].filter((e) => e.to - e.from > 40)));
    }
  }

  /** The works due becomes the road from here on, if it fits. */
  private layWorks(): boolean {
    const W = this.works!;
    const start = this.xs.length;
    const got = W.lay({ x: this.gx, z: this.gz, h: this.gh }, start, this.hurry);
    if (!got || got === 'wait') return false;
    for (const l of got.legs) {
      if (Math.abs(l.turn) > 0.18) this.notes.push({ index: this.xs.length, dir: l.turn > 0 ? -1 : 1, severity: 3, length: l.len });
      for (let i = 0; i < l.len; i++) {
        this.pushSample();
        // (As the road turns: before the step.)
        this.gx -= Math.sin(this.gh);
        this.gz -= Math.cos(this.gh);
        this.gh += l.turn / l.len;
        this.gx += Math.sin(this.gh);
        this.gz += Math.cos(this.gh);
      }
    }
    const { site: s } = got;
    const n = s.xs.length;
    for (let k = 0; k < n; k++) {
      [this.gx, this.gz, this.gh] = [s.xs[k], s.zs[k], s.heads[k]];
      this.pushSample();
    }
    this.notes.push(...s.notes);
    for (let i = Math.max(0, s.a - 40); i <= s.b; i++) delete this.widths[i];
    // (Nothing before this is torn up any more.)
    this.segments.length = 0;
    this.highWater = Math.max(this.highWater, this.xs.length);
    this.fails = 0;
    this.stuck = 0;
    this.nextSwitch = Math.max(this.nextSwitch, this.xs.length + 300);
    this.measureAgain(s);
    // Its stretch of the districts is asked about anew.
    for (const key of [...this.fullBlocks.keys()]) {
      const k = Number(key.split(':')[0]);
      if ((k + 1) * ENDLESS_BLOCK > s.a - 90 && k * ENDLESS_BLOCK < s.b + 90) {
        this.fullBlocks.delete(key);
        this.clipped.delete(key);
      }
    }
    return true;
  }

  /** The land round `s` has changed: the road not yet settled lies on it anew, and so do the tiles. */
  private measureAgain(s: SitePlan): void {
    for (let i = Math.max(this.final, s.a - 1200); i < this.xs.length; i++) {
      const w = this.works!.of(i);
      this.raw[i] = w ? lerp(w.yIn, w.yOut, (i - w.a) / (w.b - w.a)) : this.land(this.xs[i], this.zs[i]);
    }
    const c = s.claim;
    const R = Math.hypot(c.hw, c.hd) + 420;
    for (const t of this.tiles.values()) {
      if (Math.abs(t.x0 + TILE_M / 2 - c.x) > R + TILE_M || Math.abs(t.z0 + TILE_M / 2 - c.z) > R + TILE_M) continue;
      this.unsite(t, true);
      t.heightsDirty = true;
      t.version++;
    }
    const b = this.worksMoved;
    this.worksMoved = b ? [Math.min(b[0], c.x - R), Math.min(b[1], c.z - R), Math.max(b[2], c.x + R), Math.max(b[3], c.z + R)] : [c.x - R, c.z - R, c.x + R, c.z + R];
  }

  private worksSettled(w: LaidWorks): void {
    this.measureAgain(w.s);
  }

  /** How far the road's heights are to be settled, with works in the way of `goal`: whole stretches only. */
  private worksTarget(target: number, goal: number): number {
    const w = this.works!.all.find((q) => q.s.b >= this.final);
    if (w && w.s.a <= this.final) return w.settled ? Math.max(target, w.s.b + 1) : this.final;
    // (Where a stretch ends must not depend on how far the road has got.)
    const to = w && w.s.a <= this.final + 700 ? w.s.a : this.final + 400;
    if (this.complete) return target;
    return to <= this.highWater - (w && to === w.s.a ? 0 : LOOKBACK + 300) ? Math.max(target, Math.min(goal, this.final + 1)) : this.final;
  }

  /** The whole of a works: its way lies on its floors. */
  private finalizeWorks({ s }: LaidWorks): void {
    this.roomFor(s.b + 2);
    const W = this.walls!;
    for (const [side, own] of [[W.left, s.left], [W.right, s.right], [W.view![0], s.view[0]], [W.view![1], s.view[1]]] as const) side.set(easeRoom(own), s.a);
    for (let i = s.a; i <= s.b; i++) {
      this.ys[i] = s.y + s.rise[i - s.a];
      this.bank[i] = 0;
    }
    for (const h of s.halls) this.spans.push({ a: h.a, b: h.b, kind: 'hall' });
    this.final = s.b + 1;
  }

  /** Road heights `ys` (from sample w0) brought to the works before and after [f0, f1), level where they meet. */
  private easeToWorks(ys: number[], w0: number, f0: number, f1: number): void {
    const before = this.works!.of(f0 - 1);
    if (before) for (let i = f0; i < Math.min(f1, f0 + 120); i++) ys[i - w0] = lerp(before.yOut, ys[i - w0], smoothstep(3, 110, i - before.b));
    const next = this.works!.of(f1);
    if (!next || next.a !== f1) return;
    const at = f1 - w0;
    const d = next.yIn - ys[at];
    const room = f1 - f0;
    const run = clamp(Math.abs(d) / 0.05, Math.min(120, room), room);
    const raw = ys.slice(f0 - w0, at + 1);
    const steep = (ease: number): number[] => raw.map((v, k) => {
      const j = room - k;
      return lerp(next.yIn, v + d * (1 - smoothstep(0, run, j)), smoothstep(3, ease, j));
    });
    let out = steep(90);
    for (let ease = 130; ease <= room && out.some((v, k) => k > 0 && Math.abs(v - out[k - 1]) > 0.11); ease += 40) out = steep(ease);
    for (let k = 0; k < out.length; k++) ys[f0 - w0 + k] = out[k];
  }

  /** The tiles all of a works' ground lies on, once the road's own reach samples [a, b). */
  private reachWorks(a: number, b: number): void {
    for (const { s } of this.works!.all) if (s.a >= a && s.a < b) for (const r of s.rects) this.reachPoint(r.x, r.z, s.b);
  }

  private filling: Generator<void, Obstacle[], void> | null = null;
  /** What stands on a works, once the ground under it is there. True if there was something to do. */
  private fillWorks(): boolean {
    for (const w of this.works!.all) {
      if (w.solid || !w.settled || w.s.b + 60 > this.stamped || !this.works!.sites.includes(w.s)) continue;
      this.filling ??= siteObstacleSteps(w.s, (x, z) => this.groundAt(x, z));
      const got = this.filling.next();
      if (!got.done) return true;
      this.filling = null;
      w.solid = got.value;
      // (Straight into the grid: no scenery tile is waiting on them.)
      for (const o of w.solid) {
        const key = obsKey(Math.floor(o.x / 10), Math.floor(o.z / 10));
        const l = this.obsGrid.get(key);
        if (l) l.push(o as EObstacle);
        else this.obsGrid.set(key, [o as EObstacle]);
      }
      return true;
    }
    return false;
  }

  private dropWorks(w: LaidWorks): void {
    if (w.solid) this.removeObstacles(w.solid as EObstacle[]);
    this.spans = this.spans.filter((q) => q.a < w.s.a || q.b > w.s.b);
  }
}
