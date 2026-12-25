// Stage data: a procedurally generated point-to-point road (arcs + straights),
// a heightfield with the road carved into it, surfaces, and everything along
// it: villages, farms and fields, walls, fences and guard rails, bridges over
// ravines, jumps, puddles and roadside obstacles.
// Physics and rendering both read from the same heightfield, so what you see is
// what the wheels hit.
//
// A stage is fully described by a TrackSpec (seed + a handful of numbers), so
// any seed gives a repeatable stage: see tracks.ts.

import { River } from './river';
import { cloudDensity, cloudSurface, layerOver, looseOver } from './cloud';
import type { CloudLayer } from './cloud';
import type { Follow } from './river';
import type { Barrier, Biome, PaceShape, Season, Surface } from './biomes';
import { eastAsian } from './biomes';
import { END_CLEAR, Massif, SHELF_STEP, STAGE_SWELL, Shelf, leanAcross, shelfBlend, shelfDrop, shelfShare, shelfTilt, TUNNEL_EVEN, evenStretch, evenTunnel, boxBlur, capGrade, gradeEase, coastRise, fitSwell, levelStart, openVerge, ratedLand, ratedProfile, rhythm, softenCrests, swellAt, type RoadFeature } from './relief';
import { Coast, SEA_LEVEL, SHORE_KEEP } from './coast';
import type { CoastSpec } from './coast';
import { sealed, CREEK_CLEAR, FORD_WATER, HILL_TAIL, SURF_WATER, TUNNEL_CUT, TUNNEL_VAULT, TUNNEL_WALL, creekBanks, creekDepth, creekGround, hillAt, inCreek, landmarkClear, legHeight, makeCreek, makeTunnelHill, makeArchRidge, deckSurface, roadSurface } from './features';
import type { CoveredSpan, Ford, HillGround, Landmark, DeckKind, RoadKind, Span, SurfaceChange, Switchbacks, TunnelHill } from './features';
import { densityAt, denseHook, districtAt, stageFullness } from './districts';
import { FabricIndex, layFabric } from './fabric';
import { byStreets, hitsStreet, planFronts, planKerbs, planMouthKerbs } from './kerbRuns';
import { byShed, clearPoles, floorSets, planStreets, townFloors, townKeeps, FLOOR_KEEP } from './townGround';
import { CROWD_GROUND, crowdStand, evenGround, inObstacleBox, SIGN_GROUND, TAPE_GROUND, type GroundRule, LOST_BELOW } from './roadside';
import { kitColliders } from './townKit';
import type { Fabric, Plot } from './fabric';
import { emptyYards, gateCalls, gutterDip, inShell, markGutters, markSpills, onSpill, oilSurface, onRails, pickStructures, planYards, railBump, roofOver, shapeYards, yardClear, yardColliders, yardHalf, yardNotes, yardsEmpty, type YardPlan } from './yards';
import type { Fullness } from './districts';
import { onsenTowns, FLOOR_WIDE, creekCovers, creekFront, creekHeightAt, creekKeeps, creekNear, creekRuns, creekWater, pavedAt, planCreeks, streamBlocks, streamFloors, streamSetback, streamTurnBack, type StreamHost } from './nipponStream';
import { isOld } from './nipponOld';
import { VALLEY_HILLS, Valley } from './valley';
import { FineGround } from './stonePaving';
import { levelStone, stoneGround, stoneMeshY, stoneWeights, stoneWidths } from './stoneStreet';
import { clamp, fbm, lerp, mulberry32, smoothstep, stream, valueNoise } from './noise';
import { easeFromStart, easeToGantry, ragAt, roadHalfAt, scatterRoadside } from './scenery';
import type { TimeOfDay, Weather } from './weather';
import { pisteDistOf, planSki } from './ski';
import { HILL_LEVELS, TWIST_LEVELS, climbingPerKm, turningPerKm, twistLevelFor } from './levels';
import type { Levels } from './levels';
import { RoadPlanner, bankProfile, wearAt } from './roadgen';
import type { Piece, PlannedCorner, PlannedEvent } from './roadgen';
import { asianSolids } from './asian';
import { MudField, mudLandOf, mudSurface, mudWetness, placeMud } from './mud';
import { deckBank, layRoute, rampShare } from './cityRoute';
import type { CityRoute } from './cityRoute';
import { cityBox, cityLevel, cityShare, landUnder, planCity, stairRuns } from './cityBlocks';
import { cameraClear, planKit } from './cityKit';
import type { CityPlan } from './cityBlocks';
import { Elevated, PARAPET_IN, RoadWalls, UNDER } from './expressway';
import type { DeckLayer } from './expressway';
import { OPEN, SITE_KINDS, spareKind, boundsOf, fromSite, layOn, outside, overAt, placeSite, planSite, scheduleSites, settleSite, shiftSite, siteAt, toLocal, toWorldAt } from './sites';
import type { SiteOptions, SitePlan, SiteRect, SiteSchedule } from './sites';
import { postColliders, siteColliders } from './siteSolids';
import { spansOf } from './worksSpans';
import type { SiteKind } from './siteTypes';
import { beltColliders } from './sitePitMesh';
import { WorksCut } from './worksCut';
import { FloorSurfaces } from './worksFloors';
import { softened } from './worksGround';
import type { Cliff, SoftLand } from './worksGround';
import { HARBOR } from './worksHarborKinds';
import { HarborWater } from './worksHarborWater';
import { INLAND, inlandRun, shoreRun } from './worksHarborSite';
import type { ShoreRun } from './worksHarborSite';
import { planWorks } from './worksPlan';
import type { Works } from './worksPlan';
import { SampleIndex } from './worksProgress';
import { placeSurfaces } from './industrySurfaces';
import { dressService, endsHeight, junctionHeights, onJunctionOf, padWeight } from './ends';

export const ROAD_HALF = 3.7;
/** What marks the end of a sector: a gantry over the road, or a pair of boards beside it. */
export type SplitMark = 'gantry' | 'boards';
/** How readily each landscape shows bare rock (0..1). */
export const ROCKINESS: Record<string, number> = { alpine: 1, desert: 0.9, moor: 0.85, coast: 0.7, lakes: 0.6, forest: 0.45, beach: 0.35, farmland: 0.25 };
const CELL = 2.5;
const STAMP_RADIUS = 42;
/** The straight the finish stands on, 50 m along it (and 15 m on past it). */
const RUN_OUT = 65;
/** Road on past it to the stop control, and out to the road it meets. */
const BEYOND = 190;
/** Height of the upper leg above the lower where the road crosses itself. */
const CROSS_CLEAR = 7;
/** Horizontal metres per metre of rise of the banks under an overpass. */
const UNDER_BANK = 1.1;
/** How near a rated road may run to itself: `beside` metres within `recent`
 *  samples of road (a hairpin's legs), `apart` metres from anything older.
 *  Steeper levels keep further apart, or the banks between would be cliffs. */
export function ratedSpacing(hills: number): { beside: number; recent: number; apart: number } {
  return hills >= 5 ? { beside: 20, recent: 220, apart: 70 } : hills === 4 ? { beside: 18, recent: 260, apart: 62 } : { beside: 15, recent: 340, apart: 48 };
}
const HILL: HillGround = { rise: 0, base: 0, w: 0, out: 0 };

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
  /** 0 = gentle rolling, 1 = steep mountain road with crests (set from the
   *  elevation level; a seed's own roll above 1 asks for the top level). */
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
  /** River size under the bridges, 0 (streams) .. 1 (wide, long bridges); random if unset. */
  river?: number;
  jumps: number;
  /** 0..1: puddles (more when the ground is wet). */
  puddles: number;
  /** 0..1: depth of the roadside ditches. */
  ditch: number;
  barrier?: Barrier;
  /** A road along the sea. */
  coast?: CoastSpec;
  /** Changes of surface along the way (ignored where snow covers the road). */
  surfaces?: SurfaceChange[];
  /** Streams to splash through. */
  fords?: number;
  tunnels?: number;
  /** Natural rock arches over the road. */
  arches?: number;
  /** Long bridges over broad valleys (up to 500 m). */
  viaducts?: number;
  /** Where a stack of switchback hairpins starts (0..1). */
  switchbacks?: number;
  /** Era 2: the switchbacks are a touge ladder (allowed on less steep, less twisty levels). */
  ladder?: boolean;
  /** Roman aqueducts striding across a valley (perhaps over the road). */
  aqueducts?: number;
  /** A walled town on top of a hill in the distance. */
  hilltop?: boolean;
  /** A ski run and its chairlift, crossing the road (snowy stages only). */
  ski?: number;
  /** A summit at the finish: a cross, a chapel and a radio mast. */
  summit?: boolean;
  /** Era-2 landscapes: how full the stage is along its length (districts.ts). */
  pace?: PaceShape;
  /** Loops that bring the road back over itself on a bridge (0 or 1). */
  crossings?: number;
  /** Twistiness, elevation and hairpin width: builds a rated road (levels.ts).
   *  Unset builds the road as it was before levels. */
  levels?: Levels;
  /** Driven the other way: built as usual, then run from its far end back
   *  (a summit-to-shore descent from a shore-to-summit climb). */
  reverse?: boolean;
  /** A road laid by hand through a level city, perhaps up on a deck (cityRoute.ts): takes the
   *  place of the road planner and of everything it places. */
  route?: CityRoute;
  /** Industrial lands: about this share (0..1) of the stage runs through hand-made sites (sites.ts).
   *  Unset or 0: none, the road as the planner lays it. */
  sites?: number;
  /** These works, in this order, instead of ones picked by the seed. */
  works?: SiteKind[];
  /** Fixed conditions (championships); otherwise the menu decides. */
  time?: TimeOfDay;
  weather?: Weather;
}

/** Top of each kind of barrier above the ground it stands on, as drawn (m). */
export const RAIL_TOP: Record<'fence' | 'wall' | 'armco' | 'hedge' | 'parapet', number> = {
  armco: 0.8,
  fence: 1.05,
  wall: 1.05,
  hedge: 1.8,
  parapet: 1.0,
};

export interface Obstacle {
  x: number;
  z: number;
  r: number;
  kind: 'tree' | 'rock' | 'bale' | 'person' | 'house' | 'wall' | 'post' | 'hedge';
  scale: number;
  /** Which tree, where it matters (an avenue of cypresses). */
  sp?: string;
  /** Height of its top above the ground, where the kind's default won't do. */
  h?: number;
  /** Its top as a height in the world (piers under a deck: the car drives over them). */
  y1?: number;
  /** Its underside, where it stands up on a deck: the car can drive under it. */
  y0?: number;
  /** One post of a barrier running this way (unit x, z): the car slides along
   *  the barrier as one smooth face, not from post to post. */
  tx?: number;
  tz?: number;
  /** Booms like a hollow drum when the car hits it (era-2 barrels): its loudness 0..1. */
  boom?: number;
  /** Rectangular footprint (buildings). The car collides with this instead of
   *  the circle; every circle of one building shares the same box. */
  box?: ObstacleBox;
  /** Soft (a bush): the car pushes through it, slowed and barely scratched,
   *  instead of stopping against it. Its reach and height, per unit of scale. */
  soft?: { reach: number; h: number };
  /** Knocked over instead of stopping the car (trail cacti): knock.ts tests
   *  and draws it, so the car's own obstacle test leaves it alone. */
  knock?: boolean;
  /** A low rock the car climbs over (trail rocks): its wheels and underbody
   *  ride on a dome this high (m above the ground at its centre) and this wide
   *  (radius, m); the car's obstacle test leaves it alone. `base` is the
   *  ground height at its centre and `gx`, `gz` the ground's slope across
   *  it (the dome sits on that slope), filled in by the car the first time. */
  climb?: { top: number; reach: number; base?: number; gx?: number; gz?: number };
}

/** A bush's soft reach and height per unit of scale (its card is 2.6 x 1.7 m). */
export const SHRUB_SOFT = { reach: 1, h: 1.7 };

/** An oriented rectangle on the ground: centre, unit x axis, half extents along x and z. */
export interface ObstacleBox {
  cx: number;
  cz: number;
  ux: number;
  uz: number;
  hw: number;
  hd: number;
}

/** Non-physical (or simple) trackside dressing placed by the stage. */
export interface Prop {
  kind: 'chevron' | 'bale' | 'spectator' | 'tapePost' | 'board' | 'lamp' | 'roundBale' | 'block' | 'sign' | 'umbrella' | 'tires';
  x: number;
  z: number;
  rot: number; // yaw: the prop's +z faces this heading
  /** Its foot, where it stands up on a deck (else the ground's height there). */
  y?: number;
  dir?: -1 | 1; // chevrons: arrow direction
  seed: number;
}

export interface Building {
  kind: 'house' | 'barn' | 'silo' | 'church' | 'shed' | 'stall';
  x: number;
  z: number;
  rot: number; // yaw of the building's +z (its front)
  w: number; // along x (local)
  d: number; // along z (local)
  h: number; // wall height
  seed: number;
}

/** A barrier line (polyline on the ground). */
/** Something spanning the road from (x0, z0) to (x1, z1). */
export interface Decor {
  kind: 'gate' | 'lanterns';
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  seed: number;
}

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
  kind: number; // 0 crop rows, 1 second crop, 2 pasture, 3 vineyard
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
  floor: number; // river bed height at the crossing
  /** The river it crosses (none for an overpass). */
  river?: River;
  /** Overpass: the sample of the stage road passing under it. */
  over?: number;
  /** Where its piers stand (metres from the middle), if not evenly spaced. */
  piers?: number[];
  /** What the deck is paved with, and how it drives today. */
  paved: DeckKind;
  surface: Surface;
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

/** The public road a stage starts from or ends at: a T-junction with the
 *  stage road at sample `end`, running from -a to +b along (ux, uz). */
export interface Junction {
  x: number;
  z: number;
  ux: number;
  uz: number;
  a: number;
  b: number;
  /** Height every metre from -a. */
  ys: Float32Array;
  hw: number;
  end: number;
}

/** A levelled, gravelled rectangle beside the road (service park, stop control). */
export interface Pad {
  cx: number;
  cz: number;
  /** Unit vector along its long side (the road's direction). */
  ux: number;
  uz: number;
  hl: number;
  hd: number;
  y: number;
  /** Yaw facing the road it lies beside. */
  face: number;
  kind: 'service' | 'stop';
}

/** A Roman aqueduct: a straight line of arches from A along (ux, uz). */
export interface Aqueduct {
  ax: number;
  az: number;
  ux: number;
  uz: number;
  len: number;
  /** Height of the top of its channel. */
  top: number;
  /** Where its piers stand, metres from A. */
  piers: number[];
  seed: number;
}

/** A ski run down a slope and across the road, with its chairlift. */
export interface SkiRun {
  /** Centre line of the run, from the top down. */
  pts: { x: number; z: number }[];
  half: number;
  /** Chairlift: bottom and top station, and its pylons (straight between them). */
  lift: { x0: number; z0: number; x1: number; z1: number; pylons: { x: number; z: number }[] };
  /** Road sample where the run crosses. */
  cross: number;
  box: [number, number, number, number];
  /** Orange safety nets along the road either side of the crossing. */
  nets: { x: number; z: number }[][];
  /** Slatted snow fences along the edges, in runs. */
  fences: { x: number; z: number }[][];
  /** Snow cannons on poles beside the run, facing across it. */
  cannons: { x: number; z: number; rot: number }[];
  /** A piste basher parked by the top of the run. */
  groomer: { x: number; z: number; rot: number } | null;
}

/** Dressing of the start and finish areas. */
export interface EndProp {
  kind: 'tent' | 'van' | 'car' | 'flag' | 'stop' | 'sign' | 'giveway';
  x: number;
  z: number;
  /** Yaw of the thing's front (+z). */
  rot: number;
  seed: number;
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
  kind?: 'jump' | 'crest' | 'bridge' | 'village' | 'narrows' | 'ford' | 'tunnel' | 'ski' | 'hall' | 'rails' | 'ramp' | 'torii' | 'shed' | 'gate' | 'quay' | 'onsen' | RoadKind;
  /** Extra call after a corner, e.g. "DON'T CUT". */
  extra?: string;
  /** A corner that tightens: the severity it starts at ("4 TIGHTENS 2"). */
  entry?: number;
  shape?: 'tightens' | 'opens' | 'square' | 'hairpin' | 'acute';
  /** For a hairpin: open or tight (unset: regular). */
  bend?: 'open' | 'tight';
  /** Turns through a long way. */
  long?: boolean;
  /** Over a crest into it. */
  crest?: boolean;
  /** The next corner follows straight away. */
  into?: boolean;
  /** Part of a signature moment (crowds gather). */
  moment?: boolean;
  /** Planned by the road layout: a jump to build here, or a crest of this height. */
  planned?: boolean;
  bump?: number;
}

/**
 * A rise just before the corners the plan marked "over crest", so their entry
 * is blind; on flatter roads a gentle one. `skip` keeps some stretches level.
 */
export function crestsBeforeCorners(ys: number[], notes: PaceNote[], hills: number, seed: number, skip: (i: number) => boolean, offset = 0): void {
  for (const nt of notes) {
    if (nt.bump && nt.kind === 'crest') {
      // A crest of a run of them: symmetric, the car going light over the top.
      const c = nt.index + 10 - offset;
      if (c < 40 || c >= ys.length - 40) continue;
      const W = 24;
      for (let k = -W; k <= W; k++) ys[c + k] += nt.bump * 0.5 * (1 + Math.cos((Math.PI * k) / W));
      continue;
    }
    if (!nt.crest) continue;
    const c = nt.index - 10 - offset;
    if (c < 40 || c >= ys.length - 40) continue;
    if (skip(nt.index)) {
      nt.crest = false;
      continue;
    }
    const r = mulberry32((seed ^ Math.imul(nt.index, 0x9e3779b1)) >>> 0);
    const hgt = (0.9 + r() * 0.8) * lerp(0.8, 1.5, clamp(hills, 0, 1.2));
    const W = 26 + Math.round(r() * 10);
    for (let k = -W; k <= W; k++) {
      const i = c + k;
      if (i < 0 || i >= ys.length) continue;
      // Steeper on the way up, falling away beyond, into the corner.
      const u = k < 0 ? k / W : k / (W * 0.75);
      ys[i] += Math.abs(u) >= 1 ? 0 : hgt * 0.5 * (1 + Math.cos(Math.PI * u));
    }
  }
}

/** Whether a call rules out putting a blind crest or a dip beside it: a corner
 *  too sharp to be arrived at blind, or a crest or jump already there. */
export function unseen(n: PaceNote): boolean {
  if (n.crest || n.bump || n.kind === 'jump') return true;
  return !n.kind && (n.severity <= 2 || n.shape === 'hairpin' || n.shape === 'acute' || n.shape === 'square');
}

/** The pace note for a planned corner of a piece starting at sample `start`. */
export function cornerNote(start: number, c: PlannedCorner): PaceNote {
  const n: PaceNote = { index: start + c.at, dir: -c.dir as -1 | 1, severity: c.severity, length: c.length };
  if (c.entry) n.entry = c.entry;
  if (c.shape && c.shape !== 'double') n.shape = c.shape;
  if (c.bend) n.bend = c.bend;
  if (c.long) n.long = true;
  if (c.crest) n.crest = true;
  if (c.into) n.into = true;
  if (c.moment) n.moment = true;
  if (c.call) n.extra = c.call;
  return n;
}

/** Ends a planned piece of road at its first straight spot from `at` on (a site or the finish is due there). */
function cutPiece(p: Piece, at: number): void {
  let k = Math.max(20, Math.round(at));
  for (const c of p.corners) if (k > c.at - 6 && k < c.at + c.length + 6) k = c.at + c.length + 6;
  while (k < p.curv.length && Math.abs(p.curv[k]) > 1e-4) k++;
  if (k >= p.curv.length) return;
  p.curv.length = k;
  p.corners = p.corners.filter((c) => c.at < k);
  p.events = p.events.filter((e) => e.at < k - 70);
}

/** The pace notes for a piece's planned jumps and crests. */
export function eventNotes(start: number, events: PlannedEvent[]): PaceNote[] {
  return events.map((e) =>
    e.kind === 'jump'
      ? { index: start + e.at - 14, dir: 1, severity: 0, length: 20, kind: 'jump', planned: true }
      : { index: start + e.at - 10, dir: 1, severity: 0, length: 20, kind: 'crest', bump: e.h ?? 1.5, extra: e.call },
  );
}

export interface SurfaceSample {
  surface: Surface;
  onRoad: boolean;
  dist: number;
  /** Depth of water standing over it (fords), if any. */
  depth?: number;
  /** Depth of mud there (mud.ts), if any. */
  mud?: number;
}

/** What the car, camera and game loop need from a road: the fixed Stage and
 *  the streamed endless track both provide it. Indices are centreline samples
 *  (1 m apart). */
export interface Track {
  readonly biome: Biome;
  /** Old-town: the onsen street's creek, where there is one (nipponStream.ts). */
  creekHost?: StreamHost | null;
  /** Solid sides, and the parts up on a deck (expressway.ts): route stages, and sites (sites.ts). */
  walls?: RoadWalls | null;
  decks?: DeckLayer | null;
  /** Hand-made industrial sites the road runs through (sites.ts). */
  sites?: SitePlan[];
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
  /** Dug below the water's level and kept dry (a quarry). */
  dryPit?(x: number, z: number): boolean;
  /** The sea beside the road, if any. */
  readonly coast?: Coast | null;
  fords?: Ford[];
  /** Rivers under the bridges. */
  rivers?: River[];
  tunnels?: Span[];
  /** Height of a tunnel roof over (x, z), if under one. */
  ceilingAt?(x: number, z: number): number;
  /** The sea of cloud over sample i (cloud lands), else null. */
  cloudAt?(i: number): CloudLayer | null;
  /** Stretches of road [from, to) left loose by a landslide (highland.ts). */
  loose?: [number, number][];
  /** Era-2 landscapes: how full the road is along it (districts.ts). */
  fullness?: Fullness | null;
  /** Era 2: halls, drift pads, rail crossings and raised yards (yards.ts). */
  yards?: YardPlan | null;
  /** Covered spans over the road besides tunnels: halls, torii rows, rock sheds. */
  spans?: CoveredSpan[];
  /** Pools of mud (mud.ts). */
  readonly mud?: MudField;
  /** Height of the body the next queries are for (NaN: the top surface).
   *  Where the road passes under itself it picks the deck or the road below. */
  level?: number;
  heightAt(x: number, z: number): number;
  /** Deck height if (x, z) is on a bridge deck, else NaN (left out where there are no bridges). */
  deckAt?(x: number, z: number, pad?: number): number;
  physicsHeightAt(x: number, z: number, bumpiness: number): number;
  normalAt(x: number, z: number, out: { x: number; y: number; z: number }): void;
  distanceToRoad(x: number, z: number): number;
  surfaceAt(x: number, z: number): SurfaceSample;
  nearestIndex(x: number, z: number): number;
  /** Road half width at sample i. */
  halfAt(i: number): number;
  obstaclesNear(x: number, z: number, out: Obstacle[]): Obstacle[];
  /** Adds the scattered bushes near (x, z) that only the car feels: kept apart,
   *  so nothing that places or dresses a stage sees them. */
  bushesNear?(x: number, z: number, out: Obstacle[]): void;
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
  if (b.swell) hgt += b.swell * swellAt(s, x, z);
  return hgt;
}

/** Distant landscape: base terrain plus mountain ranges that grow with the
 *  distance `out` beyond the playable area. */
/** Tower karst: steep limestone pillars with rounded tops, scattered over the land (height above it). */
export function karstAt(seed: number, x: number, z: number): number {
  const C = 150;
  const ci = Math.floor(x / C);
  const cj = Math.floor(z / C);
  let h = 0;
  for (let a = -1; a <= 1; a++)
    for (let c = -1; c <= 1; c++) {
      const r = mulberry32(((ci + a) * 73856093) ^ ((cj + c) * 19349663) ^ (seed * 83492791));
      if (r() > 0.78) continue;
      const px = (ci + a + 0.15 + r() * 0.7) * C;
      const pz = (cj + c + 0.15 + r() * 0.7) * C;
      const R = 26 + r() * 42;
      const H = 55 + r() * 120;
      const d = Math.hypot(x - px, z - pz) / (R * (1 + 0.12 * Math.sin(Math.atan2(z - pz, x - px) * 3 + r() * 6)));
      if (d >= 1.3) continue;
      // Sheer sides, a domed top and a little apron of scree at the foot.
      const top = d < 1 ? Math.pow(1 - d ** 5, 0.3) : 0;
      h = Math.max(h, H * Math.max(top, smoothstep(1.3, 0.95, d) * 0.1));
    }
  return h;
}

