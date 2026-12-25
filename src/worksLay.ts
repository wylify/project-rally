// The board a generated works is laid out on. Spaces (worksSpaces.ts) are put
// down one after the other, each in its own frame: the way comes in at (0, 0)
// heading +v, u runs to the driver's right. Whatever a space puts down is
// turned into the works' own frame here, checked against what is there
// already, and can be taken back.
//
// Heights are written over the ground of the pad a thing stands on: the pads
// themselves get their level only once the works lies on some land
// (worksGround.ts).

import type { SiteRect } from './sites';
import type { SiteGood } from './siteYard';
import type { SiteProp, SitePropKind } from './sites';
import type { BuildingType, BuildingLook, FloorKind, SiteArea, SiteBuilding, SiteDeck, SiteKind, SiteLoose, SiteMachine, SiteMarker, SiteRoof, SiteSpiral, SiteStep } from './siteTypes';
import { stream } from './noise';
import type { WayPt } from './worksRoute';

/** Something that stands on pad `p`: its heights are counted from there. */
export type On<T> = T & { p: number };

/** A piece of ground, level (a = b) or sloping from terrace a at its -z end to b at its +z end. */
export interface Pad extends SiteRect {
  a: number;
  b: number;
  space: number;
  /** The building that stands on it, or -1. */
  inside: number;
  /** It sees to its own edges (a cutting between walls). */
  closed: boolean;
  /** How far out the land eases to it (0: by how much it differs). */
  rim: number;
  kind: FloorKind;
}

export interface Claim extends SiteRect {
  y0: number;
  y1: number;
  terrace: number;
  space: number;
}

/** A floor: of a pad's own ground, or over or under it. `f0`, `f1`: on a sloping pad, how far along it lies. */
export interface Floor extends SiteArea {
  p: number;
  space: number;
}

export interface Cursor {
  x: number;
  z: number;
  h: number;
  up: number;
  terrace: number;
}

export interface Call {
  /** Way point it belongs to, and how many metres before it. */
  at: number;
  before: number;
  kind: 'hall' | 'ramp' | 'jump' | 'gate' | 'rails' | 'narrows';
  text: string;
  length: number;
}

/** How the buildings of a kind of works look. */
export interface HallStyle {
  looks: [BuildingLook, number][];
  roofs: [SiteRoof, number][];
  h: [number, number];
  floor: [FloorKind, number][];
  care: [number, number];
  working: number;
  /** What its buildings are for. */
  types: [BuildingType, number][];
}

/** What makes a kind of works. */
export interface WorksKind {
  kind: SiteKind;
  /** Name for the calls. */
  name: string;
  /** Spaces it is made of, with how gladly it takes each. */
  spaces: Record<string, number>;
  hall: HallStyle;
  /** Floors out of doors. */
  yard: [FloorKind, number][];
  /** What stands about, for filling space: names from `FILLS`. */
  fill: [string, number][];
  /** What stands about singly on open ground beside the way: goods with their odds (`stone`: a boulder). */
  strew: [string, number][];
  /** Markers it may use: solid ones, and ones that give. */
  hard: SiteMarker['kind'][];
  soft: SiteMarker['kind'][];
  /** Times the usual size of yards and halls, and half the width of the way. */
  size: number;
  width: number;
  /** 0..1: how much gets built round the way. */
  dense: number;
  /** Share of the way under a roof it aims for. */
  indoors: number;
  fence: ('panels' | 'brick' | 'sheet' | 'mesh')[];
  /** Digs into the land: big steps in level are meant. */
  digs?: boolean;
  // ---- the inland kinds' own (worksInland.ts); left out: as ever
  /** Odds for how many floors it uses. */
  levels?: ['flat' | 'up' | 'under' | 'high', number][];
  /** What stands either side of the way in, what leans on its walls, what has to be driven round in its halls. */
  posts?: string[];
  lean?: [string, number][];
  stands?: string[];
  /** Machines at work in its halls. */
  work?: SiteMachine['kind'][];
  /** Which names it may bear over its gate (siteArt.ts). */
  names?: number[];
  /** Colour laid over its open ground, 1 as it is. */
  wash?: [number, number, number];
  /** A quarry with a haul road to go flat out on. */
  haul?: boolean;
  /** Big things seen from afar, first ones first. */
  marks?: Mark[];
}

/** A big thing beside the works that tells from afar what it is: goods or a filling, how much ground it takes, how high. */
export interface Mark {
  k: string;
  w: [number, number];
  d: [number, number];
  h: [number, number];
  floor?: FloorKind;
  odds?: number;
}

