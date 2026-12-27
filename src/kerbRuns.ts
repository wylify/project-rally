// The pavement along the road in the industrial towns (package V1): it used to be laid front by front, each
// a slab of its own that began and stopped where the plot did. Here the fronts, the mouths of the side
// streets and the gaps between them are joined into one kerb; where the town ends, the kerb runs out
// narrowing and sinking to the road's level. Planned when the fabric is laid, before the ground is set
// (townGround.ts), drawn by streetMesh.ts. No random draws.

import type { Fabric, FabricRoad, Plot } from './fabric';
import { settleLinks } from './linkEnds';
import { besideRoad, onStreet, streetBoxes, WALK } from './sideStreets';
import { hasFront, setbackAt, toLocal, toWorld, KERB } from './townKit';
import type { Floor } from './townGround';
import { reach } from './townFront';
import { onJoint, planJoints } from './townJoints';

export interface KerbRun {
  side: 1 | -1;
  /** Road samples from and to. */
  a: number;
  b: number;
  /** Along a front, which is paved on its own (townFront.ts): only the road's edge is made good here. */
  front?: boolean;
  /** It runs out at this end (else it joins on to something). */
  outA: boolean;
  outB: boolean;
}

/** Longest gap between two fronts that is still paved (m). */
const JOIN = 45;
/** Length of a kerb that runs out. */
const TAIL = 5;

/** Settles the ends of its bridges, and plans the kerbs of a fabric. `stop(i, side)`: no pavement here (a hall, a crossing, a works, a bridge...). */
export function planKerbs(f: Fabric, road: FabricRoad, stop: (i: number, side: number) => boolean): void {
  settleLinks(f, road);
  const fronts = f.plots.filter(hasFront);
  const mouths = f.streets.filter((s) => s.mouth && !s.run?.drop);
  f.kerbs = [];
  for (const p of fronts) p.reach = [ends(p, fronts, mouths, road, -1), ends(p, fronts, mouths, road, 1)];
  planJoints(f, road, stop);
  for (const side of [1, -1] as const) {
    const at: { a: number; b: number }[] = [];
    for (const p of fronts) {
      if (p.side !== side || setbackAt(p, road, 0) < 0.6) continue;
      const [q0, q1] = [-p.w / 2 - p.reach![0], p.w / 2 + p.reach![1]].map((lx) => {
        const q = toWorld(p.x, p.z, p.rot, lx, p.d / 2 + setbackAt(p, road, lx));
        return besideRoad(road, p.i, side, q.x, q.z).i;
      });
      at.push({ a: Math.min(q0, q1), b: Math.max(q0, q1) });
      f.kerbs.push({ side, a: Math.min(q0, q1), b: Math.max(q0, q1), outA: false, outB: false, front: true });
    }
    for (const s of mouths) if (s.mouth!.hand === side) at.push({ a: s.mouth!.a, b: s.mouth!.e });
    if (!at.length) continue;
    at.sort((p, q) => p.a - q.a);
    const free = (a: number, b: number) => {
      for (let i = Math.floor(a); i <= b; i++) if (i < 1 || i > road.xs.length - 3 || stop(i, side)) return false;
      return true;
    };
    const tail = (from: number, way: number) => {
      for (let l = TAIL; l >= 2; l--) if (free(Math.min(from, from + way * l), Math.max(from, from + way * l))) return void f.kerbs!.push(way > 0 ? { side, a: from - 0.05, b: from + l, outA: false, outB: true } : { side, a: from - l, b: from + 0.05, outA: true, outB: false });
    };
    tail(at[0].a, -1);
    let to = at[0].b;
    for (const q of at.slice(1)) {
      if (q.a > to + 0.1) {
        if (q.a - to <= JOIN && free(to, q.a)) f.kerbs.push({ side, a: to - 0.05, b: q.a + 0.05, outA: false, outB: false });
        else if (q.a - to > 4) tail(to, 1), tail(q.a, -1);
      }
      to = Math.max(to, q.b);
    }
    tail(to, 1);
  }
}

/** Where a front's paving begins and stops along the road (road samples). */
function frontSpan(p: Plot, road: FabricRoad, [l, r]: [number, number]): [number, number] {
  const at = [-p.w / 2 - l, p.w / 2 + r].map((lx) => {
    const q = toWorld(p.x, p.z, p.rot, lx, p.d / 2 + setbackAt(p, road, lx));
    return besideRoad(road, p.i, p.side, q.x, q.z).i;
  });
  return [Math.min(at[0], at[1]), Math.max(at[0], at[1])];
}

