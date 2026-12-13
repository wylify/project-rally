// What stands on a plot of the Japanese family (pure data, no THREE).
// townKit.ts `layoutPlot` hands the Japanese plots here; the colliders
// (`kitColliders`) and the meshes (nipponMesh.ts) both read the result, so
// they always agree.
//
// A plot of the fabric is a strip of land facing the road (local x along it,
// +z toward it). Instead of one big house per plot, a town plot is cut into a
// row of narrow units, Edo post-town style: machiya, small shops, garages,
// modern houses, a small apartment block now and then, with a narrow alley
// between some of them and sheds behind. The districts bring their own: the
// onsen its ryokan rows, a bathhouse and steam fields; the shrine quarter its
// temples (gate, main hall, pagoda, bell house, a big torii at the approach);
// the countryside its farmsteads and gassho houses. In front of the units
// stand the street's small things: vending machines, bikes, pots.
//
// Rolls come from `stream(p.seed, JP_SALT)`, a salt of its own: only the
// Japanese family's plots ever come here.

import type { Plot } from './fabric';
import { stream } from './noise';
import type { BuildingPart, PlotLayout, PropKind, PropPart, Roof } from './townKit';

const JP_SALT = 0x6a7c3e15;
/** Town-layout-4: which car parks are a konbini's lot, and which blocks have one on the ground floor (own streams). */
const KONBINI_SALT = 0x4b0e1d27;
const KON_FLOOR_SALT = 0x2c9f5a61;
const ST = 3.2;

/** The Japanese building types (BuildingPart.jp). */
export type JpType =
  | 'machiya'
  | 'shop'
  | 'konbini'
  | 'modern'
  | 'apart'
  | 'garage'
  | 'kura'
  | 'farm'
  | 'gassho'
  | 'inn'
  | 'bath'
  | 'hall'
  | 'gate'
  | 'pagoda'
  | 'belfry'
  | 'shrine';

/** The Japanese family's props (PropPart.kind). */
export type JpProp = 'bays' | 'bollard' | 'vend' | 'pots' | 'bike' | 'bikes' | 'mailbox' | 'aboard' | 'lantern' | 'chochin' | 'rail' | 'torii' | 'pillar' | 'dobei' | 'path' | 'censer' | 'veg' | 'hokora' | 'yubatake' | 'paysign' | 'channel';

const range = (r: () => number, a: number, b: number) => a + r() * (b - a);

interface Ctx {
  p: Plot;
  r: () => number;
  out: PlotLayout;
}

function bld(c: Ctx, jp: JpType, lx: number, lz: number, w: number, d: number, h: number, roof: Roof): BuildingPart {
  const b: BuildingPart = { lx, lz, w, d, h, roof, seed: Math.floor(c.r() * 1e9), jp };
  c.out.buildings.push(b);
  return b;
}

function prop(c: Ctx, kind: PropKind, lx: number, lz: number, w: number, d: number, h: number, solid: boolean): PropPart {
  const q: PropPart = { kind, lx, lz, w, d, h, seed: Math.floor(c.r() * 1e9), solid };
  c.out.props.push(q);
  return q;
}

/** Is a footprint (local, centred) inside the plot and clear of the buildings and solid props? */
function clear(c: Ctx, lx: number, lz: number, w: number, d: number, pad = 0.3): boolean {
  const { p, out } = c;
  if (Math.abs(lx) + w / 2 > p.w / 2 - 0.2 || Math.abs(lz) + d / 2 > p.d / 2 - 0.2) return false;
  for (const b of out.buildings) if (Math.abs(b.lx - lx) < (b.w + w) / 2 + pad && Math.abs(b.lz - lz) < (b.d + d) / 2 + pad) return false;
  for (const q of out.props) if (q.kind !== 'path' && Math.abs(q.lx - lx) < (q.w + w) / 2 + pad * 0.5 && Math.abs(q.lz - lz) < (q.d + d) / 2 + pad * 0.5) return false;
  // (Town-layout-2: nor in a parked car; they stand nose to the street, 1.8 x 4.2 m.)
  for (const q of out.cars) if (Math.abs(q.lx - lx) < (1.8 + w) / 2 + pad && Math.abs(q.lz - lz) < (4.2 + d) / 2 + pad) return false;
  return true;
}

// ------------------------------------------------------------------ a row of units

interface UnitSpec {
  jp: JpType;
  w: [number, number];
  d: [number, number];
  st: [number, number];
}