export type Rng = () => number;
export const pick = <T>(a: readonly T[], q: number): T => a[Math.min(a.length - 1, Math.floor(q * a.length))];
export function odds<T>(list: readonly (readonly [T, number])[], q: number): T {
  let at = q * list.reduce((s, e) => s + e[1], 0);
  for (const [v, w] of list) if ((at -= w) < 0) return v;
  return list[list.length - 1][0];
}

const LISTS = ['pts', 'pads', 'claims', 'floors', 'buildings', 'props', 'goods', 'markers', 'steps', 'loose', 'machines', 'spirals', 'calls', 'ties', 'digs', 'used', 'jumps', 'drops', 'wets', 'docks'] as const;

export class Lay {
  pts: (WayPt & { p: number })[] = [];
  pads: Pad[] = [];
  claims: Claim[] = [];
  floors: Floor[] = [];
  buildings: On<SiteBuilding>[] = [];
  props: On<SiteProp>[] = [];
  goods: On<SiteGood>[] = [];
  markers: On<SiteMarker>[] = [];
  steps: On<SiteStep>[] = [];
  loose: On<SiteLoose>[] = [];
  machines: On<SiteMachine>[] = [];
  spirals: On<SiteSpiral & { kind: FloorKind; inside: number }>[] = [];
  calls: Call[] = [];
  /** Terraces that have to be on one level, and ones a fixed way under another. */
  ties: [number, number][] = [];
  digs: { from: number; to: number; dy: number }[] = [];
  /** Names of the spaces put down, in order. */
  used: string[] = [];
  /** Way points at the lip of a jump. */
  jumps: number[] = [];
  /** Where a car comes down: kept clear. */
  drops: SiteRect[] = [];
  /** Water of a harbor's own, and docks pumped dry (worksHarbor.ts). */
  wets: SiteRect[] = [];
  docks: SiteRect[] = [];
  /** The whole front: its middle on the quay's edge. */
  quay: SiteRect | null = null;
  terraces = 1;
  /** How one comes in (worksPlan.ts `wayIn`). */
  gates = 'yard';
  cur: Cursor = { x: 0, z: 0, h: 0, up: 0, terrace: 0 };
  /** The pad things are put on just now. */
  on = 0;
  /** -1: the space is put down turned over, its right to the driver's left. */
  s: 1 | -1 = 1;
  /** Metres under (-) the level it started from (dug ground). */
  depth = 0;
  /** This works' own marker kinds. */
  hard: SiteMarker['kind'][] = ['concrete'];
  soft: SiteMarker['kind'][] = ['cones'];
  private id = 0;

  /** `k`: what it is made of just here (a long works has quarters, worksParts.ts). */
  constructor(readonly r: Rng, public k: WorksKind) {}

  // ------------------------------------------------------------ taking back
  mark_(): () => void {
    const n = LISTS.map((q) => (this[q] as unknown[]).length);
    const cur = { ...this.cur };
    const { terraces, on, depth, id } = this;
    return () => {
      this.depth = depth;
      this.id = id;
      LISTS.forEach((q, i) => ((this[q] as unknown[]).length = n[i]));
      this.cur = { ...cur };
      this.terraces = terraces;
      this.on = on;
    };
  }

  // ------------------------------------------------------------ frames
  get space(): number {
    return this.used.length - 1;
  }

  /** Sine and cosine of the heading last asked for: asked thousands of times for the same one. */
  private turned = NaN;
  private sin = 0;
  private cos = 1;

  /** (u right, v ahead) of the space's way in, in the works' frame. */
  at(u: number, v: number): { x: number; z: number } {
    const { x, z, h } = this.cur;
    u *= this.s;
    if (h !== this.turned) (this.turned = h), (this.sin = Math.sin(h)), (this.cos = Math.cos(h));
    const { sin: s, cos: c } = this;
    return { x: x - c * u + s * v, z: z + s * u + c * v };
  }

  rect(u0: number, v0: number, u1: number, v1: number): SiteRect {
    return { ...this.at((u0 + u1) / 2, (v0 + v1) / 2), rot: this.cur.h, hw: Math.abs(u1 - u0) / 2, hd: Math.abs(v1 - v0) / 2 };
  }

  /** Random between a and b. */
  n(a: number, b: number): number {
    return a + this.r() * (b - a);
  }

  seed(): number {
    return Math.floor(this.r() * 1e6);
  }

  // ------------------------------------------------------------ room
  /** Is this ground (from `lo` to `hi` over the pad) nobody's yet? Same ground at other heights ties the terraces together. */
  claim(u0: number, v0: number, u1: number, v1: number, lo = -0.6, hi = 5.2, slope = false): boolean {
    const o = this.rect(u0, v0, u1, v1);
    return this.claimRect(o, lo, hi, slope);
  }

