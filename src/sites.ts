// Industrial and harbor sites: a hand-made piece of road together with the
// buildings, tracks and walls it runs between, set down whole inside a
// generated stage (docs/industry-rework-plan.md, docs/industry-handover/r1.md).
// Data only, no meshes: siteYard.ts fills its yard, siteScene.ts draws it.
//
// A site is written in its own frame: the road enters at (0, 0) heading +z and
// the driver's right is -x. `right(u)` below turns metres to the right into x.
// Everything that can be worked out from the road is: doors where it crosses a
// building's walls, decks where it is off the ground, calls, camera roofs.

import { severityOf } from './roadgen';
import type { PaceNote } from './stage';
import type { RoadKind } from './features';
import type { BuildingLook, SiteBuilding, SiteDoor, SiteKind, SiteLane, SiteRoof } from './siteTypes';
import { clamp, smoothstep, stream } from './noise';
import type { SiteGood, SiteStyle } from './siteYard';

/** The road counts as up on a deck from this height over the site's ground (m). */
const DECK_MIN = 0.06;
/** A deck's structure under its road (m). */
export const DECK_THICK = 0.55;
/** Ground a site claims beyond the last thing on it (m). */
const CLAIM_PAD = 7;
/** The limit where the road has none (outside sites). */
export const OPEN = 1e4;

/** What stands along the limit of the drivable way. */
export type EdgeKind =
  /** Concrete barriers standing on the yard. */
  | 'barrier'
  /** A low steel guard rail (in halls). */
  | 'guard'
  /** A deck's railing. */
  | 'rail'
  /** The wall of a sunken lane, from the road up to the yard and a little over it. */
  | 'retaining'
  /** Tall wall panels. */
  | 'wall';

/** A run of one kind of edge along the road: samples [a, b], `side` as `Stage.sideOf`. */
export interface SiteEdge {
  a: number;
  b: number;
  side: 1 | -1;
  kind: EdgeKind;
}

export type SitePropKind = 'stack' | 'heap' | 'tank' | 'slabs' | 'column' | 'furnace' | 'pipe' | 'mast' | 'box' | 'bridge';

/** Something standing on a site that is not a building. `y`: its foot over the site's ground; w, d along its own x and z. */
export interface SiteProp {
  kind: SitePropKind;
  x: number;
  z: number;
  y: number;
  rot: number;
  w: number;
  d: number;
  h: number;
  seed: number;
}

/** A railway track: straight and level with the ground, its rails sunk flush. Each end stops at a building's door or at a buffer. */
export interface SiteTrack {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Id of the building it runs into at either end, or -1: a buffer stop. */
  from: number;
  to: number;
  /** Crosses the stage's road (at most one per stage does). */
  crosses: boolean;
}

/** Something over the road, for the camera: samples [a, b], underside `h` over the road. */
export interface SiteRoofOver {
  a: number;
  b: number;
  h: number;
  /** Walls either side (a hall), or a beam alone (a door's lintel, a bridge). */
  walled: boolean;
}

/** An upright rectangle on the ground (turned as SiteBuilding). */
export interface SiteRect {
  x: number;
  z: number;
  rot: number;
  hw: number;
  hd: number;
}

/** The road's own part of a site, 1 m apart. Limits: metres from the centre line to the wall, by side (left -1, right +1). */
export interface SiteRoad {
  xs: number[];
  zs: number[];
  heads: number[];
  hw: number[];
  rise: number[];
  left: number[];
  right: number[];
  surf: RoadKind[];
}

/** A site. Out of `planSite` in its own frame with samples from 0; out of `placeSite` in the world, samples as the stage's. */
export interface SitePlan extends SiteRoad {
  kind: SiteKind;
  /** What was picked for it, for logs and tests. */
  variant: string;
  /** First and last sample. */
  a: number;
  b: number;
  /** Height of its ground. */
  y: number;
  claim: SiteRect;
  buildings: SiteBuilding[];
  props: SiteProp[];
  tracks: SiteTrack[];
  edges: SiteEdge[];
  /** Stretches up on a deck. */
  decks: [number, number][];
  /** Stretches inside a building, and which. */
  halls: { a: number; b: number; id: number }[];
  roofs: SiteRoofOver[];
  /** Fences round the ground, as segments. */
  fence: { x0: number; z0: number; x1: number; z1: number }[];
  /** Lips of planned jumps. */
  jumps: number[];
  notes: PaceNote[];
  seed: number;
  /** Its looks and what stands about in its yard (siteYard.ts), once it is set down in a stage. */
  style?: SiteStyle;
  goods?: SiteGood[];
  /** The marked-out lots its goods stand on. */
  lots?: { k: string; x: number; z: number; rot: number; w: number; d: number }[];
}

export interface SiteOptions {
  seed: number;
  /** A track may cross the road here. */
  crossing: boolean;
  /** Driven the other way round, and turned over left to right. */
  back: boolean;
  mirror: boolean;
  /** Shorter version, where the room is small. */
  small?: boolean;
}

// ---------------------------------------------------------------- the pen
interface Move {
  from: number;
  len: number;
  deg: number;
  r: number;
}

/** What the pen draws with; stays as set until changed. */
interface PenStyle {
  hw: number;
  /** Room beyond the road's edge up to the limit, left and right. */
  l: number;
  r: number;
  edge: EdgeKind | null;
  surf: RoadKind;
}

/** Draws a site's road: straights, turns and climbs. */
class Pen {
  xs: number[] = [];
  zs: number[] = [];
  heads: number[] = [];
  hw: number[] = [];
  rise: number[] = [];
  l: number[] = [];
  r: number[] = [];
  edge: (EdgeKind | null)[] = [];
  surf: RoadKind[] = [];
  moves: Move[] = [];
  jumps: number[] = [];
  x = 0;
  z = 0;
  h = 0;
  /** Height over the ground. */
  y = 0;
  style: PenStyle = { hw: 4, l: 1.4, r: 1.4, edge: 'barrier', surf: 'concrete' };

  get n(): number {
    return this.xs.length;
  }

  set(s: Partial<PenStyle>): this {
    this.style = { ...this.style, ...s };
    return this;
  }

  private put(curv: number, y: number): void {
    const s = this.style;
    this.xs.push(this.x);
    this.zs.push(this.z);
    this.heads.push(this.h);
    this.hw.push(s.hw);
    this.l.push(s.l);
    this.r.push(s.r);
    this.edge.push(s.edge);
    this.surf.push(s.surf);
    this.rise.push(y);
    this.h += curv;
    this.x += Math.sin(this.h);
    this.z += Math.cos(this.h);
  }