const UNITS: Record<string, UnitSpec> = {
  machiya: { jp: 'machiya', w: [3.6, 5.8], d: [8, 12], st: [2, 2] },
  shop: { jp: 'shop', w: [4, 6.5], d: [6.5, 10], st: [1, 3] },
  modern: { jp: 'modern', w: [5.8, 8.2], d: [6.5, 8.5], st: [2, 2] },
  apart: { jp: 'apart', w: [8, 11], d: [7, 9.5], st: [3, 4] },
  garage: { jp: 'garage', w: [3, 4.4], d: [5, 6.5], st: [1, 1] },
  kura: { jp: 'kura', w: [3.4, 4.6], d: [4.4, 6], st: [1, 1] },
  konbini: { jp: 'konbini', w: [9, 11.5], d: [8.5, 11], st: [1, 1] },
  inn: { jp: 'inn', w: [7, 11.5], d: [8, 12], st: [2, 4] },
};

function choose(r: () => number, w: Record<string, number>): string {
  const keys = Object.keys(w);
  let x = r() * keys.reduce((a, k) => a + w[k], 0);
  for (const k of keys) if ((x -= w[k]) <= 0) return k;
  return keys[keys.length - 1];
}

/**
 * Units side by side across the plot, their fronts near `front` (local z of the
 * street face). Neighbours get different eave heights (so their roofs never lie
 * in one plane), and now and then an alley between them.
 */
function unitRow(c: Ctx, weights: Record<string, number>, front: number, maxD: number, alleyP: number, detail: boolean): BuildingPart[] {
  const { p, r } = c;
  const x0 = -p.w / 2 + 0.3;
  const x1 = p.w / 2 - 0.3;
  const got: BuildingPart[] = [];
  let x = x0;
  let lastH = -1;
  while (x1 - x > 2.8) {
    let key = choose(r, weights);
    let s = UNITS[key];
    let w = range(r, s.w[0], s.w[1]);
    const left = x1 - x;
    if (w > left) {
      // The last unit fills what is left, as a garage or a narrow house if it is small.
      if (left < s.w[0] * 0.8) {
        key = left < 4.5 ? 'garage' : 'machiya';
        s = UNITS[key];
      }
      w = Math.min(left, Math.max(w, s.w[0]));
      w = left;
    } else if (left - w < 2.8) w = left;
    if (w < 2.6) break;
    const d = Math.min(maxD, range(r, s.d[0], s.d[1]));
    if (d < 4) break;
    const storeys = Math.round(range(r, s.st[0] - 0.49, s.st[1] + 0.49));
    let h = key === 'garage' ? 2.7 : key === 'kura' ? 5.2 : key === 'konbini' ? 4.2 : storeys * ST - (key === 'machiya' ? 0.6 : 0);
    h += range(r, -0.15, 0.25);
    if (lastH > 0 && Math.abs(h - lastH) < 0.3) h = lastH + (r() < 0.5 ? -0.35 : 0.35);
    lastH = h;
    const set = detail ? range(r, -0.25, 0.35) : 0;
    const roof: Roof = key === 'apart' || key === 'konbini' ? 'flat' : key === 'modern' && r() < 0.4 ? 'hip' : 'gable';
    got.push(bld(c, s.jp, x + w / 2, front - set - d / 2, w - 0.05, d, h, roof));
    x += w;
    // An alley (1-1.5 m) between some units.
    if (r() < alleyP && x1 - x > 4) x += range(r, 1.0, 1.5);
  }
  return got;
}

// ------------------------------------------------------------------ the street's small things

