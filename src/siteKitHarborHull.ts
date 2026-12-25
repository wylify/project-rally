// What a ship is shaped like, for the ships one drives through (siteKitHarborLiner.ts)
// and the small ferry (siteKitHarbor.ts): flared bow with its bulb, rounded quarters,
// stepped houses with round fronts, leaning funnels, masts, boats. All in a ship's own
// frame: +z to the bow, y over the quay, the sea 3.2 m below it.

import { shade } from './siteSkin';
import type { Skin, V } from './siteSkin';
import { ST } from './siteTiles';

/** Where a hull ends below, and the color of its bottom. */
export const KEEL = -4.6;
export const RED = 0x7a3228;
/** A band of color up a hull: from, to, tile, color. */
export type Band = [number, number, number, number];

const put = (sk: Skin, t: number, hex: number, x: number, y: number, z: number, w: number, h: number, d: number, skip = 8) => sk.set(t, hex).box(x, y, z, w, h, d, skip);

/** A curved piece of hull: `at(t, y)` for t from 0 (where the straight sides end) to 1 (the middle line), at the right hand side; both sides are drawn. */
function loft(sk: Skin, bands: readonly Band[], at: (t: number, y: number) => V, n: number, rim: (t: number) => number, dz: number): void {
  const last = bands[bands.length - 1];
  for (const b of bands)
    for (let k = 0; k < n; k++) {
      const [p, q] = [k / n, (k + 1) / n];
      const y1 = (t: number) => (b === last ? rim(t) : Math.min(b[1], rim(t)));
      if (b[0] >= Math.max(y1(p), y1(q)) - 0.02) continue;
      const c = [at(p, b[0]), at(q, b[0]), at(q, y1(q)), at(p, y1(p))];
      sk.set(b[2], b[3]);
      for (const s of [-1, 1]) {
        const m = c.map(([x, y, z]): V => [s * x, y, z]);
        // (Outward: more to the side at first, more ahead toward the middle.)
        const N: V = [s * (1.05 - p), 0, dz * (0.15 + p)];
        sk.poly([m[0], m[1], m[2]], N);
        sk.poly([m[0], m[2], m[3]], N);
      }
    }
}

export interface BowLook { bands: Band[]; deck: number; white: number; hex: number; trim: number }

/**
 * A bow: raked stem, flare, sheer rising to the stem, bulwark round a mooring deck, bulb and anchors.
 * From z = 0, half as wide as `B` there, `out` long; `fore`: height of its rim where it begins.
 */
