// Ships one drives through from end to end without turning about (docs/industry-handover/s8.md):
//
//   deep   a cargo ship: up a long ramp over her stern, down into the holds, through the gaps in
//          the walls between them under the open hatches, up again and off over the bow
//   wreck  an old freighter at the breaker's quay: in where her stern has been cut off, between
//          plates and girders, up on to what is left of the deck, over the hole in it and off
//
// As in worksHarborLiner.ts all is laid out along `w`, from the ship's stern to her bow, and
// driven one way or the other (`up`). What one sees are goods (siteKitHarborFreight.ts).

import { inPoly } from './worksFloors';
import type { Front, HarborSpace } from './worksHarbor';
import { CASE, DEEP, KICK, LANE, LOW, STERN, UNDER, WRECK } from './worksHarborGoods';
import { BOW, GRADE, LAND, OFF, emit, stowed, DOOR, leadIn } from './worksHarborLiner';
import type { Lead, Pt } from './worksHarborLiner';
import { carsOn } from './worksHarborShip';
import { line3 } from './worksHarborSpaces';
import { EASE, pick, tilt } from './worksLay';

/** How far the girders lie under the deck where its plates are gone, and how high the ramp before that hole is. */
const GONE = 0.35;
const TAKE = 1.05;

function freighter(F: Front, wreck: boolean): boolean {
  const { L } = F;
  const W = F.W;
  const up = L.r() < 0.5;
  const s: 1 | -1 = L.r() < 0.5 ? 1 : -1;
  const B = L.n(33, 36);
  const S = wreck ? WRECK : DEEP;
  const top = LOW + S;
  const X = B / 2 - LANE;
  const wall = B / 2 - 0.9;
  const half = 4.7;
  const climb = S / GRADE;
  const uc = W + (L.r() < 0.6 ? 1.4 : L.n(8, 14)) + B / 2;
  const out = uc + B / 2 + 1.5;

  // ---- how long she is, and what lies along her
  const big = wreck && L.r() < 0.5;
  /** Wreck: the hold, open to the sky; the hole in the deck. Cargo ship: all her holds. */
  // (How far the breakers are with her: 0 begun, 1 half gone, 2 little more than her frames. The further, the longer the open hold.)
  const gone = wreck ? Math.min(2, Math.floor(B - 33)) : 0;
  const hold = wreck ? L.n(53, 60) + gone * 7 : L.n(88, 104);
  const gap = big ? L.n(15.5, 19.5) : L.n(8.5, 11);
  const air = big ? 40 : 24;
  const foot = wreck ? hold : 7 + climb;
  // (Driven toward the bow: the ramp, a run-up, the leap, room to land, over to the other side. Else the other way about.)
  const run = big ? 24 : 16;
  const cross = L.n(34, 40);
  const long = wreck ? hold + climb + run + 11 + gap + air + cross + 6 : foot + hold + climb + 9;
  const lanes: [number, number] = wreck ? [uc + s * X, uc - s * X] : [uc + s * X, uc + (L.r() < 0.5 ? s : -s) * X];

  // ---- both ends: how one gets on and off
  const leap = !wreck || L.r() < 0.6;
  const wet = leap && L.r() < (wreck ? 0.34 : 0.45);
  // (Narrower off the old one: her hold is no run-up like the others have.)
  const gulf = wet ? (wreck ? L.n(8.5, 10) : L.n(11, 13.5)) : 0;
  const [land, lipY, kick, dip] = wet ? [62, 2.9, 15, 1.3] : [LAND, OFF, 8, OFF - 0.2];
  /** Distances out from the ship's end: of the bridge's end, the long ramp's foot, the lip, the pier's edge toward her, the corner on it. */
  const end = (k: 0 | 1) => {
    const jumps = leap && (k === 1) === up;
    if (k === 0 && wreck) {
      const lip = wet ? 15 : 13;
      return jumps ? { low: true, jumps, b: 0, foot: 0, lip, pier: wet ? lip + gulf : 7.5, e: lip + gulf + land } : { low: true, jumps, b: 0, foot: 14, lip: 0, pier: 14, e: 30 };
    }
    const b = (k ? BOW : STERN) + 1.5;
    const f = b + (jumps ? top - dip : top) / GRADE;
    return jumps ? { low: false, jumps, b, foot: f, lip: f + kick, pier: wet ? f + kick + gulf : b + 4, e: f + kick + gulf + land } : { low: false, jumps, b, foot: f, lip: 0, pier: b + 4, e: f + 19 };
  };
  const ends = [end(0), end(1)] as const;
  const s0 = ends[0].e + 14 + L.n(6, 12);
  const s1 = s0 + long;
  const V = s1 + ends[1].e + 14 + L.n(6, 12);
  if (V > 560 || !L.claim(-F.I, 0, W, V, -20, 70) || !L.claim(W, 0, uc + B / 2 + 44, V, -20, 70)) return false;
  const v = (w: number) => (up ? w : V - w);
  const rot = up ? 0 : Math.PI;
  const to = pick([0, L.n(-F.I * 0.4, 8), L.n(8, Math.max(9, W - 34)), -L.n(F.I * 0.3, F.I - 13)], L.r());
  const [uLow, uHigh] = up ? [0, to] : [to, 0];
  const pts = (l: [number, number][]) => { const q = l.map(([u, w]): [number, number] => [u, v(w)]); return up ? q : q.reverse(); };
  const line = (kind: 'rail' | 'concrete' | 'chain', l: [number, number][], y: number | number[] = 0) => L.line(kind, l.map(([u, w]) => [u, v(w)]), y);
  const between = (a: number, b: number): [number, number] => [Math.min(a, b), Math.max(a, b)];
  const drawn = L.seed();
  const paint = wreck ? drawn - (drawn % 3) + gone : drawn;
  const raw = (k: string, u: number, w: number, W_: number, H: number, D: number, y = 0, solid = false, turn = 0) => L.good(k, u, v(w), W_, H, D, rot + turn, y, solid);
  const good = (...a: Parameters<typeof raw>) => (raw(...a), void (L.goods[L.goods.length - 1].seed = paint));

  // ---- quay and piers
  F.ground(V, F.kind, [], null);
  const on = L.on;
  const piers = ([0, 1] as const).map((k): [number, number] => between(k ? s1 + ends[1].pier : s0 - ends[0].pier, k ? s1 + ends[1].e + 14 : s0 - ends[0].e - 14));
  for (const [p, q] of piers) L.pad(W, Math.min(v(p), v(q)), out, Math.max(v(p), v(q)), F.kind);
  L.on = on;
  F.edge(pts([[W, 0], [W, piers[0][0]]]), 'chain');
  F.edge(pts([[W, piers[0][1]], [W, piers[1][0]]]), 'chain');
  F.edge(pts([[W, piers[1][1]], [W, V]]), 'chain');
  piers.forEach(([p, q], k) => {
    const [near, far] = k ? [p, q] : [q, p];
    F.edge(pts(k ? [[out, near], [out, far], [W, far]] : [[W, far], [out, far], [out, near]]), 'concrete');
    F.edge(pts([[W, near], [out, near]]), null);
    const w = near + (k ? 0.5 : -0.5);
    for (const [m0, m1] of [[W + 0.4, lanes[k] - half], [lanes[k] + half, out - 0.5]]) if (m1 - m0 > 0.5) line('concrete', [[m0, w], [m1, w]]);
  });

  // ---- the ship as a building: its walls stop the car, its floors carry it
  const kind = 'plate' as const;
  const b = L.building(uc - B / 2, Math.min(v(s0), v(s1)), uc + B / 2, Math.max(v(s0), v(s1)), top - 0.12, { type: 'ferry', look: 'steel', roof: 'flat', storeys: 1, plain: true, working: false, care: 0.9, floors: [{ y: LOW, kind }, { y: top, kind }] });
  /** Openings the daylight falls in by, in the building's own frame. */
  const holes: { x: number; z: number; w: number; d: number; y: number; drop: boolean }[] = [];
  const hole = (u: number, t0: number, t1: number, w: number) => holes.push({ w, d: t1 - t0, y: top, drop: false, ...inside(u, s0 + (t0 + t1) / 2) });
  const inside = (u: number, w: number) => {
    const q = L.at(u, v(w));
    const [c, n, dx, dz] = [Math.cos(b.rot), Math.sin(b.rot), q.x - b.x, q.z - b.z];
    return { x: dx * c - dz * n, z: dx * n + dz * c };
  };
  /** A level piece of deck from t0 to t1 along her; the open one shows its underside as well. */
  const deck = (u0: number, t0: number, u1: number, t1: number, y: number, look: string | null) => {
    [u0, u1] = between(u0, u1);
    if (t1 - t0 < 0.1 || u1 - u0 < 0.1) return;
    const [a, c] = between(v(s0 + t0), v(s0 + t1));
    L.deck(u0, a, u1, c, y, kind, b.id);
    if (look) good(look, (u0 + u1) / 2, s0 + (t0 + t1) / 2, u1 - u0, 0.1, t1 - t0, y);
    if (y > LOW + 1 && look) good('shiphead', (u0 + u1) / 2, s0 + (t0 + t1) / 2, u1 - u0, S, t1 - t0, y - S);
  };
  const slant = (u0: number, u1: number, w0: number, w1: number, y0: number, y1: number, how: readonly [number, number][], id: number) => {
    for (let i = 0; i + 1 < how.length; i++) {
      const [p, q] = [how[i], how[i + 1]];
      const [a0, a1] = [v(w0 + (w1 - w0) * p[0]), v(w0 + (w1 - w0) * q[0])];
      const [h0, h1] = [y0 + (y1 - y0) * p[1], y0 + (y1 - y0) * q[1]];
      const o = L.rect(Math.min(u0, u1), Math.min(a0, a1), Math.max(u0, u1), Math.max(a0, a1));
      tilt(L.floorAt(o, 0, kind, id, Math.max(1, Math.round(Math.max(y0, y1) / 5.2))), o, a0 < a1 ? h0 : h1, a0 < a1 ? h1 : h0);
    }
  };
  /** The strip of lane `q` from the casing's line to the hull. */
  const lane = (q: number): [number, number] => between(uc + q * CASE, uc + q * wall);
  /** A ramp between the two decks on lane `q`, low at t0, high at t1. */
  const ramp = (q: number, t0: number, t1: number) => {
    const [m0, m1] = lane(q);
    slant(m0, m1, s0 + t0, s0 + t1, LOW, top, EASE, b.id);
    good('shiprise', (m0 + m1) / 2, s0 + (t0 + t1) / 2, m1 - m0, S, Math.abs(t1 - t0), LOW, false, t1 > t0 ? 0 : Math.PI);
    // Plates along its inner side, a rail over them.
    const [a, c] = between(t0, t1);
    good('bulkhead', uc + q * (CASE - 0.2), s0 + (a + c) / 2, 0.4, S - 0.5, c - a, LOW, true);
    line('rail', [[uc + q * (CASE - 0.1), s0 + a], [uc + q * (CASE - 0.1), s0 + c]], top);
  };

  // ---- the way, from her stern to her bow
  const way: Pt[] = [];
  const leads: Lead[] = [];
  const put = (u: number, w: number, y: number, r = 14, hw = 3.7) => (way.push({ u, w, r, hw, y }), way[way.length - 1]);
  const lipAt = (u: number, w: number, y: number, text: string, hw = 3.7) => (put(u, w, y, 14, hw).lip = text);
  const dry = wet ? 'JUMP OVER WATER ON TO PIER' : 'JUMP OFF SHIP ON TO PIER';
  const rise: [number, number][] = wet ? [[0, 0], [0.3, 0.12], [1, 1]] : [[0, 0], [0.4, 0], [1, 1]];
  /** All from the ship's end out to the quay's road, in this order (turned about for the stern). */
  const outward = (k: 0 | 1): void => {
    const q = ends[k];
    const u = lanes[k];
    const at = (m: number) => (k ? s1 + m : s0 - m);
    const list: (() => void)[] = [];
    const rails = (m0: number, m1: number, y0: number, y1: number, how: readonly [number, number][]) => { for (const e of [-1, 1]) line('rail', how.map(([t]): [number, number] => [u + e * (half - 0.2), at(m0 + (m1 - m0) * t)]), how.map(([, h]) => y0 + (y1 - y0) * h)); };
    let from = 0;
    let y = q.low ? LOW : top;
    if (!q.low) {
      const [a, c] = between(v(at(0)), v(at(q.b)));
      L.deck(u - half, a, u + half, c, top, kind, -1);
      rails(0, q.b, top, top, [[0, 0], [1, 1]]);
      const f = q.jumps ? dip : 0;
      L.ramp(u - half, v(at(q.b)), u + half, v(at(q.foot)), top, f, kind);
      for (const e of [-1, 1]) {
        line3(L, u + e * (half - 0.2), v(at(q.b)), v(at(q.foot)), top, f);
        if (!q.jumps) L.wall([[u + e * half, v(at(q.b + (q.foot - q.b) * 0.72))], [u + e * half, v(at(q.foot))]], [top * 0.24, 0], [0, 0]);
      }
      list.push(() => {
        const p = put(u, at(0), top);
        if (k ? up : !up) p[k ? 'call' : 'back'] = ['ramp', q.jumps ? 'LONG RAMP DOWN' : 'LONG RAMP DOWN TO QUAY', 10, q.foot - q.b];
      });
      list.push(() => put(u, at(q.b), top));
      if (!q.jumps) list.push(() => (put(u, at(q.foot), 0)[k ? 'back' : 'call'] = ['ramp', wreck ? 'LONG RAMP UP TO OLD SHIP' : 'LONG RAMP UP TO CARGO SHIP', 24, q.foot - q.b]));
      [from, y] = [q.foot, f];
    } else if (!q.jumps) {
      L.ramp(u - half, v(at(q.foot)), u + half, v(at(0)), 0, LOW, kind);
      for (const e of [-1, 1]) line3(L, u + e * (half - 0.2), v(at(q.foot - 0.4)), v(at(0.2)), 0, LOW);
      list.push(() => put(u, at(0), LOW), () => (put(u, at(q.foot), 0).call = ['ramp', 'INTO CUT-OPEN SHIP', 24, q.foot]));
    } else {
      list.push(() => put(u, at(0), LOW));
leads.push([uc + s * (wall - 0.1), u, s], [u - s * (DOOR + 3), u, -s]);
    }
    if (q.jumps) {
      if (from) list.push(() => put(u, at(from), y));
      slant(u - half, u + half, at(from), at(q.lip), y, lipY, rise, -1);
      rails(from, q.lip - 1.2, y, lipY, rise);
      const [w, d] = [at(q.lip), k ? 1 : -1];
      const f = wet ? -1.2 : 0;
      L.wall([[u - half, v(w)], [u + half, v(w)]], [lipY, lipY], [f, f]);
      for (const e of [-1, 1]) L.wall([[u + e * half, v(w)], [u + e * half, v(w - d * 5)]], [lipY, lipY - (wet ? 0.65 : 0.1)], [f, f]);
      const [a, c] = between(v(w), v(w + d * (gulf + 38)));
      L.drops.push(L.rect(u - 7, a, u + 7, c));
      list.push(() => lipAt(u, w - d * 0.6, lipY, dry), () => put(u, w + d * 1.4, 0));
    }
    const road = k ? uHigh : uLow;
    list.push(() => put(u, at(q.e), 0, 13, 4.2), () => put(road, at(q.e), 0, 13, 4.5), () => put(road, k ? V - 1 : 3, 0, 14, 4.6));
    for (const f of k ? list : list.reverse()) f();
  };

  outward(0);
  const rim = B / 2 - 0.55;
  if (wreck) wreckage();
  else holds();
  outward(1);
  emit(L, way, up, v, wet ? dry : '');
  leadIn(L, leads, (m) => v(s0 + m));
  // (Rails along her sides and across her ends, but for the lanes on and off.)
  for (const q of [-1, 1]) line('rail', [[uc + q * rim, s0 + (wreck ? hold + 1 : 0.4)], [uc + q * rim, s1 - 0.4]], top);
  for (const k of wreck ? [1] : [0, 1]) for (const [m0, m1] of [[uc - rim, lanes[k] - half], [lanes[k] + half, uc + rim]]) if (m1 - m0 > 0.5) line('rail', [[m0, k ? s1 - 0.4 : s0 + 0.4], [m1, k ? s1 - 0.4 : s0 + 0.4]], top);
  b.holes = holes;

  // ---- her hull
  const n = Math.round(long / 24);
  for (const q of [-1, 1] as const) for (let i = 0; i < n; i++) {
    const [t0, t1] = [(long * i) / n, (long * (i + 1)) / n];
    const k = wreck ? 'wreckside' : i === n >> 1 ? 'shipname' : 'shipside';
    // (Wreck, `w`: how much of the side is left there. Aft it is cut down to a bulwark.)
    let left = !wreck ? 2 : t1 < hold + 6 ? 1 : i < n - 1 && L.r() < 0.55 ? 1.5 : 2;
    // (1.35: no plates left but a strip along the deck.)
    if (gone && left > 1 && i < n - 1) left = gone > 1 || (i + (q > 0 ? 1 : 0)) % 3 === 0 ? 1.35 : 1.5;
    L.good(k, uc + q * (B / 2 - left / 2), v(s0 + (t0 + t1) / 2), left, top, t1 - t0, L.s === q ? Math.PI : 0, 0, false);
    L.goods[L.goods.length - 1].seed = wreck ? paint + 3 * 7919 * (i * 2 + (q > 0 ? 1 : 0)) : paint;
    if (wreck && left < 2) holes.push({ w: 0.5, d: left < 1.4 ? t1 - t0 : 9, y: LOW, drop: false, ...inside(uc + q * (B / 2), s0 + (t0 + t1) / 2) });
  }
  if (!wreck) good('shiptrim', uc, (s0 + s1) / 2, B, top, long);
  good(wreck ? 'wreckstern' : 'shipstern', uc, s0 + 0.5, B, top, 1);
  good(gone ? 'wreckbow' : 'shipbow', uc, s1 - 0.5, B, top, BOW);

  // ---- the quay beside her
  const [c0, c1] = [s0 - ends[0].e, s1 + ends[1].e];
  const yard = (u0: number, w0: number, u1: number, w1: number) => {
    if (w1 - w0 < 8 || u1 - u0 < 6) return;
    const [a, c] = between(v(w0), v(w1));
    if (!wreck) return carsOn(F, u0, a, u1, c);
    // The breaker's: plates, girders and what else came out of her, in rows.
    for (let u = u0 + 4; u < u1 - 3; u += 9) for (let q = a + 3; q < c - 6; ) {
      const [k, w, h, d] = pick([['slabpile', 7.4, 1.5, 2.4], ['beams', 11.4, 1.3, 2.4], ['skip', 2.4, 1.9, 5.4], [gone ? 'hullblock' : 'slabpile', 7.4, gone ? 4.4 : 1.5, gone ? 4 : 2.4]] as const, L.r());
      const long_ = w > d;
      if (u - 4 + (long_ ? d : w) < u1) L.good(k, u, q + (long_ ? w : d) / 2, w, h, d, long_ ? Math.PI / 2 : 0);
      q += (long_ ? w : d) + L.n(2.5, 9);
    }
  };
  for (const w of [piers[0][1], piers[1][0]]) line('chain', [[-F.I + 0.6, w], [W - 0.6, w]]);
  for (const [u, w] of [[uLow, c0 - 9], [uHigh, c1 + 9]]) line('concrete', [[-F.I + 0.6, w], [u - 7.5, w]]);
  const m = (c0 + c1) / 2;
  const back = Math.max(9, W - 36);
  L.building(back, Math.min(v(m - 20), v(m + 20)), W - 14, Math.max(v(m - 20), v(m + 20)), 11, { plain: true });
  const [y0, y1] = [piers[0][1] + 2, piers[1][0] - 2];
  yard(-F.I + 2, y0, 6, y1);
  yard(9, y0, W - 9, m - 23);
  yard(9, m + 23, W - 9, y1);
  if (wreck) for (const w of [s0 + 12, s0 + hold + climb + 8]) L.good('luff', W - 6.5, v(w), 7, 30, 7, (L.s === 1 ? Math.PI : 0) + L.n(-0.4, 0.4));
  F.take(0, V);
  F.piers.push([F.v, F.v + V]);
  return F.leave(to, V);

  /** Cargo ship: down, along her holds, up again. */
  function holds(): void {
    const [sA, sB] = lanes.map((u) => Math.sign(u - uc));
    const [h0, h1] = [foot, foot + hold];
    // The open deck: whole at both ends, beside the ramps; over the holds only a strip at either side and one over each wall.
    const [p, q] = [uc - B / 2 + 0.3, uc + B / 2 - 0.3];
    const walls = [h0 + hold * 0.3, h0 + hold * 0.7];
    deck(p, 0, q, 7, top, 'cargotop'), deck(p, h1 + climb, q, long, top, 'cargotop');
    for (const [k, t0, t1] of [[sA, 7, h0], [sB, h1, h1 + climb]] as const) deck(uc + k * CASE, t0, k > 0 ? p : q, t1, top, 'cargotop');
    const open = 10.6;
    for (const k of [-1, 1]) deck(uc + k * open, h0, k > 0 ? q : p, h1, top, 'cargotop');
    const cuts = [h0, ...walls, h1];
    for (let i = 0; i < 3; i++) {
      const [a, c] = [cuts[i] + (i ? 2 : 0), cuts[i + 1] - (i < 2 ? 2 : 0)];
      if (i) deck(uc - open, cuts[i] - 2, uc + open, a, top, 'cargotop');
      hole(uc, a, c, open * 2);
      good('coaming', uc, s0 + (a + c) / 2, open * 2, 1.1, c - a, top);
    }
    deck(p, h0 - 3, q, h1 + 3, LOW, 'holddeck');
    ramp(sA, h0, 7), ramp(sB, h1, h1 + climb);
    // Nobody goes in beside the ramps' feet, nor on along the open deck.
    for (const [k, t] of [[sA, h0 - 2], [sB, h1 + 2]] as const) {
      const [a, c] = between(uc + k * CASE, uc - k * wall);
      good('bulkhead', (a + c) / 2, s0 + t, c - a, S - 0.56, 0.5, LOW, true);
    }
    line('rail', [[uc + sA * CASE, s0 + 6.6], [uc - sA * rim, s0 + 6.6]], top);
    line('rail', [[uc + sB * CASE, s0 + h1 + climb + 0.4], [uc - sB * rim, s0 + h1 + climb + 0.4]], top);
    // Through the gaps in the walls, from one side to the other, over a hatch cover that has been left on the floor.
    const g0 = uc - sA * L.n(3, 6);
    const g1 = uc + sA * L.n(3, 6.5);
    const [w0, w1] = walls.map((t) => s0 + t);
    const lid = (w0 + w1) / 2;
    const l: [number, number][] = [[lanes[0], s0 + h0 + 5], [g0, w0 - 4], [g0, w0 + 4], [g1, w1 - 4], [g1, w1 + 4], [lanes[1], s0 + h1 - 5]];
    put(lanes[0], s0 + 7, top).call = ['ramp', 'DOWN INTO HOLDS', 12, climb];
    put(lanes[0], s0 + h0, LOW).back = ['ramp', 'UP OUT OF HOLDS', 14, climb];
    l.forEach(([u, w], i) => {
      const e = put(u, w, LOW, 19, 3.5);
      if (i === 1) e.call = ['narrows', 'GAPS BETWEEN HOLDS', 16, hold * 0.6];
      if (i === 4) e.back = ['narrows', 'GAPS BETWEEN HOLDS', 16, hold * 0.6];
    });
    put(lanes[1], s0 + h1, LOW).call = ['ramp', 'UP OUT OF HOLDS', 14, climb];
    put(lanes[1], s0 + h1 + climb, top).back = ['ramp', 'DOWN INTO HOLDS', 12, climb];
    for (const [w, u] of [[w0, g0], [w1, g1]]) {
      for (const [a, c] of [[uc - wall, u - 4.7], [u + 4.7, uc + wall]]) if (c - a > 0.4) good('bulkhead', (a + c) / 2, w, c - a, S - 0.56, 0.5, LOW, true);
      good('bulkgap', u, w, 9.4, S - 0.56, 0.5, LOW);
    }
    const mid = (g0 + g1) / 2;
    slant(mid - 6, mid + 6, lid - 8, lid - 2.5, LOW, LOW + 0.42, [[0, 0], [1, 1]], b.id), slant(mid - 6, mid + 6, lid + 2.5, lid + 8, LOW + 0.42, LOW, [[0, 0], [1, 1]], b.id);
    L.deck(mid - 6, Math.min(v(lid - 2.5), v(lid + 2.5)), mid + 6, Math.max(v(lid - 2.5), v(lid + 2.5)), LOW + 0.42, kind, b.id);
    good('hatchlid', mid, lid, 12, 0.42, 16, LOW);
    stowed(L, 'cargo', l, uc - wall + 0.4, s0 + h0 + 0.5, uc + wall - 0.4, w0 - 0.8, (k, ...a) => raw(k, ...a, LOW, true));
    stowed(L, 'cargo', l, uc - wall + 0.4, w0 + 0.8, uc + wall - 0.4, w1 - 0.8, (k, ...a) => raw(k, ...a, LOW, true));
    stowed(L, 'cargo', l, uc - wall + 0.4, w1 + 0.8, uc + wall - 0.4, s0 + h1 - 0.5, (k, ...a) => raw(k, ...a, LOW, true));
    for (const [w, u] of [[w0 + 6, g0 + 4.4], [w1 - 6, g1 - 4.4]]) L.things(pick(['barrels', 'sacks', 'crates'] as const, L.r()), u, v(w), 2, LOW);
    // It has rained in.
    wetSpot('water', (lanes[0] + g0) / 2, (s0 + h0 + w0) / 2, 3.4);
    if (L.r() < 0.6) wetSpot('oil', (lanes[1] + g1) / 2, (s0 + h1 + w1) / 2, 2.6);
    // Her house aft over the way down, cranes and covers forward.
    good('shiptower', uc, s0 + 19, B, 12, 17, top, true);
    L.deck(uc - B / 2, Math.min(v(s0 + 10.5), v(s0 + 27.5)), uc + B / 2, Math.max(v(s0 + 10.5), v(s0 + 27.5)), top + UNDER + 0.55, kind, b.id);
    for (const t of [36, h1 + 6]) good('shipcrane', uc - (t < h0 ? sA : sB) * 1.2, s0 + t, 4, 15, 3.6, top, true, t < h0 ? 0 : Math.PI);
    raw('boxes', uc - sB * 7, s0 + h1 + 26, 10.1, 5.2, 24.75, top);
    good('hatch', uc - sA * 8, s0 + h0 - 9, 8, 1.3, 14, top, true);
  }

  /** Old freighter: what the breakers have left of her. */
  function wreckage(): void {
    const [p, q] = [uc - B / 2 + 0.3, uc + B / 2 - 0.3];
    const t1 = hold + climb;
    deck(p, 0, q, t1 - 4, LOW, 'holddeck');
    ramp(s, hold, t1);
    good('bulkhead', uc + (s * CASE - s * wall) / 2, s0 + hold + 1.4, CASE + wall, S - 0.56, 0.5, LOW, true);
    // The deck, from the hold on: beside the ramp, then right across, but for the hole.
    const [k0, k1] = [CASE - 0.3, CASE + 7.3];
    const at0 = up ? t1 + run : t1 + air;
    const [z0, z1] = up ? [at0 + 11, at0 + 11 + gap] : [at0, at0 + gap];
    deck(uc + s * CASE, hold + 1, s > 0 ? p : q, t1, top, 'cargotop');
    deck(p, t1, q, z0, top, 'cargotop'), deck(p, z1, q, long, top, 'cargotop');
    deck(uc + s * (k0 - 0.1), z0, s > 0 ? p : q, z1, top, 'cargotop'), deck(uc + s * (k1 + 0.1), z0, s > 0 ? q : p, z1, top, 'cargotop');
    line('rail', [[uc + s * CASE, s0 + hold + 1.4], [uc - s * rim, s0 + hold + 1.4]], top);
    hole(uc, 0, hold, B - 2), hole(uc + s * 8, z0, z1, 7.6);

    // In between what has been cut out of her.
    const mid = uc + s * L.n(0, 3);
    const l: [number, number][] = [[lanes[0], s0 + 6], [mid, s0 + hold / 2 - 4], [mid, s0 + hold / 2 + 4], [lanes[0], s0 + hold - 6]];
    for (const [u, w] of l) put(u, w, LOW, 22, 3.5);
    stowed(L, 'cargo', l, uc - wall + 0.4, s0 + 2, uc + wall - 0.4, s0 + hold - 1, (_, u, w, W_, H, D) => {
      if (D > 5) raw(L.r() < 0.5 ? 'beams' : 'slabpile', u, w, D * 0.9, 1.5, 2.4, LOW, true, Math.PI / 2);
      else raw(L.r() < 0.5 ? 'drums' : 'crates', u, w, W_, H, D, LOW, true);
    });
    L.things('barrels', mid + s * 4.6, v(s0 + hold * 0.7), 2, LOW);
    wetSpot('oil', lanes[0] + (mid - lanes[0]) * 0.45, s0 + hold * 0.2, 2.8), wetSpot('water', mid, s0 + hold * 0.5, 2.6);

    // Up, and over the hole.
    const K = uc + (s * (k0 + k1)) / 2;
    put(lanes[0], s0 + hold + 0.1, LOW).call = ['ramp', 'UP TO WHAT IS LEFT OF DECK', 12, climb];
    put(lanes[0], s0 + t1, top).back = ['ramp', 'DOWN INTO SHIP', 16, climb];
    const d = up ? 1 : -1;
    const a = up ? z0 - 11 : z1 + 11;
    const w = (m: number) => s0 + a + d * m;
    const things: (() => void)[] = [];
    slant(uc + s * k0, uc + s * k1, w(0), w(11), top, top + TAKE, KICK, b.id);
    good('kicker', K, w(5.5), k1 - k0, TAKE, 11, top, false, d > 0 ? 0 : Math.PI);
    L.deck(Math.min(uc + s * k0, uc + s * k1), Math.min(v(w(11)), v(w(11 + gap - 4))), Math.max(uc + s * k0, uc + s * k1), Math.max(v(w(11)), v(w(11 + gap - 4))), top - GONE, kind, b.id);
    slant(uc + s * k0, uc + s * k1, w(11 + gap - 4), w(11 + gap), top - GONE, top, [[0, 0], [1, 1]], b.id);
    good('lostdeck', K, w(11 + gap / 2), k1 - k0, GONE, gap, top, false, d > 0 ? 0 : Math.PI);
    const step = (m: number, y: number, hw = 3) => things.push(() => put(K, w(m), y, 24, hw));
    step(-4, top), step(0, top), step(3.3, top + TAKE * 0.16);
    things.push(() => lipAt(K, w(10.5), top + TAKE, `${big ? 'LARGE ' : ''}JUMP OVER HOLE IN DECK`, 3));
    step(12, top - GONE), step(11 + gap - 4, top - GONE), step(11 + gap, top), step(11 + gap + 7, top, 3.4);
    for (const f of d > 0 ? things : things.reverse()) f();
    line('rail', [[uc + s * (k1 - 0.12), w(0.9)], [uc + s * (k1 - 0.12), w(3.9)], [uc + s * (k1 - 0.12), w(11)]], [top - 0.8, top + TAKE * 0.16 + 0.05, top + TAKE]);
    const [n0, n1] = [w(1), w(11 + gap + (big ? 30 : 12))];
    for (const o of [CASE - 0.12, rim]) good('safetynet', uc + s * o, (n0 + n1) / 2, 0.16, 4.2, Math.abs(n1 - n0), top, true);
    const [e0, e1] = between(v(w(11)), v(w(11 + gap + air)));
    L.drops.push(L.rect(uc + s * CASE - (s < 0 ? 12 : 0), e0, uc + s * CASE + (s > 0 ? 12 : 0), e1));

    // Over to the other side, between what stands ready to be lifted off.
    const far = up ? z1 + air : z1 + 11 + run - 4;
    const [x0, x1] = [s0 + far, s1 - 5];
    const over: [number, number][] = [[lanes[0], x0], [lanes[1], x1]];
    put(lanes[0], x0, top, 20, 3.5), put(lanes[1], x1, top, 20, 3.5);
    stowed(L, 'cargo', [[lanes[0], x0 - 20], ...over, [lanes[1], s1 + 6]], uc - rim + 1, x0 - 2, uc + rim - 1, s1 - 2, (_, u, e, W_, H, D) => {
      if (D > 5) raw(L.r() < 0.5 ? 'beams' : 'slabpile', u, e, D * 0.9, 1.5, 2.4, top, true, Math.PI / 2);
      else raw(L.r() < 0.5 ? 'drums' : 'crates', u, e, W_, H, D, top, true);
    });
    wetSpot('oil', (lanes[0] + lanes[1]) / 2, (x0 + x1) / 2, 2.6);
    // What is left of her house, on the side the way does not go; the burners at work.
    const [t0, deep] = [hold + 9, Math.min(climb - 10, L.n(20, 28))];
    good('wreckhouse', uc - s * (wall - CASE) / 2, s0 + t0 + deep / 2, wall + CASE - 1, [11, 5.6, 2.6][gone], deep, top, true);
    line('rail', [[uc + s * CASE, s0 + t1 + 0.5], [uc + s * CASE, Math.min(n0, n1)]], top);
    line('rail', [[uc + s * CASE, Math.max(n0, n1)], [uc + s * CASE, x0 - 1]], top);
    for (const [u, e, y] of [[uc - s * (wall - 1), s0 + hold - 6, LOW + 3], [uc - s * 9, s0 + t1 + 12, top + 0.4], [uc + s * (wall - 0.5), s0 + hold * 0.3, LOW + 2]] as const) L.machine('sparks', u, v(e), 1, 1, 2, y);
    good('shipcrew', uc - s * 8, s0 + t1 + 15, 1.6, 1.8, 3.6, top);
  }
  function wetSpot(k: 'water' | 'oil', u: number, w: number, r: number): void {
    const p = L.at(u, v(w));
    for (const f of L.floors) if (f.inside === b.id && f.gx === 0 && f.gz === 0 && Math.abs(f.y - (w > s0 + foot + (wreck ? climb : hold) ? top : LOW)) < 0.05 && inPoly(f.poly, p.x, p.z)) {
      f.films.push({ kind: k, x: p.x, z: p.z, r, k: 1 });
      raw(k === 'oil' ? 'oilspill' : 'wetspill', u, w, r * 2, 0.02, r * 2, f.y);
      return;
    }
  }
}

export const FREIGHT_SPACES: Record<string, HarborSpace> = {
  cargoDeep: { len: 680, W: 46, I: 14, put: (F) => freighter(F, false) },
  wreck: { len: 590, W: 46, I: 14, put: (F) => freighter(F, true) },
};
