// What stands on the quays of the harbor works (worksHarborSpaces.ts) and lies
// alongside, drawn with the factory tiles as siteGoods.ts does: containers,
// cranes, carriers, hulls, boats, a mole. Each in its own frame, foot at 0, w
// along x and d along z. What floats has its waterline at 0.

import { letterRect, markRect } from './siteArt';
import { boothsOf } from './worksHarborGoods';
import type { Draw } from './siteInside';
import { boat, outline, quarter, radar, stack, storey } from './siteKitHarborHull';
import type { Band } from './siteKitHarborHull';
import { LAMPS } from './siteKitHarborShell';
import { shade } from './siteSkin';
import type { Skin, V } from './siteSkin';
import { ST } from './siteTiles';

type R = () => number;
const pick = <T>(a: readonly T[], q: number): T => a[Math.min(a.length - 1, Math.floor(q * a.length))];
export const box = (sk: Skin, t: number, hex: number, x: number, y: number, z: number, w: number, h: number, d: number, skip = 8) => sk.set(t, hex).box(x, y, z, w, h, d, skip);
/** One of a list, the same for everything of a works that is turned the same way. */
const ofWorks = <T>(a: readonly T[], i: { rot: number }): T => a[Math.floor(Math.abs(Math.sin(i.rot * 2) * 977)) % a.length];

// ---------------------------------------------------------------- containers
const CANS = [0xa8402e, 0x2f5a8a, 0x3f7a58, 0xc87a2a, 0x6a3a44, 0x8a9498, 0xd8b03a, 0x2f7a86, 0x7a4a34, 0xc8c4b8, 0x4a4f7a, 0x9a3a56, 0x5a7a3a, 0xb8572e];
const [CW, CH, CL] = [2.44, 2.6, 12.2];

/** One container; `skip` as `Skin.box`. Its doors at the +z end. */
function can(sk: Skin, hex: number, x: number, y: number, z: number, skip: number, r: R, near = true): void {
  sk.set(ST.SHEET, hex).box(x, y + CH / 2, z, CW, CH - 0.02, CL, skip | 48);
  if (!(skip & 16)) {
    sk.set(ST.PANEL, shade(hex, 0.9)).box(x, y + CH / 2, z, CW, CH - 0.02, CL, 63 - 16);
    if (near) {
      sk.set(ST.STEEL, shade(hex, 0.55));
      for (const o of [-0.8, -0.32, 0.32, 0.8]) sk.poly([[x + o - 0.05, y + 0.12, z + CL / 2 + 0.03], [x + o + 0.05, y + 0.12, z + CL / 2 + 0.03], [x + o + 0.05, y + CH - 0.16, z + CL / 2 + 0.03], [x + o - 0.05, y + CH - 0.16, z + CL / 2 + 0.03]], [0, 0, 1]);
    }
  }
  if (!(skip & 32)) sk.set(ST.SHEET, shade(hex, 0.92)).box(x, y + CH / 2, z, CW, CH - 0.02, CL, 63 - 32);
  // A field in another color on its side: whose it is.
  if (r() < 0.4)
    for (const s of [1, -1]) {
      if (skip & (s > 0 ? 1 : 2)) continue;
      const [e, a, b] = [x + s * (CW / 2 + 0.025), z + (r() - 0.5) * 5, 1.4 + r() * 2.4];
      sk.set(ST.PANEL, r() < 0.6 ? 0xe4e0d4 : shade(hex, 1.5)).poly([[e, y + 0.7, a - b], [e, y + 0.7, a + b], [e, y + 1.9, a + b], [e, y + 1.9, a - b]], [s, 0, 0]);
    }
}

/** Heights of the stacks of a block, in containers. */
function heights(nx: number, nz: number, ny: number, r: R): number[][] {
  return Array.from({ length: nx }, () => Array.from({ length: nz }, () => (ny > 1 && r() < 0.26 ? ny - 1 : ny)));
}

/** A block of containers about (x, y, z), nx by nz, their long sides along z. */
function block(sk: Skin, x: number, y: number, z: number, nx: number, nz: number, ny: number, r: R, near = true, gl = 0.35): void {
  const [sw, sl] = [CW + 0.12, CL + gl];
  const H = heights(nx, nz, ny, r);
  const at = (i: number, j: number) => H[i]?.[j] ?? 0;
  // (Ships come with many of one line: every block has two or three colors that come again and again.)
  const own = [pick(CANS, r()), pick(CANS, r()), pick(CANS, r())];
  // (One does not see through between them: something dark a hand's breadth behind their faces.)
  sk.set(ST.STEEL, 0x1a1c1e);
  const [hw, hd] = [(nx * sw) / 2, (nz * sl) / 2];
  const back = (a: V, b: V, h: number, n: V) => sk.poly([a, b, [b[0], b[1] + h, b[2]], [a[0], a[1] + h, a[2]]], n);
  for (const s of [-1, 1]) {
    for (let i = 0; i < nx; i++) {
      const [q, e] = [x - hw + i * sw, z + s * (hd - gl / 2 - 0.2)];
      back([q + (i ? 0 : 0.2), y, e], [q + sw - (i < nx - 1 ? 0 : 0.2), y, e], at(i, s > 0 ? nz - 1 : 0) * CH - 0.1, [0, 0, s]);
    }
    for (let j = 0; j < nz; j++) {
      const [q, e] = [z - hd + j * sl, x + s * (hw - 0.26)];
      back([e, y, q + (j ? 0 : 0.4)], [e, y, q + sl - (j < nz - 1 ? 0 : 0.4)], at(s > 0 ? nx - 1 : 0, j) * CH - 0.1, [s, 0, 0]);
    }
  }
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++)
      for (let k = 0; k < at(i, j); k++) {
        let skip = 8;
        if (at(i + 1, j) > k) skip |= 1;
        if (at(i - 1, j) > k) skip |= 2;
        if (k + 1 < at(i, j)) skip |= 4;
        if (at(i, j + 1) > k) skip |= 16;
        if (at(i, j - 1) > k) skip |= 32;
        const q = r();
        if (skip === 63) continue;
        can(sk, shade(q < 0.66 ? pick(own, q / 0.66) : pick(CANS, (q - 0.66) / 0.34), 0.86 + r() * 0.24), x + (i - (nx - 1) / 2) * sw, y + k * CH, z + (j - (nz - 1) / 2) * sl, skip, r, near && k < 3);
      }
}

// ---------------------------------------------------------------- hulls
interface Ring {
  y: number;
  /** Half its width, and where it ends at the stern and at the bow. */
  hw: number;
  z0: number;
  z1: number;
  /** Color of the band from here up to the next. */
  hex: number;
  tile?: number;
}

/** A hull through these rings, from the keel up. `full`: how blunt; `run`: metres over which the bow narrows; `aft` how wide the stern is. */
export function hull(sk: Skin, rings: Ring[], o: { run: number; full?: number; aft?: number; deck?: number; both?: boolean }): V[] {
  const n = 6;
  const at = (g: Ring, q: number, s: number): V => {
    // q: 0 the stern, 1..n the bow's curve.
    const p = o.full ?? 2.2;
    const from = g.z1 - o.run;
    if (o.both) {
      if (q === 0) return [s * g.hw * 0.62, g.y, g.z0];
      if (q === 1) return [s * g.hw, g.y, g.z0 + o.run];
      if (q === 2) return [s * g.hw, g.y, from];
      return [s * g.hw * (q >= n + 1 ? 0.62 : 0.62 + 0.38 * (1 - ((q - 2) / (n - 1)) ** 2)), g.y, from + (o.run * (q - 2)) / (n - 1)];
    }
    if (q === 0) return [s * g.hw * (o.aft ?? 0.86), g.y, g.z0];
    if (q === 1) return [s * g.hw, g.y, Math.min(from, g.z0 + (g.z1 - g.z0) * 0.16)];
    const t = (q - 2) / (n - 1);
    return [s * g.hw * Math.max(0.012, 1 - Math.pow(t, p)), g.y, from + o.run * (1 - (1 - t) ** 1.25)];
  };
  const m = n + 1;
  for (let k = 0; k + 1 < rings.length; k++) {
    const [a, b] = [rings[k], rings[k + 1]];
    sk.set(a.tile ?? ST.STEEL, a.hex);
    for (const s of [-1, 1])
      for (let q = 0; q < m; q++) {
        const c = [at(a, q, s), at(a, q + 1, s), at(b, q + 1, s), at(b, q, s)];
        // (The two halves of a face are not quite in one plane.)
        const N: V = [s, 0, q > 2 ? 0.8 : 0];
        sk.poly([c[0], c[1], c[2]], N);
        sk.poly([c[0], c[2], c[3]], N);
      }
    sk.poly([at(a, 0, -1), at(a, 0, 1), at(b, 0, 1), at(b, 0, -1)], [0, 0, -1]);
    if (o.both) sk.poly([at(a, m, -1), at(a, m, 1), at(b, m, 1), at(b, m, -1)], [0, 0, 1]);
  }
  const top = rings[rings.length - 1];
  const rim = [...Array.from({ length: m + 1 }, (_, q) => at(top, q, 1)), ...Array.from({ length: m + 1 }, (_, q) => at(top, m - q, -1))];
  if (o.deck !== undefined) sk.set(ST.STEEL, o.deck).poly(rim, [0, 1, 0]);
  return rim;
}

/** A white house of cabins, a band of windows to every deck. */
export function house(sk: Skin, x: number, y: number, z: number, w: number, d: number, decks: number, night: boolean, hex = 0xe2e0d8): void {
  const H = 2.7;
  for (let k = 0; k < decks; k++) {
    const e = k === decks - 1 ? 1.2 : 0;
    box(sk, ST.PANEL, shade(hex, k % 2 ? 0.97 : 1), x, y + (k + 0.5) * H, z, w + e, H, d - k * 0.4, 0);
    if (night) sk.glow = [0.95, 0.8, 0.5];
    sk.set(ST.STEEL, night ? 0xffe0a0 : 0x1c2a34);
    const [a, b, y0, y1] = [(w + e) / 2 + 0.03, (d - k * 0.4) / 2 + 0.03, y + k * H + 1.15, y + k * H + (k === decks - 1 ? 2.2 : 1.85)];
    const row = (n: number, f: (t: number, y: number) => V, N: V) => {
      for (let i = 0; i < n; i++) {
        const [p, q] = [(i + 0.2) / n, (i + 0.8) / n];
        sk.poly([f(p, y0), f(q, y0), f(q, y1), f(p, y1)], N);
      }
    };
    const nw = k === decks - 1 ? Math.round(w / 1.3) : Math.round(w / 2.4);
    for (const s of [-1, 1]) {
      row(nw, (t, q) => [x + (t - 0.5) * 2 * a, q, z + s * b], [0, 0, s]);
      row(Math.max(1, Math.round(d / 2.4)), (t, q) => [x + s * a, q, z + (t - 0.5) * 2 * b], [s, 0, 0]);
    }
    sk.glow = null;
  }
  box(sk, ST.STEEL, 0x8a9294, x, y + decks * H + 0.05, z, w + 1.4, 0.12, d - decks * 0.4 + 0.8, 0);
}

