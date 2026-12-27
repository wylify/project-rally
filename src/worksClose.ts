// A laid-out works closed off and filled up: buildings and yards against its
// free sides, fences where nothing else stands, goods along the walls, what
// marks the way at its corners; then the search for ways past the markers that
// would save time, each shut with something solid.
//
// All of it on the works as it lies on level ground (its own pits apart), so
// that it can be done before the works has a place.

import { stream } from './noise';
import { roundness, siteColliders } from './siteSolids';
import { toLocal, toWorldAt } from './sites';
import type { SiteRect } from './sites';
import type { Obstacle } from './stage';
import type { SiteBuilding, SiteDoor, SiteLane, SiteMarker } from './siteTypes';
import { Floors } from './worksFloors';
import { lift, padY, terraceHeights } from './worksGround';
import type { Parts } from './worksGround';
import { odds, pick } from './worksLay';
import type { Lay, Pad, WorksKind } from './worksLay';
import { setMarks } from './worksInland';
import { circlesOf, partsOf } from './worksInlandShapes';
import { dressPit } from './worksPitLay';
import type { LaidPit } from './worksPitLay';
import { wayTime } from './worksRoute';
import type { Way } from './worksRoute';
import { LANE, fill, stock } from './worksSpaces';
import { BESIDE, tidyMarkers } from './worksTidy';
import { harborSolids } from './worksHarborGoods';

/** Seconds a way past the markers may save before it is shut. */
const SAVES = 1.7;
/** A car never leaves the marked way for less than this (s): off line, over rough ground, back on. */
const LOSS = 0.5;
/** Half the room one of these takes, along and across (m). */
const SINGLE: Record<string, [number, number]> = { truck: [4.8, 1.4], container: [6.2, 1.3], beams: [5.8, 1.3], slabpile: [3.8, 1.3], coils: [2.4, 2.2], skip: [3.1, 1.3], car: [2.3, 1] };
/** Speed away from the marked way (m/s). */
const OFF = 18;

export interface Closed {
  parts: Parts;
  /** Stretches of the way inside a building, and which. */
  halls: { a: number; b: number; id: number }[];
  /** Ways past the markers that were shut, and ones that could not be (their gain in s). */
  shut: number;
  open: number[];
  /** The marker kinds of this works. */
  markers: SiteMarker['kind'][];
  /** Free metres either side of the middle of the way, by sample. */
  left: number[];
  right: number[];
  /** Left and right for the camera: only what stands as high as it does. */
  view: [number[], number[]];
}

// ---------------------------------------------------------------- the way
/** Finds samples of the way near a point at its height. */
class Near {
  private readonly grid = new Map<number, number[]>();
  constructor(readonly way: Way, readonly ys: readonly number[]) {
    way.xs.forEach((x, i) => {
      const q = Math.floor(x / 10) * 65536 + Math.floor(way.zs[i] / 10);
      const l = this.grid.get(q);
      if (l) l.push(i);
      else this.grid.set(q, [i]);
    });
  }

  /** Metres from (x, z) to the edge of the way (within 10 m), at any height within `dy` of y. */
  gap(x: number, z: number, y: number, dy = 2.6): { d: number; i: number } {
    let d = 99;
    let at = -1;
    const [cx, cz] = [Math.floor(x / 10), Math.floor(z / 10)];
    for (let a = cx - 1; a <= cx + 1; a++)
      for (let b = cz - 1; b <= cz + 1; b++)
        for (const i of this.grid.get(a * 65536 + b) ?? NONE) {
          if (Math.abs(this.ys[i] - y) > dy) continue;
          const e = Math.hypot(this.way.xs[i] - x, this.way.zs[i] - z) - this.way.hw[i];
          if (e < d) [d, at] = [e, i];
        }
    return { d, i: at };
  }
}
const NONE: number[] = [];

/** Solid things by place. */
class Solids {
  private readonly grid = new Map<number, Obstacle[]>();
  add(list: readonly Obstacle[]): this {
    for (const o of list) {
      const b = o.box;
      const [ex, ez] = b ? [Math.abs(b.ux) * b.hw + Math.abs(b.uz) * b.hd, Math.abs(b.uz) * b.hw + Math.abs(b.ux) * b.hd] : [o.r, o.r];
      const [x, z] = b ? [b.cx, b.cz] : [o.x, o.z];
      for (let i = Math.floor((x - ex - 1) / 8); i <= Math.floor((x + ex + 1) / 8); i++)
        for (let j = Math.floor((z - ez - 1) / 8); j <= Math.floor((z + ez + 1) / 8); j++) {
          const q = i * 65536 + j;
          const l = this.grid.get(q);
          if (!l) this.grid.set(q, [o]);
          else if (!b || !l.some((e) => e.box === b)) l.push(o);
        }
    }
    return this;
  }

  /** Is something solid within `pad` (up to 1 m) of (x, z), between heights y0 and y1? */
  hit(x: number, z: number, y0: number, y1: number, pad: number): boolean {
    for (const o of this.grid.get(Math.floor(x / 8) * 65536 + Math.floor(z / 8)) ?? []) {
      if ((o.y0 ?? -1e9) > y1 || (o.y1 ?? 1e9) < y0) continue;
      const b = o.box;
      if (b) {
        const [dx, dz] = [x - b.cx, z - b.cz];
        if (Math.abs(dx * b.ux + dz * b.uz) < b.hw + pad && Math.abs(dx * -b.uz + dz * b.ux) < b.hd + pad) return true;
      } else if ((x - o.x) ** 2 + (z - o.z) ** 2 < (o.r + pad) ** 2) return true;
    }
    return false;
  }
}

/** How far a thing stands from the edge of the way at its own height (m; under 0: in it). Heights are real ones. */
function fromWay(way: Way, ys: number[], o: SiteRect & { y0: number; y1: number }, round = 0): number {
  let d = 9;
  const reach = o.hw + o.hd + 12;
  for (let i = 0; i < way.xs.length; i++) {
    if (Math.abs(way.xs[i] - o.x) > reach || Math.abs(way.zs[i] - o.z) > reach) continue;
    if (o.y0 > ys[i] + 1.8 || o.y1 < ys[i] + 0.15) continue;
    if (round) d = Math.min(d, Math.hypot(way.xs[i] - o.x, way.zs[i] - o.z) - Math.max(o.hw, o.hd) * round - way.hw[i]);
    else {
      const p = toLocal(o, way.xs[i], way.zs[i]);
      d = Math.min(d, Math.hypot(Math.max(0, Math.abs(p.x) - o.hw), Math.max(0, Math.abs(p.z) - o.hd)) - way.hw[i]);
    }
  }
  return d;
}

