// The side streets of the Japanese landscapes (package V2): the same mouths as in the industrial towns
// (sideStreets.ts: road and street as one shape), fitted into a town that is already laid. The plots are
// laid round the plain strip a street used to be, and stay: a mouth takes a tighter corner first, then a
// plot that stands in it gives way at that side, and only what cannot is left out. A street beside a creek,
// a gate or a bridge that leaves no room for its mouth is not built.
//
// It leads somewhere: it bends away between houses, narrows into a lane, or ends at a wayside shrine, a small
// square, a coin car park or a roofed gate in a wall. The houses along it stand on the plan too, so the ground,
// the colliders, the trees and the drawing (nipponEnds.ts) all know them. Pure numbers; its random numbers are
// its own, so no plot, pole or wire laid before moves for them.

import type { Fabric, FabricRoad, Home, Plot, Street } from './fabric';
import type { DistrictKind } from './biomes';
import { stream } from './noise';
import { alongAxis, axisOf, GRADE, HALF, levelAt, MOST, onAxis, onStreet, onTail, planSideStreet, streetBoxes, tailBoxes, WALK, type Head, type HeadCtx, type HeadKind } from './sideStreets';
import { tailHalf, tailLevel, tailWalk, type Tail } from './streetTails';

const SALT = 0x3d9a41e7;
/** The stream the houses along a street were always rolled from (nipponLanes.ts). */
const HOME_SALT = 0x7b3e91c5;
/** Corners, from as wide as they get to the tightest. */
const TIGHT = [1, 0.7, 0.45];
/** The least straight street before its end begins (m past its corners). */
const LEAST = 7;

interface Box {
  x: number;
  z: number;
  rot: number;
  hw: number;
  hd: number;
}

export interface TownEnv {
  road: FabricRoad;
  seed: number;
  /** Water, creeks, gates, bridges and the like. */
  blocked(x: number, z: number): boolean;
  /** Plots and streets laid before (the stretch before, on an endless road). */
  prior: Plot[];
  priorStreets: Street[];
  overlap(a: Box, b: Box, pad: number): boolean;
  district(i: number): DistrictKind | null;
}

const boxOf = (p: { x: number; z: number; rot: number; w: number; d: number }): Box => ({ x: p.x, z: p.z, rot: p.rot, hw: p.w / 2, hd: p.d / 2 });
const world = (q: { x: number; z: number; rot: number }, lx: number, lz: number) => ({ x: q.x + lx * Math.cos(q.rot) + lz * Math.sin(q.rot), z: q.z - lx * Math.sin(q.rot) + lz * Math.cos(q.rot) });

/** What it may lead to, by the district round it. */
function wishes(d: DistrictKind | null): Partial<Record<HeadKind, number>> {
  if (d === 'shrine' || d === 'avenue' || d === 'castle') return { shrine: 3.5, mon: 2, bend: 1.2, lane: 1 };
  if (d === 'oldtown' || d === 'matsuri' || d === 'onsenstreet' || d === 'onsen') return { lane: 3, bend: 2.5, shrine: 1.5, mon: 1.5, plaza: 1 };
  if (d === 'terraces' || d === 'cedar') return { lane: 3, bend: 2, shrine: 1.5, mon: 0.5 };
  return { bend: 3, lane: 2, lot: 1.8, plaza: 1.8, shrine: 0.8, mon: 0.4 };
}

