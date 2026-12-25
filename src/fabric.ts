// The fabric of a full landscape (era 2): plots laid out from the road where
// the density curve (districts.ts) says the land is built up. Rows of plots
// face the road, deeper rows stand behind them in the cores, side streets run
// on straight at the square turns, poles carry wires and lamps along the
// road, and connectors join plots to each other (pipes, gantries, walkways,
// wires, arcades, steps). Every plot stands on a level pad; where the land
// falls away under it, `drop` is the height of its retaining wall.
//
// Pure data, in world space; the set-piece modules decide what stands on a
// plot and draw it (WP3a, WP3, WP4). See docs/new-biomes-plan.md §1A.
//
// Deterministic: one stream per call (from the seed and the first sample),
// nothing read from any other generator, and nothing done for a landscape
// without a `family`.

import type { Biome, DistrictKind, Family } from './biomes';
import { CORE, onsenLook, type OnsenLook } from './districts';
import type { Fullness } from './districts';
import { densityAt, districtAt } from './districts';
import { FOOT_CLEAR, FOOT_DECK, FOOT_OFF, inFootbridge, type Footbridge } from './yards';
import { clamp, lerp, smoothstep, stream } from './noise';
import type { KerbRun } from './kerbRuns';
import { fitJapanStreets } from './japanStreets';
import { planSideStreet, streetBoxes, streetPlots, type Mouth, type StreetEnv } from './sideStreets';

const FABRIC_SALT = 0x0b1a5e77;
const STREET_SALT = 0x6a21c9d5;
const CLOSE_SALT = 0x4c7be213;
const CLOSE_OLD_SALT = 0x1d93f6a7;
/** How far back over the seam between two endless stretches a row is closed (m). */
const SEAM = 40;

/** What a plot is used for. */
export type PlotKind = 'building' | 'compound' | 'yard' | 'parking' | 'garden' | 'field' | 'empty';

export interface Plot {
  id: number;
  /** Road sample it faces, and which side of the road (+1 right, -1 left). */
  i: number;
  side: 1 | -1;
  /** 0: the front row on the road; 1, 2: rows behind. */
  row: number;
  x: number;
  z: number;
  /** Yaw of its front (local +z), which faces the road (as `Building.rot`). */
  rot: number;
  /** Frontage along the road (local x) and depth back from it (local z). */
  w: number;
  d: number;
  kind: PlotKind;
  storeys: number;
  /** Height of its level pad. */
  y: number;
  /** Pad height above the lowest ground under it: a retaining wall or plinth when over ~1.5 m. */
  drop: number;
  district: DistrictKind | null;
  density: number;
  seed: number;
  /** Town-layout-2: height of the pad's front over the street level in front of it
   *  (`street`: the road for the front row, the ground for the rows behind). Over
   *  PAD_STEP the plot gets steps (or a ramp) up from the street. */
  face?: number;
  street?: number;
  /** V1: it stands along a side street or at its end, not on the road (sideStreets.ts); `gateAt`: its gate, at this local x. */
  lane?: boolean;
  gateAt?: number;
  /** V1: how far its paving runs on past its two ends (kerbRuns.ts). */
  reach?: [number, number];
  /** Local x of a pole standing before the front, where the plot has steps (old quarters). */
  pole?: number;
  /** Onsen streets: the street's character, and which ends of its front row house stand free
   *  (1: the one further along the road, 2: the nearer one). */
  look?: OnsenLook;
  free?: number;
}

/** A pad front higher than this over its street gets steps or a ramp up to it. */
export const PAD_STEP = 0.45;
/** Districts whose front rows are closed (`closeRows`). */
const OLD_ROWS = new Set<string>(['oldtown', 'matsuri', 'onsenstreet']);
/** How much higher than the street in front a pad may stand without one (m). */
const PAD_LIFT = 1.2;
/** How far the ground may rise above a pad inside it, before the plot is cut back (m). */
const PAD_HILL = 1.4;

interface PadFit {
  y: number;
  depth: number;
  face: number;
  street: number;
}

/**
 * Town-layout-2 (playtest #5, #13): a pad fitted to the street, not to the
 * highest ground under it. It stands at most PAD_LIFT over the street in front
 * (a car park or yard all but level with it); where the land rises behind, the
 * plot is cut into the hill and made shallower, so the ground behind never
 * stands more than PAD_HILL over it. `lines` are the ground heights along lines
 * across the plot, front line first, `n` samples each, the lines `dep/(lines-1)`
 * apart. `roadY` is the road it faces (front row), else null.
 */
function fitPad(lines: { lo: number; hi: number; sum: number }[], n: number, dep: number, roadY: number | null, kind: PlotKind): PadFit | null {
  const front = lines[0];
  const gf = front.sum / n;
  const street = roadY ?? gf;
  const level = roadY === null ? gf : Math.max(gf, roadY - 0.4);
  const lift = kind === 'parking' || kind === 'yard' ? 0.3 : PAD_LIFT;
  let gmax = -Infinity;
  for (const l of lines) gmax = Math.max(gmax, l.hi);
  let y = Math.min(gmax, level + lift);
  // Not buried at the high end of its front, nor below the road it faces.
  y = Math.max(y, front.hi - 0.6);
  if (roadY !== null) y = Math.max(y, roadY - 0.4);
  y = Math.ceil(y * 2 - 0.4) / 2;
  const sp = dep / Math.max(1, lines.length - 1);
  // The depth that keeps the hill under y + PAD_HILL.
  const depthAt = (y: number): number => {
    for (let e = 1; e < lines.length; e++) {
      const top = y + PAD_HILL;
      if (lines[e].hi <= top) continue;
      const a = lines[e - 1].hi;
      const t = a >= top ? 0 : (top - a) / Math.max(1e-3, lines[e].hi - a);
      return (e - 1 + t) * sp;
    }
    return dep;
  };
  const least = Math.min(dep, 7);
  let depth = depthAt(y);
  if (depth < least) {
    // Too steep to cut back that far: raise the pad until a shallow plot fits.
    const e = Math.min(lines.length - 1, Math.ceil(least / sp));
    y = Math.max(y, Math.ceil((lines[e].hi - PAD_HILL) * 2) / 2);
    // (A slope that would need a plinth: it stays open land.)
    if (y - level > PAD_LIFT + 0.8) return null;
    depth = Math.max(least, depthAt(y));
  }
  return { y, depth: Math.min(dep, depth), face: y - street, street };
}