  /** Metres straight on. */
  go(m: number): this {
    return this.climb(m, this.y);
  }

  /** Straight on for `m` metres to height `to`, the slope eased in and out. */
  climb(m: number, to: number, ease = 14): this {
    const n = Math.max(1, Math.round(m));
    const y0 = this.y;
    const e = Math.min(ease, n / 2.2) / n;
    // A trapezoid of slope: up over `e`, even, down over `e`.
    const top = 1 / (1 - e);
    const at = (t: number) => (t < e ? (top * t * t) / (2 * e) : t > 1 - e ? 1 - (top * (1 - t) ** 2) / (2 * e) : top * (t - e / 2));
    for (let k = 0; k < n; k++) this.put(0, y0 + (to - y0) * at((k + 1) / n));
    this.y = to;
    return this;
  }

  /** Degrees to turn at radius `r` (+ right, - left), easing in and out over `ease` m. */
  turn(deg: number, r: number, ease = 5): this {
    const angle = (Math.abs(deg) * Math.PI) / 180;
    ease = Math.min(ease, angle * r);
    const n = Math.max(2, Math.round(angle * r + ease));
    const shape: number[] = [];
    for (let k = 0; k < n; k++) shape.push(clamp((k + 0.5) / ease, 0, 1) * clamp((n - k - 0.5) / ease, 0, 1));
    const sum = shape.reduce((p, c) => p + c, 0);
    this.moves.push({ from: this.n, len: n, deg, r });
    // (A turn to the right lowers the heading.)
    for (const c of shape) this.put((-Math.sign(deg) * angle * c) / sum, this.y);
    return this;
  }

  /** Over to the right by `shift` m (- left) and straight again: two bends of `deg` at radius `r`. */
  jog(shift: number, r: number, deg: number): this {
    const a = (deg * Math.PI) / 180;
    const s = Math.sign(shift);
    const between = (Math.abs(shift) - 2 * r * (1 - Math.cos(a))) / Math.sin(a) - 4;
    this.turn(s * deg, r);
    if (between > 0) this.go(between);
    return this.turn(-s * deg, r);
  }

  /** Off the edge of a dock down to the ground: a lip to fly from, and a short steep ramp for whoever crawls. */
  drop(): this {
    this.jumps.push(this.n);
    const n = Math.max(5, Math.round(this.y / 0.32));
    const y0 = this.y;
    for (let k = 1; k <= n; k++) this.put(0, y0 * (1 - k / n));
    this.y = 0;
    return this;
  }

  /** Something `room` m across that fits inside the bend about to be drawn (`deg` as in `turn`), `edge` m of road and limit inside its radius. */
  inBend(deg: number, r: number, edge: number): { u: number; z: number; size: number } {
    const s = Math.sign(deg);
    // (Easing in moves the bend's middle a little way on.)
    const x = this.x - Math.cos(this.h) * s * r + Math.sin(this.h) * 3;
    const z = this.z + Math.sin(this.h) * s * r + Math.cos(this.h) * 3;
    return { u: -x, z, size: Math.max(3, (r - edge - 1) * 1.3) };
  }

  /** Metres to the right of the way in, and along it. */
  get u(): number {
    return -this.x;
  }
}

// ---------------------------------------------------------------- building helpers
interface Draft {
  kind: SiteKind;
  variant: string;
  pen: Pen;
  buildings: SiteBuilding[];
  props: SiteProp[];
  tracks: SiteTrack[];
}

function building(id: number, u: number, z: number, w: number, d: number, h: number, look: BuildingLook, roof: SiteRoof, seed: number, more: Partial<SiteBuilding> = {}): SiteBuilding {
  return { id, x: -u, z, y: 0, rot: 0, w, d, h, look, roof, storeys: 1, care: 0.5, working: false, doors: [], decks: [], lane: null, seed, ...more };
}

const prop = (kind: SitePropKind, u: number, z: number, w: number, d: number, h: number, seed: number, more: Partial<SiteProp> = {}): SiteProp => ({ kind, x: -u, z, y: 0, rot: 0, w, d, h, seed, ...more });

// ---------------------------------------------------------------- the steelworks
/**
 * In at the gate, a wide slide over the yard, through the great hall on the
 * ground, round behind it and up a ramp, back through the hall on the gallery
 * looking down on the way just driven, out over the yard, down (or off the
 * dock), and past the rolling mill to the back gate.
 */
