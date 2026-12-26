// The town kit's data (WP3a): what stands on each plot of the fabric, where
// the supports of connectors and the parked things go, and the colliders of
// all of it. Pure data, in world space, shared by two users that must agree:
// the road (stage.ts, endless.ts lay the colliders from the data side) and
// the meshes (townKitMesh.ts draws the same layouts). Nothing here reads any
// older generator: every roll comes from `stream(seed, SALT)` with salts of
// its own, so a plot looks the same wherever and whenever it is built.
//
// Frames: a plot's local x runs along the road, local +z is its front (facing
// the road); `toWorld` maps as Building.rot does. See docs/biome-handover/wp3a-town-kit.md.

import type { Family } from './biomes';
import type { Fabric, FabricRoad, Link, Plot, Street } from './fabric';
import { PAD_STEP } from './fabric';
import { inShell, type YardPlan } from './yards';
import { industrialExtras } from './industryPlots';
import { layoutJapan } from './nipponLayout';
import type { JpProp, JpType, ShopKind } from './nipponLayout';
import { stream } from './noise';
import { levelAt, onStreet } from './sideStreets';
import type { Obstacle } from './stage';

export const STOREY = 3.2;

const LAYOUT_SALT = 0x3a11b0d1;
const SLOT_SALT = 0x4c2d9e63;
const STREET_SALT = 0x51f3a7b9;
/** V1: what stands in the yard at the end of a side street. */
const YARD_SALT = 0x35d8c17b;
/** Town-layout-2: which fabric car slots keep their car. */
const CAR_SALT = 0x2c71a4e9;

export type Roof = 'gable' | 'flat' | 'hip' | 'saw';

/** One building on a plot (local frame, centred at (lx, lz)). */
export interface BuildingPart {
  lx: number;
  lz: number;
  w: number;
  d: number;
  /** Wall height above the pad. */
  h: number;
  roof: Roof;
  seed: number;
  /** Japanese family: which kind of building (nipponLayout.ts). */
  jp?: JpType;
  /** Japanese family: the look within the kind (form and colours), set so neighbours differ. */
  v?: number;
  /** Japanese family: a convenience store front (on a 'konbini', or the ground floor of an 'apart' or 'shop'):
   *  0 green/white/blue bands, 1 blue band with a white panel, 2 orange/green/red stripes. */
  kon?: 0 | 1 | 2;
  /** Japanese family: what a 'shop' sells (its front). */
  shop?: ShopKind;
}

export type PropKind = 'crate' | 'barrel' | 'container' | 'pile' | 'tank' | 'shrub' | 'tree' | 'rubble' | 'pallet' | 'wood' | 'pump' | 'sign' | 'crane' | 'wagon' | 'hull' | 'dock' | JpProp;

/** The plot props the car knocks over (so they have no collider), by their kind in looseProps.ts. */
export const LOOSE_PROPS: Partial<Record<PropKind, string>> = { vend: 'vending', bikes: 'bikeRack', bike: 'bike', rail: 'guardRail', paysign: 'paysign', aboard: 'aboard', pots: 'pots', pallet: 'pallet', mailbox: 'mailbox', gaslamp: 'gaslamp' };

/** A prop standing on a plot: an axis-aligned (local) block w x d x h. */
export interface PropPart {
  kind: PropKind;
  lx: number;
  lz: number;
  w: number;
  d: number;
  h: number;
  seed: number;
  /** The car hits it. */
  solid: boolean;
}

/** A car parked on a plot (a car park). `rot` is added to the plot's yaw. */
export interface CarPart {
  lx: number;
  lz: number;
  rot: number;
  tint: number;
}

export type FenceKind = 'none' | 'rail' | 'wall' | 'hedge';

export interface PlotLayout {
  /** A retaining wall (drop over 1.5 m); lower pads get a kerb. */
  wall: boolean;
  buildings: BuildingPart[];
  props: PropPart[];
  cars: CarPart[];
  /** Along the front edge, with a gap for a gate where `gate` is set (local x of its middle). */
  fence: FenceKind;
  fenceH: number;
  gate: number | null;
}

export const GATE_W = 4.2;
export const CAR_W = 1.8;
export const CAR_L = 4.2;

const range = (r: () => number, a: number, b: number) => a + r() * (b - a);