/** P1: Japan's fronts along the road: the verge, a band of grass drawn over the ground, lay over their paving too. */
export function planFronts(f: Fabric, road: FabricRoad, stop: (i: number, side: number) => boolean): void {
  const fronts = f.plots.filter(hasFront);
  // (S7: here, where all of them are known: they are drawn in stretches, and across the end of one a slit was left.)
  for (const p of fronts) p.reach ??= reach(p, fronts);
  const joints = planJoints(f, road, stop);
  f.fronts = fronts.filter((p) => setbackAt(p, road, 0) >= 0.25).map((p) => {
    const [a, b] = frontSpan(p, road, p.reach ?? reach(p, fronts));
    return { side: p.side as 1 | -1, a, b };
  });
  // (Between two neighbours joined: from the end of one's paving to the next one's.)
  for (const { a, b } of joints) {
    const [p, q] = [a, b].map((o) => frontSpan(o, road, o.reach!));
    if (q[0] > p[1]) f.fronts.push({ side: a.side as 1 | -1, a: p[1] - 0.1, b: q[0] + 0.1 });
  }
}

/** V2: Japan, whose towns pave their own fronts: only from the corners of a mouth to the next front, or running out. */
export function planMouthKerbs(f: Fabric, road: FabricRoad, stop: (i: number, side: number) => boolean): void {
  const mouths = f.streets.filter((s) => s.mouth && !s.run?.drop);
  if (!mouths.length) return;
  f.kerbs = [];
  const fronts = f.plots.filter(hasFront);
  for (const s of mouths) {
    const { hand: side, a, e } = s.mouth!;
    const near = fronts.filter((p) => p.side === side && Math.abs(p.i - s.i) < 60);
    // Their paving no longer runs on into the mouth.
    for (const p of near) p.reach = [ends(p, fronts, mouths, road, -1), ends(p, fronts, mouths, road, 1)];
    const spans = near.filter((p) => setbackAt(p, road, 0) >= 0.6).map((p) => {
      const [q0, q1] = [-p.w / 2 - p.reach![0], p.w / 2 + p.reach![1]].map((lx) => {
        const q = toWorld(p.x, p.z, p.rot, lx, p.d / 2 + setbackAt(p, road, lx));
        return besideRoad(road, p.i, side, q.x, q.z).i;
      });
      return [Math.min(q0, q1), Math.max(q0, q1)];
    });
    for (const o of mouths) if (o !== s && o.mouth!.hand === side) spans.push([o.mouth!.a, o.mouth!.e]);
    const free = (from: number, to: number) => {
      for (let i = Math.floor(from); i <= to; i++) if (i < 1 || i > road.xs.length - 3 || stop(i, side)) return false;
      return true;
    };
    for (const way of [-1, 1]) {
      const from = way < 0 ? a : e;
      const next = way < 0 ? Math.max(-Infinity, ...spans.map((q) => q[1]).filter((v) => v <= a + 1.5)) : Math.min(Infinity, ...spans.map((q) => q[0]).filter((v) => v >= e - 1.5));
      // (A front over the corner already: nothing to join.)
      if (Math.abs(next - from) <= 0.12 || spans.some((q) => q[0] < from && q[1] > from)) continue;
      const [lo, hi] = way < 0 ? [next, from] : [from, next];
      if (hi - lo <= 16 && free(lo, hi)) {
        if (!f.kerbs.some((k) => k.side === side && k.a < hi && k.b > lo)) f.kerbs.push({ side, a: lo - 0.05, b: hi + 0.05, outA: false, outB: false });
        continue;
      }
      for (let l = TAIL; l >= 2; l--)
        if (free(Math.min(from, from + way * l), Math.max(from, from + way * l))) {
          f.kerbs.push(way > 0 ? { side, a: from - 0.05, b: from + l, outA: false, outB: true } : { side, a: from - l, b: from + 0.05, outA: true, outB: false });
          break;
        }
    }
  }
}

/** How far a front's paving runs on past its end `way`: half the gap to its neighbour, never into the mouth of a street. */
function ends(p: Plot, fronts: Plot[], mouths: Fabric['streets'], road: FabricRoad, way: number): number {
  let most = 0;
  for (const q of fronts) {
    if (q === p || q.side !== p.side) continue;
    const { lx, lz } = toLocal(p, q.x, q.z);
    if (lx * way <= 0 || Math.abs(lz + q.d / 2 - p.d / 2) > 4) continue;
    const gap = Math.abs(lx) - p.w / 2 - q.w / 2;
    if (gap < -0.5 || gap > 16) continue;
    most = most ? Math.min(most, Math.max(0, gap / 2) + 0.05) : Math.max(0, gap / 2) + 0.05;
  }
  const near = mouths.filter((s) => Math.abs(s.i - p.i) < 90);
  if (!near.length) return most;
  for (let u = 0; u < most; u += 0.5) {
    const lx = way * (p.w / 2 + u + 0.5);
    const set = setbackAt(p, road, lx);
    for (let v = 0; v <= 1; v += 0.25) {
      const q = toWorld(p.x, p.z, p.rot, lx, p.d / 2 + set * v);
      if (near.some((s) => onStreet(s, road, q.x, q.z, 0.1))) return u;
    }
  }
  return most;
}

