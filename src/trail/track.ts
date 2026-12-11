// A trail: the endless road (endless.ts) made into an off-road route.
//
// TrailTrack is an EndlessTrack, so it streams, times and calls like one. On
// top it:
//  - sets the width and clarity of the trail from its layout (segments.ts):
//    dirt road, two-track, single lane, open ground, sandy wash, and necks;
//  - lets the land show (playtest A1, A2): its hills are fitted to the
//    landscape's own climb, and away from the rare roads the trail rises and
//    falls with the land under it (up to grades the buggy climbs) and leans
//    with the hillside, with nothing levelled beside it;
//  - gives the trail its own grip, blended from the road toward the ground as
//    the trail fades out; the land either side of it is driven as ground;
//  - shapes whoops, kickers, big jumps and drops into the road's profile
//    (so the ground, the mesh and the wheels all have them), and lays
//    washboard and rock gardens on as small bumps the wheels feel;
//  - places smoke-stick gates where the line matters (corners, crests, gaps,
//    into open ground), evenly spaced and each in sight of the last (A3, A4),
//    and warning gates before big jumps;
//  - leaves out what a trail has no use for: tunnels, fords, arches,
//    aqueducts, hilltop towns, ski runs, switchback ladders and guard rails.
//
// Features are decided a stretch at a time, in order, and only once the road
// under them (and 100 m past) can no longer move; route gates once the road's
// heights are settled that far. So the same seed always gives the same trail
// however the road was streamed.

import { biomeById } from '../tracks';
import { applySeason } from '../seasons';
import type { Surface } from '../biomes';
import { EndlessTrack, START } from '../endless';
import type { Tile } from '../endless';
import type { EndlessConfig, Piece, EObstacle } from '../endless';
import { climbingPerKm } from '../levels';
import type { Levels } from '../levels';
import { clamp, fbm, lerp, mulberry32, smoothstep, valueNoise } from '../noise';
import { boxBlur, fitSwell, limitGrade } from '../relief';
import { easeFromStart, easeToGantry, forestEdgeAt } from '../scenery';
import type { PaceNote, SurfaceSample } from '../stage';
import { mudLandOf } from '../mud';
import type { MudLand, MudSpots } from '../mud';
import type { TimeOfDay, Weather } from '../weather';
import { trailBiomeById } from './biomes';
import { markClimbable } from './rocks';
import { gateFacing } from './gates';
import { SLOT, TrailLayout } from './segments';
import { STYLE_LOOK, styledBiome, trailStyleOf } from './style';
import type { StyleLook } from './style';
import { builtBiome, builtJumps, builtLook, gateFloorScale, gateMaxScale, sectionStyle } from './build';
import { TRAIL_SEED_SALT } from './types';
import { CUT_GRADE, CUT_MIN, CUT_RAMP, ROUGH_BUMPS, ROUGH_GRIP, ROUGH_ROLL, STONY_HALF, STONY_ROLL, stonyAt, ROUGH_BUMP, SMOOTH_KEEP, WAY_AFTER, WAY_BEFORE, WAY_HALF, WAY_MAX, WAY_MIN, WAY_ODDS, WAY_OUT, WAY_RAMP, WAY_TILT, reliefFit, wayBlend, wayEnvelope, wayWeight } from './ways';
import type { Way, WayKind } from './ways';
import type { Gate, JumpMix, TrailBiome, TrailFeature, TrailFeatureKind, TrailKind, TrailSample, TrailSpec, TrailStyle } from './types';

/** How a trail run is set up beyond its spec. */
export interface TrailRunOptions {
  time: TimeOfDay | 'random';
  weather: Weather | 'random';
  sectorKm: number;
  /** Time of day and weather move on from sector to sector. */
  changing: boolean;
}

/** A changing trail's sections (TrailBuild.sectionKm): how long, and each
 *  style's look and jumps, by place in SECTION_ORDER turned to the first. */
interface Sections {
  len: number;
  looks: StyleLook[];
  jumps: JumpMix[];
}

interface TrailEndlessConfig extends EndlessConfig {
  trail: { spec: TrailSpec; biome: TrailBiome; layout: TrailLayout; style: TrailStyle; look: StyleLook; sections: Sections | null };
}

/** The seed the road itself is built from (trail seed N is unrelated to rally seed N). */
export function roadSeed(spec: TrailSpec): number {
  return ((spec.seed ^ TRAIL_SEED_SALT) >>> 0) % 2147483647;
}

/** The levels a trail is built to: the landscape's, moved by up to one by the seed. */
function trailLevels(tb: TrailBiome, seed: number): { twist: number; hills: number } {
  const r = mulberry32((seed ^ 0x7f4a7c15) >>> 0);
  const nudge = () => {
    const x = r();
    return x < 0.3 ? -1 : x > 0.75 ? 1 : 0;
  };
  // Never the top hill level: its grades and drops are too much for a narrow trail.
  return { twist: clamp(tb.twist + nudge(), 1, 5), hills: clamp(tb.hills + nudge(), 1, 4) };
}

function trailConfig(spec: TrailSpec, o: TrailRunOptions): TrailEndlessConfig {
  const b = spec.build;
  // (A changing trail is the landscape as it is, as mixed, under its sections.)
  const style = b?.sectionKm ? 'mixed' : trailStyleOf(spec);
  const own = trailBiomeById(spec.biome);
  // (The landscape as this style meets it: its relief, jumps and twist; then
  // as the builder's choices do: trail kinds, relief and jumps.)
  const tb = builtBiome(styledBiome(own, style), b, own);
  const seed = roadSeed(spec);
  const lv = trailLevels(tb, seed);
  let sections: Sections | null = null;
  if (b?.sectionKm) {
    const order = [0, 1, 2].map((k) => sectionStyle(spec.seed, k));
    sections = {
      len: b.sectionKm * 1000,
      looks: order.map((st) => builtLook(STYLE_LOOK[st], b)),
      jumps: order.map((st) => builtJumps(styledBiome(own, st).jumps, b)),
    };
  }
  return {
    biome: applySeason(biomeById(tb.base), b?.season ?? tb.season),
    seed,
    time: o.time,
    weather: o.weather,
    lengthKm: spec.lengthKm,
    sectorKm: o.sectorKm,
    levels: { twist: lv.twist, hills: lv.hills, hairpins: 'mixed' },
    changing: o.changing,
    biomeKm: 0,
    trail: { spec, biome: tb, layout: new TrailLayout(tb, seed), style, look: builtLook(STYLE_LOOK[style], b), sections },
  };
}

/** A surface part way from `a` (t = 0) to `b` (t = 1). */
function mix(a: Surface, b: Surface, t: number): Surface {
  return {
    name: t < 0.5 ? a.name : b.name,
    grip: lerp(a.grip, b.grip, t),
    rolling: lerp(a.rolling, b.rolling, t),
    slipPeak: lerp(a.slipPeak, b.slipPeak, t),
    falloff: lerp(a.falloff, b.falloff, t),
    bumpiness: lerp(a.bumpiness, b.bumpiness, t),
  };
}

/** Footprint of each feature (m) and the trail kinds it turns up on. */
const FEATURE: Record<Exclude<TrailFeatureKind, 'neck'>, { kinds: TrailKind[] }> = {
  bigJump: { kinds: ['dirtRoad', 'wash', 'open'] },
  drop: { kinds: ['open', 'wash', 'dirtRoad'] },
  kicker: { kinds: ['dirtRoad', 'twoTrack', 'wash', 'open'] },
  whoops: { kinds: ['twoTrack', 'wash', 'open', 'dirtRoad'] },
  washboard: { kinds: ['dirtRoad', 'wash'] },
  rocks: { kinds: ['singleLane', 'twoTrack', 'open'] },
};

/** Big jump: run-up ramp and landing slope (m). */
const BIG_RAMP = 24;
const BIG_LAND = 90;
/** Kicker: ramp and fall-away (m). */
const KICK_RAMP = 14;
const KICK_FALL = 26;
/** Drop: the step and the slow climb back (m). */
const DROP_STEP = 6;
const DROP_BACK = 150;
/** Fewest metres between two big jumps. */
const BIG_APART = 1200;
/** A shrub's soft reach and height per unit of scale (its card is 2.6 x 1.7 m). */
const SHRUB = { reach: 1, h: 1.7 };
/** Metres of gentle run-out beside the trail (EndlessTrack.runout). */
const RUNOUT = 6;
/** Room kept clear around the start and finish gantries (m). */
const GANTRY_CLEAR = 70;
/** Largest swell the land under a trail is given (rally endless runs: 120). */
const TRAIL_SWELL = 200;
/** Steepest a hillside leans the trail across (metres per metre). */
const TILT = 0.2;
/** Off the trail, the land is driven as ground this far past its edge (m). */
const DRIVEN = 45;
/** Route gates: fewest and most metres apart, the spacing aimed at, and how
 *  far past a gate's window the road's heights must be settled (m). */
const GATE_MIN = 150;
const GATE_MAX = 560;
const GATE_AIM = 330;
const GATE_LOOK = 90;
/** The closest a gate may come to the last when nothing farther is in sight (m). */
const GATE_NEAR = 80;
/** Half width of a gate on open ground, and the widest a gate on a trail gets
 *  before a style widens it (m). */
const OPEN_GATE = 6.5;
const GATE_WIDE = 8;
/** The narrowest any gate gets, half its width (m), in every style, kind and
 *  fade, and over open ground: never a slot just wider than the buggy
 *  (2.1 m). Where the trail is narrower, the trees and rocks keep out of the
 *  whole mouth (treeClear, placeSetPieces), so the width can be used. */
const GATE_FLOOR = 4;
const OPEN_FLOOR = 6;
/** Eye height over the last gate, and the height up the next gate's smoke
 *  that must be in sight from it (m). */
const EYE = 1.6;
/** Rocks beside the way out of a route gate over open ground. */
const FAR_ROCKS = 4;
/** Which way through (round 5). No gate within LEG_NEAR m of another leg of
 *  the route (a part of it whose way round is far longer than the way
 *  across), looking LEG_BACK samples back and LEG_AHEAD on (fixed, so a
 *  streamed run decides as a whole one: positions are settled 300 m past the
 *  heights). The next gate never more than TURN_MAX degrees off a gate's
 *  facing, nor a gate come at from more than that off its own. A gate faces
 *  the way players take through it, at most FACE_MAX degrees off the trail. */
const LEG_NEAR = 80;
const LEG_BACK = 2000;
const LEG_AHEAD = 380;
const TURN_MAX = 75;
const FACE_MAX = 30;

const SMOKE_SEEN = 10;
/** Steepest pitch of the land (over 10 m) a rock garden goes on, on STEEP ground. */
const ROCKS_PITCH = 0.2;
/** Fewest metres between two sections of whoops (A5: at most ~1 per 2 km). */
const WHOOPS_APART = 1800;
/** Small-scale relief laid over the land a trail crosses, per landscape (m):
 *  rolls some 40 m across, bumps some 15 m across, and the depth of the
 *  gullies that wind through it (round 2: something to take or go round). */
const MICRO: Record<string, { roll: number; bump: number; gully: number }> = {
  desert: { roll: 2.4, bump: 0.5, gully: 1.6 },
  moor: { roll: 2, bump: 0.45, gully: 1.4 },
  alpine: { roll: 1.7, bump: 0.5, gully: 1.5 },
  jungle: { roll: 1.6, bump: 0.4, gully: 1.3 },
};
/** The run-in to the finish gantry over which a dirt road is picked up (m). */
const FINISH_RUN = 260;
/** The drivable corridor over open ground (round 6): its least half width
 *  about the centreline (m; the trail's half + 1.5 where wider), the
 *  steepest it climbs and leans across within it, and the steepest bank by
 *  which it meets the land beside it. Its small relief (rolls, bumps,
 *  gullies) is smoothed only where it would pass those limits. Far out
 *  (BANK_FREE m from the trail, over the last 9 m) the land is let go, to meet the ground the
 *  trail never reaches. */
/** Round 6: a causeway runs this far above a lake (it was 2.8: a grass
 *  ridge over a mirror), with SHALLOW deep muddy shallows SHALLOW_WIDE metres
 *  out at its sides. (Above WATER_CLEAR, and the car is not reset in the
 *  shallows: that is under water - 0.2 at its middle.) */
const CAUSEWAY = 1.3;
const SHALLOW = 0.3;
const SHALLOW_WIDE = 3;
const CORRIDOR = 8;
const ALONG_MAX = 0.38;
/** The steepest grade through a hairpin (a turn of 90 degrees or more within 30 m). */
const HAIRPIN_GRADE = 0.15;
const ACROSS_MAX = 0.26;
const BANK = 0.8;
const BANK_OVER = 0.45;
const BANK_FREE = 41;
/** Metres over which a bank rounds into the land at its top and foot. */
const BANK_KNEE = 1.2;
/** Soft bushes on and around the line over open ground: odds per try, by landscape
 *  (only where the landscape has shrubs to draw). */
