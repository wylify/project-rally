// How the parts of the ships in worksHarborFreight.ts and of the winding ramp in a ferry
// look: walls between holds, hatches, the hull of an old freighter that is being cut up.
// Frames as in siteKitHarborLiner.ts: +z from a ship's stern to her bow, heights over the
// deck a thing stands on, or over the quay for pieces of the hull.

import type { Draw } from './siteInside';
import { PIC } from './siteArt';
import { box } from './siteKitHarbor';
import { KEEL, outline, stack, storey, vent } from './siteKitHarborHull';
import { shade } from './siteSkin';
import type { Skin, V } from './siteSkin';
import { ST } from './siteTiles';
import { LOW } from './worksHarborGoods';

type R = () => number;
const pick = <T>(a: readonly T[], q: number): T => a[Math.min(a.length - 1, Math.floor(q * a.length))];

/** What is left of her paint. */
export const RUST = [0x8a4a30, 0x96583a, 0x74402e, 0x8a4a30, 0x5a6a72, 0x7e5a48];
const BONE = 0x5e3a2c;

/** Beams with gaps between them, `h` under the deck, the last `flap` metres (at +z) a plate up on to it. */
function grid(sk: Skin, i: { w: number; h: number; d: number }, flap: number, hex: number): void {
  const [a, b, h] = [i.w / 2, i.d / 2, i.h];
  const e = b - flap;
  for (let z = -b + 0.3; z < e; z += 1.05) box(sk, ST.STEEL, hex, 0, -h - 0.1, z, i.w, 0.22, 0.62, 8);
  for (const x of [-a + 0.6, -1.4, 1.4, a - 0.6]) box(sk, ST.STEEL, shade(hex, 0.7), x, -h - 0.42, (e - b) / 2, 0.24, 0.46, e + b, 4);
  sk.set(ST.STEEL, 0x7a807c).poly([[-a, -h + 0.012, e], [a, -h + 0.012, e], [a, 0.012, b], [-a, 0.012, b]], [0, 1, 0]);
  for (const s of [-1, 1]) {
    sk.set(ST.STEEL, 0x4a4038).poly([[s * a, -h - 0.7, -b], [s * a, -h - 0.7, b], [s * a, 0, b], [s * a, 0, -b]], [-s, 0, 0]);
    box(sk, ST.PANEL, 0xe8c020, s * (a + 0.14), 0.03, 0, 0.26, 0.05, i.d, 8);
  }
  sk.set(ST.PANEL, 0xe8c020).poly([[-a, -h, -b], [a, -h, -b], [a, 0, -b], [-a, 0, -b]], [0, 0, 1]);
}

/** Plates in upright strips, their upper edge as the torch left it. `top(z)`: how high about there. */
function torn(sk: Skin, x: number, s: number, z0: number, z1: number, y0: number, top: (z: number) => number, r: R, rough = 0.5): void {
  const n = Math.max(1, Math.round((z1 - z0) / 2));
  let h = top(z0) + (r() - 0.5) * rough;
  for (let k = 0; k < n; k++) {
    const [p, q] = [z0 + ((z1 - z0) * k) / n, z0 + ((z1 - z0) * (k + 1)) / n];
    const g = top(q) + (r() - 0.5) * rough;
    sk.set(ST.STEEL, pick(RUST, r())).poly([[x, y0, p], [x, y0, q], [x, g, q], [x, h, p]], [s, 0, 0]);
    h = g;
  }
}

const wall = (sk: Skin, hex: number, w: number, y0: number, y1: number, d: number): void => {
  box(sk, ST.PANEL, hex, 0, (y0 + y1) / 2, 0, w, y1 - y0, d, 0);
};

