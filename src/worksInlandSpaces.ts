// The spaces of the inland kinds of works (worksInland.ts): through the foot of
// a cooling tower, along a kiln and under it, round a turntable, through halls
// that have lost their roofs. Written like those in worksSpaces.ts: the way
// comes in at (0, 0) heading +v, u to the right, every turn to the right.

import type { FloorKind } from './siteTypes';
import { TOWER_LEGS } from './worksInlandShapes';
import { odds, pick } from './worksLay';
import type { Lay } from './worksLay';
import { STOREY, corner, fill, hairpin, jump, longHall, rails, slalom, wide, yard, zed } from './worksSpaces';
import type { Space } from './worksSpaces';

const R90 = Math.PI / 2;
/** `rot` for a thing whose front is to look `deg` to the right of the way in. */
const facing = (deg: number) => (-deg * Math.PI) / 180;

/** Bends the way over to `u` and on, without lifting: a long bow. */
const bowTo = (L: Lay, len: number, by: number, r = 420) => L.to(by, len * 0.36, r).to(by, len * 0.62, r);

/** Both sides of a long lane set with one thing after another; `put(s, v0, v1)` for each stretch. */
function rowOf(L: Lay, v0: number, v1: number, step: [number, number], gap: [number, number], put: (s: 1 | -1, a: number, b: number) => void): void {
  for (const s of [-1, 1] as const)
    for (let v = v0 + L.n(0, 3); v < v1 - step[0] * 0.6; ) {
      const e = Math.min(v1, v + L.n(...step));
      put(s, v, e);
      v = e + L.n(...gap);
    }
}

/** Trees standing about on a piece of ground. */
function trees(L: Lay, k: string, u0: number, v0: number, u1: number, v1: number, each: number, h: [number, number]): void {
  if (u1 < u0) [u0, u1] = [u1, u0];
  const n = Math.round(((u1 - u0) * (v1 - v0)) / each);
  for (let i = 0; i < n; i++) {
    const H = L.n(...h);
    L.good(k, L.n(u0 + 0.8, u1 - 0.8), L.n(v0 + 0.8, v1 - 0.8), H * 0.6, H, H * 0.6, L.r() * 6);
  }
}

/** A lawn on the ground just laid: a hand higher, with a kerb's worth to feel. */
function lawn(L: Lay, u0: number, v0: number, u1: number, v1: number): void {
  if (Math.abs(u1 - u0) < 1.5 || v1 - v0 < 1.5) return;
  L.floorAt(L.rect(Math.min(u0, u1), v0, Math.max(u0, u1), v1), 0.07, 'grass', -1, 0);
  // (Nothing is parked on it.)
  L.good('pool', (u0 + u1) / 2, (v0 + v1) / 2, Math.abs(u1 - u0), 0.1, v1 - v0, 0, 0, false);
}

/** Up over a heap and down its other side, with a view from the top. */
function crestOf(L: Lay, floor: FloorKind, ridge: string, text: string): boolean {
  const H = L.n(3, 4.6);
  const up = H * 8.2;
  const top = L.n(5, 11);
  const [half, side] = [6.4, 12];
  const [a, b, c, d] = [6, 6 + up, 6 + up + top, 6 + up + top + up * 0.9];
  const len = d + 10;
  if (!L.claim(-half - side, 0, half + side, len, -0.6, H + 5)) return false;
  L.pad(-half - side, 0, half + side, len, floor);
  L.ramp(-half, a, half, b, 0, H, floor);
  L.deck(-half, b, half, c, H, floor);
  L.ramp(-half, c, half, d, H, 0, floor);
  L.call('ramp', text, 16, up);
  L.to(0, a, 20, { hw: 5, up: 0 }).to(0, b, 20, { up: H }).to(0, c, 20, { up: H }).to(0, d, 20, { up: 0 });
  for (const s of [-1, 1]) {
    for (const [v0, v1, y0, y1] of [[a, b, 0, H], [b, c, H, H], [c, d, H, 0]]) L.wall([[s * half, v0], [s * half, v1]], [y0, y1], [0, 0], 'bank');
    const v0 = a + up * 0.4;
    L.good(ridge, s * (half + side / 2 + 0.3), (v0 + d - up * 0.25) / 2, side - 1, Math.min(H + 0.7, 5), d - up * 0.25 - v0);
    L.line('tires', [[s * (half - 0.4), b - 4], [s * (half - 0.4), c + 3]], [H * 0.97, H * 0.97]);
  }
  return L.exit(0, len);
}

/** Floors round a sunken basin (u0..u1, v0..v1) on a bare pad, water in it, its walls and a rail round it. */
function pool(L: Lay, p: number, u0: number, v0: number, u1: number, v1: number, bed: FloorKind = 'sand', deep = 1.1, railed: readonly number[] = [0, 1, 2, 3]): void {
  const f = L.deck(u0, v0, u1, v1, -deep, bed);
  f.p = p;
  const m = L.at((u0 + u1) / 2, (v0 + v1) / 2);
  // (Twice over: one alone is a puddle with dry edges.)
  for (const k of [1.5, 1.1]) f.films.push({ kind: 'water', x: m.x, z: m.z, r: (Math.hypot(u1 - u0, v1 - v0) / 2) * k, k: 1 });
  // (Not drawn: keeps goods out of the water.)
  L.good('pool', (u0 + u1) / 2, (v0 + v1) / 2, u1 - u0, 0.1, v1 - v0, 0, -deep, false);
  const ring: [number, number][] = [[u0, v0], [u0, v1], [u1, v1], [u1, v0], [u0, v0]];
  for (let i = 0; i < 4; i++) {
    L.wall([ring[i], ring[i + 1]], [0, 0], [-deep, -deep]);
    if (railed.includes(i)) L.line('rail', [ring[i], ring[i + 1]].map(([u, v]): [number, number] => [u + (u === u0 ? -0.3 : 0.3), v + (v === v0 ? -0.3 : 0.3)]));
  }
}

// ---------------------------------------------------------------- power station
/** In between the legs of a cooling tower, and out again across it or at its side. */
function towerFoot(L: Lay): boolean {
  const w = L.n(46, 54);
  const R = w / 2;
  const v = R + 7;
  const h = w * L.n(1.45, 1.6);
  const side = L.r() < 0.6;
  // (Openings lie 360/14 degrees apart; three of them make 77, and the rest of the square bend comes outside.)
  const step = 360 / TOWER_LEGS;
  const legs = side ? 3 : 0;
  const out = R + 3;
  const U = side ? R + 22 : out;
  const V = v + (side ? out + 4 : R + 7);
  if (!L.claim(-out, 0, out, V, -0.6, h) || (side && !L.claim(out, v - 14, U, V, -0.6, 8))) return false;
  L.pad(-out, 0, out, V, 'slab');
  const on = L.on;
  if (side) L.pad(out, v - 14, U, V, 'slab');
  L.on = on;
  const b = (((-7 - (side ? L.s : 0) * legs) % TOWER_LEGS) + TOWER_LEGS) % TOWER_LEGS;
  L.good('opentower', 0, v, w, h, w, L.s * (Math.PI - Math.PI / TOWER_LEGS), 0);
  // (Its seed says which openings are kept free: in, out.)
  L.goods[L.goods.length - 1].seed = b * 100;
  L.call('hall', side ? 'THROUGH COOLING TOWER, OUT AT SIDE' : 'THROUGH COOLING TOWER', 18, w);
  L.to(0, 3, 16, { hw: 4.2 }).to(0, 7, 16, { hw: 3.5 });
  const m = L.at(0, v);
  L.floors.find((f) => f.p === on)!.films.push({ kind: 'water', x: m.x + 5, z: m.z, r: 7, k: 0.8 }, { kind: 'water', x: m.x - 7, z: m.z + 4, r: 5, k: 0.6 });
  if (!side) {
    L.to(0, V - 6, 16).to(0, V - 2, 16, { hw: 4.2 });
    return L.exit(0, V);
  }
  const a = (legs * step * Math.PI) / 180;
  const at = (d: number): [number, number] => [Math.sin(a) * d, v + Math.cos(a) * d];
  L.to(0, v, 21);
  const e = at(R + 5);
  L.to(...e, 30, { hw: 4 });
  return L.exit(U, e[1], 90);
}

