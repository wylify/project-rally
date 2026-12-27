// The spaces of the harbor works (worksHarbor.ts): container terminal and old
// quay here, the dry dock in worksHarborDock.ts, the ferry in worksHarborShip.ts.
// Each reaches from the front's landward edge (u = -F.I) to the quay (u = F.W)
// and is `V` m long; the way comes in at (0, 0) and leaves straight on.

import { inland, offWay } from './worksHarbor';
import type { Box, Front, HarborPlan, HarborSpace } from './worksHarbor';
import { BASIN_SPACES } from './worksHarborBasin';
import { DOCK_SPACES, drydockFront } from './worksHarborDock';
import { SHIP_SPACES, shipFront } from './worksHarborShip';
import { STACK_SPACES } from './worksHarborStacks';
import { odds, pick } from './worksLay';
import type { Lay } from './worksLay';
import { fill } from './worksSpaces';
import type { FloorKind, SiteKind } from './siteTypes';

/** A container and the gap to the next (m). */
export const BOX = { w: 2.44, h: 2.6, l: 12.2, gw: 0.12, gl: 0.35 };

/** Containers in one block over a rectangle, lying along v (or u, where that suits it better), `tiers` high. */
export function boxes(L: Lay, u0: number, v0: number, u1: number, v1: number, tiers: number, y = 0): boolean {
  const [W, D] = [u1 - u0, v1 - v0];
  const n = (a: number, b: number): [number, number] => [Math.floor((a + BOX.gw) / (BOX.w + BOX.gw)), Math.floor((b + BOX.gl) / (BOX.l + BOX.gl))];
  const [p, q] = [n(W, D), n(D, W)];
  const across = q[0] * q[1] > p[0] * p[1] * 1.2;
  const [a, b] = across ? q : p;
  if (a < 1 || b < 1) return false;
  L.good('boxes', (u0 + u1) / 2, (v0 + v1) / 2, a * (BOX.w + BOX.gw) - BOX.gw, tiers * BOX.h, b * (BOX.l + BOX.gl) - BOX.gl, across ? Math.PI / 2 : 0, y);
  return true;
}

/** A yard of container blocks, a man's width between them. */
export function yardOf(L: Lay, u0: number, v0: number, u1: number, v1: number, hi: [number, number]): void {
  if (u1 - u0 < 2.4 || v1 - v0 < 2.4) return;
  const nu = Math.max(1, Math.round((u1 - u0) / 15));
  const nv = Math.max(1, Math.round((v1 - v0) / 39));
  const [a, b] = [(u1 - u0) / nu, (v1 - v0) / nv];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) boxes(L, u0 + i * a + 0.4, v0 + j * b + 0.4, u0 + (i + 1) * a - 0.4, v0 + (j + 1) * b - 0.4, Math.round(L.n(hi[0] - 0.4, hi[1] + 0.4)));
}

/** Nobody goes on along the apron here: a row of blocks from the stacks to the water. */
export function shut(F: Front, v: number): void {
  // (On a narrow quay the way itself runs there: from beside it.)
  let u = F.W - F.apron;
  for (; u < F.W - 3; u += 0.5) {
    const p = F.L.at(u, v);
    if (offWay(F.L, p.x, p.z) > 5.8) break;
  }
  if (u < F.W - 3) F.L.line('concrete', [[u, v], [F.W - 0.5, v]]);
}

export const quayEdge = (F: Front): 'chain' | 'kerb' | 'concrete' => odds([['chain', 3], ['kerb', 3], ['concrete', 1]] as ['chain' | 'kerb' | 'concrete', number][], F.L.r());

/** Which way a thing is turned for its +x to lie over the water. */
export const seaward = (L: Lay): number => (L.s === 1 ? Math.PI : 0);