/** Whatever a space or its neighbour has put too far into the way goes. (Spaces keep it free themselves; corners cut shorter than planned may not, nor a neighbour a terrace higher.) */
function clearWay(L: Lay, way: Way, on: number[], H: number[]): void {
  const ys = on.map((p, i) => padY(L.pads[p], H, way.xs[i], way.zs[i]) + way.up[i]);
  const free = (o: { x: number; z: number; rot: number; w: number; d: number; h: number; y: number; p: number }, round = 0, least = -0.15): boolean => {
    const y = padY(L.pads[o.p], H, o.x, o.z) + o.y;
    return fromWay(way, ys, { x: o.x, z: o.z, rot: o.rot, hw: o.w / 2, hd: o.d / 2, y0: y - 0.5, y1: y + o.h }, round) > least;
  };
  L.goods = L.goods.filter((g) => {
    if (!g.solid) return true;
    // (A crane over a yard stands on its two sides only.)
    if (g.k === 'gantry') return [-1, 1].every((u) => free({ ...g, ...toWorldAt(g, (u * g.w) / 2, 0), w: 1.2 }, 0, 0.2));
    const own = harborSolids(g);
    if (own) return own.every((q) => free({ ...g, ...toWorldAt(g, q.u, q.v), w: q.hw * 2, d: q.hd * 2 }, 0, 0.1));
    const parts = partsOf(g);
    if (parts) return parts.every((q) => free({ ...toWorldAt(g, q.x, q.z), rot: g.rot + (q.rot ?? 0), w: q.hw * 2, d: q.hd * 2, h: q.y1, y: g.y, p: g.p }, q.round ? 1 : 0, 0.1));
    return free(g, roundness(g.k));
  });
  L.props = L.props.filter((q) => q.kind === 'pipe' || q.kind === 'bridge' || free(q, roundness(q.kind)));
}

/** Doors where the way goes through the walls, the stretches inside, the lanes kept free. */
function doors(L: Lay, way: Way, on: number[]): Closed['halls'] {
  const n = way.xs.length;
  const out: Closed['halls'] = [];
  for (const b of L.buildings) {
    b.doors = [];
    const at = (i: number): boolean => {
      const u = way.up[i];
      if (u > b.h - 0.3 || u < -(b.basement ?? 0) - 0.8 || L.pads[on[i]].a !== L.pads[b.p].a) return false;
      const p = toLocal(b, way.xs[i], way.zs[i]);
      return Math.abs(p.x) < b.w / 2 && Math.abs(p.z) < b.d / 2;
    };
    const reach = Math.hypot(b.w, b.d) / 2 + 2;
    const lanes: SiteLane[] = [];
    let was = false;
    let from = 0;
    for (let i = 0; i < n; i++) {
      const now = Math.abs(way.xs[i] - b.x) < reach && Math.abs(way.zs[i] - b.z) < reach && at(i);
      if (now === was) continue;
      // The wall between sample o outside and k inside.
      const [o, k] = now ? [i - 1, i] : [i, i - 1];
      if (o >= 0) {
        const [p, q] = [toLocal(b, way.xs[o], way.zs[o]), toLocal(b, way.xs[k], way.zs[k])];
        let best: SiteDoor | null = null;
        let bt = Infinity;
        // (Down in a basement as wide as the ramp to it: who comes along its wall meets no corner.)
        const half = way.up[k] < -1 ? LANE : way.hw[k] + 0.55;
        const y = Math.abs(way.up[k]) < 0.25 ? 0 : way.up[k];
        for (const side of [0, 1, 2, 3] as const) {
          const along = side % 2 === 0;
          const wall = (along ? b.d : b.w) / 2 * (side < 2 ? 1 : -1);
          const [f0, f1] = along ? [p.z, q.z] : [p.x, q.x];
          if (Math.abs(f0 - f1) < 1e-6) continue;
          const t = (wall - f0) / (f1 - f0);
          if (t < -0.05 || t > 1.05 || t >= bt) continue;
          const s = along ? p.x + (q.x - p.x) * t : p.z + (q.z - p.z) * t;
          if (Math.abs(s) > (along ? b.w : b.d) / 2) continue;
          bt = t;
          best = { side, at: s, w: half * 2, h: y < -1 ? b.basement! - 0.5 : Math.min(5.2, b.h - y - 0.7), y, road: true };
        }
        if (best) b.doors.push(best);
      }
      if (now) from = i;
      else {
        out.push({ a: from, b: i - 1, id: b.id });
        const pts: SiteLane['pts'] = [];
        let top = 0;
        for (let j = from; ; j = Math.min(i - 1, j + 3)) {
          const q = toLocal(b, way.xs[j], way.zs[j]);
          pts.push({ x: q.x, z: q.z, y: way.up[j], half: way.hw[j] + 0.7, road: way.hw[j] });
          top = Math.max(top, way.up[j]);
          if (j === i - 1) break;
        }
        lanes.push({ pts, top: top + 4.6 });
      }
      was = now;
    }
    b.lane = lanes[0] ?? null;
    if (lanes.length > 1) b.lanes = lanes;
    // Where the way passes close by outside: nothing leans on the building there.
    const clear: SiteLane[] = [];
    let run: SiteLane | null = null;
    for (let i = 0; i < n; i += 2) {
      const p = toLocal(b, way.xs[i], way.zs[i]);
      const e = Math.max(Math.abs(p.x) - b.w / 2, Math.abs(p.z) - b.d / 2);
      if (e <= 0 || e > 32) {
        run = null;
        continue;
      }
      if (!run) clear.push((run = { pts: [], top: 0 }));
      // (On another terrace, whatever its height.)
      const same = L.pads[on[i]].a === L.pads[b.p].a;
      run.pts.push({ x: p.x, z: p.z, y: same ? way.up[i] : -9, half: way.hw[i] + 0.8, road: way.hw[i] });
      run.top = Math.max(run.top, same ? way.up[i] + 4.8 : 14);
    }
    if (clear.length) b.clear = clear;
  }
  return out;
}

// ---------------------------------------------------------------- its sides
/** A stretch of a pad's side: from t0 to t1 along it. */
interface Side {
  p: number;
  /** Frame: origin at the side's middle, heading out over it. */
  x: number;
  z: number;
  h: number;
  half: number;
  t0: number;
  t1: number;
  what: 'none' | 'open' | 'divide';
  /** The pad beyond. */
  q: number;
}

const inside = (o: Pad, x: number, z: number, pad = 0): boolean => {
  const p = toLocal(o, x, z);
  return Math.abs(p.x) <= o.hw + pad && Math.abs(p.z) <= o.hd + pad;
};

