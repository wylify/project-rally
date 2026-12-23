// Side streets of the industrial lands (package V1) and of Japan (V2, japanStreets.ts): one plan for each, made when it is laid and
// read by everything that touches it: the ground set for the car (townGround.ts), the drawing
// (streetMesh.ts), the road's lines, whatever keeps clear of it, and scripts/street-check.ts.
//
// A side street leaves the road on the outside of a square turn, at a slant, somewhere in the bend.
// So its mouth is not a cut across it but a shape: `Mouth.kerb(x, z)` is the distance from the kerb
// (below 0: tarmac, 0 to STREET_WALK: pavement), the road's edge and the street's edges joined by a
// round corner on either side. The tarmac, kerb and pavement are all cut out of that one field, so
// there is no gap, step or loose corner at any angle, in any bend, on any slope.
//
// It leads to a yard with an open gate, to a small square, or, where there is no room for either,
// to a closed lattice gate one can see through; never to a wall.
//
// Pure data and numbers. Nothing here draws from the fabric's own stream.

import type { FabricRoad, Plot, Street, StreetRun } from './fabric';
import { besideTail, tailLevel, tailPoint, type Tail } from './streetTails';

/** Half the carriageway. */
export const HALF = 3.4;
/** Pavement width (townKit.ts STREET_WALK, which cannot be read while the modules load). */
export const WALK = 1.3;
/** Steepest a street climbs or falls. */
export const GRADE = 0.12;
/** How much its slope may change in a metre. */
export const EASE = 0.022;
/** How far from the road's edge the ground goes over from the road's level to the street's. */
const BLEND = 8;
/** Level ground past the pavement: a grid cell's diagonal. */
export const BAND = 3.6;
/** Steepest bank beyond it. */
const BANK = 0.55;
/** The most the land may stand over or under the street beside it. */
export const MOST = 3;
/** Shortest street worth building, past its corners. */
const SHORTEST = 16;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Industry: yard, square, gate. Japan: it bends away, narrows to a lane, leads to a wayside shrine, a small square, a coin car park, a roofed gate. */
export type HeadKind = 'yard' | 'square' | 'gate' | 'bend' | 'lane' | 'shrine' | 'plaza' | 'lot' | 'mon';

/** What the street leads to: from `t` m along it, `hw` to either side, `d` deep. */
export interface Head {
  kind: HeadKind;
  t: number;
  hw: number;
  d: number;
  /** Japan: how it runs on past `t` (bend, lane). */
  tail?: Tail;
}

export interface Mouth {
  /** The side of the road it leaves on (+1 is the driver's right). */
  hand: 1 | -1;
  /** Road samples between which its corners reach. */
  a: number;
  e: number;
  /** Where its left (off < 0) and right edges leave the road, and the corner's radius there. */
  tc: [number, number];
  r: [number, number];
  /** Its corners' ground beside the road, as a box. */
  verge: { x: number; z: number; rot: number; hw: number; hd: number };
  /** From here on it is a plain street, with straight kerbs. */
  full: number;
  head: Head;
}

type Road = Pick<FabricRoad, 'xs' | 'zs' | 'ys' | 'dxs' | 'dzs' | 'halfAt'> & { bank?: ArrayLike<number> };

export interface AtRoad {
  /** Distance outside the road's edge on side `hand` (below 0: on the road or across it). */
  a: number;
  /** The road sample beside it, with its fraction. */
  i: number;
  /** Height of the road at its edge there. */
  y: number;
}