export function bow(sk: Skin, B: number, out: number, fore: number, rise: number, l: BowLook): void {
  const e = (y: number) => Math.max(0, Math.min(1, (y - KEEL) / (fore - KEEL)));
  const at = (t: number, y: number): V => {
    const k = e(y);
    return [B * (1 - Math.pow(t, 1.55 + 1.35 * k)), y, out * (0.6 + 0.4 * Math.pow(k, 1.5) + Math.max(0, y - fore) * 0.012) * (1 - Math.pow(1 - t, 1.25))];
  };
  const rim = (t: number) => fore + rise * Math.pow(t, 7);
  const n = 9;
  loft(sk, l.bands, at, n, rim, 1);
  // Its deck, the bulwark from within, a rail of steel along the rim.
  const yd = fore - 1;
  const ring = Array.from({ length: n + 1 }, (_, k) => at(k / n, yd));
  sk.set(ST.STEEL, l.deck).poly([...ring, ...ring.slice(0, -1).reverse().map(([x, y, z]): V => [-x, y, z])], [0, 1, 0]);
  for (let k = 0; k < n; k++) {
    const [p, q] = [k / n, (k + 1) / n];
    for (const s of [-1, 1]) {
      const c = [at(p, yd), at(q, yd), at(q, rim(q)), at(p, rim(p))].map(([x, y, z]): V => [s * Math.max(0, x - 0.12), y, z - 0.12]);
      sk.set(ST.PANEL, l.white).poly(c, [-s, 0, -0.6]);
      const [a, b] = [at(p, rim(p)), at(q, rim(q))];
      sk.set(ST.STEEL, l.trim).beam([s * a[0], a[1], a[2]], [s * b[0], b[1], b[2]], 0.26);
    }
  }
  // Winches with their drums, bollards, the breakwater.
  for (const s of [-1, 1]) {
    put(sk, ST.STEEL, 0x4a5256, s * 2.2, yd + 0.45, out * 0.4, 1, 0.9, 1.6, 0);
    sk.set(ST.STEEL, 0x8a6a3a).tube([s * 1.2, yd + 0.8, out * 0.4], [s * 3.2, yd + 0.8, out * 0.4], 0.5, 0.5, 8, 3);
    for (const z of [0.2, 0.58]) sk.set(ST.STEEL, 0x26282a).tube([s * B * 0.42, yd, out * z], [s * B * 0.42, yd + 0.7, out * z], 0.24, 0.3, 7, 1);
  }
  // The foremast with its light.
  const zm = out * 0.62;
  sk.set(ST.STEEL, l.white).tube([0, yd, zm], [0, fore + 6.4, zm - 0.8], 0.26, 0.12, 6);
  sk.beam([-1.5, fore + 4.6, zm - 0.5], [1.5, fore + 4.6, zm - 0.5], 0.14);
  // The bulb: what of it shows when she is light.
  const z0 = at(1, -3.3)[2];
  let [zq, rq] = [z0 - 3, 1.7];
  sk.set(ST.STEEL, RED);
  for (const [z, r] of [[z0 + 1.4, 1.65], [z0 + 2.7, 1.2], [z0 + 3.4, 0.4]] as const) (sk.tube([0, -3.35, zq], [0, -3.35, z], rq, r, 9, z > z0 + 3 ? 1 : 0), ([zq, rq] = [z, r]));
  // Anchors in their pockets, draught marks beside the stem, scuttles.
  for (const s of [-1, 1]) {
    const on = (t: number, y: number, o: number): V => {
      const [a, b] = [at(t - 0.02, y), at(t + 0.02, y)];
      const m = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      const c = at(t, y);
      return [s * (c[0] + ((b[2] - a[2]) / m) * o), y, c[2] - ((b[0] - a[0]) / m) * o];
    };
    const plate = (t0: number, t1: number, y0: number, y1: number, o: number, tile: number, hex: number) => sk.set(tile, hex).poly([on(t0, y0, o), on(t1, y0, o), on(t1, y1, o), on(t0, y1, o)], [s * 0.7, 0, 0.7]);
    const y = fore - 3.4;
    plate(0.6, 0.73, y - 0.9, y + 0.9, 0.1, ST.STEEL, 0x1a1c1e);
    sk.set(ST.STEEL, 0x4a4e50);
    sk.beam(on(0.665, y + 0.7, 0.3), on(0.665, y - 1, 0.35), 0.3);
    sk.beam(on(0.615, y - 0.6, 0.35), on(0.665, y - 1.1, 0.45), 0.3);
    sk.beam(on(0.715, y - 0.6, 0.35), on(0.665, y - 1.1, 0.45), 0.3);
    // (Rust run down from the pocket.)
    plate(0.64, 0.68, y - 2.8, y - 1.1, 0.06, ST.STEEL, 0x7a4a32);
    for (let k = 0; k < 6; k++) plate(0.84, 0.872, -2.2 + k * 0.62, -1.96 + k * 0.62, 0.08, ST.PANEL, 0xf0ece0);
  }
}

/** A round stern: counter, broad transom, a mooring deck behind a bulwark. From z = 0 back to -`aft`. */
export function stern(sk: Skin, B: number, aft: number, top: number, l: BowLook): void {
  const at = (t: number, y: number): V => {
    const a = (t * Math.PI) / 2;
    const k = Math.max(0, Math.min(1, (y + 3.4) / (top + 1.2)));
    const p = 2 / 2.15;
    return [B * Math.pow(Math.max(0, Math.cos(a)), p), y, -aft * (0.48 + 0.52 * Math.pow(k, 0.7)) * Math.pow(Math.sin(a), p)];
  };
  const n = 8;
  loft(sk, l.bands, at, n, () => top, -1);
  const yd = top - 1;
  const ring = Array.from({ length: n + 1 }, (_, k) => at(k / n, yd));
  sk.set(ST.STEEL, l.deck).poly([...ring, ...ring.slice(0, -1).reverse().map(([x, y, z]): V => [-x, y, z])], [0, 1, 0]);
  for (let k = 0; k < n; k++) for (const s of [-1, 1]) {
    const [a, b] = [at(k / n, top), at((k + 1) / n, top)];
    sk.set(ST.PANEL, l.white).poly([[s * (a[0] - 0.1), yd, a[2] + 0.1], [s * Math.max(0, b[0] - 0.1), yd, b[2] + 0.1], [s * Math.max(0, b[0] - 0.1), top, b[2] + 0.1], [s * (a[0] - 0.1), top, a[2] + 0.1]], [-s, 0, 0.8]);
    sk.set(ST.STEEL, l.trim).beam([s * a[0], top, a[2]], [s * b[0], top, b[2]], 0.26);
  }
  for (const s of [-1, 1]) {
    sk.set(ST.STEEL, 0x26282a).tube([s * B * 0.6, yd, -aft * 0.55], [s * B * 0.6, yd + 0.7, -aft * 0.55], 0.24, 0.3, 7, 1);
    sk.set(ST.STEEL, 0x8a6a3a).tube([s * 1.6, yd + 0.7, -aft * 0.4], [s * 3.8, yd + 0.7, -aft * 0.4], 0.55, 0.55, 8, 3);
  }
}

