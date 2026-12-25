// Quarries (docs/industry-rework-plan.md, T1): a pit cut into the land in
// benches, or a slope cut away in them. Unlike the other works a quarry has no
// floors of its own: the stage's own ground is shaped, so that what is driven
// on, what is hit and what is seen from the rim are one and the same.
//
//   planPit()    a floor plan (a convex core with the benches round it as rings),
//                then a way over it: down along the benches, across, up again
//   PitField     the ground: benches cut into the land, the way cut into the
//                benches or thrown up on them, ponds, spoil heaps
//   dressPit()   what stands along the way and in the pit
//
// Heights are over the ground where the way comes in.

import { clamp, fbm, lerp, smoothstep, stream } from './noise';
import { sampleWay } from './worksRoute';

type P2 = [number, number];
export type PitStyle = 'open' | 'hillside' | 'small';

/** A quarry in its own works' frame. */
export interface PitPlan {
  style: PitStyle;
  /** Corners of the core (anticlockwise from above), its middle. */
  core: P2[];
  mid: P2;
  /** Outer edges of the benches, from the floor (0) up, and the floor's height. */
  edges: number[];
  y0: number;
  /** From bench to bench: up, and how wide the face is on the map. */
  rise: number;
  face: number;
  /** The bench the way comes in on. */
  rim: number;
  /** The land it is cut into: rises by `up` toward `axis` between shares `u0` and `u1` of its radius. */
  land: { axis: P2; up: number; u0: number; u1: number; r: number };
  /** Way samples [from, to] in it, and their heights. */
  from: number;
  to: number;
  ponds: { x: number; z: number; r: number; y: number }[];
  heaps: { x: number; z: number; r: number; h: number }[];
  /** Belts from the crusher up to the rim: foot and head. */
  belts: { a: [number, number, number]; b: [number, number, number] }[];
  /** How the way goes, in words (variety, logs). */
  moves: string[];
  seed: number;
}

/** Stone: pale limestone, yellow sandstone, red porphyry, grey granite, dark basalt with brown earth over it. */
const STONE: { beds: number[]; flat: number; way: number; water: number }[] = [
  { beds: [0xcfc6b0, 0xb8ab90, 0xd8d0be, 0xa89a80, 0xc6bca4], flat: 0xc8bfa8, way: 0xa89c86, water: 0x4fa8a0 },
  { beds: [0xc89a5c, 0xb07c44, 0xd8b078, 0x9c6a3c, 0xc4a070], flat: 0xc0a074, way: 0xa0825c, water: 0x5a9a8c },
  { beds: [0xa86a54, 0x8c5444, 0xb8806a, 0x744438, 0xa07060], flat: 0xb08a76, way: 0x8e6e5e, water: 0x5c8c88 },
  { beds: [0x9a9a96, 0x84868a, 0xaaa8a0, 0x74767a, 0x94908a], flat: 0xa8a498, way: 0x8a867c, water: 0x3f7f8e },
  { beds: [0x6c6864, 0x5a5856, 0x7c7670, 0x8a6e54, 0x66625e], flat: 0x928a7e, way: 0x746e66, water: 0x3c7476 },
];
/** What a works of this seed is dug into. */
export const pitStone = (seed: number): (typeof STONE)[number] => STONE[Math.floor(stream(seed, 0x57e)() * STONE.length)];

/** Flat ground beside the marked way before a face or a drop begins (m). */
export const SHOULDER = 3.8;
/** Steepest side of a cut, and of what is thrown up (metres up per metre). */
const CUT = 2.1;
const FILL = 1.7;
/** How far a fast car flies off a bench, and runs on straight (m). */
const FLIGHT = 40;
/** The way climbs no steeper than this. */
const STEEP = 0.152;
/** Ground kept to a pit beyond the rim road (m). */
export const RIM = 9;

// ---------------------------------------------------------------- the rings
interface Ring {
  len: number;
  d: P2;
  n: P2;
}