/** Where (x, z) lies beside the stretch of road round sample i0, measured to the line itself (not on the ground's grid). */
export function besideRoad(road: Road, i0: number, hand: number, x: number, z: number, reach = 60): AtRoad {
  let best = Infinity;
  let at = i0;
  const lo = Math.max(0, Math.floor(i0 - reach));
  const hi = Math.min(road.xs.length - 2, Math.ceil(i0 + reach));
  for (let k = lo; k <= hi; k++) {
    const ex = road.xs[k + 1] - road.xs[k];
    const ez = road.zs[k + 1] - road.zs[k];
    const f = clamp(((x - road.xs[k]) * ex + (z - road.zs[k]) * ez) / (ex * ex + ez * ez || 1), 0, 1);
    const d = (road.xs[k] + ex * f - x) ** 2 + (road.zs[k] + ez * f - z) ** 2;
    if (d < best) (best = d), (at = k + f);
  }
  const k = Math.min(road.xs.length - 2, Math.floor(at));
  const f = at - k;
  const mix = (l: ArrayLike<number>) => l[k] + (l[k + 1] - l[k]) * f;
  const half = road.halfAt(k) + (road.halfAt(k + 1) - road.halfAt(k)) * f;
  const lat = (x - mix(road.xs)) * -mix(road.dzs) + (z - mix(road.zs)) * mix(road.dxs);
  const d = Math.sqrt(best) * (lat * hand >= 0 ? 1 : -1);
  return { a: d - half, i: at, y: mix(road.ys) - (road.bank ? mix(road.bank) * hand * half : 0) };
}

export interface Axis {
  x0: number;
  z0: number;
  ux: number;
  uz: number;
}

export function axisOf(s: Street): Axis {
  const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1;
  return { x0: s.x0, z0: s.z0, ux: (s.x1 - s.x0) / len, uz: (s.z1 - s.z0) / len };
}
export const onAxis = (q: Axis, t: number, off: number) => ({ x: q.x0 + q.ux * t - q.uz * off, z: q.z0 + q.uz * t + q.ux * off });
export function alongAxis(q: Axis, x: number, z: number): { t: number; off: number } {
  const ex = x - q.x0;
  const ez = z - q.z0;
  return { t: ex * q.ux + ez * q.uz, off: -ex * q.uz + ez * q.ux };
}

export interface AtMouth extends AtRoad {
  /** Distance from the kerb: below 0 on the tarmac, to WALK on the pavement. */
  f: number;
  t: number;
  off: number;
}

/** (x, z) in the shape of a street and its mouth. */
export function atMouth(road: Road, i0: number, q: Axis, m: Pick<Mouth, 'hand' | 'tc' | 'r'>, x: number, z: number): AtMouth {
  const { t, off } = alongAxis(q, x, z);
  const e = besideRoad(road, i0, m.hand, x, z);
  const k = off < 0 ? 0 : 1;
  const b = Math.abs(off) - HALF;
  // (The corner fades out back along the road, which there runs all but beside the street.)
  const r = Math.max(0.01, m.r[k] * smooth(m.tc[k] - 9, m.tc[k] - 1, t));
  const f = Math.max(r, Math.min(e.a, b)) - Math.hypot(Math.max(r - e.a, 0), Math.max(r - b, 0));
  return { ...e, f, t, off };
}

/** The street's own level `t` m along it. */
export function levelAt(run: StreetRun, t: number): number {
  const lv = run.lv;
  const k = clamp(t, 0, lv.length - 1);
  const i = Math.max(0, Math.min(lv.length - 2, Math.floor(k)));
  return lv.length > 1 ? lv[i] + (lv[i + 1] - lv[i]) * (k - i) : lv[0];
}

/** The ground's height in the mouth: the road's at its edge, going over into the street's. */
export function mouthLevel(run: StreetRun, p: AtRoad & { t: number }): number {
  const y = levelAt(run, p.t);
  return p.y + (y - p.y) * smooth(0, BLEND, p.a);
}

// ------------------------------------------------------------------ laying one

export interface StreetEnv {
  road: FabricRoad;
  /** Water, set pieces and the like. */
  blocked(x: number, z: number): boolean;
  /** Does this box lie on something laid already? */
  taken(b: { x: number; z: number; rot: number; hw: number; hd: number }, pad: number): boolean;
}

/** What a landscape's own choice of an end goes by. */
export interface HeadCtx {
  q: Axis;
  /** From where on the street runs straight, and as far as it can. */
  full: number;
  end: number;
  lv: number[];
  fits(h: Head): boolean;
  /** Dry, free and `least` m off the road, `t` along and `off` to the right. */
  clear(t: number, off: number, least: number): boolean;
  land(t: number, off: number): number;
}

/** The way a street from the turn at sample i runs, or null where there is no room for one. `len`: as far as it may go.
 *  `own`: Japan: how tight its corners are (1: as wide as they get), and what it leads to. */