/** Fixtures in the strip between the unit fronts and the plot's front edge. */
function streetFront(c: Ctx, units: BuildingPart[], onsen: boolean): void {
  const { p, r } = c;
  const edge = p.d / 2;
  for (let k = 0; k < units.length; k++) {
    const u = units[k];
    const face = u.lz + u.d / 2;
    const strip = edge - face;
    if (strip < 0.7) continue;
    const z = face + Math.min(strip, 1.6) / 2;
    const room = Math.min(strip - 0.15, 1.2);
    const v = r();
    const xl = u.lx - u.w / 2 + 0.6;
    const xr = u.lx + u.w / 2 - 0.6;
    if ((u.jp === 'shop' || u.jp === 'konbini' || u.jp === 'garage') && v < 0.5 && room >= 0.85 && u.w > 3.2) {
      // A row of vending machines against the wall.
      const n = Math.min(Math.floor((u.w - 0.8) / 1.0), 1 + Math.floor(r() * 3));
      const vx = r() < 0.5 ? xl - 0.1 + (n * 1.0) / 2 : xr + 0.1 - (n * 1.0) / 2;
      prop(c, 'vend', vx, face + 0.45, n * 1.0, 0.8, 1.84, true);
    } else if (v < 0.75 && room >= 0.5) {
      // Potted plants by the door, two to four.
      const n = 2 + Math.floor(r() * 3);
      prop(c, 'pots', r() < 0.5 ? xl + n * 0.25 : xr - n * 0.25, face + 0.28, n * 0.5, 0.45, 0.7, false);
    }
    if (r() < 0.35 && room >= 0.6 && u.w > 4) prop(c, 'bike', u.lx + range(r, -0.3, 0.3) * u.w, z, 1.7, 0.6, 1.0, false);
    if (u.jp !== 'garage' && r() < 0.2 && room >= 0.5) prop(c, 'mailbox', xr, face + 0.3, 0.4, 0.4, 1.3, false);
    if ((u.jp === 'shop' || u.jp === 'inn') && r() < 0.35 && room >= 0.7) prop(c, 'aboard', u.lx + range(r, -0.25, 0.25) * u.w, edge - 0.45, 0.6, 0.5, 1.0, false);
    if (u.jp === 'inn' && room >= 0.8) for (const s of [-1, 1]) if (r() < 0.6) prop(c, 'lantern', u.lx + s * (u.w / 2 - 0.7), edge - 0.5, 0.7, 0.7, 1.9, true);
  }
  // (Corner mirrors once stood at the alley mouths: their draws are still taken.)
  for (let k = 1; k < units.length; k++) {
    const a = units[k - 1];
    const b = units[k];
    const gap = b.lx - b.w / 2 - (a.lx + a.w / 2);
    if (gap > 0.9) r();
  }
  // Paper lanterns strung along the fronts (onsen): glow at night.
  if (onsen && units.length) prop(c, 'chochin', 0, edge - 0.25, p.w - 1.2, 0.2, 3.0, false);
  // (Lone utility poles once stood at plot corners, wired to nothing: their draws are still taken.
  // The poles along the road, fabric.ts, carry the line.)
  if (!onsen && r() < 0.35 && p.w > 7) r();
  // Bollards and a guard rail on a footpath edge where the strip is wide.
  if (units.length && Math.min(...units.map((u) => edge - u.lz - u.d / 2)) > 1.4 && r() < 0.4) prop(c, 'rail', 0, edge - 0.2, p.w - 1.0, 0.15, 0.8, false);
}

// ------------------------------------------------------------------ town plots

function townPlot(c: Ctx, onsen: boolean): void {
  const { p, r, out } = c;
  const fc = range(r, 0.9, 1.8);
  const front = p.d / 2 - fc;
  const dense = p.density >= 0.62 || p.district === 'machi';
  const w: Record<string, number> = onsen
    ? { inn: 4, shop: 1.5, machiya: 1 }
    : dense
      ? { machiya: 5, shop: 3, modern: 1.2, apart: p.row === 0 ? 0.35 : 0.6, garage: 0.8, konbini: p.row === 0 ? 0.25 : 0 }
      : { modern: 3, machiya: 1.5, shop: 0.8, garage: 1.2, apart: 0.3, kura: 0.4 };
  // A bathhouse: the onsen's landmark, on a wide front plot.
  if (onsen && p.row === 0 && p.w >= 12 && p.d >= 11 && landmarkSlot(p, 150, 18)) {
    const bd = Math.min(p.d - fc - 0.6, 16);
    bld(c, 'bath', 0, front - bd / 2, p.w - 1.2, bd, 2 * ST + 0.4, 'hip');
    for (const s of [-1, 1]) prop(c, 'lantern', s * (p.w / 2 - 0.8), p.d / 2 - 0.5, 0.7, 0.7, 2.2, true);
    prop(c, 'chochin', 0, p.d / 2 - 0.25, p.w - 1.2, 0.2, 3.4, false);
    return;
  }
  const maxD = p.d - fc - 0.4;
  const units = unitRow(c, w, front, maxD, dense ? 0.3 : 0.5, p.row === 0);
  // Sheds, garages and storehouses in the back yards.
  for (const u of units) {
    const back = u.lz - u.d / 2 - (-p.d / 2 + 0.3);
    if (back < 3.6 || r() < 0.45) continue;
    const kind = r() < 0.5 ? 'garage' : r() < 0.6 ? 'kura' : 'garage';
    const sw = Math.min(u.w - 0.4, kind === 'kura' ? 4 : 3.4);
    const sd = Math.min(back - 0.6, kind === 'kura' ? 5 : 4.2);
    if (sw < 2.4 || sd < 2.6) continue;
    const z = -p.d / 2 + 0.3 + sd / 2;
    if (clear(c, u.lx, z, sw, sd, 0.2)) bld(c, kind === 'kura' ? 'kura' : 'garage', u.lx, z, sw, sd, kind === 'kura' ? 4.6 : 2.6, 'gable');
  }
  // Laundry on poles and AC units hang off the units' backs and sides: drawn with them.
  if (p.row === 0) streetFront(c, units, onsen);
  // Town-layout-4: now and then a konbini on the ground floor of a block on the street.
  if (p.row === 0 && !onsen && dense) {
    const kr = stream(p.seed, KON_FLOOR_SALT);
    const at = units.find((u) => u.jp === 'apart' && u.w >= 8);
    if (at && kr() < 0.3) at.kon = Math.floor(kr() * 3) as 0 | 1 | 2;
  }
  void out;
}