/** A wide bend round a cooling tower. */
function towerRound(L: Lay): boolean {
  const hw = wide(L, 5.6);
  const r = L.n(27, 32);
  const T = r - hw - 3.2;
  const out = hw + 3.5;
  const half = L.r() < 0.45;
  const V = r + 7;
  const [U, top] = [half ? 2 * r + out : r + T + 6, V + out];
  if (!L.claim(-out, 0, U, top, -0.6, 62)) return false;
  L.pad(-out, 0, U, top, pick(['slab', 'gravel', 'slab'], L.r()));
  L.to(0, 3, 16, { hw }).to(0, V, r);
  L.good('coolingtower', r, V - r + 0.5, T * 2, T * L.n(2.9, 3.3), T * 2);
  if (half) {
    L.to(2 * r, V, r).to(2 * r, 3, 16);
    return L.exit(2 * r, 0, 180);
  }
  return L.exit(U, V, 90);
}

/** Between the heaps of the coal yard, over from one lane to the next, the belts passing above. */
function coalYard(L: Lay): boolean {
  const hw = wide(L, 5);
  const [B, D] = [L.n(14, 18), L.n(9, 13)];
  const over = B + hw * 2 + 3;
  const len = L.n(116, 146);
  const u0 = -hw - 1.6 - D;
  const u1 = over + hw + 1.6 + D;
  const H = 9.4;
  if (!L.claim(u0, 0, u1, len, -0.6, H + 5)) return false;
  L.pad(u0, 0, u1, len, 'coal');
  const m = len * L.n(0.46, 0.54);
  L.call('narrows', 'COAL YARD, BETWEEN HEAPS', 14, 40);
  L.to(0, 4, 30, { hw }).to(0, m - over * 0.62, 34).to(over, m + over * 0.62, 34).to(over, len - 5, 30);
  const h = () => L.n(4.4, 6);
  // (Each heap ends where the way crosses over.)
  const [a, b] = [m - over * 0.62 - 7, m + over * 0.62 + 7];
  L.good('coalridge', u0 + D / 2, (2 + m) / 2, D, h(), m - 2);
  L.good('coalridge', u1 - D / 2, (m + len - 2) / 2, D, h(), len - 2 - m);
  L.good('coalridge', over / 2, (3 + a + 4) / 2, B, h(), a + 1);
  L.good('coalridge', over / 2, (b - 4 + len - 3) / 2, B, h(), len - b + 1);
  if (b < len - 30) L.good('coalridge', u0 + D, (b + len) / 2, D * 1.8, h(), len - b - 6);
  for (const v of [L.n(22, 34), len - L.n(22, 34)]) L.good('beltbridge', (u0 + u1) / 2, v, u1 - u0 - 1, H, 3);
  return L.exit(over, len);
}

/** Up on to the gallery beside the turbines, along it, and down to their floor. */
function turbineHall(L: Lay): boolean {
  const drop = L.r() < 0.6;
  const H = drop ? L.n(3, 3.5) : 4.7;
  const run = H / 0.13;
  const flat = L.n(44, 64);
  const half = 4.3;
  const a = half + 1.4;
  const W = a + half + L.n(16, 20);
  const D = 7 + run + flat + (drop ? 40 : run + 8);
  const h = L.n(14.5, 17);
  if (!L.claim(-a, 0, W - a, D, -0.6, h + 5)) return false;
  const b = L.hall(-a, 0, W - a, D, h, { type: 'turbine', working: true, roof: 'monitor', look: pick(['concrete', 'brick', 'steel'], L.r()) }, 'polished');
  const top = 7 + run;
  L.call('hall', drop ? 'INTO TURBINE HALL, UP AND DROP' : 'INTO TURBINE HALL, UP TO GALLERY', 18, D);
  L.ramp(-half, 7, half, top, 0, H, 'plate', b.id);
  L.into(b, -half, 7, half, top, 0, H);
  rails(L, half, 7, top, 0, H);
  L.deck(-half, top, half, top + flat, H, 'grating', b.id);
  L.into(b, -half, top, half, top + flat, H, H, 'grating');
  rails(L, half, top, top + flat - (drop ? 0.8 : 0), H, H);
  L.to(0, 7, 14, { hw: 3.6, up: 0 }).to(0, top, 14, { up: H });
  // The sets stand in a row below it, as long as the hall.
  const c = (half + W - a) / 2 + 1;
  for (let v = 12; v < D - 14; v += 19) L.good('turbine', c, v + 5, 5.2, 4.6, 15, 0);
  if (drop) {
    jump(L, 0, top + flat, H, 'DROP TO FLOOR', 36);
    L.to(0, D - 3, 14, { up: 0, hw: 4 });
  } else {
    L.ramp(-half, top + flat, half, top + flat + run, H, 0, 'plate', b.id);
    L.into(b, -half, top + flat, half, top + flat + run, H, 0);
    rails(L, half, top + flat, top + flat + run, H, 0);
    L.to(0, top + flat, 14, { up: H }).to(0, top + flat + run, 14, { up: 0 });
  }
  return L.exit(0, D);
}

/** On a dam between the ash basins, and square round the end of one. */
function dikes(L: Lay): boolean {
  const hw = wide(L, 4.2);
  const g = hw + 1.5;
  const [A, B] = [L.n(20, 32), L.n(34, 50)];
  const V = L.n(56, 78);
  const out = g + 3.5;
  if (!L.claim(-g - A - 3, 0, g + B, V + out, -2.5)) return false;
  const kind: FloorKind = pick(['cinder', 'gravel'], L.r());
  const p = L.pad(-g - A - 3, 0, g + B, V + out, kind, { bare: true });
  const r = L.n(14, 17);
  // (The bend takes the inside of its corner.)
  const c = g + (r - g) * 0.3;
  const [v0, v1] = [6, V - c];
  const [l0, l1, r0, r1] = [-g - A, -g, c, g + B - 4];
  const F = (a: number, b: number, c: number, d: number) => L.floorAt(L.rect(a, b, c, d), 0, kind, -1, 0);
  F(l0 - 3, 0, r1 + 4, v0);
  F(l0 - 3, v0, l0, v1);
  F(l1, v0, r0, v1);
  F(r1, v0, r1 + 4, v1);
  F(l0 - 3, v1, r1 + 4, V + out);
  const ash = () => (L.r() < 0.5 ? 'cinder' : 'sand') as FloorKind;
  pool(L, p, l0, v0, l1, v1, ash());
  pool(L, p, r0, v0, r1, v1, ash());
  L.call('narrows', 'DAM BETWEEN BASINS', 14, 50);
  const s = L.n(0.6, 1.2);
  L.to(0, 3, 16, { hw }).to(s, V * 0.35, 60).to(0, V, r);
  return L.exit(g + B, V, 90);
}

/** Flat out under the portals of the switchyard. */
function portalRun(L: Lay): boolean {
  const hw = wide(L, 5.6);
  const len = L.n(196, 262);
  const half = hw + 2.6;
  const D = L.n(12, 15);
  if (!L.claim(-half - D, 0, half + D, len, -0.6, 16)) return false;
  L.pad(-half - D, 0, half + D, len, pick(['slab', 'tarmac', 'gravel'], L.r()));
  L.call('narrows', 'SWITCHYARD, FLAT OUT', 10, 60);
  L.to(0, 4, 60, { hw });
  bowTo(L, len, L.n(1.8, 2.6) * (L.r() < 0.5 ? 1 : -1));
  L.to(0, len - 5, 60);
  const gap = L.n(27, 34);
  const n = Math.floor((len - 20) / gap);
  for (let i = 0; i < n; i++) {
    const v = 12 + (i + 0.5) * gap;
    L.good('portal', 0, v, half * 2 + 3.6, 11.5, gap);
    for (const s of [-1, 1]) {
      if (L.r() < 0.86) L.good('switchbay', s * (half + D * 0.55), v + gap / 2, D * 0.62, 4.6, gap - 8);
      else fill(L, s * (half + 2), v + 4, s * (half + D - 0.5), v + gap - 5, 'house');
    }
  }
  for (const s of [-1, 1]) L.line('rail', [[s * (half + 0.9), 3], [s * (half + 0.9), len - 3]]);
  return L.exit(0, len);
}

