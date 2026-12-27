// How a harbor works is laid out (docs/industry-rework-plan.md, H1): not a walk
// that turns wherever there is room, but a front along the water. The road is
// brought alongside the shore before the gate (stage.ts), and from there one
// space follows the other, each as deep as the whole site: from its landward edge
// at u = -I to the quay's edge at u = W, the sea beyond. So the water is always on
// the same side, the quay is one line, and the ships can lie along it.
//
//   Front          the board of a front: ground, quay edge, what is afloat
//   layHarbor()    spaces one after the other, one of them the kind's great one
//
// The spaces: worksHarborSpaces.ts (terminal, old quay), worksHarborDock.ts,
// worksHarborShip.ts. The sea in front of it all: worksHarborWater.ts.

import { overlap, odds, pick } from './worksLay';
import type { Lay, WorksKind } from './worksLay';
import { ONCE, QUAY } from './worksHarborKinds';
import { LONG, facet, harborTurns } from './worksParts';
import type { SiteRect } from './sites';
import type { FloorKind, SiteMarker } from './siteTypes';
import { SPACES } from './worksSpaces';
import { tightest } from './worksRoute';

/** How far out from the quay the water is the site's own (m). */
export const OUT = 84;
/** Foot of the quay's wall under its top (m). */
const FOOT = QUAY + 3.4;

/** What holds a car back at the water's edge; `open`: nothing but a kerb it can roll over. */
export type Edge = 'chain' | 'kerb' | 'concrete' | 'open';

export interface HarborSpace {
  /** About how long the way through is (m). */
  len: number;
  /** Metres it needs from the way in to the water, and to the landward edge. */
  W?: number;
  I?: number;
  put(F: Front): boolean;
}

/** A rectangle in a space's own frame: u0, v0, u1, v1. */
export type Box = [number, number, number, number];

export class Front {
  /** Where the front begins, for what is put down along all of it. */
  private readonly c0: Lay['cur'];
  private readonly W0: number;
  /** How far along the front the space being put down begins. */
  v = 0;
  /** Stretches of the quay (from the front's start) where nothing else may lie alongside. */
  readonly busy: [number, number][] = [];
  /** Stretches with room for a large ship under the cranes. */
  readonly berths: [number, number][] = [];
  /** Stretches where a pier of the way reaches out into the water. */
  readonly piers: [number, number][] = [];
  /** Depth of the apron along the water (m), and the gauge of the cranes on it. */
  readonly apron: number;
  readonly gauge: number;
  /** On the old quay: is the way on the street between the stores, or on the waterfront? */
  street = true;
  /** What the ground is paved with here. */
  kind: FloorKind;

  constructor(readonly L: Lay, public W: number, public I: number) {
    this.c0 = { ...L.cur };
    this.W0 = W;
    this.gauge = L.n(17, 21);
    this.apron = this.gauge + L.n(12, 17);
    this.kind = odds(L.k.yard, L.r());
  }

  /** Asks for the ground and the water of a space `V` m long. `deep`: dug down to there. */
  claim(V: number, deep = -0.6): boolean {
    const { L } = this;
    return L.claim(-this.I, 0, this.W, V, deep, 70) && L.claim(this.W, 0, this.W + OUT, V, -20, 70);
  }

