// Trail mode: the contract every trail module is built against.
//
// Trail is an off-road buggy mode beside the rally (docs/trail-mode-plan.md).
// Its route is a road built by EndlessTrack (endless.ts), extended by
// TrailTrack, so everything that works on a Track (car, camera, timing,
// ghosts, pace notes) works on a trail. This file holds only types and fixed
// constants, so modules on either side can be written apart from each other.
//
// Hooks in the shared code that trail plugs into (all do nothing for rally):
//   endless.ts      EndlessConfig.plan; every EndlessTrack member is protected,
//                   so TrailTrack overrides halfAt, drySurfaceAt,
//                   physicsHeightAt, dressSlot, dressVistas, buildSwitchbacks,
//                   placeSetPieces, placeLandmarks...
//   endlessMesh.ts  EndlessView.tintRoad / dressPiece / dressTile
//   vehicle.ts      params bumpStop, bumpStopK, bumpStopRebound, bumpStopProg, airPitch
//   knock.ts        registerKnockKind (smoke sticks)
//   menuScene.ts    MenuBackdrop.setScenes(scenes, dresser)
//   biomes.ts       pickByEra (seed -> biome draw, with TRAIL_SALT)
//   settings.ts     menuMode, trailBuggyColor

import type { MudLand } from '../mud';
import type * as THREE from 'three';
import type { EraEntrant } from '../biomes';
import type { Season, Surface } from '../biomes';
import type { WheelState } from '../vehicle';
import type { TimeOfDay, Weather } from '../weather';

// ---------------------------------------------------------------- seeds and storage

/** Salt of the trail biome draw (`pickByEra`). Never change it: every trail seed would move. */
export const TRAIL_SALT = 0x3c6ef372;
/** Salt mixed into a trail seed before anything else is rolled, so trail seed N
 *  and rally seed N are unrelated. Never change it. */
export const TRAIL_SEED_SALT = 0x510e527f;
/** Prefix of every localStorage key trail writes (records, ghosts, saved trails). */
export const TRAIL_STORE = 'trail:';

// ---------------------------------------------------------------- biomes

/** How often each trail kind comes up (relative weights). */
export type KindMix = Partial<Record<TrailKind, number>>;

/** Per km, on average (see the plan, 2.3). */
export interface JumpMix {
  whoops: number;
  kickers: number;
  /** Big jumps per km (1 every 1.5-3 km: 0.33-0.67). */
  bigJumps: number;
  washboard: number;
  rocks: number;
  drops: number;
}

/** A trail landscape. Append-only list (trail/biomes.ts): a new one gets `era`
 *  one above the newest, so every older trail seed keeps its biome and route. */
export interface TrailBiome extends EraEntrant {
  /** The rally biome lending palette, sky, trees, weather and grip (biomes.ts id). */
  base: string;
  /** Season the base biome is dressed for. */
  season: Season;
  name: string;
  /** Twistiness and elevation levels (1..5) a trail here is built to; each seed varies them by up to one. */
  twist: number;
  hills: number;
  kinds: KindMix;
  jumps: JumpMix;
  /** The land a trail here crosses: its climbing plus falling (metres per km,
   *  what the land's long swells are fitted to) and the steepest grade the
   *  trail takes over it (the buggy climbs loose 40%). */
  relief: { climb: number; grade: number };
  /** Smoke colours: left stick, right stick, warning stick. */
  smoke: [number, number, number];
  /** Smoke colour of the finish gate: one that none of `smoke` uses. */
  finishSmoke: number;
  /** Surfaces of the trail kinds, where they differ from the base biome's road. */
  surfaces?: Partial<Record<TrailKind, Surface>>;
  /** Pools of mud and bogs (mud.ts): per km when soaked; unset: none. */
  mud?: MudLand;
}

// ---------------------------------------------------------------- the route

/** What a stretch of trail is (the plan, 2.2). */
export type TrailKind = 'dirtRoad' | 'twoTrack' | 'singleLane' | 'open' | 'wash';

/** Something laid over the trail at a place. */
export type TrailFeatureKind = 'whoops' | 'washboard' | 'kicker' | 'bigJump' | 'rocks' | 'drop' | 'neck';

export interface TrailFeature {
  kind: TrailFeatureKind;
  /** Centreline samples [from, to) it covers (1 m apart). */
  from: number;
  to: number;
  /** Size: bump or jump height, drop depth (m). */
  size: number;
  /** Whoops / washboard: distance between bumps (m). */
  spacing?: number;
}

