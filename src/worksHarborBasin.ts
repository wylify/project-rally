// Where the quay is not one straight line, and where the way is fast: out along a pier
// and back, in one long bend round the head of a basin cut into the land, flat out along
// the open quay, in and out between the cranes, in wide bends over an open yard. For all
// kinds of harbor, each with its own things on the ground (`F.store`).

import type { Edge, Front, HarborSpace } from './worksHarbor';
import { inPoly } from './worksFloors';
import { odds, pick } from './worksLay';
import type { Lay } from './worksLay';
import { seaward } from './worksHarborSpaces';

/** Of each kind: half a lane with its verge, and the strip along the water that stays free (m). */
const roomOf = (F: Front) => {
  const old = F.L.k.kind === 'brickquay';
  return { old, side: old ? 5.7 : 7.6, strip: old ? 14.4 : F.L.k.kind === 'terminal' ? F.apron : 12, hw: old ? 3.7 : 4.5 };
};
const edgeOf = (F: Front): Edge => odds([['chain', 3], ['kerb', 2], ['concrete', 1]] as [Edge, number][], F.L.r());

/** Where the way goes on: as before, a little beside it, or (old quay) from the street on to the waterfront. */
function onward(F: Front): number {
  const { L } = F;
  if (F.L.k.kind === 'brickquay') {
    if (!F.street || L.r() < 0.35) return 0;
    F.street = false;
    return F.W - 8.6;
  }
  const list = [0, L.n(-14, -6), L.n(8, 20)].filter((u) => u > -F.I + 11 && u < F.W - 24);
  return pick(list, L.r());
}

/** Boats against a quay that runs across (along u), on its side `s` at v. */
function moored(F: Front, u0: number, u1: number, v: number, s: 1 | -1): void {
  const { L } = F;
  const small = u1 - u0 < 24;
  for (let u = u0 + L.n(1, 6); ; ) {
    const [k, w, h, d] = pick([['tug', 7, 9, 22], ['barge', 6, 2.6, 21], ['cutter', 5, 11, 15], ['cutter', 5, 11, 15]] as [string, number, number, number][], small ? 0.8 : L.r());
    if (u + d > u1) return;
    if (L.r() < 0.75) L.good(k, u + d / 2, v + s * (w / 2 + 0.7), w, h, d, L.r() < 0.5 ? Math.PI / 2 : -Math.PI / 2, -3.2, false);
    u += d + L.n(3, 16);
  }
}

/** Out along one side of a pier, round its end with nothing but sea beyond, and back along the other. */
function pierRun(F: Front): boolean {
  const { L, W } = F;
  const { old, side, strip, hw } = roomOf(F);
  const g = old ? L.n(25, 36) : L.n(28, 46);
  const out = W + L.n(40, 60);
  const ut = out - 8.8;
  const a = L.n(22, 36);
  const b = a + g;
  const V = b + L.n(22, 36);
  if (!F.claim(V, -20)) return false;
  const [p0, p1] = [a - 8.4, b + 8.4];
  F.ground(V, F.kind, [], null);
  const on = L.on;
  L.pad(W, p0, out, p1, F.kind);
  L.on = on;
  F.edge([[W, 0], [W, p0], [out, p0], [out, p1], [W, p1], [W, V]], edgeOf(F));
  const r = old ? L.n(8.8, 10) : L.n(9.8, 12);
  const to = onward(F);
  L.call('narrows', 'OUT ALONG PIER', 24, ut);
  L.to(0, 3, 14, { hw }).to(0, a, r).to(ut, a, r).to(ut, b, r).to(to, b, r).to(to, V - 2, 14);
  // What lies between the two ways, on land and out on the pier.
  const [m0, m1] = [a + side, b - side];
  if (W - 8 > Math.max(0, to) + side + 6) F.store(Math.max(0, to) + side, m0, W - 7, m1);
  F.store(W + 1, m0, ut - side - 1, m1);
  L.line('concrete', [[Math.max(0, to) + side + 0.4, (a + b) / 2], [ut - side - 1, (a + b) / 2]]);
  L.good('light', out - 3.6, p0 + 3.6, 6, 17, 6, 0, 0, false);
  // Beside it on the quay.
  if (W - strip > side + 6) {
    F.store(side, 0.5, W - strip, a - side);
    F.store(to + side, b + side, W - strip, V - 0.5);
  }
  F.store(-F.I + 1, 0.5, Math.min(0, to) - side, V - 0.5);
  moored(F, W + 4, out, p0, -1);
  moored(F, W + 4, out, p1, 1);
  F.take(p0 - 9, p1 + 9);
  F.piers.push([F.v + p0, F.v + p1]);
  return F.leave(to, V);
}