function sidesOf(core: readonly P2[]): Ring[] {
  return core.map((a, i) => {
    const b = core[(i + 1) % core.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d: P2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    return { len, d, n: [d[1], -d[0]] };
  });
}

/** Metres from the core's outline (under 0 inside). */
export function ringAt(core: readonly P2[], x: number, z: number): number {
  let best = Infinity;
  let deep = -Infinity;
  for (let i = 0; i < core.length; i++) {
    const [a, b] = [core[i], core[(i + 1) % core.length]];
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const l2 = ex * ex + ez * ez;
    const [px, pz] = [x - a[0], z - a[1]];
    const t = clamp((px * ex + pz * ez) / l2, 0, 1);
    best = Math.min(best, (px - ex * t) ** 2 + (pz - ez * t) ** 2);
    deep = Math.max(deep, (px * ez - pz * ex) / Math.sqrt(l2));
  }
  return deep <= 0 ? deep : Math.sqrt(best);
}

/** One metre of the way. `lip`: the ground breaks off here, on purpose. */
interface Dot {
  x: number;
  z: number;
  up: number;
  hw: number;
  lip?: boolean;
}

/** Goes along the rings. Round the core lie its sides and corners by turns: `seg` 2i is side i, 2i + 1 the corner after it, `f` how far along that. */
class Walk {
  dots: Dot[] = [];
  /** Calls and jumps, by the dot they belong to. */
  calls: { at: number; before: number; kind: 'ramp' | 'jump' | 'narrows'; text: string; length: number }[] = [];
  moves: string[] = [];
  jumps: number[] = [];
  readonly turn: number[];
  readonly sides: Ring[];
  hw = 4.7;
  /** The land it may not rise far above, if any. */
  over: ((p: P2) => number) | null = null;

  constructor(readonly core: readonly P2[], public seg: number, public f: number, public dir: 1 | -1, public e: number, public y: number) {
    this.sides = sidesOf(core);
    this.turn = this.sides.map((s, i) => {
      const q = this.sides[(i + 1) % core.length];
      return Math.acos(clamp(s.d[0] * q.d[0] + s.d[1] * q.d[1], -1, 1));
    });
  }

  /** The way out from the core at a place. */
  normal(seg = this.seg, f = this.f): P2 {
    const n = this.sides[seg >> 1].n;
    if (!(seg % 2)) return n;
    const a = this.turn[seg >> 1] * f;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    return [n[0] * c - n[1] * s, n[0] * s + n[1] * c];
  }
  at(seg = this.seg, f = this.f, e = this.e): P2 {
    const i = seg >> 1;
    const n = this.normal(seg, f);
    if (seg % 2) {
      const v = this.core[(i + 1) % this.core.length];
      return [v[0] + n[0] * e, v[1] + n[1] * e];
    }
    const s = this.sides[i];
    return [this.core[i][0] + s.d[0] * s.len * f + n[0] * e, this.core[i][1] + s.d[1] * s.len * f + n[1] * e];
  }
  /** The way it heads. */
  get ahead(): P2 {
    const n = this.normal();
    return [-n[1] * this.dir, n[0] * this.dir];
  }
  /** Metres left on this side or corner. */
  room(seg = this.seg, f = this.f, e = this.e): number {
    return (this.dir > 0 ? 1 - f : f) * (seg % 2 ? this.turn[seg >> 1] * e : this.sides[seg >> 1].len);
  }
  next(seg: number): number {
    const n = this.core.length * 2;
    return (seg + this.dir + n) % n;
  }
  /** Takes it back to how it is now. */
  mark(): () => void {
    const { seg, f, dir, e, y, hw } = this;
    const [a, b, c, d] = [this.dots.length, this.calls.length, this.moves.length, this.jumps.length];
    const lip = this.dots[a - 1]?.lip;
    return () => {
      Object.assign(this, { seg, f, dir, e, y, hw });
      this.dots.length = a;
      if (a) this.dots[a - 1].lip = lip;
      this.calls.length = b;
      this.moves.length = c;
      this.jumps.length = d;
    };
  }

  /** Does what was laid from dot `from` on keep off all before it? */
  clear(from: number): boolean {
    const D = this.dots;
    for (let i = from; i < D.length; i += 4) {
      if (this.over && D[i].up > this.over([D[i].x, D[i].z]) + 5) return false;
      for (let j = i - 38, on = 4; j >= 0; j -= on) {
        const d = (D[i].x - D[j].x) ** 2 + (D[i].z - D[j].z) ** 2;
        // (A metre from dot to dot: far off, the next ones are too.)
        on = d > 4900 ? Math.max(4, Math.floor(Math.sqrt(d)) - 60) : 4;
        if (d > 3600) continue;
        if (d < (D[i].hw + D[j].hw + 6.6 + Math.abs(D[i].up - D[j].up) / 2.3) ** 2) return false;
      }
    }
    return true;
  }

  dot(p: P2): void {
    this.dots.push({ x: p[0], z: p[1], up: this.y, hw: this.hw });
  }

  /** On for `len` metres while the ring changes to `e1` and the height to `y1`. */
  go(len: number, e1 = this.e, y1 = this.y): void {
    const [e0, y0] = [this.e, this.y];
    const n = Math.max(1, Math.round(len));
    for (let i = 1; i <= n; i++) {
      [this.e, this.y] = [lerp(e0, e1, i / n), lerp(y0, y1, i / n)];
      let left = len / n;
      for (let q = 0; q < 9 && left > 1e-6; q++) {
        const go = Math.min(left, this.room());
        this.f += (this.dir * go) / (this.seg % 2 ? this.turn[this.seg >> 1] * this.e : this.sides[this.seg >> 1].len);
        left -= go;
        if (left > 1e-6) {
          this.seg = this.next(this.seg);
          this.f = this.dir > 0 ? 0 : 1;
        }
      }
      this.dot(this.at());
    }
  }

  /** Straight from point to point, round their corners with radius `r`, to height `ups` at each. */
  through(pts: P2[], rs: number[], ups: number[] = pts.map(() => this.y)): void {
    const w = sampleWay(pts.map((p, i) => ({ x: p[0], z: p[1], r: rs[i], up: ups[i], hw: this.hw, space: 0 })));
    for (let i = this.dots.length ? 1 : 0; i < w.xs.length; i++) this.dots.push({ x: w.xs[i], z: w.zs[i], up: w.up[i], hw: this.hw });
    this.y = ups[ups.length - 1];
  }

  /**
   * Off the edge on to ring `e1`, come down to height `y1` there after `len` m:
   * in one straight line across, so that a car lands where it flies. `off`: how
   * deep the ground breaks off. False: no room to turn in and out again.
   */
  leap(len: number, e1: number, off: number, y1: number): boolean {
    const n0 = this.dots.length;
    const [p, a, y0] = [this.at(), this.ahead, this.y];
    this.go(len, e1);
    this.dots.length = n0;
    const [q, b] = [this.at(), this.ahead];
    const c: P2 = [p[0] + a[0] * 15, p[1] + a[1] * 15];
    const e: P2 = [q[0] - b[0] * 13, q[1] - b[1] * 13];
    const L = Math.hypot(e[0] - c[0], e[1] - c[1]);
    const u: P2 = [(e[0] - c[0]) / L, (e[1] - c[1]) / L];
    // (Not a kink, nor back out over the edge it came from.)
    if (L < 62 || u[0] * a[0] + u[1] * a[1] < 0.74 || u[0] * b[0] + u[1] * b[1] < 0.66) return false;
    const w = sampleWay([p, c, e, q].map((v, i) => ({ x: v[0], z: v[1], r: i === 1 || i === 2 ? 26 : 9, up: 0, hw: this.hw, space: 0 })));
    const n = w.xs.length - 1;
    // Level to the lip and up a little at it; down from there in a long ramp.
    const lip = Math.round(n - 13 - Math.min(L - 22, 50));
    for (let i = 1; i <= n; i++) {
      const t = smoothstep(lip, n - 8, i);
      const down = (i - lip) / Math.max(1, n - 8 - lip);
      const y = i <= lip ? y0 + 0.55 * smoothstep(lip - 11, lip, i) ** 1.4 : lerp(y0 - off, y1, Math.min(1, down * 0.55 + t * 0.45));
      this.dots.push({ x: w.xs[i], z: w.zs[i], up: y, hw: i > lip - 4 && i < n - 4 ? 6.2 : 5, ...(i === lip || i === lip + 1 ? { lip: true } : {}) });
      if (i === lip) this.jumps.push(this.dots.length - 1), this.calls.push({ at: this.dots.length - 11, before: 18, kind: 'jump', text: 'JUMP TO BENCH BELOW', length: 20 });
    }
    this.y = y1;
    return true;
  }

  /** Turned about on to ring `e1`, `dy` higher at its far end. */
  about(e1: number, dy: number): void {
    const r = Math.abs(e1 - this.e) / 2;
    const a = this.ahead;
    const [p, y0] = [this.at(), this.y];
    this.e = e1;
    const q = this.at();
    const n = Math.round(Math.PI * r);
    for (let i = 1; i <= n; i++) {
      const t = (i / n) * Math.PI;
      this.y = y0 + (dy * i) / n;
      const k = (1 - Math.cos(t)) / 2;
      this.dot([p[0] + (q[0] - p[0]) * k + a[0] * r * Math.sin(t), p[1] + (q[1] - p[1]) * k + a[1] * r * Math.sin(t)]);
    }
    this.dir = -this.dir as 1 | -1;
  }
}

/** The way as it is driven: its line and heights evened out, a sample a metre. */
export interface PitLine {
  xs: number[];
  zs: number[];
  heads: number[];
  hw: number[];
  up: number[];
}

/** Null where it turns tighter than `least` (m) or climbs too steeply. `at`: dots to be found again, moved to their samples. */
function lineOf(dots: readonly Dot[], least: number, at: { at: number }[]): PitLine | null {
  const N = dots.length;
  const even = (get: (d: Dot) => number, half: number, stop: readonly number[]): number[] => dots.map((_, i) => {
    let h = Math.min(half, i, N - 1 - i);
    for (const l of stop) h = Math.min(h, Math.abs(i - l) - 1);
    if (h <= 0) return get(dots[i]);
    let [sum, k] = [0, 0];
    for (let d = -h; d <= h; d++) {
      const w = h + 1 - Math.abs(d);
      sum += get(dots[i + d]) * w;
      k += w;
    }
    return sum / k;
  });
  const lips = dots.flatMap((d, i) => (d.lip ? [i] : []));
  const [X, Z, U, H] = [even((d) => d.x, 7, []), even((d) => d.z, 7, []), even((d) => d.up, 9, lips), even((d) => d.hw, 9, [])];
  const out: PitLine = { xs: [X[0]], zs: [Z[0]], heads: [], hw: [H[0]], up: [U[0]] };
  const where = [0];
  let rest = 1;
  for (let i = 1; i < N; i++) {
    const l = Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]);
    let gone = 0;
    while (l - gone >= rest) {
      gone += rest;
      const t = gone / l;
      out.xs.push(lerp(X[i - 1], X[i], t));
      out.zs.push(lerp(Z[i - 1], Z[i], t));
      out.up.push(Math.abs(U[i] - U[i - 1]) > 1 ? U[i] : lerp(U[i - 1], U[i], t));
      out.hw.push(lerp(H[i - 1], H[i], t));
      rest = 1;
    }
    rest -= l - gone;
    where.push(out.xs.length - 1);
  }
  const n = out.xs.length;
  for (let i = 0; i < n; i++) {
    const [a, b] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
    const h = Math.atan2(out.xs[b] - out.xs[a], out.zs[b] - out.zs[a]);
    const was = out.heads[i - 1] ?? h;
    out.heads.push(was + Math.atan2(Math.sin(h - was), Math.cos(h - was)));
  }
  const jump = (i: number) => lips.some((l) => Math.abs(where[l] - i) < 4);
  for (let i = 1; i < n; i++) if (Math.abs(out.up[i] - out.up[i - 1]) > STEEP && !jump(i)) return null;
  for (let i = 0; i < n; i++) {
    const [a, b] = [Math.max(0, i - 4), Math.min(n - 1, i + 4)];
    if (Math.abs(out.heads[b] - out.heads[a]) > (b - a) / least) return null;
  }
  // Past a lip the car flies straight on: there the way has to be when it comes down.
  for (const l of lips) {
    const i = where[l];
    const h = out.heads[Math.max(0, i - 3)];
    for (let q = i + 12; q < Math.min(n, i + FLIGHT); q += 4) if (Math.abs((out.xs[q] - out.xs[i]) * Math.cos(h) - (out.zs[q] - out.zs[i]) * Math.sin(h)) > 5) return null;
  }
  for (const q of at) q.at = where[Math.min(q.at, N - 1)];
  return out;
}

