// Big single things of the industrial skyline, near and far, drawn with the
// factory tiles: chimneys, cooling towers, gas holders, a blast furnace,
// cranes, pylons, silos. All stand on (x, y, z) in the frame of the skin.
// `far`: a silhouette for the horizon, in one hazy colour.

import { ST } from './siteTiles';
import { Skin, shade } from './siteSkin';
import type { V } from './siteSkin';

export interface ChimneyLook {
  kind: 'brick' | 'steel' | 'concrete';
  hex: number;
  /** Width of a square foot, 0 for none. */
  base?: number;
  seg?: number;
  /** Painted rings near the top. */
  rings?: boolean;
  far?: boolean;
}

/** A chimney of height `h`, radius `r` at its foot, narrowing upward. */
export function chimney(sk: Skin, x: number, y: number, z: number, h: number, r: number, look: ChimneyLook): void {
  const seg = look.seg ?? 12;
  const tile = look.kind === 'brick' ? ST.BRICK : look.kind === 'steel' ? ST.SEAM : ST.CONC;
  const top = r * (look.kind === 'steel' ? 0.94 : 0.66);
  const b = look.base ?? 0;
  const y0 = b && !look.far ? Math.min(3.6, h * 0.14) : -3;
  const rad = (q: number) => r + (top - r) * Math.max(0, Math.min(1, (q - y0) / (h - y0)));
  sk.set(tile, look.hex);
  if (b && !look.far) {
    sk.box(x, y + (y0 - 1) / 2, z, b, y0 + 1, b);
    sk.set(ST.CONC, shade(look.hex, 1.25));
    sk.box(x, y + y0 + 0.1, z, b + 0.24, 0.24, b + 0.24, 0);
    sk.set(tile, look.hex);
  }
  if (look.rings) {
    // Red and white towards the top, as a warning to fliers.
    const from = h * 0.62;
    sk.turned(x, z, [[rad(y0), y + y0], [rad(from), y + from]], seg);
    for (let i = 0; i < 5; i++) {
      const [a, c] = [from + ((h - from) * i) / 5, from + ((h - from) * (i + 1)) / 5];
      sk.set(tile, i % 2 ? 0xd8d4cc : 0xb84a3a);
      sk.turned(x, z, [[rad(a), y + a], [rad(c), y + c]], seg);
    }
  } else sk.turned(x, z, [[rad(y0), y + y0], [rad(h), y + h]], seg);
  // The head: brick corbels out, steel ends in a rim.
  sk.set(look.kind === 'brick' ? ST.BRICK : ST.STEEL, shade(look.hex, look.far ? 0.8 : 0.72));
  const e = Math.max(0.12, r * 0.16);
  sk.turned(x, z, [[rad(h), y + h - r * 1.5], [rad(h) + e, y + h - r * 1.1], [rad(h) + e, y + h], [rad(h) * 0.72, y + h], [rad(h) * 0.7, y + h - r * 0.8]], seg);
  sk.set(ST.STEEL, 0x141414);
  sk.disc([x, y + h - r * 0.7, z], [0, 1, 0], [1, 0, 0], rad(h) * 0.74, seg);
  if (look.far) return;
  sk.set(ST.STEEL, 0x4a4e50);
  if (look.kind === 'brick') for (const f of [0.35, 0.6, 0.82]) sk.turned(x, z, [[rad(h * f) + 0.05, y + h * f], [rad(h * f) + 0.05, y + h * f + 0.16]], seg);
  // A ladder up one side.
  const n = Math.min(30, Math.round((h - y0) / 0.9));
  for (const s of [-0.2, 0.2]) sk.beam([x + s, y + y0 + 0.4, z + rad(y0) + 0.16], [x + s, y + h - 0.6, z + rad(h) + 0.16 + e], 0.05);
  for (let i = 0; i < n; i++) {
    const q = y0 + 0.6 + ((h - y0 - 1.4) * i) / n;
    sk.box(x, y + q, z + rad(q) + 0.16 + (e * q) / h, 0.4, 0.05, 0.05, 0);
  }
}

/** Width of a cooling tower's shell at height share `t`: narrowest at three quarters, its lip only a little wider. */
export const towerShape = (t: number): number => {
  const waist = 0.76;
  // A hyperbola about the waist; its foot is 1.
  const [a, k] = [0.6, Math.sqrt(1 / (0.6 * 0.6) - 1) / waist];
  return a * Math.sqrt(1 + (k * (t - waist)) ** 2);
};

