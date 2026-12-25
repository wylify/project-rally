// How the large ships of a ferry port look (laid out by worksHarborLiner.ts):
// sides, decks, ramps, casing, upper works, each a good of its own. All pieces of
// one ship have the same seed and so the same colors. A good's +z is the way from
// the ship's low door to its high end; heights are over the quay for hull pieces,
// over their deck for the others.

import { LETTERS, letterRect } from './siteArt';
import type { Draw } from './siteInside';
import { box, funnel, house, hull, rail } from './siteKitHarbor';
import { LAMPS } from './siteKitHarborShell';
import { shade } from './siteSkin';
import type { Skin, V } from './siteSkin';
import { ST } from './siteTiles';
import { CASE, LANE, LOW, UNDER } from './worksHarborGoods';
import { eased } from './worksLay';

type R = () => number;
const pick = <T>(a: readonly T[], q: number): T => a[Math.min(a.length - 1, Math.floor(q * a.length))];
const RED = 0x7a3228;
/** Where its hull ends below. */
const KEEL = -4.6;
/** Half a door, and its height. */
const DOOR: [number, number] = [4.5, 4.9];

interface Look { hex: number; white: number; band: number; deck: number; wall: number; name: number; cargo: boolean; decks: number; S: number }
/** What ship it is, from its seed and how high its open deck lies. */
function look(r: R, top = 0): Look {
  const cargo = Math.abs(top - LOW - 6.1) < 0.05;
  const [q, w, d, n] = [r(), r(), r(), r()];
  const decks = top > 10 ? 3 : 2;
  return {
    cargo, decks, S: (top - LOW) / (decks - 1),
    hex: cargo ? pick([0x26282c, 0x6e2c28, 0x2f4a3e, 0x33465a], q) : pick([0x24508a, 0x2a6e62, 0x9a2f2a, 0x2c3a4c, 0xb8602a], q),
    white: cargo ? pick([0xd8d0b8, 0xe2dccb], w) : pick([0xeae7dc, 0xe6e8ea], w),
    band: pick([0xd8a428, 0xc83a28, 0x3f8aa8], d),
    deck: 0x5c6e64,
    wall: pick([0x4f7a6a, 0x4a6a86, 0x8a6a42], d),
    name: Math.floor(n * LETTERS),
  };
}

/** A wall across z between two heights, seen from side `s`. */
const across = (sk: Skin, t: number, hex: number, x0: number, x1: number, y0: number, y1: number, z: number, s: number): void => {
  if (x1 - x0 > 0.02 && y1 - y0 > 0.02) sk.set(t, hex).poly([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, s]);
};
/** The same along z. */
const along = (sk: Skin, t: number, hex: number, z0: number, z1: number, y0: number, y1: number, x: number, s: number): void => {
  if (z1 - z0 > 0.02 && y1 - y0 > 0.02) sk.set(t, hex).poly([[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]], [s, 0, 0]);
};
/** Bands of color up a hull: [from, to, tile, color]. */
const bands = (l: Look, top: number): [number, number, number, number][] =>
  l.cargo
    ? [[KEEL, -2.3, ST.STEEL, RED], [-2.3, top - 1.2, ST.STEEL, l.hex], [top - 1.2, top - 0.9, ST.PANEL, l.white], [top - 0.9, top, ST.STEEL, l.hex]]
    : [[KEEL, -2.3, ST.STEEL, RED], [-2.3, LOW + 1.4, ST.STEEL, l.hex], [LOW + 1.4, LOW + 1.8, ST.PANEL, l.band], [LOW + 1.8, top, ST.PANEL, l.white]];

/** Black and yellow over a door. */
const hazard = (sk: Skin, x: number, y: number, z: number, w: number, side: boolean): void => {
  const n = Math.round(w / 1.04);
  for (let k = 0; k < n; k++) {
    const o = (k - (n - 1) / 2) * (w / n);
    box(sk, ST.PANEL, k % 2 ? 0x26282a : 0xe8c020, side ? x : x + o, y, side ? z + o : z, side ? 0.08 : w / n, 0.32, side ? w / n : 0.08, 0);
  }
};