// ---------------------------------------------------------------- foundry
/** To and fro between furnaces and casting pits. */
function castHall(L: Lay): boolean {
  const r = 9.6;
  const pitch = L.n(19.5, 21.5);
  const W = L.n(37, 46);
  const a = 6.6;
  const n = 2 + (L.r() < 0.4 ? 1 : 0);
  const D = pitch * (n + 1) - 1;
  const h = L.n(13, 15);
  if (!L.claim(-a, 0, W - a, D, -0.6, h + 5)) return false;
  L.hall(-a, 0, W - a, D, h, { type: 'foundry', working: true, care: L.n(0.25, 0.4), dim: true, roof: 'monitor' }, pick(['sand', 'cinder', 'sand'], L.r()));
  L.call('hall', 'INTO FOUNDRY, ROUND FURNACES', 18, D);
  L.to(0, 2, 12, { hw: 3.8 });
  const [left, right] = [0, W - 2 * a];
  let on = left;
  const first = L.r() < 0.5 ? 0 : 1;
  for (let i = 0; i < n; i++) {
    const v = pitch * (i + 1);
    const to = on === left ? right : left;
    L.to(on, v - pitch / 2, r).to(to, v - pitch / 2, r);
    const [u0, u1] = to === right ? [-a + 1, right - 6.2] : [left + 6.2, W - a - 1];
    const m = (u0 + u1) / 2;
    // By turns a row of cupolas and a row of pits; the taps look at who comes.
    if ((i + first) % 2 === 0) L.good('shaftfurnace', m, v + 0.2, Math.min(20, u1 - u0 - 1), 11.4, 5.6, facing(180));
    else {
      const k = Math.floor((u1 - u0) / 8.6);
      for (let q = 0; q < k; q++) L.good('castpit', u0 + ((q + 0.5) * (u1 - u0)) / k, v, 7.2, 1, 7.2);
    }
    on = to;
  }
  L.to(on, D - 3, 12);
  return L.exit(on, D);
}

/** Flat out down a low dark hall, a trough of running iron beside the way. */
function runnerHall(L: Lay): boolean {
  const hw = wide(L, 5.2);
  const D = L.n(152, 196);
  const s = 1;
  const a = hw + 5;
  const W = a + hw + 12;
  const h = L.n(8.4, 9.6);
  if (!L.claim(-a, 0, W - a, D, -0.6, h + 4)) return false;
  L.hall(-a, 0, W - a, D, h, { type: 'foundry', working: true, care: L.n(0.25, 0.4), dim: true, roof: 'gable' }, pick(['cinder', 'slab', 'plate'], L.r()));
  L.call('hall', 'INTO CASTING HALL, FLAT OUT', 20, D);
  L.to(0, 3, 60, { hw });
  bowTo(L, D, -L.n(1.2, 1.9));
  L.to(0, D - 4, 60);
  const u = s * (hw + 3.2);
  for (let v = 12; v < D - 30; v += 46) {
    const e = Math.min(D - 10, v + 38);
    L.good('runner', u, (v + e) / 2, 2.4, 0.7, e - v);
    if (W - a - u > 6) stockRow(L, 'flasks', u + 3, v, W - a - 0.9, e - 2);
  }
  return L.exit(0, D);
}

/** Round two big pits in the sand. */
function pitHall(L: Lay): boolean {
  const hw = wide(L, 4.1);
  const P = L.n(10, 12);
  const off = P / 2 + hw + 1.5;
  const half = off + hw + 2;
  const D = P * 2 + L.n(46, 56);
  const h = L.n(11, 14);
  if (!L.claim(-half, 0, half, D, -0.6, h + 5)) return false;
  L.hall(-half, 0, half, D, h, { type: 'foundry', working: true, care: L.n(0.25, 0.4), dim: true }, 'sand');
  L.call('hall', 'INTO FOUNDRY, ROUND PITS', 18, D);
  const [v1, v2] = [D * 0.29, D * 0.71];
  const q = off * 0.52;
  L.to(0, 2, 16, { hw }).to(-q, v1 - 1, 17).to(-q, v1 + 3, 17).to(q, v2 - 3, 17).to(q, v2 + 1, 17).to(0, D - 3, 16);
  L.good('castpit', off - q + 0.4, v1, P, 1, P);
  L.good('castpit', -off + q - 0.4, v2, P, 1, P);
  L.good('slagpot', -half + 2.6, v2 - P, 3.4, 3.2, 4, 0.2);
  L.good('slagpot', half - 2.6, v1 + P, 3.4, 3.2, 4, -0.2);
  return L.exit(0, D);
}

/** Rows of one of the kind's own goods between two lines. */
function stockRow(L: Lay, k: string, u0: number, v0: number, u1: number, v1: number): void {
  if (u1 - u0 > 1.6 && v1 - v0 > 2) fill(L, u0, v0, u1, v1, k);
}

// ---------------------------------------------------------------- cement works
/** Along the kiln, under it where a pier is missing, and on along its other side. */
function kilnRun(L: Lay): boolean {
  const hw = wide(L, 4.8);
  const K = L.n(134, 160);
  const n = Math.max(2, Math.round(K / 17));
  const off = hw + 4.2;
  const lead = 16;
  const len = K + lead + 28;
  const half = hw + 3;
  const D = L.n(9, 13);
  if (!L.claim(-half - D, 0, off * 2 + half + D, len, -0.6, 17)) return false;
  L.pad(-half - D, 0, off * 2 + half + D, len, pick(['slab', 'slab', 'gravel'], L.r()));
  const miss = Math.floor(n * L.n(0.4, 0.62));
  const m = lead + ((miss + 0.5) / n) * K;
  L.good('kiln', off, lead + K / 2, KILN.w, KILN.h, K);
  const g = L.goods[L.goods.length - 1];
  g.seed = Math.floor(g.seed / 10) * 10 + miss;
  L.call('narrows', 'ALONG KILN, UNDER IT', 12, 60);
  // (Steep enough across that both piers stay clear.)
  const t = off * 1.9;
  L.to(0, 4, 40, { hw }).to(0, m - t, 72, { hw: 4.3 }).to(off * 2, m + t, 72).to(off * 2, len - 5, 40, { hw });
  rowOf(L, 3, len - 3, [16, 34], [2, 6], (s, a, b) => fill(L, s < 0 ? -half - 0.3 : off * 2 + half + 0.3, a, s < 0 ? -half - D + 0.5 : off * 2 + half + D - 0.5, b, L.r() < 0.4 ? 'bigsilo' : undefined));
  // What lies where the way does not go keeps it from cutting across.
  if (m - t - 20 > lead) fill(L, off * 2 - 2, 4, off * 2 + hw, m - t - 16, 'clinker');
  if (len - m - t - 20 > 12) fill(L, -hw, m + t + 16, 2, len - 4, 'clinker');
  return L.exit(off * 2, len);
}
const KILN = { w: 6, h: 9.2 };

/** Down between two rows of silos. */
function siloCanyon(L: Lay): boolean {
  const hw = wide(L, 4.4);
  const S = L.n(13, 16);
  const n = 4 + Math.floor(L.r() * 3);
  const len = n * (S + 1.4) + 8;
  const go = L.n(5, 8);
  const half = hw + 1.8;
  if (!L.claim(-half - S - 0.5, 0, go + half + S + 0.5, len, -0.6, 42)) return false;
  L.pad(-half - S - 0.5, 0, go + half + S + 0.5, len, 'slab');
  L.call('narrows', 'BETWEEN SILOS', 14, 40);
  L.to(0, 3, 24, { hw }).to(0, len * 0.36, 34).to(go, len * 0.62, 34).to(go, len - 4, 24);
  const h = L.n(26, 35);
  for (let i = 0; i < n; i++) {
    const v = 4 + (i + 0.5) * (S + 1.4);
    const at = (v0: number) => (v0 < len * 0.4 ? 0 : v0 > len * 0.58 ? go : (go * (v0 - len * 0.4)) / (len * 0.18));
    const [a, b] = [Math.min(at(v - S / 3), at(v + S / 3)), Math.max(at(v - S / 3), at(v + S / 3))];
    L.good('bigsilo', Math.max(a - half - S / 2, -half - S / 2), v, S, h, S);
    L.good('bigsilo', Math.min(b + half + S / 2, go + half + S / 2), v, S, h, S);
  }
  return L.exit(go, len);
}