  /** The ground round whatever the space has laid so far (its pads, and `keep`), from edge to edge, and the water beside it. */
  ground(V: number, kind: FloorKind = this.kind, keep: Box[] = [], edge: Edge | null = 'chain'): Box[] {
    const { L } = this;
    const taken: Box[] = [...keep];
    for (const p of L.pads) if (p.space === L.space) taken.push(this.boxOf(p));
    const cuts = [...new Set([0, V, ...taken.flatMap((b) => [b[1], b[3]])].map((v) => Math.round(Math.max(0, Math.min(V, v)) * 1e4) / 1e4))].sort((a, b) => a - b);
    const strips: Box[] = [];
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [a, b] = [cuts[i], cuts[i + 1]];
      if (b - a < 0.02) continue;
      const in_ = taken.filter((q) => q[1] < (a + b) / 2 && q[3] > (a + b) / 2).sort((p, q) => p[0] - q[0]);
      let u = -this.I;
      for (const q of [...in_, [this.W, 0, this.W, 0] as Box]) {
        if (q[0] - u > 0.02) {
          // (On from the strip before it, where that is as wide.)
          const on = strips.find((s) => Math.abs(s[3] - a) < 1e-3 && Math.abs(s[0] - u) < 1e-3 && Math.abs(s[2] - q[0]) < 1e-3);
          if (on) on[3] = b;
          else strips.push([u, a, q[0], b]);
        }
        u = Math.max(u, q[2]);
      }
    }
    for (const s of strips) L.pad(...s, kind);
    L.wets.push(L.rect(this.W, 0, this.W + OUT, V));
    if (edge) this.edge([[this.W, 0], [this.W, V]], edge);
    return strips;
  }

  /** A pad's rectangle in the frame of the space being put down (it stands square to it). */
  private boxOf(p: SiteRect): Box {
    const { cur, s } = this.L;
    const [dx, dz] = [p.x - cur.x, p.z - cur.z];
    const [sn, c] = [Math.sin(cur.h), Math.cos(cur.h)];
    const [u, v] = [(-dx * c + dz * sn) * s, dx * sn + dz * c];
    const turned = Math.abs(Math.sin(p.rot - cur.h)) > 0.5;
    const [a, b] = turned ? [p.hd, p.hw] : [p.hw, p.hd];
    return [u - a, v - b, u + a, v + b];
  }

  /** The wall of the quay down into the water along these points, and what stands on its edge. */
  edge(pts: [number, number][], how: Edge | null, inset = 0.55): void {
    const { L } = this;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.3) continue;
      L.wall([a, b], [0, 0], [-FOOT, -FOOT]);
      L.steps[L.steps.length - 1].quay = true;
    }
    if (!how || how === 'open') return;
    // (Set in from the edge, to the side the land is on: found by which side is a pad.)
    const line = inward(L, pts, inset);
    L.line(how, line);
  }

  /** Runs `f` with the frame set at (u, v), turned `deg` to the right. */
  turned<T>(u: number, v: number, deg: number, f: () => T): T {
    const { L } = this;
    const was = L.cur;
    L.cur = { ...was, ...L.at(u, v), h: was.h - (L.s * deg * Math.PI) / 180 };
    const out = f();
    L.cur = { ...was, up: L.cur.up };
    return out;
  }

  /** Runs `f` in the frame the whole front has: v from its start, u = `W` the quay's edge. */
  along(f: (W: number) => void): void {
    const { L } = this;
    const was = L.cur;
    L.cur = { ...this.c0 };
    f(this.W0);
    L.cur = was;
  }

  /** The way leaves the space at (u, V). */
  leave(u: number, V: number): true {
    this.v += V;
    this.W -= u;
    this.I += u;
    return this.L.exit(u, V);
  }

  /** Marks the quay from v0 to v1 of this space as taken. */
  take(v0: number, v1: number): void {
    this.busy.push([this.v + v0, this.v + v1]);
  }
}

/** The points moved `by` to the side where the works' ground is. */
function inward(L: Lay, pts: [number, number][], by: number): [number, number][] {
  const land = (u: number, v: number): boolean => {
    const q = L.at(u, v);
    return L.pads.some((p) => overlap({ x: q.x, z: q.z, rot: 0, hw: 0.05, hd: 0.05 }, p)) && !L.wets.some((w) => overlap({ x: q.x, z: q.z, rot: 0, hw: 0.05, hd: 0.05 }, w));
  };
  const norms = pts.slice(1).map((b, i): [number, number] => {
    const a = pts[i];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n: [number, number] = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    const [mu, mv] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return land(mu - n[0], mv - n[1]) || !land(mu + n[0], mv + n[1]) ? [-n[0], -n[1]] : n;
  });
  return pts.map(([u, v], i) => {
    const [p, q] = [norms[Math.max(0, i - 1)], norms[Math.min(norms.length - 1, i)]];
    const same = p[0] * q[0] + p[1] * q[1] > 0.9;
    return same ? [u + p[0] * by, v + p[1] * by] : [u + (p[0] + q[0]) * by, v + (p[1] + q[1]) * by];
  });
}

