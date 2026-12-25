// The hot creek of an onsen street (district `onsenstreet`, see nipponOld.ts):
// a natural-looking stream 1.6 m below the street in a bed of rough stone
// banks, a low stone kerb with posts and chains along its top, walks on both
// banks, ryokan beyond them. Pure data, no three.js. Everything that touches
// the creek reads this one plan:
// - the fabric (plots stand back behind it, nothing is laid on it: `streamBlocks`,
//   `streamSetback`, slots and forecourts: `creekFront`);
// - the ground: the walks' level is set on the height grid (`streamFloors`); the
//   car feels the sunken bed through `creekHeightAt` (the grid stays at the walks'
//   level under it); the terrain mesh is drawn lowered round it (`creekMeshY`),
//   so the 2.5 m grid never pokes through the water or the banks;
// - the street set piece (nipponStreet.ts) draws the same runs.
//
// Cross-section of the along layout, from the road's edge outwards on the creek's side (m):
//
//   road | walk 1.0 | kerb 0.3 | bank 0.85 \ water 2.1 / bank 0.85 | kerb 0.3 | far walk 2.3 | plots
//        |__________|__________|           \_______/           |__________|______________|
//                               walks' level - 1.6: water, - 1.85: bed
//
// The hairpin layout (stages only) runs between the two legs of a hairpin with walks on both banks
// out to the road's edges, under the road at the apex (the road bridge), up to a spring beyond.
//
// Runs, not samples: a run is planned whole. Short gaps are bridged, short runs dropped, a run never
// crosses a 250 m mark (`SPLIT`: the endless road's fabric stretches, so both kinds of road plan the
// same from what they know), and every end is a culvert under a paved crossing, a spring, or the road.
// No random draws at all.

import type { District } from './districts';
import type { FabricRoad } from './fabric';
import type { Floor } from './townGround';

/** Cross-section (m). */
export const S_WALK = 1.0;
export const S_KERB = 0.3;
export const S_BANK = 0.85;
export const S_WATER = 2.1;
export const S_FAR = 2.3;
/** Half width of the sunken part at the walks' level (the kerbs' inner faces). */
export const S_HALF = S_WATER / 2 + S_BANK;
/** Centre line to the kerb's outer side. */
export const S_EDGE = S_HALF + S_KERB;
/** The creek's centre out from the road's edge (along). */
export const S_OFF = S_WALK + S_EDGE;
/** How much further back the plots on the creek's side stand: out to the far walk's back edge. */
export const S_SETBACK = S_WALK + 2 * S_EDGE + S_FAR;
/** The houses behind the far walk stand this much closer to it than others do to the road (their porches meet the walk). */
export const S_CLOSE = 0.8;
/** Below the walks: the water's surface and the bed. */
export const S_DROP = 1.6;
export const S_BED = 1.85;
/** The kerb over the walks. */
export const S_KERB_UP = 0.22;
/** The walks stand a kerb over the road. */
export const S_FLOOR_UP = 0.12;
/** The paved slab over the culvert (or under the spring's rocks) beyond each end. */
export const S_CAP = 4.0;

/** The strip of verge drawn behind the far walk and the caps: it covers where the drawn ground is lowered. */
export const S_VERGE = 3.4;
/** The same beyond a cap (a lowered grid point there reaches 7 m from the face). */
export const S_CAP_VERGE = 3.1;

const MIN_RUN = 40;
const GAP = 20;
const SPLIT = 250;
const MARGIN = 16;

export interface StreamPt {
  x: number;
  z: number;
  /** Level of the walks beside it. */
  y: number;
  /** The road sample that owns it (which stretch draws it). */
  i: number;
  /** Under the road (the road crosses it here). */
  under: boolean;
  /** Room either side of the centre line to the road's edge (hairpin), for the walks. */
  room: number;
}

export type EndKind = 'culvert' | 'source' | 'road';

export interface CreekRun {
  id: number;
  pts: StreamPt[];
  /** Along: the side of the road the creek is on; 0 on a hairpin (walks on both banks, roads beyond). */
  side: 1 | -1 | 0;
  /** What each end is: [first point's, last point's]. */
  ends: [EndKind, EndKind];
  /** Per point: the road side's kerb is low and gives (outside of a fast bend): the car can drop in. */
  soft: boolean[];
  /** Unit across the flow per point (to the left of increasing k). */
  nx: number[];
  nz: number[];
}

export interface StreamPlan {
  from: number;
  to: number;
  side: 1 | -1;
  /** Stages: the hairpin layout's points from the spring, under the apex, down between the legs. */
  hairpin: { apex: number; pts: StreamPt[]; legs: [number, number][] } | null;
}

type District_ = Pick<District, 'kind' | 'from' | 'to'>;

export interface StreamHost {
  road: FabricRoad;
  districtAt(i: number): District_ | null;
  density(i: number): number;
  /** A stage (the whole road is known): hairpins are looked for. */
  stage: boolean;
  /** Endless roads: does a plot laid before (another stretch's) stand within `margin` m of (x, z)? */
  taken?(x: number, z: number, margin: number): boolean;
}

interface Seg {
  run: CreekRun;
  k: number;
  ax: number;
  az: number;
  ux: number;
  uz: number;
  len: number;
  ya: number;
  yb: number;
  first: boolean;
  last: boolean;
}

interface Cache {
  plans: Map<number, StreamPlan>;
  ok: Map<number, 0 | 1 | 2>;
  runs: Map<number, CreekRun | null>;
  all: CreekRun[];
  cells: Map<number, Seg[]>;
  nextId: number;
}
const caches = new WeakMap<object, Cache>();
function cacheOf(road: object): Cache {
  let c = caches.get(road);
  if (!c) caches.set(road, (c = { plans: new Map(), ok: new Map(), runs: new Map(), all: [], cells: new Map(), nextId: 0 }));
  return c;
}