/** The use of a new plot (one draw, as before town-layout-2). */
function kindOfLot(r: () => number, fam: Family, kinds: Partial<Record<PlotKind, number>> | null): PlotKind {
  return pick(r, kinds ?? { building: 3, garden: 2, empty: 2, parking: fam === 'industrial' ? 1 : 0.3, field: fam === 'japan' ? 1.5 : 0 });
}

/** A side street running on straight from a square turn, closed off at its end. */
export interface Street {
  i: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  half: number;
  /** Height of the road where it leaves it. */
  y: number;
  /** Town-layout-2: its levels and how far it runs (townGround.ts `planStreets`, set after it is laid). */
  run?: StreetRun;
  /** V1: industry: the shape of its mouth and what it leads to (sideStreets.ts). */
  mouth?: Mouth;
  /** V2: a Japanese street: the houses along it and round its end, what stands at its end (japanStreets.ts). */
  homes?: Home[];
  solids?: { x: number; z: number; rot: number; hw: number; hd: number; y1: number }[];
  trees?: { x: number; z: number; y: number; h: number; kind: 'matsu' | 'maple' | 'sakura' }[];
  cars?: { x: number; z: number; y: number; rot: number }[];
}

/** A house on a Japanese side street: `w` wide, `d` deep, its floor at `y`, its front along local +z. */
export interface Home {
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  h: number;
  y: number;
  jp: 'machiya' | 'shop' | 'modern' | 'garage';
  seed: number;
}

/** A side street's planned surface: one level a metre from (x0, z0), at most about 1 in 8. */
export interface StreetRun {
  /** Where it leaves the road's edge (m along it). */
  mouth: number;
  /** Where it ends (m along it; its end building stands on the last metres before). */
  end: number;
  /** Surface height at each whole metre along it, 0..end. */
  lv: number[];
  /** Too steep to build: not drawn, not solid, nothing carved for it. */
  drop: boolean;
}

/** A pole beside the road: wires (Japan) or a lamp (industry). */
export interface Pole {
  i: number;
  side: 1 | -1;
  x: number;
  z: number;
  y: number;
  /** A line ends here: the unit direction its stay wire runs out in, away from the last span. */
  stay?: { x: number; z: number };
}

export type LinkKind = 'pipe' | 'conveyor' | 'walkway' | 'gantry' | 'wires' | 'arcade' | 'overpass' | 'steps';

/** One end of a connector: a plot or a pole, and the point it is fixed at. */
export interface End {
  /** V1: it ends over a roof or the open ground: closed off down to this height (linkEnds.ts). */
  cap?: number;
  plot?: number;
  pole?: number;
  x: number;
  z: number;
  y: number;
}

export interface Link {
  kind: LinkKind;
  a: End;
  b: End;
  /** It passes over the road: its underside stays at least this high. */
  over?: number;
  /** The road sample it stands at, for one that hangs on no plot or pole (a footbridge). */
  i?: number;
}

/** A spot for small things beside the road: parked cars, bins, vending machines, signs. */
export interface Slot {
  x: number;
  z: number;
  rot: number;
  kind: 'car' | 'small';
  plot: number;
}

export interface Fabric {
  plots: Plot[];
  streets: Street[];
  poles: Pole[];
  links: Link[];
  slots: Slot[];
  /** V1: industry: the pavement between the fronts (kerbRuns.ts). */
  kerbs?: KerbRun[];
  /** P1: Japan: road samples along its paved fronts (no verge is drawn over them). */
  fronts?: { side: 1 | -1; a: number; b: number }[];
}

/** What fabric needs of a road (Stage and EndlessTrack both have it). */
export interface FabricRoad {
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
  ys: ArrayLike<number>;
  dxs: ArrayLike<number>;
  dzs: ArrayLike<number>;
  halfAt(i: number): number;
  heightAt(x: number, z: number): number;
  distanceToRoad(x: number, z: number): number;
  nearestIndex(x: number, z: number): number;
  waterLevel: number | null;
}

// ------------------------------------------------------------------ styles

interface Style {
  /** Frontage, depth, setback from the road's edge, gap to the next plot (m). */
  front: [number, number];
  depth: [number, number];
  setback: [number, number];
  gap: [number, number];
  storeys: [number, number];
  kinds: Partial<Record<PlotKind, number>>;
}

const BASE: Record<Family, Style> = {
  industrial: { front: [18, 36], depth: [16, 30], setback: [3, 7], gap: [3, 10], storeys: [1, 3], kinds: { building: 5, compound: 1.5, yard: 1.2, parking: 0.6, empty: 1 } },
  japan: { front: [8, 15], depth: [9, 15], setback: [1.2, 3], gap: [0.8, 3], storeys: [1, 3], kinds: { building: 7, garden: 1, parking: 0.5, empty: 0.4 } },
  // (Not laid out by this file yet: the megacity's trial stages have their own plan, cityBlocks.ts.)
  megacity: { front: [12, 24], depth: [12, 24], setback: [2.6, 2.6], gap: [0.4, 1], storeys: [4, 20], kinds: { building: 1 } },
};