/** Round a basin cut into the land: on the slant inland, one long bend behind its head, on the slant out to the quay again. */
function basinRound(F: Front): boolean {
  const { L, W } = F;
  const { old, side, strip, hw } = roomOf(F);
  const wide = L.n(24, old ? 40 : 52);
  const head = -L.n(old ? 11 : 13, old ? 24 : 32);
  const lane = head - L.n(11.4, 13);
  const tilt = (L.n(42, 48) * Math.PI) / 180;
  const [sn, cs] = [Math.sin(tilt), Math.cos(tilt)];
  const a = L.n(16, 28);
  const turn = a + -lane / Math.tan(tilt);
  const c0 = a + (12.6 - head * cs) / sn;
  const c1 = c0 + wide;
  const back = c1 + (c0 - turn);
  const to = onward(F);
  const b = back + (to - lane) / Math.tan(tilt);
  const V = b + L.n(16, 26);
  const was = F.I;
  F.I = Math.max(was, -lane + L.n(10, 22));
  const fits = V < 330 && F.claim(V, -20);
  if (!fits) return (F.I = was), false;
  F.ground(V, F.kind, [[head, c0, W, c1]], null);
  L.wets.push(L.rect(head, c0, W, c1));
  const how = edgeOf(F) as 'chain' | 'kerb' | 'concrete';
  const e = 0.55;
  for (const pts of [[[W, 0], [W, c0]], [[head, c0], [W, c0]], [[head, c0], [head, c1]], [[head, c1], [W, c1]], [[W, c1], [W, V]]] as [number, number][][]) F.edge(pts, null);
  L.line(how, [[W - e, 0], [W - e, c0 - e], [head - e, c0 - e], [head - e, c1 + e], [W - e, c1 + e], [W - e, V]]);
  // (Behind the head both bends run into one, as wide as there is room.)
  const R = Math.max(24, Math.min(46, (back - turn) / 2 / Math.tan(tilt / 2)));
  L.call('narrows', 'LONG BEND ROUND BASIN', 24, wide + 40);
  L.to(0, 3, 14, { hw }).to(0, a, 30).to(lane, turn, R, { hw: hw + (old ? 0.3 : 0.9) }).to(lane, back, R).to(to, b, 30, { hw }).to(to, V - 2, 14);
  F.store(-F.I + 1, 0.5, lane - side - 1, V - 0.5);
  F.store(lane, 0.5, -side - 2, Math.min(a - 2, turn - side * 2.4));
  F.store(lane, Math.max(b + 2, back + side * 2.4), to - side - 2, V - 0.5);
  if (W - strip > side + 6) F.store(side, 0.5, W - strip, c0 - 7);
  if (W - strip > to + side + 6) F.store(to + side, c1 + 7, W - strip, V - 0.5);
  moored(F, head + 3, W - 2, c0, 1);
  if (wide > 32) moored(F, head + 3, W - 2, c1, -1);
  if (old) L.good('quaycrane', head - 2.6, (c0 + c1) / 2, 3, 9, 3, seaward(L));
  F.take(c0 - 9, c1 + 9);
  F.I = was;
  return F.leave(to, V);
}

