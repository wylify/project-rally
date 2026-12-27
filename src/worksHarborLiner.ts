// The large ships one drives through (docs/industry-handover/s5.md): a wide
// ro-ro ferry with one or two car decks under its open one, and a cargo ship
// with a hold under its weather deck. Aboard the way goes from end to end three
// times, turns about at bow and stern, and changes decks by ramps as long as the
// law of the land allows (13 %).
//
// All of it is laid out from the ship's low door (`w` = 0 on) to its high end,
// where a long bridge comes down from the open deck. Which of the two the car
// comes to first is up to the seed: then the same way is driven the other way.
//
// The ship is one building of type 'ferry' with its decks as floors; what one
// sees of it are goods (siteKitHarborLiner.ts), piece by piece.
//
// Every ship has two or three jumps (docs/industry-handover/s6.md), all of them such
// that a slow car rolls through: over what is parked on the open deck, planks lashed
// across it; over the cargo lift, stopped just below the deck; off the last ramp's lip
// on to the open deck; off the ship's own ramp on to the pier.

import { offWay } from './worksHarbor';
import type { Front, HarborSpace } from './worksHarbor';
import { EASE, pick, tilt } from './worksLay';
import { CASE, KICK, LANE, LEAP, LOW, ROOFS, UNDER } from './worksHarborGoods';
import { carsOn } from './worksHarborShip';
import { line3 } from './worksHarborSpaces';

/** How far the deck over a ramp is open beyond its foot. */
const SKY = 10;
/** Slope of the ramps. */
export const GRADE = 0.13;
/** How far the bow reaches out beyond the decks. */
export const BOW = 23;
/** How far a ramp's lip stands over the deck it leads to, and the one a car leaves the ship by over the pier. */
const LIP = 0.36;
export const OFF = 1.55;
/** Room to come down on the pier and to brake for the corner there (m). */
export const LAND = 46;
/** How far below the deck the cargo lift has stopped. */
/** Half a stern door is this wide between its lead-in rails, as src/worksClose.ts cuts it. */
export const DOOR = 4.05;
const PIT = 0.7;

/** Way points at the lip of a leap over water: whoever falls short is set back far enough to try again (sites.ts `runups`). */
export const OVER_WATER = new WeakMap<object, number[]>();

/**
 * Fills a deck from (u0, w0) to (u1, w1) with rows of vehicles or with containers and crates, wherever that
 * leaves the way `l` free. `set` puts one down.
 */
export function stowed(L: Front['L'], k: 'cars' | 'cargo', l: [number, number][], u0: number, w0: number, u1: number, w1: number, set: (k: string, u: number, w: number, W: number, H: number, D: number) => void): void {
  const off = (u: number, w: number, a: number, b: number): number => {
    let least = Infinity;
    for (let i = 1; i < l.length; i++) {
      const [p, q] = [l[i - 1], l[i]];
      const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1])));
      for (let j = 0; j <= n; j++) least = Math.min(least, Math.hypot(Math.max(0, Math.abs(p[0] + ((q[0] - p[0]) * j) / n - u) - a), Math.max(0, Math.abs(p[1] + ((q[1] - p[1]) * j) / n - w) - b)));
    }
    return least;
  };
  const cars: [string, number, number, number][] = [['truck', 2.6, 3.5, 9.4], ['car', 1.8, 1.45, 4.4], ['car', 1.8, 1.45, 4.4], ['boxtruck', 2.6, 3.5, 9.4], ['flatbed', 2.6, 3.5, 9.4], ['car', 1.8, 1.45, 4.4]];
  const cargo: [string, number, number, number][] = [['boxes', 2.44, 5.2, 12.2], ['crates', 2.3, 1.6, 2.3], ['boxes', 2.44, 2.6, 12.2], ['crates', 2.3, 1.6, 2.3]];
  const n = Math.floor((u1 - u0) / 3.05);
  for (let c = 0; c < n; c++) {
    const u = u0 + ((c + 0.5) * (u1 - u0)) / n;
    for (let w = w0; w < w1 - 2; ) {
      const [g, W, H, D] = pick(k === 'cars' ? cars : cargo, L.r());
      if (w + D <= w1 && off(u, w + D / 2, W / 2, D / 2) > 5.1) set(g, u, w + D / 2, W, H, D), (w += D + (k === 'cars' ? L.n(0.9, 1.6) : 0.4));
      else w += 1.2;
    }
  }
}

export type Lead = [number, number, number];
/** Rails that lead to a door, which is narrower than the ramp behind it: nobody runs into the corner beside it. As long as the way leaves room. */
export function leadIn(L: Front['L'], leads: Lead[], v: (m: number) => number): void {
  for (const [from, u, side] of leads)
    for (const m of [10, 7, 4.5]) {
      const e = u + side * DOOR;
      if (Math.abs(from - e) < 0.5) break;
      const pts: [number, number][] = [[from, v(m)], [e, v(1.4)], [e, v(-0.3)]];
      const clear = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1].every((t) => { const p = L.at(from + (e - from) * t, v(m + (1.4 - m) * t)); return offWay(L, p.x, p.z) > DOOR - 0.1; });
      if (!clear) continue;
      L.line('rail', pts, LOW);
      break;
    }
}

/** Lays the way of a ship, given from her low door on, in the order it is driven, with its calls and jumps. `wet`: the call of a leap over water. */
export function emit(L: Front['L'], way: Pt[], up: boolean, v: (w: number) => number, wet: string): void {
  const leapt: number[] = [];
  for (const q of up ? way : way.reverse()) {
    const c = up ? q.call : q.back;
    if (c) L.call(...c);
    L.to(q.u, v(q.w), q.r, { hw: q.hw, up: q.y });
    if (!q.lip) continue;
    const far = q.lip === wet;
    L.calls.push({ at: L.pts.length - 1, before: far || q.lip.startsWith('LARGE') ? 48 : 26, kind: 'jump', text: `${q.lip}, KEEP STRAIGHT`, length: 24 });
    L.jumps.push(L.pts.length - 1);
    if (far) leapt.push(L.pts.length - 1);
  }
  OVER_WATER.set(L, leapt);
}

type Say = ['ramp' | 'hall' | 'narrows', string, number, number];
/** A point of the way, `w` from the ship's low door on. `lip`: a jump begins here for whoever comes from the low end (1) or from the high one (-1). */
export interface Pt { u: number; w: number; r: number; hw: number; y: number; call?: Say; back?: Say; lip?: string }

/** A stretch of the open deck taken by something to leap over: from w0 to w1, the lip at `lip`, clear of all else from c0 to c1. */
interface Leap { k: 'cars' | 'lift'; w0: number; w1: number; c0: number; c1: number; len: number }