export function coolingTower(sk: Skin, x: number, y: number, z: number, h: number, r: number, hex: number, far = false): void {
  const seg = far ? 18 : 28;
  const rows = far ? 7 : 12;
  const foot = h * 0.07;
  // It stands on slanting legs, with air between them.
  sk.set(ST.CONC, shade(hex, 0.78));
  const n = far ? 14 : 24;
  const at = (i: number, e: number, q: number): V => [x + Math.cos((i / n) * 6.28319) * e, q, z + Math.sin((i / n) * 6.28319) * e];
  const r0 = r * towerShape(foot / h);
  for (let i = 0; i < n; i++) sk.beam(at(i, r * 1.03, y - 3), at(i + (i % 2 ? 0.8 : -0.8), r0, y + foot + 0.3), r * 0.045);
  sk.set(ST.STEEL, 0x23282c);
  sk.turned(x, z, [[r * 0.86, y - 3], [r * 0.86, y + foot + 1]], seg);
  const prof: [number, number][] = [];
  for (let i = 0; i <= rows; i++) {
    const t = foot / h + (1 - foot / h) * (i / rows);
    prof.push([r * towerShape(t), y + t * h]);
  }
  sk.set(ST.CONC, hex);
  sk.turned(x, z, prof, seg);
  // Upright ribs, a stiff ring at the foot and at the lip, and the dark inside of the mouth.
  const lip = r * towerShape(1);
  if (!far) {
    sk.set(ST.CONC, shade(hex, 0.86));
    for (let i = 0; i < seg; i++) {
      const a = ((i + 0.5) / seg) * 6.28319;
      const o = Math.cos(Math.PI / seg);
      for (let j = 0; j < rows; j += 2) {
        const [p, q] = [prof[j], prof[Math.min(rows, j + 2)]];
        sk.beam([x + Math.cos(a) * p[0] * o, p[1], z + Math.sin(a) * p[0] * o], [x + Math.cos(a) * q[0] * o, q[1], z + Math.sin(a) * q[0] * o], r * 0.018);
      }
    }
  }
  const e = r * 0.022;
  sk.set(ST.CONC, shade(hex, 1.12));
  sk.turned(x, z, [[lip, y + h * 0.975], [lip + e, y + h * 0.98], [lip + e, y + h], [lip * 0.965, y + h]], seg);
  sk.turned(x, z, [[r0 + e * 0.3, y + foot], [r0 + e, y + foot + 0.2], [r0 + e, y + foot + h * 0.018], [r0 * 0.99, y + foot + h * 0.022]], seg);
  sk.set(ST.CONC, shade(hex, 0.42));
  const inner = prof.slice(-3).map(([p, q]) => [p * 0.965, q] as [number, number]);
  sk.turned(x, z, inner.reverse(), seg);
  sk.set(ST.STEEL, 0x16181a);
  sk.disc([x, inner[2][1], z], [0, 1, 0], [1, 0, 0], inner[2][0], seg);
}

/** A gas holder: a drum that rises and falls inside a ring of lattice posts. */
export function gasHolder(sk: Skin, x: number, y: number, z: number, r: number, h: number, hex: number, fill = 0.7, far = false): void {
  const seg = far ? 16 : 24;
  const n = far ? 10 : 14;
  const top = h * fill;
  sk.set(ST.CONC, shade(hex, 0.7));
  sk.turned(x, z, [[r * 1.02, y - 3], [r * 1.02, y + h * 0.12], [r * 0.96, y + h * 0.12]], seg);
  sk.set(far ? ST.CONC : ST.SEAM, hex);
  sk.turned(x, z, [[r * 0.95, y], [r * 0.95, y + top], [r * 0.6, y + top + r * 0.1], [0.01, y + top + r * 0.14]], seg);
  sk.set(ST.STEEL, shade(hex, 0.62));
  if (!far) for (const f of [0.35, 0.7]) sk.turned(x, z, [[r * 0.965, y + top * f], [r * 0.965, y + top * f + 0.5]], seg);
  const P = (i: number, q: number, e = 1.07): V => [x + Math.cos((i / n) * 6.28319) * r * e, y + q, z + Math.sin((i / n) * 6.28319) * r * e];
  const t = r * (far ? 0.045 : 0.022);
  for (let i = 0; i < n; i++) {
    sk.beam(P(i, -3), P(i, h), t * 1.6);
    for (const f of [0.38, 0.69, 1]) sk.beam(P(i, h * f), P(i + 1, h * f), t);
    if (!far) for (const [a, b] of [[0.38, 0.69], [0.69, 1]]) {
      sk.beam(P(i, h * a), P(i + 1, h * b), t * 0.5);
      sk.beam(P(i + 1, h * a), P(i, h * b), t * 0.5);
    }
  }
}