/** A quarter of a stern or a blunt end rounded off: from (x0, z0) by the ship's side round to (x1, z1) at its end. */
export function quarter(sk: Skin, bands: readonly Band[], x0: number, z0: number, x1: number, z1: number, top: number): V[] {
  const n = 4;
  const at = (k: number): [number, number] => {
    const a = (k / n) * (Math.PI / 2);
    return [x1 + (x0 - x1) * Math.cos(a), z0 + (z1 - z0) * Math.sin(a)];
  };
  for (let k = 0; k < n; k++) {
    const [a, b] = [at(k), at(k + 1)];
    for (const [y0, y1, t, hex] of bands) if (Math.min(y1, top) > y0 + 0.02) sk.set(t, hex).poly([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], Math.min(y1, top), b[1]], [a[0], Math.min(y1, top), a[1]]], [Math.sign(x0 - x1), 0, Math.sign(z1 - z0)]);
  }
  return Array.from({ length: n + 1 }, (_, k): V => [at(k)[0], top, at(k)[1]]);
}

/** The outline of a house: straight sides, a front (+z) as round as `round` metres deep, corners aft taken off. */
export function outline(w: number, z0: number, z1: number, round: number, aft = 0.8): [number, number][] {
  const out: [number, number][] = [[w / 2 - aft, z0], [w / 2, z0 + aft]];
  const n = 4;
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * (Math.PI / 2);
    out.push([(w / 2) * Math.pow(Math.cos(a), 0.62), z1 - round + round * Math.pow(Math.sin(a), 0.62)]);
  }
  out[out.length - 1][0] = 0;
  return [...out, ...out.slice(0, -1).reverse().map(([x, z]): [number, number] => [-x, z])];
}

/** One storey over an outline: walls, a row of windows, the deck above jutting out with a rail round it. */
export function storey(sk: Skin, o: [number, number][], y: number, h: number, c: { wall: number; stripe?: number; night: boolean; glass?: [number, number]; ribbon?: boolean; rail?: boolean; jut?: number }): void {
  const [g0, g1] = c.glass ?? [1.05, 1.95];
  const m = o.length;
  const mid = o.reduce((a, p) => a + p[1], 0) / m;
  const faces = o.map((a, k) => [a, o[(k + 1) % m]] as const).filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.05);
  const wall = (y0: number, y1: number, t: number, hex: number, off = 0, from = 0, to = 1) => {
    for (const [a, b] of faces) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let N: V = [(b[1] - a[1]) / l, 0, -(b[0] - a[0]) / l];
      if (N[0] * (a[0] + b[0]) + N[2] * (a[1] + b[1] - 2 * mid) < 0) N = [-N[0], 0, -N[2]];
      const n = from === 0 ? 1 : Math.max(1, Math.round(l / 2.2));
      for (let k = 0; k < n; k++) {
        const p = (f: number, q: number): V => { const s = (k + f) / n; return [a[0] + (b[0] - a[0]) * s + N[0] * off, q, a[1] + (b[1] - a[1]) * s + N[2] * off]; };
        sk.set(t, hex).poly([p(from, y0), p(to, y0), p(to, y1), p(from, y1)], N);
      }
    }
  };
  wall(y, y + h, ST.PANEL, c.wall);
  if (c.stripe !== undefined) wall(y + 0.12, y + 0.55, ST.STEEL, c.stripe, 0.03);
  if (c.night) sk.glow = [0.95, 0.8, 0.5];
  if (c.ribbon) wall(y + g0, y + g1, ST.STEEL, c.night ? 0xffe0a0 : 0x1c2a34, 0.04, 0.04, 0.96);
  else wall(y + g0, y + g1, ST.STEEL, c.night ? 0xffe0a0 : 0x1c2a34, 0.04, 0.2, 0.8);
  sk.glow = null;
  // (Grown from the middle: near enough for shapes as long as these.)
  const jut = c.jut ?? 0.6;
  const big = o.map(([x, z]): [number, number] => [x + Math.sign(x) * jut, z + Math.sign(z - mid) * jut]);
  for (const [t, hex, N] of [[y + h + 0.14, 0x77857c, 1], [y + h - 0.04, 0xc4c8c2, -1]] as const) sk.set(ST.STEEL, hex).poly(big.map(([x, z]): V => [x, t, z]), [0, N, 0]);
  big.forEach((a, k) => {
    const b = big[(k + 1) % m];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05) return;
    sk.set(ST.PANEL, shade(c.wall, 0.86)).poly([[a[0], y + h - 0.04, a[1]], [b[0], y + h - 0.04, b[1]], [b[0], y + h + 0.14, b[1]], [a[0], y + h + 0.14, a[1]]], [a[0] + b[0], 0, a[1] + b[1] - 2 * mid]);
    if (!c.rail) return;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    sk.set(ST.STEEL, 0xe8e8e0).beam([a[0], y + h + 1.16, a[1]], [b[0], y + h + 1.16, b[1]], 0.08);
    const n = Math.max(1, Math.round(l / 3.4));
    for (let q = 0; q < n; q++) sk.beam([a[0] + ((b[0] - a[0]) * q) / n, y + h + 0.1, a[1] + ((b[1] - a[1]) * q) / n], [a[0] + ((b[0] - a[0]) * q) / n, y + h + 1.16, a[1] + ((b[1] - a[1]) * q) / n], 0.08);
  });
}