const hashSide = (n: number): 1 | -1 => (((Math.imul(n + 0x9e37, 0x85ebca6b) >>> 13) & 1) === 0 ? 1 : -1);

/** The turn of the road (radians, signed) over [i - h, i + h]. */
function turn(road: FabricRoad, i: number, h: number): number {
  const n = road.xs.length;
  const a = Math.max(0, i - h);
  const b = Math.min(n - 1, i + h);
  let sum = 0;
  for (let k = a; k < b; k += 2) {
    const k2 = Math.min(b, k + 2);
    let d = Math.atan2(road.dxs[k2], road.dzs[k2]) - Math.atan2(road.dxs[k], road.dzs[k]);
    d = Math.atan2(Math.sin(d), Math.cos(d));
    sum += d;
  }
  return sum;
}

const sideAt = (road: FabricRoad, i: number, side: number, off: number) => ({ x: road.xs[i] - road.dzs[i] * side * off, z: road.zs[i] + road.dxs[i] * side * off });

/** The stream plan of the onsen-street district sample i is in, or null. */
export function streamPlanAt(h: StreamHost, i: number): StreamPlan | null {
  const d = h.districtAt(i);
  if (!d || d.kind !== 'onsenstreet') return null;
  const c = cacheOf(h.road);
  let p = c.plans.get(d.from);
  if (!p) {
    c.plans.set(d.from, (p = plan(h, d)));
    if (p.hairpin) for (const run of hairpinRuns(h, p.hairpin.pts)) addRun(c, run);
  }
  return p;
}

function plan(h: StreamHost, d: District_): StreamPlan {
  const out: StreamPlan = { from: d.from, to: d.to, side: hashSide(d.from), hairpin: null };
  if (h.stage) out.hairpin = hairpin(h, d);
  if (out.hairpin) {
    // The along creek keeps to the hairpin's inside too, where it meets it.
    const t = turn(h.road, out.hairpin.apex, 20);
    out.side = t < 0 ? -1 : 1;
  }
  return out;
}

/** Is sample i on (or near) one of the hairpin's legs? (The along creek keeps away from them.) */
function nearLegs(p: StreamPlan, i: number): boolean {
  if (!p.hairpin) return false;
  return p.hairpin.legs.some(([a, b]) => i >= a - 30 && i <= b + 30);
}

/** All-town stages: the road planner turns back once in an onsen street (roadgen.ts `turnBack`),
 *  well inside it, so its creek can run between the two legs. */
/** The onsen towns to call: each onsen street, or several of one valley town as one. */
export function onsenTowns<D extends { kind: string; from: number; to: number }>(list: D[]): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (const d of list) {
    if (d.kind !== 'onsenstreet') continue;
    const last = out[out.length - 1];
    if (last && d.from - last.to < 400) last.to = d.to;
    else out.push({ from: d.from, to: d.to });
  }
  return out;
}

export function streamTurnBack(f: { districts: District_[] }, pos: number): boolean {
  for (const d of f.districts) if (d.kind === 'onsenstreet' && pos >= d.from + 90 && pos < d.to - 260) return true;
  return false;
}

// ------------------------------------------------------------------ along the road: whole runs

/** 2: the creek can run beside sample i; 1: only as a short bridged gap; 0: not at all. */
function okAt(h: StreamHost, i: number): 0 | 1 | 2 {
  const c = cacheOf(h.road);
  const got = c.ok.get(i);
  if (got !== undefined) return got;
  const n = h.road.xs.length;
  // (Past what is laid of an endless road: not known yet, so not kept.)
  if (i > n - 30) return 0;
  const v = okCalc(h, i);
  c.ok.set(i, v);
  return v;
}

function okCalc(h: StreamHost, i: number): 0 | 1 | 2 {
  const road = h.road;
  if (i < 30) return 0;
  const p = streamPlanAt(h, i);
  if (!p || nearLegs(p, i)) return 0;
  if (i < p.from + 6 || i > p.to - 6) return 0;
  const e = road.halfAt(i);
  const y0 = road.ys[i];
  let soft = false;
  // The whole cross-section clear of any other leg of the road and of water, and near the road's level.
  for (const off of [0.8, S_WALK, S_OFF, S_OFF + S_HALF, S_OFF + S_EDGE + S_FAR]) {
    const q = sideAt(road, i, p.side, e + off);
    if (road.distanceToRoad(q.x, q.z) < e + off - 0.9) return 0;
    const g = road.heightAt(q.x, q.z);
    if (road.waterLevel !== null && g < road.waterLevel + 0.6) return 0;
    if (g > y0 + 1.4 || g < y0 - 1.6) soft = true;
  }
  if (h.density(i) < 0.6) soft = true;
  // A tight bend toward the creek would fold it on itself.
  if (Math.abs(turn(road, i, 6)) > 0.9) soft = true;
  return soft ? 1 : 2;
}

/** Part of a run: fit, or in a short gap between fit samples. */
function bridged(h: StreamHost, i: number): boolean {
  const v = okAt(h, i);
  if (v !== 1) return v === 2;
  let l = i - 2;
  while (l >= i - GAP && okAt(h, l) === 1) l -= 2;
  if (okAt(h, l) !== 2) return false;
  let r = i + 2;
  while (r <= l + GAP + 2 && okAt(h, r) === 1) r += 2;
  return okAt(h, r) === 2 && r - l <= GAP + 2;
}

