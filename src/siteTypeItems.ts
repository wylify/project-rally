// The machines, stores and landmarks that belong to one type of factory
// building (siteTypeSpecs.ts puts them down). Added to the kit's list of
// things (`DRAW`, siteInside.ts); everything is drawn about its own middle,
// front to +z, within the box the plan gave it.

import { clamp } from './noise';
import { PIC, ST } from './siteArt';
import { DRAW, HOT } from './siteInside';
import { heap } from './siteMounds';
import type { Draw } from './siteInside';
import { trestles } from './siteKitPlan';
import type { Item, SitePlan } from './siteKitPlan';
import { roofY } from './siteStoreys';
import { Skin, shade } from './siteSkin';
import type { V } from './siteSkin';

const pick = <T>(a: readonly T[], q: number): T => a[Math.floor(q * a.length) % a.length];
const box = (sk: Skin, t: number, hex: number, x: number, y: number, z: number, w: number, h: number, d: number, skip = 8) => sk.set(t, hex).box(x, y, z, w, h, d, skip);
const MACHINE = [0x3f7a62, 0x4f6f8a, 0x8a7a3f, 0x7a4438, 0x5f6f66, 0x2f6a78];
const SNOW = 0xf2f6fa;

/** A picture-less gauge, a wheel, a lamp: small round things on a front. */
const dial = (sk: Skin, x: number, y: number, z: number, r: number, hex: number) => {
  sk.set(ST.STEEL, 0x2e3236).tube([x, y, z - 0.04], [x, y, z + 0.05], r, r, 8);
  sk.set(ST.PANEL, hex).disc([x, y, z + 0.06], [0, 0, 1], [1, 0, 0], r * 0.8, 8);
};
const wheel = (sk: Skin, x: number, y: number, z: number, r: number, hex: number, wide = 0.12) => {
  sk.set(ST.STEEL, hex).tube([x - wide / 2, y, z], [x + wide / 2, y, z], r, r, 12, 3);
};
/** A ladder standing off a wall that faces +z. */
const ladder = (sk: Skin, x: number, y0: number, y1: number, z: number) => {
  sk.set(ST.STEEL, 0xd8aa28);
  for (const s of [-0.24, 0.24]) sk.beam([x + s, y0, z], [x + s, y1, z], 0.06);
  for (let y = y0 + 0.4; y < y1; y += 0.45) sk.beam([x - 0.24, y, z], [x + 0.24, y, z], 0.04);
};
/** Railing round a square platform. */
const ringRail = (sk: Skin, x: number, y: number, z: number, w: number, d: number) => {
  sk.set(ST.STEEL, 0xd8aa28);
  const c: V[] = [[x - w / 2, y, z - d / 2], [x + w / 2, y, z - d / 2], [x + w / 2, y, z + d / 2], [x - w / 2, y, z + d / 2]];
  for (let i = 0; i < 4; i++) {
    const [a, b] = [c[i], c[(i + 1) % 4]];
    sk.beam(a, [a[0], y + 1.1, a[2]], 0.07);
    for (const h of [0.6, 1.08]) sk.beam([a[0], y + h, a[2]], [b[0], y + h, b[2]], 0.05);
  }
};

/** A box standing on whatever roof is under it: its walls end at the roof, so that nothing of it hangs under the ceiling. */
const onRoof = ({ p, sk }: { p: SitePlan; sk: Skin }, i: Item, w: number, h: number, d: number, tile: number, hex: number): number => {
  const [c, s] = [Math.cos(i.rot), Math.sin(i.rot)];
  const y = (x: number, z: number) => roofY(p, i.x + x * c + z * s, i.z - x * s + z * c) - i.y + 0.02;
  sk.set(tile, hex);
  const q: [number, number][] = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
  q.forEach(([x0, z0], k) => {
    const [x1, z1] = q[(k + 1) % 4];
    const n: V = ([[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]] as V[])[k];
    const [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2];
    for (const [a, b, e, f] of [[x0, z0, mx, mz], [mx, mz, x1, z1]]) sk.poly([[a, y(a, b), b], [e, y(e, f), f], [e, h, f], [a, h, b]], n);
  });
  sk.poly(q.map(([x, z]) => [x, h, z] as V), [0, 1, 0]);
  return Math.min(...q.map(([x, z]) => y(x, z)));
};
/** Where a round thing on the roof begins. */
const footOn = (p: SitePlan, i: Item): number => roofY(p, i.x, i.z) - i.y - 0.1;