/** A piece of its side, +x outward. `door`: with the way in through it. */
function side(sk: Skin, i: { w: number; h: number; d: number }, l: Look, door: boolean): void {
  const lit = sk.light;
  const [b, top] = [i.d / 2, i.h];
  const [out, inn] = [1, 0.1];
  const [dh, dy] = [DOOR[0], LOW + DOOR[1]];
  const holed = (t: number, hex: number, y0: number, y1: number, x: number, s: number) => {
    if (!door) return along(sk, t, hex, -b, b, y0, y1, x, s);
    along(sk, t, hex, -b, -dh, y0, y1, x, s);
    along(sk, t, hex, dh, b, y0, y1, x, s);
    along(sk, t, hex, -dh, dh, y0, Math.min(y1, LOW), x, s);
    along(sk, t, hex, -dh, dh, Math.max(y0, dy), y1, x, s);
  };
  sk.light = null;
  for (const [y0, y1, t, hex] of bands(l, top)) holed(t, hex, y0, y1, out, 1);
  // (The edge of the open deck, up to its rail.)
  sk.set(ST.PANEL, l.white).box((out + inn) / 2, top + 0.06, 0, out - inn + 0.1, 0.16, i.d, 8 | 48);
  if (!door) {
    // Scuttles to every deck; a cargo ship has its frames showing instead.
    for (let k = 0; k < l.decks - 1; k++) {
      sk.set(ST.STEEL, 0x1c2a34);
      if (!l.cargo) for (let z = -b + 2.6; z < b - 1; z += 4.8) sk.disc([out + 0.03, LOW + l.S * k + 3.7, z], [1, 0, 0], [0, 0, 1], 0.46, 9);
    }
    if (l.cargo) for (let z = -b + 2; z < b; z += 4) box(sk, ST.STEEL, shade(l.hex, 0.85), out + 0.06, 2.1, z, 0.12, 8.2, 0.16, 8);
    box(sk, ST.STEEL, 0x1c1d1f, out + 0.35, -1.2, 0, 0.7, 2.2, 1, 0);
  } else {
    hazard(sk, out + 0.06, dy + 0.25, 0, dh * 2, true);
    // The door itself, folded up over the way in.
    sk.set(ST.STEEL, l.hex).beam([out, dy + 0.7, 0], [out + 3.4, dy + 2.3, 0], dh * 2 + 0.3, 0.3);
    sk.set(ST.STEEL, 0xb8bcba);
    for (const z of [-dh + 0.5, dh - 0.5]) sk.beam([out + 0.05, Math.min(top - 0.3, dy + 2.6), z], [out + 3, dy + 2.2, z], 0.16);
    for (const s of [-1, 1]) across(sk, ST.STEEL, 0x8a9294, inn, out, LOW, dy, s * dh, -s);
    sk.set(ST.STEEL, 0x8a9294).poly([[inn, dy, -dh], [out, dy, -dh], [out, dy, dh], [inn, dy, dh]], [0, -1, 0]);
    sk.set(ST.STEEL, 0x5e6a62).poly([[inn, LOW, -dh], [out, LOW, -dh], [out, LOW, dh], [inn, LOW, dh]], [0, 1, 0]);
  }
  // From within, deck by deck.
  sk.light = lit;
  const cut = sk.cut;
  sk.cut = 4.5;
  for (let k = 0; k < l.decks - 1; k++) {
    const y = LOW + l.S * k;
    const h = l.S - 0.5;
    const [lo, hi] = l.cargo ? [0x6a4438, 0x9a8a78] : [shade(l.wall, k ? 1.15 : 1), 0xd4d6cc];
    const f = k ? (t: number, hex: number, y0: number, y1: number) => along(sk, t, hex, -b, b, y0, y1, inn, -1) : (t: number, hex: number, y0: number, y1: number) => holed(t, hex, y0, y1, inn, -1);
    f(ST.PANEL, lo, y, y + 1.5);
    // (Up to the next deck: it shows where a ramp goes up through it.)
    f(l.cargo ? ST.SHEET : ST.PANEL, hi, y + 1.5, y + l.S);
    for (let z = -b + 1.6; z < b; z += 4.5) if (!door || k || Math.abs(z) > dh + 0.2) box(sk, ST.STEEL, l.cargo ? 0x7a5a4a : 0xa8aea8, inn - 0.14, y + h / 2, z, 0.28, h, 0.24, 12);
  }
  sk.cut = cut;
  sk.light = null;
}