/** What a plot holds. Deterministic from the plot's own seed. */
export function layoutPlot(p: Plot, fam: Family): PlotLayout {
  const r = stream(p.seed, LAYOUT_SALT);
  const jp = fam === 'japan';
  const out: PlotLayout = { wall: p.drop > 1.5, buildings: [], props: [], cars: [], fence: 'none', fenceH: 0, gate: null };
  // The Japanese family's own layouts (small units, temples, onsen, farmsteads); a shrine keeps the kit's compound.
  if (jp && !(p.kind === 'compound' && p.district === 'shrine' && p.seed % 3 === 0)) return gateUp(p, layoutJapan(p, out));
  const { w, d } = p;
  const m = jp ? 0.3 : 0.6;
  const roofOf = (bw: number): Roof => {
    const a = r();
    const b = r();
    if (jp) return a < 0.7 ? 'hip' : 'gable';
    if (bw > 22) return a < 0.4 ? 'saw' : b < 0.5 ? 'gable' : 'flat';
    return a < 0.55 ? 'gable' : 'flat';
  };
  const heightOf = (storeys: number, bw: number) => (!jp && storeys <= 1 && bw > 16 ? 5.4 + r() * 1.2 : storeys * STOREY + (jp ? 0 : 0.4));
  const placed: PropPart[] = [];
  /** A prop somewhere in the free part of the plot (front strip kept free for the gate lane). */
  const place = (kind: PropKind, pw: number, pd: number, ph: number, solid: boolean, z0 = -d / 2 + 1.5, z1 = d / 2 - 3.5): void => {
    for (let t = 0; t < 8; t++) {
      const lx = range(r, -w / 2 + pw / 2 + 0.8, w / 2 - pw / 2 - 0.8);
      const lz = range(r, z0 + pd / 2, Math.max(z0 + pd / 2, z1 - pd / 2));
      if (w < pw + 1.6) return;
      if (out.buildings.some((b) => Math.abs(b.lx - lx) < (b.w + pw) / 2 + 0.6 && Math.abs(b.lz - lz) < (b.d + pd) / 2 + 0.6)) continue;
      if (placed.some((q) => Math.abs(q.lx - lx) < (q.w + pw) / 2 + 0.4 && Math.abs(q.lz - lz) < (q.d + pd) / 2 + 0.4)) continue;
      const prop: PropPart = { kind, lx, lz, w: pw, d: pd, h: ph, seed: Math.floor(r() * 1e9), solid };
      placed.push(prop);
      out.props.push(prop);
      return;
    }
  };
  const fence = (kind: FenceKind, h: number, gate: boolean) => {
    out.fence = kind;
    out.fenceH = h;
    // A drive-in gate, unless a retaining wall closes the plot off.
    if (gate && p.drop <= 0.5) out.gate = (r() - 0.5) * (w - GATE_W - 2);
  };

  switch (p.kind) {
    case 'building': {
      const fc = jp ? range(r, 0.6, 1.6) : d > 22 ? range(r, 2, 6) : range(r, 1, 2.5);
      const bw = w - 2 * m;
      const bd = Math.max(5, d - m - fc);
      out.buildings.push({ lx: 0, lz: d / 2 - fc - bd / 2, w: bw, d: bd, h: heightOf(p.storeys, bw), roof: roofOf(bw), seed: Math.floor(r() * 1e9) });
      if (jp && fc > 1.0 && r() < 0.5) fence(r() < 0.5 ? 'wall' : 'hedge', 0.9, false);
      else if (!jp && fc > 3 && p.row === 0 && r() < 0.35) fence('rail', 1.1, true);
      if (!jp && fc > 3.5) place('pallet', 1.2, 1.2, 0.6, false, d / 2 - fc, d / 2 - 0.4);
      break;
    }
    case 'compound': {
      // 2-4 buildings round a yard, behind a fence.
      const n = 2 + Math.floor(r() * 3);
      const bd = Math.min(d * 0.4, 14);
      const back = { lx: 0, lz: -d / 2 + m + bd / 2, w: w - 2 * m - range(r, 0, w * 0.2), d: bd, h: heightOf(p.storeys, w), roof: roofOf(w), seed: Math.floor(r() * 1e9) };
      back.lx = (r() - 0.5) * (w - 2 * m - back.w);
      out.buildings.push(back);
      const sideD = Math.max(5, Math.min(d - bd - 8, d * 0.45));
      const sideW = Math.min(w * 0.25, 12);
      const zc = -d / 2 + m + bd + 1.5 + sideD / 2;
      if (n >= 3 && sideW > 3 && zc + sideD / 2 < d / 2 - 3) out.buildings.push({ lx: -w / 2 + m + sideW / 2, lz: zc, w: sideW, d: sideD, h: heightOf(Math.max(1, p.storeys - 1), sideW), roof: roofOf(sideW), seed: Math.floor(r() * 1e9) });
      if (n >= 4 && sideW > 3 && zc + sideD / 2 < d / 2 - 3) out.buildings.push({ lx: w / 2 - m - sideW / 2, lz: zc, w: sideW, d: sideD, h: heightOf(1, sideW), roof: roofOf(sideW), seed: Math.floor(r() * 1e9) });
      if (n === 2 && !jp) place('container', 6, 2.4, 2.6, true);
      for (let k = 0; k < (jp ? 2 : 3); k++) place(jp ? 'wood' : r() < 0.5 ? 'crate' : 'barrel', 2, 2, 1.2, true);
      fence(jp ? 'wall' : 'rail', jp ? 1.6 : 2.2, true);
      break;
    }
    case 'yard': {
      const cnt = jp ? 2 + Math.floor(r() * 3) : 3 + Math.floor(r() * 5);
      for (let k = 0; k < cnt; k++) {
        const v = r();
        if (jp) place(v < 0.5 ? 'wood' : 'crate', range(r, 2, 4), range(r, 1.5, 3), range(r, 1, 2), true);
        else if (v < 0.35) {
          const stack = 1 + Math.floor(r() * 3);
          place('container', r() < 0.5 ? 6.1 : 2.5, r() < 0.5 ? 2.5 : 6.1, 2.6 * stack, true);
        } else if (v < 0.55) place('pile', range(r, 4, 8), range(r, 4, 8), range(r, 1.8, 3.6), true);
        else if (v < 0.7 && w > 14) place('tank', 5, 5, range(r, 4, 7), true);
        else if (v < 0.85) place('crate', range(r, 1.6, 3), range(r, 1.6, 3), range(r, 1.2, 2.6), true);
        else place('barrel', 1.4, 1.4, 1, true);
      }
      fence(jp ? 'wall' : 'rail', jp ? 1.4 : 2.0, true);
      break;
    }
    case 'parking': {
      const bays = Math.floor((w - 2) / 2.7);
      const rows = d >= 12 ? [d / 2 - 3.2, -d / 2 + 3.2] : [0];
      for (const [ri, lz] of rows.entries())
        for (let k = 0; k < bays; k++) {
          if (r() < 0.45) continue;
          out.cars.push({ lx: (k - (bays - 1) / 2) * 2.7, lz, rot: ri === 0 ? Math.PI : 0, tint: Math.floor(r() * 5) });
        }
      fence(jp ? 'none' : 'rail', 1.1, true);
      break;
    }
    case 'garden': {
      const k = 1 + Math.floor(r() * 3);
      for (let t = 0; t < k; t++) place('shrub', range(r, 1.2, 2.2), range(r, 1.2, 2.2), range(r, 0.8, 1.6), false, -d / 2 + 1, d / 2 - 1.5);
      if (r() < 0.6) place('tree', 0.8, 0.8, range(r, 4, 7), true, -d / 2 + 1, d / 2 - 2);
      fence(r() < 0.55 ? 'hedge' : 'wall', r() < 0.5 ? 1.0 : 1.3, false);
      break;
    }
    case 'field':
      // Crops on a terrace: a bund round it, nothing else.
      break;
    case 'empty': {
      const k = 1 + Math.floor(r() * 3);
      for (let t = 0; t < k; t++) place(r() < 0.6 ? 'rubble' : 'pile', range(r, 1.5, 3), range(r, 1.5, 3), range(r, 0.5, 1.4), false, -d / 2 + 1, d / 2 - 1.5);
      if (!jp && r() < 0.5) fence('rail', 1.8, true);
      break;
    }
  }
  // The districts of the industrial family add their own things (industryPlots.ts).
  // (Not the rail yard's: a wagon alone on a plot, with no track under it. Tracks belong to sites, sites.ts.)
  if (!jp && p.district !== 'railyard') industrialExtras(p, out);
  if (p.gateAt !== undefined) {
    // V1: the yard at the end of a side street: its gate where the street comes in, and the way in kept free.
    out.gate = p.gateAt;
    out.props = out.props.filter((q) => Math.abs(q.lx - p.gateAt!) > q.w / 2 + 2.6 || q.lz < -d / 2 + 6);
    // A shed in one of its far corners, turned to the gate; goods stacked along the other side.
    const own = stream(p.seed, YARD_SALT);
    const hand = own() < 0.5 ? -1 : 1;
    const [bw, bd] = [7 + own() * 2, 6 + own() * 1.5];
    out.buildings.push({ lx: hand * (w / 2 - bw / 2 - 0.6), lz: -d / 2 + bd / 2 + 0.8, w: bw, d: bd, h: 3.8 + own() * 1.2, roof: roofOf(bw), seed: Math.floor(own() * 1e9) });
    const free = (lx: number, lz: number, pw: number, pd: number) =>
      out.buildings.every((b) => Math.abs(b.lx - lx) > (b.w + pw) / 2 + 0.8 || Math.abs(b.lz - lz) > (b.d + pd) / 2 + 0.8) && out.props.every((q) => Math.abs(q.lx - lx) > (q.w + pw) / 2 + 0.3 || Math.abs(q.lz - lz) > (q.d + pd) / 2 + 0.3);
    out.props = out.props.filter((q) => out.buildings.every((b) => Math.abs(b.lx - q.lx) > (b.w + q.w) / 2 + 0.5 || Math.abs(b.lz - q.lz) > (b.d + q.d) / 2 + 0.5));
    for (let lz = -d / 2 + 2.6; lz < d / 2 - 4; lz += 3.1) {
      const roll = own();
      const kind: PropKind = roll < 0.35 ? 'container' : roll < 0.7 ? 'crate' : 'barrel';
      const [pw, pd, ph] = kind === 'container' ? [6.1, 2.5, own() < 0.4 ? 5.2 : 2.6] : kind === 'crate' ? [1.6 + own(), 1.6 + own() * 0.6, 1.3 + own()] : [1.4, 1.4, 1];
      const lx = -hand * (w / 2 - pw / 2 - 0.7);
      const seed = Math.floor(own() * 1e9);
      if (free(lx, lz, pw, pd)) out.props.push({ kind, lx, lz, w: pw, d: pd, h: ph, seed, solid: true });
    }
  }
  return gateUp(p, out);
}

