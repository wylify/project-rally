// Stage data: a procedurally generated point-to-point road (arcs + straights),
// a heightfield with the road carved into it, surfaces, and everything along
// it: villages, farms and fields, walls, fences and guard rails, bridges over
// ravines, jumps, puddles and roadside obstacles.
// Physics and rendering both read from the same heightfield, so what you see is
// what the wheels hit.
//
// A stage is fully described by a TrackSpec (seed + a handful of numbers), so
// any seed gives a repeatable stage: see tracks.ts.

import type { Barrier, Biome, Season, Surface } from './biomes';
import { clamp, fbm, lerp, mulberry32, smoothstep, valueNoise } from './noise';
import { easeFromStart, easeToGantry, ragAt, roadHalfAt, scatterRoadside } from './scenery';
import type { TimeOfDay, Weather } from './weather';

export const ROAD_HALF = 3.7;
const CELL = 2.5;
const STAMP_RADIUS = 42;

/** Everything needed to build a stage. The same spec always gives the same stage. */
export interface TrackSpec {
  id: string;
  name: string;
  biome: string;
  season: Season;
  seed: number;
  /** Driven length in metres (start to finish). */
  length: number;
  /** 0 = long straights and fast sweepers, 1 = hairpins and tight twisty stuff. */
  twist: number;
  /** 0 = gentle rolling, 1 = steep mountain road with crests. */
  elevation: number;
  /** Net height gain start→finish in metres (negative = downhill). */
  climb: number;
  /** Road half-width range in metres (3.7 = the classic width). */
  width: [number, number];
  /** Where a village sits along the stage (0..1), or -1 for none. */
  town: number;
  /** 0..1: how much farmland (fields, fences, farmsteads). */
  farms: number;
  bridges: number;
  jumps: number;
  /** 0..1: puddles (more when the ground is wet). */
  puddles: number;
  /** 0..1: depth of the roadside ditches. */
  ditch: number;
  barrier?: Barrier;
  /** Fixed conditions (championships); otherwise the menu decides. */
  time?: TimeOfDay;
  weather?: Weather;
  /** The original three stages: same line and heights as before (width and scenery vary). */
  legacy?: boolean;
}

export interface Obstacle {
  x: number;
  z: number;
  r: number;
  kind: 'tree' | 'rock' | 'bale' | 'person' | 'house' | 'wall' | 'post' | 'hedge';
  scale: number;
}

/** Non-physical (or simple) trackside dressing placed by the stage. */
export interface Prop {
  kind: 'chevron' | 'bale' | 'spectator' | 'tapePost' | 'board' | 'lamp' | 'roundBale' | 'block' | 'sign';
  x: number;
  z: number;
  rot: number; // yaw: the prop's +z faces this heading
  dir?: -1 | 1; // chevrons: arrow direction
  seed: number;
}

export interface Building {
  kind: 'house' | 'barn' | 'silo' | 'church' | 'shed';
  x: number;
  z: number;
  rot: number; // yaw of the building's +z (its front)
  w: number; // along x (local)
  d: number; // along z (local)
  h: number; // wall height
  seed: number;
}

/** A barrier line (polyline on the ground). */
export interface Rail {
  kind: 'fence' | 'wall' | 'armco' | 'hedge' | 'parapet';
  pts: { x: number; z: number }[];
}

/** A rectangular field next to the road. */
export interface Field {
  cx: number;
  cz: number;
  ux: number; // unit vector of the field's long side
  uz: number;
  hl: number; // half length along u
  hd: number; // half depth across
  kind: number; // 0 crop rows, 1 second crop, 2 pasture
}

export interface Bridge {
  i: number; // centre sample
  cx: number;
  cz: number;
  dx: number;
  dz: number;
  half: number; // half length along the road
  deck: number; // half width of the deck
  y0: number; // deck height at -half
  y1: number; // deck height at +half
  floor: number; // ravine floor height (stream level)
  /** Road samples (1 m apart) the deck follows, BRIDGE_PATH beyond each end. */
  path: { x: number; z: number; dx: number; dz: number }[];
}

/** Samples kept in a bridge's path past each end of the deck. */
const BRIDGE_PATH = 3;

/** Deck height `along` metres from the middle of the bridge. */
export function bridgeHeight(br: Bridge, along: number): number {
  return br.y0 + ((along + br.half) / (2 * br.half)) * (br.y1 - br.y0);
}

/** The point `along` metres from the middle and `side` metres off the road's centre line. */
export function bridgePoint(br: Bridge, along: number, side: number): { x: number; z: number } {
  const k = clamp(Math.round(along) + br.half + BRIDGE_PATH, 0, br.path.length - 1);
  const p = br.path[k];
  const rest = along - (k - br.half - BRIDGE_PATH);
  return { x: p.x + p.dx * rest - p.dz * side, z: p.z + p.dz * rest + p.dx * side };
}

/** Where (x, z) is relative to a bridge, measured along and across its road. */
export function bridgeLocal(br: Bridge, x: number, z: number): { along: number; perp: number } {
  const mid = br.half + BRIDGE_PATH;
  let along = (x - br.cx) * br.dx + (z - br.cz) * br.dz;
  let perp = 0;
  for (let pass = 0; pass < 2; pass++) {
    const k = clamp(Math.round(along) + mid, 0, br.path.length - 1);
    const p = br.path[k];
    along = k - mid + (x - p.x) * p.dx + (z - p.z) * p.dz;
    perp = (x - p.x) * p.dz - (z - p.z) * p.dx;
  }
  return { along, perp };
}

export interface Puddle {
  x: number;
  z: number;
  r: number;
  rot: number;
}

export interface PaceNote {
  index: number; // sample index where the corner starts
  dir: -1 | 1; // -1 left, 1 right
  severity: number; // 1 (hairpin) .. 6 (flat-out kink); 0 for non-corner calls
  length: number;
  /** Non-corner calls: jump, crest, bridge, village, narrows. */
  kind?: 'jump' | 'crest' | 'bridge' | 'village' | 'narrows';
  /** Extra call after a corner, e.g. "DON'T CUT". */
  extra?: string;
}

export interface SurfaceSample {
  surface: Surface;
  onRoad: boolean;
  dist: number;
}

/** What the car, camera and game loop need from a road: the fixed Stage and
 *  the streamed endless track both provide it. Indices are centreline samples
 *  (1 m apart). */
export interface Track {
  readonly biome: Biome;
  xs: number[];
  zs: number[];
  ys: number[];
  dxs: number[];
  dzs: number[];
  readonly length: number;
  notes: PaceNote[];
  startIndex: number;
  finishIndex: number;
  checkpoints: number[];
  waterLevel: number | null;
  heightAt(x: number, z: number): number;
  physicsHeightAt(x: number, z: number, bumpiness: number): number;
  normalAt(x: number, z: number, out: { x: number; y: number; z: number }): void;
  distanceToRoad(x: number, z: number): number;
  surfaceAt(x: number, z: number): SurfaceSample;
  nearestIndex(x: number, z: number): number;
  obstaclesNear(x: number, z: number, out: Obstacle[]): Obstacle[];
}

/** Background forest density 0..1 (dense patches with clearings). */
export function forestAtFor(b: Biome, x: number, z: number): number {
  const f = b.forest;
  if (f <= 0) return 0;
  const n = fbm(x / 210, z / 210, b.seed + 77, 3);
  return smoothstep(0.02, 0.2, n) * f;
}

/** Base rolling terrain of a biome. */
export function terrainRawFor(b: Biome, x: number, z: number): number {
  const s = b.seed;
  let hgt = fbm(x / 260, z / 260, s, 5) * b.hilliness;
  hgt += Math.abs(fbm(x / 90, z / 90, s + 99, 3)) * b.hilliness * 0.25;
  return hgt;
}

/** Distant landscape: base terrain plus mountain ranges that grow with the
 *  distance `out` beyond the playable area. */
export function farHeightFor(b: Biome, x: number, z: number, out: number, base = terrainRawFor(b, x, z)): number {
  let h = base;
  const k = smoothstep(0, 750, out);
  if (k <= 0) return h;
  if (b.mesas) {
    // Flat-topped buttes with steep sides.
    const m = fbm(x / 520, z / 520, b.seed + 300, 4) * 0.5 + 0.5;
    const steps = 3;
    const q = m * steps;
    const t = (Math.floor(q) + smoothstep(0.75, 0.95, q - Math.floor(q))) / steps;
    h += t * b.mountains * k;
  } else {
    const r = 1 - Math.abs(fbm(x / 700, z / 700, b.seed + 300, 5));
    const m = fbm(x / 1500, z / 1500, b.seed + 311, 2) * 0.5 + 0.6;
    h += (r * r * 0.9 + 0.1) * m * b.mountains * k;
  }
  return h;
}

