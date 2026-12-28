// The garage: eight rally cars with the proportions and faces of the classic
// late-90s / 80s rally machines, under original names, liveries and sponsors.
// A spec is pure data. Physics is identical for all cars today; `tuning` is
// where a car will get its own handling later.
//
// Coordinates are metres in car space: +z forward, +y up, +x left, origin at
// the centre of mass (ground is about y = -0.58). All cars share the physics
// wheelbase (axles at z = +1.27 and -1.25).

import type { VehicleParams } from '../vehicle';

/** Body section, tail to nose: z, shoulder height, centreline height, half-width, sill height. */
export type ProfileKey = [z: number, belt: number, deck: number, halfW: number, sill: number];
export type P2 = [number, number];

export interface Greenhouse {
  /** Side silhouette from the base of the rear window to the base of the windscreen: [z, y]. */
  line: P2[];
  roofHalfW: number;
  /** Side window openings [rear z, front z]; the gaps between them are pillars. */
  windows: P2[];
  /** Rear window [lower z, upper z]. */
  backlight: P2;
  /** Windscreen [upper z, base z]. */
  screen: P2;
}

export interface CarColors {
  body: number;
  second: number;
  third: number;
  roof: number;
  wheel: number;
  flap: number;
  /** Rear bumper, where it differs from the body. */
  rearBumper?: number;
}

export type LiveryStyle = 'ribbons' | 'shards' | 'swoosh' | 'split' | 'slash' | 'twinStripe' | 'arrow' | 'wave' | 'heritage' | 'mono';
export type WingStyle = 'tall' | 'focus' | 'hatch' | 'ducktail' | 'giant' | 'double' | 'none';
export type RimStyle = 'rally' | 'six' | 'five' | 'steel' | 'mesh' | 'ten' | 'twinFive';

export type EnginePlace = 'front' | 'mid' | 'rear';

/** Lamps and openings are polygons, so each car gets its own face. */
export interface Face {
  /** Headlamp outline in front view (left-hand lamp, x > 0): [x, y]. */
  head: P2[][];
  /** Reflector bowls inside the headlamps: [x, y, radius]. */
  bowls: [number, number, number][];
  /** The part of the headlamp that wraps onto the front wing: [distance from nose, y]. */
  headSide: P2[];
  /** Openings in the nose (drawn as dark mesh): full outlines in [x, y]. */
  grille: P2[][];
  /** Round fog lamps: [x, y, radius]. */
  fogs: [number, number, number][];
  /** Tail lamp outline in rear view (x > 0): [x, y]. */
  tail: P2[];
  /** Tail lamp wrap onto the rear quarter: [distance from tail, y]. */
  tailSide: P2[];
}

export interface CarSpec {
  id: string;
  name: string;
  blurb: string;
  /** No front driveline under the floor. */
  rearDrive?: boolean;
  /** Where the engine sits (front if unset): what knocks hurt it, and where it smokes from. */
  engine?: EnginePlace;
  number: number;
  driver: string;
  codriver: string;
  sponsor: string;
  sponsor2: string;
  colors: CarColors;
  livery: LiveryStyle;
  profile: ProfileKey[];
  cabin: Greenhouse;
  face: Face;
  /** Extra width over the wheels, and whether the arches are squared-off add-ons. */
  flare: number;
  boxFlares?: boolean;
  wing: WingStyle;
  rim: RimStyle;
  /** Height of the top edge of the front and rear bumpers. */
  bumperF: number;
  bumperR: number;
  /** Plate height on the nose and tail. */
  plateF: number;
  plateR: number;
  bonnetScoop?: 'big' | 'twin';
  bonnetVents?: [number, number][]; // [z, x] of a vent pair
  roofScoop?: boolean;
  lampPod?: boolean;
  sideIntake?: boolean;
  bonnetPins?: boolean;
  deckLouvres?: boolean;
  /** Rally-raid fittings. */
  archR?: number;
  tyre?: number;
  cladding?: boolean;
  roofRack?: boolean;
  /** Four round lamps standing on the leading edge of the bonnet. */
  bonnetLamps?: boolean;
  /** How far the panels drop just inboard of the shoulder (0 level, default 0.6): low values lift the wings. */
  crown?: number;
  /** Rear wings that stand up from the deck to carry the spoiler: how high, and between which z they climb. */
  haunch?: { h: number; from: number; full: number };
  /** Height the side stripes climb to at the tail, to run round the spoiler's edge. */
  stripeTail?: number;
  /** One lamp strip round the tail: its bottom and top, and how far it runs up each side. */
  tailBand?: { y0: number; y1: number; reach: number };
  /** Height of the humps along the tops of the front wings. */
  frontWings?: number;
  /** Modelled oval headlamps lying back on the front wings, at [x, z]. They replace face.head. */
  headPods?: [number, number];
  /** A body sculpted on its own (hayate.ts) instead of the shared loft. Its
   *  profile and cabin then only describe it to the underside, crew and cage,
   *  and are taken as written. */
  coach?: 'hayate';
  /** Raises the whole body over the wheels. */
  lift?: number;
  /** Sets each wheel further out, under a wider body. */
  track?: number;
  /** Shape of the glasshouse sides: how late they lean in, and how far they swell. */
  tumble?: number;
  glassBulge?: number;
  /** Future per-car handling, merged over the default vehicle parameters. Empty for now. */
  tuning: Partial<VehicleParams>;
}