  claimRect(o: SiteRect, lo: number, hi: number, slope = false, terrace = this.cur.terrace): boolean {
    const small = { ...o, hw: o.hw - 0.3, hd: o.hd - 0.3 };
    const ties: [number, number][] = [];
    for (const c of this.claims) {
      if (c.space === this.space || !overlap(small, c)) continue;
      if (lo < c.y1 - 0.01 && hi > c.y0 + 0.01) return false;
      if (slope || c.terrace < 0) return false;
      if (c.terrace !== terrace) ties.push([c.terrace, terrace]);
    }
    if (ties.length && this.k.digs) return false;
    this.ties.push(...ties);
    this.claims.push({ ...o, y0: lo, y1: hi, terrace: slope ? -1 : terrace, space: this.space });
    return true;
  }

  // ------------------------------------------------------------ ground and floors
  private poly(o: SiteRect): [number, number][] {
    const [s, c] = [Math.sin(o.rot), Math.cos(o.rot)];
    const p = (a: number, b: number): [number, number] => [o.x + a * c + b * s, o.z - a * s + b * c];
    return [p(-o.hw, -o.hd), p(-o.hw, o.hd), p(o.hw, o.hd), p(o.hw, -o.hd)];
  }

  floorAt(o: SiteRect, up: number, kind: FloorKind, inside: number, level: number): Floor {
    const f: Floor = { id: this.floors.length, poly: this.poly(o), y: up, gx: 0, gz: 0, kind, films: [], inside, level, p: this.on, space: this.space };
    this.floors.push(f);
    return f;
  }

  /** Level ground with its floor. Things put down next stand on it. */
  pad(u0: number, v0: number, u1: number, v1: number, kind: FloorKind, o: { inside?: number; closed?: boolean; rim?: number; bare?: boolean } = {}): number {
    const q = this.rect(u0, v0, u1, v1);
    this.on = this.pads.length;
    this.pads.push({ ...q, a: this.cur.terrace, b: this.cur.terrace, space: this.space, inside: o.inside ?? -1, closed: !!o.closed, rim: o.rim ?? 0, kind });
    if (!o.bare) this.floorAt(q, 0, kind, o.inside ?? -1, 0);
    return this.on;
  }

  /** Sloping ground along v, on to a new terrace. `dy`: that much lower or higher in any case (dug ground). */
  slope(u0: number, v0: number, u1: number, v1: number, kind: FloorKind, dy: number | null = null, rim = 0): number {
    const from = this.cur.terrace;
    const to = this.terraces++;
    if (dy !== null) {
      this.digs.push({ from, to, dy });
      this.depth += dy;
    }
    const q = this.rect(u0, v0, u1, v1);
    this.on = this.pads.length;
    this.pads.push({ ...q, a: from, b: to, space: this.space, inside: -1, closed: false, rim, kind });
    // (In strips: eased in and out. Their heights come with the terraces'.)
    for (let i = 0; i < EASE.length - 1; i++) this.floorAt(this.rect(u0, v0 + (v1 - v0) * EASE[i][0], u1, v0 + (v1 - v0) * EASE[i + 1][0]), 0, kind, -1, 0);
    this.cur.terrace = to;
    return this.on;
  }

  /** A floor above (or under) the pad. */
  deck(u0: number, v0: number, u1: number, v1: number, up: number, kind: FloorKind, inside = -1): Floor {
    return this.floorAt(this.rect(u0, v0, u1, v1), up, kind, inside, Math.sign(up) * Math.max(1, Math.round(Math.abs(up) / 5.2)));
  }

  /** A ramp along v from height `y0` to `y1` over the pad. */
  ramp(u0: number, v0: number, u1: number, v1: number, y0: number, y1: number, kind: FloorKind, inside = -1): void {
    const len = v1 - v0;
    const high = Math.max(Math.abs(y0), Math.abs(y1));
    const level = (y0 + y1 < 0 ? -1 : 1) * Math.max(1, Math.round(high / 5.2));
    for (let i = 0; i < EASE.length - 1; i++) {
      const [a, b] = [EASE[i], EASE[i + 1]];
      const q = this.rect(u0, v0 + len * a[0], u1, v0 + len * b[0]);
      const f = this.floorAt(q, 0, kind, inside, level);
      const [h0, h1] = [y0 + (y1 - y0) * a[1], y0 + (y1 - y0) * b[1]];
      tilt(f, q, len > 0 ? h0 : h1, len > 0 ? h1 : h0);
    }
  }