/** The longest part of a run clear of plots that stand already (first and last point), or null: all of it. */
function freePart(h: StreamHost, run: CreekRun): [number, number] | null {
  let best: [number, number] = [0, 0];
  let from = 0;
  let any = false;
  const n = run.pts.length;
  for (let k = 0; k <= n; k++) {
    const p = run.pts[k];
    if (p && ![-1, 0, 1].some((q) => h.taken!(p.x + run.nx[k] * q * S_HALF, p.z + run.nz[k] * q * S_HALF, 0.5))) continue;
    if (p) any = true;
    if (k - 1 - from > best[1] - best[0]) best = [from, k - 1];
    from = k + 1;
  }
  // (Its ends reach a little further than its points.)
  return any ? [best[0] ? Math.min(best[0] + 2, best[1]) : 0, best[1] < n - 1 ? Math.max(best[1] - 2, best[0]) : best[1]] : null;
}

/** The along run at road sample i (even samples), or null. */
export function alongRunAt(h: StreamHost, i: number): CreekRun | null {
  i = Math.round(i / 2) * 2;
  const c = cacheOf(h.road);
  const got = c.runs.get(i);
  if (got !== undefined) return got;
  const w = Math.floor(i / SPLIT);
  const lo = Math.ceil((w * SPLIT + MARGIN) / 2) * 2;
  const hi = Math.floor(((w + 1) * SPLIT - MARGIN) / 2) * 2;
  if (i < lo || i > hi || !bridged(h, i)) return null;
  let s = i;
  while (s - 2 >= lo - MIN_RUN - 2 && bridged(h, s - 2)) s -= 2;
  let e = i;
  while (e + 2 <= hi + MIN_RUN + 2 && bridged(h, e + 2)) e += 2;
  let a = Math.max(s, lo);
  let b = Math.min(e, hi);
  let run: CreekRun | null = null;
  if (e - s >= MIN_RUN && b - a >= 30) {
    run = alongRun(h, a, b, [a === lo && s < lo, b === hi && e > hi]);
    const free = h.taken ? freePart(h, run) : null;
    if (free) {
      const [f, l] = free;
      const [a0, b0] = [a, b];
      a = Math.ceil(run.pts[f].i / 2) * 2;
      b = Math.floor(run.pts[l].i / 2) * 2;
      run = b - a >= 30 ? alongRun(h, a, b, [a === a0 && a === lo && s < lo, b === b0 && b === hi && e > hi]) : null;
    }
    if (run) addRun(c, run);
  }
  for (let k = Math.min(s, a); k <= Math.max(e, b); k += 2) if (k >= lo && k <= hi) c.runs.set(k, run && k >= a && k <= b ? run : null);
  return run;
}

function alongRun(h: StreamHost, a: number, b: number, cut: [boolean, boolean]): CreekRun {
  const road = h.road;
  const p = streamPlanAt(h, a)!;
  const raw: StreamPt[] = [];
  for (let k = a; k <= b; k += 2) {
    const q = sideAt(road, k, p.side, road.halfAt(k) + S_OFF);
    raw.push({ x: q.x, z: q.z, y: road.ys[k] + S_FLOOR_UP, i: k, under: false, room: S_OFF });
  }
  const pts = smoothY(raw, 3);
  // Upstream (the higher end) a spring, downstream a culvert under a crossing; at a 250 m mark both culverts.
  const upFirst = pts[0].y >= pts[pts.length - 1].y;
  const ends: [EndKind, EndKind] = [cut[0] || !upFirst ? 'culvert' : 'source', cut[1] || upFirst ? 'culvert' : 'source'];
  // Outside of a fast bend the road side's kerb is low: the car can go in there.
  const soft = pts.map((q) => {
    const t = turn(road, q.i, 12);
    return Math.sign(t) === p.side && Math.abs(t) > 0.3 && Math.abs(t) < 1.0;
  });
  cleanSoft(soft);
  return finish({ id: 0, pts, side: p.side, ends, soft, nx: [], nz: [] });
}

/** Soft stretches 10-30 m long, clear of the ends. */
function cleanSoft(soft: boolean[]): void {
  let k = 0;
  while (k < soft.length) {
    if (!soft[k]) {
      k++;
      continue;
    }
    let e = k;
    while (e + 1 < soft.length && soft[e + 1]) e++;
    const len = (e - k) * 2;
    const keep = len >= 10 && k > 4 && e < soft.length - 5;
    for (let j = k; j <= e; j++) soft[j] = keep && j - k < 15;
    k = e + 1;
  }
}

function smoothY(pts: StreamPt[], r: number): StreamPt[] {
  return pts.map((q, k) => {
    let sum = 0;
    let n = 0;
    // (As far both ways, so a sloping street's ends keep their own level.)
    const w = Math.min(r, k, pts.length - 1 - k);
    for (let j = k - w; j <= k + w; j++) {
      sum += pts[j].y;
      n++;
    }
    return { ...q, y: sum / n };
  });
}