/** Town-layout-2: a fenced front over its street gets a gap to come up through (steps or a ramp, `accessOf`). */
function gateUp(p: Plot, out: PlotLayout): PlotLayout {
  if (p.row === 0 && out.fence !== 'none' && out.gate === null && (p.face ?? 0) > PAD_STEP && p.w > GATE_W + 1.5) out.gate = 0;
  return out;
}

// ------------------------------------------------------------------ geometry

export function toWorld(x: number, z: number, rot: number, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return { x: x + lx * c + lz * s, z: z - lx * s + lz * c };
}

/** Has the road, laid after this plot, come through it? (endless roads) */
export function crossedByRoad(p: Plot, road: FabricRoad): boolean {
  const nx = Math.ceil(p.w / 4);
  const nz = Math.ceil(p.d / 4);
  const lim = road.halfAt(p.i) + 0.4;
  for (let a = 0; a <= nx; a++)
    for (let e = 0; e <= nz; e++) {
      const q = toWorld(p.x, p.z, p.rot, (a / nx - 0.5) * p.w, (e / nz - 0.5) * p.d);
      if (road.distanceToRoad(q.x, q.z) < lim) return true;
    }
  return false;
}

// ------------------------------------------------------------------ fronts (town-layout-2)

/** Height of the kerb at the road's edge, where a forecourt starts. */
export const KERB = 0.12;

/** A front-row plot in town: paved from the road's kerb to its front (a pavement, a forecourt). */
export function hasFront(p: Plot): boolean {
  return p.row === 0 && p.density >= 0.42 && p.kind !== 'field';
}

/** (x, z) in a plot's local frame. */
export function toLocal(p: Plot, x: number, z: number): { lx: number; lz: number } {
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  const dx = x - p.x;
  const dz = z - p.z;
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}

/** How far the road's edge lies in front of a plot's front at local x (m, at least 0). */
export function setbackAt(p: Plot, road: FabricRoad, lx: number): number {
  const f = toWorld(p.x, p.z, p.rot, lx, p.d / 2);
  const ni = road.nearestIndex(f.x, f.z);
  // (Old-town: behind an onsen street's creek the forecourt starts at its far walk, nipponStream.ts.)
  const creek = (road as { creekFront?(x: number, z: number): number }).creekFront?.(f.x, f.z) ?? 0;
  return Math.max(0, road.distanceToRoad(f.x, f.z) - road.halfAt(ni < 0 ? p.i : ni) - creek);
}

/**
 * The top of a plot's forecourt at (x, z) (in front of it, `hasFront`): from the
 * kerb at the road's edge up (or down) to the pad, where the pad is within reach;
 * a pad higher than that has steps up from it (`accessOf`). Never under the ground.
 */