function sides(L: Lay, near: Near, H: number[], ports: { x: number; z: number }[]): Side[] {
  const out: Side[] = [];
  L.pads.forEach((p, k) => {
    if (p.inside >= 0) return;
    const buildings = L.buildings.filter((b) => Math.abs(b.x - p.x) + Math.abs(b.z - p.z) < (b.w + b.d) + p.hw * 2 + p.hd * 2);
    const pads = L.pads.map((q, i) => i).filter((i) => i !== k && Math.hypot(L.pads[i].x - p.x, L.pads[i].z - p.z) < p.hw + p.hd + L.pads[i].hw + L.pads[i].hd + 1);
    for (let s = 0; s < 4; s++) {
      const h = p.rot + (s * Math.PI) / 2;
      const [deep, half] = s % 2 ? [p.hw, p.hd] : [p.hd, p.hw];
      const [sx, cz] = [Math.sin(h), Math.cos(h)];
      const mid = { x: p.x + sx * deep, z: p.z + cz * deep };
      const n = Math.max(1, Math.round(half * 2));
      let run: Side | null = null;
      for (let i = 0; i < n; i++) {
        const t = -half + ((i + 0.5) * half * 2) / n;
        // (t runs along the side, to the left of its outward heading.)
        const at = (o: number) => ({ x: mid.x + cz * t + sx * o, z: mid.z - sx * t + cz * o });
        const e = at(0.45);
        let what: Side['what'] | null = 'none';
        let q = -1;
        if (buildings.some((b) => { const l = toLocal(b, e.x, e.z); return Math.abs(l.x) < b.w / 2 && Math.abs(l.z) < b.d / 2; })) what = null;
        else {
          q = pads.find((j) => inside(L.pads[j], e.x, e.z)) ?? -1;
          const y = padY(p, H, e.x, e.z);
          const g = near.gap(e.x, e.z, y);
          if (g.d < 0.7) what = 'open';
          else if (q >= 0) {
            const o = L.pads[q];
            const [a, b] = [Math.min(o.space, p.space), Math.max(o.space, p.space)];
            const port = ports[b];
            what = a === b ? 'open' : b - a === 1 && port && Math.hypot(port.x - e.x, port.z - e.z) < 13 ? 'open' : 'divide';
          }
          if (p.closed && what === 'none') what = null;
          // (The quay's edge sees to itself.)
          if (what === 'none' && L.wets.some((o) => { const l = toLocal(o, e.x, e.z); return Math.abs(l.x) < o.hw && Math.abs(l.z) < o.hd; })) what = null;
        }
        if (what && run && run.what === what && run.q === q) run.t1 = t + half / n;
        else {
          run = what ? { p: k, ...mid, h, half, t0: t - half / n, t1: t + half / n, what, q } : null;
          if (run) out.push(run);
        }
      }
    }
  });
  return out;
}

/** Points along a side, `o` metres out over it. */
const along = (s: Side, t: number, o: number) => ({ x: s.x + Math.cos(s.h) * t + Math.sin(s.h) * o, z: s.z - Math.sin(s.h) * t + Math.cos(s.h) * o });

