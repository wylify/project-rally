// Tokyo's two places to remember: the scramble crossing, and the lattice mast that
// stands on the skyline from the expressway and beside the finish. Plans are plain
// data (cityKit.ts asks for the houses, stage.ts for the crowd); the ground kept for
// them is a `site` of the route (cityRoute.ts).

import { SURF } from './atlas';
import type { CityKit, CityScreen } from './cityKit';
import type { SitePiece } from './cityOld';
import { box, type Shape } from './cityShape';
import type { CitySite } from './cityStreets';
import { stream } from './noise';
import type { GB } from './structures';

type V3 = [number, number, number];

/** Half the width of the closed street that crosses at the scramble. */
const CROSS = 7;
/** How deep the houses behind the square are (m). */
const HOUSE = 13;

/** A spot of the site in the world: `u` to the right seen from the road, `o` toward the road from its middle. */
const spot = (s: CitySite, u: number, o: number, y = 0): V3 => [s.x + s.fz * u + s.fx * o, s.y + y, s.z - s.fx * u + s.fz * o];

/** The two big houses behind a scramble's square, either side of the closed street, and the video walls on them. */
export function scrambleHouses(s: CitySite): { pts: Shape; h: number; screens: Omit<CityScreen, 'k'>[] }[] {
  const wide = (s.half - CROSS - 1) / 2;
  if (s.kind !== 'scramble' || wide < 4) return [];
  return ([-1, 1] as const).map((m) => {
    const [x, , z] = spot(s, m * (CROSS + 1 + wide), HOUSE / 2 - s.deep + 0.2);
    const tall = (s.seed >> (m > 0 ? 3 : 5)) % 2;
    const half = wide - 0.7;
    const [wx, , wz] = spot(s, m * (CROSS + 1 + wide), HOUSE - s.deep + 0.2);
    // (One tall wall of two pictures, or one over another with windows between.)
    const at = tall ? [7.2, 7.2 + half + 0.8] : [8.6];
    return {
      pts: box(x, z, s.fx, s.fz, wide, HOUSE / 2),
      h: tall ? 41 : 26,
      screens: at.map((y) => ({ x: wx, z: wz, nx: s.fx, nz: s.fz, half, y0: s.y + y, y1: s.y + y + half })),
    };
  });
}

/** Who stands behind the barrier and watches: thick at the front, thinner further back, none in the closed street's middle. */
export function crowd(s: CitySite): { x: number; z: number; rot: number; seed: number }[] {
  if (s.kind !== 'scramble') return [];
  const r = stream(s.seed, 0xc4d1);
  const out: { x: number; z: number; rot: number; seed: number }[] = [];
  for (let row = 0; row < 4; row++)
    for (let u = 1.2 - s.half; u < s.half - 1; u += 0.85 + row * 0.55 + r() * 0.8) {
      const [a, b, c] = [r(), r(), r()];
      if (a < 0.12 + row * 0.08) continue;
      const [x, , z] = spot(s, u, s.deep - 1.1 - row * 1.15 - b * 0.5);
      out.push({ x, z, rot: Math.atan2(s.fx, s.fz) + (c - 0.5) * 0.9, seed: Math.floor(a * 1e6) });
    }
  return out;
}

/** The square: paving, the closed street with its own zebra, signals reaching out over the road. */
export function drawScramble(g: GB, win: GB, s: CitySite): void {
  const [W, D] = [s.half, s.deep];
  const slab = (u0: number, u1: number, o0: number, o1: number, y: number, hex: number) => g.paveW(spot(s, u0, o1, y), spot(s, u1, o1, y), spot(s, u1, o0, y), spot(s, u0, o0, y), hex);
  g.surf = SURF.CONCRETE;
  for (const m of [-1, 1]) slab(Math.min(m * CROSS, m * W), Math.max(m * CROSS, m * W), -D, D, 0.12, 0xaeaca6);
  slab(-CROSS, CROSS, -D, D, 0.1, 0x43464e);
  for (let u = 0.8 - CROSS; u < CROSS - 0.5; u += 0.95) slab(u, u + 0.48, D - 6.4, D - 2.4, 0.12, 0xdcdad0);
  slab(-CROSS, CROSS, D - 8, D - 7.6, 0.12, 0xdcdad0);
  const rot = Math.atan2(s.fx, s.fz);
  for (const m of [-1, 1]) {
    const [x, y, z] = spot(s, m * (CROSS + 1), D - 0.5);
    g.at(x, y, z, rot);
    win.at(x, y, z, rot);
    // Kerb, post, arm and head.
    g.surf = SURF.CONCRETE;
    g.box(-m * 0.9, 0.07, -D + 0.5, 0.3, 0.14, D * 2, 0x9c9a94);
    g.surf = SURF.STEEL;
    g.box(0, 3, 0, 0.18, 6, 0.18, 0x5a6064);
    g.box(0, 5.95, 1.6, 0.12, 0.12, 3.4, 0x5a6064);
    g.box(0, 6, 3, 0.3, 0.42, 1.3, 0x2c2e32);
    for (const [k, hex] of [[-0.4, 0x2a6a5a], [0, 0x5a4a20], [0.4, 0xff4a3a]] as const) for (const q of [-1, 1]) win.box(q * 0.16, 6, 3 + k, 0.03, 0.26, 0.26, hex);
  }
}