/** A funnel leaning aft: rounded, its band and mark, black at the top, pipes out of it. */
export function stack(sk: Skin, x: number, y: number, z: number, w: number, d: number, h: number, hex: number, band: number): void {
  const seg = 10;
  const ring = (t: number, k = 1): V[] => Array.from({ length: seg }, (_, i) => {
    const a = ((i + 0.5) / seg) * Math.PI * 2;
    const p = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.7);
    return [x + p(Math.cos(a)) * (w / 2) * k * (1 - 0.1 * t), y + h * t + (t > 0.99 ? 0.09 * h * Math.sin(a) : 0), z + p(Math.sin(a)) * (d / 2) * k * (1 - 0.12 * t) - h * 0.3 * t];
  });
  const part = (t0: number, t1: number, hexed: number, k = 1) => {
    const [a, b] = [ring(t0, k), ring(t1, k)];
    sk.set(ST.STEEL, hexed);
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      sk.poly([a[i], a[j], b[j], b[i]], [a[i][0] + a[j][0] - 2 * x, 0, a[i][2] + a[j][2] - 2 * a.reduce((s, p) => s + p[2], 0) / seg]);
    }
  };
  part(0, 0.42, hex), part(0.42, 0.68, band), part(0.68, 0.84, hex), part(0.84, 1, 0x1c1e20, 1.05);
  sk.set(ST.STEEL, 0x26282a).poly(ring(0.97, 0.98), [0, 1, 0]);
  for (const o of [-0.24, 0.24]) sk.set(ST.STEEL, 0x34383a).tube([x + o * w, y + h * 0.9, z - h * 0.28], [x + o * w, y + h * 1.16, z - h * 0.36], w * 0.1, w * 0.1, 7, 1);
}

/** Radar mast: two legs and a stay, yards, scanners, a dome on either side. */
export function radar(sk: Skin, y: number, z: number, h: number, hex: number, dome: number): void {
  sk.set(ST.STEEL, hex);
  for (const s of [-1, 1]) sk.beam([s * 1.3, y, z], [s * 0.2, y + h * 0.8, z - 0.9], 0.34);
  sk.beam([0, y, z - 2.6], [0, y + h * 0.72, z - 0.9], 0.24);
  sk.tube([0, y + h * 0.72, z - 0.9], [0, y + h, z - 1], 0.14, 0.07, 6);
  sk.beam([-2.6, y + h * 0.62, z - 0.7], [2.6, y + h * 0.62, z - 0.7], 0.16);
  put(sk, ST.PANEL, 0xf0eee4, 0, y + h * 0.44, z + 0.5, 3.4, 0.28, 0.4, 0);
  put(sk, ST.PANEL, 0x26282a, 0, y + h * 0.7, z - 0.3, 2.2, 0.24, 0.36, 0);
  for (const s of [-1, 1]) {
    sk.set(ST.PANEL, 0xf0eee4).tube([s * dome, y, z - 2], [s * dome, y + 0.7, z - 2], 0.4, 0.4, 7);
    sk.turned(s * dome, z - 2, [[0.7, y + 0.6], [1.05, y + 1.2], [0.9, y + 1.9], [0.4, y + 2.35], [0.02, y + 2.45]], 9);
  }
}