export function frontY(p: Plot, road: FabricRoad, x: number, z: number): number {
  const { lx, lz } = toLocal(p, x, z);
  const set = Math.max(0.05, setbackAt(p, road, lx));
  const e = toWorld(p.x, p.z, p.rot, lx, p.d / 2 + set - 0.2);
  const hE = road.heightAt(e.x, e.z) + KERB;
  // (On a stone street the forecourts are shallow: no steeper than a gentle pavement.)
  const most = (road as { pavedAt?(i: number): boolean }).pavedAt?.(p.i) ? Math.min(0.35, set * 0.22) : 0.35;
  const hI = Math.min(Math.max(p.y + 0.03, hE - Math.min(0.3, most)), hE + most);
  const u = Math.min(1, Math.max(0, 1 - (lz - p.d / 2) / set));
  return Math.max(hE + (hI - hE) * u, road.heightAt(x, z) + 0.05);
}

/** A way up from the street onto a pad: steps or a drive-in ramp across local x [lx - w/2, lx + w/2]. */
export interface Access {
  lx: number;
  w: number;
  kind: 'steps' | 'ramp';
}

/** How a plot that stands over its street is reached from it (none when it is level with it). */
export function accessOf(p: Plot, lay: PlotLayout): Access[] {
  if (p.row !== 0 || (p.face ?? 0) <= PAD_STEP || p.kind === 'field') return [];
  const drive = p.kind === 'parking' || p.kind === 'yard' || p.kind === 'compound' || p.kind === 'empty';
  const at = lay.gate ?? 0;
  if (drive) return [{ lx: at, w: Math.min(GATE_W, p.w - 1), kind: 'ramp' }];
  // A fence or wall along the front: steps up to its gate; else steps the width of the front.
  if (lay.fence !== 'none') return [{ lx: at, w: Math.min(GATE_W - 0.6, p.w - 1), kind: 'steps' }];
  // (Town-layout-4: at most 12 m wide, in the middle of a long front.)
  const w = Math.min(p.w - 0.6, 12);
  if (p.pole !== undefined && Math.abs(p.pole) < w / 2 + 0.5) {
    // (A pole stands before the front: steps on its wider side only.)
    const [a, b] = p.pole > 0 ? [-w / 2, p.pole - 0.5] : [p.pole + 0.5, w / 2];
    return [{ lx: (a + b) / 2, w: b - a, kind: 'steps' }];
  }
  return [{ lx: 0, w, kind: 'steps' }];
}

// ------------------------------------------------------------------ parked things

export type Thing = 'car' | 'bin' | 'crate' | 'vending';

/** A slot of the fabric as it will stand: kept clear of the road and the plot's front. */
export interface Placed {
  x: number;
  y: number;
  z: number;
  yaw: number;
  thing: Thing;
  tint: number;
  plot: number;
}

export function placeSlots(f: Fabric, fam: Family, road: FabricRoad): Placed[] {
  const out: Placed[] = [];
  const plots = new Map<number, Plot>();
  for (const p of f.plots) plots.set(p.id, p);
  // Town-layout-2 (#15): what a parked thing must keep clear of.
  const posts: { x: number; z: number }[] = f.poles.map((q) => ({ x: q.x, z: q.z }));
  const half = fabricHalf(f, road);
  for (const l of f.links) {
    for (const q of linkSupports(l, road, half)) posts.push(q);
    if (l.kind === 'steps') posts.push({ x: l.a.x, z: l.a.z }, { x: l.b.x, z: l.b.z });
  }
  for (const s of f.slots) {
    const p = plots.get(s.plot);
    if (!p) continue;
    const r = stream((Math.round(s.x * 7) * 73856093) ^ (Math.round(s.z * 7) * 19349663), SLOT_SALT);
    const roadGap = road.distanceToRoad(s.x, s.z) - road.halfAt(p.i);
    const c = Math.cos(p.rot);
    const sn = Math.sin(p.rot);
    const plotGap = (s.x - p.x) * sn + (s.z - p.z) * c - p.d / 2;
    const along = p.rot + Math.PI / 2;
    let thing: Thing;
    let yaw = s.rot;
    const roll = r();
    if (s.kind === 'car') {
      thing = 'car';
      // Fewer of them (town-layout-2): about one fabric car slot in three keeps its car, and only on a town front.
      const keep = stream((Math.round(s.x * 7) * 73856093) ^ (Math.round(s.z * 7) * 19349663), CAR_SALT)();
      if (keep > (fam === 'japan' ? 0.45 : 0.32) || !hasFront(p)) continue;
      // Nose-in where there is room, else along the kerb.
      const noseIn = roadGap > CAR_L / 2 + 0.5 && plotGap > CAR_L / 2 + 0.3;
      if (noseIn) yaw = p.rot + (roll < 0.5 ? 0 : Math.PI);
      else if (roadGap > CAR_W / 2 + 0.4 && plotGap > CAR_W / 2 + 0.4) yaw = along + (roll < 0.5 ? 0 : Math.PI);
      else continue;
    } else {
      thing = fam === 'japan' ? (roll < 0.4 ? 'vending' : roll < 0.7 ? 'bin' : 'crate') : roll < 0.5 ? 'bin' : 'crate';
      if (roadGap < 1.0 || plotGap < 0.7) continue;
      yaw = p.rot;
    }
    const hw = thing === 'car' ? CAR_W / 2 : 0.45;
    const hd = thing === 'car' ? CAR_L / 2 : 0.45;
    if (!roomFor(s.x, s.z, yaw, hw, hd, f, road, posts, out)) continue;
    const y = hasFront(p) ? frontY(p, road, s.x, s.z) : road.heightAt(s.x, s.z);
    // (V1: no car where the ground twists under it, so that a wheel would hang.)
    if (fam === 'industrial' && thing === 'car' && carStance(p, road, s.x, y, s.z, yaw).off > 0.12) continue;
    out.push({ x: s.x, y, z: s.z, yaw, thing, tint: Math.floor(r() * 6), plot: s.plot });
  }
  return out;
}