export function funnel(sk: Skin, x: number, y: number, z: number, h: number, hex: number): void {
  box(sk, ST.STEEL, hex, x, y + h / 2, z, 2.6, h, 3.6, 8);
  box(sk, ST.STEEL, 0xe8e4d8, x, y + h * 0.62, z, 2.66, h * 0.2, 3.66, 12);
  box(sk, ST.STEEL, 0x1c1e20, x, y + h + 0.15, z, 2.3, 0.5, 3.2);
}

/** Bars round a deck's rim. */
export function rail(sk: Skin, pts: V[], hex = 0xc8ccca): void {
  sk.set(ST.STEEL, hex);
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 3.4));
    const at = (t: number, y: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + y, a[2] + (b[2] - a[2]) * t];
    for (const y of [0.55, 1.05]) sk.beam(at(0, y), at(1, y), 0.07);
    for (let k = 0; k < n; k++) sk.beam(at(k / n, 0), at(k / n, 1.05), 0.07);
  }
}

const HULLS = [0x2a3f5a, 0x7a2f2c, 0x26282c, 0x2f5a4a, 0x3a4a56, 0x8a4a2a];

/** A lattice of two chords and braces between a and b. */
function truss(sk: Skin, a: V, b: V, t: number, up: V, n: number, thick: number): void {
  const p = (k: number, e: number): V => [a[0] + (b[0] - a[0]) * k + up[0] * t * e, a[1] + (b[1] - a[1]) * k + up[1] * t * e, a[2] + (b[2] - a[2]) * k + up[2] * t * e];
  sk.beam(p(0, 0), p(1, 0), thick);
  sk.beam(p(0, 1), p(1, 1), thick);
  for (let i = 0; i < n; i++) sk.beam(p(i / n, i % 2), p((i + 1) / n, (i + 1) % 2), thick * 0.62);
}