// ---------------------------------------------------------------- container terminal
/** Between the stacks, square round their corners. */
function boxLanes(F: Front): boolean {
  const { L } = F;
  const hw = 4.4;
  const half = L.n(6.2, 7);
  const [lo, hi] = [-F.I + 1, F.W - F.apron];
  // Which other lane it goes over to: two or three blocks along.
  const list = [-3, -2, -1, 1, 2, 3].map((k) => k * L.n(12.6, 14.5)).filter((u) => Math.abs(u) > 24 && u > lo + half + 4 && u < hi - half - 2);
  if (!list.length) return false;
  const far = pick(list, L.r());
  const twice = L.r() < 0.55;
  const r = L.n(9.6, 12);
  const a = L.n(30, 46);
  const c = twice ? a + L.n(44, 62) : a;
  const V = c + L.n(28, 44);
  // (And back, or on to a third.)
  const back = twice ? pick([0, ...list.filter((u) => Math.abs(u - far) > 24)], L.r()) : far;
  if (!F.claim(V)) return false;
  F.ground(V, F.kind, [], quayEdge(F));
  L.to(0, 3, 14, { hw }).to(0, a, r).to(far, a, r);
  if (twice) L.to(far, c, r).to(back, c, r);
  L.to(back, V - 2, 14);
  const tall: [number, number] = [2, 5];
  const beside = (u: number, v0: number, v1: number) => {
    if (v1 - v0 < 3) return;
    yardOf(L, lo, v0, u - half, v1, tall);
    yardOf(L, u + half, v0, hi, v1, tall);
  };
  /** The lane across: open from one to the other, its ends shut by what works there. */
  const across = (v: number, u0: number, u1: number) => {
    const [p, q] = [Math.min(u0, u1) - half, Math.max(u0, u1) + half];
    for (const [e, f] of [[lo, p], [q, hi]]) {
      if (f - e < 4) continue;
      if (f - e > 13 && L.r() < 0.6) {
        // (Its legs over the lane: past it lies the next stack.)
        const at = e === lo ? f - 3 : e + 3;
        L.good('straddle', at, v, 5, 11.5, 9.4, L.r() < 0.5 ? 0 : Math.PI);
        for (const s of [-1, 1]) L.line('concrete', [[at, v + s * 4.9], [at, v + s * half]]);
        yardOf(L, e === lo ? e : e + 8, v - half + 1, e === lo ? f - 8 : f, v + half - 1, [1, 3]);
      } else yardOf(L, e, v - half + 1, f, v + half - 1, [2, 4]);
    }
  };
  beside(0, 0.5, a - half);
  across(a, 0, far);
  if (twice) {
    beside(far, a + half, c - half);
    across(c, far, back);
  }
  beside(back, c + half, V - 0.5);
  shut(F, V * L.n(0.4, 0.6));
  apronThings(F, 0, V);
  return F.leave(back, V);
}

/** What stands about on an apron the way does not use. */
export function apronThings(F: Front, v0: number, v1: number): void {
  const { L } = F;
  for (let v = v0 + L.n(10, 24); v < v1 - 12; v += L.n(24, 46)) {
    const k = pick(['truck', 'boxtruck', 'straddle', 'boxtruck', 'reach'], L.r());
    const [w, h, d] = k === 'straddle' ? [5, 11.5, 9.4] : k === 'reach' ? [3.4, 4.2, 9] : k === 'truck' ? [2.6, 3.5, 9.4] : [2.6, 3.9, 13];
    const [u, rot] = [F.W - F.apron + L.n(3.5, 5), L.r() < 0.5 ? 0 : Math.PI];
    // (On a narrow quay the way itself may run there. A reach stacker holds its box crosswise, and nobody drives below that where the quay ends.)
    const p = L.at(u, v);
    if (offWay(L, p.x, p.z) > (k === 'reach' ? 14 : w / 2 + 6) && !(k === 'reach' && (v < v0 + 22 || v > v1 - 26))) L.good(k, u, v, w, h, d, rot);
  }
}

/** Out on to the quay, sliding, under the legs of the cranes along the ship, and in again. */
function craneApron(F: Front): boolean {
  const { L } = F;
  const g = F.gauge;
  // Between the rails: the seaward one 4 m from the edge.
  const ua = F.W - 4 - g / 2;
  if (ua < 26) return false;
  const [lo, hi] = [-F.I + 1, F.W - 4 - g - 4.5];
  const hw = Math.min(6.4, g / 2 - 2.6);
  const lean = L.n(0.55, 1.35);
  const straight = L.n(80, 150);
  const a = L.n(20, 40);
  const b = a + ua * lean;
  const c = b + straight;
  const list = [0, L.n(-F.I + 14, -8), L.n(8, 34)].filter((u) => u > lo + 9 && u < hi - 6);
  const to = pick(list, L.r());
  const lean2 = L.n(0.55, 1.35);
  const d = c + (ua - to) * lean2;
  const V = d + L.n(20, 28);
  if (V > 390 || !F.claim(V, -0.6)) return false;
  // Nothing but a kerb, or not even that: this far from the way who goes in has asked for it.
  F.ground(V, F.kind, [], L.r() < 0.6 ? 'open' : 'kerb');
  const R = L.n(30, 42);
  L.call('narrows', 'UNDER CRANES, ALONG QUAY', 30, straight);
  L.to(0, 3, 14, { hw: 4.6 }).to(0, a, R, { hw: hw - 0.4 }).to(ua, b, R, { hw });
  // Over to the other side of its rails and back, where the crane drivers keep the loads.
  L.to(ua, (b + c) / 2, 30);
  L.to(ua, c, R).to(to, d, R, { hw: hw - 0.4 }).to(to, V - 2, 14, { hw: 4.6 });
  const tall: [number, number] = [3, 5];
  // Stacks inside the bend, and landward of it.
  yardOf(L, lo, 0.5, -7.5, a + 6, tall);
  yardOf(L, lo, a + 7, Math.min(-4, ua - 30), b + 4, tall);
  yardOf(L, lo, b + 5, hi - 1, c - 5, tall);
  yardOf(L, lo, c - 4, Math.min(to - 9, hi), d - 4, tall);
  yardOf(L, lo, d - 3, to - 7.5, V - 0.5, tall);
  yardOf(L, 8.5, 0.5, Math.max(8.5, ua - 24), a - 8, tall);
  yardOf(L, to + 8.5, d + 8, Math.max(to + 8.5, ua - 20), V - 0.5, tall);
  // Two to four cranes; each has a lorry waiting under it, by its landward legs.
  const n = straight > 105 ? 3 : 2;
  for (let i = 0; i < n; i++) {
    const v = b + 12 + ((straight - 24) * (i + 0.5)) / n + L.n(-3, 3);
    L.good('sts', ua, v, g, 34, 15.5, seaward(L));
    L.good('marks', ua, v, g - 3, 0.12, 13, 0, 0, false);
    if (L.r() < 0.7) L.good('boxtruck', hi + 2.2, v + L.n(-18, 18), 2.6, 3.9, 13, L.r() < 0.5 ? 0 : Math.PI);
  }
  F.berths.push([F.v + b - 16, F.v + c + 16]);
  F.take(b - 16, c + 16);
  shut(F, 1);
  shut(F, V - 1);
  return F.leave(to, V);
}

