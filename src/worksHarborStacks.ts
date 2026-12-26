// More ways through a container terminal (worksHarborSpaces.ts), each of another shape
// on the map: there and back between the stacks, on the slant across the yard, along the
// train at its landward edge. So that two terminals of the same length are not the same way.

import type { Front, HarborSpace } from './worksHarbor';
import { apronThings, quayEdge, shut, yardOf } from './worksHarborSpaces';
import { pick } from './worksLay';

const TALL: [number, number] = [2, 5];

/** Up one lane, back down the next, and on by the third. */
function boxBack(F: Front): boolean {
  const { L } = F;
  const half = L.n(6.2, 6.9);
  const [lo, hi] = [-F.I + 1, F.W - F.apron];
  const D = 2 * half + L.n(12.8, 15.4);
  const list = [-1, 1].filter((s) => Math.min(0, s * 2 * D) - half > lo && Math.max(0, s * 2 * D) + half < hi);
  if (!list.length) return false;
  const s = pick(list, L.r());
  const r = L.n(10, 12);
  const a = L.n(24, 34);
  const c = a + L.n(62, 104);
  const V = c + L.n(28, 44);
  const [m, to] = [s * D, s * 2 * D];
  if (!F.claim(V)) return false;
  F.ground(V, F.kind, [], quayEdge(F));
  L.to(0, 3, 14, { hw: 4.4 }).to(0, c, r).to(m, c, r).to(m, a, r).to(to, a, r).to(to, V - 2, 14);
  const [p, q] = [Math.min(0, to) - half, Math.max(0, to) + half];
  yardOf(L, lo, 0.5, p, V - 0.5, TALL);
  yardOf(L, q, 0.5, hi, V - 0.5, TALL);
  // Between the lanes, each block shut to one end; what is left at the corners.
  const strip = (x: number, y: number, v0: number, v1: number) => yardOf(L, Math.min(x, y) + half, v0, Math.max(x, y) - half, v1, [3, 5]);
  strip(0, m, 0.5, c - half);
  strip(m, to, a + half, V - 0.5);
  yardOf(L, Math.min(m, to) - half, 0.5, Math.max(m, to) + half, a - half, TALL);
  yardOf(L, Math.min(0, m) - half, c + half, Math.max(0, m) + half, V - 0.5, TALL);
  shut(F, V * L.n(0.4, 0.6));
  apronThings(F, 0, V);
  return F.leave(to, V);
}

/** On the slant across the yard, the stacks set back step by step. */
function boxSlant(F: Front): boolean {
  const { L } = F;
  const [lo, hi] = [-F.I + 1, F.W - F.apron];
  const list = [-1, 1].map((s) => s * L.n(26, 46)).filter((u) => u > lo + 9 && u < hi - 9);
  if (!list.length) return false;
  const to = pick(list, L.r());
  const a = L.n(14, 24);
  const b = a + Math.abs(to) * L.n(1.1, 1.7);
  const V = b + L.n(20, 32);
  if (!F.claim(V)) return false;
  F.ground(V, F.kind, [], quayEdge(F));
  L.to(0, 3, 14, { hw: 4.8 }).to(0, a, 26).to(to, b, 26).to(to, V - 3, 14);
  const n = Math.max(3, Math.round((b - a) / 13));
  const at = (v: number) => to * Math.max(0, Math.min(1, (v - a) / (b - a)));
  yardOf(L, lo, 0.5, -7.4, a - 0.5, TALL), yardOf(L, 7.4, 0.5, hi, a - 0.5, TALL);
  for (let i = 0; i < n; i++) {
    const [v0, v1] = [a + ((b - a) * i) / n + 0.2, a + ((b - a) * (i + 1)) / n - 0.2];
    const [p, q] = [Math.min(at(v0), at(v1)), Math.max(at(v0), at(v1))];
    yardOf(L, lo, v0, p - 7.6, v1, [2, 4]), yardOf(L, q + 7.6, v0, hi, v1, [2, 4]);
  }
  yardOf(L, lo, b + 0.5, to - 7.4, V - 0.5, TALL), yardOf(L, to + 7.4, b + 0.5, hi, V - 0.5, TALL);
  shut(F, V * 0.5);
  apronThings(F, 0, V);
  return F.leave(to, V);
}

/** Over to the landward edge, where the trains are loaded, and along one of them. */
function boxTrain(F: Front): boolean {
  const { L } = F;
  const [lo, hi] = [-F.I + 1, F.W - F.apron];
  const to = lo + 13.4;
  if (to > -11) return false;
  const a = L.n(12, 20);
  const b = a + -to * L.n(1, 1.5);
  const c = b + L.n(74, 128);
  const V = c + L.n(16, 24);
  if (!F.claim(V)) return false;
  F.ground(V, F.kind, [], quayEdge(F));
  L.to(0, 3, 14, { hw: 4.6 }).to(0, a, 26).to(to, b, 26, { hw: 4.4 }).to(to, V - 3, 14);
  // The train: flat wagons end to end, a box on most of them; blocks at its ends and along the way.
  for (let v = b - 4; v + 13 < c + 6; v += 13.4) if (L.r() < 0.86) L.good('boxes', lo + 2.6, v + 6.4, 2.44, 2.6 * (L.r() < 0.3 ? 2 : 1), 12.2);
  for (const v of [b - 6, c + 7]) L.line('concrete', [[lo, v], [lo + 5.4, v]]);
  for (let v = b + L.n(16, 26); v < c - 10; v += L.n(40, 62)) L.good('straddle', to + 12, v, 5, 11.5, 9.4, L.r() < 0.5 ? 0 : Math.PI);
  yardOf(L, lo, 0.5, -7.4 - Math.max(0, 4 - a), a, TALL);
  yardOf(L, 7.4, 0.5, hi, b, TALL);
  yardOf(L, to + 16, b + 1, hi, V - 0.5, [3, 5]);
  shut(F, b);
  shut(F, V * 0.8);
  apronThings(F, 0, V);
  return F.leave(to, V);
}

export const STACK_SPACES: Record<string, HarborSpace> = {
  boxBack: { len: 290, W: 48, I: 22, put: boxBack },
  boxSlant: { len: 120, W: 40, I: 20, put: boxSlant },
  boxTrain: { len: 175, W: 40, I: 26, put: boxTrain },
};