// ------------------------------------------------------------------ the shrine quarter: a temple

function temple(c: Ctx): void {
  const { p, r, out } = c;
  const W = p.w;
  const D = p.d;
  // The great torii at the approach, near the street.
  const tw = Math.min(7.2, W - 4);
  const tz = D / 2 - 1.0;
  prop(c, 'torii', 0, tz, tw + 1.6, 1.0, Math.min(10, tw * 1.35), false);
  for (const s of [-1, 1]) prop(c, 'pillar', (s * tw) / 2, tz, 0.9, 0.9, Math.min(10, tw * 1.35), true);
  // The sanmon gate, then walls (dobei) from its sides to the plot's edges.
  const gw = Math.min(7.5, W - 6);
  const gd = 3.6;
  const gz = tz - 2.2 - gd / 2;
  bld(c, 'gate', 0, gz, gw, gd, 4.2, 'hip');
  const wallL = W / 2 - gw / 2 - 0.2;
  if (wallL > 0.6) for (const s of [-1, 1]) prop(c, 'dobei', s * (gw / 2 + wallL / 2 + 0.1), gz, wallL, 0.5, 2.0, true);
  // The main hall at the back, the pagoda beside it on wide plots, a bell house in the yard.
  const side = r() < 0.5 ? -1 : 1;
  const P = Math.min(7.5, Math.max(5.6, W * 0.3));
  const withPagoda = W - P - 2.2 >= 8.5;
  const hw = Math.min(withPagoda ? W - P - 2.2 : W - 4, 15);
  const hd = Math.min(Math.max(7, gz - gd / 2 - -D / 2 - 6.5), 11);
  const hz = -D / 2 + 0.8 + hd / 2;
  const hx = withPagoda ? -side * (W / 2 - 0.6 - hw / 2) : 0;
  if (hd >= 6 && hw >= 7) bld(c, 'hall', hx, hz, hw, hd, 4.6, 'hip');
  if (withPagoda) {
    const px = side * (W / 2 - 0.5 - P / 2);
    const pz = Math.min(hz, gz - gd / 2 - 1 - P / 2);
    if (clear(c, px, pz, P, P, 0.2)) bld(c, 'pagoda', px, pz, P, P, 20, 'hip');
  }
  const yardZ = (hz + hd / 2 + gz - gd / 2) / 2;
  const bx = -side * (W / 2 - 2.6);
  if (clear(c, bx, yardZ, 3.4, 3.4, 0.3)) bld(c, 'belfry', bx, yardZ, 3.4, 3.4, 3.4, 'hip');
  // The approach: a stone path from the torii to the hall, lanterns along it, a censer before the hall.
  const pathLen = tz - (hz + hd / 2);
  prop(c, 'path', 0, (tz + hz + hd / 2) / 2, 2.2, pathLen, 0.06, false);
  const n = Math.floor(((gz - gd / 2) - (hz + hd / 2) - 2) / 3.2);
  for (let k = 0; k < n; k++) {
    const z = gz - gd / 2 - 1.8 - k * 3.2;
    for (const s of [-1, 1]) if (clear(c, s * 2.2, z, 0.7, 0.7, 0)) prop(c, 'lantern', s * 2.2, z, 0.7, 0.7, 1.9, true);
  }
  const cz = hz + hd / 2 + 2.2;
  if (clear(c, 0, cz, 1.2, 1.2, 0)) prop(c, 'censer', 0, cz, 1.2, 1.2, 1.6, true);
  // Pines and a sakura in the yard.
  for (let k = 0; k < 3; k++) {
    const x = (r() < 0.5 ? -1 : 1) * range(r, 3, W / 2 - 1.5);
    const z = range(r, -D / 2 + 1.5, gz - gd / 2 - 1);
    if (clear(c, x, z, 2.4, 2.4, 0.2)) prop(c, 'tree', x, z, 0.8, 0.8, range(r, 4.5, 7), true);
  }
  // A plastered wall round the sides and back.
  out.fence = 'none';
  const wz0 = -D / 2 + 0.3;
  const sideLen = gz - wz0;
  for (const s of [-1, 1]) prop(c, 'dobei', s * (W / 2 - 0.3), (gz + wz0) / 2, 0.5, sideLen, 2.0, true);
  prop(c, 'dobei', 0, wz0, W - 0.6, 0.5, 2.0, true);
}

