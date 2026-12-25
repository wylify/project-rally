// What stands about in the yard of a site (siteYard.ts `SiteGood`), drawn with
// the factory tiles: stockpiles, bunkers, vehicles, tanks, wagons, lamps. Each
// is drawn in its own frame, foot at 0, w along x and d along z, front +z.
// Small stores (coils, drums, crates, weeds...) are the buildings' own (siteInside.ts).

import { DRAW, HOT } from './siteInside';
import { heap } from './siteMounds';
import { INLAND_GOODS } from './siteKitInland';
import type { Draw } from './siteInside';
import { HARBOR_GOODS } from './siteKitHarbor';
import { LINER_GOODS } from './siteKitHarborLiner';
import { gantry, gasHolder, silos } from './siteLandmarks';
import { shade } from './siteSkin';
import type { Skin, V } from './siteSkin';
import { ST } from './siteTiles';

const pick = <T>(a: readonly T[], q: number): T => a[Math.min(a.length - 1, Math.floor(q * a.length))];
const box = (sk: Skin, t: number, hex: number, x: number, y: number, z: number, w: number, h: number, d: number, skip = 8) => sk.set(t, hex).box(x, y, z, w, h, d, skip);
const RUST = [0x8a5a42, 0x7a5444, 0x96664a, 0x6e5a50, 0x5f5a58];
const LORRY = [0xb8402e, 0x2f6a9a, 0xe0ddd4, 0x3f7a58, 0xd89a28, 0x4a5258];
const CARS = [0x9a2f2a, 0x2e4a72, 0xc8c8c2, 0x3a3e42, 0x5a7a62, 0xc0a052, 0x7a8a96];

/** Wheels along x = ±w/2 at the given z. */
function wheels(sk: Skin, w: number, R: number, at: number[]): void {
  for (const z of at)
    for (const sd of [-1, 1]) {
      sk.set(ST.STEEL, 0x1c1d1f);
      sk.tube([sd * (w / 2 - 0.3), R, z], [sd * w * 0.5, R, z], R, R, 9, 1);
      sk.set(ST.STEEL, 0x9a9c9c);
      sk.disc([sd * (w * 0.5 + 0.01), R, z], [sd, 0, 0], [0, 0, 1], R * 0.45, 7);
    }
}

/** A lorry's cab, its front at z = `z`. */
function cab(sk: Skin, z: number, hex: number, night: boolean): void {
  box(sk, ST.PANEL, hex, 0, 1.72, z - 0.95, 2.4, 2.2, 1.9);
  box(sk, ST.STEEL, 0x2a2c2e, 0, 0.62, z - 0.9, 2.3, 0.5, 1.9);
  sk.set(ST.STEEL, 0x18222a);
  sk.poly([[-1.05, 1.75, z + 0.01], [1.05, 1.75, z + 0.01], [1.05, 2.6, z + 0.01], [-1.05, 2.6, z + 0.01]], [0, 0, 1]);
  for (const sd of [-1, 1]) sk.poly([[sd * 1.21, 1.8, z - 1.3], [sd * 1.21, 1.8, z - 0.25], [sd * 1.21, 2.55, z - 0.35], [sd * 1.21, 2.55, z - 1.3]], [sd, 0, 0]);
  if (night) sk.glow = [0.5, 0.46, 0.4];
  for (const sd of [-0.85, 0.85]) box(sk, ST.PANEL, 0xe8e6d8, sd, 0.86, z + 0.02, 0.34, 0.24, 0.06, 0);
  sk.glow = null;
}

/** A row of slabs on timbers, some just rolled and still hot. */
function slabs(sk: Skin, w: number, h: number, d: number, r: () => number, hot: boolean): void {
  const n = Math.max(2, Math.round(h / 0.34));
  sk.set(ST.WOOD, 0x7a6248);
  for (const x of [-w * 0.34, 0, w * 0.34]) sk.box(x, 0.06, 0, 0.24, 0.14, d * 0.96);
  const t = (h - 0.12) / n;
  for (let k = 0; k < n; k++) {
    const glow = hot && k >= n - 2;
    if (glow) sk.glow = k === n - 1 ? [1.5, 0.46, 0.1] : [0.8, 0.22, 0.06];
    sk.set(glow ? ST.RUBBLE : ST.STEEL, glow ? 0xffa060 : shade(pick(RUST, r()), 0.8 + r() * 0.35));
    const [e, f] = [r() * 0.4, r() * 0.25];
    sk.box((r() - 0.5) * 0.24, 0.13 + (k + 0.45) * t, (r() - 0.5) * 0.14, w - e, t * 0.84, d - f, k ? 0 : 8);
    sk.glow = null;
  }
}

