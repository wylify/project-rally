// The old quarters of the Japanese towns (districts `oldtown`, `matsuri`,
// `onsenstreet`; districts.ts `quarters`): what stands on their plots. Pure
// data like nipponLayout.ts, which hands these plots here; the colliders
// (townKit.ts `kitColliders`) and the meshes (nipponOldMesh.ts) read the same.
//
// - oldtown: a merchant street of the Edo days (Gion, Takayama, Kurashiki):
//   dark two-storey machiya behind their lattices, white kura with black
//   namako walls, tea houses with noren and red benches, a sake brewery with
//   its cedar ball; behind earthen walls the samurai houses with their roofed
//   gates and pines. Some blocks hang lanterns from the eaves and set andon on
//   the step; others stay dark and quiet (`lanternsAt`).
// - matsuri: the same street in festival: fronts stand back for a row of stalls
//   under awnings, banners (nobori) on poles, people; a festival float (dashi)
//   on the squares. The lantern strings over the street are the set piece's.
// - onsenstreet: rows of ryokan and small shops wall to wall, gas lamps at their
//   doors, in one of three characters (`Plot.look`): grand (Ginzan), willow-lined
//   (Kinosaki), a small rocky village (Yunomine); steam fields on the empty lots.
//   The houses are onsenHouses.ts's, the hot stream in front nipponStream.ts's.
//
// Rolls come from `stream(p.seed, OLD_SALT)`: only these districts' plots come here.

import type { OnsenLook } from './districts';
import type { Plot } from './fabric';
import { stream } from './noise';
import type { BuildingPart, PlotLayout, PropKind, PropPart } from './townKit';

const OLD_SALT = 0x0c1d7a55;

/** Building types of the old quarters (BuildingPart.jp). */
export type OldType = 'koshiya' | 'okura' | 'ochaya' | 'sakaya' | 'buke' | 'yamon' | 'yado' | 'mise';
/** Props of the old quarters (PropPart.kind). */
export type OldProp = 'andon' | 'bench' | 'willow' | 'bukewall' | 'yatai' | 'nobori' | 'crowd' | 'dashi' | 'gaslamp' | 'barrels' | 'screen' | 'steambox' | 'planter';

export const OLD_DISTRICTS = ['oldtown', 'matsuri', 'onsenstreet'] as const;
export function isOld(d: string | null): boolean {
  return d === 'oldtown' || d === 'matsuri' || d === 'onsenstreet';
}

/** Quiet old-town blocks with lanterns hung out, and those without: by stretches of ~200 m. Festival streets always. */
export function lanternsAt(district: string | null, i: number): boolean {
  if (district === 'matsuri' || district === 'onsenstreet') return true;
  const k = Math.floor(i / 200);
  return ((Math.imul(k + 0x3c1, 0x9e3779b1) >>> 16) & 3) !== 0;
}

const range = (r: () => number, a: number, b: number) => a + r() * (b - a);

interface Ctx {
  p: Plot;
  r: () => number;
  out: PlotLayout;
}

function bld(c: Ctx, jp: OldType | 'kura' | 'machiya', lx: number, lz: number, w: number, d: number, h: number, roof: BuildingPart['roof'] = 'gable'): BuildingPart {
  const b: BuildingPart = { lx, lz, w, d, h, roof, seed: Math.floor(c.r() * 1e9), jp };
  c.out.buildings.push(b);
  return b;
}

function prop(c: Ctx, kind: PropKind, lx: number, lz: number, w: number, d: number, h: number, solid: boolean): PropPart {
  const q: PropPart = { kind, lx, lz, w, d, h, seed: Math.floor(c.r() * 1e9), solid };
  c.out.props.push(q);
  return q;
}

function clear(c: Ctx, lx: number, lz: number, w: number, d: number, pad = 0.3): boolean {
  const { p, out } = c;
  if (Math.abs(lx) + w / 2 > p.w / 2 - 0.15 || Math.abs(lz) + d / 2 > p.d / 2 - 0.1) return false;
  for (const b of out.buildings) if (Math.abs(b.lx - lx) < (b.w + w) / 2 + pad && Math.abs(b.lz - lz) < (b.d + d) / 2 + pad) return false;
  for (const q of out.props) if (Math.abs(q.lx - lx) < (q.w + w) / 2 + pad * 0.5 && Math.abs(q.lz - lz) < (q.d + d) / 2 + pad * 0.5) return false;
  return true;
}

