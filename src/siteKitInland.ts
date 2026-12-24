// What the inland kinds of works (worksInland.ts) are known by, drawn with the
// factory tiles like all goods of a yard (siteGoods.ts): cooling towers to
// drive through, kilns, silos, a roundhouse and its engines, timber, trees,
// the walls of ruins, rock. Each in its own frame, foot at 0, front +z.
// What of them is solid and how high they leave the way is in worksInlandShapes.ts.

import type { SmokeSource } from './industryParts';
import { stream } from './noise';
import { PIC } from './siteArt';
import { DRAW, HOT, heap, lattice } from './siteInside';
import type { Draw, Pen } from './siteInside';
import { chimney, coolingTower, towerShape } from './siteLandmarks';
import { shade } from './siteSkin';
import type { Skin, V } from './siteSkin';
import type { SiteEnv } from './siteShell';
import { ST } from './siteTiles';
import type { SiteGood } from './siteYard';
import { KILN_R, TOWER_FOOT, TOWER_LEGS, barnPosts, kilnPiers, partsOf, towerGates, towerRing } from './worksInlandShapes';

const pick = <T>(a: readonly T[], q: number): T => a[Math.min(a.length - 1, Math.floor(q * a.length))];
const box = (sk: Skin, t: number, hex: number, x: number, y: number, z: number, w: number, h: number, d: number, skip = 8) => sk.set(t, hex).box(x, y, z, w, h, d, skip);
const SNOW = 0xf2f6fa;
const TAU = Math.PI * 2;
const PALE = [0xc8c4b8, 0xbdb8aa, 0xd0cabb, 0xb8b6ae];
const LAMP = (env: SiteEnv): V | null => (env.night ? [2.6, 2, 1.2] : env.dull ? [1.5, 1.3, 1] : null);

/** A pitched roof along z over a rectangle: its two sheets, both faces, and gable ends closed by `end`. */
function pitched(sk: Skin, w: number, y: number, rise: number, d: number, tile: number, hex: number, under = 0): void {
  for (const s of [-1, 1]) {
    const p: V[] = [[s * w / 2, y, -d / 2], [s * w / 2, y, d / 2], [0, y + rise, d / 2], [0, y + rise, -d / 2]];
    sk.set(tile, hex).poly(p, [s * rise, w / 2, 0]);
    if (under) sk.set(ST.WOOD, under).poly(p.map(([a, b, c]): V => [a, b - 0.12, c]), [-s * rise, -w / 2, 0]);
  }
}

/** A heap as long as it likes: a ridge with a worn top, its ends sloping too. */
function ridge(sk: Skin, w: number, h: number, d: number, r: () => number, hex: number): void {
  const n = Math.max(3, Math.round(d / 4.5));
  const rows: [number, number][] = [[1, 0], [0.62, 0.5], [0.24, 0.9], [0, 1]];
  const e = Math.min(0.5, (w * 0.5) / d);
  const at: V[][] = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const end = Math.min(1, Math.min(t, 1 - t) / e);
    return rows.map(([k, y]) => [k * (w / 2) * (0.35 + 0.65 * end) * (0.92 + r() * 0.08), y * h * end * (0.86 + r() * 0.16), (t - 0.5) * d]);
  });
  const P = (i: number, j: number, s: number): V => [at[i][j][0] * s, at[i][j][1], at[i][j][2]];
  for (const s of [-1, 1])
    for (let i = 0; i < n; i++)
      for (let j = 0; j < 3; j++) {
        const [a, b, c, q] = [P(i, j, s), P(i + 1, j, s), P(i + 1, j + 1, s), P(i, j + 1, s)];
        sk.set(ST.RUBBLE, shade(hex, 0.82 + r() * 0.3)).poly([a, b, c], [s, 1, 0]);
        sk.poly([a, c, q], [s, 1, 0]);
      }
}

/** Two axles or two bogies, a frame and buffers: what every wagon stands on. */
function running(sk: Skin, w: number, d: number, hex: number): void {
  for (const z of [-d * 0.36, -d * 0.24, d * 0.24, d * 0.36]) for (const s of [-1, 1]) sk.set(ST.STEEL, 0x4a4442).tube([s * 0.7, 0.52, z], [s * 0.84, 0.52, z], 0.45, 0.45, 8, 1);
  for (const z of [-d * 0.3, d * 0.3]) for (const s of [-1, 1]) box(sk, ST.STEEL, 0x34312f, s * 1.02, 0.62, z, 0.2, 0.34, 2.4, 0);
  box(sk, ST.STEEL, hex, 0, 1.08, 0, w * 0.94, 0.26, d - 0.8, 0);
  for (const e of [-1, 1]) for (const x of [-0.85, 0.85]) sk.set(ST.STEEL, 0x2a2826).tube([x, 1.05, e * (d / 2 - 0.4)], [x, 1.05, e * (d / 2 - 0.02)], 0.17, 0.17, 6, 3);
}

