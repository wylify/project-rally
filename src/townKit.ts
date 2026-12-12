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
import { industrialExtras } from './industryPlots';
import { layoutJapan } from './nipponLayout';
import type { JpProp, JpType } from './nipponLayout';
import { stream } from './noise';
import type { Obstacle } from './stage';

export const STOREY = 3.2;

const LAYOUT_SALT = 0x3a11b0d1;
const SLOT_SALT = 0x4c2d9e63;
const STREET_SALT = 0x51f3a7b9;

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
}

export type PropKind = 'crate' | 'barrel' | 'container' | 'pile' | 'tank' | 'shrub' | 'tree' | 'rubble' | 'pallet' | 'wood' | 'pump' | 'sign' | 'crane' | 'wagon' | 'hull' | JpProp;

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
  if (jp && !(p.kind === 'compound' && p.district === 'shrine' && p.seed % 3 === 0)) return layoutJapan(p, out);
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
  if (!jp) industrialExtras(p, out);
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
    out.push({ x: s.x, y: road.heightAt(s.x, s.z), z: s.z, yaw, thing, tint: Math.floor(r() * 6), plot: s.plot });
  }
  return out;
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

export type StreetEnd = 'wall' | 'gate' | 'barrier';

export function streetEnd(s: Street): StreetEnd {
  const v = stream(((Math.round(s.x1) * 73856093) ^ (Math.round(s.z1) * 19349663)) >>> 0, STREET_SALT)();
  return v < 0.45 ? 'wall' : v < 0.75 ? 'gate' : 'barrier';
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
    if (p.drop > 0.5) addBox(out, p.id, p.x, p.z, p.rot, p.w / 2, p.d / 2, p.y + 0.15, 'wall');
    for (const b of lay.buildings) {
      const c = toWorld(p.x, p.z, p.rot, b.lx, b.lz);
      const top = p.y + b.h + (b.roof === 'flat' ? 0.6 : Math.min(b.w, b.d) * 0.2 + 0.4);
      addBox(out, p.id, c.x, c.z, p.rot, b.w / 2, b.d / 2, top);
    }
    for (const q of lay.props) {
      if (!q.solid) continue;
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
    const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1;
    const dx = (s.x1 - s.x0) / len;
    const dz = (s.z1 - s.z0) / len;
    const yaw = Math.atan2(dx, dz);
    const end = streetEnd(s);
    const gy = road.heightAt(s.x1, s.z1);
    addBox(out, -1, s.x1 + dx * 0.4, s.z1 + dz * 0.4, yaw, s.half + 0.8, 0.4, gy + (end === 'barrier' ? 1.1 : 3));
  }
  for (const pole of f.poles) out.push({ plot: -1, o: { x: pole.x, z: pole.z, r: 0.28, kind: 'house', scale: 1, h: fam === 'japan' ? 8.5 : 7 } });
  for (const l of f.links)
    for (const s of linkSupports(l, road, half)) {
      const g = road.heightAt(s.x, s.z);
      out.push({ plot: -1, o: { x: s.x, z: s.z, r: 0.3, kind: 'house', scale: 1, h: Math.max(1, s.y - g) } });
    }
  for (const t of placeSlots(f, fam, road)) {
    if (t.thing === 'car') addBox(out, t.plot, t.x, t.z, t.yaw, CAR_W / 2, CAR_L / 2, t.y + 1.45);
    else if (t.thing === 'vending') out.push({ plot: t.plot, o: { x: t.x, z: t.z, r: 0.5, kind: 'house', scale: 1, h: 1.8 } });
  }
  return out;
}