/** Through a passage of containers: two high either side, a layer across on top. */
function boxGate(F: Front): boolean {
  const { L } = F;
  const n = 2 + Math.floor(L.r() * 2.4);
  const D = n * 12.55;
  const lead = L.n(18, 26);
  const V = lead + D + L.n(20, 28);
  const over = L.r() < 0.5 ? 0 : (L.r() < 0.5 ? 1 : -1) * L.n(5, 9);
  if (!F.claim(V, -0.6)) return false;
  const half = 6.1;
  const [v0, v1] = [lead, lead + D];
  const b = L.hall(over - half, v0, over + half, v1, 7.8, { type: 'boxhall', look: 'steel', roof: 'flat', plain: true, working: false, care: 0.8 }, F.kind);
  F.ground(V, F.kind, [], quayEdge(F));
  L.on = b.p;
  L.good('boxtunnel', over, (v0 + v1) / 2, half * 2, 7.8, D, 0, 0, false);
  L.call('hall', 'THROUGH CONTAINERS', 20, D);
  L.to(0, 3, 16, { hw: 4.2 });
  if (over) L.to(0, 4, 22).to(over, v0 - 3, 22, { hw: 3.1 });
  L.to(over, v0 - 1, 16, { hw: 3.1 }).to(over, v1 + 1, 16);
  const [lo, hi] = [-F.I + 1, F.W - F.apron];
  // (It is one hole in a wall of them.)
  yardOf(L, lo, v0, over - half - 0.2, v1, [2, 4]);
  yardOf(L, over + half + 0.2, v0, hi, v1, [2, 4]);
  yardOf(L, lo, 0.5, Math.min(0, over) - 7.4, v0 - 1, [2, 3]);
  yardOf(L, Math.max(0, over) + 7.4, 0.5, hi, v0 - 1, [2, 3]);
  yardOf(L, lo, v1 + 1, over - 7.4, V - 0.5, [2, 4]);
  yardOf(L, over + 7.4, v1 + 1, hi, V - 0.5, [2, 4]);
  shut(F, (v0 + v1) / 2);
  apronThings(F, 0, V);
  return F.leave(over, V);
}

/** Up a steel ramp on to a stack one high, along it, and off its end or down again. */
function boxRamp(F: Front): boolean {
  const { L } = F;
  const H = 2.72;
  const run = H / 0.135;
  const m = 2 + Math.floor(L.r() * 2);
  const flat = m * 12.55;
  const off = L.r() < 0.62;
  const lead = L.n(18, 26);
  const [a, b] = [lead + run, lead + run + flat];
  const V = b + (off ? 46 : run + 16);
  if (!F.claim(V, -0.6)) return false;
  F.ground(V, F.kind, [], quayEdge(F));
  const half = 5.05;
  L.call('ramp', 'UP ON TO CONTAINERS', 18, run);
  const kind: FloorKind = 'plate';
  const at = L.on;
  L.ramp(-half, lead, half, a, 0, H, kind);
  L.deck(-half, a, half, b, H, kind);
  boxes(L, -half, a, half, b, 1);
  for (const s of [-1, 1]) {
    L.wall([[s * half, lead], [s * half, a]], [0, H], [0, 0]);
    line3(L, s * (half - 0.25), lead + 1, a, 0, H);
    L.line('rail', [[s * (half - 0.25), a], [s * (half - 0.25), b - (off ? 1.5 : 0)]], H);
  }
  L.to(0, 3, 14, { hw: 4.4, up: 0 }).to(0, lead, 14, { hw: 3.8, up: 0 }).to(0, a, 14, { up: H });
  if (off) {
    L.wall([[-half, b], [half, b]], [H, H], [0, 0]);
    L.to(0, b - 0.6, 14, { up: H });
    L.calls.push({ at: L.pts.length - 1, before: 26, kind: 'jump', text: 'JUMP OFF CONTAINERS, KEEP STRAIGHT', length: 24 });
    L.jumps.push(L.pts.length - 1);
    L.drops.push(L.rect(-5.5, b, 5.5, b + 36));
    L.to(0, b + 1.4, 14, { up: 0 });
  } else {
    L.ramp(-half, b, half, b + run, H, 0, kind);
    for (const s of [-1, 1]) {
      L.wall([[s * half, b], [s * half, b + run]], [H, 0], [0, 0]);
      line3(L, s * (half - 0.25), b, b + run - 1, H, 0);
    }
    L.to(0, b, 14, { up: H }).to(0, b + run, 14, { up: 0 });
  }
  L.on = at;
  L.to(0, V - 3, 14, { hw: 4.4, up: 0 });
  const [lo, hi] = [-F.I + 1, F.W - F.apron];
  // Higher ones left and right of it, a little way off, so that one sees where it goes.
  for (const [p, q] of [[lo, -half - 1.6], [half + 1.6, hi]]) {
    yardOf(L, p, lead + 1, q, b - 1, [1, 3]);
    yardOf(L, p < 0 ? p : q === hi ? half + 5 : p, b, p < 0 ? -half - 5 : q, V - 0.5, [2, 4]);
    yardOf(L, p < 0 ? p : half + 3.4, 0.5, p < 0 ? -half - 3.4 : q, lead - 6, [2, 4]);
    // (Nobody passes beside it.)
    L.line('concrete', p < 0 ? [[-half, lead + 0.6], [-half - 1.8, lead + 1.2]] : [[half, lead + 0.6], [half + 1.8, lead + 1.2]]);
  }
  shut(F, a);
  apronThings(F, 0, V);
  return F.leave(0, V);
}