/** V1: how a car parked at (x, z) leans with its ground (rise per metre along x and z), and how far a wheel is then off it. */
export function carStance(p: Plot | undefined, road: FabricRoad, x: number, y: number, z: number, yaw: number): { gx: number; gz: number; off: number } {
  const surf = (u: number, v: number) => (p && hasFront(p) ? frontY(p, road, u, v) : road.heightAt(u, v));
  const lean = (dx: number, dz: number) => Math.max(-0.2, Math.min(0.2, (surf(x + dx, z + dz) - surf(x - dx, z - dz)) / 2.4));
  const [gx, gz] = [lean(1.2, 0), lean(0, 1.2)];
  let off = 0;
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      const q = toWorld(0, 0, yaw, a * (CAR_W / 2 - 0.15), b * (CAR_L / 2 - 0.8));
      off = Math.max(off, Math.abs(y + q.x * gx + q.z * gz - surf(x + q.x, z + q.z)));
    }
  return { gx, gz, off };
}

/** Is a footprint (centre, yaw, half sizes) clear of the road, the tight corners, the plots, the side
 *  streets, the posts and poles, and the things already parked? (town-layout-2) */
function roomFor(x: number, z: number, yaw: number, hw: number, hd: number, f: Fabric, road: FabricRoad, posts: { x: number; z: number }[], placed: Placed[]): boolean {
  const ux = Math.cos(yaw);
  const uz = -Math.sin(yaw);
  const vx = Math.sin(yaw);
  const vz = Math.cos(yaw);
  // Corners off the road, out of the halls, sheds and quays of the road (yards.ts).
  const yards = (road as { yards?: YardPlan | null }).yards;
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const cx = x + ux * a * hw + vx * b * hd;
    const cz = z + uz * a * hw + vz * b * hd;
    const ni = road.nearestIndex(cx, cz);
    if (ni < 0) continue;
    const dist = road.distanceToRoad(cx, cz);
    if (dist < road.halfAt(ni) + 0.35) return false;
    if (yards && inShell(yards, ni, dist, road.halfAt(ni))) return false;
  }
  // Not on the outside of a tight corner, where the bales and boards go.
  const i = road.nearestIndex(x, z);
  if (i >= 15 && i < road.xs.length - 15) {
    let turn = Math.atan2(road.dxs[i + 15], road.dzs[i + 15]) - Math.atan2(road.dxs[i - 15], road.dzs[i - 15]);
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (Math.abs(turn) > 0.7) return false;
  }
  // The point's distance in the footprint's frame, less its half sizes.
  const gap = (px: number, pz: number) => {
    const dx = px - x;
    const dz = pz - z;
    return Math.hypot(Math.max(0, Math.abs(dx * ux + dz * uz) - hw), Math.max(0, Math.abs(dx * vx + dz * vz) - hd));
  };
  for (const q of posts) if (gap(q.x, q.z) < 0.6) return false;
  for (const q of placed) if (gap(q.x, q.z) < (q.thing === 'car' ? 1.3 : 0.6)) return false;
  for (const p of f.plots) {
    if (Math.abs(p.x - x) > p.w + p.d + 6 || Math.abs(p.z - z) > p.w + p.d + 6) continue;
    // Any corner of the footprint in the plot, or the plot's front corners in the footprint.
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
      const l = toLocal(p, x + ux * a * hw + vx * b * hd, z + uz * a * hw + vz * b * hd);
      if (Math.abs(l.lx) < p.w / 2 + 0.2 && Math.abs(l.lz) < p.d / 2 + 0.2) return false;
    }
  }
  for (const s of f.streets) {
    // Clear of a side street, its pavements and the flare of its mouth.
    if (s.homes && Math.hypot(s.x0 - x, s.z0 - z) < 60 && [-1, 0, 1].some((u) => [-1, 0, 1].some((v) => onStreet(s, road, x + ux * u * hw + vx * v * hd, z + uz * u * hw + vz * v * hd, 0.2)))) return false;
    const dx = s.x1 - s.x0;
    const dz = s.z1 - s.z0;
    const len = Math.hypot(dx, dz) || 1;
    const t = ((x - s.x0) * dx + (z - s.z0) * dz) / len;
    const off = Math.abs(((x - s.x0) * dz - (z - s.z0) * dx) / len);
    if (t > -6 && t < len + 2 && off < s.half + STREET_WALK + 4 + hd) return false;
  }
  return true;
}

/** The things in a car park, in the world. */
export function lotCars(p: Plot, lay: PlotLayout): { x: number; z: number; yaw: number; tint: number }[] {
  return lay.cars.map((c) => ({ ...toWorld(p.x, p.z, p.rot, c.lx, c.lz), yaw: p.rot + c.rot, tint: c.tint }));
}

// ------------------------------------------------------------------ connectors

export interface Support {
  x: number;
  z: number;
  /** Top of the post (world). */
  y: number;
}

/** The posts under a connector: at the verges where it crosses the road, or spaced along a long one. */
export function linkSupports(l: Link, road: FabricRoad, half: number): Support[] {
  if (l.kind === 'wires' || l.kind === 'steps') return [];
  const dx = l.b.x - l.a.x;
  const dz = l.b.z - l.a.z;
  const len = Math.hypot(dx, dz);
  if (len < 6) return [];
  const out: Support[] = [];
  const at = (t: number) => ({ x: l.a.x + dx * t, z: l.a.z + dz * t, y: l.a.y + (l.b.y - l.a.y) * t });
  const near = (x: number, z: number, m: number) => road.distanceToRoad(x, z) < half + m;
  if (l.over !== undefined) {
    // Columns on both verges, where the line leaves the road corridor.
    const n = Math.ceil(len / 1.5);
    let inside = false;
    for (let k = 0; k <= n; k++) {
      const q = at(k / n);
      const now = near(q.x, q.z, 1.3);
      if (k > 0 && now !== inside) {
        const edge = now ? at((k - 1) / n) : q;
        out.push({ x: edge.x, z: edge.z, y: edge.y });
      }
      inside = now;
    }
    // Only a line that really crosses the road gets columns.
    if (out.length !== 2) return [];
    return out;
  }
  if (len < 16) return [];
  const nsup = Math.floor(len / 12);
  for (let k = 1; k <= nsup; k++) {
    const q = at(0.1 + (0.8 * k) / (nsup + 1));
    if (near(q.x, q.z, 1.8)) continue;
    out.push({ x: q.x, z: q.z, y: q.y });
  }
  return out;
}