function steelworks(o: SiteOptions): Draft {
  const r = stream(o.seed, 0x57ee1);
  const pick = <T>(list: T[]): T => list[Math.floor(r() * list.length)];
  const p = new Pen();
  const buildings: SiteBuilding[] = [];
  const props: SiteProp[] = [];
  const tracks: SiteTrack[] = [];
  const sd = () => Math.floor(r() * 1e6);
  const yard = o.small ? 'square' : pick(['slide', 'square', 'heaps'] as const);
  const D = o.small ? 88 : 92 + Math.round(r() * 38);
  const H = 5 + r() * 0.9;
  const jump = !o.back && r() < 0.55;
  const finals = r() < 0.5 ? (['cutting', 'slabs'] as const) : r() < 0.5 ? (['shed', 'cutting'] as const) : (['slabs', 'shed'] as const);

  // The gate, straight ahead for a while so that it is seen coming.
  p.set({ hw: 3.9, l: 1.5, r: 1.5, edge: null }).go(24);
  p.set({ edge: 'wall' }).go(8);
  p.set({ edge: 'barrier' });

  // The yard: over to the hall, which lies to the right of the gate.
  if (yard === 'slide') {
    // One long wide slide out, one back in.
    p.set({ hw: 6.2, l: 5, r: 4 }).go(14);
    // What it slides round stands inside the bends.
    const c = p.inBend(90, 27, 14.5);
    props.push(prop('heap', c.u, c.z, c.size, c.size, 5, sd()));
    p.set({ hw: 7.5, l: 5.5, r: 7 }).turn(90, 27, 8).go(16 + r() * 14);
    const e = p.inBend(-90, 23, 14.5);
    props.push(prop('slabs', e.u, e.z, e.size, e.size * 0.6, 2.4, sd()));
    p.set({ l: 7, r: 5.5 }).turn(-90, 23, 7);
  } else if (yard === 'heaps') {
    // Round one slag heap and back round the next.
    p.set({ hw: 6, l: 4, r: 4 }).go(34);
    const c = p.inBend(130, 24, 12.8);
    props.push(prop('heap', c.u, c.z, c.size, c.size, 6, sd()));
    p.set({ hw: 6.8, l: 4.5, r: 6 }).turn(130, 24, 8).go(24 + r() * 10);
    const e = p.inBend(-130, 21, 12.8);
    props.push(prop('heap', e.u, e.z, e.size, e.size, 4.5, sd()));
    p.set({ l: 6, r: 4.5 }).turn(-130, 21, 8);
  } else {
    // Two square corners between stacked slabs.
    p.set({ hw: 4.6, l: 2.5, r: 2.5 }).go(18);
    const a = p.n;
    p.turn(90, 13).go(36 + r() * 16);
    props.push(prop('slabs', -p.xs[a] + 28, p.zs[a] - 3, 16, 6, 2.4, sd()));
    p.turn(-90, 13);
  }

  // The hall: in on the ground, left half.
  p.set({ hw: 4.4, l: 2, r: 2 }).go(12);
  const front = p.z + 4;
  const lane0 = p.u;
  p.set({ hw: 4, l: 1.3, r: 1.3, edge: 'guard' }).go(4 + 16);
  // An S round the furnace.
  const side = r() < 0.5 ? 1 : -1;
  p.jog(side * 4.5, 34, 20);
  const past = Math.max(10, (D - (p.z - front)) * 0.4);
  const furnaceAt = p.z + past / 2;
  p.go(past);
  p.jog(-side * 4.5, 34, 20);
  p.go(Math.max(4, front + D - p.z + 3));
  const back = front + D;

  // Round behind it, and up.
  // (A quick kink out and back, or this is the one dull straight of the site.)
  const behind = p.z + 56;
  p.set({ hw: 4.4, l: 2, r: 2, edge: 'barrier' }).go(5).jog(-3.6, 24, 17).jog(3.6, 24, 17);
  p.go(Math.max(2, behind - p.z));
  p.set({ hw: 5.4, l: 3, r: 2.6 }).turn(180, 12.5, 6);
  p.set({ hw: 4, l: 0.45, r: 0.45, edge: 'rail' });
  p.climb(p.z - back - 5, H);
  const lane1 = p.u;
  const mid = (lane0 + lane1) / 2;

  // The gallery, back through the hall's other half, swinging out over the floor once.
  p.set({ hw: 3.5 }).go(14);
  p.jog(5, 30, 24);
  p.go(Math.max(4, (p.z - front) * 0.3));
  p.jog(-5, 30, 24);
  p.go(Math.max(4, p.z - front + 6));

  // Out over the yard, a square turn up there, and down.
  p.set({ hw: 4.6, l: 0.7, r: 0.7 }).turn(-90, 15, 5);
  if (jump) {
    p.set({ hw: 4.2, l: 0.6, r: 0.6 }).climb(44, 1.7).go(12);
    p.drop();
    p.set({ hw: 4.8, l: 3, r: 3, edge: 'barrier' }).go(26);
  } else p.set({ hw: 4, l: 0.45, r: 0.45 }).climb(50, 0);
  p.set({ hw: 5, l: 3, r: 3, edge: 'barrier' }).go(8).turn(-90, 15, 6);
  const lane2 = p.u;

  // Past the rolling mill to the back gate: two of three.
  const hallW = Math.abs(lane1 - lane0) + 23;
  const end = back + 98;
  p.set({ hw: 4.2, l: 1.6, r: 1.6 }).go(10);
  /** Where a track may cross, between the two. */
  let between = 0;
  for (const f of finals) {
    if (f === finals[1] && finals[0] !== 'cutting' && o.crossing) {
      between = Math.round(p.z + 6);
      p.go(24);
    }
    if (f === 'cutting') {
      // Down into a sunken lane and under a bridge.
      p.set({ hw: 3.9, l: 0.8, r: 0.8, edge: 'retaining' }).climb(44, -4.2);
      const at = p.z + 10;
      p.go(20);
      p.climb(42, 0);
      props.push(prop('bridge', p.u, at, 26, 6, 0.5, sd(), { y: 0.55 }));
      p.set({ hw: 4.2, l: 1.6, r: 1.6, edge: 'barrier' }).go(12);
    } else if (f === 'slabs') {
      // Between stacked slabs, left and right.
      // (Away from the mill first.)
      const s = 1;
      const z0 = p.z;
      p.set({ hw: 4.4, l: 1.8, r: 1.8 }).jog(7 * s, 26, 32).go(8);
      props.push(prop('slabs', p.u - 11 * s, z0 + 14, 5, 12, 2.6, sd()));
      const z1 = p.z;
      p.jog(-7 * s, 26, 32);
      props.push(prop('slabs', p.u + 11 * s, z1 + 14, 5, 12, 2.6, sd()));
      p.set({ hw: 4.2, l: 1.6, r: 1.6 }).go(12);
    } else {
      // Through a long low shed.
      const z0 = p.z + 5;
      p.go(5);
      p.set({ hw: 3.8, l: 1.2, r: 1.2, edge: 'guard' }).go(48);
      buildings.push(building(5, p.u, z0 + 24, 17, 48, 7.5, 'brick', 'saw', sd(), { care: 0.4 }));
      p.set({ hw: 4.2, l: 1.6, r: 1.6, edge: 'barrier' }).go(13);
    }
  }
  p.go(Math.max(10, end - p.z));
  p.set({ edge: 'wall' }).go(8);
  p.set({ edge: null }).go(26);

  // What stands on it. (Doors follow from the road.)
  buildings.unshift(building(0, mid, front + D / 2, hallW + 2, D, 15, 'steel', 'monitor', sd(), { working: true, care: 0.6 }));
  // The rolling mill between the hall and the way out, and a loading shed beyond it.
  const x0 = mid + hallW / 2 + 1;
  const x1 = lane2 - 14;
  const gap = x1 - x0;
  const millD = Math.min(D - 10, 74);
  const millW = Math.min(46, gap - 24);
  const millU = x1 - millW / 2 - 1;
  const millZ = front + D / 2 + 4;
  if (millW > 14) buildings.push(building(1, millU, millZ, millW, millD, 11, 'brick', 'saw', sd(), { storeys: 2, care: 0.5 }));
  // The gatehouse and the offices, left of the way in.
  buildings.push(building(2, -13, 34, 8, 6, 3.4, 'brick', 'flat', sd(), { care: 0.7, working: true, rot: Math.PI / 2 }));
  const officeD = Math.min(56, D * 0.6);
  buildings.push(building(3, lane0 - 34 - 7, front + officeD / 2 + 6, 14, officeD, 10.5, 'brick', 'flat', sd(), { storeys: 3, care: 0.7, working: true }));
  // Chimneys, the blast furnace, tanks.
  props.push(prop('stack', x0 + 7, back - 3, 4.6, 4.6, 46, sd()));
  props.push(prop('stack', x0 + 7, back - 17, 4.2, 4.2, 41, sd()));
  props.push(prop('furnace', lane0 - 40, back + 16, 34, 24, 30, sd()));
  props.push(prop('tank', lane0 - 40, back + 40, 12, 12, 11, sd()));
  props.push(prop('furnace', lane0 - side * 4, furnaceAt, 4.6, 7, 8, sd()));
  // Columns down the hall's middle, between the lane and the gallery.
  for (let z = front + 9; z < back - 5; z += 11) props.push(prop('column', mid + 0.4, z, 0.7, 0.7, 14.6, sd()));

  // The track: straight from the hall's side door to the mill's, and where one may
  // cross the road, on over it to a loading shed.
  if (millW > 14) {
    const shedU = lane2 + 13 + 9;
    const cross = between > Math.max(front + 6, millZ - millD / 2 + 4) && between < Math.min(back - 6, millZ + millD / 2 - 4) && trackFits(p, between, lane2);
    const z = cross ? between : Math.round(millZ + millD * 0.18);
    tracks.push({ x0: -(mid + hallW / 2 - 9), z0: z, x1: cross ? -shedU : -millU, z1: z, from: 0, to: cross ? 4 : 1, crosses: cross });
    if (cross) buildings.push(building(4, shedU, z, 18, 26, 6.5, 'brick', 'gable', sd(), { care: 0.4 }));
    props.push(prop('pipe', (x0 + millU - millW / 2) / 2, z + 12, Math.max(4, millU - millW / 2 - x0), 1.2, 1.2, sd(), { y: 7 }));
  }
  return { kind: 'steelworks', variant: `${yard}${jump ? ' jump' : ''} ${finals.join('+')} hall ${D}`, pen: p, buildings, props, tracks };
}

