// Rivers and valleys under the bridges. Each one is traced across the land
// from the crossing: downhill one way (where it grows from a brook into a
// river, and may run out into the sea), uphill the other (where it dwindles to
// its source). It meanders, tighter when narrow, may run beside the road for a
// while, and otherwise steers clear of it. Its water steps down the valley and
// never stands above the ground. The ground gets a channel, banks that are cut
// steep on the outside of a bend and slope into a gravel bar on the inside, a
// floodplain along the wider rivers, and valley sides that run back up to the
// land around. A dry valley is the same without the water: a gully under a
// short bridge, or a broad valley under a long viaduct.

import { clamp, fbm, lerp, mulberry32, smoothstep } from './noise';

/** Distance between the points of a river's centre line. */
const STEP = 2;
/** Cell of the lookup grid (the stage's heightfield cell). */
const GRID = 2.5;
/** Steepest the water surface may run (drop per metre): brooks tumble, wide rivers barely fall. */
const gradeFor = (w: number) => clamp(0.09 - 0.0022 * w, 0.025, 0.085);
/** Near the sea the water may cascade down to it. */
const MOUTH_GRADE = 0.3;

export interface RiverPt {
  x: number;
  z: number;
  /** Unit direction along the centre line (from pts[0] to the last point). */
  dx: number;
  dz: number;
  /** Half width of the water (of the valley floor when dry). */
  w: number;
  /** Height of the water surface (of the valley floor when dry). */
  level: number;
  /** Signed curvature (1/m): + bends toward the +perp side. */
  bend: number;
  /** Floodplain beyond the banks, on each side. */
  plain: number;
  /** Longest the valley sides run here. */
  run: number;
  /** Farthest from this point that ground is shaped. */
  reach: number;
}

/** Where a point lies relative to a river. */
export interface RiverHit {
  /** Signed distance from the centre line (+ on the left). */
  perp: number;
  /** Arc length from the crossing (m). */
  s: number;
  w: number;
  level: number;
  bend: number;
  plain: number;
  run: number;
  /** Direction of the river at the nearest point. */
  dx: number;
  dz: number;
  /** How far along the river (m) to an end where it just stops (Infinity: none). */
  tail: number;
}

/** A stretch where the river runs beside the road. */
export interface Follow {
  /** Which half of the river (+1 or -1 across the road from the crossing). */
  half: 1 | -1;
  /** Along the road: +1 toward the finish, -1 toward the start. */
  dir: 1 | -1;
  /** Distance from the road's centre line. */
  off: number;
  /** Arc length from the crossing where it turns alongside. */
  from: number;
  /** How far it runs alongside. */
  len: number;
}