/** In and out between the big cranes: under one, landward past the next. */
function craneSlalom(F: Front): boolean {
  const { L, W } = F;
  const g = F.gauge;
  const [ua, ul] = [W - 4 - g / 2, W - 4 - g - 8.6];
  if (ua < 24 || ul < -F.I + 12) return false;
  const n = L.r() < 0.45 ? 4 : 3;
  const every = L.n(52, 62);
  const under = L.r() < 0.5 ? 0 : 1;
  const at = (i: number) => (i % 2 === under ? ua : ul);
  const a = L.n(12, 22);
  const first = a + Math.max(26, Math.abs(at(0)) * 1.25) + 8;
  const last = first + (n - 1) * every;
  const to = onward(F);
  const b = last + 8 + Math.max(24, Math.abs(at(n - 1) - to) * 1.25);
  const V = b + L.n(16, 24);
  if (V > 390 || !F.claim(V)) return false;
  F.ground(V, F.kind, [], L.r() < 0.5 ? 'open' : 'kerb');
  L.call('narrows', 'SLALOM BETWEEN CRANES', 26, last - first);
  L.to(0, 3, 14, { hw: 4.6 }).to(0, a, 34, { hw: 5 });
  for (let i = 0; i < n; i++) {
    const v = first + i * every;
    L.to(at(i), v - 7, 36, { hw: Math.min(5.4, g / 2 - 3) }).to(at(i), v + 7, 36);
    L.good('sts', ua, v, g, 34, 15.5, seaward(L));
    L.good('marks', ua, v, g - 3, 0.12, 13, 0, 0, false);
    // What it is loading stands where the way does not go.
    if (i % 2 === under) L.good('boxtruck', ul - 1, v + L.n(-5, 5), 2.6, 3.9, 13, L.r() < 0.5 ? 0 : Math.PI);
    else L.good('boxes', ua, v, 5, 2.6 * (L.r() < 0.5 ? 1 : 2), 12.2);
  }
  L.to(to, b, 34, { hw: 4.6 }).to(to, V - 2, 14);
  const [lo, hi] = [-F.I + 1, ul - 9];
  const [p, q] = [Math.min(0, at(0)), Math.min(to, at(n - 1))];
  F.store(lo, 0.5, Math.min(p, hi) - side(F), first - 9);
  if (hi - lo > 6) F.store(lo, first - 8, hi, last + 8);
  F.store(lo, last + 9, Math.min(q, hi) - side(F), V - 0.5);
  if (W - F.apron > 22) F.store(side(F), 0.5, W - F.apron, Math.max(1, a - 6));
  F.berths.push([F.v + first - 24, F.v + last + 24]);
  F.take(first - 24, last + 24);
  return F.leave(to, V);
}
const side = (F: Front): number => roomOf(F).side;

/** Water or oil on the ground at (u, v) of the space, on whatever pad lies there. */
export function spill(L: Lay, kind: 'water' | 'oil', u: number, v: number, r: number, from = 0): void {
  const p = L.at(u, v);
  for (const f of L.floors.slice(from)) if (!f.level && inPoly(f.poly, p.x, p.z)) return void f.films.push({ kind, x: p.x, z: p.z, r, k: 1 });
}

