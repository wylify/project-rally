// Industrial and harbor sites: a generated works (worksPlan.ts) set down whole
// inside a generated stage: its driven line becomes that part of the stage's
// road, its ground part of the land (docs/industry-rework-plan.md).
// Data only, no meshes: siteScene.ts draws it.
//
// A site is written in its own frame: the road enters at (0, 0) heading +z and
// the driver's right is -x. Its heights are known once it has a place: `settle`.

import { after } from './worksInland';
import { overOf } from './worksInlandShapes';
import type { RoadKind } from './features';
import { clamp, stream } from './noise';
import { severityOf } from './roadgen';
import type { PaceNote } from './stage';
import type { SiteBuilding, SiteKind, SiteWorks } from './siteTypes';
import type { SiteGood, SiteStyle } from './siteYard';
import { Floors } from './worksFloors';
import type { Spiral } from './worksFloors';
import { HILL_GRADE, SoftLand, WorksLand, lift, moveParts, padY, softened, terraceHeights, reliefFor, reliefOn } from './worksGround';
import type { Lifted, Parts, Relief, ReliefPlan } from './worksGround';
import { LEAD, planWorks, sharedSpaces, spacesOf, type Works } from './worksPlan';
import { PitField, movePit, pitStone } from './worksPit';
import type { PitPlan } from './worksPit';
import type { SampleIndex } from './worksProgress';
import { HARBOR, ONCE, QUAY } from './worksHarborKinds';
import { moveHarbor } from './worksHarborWater';
import type { HarborPlace, HarborWater } from './worksHarborWater';

/** A deck's structure under its road (m). */
export const DECK_THICK = 0.55;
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
  /** The same for the camera: only what stands as high as it does. */
  view: [number[], number[]];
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
  /** Its floors, steps, markers and all that stands on them, at their heights (once settled). */
  works: SiteWorks;
  /** All it is made of, heights over the ground of its terraces. */
  parts: Parts;
  /** Ways past the markers that were shut with something solid, and what those left open save (s). */
  past: { shut: number; open: number[] };
  /** Every piece of ground and building: what is its own. */
  rects: SiteRect[];
  /** Samples (from its first) at the gates. */
  gates: [number, number];
  /** Heights of its terraces; of its ground where the road comes in and goes out. */
  H: number[];
  yIn: number;
  yOut: number;
  /** Which floor lies where, and how the land runs up to it (once settled). */
  floors: Floors | null;
  land: WorksLand | null;
  soft: SoftLand | null;
  /** All of it at its height. */
  lifted: Lifted | null;
  /** A quarry's pit: its plan (samples from the site's first), and its ground once settled. */
  pit?: PitPlan;
  hills: boolean;
  /** The hills made for it. */
  relief?: Relief | null;
  field?: PitField;
  /** Finds the sample of its way nearest a point. */
  samples?: SampleIndex;
  /** Works at the water: where that is, and (once settled) the sea bed before its quay. */
  harbor?: HarborPlace;
  water?: HarborWater;
}

export interface SiteOptions {
  seed: number;
  /** Metres of way, about. */
  len: number;
  /** Turned over left to right. */
  mirror?: boolean;
  /** Spaces of the works already on the stage. */
  others?: readonly (readonly string[])[];
  /** Built up and down a hill. */
  hills?: boolean;
  /** Works at the water: metres from the road in to the shore. */
  shore?: number;
  /** With the inland landscape's own spaces: rock beside the way, one stretch more to go flat out (worksInland.ts). */
  inland?: boolean;
}

/** The kinds of works each landscape builds, with their odds. A new kind: worksKinds.ts, and its odds here. */
export const SITE_KINDS: Record<string, [SiteKind, number][]> = {
  ironworks: [['steelworks', 1], ['brickworks', 1], ['scrapyard', 1], ['warehouse', 1], ['quarry', 1.1], ['power', 1.1], ['foundry', 1], ['cement', 1.35], ['mill', 1], ['sawmill', 1], ['modern', 1.15], ['ruin', 1], ['railyard', 1.05]],
  docks: [['terminal', 3], ['brickquay', 2.4], ['drydock', 2.2], ['ship', 2.2], ['warehouse', 1], ['scrapyard', 0.8], ['brickworks', 0.5], ['steelworks', 0.5], ['quarry', 0.4]],
};

