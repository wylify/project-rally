// More ways through a container terminal (worksHarborSpaces.ts), each of another shape
// on the map: there and back between the stacks, on the slant across the yard, along the
// train at its landward edge, in one long curve, down lanes that lie at an angle. So that two terminals of the same length are not the same way.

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
  // (Long lanes: time to be fast between one pair of corners and the next.)
  const c = a + L.n(92, 116);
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

/** Deepest and shallowest spot of a rectangle turned `deg` about (u, v), and how far along it lies. */
const reach = (u: number, v: number, deg: number, [a, b, c, d]: readonly number[]) => {
  const [s, k] = [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)];
  const p = [[a, b], [c, b], [c, d], [a, d]].map(([x, y]) => [u + x * k + y * s, v - x * s + y * k]);
  return { u0: Math.min(...p.map((q) => q[0])), u1: Math.max(...p.map((q) => q[0])), v0: Math.min(...p.map((q) => q[1])), v1: Math.max(...p.map((q) => q[1])) };
};

/** In one long S between stacks that stand along the bend. */
function boxCurve(F: Front): boolean {
  const { L } = F;
  const [lo, hi] = [-F.I + 1, F.W - F.apron];
  const s = pick([-1, 1], L.r());
  const th = (L.n(40, 49) * Math.PI) / 180;
  const R = L.n(46, 66);
  const T = R * Math.tan(th / 2);
  const to = s * 2 * T * Math.sin(th);
  if (Math.min(0, to) - 9 < lo || Math.max(0, to) + 9 > hi) return false;
  const a = T + L.n(6, 14);
  const b = a + 2 * T * Math.cos(th);
  const V = b + T + L.n(6, 14);
  if (!F.claim(V)) return false;
  F.ground(V, F.kind, [], quayEdge(F));
  L.call('narrows', 'LONG BENDS BETWEEN STACKS', 24, V - 30);
  L.to(0, 3, 14, { hw: 5.2 }).to(0, a, R).to(to, b, R).to(to, V - 2, 14);
  // Both bends: the middle each goes round, the angle it begins and ends at.
  const half = 7.1;
  for (const [cu, cv, e, from] of [[s * R, a - T, s, 0], [to - s * R, b + T, -s, th]] as const)
    for (const o of [-1, 1]) {
      // (`o` 1: on the inside of the bend.)
      const rows = o > 0 ? 1 : 2;
      for (let row = 0; row < rows; row++) {
        const rad = R - o * (half + 1.3 + row * 2.7);
        const near = o > 0 ? rad - 1.3 : rad - 1.3;
        const n = Math.floor((th * near) / 12.9);
        const tiers = Math.round(L.n(2, 4));
        for (let i = 0; i < n; i++) {
          const w = ((i + 0.5) / n) * th;
          const ang = from ? th - w : w;
          // Heading so far, to the right (+) or left.
          const g = s * ang;
          const [u, v] = [cu - e * Math.cos(ang) * rad, cv + (from ? -1 : 1) * Math.sin(ang) * rad];
          if (u - 7 < lo || u + 7 > hi + 6 || v < 6.6 || v > V - 6.6) continue;
          L.good('boxes', u, v, 2.44, 2.6 * Math.max(1, tiers - (L.r() < 0.3 ? 1 : 0)), 12.2, -g);
        }
      }
    }
  // Beyond them the yard as usual.
  const at = (v: number) => (v < a - T ? 0 : v > b + T ? to : to * (0.5 - 0.5 * Math.cos((Math.PI * (v - a + T)) / (b - a + 2 * T))));
  const n = Math.round(V / 13);
  for (let i = 0; i < n; i++) {
    const [v0, v1] = [(V * i) / n + 0.3, (V * (i + 1)) / n - 0.3];
    const [p, q] = [Math.min(at(v0), at(v1)), Math.max(at(v0), at(v1))];
    yardOf(L, lo, v0, p - 22, v1, [2, 4]), yardOf(L, q + 22, v0, hi, v1, [2, 4]);
  }
  shut(F, V * 0.5);
  apronThings(F, 0, V);
  return F.leave(to, V);
}

/** Down a lane that lies at an angle to the quay, and all the stacks along it with it. */
function boxSkew(F: Front): boolean {
  const { L } = F;
  const [lo, hi] = [-F.I + 1, F.W - F.apron];
  const list = [-1, 1].map((s) => s * L.n(30, 50)).filter((u) => u > lo + 9 && u < hi - 9);
  if (!list.length) return false;
  const to = pick(list, L.r());
  const deg = L.n(27, 38) * Math.sign(to);
  const long = Math.abs(to) / Math.sin((Math.abs(deg) * Math.PI) / 180);
  const a = L.n(16, 24);
  const b = a + long * Math.cos((deg * Math.PI) / 180);
  const V = b + L.n(18, 28);
  if (!F.claim(V)) return false;
  F.ground(V, F.kind, [], quayEdge(F));
  L.call('narrows', 'LANE AT AN ANGLE', 22, long);
  L.to(0, 3, 14, { hw: 4.8 }).to(0, a, 34).to(to, b, 34).to(to, V - 3, 14);
  // In the lane's own frame: blocks two deep on either side, where the yard has room for them.
  const n = Math.max(2, Math.round((long + 24) / 13.4));
  for (const s of [-1, 1]) for (let row = 0; row < 3; row++) for (let i = 0; i < n; i++) {
    const [v0, v1] = [-12 + ((long + 24) * i) / n, -12 + ((long + 24) * (i + 1)) / n - 0.4];
    // (The first rows stand clear of the corners.)
    const inner = 7 + row * 8.4;
    const o = [s < 0 ? -inner - 7.8 : inner, v0, s < 0 ? -inner : inner + 7.8, v1] as const;
    const q = reach(0, a, deg, o);
    if (q.u0 < lo || q.u1 > hi || q.v0 < 0.4 || q.v1 > V - 0.4) continue;
    if ((q.v0 < a + 16 && q.u0 < 7.4 && q.u1 > -7.4) || (q.v1 > b - 16 && q.u0 < to + 7.4 && q.u1 > to - 7.4)) continue;
    F.turned(0, a, deg, () => yardOf(L, ...o, [2, 4]));
  }
  // What is left at both ends stands square again.
  yardOf(L, lo, 0.5, -24 - Math.max(0, -Math.sign(to) * 20), a, TALL);
  yardOf(L, to + 24 + Math.max(0, -Math.sign(to) * 20), b, hi, V - 0.5, TALL);
  shut(F, V * 0.5);
  apronThings(F, 0, V);
  return F.leave(to, V);
}

export const STACK_SPACES: Record<string, HarborSpace> = {
  boxBack: { len: 290, W: 48, I: 22, put: boxBack },
  boxSlant: { len: 120, W: 40, I: 20, put: boxSlant },
  boxCurve: { len: 160, W: 46, I: 22, put: boxCurve },
  boxSkew: { len: 130, W: 46, I: 22, put: boxSkew },
  boxTrain: { len: 175, W: 40, I: 26, put: boxTrain },
};
