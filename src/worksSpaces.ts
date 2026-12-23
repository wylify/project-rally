// The spaces a generated works is put together from: yards, lanes, halls,
// ramps, floors above and passages below (docs/industry-rework-plan.md).
//
// One space is one function. The way comes in at (0, 0) heading +v; u runs to
// the right, and every turn is written to the right: turned over is done by
// `Lay`. It asks for its ground (`claim`: false means it does not fit), lays
// floors, buildings and what stands on them, leads the way through (`to`) and
// says where it leaves (`exit`). Everything round it (fences, closed-off ways,
// goods, lamps, calls for the corners) follows by itself (worksPlan.ts).
//
// A new space: a function here with its line in `SPACES`, and its odds in the
// kinds that want it (worksKinds.ts).

import { EASE, odds, pick } from './worksLay';
import type { Lay, On } from './worksLay';
import type { FloorKind, SiteBuilding } from './siteTypes';

/** One storey up (m): room to drive under, floor included. */
export const STOREY = 5.8;
/** Half the width of a sunken lane between its walls (m). */
export const LANE = 4.6;
/** A deck's structure (m). */
const THICK = 0.55;

export interface Space {
  /** Where the way comes in: on the ground, or on a floor above. */
  from: 'ground' | 'up';
  /** Under a roof. */
  indoors?: boolean;
  /** Changes level (or is on another one). */
  levels?: 'up' | 'down' | 'over' | 'under';
  /** About how long the way through is (m). */
  len: number;
  /** Quick (1) to slow (0). */
  pace: number;
  /** Long and all but straight: flat out. A large works gets one, a small one none. */
  fast?: boolean;
  put(L: Lay): boolean;
}

// ---------------------------------------------------------------- filling ground
type Row = { w: number; h: number; d: number; gu: number; gv: number; tiers: number; keep: number };
const ROWS: Record<string, Row> = {
  slabpile: { w: 7.4, h: 1.5, d: 2.4, gu: 0.8, gv: 0.8, tiers: 2, keep: 0.94 },
  beams: { w: 11.4, h: 1.3, d: 2.4, gu: 0.9, gv: 0.9, tiers: 1, keep: 0.95 },
  coils: { w: 4.6, h: 2, d: 2, gu: 0.6, gv: 0.6, tiers: 1, keep: 0.95 },
  tubes: { w: 9.4, h: 2, d: 3.2, gu: 0.9, gv: 0.8, tiers: 1, keep: 0.95 },
  container: { w: 12.2, h: 2.6, d: 2.44, gu: 0.5, gv: 0.3, tiers: 3, keep: 0.97 },
  crates: { w: 2.6, h: 1.5, d: 1.6, gu: 0.3, gv: 0.25, tiers: 3, keep: 0.97 },
  pallets: { w: 2.6, h: 1.5, d: 1.6, gu: 0.5, gv: 0.4, tiers: 2, keep: 0.94 },
  drums: { w: 2.6, h: 1.5, d: 1.6, gu: 0.5, gv: 0.6, tiers: 1, keep: 0.92 },
  spools: { w: 2.6, h: 1.5, d: 1.6, gu: 0.5, gv: 0.8, tiers: 1, keep: 0.94 },
  pipes: { w: 3.6, h: 2.4, d: 1.6, gu: 0.6, gv: 0.6, tiers: 1, keep: 0.95 },
  truck: { w: 9.4, h: 3.5, d: 2.6, gu: 1.6, gv: 1.7, tiers: 1, keep: 0.86 },
  car: { w: 4.3, h: 1.45, d: 1.8, gu: 1.2, gv: 1, tiers: 1, keep: 0.85 },
  skip: { w: 6, h: 2, d: 2.4, gu: 1, gv: 0.8, tiers: 1, keep: 0.95 },
  wagon: { w: 11.4, h: 3, d: 2.8, gu: 1, gv: 1.8, tiers: 1, keep: 1 },
};
/** Goods drawn with their length along z: turned a quarter. */
const LENGTHWAYS = new Set(['truck', 'car', 'wagon']);

/** Rows of one thing over a rectangle, lying along its longer side. */
export function stock(L: Lay, k: string, u0: number, v0: number, u1: number, v1: number, tiers = 9): boolean {
  const o = ROWS[k];
  const [W, D] = [u1 - u0, v1 - v0];
  let along = W >= D;
  const fits = (a: number, b: number) => a >= o.w && b >= o.d;
  if (!fits(along ? W : D, along ? D : W)) along = !along;
  const [A, B] = along ? [W, D] : [D, W];
  if (!fits(A, B)) return false;
  const nu = Math.floor((A + o.gu) / (o.w + o.gu));
  const nv = Math.floor((B + o.gv) / (o.d + o.gv));
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      if (L.r() > o.keep && nu * nv > 1) continue;
      const a = (i - (nu - 1) / 2) * (o.w + o.gu) + (L.r() - 0.5) * 0.2;
      const b = (j - (nv - 1) / 2) * (o.d + o.gv);
      const [u, v] = along ? [a, b] : [b, a];
      const n = 1 + Math.floor(L.r() * Math.min(tiers, o.tiers));
      const long = LENGTHWAYS.has(k);
      const rot = (along ? 0 : Math.PI / 2) + (long ? Math.PI / 2 : 0) + (L.r() - 0.5) * 0.03 + (long && L.r() < 0.4 ? Math.PI : 0);
      for (let q = 0; q < n; q++) L.good(k, (u0 + u1) / 2 + u, (v0 + v1) / 2 + v, long ? o.d : o.w, o.h, long ? o.w : o.d, rot, q * o.h);
    }
  return true;
}

/** Ways to fill a rectangle with something solid; false where it does not fit. `hi`: the height it takes. */
const FILLS: Record<string, { min: number; hi: number; put(L: Lay, u0: number, v0: number, u1: number, v1: number): boolean }> = {
  slabs: { min: 3, hi: 4, put: (L, ...a) => stock(L, 'slabpile', ...a) },
  beams: { min: 3, hi: 3, put: (L, ...a) => stock(L, 'beams', ...a) },
  coils: { min: 3, hi: 3, put: (L, ...a) => stock(L, 'coils', ...a) },
  tubes: { min: 4, hi: 3, put: (L, ...a) => stock(L, 'tubes', ...a) },
  containers: { min: 3, hi: 8, put: (L, ...a) => stock(L, 'container', ...a) },
  crates: { min: 2, hi: 5, put: (L, ...a) => stock(L, 'crates', ...a) },
  pallets: { min: 2, hi: 4, put: (L, ...a) => stock(L, 'pallets', ...a) },
  drums: { min: 2, hi: 3, put: (L, ...a) => stock(L, 'drums', ...a) },
  spools: { min: 2, hi: 3, put: (L, ...a) => stock(L, 'spools', ...a) },
  pipes: { min: 2, hi: 3, put: (L, ...a) => stock(L, 'pipes', ...a) },
  trucks: { min: 3, hi: 4, put: (L, ...a) => stock(L, 'truck', ...a) },
  cars: { min: 3, hi: 3, put: (L, ...a) => stock(L, 'car', ...a) },
  wagons: { min: 4, hi: 4, put: (L, ...a) => stock(L, 'wagon', ...a) },
  heap: {
    min: 7, hi: 5,
    put(L, u0, v0, u1, v1) {
      // As many heaps as the ground is long.
      const [W, D] = [u1 - u0, v1 - v0];
      const b = Math.min(W, D);
      const n = Math.max(1, Math.round(Math.max(W, D) / b));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n - 0.5;
        const s = b * (0.86 + L.r() * 0.14);
        L.prop('heap', (u0 + u1) / 2 + (W > D ? t * W : 0), (v0 + v1) / 2 + (W > D ? 0 : t * D), s, s, Math.min(5.4, s * L.n(0.28, 0.42)));
      }
      return true;
    },
  },
  scrap: {
    min: 7, hi: 5,
    put(L, u0, v0, u1, v1) {
      FILLS.heap.put(L, u0, v0, u1, v1);
      if (L.r() < 0.5) L.machine('grab', (u0 + u1) / 2, (v0 + v1) / 2, 4, 4, 9);
      return true;
    },
  },
  sand: { min: 8, hi: 4, put: (L, u0, v0, u1, v1) => { L.good('sand', (u0 + u1) / 2, (v0 + v1) / 2, Math.min(12, u1 - u0), L.n(2.2, 3.2), Math.min(11, v1 - v0)); return true; } },
  tank: {
    min: 9, hi: 14,
    put(L, u0, v0, u1, v1) {
      const s = Math.min(u1 - u0, v1 - v0, 17);
      L.prop('tank', (u0 + u1) / 2, (v0 + v1) / 2, s, s, L.n(7, 11));
      return true;
    },
  },
  holder: {
    min: 18, hi: 22,
    put(L, u0, v0, u1, v1) {
      const s = Math.min(u1 - u0, v1 - v0, 24);
      L.good('holder', (u0 + u1) / 2, (v0 + v1) / 2, s, L.n(13, 19), s);
      return true;
    },
  },
  silos: {
    min: 7, hi: 24,
    put(L, u0, v0, u1, v1) {
      const along = u1 - u0 > v1 - v0;
      if (Math.max(u1 - u0, v1 - v0) < 22) return false;
      L.good('silos', (u0 + u1) / 2, (v0 + v1) / 2, 22, L.n(15, 21), 6.4, along ? 0 : Math.PI / 2);
      return true;
    },
  },
  bunkers: {
    min: 8, hi: 4,
    put(L, u0, v0, u1, v1) {
      const along = u1 - u0 > v1 - v0;
      const n = Math.floor(Math.max(u1 - u0, v1 - v0) / 7.6);
      if (n < 1) return false;
      for (let i = 0; i < n; i++) {
        const t = (i - (n - 1) / 2) * 7.6;
        L.good('bunker', (u0 + u1) / 2 + (along ? t : 0), (v0 + v1) / 2 + (along ? 0 : t), 7.6, 2.6, 7.4, along ? 0 : Math.PI / 2);
      }
      return true;
    },
  },
  chimney: {
    min: 6, hi: 60,
    put(L, u0, v0, u1, v1) {
      const s = L.n(4, 5);
      L.prop('stack', (u0 + u1) / 2, (v0 + v1) / 2, s, s, L.n(32, 50));
      return true;
    },
  },
  house: {
    min: 7, hi: 20,
    put(L, u0, v0, u1, v1) {
      const m = Math.max(u1 - u0, v1 - v0);
      const h = L.n(5, 7) + Math.min(9, m * 0.13) * L.r();
      L.building(u0, v0, u1, v1, h, { plain: true });
      return true;
    },
  },
};

/** Fills a rectangle with something solid of the works' own; `tall` things only where nothing is above. */
export function fill(L: Lay, u0: number, v0: number, u1: number, v1: number, only?: string): void {
  if (u1 < u0) [u0, u1] = [u1, u0];
  if (v1 < v0) [v0, v1] = [v1, v0];
  const least = Math.min(u1 - u0, v1 - v0);
  if (least < 1.6) return;
  for (let k = 0; k < 7; k++) {
    const name = k === 0 && only ? only : k > 4 ? pick(['crates', 'heap', 'pallets'], L.r()) : odds(L.k.fill, L.r());
    const f = FILLS[name];
    if (!f || least < f.min) continue;
    // (Kept from what passes above: a tall thing claims its height.)
    const q = L.rect(u0, v0, u1, v1);
    if (f.hi > 5.2 && !L.claimRect(q, -0.6, f.hi)) continue;
    if (f.put(L, u0, v0, u1, v1)) return;
  }
}