// ---------------------------------------------------------------- all of it
export function close(L: Lay, way: Way, k: WorksKind, seed: number, pit?: LaidPit): Closed {
  const r = stream(seed, 0x51de);
  // (The pad under it: the next point's, or still the last one's where a slope runs on.)
  const on = way.next.map((j, i) => {
    const under = (p: number) => inside(L.pads[p], way.xs[i], way.zs[i], 0.02);
    const [q, last] = [L.pts[j].p, L.pts[j - 1]?.p ?? L.pts[j].p];
    if (under(q)) return q;
    if (under(last)) return last;
    const own = L.pads.findIndex((o, k) => o.space === L.pads[q].space && under(k));
    return own >= 0 ? own : q;
  });
  const flat = () => 0;
  const H = terraceHeights({ pads: L.pads, terraces: L.terraces, ties: L.ties, digs: L.digs }, flat);
  clearWay(L, way, on, H);
  // (A quarry's pit has its own ground and things: worksPitLay.ts.)
  const dug = pit ? dressPit(L, way, pit, stream(seed, 0x7c15)) : null;
  const under = dug ? (x: number, z: number) => (dug.dugAt(x, z) > 0.4 ? H[L.pads[pit!.pad].a] + dug.at(x, z) : NaN) : null;
  const ys = way.xs.map((x, i) => padY(L.pads[on[i]], H, x, way.zs[i]) + way.up[i]);
  const near = new Near(way, ys);
  const halls = doors(L, way, on);
  const own = L.used.length;
  // Where each space is come into.
  const ports: { x: number; z: number }[] = [];
  L.pts.forEach((p, i) => {
    if (i && L.pts[i - 1].space !== p.space) ports[p.space] = L.pts[i - 1];
  });
  // Two or three kinds of marker, the works' own.
  L.hard = [pick(k.hard, r())];
  // (A works with only one kind has no other: it once got lines of nothing at all.)
  const other = k.hard.find((q) => q !== L.hard[0]);
  if (r() < 0.45 && other) L.hard.push(other);
  L.soft = [pick(k.soft, r())];
  const hard = () => pick(L.hard, r());
  // From here on things are put down where the frame `at` says.
  const frame = (x: number, z: number, h: number, pad: number) => {
    L.cur = { x, z, h, up: 0, terrace: L.pads[pad].a };
    L.s = 1;
    L.on = pad;
  };
  const roomFor = (u0: number, v0: number, u1: number, v1: number, pad: number, gap: number): boolean => {
    // Clear of the way at this height.
    const y = H[L.pads[pad].a];
    for (let u = u0; ; u = Math.min(u1, u + 1.5)) {
      for (let v = v0; ; v = Math.min(v1, v + 1.5)) {
        const q = L.at(u, v);
        if (near.gap(q.x, q.z, y, 4.6).d < gap) return false;
        if (v >= v1) break;
      }
      if (u >= u1) break;
    }
    return true;
  };

  // ---- side buildings and yards against the free sides
  const free = sides(L, near, H, ports).filter((s) => s.what === 'none' && s.t1 - s.t0 > 9 && L.pads[s.p].a === L.pads[s.p].b);
  // (What a kind is known by from afar stands first.)
  if (k.marks) setMarks(L, k, free, (s, t) => { const m = along(s, t, 0); frame(m.x, m.z, s.h, s.p); }, r);
  for (const s of free) {
    if (r() > 0.35 + k.dense * 0.65) continue;
    let at = s.t0;
    while (s.t1 - at > 8.5) {
      const w = Math.min(s.t1 - at, 13 + r() * 30);
      const e = s.t1 - at - w < 8 ? s.t1 : at + w;
      const mid = (at + e) / 2;
      const m = along(s, mid, 0);
      frame(m.x, m.z, s.h, s.p);
      const half = (e - at) / 2;
      at = e;
      const yardly = !k.digs && r() > 0.3 + k.dense * 0.45;
      L.used.push(yardly ? '~yard' : '~side');
      let put = false;
      for (const d of yardly ? [30, 22, 15] : [26, 18, 12, 8]) {
        const deep = d * (0.8 + r() * 0.4) * Math.sqrt(k.size);
        const undo = L.mark_();
        if (!L.claim(-half, 0, half, deep, -0.6, yardly ? 7 : 16)) {
          undo();
          continue;
        }
        if (yardly) {
          const p = L.pad(-half, 0, half, deep, odds(k.yard, r()));
          frame(m.x, m.z, s.h, p);
          fill(L, -half + 1.6, deep * 0.55, half - 1.6, deep - 1.4);
          if (half > 10 && r() < 0.6) fill(L, -half + 1.6, 3, -half + 7, deep * 0.45);
        } else if (k.digs) L.prop('heap', 0, deep / 2, Math.min(half * 2, deep), Math.min(half * 2, deep), 3 + r() * 3);
        else L.building(-half + 0.05, 0.05, half - 0.05, deep, 5 + r() * 8, { plain: true });
        put = true;
        break;
      }
      if (!put) L.used.pop();
    }
  }

  // ---- goods along the walls, out of the way
  const taken: { x: number; z: number; r: number }[] = [...L.props.map((q) => ({ x: q.x, z: q.z, r: Math.hypot(q.w, q.d) / 2 })), ...L.goods.flatMap(circlesOf)];
  for (let i = 0; i < L.pads.length; i++) {
    const p = L.pads[i];
    if (p.closed || p.a !== p.b || p.space >= own) continue;
    const tries = Math.round((p.hw * p.hd) / 45);
    for (let q = 0; q < tries; q++) {
      const side = Math.floor(r() * 4);
      const [deep, half] = side % 2 ? [p.hw, p.hd] : [p.hd, p.hw];
      const w = 3 + r() * 6;
      const d = 1.8 + r() * 2.6;
      if (half * 2 < w + 3) continue;
      const h = p.rot + (side * Math.PI) / 2;
      const t = (r() * 2 - 1) * (half - w / 2 - 1);
      const o = deep - d / 2 - 0.7;
      const m = { x: p.x + Math.sin(h) * o + Math.cos(h) * t, z: p.z + Math.cos(h) * o - Math.sin(h) * t };
      const R = Math.hypot(w, d) / 2;
      if (taken.some((e) => Math.hypot(e.x - m.x, e.z - m.z) < e.r + R + 0.4)) continue;
      frame(m.x, m.z, h, i);
      if (!roomFor(-w / 2, -d / 2, w / 2, d / 2, i, 1.3)) continue;
      const drop = L.rect(-w / 2, -d / 2, w / 2, d / 2);
      if (L.drops.some((e) => Math.hypot(e.x - drop.x, e.z - drop.z) < e.hd + R)) continue;
      taken.push({ ...m, r: R });
      if (r() < 0.2) L.things(pick(['pallets', 'barrels', 'boxes', 'crates', 'sacks'] as const, r()), 0, 0, 2 + Math.floor(r() * 4));
      else if (!stock(L, odds(k.lean ?? [['crates', 2], ['pallets', 2], ['drums', 1], ['spools', 1], ['pipes', 1], ['coils', k.kind === 'steelworks' ? 3 : 0], ['slabpile', k.kind === 'steelworks' ? 3 : 0]] as [string, number][], r()), -w / 2, -d / 2, w / 2, d / 2, 2)) L.things('boxes', 0, 0, 3);
    }
  }

  // ---- lamps along the way, by turns left and right, and single things on open ground beside it
  const standsOn = (x: number, z: number, R: number) => taken.some((e) => Math.hypot(e.x - x, e.z - z) < e.r + R) || L.buildings.some((b) => { const p = toLocal(b, x, z); return Math.abs(p.x) < b.w / 2 + R && Math.abs(p.z) < b.d / 2 + R; });
  const inDrop = (x: number, z: number, R: number) => L.drops.some((e) => Math.hypot(e.x - x, e.z - z) < e.hd + R);
  const posts: { x: number; z: number }[] = L.goods.filter((g) => g.k === 'mast');
  for (let i = 14, side = 1; i < way.xs.length - 14; i += 6) {
    const p = L.pads[on[i]];
    if (p.inside >= 0 || p.a !== p.b || Math.abs(way.up[i]) > 0.1) continue;
    for (const s of [side, -side]) {
      const h = way.heads[i];
      let put = false;
      for (const d of [2.6, 1.7, 4.4, 1.2]) {
        const o = way.hw[i] + d;
        const [x, z] = [way.xs[i] - Math.cos(h) * s * o, way.zs[i] + Math.sin(h) * s * o];
        if (posts.some((q) => Math.hypot(q.x - x, q.z - z) < 25) || standsOn(x, z, 0.5) || inDrop(x, z, 1) || near.gap(x, z, ys[i], 4.6).d < 1 || !inside(p, x, z, -0.4)) continue;
        frame(x, z, Math.atan2(way.xs[i] - x, way.zs[i] - z), on[i]);
        L.good('mast', 0, 0, 0.5, 9, 0.5);
        posts.push({ x, z });
        taken.push({ x, z, r: 0.4 });
        side = -s;
        put = true;
        break;
      }
      if (put) break;
    }
  }
  L.pads.forEach((p, i) => {
    if (p.closed || p.a !== p.b || p.inside >= 0 || p.space >= own) return;
    const tries = Math.round((p.hw * p.hd * 4) / (k.digs ? 48 : 110));
    for (let q = 0; q < tries; q++) {
      const m = toWorldAt(p, (r() * 2 - 1) * (p.hw - 2.5), (r() * 2 - 1) * (p.hd - 2.5));
      const what = odds(k.strew, r());
      const size = 1.4 + r() * r() * 3.4;
      const R = what === 'stone' ? size / 2 : what === 'heap' ? 2.6 + r() * 1.6 : what === 'truck' ? 5 : what === 'container' ? 6.3 : what === 'beams' ? 6 : what === 'slabpile' ? 4 : 3;
      const g = near.gap(m.x, m.z, H[p.a], 4.6).d;
      if (g < R + 1.8 + (what === 'stone' ? 0 : 1.4) || standsOn(m.x, m.z, R + 0.8) || inDrop(m.x, m.z, R) || !inside(p, m.x, m.z, -R * 0.7)) continue;
      taken.push({ ...m, r: R });
      frame(m.x, m.z, p.rot + (what === 'truck' || r() < 0.4 ? r() * 6.28 : Math.round(r() * 4) * (Math.PI / 2)), i);
      if (what === 'stone') L.prop('heap', 0, 0, size, size * (0.8 + r() * 0.3), size * (0.45 + r() * 0.3));
      else if (what === 'heap') L.prop('heap', 0, 0, R * 1.9, R * 1.9, R * (0.55 + r() * 0.35));
      else {
        const [a, b] = SINGLE[what] ?? [2.9, 1.8];
        stock(L, what, -a, -b, a, b, 2);
      }
    }
  });

  // ---- fences, and what parts one space's ground from another's
  const fence: Parts['fence'] = [];
  const seams: Parts['seams'] = [];
  for (const s of sides(L, near, H, ports)) {
    const [a, b] = [along(s, s.t0, 0), along(s, s.t1, 0)];
    const ends = { x0: a.x, z0: a.z, x1: b.x, z1: b.z };
    if (s.q >= 0) seams.push({ ...ends, p: s.p, q: s.q });
    if (s.what === 'open' || s.t1 - s.t0 < 0.4) continue;
    const p = L.pads[s.p];
    frame(s.x, s.z, s.h, s.p);
    // (u is to the right of the heading out, t to its left.)
    const o = -0.45;
    if (s.what === 'none') {
      const [c, d] = [along(s, s.t0, o), along(s, s.t1, o)];
      fence.push({ x0: c.x, z0: c.z, x1: d.x, z1: d.z, p: s.p });
      continue;
    }
    const q = L.pads[s.q];
    const level = p.a === q.a && p.b === q.b && p.a === p.b;
    // (One line between two level yards, one each where one lies higher.)
    if (level && s.p > s.q && !p.closed) continue;
    const loose = level && r() < 0.42;
    const kind = loose ? L.soft[0] : hard();
    const up = [padY(p, H, a.x, a.z), padY(p, H, b.x, b.z)];
    L.line(kind, [[-s.t0, o], [-s.t1, o]], 0);
    if (loose && kind === 'board') L.markers.pop();
    void up;
  }

  // ---- arrows and guides at the corners
  const parts = (): Parts => ({ pads: L.pads, floors: L.floors, buildings: L.buildings, props: L.props, goods: L.goods, markers: L.markers, steps: L.steps, loose: L.loose, machines: L.machines, spirals: L.spirals, fence, seams, terraces: L.terraces, ties: L.ties, digs: L.digs, up: way.up, on });
  let now = lift(parts(), H);
  const floors = new Floors(now.areas, now.spirals);
  const solids = new Solids().add(siteColliders(now, false));
  /** Free metres sideways from sample i, to the right (+1) or left, from the middle of the way. */
  const room = (i: number, side: number, most: number): number => {
    const h = way.heads[i];
    const [ux, uz] = [-Math.cos(h) * side, Math.sin(h) * side];
    for (let d = 1; d < most; d += 0.5) {
      const [x, z] = [way.xs[i] + ux * d, way.zs[i] + uz * d];
      if (solids.hit(x, z, ys[i] + 0.3, ys[i] + 1.2, 0.1) || !(Math.abs(floors.at(x, z, ys[i]) - ys[i]) < 0.8)) return d;
    }
    return most;
  };
  const guide = (i0: number, i1: number, side: number, off: number, kind: SiteMarker['kind']) => {
    // A line along the way, `off` beyond its edge, by points on its own ground.
    let line: [number, number, number][] = [];
    let pad = -1;
    const flush = () => {
      if (line.length > 1) L.markers.push({ kind, solid: kind === 'concrete' || kind === 'rail' || kind === 'tires', pts: line, p: pad });
      line = [];
    };
    const before = L.markers.length;
    for (let i = i0; i <= i1; i += 3) {
      const h = way.heads[i];
      const d = way.hw[i] + off;
      const [x, z] = [way.xs[i] - Math.cos(h) * side * d, way.zs[i] + Math.sin(h) * side * d];
      const ok = room(i, side, d + 1.4) > d + 1.2 && near.gap(x, z, ys[i]).d > off - 0.35 && !L.drops.some((e) => Math.hypot(e.x - x, e.z - z) < e.hd + 2) && Math.abs(way.up[i]) < 0.1 && L.pads[on[i]].a === L.pads[on[i]].b;
      if (!ok || (pad >= 0 && pad !== on[i])) flush();
      if (ok) {
        pad = on[i];
        line.push([x, 0, z]);
      }
    }
    flush();
    if (L.markers.length > before) solids.add(siteColliders({ ...now, props: [], goods: [], steps: [], fence: [], buildings: [], markers: lift({ ...parts(), floors: [], buildings: [], props: [], goods: [], steps: [], seams: [], fence: [], loose: [], machines: [], spirals: [], markers: L.markers.slice(before) }, H).markers }, false));
  };
  const n = way.xs.length;
  for (const t of way.turns) {
    if (Math.abs(t.deg) < 38 || t.from < 8 || t.from + t.len > n - 8) continue;
    const mid = t.from + (t.len >> 1);
    if (Math.abs(way.up[mid]) > 0.1 || L.pads[on[mid]].inside >= 0 && t.r > 20) continue;
    const out = t.deg > 0 ? -1 : 1;
    const wide = room(mid, out, 16);
    // Boards with arrows where the way in to the corner points.
    const d = Math.min(wide - 0.5, way.hw[mid] + 2.4);
    if (d > way.hw[mid] + 0.5 && t.r < 26) {
      const back = Math.max(0, t.from - 14);
      for (const j of [mid - 5, mid, mid + 5]) {
        const i = Math.max(0, Math.min(n - 1, j));
        const h = way.heads[i];
        const e = Math.min(room(i, out, 16) - 0.5, way.hw[i] + 2.4);
        if (e < way.hw[i] + 0.4) continue;
        const [x, z] = [way.xs[i] - Math.cos(h) * out * e, way.zs[i] + Math.sin(h) * out * e];
        if (near.gap(x, z, ys[i]).d < 0.35) continue;
        const f = Math.atan2(way.xs[back] - x, way.zs[back] - z);
        const [c, s] = [Math.cos(f) * 0.9, Math.sin(f) * 0.9];
        // (Written from the side the arrow comes from to the one it points to.)
        const dir = t.deg > 0 ? 1 : -1;
        L.markers.push({ kind: 'board', solid: false, p: on[i], pts: [[x - c * dir, 0, z + s * dir], [x + c * dir, 0, z - s * dir]] });
      }
    }
    // The outside of a corner in a wide yard, and its inside where nothing stands there.
    if (wide > way.hw[mid] + 5) guide(Math.max(0, t.from - 4), Math.min(n - 1, t.from + t.len + 6), out, 3.1, r() < 0.4 ? hard() : L.soft[0] === 'board' ? 'cones' : L.soft[0]);
    if (room(mid, -out, 14) > way.hw[mid] + 5) guide(Math.max(0, t.from + 2), Math.min(n - 1, t.from + t.len - 2), -out, 1.1, r() < 0.5 ? hard() : L.soft[0] === 'board' ? 'cones' : L.soft[0]);
  }
  // Straight on over open ground: a line of cones or tape on the wider side now and then.
  for (let i = 10; i < n - 24; i += 12) {
    if (way.turns.some((t) => i + 18 > t.from - 4 && i < t.from + t.len + 6)) continue;
    for (const side of [-1, 1]) if (room(i, side, 14) > way.hw[i] + 5.5 && room(i + 12, side, 14) > way.hw[i + 12] + 5.5) guide(i, i + 12, side, 2.4, L.soft[0] === 'board' ? 'cones' : L.soft[0]);
  }

  // ---- ways past the markers
  let shut = 0;
  const open: number[] = [];
  const T = wayTime(way, () => 0.9).t;
  const gone = new Set<string>();
  const past = new Past(lift(parts(), H), under ?? undefined, pit && boundsBy(pit.strips));
  for (let pass = 0; pass < 60; pass++) {
    const found = past.find(way, ys, T, gone);
    if (!found) break;
    const { line, gain, key } = found;
    if (!line) {
      gone.add(key);
      open.push(gain);
      continue;
    }
    // Which pad it stands on.
    const [x, y, z] = [(line[0] + line[2]) / 2, found.y, (line[1] + line[3]) / 2];
    let p = 0;
    let bestD = Infinity;
    L.pads.forEach((q, i) => {
      const d = Math.abs(padY(q, H, x, z) - y) + (inside(q, x, z, 0.5) ? 0 : 50);
      if (d < bestD) [bestD, p] = [d, i];
    });
    const base = padY(L.pads[p], H, x, z);
    L.markers.push({ kind: hard(), solid: true, p, pts: [[line[0], y - base, line[1]], [line[2], y - base, line[3]]] });
    past.add(siteColliders({ ...now, props: [], goods: [], steps: [], fence: [], buildings: [], markers: lift({ ...parts(), floors: [], buildings: [], props: [], goods: [], steps: [], seams: [], fence: [], loose: [], machines: [], spirals: [], markers: L.markers.slice(-1) }, H).markers }, false), line);
    shut++;
    if (pass > 40) gone.add(key);
  }

  // ---- what lies on the floors
  for (const f of L.floors) {
    const [a, , c] = f.poly;
    const [w, d] = [Math.hypot(f.poly[3][0] - a[0], f.poly[3][1] - a[1]), Math.hypot(f.poly[1][0] - a[0], f.poly[1][1] - a[1])];
    const spots = Math.min(5, Math.floor((w * d) / 330 + r()));
    for (let i = 0; i < spots; i++) {
      const [u, v] = [0.1 + r() * 0.8, 0.1 + r() * 0.8];
      const at = (j: 0 | 1) => a[j] + (f.poly[3][j] - a[j]) * u + (f.poly[1][j] - a[j]) * v;
      const [x, z] = [at(0), at(1)];
      // (Never in a corner, where it would throw the car without a word.)
      const g = near.gap(x, z, padY(L.pads[f.p], H, x, z) + f.y);
      if (g.i >= 0 && g.d < 3 && way.turns.some((t) => Math.abs(t.deg) > 20 && g.i > t.from - 12 && g.i < t.from + t.len + 6)) continue;
      f.films.push({ kind: f.inside >= 0 ? (r() < 0.65 ? 'dust' : 'oil') : odds([['water', 3], ['oil', 1], ['dust', 1.4]] as ['oil' | 'water' | 'dust', number][], r()), x, z, r: 1.2 + r() * 2.6, k: 0.5 + r() * 0.5 });
    }
    void c;
  }
  // Something at work in the halls and over the yards, beside or above the way.
  for (const b of L.buildings) {
    if (!b.lane || b.h < 7.5 || b.decks.length || !b.working) continue;
    frame(b.x, b.z, b.rot, b.p);
    const w = b.w / 2 - 1;
    if (r() < 0.55) {
      L.machine('crane', 0, -b.d / 4, b.w - 1.4, 2.6, 1.6, b.h - 2, [0, b.d / 4, b.h - 2]);
      b.crane = true;
    }
    // By a wall, wherever nothing stands and nothing drives.
    const n = Math.min(3, Math.round((b.w * b.d) / 700) + (r() < 0.5 ? 1 : 0));
    for (let i = 0, t = 0; i < n && t < 14; t++) {
      const side = r() < 0.5 ? 1 : -1;
      const [u, v] = r() < 0.7 ? [side * (w - 1.2), (r() - 0.5) * (b.d - 7)] : [(r() - 0.5) * (b.w - 7), side * (b.d / 2 - 2.4)];
      const q = L.at(u, v);
      const y = padY(L.pads[b.p], H, b.x, b.z);
      if (near.gap(q.x, q.z, y, 4.6).d < 2.6 || [...L.goods, ...L.props, ...L.machines, ...L.loose].some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 2.4 + ('w' in o ? Math.hypot(o.w, o.d) / 2 : 1))) continue;
      L.machine(k.work ? pick(k.work, r()) : k.kind === 'steelworks' || k.kind === 'drydock' ? pick(['sparks', 'pour', 'press', 'sparks'] as const, r()) : pick(['press', 'fan', 'steam', 'sparks'] as const, r()), u, v, 2, 2, 3);
      i++;
    }
  }
  now = lift(parts(), H);
  const things = new Solids().add(siteColliders({ ...now, steps: [], fence: [], buildings: [], markers: [], goods: now.goods.filter((g) => g.solid) }, true));
  L.markers = tidyMarkers(L.markers, now.markers, (x, y, z) => things.hit(x, z, y + 0.35, y + 0.8, BESIDE));
  now = lift(parts(), H);
  takenIn(L, now);
  const solid = new Solids().add(siteColliders(now, false));
  // (`lo` to `hi`: the heights over the way at which something counts.)
  const free2 = (side: number, lo = 0.4, hi = 2) => way.xs.map((x, i) => {
    const [ux, uz] = [-Math.cos(way.heads[i]) * side, Math.sin(way.heads[i]) * side];
    let d = 1;
    while (d < 12 && !solid.hit(x + ux * d, way.zs[i] + uz * d, ys[i] + lo, ys[i] + hi, 0.05)) d += 0.25;
    return Math.max(d, 2);
  });
  const [left, right] = [free2(-1), free2(1)];
  // For the camera only what is as high as it is: it looks over a barrier.
  const view: [number[], number[]] = [free2(-1, 1.5, 3), free2(1, 1.5, 3)];
  if (dug && pit)
    // In the pit the faces beside the way are its walls.
    for (let i = pit.plan.from; i <= pit.plan.to; i++)
      for (const [s, room] of [[-1, left], [1, right], [-1, view[0]], [1, view[1]]] as const) {
        const [ux, uz] = [-Math.cos(way.heads[i]) * s, Math.sin(way.heads[i]) * s];
        for (let d = way.hw[i] + 1.5; d < room[i]; d += 0.75) if (dug.at(way.xs[i] + ux * d, way.zs[i] + uz * d) > way.up[i] + 1.6) room[i] = d;
      }
  // The way is as wide as what stands beside it leaves it, and widens gently.
  for (let i = 0; i < n; i++) {
    let w = way.hw[i];
    for (let j = Math.max(0, i - 1); j <= Math.min(n - 1, i + 1); j++) w = Math.min(w, left[j] - 0.15, right[j] - 0.15);
    way.hw[i] = Math.max(2.9, w);
  }
  for (let i = 1; i < n; i++) way.hw[i] = Math.min(way.hw[i], way.hw[i - 1] + 0.2);
  for (let i = n - 2; i >= 0; i--) way.hw[i] = Math.min(way.hw[i], way.hw[i + 1] + 0.2);
  return { parts: parts(), halls, shut, open, left, right, view, markers: [...new Set([...L.hard, ...L.soft])] };
}