function choose(r: () => number, w: Record<string, number>): string {
  const keys = Object.keys(w);
  let x = r() * keys.reduce((a, k) => a + w[k], 0);
  for (const k of keys) if ((x -= w[k]) <= 0) return k;
  return keys[keys.length - 1];
}

interface Unit {
  w: [number, number];
  d: [number, number];
  h: [number, number];
}
const UNITS: Record<string, Unit> = {
  koshiya: { w: [4, 6.5], d: [9, 13], h: [5.3, 6.0] },
  okura: { w: [4, 5.6], d: [6, 8], h: [6.0, 6.8] },
  ochaya: { w: [5, 7.5], d: [9, 12], h: [5.6, 6.3] },
  sakaya: { w: [7, 10], d: [10, 13], h: [6.2, 6.8] },
  machiya: { w: [4, 6], d: [8, 12], h: [5.6, 6.1] },
};

/** Units side by side across the plot, fronts at local z `front`; neighbours never share an eave height. */
function row(c: Ctx, weights: Record<string, number>, front: number): BuildingPart[] {
  const { p, r } = c;
  const x1 = p.w / 2 - 0.2;
  let x = -p.w / 2 + 0.2;
  const got: BuildingPart[] = [];
  let lastH = -1;
  const maxD = front + p.d / 2 - 0.4;
  while (x1 - x > 3) {
    let key = choose(r, weights);
    let u = UNITS[key];
    let w = range(r, u.w[0], u.w[1]);
    const left = x1 - x;
    if (w > left || left - w < 3) {
      if (left < u.w[0] * 0.85) {
        key = left < 5.6 ? 'okura' : 'koshiya';
        u = UNITS[key];
      }
      w = left;
    }
    if (w < 2.8) break;
    const d = Math.min(maxD, range(r, u.d[0], u.d[1]));
    if (d < 5) break;
    let h = range(r, u.h[0], u.h[1]);
    if (lastH > 0 && Math.abs(h - lastH) < 0.3) h = lastH + (r() < 0.5 ? -0.4 : 0.4);
    lastH = h;
    got.push(bld(c, key as OldType, x + w / 2, front - d / 2, w - 0.04, d, h));
    x += w;
  }
  return got;
}

// ------------------------------------------------------------------ the merchant street