/** Plans the mouths, runs and ends of a Japanese fabric's side streets; what does not fit is dropped. */
export function fitJapanStreets(f: Fabric, env: TownEnv): void {
  const { road } = env;
  const done: Street[] = [];
  f.streets.forEach((old, n) => {
    const len = Math.hypot(old.x1 - old.x0, old.z1 - old.z0) || 1;
    const [ux, uz] = [(old.x1 - old.x0) / len, (old.z1 - old.z0) / len];
    const near = [...f.plots, ...env.prior].filter((p) => Math.hypot(p.x - old.x0, p.z - old.z0) < len + 70);
    const others = [...env.priorStreets, ...done].filter((s) => s.mouth && Math.hypot(s.x0 - old.x0, s.z0 - old.z0) < 260).flatMap(streetBoxes);
    const taken = (b: Box, pad: number) => near.some((p) => env.overlap(boxOf(p), b, pad)) || others.some((q) => env.overlap(q, b, pad));
    // (Its end keeps further off other streets: each sets the ground a few metres round it.)
    const endTaken = (b: Box, pad: number) => taken(b, pad) || others.some((q) => env.overlap(q, b, 5));
    let best: Street | null = null;
    let least = Infinity;
    for (const tight of TIGHT) {
      const r = stream((env.seed ^ Math.imul(old.i + 1, 0x27d4eb2d)) >>> 0, SALT);
      const s = planSideStreet({ road, blocked: env.blocked, taken: endTaken }, old.i, old.x0, old.z0, ux, uz, len, r, { tight, head: (c) => chooseHead(c, wishes(env.district(old.i)), r, endTaken) });
      if (!s || streetBoxes(s).slice(1, 3).some((b) => others.some((q) => env.overlap(q, b, 4)))) continue;
      const hit = near.filter((p) => stands(p, s, road));
      // (Not into what an earlier stretch has built already.)
      if (hit.some((p) => env.prior.includes(p))) continue;
      if (hit.length < least) (least = hit.length), (best = s);
      if (!hit.length) break;
    }
    if (!best) {
      old.run = { mouth: 0, end: 0, lv: [road.ys[old.i]], drop: true };
      return;
    }
    for (const p of near) if (stands(p, best, road)) giveWay(f, p, best, road);
    const s = Object.assign(best, { homes: [], solids: [], trees: [], cars: [] }) as Street & Required<Pick<Street, 'homes' | 'solids' | 'trees' | 'cars'>>;
    f.streets[n] = s;
    homesAlong(s, env, taken);
    furnish(s, env, taken);
    done.push(s);
  });
}

/** Does a plot stand in a street or its mouth? */
export function stands(p: Plot, s: Street, road: FabricRoad): boolean {
  const q = axisOf(s);
  const at = alongAxis(q, p.x, p.z);
  const far = Math.hypot(p.w, p.d) / 2 + 40;
  if (at.t < -far || at.t > s.mouth!.head.t + far + 30 || Math.abs(at.off) > far + 30) return false;
  const nx = Math.ceil(p.w / 1.2);
  const nz = Math.ceil(p.d / 1.2);
  for (let a = 0; a <= nx; a++)
    for (let e = 0; e <= nz; e++) {
      const c = world(p, (a / nx - 0.5) * p.w, (e / nz - 0.5) * p.d);
      if (onStreet(s, road, c.x, c.z, 0.12)) return true;
    }
  return false;
}

/** A plot standing in a street gives way at that side, or goes. */
function giveWay(f: Fabric, p: Plot, s: Street, road: FabricRoad): void {
  for (let cut = 0.4; cut <= Math.min(p.w * 0.5, p.w - 4.5); cut += 0.4)
    for (const side of [-1, 1]) {
      const c = world(p, (-side * cut) / 2, 0);
      if (stands({ ...p, x: c.x, z: c.z, w: p.w - cut }, s, road)) continue;
      const [mx, mz] = [c.x - p.x, c.z - p.z];
      for (const l of f.links) for (const e of [l.a, l.b]) if (e.plot === p.id) (e.x += mx), (e.z += mz);
      Object.assign(p, { x: c.x, z: c.z, w: p.w - cut });
      if (p.pole !== undefined) p.pole += (side * cut) / 2;
      // (Its wall on that side is seen now.)
      if (p.free !== undefined) p.free |= -side * p.side > 0 ? 1 : 2;
      f.slots = f.slots.filter((q) => q.plot !== p.id || !onStreet(s, road, q.x, q.z, 0.6));
      return;
    }
  f.plots.splice(f.plots.indexOf(p), 1);
  f.links = f.links.filter((l) => l.a.plot !== p.id && l.b.plot !== p.id);
  f.slots = f.slots.filter((q) => q.plot !== p.id);
}