export const FREIGHT_GOODS: Record<string, Draw> = {
  /** A steel wall aboard: across her or along, ribs on both faces. */
  bulkhead({ sk }, i) {
    const cut = sk.cut;
    sk.cut = 4.5;
    const cross = i.w > i.d;
    wall(sk, 0x8a6a56, i.w, 0, 1.3, i.d), wall(sk, 0xa8907a, i.w, 1.3, i.h, i.d);
    const [long, thick] = cross ? [i.w, i.d] : [i.d, i.w];
    const n = Math.max(1, Math.round(long / 2.6));
    for (let k = 0; k < n; k++) for (const s of [-1, 1]) {
      const [p, o] = [((k + 0.5) / n - 0.5) * long, s * (thick / 2 + 0.07)];
      box(sk, ST.STEEL, 0x74503e, cross ? p : o, i.h / 2, cross ? o : p, cross ? 0.18 : 0.14, i.h, cross ? 0.14 : 0.18, 12);
    }
    // (Its ends in yellow: there one goes past it.)
    if (cross) for (const s of [-1, 1]) box(sk, ST.PANEL, 0xe8c020, s * (i.w / 2 - 0.12), 1.4, 0, 0.3, 2.8, i.d + 0.06, 12);
    sk.cut = cut;
  },
  /** Over the gap in such a wall. */
  bulkgap({ sk }, i) {
    const y = Math.min(4.7, i.h - 0.4);
    wall(sk, 0xa8907a, i.w, y, i.h, i.d);
    const n = Math.round(i.w / 1.05);
    for (let k = 0; k < n; k++) box(sk, ST.PANEL, k % 2 ? 0x26282a : 0xe8c020, ((k + 0.5) / n - 0.5) * i.w, y + 0.16, 0, i.w / n, 0.34, i.d + 0.08, 0);
  },
  /** The rim of an open hatch, its covers folded up at one end. */
  coaming({ sk }, i) {
    const [a, b] = [i.w / 2, i.d / 2];
    for (const s of [-1, 1]) {
      box(sk, ST.STEEL, 0xd8d0b8, s * (a + 0.15), i.h / 2, 0, 0.3, i.h, i.d + 0.6, 8);
      box(sk, ST.STEEL, 0xd8d0b8, 0, i.h / 2, s * (b + 0.15), i.w + 0.6, i.h, 0.3, 8);
      sk.set(ST.STEEL, 0x4a3a34).poly([[s * a, -0.6, -b], [s * a, -0.6, b], [s * a, 0, b], [s * a, 0, -b]], [-s, 0, 0]);
    }
    for (let k = 0; k < 3; k++) sk.set(ST.SHEET, 0x4f6a5c).beam([0, i.h, b - 0.4 - k * 0.55], [0, i.h + 3.2, b - 0.1 - k * 0.55], i.w, 0.26);
  },
  /** A hatch cover left lying on the floor: over it with a small hop. */
  hatchlid({ sk }, i) {
    const [a, b, h, m] = [i.w / 2, i.d / 2, i.h + 0.014, 2.5];
    sk.set(ST.SHEET, 0x5a7466).poly([[-a, h, -m], [a, h, -m], [a, h, m], [-a, h, m]], [0, 1, 0]);
    for (const s of [-1, 1]) {
      sk.set(ST.STEEL, 0x8a7a5c).poly([[-a, 0.014, s * b], [a, 0.014, s * b], [a, h, s * m], [-a, h, s * m]], [0, 1, 0]);
      for (let x = -a + 0.5; x < a; x += 2) sk.set(ST.PANEL, 0xe8c020).poly([[x, h + 0.01, s * m], [x + 1, h + 0.01, s * m], [x + 1, h * 0.8 + 0.01, s * (m + (b - m) * 0.2)], [x, h * 0.8 + 0.01, s * (m + (b - m) * 0.2)]], [0, 1, 0]);
      sk.set(ST.STEEL, 0x3a4a42).poly([[s * a, 0, -b], [s * a, h, -m], [s * a, h, m], [s * a, 0, b]], [s, 0, 0]);
    }
  },
  oilspill({ sk }, i, r) {
    const n = 11;
    for (const [k, y, hex] of [[1, 0.032, 0x1c1814], [0.55, 0.04, 0x2c2830]] as const) sk.set(ST.STEEL, hex).poly(Array.from({ length: n }, (_, q): V => { const [a, e] = [(q / n) * 6.283, (0.74 + r() * 0.26) * k]; return [Math.cos(a) * i.w * 0.5 * e, y, Math.sin(a) * i.d * 0.5 * e]; }), [0, 1, 0]);
  },
  wetspill({ dec, light }, i) {
    dec.light = light;
    const q = PIC.PUDDLE;
    dec.set(0, 0xc8d8e4).poly([[-i.w / 2, 0.035, i.d / 2], [i.w / 2, 0.035, i.d / 2], [i.w / 2, 0.035, -i.d / 2], [-i.w / 2, 0.035, -i.d / 2]], [0, 1, 0], [[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[3]]]);
    dec.light = null;
  },

  /** The winding ramp of a ferry, `d` telling which way round it goes; its foot at y = 0. */
  shipwind({ sk, env }, i) {
    const [side, half] = [i.d < 1.5 ? 1 : -1, 3.9];
    const ring = i.w / 2 - 0.25 - half;
    const turns = Math.round(i.h / 5.6);
    const n = 22 * turns;
    const all = turns * 2 * Math.PI;
    const at = (q: number, o: number, y = 0): V => [side * (ring + o) * Math.cos(q), (i.h * q) / all + y, -(ring + o) * Math.sin(q)];
    const cut = sk.cut;
    sk.cut = 4.5;
    for (let k = 0; k < n; k++) {
      const [a, c] = [(k / n) * all, ((k + 1) / n) * all];
      const m = (a + c) / 2;
      const N: V = [side * Math.cos(m), 0, -Math.sin(m)];
      for (const [o0, o1] of [[-half, 0], [0, half]]) {
        const [p, q, u, w] = [at(a, o0, 0.014), at(a, o1, 0.014), at(c, o1, 0.014), at(c, o0, 0.014)];
        sk.set(ST.STEEL, 0x6a706c).poly([p, q, u], [0, 1, 0]), sk.poly([p, u, w], [0, 1, 0]);
      }
      sk.set(ST.STEEL, 0x8a9294).poly([at(a, -half, -0.4), at(a, half, -0.4), at(c, half, -0.4)], [0, -1, 0]), sk.poly([at(a, -half, -0.4), at(c, half, -0.4), at(c, -half, -0.4)], [0, -1, 0]);
      sk.set(ST.PANEL, k % 2 ? 0xe8c020 : 0x26282a).poly([at(a, half, -0.4), at(c, half, -0.4), at(c, half, 0.02), at(a, half, 0.02)], N);
      sk.set(ST.PANEL, 0xe8c020).poly([at(a, -half, -0.4), at(c, -half, -0.4), at(c, -half, 0.02), at(a, -half, 0.02)], [-N[0], 0, -N[2]]);
      // A rib to grip on, a light at bumper height.
      sk.set(ST.STEEL, 0x4e5452).poly([at(m - 0.012, -half + 0.4, 0.034), at(m - 0.012, half - 0.4, 0.034), at(m + 0.012, half - 0.4, 0.034), at(m + 0.012, -half + 0.4, 0.034)], [0, 1, 0]);
      sk.glow = env.night ? [2.6, 2.5, 2.1] : [1.7, 1.65, 1.45];
      const e = at(m, half - 0.15, 0.9);
      box(sk, ST.PANEL, 0xffe8b0, e[0], e[1], e[2], 0.3, 0.14, 0.3, 0);
      sk.glow = null;
    }
    // The drum it winds about, with its arrows.
    const D = ring - half - 0.35;
    sk.set(ST.PANEL, 0xd4d6cc).tube([0, 0, 0], [0, i.h, 0], D, D, 16, 0);
    for (let y = 0.9; y < i.h; y += 2.8) sk.set(ST.PANEL, 0xc83a28).tube([0, y, 0], [0, y + 0.5, 0], D + 0.03, D + 0.03, 16, 0);
    sk.cut = cut;
  },

  /** An open hatch across which one leaps: beams over it, the hold beneath. */
  openhatch({ sk }, i) {
    grid(sk, i, 5.4, 0x8a7a5c);
  },
  /** Where the plates of the deck are gone: its girders. */
  lostdeck({ sk }, i, r) {
    grid(sk, i, 4, BONE);
    for (const s of [-1, 1]) for (let x = -i.w / 2 + 0.5; x < i.w / 2; x += 1.1) box(sk, ST.STEEL, pick(RUST, r()), x, 0.03, s * (i.d / 2 + 0.1 + r() * 0.3), 0.9, 0.05, 0.7, 8);
  },

  /** A piece of the old hull, +x outward: `w` 2 whole, 1.5 with a hole cut into it, 1 cut down to a bulwark. */
  wreckside({ sk }, i, r) {
    const lit = sk.light;
    const [b, top] = [i.d / 2, i.h];
    const [out, inn] = [i.w / 2, i.w / 2 - 0.9];
    const low = i.w < 1.2;
    const edge = low ? () => LOW + 1.5 : () => top;
    const m = i.w < 1.7 && !low ? 4.6 : 0;
    const [h0, h1] = [LOW + 1.4, top - 1.3];
    for (const [x, s] of [[out, 1], [inn, -1]] as const) {
      sk.light = s > 0 ? null : lit;
      const y0 = s > 0 ? KEEL : LOW;
      if (s > 0) sk.set(ST.STEEL, 0x5a2e26).poly([[x + 0.02, KEEL, -b], [x + 0.02, KEEL, b], [x + 0.02, -2.4, b], [x + 0.02, -2.4, -b]], [s, 0, 0]);
      if (m) {
        torn(sk, x, s, -b, -m, y0, edge, r, 0), torn(sk, x, s, m, b, y0, edge, r, 0);
        torn(sk, x, s, -m, m, y0, () => h0, r, 0.9);
        for (let k = 0; k < 4; k++) {
          const [p, q] = [-m + (k * m) / 2, -m + ((k + 1) * m) / 2];
          sk.set(ST.STEEL, pick(RUST, r())).poly([[x, h1 - r() * 0.6, p], [x, h1 - r() * 0.6, q], [x, top, q], [x, top, p]], [s, 0, 0]);
        }
      } else torn(sk, x, s, -b, b, y0, edge, r, low ? 1 : 0);
    }
    sk.light = null;
    // Her frames: standing free where the plates are gone.
    for (let z = -b + 1; z < b; z += low ? 2.9 : 4) {
      const free = low || Math.abs(z) < m;
      const h = low ? LOW + 1.4 + r() * 3.4 : top - 0.3;
      if (free) box(sk, ST.STEEL, BONE, (out + inn) / 2, (LOW + h) / 2, z, 0.5, h - LOW, 0.2, 8);
      else box(sk, ST.STEEL, shade(RUST[2], 0.9), out + 0.05, top / 2 - 0.6, z, 0.1, top + 1, 0.16, 8);
    }
    if (m) box(sk, ST.STEEL, BONE, (out + inn) / 2, (h0 + h1) / 2, 0, 0.26, 0.24, m * 2);
    if (!low) {
      box(sk, ST.STEEL, 0x4a3a34, (out + inn) / 2, top + 0.05, 0, 1.1, 0.14, i.d, 8);
      sk.set(ST.STEEL, 0x3a2a24);
      for (const z of [-b * 0.7, b * 0.7]) sk.poly([[out + 0.03, top - 3.4, z - 0.06], [out + 0.03, top - 3.4, z + 0.1], [out + 0.03, top - 0.3, z + 0.3], [out + 0.03, top - 0.3, z - 0.3]], [1, 0, 0]);
    }
    // White marks: where the next cut goes.
    if (r() < 0.6 && !low) for (let y = 0.6; y < top - 0.6; y += 1.1) box(sk, ST.PANEL, 0xf0ece0, out + 0.03, y, b * 0.5, 0.04, 0.6, 0.1, 0);
    sk.light = lit;
  },

  /** Where her stern has been cut off: her cross section, open. */
  wreckstern({ sk }, i, r) {
    const lit = sk.light;
    sk.light = null;
    const B = i.w / 2;
    const n = 9;
    for (let k = 0; k < n; k++) {
      const [p, q] = [-B + (k * i.w) / n, -B + ((k + 1) * i.w) / n];
      // Double bottom: cells between two floors.
      sk.set(ST.STEEL, pick(RUST, r())).poly([[p, LOW - 0.72, -0.5], [q, LOW - 0.72, -0.5], [q, LOW - 0.05, -0.5], [p, LOW - 0.05, -0.5]], [0, 0, -1]);
      sk.set(ST.STEEL, 0x1c1614).poly([[p + 0.14, KEEL, -0.45], [q - 0.14, KEEL, -0.45], [q - 0.14, LOW - 0.72, -0.45], [p + 0.14, LOW - 0.72, -0.45]], [0, 0, -1]);
      box(sk, ST.STEEL, BONE, p, (KEEL + LOW - 0.7) / 2, -0.5, 0.28, LOW - 0.7 - KEEL, 0.3, 12);
    }
    for (const s of [-1, 1]) {
      box(sk, ST.STEEL, pick(RUST, r()), s * (B - 0.45), (KEEL + LOW + 4) / 2, -0.3, 0.9, LOW + 4 - KEEL, 0.5, 8);
      sk.set(ST.STEEL, BONE).beam([s * (B - 0.5), LOW + 4, -0.3], [s * (B - 3.6), LOW + 5.4, 0.8], 0.3);
      sk.set(ST.PANEL, 0xe8c020).beam([s * (B - 1.2), LOW, -0.2], [s * (B - 1.2), LOW + 1.1, -0.2], 0.12);
    }
    sk.light = lit;
  },

  /** Half of her house still stands; its other half and its roofs are gone. */
  wreckhouse({ sk, env }, i, r) {
    const [B, D] = [i.w / 2, i.d / 2];
    const H = 2.8;
    const n = 3;
    for (let k = 0; k < n; k++) {
      const [z0, z1] = [-D + 0.4 + k * 1.8, D - 0.4 - k * 3.6];
      const w = i.w - 0.6 - k * 2.6;
      storey(sk, outline(w, z0, z1, 2.4), k * H, H, { wall: [0xb8ac94, 0xa89a80, 0xb4a48a][k], night: false, stripe: k ? undefined : RUST[1], rail: k === 1, jut: 0.4 });
      // Rust run down from the windows, a door burnt open, plates off.
      for (const s of [-1, 1]) for (let z = z0 + 2; z < z1 - 3; z += 3.4) {
        const e = r();
        sk.set(ST.STEEL, e < 0.3 ? 0x1c1614 : pick(RUST, r())).poly([[s * (w / 2 + 0.06), k * H + (e < 0.3 ? 0.2 : 0.1), z], [s * (w / 2 + 0.06), k * H + (e < 0.3 ? 0.2 : 0.1), z + 1 + e], [s * (w / 2 + 0.06), k * H + 1 + e * 1.3, z + 0.8 + e], [s * (w / 2 + 0.06), k * H + 1.2 + e, z + 0.2]], [s, 0, 0]);
      }
    }
    const y = n * H;
    // Frames of the bridge that was, a funnel cut in half, a cowl.
    for (const s of [-1, 1]) for (const z of [-D + 6, 0]) sk.set(ST.STEEL, BONE).beam([s * (B - 3.4), y, z], [s * (B - 3.6), y + 2.2 + r() * 1.4, z + 0.3], 0.22);
    sk.set(ST.STEEL, BONE).beam([-(B - 3.5), y + 2.1, 0.2], [B - 3.5, y + 2.4, 0.2], 0.2);
    stack(sk, 0, y, -D + 8.4, 3.6, 4.4, 3.4, RUST[0], RUST[4]);
    vent(sk, B * 0.4, y, 2, 1.2, 0xa89a80);
    if (env.night) {
      sk.glow = [2.4, 1.9, 1];
      box(sk, ST.PANEL, 0xffe0a0, 0, H + 0.4, -D + 0.2, 1.2, 0.3, 0.2, 0);
      sk.glow = null;
    }
  },
};