/** A closed end of its decks from within. */
function endIn(sk: Skin, l: Look, B: number, z: number, s: number, hole: [number, number] | null): void {
  const a = B - 0.9;
  for (let k = 0; k < l.decks - 1; k++) {
    const y = LOW + l.S * k;
    const h = l.S - 0.5;
    const [lo, hi] = l.cargo ? [0x6a4438, 0x9a8a78] : [shade(l.wall, k ? 1.15 : 1), 0xd4d6cc];
    for (const [x0, x1] of hole && !k ? [[-a, hole[0]], [hole[1], a]] : [[-a, a]]) {
      across(sk, ST.PANEL, lo, x0, x1, y, y + 1.5, z, s);
      across(sk, ST.PANEL, hi, x0, x1, y + 1.5, y + h, z, s);
      // Arrows round the turn.
      if (x1 - x0 > 14) for (let x = -5; x <= 5; x += 2.5) for (const e of [-1, 1]) sk.set(ST.PANEL, 0xe8c020).poly([[x - 0.5, y + 2.1 + e * 0.6, z + s * 0.03], [x + 0.1, y + 2.1 + e * 0.6, z + s * 0.03], [x + 0.6, y + 2.1, z + s * 0.03], [x, y + 2.1, z + s * 0.03]], [0, 0, s]);
    }
    if (hole && !k) across(sk, ST.PANEL, hi, hole[0], hole[1], y + DOOR[1], y + h, z, s);
  }
}

/** One sheet of deck with its lanes painted on. */
function sheet(sk: Skin, i: { w: number; d: number }, hex: number, paint: number): void {
  const [a, b] = [i.w / 2, i.d / 2];
  const cut = sk.cut;
  sk.cut = 4.5;
  const n = Math.max(1, Math.ceil(i.d / 24));
  for (let k = 0; k < n; k++) {
    const [p, q] = [-b + (i.d * k) / n, -b + (i.d * (k + 1)) / n];
    sk.set(ST.STEEL, hex).poly([[-a, 0.012, p], [a, 0.012, p], [a, 0.012, q], [-a, 0.012, q]], [0, 1, 0]);
  }
  sk.cut = cut;
  if (i.w > 9.5) for (const x of [-3.5, 3.5]) for (let z = -b + 2; z < b - 3; z += 6) sk.set(ST.PANEL, paint).poly([[x - 0.07, 0.028, z], [x + 0.07, 0.028, z], [x + 0.07, 0.028, z + 3], [x - 0.07, 0.028, z + 3]], [0, 1, 0]);
}

/** An open deck at night: lamps along it, a pool of light under each. (The yard's own pools lie under what is built.) */
function lampsOver(sk: Skin, i: { x: number; z: number; rot: number; d: number }): void {
  const [c, s] = [Math.cos(i.rot), Math.sin(i.rot)];
  const n = Math.max(1, Math.round(i.d / 15));
  sk.light = (p) => {
    const [dx, dz] = [p[0] - i.x, p[2] - i.z];
    const [x, z] = [dx * c - dz * s, dx * s + dz * c];
    const t = ((z / i.d + 0.5) * n) % 1;
    const k = 0.17 + 0.5 * Math.exp(-(x * x + (((t - 0.5) * i.d) / n) ** 2) / 36);
    return [k * 1.05, k * 0.95, k * 0.78];
  };
}

const lampGlow = (night: boolean): V => (night ? [2.6, 2.5, 2.1] : [1.7, 1.65, 1.45]);