/** A blast furnace with its stoves, skip hoist, downcomer and casting house, about 40 m across and `h` high, in the skin's frame. */
export function blastFurnace(sk: Skin, h: number, night: boolean, far = false): void {
  const rust = 0x8a5a44;
  const seg = far ? 9 : 14;
  const k = h / 46;
  // The stack: hearth, belly, shaft and top.
  sk.set(ST.SEAM, rust);
  sk.turned(0, 0, [[4.6 * k, -1], [4.6 * k, 6 * k], [5.6 * k, 11 * k], [5.6 * k, 14 * k], [3.6 * k, 30 * k], [2.6 * k, 33 * k], [2.6 * k, 36 * k]], seg);
  sk.set(ST.STEEL, 0x4e4a48);
  for (const y of [6, 14, 22, 30]) sk.turned(0, 0, [[(y < 15 ? 6.6 : y < 25 ? 6 : 5) * k, y * k], [(y < 15 ? 6.6 : y < 25 ? 6 : 5) * k, (y + 0.5) * k], [2 * k, (y + 0.5) * k]], seg);
  // Bustle pipe round the hearth and platforms with railings.
  sk.set(ST.SEAM, 0x9a6a48);
  for (let i = 0; i < seg; i++) {
    const c = (j: number): V => [Math.cos((j / seg) * 6.2832) * 7.2 * k, 9 * k, Math.sin((j / seg) * 6.2832) * 7.2 * k];
    sk.tube(c(i), c(i + 1), 0.8 * k, 0.8 * k, 7);
  }
  if (!far)
    for (const [y, r] of [[6.5, 6.5], [14.5, 6.5], [22.5, 5.9], [30.5, 4.9]])
      for (let i = 0; i < seg; i++) {
        const c = (j: number, o: number): V => [Math.cos((j / seg) * 6.2832) * r * k, y * k + o, Math.sin((j / seg) * 6.2832) * r * k];
        sk.set(ST.STEEL, 0xc89a30);
        sk.beam(c(i, 0), c(i, 1.1), 0.09);
        sk.beam(c(i, 1.1), c(i + 1, 1.1), 0.08);
      }
  // Four uptakes meet over the top and the downcomer runs to the dust catcher.
  sk.set(ST.SEAM, 0x7e5644);
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    sk.tube([a * 1.7 * k, 33 * k, b * 1.7 * k], [a * 2 * k, 42 * k, b * 1.2 * k], 0.7 * k, 0.7 * k, 7);
    sk.tube([a * 2 * k, 42 * k, b * 1.2 * k], [0, 45.5 * k, 0], 0.7 * k, 0.8 * k, 7);
  }
  sk.tube([0, 45.5 * k, 0], [-14 * k, 26 * k, 0], 1 * k, 1 * k, 8, 3);
  sk.turned(-14 * k, 0, [[1.2 * k, 5 * k], [3.4 * k, 9 * k], [3.4 * k, 21 * k], [1.1 * k, 26 * k]], seg);
  sk.set(ST.STEEL, 0x55504c);
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) sk.beam([(-14 + a * 2.6) * k, -1, b * 2.6 * k], [(-14 + a * 2.6) * k, 10 * k, b * 2.6 * k], 0.5 * k);
  // Four frame legs carry the top.
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    sk.beam([a * 7.4 * k, -1, b * 7.4 * k], [a * 5 * k, 34 * k, b * 5 * k], 0.7 * k);
    for (let y = 2; y < 32 && !far; y += 10) {
      const e = (q: number) => 7.4 - (2.4 * q) / 34;
      const [p, q] = [e(y) * k, e(y + 10) * k];
      if (b < 0) sk.beam([a * p, y * k, -p], [a * q, (y + 10) * k, q], 0.24 * k);
      if (a < 0) sk.beam([-p, y * k, b * p], [q, (y + 10) * k, b * q], 0.24 * k);
    }
  }
  // Skip hoist: a slanting lattice bridge up to the top.
  const [s0, s1]: [V, V] = [[24 * k, -1, 0], [2.2 * k, 38 * k, 0]];
  sk.set(ST.STEEL, 0x6e5a4a);
  for (const z of [-1.2 * k, 1.2 * k]) {
    sk.beam([s0[0], s0[1], z], [s1[0], s1[1], z], 0.4 * k, 0.6 * k);
    sk.beam([s0[0], s0[1] + 2.4 * k, z], [s1[0], s1[1] + 2.4 * k, z], 0.24 * k);
    for (let i = 0; i < (far ? 6 : 14); i++) {
      const n = far ? 6 : 14;
      const L = (t: number, o: number): V => [s0[0] + (s1[0] - s0[0]) * t, s0[1] + (s1[1] - s0[1]) * t + o * 2.4 * k, z];
      sk.beam(L(i / n, i % 2), L((i + 1) / n, (i + 1) % 2), 0.16 * k);
    }
  }
  sk.beam([15 * k, -1, 0], [15 * k, 15 * k, 0], 1 * k);
  // Three hot-blast stoves with domed heads, and their chimney.
  for (let i = 0; i < 3; i++) {
    const z = (-9 + i * 8.4) * k;
    sk.set(ST.SEAM, [0x8e6048, 0x7c5a4c, 0x94664a][i]);
    sk.turned(-24 * k, z, [[3.5 * k, -1], [3.5 * k, 27 * k], [3 * k, 29.6 * k], [1.7 * k, 31.4 * k], [0.01, 32 * k]], seg);
    sk.set(ST.STEEL, 0x4e4a48);
    for (const y of [9, 18, 26]) sk.turned(-24 * k, z, [[3.6 * k, y * k], [3.6 * k, (y + 0.4) * k]], seg);
    sk.set(ST.SEAM, 0x9a6a48);
    sk.tube([-24 * k, 9 * k, z], [-19.6 * k, 9 * k, z], 0.7 * k, 0.7 * k, 7, 1);
  }
  sk.tube([-19.6 * k, 9 * k, -9 * k], [-19.6 * k, 9 * k, 8 * k], 0.9 * k, 0.9 * k, 8, 3);
  sk.tube([-19.6 * k, 9 * k, 6 * k], [-6 * k, 9 * k, 4 * k], 0.9 * k, 0.9 * k, 8, 3);
  chimney(sk, -24 * k, -1, 18 * k, 46 * k, 1.9 * k, { kind: 'brick', hex: 0x8a5244, seg, far });
  // The casting house at its foot, its fire showing.
  sk.set(ST.SHEET, 0x84705e);
  const [w, d, e, c] = [18 * k, 13 * k, 7.5 * k, 14 * k];
  for (const sd of [-1, 1]) {
    sk.poly([[sd * (w / 2), -1, c - d / 2], [sd * (w / 2), -1, c + d / 2], [sd * (w / 2), e, c + d / 2], [sd * (w / 2), e, c - d / 2]], [sd, 0, 0]);
    sk.set(ST.SEAM, 0x7a6e66);
    sk.poly([[sd * (w / 2 + 0.5), e - 0.2, c - d / 2 - 0.4], [sd * (w / 2 + 0.5), e - 0.2, c + d / 2 + 0.4], [0, e + 4 * k, c + d / 2 + 0.4], [0, e + 4 * k, c - d / 2 - 0.4]], [sd * 0.4, 1, 0]);
    sk.set(ST.SHEET, 0x84705e);
  }
  for (const [z, n] of [[c - d / 2, -1], [c + d / 2, 1]]) {
    sk.poly([[-w / 2, -1, z], [w / 2, -1, z], [w / 2, e, z], [-w / 2, e, z]], [0, 0, n]);
    sk.poly([[-w / 2, e, z], [w / 2, e, z], [0, e + 4 * k, z]], [0, 0, n]);
  }
  sk.glow = night ? [3, 1.4, 0.45] : [1.7, 0.85, 0.35];
  sk.set(ST.WORKS, 0xffb060);
  sk.poly([[-3 * k, 0, c + d / 2 + 0.05], [3 * k, 0, c + d / 2 + 0.05], [3 * k, 4.4 * k, c + d / 2 + 0.05], [-3 * k, 4.4 * k, c + d / 2 + 0.05]], [0, 0, 1]);
  sk.glow = null;
}

