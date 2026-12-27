// The halls a stage drives through where no site is laid (yards.ts `halls`):
// one long shell that bends with the road, drawn with the factory tiles in
// steps of one bay. The roof is whole and rests on both walls; light falls in
// through glass and through torn sheets whose purlins still stand, as soft
// shafts that end on the floor or on a wall.
//
// What the car hits is a line `halfAt + HALL_WALL` from the road's middle
// (yards.ts); inside of it nothing stands lower than HALL_ROOF.

import * as THREE from 'three';
import type { CoveredSpan } from './features';
import type { KitPen } from './industryKit';
import type { FeatRoad } from './industryMesh';
import { stream } from './noise';
import { LETTERS, PIC, letterRect } from './siteArt';
import { shadeRibbon, sunFor } from './siteBeams';
import type { Beam, Patch, Room } from './siteBeams';
import { lightOf, skyIn } from './siteKit';
import type { Lamp } from './siteKit';
import { holeRing } from './siteShell';
import { add, cross, dot, norm, shade, sub } from './siteSkin';
import type { V } from './siteSkin';
import { ST, ST_SIZE } from './siteTiles';
import { HALL_ROOF, HALL_WALL } from './yards';

const HALL_SALT = 0x3b5c71e9;
/** Length of a bay (m), wall height over the road, how thick the walls are. */
const BAY = 6;
const EAVE = 9.6;
/** Under side of the wall over the way in. */
const LINTEL = HALL_ROOF + 0.12;
const TH = 0.4;

const pick = <T>(a: readonly T[], q: number): T => a[Math.min(a.length - 1, Math.floor(q * a.length))];

/** The light of a stretch's halls: shafts, patches and the shade over the road. */
export interface HallLight {
  beams: Beam[];
  patches: Patch[];
  shade: THREE.Mesh[];
}

/** Where to lay a hall's edge: a point `s` to the side of the road at `t` (samples, also between two) and `up` over it. */
type At = (t: number, s: number, up: number) => V;

interface Look {
  roof: 'saw' | 'monitor' | 'strip';
  wall: number;
  wallTile: number;
  win: number;
  roofHex: number;
  steel: number;
  accent: number;
  /** Colour of the lower part of the walls inside. */
  dado: number;
  worn: number;
}

function lookOf(h: CoveredSpan): Look {
  const r = stream(h.a * 131 + 7, HALL_SALT ^ 0x51);
  const kind = r();
  const roof = pick(['saw', 'monitor', 'strip'] as const, r());
  const base = { roof, accent: pick([0xc83a34, 0xe0a028, 0x2a6ab0, 0x2f8a7a], r()), steel: pick([0x56656e, 0x5c6a5c, 0x6e4a3a, 0x7a6a42], r()), dado: pick([0x7a9c88, 0x7690a4, 0x9a6a58, 0xa89868], r()), worn: 0.08 + r() * 0.16 };
  if (kind < 0.45) return { ...base, wallTile: ST.BRICK, wall: pick([0xb0573e, 0xa8664a, 0x9a4c38, 0xc08a5c], r()), win: ST.ARCH, roofHex: pick([0x8a8f92, 0x6e9484, 0x9a6448], r()) };
  if (kind < 0.8) return { ...base, wallTile: ST.SHEET, wall: pick([0x7d95a4, 0x6f8f78, 0xb8924e, 0x9c5a44, 0xcabfa0], r()), win: ST.WORKS, roofHex: pick([0x868c90, 0x9a6a50, 0x74808a], r()) };
  return { ...base, wallTile: ST.CONC, wall: pick([0xb8b2a4, 0xc4bca8, 0xa8a69e], r()), win: ST.WORKS, roofHex: 0x7c8488 };
}

/** The states of a bay's glass strips (left, right): glass, or a torn hole. */
const SHUT = 0;
const GLASS = 1;
const HOLE = 2;

/**
 * Draws the bays of hall `h` that begin in the stretch [lo, hi).
 */