export const LINER_GOODS: Record<string, Draw> = {
  shipside({ sk }, i, r) {
    side(sk, i, look(r, i.h), false);
  },
  shipname({ sk, dec, env }, i, r) {
    const l = look(r, i.h);
    side(sk, i, l, false);
    const w = Math.min(i.d - 2, 22);
    dec.light = env.night ? () => [0.7, 0.66, 0.56] : null;
    // (White on a dark hull, the hull's own color on a white one.)
    dec.set(0, l.cargo ? 0xffffff : shade(l.hex, 1.3)).picture([1.14, l.cargo ? 2.4 : i.h - 3.3, w / 2], [0, 0, -w], [0, w / 8, 0], [1, 0, 0], letterRect(l.name));
    dec.light = null;
  },
  shipdoor({ sk }, i, r) {
    side(sk, i, look(r, i.h), true);
  },

  /** `d`: 1 closed, 2 its door at +x, 3 at -x. */
  shipstern({ sk }, i, r) {
    const l = look(r, i.h);
    const [B, top] = [i.w / 2, i.h];
    const lit = sk.light;
    const X = i.d < 1.5 ? 0 : (i.d < 2.5 ? 1 : -1) * (B - LANE);
    const hole: [number, number] | null = X ? [X - DOOR[0], X + DOOR[0]] : null;
    const dy = LOW + DOOR[1];
    const [zo, zi] = [-0.6, -0.02];
    sk.light = null;
    for (const [y0, y1, t, hex] of bands(l, top)) {
      if (!hole) { across(sk, t, hex, -B, B, y0, y1, zo, -1); continue; }
      across(sk, t, hex, -B, hole[0], y0, y1, zo, -1);
      across(sk, t, hex, hole[1], B, y0, y1, zo, -1);
      across(sk, t, hex, hole[0], hole[1], y0, Math.min(y1, LOW - 0.04), zo, -1);
      across(sk, t, hex, hole[0], hole[1], Math.max(y0, dy), y1, zo, -1);
    }
    sk.set(ST.PANEL, l.white).box(0, top + 0.06, (zo + zi) / 2, i.w, 0.16, zi - zo + 0.1, 8);
    if (hole) {
      for (const [x, s] of [[hole[0], 1], [hole[1], -1]] as const) along(sk, ST.STEEL, 0x8a9294, zo, zi, LOW, dy, x, s);
      sk.set(ST.STEEL, 0x8a9294).poly([[hole[0], dy, zo], [hole[1], dy, zo], [hole[1], dy, zi], [hole[0], dy, zi]], [0, -1, 0]);
      hazard(sk, X, dy + 0.25, zo - 0.06, DOOR[0] * 2, false);
      sk.set(ST.STEEL, l.hex).beam([X, dy + 0.7, zo], [X, dy + 2.6, zo - 4.6], DOOR[0] * 2 + 0.3, 0.3);
      sk.set(ST.STEEL, 0xb8bcba);
      for (const s of [-1, 1]) sk.beam([X + s * 4.2, dy + 1.3, zo - 0.05], [X + s * 4.2, dy + 2.4, zo - 4], 0.18);
    }
    // Bollards and winches would be in the way: only the flag.
    sk.set(ST.STEEL, l.white).beam([0, top, zo + 0.3], [0, top + 4.6, zo - 1], 0.12);
    for (const n of [-1, 1]) sk.set(ST.PANEL, l.band).poly([[0, top + 3.2, zo - 0.6], [0, top + 4.5, zo - 1], [0, top + 4.2, zo - 3], [0, top + 2.9, zo - 2.6]], [n, 0, 0]);
    sk.light = lit;
    endIn(sk, l, B, zi, 1, hole);
    sk.light = null;
  },

  /** `d`: how far it reaches out in front of the decks. */
  shipbow({ sk }, i, r) {
    const l = look(r, i.h);
    const [B, top, out] = [i.w / 2, i.h, i.d];
    const lit = sk.light;
    sk.light = lit;
    endIn(sk, l, B, 0.02, -1, null);
    sk.light = null;
    const z = 0.6;
    const fore = top - 2.6;
    const mid = Math.min(fore - 0.4, LOW + 1.4);
    const rim = hull(sk, [
      { y: KEEL, hw: B * 0.96, z0: z, z1: out * 0.66, hex: RED },
      { y: -2.3, hw: B, z0: z, z1: out * 0.76, hex: l.hex },
      { y: mid, hw: B, z0: z, z1: out * 0.9, hex: l.cargo ? l.hex : l.white, tile: l.cargo ? ST.STEEL : ST.PANEL },
      { y: fore, hw: B, z0: z, z1: out, hex: l.hex },
    ], { run: out - z - 0.4, full: 2.3, aft: 1, deck: l.cargo ? 0x7a4a3c : l.deck });
    across(sk, ST.PANEL, l.white, -B, B, fore, top + 0.1, z, 1);
    // The stem, over the slit where its two sides meet.
    const stem: [number, number, number][] = [[KEEL, out * 0.66, RED], [-2.3, out * 0.76, l.hex], [mid, out * 0.9, l.cargo ? l.hex : l.white], [fore, out, l.hex]];
    for (let k = 0; k < 3; k++) sk.set(ST.STEEL, stem[k][2]).beam([0, stem[k][0], stem[k][1] - 0.15], [0, stem[k + 1][0], stem[k + 1][1] - 0.15], 0.5);
    rail(sk, rim.slice(1, rim.length - 1).map((p): V => [p[0] * 0.97, p[1], p[2] - 0.15]), l.white);
    for (const s of [-1, 1]) {
      // Winches.
      box(sk, ST.STEEL, 0x5a6266, s * 2.4, fore + 0.6, out * 0.45, 1.4, 1.2, 1.2, 0);
    }
    sk.set(ST.STEEL, l.white).tube([0, fore, out * 0.6], [0, fore + 7, out * 0.6], 0.22, 0.12, 6);
  },

  shipdeck({ sk }, i) {
    sheet(sk, i, 0x5e6a62, 0xd8d4b8);
  },
  shiptop({ sk, env }, i) {
    if (env.night) lampsOver(sk, i);
    sheet(sk, i, 0x5c6e64, 0xe2ded0);
  },
  holddeck({ sk }, i) {
    sheet(sk, i, 0x6e5648, 0xa8946a);
  },
  cargotop({ sk, env }, i) {
    if (env.night) lampsOver(sk, i);
    sheet(sk, i, 0x7a4a3c, 0xd8c890);
  },

  /** The underside of a deck: beams, pipes, lamps; and its edges, where a ramp comes up beside it. */
  shiphead({ sk, env }, i, r) {
    const l = look(r, LOW + i.h);
    const cargo = Math.abs(i.h - 6.1) < 0.05;
    void l;
    const [a, b, h] = [i.w / 2, i.d / 2, i.h - 0.5];
    const cut = sk.cut;
    sk.cut = 4.5;
    const n = Math.max(1, Math.ceil(i.d / 24));
    for (let k = 0; k < n; k++) {
      const [p, q] = [-b + (i.d * k) / n, -b + (i.d * (k + 1)) / n];
      sk.set(ST.PANEL, cargo ? 0x8a7a6a : 0xb8beb8).poly([[-a, h, p], [a, h, p], [a, h, q], [-a, h, q]], [0, -1, 0]);
    }
    for (const s of [-1, 1]) {
      across(sk, ST.PANEL, 0xe8c020, -a, a, h, i.h, s * b, s);
      along(sk, ST.STEEL, 0x8a9294, -b, b, h, i.h, s * a, s);
    }
    if (i.w > 9.5) {
      for (let z = -b + 1.6; z < b; z += 4.5) sk.set(ST.STEEL, cargo ? 0x7a5a4a : 0xa8aea8).box(0, h - 0.16, z, 2 * a, 0.32, 0.24, 4);
      for (const [x, c] of [[-a + 1.6, 0xc83a28], [-a + 2.1, 0x8a9294]] as const) if (i.d > 2) sk.set(ST.SEAM, c).tube([x, h - 0.45, -b + 0.1], [x, h - 0.45, b - 0.1], 0.12, 0.12, 6);
      const m = Math.max(1, Math.round(i.d / LAMPS));
      for (let k = 0; k < m; k++) {
        sk.glow = lampGlow(env.night);
        box(sk, ST.PANEL, 0xf4f0e0, 0, h - 0.4, ((k + 0.5) / m - 0.5) * i.d, 0.34, 0.1, 2.1, 4);
        sk.glow = null;
      }
    }
    sk.cut = cut;
  },

  /** A ramp between two decks, its low end at -z. */
  shipramp({ sk, env }, i) {
    const [a, b] = [i.w / 2, i.d / 2];
    const n = 16;
    const y = (t: number) => eased(t) * i.h + 0.012;
    const cut = sk.cut;
    sk.cut = 4.5;
    for (let k = 0; k < n; k++) {
      const [p, q] = [k / n, (k + 1) / n];
      const [z0, z1] = [(p * 2 - 1) * b, (q * 2 - 1) * b];
      sk.set(ST.STEEL, 0x6a706c).poly([[-a, y(p), z0], [a, y(p), z0], [a, y(q), z1], [-a, y(q), z1]], [0, 1, 0]);
      sk.set(ST.STEEL, 0x8a9294).poly([[-a, y(p) - 0.4, z0], [a, y(p) - 0.4, z0], [a, y(q) - 0.4, z1], [-a, y(q) - 0.4, z1]], [0, -1, 0]);
      // Ribs to grip on.
      for (const t of [p + 0.25 / n, p + 0.75 / n]) {
        const [u, z] = [y(t) + 0.02, (t * 2 - 1) * b];
        sk.set(ST.STEEL, 0x4e5452).poly([[-a + 0.6, u, z - 0.1], [a - 0.6, u, z - 0.1], [a - 0.6, u, z + 0.1], [-a + 0.6, u, z + 0.1]], [0, 1, 0]);
      }
      // Lights along both sides at bumper height.
      sk.glow = lampGlow(env.night);
      for (const s of [-1, 1]) box(sk, ST.PANEL, 0xffe8b0, s * (a - 0.1), y((p + q) / 2) + 0.9, (z0 + z1) / 2, 0.12, 0.12, 0.9, 0);
      sk.glow = null;
    }
    across(sk, ST.PANEL, 0xe8c020, -a, a, i.h - 0.4, i.h, b, 1);
    sk.cut = cut;
  },

  /** Between the lanes of a ferry: stairs, engines, stores behind steel. */
  casing({ sk, env }, i, r) {
    const l = look(r);
    const [a, b, h] = [i.w / 2, i.d / 2, i.h];
    const cut = sk.cut;
    sk.cut = 4.5;
    for (const s of [-1, 1]) {
      along(sk, ST.PANEL, l.wall, -b, b, 0, 1.5, s * a, s);
      along(sk, ST.PANEL, 0xd4d6cc, -b, b, 1.5, h, s * a, s);
      across(sk, ST.PANEL, 0xe8c020, -a, a, 0.4, 1.6, s * b, s);
      across(sk, ST.PANEL, 0x26282a, -a, a, 0, 0.4, s * b, s);
      across(sk, ST.PANEL, 0xd4d6cc, -a, a, 1.6, h, s * b, s);
      for (let z = -b + 5; z < b - 3; z += 10) {
        // A door with a lit window, a locker, a vent by turns.
        box(sk, ST.STEEL, l.band, s * (a + 0.03), 1.1, z, 0.1, 2.2, 1.1, 0);
        sk.glow = env.night ? [1.6, 1.3, 0.8] : [1.1, 1, 0.8];
        box(sk, ST.PANEL, 0xfff0c8, s * (a + 0.1), 2.6, z, 0.06, 0.3, 0.9, 0);
        sk.glow = null;
        if (z + 5 < b) box(sk, ST.STEEL, 0x7a8286, s * (a + 0.06), 3.4, z + 5, 0.16, 1, 1.8, 0);
      }
    }
    sk.cut = cut;
  },

  /** Cabins and bridge on legs, the way through beneath them. */
  shiptower({ sk, env }, i, r) {
    const cargo = i.d < 20 && i.h > 11;
    const l = look(r, cargo ? LOW + 6.1 : 0);
    const [B, D] = [i.w / 2, i.d / 2];
    const n = Math.round(i.h / 3);
    // (Lit from beneath the cabins at night.)
    if (env.night) sk.light = () => [0.62, 0.56, 0.42];
    for (const s of [-1, 1]) {
      box(sk, ST.PANEL, l.white, s * (B - 0.5), UNDER / 2, 0, 1, UNDER, i.d, 12);
      box(sk, ST.STEEL, l.hex, s * (B - 0.5), 0.7, 0, 1.04, 0.5, i.d + 0.04, 12);
      sk.set(ST.STEEL, env.night ? 0xffe0a0 : 0x1c2a34);
      if (env.night) sk.glow = [0.95, 0.8, 0.5];
      for (let z = -D + 2.5; z < D - 1.5; z += 4) for (const f of [-1, 1]) sk.disc([s * (B - 0.5) + f * 0.54, 3.2, z], [f, 0, 0], [0, 0, 1], 0.5, 9);
      sk.glow = null;
      // Boats on their davits.
      for (let z = -D + 5; z < D - 4; z += 9) {
        sk.set(ST.PANEL, 0xe07028).tube([s * (B + 0.5), UNDER + 2.6, z - 2.6], [s * (B + 0.5), UNDER + 2.6, z + 2.6], 0.95, 0.95, 8, 3);
        sk.set(ST.STEEL, l.white);
        for (const q of [-2, 2]) sk.beam([s * (B - 1), UNDER + 4.1, z + q], [s * (B + 0.6), UNDER + 4.2, z + q], 0.24);
      }
    }
    box(sk, ST.PANEL, l.white, 0, UNDER / 2, 0, CASE * 2, UNDER, i.d, 12);
    for (const s of [-1, 1]) hazard(sk, 0, UNDER - 0.2, s * (D + 0.06), B * 2 - 2, false);
    // (Lights beneath.)
    sk.set(ST.PANEL, 0xb8beb8).poly([[-B, UNDER - 0.03, -D], [B, UNDER - 0.03, -D], [B, UNDER - 0.03, D], [-B, UNDER - 0.03, D]], [0, -1, 0]);
    sk.light = null;
    sk.glow = lampGlow(env.night);
    for (const s of [-1, 1]) for (let z = -D + 3; z < D - 1; z += 6) box(sk, ST.PANEL, 0xf4f0e0, s * (B - LANE), UNDER - 0.06, z, 0.34, 0.1, 2.1, 4);
    sk.glow = null;
    const w = i.w - 1.6;
    house(sk, 0, UNDER, 0, w, i.d, n - 1, env.night, l.white);
    const top = UNDER + (n - 1) * 2.7;
    const zb = D - 4.5;
    house(sk, 0, top, zb, w + 0.4, 8, 1, env.night, l.white);
    const zf = Math.max(-D + 3.5, -D * 0.5);
    for (const x of cargo ? [0] : [-w * 0.3, w * 0.3]) funnel(sk, x, top, zf, 6.6, l.hex);
    sk.set(ST.STEEL, l.white).beam([0, top + 2.7, zb], [0, top + 9, zb], 0.4);
    sk.beam([-2.6, top + 6.4, zb], [2.6, top + 6.4, zb], 0.16);
    sk.set(ST.PANEL, 0x26282a).beam([-1.4, top + 7.6, zb + 0.3], [1.4, top + 7.6, zb + 0.3], 0.3);
    rail(sk, [[-w / 2, top + 0.06, zb - 4.6], [-w / 2, top + 0.06, -D + 0.6], [w / 2, top + 0.06, -D + 0.6], [w / 2, top + 0.06, zb - 4.6]], l.white);
  },

  /** Low houses down the middle of the open deck: a cafe, vents, stairs. */
  deckhouse({ sk, env }, i, r) {
    const l = look(r);
    const [a, b, h] = [i.w / 2, i.d / 2, i.h];
    box(sk, ST.PANEL, l.white, 0, h / 2, 0, i.w, h, i.d);
    box(sk, ST.STEEL, l.hex, 0, 0.35, 0, i.w + 0.06, 0.4, i.d + 0.06, 12);
    box(sk, ST.STEEL, 0x8a9294, 0, h + 0.06, 0, i.w + 0.6, 0.12, i.d + 0.6, 0);
    if (env.night) sk.glow = [1, 0.84, 0.5];
    sk.set(ST.STEEL, env.night ? 0xffe0a0 : 0x1c2a34);
    for (const s of [-1, 1]) for (let z = -b + 1.6; z < b - 1.4; z += 2.6) along(sk, ST.STEEL, sk.hex, z - 0.8, z + 0.8, 1.2, 2.1, s * (a + 0.02), s);
    sk.glow = lampGlow(env.night);
    if (env.night) for (const s of [-1, 1]) box(sk, ST.PANEL, 0xfff0c8, s * (a + 0.2), h - 0.25, 0, 0.3, 0.2, 1.6, 0);
    sk.glow = null;
    for (const s of [-1, 1]) {
      sk.set(ST.PANEL, l.white).tube([s * a * 0.5, h, s * b * 0.5], [s * a * 0.5, h + 1.2, s * b * 0.5], 0.36, 0.36, 8);
      sk.tube([s * a * 0.5, h + 1.1, s * b * 0.5 - 0.2], [s * a * 0.5, h + 1.5, s * b * 0.5 + 0.7], 0.4, 0.6, 8, 1);
    }
  },

  /** Crane of a cargo ship: a post, a cab, its jib laid along the ship. */
  shipcrane({ sk }, i) {
    const h = i.h;
    box(sk, ST.STEEL, 0xd8c890, 0, 1, 0, i.w, 2, i.d);
    sk.set(ST.STEEL, 0xd8a428).tube([0, 2, 0], [0, h * 0.62, 0], 1.25, 1.05, 10);
    box(sk, ST.PANEL, 0xd8a428, 0, h * 0.72, 0, 2.6, h * 0.2, 3, 0);
    box(sk, ST.STEEL, 0x1c2a34, 1, h * 0.72, 1.4, 1, 1.2, 0.5, 0);
    const [p, q]: [V, V] = [[0, h * 0.7, 1.4], [0, h * 0.86, 21]];
    sk.set(ST.STEEL, 0xd8a428);
    for (const s of [-1, 1]) sk.beam([s * 0.8, p[1], p[2]], [s * 0.2, q[1], q[2]], 0.26);
    for (let k = 0; k < 9; k++) {
      const f = (t: number, s: number): V => [s * (0.8 - 0.6 * t), p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      sk.beam(f(k / 9, k % 2 ? 1 : -1), f((k + 1) / 9, k % 2 ? -1 : 1), 0.13);
    }
    sk.set(ST.STEEL, 0x26282a).beam([0, h * 0.95, 0], q, 0.09);
    sk.beam([0, h * 0.8, 0], [0, h, -0.4], 0.3);
    sk.beam([0, q[1], q[2]], [0, q[1] - 6, q[2]], 0.08);
    box(sk, ST.STEEL, 0xe8c020, 0, q[1] - 6.3, q[2], 0.5, 0.7, 0.5, 0);
  },

  /** A closed hatch over a hold. */
  hatch({ sk }, i, r) {
    const l = look(r, LOW + 6.1);
    box(sk, ST.STEEL, l.white, 0, 0.45, 0, i.w, 0.9, i.d);
    const n = Math.max(1, Math.round(i.d / 5));
    for (let k = 0; k < n; k++) box(sk, ST.SHEET, 0x4f6a5c, 0, 1.08, ((k + 0.5) / n - 0.5) * i.d, i.w + 0.3, 0.42, i.d / n - 0.18, 0);
  },
};