// ------------------------------------------------------------------ what it leads to

function chooseHead(c: HeadCtx, want: Partial<Record<HeadKind, number>>, r: () => number, taken: (b: Box, pad: number) => boolean): Head | null {
  const [rt, ra, rl, rs] = [r(), r(), r(), r()];
  const first = c.full + LEAST;
  if (c.end < first) return null;
  // (Not all the way: one sees that it goes somewhere.)
  const t0 = Math.min(c.end, first + 5 + rt * 22);
  const spots: number[] = [];
  for (let k = 0; k <= 40; k += 2.5) for (const g of k ? [1, -1] : [1]) if (t0 + g * k >= first && t0 + g * k <= c.end) spots.push(t0 + g * k);
  // One kind after the other, each as likely to come first as it is wished for.
  const kinds = (Object.entries(want) as [HeadKind, number][]).map(([k, w]) => ({ k, at: -Math.log(1 - r() * 0.999) / w })).sort((a, b) => a.at - b.at).map((x) => x.k);
  // (The two that need least room, if nothing else fits.)
  kinds.splice(kinds.indexOf('mon'), 1);
  if (r() < 0.5) kinds.splice(1 + Math.floor(r() * 2), 0, 'mon');
  kinds.push('shrine', 'mon');
  for (const kind of kinds)
    for (const t of spots) {
      if (kind === 'bend' || kind === 'lane') {
        for (const turn of rs < 0.5 ? ([1, -1] as const) : ([-1, 1] as const)) {
          const h = tailFrom(c, kind, t, turn, ra, rl, taken);
          if (h) return h;
        }
        continue;
      }
      const [hw, d] = kind === 'plaza' ? [9.5, 18] : kind === 'lot' ? [9.5, 15] : kind === 'shrine' ? [5.6, 17] : [HALF + WALK + 1.6, 4];
      const h: Head = { kind, t: Math.floor(t), hw, d };
      if (c.fits(h) && dryRound(c, h)) return h;
    }
  return null;
}

/** No creek (or other structure) close round a wide end: each sets the ground a few metres about it. */
function dryRound(c: HeadCtx, h: Head): boolean {
  const pad = 4.5;
  // (Before it only beside the street, which keeps its own distance.)
  for (let t = -pad; t <= h.d + pad; t += 1.5) for (let o = -h.hw - pad; o <= h.hw + pad; o += 1.5) if ((t >= 0 || Math.abs(o) > HALF + WALK + 2.5) && !c.clear(h.t + t, o, -1e3)) return false;
  return true;
}

/** A street that runs on round a bend, if there is room for it. */
function tailFrom(c: HeadCtx, kind: 'bend' | 'lane', t: number, turn: 1 | -1, ra: number, rl: number, taken: (b: Box, pad: number) => boolean): Head | null {
  t = Math.floor(t);
  const y0 = levelAt({ lv: c.lv } as never, t);
  const shape = kind === 'bend' ? { R: 8, ang: 1.25 + ra * 0.32 } : { R: 15, ang: 0.6 + ra * 0.4 };
  const arc = shape.R * shape.ang;
  for (const on of [13 + rl * 9, 9]) {
    const len = Math.round(arc + on);
    const tail: Tail = { turn, ...shape, len, half: [HALF, kind === 'bend' ? 2.7 : 1.7], walk: [WALK, kind === 'bend' ? WALK : 0.5], lv: [y0] };
    // Its level: after the land, never steeper than a street.
    let y = y0;
    let ok = true;
    for (let w = 0; ok && w <= len + 1; w++) {
      const land = (o: number) => {
        const p = onTail({ x0: 0, z0: 0, ux: 1, uz: 0 }, t, tail, Math.min(w + 2, len), o);
        return c.land(p.x, p.z);
      };
      if (w) (y += Math.max(-GRADE, Math.min(GRADE, (land(0) - y) / 6))), tail.lv.push(y);
      const wide = tailHalf(tail, w) + tailWalk(tail, w) + 1;
      for (const o of [-wide, 0, wide]) {
        const p = onTail({ x0: 0, z0: 0, ux: 1, uz: 0 }, t, tail, w, o);
        if (!c.clear(p.x, p.z, w > 8 ? 9 : 4) || Math.abs(c.land(p.x, p.z) - y) > MOST - 0.4) ok = false;
      }
    }
    if (ok && !tailBoxes(c.q, t, tail).some((b) => taken(b, 0.5))) return { kind, t, hw: HALF, d: 0, tail };
  }
  return null;
}