/** Zebras of a scramble on the driven road round sample `i`: one before, one behind, two across from corner to corner. */
export function scrambleBars(i: number, hw: number, bar: (along: number, off: number, half: number, lift: number) => void): void {
  for (let o = 0.75 - hw; o < hw - 0.5; o += 0.9) {
    bar(i - 13, o, 2, 0);
    bar(i + 13, o, 2, 0);
    const k = (o / hw) * 8;
    bar(i + k, o, 1.7, 0.002);
    if (Math.abs(k) > 1.9) bar(i - k, o, 1.7, 0.002);
  }
}

/** How high (in the world) anything may stand so that the mast shows from the expressway: along the lines to it from every
 *  stretch that heads toward it. `from`: is this sample up on the deck? */
export function sightTo(road: { xs: ArrayLike<number>; ys: ArrayLike<number>; zs: ArrayLike<number>; dxs: ArrayLike<number>; dzs: ArrayLike<number>; length: number }, sites: CitySite[], from: (i: number) => boolean): ((x: number, z: number, r: number) => number) | null {
  const lines: { x: number; z: number; y: number; dx: number; dz: number; l: number; up: number }[] = [];
  for (const s of sites) {
    if (s.kind !== 'mast') continue;
    for (let i = 0; i < road.length; i += 12) {
      if (!from(i)) continue;
      const [dx, dz] = [s.x - road.xs[i], s.z - road.zs[i]];
      const l = Math.hypot(dx, dz);
      if (l < 900 && (dx * road.dxs[i] + dz * road.dzs[i]) / l > 0.94) lines.push({ x: road.xs[i], z: road.zs[i], y: road.ys[i] + 1.5, dx: dx / l, dz: dz / l, l, up: (s.y + 70 - road.ys[i]) / l });
    }
  }
  if (!lines.length) return null;
  return (x, z, r) => {
    let most = Infinity;
    for (const q of lines) {
      const t = (x - q.x) * q.dx + (z - q.z) * q.dz;
      if (t > 4 && t < q.l - 20 && Math.abs((x - q.x) * q.dz - (z - q.z) * q.dx) < r + 9) most = Math.min(most, q.y + q.up * Math.max(0, t - r));
    }
    return most;
  };
}

/** The mast's foot: a round-cornered hall between its rods, nothing to drive into (it stands behind the wall line). */
export const mast = (s: CitySite): SitePiece[] => [
  { what: 'mastfoot', x: 0, z: 0, w: Math.min(s.half, s.deep) * 2 - 1, d: Math.min(s.half, s.deep) * 2 - 1, h: 9 },
  ...[-1, 1].flatMap((m) => [0.88, 0.5].map((f) => ({ what: 'tree', x: m * (s.half - 2), z: s.deep * f, w: 1, d: 1, h: 6 }))),
];

/** Rings of the mast from the ground up: height, radius. Straight rods run from each to the next, turned by a share of the circle. */
const RINGS: [number, number][] = [[0, 17], [88, 9.2], [152, 5.8], [190, 3.2]];
const RODS = 12;
export const MAST_TOP = 236;

/** The lattice mast: straight rods leaning round a waist (a hyperboloid), white below, amber above, two round decks, a needle.
 *  One mesh of its own; `lit`: lamps and decks go into `win`. */