/** Rails along a ramp, following its easing. */
export function line3(L: Lay, u: number, v0: number, v1: number, y0: number, y1: number): void {
  const E: [number, number][] = [[0, 0], [0.1, 0.035], [0.22, 0.14], [0.78, 0.86], [0.9, 0.965], [1, 1]];
  L.line('rail', E.map(([t]) => [u, v0 + (v1 - v0) * t]), E.map(([, k]) => y0 + (y1 - y0) * k));
}

/** Flat out between the highest stacks. */
function boxCanyon(F: Front): boolean {
  const { L } = F;
  const V = L.n(150, 205);
  const by = L.n(5, 8.5) * (L.r() < 0.5 ? 1 : -1);
  if (!F.claim(V)) return false;
  F.ground(V, F.kind, [], quayEdge(F));
  const [a, b] = [V * 0.34, V * 0.62];
  L.to(0, 4, 40, { hw: 4.8 }).to(0, a, 80).to(by, b, 80).to(by, V - 4, 40);
  const [lo, hi] = [-F.I + 1, F.W - F.apron];
  const n = Math.round(V / 26);
  for (let i = 0; i < n; i++) {
    const [v0, v1] = [(V * i) / n + 0.3, (V * (i + 1)) / n - 0.3];
    const at = (v: number) => by * Math.max(0, Math.min(1, (v - a) / (b - a)));
    const [p, q] = [Math.min(at(v0), at(v1)), Math.max(at(v0), at(v1))];
    yardOf(L, lo, v0, p - 6.7, v1, [3, 5]);
    yardOf(L, q + 6.7, v0, hi, v1, [3, 5]);
  }
  shut(F, V * 0.3);
  shut(F, V * 0.75);
  apronThings(F, 0, V);
  return F.leave(by, V);
}

// ---------------------------------------------------------------- old quay
/** How far from the edge of the quay the lane on the waterfront runs, and how deep that strip is (m). */
const LANE_U = 8.6;
const STRIP = 14.4;
/** Half the width of a street between the stores. */
const STREET = 5.1;

/** A row of old stores along the way, side by side. */
function stores(F: Front, u0: number, v0: number, u1: number, v1: number): void {
  const { L } = F;
  if (u1 - u0 < 6 || v1 - v0 < 6) {
    if (Math.min(u1 - u0, v1 - v0) > 2) fill(L, u0, v0, u1, v1, 'crates');
    return;
  }
  for (let v = v0; v < v1 - 1; ) {
    let e = v + L.n(15, 24);
    if (v1 - e < 11) e = v1;
    const h = L.n(10.5, 16.5);
    L.building(u0, v + 0.06, u1, e - 0.06, h, { type: 'quaystore', look: 'brick', roof: 'gable', plain: true });
    // Loading doors one over the other under a hoist, to the water and to the street.
    for (const [u, turn] of [[u1, 0], [u0, Math.PI]]) if (L.r() < 0.75) L.good('hoist', u, (v + e) / 2 + L.n(-1.5, 1.5), 0.3, h, 3, seaward(L) + turn, 0, false);
    v = e;
  }
}