/** Half the width of the way here, by the kind of works. */
const wide = (L: Lay, m: number) => m * L.k.width;
const yard = (L: Lay): FloorKind => odds(L.k.yard, L.r());

// ---------------------------------------------------------------- yards and lanes
/** Round a corner with something in it. */
function corner(L: Lay, o: { r: [number, number]; hw: number; out: number; only?: string; floor?: FloorKind; name?: string }): boolean {
  const r = L.n(o.r[0], o.r[1]) * Math.sqrt(L.k.size);
  const hw = wide(L, o.hw);
  const out = o.out * L.k.size + hw;
  const [V, U] = [r + 6 + L.n(0, 8), r + 6 + L.n(0, 10)];
  if (!L.claim(-out, 0, U, V + out)) return false;
  L.pad(-out, 0, U, V + out, o.floor ?? yard(L));
  L.to(0, 3, 14, { hw });
  L.to(0, V, r);
  L.to(U - 3, V, 14);
  // What it goes round: as big as the bend leaves room for.
  const gap = hw + 1.6;
  const cut = (r - gap) * 0.29 + gap;
  fill(L, cut + 0.4, 1.2, U - 1.2, V - cut - 0.4, o.only);
  return L.exit(U, V, 90);
}

/** Nearly straight on past what stands there, left and right, without lifting. */
function sway(L: Lay): boolean {
  const hw = wide(L, 5);
  const by = L.n(7, 11);
  const len = L.n(92, 128);
  const half = hw + by / 2 + 3;
  if (!L.claim(-half, 0, half, len)) return false;
  L.pad(-half, 0, half, len, yard(L));
  const [a, b] = [len * 0.24, len * 0.5];
  const o = by / 2;
  L.to(0, 4, 40, { hw }).to(-o, a, 62).to(o, b + 8, 62).to(0, len - 6, 40);
  // What makes it sway, on the inside of either bend.
  fill(L, -half + 0.5, b - 6, o - hw - 3.4, b + 22);
  fill(L, half - 0.5, a - 14, -o + hw + 3.4, a + 12);
  return L.exit(0, len);
}

/** Up a ramp on the level ground and off its end, over a gap, with all the room to land. */
function kicker(L: Lay): boolean {
  const H = L.n(1.5, 2.2);
  const half = 4.3;
  const side = L.n(6, 9);
  const run = H / 0.13;
  const lead = L.n(16, 26);
  const lip = lead + run + 6;
  const len = lip + 40;
  if (!L.claim(-half - side, 0, half + side, len, -0.6, H + 5)) return false;
  L.pad(-half - side, 0, half + side, len, yard(L));
  const kind: FloorKind = pick(['plate', 'slab', 'dirt'], L.r());
  L.ramp(-half, lead, half, lead + run, 0, H, kind);
  L.deck(-half, lead + run, half, lip, H, kind);
  for (const s of [-1, 1]) {
    L.wall([[s * half, lead], [s * half, lead + run]], [0, H], [0, 0]);
    L.wall([[s * half, lead + run], [s * half, lip]], [H, H], [0, 0]);
    // (Not round it: what stands beside the ramp shuts the ground there.)
    fill(L, s * (half + 1), lead + 2, s * (half + side - 0.5), lip - 2);
    L.line('concrete', [[s * half, lead + 1], [s * (half + side), lead - 1]], 0);
  }
  L.wall([[-half, lip], [half, lip]], [H, H], [0, 0]);
  L.to(0, 3, 14, { hw: 4.2, up: 0 }).to(0, lead, 14, { hw: 3.6, up: 0 }).to(0, lead + run, 14, { up: H });
  jump(L, 0, lip, H, 'JUMP OFF RAMP', 36);
  L.to(0, len - 3, 14, { up: 0, hw: 4.2 });
  return L.exit(0, len);
}

/** In one end, back out beside it, round the end of something long. */
function hairpin(L: Lay, only?: string, round = false): boolean {
  const hw = wide(L, 5);
  const r = L.n(13, 17);
  const V = round ? r + L.n(6, 12) : L.n(26, 52) * L.k.size;
  const out = hw + 2.5 + L.n(0, 4);
  if (!L.claim(-out, 0, 2 * r + out, V + out)) return false;
  L.pad(-out, 0, 2 * r + out, V + out, yard(L));
  L.to(0, 3, 14, { hw });
  L.to(0, V, r);
  L.to(2 * r, V, r);
  L.to(2 * r, 3, 14);
  const g = hw + 1.4;
  // (The bend is a half circle about (r, V - r): what stands in it stays within.)
  const k = (r - g) * 0.72;
  if (round) fill(L, r - k, V - r - k, r + k, V - r + k, only);
  else {
    fill(L, g, 1, 2 * r - g, V - r, only);
    fill(L, r - k, V - r + 0.4, r + k, V - r + k, only);
  }
  return L.exit(2 * r, 0, 180);
}

/** Left and right between stacks set alternately. */
function slalom(L: Lay, only?: string): boolean {
  const hw = wide(L, 4);
  const half = hw * 2 + 3.4;
  const n = 2 + Math.floor(L.r() * 3);
  const step = L.n(23, 28);
  const len = n * step + 16;
  if (!L.claim(-half, 0, half, len)) return false;
  L.pad(-half, 0, half, len, yard(L));
  L.to(0, 3, 16, { hw });
  let side = L.r() < 0.5 ? 1 : -1;
  const off = half - hw - 1.8;
  for (let i = 0; i < n; i++, side = -side) {
    const v = 12 + step * (i + 0.5);
    L.to(-side * off, v - 3.5, 19).to(-side * off, v + 3.5, 19);
    const e = -side * (off - hw - 1.7);
    fill(L, side * (half - 0.4), v - 3, e, v + 3, only);
  }
  L.to(0, len - 4, 16);
  return L.exit(0, len);
}

/** A lane between buildings: straight, or square round a corner. */
function alley(L: Lay, turn: boolean): boolean {
  const hw = wide(L, 3.7);
  const half = hw + 1.3;
  const D = L.n(11, 20) * L.k.size;
  const E = L.n(11, 20) * L.k.size;
  const kind = yard(L);
  const row = (u0: number, v0: number, u1: number, v1: number, along: 'u' | 'v') => {
    // One house after the other, of different size.
    const [a, b] = along === 'v' ? [v0, v1] : [u0, u1];
    for (let at = a; at < b - 8; ) {
      let e = Math.min(b, at + L.n(16, 34));
      if (b - e < 10) e = b;
      const back = L.r() * 0.35;
      const h = L.n(6, 13);
      // (Its front stays on the lane.)
      if (along === 'v') L.building(u0 < 0 ? u0 + (u1 - u0) * back : u0, at + 0.1, u0 < 0 ? u1 : u1 - (u1 - u0) * back, e - 0.1, h, { plain: true });
      else L.building(at + 0.1, v0, e - 0.1, v1 - (v1 - v0) * back, h, { plain: true });
      at = e;
    }
  };
  if (!turn) {
    const len = L.n(38, 74);
    if (!L.claim(-half - D, 0, half + E, len, -0.6, 16)) return false;
    L.pad(-half, 0, half, len, kind);
    row(-half - D, 1, -half, len - 1, 'v');
    row(half, 1, half + E, len - 1, 'v');
    L.to(0, 3, 14, { hw });
    // (Never dead straight for long: something parked at the wall.)
    if (len > 50) {
      const v = len * L.n(0.4, 0.6);
      const s = L.r() < 0.5 ? 1 : -1;
      L.to(-s * 1.1, v - 7, 30).to(-s * 1.1, v + 7, 30);
      L.good(pick(['skip', 'crates', 'pallets'], L.r()), s * (half - 1.3), v, 2.4, 2, 6, 0);
    }
    return L.exit(0, len);
  }
  const V = L.n(24, 42);
  const U = L.n(24, 42);
  if (!L.claim(-half - D, 0, U, V + half + E, -0.6, 16)) return false;
  L.pad(-half, 0, half, V + half, kind);
  // (The house on the inside stands back from the corner, behind something low: the camera and the driver see round it.)
  const cut = V - half - L.n(6.5, 8.5);
  L.pad(half, cut, U, V + half, kind);
  row(-half - D, 1, -half, V + half, 'v');
  row(-half - D * 0.5, V + half, U - 1, V + half + E, 'u');
  if (U - half > 9 && cut > 8) L.building(half, 1, U - 1, cut, L.n(6, 13), { plain: true });
  for (let u = half + 3.4; u < U - 4; u += L.n(4.6, 6.5)) L.good(pick(['pallets', 'crates', 'spools'], L.r()), u, (cut + V - half) / 2 - 0.6, 2.6, 1.15, 2.2, 0);
  L.to(0, 3, 14, { hw });
  // (No wider than the corner of the house allows.)
  L.to(0, V, half + 3.2);
  return L.exit(U, V, 90);
}

/** Over and on: two square corners between two blocks. */
function zed(L: Lay, only?: string): boolean {
  const hw = wide(L, 4.3);
  const r = L.n(11, 15);
  const a = r + 5 + L.n(0, 12);
  const b = 2 * r + L.n(2, 22);
  const c = a + r + 5 + L.n(0, 12);
  const out = hw + 2;
  if (!L.claim(-out, 0, b + out, c)) return false;
  L.pad(-out, 0, b + out, c, yard(L));
  L.to(0, 3, 14, { hw });
  L.to(0, a, r).to(b, a, r).to(b, c - 3, 14);
  const g = hw + 1.4;
  // (Cut back where the way takes the inside of its corner.)
  const e = g + (r - g) * 0.3;
  fill(L, e, 0.6, b + out - 0.6, a - e, only);
  fill(L, -out + 0.6, a + e, b - e, c - 0.6, only);
  return L.exit(b, c);
}

/** Through a passage under a house. */
function archway(L: Lay): boolean {
  const hw = 3.3;
  const W = L.n(24, 46);
  const a = L.n(0.3, 0.7) * W;
  const d = L.n(7, 12);
  const v = 14;
  const len = v + d + 14;
  if (!L.claim(-a, 0, W - a, len, -0.6, 15)) return false;
  const half = wide(L, 4.5) + 2;
  L.pad(-half, 0, half, v, yard(L));
  L.to(0, 3, 14, { hw: 4.2 });
  const kind = L.pads[L.on].kind;
  L.hall(-a, v, W - a, v + d, L.n(8.5, 13), { look: L.k.hall.looks.some(([q]) => q === 'brick') ? 'brick' : undefined, storeys: 2, roof: 'gable', plain: true } as Partial<SiteBuilding>, kind);
  L.to(0, v - 2, 14, { hw }).to(0, v + d + 2, 14);
  L.pad(-half, v + d, half, len, kind);
  L.to(0, len - 2, 14, { hw: 4.2 });
  return L.exit(0, len);
}

/** Over the weighbridge: a chicane past the hut and across the steel plate. */
function weighbridge(L: Lay): boolean {
  const len = L.n(48, 60);
  if (!L.claim(-11, 0, 11, len)) return false;
  const kind = yard(L);
  L.pad(-11, 0, 11, len, kind, { bare: true });
  // (The plate lies in the floor: the ground is laid round it.)
  const [a, b] = [len / 2 - 8, len / 2 + 8];
  const id = L.pads[L.on].inside;
  for (const [u0, v0, u1, v1, k] of [[-11, 0, 11, a, kind], [-11, a, 0.6, b, kind], [8, a, 11, b, kind], [-11, b, 11, len, kind], [0.6, a, 8, b, 'plate']] as [number, number, number, number, FloorKind][]) L.floorAt(L.rect(u0, v0, u1, v1), 0, k, id, 0);
  L.to(0, 3, 16, { hw: 3.6 });
  L.to(4.3, a - 1, 22).to(4.3, b + 1, 22).to(0, len - 4, 22);
  L.good('hut', -4.6, len / 2, 7, 3.6, 5);
  L.line('concrete', [[-0.9, a - 6], [-0.9, b + 6]]);
  L.line('concrete', [[8.9, a], [8.9, b]]);
  return L.exit(0, len);
}