function finish(run: CreekRun): CreekRun {
  const P = run.pts;
  run.nx = [];
  run.nz = [];
  for (let k = 0; k < P.length; k++) {
    const a = P[Math.max(0, k - 1)];
    const b = P[Math.min(P.length - 1, k + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    run.nx.push(-(b.z - a.z) / l);
    run.nz.push((b.x - a.x) / l);
  }
  return run;
}

// ------------------------------------------------------------------ the hairpin (stages)

/**
 * The best hairpin of the district: the road turns back on itself over ~40 m,
 * the legs then run side by side 17-46 m apart, at about the same level, for
 * 24 m or more. The creek runs down the middle between them and passes
 * under the apex to a spring on the far side.
 */
function hairpin(h: StreamHost, d: District_): StreamPlan['hairpin'] {
  const road = h.road;
  const n = road.xs.length;
  let best: StreamPlan['hairpin'] = null;
  let bestLen = 0;
  let run: { i: number; t: number } | null = null;
  const tryApex = (i: number) => {
    const got = between(h, i);
    if (got && got.len > bestLen) {
      best = got.plan;
      bestLen = got.len;
    }
  };
  for (let i = Math.max(d.from + 30, 40); i < Math.min(d.to - 30, n - 140); i += 2) {
    const t = turn(road, i, 22);
    if (Math.abs(t) >= 2.6) {
      if (!run || Math.abs(t) > Math.abs(run.t)) run = { i, t };
      continue;
    }
    if (run) tryApex(run.i);
    run = null;
  }
  if (run) tryApex(run.i);
  return best;
}

function between(h: StreamHost, apex: number): { plan: NonNullable<StreamPlan['hairpin']>; len: number } | null {
  const road = h.road;
  const n = road.xs.length;
  const mids: StreamPt[] = [];
  let started = false;
  let lastJ = apex;
  let aEnd = apex;
  let bEnd = apex;
  for (let k = 4; k <= 110; k += 2) {
    const a = apex - k;
    if (a < 30) break;
    // The nearest sample on the other leg (searched forward from the last one).
    let j = -1;
    let dj = Infinity;
    for (let q = lastJ; q < Math.min(n - 30, apex + 160); q++) {
      const dd = (road.xs[q] - road.xs[a]) ** 2 + (road.zs[q] - road.zs[a]) ** 2;
      if (dd < dj) {
        dj = dd;
        j = q;
      }
    }
    if (j < 0) break;
    const gap = Math.sqrt(dj);
    const ok = gap >= 17 && gap <= 46 && Math.abs(road.ys[a] - road.ys[j]) < 2.4 && h.density(a) >= 0.55 && h.density(j) >= 0.55;
    if (!ok) {
      if (started) break;
      if (k > 40) return null;
      continue;
    }
    lastJ = j;
    const mx = (road.xs[a] + road.xs[j]) / 2;
    const mz = (road.zs[a] + road.zs[j]) / 2;
    // Nothing else of the road (a third leg) in between; walks of a metre at least on both banks.
    const room = gap / 2 - (road.halfAt(a) + road.halfAt(j)) / 2;
    if (road.distanceToRoad(mx, mz) < gap / 2 - 1.5 || room < S_EDGE + 1.1) {
      if (started) break;
      continue;
    }
    const y = Math.max(road.ys[a], road.ys[j]) + S_FLOOR_UP;
    const g = road.heightAt(mx, mz);
    if (g > y + 1.6 || g < y - 2.5 || (road.waterLevel !== null && g < road.waterLevel + 0.6)) {
      if (started) break;
      continue;
    }
    started = true;
    // (A walk on each bank, no wider than beside a street: past it a bank down or up to the road.)
    mids.push({ x: mx, z: mz, y, i: a, under: false, room: Math.min(room, S_EDGE + S_FAR) });
    aEnd = a;
    bEnd = j;
  }
  if (mids.length < 12) return null;
  // From the first midpoint toward the apex, under the road, and up to the spring beyond it.
  const m0 = mids[0];
  const ax = road.xs[apex];
  const az = road.zs[apex];
  const L0 = Math.hypot(ax - m0.x, az - m0.z) || 1;
  const ux = (ax - m0.x) / L0;
  const uz = (az - m0.z) / L0;
  const head: StreamPt[] = [];
  const ya = road.ys[apex] + S_FLOOR_UP;
  let past = 0;
  for (let s = 2; s < L0 + 44; s += 2) {
    const x = m0.x + ux * s;
    const z = m0.z + uz * s;
    const ni = road.nearestIndex(x, z);
    const dr = road.distanceToRoad(x, z) - road.halfAt(ni < 0 ? apex : ni);
    // Under the road and its parapets: the sunken part and its kerbs clear of the road's edge by 0.7 m.
    const under = dr < S_EDGE + 0.7;
    if (s > L0 && !under) {
      past += 2;
      const g = road.heightAt(x, z);
      if (Math.abs(g - ya) > 1.8 || (road.waterLevel !== null && g < road.waterLevel + 0.6) || past > 26) break;
      // Only the apex's own stretch of road may be near.
      if (ni >= 0 && Math.abs(ni - apex) > 30) break;
    }
    head.push({ x, z, y: s < L0 * 0.5 ? m0.y : ya, i: apex, under, room: Math.max(S_EDGE + 1.1, Math.min(4, dr)) });
  }
  // The spring needs room beyond the road (its cap and rocks); else the creek comes out from under the road.
  while (head.length && !head[head.length - 1].under && past < S_CAP + 10) {
    head.pop();
    past -= 2;
  }
  const pts = head.reverse().concat(mids);
  return { plan: { apex, pts, legs: [[aEnd, apex], [apex, bEnd]] }, len: mids.length * 2 };
}

/** The hairpin's runs: the one beyond the road (spring to road), the one between the legs (road to culvert). */
function hairpinRuns(h: StreamHost, pts: StreamPt[]): CreekRun[] {
  const out: CreekRun[] = [];
  let k = 0;
  while (k < pts.length) {
    if (pts[k].under) {
      k++;
      continue;
    }
    let e = k;
    while (e + 1 < pts.length && !pts[e + 1].under) e++;
    const part = pts.slice(k, e + 1);
    if (part.length >= 4) {
      const first: EndKind = k === 0 ? 'source' : 'road';
      const last: EndKind = e === pts.length - 1 ? 'culvert' : 'road';
      out.push(finish({ id: 0, pts: smoothY(part, 3), side: 0, ends: [first, last], soft: part.map(() => false), nx: [], nz: [] }));
    }
    k = e + 1;
  }
  void h;
  return out;
}

// ------------------------------------------------------------------ the runs by place

const CELL = 8;
/** How far from a segment its queries reach (the far walk, the caps). */
const REACH = S_EDGE + S_FAR + S_CAP + 3.5;
export const FLOOR_WIDE = 3;
const cellKey = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

function addRun(c: Cache, run: CreekRun): void {
  run.id = c.nextId++;
  c.all.push(run);
  const P = run.pts;
  for (let k = 0; k + 1 < P.length; k++) {
    const a = P[k];
    const b = P[k + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.05) continue;
    const seg: Seg = { run, k, ax: a.x, az: a.z, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len, len, ya: a.y, yb: b.y, first: k === 0, last: k + 2 === P.length };
    const i0 = Math.floor((Math.min(a.x, b.x) - REACH) / CELL);
    const i1 = Math.floor((Math.max(a.x, b.x) + REACH) / CELL);
    const j0 = Math.floor((Math.min(a.z, b.z) - REACH) / CELL);
    const j1 = Math.floor((Math.max(a.z, b.z) + REACH) / CELL);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const key = cellKey(i, j);
        let l = c.cells.get(key);
        if (!l) c.cells.set(key, (l = []));
        l.push(seg);
      }
  }
}

/** Plans every run over road samples [from, to): a stage's whole road, an endless road's stretch, before anything
 *  is laid there. Nothing else plans: every query below only reads, so no creek opens without its ground. */
export function planCreeks(h: StreamHost, from: number, to: number): CreekRun[] {
  const c = cacheOf(h.road);
  for (let i = Math.max(0, Math.ceil(from / 2) * 2); i < to; i += 2) {
    if (!streamPlanAt(h, i)) continue;
    alongRunAt(h, i);
  }
  return c.all;
}

/** The runs planned so far. */
export function creekRuns(h: StreamHost): CreekRun[] {
  return cacheOf(h.road).all;
}

/** How far a run's walks reach across at point k: [to the left (+n), to the right], out to the road's edge or the far walk's back. */
export function creekReach(run: CreekRun, k: number): [number, number] {
  if (run.side === 0) {
    const r = Math.max(S_EDGE, run.pts[k].room);
    return [r, r];
  }
  // (n points to the road's left; the creek is on side `side` of the road, so the road lies at -side.)
  return run.side > 0 ? [S_EDGE + S_FAR, S_OFF] : [S_OFF, S_EDGE + S_FAR];
}

/** Each segment near (x, z): its run, index, distance along it (t, from its first point) and across (lat, + to the left). */
function near(c: Cache, x: number, z: number, fn: (s: Seg, t: number, lat: number) => void): void {
  const l = c.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!l) return;
  for (const s of l) {
    const dx = x - s.ax;
    const dz = z - s.az;
    fn(s, dx * s.ux + dz * s.uz, -dx * s.uz + dz * s.ux);
  }
}