/** On the strip by the water where the way is not: goods landed, boats, small cranes. */
function strip(F: Front, v0: number, v1: number): void {
  const { L } = F;
  const e = F.W - STRIP;
  for (let v = v0 + 4; v < v1 - 5; v += L.n(8, 15)) {
    const k = odds([['crates', 3], ['drums', 2], ['quaycrane', 1.4], ['boatup', 1.4], ['spools', 1], ['nets', 1.6]] as [string, number][], L.r());
    if (k === 'quaycrane') L.good(k, F.W - 3.4, v, 3, 9, 3, seaward(L));
    else if (k === 'boatup') L.good(k, e + 4.6, v, 2.6, 2.9, 8, L.n(-0.2, 0.2));
    else if (k === 'nets') L.good(k, e + L.n(3, 8), v, 3, 1, 2.4, L.n(-0.4, 0.4));
    else L.good(k, e + L.n(2.4, 7), v, 2.6, 1.5, 1.6, L.r() < 0.5 ? 0 : Math.PI / 2);
  }
  L.line('concrete', [[e, (v0 + v1) / 2], [F.W - 0.6, (v0 + v1) / 2]]);
}

/** Along the street between the stores. */
function storeLane(F: Front): boolean {
  const { L } = F;
  if (!F.street) return false;
  const V = L.n(58, 96);
  if (!F.claim(V)) return false;
  F.ground(V, F.kind, [], 'chain');
  L.to(0, 3, 14, { hw: 3.7 });
  // (Something always stands in it, now on one side, now on the other.)
  let s = L.r() < 0.5 ? 1 : -1;
  for (let v = L.n(16, 24); v < V - 13; v += L.n(21, 30), s = -s) {
    L.to(-s * 1.15, v - 6, 26, { hw: 3.2 }).to(-s * 1.15, v + 6, 26);
    const k = pick(['crates', 'cart', 'drums', 'cart'], L.r());
    L.good(k, s * (STREET - 1), v, k === 'cart' ? 2 : 1.6, k === 'cart' ? 2.2 : 1.5, k === 'cart' ? 5 : 2.6);
    if (L.r() < 0.5) L.things(pick(['barrels', 'boxes', 'sacks'] as const, L.r()), s * (STREET - 0.8), v + 3.4, 3);
  }
  L.to(0, V - 3, 20, { hw: 3.7 });
  stores(F, STREET, 0.4, F.W - STRIP, V - 0.4);
  stores(F, -F.I + 1, 0.4, -STREET, V - 0.4);
  strip(F, 0, V);
  return F.leave(0, V);
}