/** Down (or up) to the next terrace along a road between banks. */
function grade(L: Lay): boolean {
  const hw = wide(L, 4.4);
  const half = hw + 2;
  const len = L.n(48, 92);
  if (!L.claim(-half, 0, half, len, -8, 9, true)) return false;
  L.slope(-half, 0, half, len, yard(L));
  L.to(0, 3, 16, { hw });
  if (L.r() < 0.6) {
    // A swing past blocks set at the sides.
    const s = L.r() < 0.5 ? 1 : -1;
    L.to(s * 1.5, len * 0.35, 40).to(-s * 1.5, len * 0.65, 40);
  }
  return L.exit(0, len);
}

/** Up over the crest of a slag heap and down its other side. */
function crest(L: Lay): boolean {
  const H = L.n(2.4, 3.8);
  const up = H * 8.5;
  const top = L.n(5, 12);
  const half = 6.5;
  const side = 11;
  const len = 6 + up + top + up * 0.9 + 10;
  if (!L.claim(-half - side, 0, half + side, len, -0.6, H + 5)) return false;
  const kind: FloorKind = pick(['cinder', 'cinder', 'dirt', 'coal'], L.r());
  L.pad(-half - side, 0, half + side, len, kind);
  const [a, b, c, d] = [6, 6 + up, 6 + up + top, 6 + up + top + up * 0.9];
  L.ramp(-half, a, half, b, 0, H, kind);
  L.deck(-half, b, half, c, H, kind);
  L.ramp(-half, c, half, d, H, 0, kind);
  L.call('ramp', 'OVER SLAG HEAP', 16, up);
  L.to(0, a, 20, { hw: 5, up: 0 }).to(0, b, 20, { up: H }).to(0, c, 20, { up: H }).to(0, d, 20, { up: 0 });
  for (const s of [-1, 1]) {
    for (const [v0, v1, y0, y1] of [[a, b, 0, H], [b, c, H, H], [c, d, H, 0]]) L.wall([[s * half, v0], [s * half, v1]], [y0, y1], [0, 0], 'bank');
    // The heap it runs over.
    for (let v = a + up * 0.45; v < d - up * 0.3; v += 9) L.prop('heap', s * (half + 5.2), v, 9.6, 9.6, Math.min(H + 1.4, 2 + H * 0.8));
    L.line('tires', [[s * (half - 0.4), b - 4], [s * (half - 0.4), c + 3]], [H * 0.97, H * 0.97]);
  }
  return L.exit(0, len);
}

/** Round two sides of a settling basin. */
function basin(L: Lay): boolean {
  const hw = wide(L, 4.4);
  const out = hw + 2.2;
  const [U, V] = [L.n(34, 54), L.n(34, 54)];
  // (Deep enough that no tunnel runs through under its bottom.)
  if (!L.claim(-out, 0, U, V + out, -2.5)) return false;
  const kind = yard(L);
  const p = L.pad(-out, 0, U, V + out, kind, { bare: true });
  const g = hw + 1.6;
  const [u0, v0, u1, v1] = [g + 2, 5, U - 5, V - g - 2];
  for (const q of [[-out, 0, U, v0], [-out, v1, U, V + out], [-out, v0, u0, v1], [u1, v0, U, v1]]) L.floorAt(L.rect(q[0], q[1], q[2], q[3]), 0, kind, -1, 0);
  const f = L.deck(u0, v0, u1, v1, -1.7, 'sand');
  f.p = p;
  const m = L.at((u0 + u1) / 2, (v0 + v1) / 2);
  f.films.push({ kind: 'water', x: m.x, z: m.z, r: Math.hypot(u1 - u0, v1 - v0) / 2, k: 1 });
  const ring: [number, number][] = [[u0, v0], [u0, v1], [u1, v1], [u1, v0], [u0, v0]];
  for (let i = 0; i < 4; i++) L.wall([ring[i], ring[i + 1]], [0, 0], [-1.7, -1.7]);
  L.line('rail', ring.map(([u, v]) => [u + (u === u0 ? -0.3 : 0.3), v + (v === v0 ? -0.3 : 0.3)]));
  L.to(0, 3, 14, { hw });
  L.to(0, V, L.n(15, 19));
  return L.exit(U, V, 90);
}

/** Between lines of parked wagons, changing over where one is missing. */
function wagons(L: Lay): boolean {
  const n = 5 + Math.floor(L.r() * 3);
  const len = n * 12.4 + 6;
  const lane = 9.6;
  const s0 = -lane / 2 - 3.4;
  const s1 = lane * 1.5 + 3.4;
  if (!L.claim(s0, 0, s1, len)) return false;
  L.pad(s0, 0, s1, len, pick(['gravel', 'gravel', 'cinder', 'cobbles'], L.r()));
  const gap = 1 + Math.floor(n / 2) - (L.r() < 0.5 ? 1 : 0);
  L.to(0, 3, 14, { hw: 3.3 });
  const v = 3 + (gap + 0.5) * 12.4;
  L.to(0, v - 7.4, 14).to(lane, v + 7.4, 14);
  for (let i = 0; i < n; i++) {
    const at = 3 + (i + 0.5) * 12.4;
    if (L.r() < 0.9) L.good('wagon', s0 + 1.5, at, 2.8, 3, 11.4);
    if (L.r() < 0.9) L.good(L.r() < 0.2 ? 'ladlecar' : 'wagon', s1 - 1.5, at, 2.8, 3, 11.4);
    if (i !== gap && Math.abs(i - gap) > 0.6) L.good('wagon', lane / 2, at + (i < gap ? -1.6 : 1.6), 2.8, 3, 11.4);
  }
  return L.exit(lane, len);
}

/** Under a gantry crane, between what it loads. */
function craneBay(L: Lay): boolean {
  const len = L.n(44, 64);
  const half = 17.5;
  if (!L.claim(-half, 0, half, len, -0.6, 15)) return false;
  L.pad(-half, 0, half, len, yard(L));
  const v = len / 2;
  L.good('gantry', 0, v, 31, 13, 8);
  const s = L.r() < 0.5 ? 1 : -1;
  L.to(0, 3, 16, { hw: wide(L, 4.4) });
  L.to(s * 5.5, v - 9, 20).to(s * 5.5, v + 5, 20).to(0, len - 4, 20);
  const k = pick(['slabs', 'coils', 'beams', 'tubes', 'containers'], L.r());
  fill(L, s * 5.5 - s * 6.4, v - 10, -s * 13.4, v + 10, k);
  fill(L, s * 11.8, 3, s * 16.8, v - 8, k);
  fill(L, s * 11.8, v + 8, s * 16.8, len - 3, k);
  return L.exit(0, len);
}

/** Past loading docks with lorries backed on to them. */
function dockRow(L: Lay): boolean {
  const len = L.n(54, 84);
  const D = L.n(20, 34) * L.k.size;
  if (!L.claim(-9, 0, 19 + D, len, -0.6, 14)) return false;
  L.pad(-9, 0, 19, len, yard(L));
  L.building(19, 2, 19 + D, len - 2, L.n(7.5, 11), { roof: 'flat', plain: true });
  L.to(0, 3, 20, { hw: wide(L, 4.6) });
  // Lorries: some stand further out, and the way bends round them.
  const n = Math.floor((len - 10) / 7);
  const far = 1 + Math.floor(L.r() * Math.max(1, n - 2));
  for (let i = 0; i < n; i++) if (i === far || L.r() < 0.62) L.good(L.r() < 0.6 ? 'truck' : 'flatbed', i === far ? 7.6 : 13.6, 5 + (i + 0.5) * 7, 2.6, 3.5, 9.4, Math.PI / 2);
  const v = 5 + (far + 0.5) * 7;
  L.to(-3, v - 4, 26).to(-3, v + 4, 26);
  L.to(0, len - 4, 20);
  return L.exit(0, len);
}

/** A long lane, all but straight: `avenue` between the works' houses, `stacks` between what lies in store, `bench` along the foot of a rock face. */
function speedway(L: Lay, how: 'avenue' | 'stacks' | 'bench'): boolean {
  const hw = wide(L, 5.4);
  const len = L.n(178, 250);
  const half = hw + (how === 'bench' ? 4 : 3.2);
  const D = how === 'avenue' ? L.n(13, 22) : how === 'stacks' ? L.n(9, 14) : 0;
  const pit = how === 'bench';
  if (pit && L.depth > -4) return false;
  if (!L.claim(-half - D, 0, half + D, len, pit ? -16 : -0.6, pit ? 10 : 16, pit)) return false;
  if (pit) L.pad(-half, 0, half, len, pick(['gravel', 'dirt', 'sand'], L.r()), { rim: 11 });
  else L.pad(-half - (how === 'stacks' ? D : 0), 0, half + (how === 'stacks' ? D : 0), len, yard(L));
  // Never quite straight: a long bow to one side and back, taken without lifting.
  const s = L.r() < 0.5 ? 1 : -1;
  const bow = L.n(2, 3) * s;
  L.call('narrows', how === 'avenue' ? 'WORKS AVENUE, FLAT OUT' : how === 'stacks' ? 'LONG LANE, FLAT OUT' : 'ALONG ROCK FACE, FLAT OUT', 10, 60);
  L.to(0, 4, 60, { hw }).to(bow, len * 0.36, 420).to(bow, len * 0.62, 420).to(0, len - 5, 60);
  if (how === 'avenue') {
    for (const sd of [-1, 1]) {
      let at = 2;
      while (at < len - 12) {
        let e = Math.min(len - 2, at + L.n(20, 46));
        if (len - 2 - e < 14) e = len - 2;
        // (A gap now and then, with something in it.)
        if (L.r() < 0.18 && e - at < 30) fill(L, sd * (half + 0.6), at + 1, sd * (half + D), e - 1);
        else L.building(sd * half, at + 0.1, sd * (half + D * L.n(0.7, 1)), e - 0.1, L.n(6.5, 14), { plain: true });
        at = e;
      }
    }
    // Pipes and belts cross overhead, lamps stand along it.
    for (let v = L.n(24, 40); v < len - 20; v += L.n(44, 70)) L.prop('pipe', 0, v, half * 2, 1.8, 2, { y: L.n(6, 7) });
    for (let v = 14, k = 0; v < len - 10; v += 34, k++) L.good('mast', (k % 2 ? 1 : -1) * (half - 0.9), v, 0.5, 9, 0.5, k % 2 ? Math.PI / 2 : -Math.PI / 2);
  } else if (how === 'stacks') {
    const k = L.k.kind === 'warehouse' ? 'containers' : L.k.kind === 'scrapyard' ? 'scrap' : L.k.kind === 'steelworks' ? pick(['slabs', 'beams', 'tubes'], L.r()) : pick(['pallets', 'heap'], L.r());
    for (const sd of [-1, 1])
      for (let v = 3; v < len - 14; ) {
        const e = Math.min(len - 3, v + L.n(24, 52));
        fill(L, sd * (half + 0.4), v, sd * (half + D - 0.4), e, L.r() < 0.8 ? k : undefined);
        v = e + L.n(1.5, 5);
      }
    for (let v = 18, q = 0; v < len - 10; v += 40, q++) L.good('mast', (q % 2 ? 1 : -1) * (half - 0.7), v, 0.5, 9, 0.5, q % 2 ? Math.PI / 2 : -Math.PI / 2);
  } else {
    // Boulders come down off the face, and what is loaded there.
    for (let v = 12; v < len - 10; v += L.n(18, 34)) {
      const sd = L.r() < 0.7 ? -s : s;
      L.prop('heap', sd * (half - 1.4) - (sd * 0), v, L.n(2.2, 3.4), L.n(2.2, 3.4), L.n(1, 1.9));
    }
  }
  return L.exit(0, len);
}