// ---------------------------------------------------------------- the plan
export interface PitWay {
  plan: PitPlan;
  /** In the plan's own frame. */
  line: PitLine;
  /** Samples they belong to. */
  calls: Walk['calls'];
  jumps: number[];
  /** Heading at both ends. */
  h0: number;
  h1: number;
  len: number;
}

const lerp2 = (a: P2, b: P2, t: number): P2 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];

/** One try at a quarry with about `len` m of way; null where it does not come out. */
export function planPit(seed: number, style: PitStyle, len: number): PitWay | null {
  const r = stream(seed, 0x9a17);
  const n = (a: number, b: number) => a + r() * (b - a);
  const small = style === 'small';
  // How deep: as much as the way has room to climb at about 8 m in 100.
  const deep = small ? n(13, 21) : clamp((len - n(330, 480)) * 0.041, 24, 60);
  const rise = small ? n(5.5, 7.5) : n(6.6, 9.2);
  const count = clamp(Math.round(deep / rise), small ? 2 : 3, 8);
  // (Wide enough for two cells of the terrain: narrower faces turn to saw teeth.)
  const face = rise / 1.75 + 0.4;
  // The core: an uneven round of five to seven corners.
  const corners = (small ? 5 : 4) + Math.floor(r() * 3);
  const [A, B] = small ? [n(11, 40), n(8, 17)] : [n(56, 104), n(15, 30)];
  const spin = r() * 6.28;
  const core: P2[] = [];
  for (let i = 0; i < corners; i++) {
    const a = ((i + (r() - 0.5) * 0.5) / corners) * Math.PI * 2;
    const [u, v] = [Math.cos(a) * A * n(0.86, 1.1), Math.sin(a) * B * n(0.86, 1.1)];
    core.push([u * Math.cos(spin) - v * Math.sin(spin), u * Math.sin(spin) + v * Math.cos(spin)]);
  }
  // (Turned the same way at every corner, and none of the sides a stub.)
  const sides = sidesOf(core);
  for (let i = 0; i < corners; i++) {
    const [p, q] = [sides[i], sides[(i + 1) % corners]];
    if (p.d[0] * q.d[1] - p.d[1] * q.d[0] < 0.12 || p.len < 9) return null;
  }
  const edges = [small ? n(17, 23) : n(20, 30)];
  const wide = small ? n(15, 17) : n(15.6, 19);
  for (let k = 1; k <= count + 9; k++) edges.push(edges[k - 1] + face + wide * n(0.95, 1.12));
  const ring = (k: number) => (k <= 0 ? edges[0] - 9.5 : (edges[k - 1] + face + edges[k]) / 2);
  const hill = style === 'hillside';
  const rim = hill ? 0 : count;
  const y0 = hill ? 0 : -count * rise;
  const level = (k: number) => y0 + k * rise;

  // Where the way comes in; the land rises away from there.
  const side = Math.floor(r() * corners);
  const dir = (r() < 0.5 ? 1 : -1) as 1 | -1;
  const turnIn = n(15, 21);
  const W = new Walk(core, side * 2 + (r() < 0.6 ? 1 : 0), r(), dir, ring(rim), level(rim));
  const inn: P2 = [-W.normal()[0], -W.normal()[1]];
  const R = edges[count] + (A + B) / 2;
  const [sa, ca] = ((a: number) => [Math.sin(a), Math.cos(a)])(hill ? n(1, 1.5) : n(-0.9, 0.9));
  // (A slope lies ahead on the way round.)
  const axis: P2 = [inn[0] * ca + W.ahead[0] * sa, inn[1] * ca + W.ahead[1] * sa];
  const land = hill ? { axis, up: count * rise + n(2, 9), u0: -0.25, u1: 0.5, r: edges[0] + (A + B) / 2 + 42 } : { axis, up: r() < 0.25 ? 0 : small ? n(2, 7) : n(5, 20), u0: -0.35, u1: 0.95, r: R };
  const rawLand = (p: P2) => land.up * smoothstep(land.u0, land.u1, (p[0] * land.axis[0] + p[1] * land.axis[1]) / land.r);
  if (hill) W.over = rawLand;
  // (From outside, round a corner on to the first ring.)
  const [first, on] = [W.at(), W.ahead];
  const bend: P2 = [first[0] - on[0] * turnIn, first[1] - on[1] * turnIn];
  const away = edges[rim] - ring(rim) + n(30, 38);
  const start: P2 = [bend[0] - inn[0] * away, bend[1] - inn[1] * away];
  if (rawLand(start) > (hill ? 2.5 : 1.5)) return null;

  // Along the rim (or into the floor of the slope), then from bench to bench.
  let k = rim;
  let last = '';
  let fast = 0;
  const long = clamp(len / 1500, 0.6, 1.5);
  const step = (up: 1 | -1, to: number): boolean => {
    let undo = W.mark();
    let was = { k, last, fast, from: W.dots.length };
    for (let guard = 0; ; guard++) {
      const fine = W.clear(was.from);
      if (fine && k === to) break;
      if (guard > 34) return false;
      if (fine) {
        undo = W.mark();
        was = { k, last, fast, from: W.dots.length };
      } else {
        // (It ran into what is there: that move another way.)
        undo();
        ({ k, last, fast } = was);
      }
      const left = Math.abs(to - k);
      if (!left) continue;
      const q = r();
      const g = n(0.095, 0.13);
      const halfTurn = k + up >= 0 ? Math.abs(ring(k + up) - W.e) / 2 : 99;
      // (Flat out where the bench runs straight.)
      const straight = !small && fast < 2 && !(W.seg % 2) && W.room() > 88 ? W.room() : 0;
      if (last !== 'run' && last !== '' && (q < (hill ? 0.2 : 0.34) || (straight && r() < 0.8))) {
        const flat = straight > 0;
        const L = flat ? Math.min(straight + n(4, 22), 210) : n(24, 70) * long;
        if (flat) {
          fast++;
          W.calls.push({ at: W.dots.length, before: 6, kind: 'narrows', text: 'BENCH ROAD, FLAT OUT', length: 50 });
        }
        W.hw = flat ? 5.2 : 4.8;
        W.go(L, ring(k));
        W.moves.push(flat ? 'benchRoad' : 'bench');
        last = 'run';
      } else if (up < 0 && last !== 'jump' && k > 0 && q < 0.7 && r() < 0.75) {
        // Off the bench on to the ramp under it.
        W.hw = 5;
        if (!W.leap(n(90, 116), ring(k - 1), n(2.6, 3.6), level(k - 1))) {
          undo();
          ({ k, last, fast } = was);
          continue;
        }
        W.go(16);
        k--;
        W.moves.push('jump');
        last = 'jump';
      } else if (last !== 'about' && last !== '' && r() < (small ? 0.3 : hill ? 0.72 : 0.4) && halfTurn > 8.8 && halfTurn < 13) {
        // Turned about, a bench lower or higher.
        W.about(ring(k + up), up * Math.min(3, rise * 0.4));
        k += up;
        W.hw = 4.7;
        W.go(Math.abs(level(k) - W.y) / g + 14, W.e, level(k));
        W.moves.push('hairpin');
        last = 'about';
      } else {
        const many = left > 1 && r() < 0.4 ? 2 : 1;
        k += up * many;
        W.hw = 4.7;
        if (last === '' || (up < 0 && last === 'run')) W.calls.push({ at: W.dots.length, before: 8, kind: 'ramp', text: up < 0 ? (k > 0 ? 'DOWN TO NEXT BENCH' : 'DOWN TO PIT FLOOR') : 'UP HAUL ROAD', length: 40 });
        W.go((rise * many) / g, ring(k), level(k));
        W.moves.push(many > 1 ? 'haulRoad' : 'ramp');
        last = 'ramp';
      }
    }
    return true;
  };

  /** Metres along the rim to where the way can leave it; 0: nowhere. */
  const wayOut = (): number => {
    let [seg, f] = [W.seg, W.f];
    const least = n(14, small ? 34 : 60);
    for (let gone = 0, q = 0; q < corners * 2 && gone < (small ? 150 : 330); q++) {
      const room = W.room(seg, f);
      for (let d = Math.max(0, least - gone); d < room; d += 4) {
        const g = f + ((W.dir > 0 ? 1 - f : -f) * d) / room;
        const m = W.normal(seg, g);
        if (m[0] * inn[0] + m[1] * inn[1] > -0.1 && Math.abs(rawLand(W.at(seg, g, edges[rim] + 31)) - level(rim)) < (hill ? 2.5 : 3.5)) return gone + d + 0.1;
      }
      gone += room;
      seg = W.next(seg);
      f = W.dir > 0 ? 0 : 1;
    }
    return 0;
  };

  W.hw = 4.6;
  W.through([start, bend, first], [20, turnIn, 60]);
  W.go(n(26, small ? 45 : 95));
  W.moves.push(hill ? 'foot' : 'rim');
  /** Out over the rim: on along it to a side that leads on, over land about as high. */
  let up1: P2 = [0, 0];
  const leave = (): boolean => {
    W.hw = 4.7;
    const turnOut = n(15, 21);
    const from = W.dots.length;
    const spot = wayOut();
    if (!spot) return false;
    W.go(spot);
    const [end, go] = [W.at(), W.ahead];
    up1 = W.normal();
    const corner: P2 = [end[0] + go[0] * turnOut, end[1] + go[1] * turnOut];
    const beyond = edges[rim] - ring(rim) + n(28, 34);
    const stop: P2 = [corner[0] + up1[0] * beyond, corner[1] + up1[1] * beyond];
    const out = rawLand(stop);
    if (Math.abs(out - level(rim)) > 4.5) return false;
    W.through([end, corner, stop], [60, turnOut, 20], [W.y, W.y, clamp(out, level(rim) - 2, level(rim) + 3)]);
    return W.clear(from);
  };
  /** The rest of the way from here on, a few times over. */
  const again = (rest: () => boolean): boolean => {
    const undo = W.mark();
    const was = { k, last, fast };
    for (let q = 0; q < 6; q++) {
      if (rest()) return true;
      undo();
      ({ k, last, fast } = was);
    }
    return false;
  };
  if (hill) {
    // Up on one flank, along the top, down the other.
    const top = clamp(Math.min(count, Math.round(len / n(330, 460))), 2, 6);
    if (!step(1, top)) return null;
    W.hw = 5.2;
    W.calls.push({ at: W.dots.length, before: 6, kind: 'narrows', text: 'TOP BENCH, FLAT OUT', length: 50 });
    W.go(n(50, 130) * long, ring(top));
    W.moves.push('topBench');
    last = 'run';
    if (!again(() => step(-1, 0) && leave())) return null;
  } else {
    if (!step(-1, 0)) return null;
    // Across the floor to where the way up begins: anywhere round the core, either way about, with room to turn at both ends.
    const e1 = ring(0);
    const [p0, a0] = [W.at(), W.ahead];
    W.hw = 6;
    let best: { score: number; seg: number; f: number; dir: 1 | -1; pts: P2[] } | null = null;
    for (let q = 0; q < 26; q++) {
      const [seg, f, d] = [Math.floor(r() * corners * 2), r(), (r() < 0.5 ? 1 : -1) as 1 | -1];
      const reach = n(small ? 6 : 12, small ? 16 : 30);
      const m = W.normal(seg, f);
      const q1 = W.at(seg, f, e1);
      const in0: P2 = [p0[0] + a0[0] * reach, p0[1] + a0[1] * reach];
      const in1: P2 = [q1[0] + m[1] * d * reach, q1[1] - m[0] * d * reach];
      const gap = Math.hypot(in1[0] - in0[0], in1[1] - in0[1]);
      const u: P2 = [(in1[0] - in0[0]) / gap, (in1[1] - in0[1]) / gap];
      const [b0, b1] = [Math.acos(clamp(u[0] * a0[0] + u[1] * a0[1], -1, 1)), Math.acos(clamp(-u[0] * m[1] * d + u[1] * m[0] * d, -1, 1))];
      const [r0, r1] = [b0, b1].map((b) => reach / Math.tan(Math.max(0.1, b) / 2));
      if (Math.min(r0, r1) < (small ? 11 : 15) || gap < 30 || Math.min(r0, 60) * Math.tan(b0 / 2) + Math.min(r1, 60) * Math.tan(b1 / 2) > gap - 4) continue;
      const score = gap + r() * 60 - (Math.max(b0, b1) > 1.9 ? 30 : 0);
      if (!best || score > best.score) best = { score, seg, f, dir: d, pts: [p0, in0, in1, q1] };
    }
    if (!best) return null;
    const [, in0, in1] = best.pts;
    const gap = Math.hypot(in1[0] - in0[0], in1[1] - in0[1]);
    const flat = W.y;
    if (gap > 78 && r() < 0.75) {
      // Over a spoil heap thrown across the floor.
      const h = n(2.4, 3.8);
      const c = n(0.45, 0.55);
      W.calls.push({ at: W.dots.length + Math.round(gap * c - 20), before: 0, kind: 'jump', text: 'CREST, OVER SPOIL HEAP', length: 20 });
      W.through([p0, in0, lerp2(in0, in1, c - 26 / gap), lerp2(in0, in1, c), lerp2(in0, in1, c + 27 / gap), in1, best.pts[3]], [60, 40, 60, 60, 60, 40, 60], [flat, flat, flat, flat + h, flat, flat, flat]);
      W.moves.push('spoilHeap');
    } else W.through(best.pts, [60, 40, 40, 60]);
    [W.seg, W.f, W.dir, W.e] = [best.seg, best.f, best.dir, e1];
    W.moves.push('floor');
    last = 'run';
    if (!again(() => step(1, rim) && leave())) return null;
  }
  const jumps = W.jumps.map((at) => ({ at }));
  const line = lineOf(W.dots, small ? 8.4 : 9, [...W.calls, ...jumps]);
  if (!line) return null;
  if (!apart(line)) return null;
  const plan: PitPlan = { style, core, mid: [0, 0], edges, y0, rise, face, rim, land, from: 0, to: line.xs.length - 1, ponds: [], heaps: [], belts: [], moves: W.moves, seed };
  furnish(plan, line, r);
  return { plan, line, calls: W.calls, jumps: jumps.map((j) => j.at), h0: Math.atan2(inn[0], inn[1]), h1: Math.atan2(up1[0], up1[1]), len: line.xs.length };
}