/** The bed's profile across, below the walks' level (0 at the kerbs' inner faces, -S_BED in the water). */
export function creekProfile(lat: number): number {
  const a = Math.abs(lat);
  if (a >= S_HALF) return 0;
  if (a <= S_WATER / 2) return -S_BED;
  return -S_BED * (1 - (a - S_WATER / 2) / S_BANK);
}

/** Height of the sunken bed and banks at (x, z), or NaN off them (the car: stage `heightAt`). */
export function creekHeightAt(h: StreamHost, x: number, z: number): number {
  const c = cacheOf(h.road);
  if (!c.all.length) return NaN;
  let best = NaN;
  near(c, x, z, (s, t, lat) => {
    if (Math.abs(lat) >= S_HALF) return;
    if (t < (s.first ? 0 : -0.3) || t > s.len + (s.last ? 0 : 0.3)) return;
    const y = s.ya + (s.yb - s.ya) * Math.min(1, Math.max(0, t / s.len)) + creekProfile(lat);
    if (!(y >= best)) best = y;
  });
  return best;
}

/** The water at (x, z): its surface and depth over the bed, or null. */
export function creekWater(h: StreamHost, x: number, z: number): { y: number; depth: number } | null {
  const y = creekHeightAt(h, x, z);
  if (Number.isNaN(y)) return null;
  const c = cacheOf(h.road);
  let surf = NaN;
  near(c, x, z, (s, t, lat) => {
    if (Math.abs(lat) >= S_HALF || t < -0.3 || t > s.len + 0.3) return;
    surf = s.ya + (s.yb - s.ya) * Math.min(1, Math.max(0, t / s.len)) - S_DROP;
  });
  return y < surf ? { y: surf, depth: surf - y } : null;
}

/** Is (x, z) on a creek's ground: the sunken part, its kerbs, walks and caps, grown by `margin`? (`not`: but for this run.) */
export function creekCovers(h: StreamHost, x: number, z: number, margin = 0, not?: CreekRun): boolean {
  const c = cacheOf(h.road);
  if (!c.all.length) return false;
  let hit = false;
  near(c, x, z, (s, t, lat) => {
    if (hit || s.run === not) return;
    const lo = s.first ? -S_CAP - margin : -0.3;
    const hi = s.last ? s.len + S_CAP + margin : s.len + 0.3;
    if (t < lo || t > hi) return;
    // (The caps are as wide as the walks.)
    const [left, right] = creekReach(s.run, s.k);
    if (lat > -right - margin && lat < left + margin) hit = true;
  });
  return hit;
}