/** Is the road level, straight and unwalled where a track along x at `z` would cross it near `u`? */
function trackFits(p: Pen, z: number, u: number): boolean {
  let seen = false;
  for (let i = 0; i < p.n; i++) {
    if (Math.abs(p.zs[i] - z) > 13 || Math.abs(-p.xs[i] - u) > 14) continue;
    seen = true;
    if (Math.abs(p.rise[i]) > 0.01 || Math.abs(p.xs[i] + u) > 0.6 || p.edge[i] !== 'barrier') return false;
  }
  return seen;
}

const MAKERS: Partial<Record<SiteKind, (o: SiteOptions) => Draft>> = { steelworks };

/** The kinds of site each landscape builds, with their odds. A new kind: a maker above, and its odds here. */
export const SITE_KINDS: Record<string, [SiteKind, number][]> = {
  ironworks: [['steelworks', 1]],
  docks: [['steelworks', 1]],
};

// ---------------------------------------------------------------- finishing a site
/** Widths and limits ease over this far either side of a change (m). */
const EASE = 7;

function eased(list: number[], reach: number): number[] {
  const n = list.length;
  return list.map((_, i) => {
    let sum = 0;
    let k = 0;
    for (let d = -reach; d <= reach; d++) {
      const f = reach + 1 - Math.abs(d);
      sum += list[clamp(i + d, 0, n - 1)] * f;
      k += f;
    }
    return sum / k;
  });
}

/** Local coordinates of (x, z) in a turned frame. */
export function toLocal(f: { x: number; z: number; rot: number }, x: number, z: number): { x: number; z: number } {
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  return { x: (x - f.x) * c - (z - f.z) * s, z: (x - f.x) * s + (z - f.z) * c };
}

export function toWorldAt(f: { x: number; z: number; rot: number }, x: number, z: number): { x: number; z: number } {
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  return { x: f.x + x * c + z * s, z: f.z - x * s + z * c };
}

/** How far (x, z) is outside a rectangle (0 inside). */
export function outside(r: SiteRect, x: number, z: number): number {
  const p = toLocal(r, x, z);
  return Math.hypot(Math.max(0, Math.abs(p.x) - r.hw), Math.max(0, Math.abs(p.z) - r.hd));
}

/** A site of `kind` in its own frame. The same options always give the same site. */
export function planSite(kind: SiteKind, o: SiteOptions): SitePlan {
  const make = MAKERS[kind];
  if (!make) throw new Error(`No site of kind ${kind} yet`);
  const d = make(o);
  const p = d.pen;
  const n = p.n;
  const hw = eased(p.hw, EASE);
  // The limit: eased as well, never past the middle of a bend, open where there is no edge.
  const lim = (room: number[]) => {
    const e = eased(p.hw.map((h, i) => h + room[i]), EASE);
    return e.map((v, i) => (p.edge[i] === null ? OPEN : Math.max(v, hw[i] + 0.4)));
  };
  const plan: SitePlan = {
    kind,
    variant: d.variant,
    a: 0,
    b: n - 1,
    y: 0,
    xs: p.xs,
    zs: p.zs,
    heads: p.heads,
    hw,
    rise: p.rise,
    left: lim(p.l),
    right: lim(p.r),
    surf: p.surf,
    claim: { x: 0, z: 0, rot: 0, hw: 0, hd: 0 },
    buildings: d.buildings,
    props: d.props,
    tracks: d.tracks,
    edges: [],
    decks: [],
    halls: [],
    roofs: [],
    fence: [],
    jumps: p.jumps,
    notes: [],
    seed: o.seed,
  };
  capInside(plan);
  for (const side of [-1, 1] as const)
    for (let i = 0; i < n; ) {
      const k = p.edge[i];
      let e = i;
      while (e + 1 < n && p.edge[e + 1] === k) e++;
      if (k) plan.edges.push({ a: i, b: Math.min(n - 1, e + 1), side, kind: k });
      i = e + 1;
    }
  for (let i = 1; i < n; i++) {
    if (p.rise[i] < DECK_MIN) continue;
    let e = i;
    while (e + 1 < n && p.rise[e + 1] >= DECK_MIN) e++;
    plan.decks.push([i - 1, Math.min(n - 1, e + 1)]);
    i = e + 1;
  }
  let moves = p.moves;
  if (o.back) {
    turnRound(plan);
    moves = moves.map((m) => ({ ...m, from: n - (m.from + m.len), deg: -m.deg })).reverse();
  }
  if (o.mirror) {
    flip(plan);
    moves = moves.map((m) => ({ ...m, deg: -m.deg }));
  }
  standClear(plan);
  openDoors(plan);
  plan.claim = claimOf(plan);
  closeGates(plan);
  plan.fence = fenceOf(plan);
  plan.roofs = roofsOf(plan);
  plan.notes = callsOf(plan, moves);
  return plan;
}