const circle = (x: number, y: number, r: number, n = 14): P2[] => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * Math.PI * 2) * r, y + Math.sin((i / n) * Math.PI * 2) * r]);
const ellipse = (x: number, y: number, rx: number, ry: number, n = 14): P2[] => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * Math.PI * 2) * rx, y + Math.sin((i / n) * Math.PI * 2) * ry]);
const box = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

const DESIGNS: CarSpec[] = [
  {
    id: 'kestrel',
    name: 'KESTREL GT4',
    blurb: '90s turbo sedan · AWD',
    number: 4,
    driver: 'K. AALTO',
    codriver: 'J. NIEMI',
    sponsor: 'NORDOL',
    sponsor2: 'KORA TIRES',
    colors: { body: 0x1d3f9e, second: 0xf2c21a, third: 0xf4f2ea, roof: 0x1d3f9e, wheel: 0xd9ac3c, flap: 0x1d3f9e },
    livery: 'swoosh',
    profile: [
      [-2.15, 0.27, 0.29, 0.74, -0.22],
      [-2.08, 0.31, 0.34, 0.82, -0.27],
      [-1.75, 0.32, 0.345, 0.855, -0.31],
      [-1.25, 0.3, 0.32, 0.865, -0.31],
      [-0.4, 0.26, 0.26, 0.855, -0.31],
      [0.6, 0.255, 0.26, 0.855, -0.31],
      [1.0, 0.255, 0.27, 0.86, -0.31],
      [1.5, 0.21, 0.205, 0.855, -0.31],
      [1.9, 0.13, 0.125, 0.825, -0.3],
      [2.08, 0.06, 0.06, 0.77, -0.28],
      [2.17, 0.01, 0.02, 0.66, -0.25],
    ],
    cabin: {
      line: [[-1.46, 0.31], [-0.98, 0.68], [-0.72, 0.8], [-0.3, 0.845], [0.08, 0.825], [0.28, 0.76], [0.98, 0.265]],
      roofHalfW: 0.62,
      windows: [[-1.0, -0.84], [-0.8, -0.3], [-0.22, 0.9]],
      backlight: [-1.4, -0.86],
      screen: [0.2, 0.98],
    },
    face: {
      head: [[[0.28, -0.045], [0.35, 0.035], [0.67, 0.055], [0.74, 0.01], [0.66, -0.08], [0.35, -0.09]]],
      bowls: [[0.43, -0.028, 0.052], [0.59, -0.016, 0.058]],
      headSide: [[0.04, 0.03], [0.26, 0.055], [0.14, -0.04], [0.04, -0.07]],
      grille: [box(-0.25, -0.07, 0.25, -0.01), [[-0.4, -0.13], [0.4, -0.13], [0.33, -0.27], [-0.33, -0.27]]],
      fogs: [[0.56, -0.185, 0.075]],
      tail: [[0.34, 0.11], [0.72, 0.12], [0.73, 0.24], [0.34, 0.23]],
      tailSide: [[0.0, 0.12], [0.22, 0.17], [0.2, 0.24], [0.0, 0.24]],
    },
    flare: 0.04,
    wing: 'tall',
    rim: 'six',
    bumperF: -0.095,
    bumperR: 0.02,
    plateF: -0.13,
    plateR: -0.08,
    bonnetScoop: 'big',
    bonnetVents: [[1.62, 0.36]],
    roofScoop: true,
    tuning: {},
  },
  {
    id: 'vela',
    name: 'VELA WR',
    blurb: 'new-edge world rally hatch · AWD',
    number: 7,
    driver: 'M. DUVAL',
    codriver: 'P. ROUX',
    sponsor: 'VELTEX',
    sponsor2: 'LUMA',
    colors: { body: 0xeef0f2, second: 0x15327e, third: 0xd62a28, roof: 0x15327e, wheel: 0xd0d3d8, flap: 0x15327e },
    livery: 'wave',
    profile: [
      [-1.97, 0.22, 0.24, 0.76, -0.22],
      [-1.9, 0.28, 0.31, 0.84, -0.28],
      [-1.6, 0.34, 0.34, 0.875, -0.31],
      [-0.8, 0.3, 0.3, 0.87, -0.31],
      [0.2, 0.26, 0.26, 0.865, -0.31],
      [1.1, 0.25, 0.27, 0.87, -0.31],
      [1.55, 0.19, 0.18, 0.865, -0.31],
      [1.9, 0.09, 0.085, 0.82, -0.3],
      [2.04, 0.02, 0.025, 0.75, -0.28],
      [2.12, -0.045, -0.03, 0.62, -0.25],
    ],
    cabin: {
      line: [[-1.93, 0.29], [-1.7, 0.62], [-1.42, 0.82], [-0.9, 0.88], [-0.25, 0.885], [0.08, 0.84], [0.34, 0.73], [1.16, 0.265]],
      roofHalfW: 0.62,
      windows: [[-1.42, -1.02], [-0.96, -0.36], [-0.28, 1.08]],
      backlight: [-1.82, -1.45],
      screen: [0.14, 1.16],
    },
    face: {
      head: [[[0.27, -0.035], [0.42, 0.045], [0.7, 0.1], [0.75, 0.035], [0.66, -0.065], [0.38, -0.085]]],
      bowls: [[0.45, -0.025, 0.048], [0.62, 0.015, 0.06]],
      headSide: [[0.06, 0.04], [0.42, 0.13], [0.2, -0.01], [0.08, -0.06]],
      grille: [[[-0.2, -0.065], [0.2, -0.065], [0.16, -0.025], [-0.16, -0.025]], [[-0.47, -0.115], [0.47, -0.115], [0.38, -0.28], [-0.38, -0.28]], [[0.5, -0.14], [0.68, -0.13], [0.66, -0.25], [0.52, -0.26]], [[-0.5, -0.14], [-0.68, -0.13], [-0.66, -0.25], [-0.52, -0.26]]],
      fogs: [[0.59, -0.19, 0.055]],
      tail: [[0.6, 0.27], [0.78, 0.25], [0.66, 0.55], [0.57, 0.53]],
      tailSide: [[0.04, 0.24], [0.2, 0.3], [0.36, 0.52], [0.24, 0.53], [0.06, 0.32]],
    },
    flare: 0.065,
    wing: 'focus',
    rim: 'ten',
    bumperF: -0.1,
    bumperR: 0.02,
    plateF: -0.12,
    plateR: 0.1,
    bonnetVents: [[1.38, 0.4]],
    roofScoop: true,
    tuning: {},
  },
  {
    id: 'solent',
    name: 'SOLENT WR',
    blurb: 'rounded world rally hatch · AWD',
    number: 3,
    driver: 'C. MARIN',
    codriver: 'D. PONS',
    sponsor: 'SUNDA',
    sponsor2: 'KORA TIRES',
    colors: { body: 0xeef0ea, second: 0xe86a12, third: 0x161a20, roof: 0xeef0ea, wheel: 0xdadde0, flap: 0xe86a12 },
    livery: 'shards',
    profile: [
      [-1.92, 0.24, 0.26, 0.75, -0.22],
      [-1.84, 0.3, 0.32, 0.83, -0.28],
      [-1.4, 0.31, 0.31, 0.86, -0.31],
      [-0.5, 0.27, 0.27, 0.845, -0.31],
      [0.4, 0.255, 0.255, 0.84, -0.31],
      [1.1, 0.25, 0.27, 0.855, -0.31],
      [1.6, 0.18, 0.18, 0.845, -0.31],
      [1.92, 0.08, 0.085, 0.8, -0.29],
      [2.08, -0.02, -0.01, 0.66, -0.25],
    ],
    cabin: {
      line: [[-1.85, 0.31], [-1.66, 0.66], [-1.4, 0.82], [-0.8, 0.865], [-0.2, 0.87], [0.12, 0.825], [0.34, 0.72], [1.05, 0.26]],
      roofHalfW: 0.62,
      windows: [[-1.38, -1.02], [-0.94, -0.4], [-0.32, 0.98]],
      backlight: [-1.78, -1.42],
      screen: [0.16, 1.05],
    },
    face: {
      head: [ellipse(0.575, -0.005, 0.13, 0.068), ellipse(0.36, -0.04, 0.08, 0.05)],
      bowls: [[0.575, -0.005, 0.055], [0.36, -0.04, 0.04]],
      headSide: [[0.08, 0.04], [0.3, 0.09], [0.2, -0.03]],
      grille: [box(-0.22, -0.035, 0.22, 0.02), [[-0.5, -0.13], [0.5, -0.13], [0.4, -0.28], [-0.4, -0.28]]],
      fogs: [[0.63, -0.18, 0.07]],
      tail: [[0.58, 0.06], [0.76, 0.09], [0.73, 0.37], [0.6, 0.36]],
      tailSide: [[0.0, 0.07], [0.14, 0.1], [0.2, 0.36], [0.04, 0.36]],
    },
    flare: 0.065,
    wing: 'hatch',
    rim: 'ten',
    bumperF: -0.1,
    bumperR: 0.02,
    plateF: -0.12,
    plateR: 0.12,
    bonnetVents: [[1.5, 0.34]],
    roofScoop: true,
    tuning: {},
  },
  {
    id: 'montara',
    name: 'MONTARA 1800',
    blurb: '70s classic coupe · RWD',
    rearDrive: true,
    number: 12,
    driver: 'R. HOLM',
    codriver: 'B. LUND',
    sponsor: 'BRAMBLE',
    sponsor2: 'KORA TIRES',
    colors: { body: 0xf0ede2, second: 0x1d3c8c, third: 0xc8242a, roof: 0xf0ede2, wheel: 0xd9d9d6, flap: 0xc8242a },
    livery: 'twinStripe',
    profile: [
      [-2.02, 0.23, 0.24, 0.74, -0.25],
      [-1.94, 0.25, 0.27, 0.775, -0.29],
      [-1.3, 0.25, 0.265, 0.785, -0.31],
      [-0.2, 0.235, 0.24, 0.775, -0.31],
      [0.85, 0.235, 0.24, 0.775, -0.31],
      [1.5, 0.21, 0.215, 0.775, -0.31],
      [1.97, 0.17, 0.175, 0.765, -0.3],
      [2.04, 0.13, 0.14, 0.75, -0.26],
    ],
    cabin: {
      line: [[-1.32, 0.26], [-0.9, 0.67], [-0.7, 0.79], [-0.25, 0.825], [0.2, 0.81], [0.34, 0.74], [0.82, 0.245]],
      roofHalfW: 0.6,
      windows: [[-1.0, -0.4], [-0.32, 0.76]],
      backlight: [-1.27, -0.82],
      screen: [0.3, 0.82],
    },
    face: {
      head: [circle(0.555, 0.03, 0.105), circle(0.33, 0.03, 0.08)],
      bowls: [[0.555, 0.03, 0.08], [0.33, 0.03, 0.06]],
      headSide: [],
      grille: [box(-0.68, -0.09, 0.68, 0.135), box(-0.4, -0.27, 0.4, -0.19)],
      fogs: [],
      tail: box(0.38, -0.02, 0.72, 0.13),
      tailSide: [[0.0, -0.02], [0.07, -0.02], [0.07, 0.13], [0.0, 0.13]],
    },
    flare: 0.11,
    boxFlares: true,
    wing: 'ducktail',
    rim: 'steel',
    bumperF: -0.12,
    bumperR: -0.08,
    plateF: -0.155,
    plateR: -0.04,
    lampPod: true,
    bonnetPins: true,
    tuning: {},
  },
  {
    id: 'corvo',
    name: 'CORVO 4WD',
    blurb: 'boxy turbo hatch · AWD',
    number: 5,
    driver: 'F. RINALDI',
    codriver: 'A. COSTA',
    sponsor: 'VERTA',
    sponsor2: 'LUMA',
    colors: { body: 0xf0efe8, second: 0x0f7f7a, third: 0xe8701a, roof: 0xf0efe8, wheel: 0xe4e4e0, flap: 0x0f7f7a },
    livery: 'ribbons',
    profile: [
      [-1.92, 0.27, 0.29, 0.76, -0.23],
      [-1.84, 0.3, 0.32, 0.815, -0.29],
      [-1.2, 0.29, 0.29, 0.825, -0.31],
      [0.0, 0.26, 0.26, 0.81, -0.31],
      [0.9, 0.255, 0.265, 0.825, -0.31],
      [1.5, 0.22, 0.23, 0.825, -0.31],
      [1.96, 0.17, 0.18, 0.81, -0.3],
      [2.04, 0.13, 0.14, 0.785, -0.26],
    ],
    cabin: {
      line: [[-1.83, 0.31], [-1.6, 0.63], [-1.38, 0.8], [-0.8, 0.845], [-0.1, 0.85], [0.26, 0.82], [0.42, 0.73], [0.96, 0.265]],
      roofHalfW: 0.62,
      windows: [[-1.3, -1.04], [-0.96, -0.36], [-0.28, 0.9]],
      backlight: [-1.76, -1.4],
      screen: [0.34, 0.96],
    },
    face: {
      head: [box(0.52, 0.0, 0.72, 0.11), box(0.31, 0.005, 0.49, 0.105)],
      bowls: [[0.62, 0.055, 0.052], [0.4, 0.055, 0.046]],
      headSide: [[0.01, 0.0], [0.1, 0.0], [0.1, 0.11], [0.01, 0.11]],
      grille: [box(-0.27, -0.005, 0.27, 0.11), box(-0.62, -0.27, 0.62, -0.12)],
      fogs: [],
      tail: box(0.46, 0.08, 0.73, 0.26),
      tailSide: [[0.0, 0.08], [0.08, 0.08], [0.08, 0.26], [0.0, 0.26]],
    },
    flare: 0.1,
    boxFlares: true,
    wing: 'hatch',
    rim: 'mesh',
    bumperF: -0.055,
    bumperR: 0.02,
    plateF: -0.08,
    plateR: -0.03,
    bonnetVents: [[1.4, 0.4]],
    roofScoop: true,
    tuning: {},
  },
  {
    id: 'arden',
    name: 'ARDEN TC',
    blurb: 'late-90s homologation sedan · AWD',
    number: 9,
    driver: 'E. MORVAN',
    codriver: 'T. GALE',
    sponsor: 'KITE',
    sponsor2: 'ZEPHYR',
    colors: { body: 0xc3161e, second: 0xf4f2ee, third: 0x15151a, roof: 0xc3161e, wheel: 0xeeeeec, flap: 0xc3161e, rearBumper: 0xd6d8dc },
    livery: 'split',
    profile: [
      [-2.16, 0.27, 0.29, 0.75, -0.22],
      [-2.09, 0.32, 0.345, 0.83, -0.27],
      [-1.6, 0.32, 0.34, 0.86, -0.31],
      [-0.5, 0.27, 0.27, 0.855, -0.31],
      [0.5, 0.265, 0.265, 0.855, -0.31],
      [1.0, 0.27, 0.285, 0.865, -0.31],
      [1.55, 0.225, 0.22, 0.86, -0.31],
      [1.98, 0.14, 0.14, 0.835, -0.3],
      [2.13, 0.085, 0.09, 0.775, -0.28],
      [2.19, 0.05, 0.055, 0.68, -0.25],
    ],
    cabin: {
      line: [[-1.48, 0.315], [-0.98, 0.7], [-0.74, 0.81], [-0.32, 0.85], [0.1, 0.835], [0.3, 0.77], [0.98, 0.275]],
      roofHalfW: 0.63,
      windows: [[-1.04, -0.86], [-0.82, -0.3], [-0.22, 0.9]],
      backlight: [-1.42, -0.86],
      screen: [0.22, 0.98],
    },
    face: {
      head: [[[0.34, -0.03], [0.36, 0.04], [0.68, 0.06], [0.71, 0.01], [0.66, -0.04]]],
      bowls: [[0.45, 0.008, 0.033], [0.59, 0.015, 0.04]],
      headSide: [[0.03, 0.055], [0.2, 0.09], [0.14, 0.0], [0.03, -0.03]],
      grille: [[[-0.28, -0.04], [0.28, -0.04], [0.3, 0.03], [-0.3, 0.03]], [[-0.58, -0.11], [0.58, -0.11], [0.5, -0.27], [-0.5, -0.27]]],
      fogs: [[0.67, -0.17, 0.06]],
      tail: [[0.3, 0.13], [0.75, 0.14], [0.74, 0.27], [0.3, 0.25]],
      tailSide: [[0.0, 0.14], [0.2, 0.18], [0.17, 0.27], [0.0, 0.27]],
    },
    flare: 0.06,
    wing: 'double',
    rim: 'twinFive',
    bumperF: -0.055,
    bumperR: 0.02,
    plateF: -0.085,
    plateR: -0.08,
    bonnetScoop: 'twin',
    bonnetVents: [[1.55, 0.42], [1.28, 0.24]],
    roofScoop: true,
    tuning: {},
  },
  {
    id: 'harmattan',
    name: 'HARMATTAN RS',
    blurb: 'rear-engined rally-raid coupe · AWD',
    engine: 'rear',
    number: 11,
    driver: 'N. BERGER',
    codriver: 'I. SAADI',
    sponsor: 'ERG',
    sponsor2: 'KORA TIRES',
    colors: { body: 0xf1eee4, second: 0xd22b28, third: 0x1c2a6e, roof: 0xf1eee4, wheel: 0xf2f0ea, flap: 0xf1eee4 },
    livery: 'heritage',
    profile: [
      [-2.1, 0.2, 0.15, 0.66, -0.17],
      [-2.06, 0.25, 0.155, 0.755, -0.2],
      [-1.98, 0.28, 0.14, 0.822, -0.23],
      [-1.85, 0.3, 0.155, 0.862, -0.24],
      [-1.65, 0.32, 0.215, 0.875, -0.25],
      [-1.2, 0.33, 0.29, 0.885, -0.25],
      [-0.5, 0.27, 0.27, 0.83, -0.25],
      [0.4, 0.25, 0.25, 0.82, -0.25],
      [1.0, 0.26, 0.2, 0.845, -0.25],
      [1.5, 0.22, 0.12, 0.85, -0.25],
      [1.85, 0.14, 0.05, 0.825, -0.24],
      [2.02, 0.05, -0.01, 0.77, -0.22],
      [2.1, -0.04, -0.07, 0.67, -0.2],
    ],
    cabin: {
      line: [[-1.52, 0.31], [-1.18, 0.56], [-0.78, 0.755], [-0.32, 0.845], [0.08, 0.85], [0.38, 0.765], [0.68, 0.54], [0.96, 0.25]],
      roofHalfW: 0.6,
      windows: [[-0.92, -0.52], [-0.44, 0.86]],
      backlight: [-1.34, -0.66],
      screen: [0.18, 0.96],
    },
    face: {
      head: [],
      bowls: [],
      headSide: [],
      grille: [box(-0.3, -0.2, 0.3, -0.1), [[0.42, -0.11], [0.62, -0.1], [0.6, -0.2], [0.44, -0.21]], [[-0.42, -0.11], [-0.62, -0.1], [-0.6, -0.2], [-0.44, -0.21]]],
      fogs: [],
      tail: [],
      tailSide: [],
    },
    flare: 0.125,
    wing: 'none',
    rim: 'rally',
    bumperF: -0.08,
    bumperR: 0.02,
    plateF: -0.135,
    plateR: -0.11,
    bonnetVents: [[1.35, 0.17]],
    archR: 0.45,
    tyre: 1.1,
    lift: 0.05,
    haunch: { h: 0.145, from: -0.7, full: -1.8 },
    stripeTail: 0.385,
    tailBand: { y0: 0.175, y1: 0.235, reach: 0.34 },
    frontWings: 0.065,
    headPods: [0.66, 1.83],
    track: 0.05,
    tumble: 1.7,
    glassBulge: 0.032,
    cladding: true,
    roofRack: true,
    bonnetLamps: true,
    crown: 0.04,
    tuning: {},
  },
  {
    id: 'hayate',
    name: 'HAYATE RS',
    blurb: 'mid-engine restomod coupe · RWD',
    coach: 'hayate',
    rearDrive: true,
    engine: 'mid',
    number: 27,
    driver: 'Y. KONDO',
    codriver: 'S. LARSEN',
    sponsor: 'ZEPHYR',
    sponsor2: 'LUMA',
    colors: { body: 0xa4abb6, second: 0xa4abb6, third: 0x0b0c10, roof: 0x14161d, wheel: 0x565b66, flap: 0x0b0c10 },
    livery: 'mono',
    profile: [
      [-2.17, 0.36, 0.26, 0.86, -0.27],
      [-1.55, 0.33, 0.29, 0.95, -0.37],
      [-0.6, 0.29, 0.29, 0.87, -0.37],
      [0.3, 0.25, 0.25, 0.86, -0.37],
      [1.02, 0.23, 0.22, 0.91, -0.37],
      [1.55, 0.18, 0.135, 0.91, -0.37],
      [2.06, -0.04, -0.045, 0.74, -0.34],
    ],
    cabin: {
      line: [[-1.5, 0.3], [-1.0, 0.5], [-0.5, 0.63], [-0.1, 0.66], [0.3, 0.61], [0.7, 0.45], [1.02, 0.23]],
      roofHalfW: 0.51,
      windows: [[-1.08, -0.6], [-0.44, 0.82]],
      backlight: [-1.45, -0.46],
      screen: [0.22, 0.96],
    },
    face: { head: [], bowls: [], headSide: [], grille: [], fogs: [], tail: [], tailSide: [] },
    flare: 0,
    wing: 'none',
    rim: 'five',
    bumperF: -0.06,
    bumperR: 0.04,
    plateF: -0.2,
    plateR: 0,
    archR: 0.385,
    track: 0.035,
    tuning: {},
  },
];