/** Ponds and spoil heaps on the floor, clear of the way. */
function furnish(p: PitPlan, w: PitLine, r: () => number): void {
  const small = p.style === 'small';
  let [ax, bx, az, bz] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of p.core) [ax, bx, az, bz] = [Math.min(ax, x), Math.max(bx, x), Math.min(az, z), Math.max(bz, z)];
  const e0 = p.edges[0];
  const taken: { x: number; z: number; r: number }[] = [];
  /** Metres free round (x, z). */
  const free = (x: number, z: number): number => {
    let d = e0 - 1 - ringAt(p.core, x, z);
    for (let i = 0; i < w.xs.length; i += 3) d = Math.min(d, Math.hypot(w.xs[i] - x, w.zs[i] - z) - w.hw[i] - SHOULDER);
    for (const t of taken) d = Math.min(d, Math.hypot(t.x - x, t.z - z) - t.r);
    return d;
  };
  const spot = (tries: number): { x: number; z: number; d: number } => {
    let best = { x: 0, z: 0, d: 0 };
    for (let q = 0; q < tries; q++) {
      const [x, z] = [ax - e0 + r() * (bx - ax + 2 * e0), az - e0 + r() * (bz - az + 2 * e0)];
      const d = free(x, z);
      if (d > best.d) best = { x, z, d };
    }
    return best;
  };
  const pond = spot(90);
  if (pond.d > 8 && p.style !== 'hillside' && r() < 0.86) {
    const R = Math.min(pond.d - 1, small ? 13 : 30);
    p.ponds.push({ x: pond.x, z: pond.z, r: R, y: p.y0 - 0.45 });
    taken.push({ x: pond.x, z: pond.z, r: R + 1 });
  }
  for (let q = 0; q < (small ? 2 : 5); q++) {
    const s = spot(24);
    if (s.d < 5.5) continue;
    const R = Math.min(s.d, 8 + r() * 10);
    p.heaps.push({ x: s.x, z: s.z, r: R, h: R * (0.42 + r() * 0.16) });
    taken.push({ x: s.x, z: s.z, r: R + 2 });
  }
}