/** Broken rock, corner by corner the same wherever it is asked for. */
const rough = (a: number, b: number, c: number): number => {
  const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

const INLAND: Record<string, Draw> = {
  // ---------------------------------------------------------------- power
  opentower({ sk }, i) {
    const [R0, H] = [towerRing(i), i.h];
    const hex = pick([0xb8b2a6, 0xaaa8a2, 0xc0bab0], (i.seed % 7) / 7);
    const seg = TOWER_LEGS * 2;
    const [ga, gb] = towerGates(i);
    // Its shell, from a stiff ring over the legs: outside, inside, and the lip between.
    const f = TOWER_FOOT / H;
    const R = R0 / towerShape(f);
    const rows = 11;
    const prof = Array.from({ length: rows + 1 }, (_, j): [number, number] => {
      const t = f + (1 - f) * (j / rows);
      return [R * towerShape(t), t * H];
    });
    sk.set(ST.CONC, hex).turned(0, 0, prof, seg);
    sk.set(ST.CONC, shade(hex, 0.62)).turned(0, 0, prof.map(([a, b]): [number, number] => [a - 0.5, b]).reverse(), seg);
    const lip = prof[rows][0];
    sk.set(ST.CONC, shade(hex, 1.12)).turned(0, 0, [[lip, H * 0.975], [lip + 0.5, H * 0.98], [lip + 0.5, H], [lip - 0.5, H], [lip - 0.5, H * 0.98]], seg);
    sk.set(ST.CONC, shade(hex, 0.9)).turned(0, 0, [[R0 - 0.75, TOWER_FOOT - 0.5], [R0 + 0.7, TOWER_FOOT - 0.5], [R0 + 0.7, TOWER_FOOT + 1], [prof[0][0] * 0.99, TOWER_FOOT + 1.4]], seg);
    sk.turned(0, 0, [[R0 - 0.75, TOWER_FOOT + 1], [R0 - 0.75, TOWER_FOOT - 0.5]], seg);
    // Dark streaks where the water ran, inside and out.
    for (let k = 0; k < seg; k++) {
      const a = ((k + 0.5) / seg) * TAU;
      const c = Math.cos(Math.PI / seg);
      sk.set(ST.CONC, shade(hex, 0.86));
      for (let j = 0; j < rows; j += 2) {
        const [p, q] = [prof[j], prof[Math.min(rows, j + 2)]];
        sk.beam([Math.sin(a) * p[0] * c, p[1], Math.cos(a) * p[0] * c], [Math.sin(a) * q[0] * c, q[1], Math.cos(a) * q[0] * c], 0.4);
      }
    }
    // Legs in pairs, crossing: none at the two gates, which have a portal of their own.
    for (let k = 0; k < TOWER_LEGS; k++) {
      const at = (e: number, y: number, r = R0): V => [Math.sin((e / TOWER_LEGS) * TAU) * r, y, Math.cos((e / TOWER_LEGS) * TAU) * r];
      if (k === ga || k === gb) {
        sk.set(ST.CONC, 0xe0b428);
        for (const e of [k - 0.02, k + 1.02]) sk.beam(at(e, -0.4), at(e, 2.2), 1.15);
        sk.set(ST.CONC, shade(hex, 0.94));
        for (const e of [k - 0.02, k + 1.02]) sk.beam(at(e, 2.2), at(e, TOWER_FOOT - 0.3), 1.1);
        continue;
      }
      sk.set(ST.CONC, shade(hex, 0.8));
      sk.beam(at(k + 0.04, -0.6, R0 + 0.3), at(k + 0.96, TOWER_FOOT - 0.3), 0.8);
      sk.beam(at(k + 0.96, -0.6, R0 + 0.3), at(k + 0.04, TOWER_FOOT - 0.3), 0.8);
      // A low wall between them holds the water.
      sk.set(ST.CONC, 0x8c8a82).beam(at(k, 0.45), at(k + 1, 0.45), 0.4, 0.9);
    }
  },
  coolingtower: ({ sk }, i) => coolingTower(sk, 0, 0, 0, i.h, i.w / 2 / 1.03, pick([0xb8b2a6, 0xaaa8a2, 0xc0bab0], (i.seed % 7) / 7)),
  bigstack: ({ sk }, i) => chimney(sk, 0, 0, 0, i.h, i.w / 2, { kind: 'concrete', hex: 0xb0aca2, seg: 16, rings: true }),
  // A chimney nobody has lit for years: its head gone, ivy up its foot.
  deadstack({ sk, dec, env }, i) {
    const R = i.w / 2;
    const hex = pick([0x9a5442, 0xa8664a, 0x8a4438], (i.seed % 7) / 7);
    sk.set(ST.BRICK, hex).turned(0, 0, [[R, -0.8], [R, 2.6], [R * 0.84, 3], [R * 0.6, i.h * 0.93]], 12);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU;
      const y = i.h * (0.93 + rough(k, i.seed % 97, 1) * 0.07);
      sk.set(ST.BRICK, shade(hex, 0.8 + rough(k, 2, 5) * 0.3)).box(Math.sin(a) * R * 0.52, (i.h * 0.9 + y) / 2, Math.cos(a) * R * 0.52, R * 0.32, y - i.h * 0.9, R * 0.3);
    }
    sk.set(ST.STEEL, 0x6a4a3a);
    for (const t of [0.3, 0.55, 0.78]) sk.turned(0, 0, [[R * (0.88 - t * 0.27), i.h * t], [R * (0.88 - t * 0.27), i.h * t + 0.25]], 12);
    void env;
    for (const [x, z] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) dec.set(0, 0xffffff).picture([x * (R + 0.12) - z * R * 0.8, -0.1, z * (R + 0.12) - x * R * 0.8], [z * R * 1.6, 0, x * R * 1.6], [0, 2.8, 0], [x, 0, z], PIC.IVY);
  },
  portal({ sk }, i, r) {
    // A gate of lattice over the lane, strings of insulators hanging from it, wires on to the next.
    const [a, h] = [i.w / 2 - 0.4, i.h];
    const hex = 0x8a9498;
    sk.set(ST.STEEL, hex);
    for (const s of [-1, 1]) {
      lattice(sk, s * a, 0, 0.8, 0.8, h);
      sk.beam([s * a, h, 0], [s * a, h + 2.6, 0], 0.16);
    }
    for (const y of [h - 1.2, h - 0.2]) for (const z of [-0.4, 0.4]) sk.beam([-a, y, z], [a, y, z], 0.13);
    const n = Math.round(i.w / 1.6);
    for (let k = 0; k < n; k++) for (const z of [-0.4, 0.4]) sk.beam([-a + (2 * a * k) / n, k % 2 ? h - 0.2 : h - 1.2, z], [-a + (2 * a * (k + 1)) / n, k % 2 ? h - 1.2 : h - 0.2, z], 0.07);
    for (const x of [-0.62, -0.42, 0.42, 0.62]) {
      sk.set(ST.STEEL, 0x7a3a2a);
      for (let q = 0; q < 4; q++) sk.tube([x * i.w * 0.7, h - 1.4 - q * 0.42, 0], [x * i.w * 0.7, h - 1.56 - q * 0.42, 0], 0.24, 0.16, 7, 3);
      sk.set(ST.STEEL, 0x26282a);
      const sag = 1.2 + r() * 0.5;
      for (const s of [-1, 1]) for (let q = 0; q < 3; q++) {
        const y = (t: number) => h - 3.1 - sag * (1 - (1 - t) ** 2);
        sk.beam([x * i.w * 0.7, y(q / 3), (s * i.d * q) / 6], [x * i.w * 0.7, y((q + 1) / 3), (s * i.d * (q + 1)) / 6], 0.05);
      }
    }
  },
  switchbay({ sk }, i, r) {
    // Transformers and breakers on their own plinths behind the lane.
    box(sk, ST.CONC, 0x9a968c, 0, 0.12, 0, i.w, 0.3, i.d);
    const n = Math.max(1, Math.floor(i.d / 7));
    for (let k = 0; k < n; k++) {
      const z = ((k + 0.5) / n - 0.5) * i.d;
      const big = k % 2 === 0;
      const hex = pick([0x6a7a74, 0x7a8a8c, 0x5f7068], r());
      const h = big ? 2.9 : 1.6;
      box(sk, ST.STEEL, hex, 0, 0.3 + h / 2, z, i.w * 0.5, h, 3.4);
      for (const s of [-1, 1]) for (let q = 0; q < 6; q++) box(sk, ST.STEEL, shade(hex, 0.85), s * i.w * 0.34, 0.3 + h * 0.46, z - 1.4 + q * 0.56, i.w * 0.16, h * 0.8, 0.12, 0);
      if (big) sk.set(ST.SEAM, hex).tube([0, h + 0.9, z - 1.4], [0, h + 0.9, z + 1.4], 0.4, 0.4, 8, 3);
      for (const o of [-1, 0, 1]) {
        sk.set(ST.STEEL, 0x7a3a2a).tube([o * 0.7, 0.3 + h, z], [o * 0.9, 1.5 + h, z], 0.2, 0.11, 7, 1);
        for (let q = 0; q < 3; q++) sk.tube([o * (0.74 + q * 0.05), 0.55 + h + q * 0.3, z], [o * (0.75 + q * 0.05), 0.62 + h + q * 0.3, z], 0.27, 0.27, 7, 3);
      }
    }
  },
  coalridge: ({ sk }, i, r) => ridge(sk, i.w, i.h, i.d, r, 0x34353a),
  ashridge: ({ sk }, i, r) => ridge(sk, i.w, i.h, i.d, r, 0x8e8c88),
  clinkerridge: ({ sk }, i, r) => ridge(sk, i.w, i.h, i.d, r, 0xa49e90),
  barkridge: ({ sk }, i, r) => ridge(sk, i.w, i.h, i.d, r, pick([0x7a4e30, 0xc09860], r())),
  beltbridge({ sk, env }, i) {
    // A closed belt gallery across the way on legs at its ends.
    const [a, y, b, H] = [i.w / 2, i.h, i.d / 2, 2.5];
    const hex = pick([0x8a9a94, 0x9a7a54, 0x7a8894, 0xa0603c], (i.seed % 100) / 100);
    for (const s of [-1, 1]) {
      const n = Math.max(2, Math.round(i.w / 6));
      for (let k = 0; k < n; k++) {
        const [u, v] = [-a + (i.w * k) / n, -a + (i.w * (k + 1)) / n];
        sk.set(ST.SHEET, shade(hex, k % 2 ? 0.96 : 1.04)).poly([[u, y, s * b], [v, y, s * b], [v, y + H, s * b], [u, y + H, s * b]], [0, 0, s]);
        sk.set(ST.WORKS, 0xffffff).poly([[u + 1.5, y + 1.1, s * (b + 0.03)], [v - 1.5, y + 1.1, s * (b + 0.03)], [v - 1.5, y + 1.9, s * (b + 0.03)], [u + 1.5, y + 1.9, s * (b + 0.03)]], [0, 0, s], [[k * 3, 0], [k * 3 + 0.8, 0], [k * 3 + 0.8, 0.2], [k * 3, 0.2]]);
      }
      for (const o of [-0.2, H]) sk.set(ST.STEEL, 0x565c60).beam([-a, y + o, s * b], [a, y + o, s * b], 0.2);
    }
    sk.set(ST.STEEL, 0x565c60).poly([[-a, y, -b], [a, y, -b], [a, y, b], [-a, y, b]], [0, -1, 0]);
    sk.set(ST.SEAM, env.snow ? SNOW : 0x7e8488);
    for (const s of [-1, 1]) sk.poly([[-a, y + H, s * (b + 0.2)], [a, y + H, s * (b + 0.2)], [a, y + H + 0.6, 0], [-a, y + H + 0.6, 0]], [0, 1, s * 0.4]);
    for (const e of [-1, 1]) sk.set(ST.SHEET, hex).poly([[e * a, y, -b], [e * a, y, b], [e * a, y + H, b], [e * a, y + H + 0.6, 0], [e * a, y + H, -b]], [e, 0, 0]);
    for (const p of partsOf(i) ?? []) {
      sk.set(ST.STEEL, 0x5c6468);
      for (const z of [-1, 1]) sk.beam([p.x, -0.4, z * 1.2], [p.x, y - 0.1, z * b * 0.8], 0.34);
      for (let q = 2; q < y - 1; q += 3) sk.beam([p.x, q, -1.1], [p.x, Math.min(y - 0.3, q + 3), 1.1], 0.14);
    }
  },
  // ---------------------------------------------------------------- foundry
  castpit({ sk }, i, r) {
    // A pit with a brick rim, moulds in it still glowing.
    const R = i.w / 2;
    sk.set(ST.BRICK, 0x5e4038).turned(0, 0, [[R, -0.3], [R, 0.85], [R - 0.55, 0.85], [R - 0.55, 0.05]], 16);
    sk.set(ST.RUBBLE, 0x3c3230).disc([0, 0.1, 0], [0, 1, 0], [1, 0, 0], R - 0.5, 14);
    for (let k = 0; k < 5; k++) {
      const a = k * 1.2566 + r();
      const [x, z] = [Math.cos(a) * R * 0.5, Math.sin(a) * R * 0.5];
      sk.set(ST.STEEL, 0x4a4240).tube([x, 0.1, z], [x, 0.75, z], R * 0.2, R * 0.18, 8);
      sk.glow = k % 2 ? HOT : [1.9, 0.7, 0.16];
      sk.set(ST.RUBBLE, 0xffb868).disc([x, 0.76, z], [0, 1, 0], [1, 0, 0], R * 0.16, 8);
      sk.glow = null;
    }
  },
  runner({ sk }, i, r) {
    // A trough of iron running to its moulds, bright at one end and duller on the way.
    const n = Math.max(2, Math.round(i.d / 5));
    for (const s of [-1, 1]) box(sk, ST.CONC, 0x4c4440, s * (i.w / 2 - 0.12), 0.2, 0, 0.24, 0.5, i.d);
    for (let k = 0; k < n; k++) {
      const t = k / n;
      sk.glow = [3.6 - t * 1.5, 1.9 - t * 1.2, 0.6 - t * 0.45];
      sk.set(ST.RUBBLE, 0xffc070).poly([[-i.w / 2 + 0.22, 0.44, (t - 0.5) * i.d], [i.w / 2 - 0.22, 0.44, (t - 0.5) * i.d], [i.w / 2 - 0.22, 0.44, (t + 1 / n - 0.5) * i.d], [-i.w / 2 + 0.22, 0.44, (t + 1 / n - 0.5) * i.d]], [0, 1, 0]);
      sk.glow = null;
      if (k % 2) box(sk, ST.STEEL, 0x2e2a28, 0, 0.62, (t + 0.5 / n - 0.5) * i.d + (r() - 0.5), i.w * 0.9, 0.1, 0.5, 0);
    }
  },
  flasks({ sk }, i, r) {
    // Iron moulding boxes stacked, empty.
    const n = Math.max(1, Math.round(i.h / 0.62));
    const across = Math.max(1, Math.round(i.w / 2.1));
    for (let x = 0; x < across; x++) {
      const m = Math.max(1, n - Math.floor(r() * 2.4));
      for (let k = 0; k < m; k++) {
        const [u, s] = [((x + 0.5) / across - 0.5) * i.w + (r() - 0.5) * 0.14, shade(pick([0x7a4a34, 0x6a4438, 0x5a4a44, 0x86543a], r()), 0.85 + r() * 0.3)];
        for (const z of [-1, 1]) box(sk, ST.STEEL, s, u, 0.31 + k * 0.62, z * (i.d / 2 - 0.08), i.w / across - 0.16, 0.56, 0.12, 0);
        for (const e of [-1, 1]) box(sk, ST.STEEL, shade(s, 0.85), u + e * (i.w / across / 2 - 0.14), 0.31 + k * 0.62, 0, 0.12, 0.56, i.d - 0.1, 0);
      }
    }
  },
  slagpot({ sk }, i) {
    // A pot of slag on its bogie, a crust on it that glows through the cracks.
    const R = i.w * 0.46;
    box(sk, ST.STEEL, 0x4a4442, 0, 0.5, 0, i.w * 0.8, 0.5, i.d);
    sk.set(ST.SEAM, 0x6a4e42).turned(0, 0, [[R * 0.4, 0.6], [R * 0.85, 1.1], [R, i.h], [R * 0.86, i.h], [R * 0.84, i.h - 0.2]], 14);
    sk.glow = [1.7, 0.6, 0.14];
    sk.set(ST.RUBBLE, 0xffa050).disc([0, i.h - 0.16, 0], [0, 1, 0], [1, 0, 0], R * 0.85, 12);
    sk.glow = null;
    for (let k = 0; k < 5; k++) box(sk, ST.RUBBLE, 0x3a3230, Math.cos(k * 1.7) * R * 0.45, i.h - 0.12, Math.sin(k * 1.7) * R * 0.45, R * 0.5, 0.1, R * 0.42, 0);
  },
  shaftfurnace({ sk, env }, i) {
    // A row of cupolas in a frame, charging deck on top, their taps aglow.
    const n = Math.max(1, Math.round(i.w / 6));
    const h = i.h;
    for (let k = 0; k < n; k++) {
      const x = ((k + 0.5) / n - 0.5) * i.w;
      const R = 1.7;
      sk.set(ST.SEAM, pick([0x7a5646, 0x6a4c40, 0x86604a], (k * 0.37 + i.seed * 0.01) % 1)).turned(x, 0, [[R, 1.6], [R, h * 0.86], [R * 0.7, h * 0.9], [R * 0.7, h]], 14);
      sk.set(ST.STEEL, 0x3e4244);
      for (let y = 3; y < h * 0.84; y += 2.6) sk.turned(x, 0, [[R + 0.09, y], [R + 0.09, y + 0.2]], 14);
      sk.set(ST.STEEL, 0x5a5250).turned(x, 0, [[R + 0.5, 2.8], [R + 0.7, 3.2], [R + 0.5, 3.6]], 14);
      for (const a of [-1, 1]) for (const b of [-1, 1]) box(sk, ST.STEEL, 0x4a4e50, x + a * 1.3, 0.8, b * 1.3, 0.34, 2, 0.34);
      sk.glow = HOT;
      box(sk, ST.STEEL, 0xffc070, x, 1.9, R + 0.04, 0.7, 0.6, 0.2, 0);
      sk.poly([[x - 0.25, 1.7, R + 0.1], [x + 0.25, 1.7, R + 0.1], [x + 0.25, 0.7, i.d / 2 - 0.2], [x - 0.25, 0.7, i.d / 2 - 0.2]], [0, 0.6, 0.6]);
      sk.glow = null;
      box(sk, ST.STEEL, 0x4e423a, x, 0.4, i.d / 2 - 0.3, 2, 1, 1, 0);
    }
    box(sk, ST.STEEL, env.snow ? SNOW : 0x6a6460, 0, h * 0.6, 0, i.w, 0.3, i.d * 0.96, 0);
    sk.set(ST.STEEL, 0xd8aa28);
    for (const s of [-1, 1]) sk.beam([-i.w / 2, h * 0.6 + 1.2, s * i.d * 0.47], [i.w / 2, h * 0.6 + 1.2, s * i.d * 0.47], 0.09);
    sk.set(ST.STEEL, 0x55504c);
    for (const s of [-1, 1]) for (const z of [-1, 1]) sk.beam([s * (i.w / 2 - 0.2), -0.3, z * i.d * 0.45], [s * (i.w / 2 - 0.2), h * 0.6, z * i.d * 0.45], 0.36);
  },
  // ---------------------------------------------------------------- cement
  bigsilo({ sk, env }, i) {
    const R = i.w / 2;
    const hex = shade(pick(PALE, (i.seed % 13) / 13), 0.95 + ((i.seed % 5) / 5) * 0.1);
    sk.set(ST.CONC, hex).turned(0, 0, [[R, -1.5], [R, i.h - 1.4]], 20);
    sk.set(ST.CONC, env.snow ? SNOW : shade(hex, 1.06)).turned(0, 0, [[R + 0.25, i.h - 1.4], [R + 0.25, i.h - 0.9], [R * 0.3, i.h + 0.2], [0.01, i.h + 0.3]], 20);
    // Dust has run down from the rim; bands of shuttering show.
    sk.set(ST.CONC, shade(hex, 0.86));
    for (let y = 5; y < i.h - 3; y += 6.5) sk.turned(0, 0, [[R + 0.03, y], [R + 0.03, y + 0.14]], 20);
    sk.set(ST.STEEL, 0x7a8084);
    for (const s of [-0.28, 0.28]) sk.beam([s, 0.5, R + 0.2], [s, i.h, R + 0.2], 0.07);
    for (let y = 1.2; y < i.h; y += 1.5) box(sk, ST.STEEL, 0x7a8084, 0, y, R + 0.2, 0.5, 0.06, 0.06, 0);
    box(sk, ST.SEAM, 0x9aa09c, 0, i.h + 1.3, 0, R * 0.9, 2.2, R * 0.9, 0);
  },
  kiln({ sk }, i) {
    // The long tube on its piers, tires and girth gear round it, the burner's glow at its lower end.
    const [h, L] = [i.h, i.d];
    const y = (z: number) => h + (z / L) * 1.3;
    const hex = pick([0xb0785a, 0xa8907a, 0x9a6e56], (i.seed % 11) / 11);
    const n = Math.max(3, Math.round(L / 9));
    for (let k = 0; k < n; k++) {
      const [a, b] = [(k / n - 0.5) * L, ((k + 1) / n - 0.5) * L];
      sk.set(ST.SEAM, shade(hex, 0.92 + rough(k, i.seed % 91, 3) * 0.18)).tube([0, y(a), a], [0, y(b), b], KILN_R, KILN_R, 18);
    }
    for (const z of kilnPiers(i)) {
      const top = y(z) - KILN_R - 0.25;
      sk.set(ST.STEEL, 0x565c60).tube([0, y(z), z - 0.5], [0, y(z), z + 0.5], KILN_R + 0.25, KILN_R + 0.25, 18, 3);
      box(sk, ST.CONC, 0xb8b2a4, 0, top / 2 - 0.4, z, 3, top + 0.1, 2.4);
      box(sk, ST.CONC, 0xc4beb0, 0, top - 0.25, z, 4.6, 0.7, 2.8, 0);
      sk.set(ST.STEEL, 0xe0b428).box(0, 0.9, z, 3.04, 0.9, 2.44, 12);
      for (const s of [-1, 1]) sk.set(ST.STEEL, 0x3e4448).tube([s * 1.7, top + 0.35, z - 0.6], [s * 1.7, top + 0.35, z + 0.6], 0.55, 0.55, 10, 3);
    }
    const g = kilnPiers(i)[Math.floor(kilnPiers(i).length / 2)] + 3;
    sk.set(ST.STEEL, 0x7a4a3a).tube([0, y(g), g - 0.35], [0, y(g), g + 0.35], KILN_R + 0.6, KILN_R + 0.6, 22, 3);
    // Hood and burner at the low end, the smoke chamber at the high one.
    box(sk, ST.SEAM, 0xa8a294, 0, y(-L / 2), -L / 2 - 0.4, 6.4, 6.6, 2.6, 0);
    box(sk, ST.SEAM, 0xb4aea0, 0, y(L / 2) + 0.4, L / 2 + 0.2, 6, 7.4, 2.6, 0);
    sk.glow = HOT;
    sk.set(ST.STEEL, 0xffb868).disc([0, y(-L / 2), -L / 2 - 1.74], [0, 0, -1], [1, 0, 0], 1.3, 12);
    sk.glow = [1.1, 0.42, 0.1];
    for (let k = 0; k < 2; k++) sk.tube([0, y(-L / 2 + 3), -L / 2 + 3 + k * 2.4], [0, y(-L / 2 + 3), -L / 2 + 4.4 + k * 2.4], KILN_R + 0.03, KILN_R + 0.03, 18);
    sk.glow = null;
  },
  preheat({ sk, env }, i) {
    // The tower over the kiln's upper end: open floors, a cyclone on each, room for a lorry between its legs.
    const [w, h, d] = [i.w, i.h, i.d];
    const hex = pick(PALE, (i.seed % 13) / 13);
    const F = 7;
    const n = Math.max(3, Math.round((h - F) / 6.4));
    const s = (h - F) / n;
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      box(sk, ST.CONC, hex, x * (w / 2 - 0.6), h / 2 - 0.4, z * (d / 2 - 0.6), 1.2, h + 0.8, 1.2);
      sk.set(ST.STEEL, 0xe0b428).box(x * (w / 2 - 0.6), 1.1, z * (d / 2 - 0.6), 1.24, 1.4, 1.24, 12);
    }
    for (let k = 0; k <= n; k++) {
      const y = F + k * s;
      sk.set(ST.CONC, env.snow && k === n ? SNOW : shade(hex, 0.92)).box(0, y + 0.25, 0, w, 0.5, d, 0);
      sk.set(ST.STEEL, 0xd8aa28);
      for (const q of [-1, 1]) {
        sk.beam([-w / 2, y + 1.6, q * d * 0.495], [w / 2, y + 1.6, q * d * 0.495], 0.08);
        sk.beam([q * w * 0.495, y + 1.6, -d / 2], [q * w * 0.495, y + 1.6, d / 2], 0.08);
      }
      if (k === n) break;
      const e = k % 2 ? 1 : -1;
      const R = w * 0.25;
      sk.set(ST.SEAM, shade(0xc8c2b2, 0.94 + (k % 3) * 0.05)).turned(e * w * 0.2, 0, [[0.5, y + 0.6], [R, y + s * 0.45], [R, y + s * 0.8], [R * 0.5, y + s * 0.94], [R * 0.5, y + s]], 14);
      sk.set(ST.SEAM, 0xa89a88).tube([e * w * 0.2, y + s * 0.7, 0], [-e * w * 0.24, y + s + 0.6, 0], R * 0.4, R * 0.4, 9);
      sk.set(ST.STEEL, 0x7a8084).beam([-e * w * 0.42, y + 0.5, d * 0.5], [e * w * 0.42, y + s + 0.4, d * 0.5], 0.7, 0.16);
    }
    sk.set(ST.SEAM, 0xb8b2a2).tube([-w * 0.32, F, -d * 0.36], [-w * 0.32, h + 7, -d * 0.36], 1, 1, 12, 1);
  },
  // ---------------------------------------------------------------- mills
  skybridge({ sk, env }, i) {
    // A closed footbridge between two mills, a storey up or more.
    const [a, b, H] = [i.w / 2, i.d / 2, i.h];
    const brick = i.seed % 3 !== 0;
    const hex = pick(brick ? [0x9a5444, 0xa8664a, 0x8a4c40] : [0x6a7a74, 0x7a6a5a], (i.seed % 17) / 17);
    for (const s of [-1, 1]) {
      sk.set(brick ? ST.BRICK : ST.SHEET, hex).poly([[-a, 0, s * b], [a, 0, s * b], [a, H, s * b], [-a, H, s * b]], [0, 0, s]);
      const n = Math.max(2, Math.round(i.w / 2.6));
      for (let k = 0; k < n; k++) {
        const x = ((k + 0.5) / n - 0.5) * i.w;
        sk.set(ST.WORKS, 0xffffff).poly([[x - 0.8, H * 0.34, s * (b + 0.04)], [x + 0.8, H * 0.34, s * (b + 0.04)], [x + 0.8, H * 0.82, s * (b + 0.04)], [x - 0.8, H * 0.82, s * (b + 0.04)]], [0, 0, s], [[k * 3, 0], [k * 3 + 0.4, 0], [k * 3 + 0.4, 0.4], [k * 3, 0.4]]);
      }
      sk.set(ST.STEEL, 0x4a5054).beam([-a, -0.1, s * b], [a, -0.1, s * b], 0.34);
    }
    sk.set(ST.STEEL, 0x4e4844).poly([[-a, 0, -b], [a, 0, -b], [a, 0, b], [-a, 0, b]], [0, -1, 0]);
    sk.set(ST.SLATE, env.snow ? SNOW : 0x5a5a60);
    for (const s of [-1, 1]) sk.poly([[-a, H, s * (b + 0.25)], [a, H, s * (b + 0.25)], [a, H + 1.1, 0], [-a, H + 1.1, 0]], [0, 1, s * 0.6]);
  },
  // ---------------------------------------------------------------- timber
  plankstack({ sk, env }, i, r) {
    // Sawn boards on stickers to dry, a few sheets of iron on top against the rain.
    const n = Math.max(2, Math.round(i.h / 0.95));
    const hex = pick([0xd0a468, 0xc09258, 0xdcb880, 0xa88a6a], r());
    const t = (i.h - 0.3) / n;
    for (let k = 0; k < n; k++) {
      sk.set(ST.WOOD, shade(hex, 0.86 + r() * 0.24)).box((r() - 0.5) * 0.12, 0.32 + (k + 0.45) * t, (r() - 0.5) * 0.1, i.w * 0.97, t * 0.84, i.d * 0.96, k ? 0 : 0);
    }
    for (const x of [-0.38, 0, 0.38]) box(sk, ST.WOOD, 0x6a4c34, x * i.w, i.h / 2, 0, 0.14, i.h - 0.1, i.d * 0.98, 12);
    if (r() < 0.55) sk.set(ST.SEAM, env.snow ? SNOW : pick([0x8a5a44, 0x7e8488], r())).poly([[-i.w * 0.54, i.h + 0.1, -i.d * 0.62], [i.w * 0.54, i.h + 0.1, -i.d * 0.62], [i.w * 0.54, i.h + 0.4, i.d * 0.62], [-i.w * 0.54, i.h + 0.4, i.d * 0.62]], [0, 1, 0]);
    else if (env.snow) box(sk, ST.CONC, SNOW, 0, i.h + 0.06, 0, i.w, 0.16, i.d, 8);
  },
  logwall({ sk, env }, i, r) {
    // Round timber, butt ends to the way, between stakes.
    const R = 0.42;
    const rows = Math.max(2, Math.round(i.h / (R * 1.74)));
    for (let y = 0; y < rows; y++) {
      const n = Math.max(1, Math.floor(i.d / (R * 2.04)) - y);
      // (The dark between the logs.)
      if (n > 2) box(sk, ST.WOOD, 0x4a3828, 0, R + y * R * 1.74, 0, i.w - 1.7, R * 1.76, (n - 1) * R * 2.04, y < rows - 1 ? 12 : 8);
      for (let k = 0; k < n; k++) {
        const z = (k - (n - 1) / 2) * R * 2.04;
        const [o, f, b] = [(r() - 0.5) * 0.7, 0.8 + r() * 0.2, shade(pick([0x7a5a3e, 0x6a4a34, 0x8a6a4a], r()), 0.85 + r() * 0.3)];
        const Y = R + y * R * 1.74;
        const [a, e] = [-i.w / 2 + 0.4 + o, i.w / 2 - 0.4 + o];
        // (Those within the pile show their ends only.)
        if (y === rows - 1 || k === 0 || k === n - 1) sk.set(ST.WOOD, b).tube([a, Y, z], [e, Y, z], R * f, R * f, 7);
        for (const [x, s] of [[a, -1], [e, 1]] as const) sk.set(ST.WOOD, shade(0xd8b07a, 0.8 + r() * 0.3)).disc([x, Y, z], [s, 0, 0], [0, 0, 1], R * f, 7);
      }
    }
    sk.set(ST.STEEL, 0x5a4a3c);
    for (const x of [-0.3, 0.3]) for (const s of [-1, 1]) sk.beam([x * i.w, -0.3, s * i.d * 0.5], [x * i.w, i.h * 0.9, s * i.d * 0.5], 0.2);
    if (env.snow) box(sk, ST.CONC, SNOW, 0, i.h * 0.98, 0, i.w * 0.9, 0.16, Math.max(0.8, i.d - rows * R * 2), 8);
  },
  lograft({ sk }, i, r) {
    // Logs afloat, lying this way and that behind a boom.
    const n = Math.round((i.w * i.d) / 9);
    for (let k = 0; k < n; k++) {
      const [x, z, a, L] = [(r() - 0.5) * (i.w - 5), (r() - 0.5) * (i.d - 5), (r() - 0.5) * 0.9 + (k % 5 ? 0 : 1.2), 3 + r() * 1.6];
      sk.set(ST.WOOD, shade(0x7a5a3e, 0.8 + r() * 0.4)).tube([x - Math.cos(a) * L / 2, 0.02, z - Math.sin(a) * L / 2], [x + Math.cos(a) * L / 2, 0.02, z + Math.sin(a) * L / 2], 0.34, 0.3, 6, 3);
    }
  },
  polebarn({ sk, env }, i, r) {
    const [w, h, d] = [i.w, i.h, i.d];
    const rise = w * 0.2;
    const hex = env.snow ? SNOW : pick([0x8a4a3a, 0x7a7e80, 0x5f7a68], r());
    pitched(sk, w + 1.2, h - 0.1, rise, d + 1, ST.SEAM, hex, 0x6a5038);
    const posts = barnPosts(i);
    for (const [x, z] of posts) {
      box(sk, ST.WOOD, 0x7a5a3e, x, h / 2 - 0.2, z, 0.42, h + 0.2, 0.42, 12);
      sk.set(ST.STEEL, 0xe8e4d8).box(x, 1, z, 0.46, 0.8, 0.46, 12);
      sk.set(ST.WOOD, 0x6e5036).beam([x, h - 1.6, z], [x - Math.sign(x) * 1.6, h - 0.1, z], 0.2);
    }
    for (const z of new Set(posts.map((p) => p[1]))) {
      sk.set(ST.WOOD, 0x6e5036).beam([-w / 2 + 0.6, h - 0.1, z], [w / 2 - 0.6, h - 0.1, z], 0.3, 0.36);
      sk.beam([0, h, z], [0, h + rise - 0.3, z], 0.24);
      for (const s of [-1, 1]) sk.beam([s * w * 0.25, h, z], [0, h + rise * 0.8, z], 0.16), sk.beam([s * w * 0.25, h, z], [s * w * 0.25, h + rise * 0.45, z], 0.16);
    }
    for (const s of [-1, 1]) sk.set(ST.WOOD, 0x6e5036).beam([s * (w / 2 - 1), h - 0.3, -d / 2], [s * (w / 2 - 1), h - 0.3, d / 2], 0.26, 0.34);
    for (const e of [-1, 1]) sk.set(ST.WOOD, 0x8a6a4c).poly([[-w / 2, h, e * d * 0.5], [w / 2, h, e * d * 0.5], [0, h + rise - 0.1, e * d * 0.5]], [0, 0, e]), sk.poly([[-w / 2, h, e * d * 0.5], [w / 2, h, e * d * 0.5], [0, h + rise - 0.1, e * d * 0.5]], [0, 0, -e]);
  },
  // ---------------------------------------------------------------- green things
  spruce({ sk, env }, i, r) {
    const hex = pick([0x35523a, 0x2f4a36, 0x40583a], r());
    const h = i.h;
    sk.set(ST.WOOD, 0x5e4632).tube([0, -0.4, 0], [0, h * 0.3, 0], 0.26, 0.2, 6);
    const n = 4;
    for (let k = 0; k < n; k++) {
      const [y, R] = [h * (0.13 + k * 0.2), h * 0.21 * (1 - k * 0.2)];
      const turn = r() * 2;
      const top: V = [0, y + h * 0.34, 0];
      for (let q = 0; q < 7; q++) {
        const p = (e: number): V => [Math.cos((e / 7) * TAU + turn) * R * (e % 2 ? 1 : 0.86), y - (e % 2 ? 0.25 : 0), Math.sin((e / 7) * TAU + turn) * R * (e % 2 ? 1 : 0.86)];
        const [a, b] = [p(q), p((q + 1) % 7)];
        sk.set(ST.RUBBLE, env.snow && (q + k) % 2 ? 0xdfe8ea : shade(hex, 0.8 + r() * 0.4)).poly([a, b, top], [a[0] + b[0], R, a[2] + b[2]]);
      }
    }
  },
  parktree: (q, i, r) => DRAW.tree(q, i, r),
  birchtree: (q, i, r) => DRAW.birch(q, i, r),
  hedge({ sk, env }, i, r) {
    const n = Math.max(1, Math.round(i.w / 3));
    for (let k = 0; k < n; k++) sk.set(ST.RUBBLE, shade(env.bare ? 0x6a5a44 : 0x46603a, 0.86 + r() * 0.28)).box(((k + 0.5) / n - 0.5) * i.w, i.h / 2, 0, i.w / n, i.h * (0.94 + r() * 0.1), i.d);
    if (env.snow) box(sk, ST.CONC, SNOW, 0, i.h, 0, i.w, 0.14, i.d * 1.04);
  },
  roundisle(q, i, r) {
    // The middle of a roundabout: a low green mound in a stone ring, trees or the works' own monument on it.
    const { sk, env } = q;
    const R = i.w / 2;
    for (let k = 0; k < 24; k++) {
      const p = (e: number, a: number, y: number): V => [Math.cos((e / 24) * TAU) * a, y, Math.sin((e / 24) * TAU) * a];
      sk.set(ST.CONC, k % 2 ? 0xe4e0d4 : 0xb8443a);
      sk.poly([p(k, R, -0.2), p(k + 1, R, -0.2), p(k + 1, R, 0.36), p(k, R, 0.36)], p(k + 0.5, 1, 0));
      sk.set(ST.CONC, 0xd8d4c8).poly([p(k, R, 0.36), p(k + 1, R, 0.36), p(k + 1, R - 0.6, 0.36), p(k, R - 0.6, 0.36)], [0, 1, 0]);
    }
    const g = env.snow ? 0xe8eef2 : 0x5f7a42;
    sk.set(ST.RUBBLE, g).turned(0, 0, [[R - 0.55, 0.3], [R * 0.55, 0.95], [0.01, 1.2]], 20);
    if (i.seed % 2) {
      // A gear wheel stood on edge.
      const W = Math.min(4.2, R * 0.45);
      sk.set(ST.CONC, 0xcfcac0).box(0, 1.3, 0, 3, 1.2, 2);
      sk.set(ST.STEEL, 0xb0603a);
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * TAU;
        const c = (e: number, o: number): V => [Math.cos(e) * o, 1.8 + W + Math.sin(e) * o, 0];
        sk.beam(c(a, W), c(a + TAU / 16, W), 0.7, 0.5);
        sk.beam(c(a, W), c(a, W + 0.6), 0.6, 0.4);
        if (k % 4 === 0) sk.beam(c(a, 0.4), c(a, W), 0.4, 0.4);
      }
    } else for (const [x, z, h] of [[0, 0, 7], [R * 0.4, R * 0.16, 5.4], [-R * 0.34, R * 0.3, 5.8], [-0.1 * R, -R * 0.42, 5]]) {
      const c = q.dec;
      c.at(i.x + x * Math.cos(i.rot) + z * Math.sin(i.rot), i.y + 0.7, i.z - x * Math.sin(i.rot) + z * Math.cos(i.rot), i.rot);
      DRAW.tree(q, { ...i, h }, r);
      c.at(i.x, i.y, i.z, i.rot);
    }
  },
  flags({ sk }, i, r) {
    const hex = pick([0x2f6fa0, 0xc0502e, 0x3f8a5a, 0xd8a030], r());
    for (const k of [-1, 0, 1]) {
      const x = k * i.w * 0.4;
      sk.set(ST.PANEL, 0xe4e6e4).tube([x, -0.2, 0], [x, i.h, 0], 0.11, 0.07, 6, 1);
      for (const n of [-1, 1]) sk.set(ST.PANEL, k ? hex : 0xe8e8e2).poly([[x + 0.1, i.h - 2.4, 0], [x + 1, i.h - 2.55, 0.35], [x + 1, i.h - 0.35, 0.35], [x + 0.1, i.h - 0.2, 0]], [0, 0, n]), sk.poly([[x + 1, i.h - 2.55, 0.35], [x + 2, i.h - 2.4, 0.05], [x + 2, i.h - 0.2, 0.05], [x + 1, i.h - 0.35, 0.35]], [0, 0, n]);
    }
  },
  // ---------------------------------------------------------------- ruins
  shellwall(q, i, r) {
    // What is left of a hall's long wall: piers, arched windows with the sky in them, a torn top.
    const { sk, dec, env } = q;
    const n = Math.max(1, Math.round(i.w / 3.8));
    const s = i.w / n;
    const hex = pick([0x9a5a48, 0xa86a50, 0x8a5044, 0xb07a58], (i.seed % 100) / 100);
    const T = 0.8;
    let a = i.h * (0.72 + r() * 0.28);
    for (let k = 0; k < n; k++) {
      const [u0, u1] = [-i.w / 2 + k * s, -i.w / 2 + (k + 1) * s];
      const b = Math.max(2.6, Math.min(i.h, a + (r() - 0.5) * i.h * 0.5));
      const tone = shade(hex, 0.9 + r() * 0.2);
      const m = (u0 + u1) / 2;
      const [w, sill, head] = [s * 0.27, 1.5, Math.min(a, b) - 1.1];
      const open = head > 3.4;
      const top = (u: number) => a + ((b - a) * (u - u0)) / s;
      for (const n of [-1, 1]) {
        const z = (n * T) / 2;
        const f = (p: [number, number][]) => sk.set(ST.BRICK, tone).poly(p.map(([x, y]): V => [x, y, z]), [0, 0, n]);
        if (!open) f([[u0, -0.5], [u1, -0.5], [u1, b], [u0, a]]);
        else {
          f([[u0, -0.5], [m - w, -0.5], [m - w, top(m - w)], [u0, a]]);
          f([[m + w, -0.5], [u1, -0.5], [u1, b], [m + w, top(m + w)]]);
          f([[m - w, -0.5], [m + w, -0.5], [m + w, sill], [m - w, sill]]);
          f([[m - w, head - 0.5], [m, head], [m, top(m)], [m - w, top(m - w)]]);
          f([[m, head], [m + w, head - 0.5], [m + w, top(m + w)], [m, top(m)]]);
        }
        sk.set(ST.BRICK, shade(tone, 0.8)).box(u0, Math.min(a, b) * 0.4, n * (T / 2 + 0.14), 0.7, Math.min(a, b) * 0.8 + 0.5, 0.3, 8);
      }
      if (open) {
        sk.set(ST.BRICK, shade(tone, 0.7));
        for (const e of [-1, 1]) sk.poly([[m + e * w, sill, -T / 2], [m + e * w, sill, T / 2], [m + e * w, head - 0.5, T / 2], [m + e * w, head - 0.5, -T / 2]], [-e, 0, 0]);
        sk.set(ST.CONC, env.snow ? SNOW : 0xb0a898).box(m, sill, 0, w * 2 + 0.2, 0.16, T + 0.2, 0);
      }
      sk.set(env.snow ? ST.CONC : ST.RUBBLE, env.snow ? SNOW : shade(tone, 0.75)).poly([[u0, a, -T / 2], [u1, b, -T / 2], [u1, b, T / 2], [u0, a, T / 2]], [0, 1, 0]);
      for (const [u, y, e] of [[u0, a, -1], [u1, b, 1]] as const) if (k === (e < 0 ? 0 : n - 1)) sk.set(ST.BRICK, shade(tone, 0.8)).poly([[u, -0.5, -T / 2], [u, -0.5, T / 2], [u, y, T / 2], [u, y, -T / 2]], [e, 0, 0]);
      if (r() < 0.5) {
        const g = r() < 0.5 ? 1 : -1;
        const H = Math.min(a, b) * (0.55 + r() * 0.35);
        dec.set(0, 0xffffff).picture([u0 - 0.4, -0.1, g * (T / 2 + 0.34)], [s * 0.9, 0, 0], [0, H, 0], [0, 0, g], r() < 0.5 ? PIC.IVY : PIC.IVY2);
      }
      if (r() < 0.4) {
        const [o, e] = [sk, r() < 0.5 ? 1 : -1];
        for (let c = 0; c < 4; c++) box(o, ST.RUBBLE, shade(hex, 0.7 + r() * 0.4), m + (r() - 0.5) * s, 0.2, e * (T / 2 + 0.3 + r() * 0.5), 0.5 + r() * 0.6, 0.4 + r() * 0.3, 0.4 + r() * 0.5);
      }
      a = b;
    }
  },
  shellarch({ sk, dec, env }, i) {
    // A gable end with its gate, the wall above it broken off.
    const [a, T] = [i.w / 2, 1];
    const g = a - 2.2;
    const hex = pick([0x9a5a48, 0xa86a50, 0x8a5044, 0xb07a58], (i.seed % 100) / 100);
    const H = i.h;
    const arch = (t: number): [number, number] => [g * Math.cos(t), 5.6 + 1.5 * Math.sin(t)];
    const tops: [number, number][] = [[-a, H * 0.7], [-a * 0.5, H * 0.95], [-a * 0.1, H], [a * 0.35, H * 0.8], [a * 0.6, H * 0.86], [a, H * 0.6]];
    const top = (x: number) => {
      const k = Math.max(1, tops.findIndex((p) => p[0] >= x - 1e-6));
      const [p, q] = [tops[k - 1], tops[k]];
      return p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0]);
    };
    for (const n of [-1, 1]) {
      const f = (p: [number, number][], c = 1) => sk.set(ST.BRICK, shade(hex, c)).poly(p.map(([x, y]): V => [x, y, (n * T) / 2]), [0, 0, n]);
      for (const s of [-1, 1]) f([[s * a, -0.5], [s * g, -0.5], [s * g, top(s * g)], [s * a, top(s * a)]]);
      for (let k = 0; k < 8; k++) {
        const [p, q] = [arch((k / 8) * Math.PI), arch(((k + 1) / 8) * Math.PI)];
        f([q, p, [p[0], top(p[0])], [q[0], top(q[0])]]);
      }
      for (const s of [-1, 1]) sk.set(ST.CONC, 0xb8b0a0).box(s * (g + 0.5), 2.8, n * (T / 2 + 0.06), 1, 6, 0.2, 8);
      dec.set(0, 0xffffff).picture([-a, -0.1, n * (T / 2 + 0.2)], [2.4, 0, 0], [0, H * 0.6, 0], [0, 0, n], PIC.IVY);
    }
    for (let k = 0; k < 8; k++) {
      const [p, q] = [arch((k / 8) * Math.PI), arch(((k + 1) / 8) * Math.PI)];
      sk.set(ST.BRICK, shade(hex, 0.7)).poly([[p[0], p[1], -T / 2], [q[0], q[1], -T / 2], [q[0], q[1], T / 2], [p[0], p[1], T / 2]], [-p[0], -1, 0]);
    }
    for (const s of [-1, 1]) {
      sk.set(ST.BRICK, shade(hex, 0.75)).poly([[s * g, -0.5, -T / 2], [s * g, -0.5, T / 2], [s * g, 5.6, T / 2], [s * g, 5.6, -T / 2]], [-s, 0, 0]);
      sk.poly([[s * a, -0.5, -T / 2], [s * a, -0.5, T / 2], [s * a, top(s * a), T / 2], [s * a, top(s * a), -T / 2]], [s, 0, 0]);
    }
    for (let k = 1; k < tops.length; k++) sk.set(ST.RUBBLE, env.snow ? SNOW : shade(hex, 0.75)).poly([[...tops[k - 1], -T / 2], [...tops[k], -T / 2], [...tops[k], T / 2], [...tops[k - 1], T / 2]] as V[], [0, 1, 0]);
  },
  stump({ sk }, i) {
    // A pier of a roof that is gone, its iron sticking out.
    box(sk, ST.CONC, 0x8e8a80, 0, i.h / 2 - 0.2, 0, i.w, i.h + 0.4, i.d);
    sk.set(ST.STEEL, 0x7a4a34);
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) sk.beam([x * i.w * 0.3, i.h - 0.1, z * i.d * 0.3], [x * i.w * 0.42, i.h + 0.9, z * i.d * 0.3], 0.06);
  },
  // ---------------------------------------------------------------- railway
  track({ sk }, i) {
    // Rails sunk almost flush, sleepers showing between them.
    const [L, G] = [i.d, 0.72];
    const n = Math.round(L / 1.3);
    sk.set(ST.WOOD, 0x4e4238);
    for (let k = 0; k < n; k++) {
      const z = ((k + 0.5) / n - 0.5) * L;
      sk.poly([[-1.3, 0.055, z - 0.14], [1.3, 0.055, z - 0.14], [1.3, 0.055, z + 0.14], [-1.3, 0.055, z + 0.14]], [0, 1, 0]);
    }
    for (const s of [-1, 1]) {
      sk.set(ST.STEEL, 0xa8a49c).poly([[s * G - 0.05, 0.1, -L / 2], [s * G + 0.05, 0.1, -L / 2], [s * G + 0.05, 0.1, L / 2], [s * G - 0.05, 0.1, L / 2]], [0, 1, 0]);
      for (const o of [-1, 1]) sk.set(ST.STEEL, 0x6a4a3a).poly([[s * G + o * 0.05, 0.02, -L / 2], [s * G + o * 0.05, 0.02, L / 2], [s * G + o * 0.05, 0.1, L / 2], [s * G + o * 0.05, 0.1, -L / 2]], [o, 0, 0]);
    }
  },
  buffer({ sk }, i) {
    sk.set(ST.STEEL, 0x6a4a3a);
    for (const s of [-1, 1]) sk.beam([s * 0.72, 0, -i.d / 2], [s * 0.72, 1.1, i.d / 2 - 0.3], 0.18), sk.beam([s * 0.72, 0, i.d / 2 - 0.3], [s * 0.72, 1.3, i.d / 2 - 0.3], 0.2);
    for (let k = 0; k < 5; k++) box(sk, ST.STEEL, k % 2 ? 0xe4e0d8 : 0xb8342a, (k - 2) * i.w * 0.2, 1.05, i.d / 2 - 0.12, i.w * 0.2, 0.5, 0.24, 0);
  },
  boxcar({ sk, env }, i, r) {
    const hex = pick([0x7a3a2c, 0x5a6a5e, 0x8a5a3a, 0x4e5a68, 0x6a4438], r());
    running(sk, i.w, i.d, 0x3a3634);
    const [w, L, h] = [i.w, i.d - 1, i.h];
    box(sk, r() < 0.6 ? ST.WOOD : ST.SHEET, hex, 0, 1.2 + (h - 1.7) / 2, 0, w, h - 1.7, L, 12);
    for (const s of [-1, 1]) {
      box(sk, ST.SHEET, shade(hex, 0.78), s * (w / 2 + 0.05), 1.25 + (h - 2) / 2, 0, 0.1, h - 2.1, 2.6, 0);
      for (const z of [-0.5, -0.25, 0.25, 0.5]) sk.set(ST.STEEL, shade(hex, 0.6)).box(s * (w / 2 + 0.03), 1.2 + (h - 1.8) / 2, z * L * 0.98, 0.1, h - 1.8, 0.14, 0);
    }
    sk.set(ST.SEAM, env.snow ? SNOW : 0x6a6a68);
    for (const s of [-1, 1]) sk.poly([[s * (w / 2 + 0.1), h - 0.52, -L / 2], [s * (w / 2 + 0.1), h - 0.52, L / 2], [0, h, L / 2], [0, h, -L / 2]], [s * 0.4, 1, 0]);
    for (const e of [-1, 1]) sk.set(ST.WOOD, shade(hex, 0.9)).poly([[-w / 2, h - 0.52, (e * L) / 2], [w / 2, h - 0.52, (e * L) / 2], [0, h, (e * L) / 2]], [0, 0, e]);
  },
  tankcar({ sk }, i, r) {
    running(sk, i.w, i.d, 0x34383a);
    const hex = pick([0x2e3234, 0xc8c4b8, 0x8a3a2a, 0x4a6a7a], r());
    const [R, y, L] = [i.w * 0.44, 1.35 + i.w * 0.44, i.d - 1.6];
    sk.set(ST.SEAM, hex).tube([0, y, -L / 2], [0, y, L / 2], R, R, 14, 3);
    sk.set(ST.STEEL, shade(hex, 0.7));
    for (const z of [-0.36, -0.12, 0.12, 0.36]) sk.tube([0, y, z * L - 0.08], [0, y, z * L + 0.08], R + 0.04, R + 0.04, 14);
    sk.tube([0, y + R * 0.9, 0], [0, y + R + 0.5, 0], 0.5, 0.5, 9, 1);
    box(sk, ST.STEEL, 0xd8aa28, 0, y + R + 0.12, 0, 0.7, 0.06, L * 0.7, 0);
  },
  hoppercar({ sk }, i, r) {
    running(sk, i.w, i.d, 0x3a3634);
    const hex = pick([0x6a4a3a, 0x5a5e60, 0x7a6a4a], r());
    const [w, L, h] = [i.w / 2, i.d / 2 - 0.6, i.h - 0.3];
    for (const s of [-1, 1]) {
      sk.set(ST.SHEET, hex).poly([[s * w * 0.6, 1.2, -L * 0.8], [s * w * 0.6, 1.2, L * 0.8], [s * w, 2.1, L], [s * w, 2.1, -L]], [s, -0.4, 0]);
      sk.poly([[s * w, 2.1, -L], [s * w, 2.1, L], [s * w, h, L], [s * w, h, -L]], [s, 0, 0]);
      for (let k = -3; k <= 3; k++) box(sk, ST.STEEL, shade(hex, 0.75), s * (w + 0.05), (2.1 + h) / 2, (k / 3) * L * 0.96, 0.12, h - 2, 0.14, 0);
    }
    for (const e of [-1, 1]) sk.set(ST.SHEET, shade(hex, 0.9)).poly([[-w, 1.3, e * L * 0.9], [w, 1.3, e * L * 0.9], [w, h, e * L], [-w, h, e * L]], [0, 0, e]);
    const load = pick([0x34353a, 0x9a8a72, 0x7a5a44], r());
    for (const s of [-1, 1]) sk.set(ST.RUBBLE, load).poly([[s * w * 0.95, h - 0.1, -L * 0.98], [s * w * 0.95, h - 0.1, L * 0.98], [0, h + 0.35, L * 0.8], [0, h + 0.35, -L * 0.8]], [s * 0.3, 1, 0]);
  },
  loco({ sk, env }, i, r) {
    // A shunter: long bonnet, a cab with glass all round, stripes at its ends.
    const [w, L] = [i.w, i.d];
    const hex = pick([0xb84a2a, 0x2f6a5a, 0x3a5a8a, 0xc8922a], r());
    running(sk, w, L, 0x2e3032);
    box(sk, ST.STEEL, shade(hex, 0.8), 0, 1.45, 0, w, 0.5, L - 0.8, 0);
    box(sk, ST.PANEL, hex, 0, 2.35, L * 0.14, w * 0.66, 1.4, L * 0.56, 0);
    box(sk, ST.PANEL, hex, 0, 2.6, -L * 0.28, w * 0.94, 1.9, L * 0.24, 0);
    box(sk, ST.STEEL, 0x1a242c, 0, 3.1, -L * 0.28, w * 0.97, 0.75, L * 0.21, 12);
    box(sk, ST.SEAM, env.snow ? SNOW : shade(hex, 0.7), 0, 3.66, -L * 0.28, w, 0.18, L * 0.28, 0);
    sk.set(ST.STEEL, 0x3a3c3e).tube([0, 3, L * 0.26], [0, 3.8, L * 0.26], 0.22, 0.22, 8, 1);
    for (const e of [-1, 1]) for (let k = 0; k < 6; k++) box(sk, ST.STEEL, k % 2 ? 0x1e2022 : 0xe8b428, (k - 2.5) * w * 0.16, 1.45, e * (L / 2 - 0.36), w * 0.16, 0.6, 0.1, 0);
    sk.glow = LAMP(env);
    for (const x of [-0.8, 0.8]) box(sk, ST.PANEL, 0xfff0c8, x, 2, L / 2 - 0.36, 0.3, 0.3, 0.14, 0);
    sk.glow = null;
  },
  turntable({ sk }, i) {
    // A round pit with a bridge across it that turns the engines (one stands on it).
    const R = i.w / 2;
    sk.set(ST.CONC, 0xa8a296).turned(0, 0, [[R, -0.3], [R, 0.75], [R - 0.7, 0.75], [R - 0.7, 0.04]], 24);
    sk.set(ST.RUBBLE, 0x3e3c3a).disc([0, 0.05, 0], [0, 1, 0], [1, 0, 0], R - 0.6, 22);
    for (let k = 0; k < 24; k += 2) sk.set(ST.STEEL, 0xe0b428).turned(0, 0, [[R + 0.02, 0.3], [R + 0.02, 0.74]], 1, false, (k / 24) * TAU, ((k + 1) / 24) * TAU);
    for (const s of [-1, 1]) {
      box(sk, ST.STEEL, 0x4e5a60, s * 1.5, 0.55, 0, 0.4, 1, i.w - 1.6, 0);
      sk.set(ST.STEEL, 0xd8aa28).beam([s * 1.7, 2, -R + 1], [s * 1.7, 2, R - 1], 0.08);
      for (let k = -3; k <= 3; k++) sk.beam([s * 1.7, 1, (k / 3) * (R - 1)], [s * 1.7, 2, (k / 3) * (R - 1)], 0.08);
    }
    box(sk, ST.WOOD, 0x5e4c3c, 0, 1, 0, 3.2, 0.16, i.w - 1.6, 0);
    box(sk, ST.PANEL, 0x7a8a84, 2.5, 2.1, 0, 1.6, 2.2, 2, 0);
  },
  stall({ sk, env }, i, r) {
    // One bay of a roundhouse: a tall gate, an engine's face in the dark behind it, smoke vent on the roof.
    const [w, h, d] = [i.w / 2, i.h, i.d / 2];
    const back = w * 1.55;
    const hex = 0x9a5644;
    const H = h * 0.72;
    for (const s of [-1, 1]) sk.set(ST.BRICK, shade(hex, 0.92)).poly([[s * w, -0.6, d], [s * back, -0.6, -d], [s * back, H, -d], [s * w, h, d]], [s, 0, 0]);
    sk.set(ST.BRICK, hex).poly([[-back, -0.6, -d], [back, -0.6, -d], [back, H, -d], [-back, H, -d]], [0, 0, -1]);
    for (const x of [-0.5, 0.5]) sk.set(ST.WORKS, 0xffffff).poly([[x * back - 1.7, 1.6, -d - 0.04], [x * back + 1.7, 1.6, -d - 0.04], [x * back + 1.7, H - 1.2, -d - 0.04], [x * back - 1.7, H - 1.2, -d - 0.04]], [0, 0, -1], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    // Front: piers, a lintel, the gate leaves folded out or shut.
    const g = Math.min(2.3, w - 0.55);
    for (const s of [-1, 1]) box(sk, ST.BRICK, hex, s * (w + g) / 2, h / 2 - 0.3, d, w - g, h + 0.6, 0.7);
    box(sk, ST.BRICK, shade(hex, 1.06), 0, h - (h - 5.4) / 2, d, g * 2, h - 5.4, 0.7, 0);
    const open = r() < 0.6;
    sk.set(ST.STEEL, 0x121414).poly([[-g, 0, d - 0.4], [g, 0, d - 0.4], [g, 5.4, d - 0.4], [-g, 5.4, d - 0.4]], [0, 0, 1]);
    if (open) {
      const c = pick([0xb84a2a, 0x2f6a5a, 0x3a5a8a], r());
      box(sk, ST.PANEL, c, 0, 2.2, d - 0.3, 2.5, 2.2, 0.2, 0);
      box(sk, ST.STEEL, 0x1a242c, 0, 3.6, d - 0.3, 2.3, 0.6, 0.2, 0);
      sk.glow = LAMP(env);
      for (const x of [-0.8, 0.8]) box(sk, ST.PANEL, 0xfff0c8, x, 1.6, d - 0.16, 0.3, 0.3, 0.1, 0);
      sk.glow = null;
      for (const s of [-1, 1]) box(sk, ST.WOOD, 0x4f6a5a, s * (g + 0.1), 2.7, d + 1, 0.12, 5.2, 2, 0);
    } else for (const s of [-1, 1]) box(sk, ST.WOOD, 0x4f6a5a, (s * g) / 2, 2.7, d - 0.1, g - 0.06, 5.3, 0.16, 0);
    sk.set(ST.SEAM, env.snow ? SNOW : 0x5e6266).poly([[-w, h, d + 0.4], [w, h, d + 0.4], [back, H, -d - 0.3], [-back, H, -d - 0.3]], [0, 1, 0]);
    box(sk, ST.SHEET, 0x6a6460, 0, h + 0.4, d * 0.3, 1.6, 2, 3, 8);
  },
  signals({ sk, env }, i) {
    // A bridge of signals over all tracks and the way between them.
    const [a, h] = [i.w / 2 - 0.5, i.h];
    sk.set(ST.STEEL, 0x7a8488);
    for (const s of [-1, 1]) lattice(sk, s * a, 0, 0.9, 1.3, h);
    for (const y of [h - 1.4, h - 0.2]) for (const z of [-0.6, 0.6]) sk.beam([-a, y, z], [a, y, z], 0.14);
    const n = Math.round(i.w / 1.5);
    for (let k = 0; k < n; k++) for (const z of [-0.6, 0.6]) sk.beam([-a + (2 * a * k) / n, k % 2 ? h - 0.2 : h - 1.4, z], [-a + (2 * a * (k + 1)) / n, k % 2 ? h - 1.4 : h - 0.2, z], 0.08);
    const m = Math.max(2, Math.round(i.w / 7));
    for (let k = 0; k < m; k++) {
      const x = ((k + 0.5) / m - 0.5) * (i.w - 3);
      for (const s of [-1, 1]) {
        box(sk, ST.STEEL, 0x1c1e20, x, h + 0.9, s * 0.75, 0.9, 2.2, 0.3, 0);
        sk.set(ST.STEEL, 0xe4e0d8).box(x, h + 0.9, s * 0.6, 1.1, 2.4, 0.06, 0);
        const on = (k + (s > 0 ? 0 : 1) + i.seed) % 3;
        for (let q = 0; q < 3; q++) {
          sk.glow = q === on ? ([[2.2, 0.3, 0.2], [2.1, 1.5, 0.3], [0.3, 1.9, 0.6]] as V[])[q] : null;
          sk.set(ST.PANEL, q === on ? 0xffffff : 0x34383a).disc([x, h + 1.6 - q * 0.7, s * 0.92], [0, 0, s], [1, 0, 0], 0.24, 8);
        }
        sk.glow = null;
      }
    }
    void env;
  },
  signalbox({ sk, env }, i) {
    const [w, h, d] = [i.w, i.h, i.d];
    box(sk, ST.BRICK, 0xa05c48, 0, h * 0.24 - 0.2, 0, w, h * 0.48 + 0.4, d);
    box(sk, ST.WOOD, 0xe0d8c0, 0, h * 0.54, 0, w * 1.04, h * 0.12, d * 1.04, 0);
    sk.glow = env.night ? [1.5, 1.2, 0.7] : null;
    box(sk, ST.WORKS, 0xffffff, 0, h * 0.7, 0, w, h * 0.22, d, 12);
    sk.glow = null;
    box(sk, ST.WOOD, 0x5a7a68, 0, h * 0.82, 0, w * 1.02, h * 0.04, d * 1.02, 12);
    pitched(sk, w * 1.3, h * 0.83, h * 0.17, d * 1.2, ST.SLATE, env.snow ? SNOW : 0x5a5a60, 0x8a7a60);
    for (const e of [-1, 1]) sk.set(ST.WOOD, 0xe0d8c0).poly([[-w * 0.6, h * 0.83, e * d * 0.56], [w * 0.6, h * 0.83, e * d * 0.56], [0, h * 0.985, e * d * 0.56]], [0, 0, e]);
  },
  watertower({ sk, env }, i) {
    const [R, h] = [i.w / 2, i.h];
    sk.set(ST.BRICK, 0x9a5a48).turned(0, 0, [[R * 0.62, -0.6], [R * 0.52, h * 0.62], [R * 0.62, h * 0.66]], 16);
    sk.set(ST.SEAM, 0x7a8a84).turned(0, 0, [[R * 0.5, h * 0.64], [R * 0.98, h * 0.72], [R * 0.98, h * 0.92]], 18);
    sk.set(ST.SEAM, env.snow ? SNOW : 0x5a6a66).turned(0, 0, [[R * 1.06, h * 0.915], [0.05, h]], 18);
    sk.set(ST.STEEL, 0x4a5458);
    for (const y of [0.76, 0.84]) sk.turned(0, 0, [[R, h * y], [R, h * y + 0.24]], 18);
    for (const y of [0.16, 0.34, 0.5]) box(sk, ST.WORKS, 0xffffff, 0, h * y, R * 0.56, 0.8, 1.6, 0.2, 0);
  },
  // ---------------------------------------------------------------- rock
  crag({ sk, env }, i) {
    // A cut face of rock along the way (front +z), ledges on it, turf and a slope down behind.
    const [L, h, d] = [i.w, i.h, i.d];
    const stone = pick([0x9a9082, 0x8a8478, 0xa89478, 0x86807a], (i.seed % 320) / 320);
    const nu = Math.max(2, Math.round(L / 3));
    const nv = Math.max(3, Math.round(h / 2.1));
    const s = i.seed % 977;
    const end = (u: number) => Math.min(1, 0.32 + Math.min(u, nu - u) * 0.42);
    const top = (u: number) => h * end(u) * (0.84 + rough(u, 1, s) * 0.2);
    const face = (u: number, v: number): V => {
      const t = v / nv;
      const step = Math.floor(t * 3) * 0.34;
      return [(u / nu - 0.5) * L + (u > 0 && u < nu ? (rough(u, v, s) - 0.5) * 1.2 : 0), v === 0 ? -0.8 : top(u) * t, d / 2 - 0.25 - step * 1.1 - t * h * 0.13 - rough(u, v, s + 7) * 0.8 - (1 - end(u)) * d * 0.3];
    };
    for (let u = 0; u < nu; u++)
      for (let v = 0; v < nv; v++) {
        const [a, b, c, e] = [face(u, v), face(u + 1, v), face(u + 1, v + 1), face(u, v + 1)];
        const tone = (0.74 + rough(u, v, s + 3) * 0.34) * (v % 3 === 2 ? 1.1 : 1);
        sk.set(ST.RUBBLE, shade(stone, tone));
        if ((u + v) % 2) sk.poly([a, b, c], [0, 0.3, 1]), sk.poly([a, c, e], [0, 0.3, 1]);
        else sk.poly([a, b, e], [0, 0.3, 1]), sk.poly([b, c, e], [0, 0.3, 1]);
      }
    // Over its edge: turf, then down to the land behind.
    const turf = env.snow ? 0xe6ecf0 : env.bare ? 0x7a6e50 : 0x62703f;
    const over = (u: number, k: number): V => {
      const f = face(u, nv);
      return k === 0 ? f : k === 1 ? [f[0], f[1] + 0.3 + rough(u, 5, s) * 0.9, f[2] - Math.min(4, d * 0.24)] : [f[0], -1, -d / 2];
    };
    for (let u = 0; u < nu; u++)
      for (let k = 0; k < 2; k++) {
        const [a, b, c, e] = [over(u, k), over(u + 1, k), over(u + 1, k + 1), over(u, k + 1)];
        sk.set(ST.RUBBLE, shade(turf, 0.82 + rough(u, k, s + 9) * 0.3)).poly([a, b, c], [0, 1, k ? -0.6 : 0]);
        sk.poly([a, c, e], [0, 1, k ? -0.6 : 0]);
      }
    for (const [u, e] of [[0, -1], [nu, 1]] as const) {
      const p = Array.from({ length: nv + 1 }, (_, v) => face(u, v));
      sk.set(ST.RUBBLE, shade(stone, 0.8));
      for (let v = 0; v < nv; v++) sk.poly([p[v], p[v + 1], over(u, 2)], [e, 0.2, 0]);
      sk.poly([p[nv], over(u, 1), over(u, 2)], [e, 0.2, 0]);
    }
  },
};