/** Between the legs of the preheater tower: straight on, or square round under it. */
function towerGate(L: Lay): boolean {
  const turn = L.r() < 0.6;
  const w = turn ? 21 : L.n(15, 17);
  const v = L.n(16, 22) + w / 2;
  const out = w / 2 + 2;
  const U = turn ? out + L.n(8, 14) : out;
  const V = v + out + (turn ? 0 : L.n(8, 14));
  if (!L.claim(-out, 0, out, V, -0.6, 66) || (turn && !L.claim(out, v - out, U, V))) return false;
  L.pad(-out, 0, out, V, 'slab');
  const p = L.on;
  if (turn) L.pad(out, v - out, U, V, 'slab');
  L.on = p;
  L.good('preheat', 0, v, w, L.n(44, 56), w);
  L.call('hall', turn ? 'SQUARE RIGHT UNDER TOWER'.replace('RIGHT', L.s > 0 ? 'RIGHT' : 'LEFT') : 'UNDER TOWER', 18, w);
  L.to(0, 3, 16, { hw: wide(L, 4) });
  if (!turn) {
    L.to(0, V - 3, 16);
    return L.exit(0, V);
  }
  L.to(0, v, 10.5, { hw: 3.9 });
  return L.exit(U, v, 90);
}

/** Round the heap in the store. */
function clinkerStore(L: Lay): boolean {
  const hw = wide(L, 5);
  const r = L.n(18, 22);
  const out = hw + 3;
  const half = L.r() < 0.5;
  const V = r + L.n(8, 16);
  const [U, T] = [half ? 2 * r + out : r + L.n(12, 18), V + out];
  const h = L.n(12, 15);
  if (!L.claim(-out, 0, U, T, -0.6, h + 5)) return false;
  L.hall(-out, 0, U, T, h, { type: 'silos', roof: 'gable', look: pick(['concrete', 'steel'], L.r()) }, pick(['slab', 'gravel'], L.r()));
  L.call('hall', 'INTO CLINKER STORE, ROUND HEAP', 18, U);
  L.to(0, 2, 16, { hw }).to(0, V, r);
  const g = (r - hw - 1.8) * 1.36;
  const c = V - r;
  L.good('clinkerridge', r, (2 + c + g * 0.44) / 2, g, 6.4, Math.max(g * 0.9, c + g * 0.44 - 2));
  if (half) {
    L.to(2 * r, V, r).to(2 * r, 3, 16);
    return L.exit(2 * r, 0, 180);
  }
  return L.exit(U, V, 90);
}

// ---------------------------------------------------------------- mills
/** Between the looms and the columns of a weaving shed, aisle by aisle. */
function weaveShed(L: Lay): boolean {
  const S = L.n(11.5, 12.6);
  const cols = 3 + Math.floor(L.r() * 2);
  const rows = 5 + Math.floor(L.r() * 2);
  const [W, D] = [cols * S, rows * S];
  const from = Math.floor(L.r() * cols);
  const u0 = -(from + 0.5) * S;
  const h = L.n(7, 8.6);
  if (!L.claim(u0, 0, u0 + W, D, -0.6, h + 4)) return false;
  L.hall(u0, 0, u0 + W, D, h, { roof: 'saw', type: 'mill', working: true }, pick(['polished', 'slab'], L.r()));
  L.call('hall', 'INTO WEAVING SHED, BETWEEN COLUMNS', 16, D);
  L.to(0, 2, 12, { hw: 3.3 });
  let c = from;
  let way = c === 0 ? 1 : c === cols - 1 ? -1 : L.r() < 0.5 ? 1 : -1;
  const lane: [number, number][] = [[c, 0]];
  for (let j = 1; j + 1 < rows; j += 2) {
    if (c + way < 0 || c + way >= cols) way = -way;
    const v = (j + 0.5) * S;
    L.to((c - from) * S, v - S * 0.52, 12).to((c + way - from) * S, v + S * 0.52, 12);
    c += way;
    lane.push([c, v]);
    if (L.r() < 0.45) way = -way;
  }
  for (let i = 1; i < cols; i++) for (let j = 1; j < rows; j++) L.prop('column', u0 + i * S, j * S, 0.6, 0.6, h - 0.4);
  // Looms fill every bay the way does not use.
  const used = (q: number, v: number) => lane.some(([a, v0], i) => (a === q && v > v0 - S * 1.3 && v < (lane[i + 1]?.[1] ?? D) + S * 1.3));
  for (let q = 0; q < cols; q++)
    for (let j = 0; j < rows; j++) {
      const v = (j + 0.5) * S;
      if (used(q, v)) continue;
      for (const o of [-2.7, 0, 2.7]) L.good('loom', (q - from) * S, v + o, 6.6, 1.6, 1.7, 0);
    }
  const u = (c - from) * S;
  L.to(u, D - 3, 12);
  return L.exit(u, D);
}

/** Over the canal by a humpback bridge, and along its bank. */
function millCanal(L: Lay): boolean {
  const hw = wide(L, 4.2);
  const C = L.n(9, 12);
  const a = L.n(16, 24);
  const [v0, v1] = [a, a + C];
  const r = L.n(12, 15);
  const V = v1 + 9 + r;
  const out = hw + L.n(9, 15);
  const U = L.n(44, 62);
  const B = hw + 1.3;
  const H = 1.15;
  if (!L.claim(-out, 0, U, V + hw + 2.5, -2.6)) return false;
  const kind: FloorKind = 'cobbles';
  const p = L.pad(-out, 0, U, V + hw + 2.5, kind, { bare: true });
  L.floorAt(L.rect(-out, 0, U, v0), 0, kind, -1, 0);
  L.floorAt(L.rect(-out, v1, U, V + hw + 2.5), 0, kind, -1, 0);
  pool(L, p, -out, v0, U, v1, 'coal', 1.2, []);
  for (const v of [v0 - 0.4, v1 + 0.4]) {
    L.line('rail', [[-out + 0.3, v], [-B, v]]);
    L.line('rail', [[B, v], [U - 0.3, v]]);
  }
  L.on = p;
  L.ramp(-B, v0 - 8, B, v0, 0, H, kind);
  L.deck(-B, v0, B, v1, H, kind);
  L.ramp(-B, v1, B, v1 + 8, H, 0, kind);
  for (const s of [-1, 1]) {
    L.wall([[s * B, v0 - 8], [s * B, v0]], [0, H], [0, 0]);
    L.wall([[s * B, v1], [s * B, v1 + 8]], [H, 0], [0, 0]);
    L.line('concrete', [[s * (B - 0.25), v0 - 4], [s * (B - 0.25), v0], [s * (B - 0.25), v1], [s * (B - 0.25), v1 + 4]], [H * 0.5, H, H, H * 0.5]);
  }
  L.call('narrows', 'OVER CANAL', 14, C);
  L.to(0, 3, 14, { hw }).to(0, v0 - 8, 14, { hw: 3.7, up: 0 }).to(0, v0, 14, { up: H }).to(0, v1, 14, { up: H }).to(0, v1 + 8, 14, { up: 0 });
  L.to(0, V, r, { hw });
  if (v0 > 17) fill(L, B + 3, 1, U - 1, v0 - 5, 'house');
  return L.exit(U, V, 90);
}

/** Flat out down the street between the mills, their bridges overhead. */
function millStreet(L: Lay): boolean {
  const hw = wide(L, 5.2);
  const len = L.n(176, 236);
  const half = hw + 2.6;
  const D = L.n(14, 20);
  if (!L.claim(-half - D, 0, half + D, len, -0.6, 24)) return false;
  L.pad(-half, 0, half, len, pick(['cobbles', 'cobbles', 'slab'], L.r()));
  L.call('narrows', 'MILL STREET, FLAT OUT', 10, 60);
  L.to(0, 4, 60, { hw });
  bowTo(L, len, L.n(1.4, 2.1) * (L.r() < 0.5 ? 1 : -1));
  L.to(0, len - 5, 60);
  const look = pick(['brick', 'brick', 'concrete'] as const, L.r());
  const tall: number[][] = [];
  for (const s of [-1, 1]) {
    let at = 1;
    while (at < len - 14) {
      let e = Math.min(len - 1, at + L.n(34, 62));
      if (len - 1 - e < 18) e = len - 1;
      const h = L.n(13, 19);
      L.building(s * half, at + 0.1, s * (half + D), e - 0.1, h, { plain: true, look, type: 'mill', storeys: Math.round(h / 4), roof: pick(['gable', 'flat', 'gable'], L.r()) });
      tall.push([s, at, e]);
      at = e;
    }
  }
  for (let v = L.n(26, 40); v < len - 18; v += L.n(38, 62)) L.good('skybridge', 0, v, half * 2 + 0.1, 3, 3, 0, L.n(5.9, 8.4), false);
  for (let v = 14, k = 0; v < len - 10; v += 34, k++) L.good('mast', (k % 2 ? 1 : -1) * (half - 0.8), v, 0.5, 9, 0.5, k % 2 ? R90 : -R90);
  return L.exit(0, len);
}