// ---------------------------------------------------------------- a works as a site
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
  // (Asked a hundred thousand times for every stage.)
  const c = Math.cos(r.rot);
  const s = Math.sin(r.rot);
  const a = Math.abs((x - r.x) * c - (z - r.z) * s) - r.hw;
  const b = Math.abs((x - r.x) * s + (z - r.z) * c) - r.hd;
  return a <= 0 ? Math.max(0, b) : b <= 0 ? a : Math.hypot(a, b);
}

/** A site of `kind` in its own frame. The same options always give the same site; null if none can be made (hardly ever). */
export function planSite(kind: SiteKind, o: SiteOptions): SitePlan | null {
  const w = planWorks({ kind, ...o });
  if (!w) return null;
  const { way, closed, L } = w;
  const n = way.xs.length;
  const gates: [number, number] = [LEAD, n - 1 - LEAD];
  const lim = (list: number[]) => list.map((v, i) => (i < gates[0] || i > gates[1] ? OPEN : v));
  const names = L.used.filter((u) => u[0] !== '~').slice(1, -1);
  const [claim, rects] = groundOf(closed.parts, w.harbor ? [...w.harbor.wets, ...w.harbor.docks] : w.pit?.strips);
  const pit = w.pit?.plan;
  if (pit) names.splice(names.indexOf('pit'), 1, `pit(${pit.style}, ${Math.round(Math.max(pit.rim, pit.edges.length - 10) * pit.rise)} m: ${pit.moves.join(' ')})`);
  const s: SitePlan = {
    kind,
    variant: `${w.levels}, ${names.length} spaces: ${names.join(' ')}`,
    a: 0,
    b: n - 1,
    y: 0,
    xs: way.xs,
    zs: way.zs,
    heads: way.heads,
    hw: way.hw.map((v, i) => Math.min(v, 4.2 + Math.max(0, Math.min(i - 4, n - 5 - i)) * 0.06)),
    rise: way.up,
    left: lim(closed.left),
    right: lim(closed.right),
    view: [lim(closed.view[0]), lim(closed.view[1])],
    surf: way.xs.map((_, i) => (pit && i >= pit.from && i <= pit.to ? 'gravel' : 'concrete') as RoadKind),
    claim,
    buildings: closed.parts.buildings,
    props: closed.parts.props,
    tracks: [],
    edges: [],
    decks: [],
    halls: closed.halls,
    roofs: [],
    fence: closed.parts.fence,
    jumps: L.jumps.map((j) => way.at[j]),
    notes: callsOf(w, gates),
    seed: o.seed,
    hills: !!o.hills && !pit,
    goods: closed.parts.goods,
    style: styleOf(w),
    past: { shut: closed.shut, open: closed.open },
    works: { areas: [], steps: [], markers: [], loose: [], machines: [], wear: [], style: { markers: closed.markers, care: 0.5, seed: o.seed, ...(pit ? { stone: pitStone(o.seed).beds[0] } : {}), ...(w.k.wash ? { wash: w.k.wash } : {}) } },
    parts: closed.parts,
    rects,
    ...(pit ? { pit } : {}),
    ...(w.harbor ? { harbor: w.harbor } : {}),
    gates,
    H: [],
    yIn: 0,
    yOut: 0,
    floors: null,
    land: null,
    soft: null,
    lifted: null,
  };
  s.works.style.care = s.style!.care;
  s.roofs = roofsOf(s);
  return s;
}

const PAINT = [0xd8aa28, 0xd8aa28, 0xc85a34, 0x4f8a86, 0xb8bcb8, 0x5a86a8];
const STEEL = [0x5c6a70, 0x6a7466, 0x7a5a48, 0x59626a, 0x6e6a58];