const LINE_BUSHES: Record<string, number> = { desert: 0.55, moor: 0.45, jungle: 0.4 };
/** Odds of a boulder at each try along open ground and washes, per landscape. */
const BOULDERS: Record<string, number> = { desert: 0.5, moor: 0.35, alpine: 0.6, jungle: 0.3 };

/** The trail's rise and fall over land of heights `raw` (1 m apart): the land
 *  itself, smoothed of its smallest bumps and held to `grade`. */
function landProfile(raw: number[], grade: number): number[] {
  const smooth = boxBlur(boxBlur(raw, 10), 10);
  return boxBlur(boxBlur(limitGrade(smooth, grade), 6), 5);
}

/** limitGrade with a grade of its own at each sample (the step to the next). */
function limitGradeEach(ys: number[], caps: number[]): number[] {
  const n = ys.length;
  const a = ys.slice();
  const b = ys.slice();
  for (let i = 1; i < n; i++) a[i] = clamp(a[i], a[i - 1] - caps[i - 1], a[i - 1] + caps[i - 1]);
  for (let i = n - 2; i >= 0; i--) b[i] = clamp(b[i], b[i + 1] - caps[i], b[i + 1] + caps[i]);
  return a.map((v, i) => (v + b[i]) / 2);
}

/** What the co-driver says for each feature. */
const CALL: Record<TrailFeatureKind, { kind: NonNullable<PaceNote['kind']>; text: string }> = {
  bigJump: { kind: 'jump', text: 'BIG JUMP! KEEP STRAIGHT' },
  kicker: { kind: 'jump', text: 'JUMP' },
  whoops: { kind: 'crest', text: 'WHOOPS' },
  drop: { kind: 'crest', text: 'DROP, CAREFUL' },
  washboard: { kind: 'narrows', text: 'WASHBOARD' },
  rocks: { kind: 'narrows', text: 'ROCKS, CAREFUL' },
  neck: { kind: 'narrows', text: 'NARROW GAP' },
};

const KIND_INDEX: Record<TrailKind, number> = { dirtRoad: 0, twoTrack: 1, singleLane: 2, open: 3, wash: 4 };

/** Called when the trail turns into this kind. */
const INTO: Partial<Record<TrailKind, string>> = {
  open: 'OPEN GROUND, FOLLOW THE SMOKE',
  wash: 'INTO THE WASH',
  singleLane: 'SINGLE TRACK',
  twoTrack: 'TWO-TRACK',
  dirtRoad: 'BACK ON THE ROAD',
};

/** What is left of a difference `D` (m) between the ground and the land `out`
 *  metres past a corridor's edge (`d` from the trail): at most BANK per metre
 *  out, rounded over BANK_KNEE at the top and foot of the bank; in full once
 *  `free` metres from the trail (BANK_FREE, or less where another leg of the
 *  trail passes near: its ground starts halfway). */
function bankTo(D: number, out: number, d: number, free: number, rate = BANK): number {
  const A = rate * Math.max(0, out) + 400 * smoothstep(free - 9, free, d);
  const a = Math.abs(D);
  const k = Math.min(BANK_KNEE, A);
  if (k <= 0) return 0;
  let v: number;
  if (a <= A - k) v = a;
  else if (a >= A + k) v = A;
  else v = a - (a - (A - k)) ** 2 / (4 * k);
  return Math.sign(D) * v;
}

const NO_WAYS: readonly Way[] = [];
/** A way round (a bypass, an easier way, a detour) is at least this much
 *  longer than the line (m): it is the smooth one, never the shorter too. */
const ROUND_LONGER = 2;
/** Most a detour's stretch of line turns either way from its middle (radians). */
const DETOUR_BEND = 0.6;
/** Shortest stretch a detour spans (m): room to swing out and back gently. */
const DETOUR_MIN = 180;
/** Squares of ground the ways are filed under, by position (m). */
const WAY_CELL = 100;
/** The steepest a profile (1 m samples) climbs or falls over `over` samples. */
function pitch(ys: ArrayLike<number>, over: number): number {
  let m = 0;
  for (let k = 0; k + over < ys.length; k += 5) m = Math.max(m, Math.abs(ys[k + over] - ys[k]) / over);
  return m;
}

function gridKey(x: number, z: number): number {
  return (Math.floor(x / WAY_CELL) + 32768) * 65536 + (Math.floor(z / WAY_CELL) + 32768);
}

export class TrailTrack extends EndlessTrack {
  /** Whoops, jumps, drops, washboard, rocks and necks, in order along the route. */
  readonly features: TrailFeature[] = [];
  /** Smoke-stick gates, in order along the route. */
  readonly gates: Gate[] = [];
  /** Stretches whose features are decided. */
  private decided = 0;
  private lastBig = -Infinity;
  private lastWhoops = -Infinity;
  /** The last route gate decided (or the start), and whether the last one is. */
  private gateFrom = START;
  private gatesDone = false;
  private bySlot = new Map<number, TrailFeature[]>();
  private halfs: number[] = [];
  private clars: number[] = [];
  /** Trail grip by the road/verge pair it is made from, then kind x clarity step. */
  private surfs = new WeakMap<object, Surface[]>();
  /** Rough going (ways.ts) over each surface. */
  private roughs = new WeakMap<Surface, Surface[]>();

  constructor(spec: TrailSpec, o: TrailRunOptions) {
    super(trailConfig(spec, o));
  }

  private get trail(): TrailEndlessConfig['trail'] {
    return (this.cfg as TrailEndlessConfig).trail;
  }

  get spec(): TrailSpec {
    return this.trail.spec;
  }

  get trailBiome(): TrailBiome {
    return this.trail.biome;
  }

  get layout(): TrailLayout {
    return this.trail.layout;
  }

  /** What this trail is about (style.ts). */
  get style(): TrailStyle {
    return this.trail.style;
  }

  /** How the style scales the trail (style.ts). (Read in EndlessTrack's
   *  constructor too, through land(): from the config.) */
  private get look(): StyleLook {
    return (this.cfg as TrailEndlessConfig).trail.look;
  }

  /** The look at sample i: a changing trail's section's, else the trail's. */
  private lookAt(i: number): StyleLook {
    const s = this.trail.sections;
    return s ? s.looks[this.sectionOf(i) % s.looks.length] : this.look;
  }

  /** Jumps per km at sample i (as lookAt). */
  private jumpsAt(i: number): JumpMix {
    const s = this.trail.sections;
    return s ? s.jumps[this.sectionOf(i) % s.jumps.length] : this.trailBiome.jumps;
  }

  /** Which section of a changing trail sample i is in (0 on any other). */
  sectionOf(i: number): number {
    const s = this.trail.sections;
    return s ? Math.floor(Math.max(0, i) / s.len) : 0;
  }

  /** The style at sample i: a changing trail's section's, else the trail's. */
  styleAt(i: number): TrailStyle {
    const s = this.trail.sections;
    return s ? sectionStyle(this.spec.seed, this.sectionOf(i)) : this.style;
  }

  // ---------------------------------------------------------------- relief