/** A gantry crane over a stockyard, legs `w` apart, jib along local x. */
export function gantry(sk: Skin, w: number, h: number, over: number, hex: number, far = false): void {
  sk.set(ST.STEEL, hex);
  const t = far ? 1.7 : 0.9;
  for (const x of [-w / 2, w / 2]) {
    for (const z of [-1, 1]) sk.beam([x, -2, z * h * 0.2], [x, h, z * h * 0.06], t);
    sk.beam([x, h * 0.4, -h * 0.15], [x, h * 0.4, h * 0.15], t * 0.7);
    sk.beam([x, 0.6, -h * 0.24], [x, 0.6, h * 0.24], t);
  }
  const [a, b] = [-w / 2 - over * 0.45, w / 2 + over];
  for (const z of [-1.6, 1.6]) {
    sk.beam([a, h, z], [b, h, z], t * 0.7);
    sk.beam([a, h + 3.2, z], [b, h + 3.2, z], t * 0.5);
    const n = Math.round((b - a) / (far ? 7 : 4));
    for (let i = 0; i < n; i++) sk.beam([a + ((b - a) * i) / n, h + (i % 2 ? 3.2 : 0), z], [a + ((b - a) * (i + 1)) / n, h + (i % 2 ? 0 : 3.2), z], t * 0.35);
  }
  sk.set(ST.SHEET, shade(hex, 1.2));
  sk.box(w * 0.12, h - 1.9, 0, 4, 3, 3.4, 0);
  if (far) return;
  sk.set(ST.STEEL, 0x2a2e32);
  for (const x of [-0.8, 0.8]) sk.beam([w * 0.12 + x, h - 3.2, 0], [w * 0.12 + x * 0.4, h * 0.45, 0], 0.08);
  sk.set(ST.STEEL, 0x7a5a3a);
  sk.box(w * 0.12, h * 0.42, 0, 2.4, 1.2, 1.4, 0);
}