/** From the street out to the water or back, by the gap between two stores, or through one. */
function through(F: Front, store: boolean): boolean {
  const { L } = F;
  const to = F.street ? F.W - LANE_U : -(L.n(46, 56) - F.W);
  // (On the waterfront F.W is LANE_U: back to where the street was, or a new one.)
  const far = Math.abs(to);
  const dir = Math.sign(to);
  if (far < 30 || (dir < 0 && F.I < far + 9)) return false;
  // Where the stores begin and end, as u.
  const [p, q] = F.street ? [STREET, F.W - STRIP] : [to + STREET, F.W - STRIP];
  const r = store ? L.n(10, 11.4) : L.n(8.6, 10.4);
  const lane = store ? L.n(8.5, 11) : 5;
  const a = L.n(17, 24) + lane - 5;
  const V = a + lane + L.n(14, 24);
  if (!F.claim(V)) return false;
  const deep = q - p;
  let b: ReturnType<Lay['hall']> | null = null;
  if (store) {
    b = L.hall(p, a - lane, q, a + lane, L.n(12, 16), { type: 'quaystore', look: 'brick', roof: 'gable', plain: true }, L.r() < 0.5 ? 'cobbles' : 'slab');
  }
  F.ground(V, F.kind, [], 'chain');
  if (b) L.on = b.p;
  L.to(0, 3, 14, { hw: 3.7 });
  // (Wide at the doors: the camera comes round the corner after the car.)
  L.to(0, a, r, { hw: store ? 5.3 : 3.4 });
  if (store) L.call('hall', 'THROUGH STORE', 12, deep);
  // Over its raised floor: a ramp up inside the door, one down before the next.
  const H = store && deep > 21 && L.r() < 0.75 ? L.n(0.95, 1.25) : 0;
  if (H && b) {
    const [u0, u1] = [p + 1.2, q - 1.2];
    const run = H / 0.135;
    F.turned(0, a, 90, () => {
      // (Here v runs on along +u.)
      const kind: FloorKind = b!.floors![0].kind;
      const half = Math.min(lane - 1.4, 5.4);
      L.ramp(-half, u0, half, u0 + run, 0, H, 'plate', b!.id);
      L.into(b!, -half, u0, half, u0 + run, 0, H);
      L.deck(-half, u0 + run, half, u1 - run, H, kind, b!.id);
      L.into(b!, -half, u0 + run, half, u1 - run, H, H, 'plate');
      L.ramp(-half, u1 - run, half, u1, H, 0, 'plate', b!.id);
      L.into(b!, -half, u1 - run, half, u1, H, 0);
      for (const s of [-1, 1]) {
        line3(L, s * (half - 0.2), u0, u0 + run, 0, H);
        L.line('rail', [[s * (half - 0.2), u0 + run], [s * (half - 0.2), u1 - run]], H);
        line3(L, s * (half - 0.2), u1 - run, u1, H, 0);
        L.line('concrete', [[s * half, u0 + 0.2], [s * (lane - 0.3), u0 - 0.4]]);
        L.line('concrete', [[s * half, u1 - 0.2], [s * (lane - 0.3), u1 + 0.4]]);
      }
    });
    const seq: [number, number][] = [[u0, 0], [u0 + run, H], [u1 - run, H], [u1, 0]];
    for (const [u, up] of dir > 0 ? seq : seq.reverse()) L.to(u, a, 12, { up, hw: 3.6 });
  } else if (store) {
    for (const s of [-1, 1]) if (lane > 8) for (let u = p + 5; u < q - 4; u += L.n(5, 8)) L.good(pick(['crates', 'drums', 'pallets', 'spools'], L.r()), u, a + s * (lane - 1.6), 2.6, 1.5, 1.6);
  }
  L.to(to, a, r, { up: 0, hw: store ? 5.3 : 3.4 });
  L.to(to, V - 2, 14, { hw: 3.7 });
  // Stores beside the gap, the street's far side, and whatever is left of street and strip shut off.
  const gap = store ? lane : 5;
  if (a - gap > 7) stores(F, p, 0.4, q, a - gap - 0.05);
  if (V - a - gap > 7) stores(F, p, a + gap + 0.05, q, V - 0.4);
  stores(F, -F.I + 1, 0.4, (F.street ? 0 : to) - STREET, V - 0.4);
  // (The arm of the street and of the waterfront that lead nowhere.)
  const street = F.street ? 0 : to;
  const [on, off] = F.street ? [a + 6.5, a - 6.5] : [a - 6.5, a + 6.5];
  L.line(pick(['concrete', 'chain'] as const, L.r()), [[street - STREET, on], [street + STREET, on]]);
  L.good('cart', street + 2, on + (F.street ? 5 : -5), 2, 2.2, 5, L.n(-0.3, 0.3));
  L.good('crates', street - 2.6, on + (F.street ? 6 : -6), 2.6, 1.5, 1.6);
  L.line(pick(['concrete', 'chain'] as const, L.r()), [[F.W - STRIP, off], [F.W - 0.6, off]]);
  L.good('boatup', F.W - 8, off + (F.street ? -7 : 7), 2.6, 2.9, 8, L.n(-0.3, 0.3));
  if (L.r() < 0.6) L.good('quaycrane', F.W - 3.2, off + (F.street ? -2.6 : 2.6), 3, 9, 3, seaward(L));
  F.street = !F.street;
  return F.leave(to, V);
}

/** Along the water between bollards, boats and what was landed. */
function waterfront(F: Front): boolean {
  const { L } = F;
  if (F.street) return false;
  const V = L.n(76, 112);
  if (!F.claim(V)) return false;
  F.ground(V, F.kind, [], 'chain');
  const back = F.W - STRIP;
  L.to(0, 3, 14, { hw: 3.7 });
  let s = L.r() < 0.5 ? 1 : -1;
  for (let v = L.n(18, 24); v < V - 15; v += L.n(23, 31), s = -s) {
    // (On the water side a crane or a stack, on the other side boats laid up and carts.)
    L.to(-s * 1.7, v - 5, 20, { hw: 3.2 }).to(-s * 1.7, v + 5, 20);
    if (s > 0) L.r() < 0.6 ? L.good('quaycrane', F.W - 3.2, v, 3.2, 9, 3.2, seaward(L)) : L.good('crates', F.W - 3.6, v, 2.6, 3, 3.2);
    else L.r() < 0.6 ? L.good('boatup', back + 2.1, v, 2.6, 2.9, 8, 0) : L.good('cart', back + 1.8, v, 2, 2.2, 5);
    if (L.r() < 0.5) L.things(pick(['barrels', 'crates', 'sacks'] as const, L.r()), s * 4.4, v + 6, 3);
  }
  L.to(0, V - 3, 20, { hw: 3.7 });
  stores(F, back - L.n(20, 27), 0.4, back, V - 0.4);
  const rear = back - 30;
  if (rear > -F.I + 12) stores(F, Math.max(-F.I + 1, rear - 24), 0.4, rear, V - 0.4);
  return F.leave(0, V);
}