export function* roadHall(pen: KitPen, road: FeatRoad, h: CoveredSpan, lo: number, hi: number, out: HallLight): Generator<void, void, void> {
  const { sk, dec, env } = pen;
  const n = Math.max(2, Math.round((h.b - h.a) / BAY));
  const ts = Array.from({ length: n + 1 }, (_, i) => h.a + ((h.b - h.a) * i) / n);
  const mine = ts.slice(0, n).map((_, i) => i).filter((i) => ts[i] >= lo && ts[i] < hi);
  if (!mine.length) return;
  const L = lookOf(h);
  const mixAt = (a: ArrayLike<number>, t: number) => {
    const i = Math.floor(t);
    return a[i] + (a[Math.min(i + 1, h.b + 8)] - a[i]) * (t - i);
  };
  const P: At = (t, s, up) => [mixAt(road.xs, t) - mixAt(road.dzs, t) * s, mixAt(road.ys, t) + up, mixAt(road.zs, t) + mixAt(road.dxs, t) * s];
  const half = (t: number) => {
    const i = Math.floor(t);
    return road.halfAt(i) + (road.halfAt(i + 1) - road.halfAt(i)) * (t - i);
  };
  const S = (t: number) => half(t) + HALL_WALL + 0.32;
  const ground = (t: number, s: number) => {
    const p = P(t, s, 0);
    return Math.min(-0.1, road.heightAt(p[0], p[2]) - p[1]);
  };
  /** Sideways (to +s) and along the road. */
  const sideways = (t: number): V => norm([-mixAt(road.dzs, t), 0, mixAt(road.dxs, t)]);
  const ahead = (t: number): V => norm([mixAt(road.dxs, t), 0, mixAt(road.dzs, t)]);
  const neg = (v: V): V => [-v[0], -v[1], -v[2]];

  // ---- the roof's shape: height over the road at a share `f` of the way from the wall (0) to the middle (1)
  const wide = S(ts[0]);
  const rise = L.roof === 'saw' ? 2.7 : wide * 0.36;
  const lantern = L.roof === 'monitor';
  const [m0, lift] = [0.7, 1.7];
  const slope = (f: number) => EAVE + rise * f;
  const state = (i: number, sd: number): number => {
    if (L.roof === 'saw') return stream(h.a * 131 + i * 7 + sd, HALL_SALT)() < L.worn ? HOLE : GLASS;
    const q = stream(h.a * 131 + i * 7 + sd, HALL_SALT)();
    // Glass in every bay but the first and last; a few panes have come down.
    return i === 0 || i === n - 1 ? SHUT : q < L.worn ? HOLE : L.roof === 'strip' && i % 2 ? SHUT : GLASS;
  };

  // ---- light: openings a bay or two around, the two ends, lamps
  const lamps: Lamp[] = [];
  const sky = skyIn(env);
  const open = (p: V, d: V, area: number, k: number) => lamps.push({ p, d, c: [sky[0] * area * k, sky[1] * area * k, sky[2] * area * k], r2: area * 0.5 + 3 });
  const [i0, i1] = [Math.max(0, mine[0] - 3), Math.min(n - 1, mine[mine.length - 1] + 3)];
  for (let i = i0; i <= i1; i++) {
    const t = (ts[i] + ts[i + 1]) / 2;
    for (const sd of [-1, 1]) {
      const c = state(i, sd);
      if (c) open(P(t, sd * S(t) * 0.5, slope(0.5)), [0, -1, 0], (c === HOLE ? 11 : 9) * (L.roof === 'strip' ? 1.4 : 1), 0.55);
      open(P(t, sd * (S(t) - 0.1), 6), scale(sideways(t), -sd), 13, 0.5);
    }
    if ((env.night || env.dull) && i % 2 === 0) for (const sd of [-1, 1]) lamps.push({ p: P(ts[i] + 0.01, sd * half(t) * 0.55, HALL_ROOF + 0.1), d: [0, -1, 0], c: env.night ? [52, 40, 25] : [9, 7.4, 5.2], r2: 8 });
  }
  for (const [t, k] of [[h.a, 1], [h.b, -1]]) open(P(t, 0, 3.6), scale(ahead(t), k), 2 * S(t) * HALL_ROOF, 0.4);
  const light = lightOf(env, lamps);

  /** A face from bay line t0 to t1 between two edges, its picture laid by the metre along the road. */
  const face = (t0: number, t1: number, a: (t: number) => [number, number], b: (t: number) => [number, number], nn: V, uv?: [number, number, number, number], v0 = 0) => {
    const [a0, a1, b0, b1] = [P(t0, ...a(t0)), P(t1, ...a(t1)), P(t0, ...b(t0)), P(t1, ...b(t1))];
    const z = ST_SIZE[sk.tile];
    const w = Math.hypot(...sub(b0, a0)) / z;
    const q = uv ?? [(t0 - h.a) / z, v0 / z, (t1 - h.a) / z, v0 / z + w];
    sk.poly([a0, a1, b1, b0], nn, [[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[3]]]);
  };
  const beam = (t0: number, s0: number, y0: number, t1: number, s1: number, y1: number, th: number, hh = th) => sk.beam(P(t0, s0, y0), P(t1, s1, y1), th, hh);

  // ---- sunlight
  const sun = env.night || env.dull ? null : sunFor(env);
  /** The hall as a straight room around `t`: the road bends little within the reach of a shaft. */
  const roomAt = (t: number): Room => {
    const [a, b] = [Math.max(h.a, t - 40), Math.min(h.b, t + 40)];
    const f = ahead(t);
    const m = P(t, 0, 0);
    return { o: add(m, f, (a + b) / 2 - t), a: f, hw: S(t) - 0.02, hl: (b - a) / 2, h: EAVE };
  };
  const cast = (o: V, u: V, v: V, nn: V, t: number, s: number, up: number, k: number) => {
    if (!sun) return;
    const facing = dot(nn, sun);
    if (facing < 0.08) return;
    // Down to the floor, or to the wall on the far side of the sun.
    const side = dot(sideways(t), sun);
    let len = (up - 0.05) / sun[1];
    let hit: V = [0, 1, 0];
    const wall = side > 0 ? (s + S(t)) / side : side < 0 ? (S(t) - s) / -side : 1e9;
    if (wall < len) [len, hit] = [wall - 0.05, scale(sideways(t), Math.sign(side))];
    if (len < 1.2) return;
    out.beams.push({ c: o, u, v, d: scale(sun, -len), k: k * Math.min(1, 0.35 + facing), room: roomAt(t) });
    const flat = (a: V): V => sub(a, scale(sun, dot(a, hit) / dot(sun, hit)));
    const [pu, pv] = [flat(u), flat(v)];
    out.patches.push({ c: add(add(o, sun, -len), hit, 0.13), u: pu, v: pv, n: hit, k: k * (hit[1] ? 1.1 : 0.7), lamp: false, room: roomAt(t) });
  };

  for (const i of mine) {
    const [t0, t1] = [ts[i], ts[i + 1]];
    const tm = (t0 + t1) / 2;
    const rb = stream(h.a * 131 + i * 977, HALL_SALT ^ 0x99);
    for (const sd of [-1, 1]) {
      yield;
      const inn = scale(sideways(tm), -sd);
      const outn = neg(inn);
      const g = Math.min(ground(t0, sd * (S(t0) + 1)), ground(t1, sd * (S(t1) + 1))) - 0.8;
      const at = (o: number, y: number) => (t: number): [number, number] => [sd * (S(t) + o), y];
      // ---- the wall outside: foot, wall, windows, cornice
      const arch = L.win === ST.ARCH;
      const [w0, w1] = arch ? [2.2, 8.2] : [3.4, 7.8];
      const inset = arch ? 0.5 : 0.35;
      const [u0, u1] = [t0 + inset, t1 - inset];
      const num = i * 2 + (sd > 0 ? 0 : 57);
      const uv: [number, number, number, number] = arch ? [num, 3, num + 1, 4] : [num, 0, num + 1, 1];
      sk.light = null;
      sk.set(L.wallTile, L.wall);
      const v = w0 - g;
      face(t0, t1, at(TH, g), at(TH, w0), outn);
      face(t0, u0, at(TH, w0), at(TH, w1), outn, undefined, v);
      face(u1, t1, at(TH, w0), at(TH, w1), outn, undefined, v);
      face(t0, t1, at(TH, w1), at(TH, EAVE), outn, undefined, v + w1 - w0);
      // (Some bays of a hall boarded over, the panes of each hall in a colour of their own.)
      const shut = !arch && stream(h.a * 131 + num * 53, HALL_SALT ^ 0x77)() < 0.16;
      const tint = [0xffffff, 0xffffff, 0xc4e2d0, 0xc2d8f4, 0xf4dcae][(h.a * 7 + 3) % 5];
      const glass = () => (shut ? sk.set(num % 3 ? ST.WOOD : ST.SHEET, num % 3 ? 0x9a7c58 : 0x8a9296) : sk.set(L.win, tint));
      if (arch) sk.set(L.win, L.wall);
      else glass();
      face(u0, u1, at(TH - (arch ? 0 : 0.12), w0), at(TH - (arch ? 0 : 0.12), w1), outn, shut ? undefined : uv);
      sk.set(ST.CONC, 0x9a968c);
      face(t0, t1, at(TH + 0.12, g), at(TH + 0.12, 0.7), outn);
      face(t0, t1, at(TH + 0.12, 0.7), at(TH, 0.7), [0, 1, 0]);
      // Piers at the bay lines, a cornice or gutter under the eaves.
      sk.set(arch ? ST.BRICK : ST.STEEL, arch ? shade(L.wall, 0.92) : L.steel);
      for (const t of i === n - 1 ? [t0, t1] : [t0]) sk.beam(P(t, sd * (S(t) + TH + 0.1), g), P(t, sd * (S(t) + TH + 0.1), EAVE - 0.3), arch ? 0.66 : 0.3, 0.36);
      sk.set(arch ? ST.CONC : ST.STEEL, arch ? 0xcfc4a8 : shade(L.steel, 0.9));
      beam(t0, sd * (S(t0) + TH + 0.12), EAVE - 0.12, t1, sd * (S(t1) + TH + 0.12), EAVE - 0.12, 0.34, 0.24);
      // ---- inside: painted foot, wall, windows, a slab from the road to the wall
      sk.light = light;
      sk.set(L.wallTile === ST.SHEET ? ST.BRICK : L.wallTile, L.dado);
      face(t0, t1, at(0, -0.4), at(0, 1.9), inn);
      sk.set(L.wallTile, arch ? 0xcbb8a0 : L.wall);
      face(t0, t1, at(0, 1.9), at(0, w0), inn);
      face(t0, u0, at(0, w0), at(0, w1), inn);
      face(u1, t1, at(0, w0), at(0, w1), inn);
      face(t0, t1, at(0, w1), at(0, EAVE), inn);
      if (arch) sk.set(L.win, 0xcbb8a0);
      else glass();
      face(u0, u1, at(0, w0), at(0, w1), inn, shut ? undefined : uv);
      sk.set(ST.CONC, 0xa09c92);
      for (let e = 0; e < 4; e++) {
        // It lies on the ground there, wherever that is.
        const [a, b] = [t0 + ((t1 - t0) * e) / 4, t0 + ((t1 - t0) * (e + 1)) / 4];
        const on = (t: number, s: number): V => {
          const p = P(t, s, 0);
          return [p[0], Math.max(p[1] - 0.12, road.heightAt(p[0], p[2])) + 0.13, p[2]];
        };
        const w = (t: number, k: number) => sd * (half(t) + 0.12 + (S(t) - half(t) - 0.12) * k);
        for (const [k0, k1] of [[0, 0.33], [0.33, 0.67], [0.67, 1]]) sk.poly([on(a, w(a, k0)), on(b, w(b, k0)), on(b, w(b, k1)), on(a, w(a, k1))], [0, 1, 0]);
      }
      // Steel posts against the wall, behind the line the car runs along, and the crane's rail on brackets high over it.
      sk.set(ST.STEEL, L.steel);
      if (i > 0) {
        sk.beam(P(t0, sd * (S(t0) - 0.16), -0.4), P(t0, sd * (S(t0) - 0.16), EAVE), 0.34);
        beam(t0, sd * (S(t0) - 0.1), HALL_ROOF + 0.25, t0, sd * (S(t0) - 1.1), HALL_ROOF + 0.55, 0.22);
      }
      sk.set(ST.STEEL, shade(L.accent, 0.85));
      beam(t0, sd * (S(t0) - 1), HALL_ROOF + 0.8, t1, sd * (S(t1) - 1), HALL_ROOF + 0.8, 0.26, 0.5);
      // Pipes along the wall; now and then a cabinet, a notice, an arrow.
      sk.set(ST.STEEL, sd > 0 ? 0xa0583c : 0x6a8a94);
      for (const y of [2.6, 2.95]) sk.tube(P(t0, sd * (S(t0) - 0.2), y), P(t1, sd * (S(t1) - 0.2), y), 0.11, 0.11, 6);
      if (rb() < 0.4) {
        sk.set(ST.PANEL, pick([0x7e8c88, 0x8a9094, 0x6a8a7c], rb()));
        const c = P(tm, sd * (S(tm) - 0.17), 0);
        const d = ahead(tm);
        sk.at(c[0], c[1], c[2], Math.atan2(d[0], d[2]));
        sk.box(0, 0.95, 0, 0.32, 2.1, 1.7);
        sk.at();
      }
      if (rb() < 0.5) {
        dec.light = light;
        dec.set(0, 0xffffff);
        const [rect, a] = pick([[PIC.DANGER, 0.9], [PIC.NOTICE, 1.4]] as const, rb());
        const d = scale(ahead(tm), sd > 0 ? 1 : -1);
        // On the painted foot of the wall, beside the cabinet's place.
        dec.picture(add(P(tm + 1.8, sd * (S(tm + 1.8) - 0.04), 0.95), d, -a / 2), scale(d, a), [0, a * (rect === PIC.NOTICE ? 0.5 : 1), 0], inn, rect as [number, number, number, number]);
        dec.light = null;
      }
      sk.light = null;

      // ---- the roof on this side
      if (L.roof === 'saw') continue;
      const c = state(i, sd);
      const over = 0.5;
      const bands: [number, number, number][] = lantern ? [[0, m0, SHUT]] : [[0, 0.34, SHUT], [0.34, 0.68, c], [0.68, 1, SHUT]];
      const run = (f0: number, f1: number, dy: number, st: number, glass: number) => {
        const Q = (f: number, up: number) => (t: number): [number, number] => [sd * S(t) * (1 - f) + (f === 0 ? sd * (over + TH) : 0), slope(f) + dy + up - (f === 0 ? (rise * (over + TH)) / wide : 0)];
        const nn = norm(add([0, 1, 0], outn, rise / wide));
        // The eaves reach over the end walls as well.
        const [a, b] = [t0 - (i === 0 ? 0.35 : 0), t1 + (i === n - 1 ? 0.35 : 0)];
        for (const [up, dir, tile, hex] of [[0.14, 1, env.snow ? ST.CONC : ST.SEAM, env.snow ? 0xf2f6fa : L.roofHex], [0, -1, arch ? ST.WOOD : ST.SHEET, arch ? 0xa08468 : 0x9a9c9a]] as const) {
          sk.light = dir < 0 ? light : null;
          sk.set(st === GLASS ? ST.GLAZE : tile, st === GLASS ? 0xffffff : hex);
          if (st === HOLE) torn(sk, (x, y) => P(a + (b - a) * x, ...Q(f0 + (f1 - f0) * y, up)(a + (b - a) * x)), dir > 0 ? nn : neg(nn), h.a * 13 + i * 7 + sd);
          else face(a, b, Q(f0, up), Q(f1, up), dir > 0 ? nn : neg(nn));
        }
        sk.light = null;
        if (glass) {
          const [f, t] = [(f0 + f1) / 2, tm];
          const o = P(t, sd * S(t) * (1 - f), slope(f) + dy);
          const m = st === HOLE ? 0.36 : 0.46;
          cast(o, scale(ahead(t), (t1 - t0) * m), sub(P(t, sd * S(t) * (1 - f1), slope(f1) + dy), P(t, sd * S(t) * (1 - f0), slope(f0) + dy)).map((x) => x * m) as V, nn, t, sd * S(t) * (1 - f), slope(f) + dy, st === HOLE ? 0.95 : 0.8);
        }
      };
      for (const [f0, f1, st] of bands) run(f0, f1, 0, st, st ? 1 : 0);
      if (lantern) {
        // The lantern: upright panes along both sides, a small roof on top.
        run(m0 - 0.05, 1, lift, SHUT, 0);
        const st = c || GLASS;
        const Q = (y: number) => (t: number): [number, number] => [sd * S(t) * (1 - m0), y];
        for (const [dir, lit] of [[1, false], [-1, true]] as const) {
          sk.light = lit ? light : null;
          sk.set(ST.GLAZE, 0xffffff);
          face(t0, t1, Q(slope(m0)), Q(slope(m0) + lift), dir > 0 ? outn : inn);
        }
        sk.light = null;
        const o = P(tm, sd * S(tm) * (1 - m0), slope(m0) + lift / 2);
        cast(o, scale(ahead(tm), (t1 - t0) * 0.46), [0, lift * 0.46, 0], outn, tm, sd * S(tm) * (1 - m0), slope(m0) + lift / 2, st === HOLE ? 1 : 0.85);
      }
    }

    // ---- saw teeth stand across the road: panes facing back, sheets sloping down behind them
    const [e0, e1] = [EAVE, EAVE + rise];
    if (L.roof === 'saw') {
      const over = 0.5 + TH;
      const row = (t: number, y: number, w: number): [V, V] => [P(t, -S(t) - w, y), P(t, S(t) + w, y)];
      const down = norm(add([0, 1, 0], ahead(tm), rise / (t1 - t0)));
      for (const [up, dir] of [[0.14, 1], [0, -1]]) {
        sk.light = dir < 0 ? light : null;
        sk.set(dir < 0 ? (arch() ? ST.WOOD : ST.SHEET) : env.snow ? ST.CONC : ST.SEAM, dir < 0 ? (arch() ? 0xa08468 : 0x9a9c9a) : env.snow ? 0xf2f6fa : L.roofHex);
        const [a, b] = [row(t0, e1 + up, over), row(t1, e0 + up, over)];
        sk.poly([a[0], a[1], b[1], b[0]], dir > 0 ? down : neg(down));
        // The pane in four fields.
        sk.set(ST.GLAZE, 0xffffff);
        const w = S(t0);
        for (let q = 0; q < 4; q++) {
          const [s0, s1] = [-w + (2 * w * q) / 4, -w + (2 * w * (q + 1)) / 4];
          const pts = (y: number, s: number) => P(t0, s, y);
          const nn = scale(ahead(t0), -dir);
          if (q === 1 && state(i, 1) === HOLE) torn(sk, (x, y) => pts(e0 + (e1 - e0) * y, s0 + (s1 - s0) * x), nn, h.a + i * 31);
          else sk.poly([pts(e0, s0), pts(e0, s1), pts(e1, s1), pts(e1, s0)], nn);
        }
      }
      sk.light = null;
      // Its cheeks over the side walls.
      for (const sd of [-1, 1]) {
        sk.set(L.wallTile, L.wall);
        for (const o of [TH, 0]) sk.poly([P(t0, sd * (S(t0) + o), e0 - 0.02), P(t1, sd * (S(t1) + o), e0 - 0.02), P(t0, sd * (S(t0) + o), e1)], scale(sideways(tm), o ? sd : -sd));
      }
      const u = scale(sideways(t0), S(t0) * 0.42);
      for (const sd of [-1, 1]) cast(P(t0 + 0.05, (sd * S(t0)) / 2, (e0 + e1) / 2), u, [0, (rise / 2) * 0.92, 0], neg(ahead(t0)), t0, (sd * S(t0)) / 2, (e0 + e1) / 2, 0.85);
      sk.set(ST.STEEL, 0x5a5e62);
      beam(t0, -S(t0) - over, e0 + 0.12, t0, S(t0) + over, e0 + 0.12, 0.4, 0.26);
    }

    // ---- trusses at the bay lines, all over HALL_ROOF, and purlins from one to the next
    sk.light = light;
    sk.set(ST.STEEL, L.steel);
    const tie = HALL_ROOF + 1.5;
    if (i > 0) {
      const w = S(t0) - 0.1;
      beam(t0, -w, tie, t0, w, tie, 0.2, 0.28);
      const top = L.roof === 'saw' ? () => e1 - 0.1 : (f: number) => slope(f) - 0.12;
      const N = 6;
      for (let q = 0; q < N; q++) {
        const s = (j: number) => -w + (2 * w * j) / N;
        const y = (j: number) => top(1 - Math.abs(s(j)) / w);
        if (L.roof !== 'saw' || q % 1 === 0) beam(t0, s(q), y(q), t0, s(q + 1), y(q + 1), 0.18, 0.24);
        beam(t0, s(q), q % 2 ? tie : y(q), t0, s(q + 1), q % 2 ? y(q + 1) : tie, 0.12);
      }
      if (lantern) for (const sd of [-1, 1]) {
        beam(t0, sd * w * (1 - m0), slope(m0), t0, sd * w * (1 - m0), slope(m0) + lift, 0.14);
        beam(t0, sd * w * (1 - m0), slope(m0) + lift - 0.05, t0, 0, slope(1) + lift - 0.05, 0.14);
      }
    }
    if (L.roof !== 'saw')
      for (const f of lantern ? [0.18, 0.42, 0.68] : [0.12, 0.34, 0.51, 0.68, 0.97]) for (const sd of [-1, 1]) beam(t0, sd * S(t0) * (1 - f), slope(f) - 0.1, t1, sd * S(t1) * (1 - f), slope(f) - 0.1, 0.12, 0.18);
    // ---- lamps hang from every other truss
    if (i > 0 && i % 2 === 0)
      for (const sd of [-1, 1]) {
        const s = sd * half(t0) * 0.55;
        const y = HALL_ROOF + 0.15;
        sk.set(ST.STEEL, 0x3a4044);
        beam(t0, s, y + 0.28, t0, s, tie, 0.05);
        const p = P(t0, s, y);
        sk.set(ST.STEEL, 0x4a6a5e);
        sk.tube(p, add(p, [0, 0.32, 0]), 0.5, 0.1, 8);
        sk.glow = env.night ? [2.6, 1.95, 1.15] : env.dull ? [1.5, 1.38, 1.4] : null;
        sk.set(ST.PANEL, 0xfff0d0);
        sk.disc(add(p, [0, 0.02, 0]), [0, -1, 0], [1, 0, 0], 0.42, 8);
        sk.glow = null;
        if (env.night || env.dull) {
          const k = env.night ? 1 : 0.35;
          out.beams.push({ c: p, u: [3.6, 0, 0], v: [0, 0, 3.6], d: [0, 0.1 - y, 0], k: -k * 1.1, room: roomAt(t0) });
          // Flat on the road, which may climb or lean there.
          const [e, g] = [sub(P(t0 + 1, s, 0), P(t0 - 1, s, 0)), sub(P(t0, s + 1, 0), P(t0, s - 1, 0))];
          // (Light on the floor multiplies what is there, by two at most: dark asphalt takes it in layers.)
          for (let q = 0; q < (env.night ? 2 : 1); q++) out.patches.push({ c: P(t0, s, 0.17), u: scale(e, 3), v: scale(g, 2.4), n: [0, 1, 0], k: 0.6 * k, lamp: true, room: roomAt(t0) });
        }
      }
    // ---- the crane's bridge, once in a hall
    if (i === Math.floor(n * 0.62) && n > 5) {
      sk.set(ST.STEEL, L.accent);
      for (const o of [-0.9, 0.9]) beam(tm + o, -S(tm) + 0.7, HALL_ROOF + 1.1, tm + o, S(tm) - 0.7, HALL_ROOF + 1.1, 0.4, 0.62);
      sk.set(ST.SHEET, 0x4a4e50);
      const c = P(tm, half(tm) * 0.7, HALL_ROOF + 0.95);
      const d = ahead(tm);
      sk.at(c[0], c[1], c[2], Math.atan2(d[0], d[2]));
      sk.box(0, 0.6, 0, 1.4, 1.1, 2.6, 0);
      sk.at();
    }
    sk.light = null;
  }

  function arch(): boolean {
    return L.win === ST.ARCH;
  }

  // ---- the end walls: open from wall to wall under a deep lintel, with the works' name over the way in
  for (const [i, t, o] of [[0, h.a, -1], [n - 1, h.b, 1]] as const) {
    if (!mine.includes(i)) continue;
    const f = scale(ahead(t), o);
    const w = S(t) + TH;
    const O = half(t) + HALL_WALL - 0.12;
    const g = Math.min(ground(t, -w), ground(t, w)) - 0.8;
    const top: [number, number][] = L.roof === 'saw' ? (o < 0 ? [[-w, EAVE + rise + 0.45], [w, EAVE + rise + 0.45]] : [[-w, EAVE + 0.5], [w, EAVE + 0.5]]) : lantern
      ? [[-w, EAVE + 0.4], [-w * (1 - m0), slope(m0) + 0.5], [-w * (1 - m0), slope(m0) + lift + 0.5], [0, slope(1) + lift + 0.5], [w * (1 - m0), slope(m0) + lift + 0.5], [w * (1 - m0), slope(m0) + 0.5], [w, EAVE + 0.4]]
      : [[-w, EAVE + 0.4], [0, slope(1) + 0.5], [w, EAVE + 0.4]];
    const X = (s: number, y: number, out = 0): V => add(P(t, s, y), f, out);
    for (const [out, side, lit] of [[0.12, 1, false], [-0.3, -1, true]] as const) {
      sk.light = lit ? light : null;
      sk.set(L.wallTile, lit && arch() ? 0xcbb8a0 : L.wall);
      const nn = scale(f, side);
      for (const sd of [-1, 1]) sk.poly([X(sd * O, g, out), X(sd * w, g, out), X(sd * w, LINTEL, out), X(sd * O, LINTEL, out)], nn);
      sk.poly([X(-w, LINTEL, out), X(w, LINTEL, out), X(w, EAVE, out), X(-w, EAVE, out)], nn);
      for (let q = 0; q + 1 < top.length; q++) if (top[q + 1][0] - top[q][0] > 0.01) sk.poly([X(top[q][0], EAVE, out), X(top[q + 1][0], EAVE, out), X(...top[q + 1], out), X(...top[q], out)], nn);
    }
    sk.light = null;
    // Sides of the opening, the outer edges of the wall, and its coping.
    for (const sd of [-1, 1]) {
      sk.set(L.wallTile, L.wall);
      sk.poly([X(sd * O, g, -0.3), X(sd * O, g, 0.12), X(sd * O, LINTEL, 0.12), X(sd * O, LINTEL, -0.3)], scale(sideways(t), -sd));
      sk.poly([X(sd * w, g, -0.3), X(sd * w, g, 0.12), X(sd * w, top[0][1], 0.12), X(sd * w, top[0][1], -0.3)], scale(sideways(t), sd));
    }
    sk.poly([X(-O, LINTEL, -0.3), X(O, LINTEL, -0.3), X(O, LINTEL, 0.12), X(-O, LINTEL, 0.12)], [0, -1, 0]);
    sk.set(ST.CONC, env.snow ? 0xf2f6fa : 0xcfc4a8);
    for (let q = 0; q + 1 < top.length; q++) sk.beam(X(...top[q], -0.09), X(...top[q + 1], -0.09), 0.56, 0.2);
    // A steel portal round the opening, striped up to where the eye is.
    sk.set(ST.STEEL, L.steel);
    for (const sd of [-1, 1]) sk.beam(X(sd * (O + 0.16), g, 0.2), X(sd * (O + 0.16), LINTEL + 0.3, 0.2), 0.34, 0.3);
    sk.beam(X(-O - 0.3, LINTEL + 0.22, 0.2), X(O + 0.3, LINTEL + 0.22, 0.2), 0.3, 0.44);
    const Z = PIC.STRIPES;
    dec.set(0, 0xffffff);
    for (const sd of [-1, 1]) {
      const [a, b] = [sd * (O - 0.01), sd * (O + 0.34)];
      dec.poly([X(a, 0, 0.39), X(b, 0, 0.39), X(b, 3.2, 0.39), X(a, 3.2, 0.39)], f, [[Z[0], Z[1]], [Z[0], Z[3]], [Z[2], Z[3]], [Z[2], Z[1]]]);
    }
    // The name board.
    const l = Math.min(10.4, w * 1.4);
    sk.set(ST.WOOD, 0x3e5a50);
    sk.beam(X(-l / 2 - 0.35, LINTEL + 1.32, 0.18), X(l / 2 + 0.35, LINTEL + 1.32, 0.18), 0.14, l / 8 + 0.24);
    dec.set(0, 0xf4e8c8);
    const right = cross([0, 1, 0], f);
    dec.picture(add(X(0, LINTEL + 1.32 - l / 16, 0.29), right, -l / 2), scale(right, l), [0, l / 8, 0], f, letterRect(((h.a >> 3) + (o > 0 ? 1 : 0)) % LETTERS));
  }

  // ---- the shade over the road and what lies beside it up to the slab
  if (!env.night) {
    const rows: [V, number][][] = [];
    const from = mine[0] === 0 ? h.a - 1 : ts[mine[0]];
    const to = mine[mine.length - 1] === n - 1 ? h.b + 1 : ts[mine[mine.length - 1] + 1];
    const m = Math.max(1, Math.round((to - from) / 2));
    for (let i = 0; i <= m; i++) {
      const t = from + ((to - from) * i) / m;
      const e = Math.min(1, Math.max(0, h.a - t, t - h.b));
      rows.push([-1, -0.66, -0.33, 0, 0.33, 0.66, 1].map((q) => [P(t, q * (half(t) + 0.1), 0.11), e]));
    }
    const s = shadeRibbon(rows, env, light);
    if (s) out.shade.push(s);
  }
}

const scale = (v: V, k: number): V => [v[0] * k, v[1] * k, v[2] * k];

/** Twelve points round a unit square, matching those of a ragged hole in it. */
const EDGE: [number, number][] = [[0, 0], [0.33, 0], [0.67, 0], [1, 0], [1, 0.33], [1, 0.67], [1, 1], [0.67, 1], [0.33, 1], [0, 1], [0, 0.67], [0, 0.33]];

function torn(sk: KitPen['sk'], at: (x: number, y: number) => V, n: V, seed: number): void {
  const ring = holeRing(seed);
  for (let q = 0; q < 12; q++) {
    const [a, b, c, d] = [EDGE[q], EDGE[(q + 1) % 12], ring[(q + 1) % 12], ring[q]];
    sk.poly([at(...a), at(...b), at(...c), at(...d)], n);
  }
}