function styleOf(w: Works): SiteStyle {
  const r = stream(w.brief.seed, 0x3ad9);
  const one = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
  const [lo, hi] = w.k.hall.care;
  return { fence: one(w.k.fence), paint: one(PAINT), steel: one(STEEL), name: w.k.names ? one(w.k.names) : Math.floor(r() * 7), care: lo + r() * (hi - lo) };
}

/** The rectangle all of it fits into, and each piece of its ground. */
function groundOf(p: Parts, more: readonly SiteRect[] = []): [SiteRect, SiteRect[]] {
  const rects: SiteRect[] = [...p.pads.map((q) => ({ x: q.x, z: q.z, rot: q.rot, hw: q.hw, hd: q.hd })), ...p.buildings.map((b) => ({ x: b.x, z: b.z, rot: b.rot, hw: b.w / 2, hd: b.d / 2 })), ...p.props.filter((q) => q.kind === 'heap').map((q) => ({ x: q.x, z: q.z, rot: q.rot, hw: q.w / 2, hd: q.d / 2 })), ...more];
  return [boundsOf(rects), rects];
}

/** The rectangle (square to the frame they are in) all of these fit into. */
export function boundsOf(rects: readonly SiteRect[]): SiteRect {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const q of rects) {
    const [c, s] = [Math.abs(Math.cos(q.rot)), Math.abs(Math.sin(q.rot))];
    const [ex, ez] = [q.hw * c + q.hd * s, q.hw * s + q.hd * c];
    [x0, x1, z0, z1] = [Math.min(x0, q.x - ex), Math.max(x1, q.x + ex), Math.min(z0, q.z - ez), Math.max(z1, q.z + ez)];
  }
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, rot: 0, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2 };
}

/** Underside of the board over a gate (m). */
export const GATE_H = 6;

/** The samples (from the site's first) where the road comes in through the fence and goes out again. */
export function gatesOf(s: SitePlan): [number, number] {
  return [s.gates[0] + 1, s.gates[1] - 1];
}

/** What hangs over the way: roofs, lintels, bridges, floors above. Heights over the way. */
function roofsOf(s: SitePlan): SiteRoofOver[] {
  const out: SiteRoofOver[] = [];
  const n = s.xs.length;
  for (const h of s.halls) {
    const b = s.buildings.find((q) => q.id === h.id)!;
    for (let i = h.a; i <= h.b; ) {
      // (In pieces, where the way climbs in it.)
      let top = s.rise[i];
      let e = i;
      while (e < h.b && Math.abs(s.rise[e + 1] - s.rise[i]) < 1.2) top = Math.max(top, s.rise[++e]);
      // (A ship's decks count as floors below; its ramps come up under the open sky.)
      out.push({ a: i, b: e, h: b.type === 'ferry' && b.floors!.length > 1 ? 12 : (s.rise[i] < -1.5 && b.basement ? 0 : b.h) - 0.6 - top, walled: true });
      i = e + 1;
    }
    for (const i of [h.a, h.b]) {
      const d = b.doors.find((q) => q.road && Math.abs(q.y - s.rise[i]) < 0.6);
      if (d) out.push({ a: Math.max(0, i - 1), b: Math.min(n - 1, i + 1), h: d.h, walled: false });
    }
  }
  for (const g of gatesOf(s)) out.push({ a: Math.max(0, g - 1), b: Math.min(n - 1, g + 1), h: GATE_H, walled: false });
  const span = (under: (i: number) => number) => {
    for (let i = 0; i < n; i++) {
      let h = under(i);
      if (h < 2 || h > 14) continue;
      let e = i;
      while (e + 1 < n && under(e + 1) >= 2 && under(e + 1) <= 14) h = Math.min(h, under(++e));
      out.push({ a: i, b: e, h, walled: false });
      i = e;
    }
  };
  for (const q of s.props)
    if (q.kind === 'bridge' || q.kind === 'pipe')
      span((i) => {
        if (Math.abs(s.xs[i] - q.x) + Math.abs(s.zs[i] - q.z) > q.w + q.d) return 0;
        const l = toLocal(q, s.xs[i], s.zs[i]);
        return Math.abs(l.x) < q.w / 2 && Math.abs(l.z) < q.d / 2 ? q.y - s.rise[i] : 0;
      });
  // What of the inland kinds passes over it (worksInlandShapes.ts).
  for (const g of s.goods ?? []) {
    const o = overOf(g);
    if (o) span((i) => {
      const l = toLocal(g, s.xs[i], s.zs[i]);
      return Math.abs(l.x) < o.hw && Math.abs(l.z) < o.hd + 0.6 ? g.y + o.y - s.rise[i] : 0;
    });
  }
  // Floors, ramps and the ground itself over a stretch below. (Pads differ by terrace only: as far as they lie over each other they are one.)
  const p = s.parts;
  const areas = p.floors.map((f) => ({ ...f }));
  const all = new Floors(areas, p.spirals);
  const buf: { y: number; area: number }[] = [];
  const over = s.xs.map((x, i) => {
    let h = 0;
    for (const f of all.all(x, s.zs[i], buf)) if (f.y > s.rise[i] + 2.2 && (!h || f.y - s.rise[i] - DECK_THICK < h)) h = f.y - s.rise[i] - DECK_THICK;
    return h;
  });
  span((i) => over[i]);
  return out;
}