const SPARE_DESIGNS: CarSpec[] = [
  {
    id: 'pika',
    name: 'PIKA 1600',
    blurb: 'curvy compact world rally car · AWD',
    number: 21,
    driver: 'L. ORTEGA',
    codriver: 'C. VIDAL',
    sponsor: 'ZEPHYR',
    sponsor2: 'NORDOL',
    colors: { body: 0xb9bec6, second: 0xc81e2c, third: 0x17171c, roof: 0xc81e2c, wheel: 0xf2f2f0, flap: 0xc81e2c },
    livery: 'slash',
    profile: [
      [-1.84, 0.18, 0.2, 0.68, -0.22],
      [-1.76, 0.27, 0.3, 0.8, -0.27],
      [-1.45, 0.33, 0.33, 0.855, -0.31],
      [-0.6, 0.27, 0.27, 0.83, -0.31],
      [0.3, 0.25, 0.25, 0.825, -0.31],
      [1.05, 0.25, 0.265, 0.85, -0.31],
      [1.5, 0.18, 0.165, 0.85, -0.31],
      [1.85, 0.07, 0.055, 0.8, -0.3],
      [2.02, -0.02, -0.025, 0.71, -0.28],
      [2.1, -0.09, -0.08, 0.56, -0.25],
    ],
    cabin: {
      line: [[-1.78, 0.29], [-1.6, 0.58], [-1.35, 0.76], [-0.85, 0.85], [-0.3, 0.86], [0.02, 0.82], [0.3, 0.71], [1.1, 0.26]],
      roofHalfW: 0.59,
      windows: [[-1.3, -0.98], [-0.9, -0.42], [-0.34, 1.02]],
      backlight: [-1.72, -1.34],
      screen: [0.1, 1.1],
    },
    face: {
      head: [[[0.3, -0.085], [0.4, -0.035], [0.66, 0.04], [0.7, -0.005], [0.58, -0.085], [0.4, -0.11]]],
      bowls: [[0.44, -0.07, 0.035], [0.57, -0.03, 0.045]],
      headSide: [[0.05, 0.0], [0.5, 0.17], [0.3, 0.04], [0.12, -0.07]],
      grille: [[[-0.17, -0.09], [0.17, -0.09], [0.13, -0.06], [-0.13, -0.06]], [[-0.43, -0.16], [-0.2, -0.13], [0.2, -0.13], [0.43, -0.16], [0.36, -0.27], [-0.36, -0.27]]],
      fogs: [[0.55, -0.2, 0.065]],
      tail: [[0.52, 0.12], [0.7, 0.16], [0.74, 0.3], [0.62, 0.34], [0.54, 0.24]],
      tailSide: [[0.04, 0.14], [0.22, 0.22], [0.28, 0.32], [0.08, 0.33]],
    },
    flare: 0.085,
    wing: 'hatch',
    rim: 'five',
    bumperF: -0.125,
    bumperR: 0.02,
    plateF: -0.18,
    plateR: 0.06,
    bonnetVents: [[1.5, 0.33]],
    roofScoop: true,
    tuning: {},
  },
  {
    id: 'furia',
    name: 'FURIA GR-X',
    blurb: '80s mid-engine monster · AWD',
    engine: 'mid',
    number: 1,
    driver: 'S. BIANCHI',
    codriver: 'G. FERRI',
    sponsor: 'LUMA',
    sponsor2: 'VELTEX',
    colors: { body: 0xf1eee4, second: 0xf2b616, third: 0xd0261e, roof: 0xf1eee4, wheel: 0xf0eee6, flap: 0xd0261e },
    livery: 'arrow',
    profile: [
      [-1.86, 0.27, 0.29, 0.78, -0.2],
      [-1.79, 0.3, 0.33, 0.82, -0.26],
      [-1.4, 0.32, 0.33, 0.85, -0.31],
      [-0.6, 0.27, 0.28, 0.82, -0.31],
      [0.3, 0.23, 0.23, 0.805, -0.31],
      [1.0, 0.22, 0.225, 0.82, -0.31],
      [1.5, 0.13, 0.12, 0.825, -0.31],
      [1.84, 0.035, 0.03, 0.8, -0.3],
      [1.93, -0.02, -0.01, 0.74, -0.27],
    ],
    cabin: {
      line: [[-1.66, 0.32], [-1.42, 0.57], [-1.08, 0.74], [-0.6, 0.775], [0.08, 0.775], [0.3, 0.72], [0.98, 0.235]],
      roofHalfW: 0.58,
      windows: [[-0.42, 0.9]],
      backlight: [-1.5, -1.1],
      screen: [0.22, 0.98],
    },
    face: {
      head: [box(0.36, -0.105, 0.69, -0.02)],
      bowls: [[0.45, -0.062, 0.035], [0.59, -0.062, 0.035]],
      headSide: [[0.04, -0.02], [0.2, -0.025], [0.12, -0.105], [0.04, -0.105]],
      grille: [box(-0.29, -0.095, 0.29, -0.035), box(-0.5, -0.27, 0.5, -0.16)],
      fogs: [],
      tail: box(0.3, 0.12, 0.74, 0.24),
      tailSide: [[0.0, 0.12], [0.1, 0.12], [0.1, 0.24], [0.0, 0.24]],
    },
    flare: 0.13,
    boxFlares: true,
    wing: 'giant',
    rim: 'mesh',
    bumperF: -0.12,
    bumperR: 0.02,
    plateF: -0.135,
    plateR: -0.08,
    sideIntake: true,
    deckLouvres: true,
    bonnetVents: [[1.3, 0.24]],
    roofScoop: true,
    lampPod: true,
    tuning: {},
  },
];