/** Round the mill pond, trees on its bank. */
function millPond(L: Lay): boolean {
  const hw = wide(L, 4.6);
  const out = hw + 6;
  const r = L.n(16, 21);
  const [U, V] = [L.n(40, 56), L.n(38, 54)];
  if (!L.claim(-out, 0, U, V + out, -2.6)) return false;
  const kind: FloorKind = pick(['cobbles', 'dirt', 'gravel'], L.r());
  const p = L.pad(-out, 0, U, V + out, kind, { bare: true });
  const g = hw + 1.6 + (r - hw - 1.6) * 0.3;
  const [u0, v0, u1, v1] = [g, 6, U - 5, V - g];
  for (const q of [[-out, 0, U, v0], [-out, v1, U, V + out], [-out, v0, u0, v1], [u1, v0, U, v1]]) L.floorAt(L.rect(q[0], q[1], q[2], q[3]), 0, kind, -1, 0);
  pool(L, p, u0, v0, u1, v1, 'coal', 0.95);
  L.on = p;
  L.to(0, 3, 14, { hw }).to(0, V, r);
  trees(L, 'parktree', -out + 0.6, 4, -hw - 2, V, 60, [6, 9]);
  trees(L, 'parktree', 4, V + hw + 2, U - 4, V + out - 0.6, 60, [6, 9]);
  return L.exit(U, V, 90);
}

// ---------------------------------------------------------------- sawmill
/** Flat out between walls of round timber. */
function logLane(L: Lay): boolean {
  const hw = wide(L, 5.4);
  const len = L.n(184, 246);
  const half = hw + 1.7;
  const D = L.n(8, 14);
  if (!L.claim(-half - D, 0, half + D, len, -0.6, 9)) return false;
  L.pad(-half - D, 0, half + D, len, pick(['dirt', 'gravel', 'dirt'], L.r()));
  L.call('narrows', 'TIMBER LANE, FLAT OUT', 10, 60);
  L.to(0, 4, 60, { hw });
  bowTo(L, len, L.n(2, 3) * (L.r() < 0.5 ? 1 : -1));
  L.to(0, len - 5, 60);
  rowOf(L, 3, len - 3, [13, 26], [1.6, 7], (s, a, b) => {
    const w = 5.6;
    L.good('logwall', s * (half + 1.2 + w / 2), (a + b) / 2, w, L.n(3.8, 5.6), b - a);
    if (D > 11) trees(L, 'spruce', s * (half + w + 2.2), a, s * (half + D), b, 26, [9, 14]);
  });
  return L.exit(0, len);
}

/** Through an open barn, between boards drying under its roof. */
function poleBarn(L: Lay): boolean {
  const hw = wide(L, 4.2);
  const W = L.n(23, 28);
  const D = L.n(52, 76);
  const v0 = 9;
  const len = D + v0 * 2;
  const h = L.n(7, 8.4);
  const half = W / 2 + 3;
  if (!L.claim(-half, 0, half, len, -0.6, h + W * 0.22 + 1)) return false;
  L.pad(-half, 0, half, len, pick(['sand', 'dirt', 'broken'], L.r()));
  L.good('polebarn', 0, len / 2, W, h, D);
  L.call('hall', 'THROUGH TIMBER BARN', 16, D);
  const off = W / 2 - hw - 2.4;
  let s = L.r() < 0.5 ? 1 : -1;
  const n = D > 64 ? 3 : 2;
  L.to(0, 3, 16, { hw });
  for (let i = 0; i < n; i++, s = -s) {
    const v = v0 + (D * (i + 0.5)) / n;
    L.to(-s * off * 0.62, v - 3.5, 20).to(-s * off * 0.62, v + 3.5, 20);
    const e = -s * off * 0.62 + s * (hw + 1.2);
    stockRow(L, 'planks', Math.min(e, s * (W / 2 - 1.6)), v - 5.5, Math.max(e, s * (W / 2 - 1.6)), v + 5.5);
  }
  L.to(0, len - 3, 16);
  return L.exit(0, len);
}

/** Round the pond the logs float in. */
function logPond(L: Lay): boolean {
  const hw = wide(L, 4.8);
  const out = hw + 7;
  const r = L.n(18, 24);
  const [U, V] = [L.n(44, 62), L.n(42, 58)];
  if (!L.claim(-out, 0, U, V + out, -2.6)) return false;
  const p = L.pad(-out, 0, U, V + out, 'dirt', { bare: true });
  const g = hw + 1.6 + (r - hw - 1.6) * 0.3;
  const [u0, v0, u1, v1] = [g, 6, U - 5, V - g];
  for (const q of [[-out, 0, U, v0], [-out, v1, U, V + out], [-out, v0, u0, v1], [u1, v0, U, v1]]) L.floorAt(L.rect(q[0], q[1], q[2], q[3]), 0, 'dirt', -1, 0);
  pool(L, p, u0, v0, u1, v1, 'coal', 0.95);
  L.on = p;
  L.good('lograft', (u0 + u1) / 2, (v0 + v1) / 2, u1 - u0 - 3, 0.4, v1 - v0 - 3, 0, -0.8, false);
  L.to(0, 3, 14, { hw }).to(0, V, r);
  trees(L, 'spruce', -out + 0.4, 3, -hw - 2.2, V + 2, 34, [9, 15]);
  trees(L, 'spruce', 4, V + hw + 2.2, U - 3, V + out - 0.4, 34, [9, 15]);
  return L.exit(U, V, 90);
}

// ---------------------------------------------------------------- modern plant
/** Flat out between white halls and lawns. */
function boulevard(L: Lay): boolean {
  const hw = wide(L, 5.8);
  const len = L.n(206, 280);
  const half = hw + 1.4;
  const G = L.n(6, 8.5);
  const D = L.n(13, 18);
  const all = half + G + D;
  if (!L.claim(-all, 0, all, len, -0.6, 17)) return false;
  L.pad(-half - G, 0, half + G, len, 'tarmac');
  L.call('narrows', 'BOULEVARD, FLAT OUT', 10, 60);
  L.to(0, 4, 60, { hw });
  bowTo(L, len, L.n(1.8, 2.6) * (L.r() < 0.5 ? 1 : -1));
  L.to(0, len - 5, 60);
  for (const s of [-1, 1]) {
    let at = 1;
    while (at < len - 16) {
      let e = Math.min(len - 1, at + L.n(46, 88));
      if (len - 1 - e < 26) e = len - 1;
      L.building(s * (half + G), at + 1, s * all, e - 1, L.n(8, 13), { plain: true, look: 'modern', type: 'modern', roof: 'flat' });
      at = e;
    }
    // (In pieces, gaps for paths between them.)
    for (let v = 5; v < len - 14; v += 34) {
      const e = Math.min(len - 5, v + 30);
      lawn(L, s * (half + 0.5), v, s * (half + G - 0.3), e);
      L.good('hedge', s * (half + 1.7), (v + e) / 2, e - v - 3, 0.95, 1.1, R90);
      for (let q = v + 6; q < e - 2; q += 11) L.good('parktree', s * (half + G * 0.62), q, 3, L.n(5.5, 7.5), 3, L.r() * 6);
    }
  }
  for (let v = 16, k = 0; v < len - 10; v += 34, k++) L.good('mast', (k % 2 ? 1 : -1) * (half - 0.1), v, 0.5, 9, 0.5, k % 2 ? R90 : -R90);
  return L.exit(0, len);
}