/** The co-driver's calls: the corners, and what the way does between them. */
function callsOf(w: Works, gates: [number, number]): PaceNote[] {
  const out: PaceNote[] = [];
  const { way, L } = w;
  way.turns.forEach((t, k) => {
    const deg = Math.abs(t.deg);
    if (deg < 14) return;
    const note: PaceNote = { index: t.from, dir: t.deg > 0 ? 1 : -1, severity: severityOf(t.r), length: t.len };
    if (deg >= 150 && t.r < 24) {
      note.severity = 1;
      note.shape = 'hairpin';
    } else if (deg >= 75 && t.r < 15) {
      note.severity = 1;
      note.shape = 'square';
    } else if (deg < 40) note.severity = Math.min(6, severityOf(t.r) + 2) as PaceNote['severity'];
    else if (deg >= 120) note.long = true;
    const next = way.turns[k + 1];
    if (next && next.from - (t.from + t.len) < 18) note.into = true;
    out.push(note);
  });
  const call = (i: number, length: number, kind: NonNullable<PaceNote['kind']>, extra: string) => out.push({ index: Math.max(0, i), dir: 1, severity: 0, length, kind, extra });
  call(gates[0] - 4, 8, 'gate', `THROUGH GATE, ${w.k.name}`);
  let last = -99;
  for (const c of L.calls) {
    const i = (way.at[Math.min(c.at, way.at.length - 1)] ?? 0) - c.before;
    // (Two calls at once are one too many: the later one says more.)
    if (i - last < 14 && c.kind === 'hall') continue;
    call(i, c.length, c.kind, c.text);
    last = i;
  }
  return out.sort((p, q) => p.index - q.index);
}

// ---------------------------------------------------------------- into the world
/** Site `s` set down with its first sample at stage sample `at`, there (x, z) heading `h`. Heights are not known yet. */
export function placeSite(s: SitePlan, at: number, x: number, z: number, h: number): SitePlan {
  const f = { x, z, rot: h };
  const move = <T extends { x: number; z: number; rot: number }>(o: T): T => ({ ...o, ...toWorldAt(f, o.x, o.z), rot: o.rot + h });
  const pts = s.xs.map((px, i) => toWorldAt(f, px, s.zs[i]));
  const parts = moveParts(s.parts, f);
  return {
    ...s,
    a: at,
    b: at + s.xs.length - 1,
    xs: pts.map((p) => p.x),
    zs: pts.map((p) => p.z),
    heads: s.heads.map((v) => v + h),
    claim: move(s.claim),
    rects: s.rects.map(move),
    ...(s.pit ? { pit: movePit(s.pit, f) } : {}),
    ...(s.harbor ? { harbor: moveHarbor(s.harbor, f) } : {}),
    parts,
    buildings: parts.buildings,
    props: parts.props,
    goods: parts.goods,
    fence: parts.fence,
    works: { ...s.works },
    halls: s.halls.map((q) => ({ ...q, a: q.a + at, b: q.b + at })),
    roofs: s.roofs.map((q) => ({ ...q, a: q.a + at, b: q.b + at })),
    jumps: s.jumps.map((j) => j + at),
    notes: s.notes.map((q) => ({ ...q, index: q.index + at })),
  };
}