/** A point across a kerb run at sample i (with its fraction): `u` 0 at the road, 1 at its back edge. */
export function kerbPoint(k: KerbRun, road: FabricRoad, i: number, u: number): { x: number; z: number; y: number } {
  const j = Math.max(0, Math.min(road.xs.length - 2, Math.floor(i)));
  const f = i - j;
  const mix = (l: ArrayLike<number>) => l[j] + (l[j + 1] - l[j]) * f;
  // Full at the end where it joins on, nothing where it runs out.
  const e = Math.min(1, k.outA ? (i - k.a) / (k.b - k.a) : 1, k.outB ? (k.b - i) / (k.b - k.a) : 1);
  const half = road.halfAt(j) + (road.halfAt(j + 1) - road.halfAt(j)) * f;
  const nx = -mix(road.dzs) * k.side;
  const nz = mix(road.dxs) * k.side;
  const w = 0.12 + (WALK - 0.12) * e;
  const [px, pz] = [mix(road.xs), mix(road.zs)];
  const edge = road.heightAt(px + nx * (half + 0.2), pz + nz * (half + 0.2));
  const o = half + w * u;
  return { x: px + nx * o, z: pz + nz * o, y: edge + 0.02 + (KERB - 0.02) * e };
}

/** The ground under the kerb runs, set to them (townGround.ts). */
export function kerbFloors(f: Fabric, road: FabricRoad): Floor[] {
  return (f.kerbs ?? []).filter((k) => !k.front).map((k) => {
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = Math.floor(k.a); i <= k.b + 1; i++) (x0 = Math.min(x0, road.xs[i])), (x1 = Math.max(x1, road.xs[i])), (z0 = Math.min(z0, road.zs[i])), (z1 = Math.max(z1, road.zs[i]));
    const mid = (k.a + k.b) / 2;
    return {
      x0: x0 - 14,
      z0: z0 - 14,
      x1: x1 + 14,
      z1: z1 + 14,
      at(x: number, z: number): number {
        const q = besideRoad(road, mid, k.side, x, z, (k.b - k.a) / 2 + 6);
        if (q.a < 0 || q.a > WALK + 2.6 || q.i < k.a || q.i > k.b) return NaN;
        return kerbPoint(k, road, q.i, 0).y - 0.05;
      },
    };
  });
}

/** Is (x, z) paved: a front, a side street, a kerb between them? (Nothing grows there.) */
export function pavedTown(f: Fabric, road: FabricRoad, plots: Plot[], x: number, z: number, past = 0): boolean {
  const i = road.nearestIndex(x, z);
  if (i < 0) return false;
  for (const p of plots) {
    if (!hasFront(p)) continue;
    const { lx, lz } = toLocal(p, x, z);
    // (Where its ends were not planned, as in most of Japan: about half way to a neighbour, as townFront.ts.)
    const [l, r] = p.reach ?? (past ? [2.5, 2.5] : [0, 0]);
    if (lx < -p.w / 2 - l - past || lx > p.w / 2 + r + past || lz < p.d / 2 - 0.1) continue;
    if (lz < p.d / 2 + setbackAt(p, road, lx) + 0.1 + past) return true;
  }
  for (const p of plots) if (onJoint(p, road, x, z, past)) return true;
  for (const s of f.streets) if (s.mouth && Math.hypot(s.x0 - x, s.z0 - z) < 130 && onStreet(s, road, x, z, 0.1 + past)) return true;
  const a = road.distanceToRoad(x, z) - road.halfAt(i);
  if (a < WALK + 0.1 + past && f.kerbs) {
    const side = Math.sign((x - road.xs[i]) * -road.dzs[i] + (z - road.zs[i]) * road.dxs[i]);
    for (const k of f.kerbs) if (k.side === side && i >= k.a && i <= k.b) return true;
  }
  return false;
}