function liner(F: Front, decks: 2 | 3, cargo = false): boolean {
  const { L } = F;
  const W = F.W;
  const up = L.r() < 0.5;
  // (Driven downward she has room for one jump on the open deck: the second is off the stern.)
  /** A ferry has ramps from deck to deck, or winds up through all of them at her stern. */
  const winds = !cargo && L.r() < 0.5;
  const side = L.r() < 0.45 && up && !winds && !cargo;
  /** One long jump, for which she is a little longer. */
  const big = (decks === 2 || winds || !up) && L.r() < 0.42;
  const B = cargo ? L.n(33, 36) : winds ? L.n(36.6, 38.4) : L.n(34, 38);
  const S = cargo ? 6.1 : 5.6;
  const long = big && up ? L.n(178, 188) : decks === 3 ? L.n(152, 180) : L.n(136, 160);
  const X = B / 2 - LANE;
  const wall = B / 2 - 0.9;
  const run = S / GRADE;
  /** (Upward the last ramp ends in a lip: as steep as the others, so a little longer.) */
  const crest = up && !winds && L.r() < 0.72;
  const last = crest ? (S + LIP) / 0.128 : run;
  const top = LOW + S * (decks - 1);
  /** The first lane and the last is on this side of the ship (+1: out to sea). */
  const s: 1 | -1 = side || L.r() < 0.5 ? 1 : -1;
  const off = side || L.r() < 0.6 ? 1.4 : L.n(9, 18);
  const uc = W + off + B / 2;
  const out = uc + B / 2 + 1.5;
  const ts = side ? L.n(21, 30) : 0;
  /** Off the ship by a lip over the pier: at the high end or at the low one. */
  const leapOff = L.r() < 0.6 || !crest;

  // ---- along the front, from the ship's low end on
  const R = 13;
  const offLow = leapOff && !up && !side;
  const offHigh = leapOff && up;
  /** That lip lies out over the water, a good way short of the pier. */
  const wet = (offLow || offHigh) && L.r() < 0.3;
  const gulf = wet ? L.n(11, 13.5) : 0;
  const [land, lipY, kick] = wet ? [62, 2.9, 15] : [LAND, OFF, offLow ? 13 : 8];
  const a = side ? L.n(8.5, 18) + ts : offLow ? L.n(18, 30) : L.n(20, 40);
  const link = 14;
  // (The lip stands well over the pier, not over its edge.)
  const lipLow = a + land + gulf;
  const s0 = side ? a - ts : offLow ? lipLow + kick : a + 16 + link;
  const [p0, p1] = [a - 14, wet && offLow ? a + land : offLow ? s0 - 7.5 : a + 16];
  const s1 = s0 + long;
  /** A level bridge over the bow, then the long ramp down. */
  const b1 = s1 + BOW + 1.5;
  /** (To a little above the pier, whence it rises to the lip.) */
  const dip = wet ? 1.3 : OFF - 0.2;
  const down = offHigh ? (top - dip) / GRADE : top / GRADE;
  const lipHigh = b1 + down + kick;
  const q0 = wet && offHigh ? lipHigh + gulf : b1 + 4;
  const e = offHigh ? lipHigh + gulf + land : b1 + down + 6 + R;
  const q1 = e + 14;
  const V = q1 + L.n(8, 14);
  if (V > 560 || !L.claim(-F.I, 0, W, V, -20, 70) || !L.claim(W, 0, uc + B / 2 + 44, V, -20, 70)) return false;
  const v = (w: number) => (up ? w : V - w);
  const rot = up ? 0 : Math.PI;
  const to = pick([0, L.n(-F.I * 0.4, 8), L.n(8, Math.max(9, W - 34)), -L.n(F.I * 0.3, F.I - 13)], L.r());
  /** Where the quay's road runs at the low end and at the high one. */
  const [uLow, uHigh] = up ? [0, to] : [to, 0];
  const pts = (l: [number, number][]) => { const q = l.map(([u, w]): [number, number] => [u, v(w)]); return up ? q : q.reverse(); };
  const line = (kind: 'rail' | 'concrete' | 'chain', l: [number, number][], y: number | number[] = 0) => L.line(kind, l.map(([u, w]) => [u, v(w)]), y);
  const deck = (u0: number, w0: number, u1: number, w1: number, y: number, id: number) => L.deck(Math.min(u0, u1), Math.min(v(w0), v(w1)), Math.max(u0, u1), Math.max(v(w0), v(w1)), y, 'plate', id);
  const ramp = (u0: number, w0: number, u1: number, w1: number, y0: number, y1: number, id = -1) => L.ramp(Math.min(u0, u1), v(w0), Math.max(u0, u1), v(w1), y0, y1, 'plate', id);
  const good = (k: string, u: number, w: number, W_: number, H: number, D: number, y = 0, solid = false, turn = 0) => L.good(k, u, v(w), W_, H, D, rot + turn, y, solid);

  // ---- quay and piers
  F.ground(V, F.kind, [], null);
  const on = L.on;
  if (!side) L.pad(W, Math.min(v(p0), v(p1)), out, Math.max(v(p0), v(p1)), F.kind);
  L.pad(W, Math.min(v(q0), v(q1)), out, Math.max(v(q0), v(q1)), F.kind);
  L.on = on;
  const half = 4.7;
  const uA = uc + s * X;
  if (side) {
    F.edge(pts([[W, 0], [W, a - half - 0.4]]), 'chain');
    F.edge(pts([[W, a - half - 0.4], [W, a + half + 0.4]]), null);
    F.edge(pts([[W, a + half + 0.4], [W, q0]]), 'chain');
  } else {
    F.edge(pts([[W, 0], [W, p0]]), 'chain');
    F.edge(pts([[W, p0], [out, p0], [out, p1]]), 'concrete');
    F.edge(pts([[W, p1], [out, p1]]), null);
    for (const [m0, m1] of [[W + 0.4, uA - half], [uA + half, out - 0.5]]) if (m1 - m0 > 0.5) line('concrete', [[m0, p1 - 0.5], [m1, p1 - 0.5]]);
    F.edge(pts([[W, p1], [W, q0]]), 'chain');
  }
  F.edge(pts([[W, q0], [out, q0]]), null);
  line('concrete', [[W + 0.4, q0 + 0.5], [uA - half - 0.4, q0 + 0.5]]);
  line('concrete', [[uA + half + 0.4, q0 + 0.5], [out - 0.5, q0 + 0.5]]);
  F.edge(pts([[out, q0], [out, q1], [W, q1]]), 'concrete');
  F.edge(pts([[W, q1], [W, V]]), 'chain');

  // ---- the ship: its decks, with the wells the ramps go up through
  const floors = Array.from({ length: decks }, (_, i) => ({ y: LOW + S * i, kind: 'plate' as const }));
  // (Not a working hall: those get a crane under their roof.)
  const b = L.building(uc - B / 2, Math.min(v(s0), v(s1)), uc + B / 2, Math.max(v(s0), v(s1)), top - 0.12, { type: 'ferry', look: 'steel', roof: 'flat', storeys: 1, plain: true, working: false, care: 0.9, floors });
  const paint = L.seed();
  const ch = paint % 3;
  const own = (n = 1) => { for (let i = 1; i <= n; i++) L.goods[L.goods.length - i].seed = paint; };
  /** Turning points at the two ends, and how far the casing reaches where the way goes round it. */
  const [tN, tF] = [6.6, long - 6.6];
  const [cN, cF] = [tN + 10, tF - 10];
  /** Ramp one: on the second lane, from the lowest deck up toward the low end. */
  const [r0, r1] = [cF - 5, cF - 5 - (decks === 2 ? last : run)];
  /** Ramp two (three decks): on the first lane, up toward the high end. */
  const g0 = L.n(cN + 5, Math.max(cN + 6, long - last - 92));
  const g1 = g0 + last;
  // The winding ramp: hard by the hull on the second lane's side, its middle `turnT` from the stern.
  const [ringR, ringW] = [9, 3.9];
  const ringO = ringR + ringW + 0.25;
  const ringU = uc - s * (wall - ringO);
  const turnT = L.n(29, 38);
  const [ring0, ring1] = [turnT - ringO, turnT + ringO];
  /** The strip beside it, between it and the other side of the ship. */
  const pastU = (ringU + s * ringO + uc + s * wall) / 2;
  const lane = (q: 1 | -1): [number, number] => (q > 0 ? [uc + CASE, uc + wall] : [uc - wall, uc - CASE]);
  // (Open well past the ramp's foot: the camera behind a car on its way down does not have to duck while still high on it.)
  const well: [1 | -1, number, number][] = winds ? [] : [[-s as 1 | -1, r1, r0 + SKY], [s, g0 - SKY, g1]];
  // ---- what there is to leap over on the open deck, and where its upper works leave room
  const d = up ? 1 : -1;
  /** The first lane over the open deck, and where the last ramp's lip throws a car. */
  const [A0, A1] = [winds ? ring1 + 4 : decks === 2 ? cN + 2 : g1 + 3, long - 5];
  const crash: [number, number] | null = !crest ? null : decks === 2 ? [r1 - 27, r1 + 5] : [g1 - 5, g1 + 27];
  /** The middle of the steel ramps: by the casing, so that a lane stays free toward the ship's side. */
  const [k0, k1] = [CASE - 0.3, CASE + 7.3];
  const K = (k0 + k1) / 2;
  const leaps: Leap[] = [];
  /** (Steeper out of a U-turn than for who comes flat out off the bridge.) */
  const HIGH = big ? 2.35 : up ? 2.05 : 1.86;
  const gap = big ? 15.4 + 2.2 * Math.floor(L.r() * 3) : 6.6 + 2.2 * Math.floor(L.r() * 2);
  const SHAPE = { cars: { on: 17, over: gap, out: 9.5, air: big ? 40 : 26 }, lift: { on: 9, over: 11.4, out: 0, air: 17 } };
  {
    // In the order they are driven, each with a run up to it and room to land.
    const order: Leap['k'][] = big || L.r() < 0.5 ? ['cars', 'lift'] : ['lift', 'cars'];
    const from = d > 0 ? A0 : A1;
    // (Out of a U-turn it takes a while to be fast; off the bridge none at all.)
    let at = d > 0 ? (winds ? (big ? 36 : 12) : decks === 2 ? (big ? 58 : 27) : crest ? 31 : 18) : big ? 20 : 9;
    const room = A1 - A0 - (d > 0 ? 0 : decks === 2 ? 24 : 6);
    const most = (big ? 4 : 3) - (crest ? 1 : 0) - (offLow || offHigh ? 1 : 0);
    for (const k of order) {
      const q = SHAPE[k];
      const n = q.on + q.over + q.out;
      if (leaps.length >= most || at + n + q.air > room) continue;
      const spare = Math.min(8, room - at - n - q.air) * L.r();
      const [x, y] = [from + d * (at + spare), from + d * (at + spare + n)];
      // (Off a high ramp a car is near the ceiling sooner.)
      const [c0, c1] = [x + d * (q.on - (big ? 14 : 5)), y + d * 12];
      leaps.push({ k, w0: x, w1: y, c0: Math.min(c0, c1), c1: Math.max(c0, c1), len: n });
      at += spare + n + q.air + 4;
    }
  }
  /** Where a lift opens the deck, in metres from the low end. */
  const pitAt = (q: Leap): [number, number] => {
    const [x, y] = [q.w0 + d * SHAPE.lift.on, q.w1];
    return [Math.min(x, y), Math.max(x, y)];
  };
  /** The upper works: where such a ship has them, or as near to it as the jumps allow. */
  const shut = [...(winds ? [[-1, ring1 + 1.5] as [number, number]] : []), ...leaps.map((q): [number, number] => [q.c0, q.c1]), ...(crash ? [crash] : [])].sort((p, q) => p[0] - q[0]);
  const free: [number, number][] = [];
  {
    let from = cargo ? cN + 1 : decks === 2 ? cN + 1 : 3;
    for (const [p, q] of [...shut, [long - 8, long] as [number, number]]) {
      if (p - from > 15.5) free.push([from, p]);
      from = Math.max(from, q);
    }
  }
  if (!free.length || leaps.length + (crest ? 1 : 0) + (offLow || offHigh ? 1 : 0) < (big ? 1 : 2) || (big && !leaps.some((q) => q.k === 'cars'))) return false;
  const wish = cargo ? cN + 10 : [long - 24, long * 0.55, 24][ch];
  const near = (q: [number, number]) => Math.max(q[0] - wish, wish - q[1], 0) - Math.min(12, q[1] - q[0] - 15) * 0.8;
  const spot = free.reduce((p, q) => (near(q) < near(p) ? q : p));
  const deep = Math.min(spot[1] - spot[0], cargo ? L.n(15, 19.5) : L.n(20, 40));
  const mid = s0 + Math.max(spot[0] + deep / 2, Math.min(spot[1] - deep / 2, wish));
  floors.forEach((f, i) => {
    const hole = i ? well[i - 1] : null;
    /** The lift goes through the open deck only. */
    const pit = i === decks - 1 ? leaps.find((q) => q.k === 'lift') : undefined;
    const kind = i === decks - 1 ? 'shiptop' : 'shipdeck';
    const piece = (u0: number, t0: number, u1: number, t1: number) => {
      if (t1 - t0 < 0.1) return;
      deck(u0, s0 + t0, u1, s0 + t1, f.y, b.id);
      good(cargo && i === 0 ? 'holddeck' : cargo ? 'cargotop' : kind, (u0 + u1) / 2, s0 + (t0 + t1) / 2, u1 - u0, 0.1, t1 - t0, f.y);
      own();
      // (Its underside is the deckhead of the deck below, in the light there.)
      if (i) good('shiphead', (u0 + u1) / 2, s0 + (t0 + t1) / 2, u1 - u0, S, t1 - t0, f.y - S), own();
    };
    if (winds && i) {
      // Whole before and behind the winding ramp, a strip beside it; on the open deck also where it comes out.
      const [p, q] = [uc - B / 2 + 0.3, uc + B / 2 - 0.3];
      const rimS = ringU + s * (ringO + 0.1);
      const beside = s > 0 ? [rimS, q] : [p, rimS];
      piece(p, 0, q, ring0), piece(beside[0], ring0, beside[1], ring1);
      if (i === decks - 1) {
        const inner = ringU - s * (ringR - ringW - 0.1);
        piece(s > 0 ? p : inner, ring0, s > 0 ? inner : q, turnT);
        const [z0, z1] = pit ? pitAt(pit) : [long, long];
        const [m, o] = [uc + s * (k0 - 0.1), uc + s * (k1 + 0.1)].sort((x, y) => x - y);
        piece(p, ring1, q, z0);
        if (pit) piece(p, z0, m, z1), piece(o, z0, q, z1), piece(p, z1, q, long);
      } else piece(p, ring1, q, long);
      return;
    }
    piece(uc - CASE, 0, uc + CASE, long);
    for (const q of [-1, 1] as const) {
      const [m0, m1] = lane(q);
      // (Out to the hull itself: nothing shows between.)
      const [n0, n1] = q > 0 ? [m0, uc + B / 2 - 0.3] : [uc - B / 2 + 0.3, m1];
      const [from, to] = hole && hole[0] === q ? [hole[1], hole[2]] : [long, long];
      const strip = (t0: number, t1: number) => {
        if (!pit || q !== s) return piece(n0, t0, n1, t1);
        const [z0, z1] = pitAt(pit);
        if (z1 < t0 || z0 > t1) return piece(n0, t0, n1, t1);
        const [m, o] = [uc + q * (k0 - 0.1), uc + q * (k1 + 0.1)];
        piece(n0, t0, n1, z0), piece(n0, z1, n1, t1);
        piece(n0, z0, Math.min(m, o), z1), piece(Math.max(m, o), z0, n1, z1);
      };
      strip(0, from), strip(to, long);
    }
  });
  /** Sloping floor from w0 (y0 high) to w1 in the steps of `how`. */
  const slant = (u0: number, u1: number, w0: number, w1: number, y0: number, y1: number, how: readonly [number, number][], id: number) => {
    for (let i = 0; i + 1 < how.length; i++) {
      const [p, q] = [how[i], how[i + 1]];
      const [a0, a1] = [v(w0 + (w1 - w0) * p[0]), v(w0 + (w1 - w0) * q[0])];
      const [h0, h1] = [y0 + (y1 - y0) * p[1], y0 + (y1 - y0) * q[1]];
      const o = L.rect(Math.min(u0, u1), Math.min(a0, a1), Math.max(u0, u1), Math.max(a0, a1));
      tilt(L.floorAt(o, 0, 'plate', id, Math.max(1, Math.round(Math.max(y0, y1) / 5.2))), o, a0 < a1 ? h0 : h1, a0 < a1 ? h1 : h0);
    }
  };
  const climb = (q: 1 | -1, t0: number, t1: number, y: number, lip = false) => {
    const [m0, m1] = lane(q);
    slant(m0, m1, s0 + t0, s0 + t1, y, y + S + (lip ? LIP : 0), lip ? LEAP : EASE, b.id);
    // (Its low end at -z.)
    L.good(lip ? 'shipleap' : y + S > top - 0.1 ? 'shiprise' : 'shipramp', (m0 + m1) / 2, v(s0 + (t0 + t1) / 2), m1 - m0, S + (lip ? LIP : 0), Math.abs(t1 - t0), t1 > t0 ? rot : rot + Math.PI, y, false);
    own();
    // The edge of the well over its foot.
    const w = s0 + t0 + (t1 > t0 ? -SKY - 0.3 : SKY + 0.3);
    line('rail', [[m0, w], [m1, w]], y + S);
  };
  const turns = decks - 1;
  /** On the winding ramp, `q` turned so far: its middle line, or `o` out from it. */
  const wind = (q: number, o = 0): [number, number] => [ringU - s * (ringR + o) * Math.cos(q), s0 + turnT - (ringR + o) * Math.sin(q)];
  if (winds) {
    const at = (q: number) => { const [u, w] = wind(q); return L.at(u, v(w)); };
    const [m, p0, p1] = [L.at(ringU, v(s0 + turnT)), at(0), at(0.1)];
    const from = Math.atan2(p0.x - m.x, p0.z - m.z);
    const on = Math.atan2(p1.x - m.x, p1.z - m.z) - from;
    const turn = Math.sign(Math.atan2(Math.sin(on), Math.cos(on))) * 2 * Math.PI * turns;
    L.spirals.push({ x: m.x, z: m.z, r: ringR, half: ringW, y0: LOW, y1: top, from, turn, kind: 'plate', inside: b.id, p: L.on });
    // (`d`: which side of its own frame it begins at.)
    good('shipwind', ringU, s0 + turnT, ringO * 2, top - LOW, s * (up ? -1 : 1) * L.s < 0 ? 1 : 2, LOW), own();
    const n = 26 * turns;
    for (const o of [ringW - 0.05, -ringW + 0.05]) {
      const q = Array.from({ length: n + 1 }, (_, i) => 0.06 + ((2 * Math.PI * turns - 0.12) * i) / n);
      line('rail', q.map((e) => wind(e, o)), q.map((e) => LOW + ((top - LOW) * e) / (2 * Math.PI * turns)));
    }
    const [edge, inner] = [ringU + s * (ringO + 0.2), ringU - s * (ringR - ringW - 0.2)];
    line('rail', [[edge, s0 + ring0], [edge, s0 + ring1]], LOW);
    line('rail', [[inner, s0 + turnT], [inner, s0 + ring0 - 0.2], [edge, s0 + ring0 - 0.2], [edge, s0 + ring1 + 0.2], [uc - s * wall, s0 + ring1 + 0.2]], top);
  } else {
    climb(-s as 1 | -1, r0, r1, LOW, crest && decks === 2);
    if (decks === 3) climb(s, g0, g1, LOW + S, crest);
  }

  // ---- between the lanes: casing with stairs and engines, or cargo
  const between = (t0: number, t1: number, y: number) => {
    if (!cargo) {
      // (A lounge with its windows on the deck somewhere along it.)
      const n = Math.max(1, Math.round((t1 - t0) / 26));
      const seen = Math.floor(L.r() * n);
      for (let i = 0; i < n; i++) good(i % 3 === seen % 3 ? 'lounge' : 'casing', uc, s0 + t0 + ((i + 0.5) * (t1 - t0)) / n, CASE * 2, S - 0.56, (t1 - t0) / n, y, true), own();
      return;
    }
    // Containers and crates two high, shored between posts; nobody gets through.
    for (let t = t0; t < t1 - 2; ) {
      const d = Math.min(t1 - t, L.r() < 0.3 ? 7 : 12.4);
      if (d > 12) L.good('boxes', uc, v(s0 + t + d / 2), 7.6, 5.2, 12.2, 0, y);
      else for (const u of [-2.6, 0, 2.6]) for (let k = 1.4; k < d - 1; k += 2.7) L.good('crates', uc + u, v(s0 + t + k), 2.3, 1.6, 2.3, 0, y);
      t += d;
    }
    for (const u of [-CASE + 0.15, CASE - 0.15]) line('rail', [[uc + u, s0 + t0], [uc + u, s0 + t1]], y);
  };
  // Before the ramp's upper end the lowest deck is open from side to side: there the way swings right across her.
  const swings = !side && !winds && (cargo || r1 > 58);
  /** Straight from here for the last metres before she is left by a leap; on a cargo ship back on the first lane at `lane1`. */
  const t0_ = offLow ? 12 : 5;
  const lane1 = Math.max(t0_ + 67, r1 - 3);
  between(side ? ts + 7.5 : winds ? ring1 + 2 : swings ? (cargo ? lane1 - 1 : r1 - 4) : 1, cF, LOW);
  if (decks === 3) between(winds ? ring1 + 2 : cN, long - 1, LOW + S);
  if (side) {
    // By the side door: off the way toward the stern, and past the casing on the quay's side.
    line('concrete', [[uc - wall, s0 + ts - 6.2], [uc + wall, s0 + ts - 6.2]], LOW);
    line('concrete', [[uc - wall, s0 + ts + 7], [uc - CASE, s0 + ts + 7]], LOW);
  }

  // ---- the open deck
  const rim = B / 2 - 0.55;
  const open = (w: number, y = top) => line('rail', [[uc - s * rim, w], [uA - s * half, w]], y);
  for (const q of [-1, 1]) line('rail', [[uc + q * rim, s0 + 0.4], [uc + q * rim, s1 - 0.4]], top);
  line('rail', [[uc - rim, s0 + 0.4], [uc + rim, s0 + 0.4]], top);
  open(s1 - 0.4);
  if (rim - X - half > 0.4) line('rail', [[uA + s * half, s1 - 0.4], [uc + s * rim, s1 - 0.4]], top);
  const m0 = winds ? ring1 + 0.2 : decks === 2 ? cN : 1;
  for (const q of [-1, 1]) line('rail', [[uc + q * (CASE - 0.1), s0 + m0], [uc + q * (CASE - 0.1), s1 - 0.6]], top);
  if (decks === 2 && !winds) line('rail', [[uc - CASE + 0.1, s0 + m0], [uc + CASE - 0.1, s0 + m0]], top);
  // Its upper works, the way through under them.
  good('shiptower', uc, mid, B, cargo ? 12 : ch === 1 || L.r() < 0.5 ? 6 : 9, deep, top, true);
  own();
  deck(uc - B / 2, mid - deep / 2, uc + B / 2, mid + deep / 2, top + UNDER + 0.55, b.id);
  // Down the middle, before and behind them.
  for (const [f0, f1] of [[s0 + m0 + 1, mid - deep / 2 - 2.5], [mid + deep / 2 + 2.5, s1 - 3]]) {
    if (f1 - f0 < 6) continue;
    if (cargo) {
      const n = Math.max(1, Math.round((f1 - f0) / 34));
      for (let i = 0; i < n; i++) {
        const [c0, c1] = [f0 + ((f1 - f0) * i) / n, f0 + ((f1 - f0) * (i + 1)) / n];
        if (c1 - c0 < 14) {
          good('deckhouse', uc, (c0 + c1) / 2, 6.4, 3, c1 - c0 - 1, top, true), own();
          continue;
        }
        good('shipcrane', uc, c0 + 2, 4, 15, 3.6, top, true, i === n - 1 || L.r() < 0.5 ? Math.PI : 0);
        own();
        good('hatch', uc, (c0 + c1) / 2 + 2.4, 8, 1.3, c1 - c0 - 7, top, true);
        own();
        if (L.r() < 0.6) L.good('boxes', uc, v((c0 + c1) / 2 + 2.4), 7.6, 2.6 * (L.r() < 0.4 ? 2 : 1), Math.min(24.75, Math.floor((c1 - c0 - 7) / 12.55) * 12.55 - 0.35), 0, top + 1.3);
        else good('shipcrew', uc + L.n(-2, 2), (c0 + c1) / 2 + 2.4 + L.n(-3, 3), 1.6, 1.8, 2.4 + 1.2 * Math.floor(L.r() * 2), top + 1.3);
      }
      continue;
    }
    for (let w = f0; w < f1 - 5; ) {
      const d = Math.min(f1 - w, L.n(9, 19));
      good('deckhouse', uc, w + d / 2, 6.4, L.n(2.7, 3.3), d - 2, top, true);
      own();
      const air = L.n(1, 6);
      // (Somebody at work between two of them, behind the rails.)
      if (air > 3.4 && w + d + air < f1) good('shipcrew', uc + L.n(-2, 2), w + d + air / 2 - 1, 1.6, 1.8, 2.4, top);
      w += d + air;
    }
  }

  // ---- what stands aboard, and the way between it
  const way: Pt[] = [];
  /** Stern doors one leaps out of: from the deck's side at `[0]` to the door about `[1]`, on side `[2]` of it. */
  const leads: Lead[] = [];
  const put = (u: number, w: number, y: number, r = 14, hw = 3.7) => (way.push({ u, w, r, hw, y }), way[way.length - 1]);
  const say = (q: Pt, call: Pt['call'], back: Pt['back']) => ((q.call = call), (q.back = back));
  /** One row of what is parked: `d` m along, by the hull or by the casing. */
  const row = (q: number, w0: number, w1: number, y: number, atHull: boolean) => {
    for (let w = w0; w < w1 - 4; ) {
      const lorry = atHull && L.r() < 0.55;
      const [cw, h, d] = lorry ? [2.6, 3.5, 9.4] : [1.8, 1.45, 4.4];
      if (w + d > w1) break;
      good(lorry ? pick(['truck', 'flatbed', 'boxtruck'], L.r()) : 'car', uc + q * (atHull ? wall - 0.4 - cw / 2 : CASE + 0.5 + cw / 2), w + d / 2, cw, h, d, y, true, L.r() < 0.9 ? 0 : Math.PI);
      w += d + L.n(1, 2.4);
    }
  };
  /**
   * Along lane `q` from w0 to w1 (either way). By turns: weaving past what is parked by the casing and by
   * the hull; flat out between two rows; round a lorry that has not been parked as it should.
   */
  const drive = (q: number, w0: number, w1: number, y: number) => {
    const [len, to] = [Math.abs(w1 - w0), Math.sign(w1 - w0)];
    const n = Math.floor((len - 14) / 27);
    if (n < 1) return;
    const how = L.r();
    if (how < 0.3 && len > 40) {
      const u = uc + q * (X + 0.3);
      put(u, w0 + to * 8, y, 24, 3.4), put(u, w1 - to * 8, y, 24, 3.4);
      row(q, Math.min(w0, w1) + 6, Math.max(w0, w1) - 6, y, false);
      return;
    }
    let near = L.r() < 0.5;
    for (let i = 0; i < n; i++, near = !near) {
      const w = w0 + ((w1 - w0) * (i + 0.5)) / n;
      const d = to * (how < 0.65 ? 5 : 4);
      const u = uc + q * (near ? X - (how < 0.65 ? 1.4 : 2) : X + (how < 0.65 ? 1.4 : 1.9));
      put(u, w - d, y, how < 0.65 ? 24 : 19, how < 0.65 ? 3.4 : 2.9);
      put(u, w + d, y, how < 0.65 ? 24 : 19, how < 0.65 ? 3.4 : 2.9);
      // (On the hull's side by the casing and the other way about.)
      row(q, w - 9, w + 9, y, near);
    }
  };
  /** The open deck's first lane: from jump to jump, what is parked between them. */
  const over = (w0: number, w1: number) => {
    const list = [...leaps].sort((p, q) => p.w0 - q.w0);
    let at = w0;
    for (const q of list) {
      const [lo, hi] = [s0 + Math.min(q.w0, q.w1), s0 + Math.max(q.w0, q.w1)];
      drive(s, at, lo - (d > 0 ? 9 : 24), top);
      jump(q);
      at = hi + (d > 0 ? 24 : 9);
    }
    drive(s, at, w1, top);
  };
  /** The lip of a jump, for whoever comes the way this works is driven. */
  const lipAt = (u: number, w: number, y: number, text: string, hw = 3) => (put(u, w, y, 14, hw).lip = text);
  function jump(q: Leap): void {
    const u = uc + s * K;
    const W_ = k1 - k0;
    const z = SHAPE[q.k];
    const H = q.k === 'cars' ? HIGH : 0.46;
    const at = (m: number) => s0 + q.w0 + d * m;
    const turn = d > 0 ? 0 : Math.PI;
    const things: (() => void)[] = [];
    const lay = (m: number, y: number, hw = 3) => things.push(() => put(u, at(m), y, 24, hw));
    slant(uc + s * k0, uc + s * k1, at(0), at(z.on), top, top + H, KICK, b.id);
    good('kicker', u, at(z.on / 2), W_, H, z.on, top, false, turn);
    lay(-3, top), lay(0, top), lay(z.on * 0.3, top + H * 0.16);
    things.push(() => lipAt(u, at(z.on - 0.5), top + H, q.k === 'cars' ? `${big ? 'LARGE ' : ''}JUMP OVER ${cargo ? 'DECK CARGO' : 'PARKED CARS'}` : cargo ? 'JUMP OVER OPEN HATCH' : 'JUMP OVER CARGO LIFT'));
    if (q.k === 'cars') {
      const [m0, m1] = [z.on + 0.25, z.on + z.over];
      deckOf(at(m0 - 0.25), at(m1), top + ROOFS);
      // (Its own rail keeps cars in the free lane off it.)
      good(cargo ? 'overcargo' : 'overcars', u, at((m0 + m1) / 2), W_, ROOFS, m1 - m0, top, false, turn);
      slant(uc + s * k0, uc + s * k1, at(m1), at(m1 + z.out), top + ROOFS, top, [[0, 0], [1, 1]], b.id);
      good('offramp', u, at(m1 + z.out / 2), W_, ROOFS, z.out, top, false, turn);
      lay(z.on + 1, top + ROOFS), lay(m1, top + ROOFS), lay(m1 + z.out, top), lay(m1 + z.out + 7, top, 3.4);
    } else {
      const [m0, m1] = [z.on, z.on + z.over];
      deckOf(at(m0), at(m1 - 5.4), top - PIT);
      slant(uc + s * (k0 - 0.1), uc + s * (k1 + 0.1), at(m1 - 5.4), at(m1), top - PIT, top, [[0, 0], [1, 1]], b.id);
      // (Its sides hold a car that fell short: the only way out is up the slope ahead.)
      for (const k of [k0 - 0.1, k1 + 0.1]) L.wall([[uc + s * k, v(at(m0))], [uc + s * k, v(at(m1))]], [top - 0.03, top - 0.03], [top - PIT - 0.3, top - PIT - 0.3]);
      good(cargo ? 'openhatch' : 'liftwell', u, at((m0 + m1) / 2), W_, PIT, m1 - m0, top, false, turn);
      lay(m0 + 1, top - PIT), lay(m1 - 5.4, top - PIT), lay(m1, top), lay(m1 + 7, top, 3.4);
    }
    for (const f of d > 0 ? things : things.reverse()) f();
    // A rail along the open side, as far as the ramp and the planks go.
    const edge = uc + s * (k1 - 0.12);
    const far = q.k === 'cars' ? z.on + z.over : z.on;
    // (Its first end turned down into the ramp, as such rails are: nobody runs on to it.)
    const hs: [number, number][] = [[z.on * 0.3 - 2.4, -0.8], [z.on * 0.3 + 0.6, H * 0.16 + 0.05], [z.on, H], ...(q.k === 'cars' ? [[z.on + 0.1, ROOFS], [far, ROOFS]] as [number, number][] : [])];
    line('rail', hs.map(([m]): [number, number] => [edge, at(m)]), hs.map(([, h]) => top + h));
    // Nets either side of where a car flies: nobody goes over the rail.
    const [n0, n1] = [at(1), at(q.len + (q.k === 'cars' && big ? 30 : 12.5))];
    for (const o of [CASE - 0.12, rim]) good('safetynet', uc + s * o, (n0 + n1) / 2, 0.16, 4.2, Math.abs(n1 - n0), top, true);
    L.drops.push(L.rect(uc + s * CASE - (s < 0 ? 12 : 0), Math.min(v(at(z.on)), v(at(q.len + z.air))), uc + s * CASE + (s > 0 ? 12 : 0), Math.max(v(at(z.on)), v(at(q.len + z.air)))));
  }
  function deckOf(w0: number, w1: number, y: number): void {
    // (Right to the edges of the opening: no slit beside it.)
    deck(uc + s * (k0 - 0.1), w0, uc + s * (k1 + 0.1), w1, y, b.id);
  }
  /** The end of a ramp over the pier: a wall under its lip, lights, and room to come down. */
  function endOf(w: number, to: 1 | -1): void {
    const foot = wet ? -1.2 : 0;
    L.wall([[uA - half, v(w)], [uA + half, v(w)]], [lipY, lipY], [foot, foot]);
    for (const q of [-1, 1]) L.wall([[uA + q * half, v(w)], [uA + q * half, v(w + to * 5)]], [lipY, lipY - (wet ? 0.65 : 0.1)], [foot, foot]);
    L.drops.push(L.rect(uA - 7, Math.min(v(w), v(w - to * (gulf + 38))), uA + 7, Math.max(v(w), v(w - to * (gulf + 38)))));
  }
  const off_ = wet ? 'JUMP OVER WATER ON TO PIER' : 'JUMP OFF SHIP ON TO PIER';
  const off2: [number, number][] = wet ? [[0, 0], [0.3, 0.12], [1, 1]] : [[0, 0], [offLow ? 0.4 : 0.35, 0], [1, 1]];
  put(uLow, 3, 0, 14, 4.6);
  put(uLow, a, 0, R, 4.6);
  if (side) {
    // (In by a door in its side, right across to the other lane.)
    const edge = uc - B / 2;
    F.turned(0, v(a), 90, () => {
      L.ramp(-half, W - 12.8, half, edge + 0.2, 0, LOW, 'plate');
      for (const q of [-1, 1]) {
        line3(L, q * (half - 0.2), W - 12.4, edge + 0.4, 0, LOW);
        L.wall([[q * half, W - 12.8], [q * half, W]], [0, LOW * 0.9], [0, 0]);
      }
    });
    // (The sill between ramp and deck.)
    deck(edge + 0.1, a - half, edge + 0.4, a + half, LOW, b.id);
    say(put(W - 12.8, a, 0, 14, 3.9), ['ramp', 'IN BY SIDE DOOR', 22, 16], undefined);
    say(put(edge, a, LOW, 14, 3.7), undefined, ['ramp', 'OUT BY SIDE DOOR', 14, 16]);
    put(uA, s0 + ts, LOW, 10, 3.9);
  } else {
    put(uA, a, 0, R, 4.2);
    if (offLow) {
      // Out through the stern, up a little, and off the end of the ramp.
      put(uA, lipLow - 1.4, 0);
      lipAt(uA, lipLow + 0.6, lipY, off_, 3.7);
      slant(uA - half, uA + half, s0, lipLow, LOW, lipY, off2, -1);
      for (const q of [-1, 1]) line('rail', off2.map(([t]): [number, number] => [uA + q * (half - 0.2), s0 + 0.2 + (lipLow + 1.2 - s0) * t]), off2.map(([, t]) => LOW + (lipY - LOW) * t));
      endOf(lipLow, 1);
      put(uA, s0, LOW);
      leads.push([uc + s * (wall - 0.1), uA, s], [uc + s * (CASE + 0.2), uA, -s]);
    } else {
      ramp(uA - half, p1, uA + half, s0, 0, LOW);
      for (const q of [-1, 1]) line3(L, uA + q * (half - 0.2), v(p1 - 0.4), v(s0 + 0.2), 0, LOW);
      say(put(uA, p1, 0), ['ramp', cargo ? 'RAMP INTO CARGO SHIP' : 'RAMP ON TO FERRY', 24, link], undefined);
      say(put(uA, s0, LOW), undefined, ['ramp', 'OFF SHIP', 14, link]);
    }
  }
  const uB = uc - s * X;
  const text = decks === 3 ? ['UP TO SECOND DECK', 'DOWN TO LOWEST DECK'] : cargo ? ['UP OUT OF HOLD', 'DOWN INTO HOLD'] : ['UP TO OPEN DECK', 'DOWN TO CAR DECK'];
  /** What stands about clear of a stretch of the way `l`, between it and the ship's sides. */
  const stow = (k: 'cars' | 'cargo', l: [number, number][], u0: number, w0: number, u1: number, w1: number, y: number) => stowed(L, k, l, u0, w0, u1, w1, (g, u, w, W_, H, D) => good(g, u, w, W_, H, D, y, true, L.r() < 0.9 ? 0 : Math.PI));
  if (swings) {
    const [t0, t1] = [s0 + t0_, s0 + r1 - 5];
    const uX = uc - s * (X - 1.4);
    // Ferry: in one swing right across her, round a block of what is parked, and back. Cargo: by the gaps in the walls between her holds.
    const [b1_, b2_] = [t0 + 19, t0 + 43];
    const l: [number, number][] = cargo ? [[uA, t0], [uc, b1_ - 3], [uc, b1_ + 3], [uX, b2_ - 4], [uX, b2_ + 4], [uA, s0 + lane1]] : [[uA, t0 + 1], [uX, (t0 + t1) / 2 - 6], [uX, (t0 + t1) / 2 + 6], [uA, t1 + 3]];
    for (const [u, w] of l) put(u, w, LOW, 18, 3.5);
    if (cargo) for (const [t, u] of [[b1_, uc], [b2_, uX]]) {
      const [p, q] = [u - 4.7, u + 4.7];
      for (const [m0, m1] of [[uc - wall, p], [q, uc + wall]]) if (m1 - m0 > 0.4) good('bulkhead', (m0 + m1) / 2, t, m1 - m0, S - 0.56, 0.5, LOW, true), own();
      good('bulkgap', u, t, 9.4, S - 0.56, 0.5, LOW), own();
    }
    stow(cargo ? 'cargo' : 'cars', l, uc - wall + 0.4, s0 + 1.2, uc + wall - 0.4, s0 + r1 + (cargo ? 1 : 4), LOW);
    for (const q of [0.34, 0.66]) L.things(pick(['barrels', 'crates', 'boxes'] as const, L.r()), uc + s * L.n(-3, 5), v(t0 + (t1 - t0) * q), 2, LOW);
    drive(s, l[l.length - 1][1] + 2, s0 + cF - 2, LOW);
  } else if (winds) {
    put(pastU, s0 + 8, LOW, 24, 3.6), put(pastU, s0 + ring1 + 5, LOW, 24, 3.6);
    drive(s, s0 + ring1 + 8, s0 + cF - 2, LOW);
  } else drive(s, s0 + (side ? ts + 16 : 6), s0 + cF - 2, LOW);
  // (Round the ends from hull to hull, as wide as she is: the faster for it.)
  const T = X + 1.9;
  const wideA = uc + s * T;
  const wideB = uc - s * T;
  put(wideA, s0 + tF, LOW, T, 3.7);
  put(wideB, s0 + tF, LOW, T, 3.7);
  if (winds) {
    // Back along the other side, and round and round up to the open deck.
    drive(-s, s0 + cF - 4, s0 + ring1 + 6, LOW);
    const [u0, w0] = wind(0);
    put(u0, w0 + 11, LOW, 24, 3.4);
    say(put(u0, w0 + 4.2, LOW), ['ramp', 'SPIRAL UP TO OPEN DECK', 14, 57 * turns], undefined);
    const k = 8 * turns;
    for (let i = 0; i < k; i++) {
      const q = ((i + 0.5) * Math.PI) / 4;
      const [u, w] = wind(q, ringR / Math.cos(Math.PI / 8) - ringR);
      put(u, w, LOW + ((top - LOW) * (i + 0.5)) / k, ringR, 3.3);
    }
    say(put(u0, w0 - 4.2, top, 24, 3.4), undefined, ['ramp', 'SPIRAL DOWN INTO SHIP', 14, 57 * turns]);
  } else say(put(uB, s0 + r0, LOW), ['ramp', text[0], 12, run], undefined);
  if (winds) {
    // (Up already.)
  } else if (crest && decks === 2) {
    lipAt(uB, s0 + r1 + 0.6, top + LIP, 'JUMP ON TO OPEN DECK', 3.7);
    put(uB, s0 + r1 - 1.4, top);
  } else say(put(uB, s0 + r1, LOW + S), undefined, ['ramp', text[1], 14, run]);
  put(wideB, s0 + tN, winds ? top : LOW + S, T, 3.7);
  put(wideA, s0 + tN, winds ? top : LOW + S, T, 3.7);
  if (winds) {
    put(pastU, s0 + ring0 + 9, top, 24, 3.6), put(pastU, s0 + ring1 - 2, top, 24, 3.6);
    over(s0 + ring1 + 1, s1 - 14);
    row(-s, s0 + ring1 + 4, s1 - 24, top, true);
    row(-s, s0 + ring1 + 4, s1 - 60, top, false);
    if (decks === 3) row(-s, s0 + ring1 + 4, s1 - 30, LOW + S, true), row(s, s0 + ring1 + 4, s1 - 30, LOW + S, false);
  } else if (decks === 3) {
    if (g0 - cN > 30) drive(s, s0 + cN + 2, s0 + g0 - 4, LOW + S);
    say(put(uA, s0 + g0, LOW + S), ['ramp', 'UP TO OPEN DECK', 14, run], undefined);
    if (crest) {
      lipAt(uA, s0 + g1 - 0.6, top + LIP, 'JUMP ON TO OPEN DECK', 3.7);
      put(uA, s0 + g1 + 1.4, top);
    } else say(put(uA, s0 + g1, top), undefined, ['ramp', 'DOWN INTO SHIP', 16, run]);
    over(s0 + (crest ? g1 + 28 : g1 + 4), s1 - 14);
    // (On the other half of it lorries wait.)
    row(-s, s0 + 4, s1 - 60, top, true);
    row(-s, s0 + 4, s1 - 60, top, false);
  } else over(s0 + cN + 2, s1 - 14);
  if (crash) {
    // Nets where that lip throws a car.
    const q = decks === 2 ? -s : s;
    for (const o of [CASE - 0.12, rim]) good('safetynet', uc + q * o, s0 + (crash[0] + crash[1]) / 2, 0.16, 3.6, crash[1] - crash[0] - 4, top, true);
    L.drops.push(L.rect(uc + q * CASE - (q < 0 ? 12 : 0), Math.min(v(s0 + crash[0]), v(s0 + crash[1])), uc + q * CASE + (q > 0 ? 12 : 0), Math.max(v(s0 + crash[0]), v(s0 + crash[1]))));
  }
  // Off the open deck: level over the bow, then by the long ramp down on to the pier.
  say(put(uA, s1, top), up ? ['ramp', offHigh ? 'LONG RAMP DOWN' : 'LONG RAMP DOWN TO QUAY', 10, down] : undefined, undefined);
  deck(uA - half, s1, uA + half, b1, top, -1);
  for (const q of [-1, 1]) line('rail', [[uA + q * (half - 0.2), s1], [uA + q * (half - 0.2), b1]], top);
  put(uA, b1, top);
  const foot = b1 + down;
  const low = offHigh ? dip : 0;
  ramp(uA - half, b1, uA + half, foot, top, low);
  for (const q of [-1, 1]) {
    line3(L, uA + q * (half - 0.2), v(b1), v(foot), top, low);
    if (!offHigh) L.wall([[uA + q * half, v(b1 + down * 0.72)], [uA + q * half, v(foot)]], [top * 0.24, 0], [0, 0]);
  }
  if (offHigh) {
    put(uA, foot, low);
    slant(uA - half, uA + half, foot, lipHigh, low, lipY, off2, -1);
    for (const q of [-1, 1]) line('rail', off2.map(([t]): [number, number] => [uA + q * (half - 0.2), foot + (lipHigh - 1.2 - foot) * t]), off2.map(([, t]) => low + (lipY - low) * t));
    endOf(lipHigh, -1);
    lipAt(uA, lipHigh - 0.6, lipY, off_, 3.7);
    put(uA, lipHigh + 1.4, 0);
  } else say(put(uA, foot, 0), undefined, ['ramp', cargo ? 'LONG RAMP UP TO CARGO SHIP' : 'LONG RAMP UP TO FERRY', 24, down]);
  put(uA, e, 0, R, 4.2);
  put(uHigh, e, 0, R, 4.4);
  put(uHigh, V - 1, 0, 14, 4.6);
  emit(L, way, up, v, wet ? off_ : '');
  leadIn(L, leads, (m) => v(s0 + m));

  // ---- its hull
  for (const q of [-1, 1] as const) {
    const n = Math.round(long / 24);
    // (Its own +x outward; the door is in the piece about it.)
    const piece = (t0: number, t1: number, k: string) => {
      L.good(k, uc + q * (B / 2 - 1), v(s0 + (t0 + t1) / 2), 2, top, t1 - t0, (L.s === q ? Math.PI : 0), 0, false);
      own();
    };
    if (side && q < 0) {
      piece(0, ts - half - 0.6, 'shipside');
      piece(ts - half - 0.6, ts + half + 0.6, 'shipdoor');
      for (let i = 0; i < n - 1; i++) piece(ts + half + 0.6 + ((long - ts - half - 0.6) * i) / (n - 1), ts + half + 0.6 + ((long - ts - half - 0.6) * (i + 1)) / (n - 1), i === (n >> 1) - 1 ? 'shipname' : i && i < n - 3 && !cargo ? 'shipopen' : 'shipside');
    } else for (let i = 0; i < n; i++) piece((long * i) / n, (long * (i + 1)) / n, i === n >> 1 ? 'shipname' : i && i < n - 2 && !cargo ? 'shipopen' : 'shipside');
  }
  good('shiptrim', uc, (s0 + s1) / 2, B, top, long);
  own();
  // (`d` tells on which side of its own frame the door is: 1 closed, 2 at +x, 3 at -x.)
  const left = (up ? -1 : 1) * L.s;
  good('shipstern', uc, s0 + 0.5, B, top, side ? 1 : s * left > 0 ? 2 : 3);
  own();
  good('shipbow', uc, s1 - 0.5, B, top, BOW);
  own();

  // ---- the quay beside it
  for (const w of [(offLow ? p1 : a + 9.5), offHigh ? (wet ? q0 : lipHigh - 4) : e - 9]) line('chain', [[-F.I + 0.6, w], [W - 0.8, w]]);
  line('concrete', [[-F.I + 0.6, a - 9], [uLow - 7.5, a - 9]]);
  line('concrete', [[-F.I + 0.6, e + 9], [uHigh - 7.5, e + 9]]);
  if (a > 22) line('concrete', [[uLow + 7.5, 4], [W - 0.6, 4]]);
  line('concrete', [[uHigh + 7.5, V - 3], [W - 0.6, V - 3]]);
  const lots = (u0: number, w0: number, u1: number, w1: number) => { if (w1 - w0 > 6) carsOn(F, u0, Math.min(v(w0), v(w1)), u1, Math.max(v(w0), v(w1))); };
  const g = s0 + long * 0.55;
  const back = Math.max(9, W - 36);
  L.building(back, Math.min(v(g - 22), v(g + 22)), W - 14, Math.max(v(g - 22), v(g + 22)), 11, { plain: true });
  for (const w of [g - 22, g + 22]) line('concrete', [[W - 14, w], [W - 0.8, w]]);
  lots(8, a + 14, W - 14, g - 25);
  lots(8, g + 25, W - 9, e - 13);
  lots(-F.I + 2, a + 14, -6, e - 13);
  lots(-F.I + 2, 2, uLow - 8, a - 11);
  F.take(0, V);
  F.piers.push([F.v, F.v + V]);
  return F.leave(to, V);
}

export const LINER_SPACES: Record<string, HarborSpace> = {
  linerTwo: { len: 760, W: 46, I: 14, put: (F) => liner(F, 2) },
  linerThree: { len: 900, W: 46, I: 14, put: (F) => liner(F, 3) },
  cargoShip: { len: 760, W: 46, I: 14, put: (F) => liner(F, 2, true) },
};

/** Which ship a port has: a ferry, a cargo ship or an old one being scrapped, the large ones where there is way enough for them. */
export const shipFor = (r: () => number, len: number): string => {
  const [q, p] = [r(), r()];
  if (len < 700) return q < 0.7 ? 'aboard' : 'wreck';
  if (len < 880) return q < 0.24 ? 'aboard' : q < 0.5 ? 'wreck' : 'cargoDeep';
  // (The old one is the shortest and finds a place where others do not: the rarer here.)
  if (q < 0.17) return 'wreck';
  if (q < 0.55) return p < 0.5 ? 'cargoDeep' : 'cargoShip';
  return p < 0.1 ? 'aboard' : len < 1040 || p < 0.55 ? 'linerTwo' : 'linerThree';
};