/** A smaller temple between the great ones: a hall behind a roofed gate in a plastered wall, lanterns, trees. */
function subTemple(c: Ctx): void {
  const { p, r, out } = c;
  const W = p.w;
  const D = p.d;
  const hw = Math.min(W - 4, 11);
  const hd = Math.min(D - 8, 8.5);
  if (hw < 6 || hd < 5) return townPlot(c, false);
  const hz = -D / 2 + 0.8 + hd / 2;
  bld(c, 'hall', (r() - 0.5) * (W - hw - 2), hz, hw, hd, 3.8, 'hip');
  prop(c, 'path', 0, (D / 2 + hz + hd / 2) / 2, 1.6, D / 2 - (hz + hd / 2), 0.06, false);
  for (const s of [-1, 1]) if (clear(c, s * 1.8, D / 2 - 2.2, 0.7, 0.7, 0)) prop(c, 'lantern', s * 1.8, D / 2 - 2.2, 0.7, 0.7, 1.7, true);
  for (let k = 0; k < 2; k++) {
    const x = (r() < 0.5 ? -1 : 1) * range(r, 2.5, W / 2 - 1.5);
    const z = range(r, hz + hd / 2 + 1.5, D / 2 - 3);
    if (clear(c, x, z, 2.2, 2.2, 0.2)) prop(c, 'tree', x, z, 0.8, 0.8, range(r, 4, 6.5), true);
  }
  if (r() < 0.5) {
    const bx = (r() < 0.5 ? -1 : 1) * (W / 2 - 2.4);
    const bz = range(r, hz + hd / 2 + 2, D / 2 - 3);
    if (clear(c, bx, bz, 3.2, 3.2, 0.3)) bld(c, 'belfry', bx, bz, 3.2, 3.2, 3.2, 'hip');
  }
  // The street wall with a roofed gate (kabukimon) in it.
  out.fence = 'wall';
  out.fenceH = 1.8;
  out.gate = p.drop <= 0.5 ? 0 : null;
}

/**
 * One plot in a stretch of `every` road samples (alternating sides) gets a
 * landmark: its centre falls in the first `win` samples of the stretch. Pure
 * per plot, so the colliders and the meshes agree without seeing each other.
 */
function landmarkSlot(p: Plot, every: number, win: number): boolean {
  const k = Math.floor(p.i / every);
  return p.side === (k % 2 ? -1 : 1) && p.i - k * every < win;
}

// ------------------------------------------------------------------ the countryside