/** Icy patch on the road here? (`amount` 0 = none) */
export function iceAtFor(seed: number, amount: number, x: number, z: number): boolean {
  if (amount <= 0) return false;
  return fbm(x / 9, z / 9, seed + 99, 2) > 0.45 - amount * 0.9;
}

/** Spec reproducing one of the original three stages. */
export function legacySpec(b: Biome): TrackSpec {
  return {
    id: b.id,
    name: b.name,
    biome: b.id,
    season: b.groundKind === 'snow' ? 'winter' : 'summer',
    seed: b.seed,
    length: 2600 - 80 - 40 + 90 - 25,
    twist: 0.5,
    elevation: 0.5,
    climb: 0,
    width: [3.3, 4.1],
    town: -1,
    farms: b.id === 'forest' ? 0.25 : 0,
    bridges: 0,
    jumps: 0,
    puddles: 0.5,
    ditch: 0.4,
    legacy: true,
  };
}

const TOWN_SURFACE: Surface = { name: 'tarmac', grip: 1.0, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0.008 };

export class Stage implements Track {
  readonly biome: Biome;
  readonly spec: TrackSpec;
  // Centreline, sampled every 1 m.
  xs: number[] = [];
  zs: number[] = [];
  ys: number[] = [];
  dxs: number[] = [];
  dzs: number[] = [];
  /** Road half width per sample. */
  hw!: Float32Array;
  /** Ditch depth per sample (m), and snow bank height. */
  ditchD!: Float32Array;
  /** Broken, bumpy surface per sample (0..1). */
  rough!: Float32Array;
  notes: PaceNote[] = [];
  get length(): number {
    return this.xs.length;
  }

  // Heightfield
  ox = 0;
  oz = 0;
  nx = 0;
  nz = 0;
  height!: Float32Array;
  dist!: Float32Array;
  nearest!: Int32Array;

  obstacles: Obstacle[] = [];
  props: Prop[] = [];
  buildings: Building[] = [];
  rails: Rail[] = [];
  fields: Field[] = [];
  bridges: Bridge[] = [];
  puddles: Puddle[] = [];
  /** Village stretch of the road [from, to], or null. */
  town: [number, number] | null = null;
  jumpAt: number[] = [];
  /** Tape lines (pairs of world points) in front of spectator areas. */
  tapes: [number, number, number, number][] = [];
  waterLevel: number | null = null;
  private obsGrid = new Map<number, Obstacle[]>();
  private fieldGrid = new Map<number, Field[]>();
  private puddleGrid = new Map<number, Puddle[]>();
  private ramp: { x: number; z: number; ux: number; uz: number; len: number } | null = null;
  private roughRoad: Surface;
  private puddleSurf: Surface;
  private townSurf: Surface;

  startIndex = 25;
  finishIndex = 0;
  checkpoints: number[] = [];

  constructor(biome: Biome, spec: TrackSpec = legacySpec(biome)) {
    this.spec = spec;
    const legacy = !!spec.legacy;
    // Elevation scales the landscape itself (and with it the far ranges).
    this.biome = legacy ? biome : { ...biome, seed: spec.seed, hilliness: biome.hilliness * lerp(0.45, 2.0, spec.elevation), mountains: biome.mountains * lerp(0.8, 1.35, spec.elevation) };
    const b = this.biome;
    this.roughRoad = { ...b.road, bumpiness: b.road.bumpiness * 2.6 + 0.015, grip: b.road.grip * 0.97, name: b.road.name + ' (broken)' };
    this.puddleSurf = { name: 'puddle', grip: b.road.grip * 0.72, rolling: 0.07, slipPeak: b.road.slipPeak, falloff: b.road.falloff * 0.95, bumpiness: 0.01 };
    if (b.ice && b.ice.amount > 0) this.puddleSurf = b.ice.surface; // frozen over
    this.townSurf = b.roadKind === 'snow' ? b.road : { ...TOWN_SURFACE, grip: TOWN_SURFACE.grip * ((b.wet ?? 0) > 0.5 ? 0.8 : 1) };

    this.generateCentreline();
    this.finishIndex = this.length - 40;
    const span = this.finishIndex - this.startIndex;
    this.checkpoints = [0.25, 0.5, 0.75].map((f) => Math.round(this.startIndex + span * f));
    this.computeWidths();
    if (!legacy) this.pickFeatures();
    this.callNarrows();
    if (!legacy && spec.climb) {
      const i0 = this.startIndex;
      const i1 = this.finishIndex;
      const ux = this.xs[i1] - this.xs[i0];
      const uz = this.zs[i1] - this.zs[i0];
      const len = Math.hypot(ux, uz) || 1;
      this.ramp = { x: this.xs[i0], z: this.zs[i0], ux: ux / len, uz: uz / len, len };
    }
    this.computeRoadHeights();
    if (!legacy) this.makeBridges();
    this.buildHeightfield();
    this.computeWater();
    const rng = mulberry32(spec.seed * 31 + 11);
    if (this.town) this.buildTown(rng);
    if (spec.farms > 0) this.placeFarms(rng);
    this.placeRails(rng);
    this.placeProps();
    this.placeObstacles();
    this.placePuddles(rng);
    this.notes.sort((a, c) => a.index - c.index);
  }

  /** Background forest density 0..1 (dense patches with clearings; none in fields and villages). */
  forestAt(x: number, z: number): number {
    const f = forestAtFor(this.biome, x, z);
    if (f <= 0 || this.cleared(x, z, 46)) return 0;
    return f;
  }

  /** Kept free of trees: in or near a field or the village. The margin is
   *  ragged so the woods don't stop along a straight line. */
  private cleared(x: number, z: number, townMargin: number): boolean {
    if (!this.town && !this.fields.length) return false;
    const rag = ragAt(this.biome.seed, x, z);
    return !!this.fieldAt(x, z, rag * 16) || this.inTown(x, z, townMargin + rag * 22 - 6);
  }

  /** Height of the distant landscape: the base terrain plus mountain ranges
   *  that grow with the distance `out` beyond the playable area. */
  farHeight(x: number, z: number, out: number): number {
    return farHeightFor(this.biome, x, z, out, this.terrainRaw(x, z));
  }

  /** Road half width at sample i. */
  halfAt(i: number): number {
    return this.hw[clamp(i, 0, this.length - 1)];
  }

  /** Distance from the road's edge (negative on the road). */
  clearance(x: number, z: number): number {
    const i = this.nearestIndex(x, z);
    return this.distanceToRoad(x, z) - (i >= 0 ? this.hw[i] : ROAD_HALF);
  }

  /** Inside the village, or within `margin` m of its road. */
  inTown(x: number, z: number, margin = 30): boolean {
    if (!this.town) return false;
    const i = this.nearestIndex(x, z);
    return i >= this.town[0] - 15 && i <= this.town[1] + 15 && this.distanceToRoad(x, z) < margin;
  }

  sideOf(i: number, side: number, off: number): { x: number; z: number } {
    return { x: this.xs[i] - this.dzs[i] * side * off, z: this.zs[i] + this.dxs[i] * side * off };
  }

  // ---------------------------------------------------------------- water
  private computeWater(): void {
    if (!this.biome.water) return;
    const hs: number[] = [];
    for (let k = 0; k < this.height.length; k += 37) hs.push(this.height[k]);
    hs.sort((a, b) => a - b);
    let minRoad = Infinity;
    for (const y of this.ys) minRoad = Math.min(minRoad, y);
    this.waterLevel = Math.min(hs[Math.floor(hs.length * this.biome.water.level)], minRoad - 3);
  }