/** The trail at one centreline sample. */
export interface TrailSample {
  kind: TrailKind;
  /** Half width of the trail (m): ~1.3 (single lane) .. ~20 (wash). */
  half: number;
  /** 0 = invisible (open ground) .. 1 = a clear road. */
  clarity: number;
  /** Sideways offset of the racing line earlier cars wore (m, + left). */
  line: number;
}

/** A pair of smoke sticks the car must pass between. */
export interface Gate {
  /** Centreline sample it stands at. */
  index: number;
  /** Half the distance between the sticks (m). */
  half: number;
  /** Warning gate before a hazard (orange smoke), else a route gate. */
  warn: boolean;
  /** Which way the gate faces (unit, on the ground), when not along the
   *  centreline at `index`: the way the line players take runs through it.
   *  Its sticks stand square to this; through is along it. */
  fx?: number;
  fz?: number;
}

// ---------------------------------------------------------------- stages

/** A trail stage: like a rally TrackSpec, much smaller. Any seed is a stage. */
export interface TrailSpec {
  id: string;
  name: string;
  /** Trail biome id. */
  biome: string;
  seed: number;
  /** Length in km (0 = endless). */
  lengthKm: number;
  /** Trail biomes the seed could roll when it was made (see pickByEra). */
  era: number;
  /** What the trail is about (trail/style.ts); absent: rolled from the seed. */
  style?: TrailStyle;
  /** The TRAIL BUILDER's choices (trail/build.ts); absent: all AUTO / NORMAL,
   *  which builds exactly the trail the seed gives without them. */
  build?: TrailBuild;
}

/** A step either way from normal (absent: normal). */
export type TrailStep = -1 | 1;

/** What the TRAIL BUILDER can choose beyond seed, landscape and length. Every
 *  field is optional: absent is AUTO (or NORMAL), so an old spec, saved trail
 *  or share code builds the same trail as before (trail/build.ts). */
export interface TrailBuild {
  /** The style changes every this many km, turn by turn (terrain, speed,
   *  mixed) from the one the seed rolls (no `style` then). */
  sectionKm?: number;
  /** Fewer (-1) or more (1) route gates. */
  gates?: TrailStep;
  /** Tighter (-1) or wider (1) gates. */
  width?: TrailStep;
  /** Less (-1) or more (1) of the trail is a road or track (else open ground). */
  road?: TrailStep;
  /** Fewer (-1) or more (1) jumps, kickers and whoops. */
  jumps?: TrailStep;
  /** Gentler (-1) or steeper (1) ground. */
  hills?: TrailStep;
  /** Conditions; absent: as the game's TIME OF DAY / WEATHER, and the landscape's season. */
  time?: TimeOfDay;
  weather?: Weather;
  season?: Season;
  /** The weather moves on along the trail (every 2 km). */
  changing?: boolean;
}

/** What a trail is about: a slow, technical terrain challenge, a fast run
 *  over bumps and jumps, or some of both. */
export type TrailStyle = 'terrain' | 'speed' | 'mixed';

// ---------------------------------------------------------------- vehicles

/** A trail vehicle's paint: the one colour input of its model, which derives the
 *  darker shades itself (trail/liveries.ts). */
export interface BuggyColors {
  /** The shell. */
  body: number;
  /** Fibreglass nose and fenders. */
  accent: number;
  /** Racing stripe, springs, pennant. */
  stripe: number;
  /** Steel wheels. */
  wheel: number;
  /** Bumpers, cage and suspension arms. */
  cage: number;
  /** Number plates on the doors and roof (default off-white). */
  plate?: number;
  /** Decals baked over the paint (trail/liveryArt.ts); none if absent. */
  art?: LiveryArt;
  /** How the paint shines (default gloss). */
  finish?: 'gloss' | 'matt' | 'metal';
}

/** The decal themes a livery can wear (trail/liveryArt.ts). */
export type LiveryArt = 'hockey' | 'wave' | 'checker' | 'flames' | 'bolt' | 'camo' | 'faded' | 'pinstripe' | 'raid' | 'scallops';

/** What the game needs of a trail vehicle model (CarModel has the same shape). */
export interface VehicleModel {
  root: THREE.Group;
  update(car: { p: THREE.Vector3; q: THREE.Quaternion }, wheels?: WheelState[]): void;
  updateRigid(p: THREE.Vector3, q: THREE.Quaternion, spin: number): void;
  setLamps(headL: boolean, headR: boolean, tailL: boolean, tailR: boolean): void;
}