/** A typical half width of the road beside this fabric (road widths hardly change along a stretch). */
export function fabricHalf(f: Fabric, road: FabricRoad): number {
  const i = f.plots[0]?.i ?? f.poles[0]?.i ?? f.streets[0]?.i;
  return i === undefined ? 4 : road.halfAt(i);
}

// ------------------------------------------------------------------ side streets

/** How a side street ends (town-layout-2): a house across its end (Japan), a shed or a works
 *  gate with a shed behind it (industry). Never a bare wall: it leads to buildings. */
export type StreetEnd = 'house' | 'shed' | 'gate';

export function streetEnd(s: Street, fam: Family = 'industrial'): StreetEnd {
  const v = stream(((Math.round(s.x1) * 73856093) ^ (Math.round(s.z1) * 19349663)) >>> 0, STREET_SALT)();
  if (fam === 'japan') return 'house';
  return v < 0.5 ? 'shed' : 'gate';
}

/** Where a side street ends (m along it): its planned end, else its full length. */
export function streetEndAt(s: Street): number {
  return s.run ? s.run.end : Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1;
}

/** A front-row lot the car may drive onto from the street (its ground is set to the pad). */
export function drivable(p: Plot): boolean {
  return hasFront(p) && (p.kind === 'parking' || p.kind === 'yard' || p.kind === 'empty');
}

/** Depth of the building that closes a side street's end (it stands on the street's last metres). */
export const STREET_END_D = 6;
/** Pavement width either side of a side street. */
export const STREET_WALK = 1.3;
/** The rally's closure across a side street, metres in from its mouth. */
export const CLOSE_AT = 5;

/** Where a side street leaves the road's edge: metres along it from (x0, z0). */
export function streetMouth(s: Street, road: FabricRoad): number {
  if (s.run) return s.run.mouth;
  const dx = s.x1 - s.x0;
  const dz = s.z1 - s.z0;
  const len = Math.hypot(dx, dz) || 1;
  const half = road.halfAt(s.i);
  for (let t = 0; t < Math.min(16, len - 10); t += 0.25) {
    const x = s.x0 + (dx / len) * t;
    const z = s.z0 + (dz / len) * t;
    if (road.distanceToRoad(x, z) >= half) return t;
  }
  return 0;
}

/** Height of a side street's surface `t` m along it: the road's level at its mouth, easing to the ground. */
export function streetLevel(s: Street, road: FabricRoad, t: number, mouth = streetMouth(s, road)): number {
  // Planned (townGround.ts): its own level, the ground carved to it.
  const r = s.run;
  if (r) {
    const k = Math.max(0, Math.min(r.lv.length - 1, t));
    const i = Math.max(0, Math.min(r.lv.length - 2, Math.floor(k)));
    return (r.lv.length > 1 ? r.lv[i] + (r.lv[i + 1] - r.lv[i]) * (k - i) : r.lv[0]) + 0.03;
  }
  const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1;
  const at = (u: number) => ({ x: s.x0 + ((s.x1 - s.x0) * u) / len, z: s.z0 + ((s.z1 - s.z0) * u) / len });
  const m = at(mouth);
  const y0 = road.heightAt(m.x, m.z);
  const q = at(Math.max(t, mouth));
  const g = road.heightAt(q.x, q.z);
  // A ramp of at most about 1 in 8 from the road down (or up) to the land.
  const far = at(Math.min(len, mouth + 14));
  const run = Math.min(Math.max(8, Math.abs(road.heightAt(far.x, far.z) - y0) / 0.12), Math.max(8, (len - mouth) * 0.6));
  const k = Math.min(1, Math.max(0, (Math.max(t, mouth) - mouth) / run));
  const e = k * k * (3 - 2 * k);
  return Math.max(y0 + (g - y0) * e, g) + 0.03;
}

// ------------------------------------------------------------------ colliders

export interface KitCollider {
  o: Obstacle;
  /** The plot it belongs to (so a plot dropped later takes its colliders along), or -1. */
  plot: number;
}

function addBox(out: KitCollider[], plot: number, cx: number, cz: number, rot: number, hw: number, hd: number, y1: number, kind: 'house' | 'wall' = 'house'): void {
  const ux = Math.cos(rot);
  const uz = -Math.sin(rot);
  const box = { cx, cz, ux, uz, hw, hd };
  const long = Math.max(hw, hd) * 2;
  const short = Math.min(hw, hd) * 2;
  // Circles along the longer side (so the car finds it from any cell); every one shares the box.
  const ax = hw >= hd ? ux : Math.sin(rot);
  const az = hw >= hd ? uz : Math.cos(rot);
  const n = Math.max(1, Math.ceil(long / 8));
  const r = Math.max(short / 2, 0.4);
  for (let k = 0; k < n; k++) {
    const t = n === 1 ? 0 : (k / (n - 1) - 0.5) * Math.max(0, long - short);
    out.push({ plot, o: { x: cx + ax * t, z: cz + az * t, r, kind, scale: 1, y1, box } });
  }
}

/** Everything of the fabric the car can hit: buildings, pads and retaining walls, fences, props,
 *  parked cars, poles, supports and the ends of side streets. */
