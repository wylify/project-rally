// Aboard: over a pier and a ramp on to the car deck of a moored ferry, through
// it, and off again: at its other end, or up to the open deck first and down a
// long bridge from there. And the lanes where cars wait for it.

import type { Front, HarborPlan, HarborSpace } from './worksHarbor';
import { odds, pick } from './worksLay';
import { afloat, line3, offing, seaward, wOf } from './worksHarborSpaces';
import { FREIGHT_SPACES } from './worksHarborFreight';
import { LINER_SPACES, shipFor } from './worksHarborLiner';
import { fill } from './worksSpaces';

/** Height of the car deck, and of the open deck, over the quay (m). */
const DECK = 1.45;
const TOP = 6.9;
/** Beam of the ship; half of what is clear inside. */
const BEAM = 23;
const CLEAR = BEAM / 2 - 0.9;
/** Air between ship and quay (m). */
const OFF = 1.4;

function aboard(F: Front): boolean {
  const { L } = F;
  const over = L.r() < 0.5;
  const W = F.W;
  // (Close by the quay, or some way off it at the end of its piers.)
  const off = L.r() < 0.5 ? OFF : L.n(14, 34);
  const uc = W + off + BEAM / 2;
  const r = 13;
  const a = L.n(20, 48);
  const pier = 2 * r + 4;
  /** The pier at this end: from a - 14 on. */
  const p0 = a - 14;
  const p1 = p0 + pier;
  const link = 14;
  const s0 = p1 + link;
  /** The covered part, and all of the ship. */
  const hall = over ? L.n(48, 60) : L.n(96, 122);
  const climb = (TOP - DECK) / 0.13;
  const s1 = s0 + hall + (over ? climb + L.n(26, 36) : 0);
  const down = over ? TOP / 0.13 : link;
  // (The long bridge comes down on the pier itself.)
  const q0 = s1 + (over ? 8 : link);
  const e = (over ? s1 + down + 5 : q0) + r + 1;
  const q1 = e + 14;
  const V = q1 + L.n(8, 14);
  if (!L.claim(-F.I, 0, W, V, -20, 70) || !L.claim(W, 0, uc + BEAM / 2 + 60, V, -20, 70)) return false;
  const k = F.kind;
  const kerb = 'concrete' as const;
  const out = uc + BEAM / 2 + 1.5;
  // The quay, and a pier at either end of the ship.
  F.ground(V, k, [], null);
  const on = L.on;
  L.pad(W, p0, out, p1, k);
  L.pad(W, q0, out, q1, k);
  L.on = on;
  F.edge([[W, 0], [W, p0]], 'chain');
  F.edge([[W, p0], [out, p0]], kerb);
  F.edge([[out, p0], [out, p1]], kerb);
  F.edge([[W, p1], [W, q0]], 'chain');
  F.edge([[out, q0], [out, q1]], kerb);
  F.edge([[out, q1], [W, q1]], kerb);
  F.edge([[W, q1], [W, V]], 'chain');
  const half = 4.6;
  // (Beside the ramps the pier's inner edges.)
  for (const [v, s] of [[p1, 1], [q0, -1]] as const) {
    F.edge([[W, v], [out, v]], null);
    for (const [m0, m1] of [[W + 0.4, uc - half], [uc + half, out - 0.5]]) L.line('concrete', [[m0, v - s * 0.5], [m1, v - s * 0.5]]);
  }

  // Up the shore ramp, by the bow (or stern) door on to the car deck.
  L.call('ramp', 'RAMP ON TO FERRY', 24, link);
  L.ramp(uc - half, p1, uc + half, s0, 0, DECK, 'plate');
  for (const s of [-1, 1]) line3(L, uc + s * (half - 0.2), p1 - 0.4, s0 + 0.2, 0, DECK);
  const b = L.building(uc - BEAM / 2, s0, uc + BEAM / 2, s0 + hall, DECK + 5.6, { type: 'ferry', look: 'steel', roof: 'flat', storeys: 1, plain: true, working: true, care: 0.9, floors: [{ y: DECK, kind: 'plate' }] });
  L.deck(uc - BEAM / 2, s0, uc + BEAM / 2, s0 + hall, DECK, 'plate', b.id);
  L.into(b, uc - BEAM / 2, s0, uc + BEAM / 2, s0 + hall, DECK, DECK);
  L.to(0, 3, 14, { hw: 4.6, up: 0 }).to(0, a, r).to(uc, a, r, { hw: 4.2 });
  L.to(uc, p1, 14, { up: 0, hw: 3.7 }).to(uc, s0, 14, { up: DECK, hw: 3.7 });
  L.call('hall', 'INTO SHIP', 12, hall);
  // Between the cars and lorries that stand on it, and round its engine casing.
  const n = Math.max(1, Math.round((hall - 22) / 27));
  let s = L.r() < 0.5 ? 1 : -1;
  const parked = (u0: number, v0: number, u1: number, v1: number) => {
    for (let v = v0; v < v1 - 5; ) {
      const lorry = L.r() < 0.4;
      const [w, h, d] = lorry ? [2.6, 3.5, 9.4] : [1.8, 1.45, 4.4];
      if (v + d > v1) break;
      for (let u = u0 + w / 2; u + w / 2 <= u1 + 0.01; u += w + 0.8) L.good(lorry ? pick(['truck', 'flatbed'], L.r()) : 'car', u, v + d / 2, w, h, d, L.r() < 0.9 ? 0 : Math.PI, DECK);
      v += d + L.n(1, 2);
    }
  };
  for (let i = 0; i < n; i++, s = -s) {
    const v = s0 + 13 + ((hall - 26) * (i + 0.5)) / n;
    const u = uc + s * 4.6;
    L.to(u, v - 5, 20, { hw: 3.4 }).to(u, v + 5, 20);
    // (What makes it go round, on the other side.)
    const [x0, x1] = s > 0 ? [uc - CLEAR + 0.2, uc + 0.1] : [uc - 0.1, uc + CLEAR - 0.2];
    parked(x0, v - 7, x1, v + 7);
  }
  const lane = over ? uc + 5.2 : uc;
  L.to(lane, s0 + hall - 3, 20, { hw: 3.6 });
  const wellFrom = s0 + hall;
  if (over) {
    // Out from under the superstructure, up between bulwarks, along the open deck, and off by the long bridge.
    const c0 = wellFrom + 1;
    const c1 = c0 + climb;
    const w = 4.7;
    L.deck(uc - BEAM / 2, wellFrom, uc + BEAM / 2, c0, DECK, 'plate');
    L.deck(uc - BEAM / 2, c0, lane - w, c1, DECK, 'plate');
    L.ramp(lane - w, c0, lane + w, c1, DECK, TOP, 'plate');
    L.deck(uc - BEAM / 2, c1, uc + BEAM / 2, s1, TOP, 'plate');
    // (All that is left of the car deck out there is full of cars.)
    L.line('rail', [[uc - BEAM / 2 + 0.4, c0 + 0.6], [lane - w, c0 + 0.6]], DECK);
    parked(uc - BEAM / 2 + 0.8, c0 + 2, lane - w - 1, c1 - 3);
    line3(L, lane - w + 0.2, c0, c1, DECK, TOP);
    line3(L, lane + w - 0.2, c0, c1, DECK, TOP);
    const x = uc - L.n(3.5, 5);
    const rim = (pts: [number, number][]) => L.line('rail', pts, TOP);
    rim([[lane - w + 0.2, c1], [uc - BEAM / 2 + 0.3, c1], [uc - BEAM / 2 + 0.3, s1 - 0.3], [x - 4.4, s1 - 0.3]]);
    rim([[lane + w - 0.2, c1], [uc + BEAM / 2 - 0.3, c1], [uc + BEAM / 2 - 0.3, s1 - 0.3], [x + 4.4, s1 - 0.3]]);
    L.call('ramp', 'UP TO OPEN DECK', 16, climb);
    L.to(lane, c0, 14, { up: DECK, hw: 3.7 }).to(lane, c1, 14, { up: TOP, hw: 3.7 });
    L.to(lane, c1 + 4, 18).to(x, s1 - 5, 18);
    L.to(x, s1, 14, { up: TOP });
    L.ramp(x - 4.6, s1, x + 4.6, s1 + down, TOP, 0, 'plate');
    for (const q of [-1, 1]) {
      line3(L, x + q * 4.4, s1, s1 + down, TOP, 0);
      L.wall([[x + q * 4.6, s1 + down * 0.6], [x + q * 4.6, s1 + down]], [TOP * 0.38, 0], [0, 0]);
    }
    L.call('ramp', 'RAMP DOWN TO QUAY', 14, down);
    L.to(x, s1 + down, 14, { up: 0 });
    L.to(x, e, r, { hw: 4.2 });
    L.good('ferrydeck', uc, (c1 + s1) / 2, BEAM, 3, s1 - c1, 0, TOP, false);
  } else {
    L.call('ramp', 'OFF FERRY', 14, link);
    L.to(uc, s1, 14, { up: DECK, hw: 3.7 });
    L.ramp(uc - half, s1, uc + half, q0, DECK, 0, 'plate');
    for (const q of [-1, 1]) line3(L, uc + q * (half - 0.2), s1 - 0.2, q0 + 0.4, DECK, 0);
    L.to(uc, q0, 14, { up: 0 }).to(uc, e, r, { hw: 4.2 });
  }
  // Back over the pier on to the quay.
  const to = pick([0, L.n(-F.I * 0.4, 8), L.n(8, Math.max(9, W - 30)), -L.n(F.I * 0.3, F.I - 13)], L.r());
  L.to(to, e, r, { hw: 4.4 }).to(to, V - 1, 14, { hw: 4.6 });
  // The ship itself.
  L.good('ferry', uc, (s0 + s1) / 2, BEAM, hall, s1 - s0, 0, 0, false);
  L.good('ferryin', uc, s0 + hall / 2, BEAM, 5.6, hall, 0, DECK, false);
  // Where the way comes off the quay and on again, nothing leads past.
  for (const v of [a + 9, e - 9]) L.line('chain', [[-F.I + 0.6, v], [W - 0.8, v]]);
  // (Nor from one space's lots past the corner into the next.)
  L.line('concrete', [[-F.I + 0.6, a - 2], [-7.5, a - 2]]);
  L.line('concrete', [[-F.I + 0.6, e + 2], [to - 7.5, e + 2]]);
  L.line('concrete', [[7.5, 4], [W - 0.6, 4]]);
  L.line('concrete', [[to + 7.5, V - 3], [W - 0.6, V - 3]]);
  // The terminal on the quay, and the gangway from its upper floor across to the ship's.
  const g = s0 + hall * 0.5;
  const back = Math.max(9, W - 36);
  L.building(back, g - 19, W - 13, g + 19, 10, { plain: true });
  const [g0, g1] = [W - 13.4, uc - BEAM / 2 + 2.4];
  if (off < 6) L.good('gangway', (g0 + g1) / 2, g, g1 - g0, 11, 3.2, seaward(L));
  for (const v of [g - 19, g + 19]) L.line('concrete', [[W - 13, v], [W - 0.8, v]]);
  carsOn(F, 8, a + 13, W - 9, g - 21);
  carsOn(F, 8, g + 21, W - 9, e - 13);
  carsOn(F, -F.I + 2, a + 13, -6, e - 13);
  carsOn(F, -F.I + 2, 2, -8, a + 5);
  F.take(0, V);
  return F.leave(to, V);
}