/** District tweaks to the family's style. */
const DISTRICT: Partial<Record<DistrictKind, Partial<Style>>> = {
  steelworks: { front: [32, 64], depth: [24, 44], storeys: [2, 5], kinds: { building: 5, compound: 1, yard: 1, empty: 0.8 } },
  warehouses: { front: [36, 70], depth: [22, 34], storeys: [2, 3] },
  scrapyard: { kinds: { yard: 4, compound: 1.5, building: 1, empty: 1 } },
  containers: { front: [26, 48], kinds: { yard: 5, building: 1 } },
  quay: { kinds: { yard: 3, building: 2, compound: 1 } },
  railyard: { setback: [6, 12], kinds: { yard: 3, building: 1.5, empty: 1.5 } },
  gasstation: { kinds: { parking: 2.5, building: 3, compound: 1 } },
  estate: { front: [7, 11], depth: [10, 14], setback: [2, 4], gap: [0, 1.5], storeys: [2, 2], kinds: { building: 8, garden: 1 } },
  machi: { front: [7, 13], depth: [10, 16], setback: [0.8, 2], gap: [0.3, 1.5], storeys: [2, 4], kinds: { building: 9, parking: 0.6, empty: 0.3 } },
  terraces: { front: [10, 18], kinds: { field: 5, building: 1.5, garden: 1 } },
  avenue: { setback: [4, 9], kinds: { garden: 3, building: 2, empty: 1 } },
  shrine: { front: [14, 28], depth: [16, 26], kinds: { compound: 3, garden: 2, building: 1 } },
  castle: { front: [9, 14], storeys: [2, 3] },
  onsen: { front: [10, 18], depth: [12, 18], storeys: [2, 3] },
  // Old-town (nipponOld.ts): narrow machiya fronts right on the street, samurai houses and gardens behind walls;
  // in festival a deeper front strip for the stalls and the crowd; the onsen street's ryokan tall and wide.
  oldtown: { front: [9, 16], depth: [11, 17], setback: [1.3, 1.8], gap: [0, 0.8], storeys: [2, 2], kinds: { building: 9, compound: 1.4, garden: 0.5, parking: 0.25 } },
  matsuri: { front: [9, 16], depth: [12, 18], setback: [1.4, 2.2], gap: [0, 0.8], storeys: [2, 2], kinds: { building: 9, compound: 0.6, parking: 1.1, empty: 0.4 } },
  onsenstreet: { front: [10, 17], depth: [12, 18], setback: [1.3, 2.0], gap: [0, 1.0], storeys: [3, 4], kinds: { building: 10, parking: 0.6, empty: 0.3 } },
};

function styleFor(f: Family, d: DistrictKind | null): Style {
  return { ...BASE[f], ...(d ? DISTRICT[d] : {}) };
}

function pick<K extends string>(r: () => number, w: Partial<Record<K, number>>): K {
  const keys = Object.keys(w) as K[];
  const total = keys.reduce((a, k) => a + (w[k] ?? 0), 0);
  let x = r() * total;
  for (const k of keys) if ((x -= w[k] ?? 0) <= 0) return k;
  return keys[keys.length - 1];
}

const range = (r: () => number, [a, b]: [number, number]) => a + r() * (b - a);

// ------------------------------------------------------------------ geometry

/** Local (lx, lz) of a footprint into the world (as asian.ts toWorld). */
function toWorld(x: number, z: number, rot: number, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return { x: x + lx * c + lz * s, z: z - lx * s + lz * c };
}

interface Box {
  x: number;
  z: number;
  rot: number;
  hw: number;
  hd: number;
}

/** Do two rotated rectangles overlap (separating axes)? */
function overlap(a: Box, b: Box, pad: number): boolean {
  const axes = [a.rot, b.rot];
  for (const r of axes) {
    for (const [ux, uz] of [
      [Math.cos(r), -Math.sin(r)],
      [Math.sin(r), Math.cos(r)],
    ]) {
      const ext = (q: Box) => {
        const c = Math.cos(q.rot);
        const s = Math.sin(q.rot);
        // The box's half axes in the world, projected on (ux, uz).
        return Math.abs((c * ux - s * uz) * q.hw) + Math.abs((s * ux + c * uz) * q.hd);
      };
      const dist = Math.abs((b.x - a.x) * ux + (b.z - a.z) * uz);
      if (dist > ext(a) + ext(b) + pad) return false;
    }
  }
  return true;
}

/** A coarse grid of boxes, to test new ones against and to look plots up by place. */
class Grid {
  private cells = new Map<number, number[]>();
  boxes: Box[] = [];
  private key(cx: number, cz: number) {
    return (cx + 32768) * 65536 + (cz + 32768);
  }
  private span(b: Box, pad: number, f: (k: number) => void) {
    const r = Math.hypot(b.hw, b.hd) + pad;
    for (let cx = Math.floor((b.x - r) / 24); cx <= Math.floor((b.x + r) / 24); cx++)
      for (let cz = Math.floor((b.z - r) / 24); cz <= Math.floor((b.z + r) / 24); cz++) f(this.key(cx, cz));
  }
  add(b: Box): number {
    const id = this.boxes.push(b) - 1;
    this.span(b, 0, (k) => {
      const c = this.cells.get(k);
      if (c) c.push(id);
      else this.cells.set(k, [id]);
    });
    return id;
  }
  hits(b: Box, pad: number): boolean {
    let hit = false;
    this.span(b, pad, (k) => {
      if (hit) return;
      for (const id of this.cells.get(k) ?? []) if (overlap(this.boxes[id], b, pad)) return void (hit = true);
    });
    return hit;
  }
  /** Ids of boxes within `pad` of the box `b` (town-layout-2). */
  ids(b: Box, pad: number): number[] {
    const got = new Set<number>();
    this.span(b, pad, (k) => {
      for (const id of this.cells.get(k) ?? []) if (overlap(this.boxes[id], b, pad)) got.add(id);
    });
    return [...got];
  }
  /** Ids of boxes whose cell holds (x, z). */
  near(x: number, z: number): number[] {
    return this.cells.get(this.key(Math.floor(x / 24), Math.floor(z / 24))) ?? [];
  }
}

// ------------------------------------------------------------------ laying it out

export interface FabricOptions {
  /** Ground that must stay clear (tunnels, fords, bridges, landmarks...). */
  blocked?: (x: number, z: number) => boolean;
  /** Old-town: on an onsen street's creek or its walks (nipponStream.ts): no parked car or street furniture there. */
  creek?: (x: number, z: number) => boolean;
  /** Plots already laid nearby (the stretch before, on an endless road). */
  prior?: Plot[];
  /** V2: and its side streets. */
  priorStreets?: Street[];
  /** First plot id (so ids stay unique along an endless road). */
  firstId?: number;
  /** Japan: where the pedestrian overpasses cross (yards.ts). */
  footbridges?: Footbridge[];
  /** Endless: its poles, and is this box on anything it laid (plots, side streets, flights of steps)? */
  priorPoles?: Pole[];
  taken?: (b: Box) => boolean;
  /** Endless: the last pole of the stretch before, for the line to run on from. */
  priorPole?: Pole;
  /** Endless: more road follows, so a line that reaches the end of this stretch runs on. */
  open?: boolean;
  /** Old-town: how much further back the plots facing sample i on `side` stand (an onsen street's
   *  hot stream runs in front of them, nipponStream.ts). No draws: older roads never pass it. */
  setback?: (i: number, side: number) => number;
}