export interface RiverOpts {
  seed: number;
  /** Where the road crosses, and the road's direction there. */
  cx: number;
  cz: number;
  rdx: number;
  rdz: number;
  /** Half width of the water at the crossing (of the valley floor when dry). */
  w: number;
  /** A valley with no water in it. */
  dry: boolean;
  /** Valley floor either side of the river at the crossing (broad valleys). */
  plain0: number;
  /** Angle between the river and the road's normal (radians). */
  skew: number;
  /** Arc length either side of the crossing kept straight under the bridge. */
  keep: number;
  /** Water level at the crossing (the most it may be). */
  level: number;
  /** Run of the valley sides beside the bridge (m). */
  run: number;
  /** Horizontal run of the valley sides per metre they rise. */
  slopeK: number;
  /** Longest the valley sides may run. */
  maxRun: number;
  follow: Follow | null;
  /** Road centre line, the crossing sample and the bridge's half length. */
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
  dxs: ArrayLike<number>;
  dzs: ArrayLike<number>;
  crossing: number;
  half: number;
  /** Area the river may run in. */
  bounds: { x0: number; x1: number; z0: number; z1: number };
  terrain: (x: number, z: number) => number;
  /** Out at sea: the river ends there. */
  sea?: (x: number, z: number) => boolean;
  /** Lowest the water may be (the sea's level). */
  minLevel?: number;
  /** Rivers already made: this one joins any it meets. */
  others?: River[];
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class River {
  pts: RiverPt[];
  /** Index of the crossing in `pts`. */
  mid: number;
  readonly dry: boolean;
  /** Steepest the valley sides get beside the bridge (their run in metres). */
  readonly slopeCross: number;
  /** Where it reached the sea: the end of `pts` (1) or its start (0). */
  mouth: { x: number; z: number; w: number; end: 0 | 1 } | null = null;
  /** Water level where each end joins another river (NaN where it doesn't). */
  private join: [number, number] = [NaN, NaN];
  /** +1 if the water flows from pts[0] toward the end, else -1. */
  readonly flow: 1 | -1;
  private o: RiverOpts;
  private ox = 0;
  private oz = 0;
  private nx = 0;
  private nz = 0;
  private near: Int32Array = new Int32Array(0);

  constructor(o: RiverOpts) {
    this.o = o;
    this.dry = o.dry;
    this.slopeCross = o.run;
    // Downstream is the side where the land falls away.
    const side = (sgn: number) => {
      let sum = 0;
      for (const d of [60, 140, 240]) sum += o.terrain(o.cx - o.rdz * d * sgn, o.cz + o.rdx * d * sgn);
      return sum;
    };
    const down: 1 | -1 = side(1) <= side(-1) ? 1 : -1;
    const up = this.trace(o, -1, down === -1);
    const dn = this.trace(o, 1, down === 1);
    // Both halves start at the crossing: drop the duplicate.
    this.pts = [...up.pts.reverse(), ...dn.pts.slice(1)];
    this.mid = up.pts.length - 1;
    this.flow = down;
    this.join = [up.join, dn.join];
    if (dn.mouth) this.mouth = { ...this.pts[this.pts.length - 1], end: 1 };
    else if (up.mouth) this.mouth = { ...this.pts[0], end: 0 };
  }

  static bankWidth(w: number): number {
    return 0.8 + 0.35 * w;
  }

  static bankHeight(w: number): number {
    return 0.5 + 0.045 * w;
  }

  static depthOf(w: number): number {
    return 0.35 + 0.055 * w;
  }

  /** Run of the valley sides from the floodplain up to a deck `rise` metres above it. */
  static runFor(w: number, rise: number): number {
    return clamp(rise * 1.4, 1.5 + 0.2 * w, 40);
  }

  /** Half length a bridge needs to span this river, its banks and the valley sides. */
  static spanFor(w: number, skew: number, run: number, plain = 0): number {
    return Math.ceil((w + River.bankWidth(w) + plain + 0.8) / Math.cos(skew) + run);
  }

  private bankW(w: number): number {
    return this.dry ? 3 + 0.5 * w : River.bankWidth(w);
  }

  private bankH(w: number): number {
    return this.dry ? 0.3 : River.bankHeight(w);
  }

  private depth(w: number): number {
    return this.dry ? 0.3 : River.depthOf(w);
  }

  /** One half of the centre line, from the crossing outward. */
  private trace(o: RiverOpts, dir: -1 | 1, down: boolean): { pts: RiverPt[]; mouth: boolean; join: number } {
    // The river crosses square to the road, give or take the skew.
    const base = Math.atan2(-o.rdz, o.rdx) + o.skew + (dir < 0 ? Math.PI : 0);
    let h = base;
    let x = o.cx;
    let z = o.cz;
    const r = mulberry32(o.seed * 7 + (dir > 0 ? 1 : 2));
    let phase = r() * Math.PI * 2;
    const drift = r() * 100;
    // Grows downstream from where it is at the bridge; dwindles upstream.
    const grow = 450 + 40 * o.w;
    const shrink = 300 + 35 * o.w;
    const out: RiverPt[] = [];
    let stopped = -1;
    let mouth = false;
    let join = NaN;
    // The bridge's own approaches are allowed close at the start only.
    const avoidFrom = o.half + 2 * o.w + 45;
    const F = o.follow && o.follow.half === dir ? o.follow : null;
    let fj = -1; // road sample alongside
    let fside = 0; // which side of the road the river is on
    const N = o.xs.length;
    for (let s = 0; s < 1600; s += STEP) {
      const past = Math.max(0, s - o.keep);
      const vary = 1 + 0.15 * fbm(s / 70 + drift, 0.5, o.seed + 11, 2) * smoothstep(0, 60, past);
      const w = o.dry ? o.w : vary * (down ? Math.min(o.w * (1 + past / grow), o.w * 2.3, 36) : Math.max(0.7, o.w * Math.exp(-past / shrink)));
      const away = smoothstep(o.keep, o.keep + 60, s);
      const floodplain = o.dry ? 0 : away * (w < 5 ? 1.2 : 0.9 * w);
      const plain = Math.max(o.plain0 * (1 - away * 0.4), floodplain) * (0.7 + 0.5 * (fbm(s / 120 + drift, 1.7, o.seed + 13, 2) * 0.5 + 0.5));
      out.push({ x, z, dx: 0, dz: 0, w, level: 0, bend: 0, plain, run: 0, reach: 0 });
      if (o.sea && s > o.keep && o.sea(x, z)) {
        mouth = true;
        break;
      }
      // Other rivers: flowing down into one lower than itself, it joins it
      // there; any other it keeps clear of, like the road.
      let shy = 0;
      if (s > o.keep + 10 && o.others)
        for (const rv of o.others) {
          const hh = rv.hit(x, z);
          if (!hh || rv.dry) continue;
          const d = Math.abs(hh.perp);
          if (down && !o.dry && hh.level < o.terrain(x, z) - 1) {
            if (d < hh.w + 2) join = hh.level;
            continue;
          }
          // The more their levels differ, the wider the berth: valley sides need room.
          const berth = Math.min(150, Math.abs(hh.level - o.level) * 2.5);
          if (d < hh.w + w + 30 + berth) stopped = out.length;
          if (d < 110 + berth) {
            // Toward its centre line, and which way to turn from it.
            const cx = (hh.perp > 0 ? 1 : -1) * hh.dz;
            const cz = -(hh.perp > 0 ? 1 : -1) * hh.dx;
            const side = Math.sign(Math.sin(h) * cz - Math.cos(h) * cx) || 1;
            shy += side * smoothstep(110 + berth, 30 + berth, d) * 0.03;
          }
        }
      if (!Number.isNaN(join)) break;
      if (stopped >= 0 || x < o.bounds.x0 || x > o.bounds.x1 || z < o.bounds.z0 || z > o.bounds.z1) break;
      const fx = Math.sin(h);
      const fz = Math.cos(h);
      const kMax = 1 / (1.3 * w + 6);
      // Meander wavelength grows with the width (about 11 widths in nature).
      const wave = clamp(22 * w, 60, 520);
      phase += (2 * Math.PI * STEP) / wave;
      const along = F && s >= F.from && s < F.from + F.len;
      const leaving = F && s >= F.from + F.len && s < F.from + F.len + 160;
      let k: number;
      if (along) {
        // Beside the road: aim at a point a little ahead of the nearest sample, `off` to the side.
        if (fj < 0) {
          let best = Infinity;
          for (let j = Math.max(0, o.crossing - o.half - 250); j < Math.min(N, o.crossing + o.half + 250); j++) {
            if (Math.sign(j - o.crossing) !== F.dir || Math.abs(j - o.crossing) < o.half + 8) continue;
            const d = (o.xs[j] - x) ** 2 + (o.zs[j] - z) ** 2;
            if (d < best) {
              best = d;
              fj = j;
            }
          }
          fside = Math.sign((x - o.xs[fj]) * -o.dzs[fj] + (z - o.zs[fj]) * o.dxs[fj]) || 1;
        }
        let best = Infinity;
        for (let j = Math.max(0, fj - 30); j <= Math.min(N - 1, fj + 30); j++) {
          const d = (o.xs[j] - x) ** 2 + (o.zs[j] - z) ** 2;
          if (d < best) {
            best = d;
            fj = j;
          }
        }
        const a = clamp(fj + F.dir * 30, 0, N - 1);
        const ax = o.xs[a] - o.dzs[a] * fside * F.off;
        const az = o.zs[a] + o.dxs[a] * fside * F.off;
        k = clamp(wrap(Math.atan2(ax - x, az - z) - h) * 0.07, -kMax, kMax);
        k += Math.sin(phase) * 0.15 * kMax;
      } else {
        // Meanders: loops of varying size, a little irregular.
        const amp = ((2 * Math.PI) / wave) * 0.9;
        const loop = Math.sin(phase) * (0.55 + 0.7 * (fbm(s / wave + drift, 2.1, o.seed + 19, 2) * 0.5 + 0.5));
        k = amp * (loop + 0.5 * fbm(s / (wave / 3) + drift, 3.3, o.seed + 17, 2));
        // Downhill (or uphill toward the source), as the land falls.
        const e = 25;
        const gx = (o.terrain(x + e, z) - o.terrain(x - e, z)) / (2 * e);
        const gz = (o.terrain(x, z + e) - o.terrain(x, z - e)) / (2 * e);
        const fall = smoothstep(0.004, 0.05, Math.hypot(gx, gz));
        const want = down ? Math.atan2(-gx, -gz) : Math.atan2(gx, gz);
        k += clamp(wrap(want - h), -1.2, 1.2) * 0.014 * fall;
        // On level ground, back toward the general course so it doesn't coil up.
        k -= wrap(h - base) * 0.001 * (1 - fall);
        if (leaving && fj >= 0) {
          // Turn away from the road again.
          const nx = -o.dzs[fj] * fside;
          const nz = o.dxs[fj] * fside;
          k += clamp(wrap(Math.atan2(nx + o.dxs[fj] * F!.dir * 0.6, nz + o.dzs[fj] * F!.dir * 0.6) - h) * 0.04, -kMax, kMax);
        }
      }
      k *= smoothstep(o.keep, o.keep + 40, s);
      k += shy;
      // Keep clear of the rest of the road: turn away, and give up if it can't.
      let best = Infinity;
      let bx = 0;
      let bz = 0;
      for (let i = 0; i < N; i += 3) {
        if (Math.abs(i - o.crossing) < (s < o.keep + 120 ? avoidFrom : o.half - 2)) continue;
        if (fj >= 0 && (along || leaving) && Math.abs(i - fj) < 170) continue;
        const ex = o.xs[i] - x;
        const ez = o.zs[i] - z;
        const d2 = ex * ex + ez * ez;
        if (d2 < best) {
          best = d2;
          bx = ex;
          bz = ez;
        }
      }
      const dist = Math.sqrt(best);
      if (!along && dist < 110) {
        // Road ahead and to the +perp side: bend the other way.
        // (A larger heading turns toward -perp.)
        const ahead = (bx * fx + bz * fz) / dist;
        const side = Math.sign(fx * bz - fz * bx) || 1;
        k += side * smoothstep(110, 30, dist) * (0.5 + 0.5 * ahead) * 0.03;
      }
      if (!along && !leaving && dist < w * 1.6 + 34) stopped = out.length;
      h += clamp(k, -kMax * 1.5, kMax * 1.5) * STEP;
      x += Math.sin(h) * STEP;
      z += Math.cos(h) * STEP;
    }
    // A river cut short by the road dwindles to a brook instead of ending square.
    const n = out.length;
    const taper = mouth || !Number.isNaN(join) ? 0 : Math.min(n - 1, Math.round(70 / STEP));
    for (let k = 0; k < taper; k++) {
      const p = out[n - 1 - k];
      const t = k / taper;
      p.w *= lerp(0.15, 1, smoothstep(0, 1, t));
      p.plain *= t;
    }
    return { pts: out, mouth, join };
  }

  /** Drops the points at the mouth that now lie out at sea, and opens the
   *  river out into a funnel over its last stretch. */
  trimMouth(atSea: (x: number, z: number) => boolean): void {
    const m = this.mouth;
    if (!m) return;
    const pts = this.pts;
    if (m.end === 1) {
      while (pts.length > this.mid + 20 && atSea(pts[pts.length - 2].x, pts[pts.length - 2].z)) pts.pop();
    } else {
      let cut = 0;
      while (cut < this.mid - 20 && atSea(pts[cut + 1].x, pts[cut + 1].z)) cut++;
      pts.splice(0, cut);
      this.mid -= cut;
    }
    const n = pts.length;
    for (let k = 0; k < Math.min(45, n - this.mid - 1, this.mid); k++) {
      const p = pts[m.end === 1 ? n - 1 - k : k];
      p.w *= 1 + 1.3 * smoothstep(45, 0, k);
    }
    const e = pts[m.end === 1 ? n - 1 : 0];
    this.mouth = { x: e.x, z: e.z, w: e.w, end: m.end };
  }

  /** Levels, curvature and the lookup grid, once the course is final. */
  finish(): void {
    const o = this.o;
    const pts = this.pts;
    const n = pts.length;
    for (let k = 0; k < n; k++) {
      const a = pts[Math.max(0, k - 1)];
      const b = pts[Math.min(n - 1, k + 1)];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      pts[k].dx = (b.x - a.x) / l;
      pts[k].dz = (b.z - a.z) / l;
    }
    for (let k = 0; k < n; k++) {
      const a = pts[Math.max(0, k - 2)];
      const b = pts[Math.min(n - 1, k + 2)];
      // Positive curvature turns toward +perp = (-dz, dx).
      pts[k].bend = (a.dx * b.dz - a.dz * b.dx) / (STEP * 4);
    }
    // Lowest ground along each cross-section, smoothed along the river.
    const raw = pts.map((p) => {
      const e = p.w + this.bankW(p.w);
      return Math.min(o.terrain(p.x, p.z), o.terrain(p.x - p.dz * e, p.z + p.dx * e), o.terrain(p.x + p.dz * e, p.z - p.dx * e));
    });
    const T = new Float32Array(n);
    const R = 12;
    for (let k = 0; k < n; k++) {
      let sum = 0;
      let c = 0;
      for (let j = Math.max(0, k - R); j <= Math.min(n - 1, k + R); j++) {
        sum += Math.min(raw[j], raw[k] + 1.5);
        c++;
      }
      T[k] = sum / c;
    }
    const keep = Math.round(o.keep / STEP);
    const nearBridge = (k: number) => Math.abs(k - this.mid) <= keep;
    const low = o.minLevel ?? -Infinity;
    const L = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      L[k] = T[k] - this.bankH(pts[k].w) - 0.5;
      if (nearBridge(k)) L[k] = Math.min(L[k], o.level);
      L[k] = Math.max(L[k], low);
    }
    // A tributary comes down to the river it joins.
    if (!Number.isNaN(this.join[0])) L[0] = Math.min(L[0], this.join[0]);
    if (!Number.isNaN(this.join[1])) L[n - 1] = Math.min(L[n - 1], this.join[1]);
    // Water only runs downhill.
    if (!this.dry) {
      if (this.flow > 0) for (let k = 1; k < n; k++) L[k] = Math.min(L[k], L[k - 1]);
      else for (let k = n - 2; k >= 0; k--) L[k] = Math.min(L[k], L[k + 1]);
    }
    // No steeper than the grade either way (lowering only, so it never
    // floats), except where it cascades down to the sea.
    const m = this.mouth;
    const g = (k: number) => {
      let gr = this.dry ? 0.07 : gradeFor(pts[k].w);
      if (m) gr = lerp(MOUTH_GRADE, gr, smoothstep(40, 200, (m.end === 1 ? n - 1 - k : k) * STEP));
      return gr * STEP;
    };
    for (let k = 1; k < n; k++) L[k] = Math.min(L[k], L[k - 1] + g(k));
    for (let k = n - 2; k >= 0; k--) L[k] = Math.min(L[k], L[k + 1] + g(k));
    // Near the rest of the road it may only lie as deep as its valley sides
    // can climb back up before they reach it.
    const lo = o.crossing - o.half;
    const hi = o.crossing + o.half;
    for (let k = 0; k < n; k++) {
      if (nearBridge(k)) continue;
      const p = pts[k];
      let best = Infinity;
      for (let i = 0; i < o.xs.length; i += 3) {
        if (i > lo && i < hi) continue;
        best = Math.min(best, (o.xs[i] - p.x) ** 2 + (o.zs[i] - p.z) ** 2);
      }
      const room = Math.sqrt(best) - p.w - this.bankW(p.w) - p.plain - 10;
      const deep = Math.max(0.5, room / o.slopeK);
      L[k] = Math.max(L[k], T[k] - this.bankH(p.w) - deep);
    }
    // Under the bridge: flat, and about as deep as the bridge was built for.
    // Where the land beyond falls away faster than the river may, it drops
    // in a cascade or a waterfall away from the bridge, not in a slot below it.
    const a0 = Math.max(0, this.mid - keep);
    const a1 = Math.min(n - 1, this.mid + keep);
    const at = Math.min(o.level, Math.max(L[this.mid], o.level - (this.dry ? 1 : 2.5)));
    for (let k = a0; k <= a1; k++) L[k] = at;
    const fall = 0.25 * STEP;
    for (let k = a1 + 1; k < n; k++) L[k] = Math.max(L[k], Math.min(L[k - 1] - fall, T[k] - this.bankH(pts[k].w) - 0.5));
    for (let k = a0 - 1; k >= 0; k--) L[k] = Math.max(L[k], Math.min(L[k + 1] - fall, T[k] - this.bankH(pts[k].w) - 0.5));
    for (let k = 0; k < n; k++) {
      const p = pts[k];
      p.level = L[k];
      // Sides run as far as the highest ground nearby needs, so they never stop in a cliff.
      const e = p.w + this.bankW(p.w) + p.plain;
      let top = T[k];
      for (const d of [e + 15, e + 45])
        for (const sg of [-1, 1]) top = Math.max(top, o.terrain(p.x - p.dz * d * sg, p.z + p.dx * d * sg));
      const rise = Math.max(0, top - (L[k] + this.bankH(p.w)));
      let run = clamp(rise * o.slopeK * 1.15 + 8, 8, o.maxRun);
      if (Math.abs(k - this.mid) * STEP < o.keep + 40) run = Math.max(run, this.slopeCross + 6);
      p.run = run;
    }
    // Let the sides' reach change only gradually along the river: never a step.
    const ease = 0.6 * STEP;
    for (let k = 1; k < n; k++) pts[k].run = Math.max(pts[k].run, pts[k - 1].run - ease);
    for (let k = n - 2; k >= 0; k--) pts[k].run = Math.max(pts[k].run, pts[k + 1].run - ease);
    for (const p of pts) p.reach = p.w + this.bankW(p.w) * 1.9 + p.plain + p.run + 4;
    this.buildGrid();
  }