/** Round the roundabout: on across, or most of the way round and off to the left. */
function roundabout(L: Lay): boolean {
  const hw = wide(L, 5.2);
  const I = L.n(9.5, 12);
  const R = I + hw + 1.6;
  const out = R + hw + 3.6;
  const c = out + 6;
  const on = L.r() < 0.45;
  const [u0, u1, V] = [on ? -out : -out - 8, out, c + out + (on ? 6 : 0)];
  if (!L.claim(u0, 0, u1, V)) return false;
  L.pad(u0, 0, u1, V, 'tarmac');
  L.good('roundisle', 0, c, I * 2, 8, I * 2);
  L.call('narrows', on ? 'ROUNDABOUT, STRAIGHT ON' : 'ROUNDABOUT, THREE QUARTERS ROUND', 18, R * 3);
  const q = R / Math.cos((20 * Math.PI) / 180);
  const at = (deg: number): [number, number] => [Math.sin((deg * Math.PI) / 180) * q, c - Math.cos((deg * Math.PI) / 180) * q];
  L.to(0, 2, 20, { hw }).to(1, c - R - 7, 18);
  const last = on ? 130 : 220;
  for (let a = 50; a <= last + 1; a += (last - 50) / Math.round((last - 50) / 40)) L.to(...at(a), R);
  // The corners are lawn.
  const g = out * 0.42;
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const [a, b] = [u < 0 ? u0 + 0.6 : u1 - 0.6 - g, v < 0 ? c - out + 0.6 : c + out - 0.6 - g];
    lawn(L, a, b, a + g, b + g);
    L.good('parktree', a + g / 2, b + g / 2, 3, L.n(5.5, 8), 3);
  }
  if (on) {
    L.to(1, c + R + 7, 18).to(0, V - 2, 20);
    return L.exit(0, V);
  }
  L.to(-R - 7, c + 1, 18);
  return L.exit(u0, c, -90);
}

/** A great bend round a park. */
function parkBend(L: Lay): boolean {
  const hw = wide(L, 6);
  const r = L.n(44, 60);
  const out = hw + 7;
  const [U, V] = [r + 8, r + 8];
  if (!L.claim(-out, 0, U, V + out, -0.6, 9)) return false;
  L.pad(-out, 0, U, V + out, 'tarmac');
  L.to(0, 3, 30, { hw }).to(0, V, r);
  // Lawns inside the bend, in steps that keep within the arc, and a strip along its outside.
  const g = hw + 1.4;
  const cu = r;
  const cv = V - r;
  const n = 5;
  let from = g;
  for (let i = 0; i < n; i++) {
    const to = g + ((U - 1 - g) * (i + 1)) / n;
    const x = Math.max(0, cu - from);
    const top = cv + Math.sqrt(Math.max(0, (r - g) ** 2 - x * x));
    if (top > 5) {
      lawn(L, from + (i ? 0 : 0.4), 1, to, top - 0.6);
      trees(L, 'parktree', from + 0.6, 2, to - 0.4, top - 2, 105, [5.5, 9]);
    }
    from = to;
  }
  lawn(L, -out + 0.4, 1, -hw - 1.6, V + out - 0.4);
  lawn(L, -hw - 1.6, V + hw + 1.6, U - 1, V + out - 0.4);
  for (let v = 8; v < V; v += 12) L.good('parktree', -out + 3, v, 3, L.n(5.5, 7.5), 3);
  for (let u = 6; u < U - 2; u += 12) L.good('parktree', u, V + out - 3, 3, L.n(5.5, 7.5), 3);
  return L.exit(U, V, 90);
}

// ---------------------------------------------------------------- ruin
/** Rubble, birches, weeds and water where a roof used to be. */
function overgrown(L: Lay, u0: number, v0: number, u1: number, v1: number, clear: (u: number, v: number) => number): void {
  const n = Math.round(((u1 - u0) * (v1 - v0)) / 46);
  for (let i = 0; i < n; i++) {
    const [u, v] = [L.n(u0 + 1.4, u1 - 1.4), L.n(v0 + 1, v1 - 1)];
    const d = clear(u, v);
    const q = L.r();
    if (d > 1.6 && q < 0.42) L.good('birchtree', u, v, 3, L.n(6, 11), 3, L.r() * 6);
    else if (d > 2.4 && q < 0.56) L.good('stump', u, v, 0.9, L.n(1.4, 3.4), 0.9);
    else if (d > 3.4 && q < 0.66) L.prop('heap', u, v, 4.4, 4, L.n(1, 1.7));
    else if (d > 0.6) L.good('weeds', u, v, L.n(2, 3.4), L.n(0.7, 1.2), 0.5, L.r() * 3, 0, false);
  }
}

/** Patches of grass and broken slab on a floor, a hand high at most. */
function patches(L: Lay, u0: number, v0: number, u1: number, v1: number, each = 170): void {
  const n = Math.round(((u1 - u0) * (v1 - v0)) / each);
  const step = (v1 - v0) / Math.max(1, n);
  for (let i = 0; i < n; i++) {
    const [w, d] = [L.n(3, 7), Math.min(step - 0.6, L.n(3, 9))];
    const [u, v] = [L.n(u0 + 0.4, u1 - w - 0.4), v0 + step * i + 0.3];
    if (d > 1.5) L.floorAt(L.rect(u, v, u + w, v + d), 0.03, L.r() < 0.7 ? 'grass' : 'dirt', -1, 0);
  }
}

/** Flat out down the nave of a great hall that has lost its roof. */
function nave(L: Lay): boolean {
  const hw = wide(L, 5.2);
  const len = L.n(168, 220);
  const A = L.n(hw + 5, hw + 9);
  const h = L.n(10, 14);
  const out = A + 2;
  if (!L.claim(-out, 0, out, len, -0.6, h + 4)) return false;
  L.pad(-out, 0, out, len, 'broken');
  L.call('hall', 'INTO ROOFLESS HALL, FLAT OUT', 18, len);
  const bow = L.n(1.6, 2.6) * (L.r() < 0.5 ? 1 : -1);
  L.to(0, 4, 60, { hw });
  bowTo(L, len, bow);
  L.to(0, len - 5, 60);
  const [a, b] = [7, len - 7];
  L.good('shellarch', 0, a, A * 2, h * 1.12, 1.1);
  L.good('shellarch', 0, b, A * 2, h * 1.12, 1.1);
  if (len > 190) L.good('shellarch', bow * 0.9, len / 2, A * 2 - 4, h, 1.1);
  // Its long walls, broken through here and there.
  rowOf(L, a, b, [22, 40], [0, 5], (s, v0, v1) => L.good('shellwall', s * A, (v0 + v1) / 2, v1 - v0, h, 0.8, R90));
  for (const s of [-1, 1]) for (let v = a + 11; v < b - 8; v += 11) if (L.r() < 0.62) L.good('stump', s * (hw + 2.6), v, 0.9, L.r() < 0.3 ? h * 0.8 : L.n(1, 3.4), 0.9);
  patches(L, -A + 1, a + 2, A - 1, b - 2);
  overgrown(L, -A + 0.6, a, A - 0.6, b, (u) => Math.abs(u) - hw - 2.6);
  return L.exit(0, len);
}

/** Into a roofless hall by its gate and out through the hole in its side. */
function shellHall(L: Lay): boolean {
  const hw = wide(L, 4.4);
  const r = L.n(13, 17);
  const W = r + L.n(20, 30);
  const a = hw + 3.4;
  const V = r + L.n(12, 22);
  const D = V + hw + L.n(6, 14);
  const h = L.n(8.5, 12);
  const v0 = 5;
  if (!L.claim(-a - 1, 0, W - a + 8, D + 1, -0.6, h + 4)) return false;
  L.pad(-a - 1, 0, W - a + 8, D + 1, pick(['broken', 'dirt', 'broken'], L.r()));
  const R = W - a;
  L.call('hall', 'INTO RUIN, OUT AT SIDE', 16, D);
  L.to(0, 3, 16, { hw }).to(0, V, r);
  const wall = (u0: number, v0: number, u1: number, v1: number) => {
    const along = Math.abs(u1 - u0) > Math.abs(v1 - v0);
    const l = along ? u1 - u0 : v1 - v0;
    if (l > 2.4) L.good('shellwall', (u0 + u1) / 2, (v0 + v1) / 2, l, h * L.n(0.8, 1), 0.8, along ? 0 : R90);
  };
  L.good('shellarch', 0, v0, hw * 2 + 5.6, h * 1.05, 1.1);
  wall(hw + 2.8, v0, R, v0);
  wall(-a, v0, -a, D);
  wall(-a, D, R, D);
  // (The wall that came down: heaps either side of the way out.)
  wall(R, v0, R, V - hw - 5);
  wall(R, V + hw + 3.6, R, D);
  L.prop('heap', R + 0.6, V - hw - 3.4, 4.4, 5, 1.7);
  if (D - V - hw > 5) L.prop('heap', R + 0.4, V + hw + 3.2, 3.8, 3.6, 1.4);
  patches(L, -a + 1, v0 + 2, R - 1, D - 1, 120);
  const cu = r;
  const cv = V - r;
  overgrown(L, -a + 0.8, v0 + 1, R - 0.8, D - 0.6, (u, v) => {
    const d = v < cv ? Math.abs(u) : u > cu ? Math.abs(v - V) : Math.abs(Math.hypot(u - cu, v - cv) - r);
    return d - hw - 1.6;
  });
  return L.exit(R + 8, V, 90);
}

