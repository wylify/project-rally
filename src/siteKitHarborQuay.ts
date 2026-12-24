// The edge of a quay (worksHarbor.ts): its wall down into the water with fenders,
// ladders and weed, and what stands along it: bollards with a chain between
// them, a kerb of heavy timber.

import type { Edge } from './siteEdges';
import type { WorksPiece } from './siteMarkers';
import { shade } from './siteSkin';
import type { Skin, V } from './siteSkin';
import { ST } from './siteTiles';

/** How far under a quay's top the water stands (m). */
const WATER = 3.2;

export function quayWall(sk: Skin, dec: Skin, e: Edge, P: (u: number, y: number, o?: number) => V, r: () => number, near: boolean): void {
  void dec;
  const s = e.low || 1;
  const N: V = [e.n[0] * s, 0, e.n[1] * s];
  const top = e.top[0];
  // (One way of building it to a works.)
  const brick = Math.floor(e.seed / 77) % 3 === 0;
  const hex = brick ? 0x9a8674 : 0xa09c90;
  const n = Math.max(1, Math.round(e.L / 9));
  for (let i = 0; i < n; i++) {
    const [u, v] = [(i * e.L) / n, ((i + 1) * e.L) / n];
    const tone = 0.92 + r() * 0.14;
    const face = (y0: number, y1: number, t: number, c: number) => sk.set(t, c).poly([P(u, y0, 0.05 * s), P(v, y0, 0.05 * s), P(v, y1, 0.05 * s), P(u, y1, 0.05 * s)], N);
    face(top - WATER + 0.9, top - 0.35, brick ? ST.BRICK : ST.CONC, shade(hex, tone));
    // Weed as high as the tide comes, dark below it.
    face(top - WATER - 1.2, top - WATER + 0.9, ST.CONC, 0x4a5a44);
  }
  // Its coping of long stones, a little proud.
  sk.set(ST.CONC, 0xb8b4a6);
  sk.poly([P(0, top + 0.05, -0.7 * s), P(e.L, top + 0.05, -0.7 * s), P(e.L, top + 0.05, 0.16 * s), P(0, top + 0.05, 0.16 * s)], [0, 1, 0]);
  sk.poly([P(0, top - 0.36, 0.16 * s), P(e.L, top - 0.36, 0.16 * s), P(e.L, top + 0.05, 0.16 * s), P(0, top + 0.05, 0.16 * s)], N);
  if (!near) return;
  sk.poly([P(0, top - 0.36, 0.05 * s), P(e.L, top - 0.36, 0.05 * s), P(e.L, top - 0.36, 0.16 * s), P(0, top - 0.36, 0.16 * s)], [0, -1, 0]);
  for (let u = 3 + r() * 3; u < e.L - 1; u += 6.5 + r() * 2) {
    sk.set(ST.STEEL, 0x1c1d1f);
    // Tires on chains, or timbers.
    if (brick) sk.set(ST.WOOD, 0x4a3c2c).beam(P(u, top - WATER - 0.4, 0.3 * s), P(u, top - 0.2, 0.3 * s), 0.34);
    else {
      sk.tube(P(u, top - 1.5, 0.08 * s), P(u, top - 1.5, 0.42 * s), 0.62, 0.62, 10, s > 0 ? 1 : 1);
      sk.set(ST.STEEL, 0x6a6e70).beam(P(u, top - 1, 0.3 * s), P(u, top - 0.1, 0.18 * s), 0.07);
    }
  }
  if (e.L > 16)
    for (let u = 8 + r() * 10; u < e.L - 3; u += 34 + r() * 10) {
      sk.set(ST.STEEL, 0xb8862c);
      for (const o of [-0.24, 0.24]) sk.beam(P(u + o, top - WATER - 0.4, 0.26 * s), P(u + o, top + 0.1, 0.26 * s), 0.07);
      for (let y = top - WATER; y < top; y += 0.4) sk.beam(P(u - 0.24, y, 0.26 * s), P(u + 0.24, y, 0.26 * s), 0.05);
    }
}

type Draw = (sk: Skin, dec: Skin, p: WorksPiece, r: () => number) => void;

const bollard = (sk: Skin, x: number): void => {
  sk.set(ST.STEEL, 0x2e3234).turned(x, 0, [[0.26, 0], [0.2, 0.12], [0.17, 0.5], [0.27, 0.62], [0.27, 0.74], [0.12, 0.82]], 8);
  sk.set(ST.PANEL, 0xd8d4c4).turned(x, 0, [[0.185, 0.3], [0.18, 0.44]], 8);
};

export const QUAY_PIECES: Record<string, Draw> = {
  /** A bollard and the chain on to the next. */
  chain(sk, _d, p) {
    const a = p.w / 2;
    bollard(sk, -a);
    sk.set(ST.STEEL, 0x5a5e60);
    const at = (t: number): V => [-a + p.w * t, 0.56 - 0.26 * (1 - (2 * t - 1) ** 2), 0];
    for (let k = 0; k < 5; k++) sk.beam(at(k / 5), at((k + 1) / 5), 0.09, 0.09);
  },
  kerb(sk, _d, p) {
    const n = 2;
    for (let k = 0; k < n; k++) {
      const w = p.w / n;
      sk.set(ST.WOOD, k % 2 ? 0x4a4036 : 0xc8a83a).box(-p.w / 2 + (k + 0.5) * w, 0.3, 0, w - 0.05, 0.42, 0.42, 0);
      sk.set(ST.CONC, 0x8a867a).box(-p.w / 2 + (k + 0.5) * w, 0.06, 0, 0.4, 0.14, 0.5);
    }
  },
};
export const QUAY_FAR: Record<string, (sk: Skin, p: WorksPiece) => void> = {
  chain(sk, p) {
    sk.at(p.x, p.y, p.z, p.rot);
    sk.set(ST.STEEL, 0x2e3234).box(-p.w / 2, 0.4, 0, 0.42, 0.8, 0.42);
    sk.at();
  },
  kerb(sk, p) {
    sk.at(p.x, p.y, p.z, p.rot);
    sk.set(ST.WOOD, 0x8a7438).box(0, 0.3, 0, p.w, 0.42, 0.42);
    sk.at();
  },
};