/** One of the inland spaces, set into the front: whatever leads straight on and leaves the quay free. */
export function inland(name: string): HarborSpace {
  const q = SPACES[name];
  return {
    len: q.len,
    put(F) {
      const { L } = F;
      const c = { ...L.cur };
      const [from, houses] = [L.pads.length, L.buildings.length];
      if (!q.put(L)) return false;
      const out = { ...L.cur };
      L.cur = { ...c, up: out.up };
      const back = Math.sin(c.h);
      const [dx, dz] = [out.x - c.x, out.z - c.z];
      const V = dx * back + dz * Math.cos(c.h);
      const u = (-dx * Math.cos(c.h) + dz * back) * L.s;
      if (Math.abs(out.h - c.h) > 0.01 || out.terrace !== c.terrace || out.up > 0.1) return false;
      // Its own claim is one of the front's now.
      if (!F.claim(V, -8)) return false;
      const keep = Math.max(9, F.apron * 0.5);
      for (const p of L.pads.slice(from)) if (F['boxOf'](p)[2] > F.W - keep || F['boxOf'](p)[0] < -F.I) return false;
      const on = L.on;
      const strips = F.ground(V);
      dressStrips(F, strips, houses);
      L.on = on;
      return F.leave(u, V);
    },
  };
}

/** Things on the ground left over beside a hall or a lane: stores of the kind, never at the water's edge. */
export function dressStrips(F: Front, strips: readonly Box[], from: number): void {
  const { L } = F;
  for (const [u0, v0, u1, v1] of strips) {
    const right = u1 > F.W - 0.1;
    const [a, b] = [u0 + 1.4, right ? u1 - Math.min(11, F.apron * 0.42) : u1 - 1.4];
    if (b - a < 5 || v1 - v0 < 9) continue;
    // (Not into a house the space has put there.)
    const e = Math.min(b, L.r() < 0.55 ? b : a + L.n(12, 26));
    const q = L.rect(a, v0 + 1, e, v1 - 1);
    if (L.buildings.slice(from).some((o) => overlap(q, { x: o.x, z: o.z, rot: o.rot, hw: o.w / 2, hd: o.d / 2 }))) continue;
    F.store(a, v0 + 1, e, v1 - 1);
    // Nobody goes on along the water there.
    if (right && v1 - v0 > 20) L.line('concrete', [[e, (v0 + v1) / 2], [F.W - 0.6, (v0 + v1) / 2]]);
  }
}

export interface Front {
  /** Fills a rectangle with what this kind of harbor keeps (set by the kind's own spaces). */
  store(u0: number, v0: number, u1: number, v1: number): void;
}

/** What a kind of harbor is made of: its great space, how many of them, and the others with their odds. */
export interface HarborPlan {
  great: string;
  /** Where it has several: which one, for a works about `len` m long. */
  greatOf?(r: () => number, len: number): string;
  /** Metres from the way in to the water, and on to the landward edge. */
  W: [number, number];
  I: [number, number];
  store(F: Front, u0: number, v0: number, u1: number, v1: number): void;
  /** Back to where the road out can begin, if the way is not there. */
  home?(F: Front): boolean;
  /** Once all is laid: ships, cranes and boats along the whole front, `V` m long. */
  dress(F: Front, V: number): void;
}

export interface HarborTools {
  begin(L: Lay, k: WorksKind): number;
  freeOut(L: Lay): boolean;
  wayOut(L: Lay, k: WorksKind): boolean;
}

/** How far a spot lies from the line of the way laid so far (m). */
export const offWay = (L: Lay, x: number, z: number): number => L.pts.reduce((least, b, i) => {
  const a = L.pts[Math.max(0, i - 1)];
  const [p, q] = [b.x - a.x, b.z - a.z];
  const t = Math.max(0, Math.min(1, ((x - a.x) * p + (z - a.z) * q) / (p * p + q * q || 1)));
  return Math.min(least, Math.hypot(x - a.x - p * t, z - a.z - q * t));
}, Infinity);