  // ------------------------------------------------------------ the way
  /** On to (u, v), turning there with radius r. */
  to(u: number, v: number, r = 14, o: { hw?: number; up?: number } = {}): this {
    const p = this.at(u, v);
    const last = this.pts[this.pts.length - 1];
    this.pts.push({ ...p, r, hw: o.hw ?? last?.hw ?? 4.2, up: o.up ?? this.cur.up, space: this.space, p: this.on });
    if (o.up !== undefined) this.cur.up = o.up;
    return this;
  }

  /** The way out: (u, v), heading `deg` to the right of the way in. */
  exit(u: number, v: number, deg = 0): true {
    const p = this.at(u, v);
    this.cur = { ...this.cur, ...p, h: this.cur.h - (this.s * deg * Math.PI) / 180 };
    const last = this.pts[this.pts.length - 1];
    if (!last || Math.hypot(last.x - p.x, last.z - p.z) > 0.4) this.pts.push({ ...p, r: 14, hw: last?.hw ?? 4.2, up: this.cur.up, space: this.space, p: this.on });
    return true;
  }

  call(kind: Call['kind'], text: string, before = 14, length = 20): void {
    this.calls.push({ at: this.pts.length, before, kind, text, length });
  }

  // ------------------------------------------------------------ things
  /** A building over the rectangle. With `solid` nothing goes through it. */
  building(u0: number, v0: number, u1: number, v1: number, h: number, o: Partial<SiteBuilding> = {}): On<SiteBuilding> {
    const q = this.rect(u0, v0, u1, v1);
    const st = this.k.hall;
    const look = o.look ?? odds(st.looks, this.r());
    const care = look === 'modern' ? 0.95 : look === 'ruin' ? this.n(0.25, 0.5) : this.n(st.care[0], st.care[1]);
    const b: On<SiteBuilding> = { id: this.id++, x: q.x, z: q.z, y: 0, rot: q.rot, w: q.hw * 2, d: q.hd * 2, h, look, roof: odds(st.roofs, this.r()), storeys: look !== 'steel' && h > 7.5 ? Math.max(1, Math.round(h / 4.2)) : 1, care, working: this.r() < st.working, doors: [], decks: [], lane: null, seed: this.seed(), p: this.on, ...o };
    // (By its own seed: nothing else is rolled differently for it.)
    b.type ??= b.look === 'ruin' ? 'ruin' : odds(st.types, stream(b.seed, 0x7e9)());
    this.buildings.push(b);
    return b;
  }

  /** A hall the way goes through: walls and roof over a pad of its own. */
  hall(u0: number, v0: number, u1: number, v1: number, h: number, o: Partial<SiteBuilding> = {}, floor?: FloorKind): On<SiteBuilding> {
    const kind = floor ?? odds(this.k.hall.floor, this.r());
    const id = this.id;
    const p = this.pad(u0, v0, u1, v1, kind, { inside: id });
    const b = this.building(u0, v0, u1, v1, h, { storeys: 1, floors: [{ y: 0, kind }], ...o });
    b.p = p;
    return b;
  }

  /** Tells building `b` of an upper floor or ramp in it, as the kit draws it. (Its rails are the works' own markers.) */
  into(b: SiteBuilding, u0: number, v0: number, u1: number, v1: number, y0: number, y1: number, kind?: FloorKind): void {
    if (y0 !== y1) {
      // In the same strips as the floor under the wheels (`ramp`).
      for (let i = 0; i < EASE.length - 1; i++) this.deckIn(b, u0, v0 + (v1 - v0) * EASE[i][0], u1, v0 + (v1 - v0) * EASE[i + 1][0], y0 + (y1 - y0) * EASE[i][1], y0 + (y1 - y0) * EASE[i + 1][1]);
      return;
    }
    this.deckIn(b, u0, v0, u1, v1, y0, y1);
    if (kind && !b.floors?.some((f) => Math.abs(f.y - y0) < 0.3)) (b.floors ??= []).push({ y: y0, kind });
  }

  private deckIn(b: SiteBuilding, u0: number, v0: number, u1: number, v1: number, y0: number, y1: number): void {
    const q = this.rect(u0, v0, u1, v1);
    const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
    const [dx, dz] = [q.x - b.x, q.z - b.z];
    // (Quarter turns only: the building's frame may be turned against the space's.)
    const turn = ((Math.round((q.rot - b.rot) / (Math.PI / 2)) % 4) + 4) % 4;
    const d: SiteDeck = { x: dx * c - dz * s, z: dx * s + dz * c, w: turn % 2 ? q.hd * 2 : q.hw * 2, d: turn % 2 ? q.hw * 2 : q.hd * 2, y0, y1, rails: 0 };
    if (turn === 2) [d.y0, d.y1] = [y1, y0];
    b.decks.push(d);
  }