function merchantPlot(c: Ctx, festival: boolean): void {
  const { p, r } = c;
  if (p.w < 3.4) {
    // A slip of ground between two houses: an earthen wall across it, in line with the fronts.
    prop(c, 'bukewall', 0, p.d / 2 - (festival ? 3.6 : 0.6), p.w - 0.1, 0.6, 2.2, true);
    return;
  }
  // In festival the fronts stand back for the stalls and the crowd.
  const strip = festival ? range(r, 3.2, 3.8) : range(r, 0.15, 0.5);
  const front = p.d / 2 - strip;
  const units = row(c, { koshiya: 5, okura: 1.6, ochaya: 1.7, sakaya: 0.8, machiya: 1 }, front);
  // Storehouses and a small garden behind.
  for (const u of units) {
    const back = u.lz - u.d / 2 + p.d / 2 - 0.3;
    if (back < 4 || r() < 0.4) continue;
    const sw = Math.min(u.w - 0.4, 4.2);
    const sd = Math.min(back - 0.6, 5);
    const z = -p.d / 2 + 0.3 + sd / 2;
    if (sw > 2.6 && sd > 3 && clear(c, u.lx, z, sw, sd, 0.2)) bld(c, 'kura', u.lx, z, sw, sd, 4.8);
    else if (back > 2.5 && clear(c, u.lx, -p.d / 2 + 1.4, 1.2, 1.2, 0.1)) prop(c, 'tree', u.lx, -p.d / 2 + 1.4, 0.8, 0.8, range(r, 3.5, 5.5), true);
  }
  if (p.row !== 0) return;
  const lit = lanternsAt(p.district, p.i);
  const edge = p.d / 2;
  for (const u of units) {
    const face = u.lz + u.d / 2;
    const jp = u.jp as string;
    if (festival) {
      // A stall in front of most units, people at the stalls, a banner here and there.
      const sw = Math.min(u.w - 0.6, range(r, 2.4, 3.4));
      if (sw > 1.8 && r() < 0.8) prop(c, 'yatai', u.lx + range(r, -0.3, 0.3) * (u.w - sw), face + 1.1, sw, 1.7, 2.5, true);
      if (r() < 0.75) {
        const x = u.lx + range(r, -0.45, 0.45) * u.w;
        if (clear(c, x, edge - 0.55, 1.6, 0.9, 0.05)) prop(c, 'crowd', x, edge - 0.55, 1.6, 0.9, 1.7, true);
      }
      if (r() < 0.45) {
        const x = u.lx + (r() < 0.5 ? -1 : 1) * (u.w / 2 - 0.25);
        if (clear(c, x, edge - 0.2, 0.25, 0.25, 0)) prop(c, 'nobori', x, edge - 0.2, 0.2, 0.2, 5.2, true);
      }
      continue;
    }
    const room = edge - face;
    // Quiet: an andon on the step of a tea house or a lit house, a bench and parasol before a tea house.
    if (lit && room >= 0.25 && (jp === 'ochaya' || jp === 'koshiya') && r() < (jp === 'ochaya' ? 0.9 : 0.35)) {
      const x = u.lx + (r() < 0.5 ? -1 : 1) * (u.w / 2 - 0.45);
      prop(c, 'andon', x, face + 0.25, 0.4, 0.4, 1.1, false);
    }
    if (jp === 'sakaya' && room >= 0.4 && r() < 0.7) prop(c, 'barrels', u.lx + (r() - 0.5) * (u.w - 2), face + 0.35, 1.8, 0.6, 1.0, false);
  }
  void r;
}

/** A samurai house: an earthen wall along the street with a roofed gatehouse, the house and its pines behind. */
function samurai(c: Ctx): void {
  const { p, r, out } = c;
  const W = p.w;
  const D = p.d;
  const gw = Math.min(W - 4, range(r, 5.5, 8));
  const gd = 3.4;
  const gx = (r() - 0.5) * (W - gw - 3);
  const gz = D / 2 - 0.5 - gd / 2;
  if (gw < 4.5 || D < 11) return merchantPlot(c, false);
  bld(c, 'yamon', gx, gz, gw, gd, 3.6, 'gable');
  // The wall from the gatehouse to the plot's corners, and round the sides.
  const wz = D / 2 - 0.45;
  const lw = gx - gw / 2 + W / 2 - 0.1;
  const rw = W / 2 - (gx + gw / 2) - 0.1;
  if (lw > 0.5) prop(c, 'bukewall', -W / 2 + 0.05 + lw / 2, wz, lw, 0.6, 2.2, true);
  if (rw > 0.5) prop(c, 'bukewall', W / 2 - 0.05 - rw / 2, wz, rw, 0.6, 2.2, true);
  const sideLen = wz - 0.3 - (-D / 2 + 0.3);
  for (const s of [-1, 1]) prop(c, 'bukewall', s * (W / 2 - 0.3), (wz - 0.3 + -D / 2 + 0.3) / 2, 0.6, sideLen, 2.2, true);
  // The house: one storey under a big tiled hip roof, deep in the plot.
  const hw = Math.min(W - 3, range(r, 9, 13));
  const hd = Math.min(D - gd - 5, range(r, 7, 10));
  if (hd >= 5) bld(c, 'buke', (r() - 0.5) * (W - hw - 2), -D / 2 + 1.2 + hd / 2, hw, hd, 3.4, 'hip');
  // Pines and a stone lantern in the front garden.
  for (let k = 0; k < 3; k++) {
    const x = range(r, -W / 2 + 1.6, W / 2 - 1.6);
    const z = range(r, gz - gd / 2 - 3, gz - gd / 2 - 0.8);
    if (clear(c, x, z, 1.8, 1.8, 0.2)) prop(c, 'tree', x, z, 0.8, 0.8, range(r, 3.8, 5.6), true);
  }
  const lx = range(r, -W / 2 + 1.5, W / 2 - 1.5);
  if (clear(c, lx, gz - gd / 2 - 1.2, 0.8, 0.8, 0.1)) prop(c, 'lantern', lx, gz - gd / 2 - 1.2, 0.7, 0.7, 1.7, true);
  out.fence = 'none';
}