// ------------------------------------------------------------------ the houses along it

const UNITS: { jp: Home['jp']; w: [number, number]; d: [number, number]; h: [number, number]; weight: number }[] = [
  { jp: 'machiya', w: [3.8, 5.6], d: [5.2, 6.4], h: [5.6, 6.0], weight: 4 },
  { jp: 'shop', w: [4, 6], d: [5, 6.4], h: [3.2, 6.4], weight: 2 },
  { jp: 'modern', w: [5.8, 7.4], d: [5.6, 6.4], h: [6.2, 6.6], weight: 1.5 },
  { jp: 'garage', w: [3, 4], d: [5, 6], h: [2.6, 2.8], weight: 1 },
];
const TOTAL = UNITS.reduce((a, u) => a + u.weight, 0);

function unit(r: () => number, last: number): Omit<Home, 'x' | 'z' | 'rot' | 'y' | 'seed'> {
  let x = r() * TOTAL;
  const u = UNITS.find((q) => (x -= q.weight) <= 0) ?? UNITS[0];
  const [w, d, h0] = [u.w, u.d, u.h].map(([a, b]) => a + r() * (b - a));
  return { jp: u.jp, w, d, h: Math.abs(h0 - last) < 0.3 ? h0 + 0.4 : h0 };
}

type Fitted = Street & Required<Pick<Street, 'homes' | 'solids' | 'trees' | 'cars'>>;

/** Is there room for a house: dry, off the road, on land about its height, on nothing else? */
function room(s: Fitted, h: Box & { y: number }, env: TownEnv, taken: (b: Box, pad: number) => boolean): boolean {
  const { road } = env;
  if (taken(h, 0.35) || s.homes.some((o) => env.overlap(boxOf(o), h, 0.02))) return false;
  const hd = s.mouth!.head;
  if (!hd.tail) {
    const c = onAxis(axisOf(s), hd.t + hd.d / 2, 0);
    if (env.overlap({ x: c.x, z: c.z, rot: Math.atan2(axisOf(s).ux, axisOf(s).uz), hw: hd.hw, hd: hd.d / 2 }, h, 0.02)) return false;
  }
  for (let a = 0; a <= 4; a++)
    for (let e = 0; e <= 4; e++) {
      const p = world(h, (a / 2 - 1) * h.hw, (e / 2 - 1) * h.hd);
      const ni = road.nearestIndex(p.x, p.z);
      const g = road.heightAt(p.x, p.z);
      if (road.distanceToRoad(p.x, p.z) < road.halfAt(ni < 0 ? s.i : ni) + 3 || env.blocked(p.x, p.z) || onStreet(s, road, p.x, p.z, 0.15) || g > h.y + 2.8 || g < h.y - 3.4) return false;
    }
  return true;
}