export function planSideStreet(env: StreetEnv, i: number, x0: number, z0: number, ux: number, uz: number, len: number, r: () => number, own?: { tight: number; head(c: HeadCtx): Head | null }): Street | null {
  const { road } = env;
  const q: Axis = { x0, z0, ux, uz };
  const rolls = [r(), r(), r()];
  // Which side it leaves on, and where its middle and its two edges come off the road.
  const far = onAxis(q, 20, 0);
  const near = besideRoad(road, i, 1, far.x, far.z);
  const hand: 1 | -1 = near.a + road.halfAt(Math.round(near.i)) > 0 ? 1 : -1;
  const leaves = (off: number): number => {
    for (let t = 24; t > -16; t -= 0.25) {
      const p = onAxis(q, t, off);
      if (besideRoad(road, i, hand, p.x, p.z).a <= 0) return t + 0.25;
    }
    return NaN;
  };
  const mouth = leaves(0);
  const tc: [number, number] = [leaves(-HALF), leaves(HALF)];
  if (Number.isNaN(mouth + tc[0] + tc[1]) || mouth > 14) return null;
  // The flatter an edge leaves the road, the tighter its corner (it would run on for ever).
  const R = tc.map((t, k) => {
    const p = onAxis(q, t, (k ? 1 : -1) * HALF);
    const at = Math.round(besideRoad(road, i, hand, p.x, p.z).i);
    return (1.6 + 3.6 * Math.abs(ux * -road.dzs[at] + uz * road.dxs[at])) * (own?.tight ?? 1);
  }) as [number, number];
  const shape = { hand, tc, r: R };
  const at = (x: number, z: number) => atMouth(road, i, q, shape, x, z);
  // How far along the road its corners reach.
  const m0 = onAxis(q, mouth, 0);
  const im = Math.round(at(m0.x, m0.z).i);
  const reach = (way: number): number => {
    let j = im;
    for (let k = 0; k < 30; k++, j += way) {
      if (j < 1 || j > road.xs.length - 2) break;
      const o = hand * (road.halfAt(j) + 0.05);
      const p = at(road.xs[j] - road.dzs[j] * o, road.zs[j] + road.dxs[j] * o);
      if (k > 2 && Math.abs(p.off) > HALF && p.f > -0.03) break;
    }
    return j;
  };
  const a = reach(-1) - 1;
  const e = reach(1) + 1;
  // From where on its kerbs run straight, clear of the road's.
  let full = Math.max(tc[0], tc[1]);
  const straight = (t: number) =>
    [-1, 1].every((s) => {
      const p = onAxis(q, t, s * (HALF + WALK));
      return at(p.x, p.z).a > Math.max(R[0], R[1]) + WALK;
    });
  while (full < 40 && !straight(full)) full += 0.5;
  if (full >= 40) return null;
  // (V2: nothing of a creek, a gate or a bridge in the mouth.)
  if (own)
    for (let t = Math.min(tc[0], tc[1]) - 12; t < full; t += 1.5)
      for (let o = -15; o <= 15; o += 1.5) {
        const p = onAxis(q, t, o);
        const w = at(p.x, p.z);
        if (w.a > 0.4 && w.i > a && w.i < e && w.f < WALK && env.blocked(p.x, p.z)) return null;
      }
  // Its level: off the road at the road's own slope, then after the land.
  const G = (t: number, off: number) => {
    const p = onAxis(q, t, off);
    return road.heightAt(p.x, p.z);
  };
  const edge = (t: number) => {
    const p = onAxis(q, t, 0);
    return besideRoad(road, i, hand, p.x, p.z).y;
  };
  const y0 = edge(mouth);
  let slope = clamp((edge(mouth + 1) - edge(mouth - 2)) / 3, -GRADE, GRADE);
  let y = y0;
  let end = len;
  const lv: number[] = [];
  for (let t = 0; t <= len; t++) {
    if (t > mouth) {
      const g = (G(t + 4, -HALF) + G(t + 4, 0) + G(t + 4, HALF)) / 3;
      slope += clamp(clamp((g - y) / 6, -GRADE, GRADE) - slope, -EASE, EASE);
      y += slope;
    }
    lv.push(y);
    if (t < full) continue;
    const wide = HALF + WALK + BAND;
    if (Math.max(Math.abs(G(t, 0) - y), Math.abs(G(t, -wide) - y), Math.abs(G(t, wide) - y)) > MOST) {
      end = t - 1;
      break;
    }
  }
  const clear = (t: number, off: number, least: number) => {
    const p = onAxis(q, t, off);
    const ni = road.nearestIndex(p.x, p.z);
    return !env.blocked(p.x, p.z) && road.distanceToRoad(p.x, p.z) > road.halfAt(ni < 0 ? i : ni) + least;
  };
  for (let t = Math.ceil(full); t <= end; t++) if (![-1, 0, 1].every((s) => clear(t, s * (HALF + WALK + 1), 1.5))) end = t - 1;
  // Where it leads: the furthest place with room for what the roll asks for, else the next best.
  const fits = (h: Head): boolean => {
    const c = onAxis(q, h.t + h.d / 2, 0);
    if (env.taken({ x: c.x, z: c.z, rot: Math.atan2(-ux, -uz), hw: h.hw, hd: h.d / 2 }, 1)) return false;
    const y = lv[Math.min(lv.length - 1, Math.floor(h.t))];
    for (let t = 0; t <= h.d; t += h.d / Math.ceil(h.d / 4))
      for (let o = -h.hw; o <= h.hw + 0.01; o += h.hw / Math.ceil(h.hw / 4)) {
        if (!clear(h.t + t, o, 4)) return false;
        if (h.kind !== 'gate' && Math.abs(G(h.t + t, o) - y) > MOST - 0.4) return false;
      }
    return true;
  };
  const order: HeadKind[] = own ? [] : rolls[0] < 0.55 ? ['yard', 'square', 'gate'] : ['square', 'yard', 'gate'];
  let head: Head | null = own ? own.head({ q, full, end, lv, fits, clear, land: G }) : null;
  for (const kind of order) {
    const [hw, d] = kind === 'yard' ? [10 + Math.round(rolls[1] * 3), 17 + Math.round(rolls[2] * 5)] : kind === 'square' ? [11, 21] : [HALF + WALK + 3, 1];
    const last = kind === 'gate' ? end : Math.min(end, len - d * 0.6);
    for (let t = Math.floor(last); !head && t >= full + SHORTEST; t -= 3) if (fits({ kind, t, hw, d })) head = { kind, t, hw, d };
    if (head) break;
  }
  if (!head) return null;
  lv.length = Math.min(lv.length, head.t + 1);
  const stop = onAxis(q, head.t, 0);
  const [p0, p1] = [a, e].map((j) => ({ x: road.xs[j] - road.dzs[j] * hand * road.halfAt(j), z: road.zs[j] + road.dxs[j] * hand * road.halfAt(j) }));
  const rot = Math.atan2(p1.x - p0.x, p1.z - p0.z);
  const verge = { x: (p0.x + p1.x) / 2 - Math.cos(rot) * hand * 2.2, z: (p0.z + p1.z) / 2 + Math.sin(rot) * hand * 2.2, rot, hw: 2.4, hd: Math.hypot(p1.x - p0.x, p1.z - p0.z) / 2 };
  return {
    i,
    x0,
    z0,
    x1: stop.x,
    z1: stop.z,
    half: HALF,
    y: y0,
    run: { mouth, end: head.t, lv, drop: false },
    mouth: { hand, a, e, tc, r: R, full, head, verge },
  };
}