/** On the inside of a bend a limit must stop short of the bend's middle. */
function capInside(s: SitePlan): void {
  const n = s.xs.length;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 3);
    const b = Math.min(n - 1, i + 3);
    const k = (s.heads[b] - s.heads[a]) / (b - a);
    if (Math.abs(k) < 1e-3) continue;
    const most = 1 / Math.abs(k) - 2.5;
    // (Heading falling: a right turn, its inside is the right.)
    const side = k < 0 ? s.right : s.left;
    if (side[i] < OPEN) side[i] = Math.min(side[i], Math.max(most, s.hw[i] + 0.4));
  }
}

/** Things standing on the ground are moved off the way, and off each other's: whatever finds no place goes. */
function standClear(s: SitePlan): void {
  const n = s.xs.length;
  const rails: [number, number][] = [];
  for (const t of s.tracks) {
    const len = Math.hypot(t.x1 - t.x0, t.z1 - t.z0);
    for (let m = 0; m <= len; m += 1.5) rails.push([t.x0 + ((t.x1 - t.x0) * m) / len, t.z0 + ((t.z1 - t.z0) * m) / len]);
  }
  s.props = s.props.filter((q) => {
    if (q.y > 0.5) return true;
    for (let pass = 0; pass < 40; pass++) {
      // The deepest any stretch of the way (with half a metre to spare) reaches into it.
      let worst = 0;
      let mx = 0;
      let mz = 0;
      for (let i = 0; i < n + rails.length; i++) {
        const t = rails[i - n];
        if (!t && s.rise[i] > q.h + 0.8) continue;
        const [x, z] = t ?? [s.xs[i], s.zs[i]];
        const l = toLocal(q, x, z);
        const ex = l.x - clamp(l.x, -q.w / 2, q.w / 2);
        const ez = l.z - clamp(l.z, -q.d / 2, q.d / 2);
        const d = Math.hypot(ex, ez);
        // (Which side of the road it is on.)
        const right = !t && (q.x - x) * -Math.cos(s.heads[i]) + (q.z - z) * Math.sin(s.heads[i]) > 0;
        const lim = t ? 1.9 : right ? s.right[i] : s.left[i];
        const into = (lim < OPEN ? lim : s.hw[i] + 2) + 0.6 - d;
        if (into <= worst) continue;
        worst = into;
        const away = Math.hypot(q.x - x, q.z - z) || 1;
        mx = (q.x - x) / away;
        mz = (q.z - z) / away;
      }
      if (worst <= 0) return true;
      q.x += mx * Math.min(worst + 0.05, 1.5);
      q.z += mz * Math.min(worst + 0.05, 1.5);
      if (pass > 12) {
        q.w = Math.max(2, q.w * 0.93);
        q.d = Math.max(2, q.d * 0.93);
      }
    }
    return false;
  });
}

/** Every x turned over: left and right change places. */
function flip(s: SitePlan): void {
  s.xs = s.xs.map((x) => -x);
  s.heads = s.heads.map((h) => -h);
  [s.left, s.right] = [s.right, s.left];
  for (const e of s.edges) e.side = -e.side as 1 | -1;
  for (const b of s.buildings) {
    b.x = -b.x;
    b.rot = -b.rot;
  }
  for (const q of s.props) {
    q.x = -q.x;
    q.rot = -q.rot;
  }
  for (const t of s.tracks) {
    t.x0 = -t.x0;
    t.x1 = -t.x1;
  }
}

/** Driven from its far end: that end becomes (0, 0) heading +z. */
function turnRound(s: SitePlan): void {
  const n = s.xs.length;
  const end = { x: s.xs[n - 1], z: s.zs[n - 1], rot: s.heads[n - 1] + Math.PI };
  const move = (o: { x: number; z: number; rot?: number }) => {
    const p = toLocal(end, o.x, o.z);
    o.x = p.x;
    o.z = p.z;
    if (o.rot !== undefined) o.rot -= end.rot;
  };
  const pts = s.xs.map((x, i) => toLocal(end, x, s.zs[i])).reverse();
  s.xs = pts.map((p) => p.x);
  s.zs = pts.map((p) => p.z);
  s.heads = s.heads.map((h) => h + Math.PI - end.rot).reverse();
  const l = s.left.reverse();
  s.left = s.right.reverse();
  s.right = l;
  s.hw.reverse();
  s.rise.reverse();
  s.surf.reverse();
  s.edges = s.edges.map((e) => ({ ...e, a: n - 1 - e.b, b: n - 1 - e.a, side: -e.side as 1 | -1 }));
  s.decks = s.decks.map(([a, b]): [number, number] => [n - 1 - b, n - 1 - a]).reverse();
  s.jumps = [];
  s.buildings.forEach(move);
  s.props.forEach(move);
  for (const t of s.tracks) {
    const a = toLocal(end, t.x0, t.z0);
    const b = toLocal(end, t.x1, t.z1);
    [t.x0, t.z0, t.x1, t.z1] = [a.x, a.z, b.x, b.z];
  }
}