  // ---------------------------------------------------------------- props
  private placeProps(): void {
    const rng = mulberry32(this.biome.seed * 13 + 5);
    const n = this.length;
    const sideOf = (i: number, side: number, off: number) => this.sideOf(i, side, off);
    const headingTo = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(tx - fx, tz - fz);
    const clearOf = (x: number, z: number, min: number) => this.clearance(x, z) >= min - ROAD_HALF;
    let crowdToggle = 0;
    for (const note of this.notes) {
      if (note.kind) continue;
      if (note.index < this.startIndex + 60 || note.index > this.finishIndex - 30) continue;
      const mid = clamp(note.index + Math.floor(note.length / 2), 0, n - 1);
      const outside = -note.dir; // `side` +1 is the driver's right
      const hw = this.hw[mid];
      if (note.severity <= 3) {
        // Chevron boards on the outside, facing the approaching car.
        for (const k of [-10, 0, 10]) {
          const i = clamp(mid + k, 0, n - 1);
          const p = sideOf(i, outside, this.hw[i] + 2.4);
          if (!clearOf(p.x, p.z, ROAD_HALF + 1.8)) continue;
          const back = clamp(i - 28, 0, n - 1);
          this.props.push({ kind: 'chevron', ...p, rot: headingTo(p.x, p.z, this.xs[back], this.zs[back]), dir: note.dir, seed: i });
        }
      }
      if (note.severity <= 2 && !this.railNear(mid, outside)) {
        // Straw bales lining the outside of tight corners.
        for (let k = -12; k <= 12; k += 2.4) {
          const i = clamp(Math.round(mid + k), 0, n - 1);
          const p = sideOf(i, outside, this.hw[i] + 1.5);
          if (!clearOf(p.x, p.z, ROAD_HALF + 1.0)) continue;
          const rot = Math.atan2(this.dxs[i], this.dzs[i]);
          this.props.push({ kind: 'bale', ...p, rot, seed: i });
          this.addObstacle({ ...p, r: 0.6, kind: 'bale', scale: 1 });
        }
      }
      if (note.severity <= 4 && crowdToggle++ % 2 === 0 && !this.inTownIdx(mid)) this.crowd(mid, note.dir, 14 + Math.floor(rng() * 10), rng, hw);
    }
    // Crowd and boards around the start.
    this.crowd(this.startIndex + 6, 1, 18, rng, this.hw[this.startIndex]);
    this.crowd(this.startIndex + 6, -1, 18, rng, this.hw[this.startIndex]);
    this.crowd(this.finishIndex - 4, 1, 14, rng, this.hw[this.finishIndex]);
    for (let i = this.startIndex + 18; i < this.startIndex + 70; i += 9)
      for (const side of [-1, 1]) {
        const p = sideOf(i, side, this.hw[i] + 3.2);
        if (!clearOf(p.x, p.z, ROAD_HALF + 2.5)) continue;
        this.props.push({ kind: 'board', ...p, rot: Math.atan2(this.xs[i] - p.x, this.zs[i] - p.z), seed: i });
      }
    // Fans at the jumps.
    for (const j of this.jumpAt) this.crowd(j + 18, rng() < 0.5 ? 1 : -1, 16, rng, this.hw[j]);
  }

  private inTownIdx(i: number): boolean {
    return !!this.town && i >= this.town[0] - 20 && i <= this.town[1] + 20;
  }