/** The level of a creek's walks and caps at (x, z) (NaN off them). */
export function creekWalkY(h: StreamHost, x: number, z: number): number {
  const c = cacheOf(h.road);
  let y = NaN;
  if (!c.all.length) return y;
  near(c, x, z, (s, t, lat) => {
    const far = S_CAP;
    if (t < (s.first ? -far : -0.3) || t > s.len + (s.last ? far : 0.3)) return;
    const [left, right] = creekReach(s.run, s.k);
    if (Math.abs(lat) < S_HALF && t >= 0 && t <= s.len) return;
    if (lat < -right || lat > left) return;
    const v = s.ya + ((s.yb - s.ya) * t) / s.len;
    if (!(v >= y)) y = v;
  });
  return y;
}

type P3 = [number, number, number];

/** How far out the walk on side `s` (1: left) reaches from the centre line at point k. */
export function walkOut(run: CreekRun, k: number, s: number): number {
  const r = creekReach(run, k)[s > 0 ? 0 : 1];
  return run.side === 0 ? r + 0.3 : s === -Math.sign(run.side) ? r + 0.05 : r;
}

/** The pieces the walk on side `s` is paved with from point k to k + 1, from the kerb out, on the ground. */
export function walkPieces(road: StreamHost['road'], run: CreekRun, k: number, s: 1 | -1, each: (a: P3, b: P3, c: P3, d: P3) => void): void {
  const fa = walkOut(run, k, s);
  const fb = walkOut(run, k + 1, s);
  const P = (m: number, lat: number): P3 => {
    const x = run.pts[m].x + run.nx[m] * lat;
    const z = run.pts[m].z + run.nz[m] * lat;
    return [x, road.heightAt(x, z) + 0.07, z];
  };
  // (In pieces of a metre and a half at most: the ground under a wide one falls to the road.)
  const n = Math.max(run.side !== 0 && s === Math.sign(run.side) ? 2 : 1, Math.ceil((Math.max(fa, fb) - S_EDGE) / 1.5));
  const at = (m: number, f: number, c: number) => P(m, s * (S_EDGE + ((f - S_EDGE) * c) / n));
  for (let c = 0; c < n; c++) each(at(k, fa, c + 1), at(k + 1, fb, c + 1), at(k + 1, fb, c), at(k, fa, c));
}

/** The rows of the paved cap beyond a run's end (m out from its face).
 *  (S7: it went on three metres over the open ground, which came through it: a ragged end. The ground itself is drawn fine now.) */
export const CAP_ROWS = [0, 0.4, 1.4, 2.7, S_CAP];

/** A point of that cap: `lat` across the flow, `along` out from the face (nipponStreet.ts draws it from these). */
export function capPoint(road: StreamHost['road'], run: CreekRun, k: number, dir: -1 | 1, lat: number, along: number, up = 0): [number, number, number] {
  const q = run.pts[k];
  const x = q.x + run.nx[k] * lat + run.nz[k] * along * dir;
  const z = q.z + run.nz[k] * lat - run.nx[k] * along * dir;
  const near = road.nearestIndex(x, z);
  const onRoad = near >= 0 && road.distanceToRoad(x, z) < road.halfAt(near) + (run.ends[dir < 0 ? 0 : 1] === 'road' ? 1.0 : -0.1);
  return [x, road.heightAt(x, z) + (onRoad ? -0.06 : along > S_CAP ? 0.11 : 0.07) + up, z];
}

/** The pieces a run's end is paved with. */
export function capPieces(road: StreamHost['road'], run: CreekRun, k: number, dir: -1 | 1, each: (a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number], row: number) => void): void {
  const [left, right] = creekReach(run, k);
  const nCol = Math.max(3, Math.ceil((left + right) / 1.3));
  for (let j = 0; j + 1 < CAP_ROWS.length; j++) {
    if (CAP_ROWS[j] >= S_CAP && run.ends[dir < 0 ? 0 : 1] === 'road') continue;
    for (let c = 0; c < nCol; c++) {
      const l0 = -right + ((left + right) * c) / nCol;
      const l1 = -right + ((left + right) * (c + 1)) / nCol;
      const P = (l: number, a: number) => capPoint(road, run, k, dir, l, a);
      each(P(l0, CAP_ROWS[j]), P(l1, CAP_ROWS[j]), P(l1, CAP_ROWS[j + 1]), P(l0, CAP_ROWS[j + 1]), j);
    }
  }
}

/** Is (x, z) in the creek's channel itself (kerb to kerb, end faces to end faces), grown by `margin`? */
export function inChannel(h: StreamHost, x: number, z: number, margin = 0): boolean {
  const c = cacheOf(h.road);
  if (!c.all.length) return false;
  let hit = false;
  near(c, x, z, (s, t, lat) => {
    if (hit || Math.abs(lat) >= S_EDGE + margin) return;
    if (t < (s.first ? -margin : -0.3) || t > s.len + (s.last ? margin : 0.3)) return;
    hit = true;
  });
  return hit;
}

/** Same as `creekCovers` (fabric.ts `blocked`: no plot, street or lane on it). */
export function streamBlocks(h: StreamHost, x: number, z: number): boolean {
  return creekCovers(h, x, z, 0.3);
}

/** Extra setback for a plot facing sample i on `side` (fabric.ts). */
export function streamSetback(h: StreamHost, i: number, side: number): number {
  const p = streamPlanAt(h, i);
  if (!p || p.side !== side) return 0;
  // Where the along creek runs, or within reach of it, the plots stand behind its far walk.
  // (Runs stay 16 m clear of the 250 m marks: never the next stretch's, not planned yet.)
  const w = Math.floor(i / SPLIT);
  for (const k of [0, -6, 6, -12, 12]) if (Math.floor((i + k) / SPLIT) === w && alongRunAt(h, i + k)) return S_SETBACK - S_CLOSE;
  return 0;
}