/** The fabric along road samples [from, to). */
export function layFabric(road: FabricRoad, b: Biome, at: (i: number) => Fullness | null, from: number, to: number, seed: number, o: FabricOptions = {}): Fabric {
  const out: Fabric = { plots: [], streets: [], poles: [], links: [], slots: [] };
  const fam = b.family;
  if (!fam) return out;
  const r = stream((seed ^ Math.imul(from + 1, 0x27d4eb2d)) >>> 0, FABRIC_SALT);
  const n = road.xs.length;
  from = clamp(from, 30, n - 1);
  to = clamp(to, from, n - 30);
  const dens = (i: number) => densityAt(at(i), i);
  const grid = new Grid();
  for (const p of o.prior ?? []) {
    grid.add({ x: p.x, z: p.z, rot: p.rot, hw: p.w / 2, hd: p.d / 2 });
  }
  let id = o.firstId ?? 0;
  const head = (i: number) => Math.atan2(road.dxs[i], road.dzs[i]);
  const sideAt = (i: number, side: number, off: number) => ({ x: road.xs[i] - road.dzs[i] * side * off, z: road.zs[i] + road.dxs[i] * side * off });
  const wet = (x: number, z: number) => road.waterLevel !== null && road.heightAt(x, z) < road.waterLevel + 0.6;
  const env: StreetEnv = {
    road,
    blocked: (x, z) => wet(x, z) || !!o.blocked?.(x, z),
    taken: (q, pad) => grid.hits(q, pad) || !!o.taken?.(q),
  };

  // ---- side streets at the square turns in the cores
  for (let i = from + 20; i < to - 20; i++) {
    if (dens(i) < CORE) continue;
    let turn = head(i + 12) - head(i - 12);
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (Math.abs(turn) < 1.2) continue;
    // On straight from the incoming road, on the outside of the turn.
    const len = 50 + r() * 50;
    const h = head(i - 16);
    const dx = Math.sin(h);
    const dz = Math.cos(h);
    const x0 = road.xs[i] + dx * 6;
    const z0 = road.zs[i] + dz * 6;
    let ok = len;
    // (In an old quarter its creek may cross right at the mouth.)
    if (o.blocked && OLD_ROWS.has(districtAt(at(i), i)?.kind ?? '')) for (let s = 0; s < 10; s += 1.5) for (const q of [-3.4, 0, 3.4]) if (o.blocked(x0 + dx * s + dz * q, z0 + dz * s - dx * q)) ok = 0;
    for (let s = 10; ok && s <= len; s += 5) {
      const x = x0 + dx * s;
      const z = z0 + dz * s;
      if (road.distanceToRoad(x, z) < road.halfAt(i) + 4 || wet(x, z) || o.blocked?.(x, z)) {
        ok = s - 5;
        break;
      }
    }
    if (fam === 'industrial') {
      // V1: planned whole: a mouth fitted to the road, a level, and somewhere to go (sideStreets.ts).
      const own = stream((seed ^ Math.imul(i + 1, 0x27d4eb2d)) >>> 0, STREET_SALT);
      const st = ok >= 25 ? planSideStreet(env, i, x0, z0, dx, dz, ok, own) : null;
      if (st) {
        out.streets.push(st);
        for (const p of streetPlots(env, st, own, { district: districtAt(at(i), i)?.kind ?? null, density: dens(i) })) {
          out.plots.push({ id: id++, ...p });
          grid.add({ x: p.x, z: p.z, rot: p.rot, hw: p.w / 2, hd: p.d / 2 });
        }
        for (const q of streetBoxes(st)) grid.add(q);
      }
    } else if (ok >= 25) {
      const st: Street = { i, x0, z0, x1: x0 + dx * ok, z1: z0 + dz * ok, half: 3.4, y: road.ys[i] };
      out.streets.push(st);
      grid.add({ x: (st.x0 + st.x1) / 2, z: (st.z0 + st.z1) / 2, rot: h, hw: st.half + 1, hd: ok / 2 + 2 });
    }
    i += 40;
  }

  // ---- plots, side by side
  for (const side of [1, -1] as const) {
    let i = from + Math.floor(r() * 8);
    while (i < to) {
      const d = dens(i);
      // Open nature: nothing; the fringe: now and then.
      if (d < 0.18 || r() > smoothstep(0.15, 0.62, d)) {
        i += 8 + Math.floor(r() * 10);
        continue;
      }
      const dist = districtAt(at(i), i)?.kind ?? null;
      const st = styleFor(fam, d >= CORE ? dist : null);
      const w = range(r, st.front) * lerp(0.8, 1, d);
      const ci = Math.round(i + w / 2);
      if (ci >= to) break;
      const rows = d >= 0.85 ? (b.city?.rows ?? 2) : d >= 0.6 ? Math.min(2, b.city?.rows ?? 2) : 1;
      // Its front faces back across to the road.
      const rot = head(ci) + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
      let off = road.halfAt(ci) + range(r, st.setback) * lerp(1.4, 1, d);
      if (o.setback) off += o.setback(ci, side);
      for (let row = 0; row < rows; row++) {
        const dep = range(r, st.depth) * (row ? 0.85 : 1);
        const c = sideAt(ci, side, off + dep / 2);
        const box: Box = { x: c.x, z: c.z, rot, hw: w / 2, hd: dep / 2 };
        // Clear of every part of the road, water, set pieces and other plots.
        let fits = !grid.hits(box, 1.2);
        let gmin = Infinity;
        let gmax = -Infinity;
        // A grid over the footprint, no more than 6 m apart, so a wide plot on
        // the inside of a bend can't reach the road between its points.
        const nx = Math.ceil(w / 6);
        const nz = Math.ceil(dep / 6);
        // (Town-layout-2: the ground along each line across the plot, front line first.)
        const lines: { lo: number; hi: number; sum: number }[] = [];
        for (let e = 0; e <= nz; e++) lines.push({ lo: Infinity, hi: -Infinity, sum: 0 });
        for (let a = 0; fits && a <= nx; a++)
          for (let e = 0; e <= nz; e++) {
            const p = toWorld(c.x, c.z, rot, (a / nx - 0.5) * w, (e / nz - 0.5) * dep);
            // (The width where the road is nearest: drift pads widen it at a corner.)
            const ni = road.nearestIndex(p.x, p.z);
            if (road.distanceToRoad(p.x, p.z) < Math.max(road.halfAt(ci), road.halfAt(ni < 0 ? ci : ni)) + 1.2 || wet(p.x, p.z) || o.blocked?.(p.x, p.z)) {
              fits = false;
              break;
            }
            const g = road.heightAt(p.x, p.z);
            gmin = Math.min(gmin, g);
            gmax = Math.max(gmax, g);
            const ln = lines[nz - e];
            ln.lo = Math.min(ln.lo, g);
            ln.hi = Math.max(ln.hi, g);
            ln.sum += g;
          }
        if (!fits) break;
        // Too steep for a pad: the slope stays open land (and so does the row behind).
        if (gmax - gmin > 7) break;
        const kind = kindOfLot(r, fam, d >= CORE ? st.kinds : null);
        const fit = fitPad(lines, nx + 1, dep, row === 0 ? road.ys[ci] : null, kind);
        const storeys = kind === 'building' || kind === 'compound' ? Math.round(lerp(st.storeys[0], st.storeys[1], Math.pow(r(), 1.3) * d)) : 0;
        const seed = Math.floor(r() * 1e9);
        // (Its land stays taken as before, cut back or not, so every later draw and plot stays where it was.)
        grid.add(box);
        if (fit) {
          // Cut back into a hill: the plot keeps its front and gets shallower.
          const pd = Math.min(dep, fit.depth);
          const pc = pd < dep - 0.01 ? sideAt(ci, side, off + pd / 2) : c;
          const p: Plot = { id: id++, i: ci, side, row, x: pc.x, z: pc.z, rot, w, d: pd, kind, storeys: Math.max(storeys, kind === 'building' ? 1 : 0), y: fit.y, drop: fit.y - Math.min(gmin, fit.y), district: dist, density: d, seed, face: fit.face, street: fit.street };
          out.plots.push(p);
        }
        // An alley or yard between the rows.
        off += dep + 3 + r() * 5;
      }
      i = Math.round(i + w + range(r, st.gap) * lerp(2.5, 1, d));
    }
  }

  // ---- poles along the road: wires (Japan, both towns and fields), lamps (industry, built-up parts)
  const every = fam === 'japan' ? 30 : 36;
  const poleSide: 1 | -1 = r() < 0.5 ? 1 : -1;
  for (let i = from + Math.floor(r() * every); i < to; i += every) {
    const d = dens(i);
    if (d < (fam === 'japan' ? 0.25 : 0.45)) continue;
    // Japanese wires change side now and then.
    const side: 1 | -1 = fam === 'japan' && r() < 0.15 ? (-poleSide as 1 | -1) : poleSide;
    const p = sideAt(i, side, road.halfAt(i) + 0.9);
    const ni = road.nearestIndex(p.x, p.z);
    if (wet(p.x, p.z) || o.blocked?.(p.x, p.z) || road.distanceToRoad(p.x, p.z) < Math.max(road.halfAt(i), road.halfAt(ni < 0 ? i : ni)) + 0.6) continue;
    const box: Box = { x: p.x, z: p.z, rot: 0, hw: 0.3, hd: 0.3 };
    if (grid.hits(box, 0.2)) continue;
    out.poles.push({ i, side, x: p.x, z: p.z, y: road.heightAt(p.x, p.z) });
  }

  // ---- connectors
  const plots = out.plots;
  const built = (p: Plot) => p.kind === 'building' || p.kind === 'compound';
  const end = (p: Plot, toward: Plot | Pole, up: number): End => {
    // On the plot's face toward the other end, `up` m over its pad.
    const dx = toward.x - p.x;
    const dz = toward.z - p.z;
    const l = Math.hypot(dx, dz) || 1;
    const reach = Math.min(p.w, p.d) * 0.45;
    return { plot: p.id, x: p.x + (dx / l) * reach, z: p.z + (dz / l) * reach, y: p.y + up };
  };
  const front = plots.filter((p) => p.row === 0).sort((a, c) => a.side - c.side || a.i - c.i);
  for (let k = 1; k < front.length; k++) {
    const a = front[k - 1];
    const c = front[k];
    if (a.side !== c.side || !built(a) || !built(c) || c.i - a.i > (a.w + c.w) / 2 + 22) continue;
    const dd = (a.density + c.density) / 2;
    if (fam === 'industrial' && r() < 0.55 * dd) {
      const kind: LinkKind = a.storeys >= 2 && c.storeys >= 2 && r() < 0.35 ? 'walkway' : a.district === 'steelworks' && r() < 0.5 ? 'conveyor' : 'pipe';
      const up = kind === 'pipe' ? 3 + r() * 3 : 3.2 * Math.min(a.storeys, c.storeys) - 1;
      out.links.push({ kind, a: end(a, c, up), b: end(c, a, up) });
    }
  }
  // Across the road: plots facing each other.
  for (const a of front) {
    if (a.side !== 1 || !built(a) || a.storeys < 2) continue;
    const c = front.find((q) => q.side === -1 && Math.abs(q.i - a.i) < 12 && built(q) && q.storeys >= 2);
    if (!c) continue;
    const dd = (a.density + c.density) / 2;
    const roadY = Math.max(road.ys[a.i], road.ys[c.i]);
    let kind: LinkKind | null = null;
    if (fam === 'industrial' && r() < 0.35 * dd) kind = r() < 0.5 ? 'gantry' : a.district === 'steelworks' ? 'conveyor' : 'pipe';
    // Japan: shopping arcades only; its footbridges are placed by yards.ts (below).
    if (fam === 'japan' && r() < 0.3 * dd) kind = a.district === 'machi' && r() < 0.4 ? 'arcade' : null;
    if (!kind) continue;
    // (No arcade where a footbridge stands.)
    if (o.footbridges?.some((f) => Math.abs(f.i - a.i) < 20)) continue;
    const over = roadY + (kind === 'arcade' ? 4.8 : 5.6);
    const up = Math.max(over - Math.min(a.y, c.y) + 0.2, 3);
    out.links.push({ kind, a: end(a, c, up), b: end(c, a, up), over });
  }
  // Pedestrian overpasses: from deck end to deck end over the road (side +1 first).
  for (const f of o.footbridges ?? []) {
    if (f.i < from || f.i >= to) continue;
    const y = road.ys[f.i] + FOOT_DECK;
    const at = (side: number) => ({ ...sideAt(f.i, side, road.halfAt(f.i) + FOOT_OFF), y });
    out.links.push({ kind: 'overpass', a: at(1), b: at(-1), over: road.ys[f.i] + FOOT_CLEAR, i: f.i });
  }
  // Front row to the row behind: steps between their levels, pipes in industry.
  for (const p of plots) {
    if (p.row === 0 || p.lane) continue;
    const q = plots.find((x) => x.row === p.row - 1 && x.side === p.side && x.i === p.i);
    if (!q) continue;
    // (Town-layout-2: the flight runs in the lane between them, from the back edge of one to the front of the other.)
    if (Math.abs(p.y - q.y) > 1.5) out.links.push({ kind: 'steps', a: { plot: q.id, ...toWorld(q.x, q.z, q.rot, 0, -q.d / 2), y: q.y }, b: { plot: p.id, ...toWorld(p.x, p.z, p.rot, 0, p.d / 2), y: p.y } });
    else if (fam === 'industrial' && built(p) && built(q) && r() < 0.3) out.links.push({ kind: 'pipe', a: end(q, p, 4), b: end(p, q, 4) });
  }
  // Wires from each pole to the next, and from the poles to the houses beside them (Japan).
  // Every span runs from pole to pole; where the line stops, its last pole is stayed.
  if (fam === 'japan') {
    const reach = every * 2.2;
    const spans = out.poles.map(() => 0);
    const toward: Pole[] = [];
    const string = (a: Pole, c: Pole, ia: number, ic: number) => {
      const pa: End = { pole: ia, x: a.x, z: a.z, y: a.y + 7.5 };
      const pc: End = { pole: ic, x: c.x, z: c.z, y: c.y + 7.5 };
      const crosses = a.side !== c.side;
      out.links.push({ kind: 'wires', a: pa, b: pc, ...(crosses ? { over: Math.max(road.ys[a.i], road.ys[c.i]) + 5.5 } : {}) });
      if (ia >= 0) (spans[ia]++, (toward[ia] = c));
      (spans[ic]++, (toward[ic] = a));
    };
    const prior = o.priorPole;
    if (prior && out.poles.length && out.poles[0].i - prior.i <= reach) string(prior, out.poles[0], -1, 0);
    for (let k = 1; k < out.poles.length; k++) if (out.poles[k].i - out.poles[k - 1].i <= reach) string(out.poles[k - 1], out.poles[k], k - 1, k);
    out.poles.forEach((pole, k) => {
      if (spans[k] !== 1 || (o.open && to - pole.i < reach && toward[k].i < pole.i)) return;
      const dx = pole.x - toward[k].x;
      const dz = pole.z - toward[k].z;
      const l = Math.hypot(dx, dz) || 1;
      pole.stay = { x: dx / l, z: dz / l };
    });
    out.poles.forEach((pole, k) => {
      for (const p of front) if (p.side === pole.side && built(p) && Math.abs(p.i - pole.i) < 16) out.links.push({ kind: 'wires', a: { pole: k, x: pole.x, z: pole.z, y: pole.y + 6.8 }, b: end(p, pole, 3 * p.storeys - 0.5) });
    });
  }

  // ---- infill: spots along the front of the plots
  for (const p of front) {
    const set = road.distanceToRoad(p.x, p.z) - p.d / 2 - road.halfAt(p.i);
    if (set < 1.6) continue;
    for (let s = -p.w / 2 + 3; s < p.w / 2 - 2; s += 5 + r() * 7) {
      if (r() > 0.55) continue;
      const q = toWorld(p.x, p.z, p.rot, s, p.d / 2 + set * 0.55);
      const slot: Slot = { x: q.x, z: q.z, rot: p.rot + (r() < 0.5 ? 0 : Math.PI / 2), kind: set > 3.5 && p.kind !== 'garden' && r() < 0.5 ? 'car' : 'small', plot: p.id };
      const ni = o.footbridges?.length ? road.nearestIndex(q.x, q.z) : -1;
      if (ni >= 0 && inFootbridge(o.footbridges!, ni, road.distanceToRoad(q.x, q.z), road.halfAt(ni))) continue;
      // (After its draws: lands without a creek roll the same numbers.)
      if (o.creek?.(q.x, q.z)) continue;
      out.slots.push(slot);
    }
  }
  const near = [...(o.priorPoles ?? []).filter((q) => q.i > from - SEAM - 40), ...out.poles];
  if (fam === 'japan') {
    closeRows(['onsenstreet'], CLOSE_SALT);
    closeRows(['oldtown', 'matsuri'], CLOSE_OLD_SALT);
  }
  // V2: the side streets' mouths and ends, fitted into what stands here now.
  if (fam === 'japan' && out.streets.length)
    fitJapanStreets(out, { road, seed, blocked: env.blocked, prior: o.prior ?? [], priorStreets: o.priorStreets ?? [], overlap, district: (i) => districtAt(at(i), i)?.kind ?? null });
  for (const p of out.plots) {
    if (!OLD_ROWS.has(p.district ?? '') || p.row !== 0 || (p.face ?? 0) <= PAD_STEP) continue;
    for (const q of near) {
      const lx = (q.x - p.x) * Math.cos(p.rot) - (q.z - p.z) * Math.sin(p.rot);
      const lz = (q.x - p.x) * Math.sin(p.rot) + (q.z - p.z) * Math.cos(p.rot);
      if (Math.abs(lx) < p.w / 2 + 0.5 && lz > p.d / 2 - 0.3 && lz < p.d / 2 + 3) p.pole = lx;
    }
  }
  return out;

  /**
   * Old quarters: their rows are closed (each of `kinds`, on the stream `salt`). The plots above keep 1.2 m apart, so every other one of a
   * street laid without gaps finds no room; here each hole left in the front row is filled from corner
   * to corner with narrower houses (or a wall, where it is too narrow for one). After everything else and with a
   * stream of its own: no other draw, plot, pole or link moves.
   */
  function closeRows(kinds: DistrictKind[], salt: number): void {
    const quarter = (i: number) => {
      const d = districtAt(at(i), i);
      return d && kinds.includes(d.kind) && dens(i) >= CORE ? d : null;
    };
    const rr = stream((seed ^ Math.imul(from + 1, 0x27d4eb2d)) >>> 0, salt);
    const mine = (p: Plot) => p.row === 0 && kinds.includes(p.district as DistrictKind);
    const all = [...(o.prior ?? []).filter(mine), ...out.plots.filter(mine)];
    if (!all.length) return;
    // A plot's front corner at its further (e = 1) or nearer (-1) end along the road.
    const corner = (p: Plot, e: number) => toWorld(p.x, p.z, p.rot, (-p.side * e * p.w) / 2, p.d / 2);
    const added: Plot[] = [];
    const place = (p0: { x: number; z: number }, p1: { x: number; z: number }, side: 1 | -1, ci: number, seam: boolean): boolean => {
      const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      if (len < 1 || ci < (seam ? from - SEAM : from) || ci >= to) return false;
      const ex = (p1.x - p0.x) / len;
      const ez = (p1.z - p0.z) / len;
      const rot = Math.atan2(side * ez, -side * ex);
      const fx = Math.sin(rot);
      const fz = Math.cos(rot);
      const kind = quarter(ci)?.kind ?? kinds[0];
      // (A festival's fronts stand back behind their stalls: a plot too shallow for both stays open.)
      const least = kind === 'onsenstreet' || len < 3.6 ? 0 : kind === 'matsuri' ? 9.4 : 6;
      const deep = len < 3.2 ? 5 : (kind === 'matsuri' ? 10.5 : 9) + rr() * 4;
      const roll = rr();
      const seed1 = Math.floor(rr() * 1e9);
      for (const cut of [0.12, 0.7, 1.6, 2.6]) {
        const w = len - cut;
        if (w < 0.9) break;
        for (const dep of deep > 8 ? [deep, 9.5, 8, 6].filter((x) => (kind === 'onsenstreet' ? x !== 9.5 : x >= least && x <= deep)) : [deep]) {
          const c = { x: (p0.x + p1.x) / 2 - (fx * dep) / 2, z: (p0.z + p1.z) / 2 - (fz * dep) / 2 };
          const box: Box = { x: c.x, z: c.z, rot, hw: w / 2, hd: dep / 2 };
          if (grid.hits(box, 0.02) || (ci < from + 40 && o.taken?.(box))) continue;
          const nx = Math.max(1, Math.ceil(w / 4));
          const nz = Math.ceil(dep / 4);
          const lines: { lo: number; hi: number; sum: number }[] = [];
          let gmin = Infinity;
          let gmax = -Infinity;
          let ok = true;
          for (let e = 0; ok && e <= nz; e++) {
            const ln = { lo: Infinity, hi: -Infinity, sum: 0 };
            for (let a = 0; a <= nx; a++) {
              const p = toWorld(c.x, c.z, rot, (a / nx - 0.5) * w, (0.5 - e / nz) * dep);
              const ni = road.nearestIndex(p.x, p.z);
              if (road.distanceToRoad(p.x, p.z) < Math.max(road.halfAt(ci), road.halfAt(ni < 0 ? ci : ni)) + 1.2 || wet(p.x, p.z) || o.blocked?.(p.x, p.z)) {
                ok = false;
                break;
              }
              const g = road.heightAt(p.x, p.z);
              ln.lo = Math.min(ln.lo, g);
              ln.hi = Math.max(ln.hi, g);
              ln.sum += g;
            }
            lines.push(ln);
            gmin = Math.min(gmin, ln.lo);
            gmax = Math.max(gmax, ln.hi);
          }
          if (!ok || gmax - gmin > 7) continue;
          const fit = fitPad(lines, nx + 1, dep, road.ys[ci], 'building');
          if (!fit) continue;
          const pd = Math.min(dep, fit.depth);
          if (pd < least) continue;
          const pc = { x: (p0.x + p1.x) / 2 - (fx * pd) / 2, z: (p0.z + p1.z) / 2 - (fz * pd) / 2 };
          // (No flight of steps into a pole: there the pad lies a step over the street at most.)
          if (fit.face > PAD_STEP && near.some((q) => Math.abs((q.x - c.x) * fx + (q.z - c.z) * fz - dep / 2 - 1.6) < 2.6 && Math.abs((q.x - c.x) * ex + (q.z - c.z) * ez) < w / 2 + 1.4)) {
            fit.y = Math.max(fit.street + PAD_STEP, lines[0].hi - 0.6);
            fit.face = fit.y - fit.street;
            if (fit.face > PAD_STEP + 0.05) continue;
          }
          grid.add(box);
          added.push({ id: id++, i: ci, side, row: 0, x: pc.x, z: pc.z, rot, w, d: pd, kind: 'building', storeys: kind === 'onsenstreet' ? 2 + Math.round(roll * 2) : 2, y: fit.y, drop: fit.y - Math.min(gmin, fit.y), district: kind, density: dens(ci), seed: seed1, face: fit.face, street: fit.street });
          return true;
        }
      }
      return false;
    };
    for (const side of [1, -1] as const) {
      const rowPlots = all.filter((p) => p.side === side).sort((a, c) => a.i - c.i);
      for (let k = 1; k < rowPlots.length; k++) {
        const a = rowPlots[k - 1];
        const c = rowPlots[k];
        const s0 = a.i + a.w / 2;
        const s1 = c.i - c.w / 2;
        const gap = s1 - s0;
        if (gap < 0.8 || !quarter(Math.round((s0 + s1) / 2))) continue;
        // (Endless: a hole over the seam to the stretch before is this stretch's to fill: only now are both its ends known.)
        const seam = !!o.prior?.includes(a) && !o.prior.includes(c);
        const n = Math.max(1, Math.round(gap / (9 + rr() * 4)));
        const pts = [corner(a, 1)];
        for (let j = 1; j < n; j++) {
          const i = Math.round(s0 + (gap * j) / n);
          pts.push(sideAt(i, side, road.halfAt(i) + 1.3 + rr() * 0.5 + (o.setback?.(i, side) ?? 0)));
        }
        pts.push(corner(c, -1));
        for (let j = 0; j < n; j++) place(pts[j], pts[j + 1], side, Math.round(s0 + (gap * (j + 0.5)) / n), seam);
      }
      // Endless: a hole that runs on to the stretch's end has no plot after it yet: closed up to the end here,
      // the rest over the seam by the next stretch.
      if (!o.open || !quarter(to - 1)) continue;
      const a = rowPlots[rowPlots.length - 1];
      const joined = !!a && a.i + a.w / 2 > from;
      let s0 = joined ? a.i + a.w / 2 : from;
      while (s0 < to && !quarter(Math.round(s0))) s0++;
      const gap = to - s0;
      if (gap < 4) continue;
      const onto = joined && s0 === a.i + a.w / 2;
      const n = Math.max(1, Math.round(gap / (9 + rr() * 4)));
      const pts: { x: number; z: number }[] = [];
      for (let j = 0; j <= n; j++) {
        const i = Math.round(s0 + (gap * j) / n);
        const off = 1.3 + rr() * 0.5;
        pts.push(j === 0 && onto ? corner(a, 1) : sideAt(i, side, road.halfAt(i) + off + (o.setback?.(i, side) ?? 0)));
      }
      for (let j = 0; j < n; j++) place(pts[j], pts[j + 1], side, Math.min(to - 1, Math.round(s0 + (gap * (j + 0.5)) / n)), false);
    }
    out.plots.push(...added);
    if (kinds[0] !== 'onsenstreet') return;
    // The street's character, and the ends of the row that stand free (their side walls are seen).
    for (const p of out.plots) {
      if (p.district !== 'onsenstreet') continue;
      const d = quarter(p.i) ?? districtAt(at(p.i), p.i);
      if (d) p.look = onsenLook(d);
    }
    const row0 = [...all, ...added];
    for (const p of row0) {
      p.free = 0;
      for (const e of [1, -1]) {
        const q = corner(p, e);
        if (!row0.some((t) => t !== p && t.side === p.side && Math.abs(t.i - p.i) < 30 && Math.hypot(corner(t, -e).x - q.x, corner(t, -e).z - q.z) < 1.6)) p.free |= e > 0 ? 1 : 2;
      }
    }
  }
}