const boundsBy = (l: readonly SiteRect[]): [number, number, number, number] => [Math.min(...l.map((q) => q.x - q.hw)), Math.max(...l.map((q) => q.x + q.hw)), Math.min(...l.map((q) => q.z - q.hd)), Math.max(...l.map((q) => q.z + q.hd))];

/** Tells every building what of the works stands in it. */
function takenIn(L: Lay, now: ReturnType<typeof lift>): void {
  now.buildings.forEach((b, i) => {
    if (!b.floors) return;
    const taken: NonNullable<SiteBuilding['taken']> = [];
    const put = (x: number, z: number, rot: number, hw: number, hd: number, y0: number, y1: number) => {
      const p = toLocal(b, x, z);
      if (Math.abs(p.x) < b.w / 2 + hw && Math.abs(p.z) < b.d / 2 + hd && y1 > b.y - (b.basement ?? 0) - 0.5 && y0 < b.y + b.h) taken.push({ x: p.x, z: p.z, rot: rot - b.rot, hw, hd, y0: y0 - b.y, y1: y1 - b.y });
    };
    for (const g of now.goods) {
      const parts = partsOf(g);
      if (!parts) put(g.x, g.z, g.rot, g.w / 2, g.d / 2, g.y, g.y + g.h);
      else for (const q of parts) { const c = toWorldAt(g, q.x, q.z); put(c.x, c.z, g.rot + (q.rot ?? 0), q.hw, q.hd, g.y + q.y0, g.y + q.y1); }
    }
    for (const g of now.props) put(g.x, g.z, g.rot, g.w / 2, g.d / 2, g.y, g.y + g.h);
    for (const g of now.machines) if (g.kind !== 'crane') put(g.x, g.z, g.rot, Math.max(1.3, g.w / 2), Math.max(1.2, g.d / 2), g.y, g.y + g.h);
    for (const g of now.loose) put(g.x, g.z, g.rot, 0.7 * g.n, 0.9, g.y, g.y + 1.2);
    for (const m of now.markers)
      for (let k = 0; k + 1 < m.pts.length; k++) {
        const [p, q] = [m.pts[k], m.pts[k + 1]];
        put((p[0] + q[0]) / 2, (p[2] + q[2]) / 2, Math.atan2(q[0] - p[0], q[2] - p[2]), 0.45, Math.hypot(q[0] - p[0], q[2] - p[2]) / 2 + 0.2, Math.min(p[1], q[1]), Math.max(p[1], q[1]) + 1.1);
      }
    L.buildings[i].taken = taken;
  });
}