/** The heights its terraces want on the land `at(x, z)`, all of them over `lowest`. */
export function layOn(s: SitePlan, land: (x: number, z: number) => number, lowest = -Infinity, hills?: ReliefPlan | null): void {
  // (`hills`: found before, away from the game's own thread: endlessWorks.ts.)
  if (hills !== undefined) s.relief = hills && { ...hills, at: reliefOn(s.claim, hills) };
  else s.relief = s.hills ? reliefFor(s.parts, s.claim, stream(s.seed, 0x4e11)) : null;
  const soft = (s.soft = new SoftLand(s.claim, s.rects, land, lowest, s.relief, s.harbor ? QUAY : null));
  // (A quay lies as high over the sea as quays do, whatever the land.)
  if (s.harbor) s.H = s.parts.pads.length ? terraceHeights(s.parts, () => QUAY) : [];
  else s.H = terraceHeights(s.parts, (x, z) => softened([soft], x, z, land(x, z)), lowest, s.relief ? HILL_GRADE : undefined);
  const n = s.xs.length - 1;
  const y = (i: number) => padY(s.parts.pads[s.parts.on[i]], s.H, s.xs[i], s.zs[i]);
  s.yIn = y(0);
  s.yOut = y(n);
}

/** All of it moved up or down. */
export function shiftSite(s: SitePlan, dy: number): void {
  s.H = s.H.map((v) => v + dy);
  if (s.soft) s.soft.shift += dy;
  s.yIn += dy;
  s.yOut += dy;
}

/** Everything on it lifted to its height, and the land round it shaped: `land` as it was; `free` 0-1: how much a quarry may do to it beyond its rim. */
export function settleSite(s: SitePlan, land: (x: number, z: number) => number, free?: (x: number, z: number) => number): void {
  for (const _ of settleSteps(s, land, free));
}

/** `settleSite` bit by bit: a quarry's ground takes some 20 ms in all. */
export function* settleSteps(s: SitePlan, land: (x: number, z: number) => number, free?: (x: number, z: number) => number): Generator<void, void, void> {
  const p = s.parts;
  const l = lift(p, s.H);
  s.lifted = l;
  s.y = s.yIn;
  s.buildings = l.buildings;
  s.props = l.props;
  s.goods = l.goods;
  s.fence = l.fence;
  s.floors = new Floors(l.areas, l.spirals as Spiral[]);
  let pit: { field: PitField; y: number } | null = null;
  if (s.pit) {
    // (Its heights are over the yard the way comes from.)
    const y = s.H[p.pads[p.on[s.pit.from]].a];
    s.field = new PitField(s.pit, { xs: s.xs, zs: s.zs, hw: s.hw, up: p.up }, (x, z) => land(x, z) - y, free, true);
    yield* s.field.dig();
    yield;
    pit = { field: s.field, y };
  }
  s.land = new WorksLand(p.pads, s.H, l.areas, land, pit);
  s.works = { ...s.works, areas: l.areas, steps: l.steps, markers: l.markers, loose: l.loose, machines: l.machines, spirals: l.spirals };
  s.rise = s.xs.map((x, i) => {
    const want = padY(p.pads[p.on[i]], s.H, x, s.zs[i]) + p.up[i];
    // (Off the lip of a jump the way is where the car flies.)
    const fly = s.jumps.some((j) => i >= j - 2 && i <= j + 9);
    const y = s.floors!.at(x, s.zs[i], want + (fly ? 0.25 : 1.2));
    return (Math.abs(y - want) < (fly ? 0.9 : 1.6) ? y : want) - s.y;
  });
  s.works.wear = [];
  for (let i = s.gates[0]; i <= s.gates[1]; i += 2) {
    const bend = Math.abs(s.heads[Math.min(s.xs.length - 1, i + 5)] - s.heads[Math.max(0, i - 5)]);
    s.works.wear.push([s.xs[i], s.y + s.rise[i], s.zs[i], clamp(0.35 + bend * 0.9, 0, 1)]);
  }
}