function homesAlong(s: Fitted, env: TownEnv, taken: (b: Box, pad: number) => boolean): void {
  const { road } = env;
  const q = axisOf(s);
  const m = s.mouth!;
  const run = s.run!;
  const put = (x: number, z: number, rot: number, y: number, u: Omit<Home, 'x' | 'z' | 'rot' | 'y' | 'seed'>, seed: number): boolean => {
    if (!room(s, { x, z, rot, hw: u.w / 2, hd: u.d / 2, y }, env, taken)) return false;
    s.homes.push({ ...u, x, z, rot, y, seed });
    return true;
  };
  // (Those along its straight part roll as they always did.)
  const r = stream(((Math.round(s.x0) * 73856093) ^ (Math.round(s.z0) * 19349663)) >>> 0, HOME_SALT);
  for (const side of [-1, 1]) {
    let t = 7 + r() * 2;
    let last = -1;
    const rot = Math.atan2(q.uz * side, -q.ux * side);
    while (t < m.head.t - 3) {
      const u = unit(r, last);
      if (t + u.w > m.head.t + (m.head.tail ? 1 : -0.4)) break;
      const c = onAxis(q, t + u.w / 2, side * (HALF + 1.6 + u.d / 2));
      const y = levelAt(run, t + u.w / 2) + 0.33;
      if (road.waterLevel !== null && road.heightAt(c.x, c.z) < road.waterLevel + 0.5) {
        t += 3;
        continue;
      }
      const seed = Math.floor(r() * 1e9);
      if (!put(c.x, c.z, rot, y, u, seed)) {
        t += 3;
        continue;
      }
      last = u.h;
      t += u.w + (r() < 0.25 ? 1.2 : 0);
    }
  }
  const own = stream(((Math.round(s.x1) * 73856093) ^ (Math.round(s.z1) * 19349663)) >>> 0, SALT);
  const h = m.head;
  if (h.tail) {
    // Round the bend and on along both sides: from the mouth one looks at fronts, and the street goes on past them.
    const T = h.tail;
    const arc = T.R * T.ang;
    for (const side of [-T.turn, T.turn] as const) {
      const outer = side === -T.turn;
      let w = outer ? arc * 0.45 : arc + 0.8;
      let last = -1;
      while (w < T.len - 1) {
        const u = unit(own, last);
        const mid = w + u.w / 2;
        if (mid > T.len - 0.5) break;
        const seed = Math.floor(own() * 1e9);
        // (On the outside of the curve a front stands back: its corners are nearer than its middle.)
        const curve = outer && mid < arc + u.w / 2 ? 0.2 : 0;
        const p = onTail(q, h.t, T, mid, side * (tailHalf(T, mid) + tailWalk(T, mid) + 0.3 + curve + u.d / 2));
        if (put(p.x, p.z, p.rot + (side > 0 ? Math.PI / 2 : -Math.PI / 2), tailLevel(T, mid) + 0.33, u, seed)) {
          last = u.h;
          // (Along the outside of a curve the backs spread: step on by what the front takes at its middle.)
          w += (outer && mid < arc ? u.w * 1.02 : u.w) + 0.12;
        } else w += 1.5;
      }
    }
    return;
  }
  if (h.kind !== 'plaza' && h.kind !== 'lot') return;
  // Houses round a square or behind a car park, their fronts to it.
  const y = levelAt(run, h.t) + 0.33;
  const inward = Math.atan2(-q.ux, -q.uz);
  for (const k of [-1, 1]) {
    const u = { ...unit(own, -1), w: 7.2, d: 6.2 };
    const c = onAxis(q, h.t + h.d + 0.4 + u.d / 2, k * 4.7);
    put(c.x, c.z, inward, y, { ...u, jp: k < 0 ? 'machiya' : 'modern', h: k < 0 ? 5.8 : 6.4 }, Math.floor(own() * 1e9));
  }
  if (h.kind === 'plaza')
    for (const k of [-1, 1])
      for (const at of [0.27, 0.73]) {
        const u = unit(own, -1);
        const c = onAxis(q, h.t + h.d * at, k * (h.hw + 0.4 + u.d / 2));
        put(c.x, c.z, Math.atan2(k * q.uz, -k * q.ux), y, { ...u, w: 7.4 }, Math.floor(own() * 1e9));
      }
}