export function pylon(sk: Skin, h: number, hex: number): void {
  sk.set(ST.STEEL, hex);
  const e = (y: number) => 3.6 * (1 - y / h) ** 1.4 + 0.7;
  const rows = [0, 0.22, 0.42, 0.6, 0.76, 0.9, 1].map((f) => f * h);
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]])
    for (let i = 0; i + 1 < rows.length; i++) {
      const [p, q] = [rows[i], rows[i + 1]];
      const y0 = i ? p : -3;
      sk.beam([a * e(p), y0, b * e(p)], [a * e(q), q, b * e(q)], 0.42);
      if (a < 0) sk.beam([-e(p), p, b * e(p)], [e(q), q, b * e(q)], 0.24);
      if (b < 0) sk.beam([a * e(p), p, -e(p)], [a * e(q), q, e(q)], 0.24);
    }
  for (const [y, w] of [[0.62, 10], [0.76, 13], [0.9, 8.5]])
    for (const sd of [-1, 1]) {
      sk.beam([0, h * y, 0], [sd * w, h * y, 0], 0.4);
      sk.beam([0, h * y + 2, 0], [sd * w, h * y, 0], 0.24);
      sk.beam([sd * w, h * y, 0], [sd * w, h * y - 2.4, 0], 0.3);
    }
}

export function silos(sk: Skin, n: number, r: number, h: number, hex: number, far = false): void {
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * r * 2.08;
    sk.set(ST.CONC, shade(hex, 0.94 + 0.06 * (i % 2)));
    sk.turned(x, 0, [[r, -3], [r, h], [r * 0.9, h + 0.4], [0.01, h + 0.6]], far ? 10 : 16);
  }
  const L = n * r * 2.08;
  sk.set(ST.SHEET, shade(hex, 0.8));
  sk.box(0, h + 2.4, 0, L * 0.96, 3.8, r * 1.1, 8);
  sk.set(ST.CONC, shade(hex, 0.9));
  sk.box(-L / 2 - r * 0.7, h * 0.58, 0, r * 1.5, h * 1.16 + 6, r * 1.5);
}