const OWN: Record<string, Draw> = {
  slabpile({ sk }, i, r) {
    slabs(sk, i.w, i.h, i.d, r, i.seed % 8 === 0);
  },
  beams({ sk }, i, r) {
    const rows = Math.round(i.h / 0.42);
    const hex = pick([0x8a4a38, 0x6e7478, 0x9a6a4a, 0x5a6a72], r());
    sk.set(ST.WOOD, 0x7a6248);
    for (const x of [-i.w * 0.36, 0, i.w * 0.36]) sk.box(x, 0.06, 0, 0.2, 0.14, i.d);
    for (let k = 0; k < rows; k++)
      for (let q = 0; q < 5 - (k > 1 ? 1 : 0); q++) {
        // An H lying on its side: two flanges and the web between.
        const [y, z, l, s] = [0.13 + k * 0.4, (q - 2 + (k > 1 ? 0.5 : 0)) * (i.d / 5.2), i.w - r() * 0.8, shade(hex, 0.85 + r() * 0.3)];
        sk.set(ST.STEEL, s);
        for (const o of [-0.15, 0.15]) sk.box((r() - 0.5) * 0.3, y + 0.18, z + o, l, 0.34, 0.05);
        sk.set(ST.STEEL, shade(s, 0.7));
        sk.box(0, y + 0.18, z, l - 0.1, 0.05, 0.28, 0);
      }
  },
  tubes({ sk }, i, r) {
    const R = i.d / 8.2;
    const hex = pick([0x8a8e90, 0x7a5444, 0x3f4648, 0xa88a4a], r());
    for (const z of [-1, 1]) box(sk, ST.WOOD, 0x7a6248, 0, 0.2, z * R * 4.05, i.w * 0.7, 0.4, 0.2);
    for (let k = 0; k < 3; k++)
      for (let q = 0; q < 4 - k; q++) {
        const [y, z] = [R + k * R * 1.74, (q - (3 - k) / 2) * R * 2.02];
        const o = r() * 0.5;
        sk.set(ST.STEEL, shade(hex, 0.85 + r() * 0.3));
        sk.tube([-i.w / 2 + o, y, z], [i.w / 2 - 0.5 + o * 0.6, y, z], R, R, 9);
        for (const sd of [-1, 1]) {
          sk.set(ST.STEEL, 0x121314);
          sk.disc([sd < 0 ? -i.w / 2 + o + 0.02 : i.w / 2 - 0.52 + o * 0.6, y, z], [sd, 0, 0], [0, 0, 1], R * 0.93, 9);
        }
      }
  },
  bunker({ sk }, i, r) {
    const [a, b] = [i.w / 2, i.d / 2];
    const old = shade(0xa09a8e, 0.85 + r() * 0.25);
    // Walls of big blocks, a course at a time.
    for (let k = 0; k < 4; k++) {
      const h = i.h / 4;
      sk.set(ST.CONC, shade(old, 0.92 + (k % 2) * 0.1));
      sk.box(0, (k + 0.5) * h, -b + 0.3, i.w, h * 0.96, 0.6, k < 3 ? 8 : 8);
      for (const sd of [-1, 1]) sk.box(sd * (a - 0.2), (k + 0.5) * h, 0.3, 0.4, h * 0.96, i.d - 0.6 - (k > 2 ? 1.6 : 0));
    }
    const what = pick([[ST.RUBBLE, 0x8a4e38], [ST.RUBBLE, 0x34343a], [ST.RUBBLE, 0xb8ae98], [ST.RUBBLE, 0x7a5a48], [ST.RUBBLE, 0x9a8a6a]] as const, r());
    const [x0, z0] = [0, -0.5];
    void x0;
    void z0;
    sk.set(what[0], what[1]);
    // Its heap leans against the back wall.
    const n = 6;
    const top = i.h * (0.55 + r() * 0.4);
    const P = (u: number, v: number): V => [(-1 + 2 * u) * (a - 0.4), Math.max(0, top * (1 - v ** 1.4) * (0.75 + 0.25 * Math.sin(u * Math.PI)) + (v > 0 && v < 1 ? (((i.seed >> Math.floor(u * 9 + v * 5)) & 3) - 1.5) * 0.08 : 0)), -b + 0.6 + v * (i.d - 1.2) * (0.8 + 0.2 * Math.sin(u * 3))];
    for (let q = 0; q < n; q++)
      for (let k = 0; k < 4; k++) {
        const p = [P(q / n, k / 4), P((q + 1) / n, k / 4), P((q + 1) / n, (k + 1) / 4), P(q / n, (k + 1) / 4)];
        sk.set(what[0], shade(what[1], 0.85 + r() * 0.3));
        sk.poly([p[0], p[1], p[2]], [0, 1, 0.5]);
        sk.poly([p[0], p[2], p[3]], [0, 1, 0.5]);
      }
  },
  loader({ sk }, i, r) {
    // A wheel loader, its bucket down, along x.
    const hex = pick([0xe0a428, 0xd88a24, 0xc8b43a], r());
    sk.set(ST.STEEL, 0x1c1d1f);
    for (const x of [-1.5, 1.3]) for (const sd of [-1, 1]) {
      sk.set(ST.STEEL, 0x1c1d1f);
      sk.tube([x, 0.78, sd * 0.72], [x, 0.78, sd * 1.3], 0.78, 0.78, 10, 1);
      sk.set(ST.STEEL, hex);
      sk.disc([x, 0.78, sd * 1.31], [0, 0, sd], [1, 0, 0], 0.36, 8);
    }
    box(sk, ST.STEEL, hex, -1.7, 1.55, 0, 2.2, 1.1, 1.7, 0);
    box(sk, ST.STEEL, shade(hex, 0.7), 0.4, 1.1, 0, 2.6, 0.7, 1.1, 0);
    box(sk, ST.STEEL, 0x26323a, -0.1, 2.35, 0, 1.3, 1.25, 1.4, 0);
    box(sk, ST.STEEL, hex, -0.1, 3.02, 0, 1.5, 0.12, 1.6, 0);
    sk.set(ST.STEEL, shade(hex, 0.85));
    for (const z of [-0.5, 0.5]) sk.beam([0.6, 1.7, z], [2.4, 0.7, z], 0.2, 0.3);
    sk.set(ST.STEEL, 0x4a4c4c);
    sk.poly([[2.3, 0.1, -1.3], [3.2, 0.08, -1.3], [3.2, 0.08, 1.3], [2.3, 0.1, 1.3]], [0, 1, 0]);
    sk.box(2.3, 0.62, 0, 0.12, 1.05, 2.6, 0);
    for (const z of [-1.3, 1.3]) for (const n of [-1, 1]) sk.poly([[2.3, 0.1, z], [3.2, 0.08, z], [2.3, 1.1, z]], [0, 0, n]);
  },
  digger({ sk }, i, r) {
    // An excavator on tracks, its arm out ahead, the bucket at the rock.
    const hex = pick([0xe0a428, 0xd88a24, 0xd8d0b8, 0xc8602c], r());
    for (const s of [-1, 1]) {
      sk.set(ST.STEEL, 0x26282a);
      const prof: [number, number][] = [[-2.3, 0.35], [-1.9, 0], [1.9, 0], [2.3, 0.35], [2.2, 0.8], [1.8, 1], [-1.8, 1], [-2.2, 0.8]];
      for (const o of [-0.32, 0.32]) sk.poly(prof.map(([z, y]): V => [s * 1.25 + o, y, z]), [Math.sign(o), 0, 0]);
      for (let q = 0; q < prof.length; q++) {
        const [a, b] = [prof[q], prof[(q + 1) % prof.length]];
        sk.poly([[s * 1.25 - 0.32, a[1], a[0]], [s * 1.25 + 0.32, a[1], a[0]], [s * 1.25 + 0.32, b[1], b[0]], [s * 1.25 - 0.32, b[1], b[0]]], [0, (a[1] + b[1]) / 2 - 0.5, (a[0] + b[0]) / 2]);
      }
    }
    box(sk, ST.STEEL, 0x3a3e40, 0, 1.1, 0, 1.9, 0.3, 1.9, 0);
    box(sk, ST.STEEL, hex, 0, 1.95, -0.9, 3, 1.4, 3, 0);
    box(sk, ST.STEEL, shade(hex, 0.7), 0, 1.8, -2.55, 2.9, 1.2, 0.5, 0);
    box(sk, ST.STEEL, 0x1e2a32, -0.95, 2.4, 1.1, 1, 1.9, 1.5, 0);
    box(sk, ST.STEEL, hex, -0.95, 3.4, 1.1, 1.1, 0.12, 1.6, 0);
    const [bend, tip] = [4.6 + r() * 1, 1.6 + r() * 2.4];
    sk.set(ST.STEEL, hex).beam([0.35, 1.8, 0.7], [0.35, bend, 3.4], 0.55, 0.75);
    sk.beam([0.35, bend, 3.3], [0.35, tip + 0.6, 6], 0.4, 0.55);
    sk.set(ST.STEEL, 0xb8bcbc).beam([0.35, 2.2, 1.6], [0.35, bend - 0.7, 2.8], 0.16);
    sk.set(ST.STEEL, 0x4a4c4c).box(0.35, tip, 6.1, 1.5, 1, 0.9, 0);
    for (let q = -2; q <= 2; q++) sk.beam([0.35 + q * 0.3, tip - 0.4, 6.4], [0.35 + q * 0.3, tip - 0.75, 6.75], 0.12);
  },
  dumper({ sk, env }, i, r) {
    // A quarry truck: great wheels, a tipping body full of stone, the cab beside its bonnet.
    const hex = pick([0xe0a428, 0xd8a83a, 0xd8d0b8, 0xc8602c], r());
    for (const z of [2.6, -2.1]) for (const s of [-1, 1]) {
      sk.set(ST.STEEL, 0x1c1d1f).tube([s * 1.2, 1.05, z], [s * 2.05, 1.05, z], 1.05, 1.05, 11, 1);
      sk.set(ST.STEEL, hex).disc([s * 2.06, 1.05, z], [s, 0, 0], [0, 0, 1], 0.5, 8);
    }
    box(sk, ST.STEEL, 0x34383a, 0, 1.35, 0.2, 1.8, 0.7, 7.4, 0);
    box(sk, ST.STEEL, hex, 0, 2, 3.5, 3.7, 1.1, 1.3, 0);
    box(sk, ST.STEEL, 0x2a2e30, 0, 1.75, 4.17, 2.2, 0.9, 0.06, 0);
    box(sk, ST.STEEL, 0x1e2a32, -1.1, 3.15, 3.1, 1.3, 1.3, 1.4, 0);
    box(sk, ST.STEEL, hex, -1.1, 3.88, 3.1, 1.5, 0.14, 1.7, 0);
    if (env.night) sk.glow = [0.5, 0.46, 0.4];
    for (const s of [-1.45, 1.45]) box(sk, ST.PANEL, 0xe8e6d8, s, 1.9, 4.18, 0.4, 0.3, 0.06, 0);
    sk.glow = null;
    // The body, its canopy over the cab.
    const full = r() < 0.7;
    sk.set(ST.STEEL, shade(hex, 0.92));
    const [f, b, top] = [2.3, -4.1, 3.5];
    for (const s of [-1, 1]) {
      sk.poly([[s * 2, 1.9, f], [s * 2, 2.6, b], [s * 2, top, b + 0.2], [s * 2, top + 0.3, f]], [s, 0, 0]);
      if (!full) sk.poly([[s * 1.85, 1.9, f], [s * 1.85, 2.6, b], [s * 1.85, top, b + 0.2], [s * 1.85, top + 0.3, f]], [-s, 0, 0]);
    }
    sk.poly([[-2, 1.9, f], [2, 1.9, f], [2, top + 0.3, f], [-2, top + 0.3, f]], [0, 0, 1]);
    sk.poly([[-2, 1.9, f], [2, 1.9, f], [2, 2.6, b], [-2, 2.6, b]], [0, full ? -1 : 1, 0]);
    sk.poly([[-2, 1.9, f], [2, 1.9, f], [2, 2.6, b], [-2, 2.6, b]], [0, -1, 0]);
    sk.poly([[-2, top + 0.35, f - 0.1], [2, top + 0.35, f - 0.1], [2, top + 0.75, f + 2], [-2, top + 0.75, f + 2]], [0, 1, 0]);
    sk.poly([[-2, top + 0.3, f - 0.1], [2, top + 0.3, f - 0.1], [2, top + 0.7, f + 2], [-2, top + 0.7, f + 2]], [0, -1, 0]);
    if (full) {
      const rock = pick([0xb0a48e, 0x9c9488, 0xa88a70], r());
      const P: V[] = [[-1.9, top, f], [1.9, top, f], [1.9, top - 0.2, b + 0.3], [-1.9, top - 0.2, b + 0.3]];
      const m: V = [r() - 0.5, top + 0.9, -0.8];
      for (let q = 0; q < 4; q++) sk.set(ST.RUBBLE, shade(rock, 0.85 + r() * 0.3)).poly([P[q], P[(q + 1) % 4], m], [0, 1, 0]);
    }
  },
  drill({ sk }, i, r) {
    // A drilling rig at the top or foot of a face, its mast up.
    const hex = pick([0xe0a428, 0xc8402c, 0x3f8a7a], r());
    for (const s of [-1, 1]) box(sk, ST.STEEL, 0x26282a, s * 1, 0.4, 0, 0.5, 0.8, 3.4, 0);
    box(sk, ST.STEEL, hex, 0, 1.4, -0.5, 2, 1.2, 2.6, 0);
    box(sk, ST.STEEL, 0x1e2a32, -0.6, 2.4, 0.2, 0.9, 1.1, 1.1, 0);
    sk.set(ST.STEEL, shade(hex, 0.85)).beam([0.5, 1.2, 0.8], [0.5, 1.6, 2], 0.3);
    sk.beam([0.5, 0.1, 2.1], [0.5, i.h + 1.5, 2.3], 0.34, 0.34);
    sk.set(ST.STEEL, 0x8a9092).beam([0.5, 0, 2.4], [0.5, i.h + 1, 2.55], 0.1);
    box(sk, ST.STEEL, 0x3a3e40, 0.5, i.h * 0.7, 2.45, 0.5, 0.8, 0.4, 0);
  },
  truck({ sk, env }, i, r) {
    const hex = pick(LORRY, r());
    const L = i.d;
    wheels(sk, 2.5, 0.5, [L / 2 - 1.4, -L / 2 + 1.4, -L / 2 + 2.6]);
    cab(sk, L / 2 - 0.05, hex, env.night);
    box(sk, ST.STEEL, 0x2a2c2e, 0, 0.85, -0.9, 0.9, 0.3, L - 2.4, 0);
    const b = pick([hex, 0xd8d6cc, 0x8a9498], r());
    box(sk, r() < 0.5 ? ST.SHEET : ST.PANEL, b, 0, 2.28, -1.15, 2.55, 2.4, L - 2.4, 0);
    box(sk, ST.STEEL, shade(b, 0.6), 0, 1.06, -1.15, 2.58, 0.14, L - 2.38, 0);
  },
  flatbed({ sk, env }, i, r) {
    const hex = pick(LORRY, r());
    const L = i.d;
    wheels(sk, 2.5, 0.5, [L / 2 - 1.4, -L / 2 + 1.4, -L / 2 + 2.6]);
    cab(sk, L / 2 - 0.05, hex, env.night);
    box(sk, ST.WOOD, 0x8a7458, 0, 1.12, -1.15, 2.5, 0.22, L - 2.4, 0);
    box(sk, ST.STEEL, shade(hex, 0.7), 0, 1.75, L / 2 - 2.4, 2.4, 1.1, 0.1, 0);
    if (r() < 0.3) return;
    if (r() < 0.5) {
      sk.set(ST.SEAM, 0x9aa4aa);
      for (const z of [-3.4, -1.6, 0.2]) {
        sk.tube([-0.8, 1.95, z], [0.8, 1.95, z], 0.72, 0.72, 11, 3);
      }
    } else for (let k = 0; k < 3; k++) box(sk, ST.STEEL, shade(pick(RUST, r()), 1), (r() - 0.5) * 0.2, 1.4 + k * 0.3, -1.2, 2.1, 0.24, L - 3.2, 0);
  },
  car({ sk, env }, i, r) {
    const hex = pick(CARS, r());
    const L = i.d;
    wheels(sk, i.w, 0.31, [L * 0.31, -L * 0.31]);
    box(sk, ST.PANEL, hex, 0, 0.6, 0, i.w, 0.58, L, 0);
    const van = r() < 0.2;
    const [z0, z1] = van ? [-L * 0.48, L * 0.2] : [-L * 0.34, L * 0.16];
    // Glass all round under a roof.
    const c = (k: number, y: number, z: number): V => [k * (y > 1 ? i.w * 0.4 : i.w * 0.48), y, z];
    sk.set(ST.STEEL, 0x18222a);
    const [lo, hi] = [0.88, van ? 1.7 : i.h];
    const [a0, a1] = [z0 + (van ? 0.1 : 0.45), z1 - 0.5];
    sk.poly([c(-1, lo, z1), c(1, lo, z1), c(1, hi, a1), c(-1, hi, a1)], [0, 0.4, 1]);
    sk.poly([c(-1, lo, z0), c(1, lo, z0), c(1, hi, a0), c(-1, hi, a0)], [0, 0.4, -1]);
    for (const sd of [-1, 1]) sk.poly([c(sd, lo, z0), c(sd, lo, z1), c(sd, hi, a1), c(sd, hi, a0)], [sd, 0.1, 0]);
    sk.set(ST.PANEL, env.snow ? 0xf2f6fa : hex);
    sk.poly([c(-1, hi, a0), c(1, hi, a0), c(1, hi, a1), c(-1, hi, a1)], [0, 1, 0]);
    for (const sd of [-0.62, 0.62]) {
      box(sk, ST.PANEL, 0xe8e6d8, sd * i.w * 0.55, 0.68, L / 2 + 0.01, 0.3, 0.16, 0.04, 0);
      box(sk, ST.PANEL, 0xa02a22, sd * i.w * 0.55, 0.7, -L / 2 - 0.01, 0.28, 0.14, 0.04, 0);
    }
  },
  farm({ sk }, i, r) {
    // Three upright tanks in a walled basin, joined by pipes.
    const [a, b] = [i.w / 2, i.d / 2];
    sk.set(ST.CONC, 0x9a968c);
    for (const sd of [-1, 1]) {
      sk.box(0, 0.45, sd * (b - 0.15), i.w, 0.9, 0.3);
      sk.box(sd * (a - 0.15), 0.45, 0, 0.3, 0.9, i.d - 0.6);
    }
    const R = 2.9;
    const hex = pick([0xc8ccc6, 0xb4ac92, 0x9ab0b4, 0xc09a68], r());
    for (let k = -1; k <= 1; k++) {
      const [x, h] = [k * 6.6, i.h * (0.72 + r() * 0.26)];
      sk.set(ST.SEAM, shade(hex, 0.92 + r() * 0.12));
      sk.turned(x, -0.6, [[R, 0], [R, h - 0.7], [R * 0.6, h - 0.15], [0.01, h]], 16);
      sk.set(ST.STEEL, 0x5a6064);
      for (const y of [h * 0.33, h * 0.66, h - 0.72]) sk.turned(x, -0.6, [[R + 0.04, y], [R + 0.04, y + 0.12]], 16);
      sk.set(ST.STEEL, 0xd8aa28);
      for (const o of [-0.22, 0.22]) sk.beam([x + o, 0.1, R - 0.5], [x + o, h - 0.4, R - 0.5], 0.05);
      for (let y = 0.5; y < h - 0.6; y += 0.6) sk.box(x, y, R - 0.5, 0.44, 0.05, 0.05, 0);
      sk.set(ST.SEAM, 0xa86a4a);
      sk.tube([x + 1.2, 0.5, R - 1.2], [x + 1.2, 0.5, b - 1], 0.18, 0.18, 7, 1);
    }
    sk.set(ST.SEAM, 0xa86a4a);
    sk.tube([-a + 1, 0.55, b - 0.9], [a - 0.1, 0.55, b - 0.9], 0.24, 0.24, 8, 3);
  },
  gantry({ sk }, i, r) {
    gantry(sk, i.w - 1.4, i.h - 3, 2, pick([0xd8a028, 0x4f8a86, 0xb0502e, 0x5a86a8], r()));
  },
  silos({ sk }, i, r) {
    const [hx, b] = [2.1, i.w];
    void b;
    sk.at(i.x, i.y, i.z, i.rot);
    const s = Math.sin(i.rot), c = Math.cos(i.rot);
    sk.at(i.x + hx * c, i.y, i.z - hx * s, i.rot);
    silos(sk, 3, 2.9, i.h - 4.4, pick([0xbab6aa, 0xb0a894, 0xa8b0ae], r()));
  },
  holder({ sk }, i, r) {
    gasHolder(sk, 0, 0, 0, i.w / 2 / 1.09, i.h, pick([0x6f8a88, 0x8a7a68, 0x8a5a48, 0x7a8894], r()), 0.45 + r() * 0.45);
  },
  power({ sk, dec }, i, r) {
    // A small switchyard: two transformers under a steel portal, behind mesh.
    void dec;
    const [a, b] = [i.w / 2, i.d / 2];
    box(sk, ST.CONC, 0x9a968c, 0, 0.05, 0, i.w, 0.2, i.d);
    for (const x of [-3.6, 3.2]) {
      box(sk, ST.STEEL, 0x6a7a74, x, 1.35, 1, 2.6, 2.1, 1.8);
      for (let k = 0; k < 6; k++) for (const sd of [-1, 1]) box(sk, ST.STEEL, 0x5a6a64, x - 1.05 + k * 0.42, 1.3, 1 + sd * 1.15, 0.1, 1.7, 0.5, 0);
      sk.set(ST.SEAM, 0x6a7a74);
      sk.tube([x - 0.9, 2.8, 0.4], [x + 0.9, 2.8, 0.4], 0.3, 0.3, 8, 3);
      sk.set(ST.STEEL, 0x7a3a2a);
      for (const o of [-0.7, 0, 0.7]) sk.tube([x + o, 2.4, 1.4], [x + o, 3.4, 1.4], 0.14, 0.08, 6, 1);
    }
    sk.set(ST.STEEL, 0x8a9094);
    for (const x of [-6, 0, 6]) sk.beam([x, 0, -2.6], [x, i.h, -2.6], 0.2);
    sk.beam([-6, i.h - 0.2, -2.6], [6, i.h - 0.2, -2.6], 0.24);
    for (const x of [-4.4, -3.6, -2.8, 2.4, 3.2, 4]) {
      sk.set(ST.STEEL, 0x7a3a2a);
      sk.tube([x, i.h - 1.1, -2.6], [x, i.h - 0.3, -2.6], 0.1, 0.1, 6);
      sk.set(ST.STEEL, 0x2a2c2e);
      sk.beam([x, i.h - 1.1, -2.6], [x, 3.4, 1.4], 0.04);
    }
    sk.set(ST.STEEL, 0x7e8488);
    for (const [p, q] of [[[-a, -b], [a, -b]], [[a, -b], [a, b]], [[a, b], [-a, b]], [[-a, b], [-a, -b]]]) {
      const n = Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 2.5);
      for (let k = 0; k < n; k++) sk.beam([p[0] + ((q[0] - p[0]) * k) / n, 0, p[1] + ((q[1] - p[1]) * k) / n], [p[0] + ((q[0] - p[0]) * k) / n, 2.1, p[1] + ((q[1] - p[1]) * k) / n], 0.08);
      for (const y of [0.3, 0.75, 1.2, 1.65, 2.1]) sk.beam([p[0], y, p[1]], [q[0], y, q[1]], 0.04);
    }
    void r;
  },
  skip({ sk }, i, r) {
    const hex = pick([0xc8a028, 0x4a6a8a, 0x7a4a34, 0x5a7a5a], r());
    const [a, b, h] = [i.w / 2, i.d / 2, i.h];
    const lo: V[] = [[-a * 0.7, 0.12, -b * 0.9], [a * 0.7, 0.12, -b * 0.9], [a * 0.7, 0.12, b * 0.9], [-a * 0.7, 0.12, b * 0.9]];
    const hi: V[] = [[-a, h * 0.82, -b], [a, h * 0.82, -b], [a, h * 0.82, b], [-a, h * 0.82, b]];
    const N: V[] = [[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]];
    sk.set(ST.STEEL, hex);
    for (let k = 0; k < 4; k++) {
      const m = (k + 1) % 4;
      sk.poly([lo[k], lo[m], hi[m], hi[k]], N[k]);
      sk.poly([lo[k], lo[m], hi[m], hi[k]], [-N[k][0], 0, -N[k][2]]);
      sk.beam(hi[k], hi[m], 0.13);
    }
    sk.set(ST.STEEL, shade(hex, 0.75));
    for (const x of [-a * 0.45, 0, a * 0.45]) for (const sd of [-1, 1]) sk.beam([x, 0.15, sd * b * 0.93], [x, h * 0.8, sd * (b + 0.02)], 0.09);
    heap(sk, i.w * 0.86, h * 0.95, i.d * 0.86, r, ST.RUBBLE, pick([0x8a6248, 0x7a746c, 0x6a5a50], r()));
  },
  sand({ sk }, i, r) {
    heap(sk, i.w, i.h, i.d, r, ST.RUBBLE, pick([0xc0a878, 0xa89c88, 0x3c3a3c, 0x9a5a40], r()));
  },
  spools({ sk }, i, r) {
    for (const [x, R] of [[-0.75, 0.75], [0.7, 0.62]]) {
      sk.set(ST.WOOD, 0xa8865c);
      for (const z of [-0.4, 0.4]) {
        sk.tube([x, R, z - 0.04], [x, R, z + 0.04], R, R, 11, 3);
      }
      sk.set(ST.STEEL, pick([0x26282a, 0x8a4a2a, 0x2f4a6a], r()));
      sk.tube([x, R, -0.36], [x, R, 0.36], R * 0.66, R * 0.66, 10);
    }
  },
  wagon({ sk }, i, r) {
    const L = i.d;
    // Four axles under a flat frame, buffers at both ends, slabs on top.
    for (const z of [-L * 0.36, -L * 0.24, L * 0.24, L * 0.36]) {
      sk.set(ST.STEEL, 0x4a4442);
      for (const sd of [-1, 1]) sk.tube([sd * 0.7, 0.52, z], [sd * 0.84, 0.52, z], 0.45, 0.45, 10, 3);
    }
    for (const z of [-L * 0.3, L * 0.3]) for (const sd of [-1, 1]) box(sk, ST.STEEL, 0x3a3634, sd * 1.02, 0.62, z, 0.2, 0.34, 2.4, 0);
    box(sk, ST.STEEL, pick([0x7a4a38, 0x4e5458, 0x6a5a48], r()), 0, 1.12, 0, i.w, 0.3, L - 0.8, 0);
    sk.set(ST.STEEL, 0x2a2826);
    for (const e of [-1, 1]) for (const x of [-0.85, 0.85]) sk.tube([x, 1.05, e * (L / 2 - 0.4)], [x, 1.05, e * (L / 2 - 0.02)], 0.17, 0.17, 7, 3);
    const hot = r() < 0.6;
    for (let k = 0; k < 4; k++) {
      sk.glow = hot && k > 1 ? [1.6, 0.5, 0.1] : null;
      box(sk, sk.glow ? ST.RUBBLE : ST.STEEL, sk.glow ? 0xffa060 : pick(RUST, r()), (r() - 0.5) * 0.2, 1.42 + k * 0.3, (r() - 0.5) * 0.4, 2.1, 0.25, L * 0.68, 0);
    }
    sk.glow = null;
    sk.set(ST.STEEL, 0x4a4442);
    for (const z of [-L * 0.3, 0, L * 0.3]) for (const sd of [-1, 1]) sk.beam([sd * 1.3, 1.2, z], [sd * 1.3, 2.5, z], 0.12);
  },
  ladlecar({ sk }, i) {
    // A torpedo ladle between two bogies, its mouth aglow.
    const L = i.d;
    for (const e of [-1, 1]) {
      for (const z of [0.42, 0.32]) {
        sk.set(ST.STEEL, 0x4a4442);
        for (const sd of [-1, 1]) sk.tube([sd * 0.7, 0.52, e * L * z], [sd * 0.84, 0.52, e * L * z], 0.45, 0.45, 10, 3);
      }
      box(sk, ST.STEEL, 0x3a3634, 0, 1.05, e * L * 0.38, 2.2, 0.4, 2.8, 0);
      box(sk, ST.STEEL, 0x55504a, 0, 1.75, e * L * 0.37, 1.7, 1.1, 0.8, 0);
      sk.set(ST.STEEL, 0x2a2826);
      for (const x of [-0.85, 0.85]) sk.tube([x, 1.05, e * (L / 2 - 0.5)], [x, 1.05, e * (L / 2 - 0.02)], 0.17, 0.17, 7, 3);
    }
    sk.set(ST.SEAM, 0x6a4a3a);
    sk.tube([0, 1.95, -L * 0.34], [0, 1.95, -L * 0.12], 0.6, 1.28, 14, 2);
    sk.tube([0, 1.95, -L * 0.12], [0, 1.95, L * 0.12], 1.28, 1.28, 14);
    sk.tube([0, 1.95, L * 0.12], [0, 1.95, L * 0.34], 1.28, 0.6, 14, 1);
    sk.set(ST.STEEL, 0x3e3430);
    sk.tube([0, 3, 0], [0, 3.45, 0], 0.74, 0.66, 10);
    sk.glow = HOT;
    sk.set(ST.RUBBLE, 0xffc878);
    sk.disc([0, 3.36, 0], [0, 1, 0], [1, 0, 0], 0.62, 10);
    sk.glow = null;
  },
  mast({ sk, env }, i) {
    sk.set(ST.CONC, 0x98948a);
    sk.box(0, 0.25, 0, 0.6, 0.6, 0.6);
    sk.set(ST.STEEL, 0x6a7276);
    sk.tube([0, 0.4, 0], [0, i.h, 0], 0.13, 0.08, 7);
    sk.beam([0, i.h - 0.1, 0], [0, i.h + 0.25, 2.4], 0.09);
    sk.beam([0, i.h - 1.2, 0], [0, i.h + 0.08, 1.2], 0.05);
    box(sk, ST.STEEL, 0x4a5054, 0, i.h + 0.28, 2.6, 0.5, 0.2, 0.9, 0);
    sk.glow = env.night ? [2.9, 2.2, 1.25] : env.dull ? [1.7, 1.45, 1.1] : null;
    sk.set(ST.PANEL, 0xffe8b8);
    sk.poly([[-0.2, i.h + 0.17, 2.2], [0.2, i.h + 0.17, 2.2], [0.2, i.h + 0.17, 3], [-0.2, i.h + 0.17, 3]], [0, -1, 0]);
    sk.glow = null;
  },
};

/** How each good is drawn. */
export const GOODS: Record<string, Draw> = { ...DRAW, ...OWN, ...HARBOR_GOODS, ...LINER_GOODS, ...INLAND_GOODS };
/** The outdoor stock of slabs, for the road side's own piles. */
export { slabs as slabStack };