/** Which sites a stage gets, and the road between them. */
export interface SiteSchedule {
  sites: { kind: SiteKind; o: SiteOptions }[];
  /** Road before each site, and after the last (m). */
  gaps: number[];
  /** How hilly the works and the roads between them are, 0 to 1. */
  hilly: number;
}

/** The least road before the first site, and between two (m). */
const FIRST_GAP = 130;
const GAP = 90;
/** Sizes of works (m of way), with their odds: few and long ones, a short one for a change. */
const SIZES: [number, number, number][] = [[420, 800, 0.7], [1000, 1500, 1.5], [1500, 2100, 4], [2100, 2700, 3.4], [2700, 3300, 1.8]];
/** Now and then one works takes all of the stage's share, up to this (m). */
const WHOLE: [number, number] = [0.16, 3400];
/** Less than this (m) left over goes to the works before it, where that can carry it. */
const REST = 900;

/** The longest way a kind can carry without showing the same thing again and again (m); left out: `MOST_ELSE`. */
const MOST: Partial<Record<SiteKind, number>> = { quarry: 2600, ruin: 2400, foundry: 2400, cement: 2500, terminal: 2400, drydock: 2400, brickquay: 1800, ship: 1500 };
const MOST_ELSE = 3400;
export const mostOf = (kind: SiteKind): number => MOST[kind] ?? MOST_ELSE;

/** Kinds that want room (m of way): in a shorter quarry there is one way down, across and up. */
export const LEAST: Partial<Record<SiteKind, number>> = { quarry: 560, power: 460, cement: 560, railyard: 460, modern: 460, terminal: 560, drydock: 620, brickquay: 460, ship: 620 };

/** Fills about `share` of a stage `length` m long. Its own stream: nothing else rolls it. `fixed`: these works, in this order.
 *  `wish`: chosen by the player (builder.ts): the share as it is, and mostly those kinds. */