  prop(kind: SitePropKind, u: number, v: number, w: number, d: number, h: number, o: Partial<SiteProp> = {}): On<SiteProp> {
    const q: On<SiteProp> = { kind, ...this.at(u, v), y: 0, w, d, h, seed: this.seed(), p: this.on, ...o, rot: this.cur.h + this.s * (o.rot ?? 0) };
    this.props.push(q);
    return q;
  }

  /** Goods as siteGoods.ts draws them; `rot` against the way in. */
  good(k: string, u: number, v: number, w: number, h: number, d: number, rot = 0, y = 0, solid = true): void {
    const q = this.at(u, v);
    this.goods.push({ k, x: q.x, y, z: q.z, rot: this.cur.h + this.s * rot, w, h, d, seed: this.seed(), solid, p: this.on });
  }

  line(kind: SiteMarker['kind'], pts: [number, number][], up: number | number[] = 0, solid = HARD.has(kind)): void {
    this.markers.push({ kind, solid, p: this.on, pts: pts.map(([u, v], i) => { const q = this.at(u, v); return [q.x, typeof up === 'number' ? up : up[i], q.z]; }) });
  }

  things(kind: SiteLoose['kind'], u: number, v: number, n = 1, up = 0, rot = this.r() * 3): void {
    this.loose.push({ kind, ...this.at(u, v), y: up, rot: this.cur.h + rot, n, seed: this.seed(), p: this.on });
  }

  machine(kind: SiteMachine['kind'], u: number, v: number, w: number, d: number, h: number, up = 0, to: [number, number, number] | null = null): void {
    const t = to ? this.at(to[0], to[1]) : null;
    this.machines.push({ kind, ...this.at(u, v), y: up, rot: this.cur.h, w, d, h, to: t ? [t.x, to![2], t.z] : null, seed: this.seed(), p: this.on });
  }

  /** An upright wall between two levels of ground, its top and foot over the pad. */
  wall(pts: [number, number][], top: [number, number], foot: [number, number], kind: SiteStep['kind'] = 'wall'): void {
    this.steps.push({ pts: pts.map(([u, v]) => { const q = this.at(u, v); return [q.x, q.z]; }), top, foot, kind, p: this.on });
  }
}

/** Markers that stop a car. */
export const HARD = new Set<SiteMarker['kind']>(['concrete', 'rail', 'tires', 'berm', 'chain', 'kerb']);

/** A slope eased in and out, as [share of the way, share of the height]. */
export const EASE: [number, number][] = [[0, 0], [0.1, 0.035], [0.22, 0.14], [0.78, 0.86], [0.9, 0.965], [1, 1]];

/** Share of the height at `t` of the way along a slope. */
export function eased(t: number): number {
  t = Math.max(0, Math.min(1, t));
  let i = 0;
  while (i < EASE.length - 2 && t > EASE[i + 1][0]) i++;
  const [a, b] = [EASE[i], EASE[i + 1]];
  return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
}

/** Tilts the floor over rectangle `q` from `h0` at its -z end to `h1` at its +z end. */
export function tilt(f: Pick<SiteArea, 'poly' | 'y' | 'gx' | 'gz'>, q: SiteRect, h0: number, h1: number): void {
  const g = (h1 - h0) / (2 * q.hd);
  f.gx = g * Math.sin(q.rot);
  f.gz = g * Math.cos(q.rot);
  const [x, z] = f.poly[0];
  f.y = (h0 + h1) / 2 + f.gx * (x - q.x) + f.gz * (z - q.z);
}

/** Do two turned rectangles overlap? */
export function overlap(a: SiteRect, b: SiteRect): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const far = a.hw + a.hd + b.hw + b.hd;
  if (dx * dx + dz * dz > far * far) return false;
  // Seen along the sides of the one, then of the other. (Asked a million times for every stage.)
  const [ca, sa, cb, sb] = [Math.cos(a.rot), Math.sin(a.rot), Math.cos(b.rot), Math.sin(b.rot)];
  const c = Math.abs(ca * cb + sa * sb);
  const n = Math.abs(sa * cb - ca * sb);
  return (
    Math.abs(dx * ca - dz * sa) < a.hw + b.hw * c + b.hd * n &&
    Math.abs(dx * sa + dz * ca) < a.hd + b.hw * n + b.hd * c &&
    Math.abs(dx * cb - dz * sb) < b.hw + a.hw * c + a.hd * n &&
    Math.abs(dx * sb + dz * cb) < b.hd + a.hw * n + a.hd * c
  );
}