/** Spaces to go flat out in. */
const FAST = new Set(['quayRun', 'boxCanyon']);
/** Spaces that take the way far off its line. */
const TURNS = new Set(['pierRun', 'basinRound', 'boxLanes', 'boxBack', 'boxTrain', 'boxSlant', 'plateYard', 'boxCurve', 'boxSkew', 'wideYard']);
/** Spaces one takes in long bends, or flat out: what follows on a few sharp turns. */
const FLOW = new Set([...FAST, 'basinRound', 'boxCurve', 'boxSkew', 'boxSlant', 'boxTrain', 'craneSlalom', 'craneApron', 'wideYard']);
/** Spaces with corners to brake for: what follows on a long easy stretch. */
const TIGHT = new Set(['boxLanes', 'boxBack', 'pierRun', 'plateYard']);
/** A sharp turn: over so many degrees, tighter than so many metres. So much way between two of them parts them. */
const SHARP = { deg: 50, r: 20, apart: 70 };
/** No more of them than this follow each other. */
const IN_A_ROW = 3;

/** The sharp turns that follow each other: the longest run of them from way point `from` on, and how many there are at the end so far. */
function sharpRuns(L: Lay, from: number): { most: number; last: number; since: number } {
  let [run, most, gone, turned, was] = [0, 0, Infinity, 0, 0];
  const P = L.pts;
  for (let i = 1; i < P.length; i++) {
    const [a, b, c] = [P[i - 1], P[i], P[i + 1]];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    gone += len;
    if (!c) break;
    const d = Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z);
    const deg = (Math.atan2(Math.sin(d), Math.cos(d)) * 180) / Math.PI;
    if (Math.abs(deg) < SHARP.deg || b.r >= SHARP.r) continue;
    const cut = b.r * Math.tan((Math.abs(deg) * Math.PI) / 360);
    // (Two quarters of one half circle are one turn.)
    const on = gone - cut - turned < 3 && run > 0 && Math.sign(deg) === was;
    if (!on) run = gone - cut - turned < SHARP.apart ? run + 1 : 1;
    [gone, turned, was] = [0, cut, Math.sign(deg)];
    if (i >= from) most = Math.max(most, run);
  }
  return { most, last: gone - turned < SHARP.apart ? run : 0, since: gone };
}

/** How far from (x, z) to a box on the ground (m). */
const toBox = (x: number, z: number, o: { x: number; z: number; rot: number }, hw: number, hd: number): number => {
  const [dx, dz, c, n] = [x - o.x, z - o.z, Math.cos(o.rot), Math.sin(o.rot)];
  return Math.hypot(Math.max(0, Math.abs(dx * c - dz * n) - hw), Math.max(0, Math.abs(dx * n + dz * c) - hd));
};
const toLine = (x: number, z: number, a: readonly number[], b: readonly number[]): number => {
  const [p, q] = [b[0] - a[0], b[2] - a[2]];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * p + (z - a[2]) * q) / (p * p + q * q || 1)));
  return Math.hypot(x - a[0] - p * t, z - a[2] - q * t);
};

/**
 * The rows of blocks across the yard (`from` this marker on): each reaches from one solid thing to another. One
 * that ends in the open is led on to whatever stands ahead of it, cut off where it meets another, or taken away.
 * (What is needed to shut a way past is found out later: worksClose.ts.)
 */
function tidyRows(L: Lay, from: number): void {
  const row = (m: SiteMarker) => m.solid && (m.kind === 'concrete' || m.kind === 'rail') && m.pts.length === 2 && m.pts.every((e) => Math.abs(e[1]) < 0.05);
  const list = L.markers.slice(from).filter((m) => row(m) && m.pts.every((e) => offWay(L, e[0], e[2]) > 9) && Math.hypot(m.pts[0][0] - m.pts[1][0], m.pts[0][2] - m.pts[1][2]) > 2.5);
  const gone = new Set<SiteMarker>();
  const stands = (x: number, z: number, own: SiteMarker, within: number): boolean =>
    L.buildings.some((b) => toBox(x, z, b, b.w / 2, b.d / 2) < within) ||
    L.goods.some((g) => g.solid && Math.abs(g.y) < 0.5 && Math.abs(g.x - x) + Math.abs(g.z - z) < g.w + g.d + 4 && toBox(x, z, g, g.w / 2, g.d / 2) < within) ||
    L.markers.some((m) => m !== own && m.solid && !gone.has(m) && m.pts.some((e, i) => i > 0 && Math.abs(e[1]) < 0.9 && toLine(x, z, m.pts[i - 1], e) < within));
  for (const m of list) {
    for (const [k, o] of [[0, 1], [1, 0]]) {
      const [e, f] = [m.pts[k], m.pts[o]];
      const l = Math.hypot(e[0] - f[0], e[2] - f[2]);
      const [dx, dz] = [(e[0] - f[0]) / l, (e[2] - f[2]) / l];
      if (stands(e[0], e[2], m, 1.2)) continue;
      let led = -1;
      for (let d = 0.6; d < 12 && led < 0; d += 0.6) {
        const [x, z] = [e[0] + dx * d, e[2] + dz * d];
        if (offWay(L, x, z) < 8.5) break;
        if (stands(x, z, m, 0.5)) led = d;
      }
      if (led < 0) {
        gone.add(m);
        break;
      }
      m.pts[k] = [e[0] + dx * led, e[1], e[2] + dz * led];
    }
  }
  if (gone.size) L.markers = L.markers.filter((m) => !gone.has(m));
}