// ---------------------------------------------------------------- halls
/** Flat out through a hall that seems to have no end. */
function greatHall(L: Lay): boolean {
  const hw = wide(L, 5);
  const D = L.n(150, 205);
  const W = L.n(25, 34);
  const h = Math.max(12, L.n(...L.k.hall.h) * 1.15);
  const a = W * L.n(0.4, 0.6);
  if (!L.claim(-a, 0, W - a, D, -0.6, h + 4)) return false;
  L.hall(-a, 0, W - a, D, h);
  L.call('hall', 'INTO LONG HALL, FLAT OUT', 20, D);
  const bow = L.n(1.6, 2.6) * (W - a > a ? 1 : -1);
  L.to(0, 3, 60, { hw }).to(bow, D * 0.35, 420).to(bow, D * 0.65, 420).to(0, D - 4, 60);
  if (L.k.kind === 'steelworks') for (const v of [0.3, 0.7]) L.prop('furnace', (W - a > a ? 1 : -1) * ((W - a > a ? W - a : a) - 4.4), D * v, 4.6, 7.5, 7);
  return L.exit(0, D);
}

/** What stands in a hall and has to be driven round. */
function machineAt(L: Lay, u: number, v: number, w: number, d: number): void {
  const k = L.k.kind;
  if (k === 'steelworks' && L.r() < 0.7) L.prop('furnace', u, v, Math.min(5, w), Math.min(8, d), 8);
  else if (k === 'warehouse' || k === 'scrapyard') fill(L, u - w / 2, v - d / 2, u + w / 2, v + d / 2, pick(['crates', 'coils', 'pallets', 'skip'], L.r()));
  else L.prop('box', u, v, w, d, L.n(2.6, 4.2));
}

/** Straight on through a long hall, round something standing in it. */
function longHall(L: Lay): boolean {
  const hw = wide(L, 4);
  const W = L.n(18, 31) * L.k.size;
  const D = L.n(54, 104) * L.k.size;
  const a = L.n(hw + 3, Math.max(hw + 3.1, W - hw - 7));
  const h = L.n(...L.k.hall.h);
  if (!L.claim(-a, 0, W - a, D, -0.6, h + 4)) return false;
  L.hall(-a, 0, W - a, D, h);
  L.call('hall', 'INTO HALL', 16, D);
  L.to(0, 2, 20, { hw });
  const shift = L.n(6.5, 9) * (W - a > a ? 1 : -1);
  const n = D > 78 && L.r() < 0.6 ? 2 : 1;
  let u = 0;
  for (let i = 0; i < n; i++) {
    const v = (D * (i + 0.5)) / n;
    const go = Math.max(-a + hw + 1.8, Math.min(W - a - hw - 1.8, u + (i % 2 ? -shift : shift)));
    if (Math.abs(go - u) < 3.5) continue;
    L.to(u, v - 15, 24).to(go, v + (n > 1 ? 1 : 3), 24);
    machineAt(L, u, v + 8, Math.min(5, Math.abs(go - u) * 0.62), 8);
    u = go;
  }
  L.to(u, D - 6, 24);
  return L.exit(u, D);
}

/** Between rows of columns, over from one aisle to another. */
function columnHall(L: Lay): boolean {
  const S = L.n(11.5, 13);
  const cols = 3 + Math.floor(L.r() * 2);
  const rows = 4 + Math.floor(L.r() * 3);
  const W = cols * S;
  const D = rows * S;
  const from = Math.floor(L.r() * cols);
  const u0 = -(from + 0.5) * S;
  const h = L.n(...L.k.hall.h) * 0.85;
  if (!L.claim(u0, 0, u0 + W, D, -0.6, h + 4)) return false;
  L.hall(u0, 0, u0 + W, D, h);
  L.call('hall', 'INTO HALL, BETWEEN COLUMNS', 16, D);
  for (let i = 1; i < cols; i++) for (let j = 1; j < rows; j++) L.prop('column', u0 + i * S, j * S, 0.7, 0.7, h - 0.5);
  L.to(0, 2, 12, { hw: 3.3 });
  // Over one aisle at a time, through the middle between two columns.
  let c = from;
  let way = c === 0 ? 1 : c === cols - 1 ? -1 : L.r() < 0.5 ? 1 : -1;
  for (let j = 1; j + 1 < rows; j += 2) {
    if (c + way < 0 || c + way >= cols) way = -way;
    const v = (j + 0.5) * S;
    const [a, b] = [(c - from) * S, (c + way - from) * S];
    L.to(a, v - S * 0.52, 12).to(b, v + S * 0.52, 12);
    c += way;
    if (L.r() < 0.45) way = -way;
  }
  const u = (c - from) * S;
  L.to(u, D - 3, 12);
  return L.exit(u, D);
}

/** One hall, and on through a broken wall into the next. */
function twoHalls(L: Lay): boolean {
  const hw = wide(L, 4);
  const [W1, W2] = [L.n(17, 27) * L.k.size, L.n(17, 27) * L.k.size];
  const [D1, D2] = [L.n(26, 48), L.n(28, 50)];
  const a = hw + 2.4 + L.r() * 3;
  const go = Math.min(W1 - a - hw - 2.4, L.n(7, 12));
  const b = go - W2 * L.n(0.3, 0.7);
  const [h1, h2] = [L.n(...L.k.hall.h), L.n(...L.k.hall.h) * 0.8];
  if (!L.claim(-a, 0, W1 - a, D1, -0.6, h1 + 4) || !L.claim(b, D1, b + W2, D1 + D2, -0.6, h2 + 4)) return false;
  const one = L.hall(-a, 0, W1 - a, D1, h1);
  L.call('hall', 'INTO HALL', 16, D1 + D2);
  L.to(0, 2, 20, { hw }).to(0, D1 * 0.3, 20).to(go, D1 * 0.3 + Math.max(11, go * 1.2), 20);
  L.to(go, D1, 20);
  L.hall(b, D1, b + W2, D1 + D2, h2, { look: one.look === 'brick' ? 'steel' : one.look === 'steel' ? 'brick' : one.look });
  L.things('pallets', go + hw + 1.2, D1 + 3, 2);
  const u = Math.max(b + hw + 2, Math.min(b + W2 - hw - 2, go + L.n(-9, 9)));
  if (Math.abs(u - go) > 4) L.to(go, D1 + 6, 20).to(u, D1 + D2 * 0.72, 20);
  L.exit(Math.abs(u - go) > 4 ? u : go, D1 + D2);
  return true;
}

/** In at the front, out at the side. `ruin`: through the hole where its wall came down. */
function turnHall(L: Lay, ruin = false): boolean {
  const hw = wide(L, 4.2);
  const r = L.n(12, 16);
  const W = Math.max(r + 14, L.n(28, 48) * L.k.size);
  const D = Math.max(r + 22, L.n(36, 66) * L.k.size);
  const a = hw + 2 + L.r() * 4;
  const V = Math.min(D - hw - 3, r + 9 + L.r() * (D - r - hw - 12));
  const h = L.n(...L.k.hall.h);
  if (!L.claim(-a, 0, W - a, D, -0.6, h + 4)) return false;
  L.hall(-a, 0, W - a, D, h, ruin ? { look: 'ruin', care: L.n(0.22, 0.4) } : {}, ruin ? 'broken' : undefined);
  L.call('hall', ruin ? 'INTO RUIN, OUT AT SIDE' : 'INTO HALL, OUT AT SIDE', 16, D);
  L.to(0, 2, 14, { hw });
  L.to(0, V, r);
  const g = hw + 1.5;
  const cut = g + (r - g) * 0.3;
  if (ruin) {
    L.prop('heap', cut + 5, V - cut - 5, 7, 7, 2.6);
    for (let i = 0; i < 4; i++) L.things(pick(['boxes', 'barrels', 'pallets'], L.r()), L.n(hw + 1, W - a - 3), L.n(3, V - g), 2);
  } else fill(L, cut + 1.5, 4, Math.min(W - a - 5, cut + 20), V - cut - 1.5, pick(['coils', 'crates', 'pallets', 'slabs', 'drums'], L.r()));
  if (D - V > g + 6) fill(L, -a + 3, V + g + 1.5, W - a - 6, D - 2.5, pick(['crates', 'coils', 'slabs', 'pallets'], L.r()));
  return L.exit(W - a, V, 90);
}

/** To and fro between storage racks. */
function racks(L: Lay): boolean {
  const r = 9.5;
  const pitch = L.n(17, 19.5);
  const n = 2 + (L.r() < 0.45 ? 1 : 0);
  const W = L.n(34, 48);
  const a = 6.5;
  const D = pitch * (n + 1) - 1;
  const h = L.n(8, 11);
  if (!L.claim(-a, 0, W - a, D, -0.6, h + 4)) return false;
  L.hall(-a, 0, W - a, D, h, { roof: 'flat' }, pick(['polished', 'polished', 'slab'], L.r()));
  L.call('hall', 'INTO STORE, BETWEEN RACKS', 16, D);
  L.to(0, 2, 12, { hw: 3.6 });
  const [left, right] = [0, W - 2 * a];
  let on = left;
  for (let i = 0; i < n; i++) {
    const v = pitch * (i + 1);
    const v0 = v - pitch / 2;
    const to = on === left ? right : left;
    L.to(on, v0, r).to(to, v0, r);
    // The rack reaches from the wall the way came along to past the middle.
    const [u0, u1] = to === right ? [-a + 1, right - 5.6] : [left + 5.6, W - a - 1];
    stock(L, L.k.kind === 'warehouse' ? 'crates' : pick(['crates', 'pallets', 'spools'], L.r()), u0, v - 1.4, u1, v + 1.9);
    on = to;
  }
  L.to(on, D - 3, 12);
  return L.exit(on, D);
}

/** Through a shed with wagons in it. */
function railShed(L: Lay): boolean {
  const n = 4 + Math.floor(L.r() * 3);
  const D = n * 12.4 + 4;
  const h = L.n(8, 11);
  const s = L.r() < 0.5 ? 1 : -1;
  if (!L.claim(-10, 0, 10, D, -0.6, h + 4)) return false;
  L.hall(-10, 0, 10, D, h, { roof: pick(['gable', 'monitor'], L.r()) }, pick(['cobbles', 'broken', 'slab'], L.r()));
  L.call('hall', 'INTO RAIL SHED', 16, D);
  L.to(0, 2, 20, { hw: 3.5 });
  const m = n >> 1;
  for (let i = 0; i < n; i++) L.good('wagon', (i < m ? s : -s) * 6.6, 2 + (i + 0.5) * 12.4 + (i < m ? -0.4 : 0.4), 2.8, 3, 11.4);
  L.to(-s * 3.6, 7, 20).to(-s * 3.6, m * 12.4 - 6, 20).to(s * 3.6, m * 12.4 + 9, 20).to(s * 3.6, D - 6, 20);
  return L.exit(s * 3.6, D);
}