/** Over a canal by a humped bridge. */
function canalBridge(F: Front): boolean {
  const { L } = F;
  const wide = L.n(9, 13);
  const H = L.n(1.1, 1.5);
  const run = H / 0.125;
  const a = L.n(8, 14) + run;
  const V = a + wide + run + L.n(9, 15);
  const back = -Math.min(F.I - 6, L.n(16, 26));
  if (!F.claim(V, -20)) return false;
  const [c0, c1] = [a, a + wide];
  F.ground(V, F.kind, [[back, c0, F.W, c1]], null);
  L.wets.push(L.rect(back, c0, F.W, c1));
  const half = 4.2;
  // Its banks: walls down to the water, chains, the bridge between them.
  for (const [v, s] of [[c0, -1], [c1, 1]] as const) {
    F.edge([[back, v], [F.W, v]], null);
    for (const [p, q] of [[back + 0.3, -half - 0.3], [half + 0.3, F.W - 0.5]]) if (q - p > 1) L.line('chain', [[p, v + s * 0.55], [q, v + s * 0.55]]);
  }
  F.edge([[back, c0], [back, c1]], null);
  L.line('chain', [[back - 0.5, c0 - 0.5], [back - 0.5, c1 + 0.5]]);
  F.edge([[F.W, 0], [F.W, c0]], null);
  F.edge([[F.W, c1], [F.W, V]], null);
  L.line('chain', [[F.W - 0.55, 0], [F.W - 0.55, c0 - 0.55]]);
  L.line('chain', [[F.W - 0.55, c1 + 0.55], [F.W - 0.55, V]]);
  L.call('narrows', 'OVER BRIDGE', 14, run * 2 + wide);
  L.ramp(-half, a - run, half, a, 0, H, 'cobbles');
  L.deck(-half, c0, half, c1, H, 'cobbles');
  L.ramp(-half, c1, half, c1 + run, H, 0, 'cobbles');
  for (const s of [-1, 1]) {
    const e = s * (half - 0.2);
    L.wall([[s * half, a - run], [s * half, a]], [0, H], [0, 0]);
    L.wall([[s * half, c1], [s * half, c1 + run]], [H, 0], [0, 0]);
    line3(L, e, a - run + 0.6, a, 0, H);
    L.line('rail', [[e, a], [e, c1]], H);
    line3(L, e, c1, c1 + run - 0.6, H, 0);
  }
  L.to(0, 3, 14, { hw: 3.7, up: 0 }).to(0, a - run, 14, { up: 0, hw: 3.3 }).to(0, c0, 14, { up: H }).to(0, c1, 14, { up: H }).to(0, c1 + run, 14, { up: 0 }).to(0, V - 2, 14, { hw: 3.7 });
  // Boats lie in the canal.
  for (const u of [back + 9, F.W - 9]) if (Math.abs(u) > 13) L.good('barge', u, (c0 + c1) / 2, 4, 2.2, 13, Math.PI / 2, -3.2, false);
  const [p, q] = F.street ? [STREET + 1, F.W - STRIP] : [F.W - STRIP - 24, F.W - STRIP];
  if (c0 > 12) stores(F, p, 0.4, q, c0 - 3.5);
  if (V - c1 > 12) stores(F, p, c1 + 3.5, q, V - 0.4);
  if (F.street) {
    stores(F, -F.I + 1, 0.4, -STREET - 1, c0 - 3.5);
    stores(F, -F.I + 1, c1 + 3.5, -STREET - 1, V - 0.4);
  }
  return F.leave(0, V);
}

/** One of the general spaces, only on the street. */
const onStreet = (name: string): HarborSpace => {
  const q = inland(name);
  return { ...q, put: (F) => F.street && q.put(F) };
};

// ---------------------------------------------------------------- all of them
export const HARBOR_SPACES: Record<string, HarborSpace> = {
  ...STACK_SPACES,
  boxLanes: { len: 130, W: 52, I: 22, put: boxLanes },
  craneApron: { len: 270, W: 54, I: 20, put: craneApron },
  boxGate: { len: 76, put: boxGate },
  boxRamp: { len: 100, put: boxRamp },
  boxCanyon: { len: 180, put: boxCanyon },
  storeLane: { len: 66, W: 36, I: 14, put: storeLane },
  throughGap: { len: 80, put: (F) => through(F, false) },
  throughStore: { len: 86, put: (F) => through(F, true) },
  waterfront: { len: 84, put: waterfront },
  canalBridge: { len: 56, I: 22, put: canalBridge },
  archway: onStreet('archway'),
  columnHall: onStreet('columnHall'),
  mezzanine: onStreet('mezzanine'),
  dockHall: onStreet('dockHall'),
  longHall: inland('longHall'),
  twoHalls: inland('twoHalls'),
  craneBay: inland('craneBay'),
  dockRow: inland('dockRow'),
  sway: inland('sway'),
  kicker: inland('kicker'),
  ...DOCK_SPACES,
  ...SHIP_SPACES,
  ...BASIN_SPACES,
};

/** Rails for the cranes along a stretch of the quay, flat in its paving, a buffer at either end. */
export function craneRails(F: Front, W: number, v0: number, v1: number): void {
  const { L } = F;
  // (In lengths, each drawn where it lies.)
  const n = Math.max(1, Math.round((v1 - v0) / 60));
  for (const u of [W - 4, W - 4 - F.gauge])
    for (let i = 0; i < n; i++) L.good('craneway', u, v0 + ((i + 0.5) * (v1 - v0)) / n, 1.1, i === 0 || i === n - 1 ? 0.12 : 0.11, (v1 - v0) / n, n === 1 ? 0 : i === 0 ? Math.PI : 0, 0, false);
}