  /** The land's long swells, fitted so that a trail over it (laid as
   *  shapeProfile lays it) climbs and falls what the landscape asks. As the
   *  rally's, along a winding line like the road's. (Runs in EndlessTrack's
   *  constructor: only the config is set up yet.) */
  protected override fitRelief(_levels: Levels): void {
    const rel = (this.cfg as TrailEndlessConfig).trail.biome.relief;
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
      this.computeWater();
      const floor = this.waterLevel === null ? -Infinity : this.waterLevel + CAUSEWAY;
      const raw = new Array<number>(N);
      for (let s = 0; s < N; s++) raw[s] = Math.max(floor, this.land(px[s], pz[s]));
      return climbingPerKm(landProfile(raw, rel.grade), 0, N);
    }, rel.climb, TRAIL_SWELL);
  }

  /** The land, with small-scale relief over it: rolls, bumps and gullies
   *  (MICRO). Everything stands on it: the trail, the ground and the far land. */
  override land(x: number, z: number): number {
    const m = MICRO[(this.cfg as TrailEndlessConfig).trail.biome.id];
    const h = super.land(x, z);
    if (!m) return h;
    const look = this.look;
    const seed = this.base.seed;
    const roll = fbm(x / 42, z / 42, seed + 901, 2);
    const bump = valueNoise(x / 15, z / 15, seed + 902);
    // Gullies where a slow noise crosses zero: narrow, winding, a few metres wide.
    const g = Math.abs(fbm(x / 150, z / 150, seed + 903, 2));
    // (A deeper gully is as much wider: its walls are no steeper.)
    const gully = 1 - smoothstep(0, 0.045 * look.gully, g);
    return h + look.micro * (m.roll * roll + m.bump * bump) - look.gully * m.gully * gully;
  }

  /** The land under each settled sample, smoothed as the trail's own profile
   *  is before its grade is held (landProfile), without features. */
  private landUnder: number[] = [];

  protected override finalizeChunk(): void {
    const from = this.final;
    super.finalizeChunk();
    const water = this.waterLevel;
    const floor = water === null ? -Infinity : water + CAUSEWAY;
    const raw = this.raw;
    const n = raw.length;
    // (Two box blurs of radius 10: a triangle 41 m wide.)
    for (let i = from; i < this.final; i++) {
      let sum = 0;
      let wsum = 0;
      for (let k = -20; k <= 20; k++) {
        const j = clamp(i + k, 0, n - 1);
        const w = 21 - Math.abs(k);
        sum += Math.max(raw[j], floor) * w;
        wsum += w;
      }
      this.landUnder[i] = sum / wsum;
    }
    this.settleCorridor();
    this.decideGates();
  }

  /** The ground beside the trail. Over open ground it is the land as it is,
   *  laid along the trail's own rise and fall, in a corridor (CORRIDOR) that
   *  leans with the hillside no more than the trail does and keeps its small
   *  relief only within ALONG_MAX and ACROSS_MAX (keep, settleCorridor).
   *  Beside the corridor, and beside the roads, the ground meets the land by
   *  a bank no steeper than BANK: never a wall. */
  protected override groundNear(h: number, raw: number, d: number, nn: number, x: number, z: number): number {
    const g = this.groundMain(h, raw, d, nn, x, z);
    if (nn < START) return g;
    return this.wayGround(g, raw, nn, x, z);
  }

  /** The trail's own ground beside it (groundNear, before any other way). */
  private groundMain(h: number, raw: number, d: number, nn: number, x: number, z: number): number {
    if (nn < START) return h;
    const n = this.final;
    const ex = x - this.xs[nn];
    const ez = z - this.zs[nn];
    // (Across: + toward (dz, -dx), as the bank tilts it.)
    const s = ex * this.dzs[nn] - ez * this.dxs[nn];
    const along = ex * this.dxs[nn] + ez * this.dzs[nn];
    const n2 = clamp(nn + (along >= 0 ? 1 : -1), 0, n - 1);
    const ry = lerp(this.ys[nn], this.ys[n2], Math.min(1, Math.abs(along)));
    const k = this.openShare(nn);
    const hw = this.halfAt(nn);
    let road = h;
    if (k < 1) {
      const edge = hw + 1.5;
      const plane = ry + (this.bank[nn] ?? 0) * clamp(s, -edge, edge);
      road = plane + bankTo(h - plane, Math.abs(s) - edge, d, this.freeAt(nn, edge));
    }
    if (k <= 0) return road;
    const under = this.landUnder[nn];
    if (under === undefined) return road;
    const c = this.corr[nn] ?? Math.max(CORRIDOR, hw + 1.5);
    const lane = ry + (this.leanT[nn] ?? 0) * s + (this.keep[nn] ?? 1) * (raw - under - (this.leanL[nn] ?? 0) * s);
    // (On a hillside steeper than BANK the bank is a little steeper than the
    // hill, or it would never meet it.)
    const rate = Math.max(BANK, Math.abs(this.leanL[nn] ?? 0) + BANK_OVER);
    let open = lane + bankTo(raw - lane, Math.abs(s) - c, d, this.freeAt(nn, c), rate);
    // (By a lake the trail keeps to its causeway.)
    const water = this.waterLevel;
    if (water !== null) open = lerp(road, open, smoothstep(water + 0.8, water + 3.5, raw));
    const g = lerp(road, open, k);
    // (Round 6: beside a causeway, a strip of muddy shallows a wheel can
    // wade, before the bank drops to the lake bed: water laps at its sides.)
    if (water === null || g >= water - SHALLOW) return g;
    const out = Math.abs(s) - hw - 1.5 - SHALLOW_WIDE;
    return Math.max(g, water - SHALLOW - BANK * Math.max(0, out));
  }

  /** Per settled sample: the land's lean across the trail (m per m, toward
   *  the bank's + side), the lean the corridor takes (at most TILT, never
   *  out of a sharp turn), and how much of the land's small relief the
   *  corridor keeps (0..1: less only where it would be too steep). */
  private leanL: number[] = [];
  private leanT: number[] = [];
  private relax: number[] = [];
  private keep: number[] = [];
  /** Half width of the corridor at each settled sample (m), and how far it is
   *  to another leg of the trail (apartAt). */
  private corr: number[] = [];
  private apart: number[] = [];

  /** How far from sample i the ground is the land's again (m): BANK_FREE,
   *  or halfway to another leg of the trail nearer than twice that (its own
   *  ground lies past halfway: the two never meet in a step), but never
   *  inside a corridor `c` m wide. */
  private freeAt(i: number, c: number): number {
    const apart = this.apart[i] ?? Infinity;
    return Math.max(c + 10, Math.min(BANK_FREE, apart / 2));
  }

  /** Distance from sample i to another leg of the trail (a part whose way
   *  round is 60 m longer than the way across), looking 2000 samples back and
   *  300 on (settled that far past the heights: a streamed run gets the same). */
  private apartAt(i: number): number {
    const x = this.xs[i];
    const z = this.zs[i];
    const R = 2 * BANK_FREE;
    let best = Infinity;
    const to = Math.min(this.xs.length - 1, i + 300);
    for (let j = Math.max(0, i - 2000); j <= to; j += 2) {
      const dx = this.xs[j] - x;
      const dz = this.zs[j] - z;
      if (Math.abs(dx) > R || Math.abs(dz) > R) continue;
      const d = Math.hypot(dx, dz);
      if (d < best && Math.abs(j - i) > d + 60) best = d;
    }
    return best;
  }

  /** How much of the small relief at sample i the corridor can keep within
   *  ALONG_MAX and ACROSS_MAX, read on the land at five points across it,
   *  here and 4 m on. */
  private relaxAt(i: number): number {
    if (this.openShare(i) <= 0) return 1;
    const j = Math.min(i + 4, this.final - 1);
    if (j <= i) return 1;
    const c = this.corr[i];
    const under = (p: number) => this.landUnder[p] ?? this.ys[p];
    // The corridor at sample p, offset s: [its plane, its small relief].
    const at = (p: number, s: number): [number, number] => {
      const x = this.xs[p] + this.dzs[p] * s;
      const z = this.zs[p] - this.dxs[p] * s;
      return [this.ys[p] + (this.leanT[p] ?? 0) * s, this.land(x, z) - under(p) - (this.leanL[p] ?? 0) * s];
    };
    // (The most of the relief b on the plane's a that keeps |a + m b| <= lim.)
    const fit = (a: number, b: number, lim: number) => {
      if (Math.abs(a + b) <= lim) return 1;
      if (Math.abs(a) >= lim) return 0;
      return clamp(((a + b > 0 ? lim : -lim) - a) / b, 0, 1);
    };
    let m = 1;
    let prev: [number, number] | null = null;
    for (let q = -4; q <= 4; q++) {
      const s = (q / 4) * c;
      const p0 = at(i, s);
      const p1 = at(j, s);
      m = Math.min(m, fit((p1[0] - p0[0]) / (j - i), (p1[1] - p0[1]) / (j - i), ALONG_MAX));
      if (prev) m = Math.min(m, fit((p0[0] - prev[0]) / (c / 4), (p0[1] - prev[1]) / (c / 4), ACROSS_MAX));
      prev = p0;
    }
    return m;
  }

  /** Settles keep for the samples whose heights are final (4 m on, and the
   *  spread below, included): the least of relax 8 m either way, evened over
   *  6 m, so the land is smoothed gradually into and out of a steep spot.
   *  (Stamps, which read it, stay a stretch behind the final heights.) */
  private settleCorridor(): void {
    const end = this.complete && this.final >= this.xs.length;
    const to = end ? this.final : this.final - 12;
    for (let i = this.relax.length; i < to; i++) {
      // (Wide enough for the line earlier cars wore, 6 m either side of it.)
      this.corr[i] = Math.max(CORRIDOR, this.halfAt(i) + 1.5, Math.abs(this.lineAt(i)) + 6);
      this.apart[i] = this.apartAt(i);
      this.relax.push(this.relaxAt(i));
    }
    const R = 8;
    const E = 6;
    const last = this.relax.length - 1;
    const low = (i: number) => {
      let m = 1;
      for (let k = i - R; k <= i + R; k++) m = Math.min(m, this.relax[clamp(k, 0, last)]);
      return m;
    };
    const kto = end ? this.final : to - R - E;
    for (let i = this.keep.length; i < kto; i++) {
      let sum = 0;
      for (let k = -E; k <= E; k++) sum += low(i + k);
      this.keep.push(sum / (2 * E + 1));
    }
  }

  /** How far the land rises across the trail at sample i, toward its +side (m per m). */
  private crossSlope(i: number): number {
    const e = 5;
    const x = this.xs[i];
    const z = this.zs[i];
    const dx = this.dxs[i];
    const dz = this.dzs[i];
    // (The land alone: the far mountains are settled as the road streams.)
    return (this.land(x + dz * e, z - dx * e) - this.land(x - dz * e, z + dx * e)) / (2 * e);
  }

  /** Away from the roads the trail leans with the hillside, so no level shelf
   *  is cut for it (EndlessTrack.bank tilts the ground across the trail). In
   *  a sharp corner it never leans out of the turn: there the line is worn level. */
  protected override computeBank(f0: number, f1: number): void {
    super.computeBank(f0, f1);
    const a = Math.max(5, f0 - 20);
    const b = Math.min(this.xs.length - 6, f1 + 20);
    const lean: number[] = [];
    for (let i = a; i < b; i++) lean.push(this.crossSlope(i));
    const even = boxBlur(lean, 12);
    for (let i = Math.max(f0, a); i < Math.min(f1, b); i++) this.leanL[i] = even[i - a];
    for (let i = a; i < b; i++) {
      let turn = this.heads[i + 5] - this.heads[i - 5];
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      let tilt = clamp(even[i - a], -TILT, TILT);
      // (The rally's banking into a corner has the opposite sign to the turn.)
      if (tilt * turn > 0) tilt *= 1 - smoothstep(0.06, 0.2, Math.abs(turn));
      even[i - a] = tilt * (1 - 0.5 * smoothstep(0.15, 0.4, Math.abs(turn)));
    }
    const tilt = boxBlur(even, 6);
    for (let i = f0; i < Math.min(f1, b); i++) {
      this.leanT[i] = tilt[i - a];
      // (Open ground lies on the land itself: no lean is needed there.)
      const f = this.layout.followAt(i) * smoothstep(START + 60, START + 160, i) * (1 - this.openShare(i));
      if (f > 0) this.bank[i] = lerp(this.bank[i], tilt[i - a], f);
    }
  }

  /** The ground beside a road is held low for the view; beside a trail it is left as it lies. */
  protected override openVergeAt(i: number): number {
    return clamp((1 - this.layout.followAt(i)) / 0.7, 0, 1);
  }

  // ---------------------------------------------------------------- width, clarity, line

  /** Gantries at the start and the finish: 0..1, how near. (A trail has no
   *  sector gantries: its smoke gates do that job.) The run-in to the finish
   *  picks up a dirt road over FINISH_RUN metres, as slowly as any other road
   *  (round 3); the start's first stretch is a dirt road anyway. */
  private gantryNear(i: number): number {
    let g = smoothstep(55, 12, i - START);
    const f = this.finishIndex;
    if (Number.isFinite(f)) g = Math.max(g, i <= f ? smoothstep(FINISH_RUN, 12, f - i) : smoothstep(55, 12, i - f));
    return g;
  }

  override halfAt(i: number): number {
    if (i < 0) i = 0;
    const cache = (this.halfs ??= []);
    let w = cache[i];
    if (w === undefined) {
      w = this.layout.halfAt(i);
      w = easeToGantry(w, i, this.finishIndex);
      w = easeFromStart(w, i, START);
      cache[i] = w;
    }
    return w;
  }

  /** How clearly the trail reads at sample i: 0 invisible .. 1 a clear road. */
  clarityAt(i: number): number {
    if (i < 0) i = 0;
    const cache = (this.clars ??= []);
    let c = cache[i];
    if (c === undefined) c = cache[i] = lerp(this.layout.clarityAt(i), 1, this.gantryNear(i));
    return c;
  }

  kindAt(i: number): TrailKind {
    return this.layout.kindAt(i);
  }

  /** Sideways offset of the line earlier cars wore at sample i, along
   *  (-dz, dx) of the road (the ribbon's +side): toward each corner's inside. */
  lineAt(i: number): number {
    const n = this.heads.length;
    if (n < 3) return 0;
    let sum = 0;
    let wsum = 0;
    // Curvature over ±25 m, weighted toward i.
    for (let d = -25; d <= 25; d += 5) {
      const a = clamp(i + d - 6, 0, n - 1);
      const b = clamp(i + d + 6, 0, n - 1);
      let dh = this.heads[b] - this.heads[a];
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      const w = 1 - Math.abs(d) / 30;
      sum += (dh / Math.max(1, b - a)) * w;
      wsum += w;
    }
    const k = sum / wsum; // rad per metre, + turning toward +heading
    // (On open ground the line swings as wide as a road's: nothing holds it.)
    const hw = Math.max(this.halfAt(i), 4.5 * this.openShare(i));
    // A growing heading turns toward -side, so the inside of the corner is -side.
    return clamp(-k * 220, -1, 1) * hw * 0.55;
  }

  sampleAt(i: number): TrailSample {
    return { kind: this.kindAt(i), half: this.halfAt(i), clarity: this.clarityAt(i), line: this.lineAt(i) };
  }

  // ---------------------------------------------------------------- grip

  protected override drySurfaceAt(x: number, z: number): SurfaceSample {
    let s = super.drySurfaceAt(x, z);
    if (s.depth || s.mud || s.surface.name === 'tarmac') return s;
    const i = this.lastIdx;
    if (i < START + 30) return s;
    // The land either side of the trail is driven, as ground (cutting between
    // gates is allowed); only far out is it the landscape's rough verge.
    const on = s.onRoad;
    if (!on) {
      if (s.dist > this.halfAt(i) + DRIVEN) return s;
      s = { ...s, onRoad: true };
    }
    let kind = on ? this.kindAt(i) : 'open';
    let c = on ? Math.round(this.clarityAt(i) * 8) : 0;
    // Another way (ways.ts): a graded way is firmer than the open ground
    // about it; a cut, and the stony line beside a detour, are rough going.
    let rough = 0;
    if (this.ways.length) {
      const o = (x - this.xs[i]) * -this.dzs[i] + (z - this.zs[i]) * this.dxs[i];
      for (const w of this.waysAt(i)) {
        if (i < w.from || i > w.to) continue;
        const k = i - w.from;
        const onWay = !on && w.weight[k] > 0.5 && Math.abs(o - w.off[k]) < WAY_HALF + 0.5;
        if (onWay && w.rough) rough = 1;
        else if (onWay) c = 3;
        else if (stonyAt(w, i) > 0.5 && Math.abs(o - this.lineAt(i)) < STONY_HALF) rough = 2;
      }
    }
    const both = this.surfacesAt(i); // cached: the same object for the same blend
    let list = this.surfs.get(both);
    if (!list) this.surfs.set(both, (list = []));
    const key = KIND_INDEX[kind] * 9 + c;
    let surf = list[key];
    if (!surf) {
      // Away from a clear road the ground is part way to the verge: firm
      // enough to drive hard, looser than the road.
      const ground = mix(both.verge, both.road, 0.55);
      surf = list[key] = kind === 'wash' ? mix(both.verge, both.road, 0.35) : mix(ground, both.road, c / 8);
    }
    if (rough) {
      let r = this.roughs.get(surf);
      if (!r) this.roughs.set(surf, (r = [1, 2].map((q) => ({ ...surf!, grip: surf!.grip * ROUGH_GRIP, rolling: surf!.rolling + (q === 2 ? STONY_ROLL : ROUGH_ROLL), bumpiness: surf!.bumpiness + ROUGH_BUMPS }))));
      surf = r[rough - 1];
    }
    return { ...s, surface: surf };
  }

  // ---------------------------------------------------------------- mud

  /** A trail landscape's own mud (none where it has none), as wet as the
   *  conditions there (the builder's weather and season count). */
  protected override mudLandAt(i: number): MudLand | null {
    return mudLandOf(this.dressedAt(this.sectorOf(i), this.legAt(i)), this.trailBiome.mud ?? null);
  }

  /** On the line, just off it (through or round: the driver's choice) and in
   *  the low ground around. */
  protected override mudSpots(): MudSpots {
    return { line: 0.32, off: 0.38, open: 0.3 };
  }

  protected override mudLine(i: number): number {
    return this.lineAt(i);
  }

  /** Never in a gate's mouth, nor on a jump, drop, rock garden or whoops. */
  protected override mudAllowed(i: number, x: number, z: number, r: number): boolean {
    if (!super.mudAllowed(i, x, z, r) || this.nearGantry(i - 30, i + 30)) return false;
    for (const g of this.gatesIn(i - r - 40, i + r + 40)) {
      const reach = g.half + r + 8;
      if ((x - this.xs[g.index]) ** 2 + (z - this.zs[g.index]) ** 2 < reach * reach) return false;
    }
    for (let k = Math.floor((i - 60) / SLOT); k <= Math.floor((i + 60) / SLOT); k++)
      for (const f of this.bySlot.get(k) ?? []) {
        if (f.kind === 'neck' || f.kind === 'washboard') continue;
        const before = f.kind === 'bigJump' || f.kind === 'kicker' || f.kind === 'drop' ? 45 : 12;
        if (i > f.from - before - r && i < f.to + 15 + r) return false;
      }
    return true;
  }

  // ---------------------------------------------------------------- small bumps

  override physicsHeightAt(x: number, z: number, bumpiness: number): number {
    let h = super.physicsHeightAt(x, z, bumpiness);
    const i = this.nearestIndex(x, z);
    if (i < 0) return h;
    // A rough way's bumps, or the stony line beside a detour (ways.ts):
    // stones and ruts the wheels feel.
    for (const w of this.waysAt(i)) {
      if (i < w.from || i > w.to || !(w.rough || w.mainRough)) continue;
      const k = i - w.from;
      const s = (x - this.xs[i]) * this.dzs[i] - (z - this.zs[i]) * this.dxs[i];
      let lane: number;
      if (w.rough) lane = w.weight[k] * (1 - smoothstep(WAY_HALF, WAY_HALF + 2, Math.abs(s + w.off[k])));
      else lane = stonyAt(w, i) * (1 - smoothstep(STONY_HALF, STONY_HALF + 2, Math.abs(s + this.lineAt(i))));
      if (lane > 0) h += ROUGH_BUMP * lane * smoothstep(0.1, 0.7, valueNoise(x * 0.45, z * 0.45, this.base.seed + 313));
    }
    // (A feature is listed under every stretch it reaches.)
    const near = this.bySlot.get(Math.floor(i / SLOT));
    if (!near) return h;
    for (const f of near) {
      if (i < f.from - 2 || i > f.to + 2) continue;
      if (f.kind === 'washboard') {
        const along = i + (x - this.xs[i]) * this.dxs[i] + (z - this.zs[i]) * this.dzs[i];
        const env = smoothstep(f.from, f.from + 12, along) * (1 - smoothstep(f.to - 12, f.to, along));
        const across = 1 - smoothstep(this.halfAt(i) - 0.5, this.halfAt(i) + 1.5, this.distanceToRoad(x, z));
        h += f.size * Math.sin((along * 2 * Math.PI) / (f.spacing ?? 0.8)) * env * across;
      } else if (f.kind === 'rocks') {
        const env = smoothstep(f.from - 2, f.from + 6, i) * (1 - smoothstep(f.to - 6, f.to + 2, i));
        const n = valueNoise(x * 0.85, z * 0.85, this.base.seed + 211);
        // (Over the corridor and a little past it: a way round them misses them.)
        const c = this.corr[i] ?? CORRIDOR;
        const across = 1 - smoothstep(c + 2, c + 7, this.distanceToRoad(x, z));
        h += f.size * smoothstep(0.15, 0.75, n) * env * across;
      }
    }
    return h;
  }

  // ---------------------------------------------------------------- features and gates

  private nearGantry(a: number, b: number): boolean {
    if (a < START + GANTRY_CLEAR + 200) return true;
    return Number.isFinite(this.finishIndex) && b > this.finishIndex - GANTRY_CLEAR - 60;
  }

  /** The road keeps within `tol` radians of its heading at `at` over [a, b]. */
  private straight(a: number, b: number, at: number, tol: number): boolean {
    const h0 = this.heads[at];
    for (let i = Math.max(0, a); i <= Math.min(b, this.heads.length - 1); i += 2) {
      const d = this.heads[i] - h0;
      if (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) > tol) return false;
    }
    return true;
  }

  /** A corner of `severity` or tighter over [a, b]. */
  private cornerIn(a: number, b: number, severity = 4): boolean {
    return this.notesIn(a, b).some((n) => !n.kind && n.severity <= severity);
  }

  private clearOf(a: number, b: number, gap: number): boolean {
    for (let k = this.features.length - 1; k >= 0; k--) {
      const f = this.features[k];
      // (Sorted by start; none is longer than 400 m.)
      if (f.from < a - 400) break;
      if (f.from - gap < b && f.to + gap > a) return false;
    }
    return true;
  }

  private add(f: TrailFeature): void {
    this.features.push(f);
    const k = Math.floor(f.from / SLOT);
    for (let s = k; s <= Math.floor(f.to / SLOT); s++) {
      const list = this.bySlot.get(s);
      if (list) list.push(f);
      else this.bySlot.set(s, [f]);
    }
    const c = CALL[f.kind];
    this.addCall({ index: f.from, dir: 1, severity: 0, length: Math.max(10, f.to - f.from), kind: c.kind, extra: c.text });
  }

  private addGate(g: Gate): void {
    let k = this.gates.length;
    while (k > 0 && this.gates[k - 1].index > g.index) k--;
    this.gates.splice(k, 0, g);
    // Ground along the straight way to it from the gate before, and on to the next.
    this.reachWay(k > 0 ? this.gates[k - 1].index : START, g.index);
    if (k + 1 < this.gates.length) this.reachWay(g.index, this.gates[k + 1].index);
    // The background forest may have grown here before the gate was decided:
    // fell what stands in its mouth (populateTile does the same for a tile
    // grown after it, so the trees left never depend on which came first).
    this.fell(this.xs[g.index], this.zs[g.index], g.half + 30, (o) => this.inGateMouth(o.x, o.z));
  }

  /** Terrain wanted along the straight way from sample a to sample b (one
   *  gate to the next): players take their own line between gates, and the
   *  out-of-bounds corridor follows it too (TrailRun.offBy), so the ground
   *  is built there as well as round the trail. Counted as reached by the
   *  samples between, so it streams in and out with them. */
  private reachWay(a: number, b: number): void {
    const ax = this.xs[a];
    const az = this.zs[a];
    const L = Math.hypot(this.xs[b] - ax, this.zs[b] - az);
    const n = Math.ceil(L / 40);
    for (let k = 1; k < n; k++) {
      const u = k / n;
      this.reachPoint(ax + (this.xs[b] - ax) * u, az + (this.zs[b] - az) * u, Math.round(a + (b - a) * u));
    }
  }

  /** In some gate's mouth: within its width and 3 m more of the trail, about
   *  15 m either way along it. Nothing hard stands there, so a gate's whole
   *  width can be used, and no stick stands in a tree. */
  private inGateMouth(x: number, z: number): boolean {
    const i = this.nearestIndex(x, z);
    if (i < 0) return false;
    const gates = this.gatesIn(i - 14, i + 15);
    if (!gates.length) return false;
    const d = this.distanceToRoad(x, z);
    return gates.some((g) => d < g.half + 3);
  }

  /** A piece's things, less anything hard in a gate's mouth (a boulder, or a
   *  tree or rock of an island that spread into it). The gates there are
   *  decided before any piece is placed. */
  protected override placePiece(p: number): void {
    super.placePiece(p);
    const piece = this.pieces[p];
    if (!piece) return;
    // (Nor on another way's lane, but for the low rocks a rough way has.)
    const out = piece.obstacles.filter((o) => (o.kind === 'tree' || o.kind === 'rock') && !o.soft && (this.inGateMouth(o.x, o.z) || (!o.climb && this.nearWay(o.x, o.z, o.r + 0.8))));
    if (!out.length) return;
    this.removeObstacles(out);
    piece.obstacles = piece.obstacles.filter((o) => !out.includes(o));
  }

  /** A tile's forest and scrub, less whatever stands in a gate's mouth. */
  override populateTile(t: Tile, quality: number): void {
    const was = t.populated;
    super.populateTile(t, quality);
    if (was || !t.trees.length || !this.gates.length) return;
    const out = t.trees.filter((o) => this.inGateMouth(o.x, o.z) || (this.ways.length > 0 && this.nearWay(o.x, o.z, o.r + 1)));
    if (!out.length) return;
    this.removeObstacles(out);
    t.trees = t.trees.filter((o) => !out.includes(o));
  }

  /** Decides the features and gates of stretch k (road under it settled). */
  private decideSlot(k: number): void {
    const a = k * SLOT;
    const b = a + SLOT;
    const kind = this.layout.slotKind(k);
    const prev = this.layout.slotKind(k - 1);
    const rng = mulberry32((this.base.seed * 7919 + k * 104729) >>> 0);
    const mix = this.jumpsAt(a);
    const look = this.lookAt(a);
    const steep = this.spec.build?.hills === 1;

    // The call into a new kind of trail.
    if (k >= 2 && kind !== prev && INTO[kind]) this.addCall({ index: a - 30, dir: 1, severity: 0, length: 20, kind: 'narrows', extra: INTO[kind] });
    // A neck the layout put here.
    const neck = this.layout.neckOf(k);
    if (neck) this.add({ kind: 'neck', from: neck.at - 18, to: neck.at + 18, size: neck.half });

    // Count of each feature in this stretch: its rate per km, a random share.
    const count = (perKm: number) => Math.floor((perKm * SLOT) / 1000 + rng());
    // Jumps want a straight run, which a twisty trail has few of: they scan
    // the whole stretch (from a random point, 10 m steps) for one; the rest
    // try a few random spots.
    const tryPlace = (fk: Exclude<TrailFeatureKind, 'neck'>, n: number, make: (from: number) => TrailFeature | null) => {
      if (!FEATURE[fk].kinds.includes(kind)) return;
      const scan = fk === 'bigJump' || fk === 'kicker';
      const tries = scan ? (SLOT - 30) / 10 : 4;
      for (let m = 0; m < n; m++) {
        const start = rng() * (SLOT - 30);
        for (let t = 0; t < tries; t++) {
          const from = Math.floor(a + 15 + (scan ? (start + t * 10) % (SLOT - 30) : t === 0 ? start : rng() * (SLOT - 30)));
          const f = make(from);
          if (!f) continue;
          if (f.to > b + 100 || this.nearGantry(f.from, f.to) || !this.clearOf(f.from, f.to, 25)) continue;
          this.add(f);
          if (f.kind === 'whoops') this.lastWhoops = f.from;
          if (f.kind === 'bigJump') {
            this.lastBig = f.from + BIG_RAMP;
            // A warning gate before the run-up.
            this.addGate({ index: f.from - 45, half: Math.max(GATE_FLOOR, this.halfAt(f.from - 45) + 0.6), warn: true });
          }
          break;
        }
      }
    };

    tryPlace('bigJump', count(mix.bigJumps), (from) => {
      const lip = from + BIG_RAMP;
      const to = lip + BIG_LAND;
      if (lip - this.lastBig < BIG_APART * look.apart || lip > b - 20) return null;
      if (!this.straight(from - 30, lip + 70, lip, 0.28) || this.cornerIn(from - 40, lip + 60, 3)) return null;
      return { kind: 'bigJump', from, to, size: 2 + rng() * 1.2 };
    });
    tryPlace('drop', count(mix.drops), (from) => {
      if (!this.straight(from - 20, from + 30, from, 0.15) || this.cornerIn(from - 30, from + 30)) return null;
      return { kind: 'drop', from, to: from + DROP_STEP + DROP_BACK, size: 1 + rng() };
    });
    tryPlace('kicker', count(mix.kickers), (from) => {
      const to = from + KICK_RAMP + KICK_FALL;
      if (!this.straight(from - 15, to, from + KICK_RAMP, 0.3) || this.cornerIn(from - 15, to + 10, 3)) return null;
      return { kind: 'kicker', from, to, size: 0.6 + rng() * 0.7 };
    });
    // Whoops: rare, and only where they can be taken at speed: a straight
    // run, an even rhythm (one spacing per section) and an even height.
    tryPlace('whoops', count(mix.whoops), (from) => {
      if (from - this.lastWhoops < WHOOPS_APART * look.apart) return null;
      const n = 7 + Math.floor(rng() * 5);
      const spacing = 8 + rng() * 2;
      const to = Math.round(from + (n + 1) * spacing);
      if (!this.straight(from - 15, to + 15, (from + to) >> 1, 0.3) || this.cornerIn(from - 30, to + 20, 3)) return null;
      return { kind: 'whoops', from, to, size: 0.35 + rng() * 0.15, spacing };
    });
    tryPlace('washboard', count(mix.washboard), (from) => ({ kind: 'washboard', from, to: from + 80 + Math.floor(rng() * 80), size: 0.035 + rng() * 0.02, spacing: 0.8 }));
    tryPlace('rocks', count(mix.rocks), (from) => {
      const f: TrailFeature = { kind: 'rocks', from, to: from + 30 + Math.floor(rng() * 40), size: 0.25 + rng() * 0.2 };
      // (STEEP ground: no rock garden on a steep pitch, where the buggy stalls in it.)
      return steep && this.steepAt(f.from - 20, f.to + 10) ? null : f;
    });

    this.features.sort((p, q) => p.from - q.from);
  }

  /** Whether the land under the route between samples a and b pitches more
   *  than ROCKS_PITCH over any 10 m. */
  private steepAt(a: number, b: number): boolean {
    const raw = this.raw;
    for (let i = Math.max(0, a); i + 10 <= b && i + 10 < raw.length; i += 5) if (Math.abs(raw[i + 10] - raw[i]) > ROCKS_PITCH * 10) return true;
    return false;
  }

  /** Decides every stretch whose road (and 100 m past it) is settled. */
  private decideSettled(): void {
    const stable = this.stableTo;
    while ((this.decided + 1) * SLOT + 100 <= stable || (this.complete && this.decided * SLOT < this.xs.length)) {
      this.decideSlot(this.decided);
      this.decided++;
    }
  }

  /** Feature offset to the road height at sample i. */
  private shapeAt(f: TrailFeature, i: number): number {
    const s = i - f.from;
    switch (f.kind) {
      case 'whoops': {
        const sp = f.spacing ?? 8;
        const len = f.to - f.from;
        if (s < 0 || s > len) return 0;
        const env = smoothstep(0, sp, s) * (1 - smoothstep(len - sp, len, s));
        return f.size * 0.5 * (1 - Math.cos((s * 2 * Math.PI) / sp)) * env;
      }
      case 'kicker':
        if (s < 0) return 0;
        return s <= KICK_RAMP ? f.size * (s / KICK_RAMP) ** 2 : f.size * (1 - smoothstep(0, KICK_FALL, s - KICK_RAMP));
      case 'bigJump':
        if (s < 0) return 0;
        return s <= BIG_RAMP ? f.size * (s / BIG_RAMP) ** 2 : f.size * (1 - smoothstep(0, BIG_LAND, s - BIG_RAMP));
      case 'drop':
        if (s < 0) return 0;
        return s < DROP_STEP ? -f.size * smoothstep(0, DROP_STEP, s) : -f.size * (1 - smoothstep(DROP_STEP, DROP_STEP + DROP_BACK, s));
      default:
        return 0;
    }
  }

  /** The trail's heights: away from the roads it rises and falls with the
   *  land (landProfile), then the features are shaped in. */
  protected override shapeProfile(ys: number[], w0: number): void {
    this.decideSettled();
    const n = ys.length;
    const grade = this.trailBiome.relief.grade;
    const water = this.waterLevel;
    const raw = this.raw.slice(w0, w0 + n);
    if (water !== null) for (let k = 0; k < n; k++) raw[k] = Math.max(raw[k], water + CAUSEWAY);
    const land = landProfile(raw, grade);
    for (let k = 0; k < n; k++) {
      const f = this.layout.followAt(w0 + k) * smoothstep(START + 60, START + 200, w0 + k);
      if (f > 0) ys[k] = lerp(ys[k], land[k], f);
    }
    // (Where a road eases into a trail, the two profiles' difference must not
    // make a pitch. Round 6: and a hairpin is taken nearly level, as a
    // switchback is built: never a tight turn on a steep pitch.)
    const caps = new Array<number>(n);
    for (let k = 0; k < n; k++) {
      const i = w0 + k;
      const a = Math.max(0, i - 15);
      const b = Math.min(this.heads.length - 1, i + 15);
      let turn = this.heads[b] - this.heads[a];
      turn = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
      caps[k] = lerp(grade + 0.02, HAIRPIN_GRADE, smoothstep(0.8, 1.6, turn));
    }
    const held = limitGradeEach(ys, caps);
    for (let k = 0; k < n; k++) ys[k] = held[k];
    const w1 = w0 + n;
    for (const f of this.features) {
      if (f.to < w0 || f.from > w1) continue;
      if (f.kind === 'washboard' || f.kind === 'rocks' || f.kind === 'neck') continue;
      for (let i = Math.max(w0, f.from); i < Math.min(w1, f.to + 1); i++) ys[i - w0] += this.shapeAt(f, i);
    }
  }

  /** Route gates are decided up to here (and placed pieces never pass it). */
  get gatesTo(): number {
    return this.gatesDone ? Infinity : this.gateFrom + this.gateMin;
  }

  /** Picks the route gates, one after another, each GATE_MIN..GATE_MAX past the
   *  last, where the line matters most (score), near GATE_AIM apart, and in
   *  sight of the last. Needs the road's final heights that far ahead. */
  /** Least gap between gates (m): a terrain trail's are nearer together. (Never
   *  more than GATE_MAX apart in any style: a reset goes back to the last gate.) */
  private get gateMin(): number {
    return Math.round(GATE_MIN * this.lookAt(this.gateFrom).gateGap);
  }

  /** Most gap between gates (m): GATE_MAX, nearer with MORE gates. */
  private get gateMax(): number {
    return Math.round(GATE_MAX * gateMaxScale(this.spec.build));
  }

  private decideGates(): void {
    const end = this.finishIndex;
    const ready = this.complete && this.final >= this.xs.length ? Infinity : this.final - GATE_LOOK;
    while (!this.gatesDone) {
      const from = this.gateFrom;
      const aim = GATE_AIM * this.lookAt(from).gateGap;
      const gmax = this.gateMax;
      // The finish is near enough to be the last mark.
      if (end - from <= gmax) {
        this.gatesDone = true;
        this.waysTo = Infinity;
        if (end < this.xs.length) this.reachWay(this.gates.length ? this.gates[this.gates.length - 1].index : START, end);
        break;
      }
      const lo = from + this.gateMin;
      const hi = Math.min(from + gmax, end - this.gateMin);
      if (hi > ready) break;
      const marks = this.gateMarks(lo, hi);
      const last = this.lastRoute;
      // The right way through first (wrongWay): in sight, else the farthest
      // spot in sight a little closer (over a crest the next smoke can only
      // be seen from its top), else out of sight. Only when no spot in reach
      // reads the right way, the same again among the rest.
      let best = -1;
      for (let pass = 0; pass < 2 && best < 0; pass++) {
        const ok = (i: number) => pass === 1 || !this.wrongWay(last, i);
        let bestScore = -Infinity;
        let hidden = -1;
        let hiddenScore = -Infinity;
        for (let i = lo; i <= hi; i += 5) {
          if (this.gateBan(i)) continue;
          let sc = (marks.get(i) ?? 0) - Math.abs(i - from - aim) / 220;
          if (sc + 2.5 <= bestScore && sc + 2.5 <= hiddenScore) continue;
          sc += this.funnel(i);
          if ((sc <= bestScore && sc <= hiddenScore) || !ok(i)) continue;
          if (this.inSight(from, i)) {
            if (sc > bestScore) [bestScore, best] = [sc, i];
          } else if (sc > hiddenScore) [hiddenScore, hidden] = [sc, i];
        }
        for (let i = lo - 5; best < 0 && i >= from + GATE_NEAR; i -= 5) if (!this.gateBan(i) && ok(i) && this.inSight(from, i)) best = i;
        if (best < 0) best = hidden;
      }
      if (best < 0) best = Math.round((lo + hi) / 2);
      const [fx, fz] = this.gateFace(best, last ? last.index : START);
      this.addGate({ index: best, half: this.gateHalf(best), warn: false, fx, fz });
      // Another way to it from the last gate, where the land offers one (ways.ts).
      if (last) this.decideWay(last.index, best);
      this.waysTo = best + WAY_AFTER - 5;
      this.gateFrom = best;
    }
  }

  /** Width of a gate at sample i: wide enough to choose a line through. */
  private gateHalf(i: number): number {
    const kind = this.kindAt(i);
    const hw = this.halfAt(i);
    const road = Math.min(GATE_WIDE, hw + (kind === 'wash' ? 0.6 : 1.2));
    // (As a road fades into open ground its gates widen with it.)
    const open = smoothstep(0.2, 0.8, this.openShare(i));
    const half = lerp(road, Math.max(OPEN_GATE, hw + 1.2), open);
    // A terrain trail's gates are tighter, a speed trail's wider, but none
    // under the floor (GATE_FLOOR, OPEN_FLOOR over open ground).
    // (The open-ground floor comes in early, by halfway into a fade.)
    const floor = lerp(GATE_FLOOR, OPEN_FLOOR, smoothstep(0.1, 0.5, this.openShare(i))) * gateFloorScale(this.spec.build);
    return Math.max(floor, half * this.lookAt(i).gateHalf);
  }

  /** No route gate on a jump, a drop or whoops, nor by a warning gate. */
  private gateBan(i: number): boolean {
    if (this.nearGantry(i, i)) return true;
    for (const g of this.gates) if (g.warn && Math.abs(g.index - i) < 90) return true;
    for (let k = this.features.length - 1; k >= 0; k--) {
      const f = this.features[k];
      if (f.to < i - 400) break;
      if (f.kind === 'washboard' || f.kind === 'rocks' || f.kind === 'neck') continue;
      if (i > f.from - 25 && i < f.to + 10) return true;
    }
    return false;
  }

  /** The last route gate decided, if any. */
  private get lastRoute(): Gate | null {
    for (let k = this.gates.length - 1; k >= 0; k--) if (!this.gates[k].warn) return this.gates[k];
    return null;
  }

  /** Would a gate at sample i read the wrong way: another leg of the route
   *  near it (driven the other way through it, or into it from the side), or
   *  lying behind the last gate (the line from it doubles back), or come at
   *  from behind its own facing? */
  private wrongWay(last: Gate | null, i: number): boolean {
    if (this.otherLegNear(i)) return true;
    const p = last ? last.index : START;
    const bx = this.xs[i] - this.xs[p];
    const bz = this.zs[i] - this.zs[p];
    const bl = Math.hypot(bx, bz) || 1;
    const cos = Math.cos((TURN_MAX * Math.PI) / 180);
    if (last) {
      const fx = last.fx ?? this.dxs[p];
      const fz = last.fz ?? this.dzs[p];
      if ((bx * fx + bz * fz) / bl < cos) return true;
    }
    const [fx, fz] = this.gateFace(i, p);
    if ((bx * fx + bz * fz) / bl < cos) return true;
    // And somewhere the next gate could go must lie ahead of it: not just
    // before the trail turns back on itself. (Positions only: settled that far.)
    const to = Math.min(this.xs.length - 1, i + LEG_AHEAD, this.finishIndex);
    if (to - i < this.gateMin) return false;
    for (let j = i + this.gateMin; j <= to; j += 10) {
      const nx = this.xs[j] - this.xs[i];
      const nz = this.zs[j] - this.zs[i];
      if ((nx * fx + nz * fz) / (Math.hypot(nx, nz) || 1) >= cos) return false;
    }
    return true;
  }

  /** Another leg of the route within LEG_NEAR of sample i (see LEG_NEAR). */
  private otherLegNear(i: number): boolean {
    const x = this.xs[i];
    const z = this.zs[i];
    const r2 = LEG_NEAR * LEG_NEAR;
    const to = Math.min(this.xs.length - 1, i + LEG_AHEAD);
    for (let j = Math.max(0, i - LEG_BACK); j <= to; j += 2) {
      const dx = this.xs[j] - x;
      const dz = this.zs[j] - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < r2 && Math.abs(j - i) > Math.sqrt(d2) + 120) return true;
    }
    return false;
  }

  /** The way a gate at sample i faces: the trail's heading there, the way
   *  through the bend around it (60 m either side) and the bearing from the
   *  last gate (sample p), at most FACE_MAX off the trail. */
  private gateFace(i: number, p: number): [number, number] {
    const tx = this.dxs[i];
    const tz = this.dzs[i];
    const a = Math.max(0, i - 60);
    const b = Math.min(this.xs.length - 1, i + 60);
    const cx = this.xs[b] - this.xs[a];
    const cz = this.zs[b] - this.zs[a];
    const cl = Math.hypot(cx, cz) || 1;
    const px = this.xs[i] - this.xs[p];
    const pz = this.zs[i] - this.zs[p];
    const pl = Math.hypot(px, pz);
    let fx = tx + cx / cl + (pl > 1 ? (0.6 * px) / pl : 0);
    let fz = tz + cz / cl + (pl > 1 ? (0.6 * pz) / pl : 0);
    const fl = Math.hypot(fx, fz) || 1;
    fx /= fl;
    fz /= fl;
    // (Held within FACE_MAX of the trail: the sticks stand across it.)
    const turn = Math.atan2(tx * fz - tz * fx, tx * fx + tz * fz);
    const max = (FACE_MAX * Math.PI) / 180;
    if (Math.abs(turn) > max) {
      const r = Math.sign(turn) * max;
      fx = tx * Math.cos(r) - tz * Math.sin(r);
      fz = tx * Math.sin(r) + tz * Math.cos(r);
    }
    return [fx, fz];
  }

  /** How well the land at sample i shows the way through, 0..~2: walls
   *  either side at the gate and just past it (a gully mouth, a gap between
   *  rises) opening out toward the way in, and a climb up to it from below. */
  private funnel(i: number): number {
    const hw = this.halfAt(i) + 6;
    const wall = (j: number) => {
      j = Math.max(0, Math.min(this.final - 1, j));
      const x = this.xs[j];
      const z = this.zs[j];
      const y = this.ys[j];
      let lo = Infinity;
      for (const side of [-1, 1]) {
        let up = 0;
        for (const off of [hw, hw + 8]) up = Math.max(up, this.land(x - this.dzs[j] * side * off, z + this.dxs[j] * side * off) - y);
        lo = Math.min(lo, up);
      }
      return smoothstep(0.8, 4, lo);
    };
    const at = (wall(i) + wall(i + 12) + wall(i + 24)) / 3;
    const before = wall(i - 45);
    const climb = this.ys[i] - this.ys[Math.max(0, i - 50)];
    return 1.2 * at + 0.6 * Math.max(0, at - before) + 0.7 * smoothstep(2, 6, climb);
  }

  /** Where the line matters between samples lo and hi (5 m steps), and how much:
   *  the apex of a sharp corner, the top of a crest, a neck, the way into open
   *  ground (where no trail shows any more). */
  private gateMarks(lo: number, hi: number): Map<number, number> {
    const m = new Map<number, number>();
    const at = (i: number, v: number) => {
      const k = Math.round(i / 5) * 5;
      if (k >= lo && k <= hi) m.set(k, Math.max(m.get(k) ?? 0, v));
    };
    // (On a clear road the line is plain to see: it matters less there.)
    const plain = (i: number) => 1 - 0.6 * smoothstep(0.5, 0.9, this.clarityAt(i));
    for (const n of this.notesIn(lo - 60, hi + 10)) {
      if (n.kind || n.severity > 3) continue;
      const apex = n.index + Math.round(n.length / 2);
      at(apex, (n.severity <= 1 ? 3.2 : n.severity === 2 ? 2.6 : 1.8) * plain(apex));
    }
    for (let i = lo; i <= hi; i += 5) {
      const y = this.ys[i];
      let top = true;
      for (let d = -40; d <= 40 && top; d += 5) if (this.ys[i + d] > y) top = false;
      if (!top) continue;
      const fall = y - Math.max(this.ys[i - 80], this.ys[i + 80]);
      if (fall > 3) at(i, (1.4 + Math.min(2, fall / 6)) * plain(i));
    }
    for (const f of this.features) if (f.kind === 'neck' && f.from + 18 >= lo && f.from + 18 <= hi) at(f.from + 18, 2.5);
    // (Where the last of a road has faded out: it fades over 150-400 m.)
    for (let i = lo; i <= hi; i += 5) if (this.openShare(i) > 0.9 && this.openShare(i - 5) <= 0.9 && this.openShare(i - 200) < 0.3) at(i + 10, 1.5);
    return m;
  }

  /** Is the smoke at sample b in sight from sample a, over the land between? */
  private inSight(a: number, b: number): boolean {
    const ax = this.xs[a];
    const az = this.zs[a];
    const ay = this.ys[a] + EYE;
    const bx = this.xs[b];
    const bz = this.zs[b];
    const by = this.ys[b] + SMOKE_SEEN;
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.floor(len / 10);
    for (let k = 2; k < steps - 1; k++) {
      const t = k / steps;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      // (Near the trail the ground is the trail's own; away from it, the land.)
      const j = this.nearIndexAround(x, z, a, b);
      const g = j >= 0 ? this.ys[j] : this.land(x, z);
      if (g > ay + (by - ay) * t + 0.5) return false;
    }
    return true;
  }

  /** A trail sample between a and b within 6 m of (x, z), or -1. */
  private nearIndexAround(x: number, z: number, a: number, b: number): number {
    for (let i = a; i <= b; i += 3) {
      const dx = this.xs[i] - x;
      const dz = this.zs[i] - z;
      if (dx * dx + dz * dz < 36) return i;
    }
    return -1;
  }

  /** Gates from sample a to b. */
  gatesIn(a: number, b: number): Gate[] {
    return this.gates.filter((g) => g.index >= a && g.index < b);
  }

  // ---------------------------------------------------------------- other ways (ways.ts)

  /** Other ways between route gates (ways.ts), in order along the trail. */
  readonly ways: Way[] = [];
  /** Ways by the 100-sample stretches they span, and by 100 m squares of ground. */
  private wayCells = new Map<number, Way[]>();
  private wayGrid = new Map<number, Way[]>();
  /** Ways are decided over the samples before this one (a new one starts past the last route gate). */
  private waysTo = START + 140;
  /** Why spans between gates got no way (for scripts/trail-ways.ts). */
  readonly wayMisses: Record<string, number> = {};
  private miss(why: string): null {
    this.wayMisses[why] = (this.wayMisses[why] ?? 0) + 1;
    return null;
  }

  /** Ways spanning the 100-sample stretch of sample i (test from..to yourself). */
  waysAt(i: number): readonly Way[] {
    return this.wayCells.get(Math.floor(i / 100)) ?? NO_WAYS;
  }

  /** The way whose lane (and `margin` m more) covers sample i at `off` m
   *  across the trail (along (-dz, dx), as lineAt), if any. */
  wayAt(i: number, off: number, margin = 0): Way | null {
    for (const w of this.waysAt(i)) {
      if (i < w.from || i > w.to) continue;
      const k = i - w.from;
      if (w.weight[k] > 0.5 && Math.abs(off - w.off[k]) < WAY_HALF + margin) return w;
    }
    return null;
  }

  /** Within `margin` m of some way's lane (by position alone: no stamps needed). */
  nearWay(x: number, z: number, margin: number): boolean {
    const list = this.wayGrid.get(gridKey(x, z));
    if (!list) return false;
    const r = WAY_HALF + margin;
    for (const w of list) {
      const [x0, z0, x1, z1] = w.box;
      if (x < x0 - r || x > x1 + r || z < z0 - r || z > z1 + r) continue;
      for (let k = 0; k < w.x.length; k += 2) {
        if (w.weight[k] < 0.5) continue;
        const dx = w.x[k] - x;
        const dz = w.z[k] - z;
        if (dx * dx + dz * dz < r * r) return true;
      }
    }
    return false;
  }

  /** Samples are carved only once the ways over them are decided: a way
   *  shapes the ground (wayGround), which a tile reads as it is built. */
  protected override get carvable(): number {
    return Math.min(super.carvable, this.waysTo);
  }

  /** The ground with any way's lane laid over it: flat across but for its
   *  lean, keeping as much of the land's small relief as the way does, and
   *  meeting the trail's ground by a bank no steeper than BANK. */
  private wayGround(g: number, raw: number, nn: number, x: number, z: number): number {
    const ws = this.wayCells.get(Math.floor(nn / 100));
    if (!ws) return g;
    let out = g;
    for (const w of ws) {
      if (nn < w.from || nn > w.to) continue;
      const k = nn - w.from;
      const wt = w.weight[k];
      if (wt <= 0) continue;
      // (Across from the way's middle, toward the ground's +s (dz, -dx).)
      const q = (x - this.xs[nn]) * this.dzs[nn] - (z - this.zs[nn]) * this.dxs[nn] + w.off[k];
      const dq = Math.abs(q);
      if (dq > 36) continue;
      const lane = w.y[k] + w.lean[k] * q + w.keep[k] * (raw - w.under[k] - w.landLean[k] * q);
      out = lerp(out, lane + bankTo(out - lane, dq - WAY_HALF, 0, 1e9), wt);
    }
    return out;
  }

  /** Where the racing line runs at sample i. */
  private linePoint(i: number): [number, number] {
    const o = this.lineAt(i);
    return [this.xs[i] - this.dzs[i] * o, this.zs[i] + this.dxs[i] * o];
  }

  /** Another way from route gate g0 to route gate g1, where the land offers
   *  one (ways.ts): across a bend (a cut: shorter, rough), round rocks,
   *  whoops or washboard on the line (a bypass: longer, smooth), round a
   *  steep pitch of it (an easier way), or else a smooth detour beside a
   *  stony stretch of the line (straight but rough). None near a gate, the
   *  gantries, a lake or another leg of the trail. */
  private decideWay(g0: number, g1: number): void {
    const rng = mulberry32((Math.imul(this.base.seed | 0, 0x2f6b) ^ Math.imul(g0, 40503) ^ Math.imul(g1, 9973)) >>> 0);
    const roll = rng();
    const sideRoll = rng();
    const peakRoll = rng();
    const a = g0 + WAY_AFTER;
    const b = g1 - WAY_BEFORE;
    if (b - a < WAY_MIN) return void this.miss('gates near');
    if (roll > WAY_ODDS[this.styleAt((a + b) >> 1)]) return void this.miss('odds');
    if (this.nearGantry(a, b) || this.gatesIn(g0 + 1, g1).length) return void this.miss('gantry or gate');
    const settled = Math.min(this.keep.length, this.apart.length, this.landUnder.length) - 1;
    if (b > settled) return void this.miss('unsettled');

    // Round something on the line: the longer way, smooth.
    const f = this.features.find((f) => (f.kind === 'rocks' || f.kind === 'whoops' || f.kind === 'washboard') && f.from > a + 30 && f.to < b - 30);
    if (f) {
      const mid = (f.from + f.to) / 2;
      const half = clamp((f.to - f.from) / 2 + 65, WAY_MIN / 2, WAY_MAX / 2);
      const from = Math.round(clamp(mid - half, a, b - WAY_MIN));
      const to = Math.round(clamp(mid + half, from + WAY_MIN, b));
      const w = this.roundWay(from, to, 12 + peakRoll * 4, sideRoll, 'bypass');
      if (w) return void this.addWay(w);
    }

    // Across a bend: the window over [a, b] a cut saves most on.
    let best: [number, number, number] | null = null;
    for (let from = a; from <= b - WAY_MIN; from += 15)
      for (let to = Math.min(b, from + WAY_MAX); to >= from + WAY_MIN; to -= 25) {
        if (!this.endsClear(from, to)) continue;
        const saves = this.cutSaving(from, to);
        if (saves >= CUT_MIN && (!best || saves > best[2])) best = [from, to, saves];
      }
    if (best) {
      const w = this.buildWay('cut', best[0], best[1], this.chordShape(best[0], best[1]));
      if (w && w.len < w.mainLen - CUT_MIN * 0.7) return void this.addWay(w);
      if (w) this.miss('cut no shorter');
    }

    // Round a steep pitch: the steepest 10 m of [a, b], if a way beside it is gentler.
    let steep = 0;
    let at = -1;
    for (let i = a; i + 10 <= b; i += 5) {
      const g = Math.abs(this.ys[i + 10] - this.ys[i]) / 10;
      if (g > steep) [steep, at] = [g, i];
    }
    if (steep >= 0.17) {
      const from = Math.round(clamp(at - WAY_MIN / 2 - 20, a, b - WAY_MIN));
      const to = Math.round(clamp(from + WAY_MIN + 60, from + WAY_MIN, b));
      const w = this.roundWay(from, to, 18 + peakRoll * 6, sideRoll, 'easy');
      if (w && pitch(w.y, 10) < steep - 0.06) return void this.addWay(w);
    }

    // Else, on a stretch of the line without much bend: it crosses stony
    // ground, and a smooth way swings round beside it.
    let len = Math.min(b - a, WAY_MAX - 60);
    const starts: number[] = [];
    // (Where the line runs fairly straight: a gentle swing out and back
    // costs little speed there, and round a bend it takes the outside.)
    for (; !starts.length && len >= DETOUR_MIN; len -= 30)
      for (let from = a; from <= b - len; from += 10) if (this.endsClear(from, from + len) && this.straight(from, from + len, from + (len >> 1), DETOUR_BEND)) starts.push(from);
    len += 30;
    if (!starts.length) return void this.miss('feature at end');
    const from = starts[Math.floor(peakRoll * starts.length)];
    const w = this.roundWay(from, from + len, 10 + sideRoll * 4, peakRoll, 'detour');
    if (w) this.addWay(w);
    else this.miss('no room');
  }

  /** A way over [from, to] leaves and joins the line clear of anything that
   *  shapes its heights: a jump, a drop or whoops there would be in its lane too. */
  private endsClear(from: number, to: number): boolean {
    for (let k = this.features.length - 1; k >= 0; k--) {
      const f = this.features[k];
      if (f.to < from - 400) break;
      if (f.kind === 'rocks' || f.kind === 'washboard' || f.kind === 'neck') continue;
      if ((f.from < from + 25 && f.to > from - 25) || (f.from < to + 25 && f.to > to - 25)) return false;
    }
    return true;
  }

  /** How much shorter a cut over [from, to] is than the racing line (m), by
   *  its shape alone. */
  private cutSaving(from: number, to: number): number {
    const shape = this.chordShape(from, to);
    const n = to - from + 1;
    const ramp = Math.min(0.4, CUT_RAMP / n);
    let len = 0;
    let main = 0;
    let px = 0, pz = 0, qx = 0, qz = 0;
    const swing = boxBlur(boxBlur(Array.from({ length: n }, (_, k) => shape(from + k)), 10), 10);
    for (let k = 0; k < n; k += 3) {
      const i = from + k;
      const line = this.lineAt(i);
      const o = line + wayEnvelope(k / (n - 1), ramp) * swing[k];
      const x = this.xs[i] - this.dzs[i] * o;
      const z = this.zs[i] + this.dxs[i] * o;
      const [lx, lz] = this.linePoint(i);
      if (k) {
        len += Math.hypot(x - px, z - pz);
        main += Math.hypot(lx - qx, lz - qz);
      }
      [px, pz, qx, qz] = [x, z, lx, lz];
    }
    return main - len;
  }

  /** A cut's swing off the racing line at sample i: toward the straight line
   *  from its start to its end, at most WAY_OUT. */
  private chordShape(from: number, to: number): (i: number) => number {
    const [ax, az] = this.linePoint(from);
    const [bx, bz] = this.linePoint(to);
    const L = Math.hypot(bx - ax, bz - az) || 1;
    const ux = (bx - ax) / L;
    const uz = (bz - az) / L;
    return (i) => {
      const [px, pz] = this.linePoint(i);
      const t = clamp((px - ax) * ux + (pz - az) * uz, 0, L);
      const cx = ax + ux * t - px;
      const cz = az + uz * t - pz;
      // (Inside a tight bend, no nearer its middle than 60% of the way: the
      // way's own points keep apart, and nearest their own samples.)
      let turn = this.heads[Math.min(i + 6, this.heads.length - 1)] - this.heads[Math.max(i - 6, 0)];
      turn = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) / 12;
      const room = turn > 1e-4 ? 0.4 / turn : Infinity;
      const lim = Math.min(WAY_OUT, Math.max(0, room - Math.abs(this.lineAt(i))));
      return clamp(cx * -this.dzs[i] + cz * this.dxs[i], -lim, lim);
    };
  }

  /** A way swung `peak` m off the line over [from, to], round the outside of
   *  any bend (never shorter than the line: it is the smooth one), else on
   *  the side whose land is gentler (the roll decides between two alike). */
  private roundWay(from: number, to: number, peak: number, roll: number, kind: WayKind): Way | null {
    let ways: Way[] = [];
    // (Nearer the line where farther out will not do.)
    for (const p of [peak, Math.max(10, peak * 0.7)]) {
      ways = [-1, 1].map((side) => this.buildWay(kind, from, to, () => side * p)).filter((w): w is Way => !!w && w.len >= w.mainLen + ROUND_LONGER);
      if (ways.length) break;
    }
    if (ways.length < 2) return ways[0] ?? null;
    // (Round the outside of a bend: a wider, faster sweep than the line's.)
    if (Math.abs(ways[0].len - ways[1].len) > 3) return ways[0].len > ways[1].len ? ways[0] : ways[1];
    const [s0, s1] = ways.map((w) => pitch(w.under, 10));
    if (Math.abs(s0 - s1) < 0.03) return ways[roll < 0.5 ? 0 : 1];
    return s0 < s1 ? ways[0] : ways[1];
  }

  /** A way over [from, to] swinging `shape(i)` m off the racing line, with
   *  its lane's heights: null where it would leave the ground a trail shapes,
   *  run into another leg of the trail or down to a lake. */
  private buildWay(kind: WayKind, from: number, to: number, shape: (i: number) => number): Way | null {
    const n = to - from + 1;
    const rough = kind === 'cut';
    if (!this.endsClear(from, to)) return this.miss('feature at end');
    const off = new Float32Array(n);
    const x = new Float32Array(n);
    const z = new Float32Array(n);
    const raw: number[] = [];
    const water = this.waterLevel;
    const floor = water === null ? -Infinity : water + CAUSEWAY;
    const ramp = Math.min(0.42, (rough ? CUT_RAMP : WAY_RAMP) / n);
    let mainLen = 0;
    // (Its swing evened out, so it reads and drives as one sweep, no kinks.)
    const swing = boxBlur(boxBlur(Array.from({ length: n }, (_, k) => shape(from + k)), 10), 10);
    for (let k = 0; k < n; k++) {
      const i = from + k;
      const line = this.lineAt(i);
      const o = line + wayEnvelope(k / (n - 1), ramp) * swing[k];
      off[k] = o;
      x[k] = this.xs[i] - this.dzs[i] * o;
      z[k] = this.zs[i] + this.dxs[i] * o;
      const h = this.land(x[k], z[k]);
      if (water !== null && h < water + 4) return this.miss('lake');
      raw.push(Math.max(floor, h));
      if (k) {
        const [px, pz] = this.linePoint(i - 1);
        const [qx, qz] = this.linePoint(i);
        mainLen += Math.hypot(qx - px, qz - pz);
      }
      const out = Math.abs(o - line);
      if (out < 1) continue;
      if ((this.apart[i] ?? 0) < 2 * (Math.abs(o) + WAY_HALF) + 20) return this.miss('other leg');
      if (this.kindAt(i) === 'wash' && this.openShare(i) < 0.5) return this.miss('wash');
      // (Its points must lie nearest their own samples: no sharp bend inside it.)
      if (k % 6 === 0) {
        let bj = i;
        let bd = Infinity;
        for (let j = Math.max(0, i - 50); j <= Math.min(this.xs.length - 1, i + 50); j++) {
          const d = (this.xs[j] - x[k]) ** 2 + (this.zs[j] - z[k]) ** 2;
          if (d < bd) [bd, bj] = [d, j];
        }
        if (Math.abs(bj - i) > 3) return this.miss('tight bend');
      }
    }
    const step: number[] = [];
    let len = 0;
    for (let k = 0; k < n - 1; k++) {
      const s = Math.hypot(x[k + 1] - x[k], z[k + 1] - z[k]);
      step.push(s);
      len += s;
    }
    step.push(step[n - 2] ?? 1);
    // (Nor so far inside a bend that its points bunch up.)
    for (let k = 0; k < n; k += 4) if (step[k] < 0.55) return this.miss('tight bend');
    const r = rough ? 4 : 10;
    const under = boxBlur(boxBlur(raw, r), r);
    // The land's lean across (toward the ground's +s, (dz, -dx)), and the lane's.
    const e = 4;
    const leanRaw: number[] = [];
    for (let k = 0; k < n; k++) {
      const i = from + k;
      const dz = this.dzs[i];
      const dx = this.dxs[i];
      leanRaw.push((this.land(x[k] + dz * e, z[k] - dx * e) - this.land(x[k] - dz * e, z[k] + dx * e)) / (2 * e));
    }
    const landLean = boxBlur(leanRaw, 6);
    const lean = landLean.map((v) => clamp(v, -WAY_TILT, WAY_TILT));
    // Its heights: the land under it, joined at its ends to the trail's own
    // lane, held to the way's grade (or the trail's, where the trail is
    // steeper as the way leaves it). Where it runs with the line (blend 0)
    // its lane is the trail's lane itself, carried out to its middle.
    const target: number[] = [];
    const blend: number[] = [];
    const plane: number[] = [];
    for (let k = 0; k < n; k++) {
      const i = from + k;
      const s = -off[k];
      plane.push(this.ys[i] + ((this.leanT[i] ?? 0) - (this.keep[i] ?? 1) * (this.leanL[i] ?? 0)) * s);
      const u = wayBlend(off[k] - this.lineAt(i));
      blend.push(u);
      target.push(lerp(plane[k], under[k], u));
      // (Where it leaves the trail's lane the two must lie close: on a steep
      // hillside the trail's lane, carried out, would stand far off the land.)
      if (u > 0 && u < 1 && Math.abs(plane[k] + (this.keep[i] ?? 1) * (raw[k] - this.landUnder[i]) - raw[k]) > 3.5) return this.miss('side hill');
    }
    const free = boxBlur(limitGradeEach(target, step.map((s) => s * CUT_GRADE)), 2);
    // (Pinned to the trail's lane wherever it runs with it, and within a
    // grade just under the trail's limit of the nearest such spot either way.)
    const lo = new Array<number>(n).fill(-Infinity);
    const hi = new Array<number>(n).fill(Infinity);
    const cone = ALONG_MAX - 0.02;
    for (const dir of [1, -1]) {
      let pin = -1;
      let dist = 0;
      for (let k = dir > 0 ? 0 : n - 1; k >= 0 && k < n; k += dir) {
        if (blend[k] <= 0) [pin, dist] = [k, 0];
        else if (pin >= 0) dist += step[dir > 0 ? k - 1 : k];
        if (pin < 0) continue;
        lo[k] = Math.max(lo[k], plane[pin] - cone * dist);
        hi[k] = Math.min(hi[k], plane[pin] + cone * dist);
      }
    }
    // (Where the trail climbs at its limit, a shorter way would climb steeper.)
    for (let k = 0; k < n; k++) if (lo[k] > hi[k] + 0.05) return this.miss('too steep');
    const y = Float32Array.from(free, (v, k) => (lo[k] > hi[k] ? (lo[k] + hi[k]) / 2 : clamp(v, lo[k], hi[k])));
    // How much small relief the lane keeps: all of it on a cut, where it
    // stays within the trail's limits (as relaxAt), a little on a graded way.
    const relax: number[] = [];
    for (let k = 0; k < n; k++) {
      const j = Math.min(k + 4, n - 1);
      if (j === k) {
        relax.push(relax[k - 1] ?? 1);
        continue;
      }
      const at = (p: number, q: number): [number, number] => {
        const i = from + p;
        const px = x[p] + this.dzs[i] * q;
        const pz = z[p] - this.dxs[i] * q;
        return [y[p] + lean[p] * q, this.land(px, pz) - under[p] - landLean[p] * q];
      };
      let d = 0;
      for (let p = k; p < j; p++) d += step[p];
      let m = 1;
      let prev: [number, number] | null = null;
      for (const q of [-WAY_HALF, 0, WAY_HALF]) {
        const p0 = at(k, q);
        const p1 = at(j, q);
        m = Math.min(m, reliefFit((p1[0] - p0[0]) / d, (p1[1] - p0[1]) / d, ALONG_MAX - 0.06));
        if (prev) m = Math.min(m, reliefFit((p0[0] - prev[0]) / WAY_HALF, (p0[1] - prev[1]) / WAY_HALF, ACROSS_MAX - 0.06));
        prev = p0;
      }
      relax.push(m);
    }
    const low = relax.map((_, k) => {
      let m = 1;
      for (let q = Math.max(0, k - 8); q <= Math.min(n - 1, k + 8); q++) m = Math.min(m, relax[q]);
      return m;
    });
    const keepEven = boxBlur(low, 6);
    const keep = new Float32Array(n);
    const weight = new Float32Array(n);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    const lane = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const i = from + k;
      const u = blend[k];
      keep[k] = lerp(this.keep[i] ?? 1, Math.min(rough ? 1 : SMOOTH_KEEP, keepEven[k]), u);
      under[k] = lerp(this.landUnder[i], under[k], u);
      lane[k] = lerp(this.leanT[i] ?? 0, lean[k], u);
      landLean[k] = lerp(this.leanL[i] ?? 0, landLean[k], u);
      weight[k] = wayWeight(off[k] - this.lineAt(i), this.openShare(i));
      x0 = Math.min(x0, x[k]);
      z0 = Math.min(z0, z[k]);
      x1 = Math.max(x1, x[k]);
      z1 = Math.max(z1, z[k]);
    }
    return {
      kind, from, to, off, x, z, y,
      under: Float32Array.from(under),
      lean: lane,
      landLean: Float32Array.from(landLean),
      keep, weight, rough, mainRough: kind === 'detour' || kind === 'bypass', len, mainLen,
      box: [x0, z0, x1, z1],
    };
  }

  private addWay(w: Way): void {
    this.ways.push(w);
    for (let c = Math.floor(w.from / 100); c <= Math.floor(w.to / 100); c++) {
      let l = this.wayCells.get(c);
      if (!l) this.wayCells.set(c, (l = []));
      l.push(w);
    }
    const [x0, z0, x1, z1] = w.box;
    const R = WAY_HALF + 4;
    for (let gx = Math.floor((x0 - R) / WAY_CELL); gx <= Math.floor((x1 + R) / WAY_CELL); gx++)
      for (let gz = Math.floor((z0 - R) / WAY_CELL); gz <= Math.floor((z1 + R) / WAY_CELL); gz++) {
        const key = gridKey(gx * WAY_CELL + 1, gz * WAY_CELL + 1);
        let l = this.wayGrid.get(key);
        if (!l) this.wayGrid.set(key, (l = []));
        l.push(w);
      }
    // The forest may have grown here already: fell what stands on the way.
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    this.fell(mx, mz, Math.hypot(x1 - x0, z1 - z0) / 2 + 10, (o) => this.nearWay(o.x, o.z, o.r + 1));
  }

  // ---------------------------------------------------------------- scenery

  protected override treeClear(x: number, z: number, d: number): boolean {
    const i = this.nearestIndex(x, z);
    if (i < 0) return d < forestEdgeAt(this.base.seed, x, z);
    const hw = this.halfAt(i);
    // (Trees stay out of the gates' mouths too: populateTile and addGate fell
    // them, whichever comes first. Not here: a tree skipped here would shift
    // the tile's other draws, so its forest would depend on that order.)
    // 0..1: where the woods stand back or crowd in.
    const edge = forestEdgeAt(this.base.seed, x, z);
    const n = (edge - 10.5) / 14;
    // How far each kind keeps the trees back, eased between stretches as
    // everything else is (round 3): the corridor closes in slowly as a road
    // fades into open ground, where no corridor is cleared at all and trees
    // only keep off a drivable line (which wanders, so the clearing does too).
    const open = (4.5 + 4 * (valueNoise(x / 23, z / 23, this.base.seed + 907) * 0.5 + 0.5)) * this.lookAt(i).treeRoom;
    const clearFor = (kind: TrailKind) =>
      kind === 'singleLane' ? hw + 1.4 + n * 4 : kind === 'twoTrack' ? hw + 2.5 + n * 7 : kind === 'open' ? open : Math.max(edge, hw + 4);
    const { k, w } = this.layout.weightsAt(i);
    let reach = 0;
    for (let q = 0; q < 3; q++) if (w[q] > 0) reach += w[q] * clearFor(this.layout.slotKind(k - 1 + q));
    return d < reach;
  }

  // No tunnels, fords, arches, aqueducts, hilltop towns, ski runs, switchback
  // ladders or guard rails on a trail.
  protected override dressSlot(_k: number): void {}
  protected override dressVistas(_k: number): void {}
  protected override buildSwitchbacks(): boolean {
    return false;
  }
  /** Over open ground and in the washes, things that shape the line between
   *  gates (A3, round 2): boulders beside the line; soft bushes on and around
   *  it (driven through, with a little drag); and between two gates an island
   *  (a rock outcrop, a stand of trees or a bush patch) that splits the way, so
   *  there is more than one line to the next smoke. Never in a gate's mouth. */
  protected override placeSetPieces(piece: Piece, add: (o: Omit<EObstacle, 'owner'>) => void): void {
    const id = this.trailBiome.id;
    const rng = mulberry32((this.base.seed * 977 + piece.index * 7121) >>> 0);
    const gates = this.gatesIn(piece.a - 40, piece.b + 40);
    const inMouth = (i: number, off: number, r: number) => gates.some((g) => Math.abs(g.index - i) < 25 && Math.abs(off) < g.half + 4 + r);
    const at = (i: number, off: number) => ({ x: this.xs[i] - this.dzs[i] * off, z: this.zs[i] + this.dxs[i] * off });
    // (How much room there is off a road: open ground and washes, eased in
    // and out over the long joins as the road fades.)
    const roomy = (i: number) => (this.nearGantry(i, i) ? 0 : Math.max(this.openShare(i), this.kindAt(i) === 'wash' ? 1 : 0));
    // (Clear of the line earlier cars took, which swings 2.5 m into the corners.)
    const clear = (i: number) => Math.max(this.halfAt(i), 4.5);

    // Boulders beside the line.
    const look = this.lookAt(piece.a);
    const odds = (BOULDERS[id] ?? 0.4) * look.boulders;
    for (let i = piece.a + 6; i < piece.b; i += 16 + Math.floor(rng() * 20)) {
      const r1 = rng();
      const side = rng() < 0.5 ? -1 : 1;
      const out = rng();
      const scale = 0.6 + rng() * 1.1;
      if (r1 > odds * roomy(i)) continue;
      const r = 1.1 * scale;
      const off = side * (clear(i) + 2 + r + out * out * 24);
      if (inMouth(i, off, r)) continue;
      const { x, z } = at(i, off);
      if (this.distanceToRoad(x, z) < clear(i) + 1.5 + r || !this.freeSpot(x, z, 2.5)) continue;
      add({ x, z, r, kind: 'rock', scale, leg: 0 });
    }

    // The far side of a route gate over open ground is a little rougher
    // (round 5): a few rocks either side of the way out, flaring back from
    // the sticks, so the gap between them opens toward the way in.
    for (const g of gates) {
      if (g.warn || g.index < piece.a || g.index >= piece.b || roomy(g.index) < 0.6) continue;
      const h = mulberry32((this.base.seed * 613 + g.index * 2741) >>> 0);
      const [fx, fz] = gateFacing(this, g);
      for (let k = 0; k < FAR_ROCKS; k++) {
        const past = 5 + k * 6 + h() * 3;
        const side = k % 2 ? 1 : -1;
        const scale = 0.45 + h() * 0.45;
        const r = 1.1 * scale;
        const off = side * (g.half + 3.5 + r + past * 0.25 + h() * 2);
        const x = this.xs[g.index] + fx * past - fz * off;
        const z = this.zs[g.index] + fz * past + fx * off;
        if (this.distanceToRoad(x, z) < g.half + 3 + r || !this.freeSpot(x, z, 1.5)) continue;
        add({ x, z, r, kind: 'rock', scale, leg: 0 });
      }
    }

    // Soft bushes on and around the line, where the landscape has shrubs.
    const bushes = Math.min(0.9, (LINE_BUSHES[id] ?? 0) * look.bushes);
    if (bushes > 0)
      for (let i = piece.a + 4; i < piece.b; i += 7 + Math.floor(rng() * 12)) {
        const r1 = rng();
        // (Evenly over a wide band: bushes bunched by the line would draw it.)
        const off = (rng() * 2 - 1) * 24;
        const scale = 0.45 + rng() * 0.45;
        const bright = 0.85 + rng() * 0.3;
        const room = roomy(i);
        // (Where a road fades, shrubs creep in from its edges first.)
        if (r1 > bushes * room || inMouth(i, off, 1) || Math.abs(off) < (this.halfAt(i) + 1) * (1 - room) * 1.6) continue;
        // (Fewer right on the line the cars took: they broke them; never none.)
        if (Math.abs(off - this.lineAt(i)) < 3.5 && (r1 * 7.31) % 1 < 0.6) continue;
        const { x, z } = at(i, off);
        if (!this.freeSpot(x, z, 1.4)) continue;
        add({ x, z, r: 0.35 * scale, kind: 'tree', scale, sp: 'shrub', bright, leg: 0 });
      }

    // An island between each two route gates over open ground.
    const all = this.gates.filter((g) => !g.warn);
    for (let k = 1; k < all.length; k++) {
      const g0 = all[k - 1].index;
      const g1 = all[k].index;
      const m = Math.round((g0 + g1) / 2 + (rng() - 0.5) * (g1 - g0) * 0.3);
      const kindRoll = rng();
      const sideRoll = rng();
      const sizeRoll = rng();
      if (m < piece.a || m >= piece.b || g1 - g0 < 140 || roomy(m) < 0.9 || this.openShare(m) < 0.9) continue;
      // Where the trail bends away from the straight line between the gates,
      // the island stands between the two (go round by the trail or cut
      // past it); else beside the line, either side.
      const ax = this.xs[g0] + (this.xs[g1] - this.xs[g0]) * ((m - g0) / (g1 - g0));
      const az = this.zs[g0] + (this.zs[g1] - this.zs[g0]) * ((m - g0) / (g1 - g0));
      const chord = (ax - this.xs[m]) * -this.dzs[m] + (az - this.zs[m]) * this.dxs[m];
      let R = 3.5 + sizeRoll * 3.5;
      let off: number;
      if (Math.abs(chord) > 2 * R + 14) off = chord / 2;
      else off = (sideRoll < 0.5 ? -1 : 1) * (clear(m) + 2 + R);
      // Where another way passes (ways.ts), the island stands between it and
      // the line: the one splits from the other round it.
      const way = this.waysAt(m).find((w) => m > w.from + 20 && m < w.to - 20);
      if (way) {
        const wo = way.off[m - way.from];
        const inner = clear(m) + 1.5;
        const room = Math.abs(wo) - WAY_HALF - 1.5 - inner;
        if (room >= 6) {
          R = Math.min(R, room / 2);
          off = Math.sign(wo) * (inner + room / 2);
        }
      }
      if (inMouth(m, off, R)) continue;
      const kind = kindRoll < 0.45 ? 'rock' : kindRoll < 0.75 && (this.base.treeDensity ?? 0) > 0.05 && id !== 'desert' ? 'trees' : bushes > 0 ? 'bushes' : 'rock';
      const n = kind === 'bushes' ? 7 + Math.floor(sizeRoll * 6) : 3 + Math.floor(sizeRoll * 3);
      for (let q = 0; q < n; q++) {
        const ang = rng() * Math.PI * 2;
        const rr = Math.sqrt(rng()) * R;
        const scale = kind === 'bushes' ? 0.5 + rng() * 0.5 : 0.7 + rng() * 1;
        const bright = 0.85 + rng() * 0.3;
        const c = at(m, off);
        const x = c.x + Math.cos(ang) * rr;
        const z = c.z + Math.sin(ang) * rr;
        const r = kind === 'rock' ? 1.1 * scale : 0.35 * scale;
        // (A hard island keeps off the trail's own line.)
        if (kind !== 'bushes' && this.distanceToRoad(x, z) < clear(m) + 1.5 + r) continue;
        if (!this.freeSpot(x, z, kind === 'rock' ? 1.2 : 0.8)) continue;
        if (kind === 'rock') add({ x, z, r, kind: 'rock', scale, leg: 0 });
        else add({ x, z, r, kind: 'tree', scale: kind === 'trees' ? scale : scale * 0.9, sp: kind === 'trees' ? this.pickSpecies(rng()) : 'shrub', bright, leg: 0 });
      }
    }

    // Low rocks strewn along a rough way, or over the stony line beside a
    // detour (ways.ts): climbed over, slowly.
    const rough = new Set<Way>();
    for (let c = Math.floor(piece.a / 100); c <= Math.floor(piece.b / 100); c++) for (const w of this.wayCells.get(c) ?? NO_WAYS) if (w.rough || w.mainRough) rough.add(w);
    for (const w of rough) {
      const h = mulberry32((Math.imul(this.base.seed | 0, 337) ^ Math.imul(w.from, 2711)) >>> 0);
      for (let i = w.from + 10; i < w.to - 10; i += 8 + Math.floor(h() * 12)) {
        const across = (h() * 2 - 1) * ((w.rough ? WAY_HALF : STONY_HALF) - 0.6);
        const scale = 0.28 + h() * 0.18;
        const odds = h();
        if (i < piece.a || i >= piece.b || odds > 0.4 || (w.rough ? w.weight[i - w.from] : stonyAt(w, i)) < 0.9) continue;
        const { x, z } = at(i, (w.rough ? w.off[i - w.from] : this.lineAt(i)) + across);
        if (!this.freeSpot(x, z, 1.2)) continue;
        add({ x, z, r: 1.1 * scale, kind: 'rock', scale, leg: 0 });
      }
    }
  }
  // Nor chevrons, straw bales, spectators, tape or start boards.
  protected override softScrub = false;

  /** Bushes are soft: the buggy pushes through them (Obstacle.soft). */
  override addObstacle(o: EObstacle): void {
    if (o.kind === 'tree' && o.sp === 'shrub') o.soft = SHRUB;
    // Cacti fall over when the buggy hits them (cactus.ts, through knock.ts).
    if (o.kind === 'tree' && o.sp === 'cactus') o.knock = true;
    // Low rocks are climbed over, slowly (rocks.ts); boulders stay solid.
    markClimbable(o);
    super.addObstacle(o);
  }

  /** Off the trail the land runs out gently: no ditch, and no bank right at
   *  the edge to trip a car that leaves the trail. */
  protected override runout(_i: number): number {
    return RUNOUT;
  }

  protected override get rallyDressing(): boolean {
    return false;
  }

  /** No shelf roads on a trail (round 6): cut beside a narrow trail, a
   *  shelf's face and drop stood as walls tens of metres high a few metres
   *  from the line. The trail leans with the hillside instead (computeBank),
   *  and its ground meets the land by a bank (groundNear). */
  protected override shelfGate(_i: number): number {
    return 0;
  }

  /** How much of sample i is open ground (0..1, eased between stretches over
   *  150-400 m, as the clarity and the width are: every sign of a road fades
   *  with it). Never at the gantries. */
  openShare(i: number): number {
    i = Math.max(0, i);
    const cache = (this.opens ??= []);
    let o = cache[i];
    if (o === undefined) o = cache[i] = this.layout.openAt(i) * (1 - this.gantryNear(i));
    return o;
  }
  private opens?: number[];
}