/** Do the legs of the way lie far enough apart for what lies between them in height? */
function apart(w: PitLine): boolean {
  const grid = new Map<number, number[]>();
  const C = 12;
  const n = w.xs.length;
  for (let i = 0; i < n; i += 3) {
    const [cx, cz] = [Math.floor(w.xs[i] / C), Math.floor(w.zs[i] / C)];
    for (let a = cx - 3; a <= cx + 3; a++)
      for (let b = cz - 3; b <= cz + 3; b++)
        for (const j of grid.get(a * 65536 + b) ?? []) {
          if (i - j < 34) continue;
          const d = Math.hypot(w.xs[i] - w.xs[j], w.zs[i] - w.zs[j]);
          if (d < w.hw[i] + w.hw[j] + 6 + Math.abs(w.up[i] - w.up[j]) / 2.3) return false;
        }
    const q = cx * 65536 + cz;
    const l = grid.get(q);
    if (l) l.push(i);
    else grid.set(q, [i]);
  }
  return true;
}

/** The whole plan moved: its own (0, 0) heading +z to `f`. */
export function movePit(p: PitPlan, f: { x: number; z: number; rot: number }): PitPlan {
  const [c, s] = [Math.cos(f.rot), Math.sin(f.rot)];
  const go = (x: number, z: number): P2 => [f.x + x * c + z * s, f.z - x * s + z * c];
  const turn = (v: P2): P2 => [v[0] * c + v[1] * s, -v[0] * s + v[1] * c];
  const end = (q: [number, number, number]): [number, number, number] => { const [x, z] = go(q[0], q[2]); return [x, q[1], z]; };
  return {
    ...p,
    core: p.core.map(([x, z]) => go(x, z)),
    mid: go(p.mid[0], p.mid[1]),
    land: { ...p.land, axis: turn(p.land.axis) },
    ponds: p.ponds.map((q) => { const [x, z] = go(q.x, q.z); return { ...q, x, z }; }),
    heaps: p.heaps.map((q) => { const [x, z] = go(q.x, q.z); return { ...q, x, z }; }),
    belts: p.belts.map((q) => ({ a: end(q.a), b: end(q.b) })),
  };
}