/** Free stretches of the quay from 0 to V, at least `least` m long. */
export function gaps(F: Front, V: number, least: number): [number, number][] {
  const out: [number, number][] = [];
  let v = 6;
  for (const [a, b] of [...F.busy].sort((p, q) => p[0] - q[0]).concat([[V - 6, V]])) {
    if (a - v >= least) out.push([v, a]);
    v = Math.max(v, b);
  }
  return out;
}

/** What is afloat along the free quay and out in the basin. */
export function afloat(F: Front, W: number, V: number, list: [string, number, [number, number, number]][], every: [number, number]): void {
  const { L } = F;
  for (const [a, b] of gaps(F, V, 14))
    for (let v = a + L.n(2, 10); ; ) {
      const [k, , [w, h, d]] = pick2(list, L.r());
      if (v + d > b) break;
      L.good(k, W + 0.7 + w / 2, v + d / 2, w, h, d, L.r() < 0.5 ? 0 : Math.PI, -3.2, false);
      v += d + L.n(...every);
    }
}
const pick2 = <T extends [string, number, unknown]>(l: T[], q: number): T => {
  let at = q * l.reduce((s, e) => s + e[1], 0);
  for (const e of l) if ((at -= e[1]) < 0) return e;
  return l[l.length - 1];
};

/** The mole out in the water with its light, buoys, a boat or two under way: what closes the view. */
export function offing(F: Front, W: number, V: number): void {
  const { L } = F;
  const n = Math.max(1, Math.round(V / 420));
  for (let i = 0; i < n; i++) {
    const d = L.n(70, 130);
    const v = V * ((i + L.n(0.25, 0.75)) / n);
    const turn = L.r() < 0.5 ? 0 : Math.PI;
    if (F.piers.some(([a, b]) => v + d / 2 + 14 > a && v - d / 2 - 14 < b)) continue;
    L.good('mole', W + 74, v, 9, 4, d, turn, -3.2, false);
    if (i === 0) L.good('light', W + 74, v + (turn ? -1 : 1) * (d / 2 - 4), 6, 17, 6, 0, 0.4, false);
  }
  for (let v = L.n(10, 60); v < V; v += L.n(70, 130)) if (!F.piers.some(([a, b]) => v > a - 12 && v < b + 12)) L.good('buoy', W + L.n(48, 62), v, 2, 3.4, 2, 0, -3.2, false);
}

const terminalFront: HarborPlan = {
  great: 'craneApron',
  W: [64, 104],
  I: [26, 46],
  store: (F, u0, v0, u1, v1) => yardOf(F.L, u0, v0, u1, v1, [2, 4]),
  dress(F, V) {
    const { L } = F;
    const W = F.L.cur ? wOf(F) : 0;
    for (const [a, b] of F.berths) {
      const d = Math.min(b - a, L.n(118, 168));
      L.good('cargo', W + 2.2 + 13, (a + b) / 2, 26, 17, d, L.r() < 0.5 ? 0 : Math.PI, -3.2);
      craneRails(F, W, a, b);
    }
    // More cranes and ships where there is room for them.
    for (const [a, b] of gaps(F, V, 120)) {
      const d = Math.min(b - a - 12, 150);
      const m = (a + b) / 2;
      L.good('cargo', W + 15.2, m, 26, 17, d, L.r() < 0.5 ? 0 : Math.PI, -3.2);
      craneRails(F, W, m - d / 2, m + d / 2);
      for (const s of [-1, 1]) L.good('sts', W - 4 - F.gauge / 2, m + s * d * L.n(0.14, 0.3), F.gauge, 34, 15.5, seaward(L));
      F.busy.push([m - d / 2 - 4, m + d / 2 + 4]);
    }
    afloat(F, W, V, [['tug', 2, [7, 9, 22]], ['barge', 2, [8, 3.4, 34]]], [16, 60]);
    offing(F, W, V);
  },
};

/** The quay's edge in the front's own frame (`F.along`). */
export const wOf = (F: Front): number => F['W0'];

const brickFront: HarborPlan = {
  great: 'throughStore',
  W: [48, 62],
  I: [44, 58],
  store: (F, u0, v0, u1, v1) => stores(F, u0, v0, u1, v1),
  home: (F) => F.street || (F.L.used.push('throughGap'), through(F, false)),
  dress(F, V) {
    const W = wOf(F);
    afloat(F, W, V, [['cutter', 3, [5, 11, 15]], ['barge', 2, [6, 2.6, 21]], ['tug', 1.4, [7, 9, 22]], ['dinghy', 2, [2.2, 1.1, 5.4]]], [3, 22]);
    offing(F, W, V);
  },
};

/** What makes each kind of harbor. */
export const FRONTS: Partial<Record<SiteKind, HarborPlan>> = { terminal: terminalFront, drydock: drydockFront, brickquay: brickFront, ship: shipFront };

export type { Box };