/** A narrow line between thin walls, and through some of them if need be. */
function paintLine(L: Lay): boolean {
  const D = L.n(48, 76);
  const h = L.n(6.5, 8.5);
  if (!L.claim(-9, 0, 9, D, -0.6, h + 4)) return false;
  L.hall(-9, 0, 9, D, h, { working: true }, 'polished');
  L.call('hall', 'INTO PAINT LINE, NARROW', 16, D);
  L.to(0, 2, 18, { hw: 3 });
  let s = L.r() < 0.5 ? 1 : -1;
  const n = Math.round(D / 24);
  for (let i = 0; i < n; i++, s = -s) {
    const v = (D * (i + 0.5)) / n;
    L.to(s * 3.4, v - 4, 18).to(s * 3.4, v + 4, 18);
    // The booth fills the other side; its thin walls give.
    L.prop('box', -s * 6.2, v, 3.6, 7, 3);
    for (const o of [-6.4, -4, 4, 6.4]) L.things('partition', -s * 2.6, v + o, 1, 0, 0);
  }
  L.to(0, D - 3, 18);
  return L.exit(0, D);
}

/** A wide slide inside: round the basins of a cooling hall. */
function coolingHall(L: Lay): boolean {
  const hw = wide(L, 5.4);
  const r = L.n(17, 21);
  const out = hw + 2.4;
  const [U, V] = [r + L.n(10, 20), r + L.n(10, 20)];
  const h = L.n(10, 14);
  if (!L.claim(-out, 0, U, V + out, -0.6, h + 4)) return false;
  L.hall(-out, 0, U, V + out, h, { look: L.k.kind === 'brickworks' ? 'concrete' : 'modern', roof: 'saw' }, pick(['slab', 'polished'], L.r()));
  L.call('hall', 'INTO COOLING HALL', 16, U);
  L.to(0, 2, 14, { hw });
  L.to(0, V, r);
  const c = hw + 1.6 + (r - hw - 1.6) * 0.3;
  L.prop('tank', (c + U - 3) / 2, (3 + V - c) / 2, Math.min(13, U - 3 - c, V - c - 3), Math.min(13, U - 3 - c, V - c - 3), 2.4);
  return L.exit(U, V, 90);
}

// ---------------------------------------------------------------- up, down and under
/** Rails either side of a deck between two points of the way (heights over the pad). */
function rails(L: Lay, half: number, v0: number, v1: number, y0: number, y1: number, u = 0, sides: number[] = [-1, 1]): void {
  // (Along a ramp they follow its easing.)
  const n = y0 === y1 ? 1 : EASE.length - 1;
  for (const s of sides) {
    const pts: [number, number][] = [];
    const up: number[] = [];
    for (let i = 0; i <= n; i++) {
      const [t, k] = n === 1 ? [i, i] : EASE[i];
      pts.push([u + s * (half - 0.2), v0 + (v1 - v0) * t]);
      up.push(y0 + (y1 - y0) * k);
    }
    L.line('rail', pts, up);
  }
}

/** Up a ramp on to a dock and off its end. In a hall: out of its raised gate. */
function dock(L: Lay, indoors: boolean): boolean {
  const H = L.n(1.35, 1.75);
  const run = H * 8;
  const flat = indoors ? L.n(26, 44) : L.n(14, 26);
  const half = wide(L, 4) + 0.6;
  const land = 34;
  const end = 5 + run + flat;
  const side = indoors ? 5 : 4;
  const h = L.n(8, 11);
  if (!L.claim(-half - side, 0, half + side, end + land, -0.6, indoors ? h + 4 : 6.5)) return false;
  const kind = yard(L);
  if (indoors) {
    L.pad(-half - side, 0, half + side, 5 + run, kind);
    L.call('ramp', 'UP INTO DOCK HALL', 14, run);
    const b = L.hall(-half - side, 5 + run, half + side, end, h, { roof: 'flat' });
    L.deck(-half, 5 + run, half, end, H, b.floors![0].kind, b.id);
    L.into(b, -half, 5 + run, half, end, H, H, b.floors![0].kind);
    L.pad(-half - side, end, half + side, end + land, kind);
    L.on = b.p;
  } else {
    L.pad(-half - side, 0, half + side, end + land, kind);
    L.call('ramp', 'UP ON TO DOCK', 14, run);
    L.deck(-half, 5 + run, half, end, H, 'slab');
  }
  const on = L.on;
  L.on = indoors ? L.pads.length - 3 : on;
  L.ramp(-half, 5, half, 5 + run, 0, H, 'slab');
  L.wall([[-half, 5], [-half, 5 + run]], [0, H], [0, 0]);
  L.wall([[half, 5], [half, 5 + run]], [0, H], [0, 0]);
  L.on = on;
  for (const s of [-1, 1]) L.wall([[s * half, 5 + run], [s * half, end]], [H, H], [0, 0]);
  L.wall([[-half, end], [half, end]], [H, H], [0, 0]);
  rails(L, half, 5, 5 + run, 0, H);
  rails(L, half, 5 + run, end - 1, H, H);
  L.to(0, 5, 14, { hw: half - 0.8, up: 0 }).to(0, 5 + run, 14, { up: H });
  L.on = L.pads.length - 1;
  jump(L, 0, end, H, 'JUMP OFF DOCK');
  L.to(0, end + land - 3, 14, { up: 0, hw: wide(L, 4.4) });
  return L.exit(0, end + land);
}

/** The lip at (u, v), `H` over where the car lands. */
function jump(L: Lay, u: number, v: number, H: number, text: string, clear = 30): void {
  L.to(u, v - 0.6, 14, { up: H });
  L.calls.push({ at: L.pts.length - 1, before: 26, kind: 'jump', text: `${text}, KEEP STRAIGHT`, length: 24 });
  L.jumps.push(L.pts.length - 1);
  L.drops.push(L.rect(u - 5.5, v, u + 5.5, v + clear));
  L.to(u, v + 1.4, 14, { up: 0 });
}

/** Through the great hall, round behind it, up a ramp and back above the way just driven. */
function gallery(L: Lay): boolean {
  const H = STOREY - 0.4;
  const hw = 4;
  const D = L.n(62, 96);
  const B = L.n(15.5, 19);
  const a = hw + 3.5;
  const run = H / 0.125;
  const behind = Math.max(run + 21, 58);
  const out = 7;
  const h = L.n(13, 16);
  if (!L.claim(-a, 0, B + a, D, -0.6, h + 4) || !L.claim(-out - 2, D, B + out + 2, D + behind)) return false;
  const b = L.hall(-a, 0, B + a, D, h);
  L.call('hall', 'INTO GREAT HALL', 16, D);
  L.to(0, 2, 20, { hw });
  const s = L.n(3.4, 4.4);
  L.to(0, D * 0.22, 26).to(-s * 0.6, D * 0.4, 26).to(-s * 0.6, D * 0.6, 26).to(0, D * 0.78, 26);
  if (L.k.kind === 'steelworks') L.prop('furnace', hw + 3.4, D * 0.5, 4.2, 7, 5);
  L.to(0, D, 20);
  const floor = b.floors![0].kind;
  L.pad(-out - 2, D, B + out + 2, D + behind, yard(L));
  L.to(0, D + behind - 13, B / 2, { hw: 4.6 }).to(B, D + behind - 13, B / 2);
  // Up along the outside, towards the hall.
  const half = 4.1;
  const top = D + 2;
  L.call('ramp', 'RAMP UP TO GALLERY', 14, run);
  L.ramp(B - half, top + run, B + half, top, 0, H, 'plate');
  L.deck(B - half, D, B + half, top, H, 'plate');
  rails(L, half, top + run, D, 0, H, B);
  L.to(B, top + run, 20, { hw: 3.6, up: 0 }).to(B, top, 20, { up: H });
  L.on = b.p;
  const kind: FloorKind = pick(['plate', 'grating', 'plate', floor], L.r());
  L.deck(B - half, 0, B + half, D, H, kind, b.id);
  L.into(b, B - half, 0, B + half, D, H, H, kind);
  rails(L, half, D, 0, H, H, B);
  L.to(B, D * 0.5, 20);
  return L.exit(B, 0, 180);
}

/** Up on to a floor at the side of a hall, along it, and down again: by a ramp, or off its edge. */
function mezzanine(L: Lay): boolean {
  const drop = L.r() < 0.55;
  const H = drop ? L.n(2.9, 3.6) : L.n(4.6, 5.2);
  const run = H / 0.13;
  const flat = L.n(20, 30);
  const D = 7 + run + flat + (drop ? 38 : run + 7);
  const half = 4.2;
  const W = half * 2 + L.n(14, 24);
  const h = H + L.n(6, 9);
  const a = half + 1.2;
  if (!L.claim(-a, 0, W - a, D, -0.6, h + 4)) return false;
  const b = L.hall(-a, 0, W - a, D, h);
  const top = 7 + run;
  const shift = L.n(5, 8);
  const wideTo = half + shift;
  L.call('hall', drop ? 'INTO HALL, UP AND DROP' : 'INTO HALL, UP TO MEZZANINE', 16, D);
  L.ramp(-half, 7, half, top, 0, H, 'slab', b.id);
  L.into(b, -half, 7, half, top, 0, H);
  rails(L, half, 7, top, 0, H);
  const kind: FloorKind = pick(['plate', 'slab', 'grating'], L.r());
  L.deck(-half, top, wideTo, top + flat, H, kind, b.id);
  L.into(b, -half, top, wideTo, top + flat, H, H, kind);
  L.line('rail', [[half - 0.2, top + 0.2], [wideTo - 0.2, top + 0.2], [wideTo - 0.2, top + flat - 0.2]], H);
  L.line('rail', [[-half + 0.2, top], [-half + 0.2, top + flat - 0.2], [shift - half + 0.2, top + flat - 0.2]], H);
  L.to(0, 7, 14, { hw: 3.6, up: 0 }).to(0, top + 1, 14, { up: H });
  // Over to the other side of the floor before it goes down.
  L.to(shift, top + flat - 6, 14, { up: H });
  if (drop) {
    jump(L, shift, top + flat, H, 'DROP TO FLOOR BELOW', 34);
    L.to(shift, D - 4, 14, { up: 0, hw: 4 });
  } else {
    L.ramp(shift - half, top + flat, shift + half, top + flat + run, H, 0, 'slab', b.id);
    L.into(b, shift - half, top + flat, shift + half, top + flat + run, H, 0);
    rails(L, half, top + flat, top + flat + run, H, 0, shift);
    L.to(shift, top + flat, 14, { up: H }).to(shift, top + flat + run, 14, { up: 0 });
  }
  if (W - a - wideTo > 6) fill(L, wideTo + 2, 5, W - a - 1.5, top, pick(['coils', 'crates', 'slabs'], L.r()));
  return L.exit(shift, D);
}