const ITEMS: Record<string, Draw> = {
  // ---------------------------------------------------------------- steel and iron
  billets({ sk }, i, r) {
    box(sk, ST.STEEL, 0x4e5256, 0, 0.18, 0, i.w, 0.36, i.d);
    for (let k = 0; k < 6; k++) {
      const hot = r() < 0.55;
      sk.glow = hot ? [2.4 - r(), 0.9 - r() * 0.5, 0.22] : null;
      box(sk, ST.STEEL, hot ? 0xffa860 : 0x6a5a52, (r() - 0.5) * 0.2, 0.52, -i.d / 2 + 0.25 + k * 0.34, i.w - 0.5, 0.26, 0.26, 0);
      sk.glow = null;
    }
    for (const x of [-i.w / 2 + 0.2, i.w / 2 - 0.2]) for (const z of [-i.d / 2 + 0.1, i.d / 2 - 0.1]) box(sk, ST.STEEL, 0xc89a34, x, i.h / 2, z, 0.16, i.h, 0.16);
  },
  mould({ sk }, i, r) {
    // A pair of casting boxes, clamped; some just poured.
    const hex = pick([0x6a5444, 0x5a5a56, 0x7a5a40], r());
    box(sk, ST.STEEL, hex, 0, 0.22, 0, i.w, 0.44, i.d);
    box(sk, ST.STEEL, shade(hex, 1.12), 0, 0.62, 0, i.w * 0.97, 0.34, i.d * 0.96);
    box(sk, ST.RUBBLE, 0x9a7e54, 0, 0.8, 0, i.w * 0.84, 0.05, i.d * 0.8);
    if (r() < 0.4) {
      sk.glow = [2.8, 1.3, 0.4];
      for (const x of [-0.4, 0.45]) sk.set(ST.RUBBLE, 0xffc070).disc([x, 0.84, 0], [0, 1, 0], [1, 0, 0], 0.14, 7);
      sk.glow = null;
    }
    for (const x of [-i.w / 2, i.w / 2]) sk.set(ST.STEEL, 0x2e3032).beam([x, 0.3, -i.d * 0.3], [x, 0.3, i.d * 0.3], 0.1);
  },
  sandheap: (q, i, r) => heap(q.sk, i.w, i.h, i.d, r, ST.CONC, 0xb89a68),
  coalheap: (q, i, r) => heap(q.sk, i.w, i.h, i.d, r, ST.RUBBLE, 0x35363a),
  gravelheap: (q, i, r) => heap(q.sk, i.w, i.h, i.d, r, ST.RUBBLE, 0x9a9488),
  clayheap: (q, i, r) => heap(q.sk, i.w, i.h, i.d, r, ST.RUBBLE, 0xa0603e),
  dustheap: (q, i, r) => heap(q.sk, i.w, i.h, i.d, r, ST.CONC, 0xd0a868),
  cupola({ sk }, i) {
    // A shaft furnace on legs, glowing at its tap, up through the roof.
    const R = 1.1;
    for (const x of [-1, 1]) for (const z of [-1, 1]) box(sk, ST.STEEL, 0x4a4e50, x * 0.85, 0.8, z * 0.85, 0.24, 1.6, 0.24);
    sk.set(ST.SEAM, 0x7a5646).tube([0, 1.5, 0], [0, i.h, 0], R, R * 0.92, 12, 2);
    sk.set(ST.STEEL, 0x3e4244);
    for (let y = 2.6; y < i.h - 1; y += 2.4) sk.tube([0, y, 0], [0, y + 0.16, 0], R + 0.08, R + 0.08, 12);
    sk.set(ST.STEEL, 0x6a7074).tube([0, 2.1, 0], [0, 2.5, 0], R + 0.42, R + 0.42, 12, 3);
    sk.glow = HOT;
    box(sk, ST.STEEL, 0xffc070, 0, 1.75, R + 0.02, 0.4, 0.36, 0.2, 0);
    sk.poly([[-0.14, 1.6, R + 0.1], [0.14, 1.6, R + 0.1], [0.14, 1.05, 1.45], [-0.14, 1.05, 1.45]], [0, 0.6, 0.6]);
    sk.glow = null;
    box(sk, ST.STEEL, 0x54483e, 0, 0.55, 1.35, 1.5, 1.1, 0.3, 0);
  },
  shelf({ sk }, i, r) {
    const hex = pick([0x7a5e42, 0x5a6468, 0x6a6a5a], r());
    sk.set(ST.WOOD, hex);
    for (const x of [-i.w / 2 + 0.06, 0, i.w / 2 - 0.06]) sk.box(x, i.h / 2, 0, 0.1, i.h, i.d);
    for (let y = 0.15; y < i.h; y += 0.75) {
      sk.set(ST.WOOD, hex).box(0, y, 0, i.w, 0.07, i.d, 0);
      for (let k = 0; k < 5; k++) if (r() < 0.75) box(sk, r() < 0.5 ? ST.WOOD : ST.STEEL, pick([0xb08a58, 0x8a4a38, 0x4f6f8a, 0x9a9a8a, 0xc8a878], r()), (k / 5 - 0.4) * i.w, y + 0.22, 0, 0.5, 0.2 + r() * 0.25, i.d * 0.6, 0);
    }
  },
  bench({ sk }, i, r) {
    // Work bench with a vice, a board of tools behind it.
    box(sk, ST.WOOD, 0x8a6a48, 0, 0.86, 0.02, i.w, 0.1, i.d, 0);
    for (const x of [-i.w * 0.44, i.w * 0.44]) box(sk, ST.STEEL, 0x4a5458, x, 0.41, 0, 0.12, 0.82, i.d * 0.8);
    box(sk, ST.STEEL, 0x3f6f62, i.w * 0.2, 0.42, 0, i.w * 0.36, 0.7, i.d * 0.8);
    box(sk, ST.STEEL, 0x2f5f8a, -i.w * 0.3, 1.02, 0.2, 0.22, 0.24, 0.36, 0);
    box(sk, ST.WOOD, 0x6a5a48, 0, 1.45, -i.d / 2 + 0.05, i.w, 0.84, 0.06, 0);
    for (let k = 0; k < 6; k++) box(sk, ST.STEEL, pick([0xc0c4c4, 0xb04a34, 0xd8aa28], r()), -i.w * 0.42 + k * i.w * 0.16, 1.5, -i.d / 2 + 0.1, 0.07, 0.3 + r() * 0.2, 0.04, 0);
  },
  office({ sk, env }, i, r) {
    // The foreman's box: boarded below, glass above.
    const hex = pick([0x5f7f6c, 0x7a6a50, 0xa8b0a8, 0x6a7a88], r());
    const [w, h, d] = [i.w, i.h, i.d];
    box(sk, ST.WOOD, hex, 0, 0.5, 0, w, 1, d);
    box(sk, ST.PANEL, 0xd8d4c4, 0, h - 0.1, 0, w + 0.24, 0.2, d + 0.24, 0);
    if (env.night || env.dull) sk.glow = [1.5, 1.25, 0.8];
    for (const [n, a, b] of [[[0, 0, 1], w, d], [[0, 0, -1], w, d], [[1, 0, 0], d, w], [[-1, 0, 0], d, w]] as [V, number, number][]) {
      const s: V = [n[2], 0, -n[0]];
      const c = (u: number, y: number): V => [n[0] * b / 2 + s[0] * u, y, n[2] * b / 2 + s[2] * u];
      sk.set(ST.WORKS, 0xffffff).poly([c(-a / 2, 1), c(a / 2, 1), c(a / 2, h - 0.2), c(-a / 2, h - 0.2)], n, [[0, 0], [0.8, 0], [0.8, 0.4], [0, 0.4]]);
    }
    sk.glow = null;
    box(sk, ST.WOOD, shade(hex, 0.8), w * 0.3, 1.02, d / 2 + 0.03, 0.9, 2.02, 0.06);
  },
  htank({ sk }, i, r) {
    const R = i.d * 0.4;
    const y = R + 0.6;
    sk.set(ST.SEAM, pick([0x9aa4a4, 0x6a8a94, 0xa8704a, 0x7a8a6a], r()));
    sk.tube([-i.w / 2 + 0.4, y, 0], [i.w / 2 - 0.4, y, 0], R, R, 12);
    for (const s of [-1, 1]) sk.tube([s * (i.w / 2 - 0.4), y, 0], [s * (i.w / 2 - 0.08), y, 0], R, R * 0.6, 12, 1);
    for (const x of [-i.w * 0.28, i.w * 0.28]) box(sk, ST.CONC, 0x8a8880, x, 0.35, 0, 0.5, 0.7, i.d * 0.7);
    sk.set(ST.STEEL, 0xb04a34).tube([i.w * 0.1, y + R * 0.9, 0], [i.w * 0.1, i.h, 0], 0.12, 0.12, 6, 1);
    sk.set(ST.STEEL, 0x5a6064).tube([-i.w * 0.15, y - R * 0.8, R * 0.4], [-i.w * 0.15, 0.1, R * 0.9], 0.1, 0.1, 6);
    dial(sk, i.w * 0.2, y, R + 0.02, 0.16, 0xf0f0e0);
  },
  pump({ sk }, i, r) {
    const hex = pick(MACHINE, r());
    box(sk, ST.CONC, 0x8a8880, 0, 0.14, 0, i.w, 0.28, i.d * 0.8);
    sk.set(ST.STEEL, hex).tube([-i.w * 0.42, 0.72, 0], [0, 0.72, 0], 0.4, 0.4, 10, 3);
    sk.set(ST.STEEL, shade(hex, 0.75));
    for (const x of [-0.3, -0.2, -0.1]) sk.tube([i.w * x, 0.72, 0], [i.w * x + 0.04, 0.72, 0], 0.45, 0.45, 10, 3);
    sk.set(ST.STEEL, 0x7e868a).tube([0, 0.72, 0], [i.w * 0.2, 0.72, 0], 0.1, 0.1, 6);
    sk.set(ST.STEEL, shade(hex, 1.1)).tube([i.w * 0.3, 0.75, -0.24], [i.w * 0.3, 0.75, 0.24], 0.46, 0.46, 11, 3);
    sk.set(ST.STEEL, 0x8a9094).tube([i.w * 0.3, 0.9, 0], [i.w * 0.3, i.h, 0], 0.15, 0.15, 7, 1);
    sk.tube([i.w * 0.3, 0.75, 0.2], [i.w * 0.3, 0.75, i.d / 2], 0.15, 0.15, 7, 1);
    sk.set(ST.STEEL, 0xb83a2c).tube([i.w * 0.3, i.h * 0.86, 0.15], [i.w * 0.3, i.h * 0.86, 0.24], 0.2, 0.2, 8, 1);
  },
  // ---------------------------------------------------------------- power
  turbine({ sk, dec }, i, r) {
    // On its plinth: exciter, generator, low and high pressure casings, steam pipes down into the floor.
    const [w, h, d] = [i.w, i.h, i.d];
    const hex = pick([0x3f7a6a, 0x5a7a8a, 0x8a8a70, 0x9a4a3a, 0xa8aca4], r());
    box(sk, ST.CONC, 0xa09c90, 0, 0.4, 0, w, 0.8, d);
    box(sk, ST.PANEL, 0x5a5044, 0, 0.84, 0, w * 0.96, 0.08, d * 0.94);
    const y = 0.88 + (h - 1) * 0.36;
    const R = (h - 1) * 0.42;
    const S = (x0: number, x1: number, r0: number, r1: number, c: number, caps = 3) => sk.set(ST.SEAM, c).tube([x0 * w, y, 0], [x1 * w, y, 0], r0 * R, r1 * R, 14, caps);
    S(-0.47, -0.4, 0.45, 0.45, 0x8a9094);
    S(-0.38, -0.08, 0.92, 0.92, hex);
    sk.set(ST.STEEL, shade(hex, 0.75));
    for (const x of [-0.36, -0.24, -0.11]) sk.tube([x * w, y, 0], [(x + 0.012) * w, y, 0], R * 0.97, R * 0.97, 14, 3);
    S(-0.07, 0.0, 0.3, 0.3, 0x8a9094);
    S(0.0, 0.09, 0.7, 1.05, hex);
    S(0.09, 0.2, 1.05, 1.05, shade(hex, 1.08));
    S(0.2, 0.29, 1.05, 0.62, hex);
    S(0.3, 0.44, 0.55, 0.42, shade(hex, 0.9));
    for (const x of [-0.24, 0.14, 0.37]) box(sk, ST.STEEL, shade(hex, 0.7), x * w, 0.88 + (y - 0.88) / 2, 0, w * 0.1, y - 0.88, d * 0.5);
    sk.set(ST.SEAM, 0xd8d4c8);
    for (const z of [-0.3, 0.3]) {
      sk.tube([w * 0.37, y + R * 0.3, z * d * 0.5], [w * 0.37, h - 0.1, z * d * 0.8], 0.2, 0.2, 8);
      sk.tube([w * 0.37, h - 0.12, z * d * 0.8], [w * 0.45, h - 0.12, z * d * 0.8], 0.2, 0.2, 8, 3);
      sk.tube([w * 0.45, h - 0.1, z * d * 0.8], [w * 0.45, 0.8, z * d * 0.8], 0.2, 0.2, 8);
    }
    sk.set(ST.STEEL, 0xd8b24a);
    for (const z of [-1, 1]) {
      for (let k = 0; k <= 5; k++) sk.beam([(k / 5 - 0.5) * w * 0.98, 0.8, z * d * 0.485], [(k / 5 - 0.5) * w * 0.98, 1.85, z * d * 0.485], 0.06);
      for (const q of [1.35, 1.85]) sk.beam([-w * 0.49, q, z * d * 0.485], [w * 0.49, q, z * d * 0.485], 0.05);
    }
    dec.set(0, 0xffffff);
    const M = 1.2;
    dec.picture([-w * 0.24 - M / 2, 1.0, d * 0.5 + 0.02], [M, 0, 0], [0, M / 2, 0], [0, 0, 1], PIC.NOTICE);
  },
  boilerwall({ sk }, i, r) {
    // A boiler as high as there is room: brick and steel, tubes, galleries, a row of fire doors.
    const [w, h, d] = [i.w, i.h, i.d];
    const brick = r() < 0.5;
    box(sk, brick ? ST.BRICK : ST.SEAM, brick ? 0x9a5a48 : pick([0x7a8488, 0x6a7a70, 0x8a7a68], r()), 0, h * 0.5, -d * 0.06, w, h, d * 0.84);
    sk.set(ST.STEEL, 0x4a5054);
    const n = Math.max(2, Math.round(w / 2.2));
    for (let k = 0; k <= n; k++) sk.box((k / n - 0.5) * w, h / 2, d * 0.37, 0.24, h, 0.22, 12);
    for (let y = 3.2; y < h - 1; y += 3) {
      sk.set(ST.STEEL, 0x4a5054).box(0, y - 0.3, d * 0.37, w, 0.26, 0.26, 0);
      if (h - y < 2) continue;
      sk.set(ST.STEEL, 0x6e7678).box(0, y, d * 0.44, w, 0.08, d * 0.13, 0);
      sk.set(ST.STEEL, 0xd8aa28).beam([-w / 2, y + 1, d * 0.5], [w / 2, y + 1, d * 0.5], 0.06);
      for (let k = 0; k <= n; k++) sk.beam([(k / n - 0.5) * w, y, d * 0.5], [(k / n - 0.5) * w, y + 1, d * 0.5], 0.06);
    }
    for (let k = 0; k < n; k++) {
      const x = ((k + 0.5) / n - 0.5) * w;
      box(sk, ST.STEEL, 0x34383a, x, 1.4, d * 0.375, 1.2, 1.3, 0.16, 0);
      sk.glow = [2.8, 1.25, 0.35];
      box(sk, ST.STEEL, 0xffb060, x, 1.42, d * 0.465 - 0.5 + 0.02, 0.62, 0.34, 0.02, 0);
      sk.set(ST.STEEL, 0xffb060).poly([[x - 0.3, 1.25, d * 0.375 + 0.09], [x + 0.3, 1.25, d * 0.375 + 0.09], [x + 0.3, 1.6, d * 0.375 + 0.09], [x - 0.3, 1.6, d * 0.375 + 0.09]], [0, 0, 1]);
      sk.glow = null;
    }
    sk.set(ST.SEAM, 0xc8c4b8);
    for (const x of [-w * 0.32, w * 0.3]) sk.tube([x, 2.6, d * 0.4], [x, h - 0.2, d * 0.4], 0.22, 0.22, 8, 1);
    sk.set(ST.SEAM, 0x8a5a44).tube([-w / 2, Math.min(h - 1, 6.4), d * 0.4], [w / 2, Math.min(h - 1, 6.4), d * 0.4], 0.5, 0.5, 10, 3);
  },
  transformer({ sk }, i, r) {
    const [w, h, d] = [i.w, i.h, i.d];
    box(sk, ST.CONC, 0x9a988e, 0, 0.15, 0, w, 0.9, d);
    const hex = pick([0x7a8a84, 0x8a9296, 0x6a7a6a], r());
    box(sk, ST.STEEL, hex, 0, 1.75, 0, w * 0.6, 2.3, d * 0.6);
    sk.set(ST.STEEL, shade(hex, 0.8));
    for (const s of [-1, 1]) for (let k = 0; k < 6; k++) sk.box(s * w * 0.38, 1.65, (k / 5 - 0.5) * d * 0.5, w * 0.14, 1.7, 0.07);
    sk.tube([-w * 0.2, 3.2, 0], [w * 0.2, 3.2, 0], 0.3, 0.3, 9, 3);
    for (const x of [-0.18, 0, 0.18]) {
      sk.set(ST.STEEL, 0x8a4a34);
      for (let k = 0; k < 4; k++) sk.tube([x * w, 2.9 + k * 0.24, d * 0.2], [x * w, 3.05 + k * 0.24, d * 0.2], 0.17, 0.1, 7);
      sk.set(ST.STEEL, 0xb0b4b4).beam([x * w, 2.9, d * 0.2], [x * w, h, d * 0.2], 0.05);
      sk.beam([x * w, h - 0.05, d * 0.2], [x * w, h - 0.05, -d / 2], 0.04);
    }
  },
  dome({ sk, env }, i) {
    // An accumulator: a fat steel dome with a stair winding up it.
    const R = i.w * 0.48;
    sk.set(ST.SEAM, 0xb0b4ac).turned(0, 0, [[R, -0.3], [R, i.h * 0.72], [R * 0.8, i.h * 0.9], [R * 0.4, i.h * 0.98], [0.02, i.h]], 16);
    if (env.snow) sk.set(ST.CONC, SNOW).turned(0, 0, [[R * 0.82, i.h * 0.9], [R * 0.4, i.h], [0.02, i.h + 0.05]], 16);
    sk.set(ST.STEEL, 0x5a6064);
    for (const y of [0.24, 0.48, 0.71]) sk.turned(0, 0, [[R + 0.05, i.h * y], [R + 0.05, i.h * y + 0.18]], 16);
  },
  // ---------------------------------------------------------------- cement, grain, stone
  kilntube({ sk }, i, r) {
    // A turning tube on two piers, sloping a little, fire at its lower end.
    const [w, h, d] = [i.w, i.h, i.d];
    const R = Math.min(1.5, d * 0.38);
    const y = (x: number) => h - R - 0.5 - 0.4 + (x / w) * 0.8;
    sk.set(ST.SEAM, pick([0xa8755a, 0x9a8a7a, 0x8a6a58], r())).tube([-w / 2, y(-w / 2), 0], [w / 2, y(w / 2), 0], R, R, 16, 3);
    for (const x of [-w * 0.32, w * 0.32]) {
      sk.set(ST.STEEL, 0x565c60).tube([x - 0.3, y(x), 0], [x + 0.3, y(x), 0], R + 0.18, R + 0.18, 16, 3);
      box(sk, ST.CONC, 0xb4aea0, x, (y(x) - R - 0.5) / 2, 0, 1.6, y(x) - R - 0.5, d * 0.9);
      for (const z of [-0.7, 0.7]) sk.set(ST.STEEL, 0x3e4448).tube([x - 0.4, y(x) - R * 0.85, z * R], [x + 0.4, y(x) - R * 0.85, z * R], 0.36, 0.36, 9, 3);
    }
    sk.set(ST.STEEL, 0x7a4a3a).tube([-0.24, y(0), 0], [0.24, y(0), 0], R + 0.34, R + 0.34, 18, 3);
    box(sk, ST.CONC, 0xa8a294, 0, (y(0) - R) / 2 - 0.3, d * 0.3, 1.4, y(0) - R - 0.4, 1);
    sk.glow = [2, 0.85, 0.25];
    sk.set(ST.STEEL, 0xffb060).disc([-w / 2 - 0.02, y(-w / 2), 0], [-1, 0, 0], [0, 0, 1], R * 0.55, 10);
    sk.glow = null;
  },
  kilnout({ p, sk }, i, r) {
    const [w, h, d] = [i.w, i.h, i.d];
    const R = 1.7;
    const y = (x: number) => h - R - 0.3 + (x / w) * 1.2 - 0.6;
    sk.set(ST.SEAM, pick([0xb07a5c, 0xa89a88, 0x9a6a54], r())).tube([-w / 2, y(-w / 2), 0], [w / 2, y(w / 2), 0], R, R, 16, 3);
    const n = Math.max(2, Math.round(w / 11));
    for (let k = 0; k <= n; k++) {
      const x = (k / n - 0.5) * (w - 4);
      sk.set(ST.STEEL, 0x565c60).tube([x - 0.35, y(x), 0], [x + 0.35, y(x), 0], R + 0.2, R + 0.2, 16, 3);
      const top = y(x) - R - 0.1;
      box(sk, ST.CONC, 0xb4aea0, x, top / 2 - 0.15, 0, 1.8, top + 0.3, 3.2);
    }
    box(sk, ST.SEAM, shade(p.style.wall, 0.95), -w / 2 + 0.4, y(-w / 2), 0, 2.4, R * 2.5, d * 0.95, 0);
    box(sk, ST.CONC, 0xb4aea0, -w / 2 + 0.4, (y(-w / 2) - R * 1.2) / 2 - 0.15, 0, 2.2, y(-w / 2) - R * 1.2 + 0.4, d * 0.7);
    sk.set(ST.SEAM, 0x9aa09c).tube([w * 0.1, y(0), R * 0.7], [w * 0.1, -0.2, d / 2 - 0.4], 0.3, 0.3, 8);
  },
  preheater({ p, sk, smoke, env }, i) {
    // An open tower with cyclones on its floors and a duct up one side.
    const [w, h, d] = [i.w, i.h, i.d];
    const n = Math.max(3, Math.round(h / 6));
    const F = h / n;
    sk.set(ST.CONC, shade(p.style.wall, 0.96));
    for (const x of [-1, 0, 1]) for (const z of [-1, 1]) sk.box(x * (w / 2 - 0.4), h / 2 - 0.2, z * (d / 2 - 0.4), 0.7, h + 0.4, 0.7);
    for (let k = 1; k <= n; k++) {
      sk.set(ST.CONC, env.snow && k === n ? SNOW : 0xb0aa9c).box(0, k * F - 0.2, 0, w, 0.4, d, 0);
      ringRail(sk, 0, k * F, 0, w - 0.2, d - 0.2);
      if (k === n) break;
      const s = k % 2 ? 1 : -1;
      const R = Math.min(w, d) * 0.24;
      sk.set(ST.SEAM, 0xc0baa8).turned(s * w * 0.18, 0, [[0.3, (k - 1) * F + 1.2], [R, k * F + 0.4], [R, k * F + F * 0.6], [R * 0.5, k * F + F * 0.74], [R * 0.5, k * F + F - 0.3]], 12);
    }
    box(sk, ST.SEAM, 0xa89a88, 0, F * 0.5, 0, w * 0.7, F * 0.94, d * 0.7);
    sk.set(ST.SEAM, 0xb0a898).tube([-w * 0.3, 0.5, -d * 0.2], [-w * 0.3, h + 4, -d * 0.2], 0.8, 0.8, 11, 1);
    for (let k = 0; k < n; k++) sk.set(ST.STEEL, 0x7a8084).beam([(k % 2 ? -1 : 1) * w * 0.4, k * F, d / 2 - 0.05], [(k % 2 ? 1 : -1) * w * 0.4, (k + 1) * F, d / 2 - 0.05], 0.6, 0.16);
    smoke.push({ x: i.x - w * 0.3 * Math.cos(i.rot) - d * 0.2 * Math.sin(i.rot), y: h + 4.2, z: i.z + w * 0.3 * Math.sin(i.rot) - d * 0.2 * Math.cos(i.rot), r: 0.9, kind: 'steam' });
  },
  silo({ p, sk, env }, i) {
    const R = i.w / 2;
    const brick = p.style.wallTile === ST.BRICK;
    sk.set(brick ? ST.BRICK : ST.CONC, brick ? p.style.wall : shade(p.style.wall, 0.94 + (i.seed % 5) * 0.03)).turned(0, 0, [[R, -0.4], [R, i.h]], 18);
    sk.set(ST.CONC, shade(p.style.wall, 0.82)).turned(0, 0, [[R + 0.02, i.h - 1.1], [R + 0.16, i.h - 1], [R + 0.16, i.h - 0.05], [R - 0.2, i.h]], 18);
    sk.set(ST.CONC, env.snow ? SNOW : 0xa8a498).turned(0, 0, [[R, i.h], [0.01, i.h + 0.35]], 18);
  },
  bin({ sk }, i, r) {
    // A bin on four legs with a cone below and a slide.
    const [w, h] = [i.w, i.h];
    const R = w * 0.46;
    const low = clamp(h * 0.36, 1.9, 3.4);
    sk.set(ST.STEEL, 0x5e666a);
    for (const x of [-1, 1]) for (const z of [-1, 1]) sk.box(x * R * 0.72, (low + 0.4) / 2, z * R * 0.72, 0.24, low + 0.4, 0.24);
    sk.set(ST.SEAM, pick([0xb8bcb4, 0xa8a088, 0x9aa8ac, 0xb09068], r())).turned(0, 0, [[0.24, low * 0.42], [R, low], [R, h - 0.3], [R * 0.6, h]], 14);
    sk.set(ST.STEEL, 0x6a7276).turned(0, 0, [[R + 0.05, low], [R + 0.05, low + 0.22]], 14);
    box(sk, ST.STEEL, 0x8a4a34, 0, low * 0.42 - 0.12, 0, 0.7, 0.24, 0.7, 0);
    ladder(sk, 0, 0.1, h - 0.4, R + 0.16);
  },
  elevator({ sk }, i) {
    for (const x of [-0.42, 0.42]) box(sk, ST.STEEL, 0x7a8a6a, x, i.h / 2, 0, 0.5, i.h, 0.6, 12);
    box(sk, ST.STEEL, 0x5a6a50, 0, 0.55, 0, i.w, 1.1, i.d);
    box(sk, ST.STEEL, 0x5a6a50, 0, i.h - 0.6, 0, i.w, 1, i.d, 0);
    sk.set(ST.SEAM, 0x9aa09a).beam([0.5, i.h - 1, i.d * 0.3], [0.5, i.h - 2.4, i.d * 0.5], 0.34);
  },
  sackpile({ sk }, i, r) {
    // Laid crosswise like bricks, bulging.
    const hex = pick([0xc8b088, 0xd8ccb0, 0xb89a70, 0xc4c0b4], r());
    box(sk, ST.WOOD, 0x8a6a48, 0, 0.07, 0, i.w, 0.14, i.d);
    const rows = Math.round((i.h - 0.14) / 0.27);
    for (let y = 0; y < rows; y++) {
      const n = 4;
      const top = y > rows - 3;
      for (let k = 0; k < n; k++) {
        if (top && r() < 0.25) continue;
        const x = ((k + 0.5) / n - 0.5) * i.w * 0.98 + (y % 2 ? 0.06 : -0.06);
        sk.set(ST.CONC, shade(hex, 0.86 + r() * 0.2)).box(x, 0.14 + y * 0.27 + 0.13, (r() - 0.5) * 0.08, i.w / n - 0.05, 0.25, i.d * (0.9 + r() * 0.08), y ? 0 : 8);
      }
    }
  },
  jaw({ sk }, i, r) {
    // Jaw crusher on its block: a mouth, two flywheels, the drop below.
    const [w, h, d] = [i.w, i.h, i.d];
    const hex = pick([0xc08a34, 0x5a7a62, 0x9a5038], r());
    box(sk, ST.CONC, 0x9a968a, 0, h * 0.17, 0, w, h * 0.34, d);
    box(sk, ST.STEEL, hex, 0, h * 0.52, 0, w * 0.62, h * 0.36, d * 0.66);
    const [a, e] = [w * 0.36, d * 0.42];
    const [y0, y1] = [h * 0.7, h];
    for (const [n, q] of [[[0, 0, 1], [[-0.7, 1], [0.7, 1]]], [[0, 0, -1], [[-0.7, -1], [0.7, -1]]], [[1, 0, 0], [[0.7, -1], [0.7, 1]]], [[-1, 0, 0], [[-0.7, -1], [-0.7, 1]]]] as [V, number[][]][]) {
      const lo = q.map(([x, z]) => [x * a, y0, z * e * 0.7] as V);
      const hi = q.map(([x, z]) => [Math.sign(x) * a * 1.2, y1, z * e] as V);
      for (const s of [1, -1]) sk.set(ST.STEEL, shade(hex, 0.85)).poly([lo[0], lo[1], hi[1], hi[0]], [n[0] * s, n[1], n[2] * s]);
    }
    box(sk, ST.RUBBLE, 0x9a9488, 0, y0 + 0.25, 0, a * 1.4, 0.5, e * 1.3);
    for (const x of [-1, 1]) wheel(sk, x * w * 0.4, h * 0.54, 0, h * 0.24, 0x3e4448, 0.34);
    sk.set(ST.STEEL, 0x7e868a).tube([-w * 0.44, h * 0.54, 0], [w * 0.44, h * 0.54, 0], 0.14, 0.14, 8, 3);
  },
  sieve({ sk }, i, r) {
    // A shaking screen on springs, sloping to its chute.
    const [w, h, d] = [i.w, i.h, i.d];
    sk.set(ST.STEEL, 0x5a6266);
    for (const x of [-1, 1]) for (const z of [-1, 1]) sk.box(x * w * 0.4, h * 0.22 + (x > 0 ? 0 : h * 0.12), z * d * 0.42, 0.2, h * (x > 0 ? 0.44 : 0.68), 0.2);
    const hex = pick([0x4f7a8a, 0xc08a34, 0x6a7a5a], r());
    const c = (x: number, z: number, o: number): V => [x, h * 0.62 - (x / w) * h * 0.3 + o, z];
    const [a, e] = [w * 0.47, d * 0.46];
    for (const z of [-1, 1]) for (const s of [1, -1]) sk.set(ST.STEEL, hex).poly([c(-a, z * e, -0.3), c(a, z * e, -0.3), c(a, z * e, 0.6), c(-a, z * e, 0.6)], [0, 0, z * s]);
    for (const s of [1, -1]) sk.set(ST.STEEL, hex).poly([c(-a, -e, -0.3), c(-a, e, -0.3), c(-a, e, 0.6), c(-a, -e, 0.6)], [-s, 0, 0]);
    sk.set(ST.RUBBLE, 0x9a9488).poly([c(-a, -e, 0.12), c(a, -e, 0.12), c(a, e, 0.12), c(-a, e, 0.12)], [0, 1, 0]);
    sk.set(ST.STEEL, shade(hex, 0.7)).poly([c(-a, -e, -0.3), c(a, -e, -0.3), c(a, e, -0.3), c(-a, e, -0.3)], [0, -1, 0]);
    heap(sk.at(i.x, i.y, i.z, i.rot), w * 0.5, h * 0.24, d * 0.8, r, ST.RUBBLE, 0x9a9488);
  },
  dustbag({ sk }, i) {
    const [w, h, d] = [i.w, i.h, i.d];
    sk.set(ST.STEEL, 0x5a6266);
    for (const x of [-1, 1]) for (const z of [-1, 1]) sk.box(x * w * 0.4, h * 0.2, z * d * 0.4, 0.22, h * 0.46, 0.22);
    box(sk, ST.SEAM, 0xa8aca0, 0, h * 0.66, 0, w * 0.94, h * 0.5, d * 0.94, 0);
    sk.set(ST.SEAM, 0x9aa09a);
    for (const x of [-0.24, 0.24]) sk.turned(x * w, 0, [[0.16, h * 0.16], [w * 0.22, h * 0.42]], 8);
    sk.tube([0, h * 0.9, 0], [0, h, 0], 0.5, 0.4, 9, 1);
    sk.tube([0, h * 0.75, 0], [0, h * 0.75, -d / 2 - 0.1], 0.5, 0.5, 9);
  },
  sandbin({ sk }, i) {
    const [w, h, d] = [i.w, i.h, i.d];
    sk.set(ST.STEEL, 0x5a5650);
    for (const x of [-1, 1]) for (const z of [-1, 1]) sk.box(x * (w / 2 - 0.2), h * 0.22, z * (d / 2 - 0.2), 0.26, h * 0.5, 0.26);
    box(sk, ST.SHEET, 0x9a6a44, 0, h * 0.72, 0, w, h * 0.5, d, 0);
    sk.set(ST.STEEL, 0x7a5638).turned(0, 0, [[0.4, h * 0.24], [w * 0.5, h * 0.48]], 4, false, Math.PI / 4, Math.PI / 4 + Math.PI * 2);
    ladder(sk, w * 0.3, 0, h * 0.97, d / 2 + 0.1);
  },
  coalbridge({ p, sk, env }, i) {
    // A covered conveyor on trestles, from its pit at the ground up into the wall.
    const [w, h, d] = [i.w, i.h, i.d];
    const y = (z: number) => 1.2 + ((d / 2 - z) / d) * (h - 2.6);
    const [z0, z1] = [-d / 2 - 0.25, d / 2];
    const c = (x: number, z: number, o: number): V => [x, y(z) + o, z];
    const [a, H] = [w / 2 - 0.1, 2.3];
    const hex = p.style.wallTile === ST.SHEET ? p.style.wall2 : pick([0x8a9a94, 0x9a7a54, 0x7a8894], (i.seed % 100) / 100);
    const n = Math.max(2, Math.round(d / 6));
    for (const s of [-1, 1])
      for (let k = 0; k < n; k++) {
        const [u, v] = [z0 + ((z1 - z0) * k) / n, z0 + ((z1 - z0) * (k + 1)) / n];
        sk.set(ST.SHEET, hex).poly([c(s * a, u, 0), c(s * a, v, 0), c(s * a, v, H), c(s * a, u, H)], [s, 0, 0]);
        const m = (u + v) / 2;
        sk.set(ST.WORKS, 0xffffff).poly([c(s * (a + 0.03), m - 1, 1.1), c(s * (a + 0.03), m + 1, 1.1), c(s * (a + 0.03), m + 1, 1.8), c(s * (a + 0.03), m - 1, 1.8)], [s, 0, 0], [[k * 3, 0], [k * 3 + 0.5, 0], [k * 3 + 0.5, 0.2], [k * 3, 0.2]]);
      }
    sk.set(ST.SEAM, env.snow ? SNOW : 0x7e8488);
    for (const s of [-1, 1]) sk.poly([c(s * (a + 0.2), z0, H - 0.05), c(s * (a + 0.2), z1, H - 0.05), c(0, z1, H + 0.5), c(0, z0, H + 0.5)], [s * 0.4, 1, 0]);
    sk.set(ST.STEEL, 0x565c60).poly([c(-a, z0, 0), c(a, z0, 0), c(a, z1, 0), c(-a, z1, 0)], [0, -1, 0]);
    sk.set(ST.SHEET, hex).poly([c(-a, z1, 0), c(a, z1, 0), c(a, z1, H), c(0, z1, H + 0.5), c(-a, z1, H)], [0, 0, 1]);
    for (const s of [-1, 1]) for (const o of [-0.25, H]) sk.set(ST.STEEL, p.style.steel).beam(c(s * a, z0, o), c(s * a, z1, o), 0.18);
    for (const v of trestles(i)) {
      const top = y(v) - 0.2;
      for (const s of [-1, 1]) sk.set(ST.STEEL, p.style.steel).beam([s * w * 0.48, -0.3, v], [s * a * 0.8, top, v], 0.26);
      for (let k = 1; k * 3 < top; k++) sk.beam([-w * 0.42, k * 3 - 1.6, v], [w * 0.42, Math.min(top, k * 3), v], 0.12);
    }
    box(sk, ST.CONC, 0x9a968c, 0, 0.45, d / 2 - 1, w, 1.6, 2);
  },
  // ---------------------------------------------------------------- cloth, glass, wood, paper
  loom({ sk }, i, r) {
    const [w, h, d] = [i.w, i.h, i.d];
    const hex = pick([0x3f6a5a, 0x4a5a64, 0x7a3e34], r());
    for (const x of [-w / 2 + 0.08, w / 2 - 0.08]) {
      box(sk, ST.STEEL, hex, x, h * 0.36, 0, 0.14, h * 0.72, d * 0.9);
      box(sk, ST.STEEL, hex, x, h * 0.84, 0.05, 0.14, h * 0.32, 0.4);
    }
    box(sk, ST.STEEL, shade(hex, 1.15), 0, h - 0.08, 0.05, w, 0.14, 0.3, 0);
    // The cloth, from the beam at the back over the front and down on its roll.
    const cloth = pick([0xd8d0bc, 0xb84a3e, 0x4f74a0, 0xc8a04a, 0x7a9a6a], r());
    sk.set(ST.PANEL, cloth).tube([-w * 0.42, h * 0.5, -d * 0.36], [w * 0.42, h * 0.5, -d * 0.36], 0.24, 0.24, 8);
    sk.poly([[-w * 0.42, h * 0.62, -d * 0.3], [w * 0.42, h * 0.62, -d * 0.3], [w * 0.42, h * 0.52, d * 0.4], [-w * 0.42, h * 0.52, d * 0.4]], [0, 1, 0]);
    sk.tube([-w * 0.42, h * 0.32, d * 0.38], [w * 0.42, h * 0.32, d * 0.38], 0.18, 0.18, 8);
    box(sk, ST.WOOD, 0x8a6a48, 0, h * 0.72, 0.05, w * 0.86, 0.3, 0.06, 0);
    wheel(sk, w / 2, h * 0.45, -d * 0.1, 0.3, 0x2e3236);
  },
  spinner({ sk }, i, r) {
    // A long frame with bobbins in two rows.
    const [w, h, d] = [i.w, i.h, i.d];
    const hex = pick([0x4a6a70, 0x6a4a3e, 0x3f5a4a], r());
    const n = Math.round(w / 0.75);
    for (const x of [-w / 2 + 0.2, 0, w / 2 - 0.2]) box(sk, ST.STEEL, hex, x, h * 0.4, 0, 0.3, h * 0.8, d * 0.7);
    for (const y of [0.3, 0.75]) box(sk, ST.STEEL, shade(hex, 1.1), 0, h * y, 0, w, 0.12, d * 0.8, 0);
    const c = pick([0xe8e0cc, 0xd8b87a, 0xc86a5a, 0x7a9ab8], r());
    for (const z of [-1, 1]) for (let k = 0; k < n; k++) sk.set(ST.PANEL, k % 5 ? c : 0xe8e0cc).tube([((k + 0.5) / n - 0.5) * w * 0.96, h * 0.78, z * d * 0.3], [((k + 0.5) / n - 0.5) * w * 0.96, h, z * d * 0.24], 0.13, 0.08, 4, 1);
    box(sk, ST.STEEL, 0x2e3236, w / 2 - 0.1, h * 0.4, 0, 0.5, h * 0.7, d);
  },
  rolls({ sk }, i, r) {
    const c = pick([0xd8d0bc, 0xb84a3e, 0x4f74a0, 0xc8a04a], r());
    for (let k = 0; k < 5; k++) {
      const [z, y] = k < 3 ? [(k - 1) * 0.46, 0.24] : [(k - 3.5) * 0.46, 0.64];
      sk.set(ST.PANEL, r() < 0.6 ? c : 0xe0d8c4).tube([-i.w * 0.48, y, z], [i.w * 0.48, y, z], 0.23, 0.23, 6, 3);
    }
  },
  basket({ sk }, i, r) {
    box(sk, ST.WOOD, 0xa8845a, 0, 0.42, 0, i.w * 0.94, 0.64, i.d * 0.94);
    sk.set(ST.PANEL, pick([0xe8e0cc, 0xd8a0a0, 0xa8c0d8], r())).turned(0, 0, [[i.w * 0.42, 0.7], [i.w * 0.3, 0.92], [0.02, i.h]], 7);
    for (const x of [-0.4, 0.4]) wheel(sk, x * i.w, 0.12, i.d * 0.3, 0.12, 0x2e3032);
  },
  glassfurnace({ sk }, i) {
    // Round, brick, with working mouths all about and an iron walk; its hood goes up out of the hall.
    const R = i.w * 0.4;
    sk.set(ST.BRICK, 0xa05a44).turned(0, 0, [[R, 0], [R, 1.3], [R * 0.96, 2.6], [R * 0.7, 3.3], [R * 0.36, Math.max(3.9, i.h * 0.62)], [R * 0.32, i.h]], 14);
    sk.set(ST.STEEL, 0x3e4244);
    for (const y of [1.05, 2.5]) sk.turned(0, 0, [[R + 0.06, y], [R + 0.06, y + 0.16]], 14);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const P = (u: number, y: number, o: number): V => [c * (R + o) - s * u, y, s * (R + o) + c * u];
      sk.glow = [3.2, 1.9, 0.75];
      sk.set(ST.RUBBLE, 0xffd890).poly([P(-0.34, 1.35, 0.03), P(0.34, 1.35, 0.03), P(0.34, 1.95, 0.0), P(0, 2.12, 0), P(-0.34, 1.95, 0.0)], [c, 0, s]);
      sk.glow = null;
      sk.set(ST.STEEL, 0x55585a).beam(P(-0.55, 1.28, 0.16), P(0.55, 1.28, 0.16), 0.3, 0.08);
    }
    sk.set(ST.STEEL, 0x6e7476).turned(0, 0, [[R + 0.1, 0.42], [i.w * 0.49, 0.42], [i.w * 0.49, 0.3]], 14);
  },
  lehr({ sk }, i, r) {
    // The cooling oven: a long brick tunnel on iron, warm at one end, bottles coming out at the other.
    const [w, h, d] = [i.w, i.h, i.d];
    box(sk, ST.BRICK, 0x9a6248, -w * 0.1, h * 0.55, 0, w * 0.8, h * 0.7, d);
    for (const x of [-0.45, -0.1, 0.25]) box(sk, ST.STEEL, 0x45494c, x * w, h * 0.5, 0, 0.14, h, d + 0.08);
    box(sk, ST.STEEL, 0x54585a, w * 0.1, h * 0.42, 0, w * 0.8, 0.1, d * 0.7, 0);
    sk.glow = [2, 0.9, 0.3];
    sk.set(ST.STEEL, 0xffb060).poly([[-w * 0.5 - 0.02, h * 0.45, -d * 0.3], [-w * 0.5 - 0.02, h * 0.45, d * 0.3], [-w * 0.5 - 0.02, h * 0.75, d * 0.3], [-w * 0.5 - 0.02, h * 0.75, -d * 0.3]], [-1, 0, 0]);
    sk.glow = null;
    for (let k = 0; k < 8; k++) sk.set(ST.PANEL, pick([0x4f9a7a, 0x8ac0b0, 0x9a7a3a], r())).tube([w * (0.33 + (k % 4) * 0.04), h * 0.45, (k < 4 ? -1 : 1) * d * 0.16], [w * (0.33 + (k % 4) * 0.04), h * 0.68, (k < 4 ? -1 : 1) * d * 0.16], 0.09, 0.04, 5, 1);
  },
  glassrack({ sk }, i, r) {
    // Crates of bottles, green, brown and clear.
    box(sk, ST.WOOD, 0x8a6a48, 0, 0.08, 0, i.w, 0.16, i.d);
    for (let y = 0; y < 3; y++)
      for (let k = 0; k < 3; k++) {
        if (y === 2 && r() < 0.4) continue;
        const x = ((k + 0.5) / 3 - 0.5) * i.w;
        const c = pick([0x3f8a62, 0x8a5a2a, 0x9ac8c0, 0x4f7ab0], r());
        box(sk, ST.WOOD, 0xa8845a, x, 0.36 + y * 0.6, 0, i.w / 3 - 0.08, 0.36, i.d * 0.9, y ? 0 : 8);
        for (let q = 0; q < 6; q++) sk.set(ST.PANEL, c).tube([x + ((q % 3) - 1) * 0.24, 0.5 + y * 0.6, (q < 3 ? -1 : 1) * i.d * 0.2], [x + ((q % 3) - 1) * 0.24, 0.74 + y * 0.6, (q < 3 ? -1 : 1) * i.d * 0.2], 0.09, 0.05, 5, 1);
      }
  },
  cone({ p, sk, env, smoke }, i) {
    const [R, h] = [i.w * 0.49, i.h];
    const hex = p.style.wallTile === ST.BRICK ? p.style.wall : 0xa8664a;
    const prof: [number, number][] = [[R, -0.4], [R, 1.6], [R * 0.93, h * 0.18], [R * 0.74, h * 0.42], [R * 0.5, h * 0.68], [R * 0.32, h * 0.88], [R * 0.28, h - 0.3]];
    sk.set(ST.BRICK, hex).turned(0, 0, prof, 18);
    sk.set(ST.BRICK, shade(hex, 0.8)).turned(0, 0, [[R * 0.28, h - 0.9], [R * 0.34, h - 0.7], [R * 0.34, h], [R * 0.24, h]], 18);
    sk.set(ST.BRICK, 0x2a2422).disc([0, h - 0.1, 0], [0, 1, 0], [1, 0, 0], R * 0.25, 10);
    sk.set(ST.STEEL, 0x4a4440);
    for (const [r0, y] of [[R * 0.93, 0.18], [R * 0.74, 0.42], [R * 0.5, 0.68]]) sk.turned(0, 0, [[r0 + 0.07, h * y - 0.1], [r0 + 0.07, h * y + 0.12]], 18);
    // Arches round its foot.
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.3;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const P = (u: number, y: number): V => [c * (R + 0.03) - s * u, y, s * (R + 0.03) + c * u];
      sk.set(ST.STEEL, 0x2e2a28).poly([P(-0.8, 0), P(0.8, 0), P(0.8, 1.4), P(0.45, 1.5), P(-0.45, 1.5), P(-0.8, 1.4)], [c, 0, s]);
    }
    if (p.b.working || i.seed % 2) smoke.push({ x: i.x, y: h + 0.2, z: i.z, r: R * 0.24, kind: 'smoke' });
    void env;
  },
  framesaw({ sk }, i, r) {
    // A gang saw: a heavy frame, blades, a log halfway through it on its carriage.
    const [w, h, d] = [i.w, i.h, i.d];
    const hex = pick([0x3f7a62, 0x9a4a38, 0x4f6f8a], r());
    for (const z of [-1, 1]) box(sk, ST.STEEL, hex, 0, h / 2, z * d * 0.4, 0.7, h, 0.36);
    box(sk, ST.STEEL, hex, 0, h - 0.3, 0, 0.8, 0.6, d, 0);
    sk.set(ST.STEEL, 0xb8bcbc);
    for (const z of [-0.36, -0.12, 0.12, 0.36]) sk.box(0, h * 0.5, z, 0.12, h * 0.7, 0.03);
    box(sk, ST.STEEL, 0x4a5054, 0, 0.55, 0, w, 0.16, 0.9, 0);
    for (const x of [-0.46, -0.2, 0.2, 0.46]) box(sk, ST.STEEL, 0x4a5054, x * w, 0.25, 0, 0.16, 0.5, 0.8);
    log(sk, [-w / 2, 1.02, 0], [w / 2, 1.02, 0], 0.4);
    wheel(sk, 0, h * 0.72, d * 0.6 - 0.1, 0.5, 0x2e3236, 0.16);
  },
  planks({ sk }, i, r) {
    const n = Math.round(i.h / 0.42);
    const hex = pick([0xc89a62, 0xb88a56, 0xd0aa78], r());
    for (let y = 0; y < n; y++) {
      for (const x of [-0.36, 0, 0.36]) box(sk, ST.WOOD, 0x7a5a3a, x * i.w, 0.05 + y * 0.42, 0, 0.1, 0.1, i.d, y ? 0 : 8);
      sk.set(ST.WOOD, shade(hex, 0.88 + r() * 0.2)).box((r() - 0.5) * 0.12, 0.25 + y * 0.42, 0, i.w * 0.97, 0.3, i.d * 0.94, 0);
    }
  },
  logs: (q, i, r) => pile(q.sk, i.w, i.h, i.d, r),
  logstack({ sk }, i, r) {
    pile(sk, i.w, i.h * 0.95, i.d, r);
    sk.set(ST.STEEL, 0x6a5a48);
    for (const x of [-0.32, 0.32]) for (const z of [-1, 1]) sk.beam([x * i.w, -0.3, z * i.d * 0.5], [x * i.w, i.h, z * i.d * 0.5], 0.18);
  },
  sawcyclone({ p, sk }, i) {
    const h = i.h;
    sk.set(ST.STEEL, p.style.steel);
    for (const x of [-1, 1]) for (const z of [-1, 1]) sk.beam([x * 1.6, -0.3, z * 1.6], [x * 1.2, h * 0.6, z * 1.2], 0.2);
    for (const y of [0.2, 0.42]) for (const [a, b] of [[-1, 1], [1, -1]]) sk.beam([a * 1.5, h * (y - 0.12), 1.5], [b * 1.4, h * (y + 0.1), 1.4], 0.1);
    sk.set(ST.SEAM, 0xa8aca4).turned(0, 0, [[0.3, h * 0.32], [1.7, h * 0.66], [1.7, h * 0.88], [0.7, h * 0.94], [0.7, h]], 14);
    sk.tube([0, h * 0.8, -1.2], [0, h * 0.8, -i.d / 2 - 0.2], 0.55, 0.55, 9);
    sk.set(ST.STEEL, 0x7a8084).turned(0, 0, [[1.1, h], [0.05, h + 0.6]], 12, true);
    heap(sk, 3, 1.6, 3, () => 0.5, ST.RUBBLE, 0xd0a868);
  },
  burner({ sk, smoke }, i) {
    // A sheet-iron beehive that burns the bark, a wire dome on its top.
    const R = i.w * 0.48;
    sk.set(ST.SHEET, 0x8a5a3e).turned(0, 0, [[R, -0.3], [R * 0.86, i.h * 0.4], [R * 0.62, i.h * 0.8]], 14);
    sk.set(ST.STEEL, 0x4a4038).turned(0, 0, [[R * 0.64, i.h * 0.8], [R * 0.5, i.h * 0.93], [0.1, i.h]], 14);
    sk.set(ST.STEEL, 0x5e4434).turned(0, 0, [[R * 0.88, i.h * 0.4 - 0.1], [R * 0.88, i.h * 0.4 + 0.12]], 14);
    smoke.push({ x: i.x, y: i.h + 0.2, z: i.z, r: 1, kind: 'smoke' });
  },
  // ---------------------------------------------------------------- stores
  highrack({ sk }, i, r) {
    const [w, d] = [i.w, i.d];
    const h = Math.min(i.h, 8.4);
    const n = Math.round(w / 2.8);
    sk.set(ST.STEEL, 0x2f5f9a);
    for (let k = 0; k <= n; k++) {
      for (const z of [-0.5, 0.5]) sk.box((k / n - 0.5) * (w - 0.1), h / 2, z * (d - 0.1), 0.11, h, 0.11);
      if (k % 2 === 0) for (let y = 0.4; y < h - 1.5; y += 3) sk.beam([(k / n - 0.5) * (w - 0.1), y, -d / 2 + 0.05], [(k / n - 0.5) * (w - 0.1), y + 1.5, d / 2 - 0.05], 0.05);
    }
    const rows = Math.floor(h / 1.75);
    const mood = r();
    for (let y = 0; y < rows; y++) {
      const b = 0.12 + y * 1.75;
      if (y) for (const z of [-0.5, 0.5]) sk.set(ST.STEEL, 0xe07828).box(0, b - 0.06, z * (d - 0.1), w, 0.14, 0.06, 0);
      for (let k = 0; k < n; k++) {
        if (r() < 0.14) continue;
        const x = ((k + 0.5) / n - 0.5) * w;
        box(sk, ST.WOOD, 0x9a7a50, x, b + 0.08, 0, 2.3, 0.14, d * 0.92, 0);
        const t = r();
        const e = 0.8 + r() * 0.55;
        if (t < 0.45 + mood * 0.3) box(sk, ST.PANEL, pick([0xc8a070, 0xb88a5a, 0xd0b088], r()), x, b + 0.15 + e / 2, 0, 2.1, e, d * 0.86, 0);
        else if (t < 0.75) for (const s of [-0.55, 0.55]) box(sk, ST.PANEL, pick([0xd8dcd8, 0x7aa0b8, 0xb8c0a8, 0xc85a40], r()), x + s, b + 0.15 + e * 0.4, 0, 1, e * 0.8, d * 0.84, 0);
        else for (const s of [-0.7, 0, 0.7]) sk.set(ST.STEEL, pick([0x3f6a9a, 0xb04a34, 0x3f7a58], r())).tube([x + s, b + 0.15, 0], [x + s, b + 1.05, 0], 0.32, 0.32, 7, 1);
      }
    }
    for (const s of [-1, 1]) box(sk, ST.STEEL, 0xe8c030, s * (w / 2 - 0.02), 0.35, 0, 0.16, 0.7, d + 0.06);
  },
  bales({ sk }, i, r) {
    const c = pick([0xd8d0b8, 0xb8a078, 0xa8b0a8], r());
    for (let y = 0; y < 2; y++)
      for (let k = 0; k < 2; k++) {
        if (y && r() < 0.25) continue;
        const [x, h] = [(k - 0.5) * i.w * 0.5, i.h / 2 - 0.03];
        sk.set(ST.PANEL, shade(c, 0.88 + r() * 0.2)).box(x, h / 2 + y * h, 0, i.w * 0.47, h - 0.04, i.d * 0.92, y ? 0 : 8);
        for (const q of [-0.3, 0.3]) sk.set(ST.STEEL, 0x4a4238).box(x, h / 2 + y * h, q * i.d, i.w * 0.48, h - 0.02, 0.05, 8);
      }
  },
  casks({ sk }, i, r) {
    // Barrels lying in two layers.
    const R = i.h * 0.27;
    for (let k = 0; k < 5; k++) {
      const [x, y] = k < 3 ? [(k - 1) * R * 2.06, R] : [(k - 3.5) * R * 2.06, R * 2.72];
      const hex = pick([0x8a6440, 0x7a5636, 0x9a7048], r());
      const L = i.d * 0.46;
      sk.set(ST.WOOD, hex).tube([x, y, -L], [x, y, 0], R * 0.84, R, 10, 2);
      sk.tube([x, y, 0], [x, y, L], R, R * 0.84, 10, 1);
      for (const z of [-0.7, -0.25, 0.25, 0.7]) sk.set(ST.STEEL, 0x3e3c3a).tube([x, y, z * L - 0.04], [x, y, z * L + 0.04], R * (1.02 - Math.abs(z) * 0.12), R * (1.02 - Math.abs(z) * 0.12), 10);
    }
  },
  forklift({ sk }, i, r) {
    const hex = pick([0xe0a020, 0xd86a28, 0xc83a30], r());
    box(sk, ST.STEEL, hex, i.w * 0.14, 0.62, 0, i.w * 0.55, 0.7, i.d * 0.86, 0);
    box(sk, ST.STEEL, 0x2e3032, i.w * 0.36, 0.75, 0, 0.3, 0.8, i.d * 0.8, 0);
    for (const x of [-0.08, 0.34]) for (const z of [-1, 1]) sk.set(ST.STEEL, 0x1e2022).tube([x * i.w, 0.24, z * i.d * 0.3], [x * i.w, 0.24, z * i.d * 0.48], 0.25, 0.25, 9, 3);
    sk.set(ST.STEEL, 0x3a3e42);
    for (const z of [-1, 1]) {
      sk.box(-i.w * 0.2, 1.05, z * 0.32, 0.1, 2.1, 0.1);
      sk.beam([-i.w * 0.2, 0.1, z * 0.25], [-i.w * 0.5, 0.1, z * 0.25], 0.12, 0.05);
      sk.beam([-i.w * 0.1, 0.95, z * i.d * 0.36], [0, 2.02, z * i.d * 0.36], 0.06);
      sk.beam([i.w * 0.3, 1.1, z * i.d * 0.36], [i.w * 0.24, 2.02, z * i.d * 0.36], 0.06);
    }
    box(sk, ST.STEEL, hex, i.w * 0.12, 2.04, 0, i.w * 0.34, 0.07, i.d * 0.8, 0);
  },
  cnc({ sk, env }, i, r) {
    const [w, h, d] = [i.w, i.h, i.d];
    box(sk, ST.PANEL, 0xe0e4e2, 0, h / 2, 0, w, h, d);
    box(sk, ST.PANEL, pick([0x2f6fa0, 0xe07a28, 0x3f8a5a], r()), 0, h * 0.94, 0.01, w + 0.02, h * 0.13, d + 0.02, 0);
    box(sk, ST.GLAZE, 0xffffff, -w * 0.14, h * 0.52, d / 2 + 0.02, w * 0.5, h * 0.42, 0.05, 0);
    if (env.night || env.dull) sk.glow = [0.6, 1.1, 1.3];
    box(sk, ST.PANEL, 0x8ad0e8, w * 0.33, h * 0.62, d / 2 + 0.1, 0.5, 0.36, 0.12, 0);
    sk.glow = null;
    sk.set(ST.STEEL, 0x3a3e42).beam([w * 0.42, h, 0], [w * 0.42, h + 0.0, 0], 0.05);
  },
  barrow({ sk }, i, r) {
    sk.set(ST.WOOD, 0x8a6a48).box(0, 0.5, 0, i.w * 0.6, 0.1, i.d * 0.8, 0);
    for (const z of [-1, 1]) sk.beam([-i.w * 0.5, 0.75, z * i.d * 0.34], [i.w * 0.42, 0.42, z * i.d * 0.2], 0.07);
    sk.set(ST.STEEL, 0x3a3e40).tube([i.w * 0.36, 0.24, -0.05], [i.w * 0.36, 0.24, 0.05], 0.24, 0.24, 9, 3);
    for (const z of [-1, 1]) sk.beam([-i.w * 0.16, 0.5, z * i.d * 0.3], [-i.w * 0.2, 0, z * i.d * 0.3], 0.06);
    heap(sk.at(i.x, i.y + 0.5, i.z, i.rot), i.w * 0.6, 0.4, i.d * 0.8, r, ST.RUBBLE, 0x9a7a5a);
  },
  // ---------------------------------------------------------------- bricks, scrap
  kilnarch({ sk }, i, r) {
    // One chamber of a ring kiln: thick battered walls, a bricked-up or open arch, coal holes on top.
    const [w, h, d] = [i.w, i.h, i.d];
    const hex = 0x9a5642;
    const c = (x: number, y: number, s: number): V => [x, y, s * (d / 2 - 0.1 - y * 0.12)];
    for (const s of [-1, 1]) {
      sk.set(ST.BRICK, hex).poly([c(-w / 2, 0, s), c(w / 2, 0, s), c(w / 2, h, s), c(-w / 2, h, s)], [0, 0.1, s]);
      const A = Array.from({ length: 7 }, (_, k): [number, number] => [Math.cos((k / 6) * Math.PI) * 1, 1.35 + Math.sin((k / 6) * Math.PI) * 0.85]);
      const pts = ([[1, 0], ...A, [-1, 0]] as [number, number][]).map(([x, y]): V => {
        const q = c(x, y, s);
        return [q[0], q[1], q[2] + s * 0.03];
      });
      const open = r();
      sk.glow = open < 0.25 ? [1.9, 0.8, 0.25] : null;
      sk.set(open < 0.25 ? ST.RUBBLE : ST.BRICK, open < 0.25 ? 0xffa860 : open < 0.6 ? 0x2e2622 : 0xb87858).poly(pts, [0, 0, s]);
      sk.glow = null;
    }
    for (const s of [-1, 1]) sk.set(ST.BRICK, shade(hex, 0.9)).poly([[s * w / 2, 0, -d / 2 + 0.1], [s * w / 2, 0, d / 2 - 0.1], [s * w / 2, h, d / 2 - 0.1 - h * 0.12], [s * w / 2, h, -d / 2 + 0.1 + h * 0.12]], [s, 0, 0]);
    box(sk, ST.CONC, 0x8e8478, 0, h - 0.06, 0, w, 0.14, d - 0.16 - h * 0.24, 0);
    for (const x of [-1, 1]) sk.set(ST.STEEL, 0x4a4440).tube([x, h, 0], [x, h + 0.2, 0], 0.22, 0.18, 7, 1);
  },
  bricks({ sk }, i, r) {
    const n = Math.max(1, Math.round(i.w / 1.2));
    for (let k = 0; k < n; k++) {
      const x = ((k + 0.5) / n - 0.5) * i.w;
      const h = i.h * (0.7 + r() * 0.3);
      box(sk, ST.WOOD, 0x8a6a48, x, 0.07, 0, 1.08, 0.14, i.d * 0.94);
      box(sk, ST.BRICK, pick([0xc8684a, 0xb8583e, 0xd07a54, 0xc89a6a], r()), x, 0.14 + h / 2 - 0.07, 0, 1, h - 0.14, i.d * 0.88);
    }
  },
  dryshed({ sk, env }, i) {
    // Long, open, stacked with green bricks under a tiled roof.
    const [w, h, d] = [i.w, i.h, i.d];
    const n = Math.max(2, Math.round(w / 3.4));
    for (let k = 0; k <= n; k++) for (const z of [-1, 1]) box(sk, ST.WOOD, 0x6a4c34, (k / n - 0.5) * (w - 0.3), h * 0.33, z * (d / 2 - 0.3), 0.22, h * 0.7, 0.22);
    for (const s of [-1, 1]) {
      const [a, b]: V[] = [[-w / 2 - 0.3, h * 0.64, s * (d / 2 + 0.3)], [w / 2 + 0.3, h * 0.64, s * (d / 2 + 0.3)]];
      const q: V[] = [a, b, [w / 2 + 0.3, h, 0], [-w / 2 - 0.3, h, 0]];
      sk.set(env.snow ? ST.CONC : ST.SLATE, env.snow ? SNOW : 0xa8583e).poly(q, [0, 1, s * 0.5]);
      sk.set(ST.WOOD, 0x6a4c34).poly(q.map((v) => [v[0], v[1] - 0.1, v[2]] as V), [0, -1, -s * 0.5]);
    }
    for (let k = 0; k < n; k++) for (const z of [-1, 1]) box(sk, ST.BRICK, 0xb87a5a, ((k + 0.5) / n - 0.5) * (w - 0.3), h * 0.22, z * d * 0.22, w / n - 0.8, h * 0.46, 1);
  },
  cubes({ sk }, i, r) {
    // Pressed cars.
    const n = Math.max(1, Math.floor(i.w / 1.5));
    const rows = Math.round(i.h / 0.8);
    for (let y = 0; y < rows; y++) for (let k = 0; k < n; k++) for (const z of [-1, 1]) {
      if (y === rows - 1 && r() < 0.35) continue;
      sk.set(r() < 0.5 ? ST.RUBBLE : ST.STEEL, pick([0xa84a34, 0x3f6f94, 0xc8c4b8, 0x4f7a58, 0xc09034, 0x5a5e62, 0x8a5a40], r())).box(((k + 0.5) / n - 0.5) * i.w + (r() - 0.5) * 0.12, 0.4 + y * 0.8, z * i.d * 0.25 + (r() - 0.5) * 0.1, 1.34, 0.78, i.d * 0.46, y ? 0 : 8);
    }
  },
  // ---------------------------------------------------------------- by the water
  fishtable({ sk }, i, r) {
    box(sk, ST.STEEL, 0xa8b4b4, 0, 0.84, 0, i.w, 0.1, i.d, 0);
    for (const x of [-0.44, 0, 0.44]) for (const z of [-1, 1]) box(sk, ST.STEEL, 0x8a9696, x * i.w, 0.4, z * i.d * 0.4, 0.08, 0.8, 0.08);
    for (let k = 0; k < 7; k++) {
      const [x, z] = [(k / 7 - 0.43) * i.w, (r() - 0.5) * 0.6];
      sk.set(ST.PANEL, pick([0x9ab0b8, 0xc8d0d0, 0xb89a90], r())).beam([x, 0.95, z - 0.26], [x + 0.08, 0.95, z + 0.26], 0.16, 0.1);
    }
    if (r() < 0.6) box(sk, ST.PANEL, 0x3f7fa8, i.w * 0.42, 1.02, 0, 0.5, 0.26, 0.7, 0);
  },
  fishbox({ sk }, i, r) {
    const c = pick([0x3f7fa8, 0xd8dcd8, 0xc85a40, 0x4f9a7a], r());
    for (let k = 0; k < 3; k++) {
      const n = 1 + Math.floor(r() * Math.round(i.h / 0.3));
      const x = ((k + 0.5) / 3 - 0.5) * i.w;
      for (let y = 0; y < n; y++) sk.set(ST.PANEL, shade(c, 0.86 + r() * 0.22)).box(x + (r() - 0.5) * 0.05, 0.15 + y * 0.3, 0, i.w / 3 - 0.06, 0.27, i.d * 0.8, y ? 0 : 8);
      sk.set(ST.PANEL, 0xf0f6fa).box(x, n * 0.3 + 0.0, 0, i.w / 3 - 0.16, 0.05, i.d * 0.7, 0);
    }
  },
  icebin({ sk }, i, r) {
    box(sk, ST.PANEL, 0xb8c8cc, 0, i.h * 0.32, 0, i.w, i.h * 0.64, i.d);
    heap(sk.at(i.x, i.y + i.h * 0.6, i.z, i.rot), i.w * 0.94, i.h * 0.4, i.d * 0.94, r, ST.CONC, 0xf4faff);
  },
  icetower({ p, sk, env }, i) {
    const [w, h, d] = [i.w, i.h, i.d];
    box(sk, ST.PANEL, 0xe8ecea, 0, h / 2 - 0.2, 0, w, h - 0.4, d);
    for (const y of [0.34, 0.66]) box(sk, ST.PANEL, p.style.trim, 0, h * y, 0, w + 0.06, 0.6, d + 0.06, 0);
    box(sk, ST.CONC, env.snow ? SNOW : 0x9aa4a8, 0, h - 0.1, 0, w + 0.4, 0.5, d + 0.4, 0);
    sk.set(ST.SEAM, 0xa8b0b0).tube([w * 0.2, h * 0.6, d / 2 - 0.1], [w * 0.2, h * 0.3, d / 2 + 0.05], 0.3, 0.3, 8, 3);
    ladder(sk, -w * 0.3, 0, h - 0.4, d / 2 + 0.12);
  },
  hoistbay({ p, sk, dec }, i, r) {
    // Loading doors over each other, a beam and a hook under the gable.
    const { style } = p;
    const z = -i.d / 2;
    const n = Math.max(2, Math.round(i.h / 4));
    const F = i.h / n;
    const cut = (y0: number, y1: number) => p.b.doors.some((q) => {
      const c = q.side % 2 ? i.z : i.x;
      const mine = [0, 1, 2, 3].find((s) => Math.abs(Math.sin(i.rot - [0, Math.PI / 2, Math.PI, -Math.PI / 2][s])) < 0.1 && Math.cos(i.rot - [0, Math.PI / 2, Math.PI, -Math.PI / 2][s]) > 0);
      return q.side === mine && Math.abs(q.at - c) < q.w / 2 + 1.8 && q.y < y1 && q.y + q.h > y0;
    });
    for (let k = 0; k < n; k++) {
      const y = k * F + (k ? 0.5 : 0.05);
      if (cut(y - 0.2, y + 3)) continue;
      box(sk, ST.CONC, style.trim, 0, y + 1.35, z + 0.06, 2.6, 2.9, 0.14, 0);
      const open = k > 0 && r() < 0.3;
      box(sk, ST.WOOD, open ? 0x1e1a18 : style.door, 0, y + 1.3, z + 0.12, 2.2, 2.5, 0.1, 0);
      if (open) for (const s of [-1, 1]) box(sk, ST.WOOD, style.door, s * 1.2, y + 1.3, z + 0.5, 0.08, 2.5, 0.86, 0);
      else for (const q of [0.5, 2]) box(sk, ST.STEEL, 0x2e3032, 0, y + q, z + 0.18, 2.2, 0.1, 0.03, 0);
      if (k) box(sk, ST.STEEL, style.steel, 0, y - 0.04, z + 0.4, 2.4, 0.1, 0.8, 0);
    }
    sk.set(ST.STEEL, 0x2e3436).beam([0, i.h - 0.1, z - 0.2], [0, i.h - 0.1, i.d / 2], 0.2, 0.36);
    sk.beam([0, i.h - 0.9, z], [0, i.h - 0.2, z + 0.9], 0.12);
    const low = cut(0, F * 2) ? i.h - 2 : i.h * (0.35 + r() * 0.4);
    sk.beam([0, i.h - 0.2, i.d / 2 - 0.2], [0, low, i.d / 2 - 0.2], 0.04);
    box(sk, ST.STEEL, 0xb04a34, 0, low, i.d / 2 - 0.2, 0.2, 0.3, 0.2, 0);
    void dec;
  },
  boat({ sk }, i, r) {
    // A wooden boat on a cradle.
    const [w, h, d] = [i.w, i.h, i.d];
    const hull = pick([0x3f6f94, 0xe8e4d8, 0x3f7a5a, 0xa83a30, 0x2e3e54], r());
    const low = pick([0x9a3a2e, 0x4a4440, 0x3f5f4a], r());
    const n = 8;
    // Half widths, keel and rail heights from stern to stem.
    const at = (t: number): [number, number, number] => [d * 0.46 * Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, t - 0.35) / 0.65, 2.2)), 0.8) * (t < 0.35 ? 0.82 + t * 0.51 : 1), 0.5 + (t > 0.8 ? (t - 0.8) * h * 0.7 : 0), h * (0.52 + 0.34 * (t - 0.4) ** 2)];
    for (let k = 0; k < n; k++) {
      const [t0, t1] = [k / n, (k + 1) / n];
      const [a, b] = [at(t0), at(t1)];
      const [x0, x1] = [(t0 - 0.5) * w * 0.98, (t1 - 0.5) * w * 0.98];
      for (const s of [-1, 1]) {
        const m = (q: typeof a) => q[1] + (q[2] - q[1]) * 0.45;
        const N: V = [0.1, -0.3, s];
        sk.set(ST.WOOD, low).poly([[x0, a[1], 0], [x1, b[1], 0], [x1, m(b), s * b[0] * 0.8]], N);
        sk.poly([[x0, a[1], 0], [x1, m(b), s * b[0] * 0.8], [x0, m(a), s * a[0] * 0.8]], N);
        sk.set(ST.WOOD, hull).poly([[x0, m(a), s * a[0] * 0.8], [x1, m(b), s * b[0] * 0.8], [x1, b[2], s * b[0]]], [0.1, -0.1, s]);
        sk.poly([[x0, m(a), s * a[0] * 0.8], [x1, b[2], s * b[0]], [x0, a[2], s * a[0]]], [0.1, -0.1, s]);
        sk.set(ST.WOOD, 0xe8e0cc).beam([x0, a[2], s * a[0]], [x1, b[2], s * b[0]], 0.12);
      }
      if (b[0] > 0.02) sk.set(ST.WOOD, 0xb08a5c).poly([[x0, a[2] - 0.25, -a[0] * 0.96], [x0, a[2] - 0.25, a[0] * 0.96], [x1, b[2] - 0.25, b[0] * 0.96], [x1, b[2] - 0.25, -b[0] * 0.96]], [0, 1, 0]);
    }
    const s0 = at(0);
    sk.set(ST.WOOD, hull).poly([[-w * 0.49, s0[1], 0], [-w * 0.49, s0[1] + (s0[2] - s0[1]) * 0.45, s0[0] * 0.8], [-w * 0.49, s0[2], s0[0]], [-w * 0.49, s0[2], -s0[0]], [-w * 0.49, s0[1] + (s0[2] - s0[1]) * 0.45, -s0[0] * 0.8]], [-1, 0, 0]);
    if (w > 7) {
      box(sk, ST.WOOD, 0xe8e4d8, -w * 0.12, h * 0.7, 0, w * 0.2, h * 0.5, d * 0.46, 8);
      box(sk, ST.WOOD, hull, -w * 0.12, h * 0.96, 0, w * 0.24, 0.1, d * 0.54, 0);
    }
    for (const x of [-0.28, 0.04, 0.26]) {
      box(sk, ST.WOOD, 0x6a4c34, x * w, 0.22, 0, 0.3, 0.44, d * 0.8);
      box(sk, ST.WOOD, 0x6a4c34, x * w, 0.5, 0, 0.26, 0.2, 0.4);
      for (const s of [-1, 1]) sk.set(ST.WOOD, 0x7a5a3a).beam([x * w, 0.3, s * d * 0.4], [x * w, h * 0.42, s * d * 0.36], 0.16);
    }
  },
  trestle({ sk }, i) {
    box(sk, ST.WOOD, 0xa8845a, 0, i.h - 0.06, 0, i.w, 0.12, 0.2, 0);
    for (const x of [-0.4, 0.4]) for (const s of [-1, 1]) sk.set(ST.WOOD, 0x8a6a48).beam([x * i.w, i.h - 0.1, 0], [x * i.w, 0, s * i.d * 0.45], 0.1);
  },
  slipway({ sk }, i) {
    // Two rails on sleepers down to the water, with a cradle's wheels on them.
    for (let z = -i.d / 2 + 0.4; z < i.d / 2; z += 1.3) box(sk, ST.WOOD, 0x5e4a38, 0, 0.0, z, 3.6, 0.2, 0.3);
    for (const x of [-1.2, 1.2]) box(sk, ST.STEEL, 0x7a5a48, x, 0.16, 0, 0.12, 0.16, i.d);
  },
  // ---------------------------------------------------------------- against and on buildings
  stairtower({ p, sk, dec, env }, i, r) {
    const { style } = p;
    const [w, h, d] = [i.w, i.h, i.d];
    const brick = style.wallTile === ST.BRICK;
    box(sk, style.wallTile, shade(style.wall, 0.95), 0, h / 2 - 0.4, 0, w, h + 0.8, d);
    sk.set(brick ? ST.BRICK : ST.CONC, brick ? shade(style.wall, 0.86) : style.trim);
    for (const x of [-1, 1]) sk.box(x * (w / 2 - 0.24), h / 2 - 0.4, d / 2 + 0.06, 0.5, h + 0.8, 0.14);
    const n = Math.max(2, Math.round(h / 4.4));
    for (let k = 0; k < n; k++) {
      const y = (h / n) * k + 1.2;
      const u = k * 5 + (i.seed % 9);
      sk.set(ST.WORKS, 0xffffff).poly([[-0.8, y, d / 2 + 0.04], [0.8, y, d / 2 + 0.04], [0.8, y + 2.2, d / 2 + 0.04], [-0.8, y + 2.2, d / 2 + 0.04]], [0, 0, 1], [[u, 0], [u + 0.4, 0], [u + 0.4, 0.6], [u, 0.6]]);
      if (k) for (const [x, ww, z, dd] of [[0, w + 0.2, d / 2 + 0.05, 0.16], [w / 2 + 0.05, 0.16, 0, d + 0.2], [-w / 2 - 0.05, 0.16, 0, d + 0.2]]) box(sk, ST.CONC, style.trim, x, (h / n) * k, z, ww, 0.24, dd, 0);
    }
    box(sk, ST.CONC, style.trim, 0, h - 0.1, 0, w + 0.5, 0.5, d + 0.5, 0);
    const kind = i.seed % 3;
    if (kind === 0) {
      // A tank on the top, hooped.
      sk.set(ST.SEAM, 0x9aa09a).turned(0, 0, [[w * 0.42, h + 0.1], [w * 0.42, h + 3.2], [w * 0.46, h + 3.2], [0.02, h + 4.6]], 14);
      sk.set(ST.STEEL, 0x5a5e60);
      for (const y of [0.8, 1.7, 2.6]) sk.turned(0, 0, [[w * 0.43, h + y], [w * 0.43, h + y + 0.12]], 14);
    } else if (kind === 1) {
      // A pointed roof.
      const [a, t] = [w / 2 + 0.3, w * 0.9 + 1];
      const c: V[] = [[-a, h + 0.1, -a], [a, h + 0.1, -a], [a, h + 0.1, a], [-a, h + 0.1, a]];
      for (let k = 0; k < 4; k++) sk.set(env.snow ? ST.CONC : ST.SLATE, env.snow ? SNOW : style.roof).poly([c[k], c[(k + 1) % 4], [0, h + t, 0]], [[0, 0.5, -1], [1, 0.5, 0], [0, 0.5, 1], [-1, 0.5, 0]][k] as V);
    } else ringRail(sk, 0, h + 0.15, 0, w, d);
    if (h > 14) {
      // The works' clock.
      const y = h - 2.2;
      sk.set(ST.CONC, 0xe8e4d4);
      if (env.night) sk.glow = [1.5, 1.35, 0.95];
      sk.disc([0, y, d / 2 + 0.16], [0, 0, 1], [1, 0, 0], 1.05, 16);
      sk.glow = null;
      sk.set(ST.STEEL, 0x1e2022).beam([0, y, d / 2 + 0.2], [0.1, y + 0.75, d / 2 + 0.2], 0.1);
      sk.beam([0, y, d / 2 + 0.2], [0.5, y - 0.14, d / 2 + 0.2], 0.12);
    }
    void dec;
    void r;
  },
  boilerhouse({ p, sk, env }, i) {
    const { style } = p;
    const [w, h, d] = [i.w, i.h, i.d];
    box(sk, style.wallTile, shade(style.wall, 0.9), 0, h * 0.4, 0, w, h * 0.8 + 0.8, d);
    for (const s of [-1, 1]) {
      const q: V[] = [[s * (w / 2 + 0.3), h * 0.76, -d / 2], [s * (w / 2 + 0.3), h * 0.76, d / 2 + 0.3], [0, h, d / 2 + 0.3], [0, h, -d / 2]];
      sk.set(env.snow ? ST.CONC : style.roofTile, env.snow ? SNOW : style.roof).poly(q, [s * 0.4, 1, 0]);
    }
    sk.set(style.wallTile, shade(style.wall, 0.9)).poly([[-w / 2, h * 0.78, d / 2], [w / 2, h * 0.78, d / 2], [0, h - 0.05, d / 2]], [0, 0, 1]);
    for (const x of [-0.28, 0.28]) sk.set(ST.ARCH, style.wall).poly([[x * w - 1.4, 0.8, d / 2 + 0.03], [x * w + 1.4, 0.8, d / 2 + 0.03], [x * w + 1.4, 3.9, d / 2 + 0.03], [x * w - 1.4, 3.9, d / 2 + 0.03]], [0, 0, 1], [[i.seed % 7, 0], [(i.seed % 7) + 1, 0], [(i.seed % 7) + 1, 1], [i.seed % 7, 1]]);
  },
  bigduct({ sk }, i) {
    // A fat gas main along the wall on hangers, dipping into the ground at one end.
    const y = i.h;
    const z = 0.1;
    sk.set(ST.SEAM, 0xa8704e).tube([-i.w / 2 + 0.8, y - 0.9, z], [i.w / 2 - 0.8, y - 0.9, z], 0.85, 0.85, 12, 3);
    for (const s of [-1, 1]) sk.tube([s * (i.w / 2 - 0.85), y - 0.6, z], [s * (i.w / 2 - 0.85), -0.3, z], 0.8, 0.8, 12, 1);
    const n = Math.max(1, Math.round(i.w / 6));
    for (let k = 1; k < n; k++) {
      const x = (k / n - 0.5) * i.w;
      sk.set(ST.STEEL, 0x4a5054).tube([x - 0.12, y - 0.9, z], [x + 0.12, y - 0.9, z], 0.95, 0.95, 12, 3);
      sk.beam([x, y - 1.7, z], [x, y - 1.7, -i.d / 2 - 0.1], 0.2, 0.3);
      sk.beam([x, -0.3, z + 0.7], [x, y - 1.6, z + 0.5], 0.24);
    }
  },
  coolers({ sk }, i) {
    box(sk, ST.CONC, 0x9a9c98, 0, 0.1, 0, i.w, 0.6, i.d);
    for (const x of [-1, 0, 1]) {
      box(sk, ST.PANEL, 0xc8cecc, x * i.w * 0.32, i.h * 0.48, 0, i.w * 0.29, i.h * 0.8, i.d * 0.86);
      sk.set(ST.STEEL, 0x4a5256);
      for (let y = 1; y < i.h * 0.7; y += 0.45) sk.box(x * i.w * 0.32, y, i.d * 0.44, i.w * 0.25, 0.14, 0.06, 0);
      sk.tube([x * i.w * 0.32, i.h * 0.88, 0], [x * i.w * 0.32, i.h, 0], 0.85, 0.95, 12, 1);
    }
  },
  rooftube({ p, sk, smoke }, i) {
    // The head of a cupola, with a spark hood.
    const h = i.h;
    const y0 = footOn(p, i) - (p.b.roof === 'flat' ? 0 : 0.5);
    sk.set(ST.SEAM, 0x7a5040).tube([0, y0, 0], [0, h - 1.3, 0], i.w * 0.5, i.w * 0.46, 13);
    sk.set(ST.STEEL, 0x4a4442);
    for (let y = y0 + 1.8; y < h - 2; y += 2.2) sk.tube([0, y, 0], [0, y + 0.16, 0], i.w * 0.54, i.w * 0.54, 13);
    sk.tube([0, h - 1.4, 0], [0, h - 0.6, 0], i.w * 0.75, i.w * 0.75, 13);
    sk.tube([0, h - 0.6, 0], [0, h, 0], i.w * 0.82, 0.1, 13, 2);
    smoke.push({ x: i.x, y: i.y + h, z: i.z, r: i.w * 0.4, kind: 'smoke' });
  },
  roofvent({ p, sk, env }, i) {
    const [w, h, d] = [i.w, i.h, i.d];
    if (p.b.roof !== 'flat') {
      // A wooden louvre on the ridge.
      onRoof({ p, sk }, i, w, h * 0.9, d, ST.WOOD, 0xd8d8cc);
      sk.set(env.snow ? ST.CONC : ST.SEAM, env.snow ? SNOW : 0x6a7478).turned(0, 0, [[w * 0.8, h * 0.88], [0.05, h + 0.4]], 4, false, Math.PI / 4, Math.PI * 2.25);
      return;
    }
    onRoof({ p, sk }, i, w, h * 0.8, d, ST.SEAM, 0xa8aeac);
    sk.set(ST.STEEL, 0x5a6266).tube([0, h * 0.8, 0], [0, h, 0], Math.min(w, d) * 0.36, Math.min(w, d) * 0.4, 12, 1);
  },
  headhouse({ p, sk, env }, i) {
    const { style } = p;
    const [w, h, d] = [i.w, i.h, i.d];
    const steel = style.wallTile === ST.SHEET;
    onRoof({ p, sk }, i, w, h, d, style.wallTile, shade(style.wall, 1.04));
    box(sk, ST.CONC, env.snow ? SNOW : steel ? style.trim : style.trim, 0, h, 0, w + 0.4, 0.3, d + 0.4, 0);
    const y = 0.6 + (h - 0.6) * 0.45;
    for (const s of [-1, 1]) {
      const u = 9 + (i.seed % 20);
      sk.set(ST.WORKS, 0xffffff).poly([[-w * 0.42, y, s * (d / 2 + 0.03)], [w * 0.42, y, s * (d / 2 + 0.03)], [w * 0.42, y + 1.6, s * (d / 2 + 0.03)], [-w * 0.42, y + 1.6, s * (d / 2 + 0.03)]], [0, 0, s], [[u, 0], [u + Math.round(w / 0.95) / 5, 0], [u + Math.round(w / 0.95) / 5, 0.4], [u, 0.4]]);
      sk.poly([[s * (w / 2 + 0.03), y, -d * 0.4], [s * (w / 2 + 0.03), y, d * 0.4], [s * (w / 2 + 0.03), y + 1.6, d * 0.4], [s * (w / 2 + 0.03), y + 1.6, -d * 0.4]], [s, 0, 0], [[u, 0], [u + Math.round(d / 1) / 5, 0], [u + Math.round(d / 1) / 5, 0.4], [u, 0.4]]);
    }
  },
  watertank({ p, sk, env }, i) {
    const [w, h] = [i.w, i.h];
    const y0 = footOn(p, i);
    sk.set(ST.STEEL, 0x4a5256);
    for (const x of [-1, 1]) for (const z of [-1, 1]) sk.box(x * w * 0.32, (y0 + h * 0.49) / 2, z * w * 0.32, 0.22, h * 0.49 - y0, 0.22);
    for (const z of [-1, 1]) sk.beam([-w * 0.32, y0 + 0.3, z * w * 0.32], [w * 0.32, h * 0.46, z * w * 0.32], 0.1);
    sk.box(0, h * 0.48, 0, w * 0.86, 0.24, w * 0.86, 0);
    sk.set(ST.WOOD, 0x9a7450).turned(0, 0, [[w * 0.42, h * 0.5], [w * 0.4, h * 0.88]], 14);
    sk.set(env.snow ? ST.CONC : ST.SEAM, env.snow ? SNOW : 0x6a5a50).turned(0, 0, [[w * 0.46, h * 0.87], [0.03, h * 1.1]], 14);
    sk.set(ST.STEEL, 0x3e3c3a);
    for (const y of [0.56, 0.66, 0.76]) sk.turned(0, 0, [[w * 0.425, h * y], [w * 0.425, h * y + 0.08]], 14);
  },
  // ---------------------------------------------------------------- under ceilings; the box's top is the ceiling
  overpipe({ sk }, i) {
    const s = i.seed % 4;
    const a = i.w / 2;
    const c = [[0xb8bec0, 0xa85a3e], [0xc8c4b4, 0x3f7a62], [0x9aa4a8, 0xd8aa28], [0xa87a58, 0x4f7aa0]][s];
    sk.set(ST.SEAM, c[0]).tube([-a, 0.24, -0.14], [a, 0.24, -0.14], 0.17, 0.17, 7);
    sk.set(ST.STEEL, c[1]).tube([-a, 0.3, 0.17], [a, 0.3, 0.17], 0.075, 0.075, 5);
    sk.set(ST.STEEL, 0x3e4448).tube([-a, 0.33, 0.31], [a, 0.33, 0.31], 0.05, 0.05, 4);
    sk.box(0, 0.05, 0.05, 0.07, 0.06, 0.7, 0);
    for (const z of [-0.27, 0.37]) sk.beam([0, 0.04, z], [0, i.h + 0.02, z], 0.04);
  },
  tray({ sk, env }, i) {
    const a = i.w / 2;
    sk.set(ST.STEEL, 0xa8aeb0).box(0, 0.28, 0, i.w, 0.05, 0.5, 0);
    for (const z of [-0.25, 0.25]) sk.box(0, 0.33, z, i.w, 0.12, 0.03, 0);
    sk.set(ST.STEEL, 0x2e3236);
    for (const z of [-0.1, 0.05]) sk.beam([-a, 0.34, z], [a, 0.34, z], 0.07);
    for (const z of [-0.25, 0.25]) sk.beam([0, 0.28, z], [0, i.h + 0.02, z], 0.04);
    void env;
  },
  lineshaft({ sk }, i) {
    // The shaft that drives the looms, with pulleys and leather belts down to where the machines are.
    const a = i.w / 2;
    sk.set(ST.STEEL, 0x8a9094).tube([-a, 0.24, 0], [a, 0.24, 0], 0.05, 0.05, 6);
    sk.set(ST.STEEL, 0x3a4246).box(0.9, 0.38, 0, 0.12, 0.32, 0.4, 0);
    for (const x of [-1, 0.1]) sk.set(ST.STEEL, 0x6a3e34).tube([x - 0.07, 0.24, 0], [x + 0.07, 0.24, 0], 0.22, 0.22, 10, 3);
  },
};

function log(sk: Skin, a: V, b: V, r: number): void {
  sk.set(ST.WOOD, 0x6e5238).tube(a, b, r, r * 0.94, 9);
  const s = Math.sign(b[0] - a[0]);
  sk.set(ST.PANEL, 0xd0a46c).disc(b, [s, 0, 0], [0, 0, 1], r * 0.93, 9);
  sk.disc(a, [-s, 0, 0], [0, 0, 1], r * 0.99, 9);
}

/** Logs in a heap between posts, thick and thin. */
function pile(sk: Skin, w: number, h: number, d: number, r: () => number): void {
  const R = 0.28;
  const rows = Math.max(2, Math.floor(h / (R * 1.75)));
  for (let y = 0; y < rows; y++) {
    const n = Math.max(1, Math.floor(d / (R * 2.05)) - y);
    for (let k = 0; k < n; k++) {
      const z = (k - (n - 1) / 2) * R * 2.05;
      const o = (r() - 0.5) * 0.3;
      const f = 0.86 + r() * 0.14;
      log(sk, [-w * 0.48 + o, R + y * R * 1.75, z], [w * 0.48 + o, R + y * R * 1.75, z], R * f);
    }
  }
}

Object.assign(DRAW, ITEMS);