export function kitColliders(f: Fabric, fam: Family, road: FabricRoad): KitCollider[] {
  const out: KitCollider[] = [];
  const half = fabricHalf(f, road);
  for (const p of f.plots) {
    // WP7: every row, the back rows of a three-row core stand within reach too.
    const lay = layoutPlot(p, fam);
    // The pad itself: a retaining wall or plinth the car runs into from the road side.
    // (Not a lot the car drives up onto: its ground is set to the pad, townGround.ts.)
    if (p.drop > 0.5 && !drivable(p)) addBox(out, p.id, p.x, p.z, p.rot, p.w / 2, p.d / 2, p.y + 0.15, 'wall');
    for (const b of lay.buildings) {
      const c = toWorld(p.x, p.z, p.rot, b.lx, b.lz);
      const top = p.y + b.h + (b.roof === 'flat' ? 0.6 : Math.min(b.w, b.d) * 0.2 + 0.4);
      addBox(out, p.id, c.x, c.z, p.rot, b.w / 2, b.d / 2, top);
    }
    for (const q of lay.props) {
      // (What the car can knock over has no collider: looseProps.ts.)
      if (!q.solid || q.kind in LOOSE_PROPS) continue;
      const c = toWorld(p.x, p.z, p.rot, q.lx, q.lz);
      if (q.kind === 'tree') out.push({ plot: p.id, o: { x: c.x, z: c.z, r: 0.45, kind: 'wall', scale: 1, y1: p.y + q.h } });
      else {
        const first = out.length;
        addBox(out, p.id, c.x, c.z, p.rot, q.w / 2, q.d / 2, p.y + q.h);
        if (q.kind === 'barrel') for (let j = first; j < out.length; j++) out[j].o.boom = 1;
      }
    }
    for (const c of lotCars(p, lay)) addBox(out, p.id, c.x, c.z, c.yaw, CAR_W / 2, CAR_L / 2, p.y + 1.5);
    if (lay.fence !== 'none' && lay.fenceH > 0) {
      // Along the front edge, in two pieces round a gate.
      const fz = p.d / 2 - 0.3;
      const seg = (x0: number, x1: number) => {
        if (x1 - x0 < 0.5) return;
        const c = toWorld(p.x, p.z, p.rot, (x0 + x1) / 2, fz);
        addBox(out, p.id, c.x, c.z, p.rot, (x1 - x0) / 2, 0.15, p.y + lay.fenceH, 'wall');
      };
      if (lay.gate === null) seg(-p.w / 2, p.w / 2);
      else {
        seg(-p.w / 2, lay.gate - GATE_W / 2);
        seg(lay.gate + GATE_W / 2, p.w / 2);
      }
    }
  }
  for (const s of f.streets) {
    if (s.run?.drop) continue;
    const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1;
    const dx = (s.x1 - s.x0) / len;
    const dz = (s.z1 - s.z0) / len;
    const yaw = Math.atan2(dx, dz);
    if (s.homes) {
      // V2: the houses along a Japanese one, and what stands at its end.
      for (const h of s.homes) addBox(out, -1, h.x, h.z, h.rot, h.w / 2, h.d / 2, h.y + h.h + 1.5);
      for (const q of s.solids ?? []) addBox(out, -1, q.x, q.z, q.rot, q.hw, q.hd, q.y1, 'wall');
      continue;
    }
    if (s.mouth) {
      // V1: the bed in the middle of the square, or the closed gate and its fence (streetMesh.ts).
      const { t, d, kind } = s.mouth.head;
      const y = levelAt(s.run!, t);
      if (kind === 'square') out.push({ plot: -1, o: { x: s.x0 + dx * (t + d / 2 - 0.4), z: s.z0 + dz * (t + d / 2 - 0.4), r: 2.6, kind: 'wall', scale: 1, y1: y + 2.4 } });
      if (kind === 'gate') addBox(out, -1, s.x0 + dx * (t + 0.4), s.z0 + dz * (t + 0.4), yaw, s.half + 4.2, 0.2, y + 2.2, 'wall');
      continue;
    }
    // Town-layout-2: the building across its end. (The closure boards near its mouth are knocked over.)
    const mouth = streetMouth(s, road);
    const te = streetEndAt(s) - STREET_END_D / 2;
    const gy = streetLevel(s, road, te, mouth);
    addBox(out, -1, s.x0 + dx * te, s.z0 + dz * te, yaw, s.half + STREET_WALK, STREET_END_D / 2, gy + 5);
  }
  for (const l of f.links)
    for (const s of linkSupports(l, road, half)) {
      const g = road.heightAt(s.x, s.z);
      out.push({ plot: -1, o: { x: s.x, z: s.z, r: 0.3, kind: 'house', scale: 1, h: Math.max(1, s.y - g) } });
    }
  for (const t of placeSlots(f, fam, road)) {
    if (t.thing === 'car') addBox(out, t.plot, t.x, t.z, t.yaw, CAR_W / 2, CAR_L / 2, t.y + 1.45);
  }
  return out;
}

// ------------------------------------------------------------------ gates (town-layout-2)

/** A gate's footprint: centre, yaw, half width (pillars and beam span) and half depth (its roof). */
export interface GateBox {
  x: number;
  z: number;
  rot: number;
  hw: number;
  hd: number;
}

const slotCache = new WeakMap<Fabric, Placed[]>();

/** Do two boxes (centre, yaw as `toWorld`, half sizes) overlap? */
export function boxesMeet(a: GateBox, b: GateBox): boolean {
  const axes = [a.rot, b.rot].flatMap((r) => [
    { x: Math.cos(r), z: -Math.sin(r) },
    { x: Math.sin(r), z: Math.cos(r) },
  ]);
  const ext = (o: GateBox, ax: { x: number; z: number }) => {
    const ux = Math.cos(o.rot);
    const uz = -Math.sin(o.rot);
    const vx = Math.sin(o.rot);
    const vz = Math.cos(o.rot);
    return Math.abs(ux * ax.x + uz * ax.z) * o.hw + Math.abs(vx * ax.x + vz * ax.z) * o.hd;
  };
  for (const ax of axes) {
    const d = Math.abs((b.x - a.x) * ax.x + (b.z - a.z) * ax.z);
    if (d > ext(a, ax) + ext(b, ax)) return false;
  }
  return true;
}

/**
 * Is a gate's footprint clear of everything else of the town: the buildings and solid props of
 * every plot (its own included), poles, link supports, the ends of flights, the parked cars and
 * the gates already placed? `own`: the plot whose fence it stands in (its fence is meant).
 */