/** Round and round in a drum: from height `y0` to `y1`, `deg` to the right in all. */
function spiral(L: Lay, y1: number): boolean {
  const y0 = L.cur.up;
  const R = L.n(14, 16.5);
  const half = 4.1;
  const rise = Math.abs(y1 - y0);
  // As many quarters as keep it gentle enough, out where there is a way.
  let quarters = Math.max(3, Math.ceil(rise / 0.088 / ((Math.PI / 2) * R)));
  if (quarters === 5 && rise < 7 && L.r() < 0.5) quarters = 4;
  const deg = quarters * 90;
  const W = R + half + 1.6;
  const c: [number, number] = [R, W + 1.5];
  const h = Math.max(y0, y1) + 5.6;
  const e = 1.5;
  if (!L.claim(R - W, 0, R + W, c[1] + W + e, -0.6, h + 3)) return false;
  const [v0, v1] = [e, c[1] + W];
  const ground = L.cur.up < 1 || y1 < 1;
  L.pad(R - W, 0, R + W, c[1] + W + e, yard(L), { bare: true });
  const kind: FloorKind = pick(['slab', 'slab', 'plate'], L.r());
  const id = L.building(R - W, v0, R + W, v1, h, { look: pick(['concrete', 'concrete', 'brick'], L.r()), roof: 'flat', storeys: 1, plain: true });
  L.pads[L.on].inside = id.id;
  id.floors = [{ y: 0, kind }];
  for (const [a, b, i] of [[0, v0, -1], [v0, v1, id.id], [v1, v1 + e, -1]] as const) L.floorAt(L.rect(R - W, a, R + W, b), 0, i < 0 ? L.pads[L.on].kind : kind, i, 0);
  L.call('ramp', y1 > y0 ? 'SPIRAL UP' : 'SPIRAL DOWN', 16, 60);
  const lead = half + 0.3;
  // Level pieces in and out of the ring.
  const flat = (u0: number, a: number, u1: number, b: number, y: number) => {
    if (y > 0.5) {
      L.deck(u0, a, u1, b, y, kind, id.id);
      L.into(id, u0, a, u1, b, y, y, kind);
    }
  };
  flat(-half, 0, half, c[1], y0);
  const p0 = L.at(0, c[1]);
  const pc = L.at(...c);
  const turn = (-L.s * deg * Math.PI) / 180;
  const sp = { x: pc.x, z: pc.z, r: R, half, y0, y1, from: Math.atan2(p0.x - pc.x, p0.z - pc.z), turn };
  L.spirals.push({ ...sp, kind, inside: id.id, p: L.on });
  id.spirals = [{ ...sp, x: L.s * (0), z: 0 }];
  // (In the building's own frame: its +x is the works' left.)
  {
    const [bc, bs] = [Math.cos(id.rot), Math.sin(id.rot)];
    const [dx, dz] = [pc.x - id.x, pc.z - id.z];
    id.spirals = [{ ...sp, x: dx * bc - dz * bs, z: dx * bs + dz * bc, from: sp.from - id.rot }];
  }
  L.to(0, 3, 14, { hw: 3.5, up: y0 });
  L.to(0, c[1] - R * Math.tan(Math.PI / 8) - 0.5, 14, { up: y0 });
  const k = quarters * 2;
  for (let i = 0; i < k; i++) {
    const t = ((i + 0.5) * Math.PI) / 4;
    const q = R / Math.cos(Math.PI / 8);
    L.to(c[0] - q * Math.cos(t), c[1] + q * Math.sin(t), R, { up: y0 + ((y1 - y0) * (i + 0.5)) / k });
  }
  const t = (quarters * Math.PI) / 2;
  const [eu, ev] = [c[0] - R * Math.cos(t), c[1] + R * Math.sin(t)];
  const [du, dv] = [Math.round(Math.sin(t)), Math.round(Math.cos(t))];
  // Straight on out of the drum.
  const far = du ? W : dv > 0 ? c[1] + W + e - ev : ev;
  const [xu, xv] = [eu + du * far, ev + dv * far];
  if (du) flat(Math.min(eu, xu), ev - half, Math.max(eu, xu), ev + half, y1);
  else flat(eu - half, Math.min(ev, xv), eu + half, Math.max(ev, xv), y1);
  // Rails along both level pieces, up where they are above the floor.
  if (y0 > 0.5) rails(L, half, 0, c[1], y0, y0);
  if (y1 > 0.5)
    for (const o of [-half + 0.2, half - 0.2]) L.line('rail', du ? [[eu, ev + o], [xu, ev + o]] : [[eu + o, ev], [eu + o, xv]], y1);
  // Its inner and outer rails.
  for (const o of [R - half + 0.2, R + half - 0.2]) {
    const n = Math.ceil(deg / 15);
    const pts: [number, number][] = [];
    const up: number[] = [];
    for (let i = 0; i <= n; i++) {
      const f = (i / n) * (deg / 180) * Math.PI;
      const y = y0 + ((y1 - y0) * i) / n;
      const p: [number, number] = [c[0] - o * Math.cos(f), c[1] + o * Math.sin(f)];
      // (Open where the ways in and out cross the outer one.)
      const inWay = Math.abs(p[0]) < lead && p[1] < c[1] - 1 && Math.abs(y - y0) < 3.4;
      const outWay = (du ? Math.abs(p[1] - ev) < lead && (p[0] - eu) * du > 1 : Math.abs(p[0] - eu) < lead && (p[1] - ev) * dv > 1) && Math.abs(y - y1) < 3.4;
      if (inWay || outWay) {
        if (pts.length > 1) L.line('rail', pts.splice(0), up.splice(0));
        pts.length = up.length = 0;
        continue;
      }
      pts.push(p);
      up.push(y);
    }
    if (pts.length > 1) L.line('rail', pts, up);
  }
  L.to(xu - du * 1.5, xv - dv * 1.5, 14, { up: y1 });
  void ground;
  return L.exit(xu, xv, deg % 360);
}

/** Floor by floor up a parking deck, and out at the top. */
function parking(L: Lay): boolean {
  const F = 4.7;
  const half = 4.2;
  const B = 17.5;
  const run = F / 0.125;
  const land = 15.5;
  const D = land * 2 + run;
  const a = half + 1.3;
  const h = 2 * F + 5.4;
  if (!L.claim(-a, 0, B + a, D, -0.6, h + 3)) return false;
  const b = L.hall(-a, 0, B + a, D, h, { look: 'concrete', roof: 'flat', storeys: 3 }, 'slab');
  L.call('hall', 'INTO PARKING DECK, UP TWO FLOORS', 16, D);
  L.to(0, 3, 14, { hw: 3.5, up: 0 });
  // First ramp along the way in, landing at the far end, second ramp back, landing over the way in.
  const k: FloorKind = 'slab';
  L.ramp(-half, land, half, land + run, 0, F, k, b.id);
  L.into(b, -half, land, half, land + run, 0, F);
  L.deck(-a, land + run, B + a, D, F, k, b.id);
  L.into(b, -a, land + run, B + a, D, F, F, k);
  L.ramp(B - half, land + run, B + half, land, F, 2 * F, k, b.id);
  L.into(b, B - half, land, B + half, land + run, 2 * F, F);
  L.deck(-a, 0, B + a, land, 2 * F, k, b.id);
  L.into(b, -a, 0, B + a, land, 2 * F, 2 * F, k);
  L.deck(-half, land, half, D, 2 * F, k, b.id);
  L.into(b, -half, land, half, D, 2 * F, 2 * F, k);
  rails(L, half, land, land + run, 0, F);
  rails(L, half, land + run, land, F, 2 * F, B);
  rails(L, half, land, D, 2 * F, 2 * F);
  L.line('rail', [[half, land + run + 0.3], [B - half, land + run + 0.3]], F);
  L.line('rail', [[half, land - 0.3], [B - half, land - 0.3]], 2 * F);
  const [far, near] = [land + run + 6.2, land - 6.2];
  L.to(0, land, 14, { up: 0 }).to(0, land + run, 14, { up: F }).to(0, far, 8.7, { up: F }).to(B, far, 8.7, { up: F }).to(B, land + run, 14, { up: F }).to(B, land, 14, { up: 2 * F }).to(B, near, 8.7, { up: 2 * F }).to(0, near, 8.7, { up: 2 * F }).to(0, land, 14, { up: 2 * F });
  L.good('car', B - 0.5, 3.4, 1.8, 1.45, 4.3, 0.05);
  L.good('car', B - 3.6, 3.2, 1.8, 1.45, 4.3, 0);
  return L.exit(0, D);
}

/** Ways on from a floor above: a narrow bridge, straight or with a bend in it. */
function bridge(L: Lay): boolean {
  const y = L.cur.up;
  const half = 4;
  const kind: FloorKind = pick(['plate', 'grating', 'plate', 'slab'], L.r());
  const a = L.n(16, 40);
  const bend = L.r() < 0.6 ? 90 : 0;
  L.call('narrows', bend ? 'BRIDGE, SQUARE CORNER' : 'OVER BRIDGE', 14, a);
  if (!bend) {
    if (!L.claim(-half - 0.4, 0, half + 0.4, a, y - THICK - 0.1, y + 4.6)) return false;
    L.on = padUnder(L);
    L.deck(-half, 0, half, a, y, kind);
    rails(L, half, 0, a, y, y);
    L.to(0, a - 2, 14, { hw: 3.5 });
    return L.exit(0, a);
  }
  // Out to a landing and off to the side.
  const b = L.n(17, 36);
  const w = 5.6;
  // (The landing holds the whole bend: its inner corner is the middle of the arc.)
  const c = 11;
  if (!L.claim(-w - 0.4, 0, b, a + w + 0.4, y - THICK - 0.1, y + 4.6)) return false;
  L.on = padUnder(L);
  L.deck(-half, 0, half, a - c, y, kind);
  L.deck(-w, a - c, c, a + w, y, kind);
  L.deck(c, a - half, b, a + half, y, kind);
  rails(L, half, 0, a - c, y, y);
  L.line('rail', [[-half + 0.2, a - c], [-w + 0.2, a - c + 0.2], [-w + 0.2, a + w - 0.2], [c - 0.2, a + w - 0.2], [c, a + half - 0.2], [b, a + half - 0.2]], y);
  L.line('rail', [[half - 0.2, a - c], [c - 0.2, a - c + 0.2], [c, a - half + 0.2], [b, a - half + 0.2]], y);
  L.to(0, a - 12, 11, { hw: 3.5 }).to(0, a, 11, { hw: 4 }).to(b - 1, a, 14, { hw: 3.5 });
  return L.exit(b, a, 90);
}

/** The pad whose terrace a floor above goes by (it needs no ground of its own). */
function padUnder(L: Lay): number {
  for (let i = L.pads.length - 1; i >= 0; i--) if (L.pads[i].a === L.cur.terrace && L.pads[i].b === L.cur.terrace) return i;
  return L.on;
}

/** Over the flat roof of a building, round what stands on it. */
function roofDeck(L: Lay): boolean {
  const y = L.cur.up;
  const hw = wide(L, 4.2);
  const r = L.n(12, 15);
  const out = hw + 2.4;
  const [U, V] = [r + L.n(8, 18), r + L.n(8, 18)];
  if (!L.claim(-out, 0, U, V + out, -0.6, y + 5)) return false;
  L.pad(-out, 0, U, V + out, yard(L));
  const b = L.building(-out, 0, U, V + out, y - 0.12, { roof: 'flat', roofFloor: true, plain: true, storeys: Math.max(1, Math.round(y / 4.4)), look: pick(['concrete', 'brick', 'modern'], L.r()) });
  L.call('narrows', 'OVER ROOF', 14, 20);
  L.deck(-out, 0, U, V + out, y, pick(['tarmac', 'slab', 'gravel'], L.r()));
  void b;
  const e = 0.35;
  const m = hw + 0.6;
  L.line('concrete', [[-m, e], [-out + e, e], [-out + e, V + out - e], [U - e, V + out - e], [U - e, V + m]], y);
  L.line('concrete', [[m, e], [U - e, e], [U - e, V - m]], y);
  const c = hw + 1.4 + (r - hw - 1.4) * 0.3;
  L.good('hut', (c + U - 2) / 2, (2 + V - c) / 2, Math.max(3, U - 4 - c), 3, Math.max(3, V - 4 - c), 0, y);
  L.to(0, 2, 14, { hw }).to(0, V, r).to(U - 2, V, 14);
  return L.exit(U, V, 90);
}