/** A point on a street's tail in the world, with its heading as a yaw. */
export function onTail(q: Axis, t0: number, tail: Pick<Tail, 'turn' | 'R' | 'ang'>, w: number, o: number): { x: number; z: number; rot: number } {
  const p = tailPoint(tail, w, o);
  return { ...onAxis(q, t0 + p.a, p.b), rot: Math.atan2(q.ux * p.da - q.uz * p.db, q.uz * p.da + q.ux * p.db) };
}

/** The boxes a tail takes up. */
export function tailBoxes(q: Axis, t0: number, tail: Tail): { x: number; z: number; rot: number; hw: number; hd: number }[] {
  const n = Math.ceil(tail.len / 4);
  return Array.from({ length: n }, (_, k) => ({ ...onTail(q, t0, tail, ((k + 0.5) * tail.len) / n, 0), hw: Math.max(...tail.half) + Math.max(...tail.walk), hd: tail.len / n / 2 + 0.4 }));
}

/** The boxes a street takes up: its mouth with the corners, the street, what it leads to. */
export function streetBoxes(s: Street): { x: number; z: number; rot: number; hw: number; hd: number }[] {
  const m = s.mouth!;
  const q = axisOf(s);
  const rot = Math.atan2(q.ux, q.uz);
  const box = (t0: number, t1: number, hw: number) => ({ ...onAxis(q, (t0 + t1) / 2, 0), rot, hw, hd: (t1 - t0) / 2 });
  const on = [m.verge, box(Math.min(...m.tc) - 1, m.full, HALF + WALK + 4), box(m.full, m.head.t, HALF + WALK)];
  if (m.head.tail) return [...on, ...tailBoxes(q, m.head.t, m.head.tail), ...(s.homes ?? []).map((h) => ({ x: h.x, z: h.z, rot: h.rot, hw: h.w / 2, hd: h.d / 2 }))];
  return [...on, box(m.head.t, m.head.t + m.head.d, m.head.hw), ...(s.homes ?? []).map((h) => ({ x: h.x, z: h.z, rot: h.rot, hw: h.w / 2, hd: h.d / 2 }))];
}

