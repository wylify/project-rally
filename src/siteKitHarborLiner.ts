// How the large ships of a ferry port look (laid out by worksHarborLiner.ts):
// sides, decks, ramps, casing, upper works, each a good of its own. All pieces of
// one ship have the same seed and so the same colors. A good's +z is the way from
// the ship's low door to its high end; heights are over the quay for hull pieces,
// over their deck for the others.

import { letterRect } from './siteArt';
import type { Draw } from './siteInside';
import { box, rail } from './siteKitHarbor';
import { KEEL, RED, boat, bow, crew, outline, quarter, radar, rafts, stack, stern, storey, vent } from './siteKitHarborHull';
import type { Band, BowLook } from './siteKitHarborHull';
import { FREIGHT_GOODS, RUST } from './siteKitHarborFreight';
import { LAMPS } from './siteKitHarborShell';
import { shade } from './siteSkin';
import type { Skin, V } from './siteSkin';
import { ST } from './siteTiles';
import { AFT, CASE, KICK, LANE, LEAP, LOW, ROOFS, STERN, UNDER, profile } from './worksHarborGoods';
import { DEEP, WRECK } from './worksHarborGoods';
import { EASE } from './worksLay';

type R = () => number;
const pick = <T>(a: readonly T[], q: number): T => a[Math.min(a.length - 1, Math.floor(q * a.length))];
/** Half a door, and its height. */
const DOOR: [number, number] = [4.5, 4.9];

/** Whose ship it may be, of the letterings there are (siteArt.ts `NAMES`). */
const LINES = [6, 3, 10];

interface Look { hex: number; white: number; band: number; deck: number; wall: number; name: number; cargo: boolean; decks: number; S: number; ch: 0 | 1 | 2 }
/**
 * What ship it is, from its seed and how high its open deck lies. `ch`, its character: a ferry is
 * 0 a white cruise ferry with a sweep of color, 1 an old liner, dark up to the open deck,
 * 2 a plain working ship in one bright color; a cargo ship has its paint and its house from it.
 */
