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

import type { Front, HarborSpace } from './worksHarbor';
import { pick } from './worksLay';
import { CASE, LANE, LOW, UNDER } from './worksHarborGoods';
import { carsOn } from './worksHarborShip';
import { line3 } from './worksHarborSpaces';

/** How far the deck over a ramp is open beyond its foot. */
const SKY = 10;
/** Slope of the ramps. */
const GRADE = 0.13;
/** How far the bow reaches out beyond the decks. */
const BOW = 16;

interface Pt { u: number; w: number; r: number; hw: number; y: number; call?: ['ramp' | 'hall' | 'narrows', string, number, number]; back?: ['ramp' | 'hall' | 'narrows', string, number, number] }

function liner(F: Front, decks: 2 | 3): boolean {
  const { L } = F;
  const W = F.W;
  const cargo = decks === 2 && L.r() < 0.55;
  const up = L.r() < 0.5;
  const side = L.r() < 0.45;
  const B = cargo ? L.n(33, 36) : L.n(34, 38);
  const S = cargo ? 6.1 : 5.6;
  const long = decks === 3 ? L.n(152, 180) : L.n(136, 160);
  const X = B / 2 - LANE;
  const wall = B / 2 - 0.9;
  const run = S / GRADE;
  const top = LOW + S * (decks - 1);
  /** The first lane and the last is on this side of the ship (+1: out to sea). */
  const s: 1 | -1 = side || L.r() < 0.5 ? 1 : -1;
  const off = side || L.r() < 0.6 ? 1.4 : L.n(9, 18);
  const uc = W + off + B / 2;
  const out = uc + B / 2 + 1.5;
  const ts = side ? L.n(21, 30) : 0;

  // ---- along the front, from the ship's low end on
  const R = 13;
  const a = side ? L.n(8, 18) + ts : L.n(20, 40);
  const [p0, p1] = [a - 14, a + 16];
  const link = 14;
  const s0 = side ? a - ts : p1 + link;
  const s1 = s0 + long;
  const down = top / GRADE;
  const q0 = s1 + BOW + 5;
  const e = s1 + down + 6 + R;
  const q1 = e + 14;
  const V = q1 + L.n(8, 14);
  if (V > 460 || !L.claim(-F.I, 0, W, V, -20, 70) || !L.claim(W, 0, uc + B / 2 + 44, V, -20, 70)) return false;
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
  const own = (n = 1) => { for (let i = 1; i <= n; i++) L.goods[L.goods.length - i].seed = paint; };
  /** Turning points at the two ends, and how far the casing reaches where the way goes round it. */
  const [tN, tF] = [6.6, long - 6.6];
  const [cN, cF] = [tN + 10, tF - 10];
  /** Ramp one: on the second lane, from the lowest deck up toward the low end. */
  const [r0, r1] = [cF - 5, cF - 5 - run];
  /** Ramp two (three decks): on the first lane, up toward the high end. */
  const g0 = L.n(cN + 6, Math.max(cN + 7, long - run - 48));
  const g1 = g0 + run;
  const lane = (q: 1 | -1): [number, number] => (q > 0 ? [uc + CASE, uc + wall] : [uc - wall, uc - CASE]);
  // (Open well past the ramp's foot: the camera behind a car on its way down does not have to duck while still high on it.)
  const well: [1 | -1, number, number][] = [[-s as 1 | -1, r1, r0 + SKY], [s, g0 - SKY, g1]];
  floors.forEach((f, i) => {
    const hole = i ? well[i - 1] : null;
    const kind = i === decks - 1 ? 'shiptop' : 'shipdeck';
    const piece = (u0: number, t0: number, u1: number, t1: number) => {
      if (t1 - t0 < 0.1) return;
      deck(u0, s0 + t0, u1, s0 + t1, f.y, b.id);
      good(cargo && i === 0 ? 'holddeck' : cargo ? 'cargotop' : kind, (u0 + u1) / 2, s0 + (t0 + t1) / 2, u1 - u0, 0.1, t1 - t0, f.y);
      own();
      // (Its underside is the deckhead of the deck below, in the light there.)
      if (i) good('shiphead', (u0 + u1) / 2, s0 + (t0 + t1) / 2, u1 - u0, S, t1 - t0, f.y - S), own();
    };
    piece(uc - CASE, 0, uc + CASE, long);
    for (const q of [-1, 1] as const) {
      const [m0, m1] = lane(q);
      // (Out to the hull itself: nothing shows between.)
      const [n0, n1] = q > 0 ? [m0, uc + B / 2 - 0.3] : [uc - B / 2 + 0.3, m1];
      if (hole && hole[0] === q) (piece(n0, 0, n1, hole[1]), piece(n0, hole[2], n1, long));
      else piece(n0, 0, n1, long);
    }
  });
  const climb = (q: 1 | -1, t0: number, t1: number, y: number) => {
    const [m0, m1] = lane(q);
    ramp(m0, s0 + t0, m1, s0 + t1, y, y + S, b.id);
    // (Its low end at -z.)
    L.good('shipramp', (m0 + m1) / 2, v(s0 + (t0 + t1) / 2), m1 - m0, S, Math.abs(t1 - t0), t1 > t0 ? rot : rot + Math.PI, y, false);
    own();
    // The edge of the well over its foot.
    const w = s0 + t0 + (t1 > t0 ? -SKY - 0.3 : SKY + 0.3);
    line('rail', [[m0, w], [m1, w]], y + S);
  };
  climb(-s as 1 | -1, r0, r1, LOW);
  if (decks === 3) climb(s, g0, g1, LOW + S);

  // ---- between the lanes: casing with stairs and engines, or cargo
  const between = (t0: number, t1: number, y: number) => {
    if (!cargo) {
      const n = Math.max(1, Math.round((t1 - t0) / 40));
      for (let i = 0; i < n; i++) good('casing', uc, s0 + t0 + ((i + 0.5) * (t1 - t0)) / n, CASE * 2, S - 0.56, (t1 - t0) / n, y, true), own();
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
  between(side ? ts + 7.5 : 1, cF, LOW);
  if (decks === 3) between(cN, long - 1, LOW + S);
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
  const m0 = decks === 2 ? cN : 1;
  for (const q of [-1, 1]) line('rail', [[uc + q * (CASE - 0.1), s0 + m0], [uc + q * (CASE - 0.1), s1 - 0.6]], top);
  if (decks === 2) line('rail', [[uc - CASE + 0.1, s0 + m0], [uc + CASE - 0.1, s0 + m0]], top);
  // Its upper works, the way through under them.
  const deep = cargo ? L.n(15, 20) : L.n(20, 44);
  const mid = cargo ? s0 + cN + 3 + deep / 2 : s1 - 9 - deep / 2;
  good('shiptower', uc, mid, B, cargo ? 12 : L.r() < 0.5 ? 6 : 9, deep, top, true);
  own();
  deck(uc - B / 2, mid - deep / 2, uc + B / 2, mid + deep / 2, top + UNDER + 0.55, b.id);
  // Down the middle, before or behind them.
  const [f0, f1] = cargo ? [mid + deep / 2 + 3, s1 - 4] : [s0 + m0 + 1, mid - deep / 2 - 3];
  if (cargo) {
    const n = Math.max(2, Math.round((f1 - f0) / 34));
    for (let i = 0; i < n; i++) {
      const [c0, c1] = [f0 + ((f1 - f0) * i) / n, f0 + ((f1 - f0) * (i + 1)) / n];
      good('shipcrane', uc, c0 + 2, 4, 15, 3.6, top, true, L.r() < 0.5 ? Math.PI : 0);
      own();
      good('hatch', uc, (c0 + c1) / 2 + 2.4, 8, 1.3, c1 - c0 - 7, top, true);
      own();
      if (L.r() < 0.6) L.good('boxes', uc, v((c0 + c1) / 2 + 2.4), 7.6, 2.6 * (L.r() < 0.4 ? 2 : 1), Math.min(24.75, Math.floor((c1 - c0 - 7) / 12.55) * 12.55 - 0.35), 0, top + 1.3);
    }
  } else
    for (let w = f0; w < f1 - 6; ) {
      const d = Math.min(f1 - w, L.n(9, 17));
      good('deckhouse', uc, w + d / 2, 6.4, L.n(2.6, 3.4), d - 2, top, true);
      own();
      w += d + L.n(1, 5);
    }

  // ---- what stands aboard, and the way between it
  const way: Pt[] = [];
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
  /** Along lane `q` from w0 to w1 (either way), now nearer to the casing, now to the hull. */
  const drive = (q: number, w0: number, w1: number, y: number) => {
    const n = Math.floor((Math.abs(w1 - w0) - 14) / 27);
    let near = L.r() < 0.5;
    for (let i = 0; i < n; i++, near = !near) {
      const w = w0 + ((w1 - w0) * (i + 0.5)) / n;
      const d = Math.sign(w1 - w0) * 5;
      const u = uc + q * (near ? X - 1.4 : X + 1.4);
      put(u, w - d, y, 24, 3.4);
      put(u, w + d, y, 24, 3.4);
      row(q, w - 9, w + 9, y, near);
    }
  };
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
    say(put(W - 12.8, a, 0, 14, 3.9), ['ramp', 'IN BY SIDE DOOR', 22, 16], undefined);
    say(put(edge, a, LOW, 14, 3.7), undefined, ['ramp', 'OUT BY SIDE DOOR', 14, 16]);
    put(uA, s0 + ts, LOW, 10, 3.9);
  } else {
    put(uA, a, 0, R, 4.2);
    ramp(uA - half, p1, uA + half, s0, 0, LOW);
    for (const q of [-1, 1]) line3(L, uA + q * (half - 0.2), v(p1 - 0.4), v(s0 + 0.2), 0, LOW);
    say(put(uA, p1, 0), ['ramp', cargo ? 'RAMP INTO CARGO SHIP' : 'RAMP ON TO FERRY', 24, link], undefined);
    say(put(uA, s0, LOW), undefined, ['ramp', 'OFF SHIP', 14, link]);
  }
  const uB = uc - s * X;
  const text = decks === 3 ? ['UP TO SECOND DECK', 'DOWN TO LOWEST DECK'] : cargo ? ['UP OUT OF HOLD', 'DOWN INTO HOLD'] : ['UP TO OPEN DECK', 'DOWN TO CAR DECK'];
  drive(s, s0 + (side ? ts + 16 : 6), s0 + cF - 2, LOW);
  put(uA, s0 + tF, LOW, X, 4);
  put(uB, s0 + tF, LOW, X, 4);
  say(put(uB, s0 + r0, LOW), ['ramp', text[0], 12, run], undefined);
  say(put(uB, s0 + r1, LOW + S), undefined, ['ramp', text[1], 14, run]);
  put(uB, s0 + tN, LOW + S, X, 4);
  put(uA, s0 + tN, LOW + S, X, 4);
  if (decks === 3) {
    if (g0 - cN > 30) drive(s, s0 + cN + 2, s0 + g0 - 4, LOW + S);
    say(put(uA, s0 + g0, LOW + S), ['ramp', 'UP TO OPEN DECK', 14, run], undefined);
    say(put(uA, s0 + g1, top), undefined, ['ramp', 'DOWN INTO SHIP', 16, run]);
    drive(s, s0 + g1 + 4, s1 - 14, top);
    // (On the other half of it lorries wait.)
    row(-s, s0 + 4, s1 - 60, top, true);
    row(-s, s0 + 4, s1 - 60, top, false);
  } else drive(s, s0 + cN + 2, s1 - 14, top);
  // Off the open deck by the long bridge, down on to the pier.
  say(put(uA, s1, top), ['ramp', 'LONG RAMP DOWN TO QUAY', 14, down], undefined);
  ramp(uA - half, s1, uA + half, s1 + down, top, 0);
  for (const q of [-1, 1]) {
    line3(L, uA + q * (half - 0.2), v(s1), v(s1 + down), top, 0);
    L.wall([[uA + q * half, v(s1 + down * 0.72)], [uA + q * half, v(s1 + down)]], [top * 0.24, 0], [0, 0]);
  }
  say(put(uA, s1 + down, 0), undefined, ['ramp', cargo ? 'LONG RAMP UP TO CARGO SHIP' : 'LONG RAMP UP TO FERRY', 24, down]);
  put(uA, e, 0, R, 4.2);
  put(uHigh, e, 0, R, 4.4);
  put(uHigh, V - 1, 0, 14, 4.6);
  for (const q of up ? way : way.reverse()) {
    const c = up ? q.call : q.back;
    if (c) L.call(...c);
    L.to(q.u, v(q.w), q.r, { hw: q.hw, up: q.y });
  }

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
      for (let i = 0; i < n - 1; i++) piece(ts + half + 0.6 + ((long - ts - half - 0.6) * i) / (n - 1), ts + half + 0.6 + ((long - ts - half - 0.6) * (i + 1)) / (n - 1), i === (n >> 1) - 1 ? 'shipname' : 'shipside');
    } else for (let i = 0; i < n; i++) piece((long * i) / n, (long * (i + 1)) / n, i === n >> 1 ? 'shipname' : 'shipside');
  }
  // (`d` tells on which side of its own frame the door is: 1 closed, 2 at +x, 3 at -x.)
  const left = (up ? -1 : 1) * L.s;
  good('shipstern', uc, s0 + 0.5, B, top, side ? 1 : s * left > 0 ? 2 : 3);
  own();
  good('shipbow', uc, s1 - 0.5, B, top, BOW);
  own();

  // ---- the quay beside it
  for (const w of [a + 9.5, e - 9]) line('chain', [[-F.I + 0.6, w], [W - 0.8, w]]);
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
  linerTwo: { len: 720, W: 46, I: 14, put: (F) => liner(F, 2) },
  linerThree: { len: 860, W: 46, I: 14, put: (F) => liner(F, 3) },
};

/** Which ship a ferry port has: the large ones where there is way enough for them. */
export const shipFor = (r: () => number, len: number): string => {
  const q = r();
  return len < 860 || q < 0.2 ? 'aboard' : len < 1020 || q < 0.5 ? 'linerTwo' : 'linerThree';
};