/** Wide bends over an open yard, sliding: round one lot of goods, round the next, a wet patch or a loading ramp on the way. */
function wideYard(F: Front): boolean {
  const { L, W } = F;
  const s = pick([-1, 1], L.r());
  const big = L.n(17, 24);
  const [lo, hi] = [-F.I + 1, W - 9];
  const [p, q] = [s * big, -s * big * L.n(0.55, 0.9)];
  if (Math.min(p, q) - 9 < lo || Math.max(p, q) + 9 > hi) return false;
  const a = L.n(14, 22);
  const step = big * L.n(1.7, 2.1);
  const [v1, v2] = [a + step, a + step * 2.7];
  const to = onward(F);
  const b = v2 + Math.max(26, Math.abs(to - q) * 1.9);
  const V = b + L.n(14, 22);
  if (V > 260 || !F.claim(V)) return false;
  const from = L.floors.length;
  F.ground(V, F.kind, [], pick(['chain', 'kerb'] as const, L.r()));
  L.call('narrows', 'WIDE BENDS THROUGH YARD', 24, v2 - v1);
  L.to(0, 3, 14, { hw: 5 }).to(0, a, 46, { hw: 6.4 }).to(p, v1, 44).to(q, v2, 44).to(to, b, 44, { hw: 5 }).to(to, V - 2, 14);
  // What one goes round: inside each bend a lot of goods, a few loose ones at its edge.
  for (const [u, v, e] of [[p, v1, -s], [q, v2, s]] as const) {
    const c = u + e * 17;
    F.store(c - 5.5, v - 9, c + 5.5, v + 9);
    L.things(pick(['barrels', 'crates', 'boxes'] as const, L.r()), u + e * 9.6, v + L.n(-5, 5), 3);
    L.things(pick(['pallets', 'sacks', 'barrels'] as const, L.r()), u - e * 8.6, v + L.n(8, 14), 3);
  }
  // Wet, or oil, where it is still straight; a ramp laid over the pipes.
  const m = (v1 + v2) / 2;
  spill(L, L.r() < 0.7 ? 'water' : 'oil', (p + q) / 2, m, L.n(3.4, 5), from);
  spill(L, 'water', to, b + 6, L.n(3, 4.4), from);
  F.store(lo, 0.5, Math.min(0, p, q, to) - 11, V - 0.5);
  if (hi - Math.max(0, p, q, to) > 22) F.store(Math.max(0, p, q, to) + 11, 0.5, hi - 8, V - 0.5);
  return F.leave(to, V);
}

/** Flat out along the open quay. */
function quayRun(F: Front): boolean {
  const { L, W } = F;
  const { old, side, strip, hw } = roomOf(F);
  if (old && F.street) return false;
  const um = old ? 0 : Math.min(W - 11, L.n(20, 44));
  const lean = old ? 0 : um * L.n(1.5, 2.1);
  const a = L.n(16, 28);
  const run = old ? L.n(150, 210) : L.n(150, 215);
  const to = old ? 0 : onward(F);
  const [b, c] = [a + lean, a + lean + run];
  const d = c + Math.abs(um - to) * L.n(1.3, 1.8);
  const V = d + L.n(14, 24);
  if (V > 400 || !F.claim(V)) return false;
  F.ground(V, F.kind, [], pick(['chain', 'kerb'] as const, L.r()));
  L.to(0, 3, 14, { hw });
  if (old) L.to(0, V - 3, 20, { hw: 4.4 });
  else L.to(0, a, 70).to(um, b, 90, { hw: 5.8 }).to(um, c, 60).to(to, d, 42, { hw }).to(to, V - 2, 14);
  if (old) F.store(W - strip - L.n(20, 28), 0.5, W - strip, V - 0.5);
  else {
    F.store(-F.I + 1, 0.5, Math.min(0, to) - side, V - 0.5);
    if (um - 9 > side) F.store(-side + 1, b + 4, um - 9, c - 4);
    if (W - strip > um + 16) F.store(um + 9, b, W - strip, c);
  }
  return F.leave(to, V);
}

export const BASIN_SPACES: Record<string, HarborSpace> = {
  pierRun: { len: 290, put: pierRun },
  basinRound: { len: 230, put: basinRound },
  quayRun: { len: 300, put: quayRun },
  craneSlalom: { len: 290, W: 50, I: 20, put: craneSlalom },
  wideYard: { len: 190, W: 36, I: 27, put: wideYard },
};