/** How the inland kinds' goods are drawn: added to the yard's (siteGoods.ts `GOODS`). */
export const INLAND_GOODS: Readonly<Record<string, Draw>> = INLAND;

/** Smoke and steam over them, in the world. */
export function smokeOf(g: SiteGood): SmokeSource[] {
  const up = (y: number, r: number, kind: SmokeSource['kind'], u = 0, v = 0): SmokeSource => ({ x: g.x + u * Math.cos(g.rot) + v * Math.sin(g.rot), y: g.y + y, z: g.z - u * Math.sin(g.rot) + v * Math.cos(g.rot), r, kind });
  switch (g.k) {
    case 'coolingtower': return [up(g.h, g.w * 0.15, 'steam')];
    case 'bigstack': return [up(g.h + 0.4, g.w * 0.3, 'smoke')];
    case 'preheat': return [up(g.h + 7.2, 1, 'steam', -g.w * 0.32, -g.d * 0.36)];
    case 'shaftfurnace': return [up(g.h + 0.3, 0.9, 'smoke', g.w * 0.2)];
    default: return [];
  }
}

/** Fires that light a hall from things standing in it: in the good's frame, x, y, z and how strongly. */
export function firesOf(k: string, d: number): [number, number, number, number][] {
  if (k === 'castpit') return [[0, 1.8, 0, 0.7]];
  if (k === 'runner') return Array.from({ length: Math.max(1, Math.round(d / 14)) }, (_, i, ) => [0, 1.2, ((i + 0.5) / Math.max(1, Math.round(d / 14)) - 0.5) * d, 0.75 - (i / Math.max(1, Math.round(d / 14))) * 0.35]);
  if (k === 'slagpot') return [[0, 3, 0, 0.6]];
  return [];
}
void stream;
void heap;
export type { Pen };