/** Through the upper floor of a hall. */
function loft(L: Lay): boolean {
  const y = L.cur.up;
  const hw = wide(L, 3.9);
  const D = L.n(34, 62);
  const W = L.n(16, 26);
  const a = W * L.n(0.35, 0.65);
  const h = y + L.n(6.2, 8.5);
  if (!L.claim(-a, 0, W - a, D, -0.6, h + 4)) return false;
  const kind: FloorKind = pick(['slab', 'plate', 'polished', 'broken'], L.r());
  const b = L.hall(-a, 0, W - a, D, h, { storeys: 2 });
  L.call('hall', 'INTO UPPER FLOOR', 16, D);
  L.deck(-a, 0, W - a, D, y, kind, b.id);
  // (A whole storey: the kit makes it one of its own.)
  b.floors!.push({ y, kind });
  const s = W - a > a ? 1 : -1;
  const go = s * Math.min(6.5, (s > 0 ? W - a : a) - hw - 1.6);
  L.to(0, 3, 18, { hw });
  if (Math.abs(go) > 3) {
    L.to(0, D * 0.25, 18).to(go, D * 0.55, 18);
    L.good('crates', 0, D * 0.66, 2.6, 1.5, 3.2, 0, y);
    L.good('pallets', -s * 2.8, D * 0.66, 2.6, 1.5, 3.2, 0, y);
    L.to(go, D - 4, 18);
    return L.exit(go, D);
  }
  return L.exit(0, D);
}

/** Down to the ground by a ramp, straight or folded back beside itself. */
function rampDown(L: Lay): boolean {
  const y = L.cur.up;
  const half = 4.1;
  const kind: FloorKind = pick(['slab', 'plate', 'slab'], L.r());
  const run = y / 0.13;
  L.call('ramp', 'RAMP DOWN', 14, run);
  const len = 4 + run + 8;
  const s = L.n(3, 9);
  if (!L.claim(-half - 2, 0, half + s, len, -0.6, y + 5)) return false;
  L.pad(-half - 2, 0, half + s, len, yard(L));
  L.deck(-half, 0, half, 4, y, kind);
  L.ramp(-half, 4, half, 4 + run, y, 0, kind);
  rails(L, half, 0, 4, y, y);
  rails(L, half, 4, 4 + run, y, 0);
  L.wall([[-half, 4 + run * 0.6], [-half, 4 + run]], [y * 0.4, 0], [0, 0]);
  L.wall([[half, 4 + run * 0.6], [half, 4 + run]], [y * 0.4, 0], [0, 0]);
  L.to(0, 4, 14, { hw: 3.5, up: y }).to(0, 4 + run, 14, { up: 0 }).to(0, len - 2, 14, { hw: wide(L, 4.2) });
  return L.exit(0, len);
}

/** Down most of the way, and the rest through the air. In a hall: on to its floor. */
function drop(L: Lay, indoors: boolean): boolean {
  const y = L.cur.up;
  const half = 4.1;
  const lip = L.n(2.1, 2.9);
  const run = (y - lip) / 0.13;
  const kind: FloorKind = pick(['slab', 'plate'], L.r());
  const land = 38;
  const [a, b] = [6, 6 + run + 9];
  const len = b + land;
  const side = L.n(3, 7);
  const h = y + 6;
  if (!L.claim(-half - side, 0, half + side, len, -0.6, indoors ? h + 4 : y + 5)) return false;
  let id = -1;
  let hall: On<SiteBuilding> | null = null;
  if (indoors) {
    hall = L.hall(-half - side, 0, half + side, len, h);
    id = hall.id;
    L.call('hall', 'INTO HALL, DROP TO FLOOR BELOW', 16, len);
  } else L.pad(-half - side, 0, half + side, len, yard(L));
  L.deck(-half, 0, half, a, y, kind, id);
  L.ramp(-half, a, half, a + run, y, lip, kind, id);
  L.deck(-half, a + run, half, b, lip, kind, id);
  if (hall) {
    L.into(hall, -half, 0, half, a, y, y, kind);
    L.into(hall, -half, a, half, a + run, y, lip);
    L.into(hall, -half, a + run, half, b, lip, lip, kind);
  }
  rails(L, half, 0, a, y, y);
  rails(L, half, a, a + run, y, lip);
  rails(L, half, a + run, b - 0.8, lip, lip);
  for (const s of [-1, 1]) L.wall([[s * half, a + run], [s * half, b]], [lip, lip], [0, 0]);
  L.wall([[-half, b], [half, b]], [lip, lip], [0, 0]);
  L.to(0, a, 14, { hw: 3.5, up: y }).to(0, a + run, 14, { up: lip });
  jump(L, 0, b, lip, indoors ? 'DROP TO FLOOR BELOW' : 'JUMP DOWN', 34);
  L.to(0, len - 3, 14, { up: 0, hw: wide(L, 4.2) });
  return L.exit(0, len);
}

/** Over a gap where a bridge has lost its middle. Too slow: down on the yard, and on beside the ramp. */
function gapBridge(L: Lay): boolean {
  const y = L.cur.up;
  if (y > 6.5) return false;
  const half = 4.4;
  const gap = L.n(4.5, 6);
  const low = y - 1.3;
  const run = low / 0.13;
  const a = L.n(20, 30);
  const len = a + gap + 16 + run + 10;
  const side = 11;
  if (!L.claim(-half - 1.5, 0, half + side, len, -0.6, y + 6)) return false;
  L.pad(-half - 1.5, 0, half + side, len, yard(L));
  const kind: FloorKind = 'slab';
  L.deck(-half, 0, half, a, y, kind);
  L.deck(-half, a + gap, half, a + gap + 16, low, kind);
  L.ramp(-half, a + gap + 16, half, a + gap + 16 + run, low, 0, kind);
  rails(L, half, 0, a - 0.5, y, y);
  rails(L, half, a + gap + 1, a + gap + 16, low, low);
  rails(L, half, a + gap + 16, a + gap + 16 + run, low, 0);
  L.to(0, a - 0.6, 14, { hw: 3.6, up: y });
  L.calls.push({ at: L.pts.length - 1, before: 30, kind: 'jump', text: 'JUMP OVER GAP, FLAT OUT', length: 24 });
  L.jumps.push(L.pts.length - 1);
  L.to(0, a + gap + 0.6, 14, { up: low }).to(0, a + gap + 16, 14, { up: low }).to(0, a + gap + 16 + run, 14, { up: 0 }).to(0, len - 2, 14, { hw: 4.4 });
  // (The second half stands on posts: whoever fell drives out to the side and along it. Nothing else is put there.)
  for (let v = a; v < len; v += 12) L.drops.push(L.rect(-half - 1.5, v, half + side, v + 14));
  return L.exit(0, len);
}

/** Down a cutting, along under the ground, and up again: open with a bridge across, or a passage under whatever stands there. */
function under(L: Lay, how: 'cutting' | 'basement' | 'tunnel'): boolean {
  const H = how === 'cutting' ? L.n(3.6, 4.4) : 5;
  const run = H / 0.135;
  const flat = how === 'cutting' ? L.n(12, 24) : how === 'basement' ? L.n(40, 66) : L.n(44, 90);
  const half = LANE;
  /** Level ground before the ramp: room for rails that lead a car on it. */
  const v0 = 9;
  const len = v0 + run + flat + run + 4;
  const rim = 4.6;
  const lane = LANE;
  const [v1, v2] = [v0 + run, v0 + run + flat];
  const kind = yard(L);
  if (!L.claim(-lane - rim, 0, lane + rim, v1, -H - 0.6, 5.2) || !L.claim(-lane - rim, v2, lane + rim, len, -H - 0.6, 5.2)) return false;
  const deep: FloorKind = how === 'cutting' ? kind : pick(['slab', 'broken', 'slab', 'cinder'], L.r());
  const W = how === 'basement' ? L.n(24, 38) : lane + rim;
  const h = L.n(8, 12);
  if (how === 'basement' && !L.claim(-W / 2, v1, W / 2, v2, -H - 0.6, h + 4)) return false;
  if (how === 'cutting' && !L.claim(-lane - rim, v1, lane + rim, v2, -H - 0.6, 5.2)) return false;
  // (Under others' ground it needs only what is below: their floors are its roof.)
  if (how === 'tunnel' && !L.claim(-lane - rim, v1, lane + rim, v2, -H - 0.6, -0.62)) return false;
  const text = how === 'cutting' ? 'DOWN INTO CUTTING' : how === 'basement' ? 'DOWN INTO BASEMENT' : 'DOWN INTO TUNNEL';
  L.pad(-lane - rim, 0, lane + rim, len, kind, { closed: true, bare: true });
  const p = L.on;
  if (how !== 'cutting') {
    // The pad is only as long as the ramps: what lies between belongs to others.
    const q = L.pads[p];
    Object.assign(q, L.rect(-lane - rim, 0, lane + rim, v1));
    L.pads.push({ ...q, ...L.rect(-lane - rim, v2, lane + rim, len) });
  }
  const sides = (a: number, b: number) => {
    for (const s of [-1, 1]) L.floorAt(L.rect(s * lane, a, s * (lane + rim), b), 0, kind, -1, 0);
  };
  L.floorAt(L.rect(-lane, 0, lane, v0), 0, kind, -1, 0);
  L.floorAt(L.rect(-lane, len - 4, lane, len), 0, kind, -1, 0);
  sides(0, v1);
  sides(v2, len);
  L.call('ramp', text, 14, len);
  L.ramp(-lane, v0, lane, v1, 0, -H, deep);
  L.ramp(-lane, v2, lane, len - 4, -H, 0, deep);
  let inside = -1;
  if (how === 'basement') {
    const b = L.building(-W / 2, v1, W / 2, v2, h, { basement: H, plain: true, storeys: L.r() < 0.5 ? 1 : 2 });
    L.floorAt(L.rect(-W / 2, v1, W / 2, v2), 0, 'slab', b.id, 0);
    L.pads.push({ ...L.pads[p], ...L.rect(-W / 2, v1, W / 2, v2), inside: b.id, closed: true });
    inside = b.id;
    b.floors = [{ y: 0, kind: 'slab' }, { y: -H, kind: deep }];
    b.p = p;
  } else if (how === 'tunnel') {
    inside = -2;
    // The ground over it, a little under whatever floor others lay there.
    const q = L.rect(-lane - rim, v1, lane + rim, v2);
    L.floorAt(q, -0.07, 'dirt', -1, 0);
    L.pads.push({ ...L.pads[p], ...q });
  } else sides(v1, v2);
  L.on = p;
  // (A basement is as wide as its house: its own walls hold the ground back.)
  const deepW = how === 'basement' ? W / 2 : half;
  L.floorAt(L.rect(-deepW, v1, deepW, v2), -H, deep, inside === -2 ? -1 : inside, -1);
  // Its walls, from the floor up to the ground and a rail on top where it is open: right on the edge. (Any shelf between them,
  // and a car along the side rides up on it with two wheels while the ramp goes down under the others.)
  const edge = lane - 0.14;
  const w = how === 'cutting' ? H : H - 0.3;
  for (const s of [-1, 1]) {
    L.wall(EASE.map(([t]) => [s * lane, v0 + run * t]).filter((_, i) => i === 0 || i === EASE.length - 1) as [number, number][], [0, 0], [0, -H]);
    L.wall([[s * lane, v2], [s * lane, len - 4]], [0, 0], [-H, 0]);
    if (how !== 'basement') L.wall([[s * half, v1], [s * half, v2]], [-H + w, -H + w], [-H, -H]);
    const top: [number, number][][] = how === 'cutting' ? [[[s * edge, v0 - 1], [s * edge, len - 3]]] : [[[s * edge, v0 - 1], [s * edge, v1 - 0.2]], [[s * edge, v2 + 0.2], [s * edge, len - 3]]];
    for (const q of top) L.line('rail', q);
    // Nobody gets in behind the rail, to end up over the tunnel's mouth.
    L.line('rail', [[s * edge, v0 - 1], [s * (lane + rim - 0.1), 0.4]]);
    L.line('rail', [[s * edge, len - 3], [s * (lane + rim - 0.1), len - 0.4]]);
    // Down there the walls lead to the way out, not to the corner beside it.
    if (how === 'basement') for (const [v, w] of [[v1, 1], [v2, -1]]) L.line('rail', [[s * (lane + 0.1), v + w * 0.3], [s * (W / 2 - 0.3), v + w * Math.min(13, W / 2 - lane + 2)]], -H);
  }
  if (how === 'cutting') L.prop('bridge', 0, (v1 + v2) / 2, 2 * lane + 7, L.n(5, 8), 0.5, { y: 0.35 });
  else for (const v of [v1, v2]) L.line('concrete', [[-lane, v + (v === v1 ? -0.2 : 0.2)], [lane, v + (v === v1 ? -0.2 : 0.2)]], 0.0);
  L.to(0, v0, 16, { hw: 3.7, up: 0 }).to(0, v1, 16, { up: -H });
  if (how === 'basement') {
    // Between the piers that carry the floor above.
    const n = Math.max(2, Math.round(flat / 20));
    let s = L.r() < 0.5 ? 1 : -1;
    for (let i = 0; i < n; i++, s = -s) {
      const v = v1 + (flat * (i + 0.5)) / n;
      L.to(s * 2.4, v - 2, 18, { hw: 3 }).to(s * 2.4, v + 2, 18);
      L.prop('column', -s * 2.2, v, 0.9, 0.9, H - 0.4, { y: -H });
    }
  }
  L.to(0, v2, 16, { hw: 3.7, up: -H }).to(0, len - 4, 16, { up: 0 });
  return L.exit(0, len);
}