// ------------------------------------------------------------------ looking things up

/** A fabric with a grid to find plots by place. */
export class FabricIndex {
  private grid = new Grid();
  readonly plots: Plot[] = [];
  readonly streets: Street[] = [];

  /** What each box of the grid is (town-layout-2). */
  private owners: (Plot | Street)[] = [];

  add(f: Fabric): void {
    for (const p of f.plots) {
      this.plots.push(p);
      this.owners[this.grid.add({ x: p.x, z: p.z, rot: p.rot, hw: p.w / 2, hd: p.d / 2 })] = p;
    }
    for (const s of f.streets) {
      this.streets.push(s);
      if (s.mouth) {
        for (const q of streetBoxes(s)) this.owners[this.grid.add(q)] = s;
        continue;
      }
      const h = Math.atan2(s.x1 - s.x0, s.z1 - s.z0);
      this.owners[this.grid.add({ x: (s.x0 + s.x1) / 2, z: (s.z0 + s.z1) / 2, rot: h, hw: s.half, hd: Math.hypot(s.x1 - s.x0, s.z1 - s.z0) / 2 })] = s;
    }
    // Town-layout-2: the spots where a car may be parked, so trees and the like keep off them.
    for (const sl of f.slots) if (sl.kind === 'car') this.grid.add({ x: sl.x, z: sl.z, rot: 0, hw: 2.4, hd: 2.4 });
  }