/** Doors where the road and the tracks go through the walls; the stretches inside; the lanes kept free. */
function openDoors(s: SitePlan): void {
  const n = s.xs.length;
  for (const b of s.buildings) {
    const inside = (x: number, z: number) => {
      const p = toLocal(b, x, z);
      return Math.abs(p.x) < b.w / 2 && Math.abs(p.z) < b.d / 2;
    };
    const door = (x0: number, z0: number, x1: number, z1: number, half: number, h: number, y: number, road: boolean) => {
      // From outside (0) to inside (1): which wall is crossed, and where.
      const p = toLocal(b, x0, z0);
      const q = toLocal(b, x1, z1);
      let best: SiteDoor | null = null;
      let bt = Infinity;
      for (const side of [0, 1, 2, 3] as const) {
        const along = side % 2 === 0;
        const wall = along ? (side === 0 ? b.d / 2 : -b.d / 2) : side === 1 ? b.w / 2 : -b.w / 2;
        const f0 = along ? p.z : p.x;
        const f1 = along ? q.z : q.x;
        if (f0 === f1) continue;
        const t = (wall - f0) / (f1 - f0);
        if (t < 0 || t > 1 || t >= bt) continue;
        const at = along ? p.x + (q.x - p.x) * t : p.z + (q.z - p.z) * t;
        if (Math.abs(at) > (along ? b.w : b.d) / 2) continue;
        bt = t;
        best = { side, at, w: half * 2, h, y, road };
      }
      if (best) b.doors.push(best);
    };
    const lanes: SiteLane[] = [];
    for (let i = 1; i < n; i++) {
      const was = inside(s.xs[i - 1], s.zs[i - 1]);
      const now = inside(s.xs[i], s.zs[i]);
      if (was === now) continue;
      const [o, k] = now ? [i - 1, i] : [i, i - 1];
      const half = Math.max(s.left[i], s.right[i]) + 0.35;
      const y = s.rise[i];
      door(s.xs[o], s.zs[o], s.xs[k], s.zs[k], half, Math.min(6, b.h - y - 1), Math.max(0, y), true);
      if (!now) continue;
      let e = i;
      while (e + 1 < n && inside(s.xs[e + 1], s.zs[e + 1])) e++;
      s.halls.push({ a: i, b: e, id: b.id });
      const pts: SiteLane['pts'] = [];
      for (let j = i; ; j = Math.min(e, j + 4)) {
        const q = toLocal(b, s.xs[j], s.zs[j]);
        const half = Math.max(s.left[j], s.right[j]);
        // (Up on a deck the road's surface goes from rail to rail.)
        pts.push({ x: q.x, z: q.z, y: s.rise[j], half, road: s.rise[j] > 0.3 ? half + 0.3 : s.hw[j] });
        if (j === e) break;
      }
      lanes.push({ pts, top: s.rise[i] + 5.6 });
    }
    if (lanes.length) {
      b.lane = lanes[0];
      if (lanes.length > 1) b.lanes = lanes;
    }
    for (const t of s.tracks) {
      // (A track runs a few metres into the building at either end.)
      const len = Math.hypot(t.x1 - t.x0, t.z1 - t.z0);
      for (let k = 1; k <= len; k++) {
        const at = (m: number) => [t.x0 + ((t.x1 - t.x0) * m) / len, t.z0 + ((t.z1 - t.z0) * m) / len] as const;
        const [x0, z0] = at(k - 1);
        const [x1, z1] = at(k);
        const was = inside(x0, z0);
        if (was === inside(x1, z1)) continue;
        if (was) door(x1, z1, x0, z0, 2.6, 5, 0, false);
        else door(x0, z0, x1, z1, 2.6, 5, 0, false);
      }
    }
  }
}

/** The rectangle everything on the site fits into: that much ground is its own. */
function claimOf(s: SitePlan): SiteRect {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  const put = (x: number, z: number, r: number) => {
    x0 = Math.min(x0, x - r);
    x1 = Math.max(x1, x + r);
    z0 = Math.min(z0, z - r);
    z1 = Math.max(z1, z + r);
  };
  s.xs.forEach((x, i) => {
    if (s.left[i] < OPEN) put(x, s.zs[i], Math.max(s.left[i], s.right[i]) + 1);
  });
  const corners = (o: { x: number; z: number; rot: number; w: number; d: number }) => {
    for (const a of [-0.5, 0.5])
      for (const c of [-0.5, 0.5]) {
        const p = toWorldAt(o, a * o.w, c * o.d);
        put(p.x, p.z, 0);
      }
  };
  s.buildings.forEach(corners);
  s.props.forEach(corners);
  // (The road comes in and goes out at right angles to its ends.)
  const n = s.xs.length;
  const inZ = s.zs[s.left.findIndex((v) => v < OPEN)];
  let last = n - 1;
  while (s.left[last] >= OPEN) last--;
  z0 = Math.min(z0 - CLAIM_PAD, inZ - 1);
  z1 = Math.max(z1 + CLAIM_PAD, s.zs[last] + 1);
  x0 -= CLAIM_PAD;
  x1 += CLAIM_PAD;
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, rot: 0, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2 };
}

/** The walls beside each gate reach to the fence: no way round behind them. */
function closeGates(s: SitePlan): void {
  const n = s.xs.length;
  const inside = (i: number) => Math.abs(s.zs[i] - s.claim.z) <= s.claim.hd - 1;
  const first = s.left.findIndex((v) => v < OPEN);
  let last = n - 1;
  while (s.left[last] >= OPEN) last--;
  let a = first;
  while (a > 0 && inside(a - 1)) a--;
  let b = last;
  while (b < n - 1 && inside(b + 1)) b++;
  for (let i = a; i < first; i++) (s.left[i] = s.left[first]), (s.right[i] = s.right[first]);
  for (let i = last + 1; i <= b; i++) (s.left[i] = s.left[last]), (s.right[i] = s.right[last]);
  for (const side of [-1, 1] as const) {
    if (a < first) s.edges.push({ a, b: first, side, kind: 'wall' });
    if (b > last) s.edges.push({ a: last, b, side, kind: 'wall' });
  }
}

/** Round the ground, a metre in from its edge, open where the road goes through. */
function fenceOf(s: SitePlan): SitePlan['fence'] {
  const c = s.claim;
  const out: SitePlan['fence'] = [];
  const hw = c.hw - 1;
  const hd = c.hd - 1;
  const n = s.xs.length;
  for (const z of [c.z - hd, c.z + hd]) {
    // Gaps along this side.
    const gaps: [number, number][] = [];
    for (let i = 1; i < n; i++)
      if ((s.zs[i - 1] - z) * (s.zs[i] - z) <= 0) {
        const w = Math.max(s.left[i] < OPEN ? s.left[i] : 0, s.right[i] < OPEN ? s.right[i] : 0, s.left[i - 1] < OPEN ? s.left[i - 1] : 0, 5) + 0.3;
        gaps.push([s.xs[i] - w, s.xs[i] + w]);
      }
    gaps.sort((a, b) => a[0] - b[0]);
    let x = c.x - hw;
    for (const [a, b] of [...gaps, [c.x + hw, 0] as [number, number]]) {
      if (a - x > 0.5) out.push({ x0: x, z0: z, x1: a, z1: z });
      x = Math.max(x, b);
    }
  }
  for (const x of [c.x - hw, c.x + hw]) out.push({ x0: x, z0: c.z - hd, x1: x, z1: c.z + hd });
  return out;
}