// ---------------------------------------------------------------- the search for shortcuts
const G = 2;
interface Shortcut {
  gain: number;
  key: string;
  y: number;
  /** Where it can be shut: x0, z0, x1, z1; null: nowhere. */
  line: [number, number, number, number] | null;
  /** The way it goes, last point first; `on`: the sample of the marked way there, or -1. */
  path: { x: number; z: number; y: number; on: number }[];
}

/** The way past the markers that saves the most time, if any saves too much. */
export class Past {
  private readonly floors: Floors;
  private readonly solids: Solids;
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;
  /** Nodes: every floor over every cell where a car can stand. */
  private readonly first: Int32Array;
  private readonly Y: number[] = [];
  private readonly C: number[] = [];
  private readonly shutOff: Uint8Array;
  /** Too steep to stand on: a pit's faces, only good for coming down. */
  private readonly steep: Uint8Array;

  /** `ground`: a pit's own ground, wherever no floor lies. */
  constructor(s: ReturnType<typeof lift>, private readonly ground?: (x: number, z: number) => number, reach?: readonly [number, number, number, number]) {
    const floors = (this.floors = new Floors(s.areas, s.spirals));
    const solids = (this.solids = new Solids().add(siteColliders(s, false)));
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const a of s.areas) for (const [x, z] of a.poly) [x0, x1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(z0, z), Math.max(z1, z)];
    if (ground && reach) [x0, x1, z0, z1] = [Math.min(x0, reach[0]), Math.max(x1, reach[1]), Math.min(z0, reach[2]), Math.max(z1, reach[3])];
    const nx = Math.ceil((x1 - x0) / G) + 1;
    const nz = Math.ceil((z1 - z0) / G) + 1;
    [this.x0, this.z0, this.nx, this.nz] = [x0, z0, nx, nz];
    const first = (this.first = new Int32Array(nx * nz + 1));
    const { Y, C } = this;
    const buf: { y: number; area: number }[] = [];
    for (let c = 0; c < nx * nz; c++) {
      first[c] = Y.length;
      const [x, z] = [x0 + (c % nx) * G, z0 + Math.floor(c / nx) * G];
      floors.all(x, z, buf);
      if (!buf.length && ground) {
        const y = ground(x, z);
        if (y === y) buf.push({ y, area: -1 });
      }
      for (let q = 0; q < buf.length; q++) {
        const y = buf[q].y;
        if (q && y - buf[q - 1].y < 0.4) continue;
        if (solids.hit(x, z, y + 0.35, y + 1.1, 0.75)) continue;
        Y.push(y);
        C.push(c);
      }
    }
    first[nx * nz] = Y.length;
    this.shutOff = new Uint8Array(Y.length);
    this.steep = new Uint8Array(Y.length);
    if (ground)
      for (let q = 0; q < Y.length; q++) {
        const [x, z] = [x0 + (C[q] % nx) * G, z0 + Math.floor(C[q] / nx) * G];
        if (Math.hypot(ground(x + 1, z) - ground(x - 1, z), ground(x, z + 1) - ground(x, z - 1)) > 1) this.steep[q] = 1;
      }
  }

  /** Something solid more, from (x0, z0) to (x1, z1). */
  add(list: readonly Obstacle[], line: readonly [number, number, number, number]): void {
    this.solids.add(list);
    const cell = (v: number, o: number) => (v - o) / G;
    for (let b = Math.max(0, Math.floor(cell(Math.min(line[1], line[3]) - 2, this.z0))); b <= Math.min(this.nz - 1, cell(Math.max(line[1], line[3]) + 2, this.z0)); b++)
      for (let a = Math.max(0, Math.floor(cell(Math.min(line[0], line[2]) - 2, this.x0))); a <= Math.min(this.nx - 1, cell(Math.max(line[0], line[2]) + 2, this.x0)); a++) {
        const c = b * this.nx + a;
        for (let q = this.first[c]; q < this.first[c + 1]; q++) if (this.solids.hit(this.x0 + a * G, this.z0 + b * G, this.Y[q] + 0.35, this.Y[q] + 1.1, 0.75)) this.shutOff[q] = 1;
      }
  }

  /** The ground under a car at height `level` (a floor's, or the pit's). */
  private under(x: number, z: number, level: number): number {
    const y = this.floors.at(x, z, level);
    return Number.isNaN(y) && this.ground ? this.ground(x, z) : y;
  }

  find(way: Pick<Way, 'xs' | 'zs' | 'hw' | 'heads'>, ys: readonly number[], T: ArrayLike<number>, skip: ReadonlySet<string> = new Set(), most = SAVES): Shortcut | null {
  const { floors, solids, x0, z0, nx, nz, first, Y, C, shutOff, steep } = this;
  const N = Y.length;
  const t = new Float64Array(N).fill(Infinity);
  const from = new Int32Array(N).fill(-1);
  /** The sample of the way a node lies on, or -1. */
  const on = new Int32Array(N).fill(-1);
  // (The queue: times and nodes side by side, without an object for each.)
  const HV: number[] = [];
  const HI: number[] = [];
  const push = (v: number, i: number) => {
    let k = HV.length;
    HV.push(v);
    HI.push(i);
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (HV[p] <= v) break;
      HV[k] = HV[p];
      HI[k] = HI[p];
      k = p;
    }
    HV[k] = v;
    HI[k] = i;
  };
  const drop = () => {
    const [v, i] = [HV.pop()!, HI.pop()!];
    const n = HV.length;
    if (!n) return;
    let k = 0;
    for (;;) {
      let c = 2 * k + 1;
      if (c >= n) break;
      if (c + 1 < n && HV[c + 1] < HV[c]) c++;
      if (HV[c] >= v) break;
      HV[k] = HV[c];
      HI[k] = HI[c];
      k = c;
    }
    HV[k] = v;
    HI[k] = i;
  };
  for (let i = 0; i < way.xs.length; i++) {
    const w = way.hw[i] + 1.2;
    const [cx, cz] = [(way.xs[i] - x0) / G, (way.zs[i] - z0) / G];
    for (let a = Math.max(0, Math.ceil(cx - w / G)); a <= Math.min(nx - 1, cx + w / G); a++)
      for (let b = Math.max(0, Math.ceil(cz - w / G)); b <= Math.min(nz - 1, cz + w / G); b++) {
        if (((a - cx) * G) ** 2 + ((b - cz) * G) ** 2 > w * w) continue;
        const c = b * nx + a;
        for (let q = first[c]; q < first[c + 1]; q++) if (!shutOff[q] && Math.abs(Y[q] - ys[i]) < 1.1 && T[i] < t[q]) {
          t[q] = T[i];
          on[q] = i;
        }
      }
  }
  for (let q = 0; q < N; q++) if (on[q] >= 0) push(t[q], q);
  let best = { gain: most, a: -1, b: -1 };
  const DIAG = Math.hypot(1, 1);
  while (HV.length) {
    const [v, i] = [HV[0], HI[0]];
    drop();
    if (v > t[i]) continue;
    const c = C[i];
    const [cx, cz] = [c % nx, Math.floor(c / nx)];
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        if (!dx && !dz) continue;
        const [ax, az] = [cx + dx, cz + dz];
        if (ax < 0 || az < 0 || ax >= nx || az >= nz) continue;
        const e = az * nx + ax;
        for (let q = first[e]; q < first[e + 1]; q++) {
          if (shutOff[q]) continue;
          const dy = Y[q] - Y[i];
          if (dy > (this.ground ? 0.8 : 0.55) || dy < -9) continue;
          if ((steep[q] || steep[i]) && dy > -0.4) continue;
          // (Down only where the floor it is on ends.)
          if (dy < -0.6 && !this.ground && Math.abs(floors.at(x0 + ax * G, z0 + az * G, Y[i]) - Y[q]) > 0.3) continue;
          const d = ((dx && dz ? DIAG : 1) * G) / OFF + (on[i] >= 0 ? LOSS / 2 : 0) + (on[q] >= 0 ? LOSS / 2 : 0) + (dy < -1 ? 0.8 : 0);
          const u = v + d;
          if (on[q] >= 0) {
            if (on[i] >= 0 && Math.abs(on[q] - on[i]) < 12) continue;
            const gain = t[q] - u;
            if (gain <= best.gain) continue;
          } else if (u >= t[q]) continue;
          // (Down off something, the way over its edge has to be free as well.)
          const [mx, mz] = [x0 + (cx + dx / 2) * G, z0 + (cz + dz / 2) * G];
          const y = Math.max(Y[i], Y[q]);
          if (solids.hit(mx, mz, y + 0.35, y + 1.1, 0.6) || (Math.abs(dy) > 0.6 && solids.hit(x0 + ax * G, z0 + az * G, y + 0.35, y + 1.1, 0.6))) continue;
          if (on[q] >= 0) {
            const key = `${on[i] >= 0 ? on[i] >> 3 : ''} ${on[q] >> 3}`;
            if (skip.has(key)) continue;
            best = { gain: t[q] - u, a: i, b: q };
          } else {
            t[q] = u;
            from[q] = i;
            push(u, q);
          }
        }
      }
  }
  if (best.a < 0) return null;
  // The way it goes, from where it comes back on the marked way.
  const path: number[] = [best.b];
  for (let i = best.a; i >= 0; i = on[i] >= 0 ? -1 : from[i]) path.push(i);
  const P = path.map((i) => ({ x: x0 + (C[i] % nx) * G, z: z0 + Math.floor(C[i] / nx) * G, y: Y[i], on: on[i] }));
  const grid = new Map<number, number[]>();
  way.xs.forEach((x, i) => {
    const q = Math.floor(x / 9) * 65536 + Math.floor(way.zs[i] / 9);
    const l = grid.get(q);
    if (l) l.push(i);
    else grid.set(q, [i]);
  });
  const edge = (x: number, z: number, y: number): number => {
    // (Only asked whether it is within half a metre: the squares round about hold every sample that could be.)
    let d = Infinity;
    const [cx, cz] = [Math.floor(x / 9), Math.floor(z / 9)];
    for (let a = cx - 1; a <= cx + 1; a++)
      for (let b = cz - 1; b <= cz + 1; b++)
        for (const i of grid.get(a * 65536 + b) ?? NONE) if (Math.abs(ys[i] - y) < 2.2) d = Math.min(d, Math.hypot(way.xs[i] - x, way.zs[i] - z) - way.hw[i]);
    return d;
  };
  // The narrowest spot on it that lies off the marked way.
  let shut: { line: [number, number, number, number]; w: number; y: number } | null = null;
  for (let k = 0; k + 1 < P.length; k++) {
    const [a, b] = [P[Math.max(0, k - 1)], P[Math.min(P.length - 1, k + 2)]];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const [ux, uz] = [(b.z - a.z) / l, -(b.x - a.x) / l];
    const m = { x: (P[k].x + P[k + 1].x) / 2, z: (P[k].z + P[k + 1].z) / 2, y: Math.max(P[k].y, P[k + 1].y) };
    if (edge(m.x, m.z, m.y) < 0.5) continue;
    let ok = true;
    const ends = [-1, 1].map((sd) => {
      for (let d = 0.5; d < 16; d += 0.5) {
        const [x, z] = [m.x + ux * sd * d, m.z + uz * sd * d];
        if (solids.hit(x, z, m.y + 0.35, m.y + 1.1, 0.05)) return d;
        const f = this.under(x, z, m.y);
        if (!(Math.abs(f - m.y) < 1)) return d;
        // (As far as the way itself: past its edge the next stretch is found on its own.)
        if (edge(x, z, m.y) < 0.45) return d - 0.5;
      }
      ok = false;
      return 16;
    });
    const w = ends[0] + ends[1] + (ok ? 0 : 30) + (Math.min(...ends) < 0.6 ? 4 : 0);
    if (shut && w >= shut.w) continue;
    shut = { line: [m.x - ux * ends[0], m.z - uz * ends[0], m.x + ux * ends[1], m.z + uz * ends[1]], w, y: m.y };
  }
  const key = `${on[best.a] >= 0 ? on[best.a] >> 3 : ''} ${on[best.b] >> 3}`;
  return { gain: best.gain, key, path: P, y: shut?.y ?? P[0].y, line: shut && Math.hypot(shut.line[2] - shut.line[0], shut.line[3] - shut.line[1]) > 0.8 ? shut.line : null };
}
}