/**
 * Plots behind a creek: how far back from the road's edge their forecourt starts (the far walk's
 * back edge), at a point in front of such a plot; 0 elsewhere (townKit.ts `setbackAt`).
 */
export function creekFront(h: StreamHost, x: number, z: number): number {
  const c = cacheOf(h.road);
  if (!c.all.length) return 0;
  let out = 0;
  near(c, x, z, (s, t, lat) => {
    const run = s.run;
    if (out || run.side === 0 || t < -S_CAP || t > s.len + S_CAP) return;
    const away = run.side > 0 ? lat : -lat;
    if (away > S_EDGE + S_FAR - 1.5 && away < S_EDGE + S_FAR + 8) out = S_SETBACK;
  });
  return out;
}

/**
 * The creek's ground as boxes for the fabric's index (`FabricIndex.keep`): scenery, roadside things and
 * the set pieces' props test `covers` and keep off it. Box: centre, rot (local z along the flow), hw across, hd along.
 */
export function creekKeeps(h: StreamHost, runs: CreekRun[] = cacheOf(h.road).all): { x: number; z: number; rot: number; hw: number; hd: number }[] {
  const out: { x: number; z: number; rot: number; hw: number; hd: number }[] = [];
  for (const run of runs) {
    const P = run.pts;
    for (let k = 0; k + 1 < P.length; k += 3) {
      const e = Math.min(P.length - 1, k + 3);
      const a = P[k];
      const b = P[e];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.1) continue;
      const ux = (b.x - a.x) / len;
      const uz = (b.z - a.z) / len;
      const [l0, r0] = creekReach(run, k);
      const left = l0 - 0.3;
      const right = r0 - 0.3;
      const c = (left - right) / 2;
      out.push({ x: (a.x + b.x) / 2 - uz * c, z: (a.z + b.z) / 2 + ux * c, rot: Math.atan2(ux, uz), hw: (left + right) / 2, hd: len / 2 + 0.3 });
    }
    // The caps beyond both ends.
    for (const [k, dir] of [[0, -1], [P.length - 1, 1]] as const) {
      const q = P[k];
      const ux = run.nz[k];
      const uz = -run.nx[k];
      const [left, right] = creekReach(run, k);
      const c = (left - right) / 2;
      out.push({ x: q.x + ux * dir * (S_CAP / 2) + run.nx[k] * c, z: q.z + uz * dir * (S_CAP / 2) + run.nz[k] * c, rot: Math.atan2(ux, uz), hw: (left + right) / 2 - 0.3, hd: S_CAP / 2 + 0.3 });
    }
  }
  return out;
}

// ------------------------------------------------------------------ footbridges

export const h32 = (n: number): number => {
  let x = Math.imul(n ^ 0x5bd1e995, 0x9e3779b1);
  x ^= x >>> 15;
  x = Math.imul(x, 0x85ebca6b);
  return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
};

/** A footbridge's half length: from the centre line to where its deck lands on the walk. */
export const S_BRIDGE = S_EDGE + 0.6;

/** Points of the run with a footbridge: 32 m apart at least, clear of the ends and of the kerb that gives. */
export function creekBridges(run: CreekRun): Set<number> {
  const out = new Set<number>();
  const P = run.pts;
  let last = -1e9;
  for (let k = 6; k < P.length - 7; k++) {
    if (k - last < 16 || [-2, -1, 0, 1, 2].some((d) => run.soft[k + d])) continue;
    if (h32(P[k].i * 7 + k) < 0.11) {
      out.add(k);
      last = k;
    }
  }
  return out;
}

/** Kind (0 arched wood, 1 flat timber, 2 stone arch) and deck of the footbridge at point k: `yAt(u)`, u across. */
export function bridgeDeck(run: CreekRun, k: number, ground: (x: number, z: number) => number): { kind: number; ends: [number, number]; yAt: (u: number) => number } {
  const q = run.pts[k];
  const kind = Math.floor(h32(q.i * 19 + k) * 3);
  // (The ground falls a little toward the road's edge: the deck lands at the walk's level, on its landing stone.)
  const G = (u: number) => Math.max(q.y - 0.02, ground(q.x + run.nx[k] * u, q.z + run.nz[k] * u));
  const ends: [number, number] = [G(-S_BRIDGE), G(S_BRIDGE)];
  const rise = kind === 0 ? 0.6 : kind === 2 ? 0.55 : 0;
  const lift = kind === 1 ? 0.26 : 0.05;
  return {
    kind,
    ends,
    yAt: (u) => {
      const t = (u + S_BRIDGE) / (2 * S_BRIDGE);
      return ends[0] + (ends[1] - ends[0]) * t + lift + rise * Math.sin(Math.PI * t);
    },
  };
}

/** Floors (townGround.ts) that set the ground of the creek's walks, caps and sunken part to the walks' level,
 *  and `grow` m round them: laid once tight (it wins over the forecourts) and once wide (`FLOOR_WIDE`: the grid
 *  points round it, so the walks' and caps' edges lie level; the town's own floors win over that). */