export function drawMast(g: GB, win: GB, s: CitySite, night: boolean): void {
  const r0 = (Math.min(s.half, s.deep) - 1.5) / RINGS[0][1];
  const rad = (k: number) => (k ? RINGS[k][1] : RINGS[0][1] * Math.min(1, r0));
  const P = (a: number, r: number, y: number): V3 => [s.x + Math.cos(a) * r, s.y + y, s.z + Math.sin(a) * r];
  const WHITE = 0xe4e6e2;
  const SEA = 0xe89a26;
  /** A rod of three faces from a to b. */
  const rod = (a: V3, b: V3, t: number, hex: number) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(d[0], d[1], d[2]);
    const h = Math.hypot(d[0], d[2]);
    const u: V3 = h > 0.01 ? [d[2] / h, 0, -d[0] / h] : [1, 0, 0];
    const v: V3 = [(d[1] * u[2] - d[2] * u[1]) / l, (d[2] * u[0] - d[0] * u[2]) / l, (d[0] * u[1] - d[1] * u[0]) / l];
    const c = [0, 1, 2].map((k) => ((q) => [u[0] * Math.cos(q) * t + v[0] * Math.sin(q) * t, u[1] * Math.cos(q) * t + v[1] * Math.sin(q) * t, u[2] * Math.cos(q) * t + v[2] * Math.sin(q) * t])((k * Math.PI * 2) / 3));
    const q = (p: V3, o: number[]): V3 => [p[0] + o[0], p[1] + o[1], p[2] + o[2]];
    for (let k = 0; k < 3; k++) g.quadW(q(a, c[(k + 1) % 3]), q(a, c[k]), q(b, c[k]), q(b, c[(k + 1) % 3]), hex);
  };
  g.surf = SURF.STEEL;
  for (let k = 0; k + 1 < RINGS.length; k++) {
    const [y0, y1, ra, rb] = [RINGS[k][0], RINGS[k + 1][0], rad(k), rad(k + 1)];
    const t = [0.75, 0.6, 0.45][k];
    for (let n = 0; n < RODS; n++) {
      const a = (n / RODS) * Math.PI * 2;
      for (const m of [-1, 1]) rod(P(a, ra, y0), P(a + (m * Math.PI * 2 * 2.5) / RODS, rb, y1), t, k ? SEA : WHITE);
    }
    // Hoops, wound at the radius the leaning rods really have there.
    for (const f of k ? [0, 0.5] : [0.3, 0.62]) {
      const turn = Math.PI * 2 * 2.5 / RODS;
      const r = Math.hypot((1 - f) * ra + f * rb * Math.cos(turn), f * rb * Math.sin(turn));
      for (let n = 0; n < RODS; n++) rod(P((n / RODS) * Math.PI * 2, r, y0 + (y1 - y0) * f), P(((n + 1) / RODS) * Math.PI * 2, r, y0 + (y1 - y0) * f), t * 0.7, k ? SEA : WHITE);
    }
  }
  // The lift shaft holds the middle together from far off.
  g.at(s.x, s.y, s.z, 0.3);
  win.at(s.x, s.y, s.z, 0.3);
  g.surf = SURF.PLASTER;
  g.cylinder(0, 0, 2.4, 0, 190, 0xb8c4c4, 0, 0xb8c4c4, 8);
  // Two round decks, a band of windows round each.
  for (const [y, r, h] of [[88, 14.5, 7.5], [152, 9.5, 5.5]]) {
    for (let k = 0; k < 14; k++) {
      const [a, b] = [(k / 14) * Math.PI * 2, ((k + 1) / 14) * Math.PI * 2];
      const c = (q: number, m: number, h2: number): V3 => [Math.cos(q) * m, h2, Math.sin(q) * m];
      g.quad(c(b, 2.4, y - 7), c(a, 2.4, y - 7), c(a, r, y), c(b, r, y), SEA, 0.8 + 0.15 * Math.cos(a - 0.8));
    }
    g.cylinder(0, 0, r, y, y + h, WHITE, 1.6, 0x9fb4b4, 14);
    const w = night ? win : g;
    w.cylinder(0, 0, r + 0.08, y + h * 0.32, y + h * 0.74, night ? 0xffdc9a : 0x35505c, 0, night ? 0xffdc9a : 0x35505c, 14);
  }
  g.cylinder(0, 0, 1.3, 190, 216, WHITE, 0, WHITE, 6);
  g.cylinder(0, 0, 0.7, 216, MAST_TOP, 0xc8452c, 1, 0xc8452c, 5);
  if (night) {
    // Lamps up the rods, and the warning lights.
    for (let n = 0; n < RODS; n += 2) for (const [y, r] of [[16, 14.8], [34, 12.6], [54, 10.8], [72, 9.8], [108, 7.9], [132, 6.7], [172, 4.5]]) win.box(Math.cos((n / RODS) * 6.283) * r * (y < 88 ? Math.min(1, r0) : 1), y, Math.sin((n / RODS) * 6.283) * r * (y < 88 ? Math.min(1, r0) : 1), 1.1, 1.6, 1.1, y < 88 ? 0xffc470 : 0x7ff0e0);
    for (const y of [191, 217, MAST_TOP]) win.box(0, y, 0, 1.6, 1, 1.6, 0xff4030);
  }
}

/** The hall at its foot, inside the rods. */
export function drawMastFoot(g: GB, win: GB, s: CitySite, night: boolean): void {
  const R = Math.min(s.half, s.deep) * 0.5;
  g.at(s.x, s.y, s.z, 0.2);
  win.at(s.x, s.y, s.z, 0.2);
  g.surf = SURF.PLASTER;
  g.cylinder(0, 0, R, 0, 8, 0xd8dad4, 1.4, 0x7e9090, 14);
  (night ? win : g).cylinder(0, 0, R + 0.06, 0.8, 4.4, night ? 0xffd9a0 : 0x3a5460, 0, 0x7e9090, 14);
}

/** Fixed video walls of a stage's scrambles, for the kit's list. */
export const wallsOf = (sites: CitySite[]): CityKit['screens'] => sites.flatMap((s) => scrambleHouses(s).flatMap((q) => q.screens)).map((w, k) => ({ ...w, k: k % 4 }));