// ------------------------------------------------------------------ proportions
// The designs above give each car its outline. These settle how much of the
// height is body and how much is glass, for the whole garage at once.

/** How far the bonnet rises at the nose, and the belt line everywhere else. */
const NOSE_LIFT = 0.13;
const BELT_LIFT = 0.095;
/** How far the roof comes down. */
const ROOF_DROP = 0.04;
/** How much deeper the sills sit. */
const SILL_DROP = 0.03;

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** Lamps, openings, plates and bumper lines: those higher up the face rise with it. */
const raise = (y: number) => y + 0.095 * clamp01((y + 0.28) / 0.2) * (1 - 0.4 * clamp01((y - 0.3) / 0.25));

function proportion(s: CarSpec): CarSpec {
  if (s.coach) return s;
  const lift = (z: number) => BELT_LIFT + (NOSE_LIFT - BELT_LIFT) * clamp01((z - 1.0) / 0.9);
  const beltAt = (z: number) => {
    const p = s.profile;
    let i = 0;
    while (i < p.length - 2 && z > p[i + 1][0]) i++;
    return p[i][1] + (p[i + 1][1] - p[i][1]) * clamp01((z - p[i][0]) / (p[i + 1][0] - p[i][0]));
  };
  const roof = Math.max(...s.cabin.line.map((p) => p[1]));
  const glass = roof - 0.26;
  const squash = (glass - BELT_LIFT - ROOF_DROP) / glass;
  const pts = (list: P2[]): P2[] => list.map(([x, y]) => [x, raise(y)]);
  const f = s.face;
  return {
    ...s,
    profile: s.profile.map(([z, belt, deck, hw, sill]): ProfileKey => [z, belt + lift(z), deck + lift(z), hw, sill - SILL_DROP]),
    cabin: {
      ...s.cabin,
      // Heights above the old belt line are squeezed into the shallower glasshouse.
      line: s.cabin.line.map(([z, y]): P2 => [z, beltAt(z) + lift(z) + Math.max(0, y - beltAt(z)) * squash]),
    },
    face: {
      head: f.head.map(pts),
      bowls: f.bowls.map(([x, y, r]) => [x, raise(y), r]),
      headSide: pts(f.headSide),
      grille: f.grille.map(pts),
      fogs: f.fogs.map(([x, y, r]) => [x, raise(y), r]),
      tail: pts(f.tail),
      tailSide: pts(f.tailSide),
    },
    bumperF: raise(s.bumperF),
    bumperR: raise(s.bumperR),
    plateF: raise(s.plateF),
    plateR: raise(s.plateR),
  };
}

export const CARS: CarSpec[] = DESIGNS.map(proportion);
/** Earlier designs, kept so they can be swapped back into the garage. */
export const SPARE_CARS: CarSpec[] = SPARE_DESIGNS.map(proportion);

export const carById = (id: string): CarSpec => CARS.find((c) => c.id === id) ?? CARS[0];