  private buildGrid(): void {
    let x0 = Infinity,
      x1 = -Infinity,
      z0 = Infinity,
      z1 = -Infinity;
    let R = 0;
    for (const p of this.pts) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      z0 = Math.min(z0, p.z);
      z1 = Math.max(z1, p.z);
      R = Math.max(R, p.reach);
    }
    R += 4;
    this.ox = Math.floor((x0 - R) / GRID) * GRID;
    this.oz = Math.floor((z0 - R) / GRID) * GRID;
    this.nx = Math.ceil((x1 + R - this.ox) / GRID) + 1;
    this.nz = Math.ceil((z1 + R - this.oz) / GRID) + 1;
    this.near = new Int32Array(this.nx * this.nz).fill(-1);
    const dist = new Float32Array(this.nx * this.nz).fill(Infinity);
    // Every other point is enough: `hit` refines to the true nearest.
    for (let k = 0; k < this.pts.length; k += 2) {
        const p = this.pts[k];
        const r = Math.max(p.reach, this.pts[Math.min(k + 1, this.pts.length - 1)].reach) + 3;
        const rc = Math.ceil(r / GRID);
        const ci = Math.round((p.x - this.ox) / GRID);
        const cj = Math.round((p.z - this.oz) / GRID);
        for (let j = Math.max(0, cj - rc); j <= Math.min(this.nz - 1, cj + rc); j++)
          for (let i = Math.max(0, ci - rc); i <= Math.min(this.nx - 1, ci + rc); i++) {
            const d = (this.ox + i * GRID - p.x) ** 2 + (this.oz + j * GRID - p.z) ** 2;
            if (d > r * r) continue;
            const idx = j * this.nx + i;
            if (d < dist[idx]) {
              dist[idx] = d;
              this.near[idx] = k;
            }
          }
    }
  }

  /** Where (x, z) is relative to the river, or null if beyond its reach. */
  hit(x: number, z: number): RiverHit | null {
    const idx = this.cell(x, z);
    return idx < 0 ? null : this.hitNear(x, z, this.near[idx]);
  }

  /**
   * Visits every cell of a grid (origin ox, oz; `cell` m) that the river
   * shapes, once for each centre-line point whose cross-section covers it:
   * a cell where the river loops back hears from every stretch.
   */
  sweep(ox: number, oz: number, nx: number, nz: number, cell: number, visit: (idx: number, x: number, z: number, h: RiverHit) => void): void {
    const pts = this.pts;
    const n = pts.length;
    const seen = new Int32Array(nx * nz).fill(-1);
    for (let k = 0; k < n; k++) {
      const p = pts[k];
      const R = p.reach;
      // Cross-sections fan out on the outside of a bend: widen the strip there.
      const fan = Math.abs(p.bend) * STEP * 0.5;
      for (let u = -R; u <= R; u += 1) {
        const va = STEP / 2 + Math.abs(u) * fan + 1.5;
        for (let v = -va; v <= va; v += 1) {
          const i = Math.round((p.x + p.dx * v - p.dz * u - ox) / cell);
          const j = Math.round((p.z + p.dz * v + p.dx * u - oz) / cell);
          if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
          const idx = j * nx + i;
          if (seen[idx] === k) continue;
          seen[idx] = k;
          const x = ox + i * cell;
          const z = oz + j * cell;
          const along = (x - p.x) * p.dx + (z - p.z) * p.dz;
          const perp = -(x - p.x) * p.dz + (z - p.z) * p.dx;
          if (Math.abs(perp) > R || Math.abs(along) > STEP / 2 + Math.abs(perp) * fan + 1.6) continue;
          if ((k === 0 && along < 0) || (k === n - 1 && along > 0)) continue;
          const q = pts[clamp(k + (along >= 0 ? 1 : -1), 0, n - 1)];
          const t = Math.min(1, Math.abs(along) / STEP);
          visit(idx, x, z, {
            perp,
            s: (k - this.mid) * STEP + along,
            w: lerp(p.w, q.w, t),
            level: lerp(p.level, q.level, t),
            bend: lerp(p.bend, q.bend, t),
            plain: lerp(p.plain, q.plain, t),
            run: lerp(p.run, q.run, t),
            dx: p.dx,
            dz: p.dz,
            tail: this.tailAt(k * STEP + along),
          });
        }
      }
    }
  }

  private cell(x: number, z: number): number {
    const i = Math.round((x - this.ox) / GRID);
    const j = Math.round((z - this.oz) / GRID);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    return j * this.nx + i;
  }

  private hitNear(x: number, z: number, k: number): RiverHit | null {
    if (k < 0) return null;
    const pts = this.pts;
    let best = Infinity;
    const k0 = k;
    for (let c = Math.max(0, k0 - 3); c <= Math.min(pts.length - 1, k0 + 3); c++) {
      const d = (pts[c].x - x) ** 2 + (pts[c].z - z) ** 2;
      if (d < best) {
        best = d;
        k = c;
      }
    }
    const p = pts[k];
    if (best > p.reach * p.reach) return null;
    const along = (x - p.x) * p.dx + (z - p.z) * p.dz;
    // Off the ends: no river there.
    if ((k === 0 && along < 0) || (k === pts.length - 1 && along > 0)) return null;
    const q = pts[clamp(k + (along >= 0 ? 1 : -1), 0, pts.length - 1)];
    const t = Math.min(1, Math.abs(along) / STEP);
    return {
      perp: -(x - p.x) * p.dz + (z - p.z) * p.dx,
      s: (k - this.mid) * STEP + along,
      w: lerp(p.w, q.w, t),
      level: lerp(p.level, q.level, t),
      bend: lerp(p.bend, q.bend, t),
      plain: lerp(p.plain, q.plain, t),
      run: lerp(p.run, q.run, t),
      dx: p.dx,
      dz: p.dz,
      tail: this.tailAt(k * STEP + along),
    };
  }

  /** Distance from arc length `a` (from the first point) to a dead end: one
   *  that neither reaches the sea nor joins another river. */
  private tailAt(a: number): number {
    const total = (this.pts.length - 1) * STEP;
    const deadStart = this.mouth?.end !== 0 && Number.isNaN(this.join[0]);
    const deadEnd = this.mouth?.end !== 1 && Number.isNaN(this.join[1]);
    return Math.min(deadStart ? a : Infinity, deadEnd ? total - a : Infinity);
  }

  /** Bank width on this side: cut short outside a bend, drawn out inside it. */
  private bankAt(h: RiverHit): { bw: number; inner: number } {
    const q = this.dry ? 0 : clamp(h.bend * Math.sign(h.perp) * (h.w * 2 + 12), -1, 1);
    return { bw: this.bankW(h.w) * clamp(1 + 0.9 * q, 0.35, 1.9), inner: q };
  }

  /** The shaped ground at a point the river reaches, given the ground `t` there. */
  ground(h: RiverHit, t: number, x: number, z: number, seed: number): number {
    const d = Math.abs(h.perp);
    const { bw, inner } = this.bankAt(h);
    const L = h.level;
    const bankH = this.bankH(h.w);
    const depth = this.depth(h.w);
    let y: number;
    if (d < h.w) {
      // Bed: deepest in the middle, deeper still along the outside of a bend.
      const u = d / h.w;
      const deep = depth * (1 + 0.35 * clamp(-inner, 0, 1) * u);
      y = L - 0.25 - (deep - 0.25) * (1 - u * u);
      if (this.dry) y = L - depth * (1 - u * u);
    } else if (d < h.w + bw) {
      const u = (d - h.w) / bw;
      // Cut bank rises at once; a gravel bar stays low, then rises.
      const soft = smoothstep(0, 1, u);
      const shape = inner > 0 ? lerp(soft, u ** 1.8, inner) : lerp(soft, Math.sqrt(u), -inner);
      y = this.dry ? L + bankH * soft : L - 0.25 + (bankH + 0.25) * shape;
    } else {
      y = L + bankH + 0.25 * fbm(x / 18, z / 18, seed, 2);
    }
    const edge = h.w + bw + h.plain;
    let run = clamp(Math.abs(t - (L + bankH)) * this.o.slopeK, 4, h.run);
    // Beside the bridge the sides must reach road height before the deck ends.
    run = lerp(Math.min(run, this.slopeCross), run, smoothstep(8, 34, Math.abs(h.s)));
    // Where the river just stops, its valley rises back to the land instead of ending in a wall.
    return lerp(t, lerp(y, t, smoothstep(edge, edge + run, d)), smoothstep(0, 110, h.tail));
  }

  /** 0..1: wet earth and mud at the water's edge; and pale gravel on the bars
   *  (or along the bed of a dry valley). */
  look(h: RiverHit): { mud: number; bar: number } {
    const d = Math.abs(h.perp);
    if (this.dry) return { mud: 0, bar: smoothstep(h.w + 1, h.w * 0.4, d) * 0.6 };
    const { bw, inner } = this.bankAt(h);
    const mud = smoothstep(h.w + bw * 0.8, h.w, d);
    const bar = clamp(inner, 0, 1) * smoothstep(h.w + bw, h.w + bw * 0.35, d) * smoothstep(h.w - 1.5, h.w + 0.3, d);
    return { mud, bar };
  }

  /** In the water or on its banks (plus `pad`). */
  wet(h: RiverHit, pad = 0): boolean {
    return !this.dry && Math.abs(h.perp) < h.w + this.bankAt(h).bw * 0.7 + pad;
  }

  /** Half width of the water surface mesh at a point (reaches into the banks). */
  surfaceHalf(k: number): number {
    const w = this.pts[k].w;
    return w + this.bankW(w) * 0.45;
  }
}