/** Cars and lorries in rows, a terminal building, islands of lamps: what waits before a ferry. */
export function carsOn(F: Front, u0: number, v0: number, u1: number, v1: number): void {
  const { L } = F;
  if (u1 - u0 < 5 || v1 - v0 < 6) return;
  if (v1 - v0 > 46) {
    const m = v0 + (v1 - v0) * L.n(0.4, 0.6);
    carsOn(F, u0, v0, u1, m - 1.5);
    carsOn(F, u0, m + 1.5, u1, v1);
    return;
  }
  const k = odds([['cars', 2.2], ['trucks', 3], ['containers', 2.2], ['house', 1.8]] as [string, number][], L.r());
  if (k === 'house' && u1 - u0 > 12) L.building(u0, v0, Math.min(u1, u0 + L.n(14, 26)), v1, L.n(6, 10), { plain: true });
  else fill(L, u0, v0, Math.min(u1, u0 + 34), v1, k);
}

/** Between the booths where tickets are shown, under the roof over them. */
function checkin(F: Front): boolean {
  const { L } = F;
  const V = L.n(50, 62);
  if (!F.claim(V)) return false;
  F.ground(V, F.kind, [], 'chain');
  const at = V * 0.5;
  const k = Math.max(0, Math.min(2, Math.floor((Math.min(F.I - 3, F.W - 14) - 4) / 8)));
  const half = 4.95 + 8 * k;
  L.good('booths', 0, at, half * 2, 6.2, 11, 0);
  L.call('narrows', 'THROUGH CHECK-IN', 18, 12);
  L.to(0, 3, 14, { hw: 4.4 }).to(0, at - 7, 20, { hw: 2.9 }).to(0, at + 7, 20).to(0, V - 2, 14, { hw: 4.4 });
  if (F.I - half > 1.5) L.line('concrete', [[-F.I + 0.6, at], [-half, at]]);
  L.line('concrete', [[half, at], [F.W - 0.6, at]]);
  // The lanes painted up to it and on from it.
  const n = half * 2 - 2;
  L.good('marks', 0, at / 2 - 2, n, 0.1, at - 14, 0, 0, false);
  L.good('marks', 0, V - (V - at) / 2 + 2, n, 0.1, V - at - 14, 0, 0, false);
  carsOn(F, 8, 1, Math.min(half, F.W - 12), at - 9);
  carsOn(F, half + 2, 1, F.W - 10, at - 3);
  carsOn(F, half + 2, at + 3, F.W - 10, V - 1);
  if (F.I > 18) carsOn(F, -F.I + 2, at + 9, -8, V - 1);
  return F.leave(0, V);
}

