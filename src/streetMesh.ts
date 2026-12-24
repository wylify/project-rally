// Draws the industrial side streets and the pavements along the road (package V1), into the town kit's
// merged meshes: no draw call of their own. The shape comes whole from sideStreets.ts: the tarmac, the kerb
// and the pavement of a mouth are cut out of one field, triangle by triangle, so they meet exactly.

import { SURF, type Surf } from './atlas';
import { tailHalf, tailLevel, tailWalk } from './streetTails';
import type { Street } from './fabric';
import { kerbPoint, type KerbRun } from './kerbRuns';
import { knockable } from './looseProps';
import { streetLines } from './roadLines';
import { deepSnow } from './onsenHouses';
import { alongAxis, atMouth, axisOf, levelAt, mouthLevel, onAxis, onTail, WALK } from './sideStreets';
import { GB } from './structures';
import { KERB } from './townKit';
import { closure, mul, tarmacTri, type Kit, type V3 } from './townKitMesh';

const INDUSTRY_PAVING = 0x8e8c88;
const INDUSTRY_KERB = 0xa5a29e;
/** Kerb stones' width. */
const STONE = 0.3;
/** Size of the pieces a mouth is cut from (m). */
const PIECE = 0.9;
/** The tarmac starts this far inside the edge of a road `half` wide, under which it lies: the road's edge frays by a share of its width. */
const under = (half: number) => Math.max(0.55, 0.32 * (half + 0.9) - 0.9);

/** A corner of a piece: place, height, and the values it is cut by. */
interface P {
  x: number;
  z: number;
  y: number;
  /** From the kerb, from the road's edge, along the road. */
  v: [number, number, number];
  t: number;
  off: number;
}

/** The part of a convex piece where g >= 0 (g is linear over it). */
function keep(poly: P[], g: (p: P) => number): P[] {
  const out: P[] = [];
  for (let k = 0; k < poly.length; k++) {
    const p = poly[k];
    const q = poly[(k + 1) % poly.length];
    const a = g(p);
    const b = g(q);
    if (a >= 0) out.push(p);
    if (a >= 0 !== b >= 0) {
      const f = a / (a - b);
      const m = (u: number, w: number) => u + (w - u) * f;
      out.push({ x: m(p.x, q.x), z: m(p.z, q.z), y: m(p.y, q.y), t: m(p.t, q.t), off: m(p.off, q.off), v: [m(p.v[0], q.v[0]), m(p.v[1], q.v[1]), m(p.v[2], q.v[2])] });
    }
  }
  return out.length > 2 ? out : [];
}

/** Across the road's picture, over and back, so that a wide mouth shows no smeared edge. */
const wave = (o: number) => {
  const k = (((o + 1) % 4) + 4) % 4;
  return k < 2 ? k - 1 : 3 - k;
};

/** Kerb and pavement over the road's level: in Japan's old quarters nearly flush, as the walks there are. */
const WALK_JP = 0x9a968c;
const STONE_WALK = 0xa8a296;
const PAVE = 0x9e998e;
const BAND_HEX = 0x5e5a54;
/** How far the stone of an old quarter's street runs into a side street past its corners, and the granite band there (m). */
const STONE_IN = 3;
const GRANITE = 0.6;

/** Flagstones lying on the ground, laid by the map as the street's are (with the road paint: over the verge). */
function flag(k: Kit, p: [TV2, TV2, TV2], hex: number): void {
  const gb = (k.flags ??= new GB());
  gb.at(0, 0, 0, 0);
  gb.surf = SURF.STONE;
  const [a, b, c] = p.map((q): V3 => [q.x, k.road.heightAt(q.x, q.z) + 0.05, q.z]);
  gb.paveTri(a, b, c, k.wetStone ? mul(hex, 0.52) : hex);
}
type TV2 = { x: number; z: number };