/** Between birches that have taken a yard back, stumps of walls among them. */
function grove(L: Lay): boolean {
  const hw = wide(L, 4.6);
  const by = L.n(9, 14);
  const len = L.n(84, 116);
  const half = hw + by / 2 + L.n(6, 9);
  if (!L.claim(-half, 0, half, len, -0.6, 12)) return false;
  L.pad(-half, 0, half, len, 'dirt');
  const o = by / 2;
  const at = (v: number) => (v < len * 0.27 ? (-o * v) / (len * 0.27) : v < len * 0.6 ? -o + (by * (v - len * 0.27)) / (len * 0.33) : v < len ? (o * (len - v)) / (len * 0.4) : 0);
  L.to(0, 4, 30, { hw }).to(-o, len * 0.27, 36).to(o, len * 0.6, 36).to(0, len - 5, 30);
  patches(L, -half + 1, 2, half - 1, len - 2, 90);
  for (const [v, s] of [[len * 0.2, 1], [len * 0.62, -1]] as const) L.good('shellwall', s * (half - 4), v, L.n(8, 13), L.n(4, 7), 0.8, L.n(-0.3, 0.3) + (L.r() < 0.5 ? R90 : 0));
  overgrown(L, -half + 0.4, 2, half - 0.4, len - 2, (u, v) => Math.abs(u - at(v)) - hw - 2.4);
  overgrown(L, -half + 0.4, 2, half - 0.4, len - 2, (u, v) => Math.abs(u - at(v)) - hw - 3.4);
  return L.exit(0, len);
}

// ---------------------------------------------------------------- freight yard
const CARS: readonly (readonly [string, number])[] = [['boxcar', 4], ['tankcar', 2], ['hoppercar', 2.4]];
const CAR = 12.6;

/** A track with what stands on it: wagons coupled in strings, buffers at its ends. */
function siding(L: Lay, u: number, v0: number, v1: number, full: number, only?: string): void {
  L.good('track', u, (v0 + v1) / 2, 2.8, 0.12, v1 - v0, 0, 0, false);
  const kind = () => only ?? odds(CARS, L.r());
  let k = kind();
  for (let v = v0 + 1.6 + L.n(0, 4); v + CAR < v1 - 1.4; v += CAR + 0.25) {
    if (L.r() > full) {
      v += L.n(1, 7);
      k = kind();
      continue;
    }
    if (L.r() < 0.3) k = kind();
    L.good(k, u, v + CAR / 2, 2.9, k === 'boxcar' ? 4.2 : 3.9, CAR);
  }
}

/** Flat out over wide gravel between strings of wagons, signals overhead. */
function sidings(L: Lay): boolean {
  const hw = wide(L, 5.8);
  const len = L.n(214, 290);
  const half = hw + 2;
  const n = 2 + Math.floor(L.r() * 2);
  const D = n * 4.6 + 1;
  if (!L.claim(-half - D, 0, half + D, len, -0.6, 13)) return false;
  L.pad(-half - D, 0, half + D, len, pick(['gravel', 'gravel', 'cinder'], L.r()));
  L.call('narrows', 'FREIGHT YARD, FLAT OUT', 10, 60);
  L.to(0, 4, 60, { hw });
  bowTo(L, len, L.n(2, 3) * (L.r() < 0.5 ? 1 : -1));
  L.to(0, len - 5, 60);
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) siding(L, s * (half + 1.9 + i * 4.6), 2, len - 2, i ? 0.7 : 0.88);
  const all = (half + D) * 2 - 0.6;
  for (let v = L.n(40, 60); v < len - 30; v += L.n(78, 104)) L.good('signals', 0, v, all, 8.6, 1.5);
  return L.exit(0, len);
}

/** Round the turntable, the stalls of the roundhouse in a ring outside. */
function roundhouse(L: Lay): boolean {
  const hw = wide(L, 4.6);
  const T = L.n(10.5, 12);
  const R = T + hw + 1.8;
  const F = R + hw + 2.6;
  const deep = 14;
  const half = L.r() < 0.55;
  const V = R + 12;
  const cv = V - R;
  const far = F + deep + 2.5;
  const [u0, u1, v1] = [R - far, half ? R + far : R + T + 7, cv + far];
  if (!L.claim(u0, 0, u1, v1, -0.6, 13)) return false;
  L.pad(u0, 0, u1, v1, pick(['cinder', 'gravel', 'cobbles'], L.r()));
  L.call('narrows', 'ROUND TURNTABLE', 16, R * 3);
  L.good('turntable', R, cv, T * 2, 3.2, T * 2, facing(L.n(20, 160)));
  L.good('loco', R, cv, 2.9, 3.9, 11.5, 0, 1.08);
  L.goods[L.goods.length - 1].rot = L.goods[L.goods.length - 2].rot;
  // The stalls: from beside the way in round to beside the way out.
  const w = 6;
  const step = (2 * Math.atan(w / 2 / F) * 180) / Math.PI;
  const [a0, a1] = [-90 + 6, half ? 90 - 6 : 14];
  const n = Math.floor((a1 - a0) / step);
  const from = (a0 + a1) / 2 - ((n - 1) * step) / 2;
  for (let i = 0; i < n; i++) {
    const a = from + i * step;
    const t = (a * Math.PI) / 180;
    const d = F + deep / 2;
    L.good('stall', R + Math.sin(t) * d, cv + Math.cos(t) * d, w, 7.4, deep, facing(a + 180));
    if (i % 3 === 1) L.good('track', R + Math.sin(t) * (R + 0.6), cv + Math.cos(t) * (R + 0.6), 2.8, 0.12, (F - T) * 0.92, facing(a), 0, false);
  }
  L.to(0, 3, 16, { hw }).to(0, V, R);
  if (half) {
    L.to(2 * R, V, R).to(2 * R, 3, 16);
    return L.exit(2 * R, 0, 180);
  }
  return L.exit(u1, V, 90);
}

/** Through the goods shed: wagons along one wall, then along the other. */
function goodsShed(L: Lay): boolean {
  const n = 5 + Math.floor(L.r() * 3);
  const D = n * (CAR + 0.25) + 6;
  const h = L.n(8.5, 11);
  const [half, hw] = [10.5, wide(L, 3.6)];
  if (!L.claim(-half, 0, half, D, -0.6, h + 4)) return false;
  L.hall(-half, 0, half, D, h, { type: 'warehouse', roof: pick(['gable', 'monitor'], L.r()), look: pick(['brick', 'steel'], L.r()) }, pick(['cobbles', 'slab', 'cobbles'], L.r()));
  L.call('hall', 'INTO GOODS SHED', 16, D);
  const m = D / 2;
  const s = L.r() < 0.5 ? 1 : -1;
  L.to(0, 2, 20, { hw }).to(-s * 3.6, 9, 22).to(-s * 3.6, m - 8, 22).to(s * 3.6, m + 9, 22).to(s * 3.6, D - 5, 20);
  siding(L, s * 7, 1, m - 1, 1.1);
  siding(L, -s * 7, m + 3, D - 1, 1.1);
  return L.exit(s * 3.6, D);
}

/** Over from lane to lane between three strings of wagons. */
function strings(L: Lay): boolean {
  const hw = wide(L, 4.4);
  const lane = hw * 2 + 6.4;
  const n = 7 + Math.floor(L.r() * 3);
  const len = n * (CAR + 0.3) + 6;
  const [s0, s1] = [-lane / 2 - 2.6, lane * 1.5 + 2.6];
  if (!L.claim(s0, 0, s1, len, -0.6, 7)) return false;
  L.pad(s0, 0, s1, len, pick(['gravel', 'gravel', 'cinder'], L.r()));
  const m = len * L.n(0.42, 0.58);
  const t = lane * 0.62;
  L.to(0, 3, 24, { hw }).to(0, m - t, 26).to(lane, m + t, 26).to(lane, len - 4, 24);
  siding(L, -lane / 2, 2, len - 2, 0.94);
  siding(L, lane * 1.5, 2, len - 2, 0.94);
  siding(L, lane / 2, 2, m - t * 0.78 - 2, 1.1);
  siding(L, lane / 2, m + t * 0.78 + 2, len - 2, 1.1);
  for (const [v, r] of [[m - t * 0.78 - 1.4, 0], [m + t * 0.78 + 1.4, Math.PI]]) L.good('buffer', lane / 2, v, 2.6, 1.4, 1.6, r);
  return L.exit(lane, len);
}