// ---------------------------------------------------------------- quarries
/** Down (or up) a bench road cut in the side of the pit, with a square turn at its end. */
function bench(L: Lay, down: boolean): boolean {
  if (down ? L.depth < -11 : L.depth > -2) return false;
  const dy = down ? -L.n(4.5, 6.5) : Math.min(6.5, Math.max(-L.depth > 9 ? 4.5 : -L.depth, 3));
  const hw = 5;
  const half = hw + 2.2;
  const len = Math.abs(dy) / 0.095;
  const r = L.n(15, 20);
  const turn = L.r() < 0.75;
  const U = r + 8;
  const V = len + r + 7;
  if (!L.claim(-half, 0, half, len, -16, 10, true)) return false;
  if (turn && !L.claim(-half, len, U, V + half, -16, 10, true)) return false;
  const kind = yard(L);
  L.call('ramp', down ? 'DOWN INTO PIT' : 'UP OUT OF PIT', 14, len);
  L.slope(-half, 0, half, len, kind, dy, 11);
  L.to(0, 3, 16, { hw });
  if (!turn) {
    L.to(0, len - 1, 16);
    return L.exit(0, len);
  }
  L.pad(-half, len, U, V + half, kind, { rim: 11 });
  L.to(0, V, r);
  const c = hw + 1.6 + (r - hw - 1.6) * 0.3;
  if (U - c > 7) L.prop('heap', c + 5, V - c - 5, 8, 8, 3);
  return L.exit(U, V, 90);
}

/** A wide slide over the floor of the pit. */
function pitFloor(L: Lay): boolean {
  if (L.depth > -4) return false;
  const r = L.n(22, 32);
  const hw = 7;
  const out = hw + L.n(4, 9);
  const back = L.r() < 0.45;
  const [U, V] = [back ? 2 * r : r + L.n(12, 24), r + L.n(12, 24)];
  if (!L.claim(-out, 0, U + (back ? out : 0), V + out, -16, 10, true)) return false;
  L.pad(-out, 0, U + (back ? out : 0), V + out, pick(['gravel', 'sand', 'dirt', 'gravel'], L.r()), { rim: 11 });
  L.to(0, 4, 16, { hw });
  const g = hw + 2;
  if (back) {
    L.to(0, V, r).to(2 * r, V, r).to(2 * r, 4, 16);
    fill(L, g + 1, 3, 2 * r - g - 1, V - r + (r - g) * 0.4, 'heap');
    return L.exit(2 * r, 0, 180);
  }
  L.to(0, V, r);
  const c = g + (r - g) * 0.3;
  fill(L, c + 1, 3, U - 3, V - c - 1, 'heap');
  return L.exit(U, V, 90);
}

// ---------------------------------------------------------------- the list
export const SPACES: Record<string, Space> = {
  courtyard: { from: 'ground', len: 50, pace: 0.4, put: (L) => corner(L, { r: [12, 17], hw: 4.8, out: 3 }) },
  slideYard: { from: 'ground', len: 75, pace: 0.7, put: (L) => corner(L, { r: [22, 31], hw: 6.6, out: 5 }) },
  sweeper: { from: 'ground', len: 105, pace: 1, put: (L) => corner(L, { r: [40, 56], hw: 6, out: 4 }) },
  sway: { from: 'ground', len: 110, pace: 1, put: sway },
  kicker: { from: 'ground', len: 90, pace: 0.9, levels: 'over', put: kicker },
  slalom: { from: 'ground', len: 85, pace: 0.5, put: (L) => slalom(L) },
  alley: { from: 'ground', len: 55, pace: 0.7, put: (L) => alley(L, false) },
  alleyCorner: { from: 'ground', len: 62, pace: 0.2, put: (L) => alley(L, true) },
  archway: { from: 'ground', len: 38, pace: 0.6, put: archway },
  hairpin: { from: 'ground', len: 105, pace: 0.3, put: (L) => hairpin(L) },
  siloRing: { from: 'ground', len: 85, pace: 0.4, put: (L) => hairpin(L, pick(['tank', 'holder', 'silos'], L.r()), true) },
  zed: { from: 'ground', len: 75, pace: 0.3, put: (L) => zed(L) },
  containers: { from: 'ground', len: 75, pace: 0.4, put: (L) => (L.r() < 0.5 ? zed(L, 'containers') : slalom(L, 'containers')) },
  weighbridge: { from: 'ground', len: 54, pace: 0.6, put: weighbridge },
  grade: { from: 'ground', len: 68, pace: 0.8, put: grade },
  crest: { from: 'ground', len: 68, pace: 0.9, levels: 'over', put: crest },
  basin: { from: 'ground', len: 80, pace: 0.5, put: basin },
  wagons: { from: 'ground', len: 82, pace: 0.7, put: wagons },
  craneBay: { from: 'ground', len: 55, pace: 0.7, put: craneBay },
  dockRow: { from: 'ground', len: 70, pace: 0.9, put: dockRow },
  longHall: { from: 'ground', indoors: true, len: 80, pace: 0.9, put: longHall },
  columnHall: { from: 'ground', indoors: true, len: 65, pace: 0.4, put: columnHall },
  twoHalls: { from: 'ground', indoors: true, len: 76, pace: 0.6, put: twoHalls },
  turnHall: { from: 'ground', indoors: true, len: 60, pace: 0.4, put: (L) => turnHall(L) },
  collapsed: { from: 'ground', indoors: true, len: 60, pace: 0.3, put: (L) => turnHall(L, true) },
  racks: { from: 'ground', indoors: true, len: 110, pace: 0.1, put: racks },
  railShed: { from: 'ground', indoors: true, len: 66, pace: 0.8, put: railShed },
  paintLine: { from: 'ground', indoors: true, len: 62, pace: 0.5, put: paintLine },
  coolingHall: { from: 'ground', indoors: true, len: 62, pace: 0.6, put: coolingHall },
  dock: { from: 'ground', len: 72, pace: 0.8, levels: 'over', put: (L) => dock(L, false) },
  dockHall: { from: 'ground', indoors: true, len: 88, pace: 0.8, levels: 'over', put: (L) => dock(L, true) },
  mezzanine: { from: 'ground', indoors: true, len: 90, pace: 0.6, levels: 'over', put: mezzanine },
  cutting: { from: 'ground', len: 80, pace: 0.9, levels: 'under', put: (L) => under(L, 'cutting') },
  basement: { from: 'ground', indoors: true, len: 128, pace: 0.5, levels: 'under', put: (L) => under(L, 'basement') },
  tunnel: { from: 'ground', indoors: true, len: 140, pace: 0.9, levels: 'under', put: (L) => under(L, 'tunnel') },
  gallery: { from: 'ground', indoors: true, len: 280, pace: 0.6, levels: 'up', put: gallery },
  spiralUp: { from: 'ground', indoors: true, len: 120, pace: 0.4, levels: 'up', put: (L) => spiral(L, STOREY) },
  spiralOn: { from: 'up', indoors: true, len: 120, pace: 0.4, levels: 'up', put: (L) => L.cur.up < 7 && spiral(L, L.cur.up + STOREY) },
  parking: { from: 'ground', indoors: true, len: 200, pace: 0.2, levels: 'up', put: parking },
  bridge: { from: 'up', len: 40, pace: 0.5, put: bridge },
  roofDeck: { from: 'up', len: 50, pace: 0.4, put: roofDeck },
  loft: { from: 'up', indoors: true, len: 48, pace: 0.7, put: loft },
  rampDown: { from: 'up', len: 56, pace: 0.8, levels: 'down', put: rampDown },
  jumpDown: { from: 'up', len: 78, pace: 0.8, levels: 'down', put: (L) => drop(L, false) },
  hallDrop: { from: 'up', indoors: true, len: 78, pace: 0.7, levels: 'down', put: (L) => drop(L, true) },
  spiralDown: { from: 'up', indoors: true, len: 130, pace: 0.4, levels: 'down', put: (L) => spiral(L, 0) },
  gapBridge: { from: 'up', len: 90, pace: 0.9, levels: 'down', put: gapBridge },
  avenue: { from: 'ground', len: 215, pace: 1, fast: true, put: (L) => speedway(L, 'avenue') },
  stackLane: { from: 'ground', len: 215, pace: 1, fast: true, put: (L) => speedway(L, 'stacks') },
  benchRun: { from: 'ground', len: 215, pace: 1, fast: true, put: (L) => speedway(L, 'bench') },
  greatHall: { from: 'ground', indoors: true, len: 178, pace: 1, fast: true, put: greatHall },
  benchDown: { from: 'ground', len: 90, pace: 0.7, levels: 'down', put: (L) => bench(L, true) },
  benchUp: { from: 'ground', len: 90, pace: 0.7, levels: 'up', put: (L) => bench(L, false) },
  pitFloor: { from: 'ground', len: 100, pace: 0.8, put: pitFloor },
};