export function streamFloors(h: StreamHost, from: number, to: number, grow = 0.5): Floor[] {
  const c = cacheOf(h.road);
  const out: Floor[] = [];
  for (const run of c.all) {
    const P = run.pts;
    if (!P.some((q) => q.i >= from && q.i < to)) continue;
    for (let s = 0; s < P.length - 1; s += 10) {
      const part = P.slice(s, Math.min(P.length, s + 11));
      const box = boxAround(part, S_EDGE + S_FAR + S_CAP + grow + 1);
      out.push({
        ...box,
        at(x: number, z: number): number {
          let y = NaN;
          near(c, x, z, (sg, t, lat) => {
            if (sg.run !== run || sg.k < s - 1 || sg.k > s + 10 || !Number.isNaN(y)) return;
            const lo = sg.first ? -S_CAP - grow : -0.3;
            const hi = sg.last ? sg.len + S_CAP + grow : sg.len + 0.3;
            if (t < lo || t > hi) return;
            const [left, right] = creekReach(run, sg.k);
            if (lat <= -right - grow || lat >= left + grow) return;
            // Never into the road (the road keeps its own ground).
            const ni = h.road.nearestIndex(x, z);
            if (ni >= 0 && h.road.distanceToRoad(x, z) < h.road.halfAt(ni) + 0.6) return;
            // (The caps go on at the street's grade.)
            y = sg.ya + ((sg.yb - sg.ya) * t) / sg.len;
          });
          return y;
        },
      });
    }
  }
  return out;
}

interface Paved {
  creekHost: StreamHost | null;
  pavedAt?: (i: number) => boolean;
  nearestIndex(x: number, z: number): number;
  distanceToRoad(x: number, z: number): number;
  halfAt(i: number): number;
  fabricIndex: { covers(x: number, z: number, margin?: number): boolean };
}
/** On the creek, its walks or the pavement beside a stone street: nothing grows and no marker post stands here. */
export function noGrowth(st: Paved, x: number, z: number): boolean {
  if (st.creekHost && creekCovers(st.creekHost, x, z, 0.3)) return true;
  if (!st.pavedAt) return false;
  const i = st.nearestIndex(x, z);
  // (And the flared mouths of its side streets.)
  return i >= 0 && st.pavedAt(i) && (st.distanceToRoad(x, z) < st.halfAt(i) + 2.2 || st.fabricIndex.covers(x, z, 2.5));
}

/** Does this piece of the road's verge (two cross-sections of it) lie along a creek? Its walk is drawn there instead. */
export function alongCreek(st: Paved, a: { x: number; z: number }[], b: { x: number; z: number }[]): boolean {
  // (Nor along any stone street: the pavement, the forecourts and the walks meet the road there. A band of
  // grass over them showed through: it is drawn in front of the ground it lies on.)
  if (st.pavedAt) {
    const on = (v: { x: number; z: number }) => {
      const i = st.nearestIndex(v.x, v.z);
      return i >= 0 && st.pavedAt!(i);
    };
    if (on(a[1]) && on(b[1])) return true;
  }
  const h = st.creekHost;
  // (As far as the paving beyond the caps goes.)
  return !!h && a.some((v) => creekCovers(h, v.x, v.z, S_CAP_VERGE)) && b.some((v) => creekCovers(h, v.x, v.z, S_CAP_VERGE));
}

/** Is anything of a creek near (x, z) (cheap test before `creekHeightAt`)? */
export function creekNear(h: StreamHost, x: number, z: number): boolean {
  const c = cacheOf(h.road);
  return !!c.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)))?.length;
}

function boxAround(pts: { x: number; z: number }[], pad: number): Pick<Floor, 'x0' | 'z0' | 'x1' | 'z1'> {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    z0 = Math.min(z0, p.z);
    x1 = Math.max(x1, p.x);
    z1 = Math.max(z1, p.z);
  }
  return { x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad };
}

const OLD = new Set(['oldtown', 'matsuri', 'onsenstreet']);

// ------------------------------------------------------------------ the stone street

const paveCache = new WeakMap<object, { raw: Map<number, boolean>; br: Map<number, boolean>; on: Map<number, boolean> }>();

/**
 * Is road sample i in a run of stone paving? The old quarters' road, in whole runs: gaps under 30 m
 * paved over, runs under 40 m left tarmac (both kinds of road work it out the same from what they know).
 */
export function pavedAt(sh: Pick<StreamHost, 'road' | 'districtAt' | 'density'>, i: number): boolean {
  i = Math.round(i / 2) * 2;
  let c = paveCache.get(sh.road);
  if (!c) paveCache.set(sh.road, (c = { raw: new Map(), br: new Map(), on: new Map() }));
  const C = c;
  const raw = (k: number): boolean => {
    let v = C.raw.get(k);
    if (v === undefined) {
      const d = sh.districtAt(k);
      C.raw.set(k, (v = !!d && OLD.has(d.kind) && sh.density(k) >= 0.58));
    }
    return v;
  };
  const br = (k: number): boolean => {
    let v = C.br.get(k);
    if (v !== undefined) return v;
    v = raw(k);
    if (!v) {
      let l = k - 2;
      while (l >= k - 30 && !raw(l)) l -= 2;
      if (raw(l)) {
        let rr = k + 2;
        while (rr <= l + 32 && !raw(rr)) rr += 2;
        v = raw(rr) && rr - l <= 32;
      }
    }
    C.br.set(k, v);
    return v;
  };
  let v = C.on.get(i);
  if (v !== undefined) return v;
  v = false;
  if (br(i)) {
    let s = i;
    while (i - s < 40 && br(s - 2)) s -= 2;
    let e = i;
    while (e - i < 40 && br(e + 2)) e += 2;
    v = e - s >= 40;
  }
  C.on.set(i, v);
  return v;
}

/**
 * For the waves that build on this (houses close to the walks): the creek's cross-section, as above.
 * Plots on the creek's side stand `S_SETBACK` behind the road's edge plus their own setback; a
 * shallow plot (front 6-8 m deep) fits between the far walk and the land behind.
 */
export const CREEK_SECTION = { walk: S_WALK, kerb: S_KERB, bank: S_BANK, water: S_WATER, far: S_FAR, drop: S_DROP, bed: S_BED, setback: S_SETBACK, cap: S_CAP } as const;