function farmstead(c: Ctx): void {
  const { p, r } = c;
  const fc = range(r, 2, 4);
  const front = p.d / 2 - fc;
  const gassho = p.seed % 5 < 2;
  const mw = Math.min(p.w - 1.2, gassho ? range(r, 9, 12) : range(r, 9, 13));
  const md = Math.min(p.d - fc - 1, gassho ? range(r, 7, 9) : range(r, 7, 9.5));
  if (mw < 6 || md < 5) return townPlot(c, false);
  const mx = (r() - 0.5) * (p.w - mw - 1.2);
  bld(c, gassho ? 'gassho' : 'farm', mx, front - md / 2, mw, md, gassho ? 2.6 : 4.0, 'gable');
  // A storehouse and a shed beside it.
  const sides = [-1, 1].sort(() => r() - 0.5);
  for (const s of sides) {
    const x0 = s < 0 ? -p.w / 2 + 0.4 : mx + mw / 2 + 0.8;
    const x1 = s < 0 ? mx - mw / 2 - 0.8 : p.w / 2 - 0.4;
    const room = x1 - x0;
    if (room < 3) continue;
    const kind = r() < 0.5 ? 'kura' : 'garage';
    const sw = Math.min(room, kind === 'kura' ? 4.2 : 4.4);
    const sd = kind === 'kura' ? 5 : 5.5;
    const z = front - sd / 2 - range(r, 0, 2);
    if (clear(c, (x0 + x1) / 2, z, sw, sd, 0.3)) bld(c, kind, (x0 + x1) / 2, z, sw, sd, kind === 'kura' ? 4.8 : 2.8, 'gable');
  }
  // Behind: a kitchen garden; in front: firewood, a persimmon, a wayside shrine at the corner.
  const back = front - md - 0.6 - (-p.d / 2 + 0.4);
  if (back > 2.5) prop(c, 'veg', mx, -p.d / 2 + 0.4 + back / 2, Math.min(mw, p.w - 1), back - 0.6, 0.5, false);
  if (r() < 0.6) {
    const x = mx + (r() < 0.5 ? -1 : 1) * (mw / 2 - 1.5);
    if (clear(c, x, front + 0.8, 2.4, 1.0, 0.1)) prop(c, 'wood', x, front + 0.8, 2.4, 1.0, 1.3, true);
  }
  if (r() < 0.5) {
    const x = (r() < 0.5 ? -1 : 1) * (p.w / 2 - 1.6);
    if (clear(c, x, p.d / 2 - 1.4, 1.6, 1.6, 0.2)) prop(c, 'tree', x, p.d / 2 - 1.4, 0.8, 0.8, range(r, 4, 6), true);
  }
  if (r() < 0.3) {
    const x = (r() < 0.5 ? -1 : 1) * (p.w / 2 - 1.0);
    if (clear(c, x, p.d / 2 - 0.8, 1.2, 1.0, 0.1)) prop(c, 'hokora', x, p.d / 2 - 0.8, 1.0, 0.9, 1.6, true);
  }
  if (r() < 0.4) c.out.fence = 'hedge';
  c.out.fenceH = 0.9;
}

/** A house of the outskirts: a modern or older house with its garage and garden. */
function outskirtHouse(c: Ctx): void {
  const { p, r, out } = c;
  const fc = range(r, 2.2, 4);
  const front = p.d / 2 - fc;
  const modern = r() < 0.6;
  const hw = Math.min(p.w - 4.5, range(r, 6.5, 9));
  const hd = Math.min(p.d - fc - 1.5, range(r, 6.5, 8.5));
  if (hw < 5 || hd < 5) return townPlot(c, false);
  const gs = r() < 0.5 ? -1 : 1;
  const hx = -gs * (p.w / 2 - 0.4 - hw / 2);
  const h = 2 * ST - (modern ? 0 : 0.4) + range(r, -0.1, 0.2);
  bld(c, modern ? 'modern' : 'machiya', hx, front - hd / 2, hw, hd, h, modern && r() < 0.4 ? 'hip' : 'gable');
  const gx0 = hx + gs * (hw / 2 + 0.5);
  const gx1 = gs * (p.w / 2 - 0.4);
  const room = Math.abs(gx1 - gx0);
  if (room >= 3) {
    const gw = Math.min(room, 3.6);
    const gx = gx0 + gs * (gw / 2);
    if (r() < 0.55) bld(c, 'garage', gx, front - 3, gw, 5.6, 2.6, 'gable');
    else if (p.d / 2 - (front - 5) > 0) out.cars.push({ lx: gx, lz: p.d / 2 - 2.6, rot: r() < 0.5 ? 0 : Math.PI, tint: Math.floor(r() * 5) });
  }
  for (let k = 0; k < 2; k++) {
    const x = range(r, -p.w / 2 + 1, p.w / 2 - 1);
    const z = range(r, front + 0.6, p.d / 2 - 0.8);
    if (clear(c, x, z, 1.4, 1.2, 0.2)) prop(c, 'shrub', x, z, 1.4, 1.2, range(r, 0.8, 1.3), false);
  }
  if (r() < 0.4 && clear(c, hx + gs * 0, front + 0.35, 1.2, 0.45, 0)) prop(c, 'pots', hx + (r() - 0.5) * hw * 0.5, front + 0.3, 1.2, 0.45, 0.7, false);
  if (r() < 0.5) {
    out.fence = r() < 0.5 ? 'hedge' : 'wall';
    out.fenceH = 1.0;
    if (out.fence === 'wall' && p.drop <= 0.5) out.gate = gx0 + gs * 1.8;
  }
}

// ------------------------------------------------------------------ other plots