/** Underside of the board over a gate (m). */
export const GATE_H = 6;

/** The samples (from the site's first) where the road comes in through the fence and goes out again. */
export function gatesOf(s: SitePlan): [number, number] {
  const n = s.xs.length;
  let a = 0;
  while (a < n - 1 && s.left[a] >= OPEN) a++;
  let b = n - 1;
  while (b > 0 && s.left[b] >= OPEN) b--;
  return [a + 1, b - 1];
}

/** What hangs over the road: roofs, lintels, bridges, the site's own decks. */
function roofsOf(s: SitePlan): SiteRoofOver[] {
  const out: SiteRoofOver[] = [];
  const n = s.xs.length;
  for (const h of s.halls) {
    const b = s.buildings.find((q) => q.id === h.id)!;
    let top = 0;
    for (let i = h.a; i <= h.b; i++) top = Math.max(top, s.rise[i]);
    out.push({ a: h.a, b: h.b, h: b.h - 0.6 - top, walled: true });
    for (const i of [h.a, h.b]) out.push({ a: i - 1, b: i + 1, h: Math.min(6, b.h - s.rise[i] - 1), walled: false });
  }
  const span = (hit: (x: number, z: number) => boolean, under: (i: number) => number, skip?: (i: number) => boolean) => {
    for (let i = 0; i < n; i++) {
      if (skip?.(i) || !hit(s.xs[i], s.zs[i]) || under(i) < 2) continue;
      let e = i;
      let h = under(i);
      while (e + 1 < n && !skip?.(e + 1) && hit(s.xs[e + 1], s.zs[e + 1]) && under(e + 1) >= 2) h = Math.min(h, under(++e));
      out.push({ a: i, b: e, h, walled: false });
      i = e;
    }
  };
  // The name boards over both gates.
  for (const g of gatesOf(s)) out.push({ a: Math.max(0, g - 1), b: Math.min(n - 1, g + 1), h: GATE_H, walled: false });
  for (const q of s.props) {
    if (q.kind !== 'bridge' && q.kind !== 'pipe') continue;
    span((x, z) => {
      const l = toLocal(q, x, z);
      return Math.abs(l.x) < q.w / 2 && Math.abs(l.z) < q.d / 2;
    }, (i) => q.y - s.rise[i]);
  }
  for (const [a, b] of s.decks) {
    const under = (i: number): { j: number; d: number } => {
      let j = a;
      let d = Infinity;
      for (let k = a; k <= b; k++) {
        const e = (s.xs[k] - s.xs[i]) ** 2 + (s.zs[k] - s.zs[i]) ** 2;
        if (e < d) [d, j] = [e, k];
      }
      return { j, d: Math.sqrt(d) };
    };
    span(
      (x, z) => {
        for (let k = a; k <= b; k++) if ((s.xs[k] - x) ** 2 + (s.zs[k] - z) ** 2 < (Math.max(s.left[k], s.right[k]) + 0.5) ** 2) return true;
        return false;
      },
      (i) => s.rise[under(i).j] - DECK_THICK - s.rise[i],
      (i) => i >= a - 12 && i <= b + 12,
    );
  }
  return out;
}

/** Does the way from (x0, z0) to (x1, z1) cross the track? */
export function crossesAt(t: SiteTrack, x0: number, z0: number, x1: number, z1: number): boolean {
  const len = Math.hypot(t.x1 - t.x0, t.z1 - t.z0);
  const ux = (t.x1 - t.x0) / len;
  const uz = (t.z1 - t.z0) / len;
  const off = (x: number, z: number) => (x - t.x0) * -uz + (z - t.z0) * ux;
  const along = (x1 - t.x0) * ux + (z1 - t.z0) * uz;
  return along > 0 && along < len && off(x0, z0) * off(x1, z1) <= 0;
}

/** The co-driver's calls: the corners, and what the road does between them. */
function callsOf(s: SitePlan, moves: Move[]): PaceNote[] {
  const out: PaceNote[] = [];
  const n = s.xs.length;
  for (let k = 0; k < moves.length; k++) {
    const m = moves[k];
    const deg = Math.abs(m.deg);
    const dir = (m.deg > 0 ? 1 : -1) as 1 | -1;
    const note: PaceNote = { index: m.from, dir, severity: severityOf(m.r), length: m.len };
    if (deg >= 150 && m.r < 24) {
      note.severity = 1;
      note.shape = 'hairpin';
    } else if (deg >= 75 && m.r < 18) {
      note.severity = 1;
      note.shape = 'square';
    } else if (deg < 40) note.severity = Math.min(6, severityOf(m.r) + 2);
    else if (deg >= 120) note.long = true;
    const next = moves[k + 1];
    if (next && next.from - (m.from + m.len) < 22) note.into = true;
    out.push(note);
  }
  const call = (i: number, length: number, kind: NonNullable<PaceNote['kind']>, extra: string) => out.push({ index: Math.max(0, i), dir: 1, severity: 0, length, kind, extra });
  const first = s.left.findIndex((v) => v < OPEN);
  call(first - 4, 8, 'gate', `THROUGH GATE, ${s.kind.toUpperCase()}`);
  for (const t of s.tracks) {
    if (!t.crosses) continue;
    const k = s.xs.findIndex((x, i) => i > 0 && crossesAt(t, s.xs[i - 1], s.zs[i - 1], x, s.zs[i]));
    if (k > 0) call(k - 12, 20, 'rails', 'OVER RAILS');
  }
  for (const h of s.halls) if (s.rise[h.a] < 1) call(h.a - 4, h.b - h.a, 'hall', 'INTO HALL');
  for (const [a, b] of s.decks) {
    call(a, 20, 'ramp', 'RAMP UP TO GALLERY');
    let e = b;
    while (e > a && s.rise[e - 1] >= s.rise[e]) e--;
    const jump = s.jumps.find((j) => j > a && j <= b);
    // (Where it starts to come down from its highest.)
    let top = 0;
    for (let i = a; i <= b; i++) top = Math.max(top, s.rise[i]);
    let down = b;
    while (down > a && s.rise[down] < top - 0.05) down--;
    call(down, 20, 'ramp', jump ? 'RAMP DOWN, JUMP OFF DOCK' : 'RAMP DOWN');
    if (jump) call(jump - 14, 20, 'jump', 'JUMP! KEEP STRAIGHT');
  }
  for (let i = 1; i < n; i++)
    if (s.rise[i] < -0.05 && s.rise[i - 1] >= -0.05) call(i - 4, 30, 'ramp', 'DOWN INTO CUTTING');
  return out.sort((p, q) => p.index - q.index);
}