/** The land a quarry is cut into, over the ground at its way in. */
export function pitLand(p: PitPlan, x: number, z: number): number {
  const l = p.land;
  const u = ((x - p.mid[0]) * l.axis[0] + (z - p.mid[1]) * l.axis[1]) / l.r;
  const k = smoothstep(l.u0, l.u1, u);
  return l.up * k;
}

// ---------------------------------------------------------------- the ground
const CELL = 2.5;
/** How far from the way its shoulders and banks reach (m). */
const NEAR = 24;

export interface PitWayAt {
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
  hw: ArrayLike<number>;
  /** Heights over the way in. */
  up: ArrayLike<number>;
}

/** A quarry's ground on the stage's own grid. Heights over the ground at the way in. */
export class PitField {
  readonly x0: number;
  readonly z0: number;
  readonly nx: number;
  readonly nz: number;
  /** Height, and how much of it is dug or thrown up (0-1). */
  readonly y: Float32Array;
  readonly dug: Float32Array;
  /** How far out the shaped land reaches beyond the outermost edge (m). */
  readonly reach: number;

  /** `rest`: the land as it is (over the way in) where the quarry has no say; `free` 0-1: how much it has beyond its rim. */
  constructor(readonly plan: PitPlan, private readonly way: PitWayAt, private readonly rest: (x: number, z: number) => number = () => 0, private readonly free: (x: number, z: number) => number = () => 1, later = false) {
    const p = plan;
    this.reach = Math.max(70, p.land.up * 2.8);
    let [ax, bx, az, bz] = [Infinity, -Infinity, Infinity, -Infinity];
    const over = p.edges[p.rim] + Math.ceil(Math.max(0, p.land.up - p.rim * p.rise - p.y0) / p.rise) * 21;
    const far = over + 14 + this.reach;
    for (const [x, z] of p.core) [ax, bx, az, bz] = [Math.min(ax, x - far), Math.max(bx, x + far), Math.min(az, z - far), Math.max(bz, z + far)];
    const x0 = (this.x0 = Math.floor(ax / CELL) * CELL);
    const z0 = (this.z0 = Math.floor(az / CELL) * CELL);
    const nx = (this.nx = Math.ceil((bx - x0) / CELL) + 1);
    const nz = (this.nz = Math.ceil((bz - z0) / CELL) + 1);
    const N = nx * nz;
    this.y = new Float32Array(N).fill(NaN);
    this.dug = new Float32Array(N);
    this.far = far;
    this.over = over;
    if (!later) for (const _ of this.dig());
  }