const boxesOf = new WeakMap<Fabric, { x0: number; z0: number; x1: number; z1: number }[]>();
/** Boxes round everything paved beside the road: the ground under it is drawn at full detail. */
export function pavedBoxes(f: Fabric, road: FabricRoad): { x0: number; z0: number; x1: number; z1: number }[] {
  let l = boxesOf.get(f);
  if (l) return l;
  l = [];
  const add = (pts: { x: number; z: number }[]) => l!.push({ x0: Math.min(...pts.map((p) => p.x)), z0: Math.min(...pts.map((p) => p.z)), x1: Math.max(...pts.map((p) => p.x)), z1: Math.max(...pts.map((p) => p.z)) });
  for (const p of f.plots) {
    if (!hasFront(p)) continue;
    const w = p.w / 2 + 2.5;
    if (!(Math.max(setbackAt(p, road, -w), setbackAt(p, road, w)) < 60)) continue;
    add([-w, w].flatMap((lx) => [p.d / 2, p.d / 2 + setbackAt(p, road, lx)].map((lz) => toWorld(p.x, p.z, p.rot, lx, lz))));
  }
  // The yards themselves too: their paving lies only a little over the ground.
  for (const p of f.plots) if (p.kind !== 'field' && p.kind !== 'garden') add([-1, 1].flatMap((a) => [-1, 1].map((b) => toWorld(p.x, p.z, p.rot, a * (p.w / 2 + 1), b * (p.d / 2 + 1)))));
  // (Not the houses along a side street, which come last.)
  for (const s of f.streets) if (s.mouth && !s.run?.drop) for (const q of streetBoxes(s).slice(0, -(s.homes?.length ?? 0) || undefined)) add([-1, 1].flatMap((a) => [-1, 1].map((b) => toWorld(q.x, q.z, q.rot, a * q.hw, b * q.hd))));
  boxesOf.set(f, l);
  return l;
}

/** In a planned side street or its mouth, within `margin` of it? */
export function inStreet(f: Fabric | null | undefined, road: FabricRoad, x: number, z: number, margin = 0): boolean {
  return !!f && f.streets.some((s) => s.mouth && Math.hypot(s.x0 - x, s.z0 - z) < (s.homes ? 110 : 40) && onStreet(s, road, x, z, margin));
}

/** The creek's ground by Japan's side streets: beside their pavements it wins over the streets' own shoulders. */
export function byStreets(f: Fabric, road: FabricRoad, floors: Floor[]): Floor[] {
  if (!f.streets.some((s) => s.homes)) return [];
  return floors
    .filter((c) => f.streets.some((s) => s.homes && s.x0 > c.x0 - 90 && s.x0 < c.x1 + 90 && s.z0 > c.z0 - 90 && s.z0 < c.z1 + 90))
    .map((c) => ({ ...c, at: (x: number, z: number) => (inStreet(f, road, x, z, 11.5) && !inStreet(f, road, x, z, 3.6) ? c.at(x, z) : NaN) }));
}

/** Would something `w` by `d` stand on one of Japan's side streets, its end or the houses along it? */
export function hitsStreet(f: Fabric | null | undefined, road: FabricRoad, x: number, z: number, rot: number, w: number, d: number, pad = 0.5): boolean {
  if (!f) return false;
  const [c, n] = [Math.cos(rot), Math.sin(rot)];
  const far = Math.hypot(w, d) / 2;
  for (const s of f.streets) {
    if (!s.homes || !s.mouth || Math.hypot(s.x0 - x, s.z0 - z) > 110 + far) continue;
    const [nx, nz] = [Math.ceil(w / 2), Math.ceil(d / 2)];
    for (let a = 0; a <= nx; a++)
      for (let e = 0; e <= nz; e++) {
        const [lx, lz] = [(a / nx - 0.5) * w, (e / nz - 0.5) * d];
        const [px, pz] = [x + c * lx + n * lz, z - n * lx + c * lz];
        if (onStreet(s, road, px, pz, pad)) return true;
        for (const h of s.homes) {
          const [dx, dz] = [px - h.x, pz - h.z];
          if (Math.abs(dx * Math.cos(h.rot) - dz * Math.sin(h.rot)) < h.w / 2 + pad && Math.abs(dx * Math.sin(h.rot) + dz * Math.cos(h.rot)) < h.d / 2 + pad) return true;
        }
      }
  }
  return false;
}

/** Is the road's side paved all along from sample a to b? (No verge is drawn there: it is drawn before what lies on it.) */
export function pavedSide(f: Fabric, side: number, a: number, b: number): boolean {
  // (Japan: not even over a front's last metre.)
  if (f.fronts?.some((k) => k.side === side && k.a < b - 0.3 && k.b > a + 0.3)) return true;
  let at = a;
  // (Kerbs and mouths follow one another: walk along them.)
  for (let n = 0; n < 4 && at < b; n++) {
    const from = at;
    for (const k of f.kerbs ?? []) if (k.side === side && k.a <= at + 0.5 && k.b > at) at = k.b;
    for (const k of f.fronts ?? []) if (k.side === side && k.a <= at + 0.5 && k.b > at) at = k.b;
    for (const s of f.streets) if (s.mouth && s.mouth.hand === side && s.mouth.a <= at + 0.5 && s.mouth.e > at) at = s.mouth.e;
    if (at === from) return false;
  }
  return at >= b;
}