export function* sideStreet(k: Kit, s: Street): Generator<void, void, void> {
  const { gb, road } = k;
  const jp = k.fam === 'japan';
  // (Off a stone street the mouth and the first metres are the same stone, to a band of granite across.)
  const stone = jp && !!(road as { pavedAt?(i: number): boolean }).pavedAt?.(s.i);
  // (As the street it leaves: dark where a hot spring keeps it wet in winter, its walks trodden grey.)
  // (At the edge of an onsen street: as most of the road along its mouth.)
  const warm = (road as { warmAt?(i: number): boolean }).warmAt?.bind(road);
  let dark = 0;
  if (stone && warm) for (let i = Math.ceil(s.mouth!.a); i <= s.mouth!.e; i++) dark += warm(i) ? 1 : -1;
  k.wetStone = dark > 0;
  const PAVING = stone ? (deepSnow(k.b) ? mul(STONE_WALK, 0.7) : STONE_WALK) : jp ? WALK_JP : INDUSTRY_PAVING;
  const KERBSTONE = stone ? 0x6e6a64 : jp ? mul(WALK_JP, 1.15) : INDUSTRY_KERB;
  const paveSurf = stone ? SURF.STONE : SURF.CONCRETE;
  const m = s.mouth!;
  const run = s.run!;
  const q = axisOf(s);
  const W = s.half;
  const h = m.head;
  const at = (t: number, off: number, lift = 0): V3 => {
    const p = onAxis(q, t, off);
    return [p.x, levelAt(run, t) + lift, p.z];
  };
  gb.at(0, 0, 0, 0);
  // ---- the mouth, cut out of the field
  let [t0, o0, o1] = [Math.min(...m.tc), -W - WALK, W + WALK];
  for (let i = Math.floor(m.a); i <= m.e + 1; i++) {
    const o = m.hand * road.halfAt(i);
    const p = alongAxis(q, road.xs[i] - road.dzs[i] * o, road.zs[i] + road.dxs[i] * o);
    // (And the back edge of its pavement there.)
    [t0, o0, o1] = [Math.min(t0, p.t - 1.8), Math.min(o0, p.off - 1.8), Math.max(o1, p.off + 1.8)];
  }
  const nt = Math.ceil((m.full - t0) / PIECE);
  const no = Math.ceil((o1 - o0) / PIECE);
  const grid: P[][] = [];
  for (let a = 0; a <= nt; a++) {
    const row: P[] = [];
    for (let b = 0; b <= no; b++) {
      const t = t0 + ((m.full - t0) * a) / nt;
      const off = o0 + ((o1 - o0) * b) / no;
      const p = onAxis(q, t, off);
      const e = atMouth(road, s.i, q, m, p.x, p.z);
      row.push({ x: p.x, z: p.z, y: mouthLevel(run, { ...e, a: Math.max(0, e.a) }), t, off, v: [e.f, e.a, e.i] });
    }
    grid.push(row);
    if (a % 3 === 2) yield;
  }
  const top = stone ? 0.09 : KERB + 0.03;
  const UNDER = under(Math.max(road.halfAt(Math.round(m.a)), road.halfAt(Math.round(m.e))));
  const EDGE = 1e-4;
  // (Japan: raised where the land at the road's edge would come up through it.)
  // (And a little round about: between two corners of a tile it may lie higher.)
  const lift = (p: P) => {
    if (!jp) return top;
    let g = road.heightAt(p.x, p.z);
    if (g > p.y - 0.05) for (const [a, b] of [[0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) g = Math.max(g, road.heightAt(p.x + a, p.z + b) - 0.02);
    return Math.max(top, g + 0.03 - p.y);
  };
  const face = (p: P, r: P, y0: number, y1: (p: P) => number, hex: number) => gb.quadW([p.x, p.y + y1(p), p.z], [r.x, r.y + y1(r), r.z], [r.x, r.y + y0, r.z], [p.x, p.y + y0, p.z], hex, 0.88);
  const piece = (tri: P[]) => {
    const all = keep(keep(tri, (p) => p.v[2] - m.a), (p) => m.e - p.v[2]);
    if (!all.length) return;
    const tar = keep(keep(all, (p) => 0.02 - p.v[0]), (p) => p.v[1] + UNDER);
    for (let i = 1; i + 1 < tar.length; i++)
      if (stone) flag(k, [tar[0], tar[i], tar[i + 1]], PAVE);
      else tarmacTri(k, ...([tar[0], tar[i], tar[i + 1]].map((p) => ({ x: p.x, z: p.z, u: wave(p.off / W), v: p.t })) as [TV, TV, TV]));
    const walk = keep(keep(keep(all, (p) => p.v[0]), (p) => WALK - p.v[0]), (p) => p.v[1]);
    if (!walk.length) return;
    gb.at(0, 0, 0, 0);
    gb.surf = paveSurf;
    for (const [part, hex] of [[keep(walk, (p) => STONE - p.v[0]), KERBSTONE], [keep(walk, (p) => p.v[0] - STONE), PAVING]] as const)
      for (let i = 1; i + 1 < part.length; i++) up(k, [part[0], part[i], part[i + 1]].map((p): V3 => [p.x, p.y + lift(p), p.z]) as [V3, V3, V3], hex);
    // Its faces: the kerb over the tarmac (or the road), and down to the land at its back.
    for (let i = 0; i < walk.length; i++) {
      const p = walk[i];
      const r = walk[(i + 1) % walk.length];
      const on = (g: (c: P) => number) => Math.abs(g(p)) < EDGE && Math.abs(g(r)) < EDGE;
      if (on((c) => c.v[0]) || on((c) => c.v[1])) face(p, r, jp ? -0.3 : -0.08, lift, mul(KERBSTONE, 0.92));
      else if (on((c) => c.v[0] - WALK)) face(p, r, -0.3, lift, mul(PAVING, 0.8));
    }
  };
  for (let a = 0; a < nt; a++) {
    if (a % 4 === 3) yield;
    for (let b = 0; b < no; b++) {
      const [p, r, u, w] = [grid[a][b], grid[a][b + 1], grid[a + 1][b + 1], grid[a + 1][b]];
      if (Math.max(p.v[1], r.v[1], u.v[1], w.v[1]) < -UNDER || Math.min(p.v[0], r.v[0], u.v[0], w.v[0]) > WALK) continue;
      piece([p, r, u]);
      piece([p, u, w]);
    }
  }
  // ---- the street
  const ts: number[] = stone ? [m.full, m.full + STONE_IN, m.full + STONE_IN + GRANITE] : [];
  for (let t = stone ? m.full + STONE_IN + GRANITE + 2 : m.full; t < h.t - 0.5; t += 2) ts.push(t);
  ts.push(h.t);
  const square = h.kind === 'square';
  for (let i = 0; i + 1 < ts.length; i++) {
    if (i % 5 === 0) yield;
    const [a, b] = [ts[i], ts[i + 1]];
    const offs = [-W, -W / 2, 0, W / 2, W];
    for (let c = 0; c < 4; c++) {
      const v = (t: number, o: number): TV => ({ ...onAxis(q, t, o), u: wave(o / W), v: t });
      if (stone && i < 2) {
        const mid = (a + b) / 2;
        for (const [t0, t1] of i ? [[a, b]] : [[a, mid], [mid, b]]) {
          flag(k, [v(t0, offs[c]), v(t0, offs[c + 1]), v(t1, offs[c])], i ? BAND_HEX : PAVE);
          flag(k, [v(t0, offs[c + 1]), v(t1, offs[c + 1]), v(t1, offs[c])], i ? BAND_HEX : PAVE);
        }
        continue;
      }
      tarmacTri(k, v(a, offs[c]), v(a, offs[c + 1]), v(b, offs[c]));
      tarmacTri(k, v(a, offs[c + 1]), v(b, offs[c + 1]), v(b, offs[c]));
    }
    gb.at(0, 0, 0, 0);
    gb.surf = paveSurf;
    // (Next to the mouth the land may still come up, as there.)
    const on = (t: number, off: number): V3 => {
      const c = onAxis(q, t, off);
      const y = levelAt(run, t);
      return [c.x, y + (t < m.full + 4 ? lift({ ...c, y, t, off, v: [0, 0, 0] }) : top), c.z];
    };
    for (const g of [-1, 1]) {
      up4(k, on(a, g * W), on(b, g * W), on(b, g * (W + STONE)), on(a, g * (W + STONE)), KERBSTONE);
      up4(k, on(a, g * (W + STONE)), on(b, g * (W + STONE)), on(b, g * (W + WALK)), on(a, g * (W + WALK)), PAVING);
      gb.quadW(on(a, g * W), on(b, g * W), at(b, g * W, -0.08), at(a, g * W, -0.08), mul(KERBSTONE, 0.92), 0.88);
      gb.quadW(on(a, g * (W + WALK)), on(b, g * (W + WALK)), at(b, g * (W + WALK), -0.3), at(a, g * (W + WALK), -0.3), mul(PAVING, 0.8), 0.88);
    }
  }
  if ((k.surface ?? k.b.roadKind) === 'tarmac') {
    // Lines from behind the give-way marks at the mouth to a little before its end.
    const paint = k.paint ?? gb;
    const from = m.full + (stone ? STONE_IN + GRANITE + 0.3 : 2.6);
    const len = h.t - 1 - from;
    if (len > 2) streetLines(paint, (t, off) => at(from + t * len, off, 0.045), len, W, jp);
    paint.at(0, 0, 0, 0);
    paint.surf = SURF.CONCRETE;
    // (Japan drives on the left: a stop line across the half that comes out.)
    if (jp) {
      if (!stone) up4(k, at(m.full + 0.9, 0.1, 0.065), at(m.full + 1.35, 0.1, 0.065), at(m.full + 1.35, W - 0.3, 0.065), at(m.full + 0.9, W - 0.3, 0.065), 0xd6d6ce, paint);
    } else for (const row of [0, 0.45]) for (let o = -W + 0.35; o < W - 0.5; o += 0.95) up4(k, at(m.full + 0.8 + row, o, 0.065), at(m.full + 1.05 + row, o, 0.065), at(m.full + 1.05 + row, o + 0.6, 0.065), at(m.full + 0.8 + row, o + 0.6, 0.065), 0x9a9a96, paint);
  }
  yield;
  // The rally's closure, square across it just past the corners.
  const c = onAxis(q, m.full + 2.4, 0);
  closure(k, [c.x, levelAt(run, m.full + 2.4) + 0.04, c.z], q.ux, q.uz, W);
  if (jp) {
    yield;
    yield* japanEnd(k, s, { paving: PAVING, kerb: KERBSTONE, surf: paveSurf, top });
    return;
  }
  // Lamps, on alternate sides.
  let side = m.hand;
  for (let t = m.full + 9; t < h.t - 4; t += 24, side = -side as 1 | -1) lamp(k, at(t, side * (W + WALK - 0.25), top), Math.atan2(side * q.uz, -side * q.ux));
  yield;
  if (square) squareAt(k, s);
  if (h.kind === 'gate') gateAt(k, s);
}

type TV = { x: number; z: number; u: number; v: number };

/** The surfaces of a Japanese street's end: the bend or lane it runs on in, or the floor of what it leads to.
 *  What stands there is drawn by nipponEnds.ts. */
function* japanEnd(k: Kit, s: Street, w: { paving: number; kerb: number; surf: Surf; top: number }): Generator<void, void, void> {
  const { gb } = k;
  const q = axisOf(s);
  const h = s.mouth!.head;
  const y0 = levelAt(s.run!, h.t);
  const { top } = w;
  gb.at(0, 0, 0, 0);
  const T = h.tail;
  if (T) {
    const n = Math.ceil(T.len / 1.6);
    const at = (d: number, o: number, lift: number): V3 => {
      const p = onTail(q, h.t, T, d, o);
      return [p.x, tailLevel(T, d) + lift, p.z];
    };
    for (let i = 0; i < n; i++) {
      if (i % 5 === 4) yield;
      const [a, b] = [(i / n) * T.len, ((i + 1) / n) * T.len];
      const [ha, hb, wa, wb] = [tailHalf(T, a), tailHalf(T, b), tailWalk(T, a), tailWalk(T, b)];
      const v = (d: number, half: number, u: number): TV => ({ ...onTail(q, h.t, T, d, u * half), u, v: h.t + d });
      for (const u of [-1, -0.5, 0, 0.5]) {
        tarmacTri(k, v(a, ha, u), v(a, ha, u + 0.5), v(b, hb, u));
        tarmacTri(k, v(a, ha, u + 0.5), v(b, hb, u + 0.5), v(b, hb, u));
      }
      gb.surf = w.surf;
      for (const g of [-1, 1]) {
        const [a0, a1, a2] = [ha, ha + STONE, ha + wa].map((o) => at(a, g * o, top));
        const [b0, b1, b2] = [hb, hb + STONE, hb + wb].map((o) => at(b, g * o, top));
        up4(k, a0, b0, b1, a1, w.kerb);
        up4(k, a1, b1, b2, a2, w.paving);
        const down = (p: V3, d: number): V3 => [p[0], p[1] - d, p[2]];
        gb.quadW(a0, b0, down(b0, top + 0.08), down(a0, top + 0.08), mul(w.kerb, 0.92), 0.88);
        gb.quadW(a2, b2, down(b2, top + 0.3), down(a2, top + 0.3), mul(w.paving, 0.8), 0.88);
      }
    }
    return;
  }
  // A floor from edge to edge: tarmac where cars go, else flagstones; a kerb round it, open where the street comes in.
  const at = (t: number, off: number, lift: number): V3 => {
    const p = onAxis(q, h.t + t, off);
    return [p.x, y0 + lift, p.z];
  };
  const [nx, nz] = [Math.ceil((2 * h.hw) / 2.4), Math.ceil(h.d / 2.4)];
  for (let a = 0; a < nz; a++) {
    if (a % 3 === 2) yield;
    for (let b = 0; b < nx; b++) {
      const v = (i: number, j: number): TV => ({ ...onAxis(q, h.t + (i / nz) * h.d, -h.hw + (j / nx) * 2 * h.hw), u: wave((-h.hw + (j / nx) * 2 * h.hw) / s.half), v: h.t + (i / nz) * h.d });
      const [p, r, u, x] = [v(a, b), v(a, b + 1), v(a + 1, b), v(a + 1, b + 1)];
      if (h.kind === 'lot') tarmacTri(k, p, r, u), tarmacTri(k, r, x, u);
      else flag(k, [p, r, u], PAVE), flag(k, [r, x, u], PAVE);
    }
  }
  gb.at(0, 0, 0, 0);
  gb.surf = w.surf;
  const edge = (t0: number, o0: number, t1: number, o1: number) => {
    // A kerb stone's width outward of the line, its two faces.
    const [dt, dof] = [t1 - t0, o1 - o0];
    const l = Math.hypot(dt, dof) || 1;
    const [nt, no] = [(-dof / l) * STONE, (dt / l) * STONE];
    const [a, b, c, d] = [at(t0, o0, top), at(t1, o1, top), at(t1 + nt, o1 + no, top), at(t0 + nt, o0 + no, top)];
    up4(k, a, b, c, d, w.kerb);
    for (const [p, r] of [[a, b], [d, c]]) gb.quadW(p, r, [r[0], y0 - 0.25, r[2]], [p[0], y0 - 0.25, p[2]], mul(w.kerb, 0.9), 0.88);
  };
  const W = s.half;
  edge(0, h.hw - STONE, h.d, h.hw - STONE);
  edge(h.d, -h.hw + STONE, 0, -h.hw + STONE);
  edge(h.d - STONE, h.hw, h.d - STONE, -h.hw);
  if (h.hw > W + WALK + 0.5) {
    edge(STONE, -h.hw, STONE, -W - WALK);
    edge(STONE, W + WALK, STONE, h.hw);
  }
  if (h.kind === 'lot') {
    // White bay lines along the far side.
    const paint = k.paint ?? gb;
    paint.at(0, 0, 0, 0);
    paint.surf = SURF.CONCRETE;
    for (let i = 0; i <= 6; i++) {
      const o = (i - 3) * 2.9;
      up4(k, at(h.d - 5.8, o - 0.06, 0.065), at(h.d - 5.8, o + 0.06, 0.065), at(h.d - 1.2, o + 0.06, 0.065), at(h.d - 1.2, o - 0.06, 0.065), 0xd6d6ce, paint);
    }
  }
}

/** A triangle of paving, facing up whichever way round its corners came. */
function up(k: Kit, [a, b, c]: [V3, V3, V3], hex: number, gb = k.gb): void {
  if ((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) >= 0) gb.triW(a, b, c, hex);
  else gb.triW(a, c, b, hex);
}
function up4(k: Kit, a: V3, b: V3, c: V3, d: V3, hex: number, gb = k.gb): void {
  up(k, [a, b, c], hex, gb);
  up(k, [a, c, d], hex, gb);
}

function lamp(k: Kit, p: V3, yaw: number): void {
  const { gb, win, night } = k;
  knockable(
    k,
    'utilityPole',
    p[0],
    p[1],
    p[2],
    yaw,
    () => {
      gb.at(p[0], p[1], p[2], yaw);
      win.at(p[0], p[1], p[2], yaw);
      gb.surf = SURF.STEEL;
      gb.cylinder(0, 0, 0.08, -0.3, 5.4, 0x4a4c50, 0, 0, 6);
      gb.box(0, 5.4, 0.6, 0.08, 0.08, 1.2, 0x4a4c50);
      gb.box(0, 5.34, 1.15, 0.3, 0.12, 0.55, 0x5a5c60);
      win.surf = SURF.GLASS;
      win.box(0, 5.26, 1.15, 0.26, 0.06, 0.45, night ? 0xffa23a : 0x8a8c90);
    },
    true,
  );
}

/** A small paved square: the way round a planted middle, pavement along its sides. */
function squareAt(k: Kit, s: Street): void {
  const { gb } = k;
  const { head: h } = s.mouth!;
  const q = axisOf(s);
  const y = levelAt(s.run!, h.t);
  const at = (t: number, off: number, lift: number): V3 => {
    const p = onAxis(q, h.t + t, off);
    return [p.x, y + lift, p.z];
  };
  const top = KERB + 0.03;
  const [PAVING, KERBSTONE] = [INDUSTRY_PAVING, INDUSTRY_KERB];
  const I = h.hw - 2;
  // The way: the street's own surface, from edge to edge.
  const nx = Math.ceil((2 * I) / 3);
  const nz = Math.ceil((h.d - 2) / 3);
  for (let a = 0; a < nz; a++)
    for (let b = 0; b < nx; b++) {
      const v = (i: number, j: number): TV => {
        const t = (i / nz) * (h.d - 2);
        const o = -I + (j / nx) * 2 * I;
        return { ...onAxis(q, h.t + t, o), u: wave(o / s.half), v: h.t + t };
      };
      tarmacTri(k, v(a, b), v(a, b + 1), v(a + 1, b));
      tarmacTri(k, v(a, b + 1), v(a + 1, b + 1), v(a + 1, b));
    }
  // Pavement round it, open where the street comes in.
  gb.at(0, 0, 0, 0);
  gb.surf = SURF.CONCRETE;
  const W = s.half;
  const slab = (t0: number, t1: number, a: number, b: number) => {
    up4(k, at(t0, a, top), at(t0, b, top), at(t1, b, top), at(t1, a, top), PAVING);
    for (const [p, r] of [[at(t0, a, 0), at(t0, b, 0)], [at(t0, b, 0), at(t1, b, 0)], [at(t1, b, 0), at(t1, a, 0)], [at(t1, a, 0), at(t0, a, 0)]]) gb.quadW([p[0], p[1] + top, p[2]], [r[0], r[1] + top, r[2]], [r[0], r[1] - 0.25, r[2]], [p[0], p[1] - 0.25, p[2]], KERBSTONE, 0.88);
  };
  for (const g of [-1, 1]) {
    slab(0, WALK, g * W, g * h.hw);
    slab(WALK, h.d - 2, g * I, g * h.hw);
  }
  slab(h.d - 2, h.d, -h.hw, h.hw);
  // The middle: a kerbed bed with a tree, and an old flywheel set up beside it.
  const mid = at(h.d / 2 - 0.4, 0, 0);
  const rot = Math.atan2(q.ux, q.uz);
  gb.at(mid[0], mid[1], mid[2], rot);
  gb.surf = SURF.CONCRETE;
  gb.cylinder(0, 0, 2.6, -0.2, 0.34, KERBSTONE, 0, KERBSTONE, 14);
  gb.surf = SURF.GRAIN;
  gb.cylinder(0, 0, 2.3, 0.3, 0.4, mul(k.b.grassColor, 0.9), 0, mul(k.b.grassColor, 0.95), 14);
  gb.surf = SURF.TIMBER;
  gb.cylinder(-0.7, 0.3, 0.16, 0.3, 2.6, 0x5a4634, 0, 0, 6);
  gb.surf = SURF.GRAIN;
  const leaf = k.b.season === 'winter' ? 0x5e564a : k.b.season === 'autumn' ? 0xa87030 : mul(k.b.leafColor, 0.9);
  gb.cylinder(-0.7, 0.3, 1.2, 2.1, 3.2, leaf, 0.6, mul(leaf, 1.1), 7);
  gb.cylinder(-0.5, 0.2, 0.9, 3.0, 4.1, mul(leaf, 1.05), 0.7, mul(leaf, 1.15), 7);
  gb.surf = SURF.CONCRETE;
  gb.box(1.1, 0.6, -0.6, 1.0, 0.6, 0.7, 0x9a9892);
  gb.surf = SURF.STEEL;
  for (let a = 0; a < 12; a++) {
    const f = (a / 12) * Math.PI * 2;
    gb.box(1.1 + Math.cos(f) * 0.75, 1.65 + Math.sin(f) * 0.75, -0.6, 0.36, 0.36, 0.2, 0x7a3a2c);
  }
  gb.box(1.1, 1.65, -0.6, 1.4, 0.12, 0.12, 0x6a3428);
  gb.box(1.1, 1.65, -0.6, 0.12, 1.4, 0.12, 0x6a3428);
  // Bollards where the square begins.
  for (const g of [-1, 1]) {
    const b = at(0.5, g * (W + 0.5), top);
    gb.at(b[0], b[1], b[2], 0);
    gb.surf = SURF.STEEL;
    gb.cylinder(0, 0, 0.09, -0.1, 0.85, 0x2c2e32, 0.06, 0x2c2e32, 6);
  }
}

/** Closed lattice gates between brick piers, a fence to either side: one sees on through them. */
function gateAt(k: Kit, s: Street): void {
  const { gb } = k;
  const h = s.mouth!.head;
  const q = axisOf(s);
  const c = onAxis(q, h.t + 0.4, 0);
  const y = levelAt(s.run!, h.t);
  gb.at(c.x, y, c.z, Math.atan2(q.ux, q.uz));
  const W = s.half;
  for (const g of [-1, 1]) {
    gb.surf = SURF.BRICK;
    gb.box(g * (W + 0.35), 1.15, 0, 0.7, 2.9, 0.7, 0x7a4232);
    gb.surf = SURF.CONCRETE;
    gb.box(g * (W + 0.35), 2.68, 0, 0.86, 0.16, 0.86, 0x9a9892);
    gb.surf = SURF.STEEL;
    // A leaf: its frame, uprights and a brace.
    const x0 = g * W;
    const mid = x0 / 2;
    for (const yy of [0.25, 1.2, 2.1]) gb.box(mid, yy, 0, W - 0.08, 0.09, 0.07, 0x3c4248);
    for (let i = 0; i <= 10; i++) gb.box(x0 - (g * (W - 0.05) * i) / 10, 1.18, 0, i % 10 ? 0.045 : 0.1, 1.95, i % 10 ? 0.045 : 0.1, 0x3c4248);
    // The fence on from the pier.
    for (let i = 1; i <= 3; i++) gb.box(g * (W + 0.7 + i * 1.15), 0.85, 0, 0.08, 2.3, 0.08, 0x5a5c60);
    for (const yy of [0.3, 1.1, 1.9]) gb.box(g * (W + 0.7 + 1.75), yy, 0, 3.5, 0.05, 0.05, 0x6a6c70);
  }
  // A plate on it.
  gb.surf = SURF.PLASTER;
  gb.box(-W / 2, 1.55, -0.06, 1.1, 0.55, 0.03, 0xd8d4c4);
  gb.box(-W / 2, 1.62, -0.08, 0.9, 0.12, 0.01, 0xb02a20);
}

/** The road's own surface up to the kerb: its ribbon frays out before that, and grass showed between the two. */
function gutter(k: Kit, r: KerbRun): void {
  const { road } = k;
  const n = Math.max(1, Math.ceil((r.b - r.a) / 2.5));
  const row = (i: number): [TV, TV] => {
    const s = Math.max(0, Math.min(road.xs.length - 1.01, r.a + ((r.b - r.a) * i) / n));
    const j = Math.floor(s);
    const f = s - j;
    const mix = (l: ArrayLike<number>) => l[j] + (l[j + 1] - l[j]) * f;
    const half = road.halfAt(j) + (road.halfAt(j + 1) - road.halfAt(j)) * f;
    const at = (o: number, u: number): TV => ({ x: mix(road.xs) - mix(road.dzs) * r.side * o, z: mix(road.zs) + mix(road.dxs) * r.side * o, u, v: s });
    return [at(half - under(half), 0.75), at(half + 0.12, 1)];
  };
  let a = row(0);
  for (let i = 1; i <= n; i++) {
    const b = row(i);
    k.surface = (road as { roadKindAt?(i: number): NonNullable<Kit['surface']> | null }).roadKindAt?.(Math.round(r.a + ((r.b - r.a) * (i - 0.5)) / n)) ?? null;
    tarmacTri(k, a[0], a[1], b[0]);
    tarmacTri(k, a[1], b[1], b[0]);
    a = b;
  }
  k.surface = null;
}

/** The pavements along the road between the fronts and the mouths. */
export function* kerbRuns(k: Kit, runs: KerbRun[]): Generator<void, void, void> {
  const { gb, road } = k;
  const jp = k.fam === 'japan';
  const PAVING = jp ? WALK_JP : INDUSTRY_PAVING;
  const KERBSTONE = jp ? mul(WALK_JP, 1.15) : INDUSTRY_KERB;
  gb.at(0, 0, 0, 0);
  gb.surf = SURF.CONCRETE;
  for (const r of runs) {
    yield;
    gutter(k, r);
    if (r.front) continue;
    gb.surf = SURF.CONCRETE;
    const n = Math.max(1, Math.ceil((r.b - r.a) / 2));
    const row = (i: number) => {
      const s = r.a + ((r.b - r.a) * i) / n;
      return [0, STONE / WALK, 1].map((u): V3 => {
        const p = kerbPoint(r, road, s, u);
        return [p.x, Math.max(p.y, road.heightAt(p.x, p.z) + 0.03), p.z];
      });
    };
    let a = row(0);
    for (let i = 0; i < n; i++) {
      const b = row(i + 1);
      up4(k, a[0], b[0], b[1], a[1], KERBSTONE);
      up4(k, a[1], b[1], b[2], a[2], PAVING);
      const down = (p: V3, d: number): V3 => [p[0], road.heightAt(p[0], p[2]) - d, p[2]];
      gb.quadW(a[0], b[0], down(b[0], 0.05), down(a[0], 0.05), mul(KERBSTONE, 0.92), 0.88);
      gb.quadW(a[2], b[2], down(b[2], 0.25), down(a[2], 0.25), mul(PAVING, 0.8), 0.88);
      a = b;
    }
  }
}