function steamField(c: Ctx): void {
  const { p, r } = c;
  // The yubatake: a walled hot-water field with rows of wooden troughs, railed all round.
  const w = p.w - 2;
  const d = Math.min(p.d - 2.5, 14);
  prop(c, 'yubatake', 0, p.d / 2 - 1.2 - d / 2, w, d, 1.0, false);
  for (let k = 0; k < 2; k++) {
    const x = (k ? 1 : -1) * (w / 2 - 0.5);
    prop(c, 'lantern', x, p.d / 2 - 0.6, 0.7, 0.7, 1.9, true);
  }
  void r;
  c.out.fence = 'rail';
  c.out.fenceH = 1.0;
}

/**
 * Town-layout-4: a car park in town that is a konbini's lot. A low flat-roofed store across the back,
 * the strip in front of its glass left for its dressing (japan-towns-2 `konbiniFront`), then a row of
 * painted bays with wheel stops, cars nosed in, bollards at the ends; a shallow lot gets bollards only.
 * Its own stream decides; returns false to leave the plot a coin car park.
 */
function konbiniLot(c: Ctx): boolean {
  const { p, out } = c;
  if (p.row !== 0 || p.density < 0.42 || p.district === 'shrine' || p.district === 'terraces' || p.w < 8 || p.d < 10) return false;
  const kr = stream(p.seed, KONBINI_SALT);
  if (kr() > 0.6) return false;
  const strip = 1.2;
  const back = -p.d / 2 + 0.7;
  const bay = (lx: number, lz: number, n: number) => {
    out.props.push({ kind: 'bays', lx, lz, w: n * 2.5, d: 5, h: 0.12, seed: Math.floor(kr() * 1e9), solid: false });
    for (let k = 0; k < n; k++) if (kr() < 0.5) out.cars.push({ lx: lx + (k - (n - 1) / 2) * 2.5, lz: lz + 0.2, rot: Math.PI, tint: Math.floor(kr() * 5) });
    for (const s of [-1, 1]) out.props.push({ kind: 'bollard', lx: lx + s * ((n * 2.5) / 2 + 0.3), lz: lz + 2.2, w: 0.3, d: 0.3, h: 0.9, seed: 0, solid: true });
  };
  // Deep enough: the store across the back, bays in front of it. Wide enough: the store to one side,
  // the bays beside it off the street. Else the store alone, bollards along its front.
  const deep = p.d >= 14.4;
  const side = !deep && p.w >= 12.5;
  const w = deep ? Math.min(p.w - 1.0, range(kr, 9.5, 14)) : side ? range(kr, 8.5, Math.min(10, p.w - 3.8)) : Math.min(p.w - 1.0, range(kr, 9, 12));
  const d = Math.max(7, Math.min(p.d - (deep ? 7.4 : 2.6), range(kr, 8.5, 10.5)));
  const left = kr() < 0.5 ? -1 : 1;
  const lx = side ? left * (p.w / 2 - 0.6 - w / 2) : 0;
  const store: BuildingPart = { lx, lz: back + d / 2, w, d, h: 4.2 + range(kr, -0.1, 0.2), roof: 'flat', seed: Math.floor(kr() * 1e9), jp: 'konbini', kon: Math.floor(kr() * 3) as 0 | 1 | 2 };
  out.buildings.push(store);
  const face = store.lz + d / 2;
  if (deep) bay(0, face + strip + 2.5, Math.floor((p.w - 1.6) / 2.5));
  else if (side) {
    const span = p.w - w - 1.6;
    const n = Math.floor(span / 2.5);
    if (n >= 1) bay(-left * (p.w / 2 - 0.5 - (n * 2.5) / 2), p.d / 2 - 0.4 - 2.5 - 2.2 + 2.2, n);
  } else {
    const n = Math.max(2, Math.floor(w / 3));
    for (let k = 0; k <= n; k++) out.props.push({ kind: 'bollard', lx: lx - w / 2 + (k * w) / n, lz: Math.min(face + strip + 0.2, p.d / 2 - 0.4), w: 0.3, d: 0.3, h: 0.9, seed: 0, solid: true });
  }
  return true;
}

function coinParking(c: Ctx): void {
  const { p, r, out } = c;
  const bays = Math.floor((p.w - 2) / 2.6);
  const lz = p.d >= 12 ? [p.d / 2 - 3.2, -p.d / 2 + 3.2] : [0];
  for (const [ri, z] of lz.entries())
    for (let k = 0; k < bays; k++) {
      if (r() < 0.45) continue;
      out.cars.push({ lx: (k - (bays - 1) / 2) * 2.6, lz: z, rot: ri === 0 ? Math.PI : 0, tint: Math.floor(r() * 5) });
    }
  // The pay machine and its sign, a vending pair at the corner, a bike rack.
  prop(c, 'paysign', -p.w / 2 + 0.7, p.d / 2 - 0.5, 0.5, 0.5, 3.2, true);
  if (p.d >= 12) {
    prop(c, 'vend', p.w / 2 - 1.3, 0, 2.0, 0.8, 1.84, true);
    if (r() < 0.6) prop(c, 'bikes', -p.w / 2 + 2.6, 0, 3.2, 1.6, 1.0, false);
  }
}