// ---------------------------------------------------------------- the land itself, for every inland works
/** Rock along a side of the way, piece by piece; `s` 1: on the right. */
function crags(L: Lay, s: number, u: number, v0: number, v1: number, h: [number, number], d: number): void {
  // (One stone to a works: siteKitInland.ts takes its colour from the seed's last three hundred and twenty.)
  const stone = (L.goods.find((g) => g.k === 'crag')?.seed ?? L.seed()) % 320;
  for (let v = v0; v < v1 - 5; ) {
    let e = Math.min(v1, v + L.n(11, 18));
    if (v1 - e < 7) e = v1;
    L.good('crag', s * (u + d / 2 + L.n(0, 0.8)), (v + e) / 2, e - v + 2.4, L.n(...h), d, (s * Math.PI) / 2, -0.3);
    const g = L.goods[L.goods.length - 1];
    // (And which of its ends stand against the next piece: `cragJoins` in siteMounds.ts.)
    const [p, q] = [L.at(0, v), L.at(0, v + 1)];
    const ahead = Math.cos(g.rot) * (q.x - p.x) - Math.sin(g.rot) * (q.z - p.z) > 0;
    const [on, back] = [e < v1 - 5, v > v0];
    const joins = ((ahead ? on : back) ? 1 : 0) + ((ahead ? back : on) ? 2 : 0);
    g.seed = Math.floor(g.seed / 1280) * 1280 + joins * 320 + stone;
    v = e;
  }
}

/** Up or down through a cutting blasted into the rock. */
function rockCut(L: Lay): boolean {
  const hw = wide(L, 4.8);
  const half = hw + 1.8;
  const d = 9;
  const len = L.n(66, 104);
  if (!L.claim(-half - d, 0, half + d, len, -8, 12, true)) return false;
  L.slope(-half - d + 1, 0, half + d - 1, len, pick(['gravel', 'slab', 'dirt'], L.r()));
  L.pads[L.on].closed = true;
  L.call('narrows', 'ROCK CUTTING', 14, len);
  const by = L.n(1, 1.6) * (L.r() < 0.5 ? 1 : -1);
  L.to(0, 3, 20, { hw }).to(by, len * 0.35, 60).to(-by, len * 0.65, 60);
  for (const s of [-1, 1]) crags(L, s, half - 0.2, 3, len - 3, [5.5, 10], d);
  return L.exit(0, len);
}

/** Along the slope on a ledge: rock on one hand, a rail and the view on the other. */
function ledge(L: Lay): boolean {
  const hw = wide(L, 4.9);
  const half = hw + 1.6;
  const d = 9;
  const len = L.n(70, 116);
  const view = 26;
  if (!L.claim(-half - d, 0, half + view, len, -8, 12, true)) return false;
  L.slope(-half - d + 1, 0, half + 0.6, len, pick(['gravel', 'slab', 'dirt'], L.r()));
  L.pads[L.on].closed = true;
  L.call('narrows', 'LEDGE, ROCK ' + (L.s > 0 ? 'LEFT' : 'RIGHT'), 14, len);
  const by = L.n(0.8, 1.3);
  L.to(0, 3, 20, { hw }).to(-by, len * 0.3, 70).to(by * 0.6, len * 0.68, 70);
  crags(L, -1, half - 0.2, 2, len - 2, [6, 11], d);
  return L.exit(0, len);
}

/** A haul road, wide and all but straight, between banks of spoil: flat out to the pit or away from it. */
function haulRoad(L: Lay): boolean {
  const hw = wide(L, 5.6);
  const len = L.n(186, 236);
  const half = hw + 2.4;
  const D = 10;
  if (!L.claim(-half - D, 0, half + D, len, -0.6, 8)) return false;
  L.pad(-half - D, 0, half + D, len, pick(['gravel', 'gravel', 'dirt'], L.r()));
  L.call('narrows', 'HAUL ROAD, FLAT OUT', 10, 60);
  L.to(0, 4, 60, { hw });
  bowTo(L, len, L.n(2, 3) * (L.r() < 0.5 ? 1 : -1));
  L.to(0, len - 5, 60);
  rowOf(L, 3, len - 3, [18, 34], [1, 8], (s, a, b) => (L.r() < 0.45 ? crags(L, s, half, a, b, [4, 7], 8) : L.good('ashridge', s * (half + D / 2), (a + b) / 2, D - 1, L.n(2.6, 4.4), b - a)));
  return L.exit(0, len);
}

const S = (len: number, pace: number, put: (L: Lay) => boolean, o: Partial<Space> = {}): Space => ({ from: 'ground', len, pace, put, ...o });
const FAST = { fast: true };
const IN = { indoors: true };

export const INLAND_SPACES: Record<string, Space> = {
  towerFoot: S(78, 0.6, towerFoot),
  towerRound: S(92, 0.8, towerRound),
  coalYard: S(136, 0.8, coalYard),
  turbineHall: S(136, 0.8, turbineHall, { ...IN, levels: 'over' }),
  dikes: S(108, 0.6, dikes),
  portalRun: S(230, 1, portalRun, FAST),
  coalCrest: S(74, 0.9, (L) => crestOf(L, 'coal', 'coalridge', 'OVER COAL HEAP'), { levels: 'over' }),
  castHall: S(118, 0.1, castHall, IN),
  runnerHall: S(174, 1, runnerHall, { ...IN, ...FAST }),
  pitHall: S(76, 0.4, pitHall, IN),
  cupolas: S(62, 0.3, (L) => corner(L, { r: [15, 19], hw: 4.2, out: 3, only: 'cupolas', floor: pick(['cinder', 'cinder', 'cobbles'], L.r()) })),
  flaskLane: S(84, 0.4, (L) => (L.r() < 0.5 ? zed(L, 'flasks') : slalom(L, 'flasks'))),
  kilnRun: S(196, 1, kilnRun, FAST),
  siloCanyon: S(84, 0.7, siloCanyon),
  towerGate: S(54, 0.3, towerGate),
  clinkerStore: S(78, 0.6, clinkerStore, IN),
  clinkerCrest: S(74, 0.9, (L) => crestOf(L, 'gravel', 'clinkerridge', 'OVER STONE HEAP'), { levels: 'over' }),
  weaveShed: S(74, 0.4, weaveShed, IN),
  millCanal: S(98, 0.5, millCanal),
  millPond: S(80, 0.6, millPond),
  millStreet: S(206, 1, millStreet, FAST),
  logLane: S(214, 1, logLane, FAST),
  plankLane: S(84, 0.4, (L) => (L.r() < 0.45 ? zed(L, 'planks') : slalom(L, 'planks'))),
  logRound: S(105, 0.4, (L) => hairpin(L, 'logs')),
  poleBarn: S(82, 0.7, poleBarn),
  logPond: S(84, 0.7, logPond),
  barkCrest: S(74, 0.9, (L) => crestOf(L, 'dirt', 'barkridge', 'OVER BARK HEAP'), { levels: 'over' }),
  boulevard: S(242, 1, boulevard, FAST),
  roundabout: S(96, 0.6, roundabout),
  parkBend: S(104, 1, parkBend),
  nave: S(194, 1, nave, FAST),
  shellHall: S(62, 0.4, shellHall),
  grove: S(100, 0.7, grove),
  rubbleCrest: S(74, 0.9, (L) => crestOf(L, 'dirt', 'ashridge', 'OVER RUBBLE HEAP'), { levels: 'over' }),
  sidings: S(252, 1, sidings, FAST),
  roundhouse: S(92, 0.5, roundhouse),
  strings: S(112, 0.7, strings),
  goodsShed: S(82, 0.8, goodsShed, IN),
  hump: S(74, 0.9, (L) => crestOf(L, 'gravel', 'ashridge', 'OVER SHUNTING HUMP'), { levels: 'over' }),
  rockCut: S(84, 0.9, rockCut),
  ledge: S(92, 0.9, ledge),
  haulRoad: S(210, 1, haulRoad, FAST),
};
void STOREY;
void yard;
void longHall;