export function scheduleSites(seed: number, biome: string, length: number, share: number, fixed?: readonly SiteKind[], wish?: { kinds?: readonly SiteKind[] }): SiteSchedule {
  const kinds = SITE_KINDS[biome];
  // (The same number gives other works in each landscape.)
  const r = stream(seed, biome === 'docks' ? 0x2d0c5 : 0x517e5);
  const out: SiteSchedule = { sites: [], gaps: [], hilly: 0 };
  const inland = biome === 'ironworks';
  if (!kinds?.length || share <= 0) return out;
  // More of a stage in works on some, more open land on others.
  const goal = fixed ? length * share : length * (wish ? clamp(share * (0.96 + r() * 0.08), 0.4, 0.95) : clamp(share * (0.98 + r() * 0.3), 0.6, 0.92));
  let sum = 0;
  let last = -1;
  const have: string[][] = [];
  // How hilly it is there: some stages lie on the flat, on others hardly any works does.
  const hq = stream(seed, 0x4e12);
  const hilly = (out.hilly = hq());
  const hills = () => hq() < (hilly < 0.22 ? 0 : hilly < 0.55 ? 0.55 : 0.9);
  const whole = !fixed && r() < WHOLE[0];
  let missed = 0;
  while (out.sites.length < (fixed?.length ?? 9) && missed < (sum < length * 0.5 ? 16 : 6)) {
    const k = out.sites.length;
    const room = length - FIRST_GAP - GAP * (k + 1) - sum;
    // (Of a given list a quarry gets the largest part.)
    const parts = fixed?.slice(k).map((q) => (q === 'quarry' ? 1.7 : 1));
    const left = parts ? ((goal - sum) * parts[0]) / parts.reduce((a, v) => a + v, 0) : goal - sum;
    if (!fixed && (left < (k ? 420 : 240) || room < 260)) break;
    // Neighbours of another kind, and of another size.
    const used = out.sites.map((s) => s.kind);
    const kind = fixed?.[k] ?? (wish?.kinds ? wished(kinds, wish.kinds, used, Math.min(left * 1.15, room), r()) : null) ?? pickOdds(kinds.map(([q, w]) => [q, q === used[k - 1] || (ONCE.has(q) && used.includes(q)) || Math.min(left * 1.15, room) < (LEAST[q] ?? 0) ? 0 : (w * (inland ? after(used[k - 1], q) : 1)) / (1 + 5 * used.filter((u) => u === q).length)] as const), r());
    let size = pickOdds(SIZES.map(([lo, , w], i) => [i, i === last || lo > Math.min(left * 1.15, room) ? 0 : w] as const), r());
    if (!fixed && size < 0) size = 0;
    const [lo, hi] = SIZES[Math.max(0, size)];
    let len = fixed ? left * (0.75 + r() * 0.5) : lo + r() * (hi - lo);
    // (A dry dock that is the whole of a stage has more to show.)
    if (fixed && HARBOR.has(kind)) len = clamp(len, 640, kind === 'drydock' && fixed.length === 1 ? 1750 : 1300);
    // (One that is nearly all of the stage; the last one fills what is left, never a scrap of it.)
    if (whole && !k) len = Math.min(left, WHOLE[1]);
    if (!fixed && left - len < REST) len = clamp(left, 260, room);
    len = Math.max(Math.min(len, mostOf(kind)), LEAST[kind] ?? 0);
    // (A quarry is large wherever there is way enough for it: small ones are for a change.)
    if (kind === 'quarry' && Math.min(left, room) > 1050 && (r() < 0.78 || fixed)) len = clamp(len, 1050 + r() * 500, Math.min(left * 1.1, room, mostOf(kind)));
    last = size;
    // (Another one where it would have too much of a works that is there already.)
    let o!: SiteOptions;
    let plan: Works | null = null;
    const up = hills();
    for (let t = 0; t < (HARBOR.has(kind) ? 8 : 4); t++) {
      const v: SiteOptions = { seed: Math.floor(r() * 2 ** 31), len: Math.round(Math.min(len, Math.max(260, room)) * (1 - 0.12 * Math.min(5, missed))), mirror: r() < 0.5, others: have.slice(), hills: up || (kind === 'sawmill' && hilly > 0.12), ...(inland ? { inland } : {}) };
      // (Its way only: what closes it off is built where it is really laid.)
      const p = planWorks({ kind, ...v });
      if (!p) continue;
      [o, plan] = [v, p];
      if (!have.some((q) => sharedSpaces(spacesOf(p.L), q) > 1 / 3)) break;
    }
    // (None, or none short enough: another kind, and shorter.)
    if (!plan || (plan.way.xs.length > room + 60 && k)) {
      missed++;
      continue;
    }
    missed = 0;
    out.sites.push({ kind, o });
    have.push(spacesOf(plan.L));
    sum += plan.way.xs.length;
  }
  const spare = Math.max(0, length - sum - FIRST_GAP - GAP * out.sites.length);
  const parts = out.sites.map(() => 0.3 + r()).concat(0.3 + r());
  const all = parts.reduce((a, v) => a + v, 0);
  out.gaps = parts.map((v, k) => (k === 0 ? FIRST_GAP : GAP) + (spare * v) / all);
  return out;
}

/** One of the kinds the player asked for, taking turns; null: there is not way enough for any. */
export function wished(odds: readonly (readonly [SiteKind, number])[], want: readonly SiteKind[], used: readonly SiteKind[], room: number, q: number): SiteKind | null {
  const l = odds.filter(([k]) => want.includes(k) && (LEAST[k] ?? 0) <= room);
  if (!l.length) return null;
  const least = Math.min(...l.map(([k]) => used.filter((u) => u === k).length));
  return pickOdds(l.map(([k, w]) => [k, used.filter((u) => u === k).length > least || (l.length > 1 && k === used.at(-1)) ? 0 : w] as const), q);
}