function look(r: R, top: number, seed: number): Look {
  // (By the height of her open deck: worksHarborLiner.ts, worksHarborFreight.ts.)
  const is = (h: number) => Math.abs(top - LOW - h) < 0.05;
  const wreck = is(WRECK);
  const cargo = is(6.1) || is(DEEP) || wreck;
  const [q, w, d, n] = [r(), r(), r(), r()];
  const decks = top > 10 ? 3 : 2;
  const ch = (seed % 3) as 0 | 1 | 2;
  if (wreck) return { cargo, decks, S: WRECK, ch, hex: pick(RUST.slice(0, 3), q), white: 0xa89a80, band: 0x8a7a5c, deck: 0x6a4a3c, wall: 0x7a6a5a, name: pick(LINES, n) };
  return {
    cargo, decks, S: (top - LOW) / (decks - 1), ch,
    hex: cargo ? pick([[0x26282c, 0x33465a], [0x7a2e28, 0x5a3a34], [0x2f5a4a, 0x35688a]][ch], q) : pick([[0x24508a, 0x2a6e62, 0x9a2f2a], [0x223350, 0x262a2e, 0x2a4a3c], [0xc06428, 0x2a62a0, 0xb8322c, 0x2f8a78]][ch], q),
    white: cargo ? pick([0xd8d0b8, 0xe2dccb], w) : pick([0xeae7dc, 0xe6e8ea], w),
    band: pick([0xd8a428, 0xc83a28, 0x3f8aa8], d),
    deck: cargo ? 0x7a4a3c : pick([0x5c6e64, 0x4f7a5c, 0x6a6e72], w),
    wall: pick([0x4f7a6a, 0x4a6a86, 0x8a6a42], d),
    name: pick(LINES, n),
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
/** Bands of color up a hull. */
const bands = (l: Look, top: number): Band[] => {
  const foot: Band[] = [[KEEL, -2.5, ST.STEEL, l.ch === 2 && l.cargo ? 0x3f6a50 : RED], [-2.5, -2.2, ST.PANEL, l.white]];
  if (l.cargo) return [...foot, [-2.2, top - 1.2, ST.STEEL, l.hex], [top - 1.2, top - 0.9, ST.PANEL, l.white], [top - 0.9, top, ST.STEEL, l.hex]];
  if (l.ch === 0) return [...foot, [-2.2, LOW + 0.5, ST.STEEL, l.hex], [LOW + 0.5, LOW + 0.8, ST.PANEL, l.band], [LOW + 0.8, top, ST.PANEL, l.white]];
  if (l.ch === 1) return [...foot, [-2.2, LOW + 2.6, ST.STEEL, l.hex], [LOW + 2.6, LOW + 2.95, ST.PANEL, l.band], [LOW + 2.95, top, ST.PANEL, l.white]];
  return [...foot, [-2.2, top - 0.5, ST.STEEL, l.hex], [top - 0.5, top, ST.PANEL, l.white]];
};
/** The openings to a ferry's upper closed deck: from the middle of a piece, and between which heights over that deck. */
const HOLES = [-0.32, 0, 0.32];
const [SILL, HEAD] = [1.75, 3.75];

/** Black and yellow over a door. */
const hazard = (sk: Skin, x: number, y: number, z: number, w: number, side: boolean): void => {
  const n = Math.round(w / 1.04);
  for (let k = 0; k < n; k++) {
    const o = (k - (n - 1) / 2) * (w / n);
    box(sk, ST.PANEL, k % 2 ? 0x26282a : 0xe8c020, side ? x : x + o, y, side ? z + o : z, side ? 0.08 : w / n, 0.32, side ? w / n : 0.08, 0);
  }
};

/** A piece of its side, +x outward: closed, with the way in through it, or open to the sea along its upper car deck. */
function side(sk: Skin, i: { w: number; h: number; d: number }, l: Look, how: 'shut' | 'door' | 'open'): void {
  const lit = sk.light;
  const door = how === 'door';
  const [b, top] = [i.d / 2, i.h];
  const [out, inn] = [1, 0.1];
  const [dh, dy] = [DOOR[0], LOW + DOOR[1]];
  const up = LOW + l.S * (l.decks - 2);
  const [y0_, y1_] = [up + SILL, up + HEAD];
  const half = i.d * 0.115;
  const holed = (t: number, hex: number, y0: number, y1: number, x: number, s: number) => {
    if (how === 'open') {
      along(sk, t, hex, -b, b, y0, Math.min(y1, y0_), x, s);
      along(sk, t, hex, -b, b, Math.max(y0, y1_), y1, x, s);
      const [m0, m1] = [Math.max(y0, y0_), Math.min(y1, y1_)];
      let z = -b;
      for (const h of [...HOLES.map((q) => q * i.d), Infinity]) (along(sk, t, hex, z, Math.min(b, h - half), m0, m1, x, s), (z = h + half));
      return;
    }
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
  // Belting to lie against the quay with: one strake over the water, one under the car deck.
  for (const y of door ? [-0.6] : [-0.6, LOW - 0.35]) box(sk, ST.STEEL, shade(l.hex, 0.7), out + 0.14, y, 0, 0.3, 0.42, i.d, 48);
  if (how === 'open') for (const q of HOLES) {
    const z = q * i.d;
    for (const e of [-1, 1]) across(sk, ST.STEEL, 0x8a9294, inn, out, y0_, y1_, z + e * half, -e);
    sk.set(ST.STEEL, 0x9aa29c).poly([[inn, y0_, z - half], [out, y0_, z - half], [out, y0_, z + half], [inn, y0_, z + half]], [0, 1, 0]);
    sk.set(ST.STEEL, 0x5a6266).poly([[inn, y1_, z - half], [out, y1_, z - half], [out, y1_, z + half], [inn, y1_, z + half]], [0, -1, 0]);
    // (A lip round it, and a bar across.)
    for (const y of [y0_ - 0.1, y1_ + 0.1]) box(sk, ST.STEEL, l.ch === 1 ? l.white : shade(l.hex, 0.8), out + 0.05, y, z, 0.12, 0.2, half * 2 + 0.3, 2);
    sk.set(ST.STEEL, l.white).beam([out - 0.2, y0_ + 0.55, z - half], [out - 0.2, y0_ + 0.55, z + half], 0.09);
  }
  if (!door) {
    // Scuttles; a cargo ship has its frames showing instead.
    for (let k = 0; k < l.decks - 1; k++) if (!l.cargo && (how !== 'open' || k < l.decks - 2)) {
      sk.set(ST.STEEL, 0x1c2a34);
      for (let z = -b + 2.6; z < b - 1; z += 4.8) sk.disc([out + 0.03, LOW + l.S * k + 3.1, z], [1, 0, 0], [0, 0, 1], 0.46, 8);
    }
    if (l.cargo) for (let z = -b + 2; z < b; z += 4) box(sk, ST.STEEL, shade(l.hex, 0.85), out + 0.06, 2.6, z, 0.12, 6.6, 0.16, 8);
    box(sk, ST.STEEL, 0x1c1d1f, out + 0.45, -1.2, 0, 0.6, 2.2, 1, 0);
    // Scuppers, and what has run out of them.
    const rust = l.cargo || l.ch === 2 ? 0x7a4a32 : shade(l.white, 0.78);
    for (const z of [-b * 0.55, b * 0.4]) {
      along(sk, ST.STEEL, 0x1a1c1e, z - 0.35, z + 0.35, top - 0.42, top - 0.2, out + 0.03, 1);
      sk.set(ST.STEEL, rust).poly([[out + 0.025, top - 2.4, z - 0.04], [out + 0.025, top - 2.4, z + 0.08], [out + 0.025, top - 0.42, z + 0.22], [out + 0.025, top - 0.42, z - 0.22]], [1, 0, 0]);
    }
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
    const f = k && how !== 'open' ? (t: number, hex: number, y0: number, y1: number) => along(sk, t, hex, -b, b, y0, y1, inn, -1) : (t: number, hex: number, y0: number, y1: number) => holed(t, hex, y0, y1, inn, -1);
    f(ST.PANEL, lo, y, y + 1.5);
    // (Up to the next deck: it shows where a ramp goes up through it.)
    f(l.cargo ? ST.SHEET : ST.PANEL, hi, y + 1.5, y + l.S);
    const free = (z: number) => (how === 'open' ? k < l.decks - 2 || HOLES.every((q) => Math.abs(q * i.d - z) > half + 0.2) : !door || k > 0 || Math.abs(z) > dh + 0.2);
    for (let z = -b + 1.6; z < b; z += 4.5) if (free(z)) box(sk, ST.STEEL, l.cargo ? 0x7a5a4a : 0xa8aea8, inn - 0.14, y + h / 2, z, 0.28, h, 0.24, 12);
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

/** A ramp between two decks, its low end at -z, rising as `how` says. */
function ramped({ sk, env }: Parameters<Draw>[0], i: { w: number; h: number; d: number }, how: [number, number][], sky: boolean): void {
  const [a, b] = [i.w / 2, i.d / 2];
  const n = 16;
  const y = (t: number) => profile(how, t) * i.h + 0.012;
  const cut = sk.cut;
  sk.cut = 4.5;
  const lit = sk.light;
  for (let k = 0; k < n; k++) {
    const [p, q] = [k / n, (k + 1) / n];
    const [z0, z1] = [(p * 2 - 1) * b, (q * 2 - 1) * b];
    // (It lies in the well of the deck above: by day, up from its lower third, out in the daylight.)
    sk.light = sky && !env.night && p > 0.3 ? null : lit;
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
  across(sk, ST.PANEL, 0xe8c020, -a, a, i.h - 0.75, i.h, b, 1);
  sk.cut = cut;
}

/** Lashed across what is leapt over: whoever is too slow drives on along them. */
function planks(sk: Skin, i: { w: number; d: number }): void {
  const [a, b] = [i.w / 2, i.d / 2];
  for (let z = -b + 0.35; z < b; z += 1.1) box(sk, ST.WOOD, 0xc8a878, 0, ROOFS - 0.05, z, i.w, 0.1, 0.56, 0);
  for (const x of [-a + 0.5, a - 0.5]) box(sk, ST.STEEL, 0xd87a2a, x, ROOFS + 0.015, 0, 0.16, 0.03, i.d, 8);
}

/** How long the flap out of the lift is. */
const LIFT_FLAP = 5.4;

export const LINER_GOODS: Record<string, Draw> = {
  ...FREIGHT_GOODS,
  shipside({ sk }, i, r) {
    side(sk, i, look(r, i.h, i.seed), 'shut');
  },
  shipopen({ sk }, i, r) {
    side(sk, i, look(r, i.h, i.seed), 'open');
  },
  shipname({ sk, dec, env }, i, r) {
    const l = look(r, i.h, i.seed);
    side(sk, i, l, 'shut');
    const w = Math.min(i.d - 2, 22);
    dec.light = env.night ? () => [0.7, 0.66, 0.56] : null;
    // (White on a dark hull, the hull's own color on a white one.)
    const dark = l.cargo || l.ch > 0;
    dec.set(0, dark ? 0xffffff : shade(l.hex, 1.3)).picture([1.14, dark ? i.h - 4.6 : i.h - 3.3, w / 2], [0, 0, -w], [0, w / 8, 0], [1, 0, 0], letterRect(l.name));
    dec.light = null;
  },
  shipdoor({ sk }, i, r) {
    side(sk, i, look(r, i.h, i.seed), 'door');
  },

  /** What runs along all of her: a bulwark rising aft, a sweep of color at the bow, draught marks, a gangway door. */
  shiptrim({ sk }, i, r) {
    const l = look(r, i.h, i.seed);
    const [B, b, top] = [i.w / 2, i.d / 2, i.h];
    const n = 12;
    const rise = (t: number) => 0.35 + 0.75 * Math.pow(Math.max(0, 1 - t * 3.2), 1.6) + 0.3 * Math.pow(Math.max(0, t * 3.2 - 2.2), 1.6);
    for (const s of [-1, 1]) {
      for (let k = 0; k < n; k++) {
        // (Short pieces where it rises, one long one between.)
        const f = (q: number) => (q <= 5 ? q * 0.0625 : q >= 7 ? 0.6875 + (q - 7) * 0.0625 : 0.5);
        const [p, q] = [f(k), f(k + 1)];
        const [z0, z1] = [-b + p * i.d, -b + q * i.d];
        const [h0, h1] = [top + rise(p), top + rise(q)];
        const hex = l.cargo ? l.hex : l.white;
        for (const [x, e] of [[B + 0.02, 1], [B - 0.14, -1]] as const) sk.set(ST.PANEL, hex).poly([[s * x, top, z0], [s * x, top, z1], [s * x, h1, z1], [s * x, h0, z0]], [s * e, 0, 0]);
        sk.set(ST.STEEL, l.cargo ? l.white : l.ch === 2 ? l.white : l.hex).poly([[s * (B - 0.18), h0, z0], [s * (B + 0.06), h0, z0], [s * (B + 0.06), h1, z1], [s * (B - 0.18), h1, z1]], [0, 1, 0]);
      }
      const flat = (z0: number, z1: number, a: [number, number], c: [number, number], hex: number, o = 0.05) => sk.set(ST.PANEL, hex).poly([[s * (B + o), a[0], z0], [s * (B + o), c[0], z1], [s * (B + o), c[1], z1], [s * (B + o), a[1], z0]], [s, 0, 0]);
      if (!l.cargo && l.ch === 0) {
        // Up from the waterline to the rail, forward: two sweeps side by side.
        const m = 7;
        const y = (t: number) => LOW + 0.5 + (top - LOW - 0.5) * t * t;
        for (const [o, w, hex] of [[0, 9, l.hex], [10.5, 2.4, l.band]] as const) for (let k = 0; k < m; k++) {
          const [p, q] = [k / m, (k + 1) / m];
          // (Slanting strips: as wide along the ship at every height.)
          const z = (t: number) => b - 30 + t * 17 + o;
          sk.set(ST.PANEL, hex).poly([[s * (B + 0.05), y(p), z(p)], [s * (B + 0.05), y(p), Math.min(b, z(p) + w)], [s * (B + 0.05), y(q), Math.min(b, z(q) + w)], [s * (B + 0.05), y(q), z(q)]], [s, 0, 0]);
        }
      }
      if (!l.cargo && l.ch === 2) for (const [o, w] of [[0, 5], [6.5, 2.2]]) sk.set(ST.PANEL, l.white).poly([[s * (B + 0.05), -2.1, b - 26 + o], [s * (B + 0.05), -2.1, b - 26 + o + w], [s * (B + 0.05), top - 0.5, b - 18 + o + w], [s * (B + 0.05), top - 0.5, b - 18 + o]], [s, 0, 0]);
      for (const z of [-b + 1.6, b - 1.4]) for (let k = 0; k < 6; k++) flat(z - 0.16, z + 0.16, [-2.1 + k * 0.62, -1.84 + k * 0.62], [-2.1 + k * 0.62, -1.84 + k * 0.62], 0xf0ece0, 0.07);
      // A plate of the pilot's door, half way.
      flat(-9.2, -7.4, [LOW + 0.2, LOW + 2.3], [LOW + 0.2, LOW + 2.3], shade(l.hex, 0.62), 0.06);
      flat(-9.6, -7, [LOW + 2.32, LOW + 2.5], [LOW + 2.32, LOW + 2.5], 0xe8c020, 0.07);
    }
  },

  /** `d`: 1 closed, 2 its door at +x, 3 at -x. */
  shipstern({ sk, dec, env }, i, r) {
    const l = look(r, i.h, i.seed);
    const [B, top] = [i.w / 2, i.h];
    const lit = sk.light;
    const X = i.d < 1.5 ? 0 : (i.d < 2.5 ? 1 : -1) * (B - LANE);
    const hole: [number, number] | null = X ? [X - DOOR[0], X + DOOR[0]] : null;
    const dy = LOW + DOOR[1];
    const [zo, zi] = [-0.5, -0.02];
    sk.light = null;
    const trim = l.cargo || l.ch === 2 ? l.white : l.hex;
    const deck: BowLook = { bands: bands(l, top), deck: l.deck, white: l.white, hex: l.hex, trim };
    let end = top;
    if (!hole) {
      end = top - 1.7;
      stern(sk, B, STERN, end, { ...deck, bands: bands(l, top).filter((q) => q[0] < end - 0.3) });
    } else {
      // Square, its quarters rounded, the counter drawn in under the car deck; the way goes in through a housing.
      const [z, c] = [zo - AFT + 0.5, 2.35];
      const [xa, xb] = [B - c, B];
      for (const [y0, y1, t, hex] of deck.bands) {
        // (Below the car deck it slopes forward.)
        const back = (y: number) => z + Math.max(0, LOW - 0.4 - y) * 0.45;
        // (Under the way in it stays low: the ramp from the quay lies over it, still climbing.)
        const cutUp = (a: number, b: number) => {
          if (b - a < 0.02) return;
          for (const [x0, x1] of [[-xa, hole[0]], [hole[1], xa]]) if (x1 - x0 > 0.02) sk.set(t, hex).poly([[x0, a, back(a)], [x1, a, back(a)], [x1, b, back(b)], [x0, b, back(b)]], [0, 0, -1]);
          for (const [m0, m1] of [[a, Math.min(b, LOW - 0.72)], [Math.max(a, dy), b]]) if (m1 - m0 > 0.02) sk.set(t, hex).poly([[hole[0], m0, back(m0)], [hole[1], m0, back(m0)], [hole[1], m1, back(m1)], [hole[0], m1, back(m1)]], [0, 0, -1]);
        };
        cutUp(y0, Math.min(y1, LOW - 0.4)), cutUp(Math.max(y0, LOW - 0.4), y1);
      }
      const rim = [quarter(sk, deck.bands, xb, z + c, xa, z, top), quarter(sk, deck.bands, -xb, z + c, -xa, z, top)];
      for (const s of [-1, 1]) for (const [y0, y1, t, hex] of deck.bands) along(sk, t, hex, z + c, 0, y0, y1, s * B, s);
      sk.set(ST.STEEL, l.deck).poly([[B, top, 0], ...rim[0], ...rim[1].slice().reverse(), [-B, top, 0]], [0, 1, 0]);
      const edge: V[] = [[B, top, 0], ...rim[0], ...rim[1].slice().reverse(), [-B, top, 0]];
      for (let k = 0; k + 1 < edge.length; k++) sk.set(ST.STEEL, trim).beam([edge[k][0], top + 0.1, edge[k][2]], [edge[k + 1][0], top + 0.1, edge[k + 1][2]], 0.3);
      rail(sk, edge.map((p): V => [p[0] * 0.985, p[1], p[2] + 0.2]), l.white);
      for (const [x, s] of [[hole[0], 1], [hole[1], -1]] as const) along(sk, ST.STEEL, 0x8a9294, z, zi, LOW - 1.5, dy, x, s);
      sk.set(ST.STEEL, 0x8a9294).poly([[hole[0], dy, z], [hole[1], dy, z], [hole[1], dy, zi], [hole[0], dy, zi]], [0, -1, 0]);
      for (const x of hole) box(sk, ST.STEEL, shade(l.hex, 0.7), x + Math.sign(x - X) * 0.3, (LOW + dy) / 2 - 0.2, z - 0.15, 0.6, dy - LOW + 0.9, 0.5, 0);
      hazard(sk, X, dy + 0.25, z - 0.4, DOOR[0] * 2 + 1.2, false);
      sk.set(ST.STEEL, l.hex).beam([X, dy + 0.75, z - 0.3], [X, dy + 2.4, z - 4.6], DOOR[0] * 2 + 0.3, 0.3);
      sk.set(ST.STEEL, 0xb8bcba);
      for (const s of [-1, 1]) sk.beam([X + s * 4.2, dy + 1.5, z - 0.1], [X + s * 4.2, dy + 2.4, z - 4.1], 0.18);
      // Her other ramp, shut: ribs, hinges, the ropes it hangs on. Between them mooring ports.
      const o = -X;
      box(sk, ST.STEEL, shade(l.hex, 0.82), o, LOW + 2.1, z - 0.16, 8.6, 4.4, 0.32, 0);
      for (let k = -2; k <= 2; k++) box(sk, ST.STEEL, shade(l.hex, 0.62), o + k * 1.9, LOW + 2.1, z - 0.4, 0.22, 4.4, 0.2, 0);
      for (const s of [-1, 1]) sk.set(ST.STEEL, 0xb8bcba).beam([o + s * 3.9, LOW + 0.3, z - 0.42], [o + s * 3.9, dy + 0.4, z - 0.1], 0.16);
      for (const y of [LOW + 0.9, LOW + 3.1]) {
        across(sk, ST.STEEL, 0x14181a, -1.1, 1.1, y, y + 0.9, z - 0.03, -1);
        box(sk, ST.STEEL, l.white, 0, y - 0.08, z - 0.12, 2.5, 0.16, 0.24, 0);
      }
    }
    dec.light = env.night ? () => [0.7, 0.66, 0.56] : null;
    if (l.decks === 3 || !hole) {
      const y = hole ? top - 2.9 : LOW + 1.2;
      dec.set(0, l.cargo || l.ch > 0 ? 0xffffff : shade(l.hex, 1.3)).picture([6.4, y, hole ? zo - AFT + 0.42 : -STERN - 0.16], [-12.8, 0, 0], [0, 1.6, 0], [0, 0, -1], letterRect(l.name));
    }
    dec.light = null;
    // The deck ends over it, and the flag.
    if (end < top) across(sk, ST.PANEL, l.white, -B, B, end - 1, top, zo + 0.5, -1);
    sk.set(ST.PANEL, l.white).box(0, top + 0.06, (zo + zi) / 2, i.w, 0.16, zi - zo + 0.1, 8);
    const zf = -(hole ? AFT : STERN) + 0.7;
    sk.set(ST.STEEL, l.white).beam([0, end, zf], [0, end + 4.6, zf - 1.3], 0.14);
    for (const n of [-1, 1]) sk.set(ST.PANEL, l.band).poly([[0, end + 3.2, zf - 0.9], [0, end + 4.5, zf - 1.3], [0, end + 4.2, zf - 3.3], [0, end + 2.9, zf - 2.9]], [n, 0, 0]);
    sk.light = lit;
    endIn(sk, l, B, zi, 1, hole);
    sk.light = null;
  },

  /** `d`: how far it reaches out in front of the decks. */
  shipbow({ sk }, i, r) {
    const l = look(r, i.h, i.seed);
    const [B, top] = [i.w / 2, i.h];
    endIn(sk, l, B, 0.02, -1, null);
    sk.light = null;
    const fore = top - 1.9;
    const list = bands(l, top).filter((q) => q[0] < fore - 0.4);
    bow(sk, B, i.d, fore, 2.4, { bands: list, deck: l.deck, white: l.white, hex: l.hex, trim: l.cargo || l.ch === 2 ? l.white : l.hex });
    across(sk, ST.PANEL, l.white, -B, B, fore - 1, top + 0.1, 0.1, 1);
    // (Way in from the decks: two doors in that wall.)
    for (const x of [-B * 0.72, 0]) across(sk, ST.STEEL, l.band, x - 0.5, x + 0.5, fore - 0.95, fore + 1, 0.14, 1);
    crew(sk, -2.4, fore - 1, i.d * 0.3, 2, r);
  },

  shipdeck({ sk }, i) {
    sheet(sk, i, 0x5e6a62, 0xd8d4b8);
  },
  shiptop({ sk, env }, i, r) {
    if (env.night) lampsOver(sk, i);
    sheet(sk, i, look(r, LOW + 11.2, i.seed).deck, 0xe2ded0);
  },
  holddeck({ sk }, i) {
    sheet(sk, i, 0x6e5648, 0xa8946a);
  },
  cargotop({ sk, env }, i) {
    if (env.night) lampsOver(sk, i);
    sheet(sk, i, 0x7a4a3c, 0xd8c890);
  },

  /** The underside of a deck: beams, pipes, lamps; and its edges, where a ramp comes up beside it. */
  shiphead({ sk, env }, i) {
    const cargo = i.h > 5.9;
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

  /** A ramp between two decks, its low end at -z; the last kind ends in a lip over the upper one. */
  shipramp(q, i) {
    ramped(q, i, EASE, false);
  },
  /** The one to the open deck. */
  shiprise(q, i) {
    ramped(q, i, EASE, true);
  },
  shipleap(q, i) {
    ramped(q, i, LEAP, true);
  },

  /** A steel ramp to take off from, set up on the deck: its lip at +z. */
  kicker({ sk, env }, i) {
    const [a, b] = [i.w / 2, i.d / 2];
    const at = (t: number): [number, number] => [profile(KICK, t) * i.h + 0.014, (t * 2 - 1) * b];
    const cuts = [0, 0.15, 0.3, 0.44, 0.58, 0.72, 0.86, 1];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const [[y0, z0], [y1, z1]] = [at(cuts[k]), at(cuts[k + 1])];
      sk.set(ST.STEEL, k % 2 ? 0xb89a6a : 0xa88a5c).poly([[-a, y0, z0], [a, y0, z0], [a, y1, z1], [-a, y1, z1]], [0, 1, 0]);
      for (const s of [-1, 1]) sk.set(ST.PANEL, k % 2 ? 0x26282a : 0xe8c020).poly([[s * a, 0, z0], [s * a, 0, z1], [s * a, y1, z1], [s * a, y0, z0]], [s, 0, 0]);
    }
    // Arrows up it, the lip in red and white, struts beneath.
    for (const t of [0.34, 0.56, 0.78]) for (const s of [-1, 1]) {
      const p = (x: number, u: number): V => [x, at(u)[0] + 0.02, at(u)[1]];
      sk.set(ST.PANEL, 0xf0ece0).poly([p(s * 1.7, t), p(s * 1.7, t + 0.07), p(0, t + 0.17), p(0, t + 0.1)], [0, 1, 0]);
    }
    const n = Math.round(i.w / 0.9);
    for (let k = 0; k < n; k++) {
      const x = -a + ((k + 0.5) * i.w) / n;
      sk.set(ST.PANEL, k % 2 ? 0xf0ece0 : 0xd03028).box(x, i.h - 0.12, b - 0.02, i.w / n, 0.26, 0.1, 0);
    }
    sk.set(ST.STEEL, 0x3a4044);
    for (let k = 0; k <= 3; k++) sk.beam([-a + 0.2 + (k * (i.w - 0.4)) / 3, 0, b - 0.12], [-a + 0.2 + (k * (i.w - 0.4)) / 3, i.h - 0.2, b - 0.12], 0.16);
    sk.glow = env.night ? [2.6, 1.9, 0.7] : null;
    for (const s of [-1, 1]) box(sk, ST.PANEL, 0xffd060, s * (a - 0.12), i.h + 0.12, b - 0.25, 0.2, 0.22, 0.2, 0);
    sk.glow = null;
  },

  /** What the way leaps over: cars broadside on, wheel to wheel, planks lashed across their roofs; or crates and pipes. */
  overcars({ sk }, i, r) {
    const n = Math.max(1, Math.round(i.d / 2.2));
    for (let k = 0; k < n; k++) for (const s of [-1, 1]) {
      const [x, z, w] = [s * i.w * 0.25, ((k + 0.5) / n - 0.5) * i.d, i.w * 0.44];
      const hex = pick([0xb8322c, 0x2a5a9a, 0xe0ddd0, 0x3a3f44, 0xd8a428, 0x4f7a5c, 0x8a9498], r());
      const e = r() < 0.5 ? 1 : -1;
      box(sk, ST.PANEL, hex, x, 0.6, z, w, 0.56, 1.76, 0);
      box(sk, ST.STEEL, 0x18222a, x - e * w * 0.06, 1.1, z, w * 0.56, 0.5, 1.6, 8);
      box(sk, ST.PANEL, hex, x - e * w * 0.06, 1.38, z, w * 0.5, 0.08, 1.6, 0);
      for (const q of [-0.32, 0.32]) sk.set(ST.STEEL, 0x1c1d1f).tube([x + q * w, 0.31, z - 0.92], [x + q * w, 0.31, z + 0.92], 0.31, 0.31, 7, 3);
    }
    planks(sk, i);
  },
  overcargo({ sk }, i, r) {
    const n = Math.max(1, Math.round(i.d / 2.2));
    const pipes = r() < 0.5;
    for (let k = 0; k < n; k++) {
      const z = ((k + 0.5) / n - 0.5) * i.d;
      if (pipes && k % 2) for (const y of [0.36, 1.06]) for (const q of [-0.68, 0, 0.68]) sk.set(ST.STEEL, 0x8a5a3c).tube([-i.w * 0.47, y, z + q], [i.w * 0.47, y, z + q], 0.34, 0.34, 7, 3);
      else for (const q of [-0.34, 0, 0.34]) box(sk, ST.WOOD, pick([0xb08a58, 0x9a7a50, 0xc09a68], r()), q * i.w, 0.7, z, i.w * 0.31, 1.4, 1.8);
    }
    planks(sk, i);
  },
  offramp({ sk }, i) {
    const [a, b] = [i.w / 2, i.d / 2];
    sk.set(ST.STEEL, 0x6a706c).poly([[-a, i.h + 0.012, -b], [a, i.h + 0.012, -b], [a, 0.02, b], [-a, 0.02, b]], [0, 1, 0]);
    for (const s of [-1, 1]) sk.set(ST.PANEL, 0xe8c020).poly([[s * a, 0, -b], [s * a, i.h, -b], [s * a, 0.02, b]], [s, 0, 0]);
    for (let k = 1; k < 7; k++) sk.set(ST.STEEL, 0x4e5452).poly([[-a + 0.4, i.h * (1 - k / 7) + 0.03, -b + (k * i.d) / 7 - 0.1], [a - 0.4, i.h * (1 - k / 7) + 0.03, -b + (k * i.d) / 7 - 0.1], [a - 0.4, i.h * (1 - k / 7) + 0.01, -b + (k * i.d) / 7 + 0.1], [-a + 0.4, i.h * (1 - k / 7) + 0.01, -b + (k * i.d) / 7 + 0.1]], [0, 1, 0]);
  },

  /** The cargo lift, stopped a little below the deck (its foot): `h` deep, the way out up a flap at +z. */
  liftwell({ sk, env }, i) {
    const [a, b, h] = [i.w / 2, i.d / 2, i.h];
    const e = b - LIFT_FLAP;
    sk.set(ST.STEEL, 0x4a5054).poly([[-a, -h + 0.012, -b], [a, -h + 0.012, -b], [a, -h + 0.012, e], [-a, -h + 0.012, e]], [0, 1, 0]);
    sk.set(ST.STEEL, 0x7a807c).poly([[-a, -h + 0.012, e], [a, -h + 0.012, e], [a, 0.012, b], [-a, 0.012, b]], [0, 1, 0]);
    for (const s of [-1, 1]) {
      along(sk, ST.STEEL, 0x5e666a, -b, b, -h - 0.5, 0, s * a, -s);
      box(sk, ST.PANEL, 0xe8c020, s * (a + 0.16), 0.022, 0, 0.32, 0.04, i.d + 0.6, 8);
      // Its guides stand up out of the deck.
      for (const z of [-b - 0.2, b + 0.2]) {
        box(sk, ST.STEEL, 0xe8c020, s * (a + 0.35), 1.6, z, 0.3, 3.2, 0.3);
        sk.glow = env.night ? [2.6, 1.6, 0.4] : null;
        box(sk, ST.PANEL, 0xffb040, s * (a + 0.35), 3.3, z, 0.26, 0.24, 0.26, 0);
        sk.glow = null;
      }
    }
    across(sk, ST.PANEL, 0xe8c020, -a, a, -h, 0, -b, 1);
    // A cross on the platform; from below: a box hung under the deckhead.
    for (const s of [-1, 1]) sk.set(ST.PANEL, 0xe8c020).poly([[-s * 2.2, -h + 0.03, -b + 0.8], [-s * 2.2 + 0.3, -h + 0.03, -b + 0.8], [s * 2.2 + 0.3, -h + 0.03, e - 0.4], [s * 2.2, -h + 0.03, e - 0.4]], [0, 1, 0]);
    box(sk, ST.STEEL, 0x8a9294, 0, -h - 0.35, 0, i.w + 0.3, 0.7, i.d + 0.3, 4);
  },

  /** Nets on posts along a place to leap at. */
  safetynet({ sk }, i) {
    const n = Math.max(1, Math.round(i.d / 3.6));
    sk.set(ST.STEEL, 0xe8c020);
    for (let k = 0; k <= n; k++) sk.beam([0, 0, (k / n - 0.5) * i.d], [0, i.h, (k / n - 0.5) * i.d], 0.14);
    for (const y of [0.5, 1.1, 1.8, 2.6, 3.4, i.h]) if (y <= i.h) sk.set(ST.STEEL, y === i.h ? 0xe8c020 : 0xc8ccc0).beam([0, y, -i.d / 2], [0, y, i.d / 2], y === i.h ? 0.12 : 0.05);
    for (let k = 0; k < n * 2; k++) sk.set(ST.STEEL, 0xc8ccc0).beam([0, 0.2, ((k + 0.5) / n / 2 - 0.5) * i.d], [0, i.h, ((k + 0.5) / n / 2 - 0.5) * i.d], 0.05);
  },

  /** Some of her crew. */
  shipcrew({ sk }, i, r) {
    crew(sk, 0, 0, 0, Math.max(1, Math.round(i.d / 1.2)), r);
  },

  /** Between the lanes of a ferry: stairs, engines, stores behind steel. */
  casing({ sk, env }, i, r) {
    const l = look(r, 7.05, i.seed);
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

  /** In place of a stretch of casing: a lounge behind glass, people at the tables. */
  lounge({ sk, env }, i, r) {
    const l = look(r, 7.05, i.seed);
    const [a, b, h] = [i.w / 2, i.d / 2, i.h];
    const cut = sk.cut;
    sk.cut = 4.5;
    for (const s of [-1, 1]) {
      along(sk, ST.PANEL, l.wall, -b, b, 0, 0.8, s * a, s);
      along(sk, ST.PANEL, 0xd4d6cc, -b, b, 2.7, h, s * a, s);
      across(sk, ST.PANEL, 0xe8c020, -a, a, 0.4, 1.6, s * b, s);
      across(sk, ST.PANEL, 0x26282a, -a, a, 0, 0.4, s * b, s);
      across(sk, ST.PANEL, 0xd4d6cc, -a, a, 1.6, h, s * b, s);
      const n = Math.max(1, Math.round(i.d / 5));
      for (let k = 0; k < n; k++) {
        const [z0, z1] = [-b + (k * i.d) / n, -b + ((k + 1) * i.d) / n];
        sk.glow = env.night ? [1.5, 1.15, 0.66] : [1.05, 0.9, 0.64];
        along(sk, ST.PANEL, k % 3 === 1 ? 0xffd8a0 : 0xffeccc, z0 + 0.12, z1 - 0.12, 0.8, 2.7, s * (a - 0.06), s);
        // Lamps over the tables, and who sits at them, against the light.
        sk.glow = [2.2, 1.7, 1];
        for (const q of [0.3, 0.7]) box(sk, ST.PANEL, 0xffe8b0, s * (a - 0.02), 2.35, z0 + (z1 - z0) * q, 0.05, 0.2, 0.7, 0);
        sk.glow = [0.16, 0.12, 0.1];
        for (const q of [0.22, 0.4, 0.62, 0.82]) if (r() < 0.65) {
          const z = z0 + (z1 - z0) * q;
          along(sk, ST.PANEL, 0x8a7060, z - 0.24, z + 0.24, 0.8, 1.5, s * (a - 0.03), s);
          along(sk, ST.PANEL, 0x8a7060, z - 0.12, z + 0.12, 1.5, 1.8, s * (a - 0.03), s);
        }
        along(sk, ST.PANEL, 0x8a7060, z0 + 0.6, z1 - 0.6, 0.8, 1.02, s * (a - 0.035), s);
        sk.glow = null;
        box(sk, ST.STEEL, l.white, s * a, 1.75, z0, 0.16, 1.95, 0.24, 0);
      }
      box(sk, ST.STEEL, l.band, s * (a + 0.04), 2.78, 0, 0.12, 0.2, i.d, 0);
    }
    sk.cut = cut;
  },

  /** Cabins and bridge on legs, the way through beneath them. */
  shiptower({ sk, env }, i, r) {
    const cargo = i.h > 11;
    const l = look(r, cargo ? LOW + 6.1 : 7.05, i.seed);
    const [B, D] = [i.w / 2, i.d / 2];
    const night = env.night;
    // (Lit from beneath the cabins at night.)
    if (night) sk.light = () => [0.62, 0.56, 0.42];
    for (const s of [-1, 1]) {
      box(sk, ST.PANEL, l.white, s * (B - 0.5), UNDER / 2, 0, 1, UNDER, i.d, 12);
      box(sk, ST.STEEL, l.hex, s * (B - 0.5), 0.7, 0, 1.04, 0.5, i.d + 0.04, 12);
      sk.set(ST.STEEL, night ? 0xffe0a0 : 0x1c2a34);
      if (night) sk.glow = [0.95, 0.8, 0.5];
      for (let z = -D + 2.5; z < D - 1.5; z += 4) for (const f of [-1, 1]) sk.disc([s * (B - 0.5) + f * 0.54, 3.2, z], [f, 0, 0], [0, 0, 1], 0.5, 8);
      sk.glow = null;
    }
    box(sk, ST.PANEL, l.white, 0, UNDER / 2, 0, CASE * 2, UNDER, i.d, 12);
    // Behind glass on the way through: the shop, the stairs.
    for (const s of [-1, 1]) for (let z = -D + 2.4; z < D - 1.6; z += 4.4) {
      sk.glow = night ? [1.5, 1.15, 0.66] : [1, 0.88, 0.66];
      along(sk, ST.PANEL, 0xffeccc, z - 1.5, z + 1.5, 0.9, 2.8, s * (CASE + 0.03), s);
      sk.glow = null;
      for (const q of [-1.5, 0, 1.5]) box(sk, ST.STEEL, l.hex, s * (CASE + 0.06), 1.85, z + q, 0.1, 2, 0.14, 0);
    }
    for (const s of [-1, 1]) hazard(sk, 0, UNDER - 0.2, s * (D + 0.06), B * 2 - 2, false);
    // (Lights beneath.)
    sk.set(ST.PANEL, 0xb8beb8).poly([[-B, UNDER - 0.03, -D], [B, UNDER - 0.03, -D], [B, UNDER - 0.03, D], [-B, UNDER - 0.03, D]], [0, -1, 0]);
    sk.light = null;
    sk.glow = lampGlow(night);
    for (const s of [-1, 1]) for (let z = -D + 3; z < D - 1; z += 6) box(sk, ST.PANEL, 0xf4f0e0, s * (B - LANE), UNDER - 0.06, z, 0.34, 0.1, 2.1, 4);
    sk.glow = null;
    // Storey by storey, each farther back than the one below, round in front.
    const H = 2.75;
    const n = Math.round(i.h / 3);
    const W = B * 2;
    let y = UNDER;
    let [z0, z1] = [-D, D];
    const terrace = cargo ? 0.5 : Math.min(3.6, (i.d - 11) / n);
    for (let k = 0; k < n; k++) {
      // (The first as wide as the ship; the boats hang beside the second.)
      const w = cargo ? W * (k ? 0.66 : 0.98) : k === 0 ? W : k === 1 ? W - 6.4 : W - 7.4;
      storey(sk, outline(w, z0, z1, cargo ? 1.2 : l.ch === 1 ? 5 : 3.6), y, H, { wall: k % 2 && !cargo ? shade(l.white, 0.97) : l.white, night, rail: !cargo || k === 0 || k === n - 1, jut: k === 0 ? 0.5 : cargo ? 0.4 : 1.1, ...(k === 0 && !cargo ? { stripe: l.hex } : {}) });
      if (!cargo && k === 0) {
        const m = Math.max(1, Math.min(4, Math.floor((z1 - z0 - 5) / 8.6)));
        for (const s of [-1, 1]) for (let q = 0; q < m; q++) boat(sk, s * (B - 1.1), y + H + 0.7, (z0 + z1) / 2 - 1 + (q - (m - 1) / 2) * 8.6, s, l.white);
      }
      if (cargo && k === 1) for (const s of [-1, 1]) boat(sk, s * (B - 1.2), y + 0.9, 0, s, l.white);
      y += H;
      z0 += terrace;
      z1 -= cargo ? 0.2 : 1.1;
      // Behind each terrace something for its deck.
      if (!cargo && terrace > 2) rafts(sk, (k % 2 ? -1 : 1) * W * 0.24, y + 0.1, z0 - terrace / 2, 1), vent(sk, (k % 2 ? 1 : -1) * W * 0.22, y + 0.1, z0 - terrace / 2, 1, l.white);
    }
    // The bridge: glass all round it, wings out over the ship's sides.
    const zb = z1 - 3.4;
    const wide = cargo ? W * 0.6 : W * 0.62;
    storey(sk, outline(wide, zb - 3.8, zb + 3.6, 2.2), y, H, { wall: l.white, night, ribbon: true, glass: [1, 2.15], rail: false, jut: 0.8 });
    for (const s of [-1, 1]) {
      const [x0, x1] = [wide / 2 - 0.4, B + 1.5];
      box(sk, ST.PANEL, l.white, s * (x0 + x1) / 2, y + 0.55, zb + 0.4, x1 - x0, 1.1, 2.4, 0);
      box(sk, ST.PANEL, l.white, s * (x1 - 1.1), y + 1.35, zb + 0.4, 2.2, 2.7, 2.7, 0);
      sk.set(ST.STEEL, night ? 0xffe0a0 : 0x1c2a34);
      if (night) sk.glow = [0.95, 0.8, 0.5];
      box(sk, ST.STEEL, sk.hex, s * (x1 - 1.1), y + 1.65, zb + 0.4, 2.26, 0.95, 2.76, 12);
      sk.glow = null;
      box(sk, ST.STEEL, l.white, s * (x1 - 1.1), y + 2.8, zb + 0.4, 2.7, 0.14, 3.2, 0);
      sk.set(ST.STEEL, shade(l.white, 0.8)).beam([s * (x1 - 1.6), y, zb + 0.4], [s * (wide / 2 + 0.2), y - 2.2, zb + 0.4], 0.3);
      // Side lights.
      sk.glow = night ? (s > 0 ? [0.2, 2.4, 0.5] : [2.6, 0.2, 0.1]) : null;
      box(sk, ST.PANEL, s > 0 ? 0x30c060 : 0xd83020, s * (x1 + 0.1), y + 0.8, zb + 1.4, 0.24, 0.4, 0.5, 0);
      sk.glow = null;
    }
    radar(sk, y + H + 0.14, zb - 0.4, 6.4, l.white, wide * 0.32);
    // Funnels: one great one, two in a row, or a slim one over either side.
    const [mark, f] = [l.cargo ? l.band : l.ch === 2 ? l.white : l.band, y - H];
    if (cargo) stack(sk, 0, f, -D + 1.4, 4, 4.6, 8.4, l.hex, mark);
    else if (l.ch === 2) for (const s of [-1, 1]) stack(sk, s * (W / 2 - 6.8), y, Math.max(z0 + 2.6, zb - 9), 2.6, 4.2, 6.6, l.hex, mark);
    else if (l.ch === 1 && i.d > 25) for (const q of [0, 1]) stack(sk, 0, y, z0 + 3.2 + q * 7.6, 4, 4.8, 7.6, l.hex, mark);
    else stack(sk, 0, y, Math.max(z0 + 3.4, zb - 9.5), 5.4, 6.6, 8, l.hex, mark);
  },

  /** Low houses down the middle of the open deck: a cafe behind glass, stairs, a round end to the bow. */
  deckhouse({ sk, env }, i, r) {
    const l = look(r, 7.05, i.seed);
    const [a, b, h] = [i.w / 2, i.d / 2, i.h];
    const cafe = i.d > 9;
    storey(sk, outline(i.w, -b, b, Math.min(2.4, b)), 0, h, { wall: l.white, stripe: l.hex, night: env.night, ...(cafe ? { ribbon: true, glass: [0.95, 2.05] } : {}), rail: cafe && h > 2.9, jut: 0.4 });
    sk.glow = lampGlow(env.night);
    if (env.night) for (const s of [-1, 1]) box(sk, ST.PANEL, 0xfff0c8, s * (a + 0.2), h - 0.35, 0, 0.3, 0.2, 1.6, 0);
    sk.glow = null;
    vent(sk, a * 0.5, h + 0.1, -b * 0.55, 1.1, l.white), vent(sk, -a * 0.5, h + 0.1, b * 0.3, 1.1, l.white);
    if (cafe) rafts(sk, 0, h + 0.1, 0, 2);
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
    const l = look(r, LOW + 6.1, i.seed);
    box(sk, ST.STEEL, l.white, 0, 0.45, 0, i.w, 0.9, i.d);
    const n = Math.max(1, Math.round(i.d / 5));
    for (let k = 0; k < n; k++) box(sk, ST.SHEET, 0x4f6a5c, 0, 1.08, ((k + 0.5) / n - 0.5) * i.d, i.w + 0.3, 0.42, i.d / n - 0.18, 0);
  },
};