/**
 * The plots a street brings along: houses or sheds on both its sides, and the yard or the houses round
 * the square at its end. They stand on its pavement's back edge, level with it. Ids are the caller's.
 */
export function streetPlots(env: StreetEnv, s: Street, r: () => number, from: Pick<Plot, 'district' | 'density'>): Omit<Plot, 'id'>[] {
  const { road } = env;
  const m = s.mouth!;
  const q = axisOf(s);
  const out: Omit<Plot, 'id'>[] = [];
  const small = from.district === 'estate' || from.district === null;
  const inward = Math.atan2(-q.ux, -q.uz);
  const add = (t: number, off: number, rot: number, w: number, d: number, y: number, kind: Plot['kind'], storeys: number, over: Partial<Plot> = {}): boolean => {
    const c = onAxis(q, t, off);
    const seed = Math.floor(r() * 1e9);
    if (env.taken({ x: c.x, z: c.z, rot, hw: w / 2, hd: d / 2 }, 0.6)) return false;
    let low = Infinity;
    const cs = Math.cos(rot);
    const sn = Math.sin(rot);
    for (let a = 0; a <= 4; a++)
      for (let e = 0; e <= 4; e++) {
        const lx = (a / 4 - 0.5) * w;
        const lz = (e / 4 - 0.5) * d;
        const x = c.x + lx * cs + lz * sn;
        const z = c.z - lx * sn + lz * cs;
        const ni = road.nearestIndex(x, z);
        const g = road.heightAt(x, z);
        if (env.blocked(x, z) || road.distanceToRoad(x, z) < road.halfAt(ni < 0 ? s.i : ni) + 3) return false;
        if (kind !== 'yard' && (g > y + 2.4 || g < y - 3.2)) return false;
        low = Math.min(low, g);
      }
    out.push({ i: s.i, side: m.hand, row: 1, x: c.x, z: c.z, rot, w, d, kind, storeys, y, drop: kind === 'yard' ? 0 : Math.max(0, y - low), district: from.district, density: Math.max(0.5, from.density), seed, lane: true, ...over });
    return true;
  };
  const h = m.head;
  const yEnd = levelAt(s.run!, h.t) + 0.05;
  const mid = h.t + h.d / 2;
  if (h.kind === 'yard') add(mid, 0, inward, h.hw * 2, h.d, yEnd, 'yard', 0, { gateAt: 0 });
  if (h.kind === 'square') {
    // Two houses on its far side with a way through between them, one on either hand.
    for (const k of [-1, 1]) add(h.t + h.d + 5.2, k * 6.4, inward, 9.6, 10, yEnd + 0.1, 'building', 2);
    for (const k of [-1, 1]) add(mid, k * (h.hw + 5.2), Math.atan2(k * q.uz, -k * q.ux), 13, 10, yEnd + 0.1, 'building', 2);
  }
  // Along the street, side by side.
  for (const k of [-1, 1]) {
    let t = m.full + 2 + r() * 3;
    while (t < h.t - 7) {
      const w = small ? 7.5 + r() * 3 : 11 + r() * 8;
      const d = small ? 9 + r() * 2 : 10 + r() * 5;
      const fits = t + w <= h.t - 1;
      if (fits && r() < 0.86) {
        const at = t + w / 2;
        add(at, k * (HALF + WALK + 0.15 + d / 2), Math.atan2(k * q.uz, -k * q.ux), w, d, Math.max(levelAt(s.run!, t), levelAt(s.run!, t + w)) + 0.2, 'building', small || r() < 0.4 ? 2 : 1);
      }
      t += w + (small ? 0.7 : 1.5) + r() * (small ? 1.2 : 4);
    }
  }
  return out;
}