// ---------------------------------------------------------------- into the world
/** Site `s` set down with its first sample at stage sample `at`, there (x, z) heading `h`. Heights are not known yet: `y` stays 0. */
export function placeSite(s: SitePlan, at: number, x: number, z: number, h: number): SitePlan {
  const f = { x, z, rot: h };
  const pt = (px: number, pz: number) => toWorldAt(f, px, pz);
  const move = <T extends { x: number; z: number; rot: number }>(o: T): T => ({ ...o, ...pt(o.x, o.z), rot: o.rot + h });
  const pts = s.xs.map((px, i) => pt(px, s.zs[i]));
  return {
    ...s,
    a: at,
    b: at + s.xs.length - 1,
    xs: pts.map((p) => p.x),
    zs: pts.map((p) => p.z),
    heads: s.heads.map((v) => v + h),
    claim: move(s.claim),
    buildings: s.buildings.map(move),
    props: s.props.map(move),
    tracks: s.tracks.map((t) => {
      const a = pt(t.x0, t.z0);
      const b = pt(t.x1, t.z1);
      return { ...t, x0: a.x, z0: a.z, x1: b.x, z1: b.z };
    }),
    fence: s.fence.map((t) => {
      const a = pt(t.x0, t.z0);
      const b = pt(t.x1, t.z1);
      return { x0: a.x, z0: a.z, x1: b.x, z1: b.z };
    }),
    edges: s.edges.map((e) => ({ ...e, a: e.a + at, b: e.b + at })),
    decks: s.decks.map(([a, b]): [number, number] => [a + at, b + at]),
    halls: s.halls.map((q) => ({ ...q, a: q.a + at, b: q.b + at })),
    roofs: s.roofs.map((q) => ({ ...q, a: q.a + at, b: q.b + at })),
    jumps: s.jumps.map((j) => j + at),
    notes: s.notes.map((q) => ({ ...q, index: q.index + at })),
  };
}

/** Gives a placed site its ground height. */
export function settleSite(s: SitePlan, y: number): void {
  const d = y - s.y;
  s.y = y;
  for (const b of s.buildings) b.y += d;
  for (const q of s.props) q.y += d;
}

/** Which sites a stage gets, and the road between them. */
export interface SiteSchedule {
  sites: { kind: SiteKind; o: SiteOptions }[];
  /** Road before each site, and after the last (m). */
  gaps: number[];
}

/** The least road before the first site, and between two (m). */
const FIRST_GAP = 130;
const GAP = 70;

/** Fills about `share` of a stage `length` m long. Its own stream: nothing else rolls it. */
export function scheduleSites(seed: number, biome: string, length: number, share: number): SiteSchedule {
  const kinds = SITE_KINDS[biome];
  const r = stream(seed, 0x517e5);
  const out: SiteSchedule = { sites: [], gaps: [] };
  if (!kinds?.length || share <= 0) return out;
  let sum = 0;
  let crossing = true;
  let last = -1;
  while (out.sites.length < 8) {
    let pickAt = r() * kinds.reduce((a, k) => a + k[1], 0);
    let kind = kinds[0][0];
    for (const [k, w] of kinds) if ((pickAt -= w) < 0) { kind = k; break; }
    // (Never the same way round twice running.)
    let way = Math.floor(r() * 4);
    if (way === last) way = (way + 1 + Math.floor(r() * 3)) % 4;
    last = way;
    const o: SiteOptions = { seed: Math.floor(r() * 2 ** 31), crossing, back: !!(way & 1), mirror: !!(way & 2) };
    const room = length - FIRST_GAP - GAP - out.sites.length * GAP - sum;
    let plan = planSite(kind, o);
    if (plan.xs.length > room) plan = planSite(kind, { ...o, small: (o.small = true) });
    if (plan.xs.length > room && out.sites.length) break;
    // One more only if that comes nearer to the share asked for.
    if (out.sites.length && Math.abs(sum + plan.xs.length - share * length) > Math.abs(sum - share * length)) break;
    out.sites.push({ kind, o });
    sum += plan.xs.length;
    if (plan.tracks.some((t) => t.crosses)) crossing = false;
  }
  const spare = Math.max(0, length - sum - FIRST_GAP - GAP * out.sites.length);
  const parts = out.sites.map(() => 0.3 + r()).concat(0.3 + r());
  const all = parts.reduce((a, v) => a + v, 0);
  out.gaps = parts.map((v, k) => (k === 0 ? FIRST_GAP : GAP) + (spare * v) / all);
  return out;
}

// ---------------------------------------------------------------- asked by the stage
/** The site whose ground (grown by `pad` m) holds (x, z), if any. */
export function siteAt(sites: readonly SitePlan[], x: number, z: number, pad = 0): SitePlan | null {
  for (const s of sites) if ((x - s.claim.x) ** 2 + (z - s.claim.z) ** 2 < (s.claim.hw + s.claim.hd + pad) ** 2 && outside(s.claim, x, z) <= pad) return s;
  return null;
}

/** The land `h` at (x, z) brought to the sites' level on their ground and eased in round it. `rims`: how far out, per site. */
export function siteGround(sites: readonly SitePlan[], rims: readonly number[], x: number, z: number, h: number): number {
  let sum = 0;
  let k = 0;
  let most = 0;
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    const reach = s.claim.hw + s.claim.hd + rims[i];
    if ((x - s.claim.x) ** 2 + (z - s.claim.z) ** 2 > reach * reach) continue;
    const w = 1 - smoothstep(0, rims[i], outside(s.claim, x, z));
    if (w >= 1) return s.y;
    if (w <= 0) continue;
    const f = w / (1 - w);
    sum += s.y * f;
    k += f;
    most = Math.max(most, w);
  }
  return k ? h + (sum / k - h) * most : h;
}