export const HARBOR_GOODS: Record<string, Draw> = {
  boxes({ sk }, i, r) {
    block(sk, 0, 0, 0, Math.max(1, Math.round((i.w + 0.12) / (CW + 0.12))), Math.max(1, Math.round((i.d + 0.35) / (CL + 0.35))), Math.max(1, Math.round(i.h / CH)), r);
  },

  /** A passage: containers two high at either hand, others across on top of them. */
  boxtunnel({ sk, env }, i, r) {
    const lit = sk.light;
    const n = Math.round(i.d / 12.55);
    const m = Math.floor((i.d + 0.1) / (CW + 0.1));
    const cols = Array.from({ length: 24 }, () => shade(pick(CANS, r()), 0.88 + r() * 0.2));
    const side = (i.w - 0.02) / 2 - CW / 2;
    // Outside, by the sun.
    sk.light = null;
    for (let j = 0; j < n; j++) for (const s of [-1, 1]) for (let k = 0; k < 2; k++) can(sk, cols[(j * 4 + k * 2 + (s > 0 ? 1 : 0)) % 24], s * side, k * CH, (j - (n - 1) / 2) * 12.55, 8 | 4 | (s > 0 ? 2 : 1) | (j < n - 1 ? 16 : 0) | (j ? 32 : 0), r);
    const step = i.d / m;
    for (let j = 0; j < m; j++) {
      const z = (j - (m - 1) / 2) * step;
      const c = cols[(j * 7 + 3) % 24];
      sk.set(ST.SHEET, c).box(0, 2.5 * CH, z, i.w, CH - 0.06, CW, 8 | 1 | 2 | (j < m - 1 ? 16 : 0) | (j ? 32 : 0));
      sk.set(ST.PANEL, shade(c, 0.9)).box(0, 2.5 * CH, z, i.w, CH - 0.06, CW, 63 - 3);
    }
    // Inside: the same containers from within the passage, in its own light.
    sk.light = lit;
    const x = side - CW / 2 - 0.01;
    for (let j = 0; j < n; j++) for (const s of [-1, 1]) for (let k = 0; k < 2; k++) {
      const z = (j - (n - 1) / 2) * 12.55;
      sk.set(ST.SHEET, cols[(j * 4 + k * 2 + (s > 0 ? 1 : 0)) % 24]).poly([[s * x, k * CH + 0.03, z - CL / 2], [s * x, k * CH + 0.03, z + CL / 2], [s * x, k * CH + CH - 0.03, z + CL / 2], [s * x, k * CH + CH - 0.03, z - CL / 2]], [-s, 0, 0]);
    }
    for (let j = 0; j < m; j++) {
      const z = (j - (m - 1) / 2) * step;
      sk.set(ST.SHEET, shade(cols[(j * 7 + 3) % 24], 0.8)).poly([[-x, 2 * CH + 0.02, z - CW / 2], [x, 2 * CH + 0.02, z - CW / 2], [x, 2 * CH + 0.02, z + CW / 2], [-x, 2 * CH + 0.02, z + CW / 2]], [0, -1, 0]);
      if (j % 4 === 2) {
        sk.glow = env.night ? [2.4, 2, 1.3] : [1.1, 1, 0.8];
        box(sk, ST.PANEL, 0xffeec8, 0, 2 * CH - 0.08, z, 1.3, 0.1, 0.2, 4);
        sk.glow = null;
      }
    }
    // Striped edges, as wide as it is.
    for (const e of [-1, 1]) for (const s of [-1, 1]) for (let k = 0; k < 5; k++) box(sk, ST.PANEL, k % 2 ? 0x26282a : 0xe0b428, s * (x + 0.12), 0.5 + k * 1, (e * i.d) / 2 + e * 0.05, 0.26, 1, 0.1, 0);
  },

  /** A ship-to-shore crane astride the way, its boom out over the water at +x. */
  sts({ sk, env }, i, r) {
    const hex = ofWorks([0xc8502c, 0x2f6a9a, 0xd8a028, 0xc8ccc8, 0x3f7a86], i);
    const [a, b, top] = [i.w / 2, i.d / 2, i.h - 4];
    const mid = 13.5;
    sk.set(ST.STEEL, hex);
    for (const x of [-a, a]) {
      for (const z of [-b, b]) sk.box(x, top / 2 + 0.6, z, 1.15, top - 1.2, 1.3);
      sk.box(x, 2.1, 0, 1.2, 1.4, 2 * b, 0);
      sk.box(x, mid, 0, 1, 1.5, 2 * b, 0);
      sk.box(x, top, 0, 1.1, 1.6, 2 * b + 1, 0);
      for (const z of [-b, b]) for (const o of [-1.1, 1.1]) box(sk, ST.STEEL, 0x2a2c2e, x, 0.55, z + o * 0.9, 0.7, 1.1, 1.4, 0);
      for (let k = 0; k < 4; k++) box(sk, ST.PANEL, k % 2 ? 0x26282a : 0xe8c020, x, 2.1, (k - 1.5) * b * 0.5, 1.24, 1.44, b * 0.5, 12);
      sk.set(ST.STEEL, hex);
    }
    for (const z of [-b, b]) {
      sk.set(ST.STEEL, hex).box(0, mid, z, 2 * a, 1.5, 1, 0);
      sk.beam([-a, mid + 0.6, z], [a, top - 0.6, z], 0.55);
      sk.beam([-a, top, z], [a, top, z], 1);
    }
    // Boom and back-reach: two girders, the ties from its peak.
    const [back, out] = [-a - 14, a + 39];
    for (const z of [-2.6, 2.6]) {
      sk.set(ST.STEEL, hex).box((back + out) / 2, top + 1.2, z, out - back, 1.7, 0.7, 0);
      sk.set(ST.STEEL, shade(hex, 0.82));
      sk.beam([a - 1, top + 2, z], [a - 4, top + 15, z * 0.4], 0.7);
      sk.beam([-a, top + 1, z], [a - 4, top + 15, z * 0.4], 0.5);
      for (const x of [a + 17, out - 3]) sk.beam([a - 4, top + 15, z * 0.4], [x, top + 2, z], 0.22);
      sk.beam([a - 4, top + 15, z * 0.4], [back + 3, top + 2, z], 0.22);
    }
    sk.set(ST.STEEL, shade(hex, 0.9));
    for (let x = back; x <= out + 0.1; x += (out - back) / 9) sk.box(x, top + 1.1, 0, 0.5, 0.7, 5.4, 0);
    box(sk, ST.PANEL, 0xd8d6cc, back + 6, top + 4, 0, 9, 3.6, 6.2, 0);
    // The trolley with its cab, a container on the ropes: over the ship, or on its way across.
    const x = r() < 0.6 ? a + 8 + r() * 20 : (r() - 0.5) * a;
    const low = x > a ? 12 + r() * 9 : 15 + r() * 5;
    box(sk, ST.STEEL, 0x3a4044, x, top + 0.1, 0, 4, 0.8, 5.6, 0);
    box(sk, ST.PANEL, 0xe8e4d8, x - 3.2, top - 1.4, 1.6, 2, 2.2, 2, 0);
    box(sk, ST.STEEL, 0x18242c, x - 3.2, top - 1.6, 1.6, 2.06, 1, 2.06, 12);
    sk.set(ST.STEEL, 0x26282a);
    for (const o of [-1, 1]) for (const z of [-2.4, 2.4]) sk.beam([x + o, top, z], [x + o, low + CH + 0.4, z], 0.07);
    box(sk, ST.STEEL, 0xe0b428, x, low + CH + 0.2, 0, 2.3, 0.35, 11.8, 0);
    can(sk, pick(CANS, r()), x, low, 0, 0, r, false);
    // Stairs up one leg; floodlights.
    sk.set(ST.STEEL, 0xb8bcba);
    for (let k = 0; k < 6; k++) sk.beam([-a - 0.9, 2.6 + k * 4.2, b + (k % 2 ? 1.2 : -2.4)], [-a - 0.9, 2.6 + (k + 1) * 4.2, b + (k % 2 ? -2.4 : 1.2)], 0.5, 0.12);
    sk.glow = env.night ? [3, 2.7, 2.1] : null;
    for (const z of [-b, 0, b]) for (const e of [-a + 1, a - 1]) box(sk, ST.PANEL, 0xf0ead0, e, top - 1.2, z * 0.8, 0.9, 0.35, 0.5, 0);
    sk.glow = env.night ? [2.4, 0.2, 0.1] : null;
    box(sk, ST.PANEL, 0xd83020, a - 4, top + 15.3, 0, 0.5, 0.5, 0.5, 0);
    sk.glow = null;
  },

  /** A straddle carrier: four legs on wheels, its driver up in a corner, a container between its knees or none. */
  straddle({ sk, env }, i, r) {
    const hex = ofWorks([0xd8a028, 0xc8502c, 0x3f7a86, 0xe0ddd0], i);
    const [a, b, h] = [i.w / 2 - 0.35, i.d / 2, i.h];
    for (const x of [-a, a]) {
      for (const z of [-b + 1, -b + 3, b - 3, b - 1]) {
        sk.set(ST.STEEL, 0x1c1d1f).tube([x - 0.24, 0.75, z], [x + 0.24, 0.75, z], 0.75, 0.75, 9, 3);
      }
      sk.set(ST.STEEL, hex).box(x, 1.75, 0, 0.6, 0.6, 2 * b, 0);
      for (const z of [-b + 1.4, b - 1.4]) sk.box(x, h / 2 + 0.9, z, 0.55, h - 2, 0.8, 0);
      sk.box(x, h - 0.4, 0, 0.6, 0.8, 2 * b, 0);
    }
    sk.set(ST.STEEL, shade(hex, 0.86));
    for (const z of [-b + 1.4, b - 1.4]) sk.box(0, h - 0.4, z, 2 * a, 0.7, 0.8, 0);
    box(sk, ST.STEEL, 0x4a5054, 0, h + 0.4, 0, 2 * a, 0.9, 3, 0);
    box(sk, ST.PANEL, 0xe4e2d8, a - 0.4, h - 1.9, b - 0.6, 1.4, 1.9, 1.7, 0);
    box(sk, ST.STEEL, 0x18242c, a - 0.4, h - 1.8, b - 0.6, 1.46, 1, 1.76, 12);
    const y = r() < 0.6 ? 0.4 + r() * 4 : -1;
    if (y > 0) {
      sk.set(ST.SHEET, pick(CANS, r())).box(0, y + CH / 2, 0, CW, CH, CL, 0);
      box(sk, ST.STEEL, 0xe0b428, 0, y + CH + 0.2, 0, 2.3, 0.3, 11, 0);
      sk.set(ST.STEEL, 0x26282a);
      for (const o of [-0.9, 0.9]) for (const z of [-2, 2]) sk.beam([o, y + CH + 0.2, z], [o, h - 0.6, z], 0.08);
    }
    sk.glow = env.night ? [2.8, 2.4, 1.6] : null;
    for (const x of [-a, a]) box(sk, ST.PANEL, 0xf0ead0, x, 2.4, b + 0.02, 0.4, 0.24, 0.1, 0);
    sk.glow = null;
  },

  /** A lorry with a container on its trailer. */
  boxtruck({ sk, env }, i, r) {
    const L = i.d;
    for (const z of [L / 2 - 1.4, L / 2 - 4.2, -L / 2 + 1.2, -L / 2 + 2.5]) for (const s of [-1, 1]) {
      sk.set(ST.STEEL, 0x0e0f10).disc([s * 1.27, 0.55, z], [s, 0, 0], [0, 0, 1], 0.62, 10);
      sk.set(ST.STEEL, 0x1c1d1f).tube([s * 0.9, 0.52, z], [s * 1.33, 0.52, z], 0.52, 0.52, 9, 3);
      sk.set(ST.STEEL, 0x9a9c9c).disc([s * 1.34, 0.52, z], [s, 0, 0], [0, 0, 1], 0.24, 7);
    }
    const hex = pick([0xe0ddd0, 0xb8402e, 0x2f6a9a, 0x3f7a58, 0xd89a28], r());
    box(sk, ST.PANEL, hex, 0, 1.85, L / 2 - 1.05, 2.45, 2.5, 2.1);
    sk.set(ST.STEEL, 0x18222a).poly([[-1.05, 1.85, L / 2 + 0.02], [1.05, 1.85, L / 2 + 0.02], [1.05, 2.8, L / 2 + 0.02], [-1.05, 2.8, L / 2 + 0.02]], [0, 0, 1]);
    for (const s of [-1, 1]) sk.poly([[s * 1.24, 1.9, L / 2 - 1.4], [s * 1.24, 1.9, L / 2 - 0.3], [s * 1.24, 2.7, L / 2 - 0.35], [s * 1.24, 2.7, L / 2 - 1.4]], [s, 0, 0]);
    box(sk, ST.STEEL, 0x2a2c2e, 0, 1.05, -0.9, 1.1, 0.35, L - 2, 0);
    const short = 10;
    sk.set(ST.SHEET, pick(CANS, r())).box(0, 1.25 + CH / 2, -L / 2 + short / 2 + 0.05, CW, CH, short, 0);
    sk.glow = env.night ? [0.5, 0.46, 0.4] : null;
    for (const s of [-0.85, 0.85]) box(sk, ST.PANEL, 0xe8e6d8, s, 0.9, L / 2 + 0.03, 0.34, 0.24, 0.06, 0);
    sk.glow = null;
  },

  /** Painted on the ground. `h` 0.1: lanes to queue in, along z; 0.12: a hatched field, a number in it. */
  marks({ sk, dec }, i) {
    const y = 0.03;
    const [a, b] = [i.w / 2, i.d / 2];
    const line = (x0: number, z0: number, x1: number, z1: number, t: number) => {
      const l = Math.hypot(x1 - x0, z1 - z0) || 1;
      const [p, q] = [((z1 - z0) / l) * t, (-(x1 - x0) / l) * t];
      sk.poly([[x0 - p, y, z0 - q], [x0 + p, y, z0 + q], [x1 + p, y, z1 + q], [x1 - p, y, z1 - q]], [0, 1, 0]);
    };
    if (i.h < 0.11) {
      sk.set(ST.PANEL, 0xe4e0d0);
      const n = Math.max(1, Math.round(i.w / 4));
      for (let k = 0; k <= n; k++) {
        const x = -a + (k * i.w) / n;
        for (let z = -b; z < b - 1; z += 24) line(x, z, x, Math.min(b, z + 23), 0.09);
      }
      for (let k = 0; k < n; k++) dec.set(0, 0xe4e0d0).picture([-a + ((k + 0.5) * i.w) / n - 0.9, y, b - 1.4], [1.8, 0, 0], [0, 0, -2.6], [0, 1, 0], markRect(k % 6));
      return;
    }
    sk.set(ST.PANEL, 0xe0b428);
    line(-a, -b, a, -b, 0.12), line(-a, b, a, b, 0.12), line(-a, -b, -a, b, 0.12), line(a, -b, a, b, 0.12);
    for (let s = -a - b + 1.5; s < a + b; s += 2.6) {
      // (Slanting strokes, cut off at the field's edge.)
      const [x0, x1] = [Math.max(-a, s - b), Math.min(a, s + b)];
      if (x1 - x0 > 0.3) line(x0, x0 - s, x1, x1 - s, 0.1);
    }
    dec.set(0, 0xf0ece0).picture([-1.6, y + 0.02, 1.6], [3.2, 0, 0], [0, 0, -3.2], [0, 1, 0], markRect(i.seed % 6));
  },

  /** Booths in a row across the way, a roof over all of them, booms down but for the middle one. */
  booths({ sk, dec, env }, i) {
    const at = boothsOf(i.w);
    const [b, top] = [i.d / 2, i.h - 0.9];
    at.forEach((x, k) => {
      box(sk, ST.CONC, 0xa8a69c, x, 0.09, 0, 1.64, 0.18, 7);
      for (const z of [-3.3, 3.3]) sk.set(ST.PANEL, 0xe0b428).tube([x, 0.18, z], [x, 1.1, z], 0.16, 0.16, 8);
      box(sk, ST.PANEL, 0xe8e6dc, x, 0.7, 0, 1.5, 1.1, 2.7);
      if (env.night) sk.glow = [0.9, 0.8, 0.55];
      box(sk, ST.STEEL, env.night ? 0xffe8b0 : 0x24343e, x, 1.75, 0, 1.4, 1, 2.6, 12);
      sk.glow = null;
      box(sk, ST.PANEL, 0x2a5a8a, x, 2.45, 0, 1.7, 0.4, 2.9, 0);
      sk.set(ST.STEEL, 0xd0d2cc).box(x, (top + 2.6) / 2, 0, 0.35, top - 2.6, 0.35, 12);
      const next = at[k + 1];
      if (next !== undefined && next * x > 0) for (let q = 0; q < 8; q++) box(sk, ST.PANEL, q % 2 ? 0xf0ece0 : 0xc83028, x + 1 + (q + 0.5) * 0.75, 1, 0.6, 0.75, 0.14, 0.1, 0);
    });
    box(sk, ST.PANEL, 0xd8dad4, 0, top + 0.3, 0, i.w + 2, 0.5, i.d, 0);
    for (const s of [-1, 1]) {
      box(sk, ST.STEEL, 0x2a5a8a, 0, top + 0.45, s * (b + 0.05), i.w + 2.1, 0.9, 0.16, 0);
      // Which lanes are open.
      for (let k = 0; k <= at.length; k++) {
        const x = k === 0 ? at[0] - 4 : at[k - 1] + 4;
        if (Math.abs(x) > i.w / 2) continue;
        sk.glow = x === 0 ? [0.3, 2.2, 0.6] : [2.2, 0.3, 0.2];
        box(sk, ST.PANEL, x === 0 ? 0x40e070 : 0xe04030, x, top + 0.45, s * (b + 0.16), 0.7, 0.5, 0.08, 0);
        sk.glow = null;
        if (env.night) dec.light = () => [0.9, 0.9, 0.85];
        dec.set(0, 0xf0ece0).picture([x + (s > 0 ? 1.1 : -1.1), top + 0.1, s * (b + 0.15)], [s * 0.7, 0, 0], [0, 0.7, 0], [0, 0, s], markRect(k % 6));
        dec.light = null;
      }
    }
    sk.glow = env.night ? [2.6, 2.4, 1.9] : null;
    for (const x of at) for (const z of [-b * 0.6, b * 0.6]) box(sk, ST.PANEL, 0xf4f0e0, x, top - 0.02, z, 1.6, 0.1, 0.3, 4);
    sk.glow = null;
  },

  /** From the terminal's upper floor (-x) over to the ship: glazed, on one leg. */
  gangway({ sk, env }, i) {
    const [a, b] = [i.w / 2, i.d / 2];
    const y = 7.4;
    box(sk, ST.PANEL, 0xd8dad4, 0, y, 0, i.w, 0.4, i.d, 0);
    box(sk, ST.PANEL, 0xd8dad4, 0, y + 3, 0, i.w, 0.4, i.d + 0.4, 0);
    if (env.night) sk.glow = [0.9, 0.84, 0.62];
    box(sk, ST.STEEL, env.night ? 0xffeec0 : 0x3a5a68, 0, y + 1.5, 0, i.w, 2.7, i.d - 0.2, 12);
    sk.glow = null;
    for (let x = -a; x <= a + 0.1; x += i.w / Math.round(i.w / 2.4)) box(sk, ST.STEEL, 0x2a5a8a, x, y + 1.5, 0, 0.16, 2.9, i.d + 0.04, 0);
    sk.set(ST.STEEL, 0x8a9294);
    for (const z of [-b + 0.3, b - 0.3]) sk.beam([i.w * 0.1, 0, z], [i.w * 0.1, y, z], 0.5);
    sk.beam([i.w * 0.1, 5, -b + 0.3], [i.w * 0.1, 5, b - 0.3], 0.3);
    box(sk, ST.PANEL, 0xe0b428, a - 0.6, y + 1.5, 0, 1.2, 3.3, i.d + 0.5, 1);
  },

  /** On the front of a store (out along +x): loading doors one over the other, the beam over them, a load on its way. */
  hoist({ sk }, i, r) {
    const hex = pick([0x4a6a5a, 0x6a3a2c, 0x3a4a5e, 0x7a6240], r());
    const n = Math.max(2, Math.floor((i.h - 2.2) / 3.4));
    for (let k = 0; k < n; k++) {
      const y = k * 3.4 + 0.15;
      box(sk, ST.CONC, 0xb8b0a0, 0.06, y + 1.25, 0, 0.12, 2.7, 2.7, 2);
      box(sk, ST.WOOD, shade(hex, 0.9 + r() * 0.2), 0.13, y + 1.2, 0, 0.12, 2.3, 2.2, 2);
      sk.set(ST.STEEL, 0x26282a).box(0.2, y + 1.2, 0, 0.03, 2.3, 0.07, 2);
      if (k) box(sk, ST.WOOD, 0x7a6248, 0.45, y - 0.02, 0, 0.9, 0.14, 2.5, 0);
    }
    const top = n * 3.4 + 0.5;
    sk.set(ST.STEEL, 0x2e3234).beam([-0.2, top, 0], [2, top, 0], 0.24, 0.34);
    sk.beam([0, top - 1, 0], [1.3, top - 0.1, 0], 0.14);
    if (r() < 0.6) {
      const y = 3.6 + r() * (top - 5.4);
      sk.beam([1.75, top - 0.2, 0], [1.75, y + 0.9, 0], 0.05);
      if (r() < 0.5) box(sk, ST.WOOD, 0xa8865c, 1.75, y + 0.4, 0, 0.9, 0.8, 0.9, 0);
      else sk.set(ST.RUBBLE, 0xc8b48c).turned(1.75, 0, [[0.05, y], [0.5, y + 0.25], [0.42, y + 0.7], [0.08, y + 0.95]], 8);
    } else sk.beam([1.75, top - 0.2, 0], [1.75, top - 1.4, 0], 0.06);
  },

  /** A reach stacker, its boom over the cab, a container across before it. */
  reach({ sk }, i, r) {
    const hex = ofWorks([0xd8a028, 0xc8502c, 0xe0ddd0], i);
    const L = i.d;
    for (const [z, R] of [[1.6, 0.9], [-L / 2 + 1.4, 0.7]] as const) for (const s of [-1, 1]) sk.set(ST.STEEL, 0x1c1d1f).tube([s * 0.9, R, z], [s * 1.65, R, z], R, R, 10, 3);
    box(sk, ST.STEEL, hex, 0, 1.45, -1.2, 2.2, 1.1, L - 3, 0);
    box(sk, ST.STEEL, shade(hex, 0.7), 0, 1.7, -L / 2 + 0.9, 3, 1.4, 1.6, 0);
    box(sk, ST.STEEL, 0x1e2a32, 0, 2.7, 0, 1.5, 1.6, 1.7, 0);
    box(sk, ST.STEEL, hex, 0, 3.55, 0, 1.6, 0.14, 1.8, 0);
    sk.set(ST.STEEL, shade(hex, 0.9)).beam([0, 2.6, -L / 2 + 1], [0, 6.6, 3.6], 0.6, 0.8);
    sk.beam([0, 6.6, 3.6], [0, 4.6, 4.4], 0.3);
    box(sk, ST.STEEL, 0xe0b428, 0, 4.4, 4.4, 9, 0.4, 1.4, 0);
    sk.set(ST.SHEET, pick(CANS, r())).box(0, 2.9, 4.4, CL, CH, CW, 0);
  },

  /** Rails for a crane, flat in the paving; `h` over 0.115: a buffer at its -z end... at +z, where it ends. */
  craneway({ sk }, i) {
    const y = 0.035;
    for (const [o, w, hex] of [[0, 0.46, 0x6e6a62], [0, 0.13, 0xb8bcbc]] as const) {
      const q = y + (w < 0.2 ? 0.012 : 0);
      sk.set(w < 0.2 ? ST.STEEL : ST.CONC, hex).poly([[o - w / 2, q, -i.d / 2], [o + w / 2, q, -i.d / 2], [o + w / 2, q, i.d / 2], [o - w / 2, q, i.d / 2]], [0, 1, 0]);
    }
    if (i.h < 0.115) return;
    // Its stop.
    const z = -i.d / 2;
    box(sk, ST.CONC, 0xa8a498, 0, 0.35, z, 0.9, 0.7, 0.7);
    box(sk, ST.PANEL, 0xc83a28, 0, 0.55, z + 0.4, 0.5, 0.3, 0.16, 0);
  },

  /** A portal crane with a jib that luffs, out along +z. */
  luff({ sk, env }, i, r) {
    const hex = ofWorks([0x4f8a86, 0xd8a028, 0x5a86a8, 0xb0502e], i);
    const [a, h] = [i.w / 2 - 0.4, i.h * 0.4];
    sk.set(ST.STEEL, hex);
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      sk.beam([x * a, 0.4, z * a], [x * a * 0.55, h, z * a * 0.55], 0.55);
      box(sk, ST.STEEL, 0x2a2c2e, x * a, 0.45, z * a, 0.6, 0.9, 1.6, 0);
      sk.set(ST.STEEL, hex);
    }
    for (const s of [-1, 1]) {
      sk.beam([s * a * 0.78, h * 0.5, -a * 0.78], [s * a * 0.78, h * 0.5, a * 0.78], 0.35);
      sk.beam([-a * 0.78, h * 0.5, s * a * 0.78], [a * 0.78, h * 0.5, s * a * 0.78], 0.35);
    }
    box(sk, ST.STEEL, shade(hex, 0.8), 0, h, 0, a * 1.5, 0.7, a * 1.5, 0);
    sk.set(ST.STEEL, 0x55595c).tube([0, h, 0], [0, h + 1.4, 0], 1.4, 1.4, 12);
    box(sk, ST.STEEL, hex, 0, h + 3, -1.6, 3.6, 3.2, 6, 0);
    box(sk, ST.STEEL, shade(hex, 0.7), 0, h + 2.6, -5.2, 3.8, 2.4, 1.6, 0);
    box(sk, ST.STEEL, 0x18242c, 1.6, h + 3.2, 2.2, 1.6, 2, 1.6, 0);
    const [peak, tip]: V[] = [[0, h + 12, -1.5], [0, i.h, 15 + r() * 6]];
    for (const x of [-1.1, 1.1]) {
      sk.set(ST.STEEL, hex).beam([x, h + 4.4, -0.6], [0, peak[1], peak[2]], 0.35);
      sk.beam([x, h + 4.4, -4], [0, peak[1], peak[2]], 0.3);
      sk.set(ST.STEEL, shade(hex, 1.1));
      truss(sk, [x, h + 3, 1.4], [x * 0.25, tip[1], tip[2]], 1, [0, 0.8, -0.6], 11, 0.2);
    }
    sk.set(ST.STEEL, 0x26282a).beam(peak, tip, 0.09);
    const low = 9 + r() * 8;
    sk.beam(tip, [tip[0], low, tip[2]], 0.08);
    box(sk, ST.STEEL, 0xe0b428, tip[0], low, tip[2], 0.6, 1, 0.6, 0);
    sk.glow = env.night ? [2.4, 0.2, 0.1] : null;
    box(sk, ST.PANEL, 0xd83020, tip[0], tip[1] + 0.4, tip[2], 0.4, 0.4, 0.4, 0);
    sk.glow = null;
  },

  /** A small old crane on the edge of the quay, its jib over the water (+x). */
  quaycrane({ sk }, i, r) {
    const hex = pick([0x4a5a52, 0x7a4a34, 0x3a4a56], r());
    box(sk, ST.CONC, 0xa09a8c, 0, 0.35, 0, i.w, 0.7, i.d);
    sk.set(ST.STEEL, hex).tube([0, 0.6, 0], [0, 3.2, 0], 0.55, 0.42, 10, 1);
    box(sk, ST.STEEL, shade(hex, 0.8), -0.7, 2, 0, 1.6, 1.2, 1.5, 0);
    truss(sk, [0.2, 2.2, 0], [5.4, i.h - 1, 0], 0.6, [-0.7, 0.7, 0], 8, 0.14);
    sk.beam([-0.9, 2.6, 0], [0, i.h - 1.4, 0], 0.14);
    sk.beam([0, i.h - 1.4, 0], [5.4, i.h - 1, 0], 0.07);
    sk.set(ST.STEEL, 0x26282a).beam([5.3, i.h - 1, 0], [5.3, 2.6, 0], 0.05);
    box(sk, ST.WOOD, 0x8a7050, 5.3, 2, 0, 1.2, 1, 1.2, 0);
    sk.set(ST.STEEL, 0xb8bcba).tube([-1.1, 2, 0.8], [-1.1, 2, 0.9], 0.5, 0.5, 10, 3);
  },

  /** A ship on its blocks in a dry dock. Its forefoot is at +z; the bow goes on over it. */
  hull({ sk }, i, r) {
    const [B, L, H] = [i.w / 2, i.d, i.h];
    const hex = pick([0x2f4a66, 0x7a332c, 0x3a5a4c, 0x4a4e52, 0xb0a890], r());
    const keel = 1.5;
    const [z0, z1] = [-L / 2, L / 2];
    const red = shade(0x8a3a2c, 0.95 + r() * 0.15);
    hull(sk, [
      { y: keel, hw: B * 0.8, z0: z0 + 7, z1: z1 - 0.5, hex: shade(red, 0.8) },
      { y: keel + 1.2, hw: B * 0.99, z0: z0 + 5, z1, hex: red },
      { y: H * 0.52, hw: B, z0: z0 + 1, z1: z1 + 3.4, hex: 0xe0ddd0, tile: ST.PANEL },
      { y: H * 0.545, hw: B, z0: z0 + 0.9, z1: z1 + 3.7, hex },
      { y: H * 0.84, hw: B, z0, z1: z1 + 8.6, hex: shade(hex, 1.12) },
      { y: H, hw: B, z0: z0 - 0.4, z1: z1 + 12, hex },
    ], { run: Math.min(24, L * 0.44), full: 1.9, aft: 0.8, deck: 0x7a4a3a });
    // (Its flat bottom, seen from the dock.)
    sk.set(ST.STEEL, shade(red, 0.6)).poly([[-B * 0.8, keel, z0 + 7], [B * 0.8, keel, z0 + 7], [B * 0.8, keel, z1 - 20], [-B * 0.8, keel, z1 - 20]], [0, -1, 0]);
    // Patches of primer, seams of plates, draught marks.
    for (let k = 0; k < 14; k++) {
      const [s, z, y, w, h] = [r() < 0.5 ? 1 : -1, z0 + 8 + r() * (L - 32), 3.2 + r() * (H - 6.5), 1.6 + r() * 3.6, 0.9 + r() * 1.6];
      sk.set(ST.STEEL, pick([0xa85a3c, 0x8a8478, 0x9a4a34, 0x6e6a62], r())).poly([[s * (B + 0.04), y, z], [s * (B + 0.04), y, z + w], [s * (B + 0.04), y + h, z + w], [s * (B + 0.04), y + h, z]], [s, 0, 0]);
    }
    // Rudder and screw at the stern.
    sk.set(ST.STEEL, shade(red, 0.9)).box(0, keel + 2.6, z0 + 1.4, 0.35, 4.6, 2.4, 0);
    sk.set(ST.STEEL, 0x6a5a4a).tube([0, keel + 2.2, z0 + 7], [0, keel + 2.2, z0 + 3.4], 0.7, 0.35, 9, 1);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * 6.283 + 0.3;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      for (const n of [-1, 1]) sk.set(ST.STEEL, 0xb08a48).poly([[c * 0.4, keel + 2.2 + s * 0.4, z0 + 3.9], [c * 1.9 - s * 0.7, keel + 2.2 + s * 1.9 + c * 0.7, z0 + 3.6], [c * 2.1 + s * 0.5, keel + 2.2 + s * 2.1 - c * 0.5, z0 + 4.2]], [0, 0, n]);
    }
    // The blocks it stands on, and the shores against its sides.
    for (let z = z0 + 8; z < z1 - 3; z += 3.4) for (const x of z < z1 - 20 ? [-B * 0.55, 0, B * 0.55] : [0]) {
      box(sk, ST.CONC, 0x9a968a, x, 0.5, z, 1.6, 1, 1.2);
      box(sk, ST.WOOD, 0x8a6e4c, x, 1.25, z, 1.5, 0.5, 1, 0);
    }
    // Its house aft, a mast, cranes' lifeline: only its silhouette.
    house(sk, 0, H, z0 + 8, B * 1.5, 9, 3, false, 0xd8d4c8);
    funnel(sk, 0, H + 8.2, z0 + 6, 4, hex);
    box(sk, ST.STEEL, 0xc8b060, 0, H + 5, z1 - 12, 0.5, 10, 0.5, 8);
    rail(sk, [[B * 0.98, H, z0 + 14], [B * 0.98, H, z1 - 14]]);
    rail(sk, [[-B * 0.98, H, z0 + 14], [-B * 0.98, H, z1 - 14]]);
  },

  /** Scaffolding along z: posts, boards, ladders, a sheet hung over part of it. */
  staging({ sk }, i, r) {
    const n = Math.max(1, Math.round(i.d / 2.6));
    const m = Math.max(2, Math.round(i.h / 2.1));
    const [a, dz, dy] = [i.w / 2 - 0.05, i.d / n, i.h / m];
    sk.set(ST.STEEL, 0x9aa0a0);
    for (let k = 0; k <= n; k++) for (const x of [-a, a]) sk.beam([x, 0, -i.d / 2 + k * dz], [x, i.h + 0.9, -i.d / 2 + k * dz], 0.08);
    for (let q = 1; q <= m; q++) {
      const y = q * dy;
      sk.set(ST.WOOD, shade(0xa88a5c, 0.85 + r() * 0.3)).box(0, y, 0, i.w, 0.08, i.d, 0);
      sk.set(ST.STEEL, 0x9aa0a0);
      for (const x of [-a, a]) sk.beam([x, y + 0.95, -i.d / 2], [x, y + 0.95, i.d / 2], 0.05);
      const k = Math.floor(r() * n);
      for (const x of [-a, a]) sk.beam([x, y - dy, -i.d / 2 + k * dz], [x, y, -i.d / 2 + (k + 1) * dz], 0.05);
      const z = (r() - 0.5) * (i.d - 3);
      for (const o of [-0.2, 0.2]) sk.beam([o, y - dy, z], [o, y + 0.3, z + 0.6], 0.05);
    }
    if (r() < 0.6) {
      const [k, w] = [Math.floor(r() * (n - 1)), 1 + Math.floor(r() * 3)];
      const [p, q] = [-i.d / 2 + k * dz, Math.min(i.d / 2, -i.d / 2 + (k + w) * dz)];
      for (const s of [-1, 1]) for (const f of [-1, 1]) sk.set(ST.PANEL, 0x5a86a8).poly([[s * (a + 0.06), dy * 0.6, p], [s * (a + 0.06), dy * 0.6, q], [s * (a + 0.06), i.h, q], [s * (a + 0.06), i.h, p]], [f * s, 0, 0]);
    }
  },

  /** One side of a ship in frame: ribs up from the slip and out to +x, stringers, some plates already on. */
  ribs({ sk }, i, r) {
    const n = Math.round(i.d / 2.3);
    const hex = pick([0x9a5a3c, 0x8a5644, 0x7a6a5c], r());
    const [x0, h] = [-i.w / 2, i.h];
    // Out from the keel, up in a curve.
    const at = (t: number, k = 1): [number, number] => [x0 + i.w * (1 - (1 - Math.min(1, t * 1.5)) ** 2) * k, h * t];
    const pinch = (z: number) => {
      // (Narrower to the bow, +z or -z alike: it is open at both ends still.)
      const e = Math.abs(z) / (i.d / 2);
      return 1 - 0.25 * e * e;
    };
    const steps = [0, 0.12, 0.3, 0.55, 1];
    for (let k = 0; k <= n; k++) {
      const z = -i.d / 2 + (k * i.d) / n;
      sk.set(ST.STEEL, shade(hex, 0.85 + r() * 0.3));
      const f = pinch(z);
      for (let q = 0; q + 1 < steps.length; q++) {
        const [a, b] = [at(steps[q], f), at(steps[q + 1], f)];
        sk.beam([a[0], a[1], z], [b[0], b[1], z], 0.2, 0.42);
      }
      // (Every third is shored from outside.)
      if (k % 3 === 1) {
        const a = at(0.6, f);
        sk.set(ST.WOOD, 0x8a6e4c).beam([a[0] + 0.2, a[1], z], [a[0] + 2.6, 0, z], 0.24);
      }
    }
    for (const t of [0.14, 0.34, 0.62, 0.97]) {
      sk.set(ST.STEEL, shade(hex, 0.95));
      for (let k = 0; k < n; k += 3) {
        const [z, y] = [-i.d / 2 + (k * i.d) / n, -i.d / 2 + (Math.min(n, k + 3) * i.d) / n];
        const [a, b] = [at(t, pinch(z)), at(t, pinch(y))];
        sk.beam([a[0], a[1], z], [b[0], b[1], y], 0.16, 0.24);
      }
    }
    // Plates, from the keel up, more of them aft.
    for (let k = 0; k < n; k++) {
      const [z, y] = [-i.d / 2 + (k * i.d) / n, -i.d / 2 + ((k + 1) * i.d) / n];
      const up = Math.floor(r() * 3.4 - (k / n) * 1.4);
      for (let q = 0; q < up; q++) {
        const [a, b, c, d] = [at(steps[q], pinch(z)), at(steps[q], pinch(y)), at(steps[q + 1], pinch(y)), at(steps[q + 1], pinch(z))];
        sk.set(ST.STEEL, shade(pick([0x9a4a34, 0x8a8478, 0x7a5a4a], r()), 0.9 + r() * 0.2));
        for (const f of [-1, 1]) sk.poly([[a[0] + 0.24, a[1], z], [b[0] + 0.24, b[1], y], [c[0] + 0.24, c[1], y], [d[0] + 0.24, d[1], z]], [f, 0, 0]);
      }
    }
  },

  /** Part of a ship's side or bow, welded up on the ground: plates outside, frames and decks within. */
  section({ sk }, i, r) {
    const [a, b, h] = [i.w / 2, i.d / 2, i.h];
    const hex = pick([0x9a4a34, 0x8a8478, 0x4a6a7a, 0x9a6a4a], r());
    for (const x of [-a * 0.7, a * 0.7]) for (const z of [-b * 0.7, 0, b * 0.7]) box(sk, ST.CONC, 0x9a968a, x, 0.35, z, 1, 0.7, 1);
    const y0 = 0.75;
    // Bottom and one side, bent up; the other sides show how it is made.
    sk.set(ST.STEEL, hex).box(0, y0 + 0.12, 0, i.w, 0.24, i.d, 0);
    sk.box(-a + 0.12, y0 + (h - y0) / 2, 0, 0.24, h - y0, i.d, 0);
    const decks = Math.max(1, Math.round((h - y0) / 2.8));
    for (let k = 1; k <= decks; k++) sk.set(ST.STEEL, shade(hex, 1.1)).box(-a * 0.1 * k, y0 + ((h - y0) * k) / decks - 0.1, 0, i.w - a * 0.2 * k, 0.16, i.d - 0.2, 0);
    sk.set(ST.STEEL, shade(hex, 0.8));
    const n = Math.max(2, Math.round(i.d / 2.2));
    for (let k = 0; k <= n; k++) {
      const z = -b + 0.15 + (k * (i.d - 0.3)) / n;
      sk.box(-a + 0.6, y0 + (h - y0) / 2, z, 0.8, h - y0, 0.14, 12);
      sk.beam([a - 0.3, y0 + 0.2, z], [a - 0.3 - a * 0.2 * decks, h - 0.1, z], 0.22);
    }
    sk.set(ST.PANEL, 0xe0ddd0).poly([[-a - 0.03, h * 0.5, -b * 0.4], [-a - 0.03, h * 0.5, b * 0.2], [-a - 0.03, h * 0.7, b * 0.2], [-a - 0.03, h * 0.7, -b * 0.4]], [-1, 0, 0]);
  },

  /** The top of a dock gate, its walkway along x. */
  dockgate({ sk }, i, r) {
    const [a, b] = [i.w / 2, i.d / 2];
    box(sk, ST.STEEL, 0x6a4a3a, 0, i.h / 2, 0, i.w, i.h, i.d);
    box(sk, ST.WOOD, 0x8a7458, 0, i.h + 0.04, 0, i.w, 0.08, i.d * 0.7, 0);
    for (const z of [-b, b]) rail(sk, [[-a, i.h, z * 0.95], [a, i.h, z * 0.95]], 0xd8aa28);
    for (let x = -a + 4; x < a - 3; x += 9 + r() * 3) {
      sk.set(ST.STEEL, 0x8a9294).tube([x, i.h, 0], [x, i.h + 0.9, 0], 0.12, 0.12, 7);
      sk.set(ST.STEEL, 0xb8402e).tube([x, i.h + 0.9, 0], [x, i.h + 0.98, 0], 0.5, 0.5, 12, 3);
    }
  },

  /** A cargo ship alongside, its waterline at 0. */
  cargo({ sk, dec, env }, i, r) {
    const [B, L] = [i.w / 2, i.d];
    const deck = i.h * 0.5;
    const hex = pick(HULLS, r());
    const [z0, z1] = [-L / 2, L / 2 - 8];
    const rim = hull(sk, [
      { y: -1.4, hw: B * 0.98, z0: z0 + 4, z1: z1 - 3, hex: 0x7a3228 },
      { y: 0.9, hw: B, z0: z0 + 1.5, z1: z1 - 1.5, hex },
      { y: deck * 0.72, hw: B, z0, z1: z1 + 3, hex: shade(hex, 1.1) },
      { y: deck, hw: B, z0, z1: z1 + 7, hex: 0xdad6ca, tile: ST.PANEL },
      { y: deck + 1, hw: B, z0, z1: z1 + 8, hex: 0xdad6ca },
    ], { run: Math.min(38, L * 0.3), full: 2.4, aft: 0.9, deck: 0x7a4438 });
    void rim;
    const y = deck + 1;
    const night = env.night;
    house(sk, 0, y, z0 + 15, B * 1.7, 11, 5, night);
    funnel(sk, 0, y + 9, z0 + 7, 6, shade(hex, 1.2));
    box(sk, ST.STEEL, 0xd8d4c8, 0, y + 17.5, z0 + 16, 0.4, 8, 0.4, 8);
    // Containers in bays, hatch covers and lashing bridges between; or bulk holds with cranes of its own.
    const [a, b] = [z0 + 24, z1 - 24];
    if (r() < 0.75) {
      const n = Math.floor((b - a) / 14.4);
      const nx = Math.floor((B * 2 - 1.2) / 2.56);
      for (let k = 0; k < n; k++) {
        const z = a + ((k + 0.5) * (b - a)) / n;
        const e = z > b - 16 ? nx - 2 : nx;
        block(sk, 0, y + 0.5, z, e, 1, 1 + Math.floor(r() * 3.6), r, false);
        if (k) box(sk, ST.STEEL, 0x6a6e70, 0, y + 2.6, z - (b - a) / n / 2, B * 1.9, 5.2, 0.6, 8);
      }
    } else {
      const n = Math.max(2, Math.floor((b - a) / 26));
      for (let k = 0; k < n; k++) {
        const z = a + ((k + 0.5) * (b - a)) / n;
        box(sk, ST.STEEL, 0x8a5a3c, 0, y + 0.9, z, B * 1.3, 1.8, 15);
        if (k % 2 === 0) {
          const q = z + (b - a) / n / 2;
          sk.set(ST.STEEL, 0xd8b048).tube([0, y, q], [0, y + 13, q], 1.1, 0.9, 10, 1);
          box(sk, ST.STEEL, 0xe0ddd0, 1.4, y + 12, q, 2, 2, 2, 0);
          sk.set(ST.STEEL, 0xd8b048).beam([0, y + 11, q], [B * 0.4, y + 17, q - 17], 0.7);
        }
      }
    }
    box(sk, ST.STEEL, 0xd8d4c8, 0, y + 5, z1 - 6, 0.5, 10, 0.5, 8);
    // Whose it is, along its side; anchors; lines to the quay.
    for (const s of [-1, 1]) {
      if (night) dec.light = () => [0.5, 0.48, 0.42];
      const w = Math.min(44, L * 0.36);
      dec.set(0, 0xf0ece0).picture([s * (B + 0.06), deck * 0.36, -s * -w / 2 - 4], [0, 0, -s * w], [0, w / 8, 0], [s, 0, 0], letterRect(i.seed % 2 ? 10 : 6));
      dec.light = null;
      sk.set(ST.STEEL, 0x2a2826).box(s * (B * 0.62), deck * 0.8, z1 - 5, 0.5, 1.8, 1.4, 0);
      for (const [p, q] of [[z0 + 3, z0 - 9], [z1 - 2, z1 + 12], [z0 + 6, z0 + 22]]) sk.set(ST.STEEL, 0xb0a078).beam([s * B * 0.9, deck, p], [s * (B + 2.6), 3.5, q], 0.12);
    }
    if (night) {
      sk.glow = [2.6, 2.3, 1.7];
      for (const z of [a, (a + b) / 2, b]) for (const s of [-1, 1]) box(sk, ST.PANEL, 0xffeec8, s * (B - 0.6), y + 6, z, 0.5, 0.3, 0.5, 0);
      sk.glow = null;
    }
  },

  /** A double-ended ferry about the building that is its car deck: `h` m of its length (from -z on) are roofed over, the rest is open. */
  ferry({ sk, dec, env }, i, r) {
    const [B, L, H] = [i.w / 2, i.d, i.h];
    const [z0, z1] = [-L / 2, L / 2];
    const roofed = Math.min(L, H);
    const hex = pick([0x2a4f7a, 0x2f6a5a, 0x7a2f2c, 0x33404a], r());
    const white = 0xeae7dc;
    const [deck, top] = [1.45, 7.05];
    // Its sides: a band of color up to the car deck, white above it.
    for (const s of [-1, 1]) {
      const side = (y0: number, y1: number, a: number, b: number, c: number, t: number = ST.STEEL, o = 0) => sk.set(t, c).poly([[s * (B + o), y0, a], [s * (B + o), y0, b], [s * (B + o), y1, b], [s * (B + o), y1, a]], [s, 0, 0]);
      const n = Math.ceil(L / 24);
      for (let k = 0; k < n; k++) {
        const [a, b] = [z0 + (L * k) / n, z0 + (L * (k + 1)) / n];
        side(-4.6, -2.3, a, b, 0x7a3228);
        side(-2.3, deck + 0.3, a, b, hex);
        side(deck + 0.3, 6.9, a, b, white, ST.PANEL);
      }
      side(3.1, 3.7, z0, z1, hex, ST.STEEL, 0.03);
      // Openings along the open part, scuttles along the other.
      sk.set(ST.STEEL, 0x1c2a34);
      for (let z = z0 + 5; z < z0 + roofed - 4; z += 4.6) sk.disc([s * (B + 0.04), 5.1, z], [s, 0, 0], [0, 0, 1], 0.42, 9);
      // (The inner face of its bulwark where there is no roof.)
      if (roofed < L - 1) {
        for (const q of [-1]) sk.set(ST.PANEL, 0xd8d6cc).poly([[s * (B - 0.3), deck, z0 + roofed], [s * (B - 0.3), deck, z1], [s * (B - 0.3), 6.88, z1], [s * (B - 0.3), 6.88, z0 + roofed]], [q * s, 0, 0]);
        sk.set(ST.PANEL, white).poly([[s * (B - 0.3), 6.9, z0 + roofed], [s * B, 6.9, z0 + roofed], [s * B, 6.9, z1], [s * (B - 0.3), 6.9, z1]], [0, 1, 0]);
      }
      if (env.night) dec.light = () => [0.7, 0.66, 0.56];
      dec.set(0, shade(hex, 1.3)).picture([s * (B + 0.05), 4.1, z0 + roofed / 2 + s * 13], [0, 0, -s * 26], [0, 3.25, 0], [s, 0, 0], letterRect(6));
      dec.light = null;
      // Fenders.
      for (let z = z0 + 6; z < z1 - 3; z += 11) box(sk, ST.STEEL, 0x1c1d1f, s * (B + 0.35), -1.2, z, 0.7, 2.2, 1, 0);
    }
    // Its blunt ends: walls beside the doors, the visors swung up over them.
    for (const [z, s, high] of [[z0, -1, true], [z1, 1, roofed >= L - 1]] as const) {
      sk.set(ST.STEEL, 0x7a3228).poly([[-B, -4.6, z], [B, -4.6, z], [B, -2.3, z], [-B, -2.3, z]], [0, 0, s]);
      sk.set(ST.STEEL, hex).poly([[-B, -2.3, z], [B, -2.3, z], [B, deck - 0.05, z], [-B, deck - 0.05, z]], [0, 0, s]);
      // Shoulders either side of the way in, rounded off toward it (low where the bridge down from the open deck passes over them).
      const lid = high ? 7 : 5.9;
      const coat: Band[] = [[-4.6, -2.3, ST.STEEL, 0x7a3228], [-2.3, deck + 0.3, ST.STEEL, hex], [deck + 0.3, 3.1, ST.PANEL, white], [3.1, 3.7, ST.STEEL, hex], [3.7, 7, ST.PANEL, white]];
      for (const q of [-1, 1]) {
        const e = z + s * 4.4;
        const rim = quarter(sk, coat, q * B, z, q * 4.8, e, lid);
        sk.set(ST.STEEL, 0x4f7a5c).poly([...rim, [q * 4.8, lid, z]], [0, 1, 0]);
        sk.set(ST.STEEL, 0x8a9294).poly([[q * 4.8, -2.3, z], [q * 4.8, -2.3, e], [q * 4.8, lid, e], [q * 4.8, lid, z]], [-q, 0, 0]);
        if (!high) sk.set(ST.PANEL, white).poly([[q * 4.8, deck, z], [q * B, deck, z], [q * B, lid, z], [q * 4.8, lid, z]], [0, 0, -s]);
        if (high) rail(sk, rim.map((p): V => [p[0] * 0.98, p[1], p[2] - s * 0.15]), white);
      }
      if (!high) continue;
      const w = 4.7;
      for (const q of [-1, 1]) for (const f of [-1, 1]) sk.set(ST.PANEL, white).poly([[q * w, deck, z + f * 0.12], [q * B, deck, z + f * 0.12], [q * B, 7, z + f * 0.12], [q * w, 7, z + f * 0.12]], [0, 0, f]);
      for (const f of [-1, 1]) sk.set(ST.PANEL, white).poly([[-w, 6.6, z + f * 0.12], [w, 6.6, z + f * 0.12], [w, 7.6, z + f * 0.12], [-w, 7.6, z + f * 0.12]], [0, 0, f]);
      sk.set(ST.STEEL, hex);
      sk.beam([0, 7.2, z], [0, 9.8, z + s * 5.2], 9.2, 0.35);
      for (const q of [-4.4, 4.4]) sk.set(ST.STEEL, 0xb8bcba).beam([q, 8.6, z - s * 0.8], [q, 9.4, z + s * 4.4], 0.2);
      for (let k = 0; k < 9; k++) box(sk, ST.PANEL, k % 2 ? 0x26282a : 0xe8c020, (k - 4) * 1.04, 6.75, z + s * 0.16, 1.04, 0.3, 0.06, 0);
    }
    // Above the roof: cabins, a bridge at either end or one, funnels, boats, rails.
    const [a, b] = [z0, z0 + roofed];
    sk.set(ST.STEEL, 0x4f7a5c).poly([[-B, top, a], [B, top, a], [B, top, b], [-B, top, b]], [0, 1, 0]);
    const m = (a + b) / 2;
    const long = Math.max(16, roofed - 22);
    // (Double-ended: round at both ends, a bridge over either if she is long.)
    const cabin = (z: number, w: number, d: number, round: number): [number, number][] => {
      const half = outline(w, z, z + d / 2, round).filter((p) => p[1] > z + round * 0.1 || p[1] > z + 1);
      return [...half, ...half.map(([x, y]): [number, number] => [-x, 2 * z - y])];
    };
    storey(sk, cabin(m, B * 1.56, long, 3), top, 2.7, { wall: white, stripe: hex, night: env.night, rail: true, jut: 0.8 });
    storey(sk, cabin(m, B * 1.4, long - 5, 3), top + 2.7, 2.7, { wall: white, night: env.night, rail: true, jut: 0.4 });
    for (const z of roofed > 80 ? [m - long * 0.32, m + long * 0.32] : [m]) {
      storey(sk, cabin(z, B * 1.3, 7.4, 2), top + 5.4, 2.7, { wall: white, night: env.night, ribbon: true, glass: [0.95, 2.05], jut: 0.7 });
      for (const s of [-1, 1]) box(sk, ST.PANEL, white, s * B * 0.82, top + 6, z, B * 0.4, 1.1, 2.2, 0);
    }
    for (const x of [-B * 0.42, B * 0.42]) stack(sk, x, top + 5.4, m + (roofed > 80 ? 0 : -8.4), 2.6, 3.6, 5.6, hex, white);
    radar(sk, top + 8.2, m + (roofed > 80 ? long * 0.32 : 0) + 1, 5, white, B * 0.4);
    for (const s of [-1, 1]) {
      rail(sk, [[s * (B - 0.2), top, a + 1], [s * (B - 0.2), top, b - 1]]);
      for (let z = m - long * 0.3; z <= m + long * 0.31; z += Math.max(9, long * 0.3)) {
        boat(sk, s * (B - 0.9), top + 2, z, s, white);
      }
    }
  },

  /** The car deck from within: deck, sides, deckhead with its beams and lamps. */
  ferryin({ sk, env }, i) {
    const [a, b, h] = [i.w / 2 - 0.45, i.d / 2, i.h - 0.62];
    const cut = sk.cut;
    sk.cut = 4.5;
    const n = Math.ceil(i.d / 24);
    for (let k = 0; k < n; k++) {
      const [p, q] = [-b + (i.d * k) / n, -b + (i.d * (k + 1)) / n];
      sk.set(ST.STEEL, 0x5e6a62).poly([[-a, 0.012, p], [a, 0.012, p], [a, 0.012, q], [-a, 0.012, q]], [0, 1, 0]);
      sk.set(ST.PANEL, 0xb8beb8).poly([[-a, h, p], [a, h, p], [a, h, q], [-a, h, q]], [0, -1, 0]);
      for (const s of [-1, 1]) {
        sk.set(ST.PANEL, 0x4f7a6a).poly([[s * a, 0, p], [s * a, 0, q], [s * a, 1.5, q], [s * a, 1.5, p]], [-s, 0, 0]);
        sk.set(ST.PANEL, 0xd4d6cc).poly([[s * a, 1.5, p], [s * a, 1.5, q], [s * a, h, q], [s * a, h, p]], [-s, 0, 0]);
      }
    }
    // Lanes painted on the deck.
    for (const x of [-7, -3.5, 3.5, 7]) for (let z = -b + 2; z < b - 3; z += 5) sk.set(ST.PANEL, 0xd8d4b8).poly([[x - 0.07, 0.028, z], [x + 0.07, 0.028, z], [x + 0.07, 0.028, z + 3], [x - 0.07, 0.028, z + 3]], [0, 1, 0]);
    // Frames, pipes, lamps in rows.
    for (let z = -b + 1.6; z < b; z += 4.5) {
      sk.set(ST.STEEL, 0xa8aea8).box(0, h - 0.18, z, 2 * a, 0.36, 0.24, 4);
      for (const s of [-1, 1]) sk.box(s * (a - 0.14), h / 2, z, 0.28, h, 0.24, 12);
    }
    for (const [x, c] of [[-a + 1.2, 0xc83a28], [a - 1.4, 0x8a9294], [a - 1.9, 0x3f7a86]] as const) sk.set(ST.SEAM, c).tube([x, h - 0.5, -b + 0.4], [x, h - 0.5, b - 0.4], 0.12, 0.12, 6);
    const m = Math.max(1, Math.round(i.d / LAMPS));
    for (let k = 0; k < m; k++) for (const s of [-1, 1]) {
      sk.glow = env.night ? [2.6, 2.5, 2.1] : [1.7, 1.65, 1.45];
      box(sk, ST.PANEL, 0xf4f0e0, s * i.w * 0.25, h - 0.42, ((k + 0.5) / m - 0.5) * i.d, 0.3, 0.1, 1.9, 4);
      sk.glow = null;
    }
    sk.cut = cut;
  },

  /** On the open deck, along its edges: vents, lockers, a mast with the flag. */
  ferrydeck({ sk }, i, r) {
    const [a, b] = [i.w / 2, i.d / 2];
    for (const s of [-1, 1]) for (let z = -b + 4; z < b - 3; z += 7 + r() * 5) {
      if (r() < 0.5) box(sk, ST.PANEL, 0xe07028, s * (a - 0.9), 0.4, z, 0.8, 0.8, 2, 0);
      else {
        sk.set(ST.PANEL, 0xeae7dc).tube([s * (a - 0.9), 0, z], [s * (a - 0.9), 1.3, z], 0.26, 0.26, 8);
        sk.tube([s * (a - 0.9), 1.25, z - 0.2], [s * (a - 0.9), 1.5, z + 0.5], 0.3, 0.42, 8, 1);
      }
    }
    sk.set(ST.STEEL, 0xeae7dc).beam([a - 0.8, 0, b - 1], [a - 0.8, 5.4, b - 0.4], 0.12);
    for (const n of [-1, 1]) sk.set(ST.PANEL, 0xc83a28).poly([[a - 0.8, 4.1, b - 0.5], [a - 0.8, 5.3, b - 0.4], [a - 0.9, 5.2, b + 1.6], [a - 0.9, 4, b + 1.5]], [n, 0, 0]);
  },

  tug({ sk, env }, i, r) {
    const [B, L] = [i.w / 2, i.d];
    const hex = pick([0x7a2f2c, 0x2a4f7a, 0x26282c, 0x2f5a4a], r());
    hull(sk, [
      { y: -0.9, hw: B * 0.9, z0: -L / 2 + 1, z1: L / 2 - 1.4, hex: 0x7a3228 },
      { y: 0.3, hw: B, z0: -L / 2, z1: L / 2 - 0.6, hex },
      { y: 1.9, hw: B, z0: -L / 2, z1: L / 2, hex: shade(hex, 0.8) },
    ], { run: L * 0.42, full: 2.4, aft: 0.82, deck: 0x6a5a4c });
    sk.set(ST.STEEL, 0x1c1d1f);
    for (const s of [-1, 1]) for (let k = 0; k < 6; k++) sk.tube([s * (B + 0.05), 1.3, -L / 2 + 2 + k * 2], [s * (B + 0.35), 1.3, -L / 2 + 2 + k * 2], 0.5, 0.5, 8, 3);
    house(sk, 0, 1.9, 1, B * 1.1, 6.4, 2, env.night, 0xe4dfd0);
    funnel(sk, 0, 1.9, -4, 4.4, 0xd89a28);
    box(sk, ST.STEEL, 0xd8d4c8, 0, 9.6, 1, 0.2, 5, 0.2);
    sk.set(ST.STEEL, 0x8a9294).tube([-0.8, 2.6, -6.6], [0.8, 2.6, -6.6], 0.7, 0.7, 9, 3);
  },

  /** A fishing boat: wooden, a wheelhouse aft, a mast and derrick, nets. */
  cutter({ sk, env }, i, r) {
    const [B, L] = [i.w / 2, i.d];
    const hex = pick([0x2f6a7a, 0x3f6a4a, 0x8a3a2c, 0x2a3f5a, 0xd8d0b8], r());
    hull(sk, [
      { y: -0.8, hw: B * 0.7, z0: -L / 2 + 1, z1: L / 2 - 2.6, hex: 0x6a2f26 },
      { y: 0.25, hw: B * 0.95, z0: -L / 2, z1: L / 2 - 1.4, hex, tile: ST.WOOD },
      { y: 1.5, hw: B, z0: -L / 2 - 0.2, z1: L / 2 - 0.2, hex: 0xe8e2d0, tile: ST.WOOD },
      { y: 1.75, hw: B, z0: -L / 2 - 0.2, z1: L / 2, hex: 0xe8e2d0 },
    ], { run: L * 0.5, full: 2, aft: 0.75, deck: 0x9a7c54 });
    box(sk, ST.PANEL, 0xe8e2d0, 0, 2.9, -L * 0.22, B * 1.05, 2.4, 3);
    if (env.night) sk.glow = [0.95, 0.8, 0.5];
    box(sk, ST.STEEL, env.night ? 0xffe0a0 : 0x1c2a34, 0, 3.3, -L * 0.22, B * 1.07, 0.7, 3.04, 12);
    sk.glow = null;
    box(sk, ST.WOOD, shade(hex, 1.1), 0, 4.15, -L * 0.22, B * 1.2, 0.14, 3.4, 0);
    sk.set(ST.WOOD, 0x8a6a44).beam([0, 1.7, L * 0.12], [0, i.h - 1, L * 0.12], 0.2);
    sk.beam([0, 2.6, L * 0.12], [0, i.h * 0.62, -L * 0.14], 0.13);
    sk.beam([0, i.h - 1.2, L * 0.12], [0, 1.8, L * 0.46], 0.04);
    sk.beam([0, i.h - 1.2, L * 0.12], [0, 4.2, -L * 0.3], 0.04);
    for (let k = 0; k < 4; k++) box(sk, ST.WOOD, pick([0xa8865c, 0x3f7a86, 0xc87a3a], r()), (r() - 0.5) * B, 2, L * (0.02 + r() * 0.2), 0.9, 0.5, 0.7);
  },

  barge({ sk }, i, r) {
    const [B, L] = [i.w / 2, i.d];
    const hex = pick([0x4a4e52, 0x6a4a3a, 0x2f4a56], r());
    hull(sk, [
      { y: -0.8, hw: B, z0: -L / 2 + 2, z1: L / 2 - 2, hex: 0x5a2f26 },
      { y: 0.2, hw: B, z0: -L / 2 + 0.6, z1: L / 2 - 0.6, hex },
      { y: i.h * 0.5, hw: B, z0: -L / 2, z1: L / 2, hex: shade(hex, 0.85) },
    ], { run: Math.min(5, L * 0.2), both: true, deck: 0x6e645a });
    const y = i.h * 0.5;
    const what = r();
    if (what < 0.45) box(sk, ST.RUBBLE, pick([0x3a383a, 0xa89878, 0x8a5a40], r()), 0, y + i.h * 0.18, 0, B * 1.5, i.h * 0.36, L * 0.62);
    else if (what < 0.8 && B > 3) block(sk, 0, y, 0, Math.max(1, Math.floor((B * 1.8) / 2.56)), Math.max(1, Math.floor((L - 8) / 12.55)), 1, r, false);
    else for (let k = 0; k < 5; k++) box(sk, ST.WOOD, 0x9a7c54, (r() - 0.5) * B, y + 0.4, (r() - 0.5) * L * 0.6, 1.2, 0.8, 1.4);
    box(sk, ST.PANEL, 0xd8d2c0, 0, y + 0.9, -L / 2 + 2.4, B * 1.1, 1.8, 2.2);
  },

  dinghy({ sk }, i, r) {
    const [B, L] = [i.w / 2, i.d];
    const hex = pick([0xb8402e, 0x2f6a9a, 0xe4dfd0, 0x3f7a58], r());
    hull(sk, [{ y: -0.2, hw: B * 0.7, z0: -L / 2 + 0.3, z1: L / 2 - 0.8, hex }, { y: 0.55, hw: B, z0: -L / 2, z1: L / 2, hex }], { run: L * 0.5, full: 2, aft: 0.8, deck: 0x7a6248 });
    for (const z of [-1, 0.6]) box(sk, ST.WOOD, 0xb89468, 0, 0.62, z, B * 1.7, 0.08, 0.4, 0);
  },

  /** A boat laid up on trestles. */
  boatup({ sk }, i, r) {
    const [B, L] = [i.w / 2, i.d];
    const hex = pick([0x2f6a7a, 0x3f6a4a, 0x8a3a2c, 0xe0d8c0, 0x2a3f5a], r());
    for (const z of [-L * 0.24, L * 0.16]) {
      box(sk, ST.WOOD, 0x8a6e4c, 0, 0.62, z, B * 1.7, 0.2, 0.24, 0);
      for (const s of [-1, 1]) sk.set(ST.WOOD, 0x8a6e4c).beam([s * B * 0.7, 0, z - 0.4], [s * B * 0.7, 1.1, z], 0.14), sk.beam([s * B * 0.7, 0, z + 0.4], [s * B * 0.7, 1.1, z], 0.14);
    }
    hull(sk, [{ y: 0.72, hw: B * 0.16, z0: -L / 2 + 0.6, z1: L / 2 - 1.6, hex: 0x7a3228, tile: ST.WOOD }, { y: 1.35, hw: B * 0.8, z0: -L / 2 + 0.2, z1: L / 2 - 0.9, hex, tile: ST.WOOD }, { y: 2.1, hw: B, z0: -L / 2, z1: L / 2, hex: 0xe8e2d0, tile: ST.WOOD }], { run: L * 0.5, full: 1.9, aft: 0.78, deck: 0x8a7050 });
    if (r() < 0.6) box(sk, ST.PANEL, 0xe8e2d0, 0, 2.55, -L * 0.16, B * 1.1, 0.9, 1.8);
  },

  /** A hand cart or a stacked wagon of the old quay. */
  cart({ sk }, i, r) {
    const [a, L] = [i.w / 2, i.d];
    for (const z of [-L * 0.3, L * 0.3]) for (const s of [-1, 1]) {
      sk.set(ST.WOOD, 0x6a4e34).tube([s * (a - 0.12), 0.48, z], [s * a, 0.48, z], 0.48, 0.48, 10, 3);
    }
    box(sk, ST.WOOD, 0x9a7a50, 0, 0.78, 0, i.w - 0.3, 0.14, L, 0);
    const y = 0.85;
    if (r() < 0.55) {
      for (const [x, z, h] of [[-0.35, -L * 0.28, 0], [0.4, -L * 0.24, 0], [0, L * 0.05, 0], [-0.3, L * 0.3, 0], [0.35, L * 0.28, 0], [0.1, -L * 0.26, 0.95]]) {
        sk.set(ST.WOOD, 0x8a6240).turned(x, z, [[0.3, y + h], [0.38, y + h + 0.45], [0.3, y + h + 0.9]], 9);
        sk.disc([x, y + h + 0.9, z], [0, 1, 0], [1, 0, 0], 0.3, 9);
      }
    } else for (let k = 0; k < 5; k++) box(sk, ST.WOOD, shade(0xb08a58, 0.8 + r() * 0.4), (k % 2 - 0.5) * 0.75, y + 0.35 + (k > 3 ? 0.7 : 0), (Math.floor(k / 2) - 0.7) * L * 0.3, 0.72, 0.68, 1.1);
  },

  /** Nets heaped up, floats on them, a pole to dry them on. */
  nets({ sk }, i, r) {
    const hex = pick([0x3f6a5a, 0x4a5a7a, 0x8a5a3a], r());
    for (let k = 0; k < 3; k++) {
      const [x, z, s] = [(k - 1) * i.w * 0.3, (r() - 0.5) * 0.8, 0.8 + r() * 0.4];
      sk.set(ST.RUBBLE, shade(hex, 0.9 + r() * 0.3)).turned(x, z, [[s, 0], [s * 0.8, 0.4], [s * 0.3, 0.75], [0.02, 0.8]], 8);
      for (let q = 0; q < 3; q++) box(sk, ST.PANEL, 0xe07028, x + (r() - 0.5) * 1.2, 0.55, z + (r() - 0.5) * 1.1, 0.2, 0.2, 0.26, 0);
    }
  },

  /** A mole of dumped stone, its paved top along z. */
  mole({ sk }, i, r) {
    const [a, b, h] = [i.w / 2, i.d / 2, 2.7];
    const n = Math.round(i.d / 6);
    const at = (k: number, s: number, t: number): V => {
      const q = Math.sin(k * 12.9 + s * 7.1 + t * 3.3 + i.seed % 97) * 0.7;
      return t ? [s * a * 0.42, h, -b + (k * i.d) / n] : [s * (a + 2.6 + q), -1.6, -b + (k * i.d) / n];
    };
    for (let k = 0; k < n; k++) for (const s of [-1, 1]) {
      const [p, q, u, v] = [at(k, s, 0), at(k + 1, s, 0), at(k + 1, s, 1), at(k, s, 1)];
      sk.set(ST.RUBBLE, shade(0x8e8a80, 0.84 + r() * 0.3)).poly([p, q, u], [s, 0.6, 0]);
      sk.set(ST.RUBBLE, shade(0x8e8a80, 0.84 + r() * 0.3)).poly([p, u, v], [s, 0.6, 0]);
      if (r() < 0.7) sk.set(ST.RUBBLE, shade(0x9a958a, 0.8 + r() * 0.3)).box(s * (a * 0.75 + r() * 2), 0.6 + r() * 0.6, -b + ((k + r()) * i.d) / n, 1 + r(), 1 + r() * 0.8, 1 + r(), 8);
    }
    sk.set(ST.CONC, 0xaaa698).poly([[-a * 0.42, h, -b], [a * 0.42, h, -b], [a * 0.42, h, b], [-a * 0.42, h, b]], [0, 1, 0]);
    for (const s of [-1, 1]) sk.set(ST.RUBBLE, 0x86827a).poly([[-a - 2, -1.6, s * (b + 3)], [a + 2, -1.6, s * (b + 3)], [a * 0.42, h, s * b], [-a * 0.42, h, s * b]], [0, 0.6, s]);
    sk.set(ST.CONC, 0x9c988c).box(a * 0.34, h + 0.6, 0, 0.7, 1.2, i.d, 8);
  },

  /** The light at the end of the mole. */
  light({ sk, env }, i, r) {
    const hex = pick([0xc8302a, 0x2f7a4a, 0xc8302a], r());
    const h = i.h - 4;
    sk.set(ST.CONC, 0x98948a).turned(0, 0, [[3, -1], [3, 1], [2.5, 1.3]], 12);
    for (let k = 0; k < 4; k++) sk.set(ST.PANEL, k % 2 ? 0xf0ece0 : hex).turned(0, 0, [[2.1 - k * 0.22, 1 + (h * k) / 4], [2.1 - (k + 1) * 0.22, 1 + (h * (k + 1)) / 4]], 12);
    sk.set(ST.STEEL, 0x2a2c2e).tube([0, h + 1, 0], [0, h + 1.25, 0], 1.8, 1.8, 12, 3);
    sk.glow = env.night ? [3.4, 3, 2] : [1.2, 1.1, 0.8];
    sk.set(ST.PANEL, 0xffeec0).tube([0, h + 1.25, 0], [0, h + 2.7, 0], 0.85, 0.85, 10);
    sk.glow = null;
    sk.set(ST.STEEL, hex).turned(0, 0, [[1.2, h + 2.7], [0.1, h + 3.8]], 10);
    rail(sk, Array.from({ length: 9 }, (_, k): V => [Math.cos(k * 0.785) * 1.7, h + 1.25, Math.sin(k * 0.785) * 1.7]), 0x2a2c2e);
  },

  buoy({ sk, env }, i, r) {
    const hex = r() < 0.5 ? 0xc83a28 : 0x2f8a4a;
    sk.set(ST.STEEL, hex).tube([0, -0.4, 0], [0, 0.6, 0], 1, 1, 10, 1);
    for (const [x, z] of [[-0.6, -0.6], [0.6, -0.6], [0, 0.7]]) sk.beam([x, 0.5, z], [0, 2.8, 0], 0.12);
    sk.glow = env.night ? (hex === 0xc83a28 ? [2.6, 0.4, 0.2] : [0.3, 2.4, 0.6]) : null;
    box(sk, ST.PANEL, hex, 0, i.h - 0.4, 0, 0.5, 0.6, 0.5, 0);
    sk.glow = null;
  },
};