  private readonly far: number;
  private readonly over: number;

  /** The work itself, some rows of cells at a time (with `later` it is left to whoever made this). */
  *dig(): Generator<void, void, void> {
    const { plan: p, way, rest, free, x0, z0, nx, nz, far, over, y: Y, dug: D } = this;
    const N = nx * nz;
    // The stretches of the way nearest each cell, up to three.
    const near = new Int32Array(N * 3).fill(-1);
    const dist = new Float32Array(N * 3).fill(Infinity);
    const seen = new Int32Array(N * 3).fill(-1);
    const reachC = Math.ceil(NEAR / CELL);
    for (let i = p.from; i <= p.to; i++) {
      const [cx, cz] = [Math.round((way.xs[i] - x0) / CELL), Math.round((way.zs[i] - z0) / CELL)];
      for (let b = Math.max(0, cz - reachC); b <= Math.min(nz - 1, cz + reachC); b++)
        for (let a = Math.max(0, cx - reachC); a <= Math.min(nx - 1, cx + reachC); a++) {
          const d = Math.hypot(x0 + a * CELL - way.xs[i], z0 + b * CELL - way.zs[i]);
          if (d > NEAR) continue;
          const c = (b * nx + a) * 3;
          let q = 0;
          while (q < 3 && seen[c + q] >= 0 && i - seen[c + q] > 3) q++;
          if (q === 3) continue;
          seen[c + q] = i;
          if (d < dist[c + q]) (dist[c + q] = d), (near[c + q] = i);
        }
    }
    yield;
    const warp = p.seed % 1000;
    for (let j = 0; j < nz; j++) {
      if (j % 12 === 11) yield;
      for (let i = 0; i < nx; i++) {
        const c = j * nx + i;
        const [x, z] = [x0 + i * CELL, z0 + j * CELL];
        const e = ringAt(p.core, x, z);
        if (e > far) continue;
        // The land it is cut into.
        const w = smoothstep(over + 14 + this.reach, over + 14, e) * lerp(free(x, z), 1, smoothstep(over + 26, over + 8, e));
        let y = pitLand(p, x, z);
        const wild = smoothstep(0.5, 4, y);
        y += (fbm(x / 60, z / 60, warp + 3, 3) * 4.5 + 1) * wild;
        if (w < 1) y = lerp(rest(x, z), y, w);
        const uncut = y;
        // The benches: faces uneven, with a ledge half way up.
        const eb = e + fbm(x / 130, z / 130, warp + 5, 2) * 13 * smoothstep(p.edges[0] - 4, p.edges[0] + 30, e) + fbm(x / 34, z / 34, warp + 7, 2) * 2.6 + fbm(x / 9, z / 9, warp + 9, 2) * 1.1;
        y = Math.min(y, this.stair(eb));
        if (e < p.edges[0] - 1) {
          const rough = fbm(x / 16, z / 16, warp + 13, 2) * 0.4;
          y += rough * smoothstep(p.edges[0] - 1, p.edges[0] - 8, e);
          for (const h of p.heaps) {
            const d = Math.hypot(x - h.x, z - h.z) / h.r;
            if (d < 1) y += h.h * Math.min(1, (1 - d) * 1.25) * (0.86 + 0.14 * fbm(x / 5, z / 5, warp + 17, 2));
          }
          for (const q of p.ponds) {
            const d = Math.hypot(x - q.x, z - q.z) / q.r + fbm(x / 13, z / 13, warp + 19, 2) * 0.16;
            if (d < 1.15) y = Math.min(y, q.y - 2.4 * smoothstep(1.02, 0.55, d) + 1.4 * smoothstep(0.94, 1.15, d));
          }
        }
        // The way: level across, no higher than a cut's side beside it, no lower than a bank's.
        let [lo, hi] = [-Infinity, Infinity];
        let best = Infinity;
        for (let q = 0; q < 3; q++) {
          const k = near[c * 3 + q];
          if (k < 0) continue;
          const a = Math.max(p.from, k - 1);
          const b = Math.min(p.to, k + 1);
          const [tx, tz] = [way.xs[b] - way.xs[a], way.zs[b] - way.zs[a]];
          const t = clamp(((x - way.xs[a]) * tx + (z - way.zs[a]) * tz) / (tx * tx + tz * tz || 1), 0, 1);
          // (Not across the lip of a jump.)
          const h = Math.abs(way.up[b] - way.up[a]) > 1 ? way.up[k] : lerp(way.up[a], way.up[b], t);
          const off = Math.max(0, dist[c * 3 + q] - way.hw[k] - SHOULDER);
          if (off < best) {
            best = off;
            // (Of two that ask too much the nearer has the say.)
            hi = Math.min(Math.max(hi, h - off * FILL), h + off * CUT);
            lo = Math.max(Math.min(lo, h + off * CUT), h - off * FILL);
          } else {
            hi = Math.max(Math.min(hi, h + off * CUT), lo);
            lo = Math.min(Math.max(lo, h - off * FILL), hi);
          }
        }
        y = Math.max(lo, Math.min(hi, y));
        Y[c] = y;
        D[c] = Math.max(smoothstep(0.2, 1.2, uncut - y), smoothstep(0.3, 1.2, y - uncut), best < Infinity ? smoothstep(4, 1, best) : 0, e < p.edges[p.rim] && uncut - y > -0.5 ? smoothstep(-0.2, 0.6, uncut - y) : 0);
      }
    }
    this.lips();
  }

