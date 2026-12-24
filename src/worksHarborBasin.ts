// Where the quay is not one straight line: out along a pier and back, round the
// head of a basin cut into the land, and a fast run along the open quay. For all
// kinds of harbor, each with its own things on the ground (`F.store`).

import type { Edge, Front, HarborSpace } from './worksHarbor';
import { odds, pick } from './worksLay';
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

/** Round a basin cut into the land: inland along its one side, behind its head, out to the quay along the other. */
function basinRound(F: Front): boolean {
  const { L, W } = F;
  const { old, side, strip, hw } = roomOf(F);
  const q = L.n(8.8, 10.4);
  const wide = L.n(24, 58);
  const head = -L.n(old ? 17 : 20, 44);
  const lane = head - q;
  const a = L.n(20, 34);
  const [c0, c1] = [a + q, a + q + wide];
  const b = c1 + q;
  const V = b + L.n(20, 34);
  const was = F.I;
  F.I = Math.max(was, -lane + L.n(10, 26));
  const fits = F.claim(V, -20);
  if (!fits) return (F.I = was), false;
  F.ground(V, F.kind, [[head, c0, W, c1]], null);
  L.wets.push(L.rect(head, c0, W, c1));
  const how = edgeOf(F) as 'chain' | 'kerb' | 'concrete';
  const e = 0.55;
  for (const pts of [[[W, 0], [W, c0]], [[head, c0], [W, c0]], [[head, c0], [head, c1]], [[head, c1], [W, c1]], [[W, c1], [W, V]]] as [number, number][][]) F.edge(pts, null);
  L.line(how, [[W - e, 0], [W - e, c0 - e], [head - e, c0 - e], [head - e, c1 + e], [W - e, c1 + e], [W - e, V]]);
  const r = old ? L.n(8.8, 10) : L.n(9.8, 13);
  const to = onward(F);
  L.call('narrows', 'ROUND BASIN', 24, wide);
  L.to(0, 3, 14, { hw }).to(0, a, r).to(lane, a, r).to(lane, b, r).to(to, b, r).to(to, V - 2, 14);
  F.store(-F.I + 1, 0.5, lane - side, V - 0.5);
  F.store(lane + side, 0.5, -side, a - side);
  F.store(lane + side, b + side, to - side, V - 0.5);
  if (W - strip > side + 6) F.store(side, 0.5, W - strip, a - 2);
  if (W - strip > to + side + 6) F.store(to + side, b + 2, W - strip, V - 0.5);
  // (The arms of the quay out to the water lead nowhere.)
  if (W > 16) {
    L.line('concrete', [[9.5, a - 9], [9.5, c0 - 1]]);
    if (to < W - 16) L.line('concrete', [[to + 9.5, c1 + 1], [to + 9.5, b + 9]]);
  }
  moored(F, head + 3, W - 2, c0, 1);
  if (wide > 32) moored(F, head + 3, W - 2, c1, -1);
  if (old) L.good('quaycrane', head - 2.6, (c0 + c1) / 2, 3, 9, 3, seaward(L));
  F.take(c0 - 9, c1 + 9);
  F.I = was;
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
};