/** Another kind for a works that found no room, or one more at the end: none that `not` rules out. */
export function spareKind(biome: string, seed: number, not: (k: SiteKind) => boolean): SiteKind | undefined {
  const all = SITE_KINDS[biome].map(([k]) => k);
  // (Of the inland landscape's many a different one each time.)
  const from = biome === 'ironworks' ? Math.abs(seed) % all.length : 0;
  return [...all.slice(from), ...all.slice(0, from)].find((k) => k !== 'quarry' && !not(k));
}

export function pickOdds<T>(list: readonly (readonly [T, number])[], q: number): T {
  let at = q * list.reduce((s, e) => s + e[1], 0);
  for (const [v, w] of list) if (w > 0 && (at -= w) < 0) return v;
  return (list.find((e) => e[1] > 0) ?? list[0])[0];
}

// ---------------------------------------------------------------- asked by the stage
/** How far (x, z) is from the ground of `s` (0 on it); from `most` on, just `most`. */
export function fromSite(s: Pick<SitePlan, 'claim' | 'rects'>, x: number, z: number, most: number): number {
  if (outside(s.claim, x, z) >= most) return most;
  let d = most;
  for (const r of s.rects) {
    if ((x - r.x) ** 2 + (z - r.z) ** 2 > (r.hw + r.hd + d) ** 2) continue;
    d = Math.min(d, outside(r, x, z));
    if (d <= 0) return 0;
  }
  return d;
}

/** The site whose ground (grown by `pad` m) holds (x, z), if any. */
export function siteAt(sites: readonly SitePlan[], x: number, z: number, pad = 0): SitePlan | null {
  for (const s of sites) if (fromSite(s, x, z, pad + 0.01) <= pad) return s;
  return null;
}

/** The underside of whatever hangs over (x, z) for one at height `level` (NaN: on the ground): a floor above, or the roof of a hall. */
export function overAt(s: SitePlan, x: number, z: number, level: number): number {
  if (!s.floors) return Infinity;
  const y = s.floors.at(x, z, Number.isNaN(level) ? NaN : level + 0.4);
  const from = (Number.isNaN(y) ? (Number.isNaN(level) ? s.y : level) : y) + 1.9;
  let top = Infinity;
  for (const f of s.floors.all(x, z)) if (f.y - DECK_THICK > from) {
    top = f.y - DECK_THICK;
    break;
  }
  for (const b of s.buildings) {
    // (A ship's decks are floors, and its open one is its roof.)
    if (!b.lane || b.y + b.h < from || (b.type === 'ferry' && b.floors!.length > 1)) continue;
    const p = toLocal(b, x, z);
    if (Math.abs(p.x) < b.w / 2 && Math.abs(p.z) < b.d / 2) top = Math.min(top, b.y + b.h - 0.6);
  }
  return top;
}

/** What works on the bare rock of a pit. */
const DIGGERS = new Set(['digger', 'dumper', 'drill', 'loader']);
/** Sets the machines of a pit on the ground as it has come out in the end; one that would hang over an edge or stand on a slope goes. */
export function settleGoods(s: SitePlan, ground: (x: number, z: number) => number): void {
  if (s.kind !== 'quarry' || !s.goods) return;
  s.goods = s.goods.filter((g) => {
    if (!DIGGERS.has(g.k)) return true;
    const spots = [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => {
      const p = toWorldAt(g, (a * g.w) / 2, (b * g.d) / 2);
      return ground(p.x, p.z);
    });
    const [lo, hi] = [Math.min(...spots), Math.max(...spots)];
    if (!(hi - lo < 0.5)) return false;
    // (So that no wheel or track hangs in the air.)
    g.y = lo + (hi - lo) * 0.3;
    return true;
  });
}