/** One try at a harbor works; null: stuck. `shore`: metres from the road to the shoreline there. */
export function layHarbor(L: Lay, k: WorksKind, plan: HarborPlan, spaces: Record<string, HarborSpace>, len: number, shore: number, known: ReadonlySet<string>, t: HarborTools, guests: { k: WorksKind; plan: HarborPlan }[] = []): Lay | null {
  let done = t.begin(L, k);
  const { r } = L;
  const W = Math.max(plan.W[0], Math.min(plan.W[1], shore));
  const F = new Front(L, W, L.n(plan.I[0], plan.I[1]));
  F.store = (...a) => plan.store(F, ...a);
  const first = L.used.length;
  const lines = L.markers.length;
  // (Where among the others its great one comes; two of them in a very long one.)
  const want = len * 0.92 - 40;
  const greats = [done + (want - done) * (len > 1500 ? L.n(0, 0.36) : L.n(0, 0.7)), ...(len > 1500 && !ONCE.has(k.kind) ? [done + (want - done) * L.n(0.5, 0.86)] : [])];
  // A long one has quarters: its own, a guest's, its own again, each paved its own way.
  const long = len >= LONG;
  const turns = harborTurns(len, r);
  const quarters = turns.map((at, i) => ({ at, who: i % 2 ? undefined : guests[(i >> 1) % Math.max(1, guests.length)] }));
  let faced = k;
  const enter = (who: { k: WorksKind; plan: HarborPlan } | undefined): void => {
    faced = facet(who?.k ?? k, faced === k ? null : faced, r);
    L.k = faced;
    F.kind = faced.yard[0][0];
    F.store = (...a) => (who?.plan ?? plan).store(F, ...a);
  };
  let fails = 0;
  /** The great one has to wait for a space to be fast in. */
  let held = false;
  let heldFor = 0;
  const way = (from: number): number => {
    let s = 0;
    for (let i = Math.max(1, from); i < L.pts.length; i++) s += Math.hypot(L.pts[i].x - L.pts[i - 1].x, L.pts[i].z - L.pts[i - 1].z);
    return s;
  };
  while (done < want || greats.length) {
    if (fails > 40) return null;
    while (quarters.length && done >= quarters[0].at) enter(quarters.shift()!.who);
    const last = L.used[L.used.length - 1];
    const great = greats.length > 0 && !held && (done >= greats[0] || want - done < spaces[plan.great].len + 60);
    // (A long one is fast somewhere, but for the old quay.)
    const rush = len > 760 && (long || k.kind !== 'brickquay') && !(long ? L.used.slice(-4) : L.used).some((n) => FAST.has(n));
    // (And every one leaves the straight line along the water somewhere.)
    const plain = !(long ? L.used.slice(-2) : L.used).some((n) => TURNS.has(n));
    // (After a few sharp turns something that flows.)
    const { last: tight, since } = sharpRuns(L, 0);
    const easy = Math.min(since, done) > 320;
    const list = Object.entries(L.k.spaces).filter(([n]) => {
      const q = spaces[n];
      return q && n !== last && !(long && L.used.slice(-3).includes(n)) && (q.W ?? 0) <= F.W && (q.I ?? 0) <= F.I && (greats.length ? q.len < want - done - (spaces[plan.great].len > 500 ? spaces[plan.great].len - 60 : 40) : q.len < want - done + 90);
    }).map(([n, w]) => [n, (w * (rush && FAST.has(n) ? 16 : 1) * (plain && TURNS.has(n) ? (long ? 14 : 3) : 1) * ((tight >= 2 || held) && FLOW.has(n) ? (held ? 60 : 8) : 1) * (easy && TIGHT.has(n) ? 6 : 1)) / (1 + (long && TURNS.has(n) ? 1 : 3.4) * L.used.filter((u) => u === n).length) / (known.has(n) ? 3 : 1)] as [string, number]);
    if (!great && !list.length) {
      if (greats.length) return null;
      break;
    }
    const name = great ? plan.great : odds(list, r());
    const undo = L.mark_();
    const was = { W: F.W, I: F.I, v: F.v, street: F.street, busy: F.busy.length, berths: F.berths.length, piers: F.piers.length };
    const cur = { ...L.cur };
    const before = L.pts.length;
    L.used.push(name);
    const laid = spaces[name].put(F) && tightest(L.pts.slice(Math.max(0, before - 4))) >= 7.4;
    const crowd = laid && sharpRuns(L, before).most > IN_A_ROW;
    if (!laid || (crowd && !(great && heldFor > 5))) {
      // (Not one's fault but what came before it: first a fast stretch, then the great one.)
      if (crowd && great) (held = true), heldFor++;
      undo();
      L.cur = cur;
      F.W = was.W;
      F.I = was.I;
      F.v = was.v;
      F.street = was.street;
      F.busy.length = was.busy;
      F.berths.length = was.berths;
      F.piers.length = was.piers;
      fails++;
      continue;
    }
    if (great) greats.shift();
    held = false;
    done += way(before);
  }
  if (L.k !== k) {
    L.k = k;
    F.store = (...a) => plan.store(F, ...a);
  }
  // Off the quay again: the road goes on some way inland.
  if (plan.home) {
    if (!F.street && sharpRuns(L, 0).last >= 2) {
      const undo = L.mark_();
      const [v, cur] = [F.v, { ...L.cur }];
      L.used.push('waterfront');
      if (!spaces.waterfront.put(F)) undo(), (F.v = v), (L.cur = cur);
    }
    if (!plan.home(F)) return null;
  }
  L.used.push('~leave');
  if (!leaving(F)) return null;
  const V = F.v;
  // All of it is one yard: nothing parts one of its spaces from the next but what stands there.
  for (const p of L.pads) if (p.space > first) p.space = first;
  F.along((q) => {
    L.quay = L.rect(q - 1, 0, q + 1, V);
    L.quay.x = L.at(q, 0).x;
    plan.dress(F, V);
  });
  if (!t.freeOut(L) || !t.wayOut(L, k)) return null;
  // (The ground before the gate belongs to the yard as well: no stubs of a fence between the two.)
  for (const p of L.pads) if (p.space > first) p.space = first;
  tidyRows(L, lines);
  // No buffer stands where the way crosses the end of a crane's rail.
  for (const g of L.goods) if (g.k === 'craneway' && g.h > 0.115) {
    const [x, z] = [g.x - (Math.sin(g.rot) * g.d) / 2, g.z - (Math.cos(g.rot) * g.d) / 2];
    if (offWay(L, x, z) < 8.5) g.h = 0.11;
  }
  return L;
}

/** The last stretch: over to where the road out has 46 m to the water. */
function leaving(F: Front): boolean {
  const { L } = F;
  const over = Math.min(0, F.W - 48);
  const V = over < -1 ? 46 + -over * 0.9 : L.n(16, 26);
  if (!F.claim(V)) return false;
  F.ground(V, F.kind, [], pick(['chain', 'kerb'] as const, L.r()));
  L.to(0, 3, 14, { hw: 4.6 });
  if (over < -1) {
    L.to(0, 15, 22).to(over, V - 12, 22);
    F.store(6.5, V * 0.55, Math.min(F.W - 9, 22), V - 2);
  }
  L.to(over, V - 2, 14, { hw: 4.2 });
  return F.leave(over, V);
}

/** Lines of a marker kind the works uses for stopping cars. */
export const hardLine = (L: Lay): SiteMarker['kind'] => pick(L.k.hard, L.r());