  /** Town-layout-4: ground near the road the town keeps clear (flights, gates, footbridge stairs). */
  keep(b: Box): void {
    this.grid.add(b);
  }

  /** Town-layout-2: the mouth of a side street, or the front of a town plot (front row, in town,
   *  not a field), within `margin` m: no guard rail runs across there. */
  townFront(x: number, z: number, margin: number, streetsOnly = false): boolean {
    if (!this.plots.length && !this.streets.length) return false;
    for (const id of this.grid.ids({ x, z, rot: 0, hw: 0, hd: 0 }, margin)) {
      const o = this.owners[id];
      if (!o) continue;
      if (('half' in o && !o.run?.drop) || (!('half' in o) && !streetsOnly && o.row === 0 && o.density >= 0.42 && o.kind !== 'field')) return true;
    }
    return false;
  }

  /** The plots within `margin` m of (x, z). */
  plotsNear(x: number, z: number, margin: number): Plot[] {
    const out: Plot[] = [];
    if (!this.plots.length) return out;
    for (const id of this.grid.ids({ x, z, rot: 0, hw: 0, hd: 0 }, margin)) {
      const o = this.owners[id];
      if (o && !('half' in o)) out.push(o);
    }
    return out;
  }

  /** Does box `b` lie on a plot, a side street or ground kept clear? */
  hits(b: Box): boolean {
    return this.grid.hits(b, 0.02);
  }

  /** On a plot or a side street, or within `margin` m of one. */
  covers(x: number, z: number, margin = 0): boolean {
    if (!this.plots.length && !this.streets.length) return false;
    const pt: Box = { x, z, rot: 0, hw: 0, hd: 0 };
    return this.grid.hits(pt, margin);
  }
}