// ------------------------------------------------------------------ the ground under it

/** The ground set for a street, its mouth and its end; `bank`: the slopes beyond, down or up to the land. NaN: not its ground. */
export function streetGround(s: Street, road: FabricRoad, bank: boolean): (x: number, z: number) => number {
  const m = s.mouth!;
  const q = axisOf(s);
  const h = m.head;
  const end = levelAt(s.run!, h.t);
  return (x, z) => {
    const { t, off } = alongAxis(q, x, z);
    let out: number;
    let y: number;
    const jp = h.kind !== 'yard' && h.kind !== 'square' && h.kind !== 'gate';
    if (t >= h.t || (!jp && h.kind !== 'gate' && t > h.t - 6 && Math.abs(off) > HALF + WALK)) {
      out = h.kind === 'gate' ? Math.max(t - h.t - 1, Math.abs(off) - HALF - WALK) : Math.max(h.t - t, t - h.t - h.d, Math.abs(off) - h.hw);
      y = end;
    } else if (t > m.full) {
      out = Math.abs(off) - HALF - WALK;
      y = levelAt(s.run!, t);
    } else {
      const p = atMouth(road, s.i, q, m, x, z);
      if (p.a < -1 || p.i < m.a - 3 || p.i > m.e + 3) return NaN;
      // (Past the ends of its corners: no further than its own ground.)
      out = Math.max(p.f - WALK, (m.a - p.i) * 1.2, (p.i - m.e) * 1.2);
      y = mouthLevel(s.run!, p);
    }
    // (V2: before a wide end, whichever is nearer: the street's own edge or the end's.)
    if (jp && !h.tail && t < h.t) {
      const o = Math.max(h.t - t, Math.abs(off) - h.hw);
      if (o < out) (out = o), (y = end);
    }
    if (h.tail) {
      const b = besideTail(h.tail, t - h.t, off);
      if (t > h.t || b.out < out) (out = b.out), (y = tailLevel(h.tail, b.w));
    }
    if (out <= BAND) return bank ? NaN : y;
    if (!bank || out > BAND + 7) return NaN;
    // (V2: nor beside another stretch of the road, which has verges of its own.)
    if (jp) {
      const ni = road.nearestIndex(x, z);
      if (ni >= 0 && Math.abs(ni - s.i) > 60 && road.distanceToRoad(x, z) < road.halfAt(ni) + 10) return NaN;
    }
    const g = road.heightAt(x, z);
    return clamp(g, y - (out - BAND) * BANK, y + (out - BAND) * BANK);
  };
}

/** Is (x, z) on its tarmac or pavements (or the square's)? `margin`: or so near. */
export function onStreet(s: Street, road: FabricRoad, x: number, z: number, margin = 0): boolean {
  const m = s.mouth!;
  const q = axisOf(s);
  const { t, off } = alongAxis(q, x, z);
  if (m.head.tail) {
    if (besideTail(m.head.tail, t - m.head.t, off).out < margin) return true;
    if (t > m.head.t) return false;
  }
  if (t > m.head.t) return m.head.kind !== 'gate' && t < m.head.t + m.head.d + margin && Math.abs(off) < m.head.hw + margin;
  if (t < Math.min(...m.tc) - 26 || Math.abs(off) > 40) return false;
  if (t > m.full) return Math.abs(off) < HALF + WALK + margin;
  const p = atMouth(road, s.i, q, m, x, z);
  return p.a > -0.3 && p.f < WALK + margin && p.i > m.a - margin && p.i < m.e + margin;
}