/** A festival square: the float (dashi) in the middle, stalls round it, the crowd, banners. */
function festivalSquare(c: Ctx): void {
  const { p, r } = c;
  const W = p.w;
  const D = p.d;
  if (W >= 8 && D >= 9) prop(c, 'dashi', range(r, -0.15, 0.15) * (W - 4), range(r, -0.1, 0.1) * D, 3.0, 4.6, 7.5, true);
  // Stalls along the back and the sides.
  for (let x = -W / 2 + 1.8; x < W / 2 - 1.6; x += range(r, 3.0, 3.6))
    if (clear(c, x, -D / 2 + 1.1, 2.6, 1.7, 0.1)) prop(c, 'yatai', x, -D / 2 + 1.1, 2.6, 1.7, 2.5, true);
  for (let k = 0; k < 6; k++) {
    const x = range(r, -W / 2 + 1.2, W / 2 - 1.2);
    const z = range(r, -D / 2 + 2.6, D / 2 - 0.8);
    if (clear(c, x, z, 1.8, 1.1, 0.2)) prop(c, 'crowd', x, z, 1.8, 1.1, 1.7, true);
  }
  for (const s of [-1, 1]) if (clear(c, s * (W / 2 - 0.3), D / 2 - 0.3, 0.25, 0.25, 0)) prop(c, 'nobori', s * (W / 2 - 0.3), D / 2 - 0.3, 0.2, 0.2, 5.6, true);
}

/** A quiet garden of the old town: a willow over a little pond, a bench, an andon. */
function oldGarden(c: Ctx): void {
  const { p, r, out } = c;
  if (clear(c, 0, 0, 2, 2, 0.2)) prop(c, 'willow', range(r, -0.3, 0.3) * (p.w - 4), range(r, -0.3, 0.2) * (p.d - 4), 1.0, 1.0, range(r, 5.5, 7), true);
  for (let k = 0; k < 3; k++) {
    const x = range(r, -p.w / 2 + 1.2, p.w / 2 - 1.2);
    const z = range(r, -p.d / 2 + 1.2, p.d / 2 - 1.6);
    const s = range(r, 1.0, 1.8);
    if (clear(c, x, z, s, s, 0.2)) prop(c, 'shrub', x, z, s, s, range(r, 0.7, 1.3), false);
  }
  const bx = range(r, -p.w / 2 + 1.5, p.w / 2 - 1.5);
  if (clear(c, bx, p.d / 2 - 1.6, 1.8, 0.7, 0.2)) prop(c, 'bench', bx, p.d / 2 - 1.6, 1.8, 0.7, 2.2, false);
  if (lanternsAt(p.district, p.i) && clear(c, bx + 1.6, p.d / 2 - 0.8, 0.4, 0.4, 0.1)) prop(c, 'andon', bx + 1.6, p.d / 2 - 0.8, 0.4, 0.4, 1.1, false);
  out.fence = 'wall';
  out.fenceH = 1.3;
  out.gate = p.drop <= 0.5 ? (r() - 0.5) * (p.w - 6) : null;
}

// ------------------------------------------------------------------ the onsen street

/** Ryokan (`yado`) and small shops (`mise`) of the three characters (districts.ts `onsenLook`): share, width, height. */
const ONSEN_UNITS: Record<OnsenLook, { yado: { n: number; w: [number, number]; h: [number, number] }; mise: { n: number; w: [number, number]; h: [number, number] } }> = {
  grand: { yado: { n: 7, w: [7, 13], h: [9.6, 13] }, mise: { n: 1.8, w: [3.8, 5.6], h: [6, 7.6] } },
  willow: { yado: { n: 4, w: [6.5, 11], h: [6.4, 9.8] }, mise: { n: 2.6, w: [3.8, 6], h: [5.6, 6.8] } },
  village: { yado: { n: 3, w: [6, 9.5], h: [5.5, 6.6] }, mise: { n: 2, w: [3.8, 5.6], h: [3.4, 5.8] } },
};