export function gateClear(g: GateBox, f: Fabric, fam: Family, road: FabricRoad, placed: GateBox[], plots: Iterable<Plot> = f.plots): boolean {
  const pad = 0.25;
  const box: GateBox = { ...g, hw: g.hw + pad, hd: g.hd + pad };
  for (const o of placed) if (boxesMeet(box, o)) return false;
  for (const pl of f.poles) if (boxesMeet(box, { x: pl.x, z: pl.z, rot: 0, hw: 0.3, hd: 0.3 })) return false;
  const half = fabricHalf(f, road);
  for (const l of f.links) {
    for (const s of linkSupports(l, road, half)) if (boxesMeet(box, { x: s.x, z: s.z, rot: 0, hw: 0.35, hd: 0.35 })) return false;
    if (l.kind === 'steps') for (const e of [l.a, l.b]) if (boxesMeet(box, { x: e.x, z: e.z, rot: 0, hw: 0.9, hd: 0.9 })) return false;
  }
  for (const p of plots) {
    if ((p.x - g.x) ** 2 + (p.z - g.z) ** 2 > (Math.hypot(p.w, p.d) / 2 + 8) ** 2) continue;
    const lay = layoutPlot(p, fam);
    for (const b of lay.buildings) {
      const c = toWorld(p.x, p.z, p.rot, b.lx, b.lz);
      if (boxesMeet(box, { x: c.x, z: c.z, rot: p.rot, hw: b.w / 2, hd: b.d / 2 })) return false;
    }
    for (const q of lay.props) {
      if (!q.solid && q.kind !== 'tree') continue;
      const c = toWorld(p.x, p.z, p.rot, q.lx, q.lz);
      if (boxesMeet(box, { x: c.x, z: c.z, rot: p.rot, hw: Math.max(0.3, q.w / 2), hd: Math.max(0.3, q.d / 2) })) return false;
    }
    for (const c of lotCars(p, lay)) if (boxesMeet(box, { x: c.x, z: c.z, rot: c.yaw, hw: CAR_W / 2, hd: CAR_L / 2 })) return false;
  }
  let slots = slotCache.get(f);
  if (!slots) slotCache.set(f, (slots = placeSlots(f, fam, road)));
  for (const t of slots) if (t.thing === 'car' && boxesMeet(box, { x: t.x, z: t.z, rot: t.yaw, hw: CAR_W / 2, hd: CAR_L / 2 })) return false;
  return true;
}

// ------------------------------------------------------------------ what was drawn (town-audit)

/** One end of a flight: its centre and the two corners of its edge, the level it is walked from or
 *  onto (`y`), and the lowest its structure reaches there (`bottom`). */
export interface FlightEnd {
  x: number;
  z: number;
  /** Across the flight: the corners are (x ± ax, z ± az). */
  ax: number;
  az: number;
  y: number;
  bottom: number;
}

export interface FlightRec {
  kind: 'front' | 'link' | 'shrine' | 'footbridge';
  foot: FlightEnd;
  top: FlightEnd;
  /** Points along its two sides at their lowest drawn edge (none: it stands on columns). */
  sides: { x: number; z: number; y: number }[];
  /** A plot the top lands on (its pad level is the surface there), else the ground. */
  topPlot?: number;
  footPlot?: number;
}

export interface ThingRec {
  kind: 'gate' | 'flight' | 'footbridge-foot';
  box: GateBox;
  /** Plots it belongs to (their own walls and fences are meant). */
  plots: number[];
}

/** Filled by the drawing code while `on` (town-audit.ts); off in the game. */
export const townLog: { on: boolean; flights: FlightRec[]; things: ThingRec[] } = { on: false, flights: [], things: [] };

/** A flight's footprint from its foot to its top, `hw` wide either side. */
export function flightBox(a: { x: number; z: number }, b: { x: number; z: number }, hw: number): GateBox {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  // (Yaw as `toWorld`: local +z along the flight.)
  return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, rot: Math.atan2(dx, dz), hw, hd: len / 2 };
}

/** A paddy's bund over its level (nipponMesh.ts draws it so). */
export const BUND_H = 0.34;

/** The walked surface at a point: the pad of a plot it stands on (not a field), else the ground. */
export function townSurface(plots: Iterable<Plot>, road: { heightAt(x: number, z: number): number }, x: number, z: number, inset = 0): number {
  let y = road.heightAt(x, z);
  let pad = -Infinity;
  for (const p of plots) {
    const { lx, lz } = toLocal(p, x, z);
    if (Math.abs(lx) > p.w / 2 - inset || Math.abs(lz) > p.d / 2 - inset) continue;
    // A paddy: walked on along its bund (a field's rim, BUND_H over its level), not in its water.
    if (p.kind === 'field') {
      if (Math.min(p.w / 2 - Math.abs(lx), p.d / 2 - Math.abs(lz)) <= 0.6) pad = Math.max(pad, p.y + BUND_H);
      continue;
    }
    pad = Math.max(pad, p.y);
  }
  return pad > -Infinity ? pad : y;
}

/** What is walked on at a point: a pad or a bund (`townSurface`), a forecourt as drawn (`frontY`), else the ground. */
export function walkedAt(plots: Plot[], road: FabricRoad, x: number, z: number): number {
  const y = townSurface(plots, road, x, z);
  if (y > road.heightAt(x, z) + 0.01) return y;
  // (Where two forecourts meet, the one of the plot it stands in front of.)
  let best: Plot | null = null;
  let past = Infinity;
  for (const p of plots) {
    if (!hasFront(p)) continue;
    const { lx, lz } = toLocal(p, x, z);
    if (Math.abs(lx) > p.w / 2 + 0.3 || lz < p.d / 2 - 0.01 || lz > p.d / 2 + setbackAt(p, road, lx)) continue;
    const o = Math.max(0, Math.abs(lx) - p.w / 2);
    if (o < past) (past = o), (best = p);
  }
  return best ? frontY(best, road, x, z) : y;
}