/** A lifeboat under its davits at the ship's side `s`; y: its keel, x: its middle. */
export function boat(sk: Skin, x: number, y: number, z: number, s: number, white: number): void {
  const o = 0xe07028;
  sk.set(ST.PANEL, o).tube([x, y + 1, z - 2.1], [x, y + 1, z + 2.1], 1, 1, 8);
  sk.tube([x, y + 1, z + 2.1], [x, y + 1.15, z + 3.4], 1, 0.25, 8, 1);
  sk.tube([x, y + 1.15, z - 3.4], [x, y + 1, z - 2.1], 0.25, 1, 8, 2);
  put(sk, ST.PANEL, o, x, y + 1.95, z - 0.8, 1, 0.7, 1.6);
  put(sk, ST.STEEL, white, x, y + 0.72, z, 2.06, 0.22, 4.4, 0);
  sk.set(ST.STEEL, white);
  for (const q of [-2, 2]) {
    sk.beam([x - s * 2, y - 0.6, z + q], [x - s * 1.5, y + 2.6, z + q], 0.26);
    sk.beam([x - s * 1.5, y + 2.6, z + q], [x + s * 0.1, y + 2.9, z + q], 0.26);
    sk.beam([x, y + 2.9, z + q], [x, y + 1.7, z + q], 0.07);
  }
}

/** Liferafts in their white drums, `n` in a row along z. */
export function rafts(sk: Skin, x: number, y: number, z: number, n: number): void {
  for (let k = 0; k < n; k++) {
    const q = z + (k - (n - 1) / 2) * 1.9;
    sk.set(ST.PANEL, 0xf0eee4).tube([x, y + 0.75, q - 0.7], [x, y + 0.75, q + 0.7], 0.42, 0.42, 7, 3);
    put(sk, ST.STEEL, 0x8a9294, x, y + 0.2, q, 0.7, 0.4, 1, 8);
  }
}

/** A ventilator with its cowl to the bow. */
export function vent(sk: Skin, x: number, y: number, z: number, h: number, hex: number): void {
  sk.set(ST.PANEL, hex).tube([x, y, z], [x, y + h, z], 0.34, 0.34, 7);
  sk.tube([x, y + h - 0.1, z - 0.25], [x, y + h + 0.3, z + 0.7], 0.38, 0.62, 7);
  sk.set(ST.STEEL, 0x1a1c1e).disc([x, y + h + 0.3, z + 0.69], [0, 0.35, 0.94], [1, 0, 0], 0.56, 7);
}

/** People at work: helmets, bright jackets. `n` of them about (x, z). */
export function crew(sk: Skin, x: number, y: number, z: number, n: number, r: () => number): void {
  for (let k = 0; k < n; k++) {
    const [u, w] = [x + (r() - 0.5) * 1.6, z + (k - (n - 1) / 2) * 1.2];
    const jacket = [0xf07820, 0xe0e030, 0x2a5a9a][Math.floor(r() * 3)];
    for (const s of [-1, 1]) put(sk, ST.STEEL, 0x26303c, u + s * 0.11, y + 0.42, w, 0.17, 0.84, 0.2);
    put(sk, ST.PANEL, jacket, u, y + 1.14, w, 0.46, 0.62, 0.28);
    put(sk, ST.PANEL, 0xf0f0e0, u, y + 1.08, w, 0.48, 0.1, 0.3, 12);
    const up = r() < 0.4;
    for (const s of [-1, 1]) sk.set(ST.PANEL, jacket).beam([u + s * 0.28, y + 1.38, w], up && s > 0 ? [u + 0.5, y + 1.95, w + 0.1] : [u + s * 0.32, y + 0.85, w + 0.12], 0.14);
    put(sk, ST.PANEL, 0xc89878, u, y + 1.58, w, 0.2, 0.24, 0.22);
    put(sk, ST.PANEL, r() < 0.5 ? 0xf0f0e8 : 0xe8c020, u, y + 1.74, w, 0.27, 0.13, 0.3, 0);
  }
}