// ------------------------------------------------------------------ entry

/** The layout of a plot of the Japanese family (see townKit.ts layoutPlot). */
export function layoutJapan(p: Plot, out: PlotLayout): PlotLayout {
  const c: Ctx = { p, r: stream(p.seed, JP_SALT), out };
  const onsen = p.district === 'onsen';
  const rural = p.district === 'terraces' || (p.density < 0.34 && p.district !== 'machi' && p.district !== 'onsen');
  switch (p.kind) {
    case 'building':
      if (rural) farmstead(c);
      else if (!onsen && p.density < 0.5 && p.row === 0 && p.seed % 3 === 0) outskirtHouse(c);
      else townPlot(c, onsen);
      break;
    case 'compound':
      if (p.district === 'shrine' && p.row === 0 && p.w >= 13 && p.d >= 15 && landmarkSlot(p, 220, 30)) temple(c);
      else if (p.district === 'shrine' && p.w >= 11 && p.d >= 12) subTemple(c);
      else if (rural || p.density < 0.5) farmstead(c);
      else townPlot(c, onsen);
      break;
    case 'parking':
      if (onsen && p.w >= 8) steamField(c);
      else if (konbiniLot(c)) break;
      else coinParking(c);
      break;
    case 'garden':
    case 'empty':
      if (onsen && p.w >= 8 && p.d >= 7 && p.row === 0) {
        steamField(c);
        break;
      }
      if (p.kind === 'empty') {
        // A gravel lot with a shed, a kei truck's worth of junk, a bike or two.
        const r = c.r;
        if (p.w > 6 && r() < 0.6) bld(c, 'garage', (r() - 0.5) * (p.w - 5), -p.d / 2 + 3.2, 3.6, 5.2, 2.6, 'gable');
        for (let k = 0; k < 2; k++) {
          const x = range(r, -p.w / 2 + 1.2, p.w / 2 - 1.2);
          const z = range(r, -p.d / 2 + 1.2, p.d / 2 - 1.5);
          if (clear(c, x, z, 2, 2, 0.2)) prop(c, r() < 0.5 ? 'rubble' : 'pile', x, z, range(r, 1.5, 2.5), range(r, 1.5, 2.5), range(r, 0.5, 1.2), false);
        }
        break;
      }
      garden(c);
      break;
    case 'field':
      // Terraced rice: a stone-lined channel runs down one side now and then.
      if (p.w > 8 && p.seed % 3 !== 2) prop(c, 'channel', (p.seed % 2 ? 1 : -1) * (p.w / 2 - 0.45), 0, 0.8, p.d - 0.2, 0.3, false);
      break;
    default:
      break;
  }
  return out;
}

function garden(c: Ctx): void {
  const { p, r, out } = c;
  const k = 2 + Math.floor(r() * 3);
  for (let t = 0; t < k; t++) {
    const x = range(r, -p.w / 2 + 1.2, p.w / 2 - 1.2);
    const z = range(r, -p.d / 2 + 1.2, p.d / 2 - 1.6);
    const s = range(r, 1.2, 2.2);
    if (clear(c, x, z, s, s, 0.2)) prop(c, 'shrub', x, z, s, s, range(r, 0.8, 1.6), false);
  }
  if (r() < 0.7) {
    const x = range(r, -p.w / 2 + 2, p.w / 2 - 2);
    const z = range(r, -p.d / 2 + 2, p.d / 2 - 2.5);
    if (clear(c, x, z, 2, 2, 0.2)) prop(c, 'tree', x, z, 0.8, 0.8, range(r, 4, 7), true);
  }
  if (r() < 0.5) {
    const x = range(r, -p.w / 2 + 1, p.w / 2 - 1);
    const z = range(r, -p.d / 2 + 1, p.d / 2 - 1.5);
    if (clear(c, x, z, 0.8, 0.8, 0.2)) prop(c, 'lantern', x, z, 0.7, 0.7, 1.9, true);
  }
  out.fence = r() < 0.55 ? 'hedge' : 'wall';
  out.fenceH = r() < 0.5 ? 1.0 : 1.3;
}