  /** A guard rail / wall already runs beside sample i on this side? */
  private railNear(i: number, side: number): boolean {
    const p = this.sideOf(i, side, this.hw[i] + 1.6);
    for (const o of this.obstaclesNear(p.x, p.z, this.tmpObs)) if (o.kind === 'wall' && (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < 9) return true;
    return false;
  }

  /** A group of spectators behind a tape line, on one side of index `i`. */
  private crowd(i: number, side: number, count: number, rng: () => number, hw = ROAD_HALF): void {
    const n = this.length;
    const span = 9 + count * 0.5;
    const tapeOff = hw + 5.5;
    let prev: { x: number; z: number } | null = null;
    for (let k = -span; k <= span; k += 3) {
      const j = clamp(Math.round(i + k), 0, n - 1);
      const x = this.xs[j] - this.dzs[j] * side * tapeOff;
      const z = this.zs[j] + this.dxs[j] * side * tapeOff;
      if (this.distanceToRoad(x, z) < tapeOff - 0.8 || this.blockedByStructure(x, z)) {
        prev = null;
        continue;
      }
      this.props.push({ kind: 'tapePost', x, z, rot: 0, seed: j });
      if (prev) this.tapes.push([prev.x, prev.z, x, z]);
      prev = { x, z };
    }
    for (let c = 0; c < count; c++) {
      const j = clamp(Math.round(i + (rng() * 2 - 1) * span), 0, n - 1);
      const off = tapeOff + 1.2 + rng() * 4.5;
      const x = this.xs[j] - this.dzs[j] * side * off + (rng() - 0.5);
      const z = this.zs[j] + this.dxs[j] * side * off + (rng() - 0.5);
      if (this.distanceToRoad(x, z) < tapeOff + 0.8) continue;
      if (this.waterLevel !== null && this.heightAt(x, z) < this.waterLevel + 0.3) continue;
      if (this.blockedByStructure(x, z)) continue;
      // Face roughly toward the road.
      const rot = Math.atan2(this.xs[j] - x, this.zs[j] - z) + (rng() - 0.5) * 0.8;
      this.props.push({ kind: 'spectator', x, z, rot, seed: Math.floor(rng() * 1e6) });
      this.addObstacle({ x, z, r: 0.3, kind: 'person', scale: 1 });
    }
  }

  /** A house, wall or ravine is here. */
  private blockedByStructure(x: number, z: number): boolean {
    for (const o of this.obstaclesNear(x, z, this.tmpObs)) if ((o.kind === 'house' || o.kind === 'wall') && (o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + 0.8) ** 2) return true;
    for (const br of this.bridges) if ((x - br.cx) ** 2 + (z - br.cz) ** 2 < (br.half + 6) ** 2) return true;
    return false;
  }

  // ---------------------------------------------------------------- centreline
  private generateCentreline(): void {
    const spec = this.spec;
    const legacy = !!spec.legacy;
    const rng = mulberry32(spec.seed);
    const target = legacy ? 2600 : 80 + spec.length + 15;
    const conflictR = 75;
    const hash = new Map<number, number[]>();
    const key = (x: number, z: number) => (Math.floor(x / 50) + 1000) * 4096 + (Math.floor(z / 50) + 1000);

    // Twistiness: shorter straights and more tight corners as it rises.
    const t = spec.twist;
    const sMul = legacy ? 1 : t <= 0.5 ? lerp(1.9, 1, t * 2) : lerp(1, 0.45, (t - 0.5) * 2);
    const c1 = legacy ? 0.09 : lerp(0.015, 0.17, t);
    const c2 = legacy ? 0.4 : c1 + lerp(0.12, 0.42, t);
    const c3 = legacy ? 0.75 : c2 + lerp(0.3, 0.3, t);
    const fastMul = legacy ? 1 : lerp(1.35, 0.9, t);

    let x = 0;
    let z = 0;
    let h = 0;
    const meanDir = 0;
    const xs = this.xs;
    const zs = this.zs;
    const headings: number[] = [];

    const conflicts = (px: number, pz: number, idx: number): boolean => {
      const cx = Math.floor(px / 50);
      const cz = Math.floor(pz / 50);
      for (let i = -2; i <= 2; i++)
        for (let j = -2; j <= 2; j++) {
          const list = hash.get((cx + i + 1000) * 4096 + (cz + j + 1000));
          if (!list) continue;
          for (const k of list) {
            if (k > idx - 160) continue;
            const ddx = xs[k] - px;
            const ddz = zs[k] - pz;
            if (ddx * ddx + ddz * ddz < conflictR * conflictR) return true;
          }
        }
      return false;
    };

    const push = (px: number, pz: number, ph: number) => {
      const idx = xs.length;
      xs.push(px);
      zs.push(pz);
      headings.push(ph);
      const k = key(px, pz);
      let l = hash.get(k);
      if (!l) hash.set(k, (l = []));
      l.push(idx);
    };

    const popTo = (n: number) => {
      while (xs.length > n) {
        const idx = xs.length - 1;
        const l = hash.get(key(xs[idx], zs[idx]));
        if (l) l.pop();
        xs.pop();
        zs.pop();
        headings.pop();
      }
    };

    // Run-up straight.
    for (let i = 0; i < 80; i++) {
      push(x, z, h);
      x += Math.sin(h);
      z += Math.cos(h);
    }

    let fails = 0;
    let lastDir = 1;
    // Accepted segments, so a road that has boxed itself in can back up.
    const stack: { len: number; x: number; z: number; h: number; notes: number }[] = [];
    let backtracks = 0;
    while (xs.length < target && fails < 400) {
      if (!legacy && fails >= 40 && stack.length > 0 && backtracks < 400) {
        const k = Math.min(stack.length, 1 + Math.floor(rng() * 3));
        const e = stack[stack.length - k];
        stack.length -= k;
        popTo(e.len);
        x = e.x;
        z = e.z;
        h = e.h;
        this.notes.length = e.notes;
        fails = 0;
        backtracks++;
        continue;
      }
      const startLen = xs.length;
      const sx = x;
      const sz = z;
      const sh = h;

      // Pick a segment: straight then corner.
      const straight = (rng() < 0.25 ? 10 + rng() * 30 : 30 + rng() * 140) * sMul;
      const roll = rng();
      let radius: number;
      let angle: number;
      if (roll < c1) {
        radius = 11 + rng() * 6; // hairpin
        angle = (150 + rng() * 30) * (Math.PI / 180);
      } else if (roll < c2) {
        radius = 20 + rng() * 25; // tight
        angle = (40 + rng() * 70) * (Math.PI / 180);
      } else if (roll < c3) {
        radius = 45 + rng() * 50; // medium
        angle = (25 + rng() * 60) * (Math.PI / 180);
      } else {
        radius = (100 + rng() * 140) * fastMul; // fast
        angle = (15 + rng() * 35) * (Math.PI / 180);
      }
      // Bias turning back toward the mean direction so the stage travels outward.
      let dir: number;
      const drift = h - meanDir;
      if (Math.abs(drift) > 1.2) dir = drift > 0 ? -1 : 1;
      else dir = rng() < 0.5 + (lastDir === 1 ? -0.15 : 0.15) ? 1 : -1;
      if (fails > 0 && fails % 2 === 1) dir = -dir;

      let ok = true;
      for (let s = 0; s < straight && ok; s++) {
        push(x, z, h);
        x += Math.sin(h);
        z += Math.cos(h);
        if (conflicts(x, z, xs.length)) ok = false;
      }
      const cornerStart = xs.length;
      const steps = Math.round(angle * radius);
      for (let s = 0; s < steps && ok; s++) {
        push(x, z, h);
        h += dir / radius;
        x += Math.sin(h);
        z += Math.cos(h);
        if (conflicts(x, z, xs.length)) ok = false;
      }
      if (!ok) {
        popTo(startLen);
        x = sx;
        z = sz;
        h = sh;
        fails++;
        continue;
      }
      fails = 0;
      lastDir = dir;
      stack.push({ len: startLen, x: sx, z: sz, h: sh, notes: this.notes.length });
      // Pace note: severity from radius, rally style 1 (hairpin) .. 6 (fast).
      const sev = radius < 18 ? 1 : radius < 30 ? 2 : radius < 45 ? 3 : radius < 70 ? 4 : radius < 110 ? 5 : 6;
      // Heading increasing turns the road toward +x, which is the driver's LEFT
      // (car right = -x), so a positive `dir` is a left-hander.
      this.notes.push({ index: cornerStart, dir: -dir as -1 | 1, severity: sev, length: steps });
    }
    // Run-out straight.
    for (let i = 0; i < 90; i++) {
      push(x, z, h);
      x += Math.sin(h);
      z += Math.cos(h);
    }
    for (const hd of headings) {
      this.dxs.push(Math.sin(hd));
      this.dzs.push(Math.cos(hd));
    }
  }

  /** Heading change per metre around sample i (0 on a straight). */
  curvature(i: number, r = 8): number {
    const a = clamp(i - r, 0, this.length - 1);
    const b = clamp(i + r, 0, this.length - 1);
    const cross = this.dxs[a] * this.dzs[b] - this.dzs[a] * this.dxs[b];
    const dot = this.dxs[a] * this.dxs[b] + this.dzs[a] * this.dzs[b];
    return Math.abs(Math.atan2(cross, dot)) / Math.max(1, b - a);
  }

  private straightAround(i: number, back: number, fwd: number, lim = 0.006): boolean {
    for (let k = i - back; k <= i + fwd; k += 4) if (k < 0 || k >= this.length || this.curvature(k) > lim) return false;
    return true;
  }

  // ---------------------------------------------------------------- width, ditches
  private computeWidths(): void {
    const n = this.length;
    const s = this.spec;
    this.hw = new Float32Array(n).fill(ROAD_HALF);
    this.ditchD = new Float32Array(n).fill(0.55);
    this.rough = new Float32Array(n);
    const seed = s.seed;
    const [w0, w1] = s.width;
    for (let i = 0; i < n; i++) {
      // Rough, broken stretches of road.
      this.rough[i] = smoothstep(0.25, 0.6, fbm(i / 90, 3.7, seed + 61, 2));
      let w = roadHalfAt(i, seed, w0, w1);
      for (const mark of [this.finishIndex, ...this.checkpoints]) w = easeToGantry(w, i, mark);
      w = easeFromStart(w, i, this.startIndex);
      this.hw[i] = w;
      if (s.legacy) continue;
      // Ditches come and go: deep in places, nearly none in others.
      const dk = smoothstep(-0.25, 0.45, fbm(i / 140, 7.1, seed + 53, 2));
      this.ditchD[i] = s.ditch * (0.15 + dk * 1.15);
    }
  }

  // ---------------------------------------------------------------- features
  private pickFeatures(): void {
    const s = this.spec;
    const rng = mulberry32(s.seed * 5 + 77);
    const lo = this.startIndex + 140;
    const hi = this.finishIndex - 140;
    if (hi <= lo) return;
    const taken: [number, number][] = [];
    const free = (a: number, b: number) => taken.every(([x, y]) => b < x || a > y);
    // Village: the straightest 260 m stretch near the asked place.
    if (s.town >= 0) {
      const want = Math.round(lo + (hi - lo) * s.town);
      let best = -1;
      let bestScore = Infinity;
      for (let c = Math.max(lo, want - 350); c <= Math.min(hi - 260, want + 350); c += 10) {
        let k = 0;
        for (let i = c; i < c + 260; i += 6) k += this.curvature(i);
        const score = k + Math.abs(c - want) * 0.0004;
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
      if (best >= 0) {
        this.town = [best, best + 260];
        taken.push([best - 60, best + 320]);
        for (let i = best - 30; i <= best + 290; i++) {
          const k = smoothstep(best - 30, best, i) * (1 - smoothstep(best + 260, best + 290, i));
          this.hw[i] = lerp(this.hw[i], 3.6, k);
          this.ditchD[i] *= 1 - k;
          this.rough[i] *= 1 - k;
        }
        this.notes.push({ index: best - 10, dir: 1, severity: 0, length: 260, kind: 'village' });
      }
    }
    const pick = (count: number, back: number, fwd: number, sep: number, lim: number): number[] => {
      const out: number[] = [];
      for (let tries = 0; tries < 220 && out.length < count; tries++) {
        const i = Math.round(lo + rng() * (hi - lo));
        if (!free(i - sep, i + sep)) continue;
        if (!this.straightAround(i, back, fwd, lim)) continue;
        out.push(i);
        taken.push([i - sep, i + sep]);
      }
      return out;
    };
    for (const i of pick(s.bridges, 40, 40, 120, 0.008)) this.bridgeAt.push(i);
    this.jumpAt = pick(s.jumps, 45, 40, 150, 0.007);
    for (const j of this.jumpAt) this.notes.push({ index: j - 14, dir: 1, severity: 0, length: 20, kind: 'jump' });
    for (const i of this.bridgeAt) {
      this.notes.push({ index: i - 16, dir: 1, severity: 0, length: 30, kind: 'bridge' });
      for (let k = i - 30; k <= i + 30; k++) this.ditchD[k] = 0;
    }
    // "Don't cut": a deep ditch on the inside of a corner.
    for (const nt of this.notes) {
      if (nt.kind || nt.severity > 4) continue;
      const mid = nt.index + Math.floor(nt.length / 2);
      if (mid < this.length && this.ditchD[mid] > 0.75 && (this.biome.snowbanks ?? 0) < 0.5) nt.extra = "DON'T CUT";
    }
  }
  private bridgeAt: number[] = [];

  /** Calls where the road narrows a lot. */
  private callNarrows(): void {
    let armed = false; // only after a stretch that was clearly wider
    for (let i = this.startIndex + 60; i < this.finishIndex - 100; i += 5) {
      if (this.hw[i] > 3.55) armed = true;
      else if (armed && this.hw[i] < 2.85) {
        armed = false;
        const busy = this.inTownIdx(i) || this.bridgeAt.some((b) => Math.abs(b - i) < 60) || this.jumpAt.some((j) => Math.abs(j - i) < 50);
        if (!busy) this.notes.push({ index: i - 10, dir: 1, severity: 0, length: 40, kind: 'narrows' });
      }
    }
  }

  terrainRaw(x: number, z: number): number {
    let h = terrainRawFor(this.biome, x, z);
    const r = this.ramp;
    if (r) {
      const t = ((x - r.x) * r.ux + (z - r.z) * r.uz) / r.len;
      h += this.spec.climb * smoothstep(-0.12, 1.12, t);
    }
    return h;
  }

  private computeRoadHeights(): void {
    const n = this.length;
    const legacy = !!this.spec.legacy;
    const e = this.spec.elevation;
    let ys = new Array<number>(n);
    for (let i = 0; i < n; i++) ys[i] = this.terrainRaw(this.xs[i], this.zs[i]);
    // Smooth along the road (box blur x3 ≈ gaussian).
    const blur = (src: number[], r: number) => {
      const out = new Array<number>(n);
      for (let i = 0; i < n; i++) {
        let sum = 0;
        let c = 0;
        for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) {
          sum += src[k];
          c++;
        }
        out[i] = sum / c;
      }
      return out;
    };
    const R = (a: number, b: number) => (legacy ? a : Math.round(lerp(a * 1.15, b, e)));
    ys = blur(blur(blur(ys, R(22, 12)), R(22, 12)), R(12, 7));
    // Limit grade so it stays drivable (steeper on mountain stages), then re-smooth for crests.
    const maxGrade = legacy ? 0.09 : lerp(0.065, 0.17, e);
    for (let i = 1; i < n; i++) ys[i] = clamp(ys[i], ys[i - 1] - maxGrade, ys[i - 1] + maxGrade);
    for (let i = n - 2; i >= 0; i--) ys[i] = clamp(ys[i], ys[i + 1] - maxGrade, ys[i + 1] + maxGrade);
    ys = blur(blur(blur(ys, R(28, 14)), R(28, 14)), R(20, 9));
    // Jumps: a kicker that steepens to the lip, then the ground falls away.
    const jr = mulberry32(this.spec.seed * 3 + 9);
    for (const j of this.jumpAt) {
      const hgt = 0.75 + jr() * 0.55;
      const L1 = 13;
      const L2 = 26;
      for (let s = -L1; s <= L2; s++) {
        const i = j + s;
        if (i < 0 || i >= n) continue;
        ys[i] += s <= 0 ? hgt * ((s + L1) / L1) ** 2 : hgt * (1 - smoothstep(0, L2, s));
      }
    }
    // Flatten the start and finish areas.
    const s0 = ys[this.startIndex];
    for (let i = 0; i < this.startIndex + 70; i++) ys[i] = lerp(s0, ys[i], smoothstep(this.startIndex, this.startIndex + 70, i));
    this.joinRunOff(ys);
    this.ys = ys;
  }

  /**
   * The road beyond the finish can wander back across the stage. Bring it to the
   * same height where it does, so it meets the stage road instead of cutting
   * into it.
   */
  private joinRunOff(ys: number[]): void {
    for (let k = this.finishIndex + 10; k < this.length; k++) {
      let best = -1;
      let bd = 30;
      for (let j = 0; j < this.finishIndex - 100; j++) {
        const d = Math.hypot(this.xs[k] - this.xs[j], this.zs[k] - this.zs[j]);
        if (d < bd) {
          bd = d;
          best = j;
        }
      }
      if (best >= 0) ys[k] = lerp(ys[k], ys[best], smoothstep(30, 8, bd));
    }
  }

  /** Makes the road profile a straight ramp across [a, b], easing in either side. */
  private levelProfile(a: number, b: number, ease: number): void {
    const ya = this.ys[a];
    const slope = (this.ys[b] - ya) / (b - a);
    for (let k = Math.max(0, a - ease); k <= Math.min(this.length - 1, b + ease); k++) {
      const w = smoothstep(ease, 0, Math.max(a - k, k - b, 0));
      this.ys[k] = lerp(this.ys[k], ya + slope * (k - a), w);
    }
  }

  private makeBridges(): void {
    for (const i of this.bridgeAt) {
      const half = 11 + ((i * 7) % 5);
      // A deck is a straight ramp: the road and the ground at its ends follow it.
      this.levelProfile(i - half - 8, i + half + 8, 30);
      const path: Bridge['path'] = [];
      for (let k = i - half - BRIDGE_PATH; k <= i + half + BRIDGE_PATH; k++) path.push({ x: this.xs[k], z: this.zs[k], dx: this.dxs[k], dz: this.dzs[k] });
      const y0 = this.ys[i - half];
      const y1 = this.ys[i + half];
      this.bridges.push({
        i,
        cx: this.xs[i],
        cz: this.zs[i],
        dx: this.dxs[i],
        dz: this.dzs[i],
        half,
        deck: 2.9,
        y0,
        y1,
        floor: Math.min(y0, y1) - 6.5,
        path,
      });
      // The deck is narrower than the road.
      for (let k = i - half - 24; k <= i + half + 24; k++) {
        const t = smoothstep(half + 24, half, Math.abs(k - i));
        this.hw[k] = lerp(this.hw[k], 2.7, t);
      }
    }
  }

  /** Deck height if (x, z) is on a bridge deck (widened by `pad`), else NaN. */
  deckAt(x: number, z: number, pad = 0.1): number {
    for (const br of this.bridges) {
      const reach = br.half + BRIDGE_PATH + br.deck + pad;
      if ((x - br.cx) ** 2 + (z - br.cz) ** 2 > reach * reach) continue;
      const at = bridgeLocal(br, x, z);
      if (Math.abs(at.along) > br.half + 1 || Math.abs(at.perp) > br.deck + pad) continue;
      return bridgeHeight(br, at.along);
    }
    return NaN;
  }

  // ---------------------------------------------------------------- heightfield
  private buildHeightfield(): void {
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (let i = 0; i < this.length; i++) {
      minX = Math.min(minX, this.xs[i]);
      maxX = Math.max(maxX, this.xs[i]);
      minZ = Math.min(minZ, this.zs[i]);
      maxZ = Math.max(maxZ, this.zs[i]);
    }
    const margin = 300;
    this.ox = Math.floor((minX - margin) / CELL) * CELL;
    this.oz = Math.floor((minZ - margin) / CELL) * CELL;
    this.nx = Math.ceil((maxX + margin - this.ox) / CELL) + 1;
    this.nz = Math.ceil((maxZ + margin - this.oz) / CELL) + 1;
    const N = this.nx * this.nz;
    this.height = new Float32Array(N);
    this.dist = new Float32Array(N).fill(1e9);
    this.nearest = new Int32Array(N).fill(-1);

    const rc = Math.ceil(STAMP_RADIUS / CELL);
    for (let i = 0; i < this.length; i++) {
      const px = this.xs[i];
      const pz = this.zs[i];
      const ci = Math.round((px - this.ox) / CELL);
      const cj = Math.round((pz - this.oz) / CELL);
      for (let dj = -rc; dj <= rc; dj++) {
        const j = cj + dj;
        if (j < 0 || j >= this.nz) continue;
        for (let di = -rc; di <= rc; di++) {
          const ii = ci + di;
          if (ii < 0 || ii >= this.nx) continue;
          const wx = this.ox + ii * CELL - px;
          const wz = this.oz + j * CELL - pz;
          const d = Math.sqrt(wx * wx + wz * wz);
          if (d > STAMP_RADIUS) continue;
          const idx = j * this.nx + ii;
          if (d < this.dist[idx]) {
            this.dist[idx] = d;
            this.nearest[idx] = i;
          }
        }
      }
    }

    const legacy = !!this.spec.legacy;
    const snow = legacy ? 0 : (this.biome.snowbanks ?? 0);
    const town = this.town;
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const idx = j * this.nx + i;
        const x = this.ox + i * CELL;
        const z = this.oz + j * CELL;
        let t = this.terrainRaw(x, z);
        const n = this.nearest[idx];
        if (n >= 0) {
          // Project onto the road tangent for a smooth height and a true
          // perpendicular distance (the 1 m sampling would leave steps).
          const ex = x - this.xs[n];
          const ez = z - this.zs[n];
          const along = ex * this.dxs[n] + ez * this.dzs[n];
          const perp = Math.abs(ex * this.dzs[n] - ez * this.dxs[n]);
          const n2 = clamp(n + (along >= 0 ? 1 : -1), 0, this.length - 1);
          const ry = n2 === n ? this.ys[n] : lerp(this.ys[n], this.ys[n2], Math.min(1, Math.abs(along)));
          const d = Math.min(this.dist[idx], perp + 0.0);
          this.dist[idx] = d;
          if (legacy) {
            // Raise/lower terrain smoothly toward the road; shallow ditch beside it.
            const w = smoothstep(this.hw[n] + 2.5, STAMP_RADIUS - 6, d);
            const ditch = -0.55 * Math.exp(-(((d - (this.hw[n] + 2.6)) / 1.3) ** 2));
            t = lerp(ry, t, w) + ditch * (1 - w);
          } else {
            const hw = this.hw[n];
            // Villages sit on a level shelf beside the road.
            const tk = town ? smoothstep(town[0] - 40, town[0], n) * (1 - smoothstep(town[1], town[1] + 40, n)) : 0;
            const flat = lerp(hw + 2.2, hw + 16, tk);
            const w = smoothstep(flat, STAMP_RADIUS - 4, d);
            const dd = this.ditchD[n];
            const dw = 1.1 + dd * 0.5;
            let side = -dd * Math.exp(-(((d - (hw + 1.6 + dw)) / dw) ** 2));
            // Winter: snow ploughed into banks along the road edges (not where
            // they would spill onto a bridge deck).
            const banks = this.bridges.some((br) => Math.abs(br.i - n) < br.half + 6) ? 0 : snow;
            if (banks > 0) side = Math.max(side * (1 - banks), 0) + banks * (0.75 + 0.35 * (fbm(n / 40, 2.2, this.spec.seed, 2) * 0.5 + 0.5)) * Math.exp(-(((d - (hw + 2.1)) / 1.35) ** 2));
            t = lerp(ry, t, w) + side * (1 - w) * (1 - tk);
          }
        }
        // Ravines under the bridges. They stay well inside the deck, so the
        // ground meets both ends of it at road height.
        for (const br of this.bridges) {
          const ex = x - br.cx;
          const ez = z - br.cz;
          let along = ex * br.dx + ez * br.dz;
          if (Math.abs(along) > br.half + 6) continue;
          // Measured along the road, which may bend a little over the gap.
          if (Math.abs(ex) + Math.abs(ez) < br.half + 12) along = bridgeLocal(br, x, z).along;
          const perp = Math.abs(ex * br.dz - ez * br.dx);
          if (perp > 70) continue;
          // Never carve under another part of the road.
          if (n >= 0 && Math.abs(n - br.i) > br.half + 25 && this.dist[idx] < 28) continue;
          const k = (1 - smoothstep(br.half - 6.5, br.half - 3, Math.abs(along))) * (1 - smoothstep(45, 70, perp));
          const floorY = br.floor + fbm(perp / 12, along / 8, br.i, 2) * 0.6;
          t = lerp(t, Math.min(t, floorY), k);
        }
        this.height[idx] = t;
      }
    }
  }

  private cellSample(arr: Float32Array, x: number, z: number): number {
    const fx = (x - this.ox) / CELL;
    const fz = (z - this.oz) / CELL;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= this.nx - 1 || j >= this.nz - 1) return NaN;
    const tx = fx - i;
    const tz = fz - j;
    const a = arr[j * this.nx + i];
    const b = arr[j * this.nx + i + 1];
    const c = arr[(j + 1) * this.nx + i];
    const d = arr[(j + 1) * this.nx + i + 1];
    // Match the mesh triangulation (diagonal from (i,j+1) to (i+1,j)).
    if (tx + tz <= 1) return a + (b - a) * tx + (c - a) * tz;
    return d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
  }

  /** Height of the ground (or a bridge deck) at (x, z). */
  heightAt(x: number, z: number): number {
    let h = this.cellSample(this.height, x, z);
    if (Number.isNaN(h)) h = this.terrainRaw(x, z);
    if (this.bridges.length) {
      // The slab is drawn 0.45 m wider than the driving width (parapets stand on it).
      const d = this.deckAt(x, z, 0.45);
      if (d > h) return d;
    }
    return h;
  }

  /** Height of the terrain only (under bridges too). */
  groundAt(x: number, z: number): number {
    const h = this.cellSample(this.height, x, z);
    return Number.isNaN(h) ? this.terrainRaw(x, z) : h;
  }

  /** Height the wheels feel: ground plus small surface bumps. */
  physicsHeightAt(x: number, z: number, bumpiness: number): number {
    return this.heightAt(x, z) + valueNoise(x * 0.35, z * 0.35, 7) * bumpiness * 0.45;
  }

  normalAt(x: number, z: number, out: { x: number; y: number; z: number }): void {
    const e = 0.6;
    const hl = this.heightAt(x - e, z);
    const hr = this.heightAt(x + e, z);
    const hd = this.heightAt(x, z - e);
    const hu = this.heightAt(x, z + e);
    let nx = hl - hr;
    let ny = 2 * e;
    let nz = hd - hu;
    const l = Math.hypot(nx, ny, nz);
    out.x = nx / l;
    out.y = ny / l;
    out.z = nz / l;
  }

  distanceToRoad(x: number, z: number): number {
    const d = this.cellSample(this.dist, x, z);
    return Number.isNaN(d) || d > 1e8 ? 1e9 : d;
  }

  surfaceAt(x: number, z: number): SurfaceSample {
    const d = this.distanceToRoad(x, z);
    const ni = this.nearestIndex(x, z);
    const hw = ni >= 0 ? this.hw[ni] : ROAD_HALF;
    const onRoad = d < hw + 0.3;
    const b = this.biome;
    if (onRoad) {
      if (this.puddles.length && this.puddleAt(x, z)) return { surface: this.puddleSurf, onRoad, dist: d };
      const ice = b.ice;
      if (ice && this.iceAt(x, z)) return { surface: ice.surface, onRoad, dist: d };
      if (this.town && ni >= this.town[0] && ni <= this.town[1]) return { surface: this.townSurf, onRoad, dist: d };
      if (ni >= 0 && this.rough[ni] > 0.55) return { surface: this.roughRoad, onRoad, dist: d };
      return { surface: b.road, onRoad, dist: d };
    }
    return { surface: b.verge, onRoad, dist: d };
  }

  /** Icy patch on the road here? (only when it freezes) */
  iceAt(x: number, z: number): boolean {
    return iceAtFor(this.biome.seed, this.biome.ice?.amount ?? 0, x, z);
  }

  /** Nearest centreline sample index, or -1 if far from the road. */
  nearestIndex(x: number, z: number): number {
    const i = Math.round((x - this.ox) / CELL);
    const j = Math.round((z - this.oz) / CELL);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    return this.nearest[j * this.nx + i];
  }

  // ---------------------------------------------------------------- village
  private buildTown(rng: () => number): void {
    const [a, b] = this.town!;
    const mid = (a + b) >> 1;
    let churchDone = false;
    for (const side of [-1, 1]) {
      for (let i = a + 6; i < b - 6; ) {
        const big = rng() < 0.3;
        const w = big ? 9 + rng() * 3 : 6.5 + rng() * 2.5; // along the road
        const d = 6 + rng() * 2.5;
        const ci = Math.round(i + w / 2);
        if (rng() < 0.82) {
          const kind: Building['kind'] = !churchDone && side === 1 && ci > mid - 20 && ci < mid + 20 ? 'church' : 'house';
          const bw = kind === 'church' ? 8 : w;
          const bd = kind === 'church' ? 14 : d;
          const off = this.hw[ci] + 3.2 + rng() * 2.5 + bd / 2;
          const p = this.sideOf(ci, side, off);
          // Faces the road.
          const rot = Math.atan2(this.xs[ci] - p.x, this.zs[ci] - p.z);
          if (this.clearance(p.x, p.z) > bd / 2 + 2) {
            this.addBuilding({ kind, x: p.x, z: p.z, rot, w: bw, d: bd, h: kind === 'church' ? 7 : big ? 5.6 : 3.4 + rng() * 2.4, seed: Math.floor(rng() * 1e6) });
            if (kind === 'church') churchDone = true;
            // Garden wall / fence in front of some houses.
            if (kind === 'house' && rng() < 0.5) {
              const fo = this.hw[ci] + 2.2;
              const pts: { x: number; z: number }[] = [];
              for (let k = Math.round(i); k <= Math.round(i + w); k += 2) pts.push(this.sideOf(k, side, fo));
              this.addRail({ kind: this.biome.houseStyle === 'stone' || this.biome.houseStyle === 'med' ? 'wall' : 'fence', pts }, 0.6);
            }
          }
          i += (kind === 'church' ? 14 : w) + 2 + rng() * 6;
        } else i += 6 + rng() * 6; // a gap: yard or side lane
      }
    }
    // Street lamps, spectators and blocks at the entry.
    for (let i = a + 10; i < b; i += 26) {
      const side = (i / 26) % 2 < 1 ? 1 : -1;
      const p = this.sideOf(i, side, this.hw[i] + 1.3);
      this.props.push({ kind: 'lamp', ...p, rot: Math.atan2(this.dxs[i], this.dzs[i]), seed: i });
      this.addObstacle({ ...p, r: 0.15, kind: 'post', scale: 1 });
    }
    for (const k of [a - 4, b + 4]) {
      for (const side of [-1, 1]) {
        const p = this.sideOf(k, side, this.hw[k] + 2.6);
        this.props.push({ kind: 'sign', ...p, rot: Math.atan2(this.xs[k - 30 * (k === a - 4 ? 1 : -1)] - p.x, this.zs[k - 30 * (k === a - 4 ? 1 : -1)] - p.z), seed: k });
      }
    }
    this.crowd(mid - 40, -1, 22, rng, this.hw[mid]);
    this.crowd(mid + 50, 1, 18, rng, this.hw[mid]);
  }

  private addBuilding(bd: Building): void {
    this.buildings.push(bd);
    // Collision: a row of circles along the longer side.
    const long = Math.max(bd.w, bd.d);
    const short = Math.min(bd.w, bd.d);
    const r = short / 2;
    const ax = bd.w >= bd.d ? Math.cos(bd.rot) : Math.sin(bd.rot);
    const az = bd.w >= bd.d ? -Math.sin(bd.rot) : Math.cos(bd.rot);
    const n = Math.max(1, Math.ceil(long / short));
    for (let k = 0; k < n; k++) {
      const t = n === 1 ? 0 : (k / (n - 1) - 0.5) * (long - short);
      this.addObstacle({ x: bd.x + ax * t, z: bd.z + az * t, r: r * 1.05, kind: 'house', scale: 1 });
    }
  }

  // ---------------------------------------------------------------- farms
  private placeFarms(rng: () => number): void {
    const s = this.spec;
    const n = this.length;
    const lo = this.startIndex + 90;
    for (let i = lo; i < this.finishIndex - 60; i += 70 + Math.floor(rng() * 90)) {
      if (rng() > s.farms) continue;
      if (this.inTownIdx(i) || this.curvature(i, 20) > 0.02) continue;
      if (this.bridges.some((br) => Math.abs(br.i - i) < 70)) continue;
      const side = rng() < 0.5 ? -1 : 1;
      const hl = 30 + rng() * 40;
      const hd = 25 + rng() * 35;
      const near = this.hw[i] + 5.5;
      const c = this.sideOf(i, side, near + hd);
      const f: Field = { cx: c.x, cz: c.z, ux: this.dxs[i], uz: this.dzs[i], hl, hd, kind: rng() < 0.7 ? 0 : rng() < 0.5 ? 1 : 2 };
      if (!this.fieldClear(f)) continue;
      this.addField(f);
      // Fence (or hedge, or wall) along the road side of the field, with a gate gap.
      const kind: Rail['kind'] = this.biome.houseStyle === 'stone' ? 'wall' : rng() < 0.35 ? 'hedge' : 'fence';
      const pts: { x: number; z: number }[] = [];
      const gate = rng() * 2 * hl - hl;
      const nxs = -this.dzs[i] * side;
      const nzs = this.dxs[i] * side;
      const flush = () => {
        if (pts.length > 1) this.addRail({ kind, pts: pts.splice(0) }, kind === 'fence' ? 0.25 : 0.45);
        else pts.length = 0;
      };
      for (let t = -hl; t <= hl; t += 2) {
        if (Math.abs(t - gate) < 3) {
          flush();
          continue;
        }
        const x = f.cx + f.ux * t - nxs * (hd + 1.5);
        const z = f.cz + f.uz * t - nzs * (hd + 1.5);
        if (this.clearance(x, z) < 2.5) {
          flush();
          continue;
        }
        pts.push({ x, z });
      }
      flush();
      // Round bales on mown or harvested fields.
      if ((this.biome.season === 'summer' || this.biome.season === 'autumn') && f.kind !== 2 && rng() < 0.7) {
        const nb = 3 + Math.floor(rng() * 7);
        for (let k = 0; k < nb; k++) {
          const t = (rng() * 2 - 1) * hl * 0.85;
          const u = (rng() * 2 - 1) * hd * 0.8;
          const x = f.cx + f.ux * t + nxs * u;
          const z = f.cz + f.uz * t + nzs * u;
          this.props.push({ kind: 'roundBale', x, z, rot: rng() * 6.28, seed: Math.floor(rng() * 1e6) });
          this.addObstacle({ x, z, r: 0.75, kind: 'bale', scale: 1 });
        }
      }
      // A farmstead at the far corner of some fields.
      if (rng() < 0.5) {
        const t = (rng() < 0.5 ? -1 : 1) * (hl + 14);
        const fx = f.cx + f.ux * t + nxs * (rng() * hd * 0.6 - hd * 0.5);
        const fz = f.cz + f.uz * t + nzs * (rng() * hd * 0.6 - hd * 0.5);
        if (this.clearance(fx, fz) > 14 && !this.fieldAt(fx, fz) && this.dryAt(fx, fz)) {
          const rot = Math.atan2(f.ux, f.uz) + (rng() < 0.5 ? 0 : Math.PI / 2);
          const ca = Math.cos(rot);
          const sa = Math.sin(rot);
          const at = (lx: number, lz: number) => ({ x: fx + ca * lx + sa * lz, z: fz - sa * lx + ca * lz });
          this.addBuilding({ kind: 'house', ...at(0, 0), rot, w: 9, d: 7, h: 4.6, seed: Math.floor(rng() * 1e6) });
          this.addBuilding({ kind: 'barn', ...at(15, 2), rot, w: 11, d: 16, h: 5.5, seed: Math.floor(rng() * 1e6) });
          if (rng() < 0.6) this.addBuilding({ kind: 'silo', ...at(24, -4), rot: 0, w: 4, d: 4, h: 11, seed: Math.floor(rng() * 1e6) });
          if (rng() < 0.5) this.addBuilding({ kind: 'shed', ...at(-9, 6), rot, w: 5, d: 4, h: 2.6, seed: Math.floor(rng() * 1e6) });
        }
      }
      void n;
    }
  }

  private dryAt(x: number, z: number): boolean {
    return this.waterLevel === null || this.groundAt(x, z) > this.waterLevel + 0.6;
  }

  private fieldClear(f: Field): boolean {
    const nxs = -f.uz;
    const nzs = f.ux;
    for (let a = -1; a <= 1; a += 0.5)
      for (let c = -1; c <= 1; c += 0.5) {
        const x = f.cx + f.ux * f.hl * a + nxs * f.hd * c;
        const z = f.cz + f.uz * f.hl * a + nzs * f.hd * c;
        if (this.clearance(x, z) < 3.5) return false;
        if (this.fieldAt(x, z) || !this.dryAt(x, z)) return false;
        if (this.bridges.some((br) => (x - br.cx) ** 2 + (z - br.cz) ** 2 < 60 * 60)) return false;
      }
    return true;
  }

  private addField(f: Field): void {
    this.fields.push(f);
    const r = Math.hypot(f.hl, f.hd) + 24; // covers the margins asked of fieldAt
    for (let i = Math.floor((f.cx - r) / 100); i <= Math.floor((f.cx + r) / 100); i++)
      for (let j = Math.floor((f.cz - r) / 100); j <= Math.floor((f.cz + r) / 100); j++) {
        const k = this.obsKey(i, j);
        let l = this.fieldGrid.get(k);
        if (!l) this.fieldGrid.set(k, (l = []));
        l.push(f);
      }
  }

  /** The field at (x, z), if any (`margin` ≤ 16 m widens them). */
  fieldAt(x: number, z: number, margin = 0): Field | null {
    if (!this.fields.length) return null;
    const l = this.fieldGrid.get(this.obsKey(Math.floor(x / 100), Math.floor(z / 100)));
    if (!l) return null;
    for (const f of l) {
      const ex = x - f.cx;
      const ez = z - f.cz;
      if (Math.abs(ex * f.ux + ez * f.uz) <= f.hl + margin && Math.abs(-ex * f.uz + ez * f.ux) <= f.hd + margin) return f;
    }
    return null;
  }

  // ---------------------------------------------------------------- barriers
  private addRail(r: Rail, radius: number): void {
    this.rails.push(r);
    const step = Math.max(0.6, radius * 1.6);
    for (let k = 0; k < r.pts.length - 1; k++) {
      const a = r.pts[k];
      const b = r.pts[k + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(1, Math.round(len / step));
      for (let m = 0; m < n; m++) {
        const t = m / n;
        this.addObstacle({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, r: radius, kind: r.kind === 'hedge' ? 'hedge' : 'wall', scale: 1 });
      }
    }
  }

  /** Runs a barrier along the road from i0 to i1 at `off` m beyond the edge. */
  private railAlong(kind: Rail['kind'], i0: number, i1: number, side: number, off: number, radius: number): void {
    let pts: { x: number; z: number }[] = [];
    const flush = () => {
      if (pts.length > 1) this.addRail({ kind, pts }, radius);
      pts = [];
    };
    const step = kind === 'armco' || kind === 'parapet' ? 2 : 3;
    for (let i = Math.max(1, i0); i <= Math.min(this.length - 2, i1); i += step) {
      const p = this.sideOf(i, side, this.hw[i] + off);
      // Stop where another part of the road (or a building) is too close.
      if (this.distanceToRoad(p.x, p.z) < this.hw[i] + off - 0.7 || this.blockedByStructure(p.x, p.z) || this.inTownIdx(i) || this.nearBridge(i, kind)) {
        flush();
        continue;
      }
      pts.push(p);
    }
    flush();
  }

  private nearBridge(i: number, kind: Rail['kind']): boolean {
    return kind !== 'parapet' && this.bridges.some((br) => Math.abs(br.i - i) < br.half + 10);
  }

  private placeRails(rng: () => number): void {
    const b = this.biome;
    const barrier = this.spec.barrier ?? b.barrier;
    const lo = this.startIndex + 40;
    const hi = this.finishIndex - 20;
    // Bridge parapets.
    for (const br of this.bridges) {
      for (const side of [-1, 1]) {
        const pts: { x: number; z: number }[] = [];
        for (let t = -br.half - 1; t <= br.half + 1; t += 1.5) pts.push(bridgePoint(br, t, side * (br.deck + 0.25)));
        this.addRail({ kind: 'parapet', pts }, 0.25);
      }
    }
    if (this.spec.legacy && barrier !== 'armco') return;
    // Guard rails on the outside of corners with a drop (and some others).
    if (barrier === 'armco' || barrier === 'mixed') {
      for (const nt of this.notes) {
        if (nt.kind || nt.severity > 4 || nt.index < lo || nt.index > hi) continue;
        const outside = -nt.dir;
        const mid = nt.index + (nt.length >> 1);
        const p = this.sideOf(mid, outside, this.hw[mid] + 9);
        const drop = this.ys[mid] - this.groundAt(p.x, p.z);
        if (drop > 1.5 || rng() < 0.3) this.railAlong('armco', nt.index - 15, nt.index + nt.length + 15, outside, 1.5, 0.3);
      }
    }
    // Long dry-stone walls (moorland) and roadside fences.
    if (barrier === 'wall' || barrier === 'fence' || barrier === 'mixed') {
      for (let i = lo; i < hi; ) {
        const len = 60 + Math.floor(rng() * 160);
        for (const side of [-1, 1]) {
          if (rng() < (barrier === 'wall' ? 0.55 : 0.22)) {
            const kind: Rail['kind'] = barrier === 'wall' || (barrier === 'mixed' && rng() < 0.5) ? 'wall' : 'fence';
            this.railAlong(kind, i, i + len, side, 2.6 + rng() * 2.5, kind === 'wall' ? 0.4 : 0.22);
          }
        }
        i += len + 20 + Math.floor(rng() * 120);
      }
    }
  }

  // ---------------------------------------------------------------- puddles
  private placePuddles(rng: () => number): void {
    const b = this.biome;
    const wet = Math.max(b.wet ?? 0, b.damp ?? 0);
    if (b.roadKind === 'snow' && !(b.ice && b.ice.amount > 0)) return;
    const k = this.spec.puddles * (wet < 0.15 ? 0 : wet);
    if (k <= 0) return;
    const count = Math.round((this.length / 45) * k);
    for (let c = 0, tries = 0; c < count && tries < count * 4; tries++) {
      // Water collects in the dips.
      let i = Math.floor(this.startIndex + 40 + rng() * (this.finishIndex - this.startIndex - 60));
      for (let s = 0; s < 6; s++) {
        const j = i + (this.ys[i + 3] < this.ys[i - 3] ? 3 : -3);
        if (j < 4 || j > this.length - 5 || this.ys[j] >= this.ys[i]) break;
        i = j;
      }
      if (this.inTownIdx(i) || this.bridges.some((br) => Math.abs(br.i - i) < br.half + 3)) continue;
      const hw = this.hw[i];
      const lat = (rng() * 2 - 1) * Math.max(0.3, hw - 1.2);
      const p = this.sideOf(i, 1, lat);
      const r = 0.7 + rng() * 1.5;
      const pd: Puddle = { x: p.x, z: p.z, r, rot: Math.atan2(this.dxs[i], this.dzs[i]) + (rng() - 0.5) * 0.6 };
      this.puddles.push(pd);
      const key = this.obsKey(Math.floor(p.x / 10), Math.floor(p.z / 10));
      let l = this.puddleGrid.get(key);
      if (!l) this.puddleGrid.set(key, (l = []));
      l.push(pd);
      c++;
    }
  }

  puddleAt(x: number, z: number): boolean {
    const ci = Math.floor(x / 10);
    const cj = Math.floor(z / 10);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const l = this.puddleGrid.get(this.obsKey(ci + i, cj + j));
        if (!l) continue;
        for (const p of l) {
          // Puddles are ellipses, 1.6x longer along the road.
          const ex = x - p.x;
          const ez = z - p.z;
          const a = ex * Math.sin(p.rot) + ez * Math.cos(p.rot);
          const c = ex * Math.cos(p.rot) - ez * Math.sin(p.rot);
          if ((a / (p.r * 1.6)) ** 2 + (c / p.r) ** 2 < 1) return true;
        }
      }
    return false;
  }

  // ---------------------------------------------------------------- obstacles
  private placeObstacles(): void {
    const rng = mulberry32(this.biome.seed * 7 + 3);
    const b = this.biome;
    const spacing = 10 / Math.max(0.05, b.treeDensity);
    const open = (x: number, z: number) => !this.cleared(x, z, 36);
    scatterRoadside(rng, b.seed, spacing, 0, this.length, (s, side, beyond) => {
      const i = clamp(Math.floor(s), 0, this.length - 1);
      const off = this.hw[i] + beyond;
      const x = this.xs[i] - this.dzs[i] * side * off + (rng() - 0.5) * 3;
      const z = this.zs[i] + this.dxs[i] * side * off + (rng() - 0.5) * 3;
      if (this.clearance(x, z) < 4) return;
      if (!this.freeSpot(x, z, 1.8) || !open(x, z)) return;
      const isRock = rng() < (b.id === 'desert' ? 0.55 : b.id === 'moor' ? 0.4 : 0.12);
      const scale = 0.6 + rng() * 0.95;
      this.addObstacle({ x, z, r: isRock ? 1.1 * scale : 0.35 * scale, kind: isRock ? 'rock' : 'tree', scale });
    });
    // Background scenery (no collision importance, but registered anyway).
    for (let k = 0; k < 900 * b.treeDensity; k++) {
      const i = Math.floor(rng() * this.length);
      const side = rng() < 0.5 ? -1 : 1;
      const off = 40 + rng() * 140;
      const x = this.xs[i] - this.dzs[i] * side * off;
      const z = this.zs[i] + this.dxs[i] * side * off;
      if (this.distanceToRoad(x, z) < 30) continue;
      if (!this.freeSpot(x, z, 2) || !open(x, z)) continue;
      const scale = 0.8 + rng() * 1.0;
      const isRock = rng() < (b.id === 'desert' ? 0.5 : b.id === 'moor' ? 0.35 : 0.08);
      this.addObstacle({ x, z, r: isRock ? 1.1 * scale : 0.35 * scale, kind: isRock ? 'rock' : 'tree', scale });
    }
  }

  /** Dry land with nothing else standing within `r`. */
  freeSpot(x: number, z: number, r: number): boolean {
    if (this.waterLevel !== null && this.heightAt(x, z) < this.waterLevel + 0.4) return false;
    for (const o of this.obstaclesNear(x, z, this.tmpObs)) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (r + o.r) ** 2) return false;
    for (const br of this.bridges) if ((x - br.cx) ** 2 + (z - br.cz) ** 2 < (br.half + 3) ** 2) return false;
    return true;
  }
  private tmpObs: Obstacle[] = [];

  private addObstacle(o: Obstacle): void {
    this.obstacles.push(o);
    const k = this.obsKey(Math.floor(o.x / 10), Math.floor(o.z / 10));
    let l = this.obsGrid.get(k);
    if (!l) this.obsGrid.set(k, (l = []));
    l.push(o);
  }

  private obsKey(i: number, j: number): number {
    return (i + 5000) * 10000 + (j + 5000);
  }

  obstaclesNear(x: number, z: number, out: Obstacle[]): Obstacle[] {
    out.length = 0;
    const ci = Math.floor(x / 10);
    const cj = Math.floor(z / 10);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const l = this.obsGrid.get(this.obsKey(ci + i, cj + j));
        if (l) for (const o of l) out.push(o);
      }
    return out;
  }
}