  /** The ground just past what is dug belongs to it as well (0.3): the lip of a face is as bare as the face. */
  private lips(): void {
    const { nx, nz, dug } = this;
    const was = dug.slice();
    for (let j = 1; j < nz - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const c = j * nx + i;
        if (was[c] < 0.3 && Math.max(was[c - 1], was[c + 1], was[c - nx], was[c + nx]) > 0.4) dug[c] = 0.3;
      }
  }

  /** The benches' own height `e` metres out from the core. */
  private stair(e: number): number {
    const p = this.plan;
    if (e <= p.edges[0]) return p.y0;
    let k = 0;
    while (k < p.edges.length - 1 && e > p.edges[k]) k++;
    // Past edge k - 1: up its face, then the flat of bench k.
    const t = (e - p.edges[k - 1]) / p.face;
    const y = p.y0 + (k - 1) * p.rise;
    return y + p.rise * (t >= 1 ? 1 : t < 0.4 ? t * 1.35 : t < 0.6 ? 0.54 + (t - 0.4) * 0.3 : 0.6 + (t - 0.6));
  }

  /** How much the quarry shapes the land at all here: false far outside. */
  has(x: number, z: number): boolean {
    return x > this.x0 && z > this.z0 && x < this.x0 + (this.nx - 1) * CELL && z < this.z0 + (this.nz - 1) * CELL;
  }

  /** Grid value at (x, z) as the terrain's triangles have it; NaN outside. */
  private sample(a: Float32Array, x: number, z: number): number {
    const [fx, fz] = [(x - this.x0) / CELL, (z - this.z0) / CELL];
    const [i, j] = [Math.floor(fx), Math.floor(fz)];
    if (i < 0 || j < 0 || i >= this.nx - 1 || j >= this.nz - 1) return NaN;
    const [u, v] = [fx - i, fz - j];
    const c = j * this.nx + i;
    const [p, q, s, t] = [a[c], a[c + 1], a[c + this.nx], a[c + this.nx + 1]];
    return u + v <= 1 ? p + (q - p) * u + (s - p) * v : t + (s - t) * (1 - u) + (q - t) * (1 - v);
  }
  at(x: number, z: number): number {
    return this.sample(this.y, x, z);
  }
  /** 0-1: dug, or thrown up. */
  dugAt(x: number, z: number): number {
    const v = this.sample(this.dug, x, z);
    return Number.isNaN(v) ? 0 : v;
  }
}

/** The ground a quarry takes up, as strips along z (its frame): for keeping other things off it. */
export function pitStrips(p: PitPlan, w: Pick<PitLine, 'xs' | 'zs'>): { x: number; z: number; rot: number; hw: number; hd: number }[] {
  const DEEP = 18;
  const most = p.edges[p.edges.length - 1];
  const rows = new Map<number, [number, number]>();
  const put = (x: number, z: number, pad: number) => {
    for (let q = Math.floor((z - pad) / DEEP); q <= Math.floor((z + pad) / DEEP); q++) {
      const o = rows.get(q);
      rows.set(q, [Math.min(o?.[0] ?? Infinity, x - pad), Math.max(o?.[1] ?? -Infinity, x + pad)]);
    }
  };
  const [ax, bx] = [Math.min(...p.core.map((q) => q[0])) - most, Math.max(...p.core.map((q) => q[0])) + most];
  const [az, bz] = [Math.min(...p.core.map((q) => q[1])) - most, Math.max(...p.core.map((q) => q[1])) + most];
  for (let x = ax; x <= bx; x += 9)
    for (let z = az; z <= bz; z += 9) {
      const e = ringAt(p.core, x, z);
      // (Cut there: the bench it would be on lies under the land.)
      let k = 0;
      while (k < p.edges.length - 1 && e > p.edges[k]) k++;
      if (e < (p.style === 'hillside' ? p.edges[0] : p.edges[p.rim]) + 3 || (e < most && p.y0 + k * p.rise < pitLand(p, x, z))) put(x, z, 5);
    }
  // (The way itself, but for its ends outside the rim.)
  for (let i = 30; i < w.xs.length - 30; i += 6) put(w.xs[i], w.zs[i], 11);
  return [...rows].sort((a, b) => a[0] - b[0]).map(([q, [x0, x1]]) => ({ x: (x0 + x1) / 2, z: (q + 0.5) * DEEP, rot: 0, hw: (x1 - x0) / 2, hd: DEEP / 2 }));
}