function onsenPlot(c: Ctx): void {
  const { p, r } = c;
  const U = ONSEN_UNITS[p.look ?? 'grand'];
  const edge = p.d / 2;
  if (p.w < 3) {
    // A slip of ground between two houses: a bamboo screen across it, lit from below.
    prop(c, 'screen', 0, edge - 0.5, p.w - 0.1, 0.25, 2.3, true);
    return;
  }
  const front = edge - range(r, 0.55, 1.15);
  const maxD = Math.min(14, front + edge - 0.3);
  const x1 = p.w / 2 - 0.05;
  let x = -x1;
  let lastH = -9;
  const units: BuildingPart[] = [];
  while (x1 - x > 2.6) {
    const left = x1 - x;
    let kind: 'yado' | 'mise' = left >= U.yado.w[0] && r() * (U.yado.n + U.mise.n) < U.yado.n ? 'yado' : 'mise';
    let w = range(r, ...U[kind].w);
    if (left - w < 3.6) w = left;
    if (w > U.mise.w[1] + 0.8) kind = 'yado';
    let h = range(r, ...U[kind].h);
    // Neighbours never share an eave.
    if (Math.abs(h - lastH) < 0.6) h = lastH + (h < lastH ? -0.7 : 0.7);
    lastH = h;
    const d = Math.max(3, Math.min(maxD, range(r, 9, 14)));
    units.push(bld(c, kind, x + w / 2, front - d / 2, w - 0.03, d, h));
    x += w;
  }
  if (p.row !== 0) return;
  const room = edge - front;
  units.forEach((u, k) => {
    const s = r() < 0.5 ? -1 : 1;
    const side = u.lx + s * (u.w / 2 - 0.55);
    const other = u.lx - s * (u.w / 2 - 1.1);
    if (u.jp === 'yado' && room >= 0.55 && (k + p.id) % 2 === 0) prop(c, 'gaslamp', side, edge - 0.3, 0.3, 0.3, 3.8, true);
    else if (r() < 0.55) prop(c, 'planter', side, front + 0.3, 0.8, 0.4, 0.9, false);
    const x = r();
    if (p.look === 'village' && x < 0.45) prop(c, 'steambox', other, front + 0.35, 1.3, 0.6, 0.95, false);
    else if (x < 0.3) prop(c, 'barrels', other, front + 0.32, 1.8, 0.55, 1.0, false);
    else if (x < 0.5) prop(c, 'andon', other, front + 0.25, 0.4, 0.4, 1.1, false);
  });
}

function steamLot(c: Ctx): void {
  const { p } = c;
  const w = p.w - 2;
  const d = Math.min(p.d - 2.5, 14);
  prop(c, 'yubatake', 0, p.d / 2 - 1.2 - d / 2, w, d, 1.0, false);
  for (const s of [-1, 1]) prop(c, 'gaslamp', s * (w / 2 - 0.4), p.d / 2 - 0.5, 0.3, 0.3, 3.8, true);
  c.out.fence = 'rail';
  c.out.fenceH = 1.0;
}

// ------------------------------------------------------------------ entry

/** The layout of a plot of an old quarter (from nipponLayout.ts `layoutJapan`). */
export function layoutOld(p: Plot, out: PlotLayout): PlotLayout {
  const c: Ctx = { p, r: stream(p.seed, OLD_SALT), out };
  const festival = p.district === 'matsuri';
  if (p.district === 'onsenstreet') {
    if (p.kind !== 'garden' && (p.kind !== 'empty' || p.w < 8 || p.d < 7)) onsenPlot(c);
    else if (p.w >= 8 && p.d >= 7) steamLot(c);
    else oldGarden(c);
    return out;
  }
  switch (p.kind) {
    case 'building':
      merchantPlot(c, festival);
      break;
    case 'compound':
      if (festival) merchantPlot(c, true);
      else samurai(c);
      break;
    case 'parking':
    case 'empty':
      if (festival && p.row === 0) festivalSquare(c);
      else oldGarden(c);
      break;
    case 'garden':
      oldGarden(c);
      break;
    default:
      break;
  }
  return out;
}