/** The lanes where they queue: slalom between the rows. */
function carLanes(F: Front): boolean {
  const { L } = F;
  const V = L.n(74, 112);
  if (!F.claim(V)) return false;
  F.ground(V, F.kind, [], pick(['chain', 'kerb'] as const, L.r()));
  L.good('marks', 0, V / 2, 28, 0.1, V - 8, 0, 0, false);
  L.to(0, 3, 14, { hw: 4.4 });
  let s = L.r() < 0.5 ? 1 : -1;
  const [lo, hi] = [-F.I + 2, F.W - 14];
  for (let v = 20; v < V - 14; v += L.n(25, 31), s = -s) {
    const u = -s * 5.2;
    L.to(u, v - 4, 21).to(u, v + 4, 21);
    if (s > 0) fill(L, u + 6.6, v - 7, Math.min(hi, u + 24), v + 7, L.r() < 0.35 ? 'cars' : 'trucks');
    else fill(L, Math.max(lo, u - 24), v - 7, u - 6.6, v + 7, L.r() < 0.5 ? 'cars' : 'trucks');
  }
  L.to(0, V - 3, 21);
  for (const v of [V * 0.3, V * 0.7]) L.line(pick(['concrete', 'rail'] as const, L.r()), [[15, v], [hi, v]]);
  carsOn(F, 17, 2, hi, V - 2);
  L.line('concrete', [[lo, V / 2], [-15, V / 2]]);
  if (F.I > 26) carsOn(F, lo, 2, -17, V - 2);
  L.line('concrete', [[hi, V / 2], [F.W - 0.5, V / 2]]);
  return F.leave(0, V);
}

export const SHIP_SPACES: Record<string, HarborSpace> = {
  aboard: { len: 330, W: 40, I: 14, put: aboard },
  checkin: { len: 56, W: 26, I: 9, put: checkin },
  carLanes: { len: 92, W: 30, I: 14, put: carLanes },
  ...LINER_SPACES,
  ...FREIGHT_SPACES,
};

export const shipFront: HarborPlan = {
  great: 'aboard',
  greatOf: shipFor,
  W: [46, 66],
  I: [30, 46],
  store: carsOn,
  dress(F, V) {
    const { L } = F;
    const W = wOf(F);
    if (F.berths.length) for (const [a, b] of F.berths) L.good('cargo', W + 15.2, (a + b) / 2, 26, 17, Math.min(150, b - a), 0, -3.2);
    afloat(F, W, V, [['tug', 2, [7, 9, 22]], ['cutter', 2, [5, 11, 15]], ['barge', 1, [6, 2.6, 21]]], [8, 40]);
    offing(F, W, V);
  },
};