// ------------------------------------------------------------------ what stands at its end

function furnish(s: Fitted, env: TownEnv, taken: (b: Box, pad: number) => boolean): void {
  const q = axisOf(s);
  const h = s.mouth!.head;
  const rot = Math.atan2(q.ux, q.uz);
  const y = levelAt(s.run!, h.t);
  const own = stream(((Math.round(s.x1) * 19349663) ^ (Math.round(s.z1) * 73856093)) >>> 0, SALT);
  const solid = (t: number, off: number, hw: number, hd: number, top: number, turn = 0) => s.solids.push({ ...onAxis(q, h.t + t, off), rot: rot + turn, hw, hd, y1: y + top });
  const tree = (t: number, off: number, tall: number, kind: 'matsu' | 'maple' | 'sakura') => {
    const p = onAxis(q, h.t + t, off);
    if (taken({ ...p, rot, hw: 0.5, hd: 0.5 }, 0.3) || env.blocked(p.x, p.z) || s.homes.some((o) => env.overlap(boxOf(o), { ...p, rot, hw: 0.8, hd: 0.8 }, 0.2))) return;
    s.trees.push({ ...p, y: Math.max(y, env.road.heightAt(p.x, p.z)), h: tall, kind });
  };
  if (h.tail) {
    // Its far end: a garden wall across it, round the corner from the road.
    const e = onTail(q, h.t, h.tail, h.tail.len + 0.3, 0);
    const hw = tailHalf(h.tail, h.tail.len) + tailWalk(h.tail, h.tail.len) + 0.3;
    s.solids.push({ x: e.x, z: e.z, rot: e.rot, hw, hd: 0.25, y1: tailLevel(h.tail, h.tail.len) + 2 });
    const b = onTail(q, h.t, h.tail, h.tail.len + 2.4, own() - 0.5);
    if (!taken({ ...b, hw: 0.6, hd: 0.6 }, 0.3)) s.trees.push({ x: b.x, z: b.z, y: env.road.heightAt(b.x, b.z), h: 4.6, kind: own() < 0.5 ? 'matsu' : 'maple' });
    return;
  }
  if (h.kind === 'mon') {
    solid(1.2, 0, h.hw, 0.3, 2.6);
    for (const k of [-1, 1]) tree(3.6, k * 3.6, 5, k < 0 ? 'matsu' : 'maple');
  } else if (h.kind === 'plaza') {
    solid(h.d / 2, 0, 1.9, 1.9, 3);
    solid(h.d - 1.1, 0, 1.1, 0.4, 1.9);
    tree(h.d / 2, 0, 5.6, own() < 0.5 ? 'sakura' : 'matsu');
  } else if (h.kind === 'shrine') {
    for (const k of [-1, 1]) solid(1.4, k * 2.1, 0.35, 0.35, 4);
    solid(h.d - 3.2, 0, 2.2, 2.2, 3);
    for (const k of [-1, 1]) {
      tree(6, k * 4.4, 6, 'matsu');
      tree(12, k * 4.6, 6.4, k > 0 ? 'maple' : 'matsu');
    }
  } else if (h.kind === 'lot') {
    // Bays along the far side, some taken; a low wall behind them.
    solid(h.d - 0.3, 0, h.hw, 0.2, 0.9);
    for (let k = 0; k < 6; k++) {
      if (own() > 0.62) continue;
      const c = onAxis(q, h.t + h.d - 3.4, (k - 2.5) * 2.9);
      s.cars.push({ ...c, y: y + 0.05, rot: rot + (own() < 0.7 ? Math.PI : 0) });
      solid(h.d - 3.4, (k - 2.5) * 2.9, 0.9, 2.1, 1.45);
    }
    solid(3, -h.hw + 0.7, 0.4, 0.4, 1.9);
  }
}