export function farHeightFor(b: Biome, x: number, z: number, out: number, base = terrainRawFor(b, x, z)): number {
  let h = base;
  // Karst towers start nearer than the mountains do.
  if (b.karst) h += karstAt(b.seed, x, z) * smoothstep(0, 220, out);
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

/** The distant landscape over `base`: mountains only rise well inland. */
export function farLandFor(b: Biome, x: number, z: number, out: number, base: number, coast: Coast | null): number {
  const h = farHeightFor(b, x, z, out, base);
  return coast ? base + (h - base) * smoothstep(90, 420, coast.inland(x, z)) : h;
}

/** Icy patch on the road here? (`amount` 0 = none) */
export function iceAtFor(seed: number, amount: number, x: number, z: number): boolean {
  if (amount <= 0) return false;
  return fbm(x / 9, z / 9, seed + 99, 2) > 0.45 - amount * 0.9;
}

export const TOWN_SURFACE: Surface = { name: 'tarmac', grip: 1.0, rolling: 0.012, slipPeak: 0.14, falloff: 0.78, bumpiness: 0.008 };

/** Room beside the way through a works that the camera cares about (m), and over how far it narrows and widens. */
const SITE_ROOM = 13;
const ROOM_EASE = 7;
/** How far past the length asked for the last hand-made site may carry a stage (m). */
const SITE_LATE = 330;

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
  /** Cross-fall of the road per sample: rise per metre toward the side `ex * dz - ez * dx` > 0. */
  bank!: Float32Array;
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
  /** Gateways and lantern strings over a village street (East Asian towns). */
  decor: Decor[] = [];
  rails: Rail[] = [];
  fields: Field[] = [];
  bridges: Bridge[] = [];
  rivers: River[] = [];
  puddles: Puddle[] = [];
  /** Pools of mud on and beside the road (mud.ts). */
  readonly mud = new MudField();
  /** Village stretch of the road [from, to], or null. */
  town: [number, number] | null = null;
  /** Where the road was laid out as a village street. */
  private plannedTown: [number, number] | null = null;
  /** Breathers: easy open stretches [from, to] where the forest stands back. */
  calm: [number, number][] = [];
  jumpAt: number[] = [];
  /** Tape lines (pairs of world points) in front of spectator areas. */
  tapes: [number, number, number, number][] = [];
  waterLevel: number | null = null;
  private obsGrid = new Map<number, Obstacle[]>();
  /** Colliders for the scenery the mesh builder scatters (background forest, scrub, palms). */
  private sceneryGrid = new Map<number, Obstacle[]>();
  private bushGrid = new Map<number, Obstacle[]>();
  private fieldGrid = new Map<number, Field[]>();
  private puddleGrid = new Map<number, Puddle[]>();
  private ramp: { x: number; z: number; ux: number; uz: number; len: number } | null = null;
  private roughRoad: Surface;
  private puddleSurf: Surface;
  private townSurf: Surface;
  private apronSurf: Surface;
  /** The sea beside the road, if any. */
  readonly coast: Coast | null;
  /** Where the lighthouse stands. */
  lighthouse: { x: number; z: number } | null = null;
  fords: Ford[] = [];
  tunnels: Span[] = [];
  /** Halls, torii rows and rock sheds over the road (era 2; none yet). */
  spans: CoveredSpan[] = [];
  /** Era 2: halls, drift pads, rail crossings and raised yards (yards.ts). */
  yards: YardPlan | null = null;
  /** How full the stage is along its length (era-2 landscapes only). */
  fullness: Fullness | null = null;
  /** Road samples with a rock arch over them. */
  arches: number[] = [];
  switchbacks: Switchbacks | null = null;
  /** Where the road crosses itself: samples of the two legs, and which is on top. */
  crossings: { a: number; b: number; up: number; low: number }[] = [];
  landmarks: Landmark[] = [];
  aqueducts: Aqueduct[] = [];
  /** A walled town on a hilltop in the distance. */
  hilltop: { x: number; z: number; y: number; r: number; seed: number } | null = null;
  ski: SkiRun | null = null;
  /** The roads the stage starts from and ends at. */
  junctions: Junction[] = [];
  /** Service park before the start, stop control after the finish. */
  pads: Pad[] = [];
  get signSeed(): number {
    return this.spec.seed;
  }
  endProps: EndProp[] = [];
  /** Surface changes as road samples, in order; empty = the biome's road all the way. */
  paving: { from: number; kind: RoadKind }[] = [];
  private pavingSurf: Surface[] = [];

  startIndex = 25;
  finishIndex = 0;
  /** First sample of the run-out straight the finish line stands on. */
  private runOutAt = 0;
  checkpoints: number[] = [];
  /** What stands at each of them. */
  splitMarks: SplitMark[] = [];

  /** The twistiness, elevation and hairpin width the road is built to. */
  readonly levels: Levels;

  /** @param spec a rated stage (see withLevels in tracks.ts) */
  constructor(biome: Biome, spec: TrackSpec) {
    if (!spec.levels) throw new Error(`Stage ${spec.id} has no levels`);
    // By the harbor no stream, river or valley to cross: it would lie above the sea beside it.
    if (biome.family === 'industrial' && spec.coast) spec = { ...spec, bridges: 0, viaducts: 0, fords: 0 };
    if (spec.sites) {
      // (No river valley either: between two sites there is no room for one to pass.)
      spec = { ...spec, town: -1, crossings: 0, tunnels: 0, arches: 0, bridges: 0, viaducts: 0, fords: 0, aqueducts: 0, hilltop: false };
      delete spec.switchbacks;
      delete spec.ski;
    }
    this.spec = spec;
    const levels = (this.levels = spec.levels!);
    this.biome = { ...biome, seed: spec.seed, ...ratedLand(biome, levels.hills) };
    this.coast = spec.coast ? new Coast(spec.seed, spec.coast.side, spec.coast.cliffs) : null;
    if (this.coast) this.coast.isles = spec.coast?.isles ?? biome.isles ?? 0;
    // Shore to summit starts on a low coastal plain.
    if (this.coast && spec.coast?.until !== undefined) this.coast.plain = 260;
    const b = this.biome;
    this.roughRoad = { ...b.road, bumpiness: b.road.bumpiness * 2.6 + 0.015, grip: b.road.grip * 0.97, name: b.road.name + ' (broken)' };
    this.puddleSurf = { name: 'puddle', grip: b.road.grip * 0.72, rolling: 0.07, slipPeak: b.road.slipPeak, falloff: b.road.falloff * 0.95, bumpiness: 0.01 };
    if (b.ice && b.ice.amount > 0) this.puddleSurf = b.ice.surface; // frozen over
    this.townSurf = b.roadKind === 'snow' ? b.road : { ...TOWN_SURFACE, grip: TOWN_SURFACE.grip * ((b.wet ?? 0) > 0.5 ? 0.8 : 1) };
    this.apronSurf = b.roadKind === 'snow' ? b.road : roadSurface('gravel', b);

    if (spec.route) {
      this.buildRoute(spec.route);
      return;
    }
    // Era-2 lands: how full the road is, planned on the driven length the
    // road planner aims for (it starts 80 m in).
    this.fullness = stageFullness(b, spec.seed, spec.pace, 80, 80 + spec.length);
    this.layRatedRoad(levels);
    this.finishIndex = this.runOutAt + 50;
    this.fitRelief(levels);
    if (this.sites.length) {
      // (The land as it will climb: the works stand on that.)
      if (spec.climb) this.ramp = this.climbRamp();
      this.levelSites();
    }
    const span = this.finishIndex - this.startIndex;
    for (const f of [0.25, 0.5, 0.75]) {
      const m = this.splitSpot(Math.round(this.startIndex + span * f), Math.floor((span / 4) * 0.02));
      this.checkpoints.push(m.i);
      this.splitMarks.push(m.mark);
    }
    this.computeWidths();
    this.pickFeatures();
    this.clearStone();
    if (this.fullness) this.pickYards();
    this.pave();
    // A seaside village on a low coast gets a cove to sit in.
    if (this.coast && this.town && (spec.coast?.cliffs ?? 1) < 0.4) {
      const mid = (this.town[0] + this.town[1]) >> 1;
      this.coast.cove = { z: this.zs[mid], half: 150 };
    }
    this.callNarrows();
    if (spec.climb) this.ramp = this.climbRamp();
    this.computeRoadHeights();
    if (this.fullness) this.easeDense(this.fullness);
    this.levelStoneRoad();
    this.pickFords();
    this.evenTunnels();
    this.ys = capGrade(this.ys, levels.hills, gradeEase(this.biome.roadKind));
    if (this.sites.length) this.levelSiteRoad();
    // (After the grade cap: a loading ramp is short and steep.)
    if (this.yards) this.shapeYardRoad(this.yards);
    this.fitLandToRoad();
    if (this.sites.length) this.raiseSiteRoad();
    this.raiseMassif(levels.hills);
    if (this.stone && !this.coast) this.valley = new Valley(this, this.stone, spec.pace === 'onsen' ? VALLEY_HILLS : 0, spec.seed);
    this.makeBridges();
    this.makeOverpasses();
    this.shapeCreeks();
    this.layShelf();
    this.planEnds();
    this.computeBank();
    this.buildHeightfield();
    this.computeWater();
    this.layCloud();
    // Era-2 lands: plots, side streets, poles and connectors where the land is
    // built up, laid before anything else claims the ground beside the road.
    // Japan's rock sheds and footbridges want the ground as it has been made.
    if (this.fullness) this.placeStructures(this.fullness);
    if (this.fullness) this.layFabric();
    const rng = mulberry32(spec.seed * 31 + 11);
    if (this.town) this.buildTown(rng);
    if (spec.farms > 0) this.placeFarms(rng);
    this.placeRails(rng);
    this.placeSetPieces();
    this.placeProps();
    if (this.coast) this.placeSeaside(mulberry32(spec.seed * 11 + 3));
    this.placeObstacles();
    // Last, clearing their own ground: everything else stays where it was.
    this.placeLandmarks(mulberry32(spec.seed * 23 + 7));
    this.dressEnds(mulberry32(spec.seed * 41 + 9));
    this.placeVistas(mulberry32(spec.seed * 59 + 17));
    this.levelPads();
    if (this.sites.length) this.dressSites();
    this.settleBoards();
    this.placePuddles(rng);
    this.placeMud();
    this.notes.sort((a, c) => a.index - c.index);
    this.wearRoad();
    this.callUpLost();
  }

  /** The part of the road up on a deck, in a layer of its own over the ground (route stages). */
  express: Elevated | null = null;
  /** Every part of the road up on a deck: the expressway above, or the sites' ramps and galleries. */
  decks: DeckLayer | null = null;
  /** Solid sides the car cannot pass (route stages). */
  walls: RoadWalls | null = null;
  /** The city round a route stage: streets, buildings, piers (cityBlocks.ts). */
  city: CityPlan | null = null;
  /** The levelled ground the city stands on. */
  private cityGround: { box: CityPlan['box']; at: (x: number, z: number) => number } | null = null;

  /** Builds a route stage: the road as laid, its deck and walls, and the city plan. Nothing else
   *  is placed, and nothing is rolled that another stage rolls. */
  private buildRoute(route: CityRoute): void {
    const laid = layRoute(route);
    const n = laid.xs.length;
    this.xs = laid.xs;
    this.zs = laid.zs;
    for (const h of laid.heads) {
      this.dxs.push(Math.sin(h));
      this.dzs.push(Math.cos(h));
    }
    this.hw = laid.hw;
    this.ditchD = new Float32Array(n);
    this.rough = new Float32Array(n);
    this.notes = laid.notes;
    this.finishIndex = laid.finish;
    this.runOutAt = laid.finish - 50;
    const span = this.finishIndex - this.startIndex;
    this.checkpoints = [0.25, 0.5, 0.75].map((f) => Math.round(this.startIndex + span * f));
    this.splitMarks = this.checkpoints.map(() => 'gantry');
    const y = Math.round(terrainRawFor(this.biome, this.xs[0], this.zs[0]));
    const ground = cityBox(this.xs, this.zs);
    this.cityGround = { box: ground, at: cityLevel(ground, laid, y) };
    const d = laid.deck;
    this.bank = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const up = d ? rampShare(d, i) : 0;
      this.ys.push(y + laid.rise[i] + route.deck * up);
      if (up > 0) this.bank[i] = deckBank(laid.heads, i) * up;
    }
    if (d) this.decks = this.express = new Elevated(this, d.a, d.b, d.upTo, d.downFrom);
    // The walls: building fronts along the streets, a little nearer round the corners,
    // the parapets on the structure.
    const edge = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const walk = laid.walk[i];
      let out = walk;
      for (const c of laid.corners) out = Math.min(out, lerp(Math.min(1.6, walk), walk, smoothstep(6, 14, Math.max(c.a - i, i - c.b))));
      if (d) out = lerp(out, PARAPET_IN, smoothstep(d.a - 26, d.a, i) * (1 - smoothstep(d.b, d.b + 26, i)));
      edge[i] = this.hw[i] + out;
    }
    this.walls = new RoadWalls(this, edge, edge.slice(), 6, n - 6);
    this.buildHeightfield();
    this.computeWater();
    this.city = planCity(this, laid, this.express, this.walls, route.walk, y, (x, z) => this.groundAt(x, z), this.spec.seed);
    this.meshY = landUnder(this.city);
    const plan = this.city;
    plan.kit = planKit(this, plan, this.biome.id === 'harborheights' ? 'hongkong' : 'tokyo', (s) => stairRuns(plan, s), this.spec.seed);
    this.walls!.clear = cameraClear(this);
    // (The walls stop the car first: these are for the camera, and for whatever asks what stands here.)
    for (const l of this.city.lots) {
      if (!l.front) continue;
      const box: ObstacleBox = { cx: l.x, cz: l.z, ux: 1, uz: 0, hw: l.hx, hd: l.hz };
      for (let u = -l.hx + 4; u < l.hx + 4; u += 8)
        for (let v = -l.hz + 4; v < l.hz + 4; v += 8) this.addObstacle({ x: l.x + Math.min(u, l.hx), z: l.z + Math.min(v, l.hz), r: 4, kind: 'house', scale: 1, h: l.h, box });
    }
    // Arrows on the outside of the square corners, against the barrier.
    for (const c of laid.corners) {
      const i = (c.a + c.b) >> 1;
      for (const [k, back] of [[i - 4, c.a], [i, c.a + 3], [i + 4, c.a + 6]]) {
        const p = this.sideOf(k, -c.dir, edge[k] - 0.6);
        this.props.push({ kind: 'chevron', ...p, rot: Math.atan2(-this.dxs[back], -this.dzs[back]), dir: c.dir, seed: k });
      }
    }
    this.wearRoad();
  }

  // ---------------------------------------------------------------- sites (sites.ts)
  /** The hand-made sites the road runs through, in order. */
  sites: SitePlan[] = [];
  private schedule: SiteSchedule | null = null;
  /** Other works than planned, after this many tries that had no room for enough of them. */
  private worksTry = 0;

  /** The site whose road sample i is part of (grown by `pad` samples), if any. */
  siteOf(i: number, pad = 0): SitePlan | null {
    for (const s of this.sites) if (i >= s.a - pad && i <= s.b + pad) return s;
    return null;
  }

  /** The site whose ground holds (x, z), if any. */
  siteOn(x: number, z: number, pad = 0): SitePlan | null {
    return this.sites.length ? siteAt(this.sites, x, z, pad) : null;
  }

  /** Does (x, z), on road sample `k`, come too near a site's ground? (The road into and out of one leaves it gradually.) */
  private crowdsSite(x: number, z: number, k: number, list: readonly Pick<SitePlan, 'a' | 'b' | 'claim' | 'rects'>[] = this.sites): boolean {
    for (const s of list) {
      const away = k > s.b ? k - s.b : s.a - k;
      const least = clamp((away - 6) * 0.5, 0, 45);
      if (least > 0 && fromSite(s, x, z, least) < least) return true;
    }
    return false;
  }

  /** The terraces of each works at the height of the land there, with no more climb between two works than the road takes well. */
  private levelSites(): void {
    const land = (x: number, z: number) => this.landRaw(x, z);
    const S = this.sites;
    for (const s of S) {
      layOn(s, land, this.coast ? SEA_LEVEL + 3.2 : -Infinity);
      s.samples = new SampleIndex(s.xs, s.zs, s.a);
    }
    // (Shared out between the two, a few times over.)
    for (let pass = 0; pass < 6; pass++)
      for (let k = 1; k < S.length; k++) {
        const most = 0.055 * Math.max(20, S[k].a - S[k - 1].b - 20);
        const d = S[k].yIn - S[k - 1].yOut;
        const over = Math.abs(d) - most;
        if (over <= 0) continue;
        // (A quay stays where it is over the sea: the other one comes to it.)
        const [m, l] = [S[k].harbor ? 0 : S[k - 1].harbor ? 1 : 0.5, S[k - 1].harbor ? 0 : S[k].harbor ? 1 : 0.5];
        shiftSite(S[k], -Math.sign(d) * over * m);
        shiftSite(S[k - 1], Math.sign(d) * over * l);
      }
    this.softs = S.map((s) => s.soft);
    for (const s of S) this.raiseCliff(s);
    for (const s of S) settleSite(s, (x, z) => this.softLand(x, z), s.pit ? this.awayFrom(s) : undefined);
    for (const s of S) if (s.harbor) this.waters.push((s.water = new HarborWater(s.harbor, this.awayFrom(s), s.seed)));
    const cut = new WorksCut(S.flatMap((s) => s.works.areas));
    this.worksCut = cut.none ? null : cut;
    // Built up as it is on them, nothing else is planned there. (Neither open land, where power lines
    // cross the road, nor the fringe with its billboards: industryDistricts.ts.)
    const f = this.fullness;
    if (f) {
      for (const s of this.sites) for (let i = s.a - 80; i <= s.b + 80; i++) if (f.density[i - f.from] !== undefined) f.density[i - f.from] = i < s.a - 8 || i > s.b + 8 ? Math.max(f.density[i - f.from], 0.16) : 0.16;
      for (const s of this.sites)
        f.districts = f.districts.flatMap((d) => (d.to <= s.a - 8 || d.from >= s.b + 8 ? [d] : [{ ...d, to: s.a - 8 }, { ...d, from: s.b + 8 }].filter((e) => e.to - e.from > 40)));
    }
  }

  /** A rock face behind some of the works, where no road is in its way. */
  private raiseCliff(s: SitePlan): void {
    const r = stream(s.seed, 0x4e14);
    // (Inland there is rock behind most of them, and close; but for those that lie on the flat.)
    const near = this.biome.id === 'ironworks' && s.kind !== 'railyard' && s.kind !== 'modern';
    if (s.pit || s.harbor || !s.soft || (this.schedule?.hilly ?? 0) < 0.22 || r() > (near ? 0.92 : s.hills ? 0.62 : 0.4)) return;
    const c = s.claim;
    let best: Cliff | null = null;
    let most = 0;
    for (let t = 0; t < 12; t++) {
      const a = r() * Math.PI * 2;
      const [ux, uz, h, half, gap] = [Math.sin(a), Math.cos(a), 15 + r() * 17, 85 + r() * 80, near ? 6 + r() * 9 : 12 + r() * 14];
      // How far the works reaches that way, in lanes across it.
      const D = 10;
      const n = Math.ceil(half / D);
      const reach = Array.from({ length: 2 * n + 1 }, (_, q) => {
        let d = -Infinity;
        for (const e of s.rects) {
          const [dx, dz] = [e.x - c.x, e.z - c.z];
          const [co, si] = [Math.cos(e.rot), Math.sin(e.rot)];
          const wide = Math.abs(co * uz + si * ux) * e.hw + Math.abs(si * uz - co * ux) * e.hd;
          if (Math.abs(dx * uz - dz * ux - (q - n) * D) > wide + 14) continue;
          d = Math.max(d, dx * ux + dz * uz + Math.abs(co * ux - si * uz) * e.hw + Math.abs(si * ux + co * uz) * e.hd);
        }
        return d;
      });
      const solid = reach.filter((d) => d > -Infinity);
      if (solid.length < n) continue;
      const mean = solid.reduce((p, v) => p + v, 0) / solid.length;
      const line = reach.map((d) => Math.max(d, mean - 25));
      // (Evened out, never nearer than the works.)
      const even = line.map((_, q) => Math.max(...line.slice(Math.max(0, q - 2), q + 3)));
      const foot = (across: number) => {
        const f = clamp(across / D + n, 0, 2 * n - 0.01);
        const q = Math.floor(f);
        return lerp(even[q], even[q + 1], smoothstep(0, 1, f - q)) + gap + Math.sin(across / 19 + a) * 5;
      };
      const own = (x: number, z: number) => {
        const [dx, dz] = [x - c.x, z - c.z];
        const across = dx * uz - dz * ux;
        return Math.abs(across) < half + 12 && dx * ux + dz * uz > foot(across) - 14 && dx * ux + dz * uz < foot(across) + 200;
      };
      let clash = false;
      for (let i = 0; i < this.length && !clash; i += 5) clash = (i < s.a || i > s.b) && own(this.xs[i], this.zs[i]);
      for (const e of this.sites) if (e !== s && !clash) clash = e.rects.some((q) => own(q.x, q.z));
      if (clash || (this.coast && this.coast.inland(c.x + ux * (mean + 90), c.z + uz * (mean + 90)) < 90)) continue;
      // (Uphill rather than down; and high.)
      const up = s.relief ? s.relief.at(c.x + ux * mean, c.z + uz * mean) : 0;
      const score = h + up * 2 + solid.length;
      if (!best || score > most) [best, most] = [{ ux, uz, h, half, foot }, score];
    }
    s.soft.cliff = best;
  }

  /** 0-1: how far (x, z) is from every road and works but `own`: there a quarry may shape the land beyond its rim. */
  private awayFrom(own: SitePlan): (x: number, z: number) => number {
    const [C, R] = [10, 120];
    const near = new Map<number, number>();
    const put = (x: number, z: number) => {
      const [cx, cz] = [Math.round(x / C), Math.round(z / C)];
      for (let a = -R / C; a <= R / C; a++)
        for (let b = -R / C; b <= R / C; b++) {
          const d = Math.hypot((cx + a) * C - x, (cz + b) * C - z);
          const k = (cx + a) * 65536 + cz + b;
          if (d < (near.get(k) ?? R)) near.set(k, d);
        }
    };
    const c = own.claim;
    const far = c.hw + c.hd + 500;
    for (let i = 0; i < this.length; i += 9) if ((i < own.a || i > own.b) && Math.abs(this.xs[i] - c.x) + Math.abs(this.zs[i] - c.z) < far) put(this.xs[i], this.zs[i]);
    for (const s of this.sites) if (s !== own) for (const r of s.rects) if (Math.abs(r.x - c.x) + Math.abs(r.z - c.z) < far) put(r.x, r.z);
    return (x, z) => {
      const [fx, fz] = [x / C, z / C];
      const [i, j] = [Math.floor(fx), Math.floor(fz)];
      const at = (a: number, b: number) => near.get((i + a) * 65536 + j + b) ?? R;
      const d = lerp(lerp(at(0, 0), at(1, 0), fx - i), lerp(at(0, 1), at(1, 1), fx - i), fz - j);
      return smoothstep(24, R - 6, d);
    };
  }

  /** The quarry whose pit (dug or thrown up) lies at (x, z), if any. */
  pitAt(x: number, z: number, least = 0.4): SitePlan | null {
    for (const s of this.sites) if (s.field?.has(x, z) && s.field.dugAt(x, z) > least) return s;
    return null;
  }

  /** Dug below the water's level, and kept dry: no lake or sea there. */
  dryPit(x: number, z: number): boolean {
    return this.sites.length > 0 && (this.pitAt(x, z, 0.05) !== null || this.waters.some((w) => w.dry(x, z)));
  }

  /** The sea before the harbor works. */
  private readonly waters: HarborWater[] = [];

  /** Is this within a harbor works or its water (grown by `pad` m)? The open shore's own things keep off. */
  harborAt(x: number, z: number, pad = 0): boolean {
    return this.waters.some((w) => w.has(x, z, pad));
  }

  /** The cells of quarries that lie below the water's level: [x0, x1, z], one CELL deep, by rows. The water is not drawn over them. */
  dryRows(): [number, number, number][] {
    const out: [number, number, number][] = [];
    const water = this.waterLevel;
    if (water === null) return out;
    for (const w of this.waters) out.push(...w.rows(this.ox, this.oz));
    for (const { field: f } of this.sites) {
      if (!f) continue;
      const low = (i: number, j: number) => this.groundAt(f.x0 + i * CELL, f.z0 + j * CELL) < water + 0.1;
      const dug = (i: number, j: number) => f.dug[j * f.nx + i] > 0.05;
      const any = (t: typeof low, i: number, j: number) => t(i, j) || t(i + 1, j) || t(i, j + 1) || t(i + 1, j + 1);
      for (let j = 0; j + 1 < f.nz; j++) {
        let from = -1;
        for (let i = 0; i < f.nx; i++) {
          const open = i + 1 < f.nx && any(dug, i, j) && any(low, i, j);
          if (open && from < 0) from = i;
          if (!open && from >= 0) {
            out.push([f.x0 + from * CELL, f.x0 + i * CELL, f.z0 + j * CELL]);
            from = -1;
          }
        }
      }
    }
    return out;
  }

  /** The road level through the sites, and brought to them evenly. */
  private levelSiteRoad(): void {
    const ys = this.ys;
    const n = ys.length;
    const S = this.sites;
    for (let k = 0; k <= S.length; k++) {
      const from = k ? S[k - 1] : null;
      const to = S[k] ?? null;
      // Steepest metre of a stretch.
      const worst = (at: (i: number) => number, a: number, b: number) => {
        let g = 0;
        for (let i = a; i < b; i++) g = Math.max(g, Math.abs(at(i + 1) - at(i)));
        return g;
      };
      if (from && to) {
        const len = to.a - from.b;
        // Evenly from one level to the other, with as much of the land's own ups and downs as stays drivable.
        const raw = ys.slice(from.b, to.a + 1);
        const even = (i: number) => lerp(from.yOut, to.yIn, smoothstep(0, 1, (i - from.b) / len));
        let much = Math.min(1, len / 320);
        // (On a hilly stage over crests and through dips of its own: the land is cut and filled for it.)
        const r = stream(this.spec.seed + k, 0x4e13);
        const [tall, wave, turn] = [(this.schedule?.hilly ?? 0) < 0.22 || len < 170 ? 0 : 2 + r() * 2.4, 170 + r() * 90, r() * 6.28];
        const hump = (i: number) => tall * Math.sin(((i - from.b) / wave) * Math.PI * 2 + turn);
        const at = (i: number) => {
          const near = Math.min(i - from.b, to.a - i);
          return even(i) + (raw[i - from.b] - even(i) + hump(i)) * smoothstep(4, Math.min(110, len / 2), near) * much;
        };
        while (much > 0.02 && worst(at, from.b, to.a) > 0.1) much *= 0.8;
        for (let i = from.b; i <= to.a; i++) ys[i] = at(i);
        continue;
      }
      const s = (to ?? from)!;
      const end = to ? to.a : from!.b;
      const step = to ? -1 : 1;
      const raw = ys.slice();
      const room = to ? end : n - 1 - end;
      const y = to ? s.yIn : s.yOut;
      const d = y - raw[end];
      let ease = 90;
      const at = (i: number) => {
        const j = Math.abs(i - end);
        const L = clamp(Math.abs(d) / 0.045, 90, Math.max(90, room));
        return lerp(y, raw[i] + d * (1 - smoothstep(0, L, j)), smoothstep(4, ease, j));
      };
      while (ease < 400 && worst(at, to ? 0 : end, to ? end : n - 1) > 0.11) ease += 30;
      for (let j = 0; j <= room; j++) ys[end + step * j] = at(end + step * j);
    }
    for (const s of S) for (let i = s.a; i <= s.b; i++) ys[i] = s.y + s.rise[i - s.a];
  }

  /** How much room there is beside the way through the works (for the camera; what holds the car stands there itself). */
  private raiseSiteRoad(): void {
    const n = this.length;
    const left = new Float32Array(n).fill(OPEN);
    const right = new Float32Array(n).fill(OPEN);
    const view: [Float32Array, Float32Array] = [left.slice(), right.slice()];
    for (const s of this.sites)
      for (let i = s.a; i <= s.b; i++) {
        this.ys[i] = s.y + s.rise[i - s.a];
        left[i] = s.left[i - s.a];
        right[i] = s.right[i - s.a];
        view[0][i] = s.view[0][i - s.a];
        view[1][i] = s.view[1][i - s.a];
      }
    // (The camera's room narrows and widens gently: by the narrowest spot near by, then evened out over as far.)
    for (const s of this.sites) for (const side of [left, right, ...view]) {
      const own = side.slice(s.a, s.b + 1).map((v) => Math.min(v, SITE_ROOM));
      const least = own.map((_, i) => Math.min(...own.subarray(Math.max(0, i - ROOM_EASE), i + ROOM_EASE + 1)));
      for (let i = s.a; i <= s.b; i++) {
        if (side[i] >= OPEN) continue;
        let [sum, k] = [0, 0];
        for (let d = -ROOM_EASE; d <= ROOM_EASE; d++) {
          const w = ROOM_EASE + 1 - Math.abs(d);
          sum += (least[i - s.a + d] ?? least[i - s.a]) * w;
          k += w;
        }
        side[i] = sum / k;
      }
    }
    this.bank = new Float32Array(n);
    this.walls = new RoadWalls(this, left, right, -1000, n + 1000);
    this.walls.sites = true;
    this.walls.view = view;
    this.notes = this.notes.filter((q) => !(this.siteOf(q.index, 30) && (q.kind === 'crest' || q.kind === 'jump')) || this.sites.some((s) => s.notes.includes(q)));
    this.jumpAt = this.jumpAt.filter((j) => !this.siteOf(j, 50));
    for (const s of this.sites) for (const h of s.halls) this.spans.push({ a: h.a, b: h.b, kind: 'hall' });
  }

  /** What stands on the sites that a car can meet, and the arrows at their corners. Whatever else strayed there goes. */
  private dressSites(): void {
    const off = (o: { x: number; z: number }) => !!this.siteOn(o.x, o.z, 1.5);
    this.props = this.props.filter((p) => !off(p));
    const gone = (o: Obstacle) => (o.kind !== 'wall' && o.kind !== 'house' && o.kind !== 'hedge') && off(o);
    this.obstacles = this.obstacles.filter((o) => !gone(o));
    for (const [k, list] of this.obsGrid) if (list.some(gone)) this.obsGrid.set(k, list.filter((o) => !gone(o)));
    this.tapes = this.tapes.filter(([x, z, u, v]) => !off({ x, z }) && !off({ x: u, z: v }));
    for (const s of this.sites) {
      for (const o of siteColliders(s.lifted!)) this.addObstacle(o);
      if (s.pit) for (const o of beltColliders(s, (x, z) => this.groundAt(x, z))) this.addObstacle(o);
      for (const o of postColliders(spansOf(s.works, s.buildings, (x, z) => this.groundAt(x, z)).posts)) this.addObstacle(o);
    }
    this.floorKinds = new FloorSurfaces(this.biome);
  }
  private floorKinds: FloorSurfaces | null = null;
  /** Where the land is cut open over what the works have dug (for its picture only). */
  worksCut: WorksCut | null = null;

  /** Does the road's sample i lie on (or fly over) the floors of a works? */
  onWorks(i: number): boolean {
    const s = this.siteOf(i);
    if (!s?.floors) return false;
    if (s.pit && i > s.a + s.pit.from && i < s.a + s.pit.to) return false;
    if (i >= s.a + s.gates[0] && i <= s.a + s.gates[1]) return true;
    return !Number.isNaN(s.floors.at(this.xs[i], this.zs[i], NaN));
  }

  /** The floor of a works under (x, z) at the height asked about, and which works; null outside them. */
  worksFloor(x: number, z: number): SitePlan | null {
    for (const s of this.sites) {
      if (!s.floors || Math.abs(x - s.claim.x) + Math.abs(z - s.claim.z) > (s.claim.hw + s.claim.hd) * 1.5 + 4) continue;
      if (!Number.isNaN(s.floors.at(x, z, this.level))) return s;
    }
    return null;
  }

  /** Is sample j of a site out of the way of doors, crossing tracks and what hangs over the road, by `pad`? */
  private siteClear(s: SitePlan, j: number, pad: number, indoors: boolean): boolean {
    return !s.roofs.some((o) => j > o.a - pad && j < o.b + pad && !(indoors && o.walled && o.h > 4.4 && j > o.a + pad && j < o.b - pad));
  }

  /** Can a gantry span the road at j: outside, on the ground, the road neither wide nor bent? */
  private gantryFits(j: number, end = 45): boolean {
    const s = this.siteOf(j, 6);
    if (!s) return true;
    const k = j - s.a;
    for (let d = -8; d <= 8; d++) {
      const q = clamp(k + d, 0, s.xs.length - 1);
      if (Math.abs(s.rise[q] - s.rise[k]) > 0.01 || Math.max(s.left[q], s.right[q]) > 5.6 && s.hw[q] > 5.4 || Math.abs(s.heads[q] - s.heads[clamp(k, 0, s.xs.length - 1)]) > 0.02) return false;
    }
    return this.siteClear(s, j, 12, false) && j > s.a + end && j < s.b - end;
  }

  /** Can a pair of boards stand on the road's sides at j, on whichever level it runs? */
  private boardsFit(j: number): boolean {
    const s = this.siteOf(j);
    if (!s) return false;
    if (!this.siteClear(s, j, 5, true)) return false;
    const k = j - s.a;
    const y = s.y + s.rise[k];
    return [-1, 1].every((side) => [-0.2, 0.3, 0.8, 1.35].every((o) => {
      // (On the way's own floor, clear of its edge.)
      const { x, z } = this.sideOf(j, side, s.hw[k] + 0.45 + Math.max(0, o));
      if (!(Math.abs(s.floors!.at(x, z, y + 0.2) - y) < 0.2)) return false;
      return !s.buildings.some((b) => {
        const q = toLocal(b, x, z);
        const e = Math.max(Math.abs(q.x) - b.w / 2, Math.abs(q.z) - b.d / 2);
        return e < 0.7 && (e > -0.7 || !s.halls.some((h) => h.id === b.id && j > h.a && j < h.b));
      }) && !s.props.some((b) => {
        const q = toLocal(b, x, z);
        return Math.abs(q.x) < b.w / 2 + 0.2 && Math.abs(q.z) < b.d / 2 + 0.2 && b.y + b.h > y + 1.4;
      }) && !this.obstaclesNear(x, z, this.tmpObs).some((q) => (q.y1 ?? Infinity) > y + 1.4 && (q.y0 ?? -Infinity) < y + 3.1 && (q.box ? inObstacleBox(q, x, z, 0.1) : Math.hypot(q.x - x, q.z - z) < q.r + 0.1));
    }));
  }

  /** Where a split goes: within `most` samples of sample i, so that the sectors stay equal. A gantry where one fits, else
   *  boards beside the road, else a gantry closer to where a site begins than looks best. */
  private splitSpot(i: number, most: number): { i: number; mark: SplitMark } {
    for (const [mark, fits] of [['gantry', (g: number) => this.gantryFits(g)], ['boards', (g: number) => this.boardsFit(g)], ['gantry', (g: number) => this.gantryFits(g, 0)]] as const)
      for (let d = 0; d <= most; d++) for (const g of [i + d, i - d]) if (fits(g)) return { i: g, mark };
    return { i, mark: 'boards' };
  }

  /** Moves split boards clear of what has been put into the halls and yards since they were planned. */
  private settleBoards(): void {
    const span = this.finishIndex - this.startIndex;
    this.checkpoints.forEach((c, k) => {
      if (this.splitMarks[k] !== 'boards' || this.boardsFit(c)) return;
      const even = Math.round(this.startIndex + (span * (k + 1)) / 4);
      const most = Math.floor((span / 4) * 0.024);
      for (let d = 0; d <= most; d++) for (const g of [even + d, even - d]) if (this.boardsFit(g)) return void (this.checkpoints[k] = g);
    });
  }

  /** Brake streaks before the slow corners and the worn line through them. */
  brake!: Float32Array;
  cut!: Float32Array;
  private wearRoad(): void {
    const n = this.length;
    this.brake = new Float32Array(n);
    this.cut = new Float32Array(n);
    const w = { brake: 0, cut: 0 };
    const corners = this.notes.filter((nt) => !nt.kind);
    let k = 0;
    for (let i = 0; i < n; i++) {
      while (k < corners.length && corners[k].index + corners[k].length < i - 2) k++;
      wearAt(corners.slice(k, k + 4), i, w);
      if (this.inTownIdx(i)) continue;
      this.brake[i] = w.brake;
      this.cut[i] = w.cut;
    }
  }

  /** Background forest density 0..1 (dense patches with clearings; none in fields and villages). */
  forestAt(x: number, z: number): number {
    // (An onsen valley's sides are wooded all along.)
    const own = forestAtFor(this.biome, x, z);
    const f = (this.valley ? Math.max(own, 0.85 * this.valley.wooded(x, z)) : own) * this.belowTreeLine(x, z);
    if (this.coast && this.coast.inland(x, z) < 46) {
      // Wooded islands out at sea.
      return this.coast.isleAt(x, z) > 7 ? Math.max(f, 0.6) : 0;
    }
    if (f <= 0 || this.cleared(x, z, 46)) return 0;
    if (this.biome.karst && this.karstNear(x, z)) return 0;
    if (this.ski && this.pisteDist(x, z) < this.ski.half + 5) return 0;
    if (this.aqueducts.length && this.underAqueduct(x, z, 5)) return 0;
    // In a breather the woods stand back from the road and the view opens.
    if (this.calm.length && this.nearest) {
      const i = this.nearestIndex(x, z);
      if (i >= 0 && this.calm.some(([a, b]) => i >= a + 30 && i <= b - 30)) {
        const d = this.distanceToRoad(x, z);
        if (d < 110) return f * smoothstep(55, 110, d);
      }
    }
    return f;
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

  /** On one of the karst pillars standing near the road. */
  private karstNear(x: number, z: number): boolean {
    for (const m of this.landmarks) if (m.kind === 'pillar' && (m.x - x) ** 2 + (m.z - z) ** 2 < (m.size ?? 20) ** 2 * 1.3) return true;
    return false;
  }

  /** Era 2: the road through a built-up part runs flatter, so its plots can
   *  sit level beside it (industry more so than Japan's hillside towns). */
  private easeDense(f: Fullness): void {
    const smooth = boxBlur(this.ys, 45);
    const most = this.biome.family === 'industrial' ? 0.8 : 0.45;
    for (let i = 0; i < this.ys.length; i++) this.ys[i] = lerp(this.ys[i], smooth[i], most * smoothstep(0.4, 0.9, densityAt(f, i)));
  }

  /** Old quarters: a stone street climbs evenly (not where the road crosses itself: the legs keep their gap). */
  private levelStoneRoad(): void {
    const K = this.stone;
    if (!K) return;
    this.ys = levelStone(this.ys, K.map((k, i) => {
      for (const c of this.crossings) k *= smoothstep(150, 230, Math.min(Math.abs(i - c.a), Math.abs(i - c.b)));
      return k;
    }));
  }

  /** Era 2: halls, drift pads, rail crossings and raised yards, picked once the
   *  widths and the older features are known; widens the road for them. */
  private pickYards(): void {
    const full = this.fullness;
    const free = (a: number, b: number) => this.taken.every(([x, y]) => b < x || a > y) && !this.tunnelIdx(a, 60) && !this.tunnelIdx(b, 60) && !this.checkpoints.some((c) => c > a - 50 && c < b + 50);
    const plan = planYards(this, this.biome, () => full, this.notes, this.startIndex + 140, this.finishIndex - 140, this.spec.seed, free);
    if (yardsEmpty(plan)) return;
    this.yards = plan;
    this.spans.push(...plan.halls, ...plan.torii, ...plan.sheds);
    for (let j = 0; j < this.length; j++) {
      const w = yardHalf(plan, j, this.hw[j]);
      if (w === this.hw[j]) continue;
      this.hw[j] = w;
      this.ditchD[j] = 0;
      this.rough[j] = 0;
    }
    for (const r of plan.rails) for (let j = r.i - 20; j <= r.i + 20; j++) this.rough[j] = 0;
    for (const g of plan.gutters) for (let j = g.a; j <= g.b; j++) this.ditchD[j] = 0;
    markGutters(plan, this.notes);
    markSpills(plan, this.notes);
    this.notes.push(...yardNotes(plan, this.notes));
    this.notes.sort((a, b) => a.index - b.index);
    for (const h of plan.halls) this.taken.push([h.a - 60, h.b + 60]);
    for (const p of plan.pads) this.taken.push([p.a - 20, p.b + 20]);
    for (const r of plan.rails) this.taken.push([r.i - 40, r.i + 40]);
    for (const y of plan.raised) this.taken.push([y.a - 30, y.b + 30]);
    for (const s of [...plan.torii, ...plan.sheds, ...plan.dykes, ...plan.quays]) this.taken.push([s.a - 40, s.b + 40]);
  }

  /** The yards' heights in the road; no crest or jump left on them. */
  private shapeYardRoad(plan: YardPlan): void {
    shapeYards(plan, this.ys);
    this.notes = this.notes.filter((n) => !((n.kind === 'crest' || n.kind === 'jump' || n.crest) && yardClear(plan, n.index + 14)));
    this.jumpAt = this.jumpAt.filter((j) => !yardClear(plan, j));
  }

  /** In a hall, on a drift pad or at a rail crossing (within `pad` samples)? */
  private yardIdx(i: number, pad = 0): boolean {
    const y = this.yards;
    if (!y) return false;
    const on = (s: { a: number; b: number }) => i >= s.a - pad && i <= s.b + pad;
    return y.halls.some(on) || y.pads.some(on) || y.torii.some(on) || y.sheds.some(on) || y.dykes.some(on) || y.quays.some(on) || y.rails.some((r) => Math.abs(r.i - i) <= 12 + pad);
  }

  /** Japan: rock sheds where a hill stands over the road, footbridges in the towns (yards.ts). */
  private placeStructures(full: Fullness): void {
    const open = (a: number, e: number) =>
      this.taken.every(([x, y]) => e < x || a > y) &&
      !this.checkpoints.some((c) => c > a - 50 && c < e + 50) &&
      !this.tunnels.some((t) => t.a < e + 60 && t.b > a - 60) &&
      !this.bridges.some((br) => a < br.i + br.half + 30 && e > br.i - br.half - 30) &&
      !this.fords.some((f) => f.i > a - 60 && f.i < e + 60) &&
      !this.crossings.some((c) => [c.a, c.b].some((i) => i > a - 80 && i < e + 80)) &&
      !(this.switchbacks && a < this.switchbacks.b + 30 && e > this.switchbacks.a - 30) &&
      !this.jumpAt.some((j) => j > a - 60 && j < e + 30) &&
      this.bank.subarray(a, e + 1).every((v) => Math.abs(v) < 0.03);
    const ground = (i: number, side: number, off: number) => {
      const p = this.sideOf(i, side, off);
      return this.heightAt(p.x, p.z);
    };
    const got = pickStructures(this, this.biome, this.ys, (i) => districtAt(full, i)?.kind ?? null, ground, this.startIndex + 140, this.finishIndex - 140, this.spec.seed, open);
    if (!got.sheds.length && !got.footbridges.length) return;
    const y = (this.yards ??= emptyYards());
    y.sheds.push(...got.sheds);
    y.footbridges.push(...got.footbridges);
    this.spans.push(...got.sheds);
    const added = { ...emptyYards(), sheds: got.sheds };
    this.notes = this.notes.filter((n) => !(n.kind === 'crest' && yardClear(added, n.index + 14)));
    this.notes.push(...yardNotes(added, this.notes));
    this.notes.sort((a, b) => a.index - b.index);
  }

  /** Era 2: what stands beside the road where the land is built up (fabric.ts). */
  fabric: Fabric | null = null;
  readonly fabricIndex = new FabricIndex();

  private layFabric(): void {
    const full = this.fullness;
    // Old-town: an onsen street's hot stream (nipponStream.ts) keeps plots and streets off its banks.
    const sh: StreamHost = { road: this, districtAt: (i) => districtAt(full, i), density: (i) => densityAt(full, i), stage: true };
    const onsenSt = !!full?.districts.some((d) => d.kind === 'onsenstreet');
    // (Its creek is planned whole first: everything laid next keeps off it.)
    if (onsenSt) planCreeks(sh, this.startIndex - 40, this.finishIndex + 40);
    this.fabric = layFabric(this, this.biome, () => full, this.startIndex - 40, this.finishIndex + 40, this.spec.seed, {
      blocked: (x, z) => this.blockedByStructure(x, z) || this.yardBlocks(x, z) || (onsenSt && streamBlocks(sh, x, z)),
      footbridges: this.yards?.footbridges,
      setback: onsenSt ? (i, side) => streamSetback(sh, i, side) : undefined,
      creek: onsenSt ? (x, z) => creekCovers(sh, x, z, 0.4) : undefined,
    });
    this.layFine();
    // Old quarters: their road is paved in stone in whole runs (side streets and road lines follow it).
    if (full?.districts.some((d) => d.kind === 'oldtown' || d.kind === 'matsuri' || d.kind === 'onsenstreet')) this.pavedAt = (i) => pavedAt(sh, i);
    // An onsen street in winter is warmed and swept: wet and cold, but never icy.
    if (onsenSt && this.biome.groundKind === 'snow') this.warmAt = (i) => districtAt(full, i)?.kind === 'onsenstreet' && pavedAt(sh, i);
    // Town-layout-2: the side streets' own levels, and the ground under the streets, lots and
    // forecourts set to the surfaces drawn on it (townGround.ts), so the car drives on what it sees.
    if (this.biome.family) {
      planStreets(this.fabric, this);
      if (this.biome.family === 'industrial') planKerbs(this.fabric, this, (i, side) => this.noKerb(i, side));
      // V2: Japan: round the mouths of its side streets, where the road there is not of stone with walks of its own.
      else if (this.biome.family === 'japan' && this.fabric.streets.length)
        planMouthKerbs(this.fabric, this, (i, side) => {
          const p = this.sideOf(clamp(i, 0, this.length - 1), side, this.hw[i] + 0.7);
          return this.noKerb(i, side) || !!this.pavedAt?.(i) || (onsenSt && creekCovers(sh, p.x, p.z, 0.4));
        });
      if (this.biome.family === 'japan') planFronts(this.fabric, this, (i, side) => this.noKerb(i, side));
      const floors = townFloors(this.fabric, this, this.biome.family);
      // (The stream's banks first: they win over the forecourts.)
      if (onsenSt) {
        const wide = streamFloors(sh, this.startIndex - 40, this.finishIndex + 40, FLOOR_WIDE);
        floors.unshift(...streamFloors(sh, this.startIndex - 40, this.finishIndex + 40), ...byStreets(this.fabric, this, wide));
        floors.push(...wide);
      }
      const sets = floorSets(floors, CELL, (x, z) => {
        const i = this.nearestIndex(x, z);
        return (i >= 0 && this.distanceToRoad(x, z) < this.hw[i] + FLOOR_KEEP) || byShed(this.yards, this, x, z);
      });
      const oi = Math.round(this.ox / CELL);
      const oj = Math.round(this.oz / CELL);
      for (const [key, y] of sets) {
        const i = Math.floor(key / 2097152) - (1 << 20) - oi;
        const j = (key % 2097152) - (1 << 20) - oj;
        if (i >= 0 && j >= 0 && i < this.nx && j < this.nz) this.height[j * this.nx + i] = y;
      }
    }
    // The creek: the car feels its sunken bed, the terrain mesh is drawn lowered round it, the
    // forecourts behind it start at its far walk, and scenery keeps off it.
    if (onsenSt && creekRuns(sh).length) {
      this.creekHost = sh;
      this.creekFront = (x, z) => creekFront(sh, x, z);
      for (const k of creekKeeps(sh)) this.fabricIndex.keep(k);
    }
    // Town-layout-4: the flights, gates and footbridge stairs keep their ground (rails, bales, chevrons
    // and scenery stay off it, the poles move along).
    if (this.biome.family) {
      const keeps = townKeeps(this.fabric, this, this.biome.family, this.yards?.footbridges);
      clearPoles(this.fabric, this, keeps);
      for (const k of keeps) this.fabricIndex.keep(k);
    }
    this.fabricIndex.add(this.fabric);
    this.notes.push(...gateCalls(this.fabric.links, (x, z) => this.nearestIndex(x, z), (i) => i < this.startIndex + 60 || i > this.finishIndex || this.notes.some((n) => n.kind && n.index > i - 70 && n.index < i + 20)));
    // What the car can hit of it (townKit.ts draws the same layouts).
    if (this.biome.family) for (const c of kitColliders(this.fabric, this.biome.family, this)) this.addObstacle(c.o);
  }

  /** Where the pavement beside sample i has to stop (kerbRuns.ts). */
  private noKerb(i: number, side: number): boolean {
    const p = this.sideOf(clamp(i, 0, this.length - 1), side, this.hw[i] + 0.7);
    return this.siteOf(i, 3) !== null || this.blockedByStructure(p.x, p.z) || this.yardBlocks(p.x, p.z);
  }

  /** Hall shells and the railway either side of a crossing keep plots off. */
  private yardBlocks(x: number, z: number): boolean {
    const y = this.yards;
    if (!y) return false;
    if (y.rails.length && onRails(y.rails, x, z, 3)) return true;
    if (!y.halls.length && !y.sheds.length && !y.torii.length && !y.footbridges.length) return false;
    const i = this.nearestIndex(x, z);
    return i >= 0 && inShell(y, i, this.distanceToRoad(x, z), this.hw[i]);
  }

  /** Kept free of trees: in or near a field or the village. The margin is
   *  ragged so the woods don't stop along a straight line. */
  private cleared(x: number, z: number, townMargin: number): boolean {
    if (this.siteOn(x, z, 5 + ragAt(this.biome.seed, x, z) * 6)) return true;
    if (this.fabric && this.fabricIndex.covers(x, z, 3 + ragAt(this.biome.seed, x, z) * 6)) return true;
    if (!this.town && !this.fields.length) return false;
    const rag = ragAt(this.biome.seed, x, z);
    return !!this.fieldAt(x, z, rag * 16) || this.inTown(x, z, townMargin + rag * 22 - 6);
  }

  /** Height of the distant landscape: the base terrain plus mountain ranges
   *  that grow with the distance `out` beyond the playable area. */
  farHeight(x: number, z: number, out: number): number {
    const h = farLandFor(this.biome, x, z, out, this.terrainRaw(x, z), this.coast);
    const t = this.hilltop;
    if (!t) return h;
    // The town's hill has a level top to stand on.
    const d = Math.hypot(x - t.x, z - t.z);
    return d > t.r + 70 ? h : lerp(h, t.y, smoothstep(t.r + 70, t.r * 0.85, d));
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
    // Era 2: the plots and side streets count as town, with a little room around them.
    if (this.fabric && this.fabricIndex.covers(x, z, Math.min(margin, 20) * 0.25)) return true;
    if (!this.town) return false;
    const i = this.nearestIndex(x, z);
    return i >= this.town[0] - 15 && i <= this.town[1] + 15 && this.distanceToRoad(x, z) < margin;
  }

  /** The land at (x, z) before the road is laid into it (yards.ts). */
  landAt(x: number, z: number): number {
    return this.terrainRaw(x, z);
  }

  inlandAt(x: number, z: number): number {
    return this.coast ? this.coast.inland(x, z) : Infinity;
  }

  sideOf(i: number, side: number, off: number): { x: number; z: number } {
    return { x: this.xs[i] - this.dzs[i] * side * off, z: this.zs[i] + this.dxs[i] * side * off };
  }

  // ---------------------------------------------------------------- water
  private computeWater(): void {
    if (this.coast) {
      this.waterLevel = SEA_LEVEL;
      return;
    }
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
    const corners = this.notes.filter((nt) => !nt.kind).sort((a, b) => a.index - b.index);
    let prevEnd = this.startIndex;
    for (const note of corners) {
      // How far it is from the last corner: a slow one after a long run is a big stop.
      const run = note.index - prevEnd;
      prevEnd = note.index + note.length;
      if (note.index < this.startIndex + 60 || note.index > this.finishIndex - 30 || this.siteOf(note.index, 4)) continue;
      const mid = clamp(note.index + Math.floor(note.length / 2), 0, n - 1);
      const outside = -note.dir; // `side` +1 is the driver's right
      const hw = this.hw[mid];
      const bigStop = note.severity <= 2 && run > 110;
      if (note.severity <= 3) {
        // Chevron boards on the outside, facing the approaching car; a wall of them after a long run.
        for (const k of bigStop ? [-24, -16, -8, 0, 8, 16] : [-10, 0, 10]) {
          const i = clamp(mid + k, 0, n - 1);
          const p = sideOf(i, outside, this.hw[i] + 2.4);
          if (!clearOf(p.x, p.z, ROAD_HALF + 1.8) || this.streetMouthAt(p.x, p.z)) continue;
          if (this.biome.family && !this.standsAt(p.x, p.z, i, SIGN_GROUND)) continue;
          const back = clamp(i - 28, 0, n - 1);
          this.props.push({ kind: 'chevron', ...p, rot: headingTo(p.x, p.z, this.xs[back], this.zs[back]), dir: note.dir, seed: i });
        }
      }
      if (note.severity <= 2 && this.biome.family === 'industrial') {
        // Works and docks: tire stacks and concrete blocks, wherever nothing stands already.
        const blocks = stream(this.spec.seed ^ note.index, 0x7e55)() < 0.45;
        for (let k = -12; k <= 12; k += blocks ? 2.7 : 2.4) {
          const i = clamp(Math.round(mid + k), 0, n - 1);
          const p = sideOf(i, outside, this.hw[i] + 1.5);
          if (!clearOf(p.x, p.z, ROAD_HALF + 1.0) || this.streetMouthAt(p.x, p.z) || this.standsNear(p.x, p.z, 0.75) || !this.standsAt(p.x, p.z, i, SIGN_GROUND)) continue;
          this.props.push({ kind: blocks ? 'block' : 'tires', ...p, rot: Math.atan2(this.dxs[i], this.dzs[i]), seed: i });
          this.addObstacle({ ...p, r: 0.62, kind: 'bale', scale: 1, h: blocks ? 0.95 : 1.15 });
        }
      } else if (note.severity <= 2 && !this.railNear(mid, outside)) {
        // Straw bales lining the outside of tight corners.
        for (let k = -12; k <= 12; k += 2.4) {
          const i = clamp(Math.round(mid + k), 0, n - 1);
          const p = sideOf(i, outside, this.hw[i] + 1.5);
          if (!clearOf(p.x, p.z, ROAD_HALF + 1.0) || this.streetMouthAt(p.x, p.z)) continue;
          const rot = Math.atan2(this.dxs[i], this.dzs[i]);
          this.props.push({ kind: 'bale', ...p, rot, seed: i });
          this.addObstacle({ ...p, r: 0.6, kind: 'bale', scale: 1 });
        }
      }
      if (this.inTownIdx(mid)) continue;
      // The crowd knows where the action is: the signature corners and the big stops, both sides.
      if (note.moment || bigStop || note.shape === 'hairpin' || note.shape === 'acute') {
        this.crowd(mid, note.dir, 22 + Math.floor(rng() * 14), rng, hw);
        this.crowd(clamp(mid - 25, 0, n - 1), -note.dir, 10 + Math.floor(rng() * 8), rng, hw);
      } else if (note.severity <= 4 && crowdToggle++ % 2 === 0) this.crowd(mid, note.dir, 14 + Math.floor(rng() * 10), rng, hw);
    }
    // Crowd and boards around the start.
    this.crowd(this.startIndex + 6, 1, 18, rng, this.hw[this.startIndex]);
    this.crowd(this.startIndex + 6, -1, 18, rng, this.hw[this.startIndex]);
    this.crowd(this.finishIndex - 4, 1, 14, rng, this.hw[this.finishIndex]);
    for (let i = this.startIndex + 18; i < this.startIndex + 70; i += 9)
      for (const side of [-1, 1]) {
        const p = sideOf(i, side, this.hw[i] + 3.2);
        if (!clearOf(p.x, p.z, ROAD_HALF + 2.5)) continue;
        if (this.biome.family && (!this.standsAt(p.x, p.z, i, SIGN_GROUND) || this.streetMouthAt(p.x, p.z))) continue;
        this.props.push({ kind: 'board', ...p, rot: Math.atan2(this.xs[i] - p.x, this.zs[i] - p.z), seed: i });
      }
    // Fans at the jumps.
    for (const j of this.jumpAt) this.crowd(j + 18, rng() < 0.5 ? 1 : -1, 16, rng, this.hw[j]);
  }

  /** Era 2 (town-layout-2): in the mouth of a side street, on a plot or a parking spot (no bales or boards there). */
  private streetMouthAt(x: number, z: number): boolean {
    if (this.siteOn(x, z, 2)) return true;
    return this.fabric !== null && (this.fabricIndex.townFront(x, z, 4.5, true) || this.fabricIndex.covers(x, z, 0.4));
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

  /** Anything solid, or the oil and rails of a yard, within `r` of (x, z)? */
  private standsNear(x: number, z: number, r: number): boolean {
    for (const o of this.obstaclesNear(x, z, this.tmpObs)) if (o.box ? inObstacleBox(o, x, z, r + 0.2) : (o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + r + 0.15) ** 2) return true;
    return !!this.yards && this.yards.rails.length > 0 && onRails(this.yards.rails, x, z, 1);
  }

  /** Spectators to take away again, by place (see `callUpLost`). */
  private lost = new Set<string>();

  /** A group of spectators behind a tape line, on one side of index `i`. */
  private crowd(i: number, side: number, count: number, rng: () => number, hw = ROAD_HALF): void {
    const n = this.length;
    const span = 9 + count * 0.5;
    let tapeOff = hw + 5.5;
    // Era 2: only on ground people would stand on (roadside.ts).
    const era2 = !!this.biome.family;
    if (era2) {
      const stand = crowdStand(this, i, side, hw, span);
      if (!stand) return;
      side = stand.side;
      tapeOff = hw + stand.off;
    }
    let prev: { x: number; z: number } | null = null;
    for (let k = -span; k <= span; k += 3) {
      const j = clamp(Math.round(i + k), 0, n - 1);
      const x = this.xs[j] - this.dzs[j] * side * tapeOff;
      const z = this.zs[j] + this.dxs[j] * side * tapeOff;
      if (this.distanceToRoad(x, z) < tapeOff - 0.8 || this.blockedByStructure(x, z) || (era2 && (!this.standsAt(x, z, j, TAPE_GROUND) || this.streetMouthAt(x, z)))) {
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
      if (era2 && (!this.standsAt(x, z, j, CROWD_GROUND) || this.streetMouthAt(x, z))) continue;
      // Face roughly toward the road.
      const rot = Math.atan2(this.xs[j] - x, this.zs[j] - z) + (rng() - 0.5) * 0.8;
      this.props.push({ kind: 'spectator', x, z, rot, seed: Math.floor(rng() * 1e6) });
      this.addObstacle({ x, z, r: 0.3, kind: 'person', scale: 1 });
      const near = this.nearestIndex(x, z);
      if (this.heightAt(x, z) < this.ys[near < 0 ? j : near] - LOST_BELOW) this.lost.add(`${x},${z}`);
    }
  }

  /**
   * Takes away the spectators at the foot of a cliff, out of sight of the road. Only once all else stands:
   * trees and rocks are scattered round them, and would all land elsewhere.
   */
  private callUpLost(): void {
    if (!this.lost.size) return;
    const gone = (o: Obstacle) => o.kind === 'person' && this.lost.has(`${o.x},${o.z}`);
    this.props = this.props.filter((p) => p.kind !== 'spectator' || !this.lost.has(`${p.x},${p.z}`));
    this.obstacles = this.obstacles.filter((o) => !gone(o));
    for (const [k, list] of this.obsGrid) if (list.some(gone)) this.obsGrid.set(k, list.filter((o) => !gone(o)));
  }

  /** Fit ground by `rule`, seen from sample j and from whichever stretch of road is nearest. */
  private standsAt(x: number, z: number, j: number, rule: GroundRule): boolean {
    const near = this.nearestIndex(x, z);
    return evenGround(this, x, z, j, rule) && (near < 0 || evenGround(this, x, z, near, rule));
  }

  /** A house, wall or ravine is here. */
  private blockedByStructure(x: number, z: number): boolean {
    if (this.siteOn(x, z, 3)) return true;
    for (const o of this.obstaclesNear(x, z, this.tmpObs)) if ((o.kind === 'house' || o.kind === 'wall') && ((o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + 0.8) ** 2 || (!!this.biome.family && inObstacleBox(o, x, z, 0.8)))) return true;
    for (const br of this.bridges) if ((x - br.cx) ** 2 + (z - br.cz) ** 2 < (br.half + 6) ** 2) return true;
    if (this.wetAt(x, z, 1.5)) return true;
    return this.nearTunnel(x, z) || (this.fords.length > 0 && this.inFord(x, z));
  }

  /** The even slope that gives the stage its net climb. */
  private climbRamp(): { x: number; z: number; ux: number; uz: number; len: number } {
    // A descent is the same land as the climb it was built from: the ramp
    // runs from the bottom up.
    const i0 = this.spec.reverse ? this.finishIndex : this.startIndex;
    const i1 = this.spec.reverse ? this.startIndex : this.finishIndex;
    const ux = this.xs[i1] - this.xs[i0];
    const uz = this.zs[i1] - this.zs[i0];
    const len = Math.hypot(ux, uz) || 1;
    return { x: this.xs[i0], z: this.zs[i0], ux: ux / len, uz: uz / len, len };
  }

  /**
   * Rated roads: long hills are raised under the road, as big as it takes for
   * it to climb what its level asks.
   */
  private fitRelief(levels: Levels): void {
    if (this.spec.climb) this.ramp = this.climbRamp();
    const swell = fitSwell((a) => {
      this.biome.swell = a;
      this.switchBase = null;
      // Crests before corners add to it (on a copy of the calls).
      const ys = this.roadProfile();
      crestsBeforeCorners(ys, this.notes.map((n) => ({ ...n })), this.spec.elevation, this.spec.seed, (i) => i < this.startIndex + 60 || i > this.finishIndex - 40);
      rhythm(ys, levels.hills, this.spec.seed, (p, q) => this.openRoad(p, q));
      return climbingPerKm(softenCrests(ys, levels.hills, gradeEase(this.biome.roadKind)), this.startIndex, this.finishIndex);
    }, HILL_LEVELS[levels.hills].target, STAGE_SWELL);
    this.biome.swell = swell;
    this.switchBase = null;
    this.ramp = null;
  }

  /**
   * Rated roads: the layout is tried, rated, and laid again, steering harder
   * toward the level, until it turns as much as its twistiness level asks and
   * is as long as the stage should be. The same spec always takes the same tries.
   */
  private layRatedRoad(levels: Levels): void {
    const target = TWIST_LEVELS[levels.twist].target;
    let aim = 1;
    let best = { aim, attempt: 0, miss: Infinity };
    let laid = -1;
    const tries: number[] = [];
    for (let attempt = 0; attempt < 16; attempt++) {
      tries.push(this.worksTry);
      this.generateCentreline(aim, attempt);
      laid = attempt;
      const finish = this.runOutAt + 50;
      const got = this.sites.length ? this.turningBetweenSites(finish) ?? target : turningPerKm(this.dxs, this.dzs, this.startIndex, finish);
      const short = finish - this.startIndex < this.spec.length - 150;
      const onLevel = twistLevelFor(got) === levels.twist && !short;
      // The twisty levels promise hairpins or acute turns (where the land allows).
      const sharp = this.notes.filter((n) => n.shape === 'hairpin' || n.shape === 'acute').length;
      const dull = sharp < (levels.twist >= 4 ? levels.twist - 2 : 0);
      // The works it was to have, or most of them.
      const works = this.sites.length > 0;
      const built = this.sites.reduce((a, s) => a + s.xs.length, 0) / Math.max(1, finish - this.startIndex);
      const few = this.spec.sites ? clamp(0.5 - built, 0, 0.5) * 3 : 0;
      const long = works ? clamp((finish - this.startIndex - this.spec.length - 450) / 400, 0, 2) : 0;
      const miss = long + few * (works ? 2 : 1) + Math.abs(Math.log((got + 1) / (target + 1))) * (works ? 0.4 : 1) + (onLevel ? 0 : works ? 0.3 : 1) + (short ? 2 : 0) + (dull && !works ? 0.5 : 0);
      if (miss < best.miss) best = { aim, attempt, miss };
      if (few > 0.06 && attempt % 2 && best.miss > 0.25) this.worksTry++;
      // (By the sea the road often can't turn that sharply: don't keep trying.)
      // (With works most of the stage is theirs: the road between them matters less.)
      if (works && !short && few < 0.01 && !long && attempt >= 3) break;
      if (works && best.miss < (attempt >= 8 ? 1 : attempt >= 1 ? 0.45 : 0)) break;
      if (onLevel && !long && few < (attempt < 6 ? 0.01 : 0.4) && (!dull || (this.coast && attempt >= 5))) break;
      // Gentler steps as it goes: the layout answers the steering only roughly.
      aim = clamp(aim * clamp(((target + 1) / (got + 1)) ** (attempt < 5 ? 0.9 : 0.5), 0.6, 1.7), 0.35, 3);
    }
    if (laid !== best.attempt) {
      this.worksTry = tries[best.attempt];
      this.generateCentreline(best.aim, best.attempt);
    }
  }

  /** Degrees per km the road turns outside its sites, or null where hardly any lies outside. */
  private turningBetweenSites(finish: number): number | null {
    let deg = 0;
    let m = 0;
    for (let i = this.startIndex + 5; i < finish; i += 5) {
      if (this.siteOf(i, 5)) continue;
      m += 5;
      deg += (this.turnOver(i - 5, i) * 180) / Math.PI;
    }
    return m > 700 ? (deg * 1000) / m : null;
  }

  // ---------------------------------------------------------------- centreline
  /** @param aim, attempt: how hard to steer toward the level, and which try (see layRatedRoad) */
  private generateCentreline(aim: number, attempt: number): void {
    // Start over, if this is another try.
    for (const list of [this.xs, this.zs, this.dxs, this.dzs, this.notes, this.crossings]) list.length = 0;
    this.switchbacks = null;
    this.sites = [];
    // Later tries also take another path.
    const layout = this.spec.seed ^ Math.imul(attempt >> 1, 0x6a09e667);
    const spec = this.spec;
    const rng = mulberry32(layout);
    let target = 80 + spec.length + 15;
    const spacing = ratedSpacing(this.levels.hills);
    const conflictR = spacing.apart;
    const hash = new Map<number, number[]>();
    const key = (x: number, z: number) => (Math.floor(x / 50) + 1000) * 4096 + (Math.floor(z / 50) + 1000);

    // Where the village should be, so the road is laid out as its street.
    const lo = this.startIndex + 140;
    const hi = Math.round(target + 50 - 140);
    const villageAt = spec.town >= 0 && hi - lo > 300 ? Math.round(lo + (hi - lo - 260) * spec.town) : -1;
    this.plannedTown = villageAt >= 0 ? [villageAt, villageAt + 260] : null;
    const full = this.fullness;
    const planner = new RoadPlanner(layout, { twist: spec.twist, elevation: spec.elevation, village: this.plannedTown, length: target, start: 80, levels: this.levels, ...(full ? { dense: denseHook(() => full), give: aim < 1 ? clamp((1 - aim) * 2.5, 0, 1) : 0, turnBack: full.shape === 'town' || full.shape === 'onsen' ? (pos: number) => streamTurnBack(full, pos) : undefined } : {}) });
    // Rated roads may run closer beside themselves: the legs of a tight hairpin
    // stay near for longer than the sweeping roads of before ever did.
    const beside = spacing.beside;
    const recentFor = spacing.recent;
    /** Degrees per km the road has turned from the start straight on (rated roads). */
    const turningSoFar = (): number | undefined => {
      if (xs.length < 380) return undefined;
      let sum = 0;
      for (let i = 85; i < xs.length; i += 5) sum += Math.abs(headings[i] - headings[i - 5]);
      return (sum * (180 / Math.PI) * 1000) / (xs.length - 80) / aim;
    };

    let x = 0;
    let z = 0;
    let h = 0;
    const meanDir = 0;
    const xs = this.xs;
    const zs = this.zs;
    const headings: number[] = [];
    const coast = this.coast;

    const widest = Math.max(beside, conflictR);
    const conflicts = (px: number, pz: number, idx: number): boolean => {
      const cx = Math.floor(px / 50);
      const cz = Math.floor(pz / 50);
      for (let i = -2; i <= 2; i++)
        for (let j = -2; j <= 2; j++) {
          // (Asked for every metre of every try: squares and points out of reach are left out first.)
          const ex = Math.max(0, (cx + i) * 50 - px, px - (cx + i + 1) * 50);
          const ez = Math.max(0, (cz + j) * 50 - pz, pz - (cz + j + 1) * 50);
          if (ex * ex + ez * ez > widest * widest) continue;
          const list = hash.get((cx + i + 1000) * 4096 + (cz + j + 1000));
          if (!list) continue;
          for (const k of list) {
            const ddx = xs[k] - px;
            const ddz = zs[k] - pz;
            const dd = ddx * ddx + ddz * ddz;
            if (dd >= widest * widest) continue;
            // Recent road may be close (a hairpin's legs), but never on top of
            // this: a tight run of corners must not loop back across itself.
            const recent = k > idx - recentFor;
            if (recent && k > idx - 45) continue;
            // Leaving the top of the switchbacks, their legs are close by on purpose.
            const sw = this.switchbacks;
            if (sw && idx < sw.b + 220 && k >= sw.a - 120 && k <= sw.b) continue;
            const r = recent ? beside : conflictR;
            if (dd < r * r) return true;
          }
        }
      return false;
    };
    /** Too close to itself, or to the sea. */
    const blocked = (px: number, pz: number, idx: number) => conflicts(px, pz, idx) || (!!coast && coast.inland(px, pz) < SHORE_KEEP) || (this.sites.length > 0 && this.crowdsSite(px, pz, idx));
    /** Within `r` of the road up to 60 samples before `idx`. */
    const nearStage = (px: number, pz: number, idx: number, r: number): boolean => {
      const cx = Math.floor(px / 50);
      const cz = Math.floor(pz / 50);
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const k of hash.get((cx + i + 1000) * 4096 + (cz + j + 1000)) ?? [])
            if (k < idx - 60 && (xs[k] - px) ** 2 + (zs[k] - pz) ** 2 < r * r) return true;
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
    // Where the switchbacks should start, if the stage has any.
    // Shore to summit: along the beach at first, then away from the sea and up into the hills.
    const leaveAt = coast && spec.coast?.until !== undefined ? 80 + Math.round(spec.length * spec.coast.until) : Infinity;
    // Driven the other way, the shore comes at the end.
    let reversed = false;
    const onShore = () => !!coast && (reversed || xs.length < leaveAt);
    const inland = coast ? -coast.side * 0.95 : 0;
    let switchAt = spec.switchbacks !== undefined && (!coast || leaveAt < Infinity) ? 80 + Math.round(spec.length * spec.switchbacks) : Infinity;

    /** A ladder of hairpins from here: legs run across the heading, each one higher. */
    const buildSwitchbacks = (): boolean => {
      const start = xs.length;
      const saved = { x, z, h, notes: this.notes.length };
      const h0 = h;
      const side = rng() < 0.5 ? 1 : -1;
      const width = this.levels.hairpins;
      const bend = width === 'tight' ? 'tight' : width === 'open' ? 'open' : undefined;
      const R = bend === 'tight' ? 15 : bend === 'open' ? 24 : 18;
      const LEG = 85;
      const turns: number[] = []; // sample at the middle of each hairpin
      let ok = true;
      const go = (steps: number, turn: number) => {
        for (let s = 0; s < steps && ok; s++) {
          push(x, z, h);
          h += turn / steps;
          x += Math.sin(h);
          z += Math.cos(h);
          // The road may run close to itself here, but not to anything earlier.
          if (s % 3 === 0 && conflicts(x, z, start)) ok = false;
        }
      };
      const corner = (radius: number, angle: number, severity: number, dir: number, shape?: 'hairpin') => {
        this.notes.push({ index: xs.length, dir: -dir as -1 | 1, severity, length: Math.round(Math.abs(angle) * radius), shape, ...(shape && bend ? { bend } : {}) });
        go(Math.round(Math.abs(angle) * radius), angle * dir);
      };
      corner(26, Math.PI / 2, 3, side);
      go(LEG / 2, 0);
      for (let k = 0; k < 4; k++) {
        const mid = xs.length + Math.round((Math.PI * R) / 2);
        corner(R, Math.PI, 1, k % 2 ? side : -side, 'hairpin');
        turns.push(mid);
        go(k === 3 ? LEG / 2 : LEG, 0);
      }
      corner(26, Math.PI / 2, 3, -side);
      // A run straight on, away from the slope.
      go(110, 0);
      if (!ok) {
        popTo(start);
        ({ x, z, h } = saved);
        this.notes.length = saved.notes;
        return false;
      }
      const ux = Math.sin(h0);
      const uz = Math.cos(h0);
      const legs: Span[] = [];
      let from = start;
      for (const t of turns) {
        legs.push({ a: from, b: t });
        from = t + 1;
      }
      legs.push({ a: from, b: xs.length - 1 });
      const depth = (xs[xs.length - 1] - xs[start]) * ux + (zs[zs.length - 1] - zs[start]) * uz;
      this.switchbacks = {
        a: start,
        b: xs.length - 1,
        legs,
        x: xs[start] + ux * depth * 0.5,
        z: zs[start] + uz * depth * 0.5,
        ux,
        uz,
        rise: (xs.length - start) * 0.075,
        depth,
      };
      return true;
    };

    /**
     * A loop that brings the road back over itself: a long straight, a wide
     * three-quarter turn, and a straight that crosses the first one square on
     * (on a bridge, the heights are parted later). Built whole or not at all.
     */
    let loopAt = (spec.crossings ?? 0) > 0 ? 80 + Math.round(spec.length * (0.28 + mulberry32(spec.seed * 7 + 3)() * 0.3)) : Infinity;
    const buildLoop = (): boolean => {
      const start = xs.length;
      const saved = { x, z, h, notes: this.notes.length };
      const R = 50 + rng() * 26;
      const L = R + 100 + rng() * 30;
      const side = rng() < 0.5 ? 1 : -1;
      let ok = true;
      const go = (steps: number, turn: number) => {
        for (let s = 0; s < steps && ok; s++) {
          push(x, z, h);
          h += turn / steps;
          x += Math.sin(h);
          z += Math.cos(h);
          // Its own legs cross on purpose; nothing earlier may be near.
          if (s % 3 === 0 && (conflicts(x, z, start) || (coast && coast.inland(x, z) < SHORE_KEEP))) ok = false;
        }
      };
      go(Math.round(L), 0);
      const turn = Math.round(1.5 * Math.PI * R);
      this.notes.push({ index: xs.length, dir: -side as -1 | 1, severity: R < 70 ? 4 : 5, length: turn, extra: 'LONG' });
      go(turn, 1.5 * Math.PI * side);
      const second = xs.length;
      go(Math.round(R + 125), 0);
      if (!ok) {
        popTo(start);
        ({ x, z, h } = saved);
        this.notes.length = saved.notes;
        return false;
      }
      // Where the legs cross.
      let best = Infinity;
      let a = -1;
      let b = -1;
      for (let i = start; i < start + L; i++)
        for (let j = second; j < xs.length; j++) {
          const d = (xs[i] - xs[j]) ** 2 + (zs[i] - zs[j]) ** 2;
          if (d < best) {
            best = d;
            a = i;
            b = j;
          }
        }
      this.crossings.push({ a, b, up: b, low: a });
      return true;
    };

    /** The run-out past the finish: straight on (along the shore by the sea).
     *  False if it would run into the stage, so the road must go another way. */
    const runOut = (check: boolean): boolean => {
      const from = xs.length;
      const saved = { x, z, h };
      for (let i = 0; i < RUN_OUT; i++) {
        // Bend back along the shore rather than running into the sea.
        const along = reversed ? Math.PI : 0;
        if (onShore()) h -= clamp(Math.atan2(Math.sin(h - along), Math.cos(h - along)), -0.025, 0.025);
        push(x, z, h);
        x += Math.sin(h);
        z += Math.cos(h);
        if (check && i > 4 && (nearStage(x, z, xs.length, 30) || this.crowdsSite(x, z, xs.length))) {
          popTo(from);
          ({ x, z, h } = saved);
          return false;
        }
      }
      return true;
    };
    // Hand-made sites (sites.ts): each set down whole when its turn comes, wherever there is room.
    if (spec.sites) this.schedule ??= scheduleSites(spec.seed, this.biome.id, spec.length, spec.sites, spec.works);
    const plan = this.schedule && { sites: this.schedule.sites.slice(), gaps: this.schedule.gaps.slice() };
    let nextSite = 0;
    let siteDue = plan?.sites.length ? 80 + plan.gaps[0] : Infinity;
    let siteTries = 0;
    let siteSum = 0;
    /** Is there room for a works laid out so from here on, and a way on beyond it? `atSea`: it makes its own shore. */
    const siteFits = (w: Works, start: number, rects: SiteRect[], claim: SiteRect, atSea = false): boolean => {
      const f = { x, z, rot: h };
      const m = w.way.xs.length - 1;
      const out = toWorldAt(f, w.way.xs[m], w.way.zs[m]);
      const oh = w.way.heads[m] + h;
      const there = (q: SiteRect): SiteRect => ({ ...q, ...toWorldAt(f, q.x, q.z), rot: q.rot + h });
      const rough = { a: start, b: start + m, claim: there(claim), rects: rects.map(there) };
      for (const q of rough.rects) {
        const reach = Math.hypot(q.hw, q.hd);
        for (const e of this.sites) if (fromSite(e, q.x, q.z, reach + 45) < reach + 45) return false;
        if (coast && !atSea)
          for (const a of [-1, 0, 1]) for (const e of [-1, 0, 1]) {
            const [c, n] = [Math.cos(q.rot), Math.sin(q.rot)];
            if (coast.inland(q.x + a * q.hw * c + e * q.hd * n, q.z - a * q.hw * n + e * q.hd * c) < SHORE_KEEP + 3) return false;
          }
      }
      for (let k = 0; k < start; k += 3) if (this.crowdsSite(xs[k], zs[k], k, [rough])) return false;
      // Room to go on beyond it, and a way on from there to open land.
      const free = (px: number, pz: number) => !blocked(px, pz, start + 100000) && fromSite(rough, px, pz, 30) >= 30;
      for (let d = 10; d <= 90; d += 10) {
        const [px, pz] = [out.x + Math.sin(oh) * d, out.z + Math.cos(oh) * d];
        if (blocked(px, pz, start + 100000) || this.crowdsSite(px, pz, start + m + d, [rough])) return false;
      }
      const [ex, ez] = [out.x + Math.sin(oh) * 90, out.z + Math.cos(oh) * 90];
      return [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2].some((e) => {
        const g = oh + e;
        if (Math.abs(Math.atan2(Math.sin(g - meanDir), Math.cos(g - meanDir))) > (siteTries > 20 ? 2.6 : 1.7)) return false;
        for (let d = 15; d <= 380; d += 15) if (!free(ex + Math.sin(g) * d, ez + Math.cos(g) * d)) return false;
        return true;
      });
    };
    /** Works `own` becomes the road from sample `start` on. */
    const takeSite = (own: SitePlan, start: number): void => {
      const m = own.xs.length - 1;
      const s = placeSite(own, start, x, z, h);
      for (let k = 0; k <= m; k++) push(s.xs[k], s.zs[k], s.heads[k]);
      h = s.heads[m];
      x = s.xs[m] + Math.sin(h);
      z = s.zs[m] + Math.cos(h);
      this.sites.push(s);
      this.notes.push(...s.notes);
    };
    /** Road straight on from here in these legs. False: something is in its way. */
    const layLegs = (legs: ShoreRun['legs']): boolean => {
      for (const l of legs) {
        if (Math.abs(l.turn) > 0.18) this.notes.push({ index: xs.length, dir: l.turn > 0 ? -1 : 1, severity: 3, length: l.len });
        for (let i = 0; i < l.len; i++) {
          if (i % 3 === 0 && blocked(x, z, xs.length)) return false;
          push(x, z, h);
          h += l.turn / l.len;
          x += Math.sin(h);
          z += Math.cos(h);
        }
      }
      return true;
    };
    /** A works at the water: the road up to it, and all of it. */
    const layAtShore = (kind: SiteKind, o: SiteOptions): boolean => {
      const saved = { len: xs.length, x, z, h, notes: this.notes.length };
      const back = (): false => {
        popTo(saved.len);
        ({ x, z, h } = saved);
        this.notes.length = saved.notes;
        return false;
      };
      const len = siteTries > 9 ? Math.max(kind === 'brickquay' ? 460 : 560, Math.round(o.len * (siteTries > 22 ? 0.6 : 0.8))) : o.len;
      const q = stream(o.seed, 0x54e + siteTries);
      const run = shoreRun(coast!, kind, x, z, h, len * 0.62, q());
      if (!run) return false;
      if (!layLegs(run.legs)) return back();
      const start = xs.length;
      const v: SiteOptions = { ...o, len, hills: false, seed: o.seed + (siteTries >> 2) + this.worksTry * 101, mirror: coast!.side === 1, shore: run.shore };
      const w = planWorks({ kind, ...v });
      if (!w || !siteFits(w, start, w.core, boundsOf(w.core), true)) return back();
      const own = planSite(kind, v)!;
      if ((own.past.open.length && siteTries < 24) || !siteFits(w, start, own.rects, own.claim, true)) return back();
      takeSite(own, start);
      return true;
    };
    /** Site number `nextSite` from here on. False if nothing of it fits. */
    const layPlannedSite = (): boolean => {
      const { o } = plan!.sites[nextSite];
      let { kind } = plan!.sites[nextSite];
      // (One between them found no room: two of a kind would follow each other.)
      if (!spec.works && this.sites.at(-1)?.kind === kind) kind = spareKind(this.biome.id, o.seed, (k) => k === kind || k === plan!.sites[nextSite + 1]?.kind) ?? kind;
      // (At the water only where there is a shore, and the road brought alongside it.)
      if (HARBOR.has(kind)) {
        if (coast && onShore() && !reversed) return layAtShore(kind, o);
        kind = SITE_KINDS[this.biome.id].map(([k]) => k).find((k) => !HARBOR.has(k) && k !== 'quarry' && k !== this.sites.at(-1)?.kind)!;
      }
      // (Among harbor works the road runs by the sea: inland first, where there is room for one that lies there.)
      const from = { len: xs.length, x, z, h, notes: this.notes.length };
      const back = (): false => {
        popTo(from.len);
        ({ x, z, h } = from);
        this.notes.length = from.notes;
        return false;
      };
      const near = coast && onShore() && !reversed && SITE_KINDS[this.biome.id].some(([k]) => HARBOR.has(k)) ? INLAND - coast.inland(x, z) : 0;
      if (near > 0 && !layLegs(inlandRun(coast!, h, near, siteTries))) return back();
      const start = xs.length;
      // The way it was planned, turned over, and (where it stays stuck) the short version.
      const again = { ...o, seed: o.seed + (siteTries >> 2) + this.worksTry * 101, len: siteTries > (o.len > 1500 ? 5 : 9) ? Math.max(260, Math.round(o.len * (siteTries > 22 ? 0.45 : o.len > 1500 && siteTries <= 12 ? 0.8 : 0.62))) : o.len };
      const turned = { ...again, mirror: !o.mirror };
      // (By the sea the one that keeps nearer to the shore first.)
      let first = [again, turned];
      const guess = coast && planWorks({ kind, ...again });
      if (guess) {
        // (Turned over is the same way on the other side.)
        const m = guess.way.xs.length - 1;
        const inland = (side: 1 | -1) => {
          const f = { x, z, rot: h };
          const g = h + guess.way.heads[m] * side;
          const [p, q] = [toWorldAt(f, guess.way.xs[m] * side, guess.way.zs[m]), toWorldAt(f, guess.way.xs[m >> 1] * side, guess.way.zs[m >> 1])];
          return coast.inland(p.x, p.z) + coast.inland(p.x + Math.sin(g) * 150, p.z + Math.cos(g) * 150) + coast.inland(q.x, q.z);
        };
        if (inland(-1) < inland(1)) first = [turned, again];
      }
      for (const v of first) {
        const w = planWorks({ kind, ...v });
        if (!w) continue;
        // (Its ground first; all the rest of it only where that fits.)
        if (!siteFits(w, start, w.core, boundsOf(w.core))) continue;
        const own = planSite(kind, v)!;
        // (With a way past the markers that nothing would shut: another one.)
        if (own.past?.open.length && siteTries < 24) continue;
        if (!siteFits(w, start, own.rects, own.claim)) continue;
        takeSite(own, start);
        return true;
      }
      return back();
    };
    let outTries = 0;
    let done = false;
    type Undo = { len: number; x: number; z: number; h: number; siteSum: number; notes: number; stack: typeof stack; tries: number; end: number };
    let undo = null as Undo | null;
    let undone = 0;
    const asked = target;
    while (fails < 400) {
      // Found room so late that one more would make the stage far too long: it goes without.
      if (siteSum > spec.length * 0.5 && siteDue < Infinity && Math.max(siteDue, xs.length) + (this.sites.at(-1)?.xs.length ?? 0) + 110 > asked + SITE_LATE) {
        siteDue = Infinity;
        target = Math.max(asked, xs.length + 110);
      }
      // Boxed in behind the last one after all: that one goes, and is laid again some other way.
      if (undo && fails > 50 && undone < 8) {
        const u: Undo = undo;
        undo = null;
        undone++;
        popTo(u.len);
        ({ x, z, h, siteSum } = u);
        this.sites.pop();
        this.notes.length = u.notes;
        stack.push(...u.stack);
        nextSite--;
        siteTries = u.tries + 4;
        siteDue = xs.length;
        fails = 0;
        continue;
      }
      if (undo && xs.length > undo.end + 160) undo = null;
      if (xs.length >= siteDue) {
        const was: Undo = { len: xs.length, x, z, h, siteSum, notes: this.notes.length, stack: stack.slice(), tries: siteTries, end: 0 };
        const laid = layPlannedSite();
        if (laid) undo = { ...was, end: xs.length };
        // (One that is only to fill up is not worth as many tries: each lays out a works.)
        if (laid || ++siteTries > (nextSite >= this.schedule!.sites.length ? 14 : 40)) {
          if (laid) {
            // Nothing before this may be torn up again.
            stack.length = 0;
            fails = 0;
          }
          nextSite++;
          siteTries = 0;
          // Lateness (and a shorter version) is made up for by the road up to the next one.
          siteSum += laid ? this.sites[this.sites.length - 1].xs.length : 0;
          // (Laid in short versions for want of room, or not at all: one more, or the stage would be mostly road.)
          const lack = spec.length * 0.6 - siteSum;
          if (nextSite === plan!.sites.length && nextSite < this.schedule!.sites.length + 2 && !spec.works && siteSum < spec.length * 0.52) {
            const at = SITE_KINDS[this.biome.id].map(([q]) => q).filter((q) => q !== 'quarry' && q !== this.sites.at(-1)?.kind);
            const o = this.schedule!.sites[0].o;
            plan!.sites.push({ kind: at[(spec.seed + nextSite) % at.length], o: { ...o, seed: o.seed + 7717 * (nextSite + 1), len: clamp(lack, 420, 2000), others: [] } });
            plan!.gaps.splice(nextSite, 0, 110);
          }
          siteDue = nextSite < plan!.sites.length ? Math.max(xs.length + 80, 80 + siteSum + plan!.gaps.slice(0, nextSite + 1).reduce((a, g) => a + g, 0)) : Infinity;
          target = Math.max(target, xs.length + (siteDue < Infinity ? 200 : 110));
          continue;
        }
        // No room here: come up to it another way, and after a while a little later.
        if (siteTries % 5 === 0) siteDue += 25;
        target = Math.max(target, siteDue + 200);
        if (stack.length) {
          const k = Math.min(stack.length, 1 + Math.floor(rng() * (siteTries > 10 ? 4 : 2)));
          const e = stack[stack.length - k];
          stack.length -= k;
          popTo(e.len);
          x = e.x;
          z = e.z;
          h = e.h;
          this.notes.length = e.notes;
        } else siteDue = xs.length + 25;
        continue;
      }
      if (xs.length >= target) {
        // The finish and the road just past it must be clear of the stage.
        if (runOut(outTries < 30)) {
          done = true;
          break;
        }
        outTries++;
        if (stack.length === 0) continue;
        const k = Math.min(stack.length, 1 + Math.floor(rng() * 3));
        const e = stack[stack.length - k];
        stack.length -= k;
        popTo(e.len);
        x = e.x;
        z = e.z;
        h = e.h;
        this.notes.length = e.notes;
        continue;
      }
      const ahead = coast && !onShore() ? inland : meanDir;
      if (xs.length >= switchAt && !onShore() && Math.abs(Math.atan2(Math.sin(h - ahead), Math.cos(h - ahead))) < 1) {
        if (buildSwitchbacks()) {
          switchAt = Infinity;
          // Nothing before this may be torn up again.
          stack.length = 0;
          fails = 0;
        } else switchAt = xs.length + 120 > target - 750 ? Infinity : xs.length + 120;
      }
      if (xs.length >= loopAt && !onShore()) {
        if (xs.length < target - 750 && buildLoop()) {
          loopAt = Infinity;
          stack.length = 0;
          fails = 0;
          continue;
        }
        loopAt = xs.length + 150 > target - 900 ? Infinity : xs.length + 150;
      }
      if (fails >= 40 && stack.length > 0 && backtracks < 400) {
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

      // Which way: back toward the way the stage runs if it has wandered off.
      let drift = h - meanDir;
      if (coast && onShore()) {
        let aim = Math.atan2(coast.roadX(z + 120) - x, 120);
        // (Come out of a works far from the shore, it goes back there by and by, not round the works.)
        if (this.sites.length) aim = clamp(aim, -1.15, 1.15);
        drift = Math.atan2(Math.sin(h - aim), Math.cos(h - aim));
      } else if (coast) drift = Math.atan2(Math.sin(h - inland), Math.cos(h - inland));
      let pdir: 1 | -1;
      if (Math.abs(drift) > (onShore() ? 0.45 : 1.2)) pdir = drift > 0 ? -1 : 1;
      else pdir = rng() < 0.5 + (lastDir === 1 ? -0.15 : 0.15) ? 1 : -1;
      if (fails > 0 && fails % 2 === 1) pdir = -pdir as 1 | -1;
      const piece = planner.next(xs.length, pdir, {
        // On the coast no corner turns further than is needed to line up again.
        maxAngle: onShore() ? Math.max(0.25, Math.abs(drift) + 0.6) : undefined,
        simple: fails > 8,
        // Near the end of a rated stage, no long straight to run it far over length.
        noLong: onShore() || xs.length > target - 450 || !!plan?.sites.length,
        turning: turningSoFar(),
      });
      if (plan) cutPiece(piece, Math.min(siteDue, target) - startLen);
      let ok = true;
      for (let s = 0; s < piece.curv.length && ok; s++) {
        push(x, z, h);
        h += piece.curv[s];
        x += Math.sin(h);
        z += Math.cos(h);
        if (blocked(x, z, xs.length)) ok = false;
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
      lastDir = pdir;
      stack.push({ len: startLen, x: sx, z: sz, h: sh, notes: this.notes.length });
      for (const c of piece.corners) this.notes.push(cornerNote(startLen, c));
      this.notes.push(...eventNotes(startLen, piece.events));
      planner.placed(piece, startLen);
    }
    if (!done) runOut(false);
    this.calm = planner.calmRanges();
    if (spec.reverse) {
      // Turn it all round: the finish straight leads to the start now, and the
      // run-up becomes the approach to a new finish straight beyond it.
      const N = xs.length;
      const rx = xs.slice().reverse();
      const rz = zs.slice().reverse();
      const rh = headings.slice().reverse().map((a) => a + Math.PI);
      popTo(0);
      for (let k = 0; k < N; k++) push(rx[k], rz[k], rh[k]);
      for (const nt of this.notes) {
        nt.index = N - (nt.index + nt.length);
        nt.dir = -nt.dir as -1 | 1;
      }
      this.notes.reverse();
      const sw = this.switchbacks as Switchbacks | null;
      if (sw) {
        [sw.a, sw.b] = [N - 1 - sw.b, N - 1 - sw.a];
        sw.legs = sw.legs.map((l) => ({ a: N - 1 - l.b, b: N - 1 - l.a })).reverse();
      }
      for (const c of this.crossings) [c.a, c.b, c.up, c.low] = [N - 1 - c.b, N - 1 - c.a, N - 1 - c.up, N - 1 - c.low];
      h = rh[N - 1];
      x = rx[N - 1] + Math.sin(h);
      z = rz[N - 1] + Math.cos(h);
      reversed = true;
      if (!runOut(true)) runOut(false);
    }
    this.runOutAt = xs.length - RUN_OUT;
    // On from there to the stop control and out to the road it meets: it
    // turns aside from anything in its way, and ends early if boxed in.
    for (let i = 0; i < BEYOND; i++) {
      const look = (hd: number, r: number) => {
        for (const d of [12, 24, 36]) {
          const px = x + Math.sin(hd) * d;
          const pz = z + Math.cos(hd) * d;
          if (nearStage(px, pz, xs.length, r) || (this.sites.length > 0 && this.sites.some((s) => fromSite(s, px, pz, 14) < 14)) || (coast && coast.inland(px, pz) < SHORE_KEEP * 0.5)) return false;
        }
        return true;
      };
      if (!look(h, 34)) {
        let turned = false;
        // Turn aside; squeeze past nearer if it must.
        for (const r of [34, 22])
          for (let k = 1; k <= 12 && !turned; k++)
            for (const sgn of [1, -1])
              if (look(h + sgn * k * 0.12, r)) {
                h += sgn * Math.min(0.06, k * 0.12);
                turned = true;
                break;
              }
        if (!turned) break;
      }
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

  /** How far the road turns (radians) from sample a to sample b. */
  private turnOver(a: number, b: number): number {
    a = clamp(a, 0, this.length - 1);
    b = clamp(b, 0, this.length - 1);
    return Math.abs(Math.atan2(this.dxs[a] * this.dzs[b] - this.dzs[a] * this.dxs[b], this.dxs[a] * this.dxs[b] + this.dzs[a] * this.dzs[b]));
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
      // Ditches come and go: deep in places, nearly none in others.
      const dk = smoothstep(-0.25, 0.45, fbm(i / 140, 7.1, seed + 53, 2));
      this.ditchD[i] = s.ditch * (0.15 + dk * 1.15);
    }
    for (const q of this.sites)
      for (let i = Math.max(0, q.a - 40); i <= Math.min(n - 1, q.b + 40); i++) {
        const k = smoothstep(40, 4, Math.max(q.a - i, i - q.b));
        this.hw[i] = lerp(this.hw[i], q.hw[clamp(i - q.a, 0, q.hw.length - 1)], k);
        this.ditchD[i] *= 1 - k;
        this.rough[i] *= 1 - k;
      }
    this.layStone();
  }

  /** Old quarters: how much of a stone street each sample is (stoneStreet.ts); null without one. */
  private stone: Float32Array | null = null;
  private stonePinches: number[] = [];

  /** The stone streets' own width, no ditches, no broken road. */
  private layStone(): void {
    const full = this.fullness;
    if (!full?.districts.some((d) => isOld(d.kind))) return;
    const sh = { road: this, districtAt: (i: number) => districtAt(full, i), density: (i: number) => densityAt(full, i) };
    const paved = (i: number) => i >= 0 && i < this.length && pavedAt(sh, i);
    const K = (this.stone = stoneWeights(paved, 0, this.length));
    if (!K) return;
    const gates = [this.startIndex, this.finishIndex, ...this.checkpoints];
    const w = stoneWidths(this, 0, this.length, this.spec.seed, paved, (i) => gates.some((g) => Math.abs(g - i) < 90));
    this.stonePinches = w.pinches;
    for (let i = 0; i < this.length; i++) {
      if (!K[i]) continue;
      let half = w.half[i];
      for (const mark of [this.finishIndex, ...this.checkpoints]) half = easeToGantry(half, i, mark);
      this.hw[i] = lerp(this.hw[i], easeFromStart(half, i, this.startIndex), K[i]);
      this.rough[i] *= 1 - K[i];
      this.ditchD[i] *= 1 - K[i];
    }
  }

  /** The cells of the terrain drawn finer round a stone street, under its paving and creeks. */
  fineGround: FineGround | null = null;

  private layFine(): void {
    // (P1: under the forecourts of every town, not only along the stone streets.)
    if (!this.stone && !this.fabric) return;
    if (this.stone) this.meshY = (x, z, y) => this.stoneMesh(x, z, y);
    this.fineGround = new FineGround(
      this,
      (px, pz) => {
        const gi = Math.round((px - this.ox) / CELL);
        const gj = Math.round((pz - this.oz) / CELL);
        return gi < 0 || gj < 0 || gi >= this.nx || gj >= this.nz ? NaN : this.stoneMesh(px, pz, this.height[gj * this.nx + gi]);
      },
      (x, z) => (this.creekHost && creekNear(this.creekHost, x, z) ? creekHeightAt(this.creekHost, x, z) : NaN),
      // (Drawn in stretches of 250 m, setpieces.ts.)
      (p) => {
        const top = Math.floor((this.finishIndex + 59) / 250);
        const low = Math.floor(Math.max(0, this.startIndex - 60) / 250);
        const k = (q: Plot) => Math.max(low, Math.min(top, Math.floor(q.i / 250)));
        return this.fabric?.plots.filter((q) => k(q) === k(p)) ?? [];
      },
      () => this.biome.family === 'industrial',
    );
  }

  private stoneMesh(x: number, z: number, y: number): number {
    const i = this.stone ? this.nearestIndex(x, z) : -1;
    return i >= 0 && this.stone![i] > 0 ? stoneMeshY(this, i, this.stone![i], x, z, y) : y;
  }

  /** On (or close by) a stone street: no jump, crest or splash there. */
  private onStone(i: number): boolean {
    return !!this.stone && (this.stone[clamp(Math.round(i), 0, this.length - 1)] ?? 0) > 0;
  }

  /** The features the planner put in a stone street go: its road runs level. Road bridges get their room. */
  private clearStone(): void {
    if (!this.stone) return;
    this.notes = this.notes.filter((n) => !((n.kind === 'crest' || n.kind === 'jump') && this.onStone(n.index + 12)));
    for (const n of this.notes) if (n.crest && (this.onStone(n.index) || this.onStone(n.index - 20))) n.crest = false;
    this.jumpAt = this.jumpAt.filter((j) => !this.onStone(j) && !this.onStone(j + 26));
    for (const b of this.bridgeAt) {
      for (let k = Math.max(0, b - 34); k <= Math.min(this.length - 1, b + 34); k++) this.hw[k] = lerp(this.hw[k], Math.max(this.hw[k], 2.9), this.stone[k] * smoothstep(34, 14, Math.abs(k - b)));
    }
  }

  // ---------------------------------------------------------------- features
  private pickFeatures(): void {
    const s = this.spec;
    const rng = mulberry32(s.seed * 5 + 77);
    const lo = this.startIndex + 140;
    const hi = this.finishIndex - 140;
    if (hi <= lo) return;
    const taken: [number, number][] = this.sites.map((q) => [q.a - 70, q.b + 70]);
    if (this.switchbacks) taken.push([this.switchbacks.a - 90, this.switchbacks.b + 90]);
    const crossing: [number, number][] = [];
    for (const c of this.crossings) for (const i of [c.a, c.b]) crossing.push([i - 150, i + 150]);
    taken.push(...crossing);
    const free = (a: number, b: number) => taken.every(([x, y]) => b < x || a > y);
    // Village: the straightest 260 m stretch near the asked place.
    const pt = this.plannedTown;
    if (pt && pt[0] >= lo && pt[1] <= hi && !crossing.some(([x, y]) => pt[1] + 60 >= x && pt[0] - 60 <= y) && free(pt[0] - 60, pt[1] + 60)) {
      this.layTown(pt[0], taken);
    } else if (s.town >= 0) {
      const want = Math.round(lo + (hi - lo) * s.town);
      let best = -1;
      let bestScore = Infinity;
      for (let c = Math.max(lo, want - 350); c <= Math.min(hi - 260, want + 350); c += 10) {
        if (crossing.some(([x, y]) => c + 320 >= x && c - 60 <= y)) continue;
        let k = 0;
        for (let i = c; i < c + 260; i += 6) k += this.curvature(i);
        const score = k + Math.abs(c - want) * 0.0004;
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
      if (best >= 0) this.layTown(best, taken);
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
    // Jumps the layout asked for first (driven the other way they would land you in the wrong place).
    const planned = this.notes.filter((nt) => nt.planned && nt.kind === 'jump');
    this.notes = this.notes.filter((nt) => !(nt.planned && nt.kind === 'jump'));
    this.jumpAt = [];
    for (const nt of planned) {
      const i = nt.index + 14;
      if (s.reverse || i < lo || i > hi || !free(i - 60, i + 40)) continue;
      this.jumpAt.push(i);
      taken.push([i - 60, i + 40]);
    }
    this.jumpAt.push(...pick(s.jumps, 45, 40, 150, 0.007));
    for (const j of this.jumpAt) this.notes.push({ index: j - 14, dir: 1, severity: 0, length: 20, kind: 'jump' });
    for (const i of this.bridgeAt) {
      this.notes.push({ index: i - 16, dir: 1, severity: 0, length: 30, kind: 'bridge' });
      for (let k = i - 30; k <= i + 30; k++) this.ditchD[k] = 0;
    }
    // Set pieces, picked after everything older so that stages without them stay as they were.
    for (const i of pick(s.tunnels ?? 0, 60, 60, 150, 0.006)) {
      if (this.coast && this.coast.inland(this.xs[i], this.zs[i]) < 60) continue;
      const half = 38 + Math.floor(rng() * 22);
      this.tunnels.push({ a: i - half, b: i + half });
      this.notes.push({ index: i - half - 14, dir: 1, severity: 0, length: half * 2, kind: 'tunnel' });
      for (let k = i - half - 20; k <= i + half + 20; k++) {
        this.ditchD[k] = 0;
        this.rough[k] = 0;
        // Room to drive: a tunnel is never a narrow bit.
        this.hw[k] = lerp(this.hw[k], 3.7, smoothstep(half + 20, half, Math.abs(k - i)));
      }
    }
    // Arches where the road crosses higher ground, as through a ridge.
    for (let a = 0; a < (s.arches ?? 0); a++) {
      let best = -1;
      let bestScore = -Infinity;
      for (let tries = 0; tries < 60; tries++) {
        const i = Math.round(lo + rng() * (hi - lo));
        if (!free(i - 90, i + 90) || !this.straightAround(i, 20, 20, 0.02)) continue;
        if (this.coast && this.coast.inland(this.xs[i], this.zs[i]) < 50) continue;
        const score = this.highGround(i);
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
      if (best < 0) break;
      this.arches.push(best);
      taken.push([best - 90, best + 90]);
    }
    // Viaducts: long bridges over broad valleys, as long as the road allows.
    for (let v = 0; v < (s.viaducts ?? 0); v++) {
      const want = 120 + Math.floor(rng() * 130);
      for (let tries = 0; tries < 160; tries++) {
        const i = Math.round(lo + rng() * (hi - lo));
        let half = want;
        while (half >= 36 && !this.viaductFits(i, half, free)) half = Math.floor(half * 0.85);
        if (half < 36) continue;
        this.viaductAt.push({ i, half });
        taken.push([i - half - 70, i + half + 70]);
        this.notes.push({ index: i - 16, dir: 1, severity: 0, length: 30, kind: 'bridge' });
        break;
      }
    }
    this.taken = taken;
    const sw = this.switchbacks;
    if (sw) for (let k = sw.a - 30; k <= Math.min(this.length - 1, sw.b + 30); k++) this.ditchD[k] = 0;
    // "Don't cut": a deep ditch on the inside of a corner.
    for (const nt of this.notes) {
      if (nt.kind || nt.severity > 4) continue;
      const mid = nt.index + Math.floor(nt.length / 2);
      if (mid < this.length && this.ditchD[mid] > 0.75 && (this.biome.snowbanks ?? 0) < 0.5) nt.extra = "DON'T CUT";
    }
  }
  /** The village street from sample `a`: 260 m of even width, no ditches. */
  private layTown(a: number, taken: [number, number][]): void {
    this.town = [a, a + 260];
    taken.push([a - 60, a + 320]);
    for (let i = a - 30; i <= a + 290; i++) {
      const k = smoothstep(a - 30, a, i) * (1 - smoothstep(a + 260, a + 290, i));
      this.hw[i] = lerp(this.hw[i], 3.6, k);
      this.ditchD[i] *= 1 - k;
      this.rough[i] *= 1 - k;
    }
    this.notes.push({ index: a - 10, dir: 1, severity: 0, length: 260, kind: 'village' });
  }
  private bridgeAt: number[] = [];
  /** Stretches of road (sample ranges) already given to a feature. */
  private taken: [number, number][] = [];
  private viaductAt: { i: number; half: number }[] = [];

  /** Room for a viaduct `half` long either side of i: free of other features,
   *  fairly straight, and no other road within its valley. */
  private viaductFits(i: number, half: number, free: (a: number, b: number) => boolean): boolean {
    if (i - half - 70 < this.startIndex + 60 || i + half + 70 > this.finishIndex - 60) return false;
    if (!free(i - half - 70, i + half + 70) || !this.straightAround(i, half + 20, half + 20, 0.008) || this.turnOver(i - half, i + half) > 0.55) return false;
    const r2 = (half * 0.85 + 50) ** 2;
    for (let k = 0; k < this.length; k += 3) {
      if (Math.abs(k - i) < half + 90) continue;
      if ((this.xs[k] - this.xs[i]) ** 2 + (this.zs[k] - this.zs[i]) ** 2 < r2) return false;
    }
    return true;
  }

  // ---------------------------------------------------------------- surfaces
  /** Turns the spec's surface changes into road samples and calls them. */
  private pave(): void {
    if (this.biome.family === 'industrial' && this.biome.roadKind !== 'snow') {
      // By what lies beside the road, not by shares of the stage (industrySurfaces.ts).
      this.paving = placeSurfaces(this, this.biome, this.spec.surfaces, this.startIndex, this.finishIndex);
      for (let k = 1; k < this.paving.length; k++) {
        const { from, kind } = this.paving[k];
        if (sealed(kind) !== sealed(this.paving[k - 1].kind) && !this.siteOf(from)) this.notes.push({ index: from - 12, dir: 1, severity: 0, length: 20, kind });
      }
      this.pavingSurf = this.paving.map((p) => roadSurface(p.kind, this.biome));
      return;
    }
    const changes = this.spec.surfaces;
    // Snow lies over everything alike.
    if (!changes?.length || this.biome.roadKind === 'snow') return;
    const span = this.finishIndex - this.startIndex;
    for (const [at, kind] of changes) {
      const from = at <= 0 ? 0 : Math.round(this.startIndex + span * at);
      if (from > 0) this.notes.push({ index: from - 12, dir: 1, severity: 0, length: 20, kind });
      this.paving.push({ from, kind });
    }
    this.pavingSurf = this.paving.map((p) => roadSurface(p.kind, this.biome));
  }

  /** Index into `paving` at sample i, or -1 for the biome's own road. */
  private pavingIndex(i: number): number {
    let k = -1;
    while (k + 1 < this.paving.length && this.paving[k + 1].from <= i) k++;
    return k;
  }

  /** What the road is made of at sample i, where it has surface changes. */
  roadKindAt(i: number): RoadKind | null {
    const k = this.pavingIndex(i);
    return k < 0 ? null : this.paving[k].kind;
  }

  /** The dry, unbroken road surface at sample i. */
  roadSurfaceAt(i: number): Surface {
    const k = this.pavingIndex(i);
    return k < 0 ? this.biome.road : this.pavingSurf[k];
  }

  // ---------------------------------------------------------------- set pieces
  /**
   * Streams to splash through. A creek crosses a road where it dips: at the
   * bottom of a hollow, on fairly level ground, with land falling away to one
   * side for the water to run off down (and in woods where there are any).
   * Runs after the road heights are known; dips the road into each one.
   */
  private pickFords(): void {
    const want = this.spec.fords ?? 0;
    if (!want) return;
    const lo = this.startIndex + 140;
    const hi = this.finishIndex - 140;
    const free = (a: number, b: number) => this.taken.every(([x, y]) => b < x || a > y);
    const raw = (x: number, z: number) => this.terrainRaw(x, z);
    const best: { i: number; score: number }[] = [];
    // A strict look first; then, if the stage has no such place, a looser one.
    for (const loose of [0, 1, 2]) {
      for (let i = lo; i <= hi; i += 7) {
        if (!free(i - 110, i + 110) || !this.straightAround(i, 30, 30, 0.009) || this.onStone(i)) continue;
        let min = Infinity;
        for (let k = i - 45; k <= i + 45; k += 3) min = Math.min(min, this.ys[k]);
        if (this.ys[i] > min + [0.45, 1.4, 4][loose]) continue;
        const l = this.sideOf(i, -1, 26);
        const r = this.sideOf(i, 1, 26);
        if (Math.abs(raw(l.x, l.z) - raw(r.x, r.z)) > [4.5, 8, 12][loose]) continue;
        if (Math.abs(this.ys[i] - raw(this.xs[i], this.zs[i])) > [2.2, 4, 6][loose]) continue;
        const c = makeCreek({ i, cx: this.xs[i], cz: this.zs[i], dx: this.dxs[i], dz: this.dzs[i] }, this.ys[i] - 0.95, this.hw[i], raw, this.otherRoad(i));
        if (Math.min(c.up, c.down) < [26, 12, 6][loose]) continue;
        const woods = forestAtFor(this.biome, this.xs[i], this.zs[i]);
        best.push({ i, score: Math.min(c.up, c.down) + 0.3 * (c.up + c.down) - c.cut * 25 + woods * 45 });
      }
      if (best.length >= want) break;
    }
    best.sort((p, q) => q.score - p.score);
    const chosen: number[] = [];
    for (const c of best) {
      if (chosen.length >= want) break;
      if (!free(c.i - 110, c.i + 110) || chosen.some((j) => Math.abs(j - c.i) < 220)) continue;
      chosen.push(c.i);
      this.taken.push([c.i - 120, c.i + 120]);
    }
    for (const i of chosen.sort((p, q) => p - q)) {
      this.notes.push({ index: i - 14, dir: 1, severity: 0, length: 24, kind: 'ford' });
      for (let k = i - 30; k <= i + 30; k++) this.ditchD[k] *= smoothstep(14, 30, Math.abs(k - i));
      this.levelProfile(i - 10, i + 10, 30);
      for (let k = Math.max(0, i - 30); k <= Math.min(this.length - 1, i + 30); k++) this.ys[k] -= 0.95 * smoothstep(28, 6, Math.abs(k - i));
      this.fords.push(makeCreek({ i, cx: this.xs[i], cz: this.zs[i], dx: this.dxs[i], dz: this.dzs[i] }, this.ys[i], this.hw[i], raw, this.otherRoad(i), this.roadFrom(i)).ford);
    }
  }

  /** The creeks again, over the land as it finally is (the fitted land reshapes it). */
  private shapeCreeks(): void {
    this.fords = this.fords.map((f) => {
      // The road's profile has been reshaped since: cross at the bottom of
      // its dip now (else the water fills a deeper hollow beside the crossing).
      let i = f.i;
      for (let k = f.i - 16; k <= f.i + 16; k++) if (this.ys[k] < this.ys[i]) i = k;
      for (const n of this.notes) if (n.kind === 'ford' && n.index === f.i - 14) n.index = i - 14;
      // A level stretch through the water, as a ford is laid, not a V.
      const y0 = this.ys[i];
      for (let k = Math.max(0, i - 9); k <= Math.min(this.length - 1, i + 9); k++) this.ys[k] = lerp(this.ys[k], y0, smoothstep(9, 4, Math.abs(k - i)));
      const at = { i, cx: this.xs[i], cz: this.zs[i], dx: this.dxs[i], dz: this.dzs[i] };
      return makeCreek(at, this.ys[i], this.hw[i], (x, z) => this.terrainRaw(x, z), this.otherRoad(i), this.roadFrom(i)).ford;
    });
  }

  /** The road's height k samples on from sample i. */
  private roadFrom(i: number): (k: number) => number {
    return (k) => this.ys[clamp(i + k, 0, this.length - 1)];
  }

  /** Is any road within `r` of (x, z) (anywhere, not just near the heightfield's stamp)? */
  roadNear(x: number, z: number, r: number): boolean {
    this.otherRoad(-1e6);
    const cells = this.sampleCells!;
    const R = Math.ceil(r / 20);
    const cx = Math.floor(x / 20);
    const cz = Math.floor(z / 20);
    for (let a = -R; a <= R; a++)
      for (let c = -R; c <= R; c++)
        for (const k of cells.get((cx + a + 5000) * 10000 + cz + c + 5000) ?? []) if ((this.xs[k] - x) ** 2 + (this.zs[k] - z) ** 2 < (r + this.hw[k]) ** 2) return true;
    return false;
  }

  /** Inside the heightfield, with `margin` m to spare? */
  private onMap(x: number, z: number, margin = 10): boolean {
    return x > this.ox + margin && z > this.oz + margin && x < this.ox + (this.nx - 1) * CELL - margin && z < this.oz + (this.nz - 1) * CELL - margin;
  }

  /** Road samples in 20 m cells, for asking what is near before the heightfield exists. */
  private sampleCells: Map<number, number[]> | null = null;
  /** Whether a point is within 16 m of the road other than around sample i. */
  private otherRoad(i: number): (x: number, z: number) => boolean {
    if (!this.sampleCells) {
      this.sampleCells = new Map();
      for (let k = 0; k < this.length; k += 2) {
        const key = (Math.floor(this.xs[k] / 20) + 5000) * 10000 + Math.floor(this.zs[k] / 20) + 5000;
        const l = this.sampleCells.get(key);
        if (l) l.push(k);
        else this.sampleCells.set(key, [k]);
      }
    }
    const cells = this.sampleCells;
    return (x, z) => {
      const cx = Math.floor(x / 20);
      const cz = Math.floor(z / 20);
      for (let a = -1; a <= 1; a++)
        for (let c = -1; c <= 1; c++)
          for (const k of cells.get((cx + a + 5000) * 10000 + cz + c + 5000) ?? []) if (Math.abs(k - i) > 70 && (this.xs[k] - x) ** 2 + (this.zs[k] - z) ** 2 < CREEK_CLEAR ** 2) return true;
      return false;
    };
  }

  /** Ground `t` at (x, z) raised into the hills over the tunnels (n: nearest road sample, d: distance to it). */
  private onHills(hills: TunnelHill[], x: number, z: number, t: number, n: number, d: number): number {
    for (const hl of hills) {
      if (!hillAt(hl, x, z, HILL)) continue;
      let k = 1;
      let base = HILL.base;
      if (n >= 0) {
        const hw = this.hw[n];
        if (n >= hl.a - (hl.tail ?? HILL_TAIL) - 12 && n <= hl.b + (hl.tail ?? HILL_TAIL) + 12) {
          // The tunnel's own road: level through the bore and its cuttings,
          // whose rock walls lean back a little further from the mouths.
          const out = Math.max(0, hl.a - n, n - hl.b);
          k = smoothstep(hw + TUNNEL_CUT, hw + TUNNEL_CUT + 1 + out * 0.35, d);
          // Right over the bore the earth meets the vault's crown.
          if (out === 0) base = lerp(this.ys[n], base, smoothstep(8, 30, d));
        } else k = smoothstep(hw + 2.2, STAMP_RADIUS - 4, d); // some other road: it keeps its embankment
      }
      let w = HILL.w * k;
      if (this.coast) w *= smoothstep(10, 45, this.coast.inland(x, z));
      if (w > 0) t = Math.max(t, lerp(t, base + HILL.rise, w));
    }
    return t;
  }

  /** How high the land stands on both sides of sample i, the lower side counting most. */
  private highGround(i: number): number {
    // Picked before the road's heights are settled: measured against the land under it.
    const y = this.terrainRaw(this.xs[i], this.zs[i]);
    let l = 0;
    let r = 0;
    for (const off of [12, 22, 34]) {
      const a = this.sideOf(i, -1, this.hw[i] + off);
      const b = this.sideOf(i, 1, this.hw[i] + off);
      l += this.terrainRaw(a.x, a.z) - y;
      r += this.terrainRaw(b.x, b.z) - y;
    }
    return Math.min(l, r) + 0.3 * Math.max(l, r);
  }

  /** Tunnel at sample i (within `pad` samples of one)? */
  tunnelIdx(i: number, pad = 0): boolean {
    for (const t of this.tunnels) if (i >= t.a - pad && i <= t.b + pad) return true;
    return false;
  }

  /** In or right beside a tunnel's cutting. */
  private nearTunnel(x: number, z: number): boolean {
    if (!this.tunnels.length) return false;
    const i = this.nearestIndex(x, z);
    return i >= 0 && this.tunnelIdx(i, 4) && this.distanceToRoad(x, z) < 26;
  }

  ceilingAt(x: number, z: number): number {
    if (this.sites.length) {
      const s = this.siteOn(x, z);
      if (s) return overAt(s, x, z, this.level);
    }
    if (this.yards?.halls.length || this.yards?.sheds.length || this.yards?.footbridges.length) {
      const i = this.nearestIndex(x, z);
      const roof = i >= 0 ? roofOver(this.yards, i, this.distanceToRoad(x, z), this.hw[i]) : Infinity;
      if (roof < Infinity) return this.ys[i] + roof;
    }
    if (!this.tunnels.length) return Infinity;
    const i = this.nearestIndex(x, z);
    if (i < 0 || !this.tunnelIdx(i, 2) || this.distanceToRoad(x, z) > this.hw[i] + TUNNEL_WALL + 0.5) return Infinity;
    return this.ys[i] + TUNNEL_VAULT - 0.7;
  }

  /** Colliders for tunnel walls and arch feet, and guard rails on the switchbacks. */
  private placeSetPieces(): void {
    // Hall walls, rock-shed walls and columns, torii posts.
    if (this.yards) for (const c of yardColliders(this.yards, this, 0, this.length)) this.addObstacle({ ...c, kind: 'wall', scale: 1 });
    for (const t of this.tunnels)
      for (let i = t.a - 2; i <= t.b + 2; i++)
        for (const side of [-1, 1]) {
          const p = this.sideOf(i, side, this.hw[i] + TUNNEL_WALL + 0.45);
          this.addObstacle({ ...p, r: 0.5, kind: 'wall', scale: 1, h: 9, tx: this.dxs[i], tz: this.dzs[i] });
        }
    // Arch feet: a cluster of big boulders, so a few wide circles (one used to leave the inner rocks soft).
    for (const i of this.arches)
      for (const side of [-1, 1])
        for (const along of [-1.6, 0, 1.6]) {
          const p = this.sideOf(i, side, this.hw[i] + 3.6);
          this.addObstacle({ x: p.x + this.dxs[i] * along, z: p.z + this.dzs[i] * along, r: 2.4, kind: 'wall', scale: 1, h: 9 });
        }
    const sw = this.switchbacks;
    if (!sw) return;
    for (const leg of sw.legs) {
      // The downhill side of this leg.
      const mid = (leg.a + leg.b) >> 1;
      const side = -this.dzs[mid] * -sw.ux + this.dxs[mid] * -sw.uz > 0 ? 1 : -1;
      if (Math.abs(this.dxs[mid] * sw.ux + this.dzs[mid] * sw.uz) < 0.35) this.railAlong('armco', leg.a + 22, leg.b - 22, side, 1.5, 0.3);
    }
  }

  // ---------------------------------------------------------------- landmarks
  /** Windmills, a ruined castle, piers and a harbour: things to see. */
  private placeLandmarks(rng: () => number): void {
    const id = this.biome.id;
    const n = this.length;
    const heading = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(tx - fx, tz - fz);
    /** A clear, dry, fairly level spot `from`..`to` m off the road. */
    const spot = (from: number, to: number, room: number, score: (y: number, i: number) => number, tries = 40, steep = 0.45, far = false): { x: number; z: number; i: number } | null => {
      let best: { x: number; z: number; i: number } | null = null;
      let bs = -Infinity;
      for (let k = 0; k < tries; k++) {
        const i = Math.floor(this.startIndex + 120 + rng() * Math.max(1, this.finishIndex - this.startIndex - 220));
        const p = this.sideOf(i, rng() < 0.5 ? -1 : 1, from + rng() * (to - from));
        if (this.clearance(p.x, p.z) < from - 8 || (far ? !this.onMap(p.x, p.z, room + 20) : this.distanceToRoad(p.x, p.z) > 1e8) || !this.dryAt(p.x, p.z)) continue;
        if (this.inTown(p.x, p.z, 50) || this.fieldAt(p.x, p.z, 8) || this.nearTunnel(p.x, p.z) || (this.coast && this.coast.inland(p.x, p.z) < 30)) continue;
        const y = this.groundAt(p.x, p.z);
        if (Math.abs(this.groundAt(p.x + room, p.z) - y) > room * steep || Math.abs(this.groundAt(p.x, p.z + room) - y) > room * steep) continue;
        if (this.landmarks.some((m) => (m.x - p.x) ** 2 + (m.z - p.z) ** 2 < 90 * 90)) continue;
        const s = score(y - this.ys[i], i);
        if (s > bs) {
          bs = s;
          best = { ...p, i };
        }
      }
      return best;
    };
    const add = (kind: Landmark['kind'], x: number, z: number, rot: number) => this.landmarks.push({ kind, x, z, rot, seed: Math.floor(rng() * 1e6) });

    // Something to aim at: at the end of the longest straights, a landmark
    // stands right where the road points, beyond the corner it turns away in.
    const aimKind: Landmark['kind'] | null = eastAsian(this.biome) ? 'pagoda' : id === 'farmland' || id === 'lakes' || id === 'beach' ? 'windmill' : id === 'desert' ? null : 'ruin';
    if (aimKind) {
      let made = 0;
      for (const st of this.longStraights(170)) {
        if (made >= 2 || rng() < 0.2) break;
        const mid = (st.a + st.b) >> 1;
        const ux = this.dxs[mid];
        const uz = this.dzs[mid];
        for (const ahead of [70, 100, 135, 175]) {
          const x = this.xs[st.b] + ux * ahead;
          const z = this.zs[st.b] + uz * ahead;
          const room = aimKind === 'ruin' ? 13 : aimKind === 'pagoda' ? 10 : 7;
          if (this.distanceToRoad(x, z) < room + 22 || !this.onMap(x, z, room + 10) || !this.dryAt(x, z) || this.inTown(x, z, 60) || this.nearTunnel(x, z)) continue;
          if (this.fieldAt(x, z, room) || (this.coast && this.coast.inland(x, z) < 30)) continue;
          if (this.landmarks.some((m) => (m.x - x) ** 2 + (m.z - z) ** 2 < 120 * 120)) continue;
          if (hitsStreet(this.fabric, this, x, z, 0, room * 2, room * 2, 2)) continue;
          const y = this.groundAt(x, z);
          if (Math.abs(this.groundAt(x + room, z) - y) > room * 0.6 || Math.abs(this.groundAt(x, z + room) - y) > room * 0.6) continue;
          // Faces back down the straight.
          add(aimKind, x, z, Math.atan2(-ux, -uz));
          const m = this.landmarks[this.landmarks.length - 1];
          if (aimKind === 'pagoda') {
            this.clearAround(m.x, m.z, landmarkClear(m));
            for (const o of asianSolids(m)) this.addObstacle(o);
          } else if (aimKind === 'ruin') {
            this.clearAround(x, z, 13);
            for (let a = 0; a < 6.28; a += 0.4) this.addObstacle({ x: x + Math.cos(a) * 9, z: z + Math.sin(a) * 9, r: 1.2, kind: 'house', scale: 1 });
          } else {
            this.clearAround(x, z, 7);
            this.addObstacle({ x, z, r: 2.4, kind: 'house', scale: 1 });
          }
          made++;
          break;
        }
      }
    }

    if ((id === 'farmland' || id === 'moor' || id === 'coast' || id === 'beach' || id === 'lakes') && rng() < 0.85) {
      for (let k = 1 + Math.floor(rng() * 2); k > 0; k--) {
        const p = spot(30, 70, 4, (rise) => rise);
        if (!p) break;
        add('windmill', p.x, p.z, heading(p.x, p.z, this.xs[p.i], this.zs[p.i]));
        this.clearAround(p.x, p.z, 7);
        this.addObstacle({ x: p.x, z: p.z, r: 2.4, kind: 'house', scale: 1 });
      }
    }
    if (id !== 'desert' && id !== 'beach' && id !== 'asia' && rng() < (id === 'moor' || id === 'alpine' || id === 'coast' ? 0.85 : 0.4)) {
      // Castles stand where they can look down.
      const p = spot(38, 95, 9, (rise) => rise * 2);
      if (p) {
        add('ruin', p.x, p.z, heading(p.x, p.z, this.xs[p.i], this.zs[p.i]));
        this.clearAround(p.x, p.z, 13);
        for (let a = 0; a < 6.28; a += 0.4) this.addObstacle({ x: p.x + Math.cos(a) * 9, z: p.z + Math.sin(a) * 9, r: 1.2, kind: 'house', scale: 1 });
      }
    }
    if (eastAsian(this.biome)) {
      // Pagodas stand up on the rises; a walled temple sits on flatter ground.
      const solid = (m: Landmark) => {
        this.clearAround(m.x, m.z, landmarkClear(m));
        for (const o of asianSolids(m)) this.addObstacle(o);
      };
      for (let k = rng() < 0.5 ? 2 : 1; k > 0; k--) {
        const p = spot(40, 110, 6, (rise) => rise * 2, 140, 0.6, true);
        if (!p) break;
        add('pagoda', p.x, p.z, heading(p.x, p.z, this.xs[p.i], this.zs[p.i]));
        solid(this.landmarks[this.landmarks.length - 1]);
      }
      if (rng() < 0.8) {
        const p = spot(42, 80, 14, (rise) => -Math.abs(rise), 160, 0.4, true);
        if (p) {
          add('temple', p.x, p.z, heading(p.x, p.z, this.xs[p.i], this.zs[p.i]));
          solid(this.landmarks[this.landmarks.length - 1]);
        }
      }
    }
    const coast = this.coast;
    if (!coast) return;
    const seaward = coast.side > 0 ? Math.PI / 2 : -Math.PI / 2;
    /** The lowest bit of shore near sample `i`, away from the road. */
    const shoreNear = (i: number, reach: number): { x: number; z: number; cliff: number } | null => {
      let best: { x: number; z: number; cliff: number } | null = null;
      // Outward from `i`, so equally good spots go to the nearest.
      for (let step = 0; step <= (reach / 12) * 2; step++) {
        const k = (step % 2 ? -1 : 1) * Math.ceil(step / 2) * 12;
        const j = clamp(i + k, 0, n - 1);
        const z = this.zs[j];
        const x = coast.shoreX(z) - coast.side * 1;
        const cliff = coast.cliffAt(z);
        if (this.clearance(x, z) < 14 || this.distanceToRoad(x, z) > 1e8 || (best && cliff >= best.cliff)) continue;
        best = { x, z, cliff };
      }
      return best && best.cliff < 0.35 ? best : null;
    };
    if (this.town && this.ys[(this.town[0] + this.town[1]) >> 1] < 9) {
      const p = shoreNear((this.town[0] + this.town[1]) >> 1, 260);
      if (p) {
        add('harbour', p.x, p.z, seaward);
        this.clearAround(p.x, p.z, 26);
      }
    }
    for (let k = 0, made = 0; k < 6 && made < 2; k++) {
      const p = shoreNear(Math.floor(this.startIndex + 150 + rng() * (this.finishIndex - this.startIndex - 250)), 120);
      if (!p || this.landmarks.some((m) => Math.abs(m.z - p.z) < 220 && (m.kind === 'pier' || m.kind === 'harbour'))) continue;
      add('pier', p.x, p.z, seaward);
      this.clearAround(p.x, p.z, 6);
      made++;
    }
  }

  /** Straights at least `min` m long [a, b] (b: where the corner begins), longest first. */
  longStraights(min: number): { a: number; b: number }[] {
    const out: { a: number; b: number }[] = [];
    let a = -1;
    for (let i = this.startIndex + 20; i < this.finishIndex; i += 2) {
      const straight = this.curvature(i, 6) < 0.0025 && !this.inTownIdx(i) && !this.tunnelIdx(i);
      if (straight && a < 0) a = i;
      else if (!straight && a >= 0) {
        if (i - a >= min) out.push({ a, b: i });
        a = -1;
      }
    }
    return out.sort((p, q) => q.b - q.a - (p.b - p.a));
  }

  /** Two rows of cypresses from the road out to a farmhouse at (fx, fz). */
  private cypressAvenue(fx: number, fz: number, i: number, side: number): void {
    const p = this.sideOf(i, side, this.hw[i] + 6);
    const len = Math.hypot(fx - p.x, fz - p.z);
    if (len < 20) return;
    const ux = (fx - p.x) / len;
    const uz = (fz - p.z) / len;
    for (let t = 0; t < len - 10; t += 7)
      for (const s of [-1, 1]) {
        const x = p.x + ux * t - uz * s * 3.2;
        const z = p.z + uz * t + ux * s * 3.2;
        if (this.clearance(x, z) < 4 || this.fieldAt(x, z) || !this.dryAt(x, z)) continue;
        this.addObstacle({ x, z, r: 0.35, kind: 'tree', scale: 0.95 + ((t * 13) % 5) * 0.04, sp: 'cypress' });
      }
  }

  // ---------------------------------------------------------------- vistas
  /** Karst pillars, aqueducts, a hilltop town, a ski run, a summit. */
  private placeVistas(rng: () => number): void {
    const s = this.spec;
    if (this.biome.karst) this.placePillars(rng);
    for (let k = 0; k < (s.aqueducts ?? 0); k++) this.placeAqueduct(rng);
    if (s.hilltop) this.placeHilltop(rng);
    if (s.ski && this.biome.groundKind === 'snow') this.placeSki(rng);
    if (s.summit) this.placeSummit(rng);
  }

  /** Limestone towers standing near the road. */
  private placePillars(rng: () => number): void {
    const want = 5 + Math.floor(rng() * 5);
    for (let tries = 0, made = 0; tries < 160 && made < want; tries++) {
      const i = Math.floor(this.startIndex + 60 + rng() * (this.finishIndex - this.startIndex - 100));
      const R = 11 + rng() * 17;
      const off = R + 30 + rng() * 170;
      const p = this.sideOf(i, rng() < 0.5 ? -1 : 1, this.hw[i] + off);
      if (this.roadNear(p.x, p.z, R + 22) || !this.onMap(p.x, p.z, R + 10) || !this.dryAt(p.x, p.z)) continue;
      if (this.inTown(p.x, p.z, 60) || this.fieldAt(p.x, p.z, R) || this.wetAt(p.x, p.z, R)) continue;
      if (this.landmarks.some((m) => (m.x - p.x) ** 2 + (m.z - p.z) ** 2 < (R + (m.size ?? 10) + 18) ** 2)) continue;
      const H = 35 + rng() * 60 + R;
      this.landmarks.push({ kind: 'pillar', x: p.x, z: p.z, rot: rng() * 6.28, seed: Math.floor(rng() * 1e6), size: R, height: H });
      this.clearAround(p.x, p.z, R + 3);
      for (let a = 0; a < 6.28; a += 0.5) this.addObstacle({ x: p.x + Math.cos(a) * R * 0.8, z: p.z + Math.sin(a) * R * 0.8, r: R * 0.35, kind: 'wall', scale: 1, h: H });
      made++;
    }
  }

  /**
   * A Roman aqueduct: a straight line of arches across a valley, its channel
   * level, its ends running into the hillsides. It may stride over the road,
   * which then passes under one of its arches.
   */
  private placeAqueduct(rng: () => number): void {
    const S = 15;
    let best: Aqueduct | null = null;
    let bs = -Infinity;
    const g = (x: number, z: number) => this.groundAt(x, z);
    for (let tries = 0; tries < 160; tries++) {
      const i = Math.floor(this.startIndex + 100 + rng() * (this.finishIndex - this.startIndex - 200));
      const off = rng() < 0.4 ? 0 : 25 + rng() * 100;
      const P = this.sideOf(i, rng() < 0.5 ? -1 : 1, off);
      const th = Math.atan2(this.dxs[i], this.dzs[i]) + Math.PI / 2 + (rng() - 0.5) * 1.1;
      const ux = Math.sin(th);
      const uz = Math.cos(th);
      // Along the line: its lowest point, and the level both sides rise to.
      const SP = 4;
      const N = 130;
      const prof: number[] = [];
      for (let k = -N; k <= N; k++) prof.push(g(P.x + ux * k * SP, P.z + uz * k * SP));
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
      const ax = P.x + ux * (ka - N) * SP;
      const az = P.z + uz * (ka - N) * SP;
      const len = (kb - ka) * SP;
      if (len < 90 || len > 440) continue;
      // No hump in between, and over the road only high and square enough.
      let ok = true;
      let cross = -1;
      for (let t = 6; t < len - 6 && ok; t += 2) {
        const x = ax + ux * t;
        const z = az + uz * t;
        if (g(x, z) > top - 0.5) ok = false;
        const d = this.distanceToRoad(x, z);
        const k = this.nearestIndex(x, z);
        if (k >= 0 && d < this.hw[k] + 3) {
          if (top - this.ys[k] < 10 || Math.abs(ux * this.dxs[k] + uz * this.dzs[k]) > 0.55 || this.tunnelIdx(k, 20) || this.bridges.some((br) => Math.abs(br.i - k) < br.half + 10)) ok = false;
          else if (cross < 0) cross = t;
        }
      }
      if (!ok) continue;
      // Piers every S metres; with the road under it, the road runs through the middle of a bay.
      const phase = cross >= 0 ? (((cross + S / 2) % S) + S) % S : 3 + rng() * (S - 6);
      const piers: number[] = [];
      for (let t = phase; t < len - 2; t += S) if (t > 2) piers.push(t);
      for (const t of piers) {
        const x = ax + ux * t;
        const z = az + uz * t;
        const k = this.nearestIndex(x, z);
        if ((k >= 0 && this.distanceToRoad(x, z) < this.hw[k] + 2) || this.blockedByStructure(x, z) || this.inTown(x, z, 20) || (this.coast && this.coast.inland(x, z) < 10)) ok = false;
      }
      if (!ok || piers.length < 5) continue;
      const score = len + depth * 2 + (cross >= 0 ? 160 : 0) - off * 0.4;
      if (score > bs) {
        bs = score;
        best = { ax, az, ux, uz, len, top, piers, seed: Math.floor(rng() * 1e6) };
      }
    }
    if (!best) return;
    this.aqueducts.push(best);
    const rot = Math.atan2(best.ux, best.uz);
    for (const t of best.piers) {
      const x = best.ax + best.ux * t;
      const z = best.az + best.uz * t;
      this.clearAround(x, z, 4.5);
      this.addObstacle({ x, z, r: 1.6, kind: 'wall', scale: 1, h: best.top - this.groundAt(x, z), box: { cx: x, cz: z, ux: Math.cos(rot), uz: -Math.sin(rot), hw: 1.7, hd: 1.4 } });
    }
  }

  /** The highest hill standing proud in the distance gets a walled town on top. */
  private placeHilltop(rng: () => number): void {
    const x0 = this.ox;
    const z0 = this.oz;
    const x1 = this.ox + (this.nx - 1) * CELL;
    const z1 = this.oz + (this.nz - 1) * CELL;
    const outOf = (x: number, z: number) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
    const far = (x: number, z: number) => farLandFor(this.biome, x, z, outOf(x, z), this.terrainRaw(x, z), this.coast);
    let best = { x: 0, z: 0, y: 0, score: -Infinity };
    let roadTop = -Infinity;
    for (const y of this.ys) roadTop = Math.max(roadTop, y);
    const aims = this.longStraights(150).slice(0, 3);
    for (let z = z0 - 500; z <= z1 + 500; z += 50)
      for (let x = x0 - 500; x <= x1 + 500; x += 50) {
        const out = outOf(x, z);
        // Out of reach, but near enough to make out: 400-750 m from the road.
        if (out < 90 || out > 420 || this.roadNear(x, z, 400) || !this.roadNear(x, z, 750)) continue;
        if (this.coast && this.coast.inland(x, z) < 120) continue;
        const y = far(x, z);
        if (y > roadTop + 160) continue;
        let around = 0;
        for (let k = 0; k < 8; k++) around += far(x + Math.cos(k * 0.785) * 160, z + Math.sin(k * 0.785) * 160);
        const prom = y - around / 8;
        let score = prom * 1.5 + y * 0.05 - out * 0.04 + rng() * 6;
        // Better still if a long straight points right at it.
        for (const st of aims) {
          const dx = x - this.xs[st.a];
          const dz = z - this.zs[st.a];
          const along = dx * this.dxs[st.a] + dz * this.dzs[st.a];
          if (along > 0 && Math.abs(dx * this.dzs[st.a] - dz * this.dxs[st.a]) < along * 0.12) score += 30;
        }
        if (prom > 10 && score > best.score) best = { x, z, y, score };
      }
    if (best.score === -Infinity) return;
    // Up to the very top.
    for (let step = 0; step < 12; step++) {
      let moved = false;
      for (let k = 0; k < 8; k++) {
        const x = best.x + Math.cos(k * 0.785) * 15;
        const z = best.z + Math.sin(k * 0.785) * 15;
        const y = far(x, z);
        if (y > best.y) {
          best = { ...best, x, z, y };
          moved = true;
        }
      }
      if (!moved) break;
    }
    this.hilltop = { x: best.x, z: best.z, y: best.y - 3, r: 42 + rng() * 22, seed: Math.floor(rng() * 1e6) };
  }

  /**
   * A ski run: down a slope that falls across the road, over the road and on
   * down; a chairlift beside it, straight from the bottom station to the top,
   * passing high over the road; a lodge at the bottom, skiers on the snow.
   */
  private placeSki(rng: () => number): void {
    const n = this.length;
    for (let tries = 0; tries < 140; tries++) {
      const i = Math.floor(this.startIndex + 200 + rng() * (this.finishIndex - this.startIndex - 400));
      if (!this.straightAround(i, 25, 25, 0.014) || this.inTownIdx(i) || this.tunnelIdx(i, 60) || this.bridges.some((br) => Math.abs(br.i - i) < br.half + 60) || this.fords.some((f) => Math.abs(f.i - i) < 80)) continue;
      const other = this.otherRoad(i);
      const run = planSki(
        {
          xs: this.xs,
          zs: this.zs,
          dxs: this.dxs,
          dzs: this.dzs,
          terrain: (x, z) => this.terrainRaw(x, z),
          stop: (x, z) => other(x, z) || !this.onMap(x, z, 30),
          clearance: (x, z) => this.clearance(x, z),
        },
        i,
        rng,
        tries < 70,
      );
      if (!run) continue;
      const { pts, half, lift } = run;
      const top = pts[2];
      const foot = pts[pts.length - 2];
      const ax = foot.x - top.x;
      const az = foot.z - top.z;
      const al = Math.hypot(ax, az);
      const sx = lift.x0 - foot.x;
      const sz = lift.z0 - foot.z;
      void al;
      this.ski = run;
      // Orange nets along the road edges beside the crossing (not across the run).
      for (const side of [-1, 1]) {
        let line: { x: number; z: number }[] = [];
        for (let k = i - Math.round(half) - 30; k <= i + Math.round(half) + 30; k += 3) {
          const p = this.sideOf(k, side, this.hw[k] + 1.8);
          if (this.pisteDist(p.x, p.z) < half + 1) {
            if (line.length > 1) this.ski.nets.push(line);
            line = [];
            continue;
          }
          line.push(p);
          this.addObstacle({ ...p, r: 0.12, kind: 'post', scale: 1 });
        }
        if (line.length > 1) this.ski.nets.push(line);
      }
      // Clear the snow of trees; pylons, stations and the lodge are solid.
      for (const p of pts) if (this.clearance(p.x, p.z) > 2) this.clearAround(p.x, p.z, half + 1);
      for (const p of lift.pylons) this.addObstacle({ x: p.x, z: p.z, r: 0.5, kind: 'post', scale: 1, h: 10 });
      const rotL = Math.atan2(lift.x1 - lift.x0, lift.z1 - lift.z0);
      for (const [x, z] of [[lift.x0, lift.z0], [lift.x1, lift.z1]]) {
        if (this.clearance(x, z) < 8) continue;
        this.clearAround(x, z, 8);
        this.addBuilding({ kind: 'shed', x, z, rot: rotL, w: 7, d: 9, h: 4.2, seed: Math.floor(rng() * 1e6) }, true);
      }
      // A chalet lodge by the foot of the run, cars parked beside it.
      const lx = foot.x - sx * 1.4;
      const lz = foot.z - sz * 1.4;
      if (this.clearance(lx, lz) > 12 && this.dryAt(lx, lz)) {
        this.clearAround(lx, lz, 14);
        this.addBuilding({ kind: 'house', x: lx, z: lz, rot: rotL + Math.PI, w: 13, d: 10, h: 6.5, seed: Math.floor(rng() * 1e6) }, true);
        for (let k = 0; k < 4; k++) {
          const cx = lx + Math.cos(rotL) * (9 + k * 2.6);
          const cz = lz - Math.sin(rotL) * (9 + k * 2.6);
          if (this.clearance(cx, cz) < 3) continue;
          this.endProps.push({ kind: 'car', x: cx, z: cz, rot: rotL + Math.PI / 2, seed: Math.floor(rng() * 1e6) });
          this.addObstacle({ x: cx, z: cz, r: 1, kind: 'house', scale: 1, h: 1.4 });
        }
      }
      // Skiers stopped on the run, looking downhill.
      for (let k = 0; k < 12; k++) {
        const p = pts[Math.floor(rng() * pts.length)];
        const x = p.x + (rng() - 0.5) * half * 1.6;
        const z = p.z + (rng() - 0.5) * half * 1.6;
        if (this.clearance(x, z) < 6) continue;
        this.props.push({ kind: 'spectator', x, z, rot: Math.atan2(ax, az) + (rng() - 0.5) * 0.8, seed: Math.floor(rng() * 1e6) });
        this.addObstacle({ x, z, r: 0.3, kind: 'person', scale: 1 });
      }
      // Room for the fences, cannons and the piste basher.
      for (const line of run.fences) for (const p of line) this.clearAround(p.x, p.z, 1.6);
      for (const c of run.cannons) {
        this.clearAround(c.x, c.z, 2.2);
        this.addObstacle({ x: c.x, z: c.z, r: 0.3, kind: 'post', scale: 1, h: 5 });
      }
      const gr = run.groomer;
      if (gr) {
        this.clearAround(gr.x, gr.z, 5.5);
        this.addObstacle({ x: gr.x, z: gr.z, r: 2, kind: 'house', scale: 1, h: 3, box: { cx: gr.x, cz: gr.z, ux: Math.cos(gr.rot), uz: -Math.sin(gr.rot), hw: 2.2, hd: 3 } });
      }
      this.notes.push({ index: i - 40, dir: 1, severity: 0, length: 30, kind: 'ski' });
      void n;
      return;
    }
  }

  /** Distance from (x, z) to the ski run's centre line (Infinity when far off). */
  pisteDist(x: number, z: number): number {
    return this.ski ? pisteDistOf(this.ski, x, z) : Infinity;
  }

  /** A cross, a chapel and a mast on the highest ground just past the finish. */
  private placeSummit(rng: () => number): void {
    let best: { x: number; z: number; y: number; i: number } | null = null;
    // At the top: past the finish of a climb, around the start of a descent.
    const top = this.spec.reverse ? this.startIndex + 100 : this.finishIndex;
    for (let k = 0; k < 60; k++) {
      const i = Math.floor(top - 120 + rng() * 240);
      if (i < 0 || i >= this.length) continue;
      const p = this.sideOf(i, rng() < 0.5 ? -1 : 1, this.hw[i] + 18 + rng() * 40);
      if (this.roadNear(p.x, p.z, 14) || !this.onMap(p.x, p.z, 20) || this.padAt(p.x, p.z) > 0) continue;
      const y = this.groundAt(p.x, p.z);
      if (!best || y > best.y) best = { ...p, y, i };
    }
    if (!best) return;
    this.landmarks.push({ kind: 'summit', x: best.x, z: best.z, rot: Math.atan2(this.xs[best.i] - best.x, this.zs[best.i] - best.z), seed: Math.floor(rng() * 1e6) });
    this.clearAround(best.x, best.z, 12);
    this.addObstacle({ x: best.x, z: best.z, r: 3.5, kind: 'house', scale: 1, h: 6 });
  }

  /** Calls where the road narrows a lot, and where an onsen town's street begins. */
  private callNarrows(): void {
    for (const d of onsenTowns(this.fullness?.districts ?? [])) this.notes.push({ index: d.from, dir: 1, severity: 0, length: d.to - d.from, kind: 'onsen' });
    // (A stone street is narrow all along: only its pinches are called.)
    for (const p of this.stonePinches) if (this.hw[p] < 1.9) this.notes.push({ index: p - 24, dir: 1, severity: 0, length: 30, kind: 'narrows' });
    let armed = false; // only after a stretch that was clearly wider
    for (let i = this.startIndex + 60; i < this.finishIndex - 100; i += 5) {
      if (this.onStone(i) || this.siteOf(i, 40)) armed = false;
      else if (this.hw[i] > 3.55) armed = true;
      else if (armed && this.hw[i] < 2.85) {
        armed = false;
        const busy = this.inTownIdx(i) || this.bridgeAt.some((b) => Math.abs(b - i) < 60) || this.jumpAt.some((j) => Math.abs(j - i) < 50);
        if (!busy) this.notes.push({ index: i - 10, dir: 1, severity: 0, length: 40, kind: 'narrows' });
      }
    }
  }

  terrainRaw(x: number, z: number): number {
    const h = this.sites.length ? this.softLand(x, z) : this.landRaw(x, z);
    for (const s of this.sites) {
      const y = s.land?.ground(x, z, h) ?? h;
      if (y !== h) return this.seaBed(x, z, y);
    }
    return this.seaBed(x, z, h);
  }

  private seaBed(x: number, z: number, h: number): number {
    for (const w of this.waters) h = w.ground(x, z, h);
    return h;
  }

  private softs: (SoftLand | null)[] = [];
  /** The land, gentle under and round the works. */
  private softLand(x: number, z: number): number {
    return softened(this.softs, x, z, this.landRaw(x, z));
  }

  private landRaw(x: number, z: number): number {
    const b = this.biome;
    let h = terrainRawFor(b, x, z);
    if (this.cityGround) return lerp(h, this.cityGround.at(x, z), cityShare(this.cityGround.box, x, z));
    const sw = this.switchbacks;
    if (sw) {
      // An even slope where the hairpins climb it, the ground higher from there on.
      const d = Math.hypot(x - sw.x, z - sw.z);
      if (this.switchBase === null) this.switchBase = terrainRawFor(b, sw.x, sw.z);
      h = lerp(h, this.switchBase, smoothstep(210, 100, d));
      h += sw.rise * smoothstep(-sw.depth / 2 - 10, sw.depth / 2 + 10, (x - sw.x) * sw.ux + (z - sw.z) * sw.uz);
    }
    const r = this.ramp;
    const climb = r ? (this.spec.reverse ? -this.spec.climb : this.spec.climb) * smoothstep(-0.12, 1.12, ((x - r.x) * r.ux + (z - r.z) * r.uz) / r.len) : 0;
    const fit = this.landFit ? this.landFit(x, z) : 0;
    if (!this.coast) {
      h += climb + fit + (this.massif ? this.massif.height(x, z) : 0) + (this.shelf ? this.shelf.height(x, z) : 0);
      return this.valley ? this.valley.lay(x, z, h) : h;
    }
    // By the sea, not down to the shore.
    const inland = fit ? fit * smoothstep(30, 110, this.coast.inland(x, z)) : 0;
    const away = this.massif ? this.massif.height(x, z) * smoothstep(60, 220, this.coast.inland(x, z)) : 0;
    return this.coast.height(x, z, h, coastRise(b), climb) + inland + away;
  }

  private switchBase: number | null = null;

  /** Broad correction of the landscape toward the road. */
  private landFit: ((x: number, z: number) => number) | null = null;
  /** The ground round the paved quarters, and an onsen valley's hills (valley.ts). */
  private valley: Valley | null = null;
  /** Mountainsides and valleys standing back from the road. */
  private massif: Massif | null = null;
  /** Shelf roads: the land tilted across the road, and how fully each sample is one (0..1). */
  private shelf: Shelf | null = null;
  shelfK: Float32Array | null = null;

  /**
   * Where the landscape cuts its road into the mountainside (biome `shelf`):
   * the land is tilted across the road the way it already leans, climbing on
   * one side and falling away on the other. Not by towns, bridges, fords,
   * tunnels, jumps, crossings, hairpins or the ends, which want level ground.
   */
  private layShelf(): void {
    const share = this.biome.shelf ?? 0;
    if (!share || this.coast) return;
    const n = this.length;
    const k = new Float32Array(n);
    for (let i = 0; i < n; i++) k[i] = shelfShare(share, this.spec.seed, i);
    const off = (a: number, b: number) => k.fill(0, clamp(a, 0, n), clamp(b + 1, 0, n));
    off(0, this.startIndex + 120);
    off(this.finishIndex - 100, n - 1);
    if (this.town) off(this.town[0] - 80, this.town[1] + 80);
    if (this.switchbacks) off(this.switchbacks.a - 60, this.switchbacks.b + 60);
    for (const t of this.tunnels) off(t.a - 80, t.b + 80);
    for (const c of this.crossings) for (const i of [c.a, c.b]) off(i - 150, i + 150);
    for (const br of this.bridges) off(br.i - br.half - 50, br.i + br.half + 50);
    for (const f of this.fords) off(f.i - 70, f.i + 70);
    for (const j of this.jumpAt) off(j - 50, j + 50);
    for (const a of this.arches) off(a - 60, a + 60);
    // Hairpins: the land would lean both ways at once.
    for (let i = 25; i < n - 25; i += 5) {
      const turn = Math.acos(clamp(this.dxs[i - 25] * this.dxs[i + 25] + this.dzs[i - 25] * this.dzs[i + 25], -1, 1));
      if (turn > 2.2) off(i - 30, i + 30);
    }
    if (!k.some((v) => v > 0)) return;
    const soft = boxBlur(k, 20);
    // Which way the land leans, read every few samples and evened along the road.
    const ground = (x: number, z: number) => this.terrainRaw(x, z);
    const leans: number[] = [];
    for (let i = 0; i < n; i += SHELF_STEP) leans.push(leanAcross(ground, this.xs[i], this.zs[i], this.dxs[i], this.dzs[i]));
    const lean = boxBlur(leans, 5);
    const drop = shelfDrop(this.levels.hills);
    const shelf = new Shelf(drop.up, drop.down);
    const tilt = new Float32Array(n);
    for (let i = 0; i < n; i++) tilt[i] = shelfTilt(soft[i], lean[Math.min(lean.length - 1, Math.round(i / SHELF_STEP))]);
    for (let i = 0; i < n; i += SHELF_STEP) shelf.add(this.xs[i], this.zs[i], this.dxs[i], this.dzs[i], tilt[i]);
    this.shelf = shelf;
    this.shelfK = tilt.map(Math.abs);
  }

  /** Is the road between samples a and b (partly) a shelf? */
  private onShelf(a: number, b: number): boolean {
    const k = this.shelfK;
    if (!k) return false;
    for (let i = Math.max(0, a); i <= Math.min(k.length - 1, b); i += 4) if (k[i] > 0.2) return true;
    return false;
  }

  private raiseMassif(l: Levels['hills']): void {
    const m = new Massif(l, this.spec.seed);
    if (!m.amp) return;
    for (let i = 0; i < this.length; i += 7) m.add(this.xs[i], this.zs[i]);
    for (const i of [this.startIndex, this.finishIndex]) m.add(this.xs[i], this.zs[i], END_CLEAR);
    this.massif = m;
  }

  /**
   * A road cannot follow every ridge of a hilly landscape. Where
   * it would end up deep in a trench or high on an embankment, raise or lower
   * the land around it, broadly enough that it still reads as natural hills.
   */
  private fitLandToRoad(): void {
    const G = 20;
    const R = 220;
    const sum = new Map<number, [number, number]>();
    const key = (i: number, j: number) => (i + 5000) * 10000 + (j + 5000);
    for (let s = 0; s < this.length; s += 6) {
      if (this.siteOf(s)) continue;
      const x = this.xs[s];
      const z = this.zs[s];
      const off = this.ys[s] - this.terrainRaw(x, z);
      for (let j = Math.floor((z - R) / G); j <= Math.ceil((z + R) / G); j++)
        for (let i = Math.floor((x - R) / G); i <= Math.ceil((x + R) / G); i++) {
          const d2 = (i * G - x) ** 2 + (j * G - z) ** 2;
          if (d2 > R * R) continue;
          const w = Math.exp(-d2 / (75 * 75));
          let c = sum.get(key(i, j));
          if (!c) sum.set(key(i, j), (c = [0, 0]));
          c[0] += w * off;
          c[1] += w;
        }
    }
    const strength = 0.65;
    const at = (i: number, j: number) => {
      const c = sum.get(key(i, j));
      return c ? (c[0] / (c[1] + 0.3)) * strength : 0;
    };
    this.landFit = (x, z) => {
      const i = Math.floor(x / G);
      const j = Math.floor(z / G);
      const tx = x / G - i;
      const tz = z / G - j;
      return lerp(lerp(at(i, j), at(i + 1, j), tx), lerp(at(i, j + 1), at(i + 1, j + 1), tx), tz);
    };
  }

  /** The road's height from the land under it: smoothed and kept drivable. */
  private roadProfile(): number[] {
    // The centreline's length (also before the heights exist).
    const n = this.xs.length;
    const ys = new Array<number>(n);
    for (let i = 0; i < n; i++) ys[i] = this.terrainRaw(this.xs[i], this.zs[i]);
    return ratedProfile(ys, this.levels.hills, gradeEase(this.biome.roadKind));
  }

  private computeRoadHeights(): void {
    const n = this.length;
    const e = Math.min(1, this.spec.elevation);
    let ys = this.roadProfile();
    crestsBeforeCorners(ys, this.notes, e, this.spec.seed, (i) => this.inTownIdx(i) || !!this.siteOf(i, 60) || i < this.startIndex + 60 || i > this.finishIndex - 40);
    const rated = this.levels;
    let shapes: RoadFeature[] = [];
    {
      const busy = (p: number, q: number) =>
        this.jumpAt.some((j) => j > p - 60 && j < q + 60) || this.tunnels.some((t) => t.a < q + 60 && t.b > p - 60) || this.crossings.some((c) => [c.a, c.b].some((k) => k > p - 180 && k < q + 180)) || [p, (p + q) >> 1, q].some((i) => this.inTownIdx(i) || this.onStone(i));
      shapes = rhythm(ys, rated.hills, this.spec.seed, (p, q) => this.openRoad(p, q) && !busy(p, q));
      ys = softenCrests(ys, rated.hills, gradeEase(this.biome.roadKind));
    }
    // The coast road stays clear of the water.
    if (this.coast) ys = boxBlur(ys.map((y) => Math.max(y, SEA_LEVEL + 2.4)), 10).map((y) => Math.max(y, SEA_LEVEL + 2.2));
    // Where the road crosses itself, one leg passes over the other.
    for (const c of this.crossings) {
      const [up, low] = ys[c.b] >= ys[c.a] ? [c.b, c.a] : [c.a, c.b];
      c.up = up;
      c.low = low;
      const need = CROSS_CLEAR - (ys[up] - ys[low]);
      if (need <= 0) continue;
      const W = Math.round(clamp((need * Math.PI) / (2 * 0.075), 120, 190));
      const drop = this.coast ? 0 : need * 0.45;
      for (let k = -W; k <= W; k++) {
        const w = 0.5 + 0.5 * Math.cos((Math.PI * k) / W);
        if (up + k >= 0 && up + k < n) ys[up + k] += (need - drop) * w;
        if (low + k >= 0 && low + k < n) ys[low + k] -= drop * w;
      }
    }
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
    levelStart(ys, this.startIndex + 10, this.startIndex + 150);
    this.joinRunOff(ys);
    this.ys = ys;
    if (this.switchbacks) this.levelProfile(this.switchbacks.a, this.switchbacks.b, 60);
    for (const f of shapes) this.notes.push({ index: f.at - 40, dir: 1, severity: 0, length: 20, kind: 'crest', extra: f.call });
    this.callCrests();
  }

  /** Rated roads run through a tunnel at one even slope: no crests, dips or
   *  jumps in the dark. */
  private evenTunnels(): void {
    for (const t of this.tunnels) {
      const a = t.a - TUNNEL_EVEN;
      const b = t.b + TUNNEL_EVEN;
      evenTunnel(this.ys, t.a, t.b);
      const inside = (i: number) => i > a - 20 && i < b;
      this.notes = this.notes.filter((n) => !((n.kind === 'crest' || n.kind === 'jump') && inside(n.index + 14)));
      this.jumpAt = this.jumpAt.filter((j) => !inside(j));
    }
  }

  /** Room for a crest or a dip between samples `p` and `q`: away from the ends,
   *  the hairpin ladders, and corners too sharp to be arrived at blind. */
  private openRoad(p: number, q: number): boolean {
    if (p < this.startIndex + 170 || q > this.finishIndex - 60) return false;
    if (this.sites.some((s) => p < s.b + 50 && q > s.a - 50)) return false;
    const sw = this.switchbacks;
    if (sw && p < sw.b + 40 && q > sw.a - 40) return false;
    return !this.notes.some((n) => n.index < q + 30 && n.index + n.length > p - 15 && unseen(n));
  }

  /** How the road leans through its corners (none in the village, on bridges, in tunnels). */
  private computeBank(): void {
    const n = this.length;
    const heads = new Float64Array(n);
    // Unwrapped headings from the directions.
    for (let i = 0; i < n; i++) heads[i] = Math.atan2(this.dxs[i], this.dzs[i]);
    for (let i = 1; i < n; i++) {
      let d = heads[i] - heads[i - 1];
      d = Math.atan2(Math.sin(d), Math.cos(d));
      heads[i] = heads[i - 1] + d;
    }
    const tarmac = this.biome.roadKind === 'tarmac';
    const surf = this.spec.surfaces;
    const made = (i: number) => {
      if (this.biome.family === 'industrial') return sealed(this.roadKindAt(i) ?? this.biome.roadKind);
      if (!surf) return tarmac;
      const f = (i - this.startIndex) / Math.max(1, this.finishIndex - this.startIndex);
      let k = surf[0][1];
      for (const [at, kind] of surf) if (f >= at) k = kind;
      return k === 'tarmac';
    };
    this.bank = bankProfile(heads, made, this.spec.seed);
    const sw = this.switchbacks;
    for (let i = 0; i < n; i++) {
      let k = 1;
      if (this.inTownIdx(i) || this.tunnelIdx(i, 30) || i < this.startIndex + 40 || (sw && i > sw.a - 30 && i < sw.b + 30) || this.yardIdx(i, 25)) k = 0;
      for (const br of this.bridges) k = Math.min(k, smoothstep(br.half + 8, br.half + 30, Math.abs(i - br.i)));
      for (const c of this.crossings) k = Math.min(k, smoothstep(60, 110, Math.min(Math.abs(i - c.a), Math.abs(i - c.b))));
      for (const f of this.fords) k = Math.min(k, smoothstep(20, 50, Math.abs(i - f.i)));
      if (this.stone) k *= 1 - this.stone[i];
      for (const q of this.sites) k *= smoothstep(4, 30, Math.max(q.a - i, i - q.b));
      this.bank[i] *= k;
    }
  }

  /** Calls for crests that hide what comes next. */
  private callCrests(): void {
    const ys = this.ys;
    const rise = (i: number) => ys[i] - (ys[i - 25] + ys[i + 25]) / 2;
    let last = -Infinity;
    for (let i = this.startIndex + 90; i < this.finishIndex - 80; i += 4) {
      const r = rise(i);
      if (r < 1.3 || r < rise(i - 4) || r < rise(i + 4) || i - last < 180) continue;
      if (this.inTownIdx(i) || this.onStone(i) || this.siteOf(i, 25) || this.jumpAt.some((j) => Math.abs(j - i) < 60)) continue;
      // Already called with the corner beyond it.
      if (this.notes.some((nt) => (nt.crest && nt.index - i > -10 && nt.index - i < 50) || ((nt.bump || nt.kind === 'crest') && Math.abs(nt.index - i) < 120))) continue;
      last = i;
      this.notes.push({ index: i - 10, dir: 1, severity: 0, length: 20, kind: 'crest' });
    }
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
    evenStretch(this.ys, a, b, ease);
  }

  private makeBridges(): void {
    let x0 = Infinity,
      x1 = -Infinity,
      z0 = Infinity,
      z1 = -Infinity;
    for (let i = 0; i < this.length; i++) {
      x0 = Math.min(x0, this.xs[i]);
      x1 = Math.max(x1, this.xs[i]);
      z0 = Math.min(z0, this.zs[i]);
      z1 = Math.max(z1, this.zs[i]);
    }
    // Inside the heightfield (300 m margin), with room for the valley sides.
    const bounds = { x0: x0 - 230, x1: x1 + 230, z0: z0 - 230, z1: z1 + 230 };
    const wetLand = !!this.biome.water;
    const crossings = [...this.bridgeAt.map((i) => ({ i, via: 0 })), ...this.viaductAt.map((v) => ({ i: v.i, via: v.half }))];
    for (const { i, via } of crossings) {
      const r = mulberry32(this.spec.seed * 131 + i * 7);
      let w: number;
      let dry: boolean;
      let plain0 = 0;
      let skew: number;
      let slopeK = 3.6;
      let run: number;
      let half: number;
      let level: number;
      const bankOf = (w: number) => (dry ? 3 + 0.5 * w : River.bankWidth(w));
      const bankHOf = (w: number) => (dry ? 0.3 : River.bankHeight(w));
      const span = (w: number, run: number) => Math.ceil((w + bankOf(w) + plain0 + 0.8) / Math.cos(skew) + run);
      if (via) {
        // A broad valley, its sides running gently down from the deck ends,
        // with a stream along its floor (or none).
        half = via;
        slopeK = lerp(2.4, 4.4, smoothstep(50, 250, half));
        dry = !wetLand || r() < 0.35;
        w = dry ? 4 + r() * 10 : 1.5 + r() * 7;
        plain0 = dry ? 0 : 8 + r() * 22;
        skew = (r() - 0.5) * 0.3;
        run = Math.max(10, half - (w + bankOf(w) + plain0 + 0.8) / Math.cos(skew));
        level = NaN;
      } else {
        // From a brook under a 10 m bridge to a wide river needing a long one;
        // and now and then a dry gully.
        const size = this.spec.river ?? r();
        const k = r();
        dry = !wetLand || r() < 0.2;
        w = size < 0.28 ? 0.8 + k * 1.7 : size < 0.55 ? 3 + k * 3 : size < 0.8 ? 7 + k * 7 : 16 + k * 14;
        if (dry) w = Math.min(w, 2 + k * 4);
        skew = w < 2.6 ? 0 : (r() - 0.5) * 0.45;
        // How far the deck stands above the floodplain sets how far the valley
        // sides run out, and so the bridge's length: deep valleys get long ones.
        const runOf = (w: number) => {
          const top = this.ys[i] - (bankHOf(w) + (dry ? 2.2 : 1.6) + 0.1 * w);
          const e = w + bankOf(w);
          const ground = Math.min(...[-e, 0, e].map((o) => this.terrainRaw(this.xs[i] - this.dzs[i] * o, this.zs[i] + this.dxs[i] * o)));
          const lvl = Math.min(top, Math.max(ground - bankHOf(w) - 0.5, top - 24));
          return River.runFor(w, this.ys[i] - lvl - bankHOf(w));
        };
        run = runOf(w);
        half = span(w, run);
        // The road must run straight enough over the whole span.
        while (w > 1 && !(i - half - 40 > this.startIndex && i + half + 40 < this.finishIndex && this.straightAround(i, half + 16, half + 16, 0.011) && this.turnOver(i - half, i + half) < 0.35)) {
          w *= 0.82;
          run = Math.min(run, runOf(w));
          half = span(w, run);
        }
        level = NaN;
      }
      // A deck is a straight ramp: the road and the ground at its ends follow it.
      this.levelProfile(i - half - 8, i + half + 8, via ? 60 : 30);
      const path: Bridge['path'] = [];
      for (let k = i - half - BRIDGE_PATH; k <= i + half + BRIDGE_PATH; k++) path.push({ x: this.xs[k], z: this.zs[k], dx: this.dxs[k], dz: this.dzs[k] });
      const y0 = this.ys[i - half];
      const y1 = this.ys[i + half];
      const deck = Math.min(y0, y1);
      level = via ? deck - run / slopeK - bankHOf(w) - 1 : deck - (bankHOf(w) + (dry ? 2.2 : 1.6) + 0.1 * w);
      const river = new River({
        seed: this.spec.seed + i,
        cx: this.xs[i],
        cz: this.zs[i],
        rdx: this.dxs[i],
        rdz: this.dzs[i],
        w,
        dry,
        plain0,
        skew,
        keep: half + 6,
        level,
        run,
        slopeK,
        maxRun: Math.max(90, run + 30),
        follow: !via && !dry ? this.followFor(i, half, w, r) : null,
        xs: this.xs,
        zs: this.zs,
        dxs: this.dxs,
        dzs: this.dzs,
        crossing: i,
        half,
        bounds,
        terrain: (x, z) => this.terrainRaw(x, z),
        sea: this.coast ? (x, z) => this.coast!.inland(x, z) < -12 : undefined,
        minLevel: this.coast ? SEA_LEVEL + 0.02 : undefined,
        others: this.rivers.slice(),
      });
      if (river.mouth && this.coast) this.openMouth(river, this.coast);
      river.finish();
      this.rivers.push(river);
      this.bridges.push({
        i,
        cx: this.xs[i],
        cz: this.zs[i],
        dx: this.dxs[i],
        dz: this.dzs[i],
        half,
        deck: 2.9,
        ...this.deckPaving(i),
        y0,
        y1,
        floor: river.pts[river.mid].level - (dry ? 0.3 : River.depthOf(w)),
        river,
        path,
      });
      // The deck is narrower than the road, and has no ditches.
      for (let k = i - half - 24; k <= i + half + 24; k++) {
        const t = smoothstep(half + 24, half, Math.abs(k - i));
        this.hw[k] = lerp(this.hw[k], 2.7, t);
        this.ditchD[k] = 0;
      }
      const note = this.notes.find((nt) => nt.kind === 'bridge' && nt.index === i - 16);
      if (note) {
        note.index = Math.min(note.index, i - half - 5);
        note.length = 2 * half + 6;
        if (half > 26) note.extra = half > 110 ? 'VERY LONG BRIDGE' : 'LONG BRIDGE';
      }
    }
  }

  /** Tarmac where the road over the bridge is tarmac, concrete otherwise. */
  private deckPaving(i: number): { paved: DeckKind; surface: Surface } {
    const paved: DeckKind = (this.roadKindAt(i) ?? this.biome.roadKind) === 'tarmac' ? 'tarmac' : 'concrete';
    return { paved, surface: deckSurface(paved, this.biome) };
  }

  /** Sometimes a river turns to run beside the road for a while, where the
   *  road is free of other features and not too twisty. */
  private followFor(i: number, half: number, w: number, r: () => number): Follow | null {
    if (r() > 0.45) return null;
    const side: 1 | -1 = r() < 0.5 ? 1 : -1;
    const dir: 1 | -1 = r() < 0.5 ? 1 : -1;
    const off = w + River.bankWidth(w) + 12 + r() * 22;
    const want = 120 + r() * 720;
    let j = i + dir * (half + 12);
    let n = 0;
    const others = [...this.bridgeAt.filter((b) => b !== i), ...this.viaductAt.map((v) => v.i)];
    while (n < want + 120) {
      if (j < this.startIndex + 30 || j > this.finishIndex - 30) break;
      if (this.curvature(j, 10) > 1 / (off + 30)) break;
      if (others.some((b) => Math.abs(b - j) < 120) || this.tunnelIdx(j, 40) || this.fords.some((f) => Math.abs(f.i - j) < 60) || this.inTownIdx(j)) break;
      j += dir;
      n++;
    }
    const len = Math.min(want, n - off - 60);
    if (len < 80) return null;
    return { half: side, dir, off, from: off * 0.8 + 8, len };
  }

  /** The sea reaches in to meet a river: an inlet as deep as the road allows. */
  private openMouth(river: River, coast: Coast): void {
    const m = river.mouth!;
    const halfZ = m.w * 2.2 + 34;
    let room = Infinity;
    for (let j = 0; j < this.length; j += 2) {
      if (Math.abs(this.zs[j] - m.z) > halfZ + 30) continue;
      room = Math.min(room, coast.inland(this.xs[j], this.zs[j]) - this.hw[j] - 30);
    }
    const depth = clamp(Math.min(30 + 3 * m.w, room), 0, 160);
    if (depth > 4) coast.mouths.push({ z: m.z, half: halfZ, depth });
    river.trimMouth((x, z) => coast.inland(x, z) < -6);
  }

  /** In a river or on its banks, within `pad`. */
  wetAt(x: number, z: number, pad = 0): boolean {
    for (const rv of this.rivers) {
      const h = rv.hit(x, z);
      if (h && rv.wet(h, pad)) return true;
    }
    return false;
  }

  /** Mud at the water's edge and gravel on the bars (0..1 each). */
  riverLook(x: number, z: number): { mud: number; bar: number } | null {
    for (const rv of this.rivers) {
      const h = rv.hit(x, z);
      if (h && Math.abs(h.perp) < h.w * 1.5 + 12) return rv.look(h);
    }
    return null;
  }

  /** The bridge being driven over at (x, z): not one passing overhead. */
  bridgeOn(x: number, z: number): Bridge | null {
    for (const br of this.bridges) {
      const reach = br.half + BRIDGE_PATH + br.deck + 0.45;
      if ((x - br.cx) ** 2 + (z - br.cz) ** 2 > reach * reach) continue;
      const at = bridgeLocal(br, x, z);
      if (Math.abs(at.along) > br.half + 1 || Math.abs(at.perp) > br.deck + 0.45) continue;
      if (!(this.level < bridgeHeight(br, at.along) - 3.5)) return br;
    }
    return null;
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
      if (this.decks?.on(i)) continue; // up on the deck: not on the ground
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

    const hills = this.tunnels.map((tn) => makeTunnelHill(this, tn.a, tn.b, this.length, this.spec.seed));
    for (const i of this.arches) hills.push(makeArchRidge(this, i, this.length, this.spec.seed));
    const snow = this.biome.snowbanks ?? 0;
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
          let ry = n2 === n ? this.ys[n] : lerp(this.ys[n], this.ys[n2], Math.min(1, Math.abs(along)));
          const sw = this.switchbacks;
          // (Not right at the ends, where the road is simply the nearest one.)
          if (sw && n >= sw.a + 25 && n <= sw.b - 25) ry = legHeight(this, sw.legs, x, z, ry);
          const d = Math.min(this.dist[idx], perp + 0.0);
          this.dist[idx] = d;
          // Banked: the road leans across, its verges following the edges.
          const bk = this.bank[n];
          if (bk !== 0) ry += bk * clamp(ex * this.dzs[n] - ez * this.dxs[n], -(this.hw[n] + 1.5), this.hw[n] + 1.5);
          {
          const hw = this.hw[n];
          // Villages sit on a level shelf beside the road.
          const tk = town ? smoothstep(town[0] - 40, town[0], n) * (1 - smoothstep(town[1], town[1] + 40, n)) : 0;
          const flat = lerp(hw + 2.2, hw + 16, tk);
          let w = smoothstep(flat, STAMP_RADIUS - 4, d);
          const sk = this.shelfK ? this.shelfK[n] : 0;
          w = shelfBlend(w, d, hw, sk);
          // The road's embankment stops short of the shore, so beaches stay
          // low and cliffs stay sheer.
          if (this.coast) w = Math.max(w, smoothstep(26, 10, this.coast.inland(x, z)) * smoothstep(hw + 3, hw + 12, d));
          const dd = this.ditchD[n];
          const dw = 1.1 + dd * 0.5;
          let side = -dd * Math.exp(-(((d - (hw + 1.6 + dw)) / dw) ** 2));
          // Winter: snow ploughed into banks along the road edges (not where
          // they would spill onto a bridge deck).
          const banks = this.bridges.some((br) => Math.abs(br.i - n) < br.half + 6) ? 0 : snow * (this.stone ? 1 - this.stone[n] : 1);
          if (banks > 0) side = Math.max(side * (1 - banks), 0) + banks * (0.75 + 0.35 * (fbm(n / 40, 2.2, this.spec.seed, 2) * 0.5 + 0.5)) * Math.exp(-(((d - (hw + 2.1)) / 1.35) ** 2));
          let ground = lerp(ry, t, w);
          ground = openVerge(ground, ry, d, hw, this.levels.hills, this.spec.seed, n, ex * this.dzs[n] - ez * this.dxs[n] >= 0 ? 1 : -1, STAMP_RADIUS, sk);
          t = ground + side * (1 - w) * (1 - tk);
          }
        }
        // The public roads at the ends, and the levelled ground of the service park and stop control.
        t = this.onEnds(x, z, t, n, this.dist[idx]);
        // Tunnels run under a hill, entered along rock cuttings.
        if (hills.length) t = this.onHills(hills, x, z, t, n, this.dist[idx]);
        // On a works the land lies under its floors. (What is dug under it: worksCut.ts.)
        for (const site of this.sites) {
          if (!site.land || (x - site.land.mid.x) ** 2 + (z - site.land.mid.z) ** 2 > site.land.mid.r ** 2) continue;
          const y = site.land.under(x, z);
          if (y < Infinity) t = y;
          else if (n >= site.a + site.gates[0] && n <= site.a + site.gates[1]) t = this.terrainRaw(x, z);
        }
        if (this.waters.length) t = this.seaBed(x, z, t);
        // The creeks of the fords (not across some other part of the road).
        for (const f of this.fords) {
          if (n >= 0 && Math.abs(n - f.i) > 60 && this.dist[idx] < 20) continue;
          t = creekGround(f, x, z, t);
        }
        this.height[idx] = t;
      }
    }
    this.carveRivers();
    this.carveUnderpasses();
    this.rockShape();
  }

  /** The ground at (x, z), whatever road passes over it, as `DeckLayer.nearer` asks. */
  groundUnder(x: number, z: number): number {
    if (this.cityGround) return this.cityGround.at(x, z);
    const h = this.cellSample(this.height, x, z);
    return Number.isNaN(h) ? this.terrainRaw(x, z) : h;
  }

  /** Under an overpass the ground is the lower road's: a cutting whose banks
   *  climb to meet the deck ends. */
  private carveUnderpasses(): void {
    for (const br of this.bridges) {
      if (br.over === undefined) continue;
      const R = br.half + 30;
      const i0 = Math.max(0, Math.floor((br.cx - R - this.ox) / CELL));
      const i1 = Math.min(this.nx - 1, Math.ceil((br.cx + R - this.ox) / CELL));
      const j0 = Math.max(0, Math.floor((br.cz - R - this.oz) / CELL));
      const j1 = Math.min(this.nz - 1, Math.ceil((br.cz + R - this.oz) / CELL));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const x = this.ox + i * CELL;
          const z = this.oz + j * CELL;
          const at = bridgeLocal(br, x, z);
          const k = 1 - smoothstep(br.half - 0.5, br.half + 1.5, Math.abs(at.along));
          if (k <= 0 || Math.abs(at.perp) > br.deck + 40) continue;
          const low = this.closestIn(x, z, br.over - 90, br.over + 90);
          const n = low.i;
          const ex = x - this.xs[n];
          const ez = z - this.zs[n];
          const along = ex * this.dxs[n] + ez * this.dzs[n];
          const perp = Math.abs(ex * this.dzs[n] - ez * this.dxs[n]);
          const n2 = clamp(n + (along >= 0 ? 1 : -1), 0, this.length - 1);
          const ry = lerp(this.ys[n], this.ys[n2], Math.min(1, Math.abs(along)));
          const g = ry + Math.max(0, perp - (this.hw[n] + 2.5)) / UNDER_BANK;
          const idx = j * this.nx + i;
          if (g < this.height[idx]) this.height[idx] = lerp(this.height[idx], g, k);
        }
    }
  }

  /** Nearest sample in [a, b] to (x, z), and how far. */
  closestIn(x: number, z: number, a: number, b: number): { i: number; d: number } {
    a = Math.max(0, a);
    b = Math.min(this.length - 1, b);
    let best = Infinity;
    let at = a;
    for (let k = a; k <= b; k += 3) {
      const d = (this.xs[k] - x) ** 2 + (this.zs[k] - z) ** 2;
      if (d < best) {
        best = d;
        at = k;
      }
    }
    for (let k = Math.max(a, at - 2); k <= Math.min(b, at + 2); k++) {
      const d = (this.xs[k] - x) ** 2 + (this.zs[k] - z) ** 2;
      if (d < best) {
        best = d;
        at = k;
      }
    }
    return { i: at, d: Math.sqrt(best) };
  }

  /**
   * The bridge where the road passes over itself: a concrete deck as long as
   * the cutting below needs, on two piers either side of the lower road.
   */
  private makeOverpasses(): void {
    for (const c of this.crossings) {
      const { up, low } = c;
      const D = this.ys[up] - this.ys[low];
      const sin = Math.max(0.5, Math.abs(this.dxs[up] * this.dzs[low] - this.dzs[up] * this.dxs[low]));
      const hwL = this.hw[low];
      // The cutting's banks rise from the lower road's verges to the deck ends.
      const reach = hwL + 2.5 + (D - 0.6) * UNDER_BANK;
      const half = Math.ceil(reach / sin) + 1;
      this.levelProfile(up - half - 8, up + half + 8, 30);
      const path: Bridge['path'] = [];
      for (let k = up - half - BRIDGE_PATH; k <= up + half + BRIDGE_PATH; k++) path.push({ x: this.xs[k], z: this.zs[k], dx: this.dxs[k], dz: this.dzs[k] });
      const pier = (hwL + 3.4) / sin;
      this.bridges.push({
        i: up,
        cx: this.xs[up],
        cz: this.zs[up],
        dx: this.dxs[up],
        dz: this.dzs[up],
        half,
        deck: 3.4,
        ...this.deckPaving(up),
        y0: this.ys[up - half],
        y1: this.ys[up + half],
        floor: this.ys[low],
        over: low,
        piers: [-pier, pier],
        path,
      });
      for (let k = up - half - 24; k <= up + half + 24; k++) {
        this.hw[k] = lerp(this.hw[k], Math.min(this.hw[k], 3.3), smoothstep(half + 24, half, Math.abs(k - up)));
        this.ditchD[k] = 0;
      }
      for (let k = low - 40; k <= low + 40; k++) {
        this.ditchD[k] = 0;
        this.rough[k] = 0;
      }
      // The piers are solid, from the ground up to the deck.
      const br = this.bridges[this.bridges.length - 1];
      const rot = Math.atan2(br.dx, br.dz);
      for (const t of br.piers!) {
        const p = bridgePoint(br, t, 0);
        this.addObstacle({ x: p.x, z: p.z, r: 1, kind: 'wall', scale: 1, h: D + 2, y1: Math.min(this.ys[low], bridgeHeight(br, t)) + D - 1.3, box: { cx: p.x, cz: p.z, ux: Math.cos(rot), uz: -Math.sin(rot), hw: br.deck - 0.2, hd: 0.7 } });
      }
      this.notes.push({ index: up - half - 30, dir: 1, severity: 0, length: 2 * half + 6, kind: 'bridge', extra: 'OVER BRIDGE' });
      this.notes.push({ index: low - 34, dir: 1, severity: 0, length: 20, kind: 'bridge', extra: 'UNDER BRIDGE' });
    }
  }

  /** Steep ground away from the road turns to rock: ledges where the strata
   *  outcrop (bare risers, grassy shelves) and a craggy, broken surface. */
  private rockShape(): void {
    const rk = ROCKINESS[this.biome.id] ?? 0.5;
    const { nx, nz } = this;
    const src = this.height.slice();
    const seed = this.spec.seed;
    const EDGE = 10; // cells left alone at the border, where the far land joins
    for (let j = 1; j < nz - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const idx = j * nx + i;
        const gx = (src[idx + 1] - src[idx - 1]) / (2 * CELL);
        const gz = (src[idx + nx] - src[idx - nx]) / (2 * CELL);
        let k = smoothstep(0.45, 0.95, Math.hypot(gx, gz));
        if (k <= 0) continue;
        k *= smoothstep(0, EDGE, Math.min(i, j, nx - 1 - i, nz - 1 - j));
        const n = this.nearest[idx];
        // The road, its verges and cuttings, tunnel mouths and the village stay as built.
        if (n >= 0) {
          k *= smoothstep(this.hw[n] + 5, this.hw[n] + 14, this.dist[idx]);
          if ((this.tunnelIdx(n, 40) || this.inTownIdx(n)) && this.dist[idx] < 70) k = 0;
        }
        const x = this.ox + i * CELL;
        const z = this.oz + j * CELL;
        // Some slopes are rockier than others.
        k *= rk * (0.55 + 0.45 * smoothstep(-0.3, 0.3, fbm(x / 70, z / 70, seed + 97, 2)));
        if (k < 0.02) continue;
        if (this.coast && this.coast.inland(x, z) < 6) continue;
        if (this.rivers.length && this.wetAt(x, z, 2)) continue;
        if (this.fords.length && this.inFord(x, z)) continue;
        const h = src[idx];
        // Strata: bands a few metres apart, gently dipping and wavering.
        const sp = 4.5 + 3 * (fbm(x / 160, z / 160, seed + 91, 2) * 0.5 + 0.5);
        const warp = fbm(x / 55, z / 55, seed + 93, 2) * 3.5 + (x * 0.011 - z * 0.006);
        const u = (h + warp) / sp;
        const f = u - Math.floor(u);
        // A shelf, then a riser: centred so the slope keeps its height on average.
        const ledge = (Math.floor(u) + smoothstep(0.55, 1, f) + 0.3) * sp - warp;
        const crag = (Math.abs(fbm(x / 5.5, z / 5.5, seed + 95, 3)) - 0.28) * 1.5;
        this.height[idx] = lerp(h, ledge, k * 0.8) + crag * k;
      }
  }

  /** River valleys. Under a bridge they stay inside the deck, so the ground
   *  meets both ends of it at road height; elsewhere the road keeps its
   *  embankment. Where a river loops back on itself, the lower ground wins. */
  private carveRivers(): void {
    const N = this.nx * this.nz;
    const cand = new Float32Array(N);
    for (const br of this.bridges) {
      const rv = br.river;
      if (!rv) continue;
      cand.fill(Infinity);
      rv.sweep(this.ox, this.oz, this.nx, this.nz, CELL, (idx, x, z, h) => {
        const y = rv.ground(h, this.height[idx], x, z, br.i);
        if (y < cand[idx]) cand[idx] = y;
      });
      for (let idx = 0; idx < N; idx++) {
        if (cand[idx] === Infinity) continue;
        const n = this.nearest[idx];
        let g = 1;
        if (n >= 0) {
          g = smoothstep(this.hw[n] + 3, this.hw[n] + 18, this.dist[idx]);
          if (Math.abs(n - br.i) < br.half + 12) {
            const x = this.ox + (idx % this.nx) * CELL;
            const z = this.oz + Math.floor(idx / this.nx) * CELL;
            g = Math.max(g, 1 - smoothstep(br.half - 3.5, br.half - 1, Math.abs(bridgeLocal(br, x, z).along)));
          }
        }
        // Toward the edge of the map the valley fades out: the far land beyond knows nothing of it.
        const ci = idx % this.nx;
        const cj = (idx - ci) / this.nx;
        g *= smoothstep(4, 28, Math.min(ci, cj, this.nx - 1 - ci, this.nz - 1 - cj));
        if (g > 0) this.height[idx] = lerp(this.height[idx], cand[idx], g);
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
    if (this.sites.length) {
      const f = this.worksFloor(x, z);
      if (f) return f.floors!.hit.y;
    }
    let h = this.cellSample(this.height, x, z);
    if (Number.isNaN(h)) h = this.terrainRaw(x, z);
    // (Down in a lane of the works: not the land behind its wall.)
    if (this.worksCut && h > this.level + 0.9) {
      const y = this.worksCut.beside(x, z, this.level);
      if (!Number.isNaN(y)) return y;
    }
    if (this.creekHost) {
      const c = creekHeightAt(this.creekHost, x, z);
      if (!Number.isNaN(c)) return c;
    }
    if (this.stone) {
      const i = this.nearestIndex(x, z);
      if (i >= 0 && this.stone[i] > 0) h = stoneGround(this, i, this.stone[i], x, z, h);
    }
    if (this.bridges.length) {
      // The slab is drawn 0.45 m wider than the driving width (parapets stand on it).
      const d = this.deckAt(x, z, 0.45);
      // Something well below a deck is under it, on the ground.
      if (d > h && !(this.level < d - 3.5)) return d;
    }
    if (this.decks) {
      // (Asked at no height in particular: the ground, where everything is placed.)
      const d = this.decks.heightAt(x, z);
      if (d > h && this.level > d - UNDER) return d;
    }
    return h;
  }
  /** Height of whatever the next queries are about (NaN: the top surface). */
  level = NaN;

  /** Height of the terrain only (under bridges too). */
  groundAt(x: number, z: number): number {
    if (this.creekHost) {
      const c = creekHeightAt(this.creekHost, x, z);
      if (!Number.isNaN(c)) return c;
    }
    const h = this.cellSample(this.height, x, z);
    return Number.isNaN(h) ? this.terrainRaw(x, z) : h;
  }

  /** Old-town (nipponStream.ts): the onsen street's creek, when the stage has one. */
  creekHost: StreamHost | null = null;
  /** The terrain mesh's height at a vertex (lowered round a creek), when set. */
  meshY?: (x: number, z: number, y: number) => number;
  /** Is road sample i paved in stone (old quarters), when set. */
  pavedAt?: (i: number) => boolean;
  /** Is the road at sample i kept free of ice (a winter onsen street)? */
  warmAt?: (i: number) => boolean;
  /** Behind a creek: where a plot's forecourt starts, out from the road's edge (townKit.ts `setbackAt`). */
  creekFront?: (x: number, z: number) => number;

  /** Height the wheels feel: ground plus small surface bumps. */
  physicsHeightAt(x: number, z: number, bumpiness: number): number {
    const h = this.heightAt(x, z) + valueNoise(x * 0.35, z * 0.35, 7) * bumpiness * 0.45;
    const y = this.yards;
    if (!y) return h;
    let d = y.rails.length ? railBump(y.rails, x, z) : 0;
    if (y.gutters.length) {
      const i = this.nearestIndex(x, z);
      if (i >= 0) d += gutterDip(y, i, (x - this.xs[i]) * -this.dzs[i] + (z - this.zs[i]) * this.dxs[i], this.hw[i]);
    }
    return h + d;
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
    if (this.sites.length) {
      const s = this.wayOf(x, z);
      if (s) return s.samples!.near(x, z, this.level, this.ys).d;
    }
    let d = this.cellSample(this.dist, x, z);
    if (Number.isNaN(d) || d > 1e8) d = 1e9;
    return this.decks?.nearer(x, z, this.level, d, this.groundUnder(x, z)) ? this.decks.hit.d : d;
  }

  surfaceAt(x: number, z: number): SurfaceSample {
    let s = this.drySurfaceAt(x, z);
    if (!this.cloud) return s;
    if (s.onRoad && this.loose.length) s = looseOver(s, this.loose, this.nearestIndex(x, z));
    const dense = cloudDensity(this.cloud, this.heightAt(x, z));
    return dense > 0.3 ? { ...s, surface: cloudSurface(s.surface, dense) } : s;
  }

  loose: [number, number][] = [];
  /** The road with oil on it (spills, era-2 industry). */
  private oilSurf: Surface | null = null;

  /** The sea of cloud over the stage (cloud lands only). */
  cloud: CloudLayer | null = null;

  cloudAt(): CloudLayer | null {
    return this.cloud;
  }
  /** Trees give out above this height (cloud lands with a tree line). */
  private treeLine = Infinity;

  /** Lays the sea of cloud at the height the road's own heights call for. */
  private layCloud(): void {
    const c = this.biome.cloud;
    if (!c) return;
    this.cloud = layerOver(c, this.ys, this.startIndex, this.finishIndex);
    if (c.treeLine !== undefined) this.treeLine = this.cloud.top + c.treeLine;
    // Snow on the highest peaks only, far above the cloud.
    if (c.snowAbove !== undefined) this.biome.snowLine = this.cloud.top + c.snowAbove;
  }

  /** 1 where trees grow, falling to 0 over the tree line. */
  belowTreeLine(x: number, z: number): number {
    if (this.treeLine === Infinity) return 1;
    const y = this.heightAt(x, z);
    // Ragged: the trees reach higher up the gullies than over the spurs.
    const t = this.treeLine + fbm(x / 120, z / 120, this.biome.seed + 5, 2) * 40;
    return 1 - smoothstep(t - 25, t + 15, y);
  }

  private drySurfaceAt(x: number, z: number): SurfaceSample {
    if (this.sites.length && this.floorKinds) {
      const s = this.worksFloor(x, z);
      if (s) {
        const { kind, inside, area } = s.floors!.hit;
        let film: 'oil' | 'water' | 'dust' | null = null;
        if (area >= 0) for (const f of s.works.areas[area].films) if ((f.x - x) ** 2 + (f.z - z) ** 2 < f.r * f.r) film = f.kind;
        return { surface: this.floorKinds.of(kind, inside >= 0, film), onRoad: true, dist: this.distanceToRoad(x, z) };
      }
      const p = this.pitAt(x, z);
      if (p) {
        const y = this.heightAt(x, z) - p.y;
        const d = this.distanceToRoad(x, z);
        for (const q of p.pit!.ponds) if (y < q.y - 0.06 && Math.hypot(q.x - x, q.z - z) < q.r * 1.3) return { surface: FORD_WATER, onRoad: false, dist: d, depth: q.y - y };
        // (The way is rolled hard, the benches beside it are loose.)
        return { surface: this.floorKinds.of(d < this.hw[Math.max(0, this.nearestIndex(x, z))] + 0.6 ? 'gravel' : 'dirt', false, null), onRoad: true, dist: d };
      }
    }
    const d = this.distanceToRoad(x, z);
    const ni = this.nearestIndex(x, z);
    const hw = ni >= 0 ? this.hw[ni] : ROAD_HALF;
    const onRoad = d < hw + 0.3;
    const b = this.biome;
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
    const br = this.bridges.length ? this.bridgeOn(x, z) : null;
    if (br) {
      const ice = b.ice && this.iceAt(x, z) ? b.ice.surface : null;
      return { surface: ice ?? br.surface, onRoad: true, dist: d };
    }
    if (this.mud.count) {
      const m = this.mud.at(x, z);
      if (m > 0) return { surface: mudSurface(onRoad ? b.road : b.verge, m), onRoad, dist: d, mud: m };
    }
    // The public roads at the ends, and the gravel of the aprons.
    if (!onRoad && (ni < 0 || ni < this.startIndex || ni > this.finishIndex)) {
      if (this.onJunction(x, z)) return { surface: this.townSurf, onRoad: true, dist: d };
      if (this.pads.length && this.padAt(x, z) > 0.5) return { surface: this.apronSurf, onRoad: true, dist: d };
    }
    if (onRoad) {
      if (this.yards?.spills.length && onSpill(this.yards.spills, x, z)) return { surface: (this.oilSurf ??= oilSurface(b.road)), onRoad, dist: d };
      if (this.puddles.length && this.puddleAt(x, z)) return { surface: this.puddleSurf, onRoad, dist: d };
      const ice = b.ice;
      if (ice && this.iceAt(x, z)) return { surface: ice.surface, onRoad, dist: d };
      if (this.town && ni >= this.town[0] && ni <= this.town[1]) return { surface: this.townSurf, onRoad, dist: d };
      const own = this.paving.length && ni >= 0 ? this.roadSurfaceAt(ni) : null;
      if (own) return { surface: own, onRoad, dist: d };
      if (ni >= 0 && this.rough[ni] > 0.55) return { surface: this.roughRoad, onRoad, dist: d };
      return { surface: b.road, onRoad, dist: d };
    }
    return { surface: b.verge, onRoad, dist: d };
  }

  // ---------------------------------------------------------------- start and finish
  /**
   * A stage starts from a public road and ends at one, so neither end of it
   * stops in the middle of nowhere: a tarmac road crosses each end (as far as
   * it can either way without running into the stage). Before the start lies
   * the service park, after the finish the stop control, each on a levelled
   * gravel apron beside the road.
   */
  private planEnds(): void {
    const n = this.length;
    const near = (x: number, z: number, end: number) => this.otherRoad(end)(x, z);
    for (const end of [0, n - 1]) {
      const ux = this.dzs[end];
      const uz = -this.dxs[end];
      const x = this.xs[end];
      const z = this.zs[end];
      const run = (sgn: number) => {
        let t = 0;
        for (; t < 240; t += 4) {
          const px = x + ux * sgn * (t + 4);
          const pz = z + uz * sgn * (t + 4);
          if (near(px, pz, end) || (this.coast && this.coast.inland(px, pz) < 14)) break;
          let hit = false;
          for (let k = Math.max(0, end - 70); k < Math.min(n, end + 70) && !hit; k += 3) if (Math.abs(k - end) > 25 && (this.xs[k] - px) ** 2 + (this.zs[k] - pz) ** 2 < 18 * 18) hit = true;
          if (hit) break;
        }
        return t;
      };
      const a = run(-1);
      const b = run(1);
      if (a + b < 30) continue;
      const len = a + b + 1;
      const ys = junctionHeights(len, a, this.ys[end], (k) => this.terrainRaw(x + ux * (k - a), z + uz * (k - a)), this.coast ? SEA_LEVEL + 2.2 : -Infinity);
      this.junctions.push({ x, z, ux, uz, a, b, ys, hw: 3.3, end });
    }
    // Aprons: the service park beside the public road the stage starts from,
    // the stop control on past the finish. Wherever is clear and least steep.
    const apron = (cands: Pad[], self: number): void => {
      let best: Pad | null = null;
      let bs = Infinity;
      for (const pad of cands) {
        let score = 0;
        let ok = true;
        const vx = -pad.uz;
        const vz = pad.ux;
        for (let u = -1; u <= 1 && ok; u += 0.5)
          for (let v = -1; v <= 1 && ok; v += 0.5) {
            const px = pad.cx + pad.ux * pad.hl * u + vx * pad.hd * v;
            const pz = pad.cz + pad.uz * pad.hl * u + vz * pad.hd * v;
            if (near(px, pz, self) || (this.coast && this.coast.inland(px, pz) < 12)) ok = false;
            for (let k = Math.max(0, self - 70); k < Math.min(n, self + 70) && ok; k += 3) if ((this.xs[k] - px) ** 2 + (this.zs[k] - pz) ** 2 < (this.hw[k] + 4) ** 2) ok = false;
            for (const j of this.junctions) {
              const along = (px - j.x) * j.ux + (pz - j.z) * j.uz;
              if (Math.abs((px - j.x) * j.uz - (pz - j.z) * j.ux) < j.hw + 4 && along > -j.a - 4 && along < j.b + 4) ok = false;
            }
            score += Math.abs(this.terrainRaw(px, pz) - pad.y);
          }
        if (ok && score < bs) {
          bs = score;
          best = pad;
        }
      }
      if (best && bs < 30 * 25) this.pads.push(best);
    };
    const j0 = this.junctions.find((j) => j.end === 0);
    if (j0) {
      const cands: Pad[] = [];
      for (const along of [-38, 38, -60, 60, -26, 26])
        for (const back of [-1, 1]) {
          if (along < -j0.a + 26 || along > j0.b - 26) continue;
          // Across the public road from the stage road, or beside the stage road's mouth.
          const hd = 13;
          const off = (j0.hw + 6 + hd) * back;
          const cx = j0.x + j0.ux * along - this.dxs[0] * off;
          const cz = j0.z + j0.uz * along - this.dzs[0] * off;
          const y = j0.ys[clamp(Math.round(along) + j0.a, 0, j0.ys.length - 1)];
          cands.push({ cx, cz, ux: j0.ux, uz: j0.uz, hl: 24, hd, y, face: Math.atan2(this.dxs[0] * back, this.dzs[0] * back), kind: 'service' });
        }
      apron(cands, 0);
    }
    const stop = Math.min(this.finishIndex + 130, n - 40);
    this.stopAt = -1;
    if (stop > this.finishIndex + 40) {
      this.stopAt = stop;
      const cands: Pad[] = [];
      for (const d of [0, 15, -15, 30])
        for (const side of [-1, 1]) {
          const i = clamp(stop + d, 0, n - 1);
          const hd = 9;
          const c = this.sideOf(i, side, this.hw[i] + 5 + hd);
          cands.push({ cx: c.x, cz: c.z, ux: this.dxs[i], uz: this.dzs[i], hl: 15, hd, y: this.ys[i], face: Math.atan2(this.xs[i] - c.x, this.zs[i] - c.z), kind: 'stop' });
        }
      apron(cands, stop);
    }
  }
  /** Where the stop control is (sample), or -1. */
  stopAt = -1;

  /** Height `t` at (x, z) brought to the public roads and aprons near the ends. */
  private onEnds(x: number, z: number, t: number, n: number, d: number): number {
    // Some other stretch of the stage keeps its own ground.
    return endsHeight(this.junctions, this.pads, x, z, t, (j) => n >= 0 && Math.abs(n - j.end) > 90 && d < this.hw[n] + 4);
  }

  /** 0..1: how much (x, z) is on a gravel apron (soft, ragged edge). */
  padAt(x: number, z: number): number {
    return padWeight(this.pads, this.spec.seed, x, z);
  }

  /** On the tarmac of a public road at the ends? */
  onJunction(x: number, z: number, pad = 0.3): boolean {
    return onJunctionOf(this.junctions, x, z, pad);
  }

  /** Service tents, vans and flags in the park; boards at the stop control; signs at the junctions. */
  private dressEnds(rng: () => number): void {
    const put = (kind: EndProp['kind'], x: number, z: number, rot: number) => this.endProps.push({ kind, x, z, rot, seed: Math.floor(rng() * 1e6) });
    for (const p of this.pads) this.clearAround(p.cx, p.cz, Math.hypot(p.hl, p.hd) + 2, true);
    const service = this.pads.find((p) => p.kind === 'service');
    if (service) dressService(service, rng, put, (o) => this.addObstacle(o));
    // Stop control: boards either side, the marshals' hut and their car.
    if (this.stopAt > 0) {
      const i = this.stopAt;
      for (const side of [-1, 1]) {
        const b = this.sideOf(i, side, this.hw[i] + 1.6);
        put('stop', b.x, b.z, Math.atan2(-this.dxs[i], -this.dzs[i]));
        this.addObstacle({ x: b.x, z: b.z, r: 0.12, kind: 'post', scale: 1 });
      }
      const p = this.pads.find((q) => q.kind === 'stop');
      if (p) {
        const rot = p.face;
        this.addBuilding({ kind: 'shed', x: p.cx - p.ux * 6, z: p.cz - p.uz * 6, rot, w: 4, d: 3, h: 2.5, seed: Math.floor(rng() * 1e6) });
        put('car', p.cx + p.ux * 5, p.cz + p.uz * 5, rot + Math.PI / 2);
        this.addObstacle({ x: p.cx + p.ux * 5, z: p.cz + p.uz * 5, r: 1, kind: 'house', scale: 1, h: 1.4, box: { cx: p.cx + p.ux * 5, cz: p.cz + p.uz * 5, ux: Math.cos(rot + Math.PI / 2), uz: -Math.sin(rot + Math.PI / 2), hw: 0.95, hd: 2.1 } });
      }
    }
    // A give-way sign where the stage road meets each public road.
    for (const j of this.junctions) {
      const i = j.end;
      const toward = i === 0 ? 1 : -1; // along the stage road, away from the junction
      const k = clamp(i + toward * Math.round(j.hw + 4), 0, this.length - 1);
      const p = this.sideOf(k, -toward, this.hw[k] + 1.4);
      put('giveway', p.x, p.z, Math.atan2(this.dxs[k] * toward, this.dzs[k] * toward));
      // And a signpost across the way.
      const q = { x: j.x - j.ux * 0 + this.dxs[i] * -toward * (j.hw + 2.5), z: j.z + this.dzs[i] * -toward * (j.hw + 2.5) };
      put('sign', q.x, q.z, Math.atan2(this.dxs[i] * toward, this.dzs[i] * toward));
    }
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

  /** Icy patch on the road here? (only when it freezes) */
  iceAt(x: number, z: number): boolean {
    if (this.warmAt) {
      const i = this.nearestIndex(x, z);
      if (i >= 0 && this.warmAt(i)) return false;
    }
    return iceAtFor(this.biome.seed, this.biome.ice?.amount ?? 0, x, z);
  }

  /** The works whose way is the road nearest (x, z); `n`: the nearest sample of any, where known. */
  private wayOf(x: number, z: number, n?: number): SitePlan | null {
    if (n === undefined) {
      const i = Math.round((x - this.ox) / CELL);
      const j = Math.round((z - this.oz) / CELL);
      n = i < 0 || j < 0 || i >= this.nx || j >= this.nz ? -1 : this.nearest?.[j * this.nx + i] ?? -1;
    }
    if (n >= 0) return this.siteOf(n);
    for (const s of this.sites) if (outside(s.claim, x, z) < 1) return s;
    return null;
  }

  /** Nearest centreline sample index, or -1 if far from the road. */
  nearestIndex(x: number, z: number): number {
    const i = Math.round((x - this.ox) / CELL);
    const j = Math.round((z - this.oz) / CELL);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    const n = this.nearest[j * this.nx + i];
    if (this.sites.length) {
      const s = this.wayOf(x, z, n);
      if (s) return s.samples!.near(x, z, this.level, this.ys).i;
    }
    if (this.decks) {
      const d = this.cellSample(this.dist, x, z);
      return this.decks.nearer(x, z, this.level, d < 1e8 ? d : 1e9, this.groundUnder(x, z)) ? this.decks.hit.i : n;
    }
    if (n < 0 || !this.crossings.length) return n;
    // Where the road crosses itself the grid knows only one leg: take the
    // nearer, or (on both) the one at the height asked about.
    for (const br of this.bridges) {
      if (br.over === undefined || (x - br.cx) ** 2 + (z - br.cz) ** 2 > (br.half + 45) ** 2) continue;
      const a = this.closestIn(x, z, br.i - 90, br.i + 90);
      const b = this.closestIn(x, z, br.over - 90, br.over + 90);
      if (a.d > 30 && b.d > 30) return n;
      if (a.d < 12 && b.d < 12 && Number.isFinite(this.level)) return Math.abs(this.ys[a.i] - this.level) <= Math.abs(this.ys[b.i] - this.level) ? a.i : b.i;
      return a.d <= b.d ? a.i : b.i;
    }
    return n;
  }

  // ---------------------------------------------------------------- village
  private buildTown(rng: () => number): void {
    const [a, b] = this.town!;
    const mid = (a + b) >> 1;
    const asian = eastAsian(this.biome);
    // An East Asian village street holds a market: stalls along both sides
    // with the houses set back behind them, lanterns strung across.
    const m0 = asian ? Math.max(a + 12, mid - 45) : 0;
    const m1 = asian ? Math.min(b - 12, mid + 45) : -1;
    const market = (i: number) => i >= m0 && i <= m1;
    let churchDone = false;
    for (const side of [-1, 1]) {
      for (let i = a + 6; i < b - 6; ) {
        const big = rng() < 0.3;
        const w = big ? 9 + rng() * 3 : 6.5 + rng() * 2.5; // along the road
        const d = 6 + rng() * 2.5;
        const ci = Math.round(i + w / 2);
        if (rng() < 0.82) {
          const kind: Building['kind'] = !churchDone && side === 1 && ci > mid - 20 && ci < mid + 20 ? 'church' : 'house';
          const temple = asian && kind === 'church';
          const bw = temple ? 12 : kind === 'church' ? 8 : w;
          const bd = temple ? 10 : kind === 'church' ? 14 : d;
          const back = (market(ci) ? 3.6 : 0) + (temple ? 2.4 : 0);
          const off = this.hw[ci] + 3.2 + rng() * 2.5 + bd / 2 + back;
          const p = this.sideOf(ci, side, off);
          // Faces the road.
          const rot = Math.atan2(this.xs[ci] - p.x, this.zs[ci] - p.z);
          if (this.clearance(p.x, p.z) > bd / 2 + 2 && this.dryAt(p.x, p.z)) {
            this.addBuilding({ kind, x: p.x, z: p.z, rot, w: bw, d: bd, h: kind === 'church' ? (temple ? 4.6 : 7) : big ? 5.6 : 3.4 + rng() * 2.4, seed: Math.floor(rng() * 1e6) });
            if (kind === 'church') churchDone = true;
            // Garden wall / fence in front of some houses.
            if (kind === 'house' && !market(ci) && rng() < 0.5) {
              const fo = this.hw[ci] + 2.2;
              const pts: { x: number; z: number }[] = [];
              for (let k = Math.round(i); k <= Math.round(i + w); k += 2) pts.push(this.sideOf(k, side, fo));
              const style = this.biome.houseStyle;
              this.addRail({ kind: style === 'stone' || style === 'med' || style === 'tuscan' || style === 'asian' || style === 'japan' ? 'wall' : 'fence', pts }, 0.6);
            }
          }
          i += (kind === 'church' ? (temple ? bw : 14) : w) + 2 + rng() * 6;
        } else i += 6 + rng() * 6; // a gap: yard or side lane
      }
      // The market stalls, in runs with a gap now and then.
      for (let i = m0; i < m1; ) {
        const sw = 2.8 + rng() * 0.8;
        const ci = Math.round(i + sw / 2);
        if (rng() < 0.85) {
          const p = this.sideOf(ci, side, this.hw[ci] + 2.0 + 1.1);
          const rot = Math.atan2(this.xs[ci] - p.x, this.zs[ci] - p.z);
          if (this.clearance(p.x, p.z) > 1.5 && this.dryAt(p.x, p.z)) this.addBuilding({ kind: 'stall', x: p.x, z: p.z, rot, w: sw, d: 2.2, h: 2.4, seed: Math.floor(rng() * 1e6) });
        }
        i += sw + 0.6 + (rng() < 0.15 ? 4 : 0);
      }
    }
    if (asian) {
      // A painted gateway over the street at each end of the market, lanterns strung between.
      const across = (i: number, off: number) => [this.sideOf(i, -1, this.hw[i] + off), this.sideOf(i, 1, this.hw[i] + off)];
      for (const i of [m0 - 4, m1 + 4]) {
        const [l, r] = across(i, 1.4);
        this.decor.push({ kind: 'gate', x0: l.x, z0: l.z, x1: r.x, z1: r.z, seed: i });
        for (const p of [l, r]) this.addObstacle({ ...p, r: 0.4, kind: 'house', scale: 1, h: 6 });
      }
      for (let i = m0 + 8; i < m1 - 4; i += 15) {
        const [l, r] = across(i, 1.0);
        this.decor.push({ kind: 'lanterns', x0: l.x, z0: l.z, x1: r.x, z1: r.z, seed: i });
        for (const p of [l, r]) this.addObstacle({ ...p, r: 0.15, kind: 'post', scale: 1 });
      }
    }
    // Street lamps, spectators and blocks at the entry.
    for (let i = a + 10; i < b; i += 26) {
      if (market(i)) continue;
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

  /** Lowest and highest ground under a w x d footprint (and its middle). */
  footprintRange(x: number, z: number, w: number, d: number, rot: number): { lo: number; hi: number } {
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    let lo = Infinity;
    let hi = -Infinity;
    for (const [lx, lz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2], [0, 0], [0, -d / 2], [0, d / 2], [-w / 2, 0], [w / 2, 0]]) {
      const y = this.groundAt(x + lx * c + lz * sn, z - lx * sn + lz * c);
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    return { lo, hi };
  }

  /**
   * Levels a terrace under every building and the big landmarks, easing back
   * into the slope around it, so nothing stands with a corner in the air.
   * The road and its verges are left as they are.
   */
  private levelPads(): void {
    const pads: { x: number; z: number; rot: number; hw: number; hd: number }[] = [];
    for (const bd of this.buildings) pads.push({ x: bd.x, z: bd.z, rot: bd.rot, hw: bd.w / 2 + 0.6, hd: bd.d / 2 + 0.6 });
    for (const m of this.landmarks) {
      const r = m.kind === 'windmill' ? 3.4 : m.kind === 'pagoda' ? 5 : 0;
      if (r) pads.push({ x: m.x, z: m.z, rot: 0, hw: r, hd: r });
    }
    const M = 5; // metres over which the terrace eases into the slope
    for (const p of pads) {
      const { lo, hi } = this.footprintRange(p.x, p.z, p.hw * 2, p.hd * 2, p.rot);
      const y = lo + (hi - lo) * 0.45;
      const c = Math.cos(p.rot);
      const sn = Math.sin(p.rot);
      const R = Math.hypot(p.hw, p.hd) + M;
      const i0 = Math.max(0, Math.floor((p.x - R - this.ox) / CELL));
      const i1 = Math.min(this.nx - 1, Math.ceil((p.x + R - this.ox) / CELL));
      const j0 = Math.max(0, Math.floor((p.z - R - this.oz) / CELL));
      const j1 = Math.min(this.nz - 1, Math.ceil((p.z + R - this.oz) / CELL));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const ex = this.ox + i * CELL - p.x;
          const ez = this.oz + j * CELL - p.z;
          // Distance outside the footprint rectangle (0 inside).
          const lx = Math.abs(ex * c - ez * sn) - p.hw;
          const lz = Math.abs(ex * sn + ez * c) - p.hd;
          const out = Math.hypot(Math.max(lx, 0), Math.max(lz, 0));
          let k = 1 - smoothstep(0, M, out);
          if (k <= 0) continue;
          const idx = j * this.nx + i;
          const n = this.nearest[idx];
          if (n >= 0) k *= smoothstep(this.hw[n] + 1.5, this.hw[n] + 3.5, this.dist[idx]);
          if (k > 0) this.height[idx] = lerp(this.height[idx], y, k);
        }
    }
  }

  /** Adds a building unless its ground is too steep to stand on (`force`: build anyway, levelled). */
  private addBuilding(bd: Building, force = false): boolean {
    if (this.siteOn(bd.x, bd.z, Math.hypot(bd.w, bd.d) / 2 + 2)) return false;
    // (V2: a farm by a town in Japan keeps off its side streets.)
    if (hitsStreet(this.fabric, this, bd.x, bd.z, bd.rot, bd.w, bd.d)) return false;
    const { lo, hi } = this.footprintRange(bd.x, bd.z, bd.w, bd.d, bd.rot);
    if (!force && hi - lo > Math.max(2.2, 0.3 * Math.max(bd.w, bd.d))) return false;
    this.buildings.push(bd);
    // Collision: a row of circles along the longer side.
    const long = Math.max(bd.w, bd.d);
    const short = Math.min(bd.w, bd.d);
    const r = short / 2;
    const ax = bd.w >= bd.d ? Math.cos(bd.rot) : Math.sin(bd.rot);
    const az = bd.w >= bd.d ? -Math.sin(bd.rot) : Math.cos(bd.rot);
    const n = Math.max(1, Math.ceil(long / short));
    // The circles keep placement around the building as it was; the car hits the real walls.
    // A temple hall stands on a platform with steps out the front.
    const temple = bd.kind === 'church' && eastAsian(this.biome);
    const box = bd.kind === 'silo' ? undefined : { cx: bd.x, cz: bd.z, ux: Math.cos(bd.rot), uz: -Math.sin(bd.rot), hw: bd.w / 2 + (temple ? 1 : 0), hd: bd.d / 2 + (temple ? 2.4 : 0) };
    for (let k = 0; k < n; k++) {
      const t = n === 1 ? 0 : (k / (n - 1) - 0.5) * (long - short);
      this.addObstacle({ x: bd.x + ax * t, z: bd.z + az * t, r: r * 1.05, kind: 'house', scale: 1, box });
    }
    return true;
  }

  // ---------------------------------------------------------------- farms
  private placeFarms(rng: () => number): void {
    const s = this.spec;
    const n = this.length;
    const lo = this.startIndex + 90;
    for (let i = lo; i < this.finishIndex - 60; i += 70 + Math.floor(rng() * 90)) {
      if (rng() > s.farms) continue;
      // (Era 2: farms only out in the open, where no plots are laid.)
      if (this.inTownIdx(i) || this.curvature(i, 20) > 0.02 || (this.fullness && densityAt(this.fullness, i) >= 0.18)) continue;
      if (this.bridges.some((br) => Math.abs(br.i - i) < 70)) continue;
      const side = rng() < 0.5 ? -1 : 1;
      const hl = 30 + rng() * 40;
      const hd = 25 + rng() * 35;
      const near = this.hw[i] + 5.5;
      const c = this.sideOf(i, side, near + hd);
      const f: Field = { cx: c.x, cz: c.z, ux: this.dxs[i], uz: this.dzs[i], hl, hd, kind: rng() < 0.7 ? 0 : rng() < 0.5 ? 1 : 2 };
      // Tuscany: vineyards on most of them.
      if (this.biome.houseStyle === 'tuscan' && (i * 7919) % 10 < 6) f.kind = 3;
      if (!this.fieldClear(f)) continue;
      this.addField(f);
      // Fence (or hedge, or wall) along the road side of the field, with a gate gap.
      const kind: Rail['kind'] = this.biome.houseStyle === 'stone' || this.biome.houseStyle === 'tuscan' ? 'wall' : rng() < 0.35 ? 'hedge' : 'fence';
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
          // A Tuscan farmhouse is reached up an avenue of cypresses.
          if (this.biome.houseStyle === 'tuscan') this.cypressAvenue(fx, fz, i, side);
          this.addBuilding({ kind: 'barn', ...at(15, 2), rot, w: 11, d: 16, h: 5.5, seed: Math.floor(rng() * 1e6) });
          if (rng() < 0.6) this.addBuilding({ kind: 'silo', ...at(24, -4), rot: 0, w: 4, d: 4, h: 11, seed: Math.floor(rng() * 1e6) });
          if (rng() < 0.5) this.addBuilding({ kind: 'shed', ...at(-9, 6), rot, w: 5, d: 4, h: 2.6, seed: Math.floor(rng() * 1e6) });
        }
      }
      void n;
    }
  }

  private dryAt(x: number, z: number): boolean {
    if (this.siteOn(x, z, 6)) return false;
    if (this.wetAt(x, z, 2)) return false;
    return this.waterLevel === null || this.groundAt(x, z) > this.waterLevel + 0.6;
  }

  private fieldClear(f: Field): boolean {
    // (V2: nor on a side street in Japan.)
    if (hitsStreet(this.fabric, this, f.cx, f.cz, Math.atan2(-f.uz, f.ux), f.hl * 2, f.hd * 2)) return false;
    const nxs = -f.uz;
    const nzs = f.ux;
    for (let a = -1; a <= 1; a += 0.5)
      for (let c = -1; c <= 1; c += 0.5) {
        const x = f.cx + f.ux * f.hl * a + nxs * f.hd * c;
        const z = f.cz + f.uz * f.hl * a + nzs * f.hd * c;
        if (this.clearance(x, z) < 3.5 || this.siteOn(x, z, 12)) return false;
        if (this.fieldAt(x, z) || !this.dryAt(x, z) || (this.coast && this.coast.sandAt(x, z) > 0.2)) return false;
        if (this.nearTunnel(x, z) || this.fords.some((fd) => (x - fd.cx) ** 2 + (z - fd.cz) ** 2 < 55 * 55)) return false;
        const sw = this.switchbacks;
        if (sw && (x - sw.x) ** 2 + (z - sw.z) ** 2 < 150 * 150) return false;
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
    const first = this.obstacles.length;
    for (let k = 0; k < r.pts.length - 1; k++) {
      const a = r.pts[k];
      const b = r.pts[k + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(1, Math.round(len / step));
      const tx = (b.x - a.x) / (len || 1);
      const tz = (b.z - a.z) / (len || 1);
      for (let m = 0; m < n; m++) {
        const t = m / n;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        // A parapet stands on its deck, above whatever passes beneath.
        const deck = r.kind === 'parapet' && this.crossings.length ? this.deckAt(x, z, 0.6) : NaN;
        this.addObstacle({ x, z, r: radius, kind: r.kind === 'hedge' ? 'hedge' : 'wall', scale: 1, h: RAIL_TOP[r.kind], tx, tz, ...(Number.isNaN(deck) ? {} : { y0: deck - 1.3, y1: deck + RAIL_TOP.parapet }) });
      }
    }
    // Its ends are met nose on: round posts, not part of a face.
    const ends = [this.obstacles[first], this.obstacles[this.obstacles.length - 1]];
    for (const o of ends) if (o) delete o.tx, delete o.tz;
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
      if (this.distanceToRoad(p.x, p.z) < this.hw[i] + off - 0.7 || this.blockedByStructure(p.x, p.z) || this.inTownIdx(i) || this.nearBridge(i, kind) || this.tunnelIdx(i, 6) || this.yardIdx(i, 4) || this.fords.some((f) => Math.abs(f.i - i) < 16) || (this.fabric !== null && (this.fabricIndex.townFront(p.x, p.z, 3.5) || this.fabricIndex.covers(p.x, p.z, 0.4)))) {
        flush();
        continue;
      }
      pts.push(p);
    }
    flush();
  }

  private nearBridge(i: number, kind: Rail['kind']): boolean {
    return kind !== 'parapet' && this.bridges.some((br) => Math.abs(br.i - i) < br.half + 10 || (br.over !== undefined && Math.abs(br.over - i) < 45));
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
    if (this.coast && barrier !== 'none') this.railCliffs(barrier === 'wall' ? 'wall' : 'armco', lo, hi);
    if (this.shelfK && barrier !== 'none') this.railShelves(barrier === 'wall' ? 'wall' : 'armco', lo, hi);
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
            const out = 2.6 + rng() * 2.5;
            // (Not out over a shelf's drop: that has its own, at the edge.)
            if (!this.onShelf(i, i + len)) this.railAlong(kind, i, i + len, side, out, kind === 'wall' ? 0.4 : 0.22);
          }
        }
        i += len + 20 + Math.floor(rng() * 120);
      }
    }
  }

  /** A barrier at the edge wherever a shelf road's land falls away steeply. */
  private railShelves(kind: Rail['kind'], lo: number, hi: number): void {
    const k = this.shelfK!;
    let from = lo;
    let side = 0;
    for (let i = lo; i <= hi + 6; i += 6) {
      let s = 0;
      if (i <= hi && k[i] > 0.3)
        for (const sd of [-1, 1]) {
          const p = this.sideOf(i, sd, this.hw[i] + 8);
          if (this.ys[i] - this.groundAt(p.x, p.z) > 7) s = sd;
        }
      if (s === side) continue;
      if (side !== 0 && i - from > 12) this.railAlong(kind, from, i - 6, side, 1.6, kind === 'wall' ? 0.4 : 0.3);
      side = s;
      from = i;
    }
  }

  /** A barrier on the sea side wherever the road runs near a cliff edge. */
  private railCliffs(kind: Rail['kind'], lo: number, hi: number): void {
    const coast = this.coast!;
    let from = lo;
    let side = 0;
    for (let i = lo; i <= hi + 6; i += 6) {
      const near = i <= hi && coast.cliffAt(this.zs[i]) > 0.6 && coast.inland(this.xs[i], this.zs[i]) < 44 && Math.abs(this.dzs[i]) > 0.4;
      const s = near ? (this.dzs[i] > 0 ? -coast.side : coast.side) : 0;
      if (s === side) continue;
      if (side !== 0 && i - from > 12) this.railAlong(kind, from, i - 6, side, 1.9, kind === 'wall' ? 0.4 : 0.3);
      side = s;
      from = i;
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
      // Not on a deck, nor under one: a puddle is draped over the top surface,
      // and under an overpass that is the deck (it stood up as a wall of water).
      if (this.inTownIdx(i) || this.bridges.some((br) => Math.abs(br.i - i) < br.half + 3 || (br.over !== undefined && Math.abs(br.over - i) < br.half + 12))) continue;
      if (this.siteOf(i, 5) || this.tunnelIdx(i, 5) || this.fords.some((f) => Math.abs(f.i - i) < 20) || (this.paving.length && this.roadKindAt(i) === 'sand')) continue;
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

  /** Pools of mud in the dips, on the road and its verges (mud.ts), from a
   *  stream of their own: nothing else on the stage moves for them. The
   *  builder's PUDDLES sets how many (none: no mud either). */
  private placeMud(): void {
    const b = this.biome;
    const land = mudLandOf(b);
    const more = this.spec.puddles <= 0.05 ? 0 : 0.5 + 0.7 * this.spec.puddles;
    if (!land || !more) return;
    const road = {
      xs: this.xs,
      zs: this.zs,
      ys: this.ys,
      dxs: this.dxs,
      dzs: this.dzs,
      halfAt: (i: number) => this.hw[i],
      landAt: (x: number, z: number) => this.groundAt(x, z),
    };
    const ends = [this.startIndex + 60, this.finishIndex - 40];
    placeMud(
      road,
      {
        lo: ends[0],
        hi: ends[1],
        land,
        wet: mudWetness(b),
        more,
        spots: { road: 0.62, verge: 0.38 },
        allow: (i, x, z, r) => {
          if (this.inTownIdx(i) || this.siteOf(i, 8) || this.siteOn(x, z, 4) || this.tunnelIdx(i, 8) || this.yardIdx(i, 8) || this.jumpAt.some((j) => Math.abs(j - i) < 45)) return false;
          if (this.bridges.some((br) => Math.abs(br.i - i) < br.half + 8 || (br.over !== undefined && Math.abs(br.over - i) < br.half + 14))) return false;
          if (this.fords.some((f) => Math.abs(f.i - i) < 30) || this.crossings.some((c) => Math.abs(c.a - i) < 30 || Math.abs(c.b - i) < 30)) return false;
          const kind = this.paving.length ? this.roadKindAt(i) ?? b.roadKind : b.roadKind;
          // No mud on tarmac (beside it, yes), nor in sand.
          if (kind === 'sand' || (sealed(kind) && this.distanceToRoad(x, z) < this.hw[i] + r * 0.6)) return false;
          const h = this.groundAt(x, z);
          if (this.waterLevel !== null && h < this.waterLevel + 0.4) return false;
          if (this.coast && h < SEA_LEVEL + 0.6) return false;
          if (this.puddles.length && this.puddleAt(x, z)) return false;
          return true;
        },
      },
      mulberry32(this.spec.seed * 67 + 29),
      this.mud,
    );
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
      let isRock = rng() < (b.rocks?.roadside ?? 0.12);
      const scale = 0.6 + rng() * 0.95;
      // Over the tree line only rocks are left.
      if (!isRock && this.treeLine < Infinity && rng() > this.belowTreeLine(x, z)) isRock = true;
      // Only palms grow on the sand.
      if (!isRock && !b.species.palm && this.coast && this.coast.sandAt(x, z) > 0.4) return;
      this.addObstacle({ x, z, r: isRock ? 1.1 * scale : 0.35 * scale, kind: isRock ? 'rock' : 'tree', scale });
    });
    // Trees along the creeks (where trees grow at all).
    if (b.treeDensity > 0.3)
      for (const f of this.fords)
        creekBanks(f, rng, (x, z) => {
          if (this.clearance(x, z) < 5 || !this.freeSpot(x, z, 1.6) || !open(x, z)) return;
          const scale = 0.7 + rng() * 0.8;
          this.addObstacle({ x, z, r: 0.35 * scale, kind: 'tree', scale });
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
      let isRock = rng() < (b.rocks?.distant ?? 0.08);
      if (!isRock && this.treeLine < Infinity && rng() > this.belowTreeLine(x, z)) isRock = true;
      if (!isRock && !b.species.palm && this.coast && this.coast.sandAt(x, z) > 0.4) continue;
      this.addObstacle({ x, z, r: isRock ? 1.1 * scale : 0.35 * scale, kind: isRock ? 'rock' : 'tree', scale });
    }
  }

  /** Fells the trees and rocks within `r` of (x, z) (and with `all`, bales and spectators too). */
  private clearAround(x: number, z: number, r: number, all = false): void {
    const gone = (o: Obstacle) => (o.kind === 'tree' || o.kind === 'rock' || (all && (o.kind === 'bale' || o.kind === 'person'))) && (o.x - x) ** 2 + (o.z - z) ** 2 < r * r;
    if (all) this.props = this.props.filter((p) => !((p.kind === 'spectator' || p.kind === 'roundBale' || p.kind === 'bale') && (p.x - x) ** 2 + (p.z - z) ** 2 < r * r));
    this.obstacles = this.obstacles.filter((o) => !gone(o));
    for (const [k, list] of this.obsGrid) if (list.some(gone)) this.obsGrid.set(k, list.filter((o) => !gone(o)));
  }

  // ---------------------------------------------------------------- seaside
  /** A lighthouse on the shore, and parasols on the warm beaches. */
  private placeSeaside(rng: () => number): void {
    const coast = this.coast!;
    const shoreAt = (i: number, d: number) => ({ x: coast.shoreX(this.zs[i]) - coast.side * d, z: this.zs[i] });
    // The lighthouse: on high shore near the road, past half way.
    let best = -Infinity;
    for (let i = Math.round(this.length * 0.35); i < this.finishIndex; i += 25) {
      const p = shoreAt(i, 9);
      if (this.clearance(p.x, p.z) < 18 || !this.dryAt(p.x, p.z) || this.harborAt(p.x, p.z, 30)) continue;
      const score = this.groundAt(p.x, p.z) - coast.inland(this.xs[i], this.zs[i]) * 0.2;
      if (score > best) {
        best = score;
        this.lighthouse = p;
      }
    }
    if (this.lighthouse) this.addObstacle({ ...this.lighthouse, r: 2.4, kind: 'house', scale: 1 });
    if (this.biome.season !== 'summer' && this.biome.season !== 'spring') return;
    for (let i = this.startIndex + 50; i < this.finishIndex; i += 90 + Math.floor(rng() * 160)) {
      if (coast.cliffAt(this.zs[i]) > 0.2) continue;
      const count = 2 + Math.floor(rng() * 5);
      for (let k = 0; k < count; k++) {
        const j = clamp(i + Math.round((rng() - 0.5) * 50), 0, this.length - 1);
        const p = shoreAt(j, 6 + rng() * 14);
        if (this.clearance(p.x, p.z) < 7 || this.harborAt(p.x, p.z, 20) || !this.freeSpot(p.x, p.z, 1.5) || this.groundAt(p.x, p.z) < SEA_LEVEL + 0.25) continue;
        this.props.push({ kind: 'umbrella', ...p, rot: rng() * 6.28, seed: Math.floor(rng() * 1e6) });
        this.addObstacle({ ...p, r: 0.15, kind: 'post', scale: 1 });
      }
    }
  }

  /** Dry land with nothing else standing within `r`. */
  freeSpot(x: number, z: number, r: number): boolean {
    if (this.siteOn(x, z, r + 1)) return false;
    if (this.waterLevel !== null && this.heightAt(x, z) < this.waterLevel + 0.4) return false;
    for (const o of this.obstaclesNear(x, z, this.tmpObs)) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (r + o.r) ** 2) return false;
    for (const br of this.bridges) if ((x - br.cx) ** 2 + (z - br.cz) ** 2 < (br.half + 3) ** 2) return false;
    if (this.wetAt(x, z, r)) return false;
    if (this.nearTunnel(x, z) || (this.fords.length && this.inFord(x, z))) return false;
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
        const k = this.obsKey(ci + i, cj + j);
        const l = this.obsGrid.get(k);
        if (l) for (const o of l) out.push(o);
        const s = this.sceneryGrid.get(k);
        if (s) for (const o of s) out.push(o);
      }
    return out;
  }

  /** Replaces the colliders of the mesh-scattered scenery (it depends on the graphics quality). */
  setSceneryColliders(list: Obstacle[]): void {
    this.sceneryGrid.clear();
    this.bushGrid.clear();
    for (const o of list) {
      const grid = o.soft ? this.bushGrid : this.sceneryGrid;
      const k = this.obsKey(Math.floor(o.x / 10), Math.floor(o.z / 10));
      let l = grid.get(k);
      if (!l) grid.set(k, (l = []));
      l.push(o);
    }
  }

  bushesNear(x: number, z: number, out: Obstacle[]): void {
    const ci = Math.floor(x / 10);
    const cj = Math.floor(z / 10);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const l = this.bushGrid.get(this.obsKey(ci + i, cj + j));
        if (l) for (const o of l) out.push(o);
      }
  }
}
